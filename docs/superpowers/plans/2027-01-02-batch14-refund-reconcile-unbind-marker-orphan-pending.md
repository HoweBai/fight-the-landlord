# 第十四批（非增长）实现计划：S1 退款对账读口/筛选/守卫/滞留告警 · S2 解绑标记手柄 · S3 孤儿只读对账与 pending 侧车

> 对应 spec：`docs/superpowers/specs/2027-01-02-batch14-refund-reconcile-unbind-marker-orphan-pending-design.md`（设计对抗审查与用户裁决 D1–D8 见该 spec §2.2/§8）。
> 基线：`dev` = `33462da`（spec 提交 `3ae4ffc`/`3fdf14a`/`13d02ad` 落在其上）。流程：`docs/dev-process.md`（TDD：红 → 绿 → 独立 commit）。
> **用户 2027-01-02 裁决**：
> - D1+D7：暴露 `lastError`/`channelRefundNo` + `reconcile=cas_miss|unknown|stalled_approved` 筛选（推翻 U10）。
> - D2：驳回原子拒绝 + 15009（预读目标 + claim SQL 排除 cas_miss；行保持原态；unknown 维持既有+残余登记）。
> - D3：新增 `payment_refund_unreconciled{state}` gauge + `PaymentRefundUnreconciled` 告警（规则 46 条=43 类 → **47 条=44 类**）。
> - D4：解绑标记展示 + `DELETE .../device-unbind-marker`（P-r6）+ 审计动作 `unbind_clear`。
> - D5：管理面孤儿只读列表/导出 `GET /api/admin/wallet/reconcile/orphans[.csv]`。
> - D6：新增侧车 Redis 键 `register:pending:grant:{hash}`，主键新写入回纯 UUID。
> 无 pnpm/Docker/Redis：用 `npm -C <pkg> test` / `npm -C <pkg> run lint`；opt-in Redis 契约 skip；不跑真栈 conformance/promtool/浏览器。
> 每 commit 尾行：`Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。不推送/不部署/不打 tag/不合并 master。

## Global Constraints

- 不新增配置键、协议错误码、DB 迁移、新 RPC、pub/sub 频道、成长类功能；已拍板项仅限：S1 `reconcile` 查询参数/`lastError`/`channelRefundNo` 协议字段/新 gauge+告警 + 规则计数 47/44 同步、S2 新管理端点/P-r6/审计动作 `unbind_clear`、S3 新只读端点（复用 currency-service 同库）+ 新 Redis 侧车键 `register:pending:grant:{hash}`。
- 不改资金算法/渠道协议/退款状态机/钱包；不自动重退、不自动回滚外部渠道事实、不自动改本地终态；不改 `unknown:` 72h/退避表/`REFUND_CHANNEL_LAST_ERROR_SQL`/`REFUND_ROLLBACK_LAST_ERROR_SQL`/`SELECT_REJECTING_SQL` 全文（仅 `SELECT_REFUND_STATUS_SQL` 增 `last_error`、`REFUND_REJECT_CLAIM_SQL` 增删除条件、`SELECT_REFUND_TARGET_SQL` 已含 last_error 不变）；不自动清理孤儿/不自动回滚资金。
- 不改既有 ban/unban/logout/改密踢线语义与 `system.error.reason` 三值；不改 `throttle/unthrottle/dismiss`；旧设备无 deviceId fail-open；清除手柄只 DEL `risk:unbind:{userId}`；sc-20 详情键集兼容。
- 不改 admin/客户端/conformance 被测实现除已裁决同步点（S1 admin/静态闸/探针/切片；S2 admin/静态闸/探针/slice-20；S3 admin/静态闸/探针/slice-19）；不改 `client`/`game-service`/`room-service`/`robot-service` 行为。
- 不弱化既有断言；精确 payload/`socketUsers`/SQL 断言随实现迁移并保留判别力；每任务完成勾选本计划并单独 commit。
- `ftl-alerts.yml` 修改后必须通过 `js-yaml` 解析（verify-monitoring 增加解析断言）；规则计数 47 条 = 44 类全仓固化点 grep 自证。

---

## S1：退款对账读口 + 筛选 + 驳回守卫 + 滞留告警

### Task 1（S1a）：管理退款读口暴露 `lastError`/`channelRefundNo` + `reconcile` 筛选

- **Files**：`packages/protocol/src/payment.ts`、`packages/protocol/src/payment.test.ts`（如需）、`packages/payment-service/src/admin/admin-pay.controller.ts`、`packages/payment-service/test/admin-pay.test.ts`、`packages/api-gateway/src/gateway/gateway.controller.ts`、`packages/api-gateway/test/gateway.controller.test.ts`、`admin/index.html`、`admin/app.js`、`scripts/verify-admin-static.mjs`。
- **Interfaces**：
  - `AdminPayRefundRow` 增 `lastError: string | null; channelRefundNo: string | null;`；`AdminPayRefundsQuery` 增 `reconcile?: 'cas_miss' | 'unknown' | 'stalled_approved'`。
  - `admin-pay.controller.ts`：
    - `ADMIN_REFUNDS_SELECT_BASE` = ``'SELECT `refund_no`, `order_no`, `user_id`, `coins`, `status`, `reason`, `reviewed_by`, `reviewed_at`, `refunded_at`, `created_at`, `last_error`, `channel_refund_no` FROM `payment_refunds`'``
    - `ADMIN_REFUNDS_CSV_HEADER` 末尾追加 `'last_error', 'channel_refund_no'`（10→12）。
    - `toRefundRow` 增 `lastError: toNullableString(row['last_error'])`, `channelRefundNo: toNullableString(row['channel_refund_no'])`；CSV 行追加两值。
    - `ADMIN_PAY_REFUNDS_QUERY_KEYS = ['status','userId','reconcile']`；`export const ADMIN_PAY_REFUND_RECONCILE_VALUES = ['cas_miss','unknown','stalled_approved'] as const;`；`RECONCILE_MESSAGE = 'reconcile 非法：须为 cas_miss|unknown|stalled_approved'`；`refundFilters` 解析/校验（非法 400 借 10001，字符串）并按 `status → userId → reconcile` 拼条件：
      - `cas_miss`: `` `last_error` LIKE ? `` param `'cas_miss:%'`
      - `unknown`: `` `last_error` LIKE ? `` param `'unknown:%'`
      - `stalled_approved`: `` (`status` = 'approved' AND `last_error` IS NULL AND `reviewed_at` < NOW(3) - INTERVAL 20 MINUTE) ``
  - gateway `PAY_REFUNDS_QUERY_KEYS = ['status','userId','reconcile'] as const`（CSV 经 WITHOUT_PAGING 派生自动同含）。
  - admin：`index.html` 退款过滤栏加 `select#rf-reconcile`（全部 / cas_miss / unknown / 无标记滞留 stalled_approved），表头加「错误摘要」「渠道退款单号」两列；`app.js` `payRefunds.filter` 增 `reconcile:''`；`payRefundsSearch` 读 `#rf-reconcile`；`payListQuery` 加 `if (filter.reconcile) p.set('reconcile', filter.reconcile)`；`rf-reset-btn` 与 `resetPayRefunds`（`:8859`/`:8873`）清空 `#rf-reconcile`；`buildPayRefundRow` 在该 10 个既有 `textCell/timeCell` 后（操作列前）加 `textCell(row.lastError ?? '—')`, `textCell(row.channelRefundNo ?? '—')`；头注/列数注释更新。
- **TDD 步骤**：
  1. 写失败测试：
     - `admin-pay.test.ts`：FakeAdminDb 的 `ADMIN_REFUNDS_SELECT_BASE*` 分支实现 status/userId/reconcile 真实过滤；`refundRow` 增 `last_error?: string|null`, `channel_refund_no?: string|null` 默认 null；pinned `ADMIN_REFUNDS_SELECT_BASE` 新全文；`ADMIN_REFUNDS_CSV_HEADER` 12 列；列表/详情行投影恰 12 键；CSV 表头 `refund_no,...,created_at,last_error,channel_refund_no`；含值/空值/公式注入/长文本断言；`reconcile` 三值各自 SQL+参数、组合 `status+userId+reconcile`、非法值（`bad`/数字/数组）400 文案、CSV 同过滤同校验、未知键 400；`ADMIN_PAY_REFUND_RECONCILE_VALUES` pinned。
     - `gateway.controller.test.ts`：refunds 转发带 `reconcile` 与 CSV 同；未知键 400；`PAY_REFUNDS_QUERY_KEYS` 顺序/白名单断言。
     - `protocol` 类型字面量（若补 `payment.test.ts` 编译期/键集测试）。
  2. 跑 `npm -C packages/payment-service test -- test/admin-pay.test.ts`、`npm -C packages/api-gateway test -- test/gateway.controller.test.ts` 确认红。
  3. 实现 D1/D7；更新 admin UI/静态闸（`verify-admin-static.mjs` 精确断言：`#rf-reconcile` 选项、`payListQuery` 含 reconcile、`pay-refunds-view` 表头两列、`buildPayRefundRow` 平衡块含两处 `textCell(row.lastError`/`textCell(row.channelRefundNo` 与 `?? '—'`）。
  4. 跑绿 + `npm -C packages/payment-service run lint`、`npm -C packages/api-gateway run lint`、`npm -C packages/protocol test`/`run build`/lint、`node scripts/verify-admin-static.mjs`。
  5. 提交：`feat(payment): 管理退款读口暴露对账字段并支持 reconcile 筛选（S1）`。

### Task 2（S1b）：驳回守卫原子化（预读 + claim SQL + 15009 专门文案）

- **Files**：`packages/payment-service/src/refund/refund.service.ts`、`packages/payment-service/test/refund-state.test.ts`。
- **Interfaces**：
  - `export function isRefundCasMissMarker(lastError: string | null): boolean`（`lastError !== null && lastError.toLowerCase().startsWith(REFUND_CAS_MISS_MARKER)`）。
  - `REFUND_REJECT_CLAIM_SQL` 新全文：`"UPDATE \`payment_refunds\` SET \`status\`='rejecting', \`reviewed_by\`=?, \`reviewed_at\`=NOW(3), \`review_note\`=? WHERE \`refund_no\`=? AND \`status\` IN ('pending','approved') AND (\`last_error\` IS NULL OR \`last_error\` NOT LIKE 'cas_miss:%')"`
  - `SELECT_REFUND_STATUS_SQL = 'SELECT \`status\`, \`last_error\` FROM \`payment_refunds\` WHERE \`refund_no\` = ?'`
  - `stateConflict(refundNo, action)` 读 `status,last_error`；reject 且 current ∈ pending|approved 且 `isRefundCasMissMarker(lastError)` ⇒ message `退款单 ${refundNo} 命中 cas_miss 对账线索（渠道退款可能已成功），禁止驳回并跳过自动 refund_rb——需人工对账（当前状态 ${current}）`（15009）；否则原文案。
  - `review('reject')`：先 `SELECT_REFUND_TARGET_SQL` 预读（读异常记 error + 上抛、未 claim、零 rb；空 ⇒ `stateConflict` 15009）→ `REFUND_REJECT_CLAIM_SQL`（affected≠1 ⇒ `stateConflict` 15009）→ `rejected` 计数 +1 → 按预读 `last_error` 命中 cas_miss 跳过 rb（防御性，记 error 含 `跳过自动 refund_rb`）否则 `applyRollback(target,{countRetry:false})` → `readStatus` + `refreshRefundGauges` + 返回。
  - 类头注释更新（预读/claim SQL/15009/unknown 残余）。
- **TDD 步骤**：
  1. 写失败测试（`refund-state.test.ts`）：
     - Fake DB：`REFUND_REJECT_CLAIM_SQL` 新守卫（`last_error.toLowerCase().startsWith('cas_miss:')` ⇒ 0）；`SELECT_REFUND_STATUS_SQL` 返回 `last_error`；新增 `beforeRejectClaim?: (row) => void` hook（在 claim 守卫判断前调用）模拟预读后并发写入 marker。
     - pinned SQL 新全文（claim/status）；`isRefundCasMissMarker` 大小写断言。
     - 新/迁移用例：
       - `approved+cas_miss` / `pending+cas_miss` 驳回 ⇒ 15009 专门文案、行保持原态、active_slot 不变、last_error 不变、apply 零调用、`rejected` 计数不增；
       - 预读后 marker 写入（hook 设 `row.last_error='cas_miss: ...'`）⇒ claim 0 行、15009 专门文案、行保持 approved、零 rb、无 rejecting；
       - 预读失败（`injectSqlFailure(SELECT_REFUND_TARGET_SQL, err, Infinity)`）⇒ 查询记录无 `REFUND_REJECT_CLAIM_SQL`、行保持 approved/pending、零 apply、抛原错、无 `cas_miss:` 写入、`rollbackRecovery()` 0；预读空 ⇒ 15009；
       - 正常 pending/approved（无标记）驳回 ⇒ rejected（既有用例迁移）；plainRow rb 失败/成功路径保留；查无/cas_miss 重复写守卫/M3 等保持；
       - 日志无敏感。
  2. 跑定向红。
  3. 实现；跑绿 + lint。
  4. 提交：`fix(payment): 驳回守卫预读并原子拒绝 cas_miss 行（S1）`。

### Task 3（S1c）：新 gauge `payment_refund_unreconciled`

- **Files**：`packages/payment-service/src/metrics/payment.metrics.ts`、`packages/payment-service/src/refund/refund.service.ts`、`packages/payment-service/test/refund-state.test.ts`（+ 如 `scan.test.ts` 受影响）。
- **Interfaces**：
  - `payment.metrics.ts` 导出 `paymentRefundUnreconciled = createGauge('payment_refund_unreconciled', '...', ['state'])`（help 含 `approved_cas_miss`/`approved_no_marker`/20m），头注 §2.6 清单 10→11（注明看板两枚 recharge 计数不变）。
  - `REFUND_UNRECONCILED_STATS_SQL = "SELECT COALESCE(SUM(CASE WHEN \`status\` = 'approved' AND \`last_error\` LIKE 'cas_miss:%' THEN 1 ELSE 0 END), 0) AS \`approved_cas_miss\`, COALESCE(SUM(CASE WHEN \`status\` = 'approved' AND \`last_error\` IS NULL AND \`reviewed_at\` < NOW(3) - INTERVAL 20 MINUTE THEN 1 ELSE 0 END), 0) AS \`approved_no_marker\` FROM \`payment_refunds\` WHERE \`status\` = 'approved'"`。
  - `refreshRefundGauges()` 追加该查询（恰 1 行/安全整数严格读；设置两 label 值含 0；异常抛）。
- **TDD 步骤**：
  1. Fake DB 增 `REFUND_UNRECONCILED_STATS_SQL` 分支按行计算两计数；写测试：pinned SQL；`refreshRefundGauges` 在 `approved+cas_miss` 行/无标记 approved 超 20min 行/新 approved（reviewed_at 近）/rejecting/refunded 混合下两 gauge 值精确；`approved+unknown:` 不计入 no_marker/approved_cas_miss；刷新后清零；gauge 注册名/help 断言；既有 fundop gauge 不受影响。
  2. 跑定向红 → 实现 → 绿 + `npm -C packages/payment-service run lint`。
  3. 提交：`feat(payment): 新增退款滞留待对账 gauge（S1）`。

### Task 4（S1d）：新告警 `PaymentRefundUnreconciled` + 规则计数 47/44 + 监控闸/切片/看板/文档

- **Files**：`deploy/monitoring/prometheus/rules/ftl-alerts.yml`、`scripts/verify-monitoring.mjs`、`tools/conformance/src/slices/slice-16-monitoring.ts`、`slice-18-gold-room.ts`、`slice-24-ads-relief.ts`、`deploy/monitoring/grafana/dashboards/07-payment.json`、`docs/superpowers/specs/2026-10-05-payment-spec.md`、`2026-10-05-payment-design.md`、`docs/design.md` §7.7、`docs/ops/first-deploy.md`、`docs/superpowers/plans/2026-10-05-post-payment-handoff.md`、`docs/superpowers/plans/deviation-ledger.md`。
- **Interfaces（文案定稿）**：
  - `ftl-alerts.yml`：头注 `**47 条**`、`47 条 = 44 类`、来源列表 `+ 第十四批退款滞留对账`；`PaymentRefundCasMiss` summary/runbook 更新（管理页显示 `lastError`/`channelRefundNo` + reconcile 筛选；`cas_miss` 行驳回被 15009 拒绝、行保持原态；保留 `refund_no`/`channel_refund_no`/`currency_ops`/`不自动重退`/`不自动回滚渠道事实`/`refund_rb`/`PaymentFundOpStalled`/`phase=cas_write`/`phase=read_status`/`INTERVAL 20 MINUTE`/`不自动重放无标记 approved`；旧「管理页驳回对 cas_miss 行已跳过自动 refund_rb」改为新行为措辞）；新增 `PaymentRefundUnreconciled`（spec §3.1.3 定稿：expr `max(payment_refund_unreconciled{state=~"approved_cas_miss|approved_no_marker"}) > 0`、`for: 10m`、severity critical、无 game_type、summary/runbook 含两段 SQL/管理页/reconcile/currency_ops/不自动重退/不自动回滚渠道事实/不自动改本地状态/15009/PaymentFundOpStalled/不自动重放）。
  - `verify-monitoring.mjs`：import/createRequire `js-yaml` 解析 `ftl-alerts.yml`（合法对象/47 规则）；`EXPECTED_ALERTS` + `PaymentRefundUnreconciled`、头注 47/44、`ALERT_PREDICATES` 新谓词、`GLOBAL_ALERTS` 增、结构断言数组增、新告警专项（severity/for 10m/无 game_type/runbook 关键词）、`PaymentRefundCasMiss` needles 更新（`不显示 last_error` → 新文案包含 `lastError`/`channelRefundNo`/`15009` 等，保留既有不自动重退等）；记录 checks（预期 345+新增，实测为准）。
  - 切片：slice-16 `EXPECTED_RULES` 增名 + 注释 47/44；slice-18 `:25`、`:1634`（47 + `+ 1 退款滞留对账（第十四批）`）、新增名在场断言；slice-24 `:26/:176/:691/:728/:731` 47 + 分解/诊断。
  - dashboard `07-payment.json` 新增第 7 面板（expr `max by (state) (payment_refund_unreconciled)`，标题含 `退款滞留待对账`/`PaymentRefundUnreconciled`/`20m`）。
  - 文档注记：payment spec §2.6（指标 10→11：`payment_refund_unreconciled{state}`，告警 6→7：`PaymentRefundUnreconciled`，规则 47 条 = 44 类，管理面 U10 修订，驳回 15009，拒绝旧「rejecting」措辞）；payment-design 行 37/344-345/375；design §7.7；first-deploy 告警清单（新增第十四批段 47 条=44 类 + `PaymentRefundUnreconciled`）+ 退款审批已知形态（管理页两列+reconcile 筛选/15009/新告警/无标记 SQL）；handoff；ledger 追加第十四批段。
- **TDD 步骤 / 验证**：
  1. 先改 `verify-monitoring.mjs` 断言（新计数/谓词/js-yaml）与切片测试期望 → 跑 `node scripts/verify-monitoring.mjs` 确认红（规则缺失/计数 46 不符）。
  2. 改 YAML/切片/看板/文档 → 跑 `node scripts/verify-monitoring.mjs` 通过并记录 checks；`node -e` js-yaml 复核；`npm -C tools/conformance test`/`run lint`；`grep -rn "46 条\|43 类" scripts tools/conformance/src docs deploy/monitoring` 自证现行计数全为 47/44（历史注记保留）。
  3. 提交：`docs(payment): 新增退款滞留对账告警并同步 47 条规则计数（S1）`。

---

## S2：设备解绑标记管理手柄

### Task 5（S2a）：user-service 标记读取/管理清除/详情聚合/审计

- **Files**：`packages/user-service/src/risk/device-bindings.service.ts`、`admin-risk.controller.ts`、`admin-risk.service.ts`、`migrations/1790000000000-RiskControl.ts`（注释）、`packages/user-service/test/device-bindings.service.test.ts`、`risk-admin.test.ts`、`migration.test.ts`。
- **Interfaces**：
  - `DeviceBindingsService`：私有 `clearUnbindMarker` 更名 `clearUnbindMarkerAfterRebind`（`checkOrBind` 调用同步，best-effort DEL 失败 warn，不写审计）；新增导出 `DEVICE_UNBIND_MARKER_CLEAR_AUDIT_INSERT_SQL = "INSERT INTO risk_actions (user_id, action, actor, reason, review_id, detail) VALUES (?, 'unbind_clear', ?, NULL, NULL, ?)"`；`getUnbindMarker(userId): Promise<{deviceId:string; remainingTtlMs:number|null}|null>`（get 失败 warn null；get null⇒null；get 值→pttl：>0 数值、-2⇒null、其余/异常⇒null）；内部 `readUnbindMarker` 返回 `{existing, readFailed}`；`clearUnbindMarkerByAdmin(userId, actor)`：`!readFailed && existing===null` ⇒ no-op 返回；否则先审计（`detail=JSON.stringify({previousDeviceId: existing?.deviceId ?? null, readFailed})`；审计抛错直接上抛、不 DEL）再 `try del(riskUnbindKey(userId)) catch warn`。
  - `AdminRiskController` 新增 `@Delete('users/:userId/device-unbind-marker')`（userId 1..36 先于 IO，actor `adminActorOf`，调用 `clearUnbindMarkerByAdmin`，返回 `{code:ErrCode.OK,data:{ok:true}}`）。
  - `AdminRiskService` `RiskUserDetail` 增 `unbindMarker: { deviceId: string; remainingTtlMs: number | null } | null;`；`getUserDetail` 返回 `deviceBindings.getUnbindMarker(userId)`。
  - 迁移注释 `-- auto_throttle|...|device_unbind|unbind_clear|password_reset`（顺序按实际注释末尾追加；`test/migration.test.ts` 断言同步；存量库注释不回溯登记文档）。
- **TDD 步骤**：
  1. 测试（`device-bindings.service.test.ts`）：fakeRedis 补 `pttl`；`getUnbindMarker` 全分支（无/有+ttl/ttl -1,0,-2/pttl 抛/get 抛）；`clearUnbindMarkerByAdmin` 全分支（有标记审计+DEL 顺序、无标记 no-op、readFailed 审计+DEL、DEL 抛 warn 仍审计、审计抛不 DEL、重复幂等）；`clearUnbindMarkerAfterRebind` 首绑仍只 DEL 不审计；既有 checkOrBind/unbind 保持。
  2. `risk-admin.test.ts`：FakeRedis `pttl`/`failPttl`/`failGet`；FakeRiskAdminDb 识别新审计 SQL；GET 详情 `unbindMarker` 三态（有/无/pttl null/故障 null）含 binding 并存；DELETE 新端点 HTTP 面：200/审计行 detail/actor/DEL 参数/不删绑定行/不动 `risk:binding`/不 publish/不 set；无标记幂等 200 零 DEL 零审计；DEL 失败 200+warn+审计；审计失败 500 零 DEL；缺 actor 401；userId 超长 400 零查询；迁移测试断言新注释。
  3. 跑红 → 实现 → 跑绿 + `npm -C packages/user-service run lint`。
  4. 提交：`feat(user): 设备解绑标记详情展示与管理清除审计手柄（S2）`。

### Task 6（S2b）：api-gateway 转发与 P-r6 + conformance slice-20 同步

- **Files**：`packages/api-gateway/src/gateway/gateway.controller.ts`、`packages/api-gateway/src/auth/admin-policy.ts`、`packages/api-gateway/test/admin-policy.test.ts`、`gateway.controller.test.ts`、`tools/conformance/src/slices/slice-20-risk-control.ts`。
- **Interfaces**：
  - gateway controller 增 `@Delete('admin/risk/users/:userId/device-unbind-marker')` 转发 user-service（编码 userId、null body、headersOf）。
  - policy 增 P-r6（P9 之前）：`method==='DELETE' && /^\/api\/admin\/risk\/users\/[^/]+\/device-unbind-marker$/.test(p)` ⇒ `allows('super_admin','operator')`。
  - slice-20：`RiskUserDetail` 接口补 `binding`/`unbindMarker`（或按实际响应）；键集十键加 `'unbindMarker'`，文案「恰十」/注释/版本注记更新。
- **TDD 步骤**：
  1. `admin-policy.test.ts` 加 P-r6 正反例（角色/大小写折叠/尾斜杠归一/多段 userId/空段/裸 users/多余尾段/device-binding 前缀混淆/POST|PUT 落 P9/GET 落 P-r2）；`gateway.controller.test.ts` 新路由转发/编码/无 body/身份头/route recognition 列表；`slice-20` 同步（conformance 单测是否包含键集断言；至少 tsc/lint）。
  2. 红 → 实现 → 绿 + gateway/user-service/conformance lint/test。
  3. 提交：`feat(gateway): 转发解绑标记清除端点并登记 P-r6（S2）`。

### Task 7（S2c）：管理后台 UI/静态闸/探针 + S2 文档

- **Files**：`admin/index.html`、`admin/app.js`、`scripts/verify-admin-static.mjs`、`scripts/admin-players-probe.mjs`、`docs/ops/emergency-playbook.md`、`docs/ops/first-deploy.md`、`docs/design.md` §5.1/§7.1/§7.2/§10.1、旧 session/account/risk spec 注记、`deviation-ledger.md`。
- **Interfaces**：
  - `admin/app.js`：`buildRiskBindingCard(td,row,binding,unbindMarker)`（或独立标记卡）在 `!valid` 早退**前**渲染解绑标记（deviceId/剩余 TTL 文案；`remainingTtlMs===null` ⇒「TTL 未知/已过期」；`canPlayerWrite()` 才渲染「清除解绑标记」按钮）；玩家详情 `showPlayerDetail` 在绑定设备行后独立渲染标记行+按钮（同样门面，不依赖 `d.binding`）；共用 `clearRiskUnbindMarker(row)`：confirm 二次确认文案（只清旧设备拒绝标记/不删当前绑定/不动令牌/不踢线/清除后原设备可首绑/新绑定闸仍生效）→ DELETE `.../device-unbind-marker` → 200 `showMsg('已提交清除解绑标记（请刷新核实）','ok')` + 重拉详情；403/400/404/网络分支只按 status 分流；在途禁用；`RISK_ACTION_LABELS` 可选加 `unbind_clear: '清除解绑标记'`；`index.html` `#ar-action` 下拉加 `unbind_clear`。
  - `verify-admin-static.mjs`：平衡块/针脚断言 `/device-unbind-marker`、`unbindMarker`、`canPlayerWrite`、两处入口、confirm/提示文案、函数路径、`ar-action` 含 `unbind_clear`。
  - `admin-players-probe.mjs`：stub `/api/admin/risk/users/` 增 `unbindMarker` 有值（`binding` 可 null）/`remainingTtlMs:null`/null 态；DELETE 新端点 200；断言标记展示/清除按钮/confirm 取消不发/确认发正确路径/成功提示/重拉详情/无标记不显示/TTL null 文案/`viewer` 或 `finance` 无按钮（如 probe 有角色用例）；保留既有解绑/重置密码断言。
  - 文档：emergency-playbook（解绑段更新手柄/审计 `unbind_clear`/幂等/失败 warn/清除后旧设备可首绑/滚动矩阵）；first-deploy（设备解绑手顺+审计动作下拉 `unbind_clear`）；design §5.1/§7.1/§7.2/§10.1（展示/端点/审计动作/风险动作全集/残余）；旧 spec 注记；ledger 第十四批 S2 段。
- **TDD 步骤**：
  1. 改/写静态闸与探针断言 → 跑 `node scripts/verify-admin-static.mjs`、`node scripts/admin-players-probe.mjs` 确认红。
  2. 实现 UI/文档；跑绿（记录 checks/探针结果）；`node scripts/admin-config-tabs-probe.mjs` 保持通过。
  3. 提交：`feat(admin): 展示清除设备解绑标记手柄并同步探针文档（S2）`。

---

## S3：孤儿绑定/钱包只读对账 + pending 侧车键

### Task 8（S3a）：currency-service 孤儿只读端点 + 网关路由 + 管理后台财务对账面板

- **Files**：`packages/currency-service/src/reconcile/reconcile.service.ts`（或新 `orphan-reconcile.sql.ts`）、`packages/currency-service/src/admin/admin-finance.controller.ts`、`packages/currency-service/test/reconcile-admin.test.ts`（或新 `orphan-reconcile-admin.test.ts`）、`packages/api-gateway/src/gateway/gateway.controller.ts`、`packages/api-gateway/test/gateway.controller.test.ts`、`packages/api-gateway/test/admin-policy.test.ts`、`admin/index.html`、`admin/app.js`、`scripts/verify-admin-static.mjs`、`tools/conformance/src/slices/slice-19-admin-rbac-audit.ts`（如涉及）。
- **Interfaces**：
  - `ReconcileService.collectOrphans({limit, includeFresh})` 返回 `OrphanReconcileReport`（spec §3.3.1 形状）；SQL 常量 pinned：
    - `ORPHAN_BINDINGS_LIST_SQL` / `ORPHAN_BINDINGS_COUNT_SQL`
    - `ORPHAN_WALLETS_LIST_SQL` / `ORPHAN_WALLETS_COUNT_SQL`
    - 默认 `bound_at/updated_at < NOW(3) - INTERVAL 15 MINUTE`；`includeFresh` 去时窗；wallet `owner_type = 'user'`；只 SELECT；排序/limit；严格读（safe int/epoch ms）；`truncated = total > items.length`。
  - `admin-finance.controller.ts`：`ORPHANS_QUERY_KEYS = ['limit','includeFresh']`；校验 `limit` 1..200 缺省 50（400 `limit 非法：须为 1–200 的整数`）；`includeFresh` `'true'|'false'` 缺省 false（400 `includeFresh 非法：须为 true 或 false`）；未知键 400；`@Get('reconcile/orphans')` 返回 `{code:0,data:report}`；`@Get('reconcile/orphans.csv')` 用 `sendCsv` 列 `kind,owner_id,agent_id,balance,bound_at,updated_at,age_seconds`，文件名 `orphan-reconcile-<ts>.csv`；路由声明与 `@Get('reconcile')` 同级。
  - gateway：`@Get('admin/wallet/reconcile/orphans')` / `.csv` 转发 currency（`strictQueryOf(req, WALLET_ORPHANS_QUERY_KEYS=['limit','includeFresh'])`）；GET 落 P8（任意已认证；不加 policy 条目）；route recognition 列表。
  - admin：财务对账面板 `#rec-*` 区域加 `checkbox#rec-orphans-fresh`、`button#rec-orphans-btn`、`button#rec-orphans-export-btn`、`p#rec-orphans-counts`、`div#rec-orphans-box`；`loadFinOrphans()` 请求 `/api/admin/wallet/reconcile/orphans?limit=50&includeFresh=...`，用 `simpleTable` 渲染两表/空态/截断提示；`orphansQuery()` helper；进入财务/对账刷新时加载（失败只提示不阻塞）；导出走 `.csv` 同 query；`resetFinance` 清空；读面任意已认证角色可见。
  - slice-19 如枚举管理读面则补路径/权限断言。
- **TDD 步骤**：
  1. 写失败测试：SQL 全文 pinned（含 owner_type/时窗/只读无写）；collectOrphans 默认/includeFresh/limit/truncated/空/严格读异常；controller 真 Nest 管线 JSON/CSV/校验/未知键先于查库零查询；gateway route/白名单/policy GET；admin 静态闸精确断言（路径/CSV/控件/`loadFinOrphans`/`resetFinance`）。
  2. 跑红 → 实现 → 跑绿 + currency/gateway/conformance lint/test + admin static + admin-players-probe/config-tabs 保持通过。
  3. 提交：`feat(currency): 新增孤儿绑定钱包只读对账端点与财务面板导出（S3）`。

### Task 9（S3b）：pending 主键回纯 UUID + 侧车键 `register:pending:grant:{hash}`

- **Files**：`packages/user-service/src/auth/registration-pending.ts`、`packages/user-service/src/auth/auth.service.ts`（注释/接入微调）、`packages/user-service/test/registration-pending.test.ts`、`test/auth.service.test.ts`、`test/registration-pending.redis-contract.test.ts`。
- **Interfaces**（spec §3.3.2 逐字）：
  - `REGISTER_PENDING_GRANT_KEY_PREFIX = 'register:pending:grant:'`、`registerPendingGrantKey(phone)`；`encodePendingUserId(userId) = userId`；`encodePendingGrantSnapshot(userId, grant) = JSON.stringify({userId, grant})`；`parsePendingGrantSnapshot(raw, expectedUserId)`（校验 plain object/userId===expected/合法 UUID/grant 0..1_000_000 安全整）；`parsePendingValue` 保留（UUID/legacy JSON）。
  - `FREEZE_PENDING_GRANT_LUA` 2-key：`local cur = redis.call('get', KEYS[1]); if cur ~= ARGV[1] then return 0 end; local ttl = redis.call('pttl', KEYS[1]); if ttl <= 0 then return 0 end; redis.call('set', KEYS[2], ARGV[2], 'PX', ttl); return 1`
  - `CLEAR_PENDING_REGISTRATION_LUA` 2-key：`if redis.call('get', KEYS[1]) == ARGV[1] then redis.call('del', KEYS[1]); redis.call('del', KEYS[2]); return 1 else return 0 end`
  - `acquirePendingRegistration`（`Pick<Redis,'get'|'set'>`）：主键 get 异常 ⇒ warn + fresh UUID fail-open（不写）；主键 null ⇒ fresh + SET main fresh PX TTL NX（纯 UUID）；竞败再读；主键非法 ⇒ fresh + SET main fresh PX TTL（无 NX，写纯 UUID）+ warn；主键合法 ⇒ userId；legacy JSON grant 非 null ⇒ 直接用；否则独立 try/catch 读侧车：读异常/非法/mismatch ⇒ grant null + warn，**保持 userId 不变不 set**；合法 ⇒ grant；storedValue=主键原值。
  - `freezePendingGrant`：eval 2 keys（主键、侧车），ARGV expected/newValue；返回 1 ⇒ `{frozen:true, storedValue:expectedValue}`；0 ⇒ warn skipped + `{false, expectedValue}`；异常 warn failed + `{false, expectedValue}`。
  - `clearPendingUserId`：eval 2-key Lua（主键、侧车），ARGV expectedValue；异常 warn 既有文案；`COMPARE_AND_DELETE_LUA` 保留手机锁。
  - `auth.service.ts` 接入顺序/错误/指纹不变；`storedValue` 主键期望值；freeze 后 expected 不变（主键未改）。
- **TDD 步骤**：
  1. 测试改造（红）：`registration-pending.test.ts` 全分支/常量/键形状/解析矩阵/freeze/clear/侧车；`auth.service.test.ts` fakeRedis eval 新增 2-key FREEZE/CLEAR 分支（支持 pttl/保留 expiresAt；主键值不变；侧车写入/删除）；`pendingOf` 强制主键 UUID_RE + 侧车 `{userId,grant}` 校验 + 精确 key 过滤（不再用 `startsWith('register:pending:')` 混计）；既有 15+ register 重试用例迁移保判别力；新增：主键 SET 纯 UUID、侧车冻结保留 TTL、main UUID + sidecar GET 抛错 ⇒ 同 userId/grant null/不 set、legacy JSON 兼容/含 grant/无 grant、sidecar mismatch/非法忽略、旧 pod 清主键残留侧车忽略、main get 异常 fail-open；`registration-pending.redis-contract.test.ts` 更新新 Lua 断言（opt-in）。
  2. 跑红 → 实现 → 跑绿 + `npm -C packages/user-service run lint`（opt-in Redis 契约 skip 登记）。
  3. 提交：`feat(user): 注册 pending 主键回归 UUID 并以侧车键冻结 grant（S3）`。

### Task 10（S3c）：S3 文档/台账（孤儿端点 + pending 侧车 + 旧 spec 注记）

- **Files**：`docs/design.md` §7.2/§10.1、`docs/ops/first-deploy.md`、`docs/superpowers/specs/2026-11-03-agent-invite-required-single-use-design.md`、`docs/superpowers/specs/2027-01-01-batch12-invite-idempotency-refund-cas-device-unbind-design.md`/plan、`docs/superpowers/specs/2027-01-02-batch13-registration-retry-local-fail-unbind-reclaim-design.md`/plan、`docs/superpowers/plans/deviation-ledger.md`。
- **内容**：保留历史正文追加「【2027-01-02 第十四批注记】」：
  - 孤儿：管理面只读端点/面板/CSV、15 分钟在途时窗与 10min pending 关系、`owner_type='user'`、只读不清理/不回滚资金、P8 读面、limit 200/truncated；first-deploy 旧 SQL 保留 + 新注记。
  - pending：主键纯 UUID + 侧车 `register:pending:grant:{hash}`、TTL 剩余、userId 校验、侧车读失败不换 userId、2-key Lua、旧 pod 兼容窗口（旧 pod 不读侧车 grant 变更 14002 残余/旧 pod 清主键侧车 TTL/userId mismatch）、legacy JSON 兼容、键前缀重叠测试/运维注意、design §10.1 键表增侧车行并更新主键值形态。
  - ledger 追加第十四批段（S1/S2/S3 变更、残余、裁决、验证摘要）。
- **步骤**：文档更新 → `node scripts/ledger-counts.mjs` 保持通过（不改 §0/§1.x 计数）→ commit `docs: 同步第十四批孤儿对账与 pending 侧车注记（S3）`。

---

## 代码审查与全量验证

### Task 11：独立代码审查 + 修复 + 补测

- 范围：基线 `33462da..HEAD`（全部实现/文档提交）；独立 reviewer（子代理）对照 spec/plan 逐条核对：
  - S1：`lastError`/`channelRefundNo` 协议/行/CSV/UI/静态闸；`reconcile` 校验/过滤/组合/假库真过滤/CSV/gateway；`isRefundCasMissMarker` 大小写；预读/claim SQL/15009/正常驳回/unknown 残余；`REFUND_UNRECONCILED_STATS_SQL`/gauge set/help；`PaymentRefundUnreconciled` 文案/expr/for/severity/全局/47 条=44 类全量同步/verify-monitoring js-yaml/dashboard/slices/docs；既有断言不弱化。
  - S2：`getUnbindMarker`/`readUnbindMarker`/`clearUnbindMarkerByAdmin`/私有更名；先审计后 DEL/无标记 no-op/DEL 失败 warn/审计失败不 DEL；controller/gateway/route P-r6 严格单段；UI 早退前渲染/两入口/`canPlayerWrite`/文案/探针/静态闸；slice-20 十键；迁移注释/文档；既有行为不变。
  - S3：孤儿 SQL 只读/15min/owner_type/limit/includeFresh/truncated/严格读/CSV/controller/gateway P8/admin 面板/静态闸/探针/slice-19；pending 键/值/Lua/acquire 侧车失败不丢 userId/legacy/clear 2-key/旧 pod 兼容/测试 helper 判别力/opt-in 契约；文档/台账。
  - 无越界；无弱化；attribution；类型检查。
- 处置：Critical/Important 必修复+补测（新 commit `fix(review): 第十四批代码审查修正与补测`）；Minor 登记/顺手修；审查记录写入 spec §8/plan。

### Task 12：全量验证 + 收尾

- 执行（无 Docker/Redis 边界登记：opt-in 契约 skip、不跑真栈 conformance/promtool/浏览器）：
  - `npm -C packages/protocol test` / `npm -C packages/protocol run lint`
  - `npm -C packages/user-service test` / `npm -C packages/user-service run lint`
  - `npm -C packages/api-gateway test` / `npm -C packages/api-gateway run lint`
  - `npm -C apps/client test` / `npm -C apps/client run lint`
  - `npm -C packages/config-service test` / `npm -C packages/config-service run lint`
  - `npm -C packages/shared test` / `npm -C packages/shared run lint`
  - `npm -C packages/payment-service test` / `npm -C packages/payment-service run lint`
  - `npm -C packages/room-service test` / `npm -C packages/room-service run lint`
  - `npm -C packages/robot-service test` / `npm -C packages/robot-service run lint`
  - `npm -C packages/currency-service test` / `npm -C packages/currency-service run lint`
  - `npm -C tools/conformance test` / `npm -C tools/conformance run lint`
  - `npm -C packages/game-service test` / `npm -C packages/game-service run lint`
  - `npm -C packages/alert-relay test` / `npm -C packages/alert-relay run lint`
  - `npm -C packages/test-utils test` / `npm -C packages/test-utils run lint`
  - `node scripts/verify-admin-static.mjs`、`node scripts/admin-players-probe.mjs`、`node scripts/admin-config-tabs-probe.mjs`、`node scripts/verify-monitoring.mjs`、`node scripts/verify-k8s-manifests.mjs`、`node scripts/ledger-counts.mjs`；另 `node -e` js-yaml 校验 `ftl-alerts.yml`。
- 记录各包测试文件/用例数/结果、lint 结果、verify-monitoring checks、grep 47/44 自证（历史注记保留）、切片/文档一致性；工作区干净；更新本计划执行状态并 commit `docs(plan): 记录第十四批代码审查处置、执行状态与全量验证结果`。

---

## 计划审查记录

（待独立子代理计划对抗审查后填写：缺失 import/未定义标识符/假时钟/假绿/与既有测试冲突/源码闸自匹配/回归遗漏等。）

## 执行状态

- [ ] Task 1（S1a）退款读口 + reconcile 筛选
- [ ] Task 2（S1b）驳回守卫原子化
- [ ] Task 3（S1c）滞留 gauge
- [ ] Task 4（S1d）新告警 47/44 + 监控/切片/看板/文档
- [ ] Task 5（S2a）user 标记读取/清除/审计/详情
- [ ] Task 6（S2b）gateway P-r6 + slice-20
- [ ] Task 7（S2c）admin UI/探针/静态闸 + S2 文档
- [ ] Task 8（S3a）孤儿只读端点/网关/财务面板
- [ ] Task 9（S3b）pending 侧车键
- [ ] Task 10（S3c）S3 文档/台账
- [ ] Task 11 独立代码审查+修复
- [ ] Task 12 全量验证+收尾
