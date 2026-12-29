# 全玩法平台完备性收口设计（2026-12-30）

> 上游：2026-12-30 全玩法七维（玩法/经济/支付/增长/风控/管理/运维）审计。
> 本文只覆盖**工程可闭合**的缺口；增长体系（签到/任务/排行/ELO/推送等）与支付渠道扩展属产品决策，不在本切片。
> 权威流程：`docs/dev-process.md`。

## 0. 方案对比与推荐

| 方案 | 内容 | 代价/风险 | 结论 |
|---|---|---|---|
| A（推荐）：按玩法补齐平台边界，麻将阈值新增独立键 | 扩 C2/C3/清理/管理面到麻将；新 2 个 `game.mahjong.risk.*` 键；推倒胡 2p 客户端修复；文档/CI 收口 | 触及配置键计数闸多处（一次性同步）；真栈 conformance 留待权威轮 | **采用**：闭合审计中的高优工程缺口，不扩产品范围 |
| B：仅修复已有 bug、不新增配置键 | 麻将沿用斗地主风控阈值；其余同 A | 麻将 2/4 人样本与斗地主共享阈值，审计项“独立阈值”未闭合 | 不采用：缺口未真正关闭 |
| C：借机引入按人数/变体的全量配置与财务/监控维度 | 新增大量配置键、改 `currency_ops` + Prometheus 标签 | 涉及 schema/告警体系/广泛回归，远超本次收口 | 不采用：另立项 |

推荐 A；增长体系与支付渠道、conformance 真栈等显式登记为后续片（§2.2）。

## 1. 背景与问题

审计结论（以 3 人斗地主为基准）：

1. **麻将（7 变体）记录↔资金对账（C2）缺失**：`records-reconcile` 只加载 ddz/ddz2/pdk 三类记录源，麻将记录永不进入对账；`byGame`/totals/指标/日志也只遍历 ddz/pdk。麻将设计 spec 曾要求补麻将记录源但未落地。
2. **currency-service `entryFeePercents(gameType)` 不感知麻将变体**：非 paodekuai 一律回落到斗地主档位表；即使接上麻将对账也会用错费率表。
3. **麻将记录不被保留期清理**：`records-cleanup.service` 只删 ddz/ddz2/pdk 六张表；麻将记录无限增长且 `records_rows_deleted_total`/`records_table_bytes` 无麻将读数。
4. **麻将未接入 C3 资金异常扫描**：`fund-scan` 四信号只覆盖 ddz/ddz2/pdk；`FundScope` 无 `mahjong`，失败降级也不感知麻将。
5. **麻将风控阈值借用斗地主**：无 `game.mahjong.risk.*` 配置键；风控详情只有合并麻将桶，无变体/人数拆分。
6. **管理后台玩家数据面偏斗地主/跑得快**：玩家列表/汇总/最近对局不含麻将；最近对局返回类型只有 doudizhu/paodekuai。
7. **推倒胡二人场客户端错配**：`table.vue` 把所有 `playerCount===2` 的麻将路由到 ermj 专用 `MahjongBoard2P.vue`（硬编码 `variant='ermj'`、标题“二人麻将”、无鬼牌展示）；动态规则摘要未传 `playerCount`，不展示买马/鬼牌；好友房表单缺 `maCount`/`ghost.mode` 控件（服务端已支持覆盖）。
8. **运维文档/CI 探针过期**：紧急手册“麻将六变体”（实为 7）；`RiskScanSqlFailures` 文案漏 `mahjong`；台费对账手册 SQL 缺 ddz2p/麻将；4 个麻将规则表单 DOM 探针未接入 CI。

## 2. 范围

### 2.1 做

| 片 | 内容 |
|---|---|
| S1 麻将对账/清理/变体费率 | 新增 `RECORDS_RECONCILE_MAHJONG_SQL`（带 `variant`，`ended_at` BIGINT 绑 number）；`RecordAgg.source` 增加 `'mahjong'`、`variant` 字段；`byGame`/totals/指标/日志纳入 mahjong；`ConfigCacheService.entryFeePercents(gameType, variant?)` 支持麻将变体键 `game.levels.mahjong.<variant>`（旧行 `variant NULL` 按 `xzdd`；非法变体串 ⇒ `null` 配置不可用，缓存键含变体）；记录清理新增麻将两表（players 先、records 后）并补 `incGame(...,'mahjong')`、`SAMPLED_TABLES` 8 表 |
| S2 麻将 C3 资金异常 + 独立阈值 + 风控详情 | `fund-scan` 增加麻将同设备同桌、2 人对子（`player_count = 2`）、高抽水局数/胜局 ref 四条 SQL（时间绑 number、整局含机器人排除、胜口径 `score_change > 0 && 非 burn 花猪座`）；`FundScope` 增加 `mahjong`，ops 失败降级三玩法；新增配置键 `game.mahjong.risk.winRateThreshold` / `game.mahjong.risk.minGames`（种子 0.8/100，回退链：新键 → 斗地主阈值）；`admin-risk` 详情麻将按 `(variant, player_count)` 分组返回 `byVariant` 数组；补充告警/指标 description 与文档文案 |
| S3 推倒胡二人场客户端 | `table.vue` 仅 `variant==='ermj' && playerCount===2` 用 `MahjongBoard2P`，tdh 2p 走 `MahjongBoard`（已有 2 座布局与鬼牌展示）；`buildMahjongRuleSummary`/`Compact` 增加可选 `playerCount` 参数，tdh 2p 动态段展示买马张数与鬼牌模式（`GameRuleDialog` 与牌桌传 `view.playerCount`）；`MahjongBoard2P` 从 `view.variant` 取变体（缺省 ermj）；好友房 tdh 表单新增 `maCount`（0..8）与 `ghost.mode`（`MAHJONG_TDH_GHOST_MODES`）并写入覆盖 |
| S4 管理后台麻将可见性 | `admin-players` 的 `PLAYERS_FROM_SQL`/`LAST_ACTIVE_MS_EXPR`/`enrich`/`recentGames` 纳入麻将（`game_records_mahjong` / `game_record_players_mahjong`，BIGINT ms）：列表 games/wins、lastActive、最近对局（带 `playerCount`、`variant`，`won` 用 `score_change > 0 && 非 burn`）；后台 UI 标签按变体/人数显示 |
| S5 运维收口 | `docs/ops/emergency-playbook.md` 七变体；`docs/ops/first-deploy.md`、`ftl-alerts.yml` 的 `RiskScanSqlFailures`/`RiskFundScan*` scope 文案补 `mahjong`；`docs/ops/entry-fee-reconcile.md` 补 ddz2p 与麻将（按变体档位）；`scripts/ci.sh` 接入 tdh/hz/sx/ermj 四个 admin 表单探针 |

### 2.2 不做（并登记）

- 增长体系（签到/任务/首充/分享/排行/ELO/推送/公告）与支付渠道扩展：产品决策，另立项。
- 财务流水/佣金按变体/人数拆分（`currency_ops` 无 variant 列；需 schema/协议扩展）：另立项。
- 新增 ddz2p / 麻将各变体真栈 conformance 切片与基线回填：需要 Docker 真栈与权威轮实测，本环境无法验证，登记为后续片。
- 监控指标增加 `variant/player_count` 标签维度：会改变既有 Prometheus 序列基数与告警表达式，另立项。
- 麻将机器人使用 robot-service AI、麻将合法出牌提示枚举、字牌语音：属玩法增强，非平台完备性缺口。
- 2 人对子信号对麻将 4 人/3 人斗地主扩展：保持现有信号边界（2 人对子仅 2 人模式）。

## 3. 决策表

| # | 决策 | 理由/边界 |
|---|---|---|
| D1 | `RECORDS_RECONCILE_MAHJONG_SQL` 选 `p.id AS player_id, r.id AS record_id, r.room_code, r.game_version, 'mahjong' AS game_type, r.mode, r.base_score, r.ended_at, p.user_id, p.is_robot, p.robot_id, p.money_delta, p.score_change, r.variant`；时间参数绑 **number**（`ended_at` 为 BIGINT epoch ms）；`RecordAgg.source` 增加 `'mahjong'`、`variant: string \| null`；`recordKeyOf` 麻将沿用 `${gameType}:${room}:${version}` | 与 ddz2 不同：麻将 `gameType='mahjong'` 在 records 中唯一，无需前缀；variant 用于 C1 台费费率选择 |
| D2 | `entryFeePercents(gameType, variant?)`：`mahjong` 读 `game.levels.mahjong.<variant>`；`variant` 为 `null/undefined` ⇒ `'xzdd'`（旧行兼容）；非合法变体串 ⇒ `null`（配置不可用，不猜）；`paodekuai` 读 `game.levels.paodekuai`；`doudizhu` 读 `game.levels.doudizhu` 并保留旧 `game.baseScoreLevels` 回退。对账 `percentsCache` 键 `${gameType}:${variant ?? ''}` | 与 room-service 同口径（变体键），避免麻将台费对账用斗地主档位；未知变体 fail-closed 为 configUnavailable |
| D3 | 记录清理：players 表 `game_record_players_mahjong` 先删、records 表 `game_records_mahjong` 后删（cutoff 绑 number）；`records_rows_deleted_total` 麻将 inc（records 行数）；`SAMPLED_TABLES` 扩为 8 表并把 SQL 占位符改为 8 个 `?`；`deleteBatches` 表名联合扩两表 | 与既有 ddz/pdk/ddz2p 同构；players 先删避免残缺页 |
| D4 | C3 麻将四条 SQL：同设备同桌（`game_record_players_mahjong` 自连接 + `user_devices`，`a.user_id < b.user_id`，**两条玩家行均排除机器人（行级 `is_robot=0`；与 DDZ 3p 同口径）**，7d，≥3 局）；2 人对子（`r.player_count = 2`，7d≥5 局，胜口径 `score_change > 0 && NOT JSON_CONTAINS(r.burn, JSON_OBJECT('seat', p.seat))`，净赢用 `money_delta`，26h≥10 局，**整局含机器人排除（`NOT EXISTS`）**，与 DDZ2/PDK 对子同口径）；高抽水金币局数（`mode='gold'`、`p.is_robot=0`、24h 窗 26h、≥20 局）；高抽水胜局 ref（同口径 `won` 表达式、`p.is_robot=0`）；所有记录侧时间绑 number（`user_devices`/`currency_ops` 仍 Date）；`FundScope` 加 `mahjong`，ops 失败 degrade 三玩法；**ref 三组（ddz/ddz2、pdk、mahjong）跨游戏 `room:version` 冲突交集整条剔除**（沿用 ddz/ddz2 `collidingRefs` 做法并扩到三组）；**采集顺序固定**：紧跟现有顺序末尾（Ddz/PDK/Ddz2 各查询之后、`FUND_OPS_SQL` 之前插入 4 条麻将查询），同步更新测试位置断言 | 复用既有阈值常量与封顶规则；麻将 `won` 列语义是“胡过”，不能用，统一用 `score_change>0 && 非 burn`（与胜率扫描/详情同口径）；只对 2 人对子（ermj/tdh2）产 pair 信号 |
| D5 | 新增配置键 `game.mahjong.risk.winRateThreshold`（0.8）/`game.mahjong.risk.minGames`（100）：protocol `CONFIG_KEYS` **追加在清单末尾**（`site.maintenanceEnabled` / `auth.registerEnabled` 之后；长度 188→190），`GAME_RISK_WIN_RATE_KEYS`/`GAME_RISK_MIN_GAMES_KEYS` 纳入、`parseConfigValue` 走既有 parser；config-service 新迁移 **`1799900000000-MahjongRiskConfig.ts`，类名 `MahjongRiskConfig1799900000000`**（迁移门禁要求类名末 13 位时间戳），`INSERT IGNORE` 种子，down 只删两键；user-service `ConfigCacheService` 新增 `riskMahjongWinRateThreshold()/riskMahjongMinGames()`（存在但非法 ⇒ 代码默认不回退；缺失 ⇒ 斗地主 getter）；`scan.service` 用麻将阈值判定 `mjHit`；admin CONFIG_IA 平台「风控安全」新增页签（**id `mahjongRisk`、name「麻将风控检测」、置于 `deviceMatch` 之后、`clientGate` 之前**）+ CONFIG_NOTES + CONFIG_CONTROLS；`verify-admin-static` 计数 172→174、简单控件 153→155，并更新其 risk 域页签精确断言（:1895-1920 三页签→四页签与键集）；`scripts/admin-config-tabs-probe.mjs` SNAPSHOT 增两新键 + 页签串断言更新。**同步所有配置键计数/键面闸**：`protocol/src/config.test.ts`（有序 `toEqual` 清单 + `slice(-39)` 尾部断言 + 长度 188→190）、`ermj-rules.test.ts`/`profile.test.ts`/`sx-protocol.test.ts` 的 `toHaveLength(188)`→190、`config-service` 的 `platform-config.service.test.ts`/`helpers/config-probe.ts` SEED 副本 + `admin.controller.test.ts`/`config.rpc.test.ts` 全等比较、`docs/games/mahjong.md` §8 的「188 键」+ `doc-sync.test.ts` 锚点 → 190 | 与跑得快阈值键同形；避免麻将 2/4 人样本借用斗地主阈值；保持 0.5–1.0 两位小数 / 1–100000 校验口径 |
| D6 | `admin-risk` 麻将详情：`RISK_STATS_MAHJONG_SQL` 改为 `SELECT COALESCE(r.variant,'xzdd') AS variant, r.player_count AS player_count, COUNT(*)... GROUP BY COALESCE(r.variant,'xzdd'), r.player_count`（旧行 NULL 与新行 `'xzdd'` **合并为一组**）；返回 `byGame.mahjong` 保留 aggregates（games/wins/winRate）并新增 `byVariant: Array<{variant, playerCount, games, wins, winRate}>`（空表时 `[]`，顺序确定按 variant/playerCount 升序）；admin 详情渲染麻将分变体行（缺 `byVariant` 时可选项防御）；**同步更新 `risk-admin.test.ts`**（SQL 全文誊写、fake DB 按多行返回、`byGame.mahjong` 整对象断言、空表用例） | 满足“风控增加变体与人数维度”；不破坏既有 aggregates 语义；测试预期按新形状更新 |
| D7 | `admin-players` 接入麻将：`PLAYERS_FROM_SQL` 加 `mg` 子查询（`game_record_players_mahjong` → `game_records_mahjong`，`p.user_id IS NOT NULL AND p.is_robot=0 AND r.mode IN ('random','gold')`，`MAX(p.ended_at) AS last_game_ms`）；`LAST_ACTIVE_MS_EXPR` 加 `COALESCE(mg.last_game_ms,0)` 与 NULL 判定；`enrich` 增加麻将聚合（games/wins：`score_change > 0 AND NOT JSON_CONTAINS(r.burn, JSON_OBJECT('seat', p.seat))`，`mode IN ('random','gold')`；**行级 is_robot=0，不整局剔除机器人**，与玩家页既有口径一致）；`recentGames` 增加麻将查询（`role=NULL`、`COALESCE(r.variant,'xzdd') AS variant`、`r.player_count AS player_count`、`won` 同上式），返回 `gameType:'mahjong'`、`variant: string`、`playerCount?: number`，合并排序 | 与既有口径对齐；`variant` 用 COALESCE 保证旧行也返回稳定标签 |
| D8 | `table.vue`：`mahjongView?.variant === 'ermj' && mahjongView?.playerCount === 2` 才用 `MahjongBoard2P`，其余走 `MahjongBoard`；`MahjongBoard2P` 的变体从 `view.variant ?? 'ermj'` 取（仅 ermj 使用）；`buildMahjongRuleSummary(rules?, variant?, playerCount?: number)` / `buildMahjongRuleSummaryCompact(rules?, variant?, playerCount?: number)` 增加可选第三参（内部仅 `playerCount === 2` 判定）；**tdh 2p 的买马/鬼牌取 `t.twoPlayer.maCount` / `t.twoPlayer.ghost?.mode`（缺省 `DEFAULT_TDH_TWO_PLAYER_RULES`），不读顶层字段**；动态段增加 `二人场：买马 N 张 · 鬼牌 <label>`（label 映射 none 无/baiBan 白板/hongZhong 红中/flowers 花牌/fan 翻鬼/fanDouble 翻倍）；**调用点人数来源**：`MahjongBoard` 传 `props.view?.playerCount`；`GameRuleDialog` 牌桌视图用 `raw.playerCount`（`GameView`，`number` 窄化）、房间快照用 `raw.maxPlayers === 2 ? 2 : 4`、全局配置缺省 4；缺省不传 `playerCount` 时输出与旧行为逐字一致 | 修复 tdh 2p 错配并保持 ermj 专用牌桌；房间/全局路径拿不到 resolved 规则，故只认 `twoPlayer` 子块；view 路径 resolved 后 `twoPlayer` 仍为生效值，三路一致 |
| D9 | 好友房推倒胡表单新增 `maCount`（0..8 数字）与 `ghostMode`（enum 6 值）；加载值来自 `tdhSrc.twoPlayer.maCount` / `tdhSrc.twoPlayer.ghost.mode`（缺省 `DEFAULT_TDH_TWO_PLAYER_RULES`）；提交时仅 diff：`tdhOut.maCount`、`tdhOut.ghost = { mode }`；校验范围与 `room-rules.ts` 一致（maCount 0–8；mode 枚举） | 与服务端 `parseMahjongRoomOverrides('tdh')` 白名单一致（`maCount`、`ghost.mode` 均为既有允许键）；不改服务端协议 |
| D10 | 文档与 CI：紧急手册“六变体”→“七变体（含二人麻将）”；`ftl-alerts.yml` 与 `first-deploy.md` 的 `RiskScanSqlFailures` scope 文案加 `mahjong`，`RiskFundScan*` scope 文案加 `mahjong`；`risk.metrics.ts` 的 scope 描述/「全 6 组合」文案同步为四 scope/8 组合；`scan.service.ts` 两处失败 scope 循环（`onModuleInit` 置 0 与轮末写值）都加 `mahjong`；`entry-fee-reconcile.md` **仅补两段 UNION SQL（ddz2p + mahjong 记录表，麻将有/无台费判断按 `variant` 取对应档位表）+ 修正 §三 `game_type` 文案**（不新增费率比对新口径）；`scripts/ci.sh` 增加 4 条 `verify:admin-*-rules` 探针（已有 protocol 门禁测试照跑）；conformance 新键面（slice-20 `isRiskKey`、slice-35 `GAMES`/`byGame`）登记为后续片（写入偏差台账/交付报告） | 只改文档/CI 与指标描述，不改告警表达式；探针需先 build protocol（照 `package.json` 脚本） |

## 4. 实现设计

### 4.1 S1 麻将对账 / 清理 / 变体费率

- `packages/currency-service/src/reconcile/records-reconcile.sql.ts`：追加 `RECORDS_RECONCILE_MAHJONG_SQL`（注释注明 `ended_at` BIGINT 绑 number）。
- `packages/currency-service/src/reconcile/records-reconcile.service.ts`：
  - `RecordAgg.source` 联合加 `'mahjong'`，加 `variant: string | null`；
  - `RecordsReconcileRoundResult.byGame` 类型加 `mahjong: RecordsReconcileCounts`；
  - `runSnapshot` 取 `mahjong` 并返回；`classify` 入参加 `mahjong`；
  - 记录聚合循环加 `[data.mahjong, 'mahjong', 'mahjong']`；`variant` 由 `isMahjongVariant(raw.variant) ? raw.variant : (raw.variant == null ? null : String(raw.variant))` 保存（非法串留原值，C1 判定为不可用）；
  - `percentsOf(gameType, variant?)` 缓存键含变体；C1 调用 `percentsOf(record.gameType, record.variant)`；
  - `byGame.mahjong`、`totals` 累加三玩法、指标/日志循环改 `['doudizhu','paodekuai','mahjong']`。
- `packages/currency-service/src/config/config-cache.service.ts`：`entryFeePercents(gameType: GameType, variant?: MahjongVariant | string | null)`；按 D2 分支；非法变体返回 `null`。
- `packages/user-service/src/records/records-cleanup.service.ts`：新增两表删除、指标、采样 8 表占位符；`deleteBatches` 联合类型与 `SAMPLED_TABLES` 更新。
- 测试：`packages/currency-service/test/records-reconcile.test.ts`、`config-cache.test.ts`、fake db；`packages/user-service/test/records-cleanup.test.ts`。

### 4.2 S2 麻将 C3 / 阈值 / 详情

- `packages/user-service/src/risk/fund-scan.ts`：
  - `FundScope = 'doudizhu' | 'paodekuai' | 'mahjong' | 'ops'`；
  - 新增 `FUND_SAME_DEVICE_MAHJONG_SQL`、`FUND_PAIR_MAHJONG_SQL`、`FUND_RAKE_COUNTS_MAHJONG_SQL`、`FUND_WIN_REFS_MAHJONG_SQL`（D4 口径；全部带 `MAX_EXECUTION_TIME`、确定性 `ORDER BY`/`LIMIT`）；
  - `collect` 按固定顺序采集 4 条（紧跟 PDK/DDZ 同组之后）；`degrade('mahjong')` 加入；ops 失败 degrade 三个玩法；
  - `addPairSignals(mahjongPair, 'mahjong')`；`rakeByGame` 追加 mahjong；`degradedGames` 过滤 `['doudizhu','paodekuai','mahjong']`；`FUND_GAME_ORDER` 保留 mahjong。
- `packages/user-service/src/risk/scan.service.ts`：每轮读取 `riskMahjongWinRateThreshold()/riskMahjongMinGames()`，`mjHit` 用它们；fund failures scope 循环加 `mahjong`（`riskFundScanRoundFailures` gauge 的 scope 集合）。
- `packages/user-service/src/config/config-cache.service.ts`：新增 getter（照 PDK 回退链）。
- `packages/user-service/src/risk/admin-risk.service.ts` + `RiskUserDetail` 类型：`RISK_STATS_MAHJONG_SQL` 分组并返回 `byVariant`；admin UI `renderRiskDetail` 增加一行麻将分变体（`variants`/`playerCount` 标签）。
- protocol/config：`CONFIG_KEYS` 增 2 键；`GAME_RISK_*_KEYS` 纳入；admin `CONFIG_IA` 平台「风控安全」新增页签 `mahjongRisk`（keys 两键）、`CONFIG_NOTES`、`CONFIG_CONTROLS`；`verify-admin-static.mjs` 计数 172→174（active）、153→155（simple）；`packages/config-service/src/migrations/1799900000000-MahjongRiskConfig.ts` 种子两键；迁移测试、admin.controller 测试计数更新。
- 测试：`packages/user-service/test/fund-scan.test.ts`、`risk-scan.test.ts`、`risk-admin.test.ts`、`config-cache.test.ts`；`packages/protocol/src/config.test.ts`；`packages/config-service/test/*`；`scripts/verify-admin-static.mjs`。

### 4.3 S3 推倒胡二人场客户端

- `apps/client/src/pages/table/table.vue`：路由条件。
- `apps/client/src/components/table/mahjong/MahjongBoard2P.vue`：变体取 `view.variant ?? 'ermj'`；标题 `二人麻将` 保持（仅 ermj 路由）；规则摘要传 `variant`。
- `apps/client/src/components/table/mahjong/MahjongBoard.vue`：调用规则摘要传 `props.view?.playerCount`。
- `packages/protocol/src/mahjong/rule-summary.ts`：两个函数可选 `playerCount?: 2 | 4`；tdh 2p 追加行；compact 同步；导出 ghost label helper（或内部函数）。
- `apps/client/src/components/GameRuleDialog.vue`：调用传 `mahjongView?.playerCount`。
- `apps/client/src/pages/game/game.vue`：`TdhFormState` 增 `maCount: number | string`、`ghostMode: string`；默认/加载/校验/拖 diff；模板加两控件（带 `data-field`）。
- 测试：`apps/client/test/mahjong-tdh-client.test.ts`、`mahjong-rules-intro.test.ts`、`friend-room-rules.test.ts`、`game-rule-dialog.test.ts`（按现状补）；`packages/protocol/src/mahjong/rule-summary.test.ts`。

### 4.4 S4 管理后台麻将可见性

- `packages/user-service/src/players/admin-players.service.ts`：D7 全部；返回类型 `gameType: 'doudizhu' | 'paodekuai' | 'mahjong'`，新增 `variant?: string`；`recentGames` 的 mahjong 查询。
- `admin/app.js`：`gameLabelText(gameType, playerCount, variant)` 支持麻将变体标签（`xzdd` 血战到底、`xlch` 血流成河、`xzdd_hz` 红中血战、`xlch_hz` 红中血流、`tdh` 广东推倒胡、`sx` 山西麻将、`ermj` 二人麻将；加人数后缀 2 人时“（2 人）”）；玩家最近对局传 `g.variant`；风控详情渲染麻将分变体。
- 测试：`packages/user-service/test/admin-players.test.ts`（新增麻将用例）、`admin-players-probe.mjs`（如需断言麻将行）、`scripts/verify-admin-static.mjs`。

### 4.5 S5 运维收口

- 文档：`docs/ops/emergency-playbook.md`、`docs/ops/first-deploy.md`、`docs/ops/entry-fee-reconcile.md`。
- `deploy/monitoring/prometheus/rules/ftl-alerts.yml` 文案（只改注释/runbook 字符串，不改表达式）；`scripts/verify-monitoring.mjs` 若断言文案需同步。
- `scripts/ci.sh` 追加四个探针调用（顺序在 admin 静态校验后）。

## 5. 测试判据

- S1：mock DB 注入麻将记录 → 对账 `byGame.mahjong` 计数正确、无 op ⇒ missingOps、op↔record 金额不符 ⇒ amountMismatch、台费按变体档位（xzdd/xlch 各不同）判 suspect、旧行 variant NULL 用 xzdd、非法 variant ⇒ configUnavailable；**`records-reconcile.test.ts` 新增麻将 SQL 全文独立誊写与混合参数类型断言（记录侧 number、ops/flows Date）**；`helpers/fake-currency-db.ts` 的 `FakeRecordRow.table` 扩 `'mahjong'` 并支持 `variant`；清理删除麻将两表且指标 mahjong 增长、采样 8 表（SQL 占位符 8 个）。
- S2：`fund-scan.test.ts` 新增 4 条麻将 SQL 全文断言 + 参数类型（记录侧 number、设备 Date）+ `db.queries` 位置断言更新 + 跨游戏 ref 冲突剔除 + 麻将查询失败仅降级 mahjong、ops 失败降级三玩法；`risk-scan.test.ts` 使用 `game.mahjong.risk.*` 阈值（非法/缺失回退链）与 18 条 SQL 顺序更新、`risk_fund_scan_round_failures` mahjong 组合；`risk-admin.test.ts` 更新 SQL 全文、多行 `byVariant` 聚合（含 NULL/`'xzdd'` 合并为一组）与空表 `[]`；配置键计数 190/174/155 且 parse 校验；迁移 up/down 测试。
- S3：tdh 2p 用 `MahjongBoard`（源码闸/组件挂载测试）；tdh 2p 规则摘要含买马/鬼牌（取 `twoPlayer`）且 4p 不含；房间快照/全局配置路径 2p 也取 `twoPlayer`；好友房表单显示并提交 `maCount`/`ghost.mode`；ermj 仍走 Board2P 且输出不变。
- S4：admin-players 列表 games/wins/lastActive/最近对局含麻将（带 variant/playerCount，won 口径非 burn）、旧行 variant NULL 回落 xzdd、合并排序；admin UI 标签显示。
- S5：文档文本断言（doc-sync 相关）；`node scripts/verify-admin-static.mjs`、`node scripts/admin-config-tabs-probe.mjs`、`node scripts/verify-monitoring.mjs` 通过。

## 9. 审查记录

### 设计对抗审查（2026-12-30，独立 reviewer）

分级发现与处置：

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| 1 | 阻断 | `RISK_STATS_MAHJONG_SQL` 按 `r.variant` 分组会把 NULL 与 `'xzdd'` 拆两组 | 已改 D6：`COALESCE` 同时用于 SELECT 与 GROUP BY，并补用例 |
| 2 | 阻断 | 新 admin 页签会打红 `verify-admin-static` 页签精确断言与 `admin-config-tabs-probe` | 已改 D5：固定 id/name/位置，显式更新两处门禁与探针 SNAPSHOT |
| 3 | 阻断 | 配置键计数/键面闸清单不全（protocol 多处 188、`slice(-39)`、config-service SEED 副本、docs mahjong 188、doc-sync） | 已改 D5：逐项列入 §4.2/§8 与测试判据 |
| 4 | 高 | tdh 2p 摘要读顶层字段在 room/global 路径是错值 | 已改 D8/D9：2p 取 `twoPlayer.maCount`/`twoPlayer.ghost.mode`，缺省回落 `DEFAULT_TDH_TWO_PLAYER_RULES` |
| 5 | 高 | `GameRuleDialog` 的 room `playerCount` 是已占座数而非容量；number 类型需窄化 | 已改 D8：view 用 `playerCount`、room 用 `maxPlayers===2?2:4`、global=4；签名参数 `playerCount?: number` |
| 6 | 高 | `risk-admin.test.ts` 整对象 `toEqual` 与 SQL 全文誊写会红 | 已改 D6/§5：明确更新测试与 fake DB 多行；UI 对 `byVariant` 可选链 |
| 7 | 高 | 新迁移类名须带 13 位时间戳后缀 | 已改 D5：类名 `MahjongRiskConfig1799900000000`，补迁移测试 |
| 8 | 高 | C3 麻将 ref 需纳入跨游戏冲突剔除 | 已改 D4：三组 ref 交集整条剔除 + 单测 |
| 9 | 低 | 机器人排除口径表述不一致 | 已改 D4 逐条写明（同设备行级、对子整局、高抽水行级） |
| 10 | 低 | `risk_fund_scan_round_failures` 两处循环与 metrics 描述 | 已改 D10/§4.2 |
| 11 | 低 | 查询顺序/位置断言 | 已改 D4：钉死插入位置并同步测试 |
| 12 | 低 | S1 缺 SQL 全文/参数类型/fake db 扩展 | 已改 §5/§4.1 |
| 13 | 低 | `recentGames.variant` 可空 | 已改 D7：SQL 用 `COALESCE(r.variant,'xzdd')`，返回 `variant: string` |
| 14 | 低 | 台费对账手册无费率比对 SQL | 已改 D10：只补 UNION 两段 + 修正文案，不新增费率口径 |
| 15 | 低 | conformance 新键面未覆盖 | 登记为后续片（§2.2/交付报告） |
| 16 | 低 | spec 缺方案对比与审查记录 | 已补 §0 与本节 |

结论：阻断项全部处置，高优先级全部落入 D4–D8；修订后进入实现计划。

## 6. 错误处理与边界

- 麻将对账缺表（1146）：沿用 D18 日志与下轮自愈；旧行 `variant NULL` 按 xzdd；非法 variant 不猜，`configUnavailable=1`。
- 清理 cutoff 对 BIGINT 表绑 number（与 pdk/ddz2p 一致）。
- C3 任意麻将查询失败/截断只降级 `mahjong`；ops 失败降级三玩法；JS 侧复核阈值。
- 新配置键非法写入由 `parseConfigValue` 拒绝（400）；读取非法回代码默认（不回退斗地主）。
- 客户端 tdh 2p 仅为路由/展示修复，不改规则引擎；ermj 行为零变化；无 `playerCount` 调用输出与旧文案逐字一致。
- 文档/告警文案只改文本，不改 PromQL 表达式以免告警行为漂移。

## 7. 风险

- 新增 CONFIG_KEYS 会触发多处计数闸（protocol/config-service/admin/verify-admin-static/migration 测试），须一次性同步；遗漏会红。
- 麻将 `won` 列语义是“胡过”，所有统计必须用 `score_change > 0 && 非 burn`；已写入 SQL 注释。
- admin-players 查询新增 JSON_CONTAINS 依赖 MySQL 5.7+ JSON 函数（既有 admin-risk 已用，环境满足）。
- conformance 真栈未跑：声明为已知边界，合 master 前由权威轮覆盖。

## 8. 涉及文件

- 协议/配置：`packages/protocol/src/config.ts`、`packages/protocol/src/config.test.ts`、`packages/protocol/src/mahjong/rule-summary.ts`、`rule-summary.test.ts`
- currency：`packages/currency-service/src/reconcile/records-reconcile.{sql,service}.ts`、`config/config-cache.service.ts`、对应测试
- user-service：`records/records-cleanup.service.ts`、`risk/fund-scan.ts`、`risk/scan.service.ts`、`risk/admin-risk.service.ts`、`config/config-cache.service.ts`、`players/admin-players.service.ts`、对应测试
- config-service：`src/migrations/1799900000000-MahjongRiskConfig.ts`、迁移/控制器测试
- 客户端：`apps/client/src/pages/table/table.vue`、`pages/game/game.vue`、`components/GameRuleDialog.vue`、`components/table/mahjong/MahjongBoard.vue`、`MahjongBoard2P.vue`、对应测试
- admin/monitoring/ops：`admin/app.js`、`scripts/verify-admin-static.mjs`、`scripts/admin-players-probe.mjs`、`scripts/ci.sh`、`deploy/monitoring/prometheus/rules/ftl-alerts.yml`、`docs/ops/{emergency-playbook,first-deploy,entry-fee-reconcile}.md`
