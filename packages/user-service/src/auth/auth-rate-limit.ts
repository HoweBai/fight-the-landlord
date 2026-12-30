import { createHash } from 'crypto';
import type { Redis } from 'ioredis';
import { ErrCode } from '@fight-the-landlord/protocol';
import { DomainError } from '../http/errors';

/** 登录/再认证失败限流常量（第三批 T1；固定安全基线，不暴露配置面）。 */
export const AUTH_FAIL_WINDOW_MS = 15 * 60_000;
export const AUTH_FAIL_THRESHOLD = 5;
export const AUTH_LOCK_BASE_MS = 60_000;
export const AUTH_LOCK_MAX_MS = 15 * 60_000;
export const AUTH_RATE_LIMIT_MESSAGE = '尝试次数过多，请稍后再试';

export interface WarnLogger {
  warn(message: string): void;
}

function phoneDigest(phone: string): string {
  return createHash('sha256').update(phone.trim()).digest('hex');
}

/** 登录失败计数键（手机号 SHA-256，不写明文）。 */
export function authLoginKey(phone: string): string {
  return `ratelimit:player-login-fail:${phoneDigest(phone)}`;
}

/** 登录锁键（手机号 SHA-256）。 */
export function authLoginLockKey(phone: string): string {
  return `ratelimit:player-login-lock:${phoneDigest(phone)}`;
}

/** 再认证失败计数键（按 userId）。 */
export function authReauthKey(userId: string): string {
  return `ratelimit:player-reauth-fail:${userId}`;
}

/** 再认证锁键（按 userId）。 */
export function authReauthLockKey(userId: string): string {
  return `ratelimit:player-reauth-lock:${userId}`;
}

/**
 * 原子记一次失败：INCR 计数、刷新窗口 TTL；达到阈值后设锁（指数退避：base × 2^(超阈值次数)，
 * 封顶 max）。KEYS[1]=失败计数键，KEYS[2]=锁键；ARGV=[windowMs, threshold, baseMs, maxMs]。
 * PX 参数取整，避免 Lua number 浮点。
 */
export const RECORD_AUTH_FAILURE_LUA = `
local count = redis.call('INCR', KEYS[1])
redis.call('PEXPIRE', KEYS[1], ARGV[1])
local threshold = tonumber(ARGV[2])
if count >= threshold then
  local excess = count - threshold
  if excess > 4 then excess = 4 end
  local lockMs = math.floor(tonumber(ARGV[3]) * (2 ^ excess) + 0.5)
  local cap = tonumber(ARGV[4])
  if lockMs > cap then lockMs = cap end
  redis.call('SET', KEYS[2], '1', 'PX', lockMs)
end
return count
`;

/** 锁命中 ⇒ 10006/429；Redis 故障 WARN 后 fail-open（正常玩家不受限流组件故障影响）。 */
export async function assertNotRateLimited(
  redis: Redis,
  lockKey: string,
  label: string,
  logger: WarnLogger,
): Promise<void> {
  try {
    const locked = await redis.get(lockKey);
    if (locked !== null) {
      throw new DomainError(ErrCode.RATE_LIMITED, AUTH_RATE_LIMIT_MESSAGE);
    }
  } catch (err) {
    if (err instanceof DomainError) throw err;
    logger.warn(`auth rate limit check unavailable (${label}): ${String(err)}`);
  }
}

export async function recordAuthFailure(
  redis: Redis,
  failKey: string,
  lockKey: string,
  label: string,
  logger: WarnLogger,
): Promise<void> {
  try {
    await redis.eval(
      RECORD_AUTH_FAILURE_LUA,
      2,
      failKey,
      lockKey,
      String(AUTH_FAIL_WINDOW_MS),
      String(AUTH_FAIL_THRESHOLD),
      String(AUTH_LOCK_BASE_MS),
      String(AUTH_LOCK_MAX_MS),
    );
  } catch (err) {
    logger.warn(`auth failure counter unavailable (${label}): ${String(err)}`);
  }
}

export async function clearAuthFailures(
  redis: Redis,
  failKey: string,
  lockKey: string,
  label: string,
  logger: WarnLogger,
): Promise<void> {
  try {
    await redis.del(failKey, lockKey);
  } catch (err) {
    logger.warn(`auth failure counter clear failed (${label}): ${String(err)}`);
  }
}
