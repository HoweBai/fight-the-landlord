// packages/user-service/src/auth/registration-pending.ts
import { createHash, randomUUID } from 'node:crypto';
import type { Logger } from '@nestjs/common';
import type { Redis } from 'ioredis';

/**
 * 注册重试幂等（第十二批）：手机号维度的「待完成注册 userId」。
 *
 * 键 `register:pending:{sha256(phone.trim())}`（与手机号锁 `register:phone:*` 同口径散列，
 * 不写明文手机号）→ 值 = userId（UUID 字符串）；TTL 600s（**自首次写入起算，GET 复用不续期**）。
 *
 * 所有注册路径（带/不带邀请码）在 `agentBind`/`grant apply`/`usersRepo.create` 之前取同一 userId：
 * - 重试 ⇒ currency 既有 `already_bound`（同 ownerId 同代理，不消费新码）或跳过 bind；
 * - `currency.apply` 的 `actionId=signup:<userId>` 恒定 ⇒ 重放不双发赠币；
 * - `usersRepo.create` 同 id ⇒ 补齐同一用户行（保留前次绑定归属）。
 * 建用户成功后按值删除（`COMPARE_AND_DELETE_LUA`）；Redis 异常 fail-open 回退随机 UUID。
 * 残余（见 spec §5 S1）：TTL 外/改码异代理/重试窗口内 signupGrant 变更/孤儿绑定钱包登记接受。
 */
export const REGISTER_PENDING_KEY_PREFIX = 'register:pending:';
/** 待完成注册 userId 保留期（U2：10 分钟；自首次写入起算，GET 复用不续期）。 */
export const REGISTER_PENDING_TTL_MS = 10 * 60 * 1000;

/** 与 acquirePhoneLock 释放同一脚本文本（先例口径；fakeRedis/测试按此前缀识别）。 */
export const COMPARE_AND_DELETE_LUA =
  "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function registerPendingKey(phone: string): string {
  return `${REGISTER_PENDING_KEY_PREFIX}${createHash('sha256').update(phone.trim()).digest('hex')}`;
}

/** 读取/建立本手机号待完成注册 userId；Redis 异常 fail-open（返回新 UUID，不阻断注册）。 */
export async function acquirePendingUserId(
  redis: Pick<Redis, 'get' | 'set'>,
  phone: string,
  logger: Pick<Logger, 'warn'>,
): Promise<string> {
  const key = registerPendingKey(phone);
  try {
    const existing = await redis.get(key);
    if (typeof existing === 'string' && UUID_RE.test(existing)) return existing;
    const fresh = randomUUID();
    if (typeof existing === 'string') {
      // 键存在但值非合法 UUID（含空串）：无 NX 覆盖自愈（TTL 自此刻起算；非 CAS，登记极窄并发覆盖残余）。
      await redis.set(key, fresh, 'PX', REGISTER_PENDING_TTL_MS);
      logger.warn('registration pending userId invalid; replaced with fresh uuid');
      return fresh;
    }
    const ok = await redis.set(key, fresh, 'PX', REGISTER_PENDING_TTL_MS, 'NX');
    if (ok === 'OK') return fresh;
    const again = await redis.get(key);
    if (typeof again === 'string' && UUID_RE.test(again)) return again;
    return fresh; // 极窄竞态：不写回，回退新 UUID（行为同现状）。
  } catch (err) {
    logger.warn(
      `registration pending userId unavailable: ${err instanceof Error ? err.message : String(err)}`,
    );
    return randomUUID();
  }
}

/** create 成功后按值删除 pending 键（GET==userId 才 DEL；失败只 warn，TTL 兜底）。 */
export async function clearPendingUserId(
  redis: Pick<Redis, 'eval'>,
  phone: string,
  userId: string,
  logger: Pick<Logger, 'warn'>,
): Promise<void> {
  try {
    await redis.eval(COMPARE_AND_DELETE_LUA, 1, registerPendingKey(phone), userId);
  } catch (err) {
    logger.warn(
      `registration pending userId clear failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}
