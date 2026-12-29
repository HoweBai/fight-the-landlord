> ⚠️ 独立 2P 牌桌（MahjongBoard2P / mahjong-layout-2p）约束已被 `docs/superpowers/specs/2026-12-29-two-player-mahjong-ui-unify-design.md` 取代（统一复用 `MahjongBoard`）。

# 二人麻将（`variant='ermj'`，2 人 · 64 张 · 国标式加法番）设计 spec

> 日期：2026-12-28。版本：**v2.1**（含第 1 轮设计对抗审查修订 + 用户裁决：规则可配置化、后台结构化表单、好友房规则覆盖 + 第 2 轮增量对抗审查修订，见 §9）。分支：`dev`（小步提交）。
> 依据用户裁决（2026-12-27 / 2026-12-28）：
> 1. 规则采用**微乐式二人麻将**：万 + 字牌共 64 张、微乐官方番种表 1–88 番（加法计番）、可吃、特色「海底捞月」；
> 2. 目的**开放给用户**，首版**全入口**：大厅卡 + 免费场/金币场匹配 + 好友房 + 机器人补位，配置默认关暗上线；
> 3. 载体采用**方案 A**：`GameType=mahjong` 下新增变体 `MahjongVariant='ermj'` + `playerCount=2`，不新增 `GameType`；
> 4. **（2026-12-28 用户裁决）原“待拍板默认项”尽量做成 `rules.ermj` 可配置项**（起胡番、封顶、过水锁、留墩、即时杠分、吃牌开关等），并在后台可管；
> 5. **（2026-12-28 用户裁决）后台规则配置页面不用 JSON 编辑器，采用与其他玩法一致的结构化分组表单**（参考推倒胡/山西麻将的规则表单）；好友房规则覆盖沿用山西麻将既有模式。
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
- 胡牌 = 标准型（4 面子 + 将）或七对族；计番 = 微乐官方 **52 个番种**加法计番 + 不重复原则（番值按微乐表，见 §4.1）；
- 特色：**海底捞月**（最后一张可摸牌成胡，8 番，不计自摸）；
- 规则可配置：起胡番门槛、总番封顶、过水锁、吃牌开关、点炮/抢杠开关、留墩、即时杠分与流局退杠等收进 `game.mahjong.ermj.rules`（全局默认 + 好友房可覆盖，沿用山西麻将模式）；
- 作为 `GameType=mahjong` 的一等变体接入（与 `tdh`/`sx` 同构）：独立大厅卡、独立匹配队列（6 段键已带 variant + playerCount）、独立 11 键配置 + 档位、独立记录 `variant='ermj'`、默认关闭暗上线（`game.mahjong.ermj.enabled=false`）。

**核心架构判断**：现有变体机制（平行配置、队列键、记录 variant、后台域、客户端卡片、山西麻将式好友房覆盖）已为本变体铺好大部分重复基建；真正新写的是**纯规则引擎**（64 张牌堆 + 52 番种判定 + 加法计番 + 可配开关语义）、**把 4 座类型/校验放宽为 `2|4` 并按变体锁定**、**客户端 2 人牌桌（独立组件 + 新布局）**，以及**后台结构化规则表单**。

## 1. 范围

### 1.1 做（按切片，独立可交付 / 可回滚）

| 切片 | 内容 | 验证 |
|---|---|---|
| **S1 规则文档 + 协议基础** | 新增 `docs/games/ermj.md`（唯一规则真源：52 番种表、每项成立条件与不计关系、末张/海底/流局/杠/过水/扛分真值表）；`MahjongVariant='ermj'`（标签「二人麻将」）、`MahjongFlow='ermj'`、`MahjongPreset='ermj'`；**`ErmjRulesConfig` 12 字段** + `ErmjRulesInput`（4 键快照）+ `DEFAULT_ERMJ_RULES(_INPUT)` + `parseErmjRules`/`ermjRulesOf`/`parseErmjRoomOverrides`/`mergeErmjRules`/`toErmjRulesInput`；`assertMahjongRulesVariant`/`mahjongPresetMatchesVariant` 认 ermj；11 个配置键（176→187）；**`mahjongVariantPlayerCount(v)` 叶子函数**（`ermj→2`，其余 `→4`）；`GAME_META.mahjong.supportedPlayerCounts=[2,4]`；`tileModeOfVariant` 新增 `'wan+honor'`；视图/结算/记录类型 `playerCount: 2 \| 4` + `validate.ts` 按变体锁定与全座位/数组范围校验；`game.finished` 麻将载荷新增可选 `playerCount`（类型）；`RecordMoneyDeltaRequest` 新增可选 `variant`；`rule-summary` 增加 ermj 静态/动态摘要（含可配项动态段）；`profile.ts` base profile 增 `ermj`；`ClientGameConfig.variants.ermj` + `MahjongRulesClientView.ermj` | protocol/shared 单测；doc-sync |
| **S2 纯规则引擎** | 新增 `packages/shared/src/mahjong/ermj/`：64 张牌堆/发牌（`deck.ts`）、胡牌分解（`hu.ts`）、52 番种特征与排除判定（`fan.ts`）、加法计番/门槛/封顶/多解取最大（`score.ts`）、吃碰杠/抢杠/自摸点炮/海底/流局/过水锁/即时杠分（`actions.ts`、`claims.ts`）、会话（`session.ts`）、结算（`settle.ts`）、自动决策（`auto.ts`）；`session/actions/claims/settle/ting` 入口按 `variant==='ermj'` 分派（tdh/sx/xzdd 路径逐字不动） | shared 真值表 + 番种正反例 + 配置矩阵 + 性质测试（零和/终止） |
| **S3 game-service** | `game.service.startGame` 调用 runtime 前按 `mahjongVariantPlayerCount` 校验配对；`runtime.create` 同校验（契约错误）；`loadSession` 补 `players.length === playerCount` 校验；`view.ts` 的 `playerCount`/`pendingScoreChanges`/`buildAllMahjongViews`/`claimsForMe`/`tingSeatsOf`/`buildMahjongView` ting 分支动态并按 ermj 分派（`claimsForMeErmj` 用现有 `claim:'chi'` + `tiles` 多条候选；暗杠/补杠候选覆盖 16 种牌）；`record.ts` 的 `deltas`/`playerCount`/`handTypes=34`；机器人特征与单一自动决策入口 | game-service 单测 + 回归 |
| **S4 room-service + config-service** | `config-cache.supportsRoomPlayerCount(gameType, playerCount, variant?)` 扩展并更新 5 个调用点（`rooms.service.ts:410/670`、`match.service.ts:1146`、`message.router.ts:658/821`）；**ermj 好友房规则覆盖（照 sx 模式）**：`POST /api/rooms` practice+ermj 可带 `ermjRules`（白名单=12 字段）→ 与全局默认合并 → **所有 ermj 房建房时冻结 4 键 `ErmjRulesInput` 快照进房间 meta `ermjRules`**（非 practice=当时全局默认）；`rooms.start` ermj 用房间快照（旧房无快照 fallback 回填）；`CreateRoomDto`/`RoomInfo`/meta 读写/controller 白名单透传；`rooms.service.create/join`、`rooms.start`（`PdkStartFailureReason` 增 `'ermj_off'`）、`match.service`（6 段队列键正则加 `ermj`；5/6/7 段解析、meta 读、`queueKeyOfTicket` 补 `(variant, playerCount)` 配对校验）、`message.router.handleMatch/handleJoin` 统一校验；旧客户端入/建 ermj 房占座前拦 `12012`；`ws.gateway` 的 `game.finished` 麻将载荷写 `playerCount`；结算 `RecordMoneyDeltaRequest` 全链路（含 outbox 落箱/重放）带 `variant`；`config-cache.mahjongRules('ermj')`（双形态 `parseMahjongRulesSnapshot`）/`mahjongSbrGoldEnabled('ermj')` 恒 false；config-service 迁移 `1799800000000-MahjongErmjConfig.ts`（11 键默认）、`client-config.controller` 下发 `variants.ermj` 且按 `ermj.enabled` **收窄** `games.mahjong.supportedPlayerCounts`（关 ⇒ `[4]`，开 ⇒ `[2,4]`） | room/config 单测 + 迁移单测 |
| **S5 user-service + admin** | `invalidMahjongReason` 按变体推导人数（ermj=2）与手牌（34 位且筒/条位全 0）；补全 seat/winnerSeats 范围与去重、`r.variant` 与 `result.variant` 冲突拒绝；`persistMahjong` 写 `r.playerCount ?? result.playerCount`；`toMahjongDto` 读列并兼容旧行；**admin 麻将组新增 `mahjong-ermj` 域（3 页签、11 条 notes、`ERMJ_RULES_FORM` 结构化分组表单（13 控件含 `claimWindowMs`）+ 3 子页签 + `buildErmjRulesEditor`（**不用 JSON 编辑器**，与推倒胡/山西麻将结构化表单一致）、导航叶、开关默认）** 与 `verify:admin*` 机械闸同步（键数 187 / active·notes 171 / 简单控件 152 / 布尔 94 / 数字 56 / STRUCT 19 / 麻将组域 8（总览 + 7 变体域）/ 麻将组导航叶 8 / 全站导航叶 17 等，最终以脚本实跑为准）；`scripts/admin-ermj-rules-form-probe.mjs` + `verify:admin-ermj-rules` + 协议门禁 `admin-ermj-rules-form.gate.test.ts`；metrics variant 标签注释更新 | user 单测 + `verify:admin` 系列 |
| **S6 客户端** | `GAME_MODES` 新增麻将卡「二人麻将」+ 主题 `ermj` + 图标 `static/ui/mode-ermj.png`；按变体的人数解析（`ermj` 恒 2、隐藏人数选择器、麻将分支不回落 `[3]`）；匹配/建房/进房/匹配回包全链带 `variant='ermj'` + `playerCount=2`；**独立 2 人牌桌组件 `MahjongBoard2P.vue` + 新纯布局模块 `mahjong-layout-2p.ts`**（`table.vue` 按 `playerCount===2` 渲染，4 人 `MahjongBoard.vue` 零改动）；**好友房选中二人麻将时渲染「二人麻将规则」结构化表单**（开关 + 数值，初值取全局 `mahjongRulesByVariant.ermj.ermj`，缺省用 protocol `DEFAULT_ERMJ_RULES_CONFIG`，随 `createRoom` 提交 `ermjRules`，照山西规则表单模式）；`MahjongSettlement`/`history`/`GameRuleDialog` 的 ermj 分支（含 `ermjRules` 快照解析）；复用现有万/字牌素材与音效；ermj 番种图标走文字回落 | client 单测 + `vue-tsc` |
| **S7 conformance + 全量验证** | `mahjong-driver` 人数参数化；新增 `slice-43-mahjong-ermj.ts`（配置闸/好友房覆盖快照/2 人开局/终局结算/记录/还原；确定性牌墙钩子见 §5.5）；注册 `run.ts`、`package.json`、`baselines.json`；文档计数与 doc-sync 同步；全量 `pnpm test`/`lint` 与代码审查 | conformance 单测 + 全量 |

### 1.2 不做（YAGNI）

- **不新增 `GameType`**；不改 `GAME_TYPES`。不改现有 6 变体的 4 人行为（共享 4 座假设泛化为按 `playerCount`，4 人路径行为零变化，由现有回归测试与 golden 锁住）。
- **不做**：报听/上架、换三张/定缺、花猪/查叫/退税、包牌、买马、漂分/押注、多局连庄/轮庄、赖子/鬼牌、花牌（144 张）、换牌/搓牌/过胡加倍、天胡/地胡/人和/天听（微乐番表无）、十三幺（牌池无筒条，不可成）、**多局房型的轮庄/连庄**（平台单局一 room，规则侧不可配，见 §2 固定项）。
- **不做**：2 人专属经济键（复用变体 11 键与 `game.levels.mahjong.ermj` 默认档位）；SBR（`sbrGoldEnabled` 对 ermj 恒 false 语义，仅保留键形一致）；2 人专属机器人模型（确定性启发式单一决策函数）；2 人专属语音 cue / 音效（复用现有万/字牌与吃碰杠 cue）；ermj 新番种图标（首版走结算文字回落）。
- **不做**：新记录表 / 新 DDL（复用 `game_records_mahjong` + `game_record_players_mahjong`，`variant`/`player_count` 列已存在）；风控 SQL 按 variant 拆分（已知边界：ermj 与四川记录同池进入麻将胜率扫描）；记录清理任务目前不覆盖任何麻将表（既有现状，不属本片）。
- **不做**：**番种表可配置**（52 番种与番值固定内置，只读 `rules.ermj` 的开关/数值；防止后台改坏计番，如需后续另开片）；新牌桌皮肤 / 横屏适配（沿用 v21 视觉 token）。
- **不做**：2/3 人推倒胡、2 人卡五星等地方玩法（用户未选）。

## 2. 规则口径分类（可配置项 vs 固定规则）

### 2.1 可配置项（`rules.ermj`，全局默认 + 好友房覆盖；后台结构化表单可管）

| 字段 | 默认 | 范围 | 说明 |
|---|---:|---|---|
| `allowDiscardWin` | `true` | bool | 点炮胡（含末张弃牌点炮） |
| `allowRobKong` | `true` | bool | 抢杠胡（仅补杠） |
| `allowChi` | `true` | bool | 吃牌（仅万、对手弃牌、两张开成顺子） |
| `minFanToHu` | `0` | 0..200 | 起胡番门槛：**实际总番**（未封顶、含上下文番）≥ 门槛才可胡；0=无门槛。注：本牌池任何合法和牌最低 6 番（仅万→清一色 24 / 含字→混一色 6 / 全字→字一色 64），1..5 等价 0（后台备注与规则文档说明） |
| `fanCap` | `0` | 0..999 | 总番封顶（0=无封顶；>0 时计分番 `F'=min(实际总番, fanCap)`，全部计分/事件/记录/展示统一用 F'，items 仍列全部命中番种） |
| `drawWallLeft` | `0` | 0..32 | 留墩：摸牌前 `wall.length <= N` 即流局（0=摸空流局）；末张可摸牌与海底判定随之推导（§4.3） |
| `passHuLock` | `false` | bool | 过水锁：响应弃牌/抢杠窗口「过」掉可胡牌后，自己下一次摸牌前不可胡（含自摸/点炮/抢杠） |
| `gangPayEnabled` | `false` | bool | 即时杠分流水（开启后杠时立即收付，计入结算事件；关闭=杠只作胡牌番种） |
| `gangScores.melded` | `1` | 0..10 | 直杠：点杠者付 `底分 × 值`（2 人即对手付） |
| `gangScores.added` | `1` | 0..10 | 补杠：对手付 `底分 × 值` |
| `gangScores.concealed` | `2` | 0..10 | 暗杠：对手付 `底分 × 值` |
| `refundGangOnDraw` | `false` | bool | 流局时退还已收杠分（仅 `gangPayEnabled=true` 有意义） |

- 所有可配项只从 `rules.ermj` 读取（与 tdh/sx 一致，顶层旧字段不参与、保持中性默认）。
- 顶层 `claimWindowMs`（1000..60000 毫秒，默认 5000）随规则快照维护：由后台结构化表单控件编辑（13 控件之一，见 §5.3 admin），好友房不可覆盖（建房合并时保留全局值）。
- 好友房（`mode='practice'` 且 `variant='ermj'`）可覆盖上表全部 12 字段（白名单，不含番表/preset/`claimWindowMs`），建房时与全局默认合并、校验、冻结进房间 meta `ermjRules`（4 键 `ErmjRulesInput` 快照）；**所有 ermj 房（含匹配/金币/免费/练习）在建房时都冻结 `ermjRules` 快照**（练习房=合并后值，匹配房=当时全局默认），之后后台改默认只影响新建房间（与 sx 一致、满足 R13）。
- 后台：`game.mahjong.ermj.rules` 用**结构化分组表单**编辑（子页签见 §5.3 admin），保存后服务端 `parseErmjRules` 严格校验。

### 2.2 固定规则（不做成配置，原因列明）

1. **牌张/番种表固定**：64 张牌池、52 番种及番值/不计关系固定内置（番表是玩法身份，配置化易改坏；规则文档为唯一真源）。
2. **海底捞月定义固定**（随 `drawWallLeft` 推导）：和牌张为最后一张**可摸牌**（自摸/杠后补牌/对手立即打出该张点炮），可叠加杠上开花；不做「流局后听牌方追加摸牌」解读。
3. **抢杠只抢补杠**：牌池无暗杠可抢牌型（十三幺不存在），结构性固定；开/关由 `allowRobKong`。
4. **庄家单局随机**（`floor(random()*2)`）：轮庄/连庄需多局房型流程，平台单局一 room，不在首版。
5. **胡绝张定义固定**（其余 3 张均在明示牌；抢杠胡不计）；**七对/连七对/九莲宝灯牌型定义固定**；**多解取最大 + tie-break 固定**（D7）。
6. **无过水锁默认**：由 `passHuLock` 控制（默认 false）。
7. **全入口/暗上线**：由既有 11 个配置键（`enabled/freeRoomEnabled/goldRoomEnabled/friendRoomEnabled/freeBotFillEnabled/goldBotFillEnabled/...`）控制，默认关闭。

## 3. 决策表

| # | 决策 | 结论 | 依据/后果 |
|---|---|---|---|
| **D1** | 玩法载体 | `MAHJONG_VARIANTS` 追加 `'ermj'`（共 7 项）；`MAHJONG_VARIANT_LABELS.ermj='二人麻将'`；`MahjongFlow` 加 `'ermj'`；`MahjongPreset` 加 `'ermj'`；`DEFAULT_MAHJONG_VARIANT` 仍 `xzdd`。不新增 `GameType` | 用户裁决；与 tdh/sx 同构；封闭联合扩展成本最低 |
| **D2** | 人数模型 | `GAME_META.mahjong.supportedPlayerCounts=[2,4]`（升序）、`defaultPlayerCount=4`；`variant.ts` 新增零 import 叶子函数 **`mahjongVariantPlayerCount(v): 2 \| 4`**（`ermj→2`，其余→4）。协议校验、game/room/match、`config-cache.supportsRoomPlayerCount(gameType, playerCount, variant?)`、客户端人数解析、conformance 一律用该函数锁 `(variant, playerCount)` 配对；错配 ⇒ `12012`（建房/入房/匹配/开局）或 `ProtocolError`（出站校验）/reject（入站）。`/api/config` 的 `games.mahjong.supportedPlayerCounts` 按 `ermj.enabled`（=总闸 && 变体开关）收窄：关 ⇒ `[4]`，开 ⇒ `[2,4]`；`ClientGameConfig.variants.ermj.enabled` 同口径。客户端麻将人数选择器隐藏（每变体单一人数） | 单一真源；防止 `supportsPlayerCount('mahjong',2)` 后血战/推倒胡等被开成 2 人房；暗上线期不向旧客户端暴露 2 人 |
| **D3** | 牌张与编码 | 64 张：万 1–9 各 4（36）+ 风 东南西北 各 4（16）+ 箭 中发白 各 4（12）。牌编码沿用 `Tile`：万 `s=0,r=1..9`、风 `s=3,r=1..4`、箭 `s=4,r=1..3`；**禁止 `s=1/2`（筒/条）**。`tileModeOfVariant('ermj')='wan+honor'`（只接受 `s===0 \|\| s>=3`）。手牌计数串沿用 **34 位**（`encodeMahjongHand(hand,34)`），ermj 要求索引 9..26（筒/条）计数为 0；客户端 `wan/feng/jian` 牌面素材已存在（`apps/client/src/pages/table/static/mahjong/{my,top}/`） | 复用现有 Tile/渲染/记录；视图/结算/记录双向拒绝筒条混入 |
| **D4** | 发牌与开局 | 洗 64；座位 0/1 各 13 张；庄家 `Math.floor(random()*2)` 立即摸第 14 张（写 `lastDraw`），开局后牌墙 **37** 张；`state='play'` 直接开局（无 exchange/lack）；`variant='ermj'`、`playerCount: 2`；`lastWallDraw: null`（尚未摸到末张） | 与 tdh 开局同构（tdh `session.ts`）；不改 `dealMahjong` |
| **D5** | 行牌动作 | 可**吃**（仅万；`allowChi=true` 时对手弃牌即可吃；`claim='chi'` 带 2 张同花连续万手牌）、**碰**、**直杠**、**补杠**、**暗杠**。优先级 **胡 > 杠/碰 > 吃 > 摸牌**；吃/碰后直接出牌（该回合**不可再杠**）；暗杠/补杠仅限自己摸牌后出牌前的回合；直杠只响应对手弃牌；杠后从牌墙头部补 1 张。**杠前置：`wall.length > drawWallLeft`**（需要补牌且补牌前不会触达流局阈值），否则直杠/补杠/暗杠候选不出现且动作被拒。**抢杠只抢补杠**（`allowRobKong`；沿用 tdh `rob` 窗口：补杠申请 → 对手可胡则开窗口 → 胡/过；过则补杠成立并补牌）。**过水锁**（`passHuLock=true`）：响应弃牌/抢杠窗口选择「过」，且按“不考虑当前锁”计算当时存在合法胡候选（满足 `minFanToHu` 与牌型）⇒ 该玩家置 `ermjPassHuLocked=true`（`MahjongPlayer` 可选字段，旧会话缺省 false，随会话克隆/序列化；再次「过」不清除），**解锁点 = 该玩家下一次摸牌步骤开始时**（普通摸牌/杠后补牌，先解锁再做自摸判定）；锁存期间服务端不给出任何胡候选（自摸/点炮/抢杠）并拒绝胡动作。2 人局中在弃牌窗口「过」后紧接着就是自己摸牌即解锁（几乎无可观测效果），主要可观测场景是**抢杠窗口「过」→ 对手补牌后弃牌时仍锁**；测试以此场景为准。最后一张可摸牌打出后的弃牌允许被吃/碰/胡，不允许杠；吃/碰后由该玩家出牌，之后弃牌无人响应且轮到摸牌时 `wall.length <= drawWallLeft` ⇒ 流局；**不与海底层冲突的状态单一由 `lastWallDraw` 维护（§4.3）** | 复用 `makeChi/makePeng/makeMeldedGang/makeAddedGang/makeConcealedGang`；新模块全用 2 座显式遍历（不用 `%4`） |
| **D6** | 胡牌与终局 | 胡法：**自摸**（`selfDrawHu`，含杠后补牌成胡）、**点炮**（`claim='hu'`，`allowDiscardWin`）、**抢杠胡**（`rob` 窗口，`allowRobKong`）、**杠上开花**。牌型：**标准型**（4 面子 + 将；顺子仅万，刻子/杠可为万或字，将任意）、**七对**（4 张相同算两对）、**连七对**（同花色 7 个连续对子：1–7 / 2–8 / 3–9 万均可）、**九莲宝灯**（门清万 1112345678999 + 任意万）。任一胡即终局 `endReason='win'`；流局 `endReason='wallEmpty'`、`liuju=true`、`winnerSeats=[]`。**海底/末张/流局/杠** 按 §4.3 真值表（单一状态 `lastWallDraw={seat,tile,expired}`；`drawWallLeft=N` 时“末张”= 抽出后 `wall.length <= N` 的那一张；**牌张比较按 `s/r` 值相等，禁止对象引用 `===`**）。**胡绝张**：和牌张的其余 3 张均已在明示牌中（双方弃牌 + 双方明面副露；自己手牌与暗杠不计；**统计不计当前正在响应的那张弃牌本身**）；抢杠胡不计胡绝张。**起胡门槛**：`F_actual >= minFanToHu` 才可胡（自摸/点炮/抢杠一致） | 牌型/番种定义落入 `docs/games/ermj.md`；无 十三幺/天胡等 |
| **D7** | 番种与计番 | 固定内置 **52 番种**（微乐官方表，见 §4.1，**不进配置对象**，后台不可改；番值按微乐表：不求人/全带幺/胡绝张/双明杠为 2 番、无 4 番档）。**加法计番** + 国标不重复原则（逐番种不计关系落 `docs/games/ermj.md`，如大四喜不计三风刻/碰碰胡/幺九刻、九莲宝灯不计清一色/门前清/不求人/幺九刻、不求人/杠上开花/海底捞月/连七对等按表排除；**番表外番种一律不计**，如平和/三色同顺/全带五/全双刻/推不倒/无番和/杠上炮/花牌）。对全部合法分解（标准型分解 + 七对族特殊型）分别算番**取总番最大者**；平分时按确定性 tie-break（最高单番大者优先，其次 `items` 字符串按 UTF-16 字典序最小）。`F_actual` = 命中番种之和（去重后）；可胡资格 `F_actual >= minFanToHu`；**统一计分番 `F' = fanCap > 0 ? min(F_actual, fanCap) : F_actual`**，`events.hu.fan/multiplier`、`fanDetails.fan/multiplier`、`huInfos/huHistory/record.seats[].fan/multiplier`、`claimsForMe[].fan` 全部取 `F'`；`items` 列全部命中番种 `${番种中文名}×${番数}`（按番数降序、同番按规则文档顺序，不截断）；`ermjTingResult.maxFan` 取结构番并按 `fanCap` 截断后展示。默认 0 起胡、无封顶（由 D9 的 `minFanToHu`/`fanCap` 控制） | 番表是本次最大新代码；正反例 + 独立 oracle 对拍 |
| **D8** | 计分与结算 | `F_actual`/`F'` 见 D7；`unit = baseScore × F'`；赢家 `+unit`，付款方 `−unit`：自摸/杠上开花 ⇒ 对手付；点炮 ⇒ 放炮者付；抢杠 ⇒ 被抢者付。**杠分事件时序（仅 `gangPayEnabled=true` 且对应 `gangScores.* > 0`）**：直杠在 claims 解析选定后、补杠在 rob 窗口无胡成立（执行补杠）时、暗杠在动作执行时产生 `gang` 事件（`payers=[{seat:对手, amount: gangScores.{melded\|added\|concealed}×baseScore}]`）；`gangPayEnabled=false` 或对应值为 0 一律不产生 `gang` 事件；**抢杠成功不产生/不收取杠分、不生成 refund**；`refundGangOnDraw` 仅在 `gangPayEnabled=true && endReason==='wallEmpty'` 时，对每条未退 `gang` 事件逐条生成 `refund{ref: gang.seq, fromSeat: gang.seat, toSeats: gang.payers, reason:'drawRefund'}`（多条逐条）；退款只在 `settleErmj` 追加、**不写回 `session.scoreEvents`**（`pendingScoreChanges` 只投影 gang 事件）。结算结果 `events = [...gang?, ...refund?, hu?]`（胡局 `[...gang?, hu]`；流局 `[...gang?, ...refund?]`，无 hu）；沿用 `MahjongSettlementResult`：`playerCount: 2`、`variant:'ermj'`、`endReason:'win' \| 'wallEmpty'`、`fanDetails=[{seat, fan:F', multiplier:F', items}]`（胡局；流局 `fanDetails=[]`）、hu 事件（自摸 `fromSeat:null`；点炮/抢杠 `fromSeat:对手`；`payers=[{seat:付款方, amount:unit}]`）；流局 `winnerSeats=[]`、`liuju=true`、`revealedHands=[]`、`fanDetails=[]`，`scoreChanges` 按配置分支（`gangPayEnabled=false` ⇒ 全 0 且 `events=[]`；`gangPayEnabled=true, refundGangOnDraw=false` ⇒ 保留 gang 事件、非零零和；`refundGangOnDraw=true` ⇒ 生成 refund、零和归零）；`burn/chajiao/huazhuSeats/writtenOff` 全空数组；`revealedHands` 仅赢家；`meldsBySeat` 2 座；`lackSuits:[null,null]`；`rulesPreset:'ermj'` | 纯函数 `settleErmj`；零和；room-service `computeMahjongSettlement` 已兼容 gang/hu/refund 与动态座位 |
| **D9** | 规则对象与配置 | `ErmjRulesConfig` 12 字段见 §2.1（`allowDiscardWin/allowRobKong/allowChi/minFanToHu(0..200)/fanCap(0..999)/drawWallLeft(0..32)/passHuLock/gangPayEnabled/gangScores{melded,added,concealed}(0..10)/refundGangOnDraw`）；`ErmjRulesInput = { preset:'ermj', rulesVersion:1, claimWindowMs:5000, ermj:ErmjRulesConfig }`；`ermj-rules.ts` 导出 `DEFAULT_ERMJ_RULES_CONFIG`、`DEFAULT_ERMJ_RULES`（**以 `DEFAULT_SHANXI_RULES` 同字段集逐字段设中性/关闭旧值，不得直接 `...DEFAULT_CHENGDU_RULES` 残留非中性值**——全部旧字段（含 `scoringPolicy/fanBase/fanCap/minFanToHu/fanTable/additiveFanTable/rootIncludesKong/selfDrawMode/optionalFans/exchangeThreeEnabled/exchangeDirection/exchangeWindowMs/lackWindowMs/lastFourForcedHu/passHuMode/directGangMode/gangTransfer/refundOnDraw/huazhuMode/huazhuPayees/chajiaoEnabled/chajiaoAllSameState/claimWindowMs` 等）按 `DEFAULT_SHANXI_RULES` 的中性取值逐项对齐，`claimWindowMs=5000`，`preset='ermj'`，挂 `ermj` 子对象；admin 门禁测试的 `legacyTop` 与之一致）、`DEFAULT_ERMJ_RULES_INPUT`、`parseErmjRules`（undefined ⇒ 默认克隆；null/非对象/未知键/类型错/越界 ⇒ 抛错）、`ermjRulesOf`、`ErmjRoomRulesOverrides`（= 12 字段全可选白名单）、`parseErmjRoomOverrides`、`mergeErmjRules`、`toErmjRulesInput`。`parseMahjongRules` ermj 分支只允许 `preset/rulesVersion/claimWindowMs/ermj` 四键（缺 `ermj` 补默认；`ermj:null` 拒）；`parseMahjongRulesSnapshot` 对 ermj 接受**双形态**：完整 `MahjongRulesConfig`（仅抽 4 键，不透传未知顶层键）或 4 键规范输入 `ErmjRulesInput`。**配置读写往返契约**：`parseConfigValue('game.mahjong.ermj.rules')`、`config-cache.mahjongRules('ermj')`、`client-config.controller.readMahjongRules`、`rooms.start` 读规则**一律走双形态 `parseMahjongRulesSnapshot`**（`parseMahjongRules` 严格 4 键仅用于表单/入参解析），防止 admin PUT 落库的规范化完整配置再次被严格解析拒绝；加“admin PUT 4 键 → 平台存储规范化 → `/api/config` 下发 12 字段 → 建房/开局读取”往返集成测试。`parseMahjongRoomOverrides('ermj', …)` 一律抛错（通用通道不支持，走专用 `ermjRules` 字段）。新增 11 键：`game.mahjong.ermj.{enabled,freeRoomEnabled,goldRoomEnabled,friendRoomEnabled,freeBotFillEnabled,goldBotFillEnabled,entryMultiplier,rakePercent,sbrGoldEnabled,rules}` + `game.levels.mahjong.ermj`（共 11）；种子：`enabled/free/gold/friend/freeBot/goldBot/sbr=false`、`entryMultiplier=10`、`rakePercent=0`、`rules=DEFAULT_ERMJ_RULES_INPUT`、档位 `MAHJONG_DEFAULT_LEVELS`；**CONFIG_KEYS 176→187**；迁移 `1799800000000-MahjongErmjConfig.ts`；`ClientGameConfig.variants.ermj`、`MahjongRulesClientView.ermj`；`mahjongSbrGoldEnabled('ermj')` 恒 false；`game.mahjong.ermj.rules` 配置解析要求 `preset==='ermj' && parsed.ermj` 且 `assertMahjongRulesVariant('ermj')` | 与 tdh/sx 同构；固定番表（§2.2）；配置默认关；好友房覆盖照 sx；双形态读写防往返断裂 |
| **D10** | 视图/结算/记录类型与校验 | `MahjongPlayerView` / `MahjongSettlementResult` / `MahjongRecordEnvelope` / `MahjongRecordView` 的 `playerCount` 改为 `2 \| 4`；所有按座数组长度 = `playerCount`（`cardCounts/trustees/lackSuits/melds/discards/isOut/declaredTing?/scoreChanges/meldsBySeat`）。`validate.ts` 新增统一判定 `mahjongPlayerCountOfVariant(variant)` 并强制：**ermj ⇔ playerCount 2，其余（含缺省）⇔ 4**；补全范围校验：`seat/dealerSeat/activeSeats/tingSeats/huInfos[].seat/revealedHands[].seat/pendingScoreChanges[].seat/winnerSeats/huazhuSeats/fanDetails[].seat/events[].seat\|fromSeat\|payers[].seat\|payees[].seat\|refund.toSeats[].seat/meldsBySeat[].seat` 均 `0..playerCount−1`、座位数组去重；`events[].seq`/`ref` 正整数；`declaredTing` 若出现长度=playerCount；`endReason` 按变体约束（ermj 仅 `win\|wallEmpty`）。**`game.finished` 麻将载荷新增可选 `playerCount: 2 \| 4`**（生产侧必写；校验：存在时按 `(variant ?? 'xzdd', playerCount)` 配对，缺省时仅允许非 ermj 兼容，`winnerSeats/huazhuSeats` 上界 `(playerCount ?? 4)−1`，且 `variant==='ermj'` 时 `endReason` 仅允许 `win|wallEmpty`）。**`room.match`/`room.join`**：协议层仅当 `playerCount` 字段存在时校验 `(variant ?? 'xzdd', playerCount)` 配对；字段缺失交由服务层（旧客户端进 ermj 房 ⇒ 占座前 `12012`，不到协议层）；`room.matched`/`room.state_update` 服务端生产必带 playerCount 与 variant，协议按配对校验。`assertMahjongMeldView` 按 `wan+honor` 校验牌张并按 kind 校验张数（peng=3、chi=3 且为万连续顺子、gang/angang=4）与 `fromSeat` 范围；`assertMahjongSettlement` 增补对 `gang/hu/refund` 事件最小形状与座位范围校验（含 `refund.toSeats[].seat`、`seq/ref` 正整数）；`assertClientMahjongAction` 无变体上下文只做形状校验，ermj 牌域/吃形状由 shared 权威拒绝。`RoomInfo`（protocol `views.ts` 与 room-service 内部 `RoomInfo`/`RoomMeta` 两份类型）与 `CreateRoomDto` 增加 `ermjRules`（`ErmjRulesInput` 快照/覆盖输入）并按 practice+ermj 校验；DTO 字段用 `@IsOptional() @Allow()`（同 `pdkRules`/`mahjongRules` 先例，**不用 `@IsObject`**，保证非法输入走 service 的 10001 信封） | 不新开一套视图类型（麻将字段 95% 相同）；校验集中一处防止 2 座形状泄入 4 人路径 |
| **D11** | 纯规则模块与分派 | 新增 `packages/shared/src/mahjong/ermj/{deck,hu,fan,score,actions,claims,session,settle,auto,index}.ts`，导出名统一 `Ermj` 前缀（`ERMJ_DEAL_SIZE=13`、`ERMJ_SEATS=2`、`ERMJ_WALL_SIZE=64`、`createErmjSession`、`dealErmj`、`applyErmjAction`、`timeoutErmj`、`autoErmjAction`/`decideErmjAutoAction`、`ermjCheckHu`、`ermjCanPeng`、`ermjCanGangFromDiscard`、`ermjClaimCandidatesFor`、`ermjRobKongCandidates`、`ermjChiOptions`/`ermjChiResponseValid`、`ermjHuDecompositions`、`scoreErmjBestHand`、`ermjTingTiles`/`ermjTingResult`、`settleErmj`）。**听牌**：`ermjTingTiles` 枚举 16 种牌（手牌+副露该牌 <4 张），加入后成胡即返回（含七对/连七对/九莲）；`ermjTingResult` 的 `maxFan` 只计与胡牌张/方式无关的结构番（不含自摸/门前清/不求人/海底/杠上开花/胡绝张/抢杠胡 等上下文番）；听牌提示**不**按 `minFanToHu` 过滤（资格以实际胡牌时总番校验）。分派入口（按 `variantOf(session)==='ermj'` 或 `rules.preset==='ermj'`）：`session.ts` `createMahjongSession` / `finishMahjong`（endReason `win\|wallEmpty`）、`actions.ts` `applyMahjongAction`/`timeoutMahjong`/`autoAction`、`claims.ts` `checkHu`/`canPeng`/`canGangFromDiscard`/`claimCandidates`/`isForcedHu`（ermj 恒 false）、`settle.ts` `settleMahjong`、`ting.ts` `computeTing`/`tingTiles`/`tingResult`/`isTing`。`shared/src/index.ts` 导出 `ermj`；tdh/sx/xzdd 既有分支逐字不动 | 隔离规则；与 tdh/sx 分派同构；`hu` 分解基于 34 位计数但顺子仅万（type 0..8） |
| **D12** | game-service | `game.service.startGame` 在 `supportsPlayerCount` 之后按 `mahjongVariantPlayerCount(variant)` 校验 `playerCount`（错配走既有 `startGame` 失败路径，不依赖 runtime 抛普通 `Error`）；`runtime.create` 同样校验并抛契约错误；`loadSession` 校验 `players.length === session.playerCount`。`view.ts`：`buildMahjongView` 返回 `playerCount: session.playerCount`，`pendingScoreChanges` deltas 长度 = `session.players.length`，`buildAllMahjongViews` 按 `session.players.map(p=>p.seat)`；**`buildMahjongView` 的 `ting` 计算增加 ermj 分支**（`ermjTingResult`，与 `lackSuit=null` 解耦）；`claimsForMe` 增 `ermj` 分派 `claimsForMeErmj`：胡、直杠、碰、**每种吃法一条 `{claim:'chi', tile:弃牌, tiles:[两张手牌]}`**（沿用现有 `MahjongClaimOption` 形状，不新增 `chiOptions` 字段）、暗杠/补杠候选必须枚举**16 种牌（0..8 与 27..33）**；`tingSeatsOf` 增 ermj 分支。`record.ts`：`handTypes` ermj 走 34、`deltas` 长度动态（未结束兜底也按 `session.players.length`）、`playerCount: session.playerCount`。`buildRobotInput` 按 `session.players` 动态；`autoErmjAction` 与 `timeoutErmj` 共用 `decideErmjAutoAction`；`ws.gateway.ts:170` 本地记录类型 `playerCount: 2\|4` | 4 人路径零行为变化；机器人/托管/超时同一决策函数（adding-a-game-mode #8） |
| **D13** | room-service | `config-cache.supportsRoomPlayerCount(gameType, playerCount, variant?)`：麻将分支要求 `supportsPlayerCount(gameType, playerCount) && playerCount === mahjongVariantPlayerCount(variant ?? 'xzdd')`；**5 个调用点全部更新**：`rooms.service.ts:410`（create，传解析后有效变体）、`rooms.service.ts:670`（join，传房间变体）、`match.service.ts:1146`（processQueue，传 `variantOf(queue)`）、`message.router.ts:658`（handleMatch，传归一 matchVariant）、`message.router.ts:821`（handleJoin，传房间变体）；校验在 variant/profile 合法性之后、占座/入队之前，失败 `12012`。`create`：麻将人数默认值 = `mahjongVariantPlayerCount(effectiveVariant)`；dto 显式人数错配 ⇒ `12012`；**`ermjRules` 覆盖仅 `mode='practice'` 且 variant=ermj 允许**（白名单 12 字段；服务端用全局 `game.mahjong.ermj.rules` 打底合并校验）；**所有 ermj 房（练习/匹配/免费/金币）建房时都冻结 4 键 `ErmjRulesInput` 快照写入 meta `ermjRules`**（练习房=合并后值，其他房=当时全局默认）；ermj 携带通用 `mahjongRules` 拒绝。**meta 接线逐点**：`RoomsService.META_FIELDS` 与 `OPTIONAL_META_FIELDS` 都增 `ermjRules`（旧房缺字段必须兼容，漏进 OPTIONAL 会让旧房 `readMeta` 变 null）；`writeMeta` 仅 ermj 写 JSON、非 ermj 写空串；`readMeta` 仅 ermj 经 `parseMahjongRulesSnapshot`+`assertMahjongRulesVariant` 解析，非 ermj 非空拒、ermj 带 `mahjongRules` 拒；`toRoomInfo` 仅 ermj 输出 `ermjRules` 且绝不给 ermj 输出 `mahjongRules`（内部 `RoomInfo`/`RoomMeta` 同步）；`rooms.service.create` meta variant 写入条件补 `dto.ermjRules !== undefined`；`packages/room-service/test/rooms-meta.test.ts` 与 conformance `slice-07.2-hardening.ts` 的 **14 字段硬断言 → 15**。`join`：ermj 房要求请求 `playerCount===2`（REST `rooms.service.ts:747` 与 WS `message.router.ts:901` 搭车 doudizhu2 闸，占座前拦旧客户端 ⇒ `12012`）。`rooms.start`：ermj 读房间快照；**仅 fallback 分支**（旧房无快照）读 `configCache.mahjongRules('ermj')` 并 `setErmjRulesSnapshot` 回填（同 sx）；SBR burn48 闸排除 ermj；`PdkStartFailureReason` 增 `'ermj_off'`；`fillBots`/`capabilitiesFor` 动态。`match.service`：6 段队列键正则加 `ermj`；**`parseMatchQueueKey` 的 5 段 xzdd / 6 段变体 / 7 段 profile 三条分支都校验麻将 `(variant, playerCount)` 配对**；`meta` 读入（`:558-566`）补配对校验；`message.router.handleMatch` 的 meta 探测（`:559-571`）同配对校验，坏配对 ⇒ `12012`+告警；`queueKeyOfTicket` 缺 playerCount 仅旧 xzdd 默认 4；`botFillEnabled` 已按 variant；`startGroup` 传 `queue.playerCount`。`ws.gateway` 的 `game.finished` 麻将载荷写 `playerCount: result.playerCount`。**结算 `RecordMoneyDeltaRequest` 全链路**：`settle.service.ts` `pushMoneyDelta` 增 `variant` 参数（由 `finalize` 传 `settleVariantOf(room, result)` 结果）、`record.moneyDelta` 请求（麻将）带 `variant`、`RecordMoneyOutboxEntry` 增可选 `variant` 并落箱、`resendRecordMoneyOutboxEntry` 读取透传；`validateRecordMoneyDelta` 语义：麻将 `variant` 存在时校验 `mahjongVariantPlayerCount(variant)===expected`，缺席仅兼容旧 `playerCount===4`（xzdd），`playerCount===2` 无 variant ⇒ 拒，非麻将带 variant ⇒ 拒，旧 outbox 条目无 variant 按 4 座兼容重放。`settle.service` 其余按既有动态座位校验 | 匹配/房间按 variant+playerCount 已隔离；2 人队列天然只凑 2 人；所有入口同一配对闸；好友房快照与旧房兼容防断链 |
| **D14** | 记录与历史数据 | 复用两表、**无 DDL**：`invalidMahjongReason` 先判定 variant（`result.variant` 与 `r.variant` 冲突拒绝），再按 `mahjongVariantPlayerCount(variant)` 校验 `result.playerCount`/`r.playerCount`/`seats.length`/`scoreChanges.length`/`dealerSeat` 范围、`r.seats[].seat` 与 `scoreChanges[].seat` 范围及去重、`winnerSeats` 值与范围、`huHistory[].seat` 范围；手牌长度：ermj 的 `hand`/`finalHand` 为 34 位且索引 9..26 必须为 `'0'`（逐字符数字校验），tdh/sx/hz 34 位、其余 27 位；`huHistory[].seat` 范围 `0..playerCount−1`。`persistMahjong` 的 `player_count` 写 `r.playerCount ?? result.playerCount`（经校验必为 2/4）；`toMahjongDto` 的 `playerCount` 读 `r.player_count`（按变体归一校验，兼容旧行按变体推导）；`records.controller` 的 `variant` 白名单经 `isMahjongVariant` 自动含 `ermj`（错误文案变体列表同步 7 项）；`GET /api/records/mine?gameType=mahjong&variant=ermj` 直接可用。已知边界：`risk/scan.service.ts` 不区分 variant（登记） | 记录自然隔离；查询/历史按 variant 过滤已支持 |
| **D15** | 客户端 | ① 大厅：`GAME_MODES` 增麻将卡 `{id:'mahjong',variant:'ermj',name:'二人麻将',shortName:'二人麻将',family:'mahjong',iconChar:'双',tagline:'两人对战，番种定胜负',theme:'ermj',icon:'mode-ermj.png',description: MAHJONG_ERMJ_RULE_SUMMARY}`；`GameModeTheme` 加 `'ermj'`、`uni.scss` 主题令牌、lobby 主题样式、`apps/client/src/static/ui/mode-ermj.png` + `ui-icons.json`、`rule-summary.ts` 静态与动态摘要、`GameRuleDialog` 快照形状认 `preset:'ermj'`。② 人数：`resolveActivePlayerCounts` 对麻将按 `mahjongVariantPlayerCount(activeVariant)` 与服务器 `games.mahjong.supportedPlayerCounts` 求交（**失败返回空数组而非 `[3]`**）；`effectivePlayerCount` ermj=2；选择器 `length>1` 才渲染（麻将恒 1 项 ⇒ 隐藏）。③ 载荷：`room.match` / `rest.createRoom` / `room.join` 带 `variant:'ermj'` + `playerCount:2`；`createdPlayerCount` 对 `maxPlayers===2` 的建房回包置 2（含 ermj）；`resolveJoinPlayerCount` 对 ermj 房返回 2；`useGameSession.joinMatchedRoom` 与 `matched` 处理对麻将 ermj 带 `playerCount:2` 并 `setPlayerCount(2)`。④ 好友房（照山西规则表单模式）：`isErmjActive` 时渲染**「二人麻将规则」结构化表单**（开关 + 数值输入，分组与后台一致：胡牌/行牌/杠与流局；初值取 `store.mahjongRulesByVariant.ermj?.ermj`，缺省用 protocol `DEFAULT_ERMJ_RULES_CONFIG`；重置逻辑 `resetErmjRulesForm`；建房 `buildErmjRulesPayload` 随 `rest.createRoom` 发 `ermjRules`；`isMahjongRuleFormActive = mahjong && !isSxActive && !isErmjActive`）；`filterRoomsByVariant`（`game.vue:1412`）显式放行带 `room.ermjRules` 快照的房；`resetRuleForms`/watcher（`:844-860`）含 `isErmjActive`；`buildErmjRulesPayload` 客户端范围校验镜像 protocol 12 字段范围；`resolveJoinPlayerCount`（`:1692-1705`）房间未知（手动输入房号）时按当前 `activeVariant==='ermj'` 兜底返回 2；`RoomInfo`/房间快照读取 `ermjRules`；`roomVariantLabel` 加二人麻将。⑤ 牌桌：**新增独立 `MahjongBoard2P.vue`**（`table.vue` 在 `mahjongView.playerCount === 2` 时渲染；复用 `MahjongTile/MahjongRiver/MahjongMeld/MahjongDecisionTray/MahjongPlayActions/MahjongSeatCallout` 与托管/倒计时/规则弹层逻辑）+ 新纯布局 `apps/client/src/game/mahjong-layout-2p.ts`（自己在下、对手在上；复用 v21 牌尺寸/间距/牌河列数/座位牌/角标 token，去掉左右两槽；输入 `{self, top, tingCount?}`，输出与 2 人模板消费字段一一对应：`rivers/seatPlates/cornerBadges/melds/callouts/bannerAnchors/backs/hand` 等）；`MahjongBoard.vue` 4 人零改动。⑥ 结算/历史/规则弹层：`MahjongSettlement.vue` 增 `isErmj` 分支（标题「二人麻将」、单位番、**`endText`（:259）对 ermj 按 win→胡牌 / wallEmpty→流局（黄庄）**、**`rulesSummary`（:279）显式映射 `ermj` 中文名而非原始串**、`fanText` 回退按 ermj 显示 `N 番`、items 渲染、逐行错峰按 `scoreChanges.length` 动态 2 行 0/35ms）；`history.vue` `MAHJONG_VARIANT_LABEL` 加 `ermj:'二人麻将'`、**`:969` 的「未定缺」判断排除 ermj**（`sx || ermj` 或按非四川变体排除）；筛选子菜单由 `GAME_MODES` 自动派生；`GameRuleDialog.vue` 的 `isMahjongSnapshotShape` 为 ermj 前置分支（照 sx：同时接受 view 完整配置与 room `ermjRules` 4 键快照）、`parseMahjongForDisplay` 对 room 在 ermj 时取 `ctx.raw.ermjRules`、全局回落 `mahjongRulesByVariant.ermj`；`useClientConfig.ts` 增加 ermj 视图校验/归一（坏形状剔除并回落 `DEFAULT_ERMJ_RULES_CONFIG`，避免 `store.mahjongRulesByVariant.ermj?.ermj` 为半坏对象）。⑦ 番种图标：`fanIconSrc` 未命中走文字回落（不做新图标）。音效/语音不改 | 复用现有素材与组件；独立 2P Board 使 4 人模板零回归；好友房表单与山西一致 |
| **D16** | 好友房规则覆盖 | 照山西麻将模式：仅 `POST /api/rooms` 且 `mode='practice'` 的 ermj 房可带 `ermjRules`（覆盖白名单=§2.1 的 12 字段，均可选；不含 `claimWindowMs`/`preset`/`rulesVersion`）；服务端用全局 `game.mahjong.ermj.rules` 打底合并后校验，冻结 4 键 `ErmjRulesInput` 写入房间 meta `ermjRules`（JSON 字符串）；**所有 ermj 房建房时都冻结快照**（非 practice 无覆盖=当时全局默认快照）；`rooms.start` 用房间快照（旧房缺快照 fallback 全局并回填）；非 ermj 房或非 practice 带 `ermjRules`、`ermjRules:null` 非对象 ⇒ 拒绝（10001）；通用 `mahjongRules` 通道对 ermj 仍拒绝 | 与 sx 完全同构（spec 2026-12-18 D4/D5/D17）；房间快照冻结不受后台后续改动影响（R13） |
| **D17** | 机械闸与文档锁 | `docs/games/ermj.md` 为唯一规则真源并进 `doc-sync.test.ts`（变体数 7、键数 187、ermj 11 键后缀、文档关键词锚点、七列默认正则）；`docs/games/mahjong.md` 计数同步（176→187、麻将域 71→82 键、六→七变体、总闸备注）；`docs/client-protocol.md` 补 ermj/`playerCount=2`/`game.finished.playerCount`/`ermjRules` 口径；精确锚点同步：`variant.test`、`tdh-protocol.test`、`sx-protocol.test`、`profile.test`、`config.test`、`game.test`、`client-view.test`、`rule-summary.test`、`room-rules.test`、`client-config.test`（variants 精确键集与 `supportedPlayerCounts` 收窄期望）、`platform-config.service.test`（SEED 187）、`config-probe` SEED、`doc-sync.test`（176/六变体/六列）；客户端 `game-modes-variants.test`、`mode-theme.test`、`history-mahjong.test`（6→7 变体）、`mahjong-settlement.test`（2 行错峰）、`ui-icons.test`、`friend-room-rules.test`、`friend-room-gate.test` 等；`scripts/verify-admin-static.mjs`（187/171/152/94/56/19/麻将组域 8/导航叶 8/全站 17 等；具体硬锚点：`MJ` 域精确 id 串与变体循环 :1232-1250、`mjDomains.length===6→7` :1838、`mjMasterNote.includes('六变体')→'七变体'` :454、`parseLit('ERMJ_RULES_FORM'/'ERMJ_RULE_SUBTABS')` 与 `subtabCheck` 分组覆盖、`CFG_NAV`/HTML 双向与静态 id 列表 :128-144/1476-1500、`index.html` 新增 `nav-count-mahjong-ermj`、`buildStructCard` 分派 `game.levels.mahjong.ermj`/`game.mahjong.ermj.rules`、`CONFIG_NOTES` 措辞、`putConfigKey(rulesKey` 恰 6 处 :1621——新编辑器参数名用 `key` 不用 `rulesKey`）、`admin-config-tabs-probe.mjs`（总览 6→7 行 + 标题「影响全部 6 个变体」:307/451 与变体循环 :412 同步）、`admin-mahjong-subtabs-probe.mjs`（SNAPSHOT 加 ermj 的 enabled/levels/rules）、`verify:admin-ermj-rules`（结构化表单探针，仿 `admin-sx-rules-form-probe.mjs`：PUT 规范默认值/归一化/字段白名单/子页签计数；root `package.json` 注册；`scripts/ci.sh` 未接既有 tdh/hz/sx 探针，ermj 探针同先例登记边界，不在本片改 CI 编排）；**新增协议门禁测试 `packages/protocol/src/mahjong/admin-ermj-rules-form.gate.test.ts`**（仿 `admin-sx-rules-form.gate.test.ts`：提取 `ERMJ_RULES_FORM`，字段/默认/范围与 `parseMahjongRules` 等价、`legacyTop`、默认往返）；`packages/room-service/test/rooms-meta.test.ts` 14→15 字段与 `tools/conformance/src/slices/slice-07.2-hardening.ts` `ROOM_META_FIELDS` 14→15；`packages/config-service/test/migration.test.ts`/`platform-config.service.test.ts`（SEED 187）/`config-probe.ts` SEED/`admin.controller.test.ts` 计数与标题/`client-config.test.ts`（variants 精确键集与 `supportedPlayerCounts` 收窄期望） | 每任务同提交；计划阶段以实跑输出为准 |
| **D18** | 暗上线与回滚 | 全部 11 键种子默认关（`enabled=false`），admin 开启；无 DDL；config 迁移可 down 删 11 键；回滚 = 关 `game.mahjong.ermj.enabled`（新入口 12012、在途票走 `12007`、存量房开局 fatal、`/api/config` 人数能力回到 `[4]`） | 沿用变体开关六点执法 |
| **D19** | 错误处理与边界 | 失败关闭（fail-closed）：① `(variant, playerCount)` 错配 ⇒ 建房/进房/匹配/开局 `12012`（`rooms.start` fatal reason `ermj_off`/人数闸），出站校验 `ProtocolError`，入站动作由 shared 拒绝（`ILLEGAL_ACTION 13001`）；② **ermj 牌域**：协议层只做可做形状校验（`assertClientMahjongAction` 无变体上下文）；值域（禁 `s∈{1,2}`、吃仅万连续两张在手中、杠牌 4 张同牌）由 `shared/mahjong/ermj` 权威校验拒绝；带变体上下文的出站（view/meld/settlement/record）按 `wan+honor` 拒绝；③ 杠前置 `wall.length > drawWallLeft`；④ 吃/碰后本回合禁杠；⑤ 抢杠仅补杠；⑥ 记录 `player_count`/`seats`/`scoreChanges`/手牌长度/筒条位/variant 冲突 ⇒ user-service 拒绝写入/告警；⑦ 流局零分不产生胡事件（`gangPayEnabled` 且 `refundGangOnDraw=true` 时按已收杠分生成退还事件后零和）；⑧ 旧客户端入/建 ermj 房不带 `playerCount` ⇒ 占座前 `12012`（协议层缺省放行、服务层拦）；⑨ 规则快照缺 `ermj` 键由 `parseErmjRules` 补默认仅限 `parseMahjongRules({preset:'ermj'})` 路径，`ermj:null`/未知键/坏类型/越界 ⇒ 配置校验拒绝（10007/10001 沿既有路径）；好友房 `ermjRules` 非对象/非 practice/非 ermj/未知键/越界 ⇒ `10001`；通用 `mahjongRules` 对 ermj ⇒ 拒绝；⑩ 过水锁下不得出现“已锁仍可胡”的候选/按钮（服务端候选与动作双拒） | 与仓库“不静默降级”红线一致 |

## 4. 规则口径（唯一真源落 `docs/games/ermj.md`，S1 写全）

### 4.1 番种表（微乐官方 52 项，固定内置，番值按微乐表）

| 番数 | 番种（数量） |
|---|---|
| 1 番 | 边张、坎张、单吊将、幺九刻、明杠、连六、自摸、老少副、一般高（9） |
| 2 番 | 四归一、门前清、双暗刻、箭刻、暗杠、断幺、不求人、全带幺、胡绝张、双明杠（10） |
| 6 番 | 双暗杠、双箭刻、混一色、碰碰胡、全求人（5） |
| 8 番 | 抢杠胡、杠上开花、海底捞月（3） |
| 12 番 | 三风刻、小于五、大于五（3） |
| 16 番 | 清龙、三暗刻、一色三步高（3） |
| 24 番 | 七对、清一色、一色三同顺、一色三节高（4） |
| 32 番 | 混幺九、三杠、一色四步高（3） |
| 48 番 | 一色四同顺、一色四节高（2） |
| 64 番 | 字一色、小四喜、小三元、四暗刻、一色双龙会（5） |
| 88 番 | 大四喜、大三元、连七对、四杠、九莲宝灯（5） |

**合计 52 项**（9+10+5+3+3+3+4+3+2+5+5）。说明：

- 番值以微乐官方表为准（**不是**国标原值：不求人/全带幺/胡绝张/双明杠在微乐为 2 番，国标 4 番档被微乐取消；无 4 番档）。
- 万+字牌池中可成但**微乐表未列**的国标番种（如全带五、全双刻、无字、平和、三色同顺、推不倒、无番和、杠上炮、妙手回春、花牌类）**一律不计**。
- 每项“成立条件 / 不计关系”逐条写入 `docs/games/ermj.md`（不重复原则 + 逐番种不计清单；示例：大四喜不计三风刻/碰碰胡/幺九刻；大三元不计双箭刻/箭刻；九莲宝灯不计清一色/门前清/不求人/幺九刻；四杠不计三杠/双明杠/双暗杠/明杠/暗杠/单吊将；连七对不计清一色/七对/不求人/单吊将；字一色不计碰碰胡/混幺九/全带幺/幺九刻；一色双龙会不计清一色/一般高/老少副；不求人 不计 门前清/自摸；杠上开花/海底捞月 不计 自摸；抢杠胡 不计 胡绝张；一色四同顺/四节高/四步高、一色三同顺/三节高/三步高之间的相应不计关系按规则文档逐项列出）。
- 多解取最大：标准型全部不重复分解 + 七对族（七对/连七对）+ 九莲宝灯特型分别计算，取总番最大；tie-break 按 D7。
- 七对允许 4 张相同作两对（国标口径）；连七对 = 同花色 7 个连续对子（仅万，**1–7 / 2–8 / 3–9 万均可**）；九莲宝灯须门清且手牌恰为万 1112345678999 + 任意一张万。
- 可配项影响：`minFanToHu` 在**实际总番 `F_actual`**（含上下文番）上校验；`fanCap>0` 时统一计分番 `F' = min(F_actual, fanCap)`，`events.hu.fan/multiplier`、`fanDetails.fan/multiplier`、`huInfos/huHistory/record.seats[].fan/multiplier`、`claimsForMe[].fan` 全部取 `F'`，`items` 仍列全部命中番种；`ermjTingResult.maxFan` 取结构番并按 `fanCap` 截断。本牌池任何合法和牌最低 6 番（混一色/清一色/字一色之一），故 `minFanToHu` 1..5 等价 0。

### 4.2 行牌与流程要点

- 2 人对坐（座位 0/1）；吃仅万且 `allowChi=true`；吃/碰/直杠响应对手弃牌；暗杠/补杠仅在**自己摸牌后、出牌前**；吃/碰后立即出牌且本回合不可杠；补杠申请时若 `allowRobKong=true` 且对手可胡（且未被过水锁）⇒ 进 `rob` 窗口（胡 = 抢杠胡；过 = 补杠成立并补牌）；暗杠直接执行后补牌（`wall.length > drawWallLeft` 前提）。
- 吃候选：对对手弃牌，枚举手牌中两张万组成顺子的全部组合（去重），每组合一条 `{claim:'chi', tile, tiles:[a,b]}`；吃牌动作须校验两张手牌确实在手中、均为万、与弃牌连续且互不相同。
- 听牌提示（`tingTiles`/`tingResult`）与 `tingSeats` 复用协议字段（不强制报听、无 `declaredTing`）；`ermjTingTiles` 只枚举剩余张数 >0 的牌（手牌+副露该牌 <4）；`maxFan` 只计结构番（见 D11）；听牌提示不按 `minFanToHu` 过滤。
- 过水锁（`passHuLock=true`）：仅当响应弃牌/抢杠窗口按“不考虑当前锁”计算存在可胡候选（满足 `minFanToHu` 与牌型）而选择「过」时，该玩家置 `ermjPassHuLocked=true`（`MahjongPlayer` 可选字段，默认 false，随会话克隆/序列化）；**解锁点 = 该玩家下一次摸牌步骤开始时（先解锁再判自摸）**，含普通摸牌与杠后补牌；锁存期间不给出任何胡候选、拒绝胡动作（自摸/点炮/抢杠）；重复「过」不清除。2 人局中弃牌窗口「过」后紧接自己摸牌即解锁（几乎无可观测效果），主要可观测场景为**抢杠窗口「过」→ 对手补牌后的弃牌仍锁**。
- 即时杠分（`gangPayEnabled=true` 且对应 `gangScores.* > 0`）：直杠在 claims 解析选定后、补杠在 rob 窗口无胡成立（执行补杠）时、暗杠在动作执行时，由对手付 `gangScores.{melded|added|concealed}×baseScore`，产生 `gang` 事件计入 `scoreEvents`；`gangPayEnabled=false` 或对应值为 0 不产生 `gang` 事件；**抢杠成功不产生/不收取杠分、不生成 refund**；流局且 `gangPayEnabled=true && refundGangOnDraw=true` 时按每条 `gang` 事件逐条生成 `refund(drawRefund)`（结算时追加，不写回 `session.scoreEvents`）；`pendingScoreChanges` 只投影 `gang` 事件。
- 海底/杠上开花/抢杠/点炮的番种加成随胡牌事件一次结算；超时/托管/机器人：`decideErmjAutoAction` 单一入口——优先级固定：能胡即胡（自摸/胡候选；不满足 `minFanToHu` 或过水锁存中视为不能胡） → 能杠（`allowRobKong` 下胡优先；按 暗杠 > 补杠 > 直杠） → 能碰/吃（`allowChi`）按 碰 > 吃 → 否则出牌：先打字牌（按 `tileType` 升序），再打孤张（无同牌/相邻搭子的万），再打边张（1/9 万），最后按 `tileType` 升序（确定性、可终止，作为 golden 判据）。**超时/托管在响应窗口也走该函数：能胡即自动胡，否则 pass**（不强制过，避免超时误触发过水锁）。

### 4.3 末张 / 海底捞月 / 流局 / 杠 真值表（单一状态 `lastWallDraw`，参数 `N = drawWallLeft`）

**状态**：`session.lastWallDraw?: { seat: number; tile: Tile; expired: boolean } | null`；**牌张是否同一张一律按 `s/r` 值相等比较（`tile.s === t.s && tile.r === t.r`，禁止对象引用 `===`；会话经 Redis JSON 序列化/反序列化后引用必不相等）**；旧会话/缺字段按 `null` 兼容；`cloneSession` 原样复制该字段。`wallCount`（视图）展示口径 = `session.wall.length`（剩余牌墙张数，**含留墩 N**；客户端不额外扣减；规则文档注明）。

**规则**：
1. **摸牌步骤**（正常摸牌或杠后补牌）开始时：若 `wall.length <= N` ⇒ 立即 `endReason='wallEmpty'`、`liuju=true`（流局判定时点 = 轮到摸牌且无待响应窗口）。否则从牌墙头部取 1 张；若取牌后 `wall.length <= N` ⇒ 写 `lastWallDraw = { seat: 摸牌者, tile: 所摸牌, expired: false }`（该张即“最后一张可摸牌”；`N=0` 时即牌墙末张）。
2. **海底捞月成立**（+8 番，且该类胡**不计自摸**）：和牌张与 `lastWallDraw.tile` 按 `s/r` 值相等且 `expired === false`，并满足以下任一：
   - (a) 摸牌者以该张**立即自摸**（含杠后补牌成胡）；
   - (b) 摸牌者在紧接着的本次弃牌中打出该张，对手以该弃牌点炮胡（且 `allowDiscardWin=true`）。
3. **`lastWallDraw.expired = true`**（此后不可能再有海底）：以下任一发生即失效——摸牌者弃出**非** `lastWallDraw.tile` 的牌；或该张牌被打出后被吃/碰（而不是被胡）。注：该张不可能被用于杠/发起杠（`lastWallDraw` 写入时 `wall.length <= N`，而任何杠要求 `wall.length > N`）。
4. **叠加**：最后一张可摸牌为杠后补牌且杠上开花成胡 ⇒ 同时计 **杠上开花 8 番 + 海底捞月 8 番**（两者均不计自摸，自摸 1 番只被排除一次）。最后一张可摸牌为普通摸牌自摸 ⇒ 计海底捞月（不计自摸）。
5. **抢杠**：补杠要求发起时 `wall.length > N`，此时 `lastWallDraw` 必为 null/已过期（或不可达），且规则明确抢杠胡**不计海底捞月**。
6. **最后一张可摸牌弃牌的响应**：允许胡（受 `allowDiscardWin` 与过水锁/起胡门槛）、碰、吃；**不允许任何杠**（补牌即触达流局阈值）。若被吃/碰，由吃/碰者出牌，对手可继续响应；任何一次弃牌无人响应后轮到下家摸牌时 `wall.length <= N` ⇒ 流局。
7. **`allowDiscardWin=false`**：禁所有弃牌点炮（含末张弃牌点炮）；`allowRobKong` 独立控制抢杠胡；自摸始终允许；此时海底捞月仅能由 (a) 自摸末张成立。
8. **胡绝张**（+2 番）：和牌张的其余 3 张均已明示（双方弃牌 + 双方明面副露，**不含**自己手牌、不含暗杠、**不计当前正在响应的那张弃牌本身**）；抢杠胡不计胡绝张。
9. **杠闸**：直杠/补杠/暗杠均要求 `wall.length > N`（需补牌且补牌后不会立刻触达流局阈值）；`wall.length === N+1` 允许，补走后 `wall.length === N`（按规则 1 写 `lastWallDraw`）。
10. **留墩**：`N = drawWallLeft`（默认 0 = 摸空流局；>0 时余 `N` 张不摸直接流局；范围 0..32，与 tdh 一致，但牌墙仅 37 张，常用 0..16）。

**真值表（示例，S2 测试逐行覆盖，同时覆盖 N=0 与 N>0）**：

| 场景（N=0） | wall 变化 | lastWallDraw | 结果 |
|---|---|---|---|
| 普通摸末张并自摸 | 1→0 | 写入 | 胡 + 海底（不计自摸） |
| 普通摸末张，打出该张被点炮 | 1→0 | 写入 | 胡 + 海底（点炮） |
| 普通摸末张，打出其他张 | 1→0 | expired=true | 后续点炮无海底；无人响应 → 流局 |
| 摸末张打该张被吃/碰 | 1→0 | expired=true | 继续行牌；之后无牌可摸 → 流局 |
| wall=1 暗杠/补杠/直杠，补最后一张即自摸 | 1→0 | 写入 | 胡 + 杠上开花 + 海底（均不计自摸） |
| wall=1 杠后补末张，打出被点炮 | 1→0 | 写入 | 胡 + 海底（点炮）；无杠上开花 |
| wall=0 时响应最后弃牌 | 0 | 已存在 | 可胡/碰/吃，不可杠 |
| wall=0 且轮到摸牌（无待响应） | 0 | — | 流局，零分 |
| `allowDiscardWin=false` 摸末张打该张 | 1→0 | 写入 | 不可点炮；无人响应 → 流局 |
| 补杠被抢杠 | ≥1 | 无 | 抢杠胡（不计胡绝张、不计海底） |
| **N=2**，wall=3 摸牌 | 3→2 | 写入（3→2 后 ≤N） | 该张为最后可摸牌；之后轮到摸牌即流局 |
| **N=2**，wall=3 摸牌并自摸 | 3→2 | 写入 | 胡 + 海底（不计自摸） |
| **N=2**，wall=3 摸牌打该张被点炮 | 3→2 | 写入 | 胡 + 海底（点炮） |
| **N=2**，wall=3 摸牌打该张被吃/碰 | 3→2 | expired=true | 继续行牌；下一次弃牌无人响应后轮到摸牌即流局 |
| **N=2**，wall=3 摸牌，`allowDiscardWin=false` | 3→2 | 写入 | 不可点炮；无人响应 → 流局 |
| **N=2**，wall=3 暗杠/补杠/直杠，补走 1 张即自摸 | 3→2 | 写入（补后 ≤N） | 胡 + 杠上开花 + 海底（均不计自摸） |
| **N=2**，wall=2 时摸牌前 | — | — | 流局；`wall.length > N` 才允许杠（wall=3 可杠，补后 2 即末张） |

## 5. 实现设计（分层要点）

### 5.1 协议层（packages/protocol）

- `mahjong/variant.ts`：`MAHJONG_VARIANTS` 追加 `ermj`、label、`MahjongFlow` 加 `ermj`、`mahjongFlowOf` 返回 `ermj`、**`mahjongVariantPlayerCount(v)`**（2/4）。
- `mahjong/ermj-rules.ts`（新）：`ErmjRulesConfig`（§2.1 12 字段，`minFanToHu` 0..200、`fanCap` 0..999、`drawWallLeft` 0..32、`gangScores.*` 0..10）、`DEFAULT_ERMJ_RULES_CONFIG`、`parseErmjRules`、`ermjRulesOf`、`DEFAULT_ERMJ_RULES_INPUT`、`ErmjRulesInput`、`ErmjRoomRulesOverrides`、`parseErmjRoomOverrides`、`mergeErmjRules`、`toErmjRulesInput`（照 `sx-rules.ts` 形态）。
- `mahjong/rules.ts`：`MahjongPreset` 加 `ermj`；`MahjongRulesConfig.ermj?`；`parseMahjongRules` 的 ermj 分支（4 键白名单；缺 `ermj` 补默认；`ermj:null` 拒）；`parseMahjongRulesSnapshot` 对 ermj 双形态（完整配置抽 4 键、不透传未知顶层键 / `ErmjRulesInput`）；`DEFAULT_ERMJ_RULES`（`DEFAULT_SHANXI_RULES` 同字段集逐字段中性值，不残留成都默认值）；`mahjongRulesPreset`。**`parseConfigValue('game.mahjong.ermj.rules')`、`config-cache.mahjongRules('ermj')`、`client-config.readMahjongRules` 均走 `parseMahjongRulesSnapshot` + `preset==='ermj' && parsed.ermj` + `assertMahjongRulesVariant('ermj')`**。
- `mahjong/sx-rules.ts` `assertMahjongRulesVariant`：ermj 要求 `preset==='ermj' && rules.ermj` 且无 `sx/tdh/hz`；对其他变体拒绝 ermj preset/字段。
- `room-rules.ts`（`packages/protocol/src/room-rules.ts`，不在 `mahjong/` 下）：`mahjongPresetMatchesVariant` 加 ermj；`parseMahjongRoomOverrides('ermj', …)` 一律抛错（通用通道不支持，走 `ermjRules`）。
- `mahjong/types.ts`：视图/结算/记录/`MahjongRecordView` `playerCount: 2 | 4`；`MahjongPlayerView` 字段注释更新；`MahjongRobotFeatures` 无 4 长假设。
- `validate.ts`：`tileModeOfVariant('ermj')='wan+honor'`；`assertTile` 支持 `wan+honor`；新增 `mahjongPlayerCountOfVariant(variant)`；`assertMahjongPlayerView`/`assertMahjongSettlement`/`game.finished`/`room.matched`/`room.state_update`/`room.match`/`room.join` 按 D10 全量范围校验；`assertMahjongMeldView` 按 `wan+honor` 校验吃/碰/杠牌张与 kind 张数；`messages.ts` 的 `game.finished` 麻将载荷加 `playerCount?: 2 | 4`；`rpc.ts` `RecordWriteRequest`/`RecordMoneyDeltaRequest` 加可选 `variant?: MahjongVariant` 并在 `validateRecordMoneyDelta` 按配对校验；`views.ts` `RoomInfo.ermjRules?`、`CreateRoomDto` 类型对应字段。
- `config.ts`：11 键加入 `CONFIG_KEYS`（187）、`GAME_BOOLEAN_KEYS`/`GAME_RAKE_KEYS`/`GAME_ENTRY_MULTIPLIER_KEYS`/levels/rules 解析分支（`game.mahjong.ermj.rules` 走 `parseMahjongRules` + preset/`ermj` 检查 + `assertMahjongRulesVariant('ermj')`）；`ClientGameVariantConfig`/`ClientGameConfig.variants` 加 `ermj`。
- `mahjong/client-view.ts`：`MahjongRulesClientView.ermj?` + `mahjongRulesClientView` 拷贝。
- `mahjong/rule-summary.ts`：`MAHJONG_ERMJ_RULE_SUMMARY`（静态全文）、`buildMahjongRuleSummary`/`Compact` 的 ermj 分支（基础口径 + 可配项动态段：点炮/抢杠/吃/起胡/封顶/留墩/过水/杠分配置摘要 + 超时段）。
- `mahjong/profile.ts`：`BASE_PROFILES` 加 `ermj` 项；`MahjongProfileDef.family` 加 `'ermj'`；无 option profile。
- `game.ts`：`GAME_META.mahjong.supportedPlayerCounts=[2,4]`（注释同步）；`capabilitiesFor('mahjong',2)` 返回麻将能力位（bots/goldRoom/voice 保持 true）。

### 5.2 纯规则层（packages/shared/src/mahjong/ermj/）

- `deck.ts`：`ERMJ_SEATS=2`、`ERMJ_DEAL_SIZE=13`、`ERMJ_WALL_SIZE=64`；`createErmjDeck()`（16 种牌 ×4：万 type 0..8、风 27..30、箭 31..33）；`dealErmj(random,testWall)` 发 13×2 + 牌墙 38；`createErmjSession` 庄家随机 2 立即摸第 14 张（墙 37，`lastWallDraw: null`）。
- `hu.ts`：`ermjStandardDecompositions(hand, melds)`（pair 遍历 0..33，顺子仅 type 0..8 连续、刻子/杠含字牌；副露按面子计）；`isErmjSevenPairs`（含四张作两对）；`isErmjLianQiDui`（**万 1–7 / 2–8 / 3–9 任一连续 7 个 rank 各 2 张**）；`isErmjJiuLianBaoDeng`（门清，万 1112345678999 + 1）；`ermjHuDecompositions` 返回全部候选分解（标准型 + 七对族 + 九莲特型）；`canErmjHu`。
- `fan.ts`：特征提取（隐藏刻/明刻/暗杠/明杠/补杠、将、副露种类、门前清、自摸/点炮/抢杠/杠上开花/海底、明示牌计数等）；**52 个番种判定函数**（逐项 `(features, decomposition) => boolean`）与不计关系表 `EXCLUSION[fan] = Set<fan>`（逐项与规则文档一致）；`countErmjFeatures`。
- `score.ts`：`scoreErmjDecomposition(decomp, ctx)` 计算命中番种、剔除被排除项、求和与 items（中文名×番数）；`scoreErmjBestHand(hand, melds, ctx)` 遍历全部分解取最大（tie-break 见 D7）；`ermjTingTiles`/`ermjTingResult`（见 D11 听牌口径）。
- `claims.ts`：`ermjCheckHu`（自摸/点炮/抢杠/杠上开花/海底/胡绝张 + 计番 + `minFanToHu` 门槛 + 过水锁检查）；`ermjCanPeng`；`ermjCanGangFromDiscard`（`wall.length > N` 且 4 张同牌）；`ermjChiOptions`（`allowChi`；仅万顺子，返回全部两张组合）/`ermjChiResponseValid`；`ermjClaimCandidatesFor`（响应座位 = `1 − fromSeat`；含 chi 多候选；按配置/过水锁/门槛过滤）；`ermjRobKongCandidates`（仅补杠；`allowRobKong`；过水锁/门槛过滤）；`ermjSortByDistance`（2 人简化）。
- `actions.ts`：`applyErmjAction`（discard/claim/concealedGang/addedGang/selfDrawHu；`claim` 的 hu/gang/peng/chi/pass；吃/碰/杠执行与响应窗口 `claim`/`rob`；`resolveErmjClaims`；`markErmjHu`；`addHuEvent`（`payers=[{seat:付款方, amount: baseScore*F'}]`，`fan/multiplier=F'`）；`addGangEvent`（`gangPayEnabled && gangScores.*>0`，直杠在 claims 解析选定后/补杠在 rob 无胡成立时/暗杠在执行时；`gangScores.*=0` 或 `gangPayEnabled=false` 不产生）；`finishErmj`）；`timeoutErmj`（响应窗口走 `decideErmjAutoAction` 能胡即胡否则 pass）；`autoErmjAction`；`lastWallDraw` 维护（**牌张按 `s/r` 值比较**）、`drawWallLeft`、`passHuLock` 状态（`ermjPassHuLocked` 置位/在摸牌步骤最先解锁/序列化兼容）、吃/碰后禁杠、杠闸、§4.3 真值表逐行实现。
- `session.ts`：`createErmjSession`（`playerCount: 2`、`variant:'ermj'`、`dealerSeat=floor(random()*2)`、`wall`、`lastDraw`、`lastWallDraw: null`、`windowId` 等，字段对齐 `MahjongSession`，可选 `lastWallDraw`/过水锁字段同步进 `MahjongSession`）。
- `settle.ts`：`settleErmj(session)`（零和、`playerCount:2`、`fanDetails`（封顶后 `fan`/`multiplier=F'`；流局 `[]`）、`events`（按 D8 分支：胡局 `[...gang?, hu]` / 流局 `[...gang?, ...refund?]`；refund 仅在此追加不写回 `session.scoreEvents`）、`revealedHands`（流局 `[]`）、`meldsBySeat`、`lackSuits:[null,null]`、`rulesPreset:'ermj'`）。
- `auto.ts`：`decideErmjAutoAction`（bot/托管/超时共用；行为见 §4.2）。
- 分派：`shared/mahjong/{session,actions,claims,settle,ting}.ts` 在现有 `tdh/sx` 分支旁加 `ermj` 分支；`packages/shared/src/index.ts` 导出 `./mahjong/ermj`。

### 5.3 服务链

- **game-service**：`game.service.ts` `startGame` 在 `supportsPlayerCount` 之后、`runtime.create` 之前调用 `mahjongVariantPlayerCount` 校验（失败按既有 `startGame` 错误路径）；`runtime.ts` `create` 校验同源（契约错误类型，不抛裸 `Error`）；`loadSession` 校验 `players.length === session.playerCount`。`view.ts`：ermj 分支（`claimsForMeErmj`、`tingSeatsOf`、`buildMahjongView` 的 `ting` 分派、动态 `pendingScoreChanges`/`playerCount`/`buildAllMahjongViews`）；`record.ts` 动态 `playerCount`/`deltas`/`handTypes=34`；`ws.gateway.ts` 本地记录类型与 `finishedPayload`（写 `playerCount`）。
- **room-service**：
  - `config-cache.service.ts`：`supportsRoomPlayerCount(gameType, playerCount, variant?)`；`mahjongRules('ermj')`（**走双形态 `parseMahjongRulesSnapshot`** 解析、`DEFAULT_ERMJ_RULES_INPUT` 兜底）；`mahjongSbrGoldEnabled` 对 ermj 恒 false；`entryMultiplier`/`baseScoreLevels`/`mahjongVariantEnabled` 通用键路径确认涵盖 ermj；`mahjongRules` 显式分支列表补 ermj。
  - `rooms.service.ts`：`create`（默认人数按变体；显式人数错配 `12012`；`ermjRules` 覆盖仅 practice+ermj：读全局 `mahjongRules('ermj')` → `parseErmjRoomOverrides` → `mergeErmjRules` → `toErmjRulesInput`；**所有 ermj 房建房都写 4 键 `ermjRules` 快照**，非 practice 用全局默认快照；ermj 携带通用 `mahjongRules` 拒绝；meta variant 写入条件补 `dto.ermjRules !== undefined`）；`join`（ermj 要求请求 `playerCount===2`，在 `claimSeat` 前拦截，与 doudizhu2 闸同位）；`createGameRoom` 透传 playerCount 2 与 `ermjRules`；**meta 读写 7 点**：`META_FIELDS`/`OPTIONAL_META_FIELDS` 增 `ermjRules`（旧房缺字段兼容）、`writeMeta` 仅 ermj 写 JSON、非 ermj 写空串、`readMeta` ermj 用 `parseMahjongRulesSnapshot`+`assertMahjongRulesVariant` 且非 ermj 非空拒/ermj 带 `mahjongRules` 拒、`toRoomInfo` 仅 ermj 输出 `ermjRules` 且不给 ermj 输出 `mahjongRules`（协议与内部两份 `RoomInfo`/`RoomMeta` 同步）、`setErmjRulesSnapshot`（照 `setSxRulesSnapshot`，仅 `meta.variant==='ermj'`）。
  - `rooms.start.ts`：ermj 规则分支（有 `room.ermjRules` 快照用 `parseMahjongRulesSnapshot`；**仅 fallback 无快照分支**读 `configCache.mahjongRules('ermj')` 并 `setErmjRulesSnapshot` 回填）；SBR 闸排除 ermj；`PdkStartFailureReason` 增 `'ermj_off'`；`fillBots` 按 `maxPlayers` 动态；`capabilitiesFor('mahjong', 2)`。
  - `match.service.ts`：6 段队列正则加 `ermj`；`parseMatchQueueKey` 的 5/6/7 段分支按变体校验人数配对；`meta` 读入补配对；`queueKeyOfTicket` 旧缺省仅 xzdd=4；`processQueue` 的 `supportsRoomPlayerCount(..., variantOf(queue))`；`startGroup` 传 `queue.playerCount`（创建房间时冻结当时全局 `ermjRules` 快照）；指标 variant 标签注释更新。
  - `message.router.ts`：`handleMatch:658`/`handleJoin:821` 的 `supportsRoomPlayerCount` 传对应变体并拦截；WS `handleJoin` 对 ermj 房在入座前显式要求 `playerCount===2`（照 `:901` 的 doudizhu2 闸）失败 `12012`；`handleMatch` 的 meta 探测（`:559-571`）补 `(variant, playerCount)` 配对校验，坏配对 `12012` + 告警。
  - `rooms.controller.ts` / `rooms.dto.ts`：`variant` 白名单由 `MAHJONG_VARIANTS` 自动含 ermj；`create/join` 透传 `playerCount` 与 `ermjRules`（DTO 用 `@IsOptional() @Allow()`，不用 `@IsObject`，保证非法输入返回 10001 信封）。
  - `ws.gateway.ts`：`finishedPayload` 麻将分支写 `playerCount: result.playerCount`。
  - `settle.service.ts`：`pushMoneyDelta` 增 `variant` 参数（`finalize` 传 `settleVariantOf(room, result)`）、`record.moneyDelta` 麻将请求带 `variant`、`RecordMoneyOutboxEntry` 增可选 `variant` 并落箱、`resendRecordMoneyOutboxEntry` 透传；其余动态座位逻辑无需改。
- **config-service**：迁移 `1799800000000-MahjongErmjConfig.ts`（`ERMJ_CONFIG_KEYS` 11 键、默认为 D9、up/down 同 tdh/sx 模式）；`client-config.controller.ts`：`readMahjongRules` 认 ermj，`readMahjongVariant('ermj')` 加入显式变体分支，`variants` 增 `ermj`，`games.mahjong.supportedPlayerCounts` 按 `ermj.enabled` 收窄（关 `[4]` / 开 `[2,4]`）；fixture/测试计数同步。
- **user-service**：`record.rpc.controller.ts` `invalidMahjongReason`/`persistMahjong` 按 D14 改（含 variant 冲突/去重/手牌字符与零位）；`records.service.ts` `toMahjongDto` 读 `player_count`；`records.controller.ts` variant 白名单与错误文案；查询/清理测试补 ermj 用例。
- **admin（结构化分组表单，不用 JSON）**：`CONFIG_IA` 麻将组加 `mahjong-ermj` 域（3 页签：`rules`=[levels,rules]、`rooms`=5 开关、`goldEconomy`=[entryMultiplier,rakePercent,sbrGoldEnabled]；麻将组域 7→8 = 总览 + 7 变体域）；`CONFIG_NOTES` 11 条（总 160→171；总闸备注“六变体”→“七变体”；rules 备注写“结构化分组表单、写入规范化配置”）；`CONFIG_CONTROLS`（含 enabled 在内 9 条：7 布尔 + 2 数字）；`GAME_SWITCH_DEFAULTS`；`STRUCT_KEYS` 17→19、`STRUCT_META` 加 `game.levels.mahjong.ermj`、`game.mahjong.ermj.rules`；**`ERMJ_RULES_FORM` + `ERMJ_RULE_SUBTABS` + `buildErmjRulesEditor`**（照 `SX_RULES_FORM`/`buildSxRulesEditor`：结构化分组表单，**13 控件 = 6 布尔 + 7 数值**：子页签「胡牌」：`allowDiscardWin`、`allowRobKong`、`minFanToHu`(0..200)、`fanCap`(0..999)、`passHuLock`；「行牌」：`allowChi`、`drawWallLeft`(0..32)、`claimWindowMs`(1000..60000，顶层字段，保存时随快照保留不被静默重置)；「杠与流局」：`gangPayEnabled`、`gangScores.melded/added/concealed`(0..10)、`refundGangOnDraw`；嵌套 `ermj.gangScores.*` 用现有 `setPath`/`nestedKnown` 机制；编辑器函数参数名用 `key`（不用 `rulesKey`，避免打破 `verify-admin-static` 的 `putConfigKey(rulesKey` 恰 6 处断言）；控件复用现有通用字段编辑构件，**不引入任何 JSON textarea/编辑器**）；`CFG_NAV` 叶 `nav-cfg-mahjong-ermj-btn`（麻将组叶 7→8、全站 16→17）；`admin/index.html`（含 `nav-count-mahjong-ermj`）；`scripts/verify-admin-static.mjs` 全部计数/字符串锚点同步（187/171/152/94/56/19/域 8/叶 8/17，及 `MJ` 域 id 串/变体循环、`mjDomains.length 6→7`、总闸备注、`parseLit` 新表单/子页签、`CFG_NAV`↔HTML 双向、`buildStructCard` 分派等，最终以脚本实跑为准）；`admin-config-tabs-probe.mjs` 总览 6→7 行、标题「影响全部 6 个变体」→7、变体循环加 ermj；`admin-mahjong-subtabs-probe.mjs` SNAPSHOT 加 ermj（enabled/levels/rules）与 3 子页签探针；新增 `scripts/admin-ermj-rules-form-probe.mjs` + root `package.json` `verify:admin-ermj-rules`（照 `admin-sx-rules-form-probe.mjs`：用真实 protocol 解析验证 PUT 规范默认值/归一化/字段白名单/13 控件与 3 子页签计数/`claimWindowMs` 保留；`scripts/ci.sh` 未接既有 tdh/hz/sx 探针，ermj 探针按先例登记边界）；**新增协议门禁测试 `packages/protocol/src/mahjong/admin-ermj-rules-form.gate.test.ts`**（照 `admin-sx-rules-form.gate.test.ts`：提取 `ERMJ_RULES_FORM`，字段/默认/范围与 `parseMahjongRules` 等价、`legacyTop` 对齐 `DEFAULT_ERMJ_RULES` 中性旧字段、默认值往返）。

### 5.4 客户端

- `gameModes.ts`：新条目 + `GameModeTheme` `ermj` + static summary import；`CLIENT_TABLE_PLAYER_COUNTS.mahjong` 改 `[2,4]`（仅用于与服务端收窄后的列表求交）。
- `stores/game.ts`：`resolveActivePlayerCounts` 麻将分支按 `mahjongVariantPlayerCount(activeVariant)` 返回 `[n]`（服务器 `supportedPlayerCounts` 含 n 时）否则 `[]`，**不再回落 `[3]`**；`effectivePlayerCount` 对麻将取该值；`resolveMahjongVariantConfig` 对非 xzdd 通用（ermj 要求 `enabled===true` + 非空 `baseScoreLevels`）；`mahjongRulesByVariant.ermj` 类型与刷新接入。
- `pages/lobby/lobby.vue`：主题样式（`$ftl-color-mode-ermj`、fallback 徽章）、卡片可见性走 `variantPlayable('ermj')`。
- `pages/game/game.vue`：`isErmjActive`；`isMahjongRuleFormActive = mahjong && !isSxActive && !isErmjActive`（原成都/红中/推倒胡表单照旧）；**ermj 专用「二人麻将规则」表单**（照山西规则表单分支：`ermjRules` 响应式初值取 `store.mahjongRulesByVariant.ermj?.ermj` 缺省 `DEFAULT_ERMJ_RULES_CONFIG`、`resetErmjRulesForm`、`buildErmjRulesPayload()`（客户端范围校验镜像 protocol 12 字段范围）、`resetRuleForms`/watcher（`:844-860`）含 `isErmjActive`、模板 3 组控件与后台字段一致、**不渲染**成都/推倒胡/红中表单）；建房分支随 `createRoom` 发 `ermjRules`（practice 房）；`createRoom`/`room.match` 传 `variant` + `playerCount:2`；`createdPlayerCount` 对 `maxPlayers===2` 回包置 2；`resolveJoinPlayerCount` 对 ermj 房返回 2（手动输入房号、房间信息未知时按 `activeVariant==='ermj'` 兜底）；`filterRoomsByVariant`（`:1412`）显式放行带 `room.ermjRules` 快照的房；房间列表/变体标签/标题。
- `composables/useGameSession.ts`：`joinMatchedRoom` 对麻将 ermj 带 `playerCount:2`；`matched` 处理 `setPlayerCount(2)`；`applySnapshot` 已回写 `playerCount`。
- `net/rest.ts`：`createRoom` 入参加 `ermjRules`；`joinRoom` 已支持 playerCount===2 发送。
- **`components/table/mahjong/MahjongBoard2P.vue`（新）** + **`game/mahjong-layout-2p.ts`（新）**：`table.vue` 在 `mahjongView.playerCount === 2` 时渲染 2P 组件（否则原 `MahjongBoard.vue`，4 人零改动）；2P 组件两座（`me`/`opponent=1-me`），复用子组件（`MahjongTile/MahjongRiver/MahjongMeld/MahjongDecisionTray/MahjongPlayActions/MahjongSeatCallout`）、托管/倒计时/规则弹层/音效；布局输入 `{self, top, tingCount?}`，输出覆盖 2P 组件消费字段（`rivers/seatPlates/cornerBadges/melds/callouts/bannerAnchors/backs/hand`）；禁止出现 `[0,1,2,3]`/`%4`/左右槽。
- `components/MahjongSettlement.vue`：`isErmj`（标题、单位番、**`endText`（:259）ermj：win→胡牌 / wallEmpty→流局（黄庄）**、**`rulesSummary`（:279）映射 `ermj`→中文名**、`fanText` 回退 `N 番`、`rulesPreset==='ermj'` 显示、items 渲染、逐行错峰按行数动态 2 行 0/35ms）。
- `pages/history/history.vue`：`MAHJONG_VARIANT_LABEL` 加 `ermj:'二人麻将'`；**「未定缺」判断（:969）排除 ermj**；二级筛选自动派生。
- `components/GameRuleDialog.vue`：`isMahjongSnapshotShape` 为 ermj 前置分支（照 sx：同时接受 view 完整配置与 room `ermjRules` 4 键快照）；`parseMahjongForDisplay` 对 room 在 `variant==='ermj'` 时取 `raw.ermjRules`（其余走 `raw.mahjongRules`）；全局回落 `mahjongRulesByVariant.ermj`；`buildMahjongRuleSummary(...,'ermj')`。
- `composables/useClientConfig.ts`：`isMahjongRulesView`/归一化增加 ermj 视图校验（12 字段类型/范围），坏/缺 `ermj` 形状剔除并回落 `DEFAULT_ERMJ_RULES_CONFIG`，避免 store 中残留半坏对象。
- 素材：`apps/client/src/static/ui/mode-ermj.png` + `ui-icons.json` 同步；牌面复用 `apps/client/src/pages/table/static/mahjong/{my,top}/` 已有 `wan-1..9/feng-1..4/jian-1..3`；`fanIconSrc` 未命中走文字回落。

### 5.5 Conformance

- `tools/conformance/src/lib/mahjong-driver.ts`：`mahjongMatchPayload`/`mahjongJoinPayload` 带 `playerCount` 参数（默认 4），`startMahjongRoom` 按 `playerCount` 建 N 个客户端；**重连 `reconnectMahjongSeat` 的 join 载荷同样带 `playerCount`**；ermj 动作 oracle 分支：`pickMahjongAction` 对 `claim:'chi'` 显式带 `tiles`（不依赖“取 claimsForMe[0]”兜底）、处理吃/碰/杠/胡/抢杠/过；`lackSuit=null` 下不要断言 `mustDiscardSeen` 增长；引擎断言 `playerCount` 与 variant 配对。
- 新 `slices/slice-43-mahjong-ermj.ts`（可判别判据，非“结束即绿”）：
  1. 配置：管理面存在 11 键；关闭态建房/匹配 `12012`；开启 `enabled/freeRoomEnabled` + 总闸后生效；`finally` 还原键快照（总闸 + 11 键 + `risk.predicate.sameIp/sameDevice` 等改动键）。
  2. 匹配：2 个真人客户端带 `variant:'ermj', playerCount:2` 入队；`room.matched` 恰 2 项且 `variant==='ermj'`、`playerCount===2`；`game.deal` 视图 `playerCount===2`、`variant==='ermj'`、`lackSuits.length===2` 全 null、`cardCounts.length===2` 合计 27、`wallCount===37`、`mahjongRules.preset==='ermj'` 且含 `ermj` 对象。
  3. 好友房覆盖（照山西）：practice+ermj 建房带 `ermjRules`（如 `minFanToHu: 2`）→ 房间快照生效（开局 `mahjongRules.ermj.minFanToHu===2`）→ 入房/开局成功；非 practice 或非 ermj 带 `ermjRules` 被拒。
  4. 终局（**进入本步前先确保规则配置恢复为默认**：`fanCap=0`、`gangPayEnabled=false`、`minFanToHu=0`，避免前面配置用例残留导致断言失真）：oracle 驱动整局到终局；结算断言 `gameType==='mahjong'`、`playerCount===2`、`variant==='ermj'`、`scoreChanges.length===2` 且零和、`endReason ∈ {win, wallEmpty}`；**若 `win`**：`winnerSeats.length===1`、`fanDetails.length===1`、`fan≥6`（本牌池最低 6 番）、`items.length≥1`、`events` 含对应 hu 事件且 payer 为另一座、`scoreChanges` 中赢家 `baseScore×fan`、输家其相反数；**若 `wallEmpty`**：`liuju===true`、`winnerSeats=[]`、`fanDetails=[]`、`revealedHands=[]`，且按配置分支断言——默认（`gangPayEnabled=false`）`scoreChanges` 全 0 且 `events=[]`；（专项用例覆盖 `gangPayEnabled=true, refundGangOnDraw=false` ⇒ 保留 gang 事件且非零零和；`refundGangOnDraw=true` ⇒ 含 `refund(drawRefund)` 且 `scoreChanges` 全 0）。配置用例组（关闭闸 12012 / 开启 / 好友房 `ermjRules` 覆盖快照 / 非 practice 或非 ermj 拒绝 / 好友房覆盖后开局 `mahjongRules.ermj.minFanToHu===2`）与主整局分步执行，并在 `finally` 统一还原。
  5. 确定性胡局（防假绿）：优先使用现有 `INTERNAL_TEST_HOOKS=1` 的 `seed`/`testTiles` 钩子构造必胡牌墙（经 `StartRoomOptions.testTiles` 透传路径确认；若 conformance 栈不可注入则登记偏差），断言至少一局 `win` 且命中预期番种（如自摸/碰碰胡/海底）；目标栈未启用钩子时改以 shared 单测覆盖胡/番种并在 slice 中保留随机整局 + 上述形状断言（明确不宣称已验证胡局）。
  6. 记录：对局结束后按 `variant=ermj` 查询历史返回该局，`playerCount===2`、`seats.length===2`、`ownHand` 34 位且筒/条位为 0。
- 注册 `tools/conformance/src/run.ts`（import + `CASES` 末尾）、`tools/conformance/package.json`（`conformance:slice-43-mahjong-ermj`）、`tools/conformance/baselines.json`（slice-43 的 `full` 下限，若结构与 slice-40/41/42 不一致则按先例登记偏差）。

## 6. 测试判据

| 层 | 必测 |
|---|---|
| protocol | `MAHJONG_VARIANTS` 7 项/标签/flow；`mahjongVariantPlayerCount` 真值表；`ErmjRulesConfig` 解析/默认/错误（null/未知键/空对象/越界）；12 字段默认值与范围；`parseErmjRoomOverrides`/`mergeErmjRules`/`toErmjRulesInput`（白名单/嵌套对象/非法拒绝）；`parseMahjongRules` ermj 4 键白名单/缺 `ermj` 补默认/`ermj:null` 拒/严格 preset；`parseMahjongRulesSnapshot` ermj 双形态；`assertMahjongRulesVariant` ermj 互斥；`validate` 的 `wan+honor` 牌张、`(variant, playerCount)` 矩阵（视图/结算/记录/`game.finished`（含/缺 playerCount）/`room.match`/`room.join`（缺省放行）/`room.matched`）、座位范围与去重、`RecordMoneyDeltaRequest.variant`、`RoomInfo.ermjRules`；`CONFIG_KEYS` 187 与客户端 variants.ermj；rule-summary 静态/动态（含可配项段落）；`parseConfigValue('game.mahjong.ermj.rules')` 双形态（4 键输入与规范化完整配置均可再读） |
| shared | `ermj` 单元：牌堆 64/发牌 13×2+庄 14/墙 37；胡分解（标准型/七对含四张/连七对/九莲宝灯/非胡反例）；**52 番种**每个正例+反例+不计关系；多解取最大与 tie-break；听牌枚举（剩余张数/七对/九莲/结构番 maxFan）；§4.3 真值表逐行（N=0 与 N>0；海底/末张/杠上开花叠加/流局/最后弃牌吃碰杠禁）；吃碰杠/抢杠/自摸点炮/杠上开花/胡绝张/零和；**配置矩阵**：`allowDiscardWin/allowRobKong/allowChi/minFanToHu(0/6/88/200/201)/fanCap(0/6/999 及与门槛组合、封顶后 F' 贯穿事件/fanDetails/huHistory/record)/drawWallLeft(0/2/32 及末张 N>0 真值表)/passHuLock`（**抢杠窗口「过」场景**触发、解锁摸牌后自摸可胡、锁存不给出胡候选/拒绝胡动作、超时自动胡不误锁）/`gangPayEnabled/gangScores(含 0)/refundGangOnDraw`（抢杠成功无 gang 无 refund、值 0 无事件、流局退杠逐条 refund、`refundGangOnDraw=true && gangPayEnabled=false` 无事件、多条 gang 逐条退款、零和）；`lastWallDraw` 牌张**按值比较**的序列化前后测试；`decideErmjAutoAction` 优先级 golden 与终止（含门槛/过水/杠配置、响应窗口能胡即胡否则 pass）；独立 oracle 或 golden 对拍；既有 tdh/sx/xzdd 全回归绿 |
| game-service | `startGame`/runtime.create 人数错配拒绝（契约错误）；`loadSession` 人数不变式；2 座 view（数组长 2、`playerCount:2`、无 `declaredTing`/`exchangeResult`、`ting` 分支）；`claimsForMeErmj`：吃候选多条 `{claim:'chi',tile,tiles}`（`allowChi=false` 时无）、风/箭暗杠/补杠候选、过水锁/门槛/牌墙闸过滤、`claimsForMe[].fan` 为封顶后 F'；即时杠分开启时 `pendingScoreChanges` 仅含 gang 事件；record `hand` 34 位/`playerCount:2`/非 ended deltas 长度动态；机器人驱动走 `autoErmjAction`（含响应窗口能胡自动胡）；`game.finished` 载荷带 `playerCount` |
| room-service | 5 个 `supportsRoomPlayerCount` 调用点均传对变体（含 WS join）；create/join/match 错配 `12012`；旧客户端进/建 ermj 房无 `playerCount` 被占座前拦；5/6/7 段队列键解析的配对校验；`meta` 读入配对校验；`ermjRules` 快照写读/合并/非法（非 practice、非 ermj、null、未知键、越界、通用 `mahjongRules`）拒绝；**所有 ermj 房建房冻结快照（含匹配/金币）且后台改默认不影响已建房间**；`rooms.start` 优先房间快照、仅 fallback 分支回填；**meta 字段数 15（`rooms-meta.test`）与旧房缺 `ermjRules` 兼容 / `toRoomInfo` 仅 ermj 输出 `ermjRules` 不给 ermj 输出 `mahjongRules`**；WS `handleJoin`/REST join ermj 占座前 `playerCount` 闸；`handleMatch` meta 探测配对校验；机器人补位 2 人；开局闸暗上线矩阵（enabled/free/gold/friend/bots）；`PdkStartFailureReason` 与指标；`RecordMoneyDeltaRequest` 全链路带 variant（含 outbox 落箱/重放/旧条目兼容）；结算形状 2 座（含杠分/流局退杠路径） |
| config-service | 迁移 up/down、种子 187 键（`migration.test`/`platform-config.service.test`/`config-probe` SEED/`admin.controller.test` 计数同步）、`/api/config` variants.ermj（含 `mahjongRules.ermj` 12 字段 + `claimWindowMs`）、`games.mahjong.supportedPlayerCounts` 收窄（关 `[4]`/开 `[2,4]`）；**配置读写往返集成测试**（admin PUT 4 键 → 存储规范化完整配置 → `/api/config`/`config-cache` 双形态解析成功 → 建房/开局读取 12 字段）；客户端配置归一化 |
| user-service | `invalidMahjongReason` ermj 2 座/34 位/筒条位 0/座位范围去重/winnerSeats/variant 冲突/错配拒绝；`persistMahjong` `player_count=2`；`toMahjongDto` `playerCount=2`（兼容旧 4 人行）；`variant=ermj` 查询；4 座↔2 座互逆混入用例 |
| admin | `verify:admin`、`verify:admin-config-tabs`、`verify:admin-mahjong-subtabs`、`verify:admin-ermj-rules` 等全部通过（计数/IA/notes/结构化表单 13 控件 3 子页签/导航/探针；源码闸确认 ermj 规则编辑不存在 JSON textarea 编辑器；`claimWindowMs` 控件保留非 5000 值）；协议门禁 `admin-ermj-rules-form.gate.test.ts`（字段/默认/范围与 `parseMahjongRules` 等价、`legacyTop` 中性旧字段、默认往返） |
| client | gameModes/theme/icon；人数解析 2 且隐藏选择器、麻将不回落 3；匹配/建房/进房/匹配回包载荷；**ermj 好友房表单**（渲染/初值/重置/提交 `ermjRules`/客户端范围校验/不渲染成都推倒胡表单/不发送通用 `mahjongRules`/建房回包人数 2/手动房号 `resolveJoinPlayerCount` 兜底 2/`filterRoomsByVariant` 放行 `ermjRules` 房）；按钮显隐：`allowChi=false` 无吃按钮、`allowDiscardWin=false` 无点炮胡按钮、过水锁/门槛下无胡按钮（由服务端 `claimsForMe` 派生）；2 人布局几何单测 + `MahjongBoard2P` 快照（无左右槽/无 `%4`）；结算 2 行/错峰/标题/单位/rulesPreset/**`endText`（胡牌/流局）**/`fanText`；历史筛选/标签/**不显示未定缺**；规则弹窗（view 完整配置 + 房间 `ermjRules` 4 键快照两形态）；`useClientConfig` 坏 `ermj` 形状剔除回落；4 人既有快照回归；`vue-tsc` |
| 文档/conformance | doc-sync 新文档锚点与计数；`slice-43` 判据；`pnpm test`/`lint` 全量 |

## 7. 风险与缓解

| # | 风险 | 缓解 |
|---|---|---|
| R1 | 52 番种判定/不计关系写错（最大新代码） | 逐番种正反例 + 固定牌墙 golden + 独立 oracle 对拍 + 规则文档逐项列出不计关系并由测试锁（doc-sync/表驱动用例） |
| R2 | `playerCount: 2\|4` 放宽导致 2 座数据泄入 4 人路径（或反之） | 单一 `mahjongPlayerCountOfVariant` 校验在所有入站/出站/记录/开局闸使用；互逆错配用例（ermj+4、xzdd+2、tdh+2 等）全覆盖；现有 4 人测试/golden 不动 |
| R3 | `GAME_META` 放开 2 后，血战/推倒胡等被错误开成 2 人房 | `mahjongVariantPlayerCount` + `supportsRoomPlayerCount(…,variant)`（5 调用点）+ 每层配对校验 + 暗上线矩阵测试 |
| R4 | 旧客户端进/建 ermj 房造成占座或 4 人渲染 | 仿 ddz2 D14：服务端 `claimSeat` 前强制 `playerCount===2`；协议层缺省放行交服务层 12012；新客户端全入口带 `playerCount:2`；`/api/config` 人数能力表随 `ermj.enabled` 收窄 |
| R5 | 客户端四座硬编码遗漏 | 独立 `MahjongBoard2P.vue` + `mahjong-layout-2p.ts` 与 4 人 Board 零耦合；`table.vue` 按 playerCount 分流；D15 逐点列 gate；快照 + 源码闸测试 |
| R6 | 机械闸计数漏同步 | D17 列全清单；每切片同提交跑对应验证；计划阶段给精确目标值 |
| R7 | 末张/海底/流局/杠边界歧义 | §4.3 单一状态 + 真值表（含 N>0），S2 逐行测试；规则文档同步 |
| R8 | 记录与 4 人风控同池（已知边界） | 首版接受并登记；暗上线期间观察阈值，必要时另开片按 variant 分桶 |
| R9 | 机器人/托管决策不终止或卡死 | 单一 `decideErmjAutoAction` + 固定优先级 golden + 性质测试（随机手牌/牌墙下总能给出合法动作） |
| R10 | `RecordMoneyDeltaRequest`/`game.finished` 缺字段导致 2 人结算校验落空 | 协议加字段 + 生产侧 (ws.gateway / settle) 必写 + 校验缺省语义测试 |
| R11 | Conformance 随机整局“结束即绿” | §5.5 明确判据：形状必断言 + 钩子确定性胡局 + 偏差登记 |
| R12 | 可配项组合爆炸/语义冲突（如门槛+海底、过水锁+抢杠、封顶+即时杠分、退杠+流局） | 全部规则读出集中于 `ermjRules`；§4.3/§4.2 显式语义；S2 配置矩阵（单开关正反 + 关键组合）测试；`parseErmjRules` 严格范围；后台结构化表单只暴露合法范围 |
| R13 | 好友房覆盖与全局默认/快照漂移（后台改默认影响进行中房间） | 照 sx D5：建房时合并校验并冻结 4 键快照进 meta，`rooms.start` 只用快照；全局改动只影响之后新建房间；测试锁“改后台默认不影响已建房间” |
| R14 | 后台结构化表单与协议规则字段漂移（字段漏配/控件范围错） | `ERMJ_RULES_FORM` 与 `ErmjRulesConfig` 字段一一对应；`verify:admin-ermj-rules` 用真实 protocol 解析做 PUT 校验与字段白名单检查，仿 tdh/sx 探针；协议门禁 `admin-ermj-rules-form.gate.test.ts` 锁等价 |
| R15 | 配置存储规范化完整对象与严格 `parseMahjongRules` 往返断裂 | 明确 `parseConfigValue`/`config-cache`/`client-config`/`rooms.start` 读规则一律走双形态 `parseMahjongRulesSnapshot`；加 admin PUT→存储→下发→开局往返集成测试；顺带核对 sx/tdh 同路径现状（如存在同类隐患登记为既有问题、另开片修复，不混入本片） |
| R16 | 可配项与结算事件/记录/客户端展示口径分叉（封顶 F'、流局退杠、抢杠无杠分） | D7/D8 定义唯一 `F_actual`/`F'` 与事件时序；S2 配置矩阵 + game-service/user-service/客户端对账测试；`pendingScoreChanges` 仅 gang 事件、refund 只在结算追加 |

## 8. 涉及文件（主要）

- 文档：`docs/games/ermj.md`（新）、`docs/games/mahjong.md`、`docs/client-protocol.md`、本 spec、实现计划。
- protocol：`mahjong/{variant,ermj-rules,rules,sx-rules,types,client-view,rule-summary,profile,tdh-rules,index}.ts`、`mahjong/admin-ermj-rules-form.gate.test.ts`（新）、`src/room-rules.ts`、`src/validate.ts`、`src/config.ts`、`src/game.ts`、`src/messages.ts`、`src/views.ts`、`src/rpc.ts`。
- shared：`mahjong/ermj/*`（新：`deck,hu,fan,score,actions,claims,session,settle,auto,index`）、`mahjong/{session,actions,claims,settle,ting}.ts`、`src/index.ts`。
- game-service：`games/mahjong/{runtime,view,record}.ts`、`game/game.service.ts`。
- room-service：`config/config-cache.service.ts`、`rooms/{rooms.service,rooms.start,rooms.controller,rooms.dto}.ts`、`match/match.service.ts`、`gateway/{message.router,ws.gateway}.ts`、`currency/settle.service.ts`。
- config-service：`migrations/1799800000000-MahjongErmjConfig.ts`（新）、`config/client-config.controller.ts`、测试/fixture。
- user-service：`rpc/record.rpc.controller.ts`、`records/records.service.ts`、`records/records.controller.ts`、测试。
- admin：`admin/app.js`、`admin/index.html`、`scripts/verify-admin-static.mjs`、`scripts/admin-config-tabs-probe.mjs`、`scripts/admin-mahjong-subtabs-probe.mjs`、`scripts/admin-ermj-rules-form-probe.mjs`（新）。
- client：`gameModes.ts`、`uni.scss`、`pages/lobby/lobby.vue`、`pages/game/game.vue`、`pages/history/history.vue`、`pages/table/table.vue`、`components/table/mahjong/MahjongBoard2P.vue`（新）、`components/MahjongSettlement.vue`、`components/GameRuleDialog.vue`、`composables/useGameSession.ts`、`composables/useClientConfig.ts`、`stores/game.ts`、`net/rest.ts`、`game/mahjong-layout-2p.ts`（新）、`game/ui-icons.json`、`static/ui/mode-ermj.png`（新）、测试。
- conformance：`tools/conformance/src/lib/mahjong-driver.ts`、`slices/slice-43-mahjong-ermj.ts`（新）、`run.ts`、`tools/conformance/package.json`、`baselines.json`。

## 9. 审查记录

### 第 1 轮设计对抗审查（2026-12-28，独立 reviewer）

结论：**需修订**。共 6 阻断 / 8 高 / 6 低。修订后逐项处置：

| 编号 | 发现摘要 | 处置 |
|---|---|---|
| **B1** | 海底/末张/流局/杠墙口径矛盾（`drawWallLeft` 与末张、最后弃牌吃碰、杠上开花叠加、`allowDiscardWin=false` 等未定） | 已修：§4.3 单一状态 `lastWallDraw` + 真值表；`drawWallLeft` 纳入配置并按 N 参数化推导末张/流局/杠闸（默认 0=摸空）；明确最后弃牌可吃碰不可杠、杠上开花与海底可叠加、抢杠不计海底、`allowDiscardWin=false` 仅禁点炮 |
| **B2** | 番种实为 **52** 项（非 51）；微乐番值与国标 4 番档差异未说明；未列番种（全带五等）未声明排除 | 已修：全文改 52 并以分档数量核验；D7/§4.1 明确“微乐调整版番值（不求人/全带幺/胡绝张/双明杠=2 番、无 4 番档）”“番表外一律不计” |
| **B3** | `chiOptions` 不存在；现有 `MahjongClaimOption` 用 `tiles` 多条候选 | 已修：删除 `chiOptions`，D12/§5.2/§6 统一为每种吃法一条 `{claim:'chi', tile, tiles:[a,b]}`，并写明吃校验（万、连续、两张在手中） |
| **B4** | `supportsRoomPlayerCount` 真实调用点为 `rooms.service.ts:410/670`、`match.service.ts:1146`、`message.router.ts:658/821`（非 `rooms.start`）；漏 `handleJoin` 会拒 WS 入 ermj 房 | 已修：D13/§5.3 列 5 个精确调用点与各自传入变体；错误码与校验顺序写明 |
| **B5** | `game.finished` 实际无 `playerCount` 字段（类型/生产/校验均无）；`room.match/join` 缺省语义与 12012 冲突 | 已修：D10/S1/S4 给 `game.finished` 麻将载荷加可选 `playerCount`（生产必写 `result.playerCount`，缺省仅非 ermj 兼容，范围按 payload）；`room.match/join` 协议仅在字段存在时校验配对、缺失交服务层 12012 |
| **B6** | 客户端 ermj 好友房/进房链断点：`isMahjongRuleFormActive` 未排除 ermj、`createdPlayerCount`/`resolveJoinPlayerCount`/`joinMatchedRoom` 只处理斗地主 2 人 | 已修：D15 逐点写明 `isMahjongRuleFormActive` 改法、ermj 专用规则表单分支与重置/提交、`createdPlayerCount`（`maxPlayers===2`）、`resolveJoinPlayerCount`（ermj 返回 2）、`joinMatchedRoom`（带 playerCount 2），并加整链测试 |
| **H1** | game-service 视图漏分派：`buildMahjongView` 的 `ting` 未认 ermj；通用暗杠候选只扫 `type<27` 会漏风/箭 | 已修：D12 明确 `buildMahjongView` ting 分派与 `claimsForMeErmj` 候选枚举 16 种牌（0..8、27..33）及风/箭用例 |
| **H2** | 协议校验范围/去重漏项；`assertClientMahjongAction` 无变体上下文，无法做 ermj 牌域校验 | 已修：D10 列全范围/去重/`declaredTing` 校验；D19② 改为“协议层只做形状校验，ermj 牌域/吃形状由 shared 权威拒绝（13001）”，带变体上下文的出站按 `wan+honor` 拒 |
| **H3** | match meta 读 / 5 段与 7 段队列解析 / `queueKeyOfTicket` 未校配对；`RecordMoneyDeltaRequest` 无 variant；user-service 校验缺口；runtime 抛裸 Error | 已修：D13 全部补配对校验与字段；D10/S1 给 `RecordMoneyDeltaRequest` 加可选 `variant` 并在发送侧带；D14 补全 user 校验项与 `?? result.playerCount`；D12 在 `startGame` 前置校验 |
| **H4** | `MahjongBoard.vue` 四座硬编码远超数组（模板/河槽/牌背/座位牌/callout/`huInfosBySeat` 等）；布局输出字段不全 | 已修：改为**独立 `MahjongBoard2P.vue`** + `mahjong-layout-2p.ts`（`table.vue` 按 `playerCount===2` 分流），4 人 Board 零改动；布局输出字段对齐模板消费项 |
| **H5** | Admin/机械闸锚点清单不全；`PdkStartFailureReason` 缺 `ermj_off`；“域 7”应为麻将组域 8（总览+7 变体域）；metrics 注释 | 已修：D17 与 §5.3 补全（187/171/152/94/56/19/域 8/叶 8/17、tabs probe 6→7、config/SEED/doc-sync 列表、metrics 标签注释、`PdkStartFailureReason`） |
| **H6** | `DEFAULT_ERMJ_RULES` 继承字段、`parseMahjongRulesSnapshot` 双形态、缺键/空覆盖语义未定 | 已修：D9 定稿字段集与各解析入口行为（缺 `ermj` 补默认、`ermj:null`/未知键拒、快照双形态、ermj 通用覆盖一律拒、专用 `ermjRules` 白名单覆盖） |
| **H7** | slice-43 判据“覆盖若干路径”不可判别、可能假绿；oracle 不保证胡局 | 已修：§5.5 给可判别判据（配置/匹配/开局形状/好友房覆盖/终局结算形状/win 与 wallEmpty 分别断言/钩子确定性胡局/记录/还原），不可用钩子时登记偏差 |
| **H8** | `/api/config` 的 `supportedPlayerCounts=[2,4]` 无条件下发与暗上线不一致 | 已修：D2/D9/§5.3 按 `ermj.enabled` 收窄（关 `[4]`，开 `[2,4]`），客户端与服务端测试同步 |
| **L1** | 路径笔误（`room-rules.ts` 位置、图标/牌面目录） | 已修 §8/§5.4 |
| **L2** | 错误文案/展示（variant 列表 7 项、history「未定缺」、rulesPreset 中文） | 已修 D14/D15 |
| **L3** | metrics variant 标签注释 | 已修 D13/D17 |
| **L4** | 客户端 `resolveActivePlayerCounts` 回落 `[3]` 会使麻将算成 3 人 | 已修 D15/§5.4（麻将失败返回空数组，不回落 3） |
| **L5** | 番种图标多数无素材 | 已修 §1.2/§5.4：文字回落，不做新图标 |
| **L6** | `loadSession` 未校人数；非 ended record deltas 写死 4 | 已修 D12 |

### 第 2 轮增量设计对抗审查（2026-12-28，用户裁决后，独立 reviewer）

结论：**需修订**。共 7 阻断 / 10 高 / 10 低。修订后逐项处置：

| 编号 | 发现摘要 | 处置 |
|---|---|---|
| **B1** | `lastWallDraw.tile` 对象引用 `===` 跨 Redis 序列化必失效 | 已修：§4.3/D6/§5.2 明确牌张按 `s/r` 值相等（`tile.s===t.s && tile.r===t.r`）、`lastWallDraw` 存值、旧会话缺省 `null`/clone 原样复制；加序列化前后测试 |
| **B2** | `fanCap` 封顶未统一到 `events.hu`/`huInfos`/`huHistory`/`record`/`claimsForMe[].fan`/`maxFan` | 已修：D7/D8/§4.1 定义 `F_actual` 与唯一计分番 `F'=fanCap>0?min(F_actual,fanCap):F_actual`，全部计分/事件/记录/展示取 `F'`，items 不截断，`minFanToHu` 只判 `F_actual`，`ermjTingResult.maxFan` 按 `fanCap` 截断；加对账测试 |
| **B3** | D8 `events` 形状缺 `refund`/流局分支；§5.5 `wallEmpty` 判据与 `gangPayEnabled` 矛盾 | 已修：D8 改为 `events=[...gang?, ...refund?, hu?]` 并按配置分支写清 `scoreChanges`/`events`/`fanDetails`/`revealedHands`；§5.5 终局判据按配置分支断言并先恢复默认配置 |
| **B4** | 全局规则存储为规范化完整配置，严格 `parseMahjongRules` 再读会失败（往返断裂） | 已修：D9/§5.1/§5.3 明确 `parseConfigValue`/`config-cache`/`client-config`/`rooms.start` 读规则一律走双形态 `parseMahjongRulesSnapshot`；加 admin PUT→存储→`/api/config`→建房/开局往返集成测试；sx/tdh 同类现状作为既有风险核对（R15） |
| **B5** | `RecordMoneyDeltaRequest.variant` 在 `pushMoneyDelta`/outbox/重放链路缺失 | 已修：D13/§5.3 点名 `settle.service.ts` 四点（`pushMoneyDelta` 参数/`record.moneyDelta` 请求/`RecordMoneyOutboxEntry` 落箱/`resendRecordMoneyOutboxEntry` 透传）与 `validateRecordMoneyDelta` 缺省语义 |
| **B6** | 抢杠/杠分事件时序、抢杠是否退分、`gangScores=0`、`refundGangOnDraw && !gangPayEnabled` 未定 | 已修：D5/D8/§4.2 明确补杠仅在 rob 无胡成立时记 `gang`；抢杠成功无 gang 无 refund；直杠在 claims 选定后、暗杠执行时；`gangPayEnabled=false` 或对应值 0 无事件；退杠仅 `gangPayEnabled && wallEmpty && refundGangOnDraw` 时逐条 `refund(drawRefund)`、只在结算追加不写回 `scoreEvents`、`pendingScoreChanges` 只投影 gang |
| **B7** | 好友房 meta 接线漏点 + 14 字段硬断言；旧房兼容风险 | 已修：D13/§5.3 列出 7 处接线（`META_FIELDS`/`OPTIONAL_META_FIELDS`、`writeMeta`、`readMeta`（非 ermj 非空拒/ermj 拒 `mahjongRules`）、`toRoomInfo`、两份 `RoomMeta`/`RoomInfo`、`setErmjRulesSnapshot`、create meta 条件），并更新 `rooms-meta.test`/`slice-07.2` 14→15 字段 |
| **H1** | `passHuLock` 状态字段/触发/解锁/清理点、超时语义未定；2 人弃牌过水无可观测效果 | 已修：D5/§4.2 定义 `ermjPassHuLocked`（`MahjongPlayer` 可选，默认 false，序列化/clone）、按“不考虑锁”计算候选才上锁、摸牌步骤最先解锁、重复过不清除、超时/托管走 `decideErmjAutoAction` 能胡自动胡；测试以抢杠窗口场景为主 |
| **H2** | `minFanToHu`/`fanCap` 范围与最低番事实；`maxFan` 是否封顶 | 已修：`minFanToHu` 0..200（注明最低 6 番，1..5 等价 0）、`fanCap` 0..999；`maxFan` 按 `fanCap` 截断；测试 0/6/88/200/201 |
| **H3** | `wallCount` 口径、N>0 真值表不全、规则 3/5 论证 | 已修：§4.3 明确 `wallCount=session.wall.length`（含留墩 N）；补 N=2 的末张自摸/点炮/被吃碰/`allowDiscardWin=false`/杠后补末张行；删去不可达的“被用于杠”，修正抢杠不计海底论证；注明 0..32 范围与 37 张牌墙实践建议 |
| **H4** | 杠分/退杠零和细节与服务兼容 | 已修：D8 明确多条 gang 逐条 refund、`ref`/`fromSeat`/`toSeats` 形状、`refundGangOnDraw && !gangPayEnabled` 无事件、`gangScores=0` 无事件、流局保留 gang 时非零零和；`pendingScoreChanges` 只投影 gang |
| **H5** | 匹配房快照策略与 sx 不一致；(R13) 矛盾；DTO `@IsObject` 会绕开 10001；WS `handleJoin` 闸/meta 探测遗漏 | 已修：§2.1/D13/D16 改为**所有 ermj 房建房冻结 `ermjRules` 快照**（非 practice=当时全局默认）；`rooms.start` 仅 fallback 回填；DTO 用 `@IsOptional() @Allow()`；补 REST/WS join 占座前闸、`create` meta variant 条件、`handleMatch` 探测配对校验 |
| **H6** | 后台表单缺 `claimWindowMs` 控件/保留；缺协议门禁测试与静态闸具体锚点；`rulesKey` 命名风险 | 已修：表单 13 控件（含 `claimWindowMs` 1000..60000）并可保留非 5000 值；新增 `admin-ermj-rules-form.gate.test.ts` 与 `scripts/admin-ermj-rules-form-probe.mjs`；D17/§5.3 列全静态闸/探针锚点；编辑器参数名用 `key` |
| **H7** | 客户端漏点：结算 `endText`/`rulesSummary`/`fanText`、历史「未定缺」、规则弹窗两形态、`useClientConfig` 校验、`filterRoomsByVariant`、手动房号兜底、watcher | 已修：D15/§5.4 逐项补锚点与行为（含 `useClientConfig` 坏形状剔除回落、客户端范围校验） |
| **H8** | 协议事件/座位校验漏 `refund.toSeats[].seat`/`seq/ref`；`assertMahjongSettlement` 事件校验缺；`game.finished` endReason；meld 校验 | 已修：D10 补 `refund.toSeats[].seat`/`seq/ref` 正整数、事件最小形状/座位校验、`game.finished` ermj 仅 `win\|wallEmpty`、`assertMahjongMeldView` 按 kind 张数/吃万连续顺子校验 |
| **H9** | 测试/机械闸遗漏（slice-07.2、rooms-meta、SEED、探针标题、conformance 驱动/判据、配置矩阵场景） | 已修：D17/§5.5/§6 补全（slice-07.2 14→15、driver 重连/chi oracle、先恢复默认再判 win、`fan≥6`、配置矩阵增抢杠窗口过水/无杠分/值 0/退杠组合/门槛封顶组合） |
| **H10** | 连七对误限 1–7 万；胡绝张是否含当前待响应弃牌 | 已修：D6/§4.1/§5.2 明确连七对 1–7 / 2–8 / 3–9 万均可；胡绝张明示牌统计不含当前待响应弃牌本身 |
| **L1** | 规则 3 不可达项、规则 5 论证 | 已修（同 H3） |
| **L2** | `DEFAULT_ERMJ_RULES` 残留非中性旧字段风险 | 已修：D9 要求与 `DEFAULT_SHANXI_RULES` 同字段集中性值逐字段对齐（不直接 spread 成都默认），admin gate `legacyTop` 对齐 |
| **L3** | 11 键清单括号缺 levels | 已修：D9 将 `game.levels.mahjong.ermj` 纳入清单并标注“共 11” |
| **L4** | `minFanToHu` 范围/最低番说明 | 已修（同 H2） |
| **L5** | `putConfigKey(rulesKey` 恰 6 处断言风险 | 已修：D17/§5.3 要求新编辑器参数名 `key` |
| **L6** | `MAHJONG_RULES_CLIENT_KEYS` 不含 `ermj` 属预期；快照抽 4 键不透传未知顶层键 | 已修：D9/§5.1 注明 |
| **L7** | `RoomInfo` 两份类型与注释 | 已修：D10/D13 注明 protocol 与 room-service 内部两份同步、`toRoomInfo` 仅 ermj 输出 |
| **L8** | conformance oracle chi 需显式带 `tiles` | 已修：§5.5 驱动要求 |
| **L9** | 客户端变体标签编译期抓 + 展示增强 | 已修：D14/D15 覆盖主要文案锚点 |
| **L10** | 客户端按钮显隐测试（`allowChi=false` 等） | 已修：§6 client 测试判据补按钮显隐断言 |

## 10. 待用户确认的默认裁决

用户已裁决：可配置化（§2.1 12 字段 + 顶层 `claimWindowMs`）、后台结构化表单（§5.3，13 控件 3 子页签）、好友房规则覆盖（D16 照山西模式）。仍需确认的仅剩 §2.2 固定规则（番表/海底定义/抢杠仅补杠/单局随机庄/胡绝张定义/全入口暗上线与人数能力收窄）与 §2.1 各字段默认值；用户批准本 spec 即视为确认。
