# 玩家会话族 sid 收口实现计划（2026-12-31）

> 依据：`docs/superpowers/specs/2026-12-31-session-sid-family-design.md`（已通过设计对抗审查并修订，提交 `05c1a5c`）。
> 流程：每任务 TDD（写红测 → 跑红 → 最小实现 → 跑绿 → 单独 commit）；不夹带无关重构。
> 提交尾行按 CLAUDE.md：`Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。
> 环境：无 pnpm/Docker/Redis；用 `npm -C <pkg> test/lint`、`node scripts/...`；protocol/client/admin 不改（仍全量验证）；真栈 conformance 不跑（只 `tools/conformance test/lint`），真实 Redis opt-in 契约默认 skip 并记录。
> ⚠️ mock 注入时机：`issuePair`/`register`/`login` 会调用 `redis.get`（版本）与 `redis.set`/`sadd`/`expire`/`eval`；故障注入（`get.mockRejectedValueOnce`/`eval.mockRejectedValueOnce`/`del.mockRejectedValueOnce`）必须放在令牌签发**之后**，避免被签发阶段消耗。

## Global Constraints

- 只改本任务需要的文件；不新增配置键、协议字段/错误码、DB 迁移、新 Redis 键、新 pub/sub 频道；不改 `mcp`/设备绑定/refresh 原子防重放/`revokeAll` 版本递增/管理 logout/改密重置封禁踢线；不改客户端与协议枚举；不改 conformance。
- `sid` 规范化口径（user-service 共用，`session-store.ts` 导出）：
  ```ts
  export function normalizeSid(raw: unknown): string | undefined {
    return typeof raw === 'string' && raw.length > 0 && raw !== '1' ? raw : undefined;
  }
  export function parseSessionSid(raw: string | null | undefined): string | undefined {
    if (raw == null) return undefined;
    return normalizeSid(raw);
  }
  ```
- `session:{jti}` 值：新签发写 `sid ?? '1'`（TTL 2h/7d 不变）；`session:user:{userId}` 索引与 TTL 7d 不变；`REVOKE_ALL_SESSIONS_LUA` 不改。
- 族撤销 Lua（`session-store.ts`）：
  - `REVOKE_SESSION_FAMILY_LUA`：`KEYS[1]=session:user:{userId}`；`ARGV[1]='session:'`、`ARGV[2]=sid`、`ARGV[3]=accessJti`、`ARGV[4]=refreshJti`（无则 `''`）；遍历 `SMEMBERS`，`GET prefix..m == sid` ⇒ `DEL` + `SREM`；再 `for j = 3, #ARGV` 对非空 `ARGV[j]` `DEL` + `SREM`；`return { removed, srem }`；不含 `INCR`/不碰版本键。
  - `revokeSessionFamily(redis, userId, sid, accessJti, refreshJti?)`：先 `if (!normalizeSid(sid)) throw new Error('invalid session family response')`；`eval(REVOKE_SESSION_FAMILY_LUA, 1, sessionIndexKey(userId), 'session:', sid, accessJti, refreshJti ?? '')`；严格解析：`Array.isArray(raw) && raw.length === 2`；**按索引 0/1 循环取 `raw[i]`**（防稀疏数组空洞）；每项须 `typeof === 'number'` 或 `typeof === 'string' && /^(0|[1-9]\d*)$/.test(v)`；再校验 `Number.isSafeInteger(n) && n >= 0`；否则抛 `Error('invalid session family response')`；Redis 异常上抛。
- `TokenService`：`TokenClaims` 增 `sid?: string`；`issuePair` 生成 `sid=randomUUID()`；`rotate` 传 `normalizeSid(claims.sid)`；`sign` 内也调用 `normalizeSid(sid)` 仅合法 sid 写入（`ver` 后）；`sessionState(jti)` 返回 `{present:boolean; sid?:string}`（`raw == null` ⇒ `{present:false}`；`parseSessionSid` undefined ⇒ `{present:true}`）；`revokeFamily(accessJti, refreshJti, userId, sid): Promise<RevokeSessionFamilyResult>`（返回 `{removed,srem}`）；Redis/响应/非法 sid 异常统一 `DomainError(UPSTREAM_UNAVAILABLE)`。`token.service.ts` import：`normalizeSid`、`parseSessionSid`、`revokeSessionFamily`、`type RevokeSessionFamilyResult`（返回类型实际使用，满足 `noUnusedLocals`）。
- `AuthService.logout` 顺序与分支（见 spec D4/§3.3）：
  1. `sessionState(accessJti)`（GET 失败 ⇒ 503 无副作用、不发布）；
  2. refresh verify best-effort（捕获 `sub/jti`，`sid: normalizeSid(claims.sid)`；失败忽略）；
  3. `eventUserId = userId || refreshClaims?.sub`；`sid = session.sid ?? (!session.present ? refreshClaims?.sid : undefined)`；
  4. `sid && eventUserId`：`sameUserRefresh = refreshClaims && refreshClaims.sub === eventUserId ? refreshClaims : undefined`；`revokeFamily(accessJti, sameUserRefresh?.jti, eventUserId, sid)`（失败 ⇒ 503 不发布）；成功 `logger.log('logout family revoked userId=... removed=... srem=...')`；若 `refreshClaims && !sameUserRefresh` 另 best-effort `tokens.revoke(refreshClaims.jti, refreshClaims.sub)`；
  5. 否则：若 `sid && !eventUserId` 记 warn `logout family skipped: missing userId`；`logger.log('logout legacy fallback userId=... jti=...')`；`await tokens.revoke(accessJti, userId)`（失败 ⇒ 503 不发布）；refresh 若解析成功 best-effort `tokens.revoke(refreshClaims.jti, refreshClaims.sub)`（失败忽略）；
  6. `eventUserId` 存在 ⇒ `publishSessionLogout(redis, eventUserId, accessJti, logger, sid)`（失败 warn 不抛）。
- `publishSessionLogout(redis,userId,jti,logger,sid?)`：payload `{userId, reason:'logout', jti, ...(normalizeSid(sid) ? {sid: normalizeSid(sid)} : {})}`，键序固定，无 version；`publishSessionRevoked` 不变。
- 网关 parse：`p.sid` 若存在须非空 string（logout）；非 logout 带 `sid` 或 `jti` ⇒ null；logout 保留非空 `jti`、禁止 `version`；返回对象仅含存在的 sid 键。
- 网关 meta：`verifyClient` payload 增 `sid?: string`，仅非空 string 取用；返回对象/`indexUserSocket` 仅在 `sid !== undefined` 时写入 `sid` 键；`UserSocketMeta` 增 `sid?: string`。
- 网关 logout 匹配：`eventSid = typeof event.sid === 'string' && event.sid.length > 0 ? event.sid : undefined`；对 meta：`sidMatch = !!eventSid && typeof meta.sid === 'string' && meta.sid.length > 0 && meta.sid === eventSid`；`if (!sidMatch && meta.jti !== event.jti) continue;`；缺 jti 首段防御保留；其他 reason 分支/帧/宽限/计时器逐字不变。
- 测试：先红后绿；每次 commit 前跑定向测试 + lint。既有断言不得弱化：`auth.service.test` 的 access 失败语义拆为 legacy `del` 失败与族路径 `get`/`eval` 失败；`token.service.test` set 调用次数仍 2；`proxy.gateway.test` 无 sid 载荷 meta 严格不含 `sid` 键。类型闸：测试非法参数用 `as never`。

---

## Task 1：user-service `session-store` sid 规范化与会话族撤销 Lua

**Files**
- `packages/user-service/src/auth/session-store.ts`
- `packages/user-service/test/session-store.test.ts`
- `packages/user-service/test/session-store.redis-contract.test.ts`

**Steps（TDD）**
1. 红测：
   - `session-store.test.ts`：
     - import `normalizeSid`、`parseSessionSid`、`REVOKE_SESSION_FAMILY_LUA`、`revokeSessionFamily`。
     - `normalizeSid`：`null`/`undefined`/`''`/`'1'`/`1`/`{}` ⇒ undefined；`'sid-1'`/UUID ⇒ 原值；`parseSessionSid` 对 `null`/`undefined`/`''`/`'1'` ⇒ undefined、`'sid-1'` ⇒ `'sid-1'`。
     - Lua 文本断言（按真实 Lua 形态，避免自相矛盾）：含 `SMEMBERS`、`GET`、`DEL`、`SREM`、`KEYS[1]`、`ARGV[1]`、`ARGV[2]`、`for j = 3, #ARGV`、`ARGV[j]`，不含 `INCR`（**不**断言 `ARGV[3]`/`ARGV[4]` 字面量）。
     - `revokeSessionFamily(redis,'u1','sid-1','a1','r1')` 调 `eval(REVOKE_SESSION_FAMILY_LUA, 1, 'session:user:u1', 'session:', 'sid-1', 'a1', 'r1')`；无 refresh 时最后参数 `''`；非法 sid（`''`/`'1'`/`1 as never`）抛 `invalid session family response` 且不调 eval。
     - 响应解析：`[1,'2']` ⇒ `{removed:1,srem:2}`、`[0,0]` ⇒ `{removed:0,srem:0}`；`null`/`''`/`true`/`{}`/`[]`/`[1]`/`[1,2,3]`/`[-1,0]`/`[1.5,0]`/`['abc',0]`/`['01',0]`/`[9007199254740992,0]`/`new Array(2)` ⇒ reject `invalid session family response`；eval 异常上抛。
     - **fake Redis 语义测试（非 opt-in，JS 模拟 Lua 行为）**：在测试内建轻量 fake（`store: Map<string,string>`、`sets: Map<string,Set<string>>`、`eval` 对 `REVOKE_SESSION_FAMILY_LUA` 按 Lua 逻辑实现）：
       - 预置 `session:user:u1` 索引 `{a1,a2,r2,a3,r3,legacy,ghost}`；`a1/a2/r2` 值 `'sid-1'`、`a3/r3` 值 `'sid-2'`、`legacy` 值 `'1'`、`ghost` 无键、`other` 值 `'sid-1'`（不在索引）、`x1` 值 `'sid-1'`（不在索引，作为显式 jti）；
       - `revokeSessionFamily(fake,'u1','sid-1','a1','x1')` ⇒ `a1/a2/r2/x1` 删除、`a3/r3/legacy/other` 保留、索引剩 `{a3,r3,legacy,ghost}`、版本键不变；计数按模拟精确断言（`a1/a2/r2` 扫描匹配 3 + `x1` 显式 1；显式 `a1` DEL 第二次 0/SREM 0 ⇒ `{removed:4,srem:3}`）；
       - 再调用同参 ⇒ `{removed:0,srem:0}`（需在 fake 中 `DEL` 计数按实际存在）。
   - `session-store.redis-contract.test.ts`（opt-in，新增 `itRedis` 用例，期望钉死、不写条件措辞）：
     - `userId = contract-family-${Date.now()}`；预置：`a1`/`a2`/`r2` 值 `sid1`、`a3`/`r3` 值 `sid2`、`legacy` 值 `'1'`、`other` 值 `sid1`（不入索引）、`ghost`（不建键但入索引）；`sadd(sessionIndexKey(userId),'a1','a2','r2','a3','r3','legacy','ghost')`；
     - `revokeSessionFamily(redis,userId,sid1,'a1','r2')` ⇒ `{removed:3,srem:3}`；a1/a2/r2 不存在，a3/r3/legacy/other 存在，索引含 a3/r3/legacy/ghost 且不含 a1/a2/r2，`sessionVersionKey(userId)` 不存在；
     - 二次调用 ⇒ `{removed:0,srem:0}`；
     - 第二用户 `user2` 不建索引，设 `x1`=sidX、`x2`=sidX；`revokeSessionFamily(redis,user2,sidX,'x1')` ⇒ `{removed:1,srem:0}`，x1 删除、x2 保留；
     - finally 删除所有创建键（session keys、索引、版本键）并 `quit`。
2. 跑红：`npm -C packages/user-service test -- --run test/session-store.test.ts`。
3. 最小实现（`session-store.ts`）：
   - 顶部注释更新 `session:{jti}` 值 = sid（legacy `'1'` 视为无 sid；只判 EXISTS 的读方不受影响）。
   - 新增 `normalizeSid`、`parseSessionSid`、`REVOKE_SESSION_FAMILY_LUA`、`RevokeSessionFamilyResult`、`revokeSessionFamily`（按 Global Constraints：索引循环严格解析、sid 前置校验）。
4. 跑绿：`npm -C packages/user-service test -- --run test/session-store.test.ts`；`npm -C packages/user-service run lint`。
5. Commit：`feat(auth): 会话存储支持 sid 与会话族撤销 Lua`。

---

## Task 2：user-service `TokenService` sid 签发/轮换/查询/族撤销

**Files**
- `packages/user-service/src/auth/token.service.ts`
- `packages/user-service/test/token.service.test.ts`

**Steps（TDD）**
1. 红测（`token.service.test.ts`）：
   - import：在既有 `../src/auth/session-store` import 中增 `REVOKE_SESSION_FAMILY_LUA`；`sessionKey` 已有。
   - `fakeRedis.eval` 增 `REVOKE_SESSION_FAMILY_LUA` 分支（真实模拟：`args=[indexKey,prefix,sid,accessJti,refreshJti]`；`members=[...sets.get(indexKey)]`；对 `store.get(prefix+m) === sid` 的成员 `store.delete`、`sets.get(indexKey).delete(m)`（成功才计）计 `removed/srem`；再对 `accessJti`/`refreshJti` 非空执行 `store.delete`（存在则 removed+1）与集合 `delete`（存在则 srem+1）；集合清空则 `sets.delete(indexKey)`；返回 `[removed,srem]`）；保留既有 `REVOKE_ALL_SESSIONS_LUA` 分支，其它脚本仍抛 unexpected eval。
   - `issuePair`：`expect(access.sid).toBeTruthy(); expect(refresh.sid).toBe(access.sid);` `redis.store.get(sessionKey(access.jti)) === access.sid`、refresh 同；两次 issuePair 的 sid 不同；TTL 断言保持。
   - `rotate`：`nextAccess.sid === firstAccess.sid`、`nextRefresh.sid === firstAccess.sid`；新会话值同为该 sid；旧 access 键仍在、索引含旧 access + 新对；mcp/ver 既有断言保持。
   - legacy 轮换：`new JwtService({ secret: 'test-secret' }).sign({ sub:'u1', phone:'13800000000', jti:'legacy-r', typ:'refresh', ver:0 }, { expiresIn: REFRESH_TOKEN_TTL_SECONDS })`；`redis.store.set(sessionKey('legacy-r'),'1')` 并入索引；`rotate(legacy)` ok ⇒ 新对 `sid` undefined、两枚新会话值 `'1'`；另测 claims `sid:''` 与 `sid:'1'` 的 refresh 轮换后同样无 sid/值 `'1'`。
   - `sessionState`（**在 issuePair/rotate 之后注入 get mock**）：无键 ⇒ `{present:false}`；在**未签发**的独立 key 上 `redis.get.mockResolvedValueOnce(null)` ⇒ `{present:false}`、`mockResolvedValueOnce(undefined as never)` ⇒ `{present:false}`；`store.set(sessionKey('s1'),'1')` ⇒ `{present:true}` 且无 sid；`store.set(sessionKey('s2'),'')` ⇒ `{present:true}` 无 sid；`store.set(sessionKey('s3'),'sid-1')` ⇒ `{present:true,sid:'sid-1'}`；`get` 抛错（先 `mockRejectedValueOnce` 后直接调 `sessionState`）⇒ `DomainError(UPSTREAM_UNAVAILABLE)`。
   - `revokeFamily`：issue P1 → rotate P2（同 sid）→ 再 issue P3（不同 sid）；`revokeFamily(P2.access.jti, P2.refresh.jti, 'u1', sid1)` ⇒ `{removed:3,srem:3}`；A1/A2/R2 键删除且不在索引、P3 键与索引保留；`eval` 抛错、返回非法响应（`['x',0]`）、`sid:''`/`sid:'1'` ⇒ `DomainError(UPSTREAM_UNAVAILABLE)`（非法 sid 断言 `eval` 未被调用）。
   - 既有 `revokeAll` 用例（removed=4 等）保持绿。
2. 跑红：`npm -C packages/user-service test -- --run test/token.service.test.ts`。
3. 最小实现（`token.service.ts`）：
   - import `normalizeSid`、`parseSessionSid`、`revokeSessionFamily`、`type RevokeSessionFamilyResult`（from `./session-store`）。
   - `TokenClaims` 增 `sid?: string`；`issuePair` → `const sid = randomUUID(); return this.issuePairAtVersion(user, ver, sid);`；`rotate` → `this.issuePairAtVersion({...}, expectedVer, normalizeSid(claims.sid))`；`issuePairAtVersion(user, ver, sid?: string)` 归一 `const familySid = normalizeSid(sid)`；两次 `sign(..., familySid)`；两枚 `set` 值 `familySid ?? '1'`；`Promise.all` 结构/SADD/EXPIRE 保持。
   - `sign(user, typ, ttl, ver, sid?)`：内部 `const familySid = normalizeSid(sid)`；payload `{sub,phone,jti,typ,ver, ...(familySid ? {sid: familySid} : {})}`；`mcp` 保持仅 true。
   - 新增 `sessionState`、`revokeFamily`（按 Global Constraints，返回 `Promise<RevokeSessionFamilyResult>`）。
   - 头注补 sid/值说明。
4. 跑绿：`npm -C packages/user-service test -- --run test/token.service.test.ts`；`npm -C packages/user-service run lint`。
5. Commit：`feat(auth): 令牌签发/轮换携带 sid 并支持族撤销`。

---

## Task 3：user-service 登出族撤销、事件 sid 与日志

**Files**
- `packages/user-service/src/auth/session-revocation.ts`
- `packages/user-service/src/auth/auth.service.ts`
- `packages/user-service/src/users/users.controller.ts`（仅注释）
- `packages/user-service/test/session-revocation.test.ts`
- `packages/user-service/test/auth.service.test.ts`

**Steps（TDD）**
1. 红测：
   - `session-revocation.test.ts`：
     - `publishSessionLogout(redis,'u1','jti-1',logger,'sid-1')` ⇒ `publish('session:revoked', JSON.stringify({userId:'u1',reason:'logout',jti:'jti-1',sid:'sid-1'}))`（`Object.keys` 顺序断言 `['userId','reason','jti','sid']`）；无 sid / `''` / `'1'` / `1 as never` ⇒ payload 无 `sid` 键；失败只 warn 既有断言保持。
   - `auth.service.test.ts`：
     - import 增：`sessionKey`、`REVOKE_SESSION_FAMILY_LUA`（from `../src/auth/session-store`）；`REFRESH_TOKEN_TTL_SECONDS` 若需手工 legacy 令牌则从 `../src/auth/token.service` import；`normalizeSid` 不直接需要。
     - `fakeRedis.eval` 在 `REVOKE_ALL_SESSIONS_LUA` 分支后、`RECORD_AUTH_FAILURE_LUA` 兜底前新增 `REVOKE_SESSION_FAMILY_LUA` 分支：`[indexKeyRaw,prefixRaw,sidRaw,aRaw,rRaw]`；用 `live()` 读值=String(sidRaw) 的成员，`store.delete` + `set.delete`（成功才计）；对 `aRaw`/`rRaw` 非空：`live(prefix+jti)` 存在则删并 removed+1，集合有则删 srem+1；集合空则 `sets.delete`；返回 `[removed,srem]`。**注意 fakeRedis 无 `store` 出口，测试只能用 `redisMock.del`/`redisMock.set`/`redisMock.peek`/`redisMock.sets`。**
     - 既有「logout 删掉两个 jti」保持绿；事件断言（约 292/310 行）更新为包含 `sid: access.sid` 且无 version。
     - 新增：`rotate` 后 `logout(newAccess.jti, newPair.refreshToken, userId)` ⇒ 旧 access A1、新 access A2、新 refresh R2 均不活跃；索引不含三者；**同用户另一登录**用 `await tokens.issuePair({ id: res.user.id, phone: res.user.phone }, 0)` 创建（`otherAccess.sub === res.user.id`、`otherAccess.sid !== newAccess.sid`）⇒ 其 access/refresh 键仍活跃且索引保留；版本键不变；publish payload `{userId, reason:'logout', jti:A2.jti, sid: newAccess.sid}`；logger.log 含 `logout family revoked` 与 `removed=`。
     - 新增：无 userId 但有 refreshToken ⇒ 用 refresh claims.sub/sid 族撤销、发布含 sid。
     - 新增：access 键已缺失（先 `await redisMock.del(sessionKey(access.jti))`）但 refresh 可验签 ⇒ 族仍撤销（旧 access 等）、事件含 sid、resolve。
     - 新增：legacy 令牌（用 `new JwtService({secret:'test-secret'}).sign` 签无 sid access/refresh，`await redisMock.set(sessionKey(key),'1')`，`redisMock.sets` 预置索引；refresh token 用于 logout；带 `userId`）⇒ 仅删当前 access/refresh，同用户其他会话保留，索引移除当前成员，事件无 `sid` 键；logger.log 含 `logout legacy fallback`。
     - 新增：legacy 无 `userId` 有 refresh：`logout(access.jti, refreshToken)` ⇒ access 删除但索引成员保留（既有 `tokens.revoke(accessJti, undefined)` 行为，不误断言索引清空）。
     - 新增：access 值 `'1'`（legacy）但 refresh claims 带合法 sid（手工签带 sid 的 refresh、`set(sessionKey(refreshJti),'sid-a')`、同 sid 另一 access 预置）⇒ 仍走 legacy（不族撤销；另一同 sid access 保留；事件无 sid）。
     - 新增：refresh 无效（传 `'bad-refresh'`）但 access 有效 + userId ⇒ 族撤销成功、事件含 sid。
     - 新增：同一用户两次 `tokens.issuePair`（同 id、不同 sid）；以 session1 登出并传 session2 的 refreshToken（access 存在，sid1）：`sameUserRefresh` 为真 ⇒ session2 的 refresh jti 被族 Lua 显式删除（键不存在、索引移除），session2 的 access 保留、其 sid 族其余不受影响。
     - 新增：跨用户 refresh（手工签 `sub:'u2'` 的 refresh，预置 `set(sessionKey(u2Jti),'1')` 与 `sadd(sessionIndexKey('u2'), u2Jti)`；以 u1 access + userId=u1 登出并传该 refresh）：族 Lua 不删 u2 key（u2 key 仍存在）；随后 `tokens.revoke(refresh.jti, 'u2')` 生效 ⇒ u2 key 删除、u2 索引移除该 jti、u1 索引不含 u2 jti（断言 `redisMock.peek`/`redisMock.sets`；可辅以 `redisMock.del` 被以 `sessionKey(u2Jti)` 调用的断言，不写“第二次调用”）。
     - 新增：access 键缺失 + 提交的 refresh 属于同用户另一 sid ⇒ 回退使用 refresh claims.sid 撤销该 sid 族（接受边界，按 spec §5 登记：同用户另一 sid 的 access 也被删）。
     - 新增：`sessionState` 带 sid 但无 userId 且无 refresh ⇒ warn `logout family skipped: missing userId`、access 被删、不发布。
     - **重写**既有 `logout 发布失败只 warn 不阻断；access 吊销失败仍抛 503 且不发布` 用例为 4 个用例（删除旧第二段，避免旧流程与新实现冲突）：
       ① 族路径 `eval` 前置失败：签发后 `redisMock.eval.mockRejectedValueOnce(new Error('redis down'))` → logout reject `UPSTREAM_UNAVAILABLE`、publish 未调用、access/refresh 键仍在（fake 未执行脚本）；
       ② `sessionState` `get` 失败：签发后 `redisMock.get.mockRejectedValueOnce(new Error('redis down'))` → 同上、键仍在；
       ③ legacy 路径 `del` 失败：手工 legacy access/refresh（值 `'1'`）签发后 `redisMock.del.mockRejectedValueOnce` → reject `UPSTREAM_UNAVAILABLE`、不发布；
       ④ publish reject：`redisMock.publish.mockRejectedValueOnce` → logout resolve、access 已删、warn 含 `session revocation publish failed`。
     - 既有登录/注册/改密/重置/封锁/reauth 等测试保持绿。
2. 跑红：`npm -C packages/user-service test -- --run test/session-revocation.test.ts test/auth.service.test.ts`。
3. 最小实现：
   - `session-revocation.ts`：import `normalizeSid` from `./session-store`；`SessionRevocationEvent` 增 `sid?: string`；`publishSessionLogout(redis,userId,jti,logger,sid?)` 按 Global Constraints；头注补 sid。
   - `auth.service.ts`：import `normalizeSid` from `./session-store`；`logout` 按 Global Constraints（refreshClaims 的 `sid: normalizeSid(claims.sid)`；日志；分支顺序）。
   - `users.controller.ts`：logout 方法注释补「session 族 sid 撤销（旧令牌退化为当前 access/refresh）」。
4. 跑绿：`npm -C packages/user-service test -- --run test/session-revocation.test.ts test/auth.service.test.ts test/auth.controller.test.ts test/account-security.service.test.ts`；`npm -C packages/user-service run lint`。
5. Commit：`feat(auth): 玩家登出撤销会话族并发布会话族 sid 事件`。

---

## Task 4：api-gateway 订阅解析 logout `sid`

**Files**
- `packages/api-gateway/src/gateway/session-revocation.subscriber.ts`
- `packages/api-gateway/test/session-revocation.subscriber.test.ts`

**Steps（TDD）**
1. 红测（`session-revocation.subscriber.test.ts`）：
   - parse 合法含/不含 sid：`{userId:'u1',reason:'logout',jti:'jti-1',sid:'sid-1'}` ⇒ 同对象；无 sid ⇒ 无 sid 键（`'sid' in parsed === false`）；`sid:'1'` 作为非空 string 接受（与 D6 一致）。
   - 非法新增：`sid:''`、`sid:1`、`sid:null`、`{userId:'u1',reason:'banned',sid:'sid-1'}`、`{userId:'u1',reason:'password_changed',version:1,sid:'sid-1'}`；既有非法列表保留。
   - 消息分发：带 sid 的 logout 事件原样调 `proxy.kickUserForRevocation`；多副本两 subscriber 均收到含 sid 事件；既有用例保持。
2. 跑红：`npm -C packages/api-gateway test -- --run test/session-revocation.subscriber.test.ts`。
3. 最小实现：`session-revocation.subscriber.ts` 按 Global Constraints 修改（`SessionRevocationEvent` 增 `sid?`；parse 严格；头注补 sid）。
4. 跑绿：`npm -C packages/api-gateway test -- --run test/session-revocation.subscriber.test.ts`；`npm -C packages/api-gateway run lint`。
5. Commit：`feat(gateway): 会话撤销订阅解析 logout 事件 sid`。

---

## Task 5：api-gateway socket 元数据 `sid` 与踢线匹配

**Files**
- `packages/api-gateway/src/gateway/proxy.gateway.ts`
- `packages/api-gateway/test/proxy.gateway.test.ts`

**Steps（TDD）**
1. 红测（`proxy.gateway.test.ts` S2 describe）：
   - 握手元数据：`jwt.verify.mockReturnValueOnce(accessPayload({ jti:'jti-s', sid:'sid-1' }))` 建连 ⇒ `socketUsers.get(id)` 为 `{userId:'user-1',jti:'jti-s',ver:0,sid:'sid-1'}`；既有无 sid 用例保持且断言 `'sid' in meta === false`；`accessPayload({ sid: 123 })`/`{ sid: '' }` 建连 ⇒ meta 不含 sid 键（`'sid' in meta === false`）。
   - sid 族匹配（**逐连接 `mockReturnValueOnce` 固定夹具，不用默认/通配 mockReturnValue**）：
     - A：`mockReturnValueOnce(accessPayload({jti:'jti-1',sid:'s1'}))`；B：`mockReturnValueOnce(accessPayload({jti:'jti-2',sid:'s1'}))`；C：`mockReturnValueOnce(accessPayload({jti:'jti-3',sid:'s2'}))`；均同用户 `user-1` 建连；清空 emitted/disconnect mock。
     - 事件 `{userId:'user-1',reason:'logout',jti:'jti-2',sid:'s1'}` ⇒ 返回 2；A+B 收帧 `{code:10004,message:'已退出登录',reason:'logout'}`、unindex、25ms 后 `disconnect(true)`；C 无 emit/未 disconnect/仍在 userSockets/socketUsers。
   - 回退/并集（每例独立建连或复用明确 meta 设置）：
     - 事件无 sid + meta 有 sid：jti 相同踢、不同不踢；
     - 事件有 sid + meta 无 sid：jti 相同踢、不同不踢；
     - event/meta sid 均存在但不同且 jti 不同 ⇒ 不踢；
     - sid 不同但 jti 相同 ⇒ 踢（H1 修正）；
     - meta 有 sid 但缺 jti（`socketUsers.set(id,{userId:'user-1',sid:'s1',ver:0} as never)`）、事件 sid 相同且 jti 非空 ⇒ 踢；
     - meta 缺失（`socketUsers.delete`/手造）⇒ 不踢；
     - `ver` 高/低不影响 sid 匹配；
     - 直调 `sid: 123 as never` 或 `sid: ''` 按缺省回退 jti（相同踢/不同不踢）。
   - 缺/空 jti 防御（有无 socket 两态 0+warn）、emit 抛错仍清理、停机 timer、既有密码类/封禁用例保持绿。
2. 跑红：`npm -C packages/api-gateway test -- --run test/proxy.gateway.test.ts`。
3. 最小实现（`proxy.gateway.ts`）：
   - `UserSocketMeta` 增 `sid?: string`；`verifyClient` payload 增 `sid?: string`，返回 `{userId,jti,ver} & {sid?}`（仅非空 string）；`handleConnection` 解构 `sid` 并传 `{userId,jti,ver, ...(sid!==undefined?{sid}:{})}`；`indexUserSocket` 仅 `meta.sid !== undefined` 时写入 sid 键。
   - `kickUserForRevocation` 按 Global Constraints 的 `sidMatch` 并集规则；注释同步（头注 R28、socketUsers/verifyClient/kick 注释）。
4. 跑绿：`npm -C packages/api-gateway test -- --run test/proxy.gateway.test.ts test/proxy-shutdown.test.ts test/session-revocation.subscriber.test.ts`；`npm -C packages/api-gateway run lint`。
5. Commit：`feat(gateway): 踢线按 sid 会话族匹配并保留 jti 精确兜底`。

---

## Task 6：文档、台账与残余注记

**Files**
- `docs/design.md`
- `docs/ops/first-deploy.md`
- `docs/superpowers/plans/deviation-ledger.md`
- `docs/superpowers/specs/2026-12-31-logout-session-revocation-design.md`
- `docs/superpowers/specs/2026-12-31-session-revocation-realtime-design.md`
- `docs/superpowers/specs/2026-12-31-account-security-design.md`

**Steps**
1. 按 spec §1.1 S6、§3.5（测试与文档变更面）、§5 逐项更新：
   - `docs/design.md`：
     - §5.1 令牌载荷 `{sub, phone, jti, typ, ver, sid?, mcp?, exp, iat}`；`rotate` 保留 `sid`；`session:{jti}` 值=sid（legacy `'1'` 无 sid）；登出族撤销（同 sid 全部 jti + 索引 SREM；旧轮换 access 失效；不同 sid 不受影响；legacy 退化；日志）；`session:revoked` logout 载荷增加可选 `sid`；网关 socket 元数据 `{userId,jti,ver,sid?}` 与匹配（jti 精确 OR sid 相等）；残余收窄（旧轮换 access 登出即失效 [有 sid]；legacy/旧实例混跑降级、索引丢失无版本兜底、EVAL 响应歧义、并发窗口、多页签 R35、边界输入、at-most-once/best-effort、旧客户端保留）；依赖说明补玩家会话键持久化/不淘汰。顺带订正 L758 P8 历史注记「登出双删」补注（现按会话族撤销）与 L762 轮换保留 sid。
     - §7.1 `ProxyGateway` socketUsers 元数据增 `sid?`、logout 匹配规则（jti OR sid）；`kickUserForRevocation` 说明；SessionRevocationSubscriber 载荷说明。
     - §7.2 实时撤销事件：`AuthService.logout` 发布 `{ userId, reason:'logout', jti: accessJti, sid? }` + 族撤销/log 说明。
     - §10.1 `session:{jti}` 值=sid（legacy `'1'`；只判 EXISTS 读方不变；持久化/不淘汰要求）；`session:user:{userId}` 备注补登录族撤销 SREM；`session:revoked` 载荷补 `sid?`。无新增键。
     - §11 残余②更新：族 sid 关闭「旧轮换 access 登出后仍有效」「REST 轮换后 WS 按 jti 不命中」；保留/新增残余（legacy、旧实例降级、索引丢失、EVAL 响应歧义、并发窗口、多页签 R35、边界输入、at-most-once、best-effort、旧客户端）；①管理面不变。
   - `docs/ops/first-deploy.md`：
     - 玩家实时踢线段更新：登出族 sid 语义、事件带 `sid`、网关 sid/jti 匹配、旧轮换 access 被撤销与 WS 命中（有 sid）、残余清单（legacy/旧实例混跑降级、索引丢失无版本兜底、EVAL 响应歧义、多页签 R35、边界输入、at-most-once/best-effort、旧客户端）。
     - 升级/回滚段（约 1169 行）：说明玩家会话键 `session:{jti}`（新值=sid；旧值 `'1'` 兼容）与 `session:user:{userId}` 需 Redis 持久化并避免淘汰；索引丢失后果（旧轮换 access 留至 TTL，无版本兜底；登录/改密/重置或 TTL 收敛）；混合/回滚期旧 user-service 处理 rotate 会降级 sid 链，先全量替换 user-service 再开放流量/接受窗口内重登。
   - `docs/superpowers/plans/deviation-ledger.md` R28 注记追加第八批：sid 会话族收口（关闭旧轮换 access 残余与 REST 轮换 WS 不命中；残余：legacy 链/旧实例混跑、索引丢失、EVAL 响应歧义、并发窗口、多页签 R35、边界输入、at-most-once/best-effort、旧客户端）；保留历史文本。
   - 第七批 `2026-12-31-logout-session-revocation-design.md` §0/§5/D12 残余与 `2026-12-31-session-revocation-realtime-design.md` §0/R28 行/§5/D13 追加第八批收窄注记；`2026-12-31-account-security-design.md` §5 残余 1 追加第八批注记。保留历史并收窄残余。
2. 验证：`grep` 检查旧结论（「REST 轮换 access 后旧 jti」「登出双删」「登出不踢线」「无服务端 logout」等）仅剩历史注记且已标第八批收窄；`node scripts/verify-admin-static.mjs`、`node scripts/verify-monitoring.mjs`。
3. Commit：`docs: 同步玩家会话族 sid 收口设计/运维/台账与残余注记`。

---

## 回归命令与预期

- `npm -C packages/protocol test`、`npm -C packages/protocol run lint`（未改，验证 dist/测试）
- `npm -C packages/user-service test`、`npm -C packages/user-service run lint`
- `npm -C packages/api-gateway test`、`npm -C packages/api-gateway run lint`
- `npm -C packages/config-service test`、`npm -C packages/config-service run lint`
- `npm -C packages/shared test`、`npm -C packages/shared run lint`
- `npm -C packages/payment-service test`、`npm -C packages/payment-service run lint`
- `npm -C packages/room-service test`、`npm -C packages/room-service run lint`
- `npm -C packages/robot-service test`、`npm -C packages/robot-service run lint`
- `npm -C packages/currency-service test`、`npm -C packages/currency-service run lint`
- `npm -C apps/client test`、`npm -C apps/client run lint`
- `npm -C tools/conformance test`、`npm -C tools/conformance run lint`
- `node scripts/verify-admin-static.mjs`
- `node scripts/admin-players-probe.mjs`
- `node scripts/admin-config-tabs-probe.mjs`
- `node scripts/verify-monitoring.mjs`
- 有 Redis：`REDIS_CONTRACT_URL=redis://127.0.0.1:6379 npm -C packages/user-service test -- --run test/session-store.redis-contract.test.ts`、`npm -C packages/api-gateway test -- --run test/session-revocation.redis-contract.test.ts`
- 无 Docker 不跑真栈 conformance（登记边界）；无 `REDIS_CONTRACT_URL` 时 user-service `session-store.redis-contract` 与 api-gateway `session-revocation.redis-contract` skip 并记录；`git status` 干净。

## 计划对抗审查记录

### 独立对抗审查（2026-12-31，独立 reviewer）

结论：阻断 2（B1–B2）、高 7（H1–H7）、低 7（L1–L7），已全部吸收修订：

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| B1 | 阻断 | Lua 文本断言要求 `ARGV[3]`/`ARGV[4]`，与实际 Lua 形态 `for j = 3, #ARGV`/`ARGV[j]` 矛盾，按计划必红无法转绿 | 已改 Task 1：文本断言改为真实形态（`ARGV[1]`/`ARGV[2]`/`for j = 3, #ARGV`/`ARGV[j]`），不要求 `ARGV[3]`/`ARGV[4]` 字面量。 |
| B2 | 阻断 | Task 3 测试使用 `auth.service.test.ts` fakeRedis 不存在的 `store` 出口 | 已改 Task 3：改用现有 API（`redisMock.del`/`set`/`peek`/`sets`）；明确 import `sessionKey`/`REVOKE_SESSION_FAMILY_LUA`；Global Constraints/步骤注明。 |
| H1 | 高 | `AuthService.logout` refresh fallback 的 sid 未规范化，legacy `'1'` 会进族路径并 503 | 已改 Global Constraints/Task 3：`refreshClaims.sid = normalizeSid(claims.sid)`；补「access 键缺失 + refresh claims sid `'1'`/非串 ⇒ legacy 不 503/事件无 sid」测试。 |
| H2 | 高 | 既有 access 失败测试旧第二段不重写会与新实现冲突（del mock 不会被消费） | 已改 Task 3：明确**重写**该 `it` 为 ① eval 前置失败 ② get 失败 ③ legacy del 失败 ④ publish reject 四用例，删除旧第二段；注明 mock 注入在签发之后。 |
| H3 | 高 | `register` 再次调用生成新 userId，同用户另一登录测试假绿 | 已改 Task 3：改用 `tokens.issuePair({id: res.user.id, phone: res.user.phone}, 0)` 并断言 `sub` 相同、sid 不同。 |
| H4 | 高 | import/未使用类型/lint 风险：`RevokeSessionFamilyResult`、测试缺 import、数字 sid 传参 TS2345 | 已改 Global Constraints/Task 1/2：`revokeFamily` 返回 `Promise<RevokeSessionFamilyResult>`；明确 token.service/token.service.test/auth.service.test import 清单；非法 sid 用 `as never`。 |
| H5 | 高 | Task 5 A/B/C 夹具描述含糊，默认 `accessPayload()` 无 sid 会导致 A 漏踢/ mock 泄漏 | 已改 Task 5：逐连接 `jwt.verify.mockReturnValueOnce(accessPayload({...sid}))` 固定 A/B/C 夹具，删除问号/默认表述。 |
| H6 | 高 | 缺少非 opt-in 的 session-store fake 语义测试，契约期望有“条件性”措辞 | 已改 Task 1：`session-store.test.ts` 增 fake Redis 语义用例（同 sid/异 sid/legacy `'1'`/缺失键成员/索引外 jti/二次全 0，精确计数 `{removed:4,srem:3}`）；契约期望钉死 `{removed:3,srem:3}`/`{removed:0,srem:0}`/`{removed:1,srem:0}`，删条件措辞。 |
| H7 | 高 | 跨用户 refresh 用例「`del` 第二次调用」断言与实现不符且未预置 u2 | 已改 Task 3：预置 u2 session 键与 u2 索引；断言 u2 key 删除、u2 索引移除该 jti、u1 索引不含；删除“第二次调用”措辞。 |
| L1 | 低 | `sign` 内未兑现 `normalizeSid` | 已改 Global Constraints/Task 2：`sign` 内部也调用 `normalizeSid`。 |
| L2 | 低 | 严格响应解析对稀疏数组/前导零有漏洞 | 已改 Global Constraints/Task 1 与 spec：按索引循环取 `raw[i]`、数字串正则 `^(0\|[1-9]\d*)$`；补 `new Array(2)`/`'01'` 负例。 |
| L3 | 低 | mock 注入时机未写明，易被签发阶段消耗 | 已加计划头部 ⚠️ 与 Task 2/3 注释：故障 mock 在签发后注入。 |
| L4 | 低 | legacy 无 userId 时 access 索引残留未说明 | 已改 Task 3 与 spec §5：补 legacy 无 userId + refresh 测试（access 删、索引成员保留）并登记既有行为残余。 |
| L5 | 低 | access 键缺失 + 同用户另一 sid / 异用户 refresh 的 fallback 边界未覆盖 | 已改 Task 3 与 spec §5：补「access 缺失 + 另一 sid refresh 回退撤销该 sid 族」接受边界测试与内部信任前提/残余注记。 |
| L6 | 低 | Task 6 引用不存在的 §3.7；design L758/L762 与旧 spec §0/R28 行可再钉准 | 已改 Task 6：引用改 §1.1 S6/§3.5/§5；加入 design L758/L762 订正与旧 spec §0/R28 行注记。 |
| L7 | 低 | 小测试缺口：sessionState null、revokeFamily sid ''、logout sid '1' 接受、网关直调 sid ''、meta 空 sid 两态 | 已补入 Task 2/4/5 判据；Task 5 补直调 `sid:''` 与 meta 空 sid 的 jti 相同/不同两态。 |

修订后可按 Task 1–6 开工。

## 代码审查记录

### 独立对抗代码审查（2026-12-31，独立 reviewer，范围 `5e0f44e..HEAD`）

结论：**Critical 0 / Important 0**；Minor 6（M1–M6），处置如下：

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| M1 | Minor | 计划「执行状态」未回填、spec §8 无代码审查记录 | 已在本文件与 spec §8 回填执行状态、审查记录、提交 SHA 与全量验证结果（本提交）。 |
| M2 | Minor | `proxy.gateway.ts` 类头注/socketUsers/verifyClient 仍写「已建 WS 不因登出断开」「userId/jti/ver」 | 已更新为 `{userId,jti,ver,sid?}`、logout 按 `jti` 精确或 `sid` 相等、残余指引（`77b0ba0`，纯注释）。 |
| M3 | Minor | ops/spec 写索引丢失后旧轮换 access 可由「登录」收敛，与实现不符 | 已改为「改密/重置 `revokeAll`、封禁旗或 TTL 自然过期；重新登录不清除旧 access」（`77b0ba0`）。 |
| M4 | Minor | `docs/client-protocol.md` 与 protocol `messages.ts` 注释仍写「按 jti 踢当前会话」 | 按 spec D9「协议面/客户端零改动」**不改**；服务端行为已按 sid/jti 匹配并在 design §5.1/§7.1/§11 记录，协议文案作为已知遗留文案登记于交付报告。 |
| M5 | Minor | 缺少「ver 高低不影响 sid 匹配」显式用例 | 已在 `proxy.gateway.test.ts` 并集用例补 `ver:99 + sid 命中`（`77b0ba0`）。 |
| M6 | Minor | 契约测试固定全局 jti 键名，并行共用 Redis 可能互删；真实 Lua 本机 skip | 已改用 `contract-family-${Date.now()}-${random}-*` 唯一键并随机后缀（`77b0ba0`）；无 `REDIS_CONTRACT_URL` 时 user-service 2 条 + api-gateway 1 条契约 skip，须权威轮/有 Redis 环境执行。 |

核实通过项：Lua 参数/计数/不碰版本、sid 规范化与严格解析、TokenService 签发/轮换/legacy、logout 顺序与分支/日志/失败语义/发布时机、事件载荷字段序、网关 parse 严格性与 jti/sid 并集匹配/meta 条件写入、其他 reason 与缺 jti 防御未变、既有断言未弱化、无无关改动/无新配置键/错误码/协议/DB/Redis 键/客户端/conformance 改动；文档/台账/旧 spec 注记已同步（M3/M4 除外）。

## 执行状态

- [x] Task 1–6 按 TDD 红→绿→独立 commit 完成：
  - 设计 spec `05c1a5c`；计划 `5348af7`；计划修订 + spec 细节 `94fc0d6`。
  - Task 1 `e3a2d9f` session-store sid/族撤销 Lua。
  - Task 2 `ebb1bc2` TokenService sid 签发/轮换/查询/族撤销。
  - Task 3 `aded32c` AuthService 登出族撤销/事件 sid/日志。
  - Task 4 `f8bf5ad` api-gateway 订阅解析 sid。
  - Task 5 `34ca3fe` api-gateway socket meta sid/并集匹配。
  - Task 6 `9090478` 文档/台账/旧 spec 注记。
- [x] 独立代码审查（`5e0f44e..77b0ba0`）：Critical 0 / Important 0；Minor M1–M3/M5/M6 已修（`77b0ba0` + 本次回填），M4 按 D9 不改协议文档/注释并登记。
- [x] 全量验证（2026-12-31/2027-01-01）：
  - `packages/protocol`：46 文件 / 564 测试通过；lint 通过。
  - `packages/user-service`：40 passed / 1 skipped 文件，643 passed / 2 skipped 测试（`session-store.redis-contract` opt-in skip）；lint 通过。
  - `packages/api-gateway`：30 passed / 1 skipped 文件，589 passed / 1 skipped 测试（`session-revocation.redis-contract` opt-in skip）；lint 通过。
  - `packages/config-service`：28 passed / 1 skipped 文件，567 passed / 3 skipped 测试；lint 通过。
  - `packages/shared`：74 文件 / 886 测试 + hz-performance 1 测试通过；lint 通过。
  - `packages/payment-service`：19 文件 / 470 测试通过；lint 通过。
  - `packages/room-service`：75 文件 / 1259 测试通过；lint 通过。
  - `packages/robot-service`：19 文件 / 160 测试通过；lint 通过。
  - `packages/currency-service`：56 文件 / 633 测试通过；lint 通过。
  - `apps/client`：189 passed / 2 skipped 文件，2621 passed / 2 skipped 测试；lint 通过。
  - `tools/conformance`：8 文件 / 85 测试通过；lint 通过（未改 conformance 源码，无 Docker 不跑真栈）。
  - 静态闸/探针：`verify-admin-static.mjs` 1231 checks、`admin-players-probe.mjs`、`admin-config-tabs-probe.mjs`、`verify-monitoring.mjs` 303 checks、`admin-agents-probe.mjs`、`admin-mahjong-subtabs-probe.mjs` 全部通过。
  - 环境边界：无 `REDIS_CONTRACT_URL`（user-service 2 条 + api-gateway 1 条 Redis 契约 skip，真实 Lua 未在本机执行）；无 Docker 未跑真栈 conformance；须权威轮/有 Redis 环境执行契约命令。
- [x] 工作区干净；未推送、未部署、未打 tag、未合并 master。
