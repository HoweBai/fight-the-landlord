# 左右家已胡亮牌 2 列网格放大实现计划

> spec：`docs/superpowers/specs/2026-12-27-mahjong-side-reveal-grid-design.md`。分支：`dev`。
> 验证：`./node_modules/.bin/vitest run`（apps/client）与 `./node_modules/.bin/vue-tsc --noEmit`。

## Task 1：布局几何 + checks（`mahjong-layout-v21.ts` + layout 测试，原子提交含组件/Board 以保全量绿）

> 布局输出新增 `BacksSideV21.cols/gap` 与网格 rect 后，Board/组件需同步消费；同一提交完成。

**Files**：
- `apps/client/src/game/mahjong-layout-v21.ts`
- `apps/client/src/components/table/mahjong/MahjongHandBacks.vue`
- `apps/client/src/components/table/mahjong/MahjongBoard.vue`
- `apps/client/test/mahjong-layout-v21.test.ts`
- `apps/client/test/mahjong-hand-backs.test.ts`
- `apps/client/test/mahjong-board.test.ts`

### 1.1 布局实现
- Tokens 新增：`sideRevealCols: 2`、`sideRevealTileW: 56`、`sideRevealTileH: 45.714`、`sideRevealMeldOverlap: 6`（gap 用 `T.gap=4`）。
- `BacksSideV21` 增 `cols: number`、`gap: number`。
- 计算：
  ```ts
  const revealRows = (n: number): number => Math.max(1, Math.ceil(n / T.sideRevealCols));
  const revealGridW = T.sideRevealCols * T.sideRevealTileW + (T.sideRevealCols - 1) * T.gap; // 116
  const revealGridH = (n: number): number => {
    const rows = revealRows(n);
    return rows * T.sideRevealTileH + (rows - 1) * T.gap;
  };
  const leftRevealed = seats.left.revealed;
  const leftBacks = leftRevealed
    ? rect(sideBackLeft, sideBackTop, revealGridW, revealGridH(seats.left.handCount))
    : rect(sideBackLeft, sideBackTop, sideBackW, sideBackHeight(seats.left.handCount));
  const rightRevealed = seats.right.revealed;
  const rightRevealRight = W - sideBackLeft;
  const rightBacks = rightRevealed
    ? rect(rightRevealRight - revealGridW, sideBackTop, revealGridW, revealGridH(seats.right.handCount))
    : rect(sideBackRight, sideBackTop, sideBackW, sideBackHeight(seats.right.handCount));
  ```
- 副露：
  ```ts
  const sideMeldBox = (sizes: number[], x: number, top: number, overlap = T.sideMeldOverlap): Rect => { ... groupH 用 overlap ... rect(x, top, sideMeldTileW + 4, h) };
  const leftMeldTop = leftRevealed ? bottom(leftBacks) + T.gap : sideBackTop;
  const leftMeldBoxX = leftRevealed ? sideBackLeft : leftMeldX;
  const leftMelds = sideMeldBox(seats.left.meldSizes, leftMeldBoxX, leftMeldTop, leftRevealed ? T.sideRevealMeldOverlap : T.sideMeldOverlap);
  const rightMeldTop = rightRevealed ? bottom(rightBacks) + T.gap : sideBackTop;
  const rightMeldBoxX = rightRevealed
    ? W - sideBackLeft - (sideMeldTileW + 4)
    : W - leftMeldX - (sideMeldTileW + 4);
  const rightMelds = sideMeldBox(seats.right.meldSizes, rightMeldBoxX, rightMeldTop, rightRevealed ? T.sideRevealMeldOverlap : T.sideMeldOverlap);
  ```
- backs 输出 left/right：`rect/tileW/tileH/pitch/count` + `cols: revealed ? 2 : 1`、`gap: revealed ? T.gap : 0`（亮牌 `tileW=T.sideRevealTileW`、`tileH=T.sideRevealTileH`；非亮牌 `tileW=sideBackW`、`tileH=T.sideBackH`）。
- tr 输出：left/right backs 增加 `cols: base.backs.left.cols`、`gap: len(base.backs.left.gap)`。
- checks：
  - `leftBacks/rightBacks 未贴左/右列` 保持原外缘公式（左 left=sideBackLeft；右 right=W-sideBackLeft）不变。
  - `leftMelds 未贴左列`: 期望 `leftRevealed ? sideBackLeft : leftMeldX`；`rightMelds 未贴右列`: 期望 `rightRevealed ? W - sideBackLeft : W - leftMeldX`（用 `near(right(rightMelds), ...)`）。
  - `leftMelds/rightMelds 未随中线弹性`: 亮牌侧改为 `top === bottom(leftBacks)+T.gap`（否则 `sideBackTop+dy`）。注意 `sideBackTop` 已含 `+dy`。
  - 新增 checks（文案与源码 needle 一致）；另新增 `leftMelds 距上浮手牌不足 4` / `rightMelds 距上浮手牌不足 4`：`melds.width>0 && bottom(melds) > handTop - T.handLift - 4 + 0.01`；melds.left/right 输出 `overlap` 亮牌侧用 `T.sideRevealMeldOverlap`（普通侧 4），缩放同步 len(overlap)；
    - `leftBacks 亮牌网格尺寸异常`：`seats.left.revealed && (!near(leftBacks.width, revealGridW) || !near(leftBacks.height, revealGridH(seats.left.handCount)))`
    - `rightBacks 亮牌网格尺寸异常` 同理；
    - `leftMelds 未排在亮牌下方`：`leftRevealed && leftMelds.width>0 && !near(leftMelds.top, bottom(leftBacks)+T.gap)`
    - `rightMelds 未排在亮牌下方` 同理。
  - 现有 solid 碰撞循环自动覆盖 backs/ melds 新 rect；矩阵（400 + 256 + 16）必须全空。

### 1.2 HandBacks 组件
- props 增 `revealedCols?: number`（default 1）。
- computed：
  ```ts
  const revealColumns = computed(() => {
    const cols = Math.max(1, Math.floor(props.revealedCols));
    const tiles = props.revealed?.tiles ?? [];
    if (!props.revealed || !vertical.value || cols <= 1 || tiles.length === 0) return null;
    const rows = Math.ceil(tiles.length / cols);
    return Array.from({ length: cols }, (_, c) => ({
      key: `col-${c}`,
      tiles: tiles
        .map((tile, idx) => ({ tile, idx }))
        .slice(c * rows, c * rows + rows),
    }));
  });
  ```
- 模板 root 增加 class `mj-backs--grid`（当 `revealColumns`）；root `:style="revealColumns ? { gap: `${gap}px` } : { gap: vertical ? '0px' : `${gap}px` }"`。`revealColumns` 对 revealedCols 做有限数/floor/clamp 回退；空列不渲染；列内 tile key 用 `idx`、`--ftl-delay` 用全局 `idx*40ms`。
- 新增分支 `v-if="revealColumns"`：`<view v-for="col in revealColumns" :key="col.key" class="mj-backs__col">` 内沿用现有 MahjongTile（revealed 分支、`:w="tileW" :h="tileH"`、direction、key、class anim-reveal-in、`--ftl-delay` 用 `idx*40ms`），**不设 marginTop**；现有 `v-if="revealed"` 分支改为 `v-else-if="revealed"` 走旧单列/横排/保留 marginTop 逻辑（default cols=1 零回归）。
- 样式新增（**放在 `.mj-backs--vertical` 之后**）：`.mj-backs--grid { flex-direction: row; flex-wrap: nowrap; align-items: flex-start; justify-content: flex-start; }`、`.mj-backs__col { display: flex; flex-direction: column; flex-wrap: nowrap; justify-content: flex-start; }`；列 inline `:style="{ gap: gap + 'px' }"`。源码闸断言 grid 规则在 vertical 之后且含 row/flex-start。
- 源码闸：不新增动画/计时器/裸 1px/hex。

### 1.3 Board
- `backsProps` 左右分支返回增加 `gap: backs.gap`、`revealedCols: backs.cols`（top 分支保持 `gap: backs.gap`、不传 revealedCols 或传 1）。
- 其余不变。

### 1.4 测试（先写失败断言）
- `mahjong-layout-v21.test.ts`：
  - 普通状态 anchors 不变；新增 `BacksSideV21` cols=1/gap=0 断言；
  - 新用例 `revealedSide`：1334×750：
    `l.backs.left.rect = {left:176, top:128, width:116, height: ceil(13/2)=7 → 7*45.714+6*4=343.998}`，`tileW=56`、`tileH=45.714`、`cols=2`、`gap=4`；
    `right`：`right(right.rect)=1158`、`left=1042`、同高；顶/自家不受影响；`checks=[]`；
  - 新用例 revealed+副露（自造左/右 revealed + [3,3]、handCount 8）：网格高 `4*45.714+3*4=194.856`；左 meld `{left:176, top:326.856, width:40.4, height:2*(3*29.7141-2*6)+8=162.284}`（overlap 6）、`overlap=6`；右镜像（右侧 revealed 也覆盖）；
  - `revealedGang`（left revealed 1 张、4 组 4 牌）checks empty；断言 `left.melds.rect.top = 177.714`、`overlap=6`、`bottom(melds)=605.14 ≤ handTop-10-4`；
  - 400/256/16 矩阵保持全绿；缩放循环补 backs cols/gap 与 revealed meld overlap 断言；源码 needle 新增 4 条 check 文案 + 2 条上浮手牌间距文案，保留 `leftMelds/rightMelds 未随中线弹性` 文案（分支实现）。
- `mahjong-board.test.ts`：
  - 亮牌侧用例（现有 leftHu）断言左侧 `MahjongHandBacks` props `revealedCols=2`、`gap=4`、`tileW=56`、`tileH=45.714`，且 `.mj-backs-slot--left .mj-backs__col` 有 2 列（2 张牌 → 列优先：左列 1、右列 1）；top 亮牌 `revealedCols` 不为 2（1/undefined）且仍单行；普通牌背侧 cols=1/gap=0 props。
  - 现有揭示翻牌/其它测试保持绿。
- `mahjong-hand-backs.test.ts`：
  - `revealedCols=2` + direction left + 5 张：`.mj-backs__col` 2 列，列 1 3 张、列 2 2 张（列优先 rows=3: col0 idx0..2, col1 idx3..4），tile 无 `margin-top`，root class 含 `mj-backs--grid` 且 style 含 `gap: 4px`、列 style 含 gap；tile src 顺序与 idx 对应；`anim-reveal-in` 延迟 idx*40ms（col1 首张 120ms）；1 张时只渲染 1 列；非有限/1 回退旧路径；源码闸 `.mj-backs--grid` 在 `.mj-backs--vertical` 之后且含 row/flex-start；
  - 默认（不传 revealedCols）旧路径 `margin-top` 叠压断言保持；count 0/14 截断保持。

## Task 2：全量验证 / 代码审查 / 文档

1. 定向：layout-v21、hand-backs、board、ui-tokens。
2. `vue-tsc --noEmit`。
3. 全量 `vitest run`（含 app-endpoint；已知偶发超时可单跑复核）。
4. 独立代码审查（子代理）→ 修 Critical/Important → 重跑。
5. 回填 spec/plan 审查记录；提交。

## Global Constraints

- 不改协议/服务端/规则/结算/音效/大厅/历史/admin/素材；不改对家亮牌/牌河/座位牌/操作条/决策带。
- 无动画类新增/计时器/裸 1px/hex；现有 `anim-reveal-in` 与 `--ftl-delay` 沿用。
- 提交拆分为：规格/计划文档提交 + 代码原子提交（布局+组件+Board+测试同时绿）。

## 计划审查记录（独立计划对抗审查 · 2026-12-27）

- 审查发现（High 1）亮牌+4 杠副露与上浮手牌重叠 → 采纳 `sideRevealMeldOverlap=6` + 上浮手牌间距 checks/测试。
- 审查发现（High 2）HandBacks 网格 CSS 契约 → 采纳 `.mj-backs--grid` 置于 vertical 之后 + 列 gap + 源码闸。
- 低优：列优先全局 delay/key、右侧 revealed+副露精确用例、缩放 cols/gap 断言、旧 check 文案保留、revealedCols 回退 → 已纳入 Task 1。
- 状态：Task 1（`c32d25a`）完成；Task 2 全量验证与独立代码审查完成（Important 1 项修复另提交；验证见 spec §6）。
