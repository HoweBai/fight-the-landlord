/**
 * 广告救助领取凭证（claim 双键）条件操作的 Lua 脚本（第十批，规格 §2.6 允许的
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
