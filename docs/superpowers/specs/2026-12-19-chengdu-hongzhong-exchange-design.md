# 成都麻将：换三张 × 带红中（万能癞子）正交组合设计

- 日期：2026-12-19
- 状态：待设计对抗审查 / 待用户确认
- 适用变体：`xzdd`（血战到底）、`xlch`（血流成河）
- 流程依据：`docs/dev-process.md`

## 1. 背景与问题

当前成都麻将（`xzdd` / `xlch` 共用四川引擎）已经支持换三张运行期开关
`exchangeThreeEnabled`，但没有「带红中」能力：

- 四川牌堆、发牌、定缺、换三张选牌、胡牌分解、番型特征、听牌、查叫与自动决策都按
  「108 张 / 27 种数牌 / 3 花色」编写；
- 34 张牌模型里已有红中 `{s:4, r:1}`（`tileType=31`），但四川链路会拒绝字牌；
- 规则配置在 `game.mahjong.<v>.rules`，每个变体一份；`xzdd`/`xlch` 不支持房间级覆盖。

目标：让「换三张」与「带红中（万能癞子）」成为**两个独立布尔规则位**，在后台按变体
自由组合出 4 种玩法，并且不产生两套流程或双真源。

## 2. 范围

### 2.1 做

- `rules` 新增 `hongzhongEnabled: boolean`（默认 `false`），与 `exchangeThreeEnabled` 正交。
- `hongzhongEnabled=true`：牌堆加入 4 张红中（112 张），红中为万能癞子，可代任意非缺门数牌
  参与胡牌分解与计分。
- 红中与现有换三张、定缺、碰杠、胡牌、计分、听牌、查叫、花猪、血流多次胡、托管/机器人
  的全部交互口径。
- 协议视图 / 动作 / 结算 / 记录对红中牌的校验与编码。
- 后台规则表单、客户端规则展示与选牌交互、规则文档更新。

### 2.2 不做（YAGNI）

- 不新增 `MahjongVariant`、不新增配置键、不拆匹配队列、不做玩家/房主可选组合
  （用户已裁决为「后台按变体配置」）。
- 不做其他字牌（风牌、发财、白板）；红中之外四川链路仍只允许 3 花色数牌。
- 不做红中杠、红中番、癞子翻倍、癞子替代字牌/缺门牌、自定义癞子牌。
- 不做「红中可被碰/杠/胡（点炮）」的响应路径。
- 不改变现有 `chengdu`/`sbr` 默认玩法行为（默认 `hongzhongEnabled=false`）。
- 不改 `xzdd`/`xlch` 流程差异（血战退场、血流冻结摸一打一、多次胡等）。
- 不重新设计牌桌 UI；仅补充红中牌面展示与选牌门控。

## 3. 用户裁决与决策表

| # | 决策 | 结论 | 理由 |
|---|---|---|---|
| D1 | 组合层级 | 后台规则开关：`exchangeThreeEnabled` + 新增 `hongzhongEnabled`，同属 `game.mahjong.<v>.rules`；不改 variant/配置键/队列 | 用户选 A；最小改动，避免配置键/队列/迁移翻倍 |
| D2 | 默认值 | 所有预设 `hongzhongEnabled=false`；旧配置缺键按预设默认 `false` 补齐 | 存量对局/配置零变化；`parseMahjongRules` 已按 preset 补缺省 |
| D3 | 牌堆 | `hongzhongEnabled=true` 时 108 + 4 张红中 = 112 张；发牌 4×13，牌墙 60；长度全部由牌堆推导，不写死 56 | 癞子必须是实体牌；换三张不改变张数 |
| D4 | 红中牌标识 | 复用 `{s:4, r:1}`（`tileType=31`），不新造编码 | 34 张牌模型、`tileLabel`、客户端素材 `jian-1.png` 均已支持 |
| D5 | 定缺 | 红中不属于任何花色：不计入 `presentSuits`/`suitCounts`、不参与定缺校验/花猪判定；定缺仍只在 0/1/2 中选 | 红中是癞子不是第四门；避免花猪 `presentSuits.length===3` 误判 |
| D6 | 换三张 | 红中不可选为换出牌、不参与同花色校验/自动选牌；UI 禁选红中；超时自动仍从数牌选 | 换三张要求 3 张同花色数牌；13 张含最多 4 红中，剩余 ≥9 数牌必有一门 ≥3 |
| D7 | 红中打出 | **红中可打出**，但受缺门优先约束（手里还有缺门牌时不可打）；打出红中不产生任何响应候选（不可被碰/杠/胡），直接进下一家摸牌；弃牌区保留该牌 | 血流已胡者「只能打刚摸的牌」若摸到红中，若禁止打出会死锁；允许打出且不可响应最简洁 |
| D8 | 红中副露 | 红中不可碰、不可直杠、不可暗杠、不可补杠；也不能用红中当癞子去碰/杠别家弃牌；`make*Meld` 只接受天然牌 | 副露是公开定形，暴露癞子代位会让计分/信息面复杂化；统一「癞子只在暗手内生效」 |
| D9 | 癞子代位范围 | 只能代**非缺门**的数牌 1–9 万/筒/条；所有红中都必须参与组成的胡牌型；手牌含天然缺门牌仍不能胡 | 与定缺口径一致；避免用癞子逻辑绕开定缺 |
| D10 | 胡牌分解 | `huDecompositions` 原生支持癞子（标准型 + 七对），枚举全部代位分解，取番最大；无红中走原快路径 | 避免枚举 27^w 代位导致听牌/机器人性能爆炸，且单一真源 |
| D11 | 计分番型 | 清一色/带幺九/将对/七对等按代位后的有效牌型判定；**根、龙七对/清龙七对/双龙/三龙的定义四张只认天然四张**；红中不计根、不计杠 | 癞子补第四张不应升级根/龙七对；天然四张仍按原口径 |
| D12 | 金钩钓/胡牌张 | 自摸红中时，若最优分解的将牌使用了红中代位，则视为红中作将，金钩钓可成立；点炮胡牌张为红中不存在（D7 不可响应） | 与代位语义一致，且可稳定判定 |
| D13 | 听牌/查叫/花猪/托管 | 全部复用癞子版胡牌/计分入口；`tingTiles` 在红中张数 <4 时把「摸到红中」列为可能胡张；`autoAction` 不主动打红中（牌序放最后），血流已胡者摸一打一允许打摸到的红中；`autoExchangePick` 只选数牌 | 与现有服务器唯一决策入口一致，不新增客户端规则 |
| D14 | 协议校验 | 四川（`xzdd`/`xlch`）视图/动作/结算/亮牌校验额外接受红中 `{s:4,r:1}`，仍拒绝风牌/其他箭牌；`exchange` 动作仍只接受 3 张同花色数牌 | 现有 `allowHonors` 仅 tdh/sx；不改校验会拒绝带红中的一手牌 |
| D15 | 记录编码 | 四川记录手牌编码：`hongzhongEnabled=true` 用 34 位计数串（红中在 index 31），否则维持 27 位；解码按记录内 `rules.hongzhongEnabled` 选位宽；旧记录不变 | 27 位装不下红中；34 位编解码已存在 |
| D16 | 客户端/后台 | 后台四川表单「换牌与流程」加 `hongzhongEnabled` 布尔项；客户端规则白名单/视图守卫/完整摘要/单行摘要加红中信息；牌桌换三张禁选红中；红中牌面复用现有 `jian-1.png`；`TDH_RULES_FORM.legacyTop` 补新键 | 维持现有 admin↔protocol 表单门禁与客户端规则视图单一真源 |

## 4. 实现设计

### 4.1 配置与协议层

文件：`packages/protocol/src/mahjong/rules.ts`、`client-view.ts`、`rule-summary.ts`、`tile.ts`、`variant.ts`（不改变体枚举）、`validate.ts`。

1. `MahjongRulesConfig` 增加 `hongzhongEnabled: boolean`。
   - `TOP_KEYS`、`BOOLEAN_KEYS` 加入该键；`parseMahjongRules` 走通用 boolean 校验，缺省沿用预设默认。
   - `DEFAULT_CHENGDU_RULES` / `DEFAULT_SBR_RULES` 默认 `false`；`DEFAULT_TUIDAOHU_RULES` /
     `DEFAULT_SHANXI_RULES` 显式 `false`（它们 spread 成都默认，需防语义泄漏）。
   - `tdh`/`shanxi` 严格分支仍只接受各自的轻量键（不新增顶层键）。
2. `MahjongRulesClientView` 与 `MAHJONG_RULES_CLIENT_KEYS` 增加 `hongzhongEnabled`，由
   `mahjongRulesClientView` 透传。
3. `rule-summary.ts`：
   - `buildFlowSection` 在换三张行后加 `· 带红中：开（万能癞子）/关`；
   - `buildMahjongRuleSummaryCompact` 在开启时追加 `带红中` 标签（关闭时保持原文案不变）；
   - 静态默认摘要保持「108 张」等默认口径，不提及红中（默认关）。
4. `tile.ts` 增加导出：`MAHJONG_RED_DRAGON_TILE = { s: 4, r: 1 }`、
   `MAHJONG_RED_DRAGON_COUNT = 4`、`isRedDragon(t)`；
   `MAHJONG_RED_DRAGON_ENABLED_WALL_SIZE = 112` 或动态函数
   `mahjongWallSize(hongzhongEnabled)`。已有 `isSichuanTile` 保持原语义（s<=2），另加
   `isSichuanOrRedDragonTile` 给校验用，避免影响旧调用。
5. `validate.ts`：`assertTile` 支持 `mode: 'sichuan' | 'sichuan+redDragon' | 'all'` 或等价布尔；
   四川视图（手牌、lastDrawTile、discards、revealedHands、declareTingTiles）与结算亮牌允许红中但
   拒绝其他字牌；`exchange`/`exchangeResult` 仍只允许 s<=2 且同花色。
6. 配置中心无需新增 `ConfigKey`（`rules` 仍是单个 JSON 键，全平台键数 148 不变）；
   `parseConfigValue` 对 `game.mahjong.<v>.rules` 由 `parseMahjongRules` 自动补齐缺省。

### 4.2 新增牌规则/癞子模块（共用）

文件：建议 `packages/shared/src/mahjong/hongzhong.ts`（或 `wildcard.ts`，导出名在实现计划中定型）。

职责（唯一真源，避免 `if (rules.hongzhongEnabled)` 散落）：

```ts
export function wildcardTileOf(rules: MahjongRulesConfig): Tile | null;
// hongzhongEnabled ? { s: 4, r: 1 } : null
export function isWildcardTile(t: Tile, wildcard: Tile | null): boolean;
export function splitWildcards(
  tiles: readonly Tile[],
  wildcard: Tile | null,
): { natural: Tile[]; wildcardCount: number };
export function allowedSubstituteTypes(lackSuit: MahjongSuit): number[];
// 27 种牌型中排除 lackSuit 的 18 个
export function deckTilesForRules(rules: MahjongRulesConfig): Tile[];
export function wallSizeForRules(rules: MahjongRulesConfig): number;
```

要求：

- `suitCounts`（`exchange.ts`）只统计 `s <= 2` 的牌，不能让 `s=4` 造成数组越界/NaN。
- `presentSuits`（`lack.ts`）基于修正后的 `suitCounts`，天然忽略红中。
- `hasLackTiles` 只看 `t.s === lackSuit`，红中不影响。
- `autoExchangePick` 只从 0/1/2 数牌里挑；若某花色数牌不足 3 跳过；13 张含 ≤4 红中时数学上必有一门 ≥3。

### 4.3 发牌、建局与阶段

文件：`deck.ts`、`session.ts`、`actions.ts`、`game-service/src/games/mahjong/record.ts`。

- `createMahjongDeck(rules)` / `dealMahjong(random, testWall, rules)`：
  - `hongzhongEnabled` 时向 108 张末尾追加 4 张 `{s:4,r:1}`，总 112；
  - `testWall` 给定时按当前规则的牌堆长度校验（108 或 112）；
  - 注释与常量 `MAHJONG_WALL_AFTER_DEAL` 保留默认 56 的旧导出，动态牌墙用实际 `wall.length`。
- `createMahjongSession`：
  - 阶段仍由 `exchangeThreeEnabled` 决定 `state = exchange ? 'exchange' : 'lack'`；
  - `hongzhongEnabled` 只影响牌堆；两者互不读取对方开关；
  - 初始手牌/牌墙/`wallCount` 自然继承 112 张口径。
- 记录：`buildMahjongRecord` 的 `handTypes = variant === 'tdh' || variant === 'sx' || session.rules.hongzhongEnabled ? 34 : 27`；
  `MahjongRecordSeat.hand/finalHand` 注释放宽为 27/34 位。

### 4.4 换三张 / 定缺 / 响应与副露规则

- 换三张（`exchange.ts`、`actions.ts`、客户端 `MahjongBoard.vue`）：
  - `validateExchangePick` 已要求 `MAHJONG_SUITS.includes(suit)`，红中 `s=4` 会拒绝；补充明确错误文案（「红中不能参与换三张」或复用非法花色校验）；
  - 客户端在 `exchange` 阶段点击红中不进入选中态，`exchangeReady` 额外要求 3 张均为 `s<=2`（双保险）；
  - `exchangeResult` 的 `myPick` 校验仍只允许数牌同花色。
- 定缺（`lack.ts`）：`validateLackSuit`/`autoLackSuit` 的 `presentSuits` 忽略红中；玩家手牌可能只有 1 门数牌 + 红中，按现有「1 门只能选另两门」规则处理。
- 弃牌（`lack.ts` `canDiscard`、`actions.ts`）：
  - 手里有缺门牌 ⇒ 仍只能打缺门牌，红中不可打；
  - 无缺门牌 ⇒ 允许打红中（`tile.s===4 && r===1` 匹配手牌）；
  - 血流已胡者摸一打一：摸到红中可直接打出该红中（与 D7 一致；`canDiscard` 在无缺门牌时放行）。
- claim 窗口（`actions.ts`、`claims.ts`）：
  - 打出红中时：`claimCandidates` 直接返回空（不允许胡/杠/碰/抢杠），不打开 claim/rob 窗口，
    直接 `advanceAfterDiscard`；不产生 `passedHu`/过水记录；
  - 其他牌弃牌的响应候选不考虑用红中补碰/杠：`canPeng`/`canGangFromDiscard`/`canMeldedGang` 只按天然牌计数，`makePeng`/`make*Gang` 只取同牌型天然牌；红中本身 `s=4` 不会被匹配；
  - `concealedGang`/`addedGang`：若 `action.tile` 是红中直接拒绝（`红中不能杠`）；红中也不可能是已有 `peng` 副露的牌型，补杠天然不命中。
- `autoAction`（`actions.ts`）：
  - 出牌排序把红中排最后（如排序键 `a.s > 2 ? 1 : 0`），保证有数牌时不自动打红中；
  - 血流已胡者摸一打一分支保持「打刚摸的牌」，摸到红中合法；
  - 换/缺超时自动沿用 `autoExchangePick`/`autoLackSuit`（已忽略红中）。

### 4.5 胡牌分解（癞子核心）

文件：`packages/shared/src/mahjong/hu.ts`。

数据形状（向后兼容：无红中/无癞子时不填可选字段，旧行为逐字不变）：

```ts
export interface Decomposition {
  sets: SetDesc[];          // 有效牌型（代位后的 start）
  pair: number;             // 有效牌型；七对为 -1
  sevenPairs: boolean;
  quadTypes: number[];      // 天然四张的牌型（不含红中、不含杠副露）
  /** 以下仅癞子路径填写 */
  wildcardsUsed?: number;
  effectiveHandTiles?: Tile[]; // 代位后的手牌牌（不含副露、不含红中本体）
  pairWildcards?: number;      // 将牌中使用的红中数（金钩钓判定用）
}
```

新增入口（旧 `huDecompositions(hand, melds, lackSuit)` 签名保持不变，内部读取可选规则/癞子参数；
实现计划可定型为第四参数 `{ wildcard?: Tile | null }` 或新增 `huDecompositionsWithRules`，
但**所有调用方必须走同一入口**）：

算法：

1. 输入拆分：`splitWildcards(hand, wildcard)` 得天然牌 `natural` 与 `wildcardCount = w`（0..4）。
   - 若 `hand` 中天然牌含 `lackSuit` ⇒ 直接返回 `[]`（沿用定缺硬约束）。
   - 张数校验：`hand.length === (4 - melds.length) * 3 + 2`（含红中）。
   - `w === 0` ⇒ 走现有纯天然分解路径，输出与当前完全一致（性能/回归零变化）。
2. 代位类型集合：`S = 27 种数牌中排除 lackSuit 的 18 种`（红中不能代缺门花色）。
3. 七对（仅 `melds.length === 0`）：
   - 天然计数 `counts[27]`（不含红中）；
   - 每个奇数次数的牌型需要 1 张红中补对子；剩余偶数张红中两两成对；
   - 剩余红中对可代任意 `S` 中牌型；枚举这些对子的有效牌型组合（至多 2 对，最多 C(18+2-1,2)=171 种），
     生成有效 7 对分解；奇数补齐的红中固定代同名牌型；
   - 输出 `effectiveHandTiles`（14 张有效牌）、`wildcardsUsed=w`，按有效牌型排序去重。
4. 标准型（`needSets = 4 - melds.length`）：
   - 枚举将牌：对每个 `p ∈ S`：
     - 天然 `counts[p]>=2` ⇒ 取 2 天然，`pairWildcards=0`；
     - 天然 `counts[p]===1` ⇒ 取 1 天然 + 1 红中，`pairWildcards=1`；
     - 天然 `counts[p]===0` ⇒ 取 2 红中，`pairWildcards=2`；
     - 还需考虑「取 2 张天然但其中一张也可不用」？不需要：同型牌等价，用天然优先；
   - 递归拆面子 `splitSetsWithWild(counts, wLeft, needSets, sets, effectiveTiles)`：
     - 找第一个 `counts[t] > 0` 的天然牌型 `t`；
     - **刻子**：`t` 天然张数 `n = min(counts[t],3)`，缺的 `3-n` 用红中补（需 `wLeft >= 3-n`）；
     - **顺子**：`t` 所在花色内所有包含 `t` 的合法顺子起始 `s`（`s ∈ [suitStart, suitStart+6]` 且
       `s <= t <= s+2`，覆盖 `t` 位于顺子首/中/尾，故癞子可补在 `t` 前面）；
       对 `s..s+2` 每个位置优先取天然牌，缺位用红中补，红中不足跳过；
     - 若所有天然牌已用完：
       - `needSets===0` 且 `wLeft===0` ⇒ 合法完成；
       - 仍有 `wLeft` 张红中：红中可自由组成面子（枚举 `S` 内所有刻子/顺子组合，至多 1 副 3 张或
         与将牌已用 2 张后剩余 ≤2 张，需 `wLeft===needSets*3`），枚举其有效牌型；
     - 剪枝/记忆化：状态键 `(countsKey, wLeft, needSets)`；w≤4、天然牌 ≤14，状态空间小；
   - 生成 `sets`（`SetDesc` 有效牌型）、`pair`、`effectiveHandTiles`（有效牌 = 天然牌 + 红中代位牌，
     14 - 3*melds 张）、`wildcardsUsed=w`、`pairWildcards`。
5. 去重与确定性：
   - 去重键必须包含有效结构：`sevenPairs ? '7:' + effectiveCountsKey : 's:' + pair + ':' + setsKey`，
     并带上 `effectiveHandTiles` 排序键（避免七对因 `sets=[]/pair=-1` 误去重掉不同花色/幺九代位）；
   - 排序/选择在 `scoring.ts` 中进行：最大番 → 更大倍率 → items 字典序 → 代位有效牌键字典序
     （新增稳定 tie-break，保证真人/托管/回放一致）。

复杂度：`w<=4`，天然牌型最多 27 个计数，递归分支受红中数限制；`tingTiles` 只对 27 种候选牌
（含红中）各算一次，性能满足现有测试/机器人时限。实现时以基准/暴力对拍验证：小牌例可由
「枚举红中具体代位 + 现有分解器」结果对拍。

### 4.6 番型与计分（features/scoring）

文件：`features.ts`、`scoring.ts`。

- `deriveFeatures(hand, melds, decomp, winningTile, context, rootIncludesKong, opts?)`：
  - 有效手牌：`effectiveHand = decomp.effectiveHandTiles ?? hand`（癞子路径取有效牌；无红中路径保持原样）；
  - `fullFlush` / `all258` / `hasTerminalTile` / `terminals(七对)` 基于 `effectiveHand` + 副露计算；
  - 标准型 `terminals` 仍用 `setContainsTerminal`/`meldContainsTerminal`/`isTerminalRank(pair)`（`sets/pair` 已是有效牌型）；
  - `sevenPairs` 的 `terminals` 改为 `effectiveHand.every(t => t.r===1||t.r===9)`（原实现用原始 `hand`，红中 r=1 会误判）；
  - `rootCount`：只统计**天然手牌**（剔除红中）中计数 ===4 的牌型 +（`rootIncludesKong` 时的杠副露数）；
    癞子补成的四张不算根；
  - `sevenPairs` 与 `rootCount>=1` 组合出龙七对/清龙七对/双龙/三龙 ⇒ 因 `rootCount` 只认天然四张，
    3 天然+1 癞子不会升级为龙七对；
  - `goldenWait`：若 `winningTile` 是红中（仅自摸可能），`allPungs && (decomp.pairWildcards ?? 0) > 0`
    ⇒ 金钩钓成立；否则按原 `allPungs && decomp.pair === tileType(winningTile)`；
  - `winningTile`/`context` 其余不变。
- `scoreBestHand`：
  - 调用同一癞子版分解入口；
  - 对每个分解评估 `scoreFeatures`，tie-break 增加有效牌键（见 4.5）；
  - `sbr`（additive）路径同样按上述特征计算，不额外定义红中专属番；文档注明 SBR+红中为通用引擎
    结果，非官方竞赛口径。

### 4.7 听牌、结算、机器人与观察

- `ting.ts`：
  - 不再对整手牌直接 `countTiles(hand)`（默认 27 会因红中越界）；改为拆分天然牌 + 红中计数；
  - 候选胡张仍枚举 27 种非缺门数牌（手牌同型 4 张跳过），并在 `hongzhongEnabled` 且手中红中数 <4 时
    追加候选红中自身；
  - 每个候选走癞子版 `huDecompositions` + `scoreBestHand`；返回的 `TingResult.tiles` 可包含红中，
    客户端已有 `MahjongTile` 渲染 `jian-1.png`；
  - `maxFan`、`isTing` 自动继承。
- `settle.ts`：花猪用 `presentSuits`（已忽略红中）与 `hasLackTiles`；查大叫用 `tingResult`；退税/杠分不变。
- `claims.ts`：`checkHu` 用癞子版分解与计分；`isForcedHu`、最后四张、过水（`passedHu` 按 `tileType` 记录，
  红中不会被弃所以不会产生红中过水记录）自动继承；红中弃牌不进入 claim 候选（见 4.4）。
- `actions.ts`：`selfDrawHu` 可自摸红中（`lastDraw.tile` 为红中，`checkHu` 支持）；`claim hu` 不会遇到红中。
- `game-service/src/games/mahjong/view.ts`：
  - `tingTiles/maxFanForMe` 自动带癞子结果；
  - 视图校验放行红中（见 4.1）；
  - `revealedHands` 排序 `sortTiles` 把红中排在数牌之后（`tileType=31`），展示无碍。
- 客户端：
  - `MahjongTile.vue` 已支持 `s=4` 素材与 `tileLabel`（「中」）；确认 `my/top/left/right/jian-1.png` 存在（已核对存在）；
  - `MahjongBoard.vue`：换三张阶段禁选红中；`exchangeReady` 要求 3 张均 `s<=2`；出牌阶段允许在无缺门牌时选红中打出（按 `mustDiscardSuit` 门控已自然处理：有缺门牌时点非缺门牌应被阻止，确认现有 `lackBlockedHint` 覆盖红中）；手牌排序沿用 `sortTiles`；
  - 规则弹层/摘要：由 protocol `rule-summary.ts` 输出，客户端不自拼；
  - `useClientConfig.ts` 的 `isMahjongRulesView`：是否强校验 `hongzhongEnabled` 需兼容旧服务端（旧服务端无该字段 ⇒ 保持通过，业务侧按 `=== true` 读取，缺省视为关）；新服务端始终输出 boolean。

### 4.8 后台与文档

- `admin/app.js` `MAHJONG_RULES_FORM` 的 `flow` 分组在 `exchangeThreeEnabled` 后新增：
  `{ path: 'hongzhongEnabled', label: '带红中（万能癞子）', type: 'bool', note: '开 = 牌堆加入 4 张红中（112 张），红中可代替任意非缺门数牌；红中可打出但不可被碰/杠/胡。' }`。
- `TDH_RULES_FORM.legacyTop` 增加 `'hongzhongEnabled'`（`DEFAULT_TUIDAOHU_RULES` 携带该遗留字段；
  admin-tdh 表单门禁测试会核对）。
- `packages/protocol/src/mahjong/admin-rules-form.gate.test.ts` 自动覆盖新增字段；确认 groups 仍为 8。
- `docs/games/mahjong.md` 更新：
  - §1 用牌与人数补充「带红中」口径（112 张；4 张红中为癞子）；
  - §2 时序补充红中与换三张/定缺关系；
  - 新增 §4A/§规则章节说明癞子代位范围、不可碰杠/响应、番型判定与根规则；
  - §8 规则字段表增加 `hongzhongEnabled` 行（chengdu/sbr 默认均 `false`）与后台说明；
  - 写明与 `exchangeThreeEnabled` 正交、4 种组合；`doc-sync.test.ts` 增加锚点断言。
- 协议/配置/一致性闸：
  - 配置键数仍为 148（`rules` 单键）；
  - 检查 `tools/conformance/src/slices/slice-39-mahjong-parallel-config.ts` 中对
    `mahjongRules` 键形状/规则视图的断言是否因新字段需同步；
  - `pnpm verify:admin`、`pnpm -C packages/protocol test`、`pnpm -C packages/shared test`、
    `pnpm -C packages/config-service test`、`pnpm -C apps/client test`、`pnpm -C apps/client run lint`。

## 5. 测试判据（TDD）

### 5.1 协议 / 配置

- `parseMahjongRules({})` / 缺键快照：`hongzhongEnabled === false`；显式 `true/false` 接受；非 boolean 拒绝（`ProtocolError`）。
- `DEFAULT_*_RULES.hongzhongEnabled === false`（四个预设）；tdh/shanxi 快照解析不接受顶层该键（既有严格分支）。
- `mahjongRulesClientView` 输出 `hongzhongEnabled`；`MAHJONG_RULES_CLIENT_KEYS` 含该键。
- `buildMahjongRuleSummary` 流程段含「带红中」行（开/关文案）；`buildMahjongRuleSummaryCompact` 关闭时与原快照一致、开启时含「带红中」。
- admin `MAHJONG_RULES_FORM` 门禁通过（fields 集合 = 协议默认键、bool 集合一致）；TDH legacyTop 门禁通过。

### 5.2 牌堆 / 组合矩阵（核心）

- 4 种组合的建局矩阵（`exchangeThreeEnabled` × `hongzhongEnabled`，`xzdd`/`xlch` 各跑）：
  - 初始状态：换三张开 ⇒ `exchange`，关 ⇒ `lack`；
  - 牌堆长度 112/108；发牌后牌墙 60/56；四家各 13 张含红中时张数守恒；
  - 换三张完成/超时后仍 13 张；定缺后可进入 play。
- 换三张：`validateExchangePick` 拒绝含红中的 3 张；`autoExchangePick` 永远返回 3 张同花色数牌，含 4 张红中的手牌也能自动换；`exchangeResult.picks` 不含红中、交换后各手红中仍归原主。
- 定缺：`presentSuits` 忽略红中；仅一门数牌 + 红中时 `validateLackSuit` 只能选另两门；`autoLackSuit` 不把红中算花色；花猪判定不因红中误触发。

### 5.3 癞子胡牌与计分

- 无红中回归：现有 `hu.test.ts`、`scoring` 相关用例全部逐字保持通过。
- 标准型：w=1/2/3/4 的顺子补位（含天然 `2` + 2 红中组成 `1-2-3` 与 `2-3-4` 两种分解）、刻子、将牌（1 天然 + 1 红中 / 2 红中）、全部红中剩余组成面子、副露占位后的 hand 张数。
- 七对：w=1 补单张、w=2 补单张 + 红中对、w=4 等；不同代位产生不同番型（清一色/带幺九）时取最大番。
- 限制：天然缺门牌存在时即使红中能补也不可胡；红中不能代缺门花色（构造仅缺门代位才能成型的反例 → 不胡）。
- 番型特征：
  - 清一色/带幺九/将对/全 258 按有效代位牌判定；
  - 根：天然 4 张计根；3 天然 + 1 红中不计根；龙七对/清龙七对仅天然四张触发；4 张红中不计根、不可杠；
  - 金钩钓：全刻子 + 红中作将（自摸红中）成立；天然将牌按原口径；
  - 多分解/多代位取最大番，并列 tie-break 稳定（同输入多次结果一致）。
- 暴力对拍：对小规模牌例（w<=2 或固定牌型）用「枚举红中代位为具体牌 + 原分解器」对拍癞子分解器的合法性/最优番；确保不遗漏。
- 听牌/结算：带红中手牌 `tingTiles` 正确、包含红中候选（手牌红中<4）、不包含缺门牌；`tingResult.maxFan` 与直接 `scoreBestHand` 一致；查大叫/花猪/荒庄退税在癞子局正确。
- 血流交互：已胡者摸到红中，`autoAction` 与手动 `discard` 均可打出红中并直接进入下家摸牌；无 claim 窗口/无死锁；`timeoutMahjong` 不卡住。
- 红中响应/副露：打出红中时 `claimCandidates=[]`；`canPeng/canGangFromDiscard` 不把红中当任意牌；`concealedGang`/`addedGang` 红中被拒；碰/杠/补杠正常牌不受影响；`passedHu` 不因红中改写。
- 托管/机器人：`autoAction` 在有多张数牌时不主动打红中；有缺门牌时仍打缺门数牌；超时换/缺正常。

### 5.4 记录 / 视图 / 客户端

- `buildMahjongRecord`：`hongzhongEnabled=true` 的手牌/初始手牌用 34 位编码且含 index 31；`false` 仍 27 位；`decodeMahjongHand(encode, n, 34)` 往返一致。
- 协议校验：四川视图含红中通过校验；含风牌/发财仍被拒；`exchange` 动作含红中仍被拒；结算亮牌含红中通过。
- 客户端：规则弹层显示「带红中」开关口径；换三张阶段点击红中不选中、确认按钮保持禁用；手牌/弃牌/亮牌能显示红中牌面（`jian-1.png`/「中」）；不含红中的旧视图渲染零变化。
- `doc-sync.test.ts` 锚定新文档口径；`verify:admin` 通过。

## 6. 错误处理与边界

| 场景 | 处理 |
|---|---|
| `hongzhongEnabled=false`（默认/旧配置） | 所有新旧代码走原路径，不读取癞子分支；牌堆 108/编码 27 位/规则摘要旧文案尽可能零变化 |
| 红中参与换三张 | 服务端 `validateExchangePick` 拒绝；客户端禁选；超时自动选牌天然排除 |
| 手里有缺门牌时试图打红中 | `canDiscard` 拒绝（仍必须先打缺门牌）；客户端缺门门控保持 |
| 打出红中 | 不生成 claim 窗口；直接下家摸牌；不记录过水 |
| 碰/杠红中或用红中补碰/杠 | `canPeng`/`canGang*`/`make*Meld`/动作入口拒绝（`ProtocolError`） |
| 血流已胡者摸红中 | 允许打出刚摸红中（D7），不会死锁 |
| 红中自摸/听红中 | 允许自摸胡；`tingTiles` 在红中<4 时包含红中；胡牌张按 D12 判定金钩钓 |
| 红中数量 0–4 全耗尽 | 分解器有足够剪枝；全部红中可组面子/对子；无红中走原路径 |
| 花猪误判 | `presentSuits` 忽略红中，只有 3 花色数牌参与 |
| 记录/回放 | 按 `rules.hongzhongEnabled` 选 27/34 编码；旧记录无需迁移；解码异常按现有校验抛错 |
| SBR 预设 + 红中 | 允许规则位，按通用引擎/计分执行；非官方竞赛口径，文档注明 |
| 旧客户端连新服务端 | 规则视图多字段不破坏旧守卫（只认已有必需键）；旧客户端若收到红中牌，`MahjongTile` 已有 34 牌渲染能力；协议校验接受 |

## 7. 风险

1. **癞子分解正确性/性能**：递归与七对代位枚举易漏解或重复；需用暴力对拍 + 确定性 tie-break，
   并对 `tingTiles`/机器人路线做耗时回归。
2. **番型口径细节**：根/龙七对/金钩钓在癞子下的判定需与产品确认（本 spec 取 D11/D12 默认）；
   若产品另有口径，只改 `features.ts` 规则与测试，不动分解器。
3. **隐藏的 27 牌假设**：`countTiles`、`suitCounts`、`presentSuits`、`allTiles`、校验器、记录编码等多处按
   s<=2/27 假设，遗漏一处会在带红中局里抛错或算错；用 4 组合矩阵与真栈 smoke 覆盖。
4. **血流摸一打一与红中**：D7 允许打出红中是关键解；若后续改为「红中不可打出」，必须为已胡者摸红中
   另定处理，否则死锁。
5. **配置/后台门禁**：`MAHJONG_RULES_FORM`、TDH legacyTop、client view 守卫与 conformance 规则形状断言
   联动，需同步更新并跑 `verify:admin`/全量测试。
6. **旧数据/滚动部署**：规则 JSON 新增缺省字段由 preset 合并兜底；记录 34 位仅新局产生；旧局无红中。
7. **红中弃牌信息面**：允许打出红中会在弃牌区公开红中，可能影响对手策略/信息；符合 D7 简化决策，
   如有疑虑可改「红中不可打出 + 血流摸红中例外」（需另立设计）。

## 8. 涉及文件（预估）

- 协议：`packages/protocol/src/mahjong/rules.ts`、`client-view.ts`、`rule-summary.ts`、`tile.ts`、`validate.ts`、相关测试。
- 规则引擎：`packages/shared/src/mahjong/deck.ts`、`exchange.ts`、`lack.ts`、`hu.ts`、`features.ts`、`scoring.ts`、`ting.ts`、`claims.ts`、`actions.ts`、`session.ts`、`settle.ts`、新增 `hongzhong.ts`（或 `wildcard.ts`）、`doc-sync.test.ts` 及对应测试。
- 服务端：`packages/game-service/src/games/mahjong/record.ts`、`view.ts`（校验/投影测试）。
- 后台：`admin/app.js`；表单门禁测试沿用协议侧。
- 客户端：`apps/client/src/components/table/mahjong/MahjongBoard.vue`（换三张禁选红中/展示）、可能 `MahjongTile.vue` 无需改素材；`useClientConfig.ts` 视需要；相关测试。
- 文档：`docs/games/mahjong.md`、本 spec。
- 一致性：`tools/conformance/src/slices/slice-39-mahjong-parallel-config.ts` 按需同步。

## 9. 审查记录

（待对抗审查后填写）
