# 玩家账号安全闭环设计（2026-12-31）：修改密码 / 客服重置密码 / 会话吊销

> 上游背景：全玩法完备性收口（2026-12-30）与第三批风控加固之后，玩家账号安全仍缺三块：
> ① 已登录玩家不能修改密码；② 管理面有玩家列表/详情与风控处置，但没有“重置玩家密码”
> 端点/UI/审计（后台备注“玩家忘记密码走客服重置”只是文案）；③ 令牌白名单只有
> `session:{jti}`，没有按用户全量吊销能力，修改/重置密码无法踢掉全部旧会话。
>
> 流程：`docs/dev-process.md`（需求 → spec → 设计对抗审查 → plan → 计划对抗审查 → TDD →
> 代码审查 → 全量验证）。本批**不做增长体系、短信验证码、自助找回密码、申诉、注销**。

## 0. 方案对比与推荐

| 方案 | 内容 | 代价/风险 | 结论 |
|---|---|---|---|
| **A（推荐）：Redis 会话索引 + 单调会话版本 + 强制改密声明** | 每个用户在 Redis 维护 `session:user:{userId}`（SET 存 jti）与 `session:user:{userId}:ver`（整数版本）；JWT 增加 `ver`，可选 `mcp`（must-change）；`revokeAll` 用单段 Lua 删除索引内全部 `session:{jti}`、清索引、版本 +1。网关 HTTP/WS 校验白名单 + 版本；`mcp=true` 只放行改密/登出。`users` 表新增 `must_change_password`；客服重置生成一次性初始密码并要求首登改密，审计写 `risk_actions(action='password_reset')`。 | 改动面跨 user-service、api-gateway、admin UI、客户端；需新增 1 个迁移；需处理旧令牌无 `ver`/无索引兼容；需同步大量测试与静态闸。 | **采用**：同时满足“删除全部 jti”“旧遗留会话失效”“强制首登改密”“多实例安全”，且不新增配置键/协议错误码。 |
| B：仅用令牌版本（`ver`）不建索引 | `revokeAll` 只 `INCR version`；旧令牌因版本不匹配被网关/refresh 拒绝，但 `session:{jti}` 残留到 TTL。 | 实现更小，但未物理删除该用户全部会话键；后台/运维无法确认“已清空 jti”；旧索引缺失兼容仍要版本；`mcp` 仍要单独设计。 | 不采用：不满足任务对“删除全部 access/refresh jti”的明确要求，且残留键可被误判为在线/可恢复。 |
| C：`users` 表 `token_version` + 网关每请求查 DB | 版本落 MySQL，网关直连 DB 校验。 | 网关当前无 DB 依赖、只有 Redis；每请求 DB 点查放大延迟与故障面，破坏“网关只依赖 Redis”的架构边界。 | 不采用：越界改动大、可用性风险高。 |

推荐 A；无新增配置键、无新错误码、无新协议包字段；仅新增 1 个 user-service 迁移与 1 个客户端会话存储可选字段。

## 1. 范围

### 1.1 做

| 片 | 内容 |
|---|---|
| S1 会话吊销基础设施 | `auth/session-store.ts`（键拼法、版本读、原子 `REVOKE_ALL_SESSIONS_LUA`）；`TokenService` 签发写用户索引/版本声明、轮换校验版本并保留 `mcp`、单 jti 吊销同步清索引；`api-gateway` 的 `SessionGuard`/`JwtMiddleware`/`ProxyGateway` 校验版本与 `mcp` 门禁；旧令牌（无 `ver`/未入索引）通过版本号向后兼容 |
| S2 玩家修改密码 | 新增 `POST /api/users/me/password`（经网关，身份只取 `X-User-Id`，忽略 body/query 的 userId）；旧密码错误复用第三批再认证失败限流桶（5 次/15 分钟指数退避）；新密码策略统一为 6–64 字符；bcrypt 更新；清 `must_change_password`；吊销全部会话；清理登录/再认证失败计数与已签发 reauth 票据；成功后客户端要求重新登录 |
| S3 客服/管理面重置密码 | 新增 `POST /api/admin/users/:userId/reset-password`（super_admin \| operator）；`users.must_change_password` 迁移（`1799900000005-UserMustChangePassword`）；生成 12 位随机初始密码仅返回一次；更新哈希 + `must_change_password=1`；吊销全部会话；写 `risk_actions` 审计（`action='password_reset'`，detail 不含密码/哈希）；后台玩家详情新增「重置密码」按钮、二次确认、一次性密码展示与转交/首登改密提示；审计风控页签动作筛选补 `password_reset` |
| S4 客户端 | 设置弹层新增「修改密码」入口；新增 `ChangePasswordDialog.vue`（旧/新/确认、可见性切换、loading、错误人话）；登录页新增「忘记密码？」次级入口，展示客服重置指引（不伪造短信流程）；登录响应 `user.mustChangePassword` 驱动强制改密界面；会话本地存储持久化 `mustChangePassword`（可选字段，旧会话缺省 false）；修改成功后清本地会话并回登录页提示 |
| S5 文档与闸 | 更新 `docs/design.md`、`docs/ops/first-deploy.md`、`docs/client-protocol.md`；更新 `verify-admin-static`、`admin-players-probe`、客户端组件/流程/静态测试；不新增配置键，故无 protocol/config-service/admin 配置页签/probe SNAPSHOT/slice-20 种子变更 |

### 1.2 不做（并登记）

- 短信验证码、邮箱验证、自助找回密码、安全问题、账号申诉：无短信/外部通道，属产品扩展；登录页只做客服指引。
- 玩家账号注销/冻结自助、管理员改密记录详情页、密码历史/强度评分/黑名单。
- 新增错误码（复用 `BAD_PARAM`/`BAD_CREDENTIALS`/`RATE_LIMITED`/`FORBIDDEN`/`USER_NOT_FOUND`/`UPSTREAM_UNAVAILABLE`）或修改 protocol 包形状。
- 新增配置键、配置中心种子、admin CONFIG_IA/CONTROLS/NOTES、verify-admin-static 配置计数、admin-config-tabs-probe SNAPSHOT、conformance slice-20 种子（本批无配置键）。
- 清理设备绑定（改密/重置**不**自动解绑设备；换机仍需管理员解绑；见 D9）。
- 踢断已建立的 WS 连接：与现有登出/封禁同族，旧连接在下次握手/请求时失效；残余登记为已知边界。
- 真栈 conformance 运行（本机无 Docker；仅在权威轮覆盖既有 slice-06 登录/刷新/登出回归；不新增切片）。
- 管理后台管理员账号口令策略（admin account）与代理门户口令策略调整（沿用各自既有策略）。

## 2. 决策表

| # | 决策 | 理由/边界 |
|---|---|---|
| D1 | **玩家改密端点**：`POST /api/users/me/password`，网关显式路由转发 user-service；身份**只**取网关注入的 `X-User-Id`（用户服务控制器按 `records.controller` 先例读头，不挂 `JwtAuthGuard`）；请求体仅 `{ oldPassword, newPassword }`；任何 body/query 里的 `userId`/`phone` 忽略且不落日志；新控制器 `AccountSecurityController` 注册在 `UsersModule`（真容器可见），管理端点同模块 `AdminUsersController` 增加 `POST admin/users/:userId/reset-password`。成功返回 `{ code:0, data:{ relogin:true } }` | 网关不转发 `Authorization`（除 reauth），沿用下游信任模型；伪造 userId 无入口；显式注册避免真容器 404；响应与代理改密先例一致 |
| D2 | **密码策略统一 6–64 字符**（无字符组合/空白规则；按 JS 字符串长度）：新增共享常量 `PASSWORD_MIN_LENGTH=6`/`PASSWORD_MAX_LENGTH=64`（user-service 内）；`RegisterDto.password` 增 `@MaxLength(64)`，改密/重置服务侧同口径校验；错误码 `BAD_PARAM(400)`，文案：新密码“新密码长度须为 6–64 字符”、旧密码缺失“旧密码不能为空”、新密码缺失“新密码不能为空”、非字符串同文案；重置生成的 12 位 base64url 天然满足。允许新密码等于旧密码（不额外发明产品规则，文档注明） | 与注册现有 `MinLength(6)` 对齐并补齐上界，避免“改密可设 1000 字符”绕过注册策略；不增加复杂度/字符集限制以免锁死存量用户；文案供客户端直接展示 |
| D3 | **旧密码错误限流复用再认证桶**：`AccountSecurityService.changePassword` 在查库前 `assertNotRateLimited(authReauthLockKey(userId))`；旧密码不匹配时 `recordAuthFailure(authReauthKey/ LockKey)` 后抛 `BAD_CREDENTIALS(401, '旧密码错误')`；成功则清 `authLoginKey(phone)`/`authLoginLockKey(phone)` 与 reauth 两键。新密码格式错误先于限流/查库（400 不计失败）；Redis 异常只 warn 并 fail-open（沿用第三批）；锁命中返回 `RATE_LIMITED(429, '尝试次数过多，请稍后再试')` 且不查库不比对密码 | 与再认证共享同一“敏感密码验证”桶：不能靠改密端点绕过再认证锁，反之亦然；登录桶按手机号独立；格式校验失败不计失败避免运营误填锁号；复用现有 Lua/退避常量（15 分钟窗口、5 次、60s×2 封顶 15 分钟） |
| D4 | **会话索引与版本**：`session-store.ts` 唯一定义 `session:user:{userId}`（SET，成员=jti）与 `session:user:{userId}:ver`（INT，缺省 0）；`issuePair` 先读当前版本，JWT 载荷增 `ver`（number）与可选 `mcp:true`，写两张 `session:{jti}` 后 `SADD` 索引并 `EXPIRE` 7 天（`REFRESH_TOKEN_TTL_SECONDS`）；`rotate` 校验 `(claims.ver ?? 0) === 当前版本`（不等即按 `TOKEN_EXPIRED` 拒绝并清旧白名单），原子 `DEL` 旧 refresh 成功后再签发**同一版本**的新对并保留 `mcp`、`SREM` 旧 jti；`revoke(jti, userId?)` DEL 白名单并尽力 SREM；`revokeAll` 执行单段 Lua：`SMEMBERS` → 逐个 `DEL session:{jti}` → `DEL` 索引 → `INCR` 版本键，返回删除数/新版本。网关 `SessionGuard.isActive(jti, userId, ver=0)` 先查白名单，再比对版本键（缺省 0）；HTTP/WS 握手都传 `sub` 与 `claims.ver ?? 0`；版本不匹配统一按 `TOKEN_EXPIRED(10004)` 拒绝（不泄露原因）。索引 TTL 每次签发/轮换续期；版本键常驻（每用户一个整数键）。索引丢失/过期时版本校验仍能吊销所有旧令牌（残余仅白名单键自然过期） | 原子 Lua 消除“删索引/签发并发”竞态，多实例共享 Redis 安全；版本号解决历史无索引会话（旧令牌 `ver` 缺省 0，首次吊销后版本 ≥1 即全部失效）；`EXPIRE` 与 refresh 同生命周期，避免索引无限增长；版本键无 TTL 是刻意（跨长期未登录用户仍能保留吊销能力），规模=用户数；`rotate` 保留同一版本避免与吊销竞态后“复活”会话；旧 access token 轮换后仍按既有语义保留至过期（未被本次改动改变） |
| D5 | **强制首登改密（`must_change_password` + `mcp`）**：迁移 `1799900000005-UserMustChangePassword`（类名 `UserMustChangePassword1799900000005`）给 `users` 加 `must_change_password tinyint(1) NOT NULL DEFAULT 0`（down 删列）；`UserEntity` 增字段；`AuthResult.user` 增 `mustChangePassword: boolean`（注册恒 false；登录读行；旧缓存无字段按 false）。`AuthService.issue` 在 `mcp=true` 时签发含 `mcp:true` 的 access/refresh；`refresh` 轮换保留 `mcp`；`changePassword` 更新哈希时置 `must_change_password=0` 并吊销全部会话；`resetPassword` 置 1 并吊销全部会话。网关 HTTP：`mcp=true` 时仅放行 `POST /api/users/me/password` 与 `POST /api/auth/logout`（`/api/auth/refresh` 公开路径不受限，但保留 `mcp`），其余已认证路径返回 `403 + FORBIDDEN(10003)`，文案“首次登录请先修改密码”；WS 握手在 session 校验后 `mcp=true` 同样拒绝（`FORBIDDEN`）。`/api/auth/reauth`、房间/匹配/配置/记录/钱包/支付/WS 在改密前全部被网关拦截；直接打下游受 `X-Internal-Token` 与网关注入约束不可达 | 服务端强制而非仅前端隐藏：老客户端/改包无法拿临时密码进入游戏、WS、支付或再认证；`mcp` 在令牌里而非每次请求查 DB，不增加网关依赖；重置先吊销全部旧会话，只可能由新登录产生 `mcp=true` 令牌；改密成功清 DB 标志并吊销全部会话，重新登录得到无 `mcp` 令牌；如未来需要“保留当前会话”必须另案设计并处理标志清除竞态 |
| D6 | **客服/管理面重置**：`POST /api/admin/users/:userId/reset-password`；网关路由编码 `:userId` 转发 user-service；policy 新增 P14（`POST` 前缀 `/api/admin/users/` + 固定后缀 `/reset-password` + 非空 userId 段 ⇒ `super_admin \| operator`，置于 P9 之前；`X-Admin`/`X-Admin-Actor` 由既有 guard 强制）；userId 长度 1–36（400 BAD_PARAM 且零 IO）；用户不存在 404 + `USER_NOT_FOUND(11004)`；成功生成 `randomBytes(9).toString('base64url')`（12 字符）初始密码，bcrypt(salt=10) 更新 `password_hash` + `must_change_password=1`，同事务写 `risk_actions(user_id, action='password_reset', actor, reason=NULL, review_id=NULL, detail=JSON{mustChangePassword:true,sessionsRevoked:true})`（`json` 列存 JSON 串），commit 后 `revokeAll` + 清楚失败桶/reauth 票据，返回 `{ code:0, data:{ password } }` 仅此一次；不记录/不审计密码或哈希；允许对 banned 玩家重置密码（不改变封禁状态）；不自动解绑设备 | 复用代理重置先例（一次性明文仅返回一次 + 强制改密）与风控审计表（`risk_actions` 已有 `device_unbind` 非队列审计先例；`action varchar(16)` 容得下 `password_reset`）；角色与玩家管理/风控处置一致；不新增审计表/迁移列；不把密码写入日志/审计/响应第二次；超管/运营都能做客服重置 |
| D7 | **客户端交互**：REST 新增 `changePassword(oldPassword,newPassword)`（`authedRequest` POST `/users/me/password`；10004 重放安全：改密成功会吊销全部会话，若首次其实成功随后重放旧密码将失败 → 返回 10004/401；客户端将成功响应优先，不自动重复改密）；`AuthUser` 增 `mustChangePassword?: boolean`；auth store 增 `mustChangePassword` 状态并持久化到 `StoredSession`（可选字段，旧会话缺省 false；`clearSession` 清除）；`applySession` 若 `mustChangePassword=true` 保持 `page='login'` 不跳大厅，`hydrate` 同样保持登录页；`changePassword` store action 成功调用 `clearLocalSession('密码已修改，请重新登录')`（销毁 WS、清存储、回登录页）；错误按码映射为人话（11002 用服务端“旧密码错误”，429 固定“尝试次数过多，请稍后再试”，10001 用服务端文案，10004 登录失效，10007 网络/服务不可用）。`ChangePasswordDialog.vue`（哑/受控表单 + store 调用）：旧密码/新密码/确认密码、各字段显示隐藏切换、长度 6–64 与两次一致的客户端预检（服务端仍权威）、loading 禁用、错误文案；`forced` 模式隐藏关闭按钮并显示“首次登录请先修改密码”。`SettingsDialog` 增「修改密码」入口，注销/游戏页宿主打开弹层；登录页增「忘记密码？」次级链接，展开客服重置指引（无短信/验证码/表单提交）；登录页在 `auth.loggedIn && auth.mustChangePassword` 时渲染强制改密弹层/界面（不启动游戏会话重建）；登录后 `mustChangePassword` 为 false 才 `restartGameSession()` | 与代理门户“登录响应 mustChangePassword → 改密页”先例一致；服务端 `mcp` 门禁保证即使老客户端忽略字段也无法操作；改密后全部会话吊销，客户端必须重新登录（不保留当前会话）；错误人话不暴露技术串；无短信不伪造流程；可见性切换只改 input type |
| D8 | **数据库/配置/协议边界**：仅新增 user-service 迁移 `1799900000005-UserMustChangePassword.ts`（13 位时间戳后缀，down 对称 `ALTER TABLE users DROP COLUMN must_change_password`；`migration.test.ts` 补 up/down/类名/唯一性断言）；不新增配置键，不触碰 protocol `CONFIG_KEYS`/errors/client types 包（`mustChangePassword` 是用户服务登录响应字段，客户端 `rest.ts` 类型同步）；不改 admin CONFIG_IA/CONTROLS/NOTES/probe SNAPSHOT/verify-admin-static 配置计数/conformance slice-20 种子；不改现有 `risk_actions` 历史迁移文本（新动作在服务代码/文档登记）；`riskActionsTotal` 指标不新增 `password_reset` 系列（非风控处置动作，避免看板分母漂移） | 最小变更面；不触碰 222 键计数闸；迁移时序排在现有 1799900000004 之后；协议包无 auth 类型，登录响应形状由 user-service+client 同仓定义 |
| D9 | **兼容与残余**：`must_change_password` 不清理设备绑定；改密/重置后登录仍过设备闸（同设备放行，异设备 11005，需管理员另行解绑）；`logout` 只删当前 access/refresh jti 与索引成员，不影响其他会话；`refresh` 轮换保留 `ver`/`mcp`，被吊销版本或已删 jti ⇒ `10004`；已建立 WS 连接不主动踢断（与登出同族，下次握手/HTTP 被拒；游戏内旧连接残余窗口登记）；改密/重置先写 DB 再 `revokeAll`，若 Redis 在提交后故障则接口返回 503/`UPSTREAM_UNAVAILABLE` 并记录错误（密码已更新但会话撤销未完成；Redis 故障期间网关会话校验 fail-closed 503，恢复后管理员可重试重置/用户可重新登录；残余登记）；`reauth` 票据清理用 `SCAN reauth:{userId}:*` 尽力删除（失败仅 warn；会话已吊销+票据 5 分钟 TTL，不可单独使用）；旧令牌无 `ver` 按 0；旧令牌未入索引在首次 `revokeAll` 后因版本不匹配失效；索引 TTL 7 天，超期/丢失时旧 jti 仍由版本兜底吊销；`ver` 键常驻内存规模=用户数；强制改密令牌在客户端异常崩溃后重开：本地 `mustChangePassword` 持久化可恢复强制页；若本地被清，服务端仍以 `mcp` 拒绝业务请求 | 明确残余与兼容策略；不把设备绑定与改密耦合（避免盗号者通过改密绕设备绑定，或误清正常绑定）；不新增 DB 事务跨 Redis 分布式事务，承认故障窗口并 fail-closed |

## 3. 实现设计

### 3.1 会话基础设施（user-service + api-gateway）

- `packages/user-service/src/auth/session-store.ts`（新，纯函数/常量，无 Nest 依赖）：
  - `sessionKey(jti)` -> `session:{jti}`（现文件迁移/再导出）
  - `sessionIndexKey(userId)` -> `session:user:{userId}`
  - `sessionVersionKey(userId)` -> `session:user:{userId}:ver`
  - `SESSION_INDEX_TTL_SECONDS = REFRESH_TOKEN_TTL_SECONDS`（或独立 7d 常量，避免循环导入可本地定义 `7 * 24 * 60 * 60`）
  - `REVOKE_ALL_SESSIONS_LUA`：
    ```lua
    local members = redis.call('SMEMBERS', KEYS[1])
    local prefix = ARGV[1]
    for i = 1, #members do
      redis.call('DEL', prefix .. members[i])
    end
    redis.call('DEL', KEYS[1])
    local ver = redis.call('INCR', KEYS[2])
    return { #members, ver }
    ```
    `KEYS[1]=sessionIndexKey(userId), KEYS[2]=sessionVersionKey(userId), ARGV[1]='session:'`
  - `readSessionVersion(redis, userId): Promise<number>`（`get`；null/非法按 0；解析 `Number.parseInt`/Number 且整数≥0）
  - `revokeAllSessions(redis, userId): Promise<{ removed: number; version: number }>`（`eval(REVOKE_ALL_SESSIONS_LUA, 2, indexKey, versionKey, 'session:')`；解析返回数组/数字，防御 fake/驱动形态）
  - `isSessionVersionCurrent(redis, userId, ver)` helper
- `TokenService`：
  - `issuePair(user: {id; phone; mustChangePassword?: boolean; expectedVersion?: number})`：`issuePair` 现读版本；`rotate` 用 `issuePairAtVersion(user, claims.ver ?? 0, mcp)` 且先验证当前版本等于 claims.ver，防止吊销竞态。签名载荷 `{sub, phone, jti, typ, ver, ...(mcp ? {mcp:true}: {})}`。
  - 签发后 `set session:{access.jti}`/`set session:{refresh.jti}` + `sadd(indexKey, access.jti, refresh.jti)` + `expire(indexKey, 7d)`；顺序：set 两键 → sadd → expire；`sadd/expire` 失败时抛出（会话未完整建立）。
  - `rotate` 成功占用旧 jti 后 `srem(indexKey, claims.jti)`（失败忽略/不影响已占用；可 await best-effort），旧 access jti 不动（既有语义）。
  - `revoke(jti, userId?)`：del session key；若 userId 提供则 best-effort `srem(indexKey, jti)`。
  - `revokeAll(userId)`：调用 `revokeAllSessions`。
  - `verify` 返回 claims 含可选 `ver/mcp`（类型 `TokenClaims` 增 `ver?: number; mcp?: boolean`）。
- `AuthService`：
  - `issue(user)` 传 `mustChangePassword`（helper 兼容 boolean/number 1）。
  - `register` 返回 `user.mustChangePassword:false`。
  - `login` 返回 `user.mustChangePassword`。
  - `refresh` 继续调用 `tokens.rotate`（已含版本/mcp 逻辑）。
  - `logout(accessJti, refreshToken?, userId?)`：access `tokens.revoke(accessJti, userId)`；refresh verify 后 `tokens.revoke(refreshJti, claims.sub)`；catch 同现状。
  - 提取/复用失败限流 helper 到 `auth/auth-rate-limit.ts`（值导出并在 `auth.service.ts` re-export 既有常量/函数/Lua，保持现有测试 import 面不破）：`assertNotRateLimited(redis, lockKey, label, logger)`, `recordAuthFailure(redis, failKey, lockKey, label, logger)`, `clearAuthFailures(redis, failKey, lockKey, label, logger)`；AuthService 的私有方法委托它们。注意 `user-service` 的 `AuthService` 现有构造器签名不变。
- `api-gateway`：
  - `session.guard.ts`：`sessionKey` 保留；新增 `sessionVersionKey(userId)`；`isActive(jti, userId?, ver?)`：`exists(sessionKey)` false -> false；若 `userId` 定义则 `get(versionKey)`，比较 `(ver ?? 0) === (Number(raw ?? 0) || 0)`；Redis 异常上抛。
  - `jwt.middleware.ts`：`AccessPayload` 增 `ver?: number; mcp?: boolean`；调用 `session.isActive(payload.jti, payload.sub, payload.ver ?? 0)`；通过 session 后 `if (payload.mcp === true && !isMustChangeAllowedPath(path)) throw new CodedForbidden(ErrCode.FORBIDDEN, '首次登录请先修改密码')`。`isMustChangeAllowedPath` 放 `public-paths.ts`（精确匹配 `POST` 路径由调用方只需 path 判定：`/api/users/me/password`、`/api/auth/logout`；大小写/尾斜杠策略：Express 不区分大小写，安全起见 `path.toLowerCase()` 精确比较，不带 query；尾斜杠不额外放行）。
  - `proxy.gateway.ts` `verifyClient`：payload 增 `ver/mcp`；`session.isActive(payload.jti, payload.sub, payload.ver ?? 0)`；通过后若 `payload.mcp === true` 拒绝握手 `FORBIDDEN` '首次登录请先修改密码'（放在 banned/device 检查之前或之后均可，放在 session 后、banned 前，避免强制改密令牌探测封禁状态；测试钉顺序）。
  - `gateway.controller.ts`：新增 `POST users/me/password` 转发 `/api/users/me/password`（body 透传、`@HttpCode(200)`、`headersOf(req)`，不转发 Authorization）；在 `admin/users/:userId` 详情后加 `POST admin/users/:userId/reset-password` 转发 user-service 编码后的 `:/userId/reset-password`（body 传 `null`、`@HttpCode(200)`、`headersOf(req)`）。
- 兼容说明：网关现有 `session.isActive` mock 单测更新断言参数；旧 JWT 无 `ver` => 0；旧 `SessionGuard` 单参数调用仍工作（userId 未传跳过版本读）。`AuthService.test` 的 fakeRedis 补 `sadd/srem/expire/get` 与 `REVOKE_ALL_SESSIONS_LUA`/register 锁脚本分派；`token.service.test` fakeRedis 同等扩展。`auth.controller.test` 的 hand server 路由可增加 logout/change 验证（若新控制器另外测）。

### 3.2 玩家修改密码（user-service + 网关）

- `packages/user-service/src/users/account-security.service.ts`（提供者注册在 `UsersModule`）：
  - 依赖 `UsersRepository`、`@Inject(REDIS) redis`、`@Inject(DataSource) dataSource`、`Logger`；`changePassword(userId, oldPassword, newPassword)`：
    1. 校验 `newPassword` 为字符串且 6–64（`validateNewPassword`），oldPassword 非空字符串；失败 `BAD_PARAM` 400（不计失败、不查库）。
    2. `assertNotRateLimited(redis, authReauthLockKey(userId), 'change-password', logger)` → 429。
    3. `usersRepo.findById(userId)`；无 ⇒ `USER_NOT_FOUND(404, '用户不存在')`。
    4. `bcrypt.compare(oldPassword, user.passwordHash)`；false ⇒ `recordAuthFailure(redis, authReauthKey(userId), authReauthLockKey(userId), 'change-password', logger)` 后 `BAD_CREDENTIALS(401, '旧密码错误')`。
    5. 先 `clearAuthFailures`? 成功时再清；`hash = await bcrypt.hash(newPassword, 10)`；`usersRepo.update(userId, { passwordHash: hash, mustChangePassword: false })`（TypeORM 实体列；若驱动返回 number，写 0/1 需统一；仓储 update 接受部分实体字段，用 `mustChangePassword: false` 与实体 boolean 映射）。
    6. `tokens`? AccountSecurityService 用 `revokeAllSessions(redis, userId)`（纯函数）——若失败重试 1 次后抛 `DomainError(UPSTREAM_UNAVAILABLE, '服务暂时不可用，请稍后重试')`（记录 error；密码已更新，客户端需重新登录；残余见 D9）。
    7. 清理：`clearAuthFailures` 登录桶（user.phone）与 reauth 桶（已清）；`revokeReauthTickets(redis,userId)` best-effort（`scan` MATCH `reauth:{userId}:*` COUNT 100，分批 `del`；失败只 warn；fakeRedis 需支持或测试注入）。
    8. 返回 `{ relogin: true }`。
  - `resetPassword(userId, actor)`：
    1. 生成 `initialPassword = randomBytes(9).toString('base64url')`；`hash = await bcrypt.hash(initialPassword, 10)`。
    2. `dataSource.transaction`：`SELECT id, phone, password_hash, status, must_change_password FROM users WHERE id = ? FOR UPDATE`（SQL 常量导出供测试钉）；无行 ⇒ `USER_NOT_FOUND(404, '未找到该用户')`；`UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?`；`INSERT INTO risk_actions (user_id, action, actor, reason, review_id, detail) VALUES (?, 'password_reset', ?, NULL, NULL, ?)`，detail `JSON.stringify({ mustChangePassword: true, sessionsRevoked: true })`；返回 `{ id, phone, status }`。
    3. commit 后 `revokeAllSessions`（失败重试 1 次后抛 UPSTREAM_UNAVAILABLE，同 D9）；清登录桶（phone）与 reauth 桶；清理 reauth 票据 best-effort；返回 `{ password: initialPassword }`。
  - `revokeReauthTickets` 扫描模式需转义 userId（userId 是 UUID/长度限制，但仍用 `reauth:${userId}:*`；如果有 glob 特殊字符会被当模式？userId 校验长度 1–36 可含 `*`；为安全使用 `SCAN MATCH reauth:{escapedUserId}:*` 转义 `\*?[]`。实现小 helper `escapeRedisGlob`，测试覆盖 `*`。Admin 传入 userId 可含特殊字符；防误删其他用户票据）。
- 新控制器 `packages/user-service/src/users/account-security.controller.ts`：
  - `@Controller('users/me')`（无 class guard；依赖全局 internal-token 中间件 + 网关注入 `X-User-Id`）。
  - `@Post('password') @HttpCode(200)`：读取 `@Headers('x-user-id') userId`；缺失/空 ⇒ `UNAUTHENTICATED(401, 'X-User-Id header is required')`；校验 body 为对象且 `oldPassword`/`newPassword` 为字符串（类型错误 ⇒ `BAD_PARAM` 400，文案同 D2）；调用 service；catch `DomainError` -> `toHttpException`；返回 `{ code: ErrCode.OK, data: { relogin: true } }`。忽略 body 其他字段。**不要**读取 body.userId。
  - 注册到 `UsersModule.controllers`，并添加 provider `AccountSecurityService`（导出如测试需要可直接 new）。
- `AdminUsersController` 增加 `@Post(':userId/reset-password') @HttpCode(200)`：`@Req() req: AdminRequest`（`XAdminGuard` 已对写方法强制 actor），`@Param userId` 长度校验 1–36（400 文案 `userId 非法：长度须为 1–36`），`const actor = adminActorOf(req)`，调用 `accountSecurity.resetPassword(userId, actor)`，catch `DomainError` -> `toHttpException`；成功 `{ code: ErrCode.OK, data: { password } }`。构造器新增 `accountSecurity: AccountSecurityService`（现有测试需补 provider/直接 new 参数；更新测试夹具）。
  - `admin/users/lookup` 声明顺序保持先于 `:userId`；`POST :userId/reset-password` 与 `GET :userId` 方法不同，无冲突。

### 3.3 管理面网关 policy 与路由

- `admin-policy.ts`：新增 `ADMIN_USERS_SUBPATH_PREFIX = '/api/admin/users/'` 与 `RESET_PASSWORD_SUFFIX = '/reset-password'`；P14：`method === 'POST' && isPayActionPath(p, ADMIN_USERS_SUBPATH_PREFIX, RESET_PASSWORD_SUFFIX)` ⇒ `allows('super_admin','operator')`。放在 P9 之前（可紧跟 P-r4/P-r5 前面，或右侧玩家管理组之后）；确保 `GET` 同路径仍走 P8（不改变读面）；`POST /api/admin/users/u1/reset-password/extra` 不中；裸 `/api/admin/users/reset-password` 不中（非空段校验）；大小写折叠沿用 `p`。
- `gateway.controller.ts`：`@Post('admin/users/:userId/reset-password')` 转发 user-service `/api/admin/users/${encodeURIComponent(userId)}/reset-password`；`@HttpCode(200)`；`headersOf(req)` 转 `admin`/`adminActor`/`adminRole`/`internalToken`/trace。
- 网关测试：`admin-policy.test.ts` 增 P14 角色矩阵（SA/operator true；finance/viewer false；尾斜杠归一；大小写；形状门槛：无 userId/多余尾段/错误方法落 P9；不误伤 GET `/api/admin/users/:id`）；`gateway.controller.test.ts` 增 reset 路由转发+编码+identity headers、POST `/api/users/me/password` 转发（body、不带 Authorization、x-user-id 转出）、真 app 路由登记（`/api/admin/users/u1/reset-password`、`/api/users/me/password`）、mcp 门禁（JwtMiddleware +真 app）与版本校验（SessionGuard 单元 + JwtMiddleware/WS mock 断言参数）。`admin.middleware.test.ts` 若需可加 policy 通过用例（可选，由 policy 单测覆盖）。

### 3.4 迁移与实体

- `packages/user-service/src/migrations/1799900000005-UserMustChangePassword.ts`：
  ```ts
  import type { MigrationInterface, QueryRunner } from 'typeorm';
  export class UserMustChangePassword1799900000005 implements MigrationInterface {
    name = 'UserMustChangePassword1799900000005';
    async up(q) { await q.query('ALTER TABLE `users` ADD COLUMN `must_change_password` tinyint(1) NOT NULL DEFAULT 0'); }
    async down(q) { await q.query('ALTER TABLE `users` DROP COLUMN `must_change_password`'); }
  }
  ```
  注释说明首次登录强制改密标志、默认 0（存量无误伤）、down 对称、时间戳晚于 1799900000004。
- `UserEntity` 增 `@Column({ type: 'boolean', default: false }) mustChangePassword!: boolean;`（或 `tinyint` 映射；TypeORM mysql 对 tinyint(1) 默认按 number，需测试/归一 helper；建议 `type: 'tinyint', width: 1, default: 0` + helper `Number(v)===1`，或 `type: 'boolean'` 在 MySQL 会映射 tinyint(1)。选择 `boolean` 与代理/现有习惯？user-service 现有实体只有 string/date；用 `@Column({ type: 'boolean', default: false })` 并在 service 用 `const mustChange = user.mustChangePassword === true || Number(user.mustChangePassword) === 1` 兼容 fake/number。迁移用 `tinyint(1)` 匹配 agent 先例。）
- `migration.test.ts`：导入新迁移，断言类名/name/时间戳 > 1799900000004、up/down 精确 SQL、全迁移目录唯一类名/时间戳（若已有门禁则补入清单）；既有 users 7 列断言保持只针对 InitialUsers 不变（新迁移单独断言列）。
- 新增 migration 会使 `migrationsRunning` 在真库自动执行；无 config-service 迁移。

### 3.5 客户端实现

- `apps/client/src/net/rest.ts`：
  - `AuthUser` 增 `mustChangePassword?: boolean`。
  - `export function changePassword(oldPassword: string, newPassword: string): Promise<RestResponse<{ relogin: true }>> { return authedRequest('POST', '/users/me/password', { oldPassword, newPassword }); }`
  - 注意 `authedRequest` 收到 10004 会先 refresh 重试；改密成功会吊销全部会话，若响应丢失导致重试，重放会因密码已变失败并返回 10004/401；服务端无法幂等识别改密请求（无 requestId）——残余登记或客户端对改密请求应避免自动重放？`authedRequest` always retries on 10004 before seeing success; the first response success returns immediately so no retry. Only if server returned 10004 (e.g., token expired before update) it refreshes and retries; that's safe (first request didn't execute because gateway rejected). If network response lost, client sees network failure, not 10004, so no auto replay. Good. Document in code comment.
- `apps/client/src/net/storage.ts`：`StoredSession` 增 `mustChangePassword?: boolean`；`KEYS.mustChangePassword='ftl.mustChangePassword'`；`saveSession` 写入 `'1'` 或 `''`；`loadSession` 返回 `mustChangePassword: readString(...) === '1'`；`clearSession` remove。
- `apps/client/src/stores/auth.ts`：
  - state `mustChangePassword: false as boolean`。
  - `hydrate`: `this.mustChangePassword = stored.mustChangePassword === true;` `this.page = this.mustChangePassword ? 'login' : 'lobby';` (loggedIn true).
  - `applySession`: set from `result.user.mustChangePassword === true`; saveSession include; `if (this.mustChangePassword) { this.page = 'login'; /* 不重启/跳大厅 */ } else this.navigate('lobby')`. Careful `loggedIn = true` and page remains previous `'login'`; call `this.page='login'` without sync? login page is current; use `this.page='login'` directly or `navigate('login')` (would reLaunch but already login). Using `navigate('login')` maybe okay but could trigger page stack; better if page already login set; tests expect navigate? Existing tests for applySession likely expect `navigate('lobby')` called? Let's inspect auth-ui-wiring tests. We'll adapt carefully.
  - `clearLocalSession` reset `mustChangePassword=false`.
  - `changePassword(oldPassword,newPassword): Promise<{ok:boolean; message?:string}>` or `Promise<boolean>` with `this.error` message. Component can read `auth.error`. Steps: `this.error=''`; `const res = await rest.changePassword(...)`; if `res.code===0` → `this.clearLocalSession('密码已修改，请重新登录')`; return true. Else map message: if `res.code===11002` use `res.message || '旧密码错误'`; if 10006/429 use '尝试次数过多，请稍后再试'; if 10004/10002/10005 use `authErrorMessage(res.code,'修改密码')`; if 10007 use '服务暂时不可用，请稍后重试'; if 10001 use `res.message || '请检查填写的内容'`; else `res.message || '修改密码失败，请稍后重试'`; set `this.error=message`; return false. Catch network → `this.error='修改密码失败，请稍后重试'`, reportError. Avoid raw errors. Note `rest.changePassword` returns `RestResponse`; if code 0 with no data still success.
  - `applySession` tests: existing tests likely assert `auth.page === 'lobby'` and saveSession shape exact. `saveSession` adding key may change `loadSession` expectation at auth-ui-wiring:1035 exact object; we'll update tests? Requirement says after changes update tests; existing tests may fail. We can set `mustChangePassword: false` in loadSession always, making exact object gain field; test at 1035 needs update. That's acceptable but we should inspect. Alternatively make StoredSession `mustChangePassword` optional and only include when true? loadSession returning object with field when false would break; tests can be updated. We'll update existing expectation. Prefer consistent boolean field.
- `apps/client/src/net/token-refresh.ts`: refresh response may include `user`? No, refresh returns pair only; mcp preserved in JWT server-side; client doesn't need update flag. `ensureFreshAccessToken` writes tokens; storage saveSession preserves fields? Inspect rotateRefreshToken saveSession calls; likely reuses stored session. Check later. If it constructs new StoredSession without mustChangePassword, could lose flag. Search `saveSession(` in token-refresh.<｜end▁of▁thinking｜>

<｜｜DSML｜｜ calls>
<｜｜DSML｜｜ invoke name="Bash">
<｜｜DSML｜｜ parameter name="command" string="true">grep -n "saveSession\|StoredSession" apps/client/src/net/token-refresh.ts | head -40; sed -n '240,420p' apps/client/src/net/token-refresh.ts
### 3.6 客户端表单与入口（续）

- `apps/client/src/components/ChangePasswordDialog.vue`（新）：
  - props：`{ forced?: boolean }`；emits：`close`、`success`。
  - 表单字段：旧密码 `old`、新密码 `new`、确认新密码 `confirm`；每个字段右侧按钮切换 `type`（`password`/`text`），`aria-label` 清晰；仅改 input type，不改值。
  - 提交校验（客户端预检，服务端权威）：三个字段非空；新密码长度 6–64；新密码与确认一致；不通过在当前弹层显示人话。
  - 提交中 `busy=true`：按钮禁用、文案“提交中…”；防双击。调用 `auth.changePassword(old,new)`；成功 `emit('success')`（`auth.changePassword` 已清本地会话并回登录页）；失败显示 `auth.error`（store 已归一）。
  - `forced=true`：标题“首次登录请先修改密码”，隐藏关闭按钮（或关闭按钮仅 `forced=false`），提示“请先设置新密码，完成后重新登录”；不显示旧密码？仍需要旧密码（临时初始密码）作为旧密码校验。
  - 样式复用 token/现有 dialog 风格，无裸 hex/1px（遵守 client 源码闸）；不新增时钟（无 setTimeout/setInterval）。
- `SettingsDialog.vue`：在设置面板底部/协议链接旁增加一个按钮（如 `.settings__password`，`textContent` 由模板给出“修改密码”），点击 emit `openChangePassword`；不得影响既有 `.settings__switch`×3、`.settings__step`×2、`.settings__link`×2 测试锚点。
- `apps/client/src/pages/lobby/lobby.vue` 与 `pages/game/game.vue`：引入 `ChangePasswordDialog`；`changePasswordOpen = ref(false)`；`SettingsDialog @open-change-password="openChangePassword"`（关闭设置并打开改密弹层）；模板渲染 `ChangePasswordDialog v-if="changePasswordOpen" @close="changePasswordOpen=false" @success="changePasswordOpen=false"`。`game.vue` 已有 `auth` store 可直接用（组件自身读 store 时无需宿主额外接线）。
- `apps/client/src/pages/login/login.vue`：
  - 忘记密码：在密码字段下或主按钮上方加次级链接按钮 `.login__forgot`（不放进 `.login__actions`，保持动作区唯一主按钮测试）；点击切换 `forgotOpen`，展示客服重置指引（文字：如“忘记密码请联系客服重置；重置后会获得一次性初始密码，首次登录需先修改密码”），可再次点击收起；不渲染短信验证码/手机号表单；不改变 `.login__field input` 默认 2 个的登录态锚点。
  - 强制改密：当 `auth.loggedIn && auth.mustChangePassword` 时，登录面板/页面渲染 `<ChangePasswordDialog forced @success="..."/>` 并隐藏登录/注册表单（或弹出遮罩）；此时提交登录后的 `submit()` 不调用 `restartGameSession()`（避免 WS 以 `mcp` 令牌握手被拒）；强制改密成功由 store 清会话回登录表单，`auth.error` 展示“密码已修改，请重新登录”。`watch(auth.error)` 已负责任务提示，强制页可复用。
  - 登录成功且 `mustChangePassword=false` 保持现有 `recordConsent` + `restartGameSession()`。

## 4. 测试判据

### 4.1 会话基础设施与网关

- `token.service.test.ts`：fakeRedis 扩展（get/sadd/srem/expire/eval/scan 等）；断言 issuePair 写两枚 `session:{jti}` + 索引成员 + 7d TTL + 版本声明 `ver=0`；`revokeAll` 删除全部索引内 jti、清索引、版本 +1（并验证旧 access/refresh `isActive` 版本不匹配/无白名单）；`rotate` 版本不匹配返回 `TOKEN_EXPIRED` 不发新对、保留 `mcp`、旧 refresh 重放失败、并发只一胜；`revoke(jti,userId)` 清索引成员；旧令牌无 `ver` 视为 0；旧无索引会话在版本 +1 后被网关/rotate 拒绝。
- `session.guard.test.ts`：单参数旧调用仍工作；带 userId/ver 时版本比较（缺省 0 / 相等 / 不等 / Redis get 失败上抛）；新增版本键形状断言。
- `jwt.middleware.test.ts`：调用参数含 `sub` 与 `ver ?? 0`；`mcp=true` 对 `/api/rooms`、`/api/pay/...`、`/api/auth/reauth`、`/api/config` 等返回 403 + 10003 且不转发；放行 `POST /api/users/me/password` 与 `POST /api/auth/logout`；非 mcp 旧令牌行为不变；版本不匹配（mock session false）仍 10004；Redis 故障 503。
- `proxy.gateway.test.ts`（WS 握手）：`isActive` 参数含 `sub`/`ver`；`mcp=true` 握手拒绝（FORBIDDEN，断开、不转发下游）；普通旧令牌无 ver 放行；版本不匹配/白名单缺失仍 10004。
- `auth.service.test.ts`：登录/注册/refresh 返回 `user.mustChangePassword`（注册 false；登录行 1 ⇒ true 且令牌带 `mcp`；refresh 保留 `mcp`）；成功登录清桶等既有回归全绿；`logout` 索引清理（可可选）；`mustChangePassword` number/boolean 兼容。

### 4.2 玩家改密

- `account-security.service.test.ts`（新）：纯服务测试（fake repo/redis/dataSource）：
  - 成功：旧密码正确 + 新密码合法 ⇒ bcrypt 新 hash 落库、`must_change_password=0`、`revokeAll` 被调（Lua 生效/版本 +1）、登录/reauth 失败桶清、reauth 票据扫描删除、返回 relogin；旧 token 的 `isActive`/rotate 失败。
  - 旧密码错误：`BAD_CREDENTIALS(11002)`，失败计数 +1（reauth 桶），不更新库、不吊销；5 次后第 6 次（即使密码正确）`RATE_LIMITED(10006)` 且不查库/不比较；成功清零后重新计数。
  - 新密码策略：长度 5/65/非字符串/空 ⇒ BAD_PARAM 且不计失败、不查库；允许与旧密码相同（按 D2）。
  - 用户不存在 ⇒ USER_NOT_FOUND 404；Redis 限流 get/eval fail-open + warn；revokeAll 失败重试/上抛 503；reauth 扫描失败只 warn。
  - 并发/重复调用：第二次用旧密码（已改）失败；用新密码成功可再次改（新 hash 生效）；不存在 token 通过 body userId 伪造（服务层只接收 controller userId）。
- `account-security.controller.test.ts`（新，真 Nest HTTP 或手搭）：缺 `X-User-Id` ⇒ 401+10002；有头 + body 带伪造 `userId`/`phone` 时 service 只收到头 userId；body 非对象/字段类型错 ⇒ 400；成功 200 `{code:0,data:{relogin:true}}`；DomainError 映射（400/401/404/429/503）；`POST /api/users/me/password` 路由真的注册（真容器或 app 测试）；未登录越权不可达。
- `auth.controller.test.ts` 不变/扩展（logout 可选 userId 头透传若有）。

### 4.3 管理面重置

- `admin-users.controller.test.ts`：增加 `POST /api/admin/users/:userId/reset-password` 真 Nest 管线用例：缺 `X-Admin`/非 `1` ⇒ 401；缺 `X-Admin-Actor` 或非法 actor ⇒ 401（guard 写面）；userId 长度 0/37 ⇒ 400 且零仓储/服务 IO；服务返回 `{password}` ⇒ 200 `{code:0,data:{password}}` 仅一次；404 USER_NOT_FOUND、403（由网关 policy 层）/服务错误映射；构造器/provider 更新。
- `account-security.service.test.ts`（reset）：事务 SQL 全文断言（锁读/更新/审计 INSERT）；用户不存在回滚、零审计；成功新 hash ≠ 旧 hash、bcrypt 验证一次性密码、must_change=1、审计 `action='password_reset'` actor/detail 不含密码/哈希、revokeAll/清桶/reauth 票据；生成密码 12 字符且每次不同；事务失败不 revoke；revoke 失败处理。
- `api-gateway`：`admin-policy.test.ts` P14 正反/形状/大小写/尾斜杠/不误伤；`gateway.controller.test.ts` reset 路由编码/headers、改密路由转发/伪造 userId 不转发、真 app 路由登记；`admin.middleware.test.ts`（如需）mcp/role 不相关。
- admin 静态/探针：
  - `verify-admin-static.mjs`：APP_NEEDLES/HTML 针脚加入 `/reset-password`、`pl-password-secret`（或对应 id）、`重置密码` 操作串；断言 `app.js` 含 `resetPlayerPassword`、`textContent`（零 innerHTML 已全局断言）；审计动作下拉含 `password_reset` option；玩家页权限仍 `super_admin/operator` 且按钮在该视图内。
  - `admin-players-probe.mjs`：桩 POST reset 返回一次性密码，点击详情「重置密码」→ confirm → 断言请求方法/路径、状态提示、一次性密码显示在 `pl-password-secret`、二次打开详情/重置后旧密码容器清空、提醒文字含“仅显示一次/首次登录”；`errors.length===0`。
  - `scripts/admin-config-tabs-probe.mjs` 不需改（无配置键）。

### 4.4 客户端

- `apps/client/test/account-security.test.ts`（新）：
  - `rest.changePassword` 调用 `POST /users/me/password`、body 只有 `{oldPassword,newPassword}`、带 Bearer；响应信封解析。
  - `ChangePasswordDialog`：默认 password 类型、切换可见性变 text 再变回；非空/长度/两次不一致的人话；成功调用 store 后 emit success；失败显示 store 错误；提交中禁用/防双击；`forced` 标题与关闭门；错误映射（11002/429/10001/10004/10007）；不改服务端权威（客户端预检仅文案）。
  - auth store：`applySession` mustChangePassword=true 不跳大厅、page=login、保存本地；`hydrate` 恢复 mustChange 保持 login；false 仍跳 lobby；`changePassword` 成功 `clearLocalSession('密码已修改，请重新登录')`、清 storage、销毁 WS 钩子、回 login；失败保留会话并写 error；旧会话无字段按 false。
  - login 页：默认 2 输入/1 主按钮锚点不变；「忘记密码？」入口存在，点击显示客服指引且不发请求/无短信表单；forced 态显示强制改密（不调用 restartGameSession）；正常登录不回归。
  - SettingsDialog：新增入口 emit `openChangePassword`；既有开关/音量/协议 emit 断言保持；lobby/game 宿主打开 `ChangePasswordDialog`（源码/挂载断言）。
  - 静态闸：`source-boundary.test.ts`/`animations.test.ts`/`import-meta-guard.gate.test.ts`/`entry-mainjs-rewrite.gate.test.ts` 保持绿；新组件无 innerHTML/v-html、无裸色值/1px、无时钟（若既有样式闸适用）。
- 更新既有快照/期望：`auth-flow.test.ts` / `auth-ui-wiring.test.ts` 的 `loadSession()` 精确对象加入 `mustChangePassword:false`（或相应字段）；登录注册默认行为不变。

### 4.5 迁移与全量回归

- `packages/user-service/test/migration.test.ts`：新迁移类 name/时间戳唯一、up/down 精确 SQL、旧迁移不变、迁移目录唯一性门禁（如已有）通过。
- 回归命令（无 pnpm）：`npm -C packages/user-service test`、`npm -C packages/api-gateway test`、`npm -C apps/client test`、`npm -C apps/client run lint`、`npm -C packages/user-service run lint`、`npm -C packages/api-gateway run lint`；`node scripts/verify-admin-static.mjs`、`node scripts/admin-players-probe.mjs`、`node scripts/admin-config-tabs-probe.mjs`（保持绿）、`npm -C packages/protocol test`（无协议改动但回归）、`npm -C packages/shared test`（doc-sync 已存在）、`npm -C tools/conformance run lint`（若受影响静态通过）。无 Docker 不跑真栈 conformance。
- 工作区干净、每任务独立 commit（带 CLAUDE.md attribution）。

## 5. 错误处理与边界

- 错误码/状态：新密码非法/体字段非法 `10001` 400；旧密码错误 `11002` 401（文案“旧密码错误”）；旧密码失败锁 `10006` 429（文案“尝试次数过多，请稍后再试”）；缺失/伪造身份 `10002` 401；未找到用户 `11004` 404；`mcp` 门禁 `10003` 403（“首次登录请先修改密码”）；Redis 会话校验故障既有 `10007` 503；`revokeAll` 失败 `10007` 503。
- 不泄露信息：不返回/不日志密码、哈希、旧密码；审计 detail 不含明文/哈希；`userId` 非法/不存在语义按既有管理面约定；受限令牌被 `mcp` 拦截时不进入下游。
- 客户端：所有网络/技术异常转人话；不把 `e.message` 拼给玩家；改密成功强制清本地会话（当前会话不保留）；强制改密本地状态与令牌 `mcp` 双重防线；无短信/验证码入口。
- 兼容：增量迁移默认 0 不影响存量用户；旧令牌缺 `ver` 按 0；旧无索引会话由版本兜底；旧客户端忽略 `mustChangePassword` 时受服务端 `mcp` 403 限制（不会获得业务访问）；设备绑定保留；refresh 轮换/登出既有回归保持；已建立 WS 连接不主动踢断（残余）。
- 性能/Redis：每次签发多 1 read + 2 write + 1 expire；每次请求白名单检查多 1 GET（仅当有 userId 有版本键；网关原有 Redis 依赖）；`revokeAll` Lua 操作数与该用户活跃会话数成正比（单用户会话量小）；索引 TTL 7d；`ver` 键无 TTL。
- 残余登记：Redis 故障窗口（提交后撤销失败、已建立 WS 连接、reauth 票据 TTL 5 分钟、`ver` 键常驻规模、`mcp` 旧客户端体验降级），真栈 conformance 未运行。

## 6. 风险

- 网关 `JwtMiddleware`/WS 握手改动影响所有玩家流量：必须保持旧令牌无 `ver` 兼容（按 0）与既有 Redis 故障 fail-closed 测试；修改 `isActive` 参数会波及多处 mock 精确断言，需一次性同步。
- `TokenService.rotate` 原子占用仍靠 `DEL`：新增版本校验/索引清理不能引入 `exists`+`del` 竞态；保留“DEL 返回 1 才成功”语义；并发轮换测试必须仍恰好一胜。
- Redis Lua 在 fakeRedis 中若不按语义模拟会造成假绿：测试夹具必须实现 `REVOKE_ALL_SESSIONS_LUA` 的删除/版本语义（不能只断言 eval 被调）；真 Redis Lua 语法需最小化、用 `tonumber` 处理返回；不在 Lua 内拼不可信参数（userId 作 key，prefix 常量）。
- 迁移 `ALTER TABLE users ADD COLUMN` 需在已有库安全执行（MySQL 8 允许 default 0 常量，秒级）；回滚 down 删列会丢失 must_change 标志（需先确保无受强制改密用户或重跑迁移；运维文档注明）。
- 强制改密 `mcp` 若遗漏某条鉴权入口（如 WS 或未来新路由）会绕过：网关 HTTP 统一在 `JwtMiddleware` 拿 `mcp` 后按白名单拦，WS 握手单独拦；新增允许路径必须显式加测试；不能只依赖客户端。
- 改密/重置先 DB 后 Redis 的故障窗口与管理员重试语义需文档说明；不能把密码写入日志（现有 redacting logger 也应确保参数不含密码；新代码不记录请求体）。
- 客户端 `authedRequest` 对 10004 的重放语义：改密成功响应不会触发重放；网络丢失无自动重放；若 token 在改密前过期则先 refresh 再重试（安全）。需测试不把成功响应误判失败。
- 静态闸计数：本批无配置键，但 admin `verify-admin-static` 的 G12/针脚/HTML 断言及 `admin-players-probe` 需同步；`admin/index.html` 审计下拉增 option 可能影响现有 option 计数断言（排查）；客户端 `loadSession` 精确对象断言需同步更新。
- 测试范围大：user-service (`auth`, `users`, gateway) 与 api-gateway、client；每任务先红后绿，避免大面积一次改动导致无法区分红因。

## 7. 涉及文件

- user-service：`src/auth/session-store.ts`（新）、`src/auth/auth-rate-limit.ts`（新，或纯 helper 文件）、`src/auth/token.service.ts`、`src/auth/auth.service.ts`、`src/users/account-security.service.ts`（新）、`src/users/account-security.controller.ts`（新）、`src/users/admin-users.controller.ts`、`src/users/users.module.ts`、`src/users/users.entity.ts`、`src/migrations/1799900000005-UserMustChangePassword.ts`（新）、`src/users/users.dto.ts`（RegisterDto 密码上界）、对应 `test/*`
- api-gateway：`src/auth/session.guard.ts`、`src/auth/jwt.middleware.ts`、`src/auth/public-paths.ts`、`src/gateway/proxy.gateway.ts`、`src/gateway/gateway.controller.ts`、`src/auth/admin-policy.ts`、对应 `test/*`
- admin：`admin/app.js`、`admin/index.html`、`admin/style.css`、`scripts/verify-admin-static.mjs`、`scripts/admin-players-probe.mjs`
- client：`src/net/rest.ts`、`src/net/storage.ts`、`src/stores/auth.ts`、`src/components/ChangePasswordDialog.vue`（新）、`src/components/SettingsDialog.vue`、`src/pages/login/login.vue`、`src/pages/lobby/lobby.vue`、`src/pages/game/game.vue`、对应 `test/*`
- docs：`docs/design.md`、`docs/ops/first-deploy.md`、`docs/client-protocol.md`；本 spec 与 `docs/superpowers/plans/2026-12-31-account-security.md`

## 8. 审查记录

### 设计对抗审查（待独立 reviewer）

（由独立子代理审查后回填分级发现与处置。）
