# 第十五批（非增长）：退款 unknown 双付残余与人工对账闭环 / 设备解绑标记读取与清除审计收尾 / 孤儿只读对账权限与 pending 侧车滚动守卫设计（2027-01-03）

> 批次：第十五批（非增长），三片独立收口：
> S1 退款 `unknown:` 驳回双付残余 + gauge 刷新容错 + 人工对账结果处置（payment-service + protocol/admin/监控/文档）；
> S2 设备解绑标记原子读取 + 清除审计结果闭环（user-service + admin/docs）；
> S3 孤儿只读对账权限/口径收尾 + pending 侧车滚动守卫（currency-service/user-service + admin/docs）。
> 基线 `dev` = `4117748`（第十四批已完成并提交；工作区干净；领先 `origin/dev`，未推送/未部署/未打 tag/未合并 master）。
> 流程：`docs/dev-process.md`（需求 → spec → 独立设计对抗审查 → 修订 → **用户决策点裁决** → plan → 独立计划对抗审查 → 修订 → TDD → 独立代码审查 → 全量验证 → 交付报告）。
>
> **决策点**：本批涉及 `unknown:` 驳回策略（可能新增协议字段/UI/审计痕迹）、是否新增人工终态处置手柄、是否新增/扩展 gauge 与告警规则计数（47 条 = 44 类 → 48 条 = 45 类 若新增规则）、设备清除审计 detail 增字段、孤儿端点权限收窄（可能新增 policy 条目/管理 UI 门面）、pending 侧车治理范围（重试/滚动文档/legacy 归一化）——**均列入 §2.2 决策表（D1–D10），必须经 `AskUserQuestion` 由用户拍板后才落定实现**；未获拍板的默认方向见「推荐」列，不得擅自加码。

## 0. 背景与现状核对（以仓库实际代码为准）

### S1 退款 `unknown:` 驳回双付残余 + gauge 刷新容错 + 人工对账闭环

1. **`review('reject')` 现状**（`packages/payment-service/src/refund/refund.service.ts:636-669`）：
   - ① 预读 `SELECT_REFUND_TARGET_SQL`（`:898-899`，投影含 `last_error`；读失败未 claim、行保持原态、异常上抛）→ ② `REFUND_REJECT_CLAIM_SQL`（`:862-863`）`UPDATE ... SET status='rejecting' ... WHERE refund_no=? AND status IN ('pending','approved') AND (last_error IS NULL OR last_error NOT LIKE 'cas_miss:%')` → ③ 按预读 `last_error` 命中 `cas_miss:`（`isRefundCasMissMarker` `:953-955`，大小写不敏感）跳过 inline `applyRollback`（防御性保留），否则 `applyRollback(target,{countRetry:false})` → 读实际态 + 刷 gauge。
   - `stateConflict`（`:803-831`）：reject 且 current ∈ `pending|approved` 且 cas_miss 标记 ⇒ 409/`15009` 专门文案；其余沿用泛化文案。
   - **残余（batch12/13/14 登记）**：`approved + unknown:` 行仍可被管理员驳回并 inline `refund_rb`——`unknown:` 表示传输级失败、**渠道可能已退款**（`REFUND_UNKNOWN_MARKER='unknown:'` `:944`；`SELECT_APPROVED_UNKNOWN_SQL` `:894-895` 72h 内每扫描周期重放 1 发，`replayUnknown` `:415-470`）；渠道若已退 + 本地驳回回滚 = 双付。batch14 仅守卫 `cas_miss:%`，runbook 要求「驳回前先核支付宝商户后台」，无服务端阻断/显式确认。
   - 既有测试：`packages/payment-service/test/refund-state.test.ts:1597` 附近有 `[null, 'unknown: 旧摘要']` 守卫行为用例（需按新策略迁移保判别力）；`refund-state.test.ts:1590-1670` 附近 pinned SQL/15009 用例。
2. **`refreshRefundGauges` 现状**（`refund.service.ts:758-789`）：
   - 读 `REFUND_FUNDOP_STATS_SQL`（`:929-930`）与 `REFUND_UNRECONCILED_STATS_SQL`（`:925-926`；恰 1 行、安全整数、非负、`paymentRefundUnreconciled{state}` 两系列每次 set 含 0）。
   - 调用点：`apply` `:163`（锁事务已提交后）、`review approve` `:632`、`review reject` `:667`、扫描循环 `resolveHolding` `:345`、`rollbackRecovery` `:373`、`replayUnknown` `:469`（`scan.service.ts:420-441` `runOnce` 顺序 ①–⑧，任一步抛错整轮 fail-fast）。
   - **残余**：`apply`/`review` 已提交状态后统计读失败 ⇒ 抛 500（已提交结果不受影响，但管理员看到失败并可能重试）；扫描循环轮末统计读失败会中断本轮余下循环（如 ⑥ gauge 失败阻断 ⑦⑧）。gauge 口径/严格读（恰 1 行/非负/安全整数）不可放宽。
3. **持续可发现性现状**（`payment.metrics.ts:186-197`；`ftl-alerts.yml`；`verify-monitoring.mjs`；slice-16/18/24；`07-payment.json`）：
   - `payment_refund_unreconciled{state}` 仅有 `approved_cas_miss`、`approved_no_marker` 两态；`PaymentRefundUnreconciled`（critical，`for: 10m`，全局无 `game_type`）`max(payment_refund_unreconciled{state=~"approved_cas_miss|approved_no_marker"}) > 0`。
   - 告警规则现行 **47 条 = 44 类**（头注 `ftl-alerts.yml`、`verify-monitoring.mjs:91-137,201-290`、slice-16 `:93-126,722-787`、slice-18 `:25,1634-1637`、slice-24 `:26,691,728-731`、`07-payment.json` 7 面板、payment spec/design、`docs/design.md` §7.7、first-deploy、handoff、ledger 全部同口径）。
   - 既有盲区：`rejected + cas_miss:` 行（渠道已成功但本地收口失手时本地行已被并发处置为 `rejected`，随后写 `cas_miss:` 摘要——**可能已双付**）不在任何 gauge/告警；`rejecting + 无 cas_miss 标记` 由既有 `PaymentFundOpStalled`（`payment_fundop_oldest_age_seconds{op="refund_rb"}` > 3600s，warning）覆盖；`unknown:` 行由 `PaymentRefundCasMiss` 边沿告警不覆盖（runbook/管理页 `reconcile=unknown` 可见）。
4. **管理面现状**（batch14 D1/D7）：`GET admin/pay/refunds[.csv]` 已暴露 `lastError`/`channelRefundNo` 与 `reconcile=cas_miss|unknown|stalled_approved`；`admin/app.js:8698-8740` `reviewPayRefund(refundNo, action)` 通用 `modalPrompt`（驳回确认只写「驳回将回滚冻结」，不区分 `unknown:`）；`AdminPayReviewRequest`（`packages/protocol/src/payment.ts:293-298`）仅 `{action, note?}`；网关 `adminPayRefundReview`（`gateway.controller.ts:1515-1530`）body **逐字透传**（校验单一真源在 payment-service）。管理页已有 `canPayWrite()` 门面与 `payActionBtn` 在途禁用。
5. **固化边界**：不自动重退/不自动回滚渠道事实/不自动改本地终态；不改 `unknown:` 72h、退避表 `[1s,5s,30s,2m,10m]`、既有 `cas_miss` 计数/phase 语义、`SELECT_REJECTING_SQL`/`SELECT_APPROVED_UNKNOWN_SQL`/`REFUND_ROLLBACK_LAST_ERROR_SQL` 既有语义；不改正常 `pending/approved`（无标记）驳回语义；不新增配置键/DB 迁移/新 Redis 键；真 promtool/真栈本机不可跑需登记。

### S2 设备解绑标记读取与清除审计结果闭环

1. **读取现状**（`packages/user-service/src/risk/device-bindings.service.ts:192-227`）：
   - `getUnbindMarker(userId)` 经私有 `readUnbindMarker`：`redis.get(risk:unbind:{userId})` → `redis.pttl(同键)` **两跳**；`get` 抛错/非字符串 ⇒ `readFailed=true, existing=null`（`getUnbindMarker` 返回 null + warn）；`get` 为 null ⇒ null；`pttl` 抛错 ⇒ warn + `remainingTtlMs:null`（仍返回 deviceId，`readFailed=false`）；`pttl === -2` ⇒ null；`pttl > 0` ⇒ 值；`pttl <= 0`（-1/0）⇒ `remainingTtlMs:null`。
   - **残余（batch14 §5 登记）**：`get` 与 `pttl` 两跳之间键过期/被覆盖（解绑重写/首绑清除）⇒ 返回 null 或短暂不一致（deviceId 与 TTL 来自不同时刻）；展示/清除读语义不变（无标记/读失败/fail-open 展示）。
2. **清除与审计现状**（`device-bindings.service.ts:229-248`；`admin-risk.controller.ts:359-370`；`DEVICE_UNBIND_MARKER_CLEAR_AUDIT_INSERT_SQL` `:48-49`）：
   - 无标记（读成功且空）⇒ 幂等 no-op（不审计不 DEL，200 `{code:0,data:{ok:true}}`，缺标记不 404）；有标记/`readFailed` ⇒ 先 `INSERT risk_actions(user_id, action='unbind_clear', actor, review_id=NULL, detail)`，detail=`{previousDeviceId, readFailed}`（审计失败抛 500 不 DEL）→ `redis.del(risk:unbind:{userId})`（失败只 warn 不翻错，仍 200）→ 不删绑定行/不动 `risk:binding`/不动令牌/不 revokeAll/不 publish/不 set。
   - **残余**：DEL 失败时审计 detail 不记 DEL 成功与否（审计行只证明「尝试过清除」；`previousDeviceId/readFailed` 不含 outcome），管理员刷新详情可看标记是否仍在，重试若仍在会再写审计行；审计与 DEL 非原子。
   - 管理面响应固定 200 `{ok:true}`；审计动作 `unbind_clear` 12 字符 ≤ varchar(16)；`risk_actions.action` 为 `varchar(16)`（迁移 `1790000000000-RiskControl.ts` 注释/`test/migration.test.ts` 钉原文）；审计视图 `risk_actions` detail 由 `admin-risk.service.ts:297-306` `toActionItem` 原样透传（`admin/app.js` 以 `textContent` 渲染）。
3. **测试/闸面**：`device-bindings.service.test.ts:360-535`（fakeRedis 无 `eval`，有 `get/pttl` 注入分支）；`risk-admin.test.ts:606-700`（`FakeRedis` 有 `pttl`/`failPttl`/`failGet`/`failDel`，无 `eval`）、`:2168-2310`（详情/清除 HTTP 面）；`scripts/admin-players-probe.mjs`（stub `unbindMarker`/DELETE `/device-unbind-marker`、清除交互断言）；`scripts/verify-admin-static.mjs:2302-2303`（`unbind_clear` 下拉/标签）；`tools/conformance/src/slices/slice-20-risk-control.ts` 详情十键。
4. **边界**：不改 ban/unban/logout/改密踢线语义与 `system.error.reason` 三值；不改 `throttle/unthrottle/dismiss`；旧设备无 `deviceId` fail-open；不删绑行/不动 `risk:binding`/不动令牌/不 revokeAll；不新增协议/端点/审计动作/管理字段除非用户拍板；不新增 Redis 键/DB 迁移/配置键。

### S3 孤儿只读对账权限/口径收尾 + pending 侧车滚动守卫

1. **孤儿只读对账现状**（`packages/currency-service/src/reconcile/orphan-reconcile.sql.ts`；`reconcile/reconcile.service.ts:466-532`；`admin/admin-finance.controller.ts:74-107,160-179,415,560-597`；gateway `gateway.controller.ts:879-899,1975`）：
   - `GET /api/admin/wallet/reconcile/orphans[.csv]`：同库只读 `LEFT JOIN users`；其中钱包条件 `owner_type='user'` 排除 robot；默认 15 分钟在途时窗（`bound_at`/`updated_at` 为新鲜度代理；`includeFresh=true` 去时窗）；`limit` 1..200 缺省 50（`ORPHANS_MAX_LIMIT=200` 独立于翻页 `MAX_PAGE_LIMIT=100`）；COUNT + list、`truncated = total > items.length`；严格读时间/计数（读不出 500 不伪造 0）；CSV 合并两表 `kind,owner_id,agent_id,balance,bound_at,updated_at,age_seconds`，BOM/CRLF/公式消毒/文件名 `orphan-reconcile-<ts>.csv`；**只读、无写语句、不自动清理/不改钱包/不自动回滚资金**。
   - **权限**：网关 policy 无专门条目 ⇒ `GET` 落 **P8 任意已认证角色**（`admin-policy.ts:286-287`；viewer 也可读 `ownerId`/余额）；同面既有 `GET /api/admin/wallet/reconcile`（对账状态）也为 P8；管理后台 `finance` 视图 `VIEWS.finance.roles = ['super_admin','finance','operator','viewer']`（`admin/app.js:3858-3866`），孤儿面板（`admin/index.html:463-476`、`admin/app.js:8316-8390,10794-10796`）所有能进财务视图的角色可见。
   - **面板/导出现状**：`loadFinOrphans()` 在 `loadFinance`（`admin/app.js:7913`）与按钮/导出触发（`:10794-10797`）调用；`orphansQuery()` 固定 `limit=50&includeFresh=...`；无自动刷新；`resetFinance()` 清空 `rec-orphans-*`；`loadFinOrphans` 容忍 `{}`/缺字段/旧服务；无只读审计；管理财务→对账面板已有 `#rec-orphans-fresh`/`#rec-orphans-btn`/`#rec-orphans-export-btn`/`#rec-orphans-counts`/`#rec-orphans-box`。
   - **测试/闸**：`currency-service/test/orphan-reconcile-admin.test.ts`（SQL pinned/真 Nest JSON+CSV/参数校验/无写入）、`api-gateway/test/gateway.controller.test.ts`/`admin-policy.test.ts`、`scripts/verify-admin-static.mjs:2305-2345`、`tools/conformance/src/slices/slice-19-admin-rbac-audit.ts:1596-1597`。
2. **pending 侧车滚动治理现状**（`packages/user-service/src/auth/registration-pending.ts`；`auth.service.ts:186-258`）：
   - 主键 `register:pending:{sha256(phone.trim())}` 新写入纯 UUID（`encodePendingUserId`）；侧车 `register:pending:grant:{sha256(phone.trim())}` 存 JSON `{userId, grant}`（`parsePendingGrantSnapshot` 校验 userId 匹配/合法 UUID/grant 0..1_000_000 安全整数）；TTL 600s 自首次写入，GET 复用不续期；`FREEZE_PENDING_GRANT_LUA`（`:47-48`）2-key 比较主键当前值 + PTTL `SET KEYS[2] ARGV[2] PX ttl`（主键值不变）；`CLEAR_PENDING_REGISTRATION_LUA`（`:51-52`）2-key 主键==expected 删除主键+侧车。
   - `freezePendingGrant`（`:239-266`）：单次 `eval`；返回 1 冻结；0 warn skipped（值变/无 TTL）；异常 warn failed 并返回 `{frozen:false, storedValue: expectedValue}`——**无重试**；失败只 warn 不阻断注册（后续用当前 grant，配置变更可能 14002）。
   - `acquirePendingRegistration`（`:170-233`）：主键读成功即权威；侧车读/解析失败只 `grant=null`+warn 不改 userId；仅主键 GET 异常 fail-open fresh UUID 不写；主键非法脏值覆盖纯 UUID；legacy JSON（batch13）只读兼容（`parsePendingValue` 支持 UUID/JSON；legacy 值作 `storedValue` 参与冻结/清理；新写入不再写 JSON 主键）。
   - **残余（batch14 §5 登记，继续治理）**：
     - 主键/侧车非原子（先主键后侧车写，侧车写失败仅 warn）；
     - `freezePendingGrant` 单次失败退化（不重试；极端瞬时 Redis 抖动直接放弃冻结）；
     - **旧 pod 滚动升级窗口**：2 副本 RollingUpdate（`k8s/base/user-service.yaml:20-22`）期间旧 pod 不读侧车（同手机号重试落旧 pod 仍取当前配置 ⇒ 配置变更 14002）、旧 pod 只删主键残留侧车至 TTL（userId mismatch 忽略）、旧 admin/旧 policy 无关；无自动检测旧 pod 版本手段；
     - legacy JSON 主键（batch13 遗留）在 TTL 内仍存在时，旧 pod 会把 JSON 当脏值覆盖；新 pod 只读兼容不归一化；
     - TTL 外/改码异代理/孤儿绑定钱包/冻结失败退化；真 Redis/真栈未跑。
3. **技术事实**：`packages/user-service/test/registration-pending.test.ts:297-340`、`auth.service.test.ts:128-...` fakeRedis `eval` 已精确识别 `FREEZE_PENDING_GRANT_LUA`/`CLEAR_PENDING_REGISTRATION_LUA`；`registration-pending.redis-contract.test.ts` 为 opt-in 真 Redis 契约（默认 skip）。`auth.service.ts` 接入顺序/错误码/指纹/指标不改。无新增 Redis 键/配置键/协议除非用户拍板。

---

## 1. 目标与范围

### 1.1 做（按待拍板决策 D1–D10 定稿）

| 片 | 内容 |
|---|---|
| S1 `unknown:` 驳回双付残余（D1 待拍板） | 按用户裁决实施：推荐 **D1=② 显式二次确认字段 + 原子 claim 守卫**（`confirmUnknownRisk: true` + 未确认不命中/15009 专门文案 + 已确认走既有驳回语义；protocol 字段 + payment-service 校验/守卫 + 管理后台强提示与确认 + 静态闸/探针/测试/文档同步；不自动重退/不自动回滚渠道事实/不自动改终态）。备选 ① 无条件阻断 `unknown:%` 驳回（需另加人工核后合法驳回通道）或 ③ 仅管理页强提示 + runbook。 |
| S1 人工对账/终态处置（D2 待拍板） | 推荐 **D2=A 不新增人工终态处置手柄**：维持 runbook/只读 SQL/管理面只读可见（`lastError`/`channelRefundNo`/`reconcile` 筛选）与 S1 驳回守卫；登记残余。若用户要新增手柄（B/C），须另定协议/权限/状态机/审计边界。 |
| S1 gauge 刷新容错（D3 推荐 A） | 公开 `refreshRefundGauges()` 保持严格/可抛（口径与直接调用语义不变）；`apply`/`review approve|reject`/扫描循环 ⑥⑦⑧ 调用点经安全包 `try/catch` + error 日志（含上下文），已提交结果正常返回、扫描后续循环不被 gauge 失败中断、下轮刷新纠正；测试覆盖各路径失败语义与恢复。 |
| S1 持续可发现性（D4 待拍板） | 推荐 **D4=B 扩展既有 gauge/告警**：`payment_refund_unreconciled{state}` 增 `rejected_cas_miss`（并扩展既有 `PaymentRefundUnreconciled` 表达式/runbook/dashboard/测试/文档；规则仍 47 条 = 44 类）；`rejecting_no_marker` 由既有 `PaymentFundOpStalled` 覆盖不加 gauge。备选 A 不新增仅文档；备选 C 新增独立告警（规则 47/44→**48/45** 全量同步固化点）。 |
| S2 解绑标记原子读取（D5 推荐 ①） | 单段 Lua `get + pttl`（`pcall` 容错；无新 Redis 键/协议；保持无标记/读失败/fail-open/`remainingTtlMs` 语义，`get` 异常/非串/wrongtype ⇒ `readFailed=true`；`pttl` 失败/-1/0 ⇒ deviceId + remainingTtlMs null 且 `readFailed=false`；`pttl -2` ⇒ null）；更新 fake Redis eval/测试/文档；滚动兼容矩阵与旧 admin 静态页行为不变。 |
| S2 清除审计结果闭环（D6 待拍板） | 推荐 **D6=①**：审计 detail 增 `outcome`（INSERT `attempted` → DEL → 按 `insertId` 二次 `UPDATE risk_actions SET detail=?` 为 `cleared`/`del_failed`；UPDATE 失败 warn 保留 `attempted`；INSERT 失败仍 500 不 DEL；无表结构/事务/协议/响应变更；无标记 no-op 不变；200 `{ok:true}` 固定；审计视图原样显示 JSON）。备选 ② 现状 + 文档。 |
| S3 孤儿端点权限（D7 待拍板） | 推荐 **D7=② 收窄**（`super_admin|operator|finance`，新增 policy 条目严格路径/测试/文档/探针/slice-19；viewer 403；管理 UI 孤儿面板/按钮按角色门面或 403 文案，端到端一致）。备选 ① 保持 P8 任意已认证（与既有 `GET /api/admin/wallet/reconcile` 同面）；③ 其他用户裁决方案。 |
| S3 孤儿面板/导出（D8 待拍板） | 推荐 **D8=① 维持只读现状**（不自动刷新、不新增查询参数/字段/CSV 列/只读审计；若 D7=② 仅同步角色门面/403 提示与文档/静态闸/探针；保持只读、不自动清理/不改钱包/不回滚资金）。 |
| S3 pending 侧车滚动治理（D9 待拍板，多选） | 可选：① `freezePendingGrant` 失败有限重试（不新增配置键、不阻断注册、warn 日志、测试覆盖）；② 旧 pod 滚动升级守卫/排空/部署顺序说明/可检测手段（不新增 Redis 键/配置键/协议除非用户批准）；③ legacy JSON 主键归一化迁移（保留 TTL/旧 pod 兼容/失败语义）；④ 仅文档登记现状。推荐 ①+②（③ 可选；④ 兜底）。 |
| 文档/台账 | 归档文档保留历史正文追加「【2027-01-03 第十五批注记】」：payment spec/design、`docs/design.md` §5.1/§7.1/§7.2/§7.7/§10.1、`first-deploy.md`、`emergency-playbook.md`、旧 batch12/13/14 spec/plan、agent-invite spec、account/session spec（按涉及）、handoff、`deviation-ledger.md`、本批 spec/plan。 |

### 1.2 不做

- 不新增配置键、协议错误码、DB 迁移、新 RPC、pub/sub 频道、成长类功能、新 Redis 键；**除用户拍板项**（如 D1 的 protocol 字段/UI、D4 的 gauge 状态/告警、D6 的审计 detail 字段、D7 的 policy 条目、D9 的治理项）。
- 不改资金算法/渠道协议/退款状态机/钱包；不自动重退、不自动回滚外部渠道事实、不自动改本地终态；不自动清理孤儿绑定/钱包、不自动回滚资金；不改 `unknown:` 72h/退避表/既有 `cas_miss` 计数/phase 语义/`SELECT_REJECTING_SQL`/`SELECT_APPROVED_UNKNOWN_SQL`/`REFUND_ROLLBACK_LAST_ERROR_SQL`；不改变正常 `pending/approved`（无标记）驳回语义（除非 D1 明确约定且仅限 unknown 标记路径）。
- 不改 ban/unban/logout/改密踢线语义、`system.error.reason` 三值、`throttle/unthrottle/dismiss`、旧设备无 `deviceId` fail-open；不改 `risk:binding` 写透/解绑审计语义；清除手柄不删绑定行/不 revokeAll/不 publish/不 set；不新增协议/端点/审计动作/管理字段（D6 `outcome` 仅在用户拍板后加）。
- 不改 `register:pending` 主键语义/TTL/GET 不续期/actionId/不双发/不误释放码/冻结时机；不改 `auth.service` 接入顺序/错误码/指纹；不新增 Redis 键/配置键/协议除非用户拍板。
- 不弱化既有断言；真实 Docker/Redis/MySQL/promtool/真栈/真浏览器本机不可跑需登记边界。

---

## 2. 方案对比与决策表

### 2.1 方案对比（摘要）

- **S1 `unknown:` 驳回**：
  - **① 无条件阻断**：claim SQL 增加排除 `unknown:%`，命中 15009 专门文案、行保持原态；但管理员核渠道后无合法驳回通道（只能等 72h/手工 SQL/额外手柄），操作面堵死 ⇒ 需另设显式确认动作才可用（等价于②）。
  - **② 显式二次确认 + 原子守卫（推荐）**：`AdminPayRefundReviewRequest` 增 `confirmUnknownRisk?: boolean`；未确认驳回 `unknown:` 行 ⇒ 409/15009 专门文案（预读判 + `REFUND_REJECT_CLAIM_STRICT_SQL` 原子排除 `cas_miss:%` 与 `unknown:%`，行保持原态、零 claim/零 rb）；显式 `confirmUnknownRisk:true` ⇒ 走既有 claim（仍排除 `cas_miss:%`）+ inline `refund_rb`（管理员已核渠道）；正常 pending/approved 无标记行为不变；非布尔字段 400；管理后台 `unknown:` 行驳回弹强警示二次确认（明确双付风险/核支付宝商户后台）并携带字段；审计痕迹 = 行 `reviewed_by/reviewed_at/review_note/last_error(unknown: 保留)` + error 级日志（含 actor/refundNo/confirm；无新表/列/动作）。需 protocol/字段/UI/静态闸/测试/文档同步。
  - **③ 仅管理页强提示 + runbook**：不改服务代码/协议；UI 对 `unknown:` 行显示更强警示/确认文案（可仅前端 confirm），runbook 登记残余；风险仍在，依赖管理员纪律。
- **S1 人工对账/终态处置**：
  - **A（推荐）不新增手柄**：runbook + 只读 SQL + 管理页只读列/筛选 + D1 守卫；不新增自动/人工状态迁移端点/审计动作/协议字段；残余如实登记。
  - **B 新增人工终态处置端点**（例如确认渠道已退后人工标记本地状态/记录对账结论）：触及资金/状态机/协议/审计/权限，需独立设计，本批不推荐；若用户明确裁决必须另立片并细化状态迁移、幂等、审计与回滚规则（不得自动重放/自动改终态）。
  - **C 只读对账裁决记录（仅写审计/备注）**：仍新增端点/审计面；本批不推荐。
- **S1 `refreshRefundGauges` 容错**：
  - **A（推荐）调用点安全包**：`refreshRefundGauges()` 本体严格可抛不变；`apply`/`review`/扫描循环 ⑥⑦⑧ 经 `refreshRefundGaugesSafely(context)` catch + error 日志；已提交结果返回、扫描后续循环继续、下轮刷新纠正；直接调用/测试仍可观察严格错误；不改变 gauge 口径。
  - **B 在 `refreshRefundGauges` 内部吞错**：所有调用点无需改，但失去直接调用严格可观测性、掩盖不变量破坏（不推荐）。
  - **C 仅 apply/review catch**：扫描循环仍 fail-fast（⑥ 失败阻断 ⑦⑧）；较小但不完整。
- **S1 持续可发现性**：
  - **A 不新增**：`rejecting_no_marker` 由 `PaymentFundOpStalled` 覆盖；`rejected_cas_miss` 仅管理页筛选 `reconcile=cas_miss` + runbook SQL（无常驻 gauge/告警）。
  - **B（推荐）扩展既有 gauge/告警**：`payment_refund_unreconciled{state}` 增 `rejected_cas_miss`（`status='rejected' AND last_error LIKE 'cas_miss:%'`）；`REFUND_UNRECONCILED_STATS_SQL`/`refreshRefundGauges` 三系列 set（含 0）；既有 `PaymentRefundUnreconciled` 表达式正则扩为三态、summary/runbook 增 `rejected_cas_miss`（双付可能，管理页 `reconcile=cas_miss` 查看 status + SQL）；**规则仍 47 条 = 44 类**；同步 `verify-monitoring`/dashboard/测试/文档。`rejecting_no_marker` 不加（既有 `PaymentFundOpStalled`）。
  - **C 新增独立 gauge + 新告警**：如 `payment_refund_rejected_cas_miss` + `PaymentRefundRejectedCasMiss`（critical，全局）⇒ 规则 **48 条 = 45 类**，须同步全部固化点（`ftl-alerts.yml` 头注/`verify-monitoring.mjs`/slice-16/18/24/`07-payment.json`/payment docs/design §7.7/first-deploy/handoff/ledger/grep 自证）。
- **S2 标记原子读取**：
  - **①（推荐）单段 Lua**：`READ_UNBIND_MARKER_LUA`（1 key：`get` + `pcall pttl` 返回 `[found, value, ttl, pttlOk]`）替代 `get`+`pttl` 两跳；无新 Redis 键；保持所有既有语义（含非字符串/读失败/`pttl` 失败/`-2`）；`isUnbindBlocked` 热路径仍 `get`；需更新测试 fakeRedis（加 `eval`）与断言；滚动期旧 pod 两跳/新 pod Lua 数据不变兼容。
  - **② 维持两跳 + 文档登记**：零代码风险；两跳竞态继续登记（窗口极小）。
- **S2 清除审计结果闭环**：
  - **①（推荐）detail 增 `outcome`**：`{previousDeviceId, readFailed, outcome:'attempted'|'cleared'|'del_failed'}`；先 `INSERT`（`outcome:'attempted'`，失败 500 不 DEL）→ DEL（成功/失败）→ 用 INSERT 返回 `insertId` 二次 `UPDATE risk_actions SET detail=? WHERE id=? AND user_id=? AND action='unbind_clear'`（UPDATE 失败/无 insertId warn，审计行保留 `attempted`）；不改表结构/事务语义/协议/响应（仍 200 `{ok:true}`）；无标记读成功 no-op 不变；重试若标记仍在会再写审计行（既有）。
  - **② 维持现状 + 文档登记**：零改动；DEL 失败审计仅能证明尝试。
- **S3 孤儿端点权限**：
  - **① 保持 P8 任意已认证**：与既有 `GET /api/admin/wallet/reconcile`/财务读面同面；零 policy/UI 改动；viewer 可读 ownerId/余额。
  - **②（推荐）收窄 `super_admin|operator|finance`**：新增 policy 条目（置于 P8 之前、严格正则/路径，`GET /api/admin/wallet/reconcile/orphans` 与 `.csv`；viewer 403）；`admin-policy.test.ts` 角色矩阵/大小写/尾斜杠/前缀反例；`gateway.controller.test.ts`/slice-19/静态闸/文档同步；管理 UI 孤儿面板与按钮按 `roleOf()` 门面（`VIEWS.finance` 仍含 viewer 但孤儿区对 viewer 隐藏或显示无权限提示——具体按 D8/实现定稿），避免 viewer 看到无权限空白/按钮。
  - **③ 其他**：用户指定（如仅 `super_admin|finance`；需在 AskUserQuestion Other 写明）。
- **S3 孤儿面板/导出**：保持只读现状（推荐） vs 新增自动刷新/查询参数/CSV 列/只读审计（均需用户明确批准；不改只读边界）。
- **S3 pending 侧车滚动治理**：
  - **① `freezePendingGrant` 有限重试**：eval 仅对**异常**重试（返回 0 值变更/无 TTL 不重试）；固定短延迟（如 `[100, 300]ms`，仿 payment `retryLocalWrite` 先例；无新配置键）；总尝试 ≤3；仍失败 warn + 返回 `{frozen:false, storedValue:expectedValue}` 不阻断注册；重试幂等（Lua 比较值+PTTL，成功后再写同值；响应丢失重试安全）；测试 fake timers/注入 sleep。
  - **② 旧 pod 滚动守卫/排空/部署顺序**：不新增 Redis 键/配置键/协议（除非用户另批）；文档写明 2 副本 RollingUpdate 风险窗口、部署建议（避开 pending 窗口/排空旧 pod/配置变更窗口避开滚动/接受残余）、可观测手段（日志/无自动版本检测）；不改 manifests 除非用户批准（可选：部署文档检查项）。
  - **③ legacy JSON 主键归一化**：读到 legacy JSON 主键时经 Lua 原子迁移为纯 UUID 主键（`PTTL` 保留）+ 有 grant 时写侧车快照（同样保留 TTL）；失败 warn 并沿用 legacy 值（不阻断注册）；旧 pod 兼容（主键回 UUID，旧 pod 可读）；不改 TTL/actionId/GET 不续期；需新 Lua/测试/opt-in 契约/文档。
  - **④ 仅文档登记现状**。
- **S3 孤儿清理**：本批不做任何自动清理/自动回滚（默认登记 + 只读）。

### 2.2 决策表（D1–D10）与用户决策点（待 2027-01-03 拍板）

| # | 片 | 决策点 | 推荐（待用户拍板） | 备选/说明 |
|---|---|---|---|---|
| **D1** | S1 | `unknown:` 行驳回双付残余的服务端处置 | **② 显式二次确认 + 原子守卫**：`confirmUnknownRisk?: boolean`（protocol 新类型/字段）；未确认驳回 `unknown:` 行 409/15009 专门文案、行保持原态（预读 + `REFUND_REJECT_CLAIM_STRICT_SQL` 排除 `cas_miss:%`/`unknown:%`）；`confirmUnknownRisk:true` 走既有 claim（仍排除 cas_miss）+ inline rb；管理 UI 强警示二次确认并携带字段；审计痕迹 = 行字段 + error 日志；正常/无标记行为不变 | ① 无条件阻断 `unknown:%` 驳回（无合法驳回通道/需另设手柄）；③ 不改服务代码，仅管理页强提示 + runbook（登记残余）。若选①/②需明确 protocol 字段名与 UI 文案；不得自动重退/回滚渠道/改终态 |
| **D2** | S1 | 是否新增管理面人工对账/人工终态处置手柄 | **A 不新增**（维持 runbook/只读 SQL/管理页只读筛选 + D1 守卫；残余登记） | B 新增人工终态处置端点/动作（需另定协议/权限/审计/状态机，本批高风险不推荐）；C 只读对账裁决记录（仍新增端点/审计）；不得自动重放/自动改终态 |
| **D3** | S1 | `refreshRefundGauges` 失败语义（技术项） | **A 调用点安全包**：本体仍严格可抛；`apply`/`review`/扫描循环 ⑥⑦⑧ catch + error 日志，已提交结果/后续循环不受影响，下轮纠正；口径不变 | B 内部吞错；C 仅 apply/review catch（扫描仍 fail-fast） |
| **D4** | S1 | 是否新增 `rejected_cas_miss`/`rejecting_no_marker` 的 gauge/告警 | **B 扩展既有 gauge + 既有告警**：`payment_refund_unreconciled{state}` 增 `rejected_cas_miss`（`status='rejected' AND last_error LIKE 'cas_miss:%'`），既有 `PaymentRefundUnreconciled` 正则/runbook/summary 扩三态；规则仍 47 条 = 44 类；`rejecting_no_marker` 由既有 `PaymentFundOpStalled` 覆盖不加；同步 dashboard/测试/文档 | A 不新增（仅文档/SQL）；C 新增独立 gauge + 新告警规则 `PaymentRefundRejectedCasMiss` ⇒ 规则 47/44 → **48/45** 全量固化点同步（ftl-alerts/verify-monitoring/slice-16/18/24/07-payment/全部文档/first-deploy/handoff/ledger） |
| **D5** | S2 | 解绑标记读取两跳竞态 | **① 单段 Lua**（`get`+`pcall pttl` 一次返回；无新键；语义/失败分支不变；fake eval 更新；旧 pod/新 pod 数据兼容） | ② 维持两跳 + 文档登记（竞态残余） |
| **D6** | S2 | 清除审计 detail 是否增 outcome | **① detail 增 `outcome: attempted|cleared|del_failed`**：先 INSERT attempted（失败 500 不 DEL）→ DEL → 按 insertId 二次 UPDATE detail；UPDATE 失败 warn 保留 attempted；无表结构/事务/协议/响应变化（200 `{ok:true}` 固定）；无标记 no-op 不变 | ② 维持现状 + 文档登记；若涉及管理面响应/协议/审计动作/管理字段变更须另拍板（本推荐不新增协议/动作） |
| **D7** | S3 | 孤儿只读端点权限（当前 P8 viewer 可读 ownerId/余额） | **② 收窄 `super_admin|operator|finance`**：新增 policy 条目（严格路径、置 P8 前；viewer 403；`.csv` 同）；测试/文档/slice-19/静态闸/管理 UI 角色门面同步 | ① 保持 P8 任意已认证（与既有 `GET /api/admin/wallet/reconcile` 同面；viewer 可读）；③ 其他用户指定（如 `super_admin|finance`） |
| **D8** | S3 | 孤儿面板/导出是否需要自动刷新/查询参数/CSV 列变更/只读审计 | **① 维持只读现状**（不改接口字段/查询参数/CSV 列；无自动刷新/无只读审计；若 D7=② 仅补角色门面/403 提示与文档/静态闸/探针；只读不自动清理/不改资金） | ② 自动刷新；③ UI 暴露 limit/includeFresh 查询参数；④ CSV 列变更；⑤ 只读审计（均需用户明确批准；涉及接口/协议/权限变化先问） |
| **D9** | S3 | pending 侧车滚动治理范围（可多选） | **①+②**：① `freezePendingGrant` 异常有限重试（≤3 次/短退避/不新增配置键/不阻断注册/warn/测试）；② 旧 pod 滚动升级守卫/排空/部署顺序/可检测手段文档（不改键/协议/manifests 除非另批） | ③ legacy JSON 主键归一化（Lua 保留 TTL、旧 pod 兼容、失败 warn 沿用）；④ 仅文档登记；不得改 actionId/TTL/GET 不续期/不双发/不误释放码；不得新增 Redis 键/配置键/协议除非用户拍板 |
| **D10** | 跨片 | 任何未获拍板项一律不做（尤其新协议字段/新端点/新审计动作/新告警规则/新 Redis 键/新 policy 条目/新配置键）；孤儿自动清理/自动回滚资金不做 | 严格执行 | 残余如实写入 §5 与台账 |

**用户裁决记录**：待 `AskUserQuestion` 后回填（本行完成后修订 spec）。

---

## 3. 实现设计（按推荐选项展开；若用户选备选按对应段落调整）

### 3.1 S1（退款 unknown 驳回守卫 + gauge 容错 + 持续可发现性 + 人工对账）

#### 3.1.1 `unknown:` 驳回守卫（按 D1=② 展开；①/③ 见下）

- `packages/protocol/src/payment.ts`：
  - 新增（或将字段加在既有 `AdminPayReviewRequest` 上；推荐独立类型避免提现审误用）：
    ```ts
    /** 退款审请求（第十五批：reject 命中 unknown: 标记须显式确认；提现审仍用 AdminPayReviewRequest）。 */
    export interface AdminPayRefundReviewRequest extends AdminPayReviewRequest {
      /** 管理员已核对渠道后台并确认承担 unknown: 驳回风险（仅 refund reject 生效；须布尔）。 */
      confirmUnknownRisk?: boolean;
    }
    ```
  - `AdminPayReviewRequest` 保持 `{action, note?}` 不变（提现审零变化）；`AdminPayRefundReviewResponse` 不变。
- `packages/payment-service/src/refund/refund.service.ts`：
  - 导出 `isRefundUnknownMarker(lastError: string | null): boolean`：`lastError !== null && lastError.toLowerCase().startsWith(REFUND_UNKNOWN_MARKER)`（与 MySQL `LIKE 'unknown:%'` 大小写不敏感同口径；`REFUND_UNKNOWN_MARKER='unknown:'` 已有）。
  - SQL 常量：
    - `REFUND_REJECT_CLAIM_SQL` **保持 batch14 全文不变**（排除 `cas_miss:%`；用于 `confirmUnknownRisk:true` 与所有正常/无标记驳回）。
    - 新增 `REFUND_REJECT_CLAIM_STRICT_SQL`（未确认默认守卫）：
      `"UPDATE \`payment_refunds\` SET \`status\`='rejecting', \`reviewed_by\`=?, \`reviewed_at\`=NOW(3), \`review_note\`=? WHERE \`refund_no\`=? AND \`status\` IN ('pending','approved') AND (\`last_error\` IS NULL OR (\`last_error\` NOT LIKE 'cas_miss:%' AND \`last_error\` NOT LIKE 'unknown:%'))"`
      （SQL 全文 pinned；`SELECT_REFUND_TARGET_SQL`/`SELECT_REFUND_STATUS_SQL`/`SELECT_REJECTING_SQL`/`SELECT_APPROVED_UNKNOWN_SQL`/`REFUND_ROLLBACK_LAST_ERROR_SQL` 不变）。
  - `review(admin, refundNo, request)`：
    1. `action` 校验后（仍 10001），新增 `confirmUnknownRisk` 校验：若字段存在且非 boolean ⇒ `DomainError(ErrCode.BAD_PARAM, 'confirmUnknownRisk 必须是布尔值')`（仅当 `action==='reject'`？建议无论 action 都校验形状以避免垃圾字段；`approve` 忽略布尔值）。
    2. reject：预读 `SELECT_REFUND_TARGET_SQL`（读失败未 claim、行留原态、异常上抛——保持不变）；`target === null` ⇒ `stateConflict(refundNo, 'reject', { confirmUnknownRisk })`。
    3. 判定预读 `lastError`：`casMiss = isRefundCasMissMarker(lastError)`；`unknown = isRefundUnknownMarker(lastError)`；`confirm = request?.confirmUnknownRisk === true`。
       - 若 `unknown && !confirm`：调用 `stateConflict(refundNo, 'reject', { confirmUnknownRisk: false })`（确保读到最新状态/文案；不 claim、不 rb；若并发已变更则回泛化 15009）。**注意**：`stateConflict` 需在传入 `unknownConfirmed=false` 时对 `unknown:` 行返回专门文案。
    4. claim：`confirm ? REFUND_REJECT_CLAIM_SQL : REFUND_REJECT_CLAIM_STRICT_SQL`；affected !==1 ⇒ `stateConflict(refundNo, 'reject', { confirmUnknownRisk: confirm })`。
    5. `paymentRefundTotal.labels('rejected').inc()`。
    6. 防御性保留：若预读 `casMiss` ⇒ error 日志「命中 cas_miss 对账线索 ⇒ 跳过自动 refund_rb（留 rejecting 转人工）」（防御性，正常不会命中因 claim SQL 排除；若命中说明 race? claim 已排除 cas_miss，pre-read 素材不可变，实际不会）。若 `unknown && confirm`：记 warn/error 日志 `退款 ${refundNo} 管理员 ${admin} 显式确认 unknown: 风险后驳回（渠道已核；将执行 refund_rb）`（不含敏感；audit 行保留 `last_error='unknown:...'` + `reviewed_by`/`reviewed_at`/`review_note`），然后正常 `applyRollback(target,{countRetry:false})`。正常无标记同既有。
    7. `readStatus` + `refreshRefundGaugesSafely('review.reject')`（见 §3.1.2）+ 返回 `{refundNo, status}`。
  - `stateConflict(refundNo, action, opts?: { confirmUnknownRisk?: boolean })`：
    - 读 `status,last_error`（`SELECT_REFUND_STATUS_SQL` 已含两列，既有 15009 cas_miss 优先）：若 `action==='reject'` 且 current ∈ `pending|approved`：
      - 若 `isRefundCasMissMarker(lastError)` ⇒ 既有 cas_miss 专门文案（15009）；
      - 否则若 `isRefundUnknownMarker(lastError) && opts?.confirmUnknownRisk !== true` ⇒ 15009 专门文案建议：
        `退款单 ${refundNo} 命中 unknown: 渠道结果未知线索（渠道可能已退款），禁止直接驳回——请先核对支付宝商户后台后再显式确认（当前状态 ${current}）`；
      - 否则泛化文案。
    - 其余（approve/不存在/他态）不变。
  - 类头注释同步 `unknown:` 驳回确认/原子守卫/残余（确认后仍可能与并发渠道成功竞态——外部渠道成功与本地 claim 竞态无法本地关闭；确认语义为管理员已核渠道；`unknown:` 重放 72h 遇 rejected 行不再候选）。
  - 备选 ①（若用户选）：`REFUND_REJECT_CLAIM_SQL` 全文改为排除 `cas_miss:%` 与 `unknown:%`（无需新 STRICT SQL/字段/UI）；`stateConflict` unknown 专门文案（无确认逃生门）；测试迁移按无条件阻断；文档明确 unknown 行仅能在 72h 后由人工 SQL/后续片处置（操作面风险登记）。备选 ③（若用户选）：不改 service/protocol；仅 `admin/app.js` `reviewPayRefund` 对 `unknown:` 行弹强警告 confirm（前端文案）+ runbook；无服务端阻断。
- `packages/payment-service/src/admin/admin-pay.controller.ts`：
  - `refundReview` 的 body 类型投影保持 `unknown` 透传；服务层负责字段校验（与现有 action/note 一致）。
- 管理后台 `admin/index.html` / `admin/app.js`：
  - `buildPayRefundRow` 的驳回按钮改为传 `row`（或 `row.lastError`）：`payActionBtn('驳回', () => reviewPayRefund(row.refundNo, 'reject', row))`（通过不变）。
  - `reviewPayRefund(refundNo, action, row)`：对 reject，若 `row?.lastError` 大小写不敏感以 `unknown:` 开头 ⇒ 弹强警示二次确认（`modalPrompt` 文案含「unknown: 渠道结果未知、可能已退款、驳回=回滚冻结=可能双付；请先登录支付宝商户后台核对该笔未退款」；或 `confirm()` 第二确认；`confirmLabel: '已核渠道，确认驳回'`），用户取消则不请求；确认后 body 增 `confirmUnknownRisk: true`；普通行保持既有 `{action, note?}`。对 reject 返回 409 时现有分支回显 message 并重拉列表（15009 文案）。
  - `admin/index.html` 退款视图 hint 补 unknown 驳回需核对渠道/显式确认说明（不新增控件 id 除非静态闸需要；可只增文案）。
  - `scripts/verify-admin-static.mjs`：`reviewPayRefund` 平衡块/静态断言含 `confirmUnknownRisk`、unknown 警示文案、`confirmLabel`；`buildPayRefundRow` 驳回调用传 row；不弱化既有断言。
  - 可选：`admin-players-probe.mjs` 不覆盖支付退款；如新增轻量退款探针需运行报告（非强制，静态块断言须具判别力）。
- 测试（`packages/payment-service/test/refund-state.test.ts` + 可能 `admin-pay.test.ts`）：
  - pinned `REFUND_REJECT_CLAIM_STRICT_SQL` 新全文；既有 `REFUND_REJECT_CLAIM_SQL` 与其它 SQL 全文不变；`isRefundUnknownMarker` 大小写/非串/null 断言。
  - Fake DB：`REFUND_REJECT_CLAIM_STRICT_SQL` 守卫按 `cas_miss:%`/`unknown:%` 大小写不敏感返回 0；`REFUND_REJECT_CLAIM_SQL` 保持仅 cas_miss 守卫；`beforeRejectClaim` hook 可模拟预读后写入 unknown/cas_miss marker。
  - 新/迁移用例：
    - `approved+unknown:` / `pending+unknown:` 无 confirm ⇒ 409/15009 专门文案（含 `unknown:`/`禁止直接驳回`/`显式确认`/`当前状态`）、行保持原态（last_error/active_slot/status 不变）、零 claim/零 rb、`rejected` 计数不增；
    - 同上 `confirmUnknownRisk:true` ⇒ claim 成功 + inline rb ⇒ `rejected`（rb 失败则 rejecting 实际态）、rejected 计数 +1、日志含显式确认/refundNo/admin、行 last_error 保留 unknown: 标记；
    - 预读无标记 + hook 在 claim 前写入 `unknown: x`（无 confirm）⇒ STRICT claim 0 ⇒ 15009 unknown 专门文案、行保持 approved、last_error 保留、零 rb、无 rejecting；
    - 预读无标记 + hook 写 `cas_miss: x`（无论 confirm）⇒ claim 0（两 SQL 均排除 cas_miss）⇒ 15009 cas_miss 专门文案；
    - `confirmUnknownRisk` 非布尔（`'true'`/`1`/`null`? null 视为非 boolean 还是缺省？明确：undefined 缺省；非 undefined 非 boolean ⇒ 400；`false` 正常表示未确认）⇒ 400；正常 pending/approved 无标记 reject（无字段或 true/false）行为不变；approve 无标记/带 unknown 行为不变；`unknown:` 大小写（`UNKNOWN: x`）同判；
    - 既有 `[null, 'unknown: 旧摘要']` 守卫用例迁移（原不同语义）保判别力；cas_miss 15009 用例保持；CAS 失手/重放/M3/日志无敏感保持。
- 若 D1=③：仅测静态闸/UI 文案 + 文档；服务端测试不变（既有 unknown 行为保留）。

#### 3.1.2 `refreshRefundGauges` 容错（D3=A）

- `packages/payment-service/src/refund/refund.service.ts`：
  - 保留 `async refreshRefundGauges(): Promise<void>` 严格实现不变（统计读/恰 1 行/安全整数/非负/异常抛出；gauge 口径不变）。
  - 新增私有 helper：
    ```ts
    private async refreshRefundGaugesSafely(context: string): Promise<void> {
      try {
        await this.refreshRefundGauges();
      } catch (err) {
        this.logger.error(
          `退款指标刷新失败（context=${context}；已提交结果不受影响，下次刷新纠正）: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }
    ```
  - 调用点全部替换：`apply`（`:163`，context `apply`）、`review approve`（`:632`，`review.approve`）、`review reject`（`:667`，`review.reject`）、`resolveHolding`（`:345`，`resolve_holding`）、`rollbackRecovery`（`:373`，`rollback_recovery`）、`replayUnknown`（`:469`，`replay_unknown`）。
  - 语义定稿：
    - `apply`：锁事务已提交 + `applied` 计数后；gauge 读失败只 error 日志，返回申请结果（不 500、不重复插行）。
    - `review approve`：渠道结果/状态已落库；gauge 读失败只 error 日志，返回实际态。
    - `review reject`：claim/rb/readStatus 已完成后；gauge 读失败只 error 日志，返回实际态。
    - 扫描循环 ⑥⑦⑧：各循环业务循环与 per-row try/catch 完成后刷 gauge；gauge 失败只 error 日志，循环返回原收敛/落账计数；`scan.runOnce` 继续执行后续循环（不再因 gauge 读失败中断 ⑦⑧）；`runOnce` 自身其他 DB 异常仍 fail-fast。
    - 直接调用 `refreshRefundGauges()`（测试/运维直接驱动）仍抛严格读/查询错误，便于发现不变量破坏；下一次成功刷新覆盖 gauge 陈旧值。
- 测试（`refund-state.test.ts`；如需要 `scan.test.ts`）：
  - 注入 `REFUND_FUNDOP_STATS_SQL` 或 `REFUND_UNRECONCILED_STATS_SQL` 持续抛错 / 返回非法行（0 行、负数、非整数）：
    - `apply` 成功提交后返回 `holding/pending/failed` 原结果、行存在、error 日志含 `apply` 与「退款指标刷新失败」、无 500；
    - `review approve` 成功/失败渠道路径返回实际态（如 `refunded`/`approved`），error 日志含 `review.approve`；
    - `review reject` 成功/失败 rb 路径返回实际态，error 日志含 `review.reject`；
    - `resolveHolding`/`rollbackRecovery`/`replayUnknown` 在统计读失败时仍完成本循环业务并返回计数；通过 `scan.runOnce()` 验证 ⑥ gauge 失败不阻断 ⑦⑧（或直接按序调用验证）；error 日志含对应 context；
    - 后续统计读恢复后再次刷新，gauge 纠正为新值（含 0 系列）；直接 `refreshRefundGauges()` 对 0 行/负数/非整数仍 reject；既有 `payment_refund_unreconciled` 精确值测试保持（按 D4 调整状态集后）。
  - 日志无敏感（不含 password/token/手机号/密钥）。

#### 3.1.3 持续可发现性（按 D4=B 展开；A/C 见下）

- 按 D4=B：
  - `packages/payment-service/src/refund/refund.service.ts`：
    - `REFUND_UNRECONCILED_STATS_SQL` 新全文（pinned）：
      `"SELECT COALESCE(SUM(CASE WHEN \`status\` = 'approved' AND \`last_error\` LIKE 'cas_miss:%' THEN 1 ELSE 0 END), 0) AS \`approved_cas_miss\`, COALESCE(SUM(CASE WHEN \`status\` = 'approved' AND \`last_error\` IS NULL AND \`reviewed_at\` < NOW(3) - INTERVAL 20 MINUTE THEN 1 ELSE 0 END), 0) AS \`approved_no_marker\`, COALESCE(SUM(CASE WHEN \`status\` = 'rejected' AND \`last_error\` LIKE 'cas_miss:%' THEN 1 ELSE 0 END), 0) AS \`rejected_cas_miss\` FROM \`payment_refunds\` WHERE \`status\` IN ('approved','rejected')"`
    - `refreshRefundGauges` 严格读三列（`toSafeInt`/非负）、set 三系列（含 0）：`approved_cas_miss`、`approved_no_marker`、`rejected_cas_miss`。
  - `payment.metrics.ts`：`paymentRefundUnreconciled` help 增 `rejected_cas_miss` 说明（`status='rejected' AND last_error LIKE 'cas_miss:%'` = 渠道已成功但本地行已被驳回回滚——可能双付）；头注指标仍 11 条（状态增一）。
  - `deploy/monitoring/prometheus/rules/ftl-alerts.yml`：
    - `PaymentRefundUnreconciled` expr 改：`max(payment_refund_unreconciled{state=~"approved_cas_miss|approved_no_marker|rejected_cas_miss"}) > 0`；summary/runbook 增 `rejected_cas_miss`（rejected+cas_miss 双付可能、管理页 `reconcile=cas_miss` 查看 status、只读 SQL `SELECT refund_no,status,last_error,channel_out_request_no,channel_refund_no,reviewed_at FROM payment_refunds WHERE status='rejected' AND last_error LIKE 'cas_miss:%'`、不自动重退/不自动回滚渠道事实/不自动改本地状态）；规则**总数不变 47 条 = 44 类**（头注仍 47/44；不新增规则名）。
  - `scripts/verify-monitoring.mjs`：`ALERT_PREDICATES['PaymentRefundUnreconciled']`/专项断言更新（`rejected_cas_miss` 在 expr + runbook），规则数仍 47/44；记录 checks（基线 380，实测为准）。
  - `deploy/monitoring/grafana/dashboards/07-payment.json`：既有第 7 面板标题/描述补 `rejected_cas_miss`（expr `max by (state) (payment_refund_unreconciled)` 已覆盖；不新增面板）。
  - 测试：`refund-state.test.ts` Fake DB `REFUND_UNRECONCILED_STATS_SQL` 分支增 `rejected_cas_miss` 计算（含 rejected+cas_miss、大小写、非 cas_miss rejected 不计）；gauge 断言三态 + 清零；`admin-pay.test.ts` reconcile=cas_miss 已能列出 rejected 行（既有）；文档同步 payment spec/design/design.md §7.7/first-deploy/handoff/ledger 追加第十五批注记（规则仍 47/44）。
- 备选 A（若用户选）：无代码/告警改动；仅在 runbook/first-deploy/payment docs 登记 `rejected_cas_miss` 只读 SQL 与 `rejecting_no_marker` 既有告警覆盖说明。
- 备选 C（若用户选）：新增 gauge/新告警规则 `PaymentRefundRejectedCasMiss`（或用户定名）⇒ 规则 47/44→48/45；须全量同步 ftl-alerts 头注、`verify-monitoring.mjs`（EXPECTED_ALERTS/数量 48、YAML 规则数 48、谓词/全局/结构/专项断言）、slice-16 `EXPECTED_RULES`/注释、slice-18 `:25`/计数 48/分解/名在场、slice-24 `:26/:176/:691/:728/:731` 48/分解、`07-payment.json` 新面板、payment spec/design/design §7.7/first-deploy/handoff/ledger，并 grep 自证 47/44 历史注记保留而现行全为 48/45。

#### 3.1.4 人工对账与残余处置（D2=A 推荐）

- 不改服务/协议/管理面写端点；不新增自动重放/自动改终态/人工终态手柄。
- 文档/runbook 更新：
  - `docs/ops/first-deploy.md`（退款审批已知形态）：`unknown:` 行驳回按 D1 裁决更新（强确认参数/UI 行为）；`rejected+cas_miss` 形态与只读 SQL/管理页筛选；`approved+cas_miss`/无标记 approved/cas_miss/rejecting 人工对账步骤（管理页 `lastError`/`channelRefundNo` + `reconcile` 筛选 + currency_ops 锚 `refund:<no>`/`refund_rb:<no>` + 支付宝商户后台核对）；明确不自动重退/不自动回滚渠道事实/不自动改本地状态；不提供管理面人工改状态按钮（本批 D2=A）。
  - `ftl-alerts.yml` `PaymentRefundCasMiss`/`PaymentRefundUnreconciled` runbook 同步 `unknown:` 显式确认语义与 `rejected_cas_miss`（若 D4=B/C）。
  - `docs/superpowers/specs/2026-10-05-payment-spec.md`/`2026-10-05-payment-design.md`/`docs/design.md` §7.7/`docs/superpowers/plans/2026-10-05-post-payment-handoff.md`/`deviation-ledger.md` 追加「【2027-01-03 第十五批注记】」（保留历史正文）。若 D1=②需同步 §2.4.2 请求体字段/管理页说明；若 D4 改规则计数/gauge 状态同步 §2.6/§10；若 D2 登记人工对账裁定。
  - 旧 batch12/13/14 spec/plan 注记（保留历史追加）：unknown 残余改由 D1 选定方案处置/登记；gauge 容错；rejected_cas_miss 发现性。

### 3.2 S2（设备解绑标记原子读取 + 清除审计 outcome）

#### 3.2.1 原子读取（按 D5=①）

- `packages/user-service/src/risk/device-bindings.service.ts`：
  - 导出常量：
    ```ts
    /**
     * 第十五批：解绑标记单段原子读（get + pttl 一次返回，消除两跳过期/覆盖竞态）。
     * 返回 `{found, value, ttl, pttlOk}`：found=0 键不存在；pttlOk=0 表示 pttl 调用抛错（ttl 置 -1，
     * 调用侧保留 deviceId + remainingTtlMs null，readFailed=false）；get 遇到 wrongtype 等由 Redis
     * 抛错 ⇒ eval 异常 ⇒ readFailed=true（语义同旧非字符串分支）。
     */
    export const READ_UNBIND_MARKER_LUA =
      "local v = redis.call('get', KEYS[1]); if not v then return {0, '', -2, 1} end; local ok, t = pcall(redis.call, 'pttl', KEYS[1]); if not ok then return {1, v, -1, 0} end; return {1, v, t, 1}";
    ```
  - `readUnbindMarker(userId)`：
    - 仅一次 `await this.redis.eval(READ_UNBIND_MARKER_LUA, 1, riskUnbindKey(userId))`，整段 try/catch；eval 抛错 ⇒ warn `unbind marker read failed for userId=... (fail-open): ...` + `{existing:null, readFailed:true}`。
    - 解析严格：result 须为数组且 `length>=4`；`found = Number(res[0])`：
      - 非 0/1 或非有限 ⇒ warn malformed + `{null, true}`；
      - `found === 0` ⇒ `{existing:null, readFailed:false}`；
      - `found === 1`：`raw = res[1]`；非字符串/空串 ⇒ warn `non-string value` + `{null, true}`（等价旧非字符串分支）；`ttl = res[2]`；`pttlOk = Number(res[3]) === 1`；`if (!pttlOk) warn('unbind marker pttl failed for userId=... (remaining TTL unknown)')`；`ttlNum = typeof res[2] === 'number' ? res[2] : Number(res[2])`（非有限 ⇒ -1）；`ttlNum === -2` ⇒ `{existing:null, readFailed:false}`；否则 `{existing:{deviceId:raw, remainingTtlMs: ttlNum>0 ? ttlNum : null}, readFailed:false}`。
    - `getUnbindMarker` 不变（包装 `readUnbindMarker` 返回 existing）；`isUnbindBlocked` 维持 `redis.get` 热路径；`clearUnbindMarkerByAdmin` 的 readFailed 语义不变（eval 抛出/wrongtype/malformed ⇒ readFailed=true；pttl 失败不置 readFailed）。
  - 无新 Redis 键/协议/DB；滚动升级旧 pod 仍两跳、新 pod Lua，键值形态不变；旧 admin 静态页行为不变。
- 测试：
  - `device-bindings.service.test.ts` fakeRedis 增 `eval`（可按脚本返回/抛错/记录调用）；`getUnbindMarker` 矩阵改为以 eval 返回驱动：无键 `[0,'',-2,1]` ⇒ null；`[1,'dev-old-1234',123456,1]` ⇒ `{deviceId,remainingTtlMs:123456}`；ttl -1/0 ⇒ remaining null；ttl -2 ⇒ null；pttlOk=0 ⇒ `{deviceId, remainingTtlMs:null}` + warn `pttl failed`；eval 抛错 ⇒ null + warn `read failed`（readFailed 在 clear 断言）；malformed 返回（非数组/长度不足/found 非 0|1/非字符串 value）⇒ null + warn（clear 按 readFailed true 审计+DEL）；断言 `eval(READ_UNBIND_MARKER_LUA, 1, riskUnbindKey('u1'))` 参数逐字；`isUnbindBlocked` 仍 get（checkOrBind 既有断言保持）。
  - `risk-admin.test.ts` FakeRedis 增 `eval` 支持 `READ_UNBIND_MARKER_LUA`（使用 store/ttlByKey/failGet/failPttl 并记录 `eval` call/共享日志），`RedisCall.op` 增 `'eval'`；既有详情/清除测试断言从 `pttlIdx` 迁移为 `evalIdx`（eval 在 del 之前）、eval 参数/存储值；详情三态/故障断言保持；新增 pttl 失败（脚本返回 pttlOk=0）仍返回 deviceId+null；清楚 DEL 失败/审计失败/无标记幂等/缺 actor/超长 userId 保持并同步 detail（见 §3.2.2）。
  - `scripts/admin-players-probe.mjs`：保持既有完整 runtime 断言（清除按钮/确认/请求/提示/重拉/`binding:null` 仍显示/TTL null 文案）；如 FakeRedis/静态行为无 UI 变化则保持通过；如需同步 stub 无需变化。
  - 滚动兼容矩阵（文档）：旧 user-service 两跳/新 user-service Lua（读语义一致）；旧 admin 静态页无新按钮（已登记）；旧网关/policy 不影响展示/清除（batch14 已登记）；无协议/响应变化。

#### 3.2.2 清除审计 outcome（按 D6=①）

- `packages/user-service/src/risk/device-bindings.service.ts`：
  - 保留 `DEVICE_UNBIND_MARKER_CLEAR_AUDIT_INSERT_SQL` 不变（action `'unbind_clear'`，detail 初始 `{previousDeviceId, readFailed, outcome:'attempted'}`）。
  - 新增导出常量：
    ```ts
    /** 第十五批：清除审计结果回填（按 INSERT 返回 id 更新 detail；不改表结构/事务语义）。 */
    export const DEVICE_UNBIND_MARKER_CLEAR_AUDIT_UPDATE_SQL =
      "UPDATE risk_actions SET detail = ? WHERE id = ? AND user_id = ? AND action = 'unbind_clear'";
    ```
  - 辅助 `insertIdOf(result)`：安全正整数 `insertId`（TypeORM/MySQL ResultSetHeader `insertId`；无效/缺失 ⇒ null + warn `unbind clear audit insert result missing insertId`，不抛）。
  - `clearUnbindMarkerByAdmin(userId, actor)`：
    1. `readUnbindMarker`；`!readFailed && existing===null` ⇒ no-op 返回（零审计零 DEL，不变）。
    2. `detailBase = { previousDeviceId: existing?.deviceId ?? null, readFailed }`；INSERT params `[userId, actor, JSON.stringify({ ...detailBase, outcome: 'attempted' })]`（INSERT 抛错直接上抛 500，零 DEL，不变）。
    3. `auditId = insertIdOf(insertResult)`（若 null ⇒ warn，仍继续 DEL）。
    4. DEL：
       ```ts
       let outcome: 'cleared' | 'del_failed' = 'cleared';
       try { await this.redis.del(riskUnbindKey(userId)); }
       catch (err) { outcome = 'del_failed'; this.logger.warn(`unbind marker clear failed for userId=${userId} (admin clear): ${reason}`); }
       ```
    5. 若 `auditId !== null`：`try { await this.dataSource.query(UPDATE_SQL, [JSON.stringify({ ...detailBase, outcome }), auditId, userId]); } catch (err) { this.logger.warn(`unbind marker clear audit outcome update failed for userId=${userId} (outcome stays attempted): ${reason}`); }`；UPDATE 失败不翻错（仍 200）。
    6. 不删绑定行/不动 `risk:binding`/不 publish/不 set/不读开关/不事务包裹（保持先审计后 DEL 顺序；UPDATE 在 DEL 后，独立语句）。
  - 响应/控制器不变（仍 200 `{code:0,data:{ok:true}}`；缺 actor 401/userId 400 先于 IO）；无新协议/端点/审计动作/表结构/迁移。
  - 文档注明：`outcome` 三值语义（`attempted`=已写审计尝试清除但尚未回填/进程中断或 UPDATE 失败；`cleared`=DEL 成功；`del_failed`=DEL 抛错标记可能仍在）；重试若标记仍在会再写一条审计行；DEL 成功/失败与 UPDATE 仍非事务原子（崩溃窗口保留 attempted）；审计视图 detail 原样显示 JSON；旧 admin 静态页/旧 pod 不受影响（新增 detail 键向后兼容；旧 user-service 行无 outcome）。
- 测试：
  - `device-bindings.service.test.ts`：`makeDataSource` INSERT 返回 `{affectedRows:1, insertId:101}` 并支持 `failClearAuditUpdate`、可控 `insertResult`（缺 insertId/throw）；检查 query 序列 = `[INSERT, UPDATE]`、INSERT params detail `{previousDeviceId, readFailed, outcome:'attempted'}`、UPDATE params `[JSON detail outcome cleared/del_failed, 101, 'u1']` 与 SQL 全文；DEL 成功 ⇒ outcome `cleared`；DEL 抛错 ⇒ warn + 不抛 + UPDATE detail `del_failed`；UPDATE 抛错 ⇒ warn 不抛、审计仍 attempted、仍 200；无 insertId ⇒ warn、仍 DEL、不 UPDATE；INSERT 抛错 ⇒ 500/抛、零 DEL、零 UPDATE；无标记 no-op 零查询零 DEL；readFailed `previousDeviceId:null, readFailed:true, outcome:'cleared'`（或 del_failed）；`clearUnbindMarkerAfterRebind` 仍只 DEL 不审计/不 UPDATE。
  - `risk-admin.test.ts`：`FakeRiskAdminDb` INSERT 返回 `insertId`（nextActionId），识别 UPDATE SQL 并更新 `this.actions` 对应行 detail（可注入失败）；HTTP 面断言：成功 200 + 审计 detail 终态 `{previousDeviceId:'dev-old-0001', readFailed:false, outcome:'cleared'}` + INSERT 初始 detail attempted（若可观测）；DEL 失败 200 + detail `outcome:'del_failed'` + warn；UPDATE 失败 200 + detail 保持 attempted + warn；审计 INSERT 失败 500 零 DEL（既有）；readFailed 终态 outcome；无标记幂等零审计零 DEL 不变；迁移测试无变化（无新动作）。
  - `scripts/verify-admin-static.mjs`/`admin-players-probe.mjs`：若 UI 文案/静态未改，保持通过；可加静态闸针脚确保 `unbind_clear` 审计 detail 不破坏渲染（无需新断言，若加须具判别力）；文档同步 `docs/ops/emergency-playbook.md`、`docs/ops/first-deploy.md`、`docs/design.md` §5.1/§7.1/§7.2/§10.1、旧 account/session/risk spec 注记、`deviation-ledger.md`、slice-20（若仅 detail 字段，conformance 键集十键不变，无需改；文档注记即可）。

### 3.3 S3（孤儿只读对账权限/口径 + pending 侧车滚动）

#### 3.3.1 孤儿只读对账（按 D7=② + D8=① 展开）

- **权限（D7=② 推荐）**：
  - `packages/api-gateway/src/auth/admin-policy.ts`：新增 P 条目（置于 P8 之前，建议命名 P-w1 或顺延既有命名并在注释注明第十五批；位置在 P8 `if (method === 'GET') return true;` 之前、其他读条目旁）：
    ```ts
    // P-w1（第十五批）：GET /api/admin/wallet/reconcile/orphans[.csv] ⇒ super_admin | operator | finance
    // （ownerId/余额属敏感读面；viewer 403。精确路径，不做前缀通配；尾斜杠经 normalization 剥除。）
    if (
      method === 'GET' &&
      (p === '/api/admin/wallet/reconcile/orphans' || p === '/api/admin/wallet/reconcile/orphans.csv')
    ) {
      return allows('super_admin', 'operator', 'finance');
    }
    ```
    注意：P8 之后的 `P-ag` etc. 无关；确保在 P8 前（顺序敏感 F9）；后续 `P` 规则（POST/PUT 等）仍落 P9；大小写折叠由 `p` 处理；`/orphans/extra` 不命中 ⇒ 落 P8（读面任意角色——按既有未登记读路径语义；是否需反例登记）。
  - 测试 `admin-policy.test.ts`：新增角色矩阵（super_admin/operator/finance true；viewer false；.csv 同；大小写折叠 `/API/ADMIN/WALLET/RECONCILE/ORPHANS` operator true/viewer false；尾斜杠归一）；反例：`/api/admin/wallet/reconcile/orphans/extra` 落 P8（四角色 true，注释说明未登记读路径现状）或按现有语义断言；POST/PUT 落 P9（super_admin false）；裸 `/orphansx` 不命中本题（落 P8）；确保 P8 既有测试不破。
  - 管理 UI 门面（若 D7=②）：
    - `admin/index.html` 财务→对账孤儿区保持 DOM id（`#rec-orphans-fresh/btn/export-btn/counts/box`）；`admin/app.js` 新增 `canWalletRead()`? 现有 `canWalletWrite()` = super_admin|finance（不适用 operator/viewer）。新增门面 `canOrphanRead()`（`['super_admin','operator','finance'].includes(roleOf())`）或直接 `roleOf() !== 'viewer'`；`loadFinOrphans()` 对无权限角色（viewer）不发请求/显示「当前角色无权查看孤儿对账」并隐藏/禁用按钮；或保留区域但 403 提示。推荐：`const canOrphanRead = () => ['super_admin','operator','finance'].includes(roleOf());` 在 `loadFinance`/面板渲染/点击前守卫；按钮 `hidden = !canOrphanRead()`（或 disabled）；对 403 也走提示「当前角色无权查看孤儿对账」（防旧服务/权限变更）。静态闸/探针同步（VIEWS.finance 四角色都能进财务视图；探针可覆盖 viewer 时断言不请求/无按钮，或静态闸断言门面——按探针角色支持实现）。
    - `scripts/verify-admin-static.mjs` 更新精确断言（孤儿控件/`loadFinOrphans`/`orphansQuery`/门面/403 文案/`resetFinance`）；`admin-players-probe.mjs`/`admin-config-tabs-probe.mjs` 保持通过（若新增探针需运行报告）。
  - 网关 `gateway.controller.ts` 路由不变（转发 currency-service；`WALLET_ORPHANS_QUERY_KEYS` 不变）；`gateway.controller.test.ts` 如已有 P8 权限测试改写为 policy 角色断言（gateway controller 测试不测 policy？`admin-policy.test.ts` 测；确认）。
  - `tools/conformance/src/slices/slice-19-admin-rbac-audit.ts`：更新 orphan 路径权限矩阵/针脚（若现有 G 组仅列读路径，补 viewer 403 / operator/finance 200 断言；需 tsc/单测；真栈权威轮登记）；`scripts/verify-admin-static.mjs:48-49` 路径针脚保持。
  - 文档：`docs/design.md` §7.1/§7.2/§10.1（policy 面/端点权限）；`first-deploy.md` 孤儿段（P8 改 super_admin|operator|finance，viewer 不可见/403；只读不清理）；payment/currency docs 若涉及；`deviation-ledger.md`；旧 batch14 spec 注记。
- **面板/导出（D8=①）**：不改接口字段/查询参数/CSV 列/文件名/limit/includeFresh 语义；无自动刷新；无只读审计；只读不自动清理/不改钱包/不自动回滚资金。保留 `loadFinOrphans` 容忍 `{}`/缺字段；若 D7=② 仅加角色门面/403 提示；`resetFinance` 清空保持。
- **口径收尾/测试**：现有 `orphan-reconcile-admin.test.ts` 保持（SQL pinned/真 Nest/CSV/参数校验/无写语句/严格读）；若 D7=② 增加网关 policy 测试 + UI 静态闸/探针；无实体/SQL/响应变化。
- 若 D7=①：无 policy/UI 改动；仅文档注记「P8 任意已认证（含 viewer）与既有对账读面同面」。
- 若 D7=③：按用户指定角色与新增/复用 policy 条目实现（同步测试/文档/UI/slice-19）。

#### 3.3.2 pending 侧车滚动治理（按 D9 选择展开；推荐 ①+②）

- **① `freezePendingGrant` 有限重试**（若选）：
  - `packages/user-service/src/auth/registration-pending.ts`：
    - 常量（无配置键）：`export const FREEZE_PENDING_GRANT_RETRY_DELAYS_MS: readonly number[] = [100, 300];`（初始 1 发 + 最多 2 次重试 = 最多 3 次；仿 payment `retryLocalWrite` 先例；测试 fake timers 或注入 sleep）。
    - `freezePendingGrant`：仅对 `redis.eval` **抛错**重试（返回 0 = 值变更/无 TTL/主键过期，确定性 ⇒ 不重试，warn skipped 返回 `{frozen:false, storedValue: expectedValue}`）；每次重试前 `await sleep(delay)`（实现本地 `sleep` 纯 `setTimeout`，可 `vi.useFakeTimers` / `runAllTimersAsync`；或可选参数 `sleepFn: (ms)=>Promise<void>` 默认 setTimeout，供测试注入——不改生产调用签名兼容）；成功返回 1 ⇒ `{frozen:true, storedValue: expectedValue}`；全部失败 ⇒ warn `registration pending grant freeze failed after N attempts: ...`（保留旧文案前缀）并返回 `{frozen:false, storedValue: expectedValue}`（不阻断注册、用当前 grant）。
    - 幂等性：Lua 条件比较当前主键值 + PTTL>0 后写侧车同值；响应丢失重试安全；成功后再遇错误重试不会扩大 TTL（侧车 SET PX 用当前 pttl，只会略缩短；主键不变）；不改变 actionId/TTL/GET 不续期/不双发/不误释放码；不新增 Redis 键/配置键/协议。
    - `auth.service.ts` 不改调用/顺序；仅注释更新（失败重试次数/残余）。
  - 测试：
    - `registration-pending.test.ts`：fakeRedis eval 首次抛错、第二次成功 ⇒ 调用 2 次、返回 `{frozen:true, storedValue:expectedValue}`、warn 记录失败重试（若记录）；3 次全抛 ⇒ 调用 3 次、返回 `{frozen:false, expectedValue}`、warn 含 attempts/error；返回 0 ⇒ 只调用 1 次不重试 + warn skipped；fake timers/注入 sleep 验证延迟序列 `[0?,100,300]`（首试立即，重试前等 100/300；总时长约 400ms；不阻塞过长；断言测试不慢——注入 sleep 更佳）；Redis 正常成功 1 次；不改变主键/侧车值/TTL 断言。
    - `auth.service.test.ts`：freeze eval 首次抛错第二次成功 ⇒ 注册成功且侧车写入 grant；持续抛错 ⇒ 注册成功（不阻断）用当前 grant、warn、后续若配置变更 14002 残余语义不变；既有 15+ 用例保持（注意 eval 调用次数断言/顺序，新增重试会影响失败用例次数：旧的「freeze eval 抛错」用例现在会调用 3 次——须迁移断言保判别力，不得弱化「仍继续注册/侧车未写」）。
    - `registration-pending.redis-contract.test.ts`（opt-in，默认 skip）：保持/注明重试不涉及真 Redis（若选，可选补重试成功场景需真 Redis 故障注入困难；keep skip 登记）。
- **② 旧 pod 滚动升级守卫/排空/部署顺序**（若选）：
  - 不改代码键/协议；文档更新：
    - `docs/ops/first-deploy.md` pending 段：2 副本 RollingUpdate 窗口分析——旧 pod（batch14 前/旧版）不读侧车：同手机号重试落旧 pod 取当前配置 ⇒ `signupGrant` 变更时 14002；旧 pod 只删主键残留侧车至 TTL（mismatch 忽略）；旧 pod 可能把 legacy JSON/新值?（batch14 主键纯 UUID 旧 pod 兼容主键窗口已关）；建议部署避开 pending 窗口（600s TTL）或等待排空（滚动更新时先停止新注册/低峰；配置 `signupGrant` 变更窗口避开滚动；观察日志 `registration pending` / 14002）；清理/检测手段：日志搜索、Redis 扫描 `register:pending:*`（精确区分主键/侧车，前缀清理同时删两者安全）、`kubectl rollout status` 确认旧 ReplicaSet 归零、无自动版本检测；不接受长期旧 pod 混跑；回滚注意新 pod 写侧车旧 pod 忽略。
    - `docs/design.md` §7.2/§10.1、旧 spec 注记（agent-invite/batch12/13/14）、handoff/ledger。
  - 可检测手段（不改键/协议前提下）：仅文档（日志/Redis 精确键检查/rollout 状态）；不新增脚本/端点/键；若用户批准额外手段另行设计。
- **③ legacy JSON 主键归一化**（若选）：
  - `registration-pending.ts`：
    - 新增 Lua `NORMALIZE_LEGACY_PENDING_LUA`（2 keys：主键、侧车；ARGV: expectedLegacyJson, newMainUuid, sidecarJsonOrEmpty）：`local cur = redis.call('get', KEYS[1]); if cur ~= ARGV[1] then return 0 end; local ttl = redis.call('pttl', KEYS[1]); if ttl <= 0 then return 0 end; redis.call('set', KEYS[1], ARGV[2], 'PX', ttl); if ARGV[3] ~= '' then redis.call('set', KEYS[2], ARGV[3], 'PX', ttl); end; return 1`（有 grant ⇒ grant>=0? legacy `grant=0` 也可写侧车? 现有冻结仅 grant>0；归一化若 legacy 含 grant（包括 0）写侧车以保持原语义? grant=0 时侧车 0 会让后续 `pending.grant !== null` 直接用 0 而不重冻结；batch13 legacy JSON with grant 0? batch13 only froze grant? It froze `grant > 0`? Actually batch13 code froze any? Need check batch13: `if (grant > 0 && pending.grant === null)` likely same. Legacy JSON grant could be null or >0; treat non-null grant as snapshot and write sidecar preserving semantics. We'll define in plan after D9 decision.)
    - `acquirePendingRegistration`：解析为 legacy JSON（`raw` 非 UUID）且 userId/grant 合法 ⇒ 尝试该 Lua（仅 `redis Pick<get|set|eval?>` 当前类型是 `Pick<Redis,'get'|'set'>`——需要扩展为 `Pick<Redis,'get'|'set'|'eval'>`，会影响调用/测试 fake；或可选检测 `typeof redis.eval==='function'`？现有 `auth.service` redis 有 eval；单元测试 fakeRedis maybe has eval? registration-pending tests fake likely has eval? Need check; adding eval requirement to acquire is a signature change to tests. Or perform normalization without Lua using `getset`? No. We can cast `(redis as Pick<Redis,'eval'>).eval` only if present; better extend interface and update test fakes. This adds complexity. If chosen, plan details/migrate tests.
    - 结果：主键变纯 UUID + 侧车冻结快照；返回 `{userId, grant, storedValue: encodePendingUserId(userId)}`（后续 freeze? Since `grant !== null` (if legacy had grant) no freeze; if legacy grant null ⇒ sidecar none, still grant null; existing flow freezes later with expected main UUID. `storedValue` must be new UUID so clear/freeze expected matches new main value). If migration returns 0/throws ⇒ warn + return legacy `{userId, grant, storedValue: existing}`（保持旧行为）。
    - 旧 pod 兼容：主键变 UUID（batch12/13 均接受 UUID——batch13 parser 支持 UUID legacy；batch12 只认 UUID）；侧车被旧 pod 忽略；TTL 保留。
    - 失败语义：eval 抛错/0 ⇒ 仅 warn 不阻断注册；不改变 userId/TTL/GET 不续期/不双发/不误释放码；不新增 Redis 键（复用既有主键/侧车）。
  - 测试：`registration-pending.test.ts` legacy JSON 含 grant/null/0、归一化成功（主键 UUID、侧车快照、PTTL 保留模拟）、返回 storedValue 新 UUID、0（值变/无 TTL）/eval 抛错 fallback 旧值+warn、UUID 主键不触发归一化、脏值覆盖不触发；`auth.service.test.ts` legacy JSON 集成迁移（含 grant 直接复用无需冻结；grant null 后续 freeze 用新 UUID 期望并写侧车；旧 pod 兼容主键 UUID）；opt-in Redis 契约补归一化 Lua 真 Redis 断言（默认 skip）。
- **④ 仅文档登记**：无代码改动；在 design §7.2/§10.1、first-deploy、旧 spec、ledger 追加第十五批注记（残余与部署建议）。

---

## 4. 测试判据

### 4.1 S1（payment-service + protocol + admin 静态/监控）

- `refund-state.test.ts`：
  - pinned SQL：`REFUND_REJECT_CLAIM_SQL` 不变、`REFUND_REJECT_CLAIM_STRICT_SQL` 新全文、`REFUND_UNRECONCILED_STATS_SQL` 按 D4 新全文（含 `rejected_cas_miss` 若 B）；其它 SQL 全文不变；`isRefundUnknownMarker` 大小写/非串/null；`isRefundCasMissMarker` 保持。
  - D1 用例（见 §3.1.1）：unknown 无 confirm 409/15009 专门文案/行保持原态/零 claim/零 rb/计数不增；confirm true 正常驳回（rejected 或 rejecting 实际态）+ error/warn 日志；hook 预读后写 unknown/cas_miss marker 的 STRICT claim 原子拦截；非布尔 confirm 400；正常 pending/approved（无标记）与 approve 不变；既有 cas_miss 15009/预读失败/空目标/plainRow rb 路径保持；`unknown:` 行 72h 重放候选语义不变（rejected 后不再候选——既有测试）。
  - D3 用例（见 §3.1.2）：apply/review approve/reject/扫描循环三层（统计 SQL 失败/非法行）不抛/不阻断/日志上下文/下轮纠正；直接 `refreshRefundGauges()` 严格抛；既有精确 gauge 断言保持（按 D4 状态集）。
  - D4 用例（若 B/C）：`rejected_cas_miss` 计数（rejected+cas_miss 大小写计入；rejected 无标记/unknown/pending+ cas_miss/approved 不重复计入；清零）；`paymentRefundUnreconciled` 三态 help/系列；若 C 新 gauge/告警断言。
  - 日志无敏感（不含 password/secret/token/手机号）。
- `admin-pay.test.ts`：既有 reconcile/row/CSV/validation 用例保持；若 D1=② 确认 body 字段透传（controller 不剥离 confirmUnknownRisk；`refundReview` 调用 service 参数透传）；若 D1=③ 无服务端变化。
- `protocol`：`AdminPayRefundReviewRequest`（若 D1=②）类型/字段；`npm -C packages/protocol test` + `run build`/lint。
- 管理后台/静态闸：`node scripts/verify-admin-static.mjs`（精确断言 `confirmUnknownRisk`/unknown 警示/`reviewPayRefund` 传 row；不弱化既有）；`admin-players-probe.mjs`/`admin-config-tabs-probe.mjs` 保持通过（如新增退款探针须运行报告）。
- 监控（按 D4）：`node scripts/verify-monitoring.mjs` 通过并记录 checks；若 B：`ALERT_PREDICATES['PaymentRefundUnreconciled']` 含 `rejected_cas_miss`、规则 47/44 不变、YAML js-yaml 解析仍通过；若 C：规则 48/45 全部固化点同步 + grep 自证（历史注记保留 47/44）。`npm -C tools/conformance test`/`run lint`（切片注释/断言同步，真栈权威轮登记）。
- 文档同步：payment spec/design/design §7.7/first-deploy/handoff/ledger 按裁决追加「【2027-01-03 第十五批注记】」；运行 `node scripts/ledger-counts.mjs` 保持通过（不改 §0/§1.x 计数）。

### 4.2 S2（user-service + 静态闸/探针 + slice-20）

- `device-bindings.service.test.ts`：
  - `READ_UNBIND_MARKER_LUA` 文本与 eval 参数 pinned；`getUnbindMarker` 全分支（缺失/有值+TTL/ttl -1/0/-2/pttlOk=0/eval 抛错/malformed/非字符串）；`readFailed` 归属（eval 抛/非串/malformed ⇒ true；pttl 失败 ⇒ false）；`clearUnbindMarkerByAdmin` outcome 全分支（INSERT attempted → DEL → UPDATE cleared/del_failed；无标记 no-op 零查询零 DEL；readFailed 审计 + DEL + outcome；INSERT 失败抛/零 DEL/零 UPDATE；DEL 失败 warn 不抛 + outcome del_failed；UPDATE 失败 warn 不抛 + 审计保留 attempted；无 insertId warn 不 UPDATE 仍 DEL）；`clearUnbindMarkerAfterRebind` 首绑仍只 DEL 不审计；`checkOrBind` 既有全分支保持。
  - 既有 `risk-admin.test.ts` FakeRedis eval/pttl 迁移与 HTTP 面断言（见 §3.2.2）；迁移测试 `migration.test.ts` 动作注释不变（无新动作）；`npm -C packages/user-service test` / `run lint`。
- 静态闸/探针：`node scripts/verify-admin-static.mjs`、`node scripts/admin-players-probe.mjs`、`node scripts/admin-config-tabs-probe.mjs` 保持通过；slice-20 十键不变（detail 字段不涉及详情键集）；`npm -C tools/conformance test`/lint；真栈权威轮登记。
- 文档：`emergency-playbook.md`、`first-deploy.md`、`design.md` §5.1/§7.1/§7.2/§10.1、旧 spec 注记、`deviation-ledger.md`、本 spec/plan 追加「【2027-01-03 第十五批注记】」；滚动升级兼容矩阵/旧 admin 静态页说明。

### 4.3 S3（currency/user-service + gateway + admin 静态/探针）

- D7=②：`admin-policy.test.ts` P 条目角色矩阵/大小写/尾斜杠/前缀/方法反例；`gateway.controller.test.ts` 路由转发/query 白名单保持（权限在 policy）；`admin-policy` P8 既有测试保持；`orphan-reconcile-admin.test.ts` 保持全绿（SQL/真 Nest/CSV/校验/无写入）；管理静态闸/探针断言更新（角色门面/403 文案/按钮显隐/无权限不发请求；若探针角色支持）；`verify-admin-static.mjs`、`admin-players-probe.mjs`、`admin-config-tabs-probe.mjs` 通过；slice-19 权限/针脚同步（`npm -C tools/conformance test`/lint）；文档 first-deploy/design §7.1/§7.2/§10.1/ledger/旧 spec 注记。
- D7=①：不改 policy/UI；测试保持；文档登记。
- D9：
  - ①：`registration-pending.test.ts`/`auth.service.test.ts` 迁移+新增（重试次数/延迟/0 不重试/全失败不阻断/幂等；既有失败用例断言迁移保判别力）；`npm -C packages/user-service test`/lint；opt-in Redis 契约 skip 登记。
  - ②：文档更新（first-deploy/design/旧 spec/ledger/handoff）。
  - ③（若选）：`registration-pending.test.ts`/`auth.service.test.ts` legacy 归一化全分支 + opt-in 契约；lint/test。
  - ④：文档更新。
- 台账/计数：`node scripts/ledger-counts.mjs` 通过（保留历史追加注记）；`docs/design.md` §10.1 键表注记（无新键；若 D9=③仍为既有键形态变化说明）。

---

## 5. 错误处理、边界与显式残余

### S1

- **unknown 驳回（D1=②）**：
  - 未确认驳回 `unknown:` 行 ⇒ 409/15009 专门文案（预读判 + STRICT claim SQL 原子排除 `unknown:%`），行保持原态（status/last_error/active_slot/reviewed_* 不变）、零 claim/零 rb、`rejected` 计数不增、无 rejecting 无标记行；
  - `confirmUnknownRisk:true` ⇒ 走既有 claim（仍排除 `cas_miss:%`）+ inline `refund_rb`，成功 ⇒ rejected，rb 失败/未知 ⇒ rejecting + last_error；行 `last_error` 保留 `unknown:` 标记；管理员显式确认日志（不含敏感）；审计痕迹 = 行 `reviewed_by/reviewed_at/review_note` + `last_error` + 日志（**无新审计表/列/动作**；若需不可抵赖的确认字段须另立片/迁移，本批不做）；
  - 残余：确认后仍可能与并发渠道成功竞态（claim 成功→rb 期间 `sendRefund` 渠道成功/写 cas_miss——外部渠道成功与本地 claim 竞态无法本地关闭）；`unknown:` 重放 72h 内若行被确认驳回为 rejecting/rejected 则 `SELECT_APPROVED_UNKNOWN_SQL` 不再候选；`unknown:` 行确认驳回可能双付由管理员核渠道承担（runbook/UI 强警示）；`unknown:` 标记可能在预读后被覆盖（并发重放成功→refunded；STRICT claim 排除 unknown 后若标记已清除则按正常行处理后置校验在 claim 时读最新 last_error? 注意 claim SQL 条件 `last_error IS NULL OR (...)` 若被清除为 null 则允许 claim——标记清除意味着重放已得明确结果，语义合理；若变为 cas_miss 则两 SQL 均拦；登记竞态）；
  - 若用户选 D1=①：unknown 行无条件不可驳回（无确认字段），残余为核渠道后仍需人工 SQL/后续手柄；若选③：服务端无阻断，残余为依赖管理员纪律（文档/UI 提示）。
- **gauge 容错（D3=A）**：统计读失败/非法行仅影响 gauge 新鲜度，日志 error 含 context/原因（无敏感）；已提交退款结果/扫描后续循环不受影响；gauge 陈旧至下一次成功刷新（扫描周期 ≤60s 或下次 apply/review）；直接调用 `refreshRefundGauges()` 仍严格抛；多副本各进程 gauge 独立（既有 `max()` 口径）；不改变 gauge 语义/标签/help（除 D4 状态）。
- **发现性（D4）**：若 B：`rejected_cas_miss` 计入 `payment_refund_unreconciled` 并触发既有 `PaymentRefundUnreconciled`（for 10m critical）；`rejecting+cas_miss` 仍不在该 gauge（既有 `PaymentFundOpStalled` 覆盖 refund_rb 年龄）；`rejecting_no_marker` 由 `PaymentFundOpStalled` 覆盖；若 C：新告警规则 48/45 全量同步 + 真 promtool/真栈未跑登记；若 A：`rejected_cas_miss` 仅管理页筛选/runbook 可见（无主动告警，登记）。
- **人工对账（D2=A）**：无管理面人工终态处置手柄；runbook 只读 SQL + 核渠道 + 必要时人工 MySQL（登记）；不自动重退/不自动回滚渠道事实/不自动改本地状态；`approved+cas_miss`/无标记 approved/`rejected+cas_miss`/rejecting 滞留均按 runbook 人工核；`unknown:` 72h/退避表/cas_miss phase/计数不变；真 promtool/真栈未跑登记。

### S2

- **原子读取（D5=①）**：单段 Lua 消除两跳过期/覆盖竞态；`get` 异常/wrongtype/非字符串/畸形返回 ⇒ `getUnbindMarker` null（展示 fail-open）+ warn，`clear` 按 `readFailed=true` 审计并尝试 DEL（既有语义）；`pttl` 失败/-1/0 ⇒ deviceId + `remainingTtlMs:null`、`readFailed=false`、warn（pttlOk=0）；`pttl -2`（极窄）⇒ null；不改变无标记/读失败/fail-open 展示语义；旧 pod 两跳/新 pod Lua 并存期读结果同口径；`isUnbindBlocked` 热路径仍 get 不受影响；无新 Redis 键/协议/配置/DB。
- **清除审计（D6=①）**：detail `{previousDeviceId, readFailed, outcome}`；INSERT attempted（失败 500 零 DEL）→ DEL（失败 warn 仍 200，outcome del_failed；成功 outcome cleared）→ UPDATE detail by id（失败/缺 insertId warn，审计保留 attempted）；不改变表结构/动作值/控制器/响应 `200 {ok:true}`/幂等 no-op/缺标记不 404/不删绑行/不动 `risk:binding`/不 publish/不 set/不 revokeAll/不动开关；残余：审计→DEL→UPDATE 非原子（进程崩溃/DEL 后 UPDATE 失败保留 attempted；DEL 成功但 UPDATE 失败时审计只到 attempted；DEL 失败但 UPDATE 失败同为 attempted）、DEL 失败后重试若标记仍在会再写审计行（既有）、旧 user-service 写出的旧审计行无 outcome 字段（向后兼容）、审计视图 detail 增键原样显示；滚动升级旧 admin/旧 policy/旧 user-service 矩阵（旧 user-service 无新字段；新 admin 无变化；旧网关 P-r6 403、旧 user-service 404 已登记）；docs 登记。
- 不改 ban/unban/logout/改密踢线/`system.error.reason` 三值/throttle/unthrottle/dismiss/旧设备无 deviceId fail-open；不删绑行/不动令牌/不 revokeAll；无新协议/端点/审计动作/管理字段。

### S3

- **孤儿只读对账（D7/D8）**：只读无自动清理/无自动回滚；15 分钟时窗/`includeFresh`/`owner_type='user'`/limit 1..200/每类 truncated/严格读/CSV 合并/只 SELECT 不变；若 D7=② `GET /api/admin/wallet/reconcile/orphans[.csv]` 仅 `super_admin|operator|finance`（viewer 403；管理 UI 角色门面/提示与 policy 一致；直接 URL viewer 仍 403）；与既有 `GET /api/admin/wallet/reconcile`（P8）权限面不一致属本次明确裁决（文档注明；如未来统一另立）；`/orphans/extra` 等未登记路径落 P8 读面现状（不引入通配；测试注明）；若 D7=① 保持 P8（viewer 可读登记）；若 D8 变更加需用户批准；无真 DB/真栈登记。
- **pending（D9）**：
  - ① 冻结有限重试：仅异常重试（0 不重试）；固定短延迟（如 100/300ms，无新配置键）；最多 3 次；失败 warn 不阻断注册（用当前 grant，后续配置变更可能 14002 残余保持）；重试幂等（Lua 条件比较 + 同值写）；不改变 actionId/TTL/GET 不续期/不双发/不误释放码/主键/侧车格式；不新增 Redis 键/配置键/协议。
  - ② 旧 pod 滚动治理：仅文档（2 副本 RollingUpdate 风险窗口/部署避开 pending 窗口或排空/配置变更避开滚动/旧 pod 不读侧车 14002/旧 pod 删主键残留侧车 TTL/无自动版本检测/rollout 与 Redis 精确键检查/回滚注意）；不改 manifests/键/协议/脚本（除非用户另批）；无真 Redis/真栈登记。
  - ③ legacy 归一化（若选）：主键纯 UUID + 有 grant 写侧车、保留剩余 PTTL（SET PX pttl 极小误差）、失败 0/异常 warn 沿用 legacy（不阻断）；旧 pod 兼容（UUID 合法）；不改变 TTL/GET 不续期/actionId/不双发/不误释放码；不新增键；UUID 主键不触发；脏值/侧车 mismatch 语义不变（既有）；无真 Redis 登记。
  - ④ 仅文档：残余全部登记。
- 文档注记统一「【2027-01-03 第十五批注记】」，保留历史正文；不改 §0/§1.x ledger 计数；真环境边界登记。

---

## 6. 风险与验证

- 验证命令（无 pnpm/Docker/Redis/MySQL/promtool/真浏览器边界：用 `npm -C <pkg> test` / `npm -C <pkg> run lint`；opt-in Redis 契约 skip；不跑真栈 conformance/promtool/浏览器）：
  - 定向（实现期）：`npm -C packages/payment-service test -- test/refund-state.test.ts test/admin-pay.test.ts`、`npm -C packages/protocol test`/`build`、`npm -C packages/user-service test -- test/device-bindings.service.test.ts test/risk-admin.test.ts test/registration-pending.test.ts test/auth.service.test.ts`、`npm -C packages/api-gateway test -- test/admin-policy.test.ts test/gateway.controller.test.ts`、`npm -C packages/currency-service test -- test/orphan-reconcile-admin.test.ts`、`npm -C tools/conformance test`、`node scripts/verify-admin-static.mjs`、`node scripts/admin-players-probe.mjs`、`node scripts/verify-monitoring.mjs`、`node scripts/ledger-counts.mjs`。
  - 全量（收尾）：protocol、user-service、api-gateway、apps/client、config-service、shared、payment-service、room-service、robot-service、currency-service、tools/conformance、game-service、alert-relay、test-utils 的 test/lint；`node scripts/verify-admin-static.mjs`、`admin-players-probe.mjs`、`admin-config-tabs-probe.mjs`、`verify-monitoring.mjs`（记录 checks）、`verify-k8s-manifests.mjs`、`ledger-counts.mjs`；`node -e` js-yaml 校验 `ftl-alerts.yml`。
  - 记录各包测试文件/用例数/结果、lint、skip、alert-relay 既有 CRLF 环境失败是否仍在、grep 规则计数自证（若 D4=C 48/45，否则 47/44）、工作区干净。
- 风险：
  - D1 若改 protocol/UI，需同步类型/网关透传/静态闸/探针/文档，不得改变正常驳回；预读与 claim 双守卫需测试 race；确认日志/审计无敏感；
  - D4 若改 gauge 状态/告警规则计数，需全仓固化点 grep 自证，YAML 长 scalar 用 js-yaml 解析校验；`07-payment.json` JSON 合法性；
  - D6 审计 UPDATE 依赖 INSERT 返回 insertId（真实 MySQL 有；假件需模拟；缺失 warn 不阻断）；不得改变先审计后 DEL 顺序与无标记 no-op；
  - D7 policy 条目顺序（必须 P8 前）与反例；UI 角色门面与 policy 一致；probe 角色支持限制不做假绿；
  - D9 重试延迟使测试变慢（用 fake timers/注入 sleep）；legacy 归一化 Lua 结果解析/回退语义；opt-in 契约 skip；
  - 既有断言不得弱化；`admin-players-probe`/`admin-config-tabs-probe`/静态闸需全绿；真实环境未跑登记。
- 提交纪律：每任务先红测 → 跑红 → 最小实现 → 跑绿 → 单独 commit，尾行 `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`；不推送/不部署/不打 tag/不合并 master。

---

## 7. 涉及文件（按推荐方案；备选方案按决策追加）

- **S1**：`packages/protocol/src/payment.ts`（若 D1=② 新类型/字段）、`packages/payment-service/src/refund/refund.service.ts`、`packages/payment-service/src/metrics/payment.metrics.ts`（若 D4=B/C）、`packages/payment-service/test/refund-state.test.ts`、`test/admin-pay.test.ts`（如需）、`packages/api-gateway/src/gateway/gateway.controller.ts`（若需 body 透传测试/无改动）、`packages/api-gateway/test/gateway.controller.test.ts`（如需）、`admin/index.html`、`admin/app.js`、`scripts/verify-admin-static.mjs`、`scripts/admin-players-probe.mjs`（如需）、`deploy/monitoring/prometheus/rules/ftl-alerts.yml`（若 D4=B/C）、`scripts/verify-monitoring.mjs`、`tools/conformance/src/slices/slice-16-monitoring.ts`/`slice-18-gold-room.ts`/`slice-24-ads-relief.ts`（若 D4）、`deploy/monitoring/grafana/dashboards/07-payment.json`（若 D4）、`docs/superpowers/specs/2026-10-05-payment-spec.md`/`2026-10-05-payment-design.md`、`docs/design.md` §7.7、`docs/ops/first-deploy.md`、`docs/ops/emergency-playbook.md`、`docs/superpowers/plans/2026-10-05-post-payment-handoff.md`、`deviation-ledger.md`、旧 batch12/13/14 spec/plan 注记。
- **S2**：`packages/user-service/src/risk/device-bindings.service.ts`、`packages/user-service/test/device-bindings.service.test.ts`、`risk-admin.test.ts`、`packages/user-service/src/risk/admin-risk.service.ts`/`admin-risk.controller.ts`（仅注释/无响应变化，如需要）、`admin/app.js`（如需注释/静态同步）、`scripts/verify-admin-static.mjs`/`scripts/admin-players-probe.mjs`（保持/如需同步）、`docs/ops/emergency-playbook.md`、`docs/ops/first-deploy.md`、`docs/design.md` §5.1/§7.1/§7.2/§10.1、旧 account/session/risk spec 注记、`deviation-ledger.md`、`tools/conformance/src/slices/slice-20-risk-control.ts`（如仅 detail/读取语义无详情键变化则注记）。
- **S3**：`packages/api-gateway/src/auth/admin-policy.ts`（若 D7=②）、`packages/api-gateway/test/admin-policy.test.ts`、`gateway.controller.test.ts`（如涉及）、`packages/currency-service/src/reconcile/reconcile.service.ts`/`orphan-reconcile.sql.ts`/`admin/admin-finance.controller.ts`（如权限/口径无变化则仅测试/文档；若 D8 变更加项）、`packages/currency-service/test/orphan-reconcile-admin.test.ts`、`admin/index.html`/`admin/app.js`（若 D7=② 角色门面）、`scripts/verify-admin-static.mjs`/`scripts/admin-players-probe.mjs`（若 D7）、`tools/conformance/src/slices/slice-19-admin-rbac-audit.ts`（若 D7）、`packages/user-service/src/auth/registration-pending.ts`、`auth.service.ts`（注释/若 D9=③ 接入）、`packages/user-service/test/registration-pending.test.ts`、`auth.service.test.ts`、`registration-pending.redis-contract.test.ts`、`docs/design.md` §7.1/§7.2/§10.1、`docs/ops/first-deploy.md`、`docs/superpowers/specs/2026-11-03-agent-invite-required-single-use-design.md`、`2027-01-01-batch12-...-design.md`/plan、`2027-01-02-batch13-...-design.md`/plan、`2027-01-02-batch14-...-design.md`/plan、`deviation-ledger.md`。

---

## 8. 审查记录

### 设计对抗审查（2027-01-03，独立 reviewer，审查对象待填）

待独立子代理审查后回填（阻断/高/中/低与处置）。

### 代码审查记录

待实现后回填。
