import type { Redis } from 'ioredis';

/**
 * 会话存储的唯一键拼法（user-service 写入方 / 网关只读副本，两侧字符串必须逐字一致）：
 *  - `session:{jti}`         已有令牌白名单（单张令牌，TTL=剩余有效期）
 *  - `session:user:{userId}` 用户会话索引 SET（成员=jti；TTL 7d，签发/轮换续期）
 *  - `session:user:{userId}:ver` 单调会话版本（整数；缺省 0；无 TTL；仅 revokeAll 时 INCR）
 *
 * `ver` 解决两个问题：① 旧令牌（无 ver/未入索引）在首次 revokeAll 后失效；
 * ② 索引 TTL 过期/丢失时仍能按版本拒绝旧会话。
 */
export function sessionKey(jti: string): string {
  return `session:${jti}`;
}

export function sessionIndexKey(userId: string): string {
  return `session:user:${userId}`;
}

export function sessionVersionKey(userId: string): string {
  return `session:user:${userId}:ver`;
}

/** 索引 TTL 与 refresh token 同生命周期（7 天）；每次签发/轮换都会续期。 */
export const SESSION_INDEX_TTL_SECONDS = 7 * 24 * 60 * 60;

/**
 * 原子全量吊销：SMEMBERS 索引 → DEL 每张 session:{jti} → DEL 索引 → INCR 版本。
 * KEYS[1]=索引键，KEYS[2]=版本键；ARGV[1]='session:'。
 * 返回 `{ 被索引的 jti 数, 新版本 }`。
 *
 * ⚠️ 必须在单段 Lua 内完成：中途无网络让出点，多实例并发不会看到“删了一半”的中间态；
 * 与 sign 竞态时，版本 INCR 让所有旧版本令牌立即失效（新签发若带旧版本也会被网关拒绝）。
 */
export const REVOKE_ALL_SESSIONS_LUA = `
local members = redis.call('SMEMBERS', KEYS[1])
local prefix = ARGV[1]
for i = 1, #members do
  redis.call('DEL', prefix .. members[i])
end
redis.call('DEL', KEYS[1])
local ver = redis.call('INCR', KEYS[2])
return { #members, ver }
`;

/** 解析版本值：缺失按 0；存在但非法 ⇒ 抛错（fail-closed，不静默当 0）。 */
export function parseSessionVersion(raw: string | null | undefined): number {
  if (raw === null || raw === undefined) return 0;
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) {
    throw new Error('invalid session version');
  }
  const n = Number(raw);
  if (!Number.isSafeInteger(n)) throw new Error('invalid session version');
  return n;
}

export async function readSessionVersion(redis: Redis, userId: string): Promise<number> {
  return parseSessionVersion(await redis.get(sessionVersionKey(userId)));
}

export interface RevokeAllResult {
  removed: number;
  version: number;
}

export async function revokeAllSessions(redis: Redis, userId: string): Promise<RevokeAllResult> {
  const raw = await redis.eval(
    REVOKE_ALL_SESSIONS_LUA,
    2,
    sessionIndexKey(userId),
    sessionVersionKey(userId),
    'session:',
  );
  const arr = Array.isArray(raw) ? raw : [raw];
  const removed = Number(arr[0]);
  const version = Number(arr[1]);
  if (!Number.isSafeInteger(removed) || !Number.isSafeInteger(version)) {
    throw new Error('invalid revokeAll response');
  }
  return { removed, version };
}

/** Redis glob 转义（SCAN MATCH 用）：先转义反斜杠，再 `* ? [ ]`。 */
export function escapeRedisGlob(input: string): string {
  return input.replace(/[\\*?\[\]]/g, '\\$&');
}
