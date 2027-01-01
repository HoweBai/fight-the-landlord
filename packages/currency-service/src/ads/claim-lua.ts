/**
 * 广告救助领取凭证（claim 双键）条件操作的 Lua 脚本（第十批 / 第十一批，规格 §2.6 允许的
 * 「WATCH/MULTI 或 Lua 等价物」）。纯常量模块：测试 helper 可直接导入，不引入
 * Nest 装饰器/服务依赖。
 */

/**
 * 条件删索引：仅当索引当前值 === 观察值时删除；返回 1（删除）/0（未删/缺失）。
 * KEYS[1] = `relief:claim:u:{userId}`；ARGV[1] = observed nonce。
 * 非条件 DEL 会误删并发胜者刚写入的新索引 ⇒ 同用户瞬时双凭证（违单凭证不变量）。
 */
export const CONDITIONAL_DEL_CLAIM_INDEX_LUA = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

/**
 * 条件写 done：仅当记录存在、当前值可解析且为合法 issued 记录（userId/date 为 string 且匹配
 * 预读快照、state === 'issued'、result 缺省或四枚举 string）时，`SET doneJson EX ARGV[4]`
 * 并 `DEL` 索引、返回 1；否则返回 0（幂等 no-op：不存在/已终态/竞败/畸形均不覆盖胜者 result、
 * 不删索引、不抛错）。done JSON 由应用层 `JSON.stringify` 构造以保持字段顺序。
 * KEYS[1]=relief:claim:{nonce}；KEYS[2]=relief:claim:u:{userId}；
 * ARGV[1]=doneJson、ARGV[2]=userId、ARGV[3]=date、ARGV[4]=doneTtl(172800)。
 */
export const MARK_CLAIM_DONE_LUA = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local ok, rec = pcall(cjson.decode, raw)
if not ok or type(rec) ~= 'table' then return 0 end
if type(rec.userId) ~= 'string' or type(rec.date) ~= 'string' then return 0 end
if rec.userId ~= ARGV[2] or rec.date ~= ARGV[3] then return 0 end
if rec.state ~= 'issued' then return 0 end
local r = rec.result
if r ~= nil then
  if type(r) ~= 'string' then return 0 end
  if r ~= 'granted' and r ~= 'replayed' and r ~= 'disabled' and r ~= 'balance_ok' then return 0 end
end
redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[4])
redis.call('DEL', KEYS[2])
return 1
`;

/**
 * 条件续期（第十一批，关闭 L7 残余）：仅当记录存在、可解析为 table、userId/date 为 string
 * 且匹配预读快照、state == 'issued'、result 缺省或四枚举 string，且索引当前值 === 观察 nonce
 * 时，EXPIRE 两键 ARGV[4]（900）并返回 1（两次 EXPIRE 均须返回 1）；否则返回 0
 * （零写入：绝不缩短/覆盖 done 记录、不删索引、不改值、不抛错）。
 * KEYS[1]=relief:claim:{observed}；KEYS[2]=relief:claim:u:{userId}；
 * ARGV[1]=observed nonce、ARGV[2]=expected userId、ARGV[3]=expected date、ARGV[4]=ttl(900)。
 */
export const RENEW_CLAIM_LUA = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local ok, rec = pcall(cjson.decode, raw)
if not ok or type(rec) ~= 'table' then return 0 end
if type(rec.userId) ~= 'string' or type(rec.date) ~= 'string' then return 0 end
if rec.userId ~= ARGV[2] or rec.date ~= ARGV[3] then return 0 end
if rec.state ~= 'issued' then return 0 end
local r = rec.result
if r ~= nil then
  if type(r) ~= 'string' then return 0 end
  if r ~= 'granted' and r ~= 'replayed' and r ~= 'disabled' and r ~= 'balance_ok' then return 0 end
end
if redis.call('GET', KEYS[2]) ~= ARGV[1] then return 0 end
local e1 = redis.call('EXPIRE', KEYS[1], ARGV[4])
local e2 = redis.call('EXPIRE', KEYS[2], ARGV[4])
if e1 == 1 and e2 == 1 then return 1 end
return 0
`;
