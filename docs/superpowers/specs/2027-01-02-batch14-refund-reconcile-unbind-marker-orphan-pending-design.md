# 第十四批（非增长）：退款对账人工面可见性与驳回守卫原子化 / 设备解绑标记管理手柄 / 孤儿绑定钱包只读对账与 pending 滚动升级治理设计（2027-01-02）

> 批次：第十四批（非增长），三片独立收口：
> S1 退款对账人工面可见性 + 驳回守卫原子化（payment-service + protocol/admin + 监控/文档）；
> S2 设备解绑标记管理手柄与可见性（user-service + api-gateway + protocol/admin + docs）；
> S3 孤儿绑定/钱包只读对账可见性 + pending JSON 滚动升级治理（currency-service/user-service + admin/ops + docs）。
> 基线 `dev` = `33462da`（第十三批已完成；工作区干净；领先 `origin/dev`，未推送/未部署/未打 tag/未合并 master）。
> 流程：`docs/dev-process.md`（需求 → spec → 设计对抗审查 → 修订 → **用户决策点裁决** → plan → 计划对抗审查 → 修订 → TDD → 代码审查 → 全量验证 → 交付报告）。
>
> **决策点**：本批涉及推翻/修订 U10（管理退款读口）、新增管理面字段/端点/审计动作、新 Redis 键、是否新增告警规则（46/43→47/44）、是否新增运维脚本/接口 —— 均列入 §2.2 决策点并经 `AskUserQuestion` 由用户拍板后才落定实现；未获拍板的默认方向见下表「推荐」列，不得擅自加码。

## 0. 背景与现状核对（以仓库实际代码为准）

### S1 退款对账人工面可见性 + 驳回守卫原子化

1. **管理退款读口仍不暴露 `last_error` / `channel_refund_no`**（batch12 U10 裁决不改）：
   - `packages/payment-service/src/admin/admin-pay.controller.ts:121-126` `ADMIN_REFUNDS_SELECT_BASE` 投影 10 列：`refund_no, order_no, user_id, coins, status, reason, reviewed_by, reviewed_at, refunded_at, created_at`；`ADMIN_REFUNDS_CSV_HEADER`（`:213-224`）同 10 列；`toRefundRow`（`:381-394`）投影 10 键；refunds 列表（`:650-660`）/CSV（`:663-689`）/详情（`:692-701`）均不含 `last_error`、`channel_refund_no`。
   - `packages/protocol/src/payment.ts:266-279` `AdminPayRefundRow` 10 字段；`AdminPayRefundDetail = AdminPayRefundRow`（`:285`）；`AdminPayRefundsQuery` 仅 `status?/userId?`（`:260-264`）。
   - 管理后台 `admin/app.js:8580-8600` 退款行 10 数据列 + 操作列；`admin/index.html:607-621` 表头同 10 列 + 操作；`admin/app.js:10672` 导出 CSV 同源；网关 `packages/api-gateway/src/gateway/gateway.controller.ts:1962` `PAY_REFUNDS_QUERY_KEYS=['status','userId']`（`:1985` CSV 同）；policy P-p2 读面任意已认证角色（`admin-policy.ts:224-230`）。
   - 管理页不显示 `last_error`，运维只能看 payment-service 日志 `CAS 失手`/`phase=` 或 MySQL `WHERE last_error LIKE 'cas_miss:%'`（告警 runbook 亦写明「管理页退款视图不显示 last_error」，`scripts/verify-monitoring.mjs:238` 断言冻结）。
   - 终态/滞留形态：`approved + cas_miss:*`（写失败/读回非终态留下的线索）、`rejected/rejecting + cas_miss:*`、`unknown:*`、以及无标记 `approved`（`last_error IS NULL` 且 `reviewed_at < NOW(3) - INTERVAL 20 MINUTE`，写摘要重试耗尽/进程中断等，告警 runbook 只有人工 SQL）。
2. **`review('reject')` 守卫非原子**（`packages/payment-service/src/refund/refund.service.ts:631-649`）：
   - 现状：`REFUND_REJECT_CLAIM_SQL`（`:813-814`）`UPDATE ... SET status='rejecting' ... WHERE refund_no=? AND status IN ('pending','approved')` 先独立提交；随后 `loadRefundTarget`（`:398-405`，`SELECT_REFUND_TARGET_SQL` 已投影 `last_error` `:849-850`）读目标；若 `last_error` 以 `cas_miss:` 开头 ⇒ 记录 error 并跳过 inline `applyRollback`（返回 rejecting）；否则 `applyRollback`（`:375-395`）。
   - 残余（batch13 spec §5 S2 已登记）：
     - (a) claim 与 marker 写入竞态：驳回 claim 先于 `sendRefund` 的 `cas_miss:` 摘要写时，claim 后读不到标记 ⇒ 执行 inline `refund_rb`；随后 `sendRefund` CAS 失手写 `cas_miss:` ⇒ 渠道已退 + 金币已回 = 双付（**本地序列无法关闭外部渠道调用与本地 claim 的竞态**，只能收窄/登记）；
     - (b) claim 后 `loadRefundTarget` 读失败 ⇒ 行已 `rejecting` 且无 `cas_miss:` 标记，异常上抛；后续循环⑦ `SELECT_REJECTING_SQL`（`:837-838`）会把它当普通 rejecting 候选自动 `refund_rb`（若渠道实际已退 ⇒ 同样双付；若 DB 故障期间渠道未退则可能是普通待回滚行，无法区分）；
     - (c) `recordChannelSuccessLocalFail`（`:567-588`）摘要写失败 3 次重试耗尽只 warn，DB 故障后行可能 `rejecting`/`approved` 无标记 ⇒ 循环⑦/人工面风险；
     - (d) 已带 `cas_miss:` 的 `approved` 行当前驳回会 claim 成 `rejecting` 再跳过 rb（状态被改但未闭环）；`SELECT_REJECTING_SQL` 仅按 `cas_miss:` 过滤。
3. **持续可发现性**：`PaymentRefundCasMiss` 告警 `increase(payment_refund_total{result="cas_miss"}[10m]) > 0` 仅在计数增量时触发；`approved+cas_miss` 滞留不会持续告警；无标记 `approved` 滞留仅有 runbook SQL（batch13 §3.2.6）。告警规则当前 **46 条 = 43 类**（`deploy/monitoring/prometheus/rules/ftl-alerts.yml` 头注、`scripts/verify-monitoring.mjs:110-116,162-172,231-238`、`tools/conformance/src/slices/slice-16-monitoring.ts:93,123-124,776`、`slice-18-gold-room.ts:25,1634-1636`、`slice-24-ads-relief.ts:26,691,728,731`、`07-payment.json`、payment spec/design、`docs/design.md` §7.7、first-deploy、handoff、ledger 全部同口径）。
4. **固化边界**：支付 10 条指标 / 6 条告警；不自动重退/不自动回滚渠道事实/不自动改本地终态；不改 `unknown:` 72h/退避表 `[1s,5s,30s,2m,10m]`/`REFUND_CHANNEL_LAST_ERROR_SQL`/`REFUND_ROLLBACK_LAST_ERROR_SQL`/`SELECT_REJECTING_SQL` 既有语义（若改需同步文档/测试）；`cas_miss` 既有 phase 语义/计数口径不变；真实 promtool/真栈本机不可跑需登记。

### S2 设备解绑标记管理手柄与可见性

1. **第十三批标记现状**（`packages/user-service/src/risk/device-bindings.service.ts`）：
   - `RISK_UNBIND_KEY_PREFIX='risk:unbind:'`（`:21`）、`RISK_UNBIND_TTL_MS=7d`（`:23`）、`riskUnbindKey`（`:24-26`）；`unbind`（`:144-186`）事务删除绑行 + `risk_actions(device_unbind, detail={previousDeviceId})`，COMMIT 后开关开 ⇒ `SET risk:unbind:{userId} previousDeviceId PX 7d`（失败 warn）→ DEL `risk:binding:{userId}`（失败 warn）→ `publishDeviceUnbindKicked(..., kickedAt)`（失败 warn）；`checkOrBind`（`:91-120`）无绑定行分支 marker===本机 ⇒ 11005、新设备首绑成功清 marker、热路径/无 deviceId 不读 marker、Redis 异常 fail-open；网关 `proxy.gateway.ts#isBoundToOtherDevice` binding 优先、键缺读 marker、fail-open。
   - **无管理面可见性/清除手柄**：管理玩家详情 `GET /api/admin/risk/users/:userId`（`admin-risk.service.ts:416-629`）返回 `binding`（`:605-622`）与 `bannedFlagPresent` 等，但无解绑标记；`RiskUserDetail` 为 user-service 本地接口（`admin-risk.service.ts:140-197`，**不在 `packages/protocol`**；网关 `gateway.controller.ts:1329-1339` 透传，policy P-r2 前缀读面任意已认证角色 `admin-policy.ts:196-200`）；管理后台玩家详情 `admin/app.js:10931-11025`（`绑定设备：...` 行）、风控详情卡 `admin/app.js:9663-9712`（`buildRiskBindingCard`）均不显示标记/无清除按钮。
   - 唯一写端点 `DELETE /api/admin/risk/users/:userId/device-binding`（`admin-risk.controller.ts:337-351`，policy P-r5 super_admin|operator `admin-policy.ts:341-347`，gateway `gateway.controller.ts:1384-1394`）；`risk_actions.action` 为 `varchar(16)`（迁移 `1790000000000-RiskControl.ts:65` 注释列动作全集，`test/migration.test.ts:550-552` 钉注释原文）；审计视图动作下拉 `admin/index.html:1005-1016`；指标 `risk_actions_total{action}` 仅 `reviews.service` 五动作 + `device_unbind` 不进该指标（`device-bindings.service.ts` 直接 INSERT 审计）。
   - 残余：旧设备标记 7d 内 11005 且**无清除手柄**（误操作/原设备含唯一设备解绑后需等 TTL/新设备/重置密码）；提交→SET/SET 失败/DEL 失败/开关关闭不清键/滚动升级旧实例/过期回抢已登记。
2. **边界**：不改 ban/unban/logout/改密踢线语义与 `system.error.reason` 三值；不改 `throttle/unthrottle/dismiss`；旧设备无 `deviceId` fail-open 维持；清除手柄只 DEL `risk:unbind:{userId}`（不删绑行/不改 `risk:binding`/不动令牌/不 revokeAll），失败 warn 不翻错，重复清除幂等。
3. **测试/闸面**：`user-service/test/device-bindings.service.test.ts`（fakeRedis 现无 `pttl`/`get` 可编程 marker? 已有 get/set/del/publish；需补 `pttl` 与 GET 返回值断言）、`risk-admin.test.ts`（`RiskProbeModule` 真 Nest + FakeRedis/FakeRiskAdminDb `:1347-1375`、FakeRedis `:??` 需补 `pttl`、`makeConfig` `:667`）、`api-gateway/test/admin-policy.test.ts`（P-r1..r5 `:147-252`）、`gateway.controller.test.ts`（`:2051-2064,2183-2205` 路由识别）、`scripts/admin-players-probe.mjs`（stub `/api/admin/risk/users/` `:87`、解绑按钮断言 `:152-156`）、`scripts/verify-admin-static.mjs`（针脚 `:58,91`、动作下拉 `:1467`）。

### S3 孤儿绑定/钱包只读对账 + pending JSON 滚动升级

1. **孤儿现状**：
   - 同库事实：currency-service / user-service / payment-service 共用 `fight_the_landlord`（`currency-service/src/database.config.ts:30-36`、`user-service/src/database.config.ts:35`）；`agent_bindings.owner_id` 无 `users` 行 = 孤儿绑定；`currency_accounts.owner_id` 无 `users` 行（须 `owner_type='user'`，排除 `robot` 等）= 孤儿钱包。
   - 既有部分可见性：currency 对账循环 `checkOrphanSignupGrants`（`reconcile/reconcile.service.ts:51-55,432-447`）只统计 `signup_grant` 流水孤儿（`currency_orphan_signup_grants` gauge + 日志），管理财务页「孤儿赠送」显示该数（`admin/app.js:8316`）；**不覆盖**孤儿 `agent_bindings` 行与孤儿 `currency_accounts` 余额账户，也无列表/导出/脚本。
   - first-deploy 已有第十三批只读 SQL（`docs/ops/first-deploy.md:1174-1176`）：`agent_bindings b LEFT JOIN users u ON u.id=b.owner_id WHERE u.id IS NULL`、`currency_accounts a LEFT JOIN users u ON u.id=a.owner_id WHERE a.owner_type='user' AND u.id IS NULL`；管理员既有 `POST /api/admin/agents/unbind` 删绑定、`POST /api/admin/agents/:id/invite-code/rotate`/补发；无自动清理/告警（U8/C3 登记接受）。
   - 候选方案：① 管理面只读对账列表/导出（同库 JOIN；只读；不改绑行/钱包/资金；需 protocol/admin/静态闸/探针；是否新增接口/字段待裁决）；② 只读运维脚本/命令（不改 protocol/admin，只读输出）；③ 维持只读 SQL/手顺。不得自动清理/自动回滚资金除非用户明确裁决。
2. **pending 滚动升级残余**：
   - `packages/user-service/src/auth/registration-pending.ts:25-172` 第十三批：键 `register:pending:{sha256(phone.trim())}`，值 JSON `{"userId","grant"}`，TTL 600s（首次写入，GET 不续期）；`parsePendingValue` 兼容 legacy 纯 UUID；`acquirePendingRegistration` 对非法值（含旧 pod 眼中的 JSON）= 脏值 ⇒ `SET key fresh-payload PX TTL`（无 NX）覆盖重置 TTL + warn；`freezePendingGrant` 用 `FREEZE_PENDING_GRANT_LUA`（比较当前值 + PTTL 后 `SET PX pttl`）；`clearPendingUserId` 用 `COMPARE_AND_DELETE_LUA` 按存储原值删；`auth.service.ts:184-256` 接入。
   - 滚动升级（2 副本 RollingUpdate）旧 pod 读新 JSON 值 ⇒ `UUID_RE.test` 失败 ⇒ 视为脏值覆盖为新 UUID 并重置 TTL ⇒ 重试会换 userId ⇒ `already_bound` 失效/可能 11006 已被使用（batch13 C2/H3 接受并登记）；另 legacy UUID 无 grant 快照/冻结失败仍可能 14002。
   - 候选方案：① 新侧车键 `register:pending:grant:{sha256(phone.trim())}`（主键保持纯 UUID，旧 pod 完全兼容；新侧车存冻结 grant 快照 `{userId, grant}` 校验归属，TTL 随主键剩余 PTTL；新增 Redis 键需用户裁决）；② 新值 JSON + 滚动部署顺序/排空约束与旧 pod 覆盖登记（保持现状 + 文档）；③ 双读/双写兼容层/旧实例识别（不改变 `actionId`/不双发赠币/不误释放码；若新增键/TTL 也需裁决；单靠 JSON 双写无法让旧 pod 视 JSON 为合法 UUID）。
3. **文档同步范围**：`docs/design.md` §7.2/§10.1、`docs/ops/first-deploy.md`、`docs/superpowers/plans/deviation-ledger.md`、旧 spec 注记（2026-11-03 agent invite spec、batch12/13 spec/plan、payment spec/design、risk-control/account-security/session spec），保留历史。

---

## 1. 目标与范围

### 1.1 做（待 §2.2 决策点拍板后定稿；未拍板项不越界）

| 片 | 内容 |
|---|---|
| S1 读口可见性（待裁决） | 推荐：`AdminPayRefundRow`/详情/CSV 增加 `lastError: string \| null` 与 `channelRefundNo: string \| null`（协议 + admin controller + 管理后台退款列 + 静态闸 + 测试 + 全部文档同步，修订 U10）；CSV 列追加在末尾（`refunds` 10→12：`...,created_at,last_error,channel_refund_no`）；不改变既有 10 列顺序/语义；`lastError` 原样 ≤255（不强加截断/脱敏；`csvCell` 消毒已有）。 |
| S1 读口筛选（待裁决） | 可选加做：`GET admin/pay/refunds[.csv]` 增加白名单查询参数 `reconcile=cas_miss\|unknown\|stalled_approved`（服务端 SQL 过滤；网关白名单/管理后台下拉同步；无新协议字段，仅是既有查询扩展）；若不加，按可见性方案在客户端提示/人工看列。 |
| S1 驳回守卫（待裁决） | 推荐：① `REFUND_REJECT_CLAIM_SQL` 增 `AND (\`last_error\` IS NULL OR \`last_error\` NOT LIKE 'cas_miss:%')`（原子拒绝已带 cas_miss 的行）；claim affected=0 时 `stateConflict` 对 reject 查询 status+last_error，命中 `cas_miss:` 且状态仍 `pending\|approved` ⇒ 15009 专门文案「命中 cas_miss 对账线索，禁止驳回并跳过自动 refund_rb——需人工对账」；正常状态冲突文案不变。② 保留 claim 后 `loadRefundTarget` 的 cas_miss 守卫（覆盖 claim 后标记才写入的窗口）。③ guard 读失败硬化：claim 后 `loadRefundTarget` 抛错 ⇒ 记 error（`phase=reject_guard_read`）、不调用 `applyRollback`、尽力重试持久化 fail-safe 标记（`cas_miss:` 前缀，复用 `REFUND_ROLLBACK_LAST_ERROR_SQL` 守卫/循环⑦排除；写失败 warn），再读实际状态返回（读失败则抛原错）；不释放槽、不自动重退/改终态。 |
| S1 持续可发现性（待裁决） | 推荐：不新增指标/告警/规则计数（保持 46 条 = 43 类）；扩写 `PaymentRefundCasMiss` runbook（保留全部既有 needles；补 `approved`+`cas_miss` 滞留 SQL、无标记 approved 20 分钟 SQL 已有、管理页可见性说明随读口裁决更新）；若用户选择新增 gauge+告警 ⇒ 47 条 = 44 类并全量同步固化点（见 §3.2.4）。 |
| S2 展示/清除（待裁决） | 推荐：`RiskUserDetail` 增 `unbindMarker: { deviceId: string; remainingTtlMs: number \| null } \| null`（只读，Redis 读失败 warn 返回 null 不 500）；新增 `DELETE /api/admin/risk/users/:userId/device-unbind-marker`（user-service 控制器 + `DeviceBindingsService.clearUnbindMarkerByAdmin` + 网关路由 + policy P-r6 super_admin\|operator + admin UI 清除按钮/提示 + 探针/静态闸）；只 DEL `risk:unbind:{userId}`，不删绑行/不动 `risk:binding`/不动令牌/不 revokeAll；Redis DEL 失败 warn 不翻错；重复清除幂等 200 `{code:0,data:{ok:true}}`，marker 缺失不 404；写 `risk_actions(action='unbind_clear', detail={deviceId\|null})` 审计（如用户允许新审计动作）；动作下拉/迁移注释/文档同步。 |
| S3 孤儿只读对账（待裁决） | 推荐：只读运维脚本 `scripts/ops/orphan-reconcile.mjs`（env `DB_*`，mysql2 只读 SELECT，`--json`/`--csv` 输出孤儿绑定/孤儿钱包列表与计数；不改 protocol/admin/DB/资金；无删除/更新语句；文档手顺）；备选：currency admin 只读端点 + 导出/UI；或维持 SQL。 |
| S3 pending 滚动（待裁决） | 推荐：主键 `register:pending:{hash}` 保持纯 UUID（兼容旧 pod）；新增侧车键 `register:pending:grant:{hash}` 值 JSON `{"userId","grant"}`，TTL=主键剩余 PTTL（单段 Lua 冻结：校验主键==expected UUID 且 pttl>0；写侧车 PX pttl）；新读路径兼容主键 JSON（batch13 遗留）/纯 UUID + 侧车（校验 userId 匹配）、脏值覆盖自愈（主键写纯 UUID，自愈时侧车不匹配会被忽略）；清理 Lua：主键==expected 时删主键+侧车；legacy/失败语义/`actionId`/不双发/不误释放码不变；不改 auth 业务顺序；更新测试/文档。 |
| 文档/台账 | 同步 payment/risk/agent-invite/account/design §5.1/§7.1/§7.2/§7.7/§10.1、first-deploy、emergency-playbook、handoff、deviation-ledger、旧 spec 注记；保留历史正文追加「【2027-01-02 第十四批注记】」。 |

### 1.2 不做

- 不新增配置键、协议错误码、DB 迁移、新 RPC、pub/sub 频道、成长类功能；**除用户拍板项**（S1 admin 字段/筛选/告警规则、S2 管理端点/审计动作、S3 新 Redis 侧车键/脚本）。
- 不改资金算法/渠道协议/钱包/退款状态机；不自动重退、不自动回滚外部渠道事实、不自动改本地终态；不自动清理孤儿绑定/钱包、不自动回滚资金；不改 `unknown:` 72h、退避表、既有 `cas_miss` 计数/phase 语义、`SELECT_REJECTING_SQL`/守卫 SQL 既有语义（除明确写出的守卫条件；若动需同步测试/文档）；不改 `reject` 正常 pending/approved（无标记）语义。
- 不改既有 ban/unban/logout/改密踢线语义与 `system.error.reason` 三值；不改 `throttle/unthrottle/dismiss`；旧设备无 deviceId fail-open 维持；不改 `risk:binding` 写透/解绑审计语义；清除手柄不删绑定行/不 revokeAll。
- 不改协议错误码/文案（S1 仅借用既有 15009 的专门 message，不改码）；不改 phone lock/pending TTL/fail-open/actionId；不改 `register:pending` 主键语义（侧车方案下主键回到纯 UUID，值/格式变更需文档注记）。
- 不弱化既有断言；真实 Docker/Redis/promtool/真栈/真浏览器本机不可跑需登记边界。

---

## 2. 方案对比与决策表

### 2.1 方案对比（摘要）

- **S1 管理读口**：
  - ① 暴露 `lastError` + `channelRefundNo`（推荐）：现有列表/详情/CSV/后台列直接可见；需改 protocol 类型 + admin controller SQL/行投影/CSV 列/UI 列 + 静态闸 + 测试 + 文档（推翻 U10；§5 CSV 10→12 列需同步 payment spec/design/first-deploy）。风险：管理读面多暴露渠道错误文本/单号（管理面已鉴权，无新增敏感字段；`last_error` ≤255 无用户 PII；CSV 已有公式消毒）。
  - ② 在①基础上加 `reconcile` 筛选（`cas_miss｜unknown｜stalled_approved`）：运维直接筛滞留行；需服务端 SQL + 网关白名单 + UI 下拉 + 文档/测试更广。
  - ③ 仅另加只读对账查询/筛选不改行投影：仍需新查询参数/端点/UI，且详情仍看不到原因，不推荐。
  - ④ 维持 U10 不改读口：零代码面；运维仍靠日志/MySQL，人工面可见性无改善。
- **S1 驳回守卫**：
  - ① 扩展 claim SQL 条件 + 保留 claim 后守卫 + guard 读失败 fail-safe（推荐）：把「cas_miss 行不可驳回」变成原子 SQL 条件（已带标记 ⇒ 15009 专门文案、不产生 rejecting）；claim 后读捕获竞态窗口标记；读失败尝试持久化 `cas_miss:` fail-safe 标记防循环⑦误回滚。残余外部渠道成功与本地 claim 竞态无法本地关闭（登记）。
  - ② 仅守卫读加锁/事务/CAS 重验：不改变 claim 前读窗（marker 写入在 claim 后仍可能 rb）；`FOR UPDATE` 阻塞标记写会放大锁/延迟且无法保证读到未来写入；不推荐单独采用（可作 ① 的加强但复杂）。
  - ③ 仅把 guard 读失败/写 marker 失败转 rejecting + 持久化 fail-safe 标记：降低循环⑦误回滚；但不阻止已带 cas_miss 的 approved 行被 claim 改态；推荐并入 ①。
  - ④ 维持现状：残余明确保留（确定双付路径存在）。
- **S1 持续可发现性**：
  - ① 不新增指标/告警（推荐）：扩写 runbook/SQL + 管理读口可见性；人工闭环；规则 46/43 与切片断言零扩散；`approved+cas_miss` 仍只在写入时一次告警/人工 SQL。
  - ② 新增 gauge（如 `payment_refund_unreconciled{state}` 周期查询 `approved+cas_miss`/`rejecting+cas_miss`/无标记 approved 超 20min）+ 新告警：持续可发现；需新增指标（10→11 或面板/告警计数 46→47/43→44）并同步 ftl-alerts/verify-monitoring/slice-16/18/24/07-payment dashboard/全部文档/first-deploy/ledger；改动面大、需用户裁决。
  - ③ 仅新增 gauge 无告警：有面板读数但无主动通知，仍需新指标与文档/面板同步，收益有限（不推荐）。
- **S2 解绑标记管理**：
  - ① 展示标记（旧设备 + 剩余 TTL）+ 清除手柄 + 新审计动作（推荐）：误操作/唯一设备解绑可立即恢复原设备首绑；需管理端点/网关 policy/UI/静态闸/探针/审计动作（`unbind_clear` ≤16 字符）；新增写面与审计行。
  - ② 展示 + 清除但不写审计（仅应用日志）：少动作值/迁移注释改动，但缺少管理审计闭环（不推荐，若用户否决新审计动作可选）。
  - ③ 仅展示标记（只读）：减少误判/排障可见性，但无清除手柄，管理员仍只能等 7d/新设备/重置密码。
  - ④ 不改管理面：维持现状 + 文档（批13 残余继续）。
- **S3 孤儿只读对账**：
  - ① 管理面只读列表/导出（新接口/字段）：管理员无需 DB 权限可视；需 gateway/服务端/UI/静态闸/探针；只读不清理；改动面较大。
  - ② 只读运维脚本（推荐）：不改 protocol/admin，只读查询输出 JSON/CSV；操作者需 DB 连接（已有运维 SQL 能力）；不自动删/不改资金；需脚本测试/文档。
  - ③ 维持 SQL/手顺：零代码；可见性无新增。
- **S3 pending 滚动升级**：
  - ① 侧车键 `register:pending:grant:{hash}`（推荐）：主键保持纯 UUID（旧 pod 读 UUID 合法复用，不再把 JSON 当脏值覆盖 ⇒ 关闭身份丢失/重置 TTL 主窗口）；grant 快照存侧车并校验 userId；旧 pod 忽略侧车（grant 变更窗口/旧 pod 清主键残留侧车 TTL 兜底登记）；需用户批准新 Redis 键。
  - ② 维持 JSON 主值 + 滚动部署顺序/排空约束 + 文档：不改键；旧 pod 窗口仍在（部署建议避开 pending 窗口/接受残余，batch13 已有）。
  - ③ 双读/双写兼容层：若主键仍写 JSON，旧 pod 仍视为脏值（不能解决冲突）；若主键回落 UUID 而不存 grant 快照则回到 14002 风险；不优于 ①。
- **S3 孤儿清理**：本批不做任何自动清理/自动回滚（除非用户另行明确裁决；默认登记 + 只读）。

### 2.2 决策表（D1–D8）与用户决策点

| # | 片 | 决策点 | 推荐（待用户 2027-01-02 拍板） | 备选/说明 |
|---|---|---|---|---|
| **D1** | S1 | 是否推翻 U10，在管理退款行/详情/CSV/UI 暴露 `lastError` + `channelRefundNo` | **推荐 A：暴露**（JSON 键 `lastError`/`channelRefundNo`；CSV 末尾追加 `last_error,channel_refund_no`；详情随行；UI 加两列） | B：A + `reconcile` 筛选参数；C：仅新只读筛选不改行；D：维持 U10 仅 runbook |
| **D2** | S1 | 驳回守卫原子化方案 | **推荐 ①+③：claim SQL `NOT LIKE 'cas_miss:%'` 原子守卫 + 15009 专门文案 + 保留 claim 后守卫 + guard 读失败持久化 fail-safe 标记（不 rb；读实际态/原错）** | 仅 ② 锁/CAS；仅 ③ fail-safe；维持现状（登记残余）；见 §3.2.2 |
| **D3** | S1 | 是否新增 `approved+cas_miss`/无标记 approved 的 gauge/周期对账或告警 | **推荐：不新增指标/告警（保持 46 条 = 43 类）**；扩写现有 `PaymentRefundCasMiss` runbook + 管理可见性/人工 SQL 闭环 | 新增 gauge + 新告警（规则 47 条 = 44 类，全量同步切片/看板/文档）；仅 gauge 无告警 |
| **D4** | S2 | 管理面是否展示解绑标记、是否新增清除动作、是否新增风险审计动作 | **推荐 A：展示（旧设备 + 剩余 TTL）+ 清除端点 `DELETE /api/admin/risk/users/:userId/device-unbind-marker`（super_admin\|operator）+ 审计动作 `unbind_clear`** | B：展示+清除但不写 `risk_actions`（仅应用日志）；C：仅展示只读；D：不改管理面仅文档 |
| **D5** | S3 | 孤儿绑定/钱包只读对账形态 | **推荐 B：只读运维脚本 `scripts/ops/orphan-reconcile.mjs`（不改 protocol/admin，只读输出 JSON/CSV）** | A：管理面只读列表/导出（新接口/字段+UI+闸/探针）；C：维持只读 SQL/手顺 |
| **D6** | S3 | pending JSON 滚动升级是否新增侧车 Redis 键 | **推荐 A：新增 `register:pending:grant:{hash}` 侧车键，主键回纯 UUID**（旧 pod 兼容；校验 `{userId,grant}`；TTL=主键剩余 PTTL） | B：保持 JSON + 部署顺序/排空文档（接受旧 pod 窗口）；C：双读/双写兼容层（无优势/仍残留） |
| **D7** | S1 | 是否加 `reconcile` 筛选参数（依赖 D1） | 随 D1 选定；若选 A 默认可不加（若用户选 B 则实现白名单 `reconcile=cas_miss\|unknown\|stalled_approved`） | 需同步网关 `PAY_REFUNDS_QUERY_KEYS`/服务 `ADMIN_PAY_REFUNDS_QUERY_KEYS`/CSV 同/UI/测试/文档 |
| **D8** | 跨片 | 任何未获拍板项一律不做（尤其是新告警规则/新端点/新 Redis 键/新审计动作/协议字段）；孤儿自动清理/自动回滚资金本批不做 | 严格执行 | 残余如实写入 §5 与台账 |

**用户裁决记录（2027-01-02）**：待 `AskUserQuestion` 后填入本节（D1–D8 逐项记录）。

---

## 3. 实现设计（按推荐选项展开；若用户选备选按对应段落调整）

### 3.1 S1（支付退款读口 + 驳回守卫）

#### 3.1.1 管理退款读口（D1=A，D7 默认不加筛选）

- `packages/protocol/src/payment.ts` `AdminPayRefundRow` 增：
  ```ts
  /** 最近一次渠道/对账失败摘要（`unknown:`/`cas_miss:`/渠道失败；≤255；null=无）。 */
  lastError: string | null;
  /** 渠道退款单号（渠道成功回写后落库；CAS 失手时可能为 null，线索在 lastError）。 */
  channelRefundNo: string | null;
  ```
  `AdminPayRefundDetail` 仍为别名（自动同步）；`AdminPayRefundsQuery` 不变（A 不加筛选）。
- `packages/payment-service/src/admin/admin-pay.controller.ts`：
  - `ADMIN_REFUNDS_SELECT_BASE` 投影追加 `` `last_error`, `channel_refund_no` ``（追加在 `created_at` 之后；既有 10 列顺序不变）：
    `` 'SELECT `refund_no`, `order_no`, `user_id`, `coins`, `status`, `reason`, `reviewed_by`, `reviewed_at`, `refunded_at`, `created_at`, `last_error`, `channel_refund_no` FROM `payment_refunds`' ``
  - `ADMIN_REFUNDS_CSV_HEADER` 追回 `'last_error', 'channel_refund_no'`（refunds 10→12 列；§5 逐字文档同步）。
  - `toRefundRow` 增 `lastError: toNullableString(row['last_error'])`, `channelRefundNo: toNullableString(row['channel_refund_no'])`（null/undefined ⇒ null；不截断，DB 列宽 255）。
  - 列表/详情/CSV 行映射数组尾部追加 `r.lastError, r.channelRefundNo`；查询/校验/白名单不变。
  - 头注 §5 列数/管理面说明更新；`scripts/admin-players-probe.mjs` 不覆盖退款面，若新增 admin 退款探针则同步（见 §4.1）；`scripts/verify-admin-static.mjs` 增针脚。
- 管理后台 `admin/index.html` / `admin/app.js`：
  - 退款表头末尾（操作列前）加「错误摘要」「渠道退款单号」两列；`buildPayRefundRow` 对应 `textCell(row.lastError ?? '—')`、`textCell(row.channelRefundNo ?? '—')`（可给 cas_miss/unknown 行加现有 `hint` 类或文本提示，不引入新样式/新交互）；更新 app.js 头注/列数注释；导出 CSV 同端点自动带出。
- 若用户选 D1=B（加筛选）：另加 `reconcile` 白名单（服务端 `ADMIN_PAY_REFUNDS_QUERY_KEYS`/网关 `PAY_REFUNDS_QUERY_KEYS` 及 CSV 派生）、校验（`cas_miss｜unknown｜stalled_approved`，非法 400 借 10001）、SQL 条件（`cas_miss`: `last_error LIKE 'cas_miss:%'`；`unknown`: `last_error LIKE 'unknown:%'`；`stalled_approved`: `status='approved' AND last_error IS NULL AND reviewed_at < NOW(3) - INTERVAL 20 MINUTE`——与 runbook SQL 同口径；`LIKE` 下 `_` 通配沿用既有容忍），admin UI 筛选下拉/重置/导出；测试覆盖参数非法/组合 status+userId+reconcile。
- 文档同步：`docs/superpowers/specs/2026-10-05-payment-spec.md` §2.4.2/§5（CSV 列与行字段注记 U10 修订）、`2026-10-05-payment-design.md`、`docs/design.md` §7.7、`docs/ops/first-deploy.md`（退款审批已知形态/告警清单：管理页已显示 last_error/channel_refund_no；更新 verify-monitoring 断言「不显示 last_error」文案需同步改写——见 §3.2.3）、`2026-10-05-post-payment-handoff.md`、台账。

#### 3.1.2 驳回守卫原子化（D2=①+③）

- SQL 常量：
  - `REFUND_REJECT_CLAIM_SQL` 新全文：
    `"UPDATE \`payment_refunds\` SET \`status\`='rejecting', \`reviewed_by\`=?, \`reviewed_at\`=NOW(3), \`review_note\`=? WHERE \`refund_no\`=? AND \`status\` IN ('pending','approved') AND (\`last_error\` IS NULL OR \`last_error\` NOT LIKE 'cas_miss:%')"`
    （`SELECT_REFUND_TARGET_SQL` 投影不变；`REFUND_ROLLBACK_LAST_ERROR_SQL`/`SELECT_REJECTING_SQL` 不变。）
  - `SELECT_REFUND_STATUS_SQL` 扩展为 `'SELECT \`status\`, \`last_error\` FROM \`payment_refunds\` WHERE \`refund_no\` = ?'`（`readStatus` 仍只取 `status`；`stateConflict` 可同查 `last_error`；fake DB 返回加 `last_error`；pinned 测试迁移）。
- `stateConflict`（`:768-782`）：对 `action==='reject'` 且 `current` 仍为 `pending|approved` 且 `lastError` 以 `cas_miss:` 开头 ⇒ message：
  `退款单 ${refundNo} 命中 cas_miss 对账线索（渠道退款可能已成功），禁止驳回并跳过自动 refund_rb——需人工对账（当前状态 ${current}）`（仍 `ErrCode.PAY_STATE_CONFLICT` 15009）；其余（含 approve/不存在/他态）文案不变。
- `review('reject')`（`:631-649`）：
  ```ts
  const claimed = await this.dataSource.query(REFUND_REJECT_CLAIM_SQL, [admin, note, refundNo]);
  if (affectedRowsOf(claimed, `退款 ${refundNo} 审驳回 claim`) !== 1) {
    throw await this.stateConflict(refundNo, 'reject');
  }
  paymentRefundTotal.labels('rejected').inc();
  let target: RefundTargetRow;
  try {
    target = await this.loadRefundTarget(refundNo);
  } catch (guardErr) {
    // guard 读失败：不外抛直接留 rejecting 无标记（循环⑦可能误 rb）——持久化 cas_miss fail-safe 标记并转人工。
    this.logger.error(
      `🔴 退款 ${refundNo} 驳回守卫读取目标失败（phase=reject_guard_read）⇒ 不执行 inline refund_rb，写 fail-safe 对账标记转人工：${guardErr instanceof Error ? guardErr.message : String(guardErr)}`,
    );
    const failSafeNote = truncateTo255(
      `${REFUND_CAS_MISS_MARKER} 驳回守卫读取目标失败（phase=reject_guard_read）——未执行 inline refund_rb，需人工对账`,
    );
    try {
      await retryLocalWrite(() =>
        this.dataSource.query(REFUND_ROLLBACK_LAST_ERROR_SQL, [failSafeNote, refundNo]),
      );
    } catch (writeErr) {
      this.logger.warn(
        `退款 ${refundNo} 驳回 fail-safe 对账标记写入失败（循环⑦可能误选 rejecting 行）: ${
          writeErr instanceof Error ? writeErr.message : String(writeErr)
        }`,
      );
    }
    let status: PayRefundStatus;
    try {
      status = await this.readStatusWithRetry(refundNo);
    } catch {
      throw guardErr;
    }
    await this.refreshRefundGauges();
    return { refundNo, status };
  }
  const lastError = typeof target.last_error === 'string' ? target.last_error : null;
  if (lastError !== null && lastError.startsWith(REFUND_CAS_MISS_MARKER)) {
    this.logger.error(
      `退款 ${refundNo} 命中 cas_miss 对账线索 ⇒ 跳过自动 refund_rb（留 rejecting 转人工）`,
    );
  } else {
    await this.applyRollback(target, { countRetry: false });
  }
  const status = await this.readStatus(refundNo);
  await this.refreshRefundGauges();
  return { refundNo, status };
  ```
  - 说明：claim 后读失败时，`REFUND_ROLLBACK_LAST_ERROR_SQL` 守卫不覆盖已有 `cas_miss:`（若已有标记则无需覆盖）；新写 `cas_miss:` fail-safe 使循环⑦ `SELECT_REJECTING_SQL` 排除该行；语义在类头/runbook 写明「fail-safe 表示无法确认渠道是否已成功，保守转人工」（可能误伤正常 pending/approved 驳回时的 DB 读失败，保守方向；若用户/审查认为不应写 cas_miss 前缀，见 §8 审查记录处置）。
  - 若用户 D2 选「仅保留 claim 后守卫（不改 claim SQL）」：保留 `review` 的 cas_miss 读守卫与 fail-safe（③）；claim SQL 不改、`STATE` 文案不新增；测试迁移相应不同。
- 类头「CAS 失手/本地收口失败」段更新：claim SQL 排除 cas_miss（15009 转人工）；guard 读失败 fail-safe；残余（外部渠道成功与 claim 竞态、marker 写失败、fail-safe 失败、假阳性）如实登记。

#### 3.1.3 告警/监控与文档（D3=不新增告警）

- `deploy/monitoring/prometheus/rules/ftl-alerts.yml`：
  - 若 D1 暴露字段：runbook 中「管理页退款视图不显示 last_error」改为「管理页退款视图显示 `lastError`/`channelRefundNo`（仍可日志/MySQL 检索）」；保留既有全部 verify-monitoring needles（`refund_no`、`channel_refund_no`、`currency_ops`、`不自动重退`、`不自动回滚渠道事实`、`refund_rb`、`PaymentFundOpStalled`、`cas_miss`、`phase=cas_write`、`phase=read_status`、`INTERVAL 20 MINUTE`、`不自动重放无标记 approved`、`跳过自动 refund_rb`）；新增 `approved`+`cas_miss` 查询 SQL（`WHERE status='approved' AND last_error LIKE 'cas_miss:%'`）与 claim 原子守卫/15009 说明、fail-safe 标记说明。
  - 规则数/头注/表达式/severity 不变（保持 **46 条 = 43 类**）；若用户 D3 选新增告警：新增 `PaymentRefundUnreconciled`（名称/expr/severity 待定，见 §3.1.4），规则数 47 条 = 44 类并全量同步。
- `scripts/verify-monitoring.mjs`：更新 `PaymentRefundCasMiss` needles（若 D1 改文案，把 `不显示 last_error` 断言同步为新文案如 `管理页`/`lastError`；保留关键不自动重退等）；新增 `approved`+`cas_miss` 文案/`reject_guard_read` 等与 YAML 共含字面量；记录 checks（基线 345，实测为准）。若新增告警：`EXPECTED_ALERTS`+1、`ALERT_PREDICATES`、`GLOBAL_ALERTS`、结构断言、头注 47/44。
- 文档：payment spec §2.6 追加「【2027-01-02 第十四批注记】」、payment-design、`docs/design.md` §7.7、first-deploy（告警清单/退款审批已知形态/新增管理面字段与 SQL/守卫行为/fail-safe/残余）、handoff、ledger。
- 若用户 D3 选 B（新增 gauge+告警）：设计最小形态（示例，待用户确认后定稿）：在 payment-service `metrics/payment.metrics.ts` 新增 gauge `payment_refund_unreconciled{state}`（值来自周期查询：`state` ∈ `approved_cas_miss|rejecting_cas_miss|approved_no_marker`；扫描轮/refresh 时刷新；SQL 与 runbook 同口径）；`ftl-alerts.yml` 新增规则（如 `PaymentRefundUnreconciled` warning/critical，全局无 game_type，expr 命中 gauge >0）；同步 `verify-monitoring.mjs`、slice-16/18/24 计数/名集/注释（46→47、43→44）、`07-payment.json` 面板、payment spec/design/first-deploy/design.md/ledger、`tools/conformance` 注释；新增测试。此项改动面大，未拍板不做。

### 3.2 S2（设备解绑标记管理手柄，D4=A 推荐）

#### 3.2.1 user-service 服务与控制器

- `packages/user-service/src/risk/device-bindings.service.ts`：
  - 新增导出常量/函数（若需要）：
    ```ts
    export const DEVICE_UNBIND_MARKER_CLEAR_AUDIT_INSERT_SQL =
      "INSERT INTO risk_actions (user_id, action, actor, reason, review_id, detail) VALUES (?, 'unbind_clear', ?, NULL, NULL, ?)";
    ```
    （`action='unbind_clear'` 12 字符 ≤ varchar(16)；名字可按审查调整但须 ≤16。）
  - `getUnbindMarker(userId: string): Promise<{ deviceId: string; remainingTtlMs: number | null } | null>`：
    ```ts
    try {
      const raw = await this.redis.get(riskUnbindKey(userId));
      if (raw === null) return null;
      let ttl = -2;
      try { ttl = await this.redis.pttl(riskUnbindKey(userId)); } catch { ttl = -2; }
      if (ttl === -2) return null; // get 后过期/不存在
      return { deviceId: raw, remainingTtlMs: ttl > 0 ? ttl : null };
    } catch (err) {
      this.logger.warn(`unbind marker read failed for userId=${userId} (detail shows null): ...`);
      return null;
    }
    ```
    （pttl 失败时是返回 `{deviceId, remainingTtlMs:null}` 还是 null？推荐 get 成功时 pttl 失败返回 `remainingTtlMs:null`；若 get 失败返回 null。见 §8 审查修订。）
  - `clearUnbindMarker(userId: string, actor: string): Promise<void>`（管理清除）：
    - 读取当前标记（best-effort；`getUnbindMarker` 已 catch）得到 `deviceId`（无 ⇒ null）；
    - 若 `deviceId !== null`（或无论如何都尝试 DEL？幂等删除可无条件 DEL；但若 marker 不存在不必 DEL/审计；推荐：先 read；存在才 DEL + 审计；不存在直接返回幂等 200）：
      - `try { await this.redis.del(riskUnbindKey(userId)); } catch (err) { warn ... }`（失败 warn 不抛出，仍写审计/返回 200——若用户要求失败不翻错）；
      - 写审计：`await this.dataSource.query(DEVICE_UNBIND_MARKER_CLEAR_AUDIT_INSERT_SQL, [userId, actor, JSON.stringify({ deviceId })])`（若 DB 失败？推荐：记录 error 并抛出？或 warn？需明确：管理写面写审计失败建议抛出 500，保证审计闭环；但此时 Redis 可能已删；重复调用幂等。若用户担心 Redis 已删但响应 500，可调换顺序：先审计后 DEL？先审计失败则不删；审计成功再 DEL，DEL 失败 warn 返回 200，审计已记录意图 `{deviceId, cleared:false?}`。推荐先读标记 → 写审计（记录 `{deviceId}`）→ DEL（失败 warn 不翻错；审计已留意图）；这样审计失败不会产生无审计删除。若 DEL 失败，审计行表示曾尝试清除但实际可能未清，文档登记残余；响应仍 200 `{ok:true}` 或含 `cleared`？见 §8。）
    - 不删绑定行、不改 `risk:binding`、不动令牌、不 revokeAll、不检查/修改设备绑定开关。
  - 控制器 `packages/user-service/src/risk/admin-risk.controller.ts`：
    ```ts
    @Delete('users/:userId/device-unbind-marker')
    @HttpCode(200)
    async clearDeviceUnbindMarker(@Param('userId') userId: string, @Req() req: AdminRequest) {
      if (typeof userId !== 'string' || userId.length < 1 || userId.length > 36) throw badRequest(USER_ID_MESSAGE);
      const actor = adminActorOf(req);
      try { await this.deviceBindings.clearUnbindMarker(userId, actor); }
      catch (err) { if (err instanceof DomainError) throw toHttpException(err); throw err; }
      return { code: ErrCode.OK, data: { ok: true } };
    }
    ```
    路由声明须在静态段之后/`:userId` 无歧义（Nest 匹配 `users/:userId` 与 `users/:userId/device-unbind-marker` 段数不同；按现有 `device-binding` 同级即可）。参数校验先于 IO；写面 `XAdminGuard` 要求 `X-Admin-Actor`（DELETE 自动写面，同 device-binding）。
  - `AdminRiskService.getUserDetail`（`admin-risk.service.ts:605-629`）：
    - 注入已有 `DeviceBindingsService`（已注入）；在 binding 后调用 `const unbindMarker = await this.deviceBindings.getUnbindMarker(userId);` 返回 `RiskUserDetail.unbindMarker`；`RiskUserDetail` 接口（`:140-197`）加：
      ```ts
      /** 解绑后旧设备拒绝标记（risk:unbind；只读展示；无/读失败 ⇒ null）。 */
      unbindMarker: { deviceId: string; remainingTtlMs: number | null } | null;
      ```
    - Redis 读失败不 500（与 `bannedFlagPresent` 同族 fail-open 展示 null + warn）。
  - 迁移注释/测试：`migrations/1790000000000-RiskControl.ts:65` 动作注释追加 `|unbind_clear`（同步 `test/migration.test.ts:550-552` 断言原文；不改表结构，无新迁移）；`risk-admin.test.ts` FakeRiskAdminDb/FakeRedis 需支持 `pttl` 与 `unbind_clear` 审计 SQL（若按全文常量解释）。`device-bindings.service.test.ts` fakeRedis 补 `pttl`，新增 getUnbindMarker/clearUnbindMarker 用例。

#### 3.2.2 api-gateway

- `packages/api-gateway/src/gateway/gateway.controller.ts` 新增转发路由（照 `adminRiskUnbindDevice` 形状）：
  ```ts
  @Delete('admin/risk/users/:userId/device-unbind-marker')
  @HttpCode(200)
  async adminRiskClearDeviceUnbindMarker(@Param('userId') userId: string, @Res() res: any, @Req() req: any) {
    return this.proxyGateway.forwardToUserSvc(
      'DELETE',
      `/api/admin/risk/users/${encodeURIComponent(userId)}/device-unbind-marker`,
      null, res, headersOf(req),
    );
  }
  ```
- `packages/api-gateway/src/auth/admin-policy.ts`：新增 P-r6（置于 P9 之前、P-r5 旁）：
  ```ts
  // P-r6（第十四批）：DELETE /api/admin/risk/users/:userId/device-unbind-marker
  // （前缀 + 固定后缀 + 非空 userId 段；插在 P9 之前）⇒ super_admin | operator（同 P-r5）
  if (method === 'DELETE' && isPayActionPath(p, RISK_USERS_SUBPATH_PREFIX, DEVICE_UNBIND_MARKER_SUFFIX)) {
    return allows('super_admin', 'operator');
  }
  ```
  `DEVICE_UNBIND_MARKER_SUFFIX = '/device-unbind-marker'`；对照 P-r5 的 `isPayActionPath` 行为（需确认该 helper 对多段后缀/非空 userId 匹配 — 读实现后精确断言；若不支持多段后缀，另写同形正则 `^/api/admin/risk/users/[^/]+/device-unbind-marker$`，保持前缀+固定后缀+非空 userId 纪律）。测试 `admin-policy.test.ts` 加 P-r6 正反例（角色/大小写折叠/尾斜杠归一/多段/空段/多余尾段/GET 落 P-r2 读面）。
- `packages/api-gateway/test/gateway.controller.test.ts`：路由识别/转发/路径参数编码/身份头透传断言；`adminRiskClearDeviceUnbindMarker` route recognized 列表同步。

#### 3.2.3 管理后台 UI/静态闸/探针

- `admin/app.js`：
  - 风控详情卡 `buildRiskBindingCard`（`:9663-9712`）增加解绑标记展示：若 `d.unbindMarker` 存在，显示「旧设备解绑标记：`deviceId` · 剩余 TTL（约 N 天）」，并加「清除解绑标记」按钮（`canPlayerWrite` 或角色门面？风控解绑按钮当前无角色门面？查看 `buildRiskBindingCard` 调用是否 `canRiskWrite`；已有风控动作按钮用 `canWrite`? 需跟随现有角色门面；P-r5/P-r6 服务端为权威；UI 按钮可对所有人显示由服务端 403? 现有解绑按钮仅门面外全隐? 读 `buildRiskBindingCard` 未见门面判断；玩家页解绑按钮也无门面判断，仅在 `d.binding` 显示。跟随现有风控视觉，按钮显示由服务端 403 兜底）。
  - 玩家详情页 `showPlayerDetail`（`:11000-11025`）在「绑定设备」行后增加解绑标记行 + 清除按钮（仅 `d.unbindMarker` 存在时显示；`canPlayerWrite()`? 看现有解绑按钮无条件显示；保持一致或按现有角色门面）。
  - 清除动作：`confirm` 二次确认（说明只清除旧设备拒绝标记、不改变当前绑定/令牌/不踢线、清除后原设备可再次首绑；若当前有新绑定行则新绑定闸仍生效）→ `DELETE /api/admin/risk/users/:userId/device-unbind-marker` → 200 提示「已清除解绑标记」+ 重拉详情；404/403/400/网络分支与解绑同款、只按 HTTP status 分流；按钮在途禁用。
  - `RISK_ACTION_LABELS` 无需为审计动作加标签（审计列表显示原值/可按需加 `unbind_clear: '清除解绑标记'`）；`admin/index.html` `#ar-action` 下拉加 `<option value="unbind_clear">unbind_clear</option>`。
  - 头注/注释更新（bind 卡片说明 + 清除语义 + 残余）。
- `scripts/verify-admin-static.mjs`：针脚 `'/device-unbind-marker'`、`/clearDeviceUnbindMarker|unbindMarker/` 相关断言；`ar-action` 下拉含 `unbind_clear`；admin app.js 清除函数文案/确认/路径断言（静态字符串包含/平衡块，判别力）。
- `scripts/admin-players-probe.mjs`：stub `/api/admin/risk/users/` 响应增 `unbindMarker`（用例含 null 与有值两态）；模拟 DELETE `.../device-unbind-marker` 200；断言标记行显示（旧设备/剩余 TTL）、清除按钮存在/点击后提示/请求路径/重拉详情；无标记时不显示清除按钮；保留既有解绑/重置密码断言。若风控详情卡另加测试，可扩展探针或静态闸针脚。
- 文档：`docs/ops/emergency-playbook.md`（设备解绑段：新增管理展示/清除手柄、权限/审计动作 `unbind_clear`、幂等/失败 warn、清除后旧设备可首绑残余、清除只 DEL 标记）；`docs/ops/first-deploy.md`（设备解绑/管理员手顺 + 审计动作下拉）；`docs/design.md` §5.1/§7.1/§7.2/§10.1（标记展示/清除端点/审计动作/风险动作全集）；旧 account/session/risk spec 注记；`deviation-ledger.md`；payment/risk migration comment 测试更新。

### 3.3 S3（孤儿只读对账 + pending 滚动升级，D5=B、D6=A 推荐）

#### 3.3.1 孤儿绑定/钱包只读脚本（D5=B）

- 新增 `scripts/ops/orphan-reconcile.mjs`（Node ESM，零 admin/protocol 改动）：
  - 只读 SQL（与 first-deploy/台账同口径）：
    - 孤儿绑定：`SELECT b.owner_id, b.agent_id, b.bound_at FROM agent_bindings b LEFT JOIN users u ON u.id = b.owner_id WHERE u.id IS NULL ORDER BY b.bound_at DESC, b.owner_id ASC LIMIT ?`（可选 `--limit`，默认如 200，上限 1000；另 COUNT 查询总数）。
    - 孤儿钱包：`SELECT a.owner_id, a.balance FROM currency_accounts a LEFT JOIN users u ON u.id = a.owner_id WHERE a.owner_type = 'user' AND u.id IS NULL ORDER BY a.owner_id ASC LIMIT ?`（过滤 `owner_type='user'`；COUNT）。
  - 输出：默认人类可读表或 JSON（`--json`）/CSV（`--csv`）；字段含 `kind`/`ownerId`/`agentId`/`boundAt`/`balance`；只读（无 INSERT/UPDATE/DELETE/DDL/事务写）；连接参数 env `DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME`（默认同服务，不打印密码）；错误退出码非 0 且不输出部分误导结果；`--help`。
  - 依赖解析：`createRequire(new URL('../../packages/currency-service/package.json', import.meta.url))('mysql2/promise')`（照 admin-players-probe 的 workspace createRequire 先例）；导出纯函数（SQL 常量/参数解析/行映射/格式化）供测试。
  - 测试：新增测试（位置见 §4.3；验证 SQL 文本/过滤 `owner_type='user'`/只读无写语句/参数校验/输出格式/空结果/DB 错误退出），并在 first-deploy 写明用法与「只读、不自动删/不改钱包/不自动回滚资金；人工处置仍为管理员 unbind + rotate/补发；孤儿钱包需人工对账」。
  - 若用户选 D5=A（管理面只读列表/导出）：在 currency-service `admin-finance.controller`（或 `/api/admin/agents` 读面）新增只读 GET 端点（例如 `GET /api/admin/wallet/reconcile/orphans?limit=`，policy 读面角色待定/沿用 P8 或 P-ag1）、SQL 同口径、仅 SELECT、无删除/写资金；同步 gateway 路由/policy/测试、admin UI 展示/导出（若做）、静态闸/探针、文档；不自动清理。
  - 若用户选 D5=C：仅文档/台账登记，不改代码。

#### 3.3.2 pending 侧车键（D6=A）

- `packages/user-service/src/auth/registration-pending.ts`：
  - 新增：
    ```ts
    export const REGISTER_PENDING_GRANT_KEY_PREFIX = 'register:pending:grant:';
    export function registerPendingGrantKey(phone: string): string {
      return `${REGISTER_PENDING_GRANT_KEY_PREFIX}${createHash('sha256').update(phone.trim()).digest('hex')}`;
    }
    ```
    主键 `registerPendingKey` 不变（`register:pending:{hash}`）。**新写入主键值恢复为纯 UUID**（legacy 兼容）；侧车值 JSON `{"userId":"<uuid>","grant":<number>}`（`encodePendingGrantSnapshot`/`parsePendingGrantSnapshot(raw, expectedUserId)`：校验 plain object、userId 为合法 UUID 且===主键 userId、grant 0..1_000_000 安全整数；非法返回 null）。
  - `FREEZE_PENDING_GRANT_LUA` 调整（若 D6=A；名称可保留/更新，测试同步）：
    ```
    local cur = redis.call('get', KEYS[1]); if cur ~= ARGV[1] then return 0 end; local ttl = redis.call('pttl', KEYS[1]); if ttl <= 0 then return 0 end; redis.call('set', KEYS[2], ARGV[2], 'PX', ttl); return 1
    ```
    KEYS[1]=主键，KEYS[2]=侧车键，ARGV[1]=expected main value（纯 UUID 或兼容 JSON 原值），ARGV[2]=侧车 JSON（含 userId+grant）。返回 1 ⇒ `{frozen:true, storedValue: expectedValue}`（主键值不变）；0/异常 ⇒ `{frozen:false, storedValue: expectedValue}` + warn 文案保持/更新（`freeze skipped`/`freeze failed`）。
  - `CLEAR_PENDING_REGISTRATION_LUA`（清理主键+侧车）：
    ```
    if redis.call('get', KEYS[1]) == ARGV[1] then redis.call('del', KEYS[1]); redis.call('del', KEYS[2]); return 1 else return 0 end
    ```
    `clearPendingUserId` 改 eval 该脚本 2 keys（主键、侧车键；ARGV[1]=expectedValue）；异常 warn 既有文案。`COMPARE_AND_DELETE_LUA` 仍供手机锁释放/legacy helpers（如需保留导出；测试同步）。
  - `acquirePendingRegistration(redis: Pick<Redis,'get'|'set'|'del'>? 或保持 get/set + 侧车读取无需 del; 读取用 get)`: 
    - 主键值解析兼容：若为纯 UUID ⇒ `userId`；若为 JSON（batch13 遗留）且合法 ⇒ `{userId, grant}`；否则脏值。
    - 读取侧车（当主键合法 UUID 或 JSON 无 grant 时）：`get(registerPendingGrantKey(phone))`；若合法且 `snapshot.userId===userId` ⇒ `grant=snapshot.grant`；侧车非法/mismatch/读失败 ⇒ `grant=null`（读侧车异常是否 fail-open? 整体 Redis try/catch fail-open 同既有；若单独侧车读抛错，按原有 catch ⇒ fresh UUID? 最好保持既有 fail-open 语义：Redis 任何异常 ⇒ warn + 返回 fresh UUID + storedValue UUID（不写）。侧车解析失败不抛，warn/忽略返回 grant null）。
    - 主键缺失：fresh UUID；`SET main fresh PX TTL NX`；OK ⇒ 返回 `{userId:fresh, grant:null, storedValue:fresh}`（注意 storedValue 变纯 UUID）；竞败再 GET 主键并按上述解析+侧车；非法/缺失回退 fresh（不写回）。
    - 主键非法脏值：fresh UUID；`SET main fresh PX TTL`（无 NX 覆盖自愈）+ warn；返回 `{userId:fresh, grant:null, storedValue:fresh}`。（侧车旧值因 userId 不匹配被忽略；新 freeze 会覆盖侧车；可选 `del` 侧车但非必需，残余登记。）
  - `auth.service.ts`：接入基本不变；`pending.storedValue` 为 expected main value（UUID 或 legacy JSON）；`grant = pending.grant ?? signupGrant()`；`grant>0 && pending.grant===null` 时 freeze（expected = `pending.storedValue`；成功后 expected 保持 `pending.storedValue` 即主键值不变）；clear 用 expected；错误/顺序/指纹不变。主键值为 UUID ⇒ 旧 pod 重试可复用 userId（不再覆盖为脏值/重置 TTL）。头注/注释同步（主键纯 UUID + 侧车、旧 pod 兼容、旧 pod 不读侧车 grant 变化窗口/旧 pod 清主键残留侧车 TTL/legacy JSON 兼容/冻结失败/孤儿等残余）。
  - 测试迁移/新增：
    - `registration-pending.test.ts` 重写/扩展：常量/键形状（主键 UUID 与侧车前缀/哈希）/sidecar 解析边界/acquire 各分支（纯 UUID + 侧车 grant、无侧车、sidecar userId mismatch/非法、legacy JSON 主键、脏值覆盖写 UUID、NX 竞败、Redis 异常 fail-open 返回 storedValue UUID）/freeze Lua 参数（2 keys，expected UUID/JSON）/clear 2-key Lua 参数/COMPARE_AND_DELETE_LUA 兼容；不写 JSON 主键。
    - `auth.service.test.ts`：fakeRedis eval 增新 freeze/clear Lua 分支（2 keys；主键值保持 UUID；侧车存/删；TTL 保留）；既有 pending 流程/冻结/冷启 0/遗留 legacy/clear 失败/手机锁迁移断言（`peek(key).value` 期望 UUID、侧车期望 `{userId,grant}`；SET 参数值 UUID；clear eval 断言 keys/args）；新增旧 pod 兼容用例（模拟旧 pod 解析：主键 UUID 合法复用不覆盖；模拟旧 pod clear 只删主键后侧车 TTL 残留并忽略）；滚动升级窗口（旧 pod 不读侧车时 grant 变更仍 14002 残余登记/测试视情况）。
    - opt-in Redis 契约 `registration-pending.redis-contract.test.ts` 更新验证新 freeze（2 keys，PTTL 保留）/clear 2-key Lua；无 Redis 环境 skip。
  - 若用户选 D6=B（保持 JSON + 部署文档）：不改代码；在 design.md/first-deploy/ledger 写清滚动升级建议（发布避开 pending 窗口/排空/接受残余）并登记。若 D6=C 需说明为何不采用（无优势）。

---

## 4. 测试判据

### 4.1 S1（payment-service + protocol + admin 静态/探针）

- `packages/payment-service/test/admin-pay.test.ts`：
  - pinned SQL 更新：`ADMIN_REFUNDS_SELECT_BASE` 新全文（追加 `last_error`,`channel_refund_no`）；`ADMIN_REFUNDS_CSV_HEADER` 12 列逐字；行投影恰 12 键（增 `lastError`、`channelRefundNo`）；详情同形；CSV 表头/行首行逐字含 `last_error,channel_refund_no`（null ⇒ 空、公式注入经 `csvCell` 消毒、BOM/CRLF）；fake Db `refundRow` 增 `last_error`/`channel_refund_no` 字段默认 null 并返回；列表/详情/CSV 用例断言字段值。
  - 若 D1=B：`reconcile` 白名单/非法值 400/三种条件 SQL+参数/与 status+userId 组合/CSV 同/未知键 400。
- `packages/payment-service/test/refund-state.test.ts`：
  - Fake DB：`REFUND_REJECT_CLAIM_SQL` 按新 SQL 实现 cas_miss 守卫（`last_error` 以 `cas_miss:` 开头 ⇒ 0 行）；`SELECT_REFUND_STATUS_SQL` 返回 `last_error`；新增可能需要的注入 hook（模拟 claim 后 marker 写入以测读取守卫分支）。
  - pinned SQL 更新：`REFUND_REJECT_CLAIM_SQL` 新全文（含 `NOT LIKE 'cas_miss:%'`）；`SELECT_REFUND_STATUS_SQL` 新全文（`status`,`last_error`）；其余 SQL 全文断言不变。
  - 新/迁移用例：
    - `approved + cas_miss` 驳回 ⇒ 15009 专门文案（含 `cas_miss`/`人工对账`/禁止驳回）、行仍 approved、`active_slot` 不变、last_error 不变、`applyRollback` 零调用、`rejected` 计数不增；`pending + cas_miss` 同（若构造）；`refund` 不存在/他态/正常 pending/approved 无标记驳回行为不变（15009 泛化文案/成功 rejected）；
    - claim 后 marker 才写入（hook）⇒ claim 成功、读到 cas_miss 跳过 rb、行 rejecting、last_error 保留、零 rb、`rejected` 计数 +1；
    - guard 读失败（`SELECT_REFUND_TARGET_SQL` 持续抛）⇒ error 日志 `phase=reject_guard_read`、fail-safe 标记写入（`cas_miss:` 前缀，含 `reject_guard_read`/人工）、不调用 rb、行 rejecting、返回 rejecting（读状态成功时）、`SELECT_REJECTING_SQL` 不再选该行（`rollbackRecovery()` 0/零 apply）；若 fail-safe 写也持续失败（注入 `REFUND_ROLLBACK_LAST_ERROR_SQL` Infinity）⇒ warn、仍零 rb、行 rejecting（残余登记）；若状态读也失败 ⇒ 抛原 guard 错（零 rb）；
    - 既有 cas_miss 守卫测试迁移（原先期望 rejecting 的改为 15009 留 approved；plainRow 正常 rb 失败/成功路径保留）；CAS 失手重复写不覆盖 cas_miss、M3 等保持；日志无敏感（无 password/token/secret/手机号）。
  - 既有 `admin-pay.test.ts`/refund-state 全部迁移后绿；`npm -C packages/payment-service test` / `run lint`。
- protocol：`packages/protocol/src/payment.test.ts`（若有类型注解/键集需要补编译期；`npm -C packages/protocol run build` + test/lint）；必要时补 AdminPayRefundRow 类型测试（编译期或运行时字面量）。
- admin 静态闸/探针：`verify-admin-static.mjs` 增针脚；若新增退款视图探针则覆盖显示/空值/导出路径；`admin-players-probe.mjs`/`admin-config-tabs-probe.mjs` 保持通过（若 UI 改动影响则同步）。
- 监控：`node scripts/verify-monitoring.mjs` 通过并记录 checks（基线 345，实测为准）；若 D3 新增告警全量同步切片/看板计数并单测/grep 自证。
- 真 promtool/真栈未跑登记。

### 4.2 S2（user-service + api-gateway + admin 静态/探针）

- `packages/user-service/test/device-bindings.service.test.ts`：
  - fakeRedis 增 `pttl`（默认 -2/或按 store）；`getUnbindMarker`：key 无 ⇒ null；key 有 + pttl>0 ⇒ `{deviceId, remainingTtlMs}`；pttl -1/0/-2 ⇒ remaining null/不存在；Redis get 抛错 ⇒ warn + null；pttl 抛错 ⇒ `{deviceId, remainingTtlMs:null}`（按定稿）；
  - `clearUnbindMarker`：有标记 ⇒ 审计 SQL 参数 `(userId, action='unbind_clear', actor, detail={deviceId})` + DEL `risk:unbind:{userId}` + 不删绑定行/不调 DEL `risk:binding`/不 publish/不 set；无标记 ⇒ 幂等 200 零 DEL/零审计（若定稿为无标记也审计则按定稿）；DEL 抛错 ⇒ warn 不抛、仍审计（或按定稿顺序）；审计 DB 失败 ⇒ 抛错且不 DEL（若先审计后 DEL 定稿）；actor 空/缺失由控制器 guard 拒绝（HTTP 面测）；重复清除幂等。
  - 既有 checkOrBind/unbind 测试保持；新增 marker 读取不影响热路径等。
- `packages/user-service/test/risk-admin.test.ts`（真 Nest HTTP 面）：
  - GET `/api/admin/risk/users/u-A` 返回 `unbindMarker`（有/无/Redis 故障 null）与 binding 并存；`RiskProbeModule` FakeRedis 需支持 pttl；
  - DELETE `.../device-unbind-marker`：200 `{code:0,data:{ok:true}}`、Redis DEL 参数、审计行 `action='unbind_clear'`（detail/actor）、不删绑定行/不动 `risk:binding`/不 publish；无标记 ⇒ 200 幂等（无/或按定稿审计、零 set/del? 若定稿仍 DEL 则断言）；缺 actor ⇒ 401；userId 长度非法 ⇒ 400 零查询/零 Redis；userId 编码；Redis DEL 失败 ⇒ 仍 200 + warn；审计失败 ⇒ 500 且不 DEL（若先审计）；GET 读面无角色写要求。
  - 迁移测试（`test/migration.test.ts:550-552`）动作注释含 `unbind_clear`。
- `packages/api-gateway/test/admin-policy.test.ts`：P-r6 正例（super_admin/operator true；finance/viewer false）、反例（无 userId 段/错后缀/多余段/大小写折叠/尾斜杠/GET 落 P-r2 读面）；`gateway.controller.test.ts` 新路由转发/编码/无 body/身份头；`gateway.controller.test.ts` route recognition 列表。
- 静态闸/探针：`verify-admin-static.mjs` 针脚（`/device-unbind-marker`、`unbind_clear` 下拉、按钮/确认/提示文案/路径）；`admin-players-probe.mjs` 更新 stub `unbindMarker` + 断言显示旧设备/剩余 TTL/清除按钮/点击确认/请求路径/失败提示/无标记不显示；`admin-config-tabs-probe.mjs` 保持通过；`npm -C packages/user-service test` / lint、`npm -C packages/api-gateway test` / lint。

### 4.3 S3（currency/user-service/ops 脚本）

- 若 D5=B（脚本）：
  - 测试（建议 `packages/currency-service/test/orphan-reconcile-script.test.ts` 或脚本可导入模块的等价位置；实现时确认 vitest 可导入 `.mjs`）：只读 SQL 文本/`owner_type='user'` 过滤/无 INSERT/UPDATE/DELETE/DDL 语句/limit 校验与上限/JSON/CSV 输出/空结果/参数解析/缺 env 报错/DB 抛错非零退出；静态检查 `scripts/ops/orphan-reconcile.mjs` 只读。
  - 文档：first-deploy 增用法/边界；ledger 注记。
- 若 D6=A（侧车键）：
  - `registration-pending.test.ts` 迁移/扩展（见 §3.3.2 细节）：键常量/哈希/侧车解析（userId 匹配/非法 grant/非对象/坏 JSON）/acquire（纯 UUID+侧车、legacy JSON、脏值覆盖写 UUID 不覆盖为 JSON、NX 竞败再读侧车、Redis 异常 fail-open `storedValue` 为 UUID）/freeze Lua 参数（2 keys，expected UUID，sidecar JSON）/freeze 返回 0/抛错 warn/clear 2-key Lua 参数（expected UUID 删主键+侧车）/sidecar 不匹配忽略；`COMPARE_AND_DELETE_LUA` 仍是手机锁脚本。
  - `auth.service.test.ts` 迁移/扩展：fakeRedis eval 支持新 FREEZE/CLEAR 脚本（2 keys；主键保持 UUID；侧车存入 `{userId,grant}`；TTL 保留）；既有注册重试/冻结/冷启 0/bind 失败/legacy/clear 失败/手机锁/脏值自愈/fail-open 用例全部迁移保判别力；新增模拟旧 pod 读主键 UUID 兼容（主键仍 UUID，非 JSON）、旧 pod 不考虑侧车（文档/测试注记）、侧车残留忽略、clear 删除主键+侧车、PTTL 保留。
  - opt-in Redis 契约测试更新（`registration-pending.redis-contract.test.ts`）：真实 Redis 验证新 FREEZE（2 键、TTL 保留、比较失败 0）与新 CLEAR（按值删主键+侧车）；无 Redis skip 登记。
- 文档：first-deploy（孤儿脚本/SQL 手顺、pending 滚动升级/旧 pod 兼容/残余）、design.md §7.2/§10.1（`register:pending` + 侧车键行、值形态）、ledger、旧 spec 注记。

---

## 5. 错误处理、边界与显式残余

### S1

- **读口**：`lastError`/`channelRefundNo` 为 null 时 JSON 返回 null、CSV 空单元格；`last_error` 可能含渠道错误文本/单号（管理面全角色读，已鉴权；无用户手机号/密码/密钥；公式注入走 `csvCell`）；新增 2 列后旧 CSV 消费方需按列名读取（文档写明 10→12）；管理后台列宽/空值展示；若 D1 不加筛选仍可人工看列/客户端查找。
- **守卫**：claim SQL 排除 `cas_miss:%` 使 `approved+pending` 已带标记行驳回返 15009（不再改态为 rejecting）；文案明确人工对账；正常 pending/approved 无标记行为不变；`stateConflict` 读 `status,last_error` 失败时保持原异常语义；claim 后 marker 竞态窗口仍存在（本地无法关闭外部渠道成功与 claim 的竞态）；guard 读失败 fail-safe 写 `cas_miss:` 可能误伤正常行（保守转人工，runbook 先核渠道/状态）；fail-safe 写失败/DB 持续故障残余（循环⑦可能误选 rejecting 无标记行）；marker 写失败 3 次重试耗尽只 warn（DB 故障恢复后无标记行风险）；不自动重退/不自动回滚外部事实/不自动改终态；`unknown:` 72h/退避表/既有 cas_miss phase/计数不变。
- **告警**：若不加新告警，`approved+cas_miss` 无持续告警（仅写入时 `PaymentRefundCasMiss` 一次 + runbook SQL/管理页列）；无标记 approved 仅人工 SQL/日志；真 promtool/真栈未跑；若加告警则 47/44 全同步后的残余（新指标多副本 gauge 取值/规则阈值）另登记。

### S2

- **展示**：`unbindMarker` 读 Redis `get`+`pttl` 失败按 null + warn（不 500；可能把故障显示为无标记）；`remainingTtlMs` 为 null 表示无 TTL/读取不足；TTL 剩余随时间变化，管理页刷新后变；标记存在不表示绑定行不存在（新设备首绑清标记失败残留场景）；不暴露其他用户信息。
- **清除**：只 DEL `risk:unbind:{userId}`；不删绑行/不改 `risk:binding`/不动令牌/不 revokeAll/不触发踢线/不改开关；重复清除幂等 200；marker 不存在不 404；无效 userId 格式 400；缺 actor/非写角色 401/403；Redis DEL 失败 warn 不翻错（管理员刷新仍见标记；标记仍在，旧设备仍 11005）；审计写入时序/失败语义按定稿（建议先审计后 DEL：审计失败 500 不删；DEL 失败仍 200 + 审计行记录尝试/可能未清，文档登记；或按审查修订）；审计动作名 `unbind_clear` ≤16；`risk_actions.action` 注释/迁移测试同步（不改表结构/无迁移）；滚动升级旧网关无新 route ⇒ 404/旧 policy 403（窗口登记）；清除后旧设备可首绑（若绑定行存在仍 11005 新绑定；若开关关闭 REST 不调用 checkOrBind，网关仍读标记但已清 ⇒ 按开关关闭既有行为）；多副本共享 Redis；不改变其他风险动作与三值。
- **残余**：原「无清除手柄」残余关闭；提交→SET/SET 失败/DEL 失败/开关关闭不清键/滚动旧实例/过期回抢仍登记；清除动作本身审计/Redis 非原子残余登记。

### S3

- **孤儿**：只读无自动清理/无自动回滚资金；脚本依赖 DB 连接与 mysql2 workspace 解析（本机无 DB/真栈不跑，单测 mock）；孤儿 wallet 过滤 `owner_type='user'`（不含 robot）；绑定行与钱包可能不一致；既有 `orphanSignupGrants` gauge 仅流水口径，不与新脚本口径混同；管理员 handoff 仍为 unbind + rotate/补发 + 人工对账；若选管理面方案需登记新端点权限/只读/大列表 limit/CSV 注入；若选维持 SQL 无新代码。
- **pending 侧车**：主键回纯 UUID 后旧 pod 读合法 UUID 复用（不再脏值覆盖/重置 TTL）；侧车 `grant` 冻结保留剩余 TTL（PTTL+SET PX，误差极小；ttl<=0 不冻结）；主键/侧车非原子（先主键后侧车 SET，若侧车写失败仅 warn ⇒ 用当前 grant，后续配置变更可能 14002；主键写后侧车不存在时重试取当前配置）；冻结脚本比较 expected 主键值 + pttl，失败 warn；侧车 TTL 与主键同剩余，旧 pod 只清主键会残留侧车至 TTL（userId 不匹配忽略）；旧 pod 重试不读侧车 ⇒ 滚动窗口内 grant 变更 14002 残余（部署建议避开 pending 窗口/排空/接受）；legacy JSON 主键兼容读取/冻结/清理；脏值覆盖写 UUID（非 CAS）；Redis 异常 fail-open 返回 fresh UUID 不写；不改变 `actionId`/TTL 600s/GET 不续期/不双发/不误释放码；TTL 外/改码异代理/孤儿/冻结失败残余沿用；真 Redis Lua 契约本机 skip/无真栈登记。
- **文档**：所有「第十三批」文本保留历史追加第十四批注记；不删旧文；规则计数若 47/44 需全仓 grep 自证（46/43 历史注记保留）。

---

## 6. 风险与验证

- 验证命令（无 pnpm/Docker/Redis 边界：用 `npm -C <pkg> test` / `npm -C <pkg> run lint`；opt-in Redis 契约 skip；不跑真栈 conformance/promtool/浏览器）：
  - 定向（实现期）：`npm -C packages/payment-service test -- test/refund-state.test.ts test/admin-pay.test.ts`、`npm -C packages/user-service test -- test/device-bindings.service.test.ts test/risk-admin.test.ts test/registration-pending.test.ts test/auth.service.test.ts`、`npm -C packages/api-gateway test -- test/admin-policy.test.ts test/gateway.controller.test.ts`、`npm -C packages/protocol test/test`、`node scripts/verify-admin-static.mjs`、`node scripts/admin-players-probe.mjs`。
  - 全量（收尾）：protocol、user-service、api-gateway、apps/client、config-service、shared、payment-service、room-service、robot-service、currency-service、tools/conformance、game-service、alert-relay、test-utils 的 test/lint；`node scripts/verify-admin-static.mjs`、`admin-players-probe.mjs`、`admin-config-tabs-probe.mjs`、`verify-monitoring.mjs`（记录 checks）、`verify-k8s-manifests.mjs`、`ledger-counts.mjs`。
  - 记录各包用例数/结果、lint、skip、alert-relay 既有 CRLF 环境失败是否仍在、grep 规则计数自证、工作区干净。
- 风险：SQL 常量 pinned 迁移需全面（admin/refund/status 常量多处引用/测试）；fake DB/Redis 扩展要保判别力（不能 mock 掉真实分支）；admin 静态闸/探针选择器/桩数据同步避免假绿；API 行为变化（reject cas_miss 改 15009）需同步 UI 提示/文档；`protocol` 类型改变影响 admin/tests 编译；侧车键/Lua 测试与 opt-in 契约一致；用户决策若选备选（筛选/新告警/管理面孤儿/不改读口）需按对应段落扩展任务与文档同步，不得遗漏规则计数/切片/看板。
- 提交纪律：每任务先红测 → 跑红 → 最小实现 → 跑绿 → 单独 commit，commit 信息尾行 `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`；不推送/不部署/不打 tag/不合并 master。

---

## 7. 涉及文件（按推荐方案；备选方案按决策追加）

- **S1**：`packages/protocol/src/payment.ts`（+ `payment.test.ts` 如需）、`packages/payment-service/src/admin/admin-pay.controller.ts`、`packages/payment-service/src/refund/refund.service.ts`、`packages/payment-service/src/metrics/payment.metrics.ts`（注释/help）、`packages/payment-service/test/admin-pay.test.ts`、`test/refund-state.test.ts`、`admin/index.html`、`admin/app.js`、`scripts/verify-admin-static.mjs`、`deploy/monitoring/prometheus/rules/ftl-alerts.yml`、`scripts/verify-monitoring.mjs`、`docs/superpowers/specs/2026-10-05-payment-spec.md`、`2026-10-05-payment-design.md`、`docs/design.md` §7.7、`docs/ops/first-deploy.md`、`docs/superpowers/plans/2026-10-05-post-payment-handoff.md`、`deviation-ledger.md`。
- **S2**：`packages/user-service/src/risk/device-bindings.service.ts`、`admin-risk.controller.ts`、`admin-risk.service.ts`、`migrations/1790000000000-RiskControl.ts`（注释）、`packages/api-gateway/src/gateway/gateway.controller.ts`、`packages/api-gateway/src/auth/admin-policy.ts`、`packages/user-service/test/device-bindings.service.test.ts`、`risk-admin.test.ts`、`migration.test.ts`、`packages/api-gateway/test/admin-policy.test.ts`、`gateway.controller.test.ts`、`admin/index.html`、`admin/app.js`、`scripts/verify-admin-static.mjs`、`scripts/admin-players-probe.mjs`、`docs/design.md` §5.1/§7.1/§7.2/§10.1、`docs/ops/emergency-playbook.md`、`docs/ops/first-deploy.md`、旧 spec 注记、`deviation-ledger.md`。
- **S3**：`scripts/ops/orphan-reconcile.mjs`、相关测试、`packages/user-service/src/auth/registration-pending.ts`（若侧车）、`auth.service.ts`（注释/接入微调）、`/test/registration-pending.test.ts`、`test/auth.service.test.ts`、`test/registration-pending.redis-contract.test.ts`、`docs/design.md` §7.2/§10.1、`docs/ops/first-deploy.md`、`docs/superpowers/specs/2026-11-03-agent-invite-required-single-use-design.md`、`2027-01-01-batch12-...-design.md`/plan、`2027-01-02-batch13-...-design.md`/plan、`deviation-ledger.md`；若管理面孤儿方案追加 currency admin/gateway/admin UI/静态闸/探针。

---

## 8. 审查记录

### 设计对抗审查（2027-01-02，独立 reviewer）

（待独立子代理审查后填写：阻断/高/中/低发现与处置；修订 spec 后再进入用户决策与 plan。）

### 代码审查记录（待实现后填写）

（待 Task 11 独立 reviewer `BASE..HEAD` 审查后填写。）

## 执行状态

（待 plan 落盘后维护。）
