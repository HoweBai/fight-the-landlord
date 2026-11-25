# 四川麻将·血流成河（平行玩法）实现计划

> 对照 spec：`docs/superpowers/specs/2026-11-25-mahjong-xlch-parallel-design.md`（v0.3）。
> 流程：`docs/dev-process.md`；每个任务 = 红 → 绿 → 提交；默认 `xlchEnabled=false`。
> 分支：`dev`。提交信息末尾统一带
> `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。

## Global Constraints

- **xzdd 行为零变化**（默认配置、默认路径）；血流所有差异化行为必须由 `variant='xlch'` 门控。
- **variant 不进 `MahjongRulesConfig`**；规则表单/`parseMahjongRules` 不动（admin 规则表单门禁必须保持绿）。
- **默认暗上线**：`game.mahjong.xlchEnabled=false`；客户端 xlch 卡不渲染；服务端所有 xlch 入口 12012。
- **在途会话兼容**：`hu` 保留镜像、`huHistory` 纯新增、`loadSession` 归一 `variant ?? 'xzdd'`。
- **协议边界**：客户端不实现规则裁决；`lastDrawTile` 只进本人视图；牌墙/RNG 不出站。
- **单一真源**：卡片键 `modeKeyOf`、配置 key union、`GAME_TYPES`、queue key 构造/解析各自只有一处。
- **机械闸同提交**：配置键精确集/admin 计数/room meta 恰集/RoomInfo 键集/conformance 键集，改到哪层同步哪层。
- **不夹带无关重构**；`failPdkStart` 标签修复、`rule-summary` 文案修正属于本片已登记的小修。
- 每个任务完成后跑该包测试 + 受影响包测试；阶段门跑 `pnpm exec turbo run test lint`。

### 常用验证命令

```bash
pnpm -C packages/protocol test && pnpm -C packages/protocol lint
pnpm -C packages/shared test && pnpm -C packages/shared lint
pnpm -C packages/game-service test && pnpm -C packages/game-service lint
pnpm -C packages/room-service test && pnpm -C packages/room-service lint
pnpm -C packages/config-service test && pnpm -C packages/config-service lint
pnpm -C packages/user-service test && pnpm -C packages/user-service lint
pnpm -C apps/client test && pnpm -C apps/client run lint
pnpm verify:admin && pnpm verify:admin-mahjong-rules
pnpm exec turbo run test lint          # 阶段门/最终
pnpm -C tools/conformance build        # 真栈前
```

---

## Phase 0：规则文档先行

### T0 规则文档 + doc-sync

**Files**：`docs/games/mahjong.md`、`packages/shared/src/mahjong/doc-sync.test.ts`。

**步骤**：

1. 按 spec §4.1 在 `mahjong.md` 新增 §3A 血流成河（开局、胡后冻结/摸一打一/多次胡/禁碰杠/可弯杠、
   已胡照付/不参与花猪查叫荒庄退税、结束=墙空、亮牌、下家摸牌、抢杠/过水/最后四张同口径）。
2. §4 注明变体不改番表；§6 荒庄按未胡者；§7 超时/托管；§8 配置键新增两键；
   §9 删除「血流成河」；§8.1 客户端介绍按 variant。
3. `doc-sync.test.ts` 增加：§3A 关键词（`冻结手牌`、`只能打出刚摸的这张`、`可多次胡`、`不参与花猪`）、
   两键默认值、§9 不再含「血流成河」。

**TDD**：先改测试（红），再补文档（绿）。`pnpm -C packages/shared test -- doc-sync`。

**Commit**：`docs(mahjong): 血流成河规则章节与 doc-sync 锁`

---

## Phase S1：协议 + 纯规则 + 会话兼容

### T1 协议：variant 类型与视图/结算/记录字段

**Files**：`packages/protocol/src/mahjong/{types,index}.ts`、`packages/protocol/src/{messages,views,rpc,validate}.ts`、
`packages/protocol/src/mahjong/mahjong.test.ts`（或新 `variant.test.ts`）。

**Interfaces**：

```ts
export type MahjongVariant = 'xzdd' | 'xlch';
export function parseMahjongVariant(value: unknown, path: string): MahjongVariant; // 缺省 xzdd
```

- `MahjongPlayerView.variant?: MahjongVariant`、`lastDrawTile?: Tile`（仅本人）。
- `MahjongRecordSeat.huHistory?: MahjongHuInfo[]`（`hu` 保持最后一条）。
- `MahjongSettlementResult.variant?: MahjongVariant`。
- `MahjongRecordEnvelope.variant?: MahjongVariant`。
- `MahjongRecordView.variant?`、`seats[].won: boolean`、`seats[].huHistory?`。
- `MahjongRobotFeatures.variant?`。
- `RoomInfo.variant?`（protocol `views.ts`）。
- `room.match`/`room.matched`/`room.state_update`/`game.finished` 增加 `variant?`。
- `game.balances` payload 增加 `writtenOff?: Array<{seat,amount,reason}>`（reason 两枚举）。
- `StartGameRequest.variant?`；`RecordWriteRequest.variant?` + `seats[].huHistory?`。
- `validate.ts`：variant 枚举、lastDrawTile、writtenOff、settlement variant。

**TDD**：新测试覆盖缺省/非法 variant、lastDrawTile 可选、writtenOff 形状、RoomInfo 条件键；
先红后实现。`pnpm -C packages/protocol test && pnpm -C packages/protocol lint`。

**Commit**：`feat(protocol): 麻将 variant/lastDrawTile/writtenOff 字段`

### T2 协议：配置键与客户端变体视图

**Files**：`packages/protocol/src/config.ts`、`packages/protocol/src/config.test.ts`。

**步骤**：

1. `CONFIG_KEYS` 加 `game.mahjong.xlchEnabled`、`game.mahjong.xlchEntryMultiplier`。
2. `GAME_BOOLEAN_KEYS` 加 `xlchEnabled`；`GAME_ENTRY_MULTIPLIER_KEYS` 加 `xlchEntryMultiplier`；
   `parseConfigValue` 分派。
3. `ClientGameConfig.variants?: Record<string, { enabled: boolean; entryMultiplier: number }>`。
4. 精确键集测试同步（`CONFIG_KEYS`、`CLIENT_CONFIG_KEYS` 若涉及）。

**TDD**：先加测试断言两键解析/非法值抛错/`variants` 形状；红 → 实现 → 绿。
`pnpm -C packages/protocol test`。

**Commit**：`feat(protocol): 麻将 xlch 配置键与 ClientGameConfig.variants`

### T3 shared 会话：hu 镜像 + huHistory + variant

**Files**：`packages/shared/src/mahjong/session.ts`、`packages/shared/src/mahjong/actions.test.ts`（或新 `session.test.ts`）。

**步骤**：

1. `MahjongPlayer`：保留 `hu`；新增 `huHistory: MahjongHuInfo[]`。
2. `MahjongSession.variant?: MahjongVariant`；`CreateMahjongSessionInput.variant?`。
3. helpers：`variantOf`、`huHistoryOf`、`isHued`、`notHuedSeats`、`lastHuOf`。
4. `createMahjongSession` 初始化 `huHistory: []`、`variant` 缺省 xzdd。
5. `cloneSession` 深拷 `huHistory`。
6. `finish`/`finishMahjong` 用 `isHued` 算 winnerSeats、liuju。
7. 从 `packages/shared/src/index.ts` 导出 helpers（如不导出，经内部 import）。

**TDD**：新建会话带 variant/空 huHistory；旧形状（只有 hu）经 `huHistoryOf` 仍可读；
clone 不共享数组；finish winnerSeats。先红后绿。`pnpm -C packages/shared test`。

**Commit**：`feat(shared): 麻将会话 huHistory/variant 与兼容 helpers`

### T4 shared 动作：多胡、牌归属与终局

**Files**：`packages/shared/src/mahjong/actions.ts`、`packages/shared/src/mahjong/actions.test.ts`。

**步骤**：

1. `markHu`：xlch 自摸移出 `lastDraw.tile`；点炮/抢杠**不加入**赢家手牌；
   xzdd 路径逐字保留。
2. `resolveClaims`：传 `winnerIndex`；xlch 仅第一个赢家执行来源移除；`hu` + `huHistory` 双写。
3. `applySelfDrawHu`：xlch 不置 `isOut`；push + 双写；下家摸牌。
4. `hasWinners(s)` 与所有 `finish` 点（`checkFinished`/`drawFor`/`applySelfDrawHu`/`resolveClaims`/
   `advanceAfterDiscard`）。
5. `checkFinished`：xlch 仅墙空；xzdd 保留三家胡。
6. 多响牌归属：点炮多响只删第一张来源弃牌；抢杠多响只删第一次手牌。

**TDD**（固定牌墙/构造会话）：

- xlch 自摸：`isOut=false`、`huHistory=1`、手牌回到冻结张数、对局继续；
- 同一座二次自摸：`huHistory=2`；
- xlch 点炮：赢家手牌不变、来源弃牌移除一张、下家=放炮者下家；
- xlch 抢杠：被抢者手牌 -1、赢家手牌不变、杠未成立；
- xlch 多响：仅第一赢家执行移除；
- 墙空有赢家 ⇒ `wallEmptyWithHu`；无赢家 ⇒ `wallEmpty`；
- xzdd 现有测试全绿。

先写测试（红）→ 实现（绿）。`pnpm -C packages/shared test -- mahjong`。

**Commit**：`feat(shared): 血流成河多胡状态机与牌归属矩阵`

### T5 shared 动作：胡后限制与自动决策

**Files**：`packages/shared/src/mahjong/actions.ts`、测试同上。

**步骤**：

1. `discard`：xlch hued 只能打 `lastDraw.tile`；保留缺门守卫。
2. `concealedGang`：xlch hued 拒绝。
3. `addedGang`：hued 允许；抢杠候选含 hued。
4. `autoAction`：xlch hued 能胡则自摸，否则打 `lastDraw.tile`。
5. `timeoutMahjong` 走同一 `autoAction`。

**TDD**：hued 打非摸牌 ⇒ ProtocolError；hued 打摸牌 ⇒ 推进；hued 暗杠 ⇒ 拒绝；
hued 弯杠 ⇒ 成功；hued 自动决策打摸牌；hued 摸到缺门牌仍可打（缺门守卫与只打摸牌一致）。

**Commit**：`feat(shared): 血流已胡者限制与自动决策`

### T6 shared 响应：hued 只可胡/过

**Files**：`packages/shared/src/mahjong/claims.ts`、测试。

**步骤**：

1. `checkHu`：只拒 `isOut`，允许 hued。
2. `canPeng`/`canGangFromDiscard`：xlch hued ⇒ false。
3. `claimCandidates`：hued 进胡候选；碰/杠自然被过滤。
4. `isForcedHu`：hued 同样生效。

**TDD**：hued 点炮胡可成立；hued 碰/杠被拒；hued 在 claim 候选里只出现胡/过；最后四张强制胡对 hued 生效。

**Commit**：`feat(shared): 血流已胡者响应候选`

### T7 shared 结算：eligible/winnerSeats/退税/nonFlowerPig

**Files**：`packages/shared/src/mahjong/settle.ts`、测试。

**步骤**：

1. `variantOf`、`drawSettlement`、`eligible`（xlch notHued / xzdd activeSeats）。
2. `winnerSeats` 从 huHistory；`revealedHands` 从 hued；`liuju` 无赢家。
3. 花猪/查叫/退税用 `eligible`；退税 `toSeats` 只留 eligible。
4. `huazhuPayees='nonFlowerPig'` 用 eligible 过滤；登记 xzdd 非默认配置修正。

**TDD**：xlch 墙空有赢家仍产生 chajiao/huazhu；hued 不赔/不收/不退/不作为退税收款人；
xzdd 默认路径逐字不变；`nonFlowerPig` 回归；零和。

**Commit**：`feat(shared): 血流终局与结算口径`

### T8 game-service：runtime/view/record

**Files**：`packages/game-service/src/games/runtime.ts`、`games/mahjong/{runtime,view,record}.ts`、测试。

**步骤**：

1. `CreateGameInput.variant?`；`MahjongRuntime.create` 透传。
2. `view.ts`：variant、lastDrawTile（仅本人/play/current）、huInfos flatMap、revealedHands hued、
   ting 跳过 hued、claimsForMe 过滤、robot features variant。
3. `record.ts`：variant、huHistory、hu 最后一条、endReason/liuju/huazhuSeats 新口径。

**TDD**：视图 lastDrawTile 归属；hued 亮牌；claim 过滤；记录 huHistory/variant；机器人特征。
`pnpm -C packages/game-service test`。

**Commit**：`feat(game): 麻将血流视图与记录信封`

### T9 game-service：loadSession 与 startGame 幂等

**Files**：`packages/game-service/src/game/game.service.ts`、测试。

**步骤**：

1. `loadSession`：麻将会话归一 `variant ?? 'xzdd'`、每座 `huHistory ?? (hu?[hu]:[])`；
   放在现有 ddz/pdk 迁移同位置；不改 version、不落盘。
2. `startGame`：解析 `dto.variant`；幂等用归一后比较；`rules` 漂移仍 WARN。
3. 旧会话（无 variant/huHistory）可 `buildView` 不抛。

**TDD**：构造旧 JSON 会话 → loadSession → 视图 variant=xzdd、huInfos 可取；
`game.start` 重试同 variant 成功、不同 variant 12012；旧会话不冻结。

**Commit**：`feat(game): 麻将旧会话归一与 variant 幂等`

### T10 S1 阶段门

`pnpm -C packages/protocol test && pnpm -C packages/shared test && pnpm -C packages/game-service test`；
`pnpm exec turbo run lint --filter=@fight-the-landlord/protocol --filter=@fight-the-landlord/shared --filter=@fight-the-landlord/game-service`。
全绿后提交阶段记录（可空提交/文档勾选）。

---

## Phase S2：服务链、配置、记录

### T11 config-service：缓存/getter/客户端视图/种子

**Files**：`packages/room-service/src/config/config-cache.service.ts`、
`packages/config-service/src/migrations/<new>-MahjongXlchConfig.ts`、
`packages/config-service/src/config/client-config.controller.ts`、测试与夹具。

**步骤**：

1. 迁移种子两键（`xlchEnabled=false`、`xlchEntryMultiplier=10`），down 删除。
2. `mahjongXlchEnabled()`、`mahjongXlchEntryMultiplier()`（缺键回落 `entryMultiplier('mahjong')` → 10）。
3. `entryMultiplier(gameType, variant?)`。
4. 客户端视图 `games.mahjong.variants = { xlch: { enabled, entryMultiplier } }`；
   `/api/config` 顶层键集与 `/boot` 不动。
5. 精确夹具、平台键计数 +2。

**TDD**：缺键默认；两键解析；客户端 `variants` 精确 toEqual；旧服务端缺 variants ⇒ 客户端 fail-safe。

**Commit**：`feat(config): 麻将血流两键与客户端变体视图`

### T12 admin：控件/说明/计数

**Files**：`admin/app.js`、`scripts/verify-admin-static.mjs`、`scripts/admin-mahjong-rules-form-probe.mjs`（断言不变）。

**步骤**：麻将配置页加总闸、门槛倍率；`CONFIG_NOTES` 说明；四处计数更新；
规则表单不加 variant（探针计数保持不变）。

**TDD/验证**：`pnpm verify:admin && pnpm verify:admin-mahjong-rules`。

**Commit**：`feat(admin): 麻将血流开关与门槛倍率配置`

### T13 room：meta/join/RoomInfo

**Files**：`packages/room-service/src/rooms/rooms.service.ts`、`packages/protocol/src/views.ts`、测试。

**步骤**：

1. `RoomMeta`/`Room`/`RoomInfo` variant；`META_FIELDS` + `OPTIONAL_META_FIELDS`（Hash 9 字段）。
2. `writeMeta` 空串；`readMeta` 空/缺失 ⇒ undefined、非空非法 ⇒ error + null。
3. `create` 仅麻将 variant；非麻将 ⇒ 12012。
4. `join(code,userId,gameType,variant?)` 相等校验（占座前）。
5. `toRoomInfo` 仅麻将输出 variant。

**TDD**：写空串/读归一/坏值 null；ddz 房无 variant 键集不变；xlch 房错变体 12012；占座未发生。

**Commit**：`feat(room): 房间 meta variant 与入座校验`

### T14 match：队列键/票/维度

**Files**：`packages/room-service/src/match/match.service.ts`、测试。

**步骤**：

1. `matchQueueKey(..., variant?)`：mahjong+xlch 6 段；其余不变。
2. `parseMatchQueueKey` 6→5→3；`ParsedQueueKey.variant?`；5 段 mahjong = xzdd。
3. `MatchTicket`/`match:meta` variant（仅 xlch 写）。
4. `sameDimensions`/换队日志/`otherModes`/`addToQueue`/`createGameRoom`/metrics 全带 variant。

**TDD**：xzdd 5 段不变；xlch 6 段；旧票解析；混合队列不串；ddz/pdk meta 精确 set 不变；
`match_queue_length` 标签。

**Commit**：`feat(match): 麻将血流独立队列与旧键兼容`

### T15 message.router：匹配/关闸/门槛/超时

**Files**：`packages/room-service/src/gateway/message.router.ts`、测试。

**步骤**：

1. 解析 variant（缺省 xzdd；非麻将带 variant 10001）。
2. xlch 关闸 ⇒ 12012，不入队。
3. 入场门槛用 `entryMultiplier(gameType, variant)`。
4. 维度/换队/探测/`otherModes` 带 variant。
5. `processQueue`：**先跑 failExpired/超时**，再跳过 xlch 桶；关闸存量票 12007。

**TDD**：关闸新匹配 12012；关闸存量票仍按总等待 12007；xlch 门槛 = base × xlch 倍率；
变体切换正确换队；已在队同维度 12009。

**Commit**：`feat(match): 血流匹配入口与关闸时序`

### T16 WS join 与 room.matched 三生产者

**Files**：`packages/room-service/src/gateway/{message.router,ws.gateway}.ts`、测试。

**步骤**：

1. `handleJoin` variant 相等校验（登记/清票前）。
2. `room.matched` 三处带 variant：`rooms.start.announce`、`ws.gateway` match:events、连接补推。
3. `onRoomStateChanged` / `room.state_update` 两处 meta 带 variant。

**TDD**：WS join 缺/错 variant 12012 且不占座；三个 matched 生产者的 payload 有 variant；
state_update 有 variant。

**Commit**：`feat(room): WS 入座与 room.matched 携带 variant`

### T17 rooms.start：变体解析/关闸/开局

**Files**：`packages/room-service/src/rooms/rooms.start.ts`、测试。

**步骤**：

1. `variant = room.variant ?? 'xzdd'`。
2. xlch 关闸 ⇒ **fatal**：取消房 + 10007 + 归池，不进入 5 次重试。
3. `startAndAnnounce`/`announce`/`game.start` 带 variant；rules 仍纯。
4. `failPdkStart` 指标标签修复；新增 `xlch_off` reason。

**TDD**：xlch 房开局视图 variant；关闸开局立即取消；xzdd 开局不变；规则快照不含 variant。

**Commit**：`feat(room): 血流开局闸与 variant 透传`

### T18 REST 建房/入座

**Files**：`packages/room-service/src/rooms/{rooms.controller,rooms.dto}.ts`、测试。

**步骤**：DTO variant；显式白名单；xlch 关闸 12012；非麻将 variant 12012；join 传 variant。

**TDD**：建房带 variant；关闸拒绝；join 错变体 12012；旧客户端缺省 xzdd。

**Commit**：`feat(room): REST 好友房 variant 支持`

### T19 机器人水位 variant

**Files**：`packages/room-service/src/currency/robot-funding.ts`、调用点、测试。

**步骤**：`ensureBots(botIds, gameType, variant?)`、`afterSettle(..., variant?)`、
`computeTop(..., variant?)` 用 `entryMultiplier(gameType, variant)`；`fillBots`/`SettleService.finalize` 传 variant。

**TDD**：xlch 机器人 top = maxBase × xlch 倍率；afterSettle 同倍率；ddz/pdk 不变。

**Commit**：`feat(currency): 机器人水位按变体倍率`

### T20 截断明细 `writtenOff`

**Files**：`packages/room-service/src/currency/settle.service.ts`、`packages/protocol/src/messages.ts`、测试。

**步骤**：

1. `computeMahjongSettlement`：`pay()`/burn 截断累计 `writtenOffBySeat`（同座同 reason 合并）。
2. `SettleComputation.writtenOff`；`SettleOutboxEntry.writtenOff?`。
3. `SettleBroadcastFn` 增参；`bindBroadcast` 写入 `game.balances.writtenOff`。
4. 旧 outbox 条目按空数组。
5. ddz/pdk 空数组。

**TDD**：构造余额不足的 hu/gang/chajiao/burn 事件 → 明细座位/金额/原因精确；
outbox 重放；全零局空；xzdd 正常局空。

**Commit**：`feat(currency): 结算截断明细随 game.balances 下发`

### T21 记录写入与迁移

**Files**：`packages/user-service/src/migrations/<new>-MahjongVariantHuHistory.ts`、
`packages/user-service/src/rpc/record.rpc.controller.ts`、`packages/protocol/src/rpc.ts`、测试。

**步骤**：

1. 迁移：`game_records_mahjong.variant VARCHAR(8) NULL`、
   `game_record_players_mahjong.hu_history JSON NULL`；down 删除。
2. `RecordWriteRequest` 接收 variant/huHistory（T1 已加）。
3. `persistMahjong`：variant 真源 `result.variant ?? req.variant ?? 'xzdd'`；
   `hu_history` JSON；`hu`/`fan`/`multiplier` 最后一条；`won` = winnerSeats；`is_out` 保留。
4. `invalidMahjongReason` 如需同步。

**TDD**：xlch 记录 variant/won/huHistory；xzdd 记录不变；迁移 up/down；幂等键不变。

**Commit**：`feat(user): 麻将记录 variant 与多胡快照`

### T22 记录读取

**Files**：`packages/user-service/src/records/records.service.ts`、`packages/protocol/src/mahjong/types.ts`、测试。

**步骤**：页面 SQL 选 `r.variant`；座位 SQL 选 `p.won`/`p.hu_history`；
DTO 映射 `variant`/`won`/`huHistory`（或 huCount）；旧行 null 兼容。

**TDD**：xlch 记录读取 variant/won/多胡；旧行 null ⇒ xzdd/单胡；分页不变。

**Commit**：`feat(user): 历史接口输出 variant/won/多胡`

### T23 风控净胜

**Files**：`packages/user-service/src/risk/{scan.service,admin-risk.service}.ts`、测试。

**步骤**：麻将胜率 SQL 改 `score_change > 0 AND NOT JSON_CONTAINS(r.burn, JSON_OBJECT('seat', p.seat))`；
注释写明不含 rake/截断；管理面同口径。

**TDD**：xlch 多胡净负不计胜；burn48 花猪不计胜；xzdd 现有阈值用例仍绿。

**Commit**：`feat(risk): 麻将胜率改净胜口径`

### T24 S2 阶段门

`pnpm -C packages/room-service test && pnpm -C packages/config-service test && pnpm -C packages/user-service test`；
`pnpm verify:admin`；阶段 lint。

---

## Phase S3：客户端

### T25 gameModes：两张卡与规则文案

**Files**：`apps/client/src/gameModes.ts`、`packages/protocol/src/mahjong/rule-summary.ts`、测试。

**步骤**：`GameMode.variant?`；麻将两条；`modeKeyOf`/`GameModeKey`/`findModeByKey`；
`buildMahjongRuleSummary(rules?, variant?)` 只替换流程段；修血战矛盾句。

**TDD**：卡片键唯一；xlch 卡片文案含血流关键词；动态番表段保留。

**Commit**：`feat(client): 麻将双卡与按变体规则文案`

### T26 store：activeVariant/配置/门槛/修复/快照

**Files**：`apps/client/src/stores/game.ts`、`apps/client/src/composables/useClientConfig.ts`、测试。

**步骤**：`activeVariant`、`activeModeKey`、`setActiveVariant`、`variantEnabled`、
`activeEntryMultiplier`、`goldThreshold` 改用后者、`applySnapshot` 回写、`repairActiveVariant`、
`reset` 不清 variant。

**TDD**：xlch 门槛 = base × variants.xlch.entryMultiplier；关闸回落 xzdd；快照回写；
旧服务端无 variants ⇒ 不可见。

**Commit**：`feat(client): store 变体状态与门槛`

### T27 lobby：卡片/选中/规则弹层/好友房列表

**Files**：`apps/client/src/pages/lobby/lobby.vue`、测试。

**步骤**：`modeKeyOf` 渲染/`:key`/选中；`selectMode`/`openRule` 复合键；xlch 门控；
规则弹层按 variant；好友房列表按 activeVariant 过滤 + 标签。

**TDD**：两张卡；xlch 关闸隐藏；选中态唯一；规则文案正确；列表变体标签。

**Commit**：`feat(client): 大厅血流入口`

### T28 game 页：匹配/建房/入座/再来一局

**Files**：`apps/client/src/pages/game/game.vue`、`apps/client/src/net/rest.ts`、测试。

**步骤**：标题按复合键；`room.match` 带 variant；`createRoom`/`joinRoom` 带 variant；
手输房号查列表 variant；再来一局带 activeVariant。

**TDD**：xlch 匹配载荷含 variant；好友房创建/加入含 variant；手输房号正确变体；
再来一局保留变体。

**Commit**：`feat(client): 游戏页血流入口与入座`

### T29 useGameSession：joinMatchedRoom/onRoomMatched/onRoomState

**Files**：`apps/client/src/composables/useGameSession.ts`、测试。

**步骤**：`joinMatchedRoom(roomCode, gameType, variant?)` 发送 variant；
`onRoomMatched` 回写 activeVariant；`onRoomState` 同步；重连快照回写。

**TDD**：matched 带 xlch ⇒ join 载荷 variant；视图快照回写；xzdd 路径不变。

**Commit**：`feat(client): 匹配入房与快照同步变体`

### T30 牌桌组件：多胡/摸牌/claim/结束文案

**Files**：`apps/client/src/components/table/mahjong/{MahjongBoard,MahjongSeatChip,MahjongHuBanner,MahjongActionBar}.vue`、测试。

**步骤**：胡次数徽标；hued 手牌单次渲染；lastDrawTile 高亮/唯一可点；claim 只胡/过；
杠只留弯杠；banner 按每座计数去重；xlch 结束文案；xzdd 文案不变。

**TDD**：组件测试覆盖多胡计数、lastDraw 可点/不可点、hued claim、结束文案。

**Commit**：`feat(client): 血流牌桌多胡与摸牌交互`

### T31 结算：多胡/输赢语义/截断明细

**Files**：`apps/client/src/components/MahjongSettlement.vue`、`stores/game.ts`、测试。

**步骤**：variant 文案；多胡逐条；行高亮 winnerSeats、标题/音效按净分；
`game.balances.writtenOff` 合并进事件明细；`settlementWrittenOff` 清理时机。

**TDD**：一人多胡显示；胡过但净负的输赢语义；writtenOff 到达后显示精确提示；
旧服务端无 writtenOff 不报错。

**Commit**：`feat(client): 血流结算与截断明细`

### T32 历史页

**Files**：`apps/client/src/pages/history/history.vue`、测试。

**步骤**：麻将筛选按 GameType 去重；变体标签；`won` 替 `isOut`；胡×N；旧记录兼容。

**TDD**：xlch 赢家显示「胡」；两条「麻将」筛选不出现；变体标签；旧记录 xzdd。

**Commit**：`feat(client): 历史页血流标签与胜口径`

### T33 S3 阶段门

`pnpm -C apps/client test && pnpm -C apps/client run lint`；H5 build。

---

## Phase S4：conformance 与全量验证

### T34 driver：variant/lastDraw

**Files**：`tools/conformance/src/lib/mahjong-driver.ts`、测试。

**步骤**：`startMahjongRoom` 加 `options.variant`；出牌优先级缺门 >（xlch hued 的 lastDraw）> hand[0]；
测试。

**Commit**：`test(conformance): 麻将驱动支持血流变体与摸牌`

### T35 slice-38

**Files**：`tools/conformance/src/slices/slice-38-mahjong-xlch.ts`、`run.ts`、`package.json` script、测试。

**步骤**（按 spec §4.9.2）：
1. 保存/还原整份麻将配置（13 键 + levels）。
2. 好友房 xlch：首胡后继续、hued 打出摸牌、墙空终局、winnerSeats/零和。
3. 免费匹配：xlch 与 xzdd 队列隔离；WS join variant；关闸 12012/存量 12007。
4. 金币场：门槛/机器人水位；构造截断断言 `game.balances.writtenOff`。
5. 记录：variant/won/huHistory。
6. 回归：slice-36 endReason 补 `wallEmptyWithHu`；random 仍 xzdd。
7. 时长：4 真人 + 提高步预算/专用预算。
8. 回滚演练：关闸清 6 段队列键。

**验证**：测试服部署后 `pnpm -C tools/conformance build && node dist/run.js slice-38-mahjong-xlch`。

**Commit**：`test(conformance): slice-38 血流成河真栈`

### T36 slice-36 回归

**Files**：`tools/conformance/src/slices/slice-36-mahjong.ts`。

**步骤**：endReason 断言补 `wallEmptyWithHu`；跑 slice-36 全绿；确认 xzdd 行为不变。

**Commit**：`test(conformance): slice-36 补 wallEmptyWithHu`

### T37 全量验证

```bash
pnpm exec turbo run test lint --force
pnpm verify:admin && pnpm verify:admin-mahjong-rules
pnpm -C apps/client run build:h5   # 以实际脚本名为准
node scripts/browser-e2e.mjs       # 需要时
```

记录命令与结果；工作区干净。

### T38 回滚演练 + 交接

- 关闸 `xlchEnabled=false` → 清 `match:queue:*:mahjong:xlch:*` 与票 → 回滚镜像 → 确认无孤儿票。
- 写 `docs/superpowers/plans/2026-11-25-mahjong-xlch-parallel-handoff.md`；
  偏差台账登记：xzdd 多响历史行为、截断明细不入历史、补位共用、`nonFlowerPig` 修正。
- 更新 spec §9 的最终验证记录。

**Commit**：`docs(mahjong): 血流成河交接与回滚演练`

---

## 计划审查记录

待独立 reviewer 审查后追加（重点：缺失 import/未定义标识符、假时钟/初始化顺序、
测试假绿、与既有夹具冲突、源码闸自匹配、回归面遗漏）。
