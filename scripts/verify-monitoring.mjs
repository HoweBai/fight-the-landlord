#!/usr/bin/env node
/**
 * Grafana/Prometheus 静态校验（2026-10-22）。
 * - 所有看板 JSON 可解析、uid/title 唯一；
 * - 08-players 的指标名在允许清单内；counter 查询含 sum(increase())，gauge 查询含 max()/avg()；
 * - prometheus.yml 仍覆盖 8 个 Nest 服务。
 * 退出码：0 全过；1 有失败。
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = join(ROOT, 'deploy/monitoring/grafana/dashboards');
const require = createRequire(import.meta.url);
const yaml = require('js-yaml');
const failures = [];
let checks = 0;
const ok = (cond, label) => {
  checks += 1;
  if (!cond) failures.push(label);
};

const ALLOWED = new Set([
  'players_total', 'players_active_1d', 'players_active_7d', 'players_active_30d',
  'players_inactive_14d', 'players_inactive_30d', 'players_online_presence',
  'user_registrations_total', 'payment_recharge_credited_total', 'payment_recharge_fen_total',
  'ws_connections',
]);
const KEYWORDS = new Set([
  'sum', 'max', 'avg', 'min', 'increase', 'rate', 'irate', 'by', 'without', 'on',
  'ignoring', 'group_left', 'group_right', 'offset', 'inf', 'nan', 'vector', 'scalar',
  'le', 'instance', 'job', 'quantile',
]);
const UIDS = new Set();
const TITLES = new Set();
let playersDash = null;

for (const file of readdirSync(DIR).filter((f) => f.endsWith('.json')).sort()) {
  let dash;
  try {
    dash = JSON.parse(readFileSync(join(DIR, file), 'utf8'));
  } catch (err) {
    failures.push(`${file} JSON 解析失败：${String(err)}`);
    continue;
  }
  ok(typeof dash.uid === 'string' && dash.uid.length > 0, `${file} 有 uid`);
  ok(typeof dash.title === 'string' && dash.title.length > 0, `${file} 有 title`);
  ok(!UIDS.has(dash.uid), `${file} uid 唯一`);
  ok(!TITLES.has(dash.title), `${file} title 唯一`);
  UIDS.add(dash.uid);
  TITLES.add(dash.title);
  if (file === '08-players.json') playersDash = dash;
}

ok(playersDash !== null, '存在 08-players.json');
if (playersDash) {
  ok(playersDash.title.includes('玩家'), '08 看板标题含「玩家」');
  ok(Array.isArray(playersDash.panels) && playersDash.panels.length >= 8, '08 看板至少 8 个面板');
  for (const panel of playersDash.panels) {
    for (const target of panel.targets ?? []) {
      const expr = String(target.expr ?? '');
      const metrics = [...expr.matchAll(/\b([a-z][a-z0-9_]+)\b/g)].map((m) => m[1]);
      const unknown = metrics.filter((m) => !ALLOWED.has(m) && !KEYWORDS.has(m));
      ok(unknown.length === 0, `面板「${panel.title}」含未知标识符 ${JSON.stringify(unknown)}`);
      const known = metrics.filter((m) => ALLOWED.has(m));
      ok(known.length > 0, `面板「${panel.title}」引用已知指标`);
      if (known.some((m) => m === 'user_registrations_total' || m.includes('payment_recharge'))) {
        ok(expr.includes('sum(') && expr.includes('increase('), `面板「${panel.title}」counter 用 sum(increase())`);
      } else {
        ok(/max\(|avg\(|sum\(/.test(expr), `面板「${panel.title}」gauge 用聚合函数`);
      }
    }
  }
}

const prom = readFileSync(join(ROOT, 'deploy/monitoring/prometheus/prometheus.yml'), 'utf8');
const JOBS = [
  'api-gateway', 'user-service', 'room-service', 'game-service', 'robot-service',
  'config-service', 'currency-service', 'payment-service', 'douzero', 'node-exporter',
  'cadvisor', 'prometheus', 'alertmanager', 'grafana', 'alert-relay',
];
const jobCount = (prom.match(/job_name:/g) ?? []).length;
ok(jobCount >= JOBS.length, `prometheus job 数 ≥ ${JOBS.length}（实测 ${jobCount}）`);
for (const svc of JOBS) ok(prom.includes(`job_name: ${svc}`), `prometheus 抓取 ${svc}`);


/* ── 多玩法 A1（2026-10-25）：告警规则解析 + 看板按玩法分组 ─────────────── */
const ALERT_FILE = join(ROOT, 'deploy/monitoring/prometheus/rules/ftl-alerts.yml');
const EXPECTED_ALERTS = [
  'Watchdog', 'ServiceDown', 'Http5xxRatioHigh', 'Http5xxRatioCritical',
  'HostDiskSpaceLow', 'HostDiskSpaceCritical', 'HostMemoryAvailableLow',
  'WsConnectionsHigh', 'WsConnectionsCritical', 'ContainerRestartFlapping',
  'RecordsCleanupStalled', 'RecordsCleanupFailing', 'AlertDeliveryFailing',
  'CurrencySettleOutboxStuck', 'CurrencyReconcileDrift', 'CurrencyRobotPoolLow',
  'RiskScanStalled', 'MatchPredicateRejectionHigh',
  'PaymentFundOpStalled', 'PaymentNotifyBadSignSpike', 'WithdrawBacklog',
  'PaymentLateNotifyReopen', 'PaymentReconcileDiff',
  'NotifyEmailIncomplete', 'NotifyDingtalkIncomplete',
  'ReliefCallbackBroken', 'ReliefGrantZero',
  'GameStartFailuresHigh', 'GameSettleFailures', 'SettleDroppedByGame', 'RecordWriteFailuresHigh',
  'RiskScanSqlFailures',
  'RecordOutboxStuck', 'RecordOutboxAbandoned', 'RecordLost',
  // C2（2026-10-26）：资金↔记录对账三条（数量 35→38；38 条 = 35 类，3 类按 severity 拆名）。
  'RecordsReconcileMismatch', 'RecordsReconcileOrphanOps', 'RecordsReconcileStalled',
  // C3（2026-10-28）：资金异常三条（数量 38→41；41 条 = 38 类）。
  'RiskFundScanQueryFailures', 'RiskFundScanStalled', 'RiskFundHitsHigh',
  // 2026-11-03：代理邀请码三条（数量 41→44；44 条 = 41 类）。
  'AgentBindIgnoredConfigUnavailable', 'AgentInviteMissingSpike', 'AgentInviteGeneratedSpike',
  // 2027-01-01（第十一批）：结算残差回归哨兵一条（数量 44→45；45 条 = 42 类）。
  'CurrencySettleResidueNonZero',
  // 2027-01-01（第十二批）：退款 CAS 失手对账告警一条（数量 45→46；46 条 = 43 类）。
  'PaymentRefundCasMiss',
  // 2027-01-02（第十四批）：退款滞留待对账告警一条（数量 46→47；47 条 = 44 类）。
  'PaymentRefundUnreconciled',
];
const alertText = readFileSync(ALERT_FILE, 'utf8')
  .split('\n').filter((l) => !l.trimStart().startsWith('#')).join('\n');
const alertRaw = readFileSync(ALERT_FILE, 'utf8');
ok(alertRaw.includes('**47 条**') && alertRaw.includes('47 条 = 44 类'), '告警头注释为 47 条 / 44 类');
let alertDoc = null;
try {
  alertDoc = yaml.load(alertRaw);
} catch (err) {
  failures.push(`ftl-alerts.yml YAML 解析失败：${String(err)}`);
}
ok(Boolean(alertDoc && Array.isArray(alertDoc.groups) && alertDoc.groups.length > 0), 'ftl-alerts.yml 可经 js-yaml 解析且 groups 非空');
const yamlRuleCount = (alertDoc?.groups ?? []).reduce(
  (n, g) => n + (Array.isArray(g.rules) ? g.rules.length : 0),
  0,
);
ok(yamlRuleCount === 47, `ftl-alerts.yml YAML 规则数恰 47（实测 ${yamlRuleCount}）`);
const alertNames = [...alertText.matchAll(/^\s*-\s+alert:\s*(\S+)/gm)].map((m) => m[1]);
ok(alertNames.length === EXPECTED_ALERTS.length, `告警规则恰 ${EXPECTED_ALERTS.length} 条（实测 ${alertNames.length}）`);
ok(
  EXPECTED_ALERTS.every((n) => alertNames.includes(n)),
  `告警名集齐（缺 ${EXPECTED_ALERTS.filter((n) => !alertNames.includes(n)).join(',') || '无'}）`,
);
const ALERT_PREDICATES = {
  GameStartFailuresHigh: ['reason="cancelled"', '>= 5'],
  GameSettleFailures: ['phase', '> 0'],
  SettleDroppedByGame: ['result="dropped"'],
  RecordWriteFailuresHigh: ['kind="record_lost"', '>= 3'],
  RecordOutboxStuck: ['record_outbox_oldest_seconds', '> 600'],
  RecordOutboxAbandoned: ['result=~"abandoned|corrupt|rejected"', '24h'],
  RecordLost: ['kind="record_lost"', '> 0'],
  // C2：记录对账三条（Mismatch 汇总六个非孤儿桶；OrphanOps 独立 critical；Stalled 全局无玩法标签）。
  RecordsReconcileMismatch: [
    'currency_records_reconcile_amount_mismatch',
    'currency_records_reconcile_missing_ops',
    'currency_records_reconcile_null_no_op',
    'currency_records_reconcile_null_money_delta',
    'currency_records_reconcile_entry_fee_suspect',
    'currency_records_reconcile_entry_fee_orphan_ops',
    '> 0',
  ],
  RecordsReconcileOrphanOps: ['currency_records_reconcile_orphan_ops', '> 0'],
  RecordsReconcileStalled: ['currency_records_reconcile_last_success_timestamp_seconds', '> 7200'],
  // C3：资金异常三条（全部 max_over_time —— ClusterIP 轮询多副本时 series 抖动安全）。
  RiskFundScanQueryFailures: ['max_over_time(risk_fund_scan_round_failures', '> 0'],
  RiskFundScanStalled: ['max_over_time(risk_fund_scan_last_success_timestamp_seconds', '> 7200'],
  RiskFundHitsHigh: ['max_over_time(risk_fund_scan_hit_users', '> 10'],
  // 2026-11-03：代理邀请码三条（全局指标，无 game_type）。
  AgentBindIgnoredConfigUnavailable: ['agent_bind_ignored_total{reason="config_unavailable"}', '> 0'],
  AgentInviteMissingSpike: ['user_registration_failures_total{reason="invite_missing"}', '> 20'],
  AgentInviteGeneratedSpike: ['agent_invite_generated_total', '> 500'],
  // 2027-01-01（第十一批）：结算残差回归哨兵（按 game_type 非全局；任何增量 >0 都告警，
  // runbook 区分防御路径（无赢家/Σraw≤0）与分配算法回归，按 roomCode/version 查 currency_ops）。
  CurrencySettleResidueNonZero: [
    'sum by (game_type)',
    'increase(currency_settle_residue_total[10m])',
    '> 0',
    '防御路径',
    'currency_ops',
  ],
  // 2027-01-01（第十二批）：退款 CAS 失手对账告警（全局指标，无 game_type；critical；无 for）。
  // 2027-01-02（第十三批）：扩写覆盖本地收口失败 phase / 20 分钟无标记滞留 SQL / 跳过 inline rb / 不自动重放。
  PaymentRefundCasMiss: [
    'increase(payment_refund_total{result="cas_miss"}[10m])',
    '> 0',
    'cas_miss',
    'refund_no',
    'channel_refund_no',
    'currency_ops',
    '不自动重退',
    '不自动回滚渠道事实',
    'refund_rb',
    'PaymentFundOpStalled',
    'phase=cas_write',
    'phase=read_status',
    'INTERVAL 20 MINUTE',
    '不自动重放无标记 approved',
    'lastError',
    'channelRefundNo',
    '15009',
    '禁止驳回',
    '行保持原态',
  ],
  // 2027-01-02（第十四批）：退款滞留待对账告警（全局 gauge，无 game_type；critical；for 10m）。
  // 2027-01-03（第十五批）：扩五态（rejected_cas_miss/rejected_unknown/approved_unknown_stale）+ unknown 驳回显式确认。
  PaymentRefundUnreconciled: [
    'payment_refund_unreconciled',
    'max(',
    'state=~',
    'approved_cas_miss',
    'approved_no_marker',
    'rejected_cas_miss',
    'rejected_unknown',
    'approved_unknown_stale',
    '> 0',
    'refund_no',
    'channel_refund_no',
    'currency_ops',
    '不自动重退',
    '不自动回滚渠道事实',
    'refund_rb',
    'PaymentFundOpStalled',
    '15009',
    '不自动重放',
    'confirmUnknownRisk',
    'INTERVAL 72 HOUR',
  ],
};
/** 无 `game_type` 标签的全局告警（进程级「最近成功」/全局 gauge/按 scope 的失败面）。 */
const GLOBAL_ALERTS = new Set([
  'RecordsReconcileStalled',
  'RiskFundScanQueryFailures',
  'RiskFundScanStalled',
  'RiskFundHitsHigh',
  'AgentBindIgnoredConfigUnavailable',
  'AgentInviteMissingSpike',
  'AgentInviteGeneratedSpike',
  'PaymentRefundCasMiss',
  'PaymentRefundUnreconciled',
]);
for (const [name, needles] of Object.entries(ALERT_PREDICATES)) {
  const block = new RegExp(`- alert: ${name}[\\s\\S]*?(?=\\n\\s*- alert:|$)`).exec(alertText)?.[0] ?? '';
  ok(block !== '', `存在告警 ${name}`);
  if (GLOBAL_ALERTS.has(name)) {
    ok(!/^\s*expr:\s*.*game_type/m.test(block), `${name} 的 expr 不含 game_type（全局告警）`);
  } else {
    ok(/^\s*expr:\s*.*game_type/m.test(block), `${name} 的 expr 含 game_type`);
  }
  for (const needle of needles) ok(block.includes(needle), `${name} 含关键谓词 ${needle}`);
  ok((alertText.match(new RegExp(`- alert: ${name}\\b`, 'g')) ?? []).length === 1, `${name} 规则名唯一`);
}

// C2/C3 结构断言（spec §5.5/§5.7）：新规则必须是 `labels.severity` + `annotations.summary/runbook`
// —— 多行正则，容 8/10 空格缩进；判别力自证：把 severity 移出 labels ⇒ 这里红。
for (const name of [
  'RecordsReconcileMismatch',
  'RecordsReconcileOrphanOps',
  'RecordsReconcileStalled',
  'RiskFundScanQueryFailures',
  'RiskFundScanStalled',
  'RiskFundHitsHigh',
  'CurrencySettleResidueNonZero',
  'PaymentRefundCasMiss',
  'PaymentRefundUnreconciled',
]) {
  const block = new RegExp(`- alert: ${name}[\\s\\S]*?(?=\\n\\s*- alert:|$)`).exec(alertText)?.[0] ?? '';
  ok(/^\s*labels:\s*\n\s+severity:\s*(warning|critical)\s*$/m.test(block), `${name} 用 labels.severity（YAML 结构）`);
  ok(/^\s*annotations:\s*\n\s+summary:/m.test(block), `${name} 用 annotations.summary（YAML 结构）`);
}

// 第十一批结算残差告警：用户裁决 warning + for 5m；runbook 必须含 roomCode/currency_ops 与防御路径。
const residueBlock =
  /- alert: CurrencySettleResidueNonZero[\s\S]*?(?=\n\s*- alert:|$)/.exec(alertText)?.[0] ?? '';
ok(residueBlock !== '', '存在告警 CurrencySettleResidueNonZero');
ok(/^\s+severity:\s*warning\s*$/m.test(residueBlock), 'CurrencySettleResidueNonZero severity=warning');
ok(/^\s*for:\s*5m\s*$/m.test(residueBlock), 'CurrencySettleResidueNonZero for=5m');
ok(/^\s*runbook:/m.test(residueBlock), 'CurrencySettleResidueNonZero 用 annotations.runbook');
ok(residueBlock.includes('roomCode'), 'CurrencySettleResidueNonZero runbook 含 roomCode');

// 第十二批退款 CAS 失手告警：用户裁决 critical（无 for，全局无 game_type）+ runbook 对账口径。
const casMissBlock =
  /- alert: PaymentRefundCasMiss[\s\S]*?(?=\n\s*- alert:|$)/.exec(alertText)?.[0] ?? '';
ok(casMissBlock !== '', '存在告警 PaymentRefundCasMiss');
ok(/^\s+severity:\s*critical\s*$/m.test(casMissBlock), 'PaymentRefundCasMiss severity=critical');
ok(!/^\s*for:\s/m.test(casMissBlock), 'PaymentRefundCasMiss 无 for（立即告警）');
ok(/^\s*annotations:\s*\n\s+summary:/m.test(casMissBlock), 'PaymentRefundCasMiss 用 annotations.summary');
ok(/^\s*runbook:/m.test(casMissBlock), 'PaymentRefundCasMiss 用 annotations.runbook');
ok(casMissBlock.includes('cas_miss'), 'PaymentRefundCasMiss 含 cas_miss');
ok(casMissBlock.includes('lastError') && casMissBlock.includes('channelRefundNo'), 'PaymentRefundCasMiss runbook 指向管理页 lastError/channelRefundNo');
ok(casMissBlock.includes('15009') && casMissBlock.includes('禁止驳回') && casMissBlock.includes('行保持原态'), 'PaymentRefundCasMiss runbook 说明 cas_miss 行驳回被 15009 拒绝且行保持原态');
ok(!casMissBlock.includes('不显示 last_error') && !casMissBlock.includes('跳过自动 refund_rb'), 'PaymentRefundCasMiss runbook 不再含旧「不显示 last_error/跳过自动 refund_rb」措辞');
const unreconciledBlock =
  /- alert: PaymentRefundUnreconciled[\s\S]*?(?=\n\s*- alert:|$)/.exec(alertText)?.[0] ?? '';
ok(unreconciledBlock !== '', '存在告警 PaymentRefundUnreconciled');
ok(/^\s+severity:\s*critical\s*$/m.test(unreconciledBlock), 'PaymentRefundUnreconciled severity=critical');
ok(/^\s*for:\s*10m\s*$/m.test(unreconciledBlock), 'PaymentRefundUnreconciled for=10m');
ok(/^\s*annotations:\s*\n\s+summary:/m.test(unreconciledBlock), 'PaymentRefundUnreconciled 用 annotations.summary');
ok(/^\s*runbook:/m.test(unreconciledBlock), 'PaymentRefundUnreconciled 用 annotations.runbook');
ok(unreconciledBlock.includes('INTERVAL 20 MINUTE'), 'PaymentRefundUnreconciled runbook 含 20 分钟无标记滞留 SQL');
ok(unreconciledBlock.includes('15009'), 'PaymentRefundUnreconciled runbook 含 15009');
ok(
  unreconciledBlock.includes('rejected_cas_miss') &&
    unreconciledBlock.includes('rejected_unknown') &&
    unreconciledBlock.includes('approved_unknown_stale'),
  'PaymentRefundUnreconciled 含五态（rejected_cas_miss/rejected_unknown/approved_unknown_stale）',
);
ok(
  unreconciledBlock.includes('INTERVAL 72 HOUR'),
  'PaymentRefundUnreconciled runbook 含超 72h approved unknown SQL',
);
ok(
  unreconciledBlock.includes('confirmUnknownRisk') && unreconciledBlock.includes('不自动清除'),
  'PaymentRefundUnreconciled runbook 含 unknown 显式确认与告警恢复判据',
);
ok(
  unreconciledBlock.includes("status='rejected' AND last_error LIKE 'cas_miss:%'"),
  'PaymentRefundUnreconciled runbook 含 rejected+cas_miss 只读 SQL',
);
ok(
  unreconciledBlock.includes("status='rejected' AND last_error LIKE 'unknown:%'"),
  'PaymentRefundUnreconciled runbook 含 rejected+unknown 只读 SQL',
);
ok(
  unreconciledBlock.includes(
    "status='approved' AND last_error LIKE 'unknown:%' AND reviewed_at <= NOW(3) - INTERVAL 72 HOUR",
  ),
  'PaymentRefundUnreconciled runbook 含超 72h approved+unknown 只读 SQL',
);

// B 组：SQL 失败告警按 scope 分组，不含 game_type（scope 覆盖 device）。
const sqlFailBlock =
  /- alert: RiskScanSqlFailures[\s\S]*?(?=\n\s*- alert:|$)/.exec(alertText)?.[0] ?? '';
ok(sqlFailBlock !== '', '存在告警 RiskScanSqlFailures');
ok(/^\s*expr:\s*.*sum by \(scope\).*increase\(risk_scan_sql_failures_total/m.test(sqlFailBlock),
  'RiskScanSqlFailures expr = sum by (scope) increase(risk_scan_sql_failures_total…)');
ok(sqlFailBlock.includes('> 0'), 'RiskScanSqlFailures 含阈值 > 0');
ok((alertText.match(/- alert: RiskScanSqlFailures\b/g) ?? []).length === 1,
  'RiskScanSqlFailures 规则名唯一');

const dashboardTargets = [
  ['02-business.json', '匹配队列深度（按模式/档位）', 'A', 'match_queue_length', true],
  ['02-business.json', '活跃房间 / 对局', 'A', 'rooms_active', true],
  ['02-business.json', '活跃房间 / 对局', 'B', 'games_active', true],
  ['02-business.json', '活跃房间 / 对局', 'C', 'rooms_active', false],
  ['02-business.json', '活跃房间 / 对局', 'D', 'games_active', false],
  ['02-business.json', '开局 / 结算速率', 'A', 'games_started_total', true],
  ['02-business.json', '开局 / 结算速率', 'B', 'games_ended_total', true],
  ['02-business.json', '机器人决策速率与失败（失败看 errors，别看 rule——叫牌期恒 rule）', 'A', 'robot_decisions_total', true],
  ['02-business.json', '机器人决策速率与失败（失败看 errors，别看 rule——叫牌期恒 rule）', 'B', 'robot_decision_errors_total', true],
  ['02-business.json', '机器人决策速率与失败（失败看 errors，别看 rule——叫牌期恒 rule）', 'C', 'robot_rule_errors_total', true],
  ['05-currency.json', '结算补偿队列最老滞留（告警线 300s）', 'A', 'currency_settle_outbox_oldest_seconds', true],
  ['05-currency.json', '结算结果速率（按 result / 5m：ok|replayed|retried|r2|outboxed|dropped）', 'A', 'currency_settle_result_total', true],
  ['05-currency.json', '残差（应恒 0，非 0 即回归）', 'A', 'currency_settle_residue_total', true],
  ['05-currency.json', '机器人补给/回收速率（按 action / 5m：refill|recall）', 'A', 'currency_robot_topup_total', true],
  ['05-currency.json', '机器人 ensure 失败累计', 'A', 'currency_robot_ensure_failed_total', true],
  ['05-currency.json', '台费收/漏（按 reason / 5m：insufficient_funds|unknown_outcome|internal_error）', 'A', 'entry_fee_skipped_total', true],
  ['05-currency.json', '台费收/漏（按 reason / 5m：insufficient_funds|unknown_outcome|internal_error）', 'B', 'entry_fee_conflict_total', true],
  ['05-currency.json', '虚拟池余额（告警线 100 万）', 'A', 'currency_robot_pool_balance', false],
  ['05-currency.json', '机器人账户余额总量（僵尸余额通缩观测）', 'A', 'currency_robot_accounts_balance_sum', false],
  ['05-currency.json', '救助速率（按 result / 5m：granted|replayed|rejected）', 'A', 'currency_relief_total', false],
  ['04-records-backup.json', '记录删除速率', 'A', 'records_rows_deleted_total', true],
  ['04-records-backup.json', 'records 表字节', 'A', 'records_table_bytes', false],
  ['06-risk.json', '谓词拒绝速率（按 predicate / 5m：sameDevice|sameIp；记忆拒绝不计）', 'A', 'match_predicate_rejections_total', true],
  ['06-risk.json', '抽选轮与不成组（+ 拒绝率——告警线 0.5）', 'A', 'match_selection_rounds_total', true],
  ['06-risk.json', '抽选轮与不成组（+ 拒绝率——告警线 0.5）', 'B', 'match_no_legal_group_total', true],
  ['06-risk.json', '抽选轮与不成组（+ 拒绝率——告警线 0.5）', 'C', 'match_predicate_rejections_total', false],
  ['06-risk.json', '风险扫描（runs 速率 + 距上次成功；RiskScanStalled 告警线 7200s）', 'A', 'risk_scan_runs_total', false],
  ['06-risk.json', '风险扫描（runs 速率 + 距上次成功；RiskScanStalled 告警线 7200s）', 'B', 'risk_scan_last_success_timestamp_seconds', false],
  ['06-risk.json', '风险扫描（runs 速率 + 距上次成功；RiskScanStalled 告警线 7200s）', 'C', 'risk_scan_hits_total', true],
  ['06-risk.json', '待审队列水位（risk_reviews_open；无自动告警——目视）', 'A', 'risk_reviews_open', false],
  ['06-risk.json', '处置动作速率（按 action / 5m：auto_throttle|throttle|unthrottle|ban|unban|dismiss|reopen）', 'A', 'risk_actions_total', false],
];
const dashboards = new Map(
  readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => [f, JSON.parse(readFileSync(join(DIR, f), 'utf8'))]),
);
const byPanel = new Map();
for (const [file, title, refId, metric, expectGameType] of dashboardTargets) {
  const dash = dashboards.get(file);
  const panel = dash?.panels?.find((p) => p.title === title);
  const target = panel?.targets?.find((t) => t.refId === refId);
  ok(target !== undefined, `${file}「${title}」存在 target ${refId}`);
  if (!target) continue;
  const expr = String(target.expr);
  ok(expr.includes(metric), `${file}「${title}」${refId} 引用 ${metric}`);
  if (expectGameType) {
    ok(/by\s*\([^)]*\bgame_type\b/.test(expr), `${file}「${title}」${refId} 用 by (game_type)（实际：${expr}）`);
  } else {
    ok(!/\bgame_type\b/.test(expr), `${file}「${title}」${refId} 不应出现 game_type（实际：${expr}）`);
  }
  const key = `${file}\u0000${title}`;
  const expected = byPanel.get(key) ?? new Set();
  expected.add(refId);
  byPanel.set(key, expected);
}
for (const [key, expected] of byPanel) {
  const [file, title] = key.split('\u0000');
  const dash = dashboards.get(file);
  const panel = dash?.panels?.find((p) => p.title === title);
  const actual = new Set((panel?.targets ?? []).map((t) => t.refId));
  ok(
    actual.size === expected.size && [...expected].every((r) => actual.has(r)),
    `${file}「${title}」target refId 集合严格等于白名单（实际 ${[...actual].join(',')}；期望 ${[...expected].join(',')}）`,
  );
}

if (failures.length) {
  console.error(`monitoring verify: ${failures.length} FAILED / ${checks} checks`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log(`monitoring verify: ${checks} checks passed`);
