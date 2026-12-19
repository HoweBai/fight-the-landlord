# 成都麻将在新增玩法下支持换三张 × 带红中（万能癞子）设计

- 日期：2026-12-19
- 状态：v4（按 v3 设计对抗审查的 B1–B8 / H1–H5 修订）；待用户确认后进入实现计划
- 适用变体：现有 `xzdd` / `xlch` + 新增 `xzdd_hz` / `xlch_hz`
- 流程依据：`docs/dev-process.md`

## 1. 背景与最终方向（用户裁决）

1. **大厅同时开放红中玩法和普通玩法** → 新增玩法（新 `MahjongVariant`），不把红中塞进 `xzdd`/`xlch` 规则开关。
2. **两个红中玩法都做**：`xzdd_hz`（红中血战到底）、`xlch_hz`（红中血流成河）。
3. **不确定规则全部做成可配置项、不写死**：按「红中相关 / 癞子相关 / 番型相关 / 其余规则」四组放入 `hz` 规则对象；
   普通 `xzdd`/`xlch`/`tdh`/`sx` 的默认行为保持不变。
4. 换三张继续是每个变体规则里的 `exchangeThreeEnabled`；4 个变体各自可配置换三张开/关。

## 2. 范围

### 2.1 做

- 新增 `xzdd_hz`、`xlch_hz` 变体全平台接入（协议/配置键/迁移/后台/队列/客户端/历史/记录/结算/机器人/开关/conformance）。
- 新增 `chengdu_hz` 规则预设 + `hz` 四组配置对象（默认值 + 严格校验 + 语义真值表）。
- 共享四川引擎支持红中癞子：112 张牌堆、癞子分解、番型特征按配置、听牌/结算/动作/副露/换三张配置分支。
- 协议牌校验、记录 34 位编码、后台表单/探针、客户端选牌/展示/规则介绍/文档。
- 暗上线、发布顺序、旧客户端与旧网关真实门禁。

### 2.2 不做（YAGNI）

- 不改普通 `xzdd`/`xlch`/`tdh`/`sx` 的默认规则与规则 JSON 形状（`hz` 只出现在 `chengdu_hz`）。
- 不做新 `GameType`；红中玩法属于 `gameType='mahjong'`。
- 不做其他字牌/自定义癞子牌种；红中固定 4 张。
- 不做好友房红中规则覆盖（沿用变体级全局配置）。
- 不假设存在未实现的「客户端最低版本/强制更新」机制；若产品需要则单独立项（见 §9）。
- 不重新设计牌桌；仅补红中牌面与选牌门控（`jian-1.png` 已存在）。

## 3. 方案对比与决策表

### 3.1 路线对比（用户裁决）

| 方案 | 结论 |
|---|---|
| 后台规则开关塞进 `xzdd`/`xlch`（v2） | 放弃：大厅无法同时开放红中与普通玩法 |
| **新增两个变体玩法（v3/v4）** | **采用**：独立卡片/开关/场次/倍率/档位/队列；配置键 +22（148→170）及配套机械改动 |
| 4 组合各拆新变体 | 不做；换三张仍用变体规则开关 |

### 3.2 决策表

| # | 决策 | 结论 |
|---|---|---|
| D1 | 新增变体与顺序 | `MAHJONG_VARIANTS = ['xzdd','xlch','xzdd_hz','xlch_hz','tdh','sx']`；标签 `红中血战到底`/`红中血流成河`；客户端卡片顺序固定为 ddz、xzdd、xlch、xzdd_hz、xlch_hz、tdh、sx、pdk（与既有断言同步更新）；新增两套唯一 theme token（不复用 xzdd） |
| D2 | 流程复用 | `mahjongFlowOf`/`isXlchFlow`/`isSichuanVariant`/`isHongzhongVariant`；hz 变体走基础血战/血流流程；共享四川引擎按 `hz` 配置参数化；普通变体行为零变化 |
| D3 | 预设与互斥 | `MahjongPreset` 增加 `'chengdu_hz'`；`MahjongRulesConfig.hz?: HzRulesConfig`；`xzdd_hz/xlch_hz ⇔ preset='chengdu_hz' && hz`，并在**配置写入、配置读取、客户端视图、房间开局、会话建局**全部强制（§5.1）；普通变体拒绝 `hz`/`chengdu_hz` |
| D4 | 配置键与迁移 | 每个新变体 11 键（enabled/三场次/两补位/entryMultiplier/rakePercent/sbrGoldEnabled/rules/levels）；148→170 键；新增迁移种子全暗（enabled=false、场次/补位/SBR=false、倍率 10、抽水 0、rules=`DEFAULT_CHENGDU_HZ_RULES_INPUT`、默认四档），`INSERT IGNORE` 幂等 |
| D5 | 牌堆/编码 | hz 变体固定 108+4=112 张（红中 `{s:4,r:1}`），发牌后牌墙 60；记录/协议手牌编码 34 位；普通变体 108/27 位不变 |
| D6 | 红中配置 | `hz.hongzhong` 五开关（§4.2），默认 `discardable=true`，其余 false |
| D7 | 癞子配置 | `hz.wildcard` 四开关（§4.2），默认 `substituteLackSuit=false`、`allowOverFour=true`、`asWinningTile=true`、`useInClaims=false` |
| D8 | 番型配置 | `hz.fan` 五配置（§4.2），全部可配置；默认 `effectivePatterns=true`、`sevenPairsWithWildcard=true`、`wildcardRoot=false`、`wildcardLongQiDui=false`、`goldenWaitMode='natural'` |
| D9 | 其余规则 | `hz.other.tingIncludesRedDragon` + 现有四川顶层字段全部可配置；`scoringPolicy='additive'` 与 `huazhuMode='burn48'` 在 hz 预设**允许并完整实现**（`sbrGoldEnabled` 对四川系变体读自身键，`tdh/sx` 恒 false） |
| D10 | 副露数据模型 | `MahjongMeldView` 增加可选 `effectiveType`/`wildcardCount`（§6.5）；协议校验/视图/记录/客户端同步；tdh/sx 普通副露两字段缺省，行为不变 |
| D11 | 协议动作校验 | `exchange` 动作协议层放宽为「3 张合法四川/红中牌」，同花色/红中/配置/手牌归属全部由引擎 `validateExchangePick(hand, pick, rules)` 权威校验；出站 `exchangeResult` 按视图规则校验；客户端复用同一协议纯函数（§4.4.1） |
| D12 | 死锁兜底 | `discardable=false` 的强制兜底与血流摸一打一例外写入规则（§4.3.1），服务端/自动决策/客户端一致 |
| D13 | 普通玩法隔离 | 共享 `meld.ts`/`claims.ts`/`actions.ts` 的 hz 语义仅 `isHongzhongVariant && hzRulesOf` 双门控；tdh/sx 红中普通箭牌回归锁定 |
| D14 | 暗上线与发布门禁 | 新变体默认 disabled；不假设版本控制存在；按 §9 真实门禁与发布顺序上线 |
| D15 | 后台/探针/一致性 | 新变体后台节点使用四川表单 + 新 `HZ_RULES_FORM`；探针/静态闸/conformance/文档同步（含 148→170、slice-39 硬编码 138/148、driver xlch 判断） |

## 4. 规则配置（`chengdu_hz` + `hz`）

### 4.1 结构与解析

```ts
export type HzGoldenWaitMode = 'off' | 'natural' | 'effective';

export interface HzHongzhongRules {
  discardable: boolean;        // 红中能否打出（有兜底，见 §4.3.1）
  discardHuable: boolean;      // 打出的红中能否被点炮胡
  discardMeldable: boolean;    // 打出的红中能否被碰/杠（天然红中按字牌）
  meldable: boolean;           // 天然红中能否碰/杠/暗杠/补杠（字牌副露）
  exchangeable: boolean;       // 红中能否参与换三张（补花色）
}
export interface HzWildcardRules {
  substituteLackSuit: boolean; // 癞子能否代缺门牌（仅手牌分解；任何碰杠响应都不能代缺门牌）
  allowOverFour: boolean;      // 代位后同型有效牌可超过 4 张
  asWinningTile: boolean;      // 红中能否作为胡牌张（自摸/点炮/抢杠总闸）
  useInClaims: boolean;        // 癞子能否替牌参与碰/杠副露
}
export interface HzFanRules {
  effectivePatterns: boolean;
  sevenPairsWithWildcard: boolean;
  wildcardRoot: boolean;
  wildcardLongQiDui: boolean;
  goldenWaitMode: HzGoldenWaitMode;
}
export interface HzOtherRules {
  tingIncludesRedDragon: boolean;
}
export interface HzRulesConfig {
  hongzhong: HzHongzhongRules;
  wildcard: HzWildcardRules;
  fan: HzFanRules;
  other: HzOtherRules;
}
```

默认值：

```ts
DEFAULT_HZ_RULES = {
  hongzhong: { discardable: true, discardHuable: false, discardMeldable: false, meldable: false, exchangeable: false },
  wildcard: { substituteLackSuit: false, allowOverFour: true, asWinningTile: true, useInClaims: false },
  fan: { effectivePatterns: true, sevenPairsWithWildcard: true, wildcardRoot: false, wildcardLongQiDui: false, goldenWaitMode: 'natural' },
  other: { tingIncludesRedDragon: true },
};
```

`parseHzRules(input)` 规则：

- `hz` 对象存在时，四个子组按字段逐键合并默认（缺组/缺键补默认），未知键/非 bool/非法枚举 ⇒ `ProtocolError`；
- 依赖校验（配置自相矛盾直接拒绝）：
  1. `discardHuable=true` ⇒ 必须 `discardable=true && asWinningTile=true`；
  2. `discardMeldable=true` ⇒ 必须 `discardable=true && meldable=true`；
  3. 其它组合合法。
- 预设：
  - `DEFAULT_CHENGDU_HZ_RULES = { ...DEFAULT_CHENGDU_RULES, preset: 'chengdu_hz', hz: DEFAULT_HZ_RULES }`；
  - `DEFAULT_CHENGDU_HZ_RULES_INPUT` = 完整规范 JSON（迁移种子）；
  - `parseMahjongRules` 新增 `chengdu_hz` 分支：允许 `TOP_KEYS`（不含 `tdh/sx`）+ `hz`，复用四川顶层解析逻辑；
    `chengdu`/`sbr` 分支对 `hz`/`chengdu_hz` 拒绝；`tdh`/`shanxi` 维持严格轻量键；
  - `assertMahjongRulesVariant(variant, rules)` 扩展为全变体互斥检查（§5.1 在全部入口调用）；
  - `mahjongRulesPreset('chengdu_hz')` 返回默认克隆。
- 协议/共享导出面同步：`packages/protocol/src/mahjong/index.ts`、`packages/shared/src/mahjong/rules.ts` 导出新默认/类型/parser；
  `MahjongRulesClientView` 增加可选 `hz`（深拷贝；仅 chengdu_hz 出现）；客户端 `isMahjongRulesView` 对 `hz` 做可选结构守卫
  （坏形状按缺省处理，不抛错，保持旧服务端兼容）。

### 4.2 配置项语义真值表

#### 4.2.1 `hz.hongzhong`（红中相关）

| 配置 | false | true |
|---|---|---|
| `discardable` | 红中不可主动打出；**兜底**：若手中没有任何可合法打出的非红中牌（含 4 副露后手牌仅红中、摸红中后双红中），则该红中视为可打出；`xlch_hz` 已胡者摸到红中时允许改打手中任意非红中牌，若无非红中牌则允许打红中。自动决策同规则（优先非红中，无则红中）。客户端 `drawOnly`/选牌同规则 | 红中可正常打出（受缺门优先约束） |
| `discardHuable` | 打出红中不产生点炮胡候选 | 打出红中可被他人胡：`checkHu(tile=红中, selfDraw=false, robbingKong=false)` 按癞子补位参与胡牌；需 `discardable && asWinningTile` |
| `discardMeldable` | 打出红中不可被碰/杠 | 手中天然红中（2 张碰/3 张直杠）可响应打出的红中，副露为红中字牌（`effectiveType=31, wildcardCount=0`）；需 `discardable && meldable` |
| `meldable` | 天然红中不可碰/杠/暗杠/补杠（手牌内仍作癞子） | 天然红中可作为字牌碰/杠/暗杠/补杠（副露 `effectiveType=31, wildcardCount=0`）；手牌内的天然红中仍只能作癞子参与胡牌分解（不自动作为字牌将/刻子，除非通过 `useInClaims` 作为癞子副露） |
| `exchangeable` | 红中不可选为换三张牌 | 换三张选牌可含红中：非红中牌须同花色，红中可补任意花色；3 张全红中亦可；`autoExchangePick` 仍优先纯数牌花色，凑不出（理论上不会）才用红中 |

#### 4.2.2 `hz.wildcard`（癞子相关）

| 配置 | false | true |
|---|---|---|
| `substituteLackSuit` | 手牌分解代位类型 = 非缺门 18 种数牌 | 手牌分解代位类型 = 全部 27 种数牌（天然缺门牌仍不能胡）；**碰/杠响应仍永远不能代缺门牌**（被响应牌本身就不可能是缺门牌） |
| `allowOverFour` | 同一数牌牌型在「手牌有效牌 + 副露有效牌」中有效张数不得超过 4；分解器剪枝/过滤、`ting` 候选校验、oracle 全部按此 | 允许超过 4 张（默认） |
| `asWinningTile` | 红中不能作为任何胡牌张：自摸红中不可胡、不可点炮/抢杠红中；`ting` 不枚举红中；`discardHuable=true` 配置非法 | 红中可作为胡牌张：自摸红中可胡；打出的红中受 `discardHuable` 控制；抢杠红中不受 `discardHuable` 控制（见 §6.6）；听牌/查叫枚举受 `tingIncludesRedDragon` 控制 |
| `useInClaims` | 响应只能用天然牌，红中不计入碰/杠；红中弃牌只走 `discardHuable/discardMeldable` | 红中可替任意**非缺门数牌**参与碰/直杠响应：需求手牌数 2/3 由「天然同型牌优先、红中补足」满足（先消耗天然同型，再用红中）；副露记录 `effectiveType=被响应牌型`、`wildcardCount=用掉的红中数`；`peng` 后可补杠（用天然同型牌补第 4 张，副露保留 effectiveType/wildcardCount）；副露按有效牌型参与分解/番型；红中部分不计根；不能用于暗杠或被响应牌本身是红中的情况（后者走 `discardMeldable/meldable`） |

#### 4.2.3 `hz.fan`（番型相关）

明确定义：

- `hasWildcardSubstitution` = 该分解中手牌或副露存在癞子代位（`wildcardsUsed>0` 或有效副露 `wildcardCount>0`）。
  天然红中字牌副露（`effectiveType=31, wildcardCount=0`）**不算**癞子代位。
- `effectivePatterns`：
  - `true`：`清一色/带幺九/将对/全 258/对对胡` 按有效牌（手牌有效牌 + 副露有效牌）判定；`七对` 成立由 `sevenPairsWithWildcard` 控制（§下）；`hasTerminalTile`（断幺九用）按有效牌计算（只看数牌 s<=2 的 rank 1/9）。
  - `false`：凡 `hasWildcardSubstitution=true` 的分解，`清一色/带幺九/将对/全 258/对对胡` 一律为 false；`七对` 仍由 `sevenPairsWithWildcard` 独立控制；天然红中字牌副露仍计为刻子参与 `对对胡`（无癞子代位）；`hasTerminalTile` 改按天然数牌（s<=2, r∈{1,9}）+ 天然数牌副露计算（红中不算幺九）。
  - 所有情况下红中/字牌本身不是幺九牌（修正旧 `hasTerminalTile` 只看 r 的判断：必须 `s<=2`）。
- `sevenPairsWithWildcard`：
  - `true`：七对允许红中补单张/两红中成对；七对分解成立；是否计清七对受 `effectivePatterns`（fullFlush）控制；龙七对/双龙等受 `wildcardLongQiDui` 控制。
  - `false`：含红中的手牌不能走七对分解（只能标准型）；完全无红中的天然七对不受影响。
- `wildcardRoot`（`rootCount` 定义）：
  ```
  naturalQuads = 手牌中天然数牌同型计数 === 4 的牌型数（红中不算）
  naturalKongs = rootIncludesKong ? 全天然数牌杠副露数 : 0（红中/含癞子杠不计）
  wildcardQuads = 手牌有效牌中「有效数牌张数 ≥ 4 且天然同型张数 < 4」的牌型数（每型最多 1）
  rootCount = naturalQuads + naturalKongs + (wildcardRoot ? wildcardQuads : 0)
  ```
  - 不把副露有效牌计入 `wildcardQuads`（手牌范围，与现有根模型一致）；每型最多 1 根，天然四张已计则不重复计；
  - `wildcardRoot=false`（默认）：3 天然+1 红中、4 红中代同型均不算根；
  - `wildcardRoot=true`：4 红中可代成同型 4 张计 1 根；4 天然+1 红中（`allowOverFour=true`）该型仍只计 1 根（天然根，不重复）。
- `wildcardLongQiDui`（`dragonCount` 独立字段）：
  ```
  if !sevenPairs: dragonCount = 0
  else if !wildcardLongQiDui: dragonCount = 七对手牌中天然数牌同型计数 === 4 的牌型数
  else: dragonCount = 七对有效手牌中「有效数牌同型张数 ≥ 4」的牌型数（每型最多 1，天然与癞子补四张均计）
  ```
  - `longQiDui` ⇔ `sevenPairs && dragonCount>=1`；`qingLongQiDui` ⇔ `fullFlush && sevenPairs && dragonCount>=1`；
    `shuangLong` ⇔ `sevenPairs && dragonCount>=2`；`sanLong` ⇔ `sevenPairs && dragonCount>=3`；
  - `gen` 另加番沿用现有口径：`rootsForFan = max(0, rootCount - (longBase ? 1 : 0))`（`longBase` 为 longQiDui/qingLongQiDui），
    即定义龙七对的那一组不重复计根；`wildcardRoot=false && wildcardLongQiDui=true` 时龙存在但根为 0，符合独立配置。
- `goldenWaitMode`（按每个分解判定，元数据 `pairNaturalCount`=将牌中天然牌张数、`pairWildcards`=将牌中红中张数）：
  - `off`：金钩钓恒 false；
  - `natural`：`allPungs && 胡牌张为天然牌 && pair === tileType(winningTile) && pairNaturalCount >= 1`
    （胡牌张必须可在将牌中；仅 2 红中组成的将为 `pairNaturalCount=0` 不成立；自摸红中不成立）；
  - `effective`：在 `natural` 基础上，若胡牌张为红中，则 `allPungs && pairWildcards >= 1` 成立
    （天然胡牌张在将牌仍要求 `pairNaturalCount>=1`，红中全将不使天然胡牌张成立）；
  - 与 `selfDraw` 无关，真实对局、听牌/查叫使用同一判定。
- `kongCount`：包含所有杠副露（天然数牌、红中字牌、含癞子副露补杠），用于 `每杠`/`十八罗汉`/杠分；
  `rootCount` 不因这些新杠自动计根（见上）。

#### 4.2.4 `hz.other` 与其余规则

- `tingIncludesRedDragon`（单一权威口径）：
  - 为 `false` 时，`tingTiles`/`tingResult`/`tingSeats`/查叫/荒庄 ready 与退税**全部不把红中列为胡张**
    （即「只胡红中」的手牌按未听处理：查叫按未听赔、荒庄按未听退杠分；实际对局中自摸/点炮红中若 `asWinningTile=true` 仍可按实际胡牌结算）；
  - 为 `true` 时，当 `asWinningTile=true` 且手中红中数（仅手牌，沿用现有不看弃牌/副露的可见张数口径）<4，红中列入听牌候选；
  - 四个端口（提示、`tingSeats`、查叫、退税）必须同源同结果，测试锁定。
- 「其余规则」= 现有四川顶层字段全部可配置并生效：`exchangeThreeEnabled`、`exchangeDirection`、`lastFourForcedHu`、
  `passHuMode`、`directGangMode`、`gangTransfer`、`refundOnDraw`、`huazhuMode`、`huazhuPayees`、`chajiaoEnabled`、
  `chajiaoAllSameState`、`minFanToHu`、`scoringPolicy`、`fanBase`、`fanCap`、`fanTable`、`additiveFanTable`、
  `rootIncludesKong`、`selfDrawMode`、`optionalFans`、`claimWindowMs`、`exchangeWindowMs`、`lackWindowMs`。
  - `scoringPolicy='additive'` 完整支持（`scoreAdditive` 使用上述特征，含 `rootCount`/`goldenWait`/`fullFlush` 等）；
  - `huazhuMode='burn48'` 完整支持；四川系变体（`xzdd/xlch/xzdd_hz/xlch_hz`）的 `mahjongSbrGoldEnabled(v)` 读各自
    `game.mahjong.<v>.sbrGoldEnabled` 键（`tdh/sx` 恒 false）；
  - 定缺固定语义：红中不参与 `presentSuits`/定缺/花猪（写死并文档化）。

### 4.3 换三张配置与协议校验（修复 B1）

- 协议动作 `game.play` 的 `exchange` 载荷无 rules 上下文，`validateClientMessage` 在 room 解析前运行；
  因此协议层只校验形状：恰好 3 张，且每张为四川数牌或红中（拒绝风牌/发财/白板/非法结构）；
  **不再在协议层校验同花色**；同花色/红中允许性/手牌归属全部由引擎 `validateExchangePick(hand, tiles, rules)` 权威校验：
  - `exchangeable=false`：3 张必须全为数牌且同花色；
  - `exchangeable=true`：非红中牌必须同花色（红中补任意花色；3 红中亦可）。
- 纯形状校验函数放到 protocol 导出（如 `isValidMahjongExchangePick(tiles, allowRedDragon): boolean`），
  服务端引擎、协议出站 `exchangeResult` 校验、客户端 `exchangeReady`/点选逻辑共用同一函数；
  函数不校验手牌归属（客户端无权威手牌副本；点选时可用自己的手牌过滤）。
- 出站 `exchangeResult.myPick`（`validate.ts`）在 hz 视图按 `sichuan+redDragon` 且按 `v.mahjongRules?.hz?.hongzhong?.exchangeable === true`
  允许红中参与校验；普通四川/tdh/sx 仍按原同花色规则。
- 客户端 `MahjongBoard.vue` 的 `exchangeReady`/红中点击门控读取 `view.mahjongRules.hz.hongzhong.exchangeable`，调用同一校验函数。
- 既有协议测试 `mahjong.test.ts` 中断言「混合花色/非数牌 exchange 在协议层抛 10001」的用例按新契约改为：
  形状非法仍协议拒绝；混合花色在协议层通过、由引擎测试断言 `ProtocolError`。

## 5. 平台接入设计

### 5.1 variant ↔ preset 强制闭环（修复 B2）

所有入口必须调用扩展后的 `assertMahjongRulesVariant(variant, rules)`：

| 入口 | 文件 | 要求 |
|---|---|---|
| 配置写入/解析 | `packages/protocol/src/config.ts` | `parseConfigValue` 对每个 `game.mahjong.<v>.rules` 按 variant 校验（`<v>` 从键名得出）；补 `GAME_BOOLEAN_KEYS`/`GAME_RAKE_KEYS`/`GAME_ENTRY_MULTIPLIER_KEYS` 新变体键；补 `levels` 分支接受新变体；新变体 rules 不接受 chengdu/sbr/tdh/sx；普通 `xzdd/xlch` 拒绝 `chengdu_hz`/`hz` |
| 管理员保存入口 | `packages/config-service`（配置写控制器复用 `parseConfigValue`） | 同左；非法变体规则保存返回 10001 |
| 客户端配置读取 | `config/client-config.controller.ts` | `readMahjongRules` 对所有变体调用 `assertMahjongRulesVariant`；`readMahjongVariant` 遍历 `MAHJONG_VARIANTS`，新变体倍率读自身键缺省/坏值 10；`variants` 输出六槽 |
| 房间开局 | `room-service/src/config/config-cache.service.ts`、`rooms.start.ts`、`rooms.service.ts` | `mahjongRules(v)`：hz 变体缺键返回 `DEFAULT_CHENGDU_HZ_RULES_INPUT`、存在则严格解析并 `assert`；`sx` 保持原特判；开局前再断言 |
| 会话建局/runtime | `shared/mahjong/session.ts`、`game-service/src/games/mahjong/runtime.ts` | `createMahjongSession`/`MahjongRuntime.create` 始终调用 `assertMahjongRulesVariant(variant, rules)`（覆盖 hz/普通/sx） |
| 规则快照 | `parseMahjongRulesSnapshot` | 原样走 `parseMahjongRules`；chengdu_hz 完整 JSON 往返通过 |

交叉负例测试：`game.mahjong.xzdd.rules` 写 `chengdu_hz`/含 `hz` 拒绝；`xzdd_hz.rules` 写 `chengdu`/`sbr`/`shanxi` 拒绝；
`xzdd_hz` 缺 rules 开局使用 hz 默认（112 张）而非 chengdu 默认；`game.levels.mahjong.xzdd_hz` 解析通过。

### 5.2 硬编码位置清单（修复/覆盖 H1）

实现时按此清单逐项补齐并加断言（行号以当前仓库为准）：

- **protocol**：`mahjong/variant.ts`、`types.ts`、`rules.ts`（新增或独立 `hz-rules.ts`）、`client-view.ts`、`rule-summary.ts`、
  `tile.ts`、`validate.ts`（`:540/:650` 改三模式；`:687` 真正断言 `huTile`；`:569` exchangeResult）、`config.ts`
  （`:368` variants 类型、`:483-529` 键分组、`:608-629` levels/rules）、`rpc.ts` 注释；`mahjong/index.ts`、shared `rules.ts` 导出面。
  既有精确测试：`config.test.ts:18,851-853`、`tile-tdh.test.ts:76`、`client-view.test.ts` 等同步。
- **shared 引擎**：`session.ts`（`:121-128,149-176,226-247`，所有 xlch 判定改 `isXlchFlow`）、
  `deck.ts`（`:6-7,40-51` 参数化 `dealMahjong(random, testWall, rules)` 与牌墙校验；保留旧导出兼容）、
  `exchange.ts`（`:6-29,59,74-89`）、`lack.ts`（`:39-53`）、`meld.ts`（`:16-55`，见 §6.5）、
  `hu.ts`（`:32-48,94-163`）、`features.ts`（`:52-103`）、`scoring.ts`（`:86-98,150-160,196-275`）、
  `ting.ts`（`:23-75`，`countTiles(hand)` 遇红中抛错 + 重复分解）、`claims.ts`（`:70-186`）、
  `actions.ts`（`:113-137,257-307,477-494,518-525,534-617,627-762`，6 处 xlch 分支 + 4 处流程分支）、
  `settle.ts`（`:82-87,186-193`）、`wildcard.ts`（新）、`doc-sync.test.ts`。
- **game-service**：`record.ts:12,55-56`、`runtime.ts:61-64`、`view.ts:58,217,224,233-238,267,274`、
  `game.service.ts:361-368,474-513`。
- **room-service**：`config/config-cache.service.ts:319,516-538`、`match/match.service.ts:180,835-837`、
  `rooms/rooms.start.ts:52-63`（`PdkStartFailureReason` 加 `xzdd_hz_off`/`xlch_hz_off`）`:267,376,407`、
  `rooms/rooms.controller.ts`、`rooms/rooms.service.ts`、`gateway/message.router.ts`、`gateway/ws.gateway.ts`、
  `currency/settle.service.ts`（`settleVariantOf` 归一）、`currency/robot-funding.ts`、`metrics/room.metrics.ts`（标签域/告警/测试）。
- **user-service**：`rpc/record.rpc.controller.ts:257-264`（`handLength` 对 `isHongzhongVariant` 选 34，错误文案补新变体）；
  DB `variant varchar(8)` 已够、`hand/final_hand varchar(34)` 已够，无新迁移。
- **config-service**：`config/client-config.controller.ts:123-147,247-281,308-336`；新迁移 + `migrations/index`/测试；
  `test/helpers/config-probe.ts:255-319` 种子列表；精准测试 `client-config.test.ts:305,790`、`admin.controller.test.ts:169,183`、
  `platform-config.service.test.ts:458-466`、`migration.test.ts`。
- **api-gateway**：`validateOutbound` 依赖 protocol 自动识别新 variant；验证出站 `exchangeResult`/红中牌。
- **admin/scripts**：`admin/app.js`（`:1130-1225` 配置 tab 域、`:1416-1418` 默认值、`:1496-1498` nav、`:1614-1663` labels、
  `:1672-1679` rules/levels、`:1691` `MAHJONG_PRESET_LABELS`、`:3549-3681` 渲染器保存不能把 hz preset 覆盖成 chengdu）；
  `scripts/admin-mahjong-rules-form-probe.mjs`（`VARIANTS` 扩两变体、`sibOf`、字段数）、`admin-config-tabs-probe.mjs`、
  `verify-admin-static.mjs`（`:226` 148→170、`:421` 四变体→六变体）；新增 `HZ_RULES_FORM` 协议门禁测试
  （结构等价、预设保存保留 `chengdu_hz`、hz 字段集合/默认值/依赖校验）。
- **客户端**：`gameModes.ts`（新卡+两套唯一 theme）、`uni.scss`/`lobby.vue`（theme token/样式）、
  `stores/game.ts:670-671,852-855`（遍历 `MAHJONG_VARIANTS`）、`composables/useClientConfig.ts`（`hz` 可选守卫）、
  `pages/history/history.vue:313-316`（记录标签全变体，缺省降级旧版本文案）、`pages/game/game.vue`、
  `components/GameRuleDialog.vue`、`MahjongSettlement.vue:89,267-269`、`table/mahjong/MahjongBoard.vue`
  （variant 判断改 `isXlchFlow`、`hz` 配置门控、`counts[t.s]` 防护、`drawOnly` 兜底）、`MahjongMeld.vue`（红中副露展示）。
  精确客户端测试：`game-modes-variants.test.ts`、`mode-theme.test.ts`（主题唯一 token）、lobby/game-page/game-store variant 测试、
  `mahjong-board.test.ts`、`mahjong-settlement`、`useClientConfig` 守卫测试。
- **conformance**：`slice-39`（`:702,780,872,2231,2249-2269` 硬编码 138/148/变体形状）、`slice-38` 键快照确认不误删、
  `lib/mahjong-driver.ts:195`（`view.variant==='xlch'` 改 flow helper）、`run.ts:165-169` 注册新 slice；
  既有 slice-36/38 的 56/27 断言仅适用于普通变体，新 slice 避免污染。

### 5.3 配置键/迁移/队列/客户端/后台接入

- **迁移**：新增 `MahjongHzConfig<timestamp>`（两变体各 11 键，默认值同 §3.2 D4），`INSERT IGNORE` 幂等；down 删 22 键；
  同步 `migration.test.ts` / probe 种子。
- **匹配队列**：`matchQueueKey` 非 xzdd 走 6 段键（新变体天然带入）；`VARIANT_QUEUE_KEY_PATTERN` 纳入
  `xzdd_hz|xlch_hz`；`match.service` meta 读写、`variantOf(queue)`、depth 指标、bot 补位/档位/倍率按新变体键；
  `room.metrics.ts` 标签域与告警查询补新值。
- **config-service**：`variants` 输出六槽；新变体倍率/场次/规则独立读取；`/api/config` 顶层镜像仍 xzdd。
- **room-service**：开关/场次/档位/倍率/抽水/补位全部按变体键；`mahjongSbrGoldEnabled` 对四川系读各自键；
  `gateway` 入场/匹配/变体相等校验自动覆盖新变体；`settle` 记录 variant 原样。
- **客户端**：两张新卡（名称 `四川麻将·红中血战` / `四川麻将·红中血流`，新主题 token）；`variantField` 对非 xzdd 发送
  variant；`resolveJoinVariant` 刷新逻辑对非 xzdd 生效；好友房列表标签/历史标签/规则弹层/结算展示。
- **后台**：麻将配置组新增两子节点（玩法规则/场次开关/金币场经济），规则页使用四川表单 + `HZ_RULES_FORM` 四组
  （红中相关/癞子相关/番型相关/其余规则）；覆盖预设重置、保存保持 `preset='chengdu_hz'`、字段依赖校验。
- **文档**：`docs/games/mahjong.md` 更新四变体→六变体、148→170、新增红中玩法章节与 `hz` 配置表；`doc-sync` 锚点更新。

## 6. 引擎设计（按配置驱动）

### 6.1 `wildcard.ts`（唯一真源）

```ts
export const RED_DRAGON_TILE: Readonly<Tile>; // {s:4,r:1}
export function hzRulesOf(rules: MahjongRulesConfig): HzRulesConfig | null; // preset==='chengdu_hz' 时返回
export function wildcardTileOf(rules: MahjongRulesConfig): Tile | null;
export function isWildcardTile(t: Tile, rules: MahjongRulesConfig): boolean;
export function splitWildcards(tiles: readonly Tile[], rules: MahjongRulesConfig): { natural: Tile[]; wildcardCount: number };
export function allowedSubstituteTypes(lackSuit: MahjongSuit, rules: MahjongRulesConfig): number[];
export function deckTilesForRules(rules): Tile[];  // hz: 追加 4 红中；普通/tdh/sx 原牌堆
export function wallSizeForRules(rules): 108 | 112 | 136;
```

- 精确红中 `{s:4,r:1}`；`suitCounts` 只统计 `s<=2`；`presentSuits`/`autoLackSuit`/`hasLackTiles` 忽略红中；
  `autoExchangePick` 只选数牌；所有 hz 行为由 `isHongzhongVariant(variant) && hzRulesOf(rules)` 双门控；
  引擎测试可单独用 rules 构造，但生产入口同时校验。

### 6.2 胡牌分解（`hu.ts`）

接口（必填参数，编译期强制调用方迁移）：

```ts
export interface HuWildcardOptions {
  wildcard: Tile;
  allowOverFour: boolean;
  substituteLackSuit: boolean;
  sevenPairsWithWildcard: boolean;
  wildcardRoot: boolean;
  wildcardLongQiDui: boolean;
}
export function huDecompositions(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  lackSuit: MahjongSuit,
  options: HuWildcardOptions | null, // null = 无癞子
): Decomposition[];
export function canHuShape(..., options: HuWildcardOptions | null): boolean;
```

- `Decomposition` 新增癞子路径字段：`wildcardsUsed`、`effectiveHandTiles`、`pairNaturalCount`、`pairWildcards`；
  副露有效表示由 `MahjongMeldView.effectiveType/wildcardCount` 提供（§6.5），不再另造 `effectiveMelds`。
- 分解条件：
  - 天然手牌含缺门 ⇒ `[]`（不受配置影响）；张数校验含红中；
  - 代位类型集 `S` = 非缺门 18 型；`substituteLackSuit=true` 时扩为 27 型；
  - 七对仅 `melds.length=0`；`sevenPairsWithWildcard=false` 时含红中不走七对（天然无红中七对仍可）；否则按天然奇偶 + 红中补对/红中对枚举（`allowOverFour` 影响有效计数校验）；
  - 标准型：将牌枚举（2 天然 / 1 天然+1 红 / 2 红，记录 `pairNaturalCount/pairWildcards`）；递归刻子/顺子（顺子覆盖首/中/尾，红中补位）；全红中剩余需 `wLeft===needSets*3` 并枚举有效面子；记忆化状态 `(countsKey,wLeft,needSets)` 缓存**全部合法后缀面子列表**；
  - 每个候选分解构造 `effectiveHandTiles`（天然 + 红中代位牌，不含红中本体）及有效计数；
  - `allowOverFour=false`：计算「手牌有效牌 + 副露有效牌」每型计数，任一 >4 丢弃（无副露时只看手牌；含 `useInClaims` 副露时把副露有效牌计入）；
  - 去重键包含有效结构 **+ 将牌构成（`pairNaturalCount/pairWildcards`）**（相同 sets/pair 不同红中放置会产生不同金钩钓/根，不能合并）；
    输出按规范 key 字典序稳定排序；并列 tie-break 用同一规范 key；
- 无红中/普通局传 `null` 走现有快路径，行为逐字不变；旧调用方改传 `null` 后所有现有测试断言结果一致。
- `isSevenPairs`/`standardDecompositions` 保留为无癞子内部工具并注明；`assertHuInput` 同步签名或注明仅天然牌。
- `tingTiles`/`checkHu`/`scoreBestHand` 全部通过 `huWildcardOptionsOf(rules)` 生成 options。

### 6.3 番型特征与计分（`features.ts`/`scoring.ts`）

- `HandFeatures` 增加 `dragonCount`（普通局=天然四张数，保持 scoring 公式兼容）；`rootCount` 按 §4.2.3 公式；
  `deriveFeatures` 增加 `hz` 规则参数（或通过 `rules`），无 `hz` 时逐字走旧逻辑。
- 按 §4.2.3 计算 `fullFlush/terminals/all258/allPungs/sevenPairs/hasTerminalTile/goldenWait/rootCount/dragonCount`；
  `effectiveMelds` 使用 `effectiveType ?? tileType(meld.tiles[0])` 与 `wildcardCount` 区分：
  - 普通天然副露：沿用原逻辑；
  - 癞子替牌副露（`wildcardCount>0`）：`hasWildcardSubstitution=true`，有效牌型=`effectiveType`，按 `effectivePatterns` 计入/排除；
  - 红中字牌副露（`effectiveType=31, wildcardCount=0`）：算刻子/杠结构（对对胡/杠数），不满足花色/幺九/将对/全258，不参与根。
- `scoring.ts`：named/additive 均使用 `dragonCount` 驱动龙七对/清龙七对/双龙/三龙，`rootCount` 驱动根；
  `gen` 的 `rootsForFan = max(0, rootCount - (longBase ? 1 : 0))` 保持现有口径；`scoreAdditive` 使用同样特征。
- 新增 `scoreDecomps(decomps, input)` 复用已算分解；`scoreBestHand` 包装；tie-break：
  `fan` → `multiplier` → `items` 字典序 → 有效牌 + 将牌构成规范键字典序；固定牌例断言选中的代表分解。

### 6.4 听牌/结算/视图/记录

- `ting.ts`：拆分天然/红中；候选 27 数牌 + 红中（`asWinningTile && tingIncludesRedDragon && 手牌红中<4`）；每候选分解一次 + `scoreDecomps`；
  `tingTiles`/`tingResult` 共用同一结果，不重复分解；`allowOverFour=false` 时候选按有效计数校验；`tingIncludesRedDragon=false` 时四端口一致不回退。
- `settle.ts`：花猪/查叫/退税使用上述 ting 口径；血流/血战结算按 34 位记录/新 variant；`burn48` 按配置完整支持。
- `record.ts`：`handTypes = tdh/sx/xzdd_hz/xlch_hz ? 34 : 27`；记录 variant 原值；user-service 按 `isHongzhongVariant` 校验 34 位；
  记录中的 `melds` 保留 `effectiveType/wildcardCount`（schema/validator 放行可选字段）。
- `view.ts`：`isXlchFlow` 判定；`claimsForMe` 修复（按 34 统计/拆分，红中暗杠候选仅在 `meldable && 4 天然红中` 出现）；
  `tingTiles/maxFanForMe` 继承；`mahjongRules` 带 `hz`；`revealedHands` 排序红中末尾。
- 性能缓存：`buildMahjongView` 对同一 `session.version` 的 `tingResult/tingSeats` 按座位缓存（缓存键含 `session.version`、seat；
  任一动作 bump version 即失效），测试断言同版本多次构建只计算一次（spy/mock 计数）。

### 6.5 副露数据模型与构造（修复 B5）

- `MahjongMeldView` 增加可选字段：
  ```ts
  /** 红中变体特殊副露：癞子替牌 = 0..26 的有效牌型；天然红中字牌副露 = 31；普通天然数牌副露缺省。 */
  effectiveType?: number;
  /** 该副露中作为癞子代位的红中张数（0..3）；普通/字牌红中副露缺省。 */
  wildcardCount?: number;
  ```
  协议校验：`effectiveType` 可选，值域 0..31；`wildcardCount` 可选 0..3；`wildcardCount>0` ⇒ `effectiveType` 必须 0..26；`effectiveType=31` ⇒ `wildcardCount` 缺省/0；普通变体不得出现这两个字段（保持旧形状精确测试）。
- **确定性消耗优先级**：`useInClaims=true` 时碰/直杠「先消耗手中天然同型数牌，再用红中补足」：
  - 例：2 天然 X + 1 红中碰 X：消耗 2 天然，红中留在手牌，产出普通副露（无 special 字段）；
  - 1 天然 X + 1 红中碰 X：消耗 1 天然 + 1 红中，`effectiveType=tileType(X), wildcardCount=1`；
  - 0 天然 + 2 红中碰 X：消耗 2 红中，`effectiveType=tileType(X), wildcardCount=2`；
  - 直杠同理（需求 3 张）。
- `meld.ts` 扩展（保持 tdh/sx/普通四川调用默认行为不变，新增可选规则参数或独立函数）：
  - `makePeng/makeMeldedGang` 支持上述红中补足（仅在调用方为 hz + `useInClaims` 时允许）；`tiles` 规范顺序：天然同型牌在前、红中在后、被响应牌在最后（或统一按 `tileType` 排序 + `fromSeat/claimedTile`；实现计划定型，视图/记录稳定）；
  - `makeAddedGang` 匹配副露按有效牌型：`effectiveType ?? tileType(tiles[0])`；含癞子碰可用天然同型补杠，保留 `effectiveType/wildcardCount`；红中字牌碰可用红中补杠（`effectiveType=31`）；`actions.ts` 补杠查找与 `view.ts` 补杠候选同步按有效牌型；
  - `makeConcealedGang`：仅 4 张天然同型数牌，或（`meldable=true` 且 4 张天然红中时）红中字牌暗杠 `effectiveType=31`；癞子不能用于暗杠；
  - `discardMeldable=true` 的红中弃牌：响应要求 2/3 张天然红中，产出字牌副露 `effectiveType=31`。
- `features.ts`/`hu.ts` 使用有效副露（见 §6.3）；副露不影响 `huDecompositions` 的张数/面子数（仍按 melds.length 计）。
- 红中字牌杠：`kongCount` 计入；杠分事件与普通杠一致（直杠/补杠/暗杠支付按现有 `addGangEvent`/配置）；不计根；
  `rootIncludesKong` 不计字牌/癞子杠。

### 6.6 动作/响应/换三张/死锁兜底（修复 B3/B6）

- 双门控：所有新行为在 `isHongzhongVariant(variantOf(s)) && hzRulesOf(s.rules) !== null` 时生效。
- 弃牌（`canDiscard`/`actions.ts`）：
  - 有缺门牌 ⇒ 仍只能打缺门数牌；
  - 无缺门牌：红中按 `discardable`；`discardable=false` 时若不存在任何合法非红中弃牌（手中仅有红中）则红中作为兜底可打；
  - `xlch_hz` 已胡者摸一打一：`discardable=true` 保持只能打刚摸的牌；若刚摸红中且 `discardable=false`：允许打任意手中非红中牌；
    若手中无任何非红中牌则允许打红中兜底。`autoAction` 同规则实现；客户端 `drawOnly` 选择集合同步允许这些兜底牌。
- 红中弃牌响应：
  - `discardHuable=false && discardMeldable=false`：不打开 claim 窗口，直接下家摸牌；不写 `passedHu`；不挂 `gangShootSeq`；
  - `discardHuable=true`：红中弃牌正常打开 claim 窗口；胡候选按 `checkHu(tile=红中, selfDraw=false, robbingKong=false)`；
    若红中来自杠后补牌，**照常挂 `gangShootSeq`**（杠上炮/呼叫转移/退回规则与普通牌一致）；若有人过胡，按 `passHuMode` 写 `passedHu`（tileType=31）；
  - `discardMeldable=true`：天然红中 2/3 张可碰/直杠（字牌副露）；优先级胡 > 杠 > 碰；
  - `discardable=false` 的红中不会进入弃牌，以上仅对兜底或 `discardable=true` 出现。
- `checkHu` 红中门控（修复抢杠矛盾）：
  - `selfDraw=true` 且 tile 红中：`asWinningTile` 必须 true，否则 false；
  - `selfDraw=false && robbingKong=false` 且 tile 红中：需 `asWinningTile && discardHuable`；
  - `selfDraw=false && robbingKong=true` 且 tile 红中：**仅需 `asWinningTile`**（`discardHuable` 不控制抢杠；抢红中杠按现有抢杠流程：杠无效、杠分退回、算抢杠胡番）；
  - 非红中 tile：照常；天然缺门牌始终不能胡。
- 碰/杠别的牌：`useInClaims` 按 §6.5；`useInClaims=false` 时红中不计入；
  暗杠红中仅 `meldable=true` 且 4 天然红中；
  补杠查找/视图候选按 `effectiveType ?? tileType(tiles[0])`。
- 换三张：按 §4.3；`validateExchangePick(hand, tiles, rules)` 与协议纯函数共用；`exchangeHands` 实体转移；
  客户端按 `exchangeable` 与同一函数校验；自动选牌优先数牌同花色。
- `claimsForMe`（view）：按 `checkHu`/`canPeng`/`canGangFromDiscard`/补杠候选与上述规则生成；不出现红中暗杠死按钮（除非 `meldable` 4 张）；
  不抛 `countTiles` 越界错误。

## 7. 后台/客户端/文档/一致性

- 后台 `HZ_RULES_FORM` 四组字段：
  - 红中相关：`hz.hongzhong.discardable/discardHuable/discardMeldable/meldable/exchangeable`
  - 癞子相关：`hz.wildcard.substituteLackSuit/allowOverFour/asWinningTile/useInClaims`
  - 番型相关：`hz.fan.effectivePatterns/sevenPairsWithWildcard/wildcardRoot/wildcardLongQiDui/goldenWaitMode`
  - 其余规则：`hz.other.tingIncludesRedDragon` + 现有四川表单分组（番表/流程/杠/荒庄/计时）
  - 保存必须保留 `preset='chengdu_hz'` 与 `hz`，不得走普通四川渲染器写回 `preset:'chengdu'`；新增协议门禁测试
    `admin-hz-rules-form.gate.test.ts`（字段集合=默认对象键集、枚举/异常、预设保存保持）。
- 后台骨架：配置 tab/nav/labels/默认值/键校验全部补两变体；表单探针/静态闸更新（见 §5.2）。
- 客户端：新增两卡与两套唯一 theme；规则摘要/介绍读取 `hz`（动态显示 112 张、各配置状态、默认文案）；
  `MahjongBoard` 规则门控（`isXlchFlow`、`hz`、`exchangeable`、`discardable`兜底、`counts` 防护）；
  `MahjongMeld` 展示红中副露；`MahjongSettlement` 血流判断用 flow helper；历史标签/旧版本降级；
  `useClientConfig` 对 `hz` 做可选结构守卫（坏形状忽略不抛）。
- 文档：`docs/games/mahjong.md` 补红中变体章节、牌堆/流程/配置语义/默认值、六变体 170 键、后台说明；
  `doc-sync.test.ts` 锚定（112/60、默认无根/无龙七对/金钩钓 natural、六变体/170 等）。
- conformance：既有 slice 修正硬编码（138/148/四变体/driver xlch）；新增红中 slice 覆盖两变体建局/发牌/换三张/胡牌结算/
  34 位记录写入查询/关键配置开关（默认 + 一项非默认，finally 还原）。

## 8. 性能预算与暴力对拍（修复 H3）

- 最坏基准用例（固定夹具，写入测试/脚本）：
  1. `0 副露 + 4 红中 + 9 天然牌`（13 张听牌枚举）与 `0 副露 + 4 红中 + 10 天然牌`（14 张胡牌评估）；
  2. `useInClaims`/`meldable` 副露各一例。
  基准方法：预热 10 次，取 100 次中位数；同时记录无红中同形状基线；验收目标 `tingResult` 相对基线 ≤10× 且单次 ≤50ms（CI 机器；
  基准脚本输出数值并失败时给出实际值，不做易抖动的单毫秒断言）；测试用 spy 断言同版本视图缓存只计算一次。
- 独立暴力 oracle（修复假绿）：
  - 与生产分解器不共享递归/剪枝：直接枚举红中代位为 `S` 中数牌的所有多重集分配（`allowOverFour` 控制是否允许某型 >4），
    再对每个具体化牌集合用**独立写法**枚举全部面子/将/七对分解，映射回有效结构；
  - 对照生产 `huDecompositions` 的**完整分解集合**（去重/规范化后集合相等），不只比 `canHuShape`；
  - 覆盖 w=0..4、副露 0..4（含普通/癞子/字牌副露夹具）、缺门、`allowOverFour` 双向、`substituteLackSuit` 双向、
    `sevenPairsWithWildcard` 双向、`useInClaims` 副露夹具；
  - `allowOverFour=false` 用例必须断言「含 5 张同型的那个分解不存在」，而非只断言仍有其它胡法。

## 9. 暗上线、发布顺序与真实门禁（修复 B8）

- 现状核实：仓库**没有**客户端最低版本/强制更新机制（`docs/design.md` 标注 MVP 未使用；`client-gate.service.ts` 仅
  `client.appEnabled`/`client.h5Enabled`；无版本配置键/中间件）。本设计不假设它存在。
- 真实门禁链：
  1. 新变体种子 `enabled=false`、场次/补位全关（暗上线），走现有变体开关执法（关闸 ⇒ 新入口 12012/存量票处理）；
  2. 所有服务（含 `api-gateway`、`config-service`、`admin`）先于开启升级：`game-service`（识别新变体/preset/hz）→
     `room-service` → `user-service`（34 位记录校验）→ `api-gateway`/`config-service` → `admin`；旧严格解析器不认
     `chengdu_hz`/`hz`/新规则键，旧网关 `validateOutbound` 不认新 variant/红中牌；
  3. 旧客户端：无新卡片、匹配/加入不携带新 variant（队列分离、房间 variant 相等校验 12012）、不展示新变体；
     由于旧客户端无法选择/加入新变体，且旧网关升级完成前不得开启，开启前无需假设版本强制更新机制即可隔离；
  4. 若产品确实要求“最低客户端版本/强制更新”，需另行立项添加配置键与客户端版本校验（不在本片范围）。
- 回滚：先关闭 `xzdd_hz`/`xlch_hz` 开关并等在途局结束；再逆序回滚服务；确认旧解析器不会读到已写入的 chengdu_hz/hz 配置。

## 10. 实现切片建议（按 dev-process 多子系统拆片）

| 片 | 内容 | 独立 DoD |
|---|---|---|
| S1 | 变体接入骨架：配置键/迁移、`chengdu_hz`/`hz` 配置解析校验、108→112 动态牌堆接口、34 位记录接口、视图形状、客户端卡片/后台/队列/开关（默认配置，新变体保持 `enabled=false` 不可开） | 协议/配置/迁移/队列/记录/前台卡/后台探针/conformance 基础全绿；此片仅暗上线骨架，**不得开启新变体**，开启依赖 S2 完成 |
| S2 | 癞子分解器 + `fan` 配置 + features/scoring + 听牌/结算/查叫/花猪/性能基线/oracle | shared/game-service 全量测试 + 基准达标 |
| S3 | 红中/癞子交互：`discardable` 兜底、`discardHuable`/`discardMeldable`、抢杠/杠上炮、`asWinningTile`/`tingIncludesRedDragon`、托管/机器人 | 动作/claims/settle/视图测试覆盖 |
| S4 | `useInClaims`：副露模型 `effectiveType/wildcardCount`、构造/补杠/抢杠/视图/记录/客户端展示 | 协议校验/服务端/客户端测试 + tdh/sx 回归 |
| S5 | `meldable`/`discardMeldable`：红中字牌副露/暗杠/补杠/杠分/番型 | 专项测试 + 回归 |
| S6 | `exchangeable=true`：协议形状放宽/引擎校验/出站/客户端选牌/自动 | 协议/引擎/客户端正反测试 |
| S7 | 客户端完整交互、后台表单/探针、文档、conformance 新 slice、全量验证 | 全仓 `pnpm test`/`lint`/`verify:admin`/探针/conformance |

> 建议顺序：S1 骨架 → S2（必备）→ S3 → S4/S5/S6（可按产品优先级排，但均在本设计范围）→ S7 收口。

## 11. 测试判据（完整矩阵）

### 11.1 协议/配置/后台/变体接入

- 变体六值/标签/顺序/helpers；客户端卡片/theme 唯一 token/历史标签/精确键集断言更新。
- `parseMahjongRules` chengdu_hz：默认值、完整往返、逐字段非法值、`hz` 部分对象合并默认、依赖校验（§4.1）、
  普通分支拒绝 hz/chengdu_hz、tdh/shanxi 严格分支；`assertMahjongRulesVariant` 全入口交叉负例（§5.1）。
- `CONFIG_KEYS` 170、迁移 up/down/幂等/默认值/种子列表、`parseConfigValue` rules/levels/键分组、config-service 六槽输出、
  `verify:admin`、`verify:admin-mahjong-rules`、`verify:admin-tdh-rules`、`admin-hz-rules-form` 门禁。
- 协议校验：三模式 tile 校验覆盖视图/结算/亮牌/`huTile`/claims；`xzdd_hz/xlch_hz` 接受红中拒绝其它字牌；
  普通四川拒绝红中；tdh/sx 接受全部字牌；动作 exchange 形状与引擎校验（含混合花色协议通过/引擎拒绝）。
- 队列/房间/记录：新变体 6 段键、解析/扫描/取消/深度指标、档位/倍率/场次/补位、开关执法、`PdkStartFailureReason`、记录 34 位/旧 27 位。

### 11.2 引擎与配置语义（正反 + 组合）

- 无红中回归：现有 shared 测试在调用点补 `null` 后断言结果逐字一致；tdh/sx 红中普通箭牌碰/杠/胡回归。
- 分解器/oracle：§8 矩阵；稳定排序与 tie-break 代表分解断言；`pairNaturalCount/pairWildcards` 不同同型分解不被合并。
- `hz.hongzhong`：每项 true/false；`discardable=false` 正常局禁打 + 4 副露单红中摸红中兜底 + xlch_hz 已胡摸红中
  （打非红中/仅红中兜底/自动/客户端 drawOnly）+ `asWinningTile=false` 无死锁；`discardHuable` 点炮胡红中、
  红中来自杠补牌 → `gangShootSeq`/杠上炮/转移/退回、过水记录；`discardMeldable` 碰/杠红中弃牌；`meldable` 红中碰/杠/
  暗杠/补杠/字牌副露计番/杠分/`perGang`/`rootIncludesKong` 不计根；`exchangeable` 协议/引擎/出站/客户端/自动全链路。
- `hz.wildcard`：`substituteLackSuit` 手牌分解 vs 响应仍禁缺门；`allowOverFour` 双向含副露有效计数；
  `asWinningTile` false 自摸/点炮/抢杠红中均禁、听牌不列；`useInClaims` 消耗优先级（2天然/1天然+红/2红）、直杠、碰后补杠、
  含红中副露分解/番型/不计根、补杠/抢杠、`claimsForMe` 候选、记录/视图字段；false 拒绝。
- `hz.fan`：`effectivePatterns` true/false（含天然红中字牌副露在对对胡的例外、断幺九 `hasTerminalTile`）；
  `sevenPairsWithWildcard`（含红中七对/清七对/龙七对链路、天然七对不受影响）；`wildcardRoot`（3天然+1红、4天然+1红只1根、
  4红中、天然四张、杠）与 `wildcardLongQiDui`（龙/清龙/双龙/三龙/根扣除 `rootCount-1`）；`goldenWaitMode` off/natural/effective
  四类牌例（天然胡牌张在将、天然胡牌张在刻子+红中将、自摸红中将、听牌/查叫同口径）；精确断言 `baseName/items`（如
  根+1、金钩钓+1、清一色+3 的有无）而非 `fan>0`。
- `hz.other`/其余规则：`tingIncludesRedDragon` 四端口一致（提示/tingSeats/查叫/退税，含仅红中可胡牌例）；
  `scoringPolicy='additive'` 与 `huazhuMode='burn48'` 红中组合测试；`sbrGoldEnabled` 对四川系读取。
- 交互：最后四张必胡、抢杠（天然补杠 + 红中字牌补杠 + 含癞子副露补杠）、过水、杠上花/炮、血流已胡摸红中、
  血流多次胡、查叫/花猪/退税、托管/机器人自动动作、听牌红中张数口径（只按手牌数，沿用现有约定）。
- 性能/oracle/缓存：§8。

### 11.3 客户端/记录/文档/一致性

- 客户端：两卡/主题/大厅排序、规则弹层/摘要 `hz` 展示、换三张 `exchangeable` 正反+3红/混合红选中、`drawOnly` 红中兜底、
  红中牌面/副露展示、`counts` 防 NaN、历史标签/旧版本降级、`isMahjongRulesView` 坏 `hz` 不抛。
- 记录：`buildMahjongRecord` 34 位/记录 melds 新字段；user-service 校验；历史接口与客户端展示。
- 文档/一致性：`doc-sync` 锚点、`verify:admin`、`verify:admin-mahjong-rules`、`verify:admin-tdh-rules`、
  conformance 新 slice 与既有 slice 修复；全量验证命令：
  `pnpm -C packages/protocol test`、`packages/shared`、`config-service`、`game-service`、`room-service`、
  `user-service`、`api-gateway`（如存在）、`apps/client test`+`lint`、`pnpm verify:admin`、`pnpm test`、`pnpm lint`、
  conformance（合 master/权威轮）。

## 12. 错误处理与边界汇总

| 场景 | 处理 |
|---|---|
| 普通变体 | 规则/流程/牌堆/编码/展示/副露字段零变化；红中被既有校验拒绝 |
| 新变体暗上线 | 迁移种子 disabled；开关关闸既有 12012/1201x；开启前全服务+网关升级 |
| 配置非法 | `parseHzRules` 拒绝未知键/类型/枚举/依赖冲突；variant↔preset 所有入口拒绝 |
| `discardable=false` 死锁 | 仅红中可打时兜底允许打红中；xlch 已胡摸红中打非红中/兜底；自动/客户端同规则 |
| 红中弃牌来自杠补牌 | `discardHuable=true` 时照常杠上炮/转移/退回；全关时不开窗口不记 `gangShootSeq` |
| 抢红中杠 | `robbingKong=true` 只受 `asWinningTile` 控制，不受 `discardHuable` |
| `tingIncludesRedDragon=false` | 四端口统一按未听（提示/tingSeats/查叫/退税）；实际胡牌仍按 `asWinningTile`，文档明确 |
| `allowOverFour=false` | 手牌有效牌+副露有效牌同型 ≤4；分解/ting/ oracle 一致 |
| 副露特殊字段 | 仅 hz 变体出现；普通变体/旧记录不得出现；校验与记录 schema 放行合法值 |
| 旧客户端/网关 | 无新卡/不带新 variant/旧网关拒绝红中；暗上线 + 先升级网关后才可开启；无版本强制假设 |
| 回滚 | 先关新变体开关、等在途结束、逆序回滚；确认旧解析器不读新规则 JSON |

## 13. 风险

1. **范围大**：两变体 + 配置化引擎含 `useInClaims`/`meldable`/`exchangeable` 复杂分支；按 §10 切片独立提交/回滚，
   先完成 S1–S3 基础可用链路，再逐片打开 true 分支（默认全关不阻塞基础玩法）。
2. **配置组合与语义复杂度**：用 §4.2 真值表 + 参数化测试 + 独立 oracle 锁住；依赖冲突 parser 拦截；默认值走安全路径。
3. **副露模型扩展**：`MahjongMeldView` 新字段涉及协议/记录/客户端/视图；tdh/sx 缺省字段保持旧形状，全量回归。
4. **性能**：worst-case 0 副露 4 红中；`scoreDecomps` 复用 + 视图缓存 + 基准脚本。
5. **机械闸/硬编码**：§5.2 清单逐项核对（148→170、六槽、队列正则、探针、slice-39 138/148、driver xlch、客户端 theme 唯一性）。
6. **发布兼容**：无强制更新机制；依赖暗上线、队列隔离、旧网关升级顺序；需要最低版本时另立项。

## 14. 涉及文件（预估）

- 协议：`packages/protocol/src/mahjong/{variant,types,rules,client-view,rule-summary,tile,index}.ts`（可新增 `hz-rules.ts`）、
  `config.ts`、`validate.ts`、`rpc.ts`、`settlement.ts`、测试；`packages/protocol/src/config.test.ts`。
- 共享规则：`packages/shared/src/mahjong/{wildcard(新),deck,exchange,lack,meld,hu,features,scoring,ting,claims,actions,session,settle,index}.ts`、`rules.ts` 导出面、`doc-sync.test.ts`、全量测试。
- 服务端：`game-service`（`record/view/runtime/game.service` + tests）、`room-service`（`config-cache/match/rooms/message.router/ws.gateway/settle/robot-funding/metrics` + tests）、`user-service`（`record.rpc.controller` + tests）、`config-service`（`client-config.controller`、新迁移、probe/tests）、`api-gateway` tests。
- 后台/脚本：`admin/app.js`、`scripts/admin-mahjong-rules-form-probe.mjs`、`admin-config-tabs-probe.mjs`、`verify-admin-static.mjs`、新增 admin HZ 表单门禁测试。
- 客户端：`gameModes.ts`、`uni.scss`、`stores/game.ts`、`composables/useClientConfig.ts`、`pages/{game,lobby,history}`、`components/{GameRuleDialog,MahjongSettlement,table/mahjong/MahjongBoard,MahjongMeld,MahjongDecisionTray}` 及样式/测试。
- 文档/一致性：`docs/games/mahjong.md`、本 spec、`tools/conformance/src/{slices,lib/mahjong-driver,run}.ts`。

## 15. 审查记录

### 15.1 v3 设计对抗审查（独立 reviewer，2026-12-19）

审查结论：v3 不可进入实现计划；以下全部阻断/高优先级项已在 v4 处置：

| 级别 | 编号 | 发现 | 处置 |
|---|---|---|---|
| 阻断 | B1 | `exchangeable=true` 被协议 `exchange`/`exchangeResult` 硬拒且 C→S 无 rules 上下文 | D11/§4.3：协议只校验 3 张合法四川/红中形状，同花色/配置由引擎 `validateExchangePick(hand, tiles, rules)` 权威校验；出站/客户端复用同一协议纯函数；更新既有协议测试契约 |
| 阻断 | B2 | variant↔preset 未在写入/读取/开局/runtime 落地；新变体缺键回落 chengdu；config.ts 键分组/levels 分支漏 | §5.1 全入口强制 `assertMahjongRulesVariant`；config.ts 键分组/levels/新变体倍率同步；补交叉负例 |
| 阻断 | B3 | `discardable=false` 在 4 副露仅红中、xlch 摸一打一、`asWinningTile=false`、高 `minFanToHu` 下死锁 | D12/§6.6：无合法非红中弃牌时红中兜底可打；xlch 已胡摸红中可打非红中，无则红中兜底；自动/客户端同规则；补服务端/超时/托管/客户端用例 |
| 阻断 | B4 | `meldable` 字牌副露与 `effectivePatterns` 对对胡矛盾；4 红中根/龙未定义；`rootCount` 与 `dragonCount` 未拆分；`hasTerminalTile` 未定义 | §4.2.3/§6.3：定义 `hasWildcardSubstitution`、天然字牌副露例外、`rootCount`/`dragonCount` 公式与 gen 扣除、4 红中/4天然+1红/3天然+1红/6 有效张边界；`hasTerminalTile` 仅数牌且按配置；精确 items 断言 |
| 阻断 | B5 | 副露无有效牌型/癞子来源字段；含癞子碰杠消耗不确定；补杠匹配/暗杠/杠分/计分未定义 | D10/§6.5：`MahjongMeldView.effectiveType/wildcardCount`；天然优先再红中的确定性消耗；补杠按有效牌型；字牌杠/癞子杠计分与 `kongCount`/根口径明确；协议/视图/记录/客户端同步 |
| 阻断 | B6 | 红中弃牌来自杠补牌与 `gangShootSeq` 自相矛盾；`discardHuable` 误控抢红中杠 | §4.2.1/§6.6：`discardHuable=true` 时红中弃牌照常杠上炮/转移；抢杠红中只受 `asWinningTile` 控制；补正反用例 |
| 阻断 | B7 | `tingIncludesRedDragon=false` 与“实际自摸仍可胡”在查叫/退税/提示口径冲突 | §4.2.4：明确四端口统一按未听（提示/tingSeats/查叫/退税），实际胡牌仍按 `asWinningTile`，文档显式记录并测试四端口；如要完全一致可设 `asWinningTile=false` |
| 阻断 | B8 | spec 假设不存在的客户端最低版本/强制更新机制 | §9：改为真实门禁（暗上线 + 全服务/网关先升级 + 旧客户端无新卡/不带新 variant/队列隔离）；强制更新如需另立项 |
| 高 | H1 | 大量变体硬编码遗漏（config 键组/validate/rules/客户端 variants/历史/theme/board/admin/scripts/verify-admin/conformance/driver/PdkStartFailureReason 等） | §5.2 逐文件清单 + §7/§11 测试与门禁要求 |
| 高 | H2 | 配置真值表缺口（effectivePatterns 与七对、allowOverFour 范围、goldenWait 元数据/去重、substituteLackSuit 与 claims、依赖冲突、SBR/additive/burn48 矛盾） | §4.1–4.2 逐项定义；additive/burn48 改为完整支持（sbrGoldEnabled 对四川系读自身键）；§6.2 去重键含将牌构成 |
| 高 | H3 | 性能基准不可执行/假绿；oracle 与实现同构 | §8：固定最坏夹具（0 副露 4 红中）、预热/中位数/相对基线/50ms、缓存 spy；独立暴力 oracle 比完整分解集合、覆盖矩阵、allowOverFour 精确断言 |
| 高 | H4 | 测试判据遗漏/矛盾（“逐字通过”与必填参数冲突、缺死锁/杠上炮/抢杠/副露/字牌杠/番型精确断言/客户端/迁移/缓存） | §11 补全；改为“调用点补 null 后断言结果一致”；精确 items/fan/字段断言；新增切片 §10 |
| 高 | H5 | 范围与切片 | §10 拆 S1–S7，每片独立 DoD；基础片与配置 true 分支解耦 |
| 低 | L1 | 27/108 注释、客户端 hz 守卫、历史标签、parseHzRules 部分合并、ting 红中只看手牌、shared 导出面、顺序/主题、metrics 标签、文档/流程 | 已分别并入 §4.1/§5.2/§5.3/§7/§11/§12 |

### 15.2 v2 审查与 builder check（历史保留）

- v2 的 B1–B7/H1–H6 与 builder check 两项问题（有效牌 >4、金钩钓判定）已由 v3/v4 重构吸收；
  v4 的 `wildcard.allowOverFour` 与 `fan.goldenWaitMode` 即对应可配置项。旧记录见 git `003174e`。

### 15.3 待用户确认

- 本 v4 路线：新增 `xzdd_hz`/`xlch_hz` 两玩法，`chengdu_hz`+`hz` 四组规则全配置化；默认值与 §4.2 真值表是否认可。
- 确认后进入实现计划（按 §10 切片），先做 S1/S2 基础链路，再推进 S3–S7。
