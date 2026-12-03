# 四川麻将：血流成河（平行玩法）设计 spec

> 状态：**v0.3**（2026-11-25）。基于：
> - `docs/superpowers/specs/2026-10-29-mahjong-xlch-and-rule-switches-design.md`（下称 v0.2 spec）的
>   引擎规则裁决（其 S2 的范围已被本文件取代；S1 门清/中张/点杠花、S3 报牌语音不在本片）；
> - 2026-11-25 摘要对抗审查（2 阻断 / 13 高 / 7 低，见 §9.1）；
> - 2026-11-25 整份 spec 对抗审查（1 阻断 / 5 高 / 12 低，见 §9.2）；
> - 2026-11-25 用户追加：截断明细必须实时下发（D12b/§4.5.5）；门槛倍率与血战一致（默认 10）。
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
| **S1 协议 + 纯规则 + 会话兼容** | `MahjongVariant` 维度、`huHistory`（保留 `hu` 镜像）、旧会话 `loadSession` 归一、血流状态机、终局/结算、视图/记录字段、单测真值表 | ✅ 在途 xzdd 会话可继续 |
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
- 实时「截断明细」**纳入本片**（D12b）：截断金额随结算后的 `game.balances` 下发，
  不新增独立消息类型；独立消息版本（含推送时序改造）不在本片。
- 修 xzdd 现存的「多响重复删来源弃牌」历史行为（本片只登记，见 L-2）。

## 2. 与 v0.2 spec 的关系

- **沿用**：v0.2 §3 的 D4–D9（结束=墙空、`hued` 与 `isOut` 分离、冻结手牌、胡后禁碰/直杠/暗杠可弯杠、已胡照付但不参与花洒/查叫/退税、点炮后放炮者下家摸）与 §4.3 的引擎做法。
- **取代**：v0.2 的 D1/D2/D14 入口与范围（由「房间级、仅好友房、全局单闸」升级为「平行玩法、全量场次、独立队列」）。
- **修正**：v0.2 把 `variant` 放进 `MahjongRulesConfig` 的做法改为**会话独立字段**（阻断-1）；v0.2 未定义的抢杠牌归属补矩阵（阻断-2）；v0.2 的 `rooms.start` 片段「匹配房恒 xzdd」作废（高-13）。
- v0.2 文件顶部加一行状态注记，避免两份 spec 被同时当作现行方案。

## 3. 决策表

| # | 决策 | 结论 | 依据 / 审查修正 |
|---|---|---|---|
| **D1** | 玩法载体 | `GameType` 仍 `mahjong`；新增 `MahjongVariant='xzdd'\|'xlch'`；**variant 不进 `MahjongRulesConfig`**，经 `StartGameRequest.variant → CreateGameInput.variant → MahjongSession.variant` 贯穿；读点统一 `variantOf(s) = s.variant ?? 'xzdd'` | 阻断-1（第 1 轮）；第 2 轮 B-1：`session.variant` 必须可缺省读 |
| **D2** | 客户端入口 | 大厅两张麻将卡；`GameMode` 加 `variant?`，卡片身份 = `(id, variant)` 复合键；store 保留 `activeMode=GameType` + 新增 `activeVariant`；逐读点清单见 §4.8.1 | 高-2（第 1 轮）；第 2 轮 H-5 |
| **D3** | 首发场次 | **免费匹配 + 金币场 + 好友房全量**（用户裁决） | 用户 2026-11-25 拍板 |
| **D4** | 匹配队列 | xzdd **保持 5 段键**；xlch 新增 6 段键 `match:queue:{mode}:mahjong:xlch:{playerCount}:{baseScore}:{region}`；解析顺序 6→5→3，5 段麻将回落 xzdd | 高-5（第 1 轮）；第 2 轮 L-10 回滚清理 |
| **D5** | 房间 meta | `variant` 进 `META_FIELDS` + `OPTIONAL_META_FIELDS`（房间 Hash **9 字段**，非麻将写空串）；空串/缺失读 `undefined`，**非空非法值 ⇒ 坏房 `null` + error**；`RoomInfo.variant` **仅麻将房条件出**（ddz/pdk 保持旧键集） | 高-1/高-11（第 1 轮）；第 2 轮 L-5 |
| **D6** | kill switch | `game.mahjong.xlchEnabled`（默认 false）；执法点：`room.match` 12012、`processQueue` **先跑超时/到期再跳过 xlch 桶**、REST 建房/入座 12012、`rooms.start` **fatal 取消**、WS `room.join` 12012、客户端卡片隐藏 | 高-6（第 1 轮）；第 2 轮 H-3：不得在扫描入口早退，否则存量票永远等不到 12007 |
| **D7** | 引擎状态 | `isOut` 只表示「退场」；`huHistory` **纯新增**，`hu` 保留为最后一条兼容镜像；`loadSession` 归一 `huHistory ?? (hu?[hu]:[])`、`variant ?? 'xzdd'`；`cloneSession` 深拷 | B-1：替代单 `hu` 会冻结在途 xzdd 会话 |
| **D8** | 抢杠牌归属 | §4.3.2 矩阵；xlch 多响用**显式 first-winner 标志**（不得复用 `tileFromHand` 的旧语义）；xzdd 现行为不动、登记偏差 | 阻断-2（第 1 轮）；第 2 轮 L-2 |
| **D9** | 胡后限制 | 手牌冻结；每回合摸一打一，只能打刚摸的牌（弯杠后打补牌）；不能碰/直杠/暗杠；**可弯杠**；可继续自摸/点炮/抢杠胡；已胡者照付自摸/杠分、可被点炮；不参与花猪/查叫/**荒庄退税**（退税收款侧也不含）；局中呼叫转移/杠上炮照常参与 | v0.2 D6–D8；第 2 轮 L-3/L-4 |
| **D10** | 终局与结算 | 血流仅墙空结束；`endReason` = 有赢家 `wallEmptyWithHu` / 无赢家 `wallEmpty`；`winnerSeats` = huHistory 非空；`liuju` = 无赢家；花猪/查叫/退税按 `notHued`，且血流在两种墙空结局都跑；xzdd 默认路径零变化 | 高-1（第 1 轮） |
| **D11** | 协议字段 | 新增 `lastDrawTile?`（仅本人）、`variant?`（**可选**，滚动部署兼容）、`huHistory?`、`SettlementResult.variant?`、记录字段；`MahjongRulesClientView` 不变 | v0.2 D17；B-1：api-gateway 出站校验会丢坏帧 |
| **D12** | 金币经济 | `game.mahjong.xlchEntryMultiplier` **默认 10 = 与血战一致**（可调高）；**入场门槛、机器人水位（ensure/afterSettle/computeTop）、客户端门槛三处共用**；接受「输光截断」，但**截断明细必须实时下发**（D12b）；conformance 断言代表长局 + 构造截断场景断言明细 | 高-4（第 1 轮）；第 2 轮 H-4；用户 2026-11-25 裁决「截断通道必须」「倍率与血战一致」 |
| **D12b** | 截断明细通道 | 在 `computeMahjongSettlement` 的逐笔 `pay()`/burn 截断处累计 `writtenOff`；随结算后的 **`game.balances`** 下发 `writtenOff: Array<{seat,amount,reason}>`（复用协议既有 `writtenOff` 形状）；outbox 条目携带；客户端合并进结算面板，显示「座位 N 因余额不足少付 X」；**不新增消息类型** | 用户要求实时；`game.balances` 已是结算完成后的唯一玩家可见消息，时序天然正确 |
| **D13** | 机器人补位 | 复用 `freeBotFillEnabled`/`goldBotFillEnabled`；上线前置条件 = 打开这两个键（对两变体同时生效）；机器人水位按 variant 倍率 | 高-7（第 1 轮）；第 2 轮 H-4 |
| **D14** | 客户端配置交付 | `ClientGameConfig.variants?: { xlch: { enabled, entryMultiplier } }`；`/api/config` 顶层键集与 `/boot` 不动 | 高-3（第 1 轮） |
| **D15** | 客户端牌桌 | 胡次数从 `huInfos` 按座位派生；`lastDrawTile` 高亮且唯一可点；claim 只给胡/过；杠只留弯杠；banner 按 `(座位, 第 N 次)` 去重（不要求全局时序）；结算逐条多胡；输赢文案/音效按净分 | 高-2/低-4（第 1 轮）；第 2 轮 L-1 |
| **D16** | 记录链 | 记录加 `variant` 列、座位加 `hu_history` JSON；`won` 从 `winnerSeats` 写；读取 SQL/DTO/历史页补 `won`/`variant`/胡次数；旧行 null 兼容；**variant 真源 = `result.variant`** | 高-9（第 1 轮）；第 2 轮 L-9 |
| **D17** | 风控口径 | `won` 语义 = 「胡过」；麻将胜率 SQL 改为**净胜** `score_change > 0`，并排除 `burn` 中的花猪座 | 高-10（第 1 轮）；第 2 轮 L-6 |
| **D18** | 旧客户端兼容 | 匹配缺 variant = xzdd；**WS `room.join` 与 REST join 都校验 variant**；xlch 房缺 variant ⇒ 12012；`RoomInfo`/三个 `room.matched` 生产者/`room.state_update` 带 variant；重连/再来一局回写 | 高-8（第 1 轮）；第 2 轮 H-1 |
| **D19** | 机械门禁 | 配置键联合/精确集、admin 四处计数、room meta 恰集（8→9）、RoomInfo 条件键、`match:meta` 精确 set、`match_queue_length` 标签、conformance 键集、源闸全部同提交；规则表单门禁**保持不动** | 高-11；第 2 轮 L-5 |
| **D20** | 自动决策 | 血流已胡者的 `autoAction`/超时/托管必须打 `lastDraw.tile` 并可推进一回合；机器人共用 | 高-12（第 1 轮） |
| **D21** | 信息边界 | `lastDrawTile` 只进本人视图；`huHistory`/已胡手牌是公开信息；牌墙/RNG 永不出站 | v0.2 D17；§4.4 |
| **D22** | 多实例/回滚 | variant 只落 Redis；`game.start` 幂等判据归一后比较 variant；**回滚前先关闸并清 xlch 队列键**（旧扫描器不认 6 段键，ZSet 成员无 TTL） | 第 2 轮 L-10 |
| **D23** | 验证 | 单测真值表 + conformance `slice-38`（免费/金币/好友）+ slice-36 回归 + 全量 test/lint/build；新切片号 38 | 低-3（第 1 轮） |
| **D24** | 切片顺序 | S1 协议+引擎+会话归一 → S2 服务/配置/记录 → S3 客户端 → S4 conformance/全量；默认 `xlchEnabled=false` 直到全绿 | 每片独立可回滚 |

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
- §6 荒庄：血流在墙空时，花猪/查叫/退税只作用于**未胡者**；已胡者参与的杠分在**局中即终局**，
  荒庄不再退回（不是「不进不出」）。
- §7 超时与托管：已胡者自动决策 = 打刚摸的牌；claim 自动 = 胡/过。
- §8 配置键：新增 `game.mahjong.xlchEnabled`、`game.mahjong.xlchEntryMultiplier`；
  注明 **variant 不在 `game.mahjong.rules` 内**，由房间/匹配维度决定。
- §9「首版不做」删除「血流成河」；保留 2/3 人、多局轮庄等。
- §8.1 客户端介绍：按 variant 参数化文案（见 §4.8.1）。

### 4.2 协议层（`packages/protocol`）

`mahjong/types.ts`：

```ts
export type MahjongVariant = 'xzdd' | 'xlch';
export function parseMahjongVariant(value: unknown, path: string): MahjongVariant; // 缺省 xzdd
```

- `MahjongPlayerView` 增加：
  - `variant?: MahjongVariant`（**可选**；新代码必填，旧会话/滚动部署回落 xzdd）
  - `lastDrawTile?: Tile`（**仅接收者本人**，且 `state==='play'`、`currentPlayer===seat`）
- `MahjongRecordSeat` 增加 `huHistory?: MahjongHuInfo[]`；`hu` 保留为**最后一条**（旧读侧兼容）。
- `MahjongSettlementResult` 增加 `variant?: MahjongVariant`（旧服务端缺省 ⇒ xzdd）。
- `MahjongRecordEnvelope` 增加 `variant?: MahjongVariant`。
- `MahjongRecordView` 增加 `variant?: MahjongVariant`（旧记录 null）、
  `seats[].won?: boolean`（可选：S1 先不强制，S2 输出）、`seats[].huHistory?: MahjongHuInfo[]`（或 `huCount`）。
- `MahjongRobotFeatures` 增加 `variant?: MahjongVariant`（机器人决策只需它；无新泄漏）。

`mahjong/rules.ts`：**零改动**（变体不进规则）。`parseMahjongRules` 仍只认原 17 键。

`mahjong/rule-summary.ts`：`buildMahjongRuleSummary(rules?, variant?)` 参数化；xlch 只替换流程段，
保留后台配置驱动的计分/番表段（34 行 `MAHJONG_FAN_INFO`）；修血战段
「一家胡牌后不离场」这句与血战口径矛盾的文案（第 1 轮低-5；第 2 轮 L-7）。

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
- `game.balances` payload 增加
  `writtenOff?: Array<{ seat: number; amount: number; reason: 'insufficientBalance' | 'flowerPigBurn' }>`
  （D12b；旧服务端/旧条目缺失 = 空）。

`views.ts` / room-service `RoomInfo`：增加 `variant?: MahjongVariant`（仅麻将房条件出）。

`rpc.ts`：

- `StartGameRequest` 增加 `variant?: MahjongVariant`（内部 RPC；仅麻将）。
- `RecordWriteRequest`：
  - 顶层增加 `variant?: MahjongVariant`（信封冗余；**真源 = `result.variant`**）。
  - `seats[]` 增加 `huHistory?: MahjongHuInfo[]`。

`validate.ts`：

- `parseMahjongVariant` 的非法值 ⇒ `ProtocolError`（10001）。
- `assertMahjongPlayerView` 校验 `variant` 枚举（可选）、`lastDrawTile` 可选 `assertTile`。
- `assertMahjongSettlement` 校验 `variant`（可选）。
- `room.match`/`room.join`/`room.matched` 的 variant 只在麻将载荷合法。

### 4.3 纯规则层（`packages/shared/mahjong`）

#### 4.3.1 会话与在途兼容

```ts
interface MahjongPlayer {
  isOut: boolean;              // 只表示退场；xlch 恒 false
  hu: MahjongHuInfo | null;    // 兼容镜像 = huHistory 最后一条
  huHistory: MahjongHuInfo[];  // 新代码必写；旧会话缺失时由 loadSession 归一
  /* 其余不变 */
}
interface MahjongSession {
  variant?: MahjongVariant;    // 新会话必写；读点统一 variantOf()
  /* 其余不变 */
}
```

- 新增 helper：
  - `variantOf(s) = s.variant ?? 'xzdd'`
  - `huHistoryOf(p) = p.huHistory ?? (p.hu ? [p.hu] : [])`
  - `isHued(p) = huHistoryOf(p).length > 0`
  - `notHuedSeats(s) = players.filter(p => !p.isOut && !isHued(p))`
  - `lastHuOf(p) = huHistoryOf(p).at(-1) ?? p.hu ?? null`
- `loadSession`（game-service `game.service.ts`）增加旧会话归一：
  `variant ?? 'xzdd'`、每座 `huHistory ?? (hu ? [hu] : [])`；与现有 `gameType`/`timeoutCount`/
  `trustee` 迁移同一位置。**S1 必须包含它**，否则部署窗口内 1h TTL 的在途 xzdd 局会视图报错/冻结。
- 新代码写胡时**同时** push `huHistory` 并更新 `hu = 最后一条`；旧读侧不受影响。
- `createMahjongSession` 入参加 `variant?: MahjongVariant`，缺省 `xzdd`。
- `cloneSession` 深拷 `huHistory`（每条 `{...h}`）。
- `finish` / `finishMahjong`：`winnerSeats = players.filter(isHued).map(seat)`；
  `liuju = winnerSeats.length === 0`；`endReason` 由调用方给。
- `activeSeats` 语义**不变**（`!isOut`）。xlch 下恒 4 人；xzdd 下已胡者退场。

#### 4.3.2 胡牌与牌的物理归属

`markHu(session, seat, fromSeat, tile, score, tileFromHand)` 按 `variant` 分支。

**xlch 矩阵**：

| 胡类型 | 来源 | 赢家手牌 | 来源手牌/弃牌堆 |
|---|---|---|---|
| 自摸 | `lastDraw.tile` | **移出**该张（回到冻结张数） | — |
| 点炮 | 弃牌 | **不加** | 从来源 `discards` 移除该张；**仅第一个赢家实际移除**，后续 no-op |
| 抢杠 | 被抢者手牌第 4 张 | **不加** | 从被抢者手牌移除；**仅第一个赢家实际移除** |

- 多响实现：`resolveClaims` 给每个赢家传 `winnerIndex`（0..n-1）；xlch 的移除动作只在
  `winnerIndex === 0` 执行。**不得**复用现有 `tileFromHand = rob && i === 0` 的语义——
  点炮多响时现有 xzdd 分支会让**每个**赢家去删一张来源弃牌（可能删到更早的同型牌）。
- xzdd 现行为**逐字保留**（自摸保留 14；点炮/抢杠加入赢家手牌；多响重复删来源弃牌），
  后者登记到 `docs/superpowers/plans/deviation-ledger.md`，不在本片修（L-2）。
- xlch 下被胡的牌**离开牌局**，不进入任何手牌；`lastDraw` 由后续摸牌覆盖。
- 三种情况各写回归：胡后赢家手牌张数、被抢者下一回合手牌张数、记录 `finalHand`。

`addHuEvent`：付款人不变——自摸 = `activeSeats`（xlch 含已胡者）除自己；点炮/抢杠 = `[fromSeat]`。

#### 4.3.3 胡后限制

- `checkHu`：仍只拒绝 `isOut`；**允许 hued**（xlch 多次胡）。
- `canPeng` / `canGangFromDiscard`：xlch 下 `isHued` ⇒ false（xzdd 的 hued 本就 `isOut`）。
- `concealedGang`：xlch 下 `isHued` ⇒ `ProtocolError`。
- `addedGang`：hued **允许**（弯杠）；抢杠窗口候选 = `activeSeats`（含 hued）。
- `discard`：xlch 下 hued 只能打 `lastDraw.tile`；否则 `ProtocolError('血流成河已胡后只能打出刚摸的牌')`。
  **缺门守卫保留**：已胡者摸到自己的缺门牌时 `mustClearLack`/`canDiscard` 会触发，而此时
  刚摸的牌正是缺门牌，两条规则一致；不得因为「已胡者无缺门」删掉守卫（L-3）。
- `applySelfDrawHu`：xlch 不置 `isOut`；移出 `lastDraw.tile`；push `huHistory` + 更新 `hu`；
  随后下家摸牌。
- `resolveClaims`：xlch 多响每个赢家都 push `huHistory` + 更新 `hu`、不改手牌；
  随后 `nextActiveSeat(fromSeat)` 摸牌。
- `checkFinished`：xlch **只有 `wall.length === 0`** 结束；xzdd 保留 `threeWinners` 与墙空。
- 新增 `hasWinners(s) = variantOf(s)==='xlch' ? players.some(isHued) : players.some(isOut)`；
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
const variant = variantOf(session);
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
- 荒庄退税：`toSeats` 只保留 `eligible` 的付款人。xlch 已胡付款人的杠分**在局中即终局**，
  荒庄不再退回（零和不变；规则文档 §6 按此措辞，不用「不进不出」）。
- `winnerSeats` = `winners`；`revealedHands` = hued 的 `{seat, tiles, huTile: lastHuOf(p)!.tile}`。
- `liuju` = `winners.length === 0`；`endReason` 原样传出。
- `fanDetails` 已是逐条 hu 事件（多胡自然多条）；`events` 顺序不变。
- **呼叫转移/杠上炮**（`transfer`/`refund` 事件）不受「已胡者不参与荒庄退税」影响：
  那是局中杠分归属，已胡者作为付款人/赢家照常参与。
- 零和断言不变；`computeMahjongSettlement`（room-service）逐笔截断天然支持多 hu，
  rake 仍按最终正收益计——**本片不改资金算法**（截断明细见 D12b/§4.5.5）。

### 4.4 game-service（`packages/game-service`）

`games/runtime.ts`：`CreateGameInput` 增加 `variant?: MahjongVariant`。

`game/game.service.ts`：

- `startGame`：解析 `dto.variant`（仅麻将）；幂等判据用**归一后**比较
  `(existing.variant ?? 'xzdd') === (dto.variant ?? 'xzdd')`（不能严格比较，否则部署窗口
  旧会话会误报 12012、耗尽重试后取消房）；`rules` 漂移仍只 WARN、首次快照为真源。
- `loadSession`：旧会话归一 `variant ?? 'xzdd'`、`huHistory ?? (hu ? [hu] : [])`（B-1）。
- 创建会话时把 `variant` 传给 runtime。

`games/mahjong/runtime.ts`：`create` 把 `input.variant ?? 'xzdd'` 传给 `createMahjongSession`。

`games/mahjong/view.ts`：

- `variant: variantOf(session)` 进视图（可选字段，新代码必填）。
- `lastDrawTile`：仅 `state==='play' && currentPlayer===seat` 时填 `lastDraw.tile`。
- `huInfos` = `players.flatMap(p => huHistoryOf(p))`（已有字段，语义改为全量；
  **按座位分块，不保证全局时序**；客户端按每座计数去重，见 §4.8.2）。
- `revealedHands`：xlch = hued；xzdd = `isOut && isHued`（现状）。
- `tingSeatsOf` / 本人 `ting`：xlch 下跳过 hued（已胡者不再显示听牌）。
- `claimsForMe`：
  - claim 窗口：hued 只出 `hu`/`pass`（peng/gang 由 can* 过滤）；
  - play 分支：hued 过滤暗杠，保留弯杠；可出牌由客户端高亮 `lastDrawTile`，
    服务端 `discard` 校验兜底。
- `pendingScoreChanges`（杠分预览）不变；已胡者参与。
- `buildRobotInput` 加 `variant`（可选）。

`games/mahjong/record.ts`：

- 信封加 `variant: variantOf(session)`；座位加 `huHistory`（副本），`hu` = 最后一条，
  `fan`/`multiplier` = 最后一条（兼容旧读）。
- `resultSummary.endReason` / `liuju` 用会话新口径；`huazhuSeats` 优先取 `settleMahjong` 的结果
  （避免记录侧再算一份）。
- `finalHand`：xlch hued 为冻结手牌（公开）；未胡者仍按现状（历史接口只给自己的初始手牌）。

### 4.5 room-service

#### 4.5.1 房间 meta（`rooms/rooms.service.ts`）

- `RoomMeta` / `Room` / `RoomInfo` 增加 `variant?: MahjongVariant`。
- `META_FIELDS` 追加 `'variant'`（房间 Hash **9 字段**）；`OPTIONAL_META_FIELDS` 追加 `'variant'`。
- `writeMeta`：非麻将/未指定 ⇒ 写**空串**（绝不写 `"undefined"`）。
- `readMeta`：空串/缺失 ⇒ `undefined`；**非空非法值 ⇒ 记 error 返回 `null`**（坏房不猜）。
- `create` 入参 `variant?`：仅 `gameType==='mahjong'` 合法；非麻将带 variant ⇒ `12012`。
- `join(code, userId, gameType, variant?)`：
  - 房间 variant 归一 `xzdd`；客户端缺省 variant = `xzdd`；
  - 两者不一致 ⇒ `GAME_UNAVAILABLE(12012)`「房间玩法变体与客户端不符」，**占座之前**拒绝；
  - xlch 房缺 variant 的旧客户端因此进不来。
- `toRoomInfo`：**仅麻将房**输出 `variant`；ddz/pdk 保持旧键集（L-5）。
- `GET /rooms?gameType=mahjong` 返回两种变体，`RoomInfo.variant` 供列表标注/过滤。

#### 4.5.2 匹配（`match/match.service.ts`、`gateway/message.router.ts`）

- `matchQueueKey(mode, gameType, playerCount, baseScore, region, variant?)`：
  - `gameType==='mahjong' && variant==='xlch'` ⇒ 6 段
    `match:queue:{mode}:mahjong:xlch:{playerCount}:{baseScore}:{region}`；
  - 其余（含 xzdd / ddz / pdk）沿用今天的形状（xzdd 5 段、ddz 3 段、pdk 5 段）。
- `parseMatchQueueKey`：先 6 段（仅 mahjong+xlch），再 5 段（mahjong ⇒ xzdd，pdk ⇒ 无 variant），
  最后 3 段；`ParsedQueueKey` 增加 `variant?: MahjongVariant`。
- `MatchTicket` / `match:meta` 增加 `variant`（**仅 xlch 写**；缺失 = xzdd；保持 ddz/pdk 的
  精确 `toEqual` 夹具不变）。
- **所有** variant 传参点（H-1/L-11 点名）：
  - `sameDimensions` 比较 variant；
  - 换队日志与「已在队列中」判定；
  - `probeKey`/取消以票上的 `queueKey` 为准（现有纪律），`otherModes` 的探测重建键带 variant；
  - `addToQueue` 的 `dimensions`；
  - `createGameRoom` 透传 variant 进房间 meta；
  - `match_queue_length` 指标标签加 variant。
- `processQueue` 的 kill-switch 时序（H-3）：
  - **不得**像 `gameEnabled` 那样在扫描入口早退；
  - 每轮先执行既有超时/到期失败（`failExpired`，30s 补位窗口）逻辑，让存量 xlch 票在
    该窗口拿到 12007，再对 `xlchEnabled=false` 的 xlch 桶跳过撮合/建房；
  - 新增「关闸时存量票仍能按 30s 窗口收到 12007」「4 人满桶关闸不建房」用例。
- `handleMatch`：
  - 解析/校验 variant（缺省 xzdd；非麻将带 variant ⇒ 10001）；
  - **已在队且同维度**的请求**先** 12009（沿用既有 D8 顺序契约；关闸判定在其后），
    新入队/换队才走 xlch 关闸；
  - xlch + `xlchEnabled=false` ⇒ `GAME_UNAVAILABLE(12012)`，**不入队**；
  - `room.match` 的 `practice` 场次：关闸（12012）先于好友房 12006（两者都是拒绝、不丢队；
    REST create/join 仍保持 12006 第一道，见 §4.5.4）；
  - 入场门槛 `needed = baseScore × entryMultiplier(gameType, variant)`；
  - 维度含 variant。
- `match:meta` 坏 variant：读回归一 `xzdd` + WARN（与 `gameType` 同纪律）。

#### 4.5.3 开局（`rooms/rooms.start.ts`）

- `variant = room.variant ?? 'xzdd'`（**匹配房与好友房同一规则**；v0.2 的「匹配房恒 xzdd」作废）。
- xlch 且 `!configCache.mahjongXlchEnabled()` ⇒ **fatal**：立即取消房 + `system_warning(10007)` +
  归池机器人；**不进入 5 次重试**（关闸期间重试不可能成功）。新增 `StartRoomOutcome` 分支或
  `failPdkStart` 的 fatal 标志。
- `rules` 仍只读 `configCache.mahjongRules()`（纯规则）；variant 作为**独立参数**传给
  `startAndAnnounce` → `game.start({ variant })`。
- `announce` / `room.matched` / `room.state_update` 带 variant。
- 顺手修 `failPdkStart` 指标标签恒 `'paodekuai'`（第 1 轮低-7）。

#### 4.5.4 入座与 `room.matched`（H-1）

- **WS `handleJoin`**（`message.router.ts`）：与 REST join 同款 variant 相等校验，
  在登记座位/清票**之前**；xlch 房缺/错 variant ⇒ 12012。
- `room.matched` 的**三个生产者**全部带 variant：
  1. `rooms.start.ts` 的 `announce`；
  2. `ws.gateway.ts` 的 `match:events` 推送；
  3. `ws.gateway.ts` 的连接补推（直接读 room meta）。
- `onRoomStateChanged` / `room.state_update` 的 meta（`message.router` 与 `ws.gateway` 两处）
  带 variant。
- REST `CreateRoomDto` / `JoinRoomDto` 增加 `variant?`（`@IsIn(['xzdd','xlch'])`）；
  `create` 白名单加 variant；xlch + 关闸 ⇒ 12012；非麻将 + variant ⇒ 12012；
  好友房开关仍第一道（12006）。`join` 传 variant 给 service。

#### 4.5.5 截断明细（D12b，用户裁决「必须」）

现有链路：`game.settlement` 先广播**规则分差**（未截断）；随后 `SettleService.settle()`
（金币场限定）逐笔扣款并广播 `game.balances`（真实余额）。截断只发生在后者，所以明细必须
挂在 `game.balances` 上。

- `computeMahjongSettlement` 内部：
  - `pay(from, to, amount)` 中 `actual < amount` 时，把 `amount - actual` 累计到
    `writtenOffBySeat.get(from)`；reason = `'insufficientBalance'`；
  - 花猪 burn 的 `actual < amount` 时同样累计，reason = `'flowerPigBurn'`；
  - 同一座位同一 reason 合并成一条，避免长局产生上百条；
  - `SettleComputation` 增加
    `writtenOff: Array<{ seat: number; amount: number; reason: 'insufficientBalance' | 'flowerPigBurn' }>`；
    ddz/pdk 恒空数组。
- `SettleOutboxEntry` 增加可选 `writtenOff`（旧条目缺失 = 空）。
- `SettleBroadcastFn` 增加 `writtenOff` 参数；`WsGateway.bindBroadcast` 把它放进
  `game.balances` 载荷：`{ balances, gameType?, playerCount?, writtenOff?: [...] }`。
- 协议 `game.balances` payload 增加可选 `writtenOff`；`validate.ts` 断言
  `seat` 为非负整数、`amount` 为正整数、`reason` 为两个枚举之一。
- 非金币场（免费/好友房）不跑 `settle()` ⇒ 无 `game.balances`、无截断，天然无此消息。
- 结算失败/入 outbox 时，sweeper 重放会带着 outbox 里的 `writtenOff` 再广播；
  旧 outbox 条目按空数组处理。
- **历史记录不持久化截断明细**（记录链与 settle 并行、无可靠时序）；实时面板是唯一权威展示；
  如需历史可另立片给 `game_records_mahjong` 加列。

#### 4.5.6 记录写入（`gateway/ws.gateway.ts`）

- `prepareRecord` 的麻将分支把信封的 `variant`、`seats[].huHistory` 透传进 `RecordWriteRequest`。
- `isValidRecordRequest` 只做最小形状校验、原样保存整份请求，**新增字段本就不会被丢**
  （第 1 轮表述有误，L-12）；真正要改的是 `prepareRecord` 与（如需）
  `record.rpc.controller.ts` 的 `invalidMahjongReason`。

### 4.6 config-service / admin

- 新迁移：种子 `game.mahjong.xlchEnabled='false'`、`game.mahjong.xlchEntryMultiplier='10'`；
  down 删除两键。时间戳取 `1798…` 之后的新号段（先查库避免撞车）。
- `config-cache.service.ts`：
  - `mahjongXlchEnabled(): boolean`（默认 false）；
  - `mahjongXlchEntryMultiplier(): number`（缺键回落 `game.mahjong.entryMultiplier` → 10；
    种子键默认 **10**）；
  - `entryMultiplier(gameType, variant?)`：mahjong+xlch 读新键；其余不变。
- 机器人水位（H-4）：
  - `RobotFunding.ensureBots(botIds, gameType, variant?)` 与 `computeTop` 用
    `entryMultiplier(gameType, variant)`；
  - `SettleRobotHook.afterSettle(balances, gameType, variant?)`；`finalize` 从房间/结算结果取
    `variantOf` 传入；
  - `rooms.start.fillBots` 与 `settle.finalize` 的调用点同步。
- 截断明细（D12b）：
  - `computeMahjongSettlement` 在 `pay()`/burn 截断处累计 `writtenOff`（同座同 reason 合并）；
  - `SettleComputation.writtenOff`、`SettleOutboxEntry.writtenOff`（可选，旧条目空）；
  - `SettleBroadcastFn` 增参；`WsGateway.bindBroadcast` 写入 `game.balances.writtenOff`。
- `client-config.controller.ts`：`games.mahjong.variants = { xlch: { enabled, entryMultiplier } }`；
  `/api/config` 顶层键集与 `/boot` 不动；`client-config.test.ts` 的精确夹具同改。
- `admin/app.js`：麻将配置页加两个控件（总闸、门槛倍率）+ `CONFIG_NOTES`；
  规则表单**不加**变体字段（D1）。
- 机械计数：`verify-admin-static.mjs` 的四处计数（IA/notes/布尔/控件）按新增 2 键更新；
  `admin-mahjong-rules-form-probe.mjs` 的组/字段/番输入数**保持不变**（规则表单没动）。

### 4.7 历史 / 记录链

- 新迁移（user-service）：`game_records_mahjong.variant VARCHAR(8) NULL`；
  `game_record_players_mahjong.hu_history JSON NULL`。
- `record.rpc.controller.ts`：
  - `persistMahjong` 写 `variant`、每座 `hu_history`（JSON）；`hu`/`fan`/`multiplier` 取最后一条；
  - **variant 真源 = `result.variant ?? req.variant ?? 'xzdd'`**（双源时以 result 为准）；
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
- 风控（D17）：
  - `RISK_WIN_RATE_MAHJONG_SQL` 改为
    `SUM(CASE WHEN p.score_change > 0 AND NOT JSON_CONTAINS(r.burn, JSON_OBJECT('seat', p.seat)) THEN 1 ELSE 0 END) AS wins`
    （净胜，并排除 `burn` 花猪座）；`admin-risk.service.ts` 同口径；
  - 注释写明：净胜 = 规则事件账净额，**不含 rake/截断**；burn48 花猪不计胜。

### 4.8 客户端（`apps/client`）

#### 4.8.1 玩法卡、store 与逐读点（H-1/H-2/H-5）

- `gameModes.ts`：
  - `GameMode` 增加 `variant?: MahjongVariant`；
  - `GAME_MODES` 的麻将条目拆成两条：`{ id:'mahjong', variant:'xzdd', name:'四川麻将·血战到底', ... }`
    与 `{ id:'mahjong', variant:'xlch', name:'四川麻将·血流成河', ... }`；
  - `modeKeyOf(mode)`：非麻将 = id；麻将 = `mahjong:xzdd` / `mahjong:xlch`；
  - `GameModeKey` 复合键联合；`findModeByKey`；保留按 GameType 的辅助函数给历史页；
  - 麻将文案改走 `buildMahjongRuleSummary(rules, variant)`（保留动态番表段）。
- store：
  - 保留 `activeMode: string`（= GameType），新增 `activeVariant: MahjongVariant`（初值 xzdd）；
  - `activeModeKey` getter、`setActiveMode(id, variant?)`、`setActiveVariant(v)`；
  - `gamePlayable(id)` 之外增加 `variantEnabled(variant)`（读 `games.mahjong.variants.xlch.enabled`）；
  - `activeEntryMultiplier`：mahjong+xlch 读 variants.xlch.entryMultiplier，否则 `entryMultiplier`；
  - **`goldThreshold` 改用 `activeEntryMultiplier`**（它是 lobby/game 两页门槛提示的唯一实现）；
  - `applySnapshot` 从视图回写 `activeVariant`；`reset()` 不清 `activeVariant`。
- 逐读点清单（必须逐个改，不得只改一处）：
  | 文件:位置 | 现状 | 改法 |
  |---|---|---|
  | `lobby.vue` 卡片列表/`:key`/选中态 | `m.id` | `modeKeyOf(m)` |
  | `lobby.vue` `selectMode(id)` / `openRule(id)` | 只写 `activeMode` | 解析复合键，写 `activeVariant` |
  | `lobby.vue` 规则弹层 | 按 `m.id` 查 | 按复合键查；xlch 用参数化 summary |
  | `game.vue:122` 标题/标签 | `findMode(store.activeMode)` | `findModeByKey(store.activeModeKey)` |
  | `game.vue:546` `loadRooms` | 只按 gameType | 按 `activeVariant` 过滤/标注 |
  | `game.vue` 手输房号 join | 只带 gameType | 先从房间列表/刷新找到 `room.variant`；找不到用 activeVariant |
  | `game.vue` 再来一局 | 只带 activeMode | 带 activeVariant |
  | `useGameSession.ts:198-204` `joinMatchedRoom` | `{roomCode, gameType}` | 加 `variant` |
  | `useGameSession.ts:244-262` `onRoomMatched` | 只 `setActiveMode` | 同时 `setActiveVariant(room.matched.variant ?? 'xzdd')` |
  | `useClientConfig.ts:150-164` `repairActiveMode` | 只修模式 | 增 `repairActiveVariant()`（关闸/旧服务端 ⇒ xzdd） |
  | `stores/game.ts:982` `applySnapshot` | 只 `activeMode=gameType` | 同步 `activeVariant` |
  | `history.vue:130` `HISTORY_GAME_MODES` | 直接复用 `GAME_MODES` | 按 GameType 去重做筛选；记录标签读 `record.variant` |
  | `history.vue:490-500` `:key`/`selectGame` | `m.id` | 去重后的 GameType 键 |
- 好友房列表：按 `activeVariant` 过滤 + 变体标签；点选 join 用 `room.variant`（不是 activeVariant）。
- 手输房号：当前页面的房间列表里查 code 取 variant；查不到时用 activeVariant 并允许 12012 提示
  （本片不新增 `GET /rooms/:code`）。
- 配置拉取失败/旧服务端：xlch 卡不渲染（fail-safe）；`repairActiveVariant` 回落 xzdd。

#### 4.8.2 牌桌

- `MahjongBoard` / `SeatChip`：
  - 已胡 = `huInfos` 中有该座位；徽标「胡×N」；
  - `isOut` 仍用于血战退场态；
  - 结束文案：**xlch** `liuju ? '荒庄' : '牌墙摸完'`；**xzdd 保持现有文案**。
- 手牌/摸牌：
  - 自己 hued 时手牌渲染**一处**（`hand` 与 `revealedHands` 不双渲染）；
  - `lastDrawTile` 高亮且唯一可点；服务端 `discard` 兜底。
- Claim/ActionBar：
  - hued 的 claim 只显示胡/过；
  - play 状态杠按钮只保留弯杠（`addedGang`）；
  - 已胡者不能再碰/直杠/暗杠。
- 胡 banner：按 `(seat, 该座在 huInfos 中的第 N 条)` 去重；多座胡的展示顺序不要求全局时序
  （按座位/到达顺序即可）；多胡按每座计数递增播。
- 结算 `MahjongSettlement.vue`：
  - `variant` 文案；
  - 每人多胡逐条列出，合计净额；
  - 行高亮 = `winnerSeats`（胡过）；标题「你赢了/你输了」与输赢音效按**净分**；
  - `fanDetails` 按座位分组，不与单 `hu` Map 冲突；
  - **截断明细（D12b）**：`game.balances` 到达后，把 `writtenOff` 合并进结算面板的事件明细，
    逐条显示「座位 N 因余额不足少付 X」/「花猪余额不足少扣 X」；金币列同时显示真实余额。
    面板在 `game.balances` 到达前仍显示规则分差（已有冻结态）；到达后以金币列 + 截断明细为准。
    store 增加 `settlementWrittenOff`（清空时机与 `settlementBalances` 相同）。
- 历史页：玩法标签、`won`、胡次数。

#### 4.8.3 客户端配置与失败态

- `ClientGameConfig.variants?.xlch.enabled !== true` ⇒ xlch 卡隐藏（旧服务端/缺键 fail-safe）。
- 金币门槛：xlch 用 variant 的 entryMultiplier；服务端 14003 仍权威。
- 配置拉取失败：两张卡都按现有「未取到 ⇒ 不渲染」纪律（不猜）。

### 4.9 conformance

#### 4.9.1 driver（`tools/conformance/src/lib/mahjong-driver.ts`）

出牌优先级：**缺门牌 > （xlch 且该座位已胡时的 `lastDrawTile`）> hand[0]**。
理由：有缺门牌时必须先打缺门；血流已胡者只能打摸牌；其余情况（含整个 xzdd 路径）维持
`hand[0]` 不变，避免无谓改变 slice-36 的既有行为。补 driver 单测。
`startMahjongRoom` 增加 `options.variant`（建房/匹配载荷用）。

#### 4.9.2 新切片 `slice-38-mahjong-xlch`

1. **保存整份配置快照**（麻将 13 键 + levels），收尾整份还原；`xlchEnabled` 按 slice-36 纪律还原。
2. **好友房路径**：建 xlch 房 → 视图 `variant==='xlch'`、无泄漏 → 打到首胡 →
   断言对局未结束、某 hued 座位仍收到回合并**成功打出摸牌** → 打到墙空 →
   `endReason='wallEmptyWithHu'`、`winnerSeats` 与 `huInfos` 座位一致、4 座零和。
3. **免费匹配路径**：两个客户端（或驱动 + 机器人补位）匹配 xlch →
   `room.matched.variant==='xlch'`；同一底分下 xzdd 票与 xlch 票在**不同队列键**；
   **WS join 带 variant** 成功、缺/错 variant 12012；关闸 `xlchEnabled=false` 后新匹配 12012、
   存量票按超时 12007（恢复）。
4. **金币场路径**：xlch 金币房入场门槛 = `baseScore × xlchEntryMultiplier`；
   机器人水位（ensure/afterSettle/computeTop）按同一倍率；长局结算逐笔截断/零和；
   记录 `variant/won` 正确；**构造余额不足场景**，断言 `game.balances.writtenOff`
   的座位/金额/原因精确一致，且客户端结算面板显示对应明细。
5. **记录**：历史接口返回 `variant='xlch'`、`won` 与 `winnerSeats` 一致、`huHistory` 条数 = 胡次数。
6. **回归**：slice-36 全绿；slice-36 的 `endReason` 断言补 `wallEmptyWithHu`（第 1 轮低-3）；
   random 房在开关打开时仍是 xzdd；**旧会话兼容**单测（无 variant/huHistory 的 Redis 会话可加载/出视图）。
7. **时长**：xlch 无三家胡早停、必打满整墙；用 4 个驱动真人 + 提高 `MAHJONG_STEP_TIMEOUT_MS`
   （或 xlch 专用预算），避免 240s 步预算 + 机器人 1–3s/步叠加超时。
8. 切片编号：已占 36/37 ⇒ 本片 **38**；`run.ts` 注册。
9. 回滚演练：关闸 → 清 xlch 队列键（6 段）→ 回滚旧镜像后确认无孤儿票（旧扫描器不认 6 段键）。

## 5. 测试判据

| 层 | 判据 |
|---|---|
| protocol | `parseMahjongVariant` 缺省/非法；`lastDrawTile` 只在本人视图；`variant` 可选且视图/结算/记录一致；config 两键解析；`ClientGameConfig.variants` 形状 |
| shared | 血流真值表：首胡不退场/冻结/只能打摸牌/禁碰直杠暗杠/弯杠/多次胡/结束=墙空；牌归属矩阵三行；多响仅第一赢家移除；已胡者照付自摸杠、不参与花猪查叫荒庄退税（含退税收款侧）；点炮后放炮者下家摸；零和；`cloneSession` 深拷；旧会话 `huHistory ?? [hu]`/`variant ?? xzdd` |
| shared | xzdd 全量现有测试绿；`nonFlowerPig` 非默认配置的修正回归；xzdd 多响历史行为登记 |
| game-service | 视图 variant/lastDrawTile 归属/hued 亮牌/claim 过滤/ting 跳过；记录 huHistory/variant；`game.start` variant 归一幂等；`loadSession` 旧会话 |
| room-service | room meta variant 写空串/读归一/坏值拒；房间 Hash 9 字段恰集；队列键 6 段 xlch 与 5 段 xzdd 并存、旧票解析；`sameDimensions`/`probe`/`cancel`/`otherModes`/`addToQueue`/`createGameRoom` 全带 variant；WS join variant 校验；三个 `room.matched` 生产者带 variant；xlch 闸五执法点；关闸存量票 12007；REST create/join；门槛三处一致 |
| room-service | 截断明细：`computeMahjongSettlement` 的 `pay()`/burn 截断累计（同座同 reason 合并）；`SettleComputation.writtenOff`；outbox 条目携带；`game.balances.writtenOff` 广播；sweeper 重放；旧 outbox 条目按空 |
| config-service | 两键种子/客户端视图/精确夹具；`/api/config` 顶层键不变；admin 四处计数 |
| user-service | `won` 由 winnerSeats；`variant`/`hu_history` 迁移 up/down；历史 SQL/DTO；风控净胜 SQL（含 burn 排除） |
| client | 两张卡身份/选中/规则弹层；xlch 卡门控；`repairActiveVariant`；金币门槛 `goldThreshold` 用 variant 倍率；`joinMatchedRoom`/`onRoomMatched`/`applySnapshot`/再来一局带 variant；多胡四处读点；单次渲染；结束文案；结算/历史；`game.balances.writtenOff` 合并与截断明细展示 |
| 机械闸 | config 键集、admin 计数、room meta 恰集 9 字段、RoomInfo 条件键、`match:meta` 精确 set、`match_queue_length` 标签、conformance 键集、源闸全绿 |
| conformance | slice-38 真栈；slice-36 不回归；测试服配置整份还原；回滚清池 |
| 全量 | `pnpm exec turbo run test lint`、`pnpm verify:admin`、`pnpm verify:admin-mahjong-rules`、H5 build、真浏览器冒烟 |

## 6. 错误处理与边界

- **非法 variant**：协议/HTTP 入口 ⇒ 10001；非麻将带 variant ⇒ 12012。
- **xlch 关闸**：匹配/WS 入座/REST 建房/入座 ⇒ 12012；开局最后防线 ⇒ **fatal 取消**（10007），
  不进入 5 次重试；`processQueue` **先跑超时/到期**再跳过 xlch 桶，存量票按总等待上限 12007。
- **旧数据**：无 variant ⇒ xzdd；旧会话无 `huHistory`/`variant` ⇒ `loadSession` 归一；
  旧记录 variant NULL ⇒ 按 xzdd 显示；旧规则 JSON 无新键 ⇒ 默认值（规则无新键，本片不改规则解析）。
- **坏 meta**：`variant` 非空非法 ⇒ 房间读回 `null`（坏房不静默降级）；空串/缺失 ⇒ xzdd；
  `match:meta` 坏 variant ⇒ 读回归一 xzdd + WARN。
- **牌墙空与 claim**：最后一次弃牌仍开窗口；窗口结算完无人胡才结束；xlch 同样。
- **余额耗尽/长局**：`computeMahjongSettlement` 逐笔截断；`writeOff` 既有口径；金币场门槛按
  variant 倍率；机器人水位（ensure/afterSettle/computeTop）同倍率；截断明细随
  `game.balances.writtenOff` 实时下发（D12b）；历史记录不持久化截断明细（登记）。
- **截断明细失败**：`settle()` 失败/入 outbox ⇒ 本次 `game.balances` 不广播或延后；
  客户端保持「结算中」/规则值，不编造截断；outbox 重放成功后补发（旧条目按空数组）。
- **旧客户端**：匹配恒 xzdd；xlch 房 WS/REST 入座拒绝；`RoomInfo` 新增字段旧客户端忽略。
- **重连**：会话/视图/`room.matched` 带 variant，客户端按快照回写；不依赖本地记忆。
- **多副本**：variant 全在 Redis；`game.start` 归一后比较 variant，避免同房变体漂移。
- **回滚**：先 `xlchEnabled=false` 关闸；再清 `match:queue:*:mahjong:xlch:*` 与相关票；
  然后回滚镜像。旧扫描器认不出 6 段键且 ZSet 成员无 TTL，不清理会留孤儿票。
- **进行中的 xlch 局**：关闸/回滚不打断已开局的局；记录/结算继续按新代码完成。

## 7. 风险与对策

| 风险 | 对策 |
|---|---|
| 结算整段被跳过（有赢家 → wallEmptyWithHu） | D10 显式闸 `drawSettlement`；zero-sum + slice-38 断言 |
| 抢杠/多响手牌张数错 | D8 矩阵 + 显式 first-winner + 三种胡回归 |
| 在途旧会话冻结（无 huHistory/variant） | D7 `hu` 镜像 + `loadSession` 归一 + 旧会话单测 |
| 客户端卡片身份/主路径接线遗漏 | D2 复合键 + §4.8.1 逐读点表 + 组件/源级测试 |
| 队列旧 5 段票在部署窗口卡死 | D4 6→5→3 解析、xzdd 保持 5 段、旧票可撮合/清理测试 |
| 关闸后仍建房/重试噪声/存量票无超时 | D6 五执法点 + processQueue 先超时后跳过 + 关闸用例 |
| 金币长局机器人中途没钱/截断常见 | D12 默认倍率 10（与血战一致，可调高）、三处同倍率、D12b 截断明细、conformance 长局 + 截断场景 |
| 截断明细与实际余额不一致 | 明细只从 `computeMahjongSettlement` 的实际 `pay()` 短口累计；outbox 重放携带；组件/真栈双断言 |
| 队列分裂导致匹配慢 | D13 上线前打开补位；好友房恒补机器人；conformance 30s 内开局 |
| 旧客户端进 xlch 房 | D18 WS+REST 入座双校验；三个 matched 生产者带 variant |
| 历史赢家显示未胡 | D16 读取面补 `won`/variant；历史页测试 |
| 风控误报（burn48/多胡） | D17 净胜 + burn 排除 + SQL 单测 |
| 机械门禁反复红 | D19 清单同提交；规则表单门禁保持不变 |
| 已胡机器人/托管软锁 | D20 autoAction/timeout 测试 |
| 多实例/回滚 | D22 Redis-only + 默认关 + 回滚清池 + 整份配置还原 |
| 规则文档与代码漂移 | 先改 `mahjong.md`，`doc-sync.test.ts` 锁关键词与默认值 |

## 8. 涉及文件（预估）

**规则/协议**：`docs/games/mahjong.md`、`packages/protocol/src/mahjong/{types,rule-summary,index}.ts`、
`packages/protocol/src/{config,messages,views,rpc,validate}.ts`、相关测试
**纯规则**：`packages/shared/src/mahjong/{session,actions,claims,settle,doc-sync.test}.ts` +
`actions.test.ts`/`settle` 相关测试、`packages/shared/src/index.ts`（如需导出）
**game-service**：`games/runtime.ts`、`game/game.service.ts`（含 `loadSession`）、`game/dto.ts`、
`games/mahjong/{runtime,view,record}.ts`
**room-service**：`rooms/{rooms.service,rooms.start,rooms.controller,rooms.dto}.ts`、
`match/match.service.ts`、`gateway/{message.router,ws.gateway}.ts`、
`config/config-cache.service.ts`、`currency/{robot-funding,settle.service}.ts`
（截断明细：`computeMahjongSettlement`/`SettleComputation`/`SettleOutboxEntry`/`bindBroadcast`）
**config-service/admin**：新迁移、`config/client-config.controller.ts`、`admin/app.js`、
`scripts/verify-admin-static.mjs`、`scripts/admin-mahjong-rules-form-probe.mjs`（断言不变）
**user-service**：新迁移、`rpc/record.rpc.controller.ts`、`records/records.service.ts`、
`risk/{scan.service,admin-risk.service}.ts`
**客户端**：`gameModes.ts`、`stores/game.ts`、`pages/lobby/lobby.vue`、`pages/game/game.vue`、
`pages/history/history.vue`、`components/table/mahjong/*`、`components/MahjongSettlement.vue`、
`net/rest.ts`、`composables/{useGameSession,useClientConfig}.ts`、相关测试
**conformance**：`lib/mahjong-driver.ts`、`slices/slice-38-mahjong-xlch.ts`、`run.ts`、
`slices/slice-36-mahjong.ts`、`slices/slice-06-auth-rooms.ts`、`slices/slice-07.2-hardening.ts`

## 9. 审查记录

### 9.1 第 1 轮：设计摘要对抗审查（2026-11-25）

| 级别 | 发现 | 处置 |
|---|---|---|
| 阻断-1 | `variant` 进 rules 与 admin 规则表单门禁互斥 | D1：variant 不进 `MahjongRulesConfig`；改走 `StartGameRequest.variant → session.variant`；§4.2 明确 rules 零改动 |
| 阻断-2 | 抢杠胡牌归属未定义，照抄会永久损坏被抢者手牌 | D8 + §4.3.2 矩阵；三种胡各写回归 |
| 高-1 | `wallEmptyWithHu` 会跳过花猪/查叫/退税；`winnerSeats`/`revealedHands`/`liuju` 仍按 `isOut` | D10 + §4.3.4 显式 `drawSettlement`；列必改清单 |
| 高-2 | 客户端两张卡身份按 GameType 键控，重复 key/选错文案 | D2 + §4.8.1 复合键与逐读点 |
| 高-3 | `xlchEnabled`/`xlchEntryMultiplier` 无客户端交付面 | D14 + §4.6 `ClientGameConfig.variants` |
| 高-4 | 入场门槛/机器人水位/客户端门槛三处倍率不一致 | D12 + §4.5.2/§4.6 |
| 高-5 | 队列变体维度接线点与旧 5 段兼容未定 | D4 + §4.5.2 6→5→3 解析 |
| 高-6 | kill switch 只在开局执法 | D6 + §4.5 五执法点 + processQueue 时序 |
| 高-7 | 补位默认关 + 池子分裂，xlch 可能凑不齐 | D13：上线前置条件打开补位；conformance 断言 |
| 高-8 | 旧客户端可进 xlch 好友房 | D18：WS+REST 入座强校验；RoomInfo 带 variant |
| 高-9 | 历史读取面无 `won`/`winnerSeats`/variant | D16 + §4.7 读写两侧与迁移 |
| 高-10 | 风控胜率被「胡过」抬高且不分变体 | D17：净胜 `score_change > 0` + burn 排除 |
| 高-11 | 机械门禁清单丢失 | D19 + §4.6/§5，并保留规则表单门禁不变 |
| 高-12 | `autoAction`/超时打最小牌会软锁 | D20 + §4.3.3 |
| 高-13 | v0.2 `rooms.start` 片段「匹配房恒 xzdd」逆转新需求 | D3/§4.5.3：匹配房与好友房同规则 `room.variant ?? 'xzdd'` |
| 低-1 | 退税收款侧是否排除已胡者未定义 | D9/§4.3.4：`toSeats` 只留 `eligible`（未胡者）；措辞改「局中即终局」 |
| 低-2 | `nonFlowerPig` 改动会改变 xzdd 非默认配置行为 | §4.3.4 标注为有意修正；默认 `active` 不变；加回归 |
| 低-3 | driver 摸牌顺序、slice-36 endReason 断言、切片编号 | §4.9：缺门优先；补 `wallEmptyWithHu`；新片 38 |
| 低-4 | 结算页「胡过但净负」文案/音效矛盾 | D15：行高亮按胡过，标题/音效按净分 |
| 低-5 | `rule-summary.ts` 有矛盾文案 | §4.2：参数化 summary 并修血战句 |
| 低-6 | `activeVariant` 恢复路径、winnerSeats 去重、huHistory 第二真源 | §4.8.1 快照/匹配回写；`winnerSeats` 座位天然唯一；`huHistory` 只加记录侧，视图用 `huInfos` |
| 低-7 | 指标标签缺 variant、`failPdkStart` 恒 paodekuai | §4.5.2/§4.5.3 顺手修 |

### 9.2 第 2 轮：整份 spec 对抗审查（2026-11-25）

| 级别 | 发现 | 处置 |
|---|---|---|
| **B-1** | `huHistory` 替代单 `hu` 会冻结在途旧会话；`variant` 必填会被 api-gateway 出站校验丢弃 | D7/§4.3.1：`hu` 保留兼容镜像、`huHistory` 纯新增；`loadSession` 归一；视图/结算 variant 改**可选**；S1 范围含旧会话单测 |
| H-1 | 入座强校验只落 REST；WS `room.join` 与 `room.matched` 第三个生产者（连接补推）未覆盖 | D18/§4.5.4：WS `handleJoin` 同款校验；三个 `room.matched` 生产者 + `room.state_update` 两处 meta 全部带 variant |
| H-2 | 客户端主路径 `joinMatchedRoom`/`onRoomMatched`/`repairActiveMode`/手输房号未接 variant | §4.8.1 逐读点表：`joinMatchedRoom` 加 variant、匹配/快照回写、`repairActiveVariant`、列表按 `room.variant` join、手输房号查列表 |
| H-3 | 关闸「跳过桶」与「存量票 12007」矛盾（入口早退永远不调 failExpired） | D6/§4.5.2：先跑超时/到期失败，再跳过 xlch 撮合；新增关闸用例 |
| H-4 | 长局截断未真正解决；机器人 afterSettle/computeTop 未接 variant；广播结算用未截断 result | D12/§4.6/§4.8.2：默认倍率 10（与血战一致，可调高）；三处倍率 + afterSettle/computeTop 接 variant；**D12b 截断明细随 `game.balances` 实时下发**；conformance 长局 + 截断场景 |
| H-5 | 客户端逐读点清单未落成（lobby/history/repair/goldThreshold） | §4.8.1 逐文件逐行表 |
| L-1 | `huInfos` 按座位分块，不保证全局时序 | D15/§4.8.2：banner 按每座计数去重，不要求全局序 |
| L-2 | 现有 `tileFromHand` 语义不能表达「仅第一个赢家移除」；xzdd 多响重复删弃牌 | D8/§4.3.2：显式 first-winner；xzdd 现行为登记 deviation ledger |
| L-3 | 「已胡者无缺门，守卫不会触发」不成立 | §4.3.3：保留缺门守卫；摸到缺门牌时两条规则一致 |
| L-4 | 「双向/不进不出」措辞与荒庄退税目的冲突 | §4.1/§4.3.4：改为「已胡者杠分局中即终局，荒庄不退回」 |
| L-5 | 机械面遗漏：RoomInfo 恒出 vs 条件出、房间 9 字段、`match:meta` 精确 set、指标标签、admin 四处计数 | D5/D19/§4.6/§4.7 明确条件出与计数更新 |
| L-6 | 净胜 `score_change` 不含 burn/rake/截断 | D17/§4.7：SQL 加 burn 排除；注释写明不含 rake/截断 |
| L-7 | 静态 XLCH 文案会丢后台动态番表 | §4.2/§4.8.1：`buildMahjongRuleSummary(rules, variant)` 只替换流程段 |
| L-8 | slice-38 必打满整墙，driver 240s + 机器人手速可能超时；`startMahjongRoom` 需 variant | §4.9.1/4.9.2：start 加 variant；4 真人 + 提高步预算 |
| L-9 | `game.start` 幂等严格比较 variant 会误报；记录双源 | §4.4 归一比较；§4.7 result 为真源 |
| L-10 | 回滚后旧扫描器不认 6 段键、ZSet 无 TTL、坏 meta 归一未定义 | D22/§6：回滚先关闸清池；坏 meta 归一 xzdd + WARN |
| L-11 | `message.router` 的 sameDimensions/换队日志/otherModes/addToQueue 未列 | §4.5.2 全部点名 |
| L-12 | 「`isValidRecordRequest` 白名单同步」表述错误 | §4.5.6 改为只改 `prepareRecord`/`invalidMahjongReason` |
| **用户追加** | 2026-11-25：截断明细必须实时下发 | D12b/§4.5.5：复用结算后的 `game.balances` 携带 `writtenOff`；outbox/客户端/真栈同步；不新增消息类型 |

**结论**：v0.2 已处置全部阻断与高优先级项；等第 3 轮复核（如需要）后进入实现计划。

### 9.3 实现与验证（2026-12-01）

- T0–T36 已实现；T37 本机全量：`turbo run test lint --force --concurrency=1` **45/45**、
  `verify:admin` **663**、`verify:admin-mahjong-rules` 全绿、H5 build exit 0。
- 首轮并发 turbo 出现 game-service 假红，单跑 300/300 绿，串行复跑通过（已知并发 flake）。
- slice-38 本机纯函数/编译 39 测试绿；**真栈 CI 定向轮已过**：run `46694369620`
  `slice-38-mahjong-xlch` **175 项断言 / 110.5s**，同轮 slice-36 exit 0；
  `baselines.full` 已回填 175。首轮曾因 dev 未推空跑假绿、次轮因 WS 连接泄漏撞 per-IP 限 5，
  修复 `a54c8bdf` 后通过（定向轮非权威轮）。
- 默认 `xlchEnabled=false`；测试服已部署 `dev-1e7c1ae`（health 200、admin 逐字节一致）。
- 待办：权威轮全序 / 真浏览器与真机走查 / 镜像回滚演练 / 确定性发牌 hook —— 前三项见 §9.4，
  hook 与多副本压测仍待另立片。

### 9.4 收尾验证（2026-12-02）

**真浏览器走查**（测试服 `https://ssh.yobeeo.com/`，真 Chrome；走查期间临时开 `xlchEnabled`，
结束已还原 false；一次性测试号 `13960281437`）：

- 门控：关时大厅无 xlch 卡；开后第四卡「四川麻将·血流成河」出现并可选中；规则弹层含血流流程段 +
  后台动番表 34 行（成都预设）。
- 真局：免费场单人匹配 30s 机器人补位进房 `7DA6RI`；换三张/定缺/摸打可操作；
  冰晶 `胡×3`、小笼包 `胡×2` 徽标与已胡亮牌；结算逐条多胡（冰晶 3 条 +105、小笼包 2 条 0），
  标题按净分「你输了 -45」，底部「血流成河 · 底分 15 · 成都预设 · 牌墙摸完」。
- 金币场：门槛 150/800/4800/12000 = 底分×`xlchEntryMultiplier(10)`；荒庄局显示真实金币列；
  第三局（余额降到 1）石板路 `胡×2`，结算底部「详情」内显示
  「座位 0 因余额不足少付 44」—— `game.balances.writtenOff` 服务端→store→面板链路完整。
- 历史：战绩卡「四川麻将 / 血流成河 / 4 人局 / 未胡 / -45」；`/api/records/mine` 返回
  `variant='xlch'`、`won`、`huHistory`、`delta`。
- 未驱动：`scripts/browser-e2e.mjs`（本机无 Docker/真栈）；**本人已胡视角**（摸牌金边/唯一可点/
  已胡置灰/claim 只胡过）本次真局我方座位未胡、未在浏览器触发（由客户端单测/源码覆盖）；
  真机项（震动/键盘/网络切换）见交接 §7.1。

**镜像回滚演练**：`deploy.sh dev-9ed07b2` → health 200、admin 与 tag 逐字节一致（`c568719c…`）、
容器均为旧 tag；`deploy.sh dev-1e7c1ae` 滚回 → health 200、admin 逐字节一致（`1d06b93b…`）、
`xlchEnabled=false` 保持。`rollback.sh` 本机预检需 Docker（本机无），实际走其内部 `deploy.sh` 路径。

### 9.5 权威轮 conformance（2026-12-02 / 2026-12-03）

- **首轮全序** run `46809113743`（`--ref dev`，HEAD `3202a441`）：42/43 切片绿；
  `slice-38-mahjong-xlch` **175 项 / 103.5s**（= 基线 175），`slice-36-mahjong` 69（≥68）；
  唯一红 `slice-26-client-gate` E′「拦新不踢旧」。
- **定因（测试竞态，非产品回归）**：翻关后首轮「闸已咬」探针在网关配置传播窗口（≤5s）内
  真连上；探针与旧连接同账号 ⇒ room-service「同账号单连接」顶掉被观测旧连接
  （日志：翻关后 10ms `room-service disconnected ... io server disconnect`），
  随后探针才被 10008 拒绝 ⇒ C19 假红。
- **修复** `5c52a0f9`：slice-26 咬探针改用独立账号；本地 conformance 39 tests / tsc / build 绿。
- **定向验证轮** run `46817660764`（`only=slice-26-client-gate`，HEAD `5c52a0f9`）⇒ success：
  `slice-26-client-gate` 53 项 / 10.1s；E′ 旧连接仍 connected、0 disconnect、名额仍为 1。
- **第二轮全序** run `47032190890`（HEAD `5c52a0f9`）：42/43 绿；slice-26 修复生效（53）、
  slice-36 69、slice-38 **175 项 / 119.8s**；唯一红 `slice-23-notify-channel` ⑥——AM 先把
  栈内真实告警 `CurrencyRobotPoolLow` 投到 stub，断言误把「首投」当注入告警（测试隔离问题）。
- **修复** `8d48f2b7` + `f06a77cd`：slice-23 改为 ≤45s 内等待含 `ProbeWecomA` 的投递；
  定向轮 `47038316642` ⇒ success（379 项 / 286.1s；`f06a77cd` 补回独立投递计数断言、
  恢复基线 380）；本地 39/0/0 绿。
- **第三轮全序** run `47039728274`（HEAD `f06a77cd`）：42/43 绿；slice-23 380、slice-26 53、
  slice-36 69、slice-38 **193**（≥175）；唯一红 `slice-20-risk-control` ⑤——3/1s 档 6 并发
  全 200（`hitHttpLimit` 三步非原子，既有实现/规格算法，非 xlch 引入）。
- **修复** `afcd1fd9`：限流滑动窗口改单次原子 EVAL（网关 HTTP 用户维 / IP 维 / 支付桶 /
  管理写桶 / WS 连接名额 + room-service WS 消息桶）；并发单测 6 并发只放 3；
  本地 api-gateway 510 tests、room-service 1132 tests、双端 tsc/build 绿；
  `turbo run test lint --force --concurrency=1` ⇒ **45/45**（0 cached）。
- **定向轮** run `47047588270`（8 个受影响切片）⇒ success：slice-07.2-hardening 103、
  slice-20-risk-control **181**、slice-21-payment 340、slice-22-pay-channel 257、
  slice-26-client-gate 53、slice-27-idle-trustee 114、slice-29-paodekuai 117、
  slice-38-mahjong-xlch **184**（≥175）。
- **最终全序权威轮** run `47049512191`（HEAD `afcd1fd9`，2026-12-03）⇒ success：
  **43/43 切片 ≥ 下限**；slice-38 **175 项 / 108.2s**（= 基线 175）、slice-36 69、
  slice-20 181、slice-23 380、slice-26 53；无红片。

## 10. 切片与顺序

1. **S1 协议 + 纯规则 + 会话归一**：variant 类型/会话字段、`hu` 镜像 + `huHistory`、`loadSession`、
   状态机、牌归属、终局/结算、视图/记录字段、单测。
2. **S2 服务链**：room meta、匹配队列/票、WS/REST 入座、开局闸、配置键/admin、记录迁移/读写、
   风控口径、**截断明细（D12b：settle/outbox/game.balances）**。
3. **S3 客户端**：卡与 store、游戏页、牌桌、结算（含截断明细合并）、历史。
4. **S4 真栈**：conformance slice-38、slice-36 回归、全量验证、真浏览器冒烟、回滚演练。

默认 `xlchEnabled=false`；每片独立可回滚；S3 完成且 S4 全绿后才在配置中心打开入口。
