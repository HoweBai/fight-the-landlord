> ⚠️ 独立 2P 牌桌（MahjongBoard2P / mahjong-layout-2p）约束已被 `docs/superpowers/specs/2026-12-29-two-player-mahjong-ui-unify-design.md` 取代（统一复用 `MahjongBoard`）。

# 二人麻将（`ermj`）实现计划

> 执行方式：Native（本会话按 T1–T9 顺序 TDD 实现，每任务独立提交；用户已确认「按既定开发流程实现，注意节省 token」）。
> 规则/设计唯一依据：`docs/superpowers/specs/2026-12-28-ermj-two-player-mahjong-design.md`（v2.1，已批准）。
> 规则真源文档：`docs/games/ermj.md`（T1 产出，后续代码以其为准）。

**Goal:** 新增 `GameType=mahjong` + `MahjongVariant='ermj'` + `playerCount=2` 的二人麻将（64 张、微乐 52 番种加法计番、可吃碰杠、12 项可配规则），全入口开放（免费/金币/好友房/匹配/机器人），默认关暗上线。

**Architecture:** 镜像 `sx`/`tdh` 变体接入方式：新纯规则模块 `packages/shared/src/mahjong/ermj/` + 分派入口按 `variantOf(s) === 'ermj'` 分支；共享 4 座类型/校验放宽为 `playerCount: 2 | 4` 并用 `mahjongVariantPlayerCount` 锁配对；room-service 全房间冻结 `ermjRules` 4 键快照（照 sx）；admin 结构化规则表单；客户端独立 `MahjongBoard2P.vue` + `mahjong-layout-2p.ts`。

**Tech Stack:** TypeScript monorepo（pnpm + turbo）：protocol / shared / game-service / room-service / config-service / user-service / admin / apps/client（uni-app Vue3 + Vitest）/ tools/conformance。

## Global Constraints

- 不新增 `GameType`；不改现有 6 变体 4 人行为（4 人回归测试/golden 必须保持绿）。
- 牌张：64 张 = 万 `s=0,r=1..9` + 风 `s=3,r=1..4` + 箭 `s=4,r=1..3`；**禁止 `s∈{1,2}`**；手牌计数串 34 位、ermj 索引 9..26 必须为 `'0'`。
- 番种表固定 52 项（微乐番值：不求人/全带幺/胡绝张/双明杠=2 番、无 4 番档）；番表外一律不计；`F_actual`（门槛/判定用）与计分番 `F' = fanCap>0 ? min(F_actual, fanCap) : F_actual`（事件/结算/记录/展示全用 `F'`）。
- 牌张比较一律按 `s/r` 值相等（禁止对象引用 `===`，会话经 Redis JSON 往返）。
- `(variant, playerCount)` 配对：`mahjongVariantPlayerCount(ermj)=2`，其余变体=4；错配 fail-closed（service `12012` / 协议 `ProtocolError` / 入站 `ILLEGAL_ACTION 13001`）。
- `CONFIG_KEYS` 176→187；迁移时间戳 `1799800000000-MahjongErmjConfig.ts`；无新 DDL。
- 配置读写往返：`parseConfigValue`/`config-cache`/`client-config`/`rooms.start` 读规则走双形态 `parseMahjongRulesSnapshot`。
- `claim='chi'` 沿用 `MahjongClaimOption` 多条候选 `{claim:'chi', tile, tiles:[a,b]}`；杠闸 `wall.length > drawWallLeft`；过水锁 `ermjPassHuLocked` 摸牌步骤最先解锁；超时/托管/机器人共用 `decideErmjAutoAction`（响应窗口能胡即胡否则 pass）。
- 提交信息末尾：`Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`；每任务一 commit；TDD 红→绿。
- 验证命令：`pnpm -C packages/<pkg> test`；`pnpm -C apps/client test` + `pnpm -C apps/client run lint`；`pnpm verify:admin`（及 `verify:admin-config-tabs`/`verify:admin-mahjong-subtabs`/`verify:admin-ermj-rules`）；全量 `pnpm test`/`pnpm lint`。

## Review Focus

1. `lastWallDraw` 跨 JSON 序列化后的牌张相等与海底/流局判定（错用引用会静默失效）。
2. 流局 × 即时杠分 × 退杠的事件/零和（`pendingScoreChanges` 只 gang；refund 只在结算追加；`computeMahjongSettlement` 兼容）。
3. 旧客户端缺 `playerCount` 进/建/匹配 ermj 房：协议放行 → 服务层在占座/入队前 `12012`。
4. 规则配置双形态读写往返（admin PUT 4 键 → 规范化完整配置 → `/api/config` → config-cache → `rooms.start`）。
5. 客户端 4 座隔离：`MahjongBoard2P` 无左右槽/`%4`；结算 `endText`/未定缺；好友房表单 gate（ermj 不渲染成都表单、不发 `mahjongRules`）。

---

### Task 1: 规则文档 + 协议基础（variant / 规则对象 / 配置键）

**Files:**
- Create: `docs/games/ermj.md`；`packages/protocol/src/mahjong/ermj-rules.ts`
- Modify: `packages/protocol/src/mahjong/{variant,rules,sx-rules,room-rules,index}.ts`、`packages/protocol/src/config.ts`、`packages/protocol/src/mahjong/client-view.ts`、`docs/games/mahjong.md`（§8 计数 176→187/六→七变体）
- Test: `packages/protocol/src/mahjong/ermj-rules.test.ts`（新）；更新 `variant.test.ts`、`sx-protocol.test.ts`、`tdh-protocol.test.ts`、`config.test.ts`、`room-rules.test.ts`、`client-view.test.ts`、`packages/shared/src/mahjong/doc-sync.test.ts`（176/六变体/六列）

**Interfaces (Produces):**
- `variant.ts`: `MAHJONG_VARIANTS` 含 `'ermj'`；`MAHJONG_VARIANT_LABELS.ermj='二人麻将'`；`MahjongFlow` 含 `'ermj'`；`mahjongVariantPlayerCount(v: MahjongVariant): 2 | 4`。
- `ermj-rules.ts`: `ErmjRulesConfig`（12 字段，见 spec §2.1，`minFanToHu` 0..200/`fanCap` 0..999/`drawWallLeft` 0..32/`gangScores.*` 0..10）、`ErmjRulesInput`、`DEFAULT_ERMJ_RULES_CONFIG`、`DEFAULT_ERMJ_RULES_INPUT`、`parseErmjRules(v: unknown): ErmjRulesConfig`、`ermjRulesOf(rules): ErmjRulesConfig`、`ErmjRoomRulesOverrides`、`parseErmjRoomOverrides(v: unknown): ErmjRoomRulesOverrides`、`mergeErmjRules(base: MahjongRulesConfig, overrides: ErmjRoomRulesOverrides): MahjongRulesConfig`、`toErmjRulesInput(rules): ErmjRulesInput`。
- `rules.ts`: `MahjongPreset` 含 `'ermj'`；`MahjongRulesConfig.ermj?: ErmjRulesConfig`；`DEFAULT_ERMJ_RULES`（照 `DEFAULT_SHANXI_RULES` 逐字段中性旧值，不 spread 成都默认）；`parseMahjongRules` ermj 4 键分支（缺 `ermj` 补默认、`ermj:null`/未知键/越界抛错）；`parseMahjongRulesSnapshot` ermj 双形态（完整配置仅抽 4 键 / `ErmjRulesInput`）。
- `sx-rules.ts` `assertMahjongRulesVariant`：ermj 要求 `preset==='ermj' && rules.ermj` 且无 sx/tdh/hz；其他变体拒绝 ermj。
- `room-rules.ts`: `mahjongPresetMatchesVariant('ermj')=true`；`parseMahjongRoomOverrides('ermj', …)` 抛错。
- `config.ts`: 11 键（`game.mahjong.ermj.{enabled,freeRoomEnabled,goldRoomEnabled,friendRoomEnabled,freeBotFillEnabled,goldBotFillEnabled,entryMultiplier,rakePercent,sbrGoldEnabled,rules}` + `game.levels.mahjong.ermj`）入 `CONFIG_KEYS`（187）、布尔/抽水/门槛/levels/rules 分派（`game.mahjong.ermj.rules` 双形态解析 + preset/`ermj` 检查 + `assertMahjongRulesVariant`）；`ClientGameConfig.variants.ermj`。
- `client-view.ts`: `MahjongRulesClientView.ermj?` + 拷贝。

- [x] Step 1: 写 `docs/games/ermj.md`（用牌/发牌/行牌/胡牌牌型/52 番种逐项条件与不计关系/海底+末张+流局+杠真值表（含 N=0 与 N>0）/过水锁/即时杠分/超时/配置 12 字段/固定规则/不做清单）。
- [x] Step 2: 写失败测试（`ermj-rules.test.ts`：默认 12 字段、越界/未知键/null 拒、合并覆盖、`toErmjRulesInput`、`parseMahjongRules` 4 键/缺键补默认/`ermj:null` 拒/快照双形态、`mahjongVariantPlayerCount` 真值表；并同步 7 项/187 键/11 键后缀/六列→七列等既有锚点）。跑 `pnpm -C packages/protocol test` 确认红。
- [x] Step 3: 实现上述接口；同步 `CONFIG_KEYS` 计数断言（187）/变体列表断言（7）/doc-sync（读 `docs/games/ermj.md` 锚点：`52 番种`、`drawWallLeft`、`过水锁`、`即时杠分`、`ermj` 等）。
- [x] Step 4: `pnpm -C packages/protocol test` 与 `pnpm -C packages/shared test`（doc-sync）全绿。
- [x] Step 5: Commit `feat(protocol): ermj 变体、规则对象与配置键（T1）`。

---

### Task 2: 协议视图/校验/摘要/profile（2|4 座放宽）

**Files:**
- Modify: `packages/protocol/src/mahjong/{types,profile,rule-summary}.ts`、`packages/protocol/src/{validate,messages,views,rpc,game}.ts`
- Test: 新 `packages/protocol/src/mahjong/ermj-protocol.test.ts`；更新 `game.test.ts`、`mahjong.test.ts`（`:79` `supportedPlayerCounts` `[4]→[2,4]`）、`rule-summary.test.ts`、`profile.test.ts`（7 项，随本任务改 `profile.ts`）、`validate` 相关既有测试

**Interfaces (Produces):**
- `GAME_META.mahjong.supportedPlayerCounts=[2,4]`；`capabilitiesFor('mahjong',2)` 沿用麻将能力位。
- `MahjongPlayerView`/`MahjongSettlementResult`/`MahjongRecordEnvelope`/`MahjongRecordView` `playerCount: 2 | 4`。
- `validate.ts`: `tileModeOfVariant('ermj')='wan+honor'`（`assertTile` 拒 s∈{1,2}）；`mahjongPlayerCountOfVariant(variant)` 导出；视图/结算/记录数组长度=playerCount、全座位范围与去重校验（含 `winnerSeats/huazhuSeats/fanDetails/events(含 refund.toSeats/seq/ref)/pendingScoreChanges/activeSeats/tingSeats/declaredTing`）、`endReason` ermj 仅 `win|wallEmpty`、**仅 `variant==='ermj'` 时** meld 校验 kind 张数与吃=万连续顺子（非 ermj 原有行为与 hz 癞子分支保持不变，勿拒其它变体筒条吃）；`game.finished` 麻将载荷 `playerCount?: 2 | 4`（ermj 必带）；`room.match/join` 仅当 `playerCount` 存在时校验配对；`RecordMoneyDeltaRequest.variant?` 配对校验（麻将带 variant 校验配对；2 座无 variant 拒；非麻将带 variant 拒；4 座无 variant 兼容旧 xzdd）；`RoomInfo.ermjRules?: ErmjRulesInput`；`CreateRoomDto` 对应类型字段。
- `profile.ts`: `BASE_PROFILES` 第 7 项 `ermj`（`family:'ermj'`）；无 option profile。
- `rule-summary.ts`: `MAHJONG_ERMJ_RULE_SUMMARY` 静态全文；`buildMahjongRuleSummary`/`Compact` ermj 分支（基础 + 可配项动态段 + 超时）。
- `messages.ts`: `game.finished` 麻将 payload 加 `playerCount?: 2 | 4`。

- [x] Step 1: 写失败测试（ermj+2 合法、ermj+4/xzdd+2 拒；`wan+honor` 拒筒条；座位越界/重复拒；`record.finished` 缺 playerCount+ermj 拒；`room.match` 缺 playerCount 放行、带错配拒；`RecordMoneyDeltaRequest.variant` 配对三种负例；rule-summary 静态/动态含默认值与改配后摘要；profile 7 项；game.test/mahjong.test `[2,4]`）。跑红。
- [x] Step 2: 实现并同步既有测试锚点（variant.test 7 项、profile.test 7 项、game.test、tdh/sx-protocol fixture 不变）。
- [x] Step 3: `pnpm -C packages/protocol test` 绿；Commit `feat(protocol): ermj 视图校验 2|4 放宽与规则摘要（T2）`。

---

### Task 3: shared 纯规则引擎 A（牌堆 / 胡分解 / 52 番种计番）

**Files:**
- Create: `packages/shared/src/mahjong/ermj/{deck,hu,fan,score}.ts`（+ `index.ts`）、`packages/shared/src/mahjong/ermj/ermj-core.test.ts`、`packages/shared/src/mahjong/ermj/ermj-oracle.test.ts`
- Modify: `packages/shared/src/index.ts`（导出 `ermj`）

**Interfaces (Produces):**
- `deck.ts`: `ERMJ_SEATS=2`, `ERMJ_DEAL_SIZE=13`, `ERMJ_WALL_SIZE=64`, `createErmjDeck(): Tile[]`（16 种×4）, `dealErmj(random, testWall?): { hands: Tile[][]; wall: Tile[] }`（各 13 + 墙 38）。
- `hu.ts`: `ermjStandardDecompositions(hand, melds)`、`isErmjSevenPairs`、`isErmjLianQiDui`（1–7/2–8/3–9 万）、`isErmjJiuLianBaoDeng`（门清）、`ermjHuDecompositions`、`canErmjHu`。
- `fan.ts`: 52 番种 key 常量、`ERMJ_FAN_EXCLUSIONS`、`countErmjFeatures`（对单个分解+上下文计数/判定，返回命中 key 集合）。
- `score.ts`: `ErmjScoreInput = { hand: Tile[]; melds: MahjongMeldView[]; wonTile: Tile; winKind: 'selfDraw'|'discard'|'robKong'; winAfterKong: boolean; haiDi: boolean; visibleTiles: Tile[]; rules: ErmjRulesConfig }`；`ErmjScoreResult = { fan: number; cappedFan: number; items: string[]; keys: string[] }`；`scoreErmjBestHand(input): ErmjScoreResult`（多解取最大 + tie-break；`fan=F_actual`、`cappedFan=F'`；`items` 形如 `清一色×24` 降序）；`ermjTingTiles(hand, melds)`/`ermjTingResult(hand, melds, rules)`（`maxFan` 结构番按 `fanCap` 截断；听牌不按门槛过滤）。

- [x] Step 1: 失败测试：牌堆 64/发牌 13×13+墙 38/牌型只含万+字；胡分解（标准/七对含四张/连七对 3 段/九莲/非胡）；**52 番种逐项正例+反例+不计关系**（表驱动，至少覆盖每个番种 1 正 1 负）；多解取最大与 tie-break；封顶与 items；胡绝张（明示牌口径）/海底不计自摸/杠上开花+海底叠加/抢杠不计胡绝张；听牌枚举与 maxFan 截断；**独立 oracle/golden 对拍**（`ermj-oracle.test.ts`：独立实现的番种枚举器或固定牌例 golden 全集逐例断言 `fan/items`，覆盖标准型多解/副露/自摸点炮抢杠上下文）。跑红。
- [x] Step 2: 实现四个模块；`doc-sync` 已绿（Task 1 文档关键词）。
- [x] Step 3: `pnpm -C packages/shared test` 绿；Commit `feat(shared): ermj 牌堆/胡分解/52 番种计番（T3）`。

---

### Task 4: shared 纯规则引擎 B（会话/行牌/结算/自动决策 + 分派）

**Files:**
- Create: `packages/shared/src/mahjong/ermj/{claims,actions,session,settle,auto}.ts`
- Modify: `packages/shared/src/mahjong/ermj/index.ts`（导出 5 模块新增符号）、`packages/shared/src/mahjong/{session,actions,claims,settle,ting}.ts`（分派分支）、`packages/shared/src/mahjong/session.ts` 类型（可选 `lastWallDraw?`/`ermjPassHuLocked?`）
- Test: `packages/shared/src/mahjong/ermj/ermj-engine.test.ts`

**Interfaces (Produces):**
- `createErmjSession(input: CreateMahjongSessionInput): MahjongSession`（`playerCount: 2`, `variant:'ermj'`, 庄 `floor(random*2)` 摸第 14 张, 墙 37, `lastWallDraw:null`；**`input.testWall` 透传**）。
- `ermjCheckHu`/`ermjCanPeng`/`ermjCanGangFromDiscard`/`ermjChiOptions`/`ermjChiResponseValid`/`ermjClaimCandidatesFor`/`ermjRobKongCandidates`。
- `applyErmjAction`/`timeoutErmj`/`autoErmjAction`/`decideErmjAutoAction`：**函数签名与 `packages/shared/src/mahjong/actions.ts` 现有 `applyMahjongAction`/`timeoutMahjong`/`autoAction` 逐参对齐**（如 `applyMahjongAction(session, seat, action, random)`），不另造签名；`decideErmjAutoAction(session, seat)` 供 `autoErmjAction`/`timeoutErmj` 共用。
- `settleErmj(session): MahjongSettlementResult`（D8 分支与 F'、events gang/refund/hu、流局空数组）。
- 分派：`createMahjongSession`/`finishMahjong`/`applyMahjongAction`/`timeoutMahjong`/`autoAction`/`checkHu`/`canPeng`/`canGangFromDiscard`/`claimCandidates`/`isForcedHu`（false）/`settleMahjong`/`computeTing`/`tingTiles`/`tingResult`/`isTing` 按 ermj 分支。

- [x] Step 1: 失败测试：发牌/开局（含 `testWall` 固定牌墙透传）；吃碰杠（吃仅万、多候选、吃/碰后禁杠、杠闸 `wall>N`）；抢杠（补杠 rob 窗口；抢杠成功无 gang 无 refund）；自摸/点炮/抢杠/杠上开花；**§4.3 真值表逐行 N=0 与 N>0**；`lastWallDraw` 牌张按值比较（JSON 往返后仍判海底）；流局×`gangPayEnabled`×`refundGangOnDraw` 三分支零和；过水锁（抢杠窗口过→对手弃牌仍锁→自己摸牌解锁可自摸；超时响应自动胡不误锁）；`minFanToHu`/`fanCap`；`decideErmjAutoAction` 优先级 golden、终止；随机动作性质测试零和；既有 tdh/sx/xzdd 回归绿。跑红。
- [x] Step 2: 实现。
- [x] Step 3: `pnpm -C packages/shared test` 绿；Commit `feat(shared): ermj 会话/行牌/结算/自动决策与分派（T4）`。

---

### Task 5: game-service（runtime / view / record）

**Files:**
- Modify: `packages/game-service/src/games/mahjong/{runtime,view,record}.ts`、`packages/game-service/src/game/game.service.ts`（startGame 配对校验、loadSession 人数不变式）
- Test: 新 `packages/game-service/test/mahjong-ermj-view-record.test.ts`

**Interfaces (Produces):**
- `runtime.create` 按 `mahjongVariantPlayerCount` 校验（契约错误）；`startGame` 调用前校验；`loadSession` 校验 `players.length===playerCount`。
- `view.ts`: `buildMahjongView` `playerCount: session.playerCount`、`pendingScoreChanges` 动态长度、ermj `ting` 分派（`ermjTingResult`）、`claimsForMeErmj`（chi 多候选 `{claim:'chi',tile,tiles}`、暗杠/补杠覆盖 16 种牌、过水锁/门槛/墙闸过滤）、`tingSeatsOf` ermj、`buildAllMahjongViews` 动态座位。
- `record.ts`: `handTypes` ermj=34、`deltas` 动态、`playerCount: session.playerCount`。
- `buildRobotInput` variant 透传既有；auto 走 `autoErmjAction`。

- [x] Step 1: 失败测试：错配 reject；2 座 view 字段长度/`playerCount:2`/无 `declaredTing`/`exchangeResult`；好牌墙下 `claimsForMe` 吃多条、风/箭暗杠/补杠、`allowChi=false` 无吃、过水锁无胡候选、**`claimsForMe[].fan` 为封顶后 F'**、**`pendingScoreChanges` 在 `gangPayEnabled=true` 时只含 gang 事件**；`ting` 下发 `tingTiles/maxFanForMe`；record hand 34/`playerCount:2`；非 ended deltas 长度 2；`game.finished` 带 `playerCount:2`。跑红。
- [x] Step 2: 实现。
- [x] Step 3: `pnpm -C packages/game-service test` 绿；Commit `feat(game-service): ermj 2 座视图/候选/记录（T5）`。

---

### Task 6: room-service + config-service

**Files:**
- Modify: `packages/room-service/src/config/config-cache.service.ts`、`rooms/{rooms.service,rooms.start,rooms.controller,rooms.dto}.ts`、`match/match.service.ts`、`gateway/{message.router,ws.gateway}.ts`、`currency/settle.service.ts`
- Create: `packages/config-service/src/migrations/1799800000000-MahjongErmjConfig.ts`
- Modify: `packages/config-service/src/config/client-config.controller.ts` + 测试/fixture（`helpers/config-probe.ts`、`platform-config.service.test.ts`、`migration.test.ts`、`client-config.test.ts`）
- Test: 新/改 `packages/room-service/test/rooms-ermj*.test.ts`、`rooms-meta.test.ts`（14→15）、**`rooms.service.test.ts`（`:52/67/342/357` 的 Hash 恰 14 键硬断言随 `ermjRules` 改 15）**、`match-ermj*.test.ts`、`settle-mahjong.test.ts`、`config-cache.test.ts`

**Interfaces (Produces):**
- `supportsRoomPlayerCount(gameType, playerCount, variant?)`；5 调用点传对变体；create 默认人数按变体、错配 `12012`；join（REST+WS `handleJoin`）ermj 要求 `playerCount===2` 占座前 `12012`；`ermjRules` 覆盖仅 practice+ermj；**所有 ermj 房写快照**；meta 7 点接线 + `OPTIONAL_META_FIELDS`（`readMeta` 经 `parseMahjongRulesSnapshot`/`toErmjRulesInput` 形态校验）；`toRoomInfo` 仅 ermj 输出 `ermjRules`；`rooms.start` 快照/fallback 回填；`PdkStartFailureReason` 加 `'ermj_off'`；队列 6 段正则含 ermj；`parseMatchQueueKey` 5/6/7 段配对；`handleMatch` 探测校验；`ws.gateway` finishedPayload 写 `playerCount` 且 `:170` 本地记录类型 `2|4`；**`CreateRoomDto.ermjRules` 用 `@IsOptional() @Allow()` 且 `rooms.controller` 白名单显式透传（否则 ValidationPipe 剥离）**；`RecordMoneyDeltaRequest` 全链路（`pushMoneyDelta`/outbox/重发）+ `validateRecordMoneyDelta` 缺省语义；`config-cache.mahjongRules('ermj')` 双形态/`mahjongSbrGoldEnabled` 恒 false；迁移 11 键；client-config `variants.ermj` + 收窄 `supportedPlayerCounts`。

- [x] Step 1: 失败测试：错配/旧客户端闸/预算覆盖与快照/旧房无字段兼容/15 meta 字段/队列键解析含 `ermj` 与错配拒/机器人补位 2 人/开局闸暗上线矩阵/outbox 重放带 variant/迁移 up-down + 11 键种子 + SEED 187 + 收窄 [4]↔[2,4] + **admin PUT 4 键→存储→`/api/config`→`configCache`/建房开局双形态往返**。跑红。
- [x] Step 2: 实现。
- [x] Step 3: `pnpm -C packages/room-service test`、`pnpm -C packages/config-service test` 绿；Commit `feat(room,config): ermj 2 人房间/队列/快照/配置迁移与下发（T6）`。

---

### Task 7: user-service + admin 结构化配置

**Files:**
- Modify: `packages/user-service/src/rpc/record.rpc.controller.ts`、`records/{records.service,records.controller}.ts`
- Modify: `admin/app.js`、`admin/index.html`、`scripts/verify-admin-static.mjs`、`scripts/admin-config-tabs-probe.mjs`、`scripts/admin-mahjong-subtabs-probe.mjs`、`package.json`
- Create: `scripts/admin-ermj-rules-form-probe.mjs`、`packages/protocol/src/mahjong/admin-ermj-rules-form.gate.test.ts`
- Test: 新增/改 user-service 记录测试；protocol gate test；admin 探针

**Interfaces (Produces):**
- user-service：`invalidMahjongReason` 按变体推导人数/手牌（ermj 34 位且 9..26 全 '0'）/座位范围去重/winnerSeats/variant 冲突；`persistMahjong` 写 `r.playerCount ?? result.playerCount`；`toMahjongDto` 读列并兼容旧行；records.controller 文案 7 项。
- admin：`mahjong-ermj` 域（3 页签）、11 notes（总 171/`六变体→七变体`）、`CONFIG_CONTROLS` 9 条、`GAME_SWITCH_DEFAULTS`、`STRUCT_KEYS` 19/`STRUCT_META`、`ERMJ_RULES_FORM`（13 控件 3 子页签，含 `claimWindowMs`）、`ERMJ_RULE_SUBTABS`、`buildErmjRulesEditor`（参数名 `key`，`setPath`/`nestedKnown` 处理 `ermj.gangScores.*`，无 JSON 编辑器）、`CFG_NAV` 叶、`index.html`（`nav-count-mahjong-ermj`）、`buildStructCard` 分派；`verify:admin*` 计数锚点（187/171/152/94/56/19/域 8/叶 8/17、**`admin-config-tabs-probe.mjs` :318 总览 6 行→7、:404 `MJ_STATUS_EXPECT`、:412 六变体循环→七、:307/451 标题「影响全部 6 个变体」→7**、subtabs SNAPSHOT 加 ermj）；`admin-ermj-rules-form-probe.mjs` + `verify:admin-ermj-rules`；protocol gate test（`ERMJ_RULES_FORM` 与 `parseMahjongRules` 字段/默认/范围等价、`legacyTop`、默认往返）。

- [x] Step 1: 失败测试（user：ermj 2 座/34 位/筒条位 0/错配与冲突拒/持久化读列；protocol gate test；admin probes）。跑红。
- [x] Step 2: 实现；跑 `pnpm -C packages/user-service test`、`pnpm -C packages/protocol test`、`pnpm verify:admin`（及 config-tabs/subtabs/ermj-rules 探针）。
- [x] Step 3: 绿；Commit `feat(user,admin): ermj 记录校验与结构化规则配置域（T7）`。

---

### Task 8: 客户端

**Files:**
- Modify: `apps/client/src/gameModes.ts`、`uni.scss`、`pages/{lobby/lobby,game/game,history/history,table/table}.vue`、`components/MahjongSettlement.vue`、`components/GameRuleDialog.vue`、`composables/{useGameSession,useClientConfig}.ts`、`stores/game.ts`、`net/rest.ts`、`game/ui-icons.json`、`static/ui/`（+`mode-ermj.png`）
- Create: `apps/client/src/components/table/mahjong/MahjongBoard2P.vue`、`apps/client/src/game/mahjong-layout-2p.ts`
- Test: 新 `apps/client/test/mahjong-ermj-client.test.ts`、`mahjong-layout-2p.test.ts`、`mahjong-board2p.test.ts`；更新 `game-modes-variants.test.ts`、`mode-theme.test.ts`、`history-mahjong.test.ts`、`mahjong-settlement.test.ts`、`ui-icons.test.ts` 等

**Interfaces (Produces):**
- `GAME_MODES` 新卡 + theme `ermj` + icon；**`CLIENT_TABLE_PLAYER_COUNTS.mahjong` 由 `[4]` 改 `[2,4]`**；`resolveActivePlayerCounts` 改为按 `(gameType, activeVariant)` 解析（麻将用 `mahjongVariantPlayerCount(activeVariant)` 与服务器 `games.mahjong.supportedPlayerCounts` 求交，失败返回 `[]` 不回落 `[3]`）；**空交集时 `effectivePlayerCount` 返回 `undefined`/哨兵且入口按钮禁用，不得取 `counts[0]!` 读出 undefined 当 2/4 使用**；`effectivePlayerCount` ermj=2；载荷：`room.match`/`createRoom`/`room.join`/`joinMatchedRoom` 带 `variant:'ermj', playerCount:2`；`createdPlayerCount`（maxPlayers 2→2）；`resolveJoinPlayerCount`（ermj/未知按 active variant 兜底 2）；好友房「二人麻将规则」表单（初值/重置/范围校验/`ermjRules` 提交、不渲染成都表单、不发 `mahjongRules`）；`filterRoomsByVariant` 放行 `ermjRules`；`MahjongBoard2P.vue`（`table.vue` 当 `playerCount===2` 渲染；2 座、复用子组件与音效/托管/倒计时/规则弹层、无左右槽/无 `%4`）；`mahjong-layout-2p.ts`；`MahjongSettlement` isErmj（endText/rulesSummary/fanText/2 行错峰）；`history` 标签+未定缺排除；`GameRuleDialog` ermj 两形态快照；`useClientConfig` ermj 视图校验与坏形状剔除回落。

- [x] Step 1: 失败测试（模式/主题/图标清单；人数解析与隐藏选择器、空交集不崩且入口禁用、麻将不回落 `[3]`；载荷；好友房表单整链；按钮显隐 `allowChi=false`/`allowDiscardWin=false`/过水锁无胡按钮；2P 布局几何与 Board2P 快照（无左右槽/无 `%4`）；结算 2 行/endText/rulesSummary；history 标签/未定缺；规则弹窗；useClientConfig 坏形状；4 人快照回归）。跑红。
- [x] Step 2: 实现。跑 `pnpm -C apps/client test` 与 `pnpm -C apps/client run lint`。
- [x] Step 3: 绿；Commit `feat(client): 二人麻将大厅卡/规则表单/2 人牌桌/结算历史（T8）`。

---

### Task 9: conformance + 全量验证 + 代码审查

**Files:**
- Modify: `tools/conformance/src/lib/mahjong-driver.ts`、`tools/conformance/src/slices/slice-07.2-hardening.ts`（ROOM_META_FIELDS 14→15）、`tools/conformance/src/run.ts`、`tools/conformance/package.json`、`tools/conformance/baselines.json`
- Create: `tools/conformance/src/slices/slice-43-mahjong-ermj.ts`
- 文档：`docs/client-protocol.md` 计数/口径同步（`docs/games/mahjong.md` 已在 T1 同步）

**Interfaces (Produces):**
- driver：`mahjongMatchPayload`/`mahjongJoinPayload`/重连 join 带 `playerCount`；`startMahjongRoom` 按人数建客户端；oracle 显式处理 chi（带 `tiles`）。
- slice-43：按 spec §5.5 六组判据（配置闸/匹配开局形状/好友房覆盖快照/终局结算（win/wallEmpty 分支、进入前恢复默认配置）/钩子确定性胡局或偏差登记/记录查询），finally 还原配置键。

- [x] Step 1: 实现 driver 参数化 + slice-43 + 注册；`pnpm -C tools/conformance test` 绿。
- [x] Step 2: 全量 `pnpm test`、`pnpm lint`（或 `pnpm exec turbo run test lint --force`）；`pnpm verify:admin` 系列。
- [x] Step 3: 独立代码审查（对照 spec/plan，Critical/Important 必修）→ 修复 → 复跑受影响与全量测试。
- [x] Step 4: 更新本计划状态/勾选；Commit `test(conformance): ermj slice-43 与驱动人数参数化 + 文档同步（T9）`；交付报告。

---

## 计划审查记录

独立计划对抗审查（2026-12-28）：4 阻断 / 7 高 / 1 低，全部修订：

| 编号 | 发现 | 处置 |
|---|---|---|
| B1 | T1 变 187/7 变体但 `docs/games/mahjong.md` 与 `doc-sync.test.ts` 未入 T1，Step4 必红 | 已修：T1 Files 补 `docs/games/mahjong.md`、`doc-sync.test.ts`、`room-rules.ts`；T9 移除 `mahjong.md` |
| B2 | T1 改 `profile.test.ts` 但 `profile.ts` 在 T2 | 已修：`profile.test.ts` 移到 T2 |
| B3 | 漏 `rooms.service.test.ts` 14 键硬断言 | 已修：T6 Files/Step 纳入（15 键） |
| B4 | 公共 meld 校验加吃=万连续会误拒非 ermj 筒条吃 | 已修：T2 明确仅 `variant==='ermj'` 生效，hz 分支保留 |
| H1 | 漏 `mahjong.test.ts:79` `[4]` 断言 | 已修：T2 纳入 |
| H2 | T4 函数签名与既有不符、`ermj/index.ts` 未列导出 | 已修：签名逐参对齐 `actions.ts` 现有接口；`index.ts` 导出 5 模块 |
| H3 | 52 番种缺独立 oracle/golden | 已修：T3 新增 `ermj-oracle.test.ts` |
| H4 | DTO `@Allow()`/controller 白名单/`ws.gateway:170` 类型漏项 | 已修：T6 纳入 |
| H5 | tabs probe 318/404/412/307/451 锚点未列 | 已修：T7 纳入 |
| H6 | T5 漏 `claimsForMe[].fan=F'`/`pendingScoreChanges` 仅 gang；T2 漏 `RecordMoneyDeltaRequest.variant` 负例 | 已修：分别补入 T5/T2 测试 |
| H7 | T8 漏 `CLIENT_TABLE_PLAYER_COUNTS`/`resolveActivePlayerCounts(activeVariant)`/空交集处理 | 已修：T8 明确 |
| L1 | `testWall` 透传/`toErmjRulesInput`/`client-action?`/问号残留 | 已修：T4/T6/T2/T6 清理 |

## 执行状态（2026-12-28 初版 / 2026-12-29 收尾）

- 已完成并提交：T1 `1523bea`、T2 `af4b3d8`、T3 `3aa189f`、T4 `2496d26`、T5 `c759369`、T6 `1be4c46`、T7 `9b65429`、T8 `3918d48`、T9 conformance `5825629`、客户端 ermj 表单补全 `c1f22dd`、服务端测试补齐 `c71011c`。
- 代码审查修复提交（独立 reviewer，BASE `d0a2004`..审查前 HEAD）：`2240a9b`（shared：明刻/暗刻口径、连七对/九莲分解、不计关系不级联、听牌结构番）、`0bdf7c7`（user：scoreChanges.seat 去重）、`a574556`（client：人数空交集禁用入口）、`05be578`（conformance：slice-43 流局分支理论胡牌显式跳过）。
- 验证期发现并修复：`26f89d6`（room-service `rooms.start.ts` fallback 分支漏导入 `toErmjRulesInput` + 新增 ermj 开局快照/旧房回填/关闸三用例）、`c2485ab`（shared 同番值不计关系与集合顺序无关）、`c7e1833`（table.vue `<component :is>` 误写 `</MahjongBoard>` 导致 27 个测试文件 SFC 编译失败；Board2P 样式改 mj/gf 令牌与 `$ftl-hairline`；生成独立 `mode-ermj.png` 并同步 ui-icons 计数/清单与 table-settlement 源码锚点）、`f8ef22d`（Board2P 渐变避开源码闸 `%4` 字面量）。
- 已跑绿（最终，2026-12-29）：
  - protocol 45 files / 537 passed（首轮 1 个 FS 扫描闸超时，重跑绿）；
  - shared 73 files / 870 passed + `tsc --noEmit`；
  - game-service 49 files / 382 passed；
  - room-service 74 files / 1243 passed；
  - config-service 目标 4 files / 168 passed（全量 26 files / 522 passed + 1 个「bad port」瞬态 fetch 失败，单跑 `client-config.test.ts` 32 passed 复验）；
  - user-service 记录相关 7 files / 90 passed + `tsc --noEmit`（全量中 `auth.controller/auth.service` 因本机缺 bcrypt native binding 无法加载，属环境既有问题；其余 31 files / 478 passed）；
  - apps/client 全量 185 passed + 2 skipped files（2557 passed / 2 skipped）+ `vue-tsc --noEmit`；
  - `verify:admin`（verify-admin-static 1046 checks）、`admin-config-tabs-probe`、`admin-mahjong-subtabs-probe`、`admin-ermj-rules-form-probe`（含 protocol build）全绿；
  - conformance 单测 7 files / 82 passed + `tsc --noEmit`（含 `src` 与 `tsconfig.test.json`）。
- 偏差登记：
  1. conformance 栈无 `testTiles`/`seed` 网络注入通道（`StartRoomOptions.testTiles` 仅房间服务内部可用）⇒ `slice-43` 整局为随机推进 + 形状/分支不变量断言；胡/番种/杠分/流局退杠确定性用例由 shared `ermj-engine`/`ermj-core` 单测覆盖（spec §5.5 #5 允许的降级）；本机无 Docker，真栈 slice-43 未实跑。
  2. `baselines.json` 未为 slice-43 回填 full 下限：沿用 slice-40/41/42 先例（待合 master 权威全序轮以实测回填，不在本片伪造）。
  3. 客户端 ermj 规则表单的顶层 `claimWindowMs` 以只读展示（协议客户端规则视图按既定契约不含计时窗口，且好友房不可覆盖该字段；显示 protocol 默认 5000）。审查 Minor 已登记接受。
  4. `mode-ermj.png` 已由 `scripts/gen-ui-icons.mjs` 生成独立图标（替换原占位拷贝）。
  5. 独立代码审查 Minor：`slice-43` minFanToHu=200 下理论最高番仍可能胡牌 ⇒ 改为显式 `checks.skip`（已修）；听牌 `maxFan` 剔除边沿/坎张/单吊将（已修）；`claimWindowMs` 只读展示（登记接受）。

## 实现期代码审查记录（2026-12-29，独立 reviewer，BASE=d0a2004）

- Critical 1：弃牌/抢杠补成刻子被按暗刻计（inflating 双/三/四暗刻、suppressing 碰碰胡）→ 已修（`2240a9b`）：按和牌前该牌计数 == 2 且非自摸时扣减暗刻数；自摸/和牌前已有 3 张不受影响。
- Important 2：连七对复用 `standard[0]` 顺子集合导致误加一般高/连六；九莲只覆盖 `standard[0]` → 已修（`2240a9b`）：连七对改独立七对族分解（sets=[]）；九莲覆盖全部标准分解。
- Important 2b：`applyErmjExclusions` 对被排除番种继续级联其不计关系（连七对/九莲/四暗刻自摸丢自摸）→ 已修（`2240a9b`）：按番值降序结算，被排除番种不再施加自身不计列表。
- Important 3：user-service `scoreChanges[].seat` 去重缺失 → 已修（`0bdf7c7`）+ 拒收矩阵用例。
- Important 4：客户端人数空交集时未禁用「开始游戏/创建房间」入口 → 已修（`a574556`）+ 用例与 hero 占位改 `—`。
- Minor 6：听牌 `maxFan` 含边张/坎张/单吊将（依赖和牌张）→ 已修（`2240a9b`）+ 精确 maxFan 用例。
- Minor 7：slice-43 强制 wallEmpty → 已修（`05be578`）显式跳过。
- 红线复核：无新 GameType / 无新 DDL / 52 番种表值不计关系核对通过 / 4 人路径回归绿。
- 验证期回归修复：① `table.vue` 动态牌桌组件闭合标签（真机/全量单测阻断，已修）；② `Board2P` 样式令牌与源码闸（已修）；③ `mode-ermj.png` 独立生成（已修）；④ `rooms.start.ts` 漏导入（`tsc` 发现，已修 + 补测）；⑤ `applyErmjExclusions` 同值排除顺序（已修 + 补测）；⑥ `docs/games/ermj.md` 补暗刻口径/不计关系不级联/独立连七对与九莲覆盖全部标准分解/听牌结构番说明。
