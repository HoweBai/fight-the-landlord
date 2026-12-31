# 玩家会话族 sid 收口实现计划（2026-12-31）

> 依据：`docs/superpowers/specs/2026-12-31-session-sid-family-design.md`（已通过设计对抗审查并修订，提交 `05c1a5c`）。
> 流程：每任务 TDD（写红测 → 跑红 → 最小实现 → 跑绿 → 单独 commit）；不夹带无关重构。
> 提交尾行按 CLAUDE.md：`Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。
> 环境：无 pnpm/Docker/Redis；用 `npm -C <pkg> test/lint`、`node scripts/...`；protocol/client/admin 不改（仍全量验证）；真栈 conformance 不跑（只 `tools/conformance test/lint`），真实 Redis opt-in 契约默认 skip 并记录。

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
  - `REVOKE_SESSION_FAMILY_LUA`：`KEYS[1]=session:user:{userId}`；`ARGV[1]='session:'`、`ARGV[2]=sid`、`ARGV[3]=accessJti`、`ARGV[4]=refreshJti`（无则 `''`）；遍历 `SMEMBERS`，`GET prefix..m == sid` ⇒ `DEL` + `SREM`；再对非空 `ARGV[3]`/`ARGV[4]` `DEL` + `SREM`；`return { removed, srem }`；不含 `INCR`/不碰版本键。
  - `revokeSessionFamily(redis, userId, sid, accessJti, refreshJti?)`：先 `normalizeSid(sid)` 否则抛 `Error('invalid session family response')`；`eval(REVOKE_SESSION_FAMILY_LUA, 1, sessionIndexKey(userId), 'session:', sid, accessJti, refreshJti ?? '')`；严格解析 `Array.isArray && length===2`、每项 number 或 `/^\d+$/` string、安全整数 ≥0，否则抛 `Error('invalid session family response')`；Redis 异常上抛。
- `TokenService`：`TokenClaims` 增 `sid?: string`；`issuePair` 生成 `sid=randomUUID()`；`rotate` 传 `normalizeSid(claims.sid)`；`sign` 仅合法 sid 写入 `sid`（`ver` 后）；`sessionState(jti)` 返回 `{present:boolean; sid?:string}`（`raw == null` ⇒ `{present:false}`；`parseSessionSid` undefined ⇒ `{present:true}`）；`revokeFamily(accessJti, refreshJti, userId, sid)` 返回 `{removed,srem}`；Redis/响应/非法 sid 异常统一 `DomainError(UPSTREAM_UNAVAILABLE)`。
- `AuthService.logout` 顺序与分支（见 spec D4/§3.3）：
  1. `sessionState(accessJti)`（GET 失败 ⇒ 503 无副作用、不发布）；
  2. refresh verify best-effort（捕获 `sub/jti/sid`；失败忽略）；
  3. `eventUserId = userId || refreshClaims?.sub`；`sid = session.sid ?? (!session.present ? refreshClaims?.sid : undefined)`；
  4. `sid && eventUserId`：`sameUserRefresh = refreshClaims && refreshClaims.sub === eventUserId ? refreshClaims : undefined`；`revokeFamily(accessJti, sameUserRefresh?.jti, eventUserId, sid)`（失败 ⇒ 503 不发布）；成功 `logger.log('logout family revoked userId=... removed=... srem=...')`；若 `refreshClaims && !sameUserRefresh` 另 best-effort `tokens.revoke(refreshClaims.jti, refreshClaims.sub)`；
  5. 否则：若 `sid && !eventUserId` 记 warn `logout family skipped: missing userId`；`logger.log('logout legacy fallback userId=... jti=...')`；`await tokens.revoke(accessJti, userId)`（失败 ⇒ 503 不发布）；refresh 若解析成功 best-effort `tokens.revoke(refreshClaims.jti, refreshClaims.sub)`（失败忽略）；
  6. `eventUserId` 存在 ⇒ `publishSessionLogout(redis, eventUserId, accessJti, logger, sid)`（失败 warn 不抛）。
- `publishSessionLogout(redis,userId,jti,logger,sid?)`：payload `{userId, reason:'logout', jti, ...(normalizeSid(sid) ? {sid: normalizeSid(sid)} : {})}`，键序固定，无 version；`publishSessionRevoked` 不变。
- 网关 parse：`p.sid` 若存在须非空 string（logout）；非 logout 带 `sid` 或 `jti` ⇒ null；logout 保留非空 `jti`、禁止 `version`；返回对象仅含存在的 sid 键。
- 网关 meta：`verifyClient` payload 增 `sid?: string`，仅非空 string 取用；返回对象/`indexUserSocket` 仅在 `sid !== undefined` 时写入 `sid` 键；`UserSocketMeta` 增 `sid?: string`。
- 网关 logout 匹配：`eventSid = typeof event.sid === 'string' && event.sid.length > 0 ? event.sid : undefined`；对 meta：`sidMatch = !!eventSid && typeof meta.sid === 'string' && meta.sid.length > 0 && meta.sid === eventSid`；`if (!sidMatch && meta.jti !== event.jti) continue;`；缺 jti 首段防御保留；其他 reason 分支/帧/宽限/计时器逐字不变。
- 测试：先红后绿；每次 commit 前跑定向测试 + lint。既有断言不得弱化：`auth.service.test` 的 access 失败语义拆为 legacy `del` 失败与族路径 `get`/`eval` 失败；`token.service.test` set 调用次数仍 2；`proxy.gateway.test` 无 sid 载荷 meta 严格不含 `sid` 键。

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
     - Lua 文本：含 `SMEMBERS`/`GET`/`DEL`/`SREM`/`KEYS[1]`/`ARGV[2]`/`ARGV[3]`/`ARGV[4]`，不含 `INCR`。
     - `revokeSessionFamily(redis,'u1','sid-1','a1','r1')` 调 `eval(REVOKE_SESSION_FAMILY_LUA, 1, 'session:user:u1', 'session:', 'sid-1', 'a1', 'r1')`；无 refresh 时最后参数 `''`；非法 sid（`''`/`'1'`/数字）抛 `invalid session family response` 且不调 eval。
     - 响应解析：`[1,'2']` ⇒ `{removed:1,srem:2}`、`[0,0]` ⇒ `{removed:0,srem:0}`；`null`/`''`/`true`/`{}`/`[]`/`[1]`/`[1,2,3]`/`[-1,0]`/`[1.5,0]`/`['abc',0]`/`[9007199254740992,0]` ⇒ reject `invalid session family response`；eval 异常上抛。
   - `session-store.redis-contract.test.ts`（opt-in，新增 `itRedis` 用例）：
     - `userId = contract-family-${Date.now()}`；预置：`a1`/`a2`/`r2` 值 `sid1`、`a3`/`r3` 值 `sid2`、`legacy` 值 `'1'`、`other` 值 `sid1`（不入该用户索引）、`ghost`（不建键但入索引）；`sadd(sessionIndexKey(userId),'a1','a2','r2','a3','r3','legacy','ghost')`；
     - `revokeSessionFamily(redis,userId,sid1,'a1','r2')` ⇒ `{removed:3,srem:3}`（a1/a2/r2 删除并移索引；`ghost` 不计数；若计数口径与实际实现有差异以行为断言为主：a1/a2/r2 键不存在，a3/r3/legacy/other 键存在，索引含 a3/r3/legacy/ghost 且不含 a1/a2/r2，`sessionVersionKey(userId)` 仍不存在）；
     - 二次调用 ⇒ `{removed:0,srem:0}`；
     - 第二用户 `user2` 不建索引，仅设 `x1`=sidX、`x2`=sidX；调用 `revokeSessionFamily(redis,user2,sidX,'x1')` ⇒ x1 删除、x2 保留、返回 `{removed:1,srem:0}`；
     - finally `del` 所有创建键（session keys、索引、版本键）并 `quit`。
2. 跑红：`npm -C packages/user-service test -- --run test/session-store.test.ts`。
3. 最小实现（`session-store.ts`）：
   - 顶部注释更新 `session:{jti}` 值 = sid（legacy `'1'` 视为无 sid；只判 EXISTS 的读方不受影响）。
   - 新增 `normalizeSid`、`parseSessionSid`、`REVOKE_SESSION_FAMILY_LUA`、`RevokeSessionFamilyResult`、`revokeSessionFamily`（按 Global Constraints）。
4. 跑绿：`npm -C packages/user-service test -- --run test/session-store.test.ts`；`npm -C packages/user-service run lint`。
5. Commit：`feat(auth): 会话存储支持 sid 与会话族撤销 Lua`。

---

## Task 2：user-service `TokenService` sid 签发/轮换/查询/族撤销

**Files**
- `packages/user-service/src/auth/token.service.ts`
- `packages/user-service/test/token.service.test.ts`

**Steps（TDD）**
1. 红测（`token.service.test.ts`）：
   - `fakeRedis.eval` 增 `REVOKE_SESSION_FAMILY_LUA` 分支（真实模拟：`args=[indexKey,prefix,sid,accessJti,refreshJti]`；`members=[...sets.get(indexKey)]`；对 `store.get(prefix+m) === sid` 的成员 `store.delete`、`sets.get(indexKey).delete(m)` 计 `removed/srem`；再对 `accessJti`/`refreshJti` 非空执行 `store.delete`（存在则 removed+1）与集合 `delete`（存在则 srem+1）；集合清空则 `sets.delete(indexKey)`；返回 `[removed,srem]`）；保留既有 `REVOKE_ALL_SESSIONS_LUA` 分支，其它脚本仍抛 unexpected eval。
   - `issuePair`：`expect(access.sid).toBeTruthy(); expect(refresh.sid).toBe(access.sid);` `redis.store.get(sessionKey(access.jti)) === access.sid`、refresh 同；两次 issuePair 的 sid 不同；TTL 断言保持。
   - `rotate`：`nextAccess.sid === firstAccess.sid`、`nextRefresh.sid === firstAccess.sid`；新会话值同为该 sid；旧 access 键仍在、索引含旧 access + 新对；mcp/ver 既有断言保持。
   - legacy 轮换：`new JwtService({ secret: 'test-secret' }).sign({ sub:'u1', phone:'13800000000', jti:'legacy-r', typ:'refresh', ver:0 }, { expiresIn: REFRESH_TOKEN_TTL_SECONDS })`；`redis.store.set(sessionKey('legacy-r'),'1')` 并入索引；`rotate(legacy)` ok ⇒ 新对 `sid` undefined、两枚新会话值 `'1'`；另测 claims `sid:''` 与 `sid:'1'` 的 refresh 轮换后同样无 sid/值 `'1'`。
   - `sessionState`：无键 ⇒ `{present:false}`；`get` 返回 `undefined`（mockResolvedValueOnce）⇒ `{present:false}`；值 `'1'`/`''` ⇒ `{present:true}` 且无 sid；值 `'sid-1'` ⇒ `{present:true,sid:'sid-1'}`；`get` 抛错 ⇒ `DomainError(UPSTREAM_UNAVAILABLE)`。
   - `revokeFamily`：issue P1 → rotate P2（同 sid）→ 再 issue P3（不同 sid）；`revokeFamily(P2.access.jti, P2.refresh.jti, 'u1', sid1)` ⇒ A1/A2/R2 键删除且不在索引、P3 键与索引保留；返回值 `{removed:3,srem:3}`（按夹具实际命中数断言；旧 refresh 已在 rotate 中移出索引/删除，故 count 以 A1/A2/R2 为准）。`eval` 抛错或返回非法响应（如 `['x',0]`）或 `sid:'1'` ⇒ `DomainError(UPSTREAM_UNAVAILABLE)`。
   - 既有 `revokeAll` 用例（removed=4 等）保持绿。
2. 跑红：`npm -C packages/user-service test -- --run test/token.service.test.ts`。
3. 最小实现（`token.service.ts`）：
   - import `normalizeSid`、`parseSessionSid`、`revokeSessionFamily`、`RevokeSessionFamilyResult`（from `./session-store`）。
   - `TokenClaims` 增 `sid?: string`；`issuePair` → `const sid = randomUUID(); return this.issuePairAtVersion(user, ver, sid);`；`rotate` → `this.issuePairAtVersion({...}, expectedVer, normalizeSid(claims.sid))`；`issuePairAtVersion(user, ver, sid?)` 归一 `const familySid = normalizeSid(sid)`；两次 `sign(..., familySid)`；两枚 `set` 值 `familySid ?? '1'`；`Promise.all` 结构/SADD/EXPIRE 保持。
   - `sign(user, typ, ttl, ver, sid?)`：payload `{sub,phone,jti,typ,ver, ...(sid ? {sid} : {})}`；`mcp` 保持仅 true。
   - 新增 `sessionState`、`revokeFamily`（按 Global Constraints）。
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
     - `fakeRedis.eval` 在 `REVOKE_ALL_SESSIONS_LUA` 分支后、`RECORD_AUTH_FAILURE_LUA` 兜底前新增 `REVOKE_SESSION_FAMILY_LUA` 分支：`[indexKeyRaw,prefixRaw,sidRaw,aRaw,rRaw]`；用 `live()` 读值=String(sidRaw) 的成员，`store.delete` + `set.delete` 计数；对 `aRaw`/`rRaw` 非空：`live(prefix+jti)` 存在则删并 removed+1，集合有则删 srem+1；集合空则 `sets.delete`；返回 `[removed,srem]`。
     - 既有「logout 删掉两个 jti」保持绿；事件断言（行 292/310 附近）更新为包含 `sid: access.sid` 且无 version。
     - 新增：`rotate` 后 `logout(newAccess.jti, newPair.refreshToken, userId)` ⇒ 旧 access A1、新 access A2、新 refresh R2 均不活跃；索引不含三者；同用户另一登录（再 register 或 issuePair）键仍活跃且索引保留；版本键不变；publish payload `{userId, reason:'logout', jti:A2.jti, sid: newAccess.sid}`；logger.log 含 `logout family revoked` 与 `removed=`。
     - 新增：无 userId 但有 refreshToken ⇒ 用 refresh claims.sub/sid 族撤销、发布含 sid。
     - 新增：access 键已缺失（先 `redisMock.store.delete(sessionKey(access.jti))`）但 refresh 可验签 ⇒ 族仍撤销（旧 access 等）、事件含 sid、resolve。
     - 新增：legacy 令牌（用 JwtService 签无 sid access/refresh，`store.set(key,'1')`，入索引；refresh token 用于 logout）⇒ 仅删当前 access/refresh，同用户其他会话保留，事件无 `sid` 键；logger.log 含 `logout legacy fallback`。
     - 新增：access 值 `'1'`（legacy）但 refresh claims 带 sid（手工签带 sid 的 refresh 并写 refresh 值 sid）⇒ 仍走 legacy（不族撤销；另一同 sid 会话保留；事件无 sid）。
     - 新增：refresh 无效（传 `'bad-refresh'`）但 access 有效 + userId ⇒ 族撤销成功、事件含 sid。
     - 新增：同用户另一 sid 的 refresh 传给 logout ⇒ 该 refresh jti 被显式删除（不删其族/该 sid 其他 access）；跨用户 refresh（手工签 `sub:'u2'`）⇒ 不在 `u1` 索引上 SREM，另经 `revoke(jti,'u2')` 删除（可用 `redisMock.del` 断言第二次调用或 store 状态 + u2 索引移除）。
     - 新增：`sessionState` 带 sid 但无 userId 且无 refresh ⇒ warn `logout family skipped: missing userId`、access 被删、不发布。
     - 更新失败测试（原「access 吊销失败仍抛 503 且不发布」）拆为：① 族路径 `eval.mockRejectedValueOnce` ⇒ logout rejects `UPSTREAM_UNAVAILABLE`、不发布、access/refresh 仍在 store（fake 前置失败）；② `get.mockRejectedValueOnce`（sessionState）⇒ 同上、键仍在；③ legacy 令牌 + `del.mockRejectedValueOnce` ⇒ 503 不发布；④ publish reject ⇒ resolve、已吊销、warn 含 `session revocation publish failed`。
     - 既有登录/注册/改密/重置/封锁/reatch 等测试保持绿。
2. 跑红：`npm -C packages/user-service test -- --run test/session-revocation.test.ts test/auth.service.test.ts`。
3. 最小实现：
   - `session-revocation.ts`：import `normalizeSid` from `./session-store`；`SessionRevocationEvent` 增 `sid?: string`；`publishSessionLogout(redis,userId,jti,logger,sid?)` 按 Global Constraints；头注补 sid。
   - `auth.service.ts`：import `normalizeSid`（如需要）与既有 `publishSessionLogout`；`logout` 按 Global Constraints（含日志；refreshClaims 的 sid 规范化）。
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
   - parse 合法含/不含 sid：`{userId:'u1',reason:'logout',jti:'jti-1',sid:'sid-1'}` ⇒ 同对象；无 sid ⇒ 无 sid 键（`'sid' in parsed === false`）。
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
   - 握手元数据：`jwt.verify.mockReturnValueOnce(accessPayload({ jti:'jti-s', sid:'sid-1' }))` 建连 ⇒ `socketUsers.get(id)` 为 `{userId:'user-1',jti:'jti-s',ver:0,sid:'sid-1'}`；既有无 sid 用例保持且断言 `'sid' in meta === false`；`accessPayload({ sid: 123 })`/`{ sid: '' }` ⇒ meta 不含 sid 键。
   - sid 族匹配：同用户 A(`jti-1`, 默认无 sid? 构造 `accessPayload({jti:'jti-1',sid:'s1'})`)、B(`jti-2`, sid `s1`)、C(`jti-3`, sid `s2`)；事件 `{userId:'user-1',reason:'logout',jti:'jti-2',sid:'s1'}` ⇒ 踢 A+B（各收帧 `{code:10004,message:'已退出登录',reason:'logout'}`、unindex、25ms 后 disconnect(true)），C 无 emit/未 disconnect/仍在 userSockets/socketUsers；返回 2。
   - 回退/并集：事件无 sid + meta 有 sid：jti 相同踢、不同不踢；事件有 sid + meta 无 sid：jti 相同踢、不同不踢；event/meta sid 均存在但不同且 jti 不同 ⇒ 不踢；sid 不同但 jti 相同 ⇒ 踢（H1）；meta 有 sid 但缺 jti、事件 sid 相同 ⇒ 踢；meta 缺失 ⇒ 不踢；`ver` 高/低不影响 sid 匹配；直调 `sid: 123 as never` 回退 jti 不抛。
   - 缺/空 jti 防御（有无 socket 两态 0+warn）、emit 抛错仍清理、停机 timer、既有密码类/封禁用例保持绿。
2. 跑红：`npm -C packages/api-gateway test -- --run test/proxy.gateway.test.ts`。
3. 最小实现（`proxy.gateway.ts`）：
   - `UserSocketMeta` 增 `sid?: string`；`verifyClient` payload 增 `sid?: string`，返回 `{userId,jti,ver} & {sid?}`（仅非空 string）；`handleConnection` 解构并传；`indexUserSocket` 仅在 `meta.sid !== undefined` 时写入 sid 键。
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
1. 按 spec §1.1 S6 / §3.7（现 §3.5 说明）逐项更新：
   - `docs/design.md`：
     - §5.1 令牌载荷 `{sub, phone, jti, typ, ver, sid?, mcp?, exp, iat}`；`session:{jti}` 值=sid（legacy `'1'` 无 sid）；登出族撤销（同 sid 全部 jti + 索引 SREM；旧轮换 access 失效；不同 sid 不受影响；legacy 退化）；`session:revoked` logout 载荷增加可选 `sid`；网关 socket 元数据 `{userId,jti,ver,sid?}` 与匹配（jti 精确 OR sid 相等）；残余收窄（旧轮换 access 登出即失效 [有 sid]；legacy/旧实例混跑、索引丢失、EVAL 响应歧义、并发窗口、多页签 R35、at-most-once/best-effort、旧客户端保留）；依赖说明补玩家会话键持久化/不淘汰。
     - §7.1 `ProxyGateway` socketUsers 元数据增 `sid?`、logout 匹配规则（jti OR sid）；`kickUserForRevocation` 说明；SessionRevocationSubscriber 载荷说明。
     - §7.2 实时撤销事件：`AuthService.logout` 发布 `{ userId, reason:'logout', jti: accessJti, sid? }` + 族撤销/log 说明。
     - §10.1 `session:{jti}` 值=sid（legacy `'1'`；只判 EXISTS 读方不变；持久化/不淘汰要求）；`session:user:{userId}` 备注补登录族撤销 SREM；`session:revoked` 载荷补 `sid?`。无新增键。
     - §11 残余②更新：族 sid 关闭「旧轮换 access 登出后仍有效」「REST 轮换后 WS 按 jti 不命中」；保留/新增残余（legacy、旧实例降级、索引丢失、EVAL 响应歧义、并发窗口、多页签 R35、at-most-once、best-effort、旧客户端）；①管理面不变。
   - `docs/ops/first-deploy.md`：
     - 玩家实时踢线段更新：登出族 sid 语义、事件带 `sid`、网关 sid/jti 匹配、旧轮换 access 被撤销与 WS 命中（有 sid）、残余清单（legacy/旧实例混跑降级、索引丢失无版本兜底、EVAL 响应歧义、多页签 R35、at-most-once/best-effort、旧客户端）。
     - 升级/回滚段（约 1169 行）：说明玩家会话键 `session:{jti}`（新值=sid；旧值 `'1'` 兼容）与 `session:user:{userId}` 需 Redis 持久化并避免淘汰；索引丢失后果（旧轮换 access 留至 TTL，无版本兜底；登录/改密/重置或 TTL 收敛）；混合/回滚期旧 user-service 处理 rotate 会降级 sid 链，先全量替换 user-service 再开放流量/接受窗口内重登。
   - `docs/superpowers/plans/deviation-ledger.md` R28 注记追加第八批：sid 会话族收口（关闭旧轮换 access 残余与 REST 轮换 WS 不命中；残余：legacy 链/旧实例混跑、索引丢失、EVAL 响应歧义、并发窗口、多页签 R35、at-most-once/best-effort、旧客户端）；保留历史文本。
   - 第七批 `2026-12-31-logout-session-revocation-design.md` §5/D12 残余注记追加第八批；`2026-12-31-session-revocation-realtime-design.md` §0/R28 行/§5/D13 追加第八批；`2026-12-31-account-security-design.md` §5 残余 1 追加第八批注记。保留历史并收窄残余。
2. 验证：`grep` 检查残留旧断言（如 design §5.1 旧轮换残余、§11 残余②）已更新；`node scripts/verify-admin-static.mjs`、`node scripts/verify-monitoring.mjs`。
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

（待计划对抗审查后填写。）

## 执行状态

（待实现后填写。）
