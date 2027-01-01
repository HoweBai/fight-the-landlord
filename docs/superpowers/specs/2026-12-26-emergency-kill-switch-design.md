# 紧急止血开关设计（全站维护闸 + 注册闸 + 运维手册）v1.1

- 日期：2026-12-26
- 分支：`dev`
- 状态：已完成独立对抗审查并修订（见 §10）
- 前置讨论：2026-12-26 会话中对现有止血能力的评估（结论：现有分级开关大多合理，
  但缺少覆盖全部客户端的统一硬闸；「暂停登录」「WS>8000 自动暂停登录」不应按原 M0.3 机械补齐）

---

## 1. 背景与问题

### 1.1 现有能力盘点

| 能力 | 配置键 | 消费方 | 语义 | 局限 |
|---|---|---|---|---|
| App/H5 端闸 | `client.appEnabled` / `client.h5Enabled` | api-gateway（HTTP 中间件 + WS 握手） | 带端标识的请求被拒（403/10008），**拦新不踢旧** | 端标识**客户端自报、不验真**；未带标识（旧 App、旧 H5 bundle、脚本）**fail-open 放行**；不覆盖所有人 |
| 玩法总闸 | `game.*.enabled`（含麻将域总闸） | room-service（匹配/建房/入房） | 关 ⇒ 拒绝新匹配/新建/加入（12012）；进行中对局不受影响，匹配票保留 | 只停玩法，不拦登录/充值/其他入口 |
| 场次/房间开关 | 各玩法 `free/gold/friendRoomEnabled` 等 | room-service | 按场次拒绝新房间/新匹配（12010/12006） | 同上 |
| 机器人补位 | `*.freeBotFillEnabled` / `*.goldBotFillEnabled` | room-service | 关 ⇒ 不再补机器人（真人等待到点走 12007） | 只影响补位 |
| 支付开关 | `pay.rechargeEnabled` / `pay.withdrawEnabled` | payment-service | 只挡新建单/新申请（15008/15003）；在途单继续 | 只覆盖资金面 |
| 注册准入 | `agent.inviteEnabled` + `agent.inviteRequired` | user-service | 间接限制注册（需有效邀请码） | 依赖代理模块；不是独立止血闸，且不挡登录 |
| 广告救助/记牌器 | `currency.reliefEnabled`、`game.cardCounterEnabled` 等 | 各消费方 | 关闭对应功能 | 局部 |
| 监控告警 | `WsConnectionsHigh > 4000` / `WsConnectionsCritical > 8000` | Prometheus → Alertmanager | 仅告警；runbook 写明由人决定限流/扩容 | 无自动动作（本设计**保持**） |
| 发布回滚/备份 | tag 回滚、MySQL 备份 | 运维 | 版本级止血 | 分钟级，且会打断全站 |

### 1.2 核心缺口

1. **没有覆盖全部客户端的「全站维护闸」**：`client.*Enabled` 是软开关且按端区分；
   未识别客户端（旧版本、旧 H5 bundle、脚本、小程序冻结端）永远放行。
   事故时无法用一键阻止新请求/新连接进入（包括新登录），只能逐个关玩法/关支付。
2. **没有独立「暂停注册」开关**：`agent.inviteRequired` 仅当 `agent.inviteEnabled=true` 时生效，
   且语义是「需要邀请码」而非「暂停注册」；批量注册/薅赠币事故没有干净的一键止血。
3. **止血入口分散**：关键开关分散在 玩法 / 经济 / 支付与提现 / 风控安全 / 各麻将变体 域，
   事故时翻找成本高，缺少「事故 → 开关 → 预期效果 → 恢复」的单一 runbook。
4. **原 roadmap M0.3 条目与现状脱节**：其中「暂停登录」语义未定义（是否连带 refresh / WS 重连 / 已在线会话）、
   「WS>8000 自动暂停登录」在 K8s + HPA + 告警已就位后不应做自动拒登；
   且「user-service 无配置客户端」的判断已过时（现已有 `ConfigCacheService`）。
5. **配置快照刷新存在旧响应覆盖新值的竞态**（审查 H1）：网关与 user-service 的
   `ConfigCacheService.refreshOnce` 每次直接整体替换快照、不比较版本；推送/安全网/启动重试并发时，
   迟到旧快照可能把刚打开的维护闸/刚关闭的注册闸覆盖回旧值，最长可维持到下一次刷新（≤60s 以上）。
   紧急闸必须消除这个竞态。（残余收口：gateway / user-service 2026-12-26 已修；payment / room /
   robot / currency 由 2026-12-31 第六批补齐，见 `docs/superpowers/specs/2026-12-31-config-cache-consistency-design.md`）

### 1.3 本设计要回答的问题

- 一键「全站维护」应该拦什么、放什么、怎么提示客户端、会不会把管理员也关在门外？
- 已有在线连接怎么办？在途对局 / 新匹配 / 断线重连的边界是什么？
- 边缘层（Caddy 直连面）哪些不在维护闸范围内？
- 「暂停注册」是否单独成键？放在哪里检查？
- 「暂停登录」「WS>8000 自动暂停登录」做不做？
- 止血开关的故障语义（配置中心不可达、冷启动、运行期拉取失败、乱序响应）是什么？
- 现有分级开关如何与全站闸配合？事故时怎么用（runbook）？

---

## 2. 目标与非目标

### 2.1 目标

1. 新增**全站维护闸** `site.maintenanceEnabled`：开 ⇒ 阻止所有新的玩家/代理 HTTP 请求、
   新 WS 握手，以及**既有 WS 连接上的入局类动作**；在途对局动作继续；管理面/健康检查/客户端配置拉取面不受影响；
   热生效（≤60s，正常秒级），且快照乱序不能回退状态。
2. 新增**注册闸** `auth.registerEnabled`：关 ⇒ 只拒绝新用户注册，**不影响登录、refresh、reauth/logout、已在线会话**；热生效。
3. 新版客户端与代理门户对两个新错误码有一致、可读的提示；WS 握手被拒/动作被拒不会造成重连风暴；
   旧版客户端的预期表现（中性文案、无重连风暴）在文档与验收中写明。
4. 产出可执行的运维手册 `docs/ops/emergency-playbook.md`：事故类型 → 开关/操作 → 预期效果 → 验证 → 恢复，
   并写清维护闸的**不覆盖范围**与**已知边界**。
5. 在 `docs/superpowers/plans/2026-10-02-post-mvp-roadmap.md` 收口原 M0.3：
   说明哪几条已由现有/本设计开关覆盖、哪几条明确不做及理由。

### 2.2 非目标（明确不做）

- **不做**独立的 `auth.loginEnabled` / `pauseLogin` 开关：全站维护闸已经覆盖「停止新登录」；
  单独登录闸的 refresh / 会话 / WS 重连语义不清（见 D4/D5）；只停登录不停全站的需求用限流/维护取舍，不另立键。
- **不做** `WS > 8000` 自动暂停登录或任何自动触发止血：保留现有 4000/8000 告警 + HPA + 人工开关；
  自动拒登不会降低已有连接负载且易抖动（见 D3）。
- **不做**「主动踢线 / 强制结束在途对局」：沿用既有「拦新不踢旧」裁决；维护闸不主动断开已建立的 WS 连接。
- **不做**按客户端版本/白名单的定向维护能力。
- **不把**两个新键放进客户端配置下发（`CLIENT_CONFIG_KEYS` 不变）：客户端不需要预知维护态，
  请求被拒时按错误码文案提示即可。
- **不做**管理页独立的「紧急止血控制台/一键操作面板」：本期只在配置中心增加一个页签，复用既有保存/草稿还原/审计。
- **不做**自动恢复（定时关闭）、维护公告文案配置、自定义维护页；维护提示文案固定。
- 不改动任何玩法规则、支付/退款/提现流程、数据库表结构（只增一个配置种子迁移、两行种子）。
- ~~**不做**「配置中心不可达时维护闸 fail-closed」或 break-glass 环境变量（登记为后续可选项，见 §8 H2）；~~ **【2027-01-01 第九批（非增长）已补 break-glass】** 新增 `SITE_MAINTENANCE_FAIL_CLOSED`（严格真值；仅快照 `null` 且真值时按维护拦截，拿到快照后以快照为准；compose/k8s 透传；见 `2027-01-01-batch9-consistency-funding-breakglass-design.md` 与 playbook）。其余不做项不变；**【2027-01-01 第十批注记】同类冷启 fail-open 亦已补齐 break-glass**：注册闸 `AUTH_REGISTER_FAIL_CLOSED`（user-service）、端闸按端两个独立 env `CLIENT_APP_FAIL_CLOSED`/`CLIENT_H5_FAIL_CLOSED`（api-gateway）；均仅快照 `null` 且严格真值时拦截、快照到达以快照为准、有 last-good 忽略 env；compose/k8s 已透传；详见 `2027-01-01-batch10-session-rotate-claim-lua-failclosed-design.md` 与 playbook。
  维护闸不是安全边界。

---

## 3. 方案对比

| 方案 | 内容 | 优点 | 缺点 | 结论 |
|---|---|---|---|---|
| **A（推荐）** | 统一维护闸 `site.maintenanceEnabled` + 注册闸 `auth.registerEnabled` + 运维手册；不做登录闸/自动 WS 停机 | 覆盖全部客户端（及既有连接的入局动作）；语义清晰、误伤可控；改面小；与既有分级开关互补 | 不踢已在线对局（设计如此，runbook 写明升级手段）；需要修 ConfigCache 版本竞态 | **采纳** |
| B | 按原 M0.3 全量补齐：维护闸 + `auth.registerEnabled` + `auth.loginEnabled` + 全局 WS 计数自动暂停登录 | 「看起来齐全」 | 登录闸边界复杂；跨实例全局计数 + 自动控制环引入新故障面；自动拒登不降载；多为伪需求 | 拒绝 |
| C | 零代码：只补运维手册，用现有 `client.*` / 玩法 / 支付开关与 `agent.inviteRequired` | 零代码风险 | 无法阻止未识别客户端/旧版本；无法干净地暂停注册 | 拒绝（作为 A 的兜底降级方案仍成立） |

**推荐 A 的理由**：事故时真正缺的是「覆盖所有客户端的一键停新（含既有连接的入局动作）」与「独立停注册」两件事；
其余（停玩法/场次/充值/提现/机器人/端闸）已经存在且语义良好。把复杂度和故障面加在自动控制环上
（方案 B）收益低、风险高。

---

## 4. 决策表

| # | 决策 | 选择 | 理由 / 约束 |
|---|---|---|---|
| D1 | 配置键名与默认值 | `site.maintenanceEnabled`（严格 boolean，种子 `false`）；`auth.registerEnabled`（严格 boolean，种子 `true`） | 新命名空间 `site.*` / `auth.*` 语义直白；默认值 = 当前线上行为（维护关、注册开）。均**不进** `CLIENT_CONFIG_KEYS`。加入 `CONFIG_KEYS`（174 → 176）。 |
| D2 | 维护闸执行点 | api-gateway：HTTP 中间件（链上**最先**，先于 `ClientGateMiddleware`）+ WS `handleConnection` 握手检查（先于端闸与验签）+ **既有 WS 连接的入局消息拦截**（见 D3） | api-gateway 是 `/api/*` 与 `/socket.io*` 的唯一入口与唯一验签点；两端同源判定。⚠️ 边缘层还有 Caddy 直连/直出面**不经过网关**（见 D15），设计不得宣称「全站一切流量」。 |
| D3 | 维护闸语义 | **拦新 + 拦既有连接的入局动作，不踢在途对局**：① 新 HTTP 请求（除豁免）→ 503/10009；② 新 WS 握手 → 拒绝 10009；③ **已有 WS 连接不主动断开**，其 `game.bid/play/pass/reconnect/resync/trustee` 与 `room.leave` 继续放行（在途对局可打完/可离房）；其**入局类消息** `room.match`、`room.match.extend`、`room.unmatch`、`room.join` 被拦截：不转发下游，有 ack 则回 `{code:10009,message:'系统维护中，请稍后再试',data:null}`（无 ack 则尽力发 `system.error{10009}` 并丢弃），计 `maintenance_blocked_total{transport="ws"}`。**不做自动触发**。 | 沿用「拦新不踢旧」；若只拦握手，既有连接仍可 `room.match/room.join` 开新局（审查 H4），不是真正的停新；拦截入局消息同时保住在途对局。**已知边界**：维护期断线玩家无法重连回局（握手被拒）——runbook 明确：需要允许重连/在途对局敏感的维护应改用单玩法/场次开关或安排低峰窗口。 |
| D4 | 豁免路径 | `/api/admin/*`（`isAdminPath`）、`/api/health` 与 `/api/health/live`（`isHealthPath`）、`/api/config` 与 `/api/config/boot`（`isClientConfigPath`） | 管理员必须能登录管理页并关掉开关（但若 Redis 故障，既有 `HttpRateLimitMiddleware` 对 admin 也 fail-closed ⇒ 见 playbook 降级路径，不承诺「管理员总能进」）；编排探针不能因维护被误判不健康；客户端配置拉取面照常初始化（与端闸豁免同源）。**代理 `/api/agent/*` 不豁免**（维护期间代理门户 API 一并停用，静态页仍可打开）。复用 `public-paths.ts` 单一真源谓词，不另抄字面量；`/api/healthz`、`/api/configx`、`/api/adminx` 不被豁免。 |
| D5 | 维护提示与错误码 | 新增 `ErrCode.SERVICE_MAINTENANCE = 10009`；HTTP **503**，信封 `{code:10009,message:'系统维护中，请稍后再试',data:null}`（中间件抛 `ServiceUnavailableException({code,message,data:null})`，与 `jwt.middleware` 信封一致）；WS 握手 `rejectHandshake(client, 10009, '系统维护中，请稍后再试')`（尽力发 `system.error` 后断开）；`CLIENT_ACTION = TOAST` | 与 `10007`（上游不可用）/`10008`（端被停）语义区分；WS message 与 HTTP 同串（中文），即使被旧逻辑当 message-first 也不会出现英文调试串；客户端文案真源 `apps/client/src/net/copy.ts` 的 **`FIXED_COPY`**（固定文案，服务端 message 不参与）。 |
| D6 | `auth.registerEnabled` 语义与位置 | 关 ⇒ `AuthService.register()` **最开头**（取手机号短锁之前）抛 `DomainError(REGISTER_DISABLED)`；新增 `ErrCode.REGISTER_DISABLED = 11008`，HTTP **403**；登录/refresh/reauth/logout/已在线会话完全不受影响 | 在加锁与任何副作用（Redis 手机锁、查重、邀请码绑定、赠币、落库）之前拒绝；客户端固定文案「当前暂停注册，请稍后再试」。 |
| D7 | 配置读取失败语义 | 快照为 `null`（冷启动未拉到）/ 键缺失 / 值非严格 boolean ⇒ **按默认值**（维护 `false`、注册 `true`）；**拉过快照后刷新失败 ⇒ 保留 last-good 快照继续执法** | 开关是运维控制手段，不是安全边界；不能因 config-service 抖动把全站挡死。与 `client.*Enabled` 的失败语义逐字同族。⚠️ 冷启动 fail-open 与 Pod 重启/HPA 的交互见 §8 H2（**2027-01-01 第九批已提供 break-glass 兜底**：`SITE_MAINTENANCE_FAIL_CLOSED` 仅快照 `null` 且真值时按维护拦截，拿到快照以快照为准；其余服务仍按本表默认）。 |
| D8 | 客户端处置 | `copy.ts` 的 **`FIXED_COPY`** 收 `10009` / `11008`（固定文案，不受服务端 message 影响）；`connection-copy.ts` 把 `10009` 视为可重试（`canRetry=true`，与 `10007/10008` 同族），`connectionDeadCopy` 与 `connectionKickMessage` 用同源文案；不新增 ClientAction。`agent/app.js` 的 `ERROR_TEXT` 补 `10009`（代理门户会直接收到维护 503）。 | 保证 HTTP / WS `system.error`（`session.ts` 推送路径经 `playerMessage`）/ 连接遮罩 / 提示四面同串；WS 握手被拒停在 `server_rejected`，不自动循环重连。**适用范围 = 新版本客户端与代理门户**；旧版客户端未知码落中性文案（见 §7）。 |
| D9 | 管理页入口与控件 | 在 `风控安全` 配置域（`CONFIG_IA` risk 域）新增页签「紧急止血」，放两个键；两键的 label/type **必须写入 `CONFIG_CONTROLS`**（`{ label: '全站维护开关', type: 'bool' }` / `{ label: '暂停注册', type: 'bool' }`），**不得写入 `STRUCT_META`/`STRUCT_KEYS`**（那是 17 个结构化键的专属编辑器）；各自写 `CONFIG_NOTES`（作用/取值/生效/注意，注意项写明影响面与无二次确认）。 | 不新增顶层导航叶/不推倒配置树；事故时路径固定：管理页 → 风险安全 → 紧急止血。复用既有保存、草稿还原、配置变更审计（⚠️ 没有服务端「配置回滚」功能，只有草稿「还原」按钮，文案不得写「回滚」）。 |
| D10 | 可观测性 | gateway 新增计数 `maintenance_blocked_total{transport="http"|"ws"}`；拒绝时 warn 日志带 `requestPath(req)`（无 query、无头值）且**限频采样**（同一 transport 首条必打 + 每 5s 至多 1 条，计数不丢；防维护期旧端轮询刷爆日志）；`register` 拒绝复用 `user_registration_failures_total{reason="register_disabled"}`（补指标 help 的 reason 枚举）；开关变更自动进 `config_changes` 审计。 | 降级必须可观测（NFR-2.3）；不引入高基数标签（不加 userId/path 标签）；维护期 503 可能触发既有 `Http5xxRatio*` 告警——playbook 写明属预期，先看 `maintenance_blocked_total` 与开关状态。 |
| D15 | 边缘直连面 | 明确维护闸**只覆盖经网关的 `/api/*` 与 `/socket.io*`**；Caddy 直连/直出：`/admin/*`（静态，需要保留给管理员）、`/agent/*`（静态页）、`/grafana/*`、`/pay/notify/*`、`/pay/cashier/*`、`/ad/notify/*`、静态 H5 资源**均不受维护闸影响** | 避免「网关是唯一对外入口」的误述（审查 H3）；涉及支付回调/收银台/广告回调的事故须用对应业务开关/渠道侧/edge 层处理；runbook 逐条写明。 |
| D11 | 运维手册 | 新增 `docs/ops/emergency-playbook.md`，并在 `first-deploy.md` / `README` 挂链接；`deploy/monitoring/prometheus/rules/ftl-alerts.yml` 的 `WsConnectionsHigh/Critical` runbook 指向 playbook（并同步进文件清单）；保留「M0.3 既定线」历史措辞 | 把分散开关收敛成「事故 → 操作 → 验证 → 恢复」的可执行表；明确哪些不做（见 §2.2）与不覆盖面（D15）。 |
| D12 | M0.3 收口 | 更新 roadmap：暂停匹配/自动开局（已有 `game.*.enabled`）、暂停注册（本设计 `auth.registerEnabled`）、暂停登录（无独立键，用全站维护 `site.maintenanceEnabled`，影响面为全站）、WS>8000（明确不做自动，告警+HPA+人工）；订正「user-service 无配置客户端」为过时描述 | 防止以后再把「M0.3 未做」当欠账反复审计。 |
| D13 | 配置中心与 admin 硬计数 | 新增配置种子迁移 `1799700000000-EmergencyKillSwitchSeed.ts`（`INSERT IGNORE` 幂等、含 `down` 删除两行；**迁移文件不得导出辅助函数/类之外的符号**，防迁移发现闸误判）；`CONFIG_KEYS` 174→176；active/CONFIG_IA/CONFIG_NOTES 158→160；`CONFIG_CONTROLS` 条目 141→143、`BOOL_KEYS` 85→87（清单补两键）、`160 = 143 简单 ∪ 17 结构化`；`CLIENT_CONFIG_KEYS` 保持 23；`LEGACY_CONFIG_KEYS` 保持 16；同步更新 `verify-admin-static.mjs` 所有硬编码断言（229-231/324/870-907 等）与 `admin-config-tabs-probe.mjs`（新增「风控安全 → 紧急止血」真实 DOM 子用例） | 所有硬编码计数闸与文档同步在同一批提交更新；不得漏改 protocol/config-service/admin 测试。 |
| D14 | 安全边界声明 | 维护闸/注册闸均为 **ops 开关，不是安全边界**；不防伪造、不做身份校验；真正安全由鉴权/风控/限流既有机制承担 | 与 `client.*Enabled` 注释/文档口径一致，避免被误当反作弊能力。 |
| D16 | 配置快照版本单调守卫 | **终态（按 key 版本比较）**：消费服务 `ConfigCacheService` 记录每键已应用版本 `appliedKeyVersions`；`refreshOnce` 对每个 cell，`cell.version < 该 key 已应用版本` ⇒ **跳过该 cell**，同版本允许刷新；逐键合并，已有快照时全无 key 可应用才 warn 并保留旧快照。补乱序响应测试（旧版本晚到不得回退；维护开→关→开快速切换终态正确）。**历史注记**：本片 v1.1 初稿写全局 `res.version < appliedVersion` 丢弃，2026-12-26 代码审查已按 key 订正（见偏差台账代码审查收口）；当时仅修 api-gateway 与 user-service，其他服务同构竞态登记后续（见 §8 H1）。**第六批收口（2026-12-31）**：payment / room / robot / currency 四服务已按同一按 key 口径补齐，残余关闭 | 紧急闸依赖配置快照可靠；不修此竞态时，并发刷新可把维护闸从开翻回关最长 ≤60s+（审查 H1）。 |

---

## 5. 实现设计

### 5.1 协议包（`packages/protocol`）

- `src/config.ts`：
  - `CONFIG_KEYS` 追加 `'site.maintenanceEnabled'`、`'auth.registerEnabled'`（注释写清键序/种子/可见性）。
  - `parseConfigValue` 两键走 `parseStrictBoolean`（字符串 `"true"` 等非法值拒绝）。
  - 两者**不加入** `CLIENT_CONFIG_KEYS`；`LEGACY_CONFIG_KEYS` 不变。
- `src/errors.ts`：
  - `SERVICE_MAINTENANCE = 10009`（1xxxx 通用段，注释说明全站维护闸）；
  - `REGISTER_DISABLED = 11008`（11xxx 用户段，注释说明注册闸）；
  - `CLIENT_ACTION` 均映射 `TOAST`。
- 测试：`config.test.ts`（键清单与数量 174→176、解析严格 boolean）；`mahjong/profile.test.ts` 与 `mahjong/sx-protocol.test.ts` 中硬编码的 174；`errors.test.ts` `SPEC_CODES` 增两码 + 映射断言。

### 5.2 配置服务与种子（`packages/config-service`）

- 新迁移 `src/migrations/1799700000000-EmergencyKillSwitchSeed.ts`：
  - `up`：写 `site.maintenanceEnabled=false`、`auth.registerEnabled=true` 两行；`INSERT IGNORE` 幂等；
    version 取全表 MAX（照 `1799600000000-MahjongExchangeOption.ts` 骨架）。
  - `down`：按 key 删除两行。
  - 不导出辅助函数/额外类（TypeORM 迁移发现闸会误认）。
- 管理端 `GET/PUT /api/admin/config`、`config_changes` 审计与 `config:changed` 广播自然覆盖新键，无需额外代码。
- 客户端配置控制器 `GET /api/config` 不得输出两新键（`CLIENT_CONFIG_KEYS` 未变，现有精确键集测试兜底）。
- 测试与夹具（必须同步，否则红/假绿）：
  - `test/helpers/config-probe.ts` 的 `SEED` 与 `platform-config.service.test.ts` 的 `SEED`/174 行断言；
  - `admin.controller.test.ts` 的 `seedDb` 含两新键（走 `CONFIG_KEYS` 全量对比）；
  - `client-config.test` 仍为 23 键；
  - `migration.test.ts` 迁入新迁移与 up/down/幂等断言。

### 5.3 网关（`packages/api-gateway`）

- **判定服务（新）** `src/auth/site-gate.service.ts`（或并入 `ClientGateService` 的独立方法，二选一在计划中定）：
  - `maintenanceEnabled()`：读配置快照 `snapshotOrNull()`；仅值恰为 `true` ⇒ `true`；`snap === null` / 键缺 / 非严格 boolean ⇒ `false`。
  - 与 `ClientGateService` 同用 `ConfigCacheService` 的 last-good 语义，不新开连接/不新造缓存。
- **ConfigCache 版本单调守卫**：`src/config/config-cache.service.ts` 记录每键已应用版本 `appliedKeyVersions`（**终态按 key 版本比较**；历史注记：v1.1 初稿为全局 `appliedVersion`，2026-12-26 代码审查已按 key 订正）；`refreshOnce()` 跳过 `cell.version < 该 key 已应用版本` 的 cell，同版本允许刷新；已有快照且无任何 key 可应用时 warn 并保留旧快照。补乱序/快速切换测试。2026-12-31 第六批已将该按 key 守卫补齐到 payment / room / robot / currency 四服务。
- **HTTP 中间件（新）** `src/auth/maintenance.middleware.ts`：
  - 在 `app.module.ts` 中排位**最先**（先于 `ClientGateMiddleware`）：`maintenance → clientGate → jwt → adminAuth → agentAuth → rateLimit`。
  - `use()`：用 `requestPath(req)`（剥 query）；先做豁免判定（复用 `public-paths.ts` 的 `isAdminPath` / `isHealthPath` / `isClientConfigPath`，不写字面量）；
    未豁免且 `maintenanceEnabled()` 为真 ⇒ 计数器 `maintenance_blocked_total{transport="http"}` inc、限频 `logger.warn('site maintenance blocked path=...')`、抛 `new ServiceUnavailableException({ code: ErrCode.SERVICE_MAINTENANCE, message: '系统维护中，请稍后再试', data: null })`。
  - 注意 `isAdminPath` 已大小写不敏感且只匹配 `/api/admin` 边界；`isHealthPath`/`isClientConfigPath` 为精确匹配（`/api/healthz`、`/api/configx` 被拦，负对照测试钉住）；`OPTIONS` 预检不被改写（照 `client-gate.middleware.test.ts` C16）。
  - 同步更新 `test/client-gate-order.gate.test.ts` 的 `EXPECTED_ORDER`（首枚 `MaintenanceMiddleware`）与自证 `good` 字面量，保留「链上无多余成员」断言。
- **WS 握手** `src/gateway/proxy.gateway.ts`：
  - 在 `handleConnection` 中、`disconnect` 监听注册之后、端闸判定与 `verifyClient` 之前：
    若 `maintenanceEnabled()` ⇒ `maintenance_blocked_total{transport="ws"}` inc、
    `rejectHandshake(client, ErrCode.SERVICE_MAINTENANCE, '系统维护中，请稍后再试')` → return（不查 session/Redis、不调端闸）。
  - **既有 WS 连接的入局消息拦截**：C→S 监听回调里（转发前）若消息类型 ∈ `room.match / room.match.extend / room.unmatch / room.join` 且 `maintenanceEnabled()`：
    不排队、不转发；有 ack 回调则 `ack({ code: 10009, message: '系统维护中，请稍后再试', data: null })`，无 ack 则尽力 `client.emit('system.error', {version:0,payload:{code:10009,message:'系统维护中，请稍后再试'}})`；计 `maintenance_blocked_total{transport="ws"}`；限频 warn。
  - `game.*` 与 `room.leave` 继续转发（在途对局可打完/可离房）；不主动断开任何既有连接。
- **指标**：`src/metrics/maintenance.metrics.ts` 定义 `maintenance_blocked_total`（labels: `transport`），在 HTTP/握手/既有连接拦截三处 inc（同一套按 transport 计）。
- 装配/测试同步：`ProxyGateway` 若新增注入服务，`test/ws-allow-request.test.ts`、`test/client-gate.socket.test.ts`、`test/proxy.gateway.test.ts` 的 `new ProxyGateway(...)`/DI providers 同步。
- 测试见 §6。

### 5.4 用户服务（`packages/user-service`）

- `src/config/config-cache.service.ts`：新增 `registerEnabled(): boolean`：
  `const v = snapshot?.['auth.registerEnabled']?.value; return typeof v === 'boolean' ? v : true;`
  （缺失 / 坏值 / 快照空 ⇒ `true`，保持现有注册行为）；同文件加 `appliedKeyVersions` 按 key 版本单调守卫（同 D16 终态；历史注记：v1.1 初稿为全局 `appliedVersion`，2026-12-26 代码审查已订正）。
- `src/auth/auth.service.ts`：`register(dto)` 在 `acquirePhoneLock` **之前**检查：
  ```ts
  if (!this.configCache.registerEnabled()) {
    userRegistrationFailuresTotal.inc({ reason: 'register_disabled' });
    throw new DomainError(ErrCode.REGISTER_DISABLED, '当前暂停注册，请稍后再试');
  }
  ```
  （不取 Redis 锁、不查重、不绑邀请码、不发赠币、不落库；登录/refresh/reauth/logout 路径不读取该键。）
- `src/http/errors.ts`：`HTTP_STATUS[ErrCode.REGISTER_DISABLED] = 403`。
- `src/metrics/player.metrics.ts`：`user_registration_failures_total` help 的 reason 枚举补 `register_disabled`。
- 测试：`auth.service`（开关关 ⇒ 11008、零副作用：Redis `SET`/`findByPhone`/currency/agent/落库均未调用；开关开/缺省 ⇒ 原流程）；`config-cache` getter 与版本守卫；`http/errors` 状态映射；登录、refresh、reauth、logout 在开关关时仍成功；`registration-metrics.test.ts` reason 断言。

### 5.5 客户端（`apps/client`）与代理门户（`agent/`）

- `src/net/copy.ts`：`FIXED_COPY` 增加
  `[ErrCode.SERVICE_MAINTENANCE]: '系统维护中，请稍后再试'`、
  `[ErrCode.REGISTER_DISABLED]: '当前暂停注册，请稍后再试'`
  （**放 FIXED_COPY**，不放 `FALLBACK_COPY`：服务端 message 不参与，确保 `session.ts` 的 `system.error` 推送路径不会把英文/调试串展示给玩家）。
- `src/stores/auth.ts`：登录/注册失败 toast 对两新码走固定文案（若 `playerMessage` 已由 `report.message` 覆盖，则照 `10008` 先例改为客户端文案为准；实现计划中确定落点，行为契约 = 固定中文文案）。
- `src/net/connection-copy.ts`：
  - `connectionDeadCopy`：`canRetry` 增加 `deadCode === SERVICE_MAINTENANCE`；文案分支走 `authErrorMessage(..., '连接')`；
  - `connectionKickMessage`：`10009` 返回同源文案。
- `agent/app.js`：`ERROR_TEXT` 增加 `10009: '系统维护中，请稍后再试'`（代理门户直收维护 503；静态页仍可打开但 API 被拒）。
- 测试：`copy-coverage.test.ts` 的关键码归属硬编码加入 10009/11008 必须在 FIXED、不得在 MESSAGE_FIRST，并加「`playerMessage(10009,{context:'action',serverMessage:'site maintenance'})` 返回中文固定文案」负对照；`auth-error-copy.test.ts`；`connection-copy` / `connection-dead` 对 10009 的 `canRetry`/文案/不自动死循环断言；`source-boundary` 不受影响。旧的 10008/10007 行为不回归。

### 5.6 管理后台（`admin/`）

- `admin/app.js`：
  - `CONFIG_IA` 的 `risk` 域 `tabs` 追加 `{ id: 'emergency', name: '紧急止血', keys: ['site.maintenanceEnabled', 'auth.registerEnabled'] }`；
  - `CONFIG_CONTROLS` 增加两键（**不是 `STRUCT_META`**）：
    `'site.maintenanceEnabled': { label: '全站维护开关', type: 'bool' }`、
    `'auth.registerEnabled': { label: '暂停注册', type: 'bool' }`；
  - `CONFIG_NOTES` 增加两条（作用/取值/生效/注意：全站维护只拦新+拦入局动作、不踢在途；管理面/健康/配置豁免；边缘直连面不在覆盖内；配置中心故障语义；注册闸不影响登录；操作前核对影响面，无二次确认）；
  - `STRUCT_META` / `STRUCT_KEYS` 不动。
- `scripts/verify-admin-static.mjs`：按 D13 更新全部硬编码计数与清单（`protoSet` 176、`activeProtoSet`/`iaKeySet`/`noteKeys` 160、`entries.size` 143、`BOOL_KEYS` 87 并在清单中补两键、`160 = 143 简单 ∪ 17 结构化`、控件分类合计），并在 risk 域断言追加「紧急止血」页签与两键。
- `scripts/admin-config-tabs-probe.mjs`（或新增 probe）：增加「风控安全 → 紧急止血」页签真实 DOM 子用例（渲染出 bool 开关而非 JSON 输入框、改值保存/还原），防 B1 类渲染错误；把新 probe 挂进既有验证脚本/命令。
- 现有配置保存、草稿还原、审计、角色门面自动生效（新键为非凭据 bool，`super_admin|operator` 可写，按既有配置写权限策略）。

### 5.7 文档与运维

- 新 `docs/ops/emergency-playbook.md`：
  - 总原则：先判断「是否影响资金/数据/全站」，再选最小开关；每次操作记录时间/操作人/变更键；
  - 事故 → 动作矩阵（至少覆盖：全站维护、暂停注册、停某玩法/变体/场次、停补位、停充值/提现、停端点闸、WS 过载、回滚与备份恢复）；
  - 每条含：管理页路径、预期效果、不受影响的范围、验证命令、恢复步骤；
  - 明确边界：维护闸只覆盖 `/api/*` 与 `/socket.io*`（D15 列表不受影响）；既有连接入局动作被拦、在途动作放行、断线玩家无法重连；维护期间 5xx 告警可能响（预期）；配置中心不可达冷启按默认值（**第九批：api-gateway 可设 `SITE_MAINTENANCE_FAIL_CLOSED=1` 在快照未到达前 fail-closed，见 playbook break-glass 节**）；维护开启期间避免滚动发布/扩缩容（未设 break-glass 时新 Pod 冷启快照未到达前会 fail-open，须确认日志 `config snapshot applied (version=…)` 且版本不早于变更）；管理员在 Redis 故障时也受既有 admin 限流 fail-closed 影响，降级走回滚/直连排查；旧版客户端预期表现（中性文案、无重连风暴）。
  - 维护开启前/后 checklist 与验收命令。
- `docs/design.md`：§7.5 配置表新增两键；§11.2 错误码表新增 `10009`/`11008`；§7.1/§5.4 补维护闸说明（引用本 spec）。
- `docs/games/mahjong.md`（唯一硬文档闸：`packages/shared/src/mahjong/doc-sync.test.ts` 要求 §8 写「全平台配置键共 174 个」）：同步为 176，并改 `doc-sync.test.ts` 的 174 断言。
- `docs/client-protocol.md` 错误码表（`apps/client/test/protocol-doc-sync.test.ts` 双向精确集合）：新增 10009/11008 两行。
- `docs/superpowers/plans/2026-10-02-post-mvp-roadmap.md`：M0.3 收口记录（D12）。
- `docs/ops/first-deploy.md` / `README`：挂 playbook 链接（若结构合适）。
- `deploy/monitoring/prometheus/rules/ftl-alerts.yml`：`WsConnectionsHigh/Critical` runbook 指向 playbook（保留 M0.3 历史措辞）。
- 偏差台账：登记「其他服务 ConfigCache 同类版本竞态」与「旧客户端 10009 中性文案」为已知边界/后续项。（前者已于 2026-12-31 第六批关闭：payment / room / robot / currency 四服务已补齐按 key 版本守卫；config-service 无副本。）

---

## 6. 测试判据

| 层 | 判据（正/负对照） |
|---|---|
| protocol | `CONFIG_KEYS` 恰 176 且含两新键；两键严格 boolean（`'true'`/`1`/`null` 拒）；`CLIENT_CONFIG_KEYS` 仍 23 且不含两键；`ErrCode` 全集与 §11.2 一致（含 10009/11008）；`CLIENT_ACTION` 两码均 TOAST；`mahjong/profile.test`、`sx-protocol.test` 的 174 同步。 |
| config-service | 迁移 up 写入两键种子（维护 false/注册 true）、`INSERT IGNORE` 幂等、down 删除；管理接口可写两键并记入 `config_changes`；`GET /api/config` 不含两键；`SEED`/`platform-config.service.test` 同步且非假绿。 |
| api-gateway HTTP | 维护关 ⇒ 原行为；开 ⇒ 普通路径 503 + `{code:10009,message,data:null}`；`/api/admin/*`、`/api/health`、`/api/health/live`、`/api/config`、`/api/config/boot` 放行；`/api/healthz`、`/api/configx`、`/api/adminx`、`/api/agent/*` 被拦；带 `?query` 的路径判定与日志不含 query；`OPTIONS` 预检不被改写；快照 null/键缺/坏值 ⇒ 放行；先于端闸（两者都关时返回 10009 而非 10008）；计数与限频 warn；配置快照 last-good 保持；**乱序旧版本响应不回退快照**；维护开→关→开快速切换终态正确。 |
| api-gateway WS | 维护开 ⇒ 握手拒绝 10009（用有效 token，断言 `session.isActive`/`clientGate.allows` 未调用；不增 `client_gate_blocked_total`）；维护关+端闸关 ⇒ 10008 反向对照；只发 disconnect 未送达 `system.error` 时客户端仍进 dead、不自动重连、文案中性；**已有连接**：维护开启后不被断开，`game.play` 等继续转发到下游，`room.match`/`room.join` 被拦（ack 回 10009、不转发、计数 +1），`room.leave` 可发。 |
| user-service | 注册闸关 ⇒ 11008/403、未调用 Redis `SET`（手机锁）、未 `findByPhone`、未调用 currency/agent/落库；注册闸开/缺失/坏值 ⇒ 原注册成功；登录、refresh、reauth、logout 在注册闸关时照常成功；`config-cache` 版本守卫乱序测试；metrics reason 计数。 |
| client / agent | 两新码在 `FIXED_COPY`（不在 MESSAGE_FIRST）；`playerMessage(10009,{serverMessage:'site maintenance'})` 返回中文固定文案；登录/注册失败展示固定文案；10009 连接遮罩文案 + `canRetry=true` + 不自动重连风暴；10008/10007 行为不回归；`agent` 的 `ERROR_TEXT` 含 10009；`protocol-doc-sync` / `copy-coverage` 全绿。 |
| admin | `verify-admin-static.mjs` 全绿（新计数 176/160/143/87、页签/备注/控件）；`admin-config-tabs-probe.mjs` 真实 DOM 子用例验证「紧急止血」页签渲染为 bool 开关并可保存/还原。 |
| 真栈/conformance | 扩展 `tools/conformance`（如 `slice-26-client-gate` 增加维护闸/注册闸场景，或新增 slice 并更新 `slice-07.4-pipeline` 文件集/baselines）：维护开 ⇒ 普通 HTTP 503/10009、WS 新连拒绝、管理面与健康检查可用、既有对局继续；注册闸关 ⇒ 注册 11008 而登录成功；配置广播后 ≤60s 生效。 |
| 手工验收（上线前） | 管理页开维护 ⇒ 普通请求 503/10009、新 WS 被拒、管理接口与健康检查正常、已开牌桌可继续到结束、断线玩家重连被拒（预期）；关维护恢复；关注册后注册被拒而登录正常；记录为手工验收项。 |

---

## 7. 错误处理与边界

| 场景 | 行为 |
|---|---|
| config-service 冷启动不可达（网关/用户服务尚未拿到快照） | 维护按 `false`、注册按 `true`（保持现有行为）；不因配置中心故障扩大事故。⚠️ Pod 重启/HPA 扩容期间同理 ⇒ 维护开启时避免滚动发布/扩缩容（playbook）。**【第九批】api-gateway 维护闸可设 `SITE_MAINTENANCE_FAIL_CLOSED=1`：仅快照 `null` 时按维护拦截、拿到快照后以快照为准（注册闸仍不在此 env 范围）** **【第十批】另增：注册闸 `AUTH_REGISTER_FAIL_CLOSED`（user-service，仅快照 null 且真值 ⇒ 注册 403/11008）、端闸按端两个独立 env `CLIENT_APP_FAIL_CLOSED` / `CLIENT_H5_FAIL_CLOSED`（api-gateway，仅快照 null 且对应端真值 ⇒ 该端 10008；保留两键独立）；均快照到达以快照为准、有 last-good 忽略 env；env 未设/空串/非法维持本表默认** |
| 维护已开启，随后 config-service 抖动/拉取失败 | last-good 快照继续执法，维护不失效；配置中心恢复后按安全网/推送刷新 |
| 并发刷新乱序返回旧快照 | `cell.version < 该 key 已应用版本` ⇒ 跳过该 cell（同版本允许刷新）；已有快照且无任何 key 可应用 ⇒ warn 并保留旧快照，不回退维护/注册状态（D16 终态按 key 口径；历史注记：v1.1 初稿为全局 `res.version < appliedVersion`，2026-12-26 代码审查已订正；其他服务同类竞态由 2026-12-31 第六批补齐后关闭） |
| 配置键被写成非法值（字符串数字等） | 写入侧 `parseStrictBoolean` 拒绝；读取侧非 boolean 按默认值 |
| 管理员自己被维护挡在门外 | `/api/admin/*` 豁免；管理页静态由 edge 直出；`/admin` 不受网关中间件影响。⚠️ Redis 故障时既有 `HttpRateLimitMiddleware` 对 admin 也 fail-closed ⇒ 走回滚/直连排查（playbook） |
| 监控/编排探针 | `/api/health`、`/api/health/live` 精确豁免；`/api/healthz` 不被豁免 |
| 已在线玩家/对局 | 既有 WS 不主动断开；在途 `game.*`/`room.leave` 放行；新 REST、新 WS 握手、既有连接的 `room.match/room.match.extend/room.unmatch/room.join` 被拒 10009；**在途对局中 WS 断线的玩家无法重连回局**（握手被拒）——文档/playbook 明确；需允许重连的维护改用单玩法/场次开关或低峰窗口 |
| 在途房间等待开局 | 维护期间既有连接不能 `room.match`/`room.join`；已在房间的 `game.*` 放行；`room.leave` 放行 |
| 旧客户端/未带端标识客户端 | 维护闸不依赖端标识，一律拦截（解决 `client.*Enabled` fail-open 缺口）；旧版客户端收到未知 10009 显示中性文案（非中文固定文案），WS 断线走通用「连接被终止」文案、不自动重连——属预期，playbook 写明 |
| 路径大小写/近邻路径 | 复用 `public-paths.ts` 判定：`isAdminPath` 大小写不敏感且按 `/api/admin` 边界；健康/配置为精确匹配；判定前先 `requestPath` 剥 query |
| 重复请求/重试 | 中间件无状态；503 不改变服务端状态；客户端重试在恢复后自然成功 |
| 代理门户 | `/api/agent/*` 不豁免，维护期间代理 API 一并停用（静态页可打开，登录/操作报 10009）；管理端代理处置功能在 `/api/admin/*` 下不受影响 |
| 边缘直连面 | `/pay/notify/*`、`/pay/cashier/*`、`/ad/notify/*`、`/admin/*`、`/agent/*` 静态、`/grafana/*`、静态 H5 资源不受维护闸影响（D15）；涉及这些面的事故用业务开关/渠道侧/edge 处理 |
| 监控告警副作用 | 维护期间普通请求 503 可能触发 `Http5xxRatioHigh/Critical`；playbook 写明先看 `maintenance_blocked_total` 与开关态；warn 日志限频采样防洪水 |
| 恶意探测/伪造 | 维护闸不是安全边界；不依赖任何客户端自报值；不做 IP 白名单 |

---

## 8. 风险与缓解

1. **误把维护闸当「踢人/停服」**：runbook 与 `CONFIG_NOTES` 明确「拦新+拦入场动作、不踢在途」；需要立即停服时走 K8s scale/回滚/止血升级步骤。
2. **中间件顺序/豁免写错导致管理员被锁或探针误杀**：复用单一真源谓词 + 逐路径正负对照测试 + 真栈验收。
3. **跨包计数/清单漏改**：协议/config-service/admin/脚本硬编码计数较多，按 D13 同一批提交全量跑校验（含 `doc-sync`/`protocol-doc-sync`/`verify-admin-static`）。
4. **客户端新错误码处理不一致**：客户端文案真源 `copy.ts` 的 `FIXED_COPY` + 连接死态同源；新增测试覆盖四面与旧端行为。
5. **注册闸放置过晚造成副作用**：必须在加锁/查库/绑码/发币之前拒绝；测试断言零副作用。
6. **误以为 WS>8000 已自动保护**：文档/roadmap 明示「只告警 + HPA + 人工」；alert runbook 指向 playbook。
7. **配置快照竞态（H1）**：D16 在网关与 user-service 加按 key 版本单调守卫并测乱序；其他服务同类竞态（payment / room / robot / currency 四服务；config-service 仅为发布方、无副本——历史注记：v1.1 曾误写「config 副本」）作为后续项登记，不阻塞本设计。**2026-12-31 第六批已全部补齐并关闭该残余**（见 `docs/superpowers/specs/2026-12-31-config-cache-consistency-design.md`）。
8. **冷启动 fail-open × Pod 重启/HPA（H2）**：**2027-01-01 第九批已关闭维护闸冷启 fail-open**——新增 `SITE_MAINTENANCE_FAIL_CLOSED`（仅快照 `null` 且严格真值 `1`/`true` 时按维护拦截；拿到快照后以快照为准/自动解除；有 last-good 快照忽略 env；compose/k8s 已加空默认透传通道；启动 + 5s 限频状态 warn）。**【第十批已关闭注册闸/端闸同类冷启 fail-open】**：`AUTH_REGISTER_FAIL_CLOSED`（user-service）与端闸按端两个独立 env `CLIENT_APP_FAIL_CLOSED` / `CLIENT_H5_FAIL_CLOSED`（api-gateway；保留两键独立），语义同族（仅快照 null 且严格真值拦截、快照到达按快照、last-good 忽略 env、compose/k8s 透传、启动/5s 限频状态 warn 不回显值）。**残余/建议**：非维护期误设 + 冷启不可达会拦普通流量（有 warn 可辨识，维护结束应摘除）；只作用 api-gateway；playbook 仍建议维护期间避免滚动发布/扩缩容并核对新 Pod `config snapshot applied (version=…)` 日志。
9. **边缘直连面遗漏（H3）**：D15 与 playbook 逐条列明不在维护闸覆盖内的面。
10. **503 告警/日志洪水（H6）**：warn 限频采样 + playbook 预期说明；`Http5xxRatio*` 规则调优不在本期范围（如误报持续再立项）。

---

## 9. 涉及文件（预估）

- `packages/protocol/src/config.ts`、`config.test.ts`、`mahjong/profile.test.ts`、`mahjong/sx-protocol.test.ts`、`errors.ts`、`errors.test.ts`
- `packages/config-service/src/migrations/1799700000000-EmergencyKillSwitchSeed.ts`、`test/helpers/config-probe.ts`、`test/platform-config.service.test.ts`、`test/admin.controller.test.ts`、`test/client-config.test.ts`、`test/migration.test.ts`
- `packages/api-gateway/src/auth/site-gate.service.ts`（或等价）、`auth/maintenance.middleware.ts`、`auth/public-paths.ts`（如仅复用则不改）、`config/config-cache.service.ts`、`app.module.ts`、`gateway/proxy.gateway.ts`、`metrics/maintenance.metrics.ts`、`test/maintenance.middleware.test.ts`、`test/client-gate-order.gate.test.ts`、`test/config-cache.test.ts`、`test/ws-allow-request.test.ts`、`test/client-gate.socket.test.ts`、`test/proxy.gateway.test.ts`
- `packages/user-service/src/config/config-cache.service.ts`、`auth/auth.service.ts`、`http/errors.ts`、`metrics/player.metrics.ts`、对应测试（含 `registration-metrics.test.ts`）
- `apps/client/src/net/copy.ts`、`stores/auth.ts`、`net/connection-copy.ts`、`test/copy-coverage.test.ts`、`test/auth-error-copy.test.ts`、`test/connection-copy.test.ts`/`connection-dead.test.ts`
- `agent/app.js`（ERROR_TEXT）、`scripts/verify-agent-static.mjs`（若涉及）
- `admin/app.js`、`scripts/verify-admin-static.mjs`、`scripts/admin-config-tabs-probe.mjs`
- `tools/conformance/src/slices/slice-26-client-gate.ts`（或新 slice）、pipeline/baselines 相关文件
- `docs/ops/emergency-playbook.md`、`docs/ops/first-deploy.md`、`README.md`、`docs/design.md`、`docs/client-protocol.md`、`docs/games/mahjong.md`、`packages/shared/src/mahjong/doc-sync.test.ts`、`docs/superpowers/plans/2026-10-02-post-mvp-roadmap.md`、`deploy/monitoring/prometheus/rules/ftl-alerts.yml`、`docs/superpowers/plans/deviation-ledger.md`

---

## 10. 审查记录

### 2026-12-26 独立对抗审查（reviewer 子代理）

审查结论：方案方向成立；核实了现有计数（174/158/23/16）、`public-paths` 谓词、中间件顺序、WS 握手位次、
ConfigCache last-good 语义、注册位次、迁移时间戳/模式、admin 权限、探针豁免等描述准确。
提出 3 阻断 / 8 高 / 若干低，均已处置并入本修订（v1.0 → v1.1）：

- **阻断 1（已修）**：D9/§5.6 原把两新 bool 键写进 `STRUCT_META`，会走结构化编辑器/渲染成 JSON 输入框且静态闸必红；改为写入 `CONFIG_CONTROLS`（`{label,type:'bool'}`），`STRUCT_META`/`STRUCT_KEYS` 不动。
- **阻断 2（已修）**：D13 补全 admin 硬计数清单：`CONFIG_CONTROLS` 141→143、`BOOL_KEYS` 85→87 + 清单、`160 = 143 简单 ∪ 17 结构化`、`verify-admin-static` 全部硬编码点与 `admin-config-tabs-probe` 新页签真实 DOM 用例。
- **阻断 3（已修）**：10009 文案契约矛盾；明确两码进 `copy.ts` 的 `FIXED_COPY`（固定文案，服务端 message 不参与），WS 拒绝 message 用中文同串，补 `copy-coverage` 关键码归属与「server message 为 `site maintenance` 仍返回中文」负对照；`session.ts` 推送路径经 `playerMessage` 不会展示英文。
- **高（已处置）**：H1 ConfigCache 版本单调守卫（D16，网关 + user-service，乱序测试；其余副本登记后续）（2026-12-26 代码审查改为按 key 版本比较；2026-12-31 第六批补齐 payment / room / robot / currency 四服务，残余关闭）；H2 冷启动 fail-open × Pod 重启/HPA 写入 playbook/风险；H3 边缘直连面（D15 明确不在维护范围）；H4 既有 WS 连接入局动作拦截 + 断线无法重连边界（D3/§7/playbook）；H5 机械闸/夹具/DI/conformance 清单补全（含 `mahjong.md` 174 硬闸、`client-protocol.md` 双向错误码闸、`client-gate-order.gate`、`ws-allow-request` 等）；H6 503 告警与 warn 洪水（限频采样 + playbook；`http_requests_total` 是否计入中间件响应需真栈核对）；H7 旧客户端/代理门户适用范围（目标 3 限定新版、`agent/app.js` 补 10009、旧端预期）；H8 测试判别力负对照补全（只 disconnect 无 system.error、真实既有连接转发、乱序快照、有效 token 断言未查 session/端闸、注册零副作用含 Redis SET/findByPhone、requestPath 剥 query/OPTIONS、doc-sync/probe）。
- **低（已采纳）**：管理页无服务端回滚（改「保存/草稿还原/审计」）；迁移两行且不导出辅助符号；alert yml 纳入文件清单并保留历史措辞；用户指标 reason 枚举补 `register_disabled`；中间件用 `ServiceUnavailableException` 信封与 `requestPath`；补充管理员在 Redis 故障下也被既有 admin 限流 fail-closed 的降级说明；roadmap 订正「user-service 无配置客户端」过时描述；不再宣称「管理员总能进管理页」。
