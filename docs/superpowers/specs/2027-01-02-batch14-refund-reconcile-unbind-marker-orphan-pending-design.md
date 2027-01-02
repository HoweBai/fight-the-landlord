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
3. **持续可发现性**：`PaymentRefundCasMiss` 告警 `increase(payment_refund_total{result="cas_miss"}[10m]) > 0` 仅在计数增量时触发；`approved+cas_miss` 滞留不会持续告警；无标记 `approved` 滞留仅有 runbook SQL（batch13 §3.2.6）。告警规则当前 **46 条 = 43 类**（`deploy/monitoring/prometheus/rules/ftl-alerts.yml` 头注、`scripts/verify-monitoring.mjs:110-116,162-172,231-238`、`tools/conformance/src/slices/slice-16-monitoring.ts:93,123-124,776`、`slice-18-gold-room.ts:25,1634-1636`、`slice-24-ads-relief.ts:26,691,728,731`、payment spec/design、`docs/design.md` §7.7、first-deploy、handoff、ledger 全部同口径）。`07-payment.json` 仅面板标题/序列（无规则计数断言；新增 gauge 时才需同步面板）。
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
| S1 驳回守卫（待裁决） | 推荐：**预读目标素材**（`SELECT_REFUND_TARGET_SQL`；读失败/异常 ⇒ 未 claim、行留原态、异常上抛，不产生 rejecting 无标记行）→ **`REFUND_REJECT_CLAIM_SQL` 增 `AND (\`last_error\` IS NULL OR \`last_error\` NOT LIKE 'cas_miss:%')`**（已带 cas_miss 的行 claim 0 行 ⇒ `stateConflict` 对 reject 查 `status,last_error`，命中 cas_miss 且状态仍 `pending\|approved` ⇒ 15009 专门文案；行保持原态）→ claim 成功计 `rejected` 后按预读 `last_error`（大小写不敏感判定）命中 cas_miss 跳过 inline rb（防御性保留），否则 `applyRollback(target)`。正常 pending/approved（无标记）语义不变；`unknown:` 维持既有驳回语义（runbook 人工核渠道）+ §5 登记。 |
| S1 持续可发现性（待裁决） | 推荐：不新增指标/告警/规则计数（保持 46 条 = 43 类）；扩写 `PaymentRefundCasMiss` runbook（保留全部既有 needles；补 `approved`+`cas_miss` 滞留 SQL、claim 原子守卫/15009 说明、管理页可见性说明）；§5 明示无持续自动告警盲区。若用户选择新增 gauge+告警 ⇒ 47 条 = 44 类并全量同步固化点（见 §3.1.3）。 |
| S2 展示/清除（待裁决） | 推荐：`RiskUserDetail` 增 `unbindMarker: { deviceId: string; remainingTtlMs: number \| null } \| null`（只读，get 失败 warn 返回 null 不 500；pttl 失败/-1/0 ⇒ remainingTtlMs null）；新增 `DELETE /api/admin/risk/users/:userId/device-unbind-marker`（user-service 控制器 + `DeviceBindingsService.clearUnbindMarkerByAdmin` + 网关路由 + policy P-r6 **严格单段正则** super_admin\|operator + admin UI 清除按钮/提示 + 探针/静态闸）；只 DEL `risk:unbind:{userId}`，不删绑行/不动 `risk:binding`/不动令牌/不 revokeAll；有标记先写 `risk_actions(action='unbind_clear', detail={previousDeviceId, readFailed})` 审计（审计失败 500 不 DEL），再 DEL（失败 warn 不翻错，响应仍 200 `{code:0,data:{ok:true}}`；UI 文案「已提交清除，请刷新核实」）；无标记（读成功且为空）⇒ 幂等 200 不写审计不 DEL，marker 缺失不 404；同步 `tools/conformance/src/slices/slice-20-risk-control.ts` 详情键集九→十、迁移动作注释/下拉/文档。 |
| S3 孤儿只读对账（待裁决） | 推荐：**D5 选项 C（维持只读 SQL/手顺，补在途 15 分钟时窗与脚本说明）或 A（管理面只读列表/导出）**；若选 B′：新增只读 shell 脚本 `scripts/ops/orphan-reconcile.sh`（`docker exec`/`kubectl exec` 调 mysql `--batch`，零新依赖；默认过滤 15 分钟内新行并在输出含年龄；`--include-fresh`；不改 protocol/admin/DB/资金；不自动投递以保持「恰好三个」运维脚本不变量，或用户另有裁决时再改 deploy/slice-07.4）。默认 SQL 过滤 `agent_bindings.bound_at < NOW(3) - INTERVAL 15 MINUTE` / `currency_accounts.updated_at < NOW(3) - INTERVAL 15 MINUTE`（`owner_type='user'`），避开 10 分钟注册 pending 在途误报。 |
| S3 pending 滚动（待裁决） | 推荐：主键 `register:pending:{hash}` 新写入保持纯 UUID（兼容旧 pod）；新增侧车键 `register:pending:grant:{hash}` 值 JSON `{"userId","grant"}`，TTL=主键剩余 PTTL（单段 Lua 冻结：校验主键==expected 且 pttl>0；写侧车 PX pttl）；新读路径兼容主键 JSON（batch13 遗留）/纯 UUID + 侧车（校验 userId 匹配）；**主键读成功即权威**，侧车读失败/非法/mismatch 仅 grant=null+warn（绝不改 userId/返回 fresh UUID；仅主键 GET 失败才 fail-open fresh UUID）；脏值覆盖自愈（主键写纯 UUID）；清理 2-key Lua：主键==expected 时删主键+侧车；legacy/失败语义/`actionId`/不双发/不误释放码不变；不改 auth 业务顺序；更新测试/文档。 |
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
  - ① 预读目标 + claim SQL 原子守卫（推荐）：预读 `SELECT_REFUND_TARGET_SQL` 取不可变素材；读失败/异常 ⇒ 未 claim、行留原态、异常上抛（不产生 rejecting 无标记行、不写假 `cas_miss:` 标记、不误伤 pending）；claim SQL 加 `NOT LIKE 'cas_miss:%'` 使已带标记行原子拒绝（15009 专门文案、行保持原态）；保留 claim 后 `last_error` 守卫作防御。残余外部渠道成功与本地 claim 竞态（marker 在 claim 后才写）无法本地关闭（登记）；`approved+unknown:` 仍照既有语义可驳回（runbook 核渠道要求，登记）。
  - ② claim+目标读同事务（备选）：读失败回滚 claim 行留原态；但 FakeRefundDb 需事务回滚模拟、且对 claim 后 marker 竞态无额外收益；不如①简单。
  - ③ claim 后读失败写 `cas_miss:` fail-safe 标记（否决）：会必然误伤普通 `pending` 驳回（pending 不可能已调渠道）并永久卡行、覆盖 `unknown:` 线索、retry 窗口 loop⑦ 仍可能抢先；不采用（登记审查否决理由）。
  - ④ 维持现状：残余明确保留（确定双付路径存在）。
- **S1 持续可发现性**：
  - ① 不新增指标/告警（推荐）：扩写 runbook/SQL + 管理读口可见性；人工闭环；规则 46/43 与切片断言零扩散；盲区：`approved+cas_miss`/无标记 approved 不触发 `PaymentFundOpStalled`（只统计 holding/rejecting）或 `PaymentReconcileDiff`，仅写时一次 `PaymentRefundCasMiss`。
  - ② 新增 gauge（如 `payment_refund_unreconciled{state}` 周期查询 `approved+cas_miss`/`rejecting+cas_miss`/无标记 approved 超 20min；多副本用 `max()` 口径）+ 新告警：持续可发现；需新增指标（10→11 或面板/告警计数 46→47/43→44）并同步 ftl-alerts/verify-monitoring/slice-16/18/24/07-payment dashboard/全部文档/first-deploy/ledger；改动面大、需用户裁决。
  - ③ 仅新增 gauge 无告警：有面板读数但无主动通知，仍需新指标与文档/面板同步，收益有限（不推荐）。
- **S2 解绑标记管理**：
  - ① 展示标记（旧设备 + 剩余 TTL）+ 清除手柄 + 新审计动作（推荐）：误操作/唯一设备解绑可立即恢复原设备首绑；需管理端点/网关 policy/UI/静态闸/探针/审计动作（`unbind_clear` ≤16 字符）+ conformance slice-20 键集九→十；新增写面与审计行。
  - ② 展示 + 清除但不写审计（仅应用日志）：少动作值/迁移注释改动，但缺少管理审计闭环（不推荐，若用户否决新审计动作可选）。
  - ③ 仅展示标记（只读）：减少误判/排障可见性，但无清除手柄，管理员仍只能等 7d/新设备/重置密码。
  - ④ 不改管理面：维持现状 + 文档（批13 残余继续）。
- **S3 孤儿只读对账**：
  - ① 管理面只读列表/导出（新接口/字段）：管理员无需 DB 权限可视；需 gateway/服务端/UI/静态闸/探针/切片同步；只读不清理；改动面较大。
  - ② 只读运维脚本：Node + mysql2 直连（原 spec 推荐）**生产不可执行**（MySQL 端口不发布宿主、宿主无 node、依赖 checkout）；改为 shell 脚本走 `docker exec`/`kubectl exec` mysql `--batch`（零新依赖）可行，但需决定是否纳入 `/home/ubuntu/ftl-ops/` 投递（会改「恰好三个」不变量与 slice-07.4）或仅仓库/手工复制说明；默认加 15 分钟在途时窗避免误报。
  - ③ 维持 SQL/手顺：零代码；补充在途 15 分钟时窗/年龄输出说明；可见性无新增自动化。
- **S3 pending 滚动升级**：
  - ① 侧车键 `register:pending:grant:{hash}`（推荐）：主键新写入保持纯 UUID（旧 pod 读 UUID 合法复用，不再把 JSON 当脏值覆盖 ⇒ 关闭身份丢失/重置 TTL 主窗口）；grant 快照存侧车并校验 userId；侧车读失败仅 grant=null 不丢主键 userId；旧 pod 忽略侧车（grant 变更窗口/旧 pod 清主键残留侧车 TTL 兜底登记）；需用户批准新 Redis 键。
  - ② 维持 JSON 主值 + 滚动部署顺序/排空约束 + 文档：不改键；旧 pod 窗口仍在（部署建议避开 pending 窗口/接受残余，batch13 已有）。
  - ③ 双读/双写兼容层：若主键仍写 JSON，旧 pod 仍视为脏值（不能解决冲突）；若主键回落 UUID 而不存 grant 快照则回到 14002 风险；不优于 ①。
- **S3 孤儿清理**：本批不做任何自动清理/自动回滚（除非用户另行明确裁决；默认登记 + 只读）。

### 2.2 决策表（D1–D8）与用户决策点

| # | 片 | 决策点 | 推荐（待用户 2027-01-02 拍板） | 备选/说明 |
|---|---|---|---|---|
| **D1** | S1 | 是否推翻 U10，在管理退款行/详情/CSV/UI 暴露 `lastError` + `channelRefundNo` | **推荐 A：暴露**（JSON 键 `lastError`/`channelRefundNo`；CSV 末尾追加 `last_error,channel_refund_no`；详情随行；UI 加两列） | B：A + `reconcile` 筛选参数；C：仅新只读筛选不改行；D：维持 U10 仅 runbook |
| **D2** | S1 | 驳回守卫原子化方案（含行为变更） | **推荐：① 预读目标素材（读失败 ⇒ 未 claim、行留原态、异常上抛，不落 rejecting 无标记）+ claim SQL 增 `NOT LIKE 'cas_miss:%'` 原子守卫（已带标记 ⇒ 15009 专门文案、行保持原态）+ 保留 claim 后 `last_error` 守卫**。已带 `cas_miss:` 的 `approved`/`pending` 行驳回由 batch13「200 rejecting」改为「409/15009 专门文案」需用户拍板。`unknown:` 行本批不阻断（保持既有语义+runbook 人工核渠道，§5 登记残余） | 仅保持 batch13 旧行为（claim 后读守卫，不加 claim SQL 护栏）；仅加 claim 后预读硬化不改变 200 语义；维持现状（登记残余）；见 §3.1.2 |
| **D3** | S1 | 是否新增 `approved+cas_miss`/无标记 approved 的 gauge/周期对账或告警 | **推荐：不新增指标/告警（保持 46 条 = 43 类）**；扩写现有 `PaymentRefundCasMiss` runbook + 管理可见性/人工 SQL 闭环；§5 明示「无持续自动告警」盲区（仅写时一次 `PaymentRefundCasMiss`；`PaymentFundOpStalled`/`PaymentReconcileDiff` 均不覆盖 approved 滞留） | 新增 gauge + 新告警（规则 47 条 = 44 类，全量同步切片/看板/文档）；仅 gauge 无告警（不推荐） |
| **D4** | S2 | 管理面是否展示解绑标记、是否新增清除动作、是否新增风险审计动作 | **推荐 A：展示（旧设备 + 剩余 TTL）+ 清除端点 `DELETE /api/admin/risk/users/:userId/device-unbind-marker`（super_admin\|operator，P-r6）+ 审计动作 `unbind_clear`（detail `{previousDeviceId, readFailed}`）**；同步 conformance slice-20 详情键集九→十（新增 `unbindMarker`） | B：展示+清除但不写 `risk_actions`（仅应用日志）；C：仅展示只读；D：不改管理面仅文档 |
| **D5** | S3 | 孤儿绑定/钱包只读对账形态 | **推荐：C（维持只读 SQL/手顺 + 补在途 15 分钟时窗与脚本说明；零新增接口/投递）或 A（管理面只读列表/导出）**；**原 B（Node `scripts/ops/orphan-reconcile.mjs`）经设计审查判定生产不可执行**（MySQL 端口不发布到宿主、宿主不一定有 node、依赖仓库 checkout、与「恰好三个」运维脚本投递不变量冲突） | A：管理面只读列表/导出（新读端点+财务面板+闸/探针/切片同步；只读不清理）；B′：只读 shell 脚本走 `docker exec`/`kubectl exec`（零新依赖，但需决定是否纳入 `/home/ubuntu/ftl-ops/` 投递并改「恰好三个」与 slice-07.4）；C：维持只读 SQL/手顺（补 15 分钟在途说明） |
| **D6** | S3 | pending JSON 滚动升级是否新增侧车 Redis 键 | **推荐 A：新增 `register:pending:grant:{hash}` 侧车键，主键新写入回纯 UUID**（旧 pod 兼容；侧车 `{userId,grant}` 校验归属；TTL=主键剩余 PTTL；侧车读失败不得丢弃主键 userId） | B：保持 JSON + 部署顺序/排空文档（接受旧 pod 窗口）；C：双读/双写兼容层（无优势/仍残留） |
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

#### 3.1.2 驳回守卫原子化（D2=预读 + claim SQL 原子守卫）

- 判定 helper：`isRefundCasMissMarker(lastError: string | null): boolean` —— `lastError !== null && lastError.toLowerCase().startsWith(REFUND_CAS_MISS_MARKER)`（与 MySQL `LIKE 'cas_miss:%'` 在 `utf8mb4_0900_ai_ci` 下大小写不敏感同口径；`review` 守卫与 `stateConflict` 共用）。
- SQL 常量：
  - `REFUND_REJECT_CLAIM_SQL` 新全文：
    `"UPDATE \`payment_refunds\` SET \`status\`='rejecting', \`reviewed_by\`=?, \`reviewed_at\`=NOW(3), \`review_note\`=? WHERE \`refund_no\`=? AND \`status\` IN ('pending','approved') AND (\`last_error\` IS NULL OR \`last_error\` NOT LIKE 'cas_miss:%')"`
    （`SELECT_REFUND_TARGET_SQL` 投影不变；`REFUND_ROLLBACK_LAST_ERROR_SQL`/`SELECT_REJECTING_SQL` 不变。）
  - `SELECT_REFUND_STATUS_SQL` 扩展为 `'SELECT \`status\`, \`last_error\` FROM \`payment_refunds\` WHERE \`refund_no\` = ?'`（`readStatus` 仍只取 `status`；`stateConflict` 可同查 `last_error`；fake DB 返回加 `last_error`；pinned 测试迁移）。
- `stateConflict`（`:768-782`）：对 `action==='reject'` 且 `current` 仍为 `pending|approved` 且 `isRefundCasMissMarker(lastError)` ⇒ message：
  `退款单 ${refundNo} 命中 cas_miss 对账线索（渠道退款可能已成功），禁止驳回并跳过自动 refund_rb——需人工对账（当前状态 ${current}）`（仍 `ErrCode.PAY_STATE_CONFLICT` 15009）；其余（含 approve/不存在/他态）文案不变。
- `review('reject')`（`:631-649`）——**预读目标 + claim SQL 原子守卫**：
  ```ts
  // ① 预读目标素材（读失败/异常 ⇒ 未 claim、行留原态、不产生 rejecting 无标记行；素材字段不可变）。
  let target: RefundTargetRow | null = null;
  try {
    const rows = (await this.dataSource.query(SELECT_REFUND_TARGET_SQL, [refundNo])) as RefundTargetRow[];
    target = rows[0] ?? null;
  } catch (err) {
    this.logger.error(
      `退款 ${refundNo} 驳回预读目标失败（未 claim/未退款回滚，行保持原态）: ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
    throw err;
  }
  if (target === null) throw await this.stateConflict(refundNo, 'reject');
  // ② claim：SQL 原子守卫（status + 非 cas_miss 标记）。已带 cas_miss 或状态已变 ⇒ 0 行。
  const claimed = await this.dataSource.query(REFUND_REJECT_CLAIM_SQL, [admin, note, refundNo]);
  if (affectedRowsOf(claimed, `退款 ${refundNo} 审驳回 claim`) !== 1) {
    throw await this.stateConflict(refundNo, 'reject');
  }
  paymentRefundTotal.labels('rejected').inc();
  // ③ 防御性保留（claim SQL 已挡 cas_miss；预读素材不重读）。
  const lastError = typeof target.last_error === 'string' ? target.last_error : null;
  if (isRefundCasMissMarker(lastError)) {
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
  - 说明：
    - pre-read 成功但 claim 前 marker 被并发写入：claim SQL `NOT LIKE 'cas_miss:%'` 当前读失败（0 行）⇒ `stateConflict` 查 `status,last_error` 命中 ⇒ 15009 专门文案，行保持原态；
    - pre-read 失败：未 claim、无 rejecting、无标记污染；管理员可重试；
    - claim SQL 的 `LIKE` 在 MySQL 大小写不敏感；helper 同口径；
    - 已带 `cas_miss:` 的 `approved`/`pending` 行驳回由 batch13「200 rejecting」改为 409/15009 专门文案、行保持原态（需用户 D2 拍板；文档全部同步）；
    - `unknown:` 行未被本守卫阻断：仍可按既有语义驳回并 inline `refund_rb`（runbook 既要求「驳回前核渠道」；§5 显式登记残余，危险但人工可控，避免阻断核后合法驳回需额外解锁设计）；
    - 残余：claim 成功之后、rb 期间并发 `sendRefund` 写入 `cas_miss:` 的窗口（本地无法关闭外部渠道成功与 claim 竞态）仍存在；marker 写失败 3 次耗尽只 warn；fail-safe 标记方案被否决（pending 假阳性/卡行/覆盖 unknown）。
  - 若用户 D2 选「保留旧行为（不加 claim SQL 守护）」：仍用 pre-read（读失败不再产生 rejecting 无标记）但 claim SQL 保持全文 OF 原样、`stateConflict` 文案不变；`approved+cas_miss` 驳回 claim 成功后按预读 lastError 跳过 rb 返回 rejecting（batch13 语义）；测试迁移相应不同。
- 类头「CAS 失手/本地收口失败」段更新：预读/claim SQL 排除 cas_miss（15009 转人工）；残余（claim→rb 竞态、marker 写失败、`unknown:` 既有语义）如实登记。

#### 3.1.3 告警/监控与文档（D3=不新增告警）

- `deploy/monitoring/prometheus/rules/ftl-alerts.yml`：
  - 若 D1 暴露字段：runbook 中「管理页退款视图不显示 last_error」改为「管理页退款视图显示 `lastError`/`channelRefundNo`（仍可日志/MySQL 检索）」；保留既有全部 verify-monitoring needles（`refund_no`、`channel_refund_no`、`currency_ops`、`不自动重退`、`不自动回滚渠道事实`、`refund_rb`、`PaymentFundOpStalled`、`cas_miss`、`phase=cas_write`、`phase=read_status`、`INTERVAL 20 MINUTE`、`不自动重放无标记 approved`、`跳过自动 refund_rb`）；新增 `approved`+`cas_miss` 查询 SQL（`WHERE status='approved' AND last_error LIKE 'cas_miss:%'`）与「已带 cas_miss 的行驳回被 15009 拒绝（行保持原态）」说明；删除/改写「管理页驳回对 cas_miss 行已跳过自动 refund_rb」旧措辞需同步全部文档/test（见 §4.1）。
  - 规则数/头注/表达式/severity 不变（保持 **46 条 = 43 类**）；若用户 D3 选新增告警：新增 `PaymentRefundUnreconciled`（名称/expr/severity 待定），规则数 47 条 = 44 类并全量同步。
- `scripts/verify-monitoring.mjs`：更新 `PaymentRefundCasMiss` needles（`不显示 last_error` 断言同步为新文案，如「管理页」/`lastError`；保留关键不自动重退等）；新增 `approved`+`cas_miss` 文案与「15009/禁止驳回」与 YAML 共含字面量；**新增 `js-yaml` 解析校验 `ftl-alerts.yml`（根 devDependency 已有；`node -e "require('js-yaml').load(...)"` 或 createRequire）** 防 runbook 长 plain scalar 语法错误直到权威轮才暴露；记录 checks（基线 345，实测为准）。若新增告警：`EXPECTED_ALERTS`+1、`ALERT_PREDICATES`、`GLOBAL_ALERTS`、结构断言、头注 47/44。
- 文档：payment spec §2.6 追加「【2027-01-02 第十四批注记】」、payment-design、`docs/design.md` §7.7、first-deploy（告警清单/退款审批已知形态/新增管理面字段与 SQL/守卫 15009 行为/残余）、handoff、ledger；全部旧「cas_miss 行驳回返回 rejecting」措辞改为「已带 cas_miss 行驳回被 15009 拒绝，行保持原态；预读失败不改态」。
- 若用户 D3 选 B（新增 gauge+告警）：最小形态：在 payment-service `metrics/payment.metrics.ts` 新增 gauge `payment_refund_unreconciled{state}`（`state` ∈ `approved_cas_miss|rejecting_cas_miss|approved_no_marker`；扫描轮/refresh 时按 SQL 计数 set；多副本 alert 用 `max()` 口径）；`ftl-alerts.yml` 新增规则 `PaymentRefundUnreconciled`（全局无 game_type；expr 命中 gauge >0；severity/for 待用户确认）；同步 `verify-monitoring.mjs`、slice-16/18/24 计数/名集/注释（46→47、43→44）、`07-payment.json` 面板、payment spec/design（指标 10→11）/first-deploy/design.md/ledger、`tools/conformance` 注释；新增测试。此项改动面大，未拍板不做。

### 3.2 S2（设备解绑标记管理手柄，D4=A 推荐）

#### 3.2.1 user-service 服务与控制器

- `packages/user-service/src/risk/device-bindings.service.ts`：
  - **方法命名分离**（既有 private `clearUnbindMarker(userId)` 被 `checkOrBind` 首绑成功路径调用，不得写审计/不得改名冲突）：
    - 私有 `clearUnbindMarkerAfterRebind(userId: string)`（原 `clearUnbindMarker` 更名；`checkOrBind` 调用点同步；best-effort DEL 失败 warn 文案保持）；
    - 公开管理方法 `clearUnbindMarkerByAdmin(userId: string, actor: string)`。
  - 新增导出常量：
    ```ts
    export const DEVICE_UNBIND_MARKER_CLEAR_AUDIT_INSERT_SQL =
      "INSERT INTO risk_actions (user_id, action, actor, reason, review_id, detail) VALUES (?, 'unbind_clear', ?, NULL, NULL, ?)";
    ```
    （`action='unbind_clear'` 12 字符 ≤ varchar(16)；`detail` 命名与既有 `device_unbind` 一致：`{ previousDeviceId: string|null, readFailed: boolean }`。）
  - `getUnbindMarker(userId: string): Promise<{ deviceId: string; remainingTtlMs: number | null } | null>`：
    - 仅 `redis.get(riskUnbindKey(userId))` 抛错 ⇒ warn + 返回 `null`（展示面 fail-open，不 500）；
    - `get` 返回 null ⇒ `null`；返回字符串 ⇒ 读取 `redis.pttl(key)`：`pttl` 抛错/返回 `-1`/`<=0`（除 `-2`）⇒ `remainingTtlMs: null`（仍返回 deviceId）；`pttl === -2`（get 后过期）⇒ `null`；`pttl > 0` ⇒ `remainingTtlMs: ttl`。
  - `clearUnbindMarkerByAdmin(userId: string, actor: string)`（**清除契约状态表**，无「待定」）：
    1. `const existing = await this.getUnbindMarker(userId)`；注意需知道是否 readFailed：实现内部可拆分 `readUnbindMarker` 返回 `{existing, readFailed}`（get 抛错 ⇒ readFailed=true, existing=null; 其他同 getUnbindMarker），对外 `getUnbindMarker` 包装返回 existing。
    2. `!readFailed && existing === null` ⇒ **幂等 no-op**：直接返回（不写审计、不 DEL）；控制器返回 200 `{code:0,data:{ok:true}}`；重复清除/无标记均此路径，**marker 缺失不 404**。
    3. 有标记或 readFailed：
       - 先写审计（审计失败 ⇒ 异常上抛 500，**不执行 DEL**，保证写面无审计副作用）：
         `await this.dataSource.query(DEVICE_UNBIND_MARKER_CLEAR_AUDIT_INSERT_SQL, [userId, actor, JSON.stringify({ previousDeviceId: existing?.deviceId ?? null, readFailed })])`；
       - 再 `try { await this.redis.del(riskUnbindKey(userId)); } catch (err) { warn }`（DEL 失败**只 warn 不翻错**，仍返回 200；审计行已留尝试记录；残余：审计 detail 不记录 DEL 成功与否，管理员刷新详情可见标记是否仍在）；
       - 不删绑定行、不改 `risk:binding`、不动令牌、不 revokeAll、不 publish、不 set、不读/改 `ConfigCacheService` 开关。
    - 控制器 `packages/user-service/src/risk/admin-risk.controller.ts`：
      ```ts
      @Delete('users/:userId/device-unbind-marker')
      @HttpCode(200)
      async clearDeviceUnbindMarker(@Param('userId') userId: string, @Req() req: AdminRequest) {
        if (typeof userId !== 'string' || userId.length < 1 || userId.length > 36) throw badRequest(USER_ID_MESSAGE);
        const actor = adminActorOf(req);
        try { await this.deviceBindings.clearUnbindMarkerByAdmin(userId, actor); }
        catch (err) { if (err instanceof DomainError) throw toHttpException(err); throw err; }
        return { code: ErrCode.OK, data: { ok: true } };
      }
      ```
      路由与 `device-binding` 同级；`userId` 校验先于 IO；DELETE 自动落 `XAdminGuard` 写面（缺 actor 401）。
  - `AdminRiskService.getUserDetail`（`admin-risk.service.ts:605-629`）：
    - 在 binding 后 `const unbindMarker = await this.deviceBindings.getUnbindMarker(userId);`；`RiskUserDetail`（`:140-197`）加：
      ```ts
      /** 解绑后旧设备拒绝标记（risk:unbind；只读展示；无/读失败 ⇒ null）。 */
      unbindMarker: { deviceId: string; remainingTtlMs: number | null } | null;
      ```
    - Redis 读失败按 null + warn（不 500）；**同步 `tools/conformance/src/slices/slice-20-risk-control.ts`**：本地 `RiskUserDetail` 接口（`:653`）增 `binding?: {deviceId:string;boundAt:number}|null` 与 `unbindMarker: {deviceId:string;remainingTtlMs:number|null}|null`（或与实际响应同形），`:959-964` 键集断言九→十（`'unbindMarker'` 加入排序键集）与文案/注释同步；这是权威轮 conformance 必过面（审查阻断 #1）。
  - 迁移注释/测试：`migrations/1790000000000-RiskControl.ts:65` 动作注释追加 `|unbind_clear`（同步 `test/migration.test.ts:550-552` 断言原文；**不改表结构，无新迁移**；存量库 `SHOW CREATE TABLE` 注释不回溯——§5 登记）；`risk-admin.test.ts` FakeRiskAdminDb/FakeRedis 补 `pttl`、解绑清除审计 SQL 全文识别；`device-bindings.service.test.ts` fakeRedis 补 `pttl`。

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
- `packages/api-gateway/src/auth/admin-policy.ts`：新增 P-r6（置于 P9 之前、P-r5 旁），**严格单段正则（同 P14 reset-password 先例；不复用 `isPayActionPath`——其对多段 userId 也返回 true）**：
  ```ts
  // P-r6（第十四批）：DELETE /api/admin/risk/users/:userId/device-unbind-marker
  // 严格单段 userId（多段/空段/多余尾段/尾斜杠不命中；归一化后尾斜杠已剥除）⇒ super_admin | operator
  if (method === 'DELETE' && /^\/api\/admin\/risk\/users\/[^/]+\/device-unbind-marker$/.test(p)) {
    return allows('super_admin', 'operator');
  }
  ```
  测试 `admin-policy.test.ts` 加 P-r6 正反例：super_admin/operator true、finance/viewer false；`/users/a/b/device-unbind-marker`、`/users//device-unbind-marker`、`/users/device-unbind-marker`、`/users/u/device-unbind-marker/extra`、`/users/u/device-binding/device-unbind-marker` 全落 P9（含 super_admin false）；大小写折叠（`/API/ADMIN/RISK/USERS/u-1/DEVICE-UNBIND-MARKER`）operator true；尾斜杠经 normalization 仍中；GET 同路径落 P-r2 读面（operator true / viewer false）；POST/PUT 落 P9。
- `packages/api-gateway/test/gateway.controller.test.ts`：新路由转发/路径参数编码/无 body/身份头；route recognized 列表（`:2183-2205`）补该路径；`adminRiskClearDeviceUnbindMarker`。

#### 3.2.3 管理后台 UI/静态闸/探针

- `admin/app.js` 风控详情卡（审查阻断 #3）：
  - **`buildRiskBindingCard` 的 `!valid` 早退之前渲染解绑标记**：改为 `buildRiskBindingCard(td, row, binding, unbindMarker)`（调用点 `renderRiskDetail` `:9641` 传 `d.unbindMarker`）；在 `if (!valid)` 之前（或拆独立 `buildRiskUnbindMarkerCard(td, row, d.unbindMarker)` 由 `renderRiskDetail` 无条件调用）展示：若 `unbindMarker` 存在 ⇒ 文案「旧设备解绑标记：`deviceId` · 剩余 TTL：约 N 天/小时（或「TTL 未知/已过期」当 `remainingTtlMs === null`）」 + 「清除解绑标记」按钮（仅 `canPlayerWrite()` 渲染——super_admin|operator；服务端 P-r6 仍权威）；`binding === null` + 有标记时仍显示卡片/清除按钮（管理解绑后最常见态）。
  - 玩家详情页 `showPlayerDetail`（`:10931-11025`）在「绑定设备」行后独立展示解绑标记行 + 清除按钮（仅 `d.unbindMarker` 存在且 `canPlayerWrite()`；不依赖 `d.binding`）。
  - 清除动作（两处共用函数 `clearRiskUnbindMarker(row)`）：`confirm` 二次确认（只清除旧设备拒绝标记；不删除当前绑定、不改令牌/不踢线、不 revokeAll；清除后原设备可再次首绑；若已有新绑定行则新绑定闸仍生效）→ `DELETE /api/admin/risk/users/:userId/device-unbind-marker` → 200 提示「已提交清除解绑标记（请刷新核实）」+ 重拉详情（刷新后标记消失/仍在）；403/400/404/网络分支同解绑只按 HTTP status 分流；按钮在途禁用。
  - 审计动作：`RISK_ACTION_LABELS` 可按需加 `unbind_clear: '清除解绑标记'`（仅展示；未知值原样回显亦可）；`admin/index.html` `#ar-action` 下拉加 `<option value="unbind_clear">unbind_clear</option>`。
  - 头注/注释更新（bind 卡片说明 + 清除语义 + 残余）。
- `scripts/verify-admin-static.mjs`：针脚/平衡块精确断言 `'/device-unbind-marker'`、`unbindMarker` 展示/清除函数调用 `DELETE`/confirm 文案/"已提交清除"提示、`canPlayerWrite` 门面、两处入口均调用（风控详情卡 + 玩家详情）、`index.html` 的 `#ar-action` 下拉含 `unbind_clear`（`arActionSelect` 既有断言旁）。
- `scripts/admin-players-probe.mjs`：stub `/api/admin/risk/users/` 响应增 `unbindMarker`（先有值 `{deviceId:'d-old', remainingTtlMs: 6*86400000}`，再切 null 态）；模拟 DELETE `.../device-unbind-marker` 200；断言：有标记时显示旧设备/剩余 TTL/清除按钮（即使 `binding:null` 也显示）；点击 confirm 取消不发请求、确认后请求路径正确、提示「已提交清除」、重拉详情；无标记/`remainingTtlMs:null` 文案「TTL 未知/已过期」；viewer/finance 角色（若探针覆盖角色则）清除按钮不渲染；保留既有解绑/重置密码断言。
- 文档：`docs/ops/emergency-playbook.md`（设备解绑段：新增管理展示/清除手柄、权限/审计动作 `unbind_clear`、幂等/失败 warn、清除后旧设备可首绑、残余）；`docs/ops/first-deploy.md`（设备解绑/管理员手顺 + 审计动作下拉）；`docs/design.md` §5.1/§7.1/§7.2/§10.1（标记展示/清除端点/审计动作全集/风险动作）；旧 account/session/risk spec 注记；`deviation-ledger.md`；`tools/conformance/src/slices/slice-20-risk-control.ts`。

### 3.3 S3（孤儿只读对账 + pending 滚动升级，D5 待用户、D6=A 推荐）

#### 3.3.1 孤儿绑定/钱包只读对账（D5 选项）

- 背景修正（审查阻断 #4）：MySQL 端口不发布宿主（`docker-compose.yml:80-102`）、宿主无 node/仓库依赖、`deploy.sh`/`deploy-k3s.sh` 运维脚本投递有「恰好三个」不变量（`scripts/deploy/deploy.sh:127-135`、`slice-07.4-pipeline.ts` `FTL_OPS_ALLOWED`）⇒ 原 Node `scripts/ops/orphan-reconcile.mjs`（mysql2 直连）**生产不可执行，否决**。
- 公共 SQL 口径（只读、无写语句；**加 15 分钟在途时窗**，避开 10 分钟 `register:pending` 注册在途：`agent_bindings` 先于 users 写入、`currency_accounts` 在 `signup_grant` apply 时先建行）：
  - 孤儿绑定（默认仅 ≥15min）：`SELECT b.owner_id, b.agent_id, b.bound_at, TIMESTAMPDIFF(SECOND, b.bound_at, NOW(3)) AS age_seconds FROM agent_bindings b LEFT JOIN users u ON u.id = b.owner_id WHERE u.id IS NULL AND b.bound_at < NOW(3) - INTERVAL 15 MINUTE ORDER BY b.bound_at DESC, b.owner_id ASC LIMIT ?`（COUNT 同过滤；`--include-fresh` 时可去时窗条件）。
  - 孤儿钱包（`owner_type='user'`；`currency_accounts` 无 `created_at`，以 `updated_at` 作新鲜度代理）：`SELECT a.owner_id, a.balance, a.updated_at, TIMESTAMPDIFF(SECOND, a.updated_at, NOW(3)) AS age_seconds FROM currency_accounts a LEFT JOIN users u ON u.id = a.owner_id WHERE a.owner_type = 'user' AND u.id IS NULL AND a.updated_at < NOW(3) - INTERVAL 15 MINUTE ORDER BY a.owner_id ASC LIMIT ?`（COUNT 同过滤）。
  - 只读，不自动删绑定/不改钱包/不自动回滚资金；人工处置仍 `POST /api/admin/agents/unbind` + rotate/补发 + 人工对账。
- **选项 C（维持只读 SQL/手顺；推荐给非增长）**：不改代码；在 `docs/ops/first-deploy.md` / `docs/design.md` §7.2/§10.1 / ledger 追加第十四批注记：15 分钟在途时窗、年龄列、`--include-fresh` 等价 SQL、`owner_type='user'`、只读不清理；保留 batch13 SQL 历史正文。
- **选项 A（管理面只读列表/导出；需用户拍板新读接口/UI）**：在 currency-service `admin-finance.controller.ts` 新增只读 `GET admin/wallet/reconcile/orphans`（同库 SELECT；返回 `{orphanBindings: {count, items, truncated}, orphanWallets: {count, items, truncated}}`；items 上限 200 固定/`limit` 校验 1..200；默认 15min 过滤 + query `includeFresh=true` 可选——需严格白名单与网关同步）；网关 `gateway.controller.ts` 新转发路由（`GET /api/admin/wallet/reconcile/orphans`，无 query 或严格白名单）与 policy：GET 走 P8 任意已认证（与现有 `GET /api/admin/wallet/reconcile` 同面；如要限制角色需新增 P 条目）；admin 财务对账面板（`admin/app.js` 财务→对账）展示计数 + 列表/导出 CSV（若做导出沿用 csvCell），静态闸/探针/slice-19 路由/权限断言同步；测试用 Fake/真 Nest 管线断言 SQL 只 SELECT/15min 过滤/`owner_type='user'`/limit 边界/只读无删除。**不自动清理/不自动回滚资金。**
- **选项 B′（只读 shell 脚本；若用户选运维脚本）**：新增 `scripts/ops/orphan-reconcile.sh`（POSIX bash，`set -euo pipefail`；照 `backup.sh`：`docker exec -i ftl-mysql sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" --batch ...'` 只读；口令从容器 env 取不落盘；支持 `--runtime docker|k8s`（k8s 走 `kubectl -n ftl exec ... -- mysql`）或先仅 docker 并在 first-deploy 给 k8s 等价命令；`--include-fresh`、`--limit N`（1..1000）、`--json`/`--csv`；无写语句；错误非 0；`bash -n` 语法自检）；**不加入 `/home/ubuntu/ftl-ops/` 自动投递**（保持「恰好三个」不变量与 slice-07.4 不变；文档给手工 `scp`/仓库内运行说明）；若用户明确要求纳入自动投递需改 `deploy.sh`/`deploy-k3s.sh`/`slice-07.4` 允许名单/first-deploy 的「恰好三个」文案与断言（额外范围，计划前再确认）。测试：shell 语法检查 + 只读 SQL 文本断言（可加 `--print-sql` 模式供测试/`verify-*`），无 DB 真栈登记。

#### 3.3.2 pending 侧车键（D6=A）

- `packages/user-service/src/auth/registration-pending.ts`：
  - 键/值（**侧车键名按任务给定 `register:pending:grant:{hash}`**；审查指出的前缀重叠处理：所有测试 helper/运维过滤按精确键名区分主键与侧车——`registerPendingKey(phone)` 是主键恰等，`registerPendingGrantKey(phone)` 是侧车；清理 `register:pending:*` 式运维若一并删两者属安全（pending 状态整体清除）；代码读取只用精确键名，不用前缀扫描）：
    ```ts
    export const REGISTER_PENDING_KEY_PREFIX = 'register:pending:';
    export const REGISTER_PENDING_GRANT_KEY_PREFIX = 'register:pending:grant:';
    export function registerPendingGrantKey(phone: string): string {
      return `${REGISTER_PENDING_GRANT_KEY_PREFIX}${createHash('sha256').update(phone.trim()).digest('hex')}`;
    }
    export function encodePendingUserId(userId: string): string { return userId; } // 新写入主键=纯 UUID
    export function encodePendingGrantSnapshot(userId: string, grant: number): string {
      return JSON.stringify({ userId, grant });
    }
    ```
    `parsePendingValue(raw)` 保留兼容：纯 UUID ⇒ `{userId: raw, grant:null}`；JSON `{userId,grant}`（batch13 遗留）合法 ⇒ `{userId, grant}`；非法 ⇒ null。
    `parsePendingGrantSnapshot(raw, expectedUserId)`：JSON plain object、userId===expectedUserId 合法 UUID、grant 安全整数 0..1_000_000；非法/不匹配 ⇒ null。
  - `FREEZE_PENDING_GRANT_LUA`（2 keys）：
    ```
    local cur = redis.call('get', KEYS[1]); if cur ~= ARGV[1] then return 0 end; local ttl = redis.call('pttl', KEYS[1]); if ttl <= 0 then return 0 end; redis.call('set', KEYS[2], ARGV[2], 'PX', ttl); return 1
    ```
    `freezePendingGrant(redis, phone, userId, expectedValue, grant, logger)`：newValue=`encodePendingGrantSnapshot(userId,grant)`；`eval(FREEZE_PENDING_GRANT_LUA, 2, registerPendingKey(phone), registerPendingGrantKey(phone), expectedValue, newValue)`；返回 1 ⇒ `{frozen:true, storedValue: expectedValue}`（主键值不变）；0 ⇒ warn `registration pending grant freeze skipped (value changed or missing TTL)` + `{false, expectedValue}`；异常 ⇒ warn `registration pending grant freeze failed: ...` + `{false, expectedValue}`。
  - `CLEAR_PENDING_REGISTRATION_LUA`（2 keys）：
    ```
    if redis.call('get', KEYS[1]) == ARGV[1] then redis.call('del', KEYS[1]); redis.call('del', KEYS[2]); return 1 else return 0 end
    ```
    `clearPendingUserId(redis, phone, expectedValue, logger)` 用 2 keys（主键、侧车键；ARGV[1]=expectedValue）；异常 warn 既有文案。`COMPARE_AND_DELETE_LUA` 保持供 `auth.service` 手机锁释放（及兼容导出）。
  - `acquirePendingRegistration(redis: Pick<Redis,'get'|'set'>, phone, logger)` 语义定稿（审查阻断 #5）：
    1. **主键读取**（唯一决定 userId 的读）：`existing = await redis.get(mainKey)` 在 try/catch 内；GET 抛错 ⇒ warn `registration pending userId unavailable:` + 返回 `{userId: fresh, grant: null, storedValue: encodePendingUserId(fresh)}`（fail-open 不写，同既有）。
    2. `existing` 为 null ⇒ fresh UUID + `SET main fresh PX TTL NX`；OK ⇒ `{fresh, null, fresh}`；竞败再 GET 主键；仍无/非法 ⇒ 返回 fresh（不写回）。
    3. `existing` 非 null：`parsePendingValue(existing)`；非法（脏值/空串/坏 JSON）⇒ fresh UUID + `SET main fresh PX TTL`（无 NX 覆盖自愈，写纯 UUID）+ warn `registration pending userId invalid; replaced with fresh uuid` ⇒ `{fresh,null,fresh}`。
    4. 合法 ⇒ `const userId = parsed.userId`；若 `parsed.grant !== null`（batch13 legacy JSON 已含 grant）⇒ `{userId, grant: parsed.grant, storedValue: existing}`（不读侧车）。
    5. `parsed.grant === null` ⇒ **独立 try/catch** 读取侧车 `redis.get(grantKey)`：
       - 侧车读抛错 ⇒ **warn，`grant=null`，保持同一 userId**（**绝不 fresh UUID/绝不 set**）；
       - 侧车 null/非法/`userId` 不匹配 ⇒ `grant=null`（mismatch/非法可 warn；不覆盖主键）；
       - 合法匹配 ⇒ `grant=snapshot.grant`；
       - 返回 `{userId, grant, storedValue: existing}`（storedValue=主键原值，clear 期望值）。
    - 主键缺失竞败再 GET 时同样走 3–5 解析（含侧车）。
    - 主键非法覆盖自愈时旧侧车因 userId 不匹配被忽略（新 freeze 会覆盖侧车）；不额外 `del` 侧车（减少失败面；登记）。
    - 值形态：新写入主键纯 UUID（`{userId}`），不再写 JSON 主键；legacy JSON 主键只读兼容（`storedValue` 为原 JSON；freeze/clear 用原值作 expected 比较）。
  - `auth.service.ts`：接入基本不变——`pending.storedValue` 是主键期望值（UUID 或 legacy JSON）；`const grant = pending.grant ?? this.configCache.signupGrant();`；`grant>0 && pending.grant===null` 时调 `freezePendingGrant(...)`，`expectedPendingValue = frozen.storedValue`（主键值不变）；`clearPendingUserId(redis, dto.phone, expectedPendingValue, logger)` 2-key 清理；错误/顺序/指标/指纹不变。头注/注释同步（主键纯 UUID + 侧车、旧 pod 兼容、旧 pod 不读侧车 grant 变化窗口/旧 pod 清主键残留侧车 TTL 兜底/userId mismatch 忽略/legacy JSON/冻结失败/孤儿等残余）。
  - 测试迁移/新增（审查 #12/#20）：
    - `auth.service.test.ts` 新 `pendingOf(phone)`：主键 `peek(mainKey)?.value` **必须匹配 UUID_RE**（除 legacy 用例），侧车 `peek(grantKey)?.value` 解析 `{userId,grant}` 并校验 `userId===主键值`；**禁止宽泛 `toContain` 替代**；`pendingCalls` 按 `key === registerPendingKey(phone)` / `key === registerPendingGrantKey(phone)` 精确区分（不再用 `startsWith('register:pending:')` 混合两者）；`releaseCalls('register:pending:')` 仅计数主键 clear/侧车由 clear 2-key 脚本一并删（按脚本+keys 断言）。
    - 既有用例迁移保判别力：bind 响应丢失/ bind+grant 失败 / create 失败 / 带码失败→无码 / 无码重试 / 预置 legacy / 键形状 TTL / TTL 过期 / 脏值自愈 / Redis fail-open / 空码先于 pending / 手机锁 / ignored / already_bound / 不同手机号 / clear 失败 / 手机号锁命中；新增：主键 SET 值为纯 UUID；侧车冻结保留剩余 TTL（expiresAt 不变）；**main UUID 成功 + sidecar GET 抛错 ⇒ 返回同 userId/grant null/不 set**；legacy JSON 兼容（含 grant 直接复用、grant null 冻结写侧车）；侧车 userId mismatch/非法忽略；旧 pod 只删主键后残留侧车被忽略；replay 同 actionId/delta。
    - `registration-pending.test.ts` 重写/扩展（常量/键哈希/侧车解析矩阵/acquire 全分支/freeze 2-key/clear 2-key/`parsePendingValue` legacy）。
    - `registration-pending.redis-contract.test.ts`（opt-in）：真实 Redis 验证新 FREEZE（2 keys、PTTL 保留、不匹配/无 TTL 0、主键不变、侧车写入）与新 CLEAR（主键==expected 时删主键+侧车；不匹配 0 不删）；无 Redis skip。
  - 若用户选 D6=B（保持 JSON + 部署文档）：不改代码；在 design.md/first-deploy/ledger 写清滚动升级建议（发布避开 pending 窗口/排空/接受残余）并登记。若 D6=C 需说明为何不采用（无优势）。

---

## 4. 测试判据

### 4.1 S1（payment-service + protocol + admin 静态/探针）

- `packages/payment-service/test/admin-pay.test.ts`：
  - pinned SQL 更新：`ADMIN_REFUNDS_SELECT_BASE` 新全文（追加 `last_error`,`channel_refund_no`）；`ADMIN_REFUNDS_CSV_HEADER` 12 列逐字；行投影恰 12 键（增 `lastError`、`channelRefundNo`）；详情同形；CSV 表头/行首行逐字含 `last_error,channel_refund_no`（null ⇒ 空、公式注入经 `csvCell` 消毒、BOM/CRLF）；fake Db `refundRow` 增 `last_error`/`channel_refund_no` 字段默认 null 并返回；列表/详情/CSV 用例断言字段值（含 cas_miss/unknown 文本与 null 空值两态）。
  - 若 D1=B：扩展 FakeAdminDb 实现 `reconcile` 三条件 + status + userId 过滤（不能只断言 SQL 文本）；`reconcile` 白名单/非法值 400/三种条件参数/组合/CSV 同/未知键 400。
- `packages/payment-service/test/refund-state.test.ts`：
  - Fake DB：`REFUND_REJECT_CLAIM_SQL` 按新 SQL 实现 cas_miss 守卫（`last_error.toLowerCase().startsWith('cas_miss:')` 或与 SQL 同向 ⇒ 0 行）；`SELECT_REFUND_STATUS_SQL` 返回 `last_error`；新增可注入 hook（如 `beforeRejectClaim?: (row) => void`）模拟「预读后、claim 前并发写入 marker」；`transaction` 如在 D2 备选事务方案才需回滚模拟（推荐方案不需要）。
  - pinned SQL 更新：`REFUND_REJECT_CLAIM_SQL` 新全文（含 `NOT LIKE 'cas_miss:%'`）；`SELECT_REFUND_STATUS_SQL` 新全文（`status`,`last_error`）；其余 SQL 全文断言不变；helper `isRefundCasMissMarker` 大小写不敏感断言。
  - 新/迁移用例：
    - `approved + cas_miss` 驳回 ⇒ 15009 专门文案（含 `cas_miss`/`人工对账`/禁止驳回）、行仍 approved、`active_slot` 不变、last_error 不变、`applyRollback` 零调用、`rejected` 计数不增；`pending + cas_miss` 同；`refund` 不存在/他态/正常 pending/approved 无标记驳回行为不变（15009 泛化文案/成功 rejected）；
    - 预读 null → claim 前并发写入 marker（hook）⇒ claim SQL 0 行、15009 专门文案、行保持 approved、last_error 保留、零 rb、`rejected` 计数不增、无 rejecting；
    - 预读失败（`SELECT_REFUND_TARGET_SQL` 持续抛）⇒ **未 claim**（查询序列中无 `REFUND_REJECT_CLAIM_SQL`）、行保持原态（approved/pending）、`active_slot` 不变、零 rb/零 apply、原错上抛、无 `cas_miss:` 标记写入、`rollbackRecovery()` 0；`SELECT_REFUND_TARGET_SQL` 返回空（行存在但并发消失）⇒ 15009（`stateConflict` 查询）；
    - 既有 cas_miss 守卫测试迁移（原先期望 rejecting 的改为 15009 留 approved；plainRow 正常 rb 失败/成功路径保留）；CAS 失手重复写不覆盖 cas_miss（`REFUND_ROLLBACK_LAST_ERROR_SQL` 守卫行为）、M3 等保持；日志无敏感（无 password/token/secret/手机号）。
    - 若 D2 选旧行为：保留 claim 后守卫 + 预读硬化（读失败不 claim），但 `approved+cas_miss` 驳回仍返回 rejecting（claim 成功、跳过 rb），测试按旧语义并补预读失败不 claim。
  - 既有 `admin-pay.test.ts`/refund-state 全部迁移后绿；`npm -C packages/payment-service test` / `run lint`。
- protocol：`packages/protocol/src/payment.test.ts`（编译期/null 值字面量）；`npm -C packages/protocol run build` + test/lint；`AdminPayRefundRow` 新字段类型验证（admin-pay.test 行投影键集）。
- admin 静态闸/探针（审查 #17）：`scripts/verify-admin-static.mjs` 用**精确平衡块**断言（不是只针脚函数名）：`index.html` 的 `pay-refunds-view` 区块/表头含「错误摘要」「渠道退款单号」；`buildPayRefundRow` 平衡块含 `textCell(row.lastError` 与 `textCell(row.channelRefundNo` 及 `?? '—'`；导出仍走 `/api/admin/pay/refunds.csv`；`admin-players-probe.mjs`/`admin-config-tabs-probe.mjs` 保持通过（若新增轻量退款视图 DOM 探针须运行并报告；不强制新脚本，但静态块断言须具判别力）。
- 监控：`node scripts/verify-monitoring.mjs` 通过并记录 checks（基线 345，实测为准；新增 js-yaml 解析断言计入）；若 D3 新增告警全量同步切片/看板计数并单测/grep 自证；本地另跑 `node -e` js-yaml 校验 `ftl-alerts.yml` 语法（与 verify-monitoring 同结果）。
- 真 promtool/真栈未跑登记。

### 4.2 S2（user-service + api-gateway + admin 静态/探针 + slice-20）

- `packages/user-service/test/device-bindings.service.test.ts`：
  - fakeRedis 增 `pttl`（默认按 key 返回或 `-2`；可注入抛错）；`getUnbindMarker`：key 无 ⇒ null；key 有 + pttl>0 ⇒ `{deviceId, remainingTtlMs}`；pttl `-1/0` ⇒ `{deviceId, remainingTtlMs:null}`；pttl `-2` ⇒ null；Redis `get` 抛错 ⇒ warn + null；pttl 抛错 ⇒ `{deviceId, remainingTtlMs:null}`；
  - `clearUnbindMarkerByAdmin`（私有名改 `clearUnbindMarkerAfterRebind`，`checkOrBind` 首绑清标记仍走私有且不写审计）：有标记 ⇒ 先审计 SQL 参数 `(userId, actor, detail JSON {previousDeviceId, readFailed:false})` 再 DEL `risk:unbind:{userId}`，不删绑定行/不调 DEL `risk:binding`/不 publish/不 set；无标记（读成功 null）⇒ 幂等 no-op 零 DEL/零审计；`get` 抛错（readFailed）⇒ 审计 `{previousDeviceId:null, readFailed:true}` + 仍尝试 DEL（失败 warn 不抛）；DEL 抛错 ⇒ warn 不抛、仍已写审计；审计 DB 失败 ⇒ 抛错且 **零 DEL**（顺序断言：审计在 DEL 前）；重复清除幂等；actor 由 HTTP 面 guard 校验。
  - 既有 checkOrBind/unbind 测试保持（私有方法更名后测试无影响）；新增 marker 读取不影响热路径等。
- `packages/user-service/test/risk-admin.test.ts`（真 Nest HTTP 面）：
  - GET `/api/admin/risk/users/u-A` 返回 `unbindMarker`（有 pttl>0 / 无 / pttl null / Redis get 故障 ⇒ null）与 binding 并存；`RiskProbeModule` FakeRedis 需支持 pttl 与 failGet；
  - DELETE `.../device-unbind-marker`：有标记 ⇒ 200 `{code:0,data:{ok:true}}`、审计行 `action='unbind_clear'`（actor/detail `{previousDeviceId:'dev-bound-0001', readFailed:false}`）、Redis DEL 参数、不删绑定行/不动 `risk:binding`/不 publish/不 set；无标记 ⇒ 200 幂等（零 DEL 零审计）；DEL 失败 ⇒ 仍 200 + warn + 审计在；审计失败 ⇒ 500 且零 DEL；缺 actor ⇒ 401；userId 长度非法 ⇒ 400 零查询/零 Redis；userId 编码；读面 GET 仍按既有权限。
  - 迁移测试（`test/migration.test.ts:550-552`）动作注释含 `unbind_clear`（存量库注释不回溯登记）。
- `packages/api-gateway/test/admin-policy.test.ts`：P-r6 严格单段正则正例（super_admin/operator true；finance/viewer false）、反例（`/users/a/b/device-unbind-marker`、`/users//device-unbind-marker`、`/users/device-unbind-marker`、`/users/u/device-unbind-marker/extra`、`/users/u/device-binding/device-unbind-marker`、POST/PUT 落 P9、大小写折叠、尾斜杠归一、GET 落 P-r2 读面）；`gateway.controller.test.ts` 新路由转发/编码/无 body/身份头；route recognition 列表补路径。
- `tools/conformance/src/slices/slice-20-risk-control.ts`：`RiskUserDetail` 接口与详情键集断言九→十（含 `unbindMarker`）/文案/注释同步；本机仅 `npm -C tools/conformance test`/lint（无 Docker 真栈登记）。
- 静态闸/探针：`verify-admin-static.mjs` 精确断言（`/device-unbind-marker`、`unbind_clear` 下拉、`canPlayerWrite` 门面、两处入口、确认与「已提交清除」提示、清除函数路径）；`admin-players-probe.mjs` 更新 stub `unbindMarker`（有值/`remainingTtlMs:null`/null 三态 + `binding:null` 时仍显示标记）+ 断言显示旧设备/剩余 TTL 文案/清除按钮/点击确认取消与确认/请求路径/成功提示/重拉详情/`viewer` 或 `finance` 角色按钮不渲染（若探针角色体系支持）；`admin-config-tabs-probe.mjs` 保持通过；`npm -C packages/user-service test` / lint、`npm -C packages/api-gateway test` / lint。

### 4.3 S3（currency/user-service/ops 脚本）

- 若用户选 D5=A（管理面只读）：在 currency-service `reconcile-admin.test.ts`/新测试 + gateway controller/policy 测试覆盖只读端点（SQL 只 SELECT、15min 过滤、`owner_type='user'`、`includeFresh`/limit 校验/上限/截断标志/空结果）、admin 财务对账面板渲染/导出静态闸与探针；`tools/conformance` slice-19 路由/权限（若涉及）同步；无真 DB/真栈登记。
- 若用户选 D5=B′（shell 脚本）：`bash -n scripts/ops/orphan-reconcile.sh`；新增只读静态测试（如 `packages/currency-service/test/orphan-reconcile-script.test.ts` 读取脚本/`--print-sql` 输出，断言只读 SQL 文本含 `owner_type='user'`/15min 过滤/无 INSERT|UPDATE|DELETE|DROP|ALTER、`--include-fresh`/`--limit` 校验、docker/k8s 命令不含写；若 `tsc` 测试闸不便导入外部脚本则用子进程/纯文本断言）：不纳入 `/home/ubuntu/ftl-ops/` 自动投递（保持「恰好三个」与 slice-07.4 不变；若用户另裁纳入则同步 deploy.sh/deploy-k3s.sh/slice-07.4/first-deploy 断言）。
- 若用户选 D5=C：仅文档/台账注记（15min 时窗/在途说明/只读），无代码测试变更。
- 若 D6=A（侧车键）：
  - `registration-pending.test.ts` 迁移/扩展（见 §3.3.2 细节）：常量/键哈希/侧车解析（userId 匹配/非法 grant/非对象/坏 JSON）/acquire（纯 UUID+侧车、legacy JSON、脏值覆盖写 UUID 不覆盖为 JSON、NX 竞败再读侧车、**main UUID 成功 + sidecar GET 抛错 ⇒ 同 userId/grant null/不 set**、Redis main get 异常 fail-open `storedValue` 为 UUID）/freeze Lua 参数（2 keys，expected UUID/legacy JSON，sidecar JSON）/freeze 返回 0/抛错 warn/clear 2-key Lua 参数（expected UUID 删主键+侧车；主键不匹配 0 不删侧车）/sidecar 不匹配忽略；`COMPARE_AND_DELETE_LUA` 仍是手机锁脚本。
  - `auth.service.test.ts` 迁移/扩展（审查 #20）：fakeRedis eval 支持新 FREEZE/CLEAR 脚本（2 keys；主键保持 UUID；侧车存入 `{userId,grant}`；TTL 保留）；`pendingOf(phone)` 强制主键 raw 匹配 UUID_RE（legacy 用例除外）且侧车 JSON `{userId,grant}` 的 userId===主键值；测试 helper 按精确 `registerPendingKey`/`registerPendingGrantKey` 区分，禁止用 `startsWith('register:pending:')` 混计主键+侧车；既有注册重试/冻结/冷启 0/bind 失败/legacy/clear 失败/手机锁/脏值自愈/fail-open 用例全部迁移保判别力（禁止把「主键值=JSON」旧断言改成宽泛 `toContain`）；新增旧 pod 兼容用例（主键 UUID 合法复用不覆盖/不重置 TTL；模拟旧 pod clear 只删主键后侧车 TTL 残留并被 userId mismatch 忽略；旧 pod 不读侧车 grant 变更窗口残余登记）；clear 删除主键+侧车、PTTL 保留。
  - opt-in Redis 契约测试更新（`registration-pending.redis-contract.test.ts`）：真实 Redis 验证新 FREEZE（2 键、TTL 保留、比较失败 0、主键保持 UUID、侧车写入/值形态）与新 CLEAR（按值删主键+侧车；不匹配 0 不删）；无 Redis skip 登记。
- 文档：first-deploy（孤儿 SQL 15min 时窗/手顺、pending 滚动升级/旧 pod 兼容/残余）、design.md §7.2/§10.1（`register:pending` + 侧车键行、值形态）、ledger、旧 spec 注记。

---

## 5. 错误处理、边界与显式残余

### S1

- **读口**：`lastError`/`channelRefundNo` 为 null 时 JSON 返回 null、CSV 空单元格；`last_error` 可能含渠道错误文本/单号（管理面全角色读，已鉴权；无用户手机号/密码/密钥；公式注入走 `csvCell`）；新增 2 列后旧 CSV 消费方需按列名读取（文档写明 10→12）；列表无分页，255 字符 `lastError` 会使响应/表格变宽（UI 用 `textCell` 展示，长文本换行由现有表格样式承担；登记载荷/展示边界）；若 D1 不加筛选仍可人工看列/客户端查找。
- **守卫**：**D2 推荐方案**——预读失败 ⇒ 未 claim、行留原态、异常上抛（不产生 rejecting 无标记、不写假 `cas_miss:`、不误伤 pending、不覆盖 `unknown:`）；claim SQL 排除 `cas_miss:%` 使已带标记的 `approved/pending` 行驳回返 15009 专门文案、行保持原态（**推翻 batch13 D9 的 200 rejecting 行为，需用户 D2 拍板并同步全部旧文档/测试**）；正常 pending/approved 无标记行为不变；`stateConflict` 读 `status,last_error` 失败保持原异常语义；残余：claim 成功之后、rb 期间并发 `sendRefund` 写入 `cas_miss:` 的窗口（本地无法关闭外部渠道成功与 claim 竞态）、marker 写失败 3 次耗尽只 warn（DB 故障恢复后无标记行风险）、`unknown:` 行仍可被驳回并 inline `refund_rb`（渠道可能已退，runbook 要求核渠道；本批登记不阻断）、不自动重退/不自动回滚外部事实/不自动改终态；`unknown:` 72h/退避表/既有 cas_miss phase/计数不变。
- **告警**：若不加新告警，**`approved+cas_miss` 与无标记 `approved` 无持续自动告警**（仅写入时 `PaymentRefundCasMiss` 一次；`PaymentFundOpStalled` 只统计 holding/rejecting、`PaymentReconcileDiff` 不覆盖 approved；盲区明确登记，依赖管理页列/日志/人工 SQL/巡检）；真 promtool/真栈未跑；若加告警则 47/44 全同步后的残余（新指标多副本 gauge 用 `max()`/阈值/for）另登记。
- 文档/测试：全部旧「cas_miss 行驳回返回 rejecting/跳过 inline rb」措辞（first-deploy `:1621`、design §7.7、payment-spec §2.6、ledger、ftl-alerts runbook）按 D2 裁决改写或保留；`ftl-alerts.yml` 经 js-yaml 本地解析校验。

### S2

- **展示**：`unbindMarker` 读 Redis `get` 失败按 null + warn（不 500；可能把故障/无标记混同；UI 显示无标记）；`pttl` 失败/`-1`/`0` ⇒ `remainingTtlMs:null`（UI 文案「TTL 未知/已过期」，区别于无标记）；`get` 与 `pttl` 两跳间过期/覆盖竞态（返回 null 或短暂不一致，登记）；TTL 剩余随时间变化，管理页刷新后变；标记存在不表示绑定行不存在（新设备首绑清标记失败残留场景）；不暴露其他用户信息。
- **清除**：只 DEL `risk:unbind:{userId}`；不删绑行/不改 `risk:binding`/不动令牌/不 revokeAll/不触发踢线/不改开关；无标记（读成功 null）⇒ 幂等 no-op 200 不写审计不 DEL，**marker 不存在不 404**；有标记或读失败 ⇒ **先审计（`unbind_clear`, detail `{previousDeviceId, readFailed}`）→ 审计失败抛 500 且不 DEL → DEL（失败 warn 不翻错，响应仍 200 `{ok:true}`，UI 文案「已提交清除，请刷新核实」；审计 detail 不记录 DEL 成功与否，刷新可见标记是否仍在，重试若仍在会再写审计行——残余登记）**；无效 userId 格式 400；缺 actor/非写角色 401/403；审计动作名 `unbind_clear` ≤16；`risk_actions.action` 注释/迁移测试同步（不改表结构/无迁移）；**存量库 `SHOW CREATE TABLE` 注释不回溯到新值**（登记）；滚动升级矩阵：旧网关无新 route ⇒ 404、旧 policy 无 P-r6 ⇒ 403、旧 user-service 无新 route/无 `unbindMarker` 字段（新 admin UI 按 `undefined` 视为无标记；新网关 + 旧 user-service ⇒ 404 被 UI 归入「未绑定」类错误或显示失败；旧 admin 静态页不显示新按钮）——窗口期管理员可能看到 404/无按钮，部署完成后再操作（登记）；清除后旧设备可首绑（若绑定行存在仍 11005 新绑定；若开关关闭 REST 不调用 checkOrBind，网关仍读标记但已清 ⇒ 按开关关闭既有行为）；多副本共享 Redis；不改变其他风险动作与三值。
- **残余**：原「无清除手柄」残余关闭；提交→SET/SET 失败/DEL 失败/开关关闭不清键/滚动旧实例/过期回抢仍登记；清除动作审计与 Redis DEL 非原子（先审计后 DEL；DEL 失败审计已落但未清）登记。

### S3

- **孤儿**：只读无自动清理/无自动回滚资金；**在途 15 分钟时窗**避免把 10 分钟 pending 注册的绑定/钱包误报为孤儿（`agent_bindings.bound_at`/`currency_accounts.updated_at`；`--include-fresh` 可看全部但需人工辨别）；孤儿 wallet 过滤 `owner_type='user'`（不含 robot）；绑定行与钱包可能不一致；既有 `orphanSignupGrants` gauge 仅 `signup_grant` 流水口径，不与新 SQL/端点口径混同；管理员 handoff 仍为 unbind + rotate/补发 + 人工对账；Node 直连脚本方案否决；B′ shell 脚本依赖 `docker exec`/`kubectl` 与容器名（跨环境差异登记），未自动投递；A 方案需登记新端点权限（P8 任意已认证 vs 限制角色）/只读/大列表 limit/截断标志/`includeFresh` 白名单/CSV 注入；C 方案无新代码。
- **pending 侧车**：主键回纯 UUID 后旧 pod 读合法 UUID 复用（不再脏值覆盖/重置 TTL）；侧车 `grant` 冻结保留剩余 TTL（PTTL+SET PX，误差极小；ttl<=0 不冻结）；**主键读成功即权威，侧车读失败仅 grant=null+warn、绝不换 userId/fresh UUID**（仅主键 GET 失败 fail-open fresh UUID）；主键/侧车非原子（先主键后侧车 SET，若侧车写失败仅 warn ⇒ 用当前 grant，后续配置变更可能 14002；主键写后侧车不存在时重试取当前配置）；冻结脚本比较 expected 主键值 + pttl，失败 warn；侧车 TTL 与主键同剩余，旧 pod 只清主键会残留侧车至 TTL（userId 不匹配忽略）；旧 pod 重试不读侧车 ⇒ 滚动窗口内 grant 变更 14002 残余（部署建议避开 pending 窗口/排空/接受）；legacy JSON 主键兼容读取/冻结/清理；脏值覆盖写 UUID（非 CAS）；Redis 主键 get 异常 fail-open 返回 fresh UUID 不写；侧车键 `register:pending:grant:` 与主键前缀重叠——测试 helper/运维过滤按精确键名区分，前缀清理会同时删主键+侧车（安全）；不改变 `actionId`/TTL 600s/GET 不续期/不双发/不误释放码；TTL 外/改码异代理/孤儿/冻结失败残余沿用；真 Redis Lua 契约本机 skip/无真栈登记。
- **文档**：所有「第十三批」文本保留历史追加第十四批注记；不删旧文；规则计数若 47/44 需全仓 grep 自证（46/43 历史注记保留）。

---

## 6. 风险与验证

- 验证命令（无 pnpm/Docker/Redis 边界：用 `npm -C <pkg> test` / `npm -C <pkg> run lint`；opt-in Redis 契约 skip；不跑真栈 conformance/promtool/浏览器）：
  - 定向（实现期）：`npm -C packages/payment-service test -- test/refund-state.test.ts test/admin-pay.test.ts`、`npm -C packages/user-service test -- test/device-bindings.service.test.ts test/risk-admin.test.ts test/registration-pending.test.ts test/auth.service.test.ts`、`npm -C packages/api-gateway test -- test/admin-policy.test.ts test/gateway.controller.test.ts`、`npm -C packages/protocol test`、`npm -C tools/conformance test`、`node scripts/verify-admin-static.mjs`、`node scripts/admin-players-probe.mjs`、`node scripts/verify-monitoring.mjs`、js-yaml 解析校验。
  - 全量（收尾）：protocol、user-service、api-gateway、apps/client、config-service、shared、payment-service、room-service、robot-service、currency-service、tools/conformance、game-service、alert-relay、test-utils 的 test/lint；`node scripts/verify-admin-static.mjs`、`admin-players-probe.mjs`、`admin-config-tabs-probe.mjs`、`verify-monitoring.mjs`（记录 checks）、`verify-k8s-manifests.mjs`、`ledger-counts.mjs`。
  - 记录各包用例数/结果、lint、skip、alert-relay 既有 CRLF 环境失败是否仍在、grep 规则计数自证、工作区干净。
- 风险：SQL 常量 pinned 迁移需全面（admin/refund/status 常量多处引用/测试）；fake DB/Redis 扩展要保判别力（不能 mock 掉真实分支）；admin 静态闸/探针选择器/桩数据同步避免假绿；API 行为变化（reject cas_miss 改 15009）需同步 UI 提示/文档；`protocol` 类型改变影响 admin/tests 编译；侧车键/Lua 测试与 opt-in 契约一致；`ftl-alerts.yml` 长 plain scalar 必须本地 js-yaml 校验；slice-20 详情键集必须同步；用户决策若选备选（筛选/新告警/管理面孤儿/不改读口）需按对应段落扩展任务与文档同步，不得遗漏规则计数/切片/看板/部署投递不变量。
- 提交纪律：每任务先红测 → 跑红 → 最小实现 → 跑绿 → 单独 commit，commit 信息尾行 `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`；不推送/不部署/不打 tag/不合并 master。

---

## 7. 涉及文件（按推荐方案；备选方案按决策追加）

- **S1**：`packages/protocol/src/payment.ts`（+ `payment.test.ts` 如需）、`packages/payment-service/src/admin/admin-pay.controller.ts`、`packages/payment-service/src/refund/refund.service.ts`、`packages/payment-service/src/metrics/payment.metrics.ts`（注释/help）、`packages/payment-service/test/admin-pay.test.ts`、`test/refund-state.test.ts`、`admin/index.html`、`admin/app.js`、`scripts/verify-admin-static.mjs`、`deploy/monitoring/prometheus/rules/ftl-alerts.yml`、`scripts/verify-monitoring.mjs`、`docs/superpowers/specs/2026-10-05-payment-spec.md`、`2026-10-05-payment-design.md`、`docs/design.md` §7.7、`docs/ops/first-deploy.md`、`docs/superpowers/plans/2026-10-05-post-payment-handoff.md`、`deviation-ledger.md`；若 D3=B 追加 `metrics`/slice-16/18/24/`07-payment.json`/conformance。
- **S2**：`packages/user-service/src/risk/device-bindings.service.ts`、`admin-risk.controller.ts`、`admin-risk.service.ts`、`migrations/1790000000000-RiskControl.ts`（注释）、`packages/api-gateway/src/gateway/gateway.controller.ts`、`packages/api-gateway/src/auth/admin-policy.ts`、`tools/conformance/src/slices/slice-20-risk-control.ts`、`packages/user-service/test/device-bindings.service.test.ts`、`risk-admin.test.ts`、`migration.test.ts`、`packages/api-gateway/test/admin-policy.test.ts`、`gateway.controller.test.ts`、`admin/index.html`、`admin/app.js`、`scripts/verify-admin-static.mjs`、`scripts/admin-players-probe.mjs`、`docs/design.md` §5.1/§7.1/§7.2/§10.1、`docs/ops/emergency-playbook.md`、`docs/ops/first-deploy.md`、旧 spec 注记、`deviation-ledger.md`。
- **S3**：`packages/user-service/src/auth/registration-pending.ts`（若 D6=A）、`auth.service.ts`（注释/接入微调）、`test/registration-pending.test.ts`、`test/auth.service.test.ts`、`test/registration-pending.redis-contract.test.ts`、`docs/design.md` §7.2/§10.1、`docs/ops/first-deploy.md`、`docs/superpowers/specs/2026-11-03-agent-invite-required-single-use-design.md`、`2027-01-01-batch12-...-design.md`/plan、`2027-01-02-batch13-...-design.md`/plan、`deviation-ledger.md`；D5=A 追加 currency `admin-finance.controller.ts`/`reconcile-admin.test.ts`、gateway route/controller test/policy（若限制）、admin 财务对账 UI/静态闸/探针、conformance slice-19；D5=B′ 追加 `scripts/ops/orphan-reconcile.sh` 及测试/文档；D5=C 仅文档/台账。

---

## 8. 审查记录

### 设计对抗审查（2027-01-02，独立 reviewer，审查对象 3ae4ffc）

结论：**阻断 5 / 高 7（B/H 计 5 阻断 + 6 高 + 1 高? 见下表逐项）/ 中 9 / 低 4**。全部发现已吸收修订：

| # | 级别 | 片 | 发现 | 处置 |
|---|---|---|---|---|
| 1 | 阻断 | S2 | `RiskUserDetail` 增字段打红 conformance slice-20（`slice-20-risk-control.ts:959-964` 九键精确断言，`:653` 本地接口） | 列入 D4 同步面：接口/键集九→十（`unbindMarker`）/文案/注释，§3.2.1/§4.2/§7 |
| 2 | 阻断 | S2 | 既有 private `clearUnbindMarker` 与新增管理清除方法重名 | 私有名改 `clearUnbindMarkerAfterRebind`（`checkOrBind` 不写审计）；管理方法定名 `clearUnbindMarkerByAdmin` |
| 3 | 阻断 | S2 | `buildRiskBindingCard` 在 `binding===null` 早退，解绑后最常见「无绑定行+有标记」不渲染 | 标记卡/清除按钮移到早退之前或独立卡，`binding=null+marker` 探针用例；两处入口（风控详情卡+玩家详情） |
| 4 | 阻断 | S3 | Node mysql2 脚本生产不可执行（MySQL 端口不发布、宿主无 node/仓库、依赖 checkout、与「恰好三个」ops 投递不变量冲突） | 否决原 Node B；D5 改推荐 C 或 A；B′ 改只读 shell 走 `docker exec`/`kubectl exec`（不自动投递保持「恰好三个」，如纳入另改 deploy/slice-07.4） |
| 5 | 阻断 | S3 | 侧车读失败若走整体 catch 会改 fresh UUID 重开幂等缺口 | 定稿：主键读成功即权威；侧车独立 try/catch 失败/非法/mismatch ⇒ grant=null+warn，绝不换 userId/不 set；仅主键 GET 失败才 fail-open fresh UUID；补专测；§5 |
| 6 | 高 | S1 | guard 读失败写 `cas_miss:` fail-safe 对 pending 必然假阳性永久卡行、覆盖 unknown、retry 窗口 loop⑦ 抢先 | 否决 fail-safe 方案；改为**预读目标**（读失败未 claim、行留原态、异常上抛）+ claim SQL 原子守卫；D2/§3.1.2/§4.1/§5 |
| 7 | 高 | S1 | `approved+unknown:` 仍可驳回 inline rb（可能双付）；守卫只挡 cas_miss | §5 显式登记该残余（runbook 已有驳回前核渠道要求；不阻断避免堵死核后合法驳回），不在本片加阻断 |
| 8 | 高 | S1 | D3 不新增告警不满足持续可发现性（PaymentRefundCasMiss 边沿；FundOpStalled/ReconcileDiff 不覆盖 approved） | §2.2/§2.1/§3.1.3/§5 明示盲区；D3 作为用户裁决点给出 A/B/C 取舍 |
| 9 | 高 | S1 | `approved+cas_miss` 驳回 200 rejecting→409/15009 是推翻 batch13 D9，多文档/测试旧行为 | D2 列为用户独立裁决点；列出全部同步点；备选保留旧行为（预读硬化+claim 后守卫不改 200） |
| 10 | 高 | S2 | P-r6 用 `isPayActionPath` 会放行多段 userId | 改严格单段正则 `^/api/admin/risk/users/[^/]+/device-unbind-marker$`（P14 先例）；正反例含多段/空段/多余段/大小写/尾斜杠/GET |
| 11 | 高 | S2 | 清除审计/DEL 顺序、无标记语义、DEL 失败返回体未定稿 | §3.2.1 定稿状态表：无标记 no-op 200 不审计不 DEL；有标记/读失败先审计（失败 500 不 DEL）→ DEL（失败 warn 仍 200；UI 文案「已提交清除，请刷新核实」）；§5 残余 |
| 12 | 高 | S3 | 侧车键前缀 `register:pending:grant:` 与主键前缀重叠，测试/运维前缀过滤混计 | 保留任务指定键名；明确测试 helper/运维过滤按精确键名区分（清理前缀同时删两者安全）；§3.3.2/§4.3 |
| 13 | 中 | S2 | UI 角色门面未定 | 新「清除解绑标记」按钮统一 `canPlayerWrite()` 门面（super_admin\|operator）；不改既有解绑按钮行为；探针/静态闸同步 |
| 14 | 中 | S2 | `getUnbindMarker` pttl 失败/-1 与读失败语义含混 | 定稿：get 成功即返回 deviceId；pttl 失败/-1/0 ⇒ remainingTtlMs:null；pttl -2/ get 失败 ⇒ null；UI「TTL 未知/已过期」；§5 登记读失败显示无标记 |
| 15 | 中 | S2 | 滚动升级只登记旧网关，未登记新网关+旧 user-service/旧 admin | §5 补滚动矩阵（旧网关 404/旧 policy 403/旧 user-service 404 或字段缺失/旧静态页无按钮） |
| 16 | 中 | S3 | 孤儿 SQL 无时间窗会把 10min pending 在途注册误报为孤儿 | §3.3.1 SQL 加 15min 时窗（`bound_at`/`updated_at`）+ 年龄输出 + `--include-fresh`；first-deploy 注记差异；§5 |
| 17 | 中 | S1 | 管理退款 UI 改动缺 DOM 判据，字符串针脚可能假绿 | §4.1 明确 `verify-admin-static` 精确平衡块断言表头两列与 `buildPayRefundRow` 两处 `textCell`；可选新增探针须运行报告 |
| 18 | 中 | S1 | `ftl-alerts.yml` 长 runbook 无本地 YAML 语法闸 | §3.1.3/§4.1/§6：`verify-monitoring.mjs` 增加 js-yaml 解析校验（并本地 node 校验） |
| 19 | 中 | S1 | D1=B 筛选假库不实现 WHERE 易假绿 | §4.1 明确若选 B 先扩展 FakeAdminDb 实现三条件+status+userId 过滤组合用例；默认推荐不加筛选 |
| 20 | 中 | S3 | pending 测试迁移面大，helper 可能弱化为主键 JSON | §4.3 明确 `pendingOf` 主键必须 UUID_RE + 侧车校验 userId 匹配；精确键名过滤；禁止宽泛 `toContain`；逐类保留断言 |
| 21 | 中 | S3 | D5=A 仅一句 outline 不可执行 | §3.3.1 补 A 方案端点/响应/limit/15min/includeFresh/策略/UI/闸/切片 outline；用户选 A 后计划前再定稿 |
| 22 | 中 | S1 | 交叉引用 §3.2.4 不存在；07-payment 非计数固化点；`startsWith` 与 SQL 大小写不敏感不一致 | 已改 §3.1.3；§0 更正 07-payment 仅面板/gauge 同步；新增 `isRefundCasMissMarker` 小写化判定并与 SQL 同口径 |
| 23 | 低 | S2 | 迁移注释只影响新库；detail 键名与 device_unbind 不一致 | §3.2.1/§5 登记存量库注释不回溯；detail 统一 `{previousDeviceId, readFailed}` |
| 24 | 低 | S2 | get+pttl 两跳竞态/pttl 失败与 -1 合并 | §5 登记两跳竞态；pttl 失败/-1 用 null 并 UI 区分；不做单段 Lua（最小改动） |
| 25 | 低 | S1 | 退款列表无分页，255 字符 lastError 使响应/表格变宽 | §5 登记载荷/展示边界；沿用 textCell 折行，不新增样式 |

**用户裁决点**（`AskUserQuestion`）：D1（读口 A/B/C/D）、D7（筛选，随 D1）、D2（含 approved+cas_miss 驳回行为 15009 vs 200 rejecting；unknown 残余告知）、D3（不新增告警 vs 新增 gauge+告警 47/44 vs 仅 gauge）、D4（展示/清除/审计动作拆项）、D5（A/C/B′ 取向；明确否决原 Node 脚本）、D6（侧车键 vs 保持 JSON）。

### 代码审查记录（待实现后填写）

（待 Task 11 独立 reviewer `BASE..HEAD` 审查后填写。）

## 执行状态

（待 plan 落盘后维护。）
