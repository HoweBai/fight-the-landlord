# 广东推倒胡二人场（微乐口径：买马 + 鬼牌）设计 spec

> 状态：**v0.2**（2026-12-28，已按第 1 轮对抗审查修订）。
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
>
> **外部依据（调研记录）**：
> - 微乐四川麻将官方论坛《排位赛——广东推倒胡玩法攻略》（2024-09-03）：
>   四类牌（万/筒/条/字）、可碰杠不可吃、梅兰竹菊作鬼牌、胡牌后翻马 4 张、
>   方位表「庄家 1/5/9/东；下家 2/6/南/中；对家 3/7/西/发；上家 4/8/北/白；中马一马一分」、
>   三人/二人方位表（二人：庄家 1/5/9/东；对家 2/6/南/中）、剩余牌数=买马数荒庄。
>   URL: https://forum.cdo.oppomobile.com/read.php?fid=8257&tid=12539131
> - 微乐房规截图（小红书，2025–2026）：鬼牌选项「无鬼/白板做鬼/红中做鬼/翻鬼/翻双鬼」、
>   流局算杠、抢杠承包、无鬼加倍、满鬼直接胡、买 4 马等。
> - 说明：公开资料存在口径冲突（如是否可点炮、鬼牌能否打出、鬼钓鬼），本 spec 统一按 §2 决策表执行并标注「平台口径」。

## 0. 背景与目标

现有 `variant='tdh'` 只支持 4 人（136 张、不可吃、默认只可自摸 + 抢杠、牌型最大倍数 × 附加倍率、杠分、流局），
且明确不做鬼牌/买马/2 人场（见 `docs/games/guangdong-tuidaohu.md` §首版不做）。

本次在同一 `tdh` 流程上支持 **2 人场**，并按微乐广东推倒胡补齐 **鬼牌** 与 **买马**：

- 座位数、庄家、下家、座位距离、付款人、结算向量、视图/记录全部按 `playerCount` 参数化；
- 2 人场有独立默认规则（`twoPlayer` 块），4 人场读取原字段、行为逐字不变；
- **鬼牌与买马为二人场专属能力**：只随 2 人场生效，4 人强制关闭（`resolveTdhRulesForPlayerCount(rules,4)`
  强制 `ghost.mode='none'`、`maCount=0`），避免 4 人回归面失控；
- 入口按人数暴露：2 人开关 `game.mahjong.tdh.twoPlayerEnabled`（默认关，暗上线）。

## 1. 范围

### 1.1 做（按切片，独立可交付/可回滚）

| 切片 | 内容 | 验证 |
|---|---|---|
| **C1 二人核心（无鬼/无马）** | `playerCount` 参数化全链（shared tdh 引擎、协议类型 + **出站校验 `validate.ts`**、`api-gateway`、game-service runtime/view/record、room-service 人数/变体门控与匹配、`GAME_META`/config 暴露、user-service 2 人记录与迁移）；`resolveTdhRulesForPlayerCount`（仅覆盖现有字段）；客户端 2 人人数门控、旧客户端加入守卫、2 人牌桌布局、历史/结算 2 人 | 4 人回归 + 2 人完整一局（含出站校验 + 真栈） |
| **C2 买马** | `maCount`/方位分组/翻马 `maResult`/`ma` 事件/`tdh.settle`/`computeMahjongSettlement` `apply`+`raw`/记录/客户端结算展示；2 人默认 `maCount=4` | 资金零和/对账/记录/单测 |
| **C3 鬼牌（非花牌模式）** | `baiBan/hongZhong/fan/fanDouble`（136 张）鬼牌类型解析/指示牌、万能分解、番型特征有效牌、无鬼加倍、满鬼、听牌/自动决策、claim/杠/弃牌限制与无牌可打例外；admin 鬼牌配置 | 真值表 + 性能用例 |
| **C4 花牌 `flowers` + 38 位编码** | `Tile s=5`（梅/兰/竹/菊）、38 位编码/计数、records `varchar(38)` 迁移 + 新列、view/hu/score/record 全链 38 牌支持、客户端文字牌面与鬼角标、conformance 驱动参数化 | 38 牌全链路 + 旧记录兼容 |
| **C5 后台/文案/门禁收尾** | tdh 规则表单新分组（枚举/嵌套）、`twoPlayerEnabled` 键计数与种子、好友房 override 白名单、规则文档/客户端摘要/doc-sync、admin 闸、conformance 2 人切片 | 全量 `pnpm test`/`lint`/`verify:admin`/真栈 |

> 依赖顺序：C1 → C2 → C3 → C4 → C5；C3 的 `fanDouble` 性能若不达标可单独后移（见 §7 风险）。

### 1.2 不做（YAGNI）

- 3 人推倒胡。
- 4 人场开启鬼牌/买马（引擎强制关闭，后台不暴露）。
- 漂分/押注、跟庄、漏碰锁、抢杠承包/杠爆承包/十二张落地承包、末圈不能碰、节节高。
- 庄家轮庄/连庄/多局连打（引擎仍是「一局一结算」）。
- 买马「另一副牌开马」与「6 马」专属流程（`maCount` 可配 0..8，但牌源固定为当前牌墙只读前部）。
- 微乐「鬼钓鬼还原为无鬼胡」特例（口径来源冲突，首版不做；无鬼按字面：含鬼牌即非无鬼）。
- 排位赛/赛季、观战/复盘 UI 新功能、新图片素材（花牌以文字牌面渲染）。

## 2. 决策表

| # | 决策 | 结论 | 依据 |
|---|---|---|---|
| **D1** | 玩法载体 | 仍 `GameType=mahjong`、`variant='tdh'`；新增 `playerCount=2` 支持；不新增变体/玩法 | 用户裁决方案 3 |
| **D2** | 规则合并与优先级 | `effective4 = deepMerge(DEFAULT_TDH_RULES, storedBase)`；`effective2 = deepMerge(effective4, DEFAULT_TDH_TWO_PLAYER_RULES, storedTwoPlayer, roomOverrides)`（后者覆盖前者，`ghost` 与表对象深合并）。开局把**生效规则**写入 `session.rules` 快照；`resolveTdhRulesForPlayerCount(rules,4)` 忽略 `twoPlayer` 且强制 `ghost.mode='none'`、`maCount=0`；`resolveTdhRulesForPlayerCount(rules,2)` 返回合并结果 | 修复审查高-8；4 人零回归 |
| **D3** | 人数能力/门控 | `GAME_META.mahjong.supportedPlayerCounts=[2,4]`（协议能力上限）；所有业务入口按 `(gameType, variant, playerCount)` 判定：config-service 顶层 `games.mahjong.supportedPlayerCounts` 保持 `[4]`（xzdd 口径），`variants.tdh.supportedPlayerCounts` = `[4]` 或 `[2,4]`（新键 `game.mahjong.tdh.twoPlayerEnabled`，种子 false）；room-service `supportsRoomPlayerCount(gameType, playerCount, variant?)` 默认 `xzdd`，5 个调用点全部传 variant；`match.service`、`rpc.ts`、`game.service` 的 `supportsPlayerCount` 调用改为变体感知；xzdd/xlch/xzdd_hz/xlch_hz/sx 请求 2 人一律拒绝（与现有玩法人数错误一致） | 修复审查高-9 |
| **D4** | 人数参数化 | `tdh` 全部座位运算改 `N = session.playerCount ?? 4`：下家 `(seat+1)%N`、距离 `(seat-from+N)%N`、庄家 `floor(random*N)`、结算向量长度 `N`、`buildAllMahjongViews` 按 `session.players` 投影、付款人「其余玩家」= 排除本人；抢杠「包三家」泛化为 `底×总倍数×(N-1)`（4 人=3 份不变，2 人=1 份）；`sx/deck.ts` 的 `dealSx = dealTdh` 保持缺省 4 人/136 张兼容 | 用户裁决；4 人零回归 |
| **D5** | 牌/编码 | `Tile.s` 增 `5`（花：`r=1..4` 梅/兰/竹/菊），`tileType` 34..37；`isTile` 允许 `s=5,r=1..4`，但**仅 tdh 且 `ghost.mode='flowers'` 的规则上下文**允许出站/动作/记录中出现花牌（其他变体含 sx 一律拒绝）；`countTiles/tilesFromCounts/encodeMahjongHand/decodeMahjongHand` 增 `38` 档（默认仍 27；tdh 普通=34；flowers=38；38 位花牌位每型 ≤1）；记录按手牌串长度/规则判定解码 | 修复审查阻断-2、低-1、低-2 |
| **D6** | 鬼牌模式（二人专属） | `ghost.mode ∈ {none,baiBan,hongZhong,flowers,fan,fanDouble}`；2 人默认 `flowers`，4 人恒 `none`。`baiBan`=白板(`s4,r3`)、`hongZhong`=红中(`s4,r1`) 的 4 张为鬼；`flowers` 牌堆 136+4=140 张（4 张花牌全为鬼）；`fan`/`fanDouble` 发牌后翻 1 张指示牌（从牌墙顶移出并公开），其循环下一/下两个牌型为鬼（数牌同花色 1→…→9→1；字牌 东→南→西→北→中→发→白→东）。`ghostTypes: number[]` = 排序去重的鬼牌牌型 id（baiBan=[33]、hongZhong=[31]、flowers=[34,35,36,37]、fan/fanDouble=1~2 个常规牌型；none 时省略/空）。不提供 `useInClaims` 配置（恒不可碰/杠/吃） | 微乐官方攻略 + 房规；修复审查低-6 |
| **D7** | 鬼牌规则 | 鬼牌可代替任意 34 常规牌参与手牌胡牌分解（标准型/七对/十三幺），且每种有效牌总数（手牌有效牌+副露天然牌）≤4；鬼牌不能碰/杠/吃、不能作为点炮/抢杠胡牌张；默认不可打出（`ghost.discardable=false`），若设为可打出则打出的鬼牌无人可碰/杠/胡；**无牌可打例外**：当手牌全部为鬼牌（没有非鬼牌可打）时允许打出鬼牌（死牌，无人响应），避免死锁；番型特征按分解后的有效牌计算，鬼牌本身不贡献花色/字牌/幺九特征；豪华七对 = 七对且有效牌计数存在 4 张 | 主流广东推倒胡；修复审查高-2/高-3 |
| **D8** | 无鬼加倍 | 鬼牌模式非 `none` 且胡牌方手牌 + 副露不含任何鬼牌 ⇒ 总倍数额外乘 `ghost.noGhostMultiplier`（默认 2），`items` 加 `无鬼×2` | 微乐「无鬼加倍」 |
| **D9** | 满鬼直接胡 | 鬼牌模式非 `none` 且手牌中鬼牌数 ≥ 4（副露不算）时，玩家在自己的出牌阶段（摸牌后）可声明自摸胡，无需满足常规牌型；牌型倍数取 `ghost.manGuiFan`（默认 6），仍乘自摸等附加倍率；`items` 含 `满鬼×N`；与其它合法分解取最大总倍数 | 微乐/广东「四鬼直接胡」 |
| **D10** | 买马（二人专属） | `twoPlayer.maCount`（0..8，默认 4）；胡牌终局后**只读**牌墙前部 `min(maCount, wall.length)` 张为马牌（不移除牌墙、不改 `wallCount`）。方位分组：组 0 庄=`1/5/9/东`，组 1 下家=`2/6/南/中`，组 2 对家=`3/7/西/发`，组 3 上家=`4/8/北/白`；数牌按点数 `r%4`（1→0,2→1,3→2,0→3），风 东0/南1/西2/北3，箭 中1/发2/白3，花牌无组。N=2 时仅组 0（庄）与组 1（微乐称「对家」）有效，组 2/3 马牌不中；赢家 `g=(winnerSeat-dealerSeat+N)%N`，`hitCount` = 马牌组号==g 的张数（官方二人表：庄 1/5/9/东；对家 2/6/南/中） | 微乐官方攻略（见文首依据）；修复审查高-6 |
| **D11** | 马分结算 | 每个赢家从与 `hu` 事件相同的 payer 集合收款：每个付款人额外付 `底 × hitCount`（2 人自摸：对手付 1 份；点炮：放炮者 1 份；抢杠：被抢者付 1 份，不 ×3；多响：各赢家各自收）；记新事件 `{kind:'ma', seq, seat, tiles, hitCount, payers}`（`hitCount=0` 不生成金额/事件，但 `maResult` 仍记录）；`ma` 在 `finishTdh` 终局点**单次生成**并写入 `session.maResult` 与 `scoreEvents`，`settleTdh`/view/record 只读；流局无买马。协议事件联合、`shared/tdh/settle`、`room-service/currency/settle.service` 的 `apply` 与 `raw`、`assertMahjongSettlement` 全部支持 `ma` | 修复审查高-7 |
| **D12** | 2 人默认规则 | `DEFAULT_TDH_TWO_PLAYER_RULES = { drawWallLeft:4, refundGangOnDraw:true, ghost:{mode:'flowers',discardable:false,fullGhostsHu:true,noGhostMultiplier:2,manGuiFan:6}, maCount:4 }`；其余字段继承基础规则；`storedTwoPlayer` 可覆盖同名字段（含旧的 `allowChi/allowDiscardWin/allowMultiWin/allowRobKong/gangScores/multipliers/fanTable`，深合并）；好友房 override 白名单扩展 `maCount`、`ghost.mode` 且优先级最高；2 人默认仍不可吃、不可点炮、可抢杠 | 微乐口径 + 用户裁决（退杠）；修复审查高-8 |
| **D13** | 流局阈值 | 2 人默认 `drawWallLeft=4`（= 买马数：剩余牌数等于买马数且无人胡即荒庄）；`fan/fanDouble` 指示牌先从牌墙移出再发庄家第 14 张；牌墙不足 `maCount` 时翻现有张数；流局退杠 2 人默认 true、4 人默认 false | 微乐官方攻略；修复审查高-7 |
| **D14** | 协议与出站校验 | `MahjongPlayerView/SettlementResult/RecordEnvelope/RecordView/MahjongRecordSeat` 的 `playerCount: 2 \| 4`；**`validate.ts` 的 `assertMahjongPlayerView`/`assertMahjongSettlement` 全量按 `playerCount` 参数化**（`cardCounts/trustees/lackSuits/melds/discards/isOut/declaredTing/scoreChanges/lackSuits` 长度、seat 范围、`dealerSeat`/`winnerSeats`）；新增字段形状校验（`ghostTypes`、`ghostIndicator`、`maResult` 仅 ended 后允许、`ma` 事件）；`api-gateway` 出站链路覆盖；`MahjongSession` 增 `playerCount`、`ghostTypes?`、`ghostIndicator?`、`maResult?`；视图增公开字段（禁出站牌墙/他人手牌不变） | 修复审查阻断-1 |
| **D15** | 记录持久化 | 新迁移：`game_record_players_mahjong.hand/final_hand` 扩 `varchar(38)`；`game_records_mahjong` 增可空列 `ghost_types json NULL`、`ghost_indicator json NULL`、`ma_result json NULL`；迁移 up/down + 旧行兼容。`RecordWriteRequest` 增 `ghostTypes?/ghostIndicator?/maResult?`；room-service `prepareRecord` 透传；user-service 校验按 `playerCount∈{2,4}`（seats 长度、seat 0..N-1、`scoreChanges` 长度 N、`dealerSeat`/`huHistory` seat 范围）、手牌长度：tdh 允许 34/38（38 时花牌位 ≤1），sx/hz=34，四川=27；`persistMahjong` 写实际 `player_count`；`toMahjongDto` 读取 `row.player_count` 并返回新字段；历史查询 `playerCount` 参数允许麻将 2/4 并按人数过滤 | 修复审查阻断-3、低-5 |
| **D16** | 后台 | 扩展 `TDH_RULES_FORM` 字段类型支持 enum/select 与嵌套对象；新增「鬼牌 / 买马 / 二人场」分组（含 `twoPlayer` 覆盖字段）；`game.mahjong.tdh.twoPlayerEnabled` 放 tdh 场次开关页；`verify:admin` 键计数（177）、CONFIG_NOTES、controls、`admin/app.js` `buildTdhRulesEditor` 支持 `ghost/twoPlayer`、`admin-tdh-rules-form-probe.mjs`、gate 测试同步 | 修复审查高-11 |
| **D17** | 客户端 | `CLIENT_TABLE_PLAYER_COUNTS.mahjong=[2,4]`；`resolveActivePlayerCounts` 增加 variant 入参，取 `variants[v].supportedPlayerCounts ?? games.mahjong.supportedPlayerCounts`；`effectivePlayerCount` 默认优先 `defaultPlayerCount`（4）而非 `counts[0]`；旧客户端加入 2 人 tdh 房的服务端能力守卫 + 客户端 join 携带 `playerCount=2`（同二人斗地主）；`MahjongTile` 对 `s=5` 文字渲染（梅/兰/竹/菊）+鬼角标（更新原“回退牌背”断言）；`MahjongBoard`/layout 按 `playerCount===2` 走上下两家布局；`MahjongSettlement` 事件行支持 `ma` 与马牌/中马数展示；`buildMahjongRuleSummary` 增加 `playerCount`/生效规则参数动态渲染 2 人/鬼牌/买马/退杠文案 | 修复审查高-10、高-11、高-12 |
| **D18** | conformance | `mahjong-driver` 参数化 `playerCount`（匹配/入座/客户端数/超时）；`pickDiscardTile` 跳过鬼牌并处理无牌可打例外；新增 tdh 2 人切片与配置键集 baseline | 修复审查高-13 |
| **D19** | 旧会话/旧记录 | `loadSession` 麻将会话缺 `playerCount` 补 4（不走通用补 3）；`rules.tdh` 缺新字段按 `parseTdhRules` 归一；旧记录缺新字段回落 4 人/无鬼/无马 | 修复审查低-3 |

## 3. 二人广东推倒胡规则口径（唯一真源落 `docs/games/guangdong-tuidaohu.md` 增补 §二人场）

### 3.1 基础（沿用现有 tdh，仅人数与默认差异）

- 2 人；座位 0/1；庄家 `floor(random()*2)`；每人 13 张，庄家摸第 14 张先出；轮转 `(seat+1)%2`。
- 用牌：基础 136 张（万/筒/条 1–9 + 东南西北 + 中发白）按鬼牌模式追加/指定（见 §3.3）。
- 不能吃（`allowChi` 默认 false；2 人若手动开启，下家即唯一对手）。
- 可碰、明杠（直杠）、补杠、暗杠；不可用鬼牌碰/杠。
- 默认只可自摸或抢补杠胡（`allowDiscardWin=false`，可配；配置开启时 2 人可点炮胡）。
  备注：微乐官方攻略称可自摸也可点炮胡，攻略站多称只能自摸；本项目沿用现有 tdh 默认只可自摸+抢杠，
  点炮由配置开启（平台口径）。
- 杠分：明杠点杠者付 3×底；补杠、暗杠由「其余玩家」（2 人时 = 对手 1 家）各付 1×底 / 2×底。
- 抢杠：只抢补杠；被抢者付 `底 × 总倍数 × (N-1)`（4 人 3 份、2 人 1 份）。
- 自摸：其余玩家各付 `底 × 总倍数`（2 人时对手付 1 份）。
- 流局：摸牌前 `wall.length <= drawWallLeft` 流局（2 人默认 4）；2 人默认退还全部杠分；流局无买马、
  不结算花猪/查叫。
- 一局一结算；任一胡牌成立即终局。

### 3.2 新增规则字段（`tdh` 对象）

| 字段 | 4 人默认 | 2 人默认（override 后） | 范围 | 说明 |
|---|---:|---:|---|---|
| `twoPlayer.maCount` | 强制 0 | `4` | 0..8 | 胡牌后翻马张数；0 = 不买马 |
| `twoPlayer.ghost.mode` | 强制 `none` | `'flowers'` | 枚举 | 鬼牌模式（见 §3.3） |
| `twoPlayer.ghost.discardable` | 强制 false | `false` | bool | 鬼牌能否打出（打出后无人可响应；无牌可打例外见 §3.3） |
| `twoPlayer.ghost.fullGhostsHu` | 强制 false | `true` | bool | 满鬼（≥4 张）可否直接自摸胡 |
| `twoPlayer.ghost.noGhostMultiplier` | — | `2` | 1..10 | 无鬼胡额外倍率（`mode='none'` 时不生效） |
| `twoPlayer.ghost.manGuiFan` | — | `6` | 1..64 | 满鬼胡牌型倍数 |
| `twoPlayer.drawWallLeft` | 10（基础） | `4` | 0..32 | 流局阈值 |
| `twoPlayer.refundGangOnDraw` | false（基础） | `true` | bool | 流局退杠 |
| `twoPlayer.{allowChi,allowDiscardWin,allowMultiWin,allowRobKong}` | 基础 | 继承 | bool | 2 人可独立覆盖 |
| `twoPlayer.{gangScores,multipliers,fanTable}` | 基础 | 继承（深合并） | — | 2 人可独立覆盖 |

- `twoPlayer` 为可选覆盖块；`parseTdhRules` 对 `ghost` 枚举/布尔/数值、`twoPlayer` 字段与未知键严格校验。
- 优先级：`DEFAULT_TDH_RULES < storedBase < DEFAULT_TDH_TWO_PLAYER_RULES < storedTwoPlayer < roomOverrides`
  （后写覆盖前写，`ghost`/表对象深合并）；4 人路径直接 `effective4` 且强制关闭鬼牌/买马。

### 3.3 鬼牌模式（二人专属）

| 模式 | 牌堆 | 鬼牌 |
|---|---|---|
| `none` | 136 | 无 |
| `baiBan` | 136 | 白板（`s=4,r=3`）4 张 |
| `hongZhong` | 136 | 红中（`s=4,r=1`）4 张 |
| `flowers` | 140（+4 花牌） | 梅/兰/竹/菊（`s=5,r=1..4`，各 1 张） |
| `fan` | 136，发牌后移出 1 张指示牌 | 指示牌的循环下一牌型全部 4 张 |
| `fanDouble` | 136，发牌后移出 1 张指示牌 | 指示牌的循环下两个牌型各 4 张（最多 8 张） |

- 循环顺序：数牌同花色 `1→2→…→9→1`；字牌 `东→南→西→北→中→发→白→东`。
- 指示牌本身不是鬼；公开显示（`ghostIndicator`），从牌墙移出（不参与后续摸牌/买马）。
- 鬼牌可代替 34 种常规牌任意一种参与胡牌分解（标准型 / 七对 / 十三幺），每种有效牌总数（手牌有效牌+副露）≤4；
  番型特征按分解中替代后的有效牌计算（鬼牌本身不当作数牌花色/字牌）；豪华七对 = 七对且有效牌存在 4 张。
- 鬼牌不能用于碰/杠/吃，不能作为点炮/抢杠的胡牌张；默认不可打出。
- **无牌可打例外**：若玩家出牌时手牌除鬼牌外没有任何牌（全部为鬼牌），允许打出鬼牌；打出的鬼牌为死牌
  （不进入任何人的 claim 候选，不能被胡/碰/杠）。
- **无鬼胡**：鬼牌模式非 `none` 且手牌 + 副露不含鬼牌 ⇒ 总倍数 × `noGhostMultiplier`。
- **满鬼**：`fullGhostsHu=true` 且手牌中鬼牌 ≥ 4 张时，出牌阶段（摸牌后）可直接声明自摸胡，无需满足常规牌型，
  牌型倍数取 `manGuiFan`，仍乘自摸等附加倍率；`items` 含 `满鬼×N`。
- 听牌：枚举 34 种常规牌（自己手中自然张数 <4，与现有 tdh 口径一致）以及仍可能摸到的鬼牌类型；
  自动决策：跳过鬼牌弃牌（除非无牌可打例外），能自摸（含满鬼）则胡。
- 回退口径备注：微乐「鬼钓鬼（鬼作将）还原为无鬼胡」不实现；含鬼牌即非无鬼。

### 3.4 买马

- 胡牌终局后（单次）**只读**牌墙前部 `min(maCount, wall.length)` 张为马牌，公开为 `maResult.tiles`（不删牌墙、不改 `wallCount`）。
- 方位分组：组 0（庄）`1/5/9/东`；组 1（下家）`2/6/南/中`；组 2（对家）`3/7/西/发`；组 3（上家）`4/8/北/白`；
  花牌无组。2 人仅组 0 与组 1 有效（微乐二人表：庄家 1/5/9/东；对家 2/6/南/中）。
- 赢家 `g=(winnerSeat-dealerSeat+N)%N`；`hitCount` = 马牌组号==g 的张数。
- 每个 `hu` 付款人额外付 `底 × hitCount` 给赢家；`hitCount=0` 不产生 `ma` 事件（`maResult` 仍记录）。
- 多赢家各自按同一马牌集合计算各自方位；流局无买马。

## 4. 实现设计

### 4.1 协议（`packages/protocol/src/`）

- `mahjong/tile.ts`：`TileSuit` 增 `5`；`isTile` 允许 `s=5,r=1..4`；`tileType` 34..37；`tileFromType` 0..37；
  `MAHJONG_TILE_TYPES_WITH_FLOWERS=38`、`MAHJONG_FLOWER_NAMES=['梅','兰','竹','菊']`、`tileLabel` 支持花牌；
  `countTiles/tilesFromCounts/encodeMahjongHand/decodeMahjongHand` 支持 `27|34|38`；38 档花牌位每型 ≤1。
- `mahjong/tdh-rules.ts`：`TdhRulesConfig` 保持基础字段；新增可选 `twoPlayer?: TdhTwoPlayerRules`
  （含 `maCount`、`ghost`、以及可覆盖基础字段）；`DEFAULT_TDH_RULES` 基础字段不变；`DEFAULT_TDH_TWO_PLAYER_RULES`；
  `parseTdhRules` 严格校验新字段；`resolveTdhRulesForPlayerCount(rules, playerCount)` 返回生效规则
  （`TdhEffectiveRules`，含 `ghost/maCount`；4 人强制 `ghost.mode='none'`、`maCount=0`）。
- `mahjong/types.ts`：`playerCount: 2 | 4`；`MahjongScoreEvent` 增 `ma`；
  `MahjongPlayerView` 增 `ghostTypes?: number[]`、`ghostIndicator?: Tile`、`maResult?: { tiles: Tile[]; hitsBySeat: Array<{seat:number; hitCount:number}> }`（仅 ended）；
  `MahjongSettlementResult` 增 `maResult?`；`MahjongRecordEnvelope/RecordView` 增字段；`RecordWriteRequest` 增字段。
- `validate.ts`：**出站校验参数化**（`assertMahjongPlayerView`/`assertMahjongSettlement` 按 `playerCount` 校验全部数组长度/seat 范围；
  新字段形状；`s=5` 仅在 tdh+flowers 规则上下文允许；`ma` 事件形状与座位/付款人范围；`maResult` 仅 ended）。
  `validateRecordMoneyDelta`/RPC 校验按变体+人数。
- `mahjong/rules.ts`/`rule-summary.ts`：`parseMahjongRules` 兼容新字段；`buildMahjongRuleSummary` 增 `playerCount`/生效规则参数渲染 2 人/鬼牌/买马/退杠文案。
- `config.ts`：`CONFIG_KEYS` 增 `game.mahjong.tdh.twoPlayerEnabled`（键数 176→177）；`ClientGameVariantConfig` 增 `supportedPlayerCounts?: number[]`。

### 4.2 纯规则（`packages/shared/src/mahjong/tdh/`）

- `deck.ts`：`createTdhDeck(ghostMode)`；`dealTdh(random, testWall, playerCount=4, opts?: { ghostMode })`：
  `N×13` + 余牌墙；`fan/fanDouble` 发牌后移出指示牌；测试牌堆按模式校验总张数（136/140）；`sx/deck.ts` 默认兼容。
- `ghosts.ts`（新）：鬼牌集合解析（固定模式从规则；fan/fanDouble 从指示牌）、指示牌循环下一/下两个牌型、`isGhostTile`。
- `session.ts`：`createTdhSession(input)` 使用 `input.playerCount ?? 4` 与生效规则；庄家 `floor(random()*N)`；
  写入 `playerCount`、`ghostTypes`、`ghostIndicator`；`CreateMahjongSessionInput` 增 `playerCount?`。
- `hu.ts`：`tdhHuDecompositions(hand, melds, ghost?: { ghostTypes })`；无鬼快路径逐字不变；有鬼时剥离鬼牌计数，
  有界枚举标准型/七对/十三幺的替代（有效牌每种 ≤4，记忆化/剪枝）；`TdhDecomposition` 增有效牌分配（34 计数或等效）
  供番型特征计算；七对/十三幺同样给出有效牌分配；满鬼作为独立胡牌候选。
- `score.ts`：`deriveTdhFeatures` 按有效牌 + 副露计算；`TdhHuContext` 增 `ghostTypes`；无鬼倍率（mode!=='none' 且全牌无鬼）；
  `tdhTingTiles(hand, melds, rules, ghost?)` 鬼牌感知；`tdhTingResult` 增 ghost 参数；听牌缓存（WeakMap keyed session+version，见 view）。
- `claims.ts`：所有候选 helper 接收 `ghostTypes`/`isGhostTile` 参数并剔除鬼牌（`tdhChiOptions`、`tdhChiResponseValid`、
  `tdhCanPeng`、`tdhCanGangFromDiscard`、`tdhRobKongCandidates`、`tdhCheckHu` 传 ghost）；鬼牌弃牌直接返回无候选；
  距离计算带 N；`tdhSortByDistance(fromSeat, seats, playerCount)`。
- `actions.ts`：`N=playerCount`；`discard` 拒绝鬼牌（除无牌可打例外）、鬼牌弃牌不产生 claim；杠/碰/吃拒绝鬼牌；
  `markTdhHu`/`addHuEvent` 抢杠 `per*(N-1)`；`finishTdh` 在 `reason==='win'` 时单次调用 `resolveMa` 生成 `maResult` + `ma` 事件；
  `autoTdhAction` 跳过鬼牌/支持满鬼/无牌可打；`timeoutTdh` 同步。
- `settle.ts`：`deltas` 长度 N；`applyEvent` 支持 `ma`（幂等只读）；`playerCount` 实际值；视图/记录字段透传。
- `index.ts` / `shared/mahjong/session.ts`：分派传递 `playerCount`、生效规则、`ghostTypes`。

### 4.3 game-service / api-gateway / room-service / config-service / user-service / admin

- **game-service**：`runtime.ts` 接受 2/4；tdh+2 调 `resolveTdhRulesForPlayerCount(...,2)`；4 人强制无鬼无马；
  `view.ts` 所有 `%4`/`[0,1,2,3]`/`playerCount:4` 改 N；`buildAllMahjongViews` 按 `session.players`；
  `claimsForMeTdh`/ting 调 helper 传 ghost；增 `ghostTypes/ghostIndicator/maResult`；`record.ts` 实际 playerCount、
  34/38 手牌编码、`resultSummary` 含 `ma`、`ghostTypes/ghostIndicator/maResult`；`game.service.ts` 会话加载旧会话补 `playerCount=4`、
  归一 tdh 规则、变体感知人数校验。
- **api-gateway**：出站 `validateOutbound` 覆盖 2 人视图/结算/新字段（测试）。
- **config-service**：新迁移种子 `game.mahjong.tdh.twoPlayerEnabled=false`（键总数 177）；`client-config.controller.ts`
  顶层 mahjong `supportedPlayerCounts` 保持 `[4]`，`variants.tdh.supportedPlayerCounts` 按新键下发 `[4]/[2,4]`；
  测试精确对象断言同步。
- **room-service**：`supportsRoomPlayerCount(gameType, playerCount, variant?)` 变体感知（mahjong 2 仅 tdh+开关）；
  5 个调用点（`rooms.service` create/join、`message.router` match/WS join、`match.service` 扫描）全部传 variant；
  `match.service` 队列解析拒绝非 tdh 麻将 2 人；旧客户端加入 2 人 tdh 房能力守卫（同二人斗地主）；
  `resolveTdhRulesForPlayerCount` 在开局/好友房 override 之后应用；`ws.gateway.prepareRecord` 透传新字段；
  `currency/settle.service.ts` `apply`/`raw` 增 `ma`、校验零和/截断/抽水；`record-outbox` 支持 2 人记录。
- **user-service**：迁移（hand/final_hand varchar(38)、新列 `ghost_types/ghost_indicator/ma_result`，up/down）；
  `record.rpc.controller.ts` 校验按 playerCount 2/4、seat 0..N-1、`scoreChanges` N、手牌 34/38（花牌位 ≤1）、新字段落库、INSERT 写实际 player_count；
  `records.service.ts` `toMahjongDto` 读取实际 playerCount/新字段；历史 query `playerCount` 允许麻将 2/4；旧行兼容。
- **admin**：`TDH_RULES_FORM` 扩展 enum/select 与嵌套对象字段；新增「鬼牌 / 买马 / 二人场」分组；`admin/app.js`
  `buildTdhRulesEditor` 支持 `ghost/twoPlayer` 嵌套；新键加入 tdh 场次开关；`verify:admin` 计数/notes/controls/probe/gate 同步。
- **好友房**：`room-rules.ts` tdh override 白名单增 `maCount`、`ghost.mode`；`rooms.service` 覆盖优先级按 D2。

### 4.4 客户端（`apps/client`）

- `gameModes.ts`：`CLIENT_TABLE_PLAYER_COUNTS.mahjong=[2,4]`；规则摘要按 2 人/鬼牌/买马动态。
- 大厅/玩法页：`stores/game.ts` `resolveActivePlayerCounts(variant)` 取 `variants[variant].supportedPlayerCounts ?? games.mahjong.supportedPlayerCounts`；
  `effectivePlayerCount` 优先 `defaultPlayerCount`（4）；2 人选项仅 tdh 且服务端下发时显示；`game.vue` `resolveJoinPlayerCount` 支持麻将 tdh 2 人；
  `variantField`/匹配/建房 payload 携带 variant+playerCount。
- 牌桌：`MahjongBoard.vue`/layout 按 `view.playerCount===2` 上下两家布局（去除左右家）；`MahjongTile.vue` `s=5` 文字牌面 + 鬼角标
  （同步更新 `mahjong-tdh-client.test.ts` 原回退断言）；鬼牌不可出牌按钮态/提示（无牌可打例外允许）；满鬼胡按钮；`MahjongSettlement.vue` 支持 `ma` 事件行与马牌/中马数展示。
- 历史：2 人记录展示；旧记录缺新字段兼容。

### 4.5 conformance / 文档 / 门禁

- `mahjong-driver.ts` 参数化 playerCount、客户端数量、`pickDiscardTile` 跳过鬼牌/处理无牌可打；新增 2 人 tdh 切片；键集 baseline 177。
- `docs/games/guangdong-tuidaohu.md` 更新：增补二人场/鬼牌/买马/退杠/抢杠份数/平台口径与来源；更新「首版不做」；
  doc-sync 增锚点（2 人默认值、鬼牌模式、买马分组、38 位记录、177 键）。

## 5. 测试判据

> 规则：**4 人行为与默认规则字段值不变**；但受影响的形状/键数/协议断言必须同步更新（非“断言一字不改”）。

- **2 人基础**：发牌 2×13、牌墙 110（flowers 114）并庄家首摸；庄家 ∈ {0,1}；下家/距离取模 2；
  自摸对手付 `底×总倍数`；明杠点杠者 3×底；补杠/暗杠对手 1×/2×底；抢杠对手 1 份（4 人仍 3 份）；
  结算 `scoreChanges` 长度 2 且零和；2 人唯一对手不可一炮多响。
- **出站校验**：2 人 `MahjongPlayerView`/`SettlementResult` 通过 `validateOutbound`（直接调用 + api-gateway 路径）；
  xzdd/xlch/sx/hz 请求 2 人被拒绝；旧客户端不加 `playerCount=2` 加入 2 人 tdh 房被拒。
- **2 人默认规则**：`resolveTdhRulesForPlayerCount(...,4)` 基础对象不变且强制无鬼无马；2 人合并 `drawWallLeft=4`、
  `refundGangOnDraw=true`、`ghost.mode='flowers'`、`maCount=4`；好友房覆盖优先级（显式覆盖不被 2 人默认吞掉）；
  流局退杠事件零和。
- **买马**：分组映射真值表（含 2 人 `庄 1/5/9/东`、`对家 2/6/南/中`、组 2/3 不中、花牌不中）；牌墙不足取尽且不改 wallCount；
  中马数×底由付款人支付；4 人路径不产生 `ma`（强制关闭）；抢杠马分 1 份；多赢家/流局无买马；
  `computeMahjongSettlement` `apply`+`raw` 零和含 `ma`。
- **鬼牌**：六种模式发牌/指示牌（`fan` 指示牌非鬼、循环边界 `9→1`/`白→东`、双鬼）；万能分解真值表
  （标准型/七对/十三幺/多解取最大；有效牌每种 ≤4）；番型特征按有效牌；鬼牌不可碰/杠/吃/点炮胡；
  默认不可打出、可打出时死牌；无牌可打例外；无鬼×2 仅无鬼牌时；满鬼直接胡；听牌含鬼牌；自动决策跳过鬼；
  `fanDouble` 最坏手牌性能（`tdhHuDecompositions`/`buildAllViews` < 100ms，可测）。
- **38 牌链路**：手牌含花牌时 view/record/settle/robot features/ting 全部通过；`tileType` 34..37；
  38 位编码花牌位 ≤1；旧 27/34 位记录兼容；sx/其他变体拒绝花牌。
- **4 人回归**：现有 tdh 行为单测通过；需同步更新的既有断言明确列出并修改：
  `tile-tdh.test.ts`（`{s:5}` 用例）、`game.test.ts`（`supportedPlayerCounts`）、`admin-tdh-rules-form.gate.test.ts`（组数/字段数）、
  `doc-sync.test.ts`/`docs/games/mahjong.md`/config 测试（键数 176→177）、`mahjong-tdh-client.test.ts`（花牌渲染）。
- **记录/资金**：2 人记录写入/读取（user-service）、38 位手牌、新列迁移 up/down、旧行兼容、历史 query；
  `ma` 事件经 currency settle 对账/截断/抽水；outbox/记录对账。
- **后台/客户端/门禁**：admin 新分组/枚举/嵌套/键计数/probe；客户端 2 人人数门控（默认 4、仅 tdh 开关）、2 人牌桌快照、
  鬼牌/花牌渲染、买马结算、旧服务端回落；conformance 驱动 2 人；全量 `pnpm test`/`lint`/`verify:admin`。

## 6. 错误处理与边界

- 非法 `playerCount`（非 2/4）在 runtime/room 入口拒绝；非 tdh 变体请求 2 人拒绝。
- `ghost.mode='none'` 时忽略鬼牌相关字段（无鬼倍率不生效、满鬼不触发）；`maCount=0` 不执行翻马；4 人强制忽略。
- 牌墙不足以翻 `maCount` 张时取尽，不抛错；指示牌移出后牌墙按实际长度判定流局/摸牌。
- 鬼牌可打出（`discardable=true`）时，打出的鬼牌不进入 claim 候选、不可被胡；`lastDiscard` 仍记录用于展示。
- 鬼牌+买马：花牌鬼参与翻马但不中任何方位组。
- 旧会话/旧记录缺 `playerCount` ⇒ 4 人（麻将专用回落，不走通用 3）；缺 `ghostTypes/ghostIndicator/maResult` ⇒ 无鬼/无马；
  缺新规则字段 ⇒ 按 `parseTdhRules` 默认归一。
- 滚动部署顺序：protocol/config-service → game-service/room-service/user-service/api-gateway → admin → 最后开
  `game.mahjong.tdh.twoPlayerEnabled`；旧 `parseTdhRules` 严格白名单拒绝新字段，必须先把服务端/后台升级完再写含新字段的规则；
  回滚时先关 2 人开关。

## 7. 风险与对策

- **4 人回归**：硬编码 4 清单见 §4.2/§4.3；对策：seat ring 工具 + grep 审计 + 4 人测试基线；鬼牌/买马对 4 人强制关闭。
- **鬼牌算法性能/复杂度**：`fanDouble` 最多 8 张鬼；对策：按鬼牌计数剪枝的记忆化分解、真值表 + 随机对拍、性能用例；
  若 `fanDouble` 不达标，按切片 C3 单独后移并在规则文档标注。
- **花牌 38 牌波及**：独立切片 C4；旧 27/34 长度默认不变；38 档仅 tdh flowers；记录列迁移可回滚。
- **配置严格校验滚动兼容**：新键/新字段发布顺序 + 回滚条件（§6）；旧规则行默认归一。
- **买马口径歧义**：按官方攻略 + 用户确认口径落地并在规则文档标注「平台口径」与来源；测试锁定。
- **客户端工作量**：2 人布局、花牌渲染、admin 枚举/嵌套表单；分片交付，旧客户端兼容回落。

## 8. 涉及文件（预估）

- 文档：`docs/games/guangdong-tuidaohu.md`、本 spec。
- protocol：`packages/protocol/src/validate.ts`、`config.ts`、`rpc.ts`、`mahjong/{tile,tdh-rules,types,rules,rule-summary,client-view,actions}.ts` 及测试。
- shared：`packages/shared/src/mahjong/tdh/{deck,ghosts,session,hu,score,claims,actions,settle,index}.ts`、`shared/mahjong/{session,ting}.ts` 及测试。
- game-service：`games/mahjong/{runtime,view,record}.ts`、`game/game.service.ts` 及测试。
- api-gateway：`gateway/proxy.gateway.ts`（出站校验路径测试）。
- room-service：`config/config-cache.service.ts`、`match/match.service.ts`、`rooms/rooms.service.ts`、`gateway/message.router.ts`、`gateway/ws.gateway.ts`、`gateway/record-outbox.service.ts`、`currency/settle.service.ts` 及测试/stub。
- config-service：新迁移、`config/client-config.controller.ts`、测试。
- user-service：`migrations/*`（2 个新迁移）、`rpc/record.rpc.controller.ts`、`records/records.service.ts`、`records/records.controller.ts` 及测试。
- admin：`admin/app.js`、规则表单定义、`scripts/admin-tdh-rules-form-probe.mjs`、gate/计数测试。
- client：`gameModes.ts`、`stores/game.ts`、`pages/game/game.vue`、`components/table/mahjong/{MahjongBoard,MahjongTile,...}.vue`、`game/mahjong-*.ts`、`components/MahjongSettlement.vue`、历史页及测试。
- conformance：`tools/conformance/src/lib/mahjong-driver.ts`、新切片、键集 baseline。
- 其他：`packages/protocol/src/{game,settlement}.ts`、`packages/protocol/src/mahjong/admin-tdh-rules-form.gate.test.ts`、`packages/shared/src/mahjong/doc-sync.test.ts`、`packages/config-service/test/*`。

## 9. 审查记录

### 9.1 第 1 轮：设计 spec 对抗审查（2026-12-28，独立 reviewer）

结论：v0.1 不建议直接实现；核心思路可行，3 阻断 + 13 高 + 7 低。处置（v0.2 已修）：

- **阻断-1（出站校验写死 4）**：已改为 `validate.ts` 参数化 + `api-gateway` 路径测试 + 文件清单补齐（D14、§4.1、§5、§8）。
- **阻断-2（flowers 34 位计数崩溃）**：已统一 38 牌计数/编码、剥离鬼牌后分解、view/record/robot 38 牌链路与测试（D5、§4.1–4.3、§5）。
- **阻断-3（记录链路 2 人/38 位/新字段缺失）**：已补迁移 `varchar(38)` + 新列、`RecordWriteRequest`、user-service 校验/落库/读取/历史 query（D15、§4.3、§5）。
- **高-1（硬编码 4 清单）**：全部纳入 §4.2/§4.3 与测试（`dealSx` 兼容、`buildAllMahjongViews`、view 4 元数组等）。
- **高-2（鬼牌候选 helper 未覆盖）**：claims 全部 helper 传 ghost 并剔除鬼牌；鬼牌弃牌无候选；测试补齐（§4.2、§5）。
- **高-3（无牌可打死锁）**：新增「手牌全鬼时可打出鬼牌（死牌）」例外（D7、§3.3、§4.2）。
- **高-4（听牌/评分未传 ghost）**：`ghostTypes` 贯穿 score/ting/view/claims/actions，听牌口径明确（§3.3、§4.2）。
- **高-5（鬼牌分解复杂度/性能）**：规定有效牌 ≤4、分解带有效牌分配、记忆化、WeakMap 听牌缓存、性能用例与 `fanDouble` 可后移（D7、§4.2、§5、§7）。
- **高-6（买马口径依据）**：文首补外部调研来源与 2 人方位表；明确 2 人仅组 0/1 有效、组 2/3 死牌；标注平台口径（文首、D10、§3.4）。
- **高-7（ma 事件结算链路）**：`apply`/`raw`/`assert`/tdh settle 全接入、单次生成幂等、抢杠 1 份、只读牌墙（D11、§4.2、§4.3、§5）。
- **高-8（twoPlayer 合并/好友房优先级）**：明确五级合并优先级、`ghost` 深合并、4 人强制关闭、好友房白名单扩展（D2、D12、§3.2、§4.3）。
- **高-9（GAME_META 放宽泄漏到其他变体）**：业务入口全部按 `(gameType,variant,playerCount)` 判定 + 5 调用点传 variant + 测试（D3、§4.3、§5）。
- **高-10（旧客户端/默认人数回落）**：服务端加入守卫、客户端 join 带 `playerCount=2`、`resolveActivePlayerCounts` 按 variant、默认 4（D17、§4.4）。
- **高-11（后台表单/客户端硬编码）**：admin enum/嵌套扩展、客户端花牌文字牌面/2 人布局/规则文案/结算 ma 行（D16、D17、§4.3–4.4）。
- **高-12（测试假绿/既有断言）**：§5 改为“4 人行为不变但断言同步更新”，列出必改断言与缺失判据。
- **高-13（conformance 写死 4）**：驱动参数化 + 新切片 + baseline（D18、§4.5）。
- **低-1..7**：`s=5` 仅 tdh flowers 允许且 `tileType` 同步（D5）；38 位花牌位 ≤1（D5）；旧会话 playerCount 补 4/规则归一（D19）；
  键数 177/发布顺序/回滚（§6、D16）；历史 query 放开麻将 2/4（D15）；删除 `useInClaims` 配置、丰富 `ghostTypes` 语义（D6、D7）；
  规则文档/文案/doc-sync 锚点更新（§4.5）。

### 9.2 实现/代码审查记录

（实现阶段回填）

### 9.2 代码审查记录（2026-12-29，独立 reviewer，范围 dev..HEAD）

第 1 轮发现 2 Critical + 9 Important，已全部处置：

- **C1 `tingSeatsOf` 未传 `ghostTypes`**：flowers 含花牌手牌构建视图抛错 → 传 `session.ghostTypes`，补「flowers 手牌 buildAllViews」回归测试。
- **C2 鬼顺子只从最小自然牌起组**：`89万+鬼` 无法补 7 组成顺子 → 顺子起点向下枚举 0..2 位（同花色不跨门），补 89+鬼测试。
- **I3 协议 discard/gang 拒绝花牌**：动作载荷对 `discard/concealedGang/addedGang` 放宽 `tdh38`（引擎权威拒绝不合规），补客户端花牌 discard 测试。
- **I4 鬼分解未计入副露有效牌 ≤4**：分解后按副露天然牌计数过滤，补碰 1万+鬼成将超 4 张拒绝测试。
- **I5 双鬼将候选过窄**：2 鬼作将枚举全部 34 牌型，补双鬼作 5筒将（碰碰胡+断幺九）测试。
- **I6 听牌列出第 5 张鬼**：鬼牌同型计数 ≥4 一律跳过，补 4 鬼听牌测试。
- **I7 admin 顶层鬼牌/买马字段为死配置**：admin 表单字段路径改到 `tdh.twoPlayer.ghost.*` / `tdh.twoPlayer.maCount`（移除重复项），顶层字段仅作生效快照内部存储；gate/probe 同步。
- **I8 好友房覆盖被 2 人默认吞掉**：`mergeMahjongRoomRules` 将 allow*/drawWallLeft/refundGangOnDraw 同时写入 `twoPlayer`，补优先级测试（roomOverrides > 2p 默认）。
- **I9 客户端未消费鬼牌/买马**：牌桌按 `ghostTypes` 传鬼角标、展示 `ghostIndicator`、禁出鬼牌（全鬼例外）；历史展示买马/鬼牌字段；结算展示买马。
- **I10 user-service 座位/鬼指示牌校验**：seats seat 范围与去重、winnerSeats 范围、ghostIndicator 合法牌校验。
- **I11 测试补齐**：新增/更新上述回归测试（protocol 519、shared 851 等）；conformance 仅驱动参数化（真栈 2 人切片未在本机运行）。
