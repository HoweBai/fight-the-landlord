import type { Redis } from 'ioredis';

/**
 * 会话存储的唯一键拼法（user-service 写入方 / 网关只读副本，两侧字符串必须逐字一致）：
 *  - `session:{jti}`         已有令牌白名单（单张令牌；值为会话族 `sid`；上线前存量值 `'1'` 视为无 sid；
 *                            TTL=剩余有效期；只判 `EXISTS` 的读方不受值语义影响）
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

/** sid 合法形状：非空 string 且不是 legacy 哨兵 `'1'`。 */
export function normalizeSid(raw: unknown): string | undefined {
  return typeof raw === 'string' && raw.length > 0 && raw !== '1' ? raw : undefined;
}

/**
 * 解析 `session:{jti}` 的值：
 *  - null/undefined/空串/'1'（上线前存量 legacy 哨兵）⇒ undefined（无 sid）
 *  - 其它非空 string ⇒ sid
 */
export function parseSessionSid(raw: string | null | undefined): string | undefined {
  if (raw == null) return undefined;
  return normalizeSid(raw);
}

/** 索引 TTL 与 refresh token 同生命周期（7 天）；每次签发/轮换都会续期。 */
export const SESSION_INDEX_TTL_SECONDS = 7 * 24 * 60 * 60;

export interface IssueSessionPairParams {
  userId: string;
  accessJti: string;
  refreshJti: string;
  /** session:{jti} 的值：会话族 sid，legacy 为 '1'。 */
  sessionValue: string;
  accessTtl: number;
  refreshTtl: number;
  indexTtl: number;
}

/**
 * 原子签发会话对（第十一批）：TYPE 预检索引（set/none，否则 `invalid-state` 零写入）→
 * SADD 两个 jti → EXPIRE 索引 7d → 两条 SET session:{jti}（值 `sid ?? '1'`，EX 2h/7d）。
 * KEYS[1]=session:{accessJti}、KEYS[2]=session:{refreshJti}、KEYS[3]=session:user:{userId}；
 * ARGV[1]=sessionValue、ARGV[2]=accessTtl、ARGV[3]=refreshTtl、ARGV[4]=accessJti、
 * ARGV[5]=refreshJti、ARGV[6]=indexTtl。返回单元素状态数组：ok/invalid-state。
 * 索引先于会话键写入（脚本中途异常最坏为索引含无键成员，不会留下未入索引的可存活会话键）。
 * 与 `ROTATE_SESSION_LUA`/登出族/`revokeAll` 在 Redis 内完全串行化，关闭登录/注册签发四条
 * 非原子写入的半写入/孤儿会话键窗口。
 */
export const ISSUE_SESSION_PAIR_LUA = `
local idxType = redis.call('TYPE', KEYS[3])
local idxTypeName = idxType.ok or idxType
if idxTypeName ~= 'set' and idxTypeName ~= 'none' then
  return { 'invalid-state' }
end
redis.call('SADD', KEYS[3], ARGV[4], ARGV[5])
redis.call('EXPIRE', KEYS[3], ARGV[6])
redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2])
redis.call('SET', KEYS[2], ARGV[1], 'EX', ARGV[3])
return { 'ok' }
`;

export async function issueSessionPair(
  redis: Pick<Redis, 'eval'>,
  params: IssueSessionPairParams,
): Promise<'ok'> {
  const raw = await redis.eval(
    ISSUE_SESSION_PAIR_LUA,
    3,
    sessionKey(params.accessJti),
    sessionKey(params.refreshJti),
    sessionIndexKey(params.userId),
    params.sessionValue,
    String(params.accessTtl),
    String(params.refreshTtl),
    params.accessJti,
    params.refreshJti,
    String(params.indexTtl),
  );
  if (!Array.isArray(raw) || raw.length !== 1 || typeof raw[0] !== 'string') {
    throw new Error('invalid issue session pair response');
  }
  if (raw[0] === 'ok') return 'ok';
  if (raw[0] === 'invalid-state') throw new Error('invalid issue session pair state');
  throw new Error('invalid issue session pair response');
}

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

/**
 * 原子登出会话族：删除索引内值 == sid 的 `session:{jti}` 并 SREM；
 * 再显式 DEL/SREM 当前 access/refresh jti（索引缺失/未登记兜底）。
 * KEYS[1]=session:user:{userId}；ARGV[1]='session:'、ARGV[2]=sid、
 * ARGV[3]=accessJti、ARGV[4]=refreshJti（可空串）。不触碰版本键。
 */
export const REVOKE_SESSION_FAMILY_LUA = `
local members = redis.call('SMEMBERS', KEYS[1])
local prefix = ARGV[1]
local sid = ARGV[2]
local removed = 0
local srem = 0
for i = 1, #members do
  local m = members[i]
  local key = prefix .. m
  if redis.call('GET', key) == sid then
    removed = removed + redis.call('DEL', key)
    srem = srem + redis.call('SREM', KEYS[1], m)
  end
end
for j = 3, #ARGV do
  local jti = ARGV[j]
  if jti ~= '' then
    removed = removed + redis.call('DEL', prefix .. jti)
    srem = srem + redis.call('SREM', KEYS[1], jti)
  end
end
return { removed, srem }
`;

export interface RevokeSessionFamilyResult {
  removed: number;
  srem: number;
}

export async function revokeSessionFamily(
  redis: Pick<Redis, 'eval'>,
  userId: string,
  sid: string,
  accessJti: string,
  refreshJti?: string,
): Promise<RevokeSessionFamilyResult> {
  if (!normalizeSid(sid)) throw new Error('invalid session family response');
  const raw = await redis.eval(
    REVOKE_SESSION_FAMILY_LUA,
    1,
    sessionIndexKey(userId),
    'session:',
    sid,
    accessJti,
    refreshJti ?? '',
  );
  if (!Array.isArray(raw) || raw.length !== 2) {
    throw new Error('invalid session family response');
  }
  const nums: number[] = [];
  for (let i = 0; i < 2; i += 1) {
    const v = raw[i];
    if (typeof v === 'number') {
      nums.push(v);
    } else if (typeof v === 'string' && /^(0|[1-9]\d*)$/.test(v)) {
      nums.push(Number(v));
    } else {
      throw new Error('invalid session family response');
    }
  }
  if (!nums.every((n) => Number.isSafeInteger(n) && n >= 0)) {
    throw new Error('invalid session family response');
  }
  return { removed: nums[0], srem: nums[1] };
}

export type RotateSessionResult = 'ok' | 'expired';

export interface RotateSessionParams {
  userId: string;
  oldRefreshJti: string;
  /** 旧 refresh 令牌 claims.ver ?? 0；非安全非负整数按版本失配处理。 */
  expectedVersion: number;
  newAccessJti: string;
  newRefreshJti: string;
  /** session:{jti} 的值：会话族 sid，legacy 为 '1'。 */
  sessionValue: string;
  accessTtl: number;
  refreshTtl: number;
  indexTtl: number;
}

/**
 * 原子轮换（第十批）：版本校验/失配清理 → TYPE 预检 → DEL 占用旧 refresh →
 * SREM 旧 refresh → SADD 新 access/refresh → EXPIRE 索引 → 两条 SET 新会话键（EX 2h/7d）。
 * KEYS[1]=session:{oldRefreshJti}、KEYS[2]=session:{newAccessJti}、
 * KEYS[3]=session:{newRefreshJti}、KEYS[4]=session:user:{userId}、
 * KEYS[5]=session:user:{userId}:ver；
 * ARGV[1]=oldRefreshJti、ARGV[2]=expectedVersion(十进制串或空串)、ARGV[3]=newAccessJti、
 * ARGV[4]=newRefreshJti、ARGV[5]=sessionValue、ARGV[6]=accessTtl、ARGV[7]=refreshTtl、
 * ARGV[8]=indexTtl。返回单元素状态数组：ok/expired/invalid-version/invalid-state。
 * 索引更新先于会话键写入：脚本中途失败最坏为「旧 refresh 已消费、无可用新对」，fail-closed。
 * 不触碰旧 access jti、不触碰版本键（不 INCR）。
 */
export const ROTATE_SESSION_LUA = `
local rawVer = redis.call('GET', KEYS[5])
if not rawVer then rawVer = '0' end
if type(rawVer) ~= 'string' or not string.match(rawVer, '^%d+$') then
  return { 'invalid-version' }
end
local curVer = tonumber(rawVer)
if not curVer or curVer > 9007199254740991 then
  return { 'invalid-version' }
end
local idxType = redis.call('TYPE', KEYS[4])
local idxTypeName = idxType.ok or idxType
if idxTypeName ~= 'set' and idxTypeName ~= 'none' then
  return { 'invalid-state' }
end
local expArg = ARGV[2]
local expOk = expArg ~= '' and string.match(expArg, '^%d+$') ~= nil
local expVer = nil
if expOk then
  expVer = tonumber(expArg)
  if not expVer or expVer > 9007199254740991 then
    expOk = false
  end
end
if not expOk or curVer ~= expVer then
  redis.call('DEL', KEYS[1])
  redis.call('SREM', KEYS[4], ARGV[1])
  return { 'expired' }
end
if redis.call('DEL', KEYS[1]) ~= 1 then
  return { 'expired' }
end
redis.call('SREM', KEYS[4], ARGV[1])
redis.call('SADD', KEYS[4], ARGV[3], ARGV[4])
redis.call('EXPIRE', KEYS[4], ARGV[8])
redis.call('SET', KEYS[2], ARGV[5], 'EX', ARGV[6])
redis.call('SET', KEYS[3], ARGV[5], 'EX', ARGV[7])
return { 'ok' }
`;

export async function rotateSession(
  redis: Pick<Redis, 'eval'>,
  params: RotateSessionParams,
): Promise<RotateSessionResult> {
  const expectedArg =
    typeof params.expectedVersion === 'number' &&
    Number.isSafeInteger(params.expectedVersion) &&
    params.expectedVersion >= 0
      ? String(params.expectedVersion)
      : '';
  const raw = await redis.eval(
    ROTATE_SESSION_LUA,
    5,
    sessionKey(params.oldRefreshJti),
    sessionKey(params.newAccessJti),
    sessionKey(params.newRefreshJti),
    sessionIndexKey(params.userId),
    sessionVersionKey(params.userId),
    params.oldRefreshJti,
    expectedArg,
    params.newAccessJti,
    params.newRefreshJti,
    params.sessionValue,
    String(params.accessTtl),
    String(params.refreshTtl),
    String(params.indexTtl),
  );
  if (!Array.isArray(raw) || raw.length !== 1 || typeof raw[0] !== 'string') {
    throw new Error('invalid rotate session response');
  }
  const status = raw[0];
  if (status === 'ok') return 'ok';
  if (status === 'expired') return 'expired';
  if (status === 'invalid-version') throw new Error('invalid session version');
  if (status === 'invalid-state') throw new Error('invalid rotate session state');
  throw new Error('invalid rotate session response');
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
