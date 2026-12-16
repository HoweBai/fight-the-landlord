# 广东推倒胡（麻将第三变体）设计 spec

> 状态：**v0.1**（2026-12-17）。
> 用户裁决：
> - 做**广东推倒胡**，默认规则即广东口径；
> - 广东/北方推倒胡的差异做成**配置项**（轻开关）；
> - 采用**方案 A**：在 `GameType=mahjong` 下新增第三变体 `MahjongVariant='tdh'`；
> - 赖子（鬼牌）、买马、漂分/押注、多地轮庄等重玩法**不做**（见 §1.2）。
>
> 输入材料：`docs/games/adding-a-game-mode.md`、`docs/superpowers/specs/2026-11-25-mahjong-xlch-parallel-design.md`、
> `docs/superpowers/specs/2026-12-05-mahjong-variant-config-design.md`、前期调研结论（广东推倒胡规则）。
> 开发流程：`docs/dev-process.md`。

## 0. 背景与目标

平台现有麻将玩法为四川麻将（`xzdd` 血战到底、`xlch` 血流成河），108 张、无字牌、定缺/换三张、四川番表。
本次新增**广东推倒胡**：

- 4 人、136 张（万筒条 1–9 + 东南西北 + 中发白），**不能吃**（默认，可配）、碰/杠、只许自摸 + 抢杠胡（默认，可配允许点炮）；
- 胡牌 = 4 组面子 + 1 将（或七对/十三幺等），**倍数表取最大项**，不走四川番数/封顶/花猪/查叫；
- 广东 vs 北方推倒胡的差异尽量做成**规则配置字段**（默认广东口径，后台可调）。

变体作为 `GameType=mahjong` 的一等玩法接入（与 `xlch` 同构）：独立大厅卡、独立匹配队列、独立配置 11 键 +
`rules`、独立记录 `variant='tdh'`、默认关闭（`game.mahjong.tdh.enabled=false`）暗上线。

## 1. 范围

### 1.1 做（按切片，独立可交付/可回滚）

| 切片 | 内容 | 验证 |
|---|---|---|
| **S1 规则与协议基础** | 规则文档 `docs/games/guangdong-tuidaohu.md`；`MahjongVariant='tdh'`；`Tile` 34 牌扩展（27 位四川助手不变）；`tdh` 规则对象 + 默认值 + 严格校验；`endReason='win'`；`chi` 动作/候选字段；`MahjongRulesClientView.tdh`；doc-sync 锁口径 | protocol/shared 单测 |
| **S2 纯规则引擎** | `packages/shared/src/mahjong/tdh/`：136 牌堆/发牌、胡牌判定（含字牌/七对/十三幺）、倍数计分、碰/杠/吃/抢杠/点炮/一炮多响、杠分、流局、自动决策、结算事件账（零和）；`session/actions/settle` 按 variant 分派；xzdd/xlch 路径零变化 | shared 真值表 + 回归全绿 |
| **S3 服务链与配置** | config 新迁移 + 11 键（总数 126→137）+ admin IA/备注；config-service `/api/config` variants.tdh；room-service 队列 6 段通用化、meta/鉴权/开局闸/错误文案按变体；game-service runtime/view/record 分派；user-service 记录 34 位手牌列迁移与 variant 校验 | 各包单测 + `verify:admin` |
| **S4 客户端** | 大厅第三张麻将卡「广东推倒胡」及门控、规则介绍；字牌渲染；吃/碰/杠/胡候选 tray；结算/历史变体文案；`tdhRules` 动态摘要；配置/门槛/档位 | client 单测 + vue-tsc |
| **S5 门禁与验收** | 全量 `pnpm test` / `lint`、`verify:admin`、`verify:admin-mahjong-rules`；conformance driver 支持 tdh 变体与规则键；新 slice 注册（本地纯函数/编译；真栈按 CI 需要） | 全量 + 分诊记录 |

### 1.2 不做（YAGNI）

- **赖子 / 鬼牌、买马、漂分/押注、跟庄、漏碰锁、十三幺抢暗杠、庄家轮庄/连庄/多局连打**（重玩法/房间级状态；后续另立片）。
- 2/3 人推倒胡、花牌（144 张）、有鬼牌硬胡/软胡倍数。
- 吃牌之外的特殊地方规则（如福州/潮汕变体）。
- 在推倒胡里复用四川定缺/换三张/花猪/查叫/退税（规则上不存在，`lackSuit` 恒 null）。
- 新 `GameType`（方案 B 否决：封闭联合与形状分流成本高）。

## 2. 决策表

| # | 决策 | 结论 | 依据 |
|---|---|---|---|
| **D1** | 玩法载体 | `MahjongVariant='tdh'`，`GameType` 仍 `mahjong`；`MAHJONG_VARIANTS=['xzdd','xlch','tdh']`；缺省仍 `xzdd` | 用户裁决方案 A；xlch 先例 |
| **D2** | 牌表示 | `Tile.s: 0|1|2|3|4`（万/筒/条/风/箭）；风 `r=1..4` 东南西北，箭 `r=1..3` 中发白；`tileType` 0..26 保持四川编码，27..33 为字牌；`MAHJONG_SICHUAN_TILE_TYPES=27` 不变，新增 `MAHJONG_TILE_TYPES_ALL=34`；`encodeMahjongHand/decodeMahjongHand/countTiles` 增加可选变体/长度参数（默认 27，旧调用零变化）；`isSichuanTile` 供旧变体严格校验。副露：`MahjongMeldKind` 加 `'chi'`，`MahjongMeldView` 加可选 `claimedTile?: Tile`（吃牌那张来自弃牌的牌；`mahjong-claims` 的弃牌隐藏按 `claimedTile ?? tiles[0]` 归类，避免吃牌错误隐藏同牌） | 方案 A 最大回归点：绝不改 27 位旧记录格式 |
| **D3** | 规则对象 | `MahjongPreset` 加 `'tuidaohu'`；`MahjongRulesConfig.tdh?: TdhRulesConfig`（仅 `preset='tuidaohu'` 合法）；`DEFAULT_TUIDAOHU_RULES`；`parseMahjongRules` 对 `tuidaohu` 严格白名单并校验 `tdh` 字段；`chengdu/sbr` 解析与 admin 规则表单门禁**零变化** | 单一 `session.rules` 类型避免全链类型爆炸；不污染旧预设 |
| **D4** | 轻开关清单 | 见 §3.1：`allowChi`、`allowDiscardWin`、`allowMultiWin`、`allowRobKong`、`drawWallLeft`、`refundGangOnDraw`、`gangScores`、`multipliers`、`fanTable`、`claimWindowMs`；默认值即广东口径 | 用户要求差异可配、默认广东 |
| **D5** | 纯规则引擎 | 新增 `packages/shared/src/mahjong/tdh/`（独立 136 牌模块）；`createMahjongSession`/`applyMahjongAction`/`timeoutMahjong`/`autoAction`/`checkHu`/`canPeng`/`canGangFromDiscard`/`claimCandidates`/`tingResult`/`settleMahjong`/`finishMahjong` 按 `variantOf(s)==='tdh'` 分派；四川实现逐字不动 | 防止两套规则互串 |
| **D6** | 会话/流程 | 开局直接 `play`（无 exchange/lack）：发 4×13，庄家随机（沿用 `random()*4`）立即摸第 14 张；一胡即终局（`endReason='win'`）或多响终局；流局 `endReason='wallEmpty'`、`liuju=true`；`winnerSeats`=胡过座位；赢家 `isOut=true` + `huHistory` 写入（兼容旧视图语义） | 一局一结算；D2 兼容 |
| **D7** | 胡牌与计分 | 标准型（4 面子 + 将；字牌仅刻子/将）/七对/豪华七对/十三幺；`fanTable` 取最大倍数（不叠加）；`multipliers` 事件倍率**相乘**；`fan = 牌型倍数`、`multiplier = 总倍数`；自摸三家各付 `底×总倍数`；点炮放炮者付；抢杠被抢者**包三家**（付 `3×底×总倍数`）；一炮多响各赢家由放炮者各付一份 | §3 规则口径 |
| **D8** | 杠分 | 明杠（直杠）点杠者付 `melded×底`（默认 3）；补杠其余三家各 `added×底`（1）；暗杠其余三家各 `concealed×底`（2）；杠分当场入 `gang` 事件账；流局按 `refundGangOnDraw`（默认 false=照算）决定是否生成 `refund` 事件（reason=`drawRefund`） | 广东常见口径；流局差异可配 |
| **D9** | 流局 | 牌墙剩余 `<= drawWallLeft`（默认 10 = 5 墩；0=摸空）且当前无待处理弃牌/杠时流局；牌墙不足时禁止杠（无补牌）；流局不结算花猪/查叫 | 广东常见 5 墩黄庄；可配 |
| **D10** | 吃/碰/杠响应 | 弃牌后窗口：所有其他座位可胡（仅 `allowDiscardWin`）/杠/碰；**下家**可吃（仅 `allowChi`）；优先级 **胡 > 杠 > 碰 > 吃 > 摸牌**；同级先按点炮者之后最近座位；`allowMultiWin=false` 时点炮只取最近座位一个赢家；抢杠固定只抢补杠且 `allowRobKong=true` 时生效 | 推倒胡通用 |
| **D11** | 配置面 | 每变体 11 键 + 档位：`game.mahjong.tdh.{enabled,freeRoomEnabled,goldRoomEnabled,friendRoomEnabled,freeBotFillEnabled,goldBotFillEnabled,entryMultiplier,rakePercent,sbrGoldEnabled,rules}` + `game.levels.mahjong.tdh`；`enabled` 种子 false（暗上线）；总数 126→137。`sbrGoldEnabled` 对 tdh 恒 false 语义（规则无 SBR），仅保留键形一致 | 与两变体先例同构；机械闸 |
| **D12** | 后台 | 「四川麻将」组合并改名为「麻将」组（组头总闸 `game.mahjong.enabled`），下挂 xzdd/xlch/tdh 三个域；tdh 域三页签（玩法规则/场次开关/金币场经济），`rules` 用 JSON 编辑行（严格 schema 服务端校验）+ 完整 CONFIG_NOTES | 不新建组头键；兼容现有总闸 |
| **D13** | 记录 | `variant='tdh'`；手牌 34 位计数串；新增 user-service 迁移把 `hand`/`final_hand` 扩为 `varchar(34)`（旧 27 位行兼容）；`invalidMahjongReason` 按变体校验手牌长度（tdh=34，其余=27）并接受 `tdh`；`won` 由 `winnerSeats` 推导；`hu_history`/`fan`/`multiplier` 沿用 | 旧记录零迁移 |
| **D14** | 客户端 | `GAME_MODES` 增第三条麻将卡 `{id:'mahjong', variant:'tdh', name:'广东推倒胡'}`；`gamePlayable` 加入 tdh；`MahjongTile` 对字牌走文字渲染（无图片素材）；tray 支持吃候选与 `chi` 提交；结算/历史按 variant 文案（win=胡牌、wallEmpty=流局）；规则介绍 `buildMahjongRuleSummary(rules,'tdh')` + 静态 `MAHJONG_TDH_RULE_SUMMARY`；`resolveMahjongVariantConfig` 对 tdh 与 xlch 同门控（无 enabled/档位即不渲染） | 不新增图片素材；门控 fail-safe |
| **D15** | 门禁 | protocol/shared/game/room/config/user/client 单测；`verify:admin` 计数/ID/notes/controls 同步；`verify:admin-mahjong-rules` 保持绿；doc-sync 更新；conformance driver 支持 `variant` + tdh 规则 | 每任务机械闸同提交 |

## 3. 广东推倒胡规则口径（唯一真源落 `docs/games/guangdong-tuidaohu.md`）

### 3.1 默认值（= 广东推倒胡口径；全部可配）

| 字段 | 默认 | 范围 | 说明 |
|---|---:|---|---|
| `allowChi` | `false` | bool | 允许下家吃上家弃牌（北方常见开关） |
| `allowDiscardWin` | `false` | bool | 允许点炮胡（广东默认只自摸/抢杠） |
| `allowMultiWin` | `false` | bool | 点炮一炮多响（仅 `allowDiscardWin=true` 生效） |
| `allowRobKong` | `true` | bool | 允许抢补杠胡 |
| `drawWallLeft` | `10` | 0..32 | 牌墙剩余张数 ≤ 本值即流局（10=5 墩；0=摸空） |
| `refundGangOnDraw` | `false` | bool | 流局时退还已收杠分（默认照算） |
| `gangScores.melded` | `3` | 0..10 | 明杠：点杠者付 底×值 |
| `gangScores.added` | `1` | 0..10 | 补杠：其余三家各付 底×值 |
| `gangScores.concealed` | `2` | 0..10 | 暗杠：其余三家各付 底×值 |
| `multipliers.selfDraw` | `2` | 1..10 | 自摸乘积倍率 |
| `multipliers.winAfterKong` | `2` | 1..10 | 杠上开花 |
| `multipliers.robbingKong` | `2` | 1..10 | 抢杠胡 |
| `multipliers.shootAfterKong` | `2` | 1..10 | 杠上炮（点炮胡时） |
| `multipliers.menQing` | `2` | 1..10 | 门清（无副露） |
| `multipliers.duanYaoJiu` | `2` | 1..10 | 断幺九（无 1/9/字牌） |
| `multipliers.allYaoJiu` | `2` | 1..10 | 全带幺（每组含 1/9/字牌） |
| `multipliers.haiDi` | `2` | 1..10 | 海底（最后一张可摸牌后胡牌） |
| `fanTable.jiHu` | `1` | 0..64 | 鸡胡（基础） |
| `fanTable.pengPengHu` | `2` | 0..64 | 碰碰胡 |
| `fanTable.qiDui` | `2` | 0..64 | 七对 |
| `fanTable.hunYiSe` | `2` | 0..64 | 混一色 |
| `fanTable.qingYiSe` | `4` | 0..64 | 清一色 |
| `fanTable.haoHuaQiDui` | `4` | 0..64 | 豪华七对（含四张相同） |
| `fanTable.hunPeng` | `4` | 0..64 | 混碰（混一色+碰碰胡） |
| `fanTable.hunYaoJiu` | `6` | 0..64 | 混幺九 |
| `fanTable.xiaoSanYuan` | `6` | 0..64 | 小三元 |
| `fanTable.xiaoSiXi` | `6` | 0..64 | 小四喜 |
| `fanTable.qingPeng` | `6` | 0..64 | 清碰（清一色+碰碰胡） |
| `fanTable.qingQiDui` | `6` | 0..64 | 清七对 |
| `fanTable.ziYiSe` | `8` | 0..64 | 字一色 |
| `fanTable.qingYaoJiu` | `8` | 0..64 | 清幺九 |
| `fanTable.daSanYuan` | `8` | 0..64 | 大三元 |
| `fanTable.daSiXi` | `10` | 0..64 | 大四喜 |
| `fanTable.shiSanYao` | `10` | 0..64 | 十三幺 |
| `claimWindowMs` | `5000` | 1000..60000 | 响应窗口时长 |

- 倍数取 `fanTable` 中**满足条件的最大项**（不叠加）；同值按固定优先级裁决；全部为 0 时回落 1。
- 事件倍率 `multipliers` 全部**相乘**（值 1 等价关闭该加成）。

### 3.2 关键口径

1. **牌与人**：4 人、136 张（万/筒/条 1–9×4 + 风 东南西北×4 + 箭 中发白×4）；无花牌。庄家 14 张，闲家 13 张。
2. **动作**：碰、明杠（直杠）、补杠、暗杠；默认不能吃（`allowChi=true` 时可吃上家弃牌，仅下家可吃）。
3. **胡牌**：只许自摸或抢补杠胡；`allowDiscardWin=true` 时允许点炮胡。字牌不能组成顺子，只能刻子/将。
4. **窗口与优先级**：弃牌后其他座位可响应；胡 > 杠 > 碰 > 吃 > 摸牌；同级按点炮者之后最近座位优先。
5. **一炮多响**：`allowDiscardWin && allowMultiWin` 时每个可胡座位都算赢家，放炮者分别支付各自份额。
6. **抢杠**：只抢补杠；被抢杠者包三家，支付 `3 × 底 × 总倍数`；该次补杠不成立、不产生补杠分。
7. **杠分**：明杠 3×底（点杠者）、补杠 1×底×3 家、暗杠 2×底×3 家（均可配）；当场入账；杠上开花/杠上炮按事件倍率加乘；流局默认不退还（可配 `refundGangOnDraw`）。`gangScores` 每项 0 表示该项不计分但事件仍记（payer 金额 0 可省略或记录；实现统一记录实际付款行，金额 0 的 payer 不写）。
8. **流局**：在「摸牌前」判定 `wall.length <= drawWallLeft`（默认 10 = 5 墩；0=摸空）即流局；出牌/响应窗口在流局前已完成；无花猪/查叫；流局可选退杠分（按 `refund` 事件反向每条 `gang`，`reason='drawRefund'`，每条 `gang` 至多一次）。
9. **牌型**：标准型（4 副面子+将）、七对（含豪华七对）、十三幺；`fanTable` 取最大项（同值按固定优先级 `shiSanYao > daSiXi > daSanYuan > qingYaoJiu > ziYiSe > qingQiDui > qingPeng > xiaoSiXi > xiaoSanYuan > hunYaoJiu > hunPeng > haoHuaQiDui > qingYiSe > hunYiSe > qiDui > pengPengHu > jiHu`；全 0 回落 1）；附加倍率相乘。
   - 定义补充：**混一色** = 恰一门数牌花色且至少一张字牌；**清一色** = 恰一门数牌花色且无字牌；**字一色** = 全字牌；**混幺九** = 全为 1/9/字牌且数牌与字牌都有（标准型）；**清幺九** = 全为同一门 1/9；**混碰** = 混一色+碰碰胡；**清碰** = 清一色+碰碰胡；**豪华七对** = 七对中存在至少一个四张同牌（四张计两对；多个四张仍按同一档，不另加档）；**十三幺** = 无副露、13 种幺九字牌各至少 1 张且恰 1 种重复成对。附加倍率可叠加相乘：`selfDraw`（自摸）、`winAfterKong`（杠后补牌自摸）、`robbingKong`（抢杠胡，自动计入）、`shootAfterKong`（杠后补牌弃牌被点炮）、`menQing`（无任何副露，暗杠也算副露）、`duanYaoJiu`（全牌无 1/9/字牌）、`allYaoJiu`（标准型每副面子/将都含 1/9/字牌；七对/十三幺不触发；将必须为 1/9/字牌对子）、`haiDi`（胡牌时 `wall.length <= drawWallLeft`；杠上开花摸最后一张时 `winAfterKong` 与 `haiDi` 同时生效）。
10. **信息边界**：仅本人手牌明文；牌墙/RNG/机器人内部永不出站；已胡者终局亮牌（赢家 `isOut=true` 以复用现有亮牌投影）。
11. **托管/超时/机器人**：共用 tdh 自动决策（`autoTdhAction`：play 能自摸胡则胡，否则弃牌按 `tileType` 升序第一张（字牌排在最后）；claim 能胡则胡否则过；超时 claim 默认过（无强制胡）；`timeoutTdh` 用自动决策推进，不得软锁）；不允许自动吃/碰/杠（人类主动操作）。

### 3.3 `tuidaohu` 规则 JSON 形状

```jsonc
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

- `parseMahjongRules` 对 `preset='tuidaohu'`：只允许 `preset`/`rulesVersion`/`claimWindowMs`/`tdh` 键；
  `tdh` 缺省合并默认；未知键、类型错误、越界一律 `ProtocolError`。`tdh` 只出现在 `tuidaohu` 预设；
  旧预设带 `tdh` ⇒ 未知键拒绝（保持旧解析严格性）。
- rules 快照进 `MahjongRulesConfig.tdh`；会话开局快照为唯一运行时真源。

## 4. 实现设计

### 4.1 协议（`packages/protocol/src/mahjong/`）

- `variant.ts`：`MAHJONG_VARIANTS = ['xzdd','xlch','tdh']`；`DEFAULT_MAHJONG_VARIANT='xzdd'`。
- `tile.ts`：
  - `TileSuit = 0|1|2|3|4`；`MahjongSuit` 保留 `0|1|2`（定缺专用）；`Tile.s: TileSuit`。
  - `MAHJONG_SUIT_NAMES` 保留三花色（四川展示）；新增 `TILE_SUIT_NAMES = ['万','筒','条','风','箭']`、`HONOR_WIND_NAMES=['东','南','西','北']`、`HONOR_DRAGON_NAMES=['中','发','白']`、`tileLabel(t)`。
  - `isTile` 接受 34 牌（s 0..2 r1..9；s=3 r1..4；s=4 r1..3）；新增 `isSichuanTile`；`validate.ts` 对 xzdd/xlch 的视图/结算/记录仍用四川校验（若已有精确断言则更新为按 variant）。
  - `MAHJONG_SICHUAN_TILE_TYPES=27`、`MAHJONG_TILE_TYPES_ALL=34`；`MAHJONG_TILE_TYPES` 保留 27 兼容；
    `tileType(t)`：s<=2 保持 `s*9+r-1`（0..26）；s=3 → `27+r-1`；s=4 → `31+r-1`；`tileFromType` 支持 0..33。
  - `countTiles(tiles, types=27)`、`tilesFromCounts(counts, types=27)`、`encodeMahjongHand(tiles, types=27)`、`decodeMahjongHand(s, expectedCards?, types=27)`：旧调用默认 27 位；`tdh` 用 34 位（前 27 位 + 风 4 + 箭 3）；`countTiles` 遇到 `tileType >= types` 抛错（防字牌落入 27 长度数组产生 `NaN`）。记录写入/读取按 `result.variant` 选长度（34/27）。
  - `sortTiles` 以 `tileType` 升序（字牌排最后）。
- `tdh-rules.ts`（新）：`TdhRulesConfig`、`TdhFanKey`、`DEFAULT_TDH_RULES`（**嵌套 `tdh` 对象默认值**）、`parseTdhRules`、`tdhRulesOf`、`MAHJONG_TDH_FAN_KEYS`、`TdhRulesClientView`。
- `rules.ts`：`MahjongPreset` 加 `'tuidaohu'`；`MahjongRulesConfig` 加可选 `tdh?: TdhRulesConfig`；`DEFAULT_TUIDAOHU_RULES`（**完整 `MahjongRulesConfig` 预设对象**，`DEFAULT_TUIDAOHU_RULES.tdh = DEFAULT_TDH_RULES`）；`parseMahjongRules` 分支；`mahjongRulesPreset` 支持。两个常量命名固定不混用。
- `actions.ts`：`MahjongClaim` 加 `'chi'`；`MahjongAction` 的 `claim` 变体加可选 `tiles?: Tile[]`（吃时选定的两张手牌，服务端重算验证；`claim='chi'` 时协议要求恰 2 张合法牌且与 `tile` 同花色构成顺子）。
- `types.ts`：`MahjongMeldKind` 加 `'chi'`；`MahjongMeldView` 加可选 `claimedTile?: Tile`；`MahjongClaimOption` 加可选 `tiles?: Tile[]`（**chi 选项约定**：`tile` = 被吃的弃牌、`tiles` = 两张手牌；`fan` 省略）；`MahjongSettlementResult/RecordEnvelope.endReason` 联合加 `'win'`（同步 `messages.ts` 的 `game.finished` 类型、`shared/mahjong/session.ts` 的 `MahjongSession.endReason`、`packages/protocol/src/validate.ts` 两处校验、客户端 store 事件类型）；`MahjongScoreEvent` 的 `refund.reason` 加 `'drawRefund'`；`MahjongPlayerView.mahjongRules` 的 `tdh` 走 `mahjongRulesClientView` 条件字段（不另加顶层 `tdhRules` 字段）。
- `client-view.ts`：`MahjongRulesClientView` 加可选 `tdh?: TdhRulesClientView`；`mahjongRulesClientView` 在 `rules.tdh` 存在时输出；`MAHJONG_RULES_CLIENT_KEYS` 保持既有键（tdh 为条件键，客户端守卫判可选）。
- `rule-summary.ts`：新增 `MAHJONG_TDH_RULE_SUMMARY` 静态默认；`buildMahjongRuleSummary(rules, variant)` 对 `tdh` 输出广东推倒胡流程 + 动态倍数/杠分/开关摘要。
- `packages/protocol/src/validate.ts`（注意：不是 `mahjong/validate.ts`）：`endReason` 增加 `'win'`（两处：settlement 校验与 `game.finished` 校验）；`game.finished`、结算、outbound view 的 variant 枚举自动通过 `isMahjongVariant`；`assertTile(v,path,allowHonors=false)`：默认仅四川牌（`isSichuanTile`），`tdh` 路径传 `allowHonors=true`（xzdd/xlch 的动作/视图/结算/`game.finished` 仍拒字牌，避免放宽旧变体校验）；`assertMahjongPlayerView`/`assertMahjongSettlement` 按 variant 传 `allowHonors`；`assertClientMahjongAction` 的 `claim` 白名单加 `chi` 并校验 `tiles`：`chi` 时必填 2 张、合法牌、与同窗口弃牌同花色可成顺子（客户端侧只做形状/边界；服务端按会话权威判定）。**入站动作说明**：`game.play` 载荷不含 variant，动作层的 `discard/concealedGang/addedGang` 只能按 34 牌形状校验（`allowHonors=true`）；旧变体的字牌拦截由服务端会话校验（手牌/弃牌/听牌不可含字牌）与出站视图校验（按 `variant` 的 `allowHonors`）承担，不依赖消息层。
- `config.ts`：`CONFIG_KEYS` 追加 tdh 11 键（`game.mahjong.tdh.*` + `game.levels.mahjong.tdh`）；布尔/倍率/抽水键集同步；`parseConfigValue` 路由 `game.mahjong.tdh.rules` 到 `parseMahjongRules`、`game.levels.mahjong.tdh` 到档位解析；`ClientGameConfig.variants` 加 `tdh?`。

### 4.2 纯规则（`packages/shared/src/mahjong/tdh/`）

文件拆分（纯函数、无 Nest/Redis/UI）：

- `deck.ts`：`createTdhDeck()`（34 类型×4=136）、`dealTdh(random|testWall)` → 4×13 + **84** 墙；`TDH_DEAL_SIZE=13`、`TDH_SEATS=4`、`TDH_WALL_SIZE=136`。会话创建时庄家立即摸第 14 张（不经 `drawTdhTile` 的流局判定）；开局后 `wall.length=83`，`initialHands` 记录发牌后 13 张。
- `hu.ts`：`tdhHuDecompositions(hand, melds)`（34 计数；顺子仅花色 0..2；字牌仅刻子）、`isTdhSevenPairs`、`isTdhThirteenOrphans`、`canTdhHu`。
- `features.ts` / `score.ts`：`tdhHandFeatures`（碰碰胡、七对、豪华七对、混一色、清一色、字一色、混碰、清碰、混幺九、清幺九、小/大三元、小/大四喜、十三幺、门清、断幺九、全带幺）；`scoreTdhHand` 返回 `{ fan, multiplier, items, baseKey }`；`tdhMultipliers` 乘数；`tdhTingTiles/tdhTingResult`（34 张听牌与最大倍数，hint/托管共用）。
- `session.ts`：`createTdhSession(input)`：发牌、`state='play'`、`dealerSeat`、庄家摸第 14 张（`lastDraw`）、`windowId='turn:1'`、`windowSeq=1`；`tdhRulesOf(session)`；`finishTdh` 复用 `finishMahjong`（`endReason='win'|'wallEmpty'`）。
- `claims.ts`：`tdhCheckHu`（含自摸/点炮/抢杠/杠上花/杠上炮/海底上下文）、`tdhCanPeng`、`tdhCanGangFromDiscard`、`tdhChiOptions(hand, tile)`（最多 3 种，按起牌升序）、`tdhClaimCandidates`（按 `allowDiscardWin`/`allowChi`/`allowRobKong`）、`tdhCanRobKong`。
- `meld.ts`（新增 tdh 专用或 shared 通用 `makeChi(hand, tile, fromSeat, used)`）：从手牌移除两张 `used`，返回 `{meld:{kind:'chi', tiles:[...按 tileType 排序], fromSeat, claimedTile: tile}, hand}`；不改变 `makePeng/makeMeldedGang/makeConcealedGang/makeAddedGang`。
- `actions.ts`：`applyTdhAction(session, seat, action, random)` 全套状态机：
  - `discard`：校验当前回合/手牌存在；移除并置 `lastDiscard`；计算候选（胡/杠/碰/吃，按规则开关）；有候选开 `claim` 窗口，否则 `advance`；
  - `concealedGang`/`addedGang`：牌墙是否够补牌（`wall.length > drawWallLeft`）；补杠先查抢杠候选 → `rob` 窗口，无人抢才补杠计分并补牌；暗杠直接计分补牌；
  - `selfDrawHu`：校验后 `markTdhHu`（自摸计分/移牌语义同四川 xzdd：保留 14 张进 `huHistory`+`hu`、`isOut=true`）、`endReason='win'`、终局；
  - `claim`：校验候选/响应；`hu` 仅 `allowDiscardWin` 或 `rob` 允许；`chi` 必须 `allowChi`、仅下家、`tiles` 为其手牌中两张且与弃牌组成顺子（三种之一）、响应记录 `{seat, claim, tiles}`（`MahjongPendingClaims.responses` 类型加可选 `tiles?: Tile[]`）、弃牌按 `claimedTile` 标记；窗口收齐后 `resolveTdhClaims`：
    - 胡优先级：`rob` 窗口 `allowRobKong` 时所有可胡座位；`claim` 窗口仅 `allowDiscardWin` 时可胡；`allowMultiWin=false` 时按「点炮者之后最近座位」取**一个**赢家（其余已提交的 hu 响应忽略，不报错），`true` 时全取（含多抢杠：每个赢家各自按包三家向被抢者收取 `3×底×总倍数`）；
    - 胡牌牌张/杠分归属：抢杠时补杠不成立、**不产生补杠分**（抢杠窗口在 `applyAddedGangNow` 之前打开），被抢者手牌移除该张；点炮/抢杠的弃牌/手牌移除只执行一次，赢家手牌加入胡牌张（自摸保留 14 张），每赢家 `isOut=true`、写 `huHistory`+`hu`、写 `hu` 事件；结算后终局 `endReason='win'`；
    - 杠分支付：无 `hu` 时按优先级取最近座位的杠/碰/吃响应；`chi` 校验方：两 `tiles` 必须在响应者手牌中存在且与弃牌组成顺子（`tdhChiOptions` 之一），从手牌移除这两张、副露 `{kind:'chi', tiles:[...按 tileType 排序], fromSeat, claimedTile: discard}`；碰同理且 `claimedTile` 可省略（`tiles[0]` 即弃牌）；吃/碰后 `currentPlayer=claimer`、`lastDraw=null`、进入 `play`；杠后 `currentPlayer=claimer`、计分并从牌墙补牌；
    - 胡（抢杠/点炮/多响按规则）；抢杠时被抢者包三家；点炮多响各赢家从放炮者收；抢杠/点炮的牌物理归属（赢家加入牌、来源移除一次）；写出 `hu` 事件并终局；
    - 杠 > 碰 > 吃 依次裁决（杠者来源弃牌移除并从手牌移除 3 张成杠、计杠分、补牌；碰/吃成副露、`currentPlayer=claimer`、`lastDraw=null`、进入 `play` 等待弃牌）；
    - 无人响应：`advanceAfterTdhDiscard` → 检查流局/下家摸牌。
  - 摸牌 `drawTdhTile`：若 `wall.length <= drawWallLeft` 直接流局终局；否则取牌、`lastDraw`、`state='play'`、取消 `pendingClaims`；摸后 `wall.length <= drawWallLeft` 时视为已摸完最后可摸牌（此后任何胡牌均满足 `haiDi`；下一次摸牌前流局）；杠/补杠/暗杠要求 `wall.length > drawWallLeft` 才可执行，补牌后同样允许弃牌/胡牌（可叠加 `winAfterKong` 与 `haiDi`）；
  - 流局终局：`finishTdh('wallEmpty')`；`winnerSeats=[]`、`liuju=true`；
  - 吃/碰后玩家需弃牌（无摸牌）：`lastDraw=null`，`discard` 不强制打摸牌（tdh 无此限制）。
  - `timeoutTdh` / `autoTdhAction`：与四川同入口；play：能自摸则胡，否则弃牌（优先选孤张/边张/字牌：实现简单确定性排序 `tileType` 升序取首张，保证不软锁）；claim：能胡（合法）则胡，否则过（不自动吃碰杠）。
- `settle.ts`：`settleTdh(session)`：
  - 取 `scoreEvents`；若流局且 `refundGangOnDraw`：对每个 `gang` 事件生成反向 `refund`（`reason='drawRefund'`，`toSeats=原付款人`，跳过已退款/已转移的 ref，避免重复；tdh 无 transfer）；
  - 计算净额、零和断言；`fanDetails` 来自 `hu` 事件（`fan=牌型倍数`、`multiplier=总倍数`、`items`）；
  - `revealedHands` = 胡过座位手牌 + `huTile=lastHuOf.tile`；`meldsBySeat`；`lackSuits=[null×4]`；`burn=[]`、`chajiao=[]`、`huazhuSeats=[]`、`liuke` 等；`liuju=winnerSeats.length===0`；`endReason = session.endReason ?? 'win'`；`rulesPreset='tuidaohu'`；`variant='tdh'`。
- `index.ts` 导出；`packages/shared/src/index.ts` 已在 `mahjong` 导出中按需补导出。

### 4.3 分派点（shared）

- `session.ts`：`createMahjongSession` → `variant==='tdh'` 调 `createTdhSession`；`finishMahjong` 对 tdh 的 `endReason` 兜底为 `'win'`；`huHistoryOf/isHued` 通用不变。
- `actions.ts`/`claims.ts`/`ting.ts`/`settle.ts`：入口第一行 `if (variantOf(session)==='tdh') return tdhXxx(...)`，四川分支一字不动。
  - `checkHu` 被 view/claims 调用；`claimCandidates`、`isForcedHu` 对 tdh 走 tdh；`tingTiles/tingResult/isTing` 形参 `lackSuit` 放宽为 `MahjongSuit | null`，按 `rules.tdh` 存在分派 tdh（否则沿用四川实现）。
- `createMahjongSession` 的 `dealMahjong` 对 tdh 用 136 发牌并把 `initialHands` 记录 13 张。

### 4.4 game-service

- `runtime.ts`：`create` 按 `input.variant==='tdh'` 用 `parseMahjongRules(input.rules)`（返回含 `tdh` 的规则），传给 `createMahjongSession`；`windowDuration` 对 tdh：exchange/lack 不会出现，claim 用 `rules.claimWindowMs`，play 用回合时长。
- `view.ts`：对 tdh 分支：
  - `lackSuits` 全 null；`mustDiscardSuit` undefined；`exchangeResult` 不发；
  - `tingSeats`/`tingTiles` 用 `tdhTingResult`；
  - `claimsForMe`：claim/rob 窗口按 `tdhCheckHu/tdhCanPeng/tdhCanGangFromDiscard/tdhChiOptions` 出选项（chi 每方案一个 option，带 `tiles`；`opt.tile` = 弃牌；`claim='pass'` 始终给出）；play 阶段出 `selfDrawHu` + 暗杠（手牌 4 张同牌）/补杠（有碰且手牌有第 4 张）候选；`fan` 填 `score.fan`（=牌型倍数）；
  - `huInfos`/`revealedHands`/`isOut` 沿用通用；
  - `mahjongRules = mahjongRulesClientView(rules)`（含 `tdh`），客户端据此渲染动态文案。
- `record.ts`：`encodeMahjongHand(hand, variant)`（tdh 34 位）；`lackSuit:null`；`resultSummary` 取 `settleMahjong`；其余字段通用。
- `game.service.ts`：`loadSession` 归一已有（`variant` 可在）；`startGame` variant 枚举自动扩展；无额外分支。

### 4.5 room-service / config-service / user-service / admin

- **config-service 迁移** `1799200000000-MahjongTdhConfig.ts`（当前 config-service 最大迁移 `1799100000000`）：种子 11 键
  - `game.mahjong.tdh.enabled=false`、`free/gold/friend/freeBot/goldBot=false`、`entryMultiplier=10`、`rakePercent=0`、`sbrGoldEnabled=false`、`game.mahjong.tdh.rules=DEFAULT_TUIDAOHU_RULES`、`game.levels.mahjong.tdh=MAHJONG_DEFAULT_LEVELS`；`INSERT IGNORE` 幂等；down 删 11 键；version = max(globalMax,1)。
- **client-config.controller.ts**：移除本地重复 `type MahjongVariant = 'xzdd'|'xlch'`（导入 protocol 的 `MahjongVariant`/`MAHJONG_VARIANTS`）；`readMahjongVariant` 对 `xzdd` 缺键回落顶层；`xlch`/`tdh` 必须显式完整字段（`enabled===true` + 非空档位）才可玩（`resolveMahjongVariantConfig` 已对非 xzdd 同分支）；`tdh.enabled` 缺省 false；`entryMultiplier`：`xzdd` 读顶层 xzdd 值；`xlch` 保持既有「读自己键、缺键回落 xzdd→10」；`tdh` 读自己键、缺键/坏值回落 **10**（不回退 xzdd）；`variants` 循环构造三变体（当前只读两变体的 `xzddVariant/xlchVariant` 与 `variants:{...}` 同步）；`readMahjongRules` 按 variant 解析（`parseMahjongRules` 已支持 `tuidaohu`）。测试夹具：`client-config.test.ts` 的 `variants` 精确对象/键列表（`['xzdd','xlch']`→含 tdh）、缺键 fail-safe、顶层 23 键断言、`games.mahjong` 精确 `toEqual` 全部同步；`helpers/config-probe.ts` 与 `platform-config.service.test.ts` 的 `SEED` 11 键、`admin.controller.test`/`config.test` 的 126→137、`platform-config.service.test` 的 125→136 同步。
- **room-service**：
  - `ConfigCacheService`：`mahjongVariantEnabled` 缺键仅 xzdd true（xlch/tdh false）；`mahjongRules(v)` 通用；`mahjongSbrGoldEnabled(v)` 对 tdh 恒 false（规则无 sbr，键存在也无效）；`entryMultiplier`：`xzdd` 缺键 10；`xlch` 保持缺键回落 xzdd→10；`tdh` 缺键/坏值回落 **10**（不回退 xzdd）；`mahjongVariantPlayable` 通用。
  - `match.service.ts`：6 段队列键从「仅 xlch」改为「**任意非默认变体**（`variant && variant !== 'xzdd'`）」，解析 6 段正则接受 `xlch|tdh` 并返回对应 variant；`match:meta` 写 variant 从「仅 xlch」改为非默认变体；读 meta 从「仅识别 xlch」改为识别任意 `isMahjongVariant` 且仅麻将票；指标 `variant` 标签从「仅 xlch」改为 `variant && variant !== 'xzdd' ? variant : ''`（有界枚举 xlch/tdh/空）；`otherModes`/`probe`/日志/换队全部带 variant（沿既有接线自动）。
  - `message.router.ts` / `rooms.controller.ts` / `rooms.service.ts` / `rooms.start.ts`：关闸错误文案与指标 reason 按变体映射（统一 helper：`xzdd`→`血战到底暂未开放`/`xzdd_off`；`xlch`→`血流成河暂未开放`/`xlch_off`；`tdh`→`广东推倒胡暂未开放`/`tdh_off`；`StartRoomOutcome` 联合加 `'tdh_off'`）；`message.router.ts` 的 `addToQueue` 维度写入从 `matchVariant === 'xlch'` 改为非默认变体；`rooms.start` 读取 rules 后：tdh 不做 `huazhuMode==='burn48' && !sbrGoldEnabled` 闸（因无 sbr），仅非 tdh 执行；`fillBots`/`entryMultiplier`/`settle` 已按 variant 通用。
  - `settle.service.ts`：`computeMahjongSettlement` 逐笔截断对 `refund/chajiao/huazhu/hu/gang` 通用；tdh 新增 `drawRefund` 走 `refund` 分支即可（确认 `settleVariantOf` 返回 MahjongVariant 通用）；不回滚旧行为。
- **user-service**：
  - 迁移 `1799300000000-MahjongTdhHandWidth.ts`（当前最大 `1799200000000-Ddz2pRecords`，不得撞号）：`ALTER TABLE game_record_players_mahjong MODIFY hand varchar(34) NOT NULL, MODIFY final_hand varchar(34) NULL`；down 改回 27（截断风险由 down 注释说明）。
  - `record.rpc.controller.ts`：`invalidMahjongReason` 变体校验改用 `isMahjongVariant`/`MAHJONG_VARIANTS`（不再手写两值）；手牌长度按 variant（tdh=34，其余=27；`result.variant ?? req.variant ?? 'xzdd'` 同记录真源）；`persistMahjong` 存 tdh 手牌串（长度由列承接）与 `variant` 原样；`huHistory` 镜像通用。
  - `records.service.ts`：`isMahjongVariant` 已通用；历史 DTO 返回 `variant='tdh'`；无其他分支（确认）。
- **admin/app.js**：
  - 麻将组显示名改为「麻将」（index.html 组标题、`CONFIG_IA` 组名、`verify-admin-static.mjs` 对应断言同步；旧单麻将域 `name:'四川麻将'` 已移除的断言保留语义）；`CONFIG_IA` 麻将组下加 `mahjong-tdh` 域（headerKey `game.mahjong.tdh.enabled`），三页签（玩法规则：`game.levels.mahjong.tdh`,`game.mahjong.tdh.rules`；场次开关 5 键；金币场经济 3 键）。
  - `CONFIG_NOTES` 加 11 条（含 tdh 规则说明：JSON 编辑，preset=tuidaohu 与 `tdh` 轻开关）；`GAME_SWITCH_DEFAULTS` 加 tdh.enabled=false；`CFG_NAV`/index.html 加第三个叶子 `nav-cfg-mahjong-tdh-btn`/计数 id；`CONFIG_CONTROLS` 加 9 个简单键（enabled/free/gold/friend/freeBot/goldBot/entryMultiplier/rakePercent/sbrGoldEnabled）；`STRUCT_KEYS`/`STRUCT_META` 加 `game.levels.mahjong.tdh`（复用 levels editor）与 `game.mahjong.tdh.rules`（加入 STRUCT_KEYS 以满足 verify 的「active = simple ∪ struct」精确集，但在 `buildKeyCard` 中优先路由到 `buildJsonRow` 以 JSON 原值编辑；`buildStructCard` 的 levels 分支补 tdh 键）。
  - `scripts/verify-admin-static.mjs` 同步：CONFIG_KEYS 126→137、active 110→121、IA 121、CONFIG_NOTES 121、CONFIG_CONTROLS 101→110（simple 合计）、STRUCT_KEYS 9→11、`BOOL_KEYS.length` 53→60（+7 布尔）、`numberKeys.length`/`NUMBER_SUFFIX` 46→48（+2 数值）、ID/组名/域/默认值断言；`mjMasterNote.includes('两变体')` 改为匹配新文案（「三变体」/「麻将组」）；`admin-config-tabs-probe.mjs` 的旧测试（`tabs().length===6` 等）只针对 ddz/pdk 与旧两变体叶——新增 `nav-cfg-mahjong-tdh-btn` 的静态存在断言与（可选）隐藏态断言，旧两变体断言保留；`admin-mahjong-rules-form-probe.mjs` 的旧夹具无需新增 tdh 键（规则表单仍只覆盖 chengdu/sbr schema 门禁，不改 `MAHJONG_RULES_FORM`）；`admin/app.js` 展示名 `'四川麻将'`（组名/风控/财务标签 :2119/:4149/:5711 等）与 `index.html` 的组名/选项（:99/:374/:703）同步为「麻将」或「麻将（四风/推倒胡）」并在 verify/probe 中改对应文案断言。
- **客户端**：
  - `gameModes.ts`：加 `tdh` 卡片（name `广东推倒胡`，tagline `碰杠自摸，倍数封顶清晰`，description=`MAHJONG_TDH_RULE_SUMMARY`）。
  - `stores/game.ts`：`gamePlayable('mahjong')` 加入 `isMahjongVariantPlayable(s.games,'tdh',...)`（否则 tdh 单独开启时麻将玩法不可玩）；`resolveMahjongVariantConfig` 对非 xzdd 同样要求 `enabled===true` + 非空 `baseScoreLevels`（tdh 天然走同分支）；`mahjongRulesByVariant` getter 补 tdh（通用从 `mahjongVariantRules` 取）；`variantEnabled` 非 xzdd 已返回 `v?.enabled===true` 通用；其余遍历 `MAHJONG_VARIANTS` 自动。
  - `pages/game/game.vue`：`variantField()` 从 `activeVariant === 'xlch'` 改为 `activeVariant !== 'xzdd'`；`resolveJoinVariant` 返回类型改为 `MahjongVariant | undefined`（xzdd 省略键、非默认变体带键），手输房号刷新条件同步 `store.activeVariant !== 'xzdd'`；`roomVariantLabel` 按复合键查卡片名自动支持三卡。
  - `composables/useGameSession.ts`：`joinMatchedRoom` 的 variant 门控从 `variant === 'xlch'` 改为 `variant !== undefined && variant !== 'xzdd'`；`room.matched`/`room.state_update` 回写已是通用 variant。
  - `useClientConfig.ts`：`normalizeClientConfig` 已按 `MAHJONG_VARIANTS` 循环，tdh 自动进入；`isMahjongRulesView` 保持旧字段守卫并允许可选 `tdh` 对象；`refreshMahjongRules` 非默认变体读 `variants[variant]` 已通用；`repairActiveVariant` 自动从 3 变体选（保持 xzdd 兜底）。
  - `net/rest.ts`/`pages/lobby/lobby.vue`：卡片渲染 `modeKeyOf` 通用（三卡自动）；规则弹层 `buildMahjongRuleSummary(rules, variant)` 通用（需处理 tdh `rules.tdh` 与静态 summary）；`useGameSession` `variantField` 与非默认变体一致。
  - `components/table/mahjong/MahjongTile.vue`：`s>=3` 用文字牌面（`tileLabel`）样式渲染，`src` 仅对 s<=2 拼图片；牌背不变；`label` 改用 `tileLabel`。
  - `MahjongBoard.vue`：`tileType` 自动支持 0..33；`sortTiles` 自动；所有 `MAHJONG_SUIT_NAMES[t.s]` 展示（`tileLabelOf`（:1037 与 :1563 两处）、`handHintAffected`、`mustDiscardSuit` 仅四川可保留映射）对字牌改用 `tileLabel(t)`；`isLackFirst`/`lack` 逻辑用 `lackSuits` null 安全；`claimsSignature` 含 `opt.claim + opt.tile + opt.tiles`（chi 多方案不误复位）；`onTrayClaim` 透传 `tiles`（chi）；清类 `claimsForMe` 的 chi 选项同时带 `tile`（弃牌）与 `tiles`（手牌），`filteredClaims` 按 `o.tile` 过滤保持通用；`statusText` ended 对 tdh 显示 `胡牌`/`流局`；`drawOnly`/`huedXlch` 保持只对 xlch；规则摘要按 variant 通用（compact 对 tdh 走 tdh 分支）。
  - `MahjongDecisionTray.vue`：`claimLabel` 支持 `chi`（`吃`，并用 `opt.tiles` 展示选牌；`opt.tile` 为弃牌）；按钮渲染多 chi 选项；样式类加 `chi`。
  - `MahjongMeld.vue`：`kind='chi'` 按 `mj-meld--peng`（3 张平铺）渲染与 pop 动画兼容。
  - `game/mahjong-keys.ts`：`parseMeldKey` 的 kind 白名单加 `'chi'`；`meldKey` 支持 chi（首张牌/claimedTile 的 tileType 编码一致）。
  - `MahjongPlayActions.vue`/`MahjongSeatCallout.vue`：牌名用 `tileLabel` 兼容字牌（`gangLabel`、`胡 X` 文案）。
  - `MahjongSettlement.vue`：`isTdh` 分支：标题/规则摘要 `广东推倒胡`；`endText`: `win`→`胡牌`、`wallEmpty`→`流局（黄庄）`；事件行 `drawRefund`→`流局退杠`；番型列用 `items`（`fan`/`multiplier` 展示兼容）；赔付文案 `fan`/`multiplier`；`fanEmoji` 兼容 tdh 名称；`isXlch` 分支保持 xlch 专属。
  - `pages/history/history.vue`：`MAHJONG_VARIANT_LABEL` 加 `tdh: '广东推倒胡'`；筛选/卡片通用。
  - `game/mahjong-keys.ts`：`tileType` 合法范围扩到 `0..33`（旧 0..26 仍合法；非法测试同步）；`kind` 白名单加 `'chi'`（若解析副露 key）。
  - `game/mahjong-claims.ts`：`hiddenIndices` 用 `meld.claimedTile ?? meld.tiles[0]` 归类（吃牌不误删同型弃牌）；`claimSource` 找 `opt.tile` 通用。
  - 客户端测试夹具同步：`GAME_MODES` 三卡/键列表/卡数量、`MAHJONG_VARIANTS` 循环、exact variants 对象（`game-store-variant`/`game-page-variant`/`lobby-modes` 等）按三变体更新；新增 tdh 用例。
  - 测试：新增 tdh 客户端用例（卡片/门控/规则摘要/字牌渲染/chi tray/结算文案/历史标签）；更新因 `MAHJONG_VARIANTS` 扩展而变化的精确断言（如 `MAHJONG_VARIANTS` 循环用例、变体数组等于 `['xzdd','xlch']` 的断言、`GAME_MODES` 长度、lobby 卡数量等）。

### 4.6 conformance

- `tools/conformance/src/lib/mahjong-driver.ts`：`startMahjongRoom` 的 `variant` 类型从 `'xlch'` 扩为 `MahjongVariant`；`:58/:73/:88` 的「仅 xlch 发键」改为「非 xzdd 发键」；`:348` 重连 join 对 `room.variant !== 'xzdd'`（含 tdh）带 variant；驱动出牌策略对 tdh 跳过缺门/摸牌规则（直接用 `hand[0]`），自动走 `game.play` 合法动作（`room.variant==='tdh'` 分支）；补 tdh 断言辅助与 driver 单测。
- 新增 `slice-40-mahjong-tdh`（当前最大 slice-39；实现前再核对）。本地仅编译/纯函数单测；真栈 CI 轮按需要跑（本机无 Docker 时记录未跑原因）。
- 既有 slice-36/38/39：`slice-38-mahjong-xlch.ts:99` 的 `MAHJONG_VARIANTS=['xzdd','xlch']` 用于生成 22 键快照/还原清单（新增 3 变体会 33 键）——**改为只快照/还原本片涉及的 xzdd/xlch 键集合**（或显式三变体），按 137 键总数同步；slice-36/39 的 126→137、`MAHJONG_VARIANTS` 枚举与 config 快照键集、slice-39 `VARIANTS` 两变体循环等同步最小更新，不改变业务断言；`tools/conformance/test/slice-39...test.ts` 的 `['xzdd','xlch']` 循环按更新后集合同步。

## 5. 测试判据

| 层 | 判据 |
|---|---|
| protocol | `MAHJONG_VARIANTS` 三值/parse；34 牌 `isTile`/`tileType`/`tileFromType`/计数/34 位编解码往返；旧 27 位编解码与协议测试全绿；`parseMahjongRules({preset:'tuidaohu'})` 默认值与严格拒绝（未知键/越界/类型/旧预设带 tdh）；`endReason='win'` 出站校验；chi 动作校验；client-view tdh 条件键 |
| shared | 136 牌堆/发牌张数；胡牌真值表：标准型含字牌、字牌不能顺子、七对/豪华七对/十三幺、各番型命中与最大倍数；事件倍率相乘；自摸/点炮/抢杠包三家/一炮多响支付与零和；杠分三类；流局（drawWallLeft、退杠开关）；吃/碰/杠/抢杠流程与牌物理归属；`autoTdhAction` 不软锁；settle 事件账与零和；`createMahjongSession/applyMahjongAction/settleMahjong` 分派；**xzdd/xlch 既有测试全绿** |
| game-service | tdh 视图 `variant/lackSuits/mahjongRules.tdh/claimsForMe(chi/胡/杠/碰)/ting/lastDrawTile` 投影；record 34 位手牌与 variant；`game.start` variant 透传 |
| config-service | 新迁移 up/down 键集与默认值（11 键；`1799200000000` 不撞号）；`/api/config` `variants.tdh` 对称形状与缺键 fail-safe；admin 静态闸 + rules form 门禁；`client-config`/`platform-config`/`admin.controller`/`config.test` 精确计数与夹具按 137 键/三变体更新 |
| room-service | 6 段队列 tdh 与 5 段 xzdd 并存、解析（正则接受 xlch|tdh）；meta variant 写入/读回/坏值；tdh 关闸错误文案/指标 reason（`tdh_off`）；开局 rules 读取与 tdh 不触发 sbr 闸；阵容/门槛/机器人水位按 variant；`config-cache.stub` 默认只 xzdd 可玩 |
| user-service | 手牌列 34 位迁移 up/down（`1799300000000` 不撞 `1799200000000`）；`invalidMahjongReason` 接受 tdh+34 位、拒 27 位 tdh、拒非法 variant；记录写入/读取 variant='tdh' |
| client | 三张麻将卡与 tdh 门控（`gamePlayable` 三变体/`variantField` 非默认变体/`resolveJoinVariant` 类型）；规则摘要；字牌渲染；chi tray 提交与显示；`MahjongMeld` chi；`claimsSignature`/`claimedTile` 弃牌隐藏；结算 `win/流局` 文案；历史标签；门槛/档位；既有 xzdd/xlch 客户端测试全绿 |
| 机械闸 | config 137 键、admin 计数、RoomInfo/meta/队列键/指标标签、doc-sync、source-boundary/animations 等全绿 |
| 全量 | `pnpm -C packages/protocol test`、`pnpm -C packages/shared test`、`pnpm -C packages/game-service test`、`pnpm -C packages/room-service test`、`pnpm -C packages/config-service test`、`pnpm -C packages/user-service test`、`pnpm -C apps/client test`、`pnpm -C apps/client run lint`、`pnpm verify:admin`、`pnpm verify:admin-mahjong-rules`；`pnpm test`/`pnpm lint` |

## 6. 错误处理与边界

- **非法/旧数据**：缺变体 ⇒ xzdd；旧会话无 tdh 规则不会进入 tdh 分支；旧记录 27 位按 xzdd 解码；tdh 记录必须 34 位，否则 `invalidMahjongReason` 拒绝并告警（fail-closed）。
- **关闸**：`game.mahjong.tdh.enabled=false`（默认）⇒ 新匹配/建房/入座 12012「广东推倒胡暂未开放」；存量票按既有 30s 窗口 12007；开局最后防线 fatal 取消 + `system_warning(10007)`（reason `tdh_off`），不进入 5 次重试；进行中的局打完。
- **规则边界**：`allowDiscardWin=false` 时弃牌窗口不产生胡候选且 `claim(hu)` 抛 `ProtocolError`；`allowMultiWin=false` 时点炮只取最近座位；`allowChi=false` 时 `claim(chi)` 拒绝；吃牌 `tiles` 非手牌/非顺子/非下家一律拒绝；牌墙不足（`wall.length <= drawWallLeft`）不能杠/补杠/暗杠，摸牌即流局；抢杠只针对补杠，暗杠/明杠不可抢；`allowRobKong=false` 时补杠直接成立。
- **回滚**：默认关；先关 tdh 闸再清理 tdh 6 段队列键（`match:queue:*:mahjong:tdh:*`）再回滚镜像（旧扫描器不认 tdh 6 段键）。
- **超时/托管**：tdh 自动决策必须能推进（自摸/弃牌/响应过），不产生非法动作软锁。
- **资金**：tdh 事件账零和；`room-service` 逐笔截断走既有 `computeMahjongSettlement`，不新增资金路径；`sbrGoldEnabled` 对 tdh 不生效（无 SBR）。
- **吃牌与弃牌隐藏**：`chi` 副露以 `claimedTile` 标记来源弃牌，`mahjong-claims.hiddenIndices` 优先用它归类；`claimSource`/`filteredClaims` 仍以 `opt.tile`（被吃弃牌）为准。
- **类型/记录边界**：`endReason='win'` 与 `refund.reason='drawRefund'` 需同步所有字面量联合（protocol 两处 validate + messages + types、shared session/actions/settle、client store）；旧记录 27 位、新 tdh 记录 34 位解码按 variant 分支，错位即 `ProtocolError`/拒收。
- **多进程/回滚**：tdh 6 段队列键与 xlch 同构，但正则必须显式枚举 `xlch|tdh`（不是任意串）；`match:meta` 读侧只对 `isMahjongVariant` 且麻将票设置，非麻将脏字段丢弃；`mahjongSbrGoldEnabled('tdh')` 恒 false。

## 7. 风险与对策

| 风险 | 对策 |
|---|---|
| 改 27 位手牌编码/计数导致旧记录/旧玩法回归 | D2：默认参数 27 位不变；tdh 显式 34 位；旧测试全绿 + 34 位往返测试；记录读取按 variant |
| `Tile.s` 扩展让旧校验宽松/客户端越界 | `isSichuanTile` 用于旧变体出站校验；`tileLabel`/字牌渲染分支；客户端 `tileType` 范围显式测试 |
| 四川引擎被 tdh 分支误入 | 所有入口统一 `variantOf(session)==='tdh'` 分派；tdh 测试用真实 session；xzdd/xlch 全量回归 |
| `MahjongRulesConfig` 可选 `tdh` 破坏旧解析/表单门禁 | 旧预设白名单不含 `tdh`；规则表单 gate 仅验 chengdu 默认；新增 parse 严格测试 |
| 6 段队列/指标/meta 硬编码只有 xlch | D15 清单一并通用化；match/rooms 测试补 tdh 正反例 |
| 客户端多张卡/门控/吃 tray 漏读点 | 按 §4.5 逐文件清单改；三卡客户端测试；结算/历史真值表 |
| 机械闸（config 137 键、admin 计数、doc-sync）不同提交 | 每切片同步更新闸与断言；`verify:admin`、doc-sync 纳入回归 |
| 吃牌与多响状态机边界 | D10 优先级 + 明确测试矩阵（无响应/单一响应/多响应/优先级/非法提交） |
| 流局/杠分退款重复 | 结算只从 `scoreEvents` 追加一次 `refund`，按 ref 去重；零和断言 |

## 8. 涉及文件（预估）

- 文档：`docs/games/guangdong-tuidaohu.md`、`docs/games/mahjong.md`（变体索引）、本 spec、后续 plan。
- protocol：`mahjong/{variant,tile,tdh-rules,rules,actions,types,client-view,rule-summary,index}.ts`、`config.ts`、`validate.ts`、`messages.ts`、`views.ts`（如有 endReason 类型别名）及测试。
- shared：`mahjong/{session,actions,claims,ting,settle,doc-sync.test}.ts`、`mahjong/tdh/*`、`index.ts` 及测试。
- game-service：`games/mahjong/{runtime,view,record}.ts`、`game/game.service.ts`（如有类型）及测试。
- room-service：`config/config-cache.service.ts`、`match/match.service.ts`、`gateway/message.router.ts`、`gateway/ws.gateway.ts`（如 variant 文案）、`rooms/{rooms.service,rooms.start,rooms.controller,rooms.dto}.ts`、`metrics/room.metrics.ts` 及测试/桩。
- config-service：`migrations/1799200000000-MahjongTdhConfig.ts`、`config/client-config.controller.ts` 及测试。
- user-service：`migrations/1799300000000-MahjongTdhHandWidth.ts`、`rpc/record.rpc.controller.ts`、`records/records.service.ts` 及测试。
- admin/scripts：`admin/app.js`、`admin/index.html`、`scripts/verify-admin-static.mjs`、`scripts/admin-config-tabs-probe.mjs` 等测试脚本。
- client：`gameModes.ts`、`stores/game.ts`、`composables/{useClientConfig,useGameSession}.ts`、`pages/{lobby/lobby,game/game,history/history,table/table}.vue`、`components/table/mahjong/*`、`components/MahjongSettlement.vue`、`game/mahjong-{claims,keys}.ts`、`net/rest.ts` 及测试。
- conformance：`lib/mahjong-driver.ts`、新 slice、`run.ts`。

## 9. 审查记录

### 9.1 第 1 轮：设计 spec 对抗审查（2026-12-17，独立 reviewer）

| 级别 | 发现 | 处置 |
|---|---|---|
| 阻断-1 | 客户端 `game.vue:148` `variantField`、`resolveJoinVariant`、`useGameSession.ts:220` 只对 `xlch` 带 variant，tdh 匹配/入座会丢变体 | §4.5 客户端清单改为「非 `xzdd` 变体均携带/解析」；`resolveJoinVariant` 返回 `MahjongVariant \| undefined` |
| 阻断-2 | `endReason='win'` 遗漏 `messages.ts:97`、`shared/mahjong/session.ts:97`、`validate.ts:944` 等字面量联合 | §4.1 `types.ts` 条目显式列出 messages/session/validate/store 同步点 |
| 阻断-3 | 副露 `chi` 全链缺失：`MahjongMeldKind`、`makeChi`、`mahjong-keys`、`MahjongMeld.vue` | §4.1 增加 `MahjongMeldKind='chi'`/`claimedTile?`；§4.2 增加 `makeChi`；§4.5 客户端补 `mahjong-keys`/`MahjongMeld` |
| 阻断-4 | `client-config.controller.ts:251-263` 的 `entryMultiplier` 仅对 xlch 读自己键，tdh 会误用 xzdd 倍率；variants 仅构造两变体 | §4.5 config-service 明确 `xzdd`/`xlch`/`tdh` 分支（tdh 缺键/坏值回落 10，不回退 xzdd）与三变体构造 |
| 阻断-5 | `match.service.ts:536` 读 `match:meta` 只认 `raw.variant==='xlch'`，tdh 读回归一 xzdd | §4.5 room-service 明确读侧识别任意 `isMahjongVariant` 且仅麻将票 |
| 高-1 | 牌墙数/流局/海底/杠补牌时机自相矛盾；`fanTable` 同值优先级、豪七/十三幺/门清/混幺九等定义缺失；倍率叠加矩阵缺失；多响/抢杠付款与牌归属未定 | §3.2 第 7–11 条与 §4.2 补全：发牌 84 墙+庄家首摸=83；摸牌前流局判定、摸后 `<=drawWallLeft` 为海底、杠需 `wall.length>drawWallLeft`；固定优先级与各番定义；倍率乘积矩阵；多抢杠各赢家包三家；`allowMultiWin=false` 非最近 hu 响应忽略不报错；多响牌归属（赢家各加入副本、来源移除一次） |
| 高-2 | admin/verify 计数与文案断言清单不全（`BOOL_KEYS` 53→60、`numberKeys` 46→48、`mjMasterNote '两变体'`、组名「四川麻将」四处、探针、SEED 125→136、admin.controller 126 等） | §4.5 admin 与 config-service 条目补齐逐条断言/文案清单 |
| 高-3 | 客户端 `MahjongBoard.vue:1036-1037/1563` 拼牌名用 `MAHJONG_SUIT_NAMES`；`claimsSignature` 不含 chi `tiles`；chi option 的 `tile` 语义未定义 | §4.1 定义 chi option `tile=弃牌`/`tiles=手牌`；§4.5 补 `tileLabelOf` 两处、`claimsSignature` 含 tiles、`filteredClaims` 依赖 opt.tile |
| 高-4 | conformance driver 类型/门控仅 `xlch`；slice-38 的 22 键清单扩三变体会变 33 键 | §4.6 补 driver 类型/发键/重连、slice-38 键集策略、slice-39 测试同步 |
| 高-5 | 规则/文档的 `DEFAULT_TDH_RULES` 与 `DEFAULT_TUIDAOHU_RULES` 命名分裂；`validate.ts` 路径误写 `mahjong/validate.ts` | §4.1 定义两常量分层（嵌套 tdh 默认 vs 完整 preset）；路径更正为 `packages/protocol/src/validate.ts` |
| 低-1 | chi 副露需 `makeChi` 与 `fromSeat`/牌序约定；客户端 meld key 解析支持 chi | §4.2/§4.5 已补；规则文档将写明排序与 `claimedTile` |
| 低-2 | 流局退杠与海底/杠上开花同时生效边界 | §3.2 明确 `haiDi` + `winAfterKong` 可叠加、`drawRefund` 每条 gang 至多一次 |
| 低-3 | 抢杠多响付款方式未定 | §3.2/§4.2 明确 `allowMultiWin=true` 时每个赢家各自向被抢者包三家收取；`false` 时取最近一个 |

**结论**：所有阻断/高优先级项已处置或登记；修订后进入实现计划与计划对抗审查。

### 9.2 代码审查记录（2026-12-17，独立 reviewer，范围 e31fb85..HEAD）

| 级别 | 发现 | 处置 |
|---|---|---|
| Critical | 无 | — |
| Important-1 | `parseMahjongRules` 对 `tuidaohu` 未执行 4 键白名单（与 spec §3.3 冲突） | 恢复严格 4 键白名单；新增 `parseMahjongRulesSnapshot` 供 game-service 读已解析快照；配置种子改存 `DEFAULT_TUIDAOHU_RULES_INPUT` 规范 4 键 JSON；补单测 |
| Important-2 | 吃/碰后（无 `lastDraw`）仍可 `concealedGang`/`addedGang` 并白拿补牌/杠分 | `actions.ts` 两个杠分支要求 `lastDraw?.seat === seat`；`view.ts` 杠候选同样以 `lastDraw` 为闸；补 shared 回归 |
| Important-3 | conformance slice-39 仍硬编码 126 键断言 | 改为 137 并同步注释/run.ts 文案 |
| Important-4 | 缺 slice-40 与注册 | 新增 `slice-40-mahjong-tdh`（配置快照开启 tdh→匹配/开局视图断言→驱动整局→结算零和→配置还原）并注册 `run.ts`/package.json |
| Minor-1 | `mahjongSbrGoldEnabled('tdh')` 未显式恒 false | 函数首行 `if (v === 'tdh') return false;` |
| Minor-2 | 入站动作层对旧变体放宽字牌校验 | 记录为协议层权衡：会话/出站按 variant 严格拒绝，见 §4.1 说明 |
| Minor-3 | 结算摘要重复「广东推倒胡」 | `rulesSummary` 跳过 `rulesPreset='tuidaohu'` 的重复 push |
| Minor-4 | tdh 卡片 tagline 与 spec 不一致 | 改为「碰杠自摸，倍数封顶清晰」 |
| Minor-5 | `rules.ts` 重复 JSDoc | 已删除重复块 |
| Minor-6 | match/metrics 注释仍写仅 xlch | 留作注释整理（不影响行为） |

**验证基线说明**：`packages/user-service` 全量中 `auth.controller.test.ts`/`auth.service.test.ts` 因本机 `bcrypt_lib.node` 原生绑定缺失失败（与本次改动无关，改动相关用例全绿）；`apps/client` 全量中 `test/app-endpoint.test.ts` 为既有环境性失败（未改动 `scripts/build-app.mjs`），其余 150 文件 2139 用例全绿。
