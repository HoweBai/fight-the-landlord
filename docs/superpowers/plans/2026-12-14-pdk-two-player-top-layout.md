# 跑得快 2 人局 · 对手正上方布局实现计划

> 日期：2026-12-14。分支：`feature/pdk-two-player-top-layout`。
> 设计 spec：`docs/superpowers/specs/2026-12-14-pdk-two-player-top-layout-design.md`。

## Global Constraints

- 纯客户端改动：不改协议/服务端/配置/admin；不新增依赖、不新增定时器/时钟。
- 颜色/间距/圆角/字号优先 `$ftl-*` 令牌，允许既有 px 字面量；禁止 `1px`、裸十六进制色、`rpx`、`em/rem/vw/vh/pt`；`line-height` 必须无单位数值。
- 保留 `PdkBoard` 既有类名/数据流边界（只收 props、只 emit、不读 store）；`Seat` 默认 `layout="default"` 渲染与样式零变化；保留 2 人 `.pdk__seat` 类名。
- 3 人/4 人 DOM 结构、类名、样式零回归。
- TDD：每个任务先写失败测试 → 跑红 → 最小实现 → 跑绿 → 提交；提交信息末尾按 CLAUDE.md：
  `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`
- 不推送远端、不部署。
- 本地环境无全局 `pnpm`，统一用 `corepack pnpm` 执行命令。

## 任务拆解

### Task 0：提交设计文档（保证最终工作区干净）

- `git add docs/superpowers/specs/2026-12-14-pdk-two-player-top-layout-design.md docs/superpowers/plans/2026-12-14-pdk-two-player-top-layout.md`
- 提交：`docs(pdk): 2 人局对手正上方布局 spec 与计划` + attribution。

---

### Task 1：`Seat.vue` 新增 `layout="horizontal"` 档

**Files**
- 测试：`apps/client/test/seat-layout.test.ts`（新建）
- 实现：`apps/client/src/components/Seat.vue`

**Interfaces**
- `props.layout?: "default" | "horizontal"`，默认 `"default"`。
- 根节点 class：`seat--horizontal` 仅当 `layout === "horizontal"` 时追加。
- `size === "opponent" && layout === "horizontal"` 时渲染 `.seat__hero`：
  `.seat__avatar-slot` + `.seat__hero-meta`（`.seat__name` / `.seat__trustee` / `.seat__coin` 或 `.seat__score`） + `.seat__count-tile`。
- 默认档保持 `.seat__stack > .seat__column + .seat__count-tile` 原样。
- 同步 `Seat.vue` 头部注释说明新增水平档（仅跑得快 2 人顶座使用）。

**TDD 步骤**
1. 写 `seat-layout.test.ts`（直接 `mount(Seat, { props })`；必填 props：`seat:0, name:'甲', cardCount:16, isLandlord:false, isActive:false`）：
   - 默认档（缺省 `layout`）：`balance: 12345` ⇒ 存在 `.seat__stack`、`.seat__column`，无 `.seat__hero`、无 `.seat--horizontal`；`.seat__name` 文本「甲」、`.seat__count-tile` 文本 `16`、`.seat__coin-value` 文本 `12345`、无 `.seat__score`。
   - 默认档 `layout="default"` 行为同缺省（同一断言抽样）。
   - 水平档金币：`layout:"horizontal", balance: 12345, baseScore: 15` ⇒ 根含 `.seat--horizontal`；`.seat__hero > .seat__hero-meta .seat__name` 文本「甲」；`.seat--horizontal .seat__count-tile` 文本 `16`；`.seat__hero .seat__coin-value` 文本 `12345`；无 `.seat__score`、无 `.seat__stack`、无 `.seat__column`。
   - 水平档底分：`layout:"horizontal", balance: null, baseScore: 15` ⇒ `.seat__hero .seat__score-value` 文本 `底分 15`；无 `.seat__coin`。
   - 水平档托管/预警/活跃：`layout:"horizontal", trustee: true, cardCount: 1, isActive: true` ⇒ `.seat__hero .seat__trustee` 文本「托管中」；`.seat__count-tile--warn` 存在；根 `.seat--active` 存在。
2. 运行 `corepack pnpm -C apps/client test -- seat-layout` 确认红（`layout` 尚不支持 / `.seat__hero` 不存在）。
3. 实现 `Seat.vue`：
   - `withDefaults` 的 props 增加 `layout?: "default" | "horizontal"`，默认 `layout: "default"`。
   - 根 class 数组增加 `{ 'seat--horizontal': layout === 'horizontal' }`。
   - `size === 'opponent'` 分支：`<template v-if="layout === 'horizontal'">` 渲染 `.seat__hero`（含与现有同款 avatar-slot/avatar/avatar-img/avatar-ring/badge、hero-meta 内 name/trustee/coin/score、count-tile）；`<template v-else>` 保留现有 `.seat__stack` 原样。
   - 样式追加在 `<style>` **文件末尾（所有旧规则之后）**，覆盖统一用 `.seat--opponent.seat--horizontal`：
     ```scss
     .seat--opponent.seat--horizontal .seat__hero {
       display: flex;
       align-items: center;
       gap: $ftl-space-5;
     }
     .seat--opponent.seat--horizontal .seat__hero-meta {
       display: flex;
       flex-direction: column;
       align-items: flex-start;
       gap: $ftl-space-2;
       min-width: 150px;
       max-width: 240px;
     }
     .seat--opponent.seat--horizontal .seat__name {
       display: block;
       width: auto;
       max-width: 100%;
       min-width: 0;
       overflow: hidden;
       text-overflow: ellipsis;
       text-align: left;
       padding: 2px $ftl-space-5;
       border-radius: $ftl-radius-pill;
       background: rgba($ftl-color-night-deep, 0.55);
       color: $ftl-color-on-primary;
       line-height: 1.1;
     }
     .seat--opponent.seat--horizontal .seat__trustee {
       align-self: flex-start;
       line-height: 1.2;
     }
     .seat--opponent.seat--horizontal .seat__coin,
     .seat--opponent.seat--horizontal .seat__score {
       width: auto;
       padding: 0;
       background: transparent;
       justify-content: flex-start;
       line-height: 1.1;
     }
     .seat--opponent.seat--horizontal .seat__count-tile {
       margin-top: 0;
       align-self: center;
     }
     .seat--opponent.seat--horizontal.seat--active .seat__avatar {
       box-shadow: 0 0 0 $ftl-space-2 rgba($ftl-color-gold-light, 0.45);
     }
     ```
4. 运行 `corepack pnpm -C apps/client test -- seat-layout` 绿；再跑 `corepack pnpm -C apps/client test -- table-seat-geometry` 确认默认档回归绿。
5. 提交：`feat(client): Seat 新增 horizontal 布局档（跑得快 2 人顶座）` + attribution。

---

### Task 2：`PdkBoard` 2 人局对手置顶布局

**Files**
- 测试：`apps/client/test/pdk-board.test.ts`
- 实现：`apps/client/src/components/table/pdk/PdkBoard.vue`

**Interfaces**
- 计算属性：`twoSeat`、`twoAction`；`seats` 2 人返回 `[]`；`leftAction` 守卫空数组。
- 模板根 class 增加 `pdk--two`。
- `.pdk__mid` 的 class 绑定改为：`:class="{ 'pdk__mid--two': playerCount === 2, 'pdk__mid--four': playerCount === 4 }"`（旧 `seats.length === 1` 删除）。
- 2 人 `.pdk__mid--two` 内渲染 `.pdk__two-opp`（`Seat layout="horizontal"` + `.pdk__two-timer`）与 `.pdk__two-play`（`PlayArea`/「不出」）；**不加 `position: relative`**。
- `.pdk__two-center` 是 **`.pdk` 的直接子节点**（与 `.pdk__mid`、`.pdk__phase-overlay` 同级，放在 `waitingForDeal` 的 `v-else` 内），`position: absolute; top: 44%; left: 50%; transform: translate(-50%, -50%)`；2 人渲染它而不渲染 `.pdk__phase-overlay`。
- 2 人不渲染 `.pdk__center` / `.pdk__play-col`。

**TDD 步骤**
1. 修改 `apps/client/test/pdk-board.test.ts`：
   - 改「2 人布局」用例：
     - 存在 `.pdk--two`、`.pdk__mid--two`、`.pdk__two-opp`、`.pdk__two-play`；
     - `.pdk > .pdk__two-center` 存在、`.pdk__mid .pdk__two-center` 不存在；`.pdk__two-center` 文本含 `休闲场`、`底分 15`；
     - `.pdk__seat` 恰 1；`.pdk__two-opp .seat--horizontal` 与 `.pdk__two-opp .seat__hero` 存在；`.pdk__two-opp .seat__stack` 与 `.pdk__two-opp .seat__column` 不存在；
     - `.pdk__two-opp .seat__name` 文本「甲」；`.pdk__two-opp .seat__count-tile` 文本 `16`；
     - 不存在：`.pdk__seat--right`、`.pdk__play-col`、`.pdk__play-col--right`、`.pdk__top`、`.pdk__center`、`.pdk__phase-overlay`、`.pdk__mid--four`；
     - `.pdk__me .card` 长度 3。
   - 新增「2 人 mySeat=1 ⇒ 对手 seat 0」：`view: pdkView({ playerCount:2, cardCounts:[16,3], trustees:[false,false] })`、`mySeat: 1`、`seatNames: {0:'乙'}`、`balances: [null, null]` ⇒ `.pdk__two-opp .seat__name` 为「乙」、`.pdk__two-opp .seat__count-tile` 为 `16`、`.pdk__two-opp .seat--horizontal` 存在。
   - 新增「2 人 mySeat=null ⇒ 对手 seat 1」：`view: pdkView({ playerCount:2, cardCounts:[12,16], trustees:[false,false] })`、`mySeat: null`、`seatNames: {0:'丙', 1:'甲'}`、`balances:[null,null]` ⇒ `.pdk__two-opp .seat__name` 为「甲」、`.pdk__two-opp .seat__count-tile` 为 `16`、`.pdk__two-opp .seat--horizontal` 存在。
   - 新增「2 人对手出牌/不出/仅我动作/无动作」：
     - `recentActions: [{ seat: 1, cards: makeCards(8) }]` ⇒ `.pdk__two-play .card` 存在、`.pdk__two-play .pdk__played-slot` 存在；
     - `recentActions: [{ seat: 1, cards: null }]` ⇒ `.pdk__two-play .pdk__play-pass` 文本「不出」；
     - `recentActions: [{ seat: 0, cards: makeCards(3) }]` ⇒ `.pdk__two-play .card` 0、`.pdk__two-play .pdk__play-pass` 0；
     - 无动作 ⇒ `.pdk__two-play` 存在且 `.card` 0、`.pdk__play-pass` 0。
   - 新增「2 人倒计时正反」：`currentPlayer: 1, seconds: 20` ⇒ `.pdk__two-timer .turn-timer` 存在且文本含 `20s`；`currentPlayer: 0` ⇒ `.pdk__two-timer .turn-timer` 不存在。
   - 3 人用例补：`.pdk__center` 存在；不存在 `.pdk--two`、`.pdk__two-opp`、`.pdk__two-center`、`.pdk__two-play`、`.pdk__two-timer`、`.seat--horizontal`、`.seat__hero`。
   - 4 人用例补：`.pdk__center` 存在；不存在 `.pdk--two`、`.pdk__two-opp`、`.pdk__two-center`、`.pdk__two-play`、`.pdk__two-timer`、`.seat--horizontal`、`.seat__hero`。
2. 运行 `corepack pnpm -C apps/client test -- pdk-board` 确认红。
3. 实现 `PdkBoard.vue`：
   - 更新文件头注释（2 人布局改为顶部居中）与 `seats` 上方注释。
   - 计算属性 `twoSeat`、`twoAction`；`seats` 2 人 `[]`；`leftAction` 守卫。
   - 模板：
     - 根 class `pdk--two`；
     - `!settlementRevealed && playerCount !== 2` 才渲染 `.pdk__phase-overlay`；`!settlementRevealed && playerCount === 2` 在 `.pdk` 直接子层渲染 `.pdk__two-center`；
     - `.pdk__mid` class 改 `playerCount === 2` / `playerCount === 4`；
     - `.pdk__mid` 内 `v-if="playerCount === 2"`：`.pdk__two-opp`（`Seat` 带 `:layout="'horizontal'"`、`class="pdk__seat pdk__two-seat"`、`.pdk__two-timer`）+ `.pdk__two-play`（`PlayArea class="pdk__played-slot pdk__played-slot--two"` / `pdk__play-pass`）；
     - `v-else` 3/4 人：`<template v-if="seats.length > 0">` 包住左侧 Seat + 左侧 `.pdk__play-col`（含 timer/play/pass）；`.pdk__center` 原样；右侧 play-col + Seat 原样；
   - 样式：
     - 删除旧 `.pdk__mid--two .pdk__play-col, .pdk__mid--two .pdk__center` 规则；
     - `.pdk__mid--two { flex-direction: column; align-items: center; justify-content: flex-start; gap: $ftl-space-3; }`（不加 position）；
     - `.pdk__two-opp { position: relative; display: flex; align-items: center; justify-content: center; }`；
     - `.pdk__two-opp .pdk__two-seat { align-self: center; margin-bottom: 0; }`；
     - `.pdk__two-timer { position: absolute; left: 100%; top: 50%; transform: translateY(-50%); margin-left: $ftl-space-5; }`；
     - `.pdk__two-play { display: flex; align-items: center; justify-content: center; width: 100%; min-height: $ftl-card-mid-h; }`；
     - `.pdk__two-play .pdk__played-slot { flex: 0 1 100%; max-width: 100%; min-width: 0; }`；
     - `.pdk__two-play .pdk__played-slot :deep(.table__played) { width: 100%; max-width: 100%; }`；
     - `.pdk__two-play .pdk__played-slot :deep(.hand) { box-sizing: border-box; width: 100%; flex-wrap: wrap; justify-content: center; column-gap: 0; row-gap: $ftl-space-3; padding-left: $ftl-card-overlap-mid; }`；
     - `.pdk__two-play .pdk__played-slot :deep(.hand .card) { margin-left: -$ftl-card-overlap-mid; }`；
     - `.pdk__two-center { position: absolute; top: 44%; left: 50%; transform: translate(-50%, -50%); z-index: 2; display: flex; align-items: center; gap: $ftl-space-4; pointer-events: none; white-space: nowrap; }`；
     - `.pdk__two-center-name { color: rgba($ftl-color-on-primary, 0.5); font-size: $ftl-font-sm; font-weight: 600; line-height: 1.2; text-shadow: 0 2px 4px rgba($ftl-color-night-deep, 0.6); }`；
     - `.pdk__two-center-base { color: rgba($ftl-color-on-primary, 0.4); font-size: $ftl-font-xs; line-height: 1.2; }`。
4. 运行 `corepack pnpm -C apps/client test -- pdk-board` 绿；`corepack pnpm -C apps/client test -- ui-tokens` 绿。
5. 提交：`feat(client): 跑得快 2 人局对手居中置顶布局` + attribution。

---

### Task 3：e2e 几何断言 + 计划状态

**Files**
- `scripts/browser-e2e.mjs`
- `docs/superpowers/plans/2026-12-14-pdk-two-player-top-layout.md`

**步骤**
1. 在 `if (playerCount === 4) { ... }` 后增加 `if (playerCount === 2)`：
   - 先等待 DOM：`await waitForSelector(cdp, '.pdk__two-opp', 12000); await waitForSelector(cdp, '.pdk__two-play', 12000); await waitForSelector(cdp, '.pdk__two-center', 12000); await waitForSelector(cdp, '.pdk__me', 12000);`
   - geometry eval 返回 `canvasCenterOffset`（以 `.stage .canvas` rect 中心为基准，回退 `window.innerWidth/2`）、`canvasWidth`、`oppBottom`、`playTop`、`playBottom`、`centerTop`、`centerBottom`、`actionContentTop`（`.pdk__action-bar` 的子元素最小 top）、`meTop`；
   - `check('S6.4(2p)：对手组水平居中、出牌区在其下方且不越手牌区/动作栏、中央提示不压牌', geometry !== null && centerOffset <= canvasWidth*0.05 && playTop >= oppBottom-1 && playBottom <= meTop && playBottom <= actionContentTop+1 && centerTop >= playBottom-1 && centerBottom <= actionContentTop+1, JSON.stringify(geometry))`。
2. `node --check scripts/browser-e2e.mjs`；若本地 dev 栈/Docker 可用，尝试 `node scripts/browser-e2e.mjs --scenario pdk2`（需 5173 dev server；脚本内 spawn `pnpm`，本机无全局 pnpm 时先登记未跑原因，不伪装已跑）。
3. 更新本计划复选框/执行记录。
4. 提交：`test(e2e): 跑得快 2 人局对手置顶几何断言` + attribution。

---

## 回归与全量验证

- 定向：`corepack pnpm -C apps/client test -- pdk-board`
- 相关回归：`corepack pnpm -C apps/client test -- seat-layout`、`table-seat-geometry`、`ui-tokens`、`source-boundary`
- 全量：`corepack pnpm -C apps/client test`；`corepack pnpm -C apps/client run lint`
- 预期：全部通过；完成后工作区干净（docs/spec/plan 已提交）。

## 计划对抗审查记录（2026-12-14）

独立 reviewer（只读）结论：**阻断 1 / 高 5 / 低 9**，全部处置：

| 级别 | 发现 | 处置 |
|---|---|---|
| 阻断 | `.pdk__two-center` 定位基准自相矛盾（放 `.pdk__mid` 内会以 270px 为基准压牌，且测试全绿） | spec D9/§5.2 + 本计划 Task 2：钉死为 `.pdk` 直接子节点；单测断言 `.pdk > .pdk__two-center` 且 `.pdk__mid .pdk__two-center` 不存在；e2e 断言不与出牌/动作栏重叠 |
| 高 | 2 人测试漏断言 `Seat` 真走 `layout="horizontal"` | Task 2 测试补 `.pdk__two-opp .seat--horizontal`/`.seat__hero` 正断言与 `.seat__stack`/`.seat__column` 反断言；3/4 补 `.seat--horizontal`/`.seat__hero` 缺席 |
| 高 | e2e `oppBottom <= meTop` 查不到出牌区溢出/漏 `.pdk__two-center` | Task 3 加 `playBottom`、`centerTop/centerBottom`、`actionContentTop` 检查，居中基准改 `.stage .canvas` |
| 高 | e2e 查 DOM 无等待，可能假红竞态 | Task 3 先 `waitForSelector` 四个选择器 |
| 高 | 高度预算依赖未声明 `line-height` | spec §5.1/Task 1 水平档 `.seat__name/.seat__coin/.seat__score` 显式 `line-height: 1.1`、`.seat__trustee`/`.pdk__two-center-*` 1.2；meta ≤104px |
| 高 | 3/4 回归断言不足，可能漏新结构 | Task 2 3/4 用例补反断言 `.pdk__two-center/.pdk__two-play/.pdk__two-timer/.seat--horizontal/.seat__hero` |
| 低 | Seat 覆盖权重只靠“写在末尾/必要时” | Task 1 钉死 `.seat--opponent.seat--horizontal ...` 且追加文件末尾 |
| 低 | 漏写 `.pdk__mid` class 条件改动与删旧规则 | Task 2 Interfaces/样式明确改 `playerCount === 2`/`=== 4` 并删旧 `.pdk__mid--two` 派生规则 |
| 低 | `mySeat=null` 夹具未定稿 | Task 2 定稿 `cardCounts:[12,16]`、`seatNames:{0:'丙',1:'甲'}`、`trustees:[false,false]` |
| 低 | “仅我动作”括注与默认轮次矛盾 | Task 2 删去 `.pdk__my-play` 括注，仅断言 `.pdk__two-play` 无牌/无不出 |
| 低 | Seat 单测表述/数据不精确 | Task 1 拆金币档与底分档两个明确用例，默认档显式传 balance |
| 低 | e2e 居中基准安全区/缩放、Task 3 不跑真栈矛盾、脚本裸 pnpm | Task 3 居中基准改 canvas、注明 dev server 与 pnpm 限制、能跑则跑否则登记未跑 |
| 低 | 文档未提交与“工作区干净”冲突 | 新增 Task 0 单独提交 spec/plan |
| 低 | 约束措辞与 px 字面量/注释过时 | Global Constraints 改为“令牌优先 + 既有 px 闸”；Task 1/2 更新 PdkBoard/Seat 陈旧注释 |

## 执行记录（2026-12-14）

- [x] Task 0：spec/plan 已提交（`425f1a1`）。
- [x] Task 1：Seat 水平档 TDD 红 → 绿（`seat-layout` 5 passed、`table-seat-geometry` 9 passed、`ui-tokens` 13 passed）。
- [x] Task 2：PdkBoard 2 人顶座 TDD 红 → 绿（`pdk-board` 19 passed、`ui-tokens` 13 passed、`source-boundary` 27 passed、`pdk-view`/`pdk-sound` 9 passed）。
- [x] Task 3：`scripts/browser-e2e.mjs` 补 2 人 geometry 断言；`node --check` 通过。
- [ ] 真浏览器 `--scenario pdk2`：本机无 Docker（`docker: command not found`），未跑，按纪律登记为未执行。
- 说明：本机需先构建 `packages/test-utils` + `packages/protocol` 后 `apps/client` 的 `vue-tsc` 才能解析 workspace 类型（已构建，未入库）。
- 全量客户端测试：`app-endpoint.test.ts` 为既有环境/无关失败（SyntaxError on importing `scripts/build-app.mjs`，本次未触碰），其余 128 文件通过（另 1 文件首次超时，单跑通过）。

## 代码审查记录（2026-12-14）

独立 reviewer 审 `ad493a4..HEAD`：**Critical 0 / Important 2 / Minor 10**。

| 级别 | 发现 | 处置 |
|---|---|---|
| Important | 水平档 `.seat__name` 缺 `box-sizing: border-box`，长昵称 pill 可溢出 24px 压住数字牌 | 已修：`Seat.vue` 水平档昵称加 `box-sizing: border-box` |
| Important | 3/4 人回归缺 `.pdk__phase-overlay` 正向断言与 `.pdk__mid--two` 反断言 | 已修：两处 3/4 人用例补齐 |
| Minor | `Seat.vue` 文件头未写水平档 | 已修：头注释补 2026-12-14 水平档说明 |
| Minor | 水平档 CSS 注释权重表述不准 | 已修：区分后代规则 (0,3,0) 与根规则同权靠末尾顺序 |
| Minor | `size="me"` 时 `seat--horizontal` 也会挂类 | 已修：类条件加 `size === 'opponent' &&`，补单测 |
| Minor | 水平档复制头像/信息模板的可维护性 | 登记：两处模板加“改动共用内容两处同步”注释（未拆组件，按 spec C2） |
| Minor | `pdk__played-slot--two` 死修饰类 | 已修：删除 |
| Minor | 2 人测试漏余额/托管映射与结算揭示/等待发牌边界 | 已修：`pdk-board.test.ts` 补两条用例 |
| Minor | Seat 单测漏默认底分档、水平档无资产分支 | 已修：`seat-layout.test.ts` 各补一条 |
| Minor | e2e 等待顺序在 `opponentSeats` 之后、未判 `bar` 缺失、仅初始态采样 | 已修：等待前移到计数前、`!bar` 返回 null；未出牌态采样登记为可后续增强（真栈未跑） |
| Minor | spec 风险表/审查记录仍写 `top: 45%` | 已修：统一为 `top: 44%` |
| Minor | PdkBoard 注释“保证顶座恒 110px”不准确 | 已修：改为“覆盖底对齐/底边距，使占位保持 110px” |

修复后验证：`pdk-board` + `seat-layout` + `ui-tokens` + `source-boundary` + `table-seat-geometry` 5 文件 78 用例通过；`apps/client run lint` 通过；`node --check scripts/browser-e2e.mjs` 通过。
