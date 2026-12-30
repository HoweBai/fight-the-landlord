# 四川麻将（血战到底 / 血流成河）规则（唯一规则来源）

> 本文是玩家可读规则 + 实现/测试的唯一规则来源。代码与本文件冲突时以本文为准，并由
> `packages/shared/src/mahjong/doc-sync.test.ts` 锁住关键口径。
> 设计裁决见 `docs/superpowers/specs/2026-10-28-sichuan-mahjong-design.md`；
> 血流成河（§3A）设计裁决见 `docs/superpowers/specs/2026-11-25-mahjong-xlch-parallel-design.md`。

## 1. 用牌与人数

- 4 人；108 张：万/筒/条各 1–9，每种 4 张；无字牌、无花牌。
- 不能吃，只能碰/杠。
- 座位顺序 0→1→2→3（下家）。

## 2. 发牌与开局（唯一时序）

1. 洗牌 108；每家 **13 张**（庄家也 13）。
2. **换三张**（配置 `exchangeThreeEnabled`，默认开）：
   - 每家选 **3 张同花色**；某花色不足 3 张不能选。
   - 红中变体 `hz.hongzhong.exchangeable=true` 时红中可参与换三张：非红中牌仍须同花色，红中可补任意花色（3 张全红中亦可）；`exchangeable=false`（默认）仍仅数牌同花色。
   - 全部选完后按方向同时交换：下家/上家/对家；默认随机（掷骰），可配固定方向。
   - 交换后仍 13 张。
3. **定缺**：每家选一门缺。
   - 3 门 ⇒ 任选；2 门 ⇒ 第三门强制；1 门 ⇒ 在另两门中选。
   - 定缺后**必须先打完缺门牌**才能打其他花色；**不能碰/杠缺门牌**；手里有缺门牌不能胡。
4. 庄家摸第 **14** 张，进入摸打。
- 牌墙：108 − 52 = 56；庄家摸第 14 张后余 55。
- 摸牌/杠后补牌都从**牌墙前部**取（川麻口径）。

## 3. 摸打与响应

- 当前玩家摸牌后可：自摸胡、暗杠、补杠、出牌。
- 出牌后开 **claim 窗口**：其他未胡玩家可 **胡/杠/碰/过**。
- 优先级：**胡 > 杠 > 碰 > 摸牌**；同级按点炮者之后最近座位。
- **一炮多响**：多个胡 claimant 同时成立；点炮者分别付每个赢家。
- **抢杠胡**：只抢补杠（弯杠），暗杠不可抢；被抢则杠无效、杠分退回。
- **杠上花**：杠后补牌自摸，算自摸。
- **杠上炮**：杠后打出的牌被胡；杠分按 `gangTransfer` 转给胡牌者或退回。
- **过水**：同一张牌过胡后，自己摸牌前不能再胡同一张；`sameTileOrHigherFan` 时加番可胡。
- **最后 4 张**：`wallCount <= 4` 时能胡必胡（自摸自动胡，点炮不可过）。
- **牌墙空**：最后一次摸牌后的弃牌仍开 claim 窗口；窗口结算完无人胡才荒庄。
- 牌墙余量 0 时不能再杠（补牌无牌可取）。
- **已胡者**退出后续所有支付/收取；其手牌公开；剩余玩家继续，直到 3 家胡或牌墙空。

## 3A. 血流成河（`variant='xlch'`）

血流成河是平行玩法（`variant='xlch'`）：流程 = 血战到底 + 胡后不退场、继续摸打、可多次胡。
除本节差异外，其余口径（§2 发牌/换三张/定缺、§3 摸打与响应、§4 番型计分、§5 杠）同血战。

1. **开局**：时序与血战相同（换三张 → 定缺 → 庄家摸第 14 张）。
2. **胡后不退场**：手牌**冻结**（自摸胡把胡牌移出；点炮/抢杠胡不收牌）；之后每回合摸 1 张、
   **只能打出刚摸的这张**（弯杠后打补牌）；可继续自摸/点炮/抢杠胡，**可多次胡**。
3. **胡后限制**：**不能碰、不能直杠、不能暗杠；可以弯杠**（弯杠后补牌，仍可被抢）。
4. **支付**：已胡者**照付**自摸/杠分、可被点炮；**可弯杠收款**（他人付杠分）；
   **不参与花猪/查大叫/荒庄退税**（双向：不赔、不收、退税收款侧也不含已胡者）。
   局中的呼叫转移/杠上炮照常参与。
5. **结束**：**仅牌墙摸完**；`liuju` 仅当**无赢家**时为 true（有赢家不显示荒庄）。
6. **亮牌**：已胡者手牌**公开**（冻结手牌）。
7. **下家摸牌**：点炮胡后**放炮者下家**摸牌；自摸胡后胡牌者下家摸牌；抢杠胡后被抢者下家摸牌。
8. **同口径**：抢杠、过水、最后 4 张能胡必胡、海底、呼叫转移与血战一致。

## 3B. 红中变体（红中血战到底 / 红中血流成河）

红中变体为独立玩法 `xzdd_hz`（红中血战到底）与 `xlch_hz`（红中血流成河），规则对象固定 `preset='chengdu_hz'` 并携带 `hz` 四组配置；默认暗上线（`enabled=false`）。除本节差异外，发牌/摸打/响应/杠/结算口径沿用血战（§2/§3/§4/§5）；`xlch_hz` 另沿用 §3A 血流成河。

### 3B.1 牌堆与编码

- **112 张** = 108 张数牌（万/筒/条 1–9 各 4 张）+ 4 张红中 `{s:4,r:1}`；发牌 4×13 后余 **60 牌墙**（庄家摸第 14 张后 59）。
- 红中手牌/记录使用 **34 位**编码（牌型 31 为红中）；记录 `variant` 保留 `xzdd_hz` / `xlch_hz`，`gameType='mahjong'`。
- 红中不属于万/筒/条：定缺、花猪与换三张花色统计忽略红中，红中不参与定缺选择。

### 3B.2 流程与换三张

- **换三张**（`exchangeThreeEnabled` 默认开）：`exchangeable=false`（默认）沿用 3 张同花色数牌；`exchangeable=true` 时非红中牌仍须同花色，红中可补任意花色（3 张全红中亦可）。协议层只校验恰好 3 张合法四川数牌或精确红中，同花色/红中允许性/手牌归属由引擎 `validateExchangePick(hand, tiles, rules)` 权威校验；`exchangeHands` 实体转移红中。
- **定缺**：同 §2；红中不参与定缺；定缺后必须先打完缺门牌，缺门牌不能碰/杠/胡。
- **流程**：`xzdd_hz` 沿用血战到底（3 家胡或牌墙摸空）；`xlch_hz` 沿用 §3A 血流成河（胡后不退场、摸一打一、可多次胡、仅牌墙摸完终局）。

### 3B.3 `hz` 四组配置（15 项）与默认值

| 组 | 配置 | 默认 | 语义 |
|---|---|---|---|
| 红中相关 | `hz.hongzhong.discardable` | `true` | 红中可打出；`false` 时红中不可主动打出，若手中无非红中合法弃牌则红中兜底可打（`xlch_hz` 已胡摸红中可改打任意非红中，仅红中兜底） |
| 红中相关 | `hz.hongzhong.discardHuable` | `false` | 打出的红中可被点炮胡（含杠后补红中弃牌杠上炮）；需 `discardable && asWinningTile` |
| 红中相关 | `hz.hongzhong.discardMeldable` | `false` | 打出的红中可被天然红中碰/直杠（字牌副露）；需 `discardable && meldable` |
| 红中相关 | `hz.hongzhong.meldable` | `false` | 天然红中可碰/杠/暗杠/补杠（字牌副露 `effectiveType=31,wildcardCount=0`）；手牌内仍作癞子参与胡牌分解 |
| 红中相关 | `hz.hongzhong.exchangeable` | `false` | 红中可参与换三张补任意花色；默认 `exchangeable=false` 仅数牌同花色 |
| 癞子相关 | `hz.wildcard.substituteLackSuit` | `false` | 手牌分解红中可代缺门牌；碰/杠响应永远不能代缺门牌 |
| 癞子相关 | `hz.wildcard.allowOverFour` | `true` | 允许代位后手牌+副露有效牌同型超过 4 张；关闭则任一同型有效牌 ≤4 |
| 癞子相关 | `hz.wildcard.asWinningTile` | `true` | 红中可作胡牌张总闸（自摸/点炮/抢杠；点炮另受 `discardHuable`） |
| 癞子相关 | `hz.wildcard.useInClaims` | `false` | 红中可替任意非缺门数牌参与碰/直杠；天然同型优先、红中补足，副露记 `effectiveType/wildcardCount/claimedTile` |
| 番型相关 | `hz.fan.effectivePatterns` | `true` | 清一色/带幺九/将对/全 258/对对胡按有效牌判定；关闭时含癞子代位的分解排除（天然红中字牌副露仍计对对胡）；断幺九的 `hasTerminalTile` 同步改天然数牌口径；七对由 `sevenPairsWithWildcard` 独立控制 |
| 番型相关 | `hz.fan.sevenPairsWithWildcard` | `true` | 七对允许红中补对；关闭时含红中手牌不能走七对（天然七对不受影响） |
| 番型相关 | `hz.fan.wildcardRoot` | `false` | 红中代位凑成的四张有效牌计入根（默认无根）；天然四张/天然杠仍按原根口径 |
| 番型相关 | `hz.fan.wildcardLongQiDui` | `false` | 红中补四张计入龙七对（默认无龙七对）；`dragonCount` 独立于根 |
| 番型相关 | `hz.fan.goldenWaitMode` | `natural` | 金钩钓：`off` 恒否；`natural` 仅天然胡牌张在将；`effective` 额外允许红中作将/红中胡牌张 |
| 其余规则 | `hz.other.tingIncludesRedDragon` | `true` | 听牌/提示/查叫/退税是否把红中列为胡张（四端口同源） |

- **`natural` 金钩钓**：`allPungs && 胡牌张为天然牌 && pair === tileType(winningTile) && pairNaturalCount >= 1`；自摸红中不成立。
- **根/龙七对**：`naturalQuads`（天然四张）+ `naturalKongs`（`rootIncludesKong` 时天然数牌杠）+ `wildcardRoot` 时 `wildcardQuads`；`dragonCount` 按 `wildcardLongQiDui` 计算七对四张型（每型最多 1），`longQiDui`/`qingLongQiDui`/`shuangLong`/`sanLong` 由其驱动；`rootsForFan = max(0, rootCount - (longBase ? 1 : 0))`。
- **副露**：癞子替牌副露使用 `effectiveType`（0..26）、`wildcardCount`（1..3）与可选 `claimedTile`；天然红中字牌副露 `effectiveType=31,wildcardCount=0`；普通天然数牌副露两字段缺省。补杠按 `effectiveMeldType` 匹配并保留字段。
- **交互边界**：`discardable=false` 时红中不可主动打出（仅红中可打兜底）；`discardHuable=false && discardMeldable=false` 时红中弃牌不开 claim 窗口、不写 `passedHu`、不挂 `gangShootSeq`；抢杠红中仅受 `asWinningTile` 控制；红中作胡牌张受 `asWinningTile`/`discardHuable` 门控；`tingIncludesRedDragon=false` 时测听/查叫/退税四端口统一按未听（实际胡牌仍按 `asWinningTile`）。
- **后台**：红中两变体使用 `HZ_RULES_FORM` 四组（红中相关 / 癞子相关 / 番型相关 / 其余规则）+ 四川顶层字段与三张番表；依赖关系（`discardHuable ⇒ discardable && asWinningTile`；`discardMeldable ⇒ discardable && meldable`）前后端校验；保存固定 `preset='chengdu_hz'` 并保留 `hz`/`rulesVersion`/未知字段，重置按 `chengdu_hz` 预设；服务端 `parseHzRules` 严格校验未知键/类型/枚举/依赖。
- **暗上线与发布**：两变体种子及默认配置保持 `enabled=false`、`exchangeable=false`；开启须按发布顺序：先升级全部服务（含 `game-service`/`room-service`/`user-service`/`api-gateway`/`config-service`/后台），再按运营确认开启；旧客户端无新卡/不带新 variant/队列隔离。回滚先关闭变体开关并等待在途局结束，再逆序回滚服务。**S7 已完成**：客户端完整交互、后台章节、文档与 conformance 收口均已完成。

## 4. 番型与计分

> **变体口径**：血流成河（§3A）只改流程，**不改番表/封顶/自摸加成**；两变体共用本节的番型与计分。

### 4.1 默认 `chengdu` 口径

展示文案来自 protocol 的 MAHJONG_FAN_INFO；语义以本文 + 引擎实际行为为准。

- 平胡 = 1 番（×1 底）；每 +1 番翻倍；默认封顶 **6 番 = 32× 底**。
- 主番取**单一最高命名番**，不把被取代的组成番相加；另加番只叠加。
- 并列主番按 `NAMED_PRIORITY`：
  `清龙七对 > 清七对 > 清幺九 > 龙七对 > 清对 > 将对 > 清一色 > 带幺九 > 七对 > 对对胡 > 平胡`。

| 主番 | 番 | 说明 |
|---|---:|---|
| 平胡 | 1 | 基础 |
| 对对胡 | 2 | 4 副刻子/杠 + 将 |
| 清一色 | 3 | 单一花色 |
| 带幺九 | 3 | 每副牌都含 1/9 |
| 七对 | 3 | 7 个对子 |
| 清对（清碰） | 4 | 清一色 + 对对胡；取代二者 |
| 将对 | 4 | 全 2/5/8 的对对胡；取代对对胡 |
| 龙七对 | 5 | 七对含 1 个四张；取代七对；该四张不计根 |
| 清七对 | 5 | 清一色 + 七对；取代二者 |
| 清幺九 | 5 | 清一色 + 带幺九；取代二者 |
| 清龙七对 | 6 | 清一色 + 龙七对；取代三者；定义四张不计根 |
| 天胡/地胡 | 6 | 可选主番，`optionalFans` 默认 0 关闭；后台配 >0 启用。天胡=庄家第一手自摸（无弃牌/无杠/无胡/非杠后补牌）；地胡=闲家胡庄家本局第一张弃牌（无杠/非抢杠）。成立时只算该主番 |

**另加番**：杠上花 +1、杠上炮 +1、抢杠胡 +1、金钩钓 +1、根 +1/根；
自摸默认 `addBase`（每家多付 1×底），可配 `addFan`（番 +1）或 `none`。
断幺九/海底/每杠/双龙七对/三龙七对/十八罗汉默认 0，配置可开。

- **根**：四张相同且**未杠**；`rootIncludesKong=false`。龙七对/清龙七对的定义四张不算根。
- 多个分解取最终番最大者；并列按 `更高主番 → 更多根 → 更少杠 → 分解键字典序`。

### 4.2 `sbr` 预设（官方竞赛近似）

- 封顶 **3 番 = 8 分**；`fanBase=0`，倍率 = `2^fan`。
- 番：根 1/组（**含杠**）、碰碰胡 1、金钩钓 1（+碰碰胡 1）、清一色 2、七对 2、
  杠上花 1、杠上炮 1、抢杠 1、海底 1。
- 自摸 `addPoint`：每家付 `倍率×底 + 1×底`。
- 无换三张；无呼叫转移（杠后点炮退回杠分）；花猪 48 分 burn（对手不得分）；
  退税仅杠者荒庄未听；过水同张。
- 未拿到 T/TFMJ 01-2024 全文前，对外称“SBR 预设（近似）”。

## 5. 刮风下雨

| 杠型 | 默认支付 |
|---|---|
| 直杠（明杠） | 点杠者付 2×底；可选「家家有」= 2×点杠者 + 其余未胡每家 1×底 |
| 补杠（弯杠） | 其余未胡每家 1×底；必须摸到第四张后立即补杠；被抢杠取消并退回 |
| 暗杠（下雨） | 其余未胡每家 2×底；不可抢 |

- 已胡者不付任何杠分（血战口径）。
- 血流成河（§3A）：已胡者**照付**杠分、**可弯杠收款**；**不可碰/直杠/暗杠**。
- 杠上炮：`gangTransfer='toEachWinner'` 时本次杠分转给每个赢家；
  `'split'` 时均分（余数按座位升序）；`'none'` 时退回原付款人。
- 同一笔杠分只能转移或退回一次。

## 6. 荒庄

1. **花猪**：手里仍有缺门牌（三门/未打完缺门）。
   - `payEach`（chengdu 默认）：赔 `huazhuPayees`（默认 `active`：未胡且非花猪）
     `封顶倍 × 底`；并退税；不参与查叫。
   - `burn48`（sbr）：付 `48 × 底` 到系统 burn，对手不得分；并退税。
2. **查大叫**：未听牌者赔每个听牌者 `该听牌者最大可胡番`（封顶）；花猪不参与。
   `chajiaoAllSameState` 已废弃（两档在“同状态”下无可观测差异，协议兼容保留、后台与好友房不再展示）。
3. **退税**：
   - `nonReadyAll`（chengdu 默认）：未听牌者（含花猪）退回**尚未转移**的杠分；
   - `kongDeclarerOnly`（sbr）：仅杠者荒庄未听退回**尚未转移**的杠分。
4. 呼叫转移已转出的部分不再退（避免双付）。
5. **血流成河**：墙空终局时花猪/查叫/退税**只作用于未胡者**；已胡者不赔、不收，也不出现在
   退税的收款侧；已胡者已收付的杠分在**局中即终局**，荒庄不再退回（不是「不进不出」）。见 §3A。

## 7. 超时与托管

- 换三张超时：选张数最少的花色（并列按万→筒→条），取 3 张。
- 定缺超时：3 门选张数最少；2 门选缺门；1 门按万→筒→条先者。
- claim 超时：过（强胡时=胡）；`timeoutCount` 对每个 pending 座位记。
- 托管：只触发本人自动动作，不改共享窗口 deadline。
- 超时/托管/机器人共用 `decideMahjongAutoAction`。
- 血流成河：已胡者的自动决策 = **打刚摸的那张牌**；其 claim 自动决策 = 胡/过（见 §3A）。

## 8. 配置键（七变体完整平行）

麻将配置域是**完整平行**的七套（2026-12-19 新增红中血战 `xzdd_hz` / 红中血流 `xlch_hz`；2026-12-28 新增二人麻将 `ermj`）：全平台配置键共 **222** 个，其中麻将域 103 键 = 域总闸
`game.mahjong.enabled`（七变体共用）+ 每变体 11 键 × 7 + 成都四变体换三张大厅选项 4 键 + 广东推倒胡二人场开关 1 键（`game.mahjong.tdh.twoPlayerEnabled`）+ 麻将风控阈值 20 键（全局 `game.mahjong.risk.winRateThreshold` / `minGames` + 按人数 `player2` / `player4` 各两键 + 按变体 `game.mahjong.risk.<v>.winRateThreshold` / `minGames` 七变体各两键；回退链：变体键 → 对应人数键 → 全局麻将键 → 斗地主键 → 默认，非法值回落代码默认不向下回退；变体键缺失时按人数键生效）（`<v>` = `xzdd` 血战到底 /
`xlch` 血流成河 / `xzdd_hz` 红中血战到底 / `xlch_hz` 红中血流成河 / `tdh` 广东推倒胡 / `sx` 山西麻将 / `ermj` 二人麻将；`tdh` 规则口径见 `docs/games/guangdong-tuidaohu.md`，
`sx` 规则口径见 `docs/games/shanxi-mahjong.md`，`ermj` 规则口径见 `docs/games/ermj.md`；红中变体规则使用 `preset='chengdu_hz'` + `hz` 四组配置，默认暗上线种子 `enabled=false`；S2 已完成核心引擎（癞子分解/番型/计分/听牌/结算）、S3 已完成红中交互（弃牌兜底/弃牌响应/抢杠/听牌门控）、S4 已完成 useInClaims 副露、S5 已完成红中字牌副露（碰/杠/暗杠/补杠）、S6 已完成 exchangeable 换三张红中（协议形状放宽/引擎权威校验/出站/客户端选牌）、S7 已完成客户端/后台/文档/conformance 收口），默认暗上线，开启须按发布顺序（先升级全部服务/网关/后台）。


旧 12 个共用键已由迁移 `1799000000000` 删除，不再是现行键。

**换三张大厅选项（2026-12-21）**：成都四变体各有一个 `game.mahjong.<v>.exchangeThreeSelectable`（`v` = `xzdd`/`xlch`/`xzdd_hz`/`xlch_hz`，严格 boolean，默认 `false`）。开启后玩法页（开始游戏前）展示「换三张 开/关」分段选项（参考跑得快人数控件，不在大厅玩法列表内）；服务端按 `exchangeThree` profile 生成规则快照（覆盖 `rules.exchangeThreeEnabled`），默认选择值取该变体规则视图的 `exchangeThreeEnabled`。红中两变体仍遵守默认关闭/发布顺序门禁。

**后台「换三张模式」四态合并（2026-12-21）**：后台成都四变体的规则卡内把 `rules.exchangeThreeEnabled` 与 `game.mahjong.<v>.exchangeThreeSelectable` 合并为单个「换三张模式」四态控件（底层两个配置键不变）：`固定关（不换三张）` / `固定开（始终换三张）` / `玩家可选（默认关）` / `玩家可选（默认开）`。固定开/关时玩法页不显示选项；玩家可选时玩法页开始游戏前显示开/关且默认值为括号内选项。selectable 键不再单独渲染为简单行，搜索命中该键会落到对应规则卡。

| 键 | 默认 | 说明 |
|---|---|---|
| `game.mahjong.enabled` | `false` | 域总闸（七变体共用）：关 ⇒ 七变体一起关；新入口 12012、存量票暂停保留、在途局打完 |

每变体 11 键（`<v>` = `xzdd` / `xlch` / `xzdd_hz` / `xlch_hz` / `tdh` / `sx` / `ermj`，七套独立读写；xlch/tdh/sx/xzdd_hz/xlch_hz/ermj 种子暗上线 `enabled=false`）：

| 键 | xzdd 默认 | xlch 默认 | xzdd_hz 默认 | xlch_hz 默认 | tdh 默认 | sx 默认 | ermj 默认 | 说明 |
|---|---|---|---|---|---|---|---|---|
| `game.mahjong.<v>.enabled` | `true` | `false` | `false` | `false` | `false` | `false` | `false` | 变体开关（xzdd 缺键默认开、其余变体缺键默认关；红中两变体默认暗上线，按自身键读取；存在非法值 ⇒ false） |
| `game.mahjong.<v>.freeRoomEnabled` | `false` | `false` | `false` | `false` | `false` | `false` | `false` | 免费场 |
| `game.mahjong.<v>.goldRoomEnabled` | `false` | `false` | `false` | `false` | `false` | `false` | `false` | 金币场 |
| `game.mahjong.<v>.friendRoomEnabled` | `false` | `false` | `false` | `false` | `false` | `false` | `false` | 好友房 |
| `game.mahjong.<v>.freeBotFillEnabled` | `false` | `false` | `false` | `false` | `false` | `false` | `false` | 免费场机器人补位 |
| `game.mahjong.<v>.goldBotFillEnabled` | `false` | `false` | `false` | `false` | `false` | `false` | `false` | 金币场机器人补位 |
| `game.mahjong.<v>.entryMultiplier` | `10` | `10` | `10` | `10` | `10` | `10` | `10` | 入场门槛倍率（金币门槛 = 底分 × 本变体倍率；xlch 缺键回落 xzdd 倍率 → 10；tdh/sx/红中变体缺键/坏值 → 10） |
| `game.mahjong.<v>.rakePercent` | `0` | `0` | `0` | `0` | `0` | `0` | `0` | 结算抽水百分比（0–50；缺键/越界 ⇒ 0，不回退另一变体） |
| `game.mahjong.<v>.sbrGoldEnabled` | `false` | `false` | `false` | `false` | `false` | `false` | `false` | 金币场是否允许 SBR 预设规则（tdh/sx 无 SBR，恒不生效） |
| `game.mahjong.<v>.rules` | 成都默认 | 成都默认 | `chengdu_hz` 默认 | `chengdu_hz` 默认 | `tuidaohu` 默认 | `shanxi` 默认 | `ermj` 默认 | 变体规则对象（见下方规则字段表）；七变体各一份、可独立改；红中变体须 `preset='chengdu_hz'` 且含 `hz`，二人麻将须 `preset='ermj'` 且含 `ermj` |
| `game.levels.mahjong.<v>` | 默认四档 | 默认四档 | 默认四档 | 默认四档 | 默认四档 | 默认四档 | 默认四档 | 该变体档位表（默认 15/80/480/1200，台费 0） |

**变体不在 `game.mahjong.<v>.rules` 内**：变体由房间/匹配维度决定（`RoomInfo.variant`、队列键、
会话 `session.variant`）；开关/场次/补位/倍率/抽水/SBR/档位/规则全部按变体键取，
`rules` 里没有 `variant` 字段。

**规则字段**（`game.mahjong.<v>.rules`，四川变体各一份；可选 `chengdu` / `sbr` 预设，
表中两列为预设默认值；`tdh` 预设为 `tuidaohu`，字段见 `docs/games/guangdong-tuidaohu.md` §8）：

| 键 | chengdu | sbr |
|---|---|---|
| `preset` | `chengdu` | `sbr` |
| `fanCap` | 6 | 3 |
| `fanBase` | 1 | 0 |
| `scoringPolicy` | `named` | `additive` |
| `rootIncludesKong` | false | true |
| `selfDrawMode` | `addBase` | `addPoint` |
| `exchangeThreeEnabled` | true | false |
| `gangTransfer` | `toEachWinner` | `none` |
| `refundOnDraw` | `nonReadyAll` | `kongDeclarerOnly` |
| `huazhuMode` | `payEach` | `burn48` |
| `huazhuPayees` | `active` | `active` |
| `passHuMode` | `sameTileOrHigherFan` | `sameTile` |
| `chajiaoAllSameState` | `pay` | `none` |
| `minFanToHu` | 0 | 0 |
| `lastFourForcedHu` | true | true |
| `directGangMode` | `contract` | `contract` |
| `claimWindowMs` | 5000 | 5000 |
| `exchangeWindowMs` | 15000 | 15000 |
| `lackWindowMs` | 15000 | 15000 |

**红中变体 `hz` 规则对象（`preset='chengdu_hz'`）**：`hz` 分四组（红中相关 / 癞子相关 / 番型相关 / 其余规则），
默认值、严格校验与交互语义见 `docs/superpowers/specs/2026-12-19-chengdu-hongzhong-exchange-design.md` §4；
S2 已实现红中癞子分解（`huDecompositions` 必填 options，普通局 `null` 快路径逐字不变）、番型特征与计分
（`effectivePatterns` / `sevenPairsWithWildcard` / `wildcardRoot` / `wildcardLongQiDui` / `goldenWaitMode`；
默认无根、无龙七对、金钩钓 `natural`）、听牌/提示/查叫/花猪/退税（`tingIncludesRedDragon` 四端口同源）、
默认红中弃牌碰杠与红中暗杠/补杠门控；112 张牌堆（发牌后 60 牌墙）。

S3 已完成红中交互：`discardable=false` 兜底（无缺门牌且无合法非红中弃牌时红中可打；`xlch_hz` 已胡摸红中可改打任意非红中、仅红中兜底；自动/超时/托管/机器人与客户端 drawOnly 同规则，缺门优先不变）；
`discardHuable=false && discardMeldable=false` 时红中弃牌不开 claim 窗口、不写 `passedHu`、不挂 `gangShootSeq` 并直接下家摸牌；
`discardHuable=true` 时红中弃牌正常开窗口（杠后补红中弃牌照常挂 `gangShootSeq` 走杠上炮转移/退回，过水按 `passHuMode` 记 `tileType=31`，最后四张必胡同口径）；
抢杠红中仅受 `asWinningTile` 控制（`discardHuable` 不控制抢杠）；
`asWinningTile=false` 时自摸/点炮/抢杠红中均禁且听牌不列红中（无弃牌死锁）；
`tingIncludesRedDragon=false` 时提示/`tingSeats`/查叫/退税统一按未听（实际对局红中胡仍按 `asWinningTile`）。

S4 已完成 `useInClaims` 副露：红中可替任意非缺门数牌参与碰/直杠，天然同型优先、红中补足；副露用
`effectiveType`（有效牌型）、`wildcardCount`（代位红中张数）与 `claimedTile` 记录；天然足够时产出普通副露（无特殊字段）；
补杠按 `effectiveMeldType` 匹配、用天然同型牌补第 4 张并保留字段（抢杠红中仍只受 `asWinningTile` 控制，暗杠不使用癞子）；
协议与记录校验 `effectiveType/wildcardCount` 值域且普通变体不得出现；客户端 `meldKey`/claimSource 按有效牌型与副露下标唯一化。

S5 已完成红中字牌副露：`discardMeldable && meldable` 时 2/3 张天然红中可碰/直杠打出的红中，`meldable` 时 4 张天然红中可红中字牌暗杠、红中字牌碰可用红中补杠（副露 `effectiveType=31,wildcardCount=0`；客户端暗杠按既有约定显示牌背）；杠分/`kongCount` 计入、`rootCount` 不计（含 `rootIncludesKong=true`），`effectivePatterns=false` 仍计对对胡；协议补 `effectiveType=31` 形状校验；听牌红中候选仍只数手牌红中<4（总设计 §4.2.4）。红中两变体仍默认 `enabled=false`，默认暗上线，开启须按发布顺序（先升级全部服务/网关/后台）；S7 已完成 客户端/后台/文档/conformance 收口。

S6 已完成 `exchangeable` 换三张红中：协议动作 `game.play` 的 `exchange` 载荷协议层不再校验同花色，只校验恰好 3 张且每张为合法四川数牌或精确红中（风牌/发财/白板/非法结构仍拒绝）；同花色/红中允许性/手牌归属由引擎 `validateExchangePick(hand, tiles, rules)` 权威校验（`exchangeable=false` 与普通变体要求 3 张同花色数牌；`exchangeable=true` 要求非红中牌同花色、红中可补任意花色且 3 张全红中合法）；协议导出 `isValidMahjongExchangePick(tiles, allowRedDragon)` 供引擎/出站/客户端共用（不校验手牌归属）；出站 `exchangeResult.myPick` 在 hz 且 `exchangeable=true` 时允许红中，其余变体沿用同花数牌限制；`exchangeHands` 接收 rules 并实体转移红中，`exchangeResult` 快照/视图/34 位记录保留红中；`autoExchangePick` 仍只选数牌同花色、不选红中；客户端 `MahjongBoard`/`DecisionTray` 按 `exchangeable` 门控红中点击与确认（`exchangeable=false` 红中不可选/不可确认）。红中两变体仍默认 `enabled=false`、`exchangeable=false`，默认暗上线，开启须按发布顺序（先升级全部服务/网关/后台）；S7 已完成 客户端/后台/文档/conformance 收口。

**后台编辑**：配置中心 → 玩法 → 麻将组（组标题显示「总闸开/关」）→「麻将总览」叶是域视图内唯一可修改域总闸 `game.mahjong.enabled` 的页面（搜索态命中总闸时为只读卡并引导回总览）；总览页同时只读展示 6 个变体的变体开关、免费/金币/好友场次、档位表、规则与大厅可见性，并提供「进入配置」跳转到对应变体子节点；成都四变体的规则页签在规则卡内提供「换三张模式」四态控件（固定关 / 固定开 / 玩家可选（默认关）/ 玩家可选（默认开））；选择玩家可选后玩家可在对应玩法页开始游戏前选择换三张开/关（分段控件，参考跑得快人数选择，不在大厅玩法列表内）。
大厅可见条件：`总闸开 && 变体开关开 && 至少一个场次开 && 档位表非空`；缺失项在总览页与变体页直接标注。
变体子节点「血战到底」/「血流成河」/「红中血战到底」/「红中血流成河」/「广东推倒胡」/「山西麻将」各自只有本变体「开放」开关卡与只读状态引导（总闸关 / 变体关 / 场次全关 / 档位表为空 / 当前已开放到大厅），不再重复渲染域总闸卡；
每个变体三个页签（玩法规则 / 场次开关 / 金币场经济），规则表单写各自的
`game.mahjong.<v>.rules`。四川两变体、广东推倒胡、红中两变体与山西麻将均使用分组结构化表单；
「玩法规则」规则卡内再按子页签分区（血战/血流：规则与流程 / 计分 / 番表 / 结算 / 时长；红中两变体：红中与癞子 / 规则与流程 / 计分 / 番型与番表 / 结算 / 时长；推倒胡：动作与胡牌 / 流局与时长 / 计分 / 牌型倍数表；山西：玩法模式与开关 / 流局与时长 / 计分 / 牌型倍数表）。

- **四川两变体**（`xzdd` / `xlch`）：保存只写入表单里显示的字段、**不改变 `preset`**；
  整口径切换用「按预设重置全部规则」（可选成都/SBR 预设，服务端按所选预设补默认值）。番表项清空 = 关闭该番（写 0）——
  服务端对缺键会按预设默认合并，所以「删键」并不能关闭番项。
- **广东推倒胡**（`tdh`）：分组表单，预设固定 `tuidaohu`，重置按默认口径。
- **红中两变体**（`xzdd_hz` / `xlch_hz`）：分组表单含「红中相关 / 癞子相关 / 番型相关 / 其余规则」四组，
  并复用四川顶层字段与三张番表；每个字段带中文说明与默认值。依赖关系
  （`discardHuable` 需 `discardable && asWinningTile`；`discardMeldable` 需 `discardable && meldable`）
  前端禁用/提示并预校验，服务端 `parseHzRules` 严格校验兜底。保存固定 `preset='chengdu_hz'` 并保留
  `rulesVersion`、`hz` 与未知字段；缺字段/坏形状按默认展示并在保存时补齐；未知字段默认原样保留，
  并提供「移除这些未知字段并保存」显式清理按钮；「按预设重置全部规则」固定按 `chengdu_hz` 预设重置（无预设下拉）。
  番表项清空同四川 D9（已有键清空写 0、缺键省略；空输入不报错）；`huazhuMode='burn48'` 在金币场还需对应变体
  `game.mahjong.<v>.sbrGoldEnabled=开`。S2 引擎、S3 交互、S4/S5 副露与 S6 换三张口径见上；默认暗上线，开启须按发布顺序（先升级全部服务/网关/后台）。

`chajiaoAllSameState`：已废弃（协议兼容保留，引擎不读取；`none`/`pay` 在“所有未胡者同状态”时本就不存在付款/收款对，无可观测差异；后台与好友房表单已隐藏）。

`passHuMode`：已按 §3 实现——过胡后到**自己下一次摸牌前**不能再胡同一张；自己摸牌（含杠后补牌）后清除过水记录，`sameTileOrHigherFan` 下新手牌番更高可胡。

**变体开关执法**：总闸关 ⇒ 新匹配/建房/入座 12012、存量票暂停保留、在途局按已快照规则打完；
变体关 ⇒ 新入口 12012、存量票 30s 后 12007、开局最后防线 fatal 取消 + `system_warning(10007)`
（指标 reason `xzdd_off` / `xlch_off` / `xzdd_hz_off` / `xlch_hz_off` / `tdh_off` / `sx_off`；红中两变体默认暗上线 `enabled=false`；开启须按发布顺序，先升级全部服务/网关/后台）。关一个变体不影响另一个变体。

**非麻将**：斗地主 / 跑得快的配置键与读取路径不变（不读麻将变体键）。

## 8.1 客户端玩法介绍

- 大厅麻将规则弹层在打开时请求 `GET /api/config`，读取 `games.mahjong.variants.<v>.mahjongRules`
  （变体级；旧服务端回落顶层 `games.mahjong.mahjongRules`，顶层 = 血战镜像）。
- 该字段是客户端白名单视图；从未取到 / 坏值 / 旧服务端 ⇒ 回退静态默认文案；已取到后字段消失 ⇒ 保留上次视图（store preserve semantics）。
- 点开介绍只刷新规则视图，不改变玩家选中的玩法/场次。
- 打开介绍时不会实时推送；后台改动在下一次点开时生效。
- 玩法介绍按 variant 参数化：xlch 卡弹层展示血流成河流程文案（§3A 口径），计分/番表段仍读后台配置；xzdd 卡文案不变。
- 展示层（2026-12-23）：房间/对局快照优先（`RoomInfo.mahjongRules`/`sxRules` 或 `MahjongPlayerView.mahjongRules`），有快照时直接用 `buildMahjongRuleSummary` 展示且不套大厅换三张选项；旧房无快照时按 `profileId`（校验 `baseVariant`）覆盖换三张，否则回落全局配置；好友房列表/牌桌规则弹层统一使用该来源优先级。

## 8.2 语音播报

- 出牌播报万/筒/条点数（1–9，共 27 条语音）；吃牌播报「吃」；碰/杠/胡/刮风/下雨沿用既有音效。
- 字牌（风/箭/红中）暂无独立语音素材，不播点数语音。
- 跟随客户端音效开关；重连/中途挂载不补播历史。

## 9. 首版不做

- 2/3 人场、多局轮庄/连庄。
- 换三张“洗回牌山重发”变体。
- 断幺九/每杠/双龙/三龙/十八罗汉默认关（SBR 预设的海底为 1 分，见 §3）。
- ML 机器人、观战/完整复盘 UI。

## 好友房自定义规则（2026-12-22）

好友房（`mode='practice'`）建房可通过 `mahjongRules` 覆盖成都四变体通用字段：`exchangeThreeEnabled`、`exchangeDirection`、`lastFourForcedHu`、`passHuMode`、`minFanToHu`、`fanCap`、`directGangMode`、`gangTransfer`、`refundOnDraw`、`huazhuMode`、`huazhuPayees`、`chajiaoEnabled`、`chajiaoAllSameState`；红中两变体另可覆盖 `hz` 子集（红中/癞子/番型/其余规则白名单，依赖关系由服务端校验）。`fanTable`/`additiveFanTable`/`optionalFans`/超时窗口不下放。换三张在好友房由规则覆盖 `exchangeThreeEnabled` 决定（不受大厅 `exchangeThreeSelectable` 门控），房间快照冻结后旧客户端 `RoomInfo.profileId` 按快照派生。客户端规则视图 `MahjongRulesClientView` 增加 `refundOnDraw`/`huazhuPayees`/`chajiaoAllSameState` 三字段。
