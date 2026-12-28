# 跑得快 4 人局 · 紧凑环绕（方案 A）实现计划

> 日期：2026-12-14。分支：`feature/pdk-four-player-layout`（基于 `feature/pdk-two-player-top-layout` 的 `50a4c30`）。
> 设计 spec：`docs/superpowers/specs/2026-12-14-pdk-four-player-layout-design.md`。

## Global Constraints

- 纯客户端改动：不改协议/服务端/配置/admin；不新增依赖、定时器/时钟。
- 颜色/间距/圆角/字号优先 `$ftl-*` 令牌，允许既有 px 字面量；禁 `1px`、裸 hex、`rpx`、`em/rem/vw/vh/pt`；`line-height` 无单位。
- `PdkBoard` 保持 props→emit、不读 store；`Seat` 默认档与 2 人 `layout="horizontal"` 零回归；`PlayArea` 默认 `size="mid"` 零回归；2 人/3 人布局零回归。
- 保留 `.pdk__seat` 类名与 `.pdk__seat--top` / `.pdk__seat--right` 身份类；保留 `.pdk--four` 根类。
- TDD：每任务先写失败测试 → 跑红 → 最小实现 → 跑绿 → 提交；提交信息末尾：
  `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`
- 不推送远端、不部署。本机命令统一 `corepack pnpm`。
- 前端依赖已安装、`packages/test-utils`/`packages/protocol` 已本地 build（不入库）。

## 关键几何（750 最紧档）

- `.pdk` 4 人固定占用：padding 8 + 3 个 gap 12 + bar 64 + action 140 + me 256 = 480 ⇒ `.pdk__four` = 270。
- `.pdk__four-top` 固定高 `$ftl-size-clock-h`（92）+ gap 4 + `.pdk__four-body` 174 = 270。
- body 三列 `292px minmax(0,1fr) 292px` + column-gap 8×2 ⇒ stage 宽 710，单列 `(710-8)/2 = 351`。
- stage 顶锚 `padding-top: 2px`；行高 `65 + 4 + 32 + 4 + 65 = 170` ⇒ `2 + 170 = 172 ≤ 174`。
- small 牌 50×65 + 叠放 24（pitch 26）：12 张宽 `50 + 11×26 = 336 ≤ 351`。

## 任务拆解

### Task 0：提交设计文档

- `git add docs/superpowers/specs/2026-12-14-pdk-four-player-layout-design.md docs/superpowers/plans/2026-12-14-pdk-four-player-layout.md`
- 提交：`docs(pdk): 4 人局紧凑环绕布局 spec 与计划` + attribution。

---

### Task 1：`PlayArea` 新增 `size` 档

**Files**
- 测试：`apps/client/test/play-area-size.test.ts`（新建）
- 实现：`apps/client/src/components/PlayArea.vue`

**Interfaces**
- `props.size?: "mid" | "small"`，默认 `"mid"`；透传 `Hand :size="size"`。
- 默认渲染保持 `card--mid`；`size="small"` 渲染 `card--small`。

**TDD 步骤**
1. 写 `play-area-size.test.ts`（`mount(PlayArea, { props: { cards: makeCards(3,4,5) } })`）：
   - 默认：`.card` 存在且类含 `card--mid`、不含 `card--small`；根 `.table__play-area` 存在；
   - `size="small"`：`.card` 存在且类含 `card--small`、不含 `card--mid`；
   - `size="mid"` 显式传入同默认；`cards: null` 时根仍存在且无 `.card`。
2. 运行 `corepack pnpm -C apps/client test -- play-area-size` 确认红。
3. 修改 `PlayArea.vue`：
   - `const props = withDefaults(defineProps<{ cards: readonly Card[] | null; mirror?: boolean; size?: "mid" | "small"; }>(), { mirror: false, size: "mid" });`
   - 模板 `<Hand v-if="playedCards.length > 0" :cards="playedCards" :size="size" enter="played" />`。
   - 注释说明 size 只影响牌面档（4 人出牌槽用 small），默认 mid 不变；不新增 CSS、不改既有 `.table__played` / `:deep(.hand)` 规则（`card-hand-interaction` 源码闸依赖）。
4. 运行 `corepack pnpm -C apps/client test -- play-area-size` 绿；`corepack pnpm -C apps/client test -- table-hud card-hand-interaction` 绿。
5. 提交：`feat(client): PlayArea 新增 size 档（mid/small）` + attribution。

---

### Task 2：`Seat` 新增 `layout="compact"` + hero 共享样式/镜像

**Files**
- 测试：`apps/client/test/seat-layout.test.ts`
- 实现：`apps/client/src/components/Seat.vue`

**Interfaces**
- `layout?: "default" | "horizontal" | "compact"`，默认 `"default"`。
- 根 class（`size === "opponent"` 才加）：
  `seat--horizontal`（horizontal）、`seat--compact`（compact）、`seat--hero`（layout !== default）。
- 模板对手分支：`v-if="layout !== 'default'"` 渲染既有 `.seat__hero`；`v-else` 保持 `.seat__stack`。
- 共享 hero 样式前缀改 `.seat--opponent.seat--hero`；新增 compact 尺寸与 hero 镜像规则（见 spec §5.1）。

**TDD 步骤**
1. 修改 `seat-layout.test.ts`：
   - 既有默认/horizontal 用例补反断言：默认档根无 `.seat--hero` / `.seat--compact`；horizontal 根含 `.seat--hero`；均不含 `.seat--compact`；
   - 新增 compact 用例：
     - 根含 `.seat--compact` + `.seat--hero`、不含 `.seat--horizontal`；无 `.seat__stack` / `.seat__column`；
     - `balance: 12345` ⇒ `.seat__hero .seat__coin-value` 为 `12345`、无 `.seat__score`；
     - `balance: null, baseScore: 15` ⇒ `.seat__hero .seat__score-value` 为 `底分 15`、无 `.seat__coin`；
     - `trustee: true, cardCount: 1, isActive: true` ⇒ `.seat__hero .seat__trustee` 为「托管中」、`.seat__count-tile--warn`、根 `.seat--active`；
     - 长昵称（如 20 字）仍渲染在 `.seat__hero .seat__name`；
   - 新增 compact + `mirror: true` ⇒ 根含 `.seat--right`；
   - `size: "me", layout: "compact"` ⇒ 根不含 `.seat--compact` / `.seat--hero`。
   - 新增源码级闸（`collectSourceFiles`/`stripComments`）：`Seat.vue` 样式含 `.seat--opponent.seat--hero` 且不含 `.seat--opponent.seat--horizontal` 选择器。
2. 运行 `corepack pnpm -C apps/client test -- seat-layout` 确认红。
3. 修改 `Seat.vue`：
   - `layout` 类型加 `"compact"` 并更新注释；
   - 根 class：`'seat--horizontal': size === 'opponent' && layout === 'horizontal'`、`'seat--compact': size === 'opponent' && layout === 'compact'`、`'seat--hero': size === 'opponent' && layout !== 'default'`；
   - 模板对手分支条件 `v-if="layout !== 'default'"`（原 `layout === 'horizontal'`）；
   - CSS 将既有水平档共享选择器 `.seat--opponent.seat--horizontal ...` 全部改为 `.seat--opponent.seat--hero ...`（含根与 active 环），追加 compact 与镜像规则：
     ```scss
     .seat--opponent.seat--compact .seat__hero { gap: $ftl-space-4; }
     .seat--opponent.seat--compact .seat__hero-meta { min-width: 120px; max-width: 160px; }
     .seat--opponent.seat--compact .seat__avatar-slot,
     .seat--opponent.seat--compact .seat__avatar { width: 80px; height: 80px; }
     .seat--opponent.seat--compact .seat__name,
     .seat--opponent.seat--compact .seat__coin-value { font-size: $ftl-font-xs; }
     .seat--opponent.seat--compact .seat__name { padding: 2px $ftl-space-4; }
     .seat--opponent.seat--hero.seat--right .seat__hero { flex-direction: row-reverse; }
     .seat--opponent.seat--hero.seat--right .seat__hero-meta { align-items: flex-end; }
     .seat--opponent.seat--hero.seat--right .seat__name { text-align: left; }
     ```
     注：右座昵称保持 `text-align: left`，避免 ellipsis 裁头；药丸靠 meta 右对齐。
   - 头注释/水平档注释同步。
4. 运行 `corepack pnpm -C apps/client test -- seat-layout` 绿；`pdk-board` 2 人相关断言仍绿（horizontal 类保留）。
5. 提交：`feat(client): Seat 新增 compact 档与 hero 镜像` + attribution。

---

### Task 3：`PdkBoard` 4 人局紧凑环绕布局

**Files**
- 测试：`apps/client/test/pdk-board.test.ts`
- 实现：`apps/client/src/components/table/pdk/PdkBoard.vue`

**Interfaces**
- 4 人模板 `.pdk__four`（直接子节点，替代 `.pdk__top` + 4 人 `.pdk__mid`）：
  `.pdk__four-top > .pdk__four-seat-wrap > Seat(layout=compact, class="pdk__seat pdk__seat--top pdk__four-seat") + .pdk__four-timer--top`
  `.pdk__four-body > [.pdk__four-side--left > .pdk__four-side-seat > Seat + timer], .pdk__four-stage > [.pdk__four-slot--top, .pdk__four-center, .pdk__four-slot--left, .pdk__four-slot--right], [.pdk__four-side--right > .pdk__four-side-seat > Seat(mirror=true, class="pdk__seat pdk__seat--right pdk__four-seat") + timer]`
  三条槽内 `PlayArea size="small"` / `pdk__play-pass`。
- 阶段遮罩条件：`!settlementRevealed && playerCount === 3`；4 人改 `.pdk__four-center`。
- `.pdk__mid` 只保留 `pdk__mid--two` 条件；3 人分支 `v-else` 保留原左/中/右结构与 `seats.length > 0` 守卫。

**TDD 步骤**
1. 修改 `pdk-board.test.ts`（按 spec §6 的 1–8）：
   - 改写既有「4 人布局」用例：新结构断言 + 旧结构反断言 + `.pdk__four-center` 作用域文本 + compact/mirror 断言；补 `.pdk__four .seat--hero` 恰 3；
   - 新增 4 人出牌/不出/无动作/仅我动作用例：三槽恒 3；三槽同时有牌（top/left/right）均 `.card--small`；`.pdk__four-slot .card--mid` 数量 0；仅我动作另起 mount 且 `currentPlayer:1`，断言 `.pdk__four-slot .card` 0 且 `.pdk__my-play .card` 存在；
   - 新增 4 人倒计时正反用例（top/left/right/me，wrapper 内 `.turn-timer` 计数；me 回合 `.pdk__four .turn-timer` 0）；
   - 新增 4 人座位映射 mySeat=1 与 null 用例：使用互异 `seatNames` 与 `cardCounts`（mySeat=1: names `{0:'丙',1:'我',2:'乙',3:'丁'}`, counts `[11,2,13,4]` ⇒ top 丁/4、left 丙/11、right 乙/13；mySeat=null: names `{0:'甲',1:'乙',2:'丙',3:'丁'}`, counts `[11,12,13,14]` ⇒ top 丙/13、left 丁/14、right 乙/12）；
   - 新增 4 人 settlementRevealed/waitingForDeal 边界用例；
   - 3 人回归补 `.seat--compact/.seat--hero/.pdk__four` 不存在，并在 3 人出牌用例的 `.pdk__play-col` 作用域断言 `.card--mid` 存在、`.card--small` 不存在；
   - 2 人回归补 `.pdk__four/.seat--compact/.pdk__four-center` 不存在、`.pdk__two-opp .seat--hero` 存在，并在 2 人出牌用例断言 `.pdk__two-play .card--mid` 存在、`.card--small` 不存在；
   - 壳 4 人用例标题改「紧凑环绕」，保留 `.pdk__seat` 3 / `.pdk__seat--top` 断言。
2. 运行 `corepack pnpm -C apps/client test -- pdk-board` 确认红。
3. 修改 `PdkBoard.vue`：
   - 文件头与相关注释更新（4 人紧凑环绕；`.pdk__seat` 注释等）。
   - **模板修改逐条**：
     1. 阶段遮罩条件 `v-if="!settlementRevealed && playerCount !== 2"` 改为 `&& playerCount === 3`；
     2. 删除 `v-if="topSeat !== null"` 的 `.pdk__top` 块；
     3. 删除 `.pdk__mid` 的 `pdk__mid--four` 绑定与 4 人分支；`.pdk__mid` 仅保留 `pdk__mid--two` 条件；
     4. 在 `v-else`（非等待发牌）内新增 `v-if="playerCount === 4"` 的 `.pdk__four` 整块（按 spec §5.3；右座 `:mirror="true"`；三槽用 `PlayArea size="small"`）；
     5. 原 3 人 `.pdk__mid` 分支改为 `v-else` 包住，保留左/中/右与 `seats.length > 0` 守卫；
     6. `.pdk__seat` / `.pdk__phase` 等既有 3 人逻辑不动。
   - 删除 CSS：`.pdk--four .pdk__phase-overlay`、`.pdk__top`、`.pdk__seat--top`、`.pdk__play-col--top`、`.pdk__mid--four`（不要删 3 人共用 `.pdk__phase-overlay` 基础规则）；新增 `.pdk__four*` CSS（spec §5.3 逐字，含固定行高 `auto 32px auto`、顶锚、固定三列、`.pdk__four .pdk__four-seat` margin reset、紧凑 timer、slots、center 样式）。
4. 运行 `corepack pnpm -C apps/client test -- pdk-board seat-layout ui-tokens source-boundary` 绿；`corepack pnpm -C apps/client run lint` 绿。
5. 提交：`feat(client): 跑得快 4 人局紧凑环绕布局` + attribution。

---

### Task 4：e2e 4 人几何断言 + 执行记录

**Files**
- `scripts/browser-e2e.mjs`
- `docs/superpowers/plans/2026-12-14-pdk-four-player-layout.md`

**步骤**
1. 在 `scripts/browser-e2e.mjs`：
   - `opponentSeats` 计数前加 4 人等待：`if (playerCount === 4) { await waitForSelectorCount(cdp, '.pdk__four .pdk__seat', 3, 12000); await waitForSelector(cdp, '.pdk__four-stage', 12000); await waitForSelector(cdp, '.pdk__four-center', 12000); await waitForSelectorCount(cdp, '.pdk__four .seat--compact', 3, 12000); }`（2 人既有等待保留）；
   - `if (playerCount === 4)` geometry 块：
     - try 内先 `await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false })`；
     - 有界轮询（≤3000ms）等 `window.innerWidth===1280 && window.innerHeight===720` 且 `.stage .canvas` rect 宽≥1279、高≤721、宽高比≈1280/720；单独 check override 生效（detail 含 innerWidth/Height、canvas rect W/H）；finally `await cdp.send('Emulation.clearDeviceMetricsOverride')`；
     - 保留 topBottom ≤ max(leftTop,rightTop) 断言（同一 override 窗口内）；
     - 新 geometry eval：取 top/left/right 座、stage、center、canvas、action-bar、top slot、`.pdk__four-timer--top .turn-timer`（可空）rect，输出完整 JSON（含 `currentPlayer` 与 timer 是否存在）；
     - 断言：三座均 `.seat--compact`；顶座中心 vs canvas 中心 ≤ canvasWidth×0.05；stage 中心 vs 顶座中心 ≤ canvasWidth×0.05；`stage.left >= left.right - 1`；`stage.right <= right.left + 1`；`stage.top >= top.bottom - 1`；`stage.bottom <= actionBar.top + 1`；若 topTimer 存在，`topTimer.bottom <= topSlot.top + 1`。
2. `node --check scripts/browser-e2e.mjs`。
3. 更新计划执行记录（测试结果、Docker 不可用登记）。
4. 提交：`test(e2e): 跑得快 4 人局紧凑环绕几何断言` + attribution。

---

## 回归与全量验证

- 定向：`corepack pnpm -C apps/client test -- pdk-board seat-layout play-area-size ui-tokens source-boundary`
- 全量：`corepack pnpm -C apps/client test`（记录既有 `app-endpoint.test.ts` 无关失败）
- 类型：`corepack pnpm -C apps/client run lint`
- H5 构建：`corepack pnpm -C apps/client run build:h5`（确认 SCSS/模板编译）
- 真浏览器 `--scenario pdk4`：本机无 Docker，登记未跑。

## 计划对抗审查记录（2026-12-14）

独立 reviewer（只读）结论：**阻断 0 / 高 3 / 低 7**，全部处置：

| 级别 | 发现 | 处置 |
|---|---|---|
| 高 | e2e CDP viewport override 只等一帧、未断言生效，4:3 下也会假绿 | Task 4：try/finally + 有界轮询校验 1280×720 与 canvas 尺寸 + 单独 check override + rect JSON；量完 clear |
| 高 | 左出牌槽未断言 `card--small`，漏传 size 不会被抓 | Task 3 测试补三槽同时有牌（top/left/right 均 `.card--small`）与 `.pdk__four-slot .card--mid` 0 |
| 高 | 缺根类 `.seat--hero` 正断言与共享前缀源码闸 | Task 2/3 测试补 hero 根类正反断言 + `Seat.vue` 源码闸（含 `.seat--opponent.seat--hero`、不含 `.seat--opponent.seat--horizontal`） |
| 低 | e2e 顶座 timer 应量 `.pdk__four-timer--top .turn-timer`，不量 wrapper；带 currentPlayer 诊断 | Task 4 已钉 selector，存在才量，输出 currentPlayer/timer 结果 |
| 低 | e2e 边比较缺 ±1px 容差 | Task 4 全部边比较加 ±1 容差 |
| 低 | Task 3 模板修改未逐条列明 | Task 3 补 6 条模板修改清单（遮罩条件/删 top/mid--four/four 块/3 人 v-else/右座 mirror） |
| 低 | 右座镜像昵称 `text-align:right` 会裁头 | spec §5.1/plan Task 2 改回 `text-align:left`，药丸靠 meta 右对齐 |
| 低 | 4 人 mySeat 映射夹具昵称/张数不可判别 | Task 3/spec §6 改用互异 names 与 cardCounts，逐座断言 |
| 低 | 2/3 人回归未锁 PlayArea 默认 mid 牌档 | Task 3 测试补 2 人/3 人出牌用例 `.card--mid` 存在、`.card--small` 不存在 |
| 低 | spec D8 右钟 x 区间未填定 | spec D8 补左钟 x∈[272,400]、右钟 x∈[934,1062]（1334×750 设计坐标） |

## 执行记录（2026-12-14）

- [x] Task 0：spec/plan 已提交（`4fc1799`）。
- [x] Task 1：PlayArea size 档 TDD 红 → 绿（`play-area-size` 4 passed、`table-hud` + `card-hand-interaction` 44 passed）。
- [x] Task 2：Seat compact/hero/mirror TDD 红 → 绿（`seat-layout` 13 passed、`table-seat-geometry` 9 passed）。
- [x] Task 3：PdkBoard 4 人紧凑环绕 TDD 红 → 绿（`pdk-board` 25 passed、`seat-layout`/`play-area-size`/`ui-tokens`/`source-boundary`/`table-seat-geometry` 共 6 文件 91 用例通过；`apps/client run lint` 通过）。
- [x] Task 4：`scripts/browser-e2e.mjs` 补 4 人等待/16:9 viewport override/几何断言；`node --check` 通过。
- [ ] 真浏览器 `--scenario pdk4`：本机无 Docker（`docker: command not found`），未跑，按纪律登记。
- 全量客户端测试与 H5 构建结果见交付报告。

## 代码审查记录（2026-12-14）

独立 reviewer 审 `50a4c30..HEAD`：**Critical 0 / Important 0 / Minor 7**。

| 级别 | 发现 | 处置 |
|---|---|---|
| Minor | 右座镜像下「托管中」徽标仍 `align-self: flex-start`，左右不对称 | 已修：`.seat--hero.seat--right .seat__trustee { align-self: flex-end; }`；源码闸补断言 |
| Minor | Seat hero 注释过期/失实，根规则可能压掉 `.seat--right` 贴右 | 已修：注释同步为 hero 共享档（2 人 horizontal / 4 人 compact），补 `.seat--hero.seat--right { align-items: flex-end; }` |
| Minor | small 牌重叠复用间距 token，12 张宽度账无机械断言 | 已修：`uni.scss` 新增 `$ftl-card-overlap-small: 24px`；`pdk-board.test.ts` 加源码级算术 + CSS 规则闸（336 ≤ 351、三列/两行/顶锚/margin reset） |
| Minor | 3 人回归漏 `.pdk--four` 反断言 | 已修：3 人/2 人布局用例补 `.pdk--four` false |
| Minor | CSS-only 规则缺源码闸；me=2/3 未单独测 | 已修：Seat/PdkBoard 源码闸覆盖 compact 尺寸、镜像、托管镜像、grid 行/顶锚/margin reset；me=2/3 由同公式与 me=1/null 用例覆盖（未另加用例，登记） |
| Minor | spec D8 钟坐标未区分座宽/钟宽 88 | 已修：按座宽 252/292 分别列左缘/右缘与并集区间，注明钟宽 88 |
| Minor | seat-layout 测试文件头注释只写 2 人顶座 | 已修：补 compact/hero 共享、镜像、size=me 隔离、源码闸判据说明 |

修复后验证：`pdk-board` + `seat-layout` + `play-area-size` + `ui-tokens` + `source-boundary` + `table-seat-geometry` + `card-hand-interaction` 7 文件 115 用例通过。
