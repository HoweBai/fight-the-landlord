# 玩家会话族 sid 收口设计（2026-12-31）：登出/轮换/多连接一致性

> 批次：第八批（非增长）。基线 `dev` = `5e0f44e`（第七批「服务端登出与会话注销闭环」已完成；工作区干净；领先 `origin/dev`，未推送/未部署）。
> 流程：`docs/dev-process.md`（需求 → spec → 设计对抗审查 → 修订 → plan → 计划对抗审查 → TDD → 代码审查 → 全量验证 → 交付报告）。
> 本批**不做**：增长类功能、新配置键、新协议错误码、DB 迁移、admin 改动、conformance 源码/切片/种子、新 pub/sub 频道；不改改密/重置/封禁踢线、管理端 logout、`mcp` 门禁、设备绑定、refresh 重放防重、`revokeAll` 版本语义；不改客户端 `system.error{reason:'logout'}` 既有静默清场行为与协议枚举。

## 0. 背景与现状核对（以仓库实际代码为准）

1. **令牌与会话存储（user-service）**
   - `packages/user-service/src/auth/token.service.ts`：
     - `sign` 签发 `{ sub, phone, jti, typ, ver, mcp? }`，access/refresh 各自 `randomUUID()` jti；`TokenClaims` 无 `sid`。
     - `issuePair` / `issuePairAtVersion` 生成一对令牌并写 `session:{accessJti}`='1'（EX 2h）、`session:{refreshJti}`='1'（EX 7d）、`SADD session:user:{userId}`、`EXPIRE` 7d。
     - `rotate`：校验 refresh → 版本复核 → 原子 `DEL session:{旧 refresh jti}` → `SREM` 旧 refresh 成员 → 版本复核 → `issuePairAtVersion`（保留 `ver`/`mcp`）→ 版本复核；**旧 access jti 不删除、仍留在 `session:{jti}` 白名单与 `session:user:{userId}` 索引直到 TTL**。
     - `revoke(jti, userId?)`：只 `DEL session:{jti}`（和可选 `SREM`）。
     - `revokeAll`：`REVOKE_ALL_SESSIONS_LUA` 按 `session:user:{userId}` 索引删全部 `session:{jti}`、清索引、`INCR` 版本。
     - `isActive(jti)`：`EXISTS session:{jti}`。
   - `packages/user-service/src/auth/session-store.ts`：键 `session:{jti}`、`session:user:{userId}`、`session:user:{userId}:ver`；`REVOKE_ALL_SESSIONS_LUA`。
   - `packages/user-service/src/auth/auth.service.ts#logout(accessJti, refreshToken?, userId?)`：`tokens.revoke(accessJti, userId)` → refresh verify+revoke best-effort（捕获 `claims.sub`）→ `publishSessionLogout(redis, userId || refreshSub, accessJti, logger)`，载荷 `{userId, reason:'logout', jti}`（无 version）。
   - `packages/user-service/src/auth/session-revocation.ts`：`session:revoked` 频道；`publishSessionLogout(redis,userId,jti,logger)`。
2. **网关（api-gateway）**
   - `packages/api-gateway/src/auth/session.guard.ts#isActive` 仅 `EXISTS session:{jti}`（+ 版本比对）；**不读取 `session:{jti}` 的值**（全仓 grep 确认无其它生产读取者；`revokeAll`/`rotate`/`revoke` 仅 `DEL`/`EXISTS`；测试中人工预置的 `'1'` 是存量形态）。
   - `packages/api-gateway/src/gateway/session-revocation.subscriber.ts#parseSessionRevocationEvent`：`logout` 要求非空 `jti`、禁止 `version`；非 logout 拒绝 `jti`；无 `sid` 字段。
   - `packages/api-gateway/src/gateway/proxy.gateway.ts`：`verifyClient` 解出 `{userId, jti, ver}`（payload 无 `sid`）；`UserSocketMeta = {userId,jti,ver}`；`socketUsers: Map<clientId, meta>`、`userSockets: Map<userId, Set<Socket>>`；`kickUserForRevocation` 的 `logout` 分支只匹配 `userId` 下 `meta.jti === event.jti` 的连接，帧 `{code:10004,message:'已退出登录',reason:'logout'}`，`dropPeer`/unindex/25ms 宽限/`kickTimers`；密码类按 `ver < event.version`（缺 meta 视为旧连接）、`banned` 全踢、帧与语义保持。
3. **客户端（apps/client）**
   - `net/session.ts` 拦截 `system.error.reason ∈ {revoked,banned,logout}` 调 `onSessionKicked` 并 return；`composables/useGameSession.ts` 对 `logout` 静默 `auth.sessionEnded('')`、对 `revoked`/`banned` 走文案；`stores/auth.ts#signOut` 经 `rest.logout`（R35：10004 时先 refresh 轮换再登出）后 `clearLocalSession()`。客户端不解析 JWT 载荷、对 `sid` 无感。
4. **第七批已关闭与遗留残余（第七批 spec §5 / D12；`deviation-ledger.md` R28 注记；`docs/design.md` §5.1/§11）**
   - 第七批登出按 `access jti` 精准踢 WS、旧令牌可撤销；但：
     1. **REST 静默轮换（含 `rest.logout` 先轮换再登出）后**，WS 挥手时用的旧 access `jti` 与登出请求携带的新 access `jti` 不一致 ⇒ 网关 `jti === event.jti` 不命中，持有旧 access 的 WS 连接不被踢；
     2. **旧轮换 access token 登出后仍有效至 TTL**：`rotate` 只删旧 refresh jti，旧 access jti 仍留在白名单与索引，`logout` 只删当前 access/refresh 两个 jti。
   - 根因：同一登录会话及其所有 `rotate` 派生令牌之间没有共同标识。

## 1. 目标与范围

### 1.1 做

| 片 | 内容 |
|---|---|
| S1 令牌族标识 `sid` | `TokenClaims` 增可选 `sid?: string`；`issuePair` 生成 `sid = randomUUID()` 并使 access/refresh 共用；`rotate` 保留 `claims.sid`（旧无 sid refresh 轮换后仍无 sid）；`ver`/`mcp` 语义不变。`session:{jti}` 值改存 `sid`（新签发）；旧值 `'1'` 视为无 sid（兼容）。无新增 Redis 键、无 TTL 变化。 |
| S2 登出撤销会话族 | `session-store.ts` 新增 `REVOKE_SESSION_FAMILY_LUA` 与 `revokeSessionFamily(redis, userId, sid, accessJti, refreshJti?)`（严格解析响应）；`TokenService` 新增 `sessionState(jti)`（`{present, sid?}` 表达缺键/legacy/带 sid 三态）与 `revokeFamily(accessJti, refreshJti?, userId, sid)`（Redis 错误/非法响应⇒`DomainError(UPSTREAM_UNAVAILABLE)`，返回 `{removed,srem}`）。`AuthService.logout` 解析 `sid`（access 会话值优先；access 键已缺失时回退 refresh claims.sid），有 `sid` 且解析出 `userId` 时走族撤销（删除同族全部 `session:{jti}` 并 `SREM` 索引，含旧轮换 access）；否则退化为仅撤销当前 access/refresh（旧令牌/无 sid 残余）；不递增版本、不影响同用户其他 sid（其他登录/设备）；记录族撤销/legacy 回退日志。 |
| S3 登出事件扩展 `sid` | `publishSessionLogout(redis, userId, jti, logger, sid?)`：payload `{userId, reason:'logout', jti, ...(typeof sid === 'string' && sid.length > 0 && sid !== '1' ? {sid} : {})}`（无 version，字段序固定）；`AuthService.logout` 把解析出的 `sid`（有则）一并发布；发布失败仍只 warn。 |
| S4 网关解析 `sid` | `SessionRevocationEvent` 增可选 `sid?: string`；`parseSessionRevocationEvent`：`logout` 必须保留非空 `jti`、禁止 `version`，`sid` 若存在必须非空 string；旧事件（无 `sid`）继续合法；非 logout 拒绝 `jti` 与 `sid`；既有三 reason 解析逐字不变。 |
| S5 网关 meta `sid` 与匹配 | `verifyClient` 从 JWT payload 取 `sid`（仅非空 string 才算，缺省/非法视为 `undefined`）；`UserSocketMeta` 增 `sid?: string`；`indexUserSocket` 复制（legacy 无 sid 时不写 sid 键）。`kickUserForRevocation` 的 `logout` 匹配：**`meta.jti === event.jti` 或（`event.sid` 与 `meta.sid` 均为非空且相等）** 即命中（sid 相等覆盖同族已轮换 jti 的本地连接；jti 精确相等在任一方缺 sid 或 sid 来源分叉时兜底）；仍要求 `event.jti` 非空（缺/空⇒warn+return 0）。帧/宽限/清理/计时器与其他 reason 语义不变。 |
| S6 文档/台账 | 更新 `docs/design.md`（§5.1 载荷/存储/登出族撤销/事件/meta/匹配/残余、§7.1 WS 元数据与踢线匹配、§7.2 登出发布点、§10.1 `session:{jti}` 值与 `session:revoked` 载荷、§11 残余）、`docs/ops/first-deploy.md`（玩家实时踢线段：sid 族收窄残余、遗留旧令牌残余与 Redis 值语义说明；**新增玩家会话键 `session:{jti}`（值=sid）与 `session:user:{userId}` 的 Redis 持久化/避免淘汰要求与索引丢失后果**；user-service 升级/回滚顺序与旧实例降级残余）、`docs/superpowers/plans/deviation-ledger.md` R28 注记、第七批 spec（`2026-12-31-logout-session-revocation-design.md` §5/D12、`2026-12-31-session-revocation-realtime-design.md` §0/R28 行/§5/D13）与 `2026-12-31-account-security-design.md` §5 残余 1 追加第八批注记（保留历史、收窄残余）；本 spec 与实现计划入库。 |

### 1.2 不做（并登记）

- 不新增配置键、协议字段/错误码、DB 迁移、admin 改动、conformance 切片/种子、新 pub/sub 频道、新 Redis 键。
- 不改 `mcp` 门禁、设备绑定、refresh 重放防重（`DEL` 原子占用）、`revokeAll` 版本递增语义、改密/重置/封禁既有事件与踢线帧、管理端 logout。
- 不改客户端 `system.error{reason:'logout'}` 静默清场行为、`rest.logout` R35 流程、协议 `reason` 枚举与文案（`sid` 只存在于 JWT、Redis 值与 `session:revoked` 载荷，客户端无感）。
- 不把 `sid` 下发为 HTTP 头/响应字段；不改 `docs/client-protocol.md`（协议面零变化）。
- 不推送、不部署、不打 tag、不合并 `master`。

## 2. 方案对比与决策

### 2.1 会话族存储：二选一裁决

| 方案 | 内容 | 代价/风险 | 结论 |
|---|---|---|---|
| **①（采用）：`session:{jti}` 值携带 `sid`** | 新签发令牌把 `session:{jti}` 的值从 `'1'` 改为 `sid`（UUID）；`SessionGuard.isActive` 仍只 `EXISTS`；族撤销用 `session:user:{userId}` 索引遍历成员、`GET session:{jti}` 比对值等于 `sid` 的成员执行 `DEL`+`SREM`（单段 Lua）。旧值 `'1'` 视为无 sid。 | 需改 `session:{jti}` 值语义（全仓确认无生产读取值）；族撤销 Lua 需 `GET` 每个索引成员（每用户活跃/遗留 jti 数很小，索引 7d TTL 有界）；索引丢失时无法枚举遗留旧 access（残余，与既有索引语义一致）。 | **采用**：零新键、零 TTL/持久化要求变化；`revokeAll`/`rotate`/`SessionGuard` 无需改；`SADD`/`EXPIRE`/`DEL` 既有契约全兼容；文档只需订正值说明。 |
| ② 新增族索引键 `session:sid:{sid}` SET | 签发/轮换 `SADD session:sid:{sid} jti` + TTL 7d；登出按集合删成员。 | 新增 Redis 键 ⇒ 同步 §10.1、运维持久化/淘汰要求、TTL 续期与清理；`revokeAll` 不感知 sid 集合会留下悬挂成员至 TTL（或需额外读值清理）；rotate/失败清理/索引丢失面更大。 | 不采用：违背「最小变更」，换来的只是避免 Lua 内 `GET`。 |

### 2.2 登出族撤销的实现落点

| 方案 | 内容 | 代价/风险 | 结论 |
|---|---|---|---|
| **A（采用）：user-service 内一次原子 Lua（索引比对值 + 显式当前 jti）** | `REVOKE_SESSION_FAMILY_LUA`（`KEYS[1]=session:user:{userId}`；`ARGV[1]='session:'`、`ARGV[2]=sid`、`ARGV[3]=accessJti`、`ARGV[4]=refreshJti`（可空串））：遍历索引成员删值==sid 的键并 SREM；再显式 DEL/SREM 当前 access/refresh jti（覆盖索引缺失/成员未登记）；同段 Lua 原子执行，不碰版本键。 | 需要一个 `GET`（Lua 外）解析 access 会话 sid；Lua 返回 `[removed,srem]` 严格解析；脚本执行后响应丢失时可能已提交但调用方收到 503（见 §5 残余）。 | **采用**：单段 Lua 在 Redis 内原子执行、幂等（重跑全 0）；脚本前置失败/未执行 ⇒ 503 无副作用；执行后响应丢失 ⇒ 503 但可能已提交（at-most-once 事件叠加，见 §5）；当前 jti 显式删除兜底索引缺口。 |
| B：逐次 `SMEMBERS` + `GET` + `DEL` 多命令 | 应用层循环。 | 非原子，中途失败/并发 rotate 产生半撤销；往返次数随会话数增长。 | 不采用。 |
| C：把所有同用户会话全删（`revokeAll`） | 复用现有 Lua。 | 误踢其他设备/其他登录，且递增版本；违背「其他设备不受影响」。 | 不采用。 |

### 2.3 决策表

| # | 决策 | 理由/边界 |
|---|---|---|
| **D1** | **令牌载荷 `sid`**：`TokenClaims` 增 `sid?: string`；`issuePair`（新登录/注册）生成 `sid = randomUUID()`，access 与 refresh 同 `sid`；`rotate` 保留 `claims.sid` 签发新对（`claims.sid` 缺失 ⇒ 新对无 `sid`，旧会话链保持 legacy 直到重新登录）；`ver`/`mcp` 语义与写入条件不变（`mcp` 仅 true 时写）。`verify` 不强制 `sid`（旧令牌兼容）。 | 族标识只服务登录会话生命周期；legacy 链最大残留窗口 ≤ refresh 7d（用户重新登录即获得 sid）；不改变 refresh 令牌可用性/重放语义。 |
| **D2** | **存储形态**：`issuePairAtVersion` 写 `session:{accessJti}` 与 `session:{refreshJti}` 的值为规范化 `sid ?? '1'`（TTL 仍 2h/7d）；索引 `session:user:{userId}` 与 `EXPIRE` 7d 不变。`session-store.ts` 导出 `parseSessionSid(raw)`：`raw == null`/空串/`'1'` ⇒ `undefined`，其它非空 string ⇒ `sid`；`sid` 规范化 helper `normalizeSid(v)`：仅 `typeof v === 'string' && v.length > 0 && v !== '1'` 返回 `v`，否则 `undefined`（`sign`/`rotate`/`issuePairAtVersion`/`publishSessionLogout` 共用口径；`revokeSessionFamily` 对空串/`'1'`/非 string 的 sid 抛 `invalid session family response` 前置错误 → 调用方 503）。不新增 Redis 键；`REVOKE_ALL_SESSIONS_LUA`/`SessionGuard.isActive` 不变。 | 值 `'1'` 是上线以来唯一旧值，作为 legacy 哨兵；不读值的调用方（EXISTS/DEL/SMEMBER/Lua DEL）零影响；无需数据迁移；损坏值（非 `'1'` 非 UUID）不作为合法 sid 参与族撤销（`parseSessionSid` 只排除 `'1'`/空；**约定新 sid 为 UUID，异常值视为不匹配索引成员 → 族删不到，显式删当前 jti 仍生效，按残余登记**）。 |
| **D3** | **族撤销 Lua**：`REVOKE_SESSION_FAMILY_LUA`：`KEYS[1]=session:user:{userId}`；`ARGV[1]='session:'`、`ARGV[2]=sid`、`ARGV[3]=accessJti`、`ARGV[4]=refreshJti`（无则空串）。逻辑：`SMEMBERS KEYS[1]`；对每个成员 `m`：若 `GET prefix..m == sid` ⇒ `DEL` 并 `SREM KEYS[1] m`；随后对 `ARGV[3]`、`ARGV[4]`（非空）执行 `DEL prefix..jti` 与 `SREM KEYS[1] jti`；返回 `{removed, srem}` 两个非负计数。**不读写版本键**。`revokeSessionFamily(redis, userId, sid, accessJti, refreshJti?)` 先校验 sid（非空且 ≠`'1'`，否则抛 `invalid session family response`），严格解析响应（`Array.isArray && length===2`，每项 number 或 `/^\d+$/` string 且安全整数 ≥0，否则抛 `Error('invalid session family response')`）；Redis 异常上抛。性能边界：每次登出对用户索引 `SMEMBERS`+逐成员 `GET`，索引成员数随 rotate 净增（旧 refresh 成员被 SREM、旧 access 成员保留至登出/revokeAll/索引 7d TTL 过期），正常用户量级小；不对过期成员顺手 SREM（避免与并发 issuePair 写入竞态），登记为已知性能边界。 | 单段 Lua 在 Redis 内原子（成员扫描与删除间无并发让出点）；显式当前 jti 覆盖索引 TTL 过期/成员缺失；同用户不同 sid 的成员值不匹配且不被删；legacy `'1'` 成员值不匹配且被保留；SREM 幂等；显式 jti 已在索引中时 `DEL` 第二次为 0、SREM 为 0（不双计数）。 |
| **D4** | **登出族解析与回退**：`AuthService.logout(accessJti, refreshToken?, userId?)`：① `state = await tokens.sessionState(accessJti)`（`GET session:{accessJti}`；Redis 异常 ⇒ `DomainError(UPSTREAM_UNAVAILABLE)`/503，**未做任何删除、不发布**；`raw == null` ⇒ `{present:false}`、值 `'1'`/空串 ⇒ `{present:true}` 无 sid、其它非空 string ⇒ `{present:true, sid}`）；② refresh token 若提供：`verify(refreshToken,'refresh')` 取 `claims`（`jti`/`sub`/规范化 `sid`），verify 失败忽略（既有语义；不删 refresh、不算失败）；③ `eventUserId = userId || refreshClaims?.sub`；④ `sid = state.sid ?? (!state.present ? refreshClaims?.sid : undefined)`（access 键缺失的重复调用/部分失败重试可用 refresh claims.sid 补族；access 值 legacy `'1'`/空串时不借 refresh 升级为族撤销，保持「旧令牌退化为仅当前」语义）；⑤ 若 `sid && eventUserId`：`sameUserRefresh = refreshClaims && refreshClaims.sub === eventUserId`；`await tokens.revokeFamily(accessJti, sameUserRefresh ? refreshClaims.jti : undefined, eventUserId, sid)`（关键 Redis 调用，**返回 `{removed,srem}`**；抛错/非法响应 ⇒ 503，不发布）；若 `refreshClaims && !sameUserRefresh`（跨用户 refresh，边界输入）另 best-effort `tokens.revoke(refreshClaims.jti, refreshClaims.sub)`（用 refresh 自己的 sub SREM，失败忽略，保持既有「删请求里的 refresh」语义）；refresh verify 失败不阻碍族撤销（仍删 access+同族旧 access）；同用户但不同 sid 的 refresh 作为显式 refreshJti 删除（与既有「登出删请求里的 refresh」一致，仅删该 jti、不删其族）；⑥ 否则（无 sid 或解析不出 userId）：沿用 legacy 路径 —— `await tokens.revoke(accessJti, userId)`（失败 ⇒ 503，不发布），refresh 若解析成功 best-effort `revoke(refresh.jti, refresh.sub)`（失败忽略，既有语义）；若 `sid` 存在但 `eventUserId` 缺失 ⇒ warn 日志并退化（无索引可扫）；⑦ 日志：族撤销成功记 `logger.log('logout family revoked userId=<id> removed=<n> srem=<n>')`；legacy 回退记 `logger.log('logout legacy fallback userId=<id|unknown> jti=<accessJti>')`；⑧ 吊销完成后若 `eventUserId` 存在：`publishSessionLogout(redis, eventUserId, accessJti, logger, sid)`（`sid` 仅合法时传入；发布失败 warn 不抛）；无 `eventUserId` 跳过发布；返回 `Promise<void>`。不改版本键、不改 `mcp`/`ver`、不影响其他 sid。 | 生产路径网关注入 `X-User-Id`（= access sub 的内部信任前提）且 access `session:{jti}` 必然存在 ⇒ 新令牌走族撤销；测试/直调缺 `userId` 时保留既有降级。`sessionState` 的 GET 失败 fail-closed（503）避免误判 legacy 或漏族；跨族 refresh 的 SREM 归属保持旧口径（refresh 自己的 sub）。 |
| **D5** | **登出事件载荷**：`publishSessionLogout(redis, userId, jti, logger, sid?)`：payload `{ userId, reason:'logout', jti, ...(typeof sid === 'string' && sid.length > 0 && sid !== '1' ? { sid } : {}) }`（键序 `userId,reason,jti,sid`；无 `version`）；`SessionRevocationEvent` 增 `sid?: string`；`publishSessionRevoked` 既有签名/载荷/文案逐字不变；失败只 warn 文案 `session revocation publish failed for userId=... (reason): ...` 不变。 | 旧服务端/旧事件无 `sid` 仍可被新网关解析；新事件带 `sid` 给新网关覆盖轮换连接，旧网关忽略未知字段（JSON 解析不校验 `sid`，仍按 jti 匹配）— 向后兼容；空串/`'1'`/非字符串 sid 不写入载荷。 |
| **D6** | **网关订阅解析**：`SessionRevocationReason` 仍四值；`SessionRevocationEvent` 增 `sid?: string`；`parseSessionRevocationEvent`：`p = parsed as {userId?, reason?, version?, jti?, sid?}`；`logout`：`jti` 非空 string、`version === undefined`、`sid` 若存在必须非空 string（否则 null），返回 `{userId, reason:'logout', jti, ...(sid!==undefined?{sid}:{})}`；非 logout：`jti !== undefined || sid !== undefined` ⇒ null；既有三 reason 与 version 校验逐字不变。 | 严格拒绝未知字段漂移，与第七批对 `jti` 的严格度一致；旧事件（无 sid）继续合法；`sid:'1'` 在网关按非空 string 接受（跨服务契约不额外收紧，实际不会由新 user-service 发出）。 |
| **D7** | **网关 socket 元数据 `sid`**：`verifyClient` payload 类型增 `sid?: string`；`sid = typeof payload.sid === 'string' && payload.sid.length > 0 ? payload.sid : undefined`（非字符串/空串按缺省，不拒绝握手——JWT 已由网关验签）；返回值 `{userId, jti, ver, ...(sid !== undefined ? { sid } : {})}`；`UserSocketMeta` 增 `sid?: string`；`indexUserSocket` 保存 `sid`（**仅 `meta.sid !== undefined` 时才写入对象键**，legacy 无 sid 时 meta 严格不含 `sid` 键）；`handleConnection` 解构传递。握手校验序/白名单/`mcp`/封禁/设备绑定不变。 | 旧令牌无 `sid` ⇒ 不写 sid 键；旧网关/新令牌仍忽略 `sid` 按 jti 踢；多连接/多副本各自 meta。 |
| **D8** | **网关踢线匹配**：`kickUserForRevocation` 首段仍要求 `logout` 的 `event.jti` 非空 string（缺/空⇒`warn` 一次+`return 0`，先于查询 `userSockets` 与构造帧）。`eventSid = typeof event.sid === 'string' && event.sid.length > 0 ? event.sid : undefined`。对 `userSockets.get(event.userId)` 每个 socket 取 `meta = socketUsers.get(id)`：`logout` 时 `if (!meta) continue; const sidMatch = !!eventSid && typeof meta.sid === 'string' && meta.sid.length > 0 && meta.sid === eventSid; if (!sidMatch && meta.jti !== event.jti) continue;`（**命中条件 = sid 均为非空且相等 OR jti 精确相等**：sid 相等覆盖同族已轮换 jti 的连接；任一方缺 sid、sid 不一致或 sid 来源分叉时，若 `meta.jti === event.jti` 仍命中——jti 全局唯一且已验证，不能因 sid 冲突漏踢当前 token 连接；两者都不满足才跳过；meta 缺失跳过；不按 `ver` 过滤）。帧仍 `{code:10004,message:'已退出登录',reason:'logout'}`；`validateOutbound`/emit/dropPeer/unindex/25ms 宽限/`kickTimers`/停机清理不变；`banned` 与密码类分支/帧逐字不变。 | 新令牌登出按 sid 覆盖同族所有轮换旧 access 连接，同时不波及同用户其他登录（不同 sid）；旧连接/旧事件回退 jti 保持第七批语义；sid 不一致但 jti 相同仍踢（H1 修正，避免精确 token 连接漏踢）；直接调用非法 `sid` 类型按缺省回退 jti，不抛错。 |
| **D9** | **协议/客户端零改动**：`packages/protocol` 不新增字段/枚举（`sid` 不下发到 `system.error` 或 HTTP 响应）；`apps/client` 不改行为/不解析 `sid`。既有 `reason:'logout'` 静默清场复用。 | 最小面；`sid` 仅在 JWT 载荷、Redis 值与 `session:revoked` 内部事件中流动。`docs/client-protocol.md` 无需改（协议面无变化）。 |
| **D10** | **兼容/边界/残余**：① **滚动升级窗口**：升级前签发的令牌无 `sid` 且会话值 `'1'` ⇒ 登出退化为仅撤销当前 access/refresh、事件无 `sid`、网关切线回退 jti 精确匹配；旧轮换 legacy access 仍可能存活至 TTL（即第七批残余；上限 access 2h/refresh 7d，重新登录即消失）；旧网关收到带 `sid` 的 logout 事件忽略未知字段仍按 jti 匹配（不坏、覆盖范围退化为旧行为）；**混合/回滚期旧 user-service 实例处理 rotate 会按旧版 `sign` 重签无 `sid` 令牌并写会话值 `'1'`，把新 sid 会话链降级为 legacy**（该会话先前带 sid 的旧 access 留至 TTL、之后登出只能走 legacy/事件无 sid；影响持续到重新登录，需按部署顺序缩短窗口并接受窗口内重登）。② **索引丢失/缺失**：族撤销依赖 `session:user:{userId}` 索引枚举遗留 jti；索引被淘汰/丢失时仅能显式删除当前 access/refresh，同族旧轮换 access 留至 TTL 且无版本兜底（显式残余；运维文档新增玩家会话键持久化/不淘汰要求）。③ **并发**：`issuePairAtVersion` 的四条写入非原子**【2027-01-01 第十一批注记 · 本项已关闭】登录签发已改单段 `ISSUE_SESSION_PAIR_LUA` 原子写入两键会话键+索引+7d TTL（`TYPE` 预检坏类型 `invalid-state` 零写入；严格响应解析；保留快照版本语义/EVAL 响应歧义等残余；真实 Lua 由 opt-in 契约/权威轮验证）**；logout 与并发 rotate 交错时，rotate 在 `DEL` 旧 refresh 之后、两次 `SET` 与 `SADD`/`EXPIRE` 全部完成之前的任意时点，logout Lua 可能先扫描索引并漏掉尚未入索引的新 jti（或显式删除已存在但未入索引的键后 rotate 仍 `SADD` 成功），导致同 sid 新对存活（既有 logout/rotate 竞态同源，不递增版本；残余登记，不新增锁/事务，依赖客户端串行刷新/登出）。**【2027-01-01 第十批注记 · 本项已关闭】**rotate 改为单段 `ROTATE_SESSION_LUA`（入口版本校验+失配清理、`DEL` 占用旧 refresh、`SREM/SADD/EXPIRE` 索引与两条 `SET` 新会话键原子完成）：与 logout 族 Lua/`revokeAll` 任意串行序均不留同 sid 新对（真实 Lua 本机无 Redis 由 opt-in 契约与权威轮验证）；其余 legacy/索引丢失/EVAL 响应歧义/多页签等残余维持；logout 与 `revokeAll` 均幂等、版本只由后者递增；不同 sid 互不影响。④ **at-most-once / best-effort**：`session:revoked` 丢事件、`system.error` 帧丢失残余维持（发起页签本地 `clearLocalSession` 销毁 WS）；**EVAL 已执行但响应丢失/超时/非法响应**时调用方收到 503，键可能已删除但事件未发布（重试可用 refresh claims.sid 补族并补发事件；不重试则 WS 不踢，残余）。⑤ **旧客户端**拒绝 `reason:'logout'` 的滚动升级残余维持。⑥ **多页签/R35 限制**：若页签 A 的 access 已过期（>2h）且本地 refresh 已被其他页签轮换消耗，`rest.logout` 刷新失败 ⇒ 不发服务端登出、不发布事件，同 sid 其他页签会话继续有效（既有 R35 限制，不在本批改客户端；**第九批客户端跨页签通道已关闭顺序场景**，遗留并发极端/同源多账号单槽/无 WS 远端静默无原因/App·小程序不支持多页签，见 2027-01-01 第九批 spec）。⑦ **无新键/无迁移**：`session:{jti}` 值语义变更对 `EXISTS`/`DEL` 透明；`session:user:{userId}`/版本键/Lua 语义不变；旧值 `'1'` 或损坏值不参与族匹配（显式当前 jti 删除仍生效，族旧 access 留至 TTL）。 | 诚实登记，不宣称绝对实时/无残余；不改变既有安全语义。 |**【2027-01-02 第十三批注记】**`session:revoked` 内部事件新增可选 `at`（仅 `banned`/`device_unbind`；epoch ms≥1e12；`logout`/`password_*` 带 at 视为 malformed），网关 `socketUsers` meta 增可选 `iat`（JWT iat，缺省不写键）并按 `iat*1000 > at` 跳过新会话；既有 logout sid/jti 匹配与残余不受影响。详见 `2027-01-02-batch13-registration-retry-local-fail-unbind-reclaim-design.md`。

## 3. 实现设计

### 3.1 user-service：session-store

`packages/user-service/src/auth/session-store.ts`：

- 顶部键注释更新：`session:{jti}` 值为 session 族 `sid`（UUID），旧存量值 `'1'` 视为无 sid（只判 `EXISTS` 的读方不受影响）。
- 新增：
  ```ts
  /** sid 合法形状：非空 string 且不是 legacy 哨兵 '1'。 */
  export function normalizeSid(raw: unknown): string | undefined {
    return typeof raw === 'string' && raw.length > 0 && raw !== '1' ? raw : undefined;
  }

  /**
   * 解析 session:{jti} 的值：
   *  - null/undefined/空串/'1'（上线前存量 legacy 哨兵）⇒ undefined（无 sid）
   *  - 其它非空 string ⇒ sid
   */
  export function parseSessionSid(raw: string | null | undefined): string | undefined {
    if (raw == null) return undefined;
    return normalizeSid(raw);
  }
  ```
- `revokeSessionFamily` 前置校验：`if (!normalizeSid(sid)) throw new Error('invalid session family response');`（空串/`'1'`/非 string 不得进入 Lua）。
- 新增：
  ```ts
  /**
   * 原子登出会话族：删除索引内值==sid 的 session:{jti} 并 SREM；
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
  ```
  （严格拒绝 `null`/`''`/`true`/对象/长度≠2/稀疏数组/负数/小数/非数字串/前导零串/超安全整数。）

### 3.2 user-service：TokenService

- `TokenClaims` 增 `sid?: string`（注释：登录会话族标识；同一次登录及其 rotate 派生令牌共享；旧令牌缺省无 sid）。
- `issuePair` → `issuePairAtVersion(user, ver, sid)`：
  - `issuePair` 生成 `sid = randomUUID()` 传入；
  - `rotate` 传入 `normalizeSid(claims.sid)`（可选）；`issuePairAtVersion` 对传入 sid 做 `normalizeSid`（非法/缺失按 undefined），把规范化 `sid` 传给两次 `sign`，写 `session:{jti}` 值为 `sid ?? '1'`（TTL 不变）。
- `sign(user, typ, ttl, ver, sid?)`：payload 在 `ver` 后 `...(normalizeSid(sid) ? { sid: normalizeSid(sid) } : {})`（`sign` 内部也调用 `normalizeSid`，仅合法 sid 写入），`mcp` 仍仅 true 时写；返回 `{ token, jti }`。
- 新增方法：
  ```ts
  /** 读取当前 access 会话形态：缺键/legacy('1')/带 sid；Redis 错误 ⇒ 503。 */
  async sessionState(jti: string): Promise<{ present: boolean; sid?: string }> {
    let raw: string | null;
    try {
      raw = await this.redis.get(sessionKey(jti));
    } catch {
      throw upstreamError();
    }
    if (raw == null) return { present: false };
    const sid = parseSessionSid(raw);
    return sid ? { present: true, sid } : { present: true };
  }

  /** 撤销会话族（含当前 access/refresh 显式删除）；返回计数；Redis/响应异常 ⇒ 503。 */
  async revokeFamily(
    accessJti: string,
    refreshJti: string | undefined,
    userId: string,
    sid: string,
  ): Promise<{ removed: number; srem: number }> {
    try {
      return await revokeSessionFamily(this.redis, userId, sid, accessJti, refreshJti);
    } catch {
      throw upstreamError();
    }
  }
  ```
- `cleanupNewPair` 等既有方法无需改（拿新 pair verify 得 jti 删除，值无关）。**【2027-01-01 第十批注记】**rotate 已改为单段 `ROTATE_SESSION_LUA` 原子化（版本校验/失配清理/`DEL` 占用/索引更新/写新会话键在同段 Lua 内），`safeVersion`/`cleanupClaims`/`cleanupNewPair` 已移除；上文为第八批历史记录。
- 头注补 `sid` 与 `session:{jti}` 值说明。

### 3.3 user-service：AuthService.logout 与事件发布

- `session-revocation.ts`：`SessionRevocationEvent` 增 `sid?: string`；`publishSessionLogout` 增第 5 可选参数 `sid?: string`，payload 键序 `{ userId, reason:'logout', jti, ...(normalizeSid(sid) ? {sid: normalizeSid(sid)} : {}) }`（或等价 `typeof sid === 'string' && sid.length > 0 && sid !== '1'`）；头注更新。
- `auth.service.ts#logout`：
  ```ts
  async logout(accessJti: string, refreshToken?: string, userId?: string): Promise<void> {
    const session = await this.tokens.sessionState(accessJti);
    let refreshClaims: { sub: string; jti: string; sid?: string } | undefined;
    if (refreshToken) {
      try {
        const claims = this.tokens.verify(refreshToken, 'refresh');
        refreshClaims = { sub: claims.sub, jti: claims.jti, sid: claims.sid };
      } catch {
        // refresh token 已经不可用 → 目标状态已达成，不算失败
      }
    }
    const eventUserId = userId || refreshClaims?.sub;
    const sid = session.sid ?? (!session.present ? refreshClaims?.sid : undefined);
    if (sid && eventUserId) {
      const sameUserRefresh =
        refreshClaims && refreshClaims.sub === eventUserId ? refreshClaims : undefined;
      const result = await this.tokens.revokeFamily(
        accessJti,
        sameUserRefresh?.jti,
        eventUserId,
        sid,
      );
      this.logger.log(
        `logout family revoked userId=${eventUserId} removed=${result.removed} srem=${result.srem}`,
      );
      if (refreshClaims && !sameUserRefresh) {
        try {
          await this.tokens.revoke(refreshClaims.jti, refreshClaims.sub);
        } catch {
          // 白名单已删；仅 refresh 的 revoke 失败按既有语义忽略
        }
      }
    } else {
      if (sid && !eventUserId) {
        this.logger.warn('logout family skipped: missing userId');
      }
      this.logger.log(
        `logout legacy fallback userId=${eventUserId ?? 'unknown'} jti=${accessJti}`,
      );
      await this.tokens.revoke(accessJti, userId);
      if (refreshClaims) {
        try {
          await this.tokens.revoke(refreshClaims.jti, refreshClaims.sub);
        } catch {
          // 白名单已删；仅 refresh 的 revoke 失败按既有语义忽略
        }
      }
    }
    if (eventUserId) {
      await publishSessionLogout(this.redis, eventUserId, accessJti, this.logger, sid);
    }
  }
  ```
  - 说明：legacy 路径 `tokens.revoke(accessJti, userId)` 仍使用入参 `userId`（既有精确行为）；refresh revoke 使用 `refreshClaims.sub`（既有行为）；跨用户 refresh（`refreshClaims.sub !== eventUserId`）在族路径下不并入族 Lua，另用 refresh 自己的 sub best-effort `revoke`，避免索引归属错位；同用户跨 sid refresh 仅作为显式 refreshJti 删除该 jti，不删其族。
  - 注释更新：族撤销/兼容回退/事件 sid/日志。
- `users.controller.ts` 注释更新为登出按会话族撤销（可选；不改行为/签名）。
- 测试夹具 `test/auth.service.test.ts#fakeRedis.eval` 增 `REVOKE_SESSION_FAMILY_LUA` 分支，真实模拟：遍历 `sets.get(indexKey)`，对 `store` 中值 == sid 的成员删除并 SREM；对显式 jti 删除并 SREM；返回 `[removed, srem]`。保持既有 `REVOKE_ALL_SESSIONS_LUA`/`RECORD_AUTH_FAILURE_LUA`/注册锁分支。

### 3.4 api-gateway：订阅解析与踢线

- `session-revocation.subscriber.ts`：
  - 类型 `SessionRevocationEvent` 增 `sid?: string`；头注载荷说明补 sid。
  - `parseSessionRevocationEvent`：
    ```ts
    const p = parsed as { userId?: unknown; reason?: unknown; version?: unknown; jti?: unknown; sid?: unknown };
    ...
    if (reason === 'logout') {
      if (typeof p.jti !== 'string' || p.jti.length === 0) return null;
      if (p.version !== undefined) return null;
      if (p.sid !== undefined && (typeof p.sid !== 'string' || p.sid.length === 0)) return null;
      return {
        userId: p.userId,
        reason: 'logout',
        jti: p.jti,
        ...(p.sid !== undefined ? { sid: p.sid } : {}),
      };
    }
    if (p.jti !== undefined || p.sid !== undefined) return null;
    ```
- `proxy.gateway.ts`：
  - `UserSocketMeta` 增 `sid?: string`；
  - `verifyClient` payload 增 `sid?: string`，返回值增 `sid?: string`；`const sid = typeof payload.sid === 'string' && payload.sid.length > 0 ? payload.sid : undefined;` 返回 `{ userId, jti, ver, ...(sid !== undefined ? { sid } : {}) }`；
  - `handleConnection` 解构 `const { userId, jti, ver, sid } = verified;` 传 `indexUserSocket(userId, client, { userId, jti, ver, ...(sid !== undefined ? { sid } : {}) })`；
  - `indexUserSocket` 复制 `sid`（条件写入避免 legacy 对象多出键；`unindex` 路径经 `socketUsers.get` 的 meta.userId，无需改）；
  - `kickUserForRevocation`：首段缺 jti 防御保留；`const eventSid = typeof event.sid === 'string' && event.sid.length > 0 ? event.sid : undefined;`；循环内：
    ```ts
    if (event.reason === 'logout') {
      if (!meta) continue;
      const sidMatch =
        !!eventSid &&
        typeof meta.sid === 'string' &&
        meta.sid.length > 0 &&
        meta.sid === eventSid;
      if (!sidMatch && meta.jti !== event.jti) continue;
    } else if (event.reason !== 'banned' && typeof event.version === 'number') {
      if (meta && typeof meta.ver === 'number' && meta.ver >= event.version) continue;
    }
    ```
  - 注释同步：头注 R28 边界说明（sid 族按当前会话覆盖轮换连接；legacy 回退）、`socketUsers` 注释、`verifyClient` 返回/载荷注释、`kickUserForRevocation` 注释。

### 3.5 测试与文档变更面

- user-service：`test/token.service.test.ts`（sid 签发/rotate 保留/legacy 轮换/会话值/族撤销/严格响应/Redis 故障）、`test/session-store.test.ts`（`parseSessionSid`/Lua 文本/`revokeSessionFamily` 调用参数与严格解析/fake 语义）、`test/session-store.redis-contract.test.ts`（opt-in：真实 Redis 下族撤销只删同 sid、保留其它 sid/用户、SREM 索引、幂等、版本不变）、`test/auth.service.test.ts`（logout 族撤销：同族旧 access 被删、其它 sid 保留、索引 SREM、版本不变、事件含 sid；legacy 回退仅当前、事件无 sid；access 键缺失时 refresh.sid 补族；无 userId 退化；Redis 故障 503 不发布；publish 失败 warn；既有测试更新为含 sid 的期望）、`test/session-revocation.test.ts`（publishSessionLogout 带/不带 sid、字段序、失败 warn）。
- api-gateway：`test/session-revocation.subscriber.test.ts`（logout 带/不带 sid 合法；`sid` 空串/非串非法；非 logout 带 sid 非法；消息分发含 sid）、`test/proxy.gateway.test.ts`（meta 含 sid；logout 按 sid 覆盖同族不同 jti 连接、不同 sid 不踢；event/meta 任一方缺 sid 回退 jti；sid 双方不一致不踢；缺 jti 防御保持；既有测试保持/更新期望）。
- 文档：`docs/design.md`、`docs/ops/first-deploy.md`、`docs/superpowers/plans/deviation-ledger.md`、第七批两份 spec 与 account-security spec 残余注记、本 spec、实现计划。
- 不改 `packages/protocol`、`apps/client`、`admin`、`scripts/verify-admin-static.mjs`（无改动仍需全量运行并记录）。

## 4. 测试判据

### 4.1 user-service

- `session-store.test.ts`：
  - `normalizeSid`：`null`/`undefined`/`''`/`'1'`/`1` ⇒ undefined；UUID/任意非空非 `'1'` string ⇒ 原值；`parseSessionSid`：`null`/`undefined`/`''`/`'1'` ⇒ undefined，其它非空 string ⇒ 原值。
  - `REVOKE_SESSION_FAMILY_LUA` 文本含 `SMEMBERS`/`GET`/`DEL`/`SREM`，不含 `INCR`。
  - `revokeSessionFamily(redis,'u1','sid-1','a1','r1')` 调 `eval(REVOKE_SESSION_FAMILY_LUA, 1, 'session:user:u1', 'session:', 'sid-1', 'a1', 'r1')`；无 refresh 时第 4 参数 `''`；`sid` 为空串/`'1'`/非 string 时抛 `invalid session family response` 且不调 eval。
  - 严格响应：`[1,'2']`/`[0,0]` 正常；`null`/`''`/`true`/`{}`/`[]`/`[1]`/`[1,2,3]`/`[-1,0]`/`[1.5,0]`/`['abc',0]`/`['01',0]`/`[9007199254740992,0]`/`new Array(2)`（稀疏）⇒ reject `invalid session family response`；eval 异常上抛。
  - fake 语义（JS 模拟，非真实 Lua）：预置 u1 索引 `{a1,a2,r2,legacy}` 中 `a1/a2/r2` 值同 `sid-1`、`legacy` 值 `'1'`、另一登录 `a3/r3` 值 `sid-2`、显式索引外 jti、索引内指向已缺失键的成员；撤销 sid-1 后同族键消失、`sid-2`/`legacy`/其它用户保留、索引只留其它 sid 与 legacy（缺失键成员不报错）、显式索引外 jti 仍被 DEL、版本键不变；索引中同时含显式 jti 时返回计数不双计（DEL 第二次 0/SREM 0）。
- `token.service.test.ts`：
  - `issuePair`：access.sid 与 refresh.sid 均为非空 string 且相等；两次 `issuePair` 的 sid 不同；`session:{access.jti}` 与 `session:{refresh.jti}` 值为该 sid；TTL 仍 2h/7d；`ver/mcp` 既有断言保持。
  - `rotate`：新旧 access/refresh 共享同一 `sid`；旧 refresh 被删/SREM、旧 access 仍在白名单与索引（既有语义）；`mcp`/`ver` 保持。
  - legacy 轮换：手工用 JwtService 签无 sid refresh（`ver:0`）并写 `session:{jti}='1'` + 索引，`rotate` 成功且新对无 `sid`、会话值 `'1'`；claims.sid 为 `''`/`'1'` 的非规范刷新按无 sid 处理（新对无 sid、值 `'1'`）。
  - `sessionState`：缺键（含 `get` 返回 `undefined`/`null`）`{present:false}`；`'1'`/空串 `{present:true}` 无 sid；sid `{present:true,sid}`；get 抛错 ⇒ `DomainError(UPSTREAM_UNAVAILABLE)`。
  - `revokeFamily`：委托 `revokeSessionFamily` 并返回 `{removed,srem}`；eval 抛错/非法响应/非法 sid ⇒ `DomainError(UPSTREAM_UNAVAILABLE)`。
  - `revokeAll` 既有行为（删索引内全部键/清索引/版本 +1/其它用户保留）保持绿；手工 `'1'` 成员仍被删（值无关）。
- `auth.service.test.ts`：
  - 新登录 `logout(access.jti, refreshToken, userId)`：access/refresh 失效、**rotate 遗留旧 access jti 也失效**、索引中同族成员移除、同用户另一登录（不同 sid）的 access/refresh 仍活跃且仍在索引、版本键不变；publish 一次 payload `{userId, reason:'logout', jti:access.jti, sid:<sid>}` 无 version；logger.log 含 `logout family revoked` 与 `removed=`。
  - 无 userId 但有 refreshToken：用 refresh claims.sub/sid 走族撤销并发布（含 sid）。
  - 仅 refresh 轮换后（rest.logout 场景）：旧 access A1（同 sid）与新 access A2；用 A2.logout → A1/A2/R2 全失效，事件 jti=A2.jti、sid 同族。
  - access 键已缺失（重复 logout/部分失败重试）但 refresh 可解析：用 refresh claims.sid 仍删族、事件带 sid、幂等 resolve。
  - legacy 令牌（会话值 `'1'`、无 sid）：仅删当前 access/refresh；事件无 `sid` 键；不误删同用户其他会话；**access 值 `'1'` 但 refresh claims 带 sid 时仍走 legacy（不得借 refresh 升级族撤销，事件无 sid）**；logger.log 含 `logout legacy fallback`。
  - refresh 无效/过期但 access 有效且有 userId：仍走族撤销、发布带 sid 事件（refreshClaims 缺失不阻碍）。
  - 刷新 token 属于同用户另一 sid：族 Lua 显式删除该 refresh jti（仅该 jti），不删其族；refresh 属于另一用户（边界直调）：不并入族 Lua，另以 refresh 自己的 sub best-effort revoke（索引归属正确）。
  - 无 userId 且无 refreshToken：`sessionState` 带 sid 但无 userId ⇒ warn `logout family skipped: missing userId`、退化 `revoke(accessJti)`、不发布；legacy 同样不抛不发布（既有语义保持）。
  - Redis 故障：`sessionState` get 抛错 ⇒ 503 不发布；族路径 eval 抛错（fake 模拟脚本前置失败）⇒ 503 不发布且未删键；legacy 路径 del 抛错 ⇒ 503 不发布；publish reject ⇒ logout 仍 resolve、已吊销、warn `session revocation publish failed`。
  - `session-revocation.test.ts`：带 sid payload 字段顺序 `{"userId":"u1","reason":"logout","jti":"jti-1","sid":"sid-1"}`；不带 sid/`''`/`'1'`/非字符串 sid 不写 sid 键；失败只 warn；既有 `publishSessionRevoked` 用例不变。
- `session-store.redis-contract.test.ts`（opt-in，无 env skip；本机无 `REDIS_CONTRACT_URL` 时 skip 并在报告记录，权威轮/有 Redis 环境必须执行）：真实 Redis 预置同用户两族（含旧 access 成员、旧 refresh 已删、legacy `'1'` 成员、指向已缺失键的索引成员）+ 另一用户；`revokeSessionFamily` 只删目标族与显式 jti、保留异 sid/legacy/其他用户、SREM 索引只留异族/legacy、索引外显式 jti 仍删除、索引缺失时仅删显式 jti、版本键不变、二次调用精确 `{removed:0,srem:0}`；finally 清理键。
- `auth.controller.test.ts`：既有断言保持（logout 透传 jti/refresh/userId；缺 jti 401；DomainError 503）。

### 4.2 api-gateway

- `session-revocation.subscriber.test.ts`：
  - `parseSessionRevocationEvent` 合法：`{userId:'u1',reason:'logout',jti:'jti-1'}`（无 sid）与 `{userId:'u1',reason:'logout',jti:'jti-1',sid:'sid-1'}`（含 sid）；非法新增：`sid:''`、`sid:1`、`sid:null`、非 logout（`banned`/`password_changed`）带 `sid:'sid-1'`；既有 logout 缺/空/非串 jti、logout 带 version、旧三 reason 带 jti、未知 reason 断言保留。
  - 消息分发：带 sid 的 logout 事件原样传给 `proxy.kickUserForRevocation`；多副本各自调用；既有断言保持。
- `proxy.gateway.test.ts`：
  - 握手元数据：带 `sid` 的 access payload ⇒ `socketUsers.get(id)` 含 `{userId,jti,ver,sid}`；无 sid 旧令牌 ⇒ meta 严格**不含 `sid` 键**（`'sid' in meta === false` 且既有 `toEqual({userId,jti,ver})` 保持）；非字符串/空串 sid ⇒ 视为 undefined（meta 不含 sid 键）。
  - logout 按 sid：同用户三个连接——A(`jti-1`, sid `s1`, 旧轮换 access)、B(`jti-2`, sid `s1`, 当前 access)、C(`jti-3`, sid `s2`, 其他设备)；事件 `{userId:'user-1',reason:'logout',jti:'jti-2',sid:'s1'}` ⇒ 踢 A+B（各收帧 `{code:10004,message:'已退出登录',reason:'logout'}`、disconnect(true) 宽限后、unindex），C 无 emit/无 disconnect/仍在索引；返回 2。
  - 回退与并集：事件无 sid、meta 有 sid ⇒ 仅 jti 精确命中；事件有 sid、meta 无 sid ⇒ 仅 jti 精确命中；双方均有 sid 但不同且 jti 不同 ⇒ 不踢；**双方均有 sid 但不同且 jti 相同 ⇒ 仍踢（jti 精确兜底，H1 修正）**；meta 有 sid 但缺 jti、事件 sid 相同 ⇒ 仍踢；meta 缺失 ⇒ 不踢；ver 高低不影响 sid 匹配；direct 调用 `sid:123` 按缺省回退 jti 不抛。
  - 缺/空 jti 防御保持（有无 socket 两态 0+warn）；既有密码类/封禁/停机 timer/emit 抛错用例保持绿。
- `session-revocation.redis-contract.test.ts`（opt-in）：既有契约保持不变（不新增 logout 用例、不改既有断言）；无 env skip。

### 4.3 静态闸/全量回归（不改 protocol/client/admin，仍全量）

- `npm -C packages/protocol test`/`run lint`（必要时 build，以验证 dist 未被意外影响）；`user-service`、`api-gateway`、`config-service`、`shared`、`payment-service`、`room-service`、`robot-service`、`currency-service`、`apps/client`、`tools/conformance` 的 `test`/`run lint`。
- `node scripts/verify-admin-static.mjs`、`node scripts/admin-players-probe.mjs`、`node scripts/admin-config-tabs-probe.mjs`、`node scripts/verify-monitoring.mjs`（未改也记录既有全量结果）。
- 无 `REDIS_CONTRACT_URL` 时 user-service `session-store.redis-contract` 与 api-gateway `session-revocation.redis-contract` skip 并记录；无 Docker 不跑真栈 conformance（登记边界）。
- 工作区干净；每任务独立 commit（尾行 `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`）。

## 5. 错误处理、边界与显式残余

- **登出错误面**：`sessionState` GET 故障 / 族撤销 Lua 脚本前置失败或非法响应 / legacy access `DEL` 故障 ⇒ `DomainError(UPSTREAM_UNAVAILABLE)` → 控制器 503 `10007`（既有映射），不发布事件；refresh verify/revoke 失败仍按既有语义忽略（不失败、不算未登出）；publish 失败只 warn。**EVAL 响应歧义**：Lua 只保证脚本内部原子；若脚本已在 Redis 执行成功但响应丢失/超时/非法，调用方仍收到 503，此时键可能已删除而事件未发布（at-most-once）；客户端/调用方重试可利用 refresh `claims.sid` 再跑族撤销（幂等）并补发事件。不新增错误码/状态码。
- **幂等**：重复 logout：access 键已删除 ⇒ `sessionState {present:false}`，若带仍可验签的 refresh token 则用其 `claims.sid` 再次族撤销（Lua 全 0）并发布同事件；不带 refresh 且无 userId ⇒ 仅 `revoke` 空操作；均 resolve。
- **版本/其他会话**：族撤销不读写 `session:user:{userId}:ver`；只删值==`sid` 的成员 + 显式当前 jti；同用户其他登录/设备不同 `sid` 完全保留；legacy `'1'` 成员与损坏值成员不被族匹配（仅显式 jti 可删）；`revokeAll`（改密/重置）与 `banned` 行为不变；`mcp` 门禁、设备绑定、refresh 原子防重放不变。内部信任前提：生产路径 `X-User-Id` 为 access token 的 sub（网关注入）。
- **旧令牌/滚动升级**：无 `sid` 令牌（会话值 `'1'`）走 legacy 路径：仅撤销当前 access/refresh、事件无 `sid`、网关切线回退 jti（第七批行为）；`rotate` 对无 sid refresh 保持无 sid（不升级），legacy 链在重新登录后获得 `sid`；旧网关收到带 `sid` 载荷按原 jti 语义工作（JSON 未知字段忽略；不校验额外字段）。**残余**：legacy 旧轮换 access 仍存活至 TTL（上限 refresh 7d / access 2h）；**旧 user-service 实例在混合/回滚期处理 rotate 会把带 sid 会话重签为无 sid 并写 `'1'`（链降级，先前带 sid 的旧 access 留至 TTL，之后登出退化为 legacy/事件无 sid），需运维按部署顺序缩短窗口**。
- **索引缺失/淘汰**：族撤销依赖 `session:user:{userId}` 枚举历史 jti；索引丢失仅显式删当前 access/refresh，同族旧轮换 access 留至 TTL 且**无版本兜底**（运维文档新增要求：玩家会话键 `session:{jti}` 与 `session:user:{userId}` 需 Redis 持久化并避免淘汰；丢失/淘汰后旧轮换 access 需由改密/重置（`revokeAll`）、封禁旗或 TTL 自然过期收敛（重新登录不会清除旧 access））。
- **边界输入（内部信任前提）**：生产路径 `X-User-Id`=access sub、refresh 与 access 同会话；直接调用缺 `userId` 时 `eventUserId` 取 refresh claims.sub；若 access 键已缺失，`sid` 回退到提交的 refresh `claims.sid`（用于幂等重试），此时会撤销该 refresh 所属 sid 族（同用户另一 sid 或异用户 refresh 按提交者身份处理；网关注入路径不会混入异用户 refresh）；legacy 路径无 `userId` 时 access 的索引成员不被 SREM（既有行为，留待 `revokeAll`/TTL）。
- **并发残余**：`issuePairAtVersion` 四条写入非原子；logout 与 rotate 在 `DEL` 旧 refresh 之后至两次 `SET`+`SADD`/`EXPIRE` 完成前的任意交错窗口，logout Lua 可能看不到未入索引的新 jti（或先删已写键后 rotate 再 `SADD`），导致同 sid 新对存活（既有 logout/rotate 竞态同源，不递增版本）；不新增锁/事务；依赖客户端串行刷新/登出。**【2027-01-01 第十批注记 · logout↔rotate 交错窗口关闭】**rotate 改为单段 Lua 原子化（见 2027-01-01-batch10-session-rotate-claim-lua-failclosed-design.md）：先 rotate ⇒ 新对已入索引/值=sid 被族删；先 logout ⇒ 旧 refresh 已删，rotate `DEL` 得 0 拒绝；`revokeAll` 前后同理安全。`issuePairAtVersion` 登录签发非原子维持（新 sid 与族不匹配）；其余残余保留。**【2027-01-01 第十一批注记 · 登录签发原子化关闭】**`issuePairAtVersion` 改为单段 `ISSUE_SESSION_PAIR_LUA` 原子写入两键会话键（值=sid 或 legacy `'1'`，EX 2h/7d）+ `SADD` 索引两 jti + `EXPIRE` 7d（`TYPE` 预检索引坏类型返回 `invalid-state` 零写入；严格响应解析，异常 503）；关闭四条非原子写入/未入索引孤儿会话键窗口；保留原有快照版本语义（不新增版本前置拒绝）、EVAL 响应歧义等残余；真实 Lua 由 opt-in 契约/权威轮验证（本机 skip）。
- **多副本/多连接**：`session:revoked` 广播到每个网关副本，各自只踢本地匹配 socket；同 `sid` 多连接（同 token 多页签/旧轮换 access 连接）全部命中；不同 `sid` 零影响；**多页签（2027-01-01 第九批客户端通道收窄）**：顺序场景（他页签已轮换并写 storage）下 signOut 优先 storage 最新令牌+单次重试、刷新确定拒绝采纳同源页签轮换结果、登出广播其他页签静默清场；原「access 已过期且 refresh 被其他页签轮换消耗 ⇒ 不发服务端登出/不发布」已关闭；仍残余并发同时刷新极端窗口/同源异账号单槽/无 WS 远端静默无原因/App·小程序不支持多页签；发布/帧 at-most-once/best-effort 残余维持。 **【2027-01-01 第十二批注记】**设备解绑发布内部事件 `device_unbind`（无 version/jti/sid；网关按 `revoked` 文案踢该 userId 本实例全部本地连接，显式不按版本过滤；protocol/client 零改动）；只踢 WS 不吊销令牌；旧设备 refresh/密码静默首绑残余（U9）登记；既有登出族/其他残余不变。
- **性能边界**：每次族撤销 `SMEMBERS`+逐成员 `GET`（O(用户索引成员数)），成员数随 rotate 净增（旧 access 成员保留至登出/revokeAll/索引 7d TTL 过期）；不对过期成员顺手 SREM（避免与并发 issuePair 写入竞态）；单用户正常规模小，登记为已知性能边界。
- **路径/协议/客户端**：`sid` 不进 HTTP 头/响应/`system.error`；协议枚举不变；客户端不解析 JWT `sid`、静默清场不变；`docs/client-protocol.md` 不变。
- **Redis/运维**：无新键；`session:{jti}` 值由 `'1'` 改为 `sid`（仅存在性判活读取方不受影响）；`session:user:{userId}` TTL 7d、版本键无 TTL/持久化/不淘汰要求不变；**运维文档补充玩家会话键持久化/不淘汰与索引丢失后果**；`session:revoked` 无持久化 at-most-once 不变。
- **不做清单边界**：无新配置键/错误码/DB 迁移/conformance 源码/客户端协议改动；**fake Redis 测试只模拟预期语义，不执行真实 Lua 文本；真实 Lua 仅由 opt-in 契约测试（`REDIS_CONTRACT_URL`）与权威轮/有 Redis 环境验证；本机无 Redis/Docker ⇒ skip 并记录**。

## 6. 风险

- **会话值语义变更**：需全仓确认无生产代码读取 `session:{jti}` 值（已核对：仅 `SessionGuard.isActive` 用 `EXISTS`；`rotate`/`revoke`/`cleanup`/`REVOKE_ALL_SESSIONS_LUA` 仅 `DEL`/`EXISTS`；其它服务只读 `game:session:*`）；测试中人工写 `'1'` 的 legacy 场景继续按 `parseSessionSid` 处理。
- **Lua 语义与假绿**：fake Redis 测试只模拟预期语义、不执行真实 Lua 文本；真实 Lua 仅由 opt-in `REDIS_CONTRACT_URL` 契约测试（本机无 Redis 时 skip，权威轮/有 Redis 环境必须执行）验证。新 Lua 契约必须覆盖：同 sid 族删除（含旧 access、旧 refresh 已删）、异 sid 保留、legacy `'1'` 成员保留、索引内缺失键成员不报错、显式索引外 jti 兜底、索引缺失仅删显式 jti、版本键不变、二次调用精确 `{removed:0,srem:0}`；严格响应负例覆盖 `null`/`''`/`true`/长度≠2/负数/小数/超安全整数。
- **旧测试期望更新**：`auth.service.test.ts` 的 logout 事件现在含 `sid`（新令牌）且族撤销走 `eval` 而非 `del`；既有「access 吊销失败」用例需分别覆盖 legacy `del` 失败与族路径 `eval`/`get` 失败，不能删弱断言；`token.service.test.ts` 的 set 次数仍为 2（一次 issuePair）不因 sid 增写（**【2027-01-01 第十一批注记】**签发会话对改单段 `ISSUE_SESSION_PAIR_LUA`，`set` 次数断言已迁移为「单次 `eval` + 终态键值/TTL/索引」；登录签发非原子残余已关闭）；`fakeRedis.eval` 分支需兼容所有既有登录/登出/改密测试；`proxy.gateway.test.ts` 的 meta `toEqual` 与 `accessPayload` 夹具需兼容无 sid 旧载荷（无 sid 时 meta 严格不含 sid 键）。
- **logout 顺序**：`sessionState` 先于任何删除（故障 ⇒ 503 无副作用）；refresh verify 提前但不产生副作用；族撤销单次 Lua 原子；legacy 路径保留 access 失败即 503 且不发布；publish 在全部吊销之后。
- **并发**：logout/rotate 交错窄窗口如实登记，不通过加版本规避（会伤其他设备）；不引入新锁。
- **文档一致性**：`docs/design.md` §5.1/§7.1/§7.2/§10.1/§11、`docs/ops/first-deploy.md`（含玩家会话键持久化/不淘汰要求与升级/回滚顺序）、台账 R28、第七批两份 spec 与 account-security spec 注记需同步「session 值=sid」「旧轮换 access 登出即撤销（有 sid）」「REST 轮换后 WS 按 sid 命中」「legacy/旧实例混跑残余保留」；实现后 grep 旧断言避免残留矛盾。
- **无关改动**：基线干净；不触碰 config-service/admin/growth/room/robot/currency/payment/protocol/client；全量验证只验证不修改。

## 7. 涉及文件

- user-service：`src/auth/session-store.ts`、`src/auth/token.service.ts`、`src/auth/session-revocation.ts`、`src/auth/auth.service.ts`（`src/users/users.controller.ts` 仅注释）；`test/session-store.test.ts`、`test/session-store.redis-contract.test.ts`、`test/token.service.test.ts`、`test/auth.service.test.ts`、`test/session-revocation.test.ts`。
- api-gateway：`src/gateway/session-revocation.subscriber.ts`、`src/gateway/proxy.gateway.ts`；`test/session-revocation.subscriber.test.ts`、`test/proxy.gateway.test.ts`。
- docs：`docs/design.md`、`docs/ops/first-deploy.md`、`docs/superpowers/plans/deviation-ledger.md`、`docs/superpowers/specs/2026-12-31-logout-session-revocation-design.md`、`docs/superpowers/specs/2026-12-31-session-revocation-realtime-design.md`、`docs/superpowers/specs/2026-12-31-account-security-design.md`、本 spec、`docs/superpowers/plans/2026-12-31-session-sid-family.md`。

## 8. 审查记录

### 设计对抗审查（2026-12-31，独立 reviewer）

结论：阻断 0；高 5（H1–H5）、低 8（L1–L8），已全部吸收修订：

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| H1 | 高 | 双方 sid 均存在且不等时若同时不比对 jti，会漏踢 `jti` 精确相同的当前 token 连接（sid 来源分叉/损坏时） | 已改 D8/§1.1 S5/§3.4/§4.2/§5：匹配条件改为 **jti 精确相等 OR sid 均为非空且相等**（并集）；补「sid 不同但 jti 相同仍踢」「meta 有 sid 缺 jti 且 sid 同仍踢」用例。 |
| H2 | 高 | 未登记混合/回滚期旧 user-service 处理 rotate 会按旧 `sign` 重签无 sid 并写 `'1'`，把 sid 链降级为 legacy | 已改 D10 ①/§5/§6/S6：显式登记降级残余与影响上限；`docs/ops/first-deploy.md` 升级/回滚段同步说明部署顺序与窗口内重登。 |
| H3 | 高 | “族撤销失败即 503 未删任何键/无半态”过度承诺：EVAL 已执行但响应丢失/超时/非法时键可能已删、事件未发布 | 已改 §2.2 A/§5/§6/§4.1：区分脚本前置失败（无副作用）与执行后响应丢失/歧义（503、可能已提交、at-most-once 事件叠加，重试可用 refresh claims.sid 补族与补发）。 |
| H4 | 高 | 自述“fake 与真实 Redis 契约都真实执行 Lua”不实；默认环境 fake JS 不执行 Lua 文本 | 已改 §5/§6/§4.1：明确 fake 仅模拟预期语义、真实 Lua 仅 opt-in 契约验证（本机 skip 记录）；契约测试覆盖分支逐项列全（同 sid/异 sid/legacy `'1'`/缺失键成员/索引外 jti/索引缺失/版本不变/二次全 0）。 |
| H5 | 高 | 运维文档此前未写 `session:{jti}`/`session:user:{userId}` 的持久化/不淘汰要求，且族撤销无版本兜底 | 已改 S6/D10 ②/§5/§6：`docs/ops/first-deploy.md` 新增玩家会话键持久化/避免淘汰要求、索引丢失后果（旧轮换 access 至 TTL、无版本兜底）与恢复动作；`docs/design.md` §5.1/§10.1 依赖说明同步。 |
| L1 | 低 | `parseSessionSid`/`revokeSessionFamily`/`sign` 对异常值与 legacy 哨兵缺护栏 | 已改 D2/D3/§3.1/§3.2：新增 `normalizeSid`（非空且 ≠`'1'`）；`revokeSessionFamily` 前置校验非法 sid；`sign`/`rotate`/`issuePairAtVersion` 统一归一；`sessionState` 用 `raw == null` 判缺键。 |
| L2 | 低 | 测试缺 legacy `'1'` 成员保留、缺失键成员、`'1'`+refresh sid 不升级、refresh 无效仍族撤销、meta 无 sid 严格无键、空串 sid 不写载荷等；契约期望措辞松动 | 已补入 §4.1/§4.2 判据并钉死契约二次 `{removed:0,srem:0}`、meta `'sid' in meta === false`；gateway 契约测试改为「保持不变（不新增用例/不改断言）」。 |
| L3 | 低 | 服务端日志未定义 | 已改 D4/§1.1 S2/§3.3/§4.1/§5：族撤销成功记 `logout family revoked userId=.. removed=.. srem=..`；legacy 回退记 `logout legacy fallback ...`；sid 存在但缺 userId 记 warn `logout family skipped: missing userId`；`TokenService.revokeFamily` 返回计数。 |
| L4 | 低 | 多页签 access 过期 + refresh 已被他页签轮换消耗时 `rest.logout` 无法发服务端登出 | 已登记 D10 ⑥/§5（既有 R35 限制，不在本批改客户端）。 |
| L5 | 低 | 并发窗口描述不精确：`issuePairAtVersion` 四条写入非原子，SET 后 SADD 前也可交错 | 已改 D10 ③/§5/§6：窗口写准为 `DEL` 旧 refresh 之后至 `SET`+`SADD`/`EXPIRE` 全部完成之前；不新增锁/事务，登记依赖客户端串行。 |
| L6 | 低 | 族撤销 Lua O(用户索引成员数)，旧 access 成员过期后仍留索引 | 已改 D3/§5/§6：登记规模假设与性能边界；不顺手 SREM 过期成员（避免并发 issuePair 竞态）。 |
| L7 | 低 | spec 内部签名/参数序/`sid` 公式不一致 | 已统一 `REVOKE_SESSION_FAMILY_LUA`（KEYS/ARGV 序）、`revokeSessionFamily(redis,userId,sid,accessJti,refreshJti?)`、`publishSessionLogout` 合法 sid 公式、`sessionState` 三态描述。 |
| L8 | 低 | 跨用户/跨族 refresh 的 SREM 归属与旧版不等价 | 已改 D4/§3.3/§4.1/§5：同用户 refresh 作为显式 jti 并入族 Lua；跨用户 refresh 不并入族 Lua，另以自身 sub best-effort `revoke`；记录生产 `X-User-Id`=access sub 的内部信任前提。 |

修订后进入实现计划。

### 代码审查记录（2026-12-31，独立 reviewer，范围 `5e0f44e..77b0ba0`）

结论：**Critical 0 / Important 0**；Minor 6（M1–M6）：

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| M1 | Minor | 计划执行状态与 spec 代码审查记录未回填 | 已在实现计划「执行状态」「代码审查记录」与本节补全（提交 SHA/验证结果）。 |
| M2 | Minor | `proxy.gateway.ts` 类头注/socketUsers/verifyClient 注释仍写旧「已建 WS 不因登出断开」/无 sid | 已同步为 `{userId,jti,ver,sid?}`、logout 按 jti 精确或 sid 相等及残余指引（`77b0ba0`，纯注释）。 |
| M3 | Minor | ops/spec 写索引丢失后旧轮换 access 可由「登录」收敛，与实现不符 | 已更正为改密/重置 `revokeAll`、封禁旗或 TTL 自然过期；重新登录不清除旧 access（`77b0ba0`）。 |
| M4 | Minor | `docs/client-protocol.md`/protocol `messages.ts` 注释仍写「按 jti 踢当前会话」 | 按本 spec D9（协议面/客户端零改动）不改；服务端行为按 sid/jti 匹配已记录于 design §5.1/§7.1/§11，作为已知遗留文案登记。 |
| M5 | Minor | 缺 ver 高低不影响 sid 匹配显式用例 | 已补 `ver:99 + sid 命中` 用例（`77b0ba0`）。 |
| M6 | Minor | 契约测试固定全局 jti 键名；真实 Lua 本机 skip | 已改唯一键名（`77b0ba0`）；无 `REDIS_CONTRACT_URL` 时 3 条契约 skip，须权威轮/有 Redis 环境执行。 |

核实通过项：会话族 Lua 语义/参数/计数/不碰版本、sid 规范化与严格解析、TokenService 签发/轮换/legacy、AuthService.logout 顺序/分支/日志/失败语义/发布时机、事件载荷字段序、网关 parse 严格性与 jti/sid 并集匹配/meta 条件写入、其他 reason/缺 jti 防御逐字不变、既有断言未弱化、无无关改动；文档/台账/旧 spec 注记已同步（M3/M4 除外）。

> **【2027-01-02 第十四批注记 · 解绑标记管理手柄】**新增管理详情只读 `unbindMarker`（旧设备+剩余 TTL）与 `DELETE /api/admin/risk/users/:userId/device-unbind-marker`（policy P-r6 严格单段 super_admin|operator；只 DEL `risk:unbind:{userId}`、不删绑行/不动 `risk:binding`/不动令牌/不 revokeAll；无标记幂等 200 no-op 不审计，有标记先写 `risk_actions(unbind_clear,{previousDeviceId,readFailed})` 审计后 DEL，DEL 失败 warn 仍 200；审计动作全集/下拉/文档同步）；原「无 admin 清除手柄」残余关闭，滚动升级旧网关/旧 user-service 窗口与审计/DEL 非原子残余登记；详见 `2027-01-02-batch14-refund-reconcile-unbind-marker-orphan-pending-design.md`。

**【2027-01-03 第十五批注记 · 设备解绑标记读取与清除审计】**`risk:unbind:{userId}` 读取改单段 Lua（`READ_UNBIND_MARKER_LUA`：get+pcall pttl；空串按旧语义、get/wrongtype/非串/畸形 ⇒ readFailed、pttl 失败 ⇒ deviceId+remainingTtlMs null+warn 含原因；无新键）；`unbind_clear` 审计 detail 增 `outcome`（INSERT attempted → DEL → 按 insertId UPDATE cleared/del_failed；UPDATE 失败/0 行/缺 insertId 只 warn 保留 attempted；INSERT 失败 500 不 DEL；服务端同请求回填 audit detail 为受控例外）；响应仍 200 `{ok:true}`、无标记 no-op/缺标记不 404/不删绑行/不改令牌/不 revokeAll 不变；滚动旧 pod 两跳/新 pod Lua 兼容。详见 `2027-01-03-batch15-refund-unknown-reconcile-unbind-audit-orphan-pending-design.md`。
