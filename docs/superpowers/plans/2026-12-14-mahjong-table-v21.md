# 麻将牌桌 v21 布局重构 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 把川麻红金牌桌从 v20 布局整体重构为已获用户确认的 v21 四家扇区布局：统一 124×48 座位牌 + 贴角浮标、固定牌河环（10×2 / 4×5，19+N）、同向副露、听牌固定带、只盖自家河的决策带、出牌常驻右下 + 胡/杠侧栏槽、单一 SeatCallout，并随附 `exchangeResult` 协议小片与紧凑规则摘要。

**Architecture:** 纯几何函数 `mahjong-layout-v21.ts`（逐行移植已通过 135 例自检的 `docs/superpowers/specs/2026-12-14-mahjong-table-v21-geometry.mjs`，并补齐所有嵌套输出在非 base 画布下的缩放）是唯一布局真源；`MahjongBoard.vue` 只按布局 rect 摆放哑组件（River/Meld/Backs/SeatChip/Hub/DecisionTray/PlayActions/SeatCallout），组件不判规则、不造计时器。协议层只增加 `exchangeResult`（仅本人、仅 lack 阶段投影）与 `buildMahjongRuleSummaryCompact`，不动规则引擎/服务端玩法语义。

**Tech Stack:** TypeScript / Vue 3 `<script setup>` / uni-app（H5 目标）/ Pinia-free 哑组件 / Vitest + jsdom / SCSS tokens / Node CDP Playwright Chromium 1243（真浏览器截图）。

**Spec:** `docs/superpowers/specs/2026-12-14-mahjong-table-v21-design.md`（唯一真源；决策表 D1–D20）
**几何原型:** `docs/superpowers/specs/2026-12-14-mahjong-table-v21-geometry.mjs`（135 例 ALL GREEN，设计自洽证据，不是实现保证）
**定稿截图:** `.superpowers/mahjong-v21/shots/*.png`（gitignored）

## Global Constraints

- 纯客户端布局重构 + 随附协议小片；不改规则引擎 / 服务端玩法语义 / 数据库 / admin / 结算面板 / 历史战绩 / 大厅；不改 `MahjongSettlement.vue`、`history`。
- **无新 JS 计时器**：牌桌/组件区禁止 `setTimeout`/`setInterval`（`apps/client/test/animations.test.ts` 执法）；换三张结果用 lack 决策带摘要，不靠 `animationend`/定时器。
- **哑组件 / 零规则判断**：只渲染服务端字段；`activeSeats` 只在对应 `state` 语义下使用；`tingTiles`/`tingSeats` 只在 `state ∈ {play, claim, rob}` 展示（长按看牌型弹层同样门控）；过水提示本片不做。
- **防泄漏**：`exchangeResult.myPick` 仅本人且仅 `state==='lack'` 投影；旧会话缺字段省略；不得进入 settlement / record / robot 视图（`runtime.buildRobotInput` 的 `view` 也要剥离 `exchangeResult`）。
- **`dist` 构建前置（阻断 3）**：`packages/protocol` / `packages/shared` 的 `main/types` 指向 `dist`；`packages/game-service` vitest 无源码 alias，`apps/client run lint` 走 `node_modules → dist/*.d.ts`。改完协议/共享后，任何 game-service 测试、client lint/test/build 前都必须先跑：
  `pnpm -C packages/protocol build && pnpm -C packages/shared build`
  （纯函数单测各自 vitest 会读源码，但跨包验证前仍以重建后的 dist 为准；dist 不入库）。
- **置灰白名单**：删除 Board / River / HandBacks / Tile 全部亮牌 `dim`；「不可交互」不再用视觉 opacity 0.45 表达；仅 `mj__hand-tile--lack-blocked` 与 `mj__hand-tile--draw-muted`（xlch drawOnly 其它牌弱化）两类语义化视觉类，测试精确白名单断言。
- **层叠（固定）**：felt/背景 0 < 牌河/副露 1 < 座位牌/听牌带 2 < 角标浮标 3 < 决策带/侧栏槽 4 < callout/选中上浮手牌 5 < 托管遮罩 6 < 弹层/结算 10；决策带与托管互斥。
- **CSS 缩放两套模型（阻断 6/高 7）**：
  1. 布局 rect 已是 canvas 设计 px 的组件（SeatChip / DecisionTray / PlayActions / Callout / River / Meld / HandBacks / Board 手牌等）：内部设计尺寸用 `calc(Npx * var(--mj-u, 1))`（头像 38 等也用 CSS calc 而不是 JS 固定 px）；根 `.mj` 提供 `--mj-u`。生产 `layoutMetrics` 下 `u` 恒为 1（缩放由 `LandscapeStage transform: scale(k)` 承担），此时 calc 等于固定设计 px，不会双缩放。
  2. Hub：Board `hubStyle` 保留 `width:160px;height:160px;transform:scale(var(--mj-u))` 外置缩放；**Hub 内部一律固定设计 px（禁止再乘 `--mj-u`）**，避免二次缩放。
- **没有裸 hex**：新色值只能进 `uni.scss` token（`ui-tokens.test.ts` / `mahjong-skin.test.ts` 执法）；组件样式禁止裸 `1px`（走 `$ftl-hairline`）与 `em/rem/vw/vh/pt/rpx`（沿用现有源码闸）；`line-height` 用无单位数值。
- **组件样式只能 `@import`**：不能 `@use`（uni-app SCSS 注入限制）。
- 每个任务 TDD：写失败测试 → 跑红 → 最小实现 → 跑绿 → 提交（commit 末尾 `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`）。
- 不夹带无关重构；跨包改动跑对应包测试；每任务后更新本计划勾选。
- 用户最终指示：全量验证通过后推送 dev 并部署测试服；未全量通过不得推送/部署。

## Review Focus

1. **非 base 画布下的嵌套几何（高 5）**：原型只缩放了顶层 rects/hub/角标/playSlots/prompt，`rivers/backs/melds/hand/ting/bannerAnchors` 及顶层 `discard/prompt` 等仍是 base 坐标；实现必须用单一缩放层输出全部字段（含每张 tile 尺寸、pitch/overlap/groupGap/drawnGap/lift、badgeRect、ting.band/bandTop/bandBottom、bannerAnchors），并用「base 输出 * u + offset」遍历断言所有嵌套 rect/尺寸，不能只测几个点。
2. **换三张完成瞬间到 lack 的原子切换 + 重连**：`exchangeResult` 必须在 `startExchange` 清空 `exchangePick` 前写入 session 快照；进入 lack 第一帧即显示摘要，旧会话缺字段整行省略，重连/挂载到 lack 不重播动画；超时自动换牌走同一 `applyMahjongAction('exchange')` 路径。
3. **决策带口径（阻断 1）**：显式裁决并测试：`exchange`/`lack` 阶段「已提交等待」**例外地渲染只读等待式决策带（无按钮）**（D12/D13/§3.4/handoff 明文要求）；`play` 等待他人、`claim/rob` 非我 active、`托管` 时不渲染决策带。测试按六模式真值表逐项锁定。
4. **rob 窗口生产形态（阻断 2）**：服务器 `openClaimWindow` 对抢杠也设 `state='claim'`、`windowId='rob:N'`；Board 定义 `isRob = phase === 'rob' || windowId?.startsWith('rob:') === true`，decisionMode/caption/options/seat 高亮/来源副露高亮都用它；Board 测试用生产形态 `state:'claim', windowId:'rob:1', melds` 断言「抢杠胡 · 来自 X 的杠牌」。
5. **出牌常驻 + 多杠选择器 + busy 防双击**：play 态出牌按钮始终在右下（除 busy/结算/托管），未选牌时 disabled（无牌可提交）；胡/杠竖排槽与出牌并存；多杠点开牌面列表（20×30 牌面 + 牌名）；拒绝自摸/杠不需要「过」。
6. **座位牌角标与昵称省略号**：缺牌始终右上、状态（胡×N > 听 > 托 > 庄，最多 1 枚）右下，36×18 贴角（右溢 8/上溢 6/下溢 4）；长昵称（「江南烟雨客」）单行省略且不撑宽牌面，分数完整千分位不截断；牌内只有头像 38 + 昵称 15/600 + 分数 12（不渲染 delta）；保留 `activeLevel/winner/isOut` 语义样式（D7 座位高亮）。角标只覆盖自己座位牌；听牌/缺牌按相位门控。
7. **入参数值边界（高 11）**：`handCount` 为实际渲染张数（`view.hand.length` / `revealedHands.tiles.length`），显式有限数归一：`Number.isFinite(Number(raw.handCount)) ? max(1, floor(n)) : fallbackCount`（0/负数→1、NaN→fallback、小数 floor）；`drawnSlot` 独立布尔（13→14 过渡为 true；直接挂载 14 张快照无摸牌标记为 false，测试覆盖两种）；副露最多 4 组、尺寸 3/4 归一；牌河 `raw=20` 满格无徽标、`raw>20` 恒 `19+N`、四河同口径；听牌 ≤9 钳 9。
8. **亮牌位置与 no-dim + 既有行为保留（低 18）**：所有座位亮牌渲染在各自手牌位，不替换牌河，亮牌与手牌无 `dim`/disabled 视觉；claim 来源牌仍可点。Board 重写必须保留并适配：claimed 过滤与来源点击 toggle、last-discard 映射、rob 无河牌可点、碰后旧牌不亮、dealEpoch/dealNonce、revealNonce、跨座副露 pop 隔离、hu 金光水位、xlch 摸一打一/已胡过滤、缺门守卫与双击、长按看牌型弹层（ting 门控）、座位 activeLevel/winner、四家副露 highlight。
9. **动画/源码闸闭环（高 9）**：DecisionTray 的 claim/rob 按钮挂 `anim-claim-pulse`（麻将唯一 infinite）；删除 HuBanner 时同步删除 `.anim-hu-banner` 与改测 SeatCallout `.anim-callout-pop`（独立规则/backwards/reduced-motion/无 infinite）；animations.test 的组件硬引用与 mahjong-skin 必选清单在 Task 4/5 内同步更新，不留红态到 Task 6；新 `.anim-callout-pop`/`.anim-decision-in` 进 reduced-motion 清单；新花色 token 进 `uni.scss` 且无裸 hex/裸 1px；异步动画降级由下一版 view 出队，不造计时器。

---

### Task 1: 协议随附片 `exchangeResult` + 紧凑规则摘要

**Files:**
- Modify: `packages/shared/src/mahjong/session.ts`、`packages/shared/src/mahjong/actions.ts`
- Modify: `packages/protocol/src/mahjong/types.ts`、`packages/protocol/src/validate.ts`、`packages/protocol/src/mahjong/rule-summary.ts`
- Modify: `packages/game-service/src/games/mahjong/view.ts`
- Test: `packages/shared/src/mahjong/session.test.ts`、`packages/shared/src/mahjong/actions.test.ts`
- Test: `packages/protocol/src/mahjong/mahjong.test.ts`、`packages/protocol/src/mahjong/rule-summary.test.ts`
- Test: `packages/game-service/test/mahjong-exchange-result.test.ts`（新增）
- Modify: `packages/game-service/src/games/mahjong/runtime.ts`（`buildRobotInput` 的 `view` 剥离 `exchangeResult`）
- Modify: `tools/conformance/src/lib/assert.ts`（新增有判别力的 `assertExchangeResultIsolation` 纯函数）、`tools/conformance/src/lib/mahjong-driver.ts`（捕获 4 座 lack 视图 + 记录每座提交 picks）、`tools/conformance/src/slices/slice-36-mahjong.ts`（交换往返与防泄漏断言）
- Test: `tools/conformance/test/assert-exchange-result.test.ts`（新增纯函数单测）

**Interfaces:**
- `packages/protocol/src/mahjong/types.ts`:
  ```ts
  export const MAHJONG_EXCHANGE_RESULT_DIRECTIONS = ['clockwise', 'counterclockwise', 'opposite'] as const;
  export type MahjongExchangeResultDirection = (typeof MAHJONG_EXCHANGE_RESULT_DIRECTIONS)[number];
  export interface MahjongExchangeResult { direction: MahjongExchangeResultDirection; myPick: Tile[]; }
  // MahjongPlayerView 增加可选字段：
  exchangeResult?: MahjongExchangeResult;
  ```
- `packages/shared/src/mahjong/session.ts`:
  ```ts
  export interface MahjongExchangeResultSnapshot { direction: ExchangeDirection; picks: Tile[][]; }
  // MahjongSession 增加可选字段：
  exchangeResult?: MahjongExchangeResultSnapshot;
  ```
  `ExchangeDirection` 从 `./exchange` 导入（注意避免循环：exchange.ts 目前只 import protocol，不 import session，可安全导入）。
- `packages/shared/src/mahjong/actions.ts`:
  - `cloneSession` 深拷贝 `exchangeResult`（`picks` 数组与每张 tile 新建；旧 session 无字段时不添加 key）。
  - `startExchange(s, random)`: 在 `exchangeHands(...)` 成功后、清空 `s.players[seat].exchangePick` 之前写入：
    `s.exchangeResult = { direction, picks: picks.map(p => p.map(t => ({ ...t }))) }`；然后照旧清空 picks、写 `s.exchangeDirection`、切 `state='lack'`/`windowId='lack'`。
  - 旧会话缺字段兼容：所有读取点用可选链；超时自动换牌经 `applyMahjongAction` 的 `exchange` 分支 → 同一 `startExchange` 路径，无需特判。
- `packages/game-service/src/games/mahjong/view.ts`:
  - `buildMahjongView(session, seat)` 当 `session.state === 'lack' && session.exchangeResult` 时输出
    `exchangeResult: { direction, myPick: session.exchangeResult.picks[seat]!.map(t => ({ ...t })) }`（逐张拷贝防共享引用），否则不带该 key（离开 lack 即消失；其他座不投）。
  - 不投影到 record / settlement；`runtime.buildRobotInput` 构建 `view` 后复制并 `delete view.exchangeResult`，确保 robot 的 `view` 与 `features` 均无 `exchangeResult`/`myPick`（测试同时断言 `robot.view` 与 `robot.features`）。
- `packages/protocol/src/validate.ts` `assertMahjongPlayerView`:
  - `if (v.exchangeResult !== undefined)`: 必须 `v.state === 'lack'`；必须对象；`direction` 必须 `=== 'clockwise' | 'counterclockwise' | 'opposite'`（拒绝 `'random'`）；`myPick` 必须数组长度 3、每项 `assertTile`、3 张同一 `s`；路径 `${path}.exchangeResult`。
- conformance 防泄漏（阻断 4）：
  - **不**把 `exchangeResult` 加入全局 `LEAK_KEYS`（本人 lack 视图合法携带；`exchangePick` 仍保留在 LEAK_KEYS）。在 `assert.ts` 导出有判别力纯函数：
    ```ts
    export interface ExchangeResultIsolationInput {
      views: Array<{ seat: number; state: string; exchangeResult?: { direction?: unknown; myPick?: unknown } }>;
      submittedPicks: Map<number, TileLike[]>;
    }
    export function exchangeResultIsolationViolations(input: ExchangeResultIsolationInput): string[]
    ```
    规则：恰 4 座视图且 seat 0..3；每座 `state==='lack'`；每座必须恰有 `exchangeResult` 且 `direction` ∈ 三值、四座 `direction` 相同、`myPick` 长度 3 同花色且 multiset 等于 `submittedPicks.get(seat)`；任何视图 JSON 不得含 `"exchangePick"` 或 `"picks"`。空数组 = 通过。给该函数写正/负对照单测（`tools/conformance/test/assert-exchange-result.test.ts`）。
  - `mahjong-driver.ts`: `playMahjongToEnd` 在循环中抓取每个客户端首次 `state==='lack'` 视图（`lackViews: MahjongPlayerView[]`，每座一条）并记录每座成功提交的 exchange tiles（`exchangePicks: Map<number, Tile[]>`），随 `MahjongOutcome` 返回；slice-36 在 ③ 之前/之后调用 `exchangeResultIsolationViolations` 断言空数组，并断言 deal 视图无 `exchangeResult`、final 视图无 `exchangeResult`、record 无 `exchangeResult`，继续 `assertNoLeak`。
- `packages/protocol/src/mahjong/rule-summary.ts`:
  ```ts
  export function buildMahjongRuleSummaryCompact(
    rules?: MahjongRulesClientView,
    variant: MahjongVariant = DEFAULT_MAHJONG_VARIANT,
  ): string
  ```
  - 无 `rules` ⇒ 用 `mahjongRulesClientView(DEFAULT_CHENGDU_RULES)` 生成（从 `./rules` 导入默认成都规则；`variant` 只影响参数形状兼容，不改变规则字段）。
  - 单行，` · ` 连接：`封顶 ${fanCap} 番`、`换三张` / `不换三张`、自摸短句（`addFan`→`自摸加番`；`addBase`/`addPoint`→`自摸加底`；`none`→`自摸无加成`）、直杠短句（`contract`→`点杠花(放炮)`；`everyone`→`点杠花(家家有)`）、`命名番表` / `加法番表`。
  - 默认成都：`封顶 6 番 · 换三张 · 自摸加底 · 点杠花(放炮) · 命名番表`。
  - 不得含 `\n`；与 `buildMahjongRuleSummary` 不共享第二套文案真源（仅该函数生成）。
- `tools/conformance/src/lib/assert.ts`: 新增并导出
  `assertNoForeignExchangeResult(view: { seat?: unknown; exchangeResult?: unknown }, where: string): void`——若 `view.exchangeResult` 存在，要求 `view.seat` 明确（仅本人视图可带）；对非本人断言由切片按座对比。`slice-36-mahjong.ts` 在换三张完成后对 4 座视图断言：本人 `exchangeResult.direction` 存在于三值、`myPick` 等于本人提交的 3 张（集合相等）、非本人视图无 `exchangeResult` key。

- [x] **Step 1: 写失败测试（协议/共享/视图/紧凑摘要）**
  - `session.test.ts`：`startExchange` 后 `session.exchangeResult = { direction, picks }` 且 picks 等于各座提交；`cloneSession`（经一次后续 `lack` 动作）深拷 picks/tiles，原 session 不受影响；旧 session 无 `exchangeResult` 字段时经 `applyMahjongAction` 正常推进且不凭空长出旧值。
  - `actions.test.ts`：4 座提交 exchange 的最后一步触发 `startExchange` 写入快照；超时自动换牌路径（`autoExchangePick` 驱动的超时推进函数，现有测试夹具）同样写入 `exchangeResult`；`exchangeThreeEnabled=false` 时无 `exchangeResult`。
  - `types.ts`/`validate` 测试（放 `mahjong.test.ts`）：`exchangeResult` 合法通过；`direction: 'random'` / 缺 `direction` / `myPick` 长度 2 或 4 / 不同花色 / 非法牌面 均抛 `ProtocolError`；缺省字段通过。
  - `game-service` 测试：`buildMahjongView` 在 `state='lack'` 时座 s 只得到自己的 `myPick`（对象引用不等于 session 内 picks），其余 3 座不串、四座方向一致；`state='play'` 后无 `exchangeResult`；旧会话缺字段无 key；`buildMahjongRecord`、`runtime.buildRobotInput().features`、`runtime.buildRobotInput().view` 均无 `exchangeResult`/`myPick`。
  - `rule-summary.test.ts`：默认成都紧凑串精确等于上值；`selfDrawMode` 四值与 `directGangMode` 两值分支；`exchangeThreeEnabled=false` 含 `不换三张`；`scoringPolicy='additive'` 含 `加法番表`；无 `\n`；有/无 rules 参数均可调用且 deterministic。
  - `tools/conformance/test/assert-exchange-result.test.ts`：正样本（4 座 lack 视图各自 myPick 等于提交 picks、方向一致）违例空；负样本（缺字段、direction random、myPick 不等于提交、非 lack、泄漏 `"exchangePick"`/`"picks"`、重复座位）各自产生非空违例。
- [x] **Step 2: 跑红**：`pnpm -C packages/protocol test -- mahjong/rule-summary mahjong/mahjong.test`、`pnpm -C packages/shared test -- src/mahjong/session.test.ts src/mahjong/actions.test.ts`、`pnpm -C packages/game-service test -- test/mahjong-exchange-result.test.ts`、`pnpm -C tools/conformance test`（预期新断言失败/类型缺失）。
- [x] **Step 3: 最小实现**：按 Interfaces 依次改 types → validate → session → actions → view → runtime(view 剥离) → rule-summary → conformance assert/driver/slice。
- [x] **Step 4: 跑绿（先重建 dist）**：
  `pnpm -C packages/protocol build && pnpm -C packages/shared build`
  然后 `pnpm -C packages/protocol test`、`pnpm -C packages/shared test`、`pnpm -C packages/game-service test -- test/mahjong-exchange-result.test.ts`、`pnpm -C tools/conformance test`、`pnpm -C tools/conformance lint` 全绿。
- [x] **Step 5: Commit**：`feat(mahjong): exchangeResult 协议随附片 + 紧凑规则摘要`（带 attribution）。

---

### Task 2: 几何 v21 纯函数 + riverWindow 19+N

**Files:**
- Create: `apps/client/src/game/mahjong-layout-v21.ts`
- Modify: `apps/client/src/game/mahjong-claims.ts`（`riverWindow` 默认 20 格 / 19+N）
- Create: `apps/client/test/mahjong-layout-v21.test.ts`
- Modify: `apps/client/test/mahjong-claims.test.ts`（riverWindow 段）
- Keep: `mahjong-layout-v3.ts` 与 `mahjong-layout-v3.test.ts` 不动（直到 Task 3 切换后按需保留；生产只引用 v21）。若 Task 3 确认无引用，可保留为历史纯函数不删（不改无关文件）。

**Interfaces:**
- `mahjong-layout-v21.ts` 导出：
  ```ts
  export interface Rect { left: number; top: number; width: number; height: number; }
  export interface Point { x: number; y: number; }
  export interface TileSizeV21 { w: number; h: number; }
  export interface SeatLoadV21 {
    discards: number;
    meldSizes: number[];
    handCount: number;
    drawnSlot: boolean;
    revealed?: boolean;
  }
  export interface TableInputV21 {
    self: SeatLoadV21;
    top: SeatLoadV21;
    left: SeatLoadV21;
    right: SeatLoadV21;
    tingCount?: number;
  }
  export interface RiverLayoutV21 {
    rect: Rect; tileW: number; tileH: number; cols: number; rows: number; gap: number;
    raw: number; windowStart: number; windowCount: number; badgeCount: number;
    latestIndex: number; badgeCell: number; badgeRect: Rect | null;
  }
  export interface MeldLayoutV21 {
    rect: Rect; tileW: number; tileH: number; overlap: number; groupGap: number;
    axis: 'row' | 'column'; sizes: number[];
  }
  export interface SeatPlateRects { top: Rect; left: Rect; right: Rect; self: Rect; }
  export interface CornerBadgesV21 { lack: Rect; status: Rect; }
  export interface TableLayoutV21 {
    u: number; offsetX: number; offsetY: number;
    rects: Record<string, Rect>; // 含 bar/topPlate/leftPlate/rightPlate/selfPlate/topBacks/topMeld/
      // leftBacks/rightBacks/leftMelds/rightMelds/topRiver/ownRiver/leftRiver/rightRiver/hub/hand/selfMeld/
      // ting/discard/playSlot1/playSlot2/calloutTop/calloutLeft/calloutRight/calloutSelf/prompt
    hub: { rect: Rect; left: number; top: number; width: number; height: number; cx: number; cy: number; r: number; compact: boolean };
    rivers: { top: RiverLayoutV21; own: RiverLayoutV21; left: RiverLayoutV21; right: RiverLayoutV21 };
    seatPlates: SeatPlateRects;
    cornerBadges: { top: CornerBadgesV21; left: CornerBadgesV21; right: CornerBadgesV21; self: CornerBadgesV21 };
    backs: {
      top: { rect: Rect; tileW: number; tileH: number; gap: number; count: number };
      left: { rect: Rect; tileW: number; tileH: number; pitch: number; count: number };
      right: { rect: Rect; tileW: number; tileH: number; pitch: number; count: number };
    };
    melds: { self: MeldLayoutV21; top: MeldLayoutV21; left: MeldLayoutV21; right: MeldLayoutV21 };
    hand: { rect: Rect; tileW: number; tileH: number; gap: number; drawnGap: number; count: number; drawnSlot: boolean; meldGap: number; lift: number; revealed: boolean };
    ting: { rect: Rect; tileW: number; tileH: number; cols: number; rows: number; band: Rect; bandTop: number; bandBottom: number; labelSide: 'left' };
    prompt: Rect; discard: Rect;
    playSlots: { first: Rect; second: Rect };
    callouts: { top: Rect; left: Rect; right: Rect; self: Rect };
    bannerAnchors: { top: Point; left: Point; right: Point; self: Point };
    checks: string[];
  }
  export const MAHJONG_TABLE_TOKENS_V21: Readonly<Record<string, number>>;
  export function mahjongTableLayoutV21(W: number, H: number, input: TableInputV21): TableLayoutV21;
  ```
- 几何常量/算法逐条照原型 `2026-12-14-mahjong-table-v21-geometry.mjs` 的 `T` 与 `layoutBase`（1334×750 base）：
  - normalize：`discards ≥ 0 floor`；`meldSizes` 取前 4 组，`Number(n)>3 ? 4 : 3`（非正数/NaN 归 3，与原型一致）；`handCount`：`const n = Number(raw.handCount); const handCount = Number.isFinite(n) ? Math.max(1, Math.floor(n)) : fallback`，fallback `max(1, 13-3*melds.length)`（0/负数→1、NaN/undefined→fallback、小数 floor）；`drawnSlot = raw.drawnSlot === true`；`revealed = raw.revealed === true`。
  - 接口字段全部与原型一致（flat 字段：`rivers.*.tileW/tileH`、`hand.tileW/H/gap/drawnGap/meldGap/lift`、`backs.*.tileW/H/pitch/gap`、`melds.*.tileW/H/overlap/groupGap`、`ting.tileW/H/band/bandTop/bandBottom`）；`rivers` 键为 `top/own/left/right`（自家河键名 `own`，Board 的 `riverOf` 映射 self→own）。Board/测试一律用这些字段，禁止另起 `hand.tile` 等别名。
  - 牌河 19+N：`cells=cols*rows`（上/下 20 格、左右 20 格）；`windowed = raw > cells`；`windowCount = windowed ? min(19, cells-1) : min(raw, cells)`；`badgeCount = windowed ? raw - windowCount : 0`；`windowStart = windowed ? raw - windowCount : 0`；`latestIndex = windowCount>0 ? windowCount-1 : null`；`badgeCell = windowed ? windowCount : null`；`badgeRect` 位于 badgeCell 对应列/行。
  - 手牌宽：`handCount*handTileW + (handCount-1)*tileGap + (drawnSlot ? drawnGap - tileGap : 0)`（即 extra=10）；整组含副露居中；自副露 `y = handBottom - 72`、在手牌左端 gap 14。
  - 其他 rect 全部按原型 §3.1 数值；`checks` 同原型（画布越界 + 实体两两不相交 + prompt 约束 + 牌河容量 + 角标约束 + topPlate/topGroup 间距 + discard 与手牌间隙）。
  - 缩放：`u = min(W/1334, H/750)`（W/H 非法回退 1334×750）；所有输出 rect 用 `round2(ox + x*u)` 等；所有 tileW/tileH/gap/pitch/overlap/groupGap/drawnGap/lift/hub.cx/cy/r/bannerAnchors 同法变换。**base 里算 checks，缩放后再对实际 W/H 做一次 rect 越界检查**（同 v3 约定）。
- `mahjong-claims.ts` `riverWindow(rawCount, visibleCap = 20)`：`visible=min(raw,cap)`；`overflow=raw-visible`；`windowCount = overflow>0 ? max(0, min(19, cap-1)) : visible`；其余字段同旧。

- [x] **Step 1: 写失败测试**
  - `mahjong-layout-v21.test.ts`：从原型内嵌同一组 `CANVASES`（9 档：1334×750、1500×750、1623×750、1778×750、1334×833、1334×1000、1334×1334、2400×1080、2668×1500）与 15 个 `states`（normal/early/mid/top29/noDrawn/afterPeng/selfFourGang/fourMeldsNoDrawn/gangHeavy/overlayWorst/raw20/raw21/revealedSide/oneSideRevealed/revealedGang），断言 `checks === []`（135 例）。
  - 锚点（base 1334×750）：normal 手牌 `189.1..1144.9`；overlayWorst 14 张含摸牌 `147.2..1186.8`；mid 手牌 `332.4..1150.9` + 自副露 `183.1,666 135.4×72`；afterPeng `374.3..1109.1`；fourMeldsNoDrawn 手牌 `1008.5..1080.1`；selfFourGang 手牌 `966.6..1122.0` + 副露 `212.0..` 宽 `740.6`；gangHeavy topGroup `388.2..945.8`；raw20 四河 `windowCount=20,badgeCount=0,badgeRect=null`；raw21 四河 `19+2` + badgeRect 为第 20 格；prompt `{387,454,560,122}`；discard `{1226,658,96,64}`；playSlots `{1226,586,96,64}` / `{1226,514,96,64}`；四座位牌 124×48；四 callout 152×88；角标 36×18（缺右上 y = plate.top-6、状态右下 y = plate.top+height+4-18）。
  - 听牌带：tingCount 0 ⇒ rect 0×0、`bandTop=580`、`bandBottom=625` 恒定；1/6/9 张宽 30/190/286、x=667−w/2、y=580；>9 钳 9。
  - 缩放（高 5）：2400×1080 下 `u=1.44`、`offsetX=239.52`、`offsetY=0`；`2668×1500` 下 `u=2`、offset 0。**遍历式缩放断言**：以 `base = layout(1334,750,state)` 为基准，对 2400×1080 的每个嵌套输出断言 `scaledRect === {left: r2(ox+base.left*u), top: r2(oy+base.top*u), width: r2(base.width*u), height: r2(base.height*u)}`，覆盖 `rects.*`、`rivers.{top,own,left,right}` 的 `rect/badgeRect` 与 `tileW/tileH/gap`、`backs.{top,left,right}` 的 `rect/tileW/tileH/gap/pitch`、`melds.{self,top,left,right}` 的 `rect/tileW/tileH/overlap/groupGap`、`hand.rect/tileW/tileH/gap/drawnGap/meldGap/lift`、`ting.rect/band/tileW/tileH/bandTop/bandBottom`、`seatPlates.*`、`cornerBadges.*`、`prompt`、`discard`、`playSlots.*`、`callouts.*`、`bannerAnchors.*`、`hub` 的 rect/cx/cy/r；抽查 `rivers.own.rect.left`、`rivers.own.badgeRect`、`hand.rect.top`、`backs.left.pitch`、`melds.self.tileW`、`ting.rect.y`、`prompt` 缩放后仍只盖自家河。用 base 输出推导期望值而非手抄舍入常量（自副露宽精确 `72*75/113`）。
  - 防御：非法 W/H 回退 base；负弃牌归零；meldSizes 超 4 组截断、3/4 归一；不修改入参对象；`handCount` 显式有限数归一：0/-3→1、NaN/undefined→fallback、3.9→3、最小 1。
  - `mahjong-claims.test.ts`: `riverWindow(20) => visible20 overflow0 windowCount20 badgeCount0 latest19`；`riverWindow(21) => visible20 overflow1 windowStart2 windowCount19 badgeCount2 latest18`；`riverWindow(29) => visible20 overflow9 windowStart10 windowCount19 badgeCount10 latest18`；`riverWindow(25, 12) => visible12 overflow13 windowStart14 windowCount11 badgeCount14 latest10`（旧用例口径同步）。
- [x] **Step 2: 跑红**：`pnpm -C apps/client test -- mahjong-layout-v21 mahjong-claims`。
- [x] **Step 3: 实现 `mahjong-layout-v21.ts` 与 `riverWindow` 修改**（逐行移植原型 + 全嵌套缩放）。
- [x] **Step 4: 跑绿**：上述测试 + `pnpm -C apps/client run lint`（暂时无引用方，只用 tsc 验类型）。
- [x] **Step 5: Commit**：`feat(mahjong): v21 几何纯函数 + 牌河 19+N 窗口`。

---

### Task 3: v21 组件层（River/Meld/Backs/SeatChip/Hub/Board 接线）

**Files:**
- Rewrite/Modify: `apps/client/src/components/table/mahjong/MahjongBoard.vue`（布局接线、手牌/亮牌/副露兄弟层/听牌门控/角标/顶栏全宽+规则摘要/提示移入 Hub/托管互斥）
- Modify: `apps/client/src/components/table/mahjong/MahjongRiver.vue`（只画弃牌网格 + `+N` + claimed）
- Modify: `apps/client/src/components/table/mahjong/MahjongHandBacks.vue`（去 `dim`；支持 revealed 在牌背位）
- Modify: `apps/client/src/components/table/mahjong/MahjongMeld.vue`（如需支持 layout 尺寸/方向；去无谓变化）
- Rewrite: `apps/client/src/components/table/mahjong/MahjongSeatChip.vue`（统一 124×48 + 角标浮标 + 昵称省略号）
- Rewrite: `apps/client/src/components/table/mahjong/MahjongHub.vue`（160×160 内部重做 + 仅 play 指针）
- Modify: `apps/client/src/components/table/mahjong/MahjongTile.vue`（删除 `dim` 与 `disabled` opacity 0.45 视觉）
- Tests: rewrite `mahjong-board.test.ts`、`mahjong-river.test.ts`、`mahjong-seat-chip.test.ts`、`mahjong-hub.test.ts`、`mahjong-hand-backs.test.ts`、`mahjong-tile-meld.test.ts`（相关段）

**Interfaces:**
- **River** props 精简为：`discards: Tile[]`、`direction`、`tileW/tileH/gap/cols/rows`、`interactive`、`windowStart`、`windowCount`、`latestIndex`、`badgeCount`、`badgeRect`（河内局部坐标，Board 用 `localRect` 换算）、`claimSourceIndex`、`filterTileType?`（保留兼容可选）。删除 `melds`/`meldTileW` 等/`revealed`/`meldAxis`/`revealNonce`/`meld-pop-done`/`claimSourceMeldKey`。模板只渲染窗口弃牌网格 + `latest` 高亮 + `claimSourceIndex` 描边/点击 + `+N` 徽标（定位 `badgeRect` 中心）。**CSS 口径（低 14）**：根 `.mj-river` 为 `position: relative; display: block; width/height:100%`；网格 `.mj-river__grid` 绝对定位 `inset: 0; display: grid; grid-template-columns: repeat(cols, tileW); grid-auto-rows: tileH; gap: gap; align-content: center; justify-content: start`（19 张 + 第 20 格徽标按 `badgeRect` 绝对定位居中；不再居中网格/不再 `--badged` 顶对齐特判）。测试断言网格 style 的列/行/gap、宽高铺满，以及 19 张 + 徽标中心 = `localRect(badgeRect, riverRect)` 中心。
- **Board 布局接线**：
  - `loads = computed<TableInputV21>`：
    - 每座 `meldSizes = view.melds[seat].map(m => m.tiles.length)`；
    - `discards = visibleBySeat[seat].length`；
    - `handCount`：self = `shownRevealedHand ? shownRevealedHand.tiles.length : displayTiles.length`；其他座 = 若 `revealedHands` 有该座则 `revealed.tiles.length`，否则 `view.cardCounts[seat]`（下限 1）；
    - `drawnSlot`：self = `!shownRevealedHand && displayTiles.some(e => e.drawn)`；其他座 false；
    - `revealed`：对应座是否有亮牌。
    - `tingCount = tingVisible ? tingTiles.length : 0`，`tingVisible = phase ∈ {'play','claim','rob'}`。
  - 模板：
    - 顶栏 `.mj__bar` 全宽页面层（非 `rectStyle(layout.rects.bar)`）：高度 `calc(64px * var(--mj-u))`，左右 padding 按 u 缩放；中间渲染 `compactRules`（`buildMahjongRuleSummaryCompact(view.mahjongRules, view.variant ?? 'xzdd')`）；点击打开板内规则弹层（渲染 `buildMahjongRuleSummary(...)` 全文，`pre-wrap`，z-index 10，无计时器）。
    - 绒面 `.mj__felt` 全屏：`inset: 0`，radial-gradient 铺满（使用现有 felt 色），内圈金线 `.mj__felt-line` 全屏 `inset: calc(12px * var(--mj-u))`；不再有 offset/base 框。
    - 座位牌：四座都用统一 `MahjongSeatChip`（124×48），带 `avatar=38`，位置用 `rectStyle(layout.seatPlates.*)`；`z-index:2`。角标浮标由 Board 用 `layout.cornerBadges[slot]` 单独渲染（`.mj__badge`，z-index 3，36×18 缩放后尺寸）：
      - 缺：`lackSuit !== null` 时显示 `缺${MAJONG_SUIT_NAMES[suit]}`，class `mj__badge--lack mj__badge--wan|tong|tiao`；
      - 状态：优先级 `胡(×N) > 听 > 托 > 庄`，最多 1 枚；`huCount > 1` 文案 `胡×N`；听仅 `tingVisible && tingSeats.includes(seat)`；class `mj__badge--status mj__badge--hu|ting|trustee|dealer`，文案同。
    - 对手牌背/亮牌：`MahjongHandBacks` 按 `layout.backs.{top,left,right}` 的 rect/tile 尺寸/pitch/gap 渲染；`revealed` 时传 `{tiles,huTile}`（不传 dim），`count` 传 `revealed ? 0 : cardCounts[seat]`（组件里 revealed 渲染 tiles）；顶部/左右家方向沿用现有映射。
    - 副露兄弟层（D17）：Board 对四座渲染 `layout.melds.{self,top,left,right}.rect` 定位的容器（z-index 1），内部按 `sizes` 分组渲染 `MahjongMeld`：
      - self/top：`axis:'row'`，容器 flex row，组间距 `groupGap`，方向 `'my'`/`'top'`，tileW/H=layout meld 值，overlap；
      - left/right：`axis:'column'`，容器 flex column，方向 `'left'/'right'`，`vertical=true`；四座副露 tileW/H/overlap/groupGap 一律取 `layout.melds.<seat>` 的值（左/右为 36.4×0.65 等缩放后值，不硬编码另一种尺寸）；
      - `pop` 增量标记沿用 `newMeldKeySet`，`highlight = claimSrc.claimSourceMeldKey != null && meldKey(seat,m) === claimSrc.claimSourceMeldKey`；`pop-done` 清标记。
    - River 四座用 `layout.rivers.{top,own,left,right}.rect` 与对应 `riverProps`（不含副露/亮牌）；`claimSourceIndexFor` 仍按 `river.latestIndex`；`badgeRect` 传 `localRect(river.badgeRect, river.rect)`。
    - Hub：`MahjongHub` 传 `:wall-count :seconds :phase="hubPhase" :status-text :ended-text :flash-key :pointer-dir`；`pointerDir` 仅 `phase === 'play'` 时按 `currentPlayer` 映射到 `'top'|'left'|'right'|'self'`，否则 null。`huFlashKey`/`flash-done` 保留。删除 `hubSeats` 计算与 `seats` prop。
    - 听牌：仅 `tingVisible && tingTiles.length > 0` 渲染标签（`听 N 张`，挂 layout.ting 行左侧 8u、垂直居中）与 grid（`layout.ting.tileW/tileH` 尺寸）；`layout.ting.cols` 由 layout 给出，渲染 `tingTiles.slice(0,9)`。
    - 手牌：`displayTiles` 逻辑保留；`handStyle` 用 `layout.hand.rect` + gap；摸牌包裹层 `marginLeft = layout.hand.drawnGap - layout.hand.gap`、尺寸 `layout.hand.tileW/tileH`；选中 class 上浮 `--mj-tile-lift: layout.hand.lift`；`shownRevealedHand` 渲染 `MahjongTile` 不带 `dim`；`handTileBind`：
      - 不再传 `disabled`（去掉不可交互置灰）；
      - class 保留：`anim-deal-in-radial`、`mj__hand-tile--drawn`、`mj__hand-tile--last-draw`（drawOnly 摸牌金边）、`mj__hand-tile--lack-first`（缺门金边）、`mj__hand-tile--lack-blocked`（非缺门 weak）；新增 `mj__hand-tile--draw-muted` 当 `drawOnly && i !== lastDrawIndex`（其它牌弱化，非禁用视觉）。
    - 手牌提示移入 Hub：删除 `.mj__hand-hint` 模板与样式；`statusText` 扩展：
      - play + amActive + lackBlockedHint ⇒ `先打完${mustDiscardName}`；
      - play + amActive + selected.length === 1 ⇒ `再点一次出牌`；
      - 其余沿用旧状态（ended / exchange / lack / play 等）。
    - 缺少的交互/动作区留到 Task 4（本任务先让 Board 可编译、布局正确、手牌/河/座位/Hub 工作；旧 `MahjongActionBar` 可暂时保留接线直到 Task 4 替换——但在 Task 3 完成时若旧组件与新布局冲突，可先保留最小 ActionBar 调用，Task 4 删除）。
  - **SeatChip**（保留语义样式，高 10）：props 为 `name, balance, isMe?, isOut?, activeLevel?, winner?`（删除 delta 渲染、删除 self 变体/角标/变体类；角标由 Board 渲染）；模板 `avatar-box` 38 + 昵称 + 分数 12（千分位 en-US，不截断；昵称 `flex:1; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis`）；根 100% 撑满布局 rect（`box-sizing:border-box; display:flex; align-items:center; gap:6px; padding:calc(4px * var(--mj-u,1)) calc(6px * var(--mj-u,1)) ...; overflow:hidden`）。头像尺寸用 CSS `calc(38px * var(--mj-u,1))`（不再用 JS 固定 px prop）；昵称 15/600、分数 12 tabular sheen 用 calc(* --mj-u)；`.mj-chip--active-strong`/`--active-line` 金边（D7 四相位座位高亮）、`.mj-chip--me`/`--out`/`--winner` 语义类保留并测试；Board 继续传 `seatActiveLevel(seat)`（claim/rob 我 active strong、来源/杠家 currentPlayer line；play currentPlayer strong；exchange/lack 我 active strong）与 `winner`（ended 时 isOut 或 xlch 已胡）、`isOut`。测试断言牌内只有头像/昵称/分数（无 delta/无角标节点）。
  - **Hub**（固定设计 px，高 7）：props 简化为 `wallCount, seconds, phase, statusText, endedText, flashKey, pointerDir`（删除 currentPlayer/activeSeats/seats）；模板：
    - 圆盘 160×160（现有边框/背景保留；根 `.mj-hub` 由 Board `hubStyle` `width:160px;height:160px;transform:scale(var(--mj-u))` 定位；**内部所有 px 为固定设计 px，禁止 calc(* --mj-u) 二次缩放**）；
    - 内部垂直堆叠居中：倒计时胶囊 `{{seconds}}s`（13px；红色 class `mj-hub__timer--urgent` 当 `seconds > 0 && seconds <= 5`；`anim-mj-urgent` 仅 `phase === 'play' && seconds > 0 && seconds <= 5`，其它相位只变红不脉动）；牌墙数字 34px/800 + `牌墙余牌` 11px；状态 14px bold 最多 6 字超长省略（`Array.from(text)` 取 6 + `…`；`endedText` 优先，≤6 字不变）；行高用无单位。
    - 指针：`pointerDir: 'top'|'left'|'right'|'self'|null` 非空时在盘缘渲染单个三角指针（按方向定位；颜色 `$ftl-color-mj-highlight`）；仅 `phase==='play'` 时由 Board 按 `currentPlayer` 传非空，其余相位恒 null；Hub 不接收 `activeSeats`。
    - 删除四扇形/对角线/66×66 方孔/旧槽/旧徽标 DOM/CSS；删除旧 `seats` 相关计算；保留 `flashKey` 金光覆盖层与 `flash-done`（`anim-mj-hub-flash` 不变）。
  - **HandBacks**：删除 `dim`；revealed 渲染不调 `dim`；`shown` 仍钳 14 但 v21 backs count 来自 layout（顶/侧 backs.count）。左侧/右侧竖列用 `pitch - tileH` 负 margin 保持现有逻辑（pitch 来自布局）。
  - **Meld**：保持现有组件，检查 `vertical` 与 `tileStyle` 在 v21 尺寸下的表现；暗杠金边保留；无需新 props。
  - **Tile**：删除 `dim` prop/class/样式与 `.mj-tile--disabled` opacity；`disabled` prop 可保留但不再产生透明度类（或删除 prop 并删 Board 传参；采用删除 `disabled` prop 与 class，同步测试）。Board 不再传 `disabled`。
  - **Board 源码闸/样式**：z-index 分层写入对应 class：`.mj__felt` z0；河槽/副露槽 z1；座位牌/听牌带 z2；角标 z3；决策带/侧栏槽 z4；callout/选中手牌 z5；托管遮罩 z6；弹层 z10。决策带与托管互斥（`showDecisionTray && !myTrustee` 的测试）。
  - 规则弹层：`.mj__rules` 点击 compact 摘要打开，点击遮罩关闭；源码用 `buildMahjongRuleSummary(view.mahjongRules, variant)`；无计时器。

- [x] **Step 1: 写失败测试**
  - 新/改 `mahjong-river.test.ts`：只渲染窗口弃牌/`+N`/latest/claimSource；不渲染 melds/revealed；点击 emissions；窗口切片；固定 cols/rows 样式；源码闸确认无 `meldAxis`/`revealed`（prop 删除）。
  - 新 `mahjong-seat-chip.test.ts`：统一 plate props 渲染昵称/分数/头像 38；无变体类差异/无角标节点；昵称样式含 ellipsis/nowrap/overflow hidden 且 `min-width:0`；分数千分位完整（`1,234,567`、`—`）；源码无 `dim`/裸 hex/裸 1px；字号 15/600 与 12（可 `calc`）。
  - 新 `mahjong-hub.test.ts`：结构为倒计时胶囊 + 牌墙数字 34/800 + 牌墙余牌 11 + 状态 14（≤6 字省略）；无四扇形/方孔/旧徽标槽；指针仅 `pointerDir` 传入时渲染且方向定位 class；seconds<=5 变红、>5 不变；status 超 6 字截断；endedText 优先；flashKey animationend 行为保留；无 infinite（除白名单），源码无裸 1px。
  - 改 `mahjong-hand-backs.test.ts`：revealed 渲染无 `dim`；普通牌背数量/方向/尺寸/间距；无 dim prop。
  - 改 `mahjong-tile-meld.test.ts`（相关断言）：`MahjongTile` 不再产生 `mj-tile--disabled`/`mj-tile--dim`；暗杠金边/横向纵向叠压仍然正确。
  - 重写 `mahjong-board.test.ts`（v21 部分）：
    - 布局接线：提供 canvas 尺寸时 `layout` 用 v21；座位牌四座 124×48 rect；四河固定 rect/tile 尺寸；副露兄弟层（Board 直接渲染 4 个 `MahjongMeld` 容器，带 layout melds rect，不经过 River）；River 不再收 melds/revealed props；
    - 手牌张数契约：13 无摸牌 / 14 含摸牌（第 14 张 drawn 包裹）/ 碰后 10 无摸牌 / 4 副露 1 张 / 亮牌 14 张；`loads.self.handCount/drawnSlot` 断言通过 layout 结果（例如 13 张 `.mj__hand` 宽、14 张宽含 10u 缝）；
    - 亮牌：Board `shownRevealedHand` 无 dim；左右/顶亮牌渲染在 backs 槽（`MahjongHandBacks` props.revealed 非空、River 仍渲染该座 discards；不替换河）；xlch 已胡仍渲染手牌（原有）；
    - 听牌门控：lack 阶段 `tingTiles` 非空不渲染听牌带/标签、座位无「听」浮标；play/claim/rob 第一帧渲染；听牌带 rect y=580；
    - 角标：四座 lack 浮标位置使用 layout.cornerBadges.lack rect；状态浮标优先级 胡×N>听>托>庄 且最多 1 枚；exchange/lack 无缺不渲染缺浮标；长昵称（`江南烟雨客`）不撑宽（源码/样式断言 + 文本渲染）；
    - 手牌视觉白名单：非我回合手牌无 `mj-tile--disabled`/`mj-tile--dim`；亮牌无 dim；`lack-blocked` 仅非缺门牌；xlch drawOnly 摸牌 `last-draw` 其它 `draw-muted`，无 disabled；
    - 提示移入 Hub：`lackBlockedHint` 时 Hub `status-text` = `先打完万`；选中 1 张时 `再点一次出牌`；无 `.mj__hand-hint` DOM；
    - 顶栏全宽/规则摘要：`.mj__bar` 不带 layout rect inline left/width（源码/样式断言全宽）；渲染 `buildMahjongRuleSummaryCompact` 输出；点击打开全文弹层（含 `【基本规则】`），再点关闭；
    - 托管互斥：`myTrustee` 时托管遮罩存在且无 OperationTray/动作区（待 Task4 后断言决策带不存在）；z-index 分层源码断言；
    - 既有关键行为保留（逐项写测试，禁止静默丢弃）：claimed 过滤/来源点击 toggle/rob 无河牌可点/碰后旧牌不亮/发牌 dealEpoch+dealNonce/亮牌 revealNonce（新亮牌在 HandBacks revealed tiles 上挂 `anim-reveal-in` 错峰，挂载 seed 不播；Board 把 revealNonce 传给 backs）/跨座副露 pop 隔离/hu 金光水位与 reduced-motion change 监听/xlch 摸一打一与已胡过滤/缺门守卫与双击/长按看牌型弹层（弹层内听牌文案也用 `tingVisible` 门控）/座位 activeLevel+winner+isOut/四家副露 rob highlight。
    - **drawnSlot 两种形态（高 15）**：13→14 过渡时 `displayTiles` 含 drawn 包裹、`loads.self.drawnSlot=true`、layout 含 10u 摸牌缝；直接挂载 14 张快照（无 drawnType 推断）时 `drawnSlot=false`、无包裹、手牌仍按 14 张居中——两者都写测试。
    - **statusText 文案（低 16）**：play 我 active：`lackBlockedHint` ⇒ `先打完${mustDiscardName}`（优先）；`selected.length===1` ⇒ `再点一次出牌`；缺门 active 无拦截提示 ⇒ `先打完${mustDiscardName}`（旧「先打缺门万」文案同步更新测试）；默认 `请出牌`。等待态 `等待出牌/等待换三张/等待定缺/等待响应` 等沿用；Hub 统一 6 字截断。
    - **CSS 缩放与 Hub 模型测试（高 7）**：源码闸断言 SeatChip/DecisionTray/PlayActions/Callout/River 等使用 `var(--mj-u` 缩放设计尺寸，而 MahjongHub.vue 样式**不含** `var(--mj-u`（固定设计 px，仅根由 Board scale）；非 base 画布（如 canvas 2400×1080 直接挂载 Board）断言 hand/cornerBadges 位置与 hubStyle transform scale(1.44)。
- [x] **Step 2: 跑红**：`pnpm -C apps/client test -- mahjong-board mahjong-river mahjong-seat-chip mahjong-hub mahjong-hand-backs mahjong-tile-meld`。
- [x] **Step 3: 实现组件 + Board 接线**（暂保留 Task 4 之前的动作区接线方式，若编译冲突可先最小替换为过渡模板，但必须在 Task 4 删除旧组件）。
- [x] **Step 4: 跑绿**：上述测试 + `pnpm -C apps/client run lint`。
- [x] **Step 5: Commit**：`feat(mahjong): v21 几何接线与四家扇区组件（River/SeatChip/Hub/Board）`。

---

### Task 4: 操作区 DecisionTray + PlayActions（claim/rob、exchange/lack、play 侧栏槽）

**Files:**
- Create: `apps/client/src/components/table/mahjong/MahjongDecisionTray.vue`
- Create: `apps/client/src/components/table/mahjong/MahjongPlayActions.vue`
- Delete: `apps/client/src/components/table/mahjong/MahjongActionBar.vue`（及其测试 `apps/client/test/mahjong-action-bar.test.ts` 替换为新组件测试）
- Modify: `apps/client/src/components/table/mahjong/MahjongBoard.vue`（接入 DecisionTray/PlayActions；删除旧 ActionBar 接线；exchange/lack/claim/play 条件）
- Create/Modify: `apps/client/src/game/mahjong-exchange.ts`（方向→目标座/相对方位纯函数）
- Tests: `apps/client/test/mahjong-decision-tray.test.ts`、`apps/client/test/mahjong-play-actions.test.ts`、`apps/client/test/mahjong-board.test.ts`（操作区段）、`apps/client/test/mahjong-exchange.test.ts`

**Interfaces:**
- `apps/client/src/game/mahjong-exchange.ts`:
  ```ts
  import type { MahjongExchangeResultDirection } from '@fight-the-landlord/protocol';
  export function exchangeRecipientSeat(mySeat: number, direction: MahjongExchangeResultDirection): number;
  export function exchangeRecipientLabel(direction: MahjongExchangeResultDirection): '下家' | '上家' | '对家';
  ```
  - clockwise → `(seat+1)%4` / 下家；counterclockwise → `(seat+3)%4` / 上家；opposite → `(seat+2)%4` / 对家。4 座 × 3 方向单测。
- `MahjongDecisionTray.vue`:
  - Props:
    ```ts
    mode: 'claim' | 'rob' | 'exchange' | 'exchangeWait' | 'lack' | 'lackWait';
    options?: MahjongClaimOption[];
    busy?: boolean;
    caption?: string;            // claim/rob 标题文案（Board 组装）
    selectedTiles?: Tile[];      // exchange 3 槽
    selectedCount?: number;      // 已选数量（显示 x/3）
    exchangeReady?: boolean;     // 3 同花才亮确认
    recommendedSuit?: MahjongSuit | null;
    exchangeResult?: MahjongExchangeResult | null; // lack 顶部摘要
    submittedCount?: number;     // exchangeWait: 已交数量
    waitingCount?: number;       // lackWait: 未定数量
    ```
  - Emits: `claim(option)`, `pass()`, `exchange()`, `lack(suit)`.
  - 模板：
    - root `.mj-tray`（`z-index:4`，由 Board 用 `rectStyle(layout.prompt)` 定位，面板底不透明 ≥0.98：`background: rgba($ftl-color-mj-lacquer, 0.985)`）。
    - claim/rob：`caption` 行 + 按钮行；按钮按 `options` 原始顺序渲染（遍历 options，遇 `claim==='pass'` 渲染「过」弱化按钮 emit `pass`，遇 hu/gang/peng 渲染带 20×30 `MahjongTile` 缩略图（`option.tile`）+ 文案 `胡/杠/碰`；胡主按钮金渐变；杠金边；过弱化 ghost；claim/rob 按钮挂 `anim-claim-pulse`（麻将唯一 infinite 动画类，animations.test ⑧ 契约））；所有按钮高 56 设计 px（calc），min-width 84；busy 禁用；无 options 时不渲染按钮行（窗口条件由 Board 保证非空）。
    - exchange：标题「换三张 · 选 3 张同花色的牌」（标题 + 副题），3 个虚线槽（空槽/已选 tile 36×54 缩略图），确认按钮「确认交换」+ 副字「已选 x/3」；`disabled = busy || !exchangeReady`；`anim-decision-in` 入场。
    - exchangeWait：单行文案 `已提交，等待其他玩家… (已交 ${submittedCount}/4)`；无按钮；`anim-decision-in`。
    - lack：若有 `exchangeResult`：顶部摘要行 `换给${exchangeRecipientLabel(direction)} · 我的 3 张换出牌` + 3 张 20×30 小牌面（`MahjongTile`）；下方标题「请定缺 — 选择你要缺的花色」；三个 66px 圆形按钮 万/筒/条（`$ftl-color-mj-suit-wan/tong/tiao` 底色，class `mj-tray__lack--wan/tong/tiao`），推荐项金环 + 「推荐」小标；点击 emit `lack(suit)`；busy 禁用。
    - lackWait：顶部 exchangeResult 摘要（如果存在）+ `等待其他玩家定缺 (未定 ${waitingCount}/4)`；无按钮。
    - 源码闸：无 JS 计时器；无裸 hex；无裸 1px；所有 px 设计值走 calc(px * var(--mj-u, 1))；动画类 `anim-decision-in`。
- `MahjongPlayActions.vue`:
  - Props: `discardStyle: CSSProperties`, `slot1Style`, `slot2Style`, `busy?: boolean`, `selectedCount?: number`, `huOption?: MahjongClaimOption | null`, `gangOptions?: MahjongClaimOption[]`.
  - Emits: `discard()`, `hu(option)`, `gang(option)`.
  - 模板：root `.mj-play`（`pointer-events:none`），子元素：
    - 出牌按钮 `.mj-play__discard` style=`discardStyle`，文案「出牌」，`disabled = busy || selectedCount !== 1`，点击 emit discard；常驻渲染。
    - 胡槽 `.mj-play__slot .mj-play__slot--hu` style=`slot1Style`，仅 `huOption` 非空时渲染，主按钮金渐变，点击 emit `hu(huOption)`；`disabled=busy`。
    - 杠槽 `.mj-play__slot .mj-play__slot--gang` style=`slot2Style`，仅 `gangOptions.length>0` 时渲染；文案「杠」（多杠副字数量）；单击：单杠直接 emit gang；多杠切换选择面板（列表项含 20×30 牌面 + `牌名`（`${r}${MAJONG_SUIT_NAMES[s]}`），点击 emit gang(opt) 并关闭）；options 变化关闭面板；`disabled=busy`。
  - 源码闸：无计时器/裸 hex/裸 1px；z-index 4。
- **Board 条件逻辑**：
  - `visibleClaims` 保留 xlch 过滤（claim/rob 只留 hu/pass；play 杠只留弯杠）。
  - `playHuOption = visibleClaims.find(o => o.claim==='hu') ?? null`；`playGangOptions = visibleClaims.filter(o => o.claim==='gang')`。
  - `playActionsVisible = phase === 'play' && currentPlayer === me && props.interactive && !settlementArrived && !settlementRevealed && !myTrustee`；`amActive` in play is activeSeats includes me (server activeSeats=[currentPlayer]); use `currentPlayer === me` as requested; existing tests may set activeSeats [0]. Keep `currentPlayer===me` and !settlement. Pass `rectStyle(layout.discard)`, `rectStyle(layout.playSlots.first)`, `rectStyle(layout.playSlots.second)`.
  - `isRob = phase.value === 'rob' || props.view?.windowId?.startsWith('rob:') === true`（生产抢杠是 state='claim' + windowId='rob:N'）；`isClaimWindow = phase==='claim' || isRob`（isRob 时按 rob 分支）。
  - `decisionMode` computed（六模式真值表）：
    - `isClaimWindow && visibleClaims.length>0 && amActive && interactive && !settlement && !myTrustee` ⇒ `isRob ? 'rob' : 'claim'`；
    - `phase === 'exchange' && interactive && !settlement && !myTrustee` ⇒ `amActive ? 'exchange' : 'exchangeWait'`（等待式只读带，无按钮）；
    - `phase === 'lack' && interactive && !settlement && !myTrustee` ⇒ `amActive ? 'lack' : 'lackWait'`（等待式只读带可带 exchangeResult 摘要）；
    - 其余（play 非我回合、play 我不 active、claim/rob 非我 active 或 options 空、draw/ended、托管）⇒ null。
  - `showDecisionTray = decisionMode !== null`；`!myTrustee` 保证互斥（托管时不渲染）。
  - `trayCaption`: claim: `${nameOf(sourceSeat)} 打出 ${tileLabel(tile)} · 请响应`（sourceSeat = claimSrc.sourceSeat ?? currentPlayer；tile = claimSrc.tile ?? 来源座最后一张可见弃牌（pass-only 窗口兜底））；rob: `抢杠胡 · 来自 ${nameOf(currentPlayer)} 的杠牌`。`tileLabel(t)` = `${MAHJONG_SUIT_NAMES[t.s]}${t.r}`。
  - 座位高亮（D7）：`seatActiveLevel` 继续覆盖四相位；claim/rob 我 active strong、来源/杠家 line；play currentPlayer strong；exchange/lack 我 active strong；所有座位牌、角标、副露高亮都走同一 `isRob` 判定。
  - `exchangeResultForTray = phase === 'lack' ? (view.exchangeResult ?? null) : null`.
  - `submittedCount = Math.max(0, 4 - activeSeats.length)` (exchange only); `waitingCount = activeSeats.length` (lack only).
  - Events: onTrayClaim(opt) -> existing submit claim/self? DecisionTray only claim/rob/pass/exchange/lack; PlayActions handles play hu/gang. `onTrayPass` emit claim pass. `onTrayExchange` submit exchange selectedTiles. `onTrayLack(suit)` submit lack. `onPlayDiscard` = onDiscard; `onPlayHu(opt)` submit selfDrawHu; `onPlayGang(opt)` submit selfGangAction(opt.tile).
  - exchange 选择中手牌仍可多选（existing logic）；exchangeWait 手牌锁定（handSelectable exchange->amActive false）；lack 手牌 locked（existing handSelectable only play/exchange; lack false）。
  - claim/rob 时出牌按钮隐藏：PlayActions 仅在 phase play 渲染，自然隐藏。
  - 等待他人 play（非我回合）/claim 非我 active/托管：无决策带、无 PlayActions；Hub 显示状态（等待文案在 Hub status）。exchange/lack 已提交等待是唯一等待式决策带例外。
  - 删除旧 `hasActions/actionMode/showPass/onActionBarAction/ActionBarAction` 及 `actionBarStyle`；删除 `actionBarStyle` 对应测试。 
  - 规则摘要弹层与本任务共存（Task3 已加）。
  - **测试闸同步（高 9，本任务内完成，不得留到 Task 6）**：`animations.test.ts` ⑧ 的 `MahjongActionBar.vue` 引用改 `MahjongDecisionTray.vue`（claim pulse 在 DecisionTray）；`mahjong-skin.test.ts` 必选组件清单用 `MahjongDecisionTray.vue`/`MahjongPlayActions.vue` 替换 `MahjongActionBar.vue`；删除旧 `mahjong-action-bar.test.ts`。
- 测试：
  - `mahjong-exchange.test.ts`：4 座×3 方向目标座 = 相对方位映射；label 三值。
  - `mahjong-decision-tray.test.ts`：六模式渲染：
    - claim 4 选项（胡/杠/碰/过）顺序、按钮高 56/min-width 84、胡主按钮、缩略图 20×30 存在于带 tile 选项、过弱化、按钮带 `anim-claim-pulse`；强制胡（3 选项无 pass）不渲染过；点击 emit claim/pass；busy 禁用；pass-only（仅过）仍渲染过 + caption；
    - rob 模式同样渲染选项且 caption 由 prop 呈现（`抢杠胡 · 来自 X 的杠牌`）；
    - exchange 选择：3 槽空/已选 tile 预览、`已选 x/3`、exchangeReady=false 禁用确认、点击 emit exchange；busy 禁用；无计时器源码闸；
    - exchangeWait：文案 `已提交，等待其他玩家… (已交 2/4)`、无按钮；
    - lack：exchangeResult 摘要行含 `换给下家/上家/对家` + 3 张牌面；无 exchangeResult 无摘要行；三圆钮 66px 颜色类、推荐金环+「推荐」标、点击 emit lack(0/1/2)；
    - lackWait：摘要（若有）+ `等待其他玩家定缺 (未定 2/4)`；
    - 源码闸：无裸 hex/1px/计时器；`anim-decision-in` 独立规则/backwards。
  - `mahjong-play-actions.test.ts`：出牌按钮始终渲染（无需 options）、未选/多选 disabled、busy disabled、点击 emit discard；胡槽仅 huOption 存在时渲染且金主按钮、点击 emit hu；杠槽单杠直接 emit、多杠展开牌面列表（20×30 牌面+牌名）且选项变化关闭、busy 禁用；无 pass 按钮；样式使用传入 style。
  - `mahjong-board.test.ts` 操作区段：
    - play 我回合：PlayActions 渲染（出牌 rect 1226,658 等）+ 无 DecisionTray；有胡/杠时对应槽存在；`busy` 时不 emit；
    - claim/rob：PlayActions 不渲染；DecisionTray 出现且位于 layout.prompt rect；按 server options 渲染、强制胡无过；**rob 用生产形态 `state:'claim', windowId:'rob:1'` + 碰副露**，caption「抢杠胡 · 来自 X 的杠牌」+ 来源副露 `highlight` 高亮、无河牌可点；click emit claim/pass 带 windowId；
    - exchange 我 active：DecisionTray exchange；选 3 同花 → 确认按钮可点 emit exchange；我已交（activeSeats 不含我）：exchangeWait 文案含 `已交 3/4`、手牌不可选；exchange/lack 座位无未产生缺/听浮标；
    - lack 我 active：缺牌摘要仅当 `view.exchangeResult` 存在（含方向标签和 3 张牌）、无字段省略；进入 lack 第一帧即呈现（不需等待/计时器）；点击圆钮 emit lack；我已交（lackWait）：等待文案 `未定 n/4`；重连/挂载在 lack 直接渲染（fixture mount at lack + exchangeResult）；
    - 等待他人 play / claim 非 active / `myTrustee`：无 DecisionTray、无 PlayActions；托管遮罩存在；z-index 互斥断言；
    - 旧 ActionBar 引用删除源码闸（Board 不含 `MahjongActionBar`/`.mj-action-bar`）。
- [x] **Step 1: 写失败测试**（上述四个测试文件，先红）。
- [x] **Step 2: 跑红**：`pnpm -C apps/client test -- mahjong-exchange mahjong-decision-tray mahjong-play-actions mahjong-board`。
- [x] **Step 3: 实现 DecisionTray/PlayActions/mahjong-exchange + Board 接线；删除 ActionBar 及旧测试；同步 animations/skin 闸。**
- [x] **Step 4: 跑绿（先重建 protocol/shared dist）**：`pnpm -C packages/protocol build && pnpm -C packages/shared build && pnpm -C apps/client test -- mahjong-exchange mahjong-decision-tray mahjong-play-actions mahjong-board animations mahjong-skin && pnpm -C apps/client run lint`。
- [x] **Step 5: Commit**：`feat(mahjong): v21 决策带/出牌侧栏槽操作区（DecisionTray + PlayActions）`。

---

### Task 5: SeatCallout（合并 HuBanner + 事件大字 + 胡牌张 chip）

**Files:**
- Create: `apps/client/src/components/table/mahjong/MahjongSeatCallout.vue`
- Delete: `apps/client/src/components/table/mahjong/MahjongHuBanner.vue`
- Modify: `apps/client/src/components/table/mahjong/MahjongBoard.vue`（事件队列/seed/出队/胡牌张 chip/四槽渲染）
- Modify: `apps/client/src/styles/animations.scss`（删除 `.anim-hu-banner`/`ftl-hu-banner` 及 reduced-motion 单列规则；新增 `.anim-callout-pop` 独立规则并进 reduced-motion 清单）
- Modify: `apps/client/test/animations.test.ts`（⑨⑩ 改为 SeatCallout `.anim-callout-pop` 的独立规则/backwards/无 opacity/reduced-motion/无 infinite 断言；删除 HuBanner 硬引用）、`apps/client/test/mahjong-skin.test.ts`（必选清单 HuBanner→SeatCallout）
- Tests: create `apps/client/test/mahjong-seat-callout.test.ts`；modify `apps/client/test/mahjong-board.test.ts`（banner/callout 段）

**Interfaces:**
- `MahjongSeatCallout.vue`:
  - Props:
    ```ts
    slot: 'top' | 'left' | 'right' | 'self';
    active: { main: string; sub?: string } | null; // 事件大字（碰/杠/胡/自摸/刮风/下雨 + 番/来源）
    seq?: number;                                   // 事件序号（重触发动画/key）
    huInfos?: MahjongHuInfo[];                      // 该座胡牌历史（chip 常驻）
    ```
  - Emits: `done()`（animationend 匹配 `ftl-callout-pop` 前缀）。
  - 模板：root `.mj-callout` `z-index:5`，布局槽由 Board `rectStyle(layout.callouts[slot])` 定位；`active` 时渲染 `.mj-callout__main`（事件词，大号金色）+ `.mj-callout__sub`（番/来源，小金底）；始终渲染该座胡牌张 chip 区：取 `huInfos` 按座（Board 已按座筛选）取前 3 条，每条显示小牌面（16×24 `MahjongTile` `direction="my"`? 或用对应座位方向？mockup `tileUrl('my'...)`；用 `my` 小牌面）+ `胡 X万` 文本；超过 3 条显示 `+N` chip。若 `active` 与 `huInfos` 同时存在则都显示（callout 槽高 88 设计 px，主字 + sub + chip 需要紧凑；CSS 控制）。无 `active` 且无 `huInfos` 时不渲染可见内容（可返回空/仍占位 pointer-events none）。
  - 动画：`active` 时 root 挂 `anim-callout-pop`（从 scale .9 弹入，一次性，起始可见；关键帧只动 transform、无 opacity:0；`backwards`），animationend emit done；reduced-motion 下动画关闭但内容仍可见，由 Board 下一版 view 出队；组件无计时器、无 `infinite`；样式无裸 hex/1px。
- Board 队列：
  - 统一事件来源：
    - 新增胡（沿用 `seenHuCounts` 每座计数 diff）：`{ seat, main: info.selfDraw ? '自摸' : '胡', sub: info.fan > 0 ? `${info.fan} 番` : '' }`；
    - 新增副露（沿用 `seenMeldKeys`/`meldKey` 增量 + 上一版 peng 判定）：`peng`→`碰`；`angang`→`下雨`；`gang` 且上一版同座同牌型有 peng→`杠`（补杠，沿用 useTableSound 同座同牌判定），否则 `刮风`（直杠）；sub 可为空/或牌名? spec 事件词 + 番/来源; sub 对副露可留空。
  - FIFO 队列 `calloutQueue` + `currentCallout`（含 `seat, main, sub, seq`）；同一时刻只显示一条 `active`（其余槽仅显示各自常驻胡牌张 chip），不双播（删除 HuBanner 独立队列/组件）。
  - 挂载/首个非空 view 只 seed（huInfo 计数与 meld keys），不补播；`settlementRevealed` 清空队列；`reduced-motion` 且 view.version 变化（非同一版本）时 `showNextCallout()`（同现有 banner 逻辑）。
  - 四槽始终渲染 `<MahjongSeatCallout>`（v-if view）：为当前 `currentCallout.seat` 的槽传 `active` + `seq`；所有槽传该座筛选的 `huInfos = view.huInfos.filter(h => h.seat === seat)`（常量 computed 或函数）。注意 `slotOf(seat)` 映射到 `top/left/right/self`；`active` 只在匹配槽出现。长按看牌型弹层内的 `tingTiles.length` 改用同一 `tingVisible` 门控。
  - `bannerAnchors` 布局字段仍存在（向后兼容/测试），但不再用 `translate(-100%)`：callout 槽定位于 rect；可移除 `bannerAnchors` 使用。
  - 事件文案：碰/杠/刮风/下雨/胡/自摸；胡 pill `番`；胡牌常驻 chip（血流同座多条逐张；≤3 + `+N`）。
  - xlch 已胡者亮牌仍显示在手牌位（Task 3 已实现）。
- [x] **Step 1: 写失败测试**
  - `mahjong-seat-callout.test.ts`：props.active 渲染 main/sub；无 active 无 chips 空；chips 按 huInfos 取最多 3 条 + `+N`（4/5 条）；chip 含 16×24 牌面与 `胡 万5` 文本；`anim-callout-pop` + `animationend`（前缀匹配）emit done；无计时器/infinite/裸 hex/1px。
  - `mahjong-board.test.ts` 段：
    - 新胡事件：FIFO 两条依次显示，第二条需等第一条 done；四槽锚点 rect 分别 = layout.callouts.{top,left,right,self}；挂载已有 huInfos 只 seed 不显示事件（但常驻胡牌 chip 显示）；
    - 新副露：新增 peng 显示「碰」；新增 gang 且上一版同座同牌型 peng 显示「杠」；新座同牌直杠显示「刮风」；新增 angang 显示「下雨」；跨座同牌不误判；挂载已有副露不补播但 chips 显示；
    - 胡牌张 chip：血流同座多条 huInfos 全部作为 chip（≤3 + +N）；按 seat 过滤，不串座；
    - reduced-motion：当前事件无 animationend 时下一版 view 出队，同版本重复不出队；settlementRevealed 清空队列；
    - 不再渲染 `MahjongHuBanner` 组件（源码/导入断言），不双播（同一事件只一条 callout）；`.anim-hu-banner`/`ftl-hu-banner` 已从 animations.scss 删除。
- [x] **Step 2: 跑红**：`pnpm -C apps/client test -- mahjong-seat-callout mahjong-board animations mahjong-skin`。
- [x] **Step 3: 实现组件 + Board 队列接线；删除 HuBanner；同步 animations.scss 与 animations/skin 测试。**
- [x] **Step 4: 跑绿**：上述测试 + `pnpm -C apps/client run lint`。
- [x] **Step 5: Commit**：`feat(mahjong): v21 SeatCallout（合并胡 banner 与座位事件 + 胡牌张 chip）`。

---

### Task 6: 样式 token / 动画闸 / 源码闸更新

**Files:**
- Modify: `apps/client/src/uni.scss`（新增花色与徽标 token）
- Modify: `apps/client/src/styles/animations.scss`（新增 `.anim-callout-pop` / `.anim-decision-in` 及 reduced-motion 清单）
- Modify: `apps/client/test/animations.test.ts`（reduced-motion 清单、组件名更新、删除 HuBanner/ActionBar 固定引用改新组件）
- Modify: `apps/client/test/mahjong-skin.test.ts`（扫描组件列表更新：新组件必在、旧组件可不存在；色板白名单）
- Modify: `apps/client/test/ui-tokens.test.ts`（新增 token 结构断言，或放 mahjong-skin）
- Modify: `apps/client/test/mahjong-keys.test.ts` 若需（不变）
- Tests: above + `mahjong-skin.test.ts` 新断言：suit token 存在、组件无裸 hex、无禁用旧色；角标/按钮使用新 token。

**Tokens (uni.scss):**
```scss
/// v21 花色/角标（设计 v21 D19）；仅新增，不改既有 mj-* 值。
$ftl-color-mj-suit-wan: #e25b4a;
$ftl-color-mj-suit-tong: #5a98d4;
$ftl-color-mj-suit-tiao: #55ad68;
$ftl-color-mj-badge-wan-border: #d2705f;
$ftl-color-mj-badge-tong-border: #6ea6dc;
$ftl-color-mj-badge-tiao-border: #64b877;
$ftl-color-mj-ting: #347a80;
$ftl-color-mj-ting-border: #4f9aa0;
$ftl-color-mj-badge-muted: #464646;
$ftl-color-mj-badge-muted-text: #dddddd;
```
（徽标金色沿用 `$ftl-color-mj-status`/`$ftl-color-mj-gold`/`$ftl-color-mj-ink`。）

**Animations:**
- `@keyframes ftl-callout-pop { from { transform: scale(.9) translateY(6px); } to { transform: none; } }`；独立规则 `.anim-callout-pop { animation: ftl-callout-pop .26s $ftl-ease backwards; }`
- `@keyframes ftl-decision-in { from { transform: translateY(10px); } to { transform: none; } }`；独立规则 `.anim-decision-in { animation: ftl-decision-in .18s $ftl-ease backwards; }`
- reduced-motion 整组清单加入 `.anim-callout-pop`（若 Task 5 已加则保留）与 `.anim-decision-in`；`.anim-hu-banner`/`ftl-hu-banner` 在 Task 5 随 HuBanner 删除，不留死类。
- `animations.test.ts` 更新（Task4/5 已同步硬引用；本任务补新类断言）：`.anim-callout-pop` 与 `.anim-decision-in` 必须是独立规则（不得分组，`parseAnimRules` 只捕获最后选择器）、一次性/backwards/无 infinite/起始可见（无 opacity:0）、进 reduced-motion 整组清单；麻将组件唯一 infinite 仍是 `.anim-claim-pulse`（DecisionTray 引用）。
- `mahjong-skin.test.ts`：required list = Board/River/Meld/Tile/Hub/SeatChip/HandBacks/DecisionTray/PlayActions/SeatCallout（≥10）；扫描同一目录；新 token 断言。
- `ui-tokens.test.ts`：追加 `uni.scss` 含 `$ftl-color-mj-suit-wan/tong/tiao` 定义（若该文件已有 mj 相关检查）；确保无裸 hex/裸 1px 仍绿。
- [x] **Step 1: 写/改测试**（先红）。
- [x] **Step 2: 跑红**：`pnpm -C apps/client test -- animations mahjong-skin ui-tokens`。
- [x] **Step 3: 实现 tokens/animations/测试更新**（组件中引用新 token/动画类已在 Task 3-5 写入；本任务补齐缺失并修闸）。
- [x] **Step 4: 跑绿**：上述测试全绿。
- [x] **Step 5: Commit**：`style(mahjong): v21 花色/徽标 token + callout/decision 动画与源码闸`。

---

### Task 7: 全量验证 + H5 真构建与真浏览器截图

**Files:**
- Create (temporary, gitignored/删除): `apps/client/v21-preview.html`、`apps/client/src/v21-preview.ts`（fixture 抄 `mahjong-board.test.ts`，挂载真实 `MahjongBoard`；**必须经真实 `LandscapeStage` 包裹（或注入 `layoutMetrics(innerWidth, innerHeight)` + 同款 `transform: scale(scale)` 的画布容器）**，否则 Board 回退 1334×750、四档视口拍成同一张图（高 8）；`window.__uniConfig.router = { base: '/', assets: 'assets' }`；通过 query 切状态：normal/claim/exchange/lack/hu/selfplay/longname/melds/stress/exchangeResult）
- Create (gitignored): `.superpowers/mahjong-v21/live-shoot.mjs`（复用 `shoot.mjs` CDP 骨架，截图 4 档：1334×750、1623×750、1334×1000、2400×1080；记录 DOM rect 取证（用 `getBoundingClientRect` 与 stage scale 换算回设计坐标）+ 控制台错误数）
- Delete temporary preview files after screenshots; update plan/checkboxes + handoff/deviation ledger if needed.

**Verification commands (Windows Git Bash):**
- 先重建契约包：`pnpm -C packages/protocol build && pnpm -C packages/shared build`
- `pnpm -C apps/client test`（全量，预期全部通过；记录测试文件/用例数）
- `pnpm -C apps/client run lint`（vue-tsc 无错）
- `pnpm -C packages/protocol test`
- `pnpm -C packages/shared test`
- `pnpm -C packages/game-service test`
- `pnpm -C tools/conformance test && pnpm -C tools/conformance lint`
- `pnpm -C apps/client build:h5`（uni build 真构建成功，产出 `dist/build/h5`；控制台无 error）
- 真浏览器：`pnpm -C apps/client exec vite --port 5179 --host 127.0.0.1`（后台）→ `node .superpowers/mahjong-v21/live-shoot.mjs` → 检查截图无破图（broken=0）/无控制台错误；DOM rect 验证（按 stage 缩放折算）：prompt 只盖自家河、discard/playSlots 位置、座位牌 124×48、角标与座位牌贴角、昵称省略号、无溢出；2400 宽屏下有效设计画布为 `layoutMetrics` 输出（不是 `layout(2400,1080)` 的直接 u=1.44 口径）——两者数学等价但预览必须走生产 metrics；
- 相关 conformance 真栈：本机无 `docker` 命令（已核），无法跑 `slice-36-mahjong` 真栈；登记为「未跑（环境缺 Docker）」并在交付报告说明；`tools/conformance test`（含交换防泄漏纯函数单测）+ lint 必须绿。
- `pnpm test`（全仓；或 turbo 强制相关包）确认无回归；
- 最后 `git status` 干净；删除临时 preview 文件；更新本计划所有复选框与审查记录；全量通过后按用户指示推送 dev 并 `bash scripts/deploy/deploy-dev.sh` 部署测试服。

---

## 计划审查记录

（2026-12-14，独立 reviewer 单轮）结论：**阻断 4 / 高 8 / 低 6**；全部处置如下，修订后开工：

### 阻断（已修入计划）
1. **B1 决策带等待态口径矛盾** → 明确裁决：`exchange`/`lack` 已提交等待是唯一例外，渲染只读等待式决策带（无按钮，可带 exchangeResult 摘要）；`play` 等待他人、`claim/rob` 非我 active、托管不渲染。Review Focus 3、Task4 真值表与测试按此锁定。
2. **B2 rob 生产形态识别** → 新增 `isRob = phase==='rob' || windowId?.startsWith('rob:')`；decisionMode/caption/options/高亮统一使用；Board 测试改用 `state='claim', windowId='rob:1'`。
3. **B3 protocol/shared dist 解析陷阱** → Global Constraints 增加「先 build protocol+shared 再跑 game-service/client lint/test/build」；Task1/4/7 验证命令显式加 build 前置；dist 不入库。
4. **B4 conformance 弱断言/缺驱动数据** → 撤掉恒真 `assertNoForeignExchangeResult`；新增 `exchangeResultIsolationViolations` 纯函数（4 座视图 + 提交 picks 校验）+ 正负对照单测；driver 捕获 lack 视图与提交 picks；slice-36 断言；明确**不**把 `exchangeResult` 加入全局 `LEAK_KEYS`（本人 lack 视图合法携带，`exchangePick` 保留禁键），并在交付报告说明该与 spec §3.2 措辞的差异及理由。

### 高（已修入计划）
- **H1 原型嵌套输出未缩放/测试盲区** → 单一缩放层生成全部嵌套输出；遍历式缩放断言覆盖所有嵌套 rect/尺寸/角标/backing/anchor；修正 offsetX=239.52 与精确自副露宽推导。
- **H2 接口字段/键名不一致** → 统一原型 flat 字段与 `rivers.{top,own,left,right}`；Board/测试用同一套字段；侧家副露尺寸取 layout 值不硬编码。
- **H3 CSS 缩放模型冲突** → 明确两套模型：布局 rect 内组件 calc(* --mj-u)；Hub 根外置 scale(u)、内部固定设计 px（样式禁含 var(--mj-u)）并加测试。
- **H4 preview/生产 metrics 口径** → 确认生产 `u` 恒 1、实际缩放由 LandscapeStage scale(k) 承担；preview 必须经 LandscapeStage 或注入 layoutMetrics + 同款 scale；DOM 取证折算 stage scale。
- **H5 ActionBar/HuBanner 删除与动画/skin 闸冲突** → DecisionTray claim/rob 挂 `anim-claim-pulse`；Task4/5 内同步改 animations.test 硬引用与 mahjong-skin 必选清单；删除 `.anim-hu-banner` 与改测 callout 动画，不留红态到 Task6。
- **H6 SeatChip 高亮/赢家/出局丢失** → 保留 `activeLevel/winner/isOut` 语义类与 Board 传参并测试；删除 delta 渲染（遵守 D2 牌内三件）；头像尺寸走 CSS calc。
- **H7 handCount 归一不一致** → 显式有限数归一（0/负数→1、NaN→fallback、小数 floor），测试 0/负数/NaN/小数。
- **H8 robot view 携带 exchangeResult** → `runtime.buildRobotInput` 剥离 view.exchangeResult；测试同时断言 `robot.view` 与 `features` 无该键。

### 低（已采纳/登记）
- **L1 validate 补 state 约束** → `exchangeResult` 仅允许 `state==='lack'`，view myPick 逐张拷贝；补非 lack 拒绝测试。
- **L2 River 固定网格 CSS 口径** → 根 relative block，网格 absolute inset 0 grid align-content center justify-content start；测试网格铺满 + 徽标中心 = localRect 计算值。
- **L3 挂载 14 张 drawnSlot** → 明确 13→14 过渡有摸牌缝、直接挂载 14 无摸牌位；两者写测试。
- **L4 SeatChip/文案/Hub urgent/6 字截断** → delta 不渲染；`先打完X` 文案统一并改旧测试；Hub 红色 `seconds>0 && seconds<=5`、`anim-mj-urgent` 仅 play；状态 6 字截断，`endedText` 优先。
- **L5 长按弹层 tingTiles 门控** → 与 `tingVisible` 共用；phase 变化清 `handHintIndex`（已有）保留测试。
- **L6 Board 既有行为保留清单/笔误/验证流程** → Review Focus 8 列保留清单并在 Task3 测试逐项覆盖；`sex`→`seq`；统一 `view.variant ?? 'xzdd'`；Task7 补 conformance test/lint、Docker 缺失登记、临时文件清理、推送部署步骤。


## 代码审查记录（2026-12-14，独立 reviewer 审 b3b1505b..HEAD，并已合入真浏览器修复）

结论：**需修订（Critical 1 / Important 3 / Minor 5）**；全部处置如下：

### Critical（已修）
- **C1 lack 决策带带 exchangeResult 溢出 560×122** → 定缺态改为紧凑单行 header（摘要缩略图
  16×24 + 标题同行，head 高 28）+ 66 圆钮，去掉 lack-row margin-top、收紧 padding/gap；
  真浏览器 DOM 验证 `trayOverflow = 0`（1334×750/1623×750/1334×1000/2400×1080 与 lack 场景）。
  测试更新为 compact summary 16×24 + CSS 预算断言。

### Important（已修）
- **I1 重连 null→首个非空 view 补播副露事件/pop** → meld watcher 改为监听 `props.view?.melds` 并
  在 `prev === undefined` 时只 seed `seenMeldKeys`；补 `view:null → 含副露/胡` 回归测试（无
  callout 事件、无 anim-meld-pop、chips 常驻）。
- **I2 杠后补牌 drawnSlot 丢失（手牌数减少触发不到 +1 启发式）** → `serverDrawnType` 优先取
  play 当前行动者本人视图的 `lastDrawTile`；`effectiveDrawnType = lastDrawTile ?? length+1 启发式`；
  补杠后补牌（10 张 + angang + lastDrawTile）回归测试（drawnSlot=true、补牌在摸牌位）。
- **I3 点击 claim 来源牌误隐藏「过」** → `filteredClaims` 始终保留 `claim==='pass'`；测试加不同
  牌型合成选项验证过滤仍有判别力且「过」保留。

### Minor（已修）
- **M1 事件+chips 超 88px 槽** → callout main 26px / sub 紧凑 / chip 牌面 14×21；真浏览器
  `calloutOverflow = []`；组件测试同步。
- **M2 callout 槽 x 坐标文档分歧** → 以原型代码为准 1162..1314，修正 spec §2 D11/§3.1 与原型注释。
- **M3 长按弹层 ting 门控测试假绿** → 重写为：play 打开弹层显示听牌 → 同手牌 tingTiles 清空
  弹层保持但听牌行消失 → 切 lack 弹层关闭且听牌带/标签隐藏。
- **M4 tingCount NaN** → 显式有限数归一为 0，补 NaN/非数值/负数测试。
- **M5 防御/覆盖** → view.ts `picks[seat]` 缺失防御；补结算不含 exchangeResult/myPick 断言（单测
  + slice-36）；HandBacks 恢复「发牌错峰+竖排叠压合并」「tail=false 第 14 张仍播」测试；
  临时 preview 文件清理。

### 真浏览器验证（独立截图证据）
- H5 真构建 `pnpm -C apps/client build:h5` DONE；Vite 临时 preview（生产 `layoutMetrics` +
  stage `scale(k)`，非直接 `layout(2400,1080)` 口径）挂载真实 `MahjongBoard`，Chromium 1243
  CDP 截图 12 张（`.superpowers/mahjong-v21/live-shots/`）：normal 1334×750 / 1623×750 /
  1334×1000 / 2400×1080 + claim / exchange / lack / hu / selfplay / longname / melds / stress
  @1334×750；全部 broken=0、控制台错误 0、trayOverflow=0、calloutOverflow=[]；长昵称
  scrollWidth 75 > clientWidth 66 且 textOverflow=ellipsis；座位牌/角标/出牌按钮/playSlots
  DOM rect 与 layout 逐值一致（2400×1080 物理缩放 1.44 验证）。
