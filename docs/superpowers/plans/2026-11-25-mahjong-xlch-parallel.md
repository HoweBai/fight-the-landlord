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

> ⚠️ **上游构建**：`packages/protocol` / `packages/shared` 的 `main` 指向 `dist`；
> game/room/user/config/conformance 的 vitest 与 `tsc` 没有 src 别名。**跨包消费方测试前
> 必须先构建上游**，否则读的是旧协议/旧 shared（TDD 的红绿不可判）：
>
> ```bash
> pnpm -C packages/protocol build && pnpm -C packages/shared build
> ```
>
> 或者用 `pnpm exec turbo run test lint --filter=<包>`（自动 `^build`）。

```bash
pnpm -C packages/protocol build && pnpm -C packages/shared build   # 每次协议/规则改动后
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
export function isMahjongVariant(value: unknown): value is MahjongVariant; // 非抛谓词
export function parseMahjongVariant(value: unknown, path: string): MahjongVariant; // 缺省 xzdd、非法抛
```

- `MahjongPlayerView.variant?: MahjongVariant`、`lastDrawTile?: Tile`（仅本人）。
- `MahjongRecordSeat.huHistory?: MahjongHuInfo[]`（`hu` 保持最后一条）。
- `MahjongSettlementResult.variant?: MahjongVariant`。
- `MahjongRecordEnvelope.variant?: MahjongVariant`。
- `MahjongRecordView.variant?`、`seats[].won?: boolean`（**S1 先可选**，T22 输出）、
  `seats[].huHistory?`。
- `MahjongRobotFeatures.variant?`。
- `RoomInfo.variant?`（protocol `views.ts`）。
- `room.match`/`room.join`/`room.matched`/`room.state_update`/`game.finished` 增加 `variant?`。
- `game.balances` payload 增加 `writtenOff?: Array<{seat,amount,reason}>`（reason 两枚举）。
- `StartGameRequest.variant?`；`RecordWriteRequest.variant?` + `seats[].huHistory?`。
- `validate.ts`：
  - variant 枚举（`room.match`/`room.join`/`room.matched` 三处内联校验，非麻将带 variant ⇒ 10001）；
  - lastDrawTile、writtenOff、settlement variant。
- **双 `writtenOff` 语义**：`MahjongSettlementResult.writtenOff`（规则级）保持空数组不变；
  实时明细只来自 `game.balances.writtenOff`；客户端只显示一处（T31）。

**TDD**：新测试覆盖缺省/非法 variant、`isMahjongVariant`、三处消息的 variant 正/负用例、
lastDrawTile 可选、writtenOff 形状、RoomInfo 条件键；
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

**Files**：`packages/shared/src/mahjong/session.ts`、`packages/shared/src/mahjong/actions.ts`
（`cloneSession`/`finish` 在 actions）、`packages/shared/src/mahjong/actions.test.ts`（或新 `session.test.ts`）。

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
5. `settleMahjong` 返回值增加 `variant: variantOf(session)`（D16 记录真源）。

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
点名同步键计数/种子测试：`test/admin.controller.test.ts:169`、
`test/config.rpc.test.ts:126-141`（T2 后当前真红）、`test/platform-config.service.test.ts`（SEED 行数）、
`test/client-config.test.ts:330`；`test/helpers/config-cache.stub.ts` 增加两个 getter
（xzdd 路径**只在 `variant==='xlch'` 时短路读取新 getter**，避免既有开局测试 TypeError）。

**Commit**：`feat(config): 麻将血流两键与客户端变体视图`

### T12 admin：控件/说明/计数

**Files**：`admin/app.js`、`scripts/verify-admin-static.mjs`、`scripts/admin-mahjong-rules-form-probe.mjs`（断言不变）。

**步骤**：麻将配置页加总闸、门槛倍率；`CONFIG_NOTES` 说明；**至少 8 处计数**更新
（`verify-admin-static.mjs` 的 `113`/active 97/IA 97/notes 97/controls 90/BOOL 44/number 44/97=90∪7，
行 218/219/220/301/483/488/491/486/520）；`BOOL_KEYS` 加 `xlchEnabled`、
`NUMBER_SUFFIX` 加 `xlchEntryMultiplier`；规则表单不加 variant（探针计数保持不变）。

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

**TDD**：写空串/读归一/坏值 null；**房间 Hash 恒 9 字段**（ddz 房也写 `variant:''`）；
`RoomInfo` 对非麻将保持旧键集；xlch 房错变体 12012、占座未发生。
点名更新 `rooms-meta.test.ts:34-43,141` 的 8 字段精确断言。

**Commit**：`feat(room): 房间 meta variant 与入座校验`

### T14 match：队列键/票/维度

**Files**：`packages/room-service/src/match/match.service.ts`、
`packages/room-service/src/gateway/message.router.ts`（`sameDimensions`/`otherModes`/换队日志）、
`packages/room-service/src/metrics/room.metrics.ts`、测试（`match.service.test.ts`、`room-metrics.test.ts`）。

**步骤**：

1. `matchQueueKey(..., variant?)`：mahjong+xlch 6 段；其余不变。
2. `parseMatchQueueKey` 6→5→3；`ParsedQueueKey.variant?`；5 段 mahjong = xzdd。
3. `MatchTicket`/`match:meta` variant（仅 xlch 写）。
4. `sameDimensions`/换队日志/`otherModes`/`addToQueue`/`createGameRoom`/metrics 全带 variant。
5. `match_queue_length` 标签加 `variant`（非 xlch 写 `''`）；同步 `room-metrics.test.ts`
   的 `labeledValue` 精确断言与 `QueueDepthBucket`/`publishedQueueDepths` 聚合键。

**TDD**：xzdd 5 段不变；xlch 6 段；旧票解析；混合队列不串；ddz/pdk meta 精确 set 不变；
`match_queue_length` 标签；变体切换换队。

**Commit**：`feat(match): 麻将血流独立队列与旧键兼容`

### T15 message.router：匹配/关闸/门槛/超时

**Files**：`packages/room-service/src/gateway/message.router.ts`、
`packages/room-service/src/match/match.service.ts`（`processQueue`/`failExpired`/
`addToQueue`/`createGameRoom`）、测试。

**步骤**：

1. 解析 variant（缺省 xzdd；非麻将带 variant 10001）。
2. xlch 关闸 ⇒ 12012，**判定位置在玩法/人数/场次/门槛校验之中、`pendingQueueSwitch` 撤票之前**
   （防 P1-9 丢队）。
3. 入场门槛用 `entryMultiplier(gameType, variant)`。
4. 维度/换队/探测/`otherModes` 带 variant。
5. `processQueue`：**先跑前置筛选与 `failExpired`（30s 补位窗口语义），再跳过 xlch 桶**；
   关闸存量票按既有超时路径收到 12007。skip 分支不得放在扫描入口。

**TDD**：关闸新匹配 12012；关闸存量票按 `failExpired` 的 30s 窗口 12007（不是 60s）；
xlch 门槛 = base × xlch 倍率；变体切换正确换队；已在队同维度 12009；
**xzdd 在队 + 请求 xlch + 关闸 ⇒ 12012 且旧票仍在**。

**Commit**：`feat(match): 血流匹配入口与关闸时序`

### T16 WS join 与 room.matched 三生产者

**Files**：`packages/room-service/src/gateway/{message.router,ws.gateway}.ts`、测试。

**步骤**：

1. `handleJoin` variant 相等校验（登记/清票前）；**xlch + 关闸 + `room.status==='waiting'` ⇒ 12012**
   （进行中的 playing 房不拦）。
2. `room.matched` 三处带 variant：`rooms.start.announce`、`ws.gateway` match:events、连接补推。
3. `onRoomStateChanged` / `room.state_update` 两处 meta 带 variant。
4. `game.finished` 的麻将分支组装（`ws.gateway.ts:1068-1079`）带 `variant`。

**TDD**：WS join 缺/错 variant 12012 且不占座；关闸 waiting 房 12012、playing 房放行；
三个 matched 生产者的 payload 有 variant；state_update 有 variant；game.finished 有 variant。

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
`computeTop(..., variant?)` 用 `entryMultiplier(gameType, variant)`；`fillBots`/`SettleService.finalize` 传 variant；
`SettleOutboxEntry` 增加 `variant?`（sweeper 晚到重放没有房间可读，必须从条目取）。
**有值才传第三个参数**（obj spread），或同步更新既有精确调用断言：
`rooms.start.test.ts:674`、`currency/settle-failure.test.ts:216`、`currency/settle-outbox.test.ts:128`。

**TDD**：xlch 机器人 top = maxBase × xlch 倍率；afterSettle 同倍率（含 outbox 重放）；
ddz/pdk 调用形状不变；既有精确调用断言绿。

**Commit**：`feat(currency): 机器人水位按变体倍率`

### T20 截断明细 `writtenOff`

**Files**：`packages/room-service/src/currency/settle.service.ts`、
`packages/room-service/src/gateway/ws.gateway.ts`（`bindBroadcast`）、
`packages/protocol/src/messages.ts`、`packages/room-service/test/currency/helpers.ts`、测试。

**步骤**：

1. `computeMahjongSettlement`：`pay()`/burn 截断累计 `writtenOffBySeat`（同座同 reason 合并）。
2. `SettleComputation.writtenOff`；`SettleOutboxEntry.writtenOff?` + `variant?`。
3. `SettleBroadcastFn` 增参；`ws.gateway.ts:382-387` 的 `bindBroadcast` 写入
   `game.balances.writtenOff`；测试 helper 的 4 参捕获回调同步。
4. 旧 outbox 条目按空数组；ddz/pdk 空数组。
5. **规则级 `MahjongSettlementResult.writtenOff` 保持空**；实时明细只来自 balances，
   客户端只显示一处。

**TDD**：构造余额不足的 hu/gang/chajiao/burn 事件 → 明细座位/金额/原因精确；
outbox 重放；全零局空；xzdd 正常局空；广播 helper 捕获第五参。

**Commit**：`feat(currency): 结算截断明细随 game.balances 下发`

### T21 记录写入与迁移

**Files**：`packages/room-service/src/gateway/ws.gateway.ts`（`prepareRecord`）、
`packages/user-service/src/migrations/<new>-MahjongVariantHuHistory.ts`、
`packages/user-service/src/rpc/record.rpc.controller.ts`、`packages/protocol/src/rpc.ts`、测试
（room-service 记录组装 + user-service persist）。

**步骤**：

1. **发送侧（B-1，必做）**：`prepareRecord` 的麻将分支把信封 `variant` → 请求顶层、
   `seats[].huHistory` → 座位；room-service 用 mock `RecordClient` 抓请求断言两字段。
2. 迁移：`game_records_mahjong.variant VARCHAR(8) NULL`、
   `game_record_players_mahjong.hu_history JSON NULL`；down 删除。
3. `RecordWriteRequest` 接收 variant/huHistory（T1 已加）。
4. `persistMahjong`：variant 真源 `result.variant ?? req.variant ?? 'xzdd'`；
   `hu_history` JSON；`fan`/`multiplier` 取最后一条（**表里没有 `hu` 列**，不要找）；
   `won` = winnerSeats；`is_out` 保留。
5. `invalidMahjongReason` 如需同步。

**TDD**：xlch 记录 variant/won/huHistory（发送侧 + 持久化两侧都断言）；xzdd 记录不变；
迁移 up/down；幂等键不变。

**Commit**：`feat(user): 麻将记录 variant 与多胡快照`

### T22 记录读取

**Files**：`packages/user-service/src/records/records.service.ts`、`packages/protocol/src/mahjong/types.ts`、测试。

**步骤**：页面 SQL 选 `r.variant`；座位 SQL 选 `p.won`/`p.hu_history`；
DTO 映射 `variant`/`won`（T1 的可选字段在此必出）/`huHistory`（或 huCount）；旧行 null 兼容。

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

**TDD**：卡片键唯一；xlch 卡片文案含血流关键词；`buildMahjongRuleSummary(rules, variant)`
纯函数测试保留动态番表段。**lobby 的真接线在 T27**，本任务不靠 `GAME_MODES` 数据假绿。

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

**步骤**：`modeKeyOf` 渲染/`:key`/选中；`selectMode`/`openRule` 复合键；
**卡片可见性 = `gamePlayable('mahjong') && variantEnabled(variant)`**（不得单独用 `variantEnabled`）；
**lobby 三处 `loadClientConfig` 分支（成功/失败/catch）在既有 repair 调用后补 `repairActiveVariant()`**；
规则弹层按 variant（**这里接 `buildMahjongRuleSummary(store.mahjongRules, variant)`**，
保留动态番表段）；好友房列表按 activeVariant 过滤 + 标签。
同步既有断言：`lobby-modes.test.ts:242-245` 的 `setActiveMode` 调用、`lobby.vue:986` 的选中态；
新增「xlch 被管理端关闭后，已选 xlch 的大厅重载应回落 xzdd」用例。

**TDD**：两张卡；xlch 关闸隐藏；选中态唯一；规则文案正确且保留动态番表；列表变体标签；
既有 `setActiveMode` 断言更新。

**Commit**：`feat(client): 大厅血流入口`

### T28 game 页：匹配/建房/入座/再来一局

**Files**：`apps/client/src/pages/game/game.vue`、`apps/client/src/net/rest.ts`、测试。

**步骤**：标题按复合键；`room.match` 带 variant（仅麻将）；`createRoom`/`joinRoom` 带 variant；
**`loadRooms` 按 `activeVariant` 过滤且列表项显示变体标签；点选 join 用 `room.variant`**；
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

**步骤**：胡次数徽标（`huInfos` 按座位计数）；hued 手牌单次渲染；lastDrawTile 高亮/唯一可点；
claim 只胡/过；杠只留弯杠；banner 按每座计数去重；xlch 结束文案；xzdd 文案不变。
**点名** `MahjongBoard.vue:802/822` 的 `huInfos.find(seat)`：改为取**最后一条** + 该座计数，
否则多胡座位芯片显示第一胡的番/牌。

**TDD**：组件测试覆盖多胡计数、lastDraw 可点/不可点、hued claim、结束文案。

**Commit**：`feat(client): 血流牌桌多胡与摸牌交互`

### T31 结算：多胡/输赢语义/截断明细

**Files**：`apps/client/src/components/MahjongSettlement.vue`、`stores/game.ts`、
`apps/client/src/composables/useTableSound.ts`、测试。

**步骤**：variant 文案；多胡逐条；行高亮 winnerSeats、标题/音效按净分
（音效落点 `useTableSound.ts:275-282`，不能只看 winnerSeats）；
`game.balances.writtenOff` 合并进事件明细（规则级 `settlement.writtenOff` 保持空、只显示一处）；
`settlementWrittenOff` 清理时机。

**TDD**：一人多胡显示；胡过但净负的输赢语义；writtenOff 到达后显示精确提示；
旧服务端无 writtenOff 不报错。

**Commit**：`feat(client): 血流结算与截断明细`

### T32 历史页

**Files**：`apps/client/src/pages/history/history.vue`、测试。

**步骤**：麻将筛选按 GameType 去重；变体标签；`won` 替 `isOut`；
胡次数 `N = huHistory.length > 0 ? huHistory.length : (won ? 1 : 0)`（旧行 huHistory 为空）；
旧记录兼容。

**TDD**：xlch 赢家显示「胡」；两条「麻将」筛选不出现；变体标签；旧记录 xzdd。

**Commit**：`feat(client): 历史页血流标签与胜口径`

### T33 S3 阶段门

`pnpm -C apps/client test && pnpm -C apps/client run lint`；H5 build。

---

## Phase S4：conformance 与全量验证

### T34 driver：variant/lastDraw

**Files**：`tools/conformance/src/lib/mahjong-driver.ts`、测试。

**步骤**：`startMahjongRoom` 加 `options.variant`；`room.join` 与 `reconnectMahjongSeat`
也必须带 variant（否则 slice-38 第一步 12012）；好友房路径补 REST create/join + WS join
的显式序列；出牌优先级缺门 >（xlch hued 的 lastDraw）> hand[0]；测试。

**Commit**：`test(conformance): 麻将驱动支持血流变体与摸牌`

### T35 slice-38

**Files**：`tools/conformance/src/slices/slice-38-mahjong-xlch.ts`、`run.ts`、`package.json` script、测试。

**步骤**（按 spec §4.9.2）：
1. 保存/还原整份麻将配置（13 键 + levels）；**继承 slice-36 的临时关闭
   `risk.predicate.sameIp/sameDevice` 纪律**（4 人同机匹配不关谓词凑不齐）。
2. 好友房 xlch：REST create/join + WS join（带 variant）→ 视图 variant === 'xlch' →
   **断言 `room.matched.variant === 'xlch'`（driver 的 room.variant 以 matched payload 为准或断言一致）**
   → 首胡后继续、hued 打出摸牌 → **局中重连一次（xlch 房）** → 墙空终局、winnerSeats/零和。
3. 免费匹配：xlch 与 xzdd 队列隔离；WS join variant；关闸 12012/存量 12007。
4. 金币场：门槛/机器人水位；构造截断断言 `game.balances.writtenOff`。
5. 记录/风控：历史接口 variant/won/huHistory；**真库风控行核对**——
   `won=1 && score_change<=0` 不计胜、`burn` 含该座且 `score_change>0` 不计胜
   （T23 的 fake DB 只钉 SQL 文本，真库 JSON_CONTAINS 语义在此验）。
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
- **D13 上线前置**：打开 `game.mahjong.freeBotFillEnabled`/`goldBotFillEnabled`（两变体同时生效），
  否则 xlch 匹配大概率凑不齐；写进交接与上线清单。
- **旧客户端发布顺序**：旧客户端按 `is_out` 显示胡/未胡，xlch 赢家会被显示「未胡」；
  `xlchEnabled` 必须保持 false，直到支持 `won` 的新客户端全量发布。
- 确认 `2026-10-29-mahjong-xlch-and-rule-switches-design.md` 顶部已有「S2 已被取代」注记
  （本会话已加，T0 复核即可）。
- 写 `docs/superpowers/plans/2026-11-25-mahjong-xlch-parallel-handoff.md`；
  偏差台账登记：xzdd 多响历史行为、截断明细不入历史、补位共用、`nonFlowerPig` 修正。
- 更新 spec §9 的最终验证记录。

**Commit**：`docs(mahjong): 血流成河交接与回滚演练`

---

## 计划审查记录

### 第 1 轮（2026-11-25，独立 reviewer，T0–T38）

| 级别 | 发现 | 处置 |
|---|---|---|
| **B-1** | `prepareRecord` 没有任务承接，记录链 variant/huHistory 永远 undefined（user-service 单测假绿） | T21 增加 `ws.gateway.ts` 发送侧步骤 + mock RecordClient 断言；Files 同步 |
| **B-2** | 逐任务 `pnpm -C <包> test` 读旧 `dist`（protocol/shared），红绿不可判 | Global Constraints 增「上游 build」命令与 turbo `--filter` 说明 |
| H-1 | 协议缺 `room.join.variant` 与三处内联校验 | T1 增加 `room.join`、`isMahjongVariant`、`validate.ts` 三处正/负用例；`won?` 改可选 |
| H-2 | T14/T15 Files 交叉错位；`processQueue` 无落点；30s/60s 谓词未定 | T14 加 router/metrics；T15 加 match.service；明确 `failExpired` 30s 语义与 skip 位置 |
| H-3 | `match_queue_length` 加 variant 会打红既有精确 label 断言 | T14 Files 加 metrics/测试；非 xlch 写 `''`，同步 `labeledValue`/聚合键 |
| H-4 | WS `room.join` 缺关闸执法点 | T16 增：xlch+关闸+waiting ⇒ 12012；playing 放行；测试 |
| H-5 | T13 的 8 字段 TDD 与 9 字段步骤矛盾 | T13 TDD 改为 Hash 9 字段且 `variant===''`，RoomInfo 旧键；点名 `rooms-meta.test.ts` |
| H-6 | T15 关闸判定位置未定，可能 P1-9 丢队 | T15 明文判定在 `pendingQueueSwitch` 撤票前，并加「旧票仍在」用例 |
| L-1 | T3 Files 缺 `actions.ts`（clone/finish 所在） | T3 Files 已补 |
| L-2 | T7 未明写 `settleMahjong` 返回 variant | T7 步骤 5 已补 |
| L-3 | 记录表没有 `hu` 列 | T21 改为只写 `fan`/`multiplier` 最后一条 |
| L-4 | 音效落点不在 T31 Files | T31 Files 加 `useTableSound.ts` |
| L-5 | `MahjongBoard.find(seat)` 多胡显示第一胡 | T30 点名 802/822，改最后一条 + 计数 |
| L-6 | driver `room.join`/reconnect 未带 variant | T34 已补 |
| L-7 | `game.finished.variant` 无生产点 | T16 步骤 4 已补 |
| L-8 | `verify:admin` 计数远不止四处 | T12 改为至少 8 处 + `BOOL_KEYS`/`NUMBER_SUFFIX` |
| L-9 | config-service 113 键计数在三个测试 | T11 点名三处 |
| L-10 | `config-cache.stub.ts` 未列；xzdd 路径无条件读新 getter 会 TypeError | T11 已补；只在 xlch 短路读取 |
| L-11 | `ensureBots/afterSettle` 第三参打红既有精确断言 | T19 用「有值才传」或同步三处断言 |
| L-12 | `SettleBroadcastFn` 第五参影响测试 helper | T20 Files/步骤已补 helper 与 bindBroadcast |
| L-13 | spec §4.6 残留「种子默认 20」 | 已改 spec 为 10（本会话） |
| L-14 | D13 补位前置未进计划 | T38 上线清单已补 |
| L-15 | slice-38 好友房无驱动支持；slice-36 风险谓词纪律未继承 | T34/T35 已补 |
| L-16 | `isMahjongVariant` 非抛谓词未定义 | T1 已补 |
| L-17 | `won: boolean` 必填会让 S1 的 user-service 编译失败 | spec/T1 改为 `won?: boolean`，T22 输出 |
| L-18 | T25 动态 summary 真接线在 lobby，纯数据测试假绿 | T25 只测纯函数；T27 接 lobby 并断言 |
| L-19 | v0.2 spec 状态注记无任务 | 本会话已加；T0/T38 复核 |
| L-20 | 既有 lobby 断言随复合键变动 | T27 点名 `lobby-modes.test.ts:242-245`、`lobby.vue:986` |
| L-21 | outbox 条目无 variant，sweeper 晚到按 xzdd 补水 | T19 增 `SettleOutboxEntry.variant?`；T20 同步 |
| L-22 | 两处 `writtenOff` 同名不同源 | T1/T20/T31 明确规则级保持空、实时只来自 balances、只显示一处 |

**结论**：2 阻断 + 6 高已全部在计划中处置；可进入实现（S1 起），每完成一个任务按 TDD 跑红绿并提交。
