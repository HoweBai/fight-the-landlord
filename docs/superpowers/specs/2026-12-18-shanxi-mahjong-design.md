# 山西麻将（全省统一可配置版）设计 spec

> 状态：**v0.2**（2026-12-18，含设计对抗审查修订）。
> 用户裁决：
> - 做**全省统一的山西麻将**，不拆多个地区变体；地区差异做成可配置项；
> - **后台全局默认一套规则**（运营可配），玩家**自建好友房时可自由勾选覆盖**；
> - 建房可调范围：**行为开关 + 核心数值**；**牌型表跟随全局默认**，不在建房页暴露（不可编辑/不可覆盖；规则摘要可只读展示）；
> - v1 范围：**核心统一版**（单局、4 人、136 张、不能吃）：报听/上架、缺门、乱将、番数/倍数与扣点两种计分、杠分、包牌、流局留墩、庄闲倍率；**不做立四、金母/金牌、多局连庄/轮庄**。
> - 玩法载体采用**方案 A**：`MahjongVariant='sx'` + 独立纯规则引擎。
>
> 输入：`docs/games/adding-a-game-mode.md`、`docs/games/mahjong.md`、
> `docs/games/guangdong-tuidaohu.md`、`docs/superpowers/specs/2026-12-05-mahjong-variant-config-design.md`、
> `docs/superpowers/specs/2026-12-17-guangdong-tuidaohu-design.md`。
> 开发流程：`docs/dev-process.md`。

## 0. 背景与目标

平台现有麻将变体：四川血战到底（`xzdd`）、血流成河（`xlch`）、广东推倒胡（`tdh`）。
本次新增第四个麻将变体 **山西麻将（`sx`）**：

- 4 人、136 张（万/筒/条 1–9 + 东南西北 + 中发白），无花牌；**不能吃**；可碰、杠。
- 走推倒胡骨架：4 组面子 + 1 对将（可配将牌限制），特殊牌型七对/豪华七对/十三幺等。
- 地区差异（报听/上架、缺门、乱将、点炮/自摸、多响、抢杠、包牌、计分模式、杠分、流局留墩、庄闲倍率）全部收敛为 `game.mahjong.sx.rules` 的 `sx` 配置对象。
- 后台全局默认一套；玩家自建好友房（`POST /api/rooms`）时可提交 `sxRules` 覆盖（开关 + 核心数值，不含牌型表）；匹配场一律用全局默认。
- 建房时把全局默认与覆盖合并、校验后**冻结进房间 meta 快照（完整 4 键规则快照，含 `claimWindowMs`）**；之后后台改默认不影响已建/进行中的房间。
- 默认暗上线：`game.mahjong.sx.enabled=false`；客户端大厅新增第四张麻将卡「山西麻将」。

## 1. 范围

### 1.1 做

| 切片 | 内容 | 验证 |
|---|---|---|
| **S1 协议与规则对象** | `MahjongVariant='sx'`、标签「山西麻将」；`MahjongPreset='shanxi'`；`SxRulesConfig` + `SxRulesInput` 4 键快照 + 默认值 + 严格解析/互斥校验 + 变体键 preset 校验；`declareTing` 动作；`declaredTing`/`declareTingTiles` 视图字段；`MahjongRulesClientView.sx`；规则摘要；出站校验支持字牌 34 牌 | protocol 单测 |
| **S2 纯规则引擎** | `packages/shared/src/mahjong/sx/`：136 发牌；胡牌分解（将牌 2/5/8 限制/七对/十三幺）；番型+倍数/扣点计分；报听锁定与自动报听；缺门；碰/杠/补杠/暗杠/抢杠/点炮/一炮多响；包牌；杠分；动态留墩流局；自动决策；事件账零和；按 sx 分派（含 ting/isForcedHu/finishMahjong）；xzdd/xlch/tdh 零变化 | shared 真值表 + 性质测试 + 既有回归全绿 |
| **S3 服务链与配置** | config 新迁移 + 11 键（总数 137→148）；`/api/config` `variants.sx`；room 建房解析/合并/4 键快照 + 开局读快照；game-service runtime/view/record 分派；user-service 接受 `variant='sx'` + 34 位手牌 | 各包单测 + `verify:admin` |
| **S4 后台与客户端** | admin 麻将组下挂 `mahjong-sx` 域（三页签；`sx.rules` 专用 JSON 编辑器；11 条备注）；客户端大厅第四张麻将卡、规则介绍、历史/结算/牌桌适配；好友房建房界面「山西规则」勾选表单并随 `createRoom` 提交 `sxRules` | client 单测 + vue-tsc + `verify:admin` |
| **S5 门禁与验收** | 精确计数/键集/机械闸同步；doc-sync 锁 `docs/games/shanxi-mahjong.md`；conformance driver 支持 `sx` 并新增 slice-41（真栈不可跑时记录编译/单测证据并登记偏差） | 全量 `pnpm test`/`lint` |

### 1.2 不做（YAGNI）

- 立四（太原）、金母/金牌（运城）、多局连庄/轮庄、前包/后包、算嘴（临汾）等重流程。
- 2/3 人山西麻将、花牌（144 张）、赖子/财神、买马、漂分、跟庄、漏碰锁。
- 吃牌（山西通用不能吃；无 `allowChi` 开关）。
- 后台动态维护地区预设模板；建房页面编辑牌型表/番数；`claimWindowMs` 建房覆盖（仅全局可配，随快照冻结）。
- 新 `GameType`（仍为 `GameType=mahjong`）。
- 数据库新迁移（user-service 手牌列已是 `varchar(34)`，由 tdh 片扩过）。

## 2. 决策表

| # | 决策 | 结论 | 依据 |
|---|---|---|---|
| **D1** | 玩法载体 | `MAHJONG_VARIANTS = ['xzdd','xlch','tdh','sx']`；标签 `sx: '山西麻将'`；`MahjongPreset` 加 `'shanxi'`；缺省仍 `xzdd` | 方案 A；与 tdh 同构 |
| **D2** | 规则对象 | `MahjongRulesConfig.sx?: SxRulesConfig`；`parseMahjongRules` 对 `preset='shanxi'` 只允许 `preset/rulesVersion/claimWindowMs/sx` 四键；`sx` 严格白名单，未知键/类型错/越界/互斥冲突 ⇒ `ProtocolError`；旧预设拒绝 `sx` 键；`preset='shanxi'` 以中性旧字段为底（`lastFourForcedHu=false`、`exchangeThreeEnabled=false`、`huazhuMode='off'`、`chajiaoEnabled=false`、空番表） | 隔离旧变体，避免宽放 |
| **D3** | 默认口径（中性通用） | 见 §3.1 默认值：不强制报听、不强制缺门、乱将、可点炮+自摸、抢杠开、单赢家、番数倍数制、无包牌、留 7 墩+每杠 1 墩、明/补/暗杠 1/1/2、庄家倍率 1 | 用户裁决「中性通用默认」 |
| **D4** | 建房自定义 | 仅 `POST /api/rooms` 且 `mode='practice'` 的 sx 好友房可带 `sxRules`；白名单 = `SxRulesConfig` 除 `fanTable` 外的全部字段（均可选，不含 `claimWindowMs`/`preset`/`rulesVersion`）；服务端用全局 `game.mahjong.sx.rules` 打底合并后校验；匹配房/非 practice 房走全局默认；非 sx 房或非 practice 带 `sxRules`、`sxRules:null` 非对象 ⇒ 拒绝 | 用户裁决「开关+核心数值」；审查 H7 |
| **D5** | 规则快照 | 定义 `SxRulesInput = { preset:'shanxi', rulesVersion:number, claimWindowMs:number, sx:SxRulesConfig }`（`DEFAULT_SHANXI_RULES_INPUT` 同形；`DEFAULT_SHANXI_RULES` 为 `parseMahjongRules` 返回的完整 `MahjongRulesConfig`）。建房/匹配建房时把**解析后的完整 `SxRulesInput`** 写入房间 meta 字段 `sxRules`（JSON 字符串，仅 sx 房）；`rooms.start` 对 sx 房用 `parseMahjongRulesSnapshot(room.sxRules)` 生成与 `game.start` 一致的规则对象（含 `claimWindowMs`），缺 `room.sxRules` 回退 `configCache.mahjongRules('sx')` 并快照；后台默认改动只影响之后新建的房间 | 审查阻断-2 |
| **D6** | 报听/上架 | `tingMode: 'none' \| 'required'`。`required` 时：未声明报听不能胡（自摸/点炮/抢杠皆不可）；`declareTing` 动作（play 阶段当前回合，必带 `tile`）打出该牌后若余牌听牌（且缺门满足）则锁定 `declaredTing=true`；报听后每次摸牌只能打出刚摸的牌（`discard` 校验必须是 `lastDraw.tile`）；报听后不能碰/直杠/补杠/暗杠；仍可响应胡/过。报听声明也走弃牌窗口。超时/托管/机器人/自动决策：存在合法报听弃牌时**自动报听**（按 `tileType` 升序取第一个通过校验的弃牌） | 审查阻断-4 |
| **D7** | 缺门 | `lackMode: 'none' \| 'requireOne'`。`requireOne` 时胡牌/报听/听牌枚举的判定对象是**全牌（手牌 + 副露 + 候选胡牌张）**，三门数牌中至少缺一门（字牌不计）；不设置 `lackSuit`（视图 `lackSuits` 恒 null） | 审查阻断-4/H2 |
| **D8** | 将牌 | `jiangMode: 'any' \| 'twoFiveEight'`。`twoFiveEight` 时标准型将牌必须是**数牌** rank 2/5/8（`pair < 27 && pair % 9 ∈ {1,4,7}`；**字牌 type 27..33 一律排除**）；七对/十三幺不受限 | 审查阻断-1 |
| **D9** | 胡牌与计分 | `scoringMode: 'fan' \| 'point'`：`fan` 取 `fanTable` 满足条件的最大倍数（同值固定优先级）；`point` 按胡牌牌面点数（数牌 `r`，字牌 10）计分、自摸乘 `pointSelfDrawMultiplier`；门槛 `pointMinSelfDraw`（默认 3）/`pointMinDiscardWin`（默认 6）。支付基数 = `baseScore × 总倍数/总点数`。听牌枚举在 point 模式下过滤掉「任何合法胡牌方式都不满足门槛」的牌：保留条件 `point ≥ pointMinSelfDraw || ((allowDiscardWin || allowRobKong) && point ≥ pointMinDiscardWin)` | 审查阻断-4/H2 |
| **D10** | 支付与包牌 | 自摸：其余三家各付一份；点炮：默认放炮者付；抢杠：被抢者付 3 份（包三家）；`baopaiMode='notReadyPaysAll'`（要求 `tingMode='required'`）：未报听者点炮 ⇒ 该放炮者付 3 份；已报听者点炮 ⇒ 除该赢家外的**全部其他三家**各付一份（多响时含其他赢家，即赢家之间互相各付一份）。`dealerMultiplier` 对「赢家是庄或付款方是庄」的胡牌份额只乘一次（不平方）；**杠分不乘 `dealerMultiplier`** | 审查 H5 |
| **D11** | 杠分与流局 | 明杠（直杠）点杠者付 `melded × 底分`；补杠/暗杠其余三家各付 `added/concealed × 底分`；当场入 `gang` 事件账；`refundGangOnDraw=true` 流局按每条 gang 生成一次 `drawRefund` 反向事件。流局阈值 = `2 × (drawWallStacks + drawWallStacksPerGang × 已开杠数)`，摸牌前 `wall.length <= 阈值` 即流局；杠（直杠候选/执行、补杠、暗杠）前要求 `wall.length > 旧阈值 + 2 × drawWallStacksPerGang`；摸到阈值边界后的最后一张可摸牌仍可胡（`haiDi`） | 审查 H6 |
| **D12** | 纯规则分派 | 新增 `packages/shared/src/mahjong/sx/`；分派入口：`createMahjongSession`/`applyMahjongAction`/`timeoutMahjong`/`autoAction`/`checkHu`/`canPeng`/`canGangFromDiscard`/`claimCandidates`/`isForcedHu`（sx 恒 false）/`settleMahjong`/`finishMahjong`（sx 兜底 `winnerSeats>0?'win':'wallEmpty'`）；`tingTiles/tingResult/isTing` 按 `rules.sx`/`preset==='shanxi'` 分派（允许 `lackSuit=null`）；四川/血流/推倒胡分支逐字不动 | 审查阻断-3 |
| **D13** | 配置面 | 新增 11 键 `game.mahjong.sx.{enabled,freeRoomEnabled,goldRoomEnabled,friendRoomEnabled,freeBotFillEnabled,goldBotFillEnabled,entryMultiplier,rakePercent,sbrGoldEnabled,rules}` + `game.levels.mahjong.sx`；`enabled=false` 暗上线；`entryMultiplier=10`、`rakePercent=0`、`sbrGoldEnabled=false`、`rules=DEFAULT_SHANXI_RULES_INPUT`、档位继承 `MAHJONG_DEFAULT_LEVELS`；config-service 迁移 `1799400000000-MahjongSxConfig.ts`；总数 137→148。**`parseConfigValue('game.mahjong.sx.rules')`、`configCache.mahjongRules('sx')`、client-config 对 sx 键强制 `preset==='shanxi'` 且含 `sx`**（错 preset ⇒ 拒绝/不下发/10007；缺键回退 parsed `DEFAULT_SHANXI_RULES`）；`mahjongSbrGoldEnabled('sx')` 恒 false | 与 tdh 同构；审查 H1 |
| **D14** | 后台 | 麻将组下新增 `mahjong-sx` 域（名称「山西麻将」，headerKey `game.mahjong.sx.enabled`；三页签：玩法规则/场次开关/金币场经济）；`sx.rules` 在 `STRUCT_KEYS`/`STRUCT_META` 中，并在 `buildStructCard` 增加专用 `buildSxRulesJsonEditor(body, ctx, key)`（JSON textarea + 严格错误提示，走统一 `saveRow`）；`game.levels.mahjong.sx` 复用档位编辑器；11 条 `CONFIG_NOTES`；左树新增叶 `nav-cfg-mahjong-sx-btn` | 审查阻断-5 |
| **D15** | 记录 | 手牌编码 34 位（`variant='sx'` 走 34）；user-service `invalidMahjongReason` 接受 `sx` 且要求 34 位（`tdh`/`sx`），错误文案含 `xzdd/xlch/tdh/sx`；`rulesPreset='shanxi'`；`endReason='win'|'wallEmpty'`；无需新 DDL 迁移 | 列已 34 位 |
| **D16** | 客户端 | `GAME_MODES` 加第四张麻将卡 `{id:'mahjong', variant:'sx', name:'山西麻将'}`；大厅门控走 `variantPlayable('sx')`；`game.vue`/`useGameSession` 非默认变体分支自动覆盖 sx；牌桌支持 34 牌（已有 tdh 路径）、`declaredTing` 徽标、`declareTingTiles` → 「报听」按钮；结算/历史按 sx 文案；规则摘要 `buildMahjongRuleSummary`/Compact 增加 sx 分支；**好友房面板在选中山西麻将时渲染「山西规则」表单**（开关 + 核心数值），创建房间时随 `sxRules` 提交 | §4.7 |
| **D17** | 建房表单字段 | 仅暴露：`tingMode`、`lackMode`、`jiangMode`、`allowDiscardWin`、`allowMultiWin`、`allowRobKong`、`scoringMode`、`baopaiMode`、`refundGangOnDraw`、`drawWallStacks`、`drawWallStacksPerGang`、`dealerMultiplier`、`gangScores`、`multipliers`、`pointMinSelfDraw`、`pointMinDiscardWin`、`pointSelfDrawMultiplier`；**不暴露 `fanTable`**。表单初值来自全局规则视图 `store.mahjongRulesByVariant.sx?.sx`，缺省用 protocol `DEFAULT_SX_RULES`（禁止前端另抄常量） | 用户裁决；审查 L6 |
| **D18** | 测试与门禁 | protocol/shared/game/room/config/user/client 单测；性质测试（136 牌守恒、随机动作序列零和、自动决策终止）；room-service `computeMahjongSettlement` sx 用例；`verify:admin` 计数/ID/notes/controls 同步；doc-sync 锁定新旧段落；conformance driver 枚举接受 `sx` + 新增 slice-41（不可跑真栈时登记） | 审查 H11 |

## 3. 规则口径

### 3.1 默认值（`DEFAULT_SX_RULES`，中性通用默认）

| 字段 | 默认 | 范围 | 说明 |
|---|---:|---|---|
| `tingMode` | `none` | `none\|required` | 报听/上架 |
| `lackMode` | `none` | `none\|requireOne` | 缺一门 |
| `jiangMode` | `any` | `any\|twoFiveEight` | 乱将 / 将牌限数牌 2/5/8 |
| `allowDiscardWin` | `true` | bool | 点炮胡 |
| `allowMultiWin` | `false` | bool | 一炮多响（默认截胡取最近座位） |
| `allowRobKong` | `true` | bool | 抢补杠胡 |
| `scoringMode` | `fan` | `fan\|point` | 番数/倍数制 vs 扣点制 |
| `baopaiMode` | `none` | `none\|notReadyPaysAll` | 未报听点炮包三家（需 `tingMode=required`） |
| `refundGangOnDraw` | `false` | bool | 流局退杠 |
| `drawWallStacks` | `7` | `1..13` | 流局保留墩数（每墩 2 张；默认 7 墩=14 张） |
| `drawWallStacksPerGang` | `1` | `0..4` | 每开一杠多留墩数 |
| `dealerMultiplier` | `1` | `1..10` | 庄家相关胡牌份额倍率（1=关闭；不影响杠分） |
| `gangScores.melded` | `1` | `0..10` | 明杠（直杠）点杠者付底分倍数 |
| `gangScores.added` | `1` | `0..10` | 补杠其余三家各付 |
| `gangScores.concealed` | `2` | `0..10` | 暗杠其余三家各付 |
| `multipliers.selfDraw` | `2` | `1..10` | fan 模式自摸乘积倍率 |
| `multipliers.winAfterKong` | `2` | `1..10` | fan 模式杠上开花 |
| `multipliers.robbingKong` | `2` | `1..10` | fan 模式抢杠胡 |
| `multipliers.haiDi` | `2` | `1..10` | fan 模式海底 |
| `pointMinSelfDraw` | `3` | `1..10` | 扣点模式自摸最低胡牌点数 |
| `pointMinDiscardWin` | `6` | `1..10` | 扣点模式点炮/抢杠最低胡牌点数 |
| `pointSelfDrawMultiplier` | `2` | `1..10` | 扣点模式自摸点数倍率 |
| `fanTable.pingHu` | `1` | `0..64` | 平胡（未命中其他或回落） |
| `fanTable.pengPengHu` | `2` | `0..64` | 碰碰胡 |
| `fanTable.qiDui` | `2` | `0..64` | 七对（无副露） |
| `fanTable.qingYiSe` | `4` | `0..64` | 清一色（数牌单门无字） |
| `fanTable.haoHuaQiDui` | `4` | `0..64` | 豪华七对（七对且含四张） |
| `fanTable.yiTiaoLong` | `4` | `0..64` | 一条龙（同门 123/456/789 三顺子，标准型） |
| `fanTable.qingLong` | `8` | `0..64` | 龙套龙（清一色 + 一条龙） |
| `fanTable.ziYiSe` | `8` | `0..64` | 字一色（全字牌） |
| `fanTable.shiSanYao` | `8` | `0..64` | 十三幺 |

固定优先级（同值裁决）：
`shiSanYao > qingLong > ziYiSe > qingYiSe > haoHuaQiDui > yiTiaoLong > qiDui > pengPengHu > pingHu`；
全部命中值为 0 时回落 `pingHu` 1。

互斥校验（解析期）：
- `baopaiMode==='notReadyPaysAll'` ⇒ 必须 `tingMode==='required'`，否则 `ProtocolError`。
- 其余字段独立合法范围校验；未知键/类型错/越界一律 `ProtocolError`。

### 3.2 流程行为

1. **发牌**：136 张洗牌；4×13；庄家 `floor(random()*4)` 立即摸第 14 张，牌墙 83。
2. **无换三张/无定缺**：`lackSuits` 恒 `[null,null,null,null]`；`state` 直接 `play`。
3. **可做动作**：`discard`、`concealedGang`、`addedGang`、`selfDrawHu`、`claim(hu|gang|peng|pass)`、`declareTing`。无 `chi`。
4. **响应优先级**：胡 > 杠 > 碰 > 摸牌；同级按点炮者之后最近座位。无吃。响应窗口状态约定沿用 `state='claim'` + `windowId='claim:N'` / `'rob:N'`；抢杠窗口 `currentPlayer` 保持补杠宣言者、`lastDraw=null`。
5. **报听（`tingMode='required'`）**：
   - 玩家未报听前不能胡（自摸/点炮/抢杠均 `ok=false`）。
   - 当前出牌玩家可发 `declareTing`（带 `tile: Tile`）：该牌须在手牌中；移除后手牌（+副露）必须听牌（`sxTingTiles` 非空，按 D7/D9 规则校验）且缺门满足；成功则把该牌打入弃牌堆并视同一次弃牌（开响应窗口/下家摸牌），同时置 `declaredTing=true`。
   - 报听后：手牌锁定；轮到该玩家摸牌后，只能 `selfDrawHu`（若可胡）或 `discard` 且必须是 `lastDraw.tile`；不能 `concealedGang`/`addedGang`；响应窗口只能 `hu`/`pass`（不能碰/杠）。
   - `declareTing` 仅 `tingMode='required'` 时合法。
   - 自动决策（托管/机器人/超时）：未报听且存在合法 `declareTing` 弃牌时，按 `tileType` 升序选第一个 `sxCanDeclareTing` 为真的牌执行 `declareTing`；否则按原逻辑自摸/弃牌。
6. **缺门（`lackMode='requireOne'`）**：胡牌（含抢杠）与 `declareTing`/听牌枚举时，对**候选胡牌张加入后的 14 张全牌（含副露）**判断三门数牌中至少缺一门；字牌不参与缺门判定。若某候选听牌会把最后缺门补回，则该张不计入听牌。
7. **将牌（`jiangMode='twoFiveEight'`）**：标准型分解的将牌必须是数牌 2/5/8（`pair < 27 && pair % 9 ∈ {1,4,7}`）；字牌（含南/西/中等）不得作将；七对/十三幺不受限。
8. **抢杠**：只抢补杠；`allowRobKong=false` 时补杠直接成立。
9. **一炮多响**：`allowMultiWin=false` 时点炮/抢杠只取**已响应 hu 的座位中**离点炮者最近的一个赢家（其余 hu 响应忽略不报错；若最近座位选了过，则次近的 hu 赢家可成立）；`true` 时全部已响应 hu 赢家成立；多个赢家各按规则收一份，来源牌/弃牌只移除一次。
10. **终局**：有胡牌成立即终局 `endReason='win'`（赢家 `isOut=true`、写 `huHistory`）；流局 `endReason='wallEmpty'`、`liuju=true`。
11. **超时/托管/机器人** `autoSxAction`：claim 能胡则胡否则过；play 能自摸胡则胡，否则若已报听则打 `lastDraw.tile`，未报听且 `tingMode='required'` 优先尝试自动报听（见 #5），否则按 `tileType` 升序第一张（字牌排最后）弃牌；不自动碰/杠。

### 3.3 计分

**fan 模式**：
- 牌型取 `fanTable` 满足条件最大项，同值按固定优先级；全部为 0 回落 1。
- 特征：
  - 七对：无副露 14 张、计数全偶、恰 7 对（四张计两对）；豪华七对 = 七对且含四张。
  - 十三幺：无副露，13 种幺九/字牌各≥1 且恰 1 种重复成对。
  - 碰碰胡：标准型且所有面子为刻子（无吃，副露杠/碰均算刻子）。
  - 清一色：全牌恰一门数牌、无字。
  - 字一色：全牌均字牌。
  - 一条龙：标准型分解中存在同门三个顺子起始 rank 1/4/7（`sets` 精确匹配 123、456、789）。
  - 龙套龙：清一色且一条龙。
- 附加倍率（可同时成立相乘）：`selfDraw`（自摸）、`winAfterKong`（杠后补牌自摸）、`robbingKong`（抢杠胡，始终入 items）、`haiDi`（胡牌时 `wall.length <= 阈值`）；倍率 1 不入 items（`robbingKong` 仍入 items）。
- 输出：`items` **首项固定为 `"<牌型名>×<牌型倍数>"`**，随后是触发的附加倍率项；`fan = 牌型倍数`，`multiplier = 牌型倍数 × 附加倍率乘积`。

**point 模式**：
- 胡牌张点数：数牌 `r`（1..9）；字牌 `10`。
- 自摸门槛 `point >= pointMinSelfDraw`；点炮/抢杠门槛 `point >= pointMinDiscardWin`；不满足 ⇒ 不能胡。
- 总点数 = 点数 ×（自摸时 `pointSelfDrawMultiplier`，否 1）；`items` 首项固定 `"点数×P"`，自摸追加 `"自摸×M"`；`fan = 点数`，`multiplier = 总点数`。
- point 模式不使用 `fanTable`/`multipliers`。

### 3.4 支付

记 `per = baseScore × 总倍数`（point 模式即总点数）。
定义单付款人份额 `share(winnerSeat, payerSeat) = per × (winnerSeat===dealerSeat || payerSeat===dealerSeat ? dealerMultiplier : 1)`。

- **自摸**：除赢家外三家各付 `share(winner, payer)`。
- **点炮（普通）**：放炮者付 `share(winner, discarder)`。
- **抢杠**：被抢者付 `3 × share(winner, declarer)`。
- **包牌（`baopaiMode='notReadyPaysAll'`，仅点炮）**：
  - 放炮者未报听（`declaredTing===false`）：放炮者付 `3 × share(winner, discarder)`；
  - 放炮者已报听：除该赢家外的全部其他三家各付 `share(winner, payer)`（多响时每个赢家分别由另外三家付费，含其他赢家）。
- **一炮多响**：每个赢家分别按上述规则收取；放炮者/三家对每个赢家各付一份。
- **杠分不应用 `dealerMultiplier`**。
- 事件账 `hu` 的 `payers` 记录逐笔 `{seat, amount}`；`fanDetails` 从 `hu` 事件派生。
- 全事件净额严格零和（`settleSx` 断言）。最坏配置下（`fan=64`、四个倍率=10、`dealerMultiplier=10`、抢杠×3、底分 8191）单笔约 1.6×10^11，远小于 `Number.MAX_SAFE_INTEGER`（9×10^15）。

### 3.5 杠分与流局

- 杠事件：明杠（点杠者付 `melded × baseScore`）；补杠/暗杠（其余三家各付 `added/concealed × baseScore`）；值为 0 则 `payers=[]`（事件仍记）。
- 已报听玩家不能杠；吃/碰后（无 `lastDraw`）不能杠；暗杠/补杠/直杠候选与执行都必须满足 `lastDraw?.seat===seat`（直杠响应用 `pc.fromSeat` 对应弃牌，不受此限但需检查牌墙阈值）。
- 杠数 = 所有 `scoreEvents` 中 `kind==='gang'` 的条数。
- 流局阈值 `T = 2 × (drawWallStacks + drawWallStacksPerGang × 杠数)`。
- 摸牌：`wall.length <= T` ⇒ 流局 `wallEmpty`；否则摸 1 张。摸后 `wall.length <= T` 表示这是最后一张可摸牌（`haiDi`）。
- 杠可执行条件（暗杠、补杠、直杠候选/执行共用同一函数）：`wall.length > T + 2 × drawWallStacksPerGang`。
- 流局退杠（`refundGangOnDraw`）：对每条 `gang` 事件（未退过）生成反向 `refund`（`reason='drawRefund'`），事件账仍零和。

## 4. 实现设计

### 4.1 协议（`packages/protocol/src/mahjong/`）

- `variant.ts`：`MAHJONG_VARIANTS` 加 `'sx'`；`MAHJONG_VARIANT_LABELS` 加 `sx:'山西麻将'`。
- 新 `sx-rules.ts`：
  - 类型：`SxTingMode/SxLackMode/SxJiangMode/SxScoringMode/SxBaopaiMode`、`SxFanKey`、`SxGangScores`、`SxMultipliers`、`SxRulesConfig`、`SxRulesInput`（4 键规范快照）、`SxRoomRulesOverrides`（除 `fanTable` 外的可选子集）。
  - 常量：`MAHJONG_SX_FAN_KEYS`、`MAHJONG_SX_MULTIPLIER_KEYS`、`DEFAULT_SX_RULES`（嵌套默认）、`DEFAULT_SHANXI_RULES`（完整 `MahjongRulesConfig`，旧字段中性：`lastFourForcedHu=false`/`exchangeThreeEnabled=false`/`huazhuMode='off'`/`chajiaoEnabled=false`/空番表）、`DEFAULT_SHANXI_RULES_INPUT`（`{preset:'shanxi',rulesVersion:1,claimWindowMs:5000,sx:DEFAULT_SX_RULES}`）。
  - 解析：`parseSxRules(input)`（合并默认、严格白名单/类型/范围、互斥校验）；`parseSxRoomOverrides(input)`（严格白名单，禁用 `fanTable` 与顶层键；返回 `SxRoomRulesOverrides`，嵌套 `gangScores`/`multipliers` 保留可选子集）；`mergeSxRules(base: MahjongRulesConfig, overrides): MahjongRulesConfig`（**嵌套对象逐键合并**后通过 `parseMahjongRules` 完整解析；`base` 必须 `preset==='shanxi'` 且含 `sx`，否则抛）；`toSxRulesInput(rules): SxRulesInput`；`sxRulesOf(rules)`。
- `rules.ts`：`MahjongPreset` 加 `'shanxi'`；`MahjongRulesConfig.sx?`；`parseMahjongRules` 增加 `preset==='shanxi'` 分支（只允许 4 键、`sx` 解析；以中性旧字段为底）；`parseMahjongRulesSnapshot` 对 `preset==='shanxi'` 提取 4 键（支持完整快照或 4 键输入）；`mahjongRulesPreset('shanxi')`；旧预设不允许 `sx` 键。新增 `assertMahjongRulesVariant(variant, rules)`（sx 必须 `preset==='shanxi'`，xzdd/xlch/tdh 不得 `shanxi`）。
- `actions.ts`：`MahjongAction` 增加 `{ type: 'declareTing'; tile: Tile }`。
- `types.ts`：`MahjongPlayerView` 增加可选 `declaredTing?: boolean[]`（所有观察者/所有阶段输出声明状态）、`declareTingTiles?: Tile[]`（仅当前行动者在 play 阶段、可报听时输出）；其余复用。
- `client-view.ts`：`MahjongRulesClientView.sx?: SxRulesConfig`；`mahjongRulesClientView` 保持原有字段并输出 `sx` 深拷贝（sx 完整 `MahjongRulesConfig` 以中性旧字段为底，`isMahjongRulesView` 旧守卫可通过；`fanTable` 随视图只读展示，不可在客户端编辑/覆盖）。
- `rule-summary.ts`：新增 `MAHJONG_SX_RULE_SUMMARY` 静态文案；`buildMahjongRuleSummary(rules, 'sx')` 动态输出（报听/缺门/将牌/计分/杠/留墩/包牌/庄倍率）；`Compact` 输出 `山西麻将 · 136 张 · 不能吃 · <报听/不报听> · <缺门/不缺门> · <乱将/2-5-8将> · <倍数/扣点>`（固定格式，测试断言）。
- `config.ts`：
  - `CONFIG_KEYS` 追加 sx 11 键；`CLIENT_CONFIG_KEYS` 布尔键等；`GAME_BOOLEAN_KEYS`、`GAME_RAKE_KEYS`、`GAME_ENTRY_MULTIPLIER_KEYS` 加 sx；`parseConfigValue` 的级别路由加 `game.levels.mahjong.sx`，规则路由 `game.mahjong.sx.rules` 解析后强制 `preset==='shanxi'`（错 preset 抛 `ProtocolError`），**返回值形状 = `parseMahjongRules(value)` 的完整 `MahjongRulesConfig`**（与其它变体规则键一致）。
  - `ClientGameConfig.variants` 类型加 `sx?: ClientGameVariantConfig`。
- `validate.ts`：
  - `assertOptionalMahjongVariant` 错误文案由 `MAHJONG_VARIANTS` 生成（含 sx）。
  - `assertMahjongPlayerView`/`assertMahjongSettlement`：`allowHonors = variant==='tdh' || variant==='sx'`；校验 `declaredTing`（boolean[4]，若存在）与 `declareTingTiles`（Tile[]，allowHonors）。
  - `assertClientMahjongAction` 增加 `declareTing` 分支（`assertTile(v.tile, ..., true)`）。
  - `endReason` 已含 `win`。
- `index.ts` 导出 `./sx-rules`。
- `packages/protocol/src/views.ts`：`RoomInfo` 增加可选 `sxRules?: SxRulesInput`（仅 sx 房条件输出；非 sx 键集不变）。
- 规则与变体一致性校验：`assertMahjongRulesVariant(variant, rules)` 在 `createMahjongSession`、game-service `runtime.create`、room-service 建房/开局路径调用（sx 必须 `preset==='shanxi'` 且含 `sx`；非 sx 不得 `shanxi`），并补正反例测试。

### 4.2 纯规则（`packages/shared/src/mahjong/sx/`）

- `deck.ts`：`dealSx`（136 牌堆/发牌：4×13 + 84）。
- `hu.ts`：`sxHuDecompositions(hand, melds, rules)` 复用 `tdhHuDecompositions`，按 `jiangMode` 过滤标准型 pair（`pair < 27 && pair % 9 ∈ {1,4,7}`）；`canSxHu`。
- `features.ts`/`score.ts`：`SxHandFeatures`、`sxScoreFeatures`、`sxScoreBestHand`、`sxTingTiles`/`sxTingResult`（枚举候选胡牌张时按 D7 全牌缺门 + D8 将牌 + D9 point 门槛过滤；`maxFan` 为最大总倍数/点数）。
- `claims.ts`：`sxCheckHu`（含报听前置、缺门、将牌、点炮/抢杠开关、点门槛、`haiDi`/杠上上下文）、`sxCanPeng`、`sxCanGangFromDiscard`（含动态杠阈值）、`sxClaimCandidatesFor`、`sxRobKongCandidates`、`sxSortByDistance`、`sxCanDeclareTing(session, seat, tile)`（移除后听牌+缺门）、`sxGangWallOk(session, rules)`。
- `session.ts`：`createSxSession`（136 发牌、庄家首摸、`variant:'sx'`、`declaredTing:false`）。
- `actions.ts`：`applySxAction`、`autoSxAction`、`timeoutSx`（完整状态机：discard/declareTing/concealedGang/addedGang/selfDrawHu/claim；动态流局与杠阈；包牌支付；多响；抢杠仅补杠+只能与已有副露；报听锁定；`markSxHu`；自动报听）。
- `settle.ts`：`settleSx`（事件账、流局退杠、零和、fanDetails、revealedHands、meldsBySeat、`variant:'sx'`、`rulesPreset:'shanxi'`、`burn:[]`/`chajiao:[]`/`huazhuSeats:[]`/`lackSuits:[null×4]`、`endReason`）。
- `index.ts` 导出。
- 分派点：`shared/mahjong/{session,actions,claims,ting,settle}.ts`：
  - `session.ts`：`createMahjongSession` 加 sx；`finishMahjong` 加 sx 兜底 `winnerSeats.length>0?'win':'wallEmpty'`。
  - `actions.ts`：`applyMahjongAction`/`timeoutMahjong`/`autoAction` 加 sx。
  - `claims.ts`：`checkHu`/`canPeng`/`canGangFromDiscard`/`claimCandidates`/`isForcedHu`（sx false）分派。
  - `ting.ts`：按 `rules.sx`/`rules.preset==='shanxi'` 分派到 `sxTingTiles`/`sxTingResult`（不再依赖 `lackSuit`）。
  - `settle.ts`：`settleMahjong` 加 sx。
  - `MahjongPlayer` 加可选 `declaredTing?: boolean`（旧会话缺省 false）。
- `doc-sync.test.ts` 增加 `docs/games/shanxi-mahjong.md` 口径断言，并同步旧 §8 断言（148/四变体/四列默认表）。

### 4.3 game-service

- `runtime.ts`：`parseMahjongRulesSnapshot` 已支持 `preset='shanxi'`；`createMahjongSession` 传 `variant`；view/record 统一走 shared 分派。`buildRobotInput` 不变（variant 已在 features）。
- `view.ts`：
  - `claimsForMe` 增加 sx 分支：
    - claim/rob 窗口：`hu` 候选用 `sxCheckHu`（所有可胡座位都给，多响关闭时由服务端取最近已响应赢家）；`gang`/`peng` 用 sx 判断（报听后不提供）；`pass`。
    - play 阶段：`selfDrawHu`（`sxCheckHu` 自摸）；暗杠/补杠候选（未报听、`lastDraw`、动态杠阈值、手牌允许）；`declareTingTiles` 单独字段（当前玩家可报听弃牌列表）。
  - `declaredTing` 输出 `players.map(p=>p.declaredTing===true)`（所有 sx 视图/阶段）。
  - `tingSeats` 对 sx：`tingMode==='required'` 时只包含 `declaredTing===true` 的座位（隐藏未报听听牌信息）；`tingMode==='none'` 按 `isTing` 输出；`tingSeatsOf` 的 `lackSuit===null` 跳过条件对 sx 放行。`ting` 投影（本人 `tingTiles/maxFanForMe`）对 sx 不因 `lackSuit===null` 跳过。
  - `revealedHands`/`huInfos`/`isOut` 通用；不输出牌墙/RNG/他人手牌。
- `record.ts`：`handTypes = variant==='tdh' || variant==='sx' ? 34 : 27`；其余通用。

### 4.4 room-service

- `rooms.dto.ts`：`CreateRoomDto` 增加 `@IsOptional() @IsObject() sxRules?: Record<string, unknown>`（必须显式声明，否则 ValidationPipe 剥掉；`null` 由 service 拒绝）。
- `rooms.controller.ts`：create 白名单构造 input 时透传 `sxRules`（仅当 `dto.sxRules !== undefined`）；Controller 现有 variant 开关/好友房闸自动覆盖 sx（`山西麻将暂未开放` 由 label 派生）。`rooms.service.create` 校验 `mode==='practice'` 才允许 `sxRules`（非 practice 携带 ⇒ `12012`/`10001`）。
- `rooms.service.ts`：
  - `RoomMeta` 加 `sxRules?: SxRulesInput`；`META_FIELDS` 加 `'sxRules'`；`OPTIONAL_META_FIELDS` 加 `'sxRules'`（旧房缺省）；`writeMeta` 对 sx 写 JSON（`JSON.stringify`），非 sx 写空串；`readMeta` 语义：`undefined`/空串 ⇒ 省略该键（非 sx 旧房/新非 sx 房键集一致），非空且 `variant!=='sx'` ⇒ error + 返回 `null`（坏房），非空且 sx ⇒ `parseMahjongRulesSnapshot(raw)` 校验 `preset==='shanxi'` 后 `toSxRulesInput(parsed)` 归一为 4 键存入 `RoomMeta.sxRules`（坏 JSON/错 preset ⇒ error + `null`）。补旧房缺键/非 sx 空串/非 sx 非空/坏 JSON/错 preset 五组测试。
  - `create()`：错误码统一：`sxRules` 出现在非 sx/非 practice/非麻将，或 `sxRules === null`/非对象 ⇒ `DomainError(ErrCode.BAD_PARAM 10001)`；`parseSxRoomOverrides`/`mergeSxRules` 抛出的 `ProtocolError` 在 service 转 `DomainError(BAD_PARAM 10001)`；DTO 上非对象（字符串/数组）由 Nest ValidationPipe 400 拒绝（与 BAD_PARAM 同码）。当 `gameType==='mahjong' && variant==='sx'`：从 `configCache.mahjongRules('sx')` 取全局默认（失败 ⇒ `10007`），若有 `dto.sxRules` 则 `parseSxRoomOverrides` + `mergeSxRules`，用 `toSxRulesInput` 写入 meta `sxRules`（4 键含 `claimWindowMs`）。匹配建房（无 `sxRules`）也快照全局默认。
  - `toRoomInfo`：仅对 sx 房条件输出 `sxRules?: SxRulesInput`（加入者可见自定义规则；非 sx 键集不变）。
  - `createGameRoom` 透传 variant（sx 匹配）。
- `rooms.start.ts`：
  - 变体 fatal reason 联合加 `'sx_off'`。
  - 读取 rules：sx 房用 `parseMahjongRulesSnapshot(room.sxRules ?? configCache.mahjongRules('sx'))`，若 meta 缺快照可回退全局（正常不会缺）；解析失败走现有 10007 日志/重试；`game.start` 使用该快照；非 sx 原逻辑不动。
  - sbr 闸：`variant !== 'tdh' && variant !== 'sx'`。
- `config-cache.service.ts`：`mahjongSbrGoldEnabled('sx')` 恒 false；`mahjongRules('sx')` 缺键返回 parsed `DEFAULT_SHANXI_RULES`（显式 `preset:'shanxi'`）；存在值必须 `preset==='shanxi'` 否则抛；`entryMultiplier` sx 缺键/坏值回落 10（不回退 xzdd）。
- `match.service.ts` / `message.router.ts` / `ws.gateway.ts`：6 段队列正则 `(xlch|tdh|sx)`；match meta 读侧 `isMahjongVariant` 已通用；指标 `variant` 标签有界枚举加 sx；检查所有 `xlch|tdh` 硬编码点补 sx；`rooms.controller.ts` 入口 variants 通用。
- 结算：`currency/settle.service.ts` 的 `computeMahjongSettlement` 对 sx 事件账逐笔截断/对账通用；补 sx 专项测试（退杠/包牌/多响/抽水）。

### 4.5 config-service / user-service

- `packages/config-service/src/migrations/1799400000000-MahjongSxConfig.ts`（不撞号）：up 种子 11 键（enabled/free/gold/friend/freeBot/goldBot/sbr=false，entryMultiplier=10，rakePercent=0，rules=`DEFAULT_SHANXI_RULES_INPUT`，levels=`MAHJONG_DEFAULT_LEVELS`），`INSERT IGNORE`，version=max(全局 MAX,1)；down 删 11 键。
- `client-config.controller.ts`：`readMahjongVariant('sx')`（entryMultiplier 读自己键、缺/坏回落 10；`readMahjongRules` 对 sx 校验 `preset==='shanxi'` 否则不下发；baseScoreLevels 读 `game.levels.mahjong.sx`；free/gold/friend 读 sx 键）；`variants` 加 `sx`；顶层 `games.mahjong` 仍镜像 xzdd，不泄漏内部键（外层仍 23 键）。
- `user-service/src/rpc/record.rpc.controller.ts`：`invalidMahjongReason` 手牌长度 `(variant==='tdh'||variant==='sx') ? 34 : 27`；错误文案更新含 `xzdd/xlch/tdh/sx`；`persistMahjong` 记录 `variant='sx'` 与 34 位手牌；无新迁移。

### 4.6 admin

- `admin/app.js`：
  - `CONFIG_IA` 麻将组下加 `mahjong-sx` 域（name:'山西麻将'，headerKeys:['game.mahjong.sx.enabled']，tabs：规则 `['game.levels.mahjong.sx','game.mahjong.sx.rules']`、场次 5 键、金币场经济 3 键）。
  - `CONFIG_NOTES` 加 sx 11 键；`GAME_SWITCH_DEFAULTS` 加 `game.mahjong.sx.enabled:false`；`CONFIG_CONTROLS` 加 9 简单键；`STRUCT_KEYS`/`STRUCT_META` 加 sx levels/rules；`CFG_NAV` 加叶；`buildStructCard` gains `else if (key === 'game.mahjong.sx.rules') buildSxRulesJsonEditor(body, ctx, key);`（JSON textarea、非法 JSON 行内红字、保存走统一 `saveRow`）；`buildStructCard` levels 分支加 sx；不改 `buildKeyCard` 特判顺序。
  - `CONFIG_KEYS`/`GAME_SWITCH_KEYS`/`CONFIG_NOTES`/`MAHJONG_NOTE_KEYS` 等静态表同步。
- `admin/index.html`：麻将组左树加 `nav-cfg-mahjong-sx-btn`/`nav-count-mahjong-sx`；`CONFIG_KEYS` 镜像清单加 sx 11 键；`STRUCT_KEYS` 镜像加 2 键；`GAME_SWITCH_KEYS` 等同步。
- `scripts/verify-admin-static.mjs`：计数 148 / active 132 / IA 132 / notes 132 / simple 119 / struct 13 / BOOL 67 / numberKeys 50；主备注「三变体」→「四变体」；麻将组域列表精确为 `mahjong-xzdd,mahjong-xlch,mahjong-tdh,mahjong-sx`；循环补 sx；`MAHJONG_NOTE_KEYS`/`STRUCT_KEYS`/`CFG_NAV`/`GAME_SWITCH_DEFAULTS`/`buildStructCard` levels 断言/`CONFIG_CONTROLS` 断言同步；保留 L1302「`putConfigKey(rulesKey)` 恰 3 处」与 L1282「不存在 `function buildRulesJsonEditor`」等既有断言（新函数命名 `buildSxRulesJsonEditor`，不新增第 4 处 `putConfigKey(rulesKey)`）；新增 sx 域/JSON 编辑器/默认值断言；同步 `admin-mahjong-rules-form-probe.mjs` 等现有探针的硬编码计数（如有）。

### 4.7 客户端

- `apps/client/src/gameModes.ts`：加第四张麻将卡 `{id:'mahjong', variant:'sx', name:'山西麻将', tagline:'全省统一，规则可配置', icon: undefined, description: MAHJONG_SX_RULE_SUMMARY}`。
- `net/rest.ts`：`createRoom` payload 类型加 `sxRules?: SxRoomRulesOverrides`（仅 sx 建房时由调用方带）。
- `stores/game.ts`：`gamePlayable` 增加 `isMahjongVariantPlayable(s.games,'sx',legacy)`；`mahjongRulesByVariant` getter 增加 sx；非默认变体门控/entry/档位通用。
- `composables/useClientConfig.ts`：`isMahjongRulesView` 保持既有守卫（sx 视图保留旧字段，可透传）；`MAHJONG_VARIANTS` 循环自动提取 sx；无改动或仅测试补充。
- `pages/game/game.vue`：
  - `variantField`/`resolveJoinVariant`/`useGameSession.ts` 非默认变体判断已 `!== 'xzdd'` 通用，覆盖 sx。
  - **建房表单**：当 `store.activeGameType==='mahjong' && store.activeVariant==='sx'` 时，在好友房面板「创建房间」上方渲染 `game__sx-rules` 折叠区（class/data 稳定），字段见 D17；初值来自 `store.mahjongRulesByVariant.sx?.sx` 或 protocol `DEFAULT_SX_RULES`；数量校验合法；`tingMode` 关闭时禁用并清空 `baopaiMode`；`createAndJoin` 提交 `sxRules`（仅 sx 且只含表单字段）；未激活 sx 时不发该字段（既有 xzdd/xlch 精确载荷断言不变）。
  - 自定义规则加入前可见：房间列表卡片若 `room.sxRules` 存在，显示一行摘要（如 `报听/缺省/倍数`）或至少 `山西规则` 标签。
- `MahjongBoard.vue`：
  - `isSx` computed；`declaredTing` 徽标优先显示「已报听」（`statusKind` 复用 `ting`，文字「已报听」）；`drawOnly` 对 sx 已报听玩家生效（只能打刚摸的牌）。
  - `playTingTiles` = `view.declareTingTiles`；传给 `MahjongPlayActions`；`onPlayTing` 用选中牌（若在列表）或列表第一张发 `{type:'declareTing', tile}`。
  - `statusText` 对 sx ended 显示「胡牌/流局」（扩展 `isTdh` 分支为 `isTdh || isSx`）；规则摘要按 variant 通用；字牌渲染复用 tdh 路径。
- `MahjongPlayActions.vue`：新增可选 `tingOptions?: Tile[]`、`tingTile?: Tile | null`；**slot1 优先级：`huOption` 存在则渲染胡；否则 `tingOptions.length>0` 渲染「报听」按钮**（`data-slot="ting"`，报听模式下报听前不可能自摸胡，互斥）；按钮仅当 `tingTile` 为选中牌且属于 `tingOptions` 时可用（未选中合法报听牌时 disabled，禁止自动取第一张）；slot2 仍为杠；emit `ting`。busy/disabled 规则同胡。
- `MahjongSettlement.vue`：`isSx` 分支：标题「山西麻将」；endText `win`→胡牌、`wallEmpty`→流局（黄庄）；事件行 `drawRefund`→流局退杠；`fanDetails` items 展示（fan/point 兼容）；表头对 sx 显示「牌型/点数」，`hu.fan` 单元格与兜底事件文案不拼「番」（sx 显示原始数值/`得分`）；`rulesSummary` 对 `rulesPreset==='shanxi'` 输出「山西麻将」且不拼原始英文。
- `pages/history/history.vue`：`MAHJONG_VARIANT_LABEL` 加 `sx:'山西麻将'`；**移除/替换硬编码「四川麻将」**：xzdd 仍显示「四川麻将」（兼容旧测试），其余变体显示 `MAHJONG_VARIANT_LABEL[variant]`（xlch/tdh/sx）；sx 记录：`lackSuit===null` 不显示「未定缺」（显示 `—`）；sx 的 `fan` 单位显示「分」（不拼「番」）；同步 `history-mahjong.test.ts`/lobby 相关精确断言。
- `MahjongBoard.vue` 报听细节：`isSxMyDeclared = isSx && declaredTing[me]`；`lastDrawIndex`/`drawOnly` 对 `huedXlch || isSxMyDeclared` 生效（仅允许打刚摸牌）；`playActionsVisible` 条件不变（play + 当前玩家 + interactive）；`declareTingTiles` 仅传入 `MahjongPlayActions`，选中牌匹配判定见上；补对应测试。
- `composables/useGameSession.ts`/`pages/lobby/lobby.vue`/`pages/table/table.vue`：variant 通用，测试确认 sx 卡片/门控/匹配载荷；`MahjongDecisionTray` 无吃，复用 hu/gang/peng/pass。
- `game/mahjong-claims.ts`/`mahjong-keys.ts`：variant 通用；sx 无吃不受影响。

### 4.8 文档与门禁

- 新增 `docs/games/shanxi-mahjong.md`（本 spec 已落盘草案；最终与实现一致，含默认值、互斥规则、缺门+十三幺边界、报听锁定与托管行为、配置说明）；`docs/games/mahjong.md` 加变体索引链接并更新 §8：**148 键、四变体、默认值表加 sx 列、`mahjong-sx` 子节点、`sx_off` 等**。
- `doc-sync.test.ts`：同步旧 §8 断言（`148`、`四变体`、表格四列默认值正则、旧 12 键仍缺席、`game.levels.mahjong.<v>` 规则不放宽），新增 sx 文档关键字断言（136 张、不能吃、报听、缺门、扣点、7 墩、不做清单、默认值）。
- `tools/conformance/src/lib/mahjong-driver.ts`：variant 类型/发键/驱动支持 `sx`（无缺门/换三张；默认中性规则无报听可直接打；若默认规则 `tingMode=required` 时驱动能 `declareTing`）；`tools/conformance/src/run.ts` 注册 `slice-41-mahjong-sx`（最小链路：开 sx 配置 → 匹配 → 开局视图 136 牌/规则快照 → 驱动终局 → 结算 `variant=sx` 零和 → 配置还原；固定种子/claim 超时推进避免偶发超时）；本地无 Docker 时仅 `build`/`test`/`lint` 并登记未跑原因。
- 机械闸：
  - `slice-07.2-hardening.ts` 的 `ROOM_META_FIELDS` 加 `'sxRules'`（10 字段）及注释/提示同步；`rooms-meta.test.ts`/`rooms.service.test.ts` 中「恰 9 个字段」断言同步为 10。
  - `slice-39`：保留 `MAHJONG_CONFIG_KEYS` 仅 xzdd/xlch 23 键（旧迁移作用域，sx 11 键不被该迁移删除），但 `beforeCount`/`upKeys` 由 `CONFIG_KEYS.length`（148）驱动、down 后计数 138（148−22+12）；同步 137/127 文案与夹具注释，检查 slice-36/38/40 的精确计数/variants 键集。
  - protocol config 键数 148；config-service 各计数/fixtures；admin 计数/IA/notes/controls；client 精确夹具（`MAHJONG_VARIANTS`、`GAME_MODES` 六卡/四麻将卡、variants 对象、`tdh-protocol.test.ts` 四值断言、`client-config.test.ts` variants 键序列、`room-service config-cache 循环`、`lobby-modes.test.ts`、`mahjong-board.test.ts` 等）同步。

## 5. 测试判据

| 层 | 判据 |
|---|---|
| protocol | `MAHJONG_VARIANTS` 四值/parse；`parseMahjongRules({preset:'shanxi'})` 深等 `DEFAULT_SHANXI_RULES`；未知键/类型/越界/`baopaiMode` 互斥拒绝；`jiangMode` 在 `pair<27 && pair%9∈{1,4,7}` 外拒绝（含南/中负例）；`parseSxRoomOverrides` 拒 `fanTable`/顶层键/未知键/非法值/`null`；`mergeSxRules` 嵌套合并；`declareTing` 动作校验；view `declaredTing`/`declareTingTiles` 校验；`mahjongRulesClientView.sx`；规则摘要（含 compact 固定字段）；`parseConfigValue('game.mahjong.sx.rules')` 错 preset 拒；config 键 148 |
| shared | 136 牌发牌/墙；胡牌真值表（标准型含字牌/七对/豪华七对/十三幺/碰碰胡/清一色/字一色/一条龙/龙套龙/将牌 2-5-8 数牌过滤含字牌负例）；fan 最大项/优先级/附加倍率/items 首项；point 点数/门槛/自摸/听牌过滤；报听声明/锁定/只能打摸牌/碰杠禁用/自动报听；缺门否决（含候选胡牌张补回缺门负例）；包牌未听 vs 已听（含多响 payer 集合）；抢杠包三家；一炮多响（含最近赢家 pass 后次近可胡）；杠分三类不乘庄倍率；动态留墩流局/杠阈值（临界 ±1 张）/退杠；`isForcedHu` sx false；`finishMahjong` sx 兜底；`autoSxAction` 终止不软锁；settle 零和/`burn:[]` 等；**性质测试**：随机动作序列牌数守恒（各牌型 ≤4、总数 136）与事件账零和；所有既有 xzdd/xlch/tdh 测试全绿 |
| game-service | sx view：`variant/declaredTing`（全座位）/`declareTingTiles`（仅当前行动者）/`claimsForMe(peng/gang/hu/selfDrawHu)/ting/tingSeats`（required 未报听不广播听牌）/`lastDrawTile`；record 34 位手牌与 `variant='sx'`；`parseMahjongRulesSnapshot` shanxi（含 `claimWindowMs` 保持） |
| room-service | 建房：sx 无覆盖用全局默认含 `claimWindowMs` 快照、带覆盖嵌套合并、非法覆盖/`fanTable`/顶层键/`null` 拒（10001）、非 sx 或非 practice 带 sxRules 拒（12012/10001）；meta `sxRules` JSON 写入/读回/坏 JSON 坏房；`rooms.start` 优先读房间快照（后台改默认/claimWindowMs 不影响已建房）；`sx_off` fatal 文案；6 段队列匹配 sx；`computeMahjongSettlement` sx 事件账/退杠/包牌/多响/抽水零和 |
| config-service | 新迁移 up/down 11 键默认值（1799400000000 不撞号）；`/api/config` `variants.sx` 对称形状/缺键 fail-safe/错 preset 不下发；`client-config` 精确键集与不相撞断言（137→148）/外层 23 键不变/admin 计数更新；fixtures seed 含 sx 11 键 |
| user-service | `invalidMahjongReason` 接受 `sx`+34 位、拒 `sx`+27 位、拒非法 variant、错误文案含 sx；记录写入 variant='sx' |
| client | 第四张卡/门控/规则摘要/compact；建房表单仅在 sx 显示并随 createRoom 提交 `sxRules`（含开关+数值、关闭报听清包牌、不含 `fanTable`）；报听按钮提交 `declareTing`；已报听徽标/只能打摸牌；结算/历史 sx 文案（无原始 shanxi/无误标番）；房间列表自定义规则摘要；既有客户端测试全绿 |
| 机械闸 | config 148 键、admin 计数 132/148、doc-sync、source-boundary/animations 等全绿；全量 `pnpm test`/`pnpm lint`/`pnpm verify:admin`；conformance 编译/单测通过 |

## 6. 错误处理与边界

- **配置缺失/非法**：全局 `game.mahjong.sx.rules` 缺失 ⇒ config-cache 回退 parsed `DEFAULT_SHANXI_RULES`；存在但非法/错 preset ⇒ 解析抛错（建房/开局 `10007`，不静默落 chengdu）；`/api/config` 非法/错 preset 不下发（客户端回退静态文案）。
- **建房覆盖非法**：未知键、`fanTable`、`preset`/`claimWindowMs`、类型错、越界、`baopaiMode` 与 `tingMode` 互斥冲突、`sxRules:null`/非对象 ⇒ `ProtocolError`/`BAD_PARAM 10001`，一步不建房间；`mode !== 'practice'` 或非 sx 带 `sxRules` ⇒ 拒绝。
- **关闸**：`game.mahjong.sx.enabled=false` 默认 ⇒ 新匹配/建房/入座 `12012「山西麻将暂未开放」`；存量票 12007；开局 fatal `sx_off` 取消；进行中局打完。
- **旧客户端/旧房**：无 `sxRules` 字段的旧房非 sx 不受影响；sx 房缺 meta 快照（手改/极端）回退读全局并记录；旧会话无 `declaredTing` 按 false。
- **规则边界**：`declareTing` 非法（未开局/非当前/未听/缺门不满足/重复报听/非 required 模式）一律拒绝；报听后非法弃牌/碰/杠拒绝；点炮在 `allowDiscardWin=false` 无候选且拒绝；缺门/将牌不满足不能胡；point 门槛不满足不能胡；杠阈值不足不能杠；`allowMultiWin=false` 非最近 hu 响应忽略（但最近过牌时次近可胡）；抢杠只抢补杠。
- **僵尸/软锁**：`timeoutSx`/`autoSxAction` 必须能推进任意状态（含报听玩家摸牌只能打摸牌、required 模式自动报听）；claim 超时默认过；不自动碰/杠（人类操作）。
- **资金/记录**：`settleSx` 事件账零和断言；room-service 逐笔截断复用既有路径并由 sx settlement 测试覆盖；最大配置金额处于安全整数范围；记录手牌 34 位由 user-service fail-closed 校验（错长度拒收告警）。
- **回滚**：sx 默认关；回滚前先关 sx 开关、清 sx 6 段队列键（`match:queue:*:mahjong:sx:*`）、再回滚镜像；down 迁移删除 11 键。
- **信息边界**：仅本人手牌明文；牌墙/RNG/机器人内部/他人手牌不出站；`declareTing` 只暴露当前玩家的候选弃牌列表；required 模式下未报听者的听牌状态不进广播 `tingSeats`。

## 7. 风险与对策

| 风险 | 对策 |
|---|---|
| 新变体加入导致旧玩法回归 | 独立 `sx` 模块 + 分派第一行（含 ting/isForcedHu/finishMahjong）；旧分支不动；全量既有测试必绿 |
| 建房自定义规则绕过全局开关/校验 | DTO 显式声明 + controller 白名单 + service 严格 parse/merge（仅 practice）+ 只在创建时快照 4 键 |
| 房间 meta 结构扩展破坏旧房读 | `sxRules` 为 OPTIONAL_META_FIELDS，非 sx 写空串，旧房缺省 undefined；坏 JSON/非 sx 非空判坏房 |
| 报听锁定导致死按钮/软锁/机器人永不胡 | 服务端权威校验 + view 候选 + auto/timeout 自动报听；客户端 slot1 报听按钮与胡互斥 |
| 扣点/包牌/多响支付非零和或重复收 | 统一 `share()` + 事件账 + 零和断言；多响各算一份；来源牌只移除一次；包牌 payer 集合写死 |
| 动态流局阈值与杠补牌边界错 | 单一 `sxGangWallOk`/`drawThreshold` 纯函数，所有摸牌/杠/直杠候选路径共用；真值表覆盖临界 |
| 配置/后台/客户端精确断言大量更新 | 每切片同步机械闸；`verify:admin`、各包测试作为完成判据；逐项旧锚点清单 |
| 建房表单提交非法组合（包牌+不报听） | 前端在 tingMode 关时禁用/清空 baopai；服务端仍严格拒绝 |
| 34 位手牌记录兼容 | 复用 tdh 已扩列；user-service 按 variant 校验长度；旧 27 位行不变 |
| 客户端/规则视图暴露误改牌型表 | 客户端视图 `fanTable` 只读展示；建房 DTO 白名单拒绝 `fanTable` 并测试 |

## 8. 涉及文件（预估）

- 文档：`docs/games/shanxi-mahjong.md`（新）、`docs/games/mahjong.md`（§8 更新）、本 spec、后续 plan。
- protocol：`mahjong/{variant,sx-rules,rules,actions,types,client-view,rule-summary,index}.ts`、`config.ts`、`validate.ts` 及测试。
- shared：`mahjong/{session,actions,claims,ting,settle,doc-sync.test}.ts`、`mahjong/sx/*`、`index.ts` 及测试。
- game-service：`games/mahjong/{runtime,view,record}.ts` 及测试。
- room-service：`rooms/{rooms.dto,rooms.controller,rooms.service,rooms.start}.ts`、`config/config-cache.service.ts`、`match/match.service.ts`、`gateway/message.router.ts`、`gateway/ws.gateway.ts`、`currency/settle.service.ts`、`metrics` 及测试/桩。
- config-service：`migrations/1799400000000-MahjongSxConfig.ts`、`config/client-config.controller.ts` 及测试/fixtures。
- user-service：`rpc/record.rpc.controller.ts`、`records/records.service.ts` 及测试。
- admin/scripts：`admin/app.js`、`admin/index.html`、`scripts/verify-admin-static.mjs`。
- client：`gameModes.ts`、`net/rest.ts`、`stores/game.ts`、`composables/{useClientConfig,useGameSession}.ts`、`pages/{game/game,lobby/lobby,history/history,table/table}.vue`、`components/table/mahjong/{MahjongBoard,MahjongPlayActions}.vue`、`components/MahjongSettlement.vue`、`game/mahjong-*.ts` 及测试。
- conformance：`lib/mahjong-driver.ts`、`run.ts`、`slices/slice-41-mahjong-sx.ts`（新）、既有 slice 计数同步。

## 9. 审查记录

### 9.1 第 1 轮：设计 spec 对抗审查（2026-12-18，独立 reviewer）

| 级别 | 发现 | 处置 |
|---|---|---|
| 阻断-1 | `jiangMode='twoFiveEight'` 的 `type%9∈{1,4,7}` 会放行字牌（28 南、31 中） | D8/§3.2 #7/§4.2 改为 `pair < 27 && pair % 9 ∈ {1,4,7}`；补字牌负例真值表 |
| 阻断-2 | 房间快照丢 `claimWindowMs`，`rooms.start` 无法构造权威规则；`DEFAULT_*` 形状/缺键回退未定义 | D5 定义 `SxRulesInput` 4 键完整快照（含 `claimWindowMs`）；`rooms.start` 用 `parseMahjongRulesSnapshot(room.sxRules)`；明确 `DEFAULT_SHANXI_RULES`（完整）与 `DEFAULT_SHANXI_RULES_INPUT`（4 键）；缺键回退 parsed 默认 |
| 阻断-3 | `tingTiles/tingResult/isTing` 签名无 variant；`view.ts` `lackSuit===null` 跳过 sx 听牌；`isForcedHu`/`finishMahjong` 未分派 | D12/§4.2/§4.3 逐项列明分派（ting 按 `rules.sx`/preset 分派；`isForcedHu` sx false；`finishMahjong` sx 兜底；view 放行 sx 并计算 ting/tingSeats） |
| 阻断-4 | 报听 required 下自动/托管/机器人永不报听永不胡；point 听牌门槛未决；缺门听牌未含候选胡牌张 | D6 增加自动报听（tileType 升序首个合法候选）；D7/D9 明确 point 过滤与「候选胡牌张加入后 14 张全牌」缺门判定；§3.2/§5 真值表 |
| 阻断-5 | `STRUCT_KEYS` 路由冲突（`sx.rules` 进 buildStructCard 无编辑器）；verify-admin 硬编码与 doc-sync 旧断言未列 | D14 改为 `buildStructCard` 增 `buildSxRulesJsonEditor`；§4.6/§4.8 逐项列 verify-admin 旧字面量/循环/notes/域列表与 doc-sync 旧段落修订 |
| 高-1 | `parseMahjongRules` 缺 preset 与 key 匹配校验 | D13/§4.1/§4.4/§4.5 增加 sx 键强制 `preset==='shanxi'`（错 preset 拒/不下发/10007）；`mergeSxRules` base 校验 |
| 高-2 | `sxTingTiles` 缺门与听牌可胡性不一致 | 并入 D7/D9 处置（14 张全牌判定 + point 可达性过滤） |
| 高-3 | `parseMahjongRules({preset:'shanxi'})` 旧字段继承 chengdu | D2/§4.1 明确中性旧字段底（lastFourForcedHu/exchangeThreeEnabled/huazhuMode/chajiaoEnabled/空番表） |
| 高-4 | `tingSeats` 在 required 模式泄漏未报听听牌 | §4.3 明确 required 下只广播 `declaredTing===true`；none 才按 isTing；加测试 |
| 高-5 | 包牌已报听+多响 payer 歧义；截胡假按钮；庄倍率是否作用杠分 | D10/§3.4 明确 payer 为除该赢家外全部三家；多响只取已响应 hu 中最近者（最近过牌次近可胡）；杠分不乘庄倍率 |
| 高-6 | 直杠候选/执行动态阈值、claim/rob 窗口状态约定、补杠窗口 currentPlayer/lastDraw、lastDraw 限制 | D11/§3.2 #4/§3.5/§4.2 写死共用 `sxGangWallOk`/阈值；沿用 `state='claim'` + `claim:N`/`rob:N`；`currentPlayer` 保持杠家；暗/补杠要求 `lastDraw?.seat===seat` |
| 高-7 | `sxRules` 未限 practice、`null` 被 `@IsObject` 放行、加入前不可见、最坏金额界 | D4/§4.4/§4.7 限制 `mode='practice'`、拒绝 `null`/非对象；`RoomInfo` 对 sx 条件输出 `sxRules` 并在客户端房间列表显示摘要；§3.4 给出最坏金额界并补最大配置结算测试 |
| 高-8 | 客户端遗漏：history 硬编码「四川麻将/未定缺/N 番」、结算 rulesPreset 原样英文、items 首项、PlayActions 槽位冲突 | §4.7 明确 history 变体标签/隐藏未定缺/点单位、结算 `shanxi→山西麻将`、items 首项、slot1 报听与胡互斥（报听前无胡） |
| 高-9 | `declaredTing` 输出条件矛盾；`ClientGameConfig.variants` 缺 sx；`MahjongRulesClientView` sx 形状/守卫 | §4.1 明确 `declaredTing` 全座位全阶段输出、`declareTingTiles` 仅当前行动者；`config.ts variants.sx`；sx 视图保留旧字段+`sx` 深拷贝，守卫不变 |
| 高-10 | 「不暴露牌型表」范围歧义 | D17/§4.1 明确：不可编辑/不可覆盖（D4 白名单拒 `fanTable`）；客户端视图/规则摘要可只读展示；表单静态默认来自 protocol `DEFAULT_SX_RULES` |
| 高-11 | 缺性质测试/room 结算测试/user fixture/conformance 可选/旧精确锚点遗漏 | D18/§5 增加牌数守恒与零和性质测试、自动决策终止测试、room-service `computeMahjongSettlement` sx 用例、user-service sx 用例、slice-41 必做、旧锚点逐项列出 |
| 低-1..8 | 命名/错误文案/view 校验/读侧边界/compact 文案/client 默认源/settlement 空字段/文档同步 | 均在 §4.1/§4.4/§4.7/§4.8/§5 明确（`assertOptionalMahjongVariant` 文案由枚举生成；compact 固定字段；`settleSx` 空字段形状；非 sx 非空 sxRules 判坏房；静态默认从 protocol 导入；doc-sync 同步旧段落） |

**结论**：所有阻断项与高优先级项已处置；修订后（v0.2）进入实现计划与计划对抗审查。

### 9.2 代码审查记录（独立 reviewer，范围 `226a3db..fc322e7`）

| 级别 | 发现 | 处置 |
|---|---|---|
| Critical | 无 | — |
| Important-1 | `parseSxRules` 放行 `sx:null`，损坏配置/房间静默归一默认 | 仅 `undefined` 回落默认；`null` 抛 `ProtocolError`；补协议与 `readMeta` 负例测试 |
| Important-2 | `sxTingTiles` 未计入副露已占用牌张，可出现“死听/报听” | 枚举时把手牌+副露合并计数，`>=4` 跳过；补副露满 4 张回归测试 |
| Important-3 | conformance driver 未实现 sx 报听/已报听打摸牌，slice-41 可能假绿 | driver 支持 `declareTingTiles`→`declareTing` 与已报听只打 `lastDrawTile`；补 driver 单测；slice-41 显式设置并还原中性 sx 规则快照 |
| Minor-4 | 扣点模式抢杠 items 无“抢杠胡”标记，结算显示点炮 | point 模式抢杠 items 追加 `抢杠胡×1`；补测试 |
| Minor-5 | 牌桌胡牌播报对 sx 固定显示“N 番” | sx 改为“得分 N” |
| Minor-6 | 历史页 sx 缺门列显示空串而非 `—` | 改为 `—`；补 history sx 测试 |
| Minor-7 | `parseSxRoomOverrides` 显式 `undefined` 字段覆盖默认 | 跳过 `raw === undefined`；补测试 |
| Minor-8 | `rooms.start` sx 缺快照回退全局时未写回 meta | 新增 `RoomsService.setSxRulesSnapshot`，回退时写回 4 键快照 |
| Minor-9 | 测试遗漏（分派入口/副露死听/driver 报听/config-cache 循环） | 补 `checkHu/tingTiles/isTing/isForcedHu/claimCandidates/finishMahjong` 分派、副露死听、driver 报听、config-cache `sx` 循环测试 |
| Minor-10 | 文档/注释残留与 tie-break 顺序 | 更新 `client-protocol.md`、`run.ts`/driver 注释；`sxScoreBestHand` 并列改为按固定 `FAN_PRIORITY` 裁决 |

**验证补充**：修复后复跑 protocol 430、shared sx 17、room-service 相关 69、conformance 62、client 相关 18 + 全量（2152 通过 / 既有 app-endpoint 环境性失败）、`verify-admin-static` 810；lint 全绿。
