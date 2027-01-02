# 紧急止血运维手册（Emergency Playbook）

> 适用：线上出现资损、异常注册、某玩法/场次故障、支付/退款异常、连接过载等需要快速止损的场景。
> 配套设计：`docs/superpowers/specs/2026-12-26-emergency-kill-switch-design.md`。
> 所有止血开关都在 **管理页**（`https://<域名>/admin`）配置中心保存后热生效（正常秒级，最晚 ≤60s），
> 变更自动写入「审计 → 配置变更」；**没有服务端配置回滚，草稿可点「还原」，已保存的值需手动改回**。

## 0. 总原则

1. 先判断是否涉及**资金/数据/全站**，再选**最小**开关，不要一上来关全站。
2. 操作前核对影响面；每次操作记录：时间、操作人、变更键、旧值→新值。
3. 只拦新建/入场，**不踢在途**是绝大多数开关的共同语义（在途对局/订单继续走完）。
4. 恢复时按相反顺序逐个回开，并验证 `GET /api/admin/config` 读回值 / 健康检查 / 真实玩家路径。

## 1. 事故 → 开关速查表

| 事故类型 | 管理页路径 | 操作 | 预期效果 | 不受影响 |
|---|---|---|---|---|
| **全站紧急停新**（严重资损/被攻击/重大故障） | 风控安全 → 紧急止血 | `site.maintenanceEnabled = true` | 非豁免 HTTP 请求 `503 + 10009`；新 WS 握手被拒 `10009`；既有 WS 上 `room.match/room.match.extend/room.unmatch/room.join` 被拒；`game.*` 与 `room.leave` 继续 | 豁免仅**精确**路径：`/api/admin/*`、`/api/health`、`/api/health/live`、`/api/config`、`/api/config/boot`（`/api/healthz`、`/api/configx` 等不豁免）；已在线对局/在途动作继续；**断线玩家维护期无法重连回局** |
| **批量注册 / 薅赠币** | 风控安全 → 紧急止血 | `auth.registerEnabled = false` | 新注册 `403 + 11008`（在手机号锁/查重/邀请码/赠币/落库之前拒绝） | 登录、refresh、reauth、logout、已在线会话照常 |
| **某玩法/变体规则或结算故障** | 玩法 → 对应玩法/变体 → 顶部玩法开关卡（麻将组总闸在「麻将总览」） | 关 `game.<玩法>.enabled` 或对应变体 `enabled`（麻将七变体（含二人麻将）各有开关；域总闸 `game.mahjong.enabled`） | 新匹配/新建/加入被拒 `12012`；匹配票保留，重开后继续 | 进行中对局；其他玩法 |
| **某场次（免费/金币/好友房）异常** | 玩法 → 对应玩法 → 场次开关 | 关 `freeRoomEnabled` / `goldRoomEnabled` / `friendRoomEnabled` 等 | 对应场次拒绝新匹配/新房（`12010`/`12006`） | 其他场次与在途对局 |
| **金币场/台费/抽水异常** | 玩法 → 对应玩法 → 场次开关 / 金币场经济 | 关 `goldRoomEnabled`；必要时 `rakePercent` 调回 0 / `entryMultiplier` 调高 | 停止新增金币场对局 | 免费场、在途金币局 |
| **充值异常/渠道故障** | 支付与提现 → 充值 | `pay.rechargeEnabled = false` | 新建充值单被拒 `15008` | 在途订单继续由回调/扫描收敛 |
| **提现异常/打款人力不足** | 支付与提现 → 提现 | `pay.withdrawEnabled = false`；或调低 `withdrawMinCoins`/`withdrawMaxCoinsPerOrder`/`withdrawDailyMaxCoins` | 新提现申请被拒 `15003` / 超限 `15004` | 已提交申请按审核/超时流程走完 |
| **机器人异常/补位成本过高** | 玩法 → 对应玩法 → 场次开关 | 关 `freeBotFillEnabled` / `goldBotFillEnabled` | 不再补机器人；真人等待到点 `12007` | 真人匹配与其他功能 |
| **某客户端版本/端事故** | 风控安全 → 客户端接入 | 关 `client.appEnabled` / `client.h5Enabled` | 带端标识请求/握手被拒 `403/10008`（软开关：**未带标识的旧端/脚本不受控**） | 另一端点与未识别流量 |
| **每日救助/广告异常** | 货币经济 → 经济与救助 | `currency.reliefEnabled = false` | 救助入口隐藏/领取被拒 `14004` | 其他功能 |
| **记牌器异常** | 玩法 → 斗地主 → 对局辅助 | `game.doudizhu.cardCounterEnabled = false` | 客户端入口不渲染、累积器不启动 | 对局 |
| **风控误杀** | 风控安全 → 设备与匹配风控 / 风控视图 | 关 `risk.predicate.sameDevice/sameIp` 或 `risk.autoThrottle`；人工处置/解绑 | 停止对应谓词/自动限流；解封走人工 `unban` | 其他风控面 |
| **WS/连接过载** | —— | 看 Grafana / 告警 `WsConnectionsHigh/Critical`（4000/8000）；K8s HPA 按连接数自动扩缩；人工决定扩容/限流；极端时才用全站维护 | 本设计**不做**自动暂停登录；自动拒登不降低已有连接负载 | 已有连接 |
| **版本级事故** | —— | `bash scripts/deploy/rollback.sh <tag>` 秒级回滚镜像 | 回到上一 tag | 按发布回滚流程 |

### 设备解绑后的连接/会话语义（2026-12-31 设备绑定片；第十二批注记）

- 管理端「解绑设备」（`DELETE /api/admin/risk/users/:userId/device-binding`）成功（200）后：删绑定行 + 写 `device_unbind` 审计 +
  DEL `risk:binding:{userId}` 缓存 + 发布 `session:revoked { userId, reason:'device_unbind' }`。该用户在本实例的全部本地 WS 会收到
  `system.error { code:10004, message:'登录状态已失效，请重新登录', reason:'revoked' }` 并被断开；客户端清本地会话回登录页
  （protocol/client 零改动，复用 `revoked` 文案）。
- **只踢 WS，不吊销令牌**：解绑不是凭据撤销，不改 `session:*`/版本键。旧设备若持有有效 refresh（客户端刷新恒带 deviceId）或密码，
  可在解绑后的下一次 refresh/登录**静默重新首绑回旧设备**，新设备随后登录反而 11005（既有首绑语义，U9 接受残余）。
- **丢设备 / 盗号**：不要只做解绑——配合「玩家详情 → 重置密码」（全量 `revokeAll`）或封禁；解绑后尽快让新设备登录/刷新以完成绑定。
- **迟到/重投事件**：`device_unbind` 无 version/sid 过滤，按 userId 踢全部本地连接；若事件延迟到达，新设备刚建连的会话可能被踢断
  （重登即可，无数据/状态损失）；多设备/多侧登录场景同被全踢。
- **失败语义**：DB 事务为真相；提交后 DEL 缓存与 publish 均 best-effort（失败只 warn，不改变 200 响应、不回滚解绑）；
  Redis 故障/旧网关滚动窗口（旧版 `session:revoked` 解析只认 4 个 reason，会忽略 `device_unbind` 不踢）登记残余；
  pub/sub at-most-once 丢事件不补投（旧连接留至客户端断开/重连或空闲回收）。
- 其他风控动作维持：ban 已发布 `banned` 踢线；unban/throttle/unthrottle/dismiss 不踢线。
- **【2027-01-02 第十三批注记 · 旧设备 7d 拒绝与迟到事件收敛】**（C8/C10）：
  - 解绑提交后（设备绑定总开关 `risk.deviceBindingEnabled` 开时）先写 `risk:unbind:{userId}`=旧 deviceId（TTL **7d**=refresh 生命周期），再 DEL `risk:binding:{userId}`，再发布 `session:revoked {userId, reason:'device_unbind', at}`。无绑定行时 REST `checkOrBind` 与网关 WS 握手同口径：**旧设备（标记===本机）⇒ 11005「账号已绑定其他设备」**；新设备允许首绑并在成功后清标记；无 `deviceId`/Redis 故障 fail-open；开关关不写新标记（但不会清理既有 `risk:binding`/`risk:unbind` 键）。
  - **用户可见影响**：解绑后**原设备（含唯一设备）7d 内登录/刷新/握手均被拒（11005）**；无管理员清除标记接口——误操作请等待 TTL 到期、改用新设备，或耦合「重置密码/封禁」。重复解绑只覆盖为最近一次 `previousDeviceId`（更早设备不受限）；标记过期后旧密码仍可再首绑（残余；丢设备/盗号仍须重置密码或封禁）。
  - 迟到/重投事件：`banned` 与 `device_unbind` 内部事件带可选 `at`（发布前捕获 epoch ms），网关按连接 JWT `iat` 跳过 `iat*1000 > at` 的新会话（解绑/封禁后新登录不误踢）；缺 at/iat 回退全踢；同秒边界（事件同秒内新登录仍可能被踢）与跨节点时钟依赖 NTP；`banned` 不重查封禁旗（unban 后 iat 早于事件时间的旧连接仍会被踢）；旧网关忽略未知 `at` 仍全踢、旧 user-service 不发 `at`（滚动窗口残余）。
  - 失败/残余：COMMIT→SET 窗口、SET/DEL 失败、DEL 失败时 binding 键残留优先于标记、滚动升级旧网关不读 `risk:unbind`（旧 access 仍可握手/旧设备可首绑）、标记过期后回抢；均只影响首绑迁移窗口，不影响钱/账号数据。
  - **【2027-01-02 第十四批注记 · 解绑标记管理手柄】**管理玩家详情/风控详情卡展示 `unbindMarker`（旧设备 + 剩余 TTL；`remainingTtlMs=null` 显示「TTL 未知/已过期」；`binding=null` 也显示）；新增 `DELETE /api/admin/risk/users/:userId/device-unbind-marker`（网关 policy P-r6 严格单段 `super_admin|operator`；只 DEL `risk:unbind:{userId}`，不删绑定行/不改 `risk:binding`/不动令牌/不 revokeAll/不踢线/不改开关）；无标记读成功空 ⇒ 幂等 200 no-op 不审计不 DEL（marker 缺失不 404）；有标记/读失败 ⇒ 先写 `risk_actions(action='unbind_clear', detail={previousDeviceId, readFailed})` 审计（失败 500 且不 DEL）→ DEL（失败只 warn，仍 200 `{ok:true}`；UI 提示「已提交清除（请刷新核实）」）；清除后旧设备可再次首绑（若已有新绑定行则新绑定闸仍 11005）。残余：审计与 DEL 非原子（DEL 失败审计已落但标记仍在）、`get`/`pttl` 展示读失败按 null、滚动升级旧网关无新 route 404/旧 policy 403/旧 user-service 无字段（窗口期勿操作）。**【2027-01-03 第十五批注记 · 原子读取与审计 outcome】**标记读取改为单段 Lua（`READ_UNBIND_MARKER_LUA`：`get`+`pcall pttl` 一次返回；空串按旧语义 `{deviceId:''}`、`get`/wrongtype 异常/非字符串/畸形返回 ⇒ `readFailed=true`、`pttl` 失败 ⇒ deviceId+`remainingTtlMs:null`+warn 含原因；无新 Redis 键；旧 pod 两跳/新 pod Lua 兼容）；清除审计 detail 增 `outcome`：`attempted`（INSERT 初始/进程中断/UPDATE 失败）→ `cleared`（DEL 命令成功返回，不保证此后无并发新标记，需刷新核实）或 `del_failed`（DEL 抛错）；INSERT 失败仍 500 不 DEL，UPDATE 失败/0 行/无 insertId 只 warn 保留 attempted；审计→DEL→UPDATE 非事务原子/重试若标记仍在再写审计行/旧行无 outcome 兼容；响应仍 200 `{ok:true}`、无标记 no-op/缺标记不 404/不删绑行/不动令牌/不 revokeAll 不变；审计 detail 同一请求内回填为服务端受控例外（不接受外部修改）。

### 退款 unknown 双付风险与滞留告警处置（2027-01-03 第十五批注记）

- **unknown 驳回**：`unknown:` 行（渠道结果未知，可能已退款）驳回须先登录支付宝商户后台核对该笔未退款，再在管理页强警示弹窗填写核对说明确认（服务端要求 `confirmUnknownRisk:true` 且 `note` 非空；未确认 409/15009、空说明 400，行保持原态、零回滚）；确认后执行 `refund_rb`（rb 失败会覆盖 `unknown:` 标记并进入循环⑦自动重试；rb 成功保留 `unknown:` 标记）。**不自动重退/不自动回滚渠道事实/不自动改本地状态**。
- **告警 `PaymentRefundUnreconciled`**（critical，for 10m）：gauge `payment_refund_unreconciled{state}` 五态——`approved_cas_miss`、`approved_no_marker`、`rejected_cas_miss`、`rejected_unknown`、`approved_unknown_stale`（超 72h approved+unknown）。管理页「支付 · 退款审核」按 `reconcile=cas_miss|unknown|stalled_approved` 筛选查看 `lastError`/`channelRefundNo` 与状态；核对 `currency_ops` 的 `refund:<no>`/`refund_rb:<no>` 锚与支付宝商户后台。
- **恢复判据**：本批不新增管理面人工终态处置手柄（D2=A）。人工核渠道后按工单由 DBA 只读确认并手工修订本地行/标记；告警持续至对应 gauge 状态归零（**不自动清除**）；未结案期间接受告警常响作为未结案提醒。`refreshRefundGauges` 容错只 error 日志（统计读持续失败时 gauge 告警可能假阴性，error 日志为线索）。

> **登录-only 需求**：没有独立「暂停登录」键；要停新登录用全站维护 `site.maintenanceEnabled`（影响面为全站），
> 或临时调整账号/风控处置。只停注册用 `auth.registerEnabled`。

## 2. 全站维护操作 SOP

1. 确认当前值：`curl https://<域名>/api/admin/config -H "Authorization: Bearer <admin-token>"`（或管理页查看；`X-Admin` 由网关注入，客户端无需自带）。
2. 管理页 → 风控安全 → 紧急止血 → 打开 `全站维护开关` → 点该行「保存」。
3. 验证：普通接口（如 `POST /api/auth/login`）返回 `503` + `{"code":10009,"message":"系统维护中，请稍后再试","data":null}`；
   管理页/管理 API 仍可操作；`/api/health`、`/api/health/live` 仍 200；Grafana `maintenance_blocked_total{transport="http"|"ws"}` 增长。
4. 恢复：关闭 `全站维护开关` 保存 → 验证普通接口恢复；观察 `maintenance_blocked_total` 不再增长。
5. **finally 复原**：任何中断/报错后必须确认 `site.maintenanceEnabled=false`、`auth.registerEnabled=true`。

### 全站维护的已知边界（务必知情）

- **不主动踢线**：已建立 WS 连接保持连接；在途对局 `game.*` 与 `room.leave` 继续放行；但既有连接的入局类消息
  （`room.match`/`room.match.extend`/`room.unmatch`/`room.join`）被拒 `10009`。
- **维护前已入队的匹配票**：匹配器仍可能为这些票开出房间并推 `room.matched`，随后客户端自动 `room.join` 被拒 `10009`
  （不会真正开局，但玩家会收到一次 10009 且留下待回收房间）—— 需要彻底停匹配时同时关对应玩法/场次开关。
- **在途对局中断线的玩家无法重连回局**（新握手被拒 `10009`）。需要允许重连/对局敏感的维护，请改用
  「单玩法/场次开关」或选低峰窗口。
- **不覆盖 Caddy 直连/直出面**：`/pay/notify/*`（支付宝回调）、`/pay/cashier/*`（收银台桥接页）、
  `/ad/notify/*`（广告回调）、`/admin/*`、`/agent/*` 静态页、`/grafana/*`、H5 静态资源**不受维护闸影响**。
  涉及这些面的事故需用业务开关（`pay.*`）、渠道侧或 edge 层处理。
- **配置中心不可达（第九批：break-glass 已提供）**：维护开启后 config-service 抖动/拉取失败 → 网关保留 last-good 快照继续拦；
  若此时 Pod 重启/HPA 扩容，新 Pod 冷启拉不到快照**默认仍 fail-open**（沿用既有行为）→ **维护开启期间仍应避免滚动发布/扩缩容**，
  确需变更时确认新 Pod 日志出现 `config snapshot applied (version=…)` 且版本不早于开启维护的版本。
  若必须在 config-service 不可达期间滚动发布/扩容，按下方「break-glass（冷启快照不可达）」设置 `SITE_MAINTENANCE_FAIL_CLOSED=1`：
  新 Pod 在**拿到快照之前**会按维护开拦截（普通 HTTP 503/10009、WS 握手拒、既有连接入局拦截），拿到快照后以快照为准（自动解除）。
  注册闸（`AUTH_REGISTER_FAIL_CLOSED`）与端闸（`CLIENT_APP_FAIL_CLOSED` / `CLIENT_H5_FAIL_CLOSED`）的同类冷启 break-glass 见本文后续对应小节（第十批）。
- **管理员自身被挡**：`/api/admin/*` 与 `/admin` 静态页豁免；但若 Redis 故障，既有 `HttpRateLimitMiddleware`
  对 admin 也 fail-closed（503/10007）→ 此时走回滚 tag / 服务器直连排查，不宣称管理员总能进管理页。
- **告警副作用**：维护期间普通请求 503 可能触发 `Http5xxRatioHigh/Critical`（属预期）；先看
  `maintenance_blocked_total` 与开关状态；warn 日志按 5s 限频采样（计数不丢）。
- **旧版客户端**：未知码 10009 显示中性兜底文案（不是固定中文）；WS 被拒走通用「连接被终止」文案且不自动重连。
- **安全边界**：维护闸/注册闸是 ops 控制手段，不是安全边界，不防伪造。

### break-glass：冷启快照不可达（SITE_MAINTENANCE_FAIL_CLOSED）

适用场景：`site.maintenanceEnabled=true` 且 config-service 不可达/未就绪，同时需要滚动发布、HPA 扩容或新 Pod 冷启——
新 Pod 拉不到配置快照（`snapshotOrNull() === null`）时默认 fail-open；设置该环境变量后**仅在快照为 `null` 的窗口**按维护开拦截，
一旦拿到快照（无论开关 true/false/键缺/坏值）⇒ **以快照为准**（恢复自动解除，有 last-good 快照时完全忽略 env）。
它不是 force-on：有快照时不看 env；不是安全边界；只作用于 api-gateway 的维护闸（注册闸与端闸各有自己的 break-glass env，见后文两节）。

- **变量与严格解析**：`SITE_MAINTENANCE_FAIL_CLOSED`；未设/空串 = 关；仅 trim + 小写后恰为 `1` 或 `true` 生效；
  其它非空值（`0`/`false`/`on`/`yes`/`2` 等）按关处理并在启动日志 warn（**不打印原始值**）。
  修改 env 需重建容器 / 滚动重启 Pod（构造时读取一次）。
- **验证信号**：新 Pod 启动日志出现
  `site maintenance break-glass enabled: SITE_MAINTENANCE_FAIL_CLOSED=on (blocks only while config snapshot is unavailable)`；
  拦截期间按 5s 限频打 `site maintenance break-glass active: config snapshot unavailable — blocking (...)`；
  普通请求 503 + `{"code":10009,"message":"系统维护中，请稍后再试","data":null}`；`/api/health`、`/api/health/live`、
  `/api/config`、`/api/config/boot`、`/api/admin/*` 仍豁免；Grafana `maintenance_blocked_total{transport="http"|"ws"}` 增长；
  新 Pod 日志随后出现 `config snapshot applied (version=…)` 后即按快照执法（若快照维护仍开则继续拦，若关则放行）。
- **compose 链设置**（服务器 `.env` 或命令行环境）：
  1. 在服务器 `.env` 追加 `SITE_MAINTENANCE_FAIL_CLOSED=1`（或在命令前临时导出同名变量）；
  2. 只重建网关：`docker compose --env-file .env -f docker-compose.yml up -d --no-deps api-gateway`
     （`docker-compose.yml` 的 api-gateway `environment` 已含空默认透传行 `${SITE_MAINTENANCE_FAIL_CLOSED:-}`）；
  3. 核对：`docker compose --env-file .env -f docker-compose.yml config | grep -A2 SITE_MAINTENANCE_FAIL_CLOSED`
     或 `docker inspect ftl-api-gateway --format '{{range .Config.Env}}{{println .}}{{end}}' | grep SITE_MAINTENANCE_FAIL_CLOSED` ⇒ 值为 `1`；
  4. 摘除：删除 `.env` 该行（或置空）并再次 `up -d --no-deps api-gateway` 重建，确认 inspect 中为空串/无该值。
- **k3s 链设置**：
  1. `kubectl -n ftl patch configmap ftl-config --type merge -p '{"data":{"SITE_MAINTENANCE_FAIL_CLOSED":"1"}}'`；
  2. `kubectl -n ftl rollout restart deploy/api-gateway`（并确认 HPA 新建的 Pod 也读到 ConfigMap——`k8s/base/api-gateway.yaml` 已用
     `configMapKeyRef(optional: true)` 注入；缺键/空串 ⇒ 关）；
  3. 核对：`kubectl -n ftl get cm ftl-config -o yaml` 见该键为 `"1"`；新 Pod 日志见启动 break-glass enabled warn；普通请求 503、`/api/health` 200；
  4. 摘除：`kubectl -n ftl patch configmap ftl-config --type merge -p '{"data":{"SITE_MAINTENANCE_FAIL_CLOSED":""}}'`
     + `kubectl -n ftl rollout restart deploy/api-gateway`。⚠️ `scripts/deploy/deploy-k3s.sh` 每次重放 `k8s/` 会把 ConfigMap 重置为默认空串
     （break-glass 随之关闭，这是基线预期）；临时 patch 不是持久配置。
- **风险与边界**：① **非维护期误设** + config-service 冷启不可达 ⇒ 新 Pod 在快照到达前会拦截普通流量（健康/管理/配置豁免，启动/状态 warn 可辨识）——
  只应在维护期间设置，维护结束后尽快摘除；② 只作用于 api-gateway；Caddy/edge 直连与直出面（`/pay/notify/*` 等）仍不受维护闸覆盖；
  ③ 不踢既有 WS 连接；④ 不是安全边界、不防伪造；⑤ 恢复自动（快照到达即按快照），但仍建议摘除 env，避免下次冷启不可达时意外 fail-closed。

### break-glass：注册闸冷启快照不可达（AUTH_REGISTER_FAIL_CLOSED，第十批）

适用场景：`auth.registerEnabled=false`（应急停注册）且 config-service 不可达/未就绪，同时需要滚动发布、HPA 扩容或新 Pod 冷启——
新 Pod 的 user-service 拉不到配置快照（`snapshot === null`）时默认 fail-open（`registerEnabled()` 返回 true）；设置该环境变量后**仅在快照为 `null` 的窗口**
拒绝注册（`POST /api/auth/register` ⇒ 403 + `{"code":11008,"message":"当前暂停注册，请稍后再试","data":null}`，在密码策略/手机锁/查重/绑码/发币/落库之前拒绝，零副作用）；
一旦拿到快照（无论 `auth.registerEnabled` true/false/键缺/坏值）⇒ **以快照为准**（恢复自动解除；有 last-good 快照时完全忽略 env）。它不是 force-on；
不是安全边界；只作用于 user-service（不影响 api-gateway/其他服务副本）；`auth.registerEnabled` 同时影响新注册但不影响登录/refresh/reauth/logout/已在线会话。

- **变量与严格解析**：`AUTH_REGISTER_FAIL_CLOSED`；未设/空串 = 关；仅 trim + 小写后恰为 `1` 或 `true` 生效；
  其它非空值（`0`/`false`/`on`/`yes`/`2` 等）按关处理并在启动日志 warn（**不打印原始值**）。修改 env 需重建容器 / 滚动重启 Pod（构造时读取一次）。
- **验证信号**：新 Pod 启动日志出现
  `auth register break-glass enabled: AUTH_REGISTER_FAIL_CLOSED=on (blocks only while config snapshot is unavailable)`；
  拦截期间按 5s 限频打 `auth register break-glass active: config snapshot unavailable — blocking registration (AUTH_REGISTER_FAIL_CLOSED)`；
  注册接口返回 403/11008；新 Pod 日志随后出现 `config snapshot applied (version=…)` 后按快照执法（若快照 `auth.registerEnabled=false` 继续拦，若 true 放行）。
- **compose 链设置**：
  1. 服务器 `.env` 追加 `AUTH_REGISTER_FAIL_CLOSED=1`（或命令前临时导出同名变量）；
  2. 只重建用户服务：`docker compose --env-file .env -f docker-compose.yml up -d --no-deps user-service`
     （`docker-compose.yml` 的 user-service `environment` 已含空默认透传行 `${AUTH_REGISTER_FAIL_CLOSED:-}`）；
  3. 核对：`docker inspect ftl-user-service --format '{{range .Config.Env}}{{println .}}{{end}}' | grep AUTH_REGISTER_FAIL_CLOSED` ⇒ 值为 `1`；
  4. 摘除：删除 `.env` 该行（或置空）并再次 `up -d --no-deps user-service` 重建，确认 inspect 中为空串/无该值。
- **k3s 链设置**：
  1. `kubectl -n ftl patch configmap ftl-config --type merge -p '{"data":{"AUTH_REGISTER_FAIL_CLOSED":"1"}}'`；
  2. `kubectl -n ftl rollout restart deploy/user-service`（`k8s/base/user-service.yaml` 已用 `configMapKeyRef(optional: true)` 注入；缺键/空串 ⇒ 关）；
  3. 核对：`kubectl -n ftl get cm ftl-config -o yaml` 见该键为 `"1"`；新 Pod 日志见启动 break-glass enabled warn；注册返回 403/11008；
  4. 摘除：`kubectl -n ftl patch configmap ftl-config --type merge -p '{"data":{"AUTH_REGISTER_FAIL_CLOSED":""}}'` + `kubectl -n ftl rollout restart deploy/user-service`。
     ⚠️ `scripts/deploy/deploy-k3s.sh` 每次重放 `k8s/` 会把 ConfigMap 重置为默认空串；临时 patch 不是持久配置。
- **风险与边界**：① **非应急期误设** + config-service 冷启不可达 ⇒ 新 Pod 在快照到达前会拦截注册（启动/状态 warn 可辨识）——只应在停注册事故期间设置，恢复后尽快摘除；
  ② 只作用于 user-service；③ 不是安全边界、不防伪造；④ 恢复自动（快照到达即按快照），但仍建议摘除 env，避免下次冷启不可达时意外 fail-closed；
  ⑤ 不影响登录/refresh/reauth/logout/已在线会话。

### break-glass：端闸冷启快照不可达（CLIENT_APP_FAIL_CLOSED / CLIENT_H5_FAIL_CLOSED，第十批）

适用场景：`client.appEnabled=false` 和/或 `client.h5Enabled=false`（应急关某端）且 config-service 不可达/未就绪，同时需要滚动发布、HPA 扩容或新 Pod 冷启——
新 Pod 的 api-gateway 拉不到配置快照（`snapshotOrNull() === null`）时默认 fail-open（两键按开放行）；**按端两个独立 env** 分别兜底（保留「两键独立、不由单一开关塌缩」不变式）：

- `CLIENT_APP_FAIL_CLOSED=1|true` ⇒ 快照 `null` 窗口内拒 **App 端**（带 `X-Client-Platform: app` 的 HTTP 请求 403 + 10008、WS 握手 `auth.clientPlatform:'app'` 拒 10008）；H5 端不受影响。
- `CLIENT_H5_FAIL_CLOSED=1|true` ⇒ 快照 `null` 窗口内拒 **H5 端**（同上口径）；App 端不受影响。不确定哪端出问题时两端都设。
- 拿到快照后**按快照 per-key 执法**（完全忽略 env；`client.appEnabled`/`client.h5Enabled` 各自 false/true/缺键/坏值按既有口径）；有 last-good 快照同样忽略 env。**未识别端（缺/非法端标识）/豁免路径不受影响**；不是 force-on、不是安全边界；只作用于 api-gateway 的端闸。
- **变量与严格解析**：两 env 各自独立；未设/空串 = 关；仅 trim + 小写后恰为 `1` 或 `true` 生效；其它非空值按关并在启动日志 warn（不回显原始值）。修改 env 需重建容器 / 滚动重启 Pod（构造时读取一次）。
- **验证信号**：新 Pod 启动日志出现
  `client gate break-glass enabled: CLIENT_APP_FAIL_CLOSED=on (rejects app only while config snapshot is unavailable)`（H5 同名对应 `CLIENT_H5_FAIL_CLOSED` / `h5`）；
  拦截期间按端 5s 限频打 `client gate break-glass active: config snapshot unavailable — rejecting app (CLIENT_APP_FAIL_CLOSED)`（h5 对应）；
  对应端请求 403/10008（中间件 `client-gate blocked platform=…` 每请求一条 warn）、WS 握手拒 10008；另一端/未识别端/`/api/admin/*`、`/api/health*`、`/api/config*` 仍正常；
  快照到达后日志出现 `config snapshot applied (version=…)` 并转为按快照 per-key 执法。
- **compose 链设置**：
  1. `.env` 追加所需端 env（如 `CLIENT_H5_FAIL_CLOSED=1`；两端都需兜底则两行都写）；
  2. 只重建网关：`docker compose --env-file .env -f docker-compose.yml up -d --no-deps api-gateway`
     （`docker-compose.yml` 已含 `CLIENT_APP_FAIL_CLOSED=${CLIENT_APP_FAIL_CLOSED:-}` / `CLIENT_H5_FAIL_CLOSED=${CLIENT_H5_FAIL_CLOSED:-}` 空默认透传）；
  3. 核对：`docker inspect ftl-api-gateway --format '{{range .Config.Env}}{{println .}}{{end}}' | grep CLIENT_` ⇒ 目标端值为 `1`；
  4. 摘除：删除/置空对应 `.env` 行并再次 `up -d --no-deps api-gateway` 重建。
- **k3s 链设置**：
  1. `kubectl -n ftl patch configmap ftl-config --type merge -p '{"data":{"CLIENT_H5_FAIL_CLOSED":"1"}}'`（App 端换 `CLIENT_APP_FAIL_CLOSED`，可同时设两键）；
  2. `kubectl -n ftl rollout restart deploy/api-gateway`（`k8s/base/api-gateway.yaml` 两键均 `configMapKeyRef(optional: true)`；缺键/空串 ⇒ 关）；
  3. 核对：`kubectl -n ftl get cm ftl-config -o yaml` 见目标键为 `"1"`；新 Pod 日志见对应启动/active warn；目标端 403/10008、另一端正常；
  4. 摘除：`patch configmap` 将对应键置回 `""` + `rollout restart deploy/api-gateway`。⚠️ `deploy-k3s.sh` 重放清单会回落空默认。
- **风险与边界**：① **非应急期误设** + config-service 冷启不可达 ⇒ 新 Pod 在快照到达前会拒绝对应端（启动/状态 warn 可辨识）——只应在关端事故期间设置，恢复后尽快摘除；
  ② 两端 env 独立：误设一端只影响该端；③ 未识别端/豁免仍放行（既有软开关口径）；④ 不是安全边界；⑤ 中间件 blocked warn 每请求一条（未限频），冷启窗口日志量增大；
  ⑥ 恢复自动（快照到达即按快照 per-key），仍建议摘除 env。

## 3. 配置键默认值与恢复基线

| 键 | 默认/基线 | 说明 |
|---|---|---|
| `site.maintenanceEnabled` | `false` | 全站维护 |
| `auth.registerEnabled` | `true` | 允许注册 |
| `client.appEnabled` / `client.h5Enabled` | `true` | 端准入 |
| `game.<玩法>.enabled` 及场次开关 | 见管理页备注 | 各玩法/场次默认暗上线或开，按运营配置 |
| `pay.rechargeEnabled` / `pay.withdrawEnabled` | `false` | 支付暗上线 |

## 4. 发布/回滚

- 出问题优先 **秒级回滚 tag**：`bash scripts/deploy/rollback.sh <tag>`（详见 `docs/ops/first-deploy.md` ⑧）。
- 数据事故：按 `docs/ops/first-deploy.md`「数据没了怎么办」处置。

## 5. 验收清单（上线前/演练）

- [ ] 管理页「风控安全 → 紧急止血」可见两个 bool 开关，可保存/还原。
- [ ] 开维护：普通 HTTP 503/10009；`/api/health` 与 `/api/admin/*` 正常；新 WS 连接被拒 10009；
      已开牌桌可继续到结束；既有连接 `room.match` 被拒 10009。
- [ ] 关维护：普通请求恢复；≤60s 生效。
- [ ] break-glass 演练（可选）：临时配置 `SITE_MAINTENANCE_FAIL_CLOSED=1` 且使新 Pod 拿不到快照 ⇒ 普通请求 503/健康 200/日志见 break-glass warn；快照到达后按快照解除；演练后摘除 env 并确认配置回到基线。
- [ ] 注册/端闸 break-glass 演练（可选，第十批）：停注册/关端后令新 Pod 拿不到快照，分别设 `AUTH_REGISTER_FAIL_CLOSED=1` / `CLIENT_APP_FAIL_CLOSED=1`（或 `CLIENT_H5_FAIL_CLOSED=1`）⇒ 对应注册 403/11008 / 对应端 10008、另一端与豁免正常、日志见 break-glass warn；快照到达后按快照解除；演练后摘除 env 并确认回到基线。
- [ ] 关注册：注册被拒 403/11008；已有账号登录成功。
- [ ] 记录：变更出现在「审计 → 配置变更」，带操作人与旧值→新值。
