# 第十五批（非增长）实现计划：S1 unknown 驳回确认/指标容错/滞留三态 · S2 解绑标记 Lua/审计 outcome · S3 孤儿权限/pending 重试与 legacy 归一化

> 对应 spec：`docs/superpowers/specs/2027-01-03-batch15-refund-unknown-reconcile-unbind-audit-orphan-pending-design.md`（设计对抗审查与 D1–D10 裁决见 spec §2.2/§8）。
> 基线：`dev` = `98b6eba`（spec 提交 `b31fe6b`/`dd29fc5`/`98b6eba` 落在 `4117748` 上）。流程：`docs/dev-process.md`（TDD：红 → 绿 → 独立 commit）。
> **用户 2027-01-03 裁决**：
> - D1=②：`confirmUnknownRisk?: boolean` 显式确认 + 原子守卫；未确认 unknown 驳回 409/15009、行保持原态；确认后走 confirmed claim + inline rb；管理页强警示。
> - D1b=强制 `note` 非空（unknown+confirm+空 note ⇒ 400 借 10001；复用 `review_note`）。
> - D2=A：不新增管理面人工终态/对账手柄（runbook/只读 SQL + 恢复判据）。
> - D3=A：`refreshRefundGauges` 调用点安全包（本体严格；apply/review/扫描 ⑥⑦⑧ 容错 error 日志，口径不变）。
> - D4=B：既有 `payment_refund_unreconciled` + `PaymentRefundUnreconciled` 增三态（`rejected_cas_miss`/`rejected_unknown`/`approved_unknown_stale`；规则仍 **47 条 = 44 类**）。
> - D5=①：单段 Lua 原子读（`READ_UNBIND_MARKER_LUA`）。
> - D6=①：清除审计 detail 增 `outcome`（attempted → DEL → UPDATE cleared/del_failed；200 `{ok:true}` 不变）。
> - D7=②：孤儿端点收窄 `super_admin|operator|finance`（P 条目置 P8 前；有意迁移 P8 测试/静态闸；slice-19 G5；滚动旧网关窗口登记）。
> - D8=①：孤儿面板/导出维持只读现状（文档写明 CSV 同 query `limit=50` 非全量）。
> - D9=①+②+③：freeze 异常有限重试 + 旧 pod 滚动文档/排空/部署顺序 + legacy JSON 主键归一化。
> 无 pnpm/Docker/Redis/MySQL/promtool：用 `npm -C <pkg> test` / `npm -C <pkg> run lint`；opt-in Redis 契约 skip；不跑真栈 conformance/promtool/浏览器。
> 每 commit 尾行：`Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。不推送/不部署/不打 tag/不合并 master。

## Global Constraints

- 不新增配置键、协议错误码、DB 迁移、新 RPC、pub/sub 频道、新 Redis 键、成长类功能；已拍板项仅限：S1 `AdminPayRefundReviewRequest.confirmUnknownRisk` 字段 + gauge 三新状态（无新告警规则/规则计数不变）、S2 清除审计 detail `outcome`（无表结构/协议/响应变化）、S3 新 policy 条目（孤儿端点到 `super_admin|operator|finance`）、pending 重试/legacy 归一化（复用既有主键/侧车键）。
- 不改资金算法/渠道协议/退款状态机/钱包；不自动重退、不自动回滚外部渠道事实、不自动改本地终态；不自动清理孤儿/不自动回滚资金；不改 `unknown:` 72h/退避表/`REFUND_CHANNEL_LAST_ERROR_SQL`/`REFUND_ROLLBACK_LAST_ERROR_SQL`/`SELECT_REJECTING_SQL`/`SELECT_APPROVED_UNKNOWN_SQL`/`SELECT_REFUND_TARGET_SQL`/`SELECT_REFUND_STATUS_SQL` 全文；仅改 `REFUND_REJECT_CLAIM_SQL`（增 unknown 排除）+ 新增 `REFUND_REJECT_CLAIM_UNKNOWN_CONFIRMED_SQL` + `REFUND_UNRECONCILED_STATS_SQL`（三新态）。
- 不改 ban/unban/logout/改密踢线语义与 `system.error.reason` 三值；不改 `throttle/unthrottle/dismiss`；旧设备无 `deviceId` fail-open；不删绑行/不动 `risk:binding`/不动令牌/不 revokeAll；`clearUnbindMarkerByAdmin` 先审计后 DEL 顺序/无标记 no-op/缺标记不 404/200 `{ok:true}` 不变。
- 不改 `register:pending` TTL/GET 不续期/actionId/不双发/不误释放码/冻结时机/`auth.service` 接入顺序/错误码/指纹；不新增 Redis 键。
- 不改 admin/客户端/conformance 被测实现除已裁决同步点（S1 admin/静态闸/探针/切片；S2 无 UI 变化；S3 admin 孤儿角色门面/静态闸/探针/slice-19）；不改 `client`/`game-service`/`room-service`/`robot-service` 行为。
- 不弱化既有断言；**明确有意迁移**：`admin-policy.test.ts:120-139` P8 列表移出 orphan 两路径并新增角色矩阵；`verify-admin-static.mjs:2317` `loadFinance` 断言改条件门面；`risk-admin.test.ts` marker 读取断言从 get/pttl 迁移到 eval；`device-bindings.service.test.ts`/`risk-admin.test.ts` 审计 detail 期望增 outcome/INSERT 返回 insertId；`registration-pending.test.ts:330`/`auth.service.test.ts` 失败用例按重试迁移；legacy JSON pending 集成用例按归一化迁移。
- 规则计数若触及：D4=B 规则**仍 47 条 = 44 类**（不新增规则名）；`verify-monitoring.mjs` 检查项数基线 380（实测为准）；`ftl-alerts.yml` 修改后必须经 `js-yaml` 解析；全仓 grep 47/44 自证（历史注记保留）。
- 文档保留历史正文追加「【2027-01-03 第十五批注记】」；不改 `deviation-ledger.md` §0/§1.x 计数（`ledger-counts.mjs` 保持通过）。

---

## S1：退款 unknown 驳回守卫 + gauge 容错 + 滞留三态 + 管理面/监控

### Task 1（S1a）：`unknown:` 驳回显式确认 + 原子守卫（protocol + payment-service）

- **Files**：`packages/protocol/src/payment.ts`（+ 如需 `packages/protocol/src/payment.test.ts`）、`packages/payment-service/src/refund/refund.service.ts`、`packages/payment-service/test/refund-state.test.ts`、`packages/payment-service/test/admin-pay.test.ts`（controller 透传）。
- **Interfaces**：
  - protocol 新增（`AdminPayReviewRequest` 不变）：
    ```ts
    /** 退款审请求（第十五批：reject 命中 unknown: 标记须显式确认；提现审仍用 AdminPayReviewRequest）。 */
    export interface AdminPayRefundReviewRequest extends AdminPayReviewRequest {
      /** 管理员已核对渠道后台并确认承担 unknown: 驳回风险（仅 refund reject 生效；须布尔）。 */
      confirmUnknownRisk?: boolean;
    }
    ```
  - `refund.service.ts`：
    - `export function isRefundUnknownMarker(lastError: string | null): boolean`（`lastError !== null && lastError.toLowerCase().startsWith(REFUND_UNKNOWN_MARKER)`）。
    - `REFUND_REJECT_CLAIM_SQL` 新全文（默认/未确认）：
      `"UPDATE \`payment_refunds\` SET \`status\`='rejecting', \`reviewed_by\`=?, \`reviewed_at\`=NOW(3), \`review_note\`=? WHERE \`refund_no\`=? AND \`status\` IN ('pending','approved') AND (\`last_error\` IS NULL OR (\`last_error\` NOT LIKE 'cas_miss:%' AND \`last_error\` NOT LIKE 'unknown:%'))"`
    - 新增 `REFUND_REJECT_CLAIM_UNKNOWN_CONFIRMED_SQL`（仅 confirm=true）：
      `"UPDATE \`payment_refunds\` SET \`status\`='rejecting', \`reviewed_by\`=?, \`reviewed_at\`=NOW(3), \`review_note\`=? WHERE \`refund_no\`=? AND \`status\` IN ('pending','approved') AND (\`last_error\` IS NULL OR \`last_error\` NOT LIKE 'cas_miss:%')"`
    - `review` 请求类型扩为 `{ action?: unknown; note?: unknown; confirmUnknownRisk?: unknown }`；校验顺序：action（10001）→ confirmUnknownRisk（存在且非 boolean ⇒ `DomainError(ErrCode.BAD_PARAM, 'confirmUnknownRisk 必须是布尔值')`，无论 action）→ note `normalizeNote`（既有 10001）。
    - `review('reject')`：
      1. 预读目标（不变：读失败未 claim/上抛）；`target===null` ⇒ `stateConflict(refundNo,'reject',{confirmUnknownRisk})`。
      2. `confirm = request?.confirmUnknownRisk === true`；`unknown = isRefundUnknownMarker(lastError)`；`casMiss = isRefundCasMissMarker(lastError)`。
      3. `unknown && !confirm` ⇒ `throw await this.stateConflict(refundNo,'reject',{confirmUnknownRisk:false})`（无 claim/无 rb/行保持原态）。
      4. `unknown && confirm` 且 `note === null || note.trim() === ''` ⇒ `DomainError(ErrCode.BAD_PARAM, '驳回命中 unknown: 标记须填写核对说明（note 非空）')`（claim 前）。**注意 `normalizeNote` 不 trim/不把空串归 null**（只 undefined/null→null）；不得只判 `note===null`。
      5. claim：`confirm ? REFUND_REJECT_CLAIM_UNKNOWN_CONFIRMED_SQL : REFUND_REJECT_CLAIM_SQL`；affected≠1 ⇒ `stateConflict(refundNo,'reject',{confirmUnknownRisk: confirm})`。
      6. `rejected` 计数 +1；`casMiss` 防御性日志跳过 rb（既有）；`unknown && confirm` ⇒ **error** 日志固定前缀：`退款 ${no} 显式确认 unknown: 风险驳回（管理员 ${admin} 已核渠道；将执行 refund_rb；note=${note===null?'空':'已填'}）`；正常 `applyRollback(target,{countRetry:false})`（rb 成功保留 unknown；rb 失败由 `REFUND_ROLLBACK_LAST_ERROR_SQL` 覆盖为回滚摘要并留 rejecting——既有，不改）。
      7. `readStatus` + `refreshRefundGauges()`（Task 2 前先保持直接调用；Task 2 替换为安全包）→ 返回。
    - `stateConflict(refundNo, action, opts?: { confirmUnknownRisk?: boolean })`：reject 且 current∈pending|approved 时优先 cas_miss 文案；否则 `isRefundUnknownMarker(lastError) && opts?.confirmUnknownRisk !== true` ⇒ 15009 文案：
      `退款单 ${refundNo} 命中 unknown: 渠道结果未知线索（渠道可能已退款），禁止直接驳回——请先核对支付宝商户后台后再显式确认（当前状态 ${current}）`；否则既有泛化文案。
    - 类头注释同步（unknown 确认/atomic guard/rb 失败 marker 覆盖/确认后新 unknown 放行/滚动矩阵）。
  - `admin-pay.controller.ts`：`refundReview` body 类型可注明 `AdminPayRefundReviewRequest | undefined`（运行时仍透传；不剥离 `confirmUnknownRisk`）。
- **TDD 步骤**：
  1. 写失败测试（`refund-state.test.ts`）：
     - pinned SQL：`REFUND_REJECT_CLAIM_SQL` 新全文、`REFUND_REJECT_CLAIM_UNKNOWN_CONFIRMED_SQL` 全文；其余 pinned SQL 保持；`isRefundUnknownMarker` 大小写/非串/null。
     - Fake DB：`case REFUND_REJECT_CLAIM_SQL` 守卫 cas_miss/unknown（大小写不敏感）；新增 `case REFUND_REJECT_CLAIM_UNKNOWN_CONFIRMED_SQL` 仅守卫 cas_miss；**两个 claim case 均先调用 `this.beforeRejectClaim(row)`**（同一时间点；计划审查 #2），否则 confirm=true 的预读后竞态用例不生效；断言 CONFIRMED case hook 调用次数/写 cas_miss 后 confirm=true 仍 15009 cas_miss。
     - 用例：approved/pending+unknown 无 confirm ⇒ 409/15009 专门文案、行原态、零 claim/零 rb、`rejected` 计数不增；confirm+note ⇒ rb 成功 rejected 且 last_error 保留 unknown、`rejected`+1、error 日志含固定前缀/refundNo/admin；rb 失败 ⇒ rejecting + last_error 为回滚错误摘要（unknown 不再保留）、循环⑦候选可拾取；confirm+空 note（缺失/`''`/`'   '` 三态）⇒ 400 固定文案、行原态零 claim；confirm 非布尔（`'true'`/`1`/`null`）⇒ 400；`false` 等同未确认；预读无标记 hook 写 `unknown:`：无 confirm ⇒ 15009 unknown、行原态；confirm ⇒ CONFIRMED claim + rb（显式确认语义）；hook 写 `cas_miss:` 无论 confirm ⇒ 15009 cas_miss；`UNKNOWN:` 大小写；正常 pending/approved 无标记 reject（无字段/true/false）行为不变；approve 带 unknown 不变；`refund-state.test.ts:1597` approve 幂等用例**不改**；既有 cas_miss 15009/预读失败/空目标/plainRow rb/CAS 失手保持。
     - `admin-pay.test.ts`：`refundReview` 透传含 `confirmUnknownRisk:true` 的 body 给 service（既有「逐字传给服务」用例加一例）。
  2. 跑红：`npm -C packages/payment-service test -- test/refund-state.test.ts test/admin-pay.test.ts`（预期新增/迁移断言红）。
  3. 实现 protocol + service + controller 类型；跑绿 + `npm -C packages/protocol test` + `npm -C packages/payment-service run lint` + `npm -C packages/protocol run lint`（必要时 `run build`）。
  4. 提交：`fix(payment): unknown 标记退款驳回显式确认与原子守卫（S1）`。

### Task 2（S1b）：`refreshRefundGauges` 调用点安全包容错

- **Files**：`packages/payment-service/src/refund/refund.service.ts`、`packages/payment-service/src/scan/scan.service.ts`（仅注释）、`packages/payment-service/test/refund-state.test.ts`。
- **Interfaces**：
  - 保留 `refreshRefundGauges()` 严格实现（统计读/恰 1 行/安全整数/非负/抛）不变。
  - 新增私有 `refreshRefundGaugesSafely(context: string)`：
    ```ts
    private async refreshRefundGaugesSafely(context: string): Promise<void> {
      try { await this.refreshRefundGauges(); }
      catch (err) {
        this.logger.error(
          `退款指标刷新失败（context=${context}；已提交结果不受影响，下次刷新纠正）: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }
    ```
  - 全部 6 个调用点替换：`apply`→`apply`、`review approve`→`review.approve`、`review reject`→`review.reject`、`resolveHolding`→`resolve_holding`、`rollbackRecovery`→`rollback_recovery`、`replayUnknown`→`replay_unknown`。
  - `scan.service.ts` 文件头/`runOnce` 注释更新：退款 ⑥⑦⑧ per-row 隔离不变；轮末 gauge 刷新 best-effort 不中断轮次；其他 DB 异常仍 fail-fast。
- **TDD 步骤**：
  1. `refund-state.test.ts` 写失败测试（**计划审查 #5**：
     - 非法行仅对 `REFUND_UNRECONCILED_STATS_SQL` 定义（0 行/负数/非整数/缺列严格抛——沿用既有严格口径；Fake DB 增 `unreconciledStatsRows` / `statsOverride` 注入点，不改生产 `fundop` 对非有限值回落 0 的宽容口径）；
     - `REFUND_FUNDOP_STATS_SQL` 只测抛错失败；既有直接 `refreshRefundGauges()` 严格抛测试保持。
     - 注入失败/非法行：`apply` 已提交后返回原结果（holding/pending/failed）、行存在、error 日志含 `context=apply` 与「退款指标刷新失败」；`review approve` 返回实际态（refunded/approved）、error 日志 `context=review.approve`；`review reject` 返回实际态、error 日志 `context=review.reject`；`resolveHolding`/`rollbackRecovery`/`replayUnknown` 仍完成业务并返回计数、error 日志对应 context；同一实例依次调用三方法不抛（模拟 ⑥ 失败后 ⑦⑧ 继续）；
     - 统计读恢复后再次刷新 gauge 纠正为新值（含 0 系列）；既有 gauge 精确值测试保持。
  2. 跑红 → 实现 → 跑绿 + lint。
  3. 提交：`fix(payment): 退款指标刷新容错不阻断已提交结果与扫描循环（S1）`。

### Task 3（S1c）：`payment_refund_unreconciled` 增三态 + 指标帮助

- **Files**：`packages/payment-service/src/refund/refund.service.ts`、`packages/payment-service/src/metrics/payment.metrics.ts`、`packages/payment-service/test/refund-state.test.ts`。
- **Interfaces**：
  - `REFUND_UNRECONCILED_STATS_SQL` 新全文（pinned）：
    ```sql
    SELECT COALESCE(SUM(CASE WHEN `status` = 'approved' AND `last_error` LIKE 'cas_miss:%' THEN 1 ELSE 0 END), 0) AS `approved_cas_miss`,
           COALESCE(SUM(CASE WHEN `status` = 'approved' AND `last_error` IS NULL AND `reviewed_at` < NOW(3) - INTERVAL 20 MINUTE THEN 1 ELSE 0 END), 0) AS `approved_no_marker`,
           COALESCE(SUM(CASE WHEN `status` = 'rejected' AND `last_error` LIKE 'cas_miss:%' THEN 1 ELSE 0 END), 0) AS `rejected_cas_miss`,
           COALESCE(SUM(CASE WHEN `status` = 'rejected' AND `last_error` LIKE 'unknown:%' THEN 1 ELSE 0 END), 0) AS `rejected_unknown`,
           COALESCE(SUM(CASE WHEN `status` = 'approved' AND `last_error` LIKE 'unknown:%' AND `reviewed_at` <= NOW(3) - INTERVAL 72 HOUR THEN 1 ELSE 0 END), 0) AS `approved_unknown_stale`
    FROM `payment_refunds` WHERE `status` IN ('approved','rejected')
    ```
    （单行字符串常量 pinned）。
  - `refreshRefundGauges` 严格读五列（`toSafeInt`/非负）、set 五系列（含 0）。
  - `payment.metrics.ts`：`paymentRefundUnreconciled` help 含三新态说明；头注指标仍 11 条（状态增三）。
- **TDD 步骤**：
  1. `refund-state.test.ts`：更新 pinned SQL；Fake DB `REFUND_UNRECONCILED_STATS_SQL` 分支计算五态（approved/rejected+大小写；`rejected_unknown`；`approved_unknown_stale` 72h `<=` 边界；`approved_unknown` 未超 72h 不计；`rejecting`/`refunded`/pending+unknown 不计；`approved+unknown` 不计入 approved_cas_miss/no_marker）；gauge 断言五态值含 0 与清零；help 断言三新态；既有精确断言迁移。
  2. 跑红 → 实现 → 跑绿 + `npm -C packages/payment-service run lint`。
  3. 提交：`feat(payment): 退款滞留 gauge 增 rejected/未知三态（S1）`。

### Task 4（S1d）：管理后台 unknown 驳回强警示 + D1b 必填 note + 静态闸/探针

- **Files**：`admin/index.html`、`admin/app.js`、`scripts/verify-admin-static.mjs`、`scripts/admin-players-probe.mjs`。
- **Interfaces**：
  - `admin/app.js`：
    - `buildPayRefundRow`：驳回按钮 `payActionBtn('驳回', () => reviewPayRefund(row.refundNo, 'reject', row))`（通过不变）。
    - `reviewPayRefund(refundNo, action, row)` 固定流程：
      - `isUnknown = action === 'reject' && typeof row?.lastError === 'string' && row.lastError.toLowerCase().startsWith('unknown:')`。
      - approve：既有 `modalPrompt`；reject 普通行：既有 `modalPrompt`；reject unknown：单 `modalPrompt`（title `驳回退款 ${refundNo}（unknown: 需先核渠道）`；desc 含「unknown: 渠道结果未知、可能已退款」「驳回=回滚冻结=可能双付」「请先登录支付宝商户后台核对该笔未退款」；placeholder 含 `核对说明（必填`；`confirmLabel: '已核渠道，确认驳回'`；maxlength 255）。
      - `if (note === null) return;`；`trimmed = note.trim()`；`if (isUnknown && trimmed === '') return showMsg('请填写核对说明（如：已核支付宝商户后台，该笔未退款）','err');`
      - body：`JSON.stringify({ action, ...(trimmed !== '' ? { note: trimmed } : {}), ...(isUnknown ? { confirmUnknownRisk: true } : {}) })`。
      - 409/400/403/网络分支保持既有；成功 200 提示并 `loadPayRefunds(true)`。
  - `admin/index.html` 退款视图 hint 补 unknown 驳回需先核渠道/显式确认说明（不新增 id）。
  - `verify-admin-static.mjs` 退款块：精确断言 `buildPayRefundRow` 传 `row`；`reviewPayRefund` 平衡块含 unknown 判定/强警示文案/`已核渠道，确认驳回`/空白 note 提示/`confirmUnknownRisk: true`；既有断言保留。
  - `admin-players-probe.mjs` 扩展（在 super_admin 上下文，player 断言后；**计划审查 #9**）：makeDom 返回每-dom 局部数组 `refundReviewRequests` 与 `payRefundRequests`（勿用全局串扰）；fetch stub **先匹配** `opts.method==='POST' && /\/api\/admin\/pay\/refunds\/[^/]+\/review$/.test(u)` 并记录 method/url/body 后返回 200，**再匹配** GET `/api/admin/pay/refunds`（两条行：`status:'approved', lastError:'unknown: x'` 与 `status:'approved', lastError:null`；响应 `{code:0,data:{items:[...]}}`）。断言：点击 refunds 叶加载行；unknown 行点驳回 → modal desc/title 含 unknown/双付/已核渠道；取消（`modal-cancel`）→ 零 review 请求；再点 → 空白 `modal-ok` → 提示需填核对说明且零请求；填 note 确认 → 恰 1 次请求 body `JSON.parse` 精等 `{action:'reject',note,confirmUnknownRisk:true}`；普通行驳回确认（可空）→ 请求 body 精等 `{action:'reject'}`（不含 `confirmUnknownRisk`）；附言保留；无运行时异常/无 unhandled。
- **TDD 步骤**：
  1. 改静态闸/探针断言 → 跑 `node scripts/verify-admin-static.mjs`、`node scripts/admin-players-probe.mjs` 确认红。
  2. 实现 UI；跑绿；`node scripts/admin-config-tabs-probe.mjs` 保持通过；`node scripts/verify-admin-static.mjs` 记录 checks。
  3. 提交：`feat(admin): 退款 unknown 驳回强警示与需填核对说明（S1）`。

### Task 5（S1e）：告警/看板/切片 + S1 文档/台账

- **Files**：`deploy/monitoring/prometheus/rules/ftl-alerts.yml`、`scripts/verify-monitoring.mjs`、`deploy/monitoring/grafana/dashboards/07-payment.json`、`tools/conformance/src/slices/slice-16-monitoring.ts`/`slice-18-gold-room.ts`/`slice-24-ads-relief.ts`（仅注释/文案若涉及计数不变；确认不新增规则）、`docs/superpowers/specs/2026-10-05-payment-spec.md`、`2026-10-05-payment-design.md`、`docs/design.md` §7.7、`docs/ops/first-deploy.md`、`docs/ops/emergency-playbook.md`、`docs/superpowers/plans/2026-10-05-post-payment-handoff.md`、`docs/superpowers/plans/deviation-ledger.md`、旧 batch12/13/14 spec/plan 注记（涉及 S1 行）。
- **Interfaces（文案定稿）**：
  - `PaymentRefundUnreconciled`：
    - expr：`'max(payment_refund_unreconciled{state=~"approved_cas_miss|approved_no_marker|rejected_cas_miss|rejected_unknown|approved_unknown_stale"}) > 0'`；
    - summary：含「approved+cas_miss / 无标记 approved / rejected+cas_miss / rejected+unknown / 超 72h approved+unknown —— 可能双付或卡单，需人工对账」；
    - runbook 增：`rejected_cas_miss`（`SELECT refund_no,status,last_error,channel_out_request_no,channel_refund_no,reviewed_at FROM payment_refunds WHERE status='rejected' AND last_error LIKE 'cas_miss:%'`）、`rejected_unknown`（`... status='rejected' AND last_error LIKE 'unknown:%'`）、`approved_unknown_stale`（`... status='approved' AND last_error LIKE 'unknown:%' AND reviewed_at <= NOW(3) - INTERVAL 72 HOUR`）；管理页 `reconcile=cas_miss`/`reconcile=unknown` 查看 status；**unknown 驳回需管理员先核支付宝商户后台并显式确认（`confirmUnknownRisk:true` + 非空核对说明 note，否则 409/15009 或 400）；不自动重退/不自动回滚渠道事实/不自动改本地状态；告警持续至人工按工单修订归零（不自动清除；未结案接受常响）**；保留既有 needles（`refund_no`/`channel_refund_no`/`currency_ops`/`不自动重退`/`不自动回滚渠道事实`/`refund_rb`/`PaymentFundOpStalled`/`15009`/`不自动重放` 等）。YAML 长 scalar 避免 `: `/` #`（js-yaml 必须解析）。
  - `verify-monitoring.mjs`：
    - `ALERT_PREDICATES['PaymentRefundUnreconciled']` 追加 `rejected_cas_miss`/`rejected_unknown`/`approved_unknown_stale`/`confirmUnknownRisk`/`INTERVAL 72 HOUR`（按实际文案）。
    - 专项断言：expr 含五态；runbook 含 rejected_cas_miss/rejected_unknown/approved_unknown_stale SQL 与 `confirmUnknownRisk`；规则总数仍 47 条 = 44 类、YAML 规则数 47、头注仍 `**47 条**`/`47 条 = 44 类`。
    - 记录 checks（基线 380，实测为准）。
  - `07-payment.json`：第 7 面板标题/描述补三态（expr `max by (state) (payment_refund_unreconciled)` 不变；JSON 合法）。
  - 文档注记「【2027-01-03 第十五批注记】」：
    - payment-spec §2.4.2（退款审请求 `confirmUnknownRisk`/note 必填规则/409-400 语义/滚动矩阵）、§2.6/§2.6注记（gauge 五态、指标 11/告警 7/规则 47=44）、§3.3/§3.4（unknown 驳回确认、rb 覆盖残余）、§5（CSV/管理页）、§2.6 警报 runbook 摘要；payment-design §10 告警五态与 47/44；`design.md` §7.7（退款段追加：unknown 确认/204/400、gauge 五态、告警仍 47/44、人工对账恢复判据、gauge 容错/告警假阴性、残余 `unknown` rb 覆盖等）；first-deploy 退款审批已知形态/告警清单（unknown 需显式确认+note；rejected_cas_miss/unknown/超 72h；恢复判据；已带 cas_miss 15009 保持）；emergency-playbook（退款 unknown 处置与告警常响恢复判据）；handoff 告警/形态；ledger 追加第十五批 S1 段（残余/裁决/验证摘要）；旧 batch12/13/14 spec/plan 保留历史追加 S1 注记。
- **TDD/步骤**：
  1. 先改 `verify-monitoring.mjs` 断言（新态/文案/规则仍 47/44；KEEP 既有 needles）→ 跑 `node scripts/verify-monitoring.mjs` 确认红。
  2. 改 YAML/看板/文档/切片注释（切片计数 47/44 不变；若 reviewer 检查到 `EXPECTED_RULES` 无需改，仅确认文案不漂移）→ `node scripts/verify-monitoring.mjs` 绿（**记录实测 checks 新值**；历史注记中的 380 保留不改，新注记写实测值，计划审查 #11）；`node -e "require('js-yaml').load(...)"` 复核（或使用项目根 js-yaml）；`npm -C tools/conformance test`/`run lint`；`node scripts/ledger-counts.mjs` 通过；`grep -rn "47 条\|44 类"` 自证现行口径保持。
  3. 提交：`docs(payment): 退款滞留告警扩三态并同步第十五批 S1 文档（S1）`。

---

## S2：设备解绑标记 Lua 原子读 + 清除审计 outcome + 文档

### Task 6（S2a）：`READ_UNBIND_MARKER_LUA` 单段原子读

- **Files**：`packages/user-service/src/risk/device-bindings.service.ts`、`packages/user-service/test/device-bindings.service.test.ts`、`packages/user-service/test/risk-admin.test.ts`。
- **Interfaces**：
  - 导出 `READ_UNBIND_MARKER_LUA`（逐字）：
    ```
    local v = redis.call('get', KEYS[1]); if not v then return {0, '', -2, 1, ''} end; local ok, t = pcall(redis.call, 'pttl', KEYS[1]); if not ok then return {1, v, -1, 0, tostring(t)} end; return {1, v, t, 1, ''}
    ```
  - `readUnbindMarker(userId)`：一次 `redis.eval(READ_UNBIND_MARKER_LUA, 1, riskUnbindKey(userId))` 整段 try/catch；eval 抛错 ⇒ warn `unbind marker read failed for userId=... (fail-open): ...` + `{existing:null, readFailed:true}`。
  - 严格解析：result 数组 length≥5；found 严格整数 0|1；pttlOk 严格整数 0|1；ttl 安全整数（number 或纯整数串；否则 malformed ⇒ warn + `{null,true}`）。
    - found=0 ⇒ `{existing:null, readFailed:false}`。
    - found=1：`raw=res[1]`；`typeof raw !== 'string'` ⇒ warn non-string + `{null,true}`；**空串保持旧语义返回 `{deviceId:''}`**；pttlOk=0 ⇒ warn `unbind marker pttl failed for userId=... (remaining TTL unknown): ${reason}`（reason=res[4] 非空串或 `unknown`）但继续返回 deviceId + remaining null（readFailed=false）；ttl=-2 ⇒ null；其余 `{deviceId:raw, remainingTtlMs: ttl>0 ? ttl : null}`。
  - `getUnbindMarker`/`clearUnbindMarkerByAdmin` 读失败语义不变；`isUnbindBlocked` 仍 `redis.get`。
  - 测试 FakeRedis（**计划审查 #12**）：`device-bindings.service.test.ts` fakeRedis 增 `eval`（默认按脚本返回值可注入）；`risk-admin.test.ts` `FakeRedis` 增 `eval` 仅识别 `READ_UNBIND_MARKER_LUA`（其它脚本抛），用 store/ttlByKey/failGet/failPttl 驱动并严格返回五元组 `[found, value, ttl, pttlOk, pttlErr]`；`RedisCall.op` 增 `'eval'` 且 `eval` call 的 `key = String(KEYS[1])`（供 `evalIdx` 按 `riskUnbindKey('u-A')` 定位）；`failGet` 对 marker eval 路径抛错但**保留其它 get 路径既有 failGet 覆盖**（如限流旗/详情/clear 其它调用；不得批量删）；更新详情/清除测试断言为 eval 调用（不再调用 marker pttl/get），保留 `isUnbindBlocked`/其它 get 用例。
- **TDD 步骤**：
  1. 写测试（见上）：`READ_UNBIND_MARKER_LUA` pinned；getUnbindMarker 矩阵（缺失/值+ttl/空串/ttl -1/0/-2/pttlOk=0 原因/eval 抛错/malformed[非数组/长度不足/found 非严格 0|1/非串 value/ttl 非法/pttlOk 非 0|1]/非字符串）；clear 的 readFailed 口径；risk-admin HTTP 详情三态/pttl 失败/get 失败/DEL 顺序（eval 在 del 前）；断言 marker 读取无独立 pttl/get 调用；`checkOrBind` 既有全分支保持。
  2. 跑红：`npm -C packages/user-service test -- test/device-bindings.service.test.ts test/risk-admin.test.ts`。
  3. 实现 service + fakes；跑绿 + `npm -C packages/user-service run lint`。
  4. 提交：`fix(user): 解绑标记单段 Lua 原子读取（S2）`。

### Task 7（S2b）：清除审计 detail 增 `outcome`（INSERT → DEL → UPDATE）

- **Files**：`packages/user-service/src/risk/device-bindings.service.ts`、`packages/user-service/test/device-bindings.service.test.ts`、`packages/user-service/test/risk-admin.test.ts`。
- **Interfaces（计划审查 #3）**：
  - 新增导出 `DEVICE_UNBIND_MARKER_CLEAR_AUDIT_UPDATE_SQL = "UPDATE risk_actions SET detail = ? WHERE id = ? AND user_id = ? AND action = 'unbind_clear'"`。
  - 本地定义 `affectedRowsOf(result: unknown): number`（本文件无现成 helper；接受非负整数 number 或 `/^\d+$/` 数字串归一成 number；非法/缺失抛 `unbind clear audit outcome update：驱动未返回 affectedRows（收到 ...）` 形态）与 `insertIdOf(result: unknown): number | null`（接受安全正整数 number 或严格 `/^[1-9]\d*$/` 数字串归一成 number；0/负数/非安全整数/缺失/INSERT `affectedRows` 在场且非 1 ⇒ null + warn `unbind clear audit insert result missing insertId`，不抛）。
  - `clearUnbindMarkerByAdmin`：
    - 无标记读成功 ⇒ 原 no-op（零审计零 DEL）。
    - INSERT params `[userId, actor, JSON.stringify({previousDeviceId: existing?.deviceId ?? null, readFailed, outcome:'attempted'})]`（抛错直接上抛 500，零 DEL）。
    - `auditId = insertIdOf(insertResult)`（null ⇒ warn 仍 DEL）。
    - DEL：try `redis.del` ⇒ outcome `'cleared'`；catch ⇒ outcome `'del_failed'` + warn 既有文案（不抛）。
    - 若 auditId !== null：try UPDATE `[JSON.stringify({previousDeviceId, readFailed, outcome}), auditId, userId]`；`affectedRowsOf(updated,'unbind clear audit outcome update')` !==1 ⇒ warn `unbind marker clear audit outcome update affected 0 rows for userId=... (outcome stays attempted)`；catch ⇒ warn `unbind marker clear audit outcome update failed for userId=... (outcome stays attempted): ...`（不抛）。
    - 不删绑行/不动 `risk:binding`/不 publish/不 set/不事务；响应/控制器不变（200 `{code:0,data:{ok:true}}`）。
  - Fake 更新：
    - `device-bindings.service.test.ts` `makeDataSource` INSERT 返回 `{affectedRows:1, insertId:101}`；支持 `failClearAuditUpdate`、`clearAuditUpdateAffectedRows`、`clearAuditInsertResult` 注入；新增 `case DEVICE_UNBIND_MARKER_CLEAR_AUDIT_UPDATE_SQL` 识别并记录。
    - `risk-admin.test.ts` `FakeRiskAdminDb` 的 `DEVICE_UNBIND_MARKER_CLEAR_AUDIT_INSERT_SQL` 返回 `{affectedRows:1, insertId: row.id}`（push 后取 id，避免双递增）；新增 UPDATE 分支按 `id/user_id/action` 更新 detail 字符串并返回 `{affectedRows: 1|注入0}`；可注入失败；记录 query 序列。
- **TDD 步骤**：
  1. 更新/新增测试：service 层（顺序 `[INSERT, UPDATE]`、INSERT detail attempted、UPDATE detail cleared/del_failed、DEL 失败 warn 仍 UPDATE del_failed、UPDATE 失败/0 行 warn 保留 attempted、无/非法 insertId warn 不 UPDATE 仍 DEL、INSERT 失败抛/零 DEL/零 UPDATE、无标记 no-op、readFailed outcome、`clearUnbindMarkerAfterRebind` 只 DEL 不审计；**helper 矩阵：insertId 为 `'101'` 归一 number 后 UPDATE 参数 `[detail, 101, 'u1']`；insertId 0/负数/`'0'`/非安全整数/缺 ⇒ warn 不 UPDATE；affectedRows `'1'`/1 通过，0/`'0'`/缺失/非数 ⇒ 0 行或非法 warn/行为按 helper 定义**）；risk-admin HTTP 面（成功 200 + 终态 detail cleared + INSERT 初始 attempted；DEL 失败 200 + del_failed；UPDATE 失败/0 行 200 + attempted；INSERT 失败 500 零 DEL；GET actions detail JSON 形态）；既有 detail 期望迁移。
  2. 跑红 → 实现 → 跑绿 + `npm -C packages/user-service run lint`。
  3. 提交：`feat(user): 解绑标记清除审计 outcome 回填（S2）`。

### Task 8（S2c）：S2 文档/注释/滚动矩阵

- **Files**：`packages/user-service/src/risk/admin-risk.controller.ts`（仅头注/端点注释）、`admin-risk.service.ts`（如需注释）、`docs/ops/emergency-playbook.md`、`docs/ops/first-deploy.md`、`docs/design.md` §5.1/§7.1/§7.2/§10.1、旧 account/session/risk spec 注记（按涉及）、`docs/superpowers/plans/deviation-ledger.md`、`tools/conformance/src/slices/slice-20-risk-control.ts`（如需注记）。
- **内容**：
  - 标记读取：单段 Lua 原子读（get+pttl 一次；空串/读失败/pttl 失败语义保持；无新键；旧 pod 两跳/新 pod Lua 兼容；滚动矩阵）。
  - 清除审计：detail `{previousDeviceId, readFailed, outcome}` 三值定义（attempted 初始/中断/UPDATE 失败；cleared=DEL 命令成功返回，非刷新后无标记/并发可再写；del_failed=DEL 抛错）；服务端同请求回填为审计不可篡改受控例外登记；INSERT→DEL→UPDATE 非原子/重试再写审计行/旧行无 outcome；200 `{ok:true}`/无标记 no-op/缺标记不 404/不删绑行/不动令牌/不改三值/不动 throttle 等边界重申；滚动旧网关 404/旧 policy 403/旧 user-service/旧 admin 矩阵。
  - 文档保留历史正文追加「【2027-01-03 第十五批注记】」；`node scripts/ledger-counts.mjs` 通过。
- **步骤**：更新文档 → 跑 `node scripts/ledger-counts.mjs` → `git diff --check` → 提交 `docs: 同步第十五批 S2 解绑标记与清除审计注记（S2）`。

---

## S3：孤儿端点权限收窄 + 管理面门面 + pending 重试/legacy 归一化 + 文档

### Task 9（S3a）：孤儿端点收窄 `super_admin|operator|finance`（policy + 测试 + slice-19）

- **Files**：`packages/api-gateway/src/auth/admin-policy.ts`、`packages/api-gateway/test/admin-policy.test.ts`、`packages/api-gateway/test/gateway.controller.test.ts`（如涉及）、`tools/conformance/src/slices/slice-19-admin-rbac-audit.ts`。
- **Interfaces**：
  - `admin-policy.ts` 头注条目列表更新；新增 P 条目（命名 `P-w1` 或 `P18` 并在注释注第十五批；**位于 P8 `if (method === 'GET') return true;` 之前**）：
    ```ts
    // P-w1（第十五批）：GET /api/admin/wallet/reconcile/orphans[.csv] ⇒ super_admin | operator | finance
    if (
      method === 'GET' &&
      (p === '/api/admin/wallet/reconcile/orphans' || p === '/api/admin/wallet/reconcile/orphans.csv')
    ) {
      return allows('super_admin', 'operator', 'finance');
    }
    ```
  - `admin-policy.test.ts`（**计划审查 #10**）：从 P8 路径列表移除两条 orphan 路径；新增 D7 用例：角色矩阵（super_admin/operator/finance true；viewer false；`.csv` 同）；大小写折叠；**尾斜杠用 `normalizeAdminPath('/api/admin/wallet/reconcile/orphans/')` 再 `check(...,'viewer')===false`**（`authorizeAdmin` 不归一，直接传尾斜杠会落 P8 误判）；`.CSV`（小写折叠后命中）；`/api/admin/wallet/reconcile/orphans/extra` 落 P8 四角色 true（注释未登记读路径现状）；双斜杠/`%2E` 编码现状；HEAD/POST/PUT/PATCH/DELETE 落 P9（super_admin false）；源码序断言用 `src.indexOf("'/api/admin/wallet/reconcile/orphans'")` 定位新条目并 `< src.indexOf("if (method === 'GET') return true;")`。
  - `gateway.controller.test.ts`：确认 orphans 路由转发/query 白名单既有测试保持（若假定 P8 权限则同步）；不新增内部常量导出。
  - `slice-19-admin-rbac-audit.ts` G5 新增真实 HTTP 断言（**计划审查 #4**）：
    - `GET /api/admin/wallet/reconcile/orphans?includeFresh=true`：admin/fin/oper ⇒ 200 + code 0；viewer ⇒ 403 + code 10003；
    - `.csv?includeFresh=true`：admin/fin/oper `fetchCsvRaw` ⇒ `csvByteChecks(checks, raw, label, 'orphan-reconcile', ['kind,owner_id,agent_id,balance,bound_at,updated_at,age_seconds'])`；viewer ⇒ 仅断言 `raw.status===403`（403 非 CSV，不调 csvByteChecks）；
    - 保持 G5 其他断言/P8 其余端点（ops/login-events/summary）不变；**G12 针脚不在本任务改**（移到 Task 10 与 app.js 同提交，避免真栈 G12 必红）。
- **TDD 步骤**：
  1. 写/迁移测试（policy P8 列表 + 新 D7 用例 + 源码序；slice-19 G5/G12）→ 跑红 `npm -C packages/api-gateway test -- test/admin-policy.test.ts`（期望 viewer 现在被 P8 放行 ⇒ 新用例红）。
  2. 实现 policy；跑绿 + `npm -C packages/api-gateway test -- test/admin-policy.test.ts test/gateway.controller.test.ts` + `npm -C packages/api-gateway run lint` + `npm -C tools/conformance test`/`run lint`。
  3. 提交：`feat(gateway): 孤儿只读对账端点收窄至 super_admin|operator|finance（S3）`。

### Task 10（S3b）：管理后台孤儿面板角色门面 + 静态闸/探针

- **Files**：`admin/app.js`、`admin/index.html`（提示文案）、`scripts/verify-admin-static.mjs`、`scripts/admin-players-probe.mjs`。
- **Interfaces（计划审查 #6/#7）**：
  - `admin/app.js`：新增 `const canOrphanRead = () => ['super_admin','operator','finance'].includes(roleOf());`（放在 `canPlayerWrite` 等辅助旁；注释 UI 门面非安全边界，policy 才权威）。
  - `loadFinance`：`$('rec-orphans-btn').hidden = !canOrphanRead(); $('rec-orphans-export-btn').hidden = !canOrphanRead(); loadFinOrphans();`（保留 `loadFinOrphans();` 调用但门面控制；静态闸迁移断言）。
  - `loadFinOrphans`：开头 `if (!canOrphanRead()) { counts.textContent = '当前角色无权查看孤儿对账（需 super_admin / operator / finance）'; box.textContent = ''; return; }`；响应 403 同样提示无权限（在通用失败分支前）；其余渲染保持；`orphansQuery` 固定 `limit=50&includeFresh=...` 不变。
  - `resetFinance`：**定稿**显式复位 `$('rec-orphans-btn').hidden = !canOrphanRead(); $('rec-orphans-export-btn').hidden = !canOrphanRead();` 与默认 counts 文案「孤儿绑定/孤儿钱包只读对账（CSV 同查询固定 limit=50（非全量）；只读，不自动清理/不改资金）」；`fresh`/`box` 既有清空保持。
  - `admin/index.html`：`#rec-orphans-counts` 默认提示同步为该文案（不新增 id）。
  - `verify-admin-static.mjs`：迁移 `loadFinanceBody.includes('loadFinOrphans();')` 为条件门面断言（`canOrphanRead()` 在 loadFinance/loadFinOrphans；按钮 hidden 绑定；无权限文案；403 分支；**resetFinance 两按钮+counts 断言**；保留 orphansQuery/导出/端点针脚）。
  - `admin-players-probe.mjs`（**计划审查 #6**）：makeDom 返回每-dom `orphanRequests`；stub `/api/admin/wallet/reconcile/orphans` 记录请求并返回空报告 `{freshnessWindowMinutes:15,includeFresh:false,orphanBindings:{total:0,items:[],truncated:false},orphanWallets:{total:0,items:[],truncated:false}}`。注意默认视图：finance/viewer 的 `defaultViewFor()` 即 finance，boot 会自动 loadFinance→orphan 请求；**先等 boot 落定记录 boot 请求数（finance=1、viewer=0，viewer 无请求/按钮 hidden/counts 含无权文案），再对 operator（默认 config，不 boot 进 finance）显式点击 `nav-finance-btn` 断言恰 1 次请求/按钮可见；对 viewer 调 `resetFinance()` 后仍 hidden/文案保持**；保留既有 finance 无玩家叶断言。
  - `tools/conformance/src/slices/slice-19-admin-rbac-audit.ts` G12 针脚在本任务追加 `canOrphanRead`/无权限文案（与 app.js 同步）；Task 9 不改 G12。
- **TDD 步骤**：
  1. 改静态闸/探针断言 → 跑 `node scripts/verify-admin-static.mjs`、`node scripts/admin-players-probe.mjs` 确认红。
  2. 实现 UI；跑绿 + `node scripts/admin-config-tabs-probe.mjs`；记录 checks。
  3. 提交：`feat(admin): 孤儿对账面板角色门面与只读提示（S3）`。

### Task 11（S3c）：`freezePendingGrant` 异常有限重试

- **Files**：`packages/user-service/src/auth/registration-pending.ts`、`packages/user-service/test/registration-pending.test.ts`、`packages/user-service/test/auth.service.test.ts`、（如注释）`auth.service.ts`。
- **Interfaces**：
  - `export const FREEZE_PENDING_GRANT_RETRY_DELAYS_MS: readonly number[] = [100, 300];`
  - `freezePendingGrant(redis, phone, userId, expectedValue, grant, logger, opts?: { sleep?: (ms:number)=>Promise<void> })`：
    - `sleep = opts?.sleep ?? defaultSleep`（`setTimeout`）；
    - 最多 `1 + delays.length = 3` 次尝试；第 0 次立即；第 k 次重试前 `await sleep(delays[k-1])`；
    - 每次 eval：返回 1 ⇒ `{frozen:true, storedValue:expectedValue}`；返回 0 ⇒ warn `registration pending grant freeze skipped (value changed or missing TTL)` + `{frozen:false, storedValue:expectedValue}`（**不重试**）；
    - eval 抛错 ⇒ 若还有后续尝试，warn `registration pending grant freeze attempt failed (attempt=${n}/${maxAttempts}, will retry): ...`；全部失败 ⇒ warn `registration pending grant freeze failed after ${maxAttempts} attempts: ...` + `{frozen:false, storedValue:expectedValue}`；
    - 不改变返回值期望 `storedValue`（主键未变）。
  - `auth.service.ts` 不改调用；注释更新（最多 3 次/延时上界 400ms/失败不阻断残余）。
- **TDD 步骤**：
  1. 测试改造（红）：
     - `registration-pending.test.ts`：`FREEZE_PENDING_GRANT_RETRY_DELAYS_MS` pinned；首败再成（2 次 eval、延迟 `[100]`、frozen true、侧车写入参数正确）；两次败第三次成（延迟 `[100,300]`）；三败（3 次、frozen false、warn 含 `failed after 3 attempts`/`attempt=1/3` 等、无抛）；返回 0 只 1 次不重试 + skipped warn；成功 1 次；`opts.sleep` 注入断言延迟序列；原 `:330` `mockRejectedValueOnce` 用例改为「首败再成」+ 新增持续失败。
     - `auth.service.test.ts`：新增首败再成 ⇒ 注册成功且侧车含冻结快照；持续抛错迁移为 3 次调用（warn `failed after 3 attempts`）且仍 apply 当前 grant/成功注册/clear 命中；响应丢失用例按 override 行为断言（若每次抛错则 3 次失败后仍成功、warn、clear 删两键；断言 eval 次数/无弱化）；既有 freeze 0/legacy/UUID/侧车失败用例保持（按需更新调用次数断言）；记录延迟上界不影响手机锁（测试可注入或接受真实 400ms）。
     - `registration-pending.redis-contract.test.ts` opt-in skip 保持。
  2. 跑红 → 实现 → 跑绿 + `npm -C packages/user-service run lint`。
  3. 提交：`fix(user): 注册 pending 冻结 grant 异常有限重试（S3）`。

### Task 12（S3d）：legacy JSON 主键归一化（先侧车后主键 Lua + 重读当前值）

- **Files**：`packages/user-service/src/auth/registration-pending.ts`、`packages/user-service/test/registration-pending.test.ts`、`packages/user-service/test/auth.service.test.ts`、`packages/user-service/test/registration-pending.redis-contract.test.ts`。
- **Interfaces**：
  - 新增导出：
    ```ts
    export const NORMALIZE_LEGACY_PENDING_LUA =
      "local cur = redis.call('get', KEYS[1]); if cur ~= ARGV[1] then return 0 end; local ttl = redis.call('pttl', KEYS[1]); if ttl <= 0 then return 0 end; if ARGV[3] ~= '' then redis.call('set', KEYS[2], ARGV[3], 'PX', ttl) end; redis.call('set', KEYS[1], ARGV[2], 'PX', ttl); return 1";
    ```
  - `acquirePendingRegistration(redis: Pick<Redis,'get'|'set'> & Partial<Pick<Redis,'eval'>>, phone, logger)`：
    - 主键解析为 legacy JSON（`!UUID_RE.test(existing)`）且合法时，若 `typeof redis.eval === 'function'`：
      - `sidecar = parsed.grant !== null ? encodePendingGrantSnapshot(parsed.userId, parsed.grant) : ''`
      - `try { const res = await redis.eval(NORMALIZE_LEGACY_PENDING_LUA, 2, mainKey, grantKey, existing, parsed.userId, sidecar); if (Number(res) === 1) { const grant = parsed.grant ?? await readSidecarGrant(redis, phone, parsed.userId, logger); return {userId: parsed.userId, grant, storedValue: parsed.userId}; } } catch (err) { warn('registration pending legacy normalize failed; fallback: ...') }`
      - **计划审查阻断 #1：归一化成功且 `parsed.grant===null` 时必须调用 `readSidecarGrant(redis, phone, parsed.userId, logger)` 保留既有匹配侧车 grant（batch14 已冻结但主键仍 legacy JSON 的遗留；否则会用当前配置重冻结覆盖旧 grant 导致 14002）；侧车 userId mismatch/非法仍按既有 warn + grant null。**
      - 0/异常 ⇒ 重读 `redis.get(mainKey)`（独立 try/catch）：
        - 当前字符串且 `parsePendingValue(current)` 合法 ⇒ `grant = curParsed.grant ?? await readSidecarGrant(redis, phone, curParsed.userId, logger)`（若 curParsed.grant null 且当前是 legacy JSON，兼容 sidecar；若当前 UUID，同样读侧车）→ 返回 `{userId: curParsed.userId, grant, storedValue: current}`；若重读为 UUID（响应丢失/并发归一化）正常返回（不 warn 为失败）。
        - 当前 null/非法/重读抛错 ⇒ warn `registration pending legacy normalize skipped; using legacy value` 并返回 `{userId: parsed.userId, grant: parsed.grant, storedValue: existing}`（不换 userId/不 set）。
    - 无 eval（旧 fake）⇒ 直接走既有 legacy 返回 `{userId, grant: parsed.grant, storedValue: existing}`（行为不变）。
    - 普通 UUID/缺失/脏值/竞败路径不变。
  - `auth.service.test.ts` fake `eval` 增 `NORMALIZE_LEGACY_PENDING_LUA` 分支（先侧车后主键、PTTL 保留、返回 1/0；可按需 throw）。
- **TDD 步骤**：
  1. 测试改造（红；**计划审查 #13 + 阻断 #1**）：
     - `registration-pending.test.ts`：常量测试标题/断言由「三条 Lua」扩为「四条 Lua」并 pinned `NORMALIZE_LEGACY_PENDING_LUA` 全文；legacy JSON grant=100/null/0：带 eval fake 成功归一化（断言 eval 参数 `[LUA,2,mainKey,grantKey,legacy,newUuid,sidecar|'']`、返回 storedValue 新 UUID、grant 保持、侧车参数含 0）；**legacy JSON grant:null + 既有匹配侧车 grant 100 ⇒ 归一化成功后返回 grant=100（不重冻结，保留侧车）、storedValue 新 UUID**；grant:null + 侧车 mismatch/非法 ⇒ grant null + warn；返回 0+重读仍 legacy ⇒ 旧值返回；返回 0+重读已 UUID（并发归一化）⇒ 返回当前 UUID（+侧车 grant 若在）；eval 抛错+重读 UUID（响应丢失）⇒ 按归一化返回；eval 抛错+重读 legacy/抛错/null ⇒ warn + 旧值；无 eval fake 跳过归一化（既有 `{get,set}` legacy 用例保持）；UUID 主键不触发 normalize eval；不新增 set 预期；旧 `acquire` 全分支保持。
     - `auth.service.test.ts`：fake eval 归一化分支（先侧车后主键、PTTL 保留、返回 1/0/throw）与真实脚本一致；legacy JSON 含 grant（batch13 遗留）⇒ 派发 `NORMALIZE_LEGACY_PENDING_LUA` 被调用（参数/顺序断言、fake 断言侧车先于主键写入或至少脚本调用/Pttl 保真）、冻结 grant 不重冻结、apply 同 delta、clear 期望值=新 UUID 且删两键；legacy JSON grant:null ⇒ 归一化后（如无侧车）首 apply 前 freeze 2-key 写侧车 expected=新 UUID，重试用侧车，clear 期望=新 UUID；**legacy JSON grant:null + 既有侧车 100 ⇒ 归一化后直接沿用侧车 100（不再取当前配置/不重冻结/不 14002）**；旧 pod 兼容主键 UUID；原 legacy 集成用例按新期望迁移（`pendingOf` 主键 UUID、sidecar、clear 参数；`allowLegacyJson` 不再用于这两例，不得用宽泛 `toContain` 替代）；响应丢失/并发归一化断言；断言归一化 eval 被调用避免「只改期望值不验证发生」。
     - `registration-pending.redis-contract.test.ts`（opt-in）：新增真 Redis `NORMALIZE_LEGACY_PENDING_LUA` 断言（比较值不匹配 0/无 TTL 0/成功：主键 UUID、侧车快照（含 grant 0）、PTTL 保留、grant null 不写侧车、先侧车后主键语义）默认 skip。
  2. 跑红 → 实现 → 跑绿 + lint（opt-in skip 登记）。
  3. 提交：`feat(user): 注册 pending legacy JSON 主键归一化为 UUID（S3）`。

### Task 13（S3e）：S3 文档/台账/旧 spec 注记

- **Files**：`docs/design.md` §7.1/§7.2/§10.1（+ §4 角色矩阵 `:1361` 若涉及）、`docs/ops/first-deploy.md`（孤儿 `:1179` 附近、viewer 角色描述 `:1000`、pending 滚动段）、`packages/currency-service/src/admin/admin-finance.controller.ts:412` 注释、`docs/ops/emergency-playbook.md`（若涉及）、旧 spec/plan 注记：`docs/superpowers/specs/2026-11-03-agent-invite-required-single-use-design.md`、`2027-01-01-batch12-...-design.md`/plan、`2027-01-02-batch13-...-design.md`/plan、`2027-01-02-batch14-...-design.md`/plan、`docs/superpowers/plans/deviation-ledger.md`。
- **内容（保留历史正文追加「【2027-01-03 第十五批注记】」）**：
  - 孤儿：D7=② 端点权限 `super_admin|operator|finance`（P 条目置 P8 前；viewer 403/UI 不可见；与既有 `GET /api/admin/wallet/reconcile` P8 不一致为本次裁决；滚动旧网关 P8 窗口残余/部署先滚网关等旧 ReplicaSet 归零；UI 门面非安全边界）；D8=① 维持只读现状、CSV 同 query `limit=50` 非全量（需更多走接口 limit≤200 或只读 SQL）；只读不自动清理/不改钱包/不回滚资金；first-deploy/design §7.1/§7.2/§10.1/slice-19 同步。
  - pending：D9=① freeze 异常有限重试（`[100,300]ms` 最多 3 次/不新增配置键/失败 warn 不阻断/响应丢失安全/延迟上界 400ms）；② 旧 pod 滚动：实际 `replicas:2,maxUnavailable:0,maxSurge:1` 重叠窗口（2 旧+1 新→1 旧+2 新）、旧 pod 不读侧车（grant 变更 14002）、旧 pod 只删主键残留侧车 TTL、部署避开 pending 窗口或排空/低峰、配置变更避开滚动、`kubectl rollout status`/日志/精确 Redis 键检查（区分主键与侧车前缀，前缀清理同时删两者安全）、无自动版本检测、回滚注意（新 pod 写侧车/归一化后旧 pod 忽略侧车）、改 manifest 也不能无停机消除重叠且需另批；③ legacy JSON 归一化（先侧车后主键 Lua、0/异常重读当前 UUID/当前值、含 0 grant、保留 TTL、batch12/13 旧 pod 兼容矩阵、EVAL 响应丢失/契约测试、无新键）；design §7.2/§10.1 键表注记（既有主键值形态/侧车关系；无新键）。
  - ledger 追加第十五批段（S1/S2/S3 变更、残余、裁决、验证摘要）；`node scripts/ledger-counts.mjs` 保持通过（不改 §0/§1.x）。
- **步骤**：更新文档/注释 → `node scripts/ledger-counts.mjs` → `git diff --check` → 提交 `docs: 同步第十五批孤儿权限与 pending 滚动治理注记（S3）`。

---

## 代码审查与全量验证

### Task 14：独立代码审查 + 修复 + 补测

- 范围：基线 `98b6eba..HEAD`（全部实现/文档提交）；独立 reviewer（子代理）对照 spec/plan 逐条核对：
  - S1：protocol 字段/校验/预读+双 claim SQL/stateConflict 文案/note 必填/rb 两分支/确认后新 unknown/日志 error/管理 UI+探针/静态闸/gauge 安全包 6 调用点/scan 注释/gauge 五态+SQL+metrics/告警 YAML 五态+verify-monitoring+看板/docs/规则 47=44/既有测试不弱化；`refund-state.test.ts:1597` 未动。
  - S2：Lua 文本/严格解析/空串/pttl 失败原因/readFailed 归属/fake eval 判别力/outcome INSERT→DEL→UPDATE/insertId/affectedRows/warn/无标记 no-op/响应不变/文档与滚动矩阵/slice-20。
  - S3：policy 条目在 P8 前/角色矩阵/迁移 P8 测试/UI 门面/静态闸/slice-19 G5 真 HTTP/文档；pending 重试延迟次数/不阻断/测试迁移；legacy 归一化 Lua 先侧车后主键/重读当前值/含 0/旧 pod 兼容/契约；文档台账。
  - 无越界/无弱化（除列明有意迁移）/无敏感日志/attribution/类型检查。
- 处置：Critical/Important 必修复+补测（commit `fix(review): 第十五批代码审查修正与补测`）；Minor 登记/顺手修；审查记录写入 spec §8/plan。

### Task 15：全量验证 + 收尾

- 执行（无 Docker/Redis/MySQL/promtool/真浏览器边界登记：opt-in Redis 契约 skip、不跑真栈 conformance/promtool/浏览器）：
  - `npm -C packages/protocol test` / `npm -C packages/protocol run lint`（必要时 `run build`）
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
  - `node scripts/verify-admin-static.mjs`、`node scripts/admin-players-probe.mjs`、`node scripts/admin-config-tabs-probe.mjs`、`node scripts/verify-monitoring.mjs`、`node scripts/verify-k8s-manifests.mjs`、`node scripts/ledger-counts.mjs`；`node -e` js-yaml 校验 `ftl-alerts.yml`。
- 记录各包测试文件/用例数/结果、lint、skip、verify-monitoring checks、规则计数 grep 自证（历史注记保留 47/44）、alert-relay 既有 CRLF 环境失败是否仍在；工作区干净；更新本计划执行状态并 commit `docs(plan): 记录第十五批代码审查处置、执行状态与全量验证结果`。

---

## 计划审查记录

### 计划对抗审查（2027-01-03，独立 reviewer，审查对象 31b154e）

结论：**阻断 1 / 高 3 / 中 5 / 低 4**；全部已吸收修订：

| # | 级别 | Task | 发现 | 处置 |
|---|---|---|---|---|
| 1 | 阻断 | 12 | legacy JSON `grant:null` 归一化成功路径丢既有侧车 grant（batch14 已冻结遗留 ⇒ 重冻结覆盖旧 grant 致 14002） | 归一化成功且 parsed.grant===null ⇒ `readSidecarGrant` 取既有侧车；补「grant:null+匹配侧车 100 保留」等测试（spec §3.3.2③ 同步） |
| 2 | 高 | 1 | Fake DB 仅 `REFUND_REJECT_CLAIM_SQL` 调 `beforeRejectClaim`；confirm=true 走 CONFIRMED SQL 时 race 用例落空 | 两个 claim case 均先调 hook；断言 hook 次数与 hook 写 cas_miss+confirm=true ⇒ 15009 cas_miss |
| 3 | 高 | 7 | `affectedRowsOf` 在 device-bindings 不存在（TS2304）；`insertIdOf` 返回类型/数字串归一未定 | 本地定义 `affectedRowsOf`（number/digit-string→number）与 `insertIdOf: number|null`（严格 `/^[1-9]\d*$/`）；补 `'101'`/`'1'`/0/缺失矩阵测试（spec §3.2.2 同步） |
| 4 | 高 | 9→10 | Task 9 改 slice-19 G12 针脚但 app.js 在 Task 10 落地（真栈必红）；csvByteChecks 漏 filenamePrefix/表头；viewer 403 不应调 csvByteChecks | Task 9 仅 policy/G5；G12 针脚移入 Task 10；`csvByteChecks(..., 'orphan-reconcile', ['kind,owner_id,...'])`；viewer 仅断 status 403 |
| 5 | 中 | 2 | 非法行测试范围与现有 fundop 宽容口径冲突；Fake 无非法行注入 | 非法行仅 `REFUND_UNRECONCILED_STATS_SQL`（Fake 增 `unreconciledStatsRows/statsOverride`）；fundop 只测抛错；不改生产宽容口径 |
| 6 | 中 | 10 | finance/viewer 默认视图即 finance，boot 已请求 ⇒ 「点击后恰 1 次」假绿 | 探针按每-dom 数组；先等 boot 落定记录（finance=1/viewer=0），operator（默认 config）显式点 nav-finance-btn 断言恰 1 次；viewer resetFinance 后仍 hidden |
| 7 | 中 | 10 | resetFinance 按钮显隐二选一未定稿 | 定稿 resetFinance 显式复位两按钮 hidden + 默认 counts 文案；静态闸/探针同步断言 |
| 8 | 中 | 1 | spec 称空串经 normalizeNote 归 null，实际不 trim；照 spec 会漏 `note:''` | 服务端按 `note===null || note.trim()===''`；spec/计划注明 normalizeNote 行为；测试缺失/`''`/`'   '` 三态 400 |
| 9 | 中 | 4 | probe stub 若列表分支在前会吞 POST /review；请求数组需每-dom | 先匹配 POST `/refunds/:no/review` 再匹配 GET 列表；每-dom 局部数组；body 精确相等断言 |
| 10 | 低 | 9 | 尾斜杠用例须用 `normalizeAdminPath`（authorizeAdmin 不归一）；源码序锚点 | 测试用 normalizeAdminPath 后 check；源码序用 `src.indexOf("'/api/admin/wallet/reconcile/orphans'") < p8` |
| 11 | 低 | 5 | verify-monitoring checks 新值需记录；旧 380 历史注记不改 | 新注记写实测 checks；保留历史 380 文本 |
| 12 | 低 | 6 | FakeRedis eval op key 语义/五元组/failGet 其它路径覆盖 | eval call 的 key=KEYS[1]；严格模拟 `[found,value,ttl,pttlOk,err]`；failGet 保留其它 get 用例 |
| 13 | 低 | 12 | 常量测试标题「三条 Lua」需扩四条；auth legacy 用例须断言归一化 eval 被调用/Pttl/顺序 | 扩四条 pinned；auth 用例断言 NORMALIZE_LUA 调用/参数/侧车保留与 clear 新 UUID 期望，禁用宽泛 `toContain`/不再用 allowLegacyJson |

已核实干净要点：既有断言迁移点/行号与基线一致；D4 五态 SQL/告警 expr 与 D9=③ Lua 总体一致（唯一实质缺口即 #1 已修）；`refund-state.test.ts:1597` 确认不属于 reject 用例。

## 执行状态

- [x] Task 1（S1a）unknown 驳回确认与原子守卫（e8cb0ff）
- [x] Task 2（S1b）gauge 刷新容错（3422ef0）
- [x] Task 3（S1c）gauge 三新态（b7224bf）
- [x] Task 4（S1d）管理后台 unknown 确认 + 静态闸/探针（3432c3f）
- [x] Task 5（S1e）告警/看板/切片 + S1 文档（711750b）
- [x] Task 6（S2a）Lua 原子读（f7cda0e）
- [x] Task 7（S2b）清除审计 outcome（6ad8f20）
- [x] Task 8（S2c）S2 文档（e5a2cc5）
- [x] Task 9（S3a）孤儿端点 policy + slice-19（f71f503）
- [x] Task 10（S3b）孤儿面板角色门面 + 静态闸/探针（855f2f3）
- [x] Task 11（S3c）pending freeze 有限重试（746096a）
- [x] Task 12（S3d）pending legacy JSON 归一化（637ffe6）
- [x] Task 13（S3e）S3 文档/台账（a6c1626）
- [x] Task 14 代码审查 + 修复（Critical 0/Important 0/Minor 10 全处置；ebd2e4f）
- [x] Task 15 全量验证 + 收尾

### 全量验证结果（最终实现 HEAD `ebd2e4f` 后执行；工作区干净；protocol 已 build）

- 测试：
  - protocol：46 文件 / 564 passed
  - user-service：41 passed + 2 skipped 文件（43）/ 727 passed + 6 skipped（opt-in Redis 契约 skip）
  - api-gateway：33 passed + 1 skipped 文件（34）/ 638 passed + 1 skipped
  - apps/client：191 passed + 2 skipped 文件（193）/ 2664 passed + 2 skipped
  - config-service：28 passed + 1 skipped 文件（29）/ 567 passed + 3 skipped
  - shared：74 文件 / 886 passed + 1 文件 / 1 passed（hz-performance）= 887 passed
  - payment-service：19 文件 / 504 passed
  - room-service：75 文件 / 1277 passed
  - robot-service：19 文件 / 160 passed
  - currency-service：57 passed + 1 skipped 文件（58）/ 664 passed + 3 skipped
  - tools/conformance：8 文件 / 85 passed
  - game-service：50 文件 / 386 passed
  - test-utils：2 文件 / 11 passed
  - alert-relay：8 passed + 1 failed 文件（9）/ 112 passed + 12 failed。**既有环境性失败**：`test/am-renderer.test.ts` golden CRLF（Windows fixture）vs LF（renderer）（本批未改 `packages/alert-relay`，`git diff 06379d0..HEAD -- packages/alert-relay` 为空）。
- lint：protocol、user-service、api-gateway、payment-service、currency-service、config-service、shared、room-service、robot-service、game-service、alert-relay、test-utils、tools/conformance（`tsc --noEmit` + test tsconfig）、apps/client（`vue-tsc --noEmit`）全部通过；`npm -C packages/protocol run build` 已执行（新 `AdminPayRefundReviewRequest` 进 dist 供 payment-service 类型引用）。
- 静态闸/探针：`verify-monitoring.mjs` **391 checks passed**（含 js-yaml 解析 47 规则）；`verify-admin-static.mjs` **1263 checks passed**；`admin-players-probe.mjs` all checks passed；`admin-config-tabs-probe.mjs` all checks passed；`verify-k8s-manifests.mjs` 99 文档通过；`ledger-counts.mjs` §0 与 §1.x 一致（184 条/183 关闭/1 部分关闭）；`ftl-alerts.yml` js-yaml 解析 47 条规则。
- 规则计数 grep：现行固化点 47 条 = 44 类（23 处命中）；无 48 条/45 类规则计数（其他“48 条”为历史牌型/播报等无关文本）；历史注记保留（第十二/十三批 46/43 等）。
- 环境边界：无 pnpm/Docker/Redis/MySQL/promtool/真栈/真浏览器；opt-in Redis 契约 skip（user-service 6 skipped、currency-service 3 skipped）；未跑真栈 conformance（slice-16/18/24/20/19 由权威轮）、未跑真库 SQL/Lua/行锁、未跑真支付宝与浏览器 e2e；均登记 spec §5。
- 工作区干净；未推送/未部署/未打 tag/未合并 master。
