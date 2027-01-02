# 会话与权限实时失效闭环设计（2026-12-31）：管理面令牌吊销 / 玩家实时踢线 / 审计收口

> 批次：第五批（非增长）。起点 `dev` = `4e85468`（第四批玩家账号安全闭环已合入本地 dev）。
> 流程：`docs/dev-process.md`（需求 → spec → 设计对抗审查 → 修订 → plan → 计划对抗审查 →
> TDD → 代码审查 → 全量验证）。
> 本批**不做**：增长体系、支付渠道扩展、新配置键、短信验证码/申诉、真栈 conformance 运行（无 Docker 时只做静态/单测并登记边界）。

## 0. 背景与现状核对

已核对代码与既有登记：

1. **管理令牌（S1 对象）**
   - `packages/config-service/src/config/admin-auth.service.ts`：`ADMIN_TOKEN_TTL_SECONDS = 7200`（2h）；
     `signToken` 只签 `{ sub, username, role }` + `aud:'ftl-admin'`，无 `jti`、无会话白名单、无版本声明。
   - `packages/api-gateway/src/auth/admin.middleware.ts`：第 4 步验签、第 5 步校验 `sub/username/role`、
     第 6 步 policy、第 7 步注入 `X-Admin`/`X-Admin-Actor`/`X-Admin-Roles`；**不查账号 status/role，也不查 Redis 会话**。
     ⇒ 停用/改角色/重置口令后旧令牌在 ≤2h 内仍按签发时 role 行权。
   - 活跃写面：
     - `packages/config-service/src/admin/admin-accounts.service.ts` 的 `update()`（PATCH role/status/password，
       自锁三闸 + 审计 + 事务）—— 目前无任何令牌吊销；目标行读取无 `FOR UPDATE`。
     - `packages/config-service/src/admin-reset.ts`（hatch CLI 复位：换哈希 + 强制 active + 审计，无吊销；CLI 无停用动作；SELECT 无 `FOR UPDATE`）。
   - 既有登记：`deviation-ledger.md` **N53**（停用/改角色后旧管理令牌 TTL 内仍有效，2026-10-05 登记接受，设计 §11 R1）；
     `design.md` §7.5 管理面。
2. **玩家会话（S2 对象）**
   - `packages/user-service/src/auth/session-store.ts` 已有 `session:{jti}`、`session:user:{userId}`（SET 索引）、
     `session:user:{userId}:ver`、`REVOKE_ALL_SESSIONS_LUA`（返回 `{删除数, 新版本}`）。
   - `AccountSecurityService.changePassword/resetPassword` 事务内预撤销（版本 +1），但**不发布任何跨服务事件**。
   - `ReviewsService.applyAdminAction` 事务提交后写 `risk:banned:{userId}`（TTL 90d），但**不发布事件**；
     解封 `unban` 删旗。
3. **网关 WS（S2 对象）**
   - `packages/api-gateway/src/gateway/proxy.gateway.ts`：维护 `clients` Set 与 `peerSockets`（按 `client.id`），
     **无 userId → socket 索引**；握手校验 R24/R26/`mcp`/封禁旗/设备绑定，但已建立连接不因登出/改密/重置/封禁断开（R28 残留）。【2026-12-31 第七批注记】登出/改密/重置/封禁均已实现实时踢线（登出按 userId+jti 精确匹配、改密/重置按版本过滤、封禁全踢；见本文件 §5 第七批注记）。【2026-12-31 第八批注记】JWT 增会话族 `sid`，`session:{jti}` 值改存 `sid`，登出按 sid 撤销同族全部 jti（含 rotate 遗留旧 access），事件增可选 `sid`，网关 socket 元数据增 `sid` 并按 `jti` 精确或 `sid` 相等匹配（见新 spec 2026-12-31-session-sid-family）。
   - `packages/api-gateway/src/config/config-cache.service.ts` 明确：共享 `REDIS` provider 被 SessionGuard/限流/WS 名额共用，
     **不得向其 subscribe**；订阅需独立 `new Redis(...)` 连接并在 `ready` 重订。
4. **room-service（S2 兜底）**
   - `packages/room-service/src/gateway/message.router.ts` 只在 `room.match`/`room.join` 前读 `risk:banned:{userId}`；
     `game.bid/play/pass/reconnect/resync/trustee` 等游戏内消息**未读封禁旗**（仅每消息读 `risk:limit` 限流档）。
5. **客户端（S2 对象）**
   - `apps/client/src/net/session.ts` 的 `system.error` 推送只消费 TOAST/未登记码；BACK_TO_LOBBY 码的推送被忽略（只进 store）。
   - `apps/client/src/net/socket.ts` 断线 `io server disconnect`：`10004` 走静默续期（refresh 失败 → `session_expired` 终态），
     `11003` 走 `server_rejected` 死态；**均不会自动清本地会话回登录页**。
   - `stores/auth.ts` 已有 `sessionEnded(message)` → `clearLocalSession`（调 `stopSessionHook` 销毁 WS、清 storage、回登录页并写 `error`）。
6. **管理后台（S3）**
   - `admin/index.html` 的 `#ar-action` 下拉有 7 个既有动作 + `password_reset`，**缺 `device_unbind`**（第四批登记未补）。
   - 玩家自改密目前只记无敏感信息的应用日志，不写 `risk_actions`（第四批 D9 决定）。
7. **真实 Redis 契约**：`user-service/test/session-store.redis-contract.test.ts` 已用 `REDIS_CONTRACT_URL` opt-in（未设则 skip）；
   本机无 Redis 时不能执行真实 EVAL。
8. **conformance slice-19（管理面 RBAC/审计）**：`tools/conformance/src/slices/slice-19-admin-rbac-audit.ts` 用 dev 默认密钥直接伪造
   `aud=ftl-admin` 的完整 claims 作为 G3 正对照（无 `jti`/无 Redis 会话）；G2 停用再复启 viewer 后沿用旧 `viewerToken`；
   G6 并发互降后沿用可能已被吊销的 `adminToken`/`supToken`。本批管理令牌吊销会使其在权威轮变红，**必须同步修订 slice-19**（见 §3.10）。

### 既有登记处置结论（先裁决）

| 登记 | 原状态 | 本批结论 | 依据 |
|---|---|---|---|
| **N53** 管理令牌 TTL 窗口 | 已关闭（= 裁决接受 + 落盘，非修复） | **实质修复并关闭残余**：管理令牌加 `jti` + `ver` + Redis 会话白名单/索引/版本键；停用/改角色/重置口令/CLI 复位在事务内撤销（版本 +1）；网关验签后校验会话与版本；登录用 `FOR SHARE` + 版本原子签发；Redis 故障 fail-closed。旧无 `jti` 令牌升级后需重登。保留 N53 历史记录并在台账追加实修说明。 | 本 spec §1–§3 |
| **R28 / 第四批 WS 残余** 已建 WS 不断开 | 接受（第四批 spec §5 显式残余） | **部分关闭**：改密/客服重置/封禁触发 pub/sub 实时踢线（独立订阅连接、只踢匹配用户；事件带 `version` 避免误踢新登录）；封禁另有 room 消息级兜底；网关登记索引后二次复核关闭握手 TOCTOU。**继续接受**：pub/sub at-most-once 丢事件时改密/重置的已建连接可能在下次握手/HTTP/空闲回收前仍存活；`system.error` 为 best-effort 帧（丢失时客户端退化为既有 `server_rejected` 死态，不自动清场）；**登出**不踢线（单会话登出且客户端自断，不踢其他设备；如需按 jti 踢线另案设计）。**【2026-12-31 第七批注记 · 再收窄】**登出已发布 `logout` 事件并按 `userId`+access `jti` 精准踢本地 WS（帧 `reason:'logout'` 客户端静默清场；不影响其他设备）；D5「管理端服务端 logout 不做」已实现（`POST /api/admin/logout` 单会话撤销）。继续接受：at-most-once、`system.error` best-effort、REST 轮换 access 后旧 jti 其它页签不命中、旧客户端协议拒绝 `logout`。**【2026-12-31 第八批注记 · 会话族 sid 收窄】**新令牌登出撤销同 `sid` 全部 jti（含 rotate 遗留旧 access）并发布带 `sid` 的 `logout` 事件，网关按 `jti` 精确或 `sid` 均非空且相等踢本地连接（覆盖同族轮换连接）——「旧轮换 access 登出后仍有效」与「REST 轮换后 WS 旧 jti 不命中」在新令牌下关闭。继续接受：legacy 无 sid 链/旧 user-service 混跑或回滚 rotate 降级（旧轮换 access 至 TTL）、索引丢失（旧轮换 access 至 TTL，无版本兜底）、EVAL 响应歧义、logout/rotate 并发窗口、多页签 R35、直接调用边界输入、at-most-once、`system.error` best-effort、旧客户端协议拒绝 `logout`。**【2027-01-01 第十批注记 · logout/rotate 并发窗口关闭】**rotate 改为单段 Lua 原子化，与 logout 族/`revokeAll` 任意串行序不留同 sid 新对（见 2027-01-01-batch10 spec），其余残余保留。 | 本 spec D6–D10、§5；第七批 spec 2026-12-31-logout-session-revocation；第八批 spec 2026-12-31-session-sid-family |
| **N36** `game.start` 失败降级 | 已关闭（P15：文档 + 用例钉现状） | **维持不变（继续接受/不改语义）**：与令牌吊销/实时踢线无关，本批不触碰。 | 台账 N36、design §4.3 |
| 玩家自改密审计 | 第四批 D9：不做 | **继续不做并登记**：不写 `risk_actions`（避免与风控处置动作语义/看板分母混淆）；已有应用日志。 | 本 spec D11 |

## 1. 范围

### 1.1 做

| 片 | 内容 |
|---|---|
| S1 管理面令牌吊销 | config-service 新增 `admin-session-store.ts`（会话键/索引/版本键/Lua 原子签发与撤销）；`AdminAuthService` 签发含 `jti` + `ver`，登录用 `FOR SHARE` 锁定读 + 事务内版本快照 + 原子「校验版本并写会话」Lua；登录写会话失败 fail-closed 503/10007；`AdminAccountsService.update` 目标行 `FOR UPDATE`，在事务内对 role/status/password 变更预撤销（删会话 + 版本 +1；失败回滚 503/10007）；hatch CLI 复位 `FOR UPDATE` + 事务内撤销；网关新增 `AdminSessionGuard`，`AdminAuthMiddleware` 在 claims 校验后校验会话（含 sub/role/ver 一致性），Redis/损坏 fail-closed 503/10007，缺失/失效/版本不符 401/10005；不改四角色 policy 矩阵与自锁三闸。 |
| S2 玩家实时踢线 | user-service 新增 `session-revocation.ts`（频道 `session:revoked`、payload `{userId, reason, version?}`、非阻塞发布）；改密/重置（带新版本）/封禁提交后发布（失败只 warn）；解封不发布。网关新增独立 Redis 订阅服务 `SessionRevocationSubscriber`（禁止复用共享 `REDIS`；`ready` 重订；关停闸）；`ProxyGateway` 增加 `userId → Socket` 索引（带 `{jti, ver}` 元数据；断线/清理/停机同步清理）、验签后登记并二次复核会话/封禁（关闭握手与撤销 TOCTOU）、`kickUserForRevocation`（按 `reason` 映射码，改密/重置只踢 `ver < event.version` 的旧连接，封禁全踢；`validateOutbound` 校验后尽力发 `system.error`（带 `reason`）并投递宽限后断开、清理下游连接）；多副本各自只关本实例匹配连接。 |
| S2 协议/客户端 | `protocol` 的 `system.error` 增加可选 `reason?: 'revoked' \| 'banned'`（不新增错误码）；网关主动踢线带 `reason`；客户端 `session.ts` 收到带 `reason` 的 `system.error` 经新回调 `onSessionKicked` → `useGameSession` **按 `reason` 选择文案**并调 `auth.sessionEnded(...)` 清本地会话/销毁 WS/回登录页；改密/重置文案「登录状态已失效，请重新登录」，封禁文案沿用封禁固定文案；不触发静默续期或自动重连循环；旧服务端无 `reason` 行为不变。 |
| S2 room-service 兜底 | `game.*` 消息（bid/play/pass/reconnect/resync/trustee）在派发前读 `risk:banned:{userId}`（fail-open + error 日志，与既有旗读同口径），命中返回 `11003`；评估每消息 +1 次 `EXISTS` 开销（每用户 20/5s 限流上界；风险档 3/s），写入决策表。 |
| S3 收口 | 管理后台 `#ar-action` 下拉补 `device_unbind` option + 作用域静态断言；**同步修订 conformance slice-19** 以适配新令牌语义（伪造正对照写 Redis 会话、停用复启后重登、并发互降后用仍有效令牌复原并重登、新增旧令牌撤销后 401 断言）；文档同步（`design.md` §5.1/§7.1/§7.2/§7.3/§7.5/§10.1/§11、`docs/ops/first-deploy.md` 管理面/运维、`docs/client-protocol.md`）；`deviation-ledger.md` 更新 N53 实修关闭（保留历史）、R28 收窄、N36 维持；补真实 Redis opt-in 契约测试（`REDIS_CONTRACT_URL`：admin 会话 Lua 销毁/版本/原子签发 + `session:revoked` pub/sub；无 Redis 时 skip 并登记）。 |

### 1.2 不做（并登记）

- 管理端**服务端 logout 端点**：不新增（现有管理后台登出仅清 `sessionStorage`；令牌 2h TTL + 停用/改角色/重置口令/CLI 撤销已覆盖主要风险；服务端登出另案）。**【2026-12-31 第七批注记】已实现：`POST /api/admin/logout` 单会话撤销（DEL 会话键 + SREM 索引，不递增版本；任意已认证角色；管理页调用并保持本地清场）。**
- 管理令牌 refresh/续期、滑动 TTL、按 jti 单会话管理页、管理会话审计表。
- 玩家登出实时踢线/按 jti 精准踢线（见 D10/残余）；不把 `session:revoked` 扩展为登出事件（避免登出一个设备把其他设备全踢）。**【2026-12-31 第七批注记】已实现按 jti 精准踢线：`session:revoked` 增 `reason:'logout'` + `jti` 载荷，网关只踢 userId + jti 精确匹配的本地 WS（不踢其他设备）。**【2026-12-31 第八批注记】已实现会话族 sid：`session:revoked` logout 载荷增可选 `sid`，网关按 `jti` 精确或 `sid` 相等匹配同族轮换连接；旧事件无 sid 继续合法。**
- 玩家自改密写 `risk_actions` 审计（D11）；`riskActionsTotal` 指标不新增动作维度。
- 新增配置键、协议错误码、数据库迁移、新 conformance 切片/种子、admin 配置页签计数；不改管理面四角色 policy 矩阵/自锁三闸；不改玩家账号安全既有的密码策略/强制改密/设备绑定语义。
- 新增管理面 Redis 键之外的配置/持久化；不修改 `game.start`（N36）。
- 真栈 conformance / 真实 Redis 运行（本机无 Docker/Redis；opt-in 契约测试默认 skip，权威轮/有 Redis 环境执行并登记；slice-19 只改源码并跑 `tools/conformance` 单测/lint，真栈由权威轮执行）。

## 2. 方案对比与决策

### 2.1 S1 管理面令牌吊销

| 方案 | 内容 | 代价/风险 | 结论 |
|---|---|---|---|
| **A（推荐/采用）：Redis 管理会话白名单 + 索引 + 管理员版本键** | 登录签发 JWT 带 `jti` + `ver`，事务内 `FOR SHARE` 锁定读账号行 + 读当前版本快照，再用单段 Lua 原子校验版本后写 `admin:session:{jti}`（值 JSON `{sub, role}`，TTL=7200）+ `SADD admin:sessions:{adminId}`（TTL=7200）；停用/改角色/重置口令/CLI 复位在持有账号行 `FOR UPDATE` 的同一事务内用单段 Lua 删除索引内全部会话键、清索引、`INCR admin:user:{adminId}:ver`；网关验签+claims 后 `GET` 会话键与版本键比对 `sub/role/ver`；Redis 故障 fail-closed。 | 跨 config-service/api-gateway 键名各写常量+测试；登录/撤销新增 Redis 依赖；旧令牌全员重登一次；需测试夹具迁移与 conformance slice-19 修订。 | **采用**：会话索引保证物理删除已发令牌；版本键解决索引丢失/登录-撤销竞态（撤销后旧版本令牌必被网关拒绝，撤销后新登录得新版本）；`FOR SHARE` vs `FOR UPDATE` 与原子 Lua 关闭登录与撤销并发窗口；可识别角色变更（登录锁读取最新 role，旧令牌版本已递增）；无需 DB 迁移/协议错误码。 |
| B：仅令牌版本（`admin:user:{id}:ver`） | 只 `INCR` 版本，JWT 带 `ver`。 | 无法物理删除 `admin:session:{jti}`；无法按会话/索引运维清理；仍需会话白名单满足“旧令牌立即失效且不留活跃白名单”。 | 不采用：会话白名单+索引+版本同族，实现一套完整；索引丢失由版本兜底。 |
| C：网关每请求查库/查 manager 状态 | 网关直连 MySQL 查 `admin_accounts.status/role`。 | 网关当前只依赖 Redis（无 DB）；每请求 DB 点查放大延迟/故障面；破坏架构边界。 | 不采用。 |

### 2.2 S2 玩家实时踢线

| 方案 | 内容 | 代价/风险 | 结论 |
|---|---|---|---|
| **A（推荐/采用）：Redis pub/sub 撤回事件 + 网关独立订阅连接 + userId 索引** | user-service 改密/重置（带新版本）/封禁提交后 `PUBLISH session:revoked`（失败只 warn）；网关每副本一条独立订阅连接（`new Redis`，`ready` 重订）订阅该频道；`ProxyGateway` 维护 `userId → Set<Socket>` 索引（带 token ver）；收到事件对本实例匹配连接发 `system.error`（带 `reason`）后（短宽限）`disconnect(true)` 并清理下游 peer；改密/重置只踢旧版本连接。 | at-most-once（断线/丢事件不补投）；订阅连接生命周期/重连需处理；多副本每实例重复处理事件但只关本地连接；需网关内存索引清理正确；握手与事件存在 TOCTOU（用登记后二次复核关闭）。 | **采用**：符合“实时 + 多副本安全 + 不拖垮共享连接”；成本低（仅改密/重置/封禁低频事件）。残余：事件丢失时改密/重置已建连接延迟失效；system.error 帧丢失时退化为既有死态（登记）。 |
| B：网关定期轮询会话版本/封禁旗（每连接定时检查） | 每分钟扫描本地连接查 Redis version/ban flag。 | 延迟（分钟级）且每连接定时 Redis 查询放大开销；不满足“实时”目标；仍非绝对。 | 不采用（room 封禁消息级兜底比全局轮询更精准）。 |
| C：维持现状（仅握手拒绝） | 不新增实时踢线。 | 改密/重置/封禁后攻击者已建 WS 继续接收/操作，盗号止损不闭环；R28 残余不收敛。 | 不采用：本批目标即闭环。 |

### 2.3 决策表

| # | 决策 | 理由/边界 |
|---|---|---|
| **D1** | **管理会话键与载荷**：`admin:session:{jti}` = JSON 字符串 `{"sub":"<adminId>","role":"<role>"}`，TTL 7200；`admin:sessions:{adminId}` = SET（成员=jti），TTL 7200 且每次登录 `EXPIRE` 续期；`admin:user:{adminId}:ver` = 整数字符串，无 TTL（缺省 0；非法 fail-closed）。TTL 单一真源：`admin-session-store.ts` 定义 `ADMIN_TOKEN_TTL_SECONDS = ADMIN_SESSION_TTL_SECONDS = 7200`，`admin-auth.service.ts` 导入并再导出 `ADMIN_TOKEN_TTL_SECONDS`（既有 import 面不破）。JWT 载荷 `{sub, username, role, jti, ver}`：`jti=randomUUID()`、`ver` 为签发时版本（非负整数）；网关 claims 校验要求 `jti` 非空 string、`ver` 为非负安全整数。撤销 Lua `ADMIN_REVOKE_ALL_SESSIONS_LUA`：`SMEMBERS` 索引 → 逐个 `DEL admin:session:{jti}` → `DEL` 索引 → `INCR admin:user:{adminId}:ver`，返回 `[索引成员数, 新版本]`（与玩家 Lua 口径一致，不宣称实际删除数）。原子签发 Lua `ADMIN_CREATE_SESSION_LUA`：读取版本键（缺失 0；非 `^\d+$` 返回 `-1` fail-closed），与 `ARGV[4]` expectedVersion 不等返回 `0`，相等则 `SET sessionKey json EX ttl` + `SADD index jti` + `EXPIRE index ttl` 并返回 `1`。键拼法在 config-service 与 api-gateway 各自定义（不跨包 import），测试钉字符串一致。 | 与玩家 `session:user:*` 不冲突；索引 TTL 与令牌同生命周期；版本键无 TTL（仅撤销过的管理员创建）；原子 Lua 消除“撤销/登录穿插写会话”竞态与半写（set 成功 sadd 失败）；版本键让索引丢失/淘汰时仍拒绝旧版本令牌；会话值 role 与令牌 role 不一致即拒绝（防半撤销/错写，但**不**声称覆盖绕过应用直接改库——网关不查 DB，登记残余）。 |
| **D2** | **管理员登录签发写会话，Redis 故障 fail-closed**：登录流程保持 ① 启用 404 → ② 形状 400 → ③ 归一 → ④ `findAccount` 401 → ⑤ 对初始行的 `password_hash` 做 scrypt 401 → ⑥ 初始行 disabled 403；第 ⑦ 步改调 `AdminAuthService.issueTokenForLogin(account.id, account.password_hash)`：在一个 DB 事务内（1）`SELECT id, username, password_hash, role, status FROM admin_accounts WHERE id = ? FOR SHARE`（与 PATCH/CLI 的 `FOR UPDATE` 串行；行缺失或 `password_hash !== expectedPasswordHash` ⇒ 返回 `invalid`；`status === 'disabled'` ⇒ 返回 `disabled`）；（2）以锁定读返回的行 `id/username/role` 为准，在 Redis 读当前版本（`readAdminVersion`；Redis 缺失/非法/故障 ⇒ 503）；（3）生成 `jti`、按该版本 `signToken(identity, jti, ver)`；（4）调用 `createAdminSession(..., expectedVersion: ver)` 原子写会话；返回 `1` 成功；`0`（版本竞态）重试整个 ⑦ 一次（最多 2 次），仍冲突或 `-1`/Redis 异常 ⇒ 503/10007。控制器对 `invalid` 记录失败登录事件并抛 401 同句（密码期间被重置/账号被删）；对 `disabled` 记录失败事件并抛 403「账号已停用」；成功后才 `touchLastLogin` + 记录 success 事件 + 返回 `{token, expiresIn:7200, username, role}`（username/role 取锁定读行的最新值）。`signToken(identity, jti = randomUUID(), ver = 0)` 保持同步可测（直接调用仍可签出带 jti/ver 的令牌，不写 Redis）。 | 关闭 B1 竞态：登录与 PATCH/CLI 通过行锁串行；若 PATCH/CLI 先提交，登录读到新哈希/停用/新角色与新版本；若登录先持有 `FOR SHARE`，PATCH/CLI 随后撤销（版本 +1、删会话），旧令牌必败；版本原子 Lua 防止撤销后迟到的会话写入生效。Redis 故障登录 503 且不再 touch/记录 success（L2 修正）。事件失败行只记凭据阶段失败（非形状错）。既有 ④⑤⑥ 失败矩阵与文案不变。 |
| **D3** | **管理令牌撤销触发点**：`AdminAccountsService.update` 目标行查询改 `SELECT id, username, role, status FROM admin_accounts WHERE id = ? FOR UPDATE`；计算 `shouldRevoke = roleChanged \|\| statusChanged \|\| passwordPresent`（停用/启用/改角色/重置口令；同值无操作不撤销）；在**事务内、UPDATE/留痕之前**执行 `revokeAdminSessions(redis, String(id))`（单段 Lua 删会话 + 清索引 + 版本 +1；Redis 失败/缺失抛 `adminHttpException(503, ErrCode.UPSTREAM_UNAVAILABLE, '服务暂时不可用，请稍后重试')` → 事务回滚，DB 不改）；成功则继续 UPDATE/审计并提交。**目标行 FOR UPDATE + 闸 2 锁定读（`ADMIN_SUPER_LOCK_SQL`）并发互降可达 1213 死锁**：按 config-service 既有先例（pay/notify/ad-channel）对**整个 `dataSource.transaction()`** 加 1213 有界重试（≤2 次重试，20ms 基准 + 0–20ms 抖动；检测 `errno===1213`/`code==='ER_LOCK_DEADLOCK'`/`driverError`/`/deadlock found/i`；非死锁不重试；重试重跑整段含重新校验/撤销/更新，已撤销则版本再 +1 安全幂等）；仍失败抛最后错误。自改口令（允许）也撤销自己的全部管理令牌 → 当前请求 200 后下一次请求 401，管理员重新登录。`admin-reset.ts`：`ADMIN_RESET_SELECT_SQL` 改 `SELECT id, username FROM admin_accounts WHERE username = ? FOR UPDATE`；已存在账号复位在事务内、UPDATE 之前调用注入的 `revokeAdminSessions(String(id))`（失败 exit 1 + 事务回滚，不打印 ok/口令）；新建账号无需撤销。CLI **没有停用动作**（原 CLI 仅新建/复位+强制 active）；停用统一经 PATCH（D3）。 | 撤销失败不能“改了状态但旧令牌仍有效”；行锁 + 事务 + 预撤销 + 版本使并发登录/撤销线性化；1213 有界重试沿用既有真库实证先例，避免并发互降变 500；提交失败时已撤销（安全方向，管理员重登）；版本键无 TTL，索引 TTL 仅会话键。 |
| **D4** | **网关 `AdminSessionGuard` + `AdminAuthMiddleware` 校验序**：新增 `AdminSessionGuard`（注入 `REDIS`；**值导入**），`isActive(jti, adminId, role, ver)` 并行读 `admin:session:{jti}` 与 `admin:user:{adminId}:ver`：Redis 异常上抛；版本值非法（非 `/^\d+$/` 或非安全整数）抛错 fail-closed；会话键缺失/JSON 非法/缺字段/`sub !== adminId`/`role !== role`/版本不等（缺键按 0）⇒ false（JSON 非法按抛错 fail-closed 503，或 false 401——统一：解析异常抛 `Error('invalid admin session')`，字段类型不符抛错；键缺失或值不匹配返回 false）。中间件构造器明确 `constructor(private readonly adminSessions: AdminSessionGuard)`（**值导入** `AdminSessionGuard`，防 DI 陷阱；`AppModule.providers` 注册；手搭测试模块补 provider/mock）。处理序：0 归一 → 1 剥四枚【第七批注记：扩为剥六枚，新增 `X-Admin-Token-Jti`/`X-Admin-Id`，仅 `POST /api/admin/logout` 路径额外注入】→ 2 非 admin next → 3 登录豁免 → 4 验签 → 5 claims（`sub/username/role/jti` 非空 string + `role` 四值 + `ver` 非负安全整数；缺/坏 ⇒ 401 `10005` `'Invalid or expired admin token'`）→ **5.5 会话校验**（调用 `session.isActive(jti, sub, role, ver)`；抛错 ⇒ `ServiceUnavailableException({code:10007, message:'admin session store unavailable', data:null})` HTTP 503；false ⇒ 401 `10005` 同句）→ 6 policy（不变）→ 7 注入三枚 + `adminTokenFp`。`aud='ftl-admin'`/密钥链不变；身份头纪律不变。旧令牌（无 jti/ver/会话）⇒ 401 10005，全员升级后重登一次。 | 先验真身份再查会话再 policy：被撤销令牌在任何端点均拒绝且不评估 role；fail-closed 与玩家 SessionGuard 同一条纪律；错误形状沿用管理面 401/403/503+10007，不新增错误码；版本比对使索引丢失/部分清理也能拒绝旧令牌。 |
| **D5** | **管理端服务端 logout：不做**。管理后台“登出”继续只清 `sessionStorage`；令牌在 TTL（≤2h）或停用/改角色/重置口令/CLI 复位的撤销触发前仍有效。**【2026-12-31 第七批注记】已实现：`POST /api/admin/logout` 单会话撤销（DEL 会话键 + SREM 索引，不递增版本；任意已认证角色；管理页调用并保持本地清场；Redis 故障 503/10007 + 本地 warn）。** | 管理面账号是运维/内部人员且每人独立账号；补 logout 端点/黑名单需额外协议与 UI 面，收益低于复杂度；如需主动失效用账号页重置口令/停用（立即撤销）或 hatch 复位；登记残余。 |
| **D6** | **玩家撤销事件频道与载荷**：`SESSION_REVOKED_CHANNEL = 'session:revoked'`；JSON `{"userId":"<规范 userId>","reason":"password_changed" \| "password_reset" \| "banned","version"?:<非负整数>}`；发布点：`AccountSecurityService.changePassword` 事务成功提交后发布 `password_changed` + `version = revokeAllSessions()` 返回的新版本（使用锁定读规范 `outcome.id`）；`resetPassword` 提交后发布 `password_reset` + 新版本（规范 id）；`ReviewsService.applyAdminAction` 在 `postCommitFlag === 'set-banned'` 时（COMMIT 且旗写尝试之后，无论旗写成功与否）发布 `banned`（`input.userId`，无 version）；**unban 不发布**。发布函数 `publishSessionRevoked(redis, userId, reason, logger, version?)` 只 `PUBLISH`，异常仅 `logger.warn`，绝不抛出/阻断已提交动作；测试用 fake redis 断言 channel/payload。 | 复用既有 Redis；规范 id 与 Redis 键/令牌版本一致；版本字段让网关可区分“撤销前旧连接”与“撤销后新登录连接”，避免延迟事件误踢新会话；ban 事件无版本（封禁无会话版本变更；延迟 ban 在 unban 后误踢的风险登记为残余/低频）；发布失败只是丢失实时踢线（DB/令牌/握手校验仍生效）；unban 不应踢正在重新登录的用户。 |
| **D7** | **网关订阅与踢线**：新增 `SessionRevocationSubscriber`（Nest provider，`OnModuleInit`/`OnApplicationShutdown`），**独立订阅连接**（默认 `new Redis(process.env.REDIS_URL \|\| 'redis://localhost:6379')`，不注入/不复用共享 `REDIS`；构造可注入可选 factory token `SESSION_REVOCATION_REDIS_FACTORY` 供单测）；订阅 `session:revoked`，`parseSessionRevocationEvent` 校验 payload（非法 JSON/缺 userId/空 userId/未知 reason/version 非非负安全整数 ⇒ 警告并忽略）；`ready` 时幂等重订（处理 ioredis 5.8.2 握手竞态）；订阅失败/断线只 warn（at-most-once，残余登记）；`handleMessage` 首行判 `shuttingDown`；关停用 `disconnect()` 并置空，不再处理迟到消息。`ProxyGateway` 新增 `userSockets: Map<userId, Set<Socket>>`、`socketUsers: Map<clientId, {userId, jti, ver}>` 与 `kickTimers: Set<ReturnType<typeof setTimeout>>`：在验签成功且确认连接仍存活后**先登记索引**，再做**二次复核**（`session.isActive(jti,userId,ver)` 失败 ⇒ 10004；Redis 异常 ⇒ 10007；`isBanned(userId)` 命中 ⇒ 11003；任一失败先 unindex 再 `rejectHandshake`；通过后**在创建下游连接前的最后一个 await 之后**再判 `this.socketUsers.has(client.id)` 与 `clientGone/client.connected`——若已被踢（kick 已 unindex）则直接清理返回、不建下游），关闭“握手验真→登记→二次复核→建下游”全程与踢线的 TOCTOU；在 disconnect 监听、`handleDisconnect`、`onApplicationShutdown` 幂等清理（`proxy-shutdown.test.ts` 夹具改用真实实例或初始化两 Map/kickTimers）；`onApplicationShutdown` 清除所有 `kickTimers`（避免停机后定时器再调 disconnect）。`kickUserForRevocation({userId,reason,version?})`：映射 `banned → {code:11003, message:'用户已被封禁', payloadReason:'banned'}`、`password_changed/password_reset → {code:10004, message:'登录状态已失效，请重新登录', payloadReason:'revoked'}`；密码类事件带 version 时只踢索引元数据 `ver < version` 的 socket（元数据缺失/无 ver 视为旧连接踢；事件无 version 时全部踢），封禁全部踢（带/不带 version 均踢）；对每个匹配 socket 用 `validateOutbound({type:'system.error',version:0,payload})` 校验（失败只记 error 仍断开），`emit('system.error', ...)` 后先 `dropPeer`/`unindex`（不再转发），延时 `KICK_DISCONNECT_GRACE_MS = 25` 再 `client.disconnect(true)`（timer 记入 `kickTimers`，触发后移除；`unref`；停机清 timer）；不匹配用户零影响；无匹配仅记日志。多副本各自收同一条 pub/sub 消息、只处理本副本连接。 | 共享 `REDIS` 连接是 SessionGuard/限流/WS 名额共用，subscribe 会阻塞（config-cache 既有警告）；独立连接故障不影响鉴权/限流；索引只在验签后登记避免伪造；登记后复核 + 最终 `socketUsers.has` 检查关闭握手/撤销/建下游竞态；版本过滤避免延迟事件误踢新登录；`validateOutbound` 覆盖主动踢线帧；清理点与 `handleDisconnect`/disconnect 回调/停机对齐防泄漏；at-most-once 与 best-effort 帧不宣称绝对实时。 |
| **D8** | **协议：`system.error` 可选 `reason`**：`ServerMessage` 的 `system.error.payload` 增 `reason?: 'revoked' \| 'banned'`；`validateOutbound/validateInbound` 对 `system.error` 的 `reason` 若存在必须为两值之一（`system.warning` 不变）；网关主动踢线带 `reason`；握手拒绝维持既有形态（不带 `reason`）；旧服务端不带 `reason` 兼容；旧客户端忽略未知字段（现有校验只要求 code/message，运行时不受影响，行为退化为现有 10004 静默续期/封禁死态）。【第七批注记：实际 `validateInbound` 对 `reason` 做严格枚举校验，旧客户端收到新值 `logout` 会判协议错误/可能抛异常并被断开；见新 spec D10】同步 `docs/client-protocol.md` 与测试。**不新增错误码**；改动后必须先 `npm -C packages/protocol build`（`main/types` 指向 `dist`，网关/客户端类型检查消费 dist）。 | 若不加字段，10004 无法区分“握手 access 过期（应静默续期）”与“已建连后被撤销（应清会话回登录）”；封禁/10004 都是既有契约码，复用语义且不扩张错误码表；字段可选兼容旧端。 |
| **D9** | **客户端被踢处置**：`CreateSessionOptions` 增 `onSessionKicked?: (payload:{code:number; reason:'revoked'\|'banned'; message?:string}) => void`；`session.ts` 的 `system.error` 推送处理：若 `payload.reason === 'revoked' \| 'banned'` 则调用 `onSessionKicked` 并 **return**（不走普通 TOAST/CLIENT_ACTION 表）；无 `reason` 保持现状。`useGameSession.createSessionOptions` 接线：**按 reason 选文案**（`banned` → `playerMessage(ErrCode.USER_BANNED,{context:'auth'})`；`revoked` → `playerMessage(ErrCode.TOKEN_EXPIRED,{context:'auth'})`；code 仅作兼容兜底），再 `auth.sessionEnded(text)`；`sessionEnded → clearLocalSession` 先调 `stopSessionHook()`（`stopGameSession` → `client.destroy()` 销毁 WS/清 store）再清 storage/token 回登录页并设 `error`。`GameClient.handleSocketDisconnect` 开头加 `if (this.destroyed) return;`，且 `socket.on('connect')`/`socket.on('connect_error')` 回调首行加 `if (this.destroyed) return;`（防止销毁后迟到的 connect/断线改变相位或触发静默续期/死态循环）；`destroy()` 后不再自动重连；登录页渲染 `auth.error`。不新增本地定时器/轮询。**残余**：`system.error` 为 best-effort 帧，若丢失则客户端退化为既有 `server_rejected` 死态（用户点「重新登录」清场），不宣称绝对自动清场；网关侧加 25ms 投递宽限降低概率。 | 复用既有 `sessionEnded`/`clearLocalSession` 的 R36 清理与文案表；`reason` 区分静默续期与实时撤销；按 reason 取文案避免未来码/语义漂移；避免 refresh 请求（refresh 已被吊销）和 connect 循环；旧服务端无 reason 仍走原路径（静默续期/死态），不回归现有测试。 |
| **D10** | **room-service 兜底**：在 `dispatch()` 顶部对 `message.type.startsWith('game.')` 的消息（`game.bid/play/pass/reconnect/resync/trustee`）先 `readRiskFlag(deps, riskFlagKey.banned(userId), 'risk:banned')`；命中抛 `DomainError(ErrCode.USER_BANNED, '用户已被封禁')`（经既有 DomainError 分支 ack 11003）；旗读故障按无旗 fail-open + error 日志（与既有 `room.match`/`room.join` 同口径）。`room.match`/`room.join` 的既有封禁读点不变（不重复读）。**不加**改密/重置的房间级标记（room 无 jti/ver 上下文；依赖网关 pub/sub 踢线 + 握手白名单/版本拒绝 + 登记后复核）。 | 每 `game.*` 消息 +1 次 Redis `EXISTS`；用户级 WS 限流 20 条/5s、风险档 3 条/1s 已封顶（单连接成本可控，且既有每消息已读 `risk:limit`）；换取 pub/sub 丢事件时封禁玩家仍无法继续游戏动作；改密/重置残余登记。 |
| **D11** | **S3 管理与审计**：`admin/index.html` 的 `#ar-action` 增 `<option value="device_unbind">device_unbind</option>`；`scripts/verify-admin-static.mjs` 在既有 `#ar-action` 作用域片段断言 `value="device_unbind"`（不被 `#aa-action` 账号审计满足）。玩家自改密不写 `risk_actions`（维持第四批 D9；仅应用日志），`riskActionsTotal` 动作集不变；管理重置审计既有 `password_reset` 不动。 | 补齐既有动作筛选缺口；不引入新审计表/指标维度；避免“自改密 actor=玩家”污染管理处置审计语义。 |
| **D12** | **边界/配置/迁移**：不新增配置键/协议错误码/DB 迁移；不改 protocol 错误码表/配置键计数/admin 配置页签/probe SNAPSHOT/conformance 种子；变更范围含 protocol 可选字段（需 `npm -C packages/protocol build/test/lint` 与文档同步）与 conformance slice-19 源码同步。Redis 运维：管理会话键/索引 TTL 2h，版本键无 TTL（缺失=0；失败 fail-closed）；管理会话/版本键与玩家版本键要求 Redis 持久化/不淘汰；`session:revoked` 为 pub/sub 无持久化/at-most-once。 | 最小变更面；避免计数闸扩散；fail-closed 语义明确。 |
| **D13** | **登记处置**：N53 实修关闭（保留历史并追加说明）；N36 维持；R28 收窄为“实时踢线覆盖改密/重置/封禁（at-most-once、best-effort 帧）；登出/丢事件/索引丢失版本键丢失等残余继续接受”；第四批 spec §5 残余加第五批注记。**【第七批注记】N53 残余（无服务端 logout）关闭、R28 登出残余收窄为按 jti 精准踢线；保留残余见新 spec §5。**【2026-12-31 第八批注记】会话族 `sid` 收口关闭新令牌下旧轮换 access 残余与 REST 轮换 WS 不命中；残余收窄为 legacy/旧实例降级、索引丢失、EVAL 响应歧义、并发窗口、多页签 R35、边界输入、at-most-once/best-effort、旧客户端（见新 spec §5）。**【2027-01-01 第十批注记 · logout/rotate 并发窗口关闭】rotate 改为单段 Lua 原子化，与 logout 族/`revokeAll` 任意串行序不留同 sid 新对（见 batch10 spec），其余残余保留。** | 见 §0 表与交付报告。 |
| **D14** | **测试策略**：每片 TDD 先红后绿；config-service 新增 fake admin Redis（get/set/sadd/expire/eval）并迁移既有 AdminAuthService/AdminAccountsService/CLI 夹具；网关 `AdminAuthMiddleware` 测试注入 `AdminSessionGuard`（mock/真 guard + fake Redis）；登录/撤销并发用可控 Promise 或 fake 顺序测试；真实 Redis 契约测试 `REDIS_CONTRACT_URL` opt-in（admin 撤销/原子签发 Lua、pub/sub 踢线闭环；未设 skip 并输出 skip 统计）；本机无 Docker 不跑真栈 conformance。 | 避免假绿；真实 Lua/pubsub 需有 Redis 环境执行；测试夹具迁移不弱化既有断言；新增覆盖 `proxy-shutdown.test.ts`。 |

## 3. 实现设计

### 3.1 config-service：管理会话存储与签发

- 新增 `packages/config-service/src/admin/admin-session-store.ts`：
  - `export const ADMIN_SESSION_TTL_SECONDS = 7200; export const ADMIN_TOKEN_TTL_SECONDS = ADMIN_SESSION_TTL_SECONDS;`（`admin-auth.service.ts` 从此导入并 `export { ADMIN_TOKEN_TTL_SECONDS }`，保持既有 import 面）。
  - 键函数：`adminSessionKey(jti) => admin:session:${jti}`；`adminSessionIndexKey(adminId) => admin:sessions:${adminId}`；`adminVersionKey(adminId) => admin:user:${adminId}:ver`。
  - 版本解析口径（TS 与 Lua 对齐）：均按数字字符串 `/^\d+$/`（允许前导零但按数值比较，如 `'01' === 1`）；TS `parseAdminVersion` 还要求 `Number.isSafeInteger`，`' 1'`/`'-1'`/`'1.0'`/`'abc'`/超安全整数抛错；Lua `ADMIN_CREATE_SESSION_LUA` 用 `string.match(raw, '^%d+$')` 校验、非法返回 `-1` fail-closed，合法则 `tonumber` 与 expectedVersion 数值比较；`INCR` 写回规范十进制。
  - `ADMIN_REVOKE_ALL_SESSIONS_LUA`：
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
    `KEYS[1]=index, KEYS[2]=version, ARGV[1]='admin:session:'`。
  - `ADMIN_CREATE_SESSION_LUA`：按 D1 伪码（读取 KEYS[3] 版本；缺失 0；非法返回 -1；与 ARGV[4] 不等返回 0；否则 SET KEYS[1] ARGV[1] EX ARGV[3]、SADD KEYS[2] ARGV[2]、EXPIRE KEYS[2] ARGV[3]、返回 1）。
  - `parseAdminVersion(raw)`：null/undefined → 0；非 `/^\d+$/`/非安全整数 ⇒ 抛 `Error('invalid admin version')`；`readAdminVersion(redis, adminId)`。
  - `createAdminSession(redis, { jti, adminId, role, ver, ttl = ADMIN_SESSION_TTL_SECONDS })`：`eval(ADMIN_CREATE_SESSION_LUA, 3, sessionKey, indexKey, versionKey, JSON.stringify({sub:adminId, role}), jti, String(ttl), String(ver))`；返回数字（1/0/-1；其他/非整数抛 `Error('invalid create session response')`）。
  - `revokeAdminSessions(redis, adminId)`：`eval(ADMIN_REVOKE_ALL_SESSIONS_LUA, 2, indexKey, versionKey, 'admin:session:')`；解析 `[removed, version]`（兼容 ioredis 字符串/数字；非法抛 `Error('invalid revokeAll response')`）；返回 `{ removed, version }`（removed=索引成员数）。
- `AdminAuthService`：
  - `AdminTokenClaims` 增 `jti?: string; ver?: number`；新增 `ADMIN_LOGIN_LOCK_SQL = 'SELECT id, username, password_hash, role, status FROM admin_accounts WHERE id = ? FOR SHARE'` 导出供测试；`signToken(identity, jti: string = randomUUID(), ver = 0)` 载荷 `{ sub, username, role, jti, ver }`。
  - 构造器 `(@Inject(DataSource) dataSource, @Optional() @Inject(REDIS) private readonly redis?: Redis)`（`REDIS` 来自 `../redis/redis.module`）。
  - `async issueTokenForLogin(accountId: number, expectedPasswordHash: string): Promise<{status:'ok'; token:string; username:string; role:string} | {status:'invalid'} | {status:'disabled'}>`：
    - 若 `!this.redis` ⇒ 抛 503（`adminHttpException(503, ErrCode.UPSTREAM_UNAVAILABLE, '服务暂时不可用，请稍后重试')`）。
    - 最多 2 次尝试：`dataSource.transaction(async manager => { const rows = manager.query(ADMIN_LOGIN_LOCK_SQL,[accountId]); if empty -> {status:'invalid'}; row=...; if row.password_hash !== expectedPasswordHash -> {status:'invalid'}; if row.status === 'disabled' -> {status:'disabled'}; const adminId=String(row.id); const role=String(row.role); const username=String(row.username); const ver=await readAdminVersion(this.redis, adminId); const jti=randomUUID(); const token=this.signToken({sub:adminId,username,role}, jti, ver); const created=await createAdminSession(this.redis,{jti,adminId,role,ver}); if (created===0) return {retry:true}; if (created!==1) throw new Error(...); return {status:'ok',token,username,role}; })`；Redis/解析/非法响应异常包装为 503；`retry:true` 时重试，最多 2 次后抛 503；`invalid/disabled` 直接返回（事务只读、无写）。
    - 注意 `manager.query` 的 `FOR SHARE` 与 PATCH/CLI 的 `FOR UPDATE` 串行；版本读取/会话写入在持有锁的事务内。
  - `admin.controller.ts` 登录第 ⑦ 步：
    ```ts
    const issued = await this.auth.issueTokenForLogin(account.id, account.password_hash);
    if (issued.status === 'invalid') { await events.record({username, accountId: account.id, ip: clientIp, success:false}); throw httpException(ErrCode.UNAUTHENTICATED, LOGIN_FAILED_MESSAGE); }
    if (issued.status === 'disabled') { await events.record({...success:false}); throw httpException(ErrCode.FORBIDDEN, LOGIN_DISABLED_MESSAGE); }
    await this.auth.touchLastLogin(account.id);
    await this.events.record({..., success:true});
    return { code: OK, data: { token: issued.token, expiresIn: ADMIN_TOKEN_TTL_SECONDS, username: issued.username, role: issued.role } };
    ```
    初始 ⑥ disabled 仍在 ⑤ 之后立即 403（保持既有顺序与测试）；⑦ 内重新校验覆盖并发变更。
- `AdminAccountsService`：
  - 构造器追加 `@Optional() @Inject(REDIS) private readonly redis?: Redis`。
  - `ACCOUNT_BY_ID_SQL` 改 `SELECT id, username, role, status FROM admin_accounts WHERE id = ? FOR UPDATE`。
  - `update()`：受 1213 死锁保护：新增 `DEADLOCK_RETRY_LIMIT = 2`、`DEADLOCK_RETRY_BASE_MS = 20`、`isDeadlockError(err)`（四形态：`errno===1213`/`code==='ER_LOCK_DEADLOCK'`/`driverError`/`/deadlock found/i`）与 `withDeadlockRetry`（包住**整个** `dataSource.transaction()` 调用，捕获边界含提交；≤2 次重试，20ms 基准 + 0–20ms 抖动 sleep；非死锁原样抛；仍死锁抛最后错误；日志 warn 含 account id/attempt）。事务体：现有三闸后、UPDATE/留痕之前：
    ```ts
    const shouldRevoke = roleChanged || statusChanged || passwordPresent;
    if (shouldRevoke) {
      try {
        if (!this.redis) throw new Error('redis unavailable');
        await revokeAdminSessions(this.redis, String(id));
      } catch (err) {
        this.logger.error(`admin session revoke failed for account id=${id}: ${err instanceof Error ? err.message : String(err)}`);
        throw adminHttpException(503, ErrCode.UPSTREAM_UNAVAILABLE, '服务暂时不可用，请稍后重试');
      }
    }
    ```
    随后 UPDATE + 留痕（同事务）。无实际变更（同值 role/status 且无 password）不撤销。1213 重试会重跑整段（含重新校验/撤销/更新；已撤销再撤安全幂等，版本可再 +1）。
- `admin-reset.ts`：
  - `AdminResetDeps` 增 `revokeAdminSessions(adminId: string): Promise<void>`（必填；测试 deps 更新）。
  - `ADMIN_RESET_SELECT_SQL` 改 `SELECT id, username FROM admin_accounts WHERE username = ? FOR UPDATE`。
  - 已存在分支：先 `await deps.revokeAdminSessions(String(id))`（在 UPDATE/留痕前；抛错使事务回滚并由外层 catch 返回 exit 1 两行 stderr，不打印 ok/口令），再 UPDATE + 留痕。
  - `main()`：创建独立 Redis（`new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379', { maxRetriesPerRequest: 1 })`，保持默认离线队列让握手期命令排队；进入 `runAdminReset` 前 `await redis.ping()` 确保 ready，Redis 不可用/握手失败由既有 catch 输出 stderr + exit 1），deps 传 `revokeAdminSessions: (adminId) => revokeAdminSessions(redis, adminId).then(() => undefined)`；`finally` 中 `redis.disconnect()`（同步关闭，避免 quit 在断线时挂起），仍在 `AppDataSource.isInitialized` 时 destroy；任何失败 exitCode 1。运维注明：Redis 不可用时 hatch 复位会失败（需先恢复 Redis，因网关/登录/撤销依赖 Redis 会话与版本键）。
  - 注释更新：CLI 无停用动作；复位吊销该账号全部管理令牌。

### 3.2 api-gateway：管理会话校验

- 新增 `packages/api-gateway/src/auth/admin-session.guard.ts`：
  - 常量/键函数与 config-service 逐字一致：`adminSessionKey(jti)`、`adminVersionKey(adminId)`（索引键仅供测试/注释），`ADMIN_SESSION_KEY_PREFIX='admin:session:'`、`ADMIN_VERSION_KEY_SUFFIX=':ver'`。
  - `parseAdminVersion(raw: string | null): number`：null → 0；否则 `/^\d+$/` + 安全整数，非法抛 `Error('invalid admin version')`。
  - `@Injectable() export class AdminSessionGuard { constructor(@Inject(REDIS) private readonly redis: Redis) {} async isActive(jti: string, adminId: string, role: string, ver: number): Promise<boolean> { const [rawSession, rawVer] = await Promise.all([this.redis.get(adminSessionKey(jti)), this.redis.get(adminVersionKey(adminId))]); const currentVer = parseAdminVersion(rawVer); if (currentVer !== ver) return false; if (rawSession === null) return false; let parsed: unknown; try { parsed = JSON.parse(rawSession); } catch { throw new Error('invalid admin session'); } if (typeof parsed !== 'object' || parsed === null) throw new Error('invalid admin session'); const { sub, role: storedRole } = parsed as { sub?: unknown; role?: unknown }; if (typeof sub !== 'string' || typeof storedRole !== 'string') throw new Error('invalid admin session'); return sub === adminId && storedRole === role; } }`
  - 顺序：版本先判（索引丢失/版本递增立即拒绝，不读会话）；版本非法/会话 JSON 损坏抛错（中间件 503 fail-closed）；Redis get 异常上抛。
- `admin.middleware.ts`：
  - **值导入** `import { AdminSessionGuard } from './admin-session.guard';`；构造器 `constructor(private readonly adminSessions: AdminSessionGuard)`（Nest DI 需要模块提供 `AdminSessionGuard`；`AppModule.providers` 加 `AdminSessionGuard`，依赖 `@Global` `RedisProviderModule` 的 `REDIS`）。测试 `new AdminAuthMiddleware(guard)`。
  - `AdminTokenClaims` interface 增 `jti?: unknown; ver?: unknown`；第 5 步要求 `sub/username/role` 既有条件 + `jti` 非空 string + `ver` 为非负安全整数（`typeof ver === 'number' && Number.isSafeInteger(ver) && ver >= 0`）；否则 401 10005。
  - 第 5.5 步：
    ```ts
    let sessionActive: boolean;
    try {
      sessionActive = await this.adminSessions.isActive(jti, sub, role, ver);
    } catch {
      throw new ServiceUnavailableException({ code: ErrCode.UPSTREAM_UNAVAILABLE, message: 'admin session store unavailable', data: null });
    }
    if (!sessionActive) throw new CodedUnauthorized(ErrCode.TOKEN_INVALID, 'Invalid or expired admin token');
    ```
  - 注释更新处理序（0–7 + 5.5），失败不注入。
- `AppModule.providers` 注册 `AdminSessionGuard`。
- 手搭测试模块（`gateway.controller.test.ts` auth chain、`client-gate.middleware.test.ts`、`http-rate-limit.test.ts` 直接 new）补 `AdminSessionGuard`/mock provider。

### 3.3 user-service：玩家撤销事件发布

- 新增 `packages/user-service/src/auth/session-revocation.ts`：
  - `export const SESSION_REVOKED_CHANNEL = 'session:revoked';`
  - `export type SessionRevocationReason = 'password_changed' | 'password_reset' | 'banned';`
  - `export interface SessionRevocationEvent { userId: string; reason: SessionRevocationReason; version?: number }`
  - `export async function publishSessionRevoked(redis: Redis, userId: string, reason: SessionRevocationReason, logger: Pick<Logger,'warn'>, version?: number): Promise<void>`：payload `{userId, reason, ...(typeof version === 'number' ? {version} : {})}`；`await redis.publish(SESSION_REVOKED_CHANNEL, JSON.stringify(payload))`；try/catch 仅 warn `session revocation publish failed for userId=... (${reason}): ...`（不泄露敏感信息）。
- `AccountSecurityService`：
  - `changePassword` 事务 outcome 增 `version`：事务内 `const revoked = await revokeAllSessions(this.redis, id); return { id, phone, version: revoked.version };`；事务成功后（清理前）`await publishSessionRevoked(this.redis, outcome.id, 'password_changed', this.logger, outcome.version);`。
  - `resetPassword` 同样捕获 `revoked.version`，事务成功后发布 `'password_reset'` + version；返回 password 不变。
- `ReviewsService.applyAdminAction`：
  - 在 `postCommitFlag === 'set-banned'` 分支完成旗写（成功或失败 warn）之后调用 `await publishSessionRevoked(this.redis, input.userId, 'banned', this.logger);`（无 version）。`del-banned`/其他动作不发布。`riskActionsTotal.inc` 保持原位。
  - 用户 id 规范性问题（L7）沿用既有 `risk:banned:{userId}` 同源语义；登记残余，不改变既有旗键/路径输入契约。

### 3.4 api-gateway：订阅者与 ProxyGateway 索引/踢线

- 新增 `packages/api-gateway/src/gateway/session-revocation.subscriber.ts`：
  - 常量/类型逐字一致：`SESSION_REVOKED_CHANNEL = 'session:revoked'`；`SessionRevocationReason`；`SessionRevocationEvent { userId: string; reason: SessionRevocationReason; version?: number }`。
  - `parseSessionRevocationEvent(raw: string): SessionRevocationEvent | null`：JSON.parse 失败/非对象/userId 非空 string 不满足/reason 非三值/version 存在但非非负安全整数 ⇒ null。
  - `export const SESSION_REVOCATION_REDIS_FACTORY = 'SESSION_REVOCATION_REDIS_FACTORY';`
  - `@Injectable() export class SessionRevocationSubscriber implements OnModuleInit, OnApplicationShutdown`：
    - 构造 `(private readonly proxy: ProxyGateway, @Optional() @Inject(SESSION_REVOCATION_REDIS_FACTORY) private readonly redisFactory?: () => Redis)`；`subscriber: Redis | null`；`shuttingDown = false`。
    - `onModuleInit()`：`startSubscription()`（同步返回，不阻塞启动）。
    - `createSubscriber()`：factory 或 `new Redis(process.env.REDIS_URL || 'redis://localhost:6379')`（**不注入共享 REDIS**）。
    - `startSubscription()`：注册 `error`（`runWithTrace({traceId:null,source:'internal'}, ...)` 包日志 `Redis subscriber error: ...`）、`message`（`runWithTrace` → `handleMessage(channel, message)`）、`ready`（幂等 `subscribe(SESSION_REVOKED_CHANNEL)`，catch warn）；初始 `subscribe(...).then(log).catch(warn)`。
    - `handleMessage(channel, raw)`：`if (this.shuttingDown) return;` 非频道忽略；parse null ⇒ warn `Ignoring malformed session revocation message` 并 return；合法 ⇒ `this.proxy.kickUserForRevocation(event)`（外层 try/catch 防回调异常，日志 error）。
    - `onApplicationShutdown()`：`shuttingDown=true`；取 `subscriber` 置 null；`try { subscriber.disconnect(); } catch {}`（或 `void Promise.resolve(subscriber.quit()).catch(()=>{}).finally(()=>subscriber.disconnect())`——采用简单 `disconnect()`，无持久订阅状态需 flush）。测试断言不再处理消息/连接关闭。
  - `AppModule.providers` 注册 `SessionRevocationSubscriber`。
- `ProxyGateway`（`proxy.gateway.ts`）：
  - 新增字段 `userSockets = new Map<string, Set<Socket>>()`；`socketUsers = new Map<string, { userId: string; jti: string; ver: number }>()`；`kickTimers = new Set<ReturnType<typeof setTimeout>>()`；`KICK_DISCONNECT_GRACE_MS = 25`（可导出常量）。
  - `indexUserSocket(userId, client, meta)` / `unindexUserSocket(clientId)`：见 D7；幂等；`unindex` 从 set 删 socket、空则删 key、删 `socketUsers` entry。
  - `verifyClient` 返回值改为 `{ userId, jti, ver } | null`（内部 `sub/jti/ver`；`ver = payload.ver ?? 0`；只有通过全部校验才返回）。
  - `handleConnectionInner`：`const verified = await this.verifyClient(client, auth); if (!verified) return; const { userId, jti, ver } = verified;`；`runWithTrace` 内、`clientGone/client.connected === false` 检查（失败时 dropPeer 返回，不登记）之后：
    ```ts
    this.indexUserSocket(userId, client, { jti, ver });
    // 登记后二次复核，关闭握手验真与撤销事件之间的 TOCTOU
    let stillActive: boolean;
    try { stillActive = await this.session.isActive(jti, userId, ver); } catch { this.unindexUserSocket(client.id); this.rejectHandshake(client, ErrCode.UPSTREAM_UNAVAILABLE, 'session store unavailable'); return; }
    if (!stillActive) { this.unindexUserSocket(client.id); this.rejectHandshake(client, ErrCode.TOKEN_EXPIRED, 'token has been revoked or expired'); return; }
    if (await this.isBanned(userId)) { this.unindexUserSocket(client.id); this.rejectHandshake(client, ErrCode.USER_BANNED, 'user is banned'); return; }
    if (clientGone || client.connected === false || !this.socketUsers.has(client.id)) { this.unindexUserSocket(client.id); this.dropPeer(client.id); return; }
    ```
    之后继续原有日志/连接名额/建下游逻辑（**在最后一个 await 之后、同步创建下游 `io()` 之前**必须完成 `socketUsers.has(client.id)` / `clientGone` / `client.connected` 终检；`io()` 调用与 `peerSockets.set` 之间无 await，因此踢线（同步 unindex）一旦发生必被该终检捕获）。
  - `disconnect` 监听闭包、`handleDisconnect`、`onApplicationShutdown`：调用 `this.unindexUserSocket(client.id)`；`onApplicationShutdown` 清空 `kickTimers`（clearTimeout 后 clear）、`userSockets`/`socketUsers`（对字段/清理使用可选链或确保夹具初始化——同时更新 `proxy-shutdown.test.ts` 夹具，见 §3.10）。
  - `kickUserForRevocation(event)`：
    - 映射见 D7；对 `password_changed/password_reset` 且 `typeof event.version === 'number'` 时跳过 `socketUsers.get(client.id)` 中 `ver >= event.version` 的 socket（元数据缺失时视为旧连接踢）；事件无 version/封禁时全部踢（封禁带 version 也全踢）。
    - 目标集合为空：记日志 return 0（不抛）。
    - 每个 socket：构造 `payload = { code, message, reason: payloadReason }`；try `validateOutbound({ type:'system.error', version:0, payload })`（异常 log error 仍继续断开）；try `client.emit('system.error', { version:0, payload })` catch 忽略；`this.dropPeer(client.id)`；`this.unindexUserSocket(client.id)`；`const timer = setTimeout(() => { this.kickTimers.delete(timer); try { client.disconnect(true); } catch {} }, KICK_DISCONNECT_GRACE_MS); timer.unref?.(); this.kickTimers.add(timer);`。返回处理数。
    - 注意 dropPeer 先断开下游；宽限期内客户端若发消息不会转发（peer 已断/队列空，随后 disconnect 清理）；停机清 timer 后由既有 shutdown 逐个 `client.disconnect(true)`。
  - 不改变既有握手校验顺序（维护→端闸→auth token→typ→session→mcp→ban→device）与新增二次复核顺序（session→ban→终检）。
  - 注意 `verifyClient` 现有测试调用/断言：`proxy.gateway.test.ts` 断言 `session.isActive` 参数 (`jti, sub, ver`)，二次复核同参；新增测试覆盖 TOCTOU（首次 true 二次 false / 首次 true 二次 ban flag 命中 / 二次复核期间 kick 后 `socketUsers.has` 终检拒建下游）。

### 3.5 protocol：`system.error.reason`

- `packages/protocol/src/messages.ts`：`| { type: 'system.error'; version: number; payload: { code: number; message: string; reason?: 'revoked' | 'banned' } }`；`system.warning` 不变。
- `packages/protocol/src/validate.ts`：保留 code/message 校验；若 `type === 'system.error' && p.reason !== undefined` 则要求 `p.reason === 'revoked' || p.reason === 'banned'` 否则抛 `ProtocolError("$.payload.reason must be 'revoked' | 'banned'")`。测试正反例（无 reason/两值通过、非法值抛、system.warning 不变）。
- 改动后 `npm -C packages/protocol build` 更新 `dist`，再跑 gateway/client lint/test。

### 3.6 客户端被踢闭环

- `apps/client/src/net/session.ts`：
  - `CreateSessionOptions` 增 `onSessionKicked?: (payload: { code: number; reason: 'revoked' | 'banned'; message?: string }) => void;`
  - `client.on('system.error', ...)` 处理器首段：若 `payload.reason === 'revoked' || payload.reason === 'banned'`：`options.onSessionKicked?.({ code: payload.code, reason: payload.reason, message: payload.message }); return;`；否则保持既有 known/TOAST 逻辑。
- `apps/client/src/composables/useGameSession.ts`：import `ErrCode`（protocol）与 `playerMessage`（`../net/copy`）；`createSessionOptions` 增：
  ```ts
  onSessionKicked: ({ reason }) => {
    const text = playerMessage(reason === 'banned' ? ErrCode.USER_BANNED : ErrCode.TOKEN_EXPIRED, { context: 'auth' });
    auth.sessionEnded(text);
  },
  ```
  文案按 `reason`（banned → 封禁全串；revoked → 登录状态已失效）；code 仅用于日志/兼容可忽略；`auth.sessionEnded` 内部 `clearLocalSession` 使用 `stopSessionHook` 销毁 WS 清 store + storage + 回 login + `error=text`。
- `apps/client/src/net/socket.ts`：`handleSocketDisconnect(reason?)` 首行 `if (this.destroyed) return;`；`socket.on('connect', ...)` 与 `socket.on('connect_error', ...)` 回调首行加 `if (this.destroyed) return;`（防销毁后迟到事件改相位/发续期/重连）；其余不变。
- 测试与源码闸见 §4.3。

### 3.7 room-service 消息级封禁兜底

- `packages/room-service/src/gateway/message.router.ts`：`dispatch()` 顶部（进入 switch 前）：
  ```ts
  if (message.type.startsWith('game.')) {
    if (await readRiskFlag(deps, riskFlagKey.banned(userId), 'risk:banned')) {
      throw new DomainError(ErrCode.USER_BANNED, '用户已被封禁');
    }
  }
  ```
  经既有 `DomainError` 分支 ack 11003 + warn 日志；旗读故障 `readRiskFlag` fail-open + error 日志；`room.match`/`room.join` 既有读点不重复（它们不是 `game.` 前缀）。测试见 §4。

### 3.8 管理后台与静态闸

- `admin/index.html`：`#ar-action` 下拉增加 `<option value="device_unbind">device_unbind</option>`。
- `scripts/verify-admin-static.mjs`：在既有 `arActionSelect` 作用域断言 `value="device_unbind"`。
- 玩家自改密审计不做；`admin/app.js` 不改。

### 3.9 文档与台账

- `docs/design.md`：§5.1 补玩家实时踢线（`session:revoked`、版本字段、独立订阅、at-most-once/登出残余）；§6.3 协议表 `system.error` payload 更新为 `{ code, message, reason? }`（与 protocol/client-protocol 同步）；§7.1 补 WS userId 索引/踢线订阅/登记后复核与最终 `socketUsers` 终检、管理面 5.5 会话校验 + 503；§7.2 补改密/重置/封禁发布事件；§7.3 补 `game.*` 封禁旗兜底与开销；§7.5 管理面补 `jti/ver`、`admin:session:{jti}`/`admin:sessions:{adminId}`/`admin:user:{adminId}:ver`、行锁+版本撤销/原子签发/1213 有界重试、CLI 复位撤销、fail-closed、旧令牌重登、无服务端 logout 残余、Redis 持久化/不淘汰；§10.1 Redis 键表加三个管理键与 `session:revoked` 频道说明；§11/R1/R28 更新残余。
- `docs/ops/first-deploy.md`：管理面章节补令牌撤销/失效语义（PATCH 停用/改角色/重置口令与 hatch 复位立即吊销；旧令牌升级后重登；登录/鉴权/撤销依赖 Redis，Redis 不可用 503 fail-closed → 恢复 Redis 后再 hatch；管理后台登出仅清本地 token，需主动失效用重置口令/停用；管理版本键与会话键 Redis 要求；玩家实时踢线语义/at-most-once、房间兜底、审计 `device_unbind` 选项、自改密不写风控审计）。
- `docs/client-protocol.md`：`system.error` payload 加可选 `reason` 与语义、旧服务端兼容、被踢后客户端行为。
- `docs/superpowers/plans/deviation-ledger.md`：**保留 N53 原记录**并在同行追加“2026-12-31 第五批：实修关闭（会话白名单+索引+版本/行锁+原子 Lua/网关校验+CLI 撤销；残余：无服务端 logout、手动改库、Redis 索引/版本键丢失需持久化）”；R28/第四批残余在 N53 邻近或 account-security spec §5 追加第五批注记（实时踢线覆盖改密/重置/封禁；残余：pub/sub at-most-once、system.error best-effort、登出/丢事件）；N36 不动。
- `docs/superpowers/specs/2026-12-31-account-security-design.md`：§5 残余第 1 条标注第五批部分关闭（改密/重置/封禁实时踢线 + 残余）。

### 3.10 conformance slice-19 适配（不新增切片）

- `tools/conformance/src/slices/slice-19-admin-rbac-audit.ts`（同步修订；更新文件头说明）：
  - 新增 helper `addAdminSession(jti, sub, role, ver = 0)`：`redisRaw(['SET', `admin:session:${jti}`, JSON.stringify({sub, role}), 'EX', '3600'])`；可能还需确保版本键缺失（ver 0）或不存在冲突；生成唯一 `jti`（如 `s19-${TAG}-${random}`）。
  - G3：补充负例“完整 claims+jti+ver 但无 Redis 会话 ⇒ 401 10005”（可用 `signHs256` 带随机 jti 不写 Redis）；正对照改：`jti` 随机、`ver: 0`、`sub: '999999'`, `username: BOOTSTRAP_USERNAME`, `role:'super_admin'`, 调 `addAdminSession(jti,'999999','super_admin',0)` 后再请求 `/api/admin/accounts` 期望 200；测试后 `finally` 中 `DEL admin:session:{jti}` 清理。`addAdminSession` 用 `redisCli`（或检查 `redisRaw.status===0 && OK`）失败抛 `ConformanceError`，不得静默让正对照以 401 失败掩盖原因。原有缺 claims/旧形/坏 role/篡改仍 401。说明：`sub:'999999'` 不对应库内行但仅用于 claims/policy 正对照；会话值匹配即可。
  - G2：停用 viewer（吊销其会话）→ 复启后 `g2Ok` 登录得到新 token；将 `s.viewerToken = g2Ok.body.data.token`（或重新 `loginOneTime`）再供 G5 使用；停用后、复启前可加一条旧 `viewerToken` 请求期望 401/10005（新增撤销语义断言），之后不复用旧 token。
  - G6 并发互降：**接受失败方为 409 或 401**（获胜方 PATCH 成功后立即吊销目标账号全部会话；若失败方请求尚未通过网关 `AdminSessionGuard`，会先得 401/10005 而不是进入 config-service 得 409）；断言状态组合为 `200,409` **或** `200,401`（排序后），信封码对应 `0,10001` 或 `0,10005`；仅当失败方为 409 时断言 `不能停用或降级最后一名超级管理员` 文案；始终断言最终活跃超管 ≥1 且含引导号。复原分支：
    - 若 `g6DemoteAdmin.status === 200`（sup 把 admin 降级，admin 会话被吊销）：用 `s.supToken`（仍有效）PATCH `/accounts/${s.adminId}` 回 `super_admin`（200）；`s.adminToken = await adminLogin()` 重新登录引导号；`s.supToken` 仍有效。
    - 若 `g6DemoteSup.status === 200`（admin 把 sup 降级，sup 会话被吊销）：用 `s.adminToken`（仍有效）PATCH `/accounts/${s.supId}` 回 `super_admin`（200）；`s.supToken = await loginOneTime(USERNAME_SUP, 'super_admin', 'super_admin')` 重新登录 sup。
    - 之后继续 `GET accounts` 用新的 `s.adminToken`；finally 兜底：角色复原优先用仍有效 token，若 401 则用 `adminLogin()` 重新登录引导号再试；更新原注释。
  - 说明：`admin-login-fail` 桶只对 `/api/admin/login` 计数；G3 的 GET 无会话 401 由 AdminAuth 失败，不进限流、不计数；G2 停用后登录失败按既有逻辑计数（既有用例已处理）。
  - 运行 `npm -C tools/conformance test`/`lint`（不跑真栈）。

## 4. 测试判据

### 4.1 管理面令牌吊销（S1）

- `packages/config-service/test/admin-session-store.test.ts`（新）：
  - 键名精确：`admin:session:j1`、`admin:sessions:7`、`admin:user:7:ver`；TTL 常量 7200；Lua 文本/语义（fake 按 Lua 执行 create/revoke）；`parseAdminVersion` null→0、`'3'`→3、`'01'`→1、非法（`'abc'`/`''`/`' 1'`/`'-1'`/`'1.0'`/`'9007199254740992'`）抛；`createAdminSession` 1/0/-1 路由与 fake 状态（含版本键非法 `-1`、前导零数值相等）；`revokeAdminSessions` 删索引内全部 jti、清索引、版本 +1、不影响其他管理员，返回 `{removed,version}`；非法响应抛错；Redis 异常上抛。
- `admin-auth.test.ts`（夹具补 fake redis/transaction；**每个测试 `beforeEach` 调用 fake admin Redis `reset()`**，避免会话/版本键跨测试残留——F-09）：
  - `signToken` claims 含 `jti` 非空与 `ver=0`（或传入 ver），既有 `sub/username/role/aud/exp-iat=7200`。
  - `issueTokenForLogin`：事务内 `FOR SHARE` 锁定读；`createAdminSession` 原子 Lua 参数/expectedVersion；成功返回 token/role/username；Redis 失败/缺 redis/版本非法/创建返回 -1 ⇒ 503 10007 且无 token；版本冲突（fake 首次返回 0 第二次 1）重试成功；恒冲突 ⇒ 503；锁定读行 `password_hash` 与初始不同 ⇒ `invalid`（HTTP 401 同句 + 失败事件、无 touch、不写会话）；`status=disabled` ⇒ `disabled`（HTTP 403 + 失败事件、无 touch）；角色变更后登录返回/签发新角色与新版本；初始 disabled 仍 403。
  - 可挂起/放行的事务互锁测试（F-08）：构造 fake `DataSource.transaction` 串行队列/互锁，使登录事务的 `FOR SHARE` 读在 PATCH/CLI 事务提交后才执行（模拟行锁等待）；断言登录读到撤销后的新哈希/新版本（哈希变化 ⇒ 401，不停留在旧行+新版本）；断言撤销发生在登录事务内读版本之前/之后按真实锁序；并明确边界：真 MySQL 行锁语义由 slice-19 G6 权威轮与真库验证，单测不替代锁语义（登记在 spec §5/交付报告）。
  - HTTP 登录成功 200 `{token, expiresIn:7200, username, role}`、claims 含 jti/ver、写会话（键值/EX/SADD/EXPIRE）、查询序 `[ENABLED, FIND, LOGIN_LOCK, TOUCH, EVENT]`；Redis 故障 ⇒ 503 `{code:10007,message:'服务暂时不可用，请稍后重试',data:null}` 且无 token、无 touch/无 success 事件（L2）；失败分支（401/403/400）不写会话/不签令牌；既有七步失败矩阵/密钥链/空串回落/事件 IP/⚙️19 边界全绿。
  - `FakeAdminDb` 增 `transaction`/manager query、`ADMIN_LOGIN_LOCK_SQL` 处理、可变/可控行；`resetLogs` 不清账号（沿用），fake admin Redis 单独 reset。
- `admin-accounts.test.ts`（夹具补 fake redis；`beforeEach` reset fake admin Redis 与 DB——F-09）：
  - PATCH 改角色/停用/启用/重置口令 ⇒ 调用撤销（fake 断言会话键删除/索引清/版本 +1 或 eval 参数），且撤销调用在 UPDATE/留痕之前同事务（用共享 `order[]`/`vi.fn().mock.invocationCallOrder` 钉跨 SQL/Redis 顺序——F-16；`FakeAdminDb.queries` 只记 SQL）；同值无操作 PATCH 不撤销；自改口令（允许）撤销并返回 200；三闸拒绝/400/404 不撤销；Redis 撤销失败 ⇒ 503 `{code:10007,message:'服务暂时不可用，请稍后重试',data:null}` 且无 UPDATE/留痕、账户不变；目标行 SQL 全文 `... FOR UPDATE`；**1213 死锁有界重试**：四种错误形态（errno/code/driverError/message）首次抛出后第二次成功；连续 3 次 1213 抛最后错误（HTTP 映射/原始错误按实现），非 1213 不重试；重试重跑事务含重新校验/撤销（版本可 +2 安全）；既有 CRUD/三闸/留痕/审计用例全绿。
- `admin-reset.test.ts`：`revokeAdminSessions` 已存在账号复位在事务内 UPDATE 前调用（参数 String(id)）；新建不调用；撤销失败 ⇒ exit 1、stderr、无 ok/口令、无 UPDATE/留痕；SELECT SQL 含 `FOR UPDATE`；既有用例全绿。
- `packages/api-gateway/test/admin-session.guard.test.ts`（新）：
  - 键形状与 config-service 一致；会话 JSON `{sub,role}` + 版本相等 ⇒ true；缺会话/false；版本不等/缺键(按0)/sub 不同/role 不同 ⇒ false；非法版本值/损坏 JSON/缺字段 ⇒ 抛错；Redis get 抛错上抛；断言 `get` 读取键名。
- `admin.middleware.test.ts`（更新+新增）：
  - 既有用例迁移：令牌带 `jti` + `ver:0`；构造 `new AdminAuthMiddleware(guard)`（mock guard 默认 true）；claims 缺/空/非串 `jti` 或 `ver` 非法 ⇒ 401 10005 且 guard 未调用；guard 收到 `(jti, sub, role, ver)`；guard 返回 false ⇒ 401 10005 不注入不 policy；guard 抛错 ⇒ 503 + `{code:10007,message:'admin session store unavailable',data:null}` 不注入；成功注入三头/fp；policy 矩阵/四角色/归一/剥头/密钥链保持绿；旧无 jti 令牌 401。
- 网关其他挂载测试（`gateway.controller.test.ts` auth chain、`http-rate-limit.test.ts`、`client-gate.middleware.test.ts`）：补 `AdminSessionGuard` provider/mock/构造；既有断言保持；坏/无令牌先 401 不进限流。
- 真实 Redis opt-in：`packages/config-service/test/admin-session-store.redis-contract.test.ts`（`REDIS_CONTRACT_URL` 未设 skip）：真实 `createAdminSession`（版本匹配成功/不匹配失败/非法版本 -1）与 `revokeAdminSessions`（返回 `{removed,version}`、删除会话键、清索引、版本递增、二次撤销 removed=0 版本继续、其他管理员不受影响）、TTL 存在/索引成员；真实 Redis 下 fake 语义不替代 EVAL。

### 4.2 玩家实时踢线（S2）

- user-service：
  - `session-revocation.test.ts`（新）：`publishSessionRevoked` publish channel/payload（含 version/省略 version）；publish 抛错只 warn 不抛；channel/payload 字面逐字。
  - `account-security.service.test.ts`：改密成功 ⇒ publish `{userId:规范 id, reason:'password_changed', version:<新版本>}`；重置成功 ⇒ `password_reset` + version；失败（旧密码错/策略/回滚/用户不存在）不发布；publish 失败仍返回 relogin/password 并 warn；fakeRedis 补 `publish`。
  - `risk-admin.test.ts`：ban 成功提交（旗写成功/旗写失败）⇒ publish `{userId, reason:'banned'}`（无 version；在 COMMIT/旗操作之后）；unban/dismiss/throttle/unthrottle 不发布；publish 失败动作仍成功并 warn；事务失败/409 不发布；FakeRedis 补 `publish`（记录调用）。
- gateway：
  - `session-revocation.subscriber.test.ts`（新）：
    - `parseSessionRevocationEvent` 合法三 reason（含/不含 version）；非法 JSON/缺 userId/空/未知 reason/version 负数/小数/字符串/超安全整数/非对象 ⇒ null。
    - onModuleInit 经注入 factory 建独立连接（factory 被调；构造器无 `REDIS` 注入；**源码闸精确断言**：不包含从 `./session.guard` 导入 `REDIS`、不包含 `@Inject(REDIS)`；包含 `new Redis(`/factory 调用——避免裸子串 `REDIS` 被 `SESSION_REVOCATION_REDIS_FACTORY` 误伤——F-14）；subscribe `session:revoked`；message 合法 ⇒ `proxy.kickUserForRevocation(event)`；非法 ⇒ 不调用 + warn；`ready` 再次 subscribe；subscribe reject/error 只 warn；shutdown 后 `handleMessage` 不再调用 proxy 且连接 `disconnect` 被调；非固定频道忽略；回调抛错不炸 Redis 事件循环（记 error）。
    - 多副本（F-12）：构造两个 subscriber/两个 ProxyGateway（或两个 proxy 假体共用同一事件分发），同一事件广播到两实例：各自只调用本实例 proxy.kickUserForRevocation，且不会对另一实例连接产生副作用（可用两个 ProxyGateway + 各自 socket 验证只断各自连接的 `user-1`，另一实例的其他用户 socket 不受影响）。
  - `proxy.gateway.test.ts`：
    - 索引：验签成功后 `userSockets` 含 socket/`socketUsers` 元数据 `{userId,jti,ver}`；同用户多 socket 全登记、不同用户分开；`client.trigger('disconnect')`/`handleDisconnect`/`onApplicationShutdown` 清理（`proxy-shutdown.test.ts` 同步更新夹具）；握手失败（缺 token/坏 token/10004/11003/设备/mcp）不登记；N1 断线竞态不登记；登记后二次复核：首次 `isActive` true 二次 false ⇒ 10004/不建下游/索引清理；二次 `isActive` 抛错 ⇒ 10007；二次 `isBanned`（exists 顺序 0 后 1）⇒ 11003；二次通过 ⇒ 正常建连（`isActive` 至少两次同参调用；更新必要的既有 mock/断言）。
    - 二次复核期间踢线（F-03）：用 deferred 挂住二次 `isActive`；期间调 `kickUserForRevocation`（unindex + 定时 disconnect）后 resolve true ⇒ `handleConnectionInner` 终检 `socketUsers.has` 失败，**不创建下游**（`peerSockets` 0）、索引保持空；仅由定时器 disconnect；补 F-11 边界：密码类事件无 `version` ⇒ 全部踢；socket 元数据缺 `ver`（旧连接）视为 `< version` 踢；封禁带/不带 version 均全踢；二次 `isBanned` 读失败（exists reject）⇒ fail-open 放行（不改变初次行为）且 error 日志。
    - `kickUserForRevocation`：`password_changed` + version=1 ⇒ ver=0 socket 收到 `system.error` payload `{code:10004,message:'登录状态已失效，请重新登录',reason:'revoked'}`，`dropPeer`（下游断开）/索引清理，25ms 后 `disconnect(true)` 调用；`password_reset` 同；`banned` ⇒ 11003 + reason `banned`，无 version 也踢；同用户多 socket 全踢（按版本过滤时只踢旧）；新版本 socket（ver >= event.version）不被踢、无 emit/disconnect；不同用户不受影响；无匹配用户不抛；emit 抛错仍清理/断开；`validateOutbound` 调用（payload 合法）或可通过源码/ spy 断言；宽限期间不立即 disconnect（用 fake timers 或 await）；**停机清 timer（F-18）**：kick 后 `onApplicationShutdown` 再推进 25ms，不出现额外 `disconnect(true)` 调用（timer 已清）。
    - 既有握手/限流/状态机回归全绿（含二次复核适配）。
  - 真实 Redis opt-in：`packages/api-gateway/test/session-revocation.redis-contract.test.ts`（未设 `REDIS_CONTRACT_URL` skip）：真实 Redis 建 `SessionRevocationSubscriber`（factory 返回独立真实 Redis）+ 假 proxy，另一连接 `PUBLISH session:revoked` payload（含 version），等待 proxy.kickUserForRevocation 被调且 payload 一致；关闭连接。
- protocol：`messages.test.ts` 增 `system.error` 无 reason/合法 reason/非法 reason 正反例（validateOutbound/Inbound）；类型计数不变。
- 客户端：`apps/client/test/session-revocation.test.ts`（新）：
  - `createGameSession`：带 reason revoked/banned 的 `system.error` 调 `onSessionKicked` 一次（code/reason/message），不产生普通 notice/`onReconnect`；无 reason 的 10004/11003 保持旧行为（现有 connection-* 覆盖）。
  - 集成 `useGameSession` + Pinia auth store + FakeSocket + `startGameSession`（或 createSessionOptions）：预置 session/storage 并记录被踢前 fetch/connect 调用基线；推送 `system.error {code:10004,reason:'revoked'}`（及 `11003/reason:'banned'` 两例）：`auth.loggedIn=false`、`page='login'`、`auth.error` 分别 = `登录状态已失效，请重新登录` / `该账号已被封禁，如有异议请联系客服`、`loadSession()===null`、`currentSession.value===null`、socket.disconnect 被调、被踢后无新增 refresh fetch、无新增 connect/reconnect/game.reconnect；`socket.destroyed` 后模拟迟到 `io server disconnect` 与迟到 `connect`/`connect_error` 无额外状态变化/请求（F-05）。
  - 源码闸（F-04）：`session.ts` 含 reason 分支、`useGameSession.ts` 按 reason 选 `playerMessage` 并调 `auth.sessionEnded`；`socket.ts` 的 `handleSocketDisconnect` **函数块内**（用 `fnBlockAt` 圈定，避免同文件其他 `if (this.destroyed) return;` 造成假判别）含首行 destroyed 守卫，且 `socket.on('connect'`/`connect_error` 回调块含 destroyed 守卫；加负向自证（截取/改写片段能判别缺失）。
  - 既有 connection-rejected/connection-dead/connection-silent-renew/auth-flow/account-security/auth-ui-wiring 等全绿。
- room-service：`message.router.test.ts`：`game.bid/play/pass/reconnect/resync/trustee` 代表/参数化旗在 ⇒ 11003 且下游/`socket.join` 等未调用；旗读故障 ⇒ 放行 + error 日志含 `risk:banned`；无旗正对照仍转发；`room.match`/`room.join` 既有封禁读点用例保持绿；`ws.gateway` 回归。

### 4.3 S3 审计/静态/契约/回归

- `scripts/verify-admin-static.mjs`、`admin-players-probe.mjs`、`admin-config-tabs-probe.mjs`、`verify-monitoring` 绿。
- `tools/conformance`：`npm -C tools/conformance test`、`npm -C tools/conformance run lint` 绿；slice-19 变更必须通过编译/lint（真栈权威轮执行，无 Docker 本机不跑真栈）。`npm -C packages/protocol build`（先）→ `npm -C packages/protocol test` / `lint`。
- `npm -C packages/{user-service,api-gateway,config-service,shared,protocol,room-service} test` 与 `lint`；`npm -C apps/client test`/`lint`。
- 真实 Redis opt-in 契约测试：本机无 `REDIS_CONTRACT_URL` 时全部 skip（输出可见 skip 数），交付报告注明未执行；有 Redis 环境可 `REDIS_CONTRACT_URL=redis://127.0.0.1:6379` 运行。
- 无 Docker 不跑真栈 conformance；登记边界。`git status` 干净、每任务独立 commit。

## 5. 错误处理、边界与显式残余

- **管理面**：Redis 故障：登录签发失败 503/10007（管理面信封 `{code:10007,message:'服务暂时不可用，请稍后重试',data:null}`）；PATCH/CLI 撤销失败回滚（PATCH 503/10007，CLI exit 1 且无成功输出）；网关会话校验失败 503/10007；旧令牌/缺 jti/缺 ver/会话缺失/role 不匹配/版本不匹配 401 10005（与验签失败同句）；policy 仍 403 10003；不新增错误码。撤销失败不产生半更新；撤销成功后 DB 提交失败仅提前失效令牌与版本递增（安全方向，需重登）。索引丢失/淘汰但版本键在 ⇒ 撤销仍通过版本拒绝旧令牌；版本键丢失（无持久化/被淘汰）⇒ 旧 `ver>0` 令牌全失效 fail-closed；若版本键与会话键同时丢失 ⇒ 会话缺失 401；版本键丢失且旧 `ver=0` 会话仍在为理论复活窗口 → 运维要求 Redis 持久化/不淘汰管理键（沿用第四批玩家版本键要求）。
- **自改口令**：管理员通过 PATCH 修改自己的口令允许（闸 1 只禁自身停用/改角色），成功后自己的当前令牌也立即失效，需重新登录；文档/运维注明。
- **手动改库**：绕过应用直接修改 `admin_accounts.role/status` 不会改 Redis 会话/版本；网关不查 DB，因此不在本批保护范围（显式残余；如需覆盖需网关查库=方案 C，不做）。D1 的 role 校验只防错写/半撤销，不宣称覆盖 DB 直改。
- **多实例**：管理会话/版本与玩家 pub/sub 均基于共享 Redis；网关多副本各自校验会话/各自订阅，Pub/Sub 广播到每个副本、每副本只踢本地匹配 socket；不会重复断开其他实例连接（socket 只属于一个实例）。
- **玩家实时踢线残余**：Redis pub/sub at-most-once（订阅断线/丢消息/进程崩溃时事件不补投；重连后无补偿）⇒ 改密/重置后已建 WS 可能延迟失效直至下次握手/HTTP/空闲回收（R28 残余收窄但仍存在）；封禁另有 room `game.*` 旗兜底；登出不发布事件（单会话登出且客户端自断；不踢其他设备；按 jti 精确踢线另案）【2026-12-31 第七批注记：已实现登出发布 `logout` 事件并按 userId+jti 精准踢线；残余改为 at-most-once、system.error best-effort、REST 轮换 access 后旧 jti 其它页签不命中、旧客户端协议拒绝；详见新 spec §5】【2026-12-31 第八批注记：会话族 sid 收口——新令牌下旧轮换 access 登出即撤销、REST 轮换后 WS 按 sid 命中；残余改为 legacy/旧实例混跑降级、索引丢失、EVAL 响应歧义、并发窗口、多页签 R35、边界输入、at-most-once/best-effort、旧客户端；详见新 spec §5】【2027-01-01 第十批注记：logout/rotate 并发窗口已由 rotate 单段 Lua 原子化关闭，其余残余维持】；`system.error` 为 best-effort（网关加 25ms 宽限降低丢帧；若仍丢失，客户端退化为既有 `server_rejected` 死态（提供重新登录清场），不宣称绝对自动清场）；发布失败仅 warn 不阻断已提交动作；延迟 ban 事件在 unban 后可能误踢新登录（低频，登记）。**Redis 整体不可用组合残余（F-07）**：ban 事务提交后旗写失败（warn）+ 同一 Redis 的 publish 失败（warn），且 room `game.*` 兜底读同一缺失旗且 fail-open ⇒ 已建 WS 既不会被踢也不会被房间动作拦住，直至 Redis 恢复后扫描自愈补旗（既有 ≤1h 收敛，沿用风控片残余）；DB `users.status='banned'` 已生效，阻止新登录/新握手（握手读旗 fail-open 的窗口同既有）；不宣称此故障组合下实时生效。
- **真库并发边界（F-08）**：单测用 fake 事务互锁/顺序断言验证登录 `FOR SHARE` 与 PATCH/CLI `FOR UPDATE` 的代码路径与撤销版本语义，但**不证明 MySQL 行锁/1213 真实行为**；真库并发（G6 互降）由 conformance slice-19 权威轮验证；PATCH 已加 1213 有界重试（≤2 次）且失败方接受 409 或 401（网关会话吊销竞态）。
- **room 兜底开销**：每 `game.*` 消息 +1 次 Redis `EXISTS`（用户限流 20/5s、风险档 3/s 封顶），flag 读故障 fail-open + error 日志（与既有旗读一致）；不加改密/重置消息级检查（room 无令牌版本上下文）。
- **客户端**：被踢清本地会话/销毁 WS/回登录页；`destroyed` 守卫防迟到断线触发静默续期/重连；旧服务端不带 `reason` 仍走原路径（10004 静默续期 / 封禁死态）；旧客户端忽略 `reason` 字段退化为现有行为；不新增本地定时器/轮询。
- **ban 事件 userId**：沿用既有 `risk:banned:{userId}` 与路径输入同源（管理端传入值）；非规范/大小写差异的输入与既有封禁旗同源残余，不引入新错键面（登记）。
- **Redis 运维**：管理会话/索引 TTL 2h；管理版本键无 TTL；玩家 `session:user:{userId}:ver`、管理 `admin:user:{adminId}:ver` 均要求持久化/不淘汰；`session:revoked` pub/sub 无持久化（at-most-once）。
- **不新增**：服务端管理 logout、协议错误码、配置键、DB 迁移、growth/申诉/短信、真栈 conformance 运行（无 Docker 边界登记）。
- **设备解绑踢线（2027-01-01 第十二批注记）**：`session:revoked` 事件 reason 增内部值 `device_unbind`（载荷 `{userId, reason:'device_unbind'}`，无 version/jti/sid；user-service `DeviceBindingsService.unbind` 提交后发布）；网关解析后按既有非 banned/logout 分支以 `revoked` 文案（`10004` + 「登录状态已失效，请重新登录」+ `reason:'revoked'`）踢该 userId 本实例全部本地连接（显式不按版本过滤）；客户端/protocol 零改动（`system.error.reason` 仍三值）；只踢 WS 不吊销令牌/不递增版本；旧设备 refresh/密码静默首绑抢回（U9）、迟到事件误踢、滚动升级旧网关忽略、at-most-once/发布失败只 warn 残余登记。**【2027-01-02 第十三批注记】**`session:revoked` 的 `banned`/`device_unbind` 内部事件增可选 `at`（发布前捕获 epoch ms≥1e12；`logout`/`password_*` 带 at 拒）；网关 meta 记 JWT `iat`（缺省不写键）并跳过 `iat*1000 > at` 的新会话（缺 at/iat 回退全踢；同秒/时钟 NTP/旧网关忽略未知字段/旧 user-service 无 at 残余登记）；protocol/client/`system.error.reason` 三值不变；`banned` 不重查封禁旗。详见 `2027-01-02-batch13-registration-retry-local-fail-unbind-reclaim-design.md`。

## 6. 风险

- **测试夹具大面积迁移**：`AdminAuthMiddleware`/`AdminAuthService`/`AdminAccountsService`/CLI 新增依赖与行锁 SQL/查询序；波及 `admin.middleware.test.ts`、`gateway.controller.test.ts`（auth chain）、`http-rate-limit.test.ts`、`client-gate.middleware.test.ts`、`proxy-shutdown.test.ts`、config-service 测试夹具/`admin-auth`/`admin-accounts`/`admin-reset`、`conformance slice-19`；必须同步且不弱化既有断言。
- **DI 解析与值导入**：`AdminSessionGuard`/`AdminAuthMiddleware`/`SessionRevocationSubscriber` 必须可被 Nest 容器解析（`AppModule.providers`、`@Global` RedisProviderModule、值导入防擦除）；手搭测试 app 缺 provider 会单测绿而真容器崩；`proxy-shutdown.test.ts` 用 `Object.create` 绕过构造器需初始化新 Map/防御清理。
- **共享 Redis 连接不被订阅污染**：订阅者必须独立 `new Redis`；测试证明用 factory/不复用 `REDIS`。
- **索引/版本/清理竞态**：`userSockets`/`socketUsers` 清理覆盖 disconnect 监听、`handleDisconnect`、`onApplicationShutdown`；`await` 期间断线/握手失败不登记；登记后二次复核与 kick 并发安全（重复 unindex/disconnect 幂等）；踢线时 dropPeer 防下游残留。
- **Lua 真实语义与并发**：admin 原子签发/撤销/版本、玩家 revokeAll、pub/sub 真实行为需 opt-in 契约测试；本机无 Redis 时只有 fake 语义，不得声称真栈已验证；登录 `FOR SHARE` 依赖 MySQL 8（真库权威轮验证并发，单测钉 SQL 文本 + fake 顺序）。
- **协议兼容与构建**：`system.error.reason` 可选字段不得破坏既有 validator/旧端；`validateOutbound` 仅对 system.error 校验；改 `messages.ts/validate.ts` 后必须先 `npm -C packages/protocol build`，否则 gateway/client 消费旧 dist 形成假绿/红。
- **静态闸假绿**：`#ar-action` 作用域断言不被 `#aa-action` 满足；conformance slice-19 修改保持断言判别力（不删关键断言）。
- **客户端重连/静默续期回归**：`destroyed` 守卫与 `onSessionKicked` 不得影响既有握手 10004 静默续期、11003 死态、无级联重连测试；需要记录 fetch/connect 基线避免测试假绿/假红。
- **room 每消息 Redis 开销**：可接受但需在文档写明；直接 EXISTS 无缓存避免解封延迟。

## 7. 涉及文件

- **config-service**：`src/admin/admin-session-store.ts`（新）、`src/admin/admin-accounts.service.ts`、`src/admin-reset.ts`、`src/config/admin-auth.service.ts`、`src/config/admin.controller.ts`、对应 `test/*`（`admin-session-store.test.ts`、`admin-auth.test.ts`、`admin-accounts.test.ts`、`admin-reset.test.ts`、`helpers/config-probe.ts`、`admin-session-store.redis-contract.test.ts`）。
- **api-gateway**：`src/auth/admin-session.guard.ts`（新）、`src/auth/admin.middleware.ts`、`src/app.module.ts`、`src/gateway/proxy.gateway.ts`、`src/gateway/session-revocation.subscriber.ts`（新）、`test/*`（`admin-session.guard.test.ts`、`admin.middleware.test.ts`、`proxy.gateway.test.ts`、`proxy-shutdown.test.ts`、`session-revocation.subscriber.test.ts`、`session-revocation.redis-contract.test.ts`、`gateway.controller.test.ts`、`http-rate-limit.test.ts`、`client-gate.middleware.test.ts`）。
- **user-service**：`src/auth/session-revocation.ts`（新）、`src/users/account-security.service.ts`、`src/risk/reviews.service.ts`、对应 `test/*`（`session-revocation.test.ts`、`account-security.service.test.ts`、`risk-admin.test.ts`）。
- **protocol**：`src/messages.ts`、`src/validate.ts`、`src/messages.test.ts`（及 `npm -C packages/protocol build` 产物更新）。
- **room-service**：`src/gateway/message.router.ts`、`test/message.router.test.ts`。
- **client**：`src/net/session.ts`、`src/net/socket.ts`、`src/composables/useGameSession.ts`、`test/session-revocation.test.ts`（新）；受影响的既有测试按回归修。
- **admin/scripts**：`admin/index.html`、`scripts/verify-admin-static.mjs`。
- **conformance**：`tools/conformance/src/slices/slice-19-admin-rbac-audit.ts`（同步修订，不新增切片/种子）。
- **docs**：`docs/design.md`、`docs/ops/first-deploy.md`、`docs/client-protocol.md`、`docs/superpowers/plans/deviation-ledger.md`、`docs/superpowers/specs/2026-12-31-account-security-design.md`（残余注记）、本 spec 与实现计划 `docs/superpowers/plans/2026-12-31-session-revocation-realtime.md`。

## 8. 审查记录

### 设计对抗审查（2026-12-31，独立 reviewer）

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| B1 | 阻断 | 管理登录/CLI 与撤销竞态：登录在 scrypt 后、touch/event 之后写会话，PATCH/CLI 在事务内 UPDATE 前撤销；`createAdminSession` 非原子；旧凭据/旧角色可在撤销后拿到新会话（2h 有效），重新打开 N53 窗口 | 已改 D1/D2/D3/§3.1–3.2：新增 `admin:user:{adminId}:ver` 无 TTL 版本键；`ADMIN_CREATE_SESSION_LUA` 原子校验版本+写会话+入索引（1/0/-1）；`ADMIN_REVOKE_ALL_SESSIONS_LUA` 删会话清索引+INCR 版本；登录第 ⑦ 步改为事务内 `SELECT ... FOR SHARE` 锁定读账号行（比较哈希/状态/角色）+ 读版本快照 + 原子签发并重试一次；PATCH/CLI 目标行 `FOR UPDATE` + 事务内撤销。补可控并发/版本冲突/哈希变化/停用/角色变化测试与 Redis 契约测试。 |
| B2 | 阻断 | conformance slice-19 与新语义冲突（G3 dev 密钥伪造无 jti/无会话正对照、G2 停用复启后沿用旧 viewerToken、G6 互降后沿用被吊销的 admin/sup token），本机无 Docker 不可见，合 master 必红 | 已改 §1.1/§3.10/§7：本批同步修订 `slice-19-admin-rbac-audit.ts`（G3 正对照写 Redis 会话+新增无会话负例；G2 复启后重登/更新 viewerToken；G6 按成功分支用仍有效令牌复原并重登 admin/sup；更新注释与 finally）；纳入 `tools/conformance test/lint`；真栈边界登记。 |
| H1 | 高 | 管理会话索引键丢失/淘汰后 `revokeAdminSessions` 成为 no-op，旧会话键仍放行到 2h TTL | 已改 D1/D4/§3.1–3.2/§5：增加无 TTL 版本键，撤销 INCR 版本，网关 `AdminSessionGuard` 先比对版本（缺键按 0，非法/Redis 故障 fail-closed）再读会话；索引丢失仍拒绝旧版本；运维要求管理会话/版本键持久化/不淘汰；契约测试覆盖索引删除后版本拒绝。 |
| H2 | 高 | 网关握手与撤销事件 TOCTOU：`await verifyClient` 后才登记索引，事件可在登记前到达而漏踢（改密/重置无 room 兜底） | 已改 D7/§3.4：验签成功后先登记索引（带 `{jti,ver}`），再做二次复核（`session.isActive` 失败 10004、Redis 异常 10007、`isBanned` 命中 11003；任一失败 unindex + rejectHandshake）；补首次 true/二次 false 与二次 ban 命中确定性测试。 |
| H3 | 高 | 撤销事件只有 `{userId,reason}`，延迟事件会误踢撤销后新登录的合法连接 | 已改 D6/D7/§3.3–3.4：事件带 `version`（改密/重置取 `revokeAllSessions` 新版本）；索引存 socket token ver；密码类事件只踢 `ver < event.version`（无 version 全踢），封禁全踢；补新旧版本连接测试。 |
| H4 | 高 | 客户端清会话完全依赖 best-effort `system.error`；帧丢失时退化为可重试死态、本地会话残留 | 已改 D7/D9/§3.4/§3.6/§5：网关 `validateOutbound` 校验踢线帧并在 emit 后 25ms 宽限再断开（降低丢帧）；客户端按 reason 清场；明确残余并补“无 reason/帧丢失退化既有死态”说明与测试（不宣称绝对自动清场）。 |
| H5 | 高 | D1 声称 role 校验可防人工改库/撤销失败不成立（JWT role 与 session role 同源） | 已改 D1/§5：修正论证为防错写/半撤销；明确网关不查 DB，手动改库不在保护范围（显式残余）。 |
| H6 | 高 | `proxy-shutdown.test.ts` 用 `Object.create` 绕过构造器，新 Map 字段未初始化会在 shutdown 抛 TypeError；spec 漏列该测试 | 已改 D7/§6/§7：纳入 `proxy-shutdown.test.ts` 夹具更新并初始化新字段；实现清理用可选链防御；补停机索引清理测试。 |
| H7 | 高 | S1 实现决策未钉死（TTL 常量归属、中间件注入写法、原子性、值导入） | 已改 D1–D4/§3.1–3.2：TTL 唯一归属 `admin-session-store.ts` 并由 admin-auth 再导出；中间件 `constructor(private readonly adminSessions: AdminSessionGuard)` 值导入；注册 `AppModule.providers`；原子 Lua 方案钉死。 |
| H8 | 高 | 验证命令缺 `npm -C packages/protocol build`，protocol `main/types` 指向 dist，gateway/client 可能消费旧 validator/types | 已改 D8/D14/§3.5/§4.3：protocol 改动后先 build 再跑 gateway/client 测试/lint，列入全量验证命令。 |
| L1 | 低 | CLI 新增 Redis 连接生命周期（失败/用法路径需关闭；Redis 不可用阻断逃生通道） | 已改 §3.1：`try/finally` 中 `redis.disconnect()`；所有路径退出；运维文档写明 Redis 恢复后再执行 hatch。 |
| L2 | 低 | 登录签发失败 503 时 `touchLastLogin`/success 事件已发生 | 已改 D2/§3.1：签发前移至 touch/event 之前；失败返回 503 不写 touch/success；补精确测试；`invalid/disabled` 记失败事件。 |
| L3 | 低 | 订阅者关停/迟到消息与 quit 挂起 | 已改 D7/§3.4：`handleMessage` 首行判 `shuttingDown`；关停 `disconnect()` 置空；补关停测试。 |
| L4 | 低 | 主动踢线帧绕过 `validateOutbound` | 已改 D7/§3.4：踢线前对 `{type:'system.error',version:0,payload}` 调 `validateOutbound`；协议测试覆盖 reason 校验。 |
| L5 | 低 | 客户端按 code 取文案与 reason 语义耦合不足 | 已改 D9/§3.6/§4.2：按 reason 选 `playerMessage`（banned→USER_BANNED/revoked→TOKEN_EXPIRED），测试按 reason 钉文案。 |
| L6 | 低 | `revokeAdminSessions` 返回值语义（索引成员数 vs 删除数） | 已改 D1/§3.1：返回 `{removed:#members, version}` 与玩家 Lua 口径一致；契约测试同口径断言。 |
| L7 | 低 | ban 事件使用未规范化 `input.userId`，与既有旗键同源 | 已登记 §5 残余（沿用既有 `risk:banned:{userId}` 与路径输入同源；不引入新错键面）。 |
| L8 | 低 | 台账更新会覆盖 N53 历史；R28 无独立行 | 已改 §3.9/§0：保留 N53 原文并追加实修说明；R28 注记写入 N53 邻近/账本与 account-security spec §5，不伪造独立裁决。 |
| L9 | 低 | 客户端“无 refresh/无重连”测试判别力（初始握手 auth 回调 fetch 混淆、FakeSocket destroy 后断线） | 已改 §4.2：测试记录被踢前 fetch/connect 基线并断言后续增量为 0；用 FakeSocket 模拟 system.error→io server disconnect 与 destroy 后迟到断线。 |

结论：阻断项 B1/B2 与高优先级 H1–H8 均已在 spec 中给出明确设计或同步范围；低优先级 L1–L9 已吸收/登记。修订后进入实现计划。

### 计划对抗审查后增补（2026-12-31）

计划审查（F-01..F-19）要求的设计/范围增补已回填本次 spec：PATCH 目标行 `FOR UPDATE` + 闸 2 的 1213 死锁有界重试；G6 失败方允许 401 或 409；Gateway 登记后二次复核 + 建下游前 `socketUsers.has` 终检；kick 定时器停机清理；客户端 `destroyed` 守卫覆盖 `handleSocketDisconnect`/`connect`/`connect_error`；管理员版本解析边界口径；CLI Redis ready `ping`；Redis 不可用下 ban 旗写+publish+room fail-open 组合残余；真 MySQL 并发边界；服务/计划测试夹具 reset 与跨对象顺序断言；docs/design §6.3 同步。详细处置见实现计划「计划对抗审查记录」。

### 代码审查记录（2026-12-31，独立 reviewer，范围 `4e85468..HEAD`）

结论：**Critical 0 / Important 0**。Minor 6 项（M1–M6）处置详见实现计划「代码审查记录」：M1（踢线帧校验失败后仍 emit，当前 payload 恒合法不可达）、M2（`attemptSilentRenewal` await 后未复查 destroyed，既有代码、踢线路径不受影响）、M3（admin session store 对 Lua `null` 过宽容，真实 Lua 不返回 null）、M4（订阅者关停后迟到 ready 重订阅，无踢线），均按「不改已完成 Task 1–7 行为」登记为残余；M5 测试强度边界登记；M6 文档 `revokeAll` 笔误已改为 `revokeAllSessions`（conformance dist 需 build 属验证边界）。审查核实通过项与验证证据见计划同节。

> **【2027-01-02 第十四批注记 · 解绑标记管理手柄】**新增管理详情只读 `unbindMarker`（旧设备+剩余 TTL）与 `DELETE /api/admin/risk/users/:userId/device-unbind-marker`（policy P-r6 严格单段 super_admin|operator；只 DEL `risk:unbind:{userId}`、不删绑行/不动 `risk:binding`/不动令牌/不 revokeAll；无标记幂等 200 no-op 不审计，有标记先写 `risk_actions(unbind_clear,{previousDeviceId,readFailed})` 审计后 DEL，DEL 失败 warn 仍 200；审计动作全集/下拉/文档同步）；原「无 admin 清除手柄」残余关闭，滚动升级旧网关/旧 user-service 窗口与审计/DEL 非原子残余登记；详见 `2027-01-02-batch14-refund-reconcile-unbind-marker-orphan-pending-design.md`。

**【2027-01-03 第十五批注记 · 设备解绑标记读取与清除审计】**`risk:unbind:{userId}` 读取改单段 Lua（`READ_UNBIND_MARKER_LUA`：get+pcall pttl；空串按旧语义、get/wrongtype/非串/畸形 ⇒ readFailed、pttl 失败 ⇒ deviceId+remainingTtlMs null+warn 含原因；无新键）；`unbind_clear` 审计 detail 增 `outcome`（INSERT attempted → DEL → 按 insertId UPDATE cleared/del_failed；UPDATE 失败/0 行/缺 insertId 只 warn 保留 attempted；INSERT 失败 500 不 DEL；服务端同请求回填 audit detail 为受控例外）；响应仍 200 `{ok:true}`、无标记 no-op/缺标记不 404/不删绑行/不改令牌/不 revokeAll 不变；滚动旧 pod 两跳/新 pod Lua 兼容。详见 `2027-01-03-batch15-refund-unknown-reconcile-unbind-audit-orphan-pending-design.md`。
