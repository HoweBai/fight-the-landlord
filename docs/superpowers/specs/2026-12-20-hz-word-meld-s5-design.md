# 红中麻将 S5：`meldable`/`discardMeldable` 红中字牌副露/暗杠/补杠/杠分/番型设计

- 日期：2026-12-20
- 状态：v2（已按 v1 设计对抗审查的 H1–H2/L1–L4 修订）
- 上游总设计：`docs/superpowers/specs/2026-12-19-chengdu-hongzhong-exchange-design.md`（v4，重点 §4.2.1、§4.2.3、§6.4、§6.5、§6.6、§10 S5 行、§11.2、§12）
- 上游已完成：S1（变体/配置骨架）、S2（引擎/听牌/结算/视图缓存/oracle/性能）、S3（交互，基线 `aece250`）、S4（`useInClaims` 副露模型/构造/协议/记录/客户端，基线 `2072a2a`）
- 流程依据：`docs/dev-process.md`

## 1. 背景与目标

S2 已把 `effectiveType/wildcardCount` 纳入分解/特征/计分/听牌/结算 helpers 并提供默认门控；S4 已交付 `useInClaims` 天然优先/红中补足副露、协议值域校验、记录/视图/客户端 key。S5 按总设计 §10 交付 `hz.hongzhong.meldable` / `discardMeldable` 的完整红中字牌副露语义：

1. **红中字牌碰/直杠响应**：`discardMeldable && meldable` 时，手牌天然红中 2/3 张可响应打出的红中，产出 `effectiveType=31, wildcardCount=0` 的字牌副露；`discardMeldable=false`（默认）红中弃牌不可碰/杠（S2/S3/S4 门控保持）。
2. **红中字牌暗杠/补杠**：`meldable=true` 时 4 张天然红中可暗杠（`effectiveType=31, wildcardCount=0`）；红中字牌碰可用天然红中补杠（保留 `effectiveType=31, wildcardCount=0`）；`meldable=false` 默认拒绝并隐藏按钮。
3. **按钮/候选**：`claimsForMe` 对红中弃牌窗口给出碰/直杠候选；`play` 阶段对 4 天然红中（`meldable` 且 hz）给出暗杠候选；红中字牌碰给出补杠候选；默认 `meldable=false` 不出现死按钮。
4. **杠分/番型/结算**：红中字牌直杠/补杠/暗杠走既有 `addGangEvent` 支付与 `gangTransfer` 规则；`kongCount` 计入所有杠（用于 `每杠`/`十八罗汉`/杠分）；`rootCount` 不因红中字牌杠计根（即使 `rootIncludesKong=true`）；`hasWildcardSubstitution=false`（天然红中字牌副露不算癞子代位），按 S2 `effectivePatterns` 对对胡例外/花色排除规则参与特征；推进/抢杠/结算零和与普通杠一致；红中作胡牌张仍受 S3 `asWinningTile` 门控。
5. **协议/记录/视图**：S4 已校验 `effectiveType=31, wildcardCount=0`；S5 补真实动作产物经 `buildMahjongView`/`buildMahjongRecord`/`validateOutbound`/user-service 记录校验与客户端红中牌面展示/按钮（不新造协议字段）。

## 2. 范围

### 2.1 做

- `packages/shared/src/mahjong/meld.ts`：
  - `MeldWildcardOptions` 增加可选 `redDragonMeld?: boolean`；`makePeng/makeMeldedGang` 在目标为红中且该标志为 true 时消耗 `need` 张天然红中，产出 `effectiveType=31, wildcardCount=0` 的红中字牌副露；否则保持既有路径（S4 无字段行为/`useInClaims` 天然牌优先均不变）。
  - `makeConcealedGang(hand, tile, options?: { wordDragon?: boolean })`：`wordDragon=true` 时要求 `tileType(tile)===31`，移除 4 张天然红中产出 `kind:'angang', effectiveType:31, wildcardCount:0`；否则保持旧形状。
- `packages/shared/src/mahjong/claims.ts`：`canPeng`/`canGangFromDiscard` 红中目标门控收紧为 `hz.hongzhong.discardMeldable && hz.hongzhong.meldable`（配置 parser 依赖仍要求 `discardMeldable && meldable && discardable`）；天然红中数量门槛 >=2/3 不变；`useInClaims` 不替代红中目标。
- `packages/shared/src/mahjong/actions.ts`：
  - `claimMeldOptions` 在 hz 且（`useInClaims` 或 `discardMeldable && meldable`）时返回 `{ wildcard, redDragonMeld }`；`resolveClaims` 的碰/直杠传入；
  - `concealedGang` 在既有 `meldable` 门控通过后，对红中目标传 `{ wordDragon: true }`；`addedGang` 红中门控/有效牌型查找/手牌校验/抢杠流程保持 S4 路径并补红中字牌验证。
- `packages/game-service/src/games/mahjong/view.ts`：`claimsForMe` play 阶段在 hz 双门控且 `meldable && counts[31]===4` 时追加红中暗杠候选；红中字牌碰补杠候选沿用 S4 `et===31 && meldable` 分支；红中弃牌窗口碰/直杠候选经共享 gates 自动生效。
- 测试：
  - `packages/shared/src/mahjong/hz-s5-word.test.ts`（构造/门控/动作流/暗杠/补杠/抢杠/杠分/番型/根/结算/记录相关 shared 断言）。
  - `packages/game-service/test/mahjong-hz-s5-view.test.ts`（`claimsForMe` 红中弃牌碰/直杠、4 红中暗杠候选、红中碰补杠、默认门控、视图/记录字段、`validateOutbound`、与共享 gates 一致）。
  - `apps/client/test/mahjong-board.test.ts`（最小：红中字牌副露/红中暗杠/补杠/碰杠候选按钮渲染与 emit 现有路径；`MahjongMeld` 红中牌面已有测试可复用/补充）。
  - `packages/protocol/src/mahjong/hz-meld-validate.test.ts` 如已有 `effectiveType=31` 用例保持/补 `angang`/`gang` 31 通过（无协议代码变更）。
- 文档：`docs/games/mahjong.md` §8 补 S5 完成语义与 `S5 已完成`；`S5–S7` → `S6–S7`；`doc-sync.test.ts` 更新旧断言与 S5 旧文不存在锚点；`admin/app.js` 与 `scripts/verify-admin-static.mjs` 同步 `S6–S7`；`deviation-ledger.md`、本 spec/S5 plan 完成记录。

### 2.2 不做（严格边界）

- S6：`exchangeable=true` 协议形状放宽/引擎校验/客户端选牌/自动选牌。
- S7：客户端完整交互重做、后台表单/探针完整红中章节、conformance 新 slice、全量收口/文档完整章节。
- 不改协议字段/动作形状/规则默认；仅补强 `assertMahjongMeldView` 对 `effectiveType=31` 的形状校验（见 D7）；不开启红中种子（保持 `enabled=false`）；不改普通 `xzdd/xlch/tdh/sx` 行为；不提交既有 `AGENTS.md`。
- 不实现 `discardMeldable=true` 下用癞子（非天然红中）响应红中弃牌——设计明确只走天然红中 2/3 张；不实现红中作为暗杠/补杠的癞子代位（暗杠/补杠红中字牌只用天然红中）。

## 3. 决策表

| # | 决策 | 方案对比 | 结论 |
|---|---|---|---|
| D1 | 红中字牌副露形状 | A. 仅 `tiles` 红中不加字段；**B. `effectiveType=31, wildcardCount=0`，不加 `claimedTile`** | 采用 B：与总设计 §4.2.1/§6.5 字段口径一致（S2 特征/根/协议校验均按 `effectiveType=31` 识别字牌副露）；`tiles=[...天然红中, claimed]` 全红中，牌河隐藏按 `tileType(tiles[0])=31` 已正确，不加 `claimedTile` 保持与普通碰/杠形状一致。`wildcardCount=0` 使 `hasWildcardSubstitution=false`、`naturalKongs`/root 的 `isNumberType(et)` 排除字牌。 |
| D2 | 构造 API | A. 新独立函数；**B. 扩展 `MeldWildcardOptions`：`useInClaims?: boolean`（缺省 true 兼容 S4 直接调用；仅 hz+useInClaims 显式传 true）+ `redDragonMeld?: boolean`；`makeConcealedGang` 可选 `{wordDragon}`** | 采用 B：`buildClaimMeld` 先判目标是否红中且 `redDragonMeld` → 走天然 `take(hand,tile,need)` 并产字段；非红中目标仅 `wildcardApplicable` 且 `options.useInClaims !== false` 才走癞子补足，否则旧 take。动作 `claimMeldOptions` 显式携带 `useInClaims: hz.wildcard.useInClaims`，确保 `useInClaims=false + discardMeldable=true` 时数字牌不耗红中。`makeConcealedGang` 可选第 3 参数 `wordDragon`（要求 `tileType(tile)===31`），否则旧形状；普通/tdh/sx 调用零变化。 |
| D3 | 响应门控 | — | `canPeng`/`canGangFromDiscard` 红中目标：`hz && isWildcardTile(tile) && !(hz.hongzhong.discardMeldable && hz.hongzhong.meldable)` ⇒ false；否则沿用天然同型计数 >=2/3（`useInClaims` 对红中目标不生效）。`discardMeldable=false`/`meldable=false` 各自不开放。配置 parser 依赖（`discardMeldable ⇒ discardable && meldable`）保持 S1 既有校验。 |
| D4 | 动作层选项 | — | `claimMeldOptions(s)`：hz 且 `useInClaims || (discardMeldable && meldable)` 时返回 `{ wildcard: wildcardTileOf(rules), useInClaims: hz.wildcard.useInClaims, redDragonMeld: discardMeldable && meldable }`；`resolveClaims` 的 `makeMeldedGang`/`makePeng` 传入。`concealedGang` 在既有 `meldable` 门控通过后对 `isWildcardTile(action.tile, rules)` 传 `{ wordDragon: true }`。`addedGang` 保持现有红中 `meldable` 门控 + S4 有效牌型最新查找/手牌校验/rob 流程；红中字牌碰由 `effectiveType=31` 匹配，天然红中补杠保留字段/`claimedTile`（如未来存在）。 |
| D5 | 视图候选/按钮 | — | `claimsForMe` claim 窗口沿用共享 `canPeng/canGangFromDiscard`（自动含红中弃牌候选）；play 阶段 concealed gang：0..26 数牌 4 张候选保持原逻辑，另在 hz 双门控且 `meldable && counts[31]===4` 时 push `{claim:'gang', tile: tileFromType(31)}`；红中碰 addedGang 候选沿用 S4 `et===31 && meldable` 分支（手牌含红中天然牌）。默认 `meldable=false` 无红中暗杠/补杠/碰杠死按钮。 |
| D6 | 番型/根/杠分 | — | 复用 S2 helpers：红中字牌副露 `hasWildcardSubstitution=false`，`allPungs` 计刻子/杠（`effectivePatterns=false` 仍计天然字牌副露对对胡例外），`fullFlush/terminals/all258` 因非数牌为 false，`kongCount` 计入所有杠，`naturalKongs/rootCount` 仅认 `isNumberType(et)` 且 `wildcardCount===0` 因此红中字牌杠不计根（`rootIncludesKong=true` 也不计）；`每杠` 可通过 `kongCount` 计入番/分；杠事件用 `addGangEvent` 现有规则（直杠 contract/all、补杠 1×、暗杠 2×，`gangTransfer`），结算零和。测试锁定，不重写公式。 |
| D7 | 协议/记录/客户端 | — | S4 协议校验已接受 `effectiveType=31, wildcardCount=0` 的值域；S5 将补强 `et=31` 形状校验：仅 `peng/gang/angang`、tiles 全红中（碰 3/杠 4）、拒绝 `claimedTile`，`chi`/短牌/非红拒绝（同步更新 S4 协议测试 fixture）；补真实动作产物经 `validateOutbound`（view/settlement）与 user-service 合法放行/记录保留测试。客户端暗杠既有 `MahjongMeld` 对所有 `angang` 渲染牌背（`back`），S5 保留该约定并测试红中暗杠为牌背；`claimsForMe` 的 `{claim:'peng'|'gang',tile:红中}` 经现有 DecisionTray/PlayActions 显示与 emit（`selfGangAction` 按手牌红中数≥4 区分暗杠/补杠），补客户端断言；`mahjong-claims` 补 `et31,wc0` 无 `claimedTile` 的牌河隐藏/rob 高亮测试。 |
| D8 | 文档/开闸 | — | S5 完成后 docs `S5–S7` 全量改 `S6–S7`（§8 现有 `S5–S7（meldable、exchangeable…）` 重写为 `S6–S7（exchangeable、客户端/后台/conformance）`，删去已完成 `meldable` 并补 S5 完成段落）；doc-sync 三处 `toContain('S5–S7')`（S2/S3/S4 测试）改 `S6–S7` 且 `not.toContain('S5–S7')`（历史文档除外）；新增 S5 旧文不存在锚点（`S5 已完成`、`红中字牌暗杠`、`红中字牌碰` 等，先 grep 确认）；`admin/app.js` 全部 `S5–S7`→`S6–S7` 并补 S5 已实现说明；`verify-admin-static.mjs` 注释/断言改 `S6–S7` 且增加 `!app.includes('S5–S7')`。 |
| D9 | 构建/边界 | — | 改 protocol/shared 后按 protocol build → shared build；game-service/user-service 读 dist；不修改 S2 oracle/性能阈值/夹具；不触碰 S6/S7；工作区 `AGENTS.md` 不暂存。 |
| D10 | 听牌红中候选张数口径（H2） | A. 改为手牌+己方副露红中合计；**B. 保持总设计 §4.2.4 旧口径「仅手牌红中数<4」** | 采用 B：总设计 §4.2.4 明确「手中红中数（仅手牌，沿用现有不看弃牌/副露的可见张数口径）<4」；S5 不改 `ting.ts` 口径，补测试锁定（己方红中碰/杠后手牌红中<4 仍可列红中），并在 spec/台账明确登记；如产品要改为全可见计数需另立片同步 S3/S4 测试。 |

## 4. 实现设计

### 4.1 `meld.ts`

```ts
export interface MeldWildcardOptions {
  wildcard: Tile;
  /** 是否允许非红中目标用红中补足（缺省 true 兼容 S4 直接调用；动作层显式传 hz.wildcard.useInClaims）。 */
  useInClaims?: boolean;
  /** hz + discardMeldable && meldable：响应红中时产出红中字牌副露。 */
  redDragonMeld?: boolean;
}
```
- `buildClaimMeld` 在开头判断：
  ```ts
  const isWildTarget =
    options !== undefined &&
    tile.s === options.wildcard.s &&
    tile.r === options.wildcard.r;
  if (isWildTarget && options?.redDragonMeld) {
    const { removed, rest } = take(hand, tile, need);
    return {
      meld: { kind, tiles: [...removed, tile], fromSeat, effectiveType: 31, wildcardCount: 0 },
      hand: rest,
    };
  }
  ```
  `wildcardApplicable(tile, options)` 同时要求 `options.useInClaims !== false`，因此 `useInClaims=false` 时非红中目标即使携带 `redDragonMeld:true` 也只走旧 `take`，不会用红中补足；天然牌目标的 `wildcardApplicable` 分支/旧 `take` 路径其余不变。
- `makeConcealedGang`：
```ts
export function makeConcealedGang(
  hand: readonly Tile[],
  tile: Tile,
  options?: { wordDragon?: boolean },
): { meld: MahjongMeldView; hand: Tile[] } {
  if (options?.wordDragon && tileType(tile) !== 31) {
    throw new ProtocolError('红中字牌暗杠只能使用红中');
  }
  const { removed, rest } = take(hand, tile, 4);
  return {
    meld: options?.wordDragon
      ? { kind: 'angang', tiles: removed, effectiveType: 31, wildcardCount: 0 }
      : { kind: 'angang', tiles: removed },
    hand: rest,
  };
}
```
- `makeAddedGang` 已支持 `effectiveType=31, wildcardCount=0` 红中碰：wc=0 分支校验同型 + 显式 et 与首张一致 + 补杠牌同牌型，保留 `...meld` 字段；补测试覆盖（含红中字牌碰/普通字牌）。

### 4.2 `claims.ts`

```ts
const redDiscardMeldable =
  hz !== null && hz.hongzhong.discardMeldable && hz.hongzhong.meldable;
if (hz && isWildcardTile(tile, session.rules) && !redDiscardMeldable) return false;
```
`canPeng`/`canGangFromDiscard` 在该门控后走原有天然同型计数（`useInClaims` wildcard helper 对红中目标返回 false）。`canPeng`/`canGangFromDiscard` 仍早退 `player.isOut`/`huedInXlch`/缺门（`canPeng` 目标红中 s4 非缺门；`canGangFromDiscard` 走 `canMeldedGang` 检查缺门）。

### 4.3 `actions.ts`

```ts
function claimMeldOptions(s: MahjongSession): MeldWildcardOptions | undefined {
  const hz = sessionHzRules(s);
  if (!hz) return undefined;
  const wildcard = wildcardTileOf(s.rules);
  if (!wildcard) return undefined;
  const redDragonMeld = hz.hongzhong.discardMeldable && hz.hongzhong.meldable;
  if (!hz.wildcard.useInClaims && !redDragonMeld) return undefined;
  return { wildcard, useInClaims: hz.wildcard.useInClaims, redDragonMeld };
}
```
- `concealedGang`：
```ts
if (hz && isWildcardTile(action.tile, s.rules) && !hz.hongzhong.meldable) {
  throw new ProtocolError('红中不能暗杠');
}
const wordDragon = hz !== null && hz.hongzhong.meldable && isWildcardTile(action.tile, s.rules);
const made = makeConcealedGang(player.hand, action.tile, wordDragon ? { wordDragon: true } : undefined);
```
- `addedGang` 保持 S4 逻辑（红中 `meldable` 门控；`effectiveMeldType` 最新匹配；手牌校验；rob 窗口）。红中字牌碰 `effectiveType=31` 与 `tileType(red)=31` 匹配；`applyAddedGangNow` 用 `makeAddedGang` 保留字段；杠事件 tile 为红中。

### 4.4 `view.ts`

`claimsForMe` play 阶段：
```ts
const hzRules = isHongzhongVariant(variantOf(session)) ? hzRulesOf(session.rules) : null;
if (!huedXlch) {
  const counts = countTiles(player.hand, 34);
  for (let type = 0; type < 27; type += 1) { /* 既有数牌暗杠 */ }
  if (hzRules && hzRules.hongzhong.meldable && counts[31] === 4) {
    out.push({ claim: 'gang', tile: tileFromType(31) });
  }
}
```
后续 `et===31 && meldable` 的补杠候选逻辑复用同一 `hzRules` 变量（注意原实现 `hzRules` 定义在 play 分支中段，移至 concealed 之前）。其余 claim 窗口候选由 `canGangFromDiscard`/`canPeng` 自动提供。

### 4.5 测试与文档

- shared `hz-s5-word.test.ts` 覆盖构造/门控/动作流/暗杠/补杠/抢杠/杠分/番型/根/结算零和/记录字段；game-service `mahjong-hz-s5-view.test.ts` 覆盖按钮/候选/出站/记录；client 测试覆盖 red tile 按钮显示/emit 与红中副露渲染；文档/admin/doc-sync/ledger/plan 完成记录；开闸推进 `S6–S7`。

## 5. 测试判据与矩阵

### 5.1 shared（`hz-s5-word.test.ts`）
- 构造：
  - `makePeng`/`makeMeldedGang` 红中目标 + `{wildcard:RED, redDragonMeld:true}`：2/3 天然红中消耗、hand 余牌、`tiles` 全红中、`effectiveType=31, wildcardCount=0`、无 `claimedTile`；天然不足抛错；不传 `redDragonMeld` 保持旧形状（S4 回归）；**`useInClaims=false` + `redDragonMeld:true` 时非红中目标不耗红中（1 天然+2 红仍抛错）**；`useInClaims=true` 时非红中目标天然优先/红中补足不受影响。
  - `makeConcealedGang` `{wordDragon:true}` 4 自然红中产出 `effectiveType=31, wildcardCount=0`、无 field 旧路径；`wordDragon` 非红中抛错；3 红 + 其他抛错。
  - `makeAddedGang` 红中字牌碰（et31,wc0）用天然红中补杠成功保留字段/kind gang；缺红中/非红中牌错。
- 门控：
  - `discardMeldable=false`（默认）/`meldable=true, discardMeldable=false`：红中弃牌 `canPeng/canGangFromDiscard` false、`claimCandidates` 无、无窗口；`discardMeldable=true` 但是合成 `meldable=false` 也 false（防御）。
  - `discardMeldable=true && meldable=true`：手 2 红 peng true/gang false；3 红 peng+gang true；`useInClaims=true/false` 不影响红中目标计数；缺门目标不借；红中目标不借其他牌；1 红 false；`useInClaims=false` 时数字牌（1 天然+2 红）不可碰/直杠，伪造 `makePeng` 不耗红。
  - `claimsForMe`（game-service 测试）与共享 gates 一致。
- 动作流（沿用覆写 variant/rules 建局模式）：
  - 红中弃牌（`discardable=true`）→ 1 家 2 红 claim peng → meld `{effectiveType:31,wildcardCount:0,tiles:[红,红,红]}`，手牌红减少、next turn；3 红 claim gang → 4 红 gang + meld 事件 + 补牌；`discardMeldable=false` 时窗口不开/候选空（S3 默认回归）。
  - `meldable=true`：4 红手牌 `concealedGang` → angang et31 wc0 + 杠事件 payers 2× + 补牌；手 3 红 + 其他 `concealedGang` 抛错；`meldable=false` 仍抛 `红中不能暗杠`。
  - 红中字牌碰后 `addedGang` 红中 → gang 保留 et31/wc0 + added 杠事件（1×）+ 补牌；对等待红中者开 rob 窗口（`asWinningTile` 门控沿用 S3：`asWinningTile=false` 无 robbers 直接补杠；true 时抢杠胡成立、副露仍 peng）；手无红中伪造 addedGang 抛 `没有可补杠的牌`。
  - 杠分规则：`directGangMode='contract'|'everyone'` 的直杠支付；**抢杠成功前不写杠事件**（无 gang/transfer/refund）；杠上炮拆两组夹具：(a) `et31` 红中字牌杠事件 + 杠后补**非红中**牌打出被胡（红中字牌杠耗尽 4 红，补牌不可能红中），断言 `transfer`/`refund` 的 `ref` 指向红中字牌 `gang.seq`、`gang.tile` 为红中、`gangTransfer='toEachWinner'|'split'|'none'` 三档、结算零和；(b) 保留 S3 数牌暗杠 + 杠后补红中弃牌 `discardHuable=true` 组合回归（不冒充 S5 覆盖）。结算用例先以 `finishMahjong`/显式 `endReason` 构造 `ended` 再 `settleMahjong`。
  - 番型/根：红中字牌碰/杠 `meldHasWildcardSubstitution(meld)===false` / `createHzFeatureContext(...).hasWildcardMeldSubstitution===false`，`effectivePatterns=false` 仍计对对胡；`kongCount` 含红中字牌杠；`rootIncludesKong=true` 时 `naturalKongs/rootCount` 不计红中字牌杠/癞子杠；`perGang`（若配置）作用于红中字牌杠；`tingTiles`/`checkHu` 含红中字牌副露按有效牌型正常工作；`record` 保留字段（shared 可断言构造 meld/动作结果）；**听牌红中候选仍只数手牌（总设计 §4.2.4 旧口径）：己方红中碰/杠后手牌红中<4 仍列红中（锁定并登记）**。
- 回归：`meldable/discardMeldable` 默认 false 保持 S2/S3/S4 全部测试；`useInClaims` 天然优先/癞子碰杠不回归；普通/tdh/sx meld 函数零变化。

### 5.2 game-service（`mahjong-hz-s5-view.test.ts`）
- claim 窗口：`discardMeldable=true` 真实红中弃牌 → `claimCandidates` 含 2/3 红座位；`claimsForMe` 对应 `peng`/`gang` 选项（tile 红中）、与分享 gates 一致；`discardMeldable=false`/`meldable=false` 无候选/无窗口；`discardHuable` 组合（红中弃牌同时可胡/可碰杠时胡优先/选项顺序不变）。
- play 按钮：`meldable=true` + 4 红手牌 `claimsForMe` 含 `{claim:'gang', tile:红中}`；`meldable=false`/3 红+其他不含；红中字牌碰（et31,wc0）手有红中时含补杠候选（默认 false 隐藏）；普通数牌暗杠/补杠候选不回归。
- 视图/记录/出站：动作流产生红中字牌碰/直杠/暗杠/补杠后 `buildMahjongView.melds` 保留 `effectiveType=31,wildcardCount=0`，`validateOutbound`（view/settlement）通过；`buildMahjongRecord` 保留、34 位编码、状态无关；结算 `meldsBySeat` 保留；普通变体无字段。
- 缓存/监听回归。

### 5.3 client（最小）
- Board 渲染 `view.melds` 含红中字牌副露（碰/杠红中牌面；暗杠按既有约定为牌背，S5 断言牌背不破坏普通暗杠视觉）；`claimsForMe` 含红中 `gang`/`peng` 按钮经现有 DecisionTray/PlayActions 显示与点击 emit（`selfGangAction` 对 4 红手牌发 `concealedGang`，对红中碰+手红中发 `addedGang`，claim gang/peng 发对应 claim）；`meldable=false` 无按钮（服务端 view 控制）。
- `mahjong-claims`：`et31,wc0` 红中字牌副露无 `claimedTile` 的牌河隐藏（隐藏红中）与 rob 窗口 `claimSource` 高亮测试；`MahjongMeld` 既有红中牌面/claimed 显示测试保持；不新增视觉/计时器。

### 5.4 回归/验证
- 构建顺序：改 protocol 若涉及（本片不改协议核心；仍先 protocol build）→ shared build → game-service/user-service/client 测试；protocol/shared/game-service lint；client lint；shared 全量含 `hz-oracle`/`hz-compact-equivalence`/`hz-performance`（阈值不改）；user-service `record-mahjong-write`/`records.mahjong`；room-service `record-mahjong`；api-gateway proxy；admin static + 3 probes；doc-sync。
- 普通 `xzdd/xlch/tdh/sx` 回归；红中种子仍 `enabled=false`；`AGENTS.md` 不提交。

## 6. 错误处理与边界

| 场景 | 处理 |
|---|---|
| `discardMeldable=false`/`meldable=false` 响应红中弃牌 | `canPeng/canGangFromDiscard` false；无候选/窗口；伪造 claim 抛 `不能碰/杠这张牌` |
| 红中字牌碰/杠天然红中不足 | `makePeng/makeMeldedGang` `take` 抛错；非法 claim 被门控拦截 |
| `meldable=false` 红中暗杠/补杠 | 既有 `ProtocolError('红中不能暗杠/补杠')`；视图无候选 |
| 3 红+其他伪造红中暗杠/无红中伪造补杠 | `makeConcealedGang`/`makeAddedGang` `take` 抛错；`addedGang` 手牌校验抛 `没有可补杠的牌`；不打开 rob 窗口 |
| 红中字牌副露番型/根 | `effectiveType=31,wildcardCount=0`：不计癞子代位；`kongCount` 计入；`rootCount` 不计（含 `rootIncludesKong=true`）；花色/幺九/258 不成立；对对胡计入 |
| 听牌红中候选（己方红中副露） | 按总设计 §4.2.4 只数手牌红中 <4；己方红中碰/杠不改变红中候选口径（S5 登记/测试锁定，不改为全可见计数） |
| 红中暗杠客户端 | 按既有约定渲染 4 张牌背（不改普通暗杠视觉） |
| 红中作胡牌张 | 仍受 S3 `asWinningTile`/`discardHuable` 门控；抢杠仅 `asWinningTile` |
| 协议/记录 | S4 校验接受 `effectiveType=31,wildcardCount=0`；普通变体拒绝；record 保留 |
| 旧客户端/旧记录 | 无新字段照常；`claimedTile` 可选；无新协议动作 |
| S6/S7 能力 | 不实现 `exchangeable`、完整客户端交互/后台/conformance |

## 7. 风险

1. 红中字牌副露字段与 S2 特征/根口径：必须用 `effectiveType=31, wildcardCount=0`（构造/动作/视图/记录一致），并验证 `rootIncludesKong=true` 不计根、`kongCount` 计入、`effectivePatterns=false` 对对胡例外。
2. 门控 double-check：`discardMeldable` parser 依赖 `discardable && meldable`；运行时同时要求 `discardMeldable && meldable`，避免合成非法配置误开；默认 false 保持 S2/S3/S4 回归。
3. `concealedGang` 现有 S2 测试只断言 `matchObject({kind:'angang'})`，新增字段兼容；`addedGang` 红中 rob 窗口沿用 S3 `asWinningTile`，`meldable=true` 才进入。
4. 视图 `claimsForMe` 红中暗杠候选/补杠候选不能影响普通数牌候选与 hz 默认无红中按钮；用双门控 + meldable。
5. 文档/admin 全部 `S5–S7` → `S6–S7`，doc-sync 旧断言/负断言、S5 旧文不存在锚点、admin 探针与静态闸同步。

## 8. 涉及文件

- shared：`packages/shared/src/mahjong/{meld,claims,actions}.ts`；新增 `packages/shared/src/mahjong/hz-s5-word.test.ts`
- game-service：`packages/game-service/src/games/mahjong/view.ts`；新增 `packages/game-service/test/mahjong-hz-s5-view.test.ts`
- client：测试 `apps/client/test/mahjong-board.test.ts`（可能无生产代码改动；如需仅 `selfGangAction`/按钮已有逻辑验证）
- 文档/一致性：`docs/games/mahjong.md`、`packages/shared/src/mahjong/doc-sync.test.ts`、`admin/app.js`、`scripts/verify-admin-static.mjs`、`docs/superpowers/plans/deviation-ledger.md`、本 spec、S5 plan
- 改：protocol `validate.ts` 仅补 `et31` 形状校验（非新字段/动作）；不改：`records`/`exchange`/后台表单结构/种子配置

## 9. 审查记录


### 9.1 设计对抗审查 v1（独立 reviewer，2026-12-20）

结论：可进入计划（无阻断）；H1–H2/L1–L4 已并入 v2：

| 级别 | 编号 | 发现 | 处置 |
|---|---|---|---|
| 高 | H1 | `redDragonMeld` 与 `useInClaims` 耦合：`useInClaims=false` 时携带 options 可能让非红中目标误走癞子补足 | D2/§4.1/§4.3：`MeldWildcardOptions` 增加 `useInClaims?: boolean`（缺省 true 兼容 S4 直接调用）；动作显式传 `hz.wildcard.useInClaims`；`wildcardApplicable` 要求 `useInClaims !== false`；补 `useInClaims=false + discardMeldable=true` 数字牌不耗红/门控用例 |
| 高 | H2 | 听牌红中候选只数手牌，己方红中副露后仍列红中（S4 台账曾留 S5 复核） | D10：按总设计 §4.2.4 明确「仅手牌红中<4」口径；不改 `ting.ts`，补测试锁定并在台账登记；若改为全可见计数另立片 |
| 低 | L1 | 暗杠客户端既有渲染为 4 张牌背，红中暗杠不应破坏该约定 | D7/§5.3：保留牌背约定；客户端测试断言红中暗杠为牌背，不改 MahjongMeld |
| 低 | L2 | protocol `et31,wc0` 未校验形状（chi/短牌/非红可过） | D7/§4：协议对 `et31` 校验 kind∈{peng,gang,angang}、tiles 全红、碰 3/杠 4；更新 S4 协议测试 fixture 并补负例；makeAddedGang 同步要求红中碰长度 3 |
| 低 | L3 | 抢杠不写杠事件 vs 杠上炮三策略混淆；结算需 ended；client et31 无 claimedTile 未测 | §5.1/§5.2/§5.3 拆分用例、注明 ended 夹具、补 `mahjong-claims` et31 隐藏/rob 高亮与 `et31` 形状 |
| 低 | L4 | 文档 218 行机械替换残留 `meldable`；admin/verify/doc-sync 三处负断言 | D8/§4.5：重写 218 行剩余项；admin 补 S5 已完成；verify 加 `!app.includes('S5–S7')`；doc-sync 三处改 `S6–S7` 且 not `S5–S7` |

### 9.2 计划对抗审查 v1（独立 reviewer，2026-12-20）

结论：可开工（无阻断）；2 高 + 7 低已并入计划/spec v2：

| 级别 | 编号 | 发现 | 处置 |
|---|---|---|---|
| 高 | H1 | 红中字牌杠耗尽 4 红，补牌不可能为红中；杠上炮用例照搬 S3 数牌+红中弃牌不触达 S5 | §5.1 拆两组夹具：(a) et31 红中字牌杠事件 + 杠后补非红中弃牌被胡，`ref` 指向红中字牌 gang.seq，三档 gangTransfer+零和；(b) S3 组合回归单列；Task3 settlement 注明 ended 构造 |
| 高 | H2 | 未独立锁定 `useInClaims=false + discardMeldable&&meldable=true` 组合 | Task2 新增独立用例：红中弃牌可碰/杠产出 et31/wc0；数字牌 `[5m,中,中]` 无碰/杠/伪造 claim 抛错；直接 makePeng/makeMeldedGang `{useInClaims:false,redDragonMeld:true}` 不耗红；Task3 视图交叉断言 |
| 低 | L1 | spec §2.1/§8 仍称不改协议与 D7 冲突；D4 漏 useInClaims | spec 已同步 §2.1/§8/D4/§4.1 |
| 低 | L2 | `et31` 未拒绝 `claimedTile` | D1/§4.1/D7：协议拒绝 et31 携带 claimedTile；makeAddedGang et31 也校验；补负例 |
| 低 | L3 | `hasWildcardSubstitution` 不是 HandFeatures 字段 | §5.1 改用 `meldHasWildcardSubstitution`/`createHzFeatureContext.hasWildcardMeldSubstitution` |
| 低 | L4 | docs L148/L235 摘要替换漏 S5 已完成 | Task5 明确补摘要 |
| 低 | L5 | grep 残留排除集未定义 | Task5 明确仅检查 `docs/games/**`、`admin/**`、`scripts/verify-*`、业务代码；排除 `docs/superpowers/**`、负断言、台账历史段 |
| 低 | L6 | 台账 S3 遗留 ting 复核项 | Task5 完成记录明确 D10 保持旧口径关闭该复核项 |
| 低 | L7 | Task3 “3红+其他不含”断言过宽 | Task3 改为精确 `!claimsForMe.some(o=>o.claim==='gang' && o.tile?.s===4)` |

### 9.2 代码审查（独立 reviewer，2026-12-20，`2072a2a..7616767`，修复 `d150118`）

结论：无 Critical / Important；5 项 Minor 已修复/补测：

| 级别 | 编号 | 发现 | 处置 |
|---|---|---|---|
| 次要 | M1 | H1 独立组合伪造 claim 因 `candidates:[]` 在候选检查处抛错，未走到能碰/能杠门控 | 独立窗口设 `candidates:[1]`，分别断言 `不能碰这张牌`/`不能杠这张牌` |
| 次要 | M2 | `sNoRed.pendingClaims null` 无等待者恒真；抢杠成功未断言无 transfer/refund | 增加等待者夹具保留缺红拒；rob 成功补无 transfer/refund 断言 |
| 次要 | M3 | 视图/记录/出站漏测红中直杠与补杠动作流 | game-service 测试补红中claim gang / red peng addedGang 的 view/record/validateOutbound 与 34 位手牌断言 |
| 次要 | M4 | 未断言 `perGang` 对红中字牌杠实际计分 | 增加 `optionalFans.perGang=1` scoreBestHand 断言 `每杠+1` 且无根 |
| 次要 | M5 | 协议 JSDoc 未写 et31 形状约束；spec 残留“待执行”空标题 | 同步 JSDoc（kind/全红/长度/禁 claimedTile）；删除占位标题 |

### 9.3 完成记录（2026-12-20）

- 提交/验证/边界见 S5 plan 完成记录；基线 `2072a2a`。
