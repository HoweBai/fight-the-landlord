# 服务端登出与会话注销闭环设计（2026-12-31）：管理端 logout / 玩家登出按 jti 精准踢线

> 批次：第七批（非增长）。基线 `dev` = `0d723d8`（第六批 ConfigCache 一致性加固已完成；工作区干净；领先 `origin/dev`，未推送/未部署）。
> 流程：`docs/dev-process.md`（需求 → spec → 设计对抗审查 → 修订 → plan → 计划对抗审查 → TDD → 代码审查 → 全量验证 → 交付报告）。
> 本批**不做**：增长类功能、新配置键、新错误码、DB 迁移、新 Redis 键、新 conformance 切片/种子；不改配置中心广播/快照协议；不引入跨服务 import；不弱化既有测试断言；不改改密/重置/封禁既有撤销事件与踢线帧语义。

## 0. 背景与现状核对（以仓库实际代码为准）

1. **管理端服务端 logout 残余（偏差台账 N53 残余；第五批 spec D5/§1.2/§5；`docs/design.md` §7.5）**
   - `admin/app.js` 的 `#logout-btn` 点击仅调用 `backToLogin()`（清 `sessionStorage` 三键、`showLoginView()`），随后 `showMsg('已退出')`；**没有服务端端点**。
   - 管理令牌已具备 `{ sub, username, role, jti, ver }`；config-service `admin-session-store.ts` 已有 `admin:session:{jti}`、`admin:sessions:{adminId}`、`admin:user:{adminId}:ver`，提供原子签发（`ADMIN_CREATE_SESSION_LUA`）与全量撤销（`ADMIN_REVOKE_ALL_SESSIONS_LUA`），**没有单会话撤销函数**。
   - 网关 `AdminAuthMiddleware` 处理序 0–7 + 5.5：先剥四枚伪造头（`x-admin`/`x-admin-actor`/`x-admin-roles`/`x-client-ip`）→ 验签 → claims（含 `jti`/`ver`）→ `AdminSessionGuard.isActive` 校验会话与版本 → `authorizeAdmin` policy → 注入三枚头 + `adminTokenFp`。`admin-policy.ts` 为显式 P 表、`p` 为归一（剥尾斜杠）后小写折叠路径、P9 兜底未登记非 GET；**没有 logout 规则**。
   - 网关 `GatewayController.headersOf()` 已有路径限定先例：`X-Token-Jti`（仅 `/api/auth/logout`）、`X-Client-Ip`（仅 `/api/admin/login`）、`Authorization`（仅 `/api/auth/reauth`）、`X-Reauth-Ticket`（仅 `POST /api/pay/withdrawals`）；`proxy.gateway.ts#forward()` 逐字段写下游头。
   - 管理令牌在 2h TTL 或停用/改角色/重置口令/CLI 撤销前仍有效；管理员登出后若令牌被复制/泄露，原 TTL 内仍可继续调用。第五批 D5 裁决「不做」并登记为残余，本批关闭。

2. **玩家登出按 jti 精准踢线残余（R28 残余；第五批 spec §0 表/§1.2/D5/§5/D13〔注：其 D10 是 room-service 兜底，不是登出〕；account-security spec §5；deviation-ledger R28 注记）**
   - `packages/user-service/src/auth/auth.service.ts#logout(accessJti, refreshToken?, userId?)` 已吊销 access 与 refresh 两个 `session:{jti}` 并尽力 `SREM session:user:{userId}`；`AuthController.logout` 经网关 `X-Token-Jti` 拿到 access jti、`X-User-Id` 拿到 userId；**不发布任何事件**。
   - `session-revocation.ts` 频道 `session:revoked`，`publishSessionRevoked(redis, userId, reason, logger, version?)` 支持 `password_changed`/`password_reset`/`banned`，发布失败只 `warn` 不抛出。
   - 网关 `session-revocation.subscriber.ts` 订阅该频道；`parseSessionRevocationEvent` 仅接受三种 reason；`ProxyGateway` 维护 `userSockets: Map<userId, Set<Socket>>` 与 `socketUsers: Map<clientId, { userId, jti, ver }>`；`kickUserForRevocation` 对密码类事件按 `ver < event.version` 过滤、封禁全踢，发 `system.error`（`reason:'revoked'|'banned'`）后 `dropPeer`/unindex、25ms 宽限 `disconnect(true)`。
   - 客户端 `net/session.ts` 对带 `reason` 的 `system.error` 调 `onSessionKicked` 并 return；`useGameSession.ts` 按 reason 选文案并 `auth.sessionEnded(text)`；`stores/auth.ts#signOut` 调服务端登出后 `clearLocalSession()` 销毁本地 WS。注释明确「轮换/登出不会断开已建立的 WS 连接」。
   - 既有 WS 在玩家登出后不断开（客户端正常路径自行销毁；异常/多页签共享同一 access token 时旧连接仍存活）；R28 残余仍含「登出不踢线」。

3. **协议与文档现状**
   - `packages/protocol/src/messages.ts` 的 `system.error` payload 已含 `reason?: 'revoked' | 'banned'`；`validate.ts` 仅放行该两值；`docs/client-protocol.md` / `docs/design.md` §6.3 已登记。
   - `docs/design.md` §5.1（玩家实时失效）、§7.1（WS/管理中间件）、§7.2（user-service 发布点）、§7.5（管理会话吊销与「无服务端 logout」残余）、§10.1（Redis 键/pubsub 表）、§11（错误码残余）。
   - `docs/ops/first-deploy.md` 管理面「管理令牌撤销与失效」明确写「无服务端 logout」，玩家实时踢线段写明「登出不发事件」。
   - `docs/superpowers/plans/deviation-ledger.md` N53 行含「无服务端 logout」保留残余与 R28 注记「登出/丢事件不踢线」；`2026-12-31-session-revocation-realtime-design.md` §1.2/D5/§5 与 `2026-12-31-account-security-design.md` §5 残余 1 也写明登出残余。
   - 静态闸/探针：`scripts/verify-admin-static.mjs`（`APP_NEEDLES` + 作用域化断言）、`scripts/admin-players-probe.mjs`、`scripts/admin-agents-probe.mjs`（点击 `logout-btn` 后等待 40ms，默认 fetch 桩回 200）。`admin-agents-probe.mjs` 会在登出后重登，必须保持兼容。

### 既有登记处置结论（先裁决）

| 登记 | 原状态 | 本批结论 | 依据 |
|---|---|---|---|
| **N53 残余**：管理端无服务端 logout | 第五批实修 N53 后保留的残余（D5） | **关闭**：新增 `POST /api/admin/logout`（网关 + config-service），按当前已验证令牌的 `jti` + `adminId` 删除 `admin:session:{jti}` 并 `SREM admin:sessions:{adminId} jti`；不递增版本、不影响其他会话/管理员；幂等；Redis 故障 fail-closed 503/10007；管理页登出按钮调用端点并保持本地清场体验。台账/设计/运维文档追加第七批注记，保留历史并收窄残余（仅剩手动改库、Redis 持久化、Redis 故障时本地已退出但服务端令牌留至 TTL/手动撤销、无管理 logout 审计行）。 | 本 spec D1–D6 |
| **R28 残余**：登出不踢已建 WS | 第五批收窄后保留「登出不发布事件」 | **收窄**：玩家登出成功后发布 `session:revoked` 事件 `{userId, reason:'logout', jti:<access jti>}`，网关只踢 `userId` 匹配且 socket 元数据 `jti === event.jti` 的本地 WS；不递增版本、不影响其他设备/其他 jti；多副本各踢本地；发布失败只 warn 不影响登出成功；新增 `system.error.reason='logout'`，新客户端**静默清本地**（不写「登录状态已失效」误导文案）；改密/重置/封禁既有事件、版本过滤与踢线帧语义不变。**继续接受**：pub/sub at-most-once 与 `system.error` best-effort、REST 静默轮换 access 后 WS 元数据 jti 与登出请求 jti 不一致时不匹配（客户端自身销毁 WS；残余登记）、旧客户端不认识 `reason:'logout'`。 | 本 spec D7–D11 |

## 1. 范围

### 1.1 做

| 片 | 内容 |
|---|---|
| S1 管理端服务端 logout 后端 | config-service `admin-session-store.ts` 新增 `ADMIN_REVOKE_SESSION_LUA` 与 `revokeAdminSession(redis, jti, adminId)`（原子 DEL 会话键 + SREM 索引成员，返回 `{removed, srem}`，严格校验响应）；`AdminAuthService.revokeSession(jti, adminId)`（缺/无 Redis 或异常 ⇒ 503/10007）；`AdminController` 新增 `POST /api/admin/logout`（`XAdminGuard` 非豁免；读取网关注入的 `X-Admin-Token-Jti` / `X-Admin-Id`，缺失/空 ⇒ 401/10002；成功 200 `{code:0,data:null}`；幂等；不写审计/登录事件/`last_login_at`；不递增版本）。 |
| S2 网关管理 logout 路由/头/policy | `admin-policy.ts` 新增 `ADMIN_LOGOUT_PATH` + `isAdminLogoutPath(normPath)` 与 P15 精确规则（`POST` + 归一后小写折叠精确 `/api/admin/logout` ⇒ 任意已认证角色；置于 P9 前；近邻路径/非 POST 落既有 deny 面）；`AdminAuthMiddleware` 步骤 1 增加剥 `x-admin-token-jti` / `x-admin-id`（共六枚），步骤 7 仅对 `POST` logout 路径注入已验证 claims 的 `jti` 与 `sub`；`GatewayController` 新增 `@Post('admin/logout') @HttpCode(200)` 转发 config-service；`headersOf()` 仅在 `POST` admin logout 路径产出 `adminTokenJti`/`adminId`；`DownstreamHeaders`/`forward()` 映射 `X-Admin-Token-Jti`/`X-Admin-Id`（逐条限定，不扩散）；`HttpRateLimitMiddleware` 对 `POST /api/admin/logout`（归一后小写精确判定）**豁免管理写桶**（不消耗/不被 30 次/5 分钟写桶 429 拦，仍保留 `handledSpecial` 语义；不改其它写路径）。 |
| S3 管理页登出 | `admin/app.js` 的 `#logout-btn` 改为 async：禁用防双击 → `POST /api/admin/logout` → 无论结果 `backToLogin()` 清本地并回登录视图 → 200/401 提示「已退出」，其它/网络失败提示 warn「本地已退出；服务端注销未确认，原令牌将在有效期后失效；如需立即失效请重置口令/停用账号或 hatch」；保持现有 DOM 清零与重登体验（`admin-agents-probe` 的登出/重登路径兼容）。同步 `scripts/verify-admin-static.mjs` 作用域断言（配平截取 listener 块）与 `scripts/admin-players-probe.mjs` 登出成功/401/503/网络失败探针。 |
| S4 玩家登出事件 | user-service `session-revocation.ts` 新增 `publishSessionLogout(redis, userId, jti, logger)`（频道 `session:revoked`、载荷 `{userId, reason:'logout', jti}`、无 version、失败只 warn）；`AuthService.logout` 在 access/refresh 吊销后解析事件 userId（优先入参 userId；缺失时取 refresh claims.sub；均无则跳过）并发布事件；发布失败不影响登出成功；access 吊销故障仍 503 且不发布。 |
| S5 网关按 jti 踢线 | `session-revocation.subscriber.ts` 的 reason 扩展 `'logout'`（要求非空 `jti`、禁止 version；非 logout 拒绝 `jti`；既有三 reason 解析不变）；`ProxyGateway.kickUserForRevocation` 对 `logout` 仅匹配 `userId` 下元数据 `jti === event.jti` 的连接（不按版本过滤；元数据缺失/不匹配零影响），踢线帧 `{code:10004, message:'已退出登录', reason:'logout'}`（`validateOutbound` 校验、`dropPeer`/unindex/25ms 宽限/停机清 timer 同既有）；改密/重置/封禁逻辑与帧不变。 |
| S6 协议与客户端 | `protocol` `system.error.payload.reason` 增 `'logout'`（校验三值；同步 build/测试/文档）；客户端 `session.ts` 的 `onSessionKicked` reason 联合增 `'logout'` 并对 `reason='logout'` 同样拦截返回；`useGameSession.ts` 对 `'logout'` 静默清本地（`auth.sessionEnded('')`，不写失效文案），`revoked`/`banned` 既有文案与行为不变；`stores/auth.ts` 注释同步；新增测试覆盖登出帧行为与 signOut 竞态（无「登录状态已失效」误导文案）。 |
| S7 文档/台账 | 更新 `docs/design.md`（§5.1、§6.3、§7.1、§7.2、§7.5 两处〔约 L1339 剥六枚/注入两枚 + 约 L1344 登出实现/残余〕、§10.1、§11）、`docs/ops/first-deploy.md`（管理登出语义、玩家登出踢线残余收窄）、`docs/client-protocol.md`（`reason:'logout'` 与客户端处置/兼容，修正旧客户端描述）、`deviation-ledger.md` N53/R28 附录第七批（保留历史、收窄残余）、第五批 `session-revocation` spec **§0 背景/R28 处置表/§1.2/D5/§5/D13** 与 `account-security` spec §5 残余加第七批注记、本 spec 与实现计划。 |

### 1.2 不做（并登记）

- 不新增配置键、协议错误码、DB 迁移、conformance 切片/种子、admin 配置页签计数；不改 `CONFIG_KEYS`/错误码表/广播快照协议。
- 不改管理面四角色 policy 既有 P1–P14 矩阵与自锁三闸；不改登录签发/撤销（PATCH/CLI）/1213 重试/网关 5.5/AdminSessionGuard 既有语义。
- 不新增管理端「会话管理页/强制下线他人/按 jti 查询」；管理 logout 仅撤当前会话；不写管理员操作审计表/登录事件（无 DB 迁移、无新动作枚举）。
- 不改变玩家改密/客服重置/封禁的既有事件、版本过滤、踢线帧与客户端文案；`session:revoked` 频道复用，不新增频道/key。
- 不改 `room-service` 封禁兜底、不改 `game.start`（N36）。
- 不改 conformance slice-19 / slice-06 源码（新增端点不影响既有断言；真栈 conformance 本机无 Docker 不运行，登记边界）。
- 不推送、不部署、不打 tag、不合并 `master`。

## 2. 方案对比与决策

### 2.1 管理端服务端 logout

| 方案 | 内容 | 代价/风险 | 结论 |
|---|---|---|---|
| **A（推荐/采用）：网关验真后路径限定头透传 `jti` + `adminId` → config-service 单会话 Lua 撤销** | 网关 `AdminAuthMiddleware` 在 `POST /api/admin/logout` 验签+会话+policy 后注入 `X-Admin-Token-Jti`（claims.jti）与 `X-Admin-Id`（claims.sub）；`headersOf` 仅该路径转发；config-service 用单段 Lua `DEL admin:session:{jti}` + `SREM admin:sessions:{adminId} jti`，不触碰版本键。 | 新增 2 枚内部头（必须两端各自定义+测试钉）、middleware/policy/controller/测试面；Lua 需 fake/真实契约覆盖。 | **采用**：物理删除当前会话键（立即失效）+ 清理索引；显式传 `adminId` 保证重复调用/会话键已消失时仍能 `SREM` 索引，幂等且无需在 Lua 解析 JSON；不递增版本 ⇒ 不影响同一管理员其他设备；复用既有错误码与 Redis 键。 |
| B：只传 `jti`，config-service 在 Lua 内 GET 会话 JSON 解析 `sub` 再 DEL+SREM | 少一枚头。 | 会话键已被删/竞态时无法得到 `adminId` ⇒ 索引清理不幂等；Lua 需 `cjson.decode` + pcall，复杂度高。 | 不采用。 |
| C：管理 logout 走「全量撤销」`revokeAdminSessions`（版本 +1） | 复用既有函数，无需新 Lua。 | 会把该管理员其他设备/其他有效会话全部踢掉、版本递增，违背「只撤销当前会话、不影响其他设备」目标。 | 不采用。 |
| D：继续仅清本地（现状 D5） | 零改动。 | 令牌 TTL 内仍可用；残余不关闭。 | 不采用：本批目标即关闭。 |

### 2.2 玩家登出按 jti 精准踢线

| 方案 | 内容 | 代价/风险 | 结论 |
|---|---|---|---|
| **A（推荐/采用）：复用 `session:revoked` + 新 reason `'logout'` + 载荷 `jti`；网关按 `userId`+`jti` 精准匹配** | user-service 登出吊销后 `PUBLISH {userId, reason:'logout', jti}`；网关订阅者解析新 reason（要求 jti、无 version）；`kickUserForRevocation` 只踢 `meta.jti === event.jti` 的连接，帧 `reason:'logout'`；客户端收到 `reason:'logout'` 静默清本地（不写失效文案）。 | 需扩展 protocol 可选字段枚举（build/test/docs/客户端测试）；旧客户端不认识 `logout` 被协议校验拒（帧丢弃+断开，本端登出流程自行销毁）。 | **采用**：语义清晰（登出 ≠ 会话被撤销/登录失效）；避免本端登出时出现「登录状态已失效，请重新登录」误导文案与旧客户端同样收到误导文案的问题；按 `userId`+`jti` 精确匹配保证其他设备会话零影响；改密/重置/封禁既有帧与过滤完全不动。 |
| B：复用 `reason:'revoked'`（10004） | 不改 protocol。 | 登出本端/同 jti 其它页签会被 `onSessionKicked` 显示「登录状态已失效，请重新登录」并写 `error`；需客户端加 `signingOut` 标志与竞态守卫，旧客户端（已上线版本）仍必现误导文案；语义混淆。 | 不采用：最小改动但回归已知 UX/旧端兼容。 |
| C：只 `disconnect(true)` 不发 `system.error` | 不改 protocol。 | 同 jti 其它页签/客户端退化为 `server_rejected` 死态且本地会话残留；登出本端可能先收到死态信号；与既有踢线纪律不一致。 | 不采用。 |
| D：登出按 `userId` 全踢或版本过滤 | 复用 `banned`/版本语义。 | 会把同一玩家其他设备全部踢下线，违背「其他设备会话不受影响」。 | 不采用。 |

### 2.3 决策表

| # | 决策 | 理由/边界 |
|---|---|---|
| **D1** | **管理 logout 端点**：`POST /api/admin/logout`（网关 `GatewayController` 路由 → config-service `AdminController` 路由）；网关 `GatewayController` 转发路径逐字 `/api/admin/logout`、body `null`；成功 200 `{ code:0, data:null }`；`XAdminGuard` 仍作用（非豁免，`ADMIN_EXEMPT_ROUTES` 保持恰一条 login）；不写 `admin_login_events` / `admin_account_changes` / `last_login_at`；不递增 `admin:user:{adminId}:ver`。 | 与现有管理路由一致（经网关验签+policy+头注入）；不新增 DB/审计面；logout 是会话操作而非账号变更。 |
| **D2** | **管理 logout 身份头（路径限定）**：网关新增内部头 `X-Admin-Token-Jti`（claims `jti`）与 `X-Admin-Id`（claims `sub`）；`AdminAuthMiddleware` 步骤 1 在**所有路径、任何判断/throw 之前**连同既有四枚一起剥掉客户端伪造值（共六枚）；步骤 7 仅在 `POST` 且 `isAdminLogoutPath(normPath)` 为真时注入两枚（值来自已验证 claims）；`headersOf()` 仅在 `req.method === 'POST'` 且 `isAdminLogoutPath(normalizeAdminPath(path))` 为真时产出 `adminTokenJti`/`adminId`；`forward()` 映射回同名头（`X-Admin-Token-Jti`/`X-Admin-Id`）；其他路由（含 GET 同路径理论请求、近邻路径、玩家/代理路径）一律不产出、不转发。两侧字面量各自定义并由测试钉死（`'x-admin-token-jti'` / `'x-admin-id'`）。 | 沿用玩家 `X-Token-Jti` / 管理 `X-Client-Ip` 的「一条路径一份产出、先剥后注、失败不注」纪律；显式传 `adminId` 让 `SREM` 在会话键已缺失/重复调用时仍幂等；`headersOf` 加方法判定与中间件注入条件同形，避免未来 GET 路由误转发。 |
| **D3** | **管理 policy P15**：`admin-policy.ts` 导出 `ADMIN_LOGOUT_PATH='/api/admin/logout'` 与 `isAdminLogoutPath(path)`（**内部先 `normalizeAdminPath(path)` 再 `toLowerCase()`** 精确比较，路径变体统一由 helper 承担；policy 的 `p` 也调用同一 helper）；`authorizeAdmin` 在 P9 之前新增：`if (method === 'POST' && isAdminLogoutPath(p)) return true;`（四角色全部放行）。尾斜杠/多尾斜杠/大小写变体放行；`POST /api/admin/logout/x`、`POST /api/admin/logoutfoo`、`PUT/PATCH/DELETE /api/admin/logout` 不命中 ⇒ 落 P9 403（含 super_admin）；`GET /api/admin/logout` 落既有 P8（读面兜底，网关无 GET 路由 404 且不注入 logout 头）；豁免仍仅 `POST /api/admin/login`（尾斜杠/大小写变体不豁免）。 | 精确不做通配、P9 fail-closed 纪律与既有规则一致；任意已认证角色可主动登出自己，符合语义；helper 自带归一避免三处调用各自包裹时漏一处。 |
| **D3b** | **管理登出限流口径**：`HttpRateLimitMiddleware` 在管理写桶分支内，对 `req.method === 'POST' && isAdminLogoutPath(normalizeAdminPath(path))` **跳过 `hitAdminWrite`** 并设 `handledSpecial = true`（与其它管理写分支同走专门处理、不再落 IP 维；不创建/不消耗 `ratelimit:admin-write:*` 桶）。`isAdminLogoutPath(normalizeAdminPath(path))` 覆盖大小写/尾斜杠变体；其余管理写路径与登录失败桶语义不变。 | 避免活跃管理员批量改配置耗尽 30 次/5 分钟写桶后无法登出（否则登出会 429、服务端会话不删）；登出为低风险幂等会话操作；显式测试豁免与正对照（其它 POST 仍计写桶）。 |
| **D4** | **单会话撤销存储**：`admin-session-store.ts` 新增 `ADMIN_REVOKE_SESSION_LUA`：`local removed = redis.call('DEL', KEYS[1]); local srem = redis.call('SREM', KEYS[2], ARGV[1]); return { removed, srem }`（`KEYS[1]=admin:session:{jti}`，`KEYS[2]=admin:sessions:{adminId}`，`ARGV[1]=jti`）；`revokeAdminSession(redis, jti, adminId)` 返回 `{removed, srem}` 并**严格校验**：仅接受 `Array.isArray(raw) && raw.length === 2`，每项必须是 number 或 `/^\d+$/` string、`Number.isSafeInteger` 且 ≥0，否则抛 `Error('invalid revoke session response')`（拒绝 `null`/`''`/`true`/对象/长度≠2/负数/小数/超安全整数）；Redis 异常上抛；**不读写版本键**。幂等（重复调用 `0,0`）；不影响同管理员其他 jti 与其他管理员。 | 单段 Lua 原子删除会话并清索引；与既有 `revokeAdminSessions`（删全部 + 清索引 + 版本 +1）明确分工；严格响应解析覆盖 M3 类宽容风险（`Number(null)===0`/`Number('')===0` 不得放过）。 |
| **D5** | **config-service logout handler**：`AdminController` 新增 `@Post('logout') @HttpCode(200)`，类级 `XAdminGuard` 生效；读取 `@Headers('x-admin-token-jti')` 与 `@Headers('x-admin-id')`，任一缺失/非 string/空串 ⇒ 视为网关注入契约破坏，返回 **503** `{code:10007,message:'admin session identity required',data:null}`（不返回 401，避免管理页把「缺内部头」误当令牌过期/已注销成功）；调用 `AdminAuthService.revokeSession(jti, adminId)`；Redis 缺失/异常/非法响应 ⇒ 503 `{code:10007,message:'服务暂时不可用，请稍后重试',data:null}`（fail-closed，不吞错）；成功返回 `{ code: ErrCode.OK, data:null }`。`AdminAuthService.revokeSession` 包 `revokeAdminSession` 并统一把非 HttpException 错误转 `upstreamUnavailable()`。 | 与登录/PATCH 撤销错误形状一致；不新增错误码；`X-Admin:1` 仍由 guard 校验（缺失走既有 401 `admin header required`）；缺内部身份头是服务端契约故障而非用户令牌问题，503/10007 让管理页走 warn 而非伪报「已退出」。 |
| **D6** | **管理页登出 UX**：`admin/app.js` 登出按钮处理改为 async：`btn.disabled` 防双击（finally 恢复）→ `await api('/api/admin/logout', { method:'POST', body: JSON.stringify({}) })` → 无论 status 均 `backToLogin()`（清 `sessionStorage` 三键 + `showLoginView()` DOM/视图清零）→ `status === 200 || status === 401` ⇒ `showMsg('已退出')`（401 仅在网关侧令牌过期/已撤销时出现 ⇒ 已处于登出态）；否则（含 `0` 网络失败、429、503）⇒ `showMsg('本地已退出；服务端注销未确认，原令牌将在有效期后失效；如需立即失效请重置口令/停用账号或 hatch', 'warn')`。成功路径体验与现状逐字一致；失败路径仍清本地但不承诺「可重试」（本地令牌已清，重新登录只撤新会话；服务端按 TTL 或重置/停用/hatch 兜底）。`scripts/verify-admin-static.mjs` 增加 `APP_NEEDLES` `/api/admin/logout` 与登出处理块作用域断言（`balancedBlock(app, "$('logout-btn').addEventListener", '{', '}')`，含 `/api/admin/logout`、`POST`、`backToLogin()`、`已退出`、失败 warn 文案，并做负向自证）；`scripts/admin-players-probe.mjs` 增加登出 200/401/503/网络失败（status 0）探针（断言请求方法/路径/Authorization、本地清场、提示文案与 kind、零异常）。 | 保留既有本地清场体验；Redis/网络故障不把管理员困在已点退出的界面；失败文案不说「重试」以免误导；静态闸/探针同步防死按钮与假绿。 |
| **D7** | **玩家登出事件**：user-service `session-revocation.ts` 新增 `publishSessionLogout(redis, userId, jti, logger)`：载荷 `{userId, reason:'logout', jti}`（**无 version**），频道 `session:revoked`，`PUBLISH` 失败只 `logger.warn` 绝不抛出；共用内部 publish helper（不改变 `publishSessionRevoked` 既有签名/文案/测试）。`AuthService.logout(accessJti, refreshToken?, userId?)`：先 `tokens.revoke(accessJti, userId)`（失败仍抛 503，不发布）；refresh token 若提供按既有 best-effort verify+revoke 并捕获 `claims.sub` 作为 userId 后备；随后 `eventUserId = userId || refreshSub`，存在则 `await publishSessionLogout(this.redis, eventUserId, accessJti, this.logger)`；不存在则跳过（可 warn，不失败）。不修改版本键；返回仍 `void`；`AuthController`/protocol 错误码不变。 | 登出仅吊销当前 access/refresh jti，不 `revokeAll`；事件带 access jti 与网关 WS 握手元数据对齐；发布在吊销之后、失败不影响登出成功（at-most-once 残余）；userId 来自网关验证过的 `X-User-Id`，直调缺失时用 refresh claims 兜底避免漏发。 |
| **D8** | **网关订阅解析**：`session-revocation.subscriber.ts` `SessionRevocationReason` 增 `'logout'`；`SessionRevocationEvent` 增可选 `jti?: string`；`parseSessionRevocationEvent` 规则：四 reason 之外 ⇒ null；`version` 若存在须非负安全整数（既有）；`reason === 'logout'` 时要求 `jti` 为非空 string 且 **不得**带 `version`（带则 null），返回 `{userId, reason:'logout', jti}`；非 logout 若带 `jti` ⇒ null（保持旧载荷严格性）；既有 `password_changed`/`password_reset`/`banned` 合法形态与解析结果逐字不变。`handleMessage` 调 `proxy.kickUserForRevocation(event)` 现有路径不变；`shuttingDown`/频道过滤/错误日志/关停闸不变。 | 严格解析避免未知字段漂移；旧三 reason 事件完全兼容；logout 载荷无需版本（不误踢新登录，因为只按当前 jti 精确匹配）。 |
| **D9** | **网关踢线映射**：`ProxyGateway.kickUserForRevocation(event)` 新增 `logout` 分支：**函数最前**（查 `userSockets` 与构造帧之前）校验 `typeof event.jti === 'string' && event.jti.length > 0`，缺/空则 `warn` 一次并 `return 0`（覆盖无本地 socket / 有 socket 两态）；帧 payload `{ code: ErrCode.TOKEN_EXPIRED(10004), message: '已退出登录', reason: 'logout' }`；匹配集合 = `userSockets.get(event.userId)` 中 `socketUsers.get(client.id)?.jti === event.jti` 的 socket（不按 `ver` 过滤；元数据缺失或 jti 不匹配则跳过；无匹配返回 0 只记日志）；命中后与既有流程一致：`validateOutbound` 校验（失败记 error 仍继续断开，M1 既有残余）、`emit('system.error', {version:0,payload})`、`dropPeer`、`unindexUserSocket`、25ms 宽限 `disconnect(true)`（timer 记入 `kickTimers`/`unref`/停机清）。`banned` 全踢、`password_changed`/`password_reset` 按 `ver < event.version`（无 version 全踢）分支与帧**逐字不变**。 | 精准踢当前登出会话；同用户其他 jti/其他设备零影响；多副本各自只踢本地匹配 socket；复用既有清理/时钟/校验纪律；防御检查不依赖是否存在 socket。 |
| **D10** | **协议扩展**：`packages/protocol/src/messages.ts` `system.error.payload.reason?: 'revoked' \| 'banned' \| 'logout'`；`validate.ts` 放行三值，错误文案改为 `"$.payload.reason must be 'revoked' | 'banned' | 'logout'"`；`system.warning` 不变；不新增错误码。改动后先 `npm -C packages/protocol build` 再跑 gateway/client 测试/lint；同步 `docs/client-protocol.md`（§S→C 表第 8 行、10004 行；修正旧文案「旧客户端忽略未知字段兼容」为准确表述）与 `docs/design.md` §6.3。旧服务端不带 reason 行为不变；**旧客户端**：其协议校验 `validateInbound` 只认 `revoked`/`banned`，收到 `reason:'logout'` 会判协议错误（`GameClient.handleServerMessage` 在无 `onProtocolError` 时重抛，可能产生协议错误异常），该帧不被业务处理，随后服务端 25ms 宽限后断开；登出本端流程仍销毁本地 WS。登记为滚动升级残余。 | 可选字段枚举扩展兼容旧服务端；新 reason 区分「登出静默清场」与「撤销提示失效」；避免复用 `revoked` 造成的误导文案与旧客户端同样中招。 |
| **D11** | **客户端处理**：`CreateSessionOptions.onSessionKicked` 的 `reason` 联合增 `'logout'`；`session.ts` 的 `system.error` 处理器把 `'logout'` 与 `'revoked'|'banned'` 同样拦截并 return 调用 `onSessionKicked`（不走普通 TOAST/CLIENT_ACTION）；`useGameSession.ts`：`reason==='logout'` ⇒ 若 `auth.loggedIn` 调 `auth.sessionEnded('')`（静默清本地/销毁 WS/回登录页、`error=''`）并 return；`revoked`/`banned` 既有按 reason 选 `playerMessage` 与 `sessionEnded(text)` 不变。`stores/auth.ts#signOut` 无需改行为（仍本地清场），仅更新注释说明服务端会按 jti 踢本会话。登出帧与 signOut 在途竞态：成功后 `error` 不残留「登录状态已失效」；重复 `clearLocalSession` 幂等。既有 destroyed 守卫不变、无新定时器/轮询。 | 避免登出本端被写误导文案/重复错误提示；同 jti 其它页签静默回登录页；旧路径回归不变。 |
| **D12** | **边界/配置/迁移/残余**：不新增配置键/错误码/DB 迁移/Redis 键（复用三管理键与 `session:revoked`）；不新增审计/登录事件写入；不改 conformance 源码（本机无 Docker 不跑真栈；slice-19/slice-06 既有断言不受影响）；不改 `docs/ops` 部署脚本。**显式残余**：① 玩家登出事件 pub/sub at-most-once 与 `system.error` best-effort（丢事件/帧时**发起页签**仍由 `signOut` 本地清场销毁 WS；异常客户端/其它连接可能残留至断开/下次握手/空闲回收）；② REST 静默轮换 access 后 WS 握手元数据 `jti` 与登出请求 access `jti` 可能不一致（`logout` 按 jti 不匹配不踢；**发起页签**销毁自身 WS；持有旧 jti 的其它页签/连接不被踢，留至断开/下次握手/HTTP 令牌已吊销时失效）；③ 旧客户端协议校验不认识 `reason:'logout'`（帧被拒/可能抛协议错误，随后被断开；本端登出流程销毁本地 WS）；④ 管理 logout 在网关/config-service Redis 故障或网络失败时返回 503/10007（或缺内部头契约破坏）且本地已清场并 warn，服务端令牌仍可能有效至 TTL 或下次停用/改角色/重置口令/CLI 撤销；⑤ 管理 logout 不写审计行；⑥ 手动改库/Redis 管理键未持久化/真 MySQL 并发（既有残余维持）。**【2026-12-31 第八批注记 · 收窄】**新令牌（带 `sid`）登出按会话族撤销同 sid 全部 jti（含 rotate 遗留旧 access），事件增可选 `sid`，网关 socket 元数据增 `sid` 并按 `jti` 精确或 `sid` 相等匹配；② 的 REST 轮换后旧 jti 连接不命中与旧轮换 access 留至 TTL 仅剩 legacy 无 sid 链/旧 user-service 混跑或回滚 rotate 降级（另有索引丢失、EVAL 响应歧义、logout/rotate 并发窗口、多页签 R35、直接调用边界输入等新登记残余，详见新 spec 2026-12-31-session-sid-family §5）。**【2027-01-01 第十批注记】**logout↔rotate 并发窗口已由 rotate 单段 `ROTATE_SESSION_LUA` 原子化关闭（与 logout 族/`revokeAll` 任意串行序不留同 sid 新对）；其余残余保留。 | 最小面、诚实登记；不宣称绝对实时或无残余。 |

## 3. 实现设计

### 3.1 config-service：管理单会话撤销与 logout 端点

- `src/admin/admin-session-store.ts`：
  - 新增常量与函数：
    ```ts
    export const ADMIN_REVOKE_SESSION_LUA = `
    local removed = redis.call('DEL', KEYS[1])
    local srem = redis.call('SREM', KEYS[2], ARGV[1])
    return { removed, srem }
    `;
    export interface RevokeAdminSessionResult { removed: number; srem: number; }
    export async function revokeAdminSession(
      redis: Pick<Redis, 'eval'>,
      jti: string,
      adminId: string,
    ): Promise<RevokeAdminSessionResult>
    ```
    调用 `eval(ADMIN_REVOKE_SESSION_LUA, 2, adminSessionKey(jti), adminSessionIndexKey(adminId), jti)`；**严格解析**：仅当 `Array.isArray(raw) && raw.length === 2` 且每项为 number 或 `/^\d+$/` string、`Number.isSafeInteger(Number(v))` 且 ≥0 时返回 `{removed:Number(raw[0]), srem:Number(raw[1])}`；否则抛 `Error('invalid revoke session response')`（`null`/`''`/`true`/对象/长度≠2/负数/小数/超安全整数全部拒绝）；Redis 异常原样上抛。**不触碰 `adminVersionKey`**。
  - 不修改 `ADMIN_CREATE_SESSION_LUA` / `ADMIN_REVOKE_ALL_SESSIONS_LUA` / 既有函数语义。
- `src/config/admin-auth.service.ts`：
  - import `revokeAdminSession`；新增：
    ```ts
    async revokeSession(jti: string, adminId: string): Promise<void> {
      if (!this.redis) throw upstreamUnavailable();
      try {
        await revokeAdminSession(this.redis, jti, adminId);
      } catch (err) {
        if (err instanceof HttpException) throw err;
        throw upstreamUnavailable();
      }
    }
    ```
    不记录日志敏感内容（如记录可只 warn 无头/jti 或省略）；不调用 `signToken`/DB/事件。
- `src/config/admin.controller.ts`：
  - 导出头常量（与网关 `identity-headers.ts` 逐字一致，各自定义）：
    ```ts
    export const ADMIN_TOKEN_JTI_HEADER = 'x-admin-token-jti';
    export const ADMIN_ID_HEADER = 'x-admin-id';
    ```
  - `AdminController` 新增方法（放在 `login` 之后或 `getConfig` 之前，注释说明路径限定头来自网关注入）：
    ```ts
    @Post('logout')
    @HttpCode(200)
    async logout(
      @Headers(ADMIN_TOKEN_JTI_HEADER) jti?: string,
      @Headers(ADMIN_ID_HEADER) adminId?: string,
    ): Promise<{ code: ErrCode; data: null }> {
      if (typeof jti !== 'string' || jti.length === 0 || typeof adminId !== 'string' || adminId.length === 0) {
        // 网关注入契约破坏 ⇒ fail-closed 503（不返回 401，避免管理页误当令牌过期/已注销成功）
        throw new HttpException(
          { code: ErrCode.UPSTREAM_UNAVAILABLE, message: 'admin session identity required', data: null },
          503,
        );
      }
      await this.auth.revokeSession(jti, adminId);
      return { code: ErrCode.OK, data: null };
    }
    ```
  - `ADMIN_EXEMPT_ROUTES` **不改**（仍恰 `POST /api/admin/login`）；`XAdminGuard` 类级守卫自动覆盖新路由。
  - 类注释由「管理面三条路由」更新为四条（补 `POST /api/admin/logout` 契约说明）。
- `test/helpers/admin-session-redis.ts`：`FakeAdminSessionRedis.eval` 增 `ADMIN_REVOKE_SESSION_LUA` 分支：`args = [sessionKey, indexKey, jti]`；`removed = strings.delete(sessionKey) ? 1 : 0`（同时清 ttl）；`srem = sets.get(indexKey)?.delete(jti) ? 1 : 0`，若集合清空删除 key 与 ttl；返回 `[removed, srem]`；保持其他 Lua 分支/`reset()`。

### 3.2 api-gateway：logout 路由/policy/头注入与转发

- `src/auth/admin-policy.ts`：
  - 新增：
    ```ts
    /** 管理登出路径（精确；内部先剥尾斜杠再小写折叠；中间件注入/headersOf/限流豁免共用）。 */
    export const ADMIN_LOGOUT_PATH = '/api/admin/logout';
    export function isAdminLogoutPath(path: string): boolean {
      return normalizeAdminPath(path).toLowerCase() === ADMIN_LOGOUT_PATH;
    }
    ```
  - `authorizeAdmin` 在 P9 前加入 P15：
    ```ts
    // P15（第七批）：POST /api/admin/logout（精确；归一/小写折叠由 helper 承担）⇒ 任意已认证角色
    if (method === 'POST' && isAdminLogoutPath(p)) return true;
    ```
    位置紧随 P14（或 P-r4/P-r5 等写面之后）、`P9` 之前；用源码序测试钉住。
- `src/auth/identity-headers.ts`：
  - 新增常量与注释：
    ```ts
    export const ADMIN_TOKEN_JTI_HEADER = 'x-admin-token-jti';
    export const ADMIN_ID_HEADER = 'x-admin-id';
    ```
    注释说明：仅 `POST /api/admin/logout` 使用；值来自 `AdminAuthMiddleware` 验签后的 claims `jti`/`sub`；客户端伪造值先剥；不下发客户端。
  - `DownstreamHeaders` 增 `adminTokenJti?: string; adminId?: string;`（注释路径限定）。
- `src/auth/admin.middleware.ts`：
  - import `ADMIN_TOKEN_JTI_HEADER`, `ADMIN_ID_HEADER`（identity-headers）与 `isAdminLogoutPath`（admin-policy）。
  - 步骤 1 追加：
    ```ts
    delete req.headers[ADMIN_TOKEN_JTI_HEADER];
    delete req.headers[ADMIN_ID_HEADER];
    ```
  - 步骤 7（注入三枚后）追加：
    ```ts
    if (req.method === 'POST' && isAdminLogoutPath(normPath)) {
      req.headers[ADMIN_TOKEN_JTI_HEADER] = jti;
      req.headers[ADMIN_ID_HEADER] = sub;
    }
    ```
    （`jti`/`sub` 已在步骤 5 校验为非空 string。）
  - 更新类头注释处理序：剥六枚、第 7 步路径限定注入两枚。
- `src/gateway/gateway.controller.ts`：
  - import `ADMIN_ID_HEADER`, `ADMIN_TOKEN_JTI_HEADER`（identity-headers）、`isAdminLogoutPath`, `normalizeAdminPath`（admin-policy）。
  - 在 `adminLogin` 附近新增：
    ```ts
    @Post('admin/logout')
    @HttpCode(200)
    async adminLogout(@Res() res: any, @Req() req: any) {
      return this.proxyGateway.forwardToConfigSvc('POST', '/api/admin/logout', null, res, headersOf(req));
    }
    ```
  - `headersOf()` 在 `tokenJti` 段附近新增：
    ```ts
    if (req?.method === 'POST' && isAdminLogoutPath(path)) {
      const adminTokenJti = req?.headers?.[ADMIN_TOKEN_JTI_HEADER];
      if (typeof adminTokenJti === 'string' && adminTokenJti.length > 0) headers.adminTokenJti = adminTokenJti;
      const adminId = req?.headers?.[ADMIN_ID_HEADER];
      if (typeof adminId === 'string' && adminId.length > 0) headers.adminId = adminId;
    }
    ```
    `isAdminLogoutPath` 内部自带 `normalizeAdminPath` + 小写，不再另行包裹；与中间件注入条件同形（POST + 路径匹配）。不检查 body。
- `src/gateway/proxy.gateway.ts#forward()`：
  - 在管理头写出段之后追加：
    ```ts
    if (headers?.adminTokenJti) outbound['X-Admin-Token-Jti'] = headers.adminTokenJti;
    if (headers?.adminId) outbound['X-Admin-Id'] = headers.adminId;
    ```
    （注释：仅 `headersOf` 在 `POST /api/admin/logout` 产出；值来自验签 claims；与 `X-Admin` 同纪律。）
- `src/http/http-rate-limit.middleware.ts`（D3b）：
  - import `isAdminLogoutPath`（`../auth/admin-policy`）；在 admin 分支「持令牌且非读方法」内：
    ```ts
    } else if (req.headers[ADMIN_HEADER] === '1' && !READ_METHODS.has(req.method)) {
      if (req.method === 'POST' && isAdminLogoutPath(path)) {
        handledSpecial = true; // 管理登出不消耗/不受 admin 写桶限制（避免写桶耗尽无法登出）
      } else {
        const fp = (req as { adminTokenFp?: string }).adminTokenFp ?? 'unknown';
        if (await hitAdminWrite(this.redis, fp)) {
          rejectRateLimited(res);
          return;
        }
        handledSpecial = true;
      }
    }
    ```
    `isAdminLogoutPath` 内部归一/大小写覆盖 `POST /API/admin/logout/`；登录失败桶/其它写桶/既有维度语义不变。更新注释说明该豁免。
- 不改 `AppModule` 中间件顺序、`AdminSessionGuard`、`admin.middleware` 步骤 5/5.5/6 其他逻辑。

### 3.3 user-service：登出事件发布

- `src/auth/session-revocation.ts`：
  - 扩展类型/函数（不破坏既有导出）：
    ```ts
    export type SessionRevocationReason = 'password_changed' | 'password_reset' | 'banned';
    export type SessionRevocationEventReason = SessionRevocationReason | 'logout';
    export interface SessionRevocationEvent {
      userId: string;
      reason: SessionRevocationEventReason;
      version?: number;
      jti?: string;
    }
    ```
    `publishSessionRevoked` 签名保持 `reason: SessionRevocationReason`；内部抽 `publishEvent(redis, payload, logger)`；新增：
    ```ts
    export async function publishSessionLogout(
      redis: Pick<Redis, 'publish'>,
      userId: string,
      jti: string,
      logger: Pick<Logger, 'warn'>,
    ): Promise<void> {
      await publishEvent(redis, { userId, reason: 'logout', jti }, logger);
    }
    ```
    `publishEvent` 的 payload 键序与 JSON 序列化保持：既有事件仍 `{userId, reason, ...(version)}`；logout `{userId, reason:'logout', jti}`；失败 warn 同现有文案 `session revocation publish failed for userId=... (reason): ...`。
- `src/auth/auth.service.ts`：
  - import `publishSessionLogout` 与 `SessionRevocationEventReason` 不需要；实现 logout：
    ```ts
    async logout(accessJti: string, refreshToken?: string, userId?: string): Promise<void> {
      await this.tokens.revoke(accessJti, userId);
      let refreshUserId: string | undefined;
      if (refreshToken) {
        try {
          const claims = this.tokens.verify(refreshToken, 'refresh');
          refreshUserId = claims.sub;
          await this.tokens.revoke(claims.jti, claims.sub);
        } catch {
          // refresh token 已经不可用 → 目标状态已达成，不算失败
        }
      }
      const eventUserId = userId || refreshUserId;
      if (eventUserId) {
        await publishSessionLogout(this.redis, eventUserId, accessJti, this.logger);
      }
    }
    ```
    不改变 `tokens.revoke` 的异常语义（access 失败抛 DomainError 503）；publish 失败只 warn（内部捕获）；`logout` 返回 `Promise<void>`。
- `test/auth.service.test.ts` 的 `fakeRedis` 增 `publish: vi.fn(async () => 1)`（及可按需 mock reject）；既有 logout 测试仍绿且可断言事件。

### 3.4 api-gateway：订阅解析与按 jti 踢线

- `src/gateway/session-revocation.subscriber.ts`：
  - 类型：
    ```ts
    export type SessionRevocationReason = 'password_changed' | 'password_reset' | 'banned' | 'logout';
    export interface SessionRevocationEvent {
      userId: string;
      reason: SessionRevocationReason;
      version?: number;
      jti?: string;
    }
    ```
    （或联合类型 `{userId; reason:'password_changed'|'password_reset'|'banned'; version?} | {userId; reason:'logout'; jti:string}`；若用接口保持 `kickUserForRevocation` 访问方便，需在 logout 分支判空/断言。采用接口+严格 parse，`kick` 中 `event.reason==='logout'` 时用 `event.jti` 前做 `typeof === 'string'` 防御，缺失则记日志 return 0。）
  - `parseSessionRevocationEvent`：
    ```ts
    if (reason not in ['password_changed','password_reset','banned','logout']) return null;
    if (p.version !== undefined && (typeof p.version !== 'number' || !Number.isSafeInteger(p.version) || p.version < 0)) return null;
    if (p.reason === 'logout') {
      if (typeof p.jti !== 'string' || p.jti.length === 0) return null;
      if (p.version !== undefined) return null;
      return { userId: p.userId, reason: 'logout', jti: p.jti };
    }
    if (p.jti !== undefined) return null;
    return { userId: p.userId, reason: p.reason, ...(p.version !== undefined ? { version: p.version } : {}) };
    ```
    `jti` 非字符串等一律 null；`{userId:'u1',reason:'logout'}`（无 jti）继续 null。
- `src/gateway/proxy.gateway.ts`：
  - `kickUserForRevocation` **最前**（`userSockets` 查询与帧构造之前）：
    ```ts
    if (event.reason === 'logout' && (typeof event.jti !== 'string' || event.jti.length === 0)) {
      // 防御：解析器已保证非空；直接调用缺失 jti 时不踢任何连接（无论有无本地 socket）
      this.logger.warn(`Session revocation logout for user=${event.userId} missing jti`);
      return 0;
    }
    ```
  - 开头映射：
    ```ts
    const payload =
      event.reason === 'banned'
        ? { code: ErrCode.USER_BANNED, message: '用户已被封禁', reason: 'banned' as const }
        : event.reason === 'logout'
          ? { code: ErrCode.TOKEN_EXPIRED, message: '已退出登录', reason: 'logout' as const }
          : { code: ErrCode.TOKEN_EXPIRED, message: '登录状态已失效，请重新登录', reason: 'revoked' as const };
    ```
  - 循环过滤：
    ```ts
    const meta = this.socketUsers?.get(client.id);
    if (event.reason === 'logout') {
      if (!meta || meta.jti !== event.jti) continue;
    } else if (event.reason !== 'banned' && typeof event.version === 'number') {
      if (meta && typeof meta.ver === 'number' && meta.ver >= event.version) continue;
    }
    ```
    （banned 分支不滤版本；密码类分支与现有逐字一致；元数据缺失时密码类视为旧连接踢，保持既有。）
  - 其余 emit/dropPeer/unindex/timer 逻辑不变；日志含 reason 不变。

### 3.5 protocol 与客户端

- `packages/protocol/src/messages.ts`：`reason?: 'revoked' | 'banned' | 'logout'`；注释补 logout（主动登出按 jti 踢当前会话）。
- `packages/protocol/src/validate.ts`：`p.reason !== 'revoked' && p.reason !== 'banned' && p.reason !== 'logout'` ⇒ 抛 `ProtocolError("$.payload.reason must be 'revoked' | 'banned' | 'logout'")`。
- `packages/protocol/src/messages.test.ts`：合法循环 `['revoked','banned','logout']`；非法仍含 `'other','',1,null`；`system.warning` 不变。
- `apps/client/src/net/session.ts`：
  - `onSessionKicked?: (payload: { code: number; reason: 'revoked' | 'banned' | 'logout'; message?: string }) => void;`
  - `client.on('system.error', ...)` 首段条件扩为 `payload.reason === 'revoked' || payload.reason === 'banned' || payload.reason === 'logout'` 后调用/return。
- `apps/client/src/composables/useGameSession.ts`：
  - `onSessionKicked: ({ reason }) => { if (reason === 'logout') { if (auth.loggedIn) auth.sessionEnded(''); return; } const text = playerMessage(reason === 'banned' ? ErrCode.USER_BANNED : ErrCode.TOKEN_EXPIRED, { context: 'auth' }); auth.sessionEnded(text); }`
  - 保留按 reason 选 `playerMessage` 的结构供既有源码闸更新断言；既有 revoked/banned 行为逐字不变。
- `apps/client/src/stores/auth.ts`：更新 `signOut` 注释（「服务端登出后网关按当前 access jti 踢本会话 WS；本地 `clearLocalSession` 仍必然销毁本地 WS」），不改行为。
- 已有 destroyed 守卫、静默续期、重连逻辑不改。

### 3.6 管理后台与静态闸/探针

- `admin/app.js`：
  - 将 `$('logout-btn').addEventListener('click', ...)` 改为 async 处理（按 D6）；保持 `backToLogin()` 为本地清场单一处置点、`showMsg('已退出')` 成功文案逐字不变；新增失败 warn 文案「本地已退出；服务端注销未确认，原令牌将在有效期后失效；如需立即失效请重置口令/停用账号或 hatch」（不写「重试」）。
- `scripts/verify-admin-static.mjs`：
  - `APP_NEEDLES` 增 `'/api/admin/logout'`。
  - 用既有 `balancedBlock(app, "$('logout-btn').addEventListener", '{', '}')` 截取登出 listener 回调块（配平，不用固定长度切片），断言：
    ```js
    const logoutBlock = balancedBlock(app, "$('logout-btn').addEventListener", '{', '}');
    ok(logoutBlock !== '', '找到管理登出 listener 块');
    ok(logoutBlock.includes('/api/admin/logout'), '登出按钮调用服务端 /api/admin/logout');
    ok(logoutBlock.includes("method: 'POST'"), '管理登出请求为 POST');
    ok(logoutBlock.includes('backToLogin()'), '管理登出仍清本地并回登录视图');
    ok(logoutBlock.includes("showMsg('已退出')"), '管理登出成功提示「已退出」');
    ok(logoutBlock.includes('本地已退出；服务端注销未确认'), '管理登出服务端失败提示警告文案');
    ok(logoutBlock.includes('重置口令/停用账号或 hatch') && !logoutBlock.includes('请稍后重试或重置口令'), '失败文案不承诺可重试');
    // 负向自证：删掉 backToLogin() 后判据必须能判红
    ok(!logoutBlock.replace('backToLogin()', '').includes('backToLogin()'), '登出块作用域断言具判别力');
    ```
- `scripts/admin-players-probe.mjs`：
  - fetch 桩记录 `logoutRequests` 并支持可选响应（默认 200 `{code:0,data:null}`；可配置 401/503/网络抛错）；新增独立窗口用例：
    - 成功（200）：点击 `logout-btn` → 断言 `logoutRequests` 恰 1、`method === 'POST'`、URL `/api/admin/logout`、`authorization === 'Bearer t'`；`login-view.hidden === false`、`logout-btn.hidden === true`、`sessionStorage` 三键清空、`status` 含「已退出」且 `dataset.kind !== 'warn'`、零运行时异常。
    - 401：同样清本地回登录视图、`status` 含「已退出」（网关侧令牌过期/已撤销）；
    - 503：清本地回登录视图、`status` 含「本地已退出；服务端注销未确认」且 `dataset.kind === 'warn'`；
    - 网络失败（fetch 抛错 ⇒ status 0）：清本地回登录视图、warn 文案、零异常。
  - `scripts/admin-agents-probe.mjs` 不改（默认 fetch 桩 200 且 40ms 等待足够，需全量重跑验证）。
- 其他静态脚本 `admin-config-tabs-probe.mjs` / `admin-mahjong-subtabs-probe.mjs`（同样点 `logout-btn` 后重登）/ `verify-monitoring.mjs` 不改，全量运行确认（`admin-mahjong-subtabs-probe` 与 `admin-agents-probe` 默认 fetch 桩均回 200，异步登出需实跑验证）。

### 3.7 文档与台账（放在实现任务末，代码审查前提交）

- `docs/design.md`：
  - §5.1：登出删除两个 jti 后发布 `session:revoked` `{userId, reason:'logout', jti}`；玩家实时失效节补 `logout` 事件语义、网关按 userId+jti 精准踢、帧 `10004 + reason:'logout'` 与静默清场；残余把「登出不发布事件」改为「登出已按 jti 踢线；残余：at-most-once、best-effort、access 轮换 jti 不一致、旧客户端」。
  - §6.3：`system.error` payload 为 `{ code, message, reason?: 'revoked' | 'banned' | 'logout' }`，补 `logout` 语义（code 10004、message 已退出登录、静默清场）。
  - §7.1：WS 代理/踢线段补 `logout` jti 匹配；管理面中间件处理序「剥六枚、第 7 步对 `POST /api/admin/logout` 注入 `X-Admin-Token-Jti`/`X-Admin-Id`」；路由表/说明补 `POST /api/admin/logout`（任意已认证角色，转发 config-service，`headersOf` 路径限定转发；限流写桶豁免）。
  - §7.2：user-service 实时撤销事件补 `AuthService.logout` 发布 logout（无 version，失败 warn）。
  - §7.5：**两处**同步：约 L1339「网关两条缝」把「先剥四枚」「注入 `X-Admin:1` + …」改为「先剥六枚（加 `X-Admin-Token-Jti`/`X-Admin-Id`）；第 7 步对 `POST /api/admin/logout` 额外注入已验证 claims 的 `jti`/`sub`」；约 L1344「无服务端 logout」改写为第七批已实现：`POST /api/admin/logout`、`ADMIN_REVOKE_SESSION_LUA`（DEL + SREM、不递增版本）、单会话撤销幂等、`X-Admin-Token-Jti`/`X-Admin-Id` 路径限定头、policy P15、管理写桶豁免、缺内部头 503/10007、Redis 故障 503/10007 与管理页本地清场+警告；残余（手动改库、Redis 键持久化、Redis 故障时本地已退出但服务端令牌留至 TTL、无审计行）；撤销触发点补「管理页主动登出仅撤当前 jti（不递增版本）」。
  - §10.1：`admin:session:{jti}` / `admin:sessions:{adminId}` 备注补单会话 logout 删除；`session:revoked` 载荷补 `logout` 变体（`{userId, reason:'logout', jti}`）；无新增键。
  - §11（约 L1839 错误码残余）：更新①管理面残余去掉「无服务端 logout」改为「手动改库/Redis 管理键持久化/Redis 故障时登出本地已清但服务端令牌留至 TTL/无审计」；②玩家残余去掉「登出不踢线」，改为「at-most-once、best-effort、access 轮换 jti 不一致、旧客户端」；保留 ③④。
- `docs/ops/first-deploy.md`：
  - 管理令牌撤销与失效节：将「无服务端 logout」改为「**管理端服务端登出**：管理后台「退出」调用 `POST /api/admin/logout`，按当前令牌 jti 删除会话并移出索引，只影响当前会话、不递增版本/不影响其他设备；Redis/网络故障时端点 503/10007 fail-closed，页面仍清本地并提示「本地已退出；服务端注销未确认，原令牌将在有效期后失效；如需立即失效请重置口令/停用账号或 hatch」，原令牌可能留至 TTL（不承诺重试）；需要强制使某人/全部令牌立即失效仍用重置口令/停用/hatch」。
  - 玩家实时踢线段：补「登出成功后发布 `logout` 事件，网关按 `userId`+access jti 只踢该会话本地 WS（多副本各自本地），客户端收到 `reason:'logout'` 静默清本地；其他设备不受影响；残余 at-most-once/best-effort/access 轮换 jti 不一致（发起页签自行销毁；旧 jti 其它页签不踢）/旧客户端」；收窄原有「登出不发事件」文案。
- `docs/client-protocol.md`：§S→C 表 `system.error` 行更新 reason 三值、`logout` 语义与客户端处置（静默清本地，不显示失效文案；**旧客户端**协议校验只认 `revoked`/`banned`，收到 `logout` 会判协议错误/可能抛出异常、该帧不处理，随后被服务端断开——按滚动升级残余准确描述，不得写「旧客户端忽略未知字段兼容」）；错误码 `10004` 行补 `reason:'logout'` 说明。
- `docs/superpowers/plans/deviation-ledger.md`：N53 行追加 `【2026-12-31 第七批（非增长）· 残余收窄】`：新增 `POST /api/admin/logout`（网关验签/会话校验后路径限定注入 `X-Admin-Token-Jti`/`X-Admin-Id` → config-service 单会话 Lua DEL+SREM、不递增版本、幂等；policy P15 任意已认证角色；管理写桶豁免；缺内部头 503/10007；管理页调用并保持本地清场+失败 warn；Redis 故障 503/10007）；保留残余（手动改库、Redis 管理键持久化、Redis 故障时服务端令牌留至 TTL、无管理 logout 审计行）。R28 注记追加：登出发布 `logout` 事件按 userId+jti 精准踢本会话 WS、帧 `reason:'logout'` 客户端静默清场；继续接受 at-most-once、best-effort、REST 轮换 jti 不一致（仅发起页签销毁 WS；旧 jti 其它页签不踢）、旧客户端协议拒绝；保留历史文本。
- `docs/superpowers/specs/2026-12-31-session-revocation-realtime-design.md`：**§0 背景 L32 与处置表 R28 行 L57**、§1.2 不做项、D5、§5 残余、D13 加第七批注记（「登出已按 jti 踢线；D5 管理端 logout 已实现；残余维持 at-most-once/best-effort/轮换 jti 不一致/旧客户端」）。
- `docs/superpowers/specs/2026-12-31-account-security-design.md` §5 残余 1 追加第七批注记（登出已实现按 jti 踢线；残余同上）。
- 实现后 grep 全仓（排除历史 spec/plan 保留文本）确认无残留旧断言「剥四枚」「注入三枚头」（在 §7.5 语境）、「无服务端 logout」「登出不发事件」「登出不踢线」「登出不发布事件」；历史注记保留并标明第五批历史。
- 本 spec 与实现计划 `docs/superpowers/plans/2026-12-31-logout-session-revocation.md` 入库。

## 4. 测试判据

### 4.1 config-service

- `test/admin-session-store.test.ts`（扩展）：
  - `ADMIN_REVOKE_SESSION_LUA` 文本含 `DEL`/`SREM`，不含 `INCR`；
  - `revokeAdminSession`：建同管理员 `j1`/`j2` 与另一管理员 `o1`；撤销 `j1` ⇒ `admin:session:j1` 删除、索引移除 `j1` 留 `j2`、版本键仍为原值/缺失、`o1` 不受影响，返回 `{removed:1, srem:1}`；重复调用 ⇒ `{removed:0, srem:0}` 且版本不变；索引已缺但会话在 / 会话已缺但索引在 两态返回对应值且不抛；非法响应（`null`、`''`、`true`、对象、数组长度 1 或 3、负数、小数、非数字串、超安全整数）抛 `invalid revoke session response`；Redis eval 异常上抛。
- `test/admin-auth.test.ts`（扩展）：
  - `revokeSession(jti, adminId)` 经 fake redis 删除会话/移索引且不递增版本；无 redis（`new AdminAuthService(ds)`）或 eval 抛错 ⇒ 503 `{code:10007,message:'服务暂时不可用，请稍后重试',data:null}`。
- `test/admin.controller.test.ts`（扩展，真 Nest 管线）：
  - `ADMIN_TOKEN_JTI_HEADER==='x-admin-token-jti'`、`ADMIN_ID_HEADER==='x-admin-id'`；
  - 豁免表仍仅 login；`isAdminExemptRoute('POST','/api/admin/logout')===false`；
  - 无 `X-Admin` ⇒ 401 10002 `admin header required`；
  - 有 `X-Admin:1` 缺 jti/id 任一 ⇒ **503** 10007 文案 `admin session identity required`（不是 401），不触 Redis；
  - 预置会话（`createAdminSession`）与第二会话/其他管理员：POST `/api/admin/logout` 带有效 `X-Admin-Token-Jti`/`X-Admin-Id` ⇒ 200 `{code:0,data:null}`，当前会话删除、索引移除当前 jti 保留另一 jti、版本键不变、其他管理员会话保留；再次调用 ⇒ 200 幂等；
  - fake redis eval 抛错 ⇒ 503 `{code:10007,message:'服务暂时不可用，请稍后重试',data:null}`；
  - 不写 `admin_login_events` / `admin_account_changes` / `last_login_at`（FakeAdminDb queries 无相关写；无 DB 访问）。
- `test/admin-session-store.redis-contract.test.ts`（扩展 opt-in，无 env skip）：真实 Redis 下 `revokeAdminSession` 删指定会话/SREM 索引/不影响其他 jti 与版本、重复调用幂等、返回口径；清理键。

### 4.2 api-gateway

- `test/admin-policy.test.ts`（扩展）：
  - P15 角色矩阵：四角色 `POST /api/admin/logout` 均 true；
  - 归一/大小写：`POST /api/admin/logout/`、`POST /API/ADMIN/LOGOUT` true；
  - 负例：`POST /api/admin/logout/x`、`POST /api/admin/logoutfoo`、`POST /api/admin/logout//x`、`PUT/PATCH/DELETE /api/admin/logout` 全 false（含 super_admin）；`GET /api/admin/logout` 落 P8 true（读面兜底，记录预期）；
  - 源码钉序：P15 在 P9 之前；`ADMIN_LOGOUT_PATH`/`isAdminLogoutPath` 字面量/大小写/尾斜杠测试。
- `test/http-rate-limit.test.ts`（扩展 D3b）：
  - 管理写桶耗尽（同 fp 写满 30 次）后 `POST /api/admin/logout`（及 `POST /API/admin/logout/`）仍 `next()`，不写/不命中 `ratelimit:admin-write:*`（`zsets` 无新增/无拒绝）；
  - 正对照：同 fp 的非 logout 管理写 POST 仍走管理写桶并在耗尽后 429；
  - 登出请求仍不落 IP/用户维（`handledSpecial`）；登录失败桶语义不变。
- `test/admin.middleware.test.ts`（扩展）：
  - 既有「剥四枚」用例扩为剥六枚（新增 `x-admin-token-jti` / `x-admin-id`：无令牌失败路径、非 admin 路径、policy 403 均被剥且不注入）；
  - 成功 `POST /api/admin/logout`（四角色各一）：注入 `x-admin=1`、`x-admin-actor=username`、`x-admin-roles=role`、`x-admin-token-jti=claims.jti`、`x-admin-id=claims.sub`，覆盖客户端伪造值；
  - 非 logout 路径（GET/POST `/api/admin/config`、`POST /api/admin/logout/x`、`GET /api/admin/logout`、非 admin 路径）**不注入**两枚头（伪造已剥）；
  - 大小写/尾斜杠变体 `POST /API/admin/logout/` 注入（与 policy 一致）；claims 缺 jti/ver、guard false/throw、policy 拒绝路径不注入；
  - 既有 claims/5.5/policy/密钥链用例保持绿。
- `test/gateway.controller.test.ts`（扩展）：
  - 直接控制器：`adminLogout` 调 `forwardToConfigSvc('POST','/api/admin/logout',null,res, headers)`；`headers` 含 `admin:true`、`adminActor`、`adminRole`、`adminTokenJti`、`adminId`（来自 `x-admin-*` 头）与 traceId；无 internalToken 时精确对象匹配；body 忽略；
  - 负例：其他路径（如 `getAdminConfig`）即便请求对象带 `x-admin-token-jti`/`x-admin-id` 也不产出 `adminTokenJti`/`adminId`；`GET` 方法同路径不产出；尾斜杠/大小写 `POST /API/admin/logout/` 产出（归一一致）；
  - 真 Nest app/中间件链（若既有 auth chain 夹具可扩）：经 `JwtMiddleware`+`AdminAuthMiddleware`+`AdminSessionGuard` mock，带有效管理令牌访问 `POST /api/admin/logout`，断言转发到 config-service 且下游 headers 的 `adminTokenJti`/`adminId` 等于 claims 值、伪造同名头被覆盖/剥除；未认证 401 不转发。
- `test/proxy.gateway.test.ts`（扩展 S2 describe）：
  - logout 精准匹配：同用户两个 socket 不同 jti（`jti-1`/`jti-2`），事件 `{userId:'user-1',reason:'logout',jti:'jti-1'}` ⇒ 仅 jti-1 命中：收到 `system.error` payload `{code:10004,message:'已退出登录',reason:'logout'}`、peer disconnect、索引清理、25ms 后 `disconnect(true)`；jti-2 socket 无 emit/无 disconnect/索引保留；
  - 同 jti 多 socket（同一 token 多连接）全部命中；元数据缺 jti/缺 meta 的 socket 不命中；socket `ver` 高/低不影响 logout 匹配（不按版本过滤）；
  - 不同用户同 jti（若构造）不命中；无匹配返回 0 不抛；**直调 `{userId:'user-1', reason:'logout'}`（缺/空 jti）返回 0 且 warn 日志、不踢任何连接**；emit 抛错仍清理；
  - 既有密码/封禁踢线用例（payload/版本过滤/无 version/停机 timer）全部保持绿。
- `test/session-revocation.subscriber.test.ts`（扩展）：
  - `parseSessionRevocationEvent`：新增合法 logout `{userId:'u1',reason:'logout',jti:'jti-1'}`；非法含缺 jti、空 jti、非串 jti、logout 带 version、旧三 reason 带 jti、未知 reason `'other'`；既有 `{userId:'u1',reason:'logout'}`（无 jti）继续 null；既有三 reason 断言保留；
  - 合法 logout 消息 ⇒ `proxy.kickUserForRevocation` 收到事件；多副本两 subscriber 同 logout 事件各自调用本实例 proxy；既有源码闸/关停/失败用例保持绿。

### 4.3 user-service

- `test/session-revocation.test.ts`（扩展）：
  - `publishSessionLogout(redis,'u1','jti-1',logger)` ⇒ `publish('session:revoked', '{"userId":"u1","reason":"logout","jti":"jti-1"}')`（无 version 键、字段序）；失败只 warn 不抛；既有 `publishSessionRevoked` 用例不变。
- `test/auth.service.test.ts`（扩展）：
  - `fakeRedis` 增 `publish` mock；
  - 登出（带 userId）成功吊销 access/refresh 后 publish 一次 `{userId, reason:'logout', jti: access.jti}`；不传 userId 但有 refreshToken 时用 refresh claims.sub；既无 userId 又无 refreshToken 不 publish 且不抛；
  - publish reject ⇒ logout 仍 resolve、access/refresh 已吊销、warn 日志；
  - access `tokens.revoke` 失败（Redis del 抛）⇒ 仍抛 DomainError(UPSTREAM_UNAVAILABLE) 且不 publish；
  - 既有 logout/索引/登录/改密用例全绿。
- `test/auth.controller.test.ts`：既有断言保持（logout 透传 jti/refresh/userId；缺失 jti 401；DomainError 503）；无需行为变更（若有新增参数断言保持）。

### 4.4 protocol 与客户端

- `packages/protocol/src/messages.test.ts`：合法列表含 `'logout'`；非法 `'other'` 等仍抛；类型计数不变。
- `apps/client/test/session-revocation.test.ts`（扩展）：
  - `createGameSession`：`system.error {code:10004,message:'已退出登录',reason:'logout'}` ⇒ `onSessionKicked` 调一次 `{code:10004,reason:'logout',message:'已退出登录'}`，不产生 notice/onReconnect；`revoked`/`banned`/无 reason 既有断言保持；
  - `useGameSession` 集成：推送 `reason:'logout'` 帧 ⇒ `auth.loggedIn=false`、`page='login'`、`auth.error===''`、`loadSession()===null`、`currentSession.value===null`、socket destroy、store 复位、无新增 fetch/connect/reconnect；销毁后迟到事件无变化；
  - signOut 竞态测试（**必做**，用 deferred fetch）：`/auth/logout` 挂起期间推 `reason:'logout'` 帧并 `emitDisconnect('io server disconnect')`，再 resolve 200 ⇒ 最终 `auth.error===''`（无「登录状态已失效」误导文案）、`loggedIn=false`、`page='login'`、`loadSession()===null`、无新增 refresh/重连/`game.reconnect`；幂等清场不抛；
  - 源码闸更新：`session.ts` 条件含 `'logout'`；`useGameSession.ts` 含 `reason === 'logout'` 静默分支且保留 `banned` 选择 `playerMessage`/`sessionEnded`；负向自证保留；
  - 既有 destroyed 守卫/connection-* 回归全绿。
- `apps/client/test/auth-flow.test.ts` / `auth-ui-wiring.test.ts` / `rest-auth.test.ts`：既有 signOut/R35/logout 断言保持绿（必要时仅补注释不影响断言）。

### 4.5 静态闸/探针与全量回归

- `node scripts/verify-admin-static.mjs`（含新作用域断言）、`node scripts/admin-players-probe.mjs`（含登出 200/401/503/网络失败）、`node scripts/admin-config-tabs-probe.mjs`、`node scripts/verify-monitoring.mjs`、`node scripts/admin-agents-probe.mjs`（登出/重登兼容）、`node scripts/admin-mahjong-subtabs-probe.mjs`（同样点 `logout-btn` 后重登）均通过。
- 全量：`npm -C packages/protocol test`/`run lint`（先 `build`）；`npm -C packages/user-service test`/`lint`；`npm -C packages/api-gateway test`/`lint`；`npm -C packages/config-service test`/`lint`；`npm -C packages/shared test`/`lint`；`npm -C packages/payment-service test`/`lint`；`npm -C packages/room-service test`/`lint`；`npm -C packages/robot-service test`/`lint`；`npm -C packages/currency-service test`/`lint`；`npm -C apps/client test`/`lint`；`npm -C tools/conformance test`/`lint`。
- 无 `REDIS_CONTRACT_URL`：config-service `admin-session-store.redis-contract` 与 api-gateway `session-revocation.redis-contract`、user-service `session-store.redis-contract` skip 并记录；无 Docker 不跑真栈 conformance（登记边界）。
- 工作区干净；每任务独立 commit（尾行 `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`）。

## 5. 错误处理、边界与显式残余

- **管理 logout 错误面**：未认证/坏令牌/会话缺失/版本不符 ⇒ 401 `10005`（网关既有）；缺 `X-Admin` ⇒ 401 `10002` `admin header required`（`XAdminGuard`）；下游缺 `X-Admin-Token-Jti`/`X-Admin-Id` ⇒ **503** `10007` `admin session identity required`（网关注入契约破坏，fail-closed；不返回 401，避免页面误判已注销成功）；policy 不足/未登记 ⇒ 403 `10003`；Redis 异常/缺失/非法响应（网关 5.5 或 config-service 撤销）⇒ 503 `10007`（`admin session store unavailable` 或 `服务暂时不可用，请稍后重试`）fail-closed；不新增错误码。`POST /api/admin/logout` 在 `HttpRateLimitMiddleware` 豁免管理写桶（`isAdminLogoutPath(normalizeAdminPath(path))`；不创建/不消耗 `ratelimit:admin-write:*`，不会因写桶耗尽 429；其余管理写路径语义不变）。幂等：重复 logout（直接打到下游或会话已删）返回 200 或网关 401，页面均清本地并提示「已退出」；管理 logout 不改版本/其他会话。
- **管理 logout 失败与本地清场**：网络失败/429/503 等非 200/401 时页面仍 `backToLogin()` 并 warn「本地已退出；服务端注销未确认，原令牌将在有效期后失效；如需立即失效请重置口令/停用账号或 hatch」；服务端令牌在 TTL（≤2h）或下次停用/改角色/重置口令/CLI 撤销前仍有效（残余）。管理页不提供「重试服务端登出」按钮（本地令牌已清无法带 Bearer；重登再退出只撤新会话），失败文案不承诺可重试——如需立即作废用账号页重置口令/停用或 hatch。
- **管理 logout 不发审计/登录事件**：无 DB 变更、无新表/迁移、无 `admin_account_changes`/`admin_login_events` 行；`last_login_at` 不动。
- **玩家登出事件**：登录成功后发布 `logout` 事件在 access/refresh 吊销之后；发布失败 warn 不阻断 200；access 吊销失败仍 503 且不发布；用户未提供且 refresh 不可解析时跳过发布（仅日志），生产路径 `X-User-Id` 必然存在；事件无 version、不触发版本递增、不影响其他设备/其他管理员。
- **玩家登出踢线匹配**：只匹配 `userId` 相同且 socket 元数据 `jti === event.jti` 的本地连接；元数据缺失/jti 不匹配零影响；同 jti 多连接全踢；多副本各自本地；不匹配时返回 0 只记日志；直调缺 jti 防御返回 0+warn。**【2026-12-31 第八批注记】上述按 jti 匹配为第七批行为；第八批起事件可带 `sid`、socket 元数据带 `sid`，匹配改为 `jti` 精确 **或** `sid` 均非空且相等（缺 sid/冲突时 jti 兜底；缺 jti 防御保留）。** **残余**：① pub/sub at-most-once 与 `system.error` best-effort（丢事件/帧不补投；**发起页签**仍由 `signOut` 本地清场销毁 WS；异常客户端/其它连接可能留至断开/下次握手/空闲回收）；② REST 静默轮换 access 后（含 `rest.logout` 先轮换再登出路径）WS 握手元数据 jti 与登出请求 jti 可能不同 ⇒ 不匹配不踢（**发起页签**销毁自身 WS；持有旧 jti 的其它页签/连接不被踢，留至断开/下次握手/HTTP 令牌已吊销时失效）；③ 旧客户端协议校验只认 `revoked`/`banned`，收到 `reason:'logout'` 判协议错误（`handleServerMessage` 无 `onProtocolError` 时重抛，可能抛异常），该帧不处理，随后 25ms 被断开；本端登出流程销毁本地 WS；④ 保活/重连期间 token 已吊销，握手 10004；无新风险。**【2026-12-31 第八批注记 · 残余收窄】**新令牌下②的旧轮换 access 登出即失效、REST 轮换后 WS 按 sid 命中；②仅剩 legacy 无 sid 链/旧 user-service 混跑或回滚 rotate 降级；新增/保留残余：索引丢失、EVAL 响应歧义、logout/rotate 并发窗口、多页签 R35、直接调用边界输入、at-most-once/best-effort、旧客户端协议拒绝 `logout`（见新 spec §5）。**【2027-01-01 第十批注记】**logout/rotate 并发窗口已由 rotate 单段 Lua 原子化关闭；其余残余保留。
- **协议兼容**：`system.error.reason` 新可选值；旧服务端无 `reason` 客户端旧路径不变；旧客户端见未知 reason 走协议校验拒绝（可能抛协议错误；残余）；新客户端不改变 10004 静默续期/11003 死态既有路径；不新增错误码；`docs/client-protocol.md` 不得再写「旧客户端忽略未知字段兼容」。
- **路径/头安全**：`X-Admin-Token-Jti`/`X-Admin-Id` 仅网关在 `POST /api/admin/logout` 经 claims+会话+policy 后注入；所有路径先剥；`headersOf` 仅 POST + 归一后路径产出；直接请求下游缺 `X-Admin` ⇒ 401/10002，缺登出内部身份头（`X-Admin-Token-Jti`/`X-Admin-Id`）⇒ 503/10007 `admin session identity required`；policy P15 精确、大小写/尾斜杠归一、近邻路径 P9 fail-closed；不把 logout 加入公开路径/豁免表。
- **并发/一致性**：管理 logout 与 PATCH/CLI 全量撤销并发：DEL/SREM 与 revokeAll 均幂等，版本只由后者递增；登录并发用新 jti 不受影响；玩家登出与改密/封禁并发：均发事件；登出事件仅匹配旧 jti，改密版本过滤仍踢旧 ver；无新增锁/事务。
- **Redis/运维**：复用既有管理三键与 `session:revoked` 频道，无新键；Redis 管理键持久化/不淘汰要求不变；`session:revoked` 无持久化 at-most-once 不变。
- **不做清单边界**：无新配置键/错误码/DB 迁移/conformance 源码变更；不修改 slice-19；真 MySQL 并发/真实 Redis Lua/pubsub 由 opt-in 契约测试与权威轮验证（本机无 Docker/Redis 登记）。

## 6. 风险

- **多文件头/路径一致性**：`X-Admin-Token-Jti`/`X-Admin-Id` 在网关 `identity-headers`、`admin.middleware`、`gateway.controller.headersOf`、`proxy.forward` 与 config-service `admin.controller` 多处出现；由两侧字面量测试 + 网关中间件/控制器/转发测试钉死。漏剥/漏转发/扩散到其他路径均需负例测试。`HttpRateLimitMiddleware` 的登出豁免必须与 policy/注入用同一 `isAdminLogoutPath(normalizeAdminPath(path))` 判定（大小写/尾斜杠一致）。
- **policy 归一与注入条件不一致**：policy 用 `p.normPath.toLowerCase()`；middleware 注入与 headersOf 转发必须用同一 `isAdminLogoutPath(normalizeAdminPath(path))` + method POST，否则会出现不放行却注入或放行不注入；补大小写/尾斜杠/近邻/非 POST 用例。
- **测试假绿**：admin-session fake Lua 必须真实删键/删集合成员；contract test 覆盖真实 EVAL；`revokeAdminSession` 非法响应负例覆盖 `null`/`''`/`true`/长度≠2。客户端踢线集成需记录 fetch/connect 基线；signOut 竞态必做且用 deferred fetch 挂起响应。静态闸用 `balancedBlock` 配平截取并做负向自证，不能用固定长度切片命中后续 `showMsg`/路由串；管理登出失败文案不得出现「请稍后重试或重置口令」类误导。
- **原有测试夹具回归**：admin.middleware.test 的 FORGED 集合扩展、session-revocation 现有 `reason:'logout'` 非法断言改为「缺 jti 仍非法」而非删除；客户端 source gate 正则更新但保留判别力；`admin-agents-probe` / `admin-mahjong-subtabs-probe` 异步登出需等待收敛（sleep 40ms 足够但需实跑）。
- **protocol dist 构建顺序**：先 `npm -C packages/protocol build` 再跑 gateway/client lint/test，否则消费旧 dist 导致编译/运行不一致。
- **admin 登出异步化**：`api()` 失败返回 status 0（不抛），处理块须保证 finally 恢复按钮且本地清场；`showMsg` 文案不落入 innerHTML 纪律（textContent）；探针需覆盖 200/401/503/网络失败四态。
- **残余论证**：不得宣称登出踢线绝对实时/必达；access 轮换 jti 不一致需如实登记；旧客户端滚动升级窗口需登记。
- **无关改动**：工作区基线干净；不得触及第六批 ConfigCache、growth、room/robot/currency/payment 等无关模块；全量验证只验证不修改。

## 7. 涉及文件

- config-service：`src/admin/admin-session-store.ts`、`src/config/admin-auth.service.ts`、`src/config/admin.controller.ts`；`test/admin-session-store.test.ts`、`test/admin-auth.test.ts`、`test/admin.controller.test.ts`、`test/helpers/admin-session-redis.ts`、`test/admin-session-store.redis-contract.test.ts`。
- api-gateway：`src/auth/admin-policy.ts`、`src/auth/identity-headers.ts`、`src/auth/admin.middleware.ts`、`src/http/http-rate-limit.middleware.ts`、`src/gateway/gateway.controller.ts`、`src/gateway/proxy.gateway.ts`、`src/gateway/session-revocation.subscriber.ts`；`test/admin-policy.test.ts`、`test/admin.middleware.test.ts`、`test/http-rate-limit.test.ts`、`test/gateway.controller.test.ts`、`test/proxy.gateway.test.ts`、`test/session-revocation.subscriber.test.ts`（及必要时受影响夹具）。
- user-service：`src/auth/session-revocation.ts`、`src/auth/auth.service.ts`；`test/session-revocation.test.ts`、`test/auth.service.test.ts`（`test/auth.controller.test.ts` 视需要）。
- protocol：`src/messages.ts`、`src/validate.ts`、`src/messages.test.ts`（构建 `dist`）。
- client：`src/net/session.ts`、`src/composables/useGameSession.ts`、`src/stores/auth.ts`（注释）；`test/session-revocation.test.ts`。
- admin/scripts：`admin/app.js`、`scripts/verify-admin-static.mjs`、`scripts/admin-players-probe.mjs`。
- docs：`docs/design.md`、`docs/ops/first-deploy.md`、`docs/client-protocol.md`、`docs/superpowers/plans/deviation-ledger.md`、`docs/superpowers/specs/2026-12-31-session-revocation-realtime-design.md`、`docs/superpowers/specs/2026-12-31-account-security-design.md`、本 spec、`docs/superpowers/plans/2026-12-31-logout-session-revocation.md`。

## 8. 审查记录

### 设计对抗审查（2026-12-31，独立 reviewer）

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| F1 | 高 | 管理登出失败提示「请稍后重试或重置口令」与「本地令牌已清无法重试服务端登出」自相矛盾，误导管理员以为重登再退出能撤旧令牌 | 已改 D6/§3.6/§3.7/§5：失败文案改为「本地已退出；服务端注销未确认，原令牌将在有效期后失效；如需立即失效请重置口令/停用账号或 hatch」，并同步静态闸/探针断言；明文不承诺可重试。 |
| F2 | 高 | `POST /api/admin/logout` 会落入 `HttpRateLimitMiddleware` 管理写桶（30 次/5 分钟，按 tokenFp）；活跃管理员批量改配置耗尽桶后无法登出（429），服务端会话不删；spec 未考虑 | 已新增 D3b 并改 §1.1/§3.2/§4.2/§5：限流中间件对 `POST /api/admin/logout`（`isAdminLogoutPath(normalizeAdminPath(path))`，覆盖大小写/尾斜杠）豁免管理写桶并设 `handledSpecial=true`；补耗尽正对照与其它写路径仍计桶测试；`http-rate-limit.middleware.ts`/测试入文件清单。 |
| F3 | 低 | config-service 缺 `X-Admin-Token-Jti`/`X-Admin-Id` 返回 401/10002 会被管理页当作「已退出」成功，服务端会话未删被吞 | 已改 D5/§3.1/§4.1/§5：缺内部身份头改为 503 `10007` `admin session identity required`（fail-closed 契约破坏），页面走 warn 而非伪成功；仅网关侧 401（令牌过期/已撤销）仍提示「已退出」。 |
| F4 | 低 | 滚动升级/轮换残余表述不准确：旧客户端 `validateInbound` 拒绝未知 reason 且 `handleServerMessage` 在无 `onProtocolError` 时重抛；`rest.logout` 先轮换再登出时其它持有旧 jti 的页签 WS 不命中、并非都由客户端销毁 | 已改 D10/D12/§5/§3.7：明确旧客户端可能抛协议错误后被断开；区分发起页签销毁本地 WS 与持有旧 jti 的其它页签/连接不被踢（留至断开/下次握手/空闲回收）；`client-protocol.md` 删除「旧客户端忽略未知字段兼容」。 |
| F5 | 低 | 文档/台账同步点漏项：旧 session-revocation spec §0 背景与 R28 处置表、§7.5「网关两条缝」剥四枚/注三枚、新 spec 错引 D10 为登出（实为 room-service）、漏 `admin-mahjong-subtabs-probe`、N53 残余漏无审计行 | 已改 §0 引用、§1.1、§3.7、§4.5、§8：逐一点名旧 spec §0/§R28 行/§1.2/D5/§5/D13；design §7.5 两处（剥六枚/路径限定两枚 + 撤销触发点补 logout）；验证清单加 `admin-mahjong-subtabs-probe.mjs`；N53 残余补无审计行；实现后 grep 旧断言。 |
| F6 | 低 | 静态闸用固定 900 字符切片脆弱（可能截断或跨入后续 listener） | 已改 §3.6：改用 `balancedBlock(app, "$('logout-btn').addEventListener", '{', '}')` 配平截取，并加负向自证；探针补 401/503/网络失败四态。 |
| F7 | 低 | `revokeAdminSession` 严格校验口径未写死，`Number(null)===0`/`Number('')===0` 会放过 | 已改 D4/§3.1/§4.1：仅接受 `Array.isArray(raw) && raw.length===2` 且每项 number 或 `/^\d+$/` string、安全整数非负；补 `null`/`''`/`true`/长度≠2/对象负例。 |
| F8 | 低 | 测试覆盖缺口：探针漏 401/status 0、signOut 竞态写成「如可行」、proxy 直调缺 jti 防御无测试 | 已改 §3.6/§4.2/§4.4：探针四态（200/401/503/网络失败）；signOut 竞态必做（deferred fetch）；proxy 缺 jti 返回 0+warn 测试。 |
| F9 | 低 | 注释/描述陈旧未列入：admin.controller「三条路由」、admin-session-store 头注、admin.middleware.test「四枚」、session.ts onSessionKicked 注释 | 已入 §3.1/§3.2/§4.2（实现任务内同步更新注释/用例名/描述，消除双真源漂移）。 |

结论：F1/F2 两项高优先级已在修订版 spec 中处置（失败文案改正、管理写桶豁免决策落地）；F3–F9 已全部吸收到决策/设计/测试判据/文档范围；修订后进入实现计划。

### 代码审查记录（2026-12-31，独立 reviewer，范围 `0d723d8..HEAD`）

结论：**Critical 0 / Important 0**；Minor 4 项（M1–M4，均为注释/文档措辞，交付前已修）：M1 subscriber 头注载荷说明补 `logout`/`jti`；M2 旧 spec D4 第七批注记改为「仅 `POST /api/admin/logout` 路径额外注入」；M3 本 spec §5 路径/头安全改为缺 `X-Admin` 401、缺登出内部身份头 503/10007；M4 `admin-policy.ts` 头注补 P14/P15。处置与核实通过项详见实现计划「代码审查记录」。

**【2027-01-03 第十五批注记 · 设备解绑标记读取与清除审计】**`risk:unbind:{userId}` 读取改单段 Lua（`READ_UNBIND_MARKER_LUA`：get+pcall pttl；空串按旧语义、get/wrongtype/非串/畸形 ⇒ readFailed、pttl 失败 ⇒ deviceId+remainingTtlMs null+warn 含原因；无新键）；`unbind_clear` 审计 detail 增 `outcome`（INSERT attempted → DEL → 按 insertId UPDATE cleared/del_failed；UPDATE 失败/0 行/缺 insertId 只 warn 保留 attempted；INSERT 失败 500 不 DEL；服务端同请求回填 audit detail 为受控例外）；响应仍 200 `{ok:true}`、无标记 no-op/缺标记不 404/不删绑行/不改令牌/不 revokeAll 不变；滚动旧 pod 两跳/新 pod Lua 兼容。详见 `2027-01-03-batch15-refund-unknown-reconcile-unbind-audit-orphan-pending-design.md`。
