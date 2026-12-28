# 二人麻将（`variant='ermj'`，2 人 · 64 张 · 国标加法番）设计 spec

> 日期：2026-12-28。版本：**v0.1**（待设计对抗审查）。分支：`dev`（小步提交）。
> 依据用户裁决（2026-12-27 / 2026-12-28）：
> 1. 规则采用**微乐式二人麻将**：万 + 字牌共 64 张、国标番种 1–88 番、可吃、特色「海底捞月」；
> 2. 目的**开放给用户**，首版**全入口**：大厅卡 + 免费场/金币场匹配 + 好友房 + 机器人补位，配置默认关暗上线；
> 3. 载体采用**方案 A**：`GameType=mahjong` 下新增变体 `MahjongVariant='ermj'` + `playerCount=2`，不新增 `GameType`。
>
> 流程权威：`docs/dev-process.md`。规则真源：`docs/games/ermj.md`（本 spec 新增，S1 落盘）。
> 输入：`docs/games/adding-a-game-mode.md`、`docs/superpowers/specs/2026-12-16-ddz-two-player-competitive-design.md`（2 人先例）、
> `docs/superpowers/specs/2026-12-17-guangdong-tuidaohu-design.md` / `2026-12-18-shanxi-mahjong-design.md`（变体先例）、
> 2026-12-27 微乐二人麻将规则调研结论。

## 0. 背景与目标

平台麻将（`GameType=mahjong`）现有 6 个变体：血战到底 `xzdd`、血流成河 `xlch`、红中血战 `xzdd_hz`、红中血流 `xlch_hz`、广东推倒胡 `tdh`、山西麻将 `sx`，**全部写死 4 人**：

- `GAME_META.mahjong.supportedPlayerCounts: [4]`（`packages/protocol/src/game.ts:82`）；
- `MahjongPlayerView` / `MahjongSettlementResult` / `MahjongRecordEnvelope` / `MahjongRecordView` 的 `playerCount: 4` 字面量（`packages/protocol/src/mahjong/types.ts:150/200/251/278`）与 `validate.ts:685/826` 的 `!== 4` 断言、多处 `length === 4`；
- game-service `runtime.create` 硬拒 `playerCount !== 4`（`runtime.ts:58-60`）、`view.ts:304/354/405` 与 `record.ts:14/42` 的 4 座假设；
- user-service `invalidMahjongReason` 硬校验 4 座（`record.rpc.controller.ts:256-257/272/279-285`）、`persistMahjong` 写死 `player_count=4`（`:730`）、`toMahjongDto` 硬编码 `playerCount: 4`（`records.service.ts:586`）。

本次新增第 7 个麻将变体 **二人麻将（`ermj`）**：

- 2 人对坐、64 张（万 1–9 + 东南西北 + 中发白，无筒条、无花牌）、可吃碰杠；
- 胡牌 = 标准型（4 面子 + 将）或七对族；计番 = 微乐官方 51 个番种**加法计番** + 不重复原则；
- 特色：**海底捞月**（最后一张牌成胡，8 番，不计自摸）；
- 作为 `GameType=mahjong` 的一等变体接入（与 `tdh`/`sx` 同构）：独立大厅卡、独立匹配队列（6 段键已带 variant + playerCount）、独立 11 键配置 + 档位、独立记录 `variant='ermj'`、默认关闭暗上线（`game.mahjong.ermj.enabled=false`）。

**核心架构判断**：现有变体机制（平行配置、队列键、记录 variant、后台域、客户端卡片）已为本变体铺好 80% 重复基建；真正新写的是**纯规则引擎**（64 张牌堆 + 国标 51 番种判定 + 加法计番）、**把 4 座类型/校验放宽为 `2|4` 并按变体锁定**、以及**客户端 2 人牌桌布局**。

## 1. 范围

### 1.1 做（按切片，独立可交付 / 可回滚）

| 切片 | 内容 | 验证 |
|---|---|---|
| **S1 规则文档 + 协议基础** | 新增 `docs/games/ermj.md`（唯一规则真源，含 51 番种表与不计关系）；`MahjongVariant='ermj'`（标签「二人麻将」）、`MahjongFlow='ermj'`、`MahjongPreset='ermj'`；`ErmjRulesConfig` + `DEFAULT_ERMJ_RULES(_INPUT)` + 严格解析 `parseErmjRules`/`ermjRulesOf`；`assertMahjongRulesVariant`/`mahjongPresetMatchesVariant` 认 ermj；11 个配置键（176→187）；`mahjongVariantPlayerCount(v)` 叶子函数（`ermj→2`，其余 `→4`）；`GAME_META.mahjong.supportedPlayerCounts=[2,4]`；`tileModeOfVariant` 新增 `'wan+honor'`；视图/结算/记录类型 `playerCount: 2 \| 4` 与 `validate.ts` 按变体锁定校验；`rule-summary` 增加 ermj 静态/动态摘要；`profile.ts` base profile 增 `ermj`；`ClientGameConfig.variants.ermj` + `MahjongRulesClientView.ermj` | protocol/shared 单测；doc-sync |
| **S2 纯规则引擎** | 新增 `packages/shared/src/mahjong/ermj/`：64 张牌堆/发牌（`deck.ts`）、胡牌分解（`hu.ts`）、51 番种特征与排除判定（`fan.ts`）、加法计番与多解取最大（`score.ts`）、吃碰杠/抢杠/自摸点炮/海底（`actions.ts`、`claims.ts`）、会话（`session.ts`）、结算（`settle.ts`）、自动决策（`auto.ts`）；`session/actions/claims/settle/ting` 入口按 `variant==='ermj'` 分派（tdh/sx/xzdd 路径逐字不动） | shared 真值表 + 番种正反例 + 性质测试（零和/终止） |
| **S3 game-service** | `runtime.create` 按 `mahjongVariantPlayerCount(variant)` 校验（替换写死 4）；`view.ts` 的 `playerCount`/`pendingScoreChanges`/`buildAllMahjongViews`/`claimsForMe`/`tingSeatsOf` 动态并按 ermj 分派（吃候选 `chi` 仅万）；`record.ts` 的 `deltas`/`playerCount`/`handTypes=34`；机器人特征与单一自动决策入口 | game-service 单测 + 回归 |
| **S4 room-service + config-service** | `config-cache.supportsRoomPlayerCount(gameType, playerCount, variant?)` 扩展并更新全部调用点；`rooms.service.create/join`、`rooms.start`、`match.service`（6 段队列键正则加 `ermj`、解析/人数校验、bot 补位走 `queue.playerCount`）、`message.router.handleMatch/handleJoin` 统一按 `mahjongVariantPlayerCount` 校验 `(variant, playerCount)`；旧客户端入 ermj 房在占座前拦 `12012`；`config-cache.mahjongRules('ermj')`/`mahjongSbrGoldEnabled`；config-service 迁移 `1799800000000-MahjongErmjConfig.ts`（11 键默认）、`client-config.controller` 下发 `variants.ermj` | room/config 单测 + 迁移单测 |
| **S5 user-service + admin** | `invalidMahjongReason` 按变体推导人数（ermj=2）与手牌（34 位且筒/条位全 0）；`persistMahjong` 写 `player_count=r.playerCount`；`toMahjongDto` 读列不再硬编码 4；admin 麻将组新增 `mahjong-ermj` 域（3 页签、11 条 notes、JSON 规则编辑器 `buildErmjRulesJsonEditor`、导航叶、开关默认）与 `verify:admin*` 机械闸同步（键数 187 / active 171 / 域 7 / 导航叶 8 等） | user 单测 + `verify:admin` 系列 |
| **S6 客户端** | `GAME_MODES` 新增麻将卡「二人麻将」+ 主题 `ermj` + 图标 `mode-ermj.png`；按变体的人数解析（`ermj` 恒 2、隐藏人数选择器）；匹配/建房/进房载荷带 `variant='ermj'` + `playerCount=2`；`MahjongBoard` 新增 2 人分支 + 新纯布局模块 `mahjong-layout-2p.ts`（自己在下 / 对手在上）；`MahjongSettlement`/`history`/`GameRuleDialog` 的 ermj 分支；好友房选中二人麻将时不渲染规则表单；复用现有万/字牌素材与音效 | client 单测 + `vue-tsc` |
| **S7 conformance + 全量验证** | `mahjong-driver` 人数参数化（不再写死 4 客户端 + `playerCount: 4`）；新增 `slice-43-mahjong-ermj.ts`（配置闸/建房/2 人整局/结算/记录）；注册 `run.ts`、`package.json`、`baselines.json`；文档计数与 doc-sync 同步；全量 `pnpm test`/`lint` 与代码审查 | conformance 单测 + 全量 |

### 1.2 不做（YAGNI）

- **不新增 `GameType`**；不改 `GAME_TYPES`。不改现有 6 变体的 4 人行为（共享 4 座假设泛化为按 `playerCount`，4 人路径行为零变化，由现有回归测试与 golden 锁住）。
- **不做**：报听/上架、换三张/定缺、花猪/查叫/退税、包牌、过水锁、买马、漂分/押注、多局连庄/轮庄、赖子/鬼牌、花牌（144 张）、换牌/搓牌/过胡加倍、天胡/地胡/人和/天听（微乐番表无）、十三幺（牌池无筒条，不可成）。
- **不做好友房规则覆盖**：ermj 好友房固定用全局 `game.mahjong.ermj.rules`（`mahjongRules` 覆盖请求拒绝）；规则表单/覆盖后续另开片。
- **不做**：2 人专属经济键（复用变体 11 键与 `game.levels.mahjong.ermj` 默认档位）；SBR（`sbrGoldEnabled` 对 ermj 恒 false 语义，仅保留键形一致）；2 人专属机器人模型（用确定性启发式单一决策函数）；2 人专属语音 cue / 音效（复用现有万/字牌与吃碰杠 cue）。
- **不做**：新记录表 / 新 DDL（复用 `game_records_mahjong` + `game_record_players_mahjong`，`variant`/`player_count` 列已存在）；风控 SQL 按 variant 拆分（已知边界：ermj 与四川记录同池进入麻将胜率扫描）；记录清理任务目前不覆盖任何麻将表（既有现状，不属本片）。
- **不做**：admin ermj 规则结构化表单（v1 用 JSON 编辑器，与 tdh/sx 先后例一致）；新牌桌皮肤 / 横屏适配（沿用 v21 视觉 token）。
- **不做**：2/3 人推倒胡、2 人卡五星等地方玩法（用户未选）。

## 2. 用户裁决之外的默认口径（请确认）

以下为本 spec 的默认裁决，若不认可请在评审时指出：

1. **海底捞月**采用国标「最后一张牌」定义：和牌张为牌墙最后一张（自摸、杠后补牌、或对手打出牌墙最后一张时点炮），计 8 番、不计自摸；若最后一张打出无人胡则流局。**不做**「流局后听牌方额外摸牌」的变体解读。
2. **无起胡番门槛、无封顶**：任合法胡牌均可胡，总番 = 命中番种之和（不重复原则后），得分 = 底分 × 总番。
3. **无过水锁**：放过一次可胡的牌后仍可继续胡（沿用 tdh 先例）。
4. **庄家单局随机**（`floor(random()*2)`），不做轮庄/连庄。
5. **抢杠只抢补杠**；抢杠胡 8 番、不计胡绝张。
6. 杠不设即时杠分流水（明杠/暗杠/双明/双暗/三杠/四杠作为番种在胡牌时计入总番）；流局不退杠、不结算。
7. **首版全入口**：免费场（含免费场机器人补位）、金币场（含金币场机器人补位）、好友房、匹配；配置默认关（`enabled=false`）暗上线。

## 3. 决策表

| # | 决策 | 结论 | 依据/后果 |
|---|---|---|---|
| **D1** | 玩法载体 | `MAHJONG_VARIANTS` 追加 `'ermj'`（共 7 项）；`MAHJONG_VARIANT_LABELS.ermj='二人麻将'`；`MahjongFlow` 加 `'ermj'`；`MahjongPreset` 加 `'ermj'`；`DEFAULT_MAHJONG_VARIANT` 仍 `xzdd`。不新增 `GameType` | 用户裁决；与 tdh/sx 同构；封闭联合扩展成本最低 |
| **D2** | 人数模型 | `GAME_META.mahjong.supportedPlayerCounts=[2,4]`、`defaultPlayerCount=4`；`variant.ts` 新增零 import 叶子函数 **`mahjongVariantPlayerCount(v): 2 \| 4`**（`ermj→2`，其余→4）。协议校验、room/match、`config-cache.supportsRoomPlayerCount(gameType, playerCount, variant?)`、客户端人数解析、conformance 一律用该函数锁 `(variant, playerCount)` 配对；错配 ⇒ `12012`（建房/入房/匹配/开局）或 `ProtocolError`（出站校验）。客户端麻将人数选择器隐藏（每变体单一人数） | 单一真源；防止 `supportsPlayerCount('mahjong',2)` 后血战/推倒胡等被开成 2 人房 |
| **D3** | 牌张与编码 | 64 张：万 1–9 各 4（36）+ 风 东南西北 各 4（16）+ 箭 中发白 各 4（12）。牌编码沿用 `Tile`：万 `s=0,r=1..9`、风 `s=3,r=1..4`、箭 `s=4,r=1..3`；**禁止 `s=1/2`（筒/条）**。`tileModeOfVariant('ermj')='wan+honor'`（只接受 `s===0 \|\| s>=3`）。手牌计数串沿用 **34 位**（`encodeMahjongHand(hand,34)`），ermj 要求索引 9..26（筒/条）计数为 0；客户端 `wan/feng/jian` 牌面素材已存在 | 复用现有 Tile/渲染/记录；协议与记录双向拒绝筒条混入 |
| **D4** | 发牌与开局 | 洗 64；座位 0/1 各 13 张；庄家 `Math.floor(random()*2)` 立即摸第 14 张（写 `lastDraw`），开局后牌墙 **37** 张；`state='play'` 直接开局（无 exchange/lack）；`variant='ermj'`、`playerCount: 2` | 与 tdh 开局同构（tdh `session.ts`）；不改 `dealMahjong` |
| **D5** | 行牌动作 | 可**吃**（仅万；对手弃牌即可吃，2 人下不受“只能吃上家”限制；`claim='chi'` 带 2 张同花连续万）、**碰**、**直杠**、**补杠**、**暗杠**。优先级 **胡 > 杠/碰 > 吃 > 摸牌**；吃/碰后直接出牌，杠后从牌墙头部补 1 张；牌墙为空禁止任何杠；**抢杠只抢补杠**（沿用 tdh `rob` 窗口）；**无过水锁**。吃候选校验复用 tdh 的 `tdhChiOptions`/`tdhChiResponseValid` 思路（新写 `ermjChiOptions`/`ermjChiResponseValid`，限定万） | 复用 tdh 动作骨架与 `makeChi/makePeng/makeMeldedGang/makeAddedGang/makeConcealedGang`；避免 `%4` 座位耦合（新模块全走 `(seat+1)%2` 或显式 `players` 遍历） |
| **D6** | 胡牌与终局 | 胡法：**自摸**（`selfDrawHu`）、**点炮**（`claim='hu'`，`allowDiscardWin` 默认开）、**抢杠胡**（`rob` 窗口）、**杠上开花**（杠后补牌成胡）。牌型：**标准型**（4 面子 + 1 将；顺子仅万，刻子/杠可为万或字，将可任意）、**七对**（4 张相同算两对）、**连七对**（11223344556677 万）、**九莲宝灯**（门清万 1112345678999 + 任意万）。任一胡即终局 `endReason='win'`；流局 `endReason='wallEmpty'`、`liuju=true`、`winnerSeats=[]`。**海底捞月**：和牌张为牌墙最后一张（自摸/杠后补牌/对手打出最后一张点炮），8 番、不计自摸；若最后一张打出无人胡则流局。**胡绝张**：和牌张在本局明示牌（双方弃牌 + 双方副露 + 自己副露，不含自己手牌）中已出现 3 张；抢杠胡不计胡绝张 | 牌型/番种定义落入 `docs/games/ermj.md`；无 十三幺/天胡等 |
| **D7** | 番种与计番 | 固定内置 **51 番种**（微乐官方表，见 §4.1，**不进配置对象**，后台不可改）；**加法计番** + 国标不重复原则（逐番种不计关系落 `docs/games/ermj.md`，如大四喜不计三风刻/碰碰胡/幺九刻、九莲宝灯不计清一色/门前清/不求人/幺九刻、不求人/杠上开花/海底捞月/连七对等按表排除）。对全部合法分解（标准型分解 + 七对族特殊型）分别算番**取总番最大者**；平分时按确定性 tie-break（最高单番大者优先，其次 `items` 字典序）选一。**0 起胡、无封顶**。`items` 为人类可读串，格式 `${番种中文名}×${番数}`（按番数降序、同番按规则文档顺序） | 番表是本次最大新代码；需正反例 + 独立 oracle 对拍 |
| **D8** | 计分与结算 | 总番 `F`；`unit = baseScore × F`；赢家 `+unit`，付款方 `−unit`：自摸/杠上开花 ⇒ 对手付；点炮 ⇒ 放炮者付；抢杠 ⇒ 被抢者付；流局 ⇒ 全 0。**无即时杠分事件**。沿用 `MahjongSettlementResult`：`playerCount: 2`、`variant:'ermj'`、`endReason: 'win' \| 'wallEmpty'`、`fanDetails=[{seat, fan:F, multiplier:F, items}]`、`events=[hu 事件]`（自摸 `fromSeat:null`；点炮/抢杠 `fromSeat:对手`；`payers=[{seat:付款方, amount:unit}]`）；`burn/chajiao/huazhuSeats/writtenOff` 全空数组；`revealedHands` 仅赢家；`meldsBySeat` 2 座；`lackSuits:[null,null]`；`rulesPreset:'ermj'` | 纯函数 `settleErmj`；零和；room-service `computeMahjongSettlement` 已按事件动态逐座，无需改结构 |
| **D9** | 规则对象与配置 | `ErmjRulesConfig = { allowDiscardWin: boolean(默认 true), allowRobKong: boolean(默认 true), drawWallLeft: number(默认 0, 0..8) }`（`drawWallLeft=0` 即摸空流局，>0 时 `wall.length<=N` 且无待处理窗口即流局）；`ermj-rules.ts` 导出 `DEFAULT_ERMJ_RULES_CONFIG`、`DEFAULT_ERMJ_RULES`、`DEFAULT_ERMJ_RULES_INPUT={preset:'ermj',rulesVersion:1,claimWindowMs:5000,ermj:{...}}`、`parseErmjRules`（严格白名单）、`ermjRulesOf`；`parseMahjongRules` 的 `ermj` 分支只允许 4 键；`parseMahjongRulesSnapshot` 认 ermj。新增 11 键 `game.mahjong.ermj.{enabled,freeRoomEnabled,goldRoomEnabled,friendRoomEnabled,freeBotFillEnabled,goldBotFillEnabled,entryMultiplier,rakePercent,sbrGoldEnabled,rules}` + `game.levels.mahjong.ermj`；种子：`enabled/free/gold/friend/freeBot/goldBot/sbr=false`、`entryMultiplier=10`、`rakePercent=0`、`rules=DEFAULT_ERMJ_RULES_INPUT`、档位 `MAHJONG_DEFAULT_LEVELS`；**CONFIG_KEYS 176→187**；迁移 `1799800000000-MahjongErmjConfig.ts`；`ClientGameConfig.variants.ermj`、`MahjongRulesClientView.ermj`；`mahjongSbrGoldEnabled('ermj')` 恒 false | 与 tdh/sx 同构；固定番表避免后台改坏计番；配置默认关 |
| **D10** | 视图/结算/记录类型放宽 | `MahjongPlayerView` / `MahjongSettlementResult` / `MahjongRecordEnvelope` / `MahjongRecordView` 的 `playerCount` 改为 `2 \| 4`；所有按座数组长度 = `playerCount`（`cardCounts/trustees/lackSuits/melds/discards/isOut/declaredTing?/scoreChanges/meldsBySeat`）。`validate.ts` 新增统一判定 `mahjongPlayerCountOfVariant(variant)` 并强制：**ermj ⇔ playerCount 2，其余（含缺省）⇔ 4**；`seat/winnerSeats/huazhuSeats/scoreChanges[].seat` 范围 `0..playerCount−1`；`game.finished` 麻将分支的 `winnerSeats/huazhuSeats` 上界改按 payload `playerCount`（缺省 4，需与 variant 一致）；`endReason` 按变体约束（ermj 仅 `win\|wallEmpty`）。`room.match` / `room.join` / `room.matched` 的 `(variant, playerCount)` 一致性校验走同一函数 | 不新开一套视图类型（与 ddz2 的差异：麻将字段 95% 相同，广度大于差异）；校验集中一处防止 2 座形状泄入 4 人路径 |
| **D11** | 纯规则模块与分派 | 新增 `packages/shared/src/mahjong/ermj/{deck,hu,fan,score,actions,claims,session,settle,auto,index}.ts`，导出名统一 `Ermj` 前缀（`ERMJ_DEAL_SIZE=13`、`ERMJ_SEATS=2`、`ERMJ_WALL_SIZE=64`、`createErmjSession`、`dealErmj`、`applyErmjAction`、`timeoutErmj`、`autoErmjAction`/`decideErmjAutoAction`、`ermjCheckHu`、`ermjCanPeng`、`ermjCanGangFromDiscard`、`ermjClaimCandidatesFor`、`ermjRobKongCandidates`、`ermjChiOptions`/`ermjChiResponseValid`、`ermjHuDecompositions`、`scoreErmjBestHand`、`ermjTingTiles`/`ermjTingResult`、`settleErmj`）。分派入口（按 `variantOf(session)==='ermj'` 或 `rules.preset==='ermj'`）：`session.ts` `createMahjongSession` / `finishMahjong`（endReason `win\|wallEmpty`）、`actions.ts` `applyMahjongAction`/`timeoutMahjong`/`autoAction`、`claims.ts` `checkHu`/`canPeng`/`canGangFromDiscard`/`claimCandidates`/`isForcedHu`（ermj 恒 false）、`settle.ts` `settleMahjong`、`ting.ts` `computeTing`/`tingTiles`/`tingResult`/`isTing`。`shared/src/index.ts` 导出 `ermj`；tdh/sx/xzdd 既有分支逐字不动 | 隔离规则；与 tdh/sx 分派同构；`hu` 分解基于 34 位计数但顺子仅万 |
| **D12** | game-service | `runtime.create`：先取 `variant=input.variant ?? 'xzdd'`，要求 `input.playerCount === mahjongVariantPlayerCount(variant)` 否则抛错（替换 `!==4`）；`view.ts`：`buildMahjongView` 返回 `playerCount: session.playerCount`，`pendingScoreChanges` deltas 长度 = `session.players.length`，`buildAllMahjongViews` 按 `session.players.map(p=>p.seat)`；`claimsForMe` 增 `ermj` 分派（`claimsForMeErmj`：胡/杠/碰/吃候选，吃候选带 `chiOptions`）；`tingSeatsOf` 增 ermj 分支；`record.ts`：`handTypes` ermj 走 34、`deltas` 长度动态、`playerCount: session.playerCount`。`buildRobotInput` 按 `session.players` 动态（feature 数组已按 seats 映射）；`autoErmjAction` 与 `timeoutErmj` 共用 `decideErmjAutoAction`；`ws.gateway.ts:170` 本地记录类型 `playerCount` 改 `2\|4` | 4 人路径零行为变化；机器人/托管/超时同一决策函数（adding-a-game-mode #8） |
| **D13** | room-service | `config-cache.supportsRoomPlayerCount(gameType, playerCount, variant?)`：按玩法读配置开关，麻将分支要求 `supportsPlayerCount(gameType,playerCount) && playerCount === mahjongVariantPlayerCount(variant ?? 'xzdd')`；所有调用点（`rooms.service.create/join`、`rooms.start`、`match.service.processQueue`、`message.router.handleMatch`）补传 variant。`create`：麻将人数默认值 = `mahjongVariantPlayerCount(effectiveVariant)`；dto 显式人数错配 ⇒ `12012`；规则覆盖仅非 ermj 允许（`parseMahjongRoomOverrides('ermj', …)` 拒绝）；ermj 房不写 `mahjongRules` 快照。`join`：ermj 房要求请求带 `playerCount===2`（REST/WS，占座前拦旧客户端 ⇒ `12012`）。`match.service`：6 段队列键正则加 `ermj`；`parseMatchQueueKey` 校验麻将 `(variant, playerCount)` 配对；`matchQueueKey` 对非 xzdd 已生成 6 段键；机器人补位走 `queue.playerCount`（`processQueueNoBots` 仅在关补位时）；`resolveMahjongProfileRequest` base profile 加 `ermj`。`rooms.start`：ermj 规则取 `configCache.mahjongRules('ermj')`；SBR burn48 闸排除 ermj；`fillBots`/`capabilitiesFor` 动态。`settle.service` 按既有动态座位校验，无 4 假设 | 匹配/房间按 variant+playerCount 已隔离；2 人队列天然只凑 2 人 |
| **D14** | 记录与历史数据 | 复用两表、**无 DDL**：`invalidMahjongReason` 先判定 variant，再按 `mahjongVariantPlayerCount(variant)` 校验 `result.playerCount`/`r.playerCount`/`seats.length`/`scoreChanges.length`/座位范围/`dealerSeat`/`huHistory.seat`；手牌长度：ermj 为 34 位且索引 9..26 必须为 `'0'`（否则拒），tdh/sx/hz 34 位、其余 27 位。`persistMahjong` 的 `player_count` 写 `r.playerCount`（经校验必为 2/4）；`toMahjongDto` 的 `playerCount` 读 `r.player_count`（按变体归一校验）；`records.controller` 的 `variant` 白名单经 `isMahjongVariant` 自动含 `ermj`；`GET /api/records/mine?gameType=mahjong&variant=ermj` 直接可用。已知边界：`risk/scan.service.ts` 不区分 variant（记录分片登记） | 记录自然隔离；查询/历史按 variant 过滤已支持 |
| **D15** | 客户端 | `GAME_MODES` 增麻将卡 `{id:'mahjong',variant:'ermj',name:'二人麻将',shortName:'二人麻将',family:'mahjong',iconChar:'双',tagline:'两人对战，番种定胜负',theme:'ermj',icon:'mode-ermj.png',description: MAHJONG_ERMJ_RULE_SUMMARY}`；`GameModeTheme` 加 `'ermj'`、`uni.scss` 主题令牌、lobby 主题样式、`static/ui/mode-ermj.png` + `ui-icons.json`、`rule-summary.ts` 静态与动态摘要、`GameRuleDialog` 快照形状认 `preset:'ermj'`。人数：`resolveActivePlayerCounts` 对麻将按 `mahjongVariantPlayerCount(activeVariant)` 与服务器下发取交集（结果恒 1 项 ⇒ 不渲染人数选择器）；`effectivePlayerCount` ermj=2；匹配 `room.match` / `rest.createRoom` / `room.join` 带 `variant:'ermj'` + `playerCount:2`；`useGameSession.joinMatchedRoom` 与 `resolveJoinPlayerCount` 对麻将 ermj 带 `playerCount:2`；`room.matched` 回包同样生效。牌桌：`MahjongBoard.vue` 新增 `isTwoPlayer = view.playerCount === 2` 分支（对手座 `1 - me`），新纯布局模块 `apps/client/src/game/mahjong-layout-2p.ts`（自己在下、对手在上；复用 v21 牌尺寸/间距/牌河列数/座位牌/角标 token，去掉左右两槽；输入 `{self, top, tingCount?}`，输出 `rivers/seatPlates/cornerBadges/melds/callouts/bannerAnchors` 两槽），操作条/决策托盘/吃碰杠胡候选/托管/听牌复用现有组件。结算 `MahjongSettlement.vue` 增 `isErmj` 分支（标题「二人麻将」、单位番、逐行错峰按行数动态）；`history.vue` `MAHJONG_VARIANT_LABEL` 加 `ermj:'二人麻将'`（筛选子菜单由 `GAME_MODES` 自动派生）；好友房：`isErmjActive` 走无规则表单分支（提交仅 `variant` + `playerCount: 2`）。音效/语音不改（字牌语音为 null 已有回落） | 复用现有素材与组件；现 6 变体 4 人桌逻辑不动 |
| **D16** | 好友房 | ermj 好友房允许免费房/练习模式建房、邀请码入房、房间列表按 variant 过滤、`roomVariantLabel` 加二人麻将；**不支持规则覆盖**（请求携带非空覆盖 ⇒ 通道既有错误拒绝）；始终用全局 `game.mahjong.ermj.rules` | 缩小首版范围；后台仍可全局调规则 |
| **D17** | 机械闸与文档锁 | `docs/games/ermj.md` 为唯一规则真源并进 `doc-sync.test.ts`（变体数 7、键数 187、ermj 11 键后缀、文档关键词锚点）；`docs/games/mahjong.md` 计数同步（176→187、麻将域 71→82 键、六→七变体）；`docs/client-protocol.md` 补 ermj/`playerCount=2` 口径；`profile.test`/`variant.test`/`config.test`/`sx-protocol.test`/`tdh-protocol.test`/`game.test`/`history-mahjong.test`/`game-modes-variants.test`/`mode-theme.test` 等精确计数锚点同步；`verify:admin` 系列脚本计数锚点同步（`scripts/verify-admin-static.mjs` 等） | 每任务同提交；计划阶段以实跑输出为准 |
| **D18** | 暗上线与回滚 | 全部 11 键种子默认关（`enabled=false`），admin 开启；无 DDL 迁移（config 迁移可 down 删 11 键）；回滚 = 关 `game.mahjong.ermj.enabled`（新入口 12012、在途票走 `12007`、存量房开局 fatal）；无数据回填 | 沿用变体开关六点执法 |
| **D19** | 错误处理与边界 | 失败关闭（fail-closed）：① `(variant, playerCount)` 错配 ⇒ 建房/进房/匹配 `12012`，出站/入站校验 `ProtocolError`，开局 `failPdkStart` fatal；② ermj 任何出站/入站视图/动作/结算/记录出现 `s∈{1,2}` ⇒ 拒绝；③ 牌墙空禁杠；④ 吃仅万且两张手牌同花连续；⑤ 抢杠仅补杠；⑥ 记录 `player_count`/`seats`/`scoreChanges`/手牌长度/筒条位与 variant 不符 ⇒ user-service 拒绝写入/告警；⑦ 流局零分不产生事件；⑧ 旧客户端入 ermj 房/建房不带 `playerCount` ⇒ 占座前 `12012`；⑨ 规则快照缺 `ermj` 键/预设不符 ⇒ 配置校验拒绝（10007/10001 沿既有路径） | 与仓库“不静默降级”红线一致 |

## 4. 规则口径（唯一真源落 `docs/games/ermj.md`，S1 写全）

### 4.1 番种表（微乐官方 51 项，固定内置）

| 番数 | 番种（中文名） |
|---|---|
| 1 番 | 边张、坎张、单吊将、幺九刻、明杠、连六、自摸、老少副、一般高 |
| 2 番 | 四归一、门前清、双暗刻、箭刻、暗杠、断幺、不求人、全带幺、胡绝张、双明杠 |
| 6 番 | 双暗杠、双箭刻、混一色、碰碰胡、全求人 |
| 8 番 | 抢杠胡、杠上开花、海底捞月 |
| 12 番 | 三风刻、小于五、大于五 |
| 16 番 | 清龙、三暗刻、一色三步高 |
| 24 番 | 七对、清一色、一色三同顺、一色三节高 |
| 32 番 | 混幺九、三杠、一色四步高 |
| 48 番 | 一色四同顺、一色四节高 |
| 64 番 | 字一色、小四喜、小三元、四暗刻、一色双龙会 |
| 88 番 | 大四喜、大三元、连七对、四杠、九莲宝灯 |

- 每项“成立条件 / 不计关系”逐条写入 `docs/games/ermj.md`（以国标定义为准，番数按上表；**番表外番种一律不计**，如平和、三色同顺、推不倒、无番和、杠上炮、花牌等均不存在）。
- 不重复原则 + 逐番种不计清单（例：大四喜不计三风刻/碰碰胡/幺九刻；大三元不计双箭刻/箭刻；九莲宝灯不计清一色/门前清/不求人/幺九刻；四杠不计三杠/双明杠/双暗杠/明杠/暗杠/单吊将；连七对不计清一色/七对/不求人/单吊将；字一色不计碰碰胡/混幺九/全带幺/幺九刻；不求人 不计 门前清/自摸；杠上开花/海底捞月 不计 自摸；抢杠胡 不计 胡绝张 等；完整表以规则文档为准）。
- 多解取最大：对标准型全部不重复分解 + 七对族（七对/连七对）分别计算，取总番最大。
- “门前清/不求人/全求人”等副露相关判定、边张/坎张/单吊将的听形判定、一色三步高/三节高/三同顺/四步高/四节高/四同顺与清龙/连六/老少副/一般高的多解组合，按分解逐项判定。

### 4.2 行牌与流程要点

- 2 人对坐（座位 0/1）；吃仅万；吃/碰/直杠响应对手弃牌；补杠响应窗口（若 `allowRobKong` 且对手可胡 ⇒ `rob` 窗口，胡则抢杠，过则补杠成立并补牌）；暗杠直接执行后补牌。
- 听牌提示（`tingTiles`/`tingResult`）与 `tingSeats` 复用协议字段（不强制报听、无 `declaredTing`）。
- 海底/杠上开花/抢杠/点炮的番种加成随胡牌事件一次结算；不做即时杠分事件。
- 超时/托管/机器人：`decideErmjAutoAction` 单一入口——能胡即胡；能杠按 `allowRobKong`/牌墙余量决定（暗杠/补杠/直杠按固定优先级）；能碰/吃时按简化收益（能形成刻/顺即取）；否则按“先打字牌、再打孤张、再打边张，最后按 `tileType` 升序”出牌（确定性、可终止）。

### 4.3 流局与边界

- 流局：`wall.length <= drawWallLeft`（默认 0 = 摸空）且无待处理响应/抢杠窗口 ⇒ `endReason='wallEmpty'`；`winnerSeats=[]`；零分。
- 最后一张牌：摸到/打出最后一张时的胡计海底捞月；无人胡且无牌可摸 ⇒ 流局。
- 杠时牌墙为空禁止（无补牌）；牌墙剩 1 张可杠，补走最后一张。

## 5. 实现设计（分层要点）

### 5.1 协议层（packages/protocol）

- `mahjong/variant.ts`：`MAHJONG_VARIANTS` 追加 `ermj`、label、`MahjongFlow` 加 `ermj`、`mahjongFlowOf` 返回 `ermj`、**`mahjongVariantPlayerCount(v)`**（2/4）与 `mahjongVariantPlayerCountsOf(v)`（可复用）。
- `mahjong/ermj-rules.ts`（新）：`ErmjRulesConfig`、默认值、`parseErmjRules`、`ermjRulesOf`、`DEFAULT_ERMJ_RULES_INPUT`。
- `mahjong/rules.ts`：`MahjongPreset` 加 `ermj`；`MahjongRulesConfig.ermj?`；`parseMahjongRules` 的 ermj 分支（4 键白名单）；`parseMahjongRulesSnapshot` 认 ermj；`DEFAULT_ERMJ_RULES`；`mahjongRulesPreset`。
- `mahjong/sx-rules.ts` `assertMahjongRulesVariant`：ermj 要求 `preset==='ermj' && rules.ermj` 且无 `sx/tdh/hz`；对其他变体拒绝 ermj preset/字段。
- `mahjong/tdh-rules.ts`/`sx-rules.ts` 不动；`room-rules.ts` `mahjongPresetMatchesVariant` 加 ermj；`parseMahjongRoomOverrides`/`mergeMahjongRoomRules`/`parseMahjongRoomRulesSnapshot` 对 ermj 明确拒绝自定义覆盖（或只允许空覆盖，错误路径沿用现有 `DomainError`/`ProtocolError`）。
- `mahjong/types.ts`：视图/结算/记录 `playerCount: 2 | 4`；`MahjongRecordView.playerCount: 2 | 4`；`MahjongRobotFeatures` 无 4 长假设（按 players 映射）。
- `validate.ts`：`tileModeOfVariant('ermj')='wan+honor'`；`assertTile` 支持 `wan+honor`；`assertMahjongPlayerView`/`assertMahjongSettlement`/`game.finished`/`room.matched`/`room.state_update`/`room.match`/`room.join` 统一用 `mahjongPlayerCountOfVariant` 锁配对与数组长度；`assertMahjongMeldView` 按 `wan+honor` 校验吃/碰/杠牌张；`validateRecordMoneyDelta`/`RecordWriteRequest` 通过 `supportsPlayerCount` + variant 校验。
- `config.ts`：11 键加入 `CONFIG_KEYS`（187）、`GAME_BOOLEAN_KEYS`/`GAME_RAKE_KEYS`/`GAME_ENTRY_MULTIPLIER_KEYS`/levels/rules 解析分支；`ClientGameVariantConfig`/`ClientGameConfig.variants` 加 `ermj`。
- `mahjong/client-view.ts`：`MahjongRulesClientView.ermj?` + `mahjongRulesClientView` 拷贝。
- `mahjong/rule-summary.ts`：`MAHJONG_ERMJ_RULE_SUMMARY`（静态全文，含用牌/行牌/胡法/番表摘要/海底/超时）、`buildMahjongRuleSummary`/`Compact` 的 ermj 分支。
- `mahjong/profile.ts`：`BASE_PROFILES` 加 `{id:'ermj', family:'ermj', baseVariant:'ermj', ...}`；`MahjongProfileDef.family` 加 `'ermj'`；无 option profile。
- `game.ts`：`GAME_META.mahjong.supportedPlayerCounts=[2,4]`（注释同步）；`capabilitiesFor('mahjong',2)` 返回麻将能力位（bots/goldRoom/voice 保持 true）。
- `messages.ts`/`views.ts`：`room.match`/`room.join`/`room.matched` 的 variant 联合自动含 ermj；`GameViewBase.cardCounts/trustees` 长度按 `playerCount` 已动态。

### 5.2 纯规则层（packages/shared/src/mahjong/ermj/）

- `deck.ts`：`ERMJ_SEATS=2`、`ERMJ_DEAL_SIZE=13`、`ERMJ_WALL_SIZE=64`；`createErmjDeck()`（16 种牌 ×4：万 type 0..8、风 27..30、箭 31..33）；`dealErmj(random,testWall)` 发 13×2 + 牌墙 38；`createErmjSession` 庄家随机 2 立即摸第 14 张（墙 37）。
- `hu.ts`：`ermjStandardDecompositions(hand, melds)`（pair 遍历 0..33，顺子仅 type<9 且同顺，刻子/杠含字牌；副露按面子计）；`isErmjSevenPairs`（含四张作两对）；`isErmjLianQiDui`（万 1–7 各 2）；`isErmjJiuLianBaoDeng`（门清，万 1112345678999 + 1）；`ermjHuDecompositions` 返回全部候选分解（标准型 + 七对族）；`canErmjHu`。
- `fan.ts`：特征提取（隐藏刻/明刻/暗杠/明杠/补杠、将、副露种类、门前清、自摸/点炮/抢杠/杠上开花/海底、等）；51 个番种判定函数（逐项 `(features, decomposition) => boolean`）与不计关系表（`EXCLUSION[fan] = Set<fan>`）；`countErmjFeatures`。
- `score.ts`：`scoreErmjDecomposition(decomp, ctx)` 计算命中番种、剔除被排除项、求和与 items；`scoreErmjBestHand(hand, melds, ctx)` 遍历全部分解取最大（tie-break）；`ermjTingTiles`/`ermjTingResult`（枚举 16 种牌 + 剩余张数约束）。
- `claims.ts`：`ermjCheckHu`（自摸/点炮/抢杠/杠上开花/海底上下文 + 计番）、`ermjCanPeng`、`ermjCanGangFromDiscard`、`ermjChiOptions`（仅万顺子）、`ermjChiResponseValid`、`ermjClaimCandidatesFor`（响应座位 = 对手 `1-fromSeat`）、`ermjRobKongCandidates`（仅补杠；`allowRobKong`）、`ermjSortByDistance`（2 人简化）。
- `actions.ts`：`applyErmjAction`（discard/claim/concealedGang/addedGang/selfDrawHu；`claim` 的 hu/gang/peng/chi/pass；吃/碰/杠执行与响应窗口 `claim`/`rob`；`resolveErmjClaims`；`markErmjHu`、`addHuEvent`（`payers=[{seat:付款方, amount: baseScore*F}]`）、`finishErmj`）、`timeoutErmj`、`autoErmjAction`。
- `session.ts`：`createErmjSession`（`playerCount: 2`、`variant:'ermj'`、`dealerSeat=floor(random()*2)`、`wall`、`lastDraw`、`windowId` 等，字段对齐 `MahjongSession`）。
- `settle.ts`：`settleErmj(session)`（零和、`playerCount:2`、`fanDetails`、`events`、`revealedHands`、`meldsBySeat`、`lackSuits:[null,null]`、`rulesPreset:'ermj'`）。
- `auto.ts`：`decideErmjAutoAction`（bot/托管/超时共用；见 §4.2）。
- 分派：`shared/mahjong/{session,actions,claims,settle,ting}.ts` 在现有 `tdh/sx` 分支旁加 `ermj` 分支；`packages/shared/src/index.ts` 导出 `./mahjong/ermj`。

### 5.3 服务链

- **game-service**：`runtime.ts` `create` 校验（`mahjongVariantPlayerCount`）；`view.ts` `claimsForMe`/`tingSeatsOf`/`pendingScoreChanges`/`buildMahjongView`/`buildAllMahjongViews`（按 dur 动态，ermj 走 `claimsForMeErmj`）；`record.ts` 动态 `playerCount`/`deltas`/`handTypes`；`runtime.buildRobotInput` 已有 `variant`，ermj 自动；`autoErmjAction` 接入 `driveOneMahjongAuto`（既有）。
- **room-service**：
  - `config-cache.service.ts`：`supportsRoomPlayerCount(gameType, playerCount, variant?)`；`mahjongRules(v)` 加 ermj 分支（`DEFAULT_ERMJ_RULES_INPUT` 解析）；`mahjongSbrGoldEnabled` 对 ermj 恒 false；`entryMultiplier`/`baseScoreLevels`/`mahjongVariantEnabled` 通用键路径确认涵盖 ermj（`keyOf` 自动）。
  - `rooms.service.ts`：`create`（默认人数按变体；显式人数错配 `12012`；`parseMahjongRoomOverrides('ermj')` 拒绝覆盖；ermj 不写 `mahjongRules` 快照）；`join`（ermj 要求请求 `playerCount===2`，在 `claimSeat` 前拦截；`roomVariant`/profile 校验走既有）；`createGameRoom` 透传 playerCount 2。
  - `rooms.start.ts`：ermj 规则分支（`configCache.mahjongRules('ermj')` + `parseMahjongRules` + `assertMahjongRulesVariant`）；SBR 闸排除 ermj；`fillBots` 按 `maxPlayers` 动态（`empty = maxPlayers - players.length`）；`capabilitiesFor('mahjong', 2)`。
  - `match.service.ts`：6 段队列正则加 `ermj`（`xlch|xzdd_hz|xlch_hz|tdh|sx|ermj` 或从 `MAHJONG_VARIANTS` 派生排除 xzdd）；`parseMatchQueueKey` 校验 `(variant, playerCount)` 配对；`processQueue` 的 `variant`/`playerCount` 闸；`botFillEnabled` 已按 variant；`startGroup` 把 `queue.playerCount` 传给 `createGameRoom`。
  - `message.router.ts`：`handleMatch`/`handleJoin` 透传/校验 playerCount 与 variant 配对，入队/入座前拦截；`ws.gateway.ts` 本地记录类型 `playerCount: 2 | 4`。
  - `rooms.controller.ts` / `rooms.dto.ts`：`variant` 白名单由 `MAHJONG_VARIANTS` 自动含 ermj；`create/join` 透传 `playerCount`。
  - `settle.service.ts`：无 4 假设（动态 `seatNumbers.length`/`0..playerCount-1`），仅补 `variant` 相关测试。
- **config-service**：迁移 `1799800000000-MahjongErmjConfig.ts`（`ERMJ_CONFIG_KEYS` 11 键、默认为 D9、up/down 同 tdh/sx 模式）；`client-config.controller.ts`：`readMahjongRules` 认 ermj，`readMahjongVariant('ermj')` 加入显式变体分支（entryMultiplier 等），`variants` 增 `ermj`；fixture/测试计数同步。
- **user-service**：`record.rpc.controller.ts` `invalidMahjongReason`/`persistMahjong` 按 D14 改；`records.service.ts` `toMahjongDto` 读 `player_count`；`records.controller.ts` variant 白名单自动；查询/清理测试补 ermj 用例。
- **admin**：`CONFIG_IA` 麻将组加 `mahjong-ermj` 域（3 页签：`rules`=[levels,rules]、`rooms`=5 开关、`goldEconomy`=[entryMultiplier,rakePercent,sbrGoldEnabled]）；`CONFIG_NOTES` 11 条；`CONFIG_CONTROLS`/`GAME_SWITCH_DEFAULTS`；`STRUCT_KEYS`/`STRUCT_META` 加 `game.levels.mahjong.ermj`、`game.mahjong.ermj.rules`；`buildStructCard` 分派 `buildErmjRulesJsonEditor`（JSON textarea + 严格 parseErmjRules 提示）；`CFG_NAV` 叶 `nav-cfg-mahjong-ermj-btn`；`admin/index.html`；`scripts/verify-admin-static.mjs` 等计数锚点同步（187/171/域 7/导航叶 8/ STRUCT_KEYS 19 等，以脚本实跑为准）。

### 5.4 客户端

- `gameModes.ts`：新条目 + `GameModeTheme` `ermj` + static summary import；`CLIENT_TABLE_PLAYER_COUNTS.mahjong` 改为 `[2,4]`（仅用于与服务端并集求交）；新增按变体人数解析（`resolveActivePlayerCounts` 麻将分支返回 `[mahjongVariantPlayerCount(activeVariant)]` 且仅在服务器支持时返回，否则空；`effectivePlayerCount` 同步）。
- `pages/lobby/lobby.vue`：主题样式（`$ftl-color-mode-ermj`、fallback 徽章）、卡片可见性走 `variantPlayable('ermj')`；`stores/game.ts` `resolveMahjongVariantConfig` 对非 xzdd 通用（ermj 要求 `enabled===true` + 非空 `baseScoreLevels`）。
- `pages/game/game.vue`：`isErmjActive`；好友房无规则表单分支（建/重置逻辑避免误发 `mahjongRules`）；`createRoom`/`room.match` 传 `variant` + `playerCount:2`；`resolveJoinPlayerCount` 对 ermj 房返回 2；房间列表/变体标签/标题。
- `composables/useGameSession.ts`：`joinMatchedRoom`/matched 处理对 mahjong ermj 带 `playerCount:2`，`setPlayerCount(2)`；`applySnapshot` 已回写 `playerCount`。
- `components/table/mahjong/MahjongBoard.vue` + 新 `game/mahjong-layout-2p.ts`：两座布局（自己下/对手上；河道/副露/座位牌/角标/叫牌点位置），`me=view.seat`、`opponent=1-me`；两座数组来自视图（禁止再写 `[0,1,2,3]`）；决策托盘/操作条/托管/听牌/结算入口复用；`MahjongDecisionTray.vue` 已支持 `chi` 按钮（tdh 复用），确认 ermj `claimsForMe` 形状一致即可。
- `components/MahjongSettlement.vue`：`isErmj`（标题、单位番、items 渲染、结束原因文案）；四行错峰改为按 `scoreChanges.length` 动态（2 行 0/35ms）。
- `pages/history/history.vue`：`MAHJONG_VARIANT_LABEL` 加 ermj；二级筛选派生自动；卡片显示 `playerCount=2`。
- `components/GameRuleDialog.vue`：`isMahjongSnapshotShape` 认 `preset:'ermj'` + `ermj` 字段；`parseMahjongForDisplay`/全局回落 `mahjongRulesByVariant.ermj`；`buildMahjongRuleSummary(...,'ermj')`。
- 素材：`static/ui/mode-ermj.png` + `ui-icons.json` 同步；牌面复用 `pages/table/static/mahjong/{my,top}/` 已有 `wan-1..9/feng-1..4/jian-1..3`（不需要 left/right，但素材保留）。

### 5.5 Conformance

- `tools/conformance/src/lib/mahjong-driver.ts`：`mahjongMatchPayload`/`mahjongJoinPayload` 带 `playerCount` 参数（默认 4），`startMahjongRoom` 按 `playerCount` 建 N 个客户端（不再写死 4）；ermj 动作 oracle 分支（吃/胡/杠/过）。
- 新 `slices/slice-43-mahjong-ermj.ts`：配置种子/开关闸 + ermj 建档/建房 + 2 人整局（吃碰杠胡至少覆盖若干路径）+ 结算形状（2 座零和）+ 记录落库/查询；注册 `run.ts`（追加末尾）、`tools/conformance/package.json`（`conformance:slice-43-mahjong-ermj`）、`baselines.json`（如现有结构允许；无则按 slice-40/41/42 先例只登记脚本）。

## 6. 测试判据

| 层 | 必测 |
|---|---|
| protocol | `MAHJONG_VARIANTS` 7 项/标签/flow；`mahjongVariantPlayerCount` 真值表；`ErmjRulesConfig` 解析/默认/错误；`parseMahjongRules` ermj 白名单与互斥；`assertMahjongRulesVariant` ermj；`validate` 的 `wan+honor` 牌张与 `(variant, playerCount)` 矩阵（视图/结算/记录/`game.finished`/`room.match`/`room.join`/`room.matched`）；`CONFIG_KEYS` 187 与客户端 variants.ermj；rule-summary 静态/动态 |
| shared | `ermj` 单元：牌堆 64/发牌 13×2+庄 14/墙 37；胡分解（标准型/七对含四张/连七对/九莲宝灯/非胡反例）；51 番种每个正例+反例+不计关系；多解取最大；听牌枚举；吃碰杠/抢杠/自摸点炮/杠上开花/海底/流局/零和；`decideErmjAutoAction` 终止；独立 oracle 或 golden 对拍（固定牌墙）；既有 tdh/sx/xzdd 全回归绿 |
| game-service | runtime.create 人数错配拒绝；2 座 view（数组长 2、`playerCount:2`、无 `declaredTing`/`exchangeResult`）；`claimsForMe` 吃候选仅万；record `hand` 34 位/`playerCount:2`；机器人驱动走 `autoErmjAction` |
| room-service | `supportsRoomPlayerCount` 新签名与调用点；create/join/match 的 `(variant, playerCount)` 错配 `12012`；旧客户端进 ermj 房无 `playerCount` 被占座前拦；6 段队列键解析含 ermj；机器人补位 2 人；开局闸（enabled/free/gold/friend/bots 暗上线矩阵）；结算形状 2 座 |
| config-service | 迁移 up/down、种子 187 键、`/api/config` variants.ermj 与 `games.mahjong.supportedPlayerCounts=[2,4]`；客户端配置归一化 |
| user-service | `invalidMahjongReason` ermj 2 座/34 位/筒条位 0/错配拒绝；`persistMahjong` `player_count=2`；`toMahjongDto` `playerCount=2`；`variant=ermj` 查询；防 4 座记录混入 2 座（互逆用例） |
| admin | `verify:admin*` 全部通过（计数/IA/notes/编辑器/导航/探针）；ermj rules JSON 编辑器保存/校验探针 |
| client | gameModes/theme/icon；人数解析 2 且隐藏选择器；匹配/建房/进房载荷；2 人布局几何单测 + Board 2 人快照；结算 2 行；历史筛选/标签；规则弹窗；4 人既有快照回归；`vue-tsc` |
| 文档/conformance | doc-sync 新文档锚点；`slice-43`；`pnpm test`/`lint` 全量 |

## 7. 风险与缓解

| # | 风险 | 缓解 |
|---|---|---|
| R1 | 51 番种判定/不计关系写错（最大新代码） | 逐番种正反例 + 固定牌墙 golden + 独立 oracle 对拍（穷举小规模分解）+ 规则文档逐项列出不计关系并测试锁 |
| R2 | `playerCount: 2\|4` 放宽导致 2 座数据泄入 4 人路径（或反之） | 单一 `mahjongPlayerCountOfVariant` 校验在所有入站/出站/记录/开局闸使用；互逆错配用例（ermj+4、xzdd+2 等）全覆盖；现有 4 人测试/golden 不动 |
| R3 | `GAME_META` 放开 2 后，血战/推倒胡等被错误开成 2 人房 | `mahjongVariantPlayerCount` + `supportsRoomPlayerCount(…,variant)` + 每层配对校验 + 暗上线矩阵测试 |
| R4 | 旧客户端进/建 ermj 房造成占座或 4 人渲染 | 仿 ddz2 D14：服务端在 `claimSeat` 前强制 `playerCount===2`；新客户端所有入口带 `playerCount:2` |
| R5 | 客户端四座硬编码（Board/布局/结算/历史/测试锚点）遗漏 | 本 spec §5.4 已逐点列；新增 2 人分支隔离，4 人回归快照锁住；计划阶段逐个文件核对 |
| R6 | 机械闸计数（CONFIG_KEYS/verify:admin/doc-sync/conformance 基线）漏同步 | 每个切片同提交跑对应验证；计划阶段给精确计数目标 |
| R7 | 规则口径歧义（海底/过水/七对四张/连七对/九莲门清） | 已在本 spec §2/§4 定稿并写进规则文档；实机差异后续单开片 |
| R8 | 记录与 4 人风控同池（已知边界） | 首版接受并登记；暗上线期间观察阈值，必要时另开片按 variant 分桶 |
| R9 | 机器人/托管决策不终止或卡死 | 单一 `decideErmjAutoAction` + 性质测试（随机手牌/牌墙下总能给出合法动作，无合法动作时必 pass/出牌）；超时路径与 bot 共用 |

## 8. 涉及文件（主要）

- 文档：`docs/games/ermj.md`（新）、`docs/games/mahjong.md`、`docs/client-protocol.md`、本 spec、实现计划。
- protocol：`mahjong/{variant,ermj-rules,rules,sx-rules,room-rules,types,validate,client-view,rule-summary,profile,tdh-rules,index}.ts`、`validate.ts`、`config.ts`、`game.ts`、`messages.ts`、`views.ts`、`rpc.ts`。
- shared：`mahjong/ermj/*`（新）、`mahjong/{session,actions,claims,settle,ting}.ts`、`src/index.ts`。
- game-service：`games/mahjong/{runtime,view,record}.ts`。
- room-service：`config/config-cache.service.ts`、`rooms/{rooms.service,rooms.start,rooms.controller,rooms.dto}.ts`、`match/match.service.ts`、`gateway/{message.router,ws.gateway}.ts`、`currency/settle.service.ts`（测试为主）。
- config-service：`migrations/1799800000000-MahjongErmjConfig.ts`（新）、`config/client-config.controller.ts`、测试/fixture。
- user-service：`rpc/record.rpc.controller.ts`、`records/records.service.ts`、`records/records.controller.ts`、测试。
- admin：`admin/app.js`、`admin/index.html`、`scripts/verify-admin-static.mjs`、相关 probe。
- client：`gameModes.ts`、`uni.scss`、`pages/lobby/lobby.vue`、`pages/game/game.vue`、`pages/history/history.vue`、`pages/table/table.vue`、`components/table/mahjong/MahjongBoard.vue`、`components/MahjongSettlement.vue`、`components/GameRuleDialog.vue`、`composables/useGameSession.ts`、`stores/game.ts`、`game/mahjong-layout-2p.ts`（新）、`game/ui-icons.json`、`static/ui/mode-ermj.png`（新）、测试。
- conformance：`tools/conformance/src/lib/mahjong-driver.ts`、`slices/slice-43-mahjong-ermj.ts`（新）、`run.ts`、`tools/conformance/package.json`、`baselines.json`。

## 9. 审查记录

（待独立设计对抗审查后填入：阻断/高/低各级发现与处置。）

## 10. 待用户确认的默认裁决

见 §2 的 7 条（海底捞月定义、无起胡/无封顶、无过水锁、单局随机庄、抢杠仅补杠、无即时杠分、首版全入口暗上线）。用户批准本 spec 即视为确认。
