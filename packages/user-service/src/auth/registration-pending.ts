// packages/user-service/src/auth/registration-pending.ts
import { createHash, randomUUID } from 'node:crypto';
import type { Logger } from '@nestjs/common';
import type { Redis } from 'ioredis';

/**
 * 注册重试幂等（第十二批 + 第十三批 + 第十四批）：手机号维度的「待完成注册 userId + grant 快照」。
 *
 * 键（第十四批：主键回归纯 UUID，grant 改存侧车键）：
 *  - 主键 `register:pending:{sha256(phone.trim())}` = 纯 UUID 字符串（兼容旧 pod：旧实例把非 UUID
 *    视为脏值覆盖新 UUID/重置 TTL 的滚动窗口关闭）；
 *  - 侧车 `register:pending:grant:{sha256(phone.trim())}` = JSON `{"userId":"<uuid>","grant":<0..1_000_000>}`
 *    （userId 必须与主键一致；TTL = 主键剩余 PTTL；`includeFresh` 无关——冻结于首次即将 apply 前）。
 *  - 兼容第十三批遗留 JSON 主键 `{"userId","grant"}`（只读；legacy 值作 expected 参与冻结/清理）；
 *    新写入主键只用纯 UUID（`encodePendingUserId`）。
 *  - 主键 TTL 600s（自首次写入起算，GET 复用不续期）；侧车 TTL 随主键剩余 PTTL（`SET PX pttl`）。
 *
 * 所有注册路径（带/不带邀请码）在 `agentBind`/`grant apply`/`usersRepo.create` 之前取同一 userId：
 * - 重试 ⇒ currency 既有 `already_bound`（同 ownerId 同代理，不消费新码）或跳过 bind；
 * - `currency.apply` 的 `actionId=signup:<userId>` 恒定 ⇒ 重放不双发赠币；
 * - `usersRepo.create` 同 id ⇒ 补齐同一用户行（保留前次绑定归属）。
 *
 * 第十四批语义：
 * - **主键读取成功即权威**：侧车读取/解析失败只 `grant=null` + warn，绝不改 userId/绝不返回 fresh UUID
 *   （仅主键 GET 本身异常才沿用 fail-open 返回 fresh UUID 不写）；仅主键非法脏值才覆盖自愈写纯 UUID；
 * - `grant` 仅在**首次即将调用 apply 前**经 `FREEZE_PENDING_GRANT_LUA`（2 keys）冻结到侧车并保留主键
 *   剩余 TTL；bind 失败或 `grant=0` 不冻结（不固化冷启 0）；已冻结/legacy JSON 含 grant 时沿用；
 * - 清理 `CLEAR_PENDING_REGISTRATION_LUA`（2 keys：主键==expected 时删主键+侧车）；失败 warn（TTL 兜底）；
 * - 第十五批：`freezePendingGrant` eval 异常有限重试（延迟 [100,300]ms、最多 3 次；返回 0 不重试；失败仍只 warn 不阻断）；
 *   legacy JSON 主键经 `NORMALIZE_LEGACY_PENDING_LUA` 归一化为纯 UUID（先侧车后主键、保留剩余 TTL；grant=null 时
 *   保留既有匹配侧车 grant；0/异常重读当前值裁决，失败回退旧值不阻断）；
 * - 残余（见 spec §5 S3）：主键/侧车非原子（侧车写失败仅 warn ⇒ 用当前 grant，后续配置变更可能 14002）、
 *   旧 pod 不读侧车（滚动窗口内 grant 变更 14002）、旧 pod 只删主键残留侧车至 TTL（userId mismatch 忽略）、
 *   TTL 外/改码异代理/孤儿绑定钱包、冻结失败退化、旧 pod 只删主键残留侧车、归一化并发/响应丢失极窄残余、真库未跑。
 */
export const REGISTER_PENDING_KEY_PREFIX = 'register:pending:';
/** 第十四批：grant 快照侧车键前缀（注意与主键前缀重叠；读取只用精确键名，测试/运维过滤须区分）。 */
export const REGISTER_PENDING_GRANT_KEY_PREFIX = 'register:pending:grant:';
/** 待完成注册 userId 保留期（U2：10 分钟；自首次写入起算，GET 复用不续期）。 */
export const REGISTER_PENDING_TTL_MS = 10 * 60 * 1000;

/** 与 acquirePhoneLock 释放同一脚本文本（先例口径；fakeRedis/测试按此前缀识别；仍用于手机号锁）。 */
export const COMPARE_AND_DELETE_LUA =
  "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";

/**
 * 冻结 grant 快照（第十四批 2-key）：主键当前值仍为 `expected` 且键有剩余 TTL 时，把快照 JSON
 * 写入侧车键并保留主键剩余 TTL（`SET ... PX pttl`，不自增；主键值不变）。
 */
export const FREEZE_PENDING_GRANT_LUA =
  "local cur = redis.call('get', KEYS[1]); if cur ~= ARGV[1] then return 0 end; local ttl = redis.call('pttl', KEYS[1]); if ttl <= 0 then return 0 end; redis.call('set', KEYS[2], ARGV[2], 'PX', ttl); return 1";

/** 清理主键+侧车（第十四批 2-key）：仅当主键当前值==expected 时同时删除主键与侧车键。 */
export const CLEAR_PENDING_REGISTRATION_LUA =
  "if redis.call('get', KEYS[1]) == ARGV[1] then redis.call('del', KEYS[1]); redis.call('del', KEYS[2]); return 1 else return 0 end";

/**
 * legacy JSON 主键归一化（第十五批 2-key）：主键当前值仍为 expected 且 PTTL>0 时，
 * 先把 grant 快照写入侧车（ARGV[3] 非空时），再把主键改为纯 UUID，两者均保留剩余 TTL。
 * 先侧车后主键：脚本中途失败时主键仍为 legacy，下次重试可覆盖侧车；不会有「主键 UUID 但侧车未写」半迁移。
 */
export const NORMALIZE_LEGACY_PENDING_LUA =
  "local cur = redis.call('get', KEYS[1]); if cur ~= ARGV[1] then return 0 end; local ttl = redis.call('pttl', KEYS[1]); if ttl <= 0 then return 0 end; if ARGV[3] ~= '' then redis.call('set', KEYS[2], ARGV[3], 'PX', ttl) end; redis.call('set', KEYS[1], ARGV[2], 'PX', ttl); return 1";

/** 第十五批：freeze eval 异常时的有限重试延迟（无新配置键；最多 3 次尝试 = 首试 + 2 重试）。 */
export const FREEZE_PENDING_GRANT_RETRY_DELAYS_MS: readonly number[] = [100, 300];

export interface FreezePendingGrantOptions {
  /** 可注入 sleep（测试断言延迟序列且不真实等待；生产默认 setTimeout）。 */
  sleep?: (ms: number) => Promise<void>;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GRANT_MAX = 1_000_000;

export interface PendingRegistration {
  userId: string;
  /** 首次 apply 前冻结的 grant 快照（侧车或 legacy JSON）；null = 尚未冻结（或 legacy 纯 UUID/冻结失败/侧车读失败）。 */
  grant: number | null;
  /** Redis 中主键当前存储的原值（供 clear 按值比较删除）。 */
  storedValue: string;
}

function phoneHash(phone: string): string {
  return createHash('sha256').update(phone.trim()).digest('hex');
}

export function registerPendingKey(phone: string): string {
  return `${REGISTER_PENDING_KEY_PREFIX}${phoneHash(phone)}`;
}

/** 第十四批：grant 侧车键（`register:pending:grant:{sha256(phone.trim())}`；精确键读写）。 */
export function registerPendingGrantKey(phone: string): string {
  return `${REGISTER_PENDING_GRANT_KEY_PREFIX}${phoneHash(phone)}`;
}

/** 新写入主键值 = 纯 UUID 字符串（旧 pod 视合法 UUID 复用，不再把 JSON 当脏值覆盖）。 */
export function encodePendingUserId(userId: string): string {
  return userId;
}

/** 第十三批 legacy JSON 值编码（仅测试 fixture/legacy 兼容用；新生产写入用 `encodePendingUserId`）。 */
export function encodePendingValue(userId: string, grant: number | null): string {
  return JSON.stringify({ userId, grant });
}

/** 第十四批：侧车速冻快照编码（JSON `{userId, grant}`）。 */
export function encodePendingGrantSnapshot(userId: string, grant: number): string {
  return JSON.stringify({ userId, grant });
}

/** 解析主键值：纯 UUID ⇒ `{userId, grant:null}`；legacy JSON（batch13）合法 ⇒ `{userId, grant}`；非法 ⇒ null。 */
export function parsePendingValue(raw: string): { userId: string; grant: number | null } | null {
  if (raw === '') return null;
  if (UUID_RE.test(raw)) return { userId: raw, grant: null };
  try {
    const obj = JSON.parse(raw) as unknown;
    if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) return null;
    const userId = (obj as { userId?: unknown }).userId;
    const grantRaw = (obj as { grant?: unknown }).grant;
    if (typeof userId !== 'string' || !UUID_RE.test(userId)) return null;
    if (grantRaw === undefined || grantRaw === null) return { userId, grant: null };
    if (
      typeof grantRaw !== 'number' ||
      !Number.isSafeInteger(grantRaw) ||
      grantRaw < 0 ||
      grantRaw > GRANT_MAX
    ) {
      return null;
    }
    return { userId, grant: grantRaw };
  } catch {
    return null;
  }
}

/** 解析侧车快照：须为合法 JSON object、`userId` 与主键 userId 一致且为 UUID、`grant` 0..1_000_000 安全整数；否则 null。 */
export function parsePendingGrantSnapshot(
  raw: string,
  expectedUserId: string,
): { userId: string; grant: number } | null {
  try {
    const obj = JSON.parse(raw) as unknown;
    if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) return null;
    const userId = (obj as { userId?: unknown }).userId;
    const grantRaw = (obj as { grant?: unknown }).grant;
    if (typeof userId !== 'string' || !UUID_RE.test(userId) || userId !== expectedUserId) return null;
    if (
      typeof grantRaw !== 'number' ||
      !Number.isSafeInteger(grantRaw) ||
      grantRaw < 0 ||
      grantRaw > GRANT_MAX
    ) {
      return null;
    }
    return { userId, grant: grantRaw };
  } catch {
    return null;
  }
}

/** 读侧车快照（独立 try/catch：读失败只 warn 并视为 grant=null；主键 userId 权威不变）。 */
async function readSidecarGrant(
  redis: Pick<Redis, 'get'>,
  phone: string,
  userId: string,
  logger: Pick<Logger, 'warn'>,
): Promise<number | null> {
  try {
    const raw = await redis.get(registerPendingGrantKey(phone));
    if (typeof raw !== 'string') return null;
    const snap = parsePendingGrantSnapshot(raw, userId);
    if (snap === null) {
      logger.warn('registration pending grant snapshot invalid; ignored');
      return null;
    }
    return snap.grant;
  } catch (err) {
    logger.warn(
      `registration pending grant snapshot read failed (grant treated as null): ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
    return null;
  }
}

/** 读取/建立本手机号待完成注册记录；仅主键 GET 异常 fail-open（返回新 UUID 不写，侧车失败不改 userId）。 */
export async function acquirePendingRegistration(
  redis: Pick<Redis, 'get' | 'set'> & Partial<Pick<Redis, 'eval'>>,
  phone: string,
  logger: Pick<Logger, 'warn'>,
): Promise<PendingRegistration> {
  const key = registerPendingKey(phone);
  let existing: string | null;
  try {
    existing = await redis.get(key);
  } catch (err) {
    logger.warn(
      `registration pending userId unavailable: ${err instanceof Error ? err.message : String(err)}`,
    );
    const fresh = randomUUID();
    return { userId: fresh, grant: null, storedValue: encodePendingUserId(fresh) };
  }

  if (typeof existing !== 'string') {
    // 主键缺失/非串：SET NX 新纯 UUID；竞败再读并按完整规则解析。
    const fresh = randomUUID();
    const value = encodePendingUserId(fresh);
    try {
      const ok = await redis.set(key, value, 'PX', REGISTER_PENDING_TTL_MS, 'NX');
      if (ok === 'OK') return { userId: fresh, grant: null, storedValue: value };
      const again = await redis.get(key);
      if (typeof again === 'string') {
        const parsed = parsePendingValue(again);
        if (parsed !== null) {
          const grant =
            parsed.grant ?? (await readSidecarGrant(redis, phone, parsed.userId, logger));
          return { userId: parsed.userId, grant, storedValue: again };
        }
      }
    } catch (err) {
      logger.warn(
        `registration pending userId unavailable: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    return { userId: fresh, grant: null, storedValue: value };
  }

  const parsed = parsePendingValue(existing);
  if (parsed === null) {
    // 脏值（含空串/坏 JSON）：无 NX 覆盖自愈写纯 UUID（TTL 自此刻起算；非 CAS，登记极窄并发覆盖残余）。
    const fresh = randomUUID();
    const value = encodePendingUserId(fresh);
    try {
      await redis.set(key, value, 'PX', REGISTER_PENDING_TTL_MS);
    } catch (err) {
      logger.warn(
        `registration pending userId unavailable: ${err instanceof Error ? err.message : String(err)}`,
      );
      return { userId: fresh, grant: null, storedValue: value };
    }
    logger.warn('registration pending userId invalid; replaced with fresh uuid');
    return { userId: fresh, grant: null, storedValue: value };
  }

  if (!UUID_RE.test(existing) && typeof redis.eval === 'function') {
    const grantKey = registerPendingGrantKey(phone);
    const sidecarPayload =
      parsed.grant !== null ? encodePendingGrantSnapshot(parsed.userId, parsed.grant) : '';
    let normalized = false;
    try {
      const res = await redis.eval(
        NORMALIZE_LEGACY_PENDING_LUA,
        2,
        key,
        grantKey,
        existing,
        parsed.userId,
        sidecarPayload,
      );
      normalized = Number(res) === 1;
    } catch (err) {
      logger.warn(
        `registration pending legacy normalize failed; re-reading current value: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
    if (normalized) {
      // 归一化成功且 legacy grant null 时保留既有匹配侧车 grant（batch14 遗留场景）。
      const grant = parsed.grant ?? (await readSidecarGrant(redis, phone, parsed.userId, logger));
      return { userId: parsed.userId, grant, storedValue: parsed.userId };
    }
    // 返回 0 或 eval 异常（含 EVAL 响应丢失）：重读主键当前实际值裁决。
    try {
      const current = await redis.get(key);
      if (typeof current === 'string') {
        const curParsed = parsePendingValue(current);
        if (curParsed !== null) {
          const grant =
            curParsed.grant ?? (await readSidecarGrant(redis, phone, curParsed.userId, logger));
          return { userId: curParsed.userId, grant, storedValue: current };
        }
      }
    } catch (err) {
      logger.warn(
        `registration pending legacy normalize re-read failed: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
    logger.warn('registration pending legacy normalize skipped; using legacy value');
  }
  if (parsed.grant !== null) {
    return { userId: parsed.userId, grant: parsed.grant, storedValue: existing };
  }
  const grant = await readSidecarGrant(redis, phone, parsed.userId, logger);
  return { userId: parsed.userId, grant, storedValue: existing };
}

/**
 * 首次即将调用 apply 前冻结 grant 快照（写入侧车键，保留主键剩余 TTL；主键值不变）。
 * 第十五批：eval 异常时有限重试（延迟 `[100,300]ms`，最多 3 次尝试）；返回 0（值变/无 TTL）不重试。
 * 全部失败只 warn 不阻断注册（用当前 grant；后续配置变更可能 14002，残余登记）。
 * 返回实际应作为 clear 期望值的 storedValue（成功/跳过/失败均为主键值 expectedValue）。
 */
export async function freezePendingGrant(
  redis: Pick<Redis, 'eval'>,
  phone: string,
  userId: string,
  expectedValue: string,
  grant: number,
  logger: Pick<Logger, 'warn'>,
  opts: FreezePendingGrantOptions = {},
): Promise<{ frozen: boolean; storedValue: string }> {
  const newValue = encodePendingGrantSnapshot(userId, grant);
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const maxAttempts = FREEZE_PENDING_GRANT_RETRY_DELAYS_MS.length + 1;
  let lastMessage = 'unknown error';
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (attempt > 1) {
      await sleep(FREEZE_PENDING_GRANT_RETRY_DELAYS_MS[attempt - 2]!);
    }
    try {
      const res = await redis.eval(
        FREEZE_PENDING_GRANT_LUA,
        2,
        registerPendingKey(phone),
        registerPendingGrantKey(phone),
        expectedValue,
        newValue,
      );
      if (Number(res) === 1) return { frozen: true, storedValue: expectedValue };
      logger.warn('registration pending grant freeze skipped (value changed or missing TTL)');
      return { frozen: false, storedValue: expectedValue };
    } catch (err) {
      lastMessage = err instanceof Error ? err.message : String(err);
      if (attempt < maxAttempts) {
        logger.warn(
          `registration pending grant freeze attempt failed (attempt=${attempt}/${maxAttempts}, will retry): ${lastMessage}`,
        );
      }
    }
  }
  logger.warn(`registration pending grant freeze failed after ${maxAttempts} attempts: ${lastMessage}`);
  return { frozen: false, storedValue: expectedValue };
}

/** create 成功后按当前期望值删除 pending 主键+侧车（主键==expected 才同时删两者；失败只 warn，TTL 兜底）。 */
export async function clearPendingUserId(
  redis: Pick<Redis, 'eval'>,
  phone: string,
  expectedValue: string,
  logger: Pick<Logger, 'warn'>,
): Promise<void> {
  try {
    await redis.eval(
      CLEAR_PENDING_REGISTRATION_LUA,
      2,
      registerPendingKey(phone),
      registerPendingGrantKey(phone),
      expectedValue,
    );
  } catch (err) {
    logger.warn(
      `registration pending userId clear failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}
