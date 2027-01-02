# 玩家账号安全闭环设计（2026-12-31）：修改密码 / 客服重置密码 / 会话吊销

> 上游背景：全玩法完备性收口（2026-12-30）与第三批风控加固之后，玩家账号安全仍缺三块：
> ① 已登录玩家不能修改密码；② 管理面有玩家列表/详情与风控处置，但没有“重置玩家密码”
> 端点/UI/审计（后台备注“玩家忘记密码走客服重置”只是文案）；③ 令牌白名单只有
> `session:{jti}`，没有按用户全量吊销能力，修改/重置密码无法踢掉全部旧会话。
>
> 流程：`docs/dev-process.md`（需求 → spec → 设计对抗审查 → 修订 → plan → 计划对抗审查 →
> TDD → 代码审查 → 全量验证）。本批**不做增长体系、短信验证码、自助找回密码、申诉、注销**。

## 0. 方案对比与推荐

| 方案 | 内容 | 代价/风险 | 结论 |
|---|---|---|---|
| **A（推荐）：Redis 会话索引 + 单调会话版本 + 强制改密声明** | 每个用户在 Redis 维护 `session:user:{userId}`（SET 存 jti）与 `session:user:{userId}:ver`（整数版本）；JWT 增加 `ver`，可选 `mcp`（must-change）；`revokeAll` 用单段 Lua 删除索引内全部 `session:{jti}`、清索引、版本 +1。网关 HTTP/WS 校验白名单 + 版本；`mcp=true` 只放行改密/登出。`users` 表新增 `mustChangePassword`（沿用现有驼峰列名）；客服重置生成一次性初始密码并要求首登改密，审计写 `risk_actions(action='password_reset')`。 | 改动面跨 user-service、api-gateway、admin UI、客户端；需新增 1 个迁移；需处理旧令牌无 `ver`/无索引兼容、登录/重置竞态、客户端刷新丢标志；需同步大量测试与静态闸。 | **采用**：同时满足“删除全部 jti”“旧遗留会话失效”“强制首登改密”“多实例安全”，且不新增配置键/协议错误码。 |
| B：仅用令牌版本（`ver`）不建索引 | `revokeAll` 只 `INCR version`；旧令牌因版本不匹配被网关/refresh 拒绝，但 `session:{jti}` 残留到 TTL。 | 实现更小，但未物理删除该用户全部会话键；后台/运维无法确认“已清空 jti”；旧索引缺失兼容仍要版本；`mcp` 仍要单独设计。 | 不采用：不满足任务对“删除全部 access/refresh jti”的明确要求，且残留键可被误判为在线/可恢复。 |
| C：`users` 表 `token_version` + 网关每请求查 DB | 版本落 MySQL，网关直连 DB 校验。 | 网关当前无 DB 依赖、只有 Redis；每请求 DB 点查放大延迟与故障面，破坏“网关只依赖 Redis”的架构边界。 | 不采用：越界改动大、可用性风险高。 |

推荐 A；无新增配置键、无新错误码、无新协议包字段；仅新增 1 个 user-service 迁移、1 个客户端会话存储字段与 shared 脱敏键补充。

## 1. 范围

### 1.1 做

| 片 | 内容 |
|---|---|
| S1 会话吊销基础设施 | `auth/session-store.ts`（键拼法、版本读、原子 `REVOKE_ALL_SESSIONS_LUA`）；`TokenService` 签发写用户索引/版本声明、登录快照版本签发、轮换复核版本并保留 `mcp`、单 jti 吊销同步清索引；`api-gateway` 的 `SessionGuard`/`JwtMiddleware`/`ProxyGateway` 校验版本与 `mcp` 门禁；旧令牌（无 `ver`/未入索引）通过版本号向后兼容；Redis 故障统一 503 而非 400 |
| S2 玩家修改密码 | 新增 `POST /api/users/me/password`（经网关，身份只取 `X-User-Id`，忽略 body/query 的 userId）；旧密码错误复用第三批再认证失败限流桶（5 次/15 分钟指数退避）；新密码策略 6–64 字符且 UTF-8 ≤72 字节、不得与旧密码相同；bcrypt 更新；清 `mustChangePassword`；事务内行锁 + CAS；吊销全部会话（事务内预撤销；登录以 FOR SHARE 串行）；清理登录/再认证失败计数与已签发 reauth 票据；成功后客户端要求重新登录 |
| S3 客服/管理面重置密码 | 新增 `POST /api/admin/users/:userId/reset-password`（super_admin \| operator）；`users.mustChangePassword` 迁移（`1799900000005-UserMustChangePassword`，基线晚于 user-service 现有最新 `1799400000000`）；生成 12 位随机初始密码仅返回一次；更新哈希 + `mustChangePassword=1`；事务内锁定读/更新/审计 + 预撤销（登录 FOR SHARE 串行）；写 `risk_actions` 审计（`action='password_reset'`，detail 不含密码/哈希）；后台玩家详情新增「重置密码」按钮、二次确认、一次性密码展示与转交/首登改密/换机解绑提示；审计风控页签动作筛选补 `password_reset` |
| S4 客户端 | 设置弹层新增「修改密码」入口；新增 `ChangePasswordDialog.vue`（旧/新/确认、可见性切换、loading、错误人话、强制改密退出登录）；登录页新增「忘记密码？」次级入口，展示客服重置指引（不伪造短信流程）；登录响应 `user.mustChangePassword` 驱动强制改密界面；会话本地存储持久化 `mustChangePassword` 且 `token-refresh` 轮换保留；`main.ts` 强制改密状态不建 WS；修改成功后清本地会话并回登录页提示 |
| S5 文档与闸 | 更新 `docs/design.md`（修正 users 列名、会话键、端点）、`docs/ops/first-deploy.md`、`docs/client-protocol.md`；更新 `verify-admin-static`（作用域化针脚）、`admin-players-probe`、客户端组件/流程/静态测试；补充 `shared` 脱敏键；不新增配置键，故无 protocol/config-service/admin 配置页签/probe SNAPSHOT/slice-20 种子变更 |

### 1.2 不做（并登记）

- 短信验证码、邮箱验证、自助找回密码、安全问题、账号申诉：无短信/外部通道，属产品扩展；登录页只做客服指引。
- 玩家账号注销/冻结自助、管理员改密记录详情页、密码历史/强度评分/黑名单。
- 新增错误码（复用 `BAD_PARAM`/`BAD_CREDENTIALS`/`RATE_LIMITED`/`FORBIDDEN`/`USER_NOT_FOUND`/`UPSTREAM_UNAVAILABLE`）或修改 protocol 包形状。
- 新增配置键、配置中心种子、admin CONFIG_IA/CONTROLS/NOTES、verify-admin-static 配置计数、admin-config-tabs-probe SNAPSHOT、conformance slice-20 种子（本批无配置键）。
- 清理设备绑定（改密/重置**不**自动解绑设备；换机仍需管理员解绑；见 D9）。
- 踢断已建立的 WS 连接：与现有登出/封禁同族，旧连接在下次握手/HTTP/空闲回收时失效；作为显式安全残余登记（见 §5），不宣称“实时断连”。
- 玩家自行改密的管理审计表记录（管理重置审计；自改密仅应用日志/无敏感信息的已有行为，见 D9/L12 处置）。
- 真栈 conformance 运行（本机无 Docker；仅在权威轮覆盖既有 slice-06 登录/刷新/登出回归；不新增切片）。
- 管理后台管理员账号口令策略（admin account）与代理门户口令策略调整（沿用各自既有策略）。

## 2. 决策表

| # | 决策 | 理由/边界 |
|---|---|---|
| D1 | **玩家改密端点**：`POST /api/users/me/password`，网关显式路由转发 user-service；身份**只**取网关注入的 `X-User-Id`（用户服务控制器按 `records.controller` 先例读头，不挂 `JwtAuthGuard`）；请求体仅 `{ oldPassword, newPassword }`；任何 body/query 里的 `userId`/`phone` 忽略且不落日志；新控制器 `AccountSecurityController` 注册在 `UsersModule`（真容器可见），管理端点同模块 `AdminUsersController` 增加 `POST admin/users/:userId/reset-password`。成功返回 `{ code:0, data:{ relogin:true } }`，带 `Cache-Control: no-store` | 网关不转发 `Authorization`（除 reauth），沿用下游信任模型；伪造 userId 无入口；显式注册避免真容器 404；响应与代理改密先例一致；避免中间缓存 |
| D2 | **密码策略统一**：6–64 字符（JS 字符串长度，无字符组合/空白规则）**且 UTF-8 字节数 ≤72**（bcrypt 上限；多字节字符按实际字节）；新密码不得与旧密码相同。共享常量/校验函数 `PASSWORD_MIN_LENGTH=6`/`PASSWORD_MAX_LENGTH=64`/`PASSWORD_MAX_BYTES=72` + `validatePasswordPolicy(password, {label})`：注册（`AuthService.register` + `RegisterDto` 增 `@MaxLength(64, {message:'密码长度须为 6–64 字符'})`）、改密、重置同口径；`LoginDto` 不收紧（存量超长密码仍可登录）。错误码 `BAD_PARAM(400)`，文案：新密码“新密码长度须为 6–64 字符”/“新密码过长（UTF-8 最多 72 字节）”/与旧相同“新密码不能与旧密码相同”；旧密码缺失“旧密码不能为空”；新密码缺失“新密码不能为空”。重置生成的 12 位 base64url 天然满足 | 与注册现有 `MinLength(6)` 对齐并补齐上界；字节上限防止 bcrypt 静默截断导致“不同密码等价”；拒绝与旧密码相同修复强制改密下“用临时密码原样改密”绕过（普通改密同样拒绝，产品语义清晰）；不引入字符集限制以免锁死存量用户 |
| D3 | **旧密码错误限流复用再认证桶**：`AccountSecurityService.changePassword` 在校验密码前 `assertNotRateLimited(redis, authReauthLockKey(userId))`（**使用已验签输入 userId**，不先查库即可判定锁）；旧密码不匹配时 `recordAuthFailure(authReauthKey/LockKey)` 后抛 `BAD_CREDENTIALS(401, '旧密码错误')`；成功清 `authLoginKey(phone)`/`authLoginLockKey(phone)` 与 reauth 两键（同时清输入 userId 与锁定读返回的规范 `row.id` 两套 reauth 键，防大小写差异残留锁）。新密码格式/与旧相同校验先于限流/查库（400 不计失败；与旧相同需旧密码验证通过后判定）；Redis 异常限流读/写只 warn 并 fail-open（沿用第三批）；锁命中返回 `RATE_LIMITED(429, '尝试次数过多，请稍后再试')` 且不查库不比对密码 | 与再认证共享同一“敏感密码验证”桶：不能靠改密端点绕过再认证锁，反之亦然；登录桶按手机号独立；格式校验失败不计失败避免运营误填锁号；复用现有 Lua/退避常量（15 分钟窗口、5 次、60s×2 封顶 15 分钟） |
| D4 | **会话索引与版本**：`session-store.ts` 唯一定义 `session:user:{userId}`（SET，成员=jti）与 `session:user:{userId}:ver`（INT，缺省 0）；`issuePair` 支持显式 `expectedVersion`（登录快照/轮换），未传时现读当前版本；JWT 载荷增 `ver`（number）与可选 `mcp:true`，写两张 `session:{jti}` 后 `SADD` 索引并 `EXPIRE` 7 天（`REFRESH_TOKEN_TTL_SECONDS`）；`rotate` 签发**同一 `claims.ver`** 的新对并保留 `mcp`，签发前后各校验一次当前版本（不等即清理新键/旧键并返回 `TOKEN_EXPIRED`），原子 `DEL` 旧 refresh 仍为唯一占用判定，成功后 `SREM` 旧 jti；**【2027-01-01 第十批注记】**rotate 已改为单段 `ROTATE_SESSION_LUA` 原子化：入口版本校验/失配清理、`DEL` 占用旧 refresh、索引更新与两条新会话键写入在同一 Lua 内完成，签发后版本复核与 `cleanupNewPair` 因脚本原子性不再需要（保留上文历史）；`revoke(jti, userId?)` DEL 白名单并尽力 SREM；`revokeAll` 执行单段 Lua：`SMEMBERS` → 逐个 `DEL session:{jti}` → `DEL` 索引 → `INCR` 版本键，返回删除数/新版本。网关 `SessionGuard.isActive(jti, userId, ver=0)` 先查白名单，再比对版本键（缺省 0；存在但非非负整数按错误上抛 fail-closed）；HTTP/WS 握手都传 `sub` 与 `claims.ver ?? 0`；版本不匹配统一按 `TOKEN_EXPIRED(10004)` 拒绝。索引 TTL 每次签发/轮换续期；版本键无 TTL（只有发生过 `revokeAll` 的用户会创建）；索引丢失/过期/版本键丢失时：缺失版本按 0 会使 `ver>0` 令牌失效（fail-closed，用户重登），仅上线后 7 天内 legacy `ver=0` 令牌存在“版本键丢失后旧令牌复活”的理论窗口 → 运维文档要求 Redis 持久化/禁淘汰版本键，登记残余。**【2027-01-01 第十一批注记】**登录/注册签发 `issuePairAtVersion` 已改单段 `ISSUE_SESSION_PAIR_LUA` 原子写入两键会话键+索引+7d TTL（保留快照版本语义/不新增版本拒绝；关闭四条非原子写入/未入索引孤儿窗口；EVAL 响应歧义等残余保留；真实 Lua 由 opt-in 契约/权威轮验证） | 原子 Lua 消除“删索引/签发并发”竞态，多实例共享 Redis 安全；版本号解决历史无索引会话；`rotate` 显式版本签发 + 前后复核，防止与 `revokeAll` 竞态后签发新版本死/复活令牌；`EXPIRE` 与 refresh 同生命周期；`ver` 键规模=发生过吊销的用户数（非全量用户）；非法版本值不静默当 0 |
| D5 | **强制首登改密（`mustChangePassword` + `mcp`）**：迁移 `1799900000005-UserMustChangePassword`（类名 `UserMustChangePassword1799900000005`）给 `users` 加 `mustChangePassword tinyint(1) NOT NULL DEFAULT 0`（**沿用现有驼峰列名 `passwordHash`/`createdAt`**；down 删列）；`UserEntity` 增 `@Column({ type:'boolean', default:false }) mustChangePassword!: boolean`（服务层用 helper 兼容 boolean/number 1）。`AuthResult.user` 增 `mustChangePassword: boolean`（注册恒 false；登录读最新行；旧缓存无字段按 false）。`AuthService.login` 采用“先按手机号取 id → 读版本快照 v0 → `findByIdForShare`（`SELECT ... FOR SHARE`，与改密/重置的 `FOR UPDATE` 串行）取最新行 → 校验状态/密码/签发 `expectedVersion=v0`”两段读，消除“读到旧行但拿到新版本”竞态（详见 §3.2）。`AuthService.issue` 在 `mcp=true` 时签发含 `mcp:true` 的 access/refresh；`refresh` 轮换保留 `mcp`；`changePassword` 置 `mustChangePassword=0`；`resetPassword` 置 1。网关 HTTP（`(method,path)` 白名单，**原始 path 大小写敏感精确匹配、fail-closed**；大小写变体即使被 Express 路由命中也被 mcp 拒绝）：`mcp=true` 时仅放行 `POST /api/users/me/password` 与 `POST /api/auth/logout`（`/api/auth/refresh` 公开路径不受限，但保留 `mcp`），其余已认证路径返回 `403 + FORBIDDEN(10003)`，文案“首次登录请先修改密码”；WS 握手在 session 校验后 `mcp=true` 同样拒绝（`FORBIDDEN`）。`/api/auth/reauth`、房间/匹配/配置/记录/钱包/支付/WS 在改密前全部被网关拦截 | 服务端强制而非仅前端隐藏：老客户端/改包无法拿临时密码进入游戏、WS、支付或再认证；`mcp` 在令牌里而非每请求查 DB；重置/改密都会吊销全部旧会话，只可能由新登录产生 `mcp=true` 令牌；重新登录得到无 `mcp` 令牌；如未来需要“保留当前会话”必须另案设计 |
| D6 | **客服/管理面重置**：`POST /api/admin/users/:userId/reset-password`；网关路由编码 `:userId` 转发 user-service；policy 新增 P14（`POST` 且匹配 `/^\/api\/admin\/users\/[^/]+\/reset-password$/` 的**单段非空 userId** ⇒ `super_admin \| operator`，置于 P9 之前；`X-Admin`/`X-Admin-Actor` 由既有 guard 强制）；userId 长度 1–36（400 BAD_PARAM 且零 IO）；用户不存在 404 + `USER_NOT_FOUND(11004)`；成功生成 `randomBytes(9).toString('base64url')`（12 字符）初始密码，bcrypt(salt=10) 准备新哈希；**事务内**以路径 userId 锁定读 `SELECT id, phone, passwordHash, mustChangePassword FROM users WHERE id = ? FOR UPDATE`，取**规范 `row.id`/`row.phone`** 作为后续 Redis 键/审计/清理唯一来源；`UPDATE users SET passwordHash = ?, mustChangePassword = 1 WHERE id = ?`；同事务写 `risk_actions(user_id, action='password_reset', actor, reason=NULL, review_id=NULL, detail=JSON{mustChangePassword:true})`（`json` 列存 JSON 串，不写密码/哈希、不宣称未完成的撤销结果）；事务内（锁定读确认用户存在后）生成初始密码并 bcrypt、更新/审计；提交前执行一次 `revokeAll`（失败则回滚，不返回密码；bcrypt 失败同样回滚并 503）；清登录桶（row.phone）/reauth 桶/reauth 票据；返回 `{ code:0, data:{ password } }` 仅此一次，`Cache-Control: no-store`。允许对 banned 玩家重置（不改变封禁状态）；不自动解绑设备；并发重置由行锁串行化，后提交者生效（先返回的密码失效，文档注明） | 复用代理重置先例（一次性明文仅返回一次 + 强制改密）与风控审计表（`risk_actions` 已有 `device_unbind` 非队列审计先例；`action varchar(16)` 容得下 `password_reset`）；角色与玩家管理/风控处置一致；不新增审计表；不把密码写入日志/审计/响应第二次；登录 `FOR SHARE` 与改密/重置 `FOR UPDATE` 串行，配合事务内预撤销把“DB 已改但旧会话存活/旧行新版本”窗口关闭；审计不写虚假的 `sessionsRevoked`；不做提交后二次撤销（避免版本+2 与合法新会话被误踢） |
| D7 | **客户端交互**：REST 新增 `changePassword(oldPassword,newPassword)`（`authedRequest` POST `/users/me/password`；改密成功响应不会触发重放，网络丢失不自动重放，token 过期先 refresh 再重试安全）；`AuthUser` 增 `mustChangePassword?: boolean`；auth store 增 `mustChangePassword` 状态并持久化到 `StoredSession`（字段可选以兼容既有测试字面量，但 `saveSession/loadSession/clearSession` 与 `token-refresh.doRefresh` 必须全链路保留/清理）；`applySession` 若 `mustChangePassword=true` 保持 `page='login'` 不跳大厅；`hydrate` 同样保持登录页；`changePassword` store action 成功调用 `clearLocalSession('密码已修改，请重新登录')`（销毁 WS、清存储、回登录页）；错误映射：11002 用服务端“旧密码错误”，10006（`ErrCode.RATE_LIMITED`）固定“尝试次数过多，请稍后再试”，10001 用服务端文案，10004/10002/10005 调 `clearLocalSession('登录状态已失效，请重新登录')`，10007“服务暂时不可用，请稍后重试”，其余人话兜底；`ChangePasswordDialog.vue`（旧/新/确认、各字段显示隐藏切换、客户端预检 6–64 字符/两次一致/不得与旧相同、loading 禁用、错误文案、`forced` 标题与退出登录按钮）；`SettingsDialog` 增「修改密码」入口；登录页增「忘记密码？」次级链接展示客服指引（含换机设备绑定提示）；强制改密时 `main.ts` **不** `startGameSession`（用 `primeGameSessionFactory` 保存工厂供改密后重登重建），登录页渲染强制改密弹层，登录 `submit()` 在 `mustChangePassword=true` 时不调用 `restartGameSession()`；游戏内改密提示“修改后需重新登录，当前对局将断开” | 与代理门户“登录响应 mustChangePassword → 改密页”先例一致；服务端 `mcp` 门禁保证老客户端也无法操作；refresh 保留标志与令牌，冷启动/回前台不丢强制页；强制模式提供退出登录避免共享设备卡死；错误按业务码而非 HTTP 状态；无短信不伪造流程 |
| D8 | **数据库/配置/协议边界**：仅新增 user-service 迁移 `1799900000005-UserMustChangePassword.ts`（13 位时间戳后缀，类名 `UserMustChangePassword1799900000005`，down 对称 `ALTER TABLE users DROP COLUMN mustChangePassword`；基线晚于现有最新 `1799400000000`；`migration.test.ts` 补 up/down/类名/全目录类名与 13 位时间戳唯一性门禁）；不新增配置键，不触碰 protocol `CONFIG_KEYS`/errors 包（`mustChangePassword` 是用户服务登录响应字段，客户端 `rest.ts` 类型同步）；不改 admin CONFIG_IA/CONTROLS/NOTES/probe SNAPSHOT/verify-admin-static 配置计数/conformance slice-20 种子；同步 `risk_actions` 动作全集注释（`1790000000000-RiskControl.ts` 注释补 `password_reset`，仅文本，不改 DDL）与相关迁移测试断言；`riskActionsTotal` 指标不新增 `password_reset` 系列（非风控处置动作，避免看板分母漂移）；shared 日志脱敏键补 `oldPassword`/`newPassword`/`initialPassword`（及 snake_case 变体）与测试 | 最小变更面；不触碰 222 键计数闸；协议包无 auth 类型，登录响应形状由 user-service+client 同仓定义；修正既有 users 列名（`passwordHash`/`createdAt`）文档/实体一致性；shared 脱敏补键防止异常日志对象泄密 |
| D9 | **兼容与残余**：`mustChangePassword` 不清理设备绑定；改密/重置后登录仍过设备闸（同设备放行，异设备 11005，需管理员另行解绑）；`logout` 只删当前 access/refresh jti 与索引成员（控制器读取并透传 `X-User-Id` 供 access jti SREM），不影响其他会话；`refresh` 轮换保留 `ver`/`mcp`，被吊销版本或已删 jti ⇒ `10004`；已建立 WS 连接不主动踢断（与登出同族，下次握手/HTTP/空闲回收被拒；**显式残余**：客服重置用于盗号止损时，攻击者已连接的 WS 在断开前仍可操作/接收，另案做跨服务 pub/sub 踢线）；改密/重置在事务内预撤销（失败回滚）；登录用 `FOR SHARE` 与密码事务串行；不做提交后二次撤销；`reauth` 票据清理用 `SCAN reauth:{escapedUserId}:*` 尽力删除（反斜杠优先转义；失败仅 warn；会话已吊销 + 票据 5 分钟 TTL）；旧令牌无 `ver` 按 0；旧令牌未入索引在首次 `revokeAll` 后因版本不匹配失效；索引 TTL 7 天；版本键丢失的 legacy 复活理论窗口与 Redis 持久化要求写入运维文档；强制改密令牌重开：本地 `mustChangePassword` 持久化（含 refresh 轮换）可恢复强制页，本地被清时服务端 `mcp` 仍拒绝业务请求；玩家自行改密不写 `risk_actions` 审计（管理重置写入；自改密仅无敏感信息的应用日志，如需全量审计另案）；并发重置后提交者生效（先返回密码失效） | 明确残余与兼容策略；不把设备绑定与改密耦合（避免盗号者通过改密绕设备绑定，或误清正常绑定）；不新增 DB 跨 Redis 分布式事务，以行锁 + `FOR SHARE` + 事务内预撤销将竞态与故障窗口压到最小并 fail-closed |

## 3. 实现设计

### 3.1 会话基础设施（user-service + api-gateway）

- `packages/user-service/src/auth/session-store.ts`（新，纯函数/常量，无 Nest 依赖）：
  - `sessionKey(jti)` -> `session:{jti}`（从 token.service 迁移并再导出，保持既有 import）
  - `sessionIndexKey(userId)` -> `session:user:{userId}`
  - `sessionVersionKey(userId)` -> `session:user:{userId}:ver`
  - `SESSION_INDEX_TTL_SECONDS = 7 * 24 * 60 * 60`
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
  - `parseSessionVersion(raw)`：`null/undefined` ⇒ 0；否则必须匹配 `/^\d+$/` 且安全整数，非法抛 `Error('invalid session version')`（fail-closed）
  - `readSessionVersion(redis, userId)`（`get` + parse）
  - `revokeAllSessions(redis, userId)`：`eval(REVOKE_ALL_SESSIONS_LUA, 2, indexKey, versionKey, 'session:')`，解析返回 `[count, ver]`（兼容 ioredis 字符串/数字形态；异常形态抛错）
- `TokenService`：
  - `currentVersion(userId)`：`readSessionVersion`，Redis 异常包装 `DomainError(UPSTREAM_UNAVAILABLE, '服务暂时不可用，请稍后重试')`。
  - `issuePair(user: {id; phone; mustChangePassword?: boolean}, expectedVersion?: number)`：
    - `ver = expectedVersion ?? await currentVersion(user.id)`；
    - 签名载荷 `{sub, phone, jti, typ, ver, ...(mcp ? {mcp:true}: {})}`；
    - 所有 Redis 调用包 try/catch：异常抛 `DomainError(UPSTREAM_UNAVAILABLE, '服务暂时不可用，请稍后重试')`；
    - 写 `session:{access}`/`session:{refresh}`（EX 2h/7d）→ `sadd(indexKey, access.jti, refresh.jti)` → `expire(indexKey, SESSION_INDEX_TTL_SECONDS)`。
  - `rotate(refreshToken)`：
    - `verify` 失败返回 `{ok:false, code}`（既有）；
    - 读取当前版本并与 `claims.ver ?? 0` 比较，不等则 `del(sessionKey)`（尽力）+ `srem` 索引并返回 `TOKEN_EXPIRED`；
    - `claimed = await redis.del(sessionKey(claims.jti))`（Redis 异常抛 `DomainError(UPSTREAM_UNAVAILABLE)`）；`claimed !== 1` ⇒ `TOKEN_EXPIRED`；
    - 再次读取版本，仍须等于 `claims.ver ?? 0`，否则返回 `TOKEN_EXPIRED`；
    - 使用 `issuePair({id,phone,mustChangePassword: claims.mcp === true}, claims.ver ?? 0)` 签发（**不再现读版本**）；
    - 签发后再次读取版本，若不等于 `claims.ver ?? 0`，删除新签发的两张 session key/索引成员并返回 `TOKEN_EXPIRED`（防与 `revokeAll` 竞态后返回一对已被版本吊销的死令牌/复活令牌）；
    - 成功后 `srem(indexKey, claims.jti)`（best-effort，失败不撤销已占用事实；记录/忽略）。
  - `revoke(jti, userId?)`：`del(sessionKey)`；若 userId 提供则 best-effort `srem(indexKey, jti)`；Redis 异常包装 `DomainError(UPSTREAM_UNAVAILABLE)`。
  - `revokeAll(userId)`：调用 `revokeAllSessions`，异常包装 `DomainError(UPSTREAM_UNAVAILABLE)`。
  - `verify` 返回 claims 含可选 `ver/mcp`（`TokenClaims` 增 `ver?: number; mcp?: boolean`）。
- `auth/auth-rate-limit.ts`（新纯辅助，`auth.service.ts` 再导出既有名称保持测试 import 面不破）：常量 `AUTH_FAIL_WINDOW_MS`/`AUTH_FAIL_THRESHOLD`/`AUTH_LOCK_BASE_MS`/`AUTH_LOCK_MAX_MS`/`AUTH_RATE_LIMIT_MESSAGE`、键函数、`RECORD_AUTH_FAILURE_LUA`、以及 `assertNotRateLimited(redis, lockKey, label, logger)`/`recordAuthFailure(...)`/`clearAuthFailures(...)`；AuthService 私有方法委托。
- `AuthService`：
  - `isMustChangeValue(v)` helper：`v === true || Number(v) === 1`。
  - `issue(user, expectedVersion?)`：`tokens.issuePair({id,phone, mustChangePassword:isMustChangeValue(user.mustChangePassword)}, expectedVersion)`；返回 `user.mustChangePassword` 布尔。
  - `register`：`validatePasswordPolicy(dto.password,'密码')`（在 acquirePhoneLock 之前/之内？放在 register 入口查库与 side effect 之前，避免无效密码烧邀请码/发币）；`validate` 失败抛 BAD_PARAM；创建用户 `mustChangePassword:false`；返回 user.mustChangePassword=false；`issue(created)` 现读版本（新用户无并发重置）。
  - `login`（竞态修复）：① `const initial = await findByPhone(dto.phone)`；不存在 404、banned 403；② `const ver = await this.tokens.currentVersion(initial.id)`（Redis 故障 503，先于密码比较）；③ `const user = await findByIdForShare(initial.id)`（`SELECT ... FOR SHARE`；与改密/重置 `FOR UPDATE` 串行，等待其提交后再读新行），不存在 404、banned 403；④ 用 `user.passwordHash` 比较密码，错则记失败并 BAD_CREDENTIALS；⑤ 成功清桶、设备闸；⑥ `issue(user, ver)`。这样若重置在任意时点提交：重置持 X 锁期间登录共享锁等待并读到新行+新版本（旧密码失败/新密码正确）；重置在读版本后提交 → 版本递增使按旧版本签发的令牌失效；不出现“旧行+新版本”绕过。
  - `refresh`：调用 `tokens.rotate`（异常 DomainError 503 上抛）。
  - `logout(accessJti, refreshToken?, userId?)`：access `tokens.revoke(accessJti, userId)`；refresh verify 后 `tokens.revoke(refreshJti, claims.sub)`；仅 refresh 的 verify/revoke 失败按既有语义忽略，access 的 Redis 故障上抛 `DomainError(UPSTREAM_UNAVAILABLE)`；`AuthController.logout` 包 `try/catch → toHttpException` 映射为 503/10007（不裸冒 500）。
  - `reauth`：不变（受 `mcp` 网关门禁保护）。
- `api-gateway`：
  - `session.guard.ts`：`sessionKey` 保留；新增 `sessionVersionKey(userId)`；`parseVersion` 同 user-service（非空非 `/^\d+$/` 抛错）；`isActive(jti, userId?, ver?)`：`exists(sessionKey)` false -> false；若 `userId` 定义则 `get(versionKey)`，比较 `(ver ?? 0) === parsed`；Redis/解析异常上抛。
  - `public-paths.ts`：新增 `isMustChangeAllowed(method, path)`：方法大写精确 `POST`；**原始 `path` 大小写敏感精确匹配** `/api/users/me/password` 或 `/api/auth/logout`（带 `/api` 前缀；query 由 `requestPath` 剥离；尾斜杠/编码/大小写变体不额外放行，fail-closed；与大小写敏感的 `isLogoutPath` 同口径）；注释说明与 `isLogoutPath` 的关系。
  - `jwt.middleware.ts`：`AccessPayload` 增 `ver?: number; mcp?: boolean`；`session.isActive(payload.jti, payload.sub, payload.ver ?? 0)`；通过 session 后 `if (payload.mcp === true && !isMustChangeAllowed(req.method, path)) throw new CodedForbidden(ErrCode.FORBIDDEN, '首次登录请先修改密码')`。
  - `proxy.gateway.ts` `verifyClient`：payload 增 `ver/mcp`；`session.isActive(payload.jti, payload.sub, payload.ver ?? 0)`；通过后若 `payload.mcp === true` 拒绝握手 `FORBIDDEN` '首次登录请先修改密码'（放在 session 后、banned/device 前，不泄露封禁/绑定状态）；Redis 异常仍 10007。
  - `proxy.gateway.ts`：JSON/CSV 响应透传上游 `Cache-Control`/`Pragma`/`Expires`（无则不写，保持既有 JSON 路径；保证一次性密码/改密 `no-store` 经网关到达客户端）。
  - `gateway.controller.ts`：
    - `@Post('users/me/password') @HttpCode(200)` 转发 user-service `/api/users/me/password`（body 透传、`headersOf(req)`，不转发 Authorization）。
    - 在 `admin/users/:userId` 附近加 `@Post('admin/users/:userId/reset-password') @HttpCode(200)` 转发 user-service 编码后的 `/api/admin/users/${encodeURIComponent(userId)}/reset-password`（body 传 `null`、`headersOf(req)`）。
  - 兼容：旧 JWT 无 `ver` ⇒ 0；旧 `SessionGuard` 单参数调用仍工作（userId 未传跳过版本读）；更新既有多处 `isActive` 精确断言参数。
- 源码/契约保障（无真栈）：`packages/user-service/test/session-store.test.ts`（新）断言键字符串、Lua 文本/语义（fake Redis）、`parseSessionVersion`；`packages/api-gateway/test/session-guard.test.ts` 断言同键字符串与非法版本 fail-closed。两侧键名/载荷字段名由各自测试钉住。

### 3.2 玩家修改密码（user-service + 网关）

- `packages/user-service/src/users/account-security.service.ts`（provider 注册在 `UsersModule`；导出 SQL/常量便于测试）：
  - 依赖 `UsersRepository`、`@Inject(REDIS) redis`、`@Inject(DataSource) dataSource`、`Logger`。
  - SQL 常量（全部使用现有驼峰列名）：
    - `USER_PASSWORD_LOCK_SQL = 'SELECT id, phone, passwordHash, mustChangePassword FROM users WHERE id = ? FOR UPDATE'`
    - `USER_PASSWORD_CAS_UPDATE_SQL = 'UPDATE users SET passwordHash = ?, mustChangePassword = 0 WHERE id = ? AND passwordHash = ?'`
    - `USER_RESET_UPDATE_SQL = 'UPDATE users SET passwordHash = ?, mustChangePassword = 1 WHERE id = ?'`
    - `PASSWORD_RESET_AUDIT_INSERT_SQL = 'INSERT INTO risk_actions (user_id, action, actor, reason, review_id, detail) VALUES (?, \'password_reset\', ?, NULL, NULL, ?)'`
  - 辅助 `revokeReauthTickets(redis, userId)`：`escapeRedisGlob`（先 `\` 再 `*?[]`）→ `pattern = 'reauth:' + escaped + ':*'`；循环 `scan(cursor,'MATCH',pattern,'COUNT','100')` 直到 `'0'`，`del(...keys)`；失败只 warn；测试覆盖游标多轮与转义。
  - `changePassword(userId, oldPassword, newPassword)`：
    1. 类型/策略校验（old 非空字符串；new `validatePasswordPolicy`）；失败 `BAD_PARAM` 400，不计失败、不查库。
    2. `assertNotRateLimited(redis, authReauthLockKey(userId), 'change-password', logger)`。
    3. 计算 `newHash = await bcrypt.hash(newPassword, 10)`（事务外，避免长持锁）。
    4. `const outcome = await dataSource.transaction(async (manager) => { ... })`：
       - 锁定读 `USER_PASSWORD_LOCK_SQL` 参数 `[userId]`；无行 ⇒ 抛 `DomainError(USER_NOT_FOUND,'用户不存在')`；
       - 取**规范 `row.id`/`row.phone`**；`bcrypt.compare(oldPassword, row.passwordHash)`；false ⇒ 抛 `DomainError(BAD_CREDENTIALS,'旧密码错误')`（事务无写入回滚；外层 catch 记失败后重抛）；
       - `if (newPassword === oldPassword)` ⇒ 抛 `DomainError(BAD_PARAM,'新密码不能与旧密码相同')`（不算失败）；
       - `const res = await manager.query(USER_PASSWORD_CAS_UPDATE_SQL, [newHash, row.id, row.passwordHash])`；取 `affectedRows`（`res?.affectedRows ?? res?.[0]?.affectedRows` 兼容 fake）；`!== 1` ⇒ 抛 `DomainError(UPSTREAM_UNAVAILABLE,'密码更新失败，请重试')`；
       - 事务内提交前 `await revokeAllSessions(redis, row.id)`（异常冒泡 → 回滚，密码不变；外层转 503）；
       - 返回 `{ id: row.id, phone: row.phone }`。
       - 外层 catch：若 `DomainError(BAD_CREDENTIALS)` → `recordAuthFailure` 后重抛；其他 DomainError 重抛；非 DomainError → `logger.error` 后抛 `DomainError(UPSTREAM_UNAVAILABLE,'服务暂时不可用，请稍后重试')`。
    5. `clearAuthFailures(redis, authLoginKey(phone), authLoginLockKey(phone), ...)` 与 reauth 两键；`revokeReauthTickets(redis, id)`。
    6. 返回 `{ relogin: true }`。
  - `resetPassword(userId, actor)`：
    1. `const user = await dataSource.transaction(async (manager) => { ... })`：
       - 锁定读 `USER_PASSWORD_LOCK_SQL` 参数 `[userId]`；无行 ⇒ `DomainError(USER_NOT_FOUND,'未找到该用户')`（不白烧 bcrypt）；
       - 取规范 `row.id`/`row.phone`；生成 `initialPassword = randomBytes(9).toString('base64url')` 并 `hash = await bcrypt.hash(initialPassword, 10)`（哈希失败随事务回滚并 503）；`manager.query(USER_RESET_UPDATE_SQL, [hash, row.id])`；
       - `manager.query(PASSWORD_RESET_AUDIT_INSERT_SQL, [row.id, actor, JSON.stringify({ mustChangePassword: true })])`；
       - 事务内提交前 `revokeAllSessions(redis, row.id)`（失败回滚，不返回密码）；
       - 返回 `{ id: row.id, phone: row.phone }`。
       - 非 DomainError（含 Redis 错误）→ `logger.error` 后 `DomainError(UPSTREAM_UNAVAILABLE,'服务暂时不可用，请稍后重试')`。
    3. 清理登录桶（row.phone）/reauth 桶与 `revokeReauthTickets`（best-effort warn）。
    4. 返回 `{ password: initialPassword }`。
  - `toEntityFlag` helper：`isMustChangeValue`。
- `packages/user-service/src/users/account-security.controller.ts`（新）：
  - `@Controller('users/me')`；`@Post('password') @HttpCode(200)` + `@Header('Cache-Control','no-store')`。
  - `@Headers('x-user-id') userId` 缺失/空 ⇒ `UNAUTHENTICATED(401, 'X-User-Id header is required')`。
  - 严格读取 body 对象：`oldPassword`/`newPassword` 必须为 string（缺失/非串按 D2 文案 400），忽略其余键（**不读取 body.userId/phone**）。
  - 调 `accountSecurity.changePassword(userId, oldPassword, newPassword)`；`DomainError` → `toHttpException`；返回 `{ code:0, data:{ relogin:true } }`。
  - 注册到 `UsersModule.controllers`，provider `AccountSecurityService`。
- `packages/user-service/src/users/password-policy.ts`（新）：`PASSWORD_MIN_LENGTH/MAX_LENGTH/MAX_BYTES/validatePasswordPolicy`（纯函数，AuthService/AccountSecurityService 共用，避免循环）；`RegisterDto.password` 的 MinLength/MaxLength 均使用中文 message。
- `AuthService.register` 在入口调用 `validatePasswordPolicy(dto.password)`（在注册闸/手机锁/查重/货币/落库之前；失败 BAD_PARAM 400）；保留 DTO MinLength/MaxLength。
- `users.controller.ts` `logout` 增加 `@Headers('x-user-id') userId` 并传给 `authService.logout(accessJti, dto?.refreshToken, userId)`；既有测试调用无第三参仍兼容；`AuthController.logout` 包 `try/catch → toHttpException`（Redis 故障 503/10007）。
- `packages/user-service/src/users/users.dto.ts`：`RegisterDto.password` 改 `@MinLength(PASSWORD_MIN_LENGTH, { message: '密码长度须为 6–64 字符' })` + `@MaxLength(PASSWORD_MAX_LENGTH, { message: '密码长度须为 6–64 字符' })`（5 字符也返回中文）。
- `admin-users.controller.ts`：
  - 构造器新增 `private readonly accountSecurity: AccountSecurityService`（现有测试/provider 更新）。
  - `@Post(':userId/reset-password') @HttpCode(200) @Header('Cache-Control','no-store')`（`XAdminGuard` 已对写方法强制 actor；`adminActorOf(req)`）：`userId` 非串/长度 1–36 ⇒ 400 `userId 非法：长度须为 1–36`；调 `accountSecurity.resetPassword(userId, actor)`；`DomainError` → `toHttpException`；返回 `{ code:0, data:{ password } }`。`@Get(':userId')` 等既有不变。

### 3.3 管理面网关 policy 与路由

- `admin-policy.ts`：P14：`method === 'POST' && /^\/api\/admin\/users\/[^/]+\/reset-password$/.test(p)` ⇒ `allows('super_admin','operator')`；放在 P9 之前（玩家管理组附近或风控写面附近）；`p` 已小写折叠。不匹配 `/api/admin/users//reset-password`、`/api/admin/users/a/b/reset-password`、尾斜杠（normalize 会剥尾斜杠，`u1/reset-password/` 归一后命中）、错误方法（GET 走 P8，非 GET 落 P9）。
- `gateway.controller.ts`：新路由见 §3.1。
- 测试：`admin-policy.test.ts` P14 角色矩阵/形状负例/大小写/尾斜杠/GET 不误伤/钉序（P8 之后 P9 之前或明确位置）；`gateway.controller.test.ts` reset 路由编码与 headers、change password 路由 body/不转发 Authorization/x-user-id 转出、真 app 路由登记（含静态段顺序不冲突）、mcp 门禁真 app（直接调 JwtMiddleware + 真 SessionGuard/fake Redis 版本键）；`jwt.middleware.test.ts`/`proxy.gateway.test.ts` 参数与 mcp/版本用例；`session-guard.test.ts` 版本键/非法值/Redis 故障。

### 3.4 迁移与实体

- `packages/user-service/src/migrations/1799900000005-UserMustChangePassword.ts`：
  ```ts
  import type { MigrationInterface, QueryRunner } from 'typeorm';

  export class UserMustChangePassword1799900000005 implements MigrationInterface {
    name = 'UserMustChangePassword1799900000005';

    public async up(queryRunner: QueryRunner): Promise<void> {
      await queryRunner.query(
        'ALTER TABLE `users` ADD COLUMN `mustChangePassword` tinyint(1) NOT NULL DEFAULT 0',
      );
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
      await queryRunner.query('ALTER TABLE `users` DROP COLUMN `mustChangePassword`');
    }
  }
  ```
  注释说明：列名沿用 `users` 现有驼峰（`passwordHash`/`createdAt`）；默认 0；down 对称。
- `UserEntity`：`@Column({ type: 'boolean', default: false }) mustChangePassword!: boolean;`（TypeORM MySQL boolean→tinyint(1)，与迁移列同名 `mustChangePassword`）。
- `migration.test.ts`：导入新迁移；断言 name/类名/13 位时间戳 `1799900000005` 晚于现有最新 `1799400000000`；全目录 `export class` 类名与 13 位时间戳唯一（新增门禁，扫描 `src/migrations`）；up/down 精确 SQL；确认列名 `mustChangePassword` 与实体/原生 SQL 一致（源码级一致性断言：读取 `users.entity.ts`、`account-security.service.ts`、迁移文件，断言用 `mustChangePassword`/`passwordHash` 且不含 `must_change_password`/`password_hash`）。
- `1790000000000-RiskControl.ts` 注释动作全集补 `password_reset`（仅注释；对应 `migration.test.ts` 若有精确断言同步）。
- `AuthService`/`AccountSecurityService`/`admin-users` 所有 SQL 用 `passwordHash`/`mustChangePassword`。

### 3.5 客户端实现

- `apps/client/src/net/rest.ts`：`AuthUser` 增 `mustChangePassword?: boolean`；`export function changePassword(oldPassword, newPassword): Promise<RestResponse<{relogin:true}>> { return authedRequest('POST', '/users/me/password', { oldPassword, newPassword }); }`；注释说明 10004 重放安全性与成功不重放。
- `apps/client/src/net/storage.ts`：`StoredSession` 增 `mustChangePassword?: boolean`；`KEYS.mustChangePassword='ftl.mustChangePassword'`；`saveSession` 写入 `session.mustChangePassword === true ? '1' : ''`；`loadSession` 返回 `mustChangePassword: readString(...) === '1'`（旧会话缺省 false）；`clearSession` remove。
- `apps/client/src/net/token-refresh.ts`：`doRefresh` 的 `saveSession` 增加 `mustChangePassword: stored.mustChangePassword === true`（refresh 轮换不丢强制标志）。
- `apps/client/src/stores/auth.ts`：
  - state `mustChangePassword: false as boolean`。
  - `hydrate`: `this.mustChangePassword = stored.mustChangePassword === true;` `this.page = this.mustChangePassword ? 'login' : 'lobby';` `loggedIn=true`。
  - `applySession`: 设置 `mustChangePassword = result.user.mustChangePassword === true`；`saveSession` 带上；若 true 则 `this.page = 'login'`（不调用 `navigate('lobby')`，保持当前登录页）；若 false 走既有 `navigate('lobby')`。
  - `clearLocalSession`: 重置 `mustChangePassword=false`。
  - `changePassword(oldPassword,newPassword): Promise<boolean>`：清 error；调用 `rest.changePassword`；`code===0` ⇒ `clearLocalSession('密码已修改，请重新登录')` 返回 true；`11002` ⇒ error=服务端 message||'旧密码错误'；`10006` ⇒ '尝试次数过多，请稍后再试'；`10004/10002/10005` ⇒ `clearLocalSession('登录状态已失效，请重新登录')` 返回 false；`10001` ⇒ 服务端 message||'请检查填写的内容'；`10007` ⇒ '服务暂时不可用，请稍后重试'；其他 ⇒ message||'修改密码失败，请稍后重试'；catch ⇒ '修改密码失败，请稍后重试' + reportError。
- `apps/client/src/composables/useGameSession.ts`：新增导出 `primeGameSessionFactory(socketFactory)`（只写 `storedFactory`，不建连；供 `main.ts` 强制改密状态暂不建 WS，改密后重登 `restartGameSession()` 可用）；不改既有 `startGameSession/restartGameSession` 语义。
- `apps/client/src/main.ts`：`auth.hydrate()` 后若 `auth.mustChangePassword` ⇒ `primeGameSessionFactory(socketFactory)`；否则 `startGameSession(socketFactory)`；`renewHydratedSession()` 仍调用（仅可能刷新令牌，不建 WS；refresh 保留标志）。
- `apps/client/src/components/ChangePasswordDialog.vue`：按 D7；`forced` 模式显示“退出登录”按钮（`await auth.signOut()` 后 `emit('close')`）；`forced=false` 显示关闭按钮；字段 `data`/class 供测试；样式 token 化、无裸 hex/1px、无时钟。
- `SettingsDialog.vue`：新增「修改密码」按钮（`.settings__password`）emit `openChangePassword`；保持既有测试锚点。
- `lobby.vue`/`game.vue`：`@open-change-password` 关闭设置并打开 `ChangePasswordDialog`；`@close`/`@success` 关闭；game 打开时/弹层内提示当前对局将断开（可在弹层文案非 forced 时提示；或宿主在打开前提示？简单在弹层非 forced 文案加“修改成功后需重新登录，当前对局将断开”）。
- `login.vue`：
  - 默认表单：密码字段下加 `.login__forgot` 按钮（不在 `.login__actions`），点击切换 `forgotOpen` 展示 `.login__forgot-tip` 客服指引（含换机需解绑设备说明），无输入/无请求。
  - 强制改密态：`const forcedChange = computed(() => auth.loggedIn && auth.mustChangePassword)`；当 true 时渲染 `ChangePasswordDialog forced @close="..."` 并隐藏登录/注册表单/忘记链接；`submit()` 登录成功 `signed && auth.mustChangePassword` 时仅 `recordConsent`，不 `restartGameSession()`；正常登录保持既有行为。
  - 强制改密成功后 store 清本地并回登录表单，`auth.error` 由既有 watch 显示。

### 3.6 管理后台 UI

- `admin/index.html`：
  - `#pl-detail` 面板在 `#pl-detail-body` 后增加 `<div id="pl-password-secret" class="agents-secret" hidden></div>`（只由脚本 `textContent` 填充；清空后 `hidden=true`）。
  - `#ar-action` 下拉增加 `<option value="password_reset">password_reset</option>`（`device_unbind` 既有缺口不在本批范围，spec 登记）。
- `admin/app.js`：
  - `const canPlayerWrite = () => roleOf() === 'super_admin' || roleOf() === 'operator';`（玩家视图本身只这两角色可见，仍加门面）。
  - `showPlayerDetail` 开头调用 `clearPlayerPasswordSecret()`；详情「处置」actionBar 在 `canPlayerWrite()` 时追加「重置密码」按钮；点击：
    - `confirm` 二次确认（文案：重置后将生成一次性初始密码，旧登录状态立即失效，玩家首次登录须修改密码；换新设备需另行解绑设备）；
    - 先清空隐藏旧密码容器；`resetBtn.disabled=true`；`const res = await api('/api/admin/users/' + encodeURIComponent(row.userId) + '/reset-password', { method:'POST' })`；
    - 200：写入 `#pl-password-secret`（`textContent=''` 后 append `el('p','', '初始密码（仅显示一次）：' + pwd)`、`el('p','hint','请立即转交玩家；玩家首次登录须先修改密码。如玩家换新设备登录仍提示绑定其他设备，请另行解绑设备。')`，`hidden=false`）；`showMsg('已重置密码（旧登录状态已失效）','ok')`；不调用 `showPlayerDetail`（避免清掉一次性密码）。
    - 403 → “当前角色无权重置密码”；404 → body.message||“未找到该用户”；400；handleAuth；0；“重置密码失败（HTTP …）”。
    - finally 若按钮仍在页恢复 disabled。
  - `clearPlayerPasswordSecret()`：`$('pl-password-secret')` 清 textContent、hidden=true；调用点：`showPlayerDetail` 开头、`resetPlayers`、`switchView` 离开 players、`#pl-back-btn` 返回列表、`showLoginView`/登出（经 resetPlayers）清理。
  - `resetPlayers` 清空 `#pl-password-secret`。
- `admin/style.css`：`#pl-password-secret` 复用 `.agents-secret` 样式（class 直接使用 `agents-secret` 或新增 `.player-secret` 同规则；无裸 hex）。
- 审计页签 `ar-action` 新增 option 后，`auditRiskParams`/CSV 无需改（action 自由字符串 1..16 校验已存在）。

### 3.7 日志脱敏

- `packages/shared/src/logging/redact.ts`：**同时修改两套规则**——文本规则 `SECRET_KEY` 与对象键规则 `SECRET_KEY_NAME` 均补 `oldPassword`/`newPassword`/`initialPassword` 及 `old_password`/`new_password`/`initial_password`；补 `redact.test.ts` 文本+对象正反例。修改后 `npm -C packages/shared run build`（服务侧依赖 `dist/`），并跑 shared test/lint。新代码仍严禁把 body/密码写入日志。

## 4. 测试判据

### 4.1 会话基础设施与网关

- `packages/user-service/test/session-store.test.ts`（新）：键名精确；`parseSessionVersion`（null→0、数字串、非法/负数/小数抛）；fake Redis 按 Lua 语义（SMEMBERS→DEL session keys→DEL index→INCR version）执行 `revokeAllSessions`，验证返回；`escapeRedisGlob` 转义 `\`/`*`/`?`/`[`.
- `token.service.test.ts`：fakeRedis 扩展 `get/sadd/srem/expire/eval/scan/del/incr`（或真实 Lua 语义模拟）；既有断言保持（set 次数=2 等；**【2027-01-01 第十一批注记】**签发会话对改单段 `ISSUE_SESSION_PAIR_LUA`，set 次数断言已迁移为「单次 eval + 终态键值/TTL/索引」，原期望保留历史）；新增：issuePair 写两枚 `session:{jti}` + `sadd` 索引 + 7 天 `expire` + JWT `ver=0`；显式 `expectedVersion` 签发；`mcp=true` 载荷；`rotate` 保留 `mcp`/`ver`、版本不匹配返回 TOKEN_EXPIRED 不发新对、旧 refresh 重放失败、并发只一胜；**【2027-01-01 第十批注记】**原「预/后版本变化清理新对」用例已由原子模型等价用例取代（`revokeAll` 前失配拒绝无新键 / rotate 后 `revokeAll` 删除新对+版本递增；单次 `eval` 结构断言）；`revokeAll` 删除索引内全部 jti、清索引、版本+1（真实 fake 语义）；`revoke(jti,userId)` SREM；旧令牌无 ver 视为 0 且首次版本+1 后失效；Redis 故障抛 `DomainError(UPSTREAM_UNAVAILABLE)`（issuePair/rotate/revokeAll）且不被映射为 400。
- `auth.service.test.ts`：fakeRedis 扩展（含 `REVOKE_ALL_SESSIONS_LUA` 与注册锁脚本分派）；注册/登录 user.mustChangePassword false/true（number/boolean）；登录带 `mcp` 令牌、refresh 保留；登录快照版本两段读与并发重置时序（可控 Promise：读旧行→重置提交/版本+1→登录签发带旧 ver，或新版本+新行 mcp=true）；logout 索引清理（可选 userId）；既有限流/设备/邀请码用例全绿；register/bad password DTO 策略（6–64 字符 + 72 字节）。
- `auth.controller.test.ts`：logout 可选 `X-User-Id` 透传；logout 在 `tokens.revoke` 抛 Redis 错时 HTTP 503 + 10007（不裸 500）；login 响应含新字段透传（mock 返回值）。
- `session.guard.test.ts`：单参旧调；版本键形状 `session:user:{id}:ver`；缺省0/相等/不等/非法值抛错/Redis 故障上抛。
- `jwt.middleware.test.ts`：`isActive` 调用参数 `(jti, sub, ver??0)`；`mcp=true` 对 `/api/rooms`、`/api/pay/...`、`/api/auth/reauth`、`/api/config` 403+10003 不转发；放行 `POST /api/users/me/password` 与 `POST /api/auth/logout`；非 POST/尾斜杠/编码/大小写变体拒绝（原始 path 大小写敏感）；非 mcp 旧令牌不变；版本拒绝/Redis 503；真 SessionGuard+fake Redis 合同测试（ver/mcp 字段与版本键）。
- `proxy.gateway.test.ts`：握手 `isActive(jti,sub,ver??0)`；`mcp=true` 拒绝握手 FORBIDDEN 且 disconnect/不建下游；普通旧令牌放行；版本不匹配/白名单删除 10004；Redis 故障 10007；既有设备/封禁顺序回归。
- `gateway.e2e.test.ts` 等精确断言同步。

### 4.2 玩家改密

- `account-security.service.test.ts`（新）：
  - 成功（事务内）：锁定读（规范 id）/旧密码比对/新密码策略/与旧不同/CAS 更新（`passwordHash`/`mustChangePassword=0`，sql 全文断言用驼峰列名）/预撤销 Lua（版本 +1）/清登录+reauth 桶/reauth 票据 SCAN 删除（多游标/转义）/返回 relogin；新 hash bcrypt 验证；旧 token 版本失效。
  - 旧密码错：`BAD_CREDENTIALS(11002,'旧密码错误')`，失败计数+1（reauth 桶），事务回滚无更新/无撤销；5 次后第 6 次（含正确密码）`RATE_LIMITED(10006)` 且不查库/不比较；成功后清桶重新计数。
  - 策略：5/65 字符、>72 字节（中文/emoji）、非串/空 ⇒ BAD_PARAM 不计失败不查库；new===old（旧密码正确时）⇒ BAD_PARAM ‘新密码不能与旧密码相同’不计失败；旧密码错误且 new===old(输入) 仍走 BAD_CREDENTIALS 计失败；允许连续改密（新密码再次改）。
  - 并发/失败：事务内预撤销失败 ⇒ 回滚（密码不变/无审计/503）；DB commit 失败后撤销已生效（安全）；Redis 限流读写故障 fail-open+warn；Redis 版本读/签发故障 503；bcrypt 异常包装 503；用户不存在 404；路径大小写差异使用规范 row.id/phone 做 Redis 键/清理。
  - `users.repository.test.ts`：`findByIdForShare` 使用 `SELECT ... FOR SHARE` 并归一 mustChangePassword；无行 null。
  - 源码/SQL 一致性：断言服务 SQL/迁移/实体使用 `mustChangePassword`/`passwordHash`，不含 snake 变体。
- `account-security.controller.test.ts`（新，真 Nest/手搭）：缺 `X-User-Id` 401+10002；伪造 body userId/phone 时 service 仅收到头 userId；body 类型错误 400 文案；成功 200 `{code:0,data:{relogin:true}}` + `Cache-Control: no-store`；DomainError 状态映射（400/401/404/429/503）；路由 `/api/users/me/password` 注册。
- `password-policy.test.ts`（或合并）：边界 5/6/64/65 字符、72/73 字节、多字节样例、错误文案。

### 4.3 管理面重置与网关

- `admin-users.controller.test.ts`：`POST /api/admin/users/:userId/reset-password` 真 Nest 管线：缺 `X-Admin`/非1 401；缺/非法 `X-Admin-Actor` 401；userId 长度 0/37 400 零服务 IO；服务返回 `{password}` 200 信封+`Cache-Control: no-store`；404/500 映射；构造器/provider 更新；GET 详情/lookup 既有回归。
- `account-security.service.test.ts` reset：生成 12 位随机不同密码；事务锁读/更新/审计 INSERT SQL 全文（驼峰列名，`action='password_reset'`，detail `{mustChangePassword:true}` 不含密码/哈希）；用户不存在回滚零审计；事务内预撤销失败回滚（密码不变/无审计/503）；不存在用户不消耗 bcrypt；成功新 hash bcrypt 验证、mustChange=1、审计 actor/detail、清桶/reauth 票据；规范 row.id/phone 用于 Redis/审计/扫描（路径大写）。
- `api-gateway`：`admin-policy.test.ts` P14 正反/形状（多段/空段/尾斜杠归一/大小写/GET 不误伤/错误方法落 P9）/源码钉序；`gateway.controller.test.ts` reset 编码/headers/无 body、改密转发 body/不转发 Authorization/x-user-id、真 app 路由登记、mcp 门禁与版本（真中间件链）；`session-guard.test.ts`/`jwt.middleware.test.ts`/`proxy.gateway.test.ts` 见 4.1。
- admin 静态/探针：
  - `verify-admin-static.mjs`：作用域化断言（从 `function resetPlayerPassword` 到下一个函数/块的片段含 `/api/admin/users/`、`/reset-password`、`重置密码` 请求；HTML `#pl-password-secret` 存在；`#ar-action` 片段含 `password_reset` option；`showPlayerDetail` 块含 `重置密码`/`clearPlayerPasswordSecret`；不依赖代理页已有字符串），并加反向判别（截取代理函数片段不应满足玩家页断言或使用独立标识）。
  - `admin-players-probe.mjs`：reset 专用桩**放在**通用 `/api/admin/users/` 桩之前；点击详情「重置密码」→ confirm → 断言 POST 路径、状态提示、`pl-password-secret` 显示一次性密码与转交/首登/换机提示；重新打开详情后容器清空；切换视图/登出清空；`errors.length===0`。
  - `scripts/admin-config-tabs-probe.mjs` 不需改（无配置键）。

### 4.4 客户端

- `apps/client/test/account-security.test.ts`（新）：
  - `rest.changePassword` POST `/users/me/password`、body 仅两键、Bearer、信封解析。
  - `storage` 保存/读取/清除 `mustChangePassword`；旧会话无字段 false；`token-refresh.doRefresh` 轮换后保留 true（不丢）；`loadSession` 精确断言更新既有测试。
  - auth store：`applySession` true 不跳大厅/page=login/持久化；false 照旧 lobby；`hydrate` true 保持 login；`clearLocalSession` 清标志；`changePassword` 成功清本地+错误文案+销毁 WS 钩子+回 login；失败码映射（11002/10006/10001/10004+10002+10005 清会话/10007/未知/网络异常入 reporter）；10006 用业务码断言。
  - `ChangePasswordDialog`：三字段默认 password；各显示/隐藏切换；客户端预检非空/6–64/两次一致/与旧相同；成功 emit success；失败显示 `auth.error`；busy 禁用防双击；forced 标题/无关闭且遮罩/ESC 不关闭/退出登录调用 signOut；非 forced 关闭按钮；游戏文案提示对局断开。
  - `SettingsDialog`：新增 `.settings__password` emit `openChangePassword`，既有开关/音量/协议 emit 不变；lobby/game 宿主打开弹层（挂载或源码断言）。
  - login 页：默认 2 输入/1 主按钮锚点不变；`.login__forgot` 点击显示客服指引（含换机解绑提示）且无请求/无输入；forced 态显示强制改密且登录成功不 `restartGameSession`；正常登录流程/`primeGameSessionFactory` + 重登 `restartGameSession` 可用性；`main.ts` 源码/逻辑断言强制态不建 WS。
  - 静态闸：`source-boundary.test.ts`/`animations.test.ts`/`import-meta-guard.gate.test.ts`/`entry-mainjs-rewrite.gate.test.ts` 保持绿；新组件无 innerHTML/v-html、无裸 hex/1px、无 setTimeout/setInterval。
- 更新既有精确断言：`packages/api-gateway/test/{jwt.middleware,proxy.gateway,gateway.e2e}.test.ts` 的 `isActive` 参数；`apps/client/test/{auth-flow,auth-ui-wiring,storage,connection-silent-renew,session-restart,user-profile}.test.ts` 的 `loadSession` 精确对象/存储字段（统一加 `mustChangePassword:false`）；`token-refresh` 测试补保留 true 断言；`auth-ui-wiring` 登录成功 `loadSession` 同步。

### 4.5 迁移与全量回归

- `packages/user-service/test/migration.test.ts`：新迁移 name/类名/13 位时间戳唯一 + 全目录唯一门禁；up/down 精确 SQL（`mustChangePassword`）；旧迁移与 7 列断言不变；`risk_actions` 动作注释/断言同步；`UserEntity`/SQL 列名一致性。
- `packages/shared/test/redact.test.ts`（或现有日志脱敏测试）：新键正反例。
- 回归命令（无 pnpm）：`npm -C packages/user-service test`、`npm -C packages/api-gateway test`、`npm -C apps/client test`、`npm -C apps/client run lint`、`npm -C packages/user-service run lint`、`npm -C packages/api-gateway run lint`、`npm -C packages/shared test`、`npm -C packages/shared run lint`、`npm -C packages/shared run build`、`npm -C packages/protocol test`、`npm -C packages/protocol run lint`、`node scripts/verify-admin-static.mjs`、`node scripts/admin-players-probe.mjs`、`node scripts/admin-config-tabs-probe.mjs`（保持绿）、`npm -C tools/conformance test`、`npm -C tools/conformance run lint`。无 Docker 不跑真栈 conformance。
- 工作区干净、每任务独立 commit（带 CLAUDE.md attribution）。

## 5. 错误处理与边界

- 错误码/状态：新密码非法/与旧相同/体字段非法 `10001` 400；旧密码错误 `11002` 401（“旧密码错误”）；旧密码失败锁 `10006` 429（“尝试次数过多，请稍后再试”）；缺失/伪造身份 `10002` 401；未找到用户 `11004` 404；`mcp` 门禁 `10003` 403（“首次登录请先修改密码”）；Redis 会话/版本/签发故障 `10007` 503（TokenService/AccountSecurityService 统一包装，不得退化为 400）；Redis 限流读写故障 fail-open（既有）。
- 不泄露信息：不返回/不日志密码、哈希、旧密码；审计 detail 只含 `{mustChangePassword:true}`；响应 `Cache-Control: no-store`；shared 脱敏补键；admin 一次性密码只在专属容器显示一次，切换/重开详情/离开视图/登出即清空。
- 客户端：所有网络/技术异常转人话；不把 `e.message` 拼给玩家；改密成功强制清本地会话（当前会话不保留）；强制改密本地状态 + 令牌 `mcp` 双重防线；强制态提供退出登录；无短信/验证码入口。
- 兼容：增量迁移默认 0 不影响存量用户；旧令牌缺 `ver` 按 0；旧无索引会话由版本兜底；旧客户端忽略 `mustChangePassword` 时受服务端 `mcp` 403 限制；设备绑定保留；refresh 轮换/登出既有回归保持。
- 性能/Redis：每次签发多 1 次版本读 + 2 写 + SADD/EXPIRE；登录因竞态修复多 1 次 `findByIdForShare`（`FOR SHARE` 与密码事务串行）；网关每请求多 1 次版本 GET（已有 Redis 依赖）；`revokeAll` Lua O(活跃会话数)；索引 TTL 7d；`ver` 键无 TTL（仅吊销过的用户）；Redis 需持久化/避免淘汰版本键（运维文档）。
- **显式安全残余**（写入 spec/交付报告）：
  1. 已建立 WS 连接不因改密/重置/登出主动断开（R28 同族）；旧连接在下一次握手/HTTP 或空闲回收失效；客服重置用于盗号止损时，攻击者已建连的 WS 在断开前仍可操作/接收；另案评估跨服务 pub/sub 踢线。**【2026-12-31 第五批注记 · 部分关闭】**改密/客服重置/封禁已实现跨服务 pub/sub 实时踢线（`session:revoked` + 网关独立订阅连接 + 握手登记后二次复核 + `system.error{reason}` 客户端清本地会话），封禁另有 room `game.*` 封禁旗兜底；**残余继续接受**：pub/sub at-most-once 丢事件不补投、`system.error` best-effort 帧丢失退化既有死态、**登出**不发布事件（客户端自断，不踢其他设备）、Redis 整体不可用时 ban 旗写+publish+room 旗读 fail-open 组合不实时生效（F-07）、延迟 ban 在 unban 后可能误踢新登录（低频）。详见 `2026-12-31-session-revocation-realtime-design.md` §5 与台账 N53/R28 注记。**【2026-12-31 第七批注记 · 登出闭环】**登出成功后已发布 `session:revoked` `{userId, reason:'logout', jti:accessJti}`，网关按 userId+jti 精准踢本会话本地 WS（多副本各自本地、其他设备不受影响），新客户端收到 `reason:'logout'` 静默清本地；保留残余：at-most-once、`system.error` best-effort、REST 轮换 access 后旧 jti 其它页签不命中、旧客户端协议拒绝 `logout`。【2026-12-31 第八批注记 · 会话族 sid 收窄】新令牌登出按 `sid` 撤销同族全部 jti（含 rotate 遗留旧 access），事件带可选 `sid`，网关按 `jti` 精确或 `sid` 相等踢线；残余收窄为 legacy/旧实例混跑降级、索引丢失、EVAL 响应歧义、并发窗口、多页签 R35、边界输入、at-most-once/best-effort、旧客户端（详见 2026-12-31-session-sid-family spec §5）。**【2027-01-01 第十一批注记 · 登录签发原子化】**`issuePairAtVersion` 改单段 `ISSUE_SESSION_PAIR_LUA` 原子写入两键+索引+TTL，关闭登录签发四条非原子写入残余；保留快照版本语义与 EVAL 响应歧义/legacy/索引丢失/多页签等残余。**【2027-01-01 第十二批注记 · 设备解绑踢线】**管理员「解绑设备」提交后发布 `session:revoked {userId, reason:'device_unbind'}`（第十二批内部原因；无 version/jti/sid），网关按既有 `revoked` 文案（`10004` + 「登录状态已失效，请重新登录」）踢该用户本地全部 WS，客户端零改动清本地回登录；只踢 WS 不吊销令牌/不递增版本；旧设备 refresh/密码静默首绑抢回（U9）与迟到事件误踢、滚动升级旧网关忽略、at-most-once 残余登记；改密/重置/登出/封禁既有踢线与 `system.error.reason` 三值不变。**【2027-01-02 第十三批注记 · 设备解绑旧设备 7d 拒绝与迟到事件 at 过滤】**`DeviceBindingsService.unbind` 提交后在开关开时 SET `risk:unbind:{userId}`=旧设备（TTL 7d）→ DEL `risk:binding` → 发布带 `at` 的 `device_unbind`；REST `checkOrBind` 与网关 WS 握手同口径拒绝旧设备 11005（新设备首绑清标记；无 deviceId/Redis 故障 fail-open；无 admin 清除手柄；不 revokeAll）；`banned`/`device_unbind` 内部事件带可选 `at`（epoch ms≥1e12；发布前捕获），网关 meta 记 JWT `iat` 跳过 `iat*1000 > at` 新会话（缺省全踢；同秒/时钟/旧兼容残余登记）；`system.error.reason` 三值/protocol/client 不变。详见 `2027-01-02-batch13-registration-retry-local-fail-unbind-reclaim-design.md`。**【2027-01-02 第十四批注记】**设备解绑标记新增管理详情只读展示（`unbindMarker` 旧设备+剩余 TTL）与 `DELETE /api/admin/risk/users/:userId/device-unbind-marker`（P-r6 super_admin|operator，只 DEL `risk:unbind`，审计 `unbind_clear`，幂等 200 缺标记不 404，先审计后 DEL，失败 warn 不翻错，不删绑行/不动令牌/不 revokeAll）；`unbind_clear` 入动作全集/审计下拉；残余见第十四批 spec §5。
  2. 事务内预撤销成功后 DB commit 失败：旧会话已吊销但密码未变（安全方向；用户重新登录旧密码）。
  3. 真实 Redis/Lua 未在本机验证（无 Docker/Redis）：已增 opt-in 契约测试 `REDIS_CONTRACT_URL`（不设则 skip），权威轮/有 Redis 环境必须执行；fake 语义不能替代真实 EVAL。
  4. 版本键丢失/Redis 重启无持久化：`ver>0` 令牌全部失效（fail-closed）；上线后 7 天内 legacy `ver=0` 令牌在无索引且版本键丢失时可能复活（要求 Redis 持久化并禁淘汰版本键）。
  5. 并发重置后提交者生效，先返回的初始密码失效（文档告知客服）。
  6. 玩家自改密不写 `risk_actions` 审计。
- 真栈 conformance 未运行（本机无 Docker）；既有 slice-06 登录/刷新/登出回归待权威轮。

## 6. 风险

- 网关 `JwtMiddleware`/WS 握手改动影响所有玩家流量：必须保持旧令牌无 `ver` 兼容（按 0）与既有 Redis 故障 fail-closed；`isActive` 参数改动波及多处 mock 精确断言，需一次性同步；`mcp` 门禁不可遗漏 WS 或未来路由，允许路径显式测试。
- `TokenService.rotate` 原子占用仍靠 `DEL`：版本校验/索引清理/签发后复核不能破坏“DEL 返回 1 才成功”；并发轮换测试必须仍恰好一胜；实现时不得在 rotate 再次现读版本签发。
- 登录 `FOR SHARE` 依赖 MySQL 8（现有迁移/排序规则要求 MySQL 8）；假 repo 测不到锁语义，需在仓库测钉住 SQL 文本并依赖真库权威轮。
- 登录两段读 + 版本快照需用可控 Promise 测试并发重置，否则测试假绿。
- Redis Lua 在 fakeRedis 中若不按语义模拟会造成假绿：夹具必须执行删除/版本语义；Lua 最小化、参数为 key/常量。
- `users` 列名驼峰（`passwordHash`/`mustChangePassword`）：任何 snake_case SQL 都会真库 `Unknown column`；用测试全文与源码一致性断言钉死；迁移基线 `1799400000000`。
- 迁移 `ALTER TABLE users ADD COLUMN` 在 MySQL 8 常量默认值秒级；down 删列会丢失标志（运维文档注明先在维护窗/确认无强制改密用户再回滚）。
- 静态闸假绿：`verify-admin-static` 已有代理 `/reset-password` 与账号审计 `password_reset` 串，必须按新函数/新 HTML id/`#ar-action` 块作用域断言；`admin-players-probe` reset 桩必须先于通用 `/api/admin/users/` 桩。
- 客户端 `StoredSession.mustChangePassword` 与 `token-refresh.saveSession` 全链路易漏；用测试逐段钉住。
- 测试范围大：user-service (`auth`, `users`, `session-store`, `migration`)、api-gateway、shared、client、admin 探针；每任务先红后绿。

## 7. 涉及文件

- user-service：`src/auth/session-store.ts`（新）、`src/auth/auth-rate-limit.ts`（新，或纯 helper）、`src/auth/token.service.ts`、`src/auth/auth.service.ts`、`src/users/password-policy.ts`（新）、`src/users/account-security.service.ts`（新）、`src/users/account-security.controller.ts`（新）、`src/users/admin-users.controller.ts`、`src/users/users.controller.ts`、`src/users/users.module.ts`、`src/users/users.entity.ts`、`src/users/users.dto.ts`、`src/migrations/1799900000005-UserMustChangePassword.ts`（新）、`src/migrations/1790000000000-RiskControl.ts`（注释）、对应 `test/*`
- api-gateway：`src/auth/session.guard.ts`、`src/auth/jwt.middleware.ts`、`src/auth/public-paths.ts`、`src/gateway/proxy.gateway.ts`、`src/gateway/gateway.controller.ts`、`src/auth/admin-policy.ts`、对应 `test/*`
- shared：`src/logging/redact.ts`、对应 `test/*`
- admin：`admin/app.js`、`admin/index.html`、`admin/style.css`、`scripts/verify-admin-static.mjs`、`scripts/admin-players-probe.mjs`
- client：`src/net/rest.ts`、`src/net/storage.ts`、`src/net/token-refresh.ts`、`src/stores/auth.ts`、`src/composables/useGameSession.ts`、`src/main.ts`、`src/components/ChangePasswordDialog.vue`（新）、`src/components/SettingsDialog.vue`、`src/pages/login/login.vue`、`src/pages/lobby/lobby.vue`、`src/pages/game/game.vue`、对应 `test/*`
- docs：`docs/design.md`、`docs/ops/first-deploy.md`、`docs/client-protocol.md`；本 spec 与 `docs/superpowers/plans/2026-12-31-account-security.md`

## 8. 审查记录

### 设计对抗审查（2026-12-31，独立 reviewer）

分级发现与处置：

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| 1 | 阻断 | `users` 实际为驼峰列 `passwordHash`/`createdAt`；spec 迁移/实体/重置 SQL 用 snake_case 会真库 `Unknown column`，fake SQL 测试会固化错误 | 已改 D5/D8/§3.4：列名统一 `mustChangePassword`/`passwordHash`；迁移/实体/原生 SQL 同步；加源码/全文一致性断言；修正 docs 列名 |
| 2 | 阻断 | 登录/改密/重置/轮换存在 TOCTOU：旧行+新版本可绕过重置强制改密；改密与重置可双写覆盖；rotate 竞态/旧无索引 refresh 返回死令牌 | 已改 D4/D5/§3.1/§3.2：登录“初始查 id→版本快照→`findByIdForShare`（`FOR SHARE` 与密码事务串行）→按快照版本签发”；改密/重置事务内行锁 + CAS + 预撤销；rotate 显式版本签发 + 前后复核 + 失败清理；补并发时序测试与 repository SQL 测试 |
| 3 | 阻断 | 客户端 ref 轮换 `doRefresh` 丢 `mustChangePassword`；`main.ts` 强制态仍建 WS；10004/10002/10005 未清会话导致强制弹层卡死；files 清单漏 `token-refresh.ts`/`main.ts` | 已改 D7/§3.5/§4.4/§7：`token-refresh` 保留标志；`main.ts` 强制态 `primeGameSessionFactory` 不建 WS；失效码清本地回登录；forced 提供退出登录；清单补齐 |
| 4 | 阻断 | spec 文本损坏（残留思考/工具调用）、迁移基线写错、测试清单不全 | 已重写 spec 清除残留；迁移基线改 `>1799400000000`；补客户端/网关/静态闸/迁移全量测试清单 |
| 5 | 高 | 允许新密码=旧密码可让“临时密码原样改密”绕过首登强制 | 已改 D2/§3.2：新≠旧（旧密码验证通过后判定，不算失败）；客户端预检同步；补测试 |
| 6 | 高 | “先写 DB 再 revokeAll”失败窗口与审计 `sessionsRevoked:true` 失实 | 已改 D6/§3.2：事务内行锁后预撤销（失败回滚）→ commit；登录 `FOR SHARE` 串行；审计 detail 仅 `{mustChangePassword:true}`；补故障测试与残余登记 |
| 7 | 高 | 已建 WS 连接不因重置断开，盗号止损承诺缺口 | 已改 §1.2/D9/§5：显式安全残余（与登出/封禁同族，不宣称实时断连），另案 pub/sub 踢线；写入交付报告 |
| 8 | 高 | 管理重置用路径字符串做 Redis 键，大小写排序规则可能撤销错键 | 已改 D6/§3.2：一律以锁定读返回的规范 `row.id`/`row.phone` 作为 Redis 键/审计/扫描来源；补大小写用例 |
| 9 | 高 | 静态闸/探针假绿（代理已有 `/reset-password`/`password_reset`）；探针通用 `/api/admin/users/` 桩遮蔽 reset；跨服务字段契约无测试 | 已改 §3.6/§4.3：作用域化断言（新函数块/`#pl-password-secret`/`#ar-action`）；reset 桩前置；两侧键/载荷及真 SessionGuard 合同测试 |
| 10 | 高 | 6–64 字符与 bcrypt 72 字节截断不一致（多字节等价密码） | 已改 D2/§3.2：UTF-8 ≤72 字节上限 + 文案；注册/改密统一；多字节测试；客户端服务端权威 |
| 11 | 高 | TokenService Redis 新异常从 controller 冒泡成 400 而非 503 | 已改 D4/§3.1/§5：TokenService/AccountSecurityService 包装 `DomainError(UPSTREAM_UNAVAILABLE)`；补故障用例；保留限流 fail-open |
| 12 | 高 | 一次性密码展示生命周期/换机解绑/退出清理未定 | 已改 §3.6/D7：专属容器 `#pl-password-secret`、重开详情/切视图/登出/重置前清空；提示首登改密与换机解绑；`no-store`；probe 断言 |
| 13 | 低 | P14 形状闸比单段更宽 | 已改 D6/§3.3：严格正则单段非空 userId；补多段/空段负例 |
| 14 | 低 | 迁移基线/动作全集注释/`risk_actions` 唯一性 | 已改 D8/§3.4：基线 `1799400000000`；全目录唯一门禁；注释补 `password_reset` |
| 15 | 低 | logout 未透传 `X-User-Id` 清索引 access 成员 | 已改 §3.2/§7：控制器读取并传可选 userId；补测试 |
| 16 | 低 | `mcp` 白名单未钉方法/形态/大小写/编码 | 已改 D5/§3.1：`(method,path)` 精确白名单 + 负例测试 |
| 17 | 低 | 版本值非法归 0、版本键丢失记忆规模描述不准 | 已改 D4/§3.1：非法值抛错 fail-closed；版本键只针对吊销用户；Redis 持久化文档 |
| 18 | 低 | reauth SCAN 转义/多游标/并发窗口 | 已改 D9/§3.2：先转义 `\` 再 `*?[]`；多游标测试；残余登记 |
| 19 | 低 | 客户端 429 与业务码 10006 混淆；注册文案英文 | 已改 D2/D7/§4.4：客户端按 `ErrCode.RATE_LIMITED`；RegisterDto 中文 message；文案同步 |
| 20 | 低 | 强制改密/游戏内改密 UX 与对局断开未说明 | 已改 D7/§3.5：forced 退出登录；游戏改密提示断开；客户指引含换机解绑 |
| 21 | 低 | `ar-action` 缺 `device_unbind`、两处 `password_reset` 同名易混 | 已改 §3.6：仅补玩家侧 `password_reset`，`device_unbind` 既有缺口登记不在本批；文档说明两类审计；静态断言限定 `#ar-action` |
| 22 | 低 | shared 脱敏对象键不覆盖 `oldPassword` 等 | 已改 D8/§3.7：补键与测试；`no-store` |
| 23 | 低 | 测试夹具/精确断言遗漏（fakeRedis、isActive 参数、loadSession 对象、探针桩顺序） | 已改 §4/§6/§7：逐项列明并纳入任务计划 |
| 24 | 低 | 玩家自改密无审计、并发重置后写生效未登记 | 已改 D9/§5：明确自改密不写审计；并发重置后提交者生效并文档告知 |

结论：阻断项与高优先级项全部处置或明确登记；修订后进入实现计划。

**【2027-01-03 第十五批注记 · 设备解绑标记读取与清除审计】**`risk:unbind:{userId}` 读取改单段 Lua（`READ_UNBIND_MARKER_LUA`：get+pcall pttl；空串按旧语义、get/wrongtype/非串/畸形 ⇒ readFailed、pttl 失败 ⇒ deviceId+remainingTtlMs null+warn 含原因；无新键）；`unbind_clear` 审计 detail 增 `outcome`（INSERT attempted → DEL → 按 insertId UPDATE cleared/del_failed；UPDATE 失败/0 行/缺 insertId 只 warn 保留 attempted；INSERT 失败 500 不 DEL；服务端同请求回填 audit detail 为受控例外）；响应仍 200 `{ok:true}`、无标记 no-op/缺标记不 404/不删绑行/不改令牌/不 revokeAll 不变；滚动旧 pod 两跳/新 pod Lua 兼容。详见 `2027-01-03-batch15-refund-unknown-reconcile-unbind-audit-orphan-pending-design.md`。
