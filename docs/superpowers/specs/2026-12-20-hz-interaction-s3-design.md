# 红中麻将 S3：红中/癞子交互（弃牌兜底、弃牌响应、抢杠/杠上炮、听牌门控、托管/机器人、客户端 drawOnly 最小同步）设计

- 日期：2026-12-20
- 状态：v2（已按 v1 设计对抗审查的 B1/H1–H8/L1–L8 修订）
- 上游总设计：`docs/superpowers/specs/2026-12-19-chengdu-hongzhong-exchange-design.md`（v4，重点 §4.2.1、§4.2.4、§6.4、§6.6、§10 S3 行、§11.2、§12）
- 上游已完成：S1（变体/配置骨架）、S2（`docs/superpowers/specs/2026-12-20-hz-engine-s2-design.md`，引擎/听牌/结算/视图缓存/oracle/性能）；基线 `b695588`
- 流程依据：`docs/dev-process.md`

## 1. 背景与目标

S2 已交付红中癞子分解、番型/计分、听牌/结算、`checkHu` 红中总闸、默认红中弃牌碰杠/暗杠补杠门控、视图听牌缓存。S3 按总设计 §10 交付**红中/癞子交互**：

1. `hz.hongzhong.discardable=false` 的服务端权威兜底与自动决策（`autoAction`/超时/托管/机器人）以及客户端 drawOnly 最小同步；覆盖 `xlch_hz` 已胡摸一打一摸红中；保证 `asWinningTile=false`/高 `minFanToHu`/4 副露仅红中/双红中无死锁。
2. `hz.hongzhong.discardHuable` 红中弃牌响应：默认全关时红中弃牌不开 claim 窗口、不写 `passedHu`、不挂 `gangShootSeq`；`discardHuable=true` 时正常开窗口、胡候选走 `checkHu`、杠后补牌红中弃牌照常挂 `gangShootSeq`、过水写 `passedHu(tileType=31)`、超时/最后四张强胡同口径。
3. 抢红中杠总闸验证（仅补测试/必要修复；红中字牌补杠构造归 S5）与杠后补红中打出被胡的 `gangShootSeq`/转移/退回测试。
4. `asWinningTile` / `tingIncludesRedDragon` 全端口审计与补测（ting/settle/view/claims/actions/auto/robot）；四端口同源。
5. 结算与查叫/花猪/退税组合测试（红中弃牌点炮/杠上炮/抢杠/过水/荒庄退杠）与零和。
6. 默认门控与视图一致性（`claimsForMe` 与 `canPeng`/`canGang`/`checkHu`/补杠候选一致；红中弃牌无碰/杠候选；红中暗杠按钮不出现；缓存 version 契约不破坏）。

## 2. 范围

### 2.1 做

- `packages/shared/src/mahjong/lack.ts`：新增唯一真源 `canDiscardWithRules(hand, lack, tile, ctx)`（含 `DiscardRulesContext`），实现 `discardable=true/false` 兜底与 `xlch_hz` 已胡摸一打一红中规则；保留旧 `canDiscard` 不变。
- `packages/shared/src/mahjong/actions.ts`：
  - `discard` 动作改用 `canDiscardWithRules`（双门控 `sessionHzRules`）；保留既有错误文案顺序与非红中行为。
  - `autoAction` 出牌分支统一按 `canDiscardWithRules` 过滤合法牌（`xlch` 已胡分支与普通 play 分支同规则）；非 hz 结果逐字不变。
  - 审计 `timeoutMahjong`/claims 窗口/抢杠/杠上炮/过水，必要时最小修复（预期主要为补测试）。
- `apps/client/src/components/table/mahjong/MahjongBoard.vue`（仅 S3 必要最小同步）：
  - hz 规则读取（`variant` 双门控 + `mahjongRules.hz.hongzhong` 可选守卫）；
  - `drawOnly` 在 `xlch_hz` 已胡摸到红中且 `discardable=false` 时不解锁为只能打刚摸牌，而允许选任意非红中牌/仅红中兜底；
  - 选牌/提交时拦截 `discardable=false` 且手中仍有非红中牌时的红中（正常 play 与已胡摸红中场景统一）；不改变换三张阶段选择、不新增视觉/计时器。
- 测试：
  - `packages/shared/src/mahjong/hz-s3-discard.test.ts`（弃牌兜底矩阵、动作、自动决策/超时/机器人驱动、`discardHuable` 窗口/过水/杠上炮、抢红中杠、`asWinningTile` 无死锁）。
  - `packages/shared/src/mahjong/hz-s3-settle.test.ts`（红中点炮/杠上炮/抢杠/过水/花猪/查叫/退税组合与零和）。
  - `packages/game-service/test/mahjong-hz-s3-view.test.ts`（`claimsForMe` 与门控一致、红中窗口候选、`tingIncludesRedDragon`/`asWinningTile` 视图端口、缓存 version 契约）。
  - `apps/client/test/mahjong-board.test.ts`（drawOnly/红中兜底最小同步）。
- 文档：`docs/games/mahjong.md` §8 红中章节补 S3 已实现语义与开闸提示（改为 S4–S7 前禁止开启，种子仍 `enabled=false`）、`doc-sync.test.ts` 锚点、`deviation-ledger.md`、本 spec/S3 plan 完成记录。

### 2.2 不做（后续切片，严格边界）

- S4：`useInClaims` 碰/杠构造、天然优先消耗、`effectiveType/wildcardCount` 值域校验、`addedGang` effectiveType 匹配、记录 schema、客户端副露展示。
- S5：`meldable`/`discardMeldable=true` 的红中字牌副露/暗杠/补杠/杠分/番型完整语义及 `claimsForMe` 对应按钮；S3 只测试默认/门控层不误开窗口/候选，以及 `meldable=true` 时抢红中杠沿用现有基本 `addedGang` 路径的验证。
- S6：`exchangeable=true` 协议形状/引擎校验/出站/客户端选牌/自动选牌；本片 `exchange` 契约零变化（客户端换三张选牌不因红中兜底拦截）。
- S7：客户端完整交互（视觉样式/完整禁用态/提示）、后台/探针/完整红中章节、conformance 新 slice、全量收口。
- 不改协议类型/校验/配置默认；不开启任何红中种子开关；不改普通 `xzdd/xlch/tdh/sx` 默认行为。

## 3. 决策表

| # | 决策 | 方案对比 | 结论 |
|---|---|---|---|
| D1 | 弃牌合法性唯一真源落点 | A. 直接在 `actions.ts` 内联；**B. `lack.ts` 新增 `canDiscardWithRules(hand, lack, tile, ctx)`**；C. 放进 protocol 供客户端复用 | 采用 B：`lack.ts` 已有 `canDiscard`/`hasLackTiles`，本次新增 hz 上下文参数；双门控由调用方 `sessionHzRules` 保证（`variant` 为 hz 且 `hzRulesOf(rules)` 非空）。`isRedDragon` 取 protocol 精确 `{s:4,r:1}`。旧 `canDiscard` 签名/行为不变。客户端不依赖 shared，按镜像谓词做展示性最小同步（服务端权威）。 |
| D2 | `canDiscardWithRules` 语义 | — | ① 牌不在手牌 ⇒ false；② `xlchHued=true`（`xlch/xlch_hz` 已胡摸一打一）：缺 `drawnTile` ⇒ false；设 `relax = hz 非空 && !hz.hongzhong.discardable && drawnTile 为红中`。若 `relax`：先守缺门（`hasLackTiles` ⇒ 仅 `tile.s===lack`），否则红中仅当手中无任何非红中牌时合法、非红中合法；若非 `relax`：必须 `tile` 等于 `drawnTile`，且仍守缺门（`hasLackTiles` ⇒ 仅 `tile.s===lack`），与旧动作「精确检查先于 canDiscard」等价。③ 非已胡：有缺门牌（红中 `s=4` 永不等于 `lack`）⇒ 仅 `tile.s===lack`；④ 普通 play 且 `hz` 非空、红中、`!discardable`：仅当手中无任何非红中牌时合法（兜底）；⑤ 其余合法。`discardable=true` 红中受缺门约束正常可打。 |
| D3 | `discard` 动作错误处理与兼容 | — | 保留旧顺序：`xlch` 已胡且非 `relax` 时先走原「只能打出刚摸的牌」精确匹配检查；其后 `canDiscardWithRules` 失败时按 `hasLackTiles` → `必须先打完缺门牌`、牌不在手牌 → `牌不在手牌中`、hz 红中被禁 → `红中不可打出`、否则保留原文案（如已胡缺门场景）。普通变体/非红中路径错误文案与行为零回归。 |
| D4 | `autoAction` 统一规则 | A. 保留分支特判；**B. 已胡 `xlch` 与普通 play 分支都用同一排序（缺门优先 → `r` 升序 → `s` 升序）后 `find(canDiscardWithRules)`** | 采用 B，且 `autoAction` 同样经 `sessionHzRules(session)` 双门控、`drawn = lastDraw?.seat===seat ? lastDraw.tile : null`。已胡 `xlch`：缺 `lastDraw` 仍抛既有错误；`find` 无解时抛与 `discard` 一致的错误（有缺门牌 → `必须先打完缺门牌`，否则 `血流成河已胡后只能打出刚摸的牌`），**不产出会被动作拒绝的弃牌**（已胡+手含缺门+摸非缺门时 auto 与动作同错）。正常场景排序后过滤合法牌，天然满足「优先非红中，无则红中兜底」。非 hz 场景合法集合与旧行为一致。`timeoutMahjong`/game-service 托管与机器人（`runtime.autoAction`→shared `autoAction`）自动同规则，不改调用链。 |
| D5 | 红中弃牌响应 | — | 复用既有 `checkHu` 红中总闸（自摸 `asWinningTile`；点炮 `asWinningTile && discardHuable`；抢杠 `asWinningTile`）与 `canPeng`/`canGangFromDiscard`（`discardMeldable` 门控）。`discardHuable=false && discardMeldable=false` 时候选为空 ⇒ 不开窗口、不写 `passedHu`、不挂 `gangShootSeq`，直接下家摸牌；`discardHuable=true` 时开窗口，杠后补牌红中弃牌仍挂 `gangShootSeq`，胡候选/超时/最后四张强胡/过水（`tileType(RED)=31`）与普通牌一致。若测试发现偏差做最小修复。 |
| D6 | 抢红中杠 / 杠上炮 | — | 不构造红中字牌副露（S5）；测试用 `meldable=true` + 手工三红中碰副露走现有 `addedGang` 路径：`asWinningTile=true` 且（`discardHuable=false` 默认）可抢杠，杠不成立且无杠事件；`asWinningTile=false` 无抢杠窗口、补杠立即成立并补牌。杠后补红中打出被胡在 `discardHuable=true` 下按现有 `gangShootSeq` → `applyGangShoot` 生成转移/退回；`discardHuable=false` 不产生窗口/事件。 |
| D7 | `asWinningTile` / `tingIncludesRedDragon` 审计 | — | 逐端口确认：`ting.ts` 候选门控、`settle.ts` 查叫/退税走 `tingResult`、`view.ts` `tingSeats/tingTiles` 走缓存 `tingResult`、`claimsForMe/autoAction/timeoutMahjong/checkHu` 走同一 `checkHu`；无偏差则仅补测试。本片承诺：`asWinningTile=false` 时自摸/点炮/抢杠红中均禁、听牌不列红中、无死锁；`tingIncludesRedDragon=false` 时提示/`tingSeats`/查叫/退税统一按未听，实际对局红中胡仍按 `asWinningTile`（文档既有约定）。 |
| D8 | 客户端 drawOnly 最小同步 | A. 复用 shared（客户端禁依赖 shared）；**B. `MahjongBoard.vue` 内新增展示性谓词**；C. 完整 S7 UX | 采用 B：`hzHongzhong = isHongzhongVariant(variant) ? view.mahjongRules?.hz?.hongzhong ?? null : null`；`hzRedFallbackRelax = hz && hz.discardable===false && huedXlch && lastDrawTile 为红中`；`drawOnly` 在 relax 时为 false（不再锁死为刚摸牌、不置 `draw-muted`；`--last-draw` 金边仍按 `lastDrawIndex` 显示）；点击/提交在 `play` 阶段拦截 `hz.discardable===false && tile 为红中 && 手牌存在非红中牌`（正常 play 与 relax 同谓词）；缺门守卫仍先执行（红中非缺门自然被缺门守卫拦截并显示原提示）。换三张阶段不拦截。不新增视觉类/提示/计时器/协议字段。 |
| D9 | 文档与开闸提示 | — | `docs/games/mahjong.md` §8 红中段补 S3 完成语义（`discardable` 兜底/`discardHuable` 窗口/杠上炮/抢杠/`asWinningTile`/`tingIncludesRedDragon` 四端口）；§8 全部 `S3–S7` 文案一次性更新为「S4–S7 完成前禁止开启（种子仍 `enabled=false`）」；`doc-sync.test.ts` S2 锚点改为断言含 `S4–S7` 且不含 `S3–S7`，新增 S3 唯一语义锚点（旧文没有的词）。`admin/app.js` 开闸提示与 `scripts/verify-admin-static.mjs` 断言同步为 `S4–S7 完成前禁止开启`（禁止残留 `S3–S7`），保持运营门禁一致；不改后台表单结构/字段。 |
| D10 | 协议/记录/配置边界 | — | 零协议/配置/记录改动；不新增导出到 protocol；shared 仅在 `lack.ts` 增导出（经 `packages/shared/src/index.ts` 的 `export * from './mahjong/lack'` 自动出站）。`buildMahjongRecord`/`view.melds` 不动（S4 范围）。 |

## 4. 实现设计

### 4.1 `packages/shared/src/mahjong/lack.ts`

```ts
import { isRedDragon, type HzRulesConfig, ... } from '@fight-the-landlord/protocol';

export interface DiscardRulesContext {
  /** 红中规则（仅 hz 变体 + chengdu_hz 双门控后非空）；null = 普通规则。 */
  hz: HzRulesConfig | null;
  /** 血流成河（含 xlch_hz）已胡摸一打一。 */
  xlchHued?: boolean;
  /** xlchHued 时本回合刚摸到的牌；缺失时摸一打一不成立。 */
  drawnTile?: Tile | null;
}

export function canDiscardWithRules(
  hand: readonly Tile[],
  lack: MahjongSuit,
  tile: Tile,
  ctx: DiscardRulesContext,
): boolean
```

算法（严格顺序）：

1. `tile` 不在 `hand` ⇒ `false`。
2. 若 `ctx.xlchHued`：
   - 取 `drawn = ctx.drawnTile`；若为空 ⇒ `false`。
   - `relax = ctx.hz !== null && !ctx.hz.hongzhong.discardable && isRedDragon(drawn)`。
   - 若 `relax`：
     - `hasLackTiles(hand, lack)` ⇒ 返回 `tile.s === lack`；
     - `isRedDragon(tile)` ⇒ 返回 `hand.every(isRedDragon)`；
     - 否则返回 `true`（在手牌中的任意非红中）。
   - 否则（非放宽摸一打一）：`tile` 必须等于 `drawn`（`s/r` 均相同）；且若 `hasLackTiles(hand, lack)` 仍须 `tile.s === lack`；否则 `true`。
3. `hasLackTiles(hand, lack)` ⇒ 返回 `tile.s === lack`。
4. 若 `ctx.hz && isRedDragon(tile) && !ctx.hz.hongzhong.discardable`：返回 `hand.every(isRedDragon)`。
5. 返回 `true`。

说明：非 hz 时（`ctx.hz=null` 且 `xlchHued=false`）与旧 `canDiscard` 完全等价；`xlchHued` 非放宽时与旧动作 `精确检查（先）→ canDiscard 缺门守卫（后）` 等价（含合成/异常态手含缺门牌时：`autoAction` 与 `discard` 都拒绝，不产出被拒动作）。

### 4.2 `packages/shared/src/mahjong/actions.ts`

- `discard` 分支：
  - `hz = sessionHzRules(s)`（已有 helper）；`drawn = s.lastDraw?.seat === seat ? s.lastDraw.tile : null`；
  - `huedXlch = isXlchFlow(variantOf(s)) && isHued(player)`；
  - `hzRelax = hz !== null && !hz.hongzhong.discardable && drawn !== null && isRedDragon(drawn)`；
  - 若 `huedXlch && !hzRelax`：保留现有精确检查与 `血流成河已胡后只能打出刚摸的牌` 错误（非 hz 零回归）；
  - 合法性用 `canDiscardWithRules(player.hand, lack, action.tile, { hz, xlchHued: huedXlch, drawnTile: drawn })`；失败错误按 D3。
  - 其余 `gangShootSeq`/候选/窗口逻辑不改。
- `autoAction` play 分支：
  - 自摸胡判定先于出牌不变；
  - `hz = sessionHzRules(session)`；`drawn = session.lastDraw?.seat === seat ? session.lastDraw.tile : null`；
  - `huedXlch`：`!drawn` 保持抛 `血流成河已胡后没有刚摸的牌可打`；对同一排序后的手牌 `find(canDiscardWithRules(... { hz, xlchHued: true, drawnTile: drawn }))`；无解抛 `ProtocolError(hasLackTiles(player.hand, lack) ? '必须先打完缺门牌' : '血流成河已胡后只能打出刚摸的牌')`（与 `discard` 错误一致）。
  - 非 `huedXlch`：对同一既有排序 `find(canDiscardWithRules(... { hz, xlchHued: false, drawnTile: null }))`；选中即返回；非 hz 与旧 `sorted[0]` 等价。
- `timeoutMahjong`：不修改（调用 `autoAction`）；`claim` 超时沿用 `isForcedHu` + `hu/pass`。

### 4.3 待审计链路（预期不改代码，补测试锁定）

- `checkHu` 红中门控（`claims.ts`）：自摸/点炮/抢杠真值表已在 S2 覆盖；本片补动作层与抢杠真实流程测试。
- `discardHuable=false && discardMeldable=false`：`claimCandidates` 为空 ⇒ `openClaimWindow` 不调用 ⇒ `pendingClaims=null`、无 `passedHu`、无 `gangShootSeq`、下家 `drawFor`。
- `discardHuable=true`：候选含胡座位；`claim pass` 写 `passedHu { tile: 31, fan }`；`isForcedHu` 用 `checkHu`；`resolveClaims` 处理胡/流局；杠后补牌时临时窗口候选计算后正式窗口保留 `gangShootSeq`。
- `applyGangShoot`：`gangTransfer = toEachWinner | split | none` 与杠后补红中无关差异；荒庄退税不重复退已转移杠分（现有 `settledRefs`）。
- `huContext`：`shootAfterKong` 显式参数由 `pendingClaims.gangShootSeq` 注入；`underTheSea`/`lastFour` 不因红中改变。

### 4.4 客户端 `MahjongBoard.vue`

- 在 `huedXlch` 定义后新增（镜像 `hzRulesOf` 双条件：hz 变体 + `preset==='chengdu_hz'` 且有 `hz`）：
  ```ts
  const hzHongzhong = computed(() => {
    const v = props.view;
    if (!v || !isHongzhongVariant(v.variant ?? 'xzdd')) return null;
    if (v.mahjongRules?.preset !== 'chengdu_hz' || !v.mahjongRules.hz) return null;
    return v.mahjongRules.hz.hongzhong;
  });
  function isRedDragonTile(t: Tile): boolean {
    return t.s === 4 && t.r === 1;
  }
  const hzRedFallbackRelax = computed(() => {
    const hz = hzHongzhong.value;
    if (!hz || hz.discardable !== false || !huedXlch.value) return false;
    const draw = props.view?.lastDrawTile;
    return !!draw && isRedDragonTile(draw);
  });
  ```
- `drawOnly`：`lastDrawIndex.value !== null && !hzRedFallbackRelax.value`。
- `handTileBind`：`--last-draw` 改用 `lastDrawIndex.value !== null && i === lastDrawIndex.value`（保持金边，不依赖 drawOnly）；`lockedByDraw` 仍用 `drawOnly`。
- `onTileClick`：新增拦截必须位于 `emit('select')` 与双击分支**之前**、drawOnly 拒绝与缺门守卫之后：
  ```ts
  const hz = hzHongzhong.value;
  if (
    phase.value === 'play' &&
    hz &&
    hz.discardable === false &&
    entry &&
    isRedDragonTile(entry.tile) &&
    hand.value.some((t) => !isRedDragonTile(t))
  ) {
    lackBlockedHint.value = false;
    lastClickIndex.value = -1;
    return;
  }
  ```
- `onDiscard`：既有 `drawOnly` 校验后补 `if (phase.value === 'play' && isHzRedBlocked(tile)) return;`（提取与点击共用的小函数 `isHzRedBlocked(tile)` 避免重复）。
- 不改 `exchangeReady`/选牌门控（S6 范围）；换三张阶段 `phase !== 'play'` 不拦截。
- 客户端测试用 `DEFAULT_CHENGDU_HZ_RULES` 完整规则对象构造 `view.mahjongRules`（保留 `preset/rulesVersion/hz`），不伪造缺字段规则。

### 4.5 文档

- `docs/games/mahjong.md` §8 红中段落：补 S3 行为（`discardable=false` 兜底与 `xlch_hz` 已胡摸红中；红中弃牌 `discardHuable` 窗口/杠上炮/过水 `tileType=31`；抢红中杠只受 `asWinningTile`；`tingIncludesRedDragon=false` 四端口按未听）；§8 内 4 处 `S3–S7` 全部改为「S4–S7 完成前禁止开启（种子保持 `enabled=false`）」。
- `packages/shared/src/mahjong/doc-sync.test.ts`：S2 锚点改为 `toContain('S4–S7')` 且 `not.toContain('S3–S7')`；新增 S3 锚点测试，使用旧文没有的 S3 新语义关键词（如 `discardHuable`、`xlch_hz` 已胡摸红中、`tileType=31`、抢杠仅受 `asWinningTile`），避免旧文残留假绿。
- `admin/app.js` 红中帮助/生效文案中 `S3–S7 完成前禁止开启` 同步为 `S4–S7 完成前禁止开启`（可注明 S2 引擎与 S3 交互已就绪）；`scripts/verify-admin-static.mjs` 断言同步改为要求 `S4–S7 完成前禁止开启` 且禁止残留 `S3–S7`；不重做后台表单/字段。

## 5. 测试判据与矩阵

> 牌面记号沿用 S2：`m`=万、`p`=筒、`s`=条、`中`=红中；`H('...')` 解析。

### 5.1 `hz-s3-discard.test.ts`（shared）

- `canDiscardWithRules` 纯函数矩阵：
  - 普通（`hz=null`）等价 `canDiscard` 缺门/非缺门/不在手牌；
  - `discardable=true`：无缺门可打红中；有缺门红中/非缺门拒绝；
  - `discardable=false`：手含非红中 ⇒ 红中拒绝、非红中可打；手仅红中（含摸红中双红中、4 副露仅红中）⇒ 红中兜底可打；有缺门 ⇒ 只能缺门（红中仍拒）；
  - `xlchHued`：摸非红中仅刚摸牌合法；摸红中 + `discardable=false`：手中任意非红中合法、红中在存在非红中时拒绝、仅红中时红中合法；摸红中 + `discardable=true`：仅刚摸红中合法、非红中拒绝；缺 `drawnTile` 拒绝；手含缺门牌 + 摸非缺门非红中 ⇒ 无合法牌（与动作同错）。
- 动作层：
  - 错误优先级：有缺门 + 不在手牌/红中禁打 → `必须先打完缺门牌`；无缺门红中禁打 → `红中不可打出`；无缺门不在手牌 → `牌不在手牌中`；非 hz 已胡打非摸牌保留原 `只能打出刚摸的牌`；
  - `discardable=true` 普通局红中可打；`discardable=false` 普通局打红中被拒（`红中不可打出`）；缺门优先仍生效；
  - 4 副露仅红中 + 摸红中双红中：直接 `discard` 红中成功（夹具墙长 >4 且不触发自摸强胡）；`asWinningTile=false` 与高 `minFanToHu` 下同样成功（无死锁）；
  - `xlch_hz` 已胡：摸红中 `discardable=false` 打任意非红中成功、打红中被拒（手中含非红中）；手仅红中（4 副露+红中 / 合成）时打红中兜底成功；`discardable=true` 仍仅可打刚摸红中、打非红中被拒。
- 自动决策一致性（夹具避免假绿：`discardable=false` 场景用红中 + 高张非红中如 `5m/9p` 且无缺门，使旧排序 `sorted[0]` 会先取红中；仅红中兜底单独夹具；自动/超时弃红中夹具必须 `asWinningTile=false` 或高 `minFanToHu` 或非胡牌手牌，避免 `selfDrawHu` 先触发）：
  - `autoAction` 与 `timeoutMahjong` 在上述兜底场景返回/执行同一合法牌（`discardable=false` 优先非红中、仅红中则红中；`xlch_hz` 摸红中可打非红中）；`asWinningTile=false` 摸红中不自摸胡；`lastDraw.seat !== seat` 视为无刚摸牌；
  - 已胡+手含缺门牌+摸非缺门：`autoAction` 抛 `必须先打完缺门牌` 且不产出被拒动作（与 `discard` 同错）；
  - 机器人/托管驱动：用 `timeoutMahjong` 逐步推进（claim 窗口由候选座位处理，不直接拿 `currentPlayer` 调 `applyMahjongAction`），以及在 play 状态循环 `applyMahjongAction(s, currentPlayer, autoAction(s, currentPlayer))` 不抛错推进；`timeoutMahjong` 与直接 `autoAction` 对同一状态给出同牌。
- 红中弃牌响应（`xzdd_hz`/`xlch_hz`）：
  - `discardHuable=false && discardMeldable=false`：红中弃牌不开窗口、`pendingClaims=null`、`passedHu` 不写、无 transfer/refund 事件、`next` 座位摸牌；杠后补红中弃牌不挂 `gangShootSeq`；
  - `discardHuable=true`：红中弃牌开窗口、候选含胡座位、胡成立（点炮者付款/胡牌进手牌或 xlch 冻结手牌语义）；真实窗口（`wall>4` 非强胡）中 `pass` 写 `passedHu {tile:31, fan}` 后续摸牌；`passHuMode='sameTile'` 与 `sameTileOrHigherFan` 用预置 `passedHu=[{tile:31,fan}]` 的新会话/`checkHu` 覆盖：同张禁止、等于已过番拒绝、更高番允许（注意既有约定 `passedHu` 不在摸牌清空，不做清除断言）；`discardMeldable=false` 不生成碰/杠候选；
  - 杠后补红中（`concealedGang` 后墙顶放红中使 `lastDraw.fromKong=true`；弃牌者手牌非胡形避免自摸截断；墙长 >4 避免最后四张强胡截断）`discardHuable=true`：窗口挂 `gangShootSeq`；胡成立生成 `transfer`（`toEachWinner`/`split`）或 `refund(reason='shootAfterGang')`（`gangTransfer='none'`）且胡 items 含杠上炮；`discardHuable=false` 无窗口/无事件/`pendingClaims=null`；
  - 最后四张必胡：红中弃牌 + `discardHuable=true` 且墙长 ≤4、下一家无法自摸：`pass` 被拒、`timeoutMahjong` 自动胡；`discardHuable=false` 无窗口不触发；
  - 抢红中杠（`meldable=true` 手工三红中碰副露 + 手牌含 1 张红中，`fromSeat` 合法）：`asWinningTile=true`（`discardHuable=false`）可抢杠，杠不成立/无 gang 事件/副露仍 3 张 peng/来源手牌红中 -1/抢杠胡成立；`asWinningTile=false` 无抢杠窗口、补杠成立成 4 张 gang 并补牌；普通牌抢杠回归（登记既有缺口：`addedGang` 开窗口前不校验手牌确有第 4 张）。
- `asWinningTile=false` 审计：自摸/点炮/抢杠红中均拒（S2 已有 + 动作层补充）；`lastFourForcedHu` 摸红中不自摸胡；`tingResult` 不含红中；红中听牌候选只数手牌（不入弃牌/副露，沿用既有口径，S3 锁测试）；无死锁。

### 5.2 `hz-s3-settle.test.ts`（shared）

- 红中弃牌点炮（`discardHuable=true`）结束结算（`finishMahjong` 构造 ended 态）：`hu` 事件 `fromSeat` 正确、`fanDetails` 与 `winnerSeats`、零和。
- 杠后补红中打出被胡（`discardHuable=true`）：`gang` + `transfer`/`refund` + `hu` 事件齐全、不重复荒庄退税、零和；覆盖 `toEachWinner`/`split`（双赢家均分）/`none` 三档。
- 抢红中杠胡（`asWinningTile=true`）：无 `gang` 事件、有 `hu` 事件、零和。
- 过水（`tileType=31`）与 `sameTile`/`sameTileOrHigherFan` 口径（动作层已写 `passedHu`，结算层不再产生额外项）。
- 荒庄组合：花猪（红中忽略）、查叫（`tingIncludesRedDragon` 双向/`asWinningTile=false` 只胡红中按未听）、退税（未听/花猪退杠）、`huazhuMode='burn48'`；含红中胡事件 + 杠事件 + 花猪 + 查叫 + 退税的事件账零和。
- 不构造红中一炮多响物理弃牌删除断言（既有 L-2 缺口，不属本片）。

### 5.3 `mahjong-hz-s3-view.test.ts`（game-service）

- 红中弃牌窗口 `claimsForMe`（真实 `applyMahjongAction` 为主、伪造窗口仅补充）：
  - 默认（`discardHuable=false`）：真实红中弃牌后 `state` 推进到下一家、`pendingClaims=null`、各座 `claimsForMe` 无红中 hu/peng/gang、`passedHu` 不变（与共享 `claimCandidates`/`checkHu`/`canPeng`/`canGangFromDiscard` 交叉断言）；
  - `discardHuable=true` 真实红中弃牌 ⇒ 窗口候选含胡座位；`claimsForMe` 含 `hu`（tile 红中、fan）与 `pass`；`discardMeldable=false` 时即使手牌有 2/3 红中也不含 `peng`/`gang`；
  - 伪造默认红中窗口 candidates=[1] + seat1 手牌可胡红中 ⇒ 仅 `pass`（与 `checkHu` 门控一致）；伪造 3 红中手牌窗口 ⇒ 无 `peng`/`gang`。
- 抢红中杠 view：`meldable=true` 三红中碰 + 手牌红中 ⇒ play 阶段 `claimsForMe` 含红中 `gang`（添加杠候选）；`meldable=false` 默认不含；真实 `addedGang` 开抢杠窗口（seat1 等红中）⇒ seat1 `claimsForMe` 含 `hu`/`pass`。
- `asWinningTile=false` / `tingIncludesRedDragon` 视图：当前玩家摸红中 14 张手牌，默认 `claimsForMe` 含 `hu`（红中）；`asWinningTile=false` 时不含 `hu`；`tingTiles/tingSeats` 对只胡红中手牌在 `tingIncludesRedDragon=false` 与 `asWinningTile=false` 双向一致。
- 缓存契约：同一 session 对象 `s.version += 1` 前后构建视图 `tingResult` spy 重算（证明 version 键生效）；`applyMahjongAction` 红中兜底弃牌 clone 产生新 session 且 `version` 增 1、新视图反映新手牌/弃牌（不以 clone 路径单独当作 version 失效证据）。
- 默认门控：红中暗杠按钮不出现（S2 已覆盖）；普通数牌补杠候选仍按现有规则出现，红中补杠在 `!meldable` 隐藏。

### 5.4 客户端（`apps/client/test/mahjong-board.test.ts`）

- `xlch_hz` 已胡摸红中 + `discardable=false`（view 用完整 `DEFAULT_CHENGDU_HZ_RULES` + variant `xlch_hz`）：
  - 手牌含非红中：点红中不触发 `select`；**双击红中不出牌**；`lastClickIndex` 被重置后可正常点非红中；点非红中可选中并可出牌（emit `discard` 非红中）；无 `draw-muted`；金边 `--last-draw` 仍在摸到的红中上；
  - 手牌仅红中：红中可选中并出牌（兜底）；
  - `discardable=true`：保持 drawOnly（仅摸到的红中可点，非红中被拦、有 `draw-muted`）。
- 普通 play `discardable=false`：手含非红中时红中点击/双击被拦、非红中可点/双击出牌；手仅红中时红中可点；`discardable=true`/非 hz 行为不变；缺门优先场景仍按缺门守卫提示与拦截；旧视图缺 `hz` 规则时不抛错按原行为。
- 换三张阶段红中选牌不被该拦截影响（门控仅在 `play`）。

### 5.5 回归

- shared 全量测试（含 `hz-oracle`、`hz-compact-equivalence`、`hz-features-scoring`、`hz-ting-settle`、`hz-claims-gates`、`hz-performance`（阈值不得放宽）、`hz-hu`、`actions`、`claims`、`settle`、`session`、`tiles`、`doc-sync`）全绿；显式回归普通 `xzdd`/`xlch`/`tdh`/`sx` 测试用例（含 `tdh`/`sx` 策略文件测试）。
- game-service 全量测试/lint；game-service hz 视图缓存测试保持绿。
- client 全量测试/lint（已知 `app-endpoint.test.ts` 环境性 `.mjs` SyntaxError 照实记录，不属本次回归）。
- admin 静态闸 `node scripts/verify-admin-static.mjs` 通过（若本片改 admin 文案与闸断言）。
- 不需要改 protocol/config/room/conformance；如涉及其它包不预期。

## 6. 错误处理与边界

| 场景 | 处理 |
|---|---|
| `discardable=false` 手含非红中打红中 | `ProtocolError('红中不可打出')`（有缺门牌时先报 `必须先打完缺门牌`） |
| `discardable=false` 仅红中/双红中/4 副露单红中 | 红中兜底合法（客户端同谓词允许） |
| `xlch_hz` 已胡摸红中 + `discardable=false` | 可打任意非红中；仅红中时兜底红中；`autoAction`/客户端同规则 |
| `xlch_hz` 已胡摸非红中 / `discardable=true` | 只能打刚摸牌（既有行为/文案保留） |
| 已胡 `xlch` 合成/异常态手含缺门 + 摸非缺门 | `discard` 与 `autoAction` 同拒绝（`必须先打完缺门牌`），不产出被拒动作 |
| `autoAction` 已胡缺 `lastDraw` | 保留 `血流成河已胡后没有刚摸的牌可打` |
| 红中弃牌 `discardHuable=false && discardMeldable=false` | 候选空：不开窗口、不写 `passedHu`、不挂 `gangShootSeq`、直接下家摸牌 |
| 红中弃牌 `discardHuable=true` | 正常窗口/胡/过水（`tileType=31`）/最后四张强胡；杠后补牌挂 `gangShootSeq` 走转移/退回 |
| 抢红中杠 | 仅 `asWinningTile` 控制；`meldable=false` 仍由既有门控拒绝补杠 |
| `asWinningTile=false` | 自摸/点炮/抢杠红中均禁；听牌不列红中；不产生弃牌死锁（兜底仍可打红中） |
| `tingIncludesRedDragon=false` | 提示/`tingSeats`/查叫/退税统一按未听；实际对局红中胡仍按 `asWinningTile` |
| 普通变体 `xzdd/xlch/tdh/sx` | 弃牌/自动/结算/视图路径不进入 hz 分支，行为零变化 |
| 客户端旧服务端缺 `hz` | 可选守卫返回 null，按原行为；不抛错 |
| S4–S7 能力 | 未实现：`useInClaims` 构造、`meldable/discardMeldable` 完整字牌副露、`exchangeable` 放宽、记录 schema；测试不得伪造通过 |

## 7. 风险

1. **过水锁生命周期**：现有 `passedHu` 不在摸牌时清空（既有实现）；S3 仅锁定 `tileType=31` 写入与 `sameTile`/`sameTileOrHigherFan` 判定，不改生命周期，避免影响普通四川回归。
2. **客户端谓词与服务端漂移**：客户端仅做展示性拦截，服务端权威；测试对称覆盖同一矩阵，谓词集中在 Board 内两个小函数，S7 如需可抽 protocol 纯函数统一。
3. **红中弃牌兜底与缺门/已胡交互**：缺门优先不变；`xlch` 已胡摸一打一放宽仅在「摸到红中 + `discardable=false`」触发，避免误放宽普通摸牌。
4. **`meldable=true` 抢杠测试依赖手工副露**：S5 前无红中字牌副露构造入口；测试直接构造三红中碰副露，不修改 `makeAddedGang` 相关逻辑，S5 再扩展。
5. **文档/开闸提示一致性**：`docs/games/mahjong.md`、`doc-sync.test.ts`、`admin/app.js` 与 `verify-admin-static.mjs` 一次性改为 `S4–S7`，避免旧文残留与双标准；本片不改后台表单结构/字段，仅文案与静态闸断言。
6. **既有缺口登记**：`passedHu` 不在摸牌时清空（既有）；`addedGang` 开抢杠窗口前不校验手牌确有第 4 张（既有）；`ting.ts` 红中候选只按手牌计数不看弃牌/副露（S5 红中字牌副露后复核）；红中一炮多响物理弃牌删除 L-2 既有缺口。本片不修复这些既有行为，只在测试/台账注明。
7. **客户端谓词与 `preset` 守卫**：客户端镜像 `hzRulesOf` 双条件（hz 变体 + `preset==='chengdu_hz'` + `hz`），测试使用完整规则对象避免类型/空断言假绿。

## 8. 涉及文件

- `packages/shared/src/mahjong/lack.ts`（+ `canDiscardWithRules`）
- `packages/shared/src/mahjong/actions.ts`（`discard`/`autoAction`）
- 新增测试：`packages/shared/src/mahjong/hz-s3-discard.test.ts`、`packages/shared/src/mahjong/hz-s3-settle.test.ts`
- 新增测试：`packages/game-service/test/mahjong-hz-s3-view.test.ts`
- `apps/client/src/components/table/mahjong/MahjongBoard.vue`、`apps/client/test/mahjong-board.test.ts`
- 文档/一致性：`docs/games/mahjong.md`、`packages/shared/src/mahjong/doc-sync.test.ts`、`admin/app.js`（仅开闸文案）、`scripts/verify-admin-static.mjs`（仅文案断言）、`docs/superpowers/plans/deviation-ledger.md`、本 spec、S3 plan
- 不涉及：protocol / config-service / room-service / user-service / conformance / 迁移种子 / 后台表单结构

## 9. 审查记录

### 9.1 设计对抗审查 v1（独立 reviewer，2026-12-20）

结论：v1 不可进入计划（1 阻断 / 8 高 / 8 低）；以下处置已并入 v2：

| 级别 | 编号 | 发现 | 处置 |
|---|---|---|---|
| 阻断 | B1 | D2 缺门守卫先于 `xlchHued`，且 `autoAction` 已胡分支改用谓词后与 `discard` 的「精确刚摸牌」前置不一致；异常态手含缺门+摸非缺门时 auto 会返回被动作拒绝的弃牌 | D2/D4/§4.1/§4.2 重排：`xlchHued` 非放宽先精确刚摸牌再守缺门；`autoAction` 无解抛与动作一致的 `必须先打完缺门牌`/旧文案，不产出被拒动作；新增同错测试 |
| 高 | H1 | auto 测试易假绿（旧排序在红中 `r=1` 可能先取红中） | §5.1 夹具改用红中 + 高张非红中（`5m/9p`）无缺门；仅红中兜底单独夹具 |
| 高 | H2 | 4 副露+2 红中默认 `asWinningTile=true` 为自摸胡牌形，`autoAction` 先返回 `selfDrawHu` | §5.1 自动/超时弃红中夹具显式 `asWinningTile=false` 或高 `minFanToHu` 或非胡手牌；直接 `discard` 另测 |
| 高 | H3 | 客户端拦截未钉死相对 `emit('select')`/双击位置；缺双击/缺门/旧视图/hz 规则夹具用例 | §4.4 拦截移到 `emit('select')` 与双击分支之前并重置 `lastClickIndex`；§5.4 补双击红中、缺门优先、旧视图无 `hz`、`discardable=true` 完整 hz 规则用例 |
| 高 | H4 | 文档 `S3–S7` 4 处/锚点只 `toContain('S3–S7')` 易假绿 | D9/§4.5：§8 全部改 `S4–S7`，doc-sync 断言含 `S4–S7` 且不含 `S3–S7`；S3 锚点用旧文没有的新语义词 |
| 高 | H5 | admin 文案与 verify-admin-static 仍 S3–S7 与 docs 冲突 | D9：同步 admin/app.js 与 verify-admin-static.mjs 为 `S4–S7`（仅文案/断言），列入 §8 涉及文件 |
| 高 | H6 | 视图测试仅伪造窗口，无法证明默认红中弃牌不开窗/无候选，也缺抢红中杠 view | §5.3 改为真实 `applyMahjongAction` 红中弃牌 + 交叉 `claimCandidates/checkHu/canPeng/canGang`；补 `meldable=true` 红中补杠候选与抢杠窗口 view |
| 高 | H7 | 用 clone 后的新 session 证明 version 失效会假绿 | §5.3 同对象 `s.version += 1` spy 重算；clone 路径只断言 version 增 1/视图反映新状态 |
| 高 | H8 | 机器人循环 claim 窗口用 currentPlayer 会抛；缺错误优先级/split/ended 构造/tdh-sx 回归清单 | §5.1/§5.2/§5.5 修正驱动方式与夹具（`timeoutMahjong`/按候选座位）、错误优先级用例、`split` 双赢家零和、`finishMahjong` ended 构造、显式 tdh/sx 回归与 admin 静态闸 |
| 低 | L1 | D4 未写 `autoAction` 双门控与 `lastDraw.seat===seat` | D4/§4.2 明写 `hz=sessionHzRules(session)`、`drawn` 校验 seat；补测试 |
| 低 | L2 | 客户端未按 `preset==='chengdu_hz'` 守卫；测试规则缺字段类型不满足 | §4.4 镜像 `hzRulesOf` 双条件；测试用 `DEFAULT_CHENGDU_HZ_RULES` 完整规则 |
| 低 | L3 | 无窗口场景断言 passedHu 不写恒真；过水后续需真实候选 | §5.1 真实窗口 `discardHuable=true` pass 写 `{tile:31,fan}`；过水锁用新会话预置 `passedHu`/checkHu 覆盖 |
| 低 | L4 | 最后四张/杠后补红中夹具细节（自摸强胡截断等） | §5.1 注明墙长 >4/≤4、弃牌者非胡手牌、下一家不自摸等夹具约束 |
| 低 | L5 | 抢红中杠夹具需含第 4 张红中、三红中碰、fromSeat；`addedGang` 缺手牌校验登记 | §5.1 夹具与断言写清；§7.6 登记既有缺口 |
| 低 | L6 | 红中一炮多响物理弃牌删除 L-2 旧缺口 | §5.2 明确不构造该断言；§7.6 登记 |
| 低 | L7 | ting 红中候选只数手牌不看弃牌/副露 | §5.1 锁既有口径；§7.6 注明 S5 复核 |
| 低 | L8 | 审查记录/台账/流程 | 本节处置已写回 spec v2；后续 plan/台账/提交按要求 |


### 9.2 代码审查（独立 reviewer，2026-12-20，`b695588..842f8e5`，修复 `4f8f536`）

结论：无 Critical；3 Important + 5 Minor 均已处置并补测：

| 级别 | 编号 | 发现 | 处置 |
|---|---|---|---|
| 重要 | I1 | 未锁定 `xlch_hz` 非放宽边界（`discardable=false` 且摸非红中） | 补纯函数矩阵、动作/auto/timeout 与客户端 drawOnly 用例：仍仅刚摸牌合法、红中拒、缺门优先 |
| 重要 | I2 | 红中弃牌响应/结算测试只覆盖 `xzdd_hz` | 补 `xlch_hz` 无窗口/开窗胡（`isOut=false`、冻结手牌不收红中、来源弃牌移除）/pass `passedHu`/杠后补红中 transfer 与 refund/结算零和 |
| 重要 | I3 | 活跃台账残留 `S3–S7` 且 S3 完成记录未落盘 | 更新 `deviation-ledger.md` S2/S3 条目、plan 完成记录、spec §9.2 |
| 次要 | M4 | `tingTiles` 外部弃牌/副露不影响用例未真正断言 | 补手牌 1 红中 + 外部 2 红中弃牌/红中副露听红中（shared 与 view） |
| 次要 | M5 | 错误优先级标题/顺序不一致且缺「无缺门红中不在手牌」 | 修正标题并补动作层断言（`牌不在手牌中`） |
| 次要 | M6 | `selfDrawHu`/`autoAction`/视图自摸未校验 `lastDraw.seat` | `actions.ts` 与 `view.ts` 加 `lastDraw.seat===seat` 校验，补 14 张胡形错 seat 负例 |
| 次要 | M7 | 客户端 hz 双门控测试未隔离条件 | 补 `preset!=='chengdu_hz'`+有 `hz`、缺 `hz`、缺 `hongzhong` 三例 |
| 次要 | M8 | doc-sync `discardHuable` 锚点旧文已存在 | 改为 `不挂 \`gangShootSeq\`` 等旧文不存在锚点 |

### 9.3 完成记录（2026-12-20）

- 实现/测试/文档提交见 S3 plan 完成记录（`a83a681..4f8f536` + 收口文档提交）；验证与已知边界详见 plan 完成记录。
