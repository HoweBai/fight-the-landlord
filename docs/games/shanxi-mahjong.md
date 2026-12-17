# 山西麻将（`variant='sx'`）规则（唯一规则来源）

> 本文是玩家可读规则 + 实现/测试的唯一规则来源。代码与本文件冲突时以本文为准。
> 变体载体：`GameType=mahjong`、`MahjongVariant='sx'`（与 `xzdd`/`xlch`/`tdh` 并列）。
> 设计裁决见 `docs/superpowers/specs/2026-12-18-shanxi-mahjong-design.md`。

## 1. 用牌与人数

- 4 人；**136 张**：万/筒/条各 1–9 各 4 张、风牌东南西北各 4 张、箭牌中发白各 4 张；无花牌。
- **不能吃**；可以碰、明杠（直杠）、补杠、暗杠。
- 座位顺序 0→1→2→3（下家）。

## 2. 发牌与开局

1. 洗牌 136；每家 13 张（4×13 = 52），余 **84** 张为牌墙。
2. 庄家随机（`floor(random()*4)`，测试/种子可确定）立即从牌墙摸第 14 张，进入出牌阶段（牌墙 **83** 张）。
3. 无换三张、无定缺（`lackSuits` 恒为 null）。

## 3. 行牌动作

- 可 **碰、明杠、补杠、暗杠**；不能吃。
- 优先级：**胡 > 杠 > 碰 > 摸牌**；同级按点炮者之后最近座位优先。
- 弃牌后其他座位可响应；响应窗口长度 `claimWindowMs`（默认 5000）。
- 碰后由该玩家直接出牌（不摸牌）；杠后从牌墙补一张（`fromKong=true`）。
- **已报听玩家不能碰、杠（明杠/补杠/暗杠）**；响应窗口只能胡/过。

### 3.1 报听 / 上架（`tingMode`）

- `tingMode='none'`：不强制报听，可直接胡。
- `tingMode='required'`：**必须报听才能胡**（自摸/点炮/抢杠都需要先报听）。
  - 当前出牌玩家可发 `declareTing`（带要打出的牌 `tile`）：移除该牌后，剩余手牌（含副露）必须听牌，且缺门约束满足；该牌正常进入弃牌堆并开响应窗口；成功后 `declaredTing=true`。
  - 报听后手牌锁定：此后每回合摸牌后**只能打出刚摸的这张牌**；仍可自摸胡或抢杠胡/点炮胡。
  - 报听后不能碰、不能直杠、不能补杠、不能暗杠。
  - 已报听者点炮时按已报听身份参与包牌结算（见 §5）。

### 3.2 缺一门（`lackMode`）

- `lackMode='none'`：不限制。
- `lackMode='requireOne'`：胡牌（含抢杠）与报听/听牌枚举时，对**候选胡牌张加入后的 14 张全牌（手牌+副露）**判断，在三门数牌（万/筒/条）中**至少缺一门**；字牌不参与缺门判定。若某候选听牌会把最后缺门补回，则该张不计入听牌。

### 3.3 将牌（`jiangMode`）

- `jiangMode='any'`：任意对子可作将（乱将）。
- `jiangMode='twoFiveEight'`：标准型将牌必须是**数牌** 2/5/8（万/筒/条的 2、5、8）的对子；**字牌不得作将**；七对/十三幺不受限。

### 3.4 胡牌方式

- 自摸：`selfDrawHu`，手牌（含刚摸牌）合法且满足规则。
- 点炮：`allowDiscardWin=true` 时可胡别人弃牌；`false` 时无点炮胡候选。
- 抢杠：只抢补杠（弯杠）；`allowRobKong=true` 时可抢，`false` 时补杠直接成立。
- 一炮多响：`allowMultiWin=false`（默认）时只取点炮者之后最近座位的赢家（截胡），其余胡响应忽略；`true` 时所有可胡座位均为赢家，放炮者分别支付各自份额。
- 抢杠多响同理。
- 胡牌张归属：自摸保留 14 张；点炮/抢杠赢家手牌加入该张（多响时每个赢家各加入一张副本），来源弃牌/被抢者手牌只移除一次。
- 终局：任一胡牌成立即终局（`endReason='win'`）；流局 `endReason='wallEmpty'`、`liuju=true`。
- 无过水锁、无最后四张强制胡、无花猪/查叫/退税。

## 4. 胡牌牌型与计分

标准型：4 副面子（顺子仅数牌同门；字牌只能作刻子/杠）+ 1 对将；另允许七对、豪华七对、十三幺（无副露）。

### 4.1 番数/倍数模式（`scoringMode='fan'`）

牌型取 `fanTable` 中**满足条件的最大倍数**（不叠加）；同值按固定优先级：
`shiSanYao > qingLong > ziYiSe > qingYiSe > haoHuaQiDui > yiTiaoLong > qiDui > pengPengHu > pingHu`；全部为 0 时回落 1。

| 牌型键 | 默认倍数 | 定义 |
|---|---:|---|
| `pingHu` | 1 | 平胡（基础型/未命中其它牌型） |
| `pengPengHu` | 2 | 碰碰胡（全刻子/杠，无顺子） |
| `qiDui` | 2 | 七对（无副露、7 对；四张计两对） |
| `qingYiSe` | 4 | 清一色（恰一门数牌、无字牌） |
| `haoHuaQiDui` | 4 | 豪华七对（七对中至少一个四张同牌） |
| `yiTiaoLong` | 4 | 一条龙（标准型同门 123/456/789 三顺子） |
| `qingLong` | 8 | 龙套龙（清一色 + 一条龙） |
| `ziYiSe` | 8 | 字一色（全字牌） |
| `shiSanYao` | 8 | 十三幺（无副露；13 种幺九/字牌各至少 1 张且恰 1 种重复成对） |

附加倍率（可同时成立并相乘；值 1 等价关闭非抢杠项）：
- `selfDraw` 自摸（默认 2）
- `winAfterKong` 杠后补牌自摸（杠上开花，默认 2）
- `robbingKong` 抢杠胡（默认 2，自动计入）
- `haiDi` 胡牌时牌墙剩余 ≤ 流局阈值（默认 2）

总倍数 = 牌型倍数 × ∏(触发项倍率)；`hu` 事件：`fan = 牌型倍数`、`multiplier = 总倍数`、`items = ["<牌型>×N", "<加成>×M", ...]`（抢杠必须含 `抢杠胡×N` 文案）。

### 4.2 扣点模式（`scoringMode='point'`）

- 胡牌点数 = 所胡牌牌面点数：数牌按 `r`（1–9）；风/箭一律 **10** 分。
- 门槛：自摸需 `点数 ≥ pointMinSelfDraw`（默认 3）；点炮/抢杠需 `点数 ≥ pointMinDiscardWin`（默认 6）。默认即 1–2 不能胡、3–5 只能自摸、≥6 可点炮/自摸。
- 听牌枚举会过滤掉「任何合法胡牌方式都不满足门槛」的牌（保留条件：`点数 ≥ pointMinSelfDraw` 或（允许点炮/抢杠且 `点数 ≥ pointMinDiscardWin`））。
- 总点数 = 点数 ×（自摸时 `pointSelfDrawMultiplier`，默认 2；否 1）。
- `hu` 事件：`fan = 点数`、`multiplier = 总点数`、`items = ["点数×P", ...]`。
- point 模式不使用 `fanTable`/`multipliers`。

## 5. 支付

记 `per = 底分 × 总倍数`（point 模式即总点数）。单付款人份额（仅用于胡牌，不用于杠分）：
`share(winner, payer) = per ×（winner 是庄 或 payer 是庄 ? dealerMultiplier : 1）`（`dealerMultiplier` 默认 1，即关闭）。

- 自摸：其余三家各付 `share(winner, payer)`。
- 点炮（普通）：放炮者付 `share(winner, discarder)`。
- 抢杠：被抢者**包三家**付 `3 × share(winner, declarer)`。
- 包牌（`baopaiMode='notReadyPaysAll'`，要求 `tingMode='required'`，仅点炮）：
  - 放炮者**未报听**：放炮者付 `3 × share(winner, discarder)`；
  - 放炮者**已报听**：**除该赢家外的全部其他三家**各付 `share(winner, payer)`（多响时含其他赢家，即赢家之间互相各付一份）。
- 一炮多响：每个赢家分别按上述规则收取；放炮者/三家对每个赢家各付一份。
- **杠分不乘 `dealerMultiplier`**。

## 6. 杠分与流局

| 杠型 | 默认付款 |
|---|---|
| 明杠（直杠） | 点杠者付 `gangScores.melded × 底`（默认 1） |
| 补杠（弯杠） | 其余三家各付 `gangScores.added × 底`（默认 1） |
| 暗杠（下雨） | 其余三家各付 `gangScores.concealed × 底`（默认 2） |

- `gangScores` 每项 0 表示该项不计分但事件仍记（`payers=[]`）。
- 抢杠成立时补杠不成立、不产生补杠分。
- 已报听玩家不能杠；吃/碰后（无 `lastDraw`）不能杠。
- 杠数 = 本局所有 `gang` 事件条数。
- 流局阈值 `T = 2 ×（drawWallStacks + drawWallStacksPerGang × 杠数）`（默认 7 墩 + 每杠 1 墩；每墩 2 张）。
- 摸牌前若 `wall.length <= T` 直接流局（`endReason='wallEmpty'`、`liuju=true`、`winnerSeats=[]`）。
- 最后一次可摸牌摸出后（摸后 `wall.length <= T`）仍可正常出牌/响应/胡牌（满足 `haiDi`）。
- 杠可执行条件：`wall.length > T + 2 × drawWallStacksPerGang`（杠后仍需至少一张补牌）。
- 流局退杠（`refundGangOnDraw=true`）：每条 `gang` 生成一次反向 `refund` 事件（`reason='drawRefund'`）；默认 false 杠分照算。
- 流局不结算花猪/查叫/退税；事件账零和。

## 7. 超时与托管

- 响应窗口超时：默认过（不自动胡/碰/杠）。
- 出牌阶段自动决策（托管/机器人）：能自摸胡则胡；若已报听则打出刚摸牌；未报听且 `tingMode='required'` 时优先尝试自动报听（按牌型序号升序取第一个合法报听弃牌）；否则弃牌（按牌型序号升序第一张，字牌排最后）。
- 不自动碰/杠/报听（人类主动操作）。

## 8. 配置

规则对象 `game.mahjong.sx.rules`（preset=`shanxi`，完整默认值）：

```json
{
  "preset": "shanxi",
  "rulesVersion": 1,
  "claimWindowMs": 5000,
  "sx": {
    "tingMode": "none",
    "lackMode": "none",
    "jiangMode": "any",
    "allowDiscardWin": true,
    "allowMultiWin": false,
    "allowRobKong": true,
    "scoringMode": "fan",
    "baopaiMode": "none",
    "refundGangOnDraw": false,
    "drawWallStacks": 7,
    "drawWallStacksPerGang": 1,
    "dealerMultiplier": 1,
    "gangScores": { "melded": 1, "added": 1, "concealed": 2 },
    "multipliers": { "selfDraw": 2, "winAfterKong": 2, "robbingKong": 2, "haiDi": 2 },
    "pointMinSelfDraw": 3,
    "pointMinDiscardWin": 6,
    "pointSelfDrawMultiplier": 2,
    "fanTable": {
      "pingHu": 1, "pengPengHu": 2, "qiDui": 2, "qingYiSe": 4,
      "haoHuaQiDui": 4, "yiTiaoLong": 4, "qingLong": 8, "ziYiSe": 8, "shiSanYao": 8
    }
  }
}
```

- 后台全局默认一套（运营可改全部字段含 `fanTable`）。
- 玩家自建好友房可提交 `sxRules` 覆盖：允许 `tingMode`/`lackMode`/`jiangMode`/`allowDiscardWin`/`allowMultiWin`/`allowRobKong`/`scoringMode`/`baopaiMode`/`refundGangOnDraw`/`drawWallStacks`/`drawWallStacksPerGang`/`dealerMultiplier`/`gangScores`/`multipliers`/`pointMinSelfDraw`/`pointMinDiscardWin`/`pointSelfDrawMultiplier`；**不允许覆盖 `fanTable`**。
- 互斥约束：`baopaiMode='notReadyPaysAll'` 必须搭配 `tingMode='required'`；未知键/类型错/越界一律拒绝。
- 建房时合并全局默认与覆盖并冻结进房间快照；后台改默认只影响之后新建的房间。

## 9. 首版不做

- 立四（太原）、金母/金牌（运城）、多局连庄/轮庄、前包/后包、算嘴（临汾）。
- 2/3 人山西麻将、花牌（144 张）、赖子/财神、买马、漂分、跟庄、漏碰锁。
- 吃牌、后台多地区预设模板、建房编辑牌型表/番数。
