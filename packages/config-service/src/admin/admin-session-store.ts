import type { Redis } from 'ioredis';

/**
 * 管理面会话存储（S1 管理令牌吊销；config-service 是写入方，网关是只读校验方）。
 *
 * 键（两侧各自定义，字符串必须逐字一致，测试钉死）：
 *  - `admin:session:{jti}`            单张管理令牌白名单（值 JSON `{"sub":"<adminId>","role":"<role>"}`，
 *                                     TTL = ADMIN_TOKEN_TTL_SECONDS = 7200）
 *  - `admin:sessions:{adminId}`       管理会话索引 SET（成员=jti，TTL 7200，每次登录续期）
 *  - `admin:user:{adminId}:ver`       管理员令牌版本（整数字符串，无 TTL，缺省 0；撤销时 INCR）
 *
 * 版本键解决两件事：
 *  ① 索引键丢失/被淘汰时，撤销仍通过 INCR 版本让网关拒绝旧令牌（fail-closed）；
 *  ② 并发登录与撤销的竞态：`createAdminSession` 用单段 Lua **校验版本后**才写会话/索引。
 *
 * 撤销两种粒度：
 *  - `revokeAdminSessions`：删索引内全部会话 + 清索引 + 版本 INCR（停用/改角色/重置口令/CLI）；
 *  - `revokeAdminSession`：只删指定 jti 会话并 SREM 索引，**不递增版本**（管理端主动登出当前会话）。
 *
 * 所有解析非法值一律抛错（fail-closed），不静默按 0 处理。
 */
export const ADMIN_SESSION_TTL_SECONDS = 7200;
/** 单一真源（admin-auth.service.ts 导入并再导出，保持既有 import 面）。 */
export const ADMIN_TOKEN_TTL_SECONDS = ADMIN_SESSION_TTL_SECONDS;

export function adminSessionKey(jti: string): string {
  return `admin:session:${jti}`;
}

export function adminSessionIndexKey(adminId: string): string {
  return `admin:sessions:${adminId}`;
}

export function adminVersionKey(adminId: string): string {
  return `admin:user:${adminId}:ver`;
}

/**
 * 原子撤销：删索引内全部会话键 → 清索引 → 版本 INCR。
 * KEYS[1]=索引，KEYS[2]=版本键；ARGV[1]='admin:session:'。
 * 返回 `{ 索引成员数, 新版本 }`（与玩家侧 Lua 口径一致，不宣称实际删除数）。
 */
export const ADMIN_REVOKE_ALL_SESSIONS_LUA = `
local members = redis.call('SMEMBERS', KEYS[1])
local prefix = ARGV[1]
for i = 1, #members do
  redis.call('DEL', prefix .. members[i])
end
redis.call('DEL', KEYS[1])
local ver = redis.call('INCR', KEYS[2])
return { #members, ver }
`;

/**
 * 单会话撤销（管理端主动登出当前会话）：DEL 会话键 + SREM 索引成员，**不触碰版本键**。
 * KEYS[1]=admin:session:{jti}，KEYS[2]=admin:sessions:{adminId}；ARGV[1]=jti。
 * 返回 `{ removed, srem }`；幂等（重复调用 `0,0`）。
 */
export const ADMIN_REVOKE_SESSION_LUA = `
local removed = redis.call('DEL', KEYS[1])
local srem = redis.call('SREM', KEYS[2], ARGV[1])
return { removed, srem }
`;

/**
 * 原子签发：读版本键（缺失 0；非 `^\d+$` 返回 -1 fail-closed）→ 与 ARGV[4] 数值比较，
 * 不等返回 0（不写）→ 相等则 SET 会话键 EX ttl、SADD 索引、EXPIRE 索引，返回 1。
 *
 * KEYS[1]=admin:session:{jti}，KEYS[2]=admin:sessions:{adminId}，KEYS[3]=admin:user:{adminId}:ver；
 * ARGV[1]=会话 JSON，ARGV[2]=jti，ARGV[3]=ttl 秒，ARGV[4]=expectedVersion。
 */
export const ADMIN_CREATE_SESSION_LUA = `
local raw = redis.call('GET', KEYS[3])
local cur = 0
if raw then
  if not string.match(raw, '^%d+$') then
    return -1
  end
  cur = tonumber(raw)
end
if cur ~= tonumber(ARGV[4]) then
  return 0
end
redis.call('SET', KEYS[1], ARGV[1], 'EX', tonumber(ARGV[3]))
redis.call('SADD', KEYS[2], ARGV[2])
redis.call('EXPIRE', KEYS[2], tonumber(ARGV[3]))
return 1
`;

/** 解析管理版本：缺失按 0；存在但非法（非数字串/非安全整数）抛错（fail-closed）。 */
export function parseAdminVersion(raw: string | null | undefined): number {
  if (raw === null || raw === undefined) return 0;
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) {
    throw new Error('invalid admin version');
  }
  const n = Number(raw);
  if (!Number.isSafeInteger(n)) throw new Error('invalid admin version');
  return n;
}

export async function readAdminVersion(
  redis: Pick<Redis, 'get'>,
  adminId: string,
): Promise<number> {
  return parseAdminVersion(await redis.get(adminVersionKey(adminId)));
}

export interface CreateAdminSessionInput {
  jti: string;
  adminId: string;
  role: string;
  ver: number;
  ttl?: number;
}

/**
 * 原子创建管理会话。返回：
 *  - `1` 成功；
 *  - `0` 版本不匹配（调用方重试/冲突处理）；
 *  - `-1` 版本键非法（fail-closed，调用方按 503 处理）。
 */
export async function createAdminSession(
  redis: Pick<Redis, 'eval'>,
  input: CreateAdminSessionInput,
): Promise<number> {
  const ttl = input.ttl ?? ADMIN_SESSION_TTL_SECONDS;
  const raw = await redis.eval(
    ADMIN_CREATE_SESSION_LUA,
    3,
    adminSessionKey(input.jti),
    adminSessionIndexKey(input.adminId),
    adminVersionKey(input.adminId),
    JSON.stringify({ sub: input.adminId, role: input.role }),
    input.jti,
    String(ttl),
    String(input.ver),
  );
  const n = Number(raw);
  if (n !== 1 && n !== 0 && n !== -1) {
    throw new Error('invalid create session response');
  }
  return n;
}

export interface RevokeAdminSessionsResult {
  removed: number;
  version: number;
}

export interface RevokeAdminSessionResult {
  removed: number;
  srem: number;
}

function parseRevokeCount(value: unknown): number {
  if (typeof value === 'number') {
    if (Number.isSafeInteger(value) && value >= 0) return value;
    throw new Error('invalid revoke session response');
  }
  if (typeof value === 'string' && /^\d+$/.test(value)) {
    const n = Number(value);
    if (Number.isSafeInteger(n) && n >= 0) return n;
  }
  throw new Error('invalid revoke session response');
}

/** 单会话撤销：严格解析 Lua `[removed, srem]`（拒绝 null/空串/布尔/对象/长度≠2/负数/小数/超安全整数）。 */
export async function revokeAdminSession(
  redis: Pick<Redis, 'eval'>,
  jti: string,
  adminId: string,
): Promise<RevokeAdminSessionResult> {
  const raw = await redis.eval(
    ADMIN_REVOKE_SESSION_LUA,
    2,
    adminSessionKey(jti),
    adminSessionIndexKey(adminId),
    jti,
  );
  if (!Array.isArray(raw) || raw.length !== 2) {
    throw new Error('invalid revoke session response');
  }
  return {
    removed: parseRevokeCount(raw[0]),
    srem: parseRevokeCount(raw[1]),
  };
}

export async function revokeAdminSessions(
  redis: Pick<Redis, 'eval'>,
  adminId: string,
): Promise<RevokeAdminSessionsResult> {
  const raw = await redis.eval(
    ADMIN_REVOKE_ALL_SESSIONS_LUA,
    2,
    adminSessionIndexKey(adminId),
    adminVersionKey(adminId),
    'admin:session:',
  );
  const arr = Array.isArray(raw) ? raw : [raw];
  const removed = Number(arr[0]);
  const version = Number(arr[1]);
  if (!Number.isSafeInteger(removed) || !Number.isSafeInteger(version)) {
    throw new Error('invalid revokeAll response');
  }
  return { removed, version };
}
