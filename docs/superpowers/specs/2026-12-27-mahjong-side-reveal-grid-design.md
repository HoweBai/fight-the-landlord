# 左右家已胡亮牌 2 列网格放大（图1 方案 A）设计 spec

> 日期：2026-12-27。分支：`dev`。状态：已实现并通过独立代码审查（设计审查见 §5，代码审查见 §6）。
> 依据：用户 2026-12-27 截图图1 反馈左右家胡牌亮牌太小看不清，确认采用 mockup 方案 A
> （`docs/superpowers/demos/2026-12-27-mahjong-side-reveal-options-compare.png`）：
> 左右家亮牌由 1 列重叠竖排改为 **2 列 × 最多 7 行网格**，每张约 56×45.7 设计 px、完整不重叠。

## 1. 背景与问题

- 左右家 `revealedHands` 亮牌复用牌背槽：`sideBackW=30.34`、`sideBackH=45.714`、`pitch=22`；
  横置 `left/right` 素材 `49×40` 在竖槽 `aspectFit` 后实际约 `30×25` 设计 px，手机上约 13×11 CSS px，
  14 张单列重叠 → 看不清。
- 方案 A 对比：侧列宽 116 设计 px、2 列 × 7 行，每张 `56×45.714` 设计 px（素材比例 1.225 正好填满），
  上下左右 gap 4；物理约 24.7×20 CSS px，完整显示不重叠。

## 2. 范围

**做**
- `apps/client/src/game/mahjong-layout-v21.ts`：
  - 新增 tokens `sideRevealCols: 2`、`sideRevealTileW: 56`、`sideRevealTileH: 45.714`、`sideRevealMeldOverlap: 6`（网格 gap 复用 `T.gap=4`）；
  - 左右家 `seats.*.revealed === true` 时 `backs.left/right` 矩形按 2 列网格计算并用新尺寸；
    `BacksSideV21` 增加 `cols`（1 普通 / 2 亮牌）与 `gap`（0 / 4）；
  - 亮牌侧副露列改排在亮牌网格**下方**（避免与加宽网格横向相撞）；
  - checks 更新（网格尺寸、副露下方锚点、贴边/弹性断言分支），保持 400+256+16 矩阵全绿。
- `apps/client/src/components/table/mahjong/MahjongHandBacks.vue`：
  - 新增 prop `revealedCols?: number`（默认 1）；竖排亮牌且 `revealedCols>1` 时按列分组渲染
    （列内 flex column、列间 flex row，gap 取 `gap` prop），不设 `margin-top` 叠压；
  - `revealedCols=1`（默认）保持既有单列叠压渲染与测试完全不变。
- `apps/client/src/components/table/mahjong/MahjongBoard.vue`：左右家 `backsProps` 传 `revealedCols: backs.cols`、
  `gap: backs.gap`（普通牌背 cols=1/gap=0，与旧值一致）；对家行为不变。
- 测试：layout 规格/矩阵 + Board 亮牌 props/列 DOM + HandBacks 2 列渲染与旧路径回归。

**不做**
- 不改对家（top）亮牌、自家手牌/亮牌渲染；不改牌河/座位牌/操作条/决策带；
- 不改协议/服务端/规则/结算/音效/大厅/历史/admin；不改素材尺寸；不改动画类/不新增计时器；
- 不实现图1 的方案 B/C；不改图2/图3 已完成内容。

## 3. 决策表

| # | 决策 | 依据 / 后果 |
|---|---|---|
| D1 | 亮牌网格几何：`cols=2`，`tileW=56`、`tileH=45.714`、`gap=T.gap=4`；`rows=ceil(handCount/2)`；`gridW=2*56+4=116`；`gridH=rows*45.714+(rows-1)*4`。左侧 `rect(sideBackLeft, sideBackTop, 116, gridH)`；右侧右缘对齐旧列右缘：`left = W - (outer+seatW+sideBackGap) - 116`。非 revealed 仍为原 30.34×pitch22 牌背列 | 与 mockup A 一致；最紧 1334 设计宽 + hud1.4：sideBackLeft=222.4、网格右缘 338.4 < 左河 345（余 6.6）；基础 1334×750 网格 176..292 / 右 1042..1158；矩形由现有 solid checks 参与碰撞（河/座位牌/角标/callout/prompt 等） |
| D2 | `BacksSideV21` 增 `cols`（普通 1 / 亮牌 2）与 `gap`（普通 0 / 亮牌 4）；亮牌时 `tileW=56`、`tileH=45.714`、`rect=网格 rect`；`pitch` 字段保留原值（亮牌网格不消费）；缩放输出 `cols` 原值、`gap=len(base.gap)`、`tileW/H=len(...)`、`rect=tr(...)` | Board 可透传列数/gap；旧测试普通锚点逐值不变 |
| D3 | 亮牌侧副露：若 `seats.left.revealed && meldSizes.length>0`，左侧 `meldBox x=sideBackLeft, top=bottom(leftBacks)+T.gap`；右侧镜像 `x=W-sideBackLeft-(sideMeldTileW+4), top=bottom(rightBacks)+T.gap`；未亮牌侧维持原 lane（`leftMeldX=sideBackLeft+sideBackW+4`、`right=W-leftMeldX-(...)`）。`sideMeldBox` 增加 top 参数 | 避免副露与 116 宽网格重叠；亮牌侧副露 overlap 用 `sideRevealMeldOverlap=6`（普通侧仍 4），叠放最大场景 revealedGang（1 张 + 4 组 4 牌）副露高 = 4*(4*29.7141-3*6)+3*8 = 427.43，底部 = 128+45.714+4+427.43 = 605.14 ≤ handTop−handLift−4 = 616（留 10.86）；新增副露距上浮手牌 ≥4 与副露×上浮手牌 checks |
| D4 | checks 更新：`leftBacks/rightBacks 未贴左/右列` 仍用网格矩形贴边（同一外缘）；`leftMelds/rightMelds 未贴左/右列` 与 `未随中线弹性` 按 `revealed` 分支（亮牌侧贴 `sideBackLeft` / 镜像 + top=网格底+4）；新增 `leftBacks 亮牌网格尺寸异常` / `rightBacks 亮牌网格尺寸异常`（仅 revealed 时校验 width=116、height=rows*45.714+(rows-1)*4）与 `leftMelds 未排在亮牌下方` / `rightMelds 未排在亮牌下方`（revealed 且有副露时 top=bottom(back)+4） | 机械矩阵防回归；源码 needle 测试同步新增文案 |
| D5 | `MahjongHandBacks`：新增 prop `revealedCols?: number` 默认 1（非有限/≤1 回退 1）；新增 `revealColumns` computed（仅 `revealed && vertical && cols>1`）：`rows=ceil(n/cols)`，列 `c` 取索引 `c*rows .. c*rows+rows-1`（列优先），空列不渲染；模板在 `revealColumns` 模式下渲染 `v-for col` `.mj-backs__col`（inline `gap: gap px`；列内 flex column），根增加类 `.mj-backs--grid`，**CSS 规则置于 `.mj-backs--vertical` 之后**：`flex-direction: row; flex-wrap: nowrap; align-items: flex-start; justify-content: flex-start;`；根 inline style：grid 模式 `gap: gap px`，否则维持 `vertical ? '0px' : gap px`；tile 不设 marginTop；`--ftl-delay` 用全局序号 `idx*40ms`，tile key 含 `revealNonce`+全局序号；其余单列/top 路径保持旧模板与 `margin-top` 叠压 | 不用 CSS grid，规避小程序/WebView 兼容差异；列优先与 mockup 一致；`.mj-backs--grid` 覆盖 vertical 的 column/center；旧 `revealedCols=1` 零回归；动画两列按全局顺序错峰 |
| D6 | `MahjongBoard.backsProps` 左右家传 `revealedCols: backs.cols`、`gap: backs.gap`；对家不传 `revealedCols`（默认 1）；`count` 仍为 `v.revealed ? 0 : cardCount` | 亮牌槽宽高来自 layout backs.rect（已是网格尺寸）；普通牌背 cols=1/gap=0 与旧行为一致 |
| D7 | 测试：layout 新增 revealedSide/revealedGang 精确 rect + 自造 left/right revealed+melds 用例 + 矩阵数量不变；`mahjong-hand-backs.test.ts` 新增 `revealedCols=2` 列分组/无 marginTop/列数/顺序 + 默认 cols=1 旧叠压回归；`mahjong-board.test.ts` 亮牌侧 backs props `revealedCols=2`、`gap=4` 与两列 DOM 数量/顺序；源码 needle 新增 check 文案 | 防假绿：断言真实列结构与具体 rect；现有旧测试保持原语义 |

## 4. 边界与风险

- 亮牌 + 4 组满杠极端态：亮牌侧副露用 overlap 6（普通侧仍 4），底边 605.14，距上浮手牌顶（handTop−handLift=620）留 14.86、距「上浮手牌−4」预算线 616 余 10.86；新增 checks：`leftMelds/rightMelds 距上浮手牌不足 4`（bottom > handTop−handLift−4）与 `corner/back×上浮手牌` 覆盖。
- revealed 网格与左侧 callout（右缘 168）、角标（右缘 136）横向留 8 / 40 gap；与右河在窄帧留 6.6；均由 solid checks 守护。
- `revealedCols>1` 仅在 `revealed && vertical` 生效，top 亮牌/普通牌背不受影响。
- 牌数 ≤14 由渲染契约决定：rows ≤7；手牌 1 张时 1 行 2 列分配只渲染 1 张（列优先，左列 1 张）。
- 不改既有亮牌翻转动画时序与 `revealNonce`。


## 5. 审查记录（独立设计对抗审查 · 2026-12-27）

| 级别 | 发现 | 处置 |
|---|---|---|
| 高 1 | revealed+4 杠副露底边 629.14 与选中上浮手牌（handLift=10，顶 620）横向重叠 ~9px，现有 solid checks 用未上浮 hand 抓不到 | 采纳：`sideRevealMeldOverlap: 6` 用于亮牌侧副露（普通侧仍 4），底边 605.14 ≤616 预算；`melds.left/right.overlap` 输出同步 6；新增 checks `leftMelds 距上浮手牌不足 4` / `rightMelds 距上浮手牌不足 4`（`bottom > handTop - handLift - 4`）并在测试断言 revealedGang checks 空 |
| 高 2 | D5 CSS 契约不完整：vi 未覆盖 `.mj-backs--vertical`(column/center) 与 gap=0，两列会竖排/不对齐/无 gap | 采纳：新增 `.mj-backs--grid` 规则置于 vertical 之后（row + flex-start + nowrap），根 inline style 按模式给 gap；列 `.mj-backs__col` 自身 gap；测试+源码闸断言 |
| 低 | 列优先/动画 delay/key、右侧 revealed+meld 无矩阵覆盖、缩放循环 cols/gap 断言、handoverlap 数值措辞、revealedCols 非有限回退、旧 check 文案保留 | 已纳入 D5/D7 与计划测试清单（新增右侧 revealed+[3,3] 精确用例；保留旧 `leftMelds 未随中线弹性` 文案分支） |


## 6. 代码审查记录（独立代码审查 · 2026-12-27）

审查范围：`c18da6a..HEAD`（`c32d25a` 实现 + 后续修复）。结论：无 Critical；Important 1 项已修：
- `revealColumns` 对列数加了 `tiles.length` 上限，导致 1 张亮牌回退旧单列路径（56px 牌在 116 槽内居中而非左对齐、丢 grid class）；已移除上限，仅保留空列过滤；测试改为断言 1 张仍走网格且只渲染 1 个非空列。
- Minor：部分新 check 为自引式措辞回归针（真实守护为精确值测试/solid 碰撞/上浮手牌间距 checks）——保留；plan 状态回填完成。

验证记录：
- 定向：`mahjong-layout-v21`、`mahjong-hand-backs`、`mahjong-board` 149 例通过；`ui-tokens`/`mahjong-skin`/`animations` 59 例通过；`vue-tsc --noEmit` 通过。
- 全量 client：`vitest run` 183 files passed / 2 skipped，2541 tests passed / 2 skipped；审查修复后定向 149 例复跑通过。
