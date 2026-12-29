# 全玩法平台完备性收口实现计划（2026-12-30）

> 依据：`docs/superpowers/specs/2026-12-30-platform-completeness-closure-design.md`（已过设计对抗审查）。
> 流程：每任务 TDD（红 → 绿 → 提交）；不夹带无关重构。
> 提交尾行：`Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。

## Global Constraints

- 本环境无 `pnpm`：用 `npm -C <pkg> test` / `npm -C <pkg> run lint` / `node scripts/...`。
- 协议/共享改动后先 build：`npm -C packages/protocol run build`（必要时 `packages/shared`）再跑依赖 dist 的测试/探针。
- 麻将记录侧时间列 `ended_at` 是 BIGINT epoch ms ⇒ 绑 **number**；`user_devices.last_seen_at`/`currency_ops.created_at`/ddz `ended_at` 是 DATETIME ⇒ 绑 **Date**。
- 麻将 `won` 列语义是“胡过”，所有统计胜口径统一 `score_change > 0 AND NOT JSON_CONTAINS(r.burn, JSON_OBJECT('seat', p.seat))`。
- 新配置键追加在 `CONFIG_KEYS` 末尾；新增迁移类名必须带 13 位时间戳后缀。
- 不新增 `GameType`、不改告警 PromQL 表达式。
- 每个任务一 commit；工作区原有无关改动不提交。

---

## Task 1（S1a）：麻将 C2 记录↔资金对账 + 变体费率

**Files**
- `packages/currency-service/src/reconcile/records-reconcile.sql.ts`
- `packages/currency-service/src/reconcile/records-reconcile.service.ts`
- `packages/currency-service/src/config/config-cache.service.ts`
- 测试：`packages/currency-service/test/records-reconcile.test.ts`、`config-cache.test.ts`、`test/helpers/fake-currency-db.ts`

**步骤（TDD）**
1. `records-reconcile.sql.ts` 追加：
   ```ts
   export const RECORDS_RECONCILE_MAHJONG_SQL =
     'SELECT p.id AS player_id, r.id AS record_id, r.room_code, r.game_version, ' +
     "'mahjong' AS game_type, r.mode, r.base_score, r.ended_at, p.user_id, p.is_robot, " +
     'p.robot_id, p.money_delta, p.score_change, r.variant ' +
     'FROM game_records_mahjong r JOIN game_record_players_mahjong p ON p.record_id = r.id ' +
     'WHERE r.ended_at >= ? AND r.ended_at < ? AND p.id > ? ' +
     'ORDER BY p.id ASC LIMIT ?';
   ```
2. service：
   - `RecordsReconcileRoundResult.byGame` 加 `mahjong: RecordsReconcileCounts`；
   - `RecordAgg.source` 加 `'mahjong'`，加 `variant: string | null`；
   - `runSnapshot` 取 `mahjong`（`[marginFrom, marginTo]` number）；返回对象加 `mahjong`；
   - `classify` 入参加 `mahjong`；记录循环加 `[data.mahjong, 'mahjong', 'mahjong']`；`variant` 存 `raw.variant == null ? null : String(raw.variant)`；
   - `recordKeyOf` 对 mahjong 沿用 `${gameType}:${room}:${version}`；
   - `percentsCache` 键 `${gameType}:${variant ?? ''}`；`percentsOf(gameType, variant)` 调 `configCache.entryFeePercents(gameType, variant)`；C1 传 `record.variant`；
   - `byGame` 加 `mahjong: countsOf(buckets.mahjong, configUnavailable.mahjong)`；`totals` 四项相加改三项；`configUnavailable` 三项或；指标/`logSamples`/`logRound` 循环改 `['doudizhu','paodekuai','mahjong']`。
3. `config-cache.service.ts`：`entryFeePercents(gameType, variant?: string | null)`：
   - mahjong：`variant == null || variant === ''` ⇒ `'xzdd'`；`!isMahjongVariant(variant)` ⇒ `null`；key `game.levels.mahjong.<v>`；不存在/非法 ⇒ `null`；
   - 其余保持现逻辑（pdk/ddz）。
4. fake DB：`FakeRecordRow.table` 加 `'mahjong'`，支持 `variant` 字段；SQL 分发按导入常量 `RECORDS_RECONCILE_MAHJONG_SQL`。
5. 测试（红→绿）：
   - `records-reconcile.test.ts`：SQL 全文独立誊写 `toBe`；参数类型断言（mahjong 两参 number）；注入麻将 gold 记录 + 对应 op/flow 无错；无 op ⇒ `byGame.mahjong.missingOps`；金额不符 ⇒ `amountMismatch`；台费按变体（`game.levels.mahjong.xzdd` 10% vs `xlch` 0）判 `entryFeeSuspect`/`entryFeeUnknown`；旧行 variant NULL ⇒ xzdd 档位；未知 variant ⇒ `configUnavailable=1`；JSON round 类型增加 mahjong。
   - `config-cache.test.ts`：麻将变体各取各自 `game.levels.mahjong.<v>`；NULL/缺失 → xzdd；非法变体 → null；pdk/ddz 行为不变。
6. 跑 `npm -C packages/protocol run build && npm -C packages/currency-service test -- test/records-reconcile.test.ts test/config-cache.test.ts` 与 `npm -C packages/currency-service run lint`。
7. Commit：`feat(currency): 麻将记录接入资金对账并支持变体台费费率`。

---

## Task 2（S1b）：麻将记录保留期清理

**Files**
- `packages/user-service/src/records/records-cleanup.service.ts`
- 测试：`packages/user-service/test/records-cleanup.test.ts`

**步骤（TDD）**
1. 红测：fake DB `DELETE_RE` 增两表；注入麻将两表已过保留期行；断言先删 `game_record_players_mahjong` 后 `game_records_mahjong`（cutoff 为 number）、`records_rows_deleted_total{game_type="mahjong"}` 增长、`information_schema` 参数 8 表含麻将两张。
2. 实现：
   - `deleteBatches` 表名联合加 `'game_record_players_mahjong' | 'game_records_mahjong'`；
   - `runCleanupInner` 增 `mahjongPlayers`/`mahjongRecords`（`cutoff.getTime()`），计入 totals，`incGame(recordsRowsDeletedTotal, 'mahjong', mahjongRecords)`；
   - `SAMPLED_TABLES` 加两表、SQL 占位符 `?,` ×8。
3. 跑 `npm -C packages/user-service test -- test/records-cleanup.test.ts` 与 `npm -C packages/user-service run lint`。
4. Commit：`feat(records): 麻将记录接入保留期清理与表体积采样`。

---

## Task 3（S2a）：麻将 C3 资金异常扫描

**Files**
- `packages/user-service/src/risk/fund-scan.ts`
- `packages/user-service/src/risk/scan.service.ts`（失败 scope 两处循环）
- 测试：`packages/user-service/test/fund-scan.test.ts`、`risk-scan.test.ts`

**步骤（TDD）**
1. 红测：`fund-scan.test.ts` 新增 4 条 SQL 全文断言（独立誊写）：
   - `FUND_SAME_DEVICE_MAHJONG_SQL`：`game_record_players_mahjong` 自连接 + `game_records_mahjong` + `user_devices`，`a.user_id < b.user_id`，`a.is_robot = 0 AND b.is_robot = 0`，`r.mode IN ('random','gold')`，`d.last_seen_at >= ?`；params `[from7dMs, nowMs, from7d, from7d, min, limit]`；
   - `FUND_PAIR_MAHJONG_SQL`：`r.player_count = 2`，`a/b.is_robot = 0`，`NOT EXISTS (... is_robot=1)`，胜式 `CASE WHEN a.score_change > 0 AND NOT JSON_CONTAINS(r.burn, JSON_OBJECT('seat', a.seat)) THEN 1 ELSE 0 END`，净赢 `SUM(a.money_delta)`；params 全 number；
   - `FUND_RAKE_COUNTS_MAHJONG_SQL` / `FUND_WIN_REFS_MAHJONG_SQL`：`mode='gold'`、`p.is_robot=0`、refs 同胜式 + `ORDER BY p.id ASC`；params number。
   - fake DB 注入麻将行 → sameDevice / pairWinRate / pairFrequency / highRake 命中；麻将查询抛错 ⇒ `degradedGames` 仅含 mahjong；ops 失败 ⇒ 三玩法降级；ref 与 ddz/pdk 冲突整条剔除。
   - 顺序断言更新：麻将 4 条位于 `refsPdk` 之后、`FUND_OPS_SQL` 之前（`queries` 索引同步）。
2. 实现：
   - `FundScope = 'doudizhu' | 'paodekuai' | 'mahjong' | 'ops'`；
   - 4 条 SQL 常量（见上，带 `MAX_EXECUTION_TIME`、确定性 ORDER/LIMIT）；
   - `degrade('mahjong')`；`ops` 降级三玩法；
   - 采集 4 条（顺序钉死）；`addPairSignals(pairMahjongRows, 'mahjong')`；`rakeByGame` 加 mahjong；
   - ref 冲突：三组 `refKeyOf` 取交集剔除冲突 ref（`refsDdzAll`、`refsPdk`、`refsMahjong`）；
   - `degradedGames` 过滤三玩法。
3. `scan.service.ts`：`onModuleInit` 与轮末 `riskFundScanRoundFailures` 循环 scope 增 `mahjong`。
4. 跑 `npm -C packages/user-service test -- test/fund-scan.test.ts test/risk-scan.test.ts` 与 lint。
5. Commit：`feat(risk): 麻将接入 C3 资金异常扫描`。

---

## Task 4（S2b）：麻将独立风控阈值配置键

**Files**
- `packages/protocol/src/config.ts`、`config.test.ts`、`mahjong/{ermj-rules,profile,sx-protocol}.test.ts`
- `packages/config-service/src/migrations/1799900000000-MahjongRiskConfig.ts`、`test/*`
- `packages/user-service/src/config/config-cache.service.ts`、`risk/scan.service.ts`、测试
- `admin/app.js`、`scripts/verify-admin-static.mjs`、`scripts/admin-config-tabs-probe.mjs`
- `docs/games/mahjong.md`

**步骤（TDD）**
1. 红测（protocol）：`CONFIG_KEYS` 末尾含两键（在 `auth.registerEnabled` 之后），长度 190；`parseConfigValue` 两键校验（复用 winRate/minGames）；更新有序清单与 `slice(-39)` 断言；更新 188→190 的测试锚点。
2. 实现 protocol：`CONFIG_KEYS` 末尾追加两键（带注释），`GAME_RISK_WIN_RATE_KEYS`/`GAME_RISK_MIN_GAMES_KEYS` 纳入；build。
3. config-service：新迁移 `MahjongRiskConfig1799900000000`（upsert `INSERT IGNORE` 种子 0.8/100，version = max(全表 MAX,1)，down 删两键）；更新 `admin.controller.test.ts`（187 文案可选）、`migration.test.ts` 新增本迁移断言、`helpers/config-probe.ts` SEED + `platform-config.service.test.ts` SEED 副本与长度 190；跑 config-service 测试。
4. user-service：`ConfigCacheService` 增 `riskMahjongWinRateThreshold()` / `riskMahjongMinGames()`（存在非法 ⇒ 代码默认；缺失 ⇒ 斗地主 getter）；`scan.service.ts` 每轮读取并用于 `mjHit`；补 `config-cache.test.ts`、`risk-scan.test.ts`（麻将阈值命中/非法回退）断言。
5. admin：`CONFIG_IA` 的「风控安全」域在 `deviceMatch` 后、`clientGate` 前新增 `{ id: 'mahjongRisk', name: '麻将风控检测', keys: ['game.mahjong.risk.winRateThreshold','game.mahjong.risk.minGames'] }`；`CONFIG_NOTES` 两条；`CONFIG_CONTROLS` 两条（number/step 0.01）；`verify-admin-static.mjs` 计数 172→174、153→155、risk 域页签精确断言更新；`admin-config-tabs-probe.mjs` SNAPSHOT/断言更新。
6. 文档：`docs/games/mahjong.md` §8 键数 188→190（并同步任何 doc-sync 锚点）。
7. 跑 protocol/config-service/user-service/admin 校验与 lint。
8. Commit：`feat(config): 新增麻将独立风控阈值配置键并接入扫描与后台`。

---

## Task 5（S2c）：风控详情麻将按变体/人数拆分

**Files**
- `packages/user-service/src/risk/admin-risk.service.ts`（+ `RiskUserDetail` 类型）
- `admin/app.js`
- 测试：`packages/user-service/test/risk-admin.test.ts`、`scripts/verify-admin-static.mjs`（如需）

**步骤（TDD）**
1. 红测：`RISK_STATS_MAHJONG_SQL` 全文改为 `SELECT COALESCE(r.variant,'xzdd') AS variant, r.player_count AS player_count, COUNT(*)... GROUP BY COALESCE(r.variant,'xzdd'), r.player_count`；fake DB 返回多行（含 NULL 与 `'xzdd'` 合并一组、tdh 2/4 分组）；断言 `byGame.mahjong` 保留 aggregates 且新增 `byVariant` 数组（升序、空表 `[]`）；同步既有整对象断言与 SQL 誊写。
2. 实现：service 汇总 `byVariant`；`RiskUserDetail.stats.byGame.mahjong` 加 `byVariant: Array<{ variant: string; playerCount: number; games: number; wins: number; winRate: number }>`；admin `renderRiskDetail` 增一行“麻将分变体”（可选链防御）。
3. 跑 `npm -C packages/user-service test -- test/risk-admin.test.ts`、`node scripts/verify-admin-static.mjs`、lint。
4. Commit：`feat(risk): 风控详情麻将按变体与人数拆分统计`。

---

## Task 6（S3a）：推倒胡二人场牌桌路由 + 规则摘要

**Files**
- `apps/client/src/pages/table/table.vue`
- `apps/client/src/components/table/mahjong/{MahjongBoard.vue,MahjongBoard2P.vue}`
- `apps/client/src/components/GameRuleDialog.vue`
- `packages/protocol/src/mahjong/rule-summary.ts`、`rule-summary.test.ts`
- 测试：`apps/client/test/mahjong-board.test.ts`/`mahjong-tdh-client.test.ts`/`game-rule-dialog.test.ts`

**步骤（TDD）**
1. 红测（protocol）：`buildMahjongRuleSummary(rules, 'tdh', 2)` 含 `二人场：买马 4 张 · 鬼牌 花牌`（取 `t.twoPlayer`，无则默认）；`playerCount=4`/未传不含该行；`buildMahjongRuleSummaryCompact` 同理（如设计需要，至少 tdh 2p 加“买马/鬼牌”摘要）。
2. 实现：
   - rule-summary 两个函数签名加 `playerCount?: number`；tdh 分支在 `playerCount === 2` 时取 `tp = t.twoPlayer ?? DEFAULT_TDH_TWO_PLAYER_RULES`，追加 `· 二人场：买马 ${tp.maCount} 张 · 鬼牌 ${ghostLabel(tp.ghost?.mode)}`（`ghostLabel` 本地映射）；
   - `MahjongBoard.vue` 两处摘要调用传 `props.view?.playerCount`；
   - `GameRuleDialog.vue` 计算 playerCount：view 来源 `raw.playerCount`、room 来源 `raw.maxPlayers === 2 ? 2 : 4`、global=4；传给 `buildMahjongRuleSummary`；
   - `MahjongBoard2P.vue` 变体取 `props.view?.variant ?? 'ermj'`；`table.vue` 条件改为 `mahjongView?.variant === 'ermj' && mahjongView?.playerCount === 2`。
3. 客户端测试：tdh 2p 视图渲染 `MahjongBoard`（非 Board2P）；规则弹层 2p 显示买马/鬼牌；ermj 仍渲染 Board2P。
4. 跑 `npm -C packages/protocol run build && npm -C packages/protocol test -- src/mahjong/rule-summary.test.ts && npm -C apps/client test -- test/mahjong-tdh-client.test.ts test/mahjong-board.test.ts test/game-rule-dialog.test.ts` 与 `npm -C apps/client run lint`。
5. Commit：`fix(client,protocol): 推倒胡二人场使用通用麻将牌桌并补二人规则摘要`。

---

## Task 7（S3b）：推倒胡好友房表单补买马/鬼牌

**Files**
- `apps/client/src/pages/game/game.vue`
- 测试：`apps/client/test/friend-room-rules.test.ts` / `mahjong-tdh-client.test.ts`

**步骤（TDD）**
1. 红测：加载 tdh 快照 `twoPlayer.maCount=2, ghost.mode='hongZhong'` ⇒ 表单显示/提交 diff 正确；修改 maCount/鬼牌 ⇒ payload `{ tdh: { maCount: N, ghost: { mode } } }`；越界/非法拦截；未改动不提交。
2. 实现：`TdhFormState` 加 `maCount: number | string`、`ghostMode: TdhGhostMode`；默认/加载取 `tdhSrc.twoPlayer ?? DEFAULT_TDH_TWO_PLAYER_RULES`；校验 `validInt(maCount, 0, 8)` 与枚举；payload diff 写 `tdhOut.maCount` / `tdhOut.ghost = { mode }`；模板在 tdh 表单加两个控件（数字 + select，`data-field="maCount"` / `data-field="ghostMode"`，文案标“二人场”）。
3. 跑客户端定向测试与 lint。
4. Commit：`feat(client): 推倒胡好友房支持买马与鬼牌规则配置`。

---

## Task 8（S4）：管理后台玩家统计/最近对局接入麻将

**Files**
- `packages/user-service/src/players/admin-players.service.ts`
- `admin/app.js`
- 测试：`packages/user-service/test/admin-players.test.ts`、`scripts/admin-players-probe.mjs`、`scripts/verify-admin-static.mjs`

**步骤（TDD）**
1. 红测：`makeService` 增麻将查询分支；断言列表 games/wins/lastActive 含麻将、`recentGames` 含麻将行（`gameType:'mahjong'`, `variant` COALESCE xzdd, `playerCount`, `won` 用 score_change>0 && 非 burn），合并排序与截断；旧行 variant NULL 回落 xzdd。
2. 实现：
   - `PLAYERS_FROM_SQL` 增 `mg` LEFT JOIN；`LAST_ACTIVE_MS_EXPR` 加 `COALESCE(mg.last_game_ms,0)` 与 NULL 判断；
   - `enrich` 增麻将查询（`games`/`wins` 表达式，`MAX(p.ended_at) AS last_game_ms`）并合并；
   - `recentGames` 增麻将查询与映射（`role: null`、`won` 表达式、`variant: COALESCE(r.variant,'xzdd')`、`playerCount`），返回类型加 `'mahjong'` 与 `variant?: string`；
   - `admin/app.js`：`gameLabelText(gameType, playerCount, variant)` 支持麻将 7 变体标签与二人后缀；玩家最近对局调用传 `variant`；玩家列表/汇总无需改列。
3. 跑 `npm -C packages/user-service test -- test/admin-players.test.ts`、`node scripts/verify-admin-static.mjs`、`node scripts/admin-players-probe.mjs`（若需真栈则只跑静态闸）；lint。
4. Commit：`feat(admin): 玩家统计与最近对局接入麻将`。

---

## Task 9（S5）：运维文档与 CI 探针收口

**Files**
- `docs/ops/emergency-playbook.md`
- `docs/ops/first-deploy.md`
- `docs/ops/entry-fee-reconcile.md`
- `deploy/monitoring/prometheus/rules/ftl-alerts.yml`
- `packages/user-service/src/risk/risk.metrics.ts`
- `scripts/ci.sh`

**步骤**
1. 文案/文档更新（见 spec D10）：六→七变体；scope 文案补 mahjong；台费对账手册补 ddz2p/麻将 UNION 段并改 §三 `game_type` 文案；risk.metrics 描述同步。
2. `scripts/ci.sh` 在 admin 静态校验后追加：build protocol 后依次运行 `admin-tdh-rules-form-probe.mjs`、`admin-hz-rules-form-probe.mjs`、`admin-sx-rules-form-probe.mjs`、`admin-ermj-rules-form-probe.mjs`（若 CI 无真栈，参照现有 admin probe 运行方式；若探针需要真栈则只加静态可跑部分并说明——实现前先核对探针是否依赖服务，依赖则改动为仅加 package.json 已有调用并在 ci 中按现有 probe 方式执行）。
3. 回归：`node scripts/verify-admin-static.mjs`、`node scripts/verify-monitoring.mjs`、`node scripts/verify-admin-config-tabs`（若为脚本）、`bash -n scripts/ci.sh`。
4. 偏差台账登记后续片：conformance 新键面与 ddz2p 切片、财务变体维度、增长体系。
5. Commit：`docs(ops): 补全麻将运维文案与后台探针 CI 接入`。

---

## 回归命令与预期

- `npm -C packages/protocol run build && npm -C packages/protocol test`（含 config/rule-summary/doc-sync）
- `npm -C packages/currency-service test`
- `npm -C packages/config-service test`
- `npm -C packages/user-service test`
- `npm -C apps/client test` + `npm -C apps/client run lint`
- `node scripts/verify-admin-static.mjs`、`node scripts/admin-config-tabs-probe.mjs`、`node scripts/verify-monitoring.mjs`
- `git status` 干净（除 docs 计划本文件）

## 计划审查记录

### 独立对抗审查（2026-12-30）

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| 1 | 阻断 | admin 静态闸还有 `protoSet 188→190`、`NUMBER_SUFFIX` 两键、`entries 153→155`、`numberKeys 56→58`、risk 域页签断言与 probe SNAPSHOT 未列全 | 已按发现补齐；`verify-admin-static` 1056 项、`admin-config-tabs-probe` 全绿 |
| 2 | 高 | `risk-scan` 的 `makeScanConfig` 未加新 getter（会全量 TypeError）；标题仍写 C3 十二条 | 已补两个 vi.fn（默认回落斗地主）并更新标题/新增独立阈值用例 |
| 3 | 高 | `admin-risk` 分组结果需 JS 汇总/排序；SQL 须保留 WHERE/NOT EXISTS；既有整对象断言需更新 | 实现改为 Map 按 `(variant,playerCount)` 合并 + 排序；SQL 全文同步；补乱序多行/NULL 合并用例 |
| 4 | 高 | `GameRuleDialog` 人数来源：view 用 `playerCount`、room 用 `maxPlayers`、global=4 | 已按 ctx 来源实现并补 room(maxPlayers=2)+全局回落用例 |
| 5 | 高 | tdh 静态 fallback 早返回导致 2 人无配置不显示二人场；`!rules` 分支需补 | 已改 rule-summary 静态分支按 `playerCount===2` 追加默认二人场段，并补正负测试 |
| 6 | 高 | 客户端 tdh 表单类型/RuleSelect 显式 string 回调/加载与重置同步 | 已 import `DEFAULT_TDH_TWO_PLAYER_RULES`/`MAHJONG_TDH_GHOST_MODES`/`TdhGhostMode`，用 `:model-value` + `setRuleField`，加载/默认/重置同步；补未改/越界/重置用例 |
| 7 | 高 | admin-players 假库分支顺序会导致假绿；需断言 SQL 口径 | 假库增显式麻将分支；测试断言 SQL 含 `score_change > 0`/`JSON_CONTAINS`/`COALESCE(r.variant,'xzdd')` 且不含 `p.won`/`SUM(p.won)`；probe 增麻将行标签断言 |
| 8 | 高 | 四个 admin 表单探针为纯 jsdom/源码，可直接进 CI | 已无条件加入 `scripts/ci.sh`（npm run） |
| 9 | 低 | Task1 已提交实现与 spec D1 描述差异、Task2 返回计数断言 | 保留实现校验位置（config-cache+service），后续文档一致；Task2 测试已断言 metric/顺序/8 表与返回计数 |
| 10 | 低 | PDK 对子无 `NOT EXISTS` 的口径文案 | 已按实际口径区分（麻将对子排除整局机器人；DDZ2/PDK 维持原状） |
| 11 | 低 | `slice(-41)`、doc-sync、`CONFIG_CONTROLS` step、迁移类名 | 均按发现执行（迁移类 `MahjongRiskConfig1799900000000`，无函数导出） |
| 12 | 低 | 客户端测试判别力 | 补 `toBe` 旧输出回归、ghost 六值参数化测试、table.vue 路由断言与 MahjongBoard 2p 摘要实测 |
| 13 | 低 | 台费对账手册 BIGINT 转换与 scope 文案 | 已补 ddz2p/麻将 UNION（`FROM_UNIXTIME(ended_at/1000)`）与 §三 `mahjong` 文案 |
| 14 | 低 | conformance slice-35/20/37 与实现不同步 | 已同步 `GAMES` 含 mahjong、`byGame.mahjong` 类型、`isRiskKey` 加 `game.mahjong.risk.`、RISK_SEED 17→19、slice-37 scope 循环含 mahjong |

结论：阻断与高优先级项均已按修订落地；进入实现并完成全量回归。

## 执行状态（2026-12-30）

- [x] Task 1 麻将对账/费率：commit `017ad94`
- [x] Task 2 记录清理：commit `e95edc6`
- [x] Task 3 麻将 C3：commit `bbd18e7`
- [x] Task 4 麻将风控阈值键 + 后台：commit `1a3ceaa`（含 `admin-config-tabs-probe`/`verify-admin-static` 同步）
- [x] Task 5 风控详情麻将分变体：commit `1fa97d0`
- [x] Task 6 推倒胡 2 人牌桌路由/规则摘要：commit `bc595ec`
- [x] Task 7 推倒胡好友房买马/鬼牌：commit `d70e464`
- [x] Task 8 后台玩家统计/最近对局接入麻将：commit `7a2aa56`
- [x] Task 9 运维文档/CI/conformance 口径：commit `c634beb`
- [x] 布局门禁下拉计数更新：commit `7e5c3ce`
- 全量回归：protocol 552 / currency 624 / config-service 524 / user-service 529 / client 2577（1 项门禁更新后复跑绿）/ shared doc-sync 22；`verify-admin-static` 1056、admin probes 全绿、`verify-monitoring` 303；conformance `tsc` 通过。

### 后续片（登记，不在本切片）
- 增长体系（签到/任务/首充/分享/Elo/排行/推送/公告）与支付渠道扩展：产品决策。
- 财务流水/佣金按变体/人数拆分（需 schema/协议扩展）。
- ddz2p / 麻将各变体真栈 conformance 新切片与基线回填（需 Docker 权威轮）。
- 监控指标增加 `variant/player_count` 标签维度（影响序列基数与告警表达式）。
- 麻将机器人 AI / 合法出牌提示枚举 / 字牌语音：玩法增强。

## 代码审查记录

### 独立代码审查（2026-12-30，`3a9496d..HEAD`）

结论：**无 Critical / Important**；SQL/列名/参数类型、fail-closed 边界（未知麻将变体 → configUnavailable、三组 ref 冲突剔除）、配置键计数闸、客户端路由与表单 diff 均核对通过。Minor 发现与处置：

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| 1 | Minor | 麻将 `minGames` 阈值独立性测试未区分（两断言同传 100） | 已补 `minGames=500/mahjongMinGames=100` 与反向用例 |
| 2 | Minor | 鬼牌重置测试选的是默认值 `flowers`（未真正偏离基线） | 已改为先选 `hongZhong` 再重置回 `flowers` |
| 3 | Minor | `GameRuleDialog` view 路径人数未测 | 已补 tdh 2 人 view 快照用例 |
| 4 | Minor | `admin-risk` 丢弃未知 `player_count` 行导致潜在少计 | 已改为保留并记 WARN（不再静默丢弃） |
| 5 | Minor | 后台麻将标签 4 人也加「（4 人）」后缀 | 已按 spec 仅 2 人追加；跑得快标签恢复原样 |
| 6 | Minor | 鬼牌 `fanDouble` 表单「翻倍鬼」与摘要「翻倍」不一致 | 已统一为「翻倍」 |
| 7 | Minor | `LAST_ACTIVE_MS_EXPR` 新 SQL 仅字符串断言，无真实合并排序用例 | 登记为已知边界（真栈 conformance 后续片覆盖） |
| 8 | Minor | 若干「两玩法/187 键/六变体」陈旧注释 | 已修正对应注释与测试标题；`docs/design.md` 键清单更新登记后续片 |

复核：受影响单测（user-service 165 / client 58）、`verify-admin-static` 1056、`admin-players-probe` 全绿；lint/vue-tsc 干净。