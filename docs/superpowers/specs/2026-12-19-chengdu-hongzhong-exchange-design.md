# 成都麻将在新增玩法下支持换三张 × 带红中（万能癞子）设计

- 日期：2026-12-19
- 状态：按用户裁决（新增玩法路线、两个红中玩法、规则全部配置化）重写（v3）；待设计对抗审查与用户确认
- 适用变体：现有 `xzdd` / `xlch`，新增 `xzdd_hz` / `xlch_hz`
- 流程依据：`docs/dev-process.md`

## 1. 背景与最终方向

用户最终裁决：

1. **大厅同时开放红中玩法和普通玩法** → 走**新增玩法（新 `MahjongVariant`）**，不是把红中塞进
   `xzdd`/`xlch` 的规则开关。
2. **两个红中玩法都做**：`xzdd_hz`（红中血战到底）、`xlch_hz`（红中血流成河）。
3. **之前不确定的红中/癞子/番型/其余规则全部做成可配置项，不写死**；普通 `xzdd`/`xlch`
   的行为与规则形状保持不变。

因此本设计把原 v2 的「后台正交开关」替换为：

- 新增 2 个变体 + 各自 11 个配置键（暗上线）；
- 新增四川红中规则预设 `chengdu_hz` + 嵌套 `hz` 配置对象，按后台四组呈现：
  **红中相关 / 癞子相关 / 番型相关 / 其余规则**；
- 换三张仍是每个变体规则里的 `exchangeThreeEnabled`（普通/红中 × 血战/血流各自可配）；
- 共享四川引擎按 `hz` 配置参数化，所有不确定口径由配置决定。

## 2. 范围

### 2.1 做

- 新增变体 `xzdd_hz`、`xlch_hz` 的全平台接入：协议/配置键/迁移/后台/匹配队列/客户端卡片/
  历史标签/记录/结算/机器人/开关执法/conformance。
- 新增 `chengdu_hz` 规则预设与 `hz` 配置对象（四组配置项，含语义与默认值）。
- 四川引擎红中癞子能力：112 张牌堆、癞子分解器、番型特征按配置判定、听牌/查叫/花猪/
  托管/机器人/血流多次胡/血流摸一打一。
- 协议的牌校验、记录 34 位编码、后台表单、客户端选牌与展示、规则摘要/介绍、文档与测试。
- 发布顺序与旧客户端门禁。

### 2.2 不做（YAGNI）

- 不改变普通 `xzdd`/`xlch`/`tdh`/`sx` 的默认规则与规则 JSON 形状（`hz` 只允许出现在
  `chengdu_hz` 预设/new 变体中）。
- 不做其他字牌（风牌、发财、白板）作为癞子；红中之外红中玩法仍只用万/筒/条 + 红中。
- 不做新 `GameType`；红中玩法属于 `gameType='mahjong'` 的新变体。
- 不做好友房红中规则覆盖（沿用变体级全局配置；`sx` 的 `sxRules` 覆盖不扩展到红中）。
- 不做自定义癞子牌种（如发财/白板作癞子）、不做红中数量配置（固定 4 张）。
- 不重新设计牌桌；仅补红中牌面展示与选牌门控（`jian-1.png` 素材已存在）。
- 不支持旧客户端/旧网关进入红中玩法局（暗上线 + 最低版本门禁）。

## 3. 方案对比与决策表

### 3.1 玩法 vs 配置（用户裁决）

| 方案 | 做法 | 取舍 | 结论 |
|---|---|---|---|
| 后台规则开关（v2） | `xzdd`/`xlch.rules` 加 `hongzhongEnabled` | 改动小，但大厅无法同时开放红中与普通玩法，同一变体只能跑一种组合 | 放弃（用户改为新增玩法） |
| **新增玩法（v3）** | 新增 `xzdd_hz`/`xlch_hz` 两个变体 + 独立配置/卡片/队列 | 大厅可同时开放；独立开关/场次/倍率/档位；配置键 +22（148→170）及配套机械改动 | **采用** |
| 每组合拆 4 个变体 | 再加换三张开关拆出的卡片 | 配置键/队列/后台翻倍 | 不做；换三张仍用变体规则开关 |

### 3.2 决策表

| # | 决策 | 结论 |
|---|---|---|
| D1 | 新增变体 | `MAHJONG_VARIANTS = ['xzdd','xlch','xzdd_hz','xlch_hz','tdh','sx']`；标签：红中血战到底 / 红中血流成河；`MAHJONG_VARIANT_LABELS` 与客户端 `GAME_MODES` 同步 |
| D2 | 流程/引擎复用 | 新增流程辅助（`mahjongFlowOf`/`isXlchFlow`/`isSichuanVariant`/`isHongzhongVariant`）；`xzdd_hz` 走血战流程、`xlch_hz` 走血流流程；共享四川引擎按 `hz` 配置参数化；现有 `xzdd`/`xlch` 行为零变化 |
| D3 | 红中规则预设 | `MahjongPreset` 增加 `'chengdu_hz'`；`MahjongRulesConfig` 增加可选 `hz?: HzRulesConfig`；`variant xzdd_hz/xlch_hz ⇔ preset='chengdu_hz' + hz`，普通变体拒绝 `hz`/`chengdu_hz`（`assertMahjongRulesVariant` 扩展） |
| D4 | 配置键 | 每个新变体 11 键（与 tdh/sx 同构：enabled/三场次/两补位/entryMultiplier/rakePercent/sbrGoldEnabled/rules/levels）；全平台 148→170 键；新迁移种子两变体全暗（enabled=false、场次/补位/SBR=false、倍率 10、抽水 0、rules=默认 hz 规则、档位默认四档），`INSERT IGNORE` 幂等 |
| D5 | 牌堆与编码 | 红中变体固定 108+4=112 张（红中 `{s:4,r:1}`），发牌 4×13，牌墙 60；换三张不改变张数；记录/协议手牌编码 34 位；普通变体 108/27 位不变 |
| D6 | 红中相关配置 | `hz.hongzhong` 配置组（见 §4.3）；默认：可打出、不可被响应、不可碰杠、不可换三张 |
| D7 | 癞子相关配置 | `hz.wildcard` 配置组（见 §4.3）；默认：不可代缺门、允许有效牌 >4、可作为胡牌张、不可替牌参与碰杠 |
| D8 | 番型相关配置 | `hz.fan` 配置组（见 §4.3）；不写死；默认按「不因癞子额外增强番型」的保守值（有效牌型判定开、七对可补对开、红中不计根/不升龙七对、金钩钓仅天然胡牌张在将牌成立） |
| D9 | 其余规则配置 | `hz.other` 配置组 + 复用现有四川顶层规则字段（换三张、定缺、过水、杠分、花猪、查叫、番表/封顶、超时等）；后台「其余规则」分组展示 |
| D10 | 协议校验 | 按变体判定：`tdh/sx` allowHonors；`xzdd_hz/xlch_hz` 允许红中但拒绝其他字牌；`xzdd/xlch` 维持只允许数牌；`exchange` 动作校验按 `exchangeable` 配置决定是否允许红中作为花色补位；记录宽度按变体（user-service 用 `isHongzhongVariant`） |
| D11 | 双真源禁止 | 红中/癞子/番型全部规则判定集中在 shared 规则层（`wildcard.ts` + `hu.ts` + `features.ts` + `scoring.ts`），客户端/服务端管理端只读写规则配置，不另写判定 |
| D12 | 暗上线与旧客户端 | 新变体种子 `enabled=false`，按现有变体开关门控；旧客户端/旧网关不认新变体、拒绝红中牌；必须在所有服务和客户端最低版本门禁就绪后才在后台开启（§4.11） |
| D13 | 普通玩法隔离 | 共享 `meld.ts` 等 tdh/sx 共用代码不全局拒绝红中；四川红中行为只在 `isHongzhongVariant` 路径按配置生效；tdh/sx 红中是普通箭牌，回归测试锁定 |
| D14 | 后台/表单/探针 | 新变体后台节点使用现有四川表单 + 新增 `HZ_RULES_FORM`（四组）；`scripts/admin-mahjong-rules-form-probe.mjs` 扩展覆盖，协议表单门禁同步；`verify:admin-mahjong-rules` 必跑 |
| D15 | 文档与一致性 | `docs/games/mahjong.md` 增加红中变体章节/配置键/规则口径；新增 conformance 红中 matrix slice；配置键计数/形状断言同步到 170 |

## 4. 实现设计

### 4.1 变体与流程辅助（协议层唯一真源）

文件：`packages/protocol/src/mahjong/variant.ts`、`types.ts`、`rules.ts`、`client-view.ts`、`rule-summary.ts`、`config.ts`、`validate.ts`。

```ts
export const MAHJONG_VARIANTS = ['xzdd','xlch','xzdd_hz','xlch_hz','tdh','sx'] as const;
export type MahjongVariant = (typeof MAHJONG_VARIANTS)[number];

export type MahjongFlow = 'xzdd' | 'xlch' | 'tdh' | 'sx';
export function isSichuanVariant(v: MahjongVariant): boolean; // xzdd/xlch/xzdd_hz/xlch_hz
export function isHongzhongVariant(v: MahjongVariant): boolean; // xzdd_hz/xlch_hz
export function mahjongFlowOf(v: MahjongVariant): MahjongFlow; // hz → xzdd/xlch 基础流程；tdh/sx 自身
export function isXlchFlow(v: MahjongVariant): boolean; // mahjongFlowOf(v) === 'xlch'
```

- `MAHJONG_VARIANT_LABELS` 增加 `xzdd_hz: '红中血战到底'`、`xlch_hz: '红中血流成河'`。
- 所有共享引擎/视图/记录/settle 中的 `variantOf(s) === 'xlch'` 改为 `isXlchFlow(variantOf(s))`；
  `variantOf(s) === 'tdh'/'sx'` 分派保持；其余归四川红中/普通引擎。
- `parseMahjongVariant`/`isMahjongVariant` 自动接受新值；旧会话缺省仍 `xzdd`。
- `config.ts`：`CONFIG_KEYS` 增加两变体各 11 键（键数 148→170），`ClientGameConfig.variants` 类型
  增加 `xzdd_hz`/`xlch_hz` 槽；`parseConfigValue` 对新变体 rules 键走 `parseMahjongRules`。
- `validate.ts`：
  - `assertTile` 模式：`sichuan`（s<=2）、`sichuan+redDragon`（s<=2 或 `{s:4,r:1}`）、`all`；
  - 视图：`isHongzhongVariant(variant)` ⇒ `sichuan+redDragon`；`tdh/sx` ⇒ `all`；`xzdd/xlch` ⇒ `sichuan`；
    覆盖 hand/lastDrawTile/discards/revealedHands/declareTingTiles/huInfos/claimsForMe 内所有 tile；
  - 结算：按 `variant` 同上；`revealedHands[].huTile` 也校验；
  - 动作：`exchange` 动作的 tile 校验在红中变体且 `exchangeable=true` 时允许红中（见 §4.4）；
    其他动作维持现状（非法牌由引擎拒绝），注释说明；
  - 客户端/网关 `validateInbound`/`validateOutbound` 无需额外字段，由 variant 决定。

### 4.2 规则配置（`chengdu_hz` + `hz` 对象）

文件：`packages/protocol/src/mahjong/rules.ts`（或新增 `hz-rules.ts` 并在 protocol 导出）。

```ts
export type HzGoldenWaitMode = 'off' | 'natural' | 'effective';

export interface HzHongzhongRules {
  discardable: boolean;        // 红中能否打出
  discardHuable: boolean;      // 打出的红中能否被点炮胡（要求 asWinningTile）
  discardMeldable: boolean;    // 打出的红中能否被碰/杠（作为字牌；要求 meldable）
  meldable: boolean;           // 红中本身能否碰/杠/暗杠（作为字牌）
  exchangeable: boolean;       // 红中能否参与换三张（可补花色）
}
export interface HzWildcardRules {
  substituteLackSuit: boolean; // 癞子能否代缺门牌
  allowOverFour: boolean;      // 代位后同型有效牌可超过 4 张
  asWinningTile: boolean;      // 红中能否作为胡牌张（自摸；点炮另受 discardHuable）
  useInClaims: boolean;        // 癞子能否替牌参与碰/杠副露
}
export interface HzFanRules {
  effectivePatterns: boolean;      // 清一色/带幺九/将对/全258/对对胡/七对按有效牌判定
  sevenPairsWithWildcard: boolean; // 七对允许红中补对
  wildcardRoot: boolean;           // 红中代位凑成的四张计根
  wildcardLongQiDui: boolean;      // 红中代位凑成的四张可触发龙七对/清龙七对/双龙/三龙
  goldenWaitMode: HzGoldenWaitMode;
}
export interface HzOtherRules {
  tingIncludesRedDragon: boolean;  // 听牌/查叫候选包含红中
}
export interface HzRulesConfig {
  hongzhong: HzHongzhongRules;
  wildcard: HzWildcardRules;
  fan: HzFanRules;
  other: HzOtherRules;
}
```

默认值（`DEFAULT_HZ_RULES`，原则：普通玩法不受影响；红中玩法可用；番型不做癞子增强）：

```ts
{
  hongzhong: { discardable: true, discardHuable: false, discardMeldable: false, meldable: false, exchangeable: false },
  wildcard: { substituteLackSuit: false, allowOverFour: true, asWinningTile: true, useInClaims: false },
  fan: { effectivePatterns: true, sevenPairsWithWildcard: true, wildcardRoot: false, wildcardLongQiDui: false, goldenWaitMode: 'natural' },
  other: { tingIncludesRedDragon: true },
}
```

严格校验（`parseHzRules`，未知键/非 bool/非法枚举/范围拒绝 ⇒ `ProtocolError`）：

- `discardMeldable === true` 时必须 `meldable === true`；
- `discardHuable === true` 时必须 `asWinningTile === true`；
- 其它组合自由（未启用的开关在对应判定点直接不生效）。

`MahjongRulesConfig`：

- `DEFAULT_CHENGDU_HZ_RULES` = `{ ...DEFAULT_CHENGDU_RULES, preset: 'chengdu_hz', hz: DEFAULT_HZ_RULES }`；
  顶层四川字段（`exchangeThreeEnabled`、`exchangeDirection`、`lastFourForcedHu`、`passHuMode`、`directGangMode`、
  `gangTransfer`、`refundOnDraw`、`huazhuMode`、`huazhuPayees`、`chajiaoEnabled`、`chajiaoAllSameState`、
  `minFanToHu`、`scoringPolicy`、`fanBase`、`fanCap`、`fanTable`、`additiveFanTable`、`rootIncludesKong`、
  `selfDrawMode`、`optionalFans`、`claimWindowMs`、`exchangeWindowMs`、`lackWindowMs`）**全部可配置**，
  后台在红中变体表单中复用现有四川表单分组（作为「其余规则」）。
- `DEFAULT_CHENGDU_HZ_RULES_INPUT`：迁移种子用的规范 JSON（完整默认对象，含 `preset:'chengdu_hz'`、`hz`）。
- `parseMahjongRules`：
  - `preset='chengdu_hz'` 分支：允许 `TOP_KEYS`（不含 `tdh/sx`）+ `hz`，复用四川顶层字段解析逻辑；
    `hz` 缺省补 `DEFAULT_HZ_RULES`，存在则 `parseHzRules`；
  - 普通 `chengdu`/`sbr` 分支对 `hz` 键仍报未知键；`tdh`/`shanxi` 分支仍只接受各自轻量键；
  - `assertMahjongRulesVariant(variant, rules)` 扩展：
    * `xzdd_hz`/`xlch_hz` ⇔ `preset='chengdu_hz' && hz !== undefined`；
    * 其它变体不得有 `preset='chengdu_hz'` 或 `hz`；
    * 原有 `sx` 一致性保持。
  - `mahjongRulesPreset('chengdu_hz')` 返回 `DEFAULT_CHENGDU_HZ_RULES` 的克隆。
- `MahjongRulesClientView` 增加 `hz?: HzRulesConfig`（仅 `chengdu_hz` 出现），`mahjongRulesClientView`
  深拷贝输出；客户端 `isMahjongRulesView` 保持兼容（不新增必需校验）。
- `rule-summary.ts`：新增红中变体的规则介绍/摘要（动态读取 `hz` 与顶层字段；含 112 张、配置状态），
  `buildMahjongRuleSummaryCompact` 对 hz 变体输出 `红中`/`万能癞子` 等标签；静态默认文案新增
  `MAHJONG_XZDD_HZ_RULE_SUMMARY`/`MAHJONG_XLCH_HZ_RULE_SUMMARY`。

### 4.3 配置项语义（必须逐一实现并测试）

#### 4.3.1 `hz.hongzhong`（红中相关）

| 配置 | false 语义 | true 语义 |
|---|---|---|
| `discardable` | 红中不可主动打出（有缺门牌时本来也只能打缺门牌）；`xlch_hz` 已胡者摸到红中时允许改打手中任意非红中牌（避免摸一打一死锁），自动决策同样选非红中牌 | 红中可像普通牌一样打出（受缺门优先约束）；打出后是否被响应由下两项决定 |
| `discardHuable` | 打出红中不产生点炮胡（红中弃牌不进入胡候选） | 打出红中可被他人胡（按红中作癞子补位参与胡牌）；`asWinningTile=false` 时配置非法 |
| `discardMeldable` | 打出红中不可被碰/杠 | 可用手中天然红中（2 张碰/3 张直杠）响应打出的红中，副露为红中字牌刻子/杠（不代位）；`meldable=false` 时配置非法 |
| `meldable` | 红中不可碰/杠/暗杠/补杠 | 红中作为普通字牌可被碰/杠/暗杠/补杠；副露按字牌刻子/杠参与胡牌（`对对胡` 等结构番可计；不参与清一色/带幺九/将对/全 258；红中不计根/不算杠上花补牌以外的特殊番） |
| `exchangeable` | 红中不可选为换三张牌；`validateExchangePick` 拒绝红中；客户端禁选 | 换三张选牌可含红中：非红中牌必须同花色（红中补任意花色）；3 张全红中亦可；`autoExchangePick` 仍优先选纯数牌花色，只有凑不出 3 张同花色数牌时才用红中（13 张含 ≤4 红中时数学上不会走到） |

#### 4.3.2 `hz.wildcard`（癞子相关）

| 配置 | false 语义 | true 语义 |
|---|---|---|
| `substituteLackSuit` | 红中只能代非缺门数牌（18 种）；手牌有天然缺门牌仍不能胡 | 红中代位类型包含缺门花色（但天然缺门牌仍不能胡；等价于全红中面子可代任意数牌，影响牌型判定按有效牌） |
| `allowOverFour` | 代位后同一牌型有效张数不得超过 4（分解器/七对枚举/oracle 都要按 `≤4` 剪枝） | 允许超过 4 张（默认）；根/四张仍由 `fan.wildcardRoot/wildcardLongQiDui` 控制 |
| `asWinningTile` | 红中不能作为胡牌张（自摸红中不能胡；`tingTiles` 不列红中；`discardHuable` 必须为 false） | 红中可作为胡牌张：自摸红中可胡；若 `discardHuable=true` 打出的红中可点炮胡；听牌/查叫按 `other.tingIncludesRedDragon` 列出 |
| `useInClaims` | 响应/副露只能用天然牌：红中不可替牌碰/杠别家弃牌；红中弃牌只能按 `discardHuable/discardMeldable` 规则处理 | 红中可替任意非缺门数牌参与碰/杠响应：响应候选按「天然同型数牌数 + 红中数 ≥ 需求」判定（碰需 2、直杠需 3）；副露记录含红中并标记有效牌型（被响应弃牌牌型）；`peng` 后可补杠（用天然同型牌补齐第 4 张）；副露按有效牌型参与分解/番型，红中部分不计根；不能用于红中弃牌自身的碰杠（那走 `discardMeldable`/`meldable`） |

#### 4.3.3 `hz.fan`（番型相关，全部可配置不写死）

| 配置 | false 语义 | true / 模式语义 |
|---|---|---|
| `effectivePatterns` | 含红中的牌不因癞子代位获得清一色/带幺九/将对/全 258/对对胡；这些番仅在全天然手牌（无红中）时按原口径判定（七对另由 `sevenPairsWithWildcard` 控制） | 清一色/带幺九/将对/全 258/对对胡/七对按代位后的有效牌型判定（清一色：所有有效牌 + 副露同一花色；带幺九/将对/全258 按有效牌） |
| `sevenPairsWithWildcard` | 七对必须全部天然对子；含红中手牌不走七对分解（仍可走标准型） | 七对允许红中补单张/两红中成对；有效 7 对计数按 `effectivePatterns` |
| `wildcardRoot` | 根只认天然四张（3 天然+1 红中不计根；4 红中不计根） | 根按历史有效牌统计：每种牌型有效张数 ≥4 计 1 根（每型最多 1 根，与现有根模型一致）；天然四张与癞子补四张都计；红中本体不计根 |
| `wildcardLongQiDui` | 龙七对/清龙七对/双龙/三龙的定义四张只认天然四张 | 七对中每种有效牌型有效张数 ≥4 计 1 个「龙」（每型最多 1 个，供龙七对/双龙/三龙判定） |
| `goldenWaitMode` | `'off'`：红中玩法不判金钩钓 | `'natural'`：全刻子且胡牌张为天然牌并位于将牌（`pairNaturalCount >= 1`）；自摸红中不成立。`'effective'`：在 `'natural'` 基础上，胡牌张为红中时若将牌含红中代位（`pairWildcards >= 1`）也成立；听牌/查叫用同一判定（不依赖 `selfDraw`） |

> 此外现有顶层番表/加法番表/封顶/自摸加成/可选番继续由原 `MahjongRulesConfig` 字段配置；
> SBR 预设在红中变体中不启用（`sbrGoldEnabled` 恒 false，`preset` 只能 `chengdu_hz`）。

#### 4.3.4 `hz.other` 与「其余规则」

- `other.tingIncludesRedDragon`：`false` 时听牌提示/`tingTiles`/查叫不把红中列为候选（即使 `asWinningTile=true` 实际自摸仍可胡，分数结算按实际）；
  `true` 时当 `asWinningTile=true` 且手中红中数 <4 时把红中列为候选胡张。
- 「其余规则」分组 = 现有四川顶层可配置字段（`exchangeThreeEnabled`、`exchangeDirection`、`lastFourForcedHu`、
  `passHuMode`、`directGangMode`、`gangTransfer`、`refundOnDraw`、`huazhuMode`、`huazhuPayees`、`chajiaoEnabled`、
  `chajiaoAllSameState`、`minFanToHu`、`scoringPolicy`、`fanBase`、`fanCap`、`fanTable`、`additiveFanTable`、
  `rootIncludesKong`、`selfDrawMode`、`optionalFans`、窗口时长）— 全部按原语义生效，不改默认。
- 定缺固定口径：红中不属于任何花色，不参与 `presentSuits`/定缺校验/花猪（无合理可配开关，写死并文档化）。

### 4.4 引擎规则实现（按配置驱动）

#### 4.4.1 新增 `wildcard.ts`（唯一真源）

文件：`packages/shared/src/mahjong/wildcard.ts`，导出：

```ts
export const RED_DRAGON_TILE: Readonly<Tile>; // {s:4,r:1}
export function hzRulesOf(rules: MahjongRulesConfig): HzRulesConfig | null; // preset chengdu_hz / hz
export function wildcardTileOf(rules: MahjongRulesConfig): Tile | null;    // hzRulesOf ? RED_DRAGON_TILE : null
export function isWildcardTile(t: Tile, rules: MahjongRulesConfig): boolean;
export function splitWildcards(tiles: readonly Tile[], rules: MahjongRulesConfig): { natural: Tile[]; wildcardCount: number };
export function allowedSubstituteTypes(lackSuit: MahjongSuit, rules: MahjongRulesConfig): number[];
export function deckTilesForRules(rules: MahjongRulesConfig): Tile[]; // hz: +4 红中
export function wallSizeForRules(rules: MahjongRulesConfig): number;   // 108/112
```

- 红中判定精确 `{s:4,r:1}`；`suitCounts` 只统计 `s<=2`；`presentSuits` 忽略红中；`autoExchangePick` 只选数牌；
  `autoLackSuit` 忽略红中；`hasLackTiles` 只看 `t.s===lackSuit`。
- 只有 `hzRulesOf(rules) !== null`（即 `preset='chengdu_hz'`）的局启用红中规则；普通四川/tdh/sx 不进入该模块逻辑。

#### 4.4.2 胡牌分解（`hu.ts`）

接口（必填参数，编译期强制所有调用方迁移）：

```ts
export interface HuWildcardOptions {
  wildcard: Tile;              // 红中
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
  options: HuWildcardOptions | null, // null = 无癞子（普通局/回归）
): Decomposition[];
export function canHuShape(..., options: ... | null): boolean;
```

- 无红中/普通局传 `null`，走现有纯天然快路径，结果逐字不变。
- `Decomposition` 扩展（癞子路径填）：`wildcardsUsed`、`effectiveHandTiles`、`pairNaturalCount`、`pairWildcards`、
  `effectiveMelds?`（当 `useInClaims` 产生含红中副露时，记录每副副露的有效牌型与是否含癞子）。
- 分解算法：
  - 拆分天然牌 + 红中数 `w`；天然牌含缺门 ⇒ `[]`（定缺硬约束不受配置影响）；张数校验含红中；
  - 代位类型集 `S`：非缺门 18 型；`substituteLackSuit=true` 时扩为 27 型（仍不能有天然缺门牌）；
  - 七对：仅 `melds.length=0`；`sevenPairsWithWildcard=false` 时含红中不走七对（天然 7 对无红中仍可）；
    否则按天然偶数/奇数 + 红中补对，枚举剩余红中对有效牌型组合；
  - 标准型：按 §v2 递归（将牌枚举含天然/1 天然+1红/2红；刻子/顺子含红中补位；顺子覆盖首/中/尾位置；
    全红中剩余枚举；记忆化缓存 **全部合法后缀面子列表**，不能只缓存布尔/单解）；
  - `allowOverFour=false` 时对有效牌型计数剪枝/过滤 ≤4（在将牌/顺子刻子补位/红中对组合/全红中枚举后按最终有效计数校验）；
    oracle 对拍按同一 flag 实现；
  - 去重键含有效结构（七对含有效计数键），输出按规范 key 字典序稳定排序；
  - `effectiveHandTiles` 含代位后的有效牌（不含红中本体）；`effectiveMelds` 处理 `useInClaims` 副露的有效牌型。
- 迁移全部调用方：`scoring.ts`、`claims.ts`、`ting.ts`、`settle.ts`（间接）、`hu.test.ts` 等传 `huWildcardOptionsOf(rules)`
  或 `null`；`isSevenPairs`/`standardDecompositions` 保留为无癞子内部工具并注明；`assertHuInput` 同步签名或注明。

#### 4.4.3 番型特征与计分（`features.ts`/`scoring.ts`）

- `deriveFeatures(hand, melds, decomp, winningTile, context, rootIncludesKong, rules?)` 按 `hzRulesOf(rules)` 求特征：
  - 无 `hz`：现有逻辑逐字不变；
  - 有 `hz`：
    - `fullFlush`/`all258`/`hasTerminalTile`/`terminals(七对)` 基于 `effectiveHandTiles` + 副露有效牌；
      `effectivePatterns=false` 时这些牌型番（含 `allPungs`? `对对胡`）仅在全天然手牌（无红中且无癞子副露）成立；
    - `rootCount`：`wildcardRoot=false` 只统计天然手牌中计数 ===4 的类型 +（`rootIncludesKong` 的天然杠）；
      `wildcardRoot=true` 按每型有效牌数 ≥4 计 1 根（天然/代位均计，每型最多 1 根；红中本体不计根）；
    - 七对龙数：`wildcardLongQiDui=false` 仅天然四张；`true` 按每型有效牌数 ≥4 计 1 龙；
    - `goldenWait` 按 `goldenWaitMode`：
      `off` ⇒ false；`natural` ⇒ `allPungs && pair === tileType(winningTile) && pairNaturalCount>=1`（winning tile 为红中时 false）；
      `effective` ⇒ 在 natural 基础上，winning tile 为红中时 `allPungs && pairWildcards>=1`；
    - 4 红中不计根/不计杠；红中副露（`meldable=true`）按字牌副露特征（不参与花色/幺九/将对/全258，参与对对胡/杠数）。
- `scoring.ts`：多分解/多代位取最大番；并列顺序：`fan` → `multiplier` → `items` 字典序 → 有效牌规范键字典序；
  新增 `scoreDecomps(decomps, input)` 复用已算分解（`tingTiles` 不重复 `huDecompositions`）；`scoreBestHand` 包装。
- SBR 加法番表路径同样按上述特征计算（红中变体只能 chengdu_hz preset，不受 sbr 影响）。

#### 4.4.4 动作/响应/副露/定缺/换三张（`actions.ts`/`claims.ts`/`lack.ts`/`exchange.ts`/`view.ts`）

- 渠道识别：`isHongzhongVariant(variantOf(session))` + `hzRulesOf(session.rules)`；所有新语义仅该路径生效。
- 弃牌 `canDiscard`：有缺门牌 ⇒ 只能打缺门；无缺门牌：红中按 `hongzhong.discardable` 决定；
  `xlch_hz` 已胡者摸一打一：`discardable=false` 且刚摸红中时允许打任意非红中牌（`autoAction` 同样选非红中），
  `discardable=true` 时按原「只能打刚摸的牌」。
- claim 窗口：打出的红中：
  - `discardHuable=false` 且 `discardMeldable=false` ⇒ 不打开窗口直接下家摸牌，不写 `passedHu`、不挂 `gangShootSeq`；
  - `discardHuable=true` ⇒ 胡候选按 `checkHu(..., tile=红中, selfDraw=false)`（红中作癞子补位；`asWinningTile=false` 已被配置校验拒绝）；
  - `discardMeldable=true` ⇒ 碰/杠候选按天然红中张数（2/3）判定，副露为字牌红中刻子/杠；
  - 窗口/过水/抢杠/血流流程复用现有逻辑，红中弃牌不产生 `gangShootSeq`（若弃牌来自杠补牌且是红中，不触发转移/退回）。
- 碰/杠别的弃牌：
  - `useInClaims=false`：只按天然同型牌数量（现有逻辑），红中不计入；
  - `useInClaims=true`：碰/直杠需求可用红中补足（天然同型数 + 红中数 ≥2/3）；副露含红中，记录有效牌型；`peng` 后可补杠（天然同型补第 4 张；含红中杠按有效牌型）；`concealedGang` 仍只允许 4 张天然同型牌（红中不可暗杠，除非 `hongzhong.meldable=true` 时 4 张天然红中可暗杠为字牌杠）；
  - `meldable=true`：天然红中可碰/杠/暗杠/补杠（回答红中弃牌走 `discardMeldable`；自身摸到 4 张红中可暗杠；碰/杠后是字牌红中副露）；
  - `claimsForMe`（`view.ts`）按同一规则生成候选并修复 `countTiles(hand)` 遇红中抛错：
    使用 34 统计/拆分天然牌与红中，排除红中暗杠候选（除非 `meldable=true` 且天然红中 4 张），补杠/碰杠候选按 `useInClaims`。
- `checkHu`：
  - `selfDraw=true` 且 `tile` 是红中且 `asWinningTile=false` ⇒ false；
  - `selfDraw=false` 且 `tile` 是红中且 `discardHuable=false` ⇒ false；
  - 手牌天然含缺门牌 ⇒ 始终 false；
  - 使用癞子版 `huDecompositions` + `scoreDecomps`。
- 换三张：
  - `exchangeable=false`：红中不可选（现有校验 + 客户端禁选 + 自动只选数牌）；
  - `exchangeable=true`：`validateExchangePick` 允许红中；非红中牌须同花色；`exchangeResult.myPick`/协议校验按同一规则；
    `exchangeHands` 实体转移红中；自动超时优先纯数牌花色，不足 3 张同花色数牌时才用红中补（默认 4 红中下仍有 ≥3 同花色数牌）。
  - 客户端换三张选择逻辑从规则视图读 `hz.hongzhong.exchangeable`，与服务端一致（共用一个协议导出校验函数）。
- 定缺：`presentSuits`/`suitCounts` 忽略红中；`validateLackSuit`/`autoLackSuit` 正常；花猪判定不因红中触发；
  手牌仅 1 门数牌 + 红中按现有 1 门规则定缺。

#### 4.4.5 听牌/结算/记录/视图

- `ting.ts`：拆分天然/红中；候选 27 数牌（同型 4 张跳过）+ 红中（`asWinningTile && other.tingIncludesRedDragon && 手中红中<4`）；
  每候选分解一次复用 `scoreDecomps`；不重复分解；`maxFan` 一致；性能基准。
- `settle.ts`：花猪/查叫/退税用上述能力；新变体 `variant` 写入 settlement（已有）；无新增字段。
- `record.ts`：`handTypes = tdh/sx/xzdd_hz/xlch_hz ? 34 : 27`；记录携带新 `variant`；
  `user-service` `invalidMahjongReason` 按 `isHongzhongVariant(handVariant)` 同样选 34（不需要结算新增字段）；
  `MahjongRecordView` 现有消费不解码，未来若解码按 variant 选宽。
- `game-service/view.ts`：`isXlchFlow` 替换；`claimsForMe` 修复；`tingTiles/maxFanForMe` 继承；
  `mahjongRules` 视图带 `hz`；`revealedHands` 红中排序末尾；`huInfos` 红中显示正常。
- 客户端 `MahjongBoard.vue`/`MahjongSettlement.vue`：`variant==='xlch'` 改为 `isXlchFlow`；
  换三张禁选/可选红中按 `hz.hongzhong.exchangeable`；`counts[t.s]` 加 `s>2` 防护；
  红中牌面用现有 `jian-1.png`/`tileLabel`；规则弹层展示 `hz` 配置摘要。

### 4.5 后台/配置/迁移/客户端接入

- **迁移**（`packages/config-service/src/migrations`）：新增一个迁移 `MahjongHzConfig<timestamp>`，
  up 写入两变体各 11 键（`enabled=false`、三场次/两补位/`sbrGoldEnabled=false`、`entryMultiplier=10`、
  `rakePercent=0`、`rules=DEFAULT_CHENGDU_HZ_RULES_INPUT`、`game.levels.mahjong.<v>=MAHJONG_DEFAULT_LEVELS`），
  INSERT IGNORE 幂等；down 删除 22 键。
- **协议配置**：`CONFIG_KEYS` 加新键（148→170）；`ClientGameConfig.variants` 类型/客户端测试更新；
  `parseConfigValue` 对新变体 rules/levels 键路由；`config` 测试精确 170 键。
- **config-service**：`client-config.controller` 对 `MAHJONG_VARIANTS` 全量读取（新变体 entryMultiplier 走自有键，
  缺省/坏值 10，不回退 xzdd）；`readMahjongRules` 对 `isHongzhongVariant` 校验 `preset='chengdu_hz' && hz`；
  `/api/config` 的 `variants` 输出新变体；顶层镜像仍 xzdd；`admin.controller`/测试更新。
- **room-service**：
  - `configCache.mahjongRules(v)` 对红中变体缺键返回默认 hz 规则、存在则严格解析并校验 preset；
    `mahjongSbrGoldEnabled` 对红中变体 false；`entryMultiplier`/`rakePercent`/场次/补位/档位按变体键读取；
  - 匹配队列：`VARIANT_QUEUE_KEY_PATTERN` 纳入 `xzdd_hz|xlch_hz`；`matchQueueKey` 非 xzdd 走 6 段键；
    `variantOf(queue)` 泛化；队列深度指标标签支持新变体；`match:meta` variant 读写接受新变体；
  - `rooms.service` variant 比较/占座/开关执法直接用 `MAHJONG_VARIANTS`/`mahjongVariantEnabled`；
    `rooms.start` 非 sx 走通用规则读取，校验 hz 预设；`robot-funding`/`settle.service` 等 xlch 特定倍率分支改为
    `isXlchFlow` 或按变体键统一（红中血流用 `xlch_hz` 倍率键，不回退 xlch/ xzdd）。
- **client**：
  - `gameModes.ts` 增加两张卡：`四川麻将·红中血战`（theme 新增或复用 `xzdd`）、`四川麻将·红中血流`；
    `GameModeTheme`/大厅样式补充；
  - `stores/game.ts`：`variantPlayable`/`gamePlayable` 遍历所有 `MAHJONG_VARIANTS`；
    `mahjongRulesByVariant` 去掉硬编码四键改为遍历；`variantEnabled` 默认仍 xzdd；`setActiveVariant` 类型自动扩展；
  - `composables/useClientConfig.ts`：遍历 `MAHJONG_VARIANTS` 已可，但 `isMahjongRulesView` 不新增必需字段；
  - `pages/game/game.vue`：`variantField` 对非 xzdd 发送变体（红中变体自动带）；`resolveJoinVariant` 刷新逻辑对
    非 xzdd 生效；注释更新；好友房列表标签用 `MAHJONG_VARIANT_LABELS`/卡片名；
  - `pages/history/history.vue`：`MAHJONG_VARIANT_LABEL` 补两个新变体；`xlch` 血流展示判定改 `isXlchFlow`；
  - `GameRuleDialog`/`MahjongSettlement` 规则/番显示适配新变体。
- **admin**：配置中心麻将组新增「红中血战到底」「红中血流成河」子节点（各自 tab 结构同现有：玩法规则/场次开关/
  金币场经济）；规则表单复用四川表单 + 新 `HZ_RULES_FORM`（分组：红中相关/癞子相关/番型相关/其余规则）；
  `scripts/admin-mahjong-rules-form-probe.mjs` 同步夹具/字段数/保存断言；`admin` 其它硬编码变体清单搜索补齐
  （配置 tab、键标签、校验 schema、`verify:admin` 相关脚本）。

### 4.6 文档与一致性

- `docs/games/mahjong.md`：§1 用牌/§2 时序/§3 响应/§4 番型/§8 配置键与后台全部补红中玩法口径；
  §8 键数 148→170、新增两变体 11 键说明、`chengdu_hz` 规则与 `hz` 配置表；新增「红中玩法」章节写清
  四组配置语义/默认值/交互边界；`doc-sync.test.ts` 锁锚点（112 张/60 牌墙/红中不计根默认/天然四张默认等）。
- `tools/conformance`：
  - 既有 slice 若断言 148 键/四变体/`variants` 键集/`52` 牌墙等需同步；
  - 新增红中变体 slice：admin 开启两变体开关/场次，走建局/发牌（112/60）、换三张、红中胡牌/结算/记录写入查询
    （含 user-service 34 位记录），并覆盖 `hz` 配置开关切换（至少默认与一项非默认），finally 还原配置。
- 配置键计数机械闸：`packages/protocol/src/config.test.ts`、`config-service` 测试、`admin` 探针、`docs` doc-sync 同步到 170。

### 4.7 性能预算

- `tingTiles` 每候选只分解一次并复用 `scoreDecomps`；`tingResult` 复用；
- worst-case 4 红中/4 副露 基准：`tingResult` 单次目标 ≤20ms（本机基线），相对无红中同形状 ≤10×；
  必要时按 `session.version` 缓存 `tingResult/tingSeats`；
- 红中副露（`useInClaims`）与 `meldable` 路径额外基准。

### 4.8 发布顺序、暗上线与旧客户端

1. 服务端顺序：`game-service`（识别新变体/新 preset/hz 规则；能解析旧规则）→ `room-service` → `user-service`
   （记录 34 位校验按新变体）→ `api-gateway`/`config-service` → `admin`；新变体配置键种子 `enabled=false`，暗上线。
2. 在全部服务升级前，不得在后台给新变体写入/发布规则或开启开关；旧严格解析器不认 `preset='chengdu_hz'`/
   `hz`/新变体键。
3. 客户端最低版本/强制更新门禁：旧客户端不认新 `MahjongVariant`、入站校验器拒绝红中牌；必须先让客户端版本
   达标（或按现有强制更新机制）后再开启 `xzdd_hz`/`xlch_hz` 开关；`enabled=false` 时旧客户端完全不受影响。
4. 回滚：先关闭两新变体开关并等待存量红中房结束；再按逆序回滚服务；不得让旧解析器读到已写入的新规则。

## 5. 测试判据（TDD）

### 5.1 协议/配置/后台

- `MAHJONG_VARIANTS` 六值、标签、`isSichuanVariant`/`isHongzhongVariant`/`mahjongFlowOf`/`isXlchFlow` 真值表。
- `parseMahjongRules`：
  - `preset='chengdu_hz'` 缺省/完整对象往返；`hz` 四组默认值逐字段断言；每个配置项 true/false/穷举非法值拒绝；
    依赖校验（`discardMeldable && !meldable`、`discardHuable && !asWinningTile` ⇒ `ProtocolError`）；
  - 普通 `chengdu`/`sbr` 拒绝 `hz` 与 `preset='chengdu_hz'`；`tdh`/`shanxi` 分支保持严格轻量键；
  - `assertMahjongRulesVariant`：新变体 ⇔ chengdu_hz+hz；其它变体互斥；`mahjongRulesPreset('chengdu_hz')`；
  - `mahjongRulesClientView` 输出 `hz`；规则摘要开启/默认文案含 112 张与配置项状态；compact 标签。
- `CONFIG_KEYS` 170 键、每新变体 11 键、`parseConfigValue` 路由/非法值；config-service `client-config` 输出新变体与
  `ma hjongRules`；`verify:admin-mahjong-rules`/`verify:admin-tdh-rules`/`verify:admin`；迁移 up/down 幂等与键集。
- 协议校验：`xzdd_hz/xlch_hz` 视图/结算/亮牌接受 `{s:4,r:1}`、拒绝风牌/发财/白板；`xzdd/xlch` 仍拒绝红中；
  `tdh/sx` 仍接受红中等字牌；`exchange` 动作按 `exchangeable` 正反用例。

### 5.2 变体接入/组合矩阵

- `xzdd_hz` 走血战流程（胡后退场/三家胡）、`xlch_hz` 走血流流程（胡后不退场/摸一打一/多次胡/仅墙空结束）；
  与普通 `xzdd`/`xlch` 回归零变化。
- 4 组合矩阵：(普通 xzdd/xlch + hz xzdd_hz/xlch_hz) × 换三张开/关：建局状态、112/60 与 108/56、发牌/牌墙守恒、
  换三张后 13 张、定缺后 play、结算结束条件。
- 匹配队列：新变体 6 段键构造/解析/取消/扫描/深度指标；变体开关关闸拦截；档位/倍率/场次/补位独立读取；
  room 创建/入座/开始/结算/记录全链路 variant 透传；user-service 34 位记录接受/错误宽度拒绝/旧 27 位不变。
- 客户端：大厅出现两张新卡、变体可玩性/档位/场次/切换/进房载荷带 variant、历史标签、规则弹层、红中牌面渲染、
  换三张按 `exchangeable` 选/禁选红中、XLCH 摸一打一红中处理。

### 5.3 癞子引擎与配置项（逐项正反 + 组合）

- 无红中回归：现有全部 shared 测试逐字通过；`huDecompositions(..., null)` 结果与现有一致。
- 分解器：w=0..4、副露 0..4、缺门边界；顺子首/中/尾代位、刻子/将牌/全红中剩余/七对；
  `allowOverFour` true/false 双向（构造 4 天然+1 红中成型牌例：true 合法、false 被拒/需其他分解）；
  `substituteLackSuit` true/false；独立 oracle 对拍（按同 flag 实现，覆盖 w=0..4×副露）；
  稳定排序与 tie-break 固定牌例断言代表分解。
- 红中配置项（`hz.hongzhong`）：`discardable` false 时弃牌拒绝、xlch_hz 已胡摸红中可打非红中且死锁回归；
  `discardHuable` true/false 点炮胡正反；`discardMeldable` true/false 碰/杠红中弃牌；`meldable` true/false
  红中碰/杠/暗杠/补杠及字牌副露计番；`exchangeable` true/false 换三张选牌校验/交换/客户端/自动选牌。
- 癞子配置项（`hz.wildcard`）：`substituteLackSuit`；`allowOverFour`；`asWinningTile` false 时自摸红中不可胡、
  听牌不列红中；`useInClaims` true 时 1 天然+1 红中碰/2 天然+1 红中杠/2 红中碰任意数牌/含红中副露计番/补杠，
  false 时拒绝；`claimsForMe` 正反候选与不抛错。
- 番型配置项（`hz.fan`）：`effectivePatterns` true/false 下清一色/带幺九/将对/全 258/对对胡/七对；
  `sevenPairsWithWildcard` true/false（含红中七对成立/不成立、天然七对不受影响）；
  `wildcardRoot` true/false（3 天然+1 红中、4 天然+1 红中、4 红中、天然四张）；
  `wildcardLongQiDui` true/false（龙七对/清龙七对/双龙/三龙）；
  `goldenWaitMode` off/natural/effective 三值（天然胡牌张在将牌、胡牌张在刻子+红中将、自摸红中将、听牌/查叫同口径）；
  多配置组合下取番最大与 tie-break；`fanTable/additiveFanTable/optionalFans` 配置化生效（红中变体仅 named 计分策略）。
- 其余规则：`tingIncludesRedDragon` true/false；现有四川规则字段（换三张/过水/杠分/花猪/查叫/封顶/自摸/超时）
  在红中变体生效；定缺/花猪忽略红中。
- 交互：最后四张必胡（红中自摸/红中弃牌配置）、抢杠胡（带红中手牌抢天然补杠，含 `useInClaims` 副露）、
  过水、杠上花/杠上炮、血流已胡摸红中、托管/机器人自动动作（红中排序/出牌/换缺）、听牌/查叫/退税。
- 隔离回归：`tdh`/`sx` 红中普通箭牌碰/杠/胡、胡牌分解、结算逐字不变。

## 6. 错误处理与边界

| 场景 | 处理 |
|---|---|
| 普通 `xzdd`/`xlch` | 规则 JSON/流程/牌堆/编码/展示零变化；红中仍被校验器和引擎拒绝 |
| 新变体暗上线 | 迁移种子 enabled=false；开关关时入口 12012/12014 等既有路径；在途局按快照打完 |
| 红中配置非法组合 | `parseHzRules` 拒绝依赖冲突（`discardMeldable`→`meldable`，`discardHuable`→`asWinningTile`）；未知键/类型/枚举拒绝 |
| 红中参与换三张 | `exchangeable=false` 时服务端/协议/客户端/自动选牌全部拒绝；=true 时按补花色规则统一 |
| 缺门与红中 | 定缺/花猪始终忽略红中；天然缺门牌未打完不能胡；`substituteLackSuit` 仅影响代位类型集合 |
| 红中打出 | 按 `discardHuable`/`discardMeldable` 决定是否开窗口/候选；全关时不写 `passedHu`、不挂杠上炮转移 |
| 红中碰杠/癞子副露 | 仅红中变体按 `meldable`/`useInClaims` 生效；普通/tdh/sx 语义不变 |
| 血流已胡摸红中 | `discardable=true` 打刚摸红中；false 时可打任意非红中，自动决策一致，无死锁 |
| 听牌红中 | `asWinningTile` 与 `tingIncludesRedDragon` 共同决定候选；查叫/顶栏一致 |
| 记录/回放 | 按变体 34/27 位；user-service 按 `isHongzhongVariant` 校验；旧记录不变 |
| 旧客户端/网关 | 不认新变体/红中牌；暗上线 + 最低版本门禁后再开启 |
| 滚动部署 | 先 game-service 后 room/user/gateway/config/admin；开启前确保全链路支持 |

## 7. 风险

1. **范围大**：新增两变体 + 全配置化癞子引擎（含配置 true 分支如 `useInClaims`、`meldable`、`exchangeable`）+ 全平台机械接入；
   建议实现计划拆多个独立可交付 slice（变体接入 → 牌堆/分解器+配置解析 → 番型 → 红中/癞子交互配置 → 换三张配置 →
   客户端/后台/文档 → conformance）。
2. **配置组合爆炸**：每个配置项需正反与关键组合测试；依赖冲突在 parser 拦截；默认值保证可用安全路径；
   测试用参数化矩阵 + oracle 对拍。
3. **性能**：癞子分解/全配置分支/副露癞子路径可能放大；`scoreDecomps` 复用、按版本缓存、基准任务。
4. **配置键/表单/探针/conformance 机械闸**：170 键、客户端 variants、admin 表单、探针字段数、既有 slice 的 148/四变体断言
   全部需同步；漏一处 CI 红。
5. **部署兼容**：旧服务严格解析器不认新 preset/hz/新变体键，旧客户端不认新变体/红中牌；必须暗上线 + 发布顺序 +
   最低版本门禁。
6. **爆炸半径隔离**：共享 `claims.ts`/`meld.ts`/`actions.ts` 被 tdh/sx 共用，所有红中配置语义必须由
   `isHongzhongVariant` + `hzRulesOf` 双重门控，并用 tdh/sx 全量回归锁定。

## 8. 涉及文件（预估）

- 协议：`packages/protocol/src/mahjong/variant.ts`、`types.ts`、`rules.ts`（新增 `hz-rules.ts` 可选）、`client-view.ts`、`rule-summary.ts`、`config.ts`、`validate.ts`、`rpc.ts`、测试；`packages/protocol/src/config.test.ts`。
- 共享规则：`packages/shared/src/mahjong/wildcard.ts`（新）、`deck.ts`、`exchange.ts`、`lack.ts`、`hu.ts`、`features.ts`、`scoring.ts`、`ting.ts`、`claims.ts`、`actions.ts`、`session.ts`、`settle.ts`、`meld.ts`（注意 tdh/sx 兼容）、`doc-sync.test.ts`、全量测试。
- 服务端：`packages/game-service/src/games/mahjong/record.ts`、`view.ts`、`runtime.ts`、`game.service.ts`、测试；
  `packages/room-service/src/config/config-cache.service.ts`、`match/match.service.ts`、`rooms/rooms.service.ts`、`rooms/rooms.start.ts`、`gateway/message.router.ts`、`gateway/ws.gateway.ts`、`currency/settle.service.ts`、`currency/robot-funding.ts`、测试；
  `packages/user-service/src/rpc/record.rpc.controller.ts`、测试；`packages/config-service/src/config/client-config.controller.ts`、`migrations/MahjongHzConfig*.ts`（新）、测试；`packages/api-gateway` 相关测试。
- 后台/脚本：`admin/app.js`、`scripts/admin-mahjong-rules-form-probe.mjs`、`scripts/admin-tdh-rules-form-probe.mjs`（确认）、admin 静态校验脚本。
- 客户端：`apps/client/src/gameModes.ts`、`stores/game.ts`、`composables/useClientConfig.ts`、`pages/game/game.vue`、`pages/lobby/lobby.vue`、`pages/history/history.vue`、`components/GameRuleDialog.vue`、`components/MahjongSettlement.vue`、`components/table/mahjong/MahjongBoard.vue`、`MahjongDecisionTray.vue`、相关样式与测试。
- 文档/一致性：`docs/games/mahjong.md`、本 spec、`tools/conformance/src/slices/`（同步 + 新 slice）。

## 9. 审查记录

（v3 待设计对抗审查；v2 与 builder check 记录保留于 git 历史 `003174e`。）
