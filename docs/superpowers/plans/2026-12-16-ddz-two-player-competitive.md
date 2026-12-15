# 斗地主 2 人局（竞技版 · 21 张让牌）实现计划

> 依据：`docs/superpowers/specs/2026-12-16-ddz-two-player-competitive-design.md`（v1.1，含设计对抗审查记录）。
> 分支：`dev`。每个任务一个 commit；TDD：失败测试 → 跑红 → 最小实现 → 跑绿 → 提交。
> attribution：`Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。
>
> 工具链：本机 PATH 无 pnpm ⇒ 一律用 `corepack pnpm`。基线：`shared` 569 绿、`protocol` 388 绿；
> `config-service` 全量测试存在 6 个既有失败文件（待 T3 开始前先分诊，见 §回归）。

## Global Constraints

- 不新增 `GameType`；不改 3 人斗地主/跑得快/麻将既有行为。
- 2 人规则独立 `packages/shared/src/ddz2/`，所有导出名带 `Ddz2` 前缀/唯一名；`GameState`/`compareCards` 仅复用不重导。
- 协议 2 人视图 `gameType:'doudizhu'` 与 `playerCount:2` 必填；`landlordCards` 禁出站；`deadCards/bottomCards` 仅 `ended` 非 null。
- 2 人无机器人、无记牌器（`capabilitiesFor` 单一真源）；匹配/房间/客户端购买入口全部关闭。
- 旧客户端门控：REST `claimSeat` 前 + WS `handleJoin` 无条件校验 `playerCount===2`。
- 结算复用 9 键 `DdzSettlementResult`，但 `settlementShapeProblem`/记录校验按座位集合钉死 `farmerSeats` 与 1v1 相反数。
- 记录独立两表 `game_records_ddz2p` / `game_record_players_ddz2p`，全链带 `playerCount/deadCards/letCount/grabCount`；旧 ddz 表零变化。
- 机械计数：protocol 键 126、active/IA 110、CONFIG_NOTES 110、简单控件 101、BOOL 53；admin 斗地主页签保持 6 个（新键入现有「场次开关」页签）。
- 每任务只改本任务文件；不夹带无关重构；提交前跑受影响包 test + lint。
- 不 push master、不部署；推 dev 前 fetch/merge 并重跑验证。

## 回归命令

- **构建前置（必须）**：`packages/shared`、`packages/protocol` 的 `main/types` 指向 `dist/`，且除客户端外各包 vitest 无源码 alias。T1 结束前执行 `corepack pnpm -C packages/shared build`；T2 结束前执行 `corepack pnpm -C packages/protocol build`；T4/T5/T6/T7 运行测试/类型检查前先重建依赖包：`corepack pnpm -C packages/protocol build && corepack pnpm -C packages/shared build`（修改 protocol/shared 后同）。
- 单包：`corepack pnpm -C packages/<pkg> test`、`corepack pnpm -C packages/<pkg> lint`。
- 客户端：`corepack pnpm -C apps/client test`、`corepack pnpm -C apps/client run lint`。
- 后台：`corepack pnpm verify:admin`、`corepack pnpm verify:admin-config-tabs`。
- 全量：`corepack pnpm test`、`corepack pnpm lint`；必要时 `corepack pnpm exec turbo run test lint --force`（`--force` 前先确认依赖包已 build）。
- 基线：`shared` 569 绿、`protocol` 388 绿；`config-service` 在 `shared` 未 build 时有 6 个解析失败文件，build 后 27 文件 505 绿（已核实）；`room-service` 67 文件 1177 绿。

---

## T1 shared：`ddz2` 纯规则模块 + 测试

**Files**：
- 新增 `packages/shared/src/ddz2/{types.ts,game.ts,bid.ts,play.ts,settle.ts,autoplay.ts,recent.ts,index.ts}`
- 新增单测同目录 `{game,bid,play,settle,autoplay,recent}.test.ts`
- `packages/shared/src/index.ts` 加 `export * from './ddz2'`（确认无同名冲突）

**接口**：
- `Ddz2Session`（`gameType:'doudizhu'`, `playerCount:2`, `players: Ddz2Player[2]`, `landlordCards: Card[3]`, `deadCards: Card[9]`, `bidPhase`, `playPhase`, `initialHands?`, `winner?`, governance/timeout fields 同 3 人；`state: GameState` 复用 `../ddz/types`）
- `createDdz2Session(roomCode, playerIds, random?, baseScore?)`（必须恰 2 人；起始 `currentBidder=Math.floor(random()*2)`；`isLandlord`）
- `dealDdz2Cards(session, random?)`：Fisher-Yates 注入 random；`landlordCards=deck.slice(0,3)`、`deadCards=deck.slice(3,12)`、hands 各 21（按 `compareCards` 排序）；`initialHands` 冻结副本；`state='bidding'`, `version+1`。
- `handleDdz2Bid(session, playerId, grab, random?)`：按 D4 规则；`grab=true` → candidate=seat, grabCount++, letCount=grabCount, bidMultiplier=1+grabCount, decisions push `{seat,kind:'rob',grab:true}`；grabCount>=5 或（pass 且 candidate!==-1）→ `finalizeDdz2Bidding`；无候选双方都 pass（decisions.length>=2）→ `redealCount++`；>=3 随机地主 else `resetDdz2Bidding`（重新洗牌/重摇起始/清空轮次字段/保留 redealCount）；否则 currentBidder = 1 - seat；`version+1`。
- `finalizeDdz2Bidding`：地主手牌 `[...hand, ...landlordCards].sort(compareCards)` 24 张；`state='playing'`、`currentPlayer=landlordIdx`、`lastPlayedHand=null`、`lastPlayerIdx=-1`、`actionLog=[]`、`landlordCandidate=landlordIdx`。
- `handleDdz2PlayCards(session, playerId, cards)`：校验当前/阶段/手牌精确摘除/牌型非法/不能压（文案沿用规则映射关键词）；更新 lastPlayedHand/lastPlayerIdx/currentPlayer=1-seat/actionLog；bombCount、landlordPlays/farmerPlays；`consecutivePasses=0`；`assertDdz2PlayInvariants`。
- `handleDdz2Pass(session, playerId)`：仅跟上家牌可过（首出/最后出牌者拒，文案沿用）；一次过牌即结束一墩：`lastPlayedHand=null`、`currentPlayer=lastPlayerIdx`、`consecutivePasses=0`；追加 pass actionLog；invariants；`currentPlayer` 0/1。
- `checkDdz2WinCondition(session)`：landlord hand 0 → 'landlord'；farmer hand.length <= letCount → 'farmer'；else null。
- `handleDdz2PlayTimeout(session, playerId)`：与 3 人相同四步，调用 `handleDdz2PlayCards/Pass`。
- `settleDdz2Game(session): DdzSettlementResult`：校验 winner/landlord/baseScore>0；spring/anti-spring；`multiplier = bidMultiplier * 2**bombCount * springMultiplier`；`unitScore=baseScore*multiplier`；`landlordScoreChange = winner==='landlord' ? unit : -unit`；`farmerScoreChange = -landlordScoreChange`；`farmerSeats:[farmerSeat]`。
- `decideDdz2AutoAction(session, seat): GameAction`：bidding → `{kind:'bid',grab:false}`；playing 跟牌 → findSmallestBeatingCards 或 pass；首出 → 最小单张。
- `projectDdz2RecentActions(session, windowSize=2)`：切片映射 `{seat, cards: kind==='pass'?null:cards}`。
- `assertDdz2PlayInvariants(session)`：见 spec §4.3。

**TDD**：先写 `game.test`/`bid.test`/`play.test`/`settle.test`/`autoplay.test`/`recent.test` 关键正反例（发牌/抢抢抢抢抢/抢不抢/都不抢流局+第3次随机/提前胜 let=0..5/一次过牌成墩/领出不可过/零和+春天/守恒；固定 random 与固定牌堆/手工 session 夹具），跑红后实现，再绿。
**验证**：`corepack pnpm -C packages/shared test`、`corepack pnpm -C packages/shared lint`、`corepack pnpm -C packages/shared build`（下游包依赖 dist）。
**Commit**：`feat(shared): 二人斗地主竞技版纯规则引擎`。

---

## T2 protocol：类型/校验/配置键/能力位

**Files**：`packages/protocol/src/{game.ts,config.ts,views.ts,validate.ts,messages.ts,records.ts,rpc.ts}` + 对应测试（`game.test.ts,config.test.ts,views.test.ts,messages.test.ts,records.test.ts,rpc.test.ts,multi-game-contract.test.ts,validate.test.ts/legacy-compat.test.ts` 如有）。

**实现**：
1. `game.ts`：`GAME_META.doudizhu.supportedPlayerCounts=[2,3]`；新增 `capabilitiesFor(gameType, playerCount)`（doudizhu+2 → `{...capabilities, bots:false, cardCounter:false}`，其余 `GAME_META[gameType].capabilities`）；更新注释。
2. `config.ts`：`CONFIG_KEYS` 在 `game.doudizhu.enabled` 后插入 `'game.doudizhu.twoPlayerEnabled'`；`GAME_BOOLEAN_KEYS` 加入（或单独 if parseStrictBoolean）；文件头注释 125→126。
3. `views.ts`：`Ddz2PlayerView` 接口（spec §5.2）；`GameView` 联合加入；`resolveGameType` 保持 ddz。
4. `validate.ts`：`assertDdz2PlayerView`（完整校验见 spec D10/§5.2）；`assertGameView` 分支；`FORBIDDEN_OUTBOUND_KEYS` 加 `landlordCards`；`room.join` case 加可选 `playerCount` 校验；`assertDdzSettlement` 补 `landlordSeat` 整数 0..2、`farmerSeats` 元素为 0..2 整数/去重/不等 `landlordSeat` + 守恒（负例：空数组、重复、越界 [1,3]、非整数、守恒不成立；2 人长度 1 由 room/user-service 按 `seatNumbers` 钉死）；`validateOutbound` 路径确保 ddz2 分派（`game.state_update` 等）。
5. `messages.ts`：room.join payload 加 `playerCount?: number`。
6. `records.ts`：`Ddz2RecordPlayer`/`Ddz2Record` 类型（字段见 spec D13/§5.2）。
7. `rpc.ts`：`RecordWriteRequest` 加 `deadCards?: string; letCount?: number; grabCount?: number`；注释更新 42/6/18；`validateRecordMoneyDelta` 文案更新、自动接受 ddz2（`supportsPlayerCount` 已包含 2）。
8. 测试同步精确键数组 126、`GAME_META`/`capabilitiesFor`、`Ddz2PlayerView` 正反例、`room.join`、结算/记录类型、`multi-game-contract` 2 人夹具。

**验证**：`corepack pnpm -C packages/protocol build && corepack pnpm -C packages/protocol test`、`corepack pnpm -C packages/protocol lint`。
**Commit**：`feat(protocol): 二人斗地主视图/校验/配置键与能力位`。

---

## T3 config-service + admin + 文档键表

**前置**：分诊 `config-service` 既有 6 个失败文件（记录是否为环境/基线问题）。
**Files**：
- 新增 `packages/config-service/src/migrations/1799100000000-DdzTwoPlayerSeed.ts`
- `packages/config-service/src/config/{client-config.controller.ts,platform-config.entity.ts}` + `test/{migration,client-config,platform-config.service,admin.controller,helpers/config-probe}.test.ts|ts`
- `admin/app.js`、`scripts/verify-admin-static.mjs`、`scripts/admin-config-tabs-probe.mjs`
- `docs/{design.md,client-protocol.md,games/doudizhu.md}`（键表/计数；规则章节细则在 T8 补全）

**实现**：
- 迁移照 `1796800000000-PdkTwoPlayerSeed`：MAX(version) + INSERT IGNORE `game.doudizhu.twoPlayerEnabled=false`，down 只删本键；name 属性匹配类名。
- `client-config.controller.ts` 读 `ddzTwo`，`games.doudizhu.supportedPlayerCounts = [...(ddzTwo ? [2] : []), 3]`；注释更新（`:80-100` 115/23 键注释同步）。
- 测试/探针种子数组加键（`config-probe.ts`、`platform-config.service.test.ts`，注意 `platform-config.service.test.ts:428` 现有 `rows` 长度断言 **124→125** 及注释）、键数 126、client-config 矩阵 `[3]`/`[2,3]`、迁移用例；`platform-config.entity.ts:10` 键数注释同步。
- Admin：`CONFIG_IA` doudizhu rooms tab keys 加 `game.doudizhu.twoPlayerEnabled`；`CONFIG_CONTROLS` label「开放 2 人场」type bool；`CONFIG_NOTES` 说明（2 人无机器人/记牌器；默认关；**不要插在 `game.levels.doudizhu` 与 `game.doudizhu.cardCounterEnabled` 的 notes 切片锚点之间**）；`GAME_SWITCH_DEFAULTS` 如需；`verify-admin-static.mjs` 计数更新（125→126、active/IA 109→110、notes 109→110、controls 100→101、`BOOL_KEYS` 52→53、entries 100→101）与条目断言；`admin-config-tabs-probe.mjs` SNAPSHOT 加键，断言限定在 `panel('rooms')` 内且 6 页签不变。
- 文档：`docs/design.md` 键表/键数、`docs/client-protocol.md` 键数、**`docs/games/mahjong.md:145` 及 `packages/shared/src/mahjong/doc-sync.test.ts:73` 字面量 125→126** 同步（否则 shared 文档一致性测试红）。

**验证**：`corepack pnpm -C packages/config-service test`（记录基线失败处置）、`corepack pnpm verify:admin`、`corepack pnpm verify:admin-config-tabs`、相关包 test。
**Commit**：`feat(config): 斗地主 2 人开关与后台配置`。

---

## T4 room-service：闸/队列/开局/入房/结算/记录信封

**Files**：`packages/room-service/src/{config/config-cache.service.ts,match/match.service.ts,gateway/message.router.ts,gateway/ws.gateway.ts,gateway/record-outbox.service.ts,rooms/rooms.service.ts,rooms/rooms.controller.ts,rooms/rooms.dto.ts,rooms/rooms.start.ts,rooms/rooms.autostart.ts,currency/settle.service.ts}` + 测试/桩（`config-cache.stub.ts`、`match*.test.ts`、`rooms*.test.ts`、`message.router.test.ts`、`ws.gateway*.test.ts`、`record-outbox*.test.ts`、`settle.service.test.ts`）。

**实现要点**：
- `config-cache.service.ts`：`doudizhuTwoPlayerEnabled()`；`supportsRoomPlayerCount` 显式 ddz 分支；stub 同步。
- `match.service.ts`：`matchQueueKey` ddz 2→5 段键、3→旧键；`processQueue` 对 `doudizhu+2` 走 `processQueueNoBots`（不调 bot 路径/不问门禁）；回归解析/指标/关闸 12007。
- `rooms.dto.ts` `JoinRoomDto.playerCount?`；`rooms.controller.ts` 透传；`rooms.service.ts` `join(..., playerCount?)` 在 `claimSeat` 前校验 ddz2（`roomGameType==='doudizhu' && room.maxPlayers===2` 要求 `playerCount===2`；waiting 房读 `supportsRoomPlayerCount` 关闭→12012）；WS `message.router.ts` `handleJoin` 在 `socket.join`/`reconnect.touch`/`cancelQueue` 前无条件校验 ddz2：`payload.playerCount===2`，且 `room.status==='waiting'` 时 `supportsRoomPlayerCount('doudizhu',2)` 关闸→12012；`routeClientMessage` 的 `room.join` 分支传 `message.payload.playerCount`。
- `rooms.start.ts`：`isDdz2`；逐处修改点：`:246` `strict` 强制 true；`:275` fillBots 失败走 failPdkStart；`:327` pending_write 失败；`:401` onSeats **前置**必须排除 ddz2；`:418` `announceFirst` 强制 true；`:428` game.start 失败走 failPdkStart；`:441` onSeats **后置**包含 ddz2；`:460` 记牌器条件改 `capabilitiesFor(gameType, room.maxPlayers).cardCounter`；`fillBots` 对 ddz2 直接返回现有真人座位（不 acquire/recover/write bindings；昵称/资金路径跳过）。
- `rooms.autostart.ts`：`shouldStart` 对 `doudizhu && maxPlayers===2` 仅满座才 true（缺人即使过死线也 false，保留现有 `fillAt===null`（匹配房）早退）；测试 `manualRoom` 进 ddz2 房显式传 `playerCount=2`。
- `ws.gateway.ts`：本地 `DdzRecordEnvelope` 加 `playerCount?: 2|3; deadCards?: string; letCount?: number; grabCount?: number`；`prepareRecord`：`isDdz2 = gameType==='doudizhu' && playerCount===2`；shape 校验 ddz2 结果 `farmerSeats.length===1` 且等于非地主座；request 带 `{gameType:'doudizhu',playerCount:2,deadCards,letCount,grabCount}`；`isPdk||isMahjong||isDdz2` 透传；outbox `isValidRecordRequest` 加 ddz2 最小形状校验。
- `settle.service.ts`：`settlementShapeProblem` 按 `seatNumbers` 校验 ddz/2 人 farmerSeats 集合/长度/排序/守恒/1v1 相反数；`computeSettlement` 无需改；outbox 重放 `playerCount ?? 3` 2 人测试；`gameMetaOf` 2 人测试。

**验证**：`corepack pnpm -C packages/room-service test` + lint（先 build protocol）。
**Commit**：`feat(room): 二人斗地主人数闸/队列/入房与记录透传`。

---

## T5 game-service：Ddz2Runtime + registry + 视图/记录

**Files**：新增 `packages/game-service/src/games/ddz2/{runtime.ts,view.ts}`、`game-service/test/ddz2*.test.ts`；`games/registry.ts`、`games/runtime.ts`、`game/game.service.ts`、`game/game.module.ts`、`test/{helpers-pdk.ts,pdk-runtime.test.ts,mahjong-session-compat.test.ts,mahjong-variant-rules.test.ts,registry.test.ts}`（现有夹具与 `GameModule` 工厂参数/`register` 调用同步）。

**实现**：
- `GameRegistry`：`register(runtime, opts?: {playerCounts?: readonly number[]})`；内部 `${gameType}:${count}`/`${gameType}:*`；`get(gameType, playerCount?)` 语义（精确→通配；无 count 仅通配或唯一精确，多精确抛错）；`has/list` 去重；重复注册抛错；更新 `registry.test.ts`。
- `Ddz2Runtime`：实现全接口（spec §5.5）；`buildRecord` 21 张 42hex + bottom 3=6hex + dead 9=18hex + letCount/grabCount + playerCount 2 + gameType doudizhu；`buildRobotInput` 抛错；视图 `buildDdz2PlayerView` 隐藏内部字段、ended 才出 bottom/dead、调用 `validateOutbound`。
- `games/runtime.ts`：`DdzRecordEnvelope` 加 `playerCount?: 2|3; deadCards?: string; letCount?: number; grabCount?: number`。
- `game.service.ts`：`AnyGameSession` 加 `Ddz2Session`；`StoredSession` bidPhase union；`runtime(gameType, playerCount?)`/`runtimeFor` 传人数；fallback 按人数选择（`DdzRuntime`[3]/`Ddz2Runtime`[2]，否则 fail-closed）；`startGame` 调 `this.runtime(gameType, playerCount)`；`loadSession` ddz2 早退分支（形状校验含 2 players/landlordCards/deadCards/bidPhase；不跑 3 人 firstCaller 迁移；3 人旧会话仍补 3）；治理归一覆盖 ddz2；`activeSessionCountByGameType` ddz2 并入 doudizhu。
- `game.module.ts`：提供/注册 Ddz2Runtime 与显式 opts。
- 测试：runtime 全流程/超时/托管/记录/视图隐私；registry；game.service start/loadSession/actions/settle/record 2 人与 3 人回归。

**验证**：`corepack pnpm -C packages/game-service test` + lint。
**Commit**：`feat(game): 二人斗地主 runtime、视图与按人数分派`。

---

## T6 user-service + api-gateway：独立记录表与查询

**Files**：新增 `packages/user-service/src/migrations/1799200000000-Ddz2pRecords.ts`；`src/rpc/record.rpc.controller.ts`、`src/records/{records.service.ts,records.controller.ts,records-cleanup.service.ts}`、`packages/api-gateway/src/gateway/gateway.controller.ts` + 测试。

**实现**：
- 迁移两表（spec §5.6 精确列/索引/字符集）；`migration.test.ts` 加用例（up/down/列集/索引/时间戳唯一）。
- `record.rpc.controller.ts`：`isDdz2Request` 分支在 pdk/mahjong 前；`invalidDdz2Reason` 全量校验（spec §5.6）；`persist` 最前 `isDdz2` → `persistDdz2` 独立事务两表（幂等 FOR UPDATE + uk；BIGINT ended_at number；昵称快照；角色/分差/won 推导；dead/let/grab 落库）；`applyMoneyDelta` + SQL 常量 + `MONEY_DELTA_*_DDZ2`（更新 ddz2 表）；`flagEndedAtMismatch` 适配 number/BIGINT。
- `records.service.ts`：`Ddz2RecordsPage`/`Ddz2Record`（协议类型）；`getMyDdz2Records`（BIGINT keyset、`bigintMs`、decodeHand 21/decodeCards 3/9、逐键 DTO 白名单）；`records.controller.ts` `playerCount` 参数矩阵（仅 2 + ddz/缺省 → ddz2；非法 → 10001；旧查询不变）。
- `records-cleanup.service.ts`：新增两表删除（BIGINT cutoff）、`SAMPLED_TABLES` 加两表并更新 SQL 占位符、指标并入 doudizhu、测试同步。
- `api-gateway` `RECORDS_QUERY_KEYS` 加 `playerCount` + 测试。
- 测试：迁移；RPC 正反例/幂等/三表隔离/moneyDelta；records 查询 2/3 隔离/游标/非法参数；cleanup；gateway 查询透传。

**验证**：`corepack pnpm -C packages/user-service test`、`corepack pnpm -C packages/api-gateway test`、`corepack pnpm -C packages/protocol build`（如依赖）。
**Commit**：`feat(user): 二人斗地主独立战绩表与查询`。

---

## T7 客户端：进房门控、2 人牌桌、历史、记牌器关闭

**Files**：`apps/client/src/{gameModes.ts,stores/game.ts,net/rest.ts,net/session.ts,net/socket.ts,composables/useGameSession.ts,composables/usePlayedCards.ts,composables/useTableSound.ts,pages/game/game.vue,pages/table/table.vue,components/table/ddz/DdzBoard.vue,pages/history/history.vue}` + 测试（`player-count`, `ddz-board-*`, `table-*`, `history-*`, `rest`, `useGameSession`, `reconnect-flow.test.ts:583-612`, `mock-e2e.test.ts:39-71` 等）。

**实现**：
1. `gameModes.ts`：`CLIENT_TABLE_PLAYER_COUNTS.doudizhu:[2,3]`；规则文案增加二人竞技版；tagline 更新（同步测试）。
2. 进房：`useGameSession.onRoomMatched`→`joinMatchedRoom(..., playerCount)`；仅 ddz2 payload 带 `playerCount:2`；`rest.joinRoom` 增加 `playerCount?`（仅 ddz2 传）；`game.vue` `resolveJoinPlayerCount(code, known)`（列表/刷新/建房回包取 maxPlayers）并与 WS join payload 同传；**replay 闭包（game.vue:905）必须携带已解析出的容量/已知人数**；`createAndJoin` 传建房回包/已知人数；`room.join` 类型/校验更新；测试断言旧 3p payload 键集不变。
3. 类型/store：`DdzPlayerView = PlayerView | Ddz2PlayerView`；store getters（`ddzView/ddzBidPhase/ddzPlayPhase/landlordSeat/bottomCards/actorSeat` 不索引 2 人 bidPhase 不存在的 `grabActions`）、`net/session.ts`、`net/socket.ts:368,601,1185,1201,1435` snapshot 链、`useTableSound.ts:50,62,300,305` 全部联合类型安全；测试夹具（reconnect-flow/mock-e2e）同步；`table.vue` `ddzView` 类型 union。
4. `DdzBoard.vue`：
   - `playerCount`/`isTwoPlayer`/`twoSeat`；2 人分支模板（`.table__mid--two` + `.table__two-opp` Seat horizontal + TurnTimer + `.table__two-play` PlayArea/不出/叫抢回显；中央场景/底分/让牌数提示；无左右列）；3 人 DOM/CSS 零改动。
   - `canPass` 2 人 = `beatTarget !== null`；叫抢 `kind='rob'`，显示 `letCount/grabCount`（`'letCount' in bidPhase` 守卫）。
   - 2 人 `cardCounterGate` 忽略；`table.vue` 传门控 `&& ddzView?.playerCount !== 2`；`game.vue:291` 购买入口与状态拉取用 `capabilitiesFor(activeGameType, effectivePlayerCount).cardCounter` 关闭；`usePlayedCards.ts:73` 单例对 `store.view?.playerCount === 2` 清空/不累积并加测试。
   - ended 后 2 人展示 bottomCards（BottomCards 自动）与 deadCards 9 张（小行/末端展示，测试覆盖）。
   - `table.vue` ddz 人数守卫 `v.playerCount ?? 3`（老服务端缺省 3 不误踢）。
5. `Settlement.vue`：补 2 人 2 行/金币/春天/零和测试（代码基本零改）。
6. 历史：`HistoryGame` 加 `'doudizhu2p'`（label「二人斗地主」）；`rest.FetchRecordsOptions.playerCount?` + `fetchDdz2Records`；独立 `ddz2Records`/cursor/卡片模板（2 人局、角色/胜负/分差/金币/倍数/让牌数/已抢次数/春天、展开 2 玩家 21 张手牌/地主牌 3/废牌 9）；3 人/跑得快/麻将零变化；测试。
7. 测试同步：`player-count.test.ts` 等既有断言更新，新增 2 人正例与 3 人回归；`vue-tsc` lint。

**验证**：`corepack pnpm -C apps/client test`、`corepack pnpm -C apps/client run lint`。
**Commit**：`feat(client): 二人斗地主牌桌、进房门控与历史展示`（可拆 2–3 个 commit）。

---

## T8 文档规则章节 + conformance/e2e + 全量验证

**Files**：`docs/games/doudizhu.md`（v1.4 二人竞技版完整规则）、`docs/design.md` / `docs/client-protocol.md` 剩余同步；`tools/conformance/src/lib/ddz-driver.ts`、`src/slices/slice-40-ddz2p.ts`、`baselines.json`、`slice-14-config-center.ts`、**`slice-39-mahjong-parallel-config.ts`（键数 125→126、down 115→116、`:29,702,780,872,2228,2231` 与 `run.ts:159` 注释同步）**；`scripts/browser-e2e.mjs`；计划回填审查/验证记录。

**实现**：
- 规则文档补齐（D4 重置/起始/超时/可见性/记录字段/超时/托管）。
- conformance：参数化 ddz-driver 或新 2 人驱动；slice-40 覆盖开闸/2 人匹配或好友房/抢地主让牌/提前胜/零和/独立表查询与旧查询隔离/关闸 12012/旧客户端 join 拒；slice-14 加 ddz supportedPlayerCounts 断言；baselines 回填（环境可用才跑真栈；不可用登记偏差）。
- browser-e2e：`ddz2` 场景（开闸、2 人牌桌结构/结算 2 行/让牌显示/无记牌器）；不可用登记偏差。
- 全量验证：受影响包 test+lint、`corepack pnpm test`、`corepack pnpm lint`、`verify:admin`、`verify:admin-config-tabs`；记录结果。
- 推动代码审查（独立 reviewer 审 BASE..HEAD），修 Critical/Important，回填 spec/plan，最终提交。

**Commit**：`docs+test: 二人斗地主规则文档、conformance 与验收记录` 等。

---

## 计划审查记录（2026-12-16）

独立 reviewer 对计划做对抗审查，结论 **阻断 1 / 高 8 / 低 5**，处置如下（已并入本计划）：

| 级别 | 发现 | 处置 |
|---|---|---|
| 阻断 1 | 构建产物顺序缺失（shared/protocol dist 旧产物） | §回归命令：明确 build 前置与各任务验证顺序；T1 加 shared build |
| 高 1 | GameModule 工厂/测试夹具 3 参数与新 registry 注册冲突 | T5 Files 补 `helpers-pdk/pdk-runtime/mahjong-*` 测试；显式 opts 注册 |
| 高 2 | config-service 隐藏断言 124→125；麻将 doc-sync 锁 125 | T3 补 `platform-config.service.test.ts:428` 与 `docs/games/mahjong.md:145`/doc-sync.test.ts:73 同步 |
| 高 3 | conformance slice-39 硬编码 125/115 | T8 列入 slice-39 126/116 同步 |
| 高 4 | `assertDdzSettlement` 缺口（范围/landlordSeat 等） | T2 补 landlordSeat 0..2、farmerSeats 范围/去重/非地主与负例 |
| 高 5 | WS handleJoin 漏 waiting 房 2 人闸关闭 12012 | T4 在 socket.join/touch/cancelQueue 前加 supportsRoomPlayerCount 检查；路由传 playerCount |
| 高 6 | rooms.start strict 扩展点未逐处列出 | T4 明确 `:246,275,327,401,418,428,441,460` 逐处修改与正反例；autostart 仅满座 |
| 高 7 | 客户端 net/socket/useTableSound 联合类型与夹具遗漏 | T7 Files/实现补 socket 5 处、useTableSound、reconnect-flow/mock-e2e 夹具 |
| 高 8 | 客户端进房 replay/建房路径与 usePlayedCards 2 人不累积遗漏 | T7 补 replay 带容量、createAndJoin、usePlayedCards 2 人不累积测试 |
| 低 1 | Ddz2Session 字段清单不完整 | T1 接口已含完整基类字段；`finish()`/`dealDdz2Cards` 约定补入实现 |
| 低 2 | 第 3 次流局 decisions 清理口径 | T1 随机地主分支清空 decisions/grabCount/letCount/bidMultiplier 并测试 |
| 低 3 | admin 计数/notes 锚点/probe 断言范围 | T3 明确 BOOL_KEYS/entries 计数、notes 不插入切片区间、probe 限定 rooms 面板 |
| 低 4 | 房间/用户旧夹具潜在冲突 | T4/T6 实现前先跑既有夹具并同步（config-cache 真例、record-outbox 形状、records fake 独立） |
| 低 5 | 文档/注释零散 125/115 同步 | T3/T8 列入 platform-config.entity/client-config 注释、mahjong.md、shared lint 冲突验证 |


---

## 执行与验证记录（2026-12-16）

- T1→T8 全部实现并逐任务提交（`git log f022ee3..HEAD`）。
- 追加代码审查修复提交（Important 3 项 + Minor 4 项，详见 spec §12）。
- 验证证据见 spec §12「验证记录」；环境限制：user-service 两个 auth 测试因本机缺 bcrypt 原生二进制无法加载、client app-endpoint 测试在 jsdom import .mjs 报 SyntaxError（均为改动前既有环境问题）；真栈 conformance/browser-e2e 未运行（无 Docker 真栈），已登记缺口。
