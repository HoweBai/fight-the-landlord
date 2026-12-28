# 红中麻将 S6：`exchangeable` 换三张红中设计

- 日期：2026-12-20
- 状态：v3（实现完成；已按 v1 设计审查 H1–H4/L1–L5、v1 计划审查 H1–H2/L1–L4 与代码审查 Minor 修订）
- 上游总设计：`docs/superpowers/specs/2026-12-19-chengdu-hongzhong-exchange-design.md`（v4，重点 §4.2.1、§4.3、§6.1、§6.6、§10 S6 行、§11.1、§11.2、§11.3、§12、§13）
- 上游已完成：S1（变体/配置骨架）、S2（引擎/听牌/结算/视图缓存/oracle/性能）、S3（交互，基线 `aece250`）、S4（`useInClaims`，基线 `2072a2a`）、S5（红中字牌副露，基线 `c015ed2`）
- 流程依据：`docs/dev-process.md`

## 1. 背景与目标

S1–S5 已交付红中变体骨架、癞子引擎、基础交互、`useInClaims` 与 `meldable`/`discardMeldable` 红中字牌副露；`hz.hongzhong.exchangeable` 目前只在配置解析/摘要/视图透传中存在，换三张仍被协议与引擎硬性按「3 张同花色数牌」校验，红中不可参与。S6 按总设计 §4.3 / D11 / §10 S6 交付 `exchangeable=true` 的换三张全链路：

1. **协议动作形状放宽**：`game.play` 的 `exchange` 载荷只做形状校验（恰好 3 张，每张为合法四川数牌或精确红中 `{s:4,r:1}`；拒绝风牌/发财/白板/非法结构），协议层不再校验同花色。同花色/红中允许性/配置/手牌归属由引擎权威校验。
2. **共享纯形状函数**：协议导出 `isValidMahjongExchangePick(tiles, allowRedDragon): boolean`，服务端引擎、协议出站 `exchangeResult` 校验、客户端选牌共用同一函数；函数不校验手牌归属。
3. **引擎权威校验**：`validateExchangePick(hand, tiles, rules)` 接管完整校验（含 `exchangeable` 配置与手牌归属）；`exchangeHands` 与所有调用方传 rules；`autoExchangePick` 保持优先纯数牌同花色，不主动选红中。
4. **出站与客户端**：出站 `exchangeResult.myPick` 在 hz 视图按 `hz.hongzhong.exchangeable === true` 允许红中；普通四川/tdh/sx 及 hz 未开启 `exchangeable` 维持原同花色限制。客户端 `MahjongBoard` 最小同步红中点击门控与 `exchangeReady` 确认，读取同一 `exchangeable` 门控并复用协议纯函数。
5. **记录/视图/回归**：视图快照/记录保留换出的红中；协议出站通过；普通 `xzdd/xlch/tdh/sx` 与红中默认 `exchangeable=false` 零回归；文档/开闸提示推进到仅 `S7 完成前禁止开启`（种子保持 `enabled=false`）。

## 2. 范围

### 2.1 做

- `packages/protocol/src/mahjong/exchange.ts`（新）：导出 `isValidMahjongExchangePick(tiles: unknown, allowRedDragon: boolean): boolean`，语义为「3 张 + 合法牌 + 非红中牌同花色 + 红中仅在 allowRedDragon 时允许」，不校验手牌归属；从 `packages/protocol/src/mahjong/index.ts` 导出。
- `packages/protocol/src/validate.ts`：
  - `assertClientMahjongAction` 的 `exchange`：恰好 3 张、每张为四川数牌或红中，不再检查同花色；
  - `assertMahjongPlayerView` 的 `exchangeResult.myPick`：使用同一纯形状函数，按变体与 `v.mahjongRules?.hz?.hongzhong?.exchangeable === true` 决定是否允许红中；普通/tdh/sx/hz 未开启维持原同花色/红中限制。
- `packages/shared/src/mahjong/exchange.ts`：
  - `validateExchangePick(hand, tiles, rules)` 必填 rules，使用协议纯函数校验形状/花色/红中，再做手牌归属计数校验；
  - `exchangeHands(hands, picks, direction, rules)` 传入 rules 校验；
  - `autoExchangePick` 保持现状（仅数牌同花色、不选红中）并补测试锁定。
- `packages/shared/src/mahjong/actions.ts`：`exchange` 动作与 `startExchange` 传入 `s.rules`；红中参与换牌后进入手牌与 `exchangeResult.picks` 快照；审计并更新所有旧两参调用（含测试）。
- `apps/client/src/components/table/mahjong/MahjongBoard.vue`：exchange 阶段红中点击门控与 `exchangeReady` 按 `hzHongzhong.value?.exchangeable === true` 门控并调用 `isValidMahjongExchangePick`；`exchange` 状态提示文案按门控切换（`选3张（红中可补花）` / `选同花3张`）；向 `MahjongDecisionTray` 传可选 `exchangeAllowRedDragon` 仅切换 exchange 副标题（`选 3 张同花色牌（红中可补花色）` / 原 `选 3 张同花色的牌`），不改布局/计时器/其他交互。
- 测试：
  - protocol：新增 `exchange-pick.test.ts`（纯函数矩阵、动作 exchange 形状、出站 exchangeResult 变体/配置正反）；同步更新 `mahjong.test.ts` 旧「混合花色协议层 10001」契约与 `hz-rules.test.ts`/`rule-summary.test.ts` 补锁默认值与摘要；
  - shared：新增 `hz-s6-exchange.test.ts`（引擎校验矩阵、exchangeHands 传递与实体转移、动作流 3 红/混合红与伪造混合花色拒绝、exchangeable=false 拒绝、autoExchangePick 不选红中、普通变体回归）；更新 `tiles.test.ts` 全部 4 处旧调用（3 处 `validateExchangePick` + 1 处 `exchangeHands` 补 rules）；
  - game-service：新增 `mahjong-hz-s6-view.test.ts`（动作流产生含红中 `exchangeResult`、视图/记录/出站正确；hz false 与普通变体出站拒绝）；
  - client：`mahjong-board.test.ts` 补 exchange 阶段 hz `exchangeable` true/false 正反（3 红、混合红+同花数牌、混合花色不可确认、红中不可选、缺 hz 旧视图不抛、普通变体原行为），并更新既有 S3「换三张阶段不被红中兜底拦截」夹具为 `exchangeable=true`（S6 契约变化）；`mahjong-decision-tray.test.ts` 补副标题条件切换。
- 文档/一致性：`docs/games/mahjong.md` §8 补 S6 完成语义与 `S6 已完成`，全部 `S6–S7` 开闸提示推进为 `S7 完成前禁止开启`；`packages/shared/src/mahjong/doc-sync.test.ts` 更新旧 `S6–S7` 断言并新增 S6 旧文不存在锚点；`admin/app.js`、`scripts/verify-admin-static.mjs` 同步 S7 门禁文案（保留红中种子 `enabled=false`）；`deviation-ledger.md` 与本 spec/plan 完成记录。

### 2.2 不做（严格边界）

- S7：客户端完整交互重做、后台表单/探针完整红中章节、conformance 新 slice、全量收口/文档完整章节。
- 不改普通 `xzdd/xlch/tdh/sx` 默认规则/牌堆/编码/换三张行为；不改红中默认配置（`exchangeable` 默认仍 `false`）；红中两变体种子/探针保持 `enabled=false`，不开启玩法。
- 不提交/不覆盖既有 `AGENTS.md`；不夹带无关重构；不修改 S2 oracle/性能阈值与夹具、不修改 S1 parser 依赖规则。
- 不实现 `exchangeable=true` 时的换牌方向/流程变化（仍为同一方向同时交换、固定 3 张）；不做红中换出后的额外 UI 展示/动画/计时器。

## 3. 决策表

| # | 决策 | 方案对比 | 结论 |
|---|---|---|---|
| D1 | 纯形状函数语义与位置 | A. 仅校验牌面与长度；**B. 校验长度+牌面+非红中同花色+红中允许性（allowRedDragon）** | 采用 B，放 `packages/protocol/src/mahjong/exchange.ts` 并从 mahjong/index 导出。理由：总设计 §4.3 明确 `exchangeable=false` 为「全数牌同花色」、`true` 为「非红中同花色+红中补任意花色、3 红亦可」，该规则同时适用于引擎、出站与客户端确认；「纯形状」仅排除手牌归属。函数以 `unknown` 入参做运行期安全判断，非法结构/风牌/发财/白板/红中（allow=false）均返回 false。 |
| D2 | 协议动作 `exchange` 校验 | A. protocol 调用纯函数 allow=true 并强校验同花色（会拒绝混合花色）；**B. 协议层仅校验 3 张且每张为四川数牌或红中，不校验同花色** | 采用 B：`validateClientMessage` 在 room 解析前运行、无 rules 上下文；同花色/配置/手牌归属全部由引擎 `validateExchangePick(hand, tiles, rules)` 权威校验。混合花色（含不同花色数牌、红中+不同花色数牌）在协议层通过，由引擎抛 `ProtocolError`。 |
| D3 | 出站 `exchangeResult.myPick` | — | `allowRedDragon = isHongzhongVariant(viewVariant) && hzExchangeableFlag(v.mahjongRules)`（helper 逐层 `isObj` 守卫 `rules.preset === 'chengdu_hz' && rules.hz.hongzhong.exchangeable === true`，缺字段/坏形状/错配 preset 按 false，不抛错——与引擎 `hzRulesOf`/客户端 `hzHongzhong` 双门控一致）；myPick 用 `isValidMahjongExchangePick(myPick, allowRedDragon)` 校验，长度错误保留原 `must have length 3` 文案；**非 hz 变体（含 tdh/sx）与 hz exchangeable!=true 一律 allow=false**。现状核对：旧 `validate.ts:690` 的 `assertTile(t, path)` 未传 mode，默认 `'sichuan'`，即旧实现对所有变体都要求「3 张同花色四川数牌、拒绝红中/字牌」；D3 对 allow=false 情况**与旧行为一致**（hz false 拒绝 3 红、tdh/sx 拒绝同花字牌为原行为延续），仅 hz exchangeable=true 新增红中/混红放行。补对应正反测试，并确认无外部依赖旧文案 `myPick must be same suit`。复用同一 `viewVariant` 给 `melds` 校验，避免重复计算。 |
| D4 | 引擎校验签名与规则来源 | A. rules 可选，缺省普通规则；**B. `validateExchangePick(hand, tiles, rules)` / `exchangeHands(..., rules)` 必填 rules** | 采用 B：编译期强制全部调用方显式传 rules，避免漏传导致红中规则失效。`allowRedDragon = hzRulesOf(rules)?.hongzhong?.exchangeable === true`（`hzRulesOf` 仅 `preset='chengdu_hz'` 且含 `hz` 时返回；普通/tdh/sx 规则恒 false；坏规则缺 `hongzhong` 按 false 不抛 TypeError）。先调用协议 `isValidMahjongExchangePick(pick, allowRedDragon)`；失败文案：allow=false 用 `换三张的 3 张必须同花色（仅数牌）`，allow=true 用 `换三张的牌型非法或非红中牌不同花色`（均含「同花色」锚点，或清晰区分非法牌型）；随后按 `tileType` 计数校验手牌归属（保持原错误文案）。**双门控边界**：`validateExchangePick` 只信任 rules；会话入口 `createMahjongSession`/`MahjongRuntime.create` 已强制 `assertMahjongRulesVariant(variant, rules)`，普通 variant 不可能带 `chengdu_hz` 规则；补 variant↔rules 错配负测锁定。`actions.ts` 仍用 `s.rules` 传入。 |
| D5 | 动作流/自动选牌 | — | `applyMahjongAction` 的 `exchange` 传 `s.rules`；`startExchange` 调 `exchangeHands(..., s.rules)`；`exchangeHands` 按 `s/r` 精确移除实体并转移 picks（含红中，保持总张数与红中守恒），`exchangeResult.picks` 深拷贝保留红中。`autoExchangePick` 不改签名/算法（`suitCounts` 已忽略红中、只筛 `s<=2`），锁定「不主动选红中、红中不影响自动换牌合法性」；合法 13 张手牌最多 4 红中 ⇒ ≥9 张数牌 ⇒ 必有一门 ≥3，故不存在「凑不出」；异常手牌维持原抛错而非回退红中（总设计 §4.2.1「理论上不会」口径，记入台账）；`timeoutMahjong`/`autoAction` 自动路径经 apply 校验恒通过。 |
| D6 | 客户端最小同步 | — | 复用现有 `hzHongzhong` computed（`variant` 为 hz + `preset='chengdu_hz'` + `hz` 存在，否则 null 不抛错）派生 `exchangeAllowRedDragon = hzHongzhong.value?.exchangeable === true`。`onTileClick` exchange 分支在 `!exchangeAllowRedDragon && isRedDragonTile(entry.tile)` 时直接返回（不选中、不 emit select、不触发 haptic），与 play 阶段 `isHzRedBlocked`（`discardable` 兜底）互不干扰；`exchangeReady = phase==='exchange' && isValidMahjongExchangePick(selectedTiles, exchangeAllowRedDragon)`。允许选中 3 张混合花色但 confirm 禁用；允许 3 红/红中+同花数牌确认。状态文案按门控切换（`选3张（红中可补花）` / `选同花3张`）；`MahjongDecisionTray` 增加可选 `exchangeAllowRedDragon?: boolean` 仅切换 exchange 副标题（默认 false 保持旧文案），不新增布局/视觉/计时器。 |
| D7 | 视图/记录/规则摘要 | — | `game-service/view.ts` 已按 `session.state==='lack'` 投影 `exchangeResult.myPick` 深拷贝，无需改生产代码；`buildMahjongRecord` 34 位编码与 `rules` 原样保留无需改。`rule-summary.ts` 已动态输出「可参与换三张/不可参与换三张」，无需改文案，仅补测试锁定。 |
| D8 | 文档/开闸 | — | `docs/games/mahjong.md`：148 摘要补 S6 已完成；219 现有剩余项 `S6–S7（exchangeable、客户端/后台/conformance）` 必须删去已完成 `exchangeable` 并改写为 `S7（客户端完整交互/后台完整章节/conformance 新 slice）完成前禁止开启`，另新增 S6 完成段落（含 `S6 已完成`、`exchangeable`、`isValidMahjongExchangePick`、`validateExchangePick`、`exchangeHands`、协议形状放宽语义）；236/246 及全部 `S6–S7` 改为 `S7 完成前禁止开启`。`doc-sync.test.ts` 四处旧 `toContain('S6–S7')`（217/230/241/250）改新门禁且加 `not.toContain('S6–S7')`；新增 S6 旧文不存在锚点（先 grep 确认当前不存在：`S6 已完成`、`isValidMahjongExchangePick`、`validateExchangePick`、`exchangeHands`、`协议层不再校验同花色`）。`admin/app.js`：966 注释与 969/983/989/995/1001/1019/1035/1049/1055/1061/1067/1085 等全部 `S6–S7`→`S7 完成前禁止开启`；971/1024/1037/1090 四条长「S2…S5 已实现」文案补 S6 `exchangeable`/红中换三张说明。`verify-admin-static.mjs` 1469 注释与 1473–1475 断言同步 `S7 完成前禁止开启` 且加 `!app.includes('S6–S7')`。**仅改现行运营文档，不改历史 `deviation-ledger.md:907`、S5 spec/plan 中的历史 `S6–S7` 记录**。默认种子 `enabled=false`/`exchangeable=false` 不变。 |
| D9 | 构建/边界 | — | 改 protocol/shared 后按 protocol build → shared build；game-service/user-service 读 dist；不修改 S2 oracle/性能阈值/夹具；不触碰 S7；工作区 `AGENTS.md` 不暂存；提交带双 attribution。 |

## 4. 实现设计

### 4.1 `packages/protocol/src/mahjong/exchange.ts`（新）

```ts
import { isRedDragon, isSichuanTile, isTile } from './tile';

/**
 * 换三张选牌纯形状校验（不校验手牌归属）：
 * - 恰好 3 张；
 * - 每张为合法四川数牌，或 allowRedDragon=true 时的精确红中 {s:4,r:1}；
 * - 非红中牌必须同花色；3 张全红中合法。
 */
export function isValidMahjongExchangePick(tiles: unknown, allowRedDragon: boolean): boolean {
  if (!Array.isArray(tiles) || tiles.length !== 3) return false;
  let suit: number | null = null;
  for (const tile of tiles) {
    if (isSichuanTile(tile)) {
      if (suit === null) suit = tile.s;
      else if (tile.s !== suit) return false;
    } else if (!(allowRedDragon && isTile(tile) && isRedDragon(tile))) {
      return false;
    }
  }
  return true;
}
```
- 注意去掉未使用的 `type Tile` import（`noUnusedLocals`）；实现后首个验证命令必须跑 `npm -C packages/protocol run build`。
- `isSichuanTile`/`isTile` 已做对象/整数/范围检查；`isRedDragon` 只在 `isTile` 收窄后调用。
- `packages/protocol/src/mahjong/index.ts` 增加 `export * from './exchange';`。
- 矩阵语义：allow=false 时 `[同花数牌]` true、`[混合花色数牌]` false、`[红中]` false、`[红中+数牌]` false；allow=true 时 `[同花数牌]` true、`[红中+同花数牌]` true、`[3 红]` true、`[混合花色数牌]` false、`[红中+不同花色数牌]` false、风/发/白/非法牌均 false。长度 ≠3 恒 false。

### 4.2 `packages/protocol/src/validate.ts`

- `assertClientMahjongAction` `case 'exchange'`：
```ts
assertTileArray(v.tiles, `${path}.tiles`, 'sichuan+redDragon');
if (v.tiles.length !== 3) throw new ProtocolError(`${path}.tiles must have exactly 3 tiles`);
// 不校验同花色：由引擎 validateExchangePick(hand, tiles, rules) 权威校验。
```
- `assertMahjongPlayerView` 在 `if (!isObj(v))` 与 `assertOptionalMahjongVariant(v.variant, ...)` 之后计算 `const viewVariant = isMahjongVariant(v.variant) ? v.variant : undefined;`（替代 melds 内局部同表达式；勿放在 `isObj` 之前以免 TS 编译失败/TypeError）。
- 新增模块内辅助函数（避免对未知字段链重复窄化失败）：
```ts
function hzExchangeableFlag(rules: unknown): boolean {
  if (!isObj(rules)) return false;
  if (rules.preset !== 'chengdu_hz') return false;
  const hz = rules.hz;
  if (!isObj(hz)) return false;
  const hongzhong = hz.hongzhong;
  if (!isObj(hongzhong)) return false;
  return hongzhong.exchangeable === true;
}
```
- `exchangeResult`：
```ts
const allowExchangeRedDragon =
  isHongzhongVariant(viewVariant ?? 'xzdd') && hzExchangeableFlag(v.mahjongRules);
// 在 er.direction 与 myPick.length 检查后：
if (!isValidMahjongExchangePick(er.myPick, allowExchangeRedDragon)) {
  throw new ProtocolError(
    allowExchangeRedDragon
      ? `${path}.exchangeResult.myPick must be 3 tiles of the same suit or red dragons`
      : `${path}.exchangeResult.myPick must be 3 Sichuan tiles of the same suit`,
  );
}
```
- 注意 `er.myPick` 长度错误文案保留原 `must have length 3`；`er.myPick` 非数组也走长度检查。`isHongzhongVariant` 零 import 叶子谓词，不会成环。`isValidMahjongExchangePick` 从 `./mahjong/exchange` import。

### 4.3 `packages/shared/src/mahjong/exchange.ts`

```ts
import {
  MAHJONG_SUITS, ProtocolError, isValidMahjongExchangePick, tileType,
  type MahjongSuit, type MahjongRulesConfig, type Tile,
} from '@fight-the-landlord/protocol';
import { hzRulesOf } from './wildcard';

export function validateExchangePick(
  hand: readonly Tile[],
  pick: readonly Tile[],
  rules: MahjongRulesConfig,
): void {
  if (!Array.isArray(pick) || pick.length !== 3) {
    throw new ProtocolError(`换三张必须恰好 3 张，收到 ${Array.isArray(pick) ? pick.length : typeof pick}`);
  }
  const allowRedDragon = hzRulesOf(rules)?.hongzhong?.exchangeable === true;
  if (!isValidMahjongExchangePick(pick, allowRedDragon)) {
    throw new ProtocolError(
      allowRedDragon ? '换三张的牌型非法或非红中牌不同花色' : '换三张的 3 张必须同花色（仅数牌）',
    );
  }
  // 手牌归属计数校验保持原实现（tileType 对红中=31）。
  ...
}
export function exchangeHands(
  hands: readonly Tile[][],
  picks: readonly Tile[][],
  direction: ExchangeDirection,
  rules: MahjongRulesConfig,
): Tile[][] {
  ...
  hands.forEach((hand, seat) => validateExchangePick(hand, picks[seat]!, rules));
  ...
}
```
- `autoExchangePick` 算法不变。
- `actions.ts`：`startExchange` 内 `exchangeHands(..., s.rules)`；`case 'exchange'` 内 `validateExchangePick(player.hand, action.tiles, s.rules)`。无其他 `validateExchangePick` 直接调用方（`timeoutMahjong`/`autoAction` 走 `applyMahjongAction`）。

### 4.4 `apps/client/src/components/table/mahjong/MahjongBoard.vue`

```ts
import { ..., isValidMahjongExchangePick } from '@fight-the-landlord/protocol';
/** S6：exchangeable=true 时换三张选牌允许红中补任意花色。 */
const exchangeAllowRedDragon = computed(() => hzHongzhong.value?.exchangeable === true);
```
- `onTileClick` 在 guard/play 拦截之后、`emit('select')` 之前：
```ts
if (phase.value === 'exchange' && entry && !exchangeAllowRedDragon.value && isRedDragonTile(entry.tile)) {
  lackBlockedHint.value = false;
  lastClickIndex.value = -1;
  return;
}
```
- `exchangeReady`：
```ts
const exchangeReady = computed(
  () =>
    phase.value === 'exchange' &&
    isValidMahjongExchangePick(selectedTiles.value, exchangeAllowRedDragon.value),
);
```
- `statusText` exchange 分支：`return amActive.value ? (exchangeAllowRedDragon.value ? '选3张（红中可补花）' : '选同花3张') : '等待换三张';`
- `MahjongDecisionTray.vue`：新增可选 prop `exchangeAllowRedDragon?: boolean`（默认 false）；exchange 副标题 `exchangeAllowRedDragon ? '选 3 张同花色牌（红中可补花色）' : '选 3 张同花色的牌'`；Board 模板传 `:exchange-allow-red-dragon="exchangeAllowRedDragon"`。
- 既有 `isHzRedBlocked`（`discardable=false`）保持只在 play 阶段生效；exchange 阶段新门控独立，二者互不干扰。

### 4.5 测试与文档

- 详见 §5 测试矩阵与 §8 涉及文件。
- 更新旧协议测试：`mahjong.test.ts` 中 `exchange` 混合花色旧断言改为「协议层通过」；新增/扩展形状非法拒绝。旧 `exchangeResult` 混合花色仍拒绝（除非 hz exchangeable=true）。
- 更新旧 shared 测试：`tiles.test.ts` 共 4 处调用补 rules（第 46/47/48 行 3 处 `validateExchangePick` + 第 58 行 `exchangeHands` 增第 4 参）；生产调用仅 `actions.ts:519,557` 两处。
- 更新旧客户端 S3 测试「换三张阶段不被红中兜底拦截」：扩展 `hzDiscardRules(discardable, exchangeable = false)` 并在该用例传 `exchangeable=true`（否则按 S6 新契约红中在 exchangeable=false 下不可选）；同时新增 S6 正反测试。
- 文档/admin/静态闸/台账/完成记录按 D8 收口。

## 5. 测试判据与矩阵

### 5.1 protocol（新增 `exchange-pick.test.ts` + 更新 `mahjong.test.ts`）
- `isValidMahjongExchangePick` 双参数矩阵：
  - allowRedDragon=false：3 张同花色数牌 true；混合花色数牌 false；红中 false；红中+数牌 false；3 红 false；风牌/发财/白板/`{s:9,r:1}`/null/非数组/长度 2/4 false；
  - allowRedDragon=true：同花数牌 true；红中+同花数牌 true（含 2 红+1 数、1 红+2 数）；3 红 true；混合花色数牌 false；红中+不同花色数牌 false；风/发/白/非法牌/长度≠3 false。
- 协议动作 `game.play` `exchange`：
  - 通过：3 同花数牌；3 张红中；红中+同花数牌；混合花色数牌（协议放行、不校验同花色）；混合花色+红中（协议放行）；
  - 拒绝（ProtocolError）：风牌、发财、白板、非法结构（`{s:9,r:1}`/非对象）、非 3 张（0/2/4）、`tiles` 非数组；保持 `validateClientMessage` 包装（旧 10001 语义由网关/服务映射，协议层抛 ProtocolError）。
  - 旧「混合花色 exchange 抛 /same suit/」断言更新为不抛；新契约由 shared 引擎测试断言 `ProtocolError`。
- 出站 `exchangeResult.myPick`（所有负例基于同一份已知合法 base view 仅替换 `myPick`/`mahjongRules`/`variant`，先断合法对照通过，负例断言 `ProtocolError` 且错误消息含 `exchangeResult.myPick`，避免夹具错误假绿）：
  - 正例：xzdd/xlch/tdh/sx/默认 variant 的 3 同花数牌通过；`xzdd_hz`/`xlch_hz` 且 `mahjongRules={preset:'chengdu_hz',hz:{...exchangeable:true}}` 时 3 红、红中+同花数牌、同花数牌通过；exchangeable=false 时同花数牌通过；
  - 负例：普通/tdh/sx 的混合花色/红中/风牌拒绝；**`xzdd`/`tdh`/`sx` 变体伪造 `{preset:'chengdu_hz',hz:{hongzhong:{exchangeable:true}}}` 仍拒绝红中**；hz exchangeable=false 的红中（含红中+同花数牌/3 红）拒绝、混合花色数牌拒绝；hz exchangeable=true 的混合花色数牌拒绝、红中+不同花色数牌拒绝、风牌拒绝；hz 变体 + `preset:'chengdu'`（错配）+ 伪造 hz exchangeable=true 拒绝红中；`exchangeResult.myPick` 长度 2/非数组仍拒绝；非 lack 阶段仍拒绝；`mahjongRules` 为 null/非对象/缺 `hz`/缺 `hongzhong`/`exchangeable` 非 bool 时 hz 视图按 false 不抛非 `ProtocolError`（同花数牌通过、红中被拒）。
- `hz-rules.test.ts` 补锁：`DEFAULT_HZ_RULES.hongzhong.exchangeable === false`；`parseHzRules({ hongzhong: { exchangeable: true } })` 仅改该项，其它默认保持（无依赖冲突）；`parseMahjongRules({ preset:'chengdu_hz', hz:{ hongzhong:{ exchangeable:true } } })` 通过且 `exchangeThreeEnabled` 默认保持。
- `rule-summary.test.ts` 补锁：hz summary 含 `可参与换三张`（exchangeable=true）与 `不可参与换三张`（默认 false），compact 仍含 `换三张` 口径未回归。

### 5.2 shared（新增 `hz-s6-exchange.test.ts` + 更新 `tiles.test.ts`）
- `validateExchangePick(hand, tiles, rules)` 矩阵（复用 H 解析器/`hzRules` 构造）：
  - 普通 `DEFAULT_CHENGDU_RULES`：3 同花数牌通过；混合花色数牌抛 `ProtocolError`（/同花色/）；红中/3 红/红中+数牌拒绝（/同花色/）；不在手牌拒绝（/不在手牌/）；张数不足/超出拒绝；风牌拒绝；
  - hz `exchangeable=true`：3 同花数牌通过；红中+同花数牌通过（2 红+1 数 / 1 红+2 数）；3 红通过（手牌含 3 红）；混合花色数牌拒绝（/同花色/）；红中+不同花色数牌拒绝；红中不在手牌/红中张数不足拒绝（/不在手牌/）；风牌/发财/白板拒绝；`exchangeable=false`（默认 hz）仍拒绝红中/3 红/红中+数牌，同花数牌通过；`DEFAULT_CHENGDU_HZ_RULES` 默认 false 锁定；
  - 双门控：`hzRulesOf` 仅 chengdu_hz；普通规则 + 伪造 hz 字段（`preset:'chengdu'`）仍不允许红中；`createMahjongSession({variant:'xzdd', rules: hzRules({hongzhong:{exchangeable:true}})})` 抛 `ProtocolError`（variant↔rules 错配不可进入对局）；`validateExchangePick` 自身按 rules 信任（直接调用 helper 语义）。
- `exchangeHands(hands, picks, direction, rules)`：
  - 普通玩法既有行为不变（传 `DEFAULT_CHENGDU_RULES`），实体转移/目标映射正确；
  - hz `exchangeable=true`：picks 含红中/3 红时成功，输出每家 13 张、红中总数守恒、入参不被修改、收到的红中来自上游座位；含非法混合花色 picks 抛 `ProtocolError`；hz `exchangeable=false` 含红 picks 抛错。
- 动作流：
  - hz `exchangeable=true` 建局（用测试内 `hzTestWall()` 构造 112 张确定性牌墙：前 4×13 = 手牌，seat0 含 3 红+10 数牌、seat1 含同花 3 数牌、seat2 含同花 3 数牌、seat3 含 1 红+同花 2 数牌，共 4 红，余 60 数牌入墙；**不要直接传 `createMahjongDeck(rules)`——其 4 红位于索引 108–111，发牌后四家手牌均无红中**）→ state exchange；四座依次 apply（seat0 3 红、seat1 同花数牌、seat2 同花数牌、seat3 红+同花数牌）→ 最后一家后 state=lack；`exchangeResult.picks[0]` 为 3 红、`picks[3]` 含红中；seat1 手牌含来自 seat0 的 3 红；四家手牌各 13、总张数 52、红中总数守恒；`exchangeResult` 深拷贝（修改 picks 不影响玩家手牌）；`session.initialHands` 含红中、60 牌墙；随后定缺→play 流程正常；`timeoutMahjong` 自动换牌在 hz exchangeable=true 下走数牌同花色、不选红中；
  - hz `exchangeable=false`：伪造 3 红/红中+数牌 exchange 抛 `ProtocolError` 且状态/exchangePick 不变；同花数牌成功；tdh/sx 规则（`DEFAULT_TUIDAOHU_RULES`/`DEFAULT_SHANXI_RULES`）红中拒绝；hz `exchangeable=true` 下伪造混合花色 exchange 抛 `ProtocolError` 且 state/exchangePick 不变；
  - 普通 xzdd/xlch：同花数牌原有 exchange→lack→play 流程不回归；伪造红中/混合花色 exchange 抛错；
  - `autoExchangePick`：含 4 红手牌（如 4 红 + 3/3/3 数牌）选张为纯数牌同花 3 张、不含红中；对 `exchangeable=false/true` 校验均通过；手牌红中不影响选择结果；`autoAction`/`timeoutMahjong` 产出的 exchange 合法。
- 回归：`tiles.test.ts` 两参调用更新后旧断言全绿；`hz-s1`~`hz-s5`、`hz-oracle`/`hz-compact-equivalence`/`hz-performance`、tdh/sx 全量不回归。

### 5.3 game-service（新增 `mahjong-hz-s6-view.test.ts`）
- 用真实动作流（复用 `runtime.create` + `runtime.applyAction`，`testTiles` 用测试内同款 `hzTestWall()` 112 张确定性牌墙，前 52 张为含 4 红的手牌；禁止裸 `createMahjongDeck(rules)`）在 hz `exchangeable=true` 下完成含 3 红/混红 picks 的交换，进入 lack：
  - 各座 `buildMahjongView(session, seat).exchangeResult.myPick` 等于本人 picks（含红中），是拷贝而非引用；`view.hand` 张数/cardCounts 一致；`validateOutbound`（hz view，rules 含 hz exchangeable=true）通过；
  - `buildMahjongRecord(session)` 保留 `variant:'xzdd_hz'`、34 位 `hand`/`finalHand`（含红中编码 char 31）且 JSON 不含 `exchangeResult`/`myPick`；
  - hz `exchangeable=false` 下伪造含红 `exchangeResult` 的视图 `validateOutbound` 抛 `ProtocolError`；普通 `xzdd`/`tdh` view 含红 `exchangeResult` 抛错；hz true 但混合花色/风牌 `myPick` 抛错；
  - 普通 `xzdd` 完整 exchange 视图/记录回归；机器人 `buildRobotInput` 仍不带 `exchangeResult`。
- 缓存/既有 S1–S5 视图测试不回归。

### 5.4 client（`mahjong-board.test.ts` 等）
- hz `xzdd_hz` + `exchangeable=true` exchange 阶段：
  - 手牌含 3 红：点击 3 张红中均可选中、confirm 可用、emit `{type:'exchange',tiles:[红,红,红]}`（带 windowId）；
  - 手牌含 2 万+2 筒+红：选万1/万2/中（同花数牌+红）confirm 可用并 emit；
  - 选混合不同花色数牌（如 万1、筒1、条1）3 张：已选 3/3 但 confirm disabled、点击不 emit；
  - 状态文案 `选3张（红中可补花）`；`discardable=false + exchangeable=true` 时 exchange 阶段红中仍可点（S3 兜底门控仅 play，更新既有测试夹具）。
- hz `xzdd_hz` + `exchangeable=false`（默认）exchange 阶段：
  - 手牌含红中：点击红中不选中、不 emit select；选同花数牌 3 张可确认；红中+2 同花数牌无法确认；状态文案 `选同花3张`。
- hz 变体但旧视图缺 `hz`/`hongzhong` 或 preset 非 `chengdu_hz`：exchange 阶段按 `exchangeable=false` 行为，不抛错，同花数牌可确认、红中被拦；
- 普通 `xzdd`/`xlch`：原有同花 3 张确认 emit 测试保持；混合花色不可确认；无红中门控回归；
- `mahjong-decision-tray.test.ts`：默认/`exchangeAllowRedDragon=false` 副标题保持 `选 3 张同花色的牌`；true 显示红中可补花色文案；Board 透传 prop 断言；
- 既有 Board 全部 exchange/lack/S1–S5 测试通过。

### 5.5 回归/验证命令
- 严格构建顺序：`npm -C packages/protocol run build && npm -C packages/protocol test` → `npm -C packages/shared run build && npm -C packages/shared test && npm -C packages/shared run lint` → `npm -C packages/game-service test && npm -C packages/game-service run lint` → user-service record tests + lint → room-service `record-mahjong` → api-gateway `proxy.gateway` → `apps/client test` + lint（既有 app-endpoint `.mjs` SyntaxError 环境失败区分）→ `node scripts/verify-admin-static.mjs` + config-tabs/mahjong-rules/hz-rules 探针 → doc-sync（含在 shared test）。
- 确认 `AGENTS.md` 未暂存；红中种子/探针/默认配置仍 `enabled=false`；S2 oracle/性能阈值未改。

## 6. 错误处理与边界

| 场景 | 处理 |
|---|---|
| 协议动作 `exchange` 含风牌/发财/白板/非法结构/非 3 张 | 协议层 `ProtocolError`（网关映射 10001，原契约保持） |
| 协议动作 `exchange` 混合花色（数牌或红中+不同花色数牌） | 协议层形状通过（D2），引擎 `validateExchangePick` 按规则抛 `ProtocolError`（exchangeable=false/true 均拒绝混花数牌） |
| `exchangeable=false`（普通/tdh/sx/hz 默认）pick 含红中 | 协议动作形状通过、出站/引擎/客户端按 allow=false 拒绝；引擎 `ProtocolError`（文案含「同花色」） |
| `exchangeable=true` 3 张全红中 | 协议/出站/引擎/客户端均允许；引擎要求手牌确有 3 张红中，否则 `不在手牌` |
| `exchangeable=true` 红中+同花色数牌 | 允许；非红中同花色；手牌归属逐牌型计数校验 |
| `exchangeable=true` 红中+不同花色数牌 / 混合花色数牌 | 协议动作形状通过、引擎/出站/客户端拒绝（引擎「牌型非法或非红中牌不同花色」/出站文案/confirm 禁用） |
| 手牌归属不足/重复张数超手牌 | 引擎原有 `换三张的牌不在手牌中（牌型 X 需要 N 张）`；不修改任何状态 |
| 红中换出/换入 | `exchangeHands` 按 `s/r` 精确实体转移；`exchangeResult.picks` 深拷贝保留红中；牌堆/牌墙总数、红中总数守恒；记录 34 位编码 |
| 自动选牌/超时 | `autoExchangePick` 只从 `s<=2` 数牌选张数最少且 ≥3 花色，不选红中；对 allow=true/false 均合法；`exchangeable=true` 不改变自动选牌 |
| 协议出站旧视图缺 `hz`/`hongzhong` 或损坏 | 逐层 `isObj` 守卫按 allow=false 处理，不抛非 ProtocolError；红中 myPick 被拒，普通同花数牌仍放行 |
| 客户端旧视图缺 `hz` | `hzHongzhong` 返回 null → `exchangeAllowRedDragon=false`；不抛错，按旧同花色行为，红中点击被拦（若手牌异常含红中） |
| 客户端 exchange 与 S3 兜底 | `isHzRedBlocked` 仅 play 阶段；exchange 阶段只受 `exchangeAllowRedDragon` 门控；`exchangeable=true + discardable=false` 红中在 exchange 可选 |
| 普通变体零回归 | 默认 `xzdd/xlch/tdh/sx` 规则无 hz → allow=false，行为与原同花色一致；`autoExchangePick`/`exchangeHands` 无红中场景逐字不变 |
| 配置解析/暗上线 | 红中默认 `exchangeable=false`、`enabled=false`；`exchangeable=true` 不引入 parser 依赖或默认值变化；不开启玩法 |
| 后台/文档 | 仅开闸提示改 `S7 完成前禁止开启` 并补 S6 完成说明；表单字段/默认值/种子不变 |

## 7. 风险

1. **协议层放宽的安全面**：`exchange` 不再协议层校验同花色，必须确保引擎所有入口（`applyMahjongAction` exchange、`exchangeHands`）都使用 rules-aware 校验；否则会出现伪造混合花色换牌。通过必填 rules 签名 + 测试锁定堵住。`exchangeHands` 的校验仅用于直接调用/测试；生产 `startExchange` 也会再次校验 picks，双保险。
2. **旧测试契约冲突**：协议 `mahjong.test.ts` 旧「混合花色协议层拒绝」与客户端 S3「exchange 阶段红中可选（默认 exchangeable=false）」在新契约下语义变化；必须明确更新夹具/标题/断言，避免假绿或误解 S3 回归。spec/plan/台账记录。
3. **出站规则读取安全**：`v.mahjongRules` 形状不可信，直接属性访问可能抛 TypeError 或错误放行；用 `isObj` 逐层守卫 + hz variant 双门控；非 hz 即使伪造 hz 字段也拒绝红中。
4. **客户端门控双条件**：`hzHongzhong` 已要求 hz variant + preset chengdu_hz + hz 对象；旧视图/坏形状按 false 不抛。`exchangeReady` 仅用纯函数 + allow，避免选牌中配置切换后仍可确认（计算属性响应式重算）。
5. **文档/admin 全量替换遗漏**：`S6–S7` 分散在 docs（148/219/236/246）、admin 多处、verify-admin-static、doc-sync 四处；需全部同步并加负断言，同时保留 S5 历史锚点与种子 `enabled=false`。
6. **视图/记录无遗漏**：`exchangeResult.myPick` 深拷贝与 34 位记录已存在，需真实 hz 动作流测试证明红中保留与出站通过；不要为 S6 改动无关 record/view 生产逻辑。

## 8. 涉及文件

- protocol：新增 `packages/protocol/src/mahjong/exchange.ts`、`packages/protocol/src/mahjong/exchange-pick.test.ts`；改 `packages/protocol/src/mahjong/index.ts`、`packages/protocol/src/validate.ts`、`packages/protocol/src/mahjong/mahjong.test.ts`、`packages/protocol/src/mahjong/hz-rules.test.ts`、`packages/protocol/src/mahjong/rule-summary.test.ts`
- shared：改 `packages/shared/src/mahjong/exchange.ts`、`packages/shared/src/mahjong/actions.ts`、`packages/shared/src/mahjong/tiles.test.ts`；新增 `packages/shared/src/mahjong/hz-s6-exchange.test.ts`；改 `packages/shared/src/mahjong/doc-sync.test.ts`
- game-service：新增 `packages/game-service/test/mahjong-hz-s6-view.test.ts`（预计无生产代码改动）
- client：改 `apps/client/src/components/table/mahjong/MahjongBoard.vue`、`apps/client/src/components/table/mahjong/MahjongDecisionTray.vue`、`apps/client/test/mahjong-board.test.ts`、`apps/client/test/mahjong-decision-tray.test.ts`
- 文档/一致性：`docs/games/mahjong.md`、`admin/app.js`、`scripts/verify-admin-static.mjs`、`docs/superpowers/plans/deviation-ledger.md`、本 spec、S6 plan、完成记录
- 不改：红中种子/迁移/默认配置（`enabled=false`、`exchangeable=false`）、S2 oracle/性能夹具与阈值、conformance 新 slice、后台表单结构、`AGENTS.md`

## 9. 审查记录

### 9.1 设计对抗审查 v1（独立 reviewer，2026-12-20）

结论：核心方案与总设计 §4.3 / D11 / §4.2.1 一致，无阻断；4 高 + 5 低已并入 v2：

| 级别 | 编号 | 发现 | 处置 |
|---|---|---|---|
| 高 | H1 | §4.1 代码片段 import 未使用 `type Tile`，`noUnusedLocals` 下编译失败 | §4.1 删除该 import，并把 `npm -C packages/protocol run build` 列为实现首个验证门 |
| 高 | H2 | `tiles.test.ts` 旧两参调用实际 4 处（3 处 validate + 1 处 exchangeHands），spec 写三处会漏改编译失败 | §2.1/§4.5/§5.2 明确 4 处逐行（46/47/48 + 58），生产调用仅 `actions.ts:519,557` |
| 高 | H3 | 出站旧契约表述需核对：旧 `assertTile` 对变体/红中限制是否一致 | 核对 `validate.ts:690` 旧调用未传 mode（默认 `'sichuan'`）：原行为即全变体同花四川数牌、拒绝红中/字牌；D3 明确 allow=false 与旧行为一致、仅 hz exchangeable=true 放行红中，并补 tdh/sx 字牌、hz false 3 红反例与文案检查 |
| 高 | H4 | 文档/admin 闸门锚点未列全；219 行须删已完成 exchangeable；历史文档不可误改 | D8 逐行列出 docs 148/219/236/246、admin 966/969/971/…/1090、verify 1469/1473–1475、doc-sync 217/230/241/250 与新增锚点；明确不改历史 spec/plan/ledger:907 |
| 低 | L1 | 引擎 `validateExchangePick` 只信任 rules，双门控依赖会话入口 | D4 明确 `createMahjongSession`/runtime 强制 `assertMahjongRulesVariant` 不变式，补 variant↔rules 错配负测 |
| 低 | L2 | `autoExchangePick` 未回退红中与总设计「理论上不会」措辞 | D5 注明 13 张至多 4 红 ⇒ ≥9 数牌必有一门 ≥3，异常手牌维持抛错不回退红中并记台账 |
| 低 | L3 | 非法牌与混花色共用「同花色」文案可能误导 | D4 区分 allow=true 非法牌型/混花色文案；确认无外部精确文案契约（旧动作测试同步更新） |
| 低 | L4 | 客户端 S3 夹具改法未写；缺伪造混合花色动作流测试 | §4.5 扩展 `hzDiscardRules(discardable, exchangeable=false)` 并在 S3 用例传 true；§5.2 新增伪造混合花色 action 拒绝且 state/exchangePick 不变用例 |
| 低 | L5 | 协议旧契约仅 `mahjong.test.ts:106-108`；hz-rules 已有 exchangeable 往返 | §4.5/§5.1 明确只需更新该处 `/same suit/` 断言；hz-rules 复用现有构造补默认/单项合并断言 |

### 9.2 计划对抗审查 v1（独立 reviewer，2026-12-20）

结论：无阻断；2 高 + 4 低已并入 plan/spec v3：

| 级别 | 编号 | 发现 | 处置 |
|---|---|---|---|
| 高 | H1 | `createMahjongDeck(rules)` 4 红在索引 108–111，发牌后手牌无红中；Task3 直接用无法完成 3 红/混红场景或 `initialHands` 口径失真 | §5.2/§5.3 与 plan Task2/3 明确使用测试内 `hzTestWall()` 112 张确定性牌墙（前 4×13 手牌含 4 红排布，余 60 数牌入墙），禁止裸用 `createMahjongDeck(rules)` |
| 高 | H2 | 出站负例仅 `toThrow(ProtocolError)` 可能因夹具错误假绿，且缺非 hz 伪造 hz 字段/坏规则形状用例 | §5.1 明确同 base view 对照、负例断言错误含 `exchangeResult.myPick`，补普通/tdh/sx 伪造 hz 规则、hz 错配 preset、nil/坏规则结构负例 |
| 低 | L1 | `viewVariant` 若放在 `isObj(v)` 前会 TS 编译失败/TypeError | §4.2 明确放在 `isObj(v)` 与 `assertOptionalMahjongVariant` 之后 |
| 低 | L2 | 缺 tdh/sx 规则红中拒测；回归脚本缺 performance；验证范围说明；236 行机械替换会重复「前禁止开启」；stale 注释 | §5.2/plan Task2 补 `DEFAULT_TUIDAOHU_RULES`/`DEFAULT_SHANXI_RULES` 红中拒测；Task2/5 注明 performance 单独跑；plan 注明配置/迁移/conformance 未改沿用用户验证清单；D8/plan Task5 明确 236 行整句改写；Task1/2/5 顺手更新 `exchange.ts:1`/`session.ts:37`/`validate.ts:671`/`mahjong.md:18` 过时注释 |
| 低 | L3 | 出站 `hzExchangeableFlag` 未要求 preset='chengdu_hz'，与引擎/客户端双门控不一致 | §4.2 helper 增加 `rules.preset === 'chengdu_hz'`；§5.1 补错配 preset 负例 |
| 低 | L4 | 客户端 3 张红中同名，`labelOf` 只取首张会反复 toggle | plan Task4 明确按 `handAll(w).filter(aria-label==='中')[i]` 分别点击；可选补选中后规则切换 confirm 失效断言 |

### 9.3 代码审查（独立 reviewer，2026-12-20，`c015ed2..e6cde7a`，修复 `c79577b`）

结论：无 Critical / Important；4 项 Minor（2 项已修复+补测，2 项文档/登记）：

| 级别 | 编号 | 发现 | 处置 |
|---|---|---|---|
| 次要 | M1 | exchange 阶段红中早退未区分已选中：规则从 true 切 false 后已选红中无法点击取消 | Board 早退条件加 `!selected.value.includes(index)`；客户端测试补取消红中后重新组同花 3 张可确认 |
| 次要 | M2 | shared `hzRulesOf(rules)?.hongzhong.exchangeable` 在 hz 缺 hongzhong 时抛 TypeError，与协议/客户端容错不一致 | 改 `?.hongzhong?.exchangeable === true`；shared 测试补坏 hz（缺 hongzhong）按 false 不抛 |
| 次要 | M3 | shared 动作流仅覆盖 xzdd/xzdd_hz，未单列 xlch/xlch_hz | 登记为低风险：交换路径与变体无关，协议出站与客户端测试已覆盖两 hz 变体，全量测试回归 xlch/xlch_hz |
| 次要 | M4 | plan Spec 版本仍写 v2；spec §4.3 失败文案与实现/D4 不一致；完成记录未写 | 本完成记录同步 plan v3、spec §4.3 文案与完成记录 |

### 9.4 完成记录（2026-12-20）

- 提交/验证/边界见 S6 plan 完成记录；基线 `c015ed2`（S5）。红中两变体种子/默认配置保持 `enabled=false`、`exchangeable=false`；未实现 S7；未提交 `AGENTS.md`。
