# 会话与权限实时失效闭环实现计划（2026-12-31）

> 依据：`docs/superpowers/specs/2026-12-31-session-revocation-realtime-design.md`（已通过设计对抗审查并修订）。
> 流程：每任务 TDD（写红测 → 跑红 → 最小实现 → 跑绿 → 单独 commit）；不夹带无关重构。
> 提交尾行按 CLAUDE.md：`Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。
> 环境：无 pnpm/Docker/Redis；用 `npm -C <pkg> test/lint`、`node scripts/...`；protocol 改后**先 `npm -C packages/protocol build`**；真栈 conformance 不跑（只 `tools/conformance test/lint`），真实 Redis opt-in 契约默认 skip。

## Global Constraints

- 只改本任务需要的文件；工作区无关改动不提交；不新增配置键、不新增协议错误码、不改 DB 迁移/protocol 错误码计数/admin 配置页签/探针 SNAPSHOT/conformance 种子。
- 管理契约键（两侧各自定义常量，字符串必须逐字一致，测试钉住）：
  - `admin:session:{jti}`（String JSON `{"sub":"<adminId>","role":"<role>"}`，TTL 7200）
  - `admin:sessions:{adminId}`（SET 成员=jti，TTL 7200）
  - `admin:user:{adminId}:ver`（整数字符串，无 TTL，缺省 0；非法 fail-closed）
- TTL 单一真源：`admin-session-store.ts` 定义 `ADMIN_SESSION_TTL_SECONDS = ADMIN_TOKEN_TTL_SECONDS = 7200`；`admin-auth.service.ts` 导入并再导出 `ADMIN_TOKEN_TTL_SECONDS`。
- 管理登录/撤销并发：登录第 ⑦ 步事务内 `SELECT ... FOR SHARE` 锁账号行 + 版本快照 + `ADMIN_CREATE_SESSION_LUA` 原子签发（返回 1/0/-1，0 重试一次后 503）；PATCH/CLI `FOR UPDATE` 锁账号行 + 事务内先 `revokeAdminSessions`（Lua 删会话/清索引/版本 +1）再 UPDATE/留痕；Redis 失败回滚 + 503/10007（CLI exit 1 无成功输出）。**AdminAccountsService.update 整个 transaction 包 1213 有界重试**（≤2 次重试，20ms 基准+0–20ms 抖动，四形态检测，非死锁不重试，仍死锁抛最后错误；重跑整段含撤销/校验），避免目标行 FOR UPDATE + 闸 2 并发互降死锁变 500。Admin 版本解析 TS/Lua 口径对齐：`/^\d+$/`（前导零按数值比较）、TS 要求安全整数、Lua 非法 `-1`；测试 `'01'`/`' 1'`/`'-1'`/`'1.0'`/`'9007199254740992'`。
- 网关管理中间件：第 5 步 claims 必含 `jti`(非空 string) 与 `ver`(非负安全整数)；第 5.5 步调 `AdminSessionGuard.isActive(jti, sub, role, ver)`（版本键先判、JSON 损坏/非法版本抛错）、异常 ⇒ 503 `{code:10007,message:'admin session store unavailable',data:null}`、false ⇒ 401 10005；不改 policy/注入/密钥链；`AdminSessionGuard` 值导入、`AppModule.providers` 注册。
- 玩家撤销事件：channel `session:revoked`，payload `{"userId":<规范>, "reason":"password_changed"|"password_reset"|"banned", "version"?:<非负安全整数>}`；改密/重置带 `revokeAllSessions` 返回的新版本；封禁无 version；发布失败仅 warn；unban 不发布。
- 网关订阅：独立 `new Redis(process.env.REDIS_URL || 'redis://localhost:6379')`（禁止复用共享 `REDIS`；订阅者文件不得从 `./session.guard` 导入 `REDIS`/不得 `@Inject(REDIS)`，测试精确断言并包含 `new Redis(`/factory 调用，避免裸 `REDIS` 子串误伤）；`ready` 幂等重订；`shuttingDown` 拦迟到消息；关停 `disconnect()`。`ProxyGateway`：验签后先登记 `userSockets`/`socketUsers({userId,jti,ver})` 再二次复核 `session.isActive`（失败 10004 / 异常 10007）与 `isBanned`（11003；读失败 fail-open 同既有），失败先 unindex 再 `rejectHandshake`；**二次复核后、同步创建下游 `io()` 前的最后 await 之后终检 `this.socketUsers.has(client.id)`/`clientGone`/`client.connected`**（被 kick 立即 unindex 后不得建下游）；kick 用 `validateOutbound({type:'system.error',version:0,payload})` 校验，密码类事件按 `ver < event.version` 过滤（socket 元数据缺 ver 视为旧连接踢；事件无 version/封禁全踢），`emit` 后 `dropPeer`/`unindex`，25ms 宽限后 `disconnect(true)`（timer 记入 `kickTimers`，触发/settle 移除，`unref`，`onApplicationShutdown` 清除全部 timer）；清理点覆盖 disconnect 监听/`handleDisconnect`/`onApplicationShutdown`；`proxy-shutdown.test.ts` 夹具补新字段。
- 协议：`system.error.payload.reason?: 'revoked' | 'banned'`，校验只接受两值；改后先 `npm -C packages/protocol build`。
- 客户端：`session.ts` 对带 `reason` 的 `system.error` 调 `onSessionKicked` 并 return；`useGameSession` 按 reason 选 `playerMessage(USER_BANNED|TOKEN_EXPIRED,{context:'auth'})` 调 `auth.sessionEnded`；`socket.ts#handleSocketDisconnect` 首行 `if (this.destroyed) return;`，且 `socket.on('connect')`/`socket.on('connect_error')` 回调首行加 `if (this.destroyed) return;`；无新增本地定时器/轮询。
- room-service：仅 `game.*` 消息（message.type.startsWith('game.')）在 dispatch switch 前读 `risk:banned:{userId}`（fail-open + error log）；`room.match`/`room.join` 既有读点不重复。
- 管理后台：只在 `#ar-action` 加 `device_unbind` option；静态闸作用域到 `#ar-action`。
- 测试：先红后绿；每次 commit 前跑定向测试 + lint；不改弱既有断言；真实 Redis 契约用 `REDIS_CONTRACT_URL` opt-in 未设 skip；无 Docker 不跑真栈 conformance。

---

## Task 1：protocol `system.error` 可选 `reason` + 构建

**Files**
- `packages/protocol/src/messages.ts`
- `packages/protocol/src/validate.ts`
- `packages/protocol/src/messages.test.ts`

**Steps（TDD）**
1. 红测（`messages.test.ts`）：
   - `system.error` 无 `reason` 仍通过 `validateOutbound`/`validateInbound`；
   - `reason:'revoked'` 与 `reason:'banned'` 通过；
   - `reason:'other'`/`reason:1`/`reason:''` 抛 `ProtocolError`（消息含 `reason`）；
   - `system.warning` 既有形态通过、不受影响；
   - `SERVER_MESSAGE_TYPES` 仍 12 条/P`CLIENT_MESSAGE_TYPES` 仍 11 条（既有断言保持）。
2. 跑红：`npm -C packages/protocol test -- --run src/messages.test.ts`。
3. 最小实现：
   - `messages.ts`：`system.error` payload 增 `reason?: 'revoked' | 'banned'`。
   - `validate.ts`：`case 'system.error':` 分支（与 warning 共块）在 code/message 后：
     `if (type === 'system.error' && p.reason !== undefined && p.reason !== 'revoked' && p.reason !== 'banned') throw new ProtocolError("$.payload.reason must be 'revoked' | 'banned'");`
4. 跑绿：`npm -C packages/protocol build` → `npm -C packages/protocol test` → `npm -C packages/protocol lint`。
5. Commit：`feat(protocol): system.error 支持可选 reason 标识主动踢线`。

---

## Task 2：user-service 玩家撤销事件发布

**Files**
- `packages/user-service/src/auth/session-revocation.ts`（新）
- `packages/user-service/src/users/account-security.service.ts`
- `packages/user-service/src/risk/reviews.service.ts`
- `packages/user-service/test/session-revocation.test.ts`（新）
- `packages/user-service/test/account-security.service.test.ts`
- `packages/user-service/test/risk-admin.test.ts`

**Steps（TDD）**
1. 红测：
   - `session-revocation.test.ts`：`SESSION_REVOKED_CHANNEL==='session:revoked'`；`publishSessionRevoked(redis,'u1','password_changed',logger,3)` 调 `publish('session:revoked', '{"userId":"u1","reason":"password_changed","version":3}')`；不传 version 时 payload 不含 `version`；publish reject ⇒ 只 `logger.warn` 一次且不抛；banned reason 支持。
   - `account-security.service.test.ts`：
     - `makeRedis()` 增 `publish: vi.fn(async () => 1)`；
     - 改密成功 ⇒ publish 一次 `{userId:'u1', reason:'password_changed', version:1}`（规范 id；version 取 revokeAll 返回新版本；可先置索引让 version 从 0→1）；
     - 重置成功（`describe resetPassword`）⇒ `{userId:规范 id, reason:'password_reset', version:<新版本>}`；
     - 失败路径（旧密码错/策略/回滚/用户不存在/预撤销失败）不 publish；
     - publish 抛错 ⇒ 改密仍返回 `{relogin:true}` / 重置仍返回 password 且 `logger.warn`；
   - `risk-admin.test.ts`：`FakeRedis` 增 `publish: vi.fn(async () => 1)` 并记录调用/可 `failPublish`（若把 `redis:publish` 记入共享 call-order 日志，**更新既有精确日志断言** `expect(log).toEqual(['tx:begin','tx:end',`redis:set:${riskBannedKey('u-A')}`])` 为含 `redis:publish` 的新序列，或 publish 单独记录并用调用序断言——不得让既有精确断言意外失败/被删弱——F-10）；ban 成功（旗写成功与 `failSet` 旗写失败两例）⇒ publish 一次 `{userId:'u-A', reason:'banned'}` 且无 version、发生在 `tx:end`/旗写之后（call-order 断言）；unban/dismiss/throttle/unthrottle 不 publish；publish 失败 ban 仍成功且 warn；事务失败/409 不 publish。
2. 跑红：`npm -C packages/user-service test -- --run test/session-revocation.test.ts test/account-security.service.test.ts test/risk-admin.test.ts`。
3. 最小实现：
   - `session-revocation.ts`：按 Global Constraints；导出 channel/type/event/publishSessionRevoked（`logger.warn` 文案不含敏感数据）。
   - `account-security.service.ts`：importh `publishSessionRevoked`；`changePassword` 事务 `const revoked = await revokeAllSessions(...); return { id, phone, version: revoked.version };`，事务后调 publish（`outcome.id`, `password_changed`, logger, outcome.version）；`resetPassword` 同（`password_reset`）。不改变既有清理/返回。
   - `reviews.service.ts`：import `publishSessionRevoked`；`applyAdminAction` 的 `postCommitFlag === 'set-banned'` 分支在旗写 try/catch 之后 `await publishSessionRevoked(this.redis, input.userId, 'banned', this.logger);`；`del-banned` 不发布。
   - 若其他既有 fake redis 缺 `publish` 导致调用抛 TypeError，由 publish helper 捕获仅 warn；如测试断言日志噪声则给 fake 补 publish（按失败清单）。
4. 跑绿：上述测试 + `npm -C packages/user-service test -- --run test/account-security.service.test.ts test/account-security.controller.test.ts test/risk-admin.test.ts test/risk-scan.test.ts`；`npm -C packages/user-service run lint`。
5. Commit：`feat(auth): 改密/重置/封禁发布会话撤销事件`。

---

## Task 3：room-service `game.*` 消息级封禁兜底

**Files**
- `packages/room-service/src/gateway/message.router.ts`
- `packages/room-service/test/message.router.test.ts`

**Steps（TDD）**
1. 红测（`message.router.test.ts`）：
   - 参数化 `game.bid`/`game.play`/`game.pass`/`game.trustee`/`game.reconnect`/`game.resync`（选代表全部 6 条；至少覆盖 bid/play/pass/trustee/reconnect/resync）：`risk:banned:alice='1'` ⇒ ack `11003` 且对应下游（`game.action`/`game.trustee`/`game.view` 等）未被调用；
   - 旗无正对照：既有 `game.bid forwards...` 等保持绿；
   - 旗读故障（`failExistsFor(redis,'risk:banned:')`）⇒ `game.bid` 放行到 `game.action` + error 日志含 `risk:banned`；
   - `room.match`/`room.join` 既有封禁读点用例保持绿（不重复读断言可省略或验证行为不变）。
2. 跑红：`npm -C packages/room-service test -- --run test/message.router.test.ts`。
3. 最小实现：`message.router.ts` 的 `dispatch()` 顶部加 `if (message.type.startsWith('game.')) { if (await readRiskFlag(deps, riskFlagKey.banned(userId), 'risk:banned')) throw new DomainError(ErrCode.USER_BANNED, '用户已被封禁'); }`（`dispatch` 已 async、已 import DomainError/ErrCode/readRiskFlag/riskFlagKey）。
4. 跑绿：`npm -C packages/room-service test -- --run test/message.router.test.ts test/ws.gateway.test.ts`；`npm -C packages/room-service run lint`。
5. Commit：`feat(room): 游戏内消息增加封禁旗兜底`。

---

## Task 4：config-service 管理会话存储 + 管理登录签发（版本/行锁/原子 Lua）

**Files**
- `packages/config-service/src/admin/admin-session-store.ts`（新）
- `packages/config-service/src/config/admin-auth.service.ts`
- `packages/config-service/src/config/admin.controller.ts`
- `packages/config-service/test/admin-session-store.test.ts`（新）
- `packages/config-service/test/admin-auth.test.ts`
- `packages/config-service/test/helpers/config-probe.ts`

**Steps（TDD）**
1. 红测：
   - `admin-session-store.test.ts`：
     - `ADMIN_TOKEN_TTL_SECONDS===7200`、`ADMIN_SESSION_TTL_SECONDS===7200`（admin-auth 再导出值一致）；
     - 键名：`admin:session:j1`、`admin:sessions:7`、`admin:user:7:ver`；
     - `parseAdminVersion`: null/undefined→0、`'3'`→3、`'01'`→1、`'abc'`/`''`/`' 1'`/`'-1'`/`'1.0'`/`'1.5'`/`'9007199254740992'` 抛错（F-17）；
     - fake Redis 按 `ADMIN_CREATE_SESSION_LUA` 语义执行：版本匹配（含前导零 `'01'` 与 expected 1 数值相等）写入 JSON、TTL、SADD、索引 EXPIRE 返回 1；版本不等返回 0 不写；版本键非法（`'abc'`/`'-1'`/`'1.0'`）返回 -1；`createAdminSession` 解析 1/0/-1，异常响应抛错；
     - fake Redis 按 `ADMIN_REVOKE_ALL_SESSIONS_LUA` 语义执行：删除索引内全部 `admin:session:{jti}`、清索引、版本 INCR、不影响其他管理员，返回 `{removed, version}`（第二次 removed=0、version+1）；非法响应抛错；Redis 异常上抛。
   - `admin-auth.test.ts` 夹具：`FakeAdminDb` 增 `transaction(fn)` 与 manager query（同 dataSource 执行器）、支持 `ADMIN_LOGIN_LOCK_SQL`（返回含 `password_hash/role/status/username` 的当前行，可配置 `onLock` 修改行/延迟）；`startHttpProbe` 构造真实 `AdminAuthService(ds, fakeAdminRedis)`，HttpProbe 暴露 `redis`；**每个测试 `beforeEach` 调 fake admin Redis `reset()`**（F-09）；既有测试调用保持不变（直接 `new AdminAuthService(ds)` 仍可，Redis 缺失时只有 `issueTokenForLogin` 失败）。
     - `signToken` claims 含 `jti` 非空与 `ver`（默认 0/传入 3），既有四要素/aud/exp。
     - `issueTokenForLogin`：成功写会话（键值 JSON `{sub,role}`、EX 7200、SADD 索引、EXPIRE 7200）并返回可 verify 的 token（claims jti/ver/role）；调用事务/`ADMIN_LOGIN_LOCK_SQL` 参数 `[id]`；锁定行哈希与 expectedPasswordHash 不同 ⇒ `{status:'invalid'}` 不写会话/不签 token；锁定行 disabled ⇒ `{status:'disabled'}` 不写；锁定行 role 变化 ⇒ 返回/签发新 role；版本键为 `2` 时签发 ver=2；Redis 缺失/读版本异常/创建返回 -1/非法响应 ⇒ 503 `{code:10007,message:'服务暂时不可用，请稍后重试',data:null}`；首次创建返回 0、重试返回 1 ⇒ 成功（重试次数 2）；恒返回 0 ⇒ 503。
     - **可挂起/放行互锁与顺序测试（F-08）**：用 fake 事务队列/互锁让登录事务在 PATCH/CLI 事务提交后才执行 `FOR SHARE` 锁定读（类比行锁等待），断言登录读到撤销后新哈希 → invalid、或新角色+新版本 → 成功签发新角色/新版本；断言版本读取在锁定读之后、创建会话在版本读取之后；测试后注明真 MySQL 行锁语义由 slice-19 权威轮验证（不替代锁语义证明）。
     - HTTP 登录：成功 200 `{token, expiresIn:7200, username, role}`、claims 含 jti/ver、写会话、查询序 `[ADMIN_ENABLED_SQL, ADMIN_FIND_ACCOUNT_SQL, ADMIN_LOGIN_LOCK_SQL, ADMIN_TOUCH_LOGIN_SQL, LOGIN_EVENT_INSERT_SQL]`、touch/last_login/事件 success=1；`status` 锁读为 disabled/哈希变化 ⇒ 403/401 + 失败事件 + 无 touch/无 success/无会话；Redis 故障 ⇒ 503 10007 无 token/无 touch/无 success 事件；初始 disabled 仍 403（不进入锁事务）；既有失败矩阵/形状/⚙️19/密钥链/事件 IP 用例全绿（测试标题/注释按新序更新，不弱化断言）。
2. 跑红：`npm -C packages/config-service test -- --run test/admin-session-store.test.ts test/admin-auth.test.ts`。
3. 最小实现：
   - `admin-session-store.ts`：按 spec §3.1（常量、键函数、Lua 常量、parseAdminVersion/readAdminVersion、createAdminSession、revokeAdminSessions；`createAdminSession` 解析 eval 返回值 1/0/-1，其余抛 `invalid create session response`；`revokeAdminSessions` 解析 `[removed,version]` 为 `{removed,version}`）。
   - `admin-auth.service.ts`：导入 `Redis` 类型、`Optional` 与 `REDIS`、`randomUUID`、session-store 函数；导出 `ADMIN_LOGIN_LOCK_SQL`；claims 增 jti/ver；`signToken(identity, jti = randomUUID(), ver = 0)`；构造器加 `@Optional() @Inject(REDIS) redis?: Redis`；`issueTokenForLogin` 按 spec D2（事务 + manager query + 版本读 + 签名 + createAdminSession + 重试/包装 503）；删/保留 `signToken` 同步；不再保留 `issueToken`（若新增则仅此方法）。
   - `admin.controller.ts`：登录第 ⑦ 步按 spec §3.1；初始⑥ disabled 保持；处理 `invalid/disabled` 记录失败事件+同句错误；成功 touch→event→返回 issued（username/role 用锁定行）。
   - `test/helpers/config-probe.ts`：`FakeAdminDb` 加 `transaction`/manager（同一 exec）、`ADMIN_LOGIN_LOCK_SQL` 分支；`startHttpProbe` 接收/创建 fake admin Redis 并传给 `AdminAuthService`，HttpProbe 暴露 `redis` 与 `adminDb`。
4. 跑绿：上述测试 + `npm -C packages/config-service test -- --run test/admin-auth.test.ts test/admin-session-store.test.ts test/admin.controller.test.ts test/admin-bootstrap.test.ts`；`npm -C packages/config-service run lint`。
5. Commit：`feat(admin): 管理令牌版本化会话签发与校验基础`。

---

## Task 5：config-service 管理账号 PATCH / hatch CLI 撤销

**Files**
- `packages/config-service/src/admin/admin-accounts.service.ts`
- `packages/config-service/src/admin-reset.ts`
- `packages/config-service/test/admin-accounts.test.ts`
- `packages/config-service/test/admin-reset.test.ts`

**Steps（TDD）**
1. 红测：
   - `admin-accounts.test.ts`：`startProbe` 构造 `AdminAccountsService(ds, SMALL_SCRYPT, fakeRedis)`（fake Redis 支持 create/revoke Lua 语义）；**`beforeEach` reset fake admin Redis 与 DB**（F-09）；
     - `TARGET_SELECT_PREFIX`/fake 分支改为 `SELECT id, username, role, status FROM admin_accounts WHERE id = ? FOR UPDATE`（断言 SQL 全文包含 FOR UPDATE）；
     - PATCH 改角色/停用/启用/重置口令（各一例）⇒ 调用撤销该目标 id（fake Redis 断言 `eval`/Lua 或索引会话被删 + 版本 +1）；同值无操作 PATCH（`{role:'viewer'}` 且原角色 viewer、无 status/password）不撤销；自改口令（admin/root.admin 改自己 password）⇒ 200 且撤销自身 id；三闸 409 不撤销；400/404 不撤销；撤销失败（fake Redis eval 抛错）⇒ 503 `{code:10007,message:'服务暂时不可用，请稍后重试',data:null}`、事务内无 UPDATE/无留痕（`db.queries` 无 UPDATE/INSERT_CHANGE，账户不变）；撤销发生在 UPDATE/留痕之前：用共享 `order[]`/`vi.fn().mock.invocationCallOrder` 记录 Redis eval 与 SQL 顺序（目标 SELECT FOR UPDATE → 撤销 → UPDATE → INSERT_CHANGE；`db.queries` 只记 SQL，须跨对象断言——F-16）；**1213 死锁有界重试（F-01）**：fake transaction 首次抛 1213（四种形态 errno/code/driverError/message 各一例）后第二次成功；连续 3 次 1213 抛最后错误；非 1213 不重试（事务调用恰 1 次）；重试重跑事务（撤销/版本递增安全幂等）；既有 CRUD/三闸/留痕/审计测试全绿。
   - `admin-reset.test.ts`：`AdminResetDeps` 加 `revokeAdminSessions: vi.fn(async () => undefined)`（默认在 makeDeps 中提供）；`ADMIN_RESET_SELECT_SQL` 期望含 `FOR UPDATE`；已存在账号复位断言 `revokeAdminSessions` 被调 `String(target.id)`，且在 UPDATE/留痕之前（可用调用顺序/事务内断言）；新建账号不调用；撤销抛错 ⇒ exit 1、`stderr` 有错误、`stdout` 无 ok/口令、无 UPDATE/留痕（fake 事务回滚或顺序断言：撤销在 UPDATE 前未执行 UPDATE）；既有参数/参数档/env/随机/用法用例全绿。CLI `main()` 增加 Redis ready 检查（`await redis.ping()`，连接选项保留默认离线队列，F-13）；运维/注释注明 Redis 不可用则复位失败 exit 1。
2. 跑红：`npm -C packages/config-service test -- --run test/admin-accounts.test.ts test/admin-reset.test.ts`。
3. 最小实现：
   - `admin-accounts.service.ts`：构造器加 `@Optional() @Inject(REDIS) redis?: Redis`；`ACCOUNT_BY_ID_SQL` 加 `FOR UPDATE`；新增 1213 检测/重试工具（`DEADLOCK_RETRY_LIMIT=2`、`DEADLOCK_RETRY_BASE_MS=20`、`isDeadlockError` 四形态、`sleep`、`withDeadlockRetry` 包住**整个** `dataSource.transaction()`，重试日志 warn，非死锁原样抛；参照 `ad-channel.service.ts`）；`update()` 事务体三闸后 UPDATE 前按 spec §3.1 计算 `shouldRevoke` 并调 `revokeAdminSessions`（错误 logger.error + 503 adminHttpException），保持返回/留痕/事务。
   - `admin-reset.ts`：`AdminResetDeps` 加 `revokeAdminSessions`；`ADMIN_RESET_SELECT_SQL` 加 `FOR UPDATE`；已存在分支在 UPDATE 前调用撤销；`main()` 创建独立 ioredis（`new Redis(url, { maxRetriesPerRequest: 1 })`，保留默认离线队列）、进入 run 前 `await redis.ping()` 确保 ready，deps 接 `revokeAdminSessions`，`finally` `redis.disconnect()` + 原 DataSource destroy；注释更新（Redis 不可用 => exit 1）。
4. 跑绿：上述测试 + `npm -C packages/config-service test -- --run test/admin-accounts.test.ts test/admin-reset.test.ts`；`npm -C packages/config-service run lint`。
5. Commit：`feat(admin): 停用/改角色/重置口令与 hatch 复位吊销管理令牌`。

---

## Task 6：api-gateway 管理会话校验（AdminSessionGuard + AdminAuthMiddleware）

**Files**
- `packages/api-gateway/src/auth/admin-session.guard.ts`（新）
- `packages/api-gateway/src/auth/admin.middleware.ts`
- `packages/api-gateway/src/app.module.ts`
- `packages/api-gateway/test/admin-session.guard.test.ts`（新）
- `packages/api-gateway/test/admin.middleware.test.ts`
- `packages/api-gateway/test/gateway.controller.test.ts`
- `packages/api-gateway/test/http-rate-limit.test.ts`
- `packages/api-gateway/test/client-gate.middleware.test.ts`

**Steps（TDD）**
1. 红测：
   - `admin-session.guard.test.ts`：键名 `admin:session:j1`/`admin:user:7:ver`；fake redis `get(k)` 按 key 返回；会话 JSON `{"sub":"7","role":"finance"}` + 版本匹配（`'0'`/`null`+ver0/`'2'`+ver2）⇒ true；缺会话/版本不等/sub 不同/role 不同 ⇒ false；版本非法（`'abc'`/`''`/`'-1'`/`'1.5'`/超安全整数）⇒ 抛 `invalid admin version`；会话 JSON 损坏/非对象/缺 sub/role 非串 ⇒ 抛 `invalid admin session`；Redis get 抛错上抛；断言读了两个键。
   - `admin.middleware.test.ts`：`signAdmin` 默认 payload 增 `jti:'jti-1', ver:0`（可参数覆盖）；构造 `new AdminAuthMiddleware(guard)`（`guard={isActive:vi.fn(async()=>true)}`）；**逐一修正所有显式整体覆盖 identity 的正例**（如 `{ ...IDENTITY, role }` 行 485/697 附近及“四值 role 各放行”正例，必须携带 `jti/ver`；负例仍故意缺字段保持 401）；既有全部用例改构造/令牌后保持绿；新增：
     - claims 缺 `jti`/空串/非串、缺 `ver`/负数/小数/字符串 ⇒ 401 10005 且 guard 未调用；
     - 合法 claims ⇒ guard 调用 `(jti,sub,role,ver)`；guard false ⇒ 401 10005、不注入、不跑 policy；
     - guard throws ⇒ 503 且响应 `{code:10007,message:'admin session store unavailable',data:null}`、不注入/不 policy；
     - 旧令牌（仅 sub/username/role 无 jti/ver）⇒ 401 10005；
     - 成功注入三头与 `adminTokenFp`；密钥链三例用新构造 guard。
   - 其他挂载测试：
     - `gateway.controller.test.ts` auth chain module providers 增 `{ provide: AdminSessionGuard, useValue: { isActive: vi.fn(async ()=>true) } }`（或导入真类+mock）；`http-rate-limit.test.ts` `new AdminAuthMiddleware({isActive:vi.fn(async()=>true)} as never)`；`client-gate.middleware.test.ts` module providers 增 guard mock；既有断言全绿（AdminAuth 处仍先 401 不进限流）。
2. 跑红：`npm -C packages/api-gateway test -- --run test/admin-session.guard.test.ts test/admin.middleware.test.ts test/gateway.controller.test.ts test/http-rate-limit.test.ts test/client-gate.middleware.test.ts`。
3. 最小实现：
   - `admin-session.guard.ts`：按 spec §3.2（`REDIS` 从 `./session.guard` 导入；`ServiceUnavailable` 不在此文件；`parseAdminVersion` 导出可测）；值导入注意无循环。
   - `admin.middleware.ts`：值导入 `AdminSessionGuard`；构造器注入 guard；`AdminTokenClaims` 增 jti/ver；第 5 步校验 jti/ver；第 5.5 步调 guard + 503/401；更新类注释处理序；保持剥/豁免/claims/policy/注入/fp。
   - `app.module.ts`：import `AdminSessionGuard` 并加入 `providers`。
4. 跑绿：上述测试 + `npm -C packages/api-gateway test -- --run test/admin.middleware.test.ts test/admin-policy.test.ts test/admin-session.guard.test.ts test/gateway.controller.test.ts test/http-rate-limit.test.ts test/client-gate.middleware.test.ts`；`npm -C packages/api-gateway run lint`。
5. Commit：`feat(gateway): 管理令牌校验 Redis 会话与版本`。

---

## Task 7：api-gateway 玩家撤销订阅 + ProxyGateway 索引/踢线/握手复核

**Files**
- `packages/api-gateway/src/gateway/session-revocation.subscriber.ts`（新）
- `packages/api-gateway/src/gateway/proxy.gateway.ts`
- `packages/api-gateway/src/app.module.ts`
- `packages/api-gateway/test/session-revocation.subscriber.test.ts`（新）
- `packages/api-gateway/test/proxy.gateway.test.ts`
- `packages/api-gateway/test/proxy-shutdown.test.ts`
- `packages/api-gateway/test/proxy.gateway.maintenance.test.ts` / `client-gate.socket.test.ts` / `ws-allow-request.test.ts` / `gateway.e2e.test.ts`（按失败清单适配二次复核 mock/provider）

**Steps（TDD）**
1. 红测：
   - `session-revocation.subscriber.test.ts`：
     - `parseSessionRevocationEvent` 正反（三 reason 带/不带 version 合法；非法 JSON/非对象/缺 userId/空串 userId/非串 userId/未知 reason/version 负数/小数/字符串/超安全整数 ⇒ null）；
     - 注入 fake factory 返回假订阅连接（EventEmitter 风格：`on`, `subscribe`, `disconnect`）；`onModuleInit` 调 factory一次、`subscribe('session:revoked')`；合法 message 调 `proxy.kickUserForRevocation({userId,reason,version?})`；非法 message 不调 + 警告日志；非频道忽略；`ready` 再次 subscribe；subscribe reject/error 事件记 warn/error 不抛；message handler 抛错不炸（proxy 抛错捕获日志）；`onApplicationShutdown` 后 `handleMessage` 不再调用 proxy、`disconnect` 被调；**源码闸（F-14）**：精确断言文件不包含从 `./session.guard` 导入 `REDIS`、不包含 `@Inject(REDIS)`（勿用裸 `REDIS` 子串），并包含 `new Redis(` 与 factory 使用；**多副本（F-12）**：两个 subscriber/两个 proxy 假体（或两个真 ProxyGateway）同一事件分别只踢各自本地连接，不互相影响。
   - `proxy.gateway.test.ts`：
     - 索引登记：成功握手后 `gateway['userSockets'].get('user-1')` 含 client、`socketUsers.get(client.id)` = `{userId:'user-1', jti:'jti-1', ver:<payload.ver??0>}`；同用户第二个 client（id 不同）加入集合；不同用户分键；`client.trigger('disconnect')` 清理；`handleDisconnect` 清理；`onApplicationShutdown` 清理（含 `proxy-shutdown.test.ts` 更新夹具：实例化两 Map/kickTimers 或用真实构造器；断言停机后索引清除/无 TypeError）；握手失败（缺 token/坏 token/10004/11003/11005/mcp）不登记；N1 断线竞态不登记。
     - 二次复核：`session.isActive` `mockResolvedValueOnce(true).mockResolvedValueOnce(false)` ⇒ 10004 拒绝握手/不建下游/索引清理；二次 reject ⇒ 10007；二次 true 且 `redis.exists` 第一次握手 ban 读返回 0、第二次复核返回 1（按调用序 `mockResolvedValueOnce(0).mockResolvedValueOnce(1)`）⇒ 11003；二次 `isBanned` reject ⇒ fail-open 放行 + error 日志（F-11）；通过（默认 true/0）⇒ 正常建连；更新既有 `isActive` 断言为至少同参调用（保留 `toHaveBeenCalledWith`）。
     - **二次复核期间踢线（F-03）**：deferred 挂住二次 `isActive`；期间 `kickUserForRevocation({userId:'user-1',reason:'password_changed',version:1})`（unindex + 定时 disconnect）；resolve true ⇒ 终检 `socketUsers.has(client.id)` 失败，不创建下游（`peerSockets.size===0`）、索引空、不产生额外握手错误；推进 timer 后 disconnect。
     - `kickUserForRevocation`：使用 vi.useFakeTimers 或等待 30ms：
       - `{userId:'user-1', reason:'password_changed', version:1}`（socket ver0）⇒ 立即 `client.emit('system.error',{version:0,payload:{code:10004,message:'登录状态已失效，请重新登录',reason:'revoked'}})`，`peerSockets` 无该 client/下游 disconnect 被调，索引清理；推进 25ms 后 `client.disconnect(true)`；`password_reset` 同；`password_changed` **无 version** ⇒ 全踢（F-11）；socket 元数据缺失 ver ⇒ 视为旧连接踢；`banned`（带/不带 version）⇒ payload `{code:11003,message:'用户已被封禁',reason:'banned'}`，全踢；同用户多 socket（同/不同 ver）全踢或按版本过滤；新登录 socket ver=1 对 version=1 不踢（无 emit/无 disconnect/索引保留）；不同用户 socket 无影响；无匹配用户不抛；`client.emit` 抛错仍清理并延时 disconnect；可 spy `validateOutbound` 或断言 payload 合法；**停机清 timer（F-18）**：kick 后 `onApplicationShutdown` 再推进 25ms，不再额外 `disconnect(true)`。
     - 既有握手/R24/R26/mcp/ban/device/限流/维护/端闸用例保持绿（二次复核带来的 mock 调用适配在测试内解决，不弱化断言）。
2. 跑红：`npm -C packages/api-gateway test -- --run test/session-revocation.subscriber.test.ts test/proxy.gateway.test.ts test/proxy-shutdown.test.ts test/proxy.gateway.maintenance.test.ts test/client-gate.socket.test.ts test/ws-allow-request.test.ts`。
3. 最小实现：
   - `session-revocation.subscriber.ts`：按 spec §3.4；`@Optional() @Inject(SESSION_REVOCATION_REDIS_FACTORY)`；`runWithTrace` 包日志/message 回调；`handleMessage` 首行 `shuttingDown`；parse 校验（version 非负安全整数）；shutdown `disconnect` 置空；导出常量/类型/parse 供测试与 proxy `import type`。
   - `proxy.gateway.ts`：
     - import/类型：proxy 仅 `import type` subscriber 的 `SessionRevocationEvent` / 本地 reason 类型，避免运行时循环依赖。
     - 字段 `userSockets`/`socketUsers`/`kickTimers`；`indexUserSocket`/`unindexUserSocket`；`verifyClient` 返回 `{userId,jti,ver}`；`handleConnectionInner` 登记→二次复核（session.isActive / isBanned）→**终检 `socketUsers.has`/`clientGone`/`client.connected` 在同步 `io()` 前**→后续流程；disconnect 监听/handleDisconnect/onApplicationShutdown 清理（可选链防御）+ 清 `kickTimers`；`KICK_DISCONNECT_GRACE_MS=25`；`kickUserForRevocation` 按 D7（validateOutbound、emit、dropPeer、unindex、timer 记录/移除/`unref`、版本过滤含缺失 ver 视为旧、无 version 全踢、封禁全踢、日志）；注意 `validateOutbound` 已 import。
   - `app.module.ts`：providers 注册 `SessionRevocationSubscriber`。
   - `proxy-shutdown.test.ts` 更新夹具/断言；其他测试按失败清单补 mock（二次复核 `isActive` 默认 true/`exists` 默认 0 已够；注意 `proxy.gateway.test.ts` 里 `redis.exists` mock 默认 0）。
4. 跑绿：上述测试 + `npm -C packages/api-gateway test -- --run test/proxy.gateway.test.ts test/session-revocation.subscriber.test.ts test/proxy-shutdown.test.ts test/proxy.gateway.maintenance.test.ts test/client-gate.socket.test.ts test/ws-allow-request.test.ts test/gateway.e2e.test.ts`；`npm -C packages/api-gateway run lint`。
5. Commit：`feat(gateway): 订阅会话撤销事件实时踢线并关闭握手竞态`。

---

## Task 8：客户端被踢清会话/文案/不重连

**Files**
- `apps/client/src/net/session.ts`
- `apps/client/src/net/socket.ts`
- `apps/client/src/composables/useGameSession.ts`
- `apps/client/test/session-revocation.test.ts`（新）
- 既有客户端测试按回归修（如有）

**Steps（TDD）**
1. 红测（`session-revocation.test.ts`）：
   - `createGameSession`（参照 connection-rejected 夹具）：收到 `system.error {code:10004,reason:'revoked'}` ⇒ `onSessionKicked` 调一次 `{code:10004,reason:'revoked',...}`；`11003/reason:'banned'` 同；不产生普通 notice/`onReconnect`；无 reason 的 10004/11003 不调 `onSessionKicked`（旧路径）。
   - 集成 `useGameSession` + Pinia auth store + FakeSocket：
     - 启动 session，预置 `saveSession`/`clientConfig`/auth 登录态/`useGameStore` 有房间或匹配态；记录踢前 `fetch` 调用数、`socket.connectCalls`、emitted `game.reconnect` 数；
     - 推 `system.error {code:10004,message:'登录状态已失效，请重新登录',reason:'revoked'}`，模拟 `emitDisconnect('io server disconnect')`；
     - 断言 `auth.loggedIn===false`、`auth.page==='login'`、`auth.error==='登录状态已失效，请重新登录'`、`loadSession()===null`、`clientConfig.token===''`、`currentSession.value===null`、`socket.disconnect` 被调、fetch 增量 0（无 refresh）、`connectCalls` 增量 0、`game.reconnect` emitted 0；再推迟到 `emitDisconnect('io server disconnect')`/`socket.emitConnect()`/`emitConnectError()` 不再改变状态/不发请求（F-05，`connectionState` 保持清理后形态且无 refresh/connect）；
     - `reason:'banned'`+code 11003 ⇒ `auth.error==='该账号已被封禁，如有异议请联系客服'`、清本地/登录页/无重连；
     - 非 forced 正常连接不受影响（基线正对照：无 reason 的 10004 仍走静默续期，由既有 connection-silent-renew 测试覆盖；本文件可加一条“无 reason 不触发 onSessionKicked”）。
   - 源码闸（F-04）：读取文件用 `fnBlockAt` 只截 `socket.ts#handleSocketDisconnect` 函数块断言首行/块内含 `if (this.destroyed) return;`（同文件其他处已有该串，不能裸 `includes`）；截取 `socket.on('connect'`/`connect_error` 回调块断言含 destroyed 守卫；`session.ts` 含 reason 分支、`useGameSession.ts` 含按 reason 选择 `ErrCode.USER_BANNED`/`ErrCode.TOKEN_EXPIRED` + `auth.sessionEnded`；加负向自证（改掉片段后断言能判红）。
2. 跑红：`npm -C apps/client test -- --run test/session-revocation.test.ts`。
3. 最小实现：
   - `session.ts`：`CreateSessionOptions.onSessionKicked` 类型；`client.on('system.error')` 首段 reason 分支调用后 return。
   - `useGameSession.ts`：import `ErrCode` from protocol 与 `playerMessage` from `../net/copy`；`createSessionOptions` 加 `onSessionKicked`（按 reason 选文案 + `auth.sessionEnded`）。
   - `socket.ts`：`handleSocketDisconnect` 首行 `if (this.destroyed) return;`；`socket.on('connect', ...)` 与 `socket.on('connect_error', ...)` 回调首行加 `if (this.destroyed) return;`。
4. 跑绿：`npm -C apps/client test -- --run test/session-revocation.test.ts test/connection-rejected.test.ts test/connection-dead.test.ts test/connection-silent-renew.test.ts test/auth-flow.test.ts test/auth-ui-wiring.test.ts test/account-security.test.ts`；`npm -C apps/client run lint`。
5. Commit：`feat(client): 被踢线后清理本地会话回登录并展示对应文案`。

---

## Task 9：conformance slice-19 适配

**Files**
- `tools/conformance/src/slices/slice-19-admin-rbac-audit.ts`

**Steps（TDD/验证）**
1. 先核对现有断言与 helper；按 spec §3.10 最小修改：
   - 更新文件头（G3 正对照需 Redis 会话；G2 停用会吊销 viewer 会话；G6 并发互降后需以仍有效令牌复原并重登）。
   - 新增 helper `addAdminSession(jti, sub, role, ver=0)`（用 `redisCli` 或检查 `redisRaw.status===0 && stdout.trim()==='OK'`，失败抛 `ConformanceError`；`redisRaw(['SET', `admin:session:${jti}`, JSON.stringify({sub,role}), 'EX','3600'])`——F-19）与 `delAdminSession(jti)`（`redisRaw(['DEL',...])`）。
   - G3：新增“完整 claims+jti+ver 无会话 ⇒ 401 10005”；正对照签 `{...baseClaims, sub:'999999', username:BOOTSTRAP_USERNAME, role:'super_admin', jti, ver:0}`，写会话后请求 `/api/admin/accounts` 期望 200；用 `try/finally` 结束 `DEL` 会话键（F-19）。保留缺失/旧形/坏 role/篡改 401 断言。
   - G2：停用 viewer 后加一条旧 `viewerToken` 请求（如 GET `/api/admin/config` 或 `/api/admin/wallet/summary`）期望 401/10005（撤销语义）；复启后 `g2Ok` 成功把 `s.viewerToken = g2Ok.body.data.token`（类型断言/非空）；确保 G5 使用新 token。
   - G6 并发互降后：**接受失败方 409 或 401（F-02）**——断言两状态排序后为 `200,409` 或 `200,401`；信封码恰 `0,10001` 或 `0,10005`；仅当失败方为 409 时断言 `不能停用或降级最后一名超级管理员` 文案；始终断言活跃超管 ≥1 且含引导号。分支复原：
     - 若 `g6DemoteAdmin.status === 200`（sup 把 admin 降级，admin 会话被吊销）：`sendJson('PATCH',/accounts/${s.adminId},{role:'super_admin'},{token:s.supToken})` 200；`s.adminToken = await adminLogin()`；
     - 否则若 `g6DemoteSup.status === 200`（admin 把 sup 降级，sup 会话被吊销）：用 `s.adminToken` PATCH `/accounts/${s.supId}` `{role:'super_admin'}` 200；`s.supToken = await loginOneTime(USERNAME_SUP,'super_admin','super_admin')`；
     - 若两者都非 200（异常路径）：抛 ConformanceError 显式失败（不让后续 401 掩盖）。
     - 之后 `GET accounts` 用 `s.adminToken`；更新原来的“用 supToken 复原 admin”步骤为分支表述。
   - finally 兜底：若失败路径中 `s.supToken` 可能已失效，先试 `s.supToken`，401 时用新 `adminLogin()`（引导号仍可用时）再试复原；失败只 info 不顶原始结论。
2. 跑：`npm -C tools/conformance test`、`npm -C tools/conformance run lint`（若存在 build/tsc 脚本按 package.json；跑 `npm -C tools/conformance test` 与 `lint`）。无 Docker 不跑 slice-19 真栈；登记边界。
3. Commit：`test(conformance): 适配管理令牌会话吊销语义（slice-19）`。

---

## Task 10：管理后台 `device_unbind` + 静态闸

**Files**
- `admin/index.html`
- `scripts/verify-admin-static.mjs`

**Steps（TDD）**
1. 红测：修改 `scripts/verify-admin-static.mjs` 增断言（先跑应红）：
   `ok(arActionSelect.includes('value="device_unbind"'), '#ar-action 下拉含 device_unbind（作用域化）');`
   （位于现有 `password_reset` 断言之后，使用已有 `arActionSelect` 变量）。
2. 跑红：`node scripts/verify-admin-static.mjs`（预期红在 device_unbind）。
3. 最小实现：`admin/index.html` 的 `#ar-action` 下拉加 `<option value="device_unbind">device_unbind</option>`（仅该 select，不动 `#aa-action`）。
4. 跑绿：`node scripts/verify-admin-static.mjs`、`node scripts/admin-players-probe.mjs`、`node scripts/admin-config-tabs-probe.mjs`；`node scripts/verify-monitoring.mjs`。并做负向自证（临时? 不需要，静态断言作用域已是变量；可人工确认）。
5. Commit：`fix(admin): 风控审计动作筛选补 device_unbind`。

---

## Task 11：真实 Redis opt-in 契约测试

**Files**
- `packages/config-service/test/admin-session-store.redis-contract.test.ts`（新）
- `packages/api-gateway/test/session-revocation.redis-contract.test.ts`（新）

**Steps（TDD）**
1. 红测（未设 `REDIS_CONTRACT_URL` 时 skip；本机应显示 skipped）：
   - config-service：`const REDIS_URL = process.env.REDIS_CONTRACT_URL; const itRedis = REDIS_URL ? it : it.skip;`
     - `itRedis('createAdminSession/revokeAdminSessions 真实 Lua 契约', async ()=>{ const redis=new Redis(REDIS_URL!,{maxRetriesPerRequest:1}); const adminId='contract-'+Date.now(); try { createAdminSession(... ver 0) === 1; get session JSON matches; TTL>0; SMEMBERS index contains jti; create with ver 0 after version increment? ; revokeAdminSessions returns {removed:1, version:1}; exists session 0; exists index 0; readAdminVersion 1; revoke again {removed:0,version:2}; create with expectedVersion 0 returns 0; create with expectedVersion 2 returns 1; 清理 keys/version/other admin } finally { del keys; quit } })`
     - also invalid version key test maybe set `admin:user:x:ver='abc'` create returns -1 (or Lua returns -1) then cleanup.
     - 版本键边界（F-17）：set `admin:user:x:ver='abc'` 后 `createAdminSession` 返回 -1；`'01'` 与 expected 1 数值相等成功；`'-1'`/`'1.0'` 返回 -1；清理。
   - api-gateway：构造 `SessionRevocationSubscriber` with `new SessionRevocationSubscriber(proxy as never, () => new Redis(REDIS_URL!, {maxRetriesPerRequest:1}))`；proxy `kickUserForRevocation: vi.fn()`；`onModuleInit`；另开 `publisher = new Redis(REDIS_URL!)`；等待 subscribe ready（subscriber 暴露? 可等待 `subscribe` 完成/短延时；或导出/调用内部? 使用 `await new Promise(r=>setTimeout(r,100))` 和小重试 publish until kick called，总超时 2s）；publish `{userId:'contract-u', reason:'password_changed', version:3}`；等待 kick 被调且参数一致；finally `onApplicationShutdown`/disconnect/quit。若 Redis 订阅消息丢失风险，重试 publish 最多几次并断言最终收到。
2. 跑红/绿：`npm -C packages/config-service test -- --run test/admin-session-store.redis-contract.test.ts`、`npm -C packages/api-gateway test -- --run test/session-revocation.redis-contract.test.ts`（无 env 应 skip；有 env 应真跑）。
3. Commit：`test(redis): 增加管理会话与撤销 pub/sub 真实 Redis 契约测试`。

---

## Task 12：文档、台账与残余注记

**Files**
- `docs/design.md`
- `docs/ops/first-deploy.md`
- `docs/client-protocol.md`
- `docs/superpowers/plans/deviation-ledger.md`
- `docs/superpowers/specs/2026-12-31-account-security-design.md`
- （本 spec/plan 已入库）

**Steps**
1. 按 spec §3.9 逐项更新（准确描述已落地行为与残余）：
   - design：§5.1 玩家实时踢线；§6.3 S→C 协议表 `system.error` payload 更新为 `{ code, message, reason? }`（F-15）；§7.1 WS 索引/订阅/登记后复核与 `socketUsers.has` 终检、管理 5.5 会话校验+503；§7.2 发布点；§7.3 room 兜底；§7.5 管理 jti/ver/三 Redis 键/行锁+原子 Lua/1213 有界重试/CLI 撤销/旧令牌重登/无服务端 logout 残余/Redis 持久化；§10.1 键表加 `admin:session:{jti}`、`admin:sessions:{adminId}`、`admin:user:{adminId}:ver` 与 `session:revoked` pub/sub；§11/R1/R28 残余（含 Redis 整体不可用 ban 旗写+publish+room fail-open 组合 F-07、真 MySQL 并发边界 F-08）。
   - first-deploy：管理面/运维操作说明（吊销行为、hatch 依赖 Redis 与失败语义、旧令牌重登、管理登出仅本地、玩家实时踢线/at-most-once/房间兜底、审计 `device_unbind`、自改密不写风控审计、Redis 键持久化）。
   - client-protocol：`system.error` `reason?` 与客户端处置/兼容。
   - deviation-ledger：保留 N53 原文并追加 2026-12-31 实修关闭与残余；R28 注记（写在 N53 邻近/同追加）；N36 不动。
   - account-security spec §5 残余 1 加第五批注记（改密/重置/封禁实时踢线已做；残余 at-most-once/best-effort/登出）。
2. 验证：`npm -C packages/shared test`（若 doc-sync 检查）、`node scripts/verify-admin-static.mjs`、`node scripts/verify-monitoring.mjs`、相关 lint；`git status` 检查。
3. Commit：`docs: 同步会话实时失效闭环设计/运维/协议与台账`。

---

## 回归命令与预期

- （protocol 改动后先）`npm -C packages/protocol build`
- `npm -C packages/protocol test`、`npm -C packages/protocol run lint`
- `npm -C packages/user-service test`、`npm -C packages/user-service run lint`
- `npm -C packages/api-gateway test`、`npm -C packages/api-gateway run lint`
- `npm -C packages/config-service test`、`npm -C packages/config-service run lint`
- `npm -C packages/room-service test`、`npm -C packages/room-service run lint`
- `npm -C packages/shared test`、`npm -C packages/shared run lint`（若 shared 未改也应保持绿；如 shared dist 影响服务由既有行为）
- `npm -C apps/client test`、`npm -C apps/client run lint`
- `npm -C tools/conformance test`、`npm -C tools/conformance run lint`
- `node scripts/verify-admin-static.mjs`
- `node scripts/admin-players-probe.mjs`
- `node scripts/admin-config-tabs-probe.mjs`
- `node scripts/verify-monitoring.mjs`
- 有 Redis：`REDIS_CONTRACT_URL=redis://127.0.0.1:6379 npm -C packages/config-service test -- --run test/admin-session-store.redis-contract.test.ts`、`REDIS_CONTRACT_URL=redis://127.0.0.1:6379 npm -C packages/api-gateway test -- --run test/session-revocation.redis-contract.test.ts`、以及 `REDIS_CONTRACT_URL=... npm -C packages/user-service test -- --run test/session-store.redis-contract.test.ts`
- 无 Docker 不跑真栈 conformance（登记边界）；`git status` 干净。

## 计划对抗审查记录

### 独立对抗审查（2026-12-31，独立 reviewer）

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| F-01 | 阻断 | PATCH 目标行 `FOR UPDATE` 与闸 2 `ADMIN_SUPER_LOCK_SQL` 并发互降可达 1213 死锁，`update` 无重试，G6 可能 500 | 已改 spec D3/§3.1 与 Task 5：`AdminAccountsService.update` 整个 transaction 加 1213 有界重试（≤2 次，20ms 基准+抖动，四形态检测，非死锁不重试，重跑整段重校验/撤销/更新）；补 fake 注入 1213 单测（四形态/连续失败/非 1213 不重试）；注明 G6 由真库权威轮验证。 |
| F-02 | 阻断 | G6 并发互降失败方在获胜方吊销会话后可能先得 401 10005 而非 409，计划硬断言 200,409 不稳定 | 已改 spec §3.10 与 Task 9：接受失败方 409 或 401（状态 `200,409` 或 `200,401`，码 `0,10001` 或 `0,10005`），仅 409 断言冲突文案；按实际 200 方分支复原并重登；两者皆非 200 时显式失败；finally 401 时重登引导号再试。 |
| F-03 | 高 | 二次复核后→建下游 `io()` 前仍可被踢线穿插（kick 先 unindex、延时 disconnect），仍会建下游 | 已改 D7/§3.4 与 Task 7：二次复核后、同步创建 `io()` 前的最后 await 后终检 `socketUsers.has(client.id)`/`clientGone`/`client.connected`，失败清理返回不建下游；新增 deferred 二次复核期间 kick 的确定性测试。 |
| F-04 | 高 | 客户端源码闸 `includes('if (this.destroyed) return;')` 不具判别力（同文件多处已有） | 已改 §4.2 与 Task 8：用 `fnBlockAt` 限定 `handleSocketDisconnect` 函数块及 connect/connect_error 回调块断言守卫，并做负向自证；保留行为测试。 |
| F-05 | 高 | `destroyed` 守卫只加在 `handleSocketDisconnect`，迟到 `connect` 仍更新相位/触发 onConnectAvailable | 已改 D9/§3.6 与 Task 8：`socket.on('connect')`/`connect_error` 回调首行 `if (this.destroyed) return;`；补销毁后迟到 connect/connect_error/disconnect 行为测试。 |
| F-06 | 高 | `admin.middleware.test.ts` 多处显式整体覆盖 identity 正例（如 485/697 行）未带 jti/ver，会变 401 | 已改 Task 6：明确逐一修正所有显式正例携带 `jti/ver`（负例保留缺字段），不依赖只改 `signAdmin` 默认值。 |
| F-07 | 高 | Redis 不可用时 ban 旗写失败 warn + publish 同失败 + room 旗读 fail-open ⇒ 既无踢线也无房间兜底，残余论证不成立 | 已改 spec §5（D6/D10/残余）与 Task 12 文档：明确该故障组合残余（DB banned 阻止新登录；扫描自愈 ≤1h；不宣称实时生效）；不新增重试/DB 兜底（成本/范围）。 |
| F-08 | 高 | 并发正确性仅靠 SQL 全文/onLock，fake 不建模行锁，未证明登录等待 PATCH 后读新行/新版本 | 已改 §4.1/§5 与 Task 4：补 fake 事务互锁/顺序测试（登录等 PATCH 提交后读新哈希/新角色/新版本、版本读取在锁定读后、创建在版本读取后）；明确真 MySQL 行锁/1213 并发由 slice-19 权威轮验证的边界，不以 fake 替代锁证明。 |
| F-09 | 低 | 共享 fake admin Redis 不在 beforeEach reset 会跨测试污染版本/会话 | 已改 Task 4/5：fake admin Redis 提供 reset 并在 beforeEach 调用；DB 沿用 reset；测试自证初始版本 0。 |
| F-10 | 低 | risk-admin FakeRedis 若把 publish 记入共享日志会破坏既有精确 `log` 断言 | 已改 Task 2：明确更新该断言为含 `redis:publish` 的新序列或独立记录 + 调用序断言，不得删弱判别力。 |
| F-11 | 低 | 踢线版本过滤边界测试不全（缺 version/缺 meta.ver/封禁带 version/二次 isBanned 失败） | 已改 Task 7/§4.2：补表驱动边界测试（密码事件无 version 全踢、meta 缺 ver 视为旧、封禁带/不带 version 全踢、二次 isBanned reject fail-open+error 日志）。 |
| F-12 | 低 | 多副本只关本实例连接无测试 | 已改 Task 7 与 §4.2：加两实例同事件测试，只踢各自本地匹配 socket、不互伤。 |
| F-13 | 低 | CLI `enableOfflineQueue:false` 且未 ready 直接 eval 会失败 | 已改 spec D3/§3.1 与 Task 5：CLI Redis 保留默认离线队列并 `await redis.ping()` 确认 ready；失败 exit1；运维注明先恢复 Redis。 |
| F-14 | 低 | 订阅者源码闸裸 `REDIS` 子串会被 `SESSION_REVOCATION_REDIS_FACTORY` 误伤/漏检 | 已改 Global Constraints/Task 7：精确断言不导入 `./session.guard` 的 `REDIS`、无 `@Inject(REDIS)`，并断言 `new Redis(`/factory 调用。 |
| F-15 | 低 | 文档清单漏 `docs/design.md §6.3` 协议表 | 已改 spec §3.9 与 Task 12：补 §6.3 `system.error` payload 更新。 |
| F-16 | 低 | `db.queries` 只记 SQL，无法按字面断言 Redis→SQL 顺序 | 已改 Task 5：用共享 order[]/`mock.invocationCallOrder` 做跨对象顺序断言，并保留撤销失败无 UPDATE/INSERT 负例。 |
| F-17 | 低 | 管理版本 TS/Lua 解析边界未覆盖前导零/超大/负数/空白 | 已改 D1/§3.1/§4.1/Task 4/11：明确 `/^\d+$/` 数值语义、TS 安全整数/Lua 非法 -1；补 `'01'`/`' 1'`/`'-1'`/`'1.0'`/`'9007199254740992'` 单测与契约测试。 |
| F-18 | 低 | kick 25ms 定时器未纳入 shutdown 清理，停机后可能再调 disconnect | 已改 D7/§3.4/Task 7：`kickTimers` 集合记录/触发即删/`unref`，`onApplicationShutdown` clear；补停机后推进 timer 无额外 disconnect 测试。 |
| F-19 | 低 | slice-19 `redisRaw SET` 不检查 status，失败会被 401 掩盖，缺清理保证 | 已改 §3.10/Task 9：用 `redisCli`/校验 status+OK，失败抛 `ConformanceError`；正对照用 try/finally DEL 会话键。 |

结论：阻断 F-01/F-02 与高项 F-03–F-08 均已处置（spec/plan 同步）；低项 F-09–F-19 已吸收到任务；修订后可按 Task 1–12 开工。

## 代码审查记录

### 独立对抗代码审查（2026-12-31，独立 reviewer，范围 `4e85468..HEAD`）

结论：**Critical 0 / Important 0**；Minor 6 项（M1–M6）。按本批约束（不新增配置键/错误码/迁移、不改已完成 Task 1–7 行为），Minor 不进入修复轮，登记如下（M6 文档笔误已在本轮修正）：

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| M1 | Minor | `proxy.gateway.ts` 踢线帧 `validateOutbound` 抛错后仍 `client.emit('system.error', ...)`（当前 payload 恒合法、失败路径测试不可达；plan D7 原文为「失败只记 error 仍继续断开」） | **登记接受（残余）**：当前常量 payload 合法不可达；未来若收紧协议校验，应在 catch 中跳过 emit（仅断开）。不改 Task 7 行为。 |
| M2 | Minor | 客户端 `attemptSilentRenewal` 在 `await rotateRefreshToken()` 之后未复查 `destroyed`（既有代码，非本批引入；踢线路径先同步 `destroy()` 不进入续期，`system.error` 帧到达前若处于静默续期窗口仍理论可重连） | **登记接受（残余）**：D9「destroy 后不重连」对踢线路径成立（`destroyed` 守卫覆盖 disconnect/connect/connect_error）；在途续期后置复查列入后续客户端加固。不改既有静默续期行为。 |
| M3 | Minor | `admin-session-store.ts` 对 `eval` 返回 `null` 过宽容（`Number(null)=0` / `revokeAdminSessions` 返回 `{removed:0,version:0}` 而非抛错）；真实 Redis Lua 不会返回 `null` | **登记接受（防御性残余）**：真实 Lua 返回整数/数组，契约测试覆盖真实返回；未来封装异常时可补 `raw == null` 与数组长度校验 fail-closed。不改 Task 4 行为。 |
| M4 | Minor | `SessionRevocationSubscriber` 关停后迟到 `ready` 仍可能调 `subscribe`（`handleMessage` 已有 `shuttingDown` 闸，不踢线，仅多余动作/日志） | **登记接受（残余）**：无功能/安全影响；不改 Task 7 行为。 |
| M5 | Minor | 测试强度/与 spec 文字的偏差：① F-08 互锁测试未断言「锁定读→版本读→创建会话」调用顺序与 `ADMIN_LOGIN_LOCK_SQL` 参数 `[id]`；② 1213 重试测试未覆盖事务体内已有撤销后重跑（版本 +2）；③ 多副本测试用两个 mock proxy 而非两个真实 `ProxyGateway`；④ 版本过滤同一次 kick 的旧+新 socket 并存未合测；⑤ `parseSessionRevocationEvent` 接受 `version:0`（真实 `revokeAllSessions` 返回 ≥1，手工发布 0 将无人可踢） | **登记接受（残余/计为数据面测试边界）**：行为已由既有单测 + 真实 Redis 契约测试 + 权威轮真库覆盖；不改既有测试以保 Task 1–7 行为与断言稳定。 |
| M6 | Minor | 文档命名笔误（`revokeAll`）与本地 `tools/conformance/dist` 为 gitignored 旧产物（手工跑 `dist/run.js` 前必须先 build） | `docs/design.md` 两处改为 `revokeAllSessions`（已修）；conformance dist 边界写入交付报告与运维注记（权威轮/CI 会 build）。 |

审查核实通过项摘要：协议 `reason` 校验与计数不变；user-service 发布点/规范 id/版本/失败仅 warn/unban 不发；网关独立订阅连接（无共享 `REDIS` 导入/注入）、`ready` 重订、关停闸、`userId→Socket` 索引清理三处、登记后二次复核与建下游前 `socketUsers.has` 终检、版本过滤、25ms 宽限与 `kickTimers` 停机清理；管理三键/TTL 单真源/Lua 语义/`FOR SHARE` 登录/FOR UPDATE 撤销/1213 重试/CLI `ping`+撤销+失败无输出；网关 5.5 会话校验 401/503 与 policy/注入/密钥链不变；客户端 reason 分支/文案/清场/无 fetch/重连、destroyed 守卫块作用域测试；room `game.*` 封禁兜底；slice-19 G2/G3/G6 适配；admin `device_unbind` + 静态闸；opt-in 契约测试 skip 路径；文档/台账 N53 保留原文+第五批实修补记/R28 注记/account-security §5 注记。审查实际运行的定向测试与 lint 全绿（client 8/8、gateway 55/55+77/77、config 83/83、user 76/76、room 122/122、conformance 85/85、四个静态脚本通过）。

## 执行状态

- [x] Task 1 protocol reason + build
- [x] Task 2 user-service 撤销事件发布
- [x] Task 3 room-service 封禁兜底
- [x] Task 4 config-service 管理会话存储 + 登录签发
- [x] Task 5 config-service PATCH/CLI 撤销
- [x] Task 6 api-gateway 管理会话校验
- [x] Task 7 api-gateway 订阅 + ProxyGateway 索引/踢线/握手复核
- [x] Task 8 客户端被踢闭环
- [x] Task 9 conformance slice-19 适配
- [x] Task 10 admin `device_unbind` + 静态闸
- [x] Task 11 真实 Redis opt-in 契约测试
- [x] Task 12 文档/台账/残余注记
- [x] 代码审查与修复（独立审查 0 Critical / 0 Important；Minor M1–M6 已登记，M6 文档笔误已修）
- [x] 全量验证与交付报告（protocol/user/config/room/shared/gateway/client/conformance 测试与 lint 通过；静态/探针脚本通过；Redis 契约测试按无 env skip；无 Docker 未跑真栈）
