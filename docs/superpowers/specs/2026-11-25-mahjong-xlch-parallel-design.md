# 四川麻将：血流成河（平行玩法）设计 spec

> 状态：**v0.1**（2026-11-25）。基于：
> - `docs/superpowers/specs/2026-10-29-mahjong-xlch-and-rule-switches-design.md`（下称 v0.2 spec）的
>   引擎规则裁决（其 S2 的范围已被本文件取代；S1 门清/中张/点杠花、S3 报牌语音不在本片）；
> - 2026-11-25 对设计摘要的独立对抗审查（2 阻断 / 13 高 / 7 低，处置见 §9）。
>
> 规则真源：`docs/games/mahjong.md`（实现第一步先改它，再由 `doc-sync.test.ts` 锁住）。
> 开发流程：`docs/dev-process.md`；新玩法接入红线：`docs/games/adding-a-game-mode.md`。

## 0. 背景与目标

平台现有唯一麻将口径是**四川麻将·血战到底（xzdd）**：胡牌即退场，打到三家胡或牌墙空。

玩家要求新增**血流成河（xlch）**，并且：

- 是**和血战到底平行的一等玩法**，不是好友房里的隐藏开关；
- **免费匹配场 + 金币场 + 好友房全量开放**；
- 大厅有独立入口、独立匹配队列、独立战绩标签。

血流成河与血战共享牌堆、定缺、换三张、番表、刮风下雨、查叫/花猪等全部规则语义，**只改「胡牌之后」的流程**：胡牌者不退场、手牌冻结、继续摸打、可多次胡，直到牌墙摸完。

## 1. 范围

### 1.1 做

| 切片 | 内容 | 独立可交付 |
|---|---|---|
| **S1 协议 + 纯规则** | `MahjongVariant` 维度、会话 `huHistory`、血流状态机、终局/结算、视图/记录字段、单测真值表 | ✅ 不影响现有 xzdd |
| **S2 服务链** | room meta variant、匹配队列分池、开局闸、配置键、admin、记录写入/读取/迁移、风控口径 | ✅ 默认关，可暗上线 |
| **S3 客户端** | 两张麻将卡、变体入口、牌桌多胡/摸牌高亮/冻结手牌、结算/历史 | ✅ 门控关时不可见 |
| **S4 真栈验收** | conformance `slice-38`（免费/金币/好友三入口）、slice-36 回归、全量验证 | ✅ |

### 1.2 不做（YAGNI）

- 血流暗战（胡后不亮牌）变体；本片只做明牌口径。
- 门清 / 中张 / 点杠花（v0.2 spec 的 S1）；报牌语音（其 S3）。
- 多局连打（4/8 局）、轮庄/连庄、房卡经济、房主自选底分/封顶。
- 变体级补位开关（本片复用 `freeBotFillEnabled`/`goldBotFillEnabled`，见 D13）。
- 匹配队列的「变体偏好/自动降级」；两个变体池互不串。
- 2/3 人麻将、换三张「洗回牌山重发」变体。
- 观战/完整回放 UI、ML 机器人、表情/聊天。
- 按变体拆分的独立 `GameType`（见 D1）。

## 2. 与 v0.2 spec 的关系

- **沿用**：v0.2 §3 的 D4–D9（结束=墙空、`hued` 与 `isOut` 分离、冻结手牌、胡后禁碰/直杠/暗杠可弯杠、已胡照付但不参与花洒/查叫/退税、点炮后放炮者下家摸）与 §4.3 的引擎做法。
- **取代**：v0.2 的 D1/D2/D14 入口与范围（由「房间级、仅好友房、全局单闸」升级为「平行玩法、全量场次、独立队列」）。
- **修正**：v0.2 把 `variant` 放进 `MahjongRulesConfig` 的做法改为**会话独立字段**（阻断-1）；v0.2 未定义的抢杠牌归属补矩阵（阻断-2）；v0.2 的 `rooms.start` 片段「匹配房恒 xzdd」作废（高-13）。
- v0.2 文件顶部加一行状态注记，避免两份 spec 被同时当作现行方案。

## 3. 决策表

| # | 决策 | 结论 | 依据 / 审查修正 |
|---|---|---|---|
| **D1** | 玩法载体 | `GameType` 仍 `mahjong`；新增 `MahjongVariant='xzdd'\|'xlch'`；**variant 不进 `MahjongRulesConfig`**，经 `StartGameRequest.variant → CreateGameInput.variant → MahjongSession.variant` 贯穿 | 阻断-1：`variant` 进 rules 会与 admin 规则表单门禁（表单字段集 == 规则顶层字段）互斥 |
| **D2** | 客户端入口 | 大厅两张麻将卡；`GameMode` 加 `variant?`，卡片身份 = `(id, variant)` 复合键；store 保留 `activeMode=GameType` + 新增 `activeVariant` | 高-2：现有卡片/筛选全部按 `GameModeId` 键控，仅加 `activeVariant` 会重复 key、选错文案 |
| **D3** | 首发场次 | **免费匹配 + 金币场 + 好友房全量**（用户裁决） | 用户 2026-11-25 拍板 |
| **D4** | 匹配队列 | xzdd **保持 5 段键**；xlch 新增 6 段键 `match:queue:{mode}:mahjong:xlch:{playerCount}:{baseScore}:{region}`；解析顺序 6→5→3，5 段麻将回落 xzdd | 高-5：替换 5 段会让部署/回滚窗口的旧麻将票永久卡死 |
| **D5** | 房间 meta | `variant` 进 `META_FIELDS` + `OPTIONAL_META_FIELDS`；写空串、读空串/缺失归一 `undefined`；开局归一 `xzdd`；`RoomInfo`/`room.matched`/`room.state_update` 带 variant | 高-1/高-11：`writeMeta` 的 `"undefined"` 陷阱与三处恰集闸 |
| **D6** | kill switch | 新增 `game.mahjong.xlchEnabled`（默认 false）；执法点：`room.match`、`processQueue`、REST 建房/入座、`rooms.start`、客户端卡片可见性 | 高-6：只在开局执法会让关闸后仍建房、每轮失败重试 |
| **D7** | 引擎状态 | `isOut` 只表示「退场」（血流下恒 false）；新增 `huHistory: MahjongHuInfo[]`、`isHued`/`notHuedSeats`；`cloneSession` 深拷 | v0.2 D5/D6；高-1 |
| **D8** | 抢杠牌归属 | 见 §4.3.2 矩阵：自摸=赢家手牌移出；抢杠=被抢者手牌移出、**不加**赢家；点炮=来源弃牌堆移除、赢家不动 | 阻断-2：照抄「点炮不改手牌」会让被抢者永久多一张 |
| **D9** | 胡后限制 | 手牌冻结；每回合摸一打一，只能打刚摸的牌（弯杠后打补牌）；不能碰/直杠/暗杠；**可弯杠**；可继续自摸/点炮/抢杠胡；已胡者照付自摸/杠分、可被点炮；不参与花猪/查叫/退税（含退税收款侧） | v0.2 D6–D8；低-1 |
| **D10** | 终局与结算 | 血流仅墙空结束；`endReason` = 有赢家 `wallEmptyWithHu` / 无赢家 `wallEmpty`；`winnerSeats` = huHistory 非空；`liuju` = 无赢家；花猪/查叫/退税按 `notHued`，且血流在两种墙空结局都跑；xzdd 默认路径零变化 | 高-1：`settle.ts` 只在 `wallEmpty` 跑整段，改 `checkFinished` 后血流结算会静默消失 |
| **D11** | 协议字段 | 新增 `lastDrawTile?`（仅本人）、`variant`、`huHistory`、`SettlementResult.variant`、记录字段；`MahjongRulesClientView` 不变 | v0.2 D17；低-6：视图已有 `huInfos`，记录侧才加 `huHistory` |
| **D12** | 金币经济 | 新增 `game.mahjong.xlchEntryMultiplier`（默认 10）；**入场门槛、机器人水位、客户端门槛三处共用**；档位表/抽水与 xzdd 共用 | 高-4：只接入口不接机器人会让长局机器人中途没钱、赢家截断 |
| **D13** | 机器人补位 | 复用 `freeBotFillEnabled`/`goldBotFillEnabled`；上线前置条件 = 打开这两个键（对两变体同时生效） | 高-7：补位默认关 + 池子一分为二，xlch 匹配可能长期凑不齐 |
| **D14** | 客户端配置交付 | `ClientGameConfig.variants?: { xlch: { enabled, entryMultiplier } }`；`/api/config` 顶层键集与 `/boot` 不动 | 高-3：`xlchEnabled`/门槛倍率必须有客户端交付面 |
| **D15** | 客户端牌桌 | 胡次数从 `huInfos` 派生；`lastDrawTile` 高亮且唯一可点；claim 只给胡/过；杠只留弯杠；banner 按 `(座位, 第 N 次)` 去重；结算逐条多胡；输赢文案/音效按净分 | 高-2/低-4 |
| **D16** | 记录链 | 记录加 `variant` 列、座位加 `hu_history` JSON；`won` 从 `winnerSeats` 写；读取 SQL/DTO/历史页补 `won`/`variant`/胡次数；旧行 null 兼容 | 高-9：只改写入不改读取，xlch 赢家照样显示「未胡」 |
| **D17** | 风控口径 | `won` 语义 = 「胡过」；麻将胜率 SQL 改为**净胜** `score_change > 0`；管理面同一口径 | 高-10：`won=胡过` 会系统性抬高胜率、误触 0.8 阈值 |
| **D18** | 旧客户端兼容 | 匹配缺 variant = xzdd；**xlch 房间入座必须带 `variant='xlch'`**，否则 12012；`RoomInfo` 带 variant 供列表标注；重连/再来一局回写 variant | 高-8：旧客户端进 xlch 好友房会每次出牌被拒 |
| **D19** | 机械门禁 | 配置键联合/精确集、admin 计数、room meta 恰集、RoomInfo 恰键、conformance 键集、源闸全部同提交更新；规则表单门禁**保持不动** | 高-11；阻断-1 的配套 |
| **D20** | 自动决策 | 血流已胡者的 `autoAction`/超时/托管必须打 `lastDraw.tile` 并可推进一回合；机器人共用 | 高-12：现有自动决策打最小牌，会撞新校验软锁 |
| **D21** | 信息边界 | `lastDrawTile` 只进本人视图；`huHistory`/已胡手牌是公开信息；牌墙/RNG 永不出站 | v0.2 D17；§4.4 |
| **D22** | 多实例 | variant 只落 Redis（队列键/票 meta/房间 meta），无进程内状态；`game.start` 幂等判据加 variant | 既有片⑥纪律 |
| **D23** | 验证 | 单测真值表 + conformance `slice-38`（免费/金币/好友）+ slice-36 回归 + 全量 test/lint/build；新切片号避开已占的 37 | 低-3 |
| **D24** | 切片顺序 | S1 协议+引擎 → S2 服务/配置/记录 → S3 客户端 → S4 conformance/全量；默认 `xlchEnabled=false` 直到全绿 | 每片独立可回滚 |

## 4. 实现设计

### 4.1 规则文档（先改，后由 doc-sync 锁）

`docs/games/mahjong.md`：

- 新增 **§3A 血流成河（`variant='xlch'`）**：
  1. 开局时序与血战相同（换三张 → 定缺 → 庄家摸第 14 张）。
  2. 胡牌后**不退场**：手牌**冻结**（自摸胡把胡牌移出；点炮/抢杠胡不收牌）；
     每回合摸 1 张、**只能打出刚摸的这张**（弯杠后打补牌）；可继续自摸/点炮/抢杠胡，
     **可多次胡**。
  3. 胡后**不能碰、不能直杠、不能暗杠；可以弯杠**（弯杠后补牌，仍可被抢）。
  4. 已胡者**照付**自摸/杠分、可被点炮；**可弯杠收款**（他人付杠分）；**不参与花猪/查大叫/
     荒庄退税**（双向：不赔、不收、退税收款侧也不含已胡者）。局中的呼叫转移/杠上炮照常参与。
  5. 结束：**仅牌墙摸完**；`liuju` 仅当**无赢家**时为 true（有赢家不显示荒庄）。
  6. 已胡者手牌**公开**（冻结手牌）。
  7. 点炮胡后**放炮者下家**摸牌；自摸胡后胡牌者下家摸牌；抢杠胡后被抢者下家摸牌。
  8. 抢杠、过水、最后四张能胡必胡、海底、呼叫转移：与血战同口径。
- §4 番表：注明「变体只改流程，不改番表/封顶/自摸加成」。
- §5 杠：已胡者可照付、可弯杠收款；不可碰/直杠/暗杠。
- §6 荒庄：血流在墙空时，花猪/查叫/退税只作用于**未胡者**；已胡者不进不出。
- §7 超时与托管：已胡者自动决策 = 打刚摸的牌；claim 自动 = 胡/过。
- §8 配置键：新增 `game.mahjong.xlchEnabled`、`game.mahjong.xlchEntryMultiplier`；
  注明 **variant 不在 `game.mahjong.rules` 内**，由房间/匹配维度决定。
- §9「首版不做」删除「血流成河」；保留 2/3 人、多局轮庄等。
- §8.1 客户端介绍：按 variant 选文案（`MAHJONG_XLCH_RULE_SUMMARY`）。

### 4.2 协议层（`packages/protocol`）

`mahjong/types.ts`：

```ts
export type MahjongVariant = 'xzdd' | 'xlch';
export function parseMahjongVariant(value: unknown, path: string): MahjongVariant; // 缺省 xzdd
```

- `MahjongPlayerView` 增加：
  - `variant: MahjongVariant`（公开）
  - `lastDrawTile?: Tile`（**仅接收者本人**，且 `state==='play'`、`currentPlayer===seat`）
- `MahjongRecordSeat` 增加 `huHistory?: MahjongHuInfo[]`；`hu` 保留为**最后一条**（旧读侧兼容）。
- `MahjongSettlementResult` 增加 `variant: MahjongVariant`。
- `MahjongRecordEnvelope` 增加 `variant: MahjongVariant`。
- `MahjongRecordView` 增加 `variant?: MahjongVariant`（旧记录 null）、
  `seats[].won: boolean`、`seats[].huHistory?: MahjongHuInfo[]`（或 `huCount`）。
- `MahjongRobotFeatures` 增加 `variant`（机器人决策只需它；无新泄漏）。

`mahjong/rules.ts`：**零改动**（变体不进规则）。`parseMahjongRules` 仍只认原 17 键。

`mahjong/rule-summary.ts`：新增 `MAHJONG_XLCH_RULE_SUMMARY`；顺手修血战段「一家胡牌后不离场」
这句与血战口径矛盾的文案（低-5）。

`config.ts`：

- `CONFIG_KEYS` 追加 `'game.mahjong.xlchEnabled'`、`'game.mahjong.xlchEntryMultiplier'`。
- `GAME_BOOLEAN_KEYS` 加 `xlchEnabled`；`GAME_ENTRY_MULTIPLIER_KEYS` 加 `xlchEntryMultiplier`。
- `parseConfigValue` 分派两个新键。
- `ClientGameConfig` 增加可选：

```ts
export interface ClientGameVariantConfig {
  enabled: boolean;
  entryMultiplier: number;
}
export interface ClientGameConfig {
  /* 现有字段 */
  variants?: Record<string, ClientGameVariantConfig>;
}
```

`messages.ts`：

- `room.match` payload 增加 `variant?: MahjongVariant`。
- `room.matched` / `room.state_update` payload 增加 `variant?: MahjongVariant`。
- `game.finished` 麻将分支增加 `variant?: MahjongVariant`（客户端已有视图，字段可选）。

`views.ts` / room-service `RoomInfo`：增加 `variant?: MahjongVariant`。

`rpc.ts`：

- `StartGameRequest` 增加 `variant?: MahjongVariant`（内部 RPC；仅麻将）。
- `RecordWriteRequest`：
  - 顶层增加 `variant?: MahjongVariant`（麻将必带）。
  - `seats[]` 增加 `huHistory?: MahjongHuInfo[]`。

`validate.ts`：

- `parseMahjongVariant` 的非法值 ⇒ `ProtocolError`（10001）。
- `assertMahjongPlayerView` 校验 `variant` 枚举、`lastDrawTile` 可选 `assertTile`。
- `assertMahjongSettlement` 校验 `variant`。
- `room.match`/`room.join`/`room.matched` 的 variant 只在麻将载荷合法。

### 4.3 纯规则层（`packages/shared/mahjong`）

#### 4.3.1 会话

```ts
interface MahjongPlayer {
  isOut: boolean;              // 只表示退场；xlch 恒 false
  huHistory: MahjongHuInfo[];  // 替代单 hu；xzdd 恒 0/1 条
  /* 其余不变 */
}
interface MahjongSession {
  variant: MahjongVariant;     // 与 rules 分离
  /* 其余不变 */
}
```

- `createMahjongSession` 入参加 `variant?: MahjongVariant`，缺省 `xzdd`。
- `isHued(p) = p.huHistory.length > 0`；`notHuedSeats(s) = players.filter(p => !p.isOut && p.huHistory.length === 0)`。
- `cloneSession` 深拷 `huHistory`（每条 `{...h}`）。
- `finish` / `finishMahjong`：`winnerSeats = players.filter(isHued).map(seat)`（去重自然由座位唯一保证）；
  `liuju = winnerSeats.length === 0`；`endReason` 由调用方给。
- `activeSeats` 语义**不变**（`!isOut`）。xlch 下恒 4 人；xzdd 下已胡者退场。

#### 4.3.2 胡牌与牌的物理归属

`markHu(session, seat, fromSeat, tile, score, tileFromHand)` 按 `variant` 分支：

| 胡类型 | 来源 | 赢家手牌 | 来源手牌/弃牌堆 | xzdd 现状 |
|---|---|---|---|---|
| 自摸 | `lastDraw.tile` | xlch：**移出**该张（回到冻结张数） | — | 保留 14 张 |
| 点炮 | 弃牌 | xlch：**不加** | 从来源 `discards` 移除该张（多响时仅第一个赢家实际移除，后续 no-op） | 加入赢家手牌 |
| 抢杠 | 被抢者手牌第 4 张 | xlch：**不加** | 从被抢者手牌移除（多响时仅第一个赢家实际移除） | 加入赢家手牌；杠未成立 |

- xlch 下被胡的牌**离开牌局**，不进入任何手牌；`lastDraw` 由后续摸牌覆盖。
- xzdd 路径逐字保持现状（`applySelfDrawHu` 不额外移除；`markHu` 的 `fromSeat !== null` 分支不动）。
- 三种情况各写回归：胡后赢家手牌张数、被抢者下一回合手牌张数、记录 `finalHand`。

`addHuEvent`：付款人不变——自摸 = `activeSeats`（xlch 含已胡者）除自己；点炮/抢杠 = `[fromSeat]`。

#### 4.3.3 胡后限制

- `checkHu`：仍只拒绝 `isOut`；**允许 hued**（xlch 多次胡）。
- `canPeng` / `canGangFromDiscard`：xlch 下 `isHued` ⇒ false（xzdd 的 hued 本就 `isOut`）。
- `concealedGang`：xlch 下 `isHued` ⇒ `ProtocolError`。
- `addedGang`：hued **允许**（弯杠）；抢杠窗口候选 = `activeSeats`（含 hued）。
- `discard`：xlch 下 hued 只能打 `lastDraw.tile`；否则 `ProtocolError('血流成河已胡后只能打出刚摸的牌')`。
  仍先走 `canDiscard` 的缺门守卫（已胡者冻结手牌无缺门，正常不会触发）。
- `applySelfDrawHu`：xlch 不置 `isOut`；移出 `lastDraw.tile`；push `huHistory`；随后下家摸牌。
- `resolveClaims`：xlch 多响每个赢家都 push `huHistory`、不改手牌；随后 `nextActiveSeat(fromSeat)` 摸牌。
- `checkFinished`：xlch **只有 `wall.length === 0`** 结束；xzdd 保留 `threeWinners` 与墙空。
- 新增 `hasWinners(s) = variant==='xlch' ? players.some(isHued) : players.some(isOut)`；
  **所有**调用 `finish` 的位置（`checkFinished`/`drawFor`/`applySelfDrawHu`/`resolveClaims`/
  `advanceAfterDiscard`）统一用它决定 `wallEmpty` vs `wallEmptyWithHu`，不得再直接看 `isOut`。
- `autoAction`：xlch 下 hued 在 play 状态：
  - 能自摸 ⇒ `selfDrawHu`；
  - 否则必须 `discard(lastDraw.tile)`（不得走 `sorted[0]`）。
- `timeoutMahjong` / 托管 / 机器人：共用 `autoAction`，自动覆盖。
- `passedHu`：保持不变（同一张牌过胡本局不能再胡；已有对账片）。
- 最后四张必胡：对 hued 同样生效（`isForcedHu` 已用 `checkHu`）。

#### 4.3.4 终局与结算（`settle.ts`）

`settleMahjong(session)`：

```ts
const variant = session.variant;
const winners = session.players.filter(isHued).map(p => p.seat);
const drawSettlement =
  session.endReason === 'wallEmpty' ||
  (variant === 'xlch' && session.endReason === 'wallEmptyWithHu');
const eligible = variant === 'xlch' ? notHuedSeats(session) : activeSeats(session);
```

- 花猪/查叫/退税整段以 `drawSettlement` 为闸（xzdd 行为与今天逐字一致；xlch 两种墙空结局都跑）。
- 花猪 / 查叫的参与集合 = `eligible`（xlch = 未胡者；xzdd = 未退场者）。
- `huazhuPayees='nonFlowerPig'` 的 `[0,1,2,3]` 硬编码改为 `eligible` 过滤（**这是对非默认配置的
  有意修正**：旧实现会把已胡/已退场者列为收款人；默认 `active` 路径不受影响）。
- 退税：`toSeats` 只保留 `eligible` 的付款人（xlch 已胡付款人**不收退**；零和不变）。
- `winnerSeats` = `winners`；`revealedHands` = hued 的 `{seat, tiles, huTile: lastHu.tile}`。
- `liuju` = `winners.length === 0`；`endReason` 原样传出。
- `fanDetails` 已是逐条 hu 事件（多胡自然多条）；`events` 顺序不变。
- **呼叫转移/杠上炮**（`transfer`/`refund` 事件）不受「已胡者不参与退税」影响：那是
  局中杠分归属，已胡者作为付款人/赢家照常参与；本条的「退税」仅指**荒庄退税**。
- 零和断言不变；`computeMahjongSettlement`（room-service）逐笔截断天然支持多 hu，
  rake 仍按最终正收益计——**本片不改资金算法**。

### 4.4 game-service（`packages/game-service`）

`games/runtime.ts`：`CreateGameInput` 增加 `variant?: MahjongVariant`。

`game/game.service.ts`：

- `startGame`：解析 `dto.variant`（仅麻将）；幂等判据增加「同 roomCode 的 variant 必须一致」
  （不一致 ⇒ `GAME_UNAVAILABLE`）；`rules` 漂移仍只 WARN、首次快照为真源。
- 创建会话时把 `variant` 传给 runtime。

`games/mahjong/runtime.ts`：`create` 把 `input.variant ?? 'xzdd'` 传给 `createMahjongSession`。

`games/mahjong/view.ts`：

- `variant` 进视图。
- `lastDrawTile`：仅 `state==='play' && currentPlayer===seat && seat!==undefined` 时填 `lastDraw.tile`。
- `huInfos` = `players.flatMap(p => p.huHistory)`（已有 `huInfos` 字段，语义改为全量）。
- `revealedHands`：xlch = hued；xzdd = `isOut && isHued`（现状）。
- `tingSeatsOf` / 本人 `ting`：xlch 下跳过 hued（已胡者不再显示听牌）。
- `claimsForMe`：
  - claim 窗口：hued 只出 `hu`/`pass`（peng/gang 由上层的 can* 过滤）；
  - play 分支：hued 过滤暗杠/直杠，保留弯杠；可出牌只由客户端高亮 `lastDrawTile`，
    服务端 `discard` 校验兜底。
- `pendingScoreChanges`（杠分预览）不变；已胡者参与。

`games/mahjong/record.ts`：

- 信封加 `variant`；座位加 `huHistory`，`hu` = 最后一条，`fan`/`multiplier` = 最后一条（兼容旧读）。
- `resultSummary.endReason` / `liuju` 用会话新口径；`huazhuSeats` 优先取 `settleMahjong` 的结果
  （避免记录侧再算一份）。
- `finalHand`：xlch hued 为冻结手牌（公开）；未胡者仍按现状（历史接口只给自己的初始手牌）。

### 4.5 room-service

#### 4.5.1 房间 meta（`rooms/rooms.service.ts`）

- `RoomMeta` / `Room` / `RoomInfo` 增加 `variant?: MahjongVariant`。
- `META_FIELDS` 追加 `'variant'`；`OPTIONAL_META_FIELDS` 追加 `'variant'`。
- `writeMeta`：非麻将/未指定 ⇒ 写**空串**（绝不写 `"undefined"`）。
- `readMeta`：空串/缺失 ⇒ `undefined`；**非空非法值 ⇒ 记 error 返回 `null`**（坏房不猜）。
- `create` 入参 `variant?`：仅 `gameType==='mahjong'` 合法；非麻将带 variant ⇒ `12012`。
- `join(code, userId, gameType, variant?)`：
  - 房间 variant 归一 `xzdd`；客户端缺省 variant = `xzdd`；
  - 两者不一致 ⇒ `GAME_UNAVAILABLE(12012)`「房间玩法变体与客户端不符」，**占座之前**拒绝；
  - xlch 房缺 variant 的旧客户端因此进不来。
- `toRoomInfo` 带 variant；`RoomInfo` 恰键集闸同提交更新。

#### 4.5.2 匹配（`match/match.service.ts`、`gateway/message.router.ts`）

- `matchQueueKey(mode, gameType, playerCount, baseScore, region, variant?)`：
  - `gameType==='mahjong' && variant==='xlch'` ⇒ 6 段
    `match:queue:{mode}:mahjong:xlch:{playerCount}:{baseScore}:{region}`；
  - 其余（含 xzdd / ddz / pdk）沿用今天的形状（xzdd 5 段、ddz 3 段、pdk 5 段）。
- `parseMatchQueueKey`：先 6 段（仅 mahjong+xlch），再 5 段（mahjong ⇒ xzdd，pdk ⇒ 无 variant），
  最后 3 段；`ParsedQueueKey` 增加 `variant?: MahjongVariant`。
- `MatchTicket` / `match:meta` 增加 `variant`（仅 xlch 写；缺失 = xzdd）。
- `sameDimensions` 比较 variant；`probeKey`/取消以票上的 `queueKey` 为准（现有纪律）。
- `addToQueue` 的 `dimensions` 增加 `variant`。
- `createGameRoom` 透传 variant 进房间 meta。
- `processQueue`：`gameEnabled` 之外加 `xlchEnabled` 闸 —— 关闸时**跳过 xlch 桶**（不撮合、不建房），
  存量票按总等待上限自然 `12007`；运营关闸前应先清池或接受这段时间的 12007。
- `handleMatch`：
  - 解析/校验 variant（缺省 xzdd；非麻将带 variant ⇒ 10001）；
  - xlch + `xlchEnabled=false` ⇒ `GAME_UNAVAILABLE(12012)`，**不入队**；
  - 入场门槛 `needed = baseScore × entryMultiplier(gameType, variant)`；
  - 维度含 variant。
- 指标 `match_queue_length`：聚合键加 variant（或至少把 xlch 单列）。

#### 4.5.3 开局（`rooms/rooms.start.ts`）

- `variant = room.variant ?? 'xzdd'`（**匹配房与好友房同一规则**；v0.2 的「匹配房恒 xzdd」作废）。
- xlch 且 `!configCache.mahjongXlchEnabled()` ⇒ `failPdkStart(..., 'xlch_off', ...)`，不 announce、
  不 start、不写 `playing`；重试预算耗尽后取消并 10007（与规则不可用同链）。
- `rules` 仍只读 `configCache.mahjongRules()`（纯规则）；variant 作为**独立参数**传给
  `startAndAnnounce` → `game.start({ variant })`。
- `announce` / `room.matched` / `room.state_update` 带 variant。
- 顺手修 `failPdkStart` 指标标签恒 `'paodekuai'`（低-7）。

#### 4.5.4 REST 建房/入座（`rooms/rooms.controller.ts`、`rooms.dto.ts`）

- `CreateRoomDto` / `JoinRoomDto` 增加 `variant?`（`@IsIn(['xzdd','xlch'])`）。
- `create`：显式白名单加 variant；xlch + 关闸 ⇒ 12012；非麻将 + variant ⇒ 12012；
  好友房开关仍第一道（12006）。
- `join`：传 variant 给 service；xlch 房缺 variant ⇒ 12012。
- `GET /rooms?gameType=mahjong` 返回两种变体，`RoomInfo.variant` 供列表标注；
  本片不加 `variant` 查询参数（客户端本地过滤 + 标注）。

#### 4.5.5 记录写入（`gateway/ws.gateway.ts`）

- `prepareRecord` 的麻将分支把信封的 `variant`、`seats[].huHistory` 透传进 `RecordWriteRequest`。
- `isValidRecordRequest` 白名单同步（新增字段不得被 outbox 丢弃）。

### 4.6 config-service / admin

- 新迁移：种子 `game.mahjong.xlchEnabled='false'`、`game.mahjong.xlchEntryMultiplier='10'`；
  down 删除两键。时间戳取 `1798…` 之后的新号段（先查库避免撞车）。
- `config-cache.service.ts`：
  - `mahjongXlchEnabled(): boolean`（默认 false）；
  - `mahjongXlchEntryMultiplier(): number`（缺省回落 `game.mahjong.entryMultiplier` → 10）；
  - `entryMultiplier(gameType, variant?)`：mahjong+xlch 读新键；其余不变。
- `client-config.controller.ts`：`games.mahjong.variants = { xlch: { enabled, entryMultiplier } }`；
  `/api/config` 顶层键集与 `/boot` 不动；`client-config.test.ts` 的精确夹具同改。
- `admin/app.js`：麻将配置页加两个控件（总闸、门槛倍率）+ `CONFIG_NOTES`；
  规则表单**不加**变体字段（D1）。
- 机械计数：`verify-admin-static.mjs` 的布尔/数值清单、`CONFIG_NOTES` 条数、
  `admin-mahjong-rules-form-probe.mjs` 的组/字段/番输入数**保持不变**（规则表单没动），
  但静态闸的配置键总数 +2。

### 4.7 历史 / 记录链

- 新迁移（user-service）：`game_records_mahjong.variant VARCHAR(8) NULL`；
  `game_record_players_mahjong.hu_history JSON NULL`。
- `record.rpc.controller.ts`：
  - `persistMahjong` 写 `variant`、每座 `hu_history`（JSON）；`hu`/`fan`/`multiplier` 取最后一条；
  - `won` = `result.winnerSeats.includes(seat.seat)`（不再用 `isOut`）；
  - `is_out` 继续写（xzdd 退场语义；xlch 恒 0）。
- `records.service.ts`：
  - 页面 SQL 增选 `r.variant`；座位 SQL 增选 `p.won`、`p.hu_history`；
  - `MahjongRecordView` 映射 `variant`、`won`、`huHistory`（或 `huCount`）；
  - 旧行：`variant NULL` ⇒ 客户端按 xzdd；`hu_history NULL` ⇒ 空，`huCount` 回落 `won ? 1 : 0`。
- `history.vue`：
  - 麻将筛选仍按 `gameType`（不要出现两条「麻将」）；
  - 每局卡片显示玩法标签（血战到底 / 血流成河）；
  - 「胡/未胡」改读 `won`；显示「胡×N」（N>1 时）。
- 风险：`scan.service.ts` 的 `RISK_WIN_RATE_MAHJONG_SQL` 改为
  `SUM(CASE WHEN p.score_change > 0 THEN 1 ELSE 0 END) AS wins`（净胜），
  `admin-risk.service.ts` 同口径；注释更新。

### 4.8 客户端（`apps/client`）

#### 4.8.1 玩法卡与 store

- `gameModes.ts`：
  - `GameMode` 增加 `variant?: MahjongVariant`；
  - `GAME_MODES` 的麻将条目拆成两条：`{ id:'mahjong', variant:'xzdd', name:'四川麻将·血战到底', ... }`
    与 `{ id:'mahjong', variant:'xlch', name:'四川麻将·血流成河', ... }`；
  - `modeKeyOf(mode)`：非麻将 = id；麻将 = `mahjong:xzdd` / `mahjong:xlch`；
  - `GameModeId` 改为复合键联合；`findMode` 按复合键查找（保留按 GameType 的辅助函数给历史页）。
- store：
  - 保留 `activeMode: string`（= GameType），新增 `activeVariant: MahjongVariant`（初值 xzdd）；
  - `activeModeKey` getter、`setActiveMode(id, variant?)`、`setActiveVariant(v)`；
  - `gamePlayable(id)` 之外增加 `variantEnabled(variant)`（读 `games.mahjong.variants.xlch.enabled`）；
  - `activeEntryMultiplier`：mahjong+xlch 读 variants.xlch.entryMultiplier，否则 `entryMultiplier`；
  - `applySnapshot` / `onRoomMatched` 同步 `activeMode`/`activeVariant`；
  - `reset()` 不清 `activeVariant`（与 `activeMode` 同族）。
- lobby：
  - 卡片列表按 `modeKeyOf` 渲染；`visibleModes` 过滤：麻将 xlch 需 `variantEnabled`；
  - 选中态 `modeKeyOf(m) === store.activeModeKey`；
  - 规则弹层按复合键查卡；麻将按 variant 选 `MAHJONG_RULE_SUMMARY` / `MAHJONG_XLCH_RULE_SUMMARY`；
  - 场次选项沿用 per-game 开关；xlch 卡的金币门槛提示用 `activeEntryMultiplier`。
- `game.vue`：
  - 标题/tagline 按复合键取卡；
  - `room.match` 载荷：`{ gameType, variant? }`（仅麻将）；
  - 好友房 `createRoom`/`joinRoom` 带 variant；
  - 再来一局按 `activeVariant`；
  - `rest.ts` 的 payload 类型加 variant。
- 历史页：玩法筛选去重（按 GameType），标签来自 record.variant。

#### 4.8.2 牌桌

- `MahjongBoard` / `SeatChip`：
  - 已胡 = `huInfos` 中有该座位；徽标「胡×N」；
  - `isOut` 仍用于血战退场态；
  - 结束文案：**xlch** `liuju ? '荒庄' : '牌墙摸完'`（有赢家不显示荒庄）；
    **xzdd 保持现有文案**（三家胡 / 荒庄 / 已胡 N 家）。
- 手牌/摸牌：
  - 自己 hued 时手牌渲染**一处**（`hand` 与 `revealedHands` 不双渲染）；
  - `lastDrawTile` 高亮且唯一可点；服务端 `discard` 兜底。
- Claim/ActionBar：
  - hued 的 claim 只显示胡/过；
  - play 状态杠按钮只保留弯杠（`addedGang`）；
  - 已胡者不能再碰/直杠/暗杠。
- 胡 banner：按 `(seat, 该座在 huInfos 中的第 N 条)` 去重；多胡按顺序播。
- 结算 `MahjongSettlement.vue`：
  - `variant` 文案；
  - 每人多胡逐条列出，合计净额；
  - 行高亮 = `winnerSeats`（胡过）；标题「你赢了/你输了」与输赢音效按**净分**；
  - `fanDetails` 按座位分组，不与单 `hu` Map 冲突。
- 历史页：玩法标签、`won`、胡次数。

#### 4.8.3 客户端配置与失败态

- `ClientGameConfig.variants?.xlch.enabled !== true` ⇒ xlch 卡隐藏（旧服务端/缺键 fail-safe）。
- 金币门槛：xlch 用 variant 的 entryMultiplier；服务端 14003 仍权威。
- 配置拉取失败：两张卡都按现有「未取到 ⇒ 不渲染」纪律（不猜）。

### 4.9 conformance

#### 4.9.1 driver（`tools/conformance/src/lib/mahjong-driver.ts`）

出牌优先级改为：**缺门牌 > （xlch 且该座位已胡时的 `lastDrawTile`）> hand[0]**。
理由：有缺门牌时必须先打缺门；血流已胡者只能打摸牌；其余情况（含整个 xzdd 路径）维持
`hand[0]` 不变，避免无谓改变 slice-36 的既有行为。补 driver 单测。

#### 4.9.2 新切片 `slice-38-mahjong-xlch`

1. **保存整份配置快照**（麻将 13 键 + levels），收尾整份还原；`xlchEnabled` 按 slice-36 纪律还原。
2. **好友房路径**：建 xlch 房 → 视图 `variant==='xlch'`、无泄漏 → 打到首胡 →
   断言对局未结束、某 hued 座位仍收到回合并**成功打出摸牌** → 打到墙空 →
   `endReason='wallEmptyWithHu'`、`winnerSeats` 与 `huInfos` 座位一致、4 座零和。
3. **免费匹配路径**：两个客户端（或驱动 + 机器人补位）匹配 xlch →
   `room.matched.variant==='xlch'`；同一底分下 xzdd 票与 xlch 票在**不同队列键**；
   关闸 `xlchEnabled=false` 后新匹配 12012（恢复）。
4. **金币场路径**：xlch 金币房入场门槛 = `baseScore × xlchEntryMultiplier`；
   机器人水位按同一倍率；长局结算逐笔截断/零和；记录 `variant/won` 正确。
5. **记录**：历史接口返回 `variant='xlch'`、`won` 与 `winnerSeats` 一致、`huHistory` 条数 = 胡次数。
6. **回归**：slice-36 全绿；slice-36 的 `endReason` 断言补 `wallEmptyWithHu`（低-3）；
   random 房在开关打开时仍是 xzdd。
7. 切片编号：已占 36/37 ⇒ 本片 **38**；`run.ts` 注册。

## 5. 测试判据

| 层 | 判据 |
|---|---|
| protocol | `parseMahjongVariant` 缺省/非法；`lastDrawTile` 只在本人视图；`variant` 在视图/结算/记录；config 两键解析；`ClientGameConfig.variants` 形状 |
| shared | 血流真值表：首胡不退场/冻结/只能打摸牌/禁碰直杠暗杠/弯杠/多次胡/结束=墙空；牌归属矩阵三行；已胡者照付自摸杠、不参与花猪查叫退税（含退税收款侧）；点炮后放炮者下家摸；零和；cloneSession 深拷 |
| shared | xzdd 全量现有测试绿；`nonFlowerPig` 非默认配置的修正回归 |
| game-service | 视图 variant/lastDrawTile 归属/hued 亮牌/claim 过滤/ting 跳过；记录 huHistory/variant；`game.start` variant 幂等 |
| room-service | room meta variant 写空串/读归一/坏值拒；恰集闸；队列键 6 段 xlch 与 5 段 xzdd 并存、旧票解析；sameDimensions/probe/cancel；xlch 闸四执法点；REST create/join variant；门槛三处一致 |
| config-service | 两键种子/客户端视图/精确夹具；`/api/config` 顶层键不变 |
| user-service | `won` 由 winnerSeats；`variant`/`hu_history` 迁移 up/down；历史 SQL/DTO；风控净胜 SQL |
| client | 两张卡身份/选中/规则弹层；xlch 卡门控；金币门槛用 variant 倍率；多胡四处读点；单次渲染；结束文案；结算/历史；再来一局/重连同步 variant |
| 机械闸 | config 键集、admin 计数、room meta 恰集、RoomInfo 恰键、conformance 键集、源闸全绿 |
| conformance | slice-38 真栈；slice-36 不回归；测试服配置整份还原 |
| 全量 | `pnpm exec turbo run test lint`、`pnpm verify:admin`、`pnpm verify:admin-mahjong-rules`、H5 build、真浏览器冒烟 |

## 6. 错误处理与边界

- **非法 variant**：协议/HTTP 入口 ⇒ 10001；非麻将带 variant ⇒ 12012。
- **xlch 关闸**：匹配/建房/入座 ⇒ 12012；开局最后防线 ⇒ `failPdkStart('xlch_off')`；
  存量票按总等待上限 12007（运营关闸前优先清池）。
- **旧数据**：无 variant ⇒ xzdd；旧记录 variant NULL ⇒ 按 xzdd 显示；
  旧规则 JSON 无新键 ⇒ 默认值（规则无新键，本片不改规则解析）。
- **坏 meta**：`variant` 非空非法 ⇒ 房间读回 `null`（坏房不静默降级）；空串/缺失 ⇒ xzdd。
- **牌墙空与 claim**：最后一次弃牌仍开窗口；窗口结算完无人胡才结束；xlch 同样。
- **余额耗尽/长局**：`computeMahjongSettlement` 逐笔截断；`writeOff` 既有口径；金币场门槛按
  variant 倍率；机器人水位同倍率。
- **旧客户端**：匹配恒 xzdd；xlch 房入座拒绝；`RoomInfo` 新增字段旧客户端忽略。
- **重连**：会话/视图带 variant，客户端按快照回写；不依赖本地记忆。
- **多副本**：variant 全在 Redis；`game.start` 幂等判据含 variant，避免同房变体漂移。
- **回滚**：`xlchEnabled=false` 即隐藏入口并停止新开局；进行中的 xlch 局继续打完（预期）。

## 7. 风险与对策

| 风险 | 对策 |
|---|---|
| 结算整段被跳过（有赢家 → wallEmptyWithHu） | D10 显式闸 `drawSettlement`；zero-sum + slice-38 断言 |
| 抢杠胡手牌永久 +1 | D8 矩阵 + 三种胡的回归（含下一回合张数） |
| 客户端卡片身份混乱 | D2 复合键 + 逐个读点清单 + 组件测试 |
| 队列旧 5 段票在部署窗口卡死 | D4 6→5→3 解析、xzdd 保持 5 段、旧票可撮合/清理测试 |
| 关闸后仍建房/重试噪声 | D6 四执法点 + processQueue 跳过 |
| 金币长局机器人中途没钱 | D12 三处倍率同接 + conformance 金币链 |
| 队列分裂导致匹配慢 | D13 上线前打开补位；好友房恒补机器人；conformance 30s 内开局 |
| 旧客户端进 xlch 房 | D18 入座 variant 强校验 |
| 历史赢家显示未胡 | D16 读取面补 `won`/variant；历史页测试 |
| 风控误报 | D17 净胜口径 + SQL 单测 |
| 机械门禁反复红 | D19 清单同提交；规则表单门禁保持不变 |
| 已胡机器人/托管软锁 | D20 autoAction/timeout 测试 |
| 多实例/回滚 | D22 Redis-only + 默认关 + 整份配置还原 |
| 规则文档与代码漂移 | 先改 `mahjong.md`，`doc-sync.test.ts` 锁关键词与默认值 |

## 8. 涉及文件（预估）

**规则/协议**：`docs/games/mahjong.md`、`packages/protocol/src/mahjong/{types,rule-summary,index}.ts`、
`packages/protocol/src/{config,messages,views,rpc,validate}.ts`、相关测试
**纯规则**：`packages/shared/src/mahjong/{session,actions,claims,settle,doc-sync.test}.ts` +
`actions.test.ts`/`settle` 相关测试、`packages/shared/src/index.ts`（如需导出）
**game-service**：`games/runtime.ts`、`game/game.service.ts`、`game/dto.ts`、
`games/mahjong/{runtime,view,record}.ts`
**room-service**：`rooms/{rooms.service,rooms.start,rooms.controller,rooms.dto}.ts`、
`match/match.service.ts`、`gateway/{message.router,ws.gateway}.ts`、
`config/config-cache.service.ts`、`currency/robot-funding.ts`、`currency/settle.service.ts`（如仅类型）
**config-service/admin**：新迁移、`config/client-config.controller.ts`、`admin/app.js`、
`scripts/verify-admin-static.mjs`、`scripts/admin-mahjong-rules-form-probe.mjs`（断言不变）
**user-service**：新迁移、`rpc/record.rpc.controller.ts`、`records/records.service.ts`、
`risk/{scan.service,admin-risk.service}.ts`
**客户端**：`gameModes.ts`、`stores/game.ts`、`pages/lobby/lobby.vue`、`pages/game/game.vue`、
`pages/history/history.vue`、`components/table/mahjong/*`、`components/MahjongSettlement.vue`、
`components/MahjongSeatChip.vue`（如涉及）、`net/rest.ts`、`composables/useGameSession.ts`、
`composables/useClientConfig.ts`、相关测试
**conformance**：`lib/mahjong-driver.ts`、`slices/slice-38-mahjong-xlch.ts`、`run.ts`、
`slices/slice-36-mahjong.ts`、`slices/slice-06-auth-rooms.ts`、`slices/slice-07.2-hardening.ts`

## 9. 审查记录

### 9.1 第 1 轮：设计摘要对抗审查（2026-11-25，独立 reviewer，摘要 → 本 spec）

| 级别 | 发现 | 处置 |
|---|---|---|
| 阻断-1 | `variant` 进 rules 与 admin 规则表单门禁互斥 | D1：variant 不进 `MahjongRulesConfig`；改走 `StartGameRequest.variant → session.variant`；§4.2 明确 rules 零改动 |
| 阻断-2 | 抢杠胡牌归属未定义，照抄会永久损坏被抢者手牌 | D8 + §4.3.2 矩阵；三种胡各写回归 |
| 高-1 | `wallEmptyWithHu` 会跳过花猪/查叫/退税；`winnerSeats`/`revealedHands`/`liuju` 仍按 `isOut` | D10 + §4.3.4 显式 `drawSettlement`；列必改清单 |
| 高-2 | 客户端两张卡身份按 GameType 键控，重复 key/选错文案 | D2 + §4.8.1 复合键与逐读点 |
| 高-3 | `xlchEnabled`/`xlchEntryMultiplier` 无客户端交付面 | D14 + §4.6 `ClientGameConfig.variants` |
| 高-4 | 入场门槛/机器人水位/客户端门槛三处倍率不一致 | D12 + §4.5.2/§4.6 |
| 高-5 | 队列变体维度接线点与旧 5 段兼容未定 | D4 + §4.5.2 6→5→3 解析 |
| 高-6 | kill switch 只在开局执法 | D6 + §4.5 四执法点 + processQueue 跳过 |
| 高-7 | 补位默认关 + 池子分裂，xlch 可能凑不齐 | D13：上线前置条件打开补位；conformance 断言 |
| 高-8 | 旧客户端可进 xlch 好友房 | D18：入座 variant 强校验；RoomInfo 带 variant |
| 高-9 | 历史读取面无 `won`/`winnerSeats`/variant | D16 + §4.7 读写两侧与迁移 |
| 高-10 | 风控胜率被「胡过」抬高且不分变体 | D17：净胜 `score_change > 0` |
| 高-11 | 机械门禁清单丢失 | D19 + §4.6/§5，并保留规则表单门禁不变 |
| 高-12 | `autoAction`/超时打最小牌会软锁 | D20 + §4.3.3 |
| 高-13 | v0.2 `rooms.start` 片段「匹配房恒 xzdd」逆转新需求 | D3/§4.5.3：匹配房与好友房同规则 `room.variant ?? 'xzdd'` |
| 低-1 | 退税收款侧是否排除已胡者未定义 | D9/§4.3.4：`toSeats` 只留 `eligible`（未胡者） |
| 低-2 | `nonFlowerPig` 改动会改变 xzdd 非默认配置行为 | §4.3.4 标注为有意修正；默认 `active` 不变；加回归 |
| 低-3 | driver 摸牌顺序、slice-36 endReason 断言、切片编号 | §4.9.1/§4.9.2：缺门优先；补 `wallEmptyWithHu`；新片 38 |
| 低-4 | 结算页「胡过但净负」文案/音效矛盾 | D15：行高亮按胡过，标题/音效按净分 |
| 低-5 | `rule-summary.ts` 有矛盾文案 | §4.2：新增 XLCH 文案并修血战句 |
| 低-6 | `activeVariant` 恢复路径、winnerSeats 去重、huHistory 第二真源 | §4.8.1 快照/匹配回写；`winnerSeats` 座位天然唯一；`huHistory` 只加记录侧，视图用 `huInfos` |
| 低-7 | 指标标签缺 variant、`failPdkStart` 恒 paodekuai | §4.5.2/§4.5.3 顺手修 |

### 9.2 第 2 轮：整份 spec 对抗审查（2026-11-25）

待独立 reviewer 审查后追加；结论通过前不进入实现计划。

## 10. 切片与顺序

1. **S1 协议 + 纯规则**：variant 类型/会话字段、huHistory、状态机、牌归属、终局/结算、视图/记录字段、单测。
2. **S2 服务链**：room meta、匹配队列/票、开局闸、配置键/admin、记录迁移/读写、风控口径。
3. **S3 客户端**：卡与 store、游戏页、牌桌、结算、历史。
4. **S4 真栈**：conformance slice-38、slice-36 回归、全量验证、真浏览器冒烟。

默认 `xlchEnabled=false`；每片独立可回滚；S3 完成且 S4 全绿后才在配置中心打开入口。
