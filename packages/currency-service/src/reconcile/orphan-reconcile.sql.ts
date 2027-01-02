// packages/currency-service/src/reconcile/orphan-reconcile.sql.ts
/**
 * 孤儿绑定/孤儿钱包只读对账 SQL（第十四批；管理面只读端点 `GET /api/admin/wallet/reconcile/orphans[.csv]`）。
 *
 * 口径（与 `docs/ops/first-deploy.md` 同库 JOIN）：
 *  - 孤儿绑定 = `agent_bindings.owner_id` 无 `users` 行；
 *  - 孤儿钱包 = `currency_accounts.owner_id` 无 `users` 行且 `owner_type = 'user'`（排除 robot 等）；
 *  - **15 分钟在途时窗**（默认）：`agent_bindings` 先于 `users` 行写入、`currency_accounts` 在
 *    `signup_grant` apply 时先建行（注册 pending TTL 10 分钟）⇒ 默认只看旧于 15 分钟的行，
 *    避免把在途注册误报为孤儿；`includeFresh=true` 时去掉时窗（输出仍带 ageSeconds 供人工辨别）。
 *  - `currency_accounts` 无 `created_at`，以 `updated_at` 作新鲜度代理。
 *  - **全部只读 SELECT**（无 INSERT/UPDATE/DELETE/DDL）；不自动清理/不改钱包/不自动回滚资金。
 */
export const ORPHAN_FRESH_WINDOW_MINUTES = 15;

const BINDINGS_BASE =
  'SELECT b.`owner_id` AS `ownerId`, b.`agent_id` AS `agentId`, b.`bound_at` AS `boundAt`, ' +
  'TIMESTAMPDIFF(SECOND, b.`bound_at`, NOW(3)) AS `ageSeconds` ' +
  'FROM `agent_bindings` b LEFT JOIN `users` u ON u.`id` = b.`owner_id` ' +
  'WHERE u.`id` IS NULL';
const BINDINGS_FRESH =
  ` AND b.\`bound_at\` < NOW(3) - INTERVAL ${ORPHAN_FRESH_WINDOW_MINUTES} MINUTE`;
const BINDINGS_ORDER = ' ORDER BY b.`bound_at` DESC, b.`owner_id` ASC LIMIT ?';

const BINDINGS_COUNT_BASE =
  'SELECT COUNT(*) AS `total` FROM `agent_bindings` b LEFT JOIN `users` u ON u.`id` = b.`owner_id` ' +
  'WHERE u.`id` IS NULL';
const BINDINGS_COUNT_FRESH =
  ` AND b.\`bound_at\` < NOW(3) - INTERVAL ${ORPHAN_FRESH_WINDOW_MINUTES} MINUTE`;

const WALLETS_BASE =
  'SELECT a.`owner_id` AS `ownerId`, a.`balance` AS `balance`, a.`updated_at` AS `updatedAt`, ' +
  'TIMESTAMPDIFF(SECOND, a.`updated_at`, NOW(3)) AS `ageSeconds` ' +
  'FROM `currency_accounts` a LEFT JOIN `users` u ON u.`id` = a.`owner_id` ' +
  "WHERE a.`owner_type` = 'user' AND u.`id` IS NULL";
const WALLETS_FRESH =
  ` AND a.\`updated_at\` < NOW(3) - INTERVAL ${ORPHAN_FRESH_WINDOW_MINUTES} MINUTE`;
const WALLETS_ORDER = ' ORDER BY a.`owner_id` ASC LIMIT ?';

const WALLETS_COUNT_BASE =
  'SELECT COUNT(*) AS `total` FROM `currency_accounts` a LEFT JOIN `users` u ON u.`id` = a.`owner_id` ' +
  "WHERE a.`owner_type` = 'user' AND u.`id` IS NULL";
const WALLETS_COUNT_FRESH =
  ` AND a.\`updated_at\` < NOW(3) - INTERVAL ${ORPHAN_FRESH_WINDOW_MINUTES} MINUTE`;

/** 孤儿绑定列表（默认 15 分钟在途时窗）。参数 `[limit]`。 */
export const ORPHAN_BINDINGS_LIST_SQL = `${BINDINGS_BASE}${BINDINGS_FRESH}${BINDINGS_ORDER}`;
/** 孤儿绑定列表（`includeFresh=true`：无时窗）。参数 `[limit]`。 */
export const ORPHAN_BINDINGS_LIST_FRESH_SQL = `${BINDINGS_BASE}${BINDINGS_ORDER}`;
/** 孤儿绑定总数（默认时窗）。无参数。 */
export const ORPHAN_BINDINGS_COUNT_SQL = `${BINDINGS_COUNT_BASE}${BINDINGS_COUNT_FRESH}`;
/** 孤儿绑定总数（`includeFresh=true`）。无参数。 */
export const ORPHAN_BINDINGS_COUNT_FRESH_SQL = BINDINGS_COUNT_BASE;

/** 孤儿钱包列表（`owner_type='user'`；默认 15 分钟时窗）。参数 `[limit]`。 */
export const ORPHAN_WALLETS_LIST_SQL = `${WALLETS_BASE}${WALLETS_FRESH}${WALLETS_ORDER}`;
/** 孤儿钱包列表（`includeFresh=true`）。参数 `[limit]`。 */
export const ORPHAN_WALLETS_LIST_FRESH_SQL = `${WALLETS_BASE}${WALLETS_ORDER}`;
/** 孤儿钱包总数（默认时窗）。无参数。 */
export const ORPHAN_WALLETS_COUNT_SQL = `${WALLETS_COUNT_BASE}${WALLETS_COUNT_FRESH}`;
/** 孤儿钱包总数（`includeFresh=true`）。无参数。 */
export const ORPHAN_WALLETS_COUNT_FRESH_SQL = WALLETS_COUNT_BASE;
