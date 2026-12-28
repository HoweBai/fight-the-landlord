# 广东推倒胡二人场（微乐口径：买马 + 鬼牌）实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (native) or
> superpowers:subagent-driven-development to implement this plan task-by-task. Steps use
> checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在现有 `mahjong/tdh` 玩法内支持 2 人场，并按微乐广东推倒胡口径加入买马与鬼牌，4 人场行为零变化。

**Architecture:** 同一 `GameType=mahjong`、`variant='tdh'` 下把全部座位运算按 `playerCount: 2 | 4`
参数化；2 人默认规则放在 `tdh.twoPlayer` 覆盖块（五级合并优先级），4 人强制关闭鬼牌/买马；
鬼牌与买马为二人专属；花牌 `s=5` 与 38 位编码仅在 `ghost.mode='flowers'` 上下文出现；全部改动按
C1→C5 切片小步提交、每步 TDD。

**Tech Stack:** TypeScript monorepo（pnpm/turbo）、Vitest、NestJS（game/room/config/user-service）、
uni-app/Vue 3 客户端、TypeORM 迁移、conformance 驱动。

**Spec:** `docs/superpowers/specs/2026-12-28-guangdong-tuidaohu-two-player-design.md`（v0.2）

## Global Constraints

- 现有 4 人推倒胡**行为与默认规则字段值不变**；受影响的形状/键数/协议断言需同步更新，不得假绿。
- 规则唯一真源：`docs/games/guangdong-tuidaohu.md`，口径变更必须同步文档 + `doc-sync.test.ts`。
- 所有提交结尾：`Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。
- 每任务先写失败测试 → 跑红 → 最小实现 → 跑绿 → 提交；不夹带无关重构。
- 2 人开关 `game.mahjong.tdh.twoPlayerEnabled` 默认 false；4 人路径强制 `ghost.mode='none'`、`maCount=0`。
- 出站禁止泄露：牌墙、他人手牌、rngSeed、botId/skillLevel/thinkingSpeed、passedHu。
- 形状禁止猜测玩法：一切人数/变体判断按 `(gameType, variant, playerCount)` 显式分派。
- 发布顺序（§6 spec）：protocol/config-service → game-service/room-service/user-service/api-gateway → admin → 开开关。

## Review Focus（spec 隐含但单任务测试易漏的输入/故障面）

1. **旧会话/旧记录反序列化**：缺 `playerCount` 的麻将会话必须归 4（不能落通用 3），缺新规则字段必须归一默认。
2. **非 tdh 变体伪造 2 人**：直接调 RPC/匹配/建房 `playerCount=2 + variant=xzdd|xzdd_hz|sx` 必须被拒。
3. **鬼牌全手牌死锁**：4 副露 + 手牌全鬼（或摸到只剩鬼）时自动决策/超时/手动出牌都必须能推进。
4. **买马与抢杠/零和**：抢杠买马只付 1 份马分，`computeMahjongSettlement` 的 `apply`/`raw` 必须都含 `ma`。
5. **38 位花牌泄漏**：其他变体/副露/countTiles(34) 收到花牌必须显式拒绝或走 38 路径，不得撞型或抛未捕获异常。

---

## 切片 C1：二人核心（无鬼/无马）

### Task 1: 协议人数放宽与出站校验参数化

**Files:**
- Modify: `packages/protocol/src/mahjong/types.ts`（`playerCount: 2 | 4`：PlayerView/Settlement/RecordEnvelope/RecordView）
- Modify: `packages/protocol/src/game.ts`（`GAME_META.mahjong.supportedPlayerCounts = [2, 4]`）
- Modify: `packages/protocol/src/validate.ts`（`assertMahjongPlayerView`/`assertMahjongSettlement` 按 `v.playerCount ∈ {2,4}` 校验所有数组长度/座位范围；`validateRecordMoneyDelta` 变体感知）
- Test: `packages/protocol/src/mahjong/two-player-protocol.test.ts`（新建）

**Interfaces:**
- Produces: `parseMahjongPlayerCount(value: unknown): 2 | 4`（放 `mahjong/types.ts`）；校验器按 `N = v.playerCount`。
- Consumes: 既有 `Tile`/`MahjongPlayerView` 形状。

- [ ] 写失败测试：2 人最小 view（`cardCounts.length=2`、`trustees/melds/discards/isOut/lackSuits.length=2`）经 `validateOutbound` 通过；
  `scoreChanges.length=2` 的 2 人结算通过；`playerCount=3` 拒绝；2 人 view 里数组长度 4 拒绝。
- [ ] 跑红：`pnpm -C packages/protocol test -- two-player-protocol`
- [ ] 放宽类型与 `GAME_META`，把两校验器里所有 `4` 改为 `const n = v.playerCount as number` 并校验 `n===2||n===4`。
- [ ] 跑绿 + 更新 `game.test.ts` 的 `supportedPlayerCounts` 断言。
- [ ] 提交 `feat(protocol): 麻将协议支持 playerCount 2 与出站校验参数化`

### Task 2: tdh 规则 `twoPlayer` 覆盖块与 resolve

**Files:**
- Modify: `packages/protocol/src/mahjong/tdh-rules.ts`
- Test: `packages/protocol/src/mahjong/tdh-rules.test.ts`

**Interfaces:**
- Produces: `TdhGhostRules`（mode/discardable/fullGhostsHu/noGhostMultiplier/manGuiFan）、`TdhTwoPlayerRules`
  （`drawWallLeft?`, `refundGangOnDraw?`, 旧开关可选覆盖 + `maCount?` + `ghost?`（深合并））、
  `DEFAULT_TDH_TWO_PLAYER_RULES`、`resolveTdhRulesForPlayerCount(rules: TdhRulesConfig, playerCount: 2 | 4): TdhEffectiveRules`
  （生效对象：基础字段 + `ghost: TdhGhostRules` + `maCount: number`；4 人强制 `ghost.mode='none'`、`maCount=0`）。
- `TdhRulesConfig` 增 `twoPlayer?: TdhTwoPlayerRules`；`DEFAULT_TDH_RULES.twoPlayer = DEFAULT_TDH_TWO_PLAYER_RULES`。

- [ ] 写失败测试：默认 2 人 resolve = `{drawWallLeft:4, refundGangOnDraw:true, ghost.mode:'flowers', maCount:4}` 且继承基础番表；
  4 人 resolve = 基础值且 `ghost.mode='none'`, `maCount=0`；`twoPlayer:{drawWallLeft:6,ghost:{mode:'baiBan'}}`
  深合并（其余 ghost 字段保留默认）；未知键/越界枚举抛 `ProtocolError`。
- [ ] 跑红 → 实现解析与 resolve → 跑绿。
- [ ] 提交 `feat(protocol): tdh 规则增加 twoPlayer 覆盖与 resolve`

### Task 3: 共享引擎 2 人参数化

**Files:**
- Modify: `packages/shared/src/mahjong/tdh/{deck,session,claims,actions,settle}.ts`、`packages/shared/src/mahjong/session.ts`
- Test: `packages/shared/src/mahjong/tdh/two-player.test.ts`（新建）

**Interfaces:**
- `dealTdh(random, testWall?, playerCount = 4): TdhDeal`（`N×13 + 余牌墙`；testWall 校验 136）；
  `CreateMahjongSessionInput` 增 `playerCount?: 2 | 4`；`MahjongSession.playerCount` 写实际 N；
  `tdhSortByDistance(fromSeat, seats, playerCount = 4)`；`tdhSeatDistance(from, seat, n)`。
- 抢杠：`per * (N - 1)`；`addGangEvent` 其余玩家 = `players.filter(p => p.seat !== seat)`；
  `settleTdh` `deltas = new Array(N).fill(0)`、`playerCount: N`；`sx/deck.ts` `dealSx` 缺省仍 4 人。

- [ ] 写失败测试：2 人 session 牌墙 110、庄家 ∈ {0,1}、下家 `(0+1)%2=1` 轮转；2 人自摸对手付 `底×mult`；
  补杠/暗杠仅对手 1 个 payer；明杠 payer 为点杠者；抢杠被抢者付 `底×mult×1`（4 人单测仍 `×3`）；
  2 人结算 `scoreChanges.length=2` 零和；4 人既有测试全绿。
- [ ] 跑红 → 实现 → 跑绿（`pnpm -C packages/shared test -- two-player` + `tdh.test`）。
- [ ] 提交 `feat(shared): 推倒胡引擎支持 2 人座位参数化`

### Task 4: game-service runtime/view/record 2 人

**Files:**
- Modify: `packages/game-service/src/games/mahjong/{runtime,view,record}.ts`、`packages/game-service/src/game/game.service.ts`
- Test: `packages/game-service/test/tdh-two-player.test.ts`（或现有 mahjong 测试文件旁新建）

**Interfaces:**
- `MahjongRuntime.create` 接受 `playerCount ∈ {2,4}`；非 tdh 变体 2 人抛错；tdh+2 调
  `resolveTdhRulesForPlayerCount(...,2)` 写入 session.rules。
- `buildAllMahjongViews(session)` 返回 `session.players.map(p => buildMahjongView(session, p.seat))`；
  view 所有 `%4`/`[0,1,2,3]`/`playerCount:4` 按 N；`record.ts` 同样。
- `loadSession` 麻将会话缺 `playerCount` 补 4（不走通用 3），并归一 tdh 新字段。

- [ ] 写失败测试：2 人 tdh 开局 buildAllViews 长度 2、`playerCount:2`、不含牌墙/他人手牌；2 人动作/结算 record
  `playerCount:2`、`scoreChanges` 2 条；xzdd+2 人 create 抛错；旧会话（无 playerCount）加载后为 4。
- [ ] 跑红 → 实现 → 跑绿。
- [ ] 提交 `feat(game-service): 麻将 runtime/view/record 支持 tdh 2 人`

### Task 5: config-service / room-service 变体感知 2 人门控

**Files:**
- Create: `packages/config-service/src/migrations/<ts>-MahjongTdhTwoPlayerConfig.ts`（种子 `game.mahjong.tdh.twoPlayerEnabled=false`）
- Modify: `packages/protocol/src/config.ts`（新键 + `ClientGameVariantConfig.supportedPlayerCounts?`）
- Modify: `packages/config-service/src/config/client-config.controller.ts`（顶层 mahjong `supportedPlayerCounts` 仍 `[4]`；`variants.tdh.supportedPlayerCounts = [4]` 或 `[2,4]`）
- Modify: `packages/room-service/src/config/config-cache.service.ts`（`supportsRoomPlayerCount(gameType, playerCount, variant?)`；`mahjongTdhTwoPlayerEnabled()`）
- Modify: `packages/room-service/src/rooms/rooms.service.ts`、`match/match.service.ts`、`gateway/message.router.ts`（5 个调用点传 variant；匹配队列非 tdh 2 人拒绝）
- Test: `packages/room-service/test/*two-player*`、`packages/config-service/test/client-config.test.ts`

**Interfaces:**
- `ConfigKey` 增 `'game.mahjong.tdh.twoPlayerEnabled'`（键数 176→177）。
- `ConfigCacheService.supportsRoomPlayerCount(gameType: GameType, playerCount: number, variant?: MahjongVariant): boolean`；
  默认 variant=xzdd；mahjong+2 仅 `variant==='tdh' && twoPlayerEnabled` 为真。

- [ ] 写失败测试：新键默认 false；config client `variants.tdh.supportedPlayerCounts=[4]`（关）/`[2,4]`（开），顶层
  `games.mahjong.supportedPlayerCounts=[4]` 不变；`supportsRoomPlayerCount('mahjong',2,'tdh')` 随开关；variant 缺省/xzdd/sx 均为 false；
  xzdd/xlch/sx/hz 建房/入队 2 人被拒。
- [ ] 跑红 → 实现/迁移 → 跑绿（同步 config 键数测试）。
- [ ] 提交 `feat(config,room): 推倒胡 2 人入口开关与变体门控`

### Task 6: user-service 与房间记录 2 人

**Files:**
- Modify: `packages/user-service/src/rpc/record.rpc.controller.ts`、`records/records.service.ts`、`records/records.controller.ts`
- Modify: `packages/room-service/src/gateway/ws.gateway.ts`、`gateway/record-outbox.service.ts`、`currency/settle.service.ts`（形状校验按 N）
- Test: `packages/user-service/test/*mahjong-2p*`

**Interfaces:**
- `invalidMahjongReason`：`result.playerCount ∈ {2,4}`、`seats.length === N`、`scoreChanges.length === N`、
  `dealerSeat/seat/huHistory.seat ∈ 0..N-1`；`persistMahjong` 写实际 `player_count`；`toMahjongDto` 读 `row.player_count`。

- [ ] 写失败测试：2 人记录 write 通过并落库 `player_count=2`，回读 `playerCount:2`；2 人记录带 4 座/座位 2 拒绝；
  历史 query `playerCount=2` 过滤麻将 2 人记录；旧 4 人记录兼容。
- [ ] 跑红 → 实现 → 跑绿。
- [ ] 提交 `feat(user,room): 麻将记录与结算支持 2 人`

### Task 7: 客户端 2 人入口/牌桌/历史

**Files:**
- Modify: `apps/client/src/gameModes.ts`（`CLIENT_TABLE_PLAYER_COUNTS.mahjong=[2,4]`）
- Modify: `apps/client/src/stores/game.ts`（`resolveActivePlayerCounts(variant)` 读 `variants[v].supportedPlayerCounts ?? games.mahjong.supportedPlayerCounts`；默认优先 `defaultPlayerCount`（4））
- Modify: `apps/client/src/pages/game/game.vue`（2 人选项/提示、`resolveJoinPlayerCount` 支持麻将 tdh 2 人、payload 带 playerCount）
- Modify: `apps/client/src/components/table/mahjong/MahjongBoard.vue` + layout（`playerCount===2` 上下两家布局）、`components/MahjongSettlement.vue`、历史页
- Test: `apps/client/test/mahjong-two-player*.test.ts`

**Interfaces:**
- 客户端 `playerCount` 选择仅当服务端下发；旧服务端无 2 时不显示 2；进入 2 人 tdh 房 join 携带 `playerCount=2`。
- `MahjongBoard` 在 2 人时只渲染自己（下）与对手（上），无左右家/底分位。

- [ ] 写失败测试：store 选择 tdh 时人数选项 = [2,4]（开关开）且默认 4；关时 [4]；xdzz 恒 [4]；
  2 人牌桌渲染上/下两家无左右；2 人结算/历史卡片显示 2 人；join payload 带 playerCount=2。
- [ ] 跑红 → 实现 → 跑绿（`pnpm -C apps/client test` + `lint`）。
- [ ] 提交 `feat(client): 广东推倒胡 2 人入口与牌桌`

---

## 切片 C2：买马

### Task 8: 协议与共享买马引擎

**Files:**
- Modify: `packages/protocol/src/mahjong/types.ts`（`ma` 事件、`maResult` view/settlement/record）
- Modify: `packages/shared/src/mahjong/tdh/{actions,settle,score}.ts`、新建 `packages/shared/src/mahjong/tdh/ma.ts`
- Test: `packages/shared/src/mahjong/tdh/ma.test.ts`

**Interfaces:**
- `maGroupOfTile(tile: Tile): 0 | 1 | 2 | 3 | null`（1/5/9+东=0；2/6+南/中=1；3/7+西/发=2；4/8+北/白=3；花牌=null）
- `resolveTdhMa(session): { tiles: Tile[]; hitsBySeat: Array<{seat, hitCount}> }`（只读 `wall.slice(0, min(maCount, wall.length))`）
- `finishTdh` 在 `reason==='win' && maCount>0` 时单次生成 `maResult` 并推 `ma` 事件（payer 集合同 hu 事件，每人 `baseScore*hitCount`）。
- `MahjongScoreEvent` 增 `{ kind:'ma'; seq; seat; tiles: Tile[]; hitCount: number; payers: Array<{seat, amount}> }`；
  `MahjongPlayerView`（ended）与 `SettlementResult` 增 `maResult`。

- [ ] 写失败测试：2 人自摸方为庄/对手时分别用组 0/1 计中马（`1/5/9/东` vs `2/6/南/中`）；组 2/3 马牌不中；花牌不中；
  牌墙不足只取现有且 wallCount 不变；hitCount=0 无 `ma` 事件但有 `maResult`；结算零和；4 人路径无 ma（强制关）。
- [ ] 跑红 → 实现 → 跑绿。
- [ ] 提交 `feat(shared): 推倒胡二人场买马计分与事件`

### Task 9: 资金/记录/视图买马贯通

**Files:**
- Modify: `packages/room-service/src/currency/settle.service.ts`（`apply`/`raw` 均加 `ma`）、`packages/room-service/src/gateway/{ws.gateway,record-outbox.service}.ts`
- Modify: `packages/user-service/...`（`maResult` 落库/读取，见 C4 迁移也可提前加列）
- Modify: `packages/protocol/src/validate.ts`（`ma` 事件与 `maResult` 形状校验）
- Test: `packages/room-service/test/*ma*`、`packages/protocol/test`

**Interfaces:**
- `RecordWriteRequest.maResult?`；`assertMahjongSettlement` 校验 `ma` 事件的 seat/payers 范围与 `hitCount` 非负。

- [ ] 写失败测试：含 `ma` 事件的 2 人结算经 `computeMahjongSettlement` `apply`+`raw` 通过、scoreChanges 与 events 一致；
  篡改 ma 金额触发 mismatch；出站校验拒绝非法 ma 事件/ended 前出现 maResult。
- [ ] 跑红 → 实现 → 跑绿。
- [ ] 提交 `feat(room,protocol): 买马结算与资金对账贯通`

### Task 10: 客户端买马展示

**Files:**
- Modify: `apps/client/src/components/MahjongSettlement.vue`、牌桌/历史相关组件与类型
- Test: `apps/client/test/mahjong-ma.test.ts`

**Interfaces:**
- 结算面板显示马牌列表与「中马 × N」加分行；历史记录显示同样信息（缺字段旧记录不渲染）。

- [ ] 写失败测试：2 人结算带 maResult 渲染马牌与中马数；无 maResult 不渲染；`ma` 事件行有文案。
- [ ] 跑红 → 实现 → 跑绿。
- [ ] 提交 `feat(client): 买马结算展示`

---

## 切片 C3：鬼牌（非花牌模式）

### Task 11: 鬼牌协议字段与规则解析

**Files:**
- Modify: `packages/protocol/src/mahjong/tdh-rules.ts`（`TdhGhostRules` 严格解析：mode 枚举、discardable/fullGhostsHu bool、noGhostMultiplier 1..10、manGuiFan 1..64）
- Modify: `packages/protocol/src/mahjong/types.ts`（`ghostTypes?: number[]`、`ghostIndicator?: Tile` view/record/session 类型）
- Test: `packages/protocol/src/mahjong/tdh-rules.test.ts`

**Interfaces:**
- `ghostTypes` 语义：排序去重牌型 id；`none` 省略/空；`baiBan=[33]`、`hongZhong=[31]`、`flowers=[34,35,36,37]`、`fan/fanDouble` 1~2 个常规 id。

- [ ] 写失败测试：六种模式解析/默认值/非法枚举/越界拒绝；`resolveTdhRulesForPlayerCount` 2 人默认 `flowers` + ghost 子字段默认。
- [ ] 跑红 → 实现 → 跑绿。
- [ ] 提交 `feat(protocol): 推倒胡鬼牌规则字段与严格校验`

### Task 12: 鬼牌万能胡牌分解与计分

**Files:**
- Create: `packages/shared/src/mahjong/tdh/ghosts.ts`
- Modify: `packages/shared/src/mahjong/tdh/{hu,score,deck,session}.ts`、`packages/shared/src/mahjong/ting.ts`
- Test: `packages/shared/src/mahjong/tdh/ghost.test.ts`

**Interfaces:**
- `ghostTypesForRules(rules, indicator?): number[]`；`nextTileType(t, step): number`（循环规则）。
- `tdhHuDecompositions(hand, melds, ghost?: { ghostTypes: readonly number[] })`：无鬼快路径不变；
  有鬼剥离鬼牌计数并有效牌 ≤4 枚举；`TdhDecomposition` 增 `effectiveCounts?: number[]`（34）供特征计算；七对/十三幺同样给出。
- `TdhHuContext` 增 `ghostTypes?: readonly number[]`；`deriveTdhFeatures` 用有效牌；`scoreTdhFeatures` 加无鬼倍率；
  满鬼候选：手牌鬼数 ≥4 且 `fullGhostsHu` ⇒ base `manGuiFan` + `满鬼×N`。
- `tdhTingTiles(hand, melds, rules, ghost?)` 含仍可能摸到的鬼牌；`tdhTingResult(..., ghost?)`。

- [ ] 写失败测试：`fan` 指示牌循环（9→1、白→东）、双鬼类型；1 鬼补顺子/刻子/将；无效替代（有效牌 >4）拒绝；
  七对带鬼（含豪华七对有效四张）、十三幺带鬼；清一色/混一色/字一色/碰碰胡按有效牌判定；无鬼 ×2 仅无鬼牌时；
  满鬼直接胡分值；听牌枚举；`fanDouble` 最坏手牌性能 < 100ms。
- [ ] 跑红 → 实现 → 跑绿。
- [ ] 提交 `feat(shared): 推倒胡鬼牌万能分解与计分`

### Task 13: 鬼牌交互限制与自动决策

**Files:**
- Modify: `packages/shared/src/mahjong/tdh/{claims,actions}.ts`
- Modify: `packages/game-service/src/games/mahjong/view.ts`
- Test: `packages/shared/src/mahjong/tdh/ghost-actions.test.ts`、`packages/game-service/test/*ghost*`

**Interfaces:**
- 所有 helper 增 `ghostTypes` 参数并剔除鬼牌：`tdhChiOptions/tDhChiResponseValid/tdhCanPeng/tdhCanGangFromDiscard/tdhRobKongCandidates/tdhCheckHu`；
  `tdhClaimCandidatesFor` 遇鬼牌弃牌返回 `[]`；视图 `claimsForMeTdh`/杠候选同口径。
- `discard`：鬼牌不可打；例外：手牌全部为鬼时允许（记死牌，不产生 claim）；`autoTdhAction` 跳过鬼牌，能自摸（含满鬼）则胡；
  手牌全鬼时按例外出鬼；`timeoutTdh` 同步。
- view 输出 `ghostTypes`、`ghostIndicator`（仅公开字段）。

- [ ] 写失败测试：`allowChi=true` + `fan` 鬼牌手牌不出吃候选；鬼牌弃牌（discardable=true）无人可胡/碰/杠；
  4 副露 + 2 鬼手牌自动决策可出鬼并推进；auto 跳过鬼并优先满鬼自摸；视图鬼牌字段正确、不泄漏牌墙。
- [ ] 跑红 → 实现 → 跑绿。
- [ ] 提交 `feat(shared,game-service): 推倒胡鬼牌交互与自动决策`

### Task 14: 客户端鬼牌（非花牌）展示

**Files:**
- Modify: `apps/client/src/components/table/mahjong/MahjongTile.vue`（鬼角标）、`MahjongPlayActions.vue`/board（鬼牌禁用出牌、无牌可打例外、满鬼胡按钮）
- Test: `apps/client/test/mahjong-ghost.test.ts`

**Interfaces:**
- 视图 `ghostTypes` 命中的手牌渲染鬼角标；`ghostIndicator` 展示翻鬼指示牌。

- [ ] 写失败测试：ghostTypes 手牌显示角标；鬼牌不可选中出牌（全鬼例外允许）；满鬼显示胡按钮；指示牌展示。
- [ ] 跑红 → 实现 → 跑绿。
- [ ] 提交 `feat(client): 推倒胡鬼牌展示与操作限制`

---

## 切片 C4：花牌 `flowers` + 38 位编码 + 记录迁移

### Task 15: 协议花牌 `s=5` 与 38 位编码

**Files:**
- Modify: `packages/protocol/src/mahjong/tile.ts`（`isTile` 增 s=5 r1..4；`tileType` 34..37；`tileFromType`；`MAHJONG_TILE_TYPES_WITH_FLOWERS=38`；`MAHJONG_FLOWER_NAMES`；`tileLabel`）
- Modify: `packages/protocol/src/validate.ts`（`tileMode`/variant 校验：仅 tdh+flowers 上下文允许 s=5；副露拒绝花牌；其他变体拒绝）
- Test: `packages/protocol/src/mahjong/tile-tdh.test.ts`（更新 s=5 断言）、新建 `flower-tile.test.ts`

**Interfaces:**
- `countTiles/tilesFromCounts/encodeMahjongHand/decodeMahjongHand` 类型参数 `27 | 34 | 38`；38 位下标 34..37 计数 ≤1。

- [ ] 写失败测试：花牌编码/解码 38 位往返、>1 拒绝；34/27 长度旧行为不变；其他变体/副露带花牌拒绝（含 sx）。
- [ ] 跑红 → 实现 → 跑绿。
- [ ] 提交 `feat(protocol): 花牌 s=5 与 38 位手牌编码`

### Task 16: 38 牌链路（引擎/视图/机器人）

**Files:**
- Modify: `packages/shared/src/mahjong/tdh/{deck,session,hu,score,actions,settle}.ts`
- Modify: `packages/game-service/src/games/mahjong/{view,record}.ts`
- Test: `packages/shared/src/mahjong/tdh/flowers.test.ts`、`packages/game-service/test/*flowers*`

**Interfaces:**
- `createTdhDeck('flowers')` 返回 140 张（追加 `s=5,r=1..4` 各 1）；`dealTdh` 允许 testWall 长度 140（flowers）；
  `ghostTypesForRules` flowers = [34,35,36,37]；视图/记录手牌编码按规则选 34/38；`countTiles(...,38)` 用于含花牌张量；
  听牌候选仍只枚举 34 常规牌 + 鬼牌候选（花牌类型不单独作为常规听牌张，但摸到花牌按鬼牌分解可胡）。

- [ ] 写失败测试：flowers 2 人发牌 140→牌墙 114→庄家摸后 113；含花牌手牌 view/ting/record/settle 全通过；
  4 人强制 flowers 关闭不生成 140；记录编码 38 位。
- [ ] 跑红 → 实现 → 跑绿。
- [ ] 提交 `feat(shared,game-service): 花牌 38 牌全链路支持`

### Task 17: 记录迁移与 38 位/新字段持久化

**Files:**
- Create: `packages/user-service/src/migrations/<ts>-MahjongTwoPlayer.ts`（`hand/final_hand varchar(38)`；`game_records_mahjong` 加 `ghost_types json NULL`、`ghost_indicator json NULL`、`ma_result json NULL`；up/down）
- Modify: `packages/protocol/src/rpc.ts`（`RecordWriteRequest` 增 `ghostTypes?/ghostIndicator?/maResult?`）
- Modify: `packages/room-service/src/gateway/{ws.gateway,record-outbox.service}.ts`
- Modify: `packages/user-service/src/rpc/record.rpc.controller.ts`、`records/records.service.ts`
- Test: `packages/user-service/test/*mahjong-2p-flower*`

**Interfaces:**
- `invalidMahjongReason`：tdh 手牌长度允许 34/38（38 时花牌位 ≤1）；新字段形状校验；`persistMahjong` 写 `player_count` 与新列；`toMahjongDto` 返回 `playerCount/ghostTypes/ghostIndicator/maResult`。

- [ ] 写失败测试：38 位 flowers 记录写入/回读；旧 34/27 位兼容；新列读写；非法花牌位计数拒绝；迁移 up/down。
- [ ] 跑红 → 实现 → 跑绿。
- [ ] 提交 `feat(user-service): 麻将记录支持 2 人、38 位与鬼牌/买马字段`

### Task 18: 客户端花牌渲染与 conformance 驱动参数化

**Files:**
- Modify: `apps/client/src/components/table/mahjong/MahjongTile.vue`（s=5 文字牌面：梅/兰/竹/菊 + 鬼角标）、测试 `mahjong-tdh-client.test.ts`
- Modify: `tools/conformance/src/lib/mahjong-driver.ts`（`playerCount` 参数化、`pickDiscardTile` 跳过鬼牌/无牌可打）
- Create/Modify: `tools/conformance/src/slices/slice-*.ts`（tdh 2 人切片）与键集 baseline 177
- Test: client 单测、conformance 编译/本地驱动测试

**Interfaces:**
- `MahjongTile` 不再对 `{s:5,r:1}` 回退牌背；花牌显示「梅／兰／竹／菊」。
- 驱动支持 `playerCount=2` 的建房/入座/客户端数量/超时；鬼牌弃牌策略。

- [ ] 写失败测试（client 花牌渲染；conformance 驱动 2 人 payload/跳过鬼牌纯函数）。
- [ ] 跑红 → 实现 → 跑绿。
- [ ] 提交 `feat(client,conformance): 花牌渲染与 2 人 conformance 驱动`

---

## 切片 C5：后台 / 文案 / 门禁收尾

### Task 19: 后台规则表单与开关

**Files:**
- Modify: `packages/protocol/src/mahjong/admin-rules-form...`（tdh 表单定义：enum/select 与嵌套 `ghost/twoPlayer` 字段类型）
- Modify: `admin/app.js`（`buildTdhRulesEditor` 支持 ghost/twoPlayer 嵌套渲染与保存）
- Modify: `admin` 场次开关页/`scripts/admin-tdh-rules-form-probe.mjs`
- Test: `packages/protocol/src/mahjong/admin-tdh-rules-form.gate.test.ts`、admin 探针/`verify:admin`

**Interfaces:**
- 新分组「鬼牌 / 买马 / 二人场」；`twoPlayerEnabled` 在 tdh 场次开关；保存严格保留未知字段（既有约定）。

- [ ] 写失败测试/探针：表单包含新字段与枚举选项；提交非法枚举被拒；`verify:admin` 键计数 177 通过。
- [ ] 跑红 → 实现 → 跑绿。
- [ ] 提交 `feat(admin): 推倒胡鬼牌/买马/二人场规则表单与开关`

### Task 20: 规则文档、动态摘要与 doc-sync

**Files:**
- Modify: `docs/games/guangdong-tuidaohu.md`（增补二人场/鬼牌/买马/退杠/抢杠份数/来源与平台口径；更新首版不做）
- Modify: `packages/protocol/src/mahjong/rule-summary.ts`（`buildMahjongRuleSummary` 按人数/生效规则渲染）
- Modify: `packages/shared/src/mahjong/doc-sync.test.ts`、`docs/games/mahjong.md`（键数 177 等）
- Modify: 客户端规则介绍调用点与测试

**Interfaces:**
- `buildMahjongRuleSummary(rules, variant?, playerCount?)` 缺省行为不变；2 人+tdh 渲染 2 人/140 张/鬼牌/买马/退杠文案。

- [ ] 写失败测试：2 人 tdh 摘要含「2 人/鬼牌/买马/退杠」；4 人摘要不变；doc-sync 新锚点；键数 177。
- [ ] 跑红 → 实现 → 跑绿。
- [ ] 提交 `docs,client: 推倒胡二人场规则文档与动态摘要`

### Task 21: 全量验证与 conformance 收尾

**Files:**
- Modify: 键集 baseline、受影响的 config/admin/user 测试断言
- Test: 全量

- [ ] 跑 `pnpm -C packages/protocol test`、`pnpm -C packages/shared test`、`pnpm -C packages/game-service test`、`pnpm -C packages/room-service test`、`pnpm -C packages/config-service test`、`pnpm -C packages/user-service test`、`pnpm -C apps/client test`、`pnpm -C apps/client run lint`、`pnpm verify:admin`。
- [ ] 跑 `pnpm test` / `pnpm lint`（或对应 workspace 全量），记录失败与修复。
- [ ] 真栈/conformance 2 人切片（如环境允许）；否则记录未跑原因。
- [ ] 提交 `test: 推倒胡二人场全量验证收尾`

---

## 执行约定

- 每个 Task 完成即勾选并提交；切片边界合并检查（C1 完成后跑一次全相关包测试）。
- 遇到 spec 未覆盖的实现细节：按既有代码模式做最小决定并写入提交信息/计划备注；涉及产品口径回问用户。
- 最终按 dev-process §7 派独立 reviewer 审 `BASE..HEAD` diff（代码审查），Critical/Important 必修。

---

## 计划审查记录（第 1 轮，2026-12-28，独立 reviewer）

结论：初版 6 阻断 + 11 高；已按以下处置修订执行口径（实现时以此处为准）：

- **阻断-1（切片顺序与默认值）**：`DEFAULT_TDH_TWO_PLAYER_RULES` 分阶段落地：C1 仅 `drawWallLeft=4`、
  `refundGangOnDraw=true`（`ghost.mode='none'`、`maCount=0`）；C2 增 `maCount=4`；C4 增 `ghost.mode='flowers'`。
- **阻断-2（生效规则类型）**：`TdhRulesConfig` 增 `ghost: TdhGhostRules`、`maCount: number`、`twoPlayer: TdhTwoPlayerRules`
  （`parseTdhRules` 严格解析/归一）；`resolveTdhRulesForPlayerCount` 返回完整 `TdhRulesConfig` 并写入 `session.rules.tdh`
  （4 人强制 `ghost.mode='none'`、`maCount=0`），reload/snapshot 解析天然兼容。
- **阻断-3（生产侧投影）**：game-service `view.ts`/`record.ts` 在对应任务中明确输出 `ghostTypes/ghostIndicator/maResult`
  并补 `buildRecord(2p)` 与出站校验测试（Task 8/12/13/16 的 Files 含 view.ts/record.ts）。
- **阻断-4（好友房覆盖）**：Task 5 增补 `packages/protocol/src/room-rules.ts` 白名单/深合并：tdh override 允许
  `maCount`、`ghost.mode`；`mergeMahjongRoomRules` 深合并 `ghost`/表对象；`resolveTdhRulesForPlayerCount` 在 room override 之后调用；
  补优先级测试（base < 2p 默认 < storedTwoPlayer < roomOverrides）。
- **阻断-5（花牌校验上下文）**：`MahjongSettlementResult`/`RecordWriteRequest`/记录信封增可选 `ghostTypes?: number[]`；
  `validate.ts` 的 `TileMode` 拆分为 `sichuan | sichuan_hz | tdh34 | tdh38`（tdh38 仅当 `ghostTypes` 含 34..37 或 view 规则为 flowers）；
  花牌禁止出现在副露、其他变体（含 sx）。Client action 校验仅 tdh 且带 flowers 规则上下文时允许 s=5。
- **阻断-6（迁移前置）**：新增迁移统一放在 C2 Task 9：一次性扩 `hand/final_hand varchar(38)` 并增
  `ghost_types/ghost_indicator/ma_result` 可空列；down 回退 `varchar(34)` 并删列；C4 Task 17 只做 38 位校验/读写，不重复定义。
- **高-1..11**：`supportsPlayerCount` 所有调用点变体感知（`rpc.ts` 的 `RecordMoneyDeltaRequest` 增 variant、
  `game.service.ts` startGame、`match.service.ts` 解析、config client 顶层显式 `[4]`）；旧客户端加入 2 人 tdh 房守卫 +
  `useGameSession.ts`/matched join/手输房号重试；新配置键同步清单（probe/SEED/176→177/verify-admin-static/CONFIG_NOTES/IA/controls/
  `GAME_BOOLEAN_KEYS`）；admin 真实路径 `admin/app.js` + probe + verify-admin-static；`tdhHuDecompositions` 增规则参数、
  `dedup` 含有效牌计数、`TdhHandFeatures` 增 `hasGhost/ghostCount`；`fan/fanDouble` 指示牌发牌/墙数/持久化契约；
  view/score/hu 全部 34→38 计数点；历史 controller 参数矩阵 + SQL 过滤；`settleTdh applyEvent` + 抢杠买马/流局无马/4 人无马测试；
  残留 `%4`/`[0,0,0,0]`/`pendingScoreChanges` 清单；Task 7 拆为入口/join、牌桌布局、结算/历史三任务（Files 补
  `useGameSession.ts`/`history.vue`/`net/rest.ts`/`mahjong-layout`）。
- **低-1..9**：删除无消费方 `parseMahjongPlayerCount` 或仅内部使用；`tdhSeatDistance(from, seat, n=4)` 默认值；
  去重 Task 2/11、Task 9/17；补 api-gateway 路径/好友房/2 人 outbound 越界/迁移 up-down/旧记录/dd2 回归测试；
  Task 17 down 回退 `varchar(34)`；`clone()` 深拷贝；doc-sync 锚点保留；conformance baseline 改具体断言；
  C1 末尾加 2 人最小 conformance/真栈 smoke（环境不允许则记录原因）。
