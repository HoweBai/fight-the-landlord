# 广东推倒胡（`variant='tdh'`）规则（唯一规则来源）

> 本文是玩家可读规则 + 实现/测试的唯一规则来源。代码与本文件冲突时以本文为准。
> 变体载体：`GameType=mahjong`、`MahjongVariant='tdh'`（与 `xzdd`/`xlch` 并列）。
> 设计裁决见 `docs/superpowers/specs/2026-12-17-guangdong-tuidaohu-design.md`。

## 1. 用牌与人数

- 4 人；**136 张**：万/筒/条各 1–9 各 4 张（108 张）、风牌 东南西北各 4 张（16 张）、箭牌 中发白各 4 张（12 张）；无花牌。
- 牌编码：`s=0/1/2` 万/筒/条、`r=1..9`；`s=3` 风、`r=1..4` 东南西北；`s=4` 箭、`r=1..3` 中发白。
- 座位顺序 0→1→2→3（下家）。

## 2. 发牌与开局

1. 洗牌 136；每家 13 张（4×13 = 52），余 **84** 张为牌墙。
2. 庄家随机（`floor(random()*4)`，测试/种子可确定）立即从牌墙摸第 14 张，进入出牌阶段（此时牌墙 **83** 张）。
3. 无换三张、无定缺（`lackSuit` 恒 null）；默认不能吃（`allowChi` 可配）。

## 3. 行牌动作

- 可 **碰、明杠（直杠）、补杠、暗杠**；默认**不能吃**；`allowChi=true` 时仅**下家**可吃上家弃牌。
- 优先级：**胡 > 杠 > 碰 > 吃 > 摸牌**；同级按点炮者之后最近座位优先。
- 弃牌后其他座位可响应；响应窗口长度 `claimWindowMs`（默认 5000）。
- 碰/吃后由该玩家直接出牌（不摸牌）；杠后从牌墙补一张（`fromKong=true`）。
- 牌墙剩余张数 `<= drawWallLeft`（默认 10 = 5 墩；0 = 摸空）前禁止杠/补杠/暗杠（无补牌）；摸牌前若 `wall.length <= drawWallLeft` 则流局。

## 3A. 胡牌方式

- 默认（广东口径）：**只能自摸**或**抢补杠胡**（`allowDiscardWin=false`）；
  - `allowDiscardWin=true` 时允许点炮胡（北方常见开关）；
  - `allowRobKong=true`（默认）允许抢补杠，`false` 时补杠直接成立；
  - **抢杠只抢补杠**，不能抢暗杠/明杠。
- 点炮一炮多响：`allowMultiWin=true` 时所有可胡座位均为赢家、放炮者分别支付各自份额；`allowMultiWin=false`（默认）只取点炮者之后最近座位的赢家。
- 抢杠多响同理：`allowMultiWin=true` 时每个赢家各自向被抢者按「包三家」收取 `3 × 底分 × 总倍数`；`false` 取最近座位。
- 胡牌张归属：自摸保留 14 张；点炮/抢杠赢家手牌加入该张（多响时每个赢家各加入一张副本），来源弃牌/被抢者手牌只移除一次；自摸移出 `lastDraw` 的牌后补回（即保留 14 张）。赢家 `isOut=true` 并写 `huHistory`。
- 终局：任一胡牌成立即终局（`endReason='win'`）；流局 `endReason='wallEmpty'`、`liuju=true`。
- 无过水锁、无最后四张强制胡、无花猪/查叫/退税。

## 4. 胡牌牌型与倍数

标准型：4 副面子（顺子仅数牌同门；字牌只能作刻子/杠）+ 1 对将；另允许七对、十三幺（无副露）。
`fanTable` 取**满足条件的最大倍数**（不叠加）；同值按固定优先级：
`shiSanYao > daSiXi > daSanYuan > qingYaoJiu > ziYiSe > qingQiDui > qingPeng > xiaoSiXi > xiaoSanYuan > hunYaoJiu > hunPeng > haoHuaQiDui > qingYiSe > hunYiSe > qiDui > pengPengHu > jiHu`；全部为 0 时回落 1。

| 牌型键 | 默认倍数 | 定义 |
|---|---:|---|
| `jiHu` | 1 | 鸡胡（未命中其它牌型的基础型） |
| `pengPengHu` | 2 | 碰碰胡（全刻子/杠，无顺子） |
| `qiDui` | 2 | 七对（无副露、7 对；四张计两对） |
| `hunYiSe` | 2 | 混一色（恰一门数牌 + 至少一张字牌） |
| `qingYiSe` | 4 | 清一色（恰一门数牌、无字牌） |
| `haoHuaQiDui` | 4 | 豪华七对（七对中至少一个四张同牌） |
| `hunPeng` | 4 | 混碰（混一色 + 碰碰胡） |
| `hunYaoJiu` | 6 | 混幺九（全为 1/9/字牌且数牌与字牌都有；标准型） |
| `xiaoSanYuan` | 6 | 小三元（两种箭牌刻子 + 第三种箭牌将） |
| `xiaoSiXi` | 6 | 小四喜（三种风牌刻子 + 第四种风牌将） |
| `qingPeng` | 6 | 清碰（清一色 + 碰碰胡） |
| `qingQiDui` | 6 | 清七对（清一色 + 七对） |
| `ziYiSe` | 8 | 字一色（全字牌） |
| `qingYaoJiu` | 8 | 清幺九（全为同一门数牌 1/9） |
| `daSanYuan` | 8 | 大三元（三种箭牌刻子） |
| `daSiXi` | 10 | 大四喜（四种风牌刻子） |
| `shiSanYao` | 10 | 十三幺（无副露；13 种幺九/字牌各至少 1 张且恰 1 种重复成对） |

### 4.1 附加倍率（乘积，默认 2；配置 1 等价关闭）

| 键 | 默认 | 条件 |
|---|---:|---|
| `selfDraw` | 2 | 自摸 |
| `winAfterKong` | 2 | 杠后补牌自摸（杠上开花） |
| `robbingKong` | 2 | 抢杠胡（自动计入） |
| `shootAfterKong` | 2 | 杠后补牌弃牌被点炮（杠上炮，仅点炮胡） |
| `menQing` | 2 | 无任何副露（暗杠也算副露） |
| `duanYaoJiu` | 2 | 全牌无 1/9/字牌 |
| `allYaoJiu` | 2 | 标准型每副面子/将都含 1/9/字牌（七对/十三幺不触发） |
| `haiDi` | 2 | 胡牌时 `wall.length <= drawWallLeft`（摸最后可摸牌后胡） |

- 多个条件可同时成立并**相乘**：总倍数 = 牌型倍数 × ∏(触发项的倍率)。
- 支付：自摸 = 其余三家各付 `底分 × 总倍数`；点炮 = 放炮者付 `底分 × 总倍数`；抢杠 = 被抢者**包三家**付 `3 × 底分 × 总倍数`。
- `hu` 事件：`fan = 牌型倍数`、`multiplier = 总倍数`、`items = ["<牌型>×N", "<加成>×M", ...]`（`抢杠胡` 文案必须是 `抢杠胡×N` 以便客户端识别抢杠）。

## 5. 杠分（随时入账）

| 杠型 | 默认付款 |
|---|---|
| 明杠（直杠） | 点杠者付 `gangScores.melded × 底`（默认 3） |
| 补杠（弯杠） | 其余三家各付 `gangScores.added × 底`（默认 1） |
| 暗杠（下雨） | 其余三家各付 `gangScores.concealed × 底`（默认 2） |

- `gangScores` 每项 0 表示该项不计分；0 金额的 payer 不写。
- 抢杠成立时该次补杠不成立、不产生补杠分。
- 杠上炮（仅点炮胡）：本张弃牌来自杠后补牌时触发 `shootAfterKong` 倍率（不转移/退回杠分）。
- 流局（黄庄）：默认杠分照算（`refundGangOnDraw=false`）；`true` 时每条 `gang` 生成一次反向 `refund` 事件（`reason='drawRefund'`）。

## 6. 流局（黄庄）

- 在玩家摸牌前判定：若 `wall.length <= drawWallLeft` 直接流局（`endReason='wallEmpty'`、`liuju=true`、`winnerSeats=[]`）。
- 最后一次可摸牌摸出后（`wall.length === drawWallLeft`）仍可正常出牌/响应/胡牌；此后胡牌满足 `haiDi`。
- 流局不结算花猪/查叫/退税；只按 `refundGangOnDraw` 选择是否退杠分；零和。

## 7. 超时与托管

- 响应窗口超时：过（不自动胡/碰/杠/吃）。
- 出牌阶段自动决策（托管/机器人）：能自摸胡则胡；否则弃牌（按牌型序号升序第一张，字牌排在最后）。
- 响应阶段自动决策（托管/机器人）：能胡（且规则允许）则胡，否则过；不自动吃/碰/杠。
- 吃/碰后无摸牌时自动决策可直接弃牌，不软锁。

## 8. 轻开关配置（`game.mahjong.tdh.rules` 的 `tdh` 字段）

| 字段 | 默认 | 范围 | 说明 |
|---|---:|---|---|
| `allowChi` | `false` | bool | 允许下家吃上家弃牌 |
| `allowDiscardWin` | `false` | bool | 允许点炮胡 |
| `allowMultiWin` | `false` | bool | 点炮/抢杠一炮多响（仅 `allowDiscardWin` 或抢杠生效） |
| `allowRobKong` | `true` | bool | 允许抢补杠胡 |
| `drawWallLeft` | `10` | 0..32 | 牌墙剩余张数 ≤ 本值即流局（0=摸空） |
| `refundGangOnDraw` | `false` | bool | 流局退杠分 |
| `gangScores.melded/added/concealed` | `3/1/2` | 0..10 | 杠分底分倍数 |
| `multipliers.*` | 全部 `2` | 1..10 | 附加倍率乘积 |
| `fanTable.*` | 见 §4 | 0..64 | 牌型最大倍数 |
| `claimWindowMs` | `5000` | 1000..60000 | 响应窗口（`rules.claimWindowMs`，不在 `tdh` 内） |

完整 JSON 形状：

```json
{
  "preset": "tuidaohu",
  "rulesVersion": 1,
  "claimWindowMs": 5000,
  "tdh": {
    "allowChi": false,
    "allowDiscardWin": false,
    "allowMultiWin": false,
    "allowRobKong": true,
    "drawWallLeft": 10,
    "refundGangOnDraw": false,
    "gangScores": { "melded": 3, "added": 1, "concealed": 2 },
    "multipliers": {
      "selfDraw": 2, "winAfterKong": 2, "robbingKong": 2, "shootAfterKong": 2,
      "menQing": 2, "duanYaoJiu": 2, "allYaoJiu": 2, "haiDi": 2
    },
    "fanTable": {
      "jiHu": 1, "pengPengHu": 2, "qiDui": 2, "hunYiSe": 2, "qingYiSe": 4,
      "haoHuaQiDui": 4, "hunPeng": 4, "hunYaoJiu": 6, "xiaoSanYuan": 6,
      "xiaoSiXi": 6, "qingPeng": 6, "qingQiDui": 6, "ziYiSe": 8,
      "qingYaoJiu": 8, "daSanYuan": 8, "daSiXi": 10, "shiSanYao": 10
    }
  }
}
```

## 9. 二人场（微乐口径：买马 + 鬼牌，2026-12-28）

> 规则参考微乐麻将「广东推倒胡」；同一 `variant='tdh'` 下按 `playerCount=2` 生效，4 人场忽略二人覆盖并强制关闭鬼牌/买马。
> 开关：`game.mahjong.tdh.twoPlayerEnabled`（默认关）。

- 2 人；136 张基础牌（万/筒/条 + 东南西北 + 中发白）；不能吃、可碰/明杠/补杠/暗杠；默认只可自摸 + 抢补杠胡。
- 2 人默认覆盖：`drawWallLeft=4`、`refundGangOnDraw=true`（流局退杠）、`maCount=4`、`ghost.mode='flowers'`。
- 抢杠：被抢者付 `底 × 总倍数 × (N-1)`（4 人包三家 3 份不变；2 人对手付 1 份）。
- **鬼牌**（二人专属）：模式 `none / baiBan / hongZhong / flowers / fan / fanDouble`；
  `flowers` 牌堆 136 + 4 张花牌（梅兰竹菊：梅/兰/竹/菊，各 1 张）= 140 张；
  `fan/fanDouble` 发牌后翻 1 张指示牌（从牌墙移出），按循环顺序（数牌同花色 1→…→9→1；字牌 东→南→西→北→中→发→白→东）下 1/2 个牌型为鬼。
  鬼牌为万能牌（代替任意 34 常规牌参与胡牌分解，有效牌每型 ≤4），不能碰/杠/吃、不能点炮/抢杠胡；默认不可打出（手牌全鬼时可打出死牌）。
  无鬼加倍：鬼牌模式非 `none` 且全牌无鬼时总倍数 × `noGhostMultiplier`（默认 2）。
  满鬼直接胡：手牌鬼牌 ≥4 时可自摸直接胡，基础倍率 `manGuiFan`（默认 6）。
- **买马**（二人专属）：胡牌终局后只读牌墙前部 `min(maCount, wall.length)` 张为马牌；
  方位组：庄 1/5/9/东（组 0）、下家 2/6/南/中（组 1）、对家 3/7/西/发（组 2）、上家 4/8/北/白（组 3），花牌无组；
  2 人仅组 0（庄）与组 1（对家）有效。赢家按庄家相对座位取组，中马数 × 底分由胡牌付款人额外支付（一马一分），翻马不改牌墙。
- 流局：牌墙剩余 ≤ drawWallLeft（2 人默认 4）；流局无买马；默认退杠。
- 来源/平台口径：微乐四川麻将官方论坛《排位赛——广东推倒胡玩法攻略》（2024-09-03）+ 房规截图；口径冲突处按本文件与设计 spec 执行。
- 首版不做（二人场）：买马另一副牌开马/6 马流程、漂分/押注、跟庄、承包、庄家轮庄/多局连打、鬼钓鬼还原无鬼特例。

## 10. 首版不做

- 赖子/鬼牌、买马、漂分/押注、跟庄、漏碰锁、十三幺抢暗杠、庄家轮庄/多局连打（以上为 4 人场首版不做；二人场见 §9）。
- 3 人推倒胡、花牌（144 张）、有鬼硬胡/软胡倍数。
- 福州/潮汕等地方变体特殊规则。

## 好友房自定义规则（2026-12-22）

好友房（`mode='practice'`）建房可通过 `mahjongRules: { tdh: {...} }` 覆盖 `tdh` 轻开关子集：`allowChi`、`allowDiscardWin`、`allowMultiWin`、`allowRobKong`、`refundGangOnDraw`、`drawWallLeft`、`gangScores`（子集）、`multipliers`（子集）、`maCount`、`ghost.mode`（二人场）；`fanTable` 不下放（跟随后台全局默认）。合并全局默认后冻结为房间快照。
