# 广东推倒胡二人场（微乐口径：买马 + 鬼牌）设计 spec

> 状态：**v0.1**（2026-12-28）。
> 用户裁决：
> - **方案 3**：不新开玩法/变体，仍在 `GameType=mahjong`、`MahjongVariant='tdh'` 下按 `playerCount=2`
>   接入；4 人场规则与行为零变化；2 人场使用独立默认值。
> - 规则参考**微乐麻将「广东推倒胡」**。
> - 首版范围：**核心二人规则 + 买马 + 鬼牌**（完整对齐微乐房规）。
> - 二人场抢杠胡：被抢者付「其余所有玩家」份（4 人仍是 3 份不变；2 人对手付 1 份）。
> - 二人场流局默认**退杠**（`refundGangOnDraw=true`；4 人仍默认 false）。
>
> 输入材料：`docs/games/guangdong-tuidaohu.md`、`docs/superpowers/specs/2026-12-17-guangdong-tuidaohu-design.md`、
> `docs/superpowers/specs/2026-12-05-mahjong-variant-config-design.md`、微乐广东推倒胡调研结论。
> 开发流程：`docs/dev-process.md`。

## 0. 背景与目标

现有 `variant='tdh'` 只支持 4 人（广东推倒胡：136 张、不可吃、默认只可自摸 + 抢杠、牌型最大倍数 × 附加倍率、杠分、流局），
且明确不做鬼牌/买马/2 人场（见 `docs/games/guangdong-tuidaohu.md` §首版不做）。

本次在同一 `tdh` 流程上支持 **2 人场**，并按微乐广东推倒胡补齐 **鬼牌** 与 **买马**：

- 座位数、庄家、下家、座位距离、付款人、结算向量、视图/记录全部按 `playerCount` 参数化；
- 2 人场有独立默认规则（`twoPlayer` 覆盖块），4 人场读取原字段，行为逐字不变；
- 鬼牌（万能牌）与买马作为 `tdh` 的新可配能力，4 人场默认关闭（`ghost.mode='none'`、`maCount=0`），
  2 人场默认开启（微乐口径）；
- 入口按人数暴露：2 人开关 `game.mahjong.tdh.twoPlayerEnabled`（默认关，暗上线）。

## 1. 范围

### 1.1 做（按切片，独立可交付/可回滚）

| 切片 | 内容 | 验证 |
|---|---|---|
| **S1 协议与规则口径** | 规则文档更新；`Tile` 扩展 4 张花牌（`s=5` 梅兰竹菊）与 38 位编码；`TdhRulesConfig` 增 `ghost` / `maCount` / `twoPlayer`；`playerCount: 2 \| 4` 类型放宽；`ghostTypes`/`ma` 视图与事件形状；新增配置键 `game.mahjong.tdh.twoPlayerEnabled` | protocol/shared 单测、doc-sync |
| **S2 纯规则引擎** | `packages/shared/src/mahjong/tdh/`：2/4 人参数化（牌堆/发牌/庄家/轮转/距离/结算向量/抢杠份数）；`resolveTdhRulesForPlayerCount`；买马翻牌与计分事件；鬼牌模式（none/baiBan/hongZhong/flowers/fan/fanDouble）、万能胡牌分解与番型特征、满鬼、无鬼加倍、听牌、自动决策 | shared 真值表 + 旧 4 人回归全绿 |
| **S3 服务链与配置** | config-service 迁移/种子新键；room-service 人数/变体门控与匹配队列；game-service runtime 接受 2、view/record 投影；user-service 记录（38 位手牌、2 人记录）；settle/outbox 事件校验支持 `ma` | 各包单测 + 对账 |
| **S4 后台与客户端** | tdh 规则表单新增「鬼牌 / 买马 / 二人场」分组；大厅/玩法页 2 人选项与门控；2 人牌桌布局；鬼牌/花牌渲染与操作限制；买马结算展示；规则介绍/历史/结算文案按人数与鬼牌模式动态化 | admin 静态闸 + client 单测 + vue-tsc |
| **S5 门禁与验收** | 配置键计数/notes/conformance 键集同步；conformance tdh 2 人切片；全量 `pnpm test` / `lint` / `verify:admin` | 全量 + 分诊记录 |

### 1.2 不做（YAGNI）

- 3 人推倒胡。
- 漂分/押注、跟庄、漏碰锁、抢杠承包/杠爆承包/十二张落地承包、末圈不能碰、节节高。
- 庄家轮庄/连庄/多局连打（引擎仍是「一局一结算」）。
- 买马「另一副牌开马」与「6 马」专属流程（`maCount` 可配 0..8，但牌源固定为当前牌墙；不做独立马牌墙）。
- 鬼牌不能用来碰/杠（固定不可，不做配置）；鬼牌可打出时也无人可响应（固定规则）。
- 微乐「鬼钓鬼还原为无鬼胡」的争议特例（口径来源冲突，首版不做；见 §3.4 备注）。
- 排位赛/赛季、观战/复盘 UI 新功能、新图片素材（花牌以文字牌面渲染）。

## 2. 决策表

| # | 决策 | 结论 | 依据 |
|---|---|---|---|
| **D1** | 玩法载体 | 仍 `GameType=mahjong`、`variant='tdh'`；新增 `playerCount=2` 支持；不新增变体/玩法 | 用户裁决方案 3 |
| **D2** | 2 人默认值载体 | `tdh` 规则对象新增可选 `twoPlayer` 覆盖块；`resolveTdhRulesForPlayerCount(rules, 2)` = 基础字段深合并 `twoPlayer`（缺省 = `DEFAULT_TDH_TWO_PLAYER_RULES`）；4 人返回基础对象逐字不变。开局把**生效规则**写入 `session.rules` 快照 | 不改 4 人字段/默认；无新规则键膨胀；对局可复现 |
| **D3** | 2 人入口开关 | 新配置键 `game.mahjong.tdh.twoPlayerEnabled`（种子 false）；`GAME_META.mahjong.supportedPlayerCounts` 放宽为 `[2,4]`，但房间/匹配/客户端配置按 `variant==='tdh' && 开关` 收窄为 `[2,4]`，其余变体恒 `[4]` | 与斗地主/跑得快 2 人闸同构；暗上线 |
| **D4** | 人数参数化 | `tdh` 全部座位运算改 `N = session.playerCount ?? 4`：下家 `(seat+1)%N`、距离 `(seat-from+N)%N`、庄家 `floor(random*N)`、结算向量长度 `N`、付款人「其余玩家」= 排除本人；抢杠「包三家」泛化为 `底×总倍数×(N-1)`（4 人=3 份不变，2 人=1 份） | 用户裁决；4 人零回归 |
| **D5** | 牌/编码 | `Tile.s` 增 `5`（花：`r=1..4` 梅/兰/竹/菊），牌型 id `34..37`；`countTiles/encodeMahjongHand/decodeMahjongHand` 增 `38` 长度档（默认仍 `27`/旧调用零变化；tdh 普通与有鬼非花牌仍 34 位；flowers 模式记录用 38 位，解码按记录规则快照判定） | 梅兰竹菊为独立鬼牌，不能复用现有牌型 |
| **D6** | 鬼牌模式 | `ghost.mode ∈ {none,baiBan,hongZhong,flowers,fan,fanDouble}`；2 人默认 `flowers`，4 人默认 `none`。`baiBan`=白板(`s4,r3`)、`hongZhong`=红中(`s4,r1`) 的 4 张为鬼；`flowers` 牌堆 136+4=140 张（4 张花牌全为鬼）；`fan`/`fanDouble` 发牌后翻 1 张指示牌（从牌墙顶移出并公开），其循环下一/下两个牌型为鬼 | 微乐官方攻略（梅兰竹菊）+ 微乐房规选项（白板/红中/翻鬼/翻双鬼） |
| **D7** | 鬼牌规则 | 鬼牌可代替任意一种 34 常规牌参与手牌胡牌分解；不能碰/杠/吃（使用鬼牌的副露请求非法）；默认不可打出（`ghost.discardable=false` 可配；即使设为可打出，打出的鬼牌无人可碰/杠/胡）；不能作为点炮/抢杠的胡牌张（鬼不出现在他人弃牌/手牌副露中）；可自摸胡；番型特征按分解后的**有效牌**计算，鬼牌本身不贡献花色/字牌/幺九特征 | 主流广东推倒胡（鬼只作手牌） |
| **D8** | 无鬼加倍 | 鬼牌模式非 `none` 且胡牌方手牌 + 副露不含任何鬼牌 ⇒ 总倍数额外乘 `ghost.noGhostMultiplier`（默认 2），`items` 加 `无鬼×2` | 微乐「无鬼加倍」 |
| **D9** | 满鬼直接胡 | 鬼牌模式非 `none` 且手牌中鬼牌数 ≥ 4（副露不算）时，玩家在自己的出牌阶段（摸牌后）可声明自摸胡，无需满足常规牌型；按 `ghost.manGuiFan`（默认 6）为牌型倍数，仍乘自摸等附加倍率；`items` 含 `满鬼×6`；可与其他合法分解取最大倍数 | 微乐/广东「四鬼直接胡」 |
| **D10** | 买马 | `tdh.maCount`（0..8，4 人默认 0、2 人默认 4）；胡牌终局后从牌墙前部翻 `min(maCount, wall.length)` 张马牌，不下发牌墙。马牌按庄家相对座位分组：组 0 庄=`1/5/9/东`，组 1 下家=`2/6/南/中`，组 2 对家=`3/7/西/发`，组 3 上家=`4/8/北/白`；2 人仅存在组 0（庄）与组 1（对手，微乐称「对家」）；花牌与组号 ≥ N 的马牌不中。赢家 `group=(winnerSeat-dealerSeat+N)%N`，中马数 = 马牌中组号等于该组号的张数 | 微乐官方攻略；2 人方位与官方对照一致 |
| **D11** | 马分结算 | 每个赢家的每个胡牌付款人（与 `hu` 事件同 payer 集合）额外付 `底 × 中马数`；记新事件 `{kind:'ma', seq, seat, tiles, hitCount, payers}`；`hits=0` 或 `maCount=0` 时不产生金额（事件可省略，`ma` 投影仍保留马牌）；流局无买马。零和由事件账保证 | 微乐「一马一分、三家各付」按实际人数泛化 |
| **D12** | 2 人默认规则 | `DEFAULT_TDH_TWO_PLAYER_RULES = { drawWallLeft: 4, refundGangOnDraw: true, ghost: { mode: 'flowers' }, maCount: 4 }`，其余字段继承基础规则；默认仍不可吃、不可点炮、可抢杠；`ghost.discardable=false, useInClaims=false, fullGhostsHu=true, noGhostMultiplier=2, manGuiFan=6` | 微乐口径 + 用户裁决（退杠） |
| **D13** | 流局阈值 | 2 人默认 `drawWallLeft=4`（= 买马数：剩余牌数等于买马数且无人胡即荒庄）；`fan/fanDouble` 指示牌先从牌墙移出再发庄家第 14 张；牌墙不足 `maCount` 时翻现有张数 | 微乐「剩余牌数与买马数相同荒庄」 |
| **D14** | 协议形状 | `MahjongPlayerView/SettlementResult/RecordEnvelope/RecordView.playerCount` 放宽 `2 \| 4`；`MahjongSession` 增 `playerCount`、`ghostTypes?`、`ghostIndicator?`、`maResult?`；视图增 `ghostTypes/ghostIndicator/maResult`（只含公开信息）；记录增对应字段与 `resultSummary` | 单一类型形状，未新增 `GameType` |
| **D15** | 后台 | 现有 tdh 规则表单新增「鬼牌 / 买马 / 二人场」三组（枚举/数值/布尔校验；未知键仍拒）；`game.mahjong.tdh.twoPlayerEnabled` 放 tdh 场次开关页；配置键计数 +1、notes/controls/静态闸同步 | 与既有分组表单模式一致 |
| **D16** | 客户端入口 | `CLIENT_TABLE_PLAYER_COUNTS.mahjong=[2,4]`；客户端按当前选中的麻将变体读取 `supportedPlayerCounts`（服务端 `variants.tdh` 下发 `[4]` 或 `[2,4]`）；tdh 2 人牌桌使用上下两家布局；花牌/鬼牌使用文字牌面并加鬼角标；买马在结算面板展示马牌与中马数 | 复用现有字牌文字渲染兜底 |

## 3. 二人广东推倒胡规则口径（唯一真源落 `docs/games/guangdong-tuidaohu.md` 增补 §二人场）

### 3.1 基础（沿用现有 tdh，仅人数与默认差异）

- 2 人；座位 0/1；庄家 `floor(random()*2)`；每人 13 张，庄家摸第 14 张先出；轮转 `(seat+1)%2`。
- 用牌：基础 136 张（万/筒/条 1–9 + 东南西北 + 中发白）按鬼牌模式追加/指定（见 §3.3）。
- 不能吃（`allowChi` 默认 false；2 人若手动开启，下家即唯一对手）。
- 可碰、明杠（直杠）、补杠、暗杠；不可用鬼牌碰/杠。
- 默认只可自摸或抢补杠胡（`allowDiscardWin=false`，可配；配置开启时 2 人可点炮胡）。
- 杠分：明杠点杠者付 3×底；补杠、暗杠由「其余玩家」（2 人时 = 对手 1 家）各付 1×底 / 2×底。
- 抢杠：只抢补杠；被抢者付 `底 × 总倍数 × (N-1)`（4 人 3 份、2 人 1 份）。
- 自摸：其余玩家各付 `底 × 总倍数`（2 人时对手付 1 份）。
- 流局：摸牌前 `wall.length <= drawWallLeft` 流局（2 人默认 4）；2 人默认退还全部杠分（`refundGangOnDraw=true`）；
  流局无买马、不结算花猪/查叫。
- 一局一结算；任一胡牌成立即终局。

### 3.2 新增规则字段（`tdh` 对象）

| 字段 | 4 人默认 | 2 人默认（override 后） | 范围 | 说明 |
|---|---:|---:|---|---|
| `maCount` | `0` | `4` | 0..8 | 胡牌后翻马张数；0 = 不买马 |
| `ghost.mode` | `'none'` | `'flowers'` | 枚举 | 鬼牌模式（见 §3.3） |
| `ghost.discardable` | `false` | `false` | bool | 鬼牌能否打出（打出后无人可响应） |
| `ghost.useInClaims` | `false` | `false` | bool | 保留字段；首版恒 false（鬼不可碰/杠） |
| `ghost.fullGhostsHu` | `true` | `true` | bool | 满鬼（≥4 张）可否直接自摸胡 |
| `ghost.noGhostMultiplier` | `2` | `2` | 1..10 | 无鬼胡额外倍率（`mode='none'` 时不生效） |
| `ghost.manGuiFan` | `6` | `6` | 1..64 | 满鬼胡牌型倍数 |
| `twoPlayer` | 缺省 | `{drawWallLeft:4, refundGangOnDraw:true, ghost:{mode:'flowers'}, maCount:4}` | 同名字段子集 | 2 人场覆盖块；未写字段继承基础规则 |

### 3.3 鬼牌模式

| 模式 | 牌堆 | 鬼牌 |
|---|---|---|
| `none` | 136 | 无 |
| `baiBan` | 136 | 白板（`s=4,r=3`）4 张 |
| `hongZhong` | 136 | 红中（`s=4,r=1`）4 张 |
| `flowers` | 140（+4 花牌） | 梅/兰/竹/菊（`s=5,r=1..4`，各 1 张） |
| `fan` | 136，发牌后移出 1 张指示牌 | 指示牌的循环下一牌型全部 4 张 |
| `fanDouble` | 136，发牌后移出 1 张指示牌 | 指示牌的循环下两个牌型各 4 张（最多 8 张） |

- 循环顺序：数牌同花色 `1→2→…→9→1`；字牌 `东→南→西→北→中→发→白→东`。
- 指示牌本身不是鬼；指示牌公开显示（`ghostIndicator`），从牌墙移出（不参与后续摸牌/买马）。
- 鬼牌可代替 34 种常规牌任意一种参与胡牌分解（标准型 / 七对 / 十三幺）；番型特征按分解中替代后的有效牌计算。
  例：1 张鬼 + 2/3 万可算顺子；鬼牌本身不当作字牌或数牌花色。
- 鬼牌不能用于碰/杠/吃，不能作为点炮/抢杠的胡牌张；默认不可打出；玩家摸到鬼牌后按正常流程出其他牌。
- **无鬼胡**：鬼牌模式非 `none` 且手牌 + 副露不含鬼牌 ⇒ 总倍数 × `noGhostMultiplier`。
- **满鬼**：`fullGhostsHu=true` 且手牌中鬼牌 ≥ 4 张时，出牌阶段（摸牌后）可直接声明自摸胡，无需满足常规牌型，
  牌型倍数取 `manGuiFan`，仍乘自摸等附加倍率；`items` 含 `满鬼×N`。
- 听牌/自动决策：弃牌自动决策跳过鬼牌；能自摸（含满鬼）则胡；听牌枚举按剩余张数与鬼牌可用性计算可用张。

### 3.4 买马

- 胡牌终局后（多赢家时在所有胡牌事件之后）翻马：从牌墙前部依次取 `min(maCount, wall.length)` 张，公开为 `maResult.tiles`。
- 方位分组：组 0（庄）`1/5/9/东`；组 1（下家）`2/6/南/中`；组 2（对家）`3/7/西/发`；组 3（上家）`4/8/北/白`。
  数牌按点数 `r % 4`（1→组0，2→组1，3→组2，0→组3）；风 `东→0/南→1/西→2/北→3`；箭 `中→1/发→2/白→3`；花牌无组。
- 2 人：庄家组 0（`1/5/9/东`），对手组 1（`2/6/南/中`）；组 2/3 的马牌不中。
- 赢家 `g=(winnerSeat-dealerSeat+N)%N`；`hitCount` = 马牌中组号 === g 的张数。
- 每个 `hu` 付款人额外付 `底 × hitCount` 给赢家；计入 `ma` 事件并纳入结算零和校验。
- 备注：微乐「鬼牌钓鬼牌（鬼作将）还原为无鬼胡」口径来源不一致，首版不实现；无鬼按字面（无鬼牌）。

## 4. 实现设计

### 4.1 协议（`packages/protocol/src/`）

- `mahjong/tile.ts`：`TileSuit` 增 `5`；`isTile` 允许 `s=5,r=1..4`；`tileType` 34..37；
  `tileFromType` 支持 0..37；新增 `MAHJONG_TILE_TYPES_WITH_FLOWERS=38`、`MAHJONG_FLOWER_NAMES=['梅','兰','竹','菊']`；
  `tileLabel` 支持花牌；`countTiles/tilesFromCounts/encodeMahjongHand/decodeMahjongHand` 类型参数 `27|34|38`
  （编码字符仍 0..4，花牌 4 种各 ≤1 由牌堆保证）。
- `mahjong/tdh-rules.ts`：`TdhRulesConfig` 增 `maCount`、`ghost`、`twoPlayer?`；`DEFAULT_TDH_RULES` 4 人默认不变
  （新增字段默认 `maCount:0`、`ghost` 默认 `{mode:'none',discardable:false,useInClaims:false,fullGhostsHu:true,noGhostMultiplier:2,manGuiFan:6}`）；
  `DEFAULT_TDH_TWO_PLAYER_RULES` / `resolveTdhRulesForPlayerCount(rules, playerCount)`；严格校验新增枚举/范围/未知键；
  `twoPlayer` 允许覆盖基础字段子集（`allowChi/allowDiscardWin/allowMultiWin/allowRobKong/drawWallLeft/refundGangOnDraw/gangScores/multipliers/fanTable/maCount/ghost`）。
- `mahjong/types.ts`：`playerCount: 2 | 4`（view/settlement/record/envelope/recordView）；
  `MahjongScoreEvent` 增 `{ kind:'ma'; seq; seat; tiles: Tile[]; hitCount: number; payers }`；
  `MahjongPlayerView` 增 `ghostTypes?: number[]`、`ghostIndicator?: Tile`、`maResult?: { tiles: Tile[]; hits: Array<{seat:number; hitCount:number}> }`（仅 ended 后公开）；
  `MahjongRecordEnvelope` 增 `ghostTypes/ghostIndicator/maResult`；`MahjongSettlementResult` 增 `maResult?`。
- `config.ts`：`CONFIG_KEYS` 增 `game.mahjong.tdh.twoPlayerEnabled`（bool）；`ClientGameVariantConfig` 增 `supportedPlayerCounts?: number[]`。
- `mahjong/rules.ts`：`parseMahjongRules` 对 `tuidaohu` 的 `tdh` 校验调用 `parseTdhRules`（新字段已含）。
- 校验器：动作/视图对花牌与鬼牌按 tdh 规则校验（其他变体拒绝 `s=5`）。

### 4.2 纯规则（`packages/shared/src/mahjong/tdh/`）

- `deck.ts`：`createTdhDeck(ghostMode)`（flowers 追加 4 花牌）；`dealTdh(random, testWall, playerCount, options)`：
  `N × 13` + 余牌墙；`fan/fanDouble` 发牌后移出指示牌；测试牌堆校验按模式总张数（136/140）。
- `session.ts`：`createTdhSession(input)` 用 `input.playerCount ?? 4`、`input.rules` 生效快照；庄家 `floor(random()*N)`；
  写入 `playerCount`、`ghostTypes`、`ghostIndicator`。
- `ghosts.ts`（新）：`ghostTypesFor(rules, deck/indicator)`、指示牌循环下一/下两个牌型、`isGhostTile`。
- `hu.ts`：`tdhHuDecompositions(hand, melds, ghostTypes?)`：无鬼快路径逐字不变；有鬼时先剥离鬼牌计数，
  枚举标准型/七对/十三幺的鬼牌替代并进行去重；分解结果带有效牌分配用于特征计算；`满鬼`作为独立候选在
  `tdhCheckHu`/`scoreTdhBestHand` 处理（手牌鬼数 ≥4 且 `fullGhostsHu`）。
- `score.ts`：`deriveTdhFeatures` 按有效牌计算（鬼牌不贡献天然花色/字牌/幺九特征；七对豪华按天然四张）；
  `scoreTdhFeatures` 增无鬼倍率（`mode!=='none'` 且全牌无鬼）；`tdhTingTiles` 鬼牌感知（含剩余张数）；
  `tdhTingResult` 保持。
- `claims.ts`：`tdhCheckHu` 传入鬼牌集合；`tdhClaimCandidatesFor`/`tdhRobKongCandidates` 排除鬼牌响应；
  座位距离改 `N` 参数；`tdhSortByDistance(fromSeat, seats, playerCount)`。
- `actions.ts`：`N=session.playerCount ?? 4` 替换全部 `4`（下家/距离/吃上家/结算）；`discard` 拒绝鬼牌（`discardable=false`）
  且鬼牌弃牌不进入候选/无人可响应；`concealedGang/addedGang` 拒绝用鬼；`claim` 拒绝用鬼响应；
  `markTdhHu` / `addHuEvent` 抢杠付款 `per*(N-1)`；终局后调用 `resolveMa(s)` 生成 `maResult` 与 `ma` 事件；
  `autoTdhAction` 跳过鬼牌、支持满鬼自摸；`timeoutTdh` 同步。
- `settle.ts`：`deltas` 长度 `N`；`applyEvent` 支持 `ma`；`playerCount` 输出实际值；`revealedHands`/`meldsBySeat` 按实际座位。
- `index.ts`：导出新助手；`createMahjongSession` 等分派处传递 `playerCount` 与生效规则。

### 4.3 game-service（`packages/game-service/src/games/mahjong/`）

- `runtime.ts`：`create` 接受 `playerCount ∈ {2,4}`；`variant==='tdh'` 且 `playerCount===2` 时调用
  `resolveTdhRulesForPlayerCount(parseMahjongRulesSnapshot(input.rules), 2)` 并把生效规则交给会话；其余变体仍只允许 4。
- `view.ts`：`playerCount` 输出实际值；playerCount=2 的 activeSeats/claims/ting/meld/hu 投影按实际座位；
  增 `ghostTypes/ghostIndicator/maResult`；`seat === (from+1)%N` 吃牌判断用 N。
- `record.ts`：`playerCount` 实际值；增 `ghostTypes/ghostIndicator/maResult`；34/38 位手牌编码按规则快照；
  `resultSummary.events` 含 `ma`；`deltas` 长度实际座位。

### 4.4 room-service / config-service / user-service / admin

- config-service：新迁移种子 `game.mahjong.tdh.twoPlayerEnabled=false`（键总数 +1）；`ClientGameVariantConfig.supportedPlayerCounts`
  对 `tdh` 下发 `[4]` 或 `[2,4]`（按新键），其余麻将变体 `[4]`；`mahjongRules` 读取不变。
- room-service：`supportsRoomPlayerCount` 增变体参数（或新增 `supportsRoomPlayerCountFor(gameType, playerCount, variant)`）；
  仅 `gameType==='mahjong' && variant==='tdh'` 允许 2 人且受 `twoPlayerEnabled` 闸；匹配队列键已含 variant/playerCount；
  `rooms.start` 传入 variant 与生效规则；2 人房机器人补位沿用/freeBotFill 键；record/outbox 接受 2 座与 `ma` 事件。
- user-service：麻将记录 `playerCount` 允许 2；手牌长度按变体/规则允许 34/38；`invalidMahjongReason` 同步；
  历史接口返回 2 人记录与新字段。
- admin：tdh 规则表单新增「鬼牌 / 买马 / 二人场」分组（`TdhRulesForm` 定义/校验/默认值/重置）；新键加入 tdh 场次开关；
  `verify:admin` 计数、CONFIG_NOTES、controls、静态闸同步。

### 4.5 客户端（`apps/client`）

- `gameModes.ts`：`CLIENT_TABLE_PLAYER_COUNTS.mahjong=[2,4]`；tdh 规则介绍补充二人/鬼牌/买马；动态摘要
  `buildMahjongRuleSummary` 按 playerCount/规则渲染「2 人」「鬼牌」「买马」段。
- 大厅/玩法页：`store.activePlayerCounts` 按当前选中的麻将变体取 `variants[v].supportedPlayerCounts`
  （旧服务端缺字段回落 `games.mahjong.supportedPlayerCounts`）；2 人选项仅在 tdh 且服务端下发时出现。
- 牌桌：`MahjongBoard`/layout 支持 2 座（自己对家/上方；无左右家）；鬼牌角标与文字牌面（梅/兰/竹/菊）；
  鬼牌不可出牌（出牌按钮禁用/提示）；满鬼可胡按钮；2 人结算面板显示马牌、中马数、二人得分。
- 历史：`playerCount` 2 记录展示；鬼牌/买马字段缺省兼容旧记录。

### 4.6 conformance / 门禁

- 配置键计数、`CONFIG_KEYS`、admin 静态闸、conformance 键集同步新键。
- `docs/games/guangdong-tuidaohu.md` 更新（2 人、鬼牌、买马、退杠、抢杠份数、首版不做清单）。
- doc-sync 测试锁住新口径。

## 5. 测试判据

- **2 人基础**：发牌 2×13、牌墙 110（flowers 为 114）并庄家首摸；庄家 ∈ {0,1}；下家/距离取模 2；
  自摸对手付 `底×总倍数`；明杠点杠者付 3×底；补杠/暗杠对手各付 1×/2×底；抢杠对手付 1 份（4 人仍 3 份）；
  结算 `scoreChanges` 长度 2 且零和；2 人不可一炮多响（唯一对手）。
- **2 人默认规则**：`resolveTdhRulesForPlayerCount` 4 人返回基础对象不变；2 人合并 `drawWallLeft=4`、
  `refundGangOnDraw=true`、`ghost.mode='flowers'`、`maCount=4`；流局退杠事件零和；流局阈值 4。
- **买马**：分组映射真值表（含 2 人只组 0/1、花牌不中、`1/5/9/东` 与 `2/6/南/中`）；翻牌取尽牌墙不足；
  中马数 × 底由付款人支付；`ma` 事件零和；多赢家各自中马；流局无买马；4 人 `maCount=0` 无 `ma` 事件。
- **鬼牌**：六种模式发牌/指示牌（`fan` 指示牌本身不是鬼、循环边界 `9→1`、`白→东`、双鬼）；鬼牌万能分解真值表
  （标准型/七对/十三幺/多解取最大）；番型特征按有效牌（清一色/混一色/字一色/幺九/碰碰胡）；鬼牌不可碰/杠/吃/点炮胡；
  默认不可打出（可配）；无鬼 ×2 仅在无鬼牌时；满鬼直接胡与分值；听牌枚举；自动决策跳过鬼。
- **4 人零回归**：现有 tdh 全部单测不改断言通过；4 人默认规则对象形状保持旧字段值（新字段默认不触发行为）。
- **协议/记录/视图**：`playerCount` 2/4 形状；38 位编码 flowers 记录与旧 34/27 位兼容；视图禁出站（不含牌墙/指示牌外的暗牌）；
  `maResult` 仅终局；配置严格校验未知键/越界；新配置键计数与 admin 闸。
- **客户端**：2 人人数选项门控（仅 tdh + 开关）；2 人牌桌布局快照；鬼牌/花牌渲染与不可出牌；买马结算展示；
  旧服务端缺字段回落不展示 2 人。

## 6. 错误处理与边界

- 非法 `playerCount`（非 2/4）在 runtime/room 入口拒绝；非 tdh 变体请求 2 人拒绝（错误码与现有玩法人数错误一致）。
- `ghost.mode='none'` 时忽略鬼牌相关字段（无鬼倍率不生效、满鬼不触发）；`maCount=0` 不执行翻马。
- 牌墙不足以翻 `maCount` 张时取尽，不抛错；`fan/fanDouble` 指示牌移出后牌墙仍按实际长度判定流局与摸牌。
- 鬼牌被配置为可打出（`discardable=true`）时：打出后不进入任何人的 claim 候选、不可被胡；`lastDiscard` 仍记录用于展示。
- 鬼牌 + 买马：花牌鬼参与翻马但不中任何方位组。
- 旧会话/旧记录缺 `playerCount/ghostTypes/ghostIndicator/maResult` ⇒ 默认 4 人、无鬼、无马，旧读侧兼容。
- 滚动部署：新规则字段为 `tdh` 对象内可选字段（旧 `parseTdhRules` 严格白名单会拒绝新字段——因此先升级服务端与后台再到配置下发；
  新配置键默认 false，未开启 2 人前不影响 4 人）。

## 7. 风险与对策

- **4 人回归**：硬编码 4 的替换可能漏改；对策：`grep` 审计、4 人既有测试全部保留、默认规则对象不新增破坏性字段值。
- **鬼牌胡牌算法性能/复杂度**：`fanDouble` 最多 8 张鬼，枚举需限界；对策：按鬼牌计数剪枝的分解算法、真值表 + 随机对拍、
  性能用例（上限 < 50ms）。
- **花牌扩展波及**：38 位编码/验证器/客户端渲染；对策：旧长度默认 27/34 不变，`s=5` 仅 tdh 允许，记录按规则快照解码。
- **配置严格校验的滚动兼容**：新字段/新键需发布顺序；对策：新键枚举同步、迁移回滚、文档标注发布顺序。
- **买马口径歧义**：按微乐官方攻略与用户确认口径落地并在规则文档标注「平台口径」；测试锁定。
- **客户端工作量**：2 人布局与新展示；对策：复用现有字牌文字渲染与布局参数，切片交付、旧客户端兼容。

## 8. 涉及文件（预估）

- 文档：`docs/games/guangdong-tuidaohu.md`、本 spec。
- protocol：`packages/protocol/src/mahjong/{tile,tdh-rules,types,rules,rule-summary,config}.ts` 及其测试；`packages/protocol/src/config.ts`。
- shared：`packages/shared/src/mahjong/tdh/{deck,session,hu,score,claims,actions,settle,index}.ts`、`packages/shared/src/mahjong/{session,settle}.ts`（分派透传）。
- game-service：`packages/game-service/src/games/mahjong/{runtime,view,record}.ts`。
- room-service：`config/config-cache.service.ts`、`match/match.service.ts`、`gateway/message.router.ts`、`rooms/start` 调用点、`currency/settle.service.ts`、`gateway/record-outbox.service.ts`。
- config-service：新迁移、`config/client-config.controller.ts`、`config/config.service.ts`。
- user-service：麻将记录校验/查询。
- admin：规则表单、tdh 开关页、静态闸/计数测试。
- client：`gameModes.ts`、`stores/game.ts`、`pages/game/game.vue`、`components/table/mahjong/*`、`game/mahjong-*.ts`、结算/历史页及测试。
- conformance：tdh 2 人切片与键集。

## 9. 审查记录

（待第 1 轮设计对抗审查后回填）
