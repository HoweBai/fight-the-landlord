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
| **D2** | 牌表示 | `Tile.s: 0|1|2|3|4`（万/筒/条/风/箭）；风 `r=1..4` 东南西北，箭 `r=1..3` 中发白；`tileType` 0..26 保持四川编码，27..33 为字牌；`MAHJONG_SICHUAN_TILE_TYPES=27` 不变，新增 `MAHJONG_TILE_TYPES_ALL=34`；`encodeMahjongHand/decodeMahjongHand/countTiles` 增加可选变体/长度参数（默认 27，旧调用零变化）；`isSichuanTile` 供旧变体严格校验 | 方案 A 最大回归点：绝不改 27 位旧记录格式 |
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
7. **杠分**：明杠 3×底（点杠者）、补杠 1×底×3 家、暗杠 2×底×3 家（均可配）；当场入账；杠上开花/杠上炮按事件倍率加乘；流局默认不退还（可配 `refundGangOnDraw`）。
8. **流局**：牌墙剩余 `<= drawWallLeft`（默认 10）时流局；无花猪/查叫；流局可选退杠分。
9. **牌型**：标准型（4 副面子+将）、七对（含豪华七对）、十三幺；`fanTable` 取最大项；附加倍率相乘。
10. **信息边界**：仅本人手牌明文；牌墙/RNG/机器人内部永不出站；已胡者终局亮牌。
11. **托管/超时/机器人**：共用 tdh 自动决策（能自摸胡则胡；否则打最小合法牌；响应窗口能胡则胡，否则过）。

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
  - `countTiles(tiles, types=27)`、`tilesFromCounts(counts, types=27)`、`encodeMahjongHand(tiles, variantOrTypes='sichuan')`、`decodeMahjongHand(s, expectedCards?, variantOrTypes='sichuan')`：旧调用默认 27 位；`tdh` 用 34 位（前 27 位 + 风 4 + 箭 3）。记录写入/读取按 `result.variant` 选长度。
  - `sortTiles` 以 `tileType` 升序（字牌排最后）。
- `tdh-rules.ts`（新）：`TdhRulesConfig`、`TdhFanKey`、`DEFAULT_TDH_RULES`、`parseTdhRules`、`tdhRulesOf`、`MAHJONG_TDH_FAN_KEYS`、`TdhRulesClientView`。
- `rules.ts`：`MahjongPreset` 加 `'tuidaohu'`；`MahjongRulesConfig` 加可选 `tdh?: TdhRulesConfig`；`DEFAULT_TUIDAOHU_RULES`；`parseMahjongRules` 分支；`mahjongRulesPreset` 支持。
- `actions.ts`：`MahjongClaim` 加 `'chi'`；`MahjongAction` 的 `claim` 变体加可选 `tiles?: Tile[]`（吃时选定的两张手牌，服务端重算验证）。
- `types.ts`：`MahjongClaimOption` 加可选 `tiles?: Tile[]`；`MahjongSettlementResult/RecordEnvelope.endReason` 联合加 `'win'`；`MahjongScoreEvent` 的 `refund.reason` 加 `'drawRefund'`；新增 `MahjongPlayerView.tdhRules?`（客户端规则视图用，或放进 `mahjongRules.tdh`，二选一：本 spec 采用 `mahjongRules.tdh?`）。
- `client-view.ts`：`MahjongRulesClientView` 加可选 `tdh?: TdhRulesClientView`；`mahjongRulesClientView` 在 `rules.tdh` 存在时输出；`MAHJONG_RULES_CLIENT_KEYS` 保持既有键（tdh 为条件键，客户端守卫判可选）。
- `rule-summary.ts`：新增 `MAHJONG_TDH_RULE_SUMMARY` 静态默认；`buildMahjongRuleSummary(rules, variant)` 对 `tdh` 输出广东推倒胡流程 + 动态倍数/杠分/开关摘要。
- `validate.ts`：`endReason` 增加 `'win'`（两处）；`game.finished`、结算、outbound view 的 variant 枚举止自动通过 `isMahjongVariant`；`assertTile` 消息改为 0..4 合法牌；`assertMahjongPlayerView` 按 variant 校验 tile 范围（tdh 允许字牌，xzdd/xlch 仍仅四川牌）；`game.play` 吃动作校验 `tiles` 形状（2 张合法牌、同花色可组成顺子）。
- `config.ts`：`CONFIG_KEYS` 追加 tdh 11 键（`game.mahjong.tdh.*` + `game.levels.mahjong.tdh`）；布尔/倍率/抽水键集同步；`parseConfigValue` 路由 `game.mahjong.tdh.rules` 到 `parseMahjongRules`、`game.levels.mahjong.tdh` 到档位解析；`ClientGameConfig.variants` 加 `tdh?`。

### 4.2 纯规则（`packages/shared/src/mahjong/tdh/`）

文件拆分（纯函数、无 Nest/Redis/UI）：

- `deck.ts`：`createTdhDeck()`（34 类型×4=136）、`dealTdh(random|testWall)` → 4×13 + 84 墙；`TDH_DEAL_SIZE=13`、`TDH_SEATS=4`、`TDH_WALL_SIZE=136`。
- `hu.ts`：`tdhHuDecompositions(hand, melds)`（34 计数；顺子仅花色 0..2；字牌仅刻子）、`isTdhSevenPairs`、`isTdhThirteenOrphans`、`canTdhHu`。
- `features.ts` / `score.ts`：`tdhHandFeatures`（碰碰胡、七对、豪华七对、混一色、清一色、字一色、混碰、清碰、混幺九、清幺九、小/大三元、小/大四喜、十三幺、门清、断幺九、全带幺）；`scoreTdhHand` 返回 `{ fan, multiplier, items, baseKey }`；`tdhMultipliers` 乘数；`tdhTingTiles/tdhTingResult`（34 张听牌与最大倍数，hint/托管共用）。
- `session.ts`：`createTdhSession(input)`：发牌、`state='play'`、`dealerSeat`、庄家摸第 14 张（`lastDraw`）、`windowId='turn:1'`、`windowSeq=1`；`tdhRulesOf(session)`；`finishTdh` 复用 `finishMahjong`（`endReason='win'|'wallEmpty'`）。
- `claims.ts`：`tdhCheckHu`（含自摸/点炮/抢杠/杠上花/杠上炮/海底上下文）、`tdhCanPeng`、`tdhCanGangFromDiscard`、`tdhChiOptions(hand, tile)`（最多 3 种，按起牌升序）、`tdhClaimCandidates`（按 `allowDiscardWin`/`allowChi`/`allowRobKong`）、`tdhCanRobKong`。
- `actions.ts`：`applyTdhAction(session, seat, action, random)` 全套状态机：
  - `discard`：校验当前回合/手牌存在；移除并置 `lastDiscard`；计算候选（胡/杠/碰/吃，按规则开关）；有候选开 `claim` 窗口，否则 `advance`；
  - `concealedGang`/`addedGang`：牌墙是否够补牌（`wall.length > drawWallLeft`）；补杠先查抢杠候选 → `rob` 窗口，无人抢才补杠计分并补牌；暗杠直接计分补牌；
  - `selfDrawHu`：校验后 `markTdhHu`（自摸计分/移牌语义同四川 xzdd：保留 14 张进 `huHistory`+`hu`、`isOut=true`）、`endReason='win'`、终局；
  - `claim`：校验候选/响应；`hu` 仅 `allowDiscardWin` 或 `rob` 允许；`chi` 必须 `allowChi`、仅下家、`tiles` 为其手牌中两张且与弃牌组成顺子（三种之一）、响应记录 `tiles`；窗口收齐后 `resolveTdhClaims`：
    - 胡（抢杠/点炮/多响按规则）；抢杠时被抢者包三家；点炮多响各赢家从放炮者收；抢杠/点炮的牌物理归属（赢家加入牌、来源移除一次）；写出 `hu` 事件并终局；
    - 杠 > 碰 > 吃 依次裁决（杠者来源弃牌移除并从手牌移除 3 张成杠、计杠分、补牌；碰/吃成副露、`currentPlayer=claimer`、`lastDraw=null`、进入 `play` 等待弃牌）；
    - 无人响应：`advanceAfterTdhDiscard` → 检查流局/下家摸牌。
  - 摸牌 `drawTdhTile`：若 `wall.length <= drawWallLeft` 直接流局终局；否则取牌、`lastDraw`、`state='play'`、取消 `pendingClaims`；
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
  - `checkHu` 被 view/claims 调用；`claimCandidates`、`isForcedHu` 对 tdh 走 tdh；`tingResult` 对 tdh 走 `tdhTingResult`（签名新增可选 variant；`isTing` 同理）。
- `createMahjongSession` 的 `dealMahjong` 对 tdh 用 136 发牌并把 `initialHands` 记录 13 张。

### 4.4 game-service

- `runtime.ts`：`create` 按 `input.variant==='tdh'` 用 `parseMahjongRules(input.rules)`（返回含 `tdh` 的规则），传给 `createMahjongSession`；`windowDuration` 对 tdh：exchange/lack 不会出现，claim 用 `rules.claimWindowMs`，play 用回合时长。
- `view.ts`：对 tdh 分支：
  - `lackSuits` 全 null；`mustDiscardSuit` undefined；`exchangeResult` 不发；
  - `tingSeats`/`tingTiles` 用 `tdhTingResult`；
  - `claimsForMe`：claim/rob 窗口按 `tdhCheckHu/tdhCanPeng/tdhCanGangFromDiscard/tdhChiOptions` 出选项（chi 每方案一个 option，带 `tiles`）；play 阶段出 `selfDrawHu` + 暗杠（手牌 4 张同牌）/补杠（有碰且手牌有第 4 张）候选；`fan` 填 `score.fan`；
  - `huInfos`/`revealedHands`/`isOut` 沿用通用；
  - `mahjongRules = mahjongRulesClientView(rules)`（含 `tdh`），客户端据此渲染动态文案。
- `record.ts`：`encodeMahjongHand(hand, variant)`（tdh 34 位）；`lackSuit:null`；`resultSummary` 取 `settleMahjong`；其余字段通用。
- `game.service.ts`：`loadSession` 归一已有（`variant` 可在）；`startGame` variant 枚举自动扩展；无额外分支。

### 4.5 room-service / config-service / user-service / admin

- **config-service 迁移** `1799200000000-MahjongTdhConfig.ts`：种子 11 键
  - `game.mahjong.tdh.enabled=false`、`free/gold/friend/freeBot/goldBot=false`、`entryMultiplier=10`、`rakePercent=0`、`sbrGoldEnabled=false`、`game.mahjong.tdh.rules=DEFAULT_TUIDAOHU_RULES`、`game.levels.mahjong.tdh=MAHJONG_DEFAULT_LEVELS`；`INSERT IGNORE` 幂等；down 删 11 键；version = max(globalMax,1)。
- **client-config.controller.ts**：`MahjongVariant` 改用 protocol 类型/`MAHJONG_VARIANTS`；`readMahjongVariant` 对 `xzdd` 缺键回落顶层；`xlch`/`tdh` 必须显式完整字段（`enabled===true` + 非空档位）才可玩；`tdh.enabled` 缺省 false；`readMahjongRules` 按 variant 解析（`parseMahjongRules` 已支持 `tuidaohu`）；`variants` 含 `tdh`（新增对称键）。
- **room-service**：
  - `ConfigCacheService`：`mahjongVariantEnabled` 缺键仅 xzdd true（tdh false）；`mahjongRules(v)` 通用；`mahjongSbrGoldEnabled(v)` 对 tdh 恒 false（规则无 sbr，键存在也无效）；`mahjongVariantPlayable` 通用。
  - `match.service.ts`：6 段队列键从「仅 xlch」改为「**任意非默认变体**（xlch/tdh）」，解析 6 段返回对应 variant；`match:meta` 写 variant 从「仅 xlch」改为非默认变体；指标 `variant` 标签从「仅 xlch」改为 `variant !== 'xzdd' ? variant : ''`（有界枚举 xlch/tdh/空）；`otherModes`/`probe`/日志/换队全部带 variant（沿既有接线自动）。
  - `message.router.ts` / `rooms.controller.ts` / `rooms.service.ts` / `rooms.start.ts`：关闸错误文案与指标 reason 按变体映射（地图：xzdd→血战到底/zxdd_off? 现有文本 `血战到底暂未开放`、`xzdd_off`；xlch→血流成河/xlch_off；tdh→广东推倒胡暂未开放/tdh_off）；`rooms.start` 读取 rules 后：tdh 不做 `huazhuMode==='burn48' && !sbrGoldEnabled` 闸（因无 sbr），仅非 tdh 执行；`fillBots`/`entryMultiplier`/`settle` 已按 variant 通用。
  - `settle.service.ts`：`computeMahjongSettlement` 逐笔截断对 `refund/chajiao/huazhu/hu/gang` 通用；tdh 新增 `drawRefund` 走 `refund` 分支即可（确认无硬编码变体）。
- **user-service**：
  - 迁移 `1799300000000-MahjongTdhHandWidth.ts`：`ALTER TABLE game_record_players_mahjong MODIFY hand varchar(34) NOT NULL, MODIFY final_hand varchar(34) NULL`；down 改回 27（截断风险由 down 注释说明）。
  - `record.rpc.controller.ts`：`invalidMahjongReason` 变体校验改用 `isMahjongVariant`/`MAHJONG_VARIANTS`；手牌长度按 variant（tdh=34，其余=27）；`persistMahjong` 存 tdh 手牌串（长度由列承接）与 `variant` 原样；`huHistory` 镜像通用。
  - `records.service.ts`：`isMahjongVariant` 已通用；历史 DTO 返回 `variant='tdh'`；无其他分支（确认）。
- **admin/app.js**：
  - 组名为「麻将」；`CONFIG_IA` 麻将组下加 `mahjong-tdh` 域（headerKey `game.mahjong.tdh.enabled`），三页签（玩法规则：`game.levels.mahjong.tdh`,`game.mahjong.tdh.rules`；场次开关 5 键；金币场经济 3 键）。
  - `CONFIG_NOTES` 加 11 条（含 tdh 规则说明：JSON 编辑，preset=tuidaohu 与 `tdh` 轻开关）；`GAME_SWITCH_DEFAULTS` 加 tdh.enabled=false；`CFG_NAV`/index.html 加第三个叶子 `nav-cfg-mahjong-tdh-btn`/计数 id（如有树结构）；`CONFIG_CONTROLS` 加 9 个简单键（enabled/free/gold/friend/freeBot/goldBot/entryMultiplier/rakePercent/sbrGoldEnabled）；`STRUCT_KEYS`/`STRUCT_META` 加 `game.levels.mahjong.tdh`（复用 levels editor）与 `game.mahjong.tdh.rules`（规则键走 JSON 行：不加入 STRUCT_KEYS，`buildKeyCard` 落 `buildJsonRow`；若 verify 要求覆盖则显式加入 STRUCT_KEYS 并让 buildStructCard 走 `buildJsonRow` 兼容分支——实现时以 verify 断言为准）。
  - `scripts/verify-admin-static.mjs` 同步计数（126→137、110→121、notes 110→121、simple keys、IDs、组名/新域断言）；`admin-mahjong-rules-form-probe.mjs` 不需要改（规则表单仍只覆盖 xzdd/xlch 的 chengdu/sbr schema 门禁）。
- **客户端**：
  - `gameModes.ts`：加 `tdh` 卡片（name `广东推倒胡`，tagline `碰杠自摸，倍数封顶清晰`，description=`MAHJONG_TDH_RULE_SUMMARY`）。
  - `stores/game.ts`：`gamePlayable('mahjong')` 加 tdh；`resolveMahjongVariantConfig` 对非 xzdd 同样要求 `enabled===true` + 非空 `baseScoreLevels`（tdh 天然走同分支）；`mahjongRulesByVariant` getter 补 tdh（通用从 `mahjongVariantRules` 取）；其余遍历 `MAHJONG_VARIANTS` 自动。
  - `useClientConfig.ts`：`normalizeClientConfig` 已按 `MAHJONG_VARIANTS` 循环，tdh 自动进入；`isMahjongRulesView` 允许可选 `tdh` 字段；`repairActiveVariant` 自动从 3 变体选（保持 xzdd 兜底）。
  - `pages/lobby/lobby.vue`：卡片渲染 `modeKeyOf` 通用；规则弹层 summary 传 variant 通用（检查 tdh 卡）；无硬编码 2 变体。
  - `components/table/mahjong/MahjongTile.vue`：`s>=3` 用文字牌面（`tileLabel`）样式渲染，`src` 仅对 s<=2 拼图片；牌背不变。
  - `MahjongBoard.vue`：`tileType` 自动支持 0..33；`sortTiles` 自动；`MAHJONG_SUIT_NAMES[t.s]` 对字牌改用 `tileLabel(t)`（`handHintAffected`、`mustDiscardSuit` 仅四川）；`isLackFirst`/lack 逻辑用 `lackSuits` null 安全；claim 提交透传 `tiles`（chi）；`myClaims` key 含 `claim:tiles`；规则摘要按 variant 通用。
  - `MahjongDecisionTray.vue`：`claimLabel` 支持 `chi`（`吃` + 两张牌）；按钮渲染多 chi 选项。
  - `MahjongPlayActions.vue`/`MahjongSeatCallout.vue`：牌名用 `tileLabel` 兼容字牌。
  - `MahjongSettlement.vue`：`isTdh` 分支：标题/规则摘要 `广东推倒胡`；`endText`: `win`→`胡牌`、`wallEmpty`→`流局（黄庄）`；事件行 `drawRefund`→`流局退杠`；番型列用 `items`（`fan`/`multiplier` 展示兼容）；赔付文案 `fan`/`multiplier`。
  - `pages/history/history.vue`：变体标签映射加 `tdh → 广东推倒胡`；筛选/卡片通用。
  - `net/rest.ts`/`useGameSession.ts`：匹配载荷 `variant` 通用（`activeVariant`），无需特判；按测试/类型检查修补。
  - `game/mahjong-keys.ts`：`tileType` 合法范围扩到 `0..33`（旧 0..26 仍合法；非法测试同步）。
  - `game/mahjong-claims.ts`：纯客户端 claim 分组按 tileType 通用；chi 选项可直接使用服务端 `claimsForMe`。
  - 测试：新增 tdh 客户端用例（卡片/门控/规则摘要/字牌渲染/chi tray/结算文案/历史标签）；更新因 `MAHJONG_VARIANTS` 扩展而变化的精确断言（如 `MAHJONG_VARIANTS` 循环用例、变体数组等于 `['xzdd','xlch']` 的断言、`GAME_MODES` 长度、lobby 卡数量等）。

### 4.6 conformance

- `tools/conformance/src/lib/mahjong-driver.ts`：`startMahjongRoom` 支持 `variant:'tdh'`；驱动出牌策略对 tdh 跳过缺门/摸牌规则（直接用 `hand[0]`），自动走 `game.play` 合法动作；补 `tdh` 相关断言辅助。
- 新增 `slice-40-mahjong-tdh`（编号按现有最大 +1；实现前核对）。本地仅编译/纯函数单测；真栈 CI 轮按需要跑（本机无 Docker 时记录未跑原因）。
- 既有 slice-36/38/39 的 config 键集/变体集合断言若因 137 键/三变体变红，同步最小更新（不改变其业务断言）。

## 5. 测试判据

| 层 | 判据 |
|---|---|
| protocol | `MAHJONG_VARIANTS` 三值/parse；34 牌 `isTile`/`tileType`/`tileFromType`/计数/34 位编解码往返；旧 27 位编解码与协议测试全绿；`parseMahjongRules({preset:'tuidaohu'})` 默认值与严格拒绝（未知键/越界/类型/旧预设带 tdh）；`endReason='win'` 出站校验；chi 动作校验；client-view tdh 条件键 |
| shared | 136 牌堆/发牌张数；胡牌真值表：标准型含字牌、字牌不能顺子、七对/豪华七对/十三幺、各番型命中与最大倍数；事件倍率相乘；自摸/点炮/抢杠包三家/一炮多响支付与零和；杠分三类；流局（drawWallLeft、退杠开关）；吃/碰/杠/抢杠流程与牌物理归属；`autoTdhAction` 不软锁；settle 事件账与零和；`createMahjongSession/applyMahjongAction/settleMahjong` 分派；**xzdd/xlch 既有测试全绿** |
| game-service | tdh 视图 `variant/lackSuits/mahjongRules.tdh/claimsForMe(chi/胡/杠/碰)/ting/lastDrawTile` 投影；record 34 位手牌与 variant；`game.start` variant 透传 |
| config-service | 新迁移 up/down 键集与默认值；`/api/config` `variants.tdh` 对称形状与缺键 fail-safe；admin 静态闸 + rules form 门禁 |
| room-service | 6 段队列 tdh 与 5 段 xzdd 并存、解析；meta variant 写入/读回/坏值；tdh 关闸错误文案/指标 reason；开局 rules 读取与 tdh 不触发 sbr 闸；阵容/门槛/机器人水位按 variant |
| user-service | 手牌列 34 位迁移 up/down；`invalidMahjongReason` 接受 tdh+34 位、拒 27 位 tdh、拒非法 variant；记录写入/读取 variant='tdh' |
| client | 三张麻将卡与 tdh 门控；规则摘要；字牌渲染；chi tray 提交与显示；结算 `win/流局` 文案；历史标签；门槛/档位；既有 xzdd/xlch 客户端测试全绿 |
| 机械闸 | config 137 键、admin 计数、RoomInfo/meta/队列键/指标标签、doc-sync、source-boundary/animations 等全绿 |
| 全量 | `pnpm -C packages/protocol test`、`pnpm -C packages/shared test`、`pnpm -C packages/game-service test`、`pnpm -C packages/room-service test`、`pnpm -C packages/config-service test`、`pnpm -C packages/user-service test`、`pnpm -C apps/client test`、`pnpm -C apps/client run lint`、`pnpm verify:admin`、`pnpm verify:admin-mahjong-rules`；`pnpm test`/`pnpm lint` |

## 6. 错误处理与边界

- **非法/旧数据**：缺变体 ⇒ xzdd；旧会话无 tdh 规则不会进入 tdh 分支；旧记录 27 位按 xzdd 解码；tdh 记录必须 34 位，否则 `invalidMahjongReason` 拒绝并告警（fail-closed）。
- **关闸**：`game.mahjong.tdh.enabled=false`（默认）⇒ 新匹配/建房/入座 12012「广东推倒胡暂未开放」；存量票按既有 30s 窗口 12007；开局最后防线 fatal 取消 + `system_warning(10007)`（reason `tdh_off`），不进入 5 次重试；进行中的局打完。
- **规则边界**：`allowDiscardWin=false` 时弃牌窗口不产生胡候选且 `claim(hu)` 抛 `ProtocolError`；`allowMultiWin=false` 时点炮只取最近座位；`allowChi=false` 时 `claim(chi)` 拒绝；吃牌 `tiles` 非手牌/非顺子/非下家一律拒绝；牌墙不足（`wall.length <= drawWallLeft`）不能杠/补杠/暗杠，摸牌即流局；抢杠只针对补杠，暗杠/明杠不可抢；`allowRobKong=false` 时补杠直接成立。
- **回滚**：默认关；先关 tdh 闸再清理 tdh 6 段队列键（`match:queue:*:mahjong:tdh:*`）再回滚镜像（旧扫描器不认 tdh 6 段键）。
- **超时/托管**：tdh 自动决策必须能推进（自摸/弃牌/响应过），不产生非法动作软锁。
- **资金**：ttdh 事件账零和；`room-service` 逐笔截断走既有 `computeMahjongSettlement`，不新增资金路径；`sbrGoldEnabled` 对 tdh 不生效（无 SBR）。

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

（待设计对抗审查后回填）
