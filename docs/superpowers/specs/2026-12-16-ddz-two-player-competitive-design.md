# 斗地主 2 人局（竞技版 · 21 张让牌）设计 spec

> 日期：2026-12-16。版本：v1.1（含设计对抗审查修订）。分支：`dev`（小步提交）。
> 依据：用户裁决（2026-12-16）：
> 1. 作为 `gameType='doudizhu'` 的 `playerCount=2` 变体（不新增 `GameType`）；
> 2. 规则采用竞技版 **21 张腾讯新版**（54 张、每人 21 张 + 3 张暗置地主牌 + 9 张废牌、最多 5 轮抢地主、让牌机制）；
> 3. v1 开放 **免费场/好友房 + 金币场**；**不做机器人补位、不做 2 人记牌器**；
> 4. 对局记录/统计/风控 **独立建表彻底隔离**（不混入 3 人斗地主记录表）。
>
> 流程权威：`docs/dev-process.md`。规则真源：`docs/games/doudizhu.md`（本 spec 增补二人竞技版）。

## 1. 背景与现状

- 平台已有 3 人斗地主（`shared/ddz`、`game-service/games/ddz`、`view.builder`、`game_records*`）与 2/3/4 人跑得快（已参数化）先例。
- 3 人斗地主在规则状态机、协议视图（`PlayerView` 三元组）、结算、记录表、风控 SQL、机器人（DouZero）全部写死 3 人；直接放宽 `GAME_META.doudizhu.supportedPlayerCounts` 会在多处产出错误行为。
- 竞技版规则与标准 3 人局差异大（牌数、叫抢、胜负条件、1v1 分差），必须独立规则模块 + 独立视图/记录。

## 2. 范围

### 2.1 做

| 层 | 内容 |
|---|---|
| 规则真源 | `docs/games/doudizhu.md` 增补「二人斗地主（竞技版）」章节 |
| 纯规则 | 新增 `packages/shared/src/ddz2/`（发牌/抢地主/出牌/胜负/结算/超时自动）；唯一命名避免 barrel 冲突 |
| 协议 | `GAME_META.doudizhu.supportedPlayerCounts=[2,3]`；新增 `Ddz2PlayerView`（`gameType:'doudizhu'`, `playerCount:2` 必填）与校验；`room.join` 可选 `playerCount`；`RecordWriteRequest` 增加 `deadCards/letCount/grabCount`；配置键 125→126；`capabilitiesFor(gameType, playerCount)` 能力单一真源 |
| 配置/后台 | `game.doudizhu.twoPlayerEnabled`（默认 false）迁移/派生/后台开关/机械计数 |
| room-service | 人数闸、2 人匹配队列键隔离、禁机器人补位、禁记牌器、REST+WS 旧客户端入房拦截（占座前）、手房缺人不补 bot 不误开、记录信封/结算透传 |
| game-service | `Ddz2Runtime` + registry 按 `(gameType, playerCount)` 分派；视图/记录/自动动作/结算 |
| user-service | 独立两表（记录+玩家）+ 迁移 + `record.write`/`record.moneyDelta` 分支 + `records/mine?playerCount=2` 查询 + 清理 |
| 客户端 | 人数选择器自动生效；REST/WS 进房带容量人数；`DdzBoard` 2 人布局 + 让牌信息；结算/历史筛选；规则文案；2 人关闭记牌器（不显示购买入口） |
| 门禁 | 单测/集成测试；conformance 2 人场景/驱动；真浏览器 e2e 视环境；文档计数同步 |

### 2.2 不做（YAGNI）与已登记边界

- 不新增 `GameType`，不改 `GAME_TYPES`；不新增 WS 动作消息（复用 `game.bid/play/pass`）。
- 2 人不做机器人补位（匹配只等真人；房间不补机器人；DouZero 不参与）。
- 2 人关闭记牌器（不派发权益、不扣费、客户端不出入口/不请求状态）；不做 2 人语音新 cue；不做明牌/加倍/让先/认输等扩展规则。
- 2 人复用斗地主档位/底分/台费/抽水/场次开关配置；**不新增 2 人专属经济键/风控键**。
- **已登记边界**：2 人记录独立表，不进入 3 人风控扫描（同设备/胜率/资金扫描）、管理员风控统计、C2 记录↔资金对账、admin 玩家近期对局；资金 outbox 与 `money_delta` 回写仍完备。后续另开片扩展。
- 不改 3 人斗地主任何规则/视图/记录/风控行为；不改跑得快/麻将。

## 3. 决策表

| # | 决策 | 依据/后果 |
|---|---|---|
| D1 | `gameType='doudizhu'`, `playerCount=2`；`GAME_META.doudizhu.supportedPlayerCounts=[2,3]`、default 3 | 用户裁决；protocol/RPC/room 共用能力表自动跟随 |
| D2 | 新开关键 `game.doudizhu.twoPlayerEnabled`（严格 boolean，默认 false）；`/api/config` 派生 `[2?,3]`；`supportsRoomPlayerCount` 对 ddz 2 读此键（3 恒真） | 照跑得快 2 人先例；暗上线默认关 |
| D3 | 牌堆 54 张；发 21/21 + 3 地主牌 + 9 废牌（42+3+9=54）；地主确定时 3 地主牌并入地主手牌（24 张）；叫抢阶段 `bottomCards=null`、`deadCards=null`；**2026-12-17 用户裁决修订：地主确定后（playing/ended）公开 `bottomCards` 3 张（与三人版一致），`deadCards` 仍仅 ended 后公开 9 张** | 腾讯新版竞技规则；`landlordCards` 仍为内部字段不出站 |
| D4 | 抢地主：随机起始座位，双方轮流「抢/不抢」；每次「抢」`candidate=自己`、`grabCount+1`、`letCount=grabCount`、`bidMultiplier=1+grabCount`；`grabCount=5` 立即定地主；候选人存在时对手「不抢」⇒ 候选人当地主；无人抢时双方各决策一次后流局重发（重新洗牌，起始座位重摇，`grabCount/letCount/bidMultiplier/decisions/landlordCandidate` 归零，`redealCount` 跨轮累计），第 3 次流局随机指定地主（`letCount=0`,`bidMultiplier=1`） | 官方公告「最多 5 轮，每抢 1 次让牌数 +1（抢×4=4、抢×5=5）」；超时抢=不抢；`decisions` 最多 6 条 |
| D5 | 2 人叫抢决策 `kind='rob'`（按钮文案「抢地主/不抢」）；`decisions[].kind='rob'` | 无单独「叫地主」阶段 |
| D6 | 牌型/比较完全沿用标准 14 种（复用 `rule.ts`）；地主先出；不能首出过牌；对手过牌即结束一墩（`lastPlayedHand=null`、`currentPlayer=lastPlayerIdx`、`consecutivePasses=0`），最后出牌者重新领出 | 经典规则不变 |
| D7 | 胜负：地主手牌为空 ⇒ 地主胜；农民已出牌数 `21 - hand.length >= 21 - letCount`（即剩余 ≤ `letCount`）⇒ 农民立即胜；每次出牌后立即判定；`playing` 时农民剩余 ≤ letCount 必须已 ended（不变式） | 官方公告「农民出牌数 ≥ 21 - 让牌数」 |
| D8 | 春天：地主胜且农民一手未出（`farmerPlays=0`）；反春：农民胜且地主恰出过 1 手（`landlordPlays=1`）；炸弹/王炸各 ×2；`multiplier = bidMultiplier × 2^bombCount × spring` | 沿用 3 人倍数框架 |
| D9 | 1v1 零和：`unitScore = baseScore × multiplier`；地主胜 `landlord=+unit, farmer=-unit`；农民胜相反；`DdzSettlementResult` 复用九键形状，`farmerSeats` 长度 1、恰为非地主座 | 修复现有 3 人 ×2 公式对 1 农民的不守恒 |
| D10 | 2 人视图使用独立 `Ddz2PlayerView`：`gameType: 'doudizhu'`（**必填**）、`playerCount: 2`（必填）、变长 `cardCounts/trustees` 长度 2、`bottomCards/deadCards: null|Card[]`、`bidPhase{currentBidder,bidMultiplier,letCount,grabCount,landlordCandidate,kind:'rob',decisions,redealCount}`、`recentActions`（窗口 2）。校验器按 `gameType==='doudizhu' && playerCount===2` 分派；校验座位范围 0..1、决策 ≤6 且 kind='rob'、手牌数自洽、`bottomCards` 叫抢阶段为 null / 地主确定后（playing/ended）为 3 张、`deadCards` 仅 ended 后可非 null（2026-12-17 修订）；`landlordCards` 入 `FORBIDDEN_OUTBOUND_KEYS` | 不改 3 人 `PlayerView` 三元组类型与校验 |
| D11 | 纯规则独立 `shared/src/ddz2/`，导出名全部带 `Ddz2` 前缀（`createDdz2Session/dealDdz2Cards/handleDdz2Bid/handleDdz2PlayCards/handleDdz2Pass/handleDdz2PlayTimeout/checkDdz2WinCondition/assertDdz2PlayInvariants/settleDdz2Game/decideDdz2AutoAction/projectDdz2RecentActions`、`Ddz2Session` 等），**不复用同名导出**，避免 barrel `export *` 冲突；`GameState` 从 `ddz/types` 复用不重导。`Ddz2Runtime` 独立；`GameRegistry` 支持 `register(runtime, { playerCounts?: readonly number[] })`，不传 = 通配；`get(gameType, playerCount?)` 精确优先、无 count 且存在通配回退通配，否则多人数精确匹配时抛错；`has/list` 按 gameType 去重；`DdzRuntime` 显式只注册 `[3]`、`Ddz2Runtime` 只注册 `[2]`、pdk/mahjong 通配 | 3 人 `shared/ddz` 与 `DdzRuntime` 零改动；registry 旧调用兼容 |
| D12 | 2 人能力位：protocol 新增 `capabilitiesFor(gameType, playerCount): GameCapabilities`；`doudizhu+2` 返回 `{...GAME_META.doudizhu.capabilities, bots:false, cardCounter:false}`，其余返回 `GAME_META[gameType].capabilities`。所有消费点（rooms.start 补 bot/记牌器、匹配 bot 路径、客户端 game.vue 购买入口/状态拉取、table.vue/usePlayedCards/DdzBoard 记牌器）改用此单一真源或等效 `playerCount!==2` 判断 | 用户裁决；DouZero 与整副 54 张记牌器不适用；避免各点漏改 |
| D13 | 2 人记录独立两表 `game_records_ddz2p` / `game_record_players_ddz2p`；全链携带 `playerCount:2, gameType:'doudizhu', deadCards, letCount, grabCount`（`DdzRecordEnvelope` 两处副本、`RecordWriteRequest`、user-service 校验/持久化/DTO）；`GET /api/records/mine?gameType=doudizhu&playerCount=2` 返回 `Ddz2Record`；缺 `playerCount` 仍查 3 人表；非法组合 10001 | 用户裁决；旧查询/旧客户端零破坏 |
| D14 | 旧客户端门控（**占座前拦截**）：`room.join` WS 载荷与 REST `JoinRoomDto` 均新增可选 `playerCount`（容量，= `room.maxPlayers`）；新客户端 ddz2 房同时带 `playerCount:2`；服务端 REST `RoomsService.join` 在 `claimSeat` 前、WS `handleJoin` 在登记/入座前，对 `doudizhu+2` 房无条件要求 `playerCount===2`（不仅限未在座），否则 `12012` 不占座；新客户端手动进房从房间列表/刷新或建房回包取 `maxPlayers`，匹配路径从 `room.matched.playerCount` 取；`RoomInfo.playerCount` 是已占座数、`room.matched/room.join.playerCount` 是容量——文档与测试钉死 | 防旧客户端占座/按 3 人渲染 |
| D15 | `matchQueueKey`：ddz 2 人用新 5 段键 `match:queue:{mode}:doudizhu:2:{baseScore}:{region}`；ddz 3 人保持旧 3 段键与解析；ddz2 强制走 `processQueueNoBots`（只凑 2 真人，不问机器人门禁）；手动房 autostart 仅满座才开；`rooms.start` 对 ddz2 跳过 bot 补位/恢复/记牌器，按 strict 开局失败路径处理（不写 playing 无会话状态） | 复用既有 5 段解析；旧票零迁移；防 1 真人房误开 |
| D16 | 2 人结算复用 `DdzSettlementResult` 九键形状；在 room-service `settlementShapeProblem` 按 `seatNumbers` 强制校验 `farmerSeats` 恰为 `seatNumbers \ {landlordSeat}`（升序、无重复、2 人长度 1）、守恒且 1v1 `landlordScoreChange === -farmerScoreChange`；`ws.gateway`/user-service 记录校验同样按 2 人规则校验；`game.finished` ddz2 复用 `{winner}` 分支 | 堵住 3 人形状结算混入 2 人房导致账实不符 |
| D17 | 2 人规则文档增补为 `docs/games/doudizhu.md` v1.4（与 3 人同文档分节，单规则源）；后台把 `game.doudizhu.twoPlayerEnabled` 放入现有「场次开关」页签（不加第 7 页签） | 便于测试锁定；减少 admin 探针/页签同名风险 |
| D18 | `game.doudizhu.twoPlayerEnabled` 默认 false；关闭时新匹配/建房/入房 waiting 房 12012，在队票 `processQueue` 整桶 `failMatch`(12007) | 照跑得快 D14 |
| D19 | `rooms.start`/`rooms.autostart`：ddz2 手动房 `shouldStart` 仅 `players.length >= maxPlayers`；`fillBots` 直接返回现有真人座位（不 acquire/recover bot、不写 bot 绑定）；ddz2 与 pdk/mahjong 同走 strict 开局失败处理（failPdkStart/retryable 或 fatal），成功后 `onSeats` 后置清理票 | 防 1 真人过死线误开/机器人开局 |

## 4. 规则口径（二人竞技版）

1. **牌与发牌**：54 张（3–A、2、大小王，不分花色）；`dealDdz2Cards(session, random)` 用注入随机源洗牌（默认 `Math.random`，值域 `[0,1)`）；前 3 张 `landlordCards`、次 9 张 `deadCards`、其余 42 张各 21 张给座位 0/1；手牌按 `compareCards` 排序；`initialHands` 为 21×2 冻结副本；流局重发重新洗牌并覆盖 `initialHands`。
2. **抢地主**：随机起始座位；轮流出「抢」或「不抢」。
   - 「抢」：自己成为地主候选，`grabCount += 1`，`letCount = grabCount`，`bidMultiplier = 1 + grabCount`；若 `grabCount === 5` 立即结束，否则轮到对手。
   - 「不抢」：若已有候选 ⇒ 候选人为地主，结束；若无候选且双方均已不抢 ⇒ 流局重发（第 3 次流局随机指定地主，`letCount=0`，`bidMultiplier=1`）；否则轮到对手。
   - 流局重置：`landlordCandidate=-1, grabCount=0, letCount=0, bidMultiplier=1, decisions=[]`，`currentBidder=Math.floor(random()*2)`，`redealCount` 累计；第 3 次流局随机地主后确认候选并清理 `decisions` 保留新轮。
   - 超时/托管：视为「不抢」。
   - 定地主时：地主手牌并入 3 张地主牌排序至 24 张；`state='playing'`；`currentPlayer=地主座位`；`lastPlayedHand=null`；`lastPlayerIdx=-1`；`actionLog=[]`。
3. **出牌**：地主先出；轮流出牌，必须同牌型/同长度且更大，或炸弹/王炸压；牌型与比较复用 `packages/shared/src/rule`。
   - 过牌：仅当上家有出牌（`lastPlayedHand !== null`）且不是自己；过牌后一墩立即结束，`lastPlayedHand=null`，`currentPlayer=lastPlayerIdx`，`consecutivePasses=0`。
   - 领出不能过牌。
   - 不变式：`lastPlayedHand !== null` ⇒ `currentPlayer !== lastPlayerIdx`；`currentPlayer ∈ {0,1}`；`lastPlayedHand===null` ⇒ `consecutivePasses===0`。（胜负终局由 `finishTransition` 在同一次转移内置 `ended`，不在 play 不变式中提前断言，与 3 人实现一致。）
4. **胜负**：
   - 地主手牌为 0 ⇒ 地主胜；
   - 农民剩余手牌 ≤ `letCount`（即已出牌数 ≥ `21 - letCount`）⇒ 农民胜；
   - 每次成功出牌后立即判定；终局状态 `ended`，停止计时器。
5. **计分**：
   - `multiplier = bidMultiplier × 2^bombCount × springMultiplier`；
   - `unitScore = baseScore × multiplier`；
   - 1v1：地主胜 `landlord=+unitScore, farmer=-unitScore`；农民胜 `landlord=-unitScore, farmer=+unitScore`；
   - 春天：地主胜且 `farmerPlays===0`（×2）；反春：农民胜且 `landlordPlays===1`（×2）；
   - `settleDdz2Game` 校验未结束/无地主/baseScore 非正整数抛错（文案匹配既有 `rule-error.mapping`）。
6. **可见性**：叫抢阶段 `bottomCards=null`、`deadCards=null`；地主确定后（`playing` / `ended`）`bottomCards` 为 3 张地主牌（与三人版一致，2026-12-17 修订）；`ended` 后 `deadCards` 为 9 张废牌（双方可见）；自己的手牌明文，对手只给 `cardCounts`；`landlordCards/deadCards/initialHands/actionLog` 内部字段不出站。
7. **超时/托管自动动作**：叫抢=不抢；出牌跟牌=最小可压（同牌型同长度最小，其次最小炸弹，其次王炸），无则过牌；首出=最小单张；与 3 人同一决策入口 `decideDdz2AutoAction`。
8. **自动/托管/机器人**：2 人不驱动机器人（无 bot 座位）；超时/托管经 `Ddz2Runtime.onTimeout/autoAction`；`buildRobotInput` 显式抛错（不可达）。

## 5. 实现设计

### 5.1 纯规则 `packages/shared/src/ddz2/`

- `types.ts`：`Ddz2Session`（`gameType:'doudizhu'`, `playerCount:2`, `players[2]`, `landlordCards`, `deadCards`, `bidPhase{currentBidder,landlordCandidate,grabCount,letCount,bidMultiplier,redealCount,decisions}`, `playPhase{bombCount,landlordPlays,farmerPlays,consecutivePasses}`, `initialHands?`, `winner?`, 治理字段同 3 人）与 `Ddz2GameState`？——直接 `import { GameState } from '../ddz/types'` 复用（不重导，barrel 已有）。
- `game.ts`：`createDdz2Session(roomCode, playerIds, random, baseScore)`（校验精确 2 人）、`dealDdz2Cards(session, random)`、`compareCards` 复用 `../ddz/game` 不重导。
- `bid.ts`：`handleDdz2Bid(session, playerId, grab, random)`、`finalizeDdz2Bidding`、`resetDdz2Bidding`、`ddz2BidKindOf`（恒 `'rob'`）。
- `play.ts`：`handleDdz2PlayCards`、`handleDdz2Pass`、`handleDdz2PlayTimeout`、`checkDdz2WinCondition`、`assertDdz2PlayInvariants`；复用 `parseHand/canBeat/HandType/findSmallestBeatingCards`；错误文案沿用既有映射关键词（`Not your turn`/`not in playing state`/`not in bidding state`/`not in hand`/`cannot beat`/`不支持的牌型`/`Cannot pass on the opening lead`/`Cannot pass when you last played`/`has no card to play`/`Game not finished`/`Invalid baseScore`/`No landlord in session`/`invariant violated`）。
- `settle.ts`：`settleDdz2Game(session): DdzSettlementResult`（九键、1 农民、±unit 零和、`farmerSeats:[farmerSeat]`）。
- `autoplay.ts`：`decideDdz2AutoAction(session, seat)` 唯一自动决策入口（超时/托管共用）。
- `recent.ts`：`projectDdz2RecentActions(session, windowSize=2)`（窗口 2、pass→`cards:null`）。
- `index.ts` 导出接入 `shared/src/index.ts`；所有导出带 `Ddz2` 前缀/唯一名。
- 单测：`game.test.ts`（发牌 21/3/9/不重叠/排序/random 注入/流局快照）、`bid.test.ts`（抢/不抢全组合、5 次上限、流局重发/3 次随机地主、倍数/让牌数/决策 kind、超时=不抢）、`play.test.ts`（轮转/一次过牌成墩/领出不可过/赢条件含提前胜与 let=0/invariants/超时动作/炸弹计数）、`settle.test.ts`（1v1 零和/春天/反春/倍数/baseScore 守卫/守恒）、`autoplay.test.ts`、`recent.test.ts`。

### 5.2 协议 `packages/protocol`

- `game.ts`：`GAME_META.doudizhu.supportedPlayerCounts: [2, 3]`（default 3）；新增 `capabilitiesFor(gameType, playerCount)`（ddz+2 覆写 `bots:false, cardCounter:false`）。
- `config.ts`：在 `game.doudizhu.enabled` 后插入 `game.doudizhu.twoPlayerEnabled`（严格 boolean，默认 false，入 `GAME_BOOLEAN_KEYS`，不进入 `CLIENT_CONFIG_KEYS` 键名）；精确键数组 125→126、`toHaveLength` 同步。
- `views.ts`：新增 `Ddz2PlayerView`：`gameType: 'doudizhu'`、`playerCount: 2`、`state`、`seat`、`hand: Card[]`、`cardCounts: number[]`、`trustees: boolean[]`、`baseScore`、`roomCode`、`version`、`currentPlayer`、`landlordSeat`、`bottomCards: Card[]|null`、`deadCards: Card[]|null`、`bidPhase{currentBidder, bidMultiplier, letCount, grabCount, landlordCandidate, kind:'rob', decisions, redealCount}`、`playPhase{bombCount}`、`recentActions`、`turnDeadlineAt`、`winner?`；`GameView` 联合加入 `Ddz2PlayerView`；`resolveGameType` 仍返回 `doudizhu`。
- `validate.ts`：新增 `assertDdz2PlayerView`（`gameType==='doudizhu'` 且 `playerCount===2` 必填；数组长度 2；seat/currentPlayer/landlordSeat/currentBidder/landlordCandidate 0..1 或 -1；`letCount/grabCount/redealCount` 非负整数且 `grabCount<=5`、`letCount<=grabCount`；`decisions` 数组 ≤6，seat 0..1、kind 必须 `'rob'`、grab boolean；手牌长度==cardCounts[seat]；`bottomCards` 叫抢/init 为 null、playing/ended 为 3 张，`deadCards` 仅 ended 后 9 张；playing/ended 的 `landlordSeat` 必须 0..1（2026-12-17 修订））；`assertGameView` 在 `gameType==='doudizhu' && playerCount===2` 分派 `assertDdz2PlayerView`（`gameType` 缺失仍走 3 人 `assertPlayerView`，保持旧服务端兼容）；`FORBIDDEN_OUTBOUND_KEYS` 加 `landlordCards`；`room.join` 校验 `playerCount` 可选（`assertOptionalPlayerCount`）；`assertDdzSettlement` 补 `farmerSeats` 整数/去重/不等地主且守恒；`validateRecordMoneyDelta` 文案更新并自动接受 ddz2。
- `messages.ts`：`room.join` payload 加 `playerCount?: number`（注释：容量，= room.maxPlayers）。
- `records.ts`：新增 `Ddz2RecordPlayer`/`Ddz2Record`（`gameType:'doudizhu'`、`playerCount:2`、`roomCode`、`mode`、`endedAt`、`baseScore`、`winner`、`landlordSeat`、`letCount`、`grabCount`、`multiplier`、`spring`、`landlordScoreChange`、`farmerScoreChange`、`mySeat`、`moneyDelta`、`bottomCards: Card[]`(3)、`deadCards: Card[]`(9)、`players[2]`，player `{seat,nickname,role,scoreChange,won,hand:Card[](21)}`）。
- `rpc.ts`：`RecordWriteRequest` 加 `deadCards?: string`（18 hex）、`letCount?: number`、`grabCount?: number`（2 人斗地主必填）；注释/类型兼容 21 张；`RecordMoneyDeltaRequest` 注释更新。
- 测试：`multi-game-contract`、`views.test.ts`、`validate` 正反例（缺 gameType、playerCount=3/缺失、数组长度、座位越界、decisions>6、kind≠rob、bottom/dead 提前出现、landlordCards 泄漏、1v1 结算 farmerSeats 长度 2 负例）、`config.test.ts`、`messages.test.ts`、`rpc.test.ts`。

### 5.3 配置/后台

- `config-service`：新迁移 `1799100000000-DdzTwoPlayerSeed.ts`（`SELECT MAX(version)` + `INSERT IGNORE` `game.doudizhu.twoPlayerEnabled=false`，down 只删本键）；`client-config.controller.ts` 派生 `games.doudizhu.supportedPlayerCounts = [...(ddzTwo ? [2] : []), 3]`；种子/探针复制数组（`config-probe.ts`、`platform-config.service.test.ts`）、`admin.controller.test.ts` 键数、`client-config.test.ts` 两态矩阵、`migration.test.ts` 新迁移用例同步。
- `admin/app.js`：`game.doudizhu.twoPlayerEnabled` 加入斗地主域「场次开关」页签（现有 rooms tab）与 `CONFIG_CONTROLS`（label「开放 2 人场」）、`CONFIG_NOTES` 说明（2 人无机器人/记牌器，关闸 12012），不新增页签；`scripts/verify-admin-static.mjs` 计数 125→126、active/IA 109→110、notes 109→110、controls 100→101、bool 52→53，并补条目断言；`scripts/admin-config-tabs-probe.mjs` 的 SNAPSHOT 加新键，断言其在场且 6 页签不变。
- 文档：`docs/design.md`、`docs/client-protocol.md`、`docs/games/doudizhu.md` 键表/计数/规则与 `room.join`、记录查询参数同步。

### 5.4 room-service

- `config-cache.service.ts`：新增 `doudizhuTwoPlayerEnabled()`（缺/非 boolean=false）；`supportsRoomPlayerCount`：先 `supportsPlayerCount`；`doudizhu && 3 → true`；`doudizhu && 2 → doudizhuTwoPlayerEnabled()`；其余 false；pdk 既有两分支保留。
- `match.service.ts`：`matchQueueKey` ddz 仅 3 人走旧 3 段键，2 人走 5 段键；解析器回归；`processQueue` 对 `doudizhu+2` 强制走 `processQueueNoBots`（不调用 `botFillEnabled` 分支/不问机器人门禁）；`processQueueNoBots` 等待上限/12007 行为测试。
- `gateway/message.router.ts` + `rooms.controller.ts` + `rooms.dto.ts` + `rooms.service.ts`：
  - `JoinRoomDto` 加 `@IsOptional() @IsInt() playerCount?: number`；`rooms.controller.ts` 透传；`RoomsService.join(code,userId,gameType,variant?,playerCount?)` 在占座（`claimSeat`）**前**校验：`roomGameType==='doudizhu' && room.maxPlayers===2` 时要求 `playerCount === 2`（且若 waiting 房读 `supportsRoomPlayerCount` 关闸 12012），否则 `12012` 不占座；已在座幂等由 claimSeat 处理，但 REST 旧客户端无 playerCount 仍拒。
  - WS `handleJoin` 对 `doudizhu && room.maxPlayers===2` 无条件要求 `payload.playerCount === 2`，在 socket.join/登记投递/清票前拒绝 `12012`；新客户端匹配/手动/重连均带 2。
  - `rooms.start.ts`：`isDdz2 = gameType==='doudizhu' && room.maxPlayers===2`；`fillBots` 对 ddz2 不补/不恢复 bot（返回现有真人座位，无空位时正常）；`GAME_META[gameType].capabilities.cardCounter` 改用 `capabilitiesFor(gameType, room.maxPlayers)`（2 人 false，不派发/不扣费）；announce/game.start/onSeats 按 strict 路径（成功 onSeats 后置；失败 failPdkStart/retryable，不写 playing）。
  - `rooms.autostart.ts`：`shouldStart` 对 ddz2 仅 `players.length >= maxPlayers` 才 true（缺人等待至 reaper）。
  - `gateway/ws.gateway.ts`：本地 `DdzRecordEnvelope` 加 `playerCount?: 2|3`、`deadCards?`、`letCount?`、`grabCount?`；`prepareRecord` 对 ddz2 分支带 `{gameType:'doudizhu', playerCount:2, deadCards, letCount, grabCount}`，shape 校验按 2 人（result 必须是 landlord/farmer 标量形状且 `farmerSeats.length===1` 等于非地主座）；`record-outbox.isValidRecordRequest` 增 ddz2 最小校验。
  - `currency/settle.service.ts`：`settlementShapeProblem`（`:216-272`）按 `seatNumbers` 校验 `farmerSeats` 集合/长度/排序、守恒、1v1 `landlordScoreChange === -farmerScoreChange`；`computeSettlement`/`gameMetaOf`/outbox/重放 `??3` 2 人路径补测试。
- 测试：闸矩阵、queue key 2/3 人 + 5 段解析、2 人票关闸 12007、ddz2 无 bot 路径、REST/WS join 门控（旧客户端 REST 不占座；WS 即使已占座也拒；新客户端带 2 通过；已在座重连新客户端带 2 通过）、autostart 缺人不误开、fillBots 不补、记牌器不派发、settle 2 人形状负例/分配零和、ws record 透传、outbox 重放。

### 5.5 game-service

- `games/registry.ts`：支持 `register(runtime, opts?: { playerCounts?: readonly number[] })`；内部 key `${gameType}:${playerCount}` 或 `${gameType}:*`；`get(gameType, playerCount?)` 精确优先 → 无 count 时通配 → 存在多个精确时抛错；`has(gameType)` 任一时 true；`list()` 去重 gameType；重复注册同 key 抛错。
- `games/ddz2/runtime.ts`：`Ddz2Runtime implements GameRuntime<Ddz2Session>`；`gameType='doudizhu'`、`meta=GAME_META.doudizhu`；`create` 校验 `playerCount===2` 且 2 players，调用 `createDdz2Session/dealDdz2Cards` 并设置 bot 字段（全 undefined）；`applyAction`/`onTimeout`/`isFinished`/`finish`/`settle`/`buildView`/`buildAllViews`/`currentActor`/`timerPhase`/`turnDuration`/`autoAction`；`buildRecord` 返回 2 人信封（`seats[].hand` 21 张=42 hex、`bottomCards` 3 张、`deadCards` 9 张、`letCount`、`grabCount`、`gameType:'doudizhu'`、`playerCount:2`），异常 catch 返回 undefined（测试形状错误路径）；`buildRobotInput` 抛显式错误。
- `games/ddz2/view.ts`：`buildDdz2PlayerView` / `buildAllDdz2Views`（仅自己手牌明文；`bottomCards` 叫抢期 null、定地主后 3 张；`deadCards` 仅 ended 后 9 张；调用 `validateOutbound`；`colorOf` 等复用）。
- `game/game.service.ts`：`AnyGameSession` 加 `Ddz2Session`；`StoredSession` 放宽 bidPhase 类型；`runtime(gameType, playerCount?)`/`runtimeFor(session)` 按人数取；`fallbackRuntime` 改为按人数选择 DdzRuntime[3]/Ddz2Runtime[2]（未知 fail-closed）；`startGame` 调 `this.runtime(gameType, playerCount)`；`loadSession` 加 ddz2 早退分支（`gameType==='doudizhu' && playerCount===2`：校验 players 2、landlordCards/deadCards/bidPhase 字段并 return，不跑 3 人 `firstCaller` 迁移），旧 ddz 缺失 playerCount 仍补 3，且迁移仅用于 3 人；治理字段归一覆盖 ddz2；`activeSessionCountByGameType` 合并 ddz2 入 doudizhu（接受，指标仍 game_type 三值，文档注明）。
- `game/game.module.ts`：注册 Ddz2Runtime 并显式 `registry.register(ddz,{playerCounts:[3]})`、`register(ddz2,{playerCounts:[2]})`、pdk/mahjong 通配。
- 测试：registry 精确/通配/冲突/旧 API；ddz2 runtime 全流程/视图隐私/记录编码/超时/托管；game.service start/action/settle/record/loadSession 2 人不被补 3/3 人回归；module 注册。

### 5.6 user-service（独立记录表）

- 新迁移 `1799200000000-Ddz2pRecords.ts`（晚于 1798900000000；检查全仓时间戳唯一）：
  - `game_records_ddz2p`：`id bigint NOT NULL AUTO_INCREMENT`、`room_code varchar(16) NOT NULL`、`game_version int NOT NULL`、`mode varchar(16) NOT NULL`、`player_count tinyint NOT NULL DEFAULT 2`、`base_score int NOT NULL`、`winner varchar(8) NOT NULL`、`landlord_seat tinyint NOT NULL`、`let_count tinyint NOT NULL`、`grab_count tinyint NOT NULL`、`multiplier int NOT NULL`、`spring varchar(16) NOT NULL`、`landlord_score_change int NOT NULL`、`farmer_score_change int NOT NULL`、`bottom_cards char(6) NOT NULL`、`dead_cards char(18) NOT NULL`、`started_at bigint NOT NULL`、`ended_at bigint NOT NULL`、`created_at timestamp DEFAULT CURRENT_TIMESTAMP`；`UNIQUE KEY uk_ddz2p_room_version (room_code, game_version)`、`KEY idx_ddz2p_ended_at (ended_at)`；`ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`。
  - `game_record_players_ddz2p`：`id bigint ...`、`record_id bigint NOT NULL`、`seat tinyint NOT NULL`、`user_id varchar(64) NULL`（与既有 players 对齐）、`is_robot tinyint(1) NOT NULL`、`robot_id varchar(64) NULL`、`nickname varchar(64) NULL`、`role varchar(8) NOT NULL`、`score_change int NOT NULL`、`won tinyint(1) NOT NULL`、`hand char(42) NOT NULL`、`money_delta int NULL`、`ended_at bigint NOT NULL`；`UNIQUE KEY uk_ddz2p_record_seat (record_id, seat)`、`KEY idx_ddz2p_user (user_id)`、`KEY idx_ddz2p_ended_at (ended_at)`、`KEY idx_ddz2p_record (record_id)`。
  - down 先删子表再删父表。
- `rpc/record.rpc.controller.ts`：
  - `invalidReason`：在 pdk/mahjong 分支前加 `isDdz2Request = (r.gameType ?? 'doudizhu') === 'doudizhu' && r.playerCount === 2`（注意 `playerCount` 缺失仍走 3 人分支）；`invalidDdz2Reason` 校验：result 非 pdk/mahjong（无 `gameType` 为 paodekuai/mahjong/has `winnerSeats` 等）、winner、landlordSeat 0..1、farmerSeats 恰 `[1-landlordSeat]`、multiplier/spring 合法、分数整数且守恒（1v1 相反数）、`seats.length===2`、座位 0..1 各一、身份规则复用、`hand.length===42`、`bottomCards.length===6`、`deadCards.length===18`、`letCount`/`grabCount` 整数范围（`0<=grabCount<=5`, `0<=letCount<=grabCount`）、startedAt/endedAt finite。
  - `persist()` 最前面按权威 `req.gameType/req.playerCount` 判断 `isDdz2` 走 `persistDdz2`（写独立两表，幂等查询 `FOR UPDATE` + `uk_ddz2p_room_version`，ended_at BIGINT 用 number 写入，`flagEndedAtMismatch` 复用适配，昵称快照复用 `loadNicknameSnapshots`，`role/won/score_change` 由 landlordSeat/winner 推导，写 let/grab/deadCards）；不落入 3 人 `if ('gameType' in result) return false` 路径。
  - `applyMoneyDelta` 加 `isDdz2` 分支（`(req.gameType ?? 'doudizhu')==='doudizhu' && req.playerCount===2` ⇒ 更新 `game_record_players_ddz2p`，存在集合∩座位，返回 matched）。
- `records/records.service.ts` + `records.controller.ts` + protocol `records.ts`：
  - controller 增加 `@Query('playerCount')`：`gameType` 校验保持；若 `playerCount !== undefined`：仅允许 `'2'` 且 `gameType` 缺省或 `'doudizhu'`，否则 400/10001；`gameType` 为 pdk/mahjong 带 `playerCount` ⇒ 10001；`playerCount=2` + ddz/缺省 → `getMyDdz2Records`；否则既有分支。
  - `getMyDdz2Records(userId, query)`：keyset 同语义但 `ended_at` 为 BIGINT ms（直接用 number 比较，`bigintMs` 读取）；返回 `Ddz2RecordsPage { items: Ddz2Record[]; nextCursor }`；DTO 显式逐键构造（21 张手牌 `decodeHand(...,21)`、`decodeCards(bottom,3)`、`decodeCards(dead,9)`，不使用 `user_id/robot_id` 等）；排序/limit/mode/date 同既有。
  - `api-gateway`：`RECORDS_QUERY_KEYS` 加 `'playerCount'`，测试同步。
- `records-cleanup.service.ts`：清理 `game_record_players_ddz2p` + `game_records_ddz2p`（BIGINT ms cutoff.getTime()，先子后父），指标并入 `doudizhu`（或新增常量标签并同步定义；按既有 GameType 标签域并入 `doudizhu` 并在日志/结果计数计入），`SAMPLED_TABLES` 加两表并更新 SQL 占位符数量与测试。
- 风控/统计/对账：按 §2.2 登记边界，不改现有 SQL/查询；文档写明 2 人不进风控/对账。
- 测试：迁移 up/down/列集/索引；RPC 校验正反例（缺 playerCount 落 3 人、手牌 42/34、seats 2/3、farmerSeats 错、分数不守恒、dead/let/grab 缺失）、持久化幂等/三表隔离/昵称快照、moneyDelta 仅命中 ddz2、outbox 重放；records 查询 2 人/3 人隔离/游标/非法参数；cleanup。

### 5.7 客户端

- `gameModes.ts`：`CLIENT_TABLE_PLAYER_COUNTS.doudizhu: [2, 3]`；斗地主 tagline/description 增加二人竞技版说明（21+3+9、抢地主最多 5 轮与让牌、胜负、计分）。
- 进房携带 `playerCount`：
  - `useGameSession.onRoomMatched` 传 `payload.playerCount ?? 3` 给 `joinMatchedRoom`；`joinMatchedRoom(roomCode, gameType, variant?, playerCount?)` 仅在 `gameType==='doudizhu' && playerCount===2` 时 payload 带 `playerCount:2`（其余保持旧键集）。
  - `net/rest.ts` `joinRoom(code, gameType?, variant?, playerCount?)`：仅 ddz2 传 `playerCount`；`game.vue` `join()` 通过 `resolveJoinPlayerCount(code, known)` 从房间列表/刷新/建房回包取 `maxPlayers`，REST join 与 WS join 同时带；`resolveJoinVariant` 旁新增同类 helper；`createAndJoin` 已知 `store.effectivePlayerCount`；手动手输未知房号刷新后找不到 ⇒ 不带，服务端 12012 兜底。`room.join` payload 类型更新。
- 类型与 store：
  - protocol 导出 `Ddz2PlayerView`；`stores/game.ts` 新增 `type DdzPlayerView = PlayerView | Ddz2PlayerView`，`ddzView/ddzBidPhase/ddzPlayPhase/landlordSeat/bottomCards/actorSeat` 窄化改为 union 安全访问；`net/session.ts`/`net/socket.ts` 中 `PlayerView` 快照 handler 类型放宽为 `GameView`/`DdzPlayerView`（检查所有 cast）。
- `DdzBoard.vue`：
  - props `view: DdzPlayerView | null`；`playerCount = view?.playerCount ?? 3`；`isTwoPlayer = playerCount === 2`；`twoSeat = (me===null?1:(me+1)%2)`；`seats` 2 人时为空/不访问右列，3 人保持原逻辑。
  - 2 人布局分支（`v-if="isTwoPlayer"`）在 `.table__mid` 内渲染 `.table__mid--two`：顶部 `.table__two-opp`（`Seat layout="horizontal"` + 绝对定位 TurnTimer）+ `.table__two-play`（对手 PlayArea/不出/叫抢回显）；中央 `scene` 与让牌提示（`让牌 {{letCount}} 张`、已抢次数/底分）置于中央或独立弱提示；不渲染左右 Seat/play-col；3 人分支 DOM/CSS 零改动。
  - `canPass = isTwoPlayer ? beatTarget !== null : (beatTarget !== null || !isLandlord)`；`firstPlayDual` 沿用推导。
  - 2 人叫抢 `bidKind` 读 `bidPhase.kind`（'rob'）；新增 computed `letCount/grabCount`（`'letCount' in bidPhase` 守卫）并在叫抢/出牌 UI 显示让牌数/目标（如「让牌 2 张」；农民剩余张数已有 cardCounts）。
  - 2 人 `cardCounterGate` 忽略（`v-if="cardCounterGate && !isTwoPlayer && !settlementRevealed"`）；`table.vue` 传 `cardCounterGate && ddzView?.playerCount !== 2`；`game.vue` 购买入口/状态拉取按 `capabilitiesFor(activeGameType, effectivePlayerCount).cardCounter` 或 `effectivePlayerCount!==2` 关闭；`usePlayedCards` 在 2 人不累积（可传 enabled 或 table.vue 条件）。
  - 定地主后（playing）2 人即展示 `bottomCards`（BottomCards 已自动，2026-12-17 修订）；ended 后展示 `deadCards`（新增小行/文本或 Hand 展示 9 张，仅 ended 且 2 人；测试覆盖字段渲染）。
  - `table.vue`：为 `ddzView` 增加人数守卫（`const n = v.playerCount ?? 3; if (CLIENT_TABLE_PLAYER_COUNTS.doudizhu.includes(n)) return;` 照 pdk 成例带 roomCode 尽力 leave、提示、reset 回大厅）；保留老服务端缺 `playerCount` 视为 3。
- `Settlement.vue`：现有 landlord + farmerSeats 行天然 1 行农民；补 2 人结算测试（2 行/金币列/春天/零和）。
- 历史页 `history.vue` + `net/rest.ts`：
  - `FetchRecordsOptions` 加 `playerCount?: 2`；`fetchMyRecords` 拼 query；新增 `fetchDdz2Records`（`gameType=doudizhu&playerCount=2`）与 `Ddz2RecordsPage`/`Ddz2Record` 类型（从 protocol 导出）。
  - `HistoryGame` 增加 `'doudizhu2p'`，下拉 label「二人斗地主」；独立 `ddz2Records`/`nextCursor` 状态与卡片模板：显示时间/模式/「2 人局」、我方角色/胜/分差/金币列、倍数/让牌数/已抢次数/春天、展开显示 2 名玩家 21 张手牌、地主牌 3 张、废牌 9 张；3 人 `doudizhu` 模板零变化；游标复用现有机制（按 filterGame 分支重置，注意 `nextCursor` 已按当前列表共用；切换时 loadFirst 重置）。
  - `rest.ts` `MyRecord` 注释保持 3 人；新增类型放 protocol。
- 测试：`player-count.test.ts` 更新（doudizhu 客户端 [2,3] 但服务端关闸时仍 [3]）；`ddz-board` 2 人结构/几何/叫抢/让牌显示/出牌/结束/3 人回归；`table-bid-ui`/`table-play-ui`/`table-settlement-ui`/`table-seat-geometry` 2 人正例与 3 人回归；`history` 2 人筛选/卡片/游标/3 人回归；`game.vue` 记牌器购买入口/进房 payload；`rest`/`useGameSession` join payload；`source-boundary` 不变量；音频/记牌器回归。

### 5.8 文档 / conformance / 门禁

- `docs/games/doudizhu.md` v1.4 增补二人竞技版全部规则口径、流局重置/起始座位/超时/可见性/配置表；`docs/design.md` 键表/键数；`docs/client-protocol.md` 键数/`room.join.playerCount`/`records/mine` 参数/Ddz2 类型。
- conformance：`tools/conformance/src/lib/ddz-driver.ts` 参数化/新增 2 人驱动；新增 `slice-40-ddz2p.ts`（管理面开关闸、2 人匹配/好友房、抢地主+让牌、提前胜/地主胜、零和结算、独立表记录与旧查询排除、关闸负对照、旧客户端 join 拒）；`slice-14-config-center.ts` `/api/config` ddz counts 两态断言；`baselines.json` 回填。
- `scripts/browser-e2e.mjs`：新增 `ddz2` 场景（开闸、两账号/调试注入、2 人牌桌结构、结算 2 行、让牌显示、记牌器不存在）；真环境不可用则登记偏差。
- 全量验证命令见 `docs/dev-process.md` §8；每任务 TDD 并提交（attribution 按 `CLAUDE.md`）。

## 6. 错误处理与边界

| 场景 | 行为 |
|---|---|
| 2 人闸关闭（`twoPlayerEnabled=false`） | 新匹配/建房/新入 waiting 房 ⇒ `12012`（message-first「该玩法暂不支持该人数」）；在队票 `processQueue` 整桶 `failMatch`(12007) |
| 旧客户端进 2 人房 | REST join 占座前无/错 `playerCount` ⇒ `12012` 不占座；WS join 无条件校验，缺/错 ⇒ `12012` 不登记/不清票；新客户端带 2 通过 |
| 旧服务端/旧载荷 | 缺 `gameType/playerCount` 仍按 doudizhu/3；2 人视图必须显式含 `gameType:'doudizhu'` + `playerCount:2`，否则 fail-closed |
| 3 人斗地主 | 视图/规则/记录/结算/风控零变化；`DdzRuntime` 只处理 3 人 |
| 2 人机器人/记牌器 | `capabilitiesFor` 返回 false；匹配/房间不补 bot；不派发/扣费记牌器；客户端不展示/不请求 |
| 2 人手动房缺人 | autostart 只在满 2 人时开；1 人等到 reaper 超时；fillBots 不补 |
| 2 人抢地主超时 | 视为不抢；第 3 次流局随机指定地主（let=0, multiplier=1） |
| 2 人农民提前胜 | 出牌后立即 `ended`，正常结算 ±unit；记录 `winner='farmer'`、角色/分差正确 |
| 记录写入重复 | 新表 `uk_ddz2p_room_version` 幂等命中返回 `written=false` |
| 记录查询 | 缺 `playerCount` 只查 3 人表；`gameType=doudizhu&playerCount=2` 只查 2 人表；其他组合 ⇒ 10001 |
| 金币场结算 | 复用 settle allocator/outbox；`moneyDelta` 回写新表；C2 对账暂不覆盖独立表（已知边界） |
| 2 人风控/统计 | 独立表不进入现有风控扫描/统计/C2 对账/admin 近期对局（已登记边界） |

## 7. 风险与已登记边界

| 风险 | 处置 |
|---|---|
| 2 人改动误伤 3 人 | 独立规则模块/视图/运行时/记录表；3 人回归；`loadSession` 分人数早退 |
| registry 改键破坏 pdk/麻将/旧单测 | 通配注册 + `get(gameType)` 兼容；无通配且多精确时抛错；单测覆盖 |
| 协议/校验漏判 2 人 | `validateOutbound` 校验 + 正反例 + 未知人数 fail-closed；`landlordCards` 禁出站 |
| 旧客户端占座/渲染 | REST+WS 均在占座/登记前校验 `playerCount`；客户端手动/匹配/重连带 2；测试覆盖 |
| 3 人结算形状混入 2 人房 | `settlementShapeProblem`/record RPC 按座位集合校验 farmerSeats 与零和方向 |
| 手动房无 bot 死锁/误开 | autostart 满座才开；fillBots 跳过 ddz2；strict 失败路径 |
| 配置键机械计数漏改 | 按 `adding-a-game-mode.md` 清单逐文件改；`verify:admin` + probe |
| 资金↔记录对账/风控不覆盖独立表 | 已登记边界（v1 不做；outbox/moneyDelta 仍执行）；文档/运营说明；后续另开片 |
| 真栈/conformance/e2e 环境不可用 | 尽力跑；不可用登记偏差，不宣称已验收 |
| 机器人路径被误触发 | `capabilitiesFor` false；匹配/房间不补 bot；`Ddz2Runtime.buildRobotInput` 显式抛错 |

## 8. 涉及文件

- `packages/shared/src/ddz2/*`、`packages/shared/src/index.ts`
- `packages/protocol/src/{game.ts,config.ts,views.ts,validate.ts,messages.ts,records.ts,rpc.ts}` + 测试
- `packages/config-service/src/migrations/1799100000000-DdzTwoPlayerSeed.ts`、`src/config/{client-config.controller.ts,platform-config.entity.ts}` + 测试/探针
- `admin/app.js`、`scripts/verify-admin-static.mjs`、`scripts/admin-config-tabs-probe.mjs`
- `packages/room-service/src/{config/config-cache.service.ts,match/match.service.ts,gateway/message.router.ts,gateway/ws.gateway.ts,gateway/record-outbox.service.ts,rooms/rooms.service.ts,rooms/rooms.controller.ts,rooms/rooms.dto.ts,rooms/rooms.start.ts,rooms/rooms.autostart.ts,currency/settle.service.ts}` + 测试/stub
- `packages/game-service/src/{games/registry.ts,games/ddz2/*,games/runtime.ts,game/game.service.ts,game/game.module.ts}` + 测试
- `packages/user-service/src/migrations/1799200000000-Ddz2pRecords.ts`、`src/rpc/record.rpc.controller.ts`、`src/records/{records.service.ts,records.controller.ts,records-cleanup.service.ts}` + 测试
- `packages/api-gateway/src/gateway/gateway.controller.ts` + 测试
- `apps/client/src/{gameModes.ts,components/table/ddz/DdzBoard.vue,pages/table/table.vue,pages/game/game.vue,composables/useGameSession.ts,composables/usePlayedCards.ts,stores/game.ts,net/rest.ts,net/session.ts,net/socket.ts,pages/history/history.vue}` + 测试
- `tools/conformance/src/lib/ddz-driver.ts`、`tools/conformance/src/slices/slice-40-ddz2p.ts`、`tools/conformance/baselines.json`
- `scripts/browser-e2e.mjs`
- `docs/{games/doudizhu.md,design.md,client-protocol.md}`

## 9. 测试判据

- shared：发牌 21+3+9 精确/不重叠/54 张；抢地主 5 次上限/提前结束/流局重发与第 3 次随机地主/决策 kind/超时；提前胜阈值 let=0..5 边界/领出不可过/一次过牌成墩/不变式；1v1 零和守恒/春天/反春/倍数；自动/托管；3 人 `shared/ddz` 零回归。
- protocol：`GAME_META.doudizhu.supportedPlayerCounts=[2,3]`；`capabilitiesFor`；键数 126 精确；`Ddz2PlayerView` 合法/非法（必填 gameType/playerCount、长度、座位、decisions ≤6 且 kind rob、手牌数、bottom/dead 状态、landlordCards 泄漏）；`room.join` playerCount；1v1 结算 `farmerSeats` 反向用例；`Ddz2Record` 类型；`RecordWriteRequest` 新字段；moneyDelta 2 人。
- config/admin：迁移 up/down；`/api/config` 开关两态 `[3]`/`[2,3]`；`verify:admin` 全绿；页签探针 6 页签 + 新键在场。
- room-service：闸矩阵、队列键 2/3 与 5 段解析、2 人不补 bot、REST/WS join 门控（不占座/不登记）、autostart 缺人不误开、fillBots 跳过、记牌器不派发/不扣费、结算形状负例/零和、记录信封带 playerCount/dead/let/grab、outbox 重放 2 人。
- game-service：registry 精确/通配/冲突/旧 API、2 人 runtime 全流程、视图隐私、记录编码 42/6/18/let/grab、loadSession 2 人不被补 3 且不跑 firstCaller 迁移、3 人回归。
- user-service：新表迁移、RPC 校验正反例/持久化/幂等/三表隔离/moneyDelta、records 查询 2 人/3 人隔离与合法组合、cleanup 新表与指标、api-gateway query 白名单。
- 客户端：人数选择器出现 2 人/旧服务端不出现；REST/WS 进房带 2（仅 ddz2）；DdzBoard 2 人布局/叫抢/让牌显示/canPass/结束展示/无右列/无记牌器/3 人回归；结算 2 行；历史筛选「二人斗地主」/卡片/游标/3 人回归；`vue-tsc`。
- 全量：`corepack pnpm ... test`、`lint`、`corepack pnpm verify:admin`、定向包测试；必要时 `corepack pnpm exec turbo run test lint --force`；conformance/e2e 视环境。

## 10. 设计对抗审查记录（2026-12-16）

独立 reviewer 对 spec v1.0 做对抗审查，结论 **阻断 5 / 高 8 / 低 3**，全部处置如下（→ 已并入 v1.1）：

| 级别 | 发现 | 处置 |
|---|---|---|
| 阻断 1 | 旧客户端门控只放 WS 未在座分支，REST `claimSeat` 先占座 → 旧客户端可进 2 人房；`JoinRoomDto` 缺字段会被 ValidationPipe 剥掉；新客户端手输房号无容量来源 | D14/D19、§5.4/§5.7：REST 在 claimSeat 前校验、WS 无条件校验；DTO 声明 playerCount；客户端匹配/手动/建房带容量并从列表/刷新取 maxPlayers |
| 阻断 2 | 记录全链缺 `letCount/grabCount` 载体，新表两列无法写入 | D13、§5.2/§5.5/§5.6：两处 `DdzRecordEnvelope` + `RecordWriteRequest` + runtime buildRecord + room prepareRecord + user-service 校验/持久化/DTO 全链携带 |
| 阻断 3 | ddz2 与 ddz 同名导出在 `shared/index.ts` `export *` 冲突 | D11、§5.1：全部 `Ddz2` 前缀唯一导出；`GameState`/`compareCards` 仅复用不重导 |
| 阻断 4 | 3 人结算形状可在 2 人房通过守恒校验（farmerSeats 长度 2/`+2u,-u`），账实不一致 | D16、§5.2/§5.4/§5.6：settlementShapeProblem 按 seatNumbers 校验 farmerSeats 恰为非地主座、1v1 相反数；record RPC 同样校验；补长度 2 负例 |
| 阻断 5 | 2 人手动房过死线 autostart 调 fillBots/game.start，1 真人误开/失败循环 | D19、§5.4：autostart 仅满座才开；fillBots 跳过 ddz2；ddz2 strict 开局失败路径；测试 |
| 高 6 | 队列键 2 人需隔离；supportsRoomPlayerCount 对 ddz2 会误放行；匹配 bot 路径需短路 | D2/D15、§5.4：ddz 2→闸、3→true；5 段键；ddz2 强制 processQueueNoBots；解析/指标回归 |
| 高 7 | registry 未注册人数语义、fallback 只 3 人、loadSession 3 人迁移污染 2 人 | D11、§5.5：opts 显式注册、精确/通配语义、fallback 按人数、loadSession ddz2 早退不跑 firstCaller 迁移 |
| 高 8 | 客户端匹配/手动 join 未带 playerCount；容量/占座同名字段语义混用 | D14、§5.7：onRoomMatched/joinMatchedRoom/rest.joinRoom/game.vue 都传；文档/测试钉死容量语义 |
| 高 9 | `canPass` 2 人农民领出可过；视图/布局/store/socket 仍写死 PlayerView 3 元组；Ddz2 视图 gameType 可选与校验分派矛盾；校验器范围缺失 | D10、§5.2/§5.7：2 人 canPass=`beatTarget!==null`；独立 2 人布局；类型 union 改全；gameType/playerCount 必填、完整校验与禁出站键 |
| 高 10 | 2 人记牌器/购买入口/状态拉取仍按 gameType capability 生效 | D12、§5.7：`capabilitiesFor` 单一真源 + rooms.start/game.vue/table.vue/usePlayedCards/DdzBoard 全覆盖 |
| 高 11 | user-service 校验/持久化/查询/清理/迁移细节不足；风控/对账边界自相矛盾 | §2.2/§5.6：补全 invalidDdz2Reason/persistDdz2/moneyDelta/DDL/清理/游标/指标；移除「复用风控阈值」表述，明确独立表不覆盖风控/对账/统计 |
| 高 12 | 记录信封/outbox 多处 3 人默认；结果形状检查无法识别错误 3 人结算 | 阻断 2/4 同处置；outbox 校验/重放测试 |
| 高 13 | 规则模块从 3 人 copy 的硬编码与缺口（一次过牌成墩、早胜不变式、流局重置、随机注入、initialHands 生命周期、自动动作） | §4、§5.1：逐条明确规则口径与测试；命名独立 |
| 低 14 | 后台页签选择/计数、config-service 派生/migration、conformance/driver/文档计数 | D17、§5.3、§5.8：ddz 用现有「场次开关」页签（不加第 7 页签）；probe SNAPSHOT 加键；机械计数；conformance slice/driver/docs 列入 |
| 低 15 | 历史页 UI/游标决策缺失；table.vue 守卫 `??3`；底牌/废牌展示时机 | §5.7：独立筛选 `doudizhu2p` + 独立游标；守卫 `v.playerCount ?? 3`；2 人定地主后展示底牌、ended 展示废牌 |
| 低 16 | 两份 DdzRecordEnvelope、rpc 注释/文案、game.start 幂等响应、strict 策略、指标/文档 | §5.2/§5.4/§5.5/§5.8：两处副本同步；文案/注释更新；ddz2 strict；指标合并 game_type 接受并在文档注明 |

## 11. 实现计划审查记录（待填）

（实现计划落盘后由独立 reviewer 对抗审查并回填。）

## 12. 代码审查记录（2026-12-16）

独立 reviewer 审 `f022ee3..HEAD`（含后续修复提交前的工作树）：**Critical 0 / Important 3 / Minor 4**，处置如下（全部已修）：

| 级别 | 发现 | 处置 |
|---|---|---|
| Important 1 | 客户端手输 2 人房（列表未知容量/选中 3 人）不带 playerCount 被 12012 拒；卡记牌器门控用选择人数而非实际房间人数 | `game.vue` REST 12012 后带 `playerCount:2` 重试一次并回写选择/store.playerCount；成功进 2p 房后同步人数 |
| Important 2 | `record.write` 仅按长度校验 ddz2 手牌/底牌/废牌，非法 hex/重复牌会污染历史查询 | `invalidDdz2Reason` 用 `decodeHand/decodeCards` 校验规范编码、牌值与 54 张唯一；ws/outbox 加规范 hex 校验 |
| Important 3 | 协议结算校验对 2 人/3 人跨字段不敏感（landlordSeat=2、farmerSeats 长度错可通过） | `DdzSettlementResult` 新增可选 `playerCount?: 2`；2 人结算显式携带；`assertDdzSettlement` 按 2/3 人强制座位范围、非地主座覆盖与 1v1 相反数；room/user-service 同步强校验 |
| Minor 4 | 历史页「二人斗地主」在旧后端/未开放时仍渲染 3 人记录 | ddz2 查询结果按 `playerCount===2 && letCount 数字 && deadCards 数组` 过滤 |
| Minor 5 | records/controller 拒绝 `playerCount=3` | 允许 doudizhu 的 2/3（3 走既有 3 人查询） |
| Minor 6 | record-outbox 对 ddz2 `let/grab` 范围与 `grab===let` 未收紧 | 已加 0..5 与相等约束、hex 正则 |
| Minor 7 | `loadSession` ddz2 形状守卫过弱 | 补 bidPhase/playPhase/hand/landlordCards/deadCards/currentPlayer 校验 |

### 验证记录

- `packages/shared`：55 文件 / 592 测试通过（含 ddz2 23 测试）；`lint` 通过；`build` 通过。
- `packages/protocol`：29 文件 / 398 测试通过；`lint`/`build` 通过。
- `packages/config-service`：27 文件 / 508 测试通过；`lint` 通过。
- `packages/room-service`：67 文件 / 1178 测试通过；`lint` 通过。
- `packages/game-service`：39 文件 / 312 测试通过；`lint` 通过。
- `packages/user-service`：32 个可加载文件 / 455 测试通过；`test/auth.controller.test.ts`、`test/auth.service.test.ts` 因本机缺 bcrypt 原生模块 (`bcrypt_lib.node`) 无法加载（与本次改动无关的环境基线问题）；`lint` 通过。
- `packages/api-gateway`：26 文件 / 511 测试通过；`lint` 通过。
- `apps/client`：149 文件 / 2091 测试通过（2 skipped）；`test/app-endpoint.test.ts` 在 jsdom 中 import `scripts/build-app.mjs` 抛 `SyntaxError`（改动前既有环境/工具链问题，未改该文件）；`vue-tsc` 通过。
- `tools/conformance`：`lint` 通过；真栈 slice-40/browser-e2e 未执行（本机无 Docker 真栈），登记为已接受缺口；既有 slice-39 键数已同步 126/116。
- `verify:admin`：743 checks 通过；`verify:admin-config-tabs`：全部通过。
