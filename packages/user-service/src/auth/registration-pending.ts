// packages/user-service/src/auth/registration-pending.ts
import { createHash, randomUUID } from 'node:crypto';
import type { Logger } from '@nestjs/common';
import type { Redis } from 'ioredis';

/**
 * 注册重试幂等（第十二批 + 第十三批）：手机号维度的「待完成注册 userId + grant 快照」。
 *
 * 键 `register:pending:{sha256(phone.trim())}`（与手机号锁 `register:phone:*` 同口径散列，
 * 不写明文手机号）→ 值 = JSON `{"userId":"<uuid>","grant":null|<number>}`（兼容第十二批
 * 纯 UUID 字符串值 ⇒ `grant:null`）；TTL 600s（自首次写入起算，GET 复用不续期）。
 *
 * 所有注册路径（带/不带邀请码）在 `agentBind`/`grant apply`/`usersRepo.create` 之前取同一 userId：
 * - 重试 ⇒ currency 既有 `already_bound`（同 ownerId 同代理，不消费新码）或跳过 bind；
 * - `currency.apply` 的 `actionId=signup:<userId>` 恒定 ⇒ 重放不双发赠币；
 * - `usersRepo.create` 同 id ⇒ 补齐同一用户行（保留前次绑定归属）。
 *
 * 第十三批（C2）：`grant` 仅在**首次即将调用 apply 前**冻结（`freezePendingGrant`，单段脚本
 * 保留剩余 TTL 不自增）：同 `actionId` 同 delta 重放，关闭「TTL 内改 signupGrant ⇒ 14002」；
 * bind 失败或 `grant=0`（未 apply）不冻结 ⇒ 配置就绪后可取当前值（不固化冷启 0）。
 * 建用户成功后按当前期望值删除（`COMPARE_AND_DELETE_LUA`）；Redis 异常 fail-open 回退随机 UUID。
 * 残余（见 spec §5 S1）：TTL 外/改码异代理/孤儿绑定钱包（登记接受 + 只读 SQL）/滚动升级旧实例
 * 视 JSON 为脏值覆盖新 UUID 并重置 TTL/legacy 无快照仍可能 14002/冻结失败退化/脏值覆盖非 CAS。
 */
export const REGISTER_PENDING_KEY_PREFIX = 'register:pending:';
/** 待完成注册 userId 保留期（U2：10 分钟；自首次写入起算，GET 复用不续期）。 */
export const REGISTER_PENDING_TTL_MS = 10 * 60 * 1000;

/** 与 acquirePhoneLock 释放同一脚本文本（先例口径；fakeRedis/测试按此前缀识别）。 */
export const COMPARE_AND_DELETE_LUA =
  "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";

/**
 * 冻结 grant 快照（第十三批）：当前值仍为 `expected` 且键还有剩余 TTL 时写入 `newValue` 并
 * 保留剩余 TTL（`SET ... PX pttl`，不自增）。值已变/无 TTL ⇒ 0（不覆盖）。
 */
export const FREEZE_PENDING_GRANT_LUA =
  "local cur = redis.call('get', KEYS[1]); if cur ~= ARGV[1] then return 0 end; local ttl = redis.call('pttl', KEYS[1]); if ttl <= 0 then return 0 end; redis.call('set', KEYS[1], ARGV[2], 'PX', ttl); return 1";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GRANT_MAX = 1_000_000;

export interface PendingRegistration {
  userId: string;
  /** 首次 apply 前冻结的 grant 快照；null = 尚未冻结（或 legacy 值）。 */
  grant: number | null;
  /** Redis 中当前存储的原值（供 clear 按值比较删除）。 */
  storedValue: string;
}

export function registerPendingKey(phone: string): string {
  return `${REGISTER_PENDING_KEY_PREFIX}${createHash('sha256').update(phone.trim()).digest('hex')}`;
}

/** 第十三批值形态：JSON `{userId, grant}`（grant=null 表示尚未冻结）。 */
export function encodePendingValue(userId: string, grant: number | null): string {
  return JSON.stringify({ userId, grant });
}

/** 解析存储值：兼容第十二批纯 UUID 字符串（grant:null）；非法/脏值 ⇒ null。 */
export function parsePendingValue(raw: string): { userId: string; grant: number | null } | null {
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

/** 读取/建立本手机号待完成注册记录；Redis 异常 fail-open（返回新 UUID，不阻断注册）。 */
export async function acquirePendingRegistration(
  redis: Pick<Redis, 'get' | 'set'>,
  phone: string,
  logger: Pick<Logger, 'warn'>,
): Promise<PendingRegistration> {
  const key = registerPendingKey(phone);
  try {
    const existing = await redis.get(key);
    if (typeof existing === 'string') {
      const parsed = parsePendingValue(existing);
      if (parsed !== null) {
        return { userId: parsed.userId, grant: parsed.grant, storedValue: existing };
      }
      const fresh = randomUUID();
      const freshValue = encodePendingValue(fresh, null);
      // 键存在但值非法（含空串/坏 JSON/非法字段）：无 NX 覆盖自愈（TTL 自此刻起算；非 CAS，登记极窄并发覆盖残余）。
      await redis.set(key, freshValue, 'PX', REGISTER_PENDING_TTL_MS);
      logger.warn('registration pending userId invalid; replaced with fresh uuid');
      return { userId: fresh, grant: null, storedValue: freshValue };
    }
    const fresh = randomUUID();
    const freshValue = encodePendingValue(fresh, null);
    const ok = await redis.set(key, freshValue, 'PX', REGISTER_PENDING_TTL_MS, 'NX');
    if (ok === 'OK') return { userId: fresh, grant: null, storedValue: freshValue };
    const again = await redis.get(key);
    if (typeof again === 'string') {
      const parsed = parsePendingValue(again);
      if (parsed !== null) {
        return { userId: parsed.userId, grant: parsed.grant, storedValue: again };
      }
    }
    return { userId: fresh, grant: null, storedValue: freshValue }; // 极窄竞态：不写回，回退新 UUID。
  } catch (err) {
    logger.warn(
      `registration pending userId unavailable: ${err instanceof Error ? err.message : String(err)}`,
    );
    const fresh = randomUUID();
    return { userId: fresh, grant: null, storedValue: encodePendingValue(fresh, null) };
  }
}

/**
 * 首次即将调用 apply 前冻结 grant 快照（保留剩余 TTL，不续期）。
 * 返回实际应作为 clear 期望值的 storedValue（冻结成功=新值；跳过期/失败=旧值，clear 可能不命中 → TTL 兜底）。
 */
export async function freezePendingGrant(
  redis: Pick<Redis, 'eval'>,
  phone: string,
  userId: string,
  expectedValue: string,
  grant: number,
  logger: Pick<Logger, 'warn'>,
): Promise<{ frozen: boolean; storedValue: string }> {
  const newValue = encodePendingValue(userId, grant);
  try {
    const res = await redis.eval(
      FREEZE_PENDING_GRANT_LUA,
      1,
      registerPendingKey(phone),
      expectedValue,
      newValue,
    );
    if (Number(res) === 1) return { frozen: true, storedValue: newValue };
    logger.warn('registration pending grant freeze skipped (value changed or missing TTL)');
    return { frozen: false, storedValue: expectedValue };
  } catch (err) {
    logger.warn(
      `registration pending grant freeze failed: ${err instanceof Error ? err.message : String(err)}`,
    );
    return { frozen: false, storedValue: expectedValue };
  }
}

/** create 成功后按当前期望值删除 pending 键（GET==expectedValue 才 DEL；失败只 warn，TTL 兜底）。 */
export async function clearPendingUserId(
  redis: Pick<Redis, 'eval'>,
  phone: string,
  expectedValue: string,
  logger: Pick<Logger, 'warn'>,
): Promise<void> {
  try {
    await redis.eval(COMPARE_AND_DELETE_LUA, 1, registerPendingKey(phone), expectedValue);
  } catch (err) {
    logger.warn(
      `registration pending userId clear failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}
