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
7. 平台约束：H5 有 `window`/`localStorage`（uni H5 后端）；App/小程序无多页签语义（uni 存储无跨标签事件；App service 侧无浏览器全局，不可假定 `window`/`BroadcastChannel` 存在），必须降级为现行为且不抛错。**测试环境（计划审查订正）**：vitest 4.1.12 的 jsdom 环境执行 `global.window = global`，Node 24 全局 `BroadcastChannel` 存在 ⇒ jsdom 下 `window.BroadcastChannel === globalThis.BroadcastChannel`（Node 实现，创建后不 close 会阻止进程退出）；`test/setup.ts` 必须在加载时删除 `globalThis.BroadcastChannel` 使既有测试落到 `storage` 默认模式，多页签集成测试在 import auth 前用 `vi.stubGlobal('BroadcastChannel', FakeBC)` 装入假通道并在用例后 `vi.unstubAllGlobals()` 还原；`tab-sync` 能力判定仍以 `window` 为准并支持注入 `win: null` 禁用。

### S2 机器人低档房资金水位（`deviation-ledger.md` §6、`2026-10-04-gold-room-design.md` D6/§5.2、`gold-room-spec.md` §6/§7、`2026-10-26-pdk-risk-b-handoff.md` 已知限制）

1. `packages/room-service/src/currency/robot-funding.ts`：
   - `robotWaterLevels(botId, top)` 纯函数确定（sha256 前 16B 四段 + 非整百修正），`ROBOT_WATER_MIN_TOP = 15`。
   - `computeTop(gameType, variant)` = `max(configCache.baseScoreLevels(gameType, variant)) × configCache.entryMultiplier(gameType, variant)`（全局最高档 × 玩法/变体倍率；默认 1200×10=12000）。
   - `ensureBots(botIds, gameType?, variant?, playerCount?)`：批量 `currency.get` → 缺失或 `balance < refillLine` ⇒ `rr:<botId>:<target>:<observed>` 补到 `target`；`≥ refillLine` 直接跳过（**不回收超额**）；失败抛（补位失败路径）。金币场 `fillBots` 在 `game.start` 前调用（`rooms.start.ts` 约 726，入参有 `room.baseScore`、`room.maxPlayers`）。
   - `afterSettle(balances, gameType?, variant?, playerCount?)`：以 `balanceAfter` 为准 `< refillLine` 补、`> recallLine` `rc:<botId>:<target>:<observed>` 回收至 `target`、带内不动；fail-open。由 `settle.service.ts#finalize` 第 ③ 步调用（约 1221）；`finalize` 在 in-process 3 处与 outbox 重放 1 处调用（重放无房间可读，字段来自 `SettleOutboxEntry`）。
   - `SettleOutboxEntry` 已携带 `gameType`/`playerCount`/`variant`（旧条目缺失兼容）；`SettleRobotHook.afterSettle(balances, gameType, variant?, playerCount?)`。
2. 已知经济残余：低档房人类可从持有「全局最高档水位」的机器人提取其全部余额（ddz/pdk/mahjong 各金币场同构）；且 `ensureBots` 对 `≥ refillLine` 的机器人不回收，机器人可把高档余额带入低档房。`deviation-ledger.md` §6 标「仍开放」。
3. 相关测试：`packages/room-service/test/currency/robot-funding.test.ts`（含 T19 变体倍率、B4 变体档位×倍率）、`test/currency/helpers.ts`（`goldRoom` baseScore 15、`validInput`）、`settle-failure.test.ts` / `settle-outbox.test.ts` / `settle-pdk.test.ts` 的 `afterSettle` 参数断言、`rooms.start.test.ts` 的 `ensureBots` 调用断言。**conformance 存在机器人水位断言（第九批审查订正）**：`tools/conformance/src/slices/slice-18-gold-room.ts`（约 1238/1301-1306/1676，`MATCH_BASE_SCORE=15`、倍率 10，断言机器人结算前余额 ≥ `12_000` 与 gauge 说明）、`slice-38-mahjong-xlch.ts`（约 1018-1028 计算 `max(levels game.levels.mahjong.xlch) × 20`，约 1466-1481 在 `BASE_SCORE=15` 探针房断言机器人余额 ≥ 该 top）与 `slice-39-mahjong-parallel-config.ts`（约 188-196/1694-1720：xzdd 探针 top=80×10=800、xlch 探针 top=1200×20=24000，并断言 xzdd 全部 < xlch 下限、xlch 全部 ≥ 下限；约 555-556 注释仍写「ensure 只在余额<refillLine 才写」）。新口径（本房 baseScore × 倍率）下三处必红，须**只同步断言/夹具常量/注释**（不改被测实现）：slice-18 改为区间判别（top=15×10=150 ⇒ target ∈ [172,299]，防旧 max 口径 12000+ 假绿）；slice-38 改 `BASE_SCORE×XLCH 倍率=300` ⇒ target 区间 [345,502]；slice-39 两变体低档探针 base=15（xzdd [172,299] / xlch [345,502]，保留互斥方向）。本机无 Docker 不跑真栈 conformance，只做 `tsc`/纯函数单测。

### S3 维护闸 break-glass（`2026-12-26-emergency-kill-switch-design.md` §8 H2、`docs/ops/emergency-playbook.md`、`docs/design.md` §7.1/§11）

1. `packages/api-gateway/src/auth/site-gate.service.ts`：`maintenanceEnabled()` 仅读 `ConfigCacheService.snapshotOrNull()`：`snap === null` ⇒ `false`（冷启动 fail-open）；否则仅 `snap['site.maintenanceEnabled']?.value === true` ⇒ `true`。`ConfigCacheService` 拉过快照后刷新失败保留 last-good。
2. 共用方：`MaintenanceMiddleware`（HTTP 链上最先；豁免 `/api/admin/*`、`/api/health`、`/api/health/live`、`/api/config`、`/api/config/boot` 经 `public-paths.ts`；503 + `{code:10009,message:'系统维护中，请稍后再试',data:null}`；`maintenance_blocked_total{transport:'http'}` + 5s 限频 warn）；`ProxyGateway`（WS 握手拒绝 + 既有连接四类入局消息 `room.match`/`room.match.extend`/`room.unmatch`/`room.join` 拦截，ack 回 10009 / 无 ack 尽力 `system.error{10009}`；`transport:'ws'` 计数 + 5s 限频 warn）。
3. 现象：维护开启且 config-service 不可达时，新 Pod 冷启拉不到快照 ⇒ 新 Pod 对普通 HTTP/WS 全放行（fail-open）；当前仅靠 playbook「维护期间避免滚动发布/扩缩容」。break-glass 环境变量原登记为后续可选项（H2）。
4. 部署物料通道（第九批审查订正）：`docker-compose.yml` 的 `api-gateway.environment` 是固定枚举，只透传显式列出的变量（服务器 `.env` 里的未列变量**不会**进容器）；`k8s/base/api-gateway.yaml` 的 `env` 无该变量且 `k8s/base/configmap.yaml` 只有 `TRUST_PROXY`（k3s 有 `api-gateway-hpa`，正是 H2 场景），`scripts/deploy/deploy-k3s.sh` 每次重放 `k8s/`。⇒ 必须给两条部署链加空默认透传通道，否则 playbook SOP 不可执行。
5. 测试：`test/maintenance.middleware.test.ts`（直驱 + 真 Nest 链；`new SiteGateService(makeCache(snapshot))`）、`test/proxy.gateway.maintenance.test.ts`（`{ maintenanceEnabled: () => maintenance }` 替身）；`scripts/verify-k8s-manifests.mjs` 校验 k8s 清单。

---

## 1. 目标与范围

### 1.1 做

| 片 | 内容 |
|---|---|
| S1 跨页签通道与会话同步 | 新增 `apps/client/src/net/tab-sync.ts`（H5 `window.BroadcastChannel` 优先；无 BC 时 `window` storage 事件回退（**微任务合并重读**，避免非原子多键写入期间采纳半截快照）；App/mp 平台 `none` 降级；活动控制器挂 `globalThis` 全局槽，跨模块重新加载只保留一个监听器）；登录/刷新/WS 静默续期经 `saveSession` 成功后广播 `tokens`；接收端更新 auth store/`clientConfig.token`（仅同 `userId` 且本地已登录）；storage 回退模式监听会话存储键（同源页签写入 ⇒ 采纳完整令牌对（含 refreshToken）；会话被清 ⇒ 静默清场；损坏/旧格式安全处理）。 |
| S1 刷新一致性 | `doRefresh` 确定拒绝（10002/10004/10005）时，若 `sessionGeneration` 未变且 storage 已被同源页签写入**不同 refresh**（同 userId）⇒ 采纳 storage 最新 access（更新 `clientConfig.token`）返回 `rotated`（不重复刷新、不写 storage、不误判 `invalid`）；若多页签通道可用且首次检查未变，短等（生产 `TAB_SYNC_INVALID_RECHECK_MS=150`，测试可通过 `__setTabSyncInvalidRecheckMsForTest` 置 0/自定义；单次重查）以覆盖并发轮换落地窗口；保留单飞、代数保护（代数变/会话被清 ⇒ 不采纳）；`authedRequest`/`ensureFreshAccessToken`/`socket.attemptSilentRenewal`/`renewHydratedSession` 复用五态语义；`socket.ts#attemptSilentRenewal` 在 await 后加 `destroyed` 守卫（远端登出销毁后不再 connect/改态）；`renewHydratedSession` 加代数守卫（清场竞态不写「登录状态已失效」）。 |
| S1 登出闭环 | `signOut` 记录 `generation`/`accountId`（`this.userId`），先读 storage 最新（**仅同非空 `accountId`**）access/refresh 并同步 store/`clientConfig`；首次登出返回非 0 且 storage 已出现**同非空 accountId 的不同 access** 时用最新令牌**再登出一次**（至多一次，不循环；不读别账号令牌）；await 后若代数已变（远端/本地已清场）直接返回，不重试、不清共享存储/不广播/不写文案；`clearLocalSession` 仅在**本页签拥有该会话**（`loggedIn` 或本地 `userId` 非空且与 storage 同账号；未登录页签的登录失败不得清/广播他页签会话）时清共享存储并广播 logout/会话结束；远端页签收到后静默清本地会话（`error=''`）、销毁 WS、回登录页、**不发服务端请求、不自动重连/静默续期、不回播广播**；静默清场后设置 `silentEnded` 标志，迟到 `sessionEnded(message)`/`clearLocalSession(message)` 的非空文案不覆盖（竞态不出现「登录状态已失效」）；清场幂等；`system.error{reason:'logout'}` 既有静默清场行为不变（`onSessionKicked`/`session.ts` 不改）；`logout` 帧/服务端零改动。 |
| S2 水位派生口径 | `top = 本房 baseScore × entryMultiplier(gameType, variant)`（`computeTop` **始终先 `await configCache.baseScoreLevels(gameType, variant)`** 以保留配置快照/档位表不可用时的 fail-closed 语义；该调用在路由路径不再用于取 max，仅旧 outbox 条目兼容回退仍用 `max(baseScoreLevels)`，TTL 1h 内自然消失）；`ensureBots` 与 `afterSettle` 共用 `computeTop(gameType, variant, baseScore?)`；`ensureBots` 缺 `baseScore` 即抛（不静默回退旧口径）；`rooms.start.fillBots` 传 `room.baseScore`；`settle.service` 在 `finalize` 传 `baseScore`（in-process 取 `room.baseScore`；outbox 新条目写 `baseScore`，旧条目缺失 → `undefined` 触发 legacy 回退）并写入 `SettleOutboxEntry.baseScore?`；`SettleRobotHook.afterSettle` 增加第 5 参 `baseScore?`。 |
| S2 开局前回收 | `ensureBots` 对 `exists && balance > recallLine` 先 `rc:<botId>:<target>:<observed>` 回收至 `target`（`topup{action:'recall'}` 指标、replayed 不重复计），随后该座不再补给（`target > refillLine`）；其余按既有 `≥ refillLine` 跳过 / `< refillLine` 补给。`afterSettle` 行为不变（已含越线回收）。 |
| S2 不变量保持 | `robotWaterLevels(botId, top)` 公式与确定性不变；actionId 锚 `rr/rc:<botId>:<target>:<observed>` 不变；`robot-pool` 池会计、`currency_robot_topup_total`/`currency_robot_ensure_failed_total`、ensure 抛错、afterSettle fail-open、`ROBOT_WATER_MIN_TOP=15`、免费房零资金调用、`mcp`/设备绑定/结算其他步骤不变；无新配置键/DB 迁移/新协议字段；`baseScore` 非法（非正整数）或 `top` 非整数/`<15` ⇒ 响亮失败（ensure 抛 / afterSettle fail-open + 指标），绝不带着破掉的不变量动钱。 |
| S3 break-glass | `SiteGateService` 读取严格解析的环境变量 `SITE_MAINTENANCE_FAIL_CLOSED`（见 D13）：**仅当快照为 `null`** 且真值时按维护开拦截；拿到快照后**以快照为准**（`true` 继续拦 / `false` 或键缺或坏值自动放行）；有 last-good 快照时语义完全不变（不看 env）。启动时对已设但非法值记一次 warn（不回显值）；break-glass 生效（快照 null 且 env 真值）时记限频（5s）warn（首次必打，初始时间 `-Infinity`）；HTTP 中间件、WS 握手、既有 WS 入局拦截统一经 `maintenanceEnabled()` 生效，豁免/指标/探针/告警不变；不新增指标/配置键/错误码/协议字段。**部署通道**：`docker-compose.yml` api-gateway 增 `SITE_MAINTENANCE_FAIL_CLOSED=${SITE_MAINTENANCE_FAIL_CLOSED:-}` 空默认透传；`k8s/base/configmap.yaml` 增空默认键 + `k8s/base/api-gateway.yaml` `configMapKeyRef(optional: true)` 注入；playbook 写明两链的设置/摘除/验证。 |
| 文档 | S1：`docs/design.md` §5.1/§11 客户端多页签与 R35 残余收窄、`docs/ops/first-deploy.md` 第 1168 行残余⑤收窄注记、`deviation-ledger.md` R28 第九批注记、`2026-12-31-session-sid-family-design.md` §5/D10⑥与 §5「多副本/多连接」残余收窄注记（保留历史）。S2：`docs/ops/first-deploy.md` 机器人水位要求同步（任一档位 baseScore × 倍率 ≥15、开局前超额回收）、`admin/app.js` 两处 entryMultiplier CONFIG_NOTES 文案（仅文案；同步静态闸/探针）、`2026-10-04-gold-room-design.md` D6/§5.2（含 D6 内「补线 > 最高档门槛」订正）、`2026-10-04-gold-room-spec.md` §6/§7 与 §47 注记、`deviation-ledger.md` §6、`2026-10-26-pdk-risk-b-handoff.md` 已知限制（保留历史并收窄）。S3：`docs/ops/emergency-playbook.md`（维护 SOP 改写第 57-60 行旧「新 Pod fail-open/避免滚动发布」为 break-glass 指引，并补设置/摘除/验证/风险 compose 与 k3s 两链）、`docs/design.md` §2.3 环境变量表（+ `design-md-ai-rollout.gate.test.ts` 的 `NEW_ENVS` 增项）+ **§7.1 新增「全站维护闸」段** + §11.2 注记块**新增**维护闸残余条目、`2026-12-26-emergency-kill-switch-design.md` §1.2 第 85 行/§7 边界表/§8 H2（标第九批已关闭/收窄；§10 历史审查记录不改）、`deviation-ledger.md` 紧急止血片注记。本 spec 与实现计划入库。 |

### 1.2 不做（并登记）

- 不新增配置键、协议字段/错误码、DB 迁移、新 Redis 键、新 pub/sub 频道、admin 功能/逻辑改动（仅同步 `admin/app.js` 两处机器人水位文案）、conformance 被测实现改动（仅同步受新口径影响的 slice-18/38/39 水位断言/夹具常量与注释）、机器人池/货币服务/业务服务改动；部署物料仅做 break-glass env 的空默认透传通道（不改其他编排语义）。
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
| **D3** | S1 | **令牌同步写出点**：`storage.saveSession` 成功写入后调用 `notifySessionTokens({userId, accessToken, refreshToken})`（经 `tab-sync` **全局活动控制器**：槽位挂在 `globalThis[Symbol.for('ftl.tab-sync.active')]`，模块重载/`vi.resetModules()` 后仍只有一个活动监听器，`startTabSync` 先关闭旧控制器，`stopTabSync` 关闭当前并清槽）；`broadcast` 模式 `postMessage`，`storage` 模式 no-op（写 localStorage 自身触发其他页签 `storage` 事件），`none` no-op。`startTabSync` 由 `stores/auth.ts` 模块加载时调用（绑定 `readSession`（经 `loadSession` 读 `{userId,accessToken,refreshToken}`）、`onTokens`、`onLogout`、`watchedKeys=[access,refresh,userId]`）；`test/setup.ts` 在 `afterEach` 调 `stopTabSync()` 防既有测试文件多次 `resetModules` 累积旧监听器。 | 单点覆盖登录（`applySession`）、REST/WS 刷新（`token-refresh.doRefresh`）、`saveSession` 直写；不新增 storage 键；auth 模块未加载（纯 storage 测试）时 no-op；全局槽解决测试隔离与跨模块重载双监听。 |
| **D4** | S1 | **接收端令牌采纳**：`auth.applyRemoteTokens({userId,accessToken,refreshToken})`：仅 `loggedIn === true` 且本地 `userId === msg.userId` 时更新 `accessToken`/`refreshToken`（原样传入，**含 refreshToken**；仅非字符串时归一为空串）/`clientConfig.token`（值相同 no-op）；未登录/异账号/已清场忽略（防幽灵会话/跨账号污染）；不 bump `sessionGeneration`、不改 `phone/nickname/mustChangePassword/page`、不写 storage。`storage` 模式读取 `loadSession()`：有效快照 ⇒ `applyRemoteTokens`（完整令牌对）；`null`（缺键/半截/解析失败/被清）⇒ 视为会话结束走 `onLogout`；只处理 `watchedKeys` 与 `key === null`（清空）；监听器用**微任务合并重读**（`queueMicrotask`，多键写入/多事件只读最终快照一次；浏览器 `storage` 事件本就在源写入任务完成后才派发，避免读到半截快照）。 | 只同步令牌（需求最小面）；不写 storage 避免回环/覆盖并发写；**残余**：同源不同账号并发登录共用单槽（后登录覆盖存储），本片只保证「异账号令牌不被直接采纳/用于登出」，不做多账号隔离；远端会话结束一律静默清场（revoked/banned 页签若无 WS 则无原因文案，属 UX 残余；有 WS 页签由服务端帧给出原因）。 |
| **D5** | S1 | **刷新采纳算法**：`doRefresh` 发起前记 `stored = loadSession()`、`submittedRefresh = stored.refreshToken`、`generation = sessionGeneration()`；`code 0` 成功路径保持（代数变 ⇒ `invalid`，否则写 `clientConfig.token` + `saveSession` ⇒ `rotated`）；确定拒绝（10002/10004/10005）路径：`checkAdopt()`：代数变 ⇒ 中止（`invalid`）；`latest = loadSession()` 为 null 或 `latest.userId !== stored.userId` ⇒ 不采纳；`latest.refreshToken` 非空且 `!== submittedRefresh` 且 `latest.accessToken` 非空 ⇒ `clientConfig.token = latest.accessToken` 并返回 `rotated`；首查未变且 `activeTabSyncMode() !== 'none'` 且 `invalidRecheckMs > 0` ⇒ `await delay(invalidRecheckMs)` 后再查一次（代数为准）；均不满足 ⇒ `invalid`。`invalidRecheckMs` 生产默认 `export const TAB_SYNC_INVALID_RECHECK_MS = 150`，可用 `export function __setTabSyncInvalidRecheckMsForTest(ms: number)` 覆盖，覆盖值存 `globalThis[Symbol.for('ftl.tab-sync.invalidRecheckMs')]` 全局槽（`vi.resetModules()` 后的新模块实例仍读到测试默认 0；未设时回落 150；照 `settlementRevealDelay` 成例：`test/setup.ts` 每用例默认置 0，现有测试零延迟；多页签窗口用例显式设置非 0 值并断言真实等待窗口内采纳/窗口外 invalid；另单测断言生产常量恰为 150）。不调用 `refreshTokens` 第二次、不写 storage、不更新 `refreshInFlight` 以外状态。 | 采纳 storage 现有结果而非再消费；150ms 覆盖并发轮换落地窗口（真失效最多多等 150ms；既有 `base-score-selection`/`history-records` 的 `flushPromises` 用例在测试默认 0 下不回归）；异账号/代数变/会话清空不采纳（幽灵会话保护）；`delay` 用 `setTimeout`；无 tab-sync（App/mp、auth 未加载）时零延迟保持原语义；直接 `rotateRefreshToken()` 不回填 store（分层纪律），store 回填由 `authedRequest` hook / `onTokensRenewed` / `renewHydratedSession` 承担。 |
| **D6** | S1 | **登出优先 storage 最新 tokens 与代数守卫**：`signOut` 开头记 `generation = sessionGeneration()`、`accountId = this.userId`，并**立即置 `silentEnded = true`**（在途期间竞态 `sessionEnded('登录状态已失效…')`/`clearLocalSession(message非空)` 被忽略，不写误导文案、不提前清场）；读 `stored = loadSession()`；仅当 `stored && accountId !== '' && stored.userId === accountId` 时同步 `this.accessToken/refreshToken/clientConfig.token` 并以其作为 `rest.logout` 参数，否则用 store 字段。首次 `rest.logout` 返回非 0 且 `!generation changed` 且 storage 已出现**同非空 accountId 的不同 `accessToken`**（非空）⇒ 用最新令牌再调 `rest.logout` **一次**（不循环）；失败时若 `generation === sessionGeneration()` 且 `this.loggedIn` 仍为真 ⇒ 直接写 `this.error = '退出登录时网络异常，本地账号已退出'`（中性文案；不依赖 clearLocalSession message）。await 后若 `generation !== sessionGeneration()`（已被远端/本地清场）直接返回（不重试、不再 `clearLocalSession`，避免清掉他页签新登录会话/广播）；否则 `clearLocalSession()`（幂等；`silentEnded` 已为 true，失败时的中性文案保留）。 | 关闭残余 (a)：B 已轮换并写 storage ⇒ A 登出直接用新 access（或失败后一次重登出）；不读异账号令牌（`accountId` 空不当通配）；`silentEnded` 提前置位关闭「在途 sessionEnded 覆盖登出」；保持 `rest.logout` R35 流程与单次 refresh 语义；代数守卫防「旧 signOut 迟到清掉新登录会话/同账号新会话二次登出」；网络异常/失败仍本地清干净。 |
| **D7** | S1 | **会话结束广播与静默远端清场（归属判定 + 静默标记）**：`clearLocalSession(message?, options?: { skipBroadcast?: boolean })` 先取 `stored = loadSession()`；`ownsSession = this.loggedIn \|\| (this.userId !== '' && stored !== null && stored.userId === this.userId)`（未登录且无本地归属的页签——如登录页新开页签——**不得**清共享存储/广播）；若 `this.silentEnded && message !== undefined && message !== ''` ⇒ 直接 return（不覆盖静默状态/不二次清场）；写 `message`（若有）；若 `message === ''` 置 `silentEnded = true`；执行清理时仅当 `ownsSession` 才 `clearSession()`（删共享键并 bump 代数）；清 `stopSessionHook?.()`、store/`clientConfig`、`navigate('login')`；若 `ownsSession && options?.skipBroadcast !== true` ⇒ `notifySessionLogout()`（`broadcast` 模式发 `logout`；`storage` 模式 no-op 由存储删除事件驱动；`none` no-op）。`auth.handleRemoteLogout()`：仅当 `ownsSession`（`loggedIn` 或本地 `userId` 非空且 storage 同账号）时 `silentEnded = true; clearLocalSession('', { skipBroadcast: true })`；否则直接返回（幂等）。`sessionEnded(message)`：`if (this.silentEnded && message !== '') return;` 否则 `clearLocalSession(message)`。`silentEnded` 在 `hydrate`/`applySession`/`enterAsDevUser` 重置为 false。远端消息触发的清场不广播（防回环）；`system.error{reason:'logout'}` 仍走 `onSessionKicked` → `auth.sessionEnded('')`（静默清场行为不变；其清场广播一次同步无 WS 页签）。 | 覆盖 signOut、10002/10005 本地清、被踢（revoked/banned/logout）、改密成功、远端消息各路径；`storage` 模式 `clearSession` 移除键触发他页签 `storage` 事件 ⇒ 同样清场；未登录页签登录失败（10005/11003）不再清/广播他人会话；幂等；静默清场/登出在途后迟到的 REST/request `sessionEnded('登录状态已失效…')` 不覆盖 `''`（同时保持既有 `clearLocalSession(message?)` 显式调用后 `sessionEnded(message)` 可写文案的测试语义）；不重复服务端请求。 |
| **D8** | S1 | **并发/竞态守卫**：`net/socket.ts#attemptSilentRenewal` 在 `await rotateRefreshToken()` 后立即 `if (this.destroyed) return;`（远端登出/本地清场销毁后不再 `socket.connect()`/改连接态/调 `onTokensRenewed`）；`stores/auth.ts#renewHydratedSession` 在 await 前记 `sessionGeneration()`，await 后若代数变直接 `return false`（不写「登录状态已失效」文案、不改已清 store）；`doRefresh` 成功后代数变仍返回 `invalid`（既有幽灵保护）；`signOut` 代数/账号守卫见 D6；`sessionEnded`/`clearLocalSession` 静默标记见 D7；远端登出不 bump 接收端代数（仅清场统一 bump 一次）。 | 关闭「广播与本地 signOut/在途 REST 10004 竞态出现误导文案/重复 connect」；保留既有 `rest-auth` 幽灵会话用例与 `session-revocation` 既有行为。 |
| **D9** | S1 | **不改协议/服务端/错误码/配置键**：`logout` 帧、`/api/auth/logout`、`session:revoked`、`CLIENT_ACTION`、`system.error` 枚举与文案零改动；`docs/client-protocol.md` 不改；`useGameSession.ts`/`net/session.ts` 的 `onSessionKicked` 分支不改。 | S1 纯客户端本地多页签一致性。 |
| **D10** | S2 | **水位派生与兼容（保留 fail-closed 配置依赖）**：`computeTop(gameType, variant, baseScore?)`：**先 `const levels = await this.configCache.baseScoreLevels(gameType, variant)`**（保持配置快照/档位表不可用即抛 10007 的既有 fail-closed 语义——冷启无快照不会按默认倍率真动池资金；`entryMultiplier` 默认值仅在快照存在/键缺时生效）；`baseScore !== undefined` 时校验 `Number.isInteger(baseScore) && baseScore > 0`（否则抛 `robot water top underivable (...)`），`top = baseScore × entryMultiplier(gameType, variant)`（**不使用 levels 的 max**）；`baseScore === undefined`（仅旧 outbox 条目重放）沿用 `max(levels) × entryMultiplier`；两条路径统一校验 `Number.isInteger(top) && top >= ROBOT_WATER_MIN_TOP(15)`，否则抛。`robotWaterLevels` 公式、`ROBOT_WATER_MIN_TOP`、`rr/rc:<botId>:<target>:<observed>`、池会计、指标、fail-open/抛错语义不变。**运营红线**：任一档位 `baseScore × entryMultiplier < 15` ⇒ 该档金币场 ensure 抛错（补机器人时无法开局）、afterSettle fail-open；默认种子最低 15×10=150 安全，文档/admin 文案写明。 | 低档房按本房水位；保留配置不可用 fail-closed（不放松资金路径）；旧 outbox TTL ≤1h 回退；校验失败响亮；不新增配置键。 |
| **D11** | S2 | **调用点透传**：`rooms.start.fillBots` 金币场 `ensureBots(botIds, gameType, variant, room.maxPlayers, room.baseScore)`；`settle.service.settleInner` 取 `room.baseScore` 传入所有 `finalize(...)` 调用，并把 `baseScore` 写入新 `SettleOutboxEntry`（字段 `baseScore?: number`，旧条目缺失可读）；`finalize` 把 `baseScore` 作为第 5 参传给 `robotHook.afterSettle(robotBalances, gameType, variant, playerCount, baseScore)`；outbox 重放取 `entry.baseScore`（缺失 ⇒ `undefined`）。`SettleRobotHook.afterSettle` 签名追加 `baseScore?: number`；`RobotFunding.afterSettle` 第 5 参追加 `baseScore?: number`；`RobotFunding.ensureBots` 第 5 参 `baseScore?: number`（追加在 `playerCount` 后以保持既有调用形状前缀），但**函数体内 `baseScore === undefined` 显式抛 `robot water top underivable (ensureBots requires room baseScore)`**（计入 ensure 失败指标/日志/抛错路径），生产/测试的 ensure 调用方一律显式传本房底分，不静默回退旧口径。 | 不改 `robot.*`/货币 RPC；旧条目 JSON 解码容忍缺字段；新条目记录本房底分（TTL 1h 内重放同水位）；漏传 ensure baseScore 响亮失败；调用点断言同步更新不弱化。 |
| **D12** | S2 | **ensure 开局前回收**：`ensureBots` 每座 `exists && balance > recallLine` ⇒ `applyFunding('recall', botId, target, balance, ...)`（actionId `rc:...`，池→机器人反向；`replayed` 不重复计）；否则 `balance >= refillLine` 跳过；否则 `refill`。回收失败按既有「apply 失败 ⇒ ensure 抛」；回收后不再补给（`target > refillLine`）。`afterSettle` 保持 `< refillLine` 补 / `> recallLine` 回收 / 带内不动。**残余登记**：确定性锚 `rc:<botId>:<target>:<observed>` 在同 bot 之后恰好回到同一 `observed` 时会被 currency-service 视为 replayed（钱不动，applyFunding 记 replayed 日志），ensure 仍继续（不重复请求）；该窗口有界且可经 `currency_ops` 对账，不在本片改锚。 | 避免机器人带高档余额进低档房；与 `afterSettle` 同锚/同方向/同指标；不新增配置或定时任务。 |
| **D13** | S3 | **break-glass 语义与变量名**：环境变量名 `SITE_MAINTENANCE_FAIL_CLOSED`；严格解析 `parseBreakGlassEnv(raw)`：`raw == null || raw === ''` ⇒ `{enabled:false, invalid:false}`；`raw.trim().toLowerCase() ∈ {'1','true'}` ⇒ `{enabled:true, invalid:false}`；其余（含纯空白/`'0'`/`'false'`/`'on'`/`'yes'`/`'2'`/大小写混合以外的非法串）⇒ `{enabled:false, invalid:true}`。`maintenanceEnabled()`：`snap = cache.snapshotOrNull()`；`snap !== null` ⇒ `snap['site.maintenanceEnabled']?.value === true`（快照优先，完全忽略 env）；`snap === null` ⇒ `enabled ? true : false`。 | 关闭 H2（维护开 × 冷启快照 null）；恢复自动；不引入 force-on 永久锁死；不改 last-good 语义；严格白名单避免拼写误触。 |
| **D14** | S3 | **日志与可观测**：`SiteGateService` 构造时读一次 `process.env.SITE_MAINTENANCE_FAIL_CLOSED`：`invalid` ⇒ `logger.warn('SITE_MAINTENANCE_FAIL_CLOSED ignored: value is not one of 1|true (break-glass disabled)')`（不回显原始值）；`enabled` ⇒ `logger.warn('site maintenance break-glass enabled: SITE_MAINTENANCE_FAIL_CLOSED=on (blocks only while config snapshot is unavailable)')`；未设/`''` 不记。`maintenanceEnabled()` 在「快照 null 且 enabled」时记状态 warn `site maintenance break-glass active: config snapshot unavailable — blocking (SITE_MAINTENANCE_FAIL_CLOSED)`，限频 5s（实例字段 `lastBreakGlassWarnAt = -Infinity`（或 `number \| null` 以上首次必打不受 `Date.now()` 初始值影响），用 `Date.now()`）；有快照时不打该 warn。既有中间件/网关的 `maintenance_blocked_total{transport}` 计数、5s 限频 blocked warn、健康/告警不变。 | 日志不含密钥/原始 env 值；限频防洪水；启动/状态可辨识 break-glass 生效；首次必打；不新增指标满足「指标/探针不回归」。 |
| **D15** | S3 | **统一入口与豁免不变**：HTTP `MaintenanceMiddleware`、WS 握手 `ProxyGateway.handleConnectionInner`、既有连接入局消息拦截均只调 `siteGate.maintenanceEnabled()`（不改调用点/顺序/豁免/帧/错误码/计数）；`public-paths.ts` 豁免（admin/health/health live/config/config boot）不变；`/api/health/live` 探针不受影响；Redis/配置拉取失败保留 last-good 快照语义不变（`ConfigCacheService` 不改）。 | 一处判定，三处执法统一；避免分叉。 |
| **D16** | S3 | **部署通道与文档运维**：`docker-compose.yml` api-gateway `environment` 增 `- SITE_MAINTENANCE_FAIL_CLOSED=${SITE_MAINTENANCE_FAIL_CLOSED:-}`（空默认透传，⚙️13 纪律）；`k8s/base/configmap.yaml` 增 `SITE_MAINTENANCE_FAIL_CLOSED: ""`（默认关）；`k8s/base/api-gateway.yaml` 增 `configMapKeyRef { name: ftl-config, key: SITE_MAINTENANCE_FAIL_CLOSED, optional: true }`；`node scripts/verify-k8s-manifests.mjs` 必须通过。`docs/ops/emergency-playbook.md` 维护 SOP 增 break-glass 小节（何时设/两链怎么设与重建或 patch+rollout restart/怎么验证 `docker compose config`/`docker inspect`/`kubectl get cm`+新 Pod 日志/何时摘除/风险：非维护期误设 + 冷启不可达会拦流量；只作用于 api-gateway；仍非安全边界；边缘直出面不覆盖；`deploy-k3s.sh` 重放会回到空默认）；`docs/design.md` §2.3 环境变量表补 `SITE_MAINTENANCE_FAIL_CLOSED` 行（并登记 `packages/shared/test/design-md-ai-rollout.gate.test.ts` 的 `NEW_ENVS` 增项）、**§7.1 新增「全站维护闸（紧急止血）」段**（现状无该段：HTTP/WS/入局/豁免/last-good/break-glass/残余/日志）、§11 残余注记更新；紧急止血 spec §1.2（第 85 行「不做 break-glass」）、§7 边界表、§8 H2（第 287 行）与风险总表（第 318 行）标为**第九批已关闭/收窄**（保留历史）；台账紧急止血片「后续 2」更新；`docs/ops/first-deploy.md` 环境变量/部署段补简注或引用 playbook。 | 文档与实现一致；SOP 在 compose 与 k3s 两链可执行；保留历史记录。 |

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
  win?: TabSyncWindow | null; // 缺省 typeof window !== 'undefined' ? window : undefined；显式 null ⇒ 无 window（none）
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
// 全局活动控制器（槽位挂 globalThis[Symbol.for('ftl.tab-sync.active')]；auth 模块 start）：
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
  4. `typeof win.addEventListener === 'function' && typeof win.removeEventListener === 'function'` ⇒ `'storage'`（监听 `storage`：忽略非 watchedKeys 且非 `null` 的 key；用 `queueMicrotask` 合并同一轮多个事件（`pending` 标志），微任务里 try `handlers.readSession()` 得快照（快照来自 `loadSession()`：`{userId, accessToken, refreshToken}`）；快照有非空 userId/accessToken ⇒ `onTokens(snapshot)`（**refreshToken 原样传字符串，允许空串，不归一为空串**；若 readSession 未给字符串按 `''` 归一）；否则 `onLogout()`）。
  5. 否则 `'none'`。
- `broadcastTokens`：`if closed/mode!=='broadcast' return`; payload `{channel, v, type:'tokens', userId, accessToken, refreshToken}`；要求 userId/accessToken 非空，否则不发；`try { channel.postMessage(payload) } catch {}`。
- `broadcastLogout`：`mode==='broadcast'` 时 `try postMessage({channel,v,type:'logout'}) catch {}`；其余模式 no-op。
- `parseTabSyncMessage` 严格见 D2；接受 `data` 为对象；`type:'tokens'` 要求 userId/accessToken 为非空 string、refreshToken 为 string（**非字符串/缺失即返回 null，不归一**）；返回只含规范化字段对象；`type:'logout'` 返回 `{type:'logout'}`。
- `close()`：置 closed、清 pending、`channel.onmessage = null; channel.close()` 或 `win.removeEventListener('storage', listener)`；幂等；关闭后收到消息忽略。
- `startTabSync`：先 `stopTabSync()`（关闭全局槽里的旧控制器），再 `active = createTabSync(handlers)` 并写回全局槽；`stopTabSync` 关闭全局槽控制器并清槽（任何模块实例调用都作用于同一活动控制器）；`notifySessionTokens/Logout`：取全局槽 `active?.broadcast...`（try/catch 吞错）。
- 测试可注入 `platform`/`win`（fakes）；生产由 auth 模块调用 `startTabSync` 用默认真实能力。

#### 3.1.2 `net/storage.ts`

- `saveSession`：在 try 内、六个键写完之后调用 `notifySessionTokens({userId, accessToken, refreshToken})`（值先归一为字符串：`session.userId`/`session.accessToken`/`session.refreshToken` 假定 string；`refreshToken` 空串允许；若 `!userId || !accessToken` 由 tab-sync 过滤不发）。不新增键；`clearSession` 不改（广播在 auth store 层，避免 storage 测试/工具调用误发）。
- 注释更新：跨页签同步出口。

#### 3.1.3 `net/token-refresh.ts`

- 新增常量/测试钩子（覆盖值存 `globalThis[Symbol.for('ftl.tab-sync.invalidRecheckMs')]` 全局槽 ⇒ `vi.resetModules()` 后新模块实例仍读到测试默认 0；未设时回落 150）：
  ```ts
  export const TAB_SYNC_INVALID_RECHECK_MS = 150;
  const RECHECK_SLOT = Symbol.for('ftl.tab-sync.invalidRecheckMs');
  function readInvalidRecheckMs(): number {
    const v = (globalThis as unknown as Record<symbol, unknown>)[RECHECK_SLOT];
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : TAB_SYNC_INVALID_RECHECK_MS;
  }
  /** 测试钩子（照 settlementRevealDelay 成例；test/setup.ts 每用例默认置 0，窗口用例显式设非 0）。 */
  export function __setTabSyncInvalidRecheckMsForTest(ms: number): void {
    (globalThis as unknown as Record<symbol, unknown>)[RECHECK_SLOT] =
      Number.isFinite(ms) && ms > 0 ? ms : 0;
  }
  /** 仅测试：读取当前生效值（验证未设槽回落生产默认 150）。 */
  export function __getTabSyncInvalidRecheckMsForTest(): number {
    return readInvalidRecheckMs();
  }
  ```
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
    if (adopted === 'unchanged' && activeTabSyncMode() !== 'none' && invalidRecheckMs > 0) {
      await delay(invalidRecheckMs);
      adopted = adoptLatestStoredRotation(stored, submittedRefresh, generation);
    }
    if (adopted === 'adopted') return 'rotated';
    return 'invalid';
    ```
  - 其余 ⇒ `'unavailable'`。
- `refreshInFlight` 单飞逻辑不变（`joinOrStart`）。
- 头注补：跨页签采纳、150ms 窗口（测试可调）、代数守卫、依赖 `tab-sync.activeTabSyncMode`（net 层内部，无 store import）；直接 `rotateRefreshToken` 不回填 store。
- `test/setup.ts`：`beforeEach` 加 `__setTabSyncInvalidRecheckMsForTest(0)`，`afterEach` 加 `stopTabSync()`（清理 storage 监听/通道，防 `resetModules` 累积）。

#### 3.1.4 `stores/auth.ts`

- import `startTabSync`/`notifySessionLogout`/类型 from `../net/tab-sync`、`sessionGeneration` from storage、`STORAGE_KEYS` from storage。
- state 增 `silentEnded: false as boolean`（不持久化；`hydrate`/`applySession`/`enterAsDevUser` 重置 false）。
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
  （`startTabSync` 顶层全局槽见 §3.1.1；`test/setup.ts` `afterEach` 调 `stopTabSync`。）
- actions：
  - `applyRemoteTokens(token: { userId; accessToken; refreshToken })`（pinia action）：若 `!this.loggedIn` 或 `this.userId === ''` 或 `this.userId !== token.userId` ⇒ return；若两 token 相同 ⇒ return；写 `this.accessToken = token.accessToken; this.refreshToken = token.refreshToken; clientConfig.token = token.accessToken;`（`refreshToken` 原样接收，可为空串；不改 storage/其他字段/代数）。
  - `handleRemoteLogout()`：
    ```ts
    const stored = loadSession();
    const ownsSession = this.loggedIn || (this.userId !== '' && stored !== null && stored.userId === this.userId);
    if (!ownsSession) return;
    this.silentEnded = true;
    this.clearLocalSession('', { skipBroadcast: true });
    ```
  - `clearLocalSession(message?: string, options?: { skipBroadcast?: boolean })`：
    ```ts
    const stored = loadSession();
    const ownsSession =
      this.loggedIn || (this.userId !== '' && stored !== null && stored.userId === this.userId);
    if (this.silentEnded && message !== undefined && message !== '') {
      // 静默清场后迟到的错误码/提示不得覆盖（广播/登出/踢线竞态）
      return;
    }
    if (message !== undefined) this.error = message;
    if (message === '') this.silentEnded = true;
    stopSessionHook?.();
    if (ownsSession) clearSession();
    ...store/clientConfig 清零（accessToken/refreshToken/userId/nickname/phone/mustChangePassword/token=''、loggedIn=false）...
    this.navigate('login');
    if (ownsSession && options?.skipBroadcast !== true) {
      notifySessionLogout();
    }
    ```
    说明：未登录且 storage 非本人（如新开登录页签而另一页签在线）⇒ `ownsSession=false`：不清共享存储、不广播、只清本 store/回登录页；`clearSession()` 在 `ownsSession` 时调用（bump 代数）；远端触发 `skipBroadcast` 不回播；`storage` 模式 notify no-op；`silentEnded` 后的非空 message 被忽略（保留既有：普通 `clearLocalSession()` 未置 silentEnded，后续 `sessionEnded(message)` 仍可写文案）。
  - `sessionEnded(message: string)`：`if (this.silentEnded && message !== '') return; this.clearLocalSession(message);`（`message === ''` 时 clearLocalSession 置 silentEnded）。
  - `renewHydratedSession()`：await 前记 `const generation = sessionGeneration();`；await 后 `if (generation !== sessionGeneration()) return false;` 再 switch。
  - `signOut()`：
    ```ts
    const generation = sessionGeneration();
    const accountId = this.userId;
    this.silentEnded = true;
    this.error = '';
    const stored = loadSession();
    const sameUser = stored !== null && accountId !== '' && stored.userId === accountId;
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
        if (res.code !== 0 && generation === sessionGeneration()) {
          const latest = loadSession();
          if (
            latest &&
            accountId !== '' &&
            latest.userId === accountId &&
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
    // 已由远端/踢线/并发清场（代数变）：不再读写 storage、不清场、不广播、不写文案
    if (generation !== sessionGeneration()) return;
    if (failed && this.loggedIn) {
      this.error = '退出登录时网络异常，本地账号已退出';
    }
    this.clearLocalSession();
    ```
    注：`silentEnded = true` 在**开头**置位 ⇒ 登出在途期间到达的 `sessionEnded('登录状态已失效…')`/`clearLocalSession(非空)` 被忽略（不写误导文案、不提前清场/不广播）；catch 里若第二次 `rest.logout` throw 也捕获并 reportError（异常进 reporter）；`failed` 在代数学变时不写文案；普通失败（`failed`）直接写中性文案再 `clearLocalSession()`（保留该文案；`silentEnded` 已置位不影响无参 clear）。
- 现有 `onSessionKicked` logout 仍 `auth.sessionEnded('')` → `clearLocalSession('')`（设 `silentEnded`、广播一次、静默）。

#### 3.1.5 `net/socket.ts`

- `attemptSilentRenewal`：`const result = await rotateRefreshToken().catch(...)` 之后加 `if (this.destroyed) return;`（在 `switch (result)` 之前）。其余不变。

### 3.2 S2 room-service

#### 3.2.1 `currency/robot-funding.ts`

- 常量/类型不变；`RobotBalanceAfter` 不变。
- `ensureBots(botIds, gameType = DEFAULT_GAME_TYPE, variant?, playerCount?, baseScore?)`：
  ```ts
  if (botIds.length === 0) return;
  try {
    if (baseScore === undefined) {
      throw new Error('robot water top underivable (ensureBots requires room baseScore)');
    }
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
  } catch (err) { ...既有指标/日志/throw... }
  ```
  （缺 `baseScore` 在 try 内抛 ⇒ 计入失败指标 + ERROR + 上抛；`currency.get` 与资金动作不执行。）
- `afterSettle(balances, gameType = DEFAULT_GAME_TYPE, variant?, playerCount?, baseScore?)`：`top = await this.computeTop(gameType, variant, baseScore)`；其余不变（`baseScore` 可 `undefined`，仅旧 outbox 条目）。
- `computeTop(gameType = DEFAULT_GAME_TYPE, variant?, baseScore?)`：
  ```ts
  // 始终先读档位表：保留「配置快照/档位表不可用 ⇒ 抛 10007」的既有 fail-closed 语义
  // （冷启无快照时不得按默认倍率真动池资金）；新口径只用本房 baseScore，不再取 max。
  const levels = await this.configCache.baseScoreLevels(gameType, variant);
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
  （`baseScore === undefined` 仅旧 outbox 条目回退；ensure 调用方一律传且函数内校验必填。注释更新口径、fail-closed 原因与运营红线：任一档 baseScore × 倍率 < 15 ⇒ 该档无法补机器人开局。）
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
  private lastBreakGlassWarnAt = Number.NEGATIVE_INFINITY;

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

- 注：`MAINTENANCE_WARN_INTERVAL_MS` 已由 `maintenance.middleware.ts` 导入；保持导出名与值。服务构造在 DI 容器启动时执行一次（启动 warn 只一次/进程）；测试直驱每个实例独立（env 必须在构造前设置，测试 `try/finally` 还原 `process.env`，Logger sink 用后还原）。`lastBreakGlassWarnAt = -Infinity` 保证 `Date.now()` 被模拟为 0 时首条状态 warn 仍必打。
- 若 `process.env[BREAK_GLASS_ENV]` 为 `undefined` → `{enabled:false, invalid:false}`（无日志）。
- `SiteGateService` 其他调用点（`maintenance.middleware.ts`、`proxy.gateway.ts`）**不改**；`public-paths.ts`/metrics 不改。
- 部署通道（D16）：`docker-compose.yml` api-gateway env 增空默认透传行；`k8s/base/configmap.yaml` 增空默认键；`k8s/base/api-gateway.yaml` 以 `configMapKeyRef(optional: true)` 注入；`node scripts/verify-k8s-manifests.mjs` 通过。

---

## 4. 测试判据

### 4.1 S1 client

测试环境约定（计划审查订正）：`test/setup.ts` 在加载时 `delete (globalThis as { BroadcastChannel?: unknown }).BroadcastChannel`（jsdom 下 `window === globalThis`，删掉 Node 泄漏的 BC 避免既有测试启动真实 BC/阻止进程退出并使默认落 `storage` 模式），`afterEach` 调 `stopTabSync()`；T3 起 `beforeEach` 调 `__setTabSyncInvalidRecheckMsForTest(0)`（覆盖值存 globalThis Symbol 槽，抗 `vi.resetModules()`）。多页签集成测试**不得静态 import `src/**`**（auth/config/storage/rest/token-refresh/session 全部在 `vi.resetModules()` 后动态 import 并复用同一组实例），fake `window.BroadcastChannel` 在 import auth 之前以 `vi.stubGlobal('BroadcastChannel', FakeBC)` 安装（用例后 `vi.unstubAllGlobals()` 还原；必要时保存/恢复原值），并 `stopTabSync()` + `vi.resetModules()` 清理；`installUniStub({platform:'app'|'mp-weixin'})` 的用例结束后须 `installUniStub()` 恢复默认 `'web'`；storage 事件派发前须完成全部相关存储键写入（模拟真实浏览器的任务级原子写入），并等待微任务（`await Promise.resolve()` 两次 / 下一 tick）让 `queueMicrotask` 合并重读生效；`StorageEvent` 在 jsdom 25 存在（`new StorageEvent('storage',{key})` + `window.dispatchEvent` 或直接调用记录到的监听器均可）。

- `test/tab-sync.test.ts`（新）：
  - `parseTabSyncMessage`：合法 tokens（含 refreshToken `''`）/logout；非法：`null`/字符串/数组/{}、错 `channel`、错 `v`、未知 type、tokens 缺/空/非串 userId、缺/空/非串 accessToken、非串 refreshToken；logout 额外字段忽略/不抛；返回对象只含规范化字段（refreshToken 非串归一 `''`）。
  - 能力模式：`platform:'browser'` + fake window BC ⇒ broadcast；browser 无 BC + add/removeEventListener ⇒ storage；`platform:'mp-weixin'`/`'app'`（即使有 BC）⇒ none；无 window ⇒ none；`platform()` 抛错 ⇒ none；BC 构造抛错 ⇒ 回落 storage。
  - broadcast 模式：两个控制器共享假 BC 总线（sender 不收自己消息）⇒ A.broadcastTokens 到达 B.onTokens（逐字段相等，含 refreshToken）；A.broadcastLogout 到达 B.onLogout；B 收到后不回发；非法消息被忽略；postMessage 抛错不外泄；close 后不投递且 close 幂等；空 userId/accessToken 不发送。
  - storage 模式：fake window（EventTarget 风格）注入，`readSession` 返回受控快照；派发 `storage` event(key=access) 且会话有效 ⇒（等微任务）onTokens 收到**完整令牌对（accessToken 与 refreshToken 原值）**；同轮多个事件只触发一次重读（合并）；key 非 watchedKeys 忽略；key=null 触发读取；`readSession()` 返回 null（损坏/清空）⇒ onLogout；`readSession` 抛错 ⇒ onLogout 且不抛；close 后 removeEventListener 被调、后续事件/微任务不触发；broadcastTokens/Logout 在 storage 模式无副作用。
  - 模块级 `startTabSync/stopTabSync/notifySessionTokens/notifySessionLogout/activeTabSyncMode`：未启动时 notify no-op、mode none；启动后转发到控制器；重复 start 关闭旧控制器；stop 后恢复 none/no-op；**模拟模块重载**（globalThis 槽共享）新 start 关闭旧控制器只剩一个 listener。
- `test/multi-tab-session.test.ts`（新，集成；fake `window.BroadcastChannel` 总线 + Pinia + uni stub + FakeSocket）：
  - **令牌同步接收**：hydrate u1/a1/r1；捕获模块创建的 fake BC 实例并投递 `tokens` 消息（u1/a2/r2）⇒ store `accessToken=a2`、`refreshToken=r2`、`clientConfig.token=a2`；无 fetch；同值重复消息 no-op；异 userId 忽略；`loggedIn=false` 时忽略（幽灵保护）；不修改 `userId`/`phone`/`nickname`/`mustChangePassword`/`page`。
  - **令牌同步写出**：登录 `signIn` 成功、`rotateRefreshToken`（REST 401 路径）成功、WS 10004 静默续期成功（createGameSession/fake socket）后 fake BC 收到 `tokens` 消息（频道/版本/字段含完整令牌对）；sender 自己 store 正确更新（既有断言保持）。
  - **远端登出清场**：hydrate + `startGameSession`（FakeSocket connected）+ fetch spy；投递 `logout` 消息 ⇒ `loggedIn=false`、`page='login'`、`error=''`、`loadSession()===null`、`clientConfig.token=''`、`currentSession.value===null`、socket.destroyed、`store.roomCode/matching` 复位；fetch 零新增、socket.connect 零新增、无 `game.reconnect`；重复投递幂等；模块不回发 logout（发送计数不增）；未登录且不拥有本地会话的页签收到 logout 消息/未登录页签 `clearLocalSession` 不清共享存储、不广播、不清他页签会话。
  - **本地清场广播**：`signOut`（成功/失败）后 fake BC 收到恰一条 logout（含 10002/10005 BACK_TO_LOBBY 清场、`system.error{reason:'logout'}` 静默清场同样广播一次且 error 仍为 `''`）；远端触发的清场不再广播；无活动会话时 clear 不广播；普通 `clearLocalSession()` 后 `sessionEnded(message)` 仍能写文案（既有测试语义），静默清场（`sessionEnded('')`/`handleRemoteLogout`/signOut）后迟到 `sessionEnded('登录状态已失效，请重新登录')` 被忽略（`error` 保持 `''`）。
  - **storage 回退**：`window.BroadcastChannel` 置 undefined 后重新 import，hydrate u1/a1/r1；写 uni 存储为 a2/r2 并派发 storage 事件（等微任务）⇒ store/clientConfig 更新为 a2/r2（refreshToken 不丢）；清存储（移除会话键）并派发 ⇒ 静默清场（WS 销毁、error ''、无 fetch/connect）；旧格式（仅 access/refresh/userId 三键）⇒ tokens 同步成功（refreshToken 保留）；损坏/半截存储（缺 userId 等）⇒ 视为会话结束静默清场不抛错；App/mp-weixin 平台（`installUniStub({platform:'app'})`/`mp-weixin`）⇒ fake BC 不被构造、storage 事件不改变 store、signOut 仍本地清干净、不抛错；**跨账号写入**：A(u1) 已登录时模拟另一页签写入 u2 的完整会话并派发事件 ⇒ A 不采纳 u2 令牌（access/refresh 保持 u1）；模拟半截写入（先只改 access）不派发/或派发后合并重读最终完整态 ⇒ 不采纳 u2 access。
  - **刷新采纳**：`authedRequest` 401 → refresh 用 r1 挂起；挂起期间另一页签写入 storage a2/r2（同 userId）→ refresh 返回 10004 ⇒ 仅一次 refresh 请求、`clientConfig.token=a2`、store 同步 a2/r2、原请求以 `Bearer a2` 重放成功、无「登录状态已失效」、storage 仍 a2/r2；直接 `rotateRefreshToken()` 同场景返回 `rotated`（**不断言 store 已同步**——分层纪律）；`renewHydratedSession` 同场景返回 true 并回填 store；双并发 401 单飞仍只一次 refresh（采纳后两者均重放）。
  - **刷新采纳的窗口**：`__setTabSyncInvalidRecheckMsForTest(60)`（真实计时，确定性顺序：refresh mock 返回 10004 前安排 `setTimeout(() => saveSession(a2,r2), 5)`，微任务恢复后首查仍 r1、5ms 写 storage、60ms 二次查采纳 ⇒ 返回 `'rotated'` 且 `clientConfig.token==='a2'`）；窗口外：recheck=20ms、写 storage 安排 60ms 后 ⇒ 返回 `'invalid'`（首查/二次查均未变）；断言 `TAB_SYNC_INVALID_RECHECK_MS === 150`；`delete globalThis[Symbol.for('ftl.tab-sync.invalidRecheckMs')]` 后 `__getTabSyncInvalidRecheckMsForTest()` 返回 150（随后 setup beforeEach 恢复 0）；测试默认 0 下真失效无延迟（不排定时器/即时完成，既有 `flushPromises` 用例保持绿）。
  - **刷新采纳守卫**：10004 前 `clearSession()`（代数变）且 storage 出现别组令牌 ⇒ 不采纳（`clientConfig.token` 不被设成新 tokens，返回 invalid；无幽灵会话）；storage 最新 userId 不同 ⇒ 不采纳；storage latest refresh 与提交相同 ⇒ 不采纳（真失效）；无 tab-sync（`none` 模式/未 start）且 10004 ⇒ 立即 invalid（不 `setTimeout`）。
  - **signOut 用 storage 最新与守卫**：hydrate 后模拟他页签轮换写 storage（store 仍旧 a1/r1）⇒ `signOut` 请求 `Authorization: Bearer a2` 且 body `refreshToken:'r2'`（一次成功）；竞态：首次 logout 回 10004/失败且 storage 在此期间变为 a2/r2 ⇒ 第二次 logout 用 a2/r2 成功（至多两次 logout，不循环）；storage 为异 userId 或 `accountId===''` ⇒ 不采纳他账号令牌（用 store 旧令牌）；**H1 竞态（须能判别代数守卫）**：signOut 在途期间远端 logout 清场（代数变）后写入**同账号 u1** 的新会话 a3/r3 ⇒ 旧 signOut resolve 后**不发起第二次 logout**（requests 数不变）、不重新清场/不广播、error 不变（若无代数守卫会因 `generation===sessionGeneration` 重试并清掉新会话 ⇒ 红）；另用 u2 新会话用例断言不清他账号（账号隔离）；失败后本地清理/中性文案既有断言保持。
  - **竞态**：`signOut` 在途收到远端 logout 消息 ⇒ 本地先静默清场（error ''、WS 销毁），signOut resolve 后 error 仍 `''`、不重复 logout fetch（总数 1）、无 reconnect；`signOut` 在途收到消费点 `auth.sessionEnded('登录状态已失效，请重新登录')` ⇒ 被开头 `silentEnded` 忽略（error 仍 `''`，不提前清场/不广播），signOut 释放后仍正常完成（成功 error '' / 失败中性文案，不出现「登录状态已失效」）；`renewHydratedSession` 在途（refresh 挂起）发生远端 logout ⇒ 清场后 refresh 返回成功/失败 ⇒ 返回 false 且 `error===''`；**renewHydratedSession 代数守卫独立判别**：refresh 挂起期间直接 `clearSession()`（不置 silentEnded）后返回 10004/成功 ⇒ 返回 false 且 `auth.error===''`（无 generation 守卫会写「登录状态已失效」⇒ 红）；**在途 REST/authedRequest 10004 × 远端 logout**：refresh 挂起/返回 10004 后消费点调 `auth.sessionEnded('登录状态已失效，请重新登录')` ⇒ `error` 仍 `''`（silentEnded 守卫）；`socket.attemptSilentRenewal` 在途 destruction（停止 WS/远端清场）后 rotate 返回 ⇒ 不调 `socket.connect()`、不更新连接相位、不调 `onTokensRenewed`。
  - 既有测试保持绿与迁移：`connection-silent-renew.test.ts`、`auth-flow.test.ts`、`rest-auth.test.ts`（**幽灵会话用例 `saveSession` 后补 `auth.hydrate()`**，使 `clearLocalSession` 归属判定成立；`/auth/logout` 兜底 mock 已返回 code 0，其余断言不变）、`session-revocation.test.ts`、`storage.test.ts`、`account-security.test.ts`、`auth-ui-wiring.test.ts`、`base-score-selection.test.ts`（10004 + refresh 10004 + `flushPromises`）、`history-records.test.ts`（同形态）、`lobby-ux.test.ts`、`game-store-session-reset.test.ts`、`page-stack.test.ts`、`user-profile.test.ts`、`source-boundary.test.ts`、`uni-api-access.test.ts`（新文件不得引入禁止依赖/直接 `uni.*` 写法；`window`/`BroadcastChannel` 属浏览器 API，不触 `uni` 规则）。

### 4.2 S2 room-service

- `test/currency/robot-funding.test.ts`：
  - 既有用例按新签名更新（**逐用例 baseScore 矩阵**，不得统一填 1200）：
    - 默认档位（max=1200、倍率 10、期望 top=12000）的既有 `ensureBots`/`afterSettle` 用例（缺失/观测/达线/高水位/幂等/失败/14001/确定性锚等）：补第 5 参 `1200`，其余断言逐字保留；
    - `top < 15`（现 `baseScoreLevels` mock `[{baseScore:1}]`）：改写为 `ensureBots([BOT], 'doudizhu', undefined, undefined, 1)`（倍率 10 ⇒ top=10）断言 `/must be an integer ≥ 15/`；
    - 「paodekuai 与 doudizhu 各自算 top」（现期望 pdk top=15×20=300、ddz top=1200×10=12000）：分别传 `baseScore=15`（pdk）与 `baseScore=1200`（ddz）；
    - B4 变体档位×倍率用例（现期望 xlch max80×10=800、xzdd max10×25=250）：xlch 传 `baseScore=80`、xzdd 传 `baseScore=10`（`baseScoreLevels` 仍被调用，见下），断言 `entryMultiplier(gameType, variant)` 与 target；
    - **T19/B4 判别力补强（必做）**：T19（xlch 倍率 30）与 B4（xlch/xzdd）用例把 `configCache.baseScoreLevels` mock 为返回**更高 max**（如 1200/480）而传入低 baseScore（如 15/80），断言 target 按**传入 baseScore × 倍率**而非 max levels（旧 max 实现会得不同 top ⇒ 红；仅传与 max 同值不算判别测试）；标题/注释中「max(baseScoreLevels)」措辞同步；
    - `computeTop` **仍调用 `baseScoreLevels`** 保留配置 fail-closed（「baseScoreLevels 抛 ⇒ ensure 抛 + 指标、afterSettle fail-open + 指标」在传 baseScore 与不传两路都保持）；新增「baseScore 非正整数（0/-1/1.5/NaN）⇒ 抛 top underivable」「`baseScore=1`+倍率10 ⇒ 抛 must be an integer ≥ 15」「无 baseScore 且 levels 为空 ⇒ 抛」「**ensureBots 缺 baseScore（不传或 `undefined`）⇒ 抛 `ensureBots requires room baseScore` + 指标 + 未调 currency.get/apply**」「旧 outbox 兼容路径（afterSettle 无 baseScore）沿用 max levels（levels `[{baseScore:1200}]`）且 levels 抛时 fail-open」。
  - 新增**低档房**：baseScore=15、倍率10 ⇒ top=150，LEVELS 按 150 派生；补足观测 0/低于补给线 ⇒ rr 目标为低档 target；`top` 随本房底分而不是 max 档（与 max levels 1200 结果不同，判别值）；`afterSettle` 同 baseScore 得同一套低档水位（rl/recall），低于补/高于回收/带内不动。
  - 新增**ensure 开局前回收**：`exists && balance > recallLine` ⇒ 仅一次 `rc:<bot>:<target>:<observed>`，entries `[bot -x, pool +x]`、ownerType robot、source `robot_pool`、`topup{recall}+1`、`ensure_failed` 不变、不再追加 refill（apply 恰一次）；边界 `balance === recallLine` ⇒ 不回收（若 `< refillLine` 则 rr、若 ≥ refillLine 跳过；recallLine > target > refillLine 所以 ≥ refillLine 跳过）；混合批次（高于回收线 / 缺失 / 达标 / 低水位）⇒ 各自动作且顺序按入参（回收只对该座）；回收 apply 失败/14001 ⇒ ensure 抛 + 指标 + 日志（与既有 refill 失败同族）；`replayed=true` ⇒ 不重复计 `topup{recall}`；`exists=false` 即使 balance 字段巨大仍按 0 观测（不回收）。回收 actionId 与 afterSettle 同构（同 bot/target/observed ⇒ 同 `rc:` id）。
  - 新增**面积覆盖**：ddz/pdk/mahjong（xlch/xzdd 等）经 `ensureBots`/`afterSettle` 分别传不同 baseScore 与变体倍率 → target/actionId 不同；`playerCount` 2/3/4（pdk 2/4、ddz 3、mahjong 4）透传到 `currency.apply`（`playerCount` 字段不变）；同一 bot 不同房间底分（如 15 vs 1200）目标不同（actionId 含 target ⇒ 不同锚），记录「同一 bot 仅绑定一房」前提（不新增跨房锁）。
- `test/currency/settle-failure.test.ts`、`settle-outbox.test.ts`、`settle-pdk.test.ts`：
  - `settle-failure.test.ts` / `settle-pdk.test.ts`（进程内路径，房间 fixture goldRoom/pdkRoom baseScore=15、mjRoom baseScore=1）：既有 `afterSettle` 断言更新为 5 参（第 5 参 = 房间 baseScore）；入箱条目 `toEqual` 更新为含 `baseScore: 15`（新条目持久化本房底分）。
  - `settle-outbox.test.ts`：`settleEntry()` 手工构造并在 `seedSettle` 中的是**旧条目语义**（无 `baseScore`）⇒ 既有 `afterSettle` 断言更新为 5 参且第 5 参为 `undefined`（不得写 mjRoom 1）；新增用例（**可执行细节**）：① `seedSettle(h, settleEntry({ baseScore: 80 }))`（旧条目 helper + 显式 baseScore）重放 ⇒ afterSettle 第 5 参 80；② 往返用例：`h.currency.get.mockResolvedValue(balancesFor())`、`h.currency.apply.mockRejectedValue(new CurrencyServiceError(ErrCode.UPSTREAM_UNAVAILABLE,'down'))`、`vi.useFakeTimers()` → `const p = h.svc.settle(validInput()); await vi.advanceTimersByTimeAsync(2_000); await p; vi.useRealTimers();` 读 outbox JSON 断言 `baseScore:15`；随后 `h.currency.apply` 切回成功实现 → `makeSweeper(h).sweepOnce(now)`（`now` > createdAt 且 within TTL）⇒ afterSettle 收到第 5 参 15；必须 `finally` 还原 real timers。
- `test/rooms.start.test.ts`：3 处 `ensureBots` 调参断言更新为 5 参（第 5 参 = 房间 `baseScore` 实际值，按 fixture 精确断言，不弱化）；新增断言 `ensureBots` 第 5 参等于 `findOne` 房间 `baseScore`。
- 既有 `robot-water.test.ts` 保持绿（`robotWaterLevels` 未改）。
- **conformance 断言同步（仅改断言/夹具/注释，不改被测实现）**：
  - `tools/conformance/src/slices/slice-18-gold-room.ts`（计划审查补漏）：金币局 `MATCH_BASE_SCORE=15`、倍率 10 ⇒ `top=150`、`TARGET_MIN=floor(150*1.15)=172`、`TARGET_MAX=172+floor(150*0.2)+97=299`；把约 1301-1306 的 `preBalance >= 12_000` 改为区间断言 `preBalance >= 172 && preBalance <= 299`（区间判别：旧 max 口径 12000+ 必红）；同步 1238 注释与 1676 gauge 文案（`≥ 12000` → `≥ 172（新口径 top=150×1.15+抖动区间）` 等）；其余 H 组池/指标断言不变。
  - `tools/conformance/src/slices/slice-38-mahjong-xlch.ts`：① 移除 `maxMahjongLevel` 解析/top 块，`robotWaterTop = BASE_SCORE * XLCH_MULTIPLIER_TEST`（15×20=300）；`TargetMin=Math.floor(robotWaterTop*1.15)`（345）、`TargetMax=TargetMin+Math.floor(robotWaterTop*0.2)+97`（502）；info/断言文案同步为「本房 baseScore × xlch 倍率」；② 断言改为**区间判别** `balance >= TargetMin && balance <= TargetMax`（旧 max 口径 27600+ 必红，而不是弱化成 `>=300` 让旧实现也过）；③ 循环里的快照键检查（`has(game.levels.mahjong.*)`/倍率数字）保留；同步约 1459 行池注资注释（`3 × 27600 ≈ 83k` → 新水位量级，注资金额可保持 100k）。
  - `tools/conformance/src/slices/slice-39-mahjong-parallel-config.ts`：① 新增低档水位探针底分常量 `TOP_BASE_XZDD = 15` / `TOP_BASE_XLCH = 15`（两变体均用非最高档探针，证明「本房 baseScore」而非 max 档）：`TOP_XZDD = 15 × 10 = 150`（target ∈ [172, 299]）、`TOP_XLCH = 15 × 20 = 300`（target ∈ [345, 502]），两区间互斥且仍满足既有「xzdd 全部 < TARGET_XLCH_MIN（345）」「xlch 全部 ≥ TARGET_XLCH_MIN」方向判据；`goldRobotProbe` 的 xzdd 调用改传 `baseScore: TOP_BASE_XZDD`、xlch 调用 `baseScore: TOP_BASE_XLCH`（阈值 150/300 ≤ 探针用户 1000 余额；旧 max 口径实现会给 920/27600+ ⇒ 必红）；② 更新文件头注释、常量注释与 step 标题（「本房底分×各自倍率」）；③ `drainIdleMahjongBots` 注释（约 555-556 行）改为「ensure 对 `< refillLine` 补、`> recallLine` 回收、带内跳过，清零仍保证读数落在 target 区间」；④ 其余阈值/档位场景（BASE_GOLD_XZDD=80/BASE_GOLD_XLCH=15 的门槛与对局）保持不变。
  - 本机无 Docker 不运行真栈 slice-18/38/39；验证以 `npm -C tools/conformance run lint` / `test`（含 tsc）与纯函数单测为准，真栈结论留权威轮。
- **admin 文案/静态闸**：`admin/app.js` 两处 entryMultiplier `CONFIG_NOTES` 改为「机器人水位随本房底分 × 本值联动（任一档位底分 × 本值 < 15 时该档金币场补机器人会失败/无法开局）」（斗地主/跑得快各一处；其余「按本倍率浮动」保持）；运行 `node scripts/verify-admin-static.mjs`、`admin-players-probe.mjs`、`admin-config-tabs-probe.mjs`。

### 4.3 S3 api-gateway

测试约定：env 相关用例**先设置 `process.env[BREAK_GLASS_ENV]` 再构造 `SiteGateService`**（构造时读取）；用例 `try/finally` 或 `afterEach` 还原 `process.env`（`delete process.env[BREAK_GLASS_ENV]` 或恢复原值）；Logger sink 按「启动 warn / 状态 warn / blocked warn」分类计数并用后还原 `Logger.overrideLogger(new Logger())`；不得复用构造好的实例切换 env。

- `test/site-gate.test.ts`（新）：
  - `parseBreakGlassEnv`：`undefined`/`''` ⇒ `{enabled:false,invalid:false}`；`'1'`/`'true'`/`'TRUE'`/`' true '`/`'True'` ⇒ `{enabled:true,invalid:false}`；`' '`/`'0'`/`'false'`/`'FALSE'`/`'on'`/`'yes'`/`'2'` ⇒ `{enabled:false,invalid:true}`；`'true '` 经 trim ⇒ enabled（明确列出正反例，证明只认白名单）。
  - `SiteGateService`：
    - env 未设/空串 + 快照 null ⇒ false、无任何 warn（启动/状态均无）；
    - env 非法非空 + 快照 null ⇒ false + 启动 warn 恰 1 条且不含原始值（设置如 `'secret-ish'` 断言日志文本不含该串）；
    - env 真值 + 快照 null ⇒ true + 启动 warn 1 条 + 状态 warn 恰 1 条；`Date.now()` 在 0 起始（`vi.spyOn(Date,'now').mockReturnValue(0)` 或 `vi.setSystemTime(0)`）时首条仍必打；多次调用（同 5s）状态 warn 仍 1 条；推进 ≥5s 再调 ⇒ 第 2 条；
    - env 真值 + 快照存在：快照 true ⇒ true；快照 false/键缺/坏值（`'true'`/`1`）⇒ false（**有快照优先**，不触发 break-glass 状态 warn）；
    - last-good：同一实例快照 true → false → true 切换结果随之（env 设/不设均一致）；
    - env 未设 + 快照 null ⇒ false（既有行为）；env 未设 + 快照 true ⇒ true。
- `test/maintenance.middleware.test.ts`：
  - env 真值 + 快照 null：普通路径 503/10009 信封 + `maintenance_blocked_total{http}` +1 + blocked warn；豁免 5 路径（admin/health/health live/config/config boot）放行；每用例设置 env 构造新实例并在 finally 还原 env。
  - env 真值 + 快照 false ⇒ 放行（有快照优先）；env 未设 + 快照 null ⇒ 放行（既有）；既有全部用例（env 未设）保持绿且日志断言不受影响（env 未设时构造无启动/状态 warn）。
- `test/proxy.gateway.maintenance.test.ts`：
  - 用真实 `SiteGateService` + 假 cache（快照 null / false / true 可切）+ env 真值：WS 握手被拒 10009（不调 `clientGate/verify/session`、不建下游、计数 +1）；建连后快照切换到 null + env 真值 ⇒ 既有连接 `room.match` 被拦截 ack 10009/不转发、`game.play` 仍转发；快照 false + env 真值 ⇒ 握手正常进入下游（快照优先）；env 未设 + 快照 null ⇒ 握手放行（既有语义）。既有替身用例保持绿。
  - 断言 break-glass 状态 warn 限频（快照 null + env 真值多次握手仅 1 条状态 warn/5s，计数每次增）。
- 既有 `maintenance.middleware.test.ts` / `proxy.gateway.maintenance.test.ts` / `client-gate.socket.test.ts` / `ws-allow-request.test.ts` 保持绿；无 env 泄漏（测试 `afterEach` 还原 `process.env`，避免并发文件互相影响）。
- 部署物料：`node scripts/verify-k8s-manifests.mjs` 通过；复核 `docker-compose.yml` api-gateway env 含 `SITE_MAINTENANCE_FAIL_CLOSED=${SITE_MAINTENANCE_FAIL_CLOSED:-}` 且 `docker compose config` 渲染在空 env 下值为空串（本机无 docker 时以文本/静态闸核验并登记边界）；`k8s/base/configmap.yaml` 键存在 + `api-gateway.yaml` 引用；`packages/shared/test/design-md-ai-rollout.gate.test.ts` 通过（`NEW_ENVS` 已含新 env 且 §2.3 表有该行）。

### 4.4 全量回归/静态闸

- `packages/protocol`、`user-service`、`api-gateway`、`config-service`、`shared`、`payment-service`、`room-service`、`robot-service`、`currency-service`、`apps/client`、`tools/conformance` 的 `test`/`run lint`（用 `npm -C <pkg>`）；`node scripts/verify-admin-static.mjs`、`admin-players-probe.mjs`、`admin-config-tabs-probe.mjs`、`verify-monitoring.mjs`、`verify-k8s-manifests.mjs`。
- 无 Docker/Redis 不跑真栈 conformance/Redis 契约（登记边界；slice-18/38/39 仅 tsc/单测）；无 pnpm 用 `npm -C`。
- 工作区干净；每任务独立 commit（尾行按 CLAUDE.md）。

---

## 5. 错误处理、边界与显式残余

### S1

- **无多页签能力（App/mp）**：`none` 模式不创建 BC/不挂监听；`signOut` 仍优先读 storage（uni 存储同端单实例）；刷新采纳的 150ms 窗口不启用（行为与改动前一致）；不抛错。
- **storage 解析失败/旧格式**：`loadSession()` 半截/损坏返回 null；storage 事件（微任务合并重读后）按会话结束处理（静默清场，不抛）；旧格式三键会话可同步 tokens（含 refreshToken 保留）；`applyRemoteTokens` 对同值 no-op。
- **跨账号/异账号**：`applyRemoteTokens`/`signOut` 采纳/重试均要求本地 `userId` 非空且与 storage 同 `userId`；异账号 storage 令牌不被他账号页签采纳/用于登出；未登录页签的登录失败（10005/11003 等）不清共享存储、不广播他人会话。**残余**：同源多页签同账号是支持面；同浏览器不同页签并发登录不同账号时共享 storage 单槽的既有语义不保证隔离（后登录覆盖存储；旧页签保留自身内存会话直至其登出/失效；storage 事件在浏览器任务结束后派发 + 微任务合并重读避免半截快照，但 `doRefresh` 的 `loadSession()` 读共享槽仍可能落到异账号令牌——属既有多账号单槽残余，不新增账号分区存储，不做）。
- **广播/本地竞态**：远端登出与本地 `signOut`/刷新/socket 静默续期/在途 REST 10004 并发 ⇒ 代数变更使在途写丢弃；`signOut` 代数学变后不重试/不清场/不广播；`socket` 销毁后不 connect；`renewHydratedSession` 代数守卫不写误导文案；静默清场后 `silentEnded` 阻挡迟到 `sessionEnded`/`clearLocalSession` 非空文案（无「登录状态已失效」）；远端触发的清场不回播；重复远端消息幂等；无重复服务端 fetch。
- **并发同时刷新**：生产 150ms（测试可注入）短等覆盖「另一页签成功响应落地晚于本页签拒绝响应」的常见窗口；极极端（对方成功写 storage 晚于窗口，或双方均被网络延迟）下本页签仍可能先判 `invalid` 并清本地（残余；下一次广播/存储状态收敛依赖重建/重登）；不引入分布式锁/新服务端协议。
- **刷新采纳不写 storage**：采纳只更新内存 `clientConfig`（storage 已有最新）；store 通过既有 tokenRotationHook / `renewHydratedSession` 同步；直接 `rotateRefreshToken()` 不回填 store（分层纪律）；WS 连接下次 auth 回调读新 token。
- **`signOut` 再登出一次**：仅首次返回非 0、代数未变且 storage 出现同非空账号不同 access 时触发一次；不循环；保存/清理失败仍走 catch；失败文案与本地清场保持既有；代数变（并发清场）时不再触碰 storage/广播。
- **`system.error{reason:'logout'}`**：`onSessionKicked` 静默清场分支不改（`error=''`、无重连/续期、无 fetch）；其本地清场会广播一次以同步无 WS 页签（幂等）。
- **远端静默清场无原因文案（UX 残余）**：`logout` 内部消息不带原因；无 WS 的其他页签在 revoked/banned 等路径被静默清场不显示原因提示（有 WS 页签由服务端 `system.error` 帧给出原因）；需求为「静默清本地会话」，登记接受。
- **不新增存储键/协议/错误码/配置键**；`localStorage`/`BroadcastChannel` 仅 H5 使用，不触碰 `uni.*` 直接调用纪律（不新增 `uni` 别名写法）；`source-boundary` 仍只允许 protocol/pinia/vue/socket.io-client。

### S2

- **旧 outbox 条目（无 `baseScore`）**：TTL 1h 内重放走旧 `max(baseScoreLevels)` 口径（与部署前同水位）；新条目自带 `baseScore` 与房间同水位；旧条目过期后自然消失（残余窗口 ≤1h，登记）。
- **`baseScore` 异常（非正整数/缺失）**：`ensureBots` 缺 `baseScore` 显式抛 `ensureBots requires room baseScore`（计入失败指标/ERROR、不调 currency.get/apply）；非正整数或 `top < 15` 同样响亮失败（ensure 抛 / afterSettle fail-open + 指标）；不带着破掉不变量动钱。**运营红线**：任一档位 `baseScore × entryMultiplier < 15` ⇒ 该档金币场补机器人时 ensure 抛错无法开局（真人满座/免费场不受影响）；默认种子最低 15×10=150 安全；admin 文案与 `first-deploy.md` 写明。
- **配置可用性 fail-closed 保持**：`computeTop` 仍 `await baseScoreLevels(gameType, variant)` ⇒ 冷启无快照/档位表不可用仍抛 10007（ensure 抛不补钱/不开局；afterSettle fail-open 跳过）；不按默认倍率在配置缺失时动池资金。`entryMultiplier` 默认 10 仅在快照存在/键缺/坏值时生效（既有语义）。
- **ensure 回收与补给**：仅 `exists && balance > recallLine` 回收；回收失败抛（与 refill 失败同语义）；回收后不补给；`exists=false` 观测按 0；缺失/低水位补到 target；恰 `refillLine` 跳过（既有）。
- **幂等**：`rr/rc:<botId>:<target>:<observed>` 锚不变；同观测重复 ⇒ replayed 不重复计指标/不动钱；不同房间底分 ⇒ 不同 target/观测组合锚（同一 bot 同刻只绑定一房前提；跨房并发不另加锁）。**残余**：ensure 回收遇确定性锚 replayed（同 bot 之后恰好回到同一 observed）时钱不动、机器人可能带着超额上桌（有界、applyFunding 记 replayed 日志、可经 `currency_ops` 对账；本片不改锚）。
- **指标/池会计/日志**：`currency_robot_topup_total{action}` 仅非 replayed 计数（recall 在 ensure 路径也计）；`ensure_failed_total` 同既有；池账户方向（refill 池→bot / recall bot→池）与 ownerType `robot` 不变。
- **免费房/非金币场**：`fillBots` 仍只在 `room.mode === 'gold'` 调 ensure；免费房/好友房零资金调用、afterSettle 不触发（结算入口 `mode!=='gold'` 静默返回）。
- **设备绑定/`mcp`/其他结算步骤**：不触碰；不新增配置键/DB 迁移/协议字段；`SettleOutboxEntry.baseScore` 为 Redis JSON 新可选字段（旧条目兼容、TTL 1h）；conformance 只同步 slice-18/38/39 既有水位断言/夹具/注释（不改被测实现），无 Docker 不跑真栈。
- **测试不变量**：既有断言按新参数同步但不得弱化（target/actionId/entries/指标/池方向/fail-open 逐项保留）；`baseScoreLevels` 始终调用（fail-closed）；legacy 回退仅 `baseScore === undefined` 的旧 outbox 重放；ensure 缺 `baseScore` 抛。

### S3

- **env 解析**：空串/未设 = 关；仅 trim+lower 后 `'1'`/`'true'` = 开；非法非空 = 关 + 启动 warn（不回显值）；生产 env 视为静态（构造时读取；变更需重建容器/重启 Pod，文档写明）。
- **有快照优先**：`snap !== null` 时完全按 `snap['site.maintenanceEnabled']?.value === true`（`false`/缺键/坏值 ⇒ 放行；`true` ⇒ 拦截），即使 env 为真；last-good 刷新失败语义不变（`ConfigCacheService` 不改）。
- **快照 null + env 真**：`maintenanceEnabled()` 返回 true（限频状态 warn，首次必打）；HTTP 普通路径 503/10009 + 计数；WS 握手拒 10009；既有 WS 入局四类消息拦截 ack 10009 / 无 ack `system.error{10009}` 不转发；豁免 `/api/admin/*`、`/api/health`、`/api/health/live`、`/api/config`、`/api/config/boot` 仍放行（既有 `public-paths.ts`）；`/api/healthz` 等仍不豁免；指标 `maintenance_blocked_total{transport}` 与 5s blocked warn 不变。
- **快照 null + env 未设/非法**：维持既有 fail-open（放行），不回归。
- **残余/风险**：break-glass 只作用于 api-gateway（其他服务读同一配置但不受此 env 影响；注册闸 `auth.registerEnabled` 仍按 user-service 快照默认 true 走；**【2027-01-01 第十批注记】**注册闸同类冷启 fail-open 已由 `AUTH_REGISTER_FAIL_CLOSED`（user-service）、端闸由按端两个独立 env `CLIENT_APP_FAIL_CLOSED`/`CLIENT_H5_FAIL_CLOSED`（api-gateway）关闭，均仅快照 null 且严格真值生效、快照到达按快照，详见 batch10 spec/playbook）；非维护期误设 + 冷启不可达会导致新 Pod 在快照到达前拦截普通流量（健康/管理/配置豁免）+ 状态 warn 可辨识；不覆盖边缘直出面/既有 WS 连接边界（维持既有 playbook 条款）；恢复自动（快照到达即按快照），但仍建议维护结束后摘除 env；非安全边界、不防伪造；env 变更需重建容器/滚动重启 Pod；k3s `deploy-k3s.sh` 重放清单会回到空默认（临时 patch 被覆盖，playbook 写明）；不新增指标/探针修改（`/api/health*` 不依赖 `maintenanceEnabled` 判定）。
- **日志**：启动 warn 每实例至多 1 条（enabled 或 invalid 二选一）；状态 warn 同一实例 5s 至多 1 条且首次必打（`-Infinity` 初值）；不打印 env 值/token/请求敏感信息（middleware 既有 warn 保持只含 path 不含 query）。
- **测试隔离**：env 先设再构造实例；涉及 env 的测试 `afterEach`/`finally` 还原 `process.env[BREAK_GLASS_ENV]`；Logger sink 用后还原 `Logger.overrideLogger(new Logger())`。

---

## 6. 风险

- **S1 测试环境 BC 泄漏**：jsdom 下 `globalThis.BroadcastChannel` 存在但 `window.BroadcastChannel` 缺失 ⇒ 能力判定必须挂在 `window` 上；集成测试用 fake `window.BroadcastChannel` 注入并 `stopTabSync()`/还原；`startTabSync` 用 `globalThis[Symbol.for(...)]` 全局槽 + `stopTabSync` 关闭旧控制器（`test/setup.ts` `afterEach` 清理），既有 `vi.resetModules()` 文件不累积监听器；避免在测试中用真实 Node BC（不落到 global）。
- **150ms 重查延迟与既有测试**：生产常量 150ms 仅在确定拒绝且 `activeTabSyncMode() !== 'none'` 时生效；`test/setup.ts` 默认 `__setTabSyncInvalidRecheckMsForTest(0)` 使既有 `base-score-selection`/`history-records`（`flushPromises` 等刷新失败后立即断言）保持绿；新窗口用例显式设非 0 值覆盖「窗口内采纳/窗口外 invalid」并单测生产常量=150；真失效生产多 150ms 可接受。
- **`saveSession` 广播副作用**：所有 `saveSession` 调用（含测试直接调用）在 broadcast 模式都会 `postMessage`；接收端同值 no-op、仅同账号已登录更新；确保不产生循环（接收端不写 storage）。
- **S1 静默/归属语义对既有测试的影响**：`clearLocalSession` 在未登录且 storage 非本人时不再调 `clearSession()`/不再广播（需核对既有测试仍在 `hydrate()` 后调用或本地无会话）；`silentEnded` 仅静默清场/登出后置位，不影响既有「普通 clearLocalSession 后 sessionEnded 写文案」用例；`signOut` 在途被踢/远端清场后直接返回（既有 `session-revocation` 竞态用例期待 error `''`、一次 logout fetch 保持）。
- **S2 经济口径变化**：低档房机器人水位下降是预期（消除低档房提取高档余额）；不改池种子/回收比例；旧 outbox 条目 1h 内仍按旧口径；`computeTop` 仍始终读 `baseScoreLevels`（fail-closed 保持，不放松配置缺失时的资金动作）；任一档 `baseScore × 倍率 < 15` 会致该档 ensure 抛错无法开局（运营红线入 admin 文案/first-deploy）。
- **S2 参数透传/测试同步**：`rooms.start`/`settle.service` 4 处 `finalize`/outbox 新旧条目；`SettleRobotHook` 签名与所有 mock 实现；`robot-funding.test` 多个 describe 的调用参数（含 ensure 缺 baseScore 负例）；`settle-failure`/`settle-pdk` 进程内 5 参=房间底分、`settle-outbox` 手工旧条目=undefined、新增带 baseScore 往返；`rooms.start.test` 3 处断言；不得用 `toMatchObject` 弱化既有精确断言；conformance slice-18/38/39 只改断言/夹具并改为区间判别以防旧口径假绿。
- **S3 env 读取时机/部署通道**：构造时读一次（DI 容器启动/测试实例）；生产修改 env 需重建容器/滚动重启 Pod（文档写明）；测试先设 env 再构造并在 `afterEach`/finally 还原；`test/setup` 与既有日志断言（env 未设）不受影响；compose 必含空默认透传行、k8s ConfigMap + `configMapKeyRef(optional: true)` 必须同步并跑 `verify-k8s-manifests.mjs`；playbook 写明 k3s 临时 patch 会被 `deploy-k3s.sh` 重放覆盖回空默认、摘除步骤与误设风险。
- **文档一致性**：grep 全仓旧口径（`max(baseScoreLevels) × entryMultiplier`、`max 底分`、`最高档`、`机器人低档房`、`维护开启期间避免滚动发布`、`多页签 R35`、`SITE_MAINTENANCE_FAIL_CLOSED`）确保历史保留处标注第九批收窄/关闭，不残留未标注的过期结论；`docs/design.md` §2.3 环境变量表新行（并登记 `design-md-ai-rollout.gate.test.ts` `NEW_ENVS`）、**§7.1 新增维护闸段**、§11 同步；`verify-monitoring.mjs` 通过。
- **无关改动**：不触碰 protocol/config-service/admin 功能逻辑（仅 `admin/app.js` 两处文案同步）、payment/robot/currency-service 源码、conformance 被测实现（仅 slice-18/38/39 断言/夹具注释）、服务端登出/踢线、`system.error` 协议；全量验证只验证不修改。

---

## 7. 涉及文件

- **S1 apps/client**：`src/net/tab-sync.ts`（新）、`src/net/storage.ts`、`src/net/token-refresh.ts`、`src/stores/auth.ts`、`src/net/socket.ts`（destroyed 守卫）；`test/tab-sync.test.ts`（新）、`test/multi-tab-session.test.ts`（新）、`test/setup.ts`（delete Node BC + 测试默认 recheck=0 + afterEach stopTabSync）、`test/rest-auth.test.ts`（幽灵用例补 hydrate）。
- **S2 room-service**：`src/currency/robot-funding.ts`、`src/currency/settle.service.ts`、`src/rooms/rooms.start.ts`；`test/currency/robot-funding.test.ts`、`test/currency/settle-failure.test.ts`、`test/currency/settle-outbox.test.ts`、`test/currency/settle-pdk.test.ts`、`test/rooms.start.test.ts`（`robot-water.test.ts` 保持，全量含 `settle-mahjong`/`settle-outbox-player-count`/`settle-guard`）；`admin/app.js`（仅两处 CONFIG_NOTES 文案）；`tools/conformance/src/slices/slice-18-gold-room.ts`、`slice-38-mahjong-xlch.ts`、`slice-39-mahjong-parallel-config.ts`（仅水位断言/夹具/注释）。
- **S3 api-gateway**：`src/auth/site-gate.service.ts`；`test/site-gate.test.ts`（新）、`test/maintenance.middleware.test.ts`、`test/proxy.gateway.maintenance.test.ts`；部署物料 `docker-compose.yml`、`k8s/base/configmap.yaml`、`k8s/base/api-gateway.yaml`。
- **docs**：`docs/design.md`（§2.3/§5.1/§7.1 新增维护闸段/§11）、`docs/ops/emergency-playbook.md`、`docs/ops/first-deploy.md`、`docs/superpowers/specs/2026-12-26-emergency-kill-switch-design.md`（§1.2/§7/§8）、`docs/superpowers/specs/2026-12-31-session-sid-family-design.md`（§5/D10⑥ 注记）、`docs/superpowers/specs/2026-10-04-gold-room-design.md`、`docs/superpowers/specs/2026-10-04-gold-room-spec.md`、`docs/superpowers/plans/deviation-ledger.md`（R28/§6/紧急止血片）、`docs/superpowers/plans/2026-10-26-pdk-risk-b-handoff.md`、`packages/shared/test/design-md-ai-rollout.gate.test.ts`（`NEW_ENVS` 增项）、本 spec、实现计划。

## 8. 审查记录

### 设计对抗审查（2027-01-01，独立 reviewer）

结论：**阻断 4（B1–B4）、高 5（H1–H5）、中 6（M1–M6）、低 3（L1–L3）**，已全部吸收修订：

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| B1 | 阻断 | S1 spec 写 storage 回退 `refreshToken` 归空串，与「同步完整令牌对」矛盾 | 已改 D4/§3.1.1/§4.1：storage 快照原样传 `refreshToken`（可为空串，非字符串才归一空串）；测试断言 store refreshToken=r2 与旧格式 refreshToken 保留。 |
| B2 | 阻断 | 150ms 重查会确定性打红 `base-score-selection`/`history-records`（`flushPromises` 不等定时器） | 已改 D5/§3.1.3/`test/setup.ts`/§4.1/§6：`__setTabSyncInvalidRecheckMsForTest`（照 settlementRevealDelay 成例，测试默认 0、既有用例零延迟；窗口用例显式设非 0 并断言生产常量=150）；`invalidRecheckMs <= 0` 时不排定时器；两个既有测试列入回归清单。 |
| B3 | 阻断 | spec 误称 conformance 无机器人水位断言；实际 slice-38/39 必红且 slice-39 区间方向失效 | 已改 §0.2/§1.1/§4.2/§5/§1.2：精确登记 slice-38（top 改 BASE_SCORE×xlch 倍率=300 并改区间判别防旧口径假绿）与 slice-39（两变体低档探针 base=15：xzdd top150 区间[172,299] / xlch top300 区间[345,502]，保留互斥方向与阈值场景；更新 drain 注释）；仅改断言/夹具/注释，无 Docker 不跑真栈（登记边界）。 |
| B4 | 阻断 | compose/k8s 均无 break-glass env 注入通道，SOP 不可执行 | 已改 §1.1/§3.3.1/D16/§4.3/§7：`docker-compose.yml` api-gateway 空默认透传行；k8s ConfigMap 空默认键 + `configMapKeyRef(optional: true)`；playbook 两链设置/验证/摘除（含 k3s 重放覆盖说明）；`verify-k8s-manifests.mjs` 纳入验证。 |
| H1 | 高 | `signOut` 无代数/账号守卫：远端清场后 `userId===''` 通配/迟到清场可能用新会话令牌登出并清掉新登录 | 已改 D6/§3.1.4/§4.1/§5：记录 `generation`/`accountId`，仅 `accountId !== '' && stored.userId === accountId` 才采纳/重试；await 后代数变直接返回（不重试/不读 storage/不清场/不广播/不写文案）。 |
| H2 | 高 | 在途 REST 10004 消费点 `sessionEnded('登录状态已失效…')` 覆盖远端静默清场 `error=''` | 已改 D7/§3.1.4/§4.1/§5：`silentEnded` 标记（静默清场/`sessionEnded('')`/`handleRemoteLogout`/signOut 置位），迟到非空文案被忽略；登录/`hydrate` 重置；保留普通 clear 后 `sessionEnded(message)` 既有语义；补在途 REST 用例。 |
| H3 | 高 | storage 非原子多键写入跨账号采纳 + 未登录页签登录失败误清/广播他页签会话 | 已改 D4/D7/§3.1.1/§3.1.4/§4.1/§5：storage 监听微任务合并重读最终快照（不读半截）；`applyRemoteTokens` 要求本地 userId 非空且与消息相同；`clearLocalSession` 以 `ownsSession`（`loggedIn` 或本地 userId 非空且 storage 同账号）决定清共享存储与广播；未登录页签登录失败不清/不广播他人会话；跨账号并发单槽残余显式登记（含 `doRefresh` 读共享槽边界）。 |
| H4 | 高 | admin CONFIG_NOTES / first-deploy 仍写 max 口径；低底分×低倍率 <15 运营红线未提示 | 已改 §1.1/§4.2/§5/§6/§7：`admin/app.js` 两处文案改「本房底分 × 本值」+ 任一档 <15 导致该档 ensure 失败无法开局（同步跑 admin 静态闸/探针）；first-deploy 1046/1058/1448、gold-room-spec §47 同步；不改 admin 功能逻辑。 |
| H5 | 高 | 去掉 `baseScoreLevels` 调用会放松冷启配置缺失时的 fail-closed，按默认倍率真动池资金 | 已改 D10/§3.2.1/§4.2/§5：`computeTop` 始终先 `await baseScoreLevels(gameType, variant)` 保留配置不可用即抛 10007；新路径仅不使用 max；补「baseScoreLevels 抛 ⇒ ensure 抛/afterSettle fail-open」用例；不再宣称配置故障不阻断。 |
| M1 | 中 | `startTabSync` 模块加载副作用与测试重置累积监听器 | 已改 D3/§3.1.1/§3.1.3/§4.1：活动控制器挂 `globalThis[Symbol.for('ftl.tab-sync.active')]` 全局槽（跨模块重载单例/start 关旧）；`test/setup.ts` afterEach `stopTabSync()`；补重载单例测试。 |
| M2 | 中 | `ensureBots` 可选 baseScore 让漏传静默回退旧口径 | 已改 D11/§3.2.1/§4.2/§5：`ensureBots` 缺 `baseScore` 显式抛 `ensureBots requires room baseScore`（计入指标/ERROR）；legacy 分支仅 `afterSettle` 旧 outbox 可达；补负例测试。 |
| M3 | 中 | ensure 回收遇 replayed 锚时机器人可能带超额上桌未登记 | 已改 D12/§5：显式登记残余（有界、applyFunding replayed 日志、`currency_ops` 对账、不改锚）。 |
| M4 | 中 | outbox 测试判据混淆手工旧条目与进程内新条目 | 已改 §4.2：逐文件写明 `settle-outbox` 手工旧条目第 5 参 undefined、进程内 gold/pdk/mj 房间底分 15/15/1；新增带 `baseScore:80` 条目与「入箱→重放」往返集成用例。 |
| M5 | 中 | `docs/design.md` §7.1 无维护闸段，落点描述不成立；旧 spec 遗漏行号 | 已改 D16/§7：§7.1 **新增**「全站维护闸」段；同步 kill-switch spec 第 85 行（§1.2）/§7 边界/§8 H2/风险总表；`design-md-ai-rollout.gate.test.ts` `NEW_ENVS` 增项。 |
| M6 | 中 | 状态 warn `lastBreakGlassWarnAt=0` 不保证首次必打；测试 env 时序未写死 | 已改 D14/§3.3.1/§4.3/§5：初值 `-Infinity`（/null）并补 `Date.now()=0` 首打用例；明确“先设 env 再构造”、finally 还原、Logger sink 分类计数；清理测试判据矛盾文字。 |
| L1 | 低 | 远端广播不带原因，revoked/banned 无 WS 页签静默清场失去文案 | 按需求「静默清本地会话」保留不带 reason，在 §5 显式登记 UX 残余（有 WS 页签仍由服务端帧给出原因）。 |
| L2 | 低 | 测试判据误称直接 `rotateRefreshToken` 回填 store；fake BC 安装/清理顺序未写清 | 已改 §4.1：明确直接调用不回填 store（分层纪律）；fake `window.BroadcastChannel` 在 import auth 前安装、try/finally 删除 + stopTabSync/resetModules；storage 事件派发前完成全部键写入并等微任务。 |
| L3 | 低 | 文档遗漏（gold-room-spec:47、8 键…；session-sid spec 残余；grep 清单） | 已改 §1.1/§4.2/§6/§7：补齐 `2026-12-31-session-sid-family-design.md` §5/D10⑥、admin、gold-room-spec §47、first-deploy、handoff 等文件；grep 清单增加 `max 底分|最高档|max(baseScoreLevels)` 与 `R35 限制|多页签`。 |

核实通过项（reviewer）：S1 能力判定以 `window` 为准并注入假环境可行、`source-boundary`/`uni-api-access` 约束不冲突；既有 signOut/竞态/rest-auth 路径经推演兼容（若按修订项实施）；S2 默认种子最低档 15×10=150 安全、`finalize` 4 处调用齐全、免费房/2 人 ddz/房满早退不触 ensure、`SettleOutboxEntry` 新可选字段兼容、水位公式与幂等锚/指标/池方向不变；S3 三处统一判定入口、豁免、last-good 语义、既有测试在 env 未设时不受影响、无新指标/探针回归。修订后进入实现计划（阻断/高项已全收口）。

### 代码审查记录（2027-01-01，独立 reviewer，范围 `182e1c3..361f1db`）

结论：**Critical 0 / Important 1（I-1）/ Minor 10（M1–M10）**，I-1 与所有 Minor 均已在 `361f1db` 修复并补测：

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| I-1 | Important | `settle-outbox.test.ts` 新增往返用例 `expect(h.redis.hgetall(...)).resolves` 缺 `await`（rejection 归属/时序不可控，环境忽略 unhandled 时可假绿） | 已补 `await`（`361f1db`）；并清理同处多余空行。 |
| M1 | Minor | `robot-funding.test.ts` 两处旧「max(baseScoreLevels)」注释/标题未同步 | 已改为本房 baseScore 口径措辞（`361f1db`）。 |
| M2 | Minor | `slice-38` 文件头仍写「≥ maxLevel × 倍率」 | 已同步为「本房 baseScore×xlch 倍率的 target 区间」（`361f1db`）。 |
| M3 | Minor | `storage.ts` 接口首字段挤在 `export interface` 同一行 | 已恢复换行（`361f1db`）。 |
| M4 | Minor | `gold-room-design.md` 第九批插入文字破坏 Markdown 粗体配对（3 处）且旧「最高档门槛」句未注 | 已修星号配对并加第九批收窄注（`361f1db`）。 |
| M5 | Minor | kill-switch spec D7/§8 风险清单与 first-deploy `.env` 运维键缺 break-glass 交叉注 | 已补注/引用 playbook（`361f1db`）；§10 历史审查记录按计划不改。 |
| M6 | Minor | 覆盖小缺口：afterSettle 非法底分/legacy 空表、刷新/WS 续期成功 tokens 广播、未登录页签 signIn 10005 失败 | 已补 5 条测试（`361f1db`），实现经核实本已正确。 |
| M7 | Minor | 测试时间敏感断言（真实计时 <120ms）与并行全量下无关 5s 超时 | 已改用 `setTimeout` spy 判别无通道不等待（`361f1db`）；全量并行下与本批无关 PNG/渲染用例 5s 超时，单文件重跑与限并发全量复验见计划执行状态（环境边界登记）。 |
| M8 | Minor | `tab-sync.ts` storage 分支 `addEventListener` 未防御宿主抛错 | 已 try/catch 降级 `none`（`361f1db`）并保持不阻断登录。 |
| M9 | Minor | slice-38 探针 `room.match` 依赖 helper 默认 baseScore；slice-18 水位倍率常量硬编码 10 | slice-38 探针已显式 `baseScore: BASE_SCORE`（`361f1db`）；slice-18 常量前已注明「种子倍率 10（A 组断言）」并保留（脚本已读 seed=10）。 |
| M10 | Minor | `settle-outbox.test.ts` 新增 describe 前多余空行 | 已清理（`361f1db`）。 |

核实通过项（reviewer）：三片实现与 spec/plan 逐条一致；无 protocol/config-service/currency/robot/user/payment 源码、无新键/迁移/错误码/Redis/localStorage 键、`logout` 帧/服务端/`system.error{reason:'logout'}` 零改动；`computeTop` fail-closed/回收/幂等/指标/池方向；conformance 区间互斥与旧口径必红；S3 三处统一判定/严格解析/快照优先/限频首打/部署通道/文档一致；既有断言未弱化、无夹带。全量验证见实现计划「执行状态」。
