# 全玩法完备性第二批实现计划（2026-12-30 夜）

> 依据：`docs/superpowers/specs/2026-12-30-completeness-batch2-design.md`（含对抗审查处置）。
> 范围裁决（用户）：只做 1–4 技术缺口；增长体系另立项。
> 提交尾行：`Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。

## Global Constraints

- 本环境无 `pnpm`；用 `npm -C <pkg> test/lint`、`node scripts/...`。协议/共享改动先 build protocol。
- 不新增 GameType；旧协议/旧 outbox 指纹保持兼容（`gameVariant/playerCount` 不入 `currencyApplyHash`）。
- 监控标签统一经 `modeLabels` 归一（非麻将 variant=''；麻将缺省 xzdd；人数缺省按玩法且校验 `supportsPlayerCount`）。
- 不提交工作区无关改动；每任务一 commit。

## Task 1（S1）：麻将胜率按变体×人数分桶 + 按人数阈值

- protocol：`CONFIG_KEYS` 末尾追加 `game.mahjong.risk.player2.{winRateThreshold,minGames}` / `player4.*`（190→194）；校验数组纳入；tests 计数/切片断言更新；`docs/games/mahjong.md` 194 键 + doc-sync。
- config-service：迁移 `1799900000001-MahjongRiskPlayerCountConfig`（4 键种子 0.8/100，up/down）+ 迁移测试 + SEED 副本 190→194。
- user-service：`RISK_WIN_RATE_MAHJONG_SQL` 按 `COALESCE(r.variant,'xzdd')`+`r.player_count` 分组；scan `byGame.mahjong` 数组桶、按人数阈值判定、reasons 带 variant/playerCount；config-cache 新 getter（playerN → 全局麻将 → 斗地主 → 默认）；测试（SQL/独立阈值/分桶/回退）。
- admin：`mahjongRisk` 页签增 4 键、CONTROLS/NOTES、`verify-admin-static` 计数 194/178/159/62/178 与 probe SNAPSHOT。
- conformance slice-20：RISK_SEED 增 4 键（19→23）。

## Task 2（S2）：财务/代理变体与人数维度

- protocol：`CurrencyApplyRequest`/`CurrencyEntryFeeSkipRequest` 增可选 `gameVariant`/`playerCount`；校验（游戏 source、麻将合法变体、`supportsPlayerCount(gameType)`）；不入 hash；skip seat 0..2→0..3（cardCounter 保持 0..2）；测试。
- currency：迁移 `1799900000100-OpsModeColumns`（`currency_ops`/`currency_entry_fee_skips` 增 `game_variant`/`player_count`）；apply/skip INSERT 持久化并归一；fake DB 同步；测试。
- room-service：settle apply（首发与 outbox 重放）与 entry fee apply/skip 透传 `gameVariant`/`playerCount`；旧 outbox 条目 payload 不凭空补 variant（指标仍经 `modeLabels` 归一）；robot funding 透传；测试。
- currency finance：`WALLET_OPS_SELECT_BASE` select 新列；`AdminOpsRow` 增字段；过滤 `gameVariant`（`isMahjongVariant`）与 `playerCount`（2..4）；`SUMMARY_BURN_BY_GAME_SQL`/`SUMMARY_SKIPS_BY_GAME_SQL` 按玩法+变体+人数分组并返回字段；admin UI/CSV 标签复用组合标签；**api-gateway `WALLET_OPS_QUERY_KEYS` 同步两键**；测试。
- agent：portal overview 增 `byMode`（`agent_revenue_events JOIN currency_ops`，麻将 NULL 归一 xzdd）；agent 前端展示按模式台费贡献；测试。

## Task 3（S3）：监控模式标签 + 看板/告警

- `room.metrics.ts`：导出 `modeLabels`（校验/归一）；`games_started_total`、`games_ended_total`、`currency_settle_result_total`、`entry_fee_skipped_total` 标签增 `variant`,`player_count`。
- 写点：rooms.start（开局/免单）、ws.gateway（终局从 record/result/seatViews 派生）、settle.service（全部 inc/dropWarn/dropError/outbox/readBalances retried）。仅四指标；`entry_fee_conflict_total`/`game_start_failures_total` 不改。
- 看板 `02-business`（开局/结算）与 `05-currency`（结算结果/台费漏收 A 面板）改 `sum by (game_type, variant, player_count...)`；告警 `SettleDroppedByGame` 按模式分组并补 summary 标签；`verify-monitoring` 通过。
- room-service 测试精确标签断言更新 + 新增模式标签用例。

## Task 4（S4）：conformance 同步与补齐

- 现有切片：slice-16/18/25 的 `seriesValue` 改为按标签子集**求和**（避免多模式序列取错）；slice-30 精确标签（pdk 3 人）；slice-31 `entryFeeSkipsByGame` 改按 `gameType` 求和；slice-20 种子 23 键；slice-35/37 已于上批含 mahjong。
- 新增 `slice-44-ddz2p`（配置闸 12012 → 开启 → 2 人匹配/21 张视图 → 整局 → 记录 playerCount=2）；`ddz-driver` 支持 `playerCount:2` 与 `matched`；`run.ts` 注册；`baselines.full` 登记保守下限 `slice-44-ddz2p: 10`（待权威轮回填上调）。
- 麻将 tdh/sx/hz 切片增 `playerCount=4` 断言（只增不减，不动既有回填基线数值）。
- 本机无 Docker：真栈切片只做 `tsc` 与纯函数测试，权威轮验证。

## 验证命令与预期

- `npm -C packages/protocol run build && npm -C packages/protocol test`（556）
- `npm -C packages/config-service test`（targeted 164）
- `npm -C packages/currency-service test`（628）
- `npm -C packages/user-service test`（530）
- `npm -C packages/room-service test`（1249）
- `npm -C packages/api-gateway test -- test/gateway.controller.test.ts`（125）
- `npm -C packages/shared test -- src/mahjong/doc-sync.test.ts`（22）
- lint：protocol/currency/user/room/config/api-gateway；`tools/conformance build`
- `node scripts/verify-admin-static.mjs`（1074）、`admin-config-tabs-probe`、`admin-players-probe`、`verify-monitoring`（303）

## 审查与执行记录

- 设计对抗审查：2 阻断 / 6 高 / 6 低，均已处置（见 spec §8）。
- 代码审查：待提交前独立审查。

### 执行状态

- [x] Task 1 S1（配置文件 + 服务 + 测试 + admin 闸 + conformance seed）
- [x] Task 2 S2（协议/迁移/apply/skip/room 透传/财务/代理/网关白名单/测试）
- [x] Task 3 S3（四指标标签/调用点/看板/告警/测试）
- [x] Task 4 S4（切片适配 + slice-44 + 驱动 + baseline）
- [x] 全量定向回归与 lint/静态闸（见验证输出）
- 已知边界：slice-44 与麻将切片只 `tsc`，真栈待权威轮；增长体系另立项。

## 代码审查记录

### 独立代码审查（2026-12-30 夜，`06c4c13..HEAD`）

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| 1 | Critical | `ddz-driver.pickHumanAction` 在 2 人局「自己上一手仍在 recentActions」时返回 pass（2 人对手一次过牌即新墩领出）⇒ slice-44 必红 | 已改为 `item.seat === humanSeat` 时领出最小单张；新增 `tools/conformance/test/ddz-driver.test.ts` 纯函数用例 |
| 2 | Important | slice-44 客户端 socket 未在 finally 关闭，失败路径泄漏 | 已加内层 finally 关闭 room.clients |
| 3 | Important | 旧 outbox 缺 playerCount 时 still 回落 3（麻将补款会被校验拒） | settle outbox 用 `entry.seats.length`、recordmoney 用 `entry.deltas.length` 推导兜底 |
| 4 | Minor | `gameVariant` 与 `playerCount` 未交叉校验（ermj×4 / xzdd×2 可落库） | 协议新增 `assertVariantCountPairing`（tdh 允许 2/4，其余按 `mahjongVariantPlayerCount`），补负例 |
| 5 | Minor | `modeLabels` 对非法 gameType 会抛 | 加 `isGameType` 守卫；补 modeLabels 单测 |
| 6 | Minor | 测试缺口（同人数不同变体、麻将模式标签、driver 单测） | 已补；currency 迁移 up/down 单测仍登记后续（DDL 简单且 tsc/真栈迁移门禁覆盖） |
| 7 | Minor | 财务 PBK 标签与 agent 不一致 / 注释 | 登记；slice-16/18/25 求和注释同步后续清理 |

复核：protocol 556、currency 628、user 530、room 1249、api-gateway 125、config 164、shared 22、conformance 单测 85 + build、admin 1074 / monitoring 303 全绿。
