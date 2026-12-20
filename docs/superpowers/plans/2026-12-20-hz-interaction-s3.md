# 红中麻将 S3：红中/癞子交互实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 按总设计 v4 §10 S3 交付红中交互：`discardable=false` 弃牌兜底 + `xlch_hz` 已胡摸红中 + `autoAction`/超时/托管/机器人同规则 + 客户端 drawOnly 最小同步；`discardHuable` 红中弃牌窗口/杠上炮/过水/抢杠验证；`asWinningTile`/`tingIncludesRedDragon` 全端口审计补测；结算组合零和；默认门控/视图一致；文档/开闸提示同步。

**Architecture:** `packages/shared/src/mahjong/lack.ts` 新增 `canDiscardWithRules` 作为服务端弃牌合法性唯一真源（hz 双门控由调用方 `sessionHzRules` 保证）；`actions.ts` 的 `discard`/`autoAction` 复用同一谓词；`claims.ts`/`ting.ts`/`settle.ts`/`view.ts` 经审计以补测锁定；`apps/client` 的 `MahjongBoard.vue` 仅做展示性最小同步（镜像谓词）；文档与开闸文案同步为 S4–S7。

**Tech Stack:** TypeScript monorepo，Vitest，Vue3（client），原生 JS scripts；本机无 pnpm，用 `npm -C <pkg>`。

**Spec:** `docs/superpowers/specs/2026-12-20-hz-interaction-s3-design.md`（v2，含设计对抗审查处置）；上游总设计 v4、S2 spec/plan。

## Global Constraints

- **S3 边界**：不做 S4（`useInClaims` 构造/协议/记录 schema）、S5（`meldable`/`discardMeldable` 完整红中字牌副露/暗杠/补杠/杠分/番型与按钮）、S6（`exchangeable` 协议/引擎/客户端）、S7（完整客户端交互/后台表单/conformance 新 slice）；不改 protocol/config-service/room-service/user-service/conformance/迁移；不改红中种子/默认配置（保持 `enabled=false`），不开启玩法；不提交工作区既有的 `AGENTS.md`；不夹带无关重构。
- **普通变体零回归**：`xzdd`/`xlch`/`tdh`/`sx` 的默认规则、弃牌/自动决策、错误文案、结算、视图与客户端行为不变；`canDiscard` 旧签名/行为保留。
- **hz 双门控**：所有红中行为必须 `isHongzhongVariant(variant) && hzRulesOf(rules) !== null`（服务端 `sessionHzRules`；客户端镜像 `isHongzhongVariant` + `preset==='chengdu_hz'` + `hz`）；`canDiscardWithRules` 自身由调用方传入 `hz: HzRulesConfig | null`。
- **TDD**：每个任务先写失败测试 → 跑红（记录实际失败）→ 最小实现 → 跑绿 → 小步提交；commit 末尾带
  `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。
- **构建纪律**：`protocol`/`shared` 的 `main/types` 指向 `dist`。本片不改 protocol；改 shared 后必须 `npm -C packages/shared run build` 再跑依赖 shared dist 的 `game-service` 测试；client 只依赖 protocol。
- `noUnusedLocals`/`noUnusedParameters` 开启：清理未用 import（如 `actions.ts` 旧 `canDiscard`）；`npm -C packages/shared run lint` 必过。
- 已知环境性失败区分记录：client `test/app-endpoint.test.ts` 既有 `.mjs` SyntaxError；user-service 2 auth suite 缺 bcrypt（本片不改 user-service）。
- 性能/oracle 阈值不得放宽：`hz-performance.test.ts` / `hz-oracle.test.ts` / `hz-compact-equivalence.test.ts` 必须保持全绿。

## Review Focus（实现时自检）

- `canDiscardWithRules` 顺序：不在手牌 → `xlchHued`（relax: 缺门守卫 → 红中兜底/非红中；非 relax: 精确刚摸牌 + 缺门守卫）→ 缺门守卫 → hz 红中兜底 → 允许。
- `discard` 与 `autoAction` 必须同规则同错误：`autoAction` 已胡分支无解抛 `必须先打完缺门牌` 或 `血流成河已胡后只能打出刚摸的牌`，不得返回被 `applyMahjongAction` 拒绝的牌；`autoAction` 用 `drawn = lastDraw?.seat===seat ? lastDraw.tile : null`。
- 测试夹具防假绿：
  - **建局模式**：沿用 S2 测试 helper——`createMahjongSession` 用 `DEFAULT_CHENGDU_RULES` + 108 张 `createMahjongDeck()` 建局后再覆写 `s.variant='xzdd_hz'|'xlch_hz'` 与 `s.rules=hzRules(...)`（避免 112 张 testWall / `assertMahjongRulesVariant` 拒绝）；`hzSession` 强制 variant 为 hz 变体，`discardHuable=false` 负向用例配 `discardHuable=true` 正向对照。
  - `discardable=false` auto 用红中 + 高张非红中（`5m/9p`）无缺门；自动/超时弃红中夹具用 `asWinningTile=false`（仅摸牌/胡牌张是红中时有效；摸非红中时红中作癞子仍可自摸胡）或高 `minFanToHu` 或非胡手牌；`lastDraw.seat !== seat` 夹具保持 13 张非胡手牌（`autoAction` 自摸判定只读 `lastDraw.tile`）。
- `passedHu` 既有约定不在摸牌时清空，不做清除断言；过水测试用真实 `discardHuable=true` 窗口 + 预置 `passedHu` 新会话。
- 客户端拦截放在 `onTileClick` 的 `emit('select')`/双击分支之前并重置 `lastClickIndex`；`onDiscard` 共用谓词；`play` 阶段门控（换三张不拦）；旧视图缺 `hz` 不抛错；`--last-draw` 金边由 `drawOnly` 改为 `lastDrawIndex !== null`。
- 缓存测试用同一 session 对象 `version += 1` spy 重算；clone 路径只断言 version 增 1/新视图状态；spy 计次前 `mockClear()`（含取期望值后）。

---

### Task 1: 服务端弃牌合法性真源 + `discard`/`autoAction` 弃牌兜底

**Files:**
- Modify: `packages/shared/src/mahjong/lack.ts`（新增 `DiscardRulesContext`、`canDiscardWithRules`；`import { isRedDragon, type HzRulesConfig }`）
- Modify: `packages/shared/src/mahjong/actions.ts`（`discard` 改用谓词 + 错误优先级；`autoAction` 已胡/普通 play 分支用谓词过滤；移除未用 `canDiscard` import，新增 `isRedDragon` import）
- Test: 新增 `packages/shared/src/mahjong/hz-s3-discard.test.ts`（Task 1 部分：`canDiscardWithRules` 纯函数矩阵 + 动作 `discardable` 兜底 + `xlch_hz` 已胡 + auto/timeout/机器人驱动 + 错误优先级）

**Interfaces:**
```ts
export interface DiscardRulesContext {
  hz: HzRulesConfig | null;
  xlchHued?: boolean;
  drawnTile?: Tile | null;
}
export function canDiscardWithRules(
  hand: readonly Tile[],
  lack: MahjongSuit,
  tile: Tile,
  ctx: DiscardRulesContext,
): boolean
```
- `discard` 错误判定：`huedXlch && !hzRelax` 先做旧精确检查（`血流成河已胡后只能打出刚摸的牌`）；谓词失败按 `hasLackTiles` → `必须先打完缺门牌`，牌不在手牌 → `牌不在手牌中`，hz 红中被禁 → `红中不可打出`，否则 `血流成河已胡后只能打出刚摸的牌`。
- `autoAction` 排序保持 `lack?0:1 || a.r-b.r || a.s-b.s`；已胡缺 `lastDraw`/seat 不匹配仍抛 `血流成河已胡后没有刚摸的牌可打`；无合法牌抛 `ProtocolError(hasLackTiles ? '必须先打完缺门牌' : '血流成河已胡后只能打出刚摸的牌')`。

- [x] Step 1: 写失败测试（`hz-s3-discard.test.ts`）：
  - `canDiscardWithRules` 矩阵：普通等价 `canDiscard`；`discardable=true`；`discardable=false`（有非红中禁红中、仅红中/双红中/4 副露仅红中兜底、缺门优先）；`xlchHued`（摸非红中、摸红中 relax 打任意非红中/打红中被拒/仅红中兜底、`discardable=true` 仅刚摸红中、缺 `drawnTile`、手含缺门+摸非缺门无合法牌）。
  - 动作层：错误优先级四条；`discardable=false` 红中拒/非红中过；`discardable=true` 动作层红中可打（正例）；4 副露+摸红中双红中直接 `discard` 红中过（墙长 >4）；`asWinningTile=false` 与高 `minFanToHu` 下 `autoAction`/`timeoutMahjong` 弃红中不抛、`discard` 成功（无自摸胡截断；摸非红中场景用高 `minFanToHu`/非胡手牌）；`xlch_hz` 已胡摸红中 `discardable=false` 打非红中成功/打红中被拒/仅红中兜底/auto 与 timeout 同牌；`discardable=true` 仅刚摸；`lastDraw.seat !== seat` 视为无刚摸（13 张非胡手牌）；已胡+手含缺门+摸非缺门 auto 与 discard 同错；机器人驱动（`timeoutMahjong` 推进 + play 状态 auto 循环 + claim 窗口按候选座位）。
- [x] Step 2: 跑红：`npm -C packages/shared test -- src/mahjong/hz-s3-discard.test.ts`（预期缺 `canDiscardWithRules`/失败断言）。
- [x] Step 3: 实现 `lack.ts`、`actions.ts`。
- [x] Step 4: 跑绿上述 + `npm -C packages/shared test -- src/mahjong/actions.test.ts src/mahjong/tiles.test.ts src/mahjong/tdh src/mahjong/sx` + `npm -C packages/shared run lint`；`npm -C packages/shared run build`。
- [x] Step 5: Commit `feat(shared): 红中弃牌兜底与自动决策同规则`。

### Task 2: `discardHuable` 红中弃牌响应 / 抢红中杠 / 杠上炮 / `asWinningTile` 审计测试

**Files:**
- Test: 追加 `packages/shared/src/mahjong/hz-s3-discard.test.ts`（红中弃牌窗口、过水、杠后补红中 gangShootSeq、抢红中杠真值表、最后四张强胡、`asWinningTile`/红中听牌手牌计数口径、普通牌抢杠回归）
- 预期不改生产代码；如测试暴露偏差，仅做最小修复并在此记录（禁止越界实现 S5 字牌副露构造）。

**Interfaces / 夹具要点：**
- `discardHuable` 规则 helper 支持 `hongzhong`/`wildcard`/`other`/`top` patch；`hzSession` 支持 variant、currentPlayer、hands、melds、wall、lastDraw、huHistory、wall 长度。
- 等红中 13 张手牌：`H('123m456m789m111p5p')`（缺条）；杠后补红中夹具：`5p×4 + H('123m456m789m')` 手牌 + 墙顶红中，`concealedGang 5p` → `lastDraw.fromKong=true`，弃牌者手牌非胡形、墙长 >4。
- 抢红中杠夹具：`meldable=true`，手三红中碰副露 + 手牌含 1 红中 + 其余合法数牌、`fromSeat=1`。

- [x] Step 1: 写测试：
  - 默认 `discardHuable=false && discardMeldable=false`：真实红中弃牌后 `state='play'` 下家摸牌、`pendingClaims=null`、各座 `passedHu=[]`、无 transfer/refund、弃牌者 discards 含红中；杠后补红中弃牌无窗口/无 `gangShootSeq`/仅 gang 事件。
  - `discardHuable=true`：开窗口 `kind='claim'`、候选 `[1]`、`discard` 红中；胡成立（xzdd 赢家 `isOut`/手牌 +红中；`players[1].hu?.tile`/`huInfos` 为红中、事件 payer 0；`hu` score event 无 tile 字段）；真实窗口 `pass` 写 `passedHu=[{tile:31, fan}]` 且 `tileType(RED)===31`；`sameTile`/`sameTileOrHigherFan` 用预置 `passedHu` 新会话 + `checkHu` 断言；`discardMeldable=false` 无碰/杠候选。
  - 杠后补红中 `discardHuable=true`：窗口 `gangShootSeq===gang.seq`；胡生成 transfer（`toEachWinner` 全额 / 双赢家 `split` 均分）或 refund（`gangTransfer='none'`, reason `shootAfterGang`）；胡 items 含 `杠上炮`；`discardHuable=false` 无事件。
  - 最后四张：墙长 ≤4 且下一家不能自摸，红中弃牌 `discardHuable=true` pass 被拒 / `timeoutMahjong` 自动胡；`discardHuable=false` 不开窗口。
  - 抢红中杠：`asWinningTile=true`（`discardHuable=false`）打开 `kind='rob'` 候选 [1]，抢杠胡后无 gang 事件、副露仍 3 张 peng、来源手牌红中 -1；`asWinningTile=false` 无窗口、补杠成立 4 张 gang + gang 事件 + 补牌；普通牌抢杠示例回归。
  - `asWinningTile=false` 审计：自摸/点炮/抢杠红中拒；`lastFourForcedHu` 摸红中不自摸胡；红中听牌候选只数手牌（手 1 红中 + 弃牌 2 红中仍列红中，手 4 红中不列红中）。
- [x] Step 2: 跑红/确认行为：`npm -C packages/shared test -- src/mahjong/hz-s3-discard.test.ts`（若既有代码已有行为则确认绿；暴露问题则先红再最小修）。`hzSession` 必须 `variant` hz 变体 + 覆写 `rules`；默认负向用例附 `discardHuable=true` 正向对照。
- [x] Step 3: 必要时最小修复并跑绿；`npm -C packages/shared test -- src/mahjong/hz-ting-settle.test.ts src/mahjong/hz-claims-gates.test.ts src/mahjong/actions.test.ts src/mahjong/tdh src/mahjong/sx` + lint。
- [x] Step 4: Commit `test(shared): 红中弃牌响应/抢杠/杠上炮与asWinningTile交互覆盖`（如有修复用 `fix(shared): ...` 并在消息说明）。

### Task 3: 结算与查叫/花猪/退税组合测试

**Files:**
- Test: 新增 `packages/shared/src/mahjong/hz-s3-settle.test.ts`
- 生产代码预期不改；若发现结算偏差最小修复。

**测试点：**
- 红中弃牌点炮（`discardHuable=true`）→ `finishMahjong` → `settleMahjong`（带 `endReason` 或构造 ended）：`hu` 事件 `fromSeat`、`fanDetails`、`winnerSeats`、零和。
- 杠后补红中打出被胡（`discardHuable=true`）：`gang` + `transfer`（`toEachWinner`/双赢家 `split`）/`refund`（`none`）+ `hu` 齐全、不重复 `notReady` 退税（用 `endReason='wallEmpty'` 验证 `settledRefs`）、零和。
- 抢红中杠胡（`asWinningTile=true`）：无 `gang` 事件、有 `hu`、零和；注意 `finishMahjong` 附带查叫/花猪事件时按事件账零和与关键条目断言。
- 荒庄组合：variant 用 `xlch_hz` + `endReason='wallEmptyWithHu'`（或明确 xzdd `wallEmpty` 语义，避免 `finishMahjong` 默认归因与真实 `checkFinished` 不一致）；花猪忽略红中、查叫（`tingIncludesRedDragon` 双向 + `asWinningTile=false` 只胡红中按未听）、退税（未听/花猪退杠）、`huazhuMode='burn48'`；含红中胡 + 杠 + 花猪 + 查叫 + 退税的组合事件账零和。
- `passedHu` 过水（`tileType=31`）在结算不产生额外事件（动作层已写）。

- [x] Step 1: 写测试并运行 `npm -C packages/shared test -- src/mahjong/hz-s3-settle.test.ts`（先确认失败/缺失夹具或通过）。
- [x] Step 2: 必要时最小修复，跑绿 + `npm -C packages/shared test -- src/mahjong/settle.test.ts src/mahjong/hz-ting-settle.test.ts src/mahjong/tdh src/mahjong/sx` + lint + `npm -C packages/shared run build`。
- [x] Step 3: Commit `test(shared): 红中交互结算与花猪/查叫/退税组合零和`（如有修复用 fix）。

### Task 4: 视图 `claimsForMe` / 抢杠候选 / 听牌端口 / 缓存契约

**Files:**
- Test: 新增 `packages/game-service/test/mahjong-hz-s3-view.test.ts`
- 生产代码预期不改（`view.ts` 已用 shared 门控与缓存）；如发现漂移最小修复。

**测试点（对 `@fight-the-landlord/shared` partial mock `tingResult`/`isTing` 计次，沿用 S2 `vi.fn(actual.*)`、计次前 `mockClear()`）：**
- 默认（`discardHuable=false`）真实红中弃牌：`applyMahjongAction` 后无窗口/next 摸牌/`pendingClaims=null`/`passedHu` 不变；视图 seat 无红中 hu/peng/gang；与共享 `claimCandidates`/`checkHu`/`canPeng`/`canGangFromDiscard` 交叉断言。
- `discardHuable=true` 真实红中弃牌：开窗口；`claimsForMe` 含 `hu`（红中、fan）与 `pass`；seat 手有 2/3 红中时无 `peng`/`gang`（`discardMeldable=false`）。
- 伪造默认窗口 candidates=[1] 且 seat1 可胡红中 ⇒ `claimsForMe=[{claim:'pass'}]`；伪造 3 红中手牌窗口 ⇒ 无 peng/gang。
- 抢红中杠 view：`meldable=true` 红中碰 + 手牌红中 play 阶段 `claimsForMe` 含红中 `gang`（默认 `meldable=false` 不含）；真实 `addedGang` 抢杠窗口 seat1 `claimsForMe` 含 `hu`/`pass`。
- 默认门控补充：普通数牌碰 + 手牌同牌 play 阶段 `claimsForMe` 仍含补杠候选；红中暗杠按钮不出现（`counts` 仅 0..26）；红中补杠 `!meldable` 隐藏。
- `asWinningTile=false`：当前玩家摸红中 14 张手牌，默认 `claimsForMe` 含 `hu` 红中，关闭时不含；`tingTiles/tingSeats` 对只胡红中手牌在 `tingIncludesRedDragon=false`/`asWinningTile=false` 双向一致（补齐 `tingTiles===[]`）。
- 缓存：同一 session 对象 `version += 1` 前后 spy `tingResult` 重算（计次前 `mockClear()`；断言四川/hz 不调用 `isTing` 前也 `mockClear()`）；`applyMahjongAction` 红中兜底弃牌新对象 `version` 增 1 且新视图反映新弃牌/手牌（clone 路径不作为版本键单独证据）。

- [x] Step 1: 写测试；先 `npm -C packages/shared run build` 确保 dist 最新；运行 `npm -C packages/game-service test -- test/mahjong-hz-s3-view.test.ts`（先红/或确认行为）。
- [x] Step 2: 必要时最小修复；跑绿该文件 + `npm -C packages/game-service test -- test/mahjong-hz-view-cache.test.ts test/mahjong-hz-s1.test.ts` + `npm -C packages/shared run build`/game-service lint。
- [x] Step 3: Commit `test(game-service): 红中交互视图/抢杠候选/听牌端口与缓存契约`（如有修复用 fix）。

### Task 5: 客户端 drawOnly / 红中兜底最小同步

**Files:**
- Modify: `apps/client/src/components/table/mahjong/MahjongBoard.vue`（新增 protocol `isHongzhongVariant` import；hline `--last-draw` 金边从 `drawOnly && i===lastDrawIndex` 改为 `lastDrawIndex !== null && i===lastDrawIndex`）
- Test: Modify `apps/client/test/mahjong-board.test.ts`（新增 describe；import `DEFAULT_CHENGDU_HZ_RULES`/`MahjongRulesConfig` 完整规则 helper 构造 `view.mahjongRules`）

**Interfaces（Board 内）：**
```ts
const hzHongzhong = computed(() => {
  const v = props.view;
  if (!v || !isHongzhongVariant(v.variant ?? 'xzdd')) return null;
  if (v.mahjongRules?.preset !== 'chengdu_hz' || !v.mahjongRules.hz) return null;
  return v.mahjongRules.hz.hongzhong;
});
const hzRedFallbackRelax = computed(() => {
  const hz = hzHongzhong.value;
  if (!hz || hz.discardable !== false || !huedXlch.value) return false;
  const draw = props.view?.lastDrawTile;
  return !!draw && draw.s === 4 && draw.r === 1;
});
// drawOnly = lastDrawIndex !== null && !hzRedFallbackRelax
// --last-draw 金边仍按 lastDrawIndex；lockedByDraw 仍按 drawOnly
function isHzRedBlocked(tile: Tile): boolean // play 阶段 && hz.discardable===false && 红中 && hand 含非红中
```
- `onTileClick`：drawOnly 拒绝 → 缺门守卫 → `phase==='play' && isHzRedBlocked(entry.tile)` 拦截（`lackBlockedHint=false; lastClickIndex=-1; return;`）→ 之后的 `emit('select')`/换三张/双击分支。
- `onDiscard`：既有 drawOnly 校验后加 `if (phase.value === 'play' && isHzRedBlocked(tile)) return;`。

- [x] Step 1: 写失败测试：
  - `xlch_hz` 已胡摸红中 + `discardable=false` 手含非红中：红中单击无 `select`、双击无 `discard`；非红中可选中并出牌 emit 非红中；无 `draw-muted`；`--last-draw` 在红中上；选中清理/再点正常。
  - 同规则手仅红中（如 2 红中/4 副露单红中）：红中可选中并出牌。
  - `discardable=true` 保持 drawOnly（仅摸到的红中可点、非红中被拦、有 `draw-muted`）。
  - 普通 play `discardable=false`：含非红中红中点击/双击被拦、非红中可点/双击出牌；手仅红中可点；缺门优先场景原提示/拦截；旧视图 `mahjongRules` 缺少 `hz` 不抛错；换三张 exchange 阶段红中仍可被选择（不被 play 拦截影响）；
  - 选中后规则切换：先以 `discardable=true` 选中红中（同手牌），`setProps` 切到 `discardable=false`（手牌类型不变、selected 保留），再点出牌按钮不应 emit（验证 `onDiscard` 共用守卫）；`isHzRedBlocked` 对 `entry` 做防御判断。
  - 测试用 `DEFAULT_CHENGDU_HZ_RULES` 完整规则 + patch `hongzhong.discardable`；`discardable=true` 夹具必须 `variant='xlch_hz'`/`preset='chengdu_hz'` 避免空断言。
- [x] Step 2: 跑红：`npm -C apps/client test -- test/mahjong-board.test.ts`（预期新用例失败）。
- [x] Step 3: 实现 `MahjongBoard.vue` 最小改动。
- [x] Step 4: 跑绿 `npm -C apps/client test -- test/mahjong-board.test.ts` + `npm -C apps/client run lint`（vue-tsc）。
- [x] Step 5: Commit `feat(client): 红中弃牌兜底与血流摸红中 drawOnly 最小同步`。

### Task 6: 文档/开闸提示同步 + 代码审查 + 全量验证 + 完成记录/推送部署

**Files:**
- Modify: `docs/games/mahjong.md`（§8 红中段补 S3 行为，并把括号里已完成的 `discardable` 兜底移出未完成列表/标注 S3 已完成；§8 全部 `S3–S7` → `S4–S7`）
- Modify: `packages/shared/src/mahjong/doc-sync.test.ts`（S2 锚点改 `S4–S7` 且 not `S3–S7`；新增 S3 语义锚点，必须选当前旧文不存在的词：`tileType=31`、`已胡摸红中`、`抢杠仅受` 等）
- Modify: `admin/app.js`（仅红中帮助/生效文案 `S3–S7` → `S4–S7`，可注明 S3 交互已就绪；不改表单/字段）
- Modify: `scripts/verify-admin-static.mjs`（断言含 `S4–S7 完成前禁止开启` 且禁止残留 `S3–S7`）
- Modify: `docs/superpowers/plans/deviation-ledger.md`、本 plan 完成记录
- Test: `npm -C packages/shared test -- src/mahjong/doc-sync.test.ts`、`node scripts/verify-admin-static.mjs`

- [x] Step 1: 更新文档/doc-sync 先红（旧锚点 `S3–S7` 断言失败），运行 `npm -C packages/shared test -- src/mahjong/doc-sync.test.ts`。
- [x] Step 2: 实现文档/锚点/admin 文案/静态闸断言；跑绿 doc-sync、`node scripts/verify-admin-static.mjs`；检查无残留 §8 `S3–S7`。
- [x] Step 3: Commit `docs(hz): S3 红中交互文档与开闸提示同步`（或与验证提交分步）。
- [x] Step 4: 派独立 subagent 对本片 diff（基线 `b695588..HEAD`）做代码审查（对照 spec/plan、Critical/Important 必须修+补测、记录审查结论到 spec §9.2/plan）。
- [x] Step 5: 修复 Critical/Important（如有）并补测，跑受影响测试。
- [x] Step 6: 全量验证：
  - `npm -C packages/protocol run build && npm -C packages/protocol test`（若 dist 过期；protocol 未改也跑）
  - `npm -C packages/shared run build && npm -C packages/shared test && npm -C packages/shared run lint`
  - `npm -C packages/game-service test && npm -C packages/game-service run lint`
  - `npm -C apps/client test && npm -C apps/client run lint`（app-endpoint.test.ts 既有环境失败区分记录）
  - `node scripts/verify-admin-static.mjs`、`npm run verify:admin-mahjong-rules`、`npm run verify:admin-hz-rules`（必跑；依赖 protocol build 已先执行）
  - 记录测试数/性能/oracle 结果；确认 `hz-performance` 阈值未放宽。
- [x] Step 7: 更新 spec/plan 完成记录、deviation-ledger（提交 SHA、审查结论、验证证据、已知边界与 S4 建议）；Commit `docs(hz): S3 交互实现完成记录与台账同步`。
- [x] Step 8: 推送 dev（代理失败用 `git -c http.proxy= -c https.proxy= push origin dev`）；部署测试服 `bash scripts/deploy/deploy-dev.sh`（gh 不在 PATH 时按 handoff §5 临时 token 方式，不打印 token、不改配置）；工作区核查：仅既有 `AGENTS.md` 保留未提交修改（全程显式路径 `git add`，不暂存/不覆盖 `AGENTS.md`）。

## 计划审查记录

### 计划对抗审查 v1（独立 reviewer，2026-12-20）

结论：可开工（spec v2 的 B1/H1–H8/L1–L8 均有落点，无阻断）；3 项高 + 7 项低已并入计划：

| 级别 | 编号 | 发现 | 处置 |
|---|---|---|---|
| 高 | H1 | 文档 S3 锚点所选词（`discardHuable`/`xlch_hz`/`asWinningTile`）旧文已存在，改文档前即可通过假绿 | Task 6 钉死旧文不存在锚点（`tileType=31`、`已胡摸红中`、`抢杠仅受`）并断言含 `S4–S7` 且不含 `S3–S7`；同步 doc-sync S2 锚点 |
| 高 | H2 | `asWinningTile=false` 仅门控胡牌张为红中；摸非红中时红中作癞子仍可自摸胡；`autoAction` 自摸判定未校验 `lastDraw.seat` | Review Focus/Task 1 明确摸非红中场景用高 `minFanToHu`/非胡手牌；`lastDraw.seat!==seat` 保持 13 张非胡手牌 |
| 高 | H3 | hz 建局 helper 需 112 张 testWall/`assertMahjongRulesVariant` 拒绝；`discardHuable=false` 负向用例若 `sessionHzRules` 为 null 会假绿 | Review Focus/Task 1/2 明确沿用 S2 模式（`DEFAULT_CHENGDU_RULES`+108 张建局后覆写 variant/rules）、强制 hz variant、配 `discardHuable=true` 正向对照 |
| 低 | L1 | `hu` score event 无 `tile` 字段 | Task 2 改为断言 `players[1].hu?.tile`/`huInfos` |
| 低 | L2 | 客户端缺 `isHongzhongVariant` import、`--last-draw` 条件、`entry` 防御、onDiscard 可触达 | Task 5 Files/步骤补齐 import、`lastDrawIndex !== null` 金边、entry 防御与规则切换 onDiscard 用例 |
| 低 | L3 | 荒庄组合 `finishMahjong` 默认 endReason 与真实 `checkFinished` 不同；抢红中杠结算附带查叫/花猪 | Task 3 明确 `xlch_hz`+`wallEmptyWithHu` 或显式 endReason；按事件账零和与关键条目断言 |
| 低 | L4 | Task 1–3 未显式列 tdh/sx；Task 4 缺普通数牌补杠正例 | Task 1–3 绿命令加 `src/mahjong/tdh src/mahjong/sx`；Task 4 补普通数牌补杠候选正例 |
| 低 | L5 | Task 6 文档 line 206 仍把 `discardable` 兜底列为未完成；工作区干净与 AGENTS.md 矛盾；admin 探针脚本确实存在 | Task 6 写明移出已完成项、仅 AGENTS.md 保留既有修改且显式路径 add、必跑 `verify:admin-mahjong-rules`/`verify:admin-hz-rules` |
| 低 | L6 | view partial mock 计次被取期望值污染；`isTing` 断言前需清 spy | Task 4 明确沿用 `vi.fn(actual.*)` 且每次计次前 `mockClear()` |


## 代码审查记录

### 代码审查（独立 reviewer，2026-12-20，`b695588..842f8e5` 后修复提交 `4f8f536`）

- 结论：无 Critical；3 项 Important 与 5 项 Minor，均已修复/补测（`4f8f536`）：
  - I1 未锁定 `xlch_hz` 非放宽边界（`discardable=false` 且摸非红中）⇒ 补纯函数/动作/auto/timeout/客户端 drawOnly 用例；
  - I2 红中弃牌响应/结算测试只覆盖 `xzdd_hz` ⇒ 补 `xlch_hz` 默认无窗口、开窗胡（`isOut=false`/冻结手牌不收红中/来源弃牌移除）、pass 写 `passedHu`、杠后补红中 transfer/refund 及结算零和；
  - I3 活跃台账 `S3–S7` 残留与 S3 完成记录缺失 ⇒ 更新台账/本计划/spec §9.2；
  - M4 手牌 1 红中 + 外部弃牌/红中副露听红中锁定；M5 错误优先级标题/无缺门红中不在手牌补测；M6 `selfDrawHu`/`autoAction`/`view.claimsForMe` 增加 `lastDraw.seat===seat` 校验与错 seat 负例；M7 客户端 `preset`/`hz`/`hongzhong` 双门控隔离用例；M8 doc-sync 移除旧文已有 `discardHuable` 锚点改为 `不挂 \`gangShootSeq\``。

## 完成记录（2026-12-20）

- 提交：`a83a681`（spec/plan + 对抗审查处置）→ `6439091`（Task1 `canDiscardWithRules` + `discard`/`autoAction`）→
  `363c245`（Task2 红中弃牌响应/抢杠/杠上炮/asWinningTile 测试）→ `5c19439`（Task3 结算/花猪/查叫/退税组合）→
  `0d2c6b0`（Task4 game-service 视图/缓存）→ `af108e5`（Task5 客户端 drawOnly/红中兜底最小同步）→
  `842f8e5`（Task6 文档/doc-sync/admin 开闸文案与静态闸）→ `4f8f536`（代码审查修复）；本完成记录随收口文档提交。
- 实现范围：`lack.ts` 新增 `canDiscardWithRules` 唯一真源；`actions.ts` `discard`/`autoAction` 共用并统一错误与 `lastDraw.seat` 校验；`view.claimsForMe` 自摸 `lastDraw.seat` 校验；`MahjongBoard.vue` hz 双门控最小同步（drawOnly relax、红中兜底拦截、`--last-draw` 保留、play 阶段门控）；文档与 admin 开闸提示改为 `S4–S7`。
- 验证证据（本机，2026-12-20）：
  - protocol build + test：460 passed；shared build + test：767 passed（`hz-performance.test.ts` 固定夹具/阈值未改，单独运行连续通过；全量并发下曾出现 base13 中位数抖动导致 ratio 偶发 >10× 的环境性波动，重跑全量通过）；
  - shared lint、game-service test 342 passed + lint、client test 2226 passed + 2 skipped（既有 `test/app-endpoint.test.ts` `.mjs` SyntaxError 环境性失败，非本次回归）+ client lint（vue-tsc）通过；
  - admin `verify-admin-static.mjs` 878 checks + `admin-config-tabs-probe` / `admin-mahjong-rules-form-probe` / `admin-hz-rules-form-probe` 全过；
  - `hz-oracle.test.ts` / `hz-compact-equivalence.test.ts` 保持全绿（阈值与夹具未改）。
- 暗上线状态：红中两变体种子/探针/默认配置保持 `enabled=false`，**S4–S7 完成前禁止开启**；未改协议/配置/记录 schema/exchange。
- 已知边界：S4 `useInClaims` 副露构造/天然优先消耗/`effectiveType` 匹配/协议值域/记录 schema/客户端副露展示；S5 `meldable`/`discardMeldable` 完整红中字牌副露/暗杠/补杠/杠分/番型及按钮；S6 `exchangeable`；S7 客户端完整交互/后台/探针/完整红中章节/conformance 新 slice。既有缺口登记：`passedHu` 不在摸牌清空；`addedGang` 开抢杠窗口前不校验手牌第 4 张；`ting` 红中候选只数手牌（S5 复核）；红中一炮多响物理弃牌 L-2。
