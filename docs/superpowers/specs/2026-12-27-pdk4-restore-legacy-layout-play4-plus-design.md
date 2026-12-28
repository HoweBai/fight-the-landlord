# 跑得快 4 人恢复旧环绕布局 + play4 出牌适度放大设计 spec

> 日期：2026-12-27。分支：`dev`。状态：已实现并通过代码审查（无 Critical/Important；见 §10）。
> 依据：用户 2026-12-27 裁决：`de436f9` 把左右座头像从侧列挪到顶行是**误操作**；
> 要求「整体恢复旧 4 人布局，出牌大小适当调整大一点」；用户选定方案 **B（74×96，动作栏 100）**。

## 1. 背景与问题

- `de436f9`（2026-12-27 12:06）把跑得快 4 人牌桌改成「顶部三座一行 + 三列单行出牌 + 四家统一 `mid` 90×117」，
  并删除旧 `play4` 牌档与 4 人专用动作栏高度。
- 实际后果：
  1. 左右座（上家/下家）头像被从侧列挪到顶行左右角——**用户确认是误操作**；
  2. 三槽只写了 `grid-column: 1/2/3`、删掉了 `grid-row`，DOM 顺序 `top(col2)→left(col1)→right(col3)`
     触发 CSS Grid 自动换行，`left` 掉到第 2 行，舞台变成 2×117=234 高 > body 158，
     向上溢出压住对家座位（「对家出牌遮住自己」）。
- 用户要求整体恢复旧 4 人布局（左右座回侧列、出牌回两排），同时希望出牌比旧 `play4` 66×86 稍大。

## 2. 范围

**做**：
- 恢复旧 4 人牌桌布局（`de436f9` 之前形态，基线 `807a487`）：
  顶行仅对家；`.pdk__four-body` 三列 `292px minmax(0,1fr) 292px`（左座 / 出牌舞台 / 右座）；
  舞台两列两行（对家槽跨两列占第 1 行，左/右槽第 2 行，显式 `grid-row`）。
- 恢复 `play4` 牌档并把尺寸从 66×86 放大到 **74×96**（重叠 50，pitch 24）；
  恢复 4 人专用动作栏高度，由 112 调整为 **100**（倒计时钟 92 仍容纳，余量 4px）。
- `Card` / `Hand` / `PlayArea` 恢复 `play4` 档；4 人四家出牌（含自家动作栏出牌）统一 `play4`。
- 更新单测、源码级预算闸、真浏览器 e2e 4 人几何断言。
- 保留 `807a487` 的 2x 牌面素材（160×208 / 132×176）与 `5c28b34` 的座位/中央底分去重。

**不做**：
- 不改 2/3 人跑得快布局与出牌尺寸（仍 `mid` 90×117）。
- 不改斗地主/麻将/结算/规则/协议/服务端/配置/后台/数据库。
- 不追求 `mid` 90×117（旧布局两排装不下：需 240px 而可用仅 198px）。
- 不改写历史 spec/plan 文档（`de436f9` 对应的旧 spec 保留为历史记录）。

## 3. 方案对比（已与用户确认）

| 方案 | 出牌尺寸 | 动作栏 | 12 张宽 | 结论 |
|---|---|---|---|---|
| A 仅改牌档 | 69×90（+4.5%） | 112 | 重叠 45 → 333 ≤ 343 | 增幅过小 |
| **B（采用）** | **74×96（+12%，面积 +25%）** | **100** | 重叠 50，pitch 24 → 338 ≤ 343 | 用户选定 |
| C 极限压缩 | 75×98（+13.6%） | 96 | 重叠 51 → 339 | 钟仅余 2px，且自家 play4 高 98 > 动作栏 96 放不下，否决 |

## 4. 决策表

| # | 决策 | 依据 / 后果 |
|---|---|---|
| D1 | 恢复旧 4 人模板结构：`.pdk__four-top` 只放对家（`.pdk__four-seat-wrap` > Seat + timer）；`.pdk__four-body` 依次为左座侧列、`.pdk__four-stage`、右座侧列；三槽 `PlayArea` 传 `size="play4"`；自家动作栏两处 `PlayArea` 恢复 `:size="myPlaySize"`（4 人 `play4` / 其余 `mid`） | 左右座回侧列，对家居中置顶；三列出牌槽对应旧位置关系；恢复 `myPlaySize` computed |
| D2 | 恢复旧 4 人 CSS：`.pdk__four-body` 为 `grid-template-columns: 292px minmax(0, 1fr) 292px; column-gap: $ftl-space-4; align-items: start;`；`.pdk__four-stage` 两列两行 `grid-template-rows: auto auto`、`align-content: start`、`padding-top: 2px`、`row-gap: $ftl-space-2`、`column-gap: $ftl-space-4`；槽位 `--top { grid-column: 1 / 3; grid-row: 1 }`、`--left { grid-column: 1; grid-row: 2 }`、`--right { grid-column: 2; grid-row: 2 }`；`.pdk__four-top` 去相对定位/绝对居中；`.pdk__four-side` 高度恢复 `$ftl-size-clock-h`；`.pdk__four-slot { min-height: $ftl-card-play4-h }` | 显式 `grid-row` 杜绝自动换行；布局与 807a487 一致 |
| D3 | 令牌：新增 `$ftl-card-play4-w: 74px`、`$ftl-card-play4-h: 96px`、`$ftl-card-overlap-play4: 50px`、`$ftl-size-action-bar-h-four: 100px`；删除 `$ftl-card-overlap-four: 60px` | 12 张 = 74 + 11×(74−50) = **338 ≤ 343**；净露率 24/74 ≈ 32.4%；74/96 = 0.7708 vs 源图 160/208 = 0.7692（差 0.2% ≤ 1.5%） |
| D4 | `Card.vue` 恢复 `play4` 档：size 联合加 `"play4"`；`.card--play4 { flex-basis/width: $ftl-card-play4-w; height: $ftl-card-play4-h; font-size: $ftl-font-card-small; box-shadow: $ftl-shadow-card-sm }`；`.card--small .card__center, .card--play4 .card__center { font-size: $ftl-font-card-small }`；`Hand.vue` / `PlayArea.vue` 类型与注释同步 | 牌档唯一真源；`Hand` 默认仍 `mid` 不变 |
| D5 | 4 人舞台槽内叠放与自家出牌覆盖走 `$ftl-card-overlap-play4`（50）：槽内 `.hand` `padding-left` / `.hand .card` `margin-left`；恢复 `.pdk--four .pdk__my-play :deep(.card + .card) { margin-left: -$ftl-card-overlap-play4 }`；恢复 `.pdk--four .pdk__action-bar { height: $ftl-size-action-bar-h-four }`（100） | 维持「统一 `.hand .card` 负 margin + padding-left」形态；自家出牌 4 人走同档 play4 |
| D6 | 纵向账（750 最小画布）：`.pdk` 734，padding 8 → 内容 726；bar 64 + action 100 + me 256 + 3×gap 4 = 432 ⇒ `.pdk__four` = **294**；body = 294 − top 92 − gap 4 = **198**；stage = padding-top 2 + 96×2 + row-gap 4 = **198**，`198 ≤ 198` 恰好贴合（零余量，整数设计像素无小数） | 牌高 86→96 两排共需 +20px：12px 来自动作栏 112→100，8px 来自旧布局 body 原有底部余量（旧 stage 178 vs body 186）；钟 92 在 100 高动作栏内上下各余 4px |
| D7 | 保留 `5c28b34` 底分去重：`seatProps.baseScore = 0`；2/3 人中央 `.pdk__two-center-base` / `.pdk__scene-base` 保持删除；自己的 `Seat` 不传 `base-score` | 不复活重复底分 |
| D8 | 单测更新（`pdk-board.test.ts`）：**删除 de436f9 反向断言清单**（`:630` `token('ftl-card-overlap-four')`；`:653-656` body 必须 flex/不得 grid；`:657-662` stage 必须 `1fr 1fr 1fr`、无 `grid-template-rows/align-content/padding-top`、全文件不得有 `grid-row:`；`:687-688` `.pdk--four` 两规则必须为空；`:689-695` 全仓剥注释 `play4` 零命中循环）。**恢复/新增断言**：4 人结构（`.pdk__four-top .pdk__seat` 恰 1 个且为 `--top`；`.pdk__four-body` 直接子节点按顺序为 `.pdk__four-side--left`、`.pdk__four-stage`、`.pdk__four-side--right`；左=丁、右=甲、对=乙；right 座带 `--right`/`seat--right`；三槽存在且属于 `.pdk__four-stage`）；4 人出牌三槽与自家出牌均 `.card--play4`、无 `--mid`/`--small`；**源码级逐块正向断言**：`.pdk__four-top` 含 `justify-content: center` 且不含 `position: relative`/`space-between`；`.pdk__four-seat-wrap` 含 `position: relative` 且不含 `position: absolute`；`.pdk__four-side` 含 `height: $ftl-size-clock-h`；`.pdk__four-body` 含 `display: grid`、`grid-template-columns: 292px minmax(0, 1fr) 292px`、`column-gap: $ftl-space-4`、`align-items: start` 且不含 `display: flex`；`.pdk__four-stage` 含 `grid-template-columns: 1fr 1fr`、`grid-template-rows: auto auto`、`align-content: start`、`padding-top: 2px`、`row-gap: $ftl-space-2`、`column-gap: $ftl-space-4` 且不含 `1fr 1fr 1fr`；逐槽断言 `--top { grid-column: 1 / 3; grid-row: 1 }`、`--left { grid-column: 1; grid-row: 2 }`、`--right { grid-column: 2; grid-row: 2 }`，全文件无 `grid-row: 3`、无 `grid-column: 3`；`.pdk__four .pdk__four-seat` 含 `margin-bottom: 0`；`.pdk__four-slot` 含 `min-height: $ftl-card-play4-h`；overlap-play4 三处（槽 `.hand` padding-left、槽 `.hand .card` margin-left、`.pdk--four .pdk__my-play :deep(.card + .card)`）；`.pdk--four .pdk__action-bar` 含 `height: $ftl-size-action-bar-h-four;`。**预算断言**：`play4W=74/play4H=96/overlap=50/actionFour=100`、`slotW=343`、`twelveCards=338`、`fourH=294`、`bodyH=198`、`stageH=198 ≤ bodyH`。**负向清理**：raw `uni.scss` 与 raw `PdkBoard.vue` 不含 `ftl-card-overlap-four`（精确词，不误伤 `overlap-play4`）；正向确认 `$ftl-card-play4-w/h`、`$ftl-card-overlap-play4`、`$ftl-size-action-bar-h-four` 落盘于 `uni.scss`。**保留**：旧 `.pdk__level` 截断四条、`rawBoard` 不含「最小列宽 351」、Seat trustee 选择器断言、`5c28b34` 底分去重断言与金币场余额断言；2 人 `mineOnly` 补 `.pdk__my-play .card--mid` 且无 `--play4`。另：`card-hand-interaction.test.ts` 恢复四档与 `.card--play4` 源码用例（标题/注释「三档」→「四档」；`sourceRatio` 保持 `160/208`）；`play-area-size.test.ts` 恢复 `size="play4"` 用例与类型、同步头部注释 | 机械判据钉死布局与尺寸；本轮「删 `grid-row` 被测试放行」的教训：显式正向断言全部关键规则（含 top 槽跨两列），负向只针对真正应清零的旧三列/旧令牌 |
| D9 | e2e `browser-e2e.mjs`：用 `807a487` 的 4 人 geometry/断言块**整块替换**当前 4 人段（约 1183-1306 行）：等待 `.pdk__four-slot--top`（或三槽）；查询 top/left/right 座、stage、canvas、bar、topSlot、topTimer、board；**删除** de436f9 新增的 `leftSlot/rightSlot/timers` 查询与「三座同一行」「三列出牌舞台」两条断言；恢复旧断言（三座 compact、顶座在左右座上方、舞台夹在左右座之间且在顶座下方、`stage.bottom <= bar.top+1`、`topTimer.bottom <= topSlot.top+1`、铺满画布 ≥96%）。**新增**：`topSlot` 中心≈stage 中心且 `topSlot.width >= stage.width - 1`（钉住跨两列）；`stage.bottom <= bar.top + 1`（旧容差）。注意顶座时钟断言只在顶家回合有意义（非顶家回合条件真空，沿用旧实现，不泛化到全部 timers） | 真浏览器层兜底；spec 状态如实记录是否执行 |

## 5. 实现设计

### 5.1 令牌 `apps/client/src/uni.scss`

- 牌面尺寸档注释恢复**四档**（normal 155×202 / mid 90×117 / small 50×65 / play4 **74×96**）。
- 新增：
  ```scss
  /// 跑得快 4 人共用出牌档（2026-12-27 恢复并放大）：四家统一 74×96，重叠 50。
  /// 12 张 = 74 + 11×(74−50) = 338 ≤ 旧布局单列 343；净露 24/74 ≈ 32.4%。
  $ftl-card-play4-w: 74px;
  $ftl-card-play4-h: 96px;
  ```
  ```scss
  /// 跑得快 4 人共用出牌档（play4 74×96）的相邻重叠量（2026-12-27）：叠放 50 ⇒ pitch 24；
  /// 12 张 = 74 + 11×24 = 338 ≤ 单列 343；净露 24/74 ≈ 32.4%。
  $ftl-card-overlap-play4: 50px;
  ```
  ```scss
  /// 跑得快 4 人动作栏专用高度（2026-12-27）：容纳时钟 92 / play4 96 / 按钮 60，
  /// 比旧 112 少 12px；配合旧布局 body 原有 8px 底部余量，支撑牌高 86 → 96（两排共 +20px）。
  $ftl-size-action-bar-h-four: 100px;
  ```
- 删除 `$ftl-card-overlap-four: 60px`（三列单行方案遗留，无消费者）。

### 5.2 组件

- `Card.vue`：`size?: "normal" | "mid" | "small" | "play4"`；恢复 `.card--play4` 规则与
  `.card--small .card__center, .card--play4 .card__center` 选择器；注释四档 + 源图 160×208。
- `Hand.vue`：`size?: 'normal' | 'mid' | 'small' | 'play4'`；注释同步四档。
- `PlayArea.vue`：`size?: "mid" | "small" | "play4"`；注释「4 人四家出牌统一使用 `play4`（74×96）」。
- `PdkBoard.vue`：
  - 脚本恢复 `myPlaySize` computed（`playerCount === 4 ? "play4" : "mid"`）。
  - 模板按 D1 恢复；4 人三槽 `PlayArea` 加 `size="play4"`；自家 `isEnded` / `isPlaying` 两处
    `PlayArea` 恢复 `:size="myPlaySize"`。
  - 样式按 D2/D5 恢复；保留 `5c28b34` 的底分相关改动与注释；4 人纵向账注释更新为 D6 数字。
  - 顶部注释「4 人局：紧凑环绕（顶部对家 + 左右侧座 + 中央共享出牌区）」恢复。
  - **旧数字注释逐一更新**（不照搬 807a487 旧值）：槽叠放注释（74/50/pitch 24/338≤343）、动作栏纵向账注释（时钟 92 / play4 96 / 按钮 60、action 100、four 294、stage 198）、`.pdk--four .pdk__my-play` 注释（overlap-play4 50）、`Card.vue` play4 注释（74×96）、`PlayArea.vue` 注释（12 张 338）、`Hand.vue` 文档中的档位说明。

### 5.3 测试 / e2e

- `apps/client/test/pdk-board.test.ts`
  - 4 人结构：`.pdk__four-top .pdk__seat` 恰 1 个且为 `--top`；`.pdk__four-body > *` 恰 3 个
    （`.pdk__four-side--left` / `.pdk__four-stage` / `.pdk__four-side--right`）；左 = 丁、右 = 甲、对 = 乙；
    `.pdk__four-side--right .pdk__seat--right` 与 `.seat--right` 存在。
  - 4 人出牌：三槽与自家出牌均 `.card--play4`，无 `.card--mid`/`.card--small`。
  - 源码级（逐块正向断言 + 精确负向清理，详见 D8）：`.pdk__four-top` 居中/非绝对；`.pdk__four-seat-wrap` 相对定位；
    `.pdk__four-side` 高度 92；body 网格 `292px minmax(0,1fr) 292px` 且非 flex；stage 两列两行 +
    `align-content: start` + `padding-top: 2px` + `row-gap/column-gap`；逐槽 `grid-column/grid-row`
    （top `1 / 3` + 1、left `1` + 2、right `2` + 2）；无 `grid-row: 3`、无 `grid-column: 3`、
    stage 无 `1fr 1fr 1fr`；`.pdk__four .pdk__four-seat { margin-bottom: 0 }`；
    槽 `min-height: $ftl-card-play4-h`；overlap-play4 三处；`.pdk--four .pdk__action-bar` 100；
    raw `uni.scss` / `PdkBoard.vue` 不含 `ftl-card-overlap-four`；新 token 正向落盘。
  - 保留 `5c28b34` 底分去重断言与金币场余额断言；2 人 `mineOnly` 补 `mid` 且无 `play4`。
- `apps/client/test/card-hand-interaction.test.ts`：恢复 `['4人出牌', 'ftl-card-play4-w', 'ftl-card-play4-h']`
  档位表；恢复 `.card--play4` 源码用例（断言 `$ftl-card-play4-w/h` 与字号降档）；
  标题/注释「三档」改「四档」；`sourceRatio` 保持 `160 / 208`（2x 素材不变）。
- `apps/client/test/play-area-size.test.ts`：恢复 `size="play4"` 有用例与类型联合、更新头部注释。
- `scripts/browser-e2e.mjs`：按 D9 用 `807a487` 4 人 geometry/断言块整块替换当前 4 人段，
  删除 de436f9 的 `leftSlot/rightSlot/timers` 查询与「三座同一行」「三列出牌舞台」两条断言，
  保留/新增顶座、舞台夹在左右座之间、`topTimer`、`topSlot` 跨两列、铺满画布断言。

## 6. 测试判据

| 改动面 | 命令 | 预期 |
|---|---|---|
| 客户端定向 | `corepack pnpm -C apps/client test -- --run test/pdk-board.test.ts test/card-hand-interaction.test.ts test/play-area-size.test.ts test/seat-layout.test.ts test/asset-budget.test.ts test/board-full-bleed.test.ts test/ui-tokens.test.ts test/table-bid-ui.test.ts` | 全绿（先红后绿） |
| 类型/构建 | `corepack pnpm -C apps/client run lint`、`corepack pnpm -C apps/client run build:h5` | 通过 |
| 客户端全量 | `corepack pnpm -C apps/client test` | 除既有无关 `app-endpoint.test.ts` 外全绿（如实记录） |
| 真浏览器 pdk4 | `node scripts/browser-e2e.mjs --scenario pdk4` | 环境具备真栈时通过；否则如实记录未执行 |

## 7. 错误处理与边界

- 纵向零余量（stage 198 = body 198）：全部整数设计像素，无四舍五入；若后续再改动作栏/顶行高度需同步重算。
  ⚠️ `.pdk__bar` 是 `min-height`、`.pdk__me` 为内容自动高度：二者不得增高（字体放大/内容新增会直接挤掉 body 高度并溢入动作栏）。
  动作栏与舞台间距：`.pdk` 子项间有 4px gap ⇒ 舞台底到动作栏顶净距 4px，动作栏内时钟距舞台 8px、自家出牌距舞台 6px。
- 12 张 338 ≤ 343 余 5px；重叠常量不随张数变化（与手牌重叠恒等纪律一致）。
- 2/3 人无任何变化：`myPlaySize` 返回 `mid`，动作栏仍 140，槽仍 `mid`/overlap-mid 56。
- 免费场座位不显示底分（`baseScore: 0`）；金币场余额照常显示。
- 4 人最多 12 张单行；若规则未来允许 >12 张需重算预算（本次不改规则）。

## 8. 风险

- 恢复旧布局会退掉 `de436f9` 的三列单行与 `mid` 大牌，属于用户确认的回退；2x 素材保留，74×96 下观感仍应清晰。
- 动作栏 100 比旧 112 矮，需确认：时钟 92（上下余 4px）、play4 96（上下余 2px）、按钮 60（`.pdk__action-bar :deep(.btn)` min-height 60）均放得下；若真机观感拥挤需回退动作栏到 112（则牌高退回 90，宽须同步回到 69——即方案 A 的 69×90，否则 74/90 比例会红）。
- 源码测试大量逐字匹配 CSS，修改时需保持注释与规则文本匹配；已按旧测试形态整理。
- e2e 需要真栈；无环境时如实记录未执行。

## 9. 涉及文件

- `apps/client/src/uni.scss`
- `apps/client/src/components/Card.vue`
- `apps/client/src/components/Hand.vue`
- `apps/client/src/components/PlayArea.vue`
- `apps/client/src/components/table/pdk/PdkBoard.vue`
- `apps/client/test/pdk-board.test.ts`
- `apps/client/test/card-hand-interaction.test.ts`
- `apps/client/test/play-area-size.test.ts`
- `scripts/browser-e2e.mjs`

## 10. 审查记录

**独立设计对抗审查（2026-12-27，子代理）**：结论「需修订」，无阻断、3 高、6 低；处置如下：
- **H1（高，已修）**：D8 补全源码级逐块正向断言（`.pdk__four-top` 居中/非绝对、`.pdk__four-seat-wrap` relative、`.pdk__four-side` 高度 92、body 网格且非 flex、stage 两列两行 + padding/row-gap/column-gap、**top 槽 `grid-column: 1 / 3`**、逐槽 `grid-column/grid-row`、`margin-bottom: 0`、`grid-row: 3`/`grid-column: 3` 负向）；§5.3 同步。
- **H2（高，已修）**：负向清理改为精确词 `/ftl-card-overlap-four/` 与 `grid-column: 3`，避免与恢复后 right 槽合法的 `grid-column: 2` 冲突；其余改为逐槽正向断言。
- **H3（高，已修）**：D9 明确用 807a487 4 人 geometry/断言块整块替换当前 4 人段，删除 `leftSlot/rightSlot/timers` 查询与「三座同一行」「三列出牌舞台」两条断言；`topTimer` 断言仅针对顶家回合、不泛化到全部 timers。
- **L1**：§7/§8 记录零余量代价（bar/me 不得增高；时钟/自家牌距舞台 4px/2px）；e2e 保留 `+1` 容差。
- **L2**：D6/§5.1 修正 +20px 来源表述；§8 回退说明改为 69×90；§3 方案 C 补「自家牌 98 > 动作栏 96」；§5.2 列明需更新的旧数字注释。
- **L3**：D8 明确删除清单与保留清单；`card-hand-interaction` 标题改四档、保留 `sourceRatio 160/208`；`play-area-size` 头部注释更新。
- **L4**：负向清理改扫 raw 文本并精确词匹配；增加新 token 正向落盘断言。
- **L5**：补 2 人自家出牌 `mid` 回归；4 人 body 子节点顺序断言。
- **L6**：§6 定向测试补 `test/table-bid-ui.test.ts`。

**独立代码审查（2026-12-27，子代理）**：审查范围 `03c0bc5` / `51ab1cf` / `158da10` / `d39fa51` / `8977005`。结论 **通过**（Critical 0 / Important 0 / Minor 5）；已处置：
- Minor 1：回填 spec/plan 状态与审查记录；真栈 `browser-e2e.mjs --scenario pdk4` 本环境未执行（仅 `node --check` 语法校验），如实记录。
- Minor 2：修正 §7 间距表述为 4px gap 下的实际净距（时钟 8px / 自家出牌 6px）。
- Minor 3：修正 `Card.vue` `.card__center` 与 `Hand.vue` 注释档位表述。
- Minor 4：`pdk-board.test.ts` 逐槽 `grid-row/grid-column` 正则锚定分号；补三槽为 `.pdk__four-stage` 直接子节点断言。
- Minor 5：`play-area-size.test.ts` 默认档补 `card--play4` 不存在断言。
- 全量验证：`corepack pnpm -C apps/client test` 2518 passed / 2 skipped / 1 failed（既有无关 `app-endpoint.test.ts` 语法错误）；`lint`（vue-tsc）通过；`build:h5` 通过。

