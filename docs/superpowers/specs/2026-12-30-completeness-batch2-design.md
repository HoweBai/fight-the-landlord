# 全玩法完备性第二批（2026-12-30 夜）：风控分桶 / 财务维度 / 监控标签 / conformance

> 范围裁决（用户）：只做技术缺口 1–4；增长体系单独立项。
> 上游：`2026-12-30-platform-completeness-closure-design.md` 与复审结论。
> 流程：`docs/dev-process.md`。

## 1. 背景

上一批已闭合麻将 C2/C3/清理/玩家统计/推倒胡 2 人客户端。剩余技术缺口：

1. 麻将胜率扫描仍把 7 变体与 2/4 人合并成一个样本，阈值只有全局两键；风控详情已分桶但扫描/告警不区分。
2. 财务流水/结算/台费漏收与代理贡献只有 `game_type` 三值，无麻将变体/人数维度；`currency_ops`/`currency_entry_fee_skips` 无对应列。
3. 业务监控（开局/结算/资金结算/台费漏收）只带 `game_type` 标签，2/3/4 人与麻将 7 变体混桶；看板/告警无法按模式拆。
4. 真栈 conformance 缺二人斗地主切片，麻将 tdh/sx/hz/xzdd 切片仅免费场最小链路。

## 2. 范围

### 2.1 做

| 片 | 内容 |
|---|---|
| S1 麻将风控分桶 | `RISK_WIN_RATE_MAHJONG_SQL` 按 `COALESCE(r.variant,'xzdd')` + `r.player_count` 分组；扫描按桶判定，新增 `game.mahjong.risk.player2.*` / `player4.*` 4 键（回退全局麻将→斗地主）；reasons 带 variant/playerCount；配置/迁移/后台/测试同步 |
| S2 财务/代理变体与人数 | `currency_ops`、`currency_entry_fee_skips` 新增 `game_variant`/`player_count` 列；协议 `CurrencyApplyRequest`/`CurrencyEntryFeeSkipRequest` 可选字段（不入 hash）；currency 落库；room-service 结算/台费/outbox 重放透传；财务列表/过滤/汇总（burnByGame、entryFeeSkipsByGame）按变体+人数；代理门户 overview 增 `byMode` 贡献拆分 |
| S3 监控模式标签 | `games_started_total`、`games_ended_total`、`currency_settle_result_total`、`entry_fee_skipped_total` 增 `variant`/`player_count` 标签；看板/告警/测试/滑块同步；保持 `game_type` 维度向后兼容（聚合表达式 `sum by (game_type, variant, player_count)`） |
| S4 conformance 同步与补齐 | 现有 slice-16/18/20/30/35/37 适配新标签与键面；新增 `slice-44-ddz2p`（2 人斗地主免费场建房/匹配/视图/配置/记录最小链路）；麻将 tdh/sx/hz/xzdd 切片补金币/好友/指标检查中可在复用驱动内确定性完成的部分 |

### 2.2 不做

- 增长体系（签到/任务/排行/ELO/推送/公告/首充）：用户裁决单独立项。
- 新外部通道、支付/退款流程扩展。
- 麻将机器人 AI / 提示枚举 / 字牌语音。
- 监控新增独立 per-variant 仪表盘文件（只在既有看板按标签拆分）。

## 3. 决策表

| # | 决策 | 理由/边界 |
|---|---|---|
| D1 | `RISK_WIN_RATE_MAHJONG_SQL`：`SELECT p.user_id, COALESCE(r.variant,'xzdd') AS variant, r.player_count AS player_count, COUNT(*) AS games, SUM(CASE WHEN p.score_change > 0 AND NOT JSON_CONTAINS(r.burn, JSON_OBJECT('seat', p.seat)) THEN 1 ELSE 0 END) AS wins ... GROUP BY p.user_id, COALESCE(r.variant,'xzdd'), r.player_count` | 与详情同口径；旧行 NULL 归 xzdd；variant/playerCount 归一 |
| D2 | 扫描 `byGame.mahjong` 改为数组 `{variant, playerCount, games, wins}`（按 variant+playerCount 合并）；按桶 `games > minGames && wins/games > threshold`；阈值读 `riskMahjongPlayerMinGames/riskMahjongPlayerWinRateThreshold(playerCount)`；未知 playerCount 行跳过 + WARN；任一桶命中 ⇒ `mjHit`，reasons 每命中桶一条（含 `variant`、`playerCount`）；指标仍 `game_type=mahjong` | 与 PDK 按人数设计同构；2 人/4 人基准差异大 |
| D3 | 新键 `game.mahjong.risk.player2.winRateThreshold/minGames`、`player4.*`（追加 `CONFIG_KEYS` 末尾 190→194）；迁移 `1799900000001-MahjongRiskPlayerCountConfig` 种子 0.8/100；user-service getter 回退链：playerN → 全局 `game.mahjong.risk.*` → 斗地主 → 默认；admin「麻将风控检测」页签增 4 键；计数闸 194/178/159/62/178 与 docs mahjong 194 同步 | 与 PDK playerN 键同形；保留既有全局键作回退 |
| D4 | `currency_ops` / `currency_entry_fee_skips` 增 `game_variant varchar(16) NULL`、`player_count tinyint NULL`（currency 迁移 `1799900000100-OpsModeColumns`）；不改老行（NULL）；索引复用 `game_type` 索引（不新增索引） | 最小 schema 扩展；旧数据 NULL 显示为未标注 |
| D5 | 协议 `CurrencyApplyRequest` 增 `gameVariant?: string`、`playerCount?: number`（不入 `currencyApplyHash`，旧 outbox 指纹不变）；`CurrencyEntryFeeSkipRequest` 同；校验：仅游戏相关 source 可带；`gameVariant` 必须合法麻将变体且 `gameType==='mahjong'`；`playerCount` 必须为 `supportsPlayerCount(gameType ?? 'doudizhu', n)` 支持的整数；`seat` 上限 0..2→0..3（仅 entryFeeSkip；cardCounterConsume 保持 0..2） | 显式可选保持滚动兼容；拒绝错误归属 |
| D6 | currency apply 落库新列（仅游戏相关 source；variant 仅麻将）；entryFeeSkip 落库新列；财务列表 select 新列 + `gameVariant`/`playerCount` 过滤（controller 白名单/校验）；`SUMMARY_BURN_BY_GAME_SQL`/`SUMMARY_SKIPS_BY_GAME_SQL` 按 `game_type, game_variant, player_count` 分组并返回 `gameVariant/playerCount`；admin UI/CSV 用组合标签 | 代理与财务均可按模式核对；source/day 汇总保持三玩法维度（不扩以免破坏既有 KPI） |
| D7 | room-service 透传：结算 apply（首发与 outbox 重放）带 `gameVariant`(麻将 variant) 与 `playerCount`；台费 apply/skip 带 variant + `room.maxPlayers`；`SettleOutboxEntry.playerCount` 已有，重放必传；旧 outbox 条目缺字段时不凭空补 variant（payload 不补；指标仍经 `modeLabels` 按玩法归一，不写 `player_count=3` 给麻将） | 旧 outbox 指纹兼容（字段不入 hash） |
| D8 | 代理门户 overview 增 `byMode: Array<{gameType, variant, playerCount, players, feeAmount, baseAmount}>`（`agent_revenue_events JOIN currency_ops o ON o.id = re.source_op_id WHERE re.agent_id = ?`，麻将 NULL `game_variant` 归一 xzdd 分组与排序）；财务/代理字段命名差异固定（财务 `gameVariant`、代理 `variant`）；agent 前端展示按玩法/模式行 | 只读 join，不新增代理表列 |
| D9 | 监控标签：`games_started_total`/`games_ended_total`/`currency_settle_result_total`/`entry_fee_skipped_total` 标签扩为 `game_type,variant,player_count`；值归一：非麻将 variant=''、麻将 variant 缺省='xzdd'；player_count 缺省按玩法默认（ddz3/pdk3/mahjong4）；`incGame` 调用传 labels；`games_ended` 从 event.record/result/seatViews 派生人数与变体 | 兼容旧查询：Grafana 表达式改 `sum by (game_type, variant, player_count)`；conformance 滑块用子集匹配的同步更新；告警表达式仍可聚合 |
| D10 | 看板 `02-business.json` 开局/结算、`05-currency.json` 结算结果与台费漏收 A 面板改为按 `game_type,variant,player_count` 分组并更新 legend；仅告警 `SettleDroppedByGame` 按模式分组（其指标在 D9 四指标内），`GameStartFailuresHigh`/`GameSettleFailures`/`entry_fee_conflict_total` 保持原维度 | 告警阈值不变，只增维度可见性 |
| D11 | conformance：slice-16/18/25 的 `seriesValue` 改为子集求和；slice-20 种子 19→23；slice-30 精确 3 标签；slice-31 按 gameType 求和；新增 slice-44-ddz2p（配置闸 12012→开启→2 人匹配→21 张视图→整局→记录 playerCount=2；ddz-driver 支持 playerCount=2）并在 baselines.full 登记保守下限 10；麻将 tdh/sx/hz 切片加 playerCount=4 断言（只增不减） | 本机无 Docker，新增/改动真栈切片只经 `tsc` 与纯函数单测验证，baseline 待权威轮回填（按既有 slice-40/41/42 先例登记） |

## 4. 测试判据

- S1：SQL 全文与分组断言；scan 多桶（xzdd 4p / tdh 2p / xlch 4p）按人数阈值分别命中，变体/人数进入 reason；config-cache 回退链；config 键计数 194/178/159/62/178 + 迁移 up/down；admin 探针与静态闸。
- S2：protocol 校验（gameVariant 非法/与 gameType 不匹配/playerCount 越界/非游戏 source 拒；合法通过）；hash 不变；apply/skip INSERT 含新列且 NULL 规则；财务 SQL 全文/行映射/过滤/汇总含变体+人数；代理 overview `byMode`；room-service settle/entry-fee/outbox 透传断言。
- S3：room-service 指标标签精确断言（开局/结算/资金结算/台费漏收四指标含 variant/player_count）；看板表达式/图例更新；`verify-monitoring` 通过；conformance slice-16 selectors 兼容。
- S4：`tools/conformance` `tsc` 通过；新增纯函数/driver 单测（若有）；不改动已回填基线值（新增 slice-44 基线按保守值登记）。

## 5. 风险

- 配置键计数闸跨 6+ 文件，遗漏即红；沿用上批清单。
- 财务 SQL 全文被测试钉死：WALLET_OPS_SELECT_BASE / SUMMARY_*_BY_GAME_SQL 改动需同步全部誊写与 fake DB。
- 监控标签变更影响现有单测/看板/告警/滑块：先改定义与调用点，再跑 room-service 全量修断言；PromQL 只看 `game_type` 的旧表达式仍可工作，但新表达式须经 verify-monitoring。
- `seat` 校验放宽到 0..3 属修复，需补 4 人麻将 skip 用例。
- 新 conformance slice 无法本机真栈跑：只做静态/单测验证并在计划中登记。

## 6. 涉及文件

- 协议/配置：`protocol/src/config.ts`、`config.test.ts`、`protocol/src/currency.ts`、`currency.test.ts`、`mahjong/*.test.ts`
- currency：`apply/apply.service.ts`、`migrations/1799900000100-OpsModeColumns.ts`、`skip/entry-fee-skip.service.ts`、`admin/finance-query.service.ts`、`admin/admin-finance.controller.ts`、`agent/agent-portal.service.ts`、相关迁移/测试、`config/config-cache.service.ts`
- room-service：`currency/settle.service.ts`、`rooms/rooms.start.ts`、`gateway/ws.gateway.ts`、`metrics/room.metrics.ts`、`currency/currency.client.ts`、测试
- user-service：`risk/scan.service.ts`、`config/config-cache.service.ts`、测试
- config-service：迁移 `1799900000001-MahjongRiskPlayerCountConfig.ts`、测试
- admin/monitoring/ops：`admin/app.js`、`agent/app.js`、`scripts/verify-admin-static.mjs`、`scripts/admin-config-tabs-probe.mjs`、`scripts/verify-monitoring.mjs`、`deploy/monitoring/grafana/dashboards/02-business.json`、`05-currency.json`、`deploy/monitoring/prometheus/rules/ftl-alerts.yml`
- conformance：`tools/conformance/src/slices/slice-16/18/20/30/35/37/40/41/42/43`、新增 `slice-44-ddz2p.ts`、`lib/ddz2-driver.ts`、`run.ts`、`baselines.json`

## 7. 方案对比

| 方案 | 结论 |
|---|---|
| A（推荐）：麻将按人数阈值 + 财务/代理 schema 小扩展 + 四指标标签 + conformance 增量 | 闭合 1–4，风险可控 |
| B：麻将按变体×人数 16 键 | 配置面膨胀且与 PDK 先例不一致；不采用 |
| C：监控全指标带模式标签 + 新看板 | 改动面过大；本批只做四个核心业务指标 |
| D：财务不落列、仅对账时 join 记录表 | 列表/汇总无法低成本过滤，且记录保留期后丢失；不采用 |

## 8. 审查记录

### 设计对抗审查（2026-12-30 夜，独立 reviewer）

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| 1 | 阻断 | slice-44 baseline 自相矛盾 | 明确同一提交登记 `slice-44-ddz2p: 10` 保守下限（§D11/§4/plan） |
| 2 | 阻断 | 财务新过滤键漏 api-gateway 严格白名单 | 已同步 `WALLET_OPS_QUERY_KEYS` 两键 + gateway 测试 + §6 |
| 3 | 高 | D10 告警/看板维度与 D9 指标范围不一致 | D10 收敛为四指标（SettleDroppedByGame + 02/05 对应面板）；其余不改 |
| 4 | 高 | 旧 outbox 指标归一与 payload 语义冲突 | 明确 payload 不补、指标经 modeLabels 归一；去掉 `?? 3`（麻将默认 4） |
| 5 | 高 | robot_pool 未透传模式 | 已给 ensureBots/afterSettle/applyFunding 增 variant/playerCount 并接线 |
| 6 | 高 | conformance 回归面清单不全 | 已列并修订 slice-16/18/25/20/30/31/19；按发现实现 |
| 7 | 高 | 监控标签缺省/非法值假绿 | `modeLabels` 强制校验归一；各路径精确标签断言更新 |
| 8 | 高 | playerCount 只校 2..4 未按玩法 | 改 `supportsPlayerCount`，补负例 |
| 9 | 高 | 夹具/测试/网关面遗漏 | 已逐一更新 fake DB、协议测试、财务测试、gateway 测试 |
| 10 | 低 | byMode 归一分组/字段命名 | SQL COALESCE 麻将 NULL→xzdd；契约差异登记 |
| 11 | 低 | controller gameVariant 只校长度 | 改 `isMahjongVariant`；后台 UI 过滤控件登记仅 API |
| 12 | 低 | S1 SQL 摘录省略 JOIN/过滤 | 实现保留完整 SQL；文档措辞校正 |
| 13 | 低 | seat 放宽范围 | 仅 entryFeeSkip 放宽 0..3，cardCounter 维持 0..2 |
| 14 | 低 | verify-monitoring 标题逐字 | 仅改 expr/legend 不改标题，303 项通过 |
| 15 | 低 | match_queue_length variant 语义不同 | 登记差异（新四指标 variant 全量具名，非空串语义） |
| 16 | 低 | 麻将切片增补过虚 | 固定为 playerCount=4 断言（只增不减，不改基线数值） |

结论：2 阻断与 6 高项全部处置；实现已按修订执行并完成定向全量回归。

### 实现偏差记录

- `entryFeeConflictTotal` 未加模式标签（保留 game_type 原维度，与 D10 收窄一致）。
- 财务 `gameVariant/playerCount` 过滤仅 API/CSV（后台 UI 暂未加筛选控件，标签已按模式展示）。
- slice-44 与麻将切片只经 `tsc` 验证，真栈结果待权威轮。
