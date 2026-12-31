# 第九批（非增长）：多页签会话一致性 + 机器人低档房资金水位 + 维护闸 break-glass 设计（2027-01-01）

> 批次：第九批（非增长），三片独立收口：S1 客户端多页签会话一致性（apps/client）；S2 机器人低档房资金水位（room-service）；S3 紧急维护闸 break-glass（api-gateway + docs/ops）。
> 基线 `dev` = `182e1c3`（第八批「玩家会话族 sid 收口」已完成；工作区干净；领先 `origin/dev`，未推送/未部署）。
> 流程：`docs/dev-process.md`（需求 → spec → 设计对抗审查 → 修订 → plan → 计划对抗审查 → TDD → 代码审查 → 全量验证 → 交付报告）。
> 本批**不做**：增长类功能、新配置键、新协议字段/错误码、DB 迁移、新 Redis 键/pub-sub 频道、admin 改动、conformance 源码改动、`logout` 帧/服务端登出与踢线改动、机器人池/货币服务改动；不改 `mcp`/设备绑定/refresh 重放防重/`revokeAll` 版本语义、改密/重置/封禁踢线与管理端 logout；不改成长类行为。

## 0. 背景与现状核对（以仓库实际代码为准）

### S1 客户端多页签残余（第八批 spec §5/D10⑥、`deviation-ledger.md` R28 第八批注记、`design.md` §5.1/§11）

1. `apps/client/src/net/storage.ts`：会话落 `uni` 三端存储（`ftl.accessToken` / `ftl.refreshToken` / `ftl.userId` / `ftl.phone` / `ftl.nickname` / `ftl.mustChangePassword`；`clearSession` 递增模块级 `sessionGeneration()` 并移除会话键，保留 `ftl.deviceId`）。`loadSession()` 空值判定只看 accessToken 与 userId；损坏/半截会话返回 `null`。
2. `net/token-refresh.ts#doRefresh`：`loadSession()` 取 refresh → `refreshTokens()` → `code 0` 且代数未变 → 写 `clientConfig.token` + `saveSession` 返回 `rotated`；`code ∈ {10002,10004,10005}` 直接返回 `invalid`；其余 `unavailable`；单飞 `refreshInFlight`；`ensureFreshAccessToken` 预检 `clientConfig.token` 的 JWT exp。
3. `net/rest.ts#logout`（R35）：先 `POST /auth/logout`（带 access）；若 `10004` 且有 refresh ⇒ `refreshTokens(refresh)`（不写 storage/clientConfig）→ 成功再用新对登出一次；否则返回失败。`authedRequest` 收到 `10004` 时 `rotateRefreshToken()`，`rotated` 调 `tokenRotationHook`（auth store 模块加载时绑定 `syncTokensFromStorage`）再重放一次。`rest.bindRestTokenRotationHook` 是既有 net→store 反向钩子先例。
4. `stores/auth.ts`：`hydrate`/`applySession` 写 store + `clientConfig.token` + `saveSession`；`signOut` 读 store 字段（`this.accessToken/refreshToken`）调 `rest.logout` 后 `clearLocalSession()`；`clearLocalSession` 调 `stopSessionHook?.()` + `clearSession()` + 清 store/`clientConfig.token` + `navigate('login')`（`message` 仅在显式传入时覆盖 `error`）；`renewHydratedSession` 对 `invalid`/`no_session` 调 `sessionEnded('登录状态已失效，请重新登录')`。
5. `composables/useGameSession.ts#onSessionKicked`：`logout` → `if (auth.loggedIn) auth.sessionEnded('')`（静默）；`revoked`/`banned` 走 `playerMessage`。`net/session.ts` 对 `system.error.reason ∈ {revoked,banned,logout}` 调 `onSessionKicked` 并 return。`net/socket.ts#attemptSilentRenewal` 等 `rotateRefreshToken()` 后在 `switch` 分派（`rotated` 调 `onTokensRenewed` + `socket.connect()`）。
6. 现存问题：
   - **(a)** 页签 A access 已过期，本地 refresh 已被页签 B 轮换消耗 ⇒ `signOut` 用 store 旧令牌 ⇒ `rest.logout` 首次 10004 → `refreshTokens(旧 refresh)` 失败 ⇒ 不发服务端登出、不发布会话族撤销事件，同 sid 其他页签会话继续有效。
   - **(b)** 多页签内存中的 `(accessToken, refreshToken)` 不自动同步：页签 B 轮换写 storage 后，页签 A 的 store/`clientConfig` 仍旧；A 用旧 refresh 刷新得到确定性拒绝会误判 `invalid`（清本地 + 「登录状态已失效」），有效会话被误杀。
   - **(c)** 登出只在当前页签 `clearLocalSession()`，其他页签仍保持 store 登录态/WS，直到各自下次请求失败或被服务端踢线（无 WS 的页签不会清）。
7. 平台约束：H5 有 `window`/`localStorage`（uni H5 后端）；App/小程序无多页签语义（uni 存储无跨标签事件；App service 侧无浏览器全局，不可假定 `window`/`BroadcastChannel` 存在），必须降级为现行为且不抛错。测试环境 jsdom：`globalThis.BroadcastChannel` 存在（Node 泄漏）但 `window.BroadcastChannel` 不存在；应以 `window` 上的能力为准并允许注入假环境。

### S2 机器人低档房资金水位（`deviation-ledger.md` §6、`2026-10-04-gold-room-design.md` D6/§5.2、`gold-room-spec.md` §6/§7、`2026-10-26-pdk-risk-b-handoff.md` 已知限制）

1. `packages/room-service/src/currency/robot-funding.ts`：
   - `robotWaterLevels(botId, top)` 纯函数确定（sha256 前 16B 四段 + 非整百修正），`ROBOT_WATER_MIN_TOP = 15`。
   - `computeTop(gameType, variant)` = `max(configCache.baseScoreLevels(gameType, variant)) × configCache.entryMultiplier(gameType, variant)`（全局最高档 × 玩法/变体倍率；默认 1200×10=12000）。
   - `ensureBots(botIds, gameType?, variant?, playerCount?)`：批量 `currency.get` → 缺失或 `balance < refillLine` ⇒ `rr:<botId>:<target>:<observed>` 补到 `target`；`≥ refillLine` 直接跳过（**不回收超额**）；失败抛（补位失败路径）。金币场 `fillBots` 在 `game.start` 前调用（`rooms.start.ts` 约 726，入参有 `room.baseScore`、`room.maxPlayers`）。
   - `afterSettle(balances, gameType?, variant?, playerCount?)`：以 `balanceAfter` 为准 `< refillLine` 补、`> recallLine` `rc:<botId>:<target>:<observed>` 回收至 `target`、带内不动；fail-open。由 `settle.service.ts#finalize` 第 ③ 步调用（约 1221）；`finalize` 在 in-process 3 处与 outbox 重放 1 处调用（重放无房间可读，字段来自 `SettleOutboxEntry`）。
   - `SettleOutboxEntry` 已携带 `gameType`/`playerCount`/`variant`（旧条目缺失兼容）；`SettleRobotHook.afterSettle(balances, gameType, variant?, playerCount?)`。
2. 已知经济残余：低档房人类可从持有「全局最高档水位」的机器人提取其全部余额（ddz/pdk/mahjong 各金币场同构）；且 `ensureBots` 对 `≥ refillLine` 的机器人不回收，机器人可把高档余额带入低档房。`deviation-ledger.md` §6 标「仍开放」。
3. 相关测试：`packages/room-service/test/currency/robot-funding.test.ts`（含 T19 变体倍率、B4 变体档位×倍率）、`test/currency/helpers.ts`（`goldRoom` baseScore 15、`validInput`）、`settle-failure.test.ts` / `settle-outbox.test.ts` / `settle-pdk.test.ts` 的 `afterSettle` 参数断言、`rooms.start.test.ts` 的 `ensureBots` 调用断言。conformance 无机器人水位/资金动作直接断言（仅 `tsc`/单测回归）。

### S3 维护闸 break-glass（`2026-12-26-emergency-kill-switch-design.md` §8 H2、`docs/ops/emergency-playbook.md`、`docs/design.md` §7.1/§11）

1. `packages/api-gateway/src/auth/site-gate.service.ts`：`maintenanceEnabled()` 仅读 `ConfigCacheService.snapshotOrNull()`：`snap === null` ⇒ `false`（冷启动 fail-open）；否则仅 `snap['site.maintenanceEnabled']?.value === true` ⇒ `true`。`ConfigCacheService` 拉过快照后刷新失败保留 last-good。
2. 共用方：`MaintenanceMiddleware`（HTTP 链上最先；豁免 `/api/admin/*`、`/api/health`、`/api/health/live`、`/api/config`、`/api/config/boot` 经 `public-paths.ts`；503 + `{code:10009,message:'系统维护中，请稍后再试',data:null}`；`maintenance_blocked_total{transport:'http'}` + 5s 限频 warn）；`ProxyGateway`（WS 握手拒绝 + 既有连接四类入局消息 `room.match`/`room.match.extend`/`room.unmatch`/`room.join` 拦截，ack 回 10009 / 无 ack 尽力 `system.error{10009}`；`transport:'ws'` 计数 + 5s 限频 warn）。
3. 现象：维护开启且 config-service 不可达时，新 Pod 冷启拉不到快照 ⇒ 新 Pod 对普通 HTTP/WS 全放行（fail-open）；当前仅靠 playbook「维护期间避免滚动发布/扩缩容」。break-glass 环境变量原登记为后续可选项（H2）。
4. 测试：`test/maintenance.middleware.test.ts`（直驱 + 真 Nest 链；`new SiteGateService(makeCache(snapshot))`）、`test/proxy.gateway.maintenance.test.ts`（`{ maintenanceEnabled: () => maintenance }` 替身）。

---

## 1. 目标与范围

### 1.1 做

| 片 | 内容 |
|---|---|
| S1 跨页签通道与会话同步 | 新增 `apps/client/src/net/tab-sync.ts`（H5 `window.BroadcastChannel` 优先；无 BC 时 `window` storage 事件回退；App/mp 平台 `none` 降级）；登录/刷新/WS 静默续期经 `saveSession` 成功后广播 `tokens`；接收端更新 auth store/`clientConfig.token`（仅同 `userId` 且本地已登录）；storage 回退模式监听会话存储键（同源页签写入 ⇒ 采纳令牌；会话被清 ⇒ 静默清场；损坏/旧格式安全处理）。 |
| S1 刷新一致性 | `doRefresh` 确定拒绝（10002/10004/10005）时，若 `sessionGeneration` 未变且 storage 已被同源页签写入**不同 refresh**（同 userId）⇒ 采纳 storage 最新 access（更新 `clientConfig.token`）返回 `rotated`（不重复刷新、不写 storage、不误判 `invalid`）；若多页签通道可用且首次检查未变，短等（≤150ms，单次重查）以覆盖并发轮换落地窗口；保留单飞、代数保护（代数变/会话被清 ⇒ 不采纳）；`authedRequest`/`ensureFreshAccessToken`/`socket.attemptSilentRenewal`/`renewHydratedSession` 复用五态语义；`socket.ts#attemptSilentRenewal` 在 await 后加 `destroyed` 守卫（远端登出销毁后不再 connect/改态）；`renewHydratedSession` 加代数守卫（清场竞态不写「登录状态已失效」）。 |
| S1 登出闭环 | `signOut` 先读 storage 最新（同 userId）access/refresh 并同步 store/`clientConfig`（优先于 store 旧值）；首次登出返回非 0 且 storage 已出现**同 userId 的不同令牌**时用最新令牌**再登出一次**（至多一次，不循环，仍用 `rest.logout` 的 R35 闭环；不读别账号令牌）；`clearLocalSession` 在「清场前存在活动会话」且非远端消息触发时广播 logout/会话结束，远端页签收到后静默清本地会话（`error=''`）、销毁 WS、回登录页、**不发任何服务端请求、不自动重连/静默续期、不回播广播**；清场幂等；`system.error{reason:'logout'}` 既有静默清场行为不变（`onSessionKicked`/`session.ts` 不改）；`logout` 帧/服务端零改动。 |
| S2 水位派生口径 | `top = 本房 baseScore × entryMultiplier(gameType, variant)`（原 `max(baseScoreLevels)` 仅保留为**旧 outbox 条目缺 `baseScore` 的兼容回退**，TTL 1h 内自然消失）；`ensureBots` 与 `afterSettle` 共用 `computeTop(gameType, variant, baseScore?)`；`rooms.start.fillBots` 传 `room.baseScore`；`settle.service` 在 `finalize` 传 `baseScore`（in-process 取 `room.baseScore`；outbox 新条目写 `baseScore`，旧条目缺失 → `undefined` 触发 legacy 回退）并写入 `SettleOutboxEntry.baseScore?`；`SettleRobotHook.afterSettle` 增加第 5 参 `baseScore?`。 |
| S2 开局前回收 | `ensureBots` 对 `exists && balance > recallLine` 先 `rc:<botId>:<target>:<observed>` 回收至 `target`（`topup{action:'recall'}` 指标、replayed 不重复计），随后该座不再补给（`target > refillLine`）；其余按既有 `≥ refillLine` 跳过 / `< refillLine` 补给。`afterSettle` 行为不变（已含越线回收）。 |
| S2 不变量保持 | `robotWaterLevels(botId, top)` 公式与确定性不变；actionId 锚 `rr/rc:<botId>:<target>:<observed>` 不变；`robot-pool` 池会计、`currency_robot_topup_total`/`currency_robot_ensure_failed_total`、ensure 抛错、afterSettle fail-open、`ROBOT_WATER_MIN_TOP=15`、免费房零资金调用、`mcp`/设备绑定/结算其他步骤不变；无新配置键/DB 迁移/新协议字段；`baseScore` 非法（非正整数）或 `top` 非整数/`<15` ⇒ 响亮失败（ensure 抛 / afterSettle fail-open + 指标），绝不带着破掉的不变量动钱。 |
| S3 break-glass | `SiteGateService` 读取严格解析的环境变量 `SITE_MAINTENANCE_FAIL_CLOSED`（见 D16）：**仅当快照为 `null`** 且真值时按维护开拦截；拿到快照后**以快照为准**（`true` 继续拦 / `false` 或键缺或坏值自动放行）；有 last-good 快照时语义完全不变（不看 env）。启动时对已设但非法值记一次 warn（不回显值）；break-glass 生效（快照 null 且 env 真值）时记限频（5s）warn；HTTP 中间件、WS 握手、既有 WS 入局拦截统一经 `maintenanceEnabled()` 生效，豁免/指标/探针/告警不变；不新增指标/配置键/错误码/协议字段。 |
| 文档 | S1：`docs/design.md` §5.1/§11 客户端多页签与 R35 残余收窄、`deviation-ledger.md` R28 第九批注记（保留历史）。S2：`docs/ops/first-deploy.md` 机器人水位要求同步、`2026-10-04-gold-room-design.md` D6/§5.2、`2026-10-04-gold-room-spec.md` §6/§7、`deviation-ledger.md` §6、`2026-10-26-pdk-risk-b-handoff.md` 已知限制（保留历史并收窄）。S3：`docs/ops/emergency-playbook.md`（设置/摘除/验证/风险）、`docs/design.md` §2.3 环境变量表 + §7.1/§11、`2026-12-26-emergency-kill-switch-design.md` §7/§8 H2、`deviation-ledger.md` 紧急止血片注记。本 spec 与实现计划入库。 |

### 1.2 不做（并登记）

- 不新增配置键、协议字段/错误码、DB 迁移、新 Redis 键、新 pub/sub 频道、admin 改动、conformance 源码/slice/种子、机器人池/货币服务/业务服务改动。
- 不改服务端登出/会话族撤销/踢线/`session:revoked` 载荷/网关匹配（第八批行为逐字保留）；不改 `system.error{reason:'logout'}` 客户端静默清场分支与协议枚举；不改 `docs/client-protocol.md`。
- 不引入「多页签共享单条 WS / 跨页签 single-flight 服务」；不跨页签同步 `phone`/`nickname`/`mustChangePassword` 或「其他页签登录后本页自动登录」；不处理同源不同账号并发登录的完整多账号会话隔离（storage 本身是共享单槽；登记边界）。
- 不把维护闸/break-glass 当安全边界；不覆盖 Caddy 直连/直出面；不改既有边缘/健康/管理豁免判定规则；不改变有快照时的 last-good 语义。
- S2 不改 `robotWaterLevels` 公式/水位比例、不清算僵尸账户余额、不做定时回收 job、不改货币服务 `robot-pool` 种子/账务、不改结算截断/抽水/零头算法。
- 不推送、不部署、不打 tag、不合并 `master`。

---

## 2. 方案对比与决策

### 2.1 S1 跨页签通道选择

| 方案 | 内容 | 代价/风险 | 结论 |
|---|---|---|---|
| **①（采用）：H5 `BroadcastChannel` 优先 + `window` `storage` 事件回退；App/mp `none`** | 能力判定在调用时：`detectPlatform() === 'browser'` 且 `window` 可用；`window.BroadcastChannel` 为函数 ⇒ `broadcast` 模式；否则 `window.addEventListener('storage')` 可用 ⇒ `storage` 模式；App/mp-weixin/无 window ⇒ `none`（广播/监听全 no-op）。消息仅客户端内部（`{channel:'ftl.session.sync', v:1, type:'tokens'|'logout', ...}`），严格校验未知字段/缺字段/类型错误即忽略；写 storage 后 `notifySessionTokens` 广播；storage 回退由 uni H5 落 localStorage 触发的 `storage` 事件驱动（重读 `loadSession()`，null ⇒ 视为会话结束）。 | BC 在旧 H5 浏览器/部分 webview 不可用 ⇒ 有 storage 回退；App/mp 无多页签 ⇒ 现行为不变；`storage` 事件不区分「登出」与「本地清场」，统一按会话结束静默清场（与共享令牌事实一致）。需要测试替身（jsdom 无 `window.BroadcastChannel`）。 | **采用**：零新依赖/零新存储键/零协议；覆盖 H5 主流与降级。 |
| ② 仅 storage 事件 | 只监听 localStorage 变化。 | 保存一次会话写 5–6 个键 ⇒ 多次事件 + 重读；跨页签登出仅在 `clearSession` 后生效（不能在 signOut 开始即通知）；BC 可传结构化快照与即时通知。 | 不采用（作为回退保留）。 |
| ③ 仅 BroadcastChannel | 不回退。 | 旧 H5 / 部分 webview 无 BC ⇒ 多页签问题仍存在；App 平台误判风险。 | 不采用。 |
| ④ 服务端推送/新频道 | 网关广播会话事件给同用户所有连接。 | 违背「无协议/服务端改动」；仍需处理无 WS 页签与 storage 一致性。 | 不采用。 |

### 2.2 S1 刷新一致性策略

| 方案 | 内容 | 代价/风险 | 结论 |
|---|---|---|---|
| **①（采用）：确定拒绝时采纳 storage 最新 + 并发落地短等一次 + 代数守卫** | `doRefresh` 记录开始时的 `stored`/`refreshToken`/`generation`；收到确定拒绝后，若代数未变且 `loadSession()` 给出同 `userId`、不同 refresh、非空 access ⇒ 更新 `clientConfig.token` 返回 `rotated`（不刷新网络、不重写 storage）；若首查未变且多页签通道可用 ⇒ 等 150ms 再查一次；代数变/会话清空/异账号 ⇒ 不采纳返回 `invalid`；单飞保持不变。 | 真失效在 H5 多页签可用时延迟 150ms 才判 `invalid`（可接受）；同时轮换且对方成功响应晚于 150ms 的极端竞态仍可能误判（登记残余）；不新增错误态（保持五态）。 | **采用**：直接关闭「B 已轮换保存 ⇒ A 误判 invalid」。 |
| ② 提前读取 storage 做「复用最新 access 免刷新」 | `authedRequest` 10004 后先看 storage access 是否比 `clientConfig.token` 新且新鲜，是则不 refresh 直接重放。 | 非 JWT/dev 令牌 `isAccessTokenFresh` 视为新鲜 ⇒ 会改变既有测试/开发路径语义；与「所有令牌路径均走五态单飞」纪律冲突；收益与 ① 重叠。 | 不采用（登记：额外轮换一次可控且随后广播收敛）。 |
| ③ 失败后重试 refresh 一次 | 确定拒绝也用 storage 最新 refresh 再刷一次。 | 服务端对旧 refresh 的确定拒绝不应触发第二次轮换；可能造成循环刷新；违背「不误判」方向（应采纳已有结果而非再消费一次）。 | 不采用。 |

### 2.3 S2 水位派生口径

| 方案 | 内容 | 代价/风险 | 结论 |
|---|---|---|---|
| **①（采用）：`top = 本房 baseScore × entryMultiplier(gameType, variant)`** | `ensureBots`/`afterSettle` 接收本房 `baseScore`；`computeTop(gameType, variant, baseScore?)` 用该乘积；`rooms.start` 传 `room.baseScore`（开局前）；`settle.service` 传 `room.baseScore`（结算后）并在新 outbox 条目持久化 `baseScore`（ttl 1h）；旧条目缺 `baseScore` 回退旧 `max(baseScoreLevels)` 口径（仅重放旧条目）。`ensureBots` 对 `> recallLine` 先回收至 `target` 再判断补给。 | 低档房机器人水位随之降低（补给从池拨出更少、人类可提取上限降低）；高档房维持高档水位；同一 bot 换房（尤其高档→低档）开局前回收超额；需要更新现有 `afterSettle`/`ensureBots` 参数断言的测试与文档。 | **采用**：直接消除「低档房按最高档充值」，沿用现有玩法/变体倍率（含 xlch 倍率）与所有不变量/幂等锚/指标。 |
| ② `top = 本房 baseScore × 全局倍率`（不按变体） | 只改档位来源，倍率仍全局。 | 破坏已落地的血流 T19 变体倍率与两变体档位平行配置（xlch 与 xzdd 倍率不同）。 | 不采用。 |
| ③ 低档房只补给差额/封顶余额 | 不回收、仅限制单次补额。 | 不解决「机器人带高档余额进入低档房」；规则更复杂且无明确经济依据。 | 不采用。 |
| ④ 新增配置键按档位倍率 | 每档独立水位倍率。 | 违背「不新增配置键」；需产品/经济裁决。 | 不采用。 |

### 2.4 S3 break-glass 语义

| 方案 | 内容 | 代价/风险 | 结论 |
|---|---|---|---|
| **①（采用）：`SITE_MAINTENANCE_FAIL_CLOSED`（仅快照 `null` 时按维护开）** | 严格解析：未设/空串 = 关；trim + lowercase 后仅 `'1'`/`'true'` = 开；其它非空值 = 关并启动 warn（不回显值）。快照 `null` 且开 ⇒ `maintenanceEnabled()` 为 `true`（限频 warn）；一旦拿到快照（哪怕 `false`/键缺/坏值）⇒ **快照优先**，恢复自动解除。有 last-good 快照时完全不受 env 影响。 | 运维必须在维护且 config-service 可能不可达时设置；若误在非维护期设置且发生冷启不可达 ⇒ 新 Pod 会拦普通流量直到快照到达（文档写明风险与摘除步骤）。 | **采用**：精确关闭 H2（维护开 × 冷启不可达），恢复自动、不留永久强制开关；与「配置为权威、env 仅为冷启兜底」一致。 |
| ② force-on（无条件强制维护） | env 存在即维护开，直到摘除 env/重启。 | 忘摘除会让服务永久维护（且快照恢复也不能自动解除）；需重启摘 env；与配置中心主权冲突；对既有 last-good「关」语义破坏更大。 | 不采用。 |
| ③ 新增配置键/探针 | 配置驱动。 | 配置中心不可达时依旧拉不到，不能解决问题；违背约束。 | 不采用。 |

### 2.5 决策表

| # | 片 | 决策 | 理由/边界 |
|---|---|---|---|
| **D1** | S1 | **`tab-sync.ts` 能力判定与降级**：`detectPlatform()` 抛错/非 `'browser'` ⇒ `none`；`window` 缺失 ⇒ `none`；`typeof window.BroadcastChannel === 'function'` ⇒ `broadcast`（构造失败回落 `storage`）；否则 `window.addEventListener` 可用 ⇒ `storage`；否则 `none`。`none` 时不创建通道/不挂监听，所有 notify/broadcast no-op。 | 以 `window` 而非 `globalThis` 判定（jsdom 泄漏 Node BC，真实 App service 侧无浏览器全局）；平台判定在调用时执行（与 `net/mp-transport` 纪律一致）；`detectPlatform` 异常安全降级不阻断登录。 |
| **D2** | S1 | **内部消息格式与严格校验**：`{channel:'ftl.session.sync', v:1, type:'tokens', userId, accessToken, refreshToken}` / `{channel:'ftl.session.sync', v:1, type:'logout'}`；`tokens` 要求 userId/accessToken 非空 string、refreshToken string；`logout` 无必填字段；其余（非对象/数组/错 channel/v/type/缺字段/类型错）一律忽略；`postMessage`/监听回调异常吞掉（不影响登录/登出）。 | 不与服务端协议共用命名空间；防其他同源应用/未来版本误触发；`refreshToken` 允许空串（无 refresh 会话形态）。 |
| **D3** | S1 | **令牌同步写出点**：`storage.saveSession` 成功写入后调用 `notifySessionTokens({userId, accessToken, refreshToken})`（经 `tab-sync` 模块级活动控制器）；`broadcast` 模式 `postMessage`，`storage` 模式 no-op（写 localStorage 自身触发其他页签 `storage` 事件），`none` no-op。`startTabSync` 由 `stores/auth.ts` 模块加载时调用（绑定 `readSession`（经 `loadSession` 读 `{userId,accessToken,refreshToken}`）、`onTokens`、`onLogout`、`watchedKeys=[access,refresh,userId]`）；模块级 `activeController` 先 `close()` 旧的再建；`stopTabSync()` 关闭/解绑（测试/卸载用）。 | 单点覆盖登录（`applySession`）、REST/WS 刷新（`token-refresh.doRefresh`）、`saveSession` 直写；不新增 storage 键；auth 模块未加载（纯 storage 测试）时 no-op。 |
| **D4** | S1 | **接收端令牌采纳**：`auth.applyRemoteTokens({userId,accessToken,refreshToken})`：仅 `loggedIn === true` 且本地 `userId === msg.userId` 时更新 `accessToken`/`refreshToken`/`clientConfig.token`（值相同 no-op）；未登录/异账号/已清场忽略（防幽灵会话/跨账号污染）；不 bump `sessionGeneration`、不改 `phone/nickname/mustChangePassword/page`、不写 storage。`storage` 模式读取 `loadSession()`：有效快照 ⇒ `applyRemoteTokens`；`null`（缺键/半截/解析失败/被清）⇒ 视为会话结束走 `onLogout`；只处理 `watchedKeys` 与 `key === null`（清空）。 | 只同步令牌（需求最小面）；不同账号多页签隔离不做（storage 单槽，登记残余）；不写 storage 避免回环/覆盖并发写。 |
| **D5** | S1 | **刷新采纳算法**：`doRefresh` 发起前记 `stored = loadSession()`、`submittedRefresh = stored.refreshToken`、`generation = sessionGeneration()`；`code 0` 成功路径保持（代数变 ⇒ `invalid`，否则写 `clientConfig.token` + `saveSession` ⇒ `rotated`）；确定拒绝（10002/10004/10005）路径：`checkAdopt()`：代数变 ⇒ 中止（`invalid`）；`latest = loadSession()` 为 null 或 `latest.userId !== stored.userId` ⇒ 不采纳；`latest.refreshToken` 非空且 `!== submittedRefresh` 且 `latest.accessToken` 非空 ⇒ `clientConfig.token = latest.accessToken` 并返回 `rotated`；首查未变且 `activeTabSyncMode() !== 'none'` ⇒ `await delay(150)` 后再查一次（代数为准）；均不满足 ⇒ `invalid`。不调用 `refreshTokens` 第二次、不写 storage、不更新 `refreshInFlight` 以外状态。 | 采纳 storage 现有结果而非再消费；150ms 覆盖并发轮换落地窗口（真失效多等 150ms）；异账号/代数变/会话清空不采纳（幽灵会话保护）；`delay` 用 `setTimeout`；无 tab-sync（App/mp、auth 未加载）时零延迟保持原语义。 |
| **D6** | S1 | **登出优先 storage 最新 tokens**：`signOut` 先 `const stored = loadSession()`；当 `stored && (this.userId === '' || stored.userId === this.userId)`：同步 `this.accessToken/refreshToken/clientConfig.token` 并以其作为 `rest.logout` 参数；否则用 store 字段。首次 `rest.logout` 返回非 0 且（`stored/userId` 同账号）storage 已出现与首次参数不同的 `accessToken`（非空）⇒ 用最新令牌再调 `rest.logout` **一次**（不循环、不再判同）；仍失败照旧设中性文案。`error` 赋值在服务端请求结果确定后、仅在 `this.loggedIn` 仍为真时写入（并发被踢/远端登出已清场则不覆盖 `''`）；最后 `clearLocalSession()`（幂等）。 | 关闭残余 (a)：B 已轮换并写 storage ⇒ A 登出直接用新 access（或失败后一次重登出）；不读异账号令牌；保持 `rest.logout` R35 流程与单次 refresh 语义；网络异常/失败仍本地清干净。 |
| **D7** | S1 | **会话结束广播与静默远端清场**：`clearLocalSession(message?, options?: { skipBroadcast?: boolean })` 先算 `hadSession = this.loggedIn || loadSession() !== null`（清场前）；执行既有清理（`stopSessionHook?.()` → `clearSession()` → 清 store/`clientConfig` → `navigate('login')`）；若 `hadSession && options?.skipBroadcast !== true` ⇒ `notifySessionLogout()`（`broadcast` 模式发 `logout` 消息；`storage` 模式 no-op 由存储删除事件驱动；`none` no-op）。`auth.handleRemoteLogout()`：若 `!this.loggedIn && loadSession() === null` 直接返回（幂等）；否则 `clearLocalSession('', { skipBroadcast: true })`（静默 `error=''`、销毁 WS、回登录页、不广播、不发请求）。远端消息触发的清场不广播（防回环）。`system.error{reason:'logout'}` 仍走 `onSessionKicked` → `auth.sessionEnded('')`（行为不变；其清场会广播一次以同步无 WS 页签）。 | 覆盖 signOut、10002/10005 本地清、被踢（revoked/banned/logout）、改密成功、远端消息各路径；`storage` 模式 `clearSession` 移除键触发他页签 `storage` 事件 ⇒ 同样清场；幂等（重复消息/已登出 no-op）；不重复服务端请求。 |
| **D8** | S1 | **并发/竞态守卫**：`net/socket.ts#attemptSilentRenewal` 在 `await rotateRefreshToken()` 后立即 `if (this.destroyed) return;`（远端登出/本地清场销毁后不再 `socket.connect()`/改连接态/调 `onTokensRenewed`）；`stores/auth.ts#renewHydratedSession` 在 await 前记 `sessionGeneration()`，await 后若代数变直接 `return false`（不写「登录状态已失效」文案、不改已清 store）；`doRefresh` 成功后代数变仍返回 `invalid`（既有幽灵保护）；远端登出不 bump 接收端代数（仅清场统一 bump 一次）。 | 关闭「广播与本地 signOut 竞态出现误导文案/重复 connect」；保留既有 `rest-auth` 幽灵会话用例与 `session-revocation` 既有行为。 |
| **D9** | S1 | **不改协议/服务端/错误码/配置键**：`logout` 帧、`/api/auth/logout`、`session:revoked`、`CLIENT_ACTION`、`system.error` 枚举与文案零改动；`docs/client-protocol.md` 不改；`useGameSession.ts`/`net/session.ts` 的 `onSessionKicked` 分支不改。 | S1 纯客户端本地多页签一致性。 |
| **D10** | S2 | **水位派生与兼容**：`computeTop(gameType, variant, baseScore?)`：`baseScore !== undefined` 时校验 `Number.isInteger(baseScore) && baseScore > 0`（否则抛 `robot water top underivable (...)`），`top = baseScore × configCache.entryMultiplier(gameType, variant)`（不调用 `baseScoreLevels`）；`baseScore === undefined`（仅旧 outbox 条目重放）沿用 `max(await configCache.baseScoreLevels(gameType, variant)) × entryMultiplier`；两条路径统一校验 `Number.isInteger(top) && top >= ROBOT_WATER_MIN_TOP(15)`，否则抛。`robotWaterLevels` 公式、`ROBOT_WATER_MIN_TOP`、`rr/rc:<botId>:<target>:<observed>`、池会计、指标、fail-open/抛错语义不变。 | 低档房按本房水位；去掉新路径对 `baseScoreLevels` 的同步依赖（配置快照缺档位表不再阻断（若倍率有默认）——实际上仍受 `entryMultiplier` 快照，但 `entryMultiplier` 永远有默认）；旧 outbox TTL ≤1h 回退；校验失败响亮。 |
| **D11** | S2 | **调用点透传**：`rooms.start.fillBots` 金币场 `ensureBots(botIds, gameType, variant, room.maxPlayers, room.baseScore)`；`settle.service.settleInner` 取 `room.baseScore` 传入所有 `finalize(...)` 调用，并把 `baseScore` 写入新 `SettleOutboxEntry`（字段 `baseScore?: number`，旧条目缺失可读）；`finalize` 把 `baseScore` 作为第 5 参传给 `robotHook.afterSettle(robotBalances, gameType, variant, playerCount, baseScore)`；outbox 重放取 `entry.baseScore`（缺失 ⇒ `undefined`）。`SettleRobotHook.afterSettle` 签名追加 `baseScore?: number`；`RobotFunding.ensureBots/afterSettle` 签名第 5 参追加 `baseScore?: number`（追加在 `playerCount` 后，保持既有调用形状前缀不变）。 | 不改 `robot.*`/货币 RPC；旧条目 JSON 解码容忍缺字段；新条目记录本房底分（TTL 1h 内重放同水位）；调用点断言同步更新不弱化。 |
| **D12** | S2 | **ensure 开局前回收**：`ensureBots` 每座 `exists && balance > recallLine` ⇒ `applyFunding('recall', botId, target, balance, ...)`（actionId `rc:...`，池→机器人反向；`replayed` 不重复计）；否则 `balance >= refillLine` 跳过；否则 `refill`。回收失败按既有「apply 失败 ⇒ ensure 抛」；回收后不再补给（`target > refillLine`）。`afterSettle` 保持 `< refillLine` 补 / `> recallLine` 回收 / 带内不动。 | 避免机器人带高档余额进低档房；与 `afterSettle` 同锚/同方向/同指标；不新增配置或定时任务。 |
| **D13** | S3 | **break-glass 语义与变量名**：环境变量名 `SITE_MAINTENANCE_FAIL_CLOSED`；严格解析 `parseBreakGlassEnv(raw)`：`raw == null || raw === ''` ⇒ `{enabled:false, invalid:false}`；`raw.trim().toLowerCase() ∈ {'1','true'}` ⇒ `{enabled:true, invalid:false}`；其余 ⇒ `{enabled:false, invalid:true}`（含纯空白/`'0'`/`'false'`/`'on'`/`'yes'`/`'2'`）。`maintenanceEnabled()`：`snap = cache.snapshotOrNull()`；`snap !== null` ⇒ `snap['site.maintenanceEnabled']?.value === true`（快照优先，完全忽略 env）；`snap === null` ⇒ `enabled ? true : false`。 | 关闭 H2（维护开 × 冷启快照 null）；恢复自动；不引入 force-on 永久锁死；不改 last-good 语义；严格白名单避免拼写误触。 |
| **D14** | S3 | **日志与可观测**：`SiteGateService` 构造时读一次 `process.env.SITE_MAINTENANCE_FAIL_CLOSED`：`invalid` ⇒ `logger.warn('SITE_MAINTENANCE_FAIL_CLOSED ignored: value is not one of 1|true')`（不回显原始值）；`enabled` ⇒ `logger.warn('site maintenance break-glass enabled: SITE_MAINTENANCE_FAIL_CLOSED=on (blocks only while config snapshot is unavailable)')`；未设/`''` 不记。`maintenanceEnabled()` 在「快照 null 且 enabled」时记状态 warn `site maintenance break-glass active: config snapshot unavailable`，限频 5s（实例字段 `lastBreakGlassWarnAt`，用 `Date.now()`；首次必打）；有快照时不打该 warn。既有中间件/网关的 `maintenance_blocked_total{transport}` 计数、5s 限频 blocked warn、健康/告警不变。 | 日志不含密钥/原始 env 值；限频防洪水；启动/状态可辨识 break-glass 生效；不新增指标满足「指标/探针不回归」。 |
| **D15** | S3 | **统一入口与豁免不变**：HTTP `MaintenanceMiddleware`、WS 握手 `ProxyGateway.handleConnectionInner`、既有连接入局消息拦截均只调 `siteGate.maintenanceEnabled()`（不改调用点/顺序/豁免/帧/错误码/计数）；`public-paths.ts` 豁免（admin/health/health live/config/config boot）不变；`/api/health/live` 探针不受影响；Redis/配置拉取失败保留 last-good 快照语义不变（`ConfigCacheService` 不改）。 | 一处判定，三处执法统一；避免分叉。 |
| **D16** | S3 | **文档与运维**：`docs/ops/emergency-playbook.md` 维护 SOP 增 break-glass 小节（何时设/怎么设/怎么验证/何时摘除/风险：非维护期误设 + 冷启不可达会拦流量；只作用于 api-gateway；仍非安全边界；边缘直出面不覆盖）；`docs/design.md` §2.3 环境变量表补 `SITE_MAINTENANCE_FAIL_CLOSED` 行、§7.1 维护闸段补语义与残余、§11 残余注记更新；紧急止血 spec §7 边界表与 §8 H2 标为已由第九批关闭（保历史）；台账紧急止血片「后续 2」更新。 | 文档与实现一致；保留历史记录。 |

---

## 3. 实现设计

### 3.1 S1 客户端

#### 3.1.1 新文件 `apps/client/src/net/tab-sync.ts`

```ts
export const TAB_SYNC_CHANNEL = 'ftl.session.sync';
export const TAB_SYNC_VERSION = 1;

export type TabSyncMode = 'broadcast' | 'storage' | 'none';
export interface TabSessionSnapshot {
  userId: string;
  accessToken: string;
  refreshToken: string;
}
export interface TabSyncHandlers {
  readSession: () => TabSessionSnapshot | null;
  onTokens: (session: TabSessionSnapshot) => void;
  onLogout: () => void;
  watchedKeys: readonly string[];
  platform?: () => string; // 缺省 detectPlatform（注入便于测试；抛错 ⇒ none）
  win?: TabSyncWindow | undefined; // 缺省 typeof window !== 'undefined' ? window : undefined
}
export interface TabSyncWindow {
  BroadcastChannel?: typeof BroadcastChannel;
  addEventListener?: Window['addEventListener'];
  removeEventListener?: Window['removeEventListener'];
}
export interface TabSyncController {
  readonly mode: TabSyncMode;
  broadcastTokens(session: TabSessionSnapshot): void;
  broadcastLogout(): void;
  close(): void;
}
export function createTabSync(handlers: TabSyncHandlers): TabSyncController;
export function parseTabSyncMessage(data: unknown): TabSyncMessage | null;
// 模块级活动控制器（auth 模块 start）：
export function startTabSync(handlers: TabSyncHandlers): TabSyncController;
export function stopTabSync(): void;
export function activeTabSyncMode(): TabSyncMode;
export function notifySessionTokens(session: TabSessionSnapshot): void;
export function notifySessionLogout(): void;
```

- 能力判定（`resolveMode`）：
  1. `platform()` 包 try/catch；返回值非 `'browser'` ⇒ `'none'`（`mp-weixin`/`app`）。
  2. `win` 缺省取 `typeof window !== 'undefined' ? (window as unknown as TabSyncWindow) : undefined`；缺失 ⇒ `'none'`。
  3. `typeof win.BroadcastChannel === 'function'` ⇒ 尝试 `new win.BroadcastChannel(TAB_SYNC_CHANNEL)`；成功 ⇒ `'broadcast'`（`onmessage = (ev) => dispatch(ev?.data)`；构造抛错 ⇒ 继续走 storage）。
  4. `typeof win.addEventListener === 'function' && typeof win.removeEventListener === 'function'` ⇒ `'storage'`（监听 `storage`：忽略非 watchedKeys 且非 `null` 的 key；try `handlers.readSession()` 得快照；快照有非空 userId/accessToken ⇒ `onTokens(snapshot)`（refreshToken 归空串）；否则 `onLogout()`）。
  5. 否则 `'none'`。
- `broadcastTokens`：`if closed/mode!=='broadcast' return`; payload `{channel, v, type:'tokens', userId, accessToken, refreshToken}`；要求 userId/accessToken 非空，否则不发；`try { channel.postMessage(payload) } catch {}`。
- `broadcastLogout`：`mode==='broadcast'` 时 `try postMessage({channel,v,type:'logout'}) catch {}`；其余模式 no-op。
- `parseTabSyncMessage` 严格见 D2；接受 `data` 为对象；若 `type:'tokens'` 返回规范化对象；`type:'logout'` 返回 `{type:'logout'}`。
- `close()`：置 closed、`channel.onmessage = null; channel.close()` 或 `win.removeEventListener('storage', listener)`；幂等；关闭后收到消息忽略。
- `startTabSync`: `stopTabSync()`（关闭旧活动控制器），`active = createTabSync(handlers)`，返回；`notifySessionTokens/Logout`: `active?.broadcast...`（try/catch 吞错）。

#### 3.1.2 `net/storage.ts`

- `saveSession`：在 try 内、六个键写完之后调用 `notifySessionTokens({userId, accessToken, refreshToken})`（值先归一为字符串：`session.userId`/`session.accessToken`/`session.refreshToken` 假定 string；`refreshToken` 空串允许；若 `!userId || !accessToken` 由 tab-sync 过滤不发）。不新增键；`clearSession` 不改（广播在 auth store 层，避免 storage 测试/工具调用误发）。
- 注释更新：跨页签同步出口。

#### 3.1.3 `net/token-refresh.ts`

- 新增常量 `export const TAB_SYNC_INVALID_RECHECK_MS = 150;`（测试可断言/等待或使用 fake timers；实现用 `await new Promise((r) => setTimeout(r, TAB_SYNC_INVALID_RECHECK_MS))`）。
- 新增内部 `adoptLatestStoredRotation(stored, submittedRefresh, generation): 'adopted' | 'aborted' | 'unchanged'`：
  - `generation !== sessionGeneration()` ⇒ `'aborted'`；
  - `latest = loadSession()`；`!latest` ⇒ `'aborted'`（会话已清，不采纳）；
  - `latest.userId !== stored.userId` ⇒ `'unchanged'`；
  - `!latest.accessToken || !latest.refreshToken || latest.refreshToken === submittedRefresh` ⇒ `'unchanged'`；
  - `clientConfig.token = latest.accessToken` ⇒ `'adopted'`。
- `doRefresh`：
  - `stored = loadSession()`；无 `refreshToken` ⇒ `'no_session'`；`generation = sessionGeneration()`；`submittedRefresh = stored.refreshToken`。
  - `res = await refreshTokens(submittedRefresh)`。
  - 成功且 `res.data?.accessToken`：原逻辑（代数变 ⇒ `'invalid'`；写 `clientConfig.token` + `saveSession`（沿用 `res.data.refreshToken ?? stored.refreshToken` 与 stored 的 profile/mustChangePassword）⇒ `'rotated'`）。
  - `INVALID_CODES.has(res.code)`：
    ```
    let adopted = adoptLatestStoredRotation(stored, submittedRefresh, generation);
    if (adopted === 'unchanged' && activeTabSyncMode() !== 'none') {
      await delay(TAB_SYNC_INVALID_RECHECK_MS);
      adopted = adoptLatestStoredRotation(stored, submittedRefresh, generation);
    }
    if (adopted === 'adopted') return 'rotated';
    return 'invalid';
    ```
  - 其余 ⇒ `'unavailable'`。
- `refreshInFlight` 单飞逻辑不变（`joinOrStart`）。
- 头注补：跨页签采纳、150ms 窗口、代数守卫、依赖 `tab-sync.activeTabSyncMode`（net 层内部，无 store import）。

#### 3.1.4 `stores/auth.ts`

- import `startTabSync`/`stopTabSync`/`activeTabSyncMode`/类型 from `../net/tab-sync`、`sessionGeneration` from storage、`STORAGE_KEYS` from storage。
- 模块级（`rest.bindRestTokenRotationHook(...)` 附近）：
  ```ts
  startTabSync({
    readSession: () => {
      const s = loadSession();
      return s ? { userId: s.userId, accessToken: s.accessToken, refreshToken: s.refreshToken } : null;
    },
    onTokens: (s) => {
      if (!getActivePinia()) return;
      useAuthStore().applyRemoteTokens(s);
    },
    onLogout: () => {
      if (!getActivePinia()) return;
      useAuthStore().handleRemoteLogout();
    },
    watchedKeys: [STORAGE_KEYS.access, STORAGE_KEYS.refresh, STORAGE_KEYS.userId],
  });
  ```
  导出 `stopTabSync` 的重新导出或测试直接引 tab-sync（测试文件可 import 自 `../src/net/tab-sync`）。
- actions：
  - `applyRemoteTokens(token: { userId; accessToken; refreshToken })`（pinia action）：若 `!this.loggedIn` 或 `this.userId !== token.userId` ⇒ return；若两 token 相同 ⇒ return；写 `this.accessToken = token.accessToken; this.refreshToken = token.refreshToken; clientConfig.token = token.accessToken;`（不改 storage/其他字段/代数）。
  - `handleRemoteLogout()`：若 `!this.loggedIn && loadSession() === null` ⇒ return；`this.clearLocalSession('', { skipBroadcast: true });`。
  - `clearLocalSession(message?: string, options?: { skipBroadcast?: boolean })`：
    ```ts
    const hadSession = this.loggedIn || loadSession() !== null;
    if (message !== undefined) this.error = message;
    stopSessionHook?.();
    clearSession();
    ...store/clientConfig 清零...
    this.navigate('login');
    if (hadSession && options?.skipBroadcast !== true) {
      notifySessionLogout();
    }
    ```
    （`hadSession` 在 `clearSession()` 前计算；远端触发 skipBroadcast 不回播；`storage` 模式 notify no-op。）
  - `renewHydratedSession()`：await 前记 `const generation = sessionGeneration();`；await 后 `if (generation !== sessionGeneration()) return false;` 再 switch。
  - `signOut()`：
    ```ts
    this.error = '';
    const stored = loadSession();
    const sameUser = stored !== null && (this.userId === '' || stored.userId === this.userId);
    if (sameUser) {
      this.accessToken = stored.accessToken;
      this.refreshToken = stored.refreshToken;
      clientConfig.token = stored.accessToken;
    }
    let accessToken = sameUser ? stored.accessToken : this.accessToken;
    let refreshToken = sameUser ? stored.refreshToken : this.refreshToken;
    let failed = false;
    try {
      if (accessToken) {
        let res = await rest.logout(accessToken, refreshToken);
        if (res.code !== 0) {
          const latest = loadSession();
          if (
            latest &&
            (this.userId === '' || latest.userId === this.userId) &&
            latest.accessToken &&
            latest.accessToken !== accessToken
          ) {
            accessToken = latest.accessToken;
            refreshToken = latest.refreshToken;
            res = await rest.logout(accessToken, refreshToken);
          }
        }
        failed = res.code !== 0;
      }
    } catch (error) {
      failed = true;
      reportError('auth.signOut', error);
    }
    if (failed && this.loggedIn) {
      this.error = '退出登录时网络异常，本地账号已退出';
    }
    this.clearLocalSession();
    ```
    注：catch 里若 `res` 第二次 throw 也捕获并 reportError（原有语义：异常进 reporter）；`failed` 在已清场时不覆盖 `''`。
- 现有 `onSessionKicked` logout 仍 `auth.sessionEnded('')` → `clearLocalSession('')` → 广播一次。

#### 3.1.5 `net/socket.ts`

- `attemptSilentRenewal`：`const result = await rotateRefreshToken().catch(...)` 之后加 `if (this.destroyed) return;`（在 `switch (result)` 之前）。其余不变。

### 3.2 S2 room-service

#### 3.2.1 `currency/robot-funding.ts`

- 常量/类型不变；`RobotBalanceAfter` 不变。
- `ensureBots(botIds, gameType = DEFAULT_GAME_TYPE, variant?, playerCount?, baseScore?)`：
  ```ts
  const top = await this.computeTop(gameType, variant, baseScore);
  const { balances } = await this.currency.get({ ownerIds: [...botIds] });
  const observed = new Map(balances.map((b) => [b.ownerId, b]));
  for (const botId of botIds) {
    const entry = observed.get(botId);
    const balance = entry && entry.exists ? entry.balance : 0;
    const { refillLine, target, recallLine } = robotWaterLevels(botId, top);
    if (entry && entry.exists && balance > recallLine) {
      await this.applyFunding('recall', botId, target, balance, gameType, variant, playerCount);
      continue;
    }
    if (entry && entry.exists && balance >= refillLine) continue;
    await this.applyFunding('refill', botId, target, balance, gameType, variant, playerCount);
  }
  ```
  （catch/指标/日志/throw 不变。）
- `afterSettle(balances, gameType = DEFAULT_GAME_TYPE, variant?, playerCount?, baseScore?)`：`top = await this.computeTop(gameType, variant, baseScore)`；其余不变。
- `computeTop(gameType = DEFAULT_GAME_TYPE, variant?, baseScore?)`：
  ```ts
  const multiplier = this.configCache.entryMultiplier(gameType, variant);
  let topBase: number;
  if (baseScore !== undefined) {
    if (!Number.isInteger(baseScore) || baseScore <= 0) {
      throw new Error(
        `robot water top underivable (baseScore=${String(baseScore)} is invalid; must be a positive integer)`,
      );
    }
    topBase = baseScore;
  } else {
    const levels = await this.configCache.baseScoreLevels(gameType, variant);
    topBase = levels.reduce((max, level) => Math.max(max, level.baseScore), 0);
  }
  const top = topBase * multiplier;
  if (!Number.isInteger(top) || top < ROBOT_WATER_MIN_TOP) {
    throw new Error(
      `robot water top underivable (baseScore=${topBase} × entryMultiplier=${multiplier}; must be an integer ≥ ${ROBOT_WATER_MIN_TOP})`,
    );
  }
  return top;
  ```
  （`baseScore === undefined` 仅旧 outbox 条目回退；ensure 调用方一律传。注释更新口径与原因。）
- 头注更新：top 口径 = 本房 baseScore × entryMultiplier；ensure 先回收超额；legacy 回退仅旧 outbox。

#### 3.2.2 `currency/settle.service.ts`

- `SettleRobotHook.afterSettle(balances, gameType, variant?, playerCount?, baseScore?)`（追加第 5 参）。
- `SettleOutboxEntry` 增可选 `baseScore?: number`（注释：本房底分；旧条目缺失 ⇒ undefined 触发旧口径回退）。
- `settleInner`：在 `const room = input.room;` 后取 `const baseScore = room.baseScore;`；3 处 in-process `finalize(...)` 传 `baseScore`；outbox 写入 JSON 增 `baseScore` 字段（位于 `variant` 后；`...(Number.isInteger(baseScore) && baseScore > 0 ? { baseScore } : {})` 或直接 `baseScore`——room.baseScore 恒 number，统一写入以保准确；若非法值写入后重放仍由 computeTop 校验失败 fail-open，更响亮；选**统一写入 `baseScore: room.baseScore`**，并在类型 `baseScore?: number`）。
- `finalize(args)`：args 增 `baseScore?: number`；解构；第 ③ 步 `this.robotHook.afterSettle(robotBalances, gameType, variant, playerCount, baseScore)`。
- `resendSettleOutboxEntry`：`finalize(...)` 传 `baseScore: typeof entry.baseScore === 'number' ? entry.baseScore : undefined`（不凭空给旧条目补值；旧条目走 legacy 回退）。

#### 3.2.3 `rooms/rooms.start.ts`

- `fillBots` 金币场分支 `this.robotFunding.ensureBots(botBindings.map((b) => b.botId), gameType, variant, room.maxPlayers, room.baseScore)`；注释更新。

### 3.3 S3 api-gateway

#### 3.3.1 `auth/site-gate.service.ts`

```ts
import { Injectable, Logger } from '@nestjs/common';
import { ConfigCacheService } from '../config/config-cache.service';

export const MAINTENANCE_WARN_INTERVAL_MS = 5_000;
export const BREAK_GLASS_ENV = 'SITE_MAINTENANCE_FAIL_CLOSED';

export interface BreakGlassEnvParse {
  enabled: boolean;
  invalid: boolean;
}
export function parseBreakGlassEnv(raw: string | undefined | null): BreakGlassEnvParse {
  if (raw === undefined || raw === null || raw === '') return { enabled: false, invalid: false };
  const normalized = raw.trim().toLowerCase();
  if (normalized === '1' || normalized === 'true') return { enabled: true, invalid: false };
  return { enabled: false, invalid: true };
}

@Injectable()
export class SiteGateService {
  private readonly logger = new Logger(SiteGateService.name);
  private readonly failClosed: boolean;
  private lastBreakGlassWarnAt = 0;

  constructor(private readonly cache: ConfigCacheService) {
    const parsed = parseBreakGlassEnv(process.env[BREAK_GLASS_ENV]);
    this.failClosed = parsed.enabled;
    if (parsed.invalid) {
      this.logger.warn(
        `${BREAK_GLASS_ENV} ignored: value is not one of 1|true (break-glass disabled)`,
      );
    } else if (parsed.enabled) {
      this.logger.warn(
        `site maintenance break-glass enabled: ${BREAK_GLASS_ENV}=on (blocks only while config snapshot is unavailable)`,
      );
    }
  }

  maintenanceEnabled(): boolean {
    const snap = this.cache.snapshotOrNull();
    if (snap === null) {
      if (!this.failClosed) return false;
      const now = Date.now();
      if (now - this.lastBreakGlassWarnAt >= MAINTENANCE_WARN_INTERVAL_MS) {
        this.lastBreakGlassWarnAt = now;
        this.logger.warn(
          'site maintenance break-glass active: config snapshot unavailable — blocking (SITE_MAINTENANCE_FAIL_CLOSED)',
        );
      }
      return true;
    }
    return snap['site.maintenanceEnabled']?.value === true;
  }
}
```

- 注：`MAINTENANCE_WARN_INTERVAL_MS` 已由 `maintenance.middleware.ts` 导入；保持导出名与值。服务构造在 DI 容器启动时执行一次（启动 warn 只一次/进程）；测试直驱每个实例独立。
- 若 `process.env[BREAK_GLASS_ENV]` 为 `undefined` → `{enabled:false, invalid:false}`（无日志）。
- `SiteGateService` 其他调用点（`maintenance.middleware.ts`、`proxy.gateway.ts`）**不改**；`public-paths.ts`/metrics 不改。

---

## 4. 测试判据

### 4.1 S1 client

新增/更新测试（文件）：
- `test/tab-sync.test.ts`（新）：
  - `parseTabSyncMessage`：合法 tokens（含 refreshToken `''`）/logout；非法：`null`/字符串/数组/{}、错 `channel`、错 `v`、未知 type、tokens 缺/空/非串 userId、缺/空/非串 accessToken、非串 refreshToken；logout 额外字段忽略/不抛；返回对象只含规范化字段。
  - 能力模式：`platform:'browser'` + fake window BC ⇒ broadcast；browser 无 BC + add/removeEventListener ⇒ storage；`platform:'mp-weixin'`/`'app'`（即使有 BC）⇒ none；无 window ⇒ none；`platform()` 抛错 ⇒ none；BC 构造抛错 ⇒ 回落 storage。
  - broadcast 模式：两个控制器共享假 BC 总线（sender 不收自己消息）⇒ A.broadcastTokens 到达 B.onTokens（逐字段相等）；A.broadcastLogout 到达 B.onLogout；B 收到后不回发；非法消息被忽略；postMessage 抛错不外泄；close 后不投递且 close 幂等；空 userId/accessToken 不发送。
  - storage 模式：fake window（EventTarget 风格）注入，`readSession` 返回受控快照；派发 `storage` event(key=access) 且会话有效 ⇒ onTokens（refreshToken 空串归一）；key 非 watchedKeys 忽略；key=null 触发读取；`readSession()` 返回 null（损坏/清空）⇒ onLogout；`readSession` 抛错 ⇒ onLogout 且不抛；close 后 removeEventListener 被调、后续事件不触发；broadcastTokens/Logout 在 storage 模式无副作用。
  - 模块级 `startTabSync/stopTabSync/notifySessionTokens/notifySessionLogout/activeTabSyncMode`：未启动时 notify no-op、mode none；启动后转发到控制器；重复 start 关闭旧控制器；stop 后恢复 none/no-op。
- `test/multi-tab-session.test.ts`（新，集成；使用 fake `window.BroadcastChannel` 总线 + Pinia + uni stub + FakeSocket）：
  - **令牌同步接收**：hydrate u1/a1/r1；捕获模块创建的 fake BC 实例并投递 `tokens` 消息（u1/a2/r2）⇒ store 两 token、`clientConfig.token` 均更新为 a2/r2；无 fetch；同值重复消息 no-op；异 userId 忽略；`loggedIn=false` 时忽略（幽灵保护）；不修改 `userId`/`phone`/`nickname`/`mustChangePassword`/`page`。
  - **令牌同步写出**：登录 `signIn` 成功、`rotateRefreshToken`（REST 401 路径）成功、WS 10004 静默续期成功（createGameSession/fake socket，或 `saveSession` 路径）后 fake BC 收到 `tokens` 消息（频道/版本/字段）；sender 自己 store 正确更新（既有断言保持）。
  - **远端登出清场**：hydrate + `startGameSession`（FakeSocket connected）+ fetch spy；投递 `logout` 消息 ⇒ `loggedIn=false`、`page='login'`、`error=''`、`loadSession()===null`、`clientConfig.token=''`、`currentSession.value===null`、socket.destroyed、`store.roomCode/matching` 复位；fetch 零新增、socket.connect 零新增、无 `game.reconnect`；重复投递幂等；模块不回发 logout（发送计数不增）。
  - **本地清场广播**：`signOut`（成功/失败）后 fake BC 收到恰一条 logout（含 10002/10005 BACK_TO_LOBBY 清场、`system.error{reason:'logout'}` 静默清场同样广播一次且 error 仍为 `''`）；远端触发的清场不再广播；无活动会话时 clear 不广播。
  - **storage 回退**：`window.BroadcastChannel` 置 undefined 后重新 import（新文件/ describe + `stopTabSync` + resetModules），hydrate u1/a1/r1；写 uni 存储为 a2/r2 并派发 storage 事件 ⇒ store/clientConfig 更新为 a2/r2；清存储（移除会话键）并派发 ⇒ 静默清场（WS 销毁、error ''、无 fetch/connect）；旧格式（仅 access/refresh/userId 三键）⇒ tokens 同步成功；损坏/半截存储（缺 userId 等）⇒ 视为会话结束静默清场不抛错；App/mp-weixin 平台（`installUniStub({platform:'app'})`/`mp-weixin`）⇒ fake BC 不被构造、storage 事件不改变 store、signOut 仍本地清干净、不抛错。
  - **刷新采纳**：`authedRequest` 401 → refresh 用 r1 挂起；挂起期间另一页签写入 storage a2/r2（同 userId）→ refresh 返回 10004 ⇒ 仅一次 refresh 请求、`clientConfig.token=a2`、store 同步 a2/r2、原请求以 `Bearer a2` 重放成功、无「登录状态已失效」、storage 仍 a2/r2；直接 `rotateRefreshToken()` 同场景返回 `rotated`；`renewHydratedSession` 同场景返回 true 并回填 store；双并发 401 单飞仍只一次 refresh（采纳后两者均重放）。
  - **刷新采纳的 150ms 窗口**：fake timers 或真实等待：refresh 10004 返回时 storage 仍 r1；随后（在 150ms 内）storage 写成 a2/r2 ⇒ 最终 `rotated`（采纳）；超过窗口未变 ⇒ `invalid`（clear 后按既有）。
  - **刷新采纳守卫**：10004 前 `clearSession()`（代数变）且 storage 出现别组令牌 ⇒ 不采纳（`clientConfig.token` 不被设成新 tokens，返回 invalid；无幽灵会话；`hydrate()` false 或 storage 内容按测试设定不受影响）；storage 最新 userId 不同 ⇒ 不采纳；storage latest refresh 与提交相同 ⇒ 不采纳（真失效）；无 tab-sync（`none` 模式/未 start）且 10004 ⇒ 立即 invalid 零 150ms 延迟（真实计时断言可省，用 fake timers 断言无 pending timer 或用时上界宽松）。
  - **signOut 用 storage 最新**：hydrate 后模拟他页签轮换写 storage（store 仍旧 a1/r1）⇒ `signOut` 请求 `Authorization: Bearer a2` 且 body `refreshToken:'r2'`（一次成功）；竞态：首次 logout 回 10004/失败且 storage 在此期间变为 a2/r2 ⇒ 第二次 logout 用 a2/r2 成功（至多两次 logout，不循环）；storage 为异 userId ⇒ 不采纳他账号令牌（用 store 旧令牌）；失败后本地清理/中性文案既有断言保持。
  - **竞态**：`signOut` 在途收到远端 logout 消息 ⇒ 本地先静默清场（error ''、WS 销毁），signOut resolve 后 error 仍 `''`、不重复 logout fetch（总数 1）、无 reconnect；`renewHydratedSession` 在途（refresh 挂起）发生远端 logout ⇒ 清场后 refresh 返回成功/失败 ⇒ `renewHydratedSession` 返回 false 且 `error===''`（无「登录状态已失效」）；`socket.attemptSilentRenewal` 在途 destruction（停止 WS/远端清场）后 rotate 返回 ⇒ 不调 `socket.connect()`、不更新连接相位、不调 `onTokensRenewed`。
  - 既有测试保持绿：`connection-silent-renew.test.ts`、`auth-flow.test.ts`、`rest-auth.test.ts`、`session-revocation.test.ts`、`storage.test.ts`、`account-security.test.ts`、`auth-ui-wiring.test.ts`、`source-boundary.test.ts`、`uni-api-access.test.ts`（新文件不得引入禁止依赖/直接 `uni.*` 写法；`window`/`BroadcastChannel` 属浏览器 API，不触 `uni` 规则）。

### 4.2 S2 room-service

- `test/currency/robot-funding.test.ts`：
  - 既有用例按新签名更新：`ensureBots([BOT], 'doudizhu', undefined, undefined, 1200)` / `afterSettle(..., 'doudizhu', undefined, undefined, 1200)` 等（显式传本房 baseScore；保持既有 12000 水位期望与全部 actionId/entries/指标断言不弱化）；`baseScoreLevels` 不再被本房路径调用（显式断言 `not.toHaveBeenCalled()` 或不再期望被调）；T19/B4 变体用例改为传本房 baseScore 并断言 `entryMultiplier(gameType, variant)` 被调、target 随 baseScore×变体倍率；既有「top 不可推导（baseScoreLevels 抛）」改为**legacy 回退路径**用例（不传 baseScore 时仍走 max levels 且抛/传播），并新增「baseScore 非正整数（0/-1/1.5/NaN）⇒ 抛 top underivable」「baseScore×倍率 <15（如 baseScore=1, 倍率10）⇒ 抛 must be an integer ≥ 15」「无 baseScore 且 levels 为空 ⇒ 抛」。
  - 新增**低档房**：baseScore=15、倍率10 ⇒ top=150，LEVELS 按 150 派生；补足观测 0/低于补给线 ⇒ rr 目标为低档 target；`top` 随本房底分而不是 max 档（与 max levels 1200 结果不同，判别值）；`afterSettle` 同 baseScore 得同一套低档水位（rl/recall），低于补/高于回收/带内不动。
  - 新增**ensure 开局前回收**：`exists && balance > recallLine` ⇒ 仅一次 `rc:<bot>:<target>:<observed>`，entries `[bot -x, pool +x]`、ownerType robot、source `robot_pool`、`topup{recall}+1`、`ensure_failed` 不变、不再追加 refill（apply 恰一次）；边界 `balance === recallLine` ⇒ 不回收（若 `< refillLine` 则 rr、若 ≥ refillLine 跳过；recallLine > target > refillLine 所以 ≥ refillLine 跳过）；混合批次（高于回收线 / 缺失 / 达标 / 低水位）⇒ 各自动作且顺序按入参（回收只对该座）；回收 apply 失败/14001 ⇒ ensure 抛 + 指标 + 日志（与既有 refill 失败同族）；`replayed=true` ⇒ 不重复计 `topup{recall}`；`exists=false` 即使 balance 字段巨大仍按 0 观测（不回收）。回收 actionId 与 afterSettle 同构（同 bot/target/observed ⇒ 同 `rc:` id）。
  - 新增**面积覆盖**：ddz/pdk/mahjong（xlch/xzdd 等）经 `ensureBots`/`afterSettle` 分别传不同 baseScore 与变体倍率 → target/actionId 不同；`playerCount` 2/3/4（pdk 2/4、ddz 3、mahjong 4）透传到 `currency.apply`（`playerCount` 字段不变）；同一 bot 不同房间底分（如 15 vs 1200）目标不同（actionId 含 target ⇒ 不同锚），记录「同一 bot 仅绑定一房」前提（不新增跨房锁）。
- `test/currency/settle-failure.test.ts`、`settle-outbox.test.ts`、`settle-pdk.test.ts`：
  - 既有 `afterSettle` 断言更新为 5 参（第 5 参 = 对应 fixture 房间 baseScore：goldRoom 15、pdkRoom 15、mjRoom 1；旧 outbox 条目无 baseScore ⇒ `undefined`），不得删断言。
  - `settle-failure` 入箱条目 `toEqual` 更新为含 `baseScore: 15`（新条目持久化本房底分）；新增：出箱重放带 `baseScore` 条目 ⇒ `afterSettle` 第 5 参为该值（如 80）；旧条目缺 `baseScore` ⇒ 第 5 参 `undefined`（legacy 回退路径）。
- `test/rooms.start.test.ts`：3 处 `ensureBots` 调参断言更新为 5 参（含 `room.baseScore`：gold 默认房间底分从 fixture/默认值取实际值——实现后按 `rooms.create` 默认档（15 或测试档）精确断言，不弱化）；新增/断言 `ensureBots` 第 5 参等于房间 `baseScore`。
- 既有 `robot-water.test.ts`（若存在）保持绿（`robotWaterLevels` 未改）。

### 4.3 S3 api-gateway

- `test/site-gate.test.ts`（新或并入 maintenance 测试）：
  - `parseBreakGlassEnv`：`undefined`/`''` ⇒ `{enabled:false,invalid:false}`；`'1'`/`'true'`/`'TRUE'`/`' true '`/`'True'` ⇒ `{enabled:true,invalid:false}`；`' '`/`'0'`/`'false'`/`'FALSE'`/`'on'`/`'yes'`/`'2'`/`'true '`??（`'true '` 经 trim 为 true ⇒ enabled；列表明确）⇒ 非真值 ⇒ `{enabled:false,invalid:true}`；证明 `true` 只认白名单。
  - `SiteGateService`（env 通过 `process.env[BREAK_GLASS_ENV]` 注入并 `afterEach` 还原；Logger sink 断言）：
    - env 未设/空串 + 快照 null ⇒ false、无 warn；
    - env 非法非空 + 快照 null ⇒ false + 启动 warn 恰 1 条且不含原始值（如设置 `'secret-ish'` 断言日志不含该串）；
    - env 真值 + 快照 null ⇒ true + 启动 warn 1 条 + 状态 warn（多次调用 ≤1 条/5s；推进 `Date.now` ≥5s 后再调 ⇒ 第 2 条）；
    - env 真值 + 快照存在：快照 true ⇒ true；快照 false/键缺/坏值（`'true'`/`1`）⇒ false（**有快照优先**，不触发 break-glass 状态 warn）；
    - last-good：同一实例快照 true → false → true 切换结果随之（env 设/不设均一致）；
    - env 未设 + 快照 null ⇒ false（既有行为）；env 未设 + 快照 true ⇒ true。
- `test/maintenance.middleware.test.ts`：
  - env 真值 + 快照 null：普通路径 503/10009 信封 + `maintenance_blocked_total{http}` +1 + blocked warn；豁免 5 路径（admin/health/health live/config/config boot）放行；净空后 finally 还原 env。
  - env 真值 + 快照 false ⇒ 放行（有快照优先）；env 未设 + 快照 null ⇒ 放行（既有）；既有全部用例保持绿。
- `test/proxy.gateway.maintenance.test.ts`：
  - 用真实 `SiteGateService` + 假 cache（快照 null / false / true 可切）+ env 真值：WS 握手被拒 10009（不调 `clientGate/verify/session`、不建下游、计数 +1）；建连后快照 null + env 真值（或在建连后切换到 null）⇒ 既有连接 `room.match` 被拦截 ack 10009/不转发、`game.play` 仍转发；快照 false + env 真值 ⇒ 握手正常进入下游（快照优先）；env 未设 + 快照 null ⇒ 握手放行（既有语义）。既有替身用例保持绿。
  - 断言 break-glass 状态 warn 限频（可选：快照 null + env 真值多次握手/请求仅 1 条状态 warn/5s，计数每次增）。
- 既有 `maintenance.middleware.test.ts` / `proxy.gateway.maintenance.test.ts` / `client-gate.socket.test.ts` / `ws-allow-request.test.ts` 保持绿；无 env 泄漏（测试 `afterEach` 还原 `process.env`，避免并发文件互相影响）。

### 4.4 全量回归/静态闸

- `packages/protocol`、`user-service`、`api-gateway`、`config-service`、`shared`、`payment-service`、`room-service`、`robot-service`、`currency-service`、`apps/client`、`tools/conformance` 的 `test`/`run lint`（用 `npm -C <pkg>`）；`node scripts/verify-admin-static.mjs`、`admin-players-probe.mjs`、`admin-config-tabs-probe.mjs`、`verify-monitoring.mjs`。
- 无 Docker/Redis 不跑真栈 conformance/Redis 契约（登记边界）；无 pnpm 用 `npm -C`。
- 工作区干净；每任务独立 commit（尾行按 CLAUDE.md）。

---

## 5. 错误处理、边界与显式残余

### S1

- **无多页签能力（App/mp）**：`none` 模式不创建 BC/不挂监听；`signOut` 仍优先读 storage（uni 存储同端单实例）；刷新采纳的 150ms 窗口不启用（行为与改动前一致）；不抛错。
- **storage 解析失败/旧格式**：`loadSession()` 半截/损坏返回 null；storage 事件按会话结束处理（静默清场，不抛）；旧格式三键会话可同步 tokens；`applyRemoteTokens` 对同值 no-op。
- **跨账号/异账号**：`applyRemoteTokens`/`signOut` 采纳均要求同 `userId`；异账号 storage 令牌不被他账号页签采纳/用于登出。**残余**：同源多页签同账号是支持面；同浏览器不同页签并发登录不同账号时共享 storage 单槽的既有语义不保证隔离（后登录覆盖存储；旧页签保留自身内存会话直至其登出/失效），不新增账号分区存储（不做）。
- **广播/本地竞态**：远端登出与本地 `signOut`/刷新/socket 静默续期并发 ⇒ 代数变更使在途写丢弃；`socket` 销毁后不 connect；`renewHydratedSession` 代数守卫不写误导文案；远端触发的清场不回播；重复远端消息幂等；无重复服务端 fetch。
- **并发同时刷新**：150ms 短等覆盖「另一页签成功响应落地晚于本页签拒绝响应」的常见窗口；极极端（对方成功写 storage 晚于 150ms，或双方均被网络延迟）下本页签仍可能先判 `invalid` 并清本地（残余；下一次广播/存储状态收敛依赖重建/重登）；不引入分布式锁/新服务端协议。
- **刷新采纳不写 storage**：采纳只更新内存 `clientConfig`（storage 已有最新）；store 通过既有 tokenRotationHook / `renewHydratedSession` 同步；WS 连接下次 auth 回调读新 token。
- **`signOut` 再登出一次**：仅首次返回非 0 且 storage 出现同账号不同 access 时触发一次；不循环；网络异常仍走 catch；失败文案与本地清场保持既有。
- **`system.error{reason:'logout'}`**：`onSessionKicked` 静默清场分支不改（`error=''`、无重连/续期、无 fetch）；其本地清场会广播一次以同步无 WS 页签（幂等）。
- **不新增存储键/协议/错误码/配置键**；`localStorage`/`BroadcastChannel` 仅 H5 使用，不触碰 `uni.*` 直接调用纪律（不新增 `uni` 别名写法）；`source-boundary` 仍只允许 protocol/pinia/vue/socket.io-client。

### S2

- **旧 outbox 条目（无 `baseScore`）**：TTL 1h 内重放走旧 `max(baseScoreLevels)` 口径（与部署前同水位）；新条目自带 `baseScore` 与房间同水位；旧条目过期后自然消失（残余窗口 ≤1h，登记）。
- **`baseScore` 异常（非正整数/缺失生产路径）**：`ensureBots` 抛（补位失败路径，不开局）+ `currency_robot_ensure_failed_total` + ERROR；`afterSettle` fail-open 跳过全批 + 指标 + WARN；不带着破掉不变量动钱。`top < 15` 同样响亮失败（既有不变量）。
- **ensure 回收与补给**：仅 `exists && balance > recallLine` 回收；回收失败抛（与 refill 失败同语义）；回收后不补给；`exists=false` 观测按 0；缺失/低水位补到 target；恰 `refillLine` 跳过（既有）。
- **幂等**：`rr/rc:<botId>:<target>:<observed>` 锚不变；同观测重复 ⇒ replayed 不重复计指标/不动钱；不同房间底分 ⇒ 不同 target/观测组合锚（同一 bot 同刻只绑定一房前提；跨房并发不另加锁）。
- **指标/池会计/日志**：`currency_robot_topup_total{action}` 仅非 replayed 计数（recall 在 ensure 路径也计）；`ensure_failed_total` 同既有；池账户方向（refill 池→bot / recall bot→池）与 ownerType `robot` 不变。
- **免费房/非金币场**：`fillBots` 仍只在 `room.mode === 'gold'` 调 ensure；免费房/好友房零资金调用、afterSettle 不触发（结算入口 `mode!=='gold'` 静默返回）。
- **设备绑定/`mcp`/其他结算步骤**：不触碰；不新增配置键/DB 迁移/协议字段；`SettleOutboxEntry.baseScore` 为 Redis JSON 新可选字段（旧条目兼容、TTL 1h）；不改 conformance 源码。
- **测试不变量**：既有断言按新参数同步但不得弱化（target/actionId/entries/指标/池方向/fail-open 逐项保留）；`baseScoreLevels` 仅 legacy 回退调用。

### S3

- **env 解析**：空串/未设 = 关；仅 trim+lower 后 `'1'`/`'true'` = 开；非法非空 = 关 + 启动 warn（不回显值）；生产 env 视为静态（构造时读取；变更需重启 Pod，文档写明）。
- **有快照优先**：`snap !== null` 时完全按 `snap['site.maintenanceEnabled']?.value === true`（`false`/缺键/坏值 ⇒ 放行；`true` ⇒ 拦截），即使 env 为真；last-good 刷新失败语义不变（`ConfigCacheService` 不改）。
- **快照 null + env 真**：`maintenanceEnabled()` 返回 true（限频状态 warn）；HTTP 普通路径 503/10009 + 计数；WS 握手拒 10009；既有 WS 入局四类消息拦截 ack 10009 / 无 ack `system.error{10009}` 不转发；豁免 `/api/admin/*`、`/api/health`、`/api/health/live`、`/api/config`、`/api/config/boot` 仍放行（既有 `public-paths.ts`）；`/api/healthz` 等仍不豁免；指标 `maintenance_blocked_total{transport}` 与 5s blocked warn 不变。
- **快照 null + env 未设/非法**：维持既有 fail-open（放行），不回归。
- **残余/风险**：break-glass 只作用于 api-gateway（其他服务读同一配置但不受此 env 影响；注册闸 `auth.registerEnabled` 仍按 user-service 快照默认 true 走）；非维护期误设 + 冷启不可达会导致新 Pod 在快照到达前拦截普通流量（健康/管理/配置豁免）+ 状态 warn 可辨识；不覆盖边缘直出面/既有 WS 连接边界（维持既有 playbook 条款）；恢复自动（快照到达即按快照），但仍建议维护结束后摘除 env；非安全边界、不防伪造；env 变更需滚动重启 Pod；不新增指标/探针修改（`/api/health*` 不依赖 `maintenanceEnabled` 判定）。
- **日志**：启动 warn 每实例至多 2 条（enabled 或 invalid 二选一）；状态 warn 同一实例 5s 至多 1 条；不打印 env 值/token/请求敏感信息（middleware 既有 warn 保持只含 path 不含 query）。
- **测试隔离**：涉及 env 的测试 `afterEach` 还原 `process.env[BREAK_GLASS_ENV]`；Logger sink 用后还原 `Logger.overrideLogger(new Logger())`。

---

## 6. 风险

- **S1 测试环境 BC 泄漏**：jsdom 下 `globalThis.BroadcastChannel` 存在但 `window.BroadcastChannel` 缺失 ⇒ 能力判定必须挂在 `window` 上；集成测试用 fake `window.BroadcastChannel` 注入并 `stopTabSync()`/还原；`startTabSync` 在 auth 模块加载时调用，storage 回退监听会在每次 `vi.resetModules()` 新增——测试文件用 `stopTabSync` 清理，既有单测仍为 storage 模式但无 storage 事件派发，无回归；避免在测试中用真实 Node BC（不落到 global）。
- **150ms 重查延迟与 fake timers**：只在确定拒绝且 `activeTabSyncMode() !== 'none'` 时发生；核查客户端 fake-timer 测试是否触发 refresh 失效路径（若有则用 fake timers 显式推进或注入时长常量）；真失效多 150ms 可接受。
- **`saveSession` 广播副作用**：所有 `saveSession` 调用（含测试直接调用）在 broadcast 模式都会 `postMessage`；接收端同值 no-op、仅同账号已登录更新；确保不产生循环（接收端不写 storage）。
- **S2 经济口径变化**：低档房机器人水位下降是预期（消除低档房提取高档余额）；不改池种子/回收比例；旧 outbox 条目 1h 内仍按旧口径；`baseScoreLevels` 调用减少（配置故障不再阻断本房水位推导，但倍率仍读缓存默认值）——需在文档与测试中明确。
- **S2 参数透传遗漏**：`rooms.start`/`settle.service` 4 处 `finalize`/outbox 新旧条目；`SettleRobotHook` 签名与所有 mock 实现（测试替身 `vi.fn` 无需改类型但调用断言需更新）；`robot-funding.test` 多个 describe 的调用参数；`rooms.start.test` 3 处断言；不得用 `toMatchObject` 弱化既有精确断言。
- **S3 env 读取时机**：构造时读一次（DI 容器启动/测试实例）；生产修改 env 需重启 Pod（文档写明）；测试通过 `process.env` 设置并在 `afterEach` 清理，避免跨测试/跨文件污染（vitest 文件隔离通常独立进程/环境，但同文件内必须还原）。Logger 启动 warn 在 env 真值/非法时出现——既有测试若断言「无 warn」仅在 env 未设时运行（默认环境未设）；`maintenance.middleware.test` 既有日志计数断言在 env 未设下不受影响。
- **文档一致性**：grep 全仓旧口径（`max(baseScoreLevels) × entryMultiplier`、`机器人低档房`、`维护开启期间避免滚动发布`、`多页签 R35`、`SITE_MAINTENANCE_FAIL_CLOSED`）确保历史保留处标注第九批收窄/关闭，不残留未标注的过期结论；`docs/design.md` §2.3 环境变量表新行、§7.1/§11 同步；`verify-monitoring.mjs` 若扫描文档/env 表需验证通过。
- **无关改动**：不触碰 protocol/config-service/admin/payment/robot/currency-service 源码、conformance 源码、服务端登出/踢线、`system.error` 协议；全量验证只验证不修改。

---

## 7. 涉及文件

- **S1 apps/client**：`src/net/tab-sync.ts`（新）、`src/net/storage.ts`、`src/net/token-refresh.ts`、`src/stores/auth.ts`、`src/net/socket.ts`（destroyed 守卫）；`test/tab-sync.test.ts`（新）、`test/multi-tab-session.test.ts`（新）；既有相关测试按需保持/补充。
- **S2 room-service**：`src/currency/robot-funding.ts`、`src/currency/settle.service.ts`、`src/rooms/rooms.start.ts`；`test/currency/robot-funding.test.ts`、`test/currency/settle-failure.test.ts`、`test/currency/settle-outbox.test.ts`、`test/currency/settle-pdk.test.ts`、`test/rooms.start.test.ts`（及若有 `robot-water.test.ts` 保持）。
- **S3 api-gateway**：`src/auth/site-gate.service.ts`；`test/site-gate.test.ts`（新）、`test/maintenance.middleware.test.ts`、`test/proxy.gateway.maintenance.test.ts`。
- **docs**：`docs/design.md`、`docs/ops/emergency-playbook.md`、`docs/ops/first-deploy.md`、`docs/superpowers/specs/2026-12-26-emergency-kill-switch-design.md`、`docs/superpowers/specs/2026-10-04-gold-room-design.md`、`docs/superpowers/specs/2026-10-04-gold-room-spec.md`、`docs/superpowers/plans/deviation-ledger.md`、`docs/superpowers/plans/2026-10-26-pdk-risk-b-handoff.md`、`docs/superpowers/specs/2027-01-01-batch9-consistency-funding-breakglass-design.md`、`docs/superpowers/plans/2027-01-01-batch9-consistency-funding-breakglass.md`。

## 8. 审查记录

### 设计对抗审查（2027-01-01，独立 reviewer）

（待独立 reviewer 审查后回填：阻断/高/低分级、发现与处置。）
