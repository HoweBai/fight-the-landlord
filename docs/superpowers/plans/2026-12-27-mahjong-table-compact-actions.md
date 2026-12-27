# 川麻牌桌座位牌瘦身 + 居中操作条（方案 B · 72% 半透明面板）实现计划

> 对应 spec：`docs/superpowers/specs/2026-12-27-mahjong-table-compact-actions-design.md`
> 分支：`dev`。纯客户端展示层切片。已过独立计划对抗审查并修订（见文末「计划审查记录」）。
> 验证命令：
> - 定向：`pnpm -C apps/client exec vitest run test/<file>.test.ts`
> - 全量：`pnpm -C apps/client test`、`pnpm -C apps/client run lint`

## Global Constraints

- 不改协议/服务端/规则/结算/音效/大厅/历史/admin/其它玩法牌桌/历史布局文件 `mahjong-layout(-v2/-v3).ts`。
- 不改决策带、听牌带、自家胡牌浮条、座位 callout 组件、手牌/牌河/中央盘几何。
- 不新增 JS 计时器、不新增动画类；所有新样式走 `--mj-u`/`--mj-hs` 与 SCSS token，无裸 hex / 裸 `1px`。
- **每个提交都保持全量 client 测试与 `pnpm -C apps/client run lint` 绿**（因此布局/PlayActions/Board 必须同一原子提交，见计划审查 高 1）。
- TDD：先改/写失败测试 → 跑红 → 最小实现 → 跑绿 → 提交（commit 尾行 attribution）。
- 不夹带无关重构。

## Task 1：座位牌组件瘦身（`MahjongSeatChip.vue`，独立可提交）

**Files**：`apps/client/src/components/table/mahjong/MahjongSeatChip.vue`、`apps/client/test/mahjong-seat-chip.test.ts`

**步骤（TDD）**：
1. 更新 `mahjong-seat-chip.test.ts`：
   - 头像盒断言保留 `30px * var(--mj-u, 1) * var(--mj-hs, 1)`（写进 `--mj-u * --mj-hs` 表）；
   - `.mj-chip` padding 断言右距 `6px`，且规则中不含 `38px`；
   - 头注释断言不需要；其余昵称 15 / 分数 12 / 省略规则保持。
2. 跑红 → 改 `MahjongSeatChip.vue`：`.mj-chip` padding `4h 6h 4h 4h`；`.mj-chip__avatar-box` 宽高 `30px * u * hs`；文件头注释改为「无右侧角标留白；文本区 70h−4px」。
3. 跑绿 → 提交 `feat(client): 麻将座位牌瘦身（头像 30h、去右侧 38h 留白）`。

## Task 2：布局 v21 + 居中操作条组件 + Board 接线（同一原子提交）

> 原因：布局删除 `discard/playSlots`、PlayActions 改必填 `barStyle`、Board 改接线与显示门控三者互为编译/运行依赖，拆开提交会让中间提交全量测试/vue-tsc 红。

**Files**：
- `apps/client/src/game/mahjong-layout-v21.ts`
- `apps/client/src/components/table/mahjong/MahjongPlayActions.vue`
- `apps/client/src/components/table/mahjong/MahjongBoard.vue`
- `apps/client/test/mahjong-layout-v21.test.ts`
- `apps/client/test/mahjong-play-actions.test.ts`
- `apps/client/test/mahjong-board.test.ts`

### 2.1 布局接口

- Tokens：`seatPlateW 116`、`topPlateTop 84`、`sidePlateTop 290`；新增 `badgeOutY 12`、`sideBackGap 48`、`playBtnW 88`、`playBtnH 56`、`playBtnGap 8`；删除 `discardW/H/discardTop/playSlotGap`、`badgeOverhangTop/Bottom`、死 token `selfPlateTop`。
- `hud = clamp(rawHud, 1, 1.4)`（删除 `maxHandHalf`/`hudByWidth`）。
- 几何：见 spec §5.1；`sideBackLeft = outer + seatW + T.sideBackGap`（左右两侧含右列 `sideBackRight` 都必须用 `T.sideBackGap` 取代字面量 44）；`selfPlateTop = handTop - T.handLift - 4 - badgeOutY*hud - seatH`。
- `playBar`：帧内 `const playBar = prompt`（供 checks），`BaseLayout` 增 `playBar: Rect`（帧返回 `playBar: prompt`），输出层 `playBar: tr(base.playBar)`（与已 `tr` 的 `prompt` 同值）；`TableLayoutV21` 删除 `discard/playSlots`、新增 `playBar`；`rects` 不加入 `playBar`，删 `discard/playSlot1/playSlot2`。
- checks：按 spec §5.1 新增/删除/替换；**新文案逐字**：`playBar 未对齐 prompt`、`playBar 未水平居中`、`playBar 尺寸异常`、`操作条按钮行超出面板`、`操作条按钮高度超出面板`、`cornerBadge ${side}.${slot}×上浮手牌 相交`、`rightBacks 距 calloutRight 不足 4`、`leftBacks 距 calloutLeft 不足 4`。

### 2.2 PlayActions

- props 改 `barStyle: CSSProperties`（删 discardStyle/slot1Style/slot2Style）；模板/样式按 spec §5.3：根面板 72% hub-core + 金边 .55 + radius 16u + 阴影 + `overflow: visible` + `pointer-events:none`；`.mj-play__row` flex 居中 gap `8px * u`（不乘 hs）；按钮 88×56h、字号 21h、保留 `gap: 4px * u * hs`、`pointer-events:auto`；DOM 顺序 胡/报听 → 杠 → 出牌；浮层 `bottom: calc(100% + 8px * u); left:50%; transform:translateX(-50%); z-index:1; pointer-events:auto`，**删除旧 `right:` 与 `top: 0`**；保留 root `z-index:4`、按钮 `min-height:0`、`[disabled] opacity:.5`。

### 2.3 Board

- 新增 `playBarVisible = playActionsVisible && (selected.length===1 || playHuOption !== null || playGangOptions.length>0 || playTingTiles.length>0)`；模板 `v-if="playBarVisible"`、`:bar-style="rectStyle(layout.playBar)"`；删除 discard/playSlots 接线与旧注释。

### 2.4 测试（先写红）

**`mahjong-layout-v21.test.ts`**（逐项替换为新精确值，不删除断言）：
- base 1334×750：spec §6 列出的 seatPlates/badges/callouts/bannerAnchors/backs/melds/playBar 精确值；`'discard' in l === false`、`'playSlots' in l === false`、`'playBar' in l.rects === false`；token 表断言 `seatPlateW=116`、`topPlateTop=84`、`sidePlateTop=290`、`badgeOutY=12`、`sideBackGap=48`、`playBtnW/H/Gap`，并断言死 token 缺席（`discardW/discardH/discardTop/playSlotGap/badgeOverhangTop/badgeOverhangBottom/selfPlateTop`）。
- hud1.4 1623.076923×750：spec §6 精确值。
- `1334×750 {hudScale:1.4}` → `hud=1.4` 且 checks 空；新增 `1334×750 {hudScale:1.4}` × 16 态矩阵 checks 全空（16 例）。
- 400 例主矩阵 + 256 例 HUD 矩阵 checks 空；缩放循环加 `rectEq(l.playBar, base.playBar, 'playBar')`；cap 用例（`3000×750`、`1334×1334`、`4000×1500`）加 `expect(l.playBar).toEqual(l.prompt)`。
- 源码 needle 删除 `playSlots 未随 discard 上移`，新增上面 8 条新 check 文案。
- 「座位牌信息区安全边」用例重写：
  - `infoLeft = plate.left + (1px? 不参与) + 4h + 30h + 6h = 40h`（文本区起点；相对 plate 左缘）；`infoRight = plate.left + plate.width - 6h - 2px (border) = 110h - 2px`；宽 `70h − 4px`（左右 border）；
  - 两行文本高 `15h*1.15 + 12h*1.15 = 31.05h`，居中于 `40h − 2px` 可用高 → 文本顶 `≈ 8.475h`、底 `≈ 39.525h`；lack/dealer 内沿 = `plate.top + 6h` → 与文本顶余量 `≈2.475h ≥ 2.4h`；status/trustee 内沿 = `plate.bottom − 6h` → 与文本底余量 `≈2.475h`；
  - 头像盒顶 = `plate.top + 9h`，与顶部角标内沿 `6h` 余量 `3h`；
  - 横向不再要求留白（角标允许压在牌面上下 6h 条带内）。
- 其余旧锚点（约 532-541、600-624、657、677、689-692、712-713、747、861-862、914、957、969/979、991-993、1001-1004、1213 等）逐项改为新值/公式（`seatW=116h`、`backsX=12+seatW+48`、`topPlateTop=84`、`sidePlateTop=290`、callout 公式、`selfPlateTop=handTop−10−4−12h−seatH`）。

**`mahjong-play-actions.test.ts`**：
- 删 `slot1/slot2`（`noUnusedLocals`）；base props 改 `barStyle`（示例 `{position:'absolute', left:'387px', top:'454px', width:'560px', height:'122px'}`，u=1 设计坐标）。
- 根 `.mj-play` style 含四值；DOM 按钮顺序（胡+杠+选中）`['胡','杠','出牌']`；无胡/杠仅 `出牌`；出牌始终渲染/disabled 规则；busy 全禁；胡/报听/杠/多杠/浮层行为沿用（删除旧 `slot.attributes('style')` 含 `top: 586/514` 断言 L92/L105）。
- 源码闸（用已有规则提取 helper 取单条规则体，容忍 `.72`/`0.72`）：
  - `.mj-play`：`rgba($ftl-color-mj-hub-core, .72)`、`rgba($ftl-color-mj-gold, .55)`、`calc(16px * var(--mj-u, 1))`、`pointer-events: none`、`overflow: visible`、`z-index: 4`；
  - `.mj-play__row`：`gap: calc(8px * var(--mj-u, 1))` 且不含 `--mj-hs`；
  - `.mj-play__btn`：`88px`、`56px`、`21px`、`gap: calc(4px * var(--mj-u, 1) * var(--mj-hs, 1))`、`pointer-events: auto`、`min-height: 0`；
  - `.mj-play__gang-picker`：`bottom: calc(100% + 8px * var(--mj-u, 1))`、`left: 50%`、`translateX(-50%)`、`pointer-events: auto`，**且不含 `top:` 与 `right:`**；
  - 仍无裸 hex / 裸 1px / animation。
- 浮层几何模型（替换旧 playSlots 左弹模型）：
  - 对多视口（1334×750、1280×720、1280×590、844×390、800×450、1024×768、2400×1080）取 `m = layoutMetrics(vw,vh)`、`layout`；
  - `u = layout.u`（设计画布口径 u≈1）、`h = layout.hud`；真实按钮槽顶 `slotTop = bar.top + (bar.height − 56*u*h)/2`（`bar=layout.playBar`）；
  - `pickerH = 80*u*h + 6*u*h + 12*u*h + 4`；断言 `slotTop − 8*u − pickerH ≥ 0`；
  - 2 按钮行（杠+出牌）：`rowW = 2*88*u*h + 8*u`；杠按钮中心 `cx = bar.left + (bar.width − rowW)/2 + 44*u*h`；
    3 按钮行（胡+杠+出牌）：`rowW = 3*88*u*h + 16*u`；`cx = bar.left + (bar.width − rowW)/2 + (88+8+44)*u*h`；
    `pickerW = 190*u*h + 12*u*h + 4`；断言 `cx − pickerW/2 ≥ 0` 且 `cx + pickerW/2 ≤ layout.designW`；
  - `bottom(layout.playBar) ≤ layout.ting.bandTop − 4 + 0.01` 且 `≤ layout.callouts.self.top − 4 + 0.01`（≥4 gap）。

**`mahjong-board.test.ts`**：
- `:1023` 用例：未选牌且无胡/杠/报听 → `.mj-play` 不存在；点 wan1 → `.mj-play` 存在且根 style 含 `layout.playBar` 四值、`.mj-play__discard` 启用、点击 emit；取消选中（`vi.spyOn(Date, 'now')` 推进 > 400ms 后再次点击同牌）→ `.mj-play` 消失（`mockRestore`）；busy 选中后禁用。
- `:1077-1082` 胡/杠用例：删旧 playSlot style 断言；改断言 `.mj-play` 根 style = layout.playBar、DOM 顺序「胡、杠、出牌」、未选牌时出牌 disabled、选 1 张后启用；emit 断言不变。
- `:1782-1822` / `:1824-1853` 响应式用例：先点选一张手牌（或挂 hu 夹具）让 `.mj-play` 出现；`.mj-play` style `left/top/width/height` 对照 `layout.playBar`；`seatW = 116*hud`；`right-lack top` 对照 `layout.cornerBadges.right.lack.top`（去硬编码 254）；selfPlate top / self-lack top 用新公式（`m.height−124−10−12h−seatH` 等）；删旧 discard 公式断言。
- `:1855-1879` 旧 playSlots 用例重写为操作条居中（`.mj-play` style 与 `layout.playBar` 一致，hu/gang data-slot 不再带内联 top）。
- `:1940-1963` 座位区安全用例：`seatW = 116*hud`，其余按新公式。
- `:2045-2081` 与 `:2137-2193` widthCap 断言：`layout.hud` 改为 `1.4`（800×450 等）或断言与 `mahjongHudScale(m.scale)` 一致；标题去掉「窄帧 1.32531」；`:2137-2193` 重写为先选牌使 PlayActions 出现，保留 `hud`、`u`、`barStyle` 四值断言。
- `:2249-2275` SX 报听：未选牌 `.mj-play` 存在且 `data-slot="ting"` 存在、`disabled`；选中合法牌后启用并 emit `declareTing`（若夹具需要 `tingTile`，补选中 `declareTingTiles` 对应牌）。
- 等待/claim/rob/exchange/lack/托管隐藏用例保留；补一个「已选牌/有胡 claims + trustee=true」→ `.mj-play` 不存在（防空断言）。
- xlch_hz 已胡用例（约 2301+）：已是先选牌再点出牌，确认绿。

**步骤**：写测试 → 跑红 → 实现 layout → PlayActions → Board → 跑定向三文件绿 → 跑 `pnpm -C apps/client run lint` → 提交
`feat(client): 麻将座位牌瘦身几何 + 居中操作条（方案 B · 72% 半透明面板）`。

## Task 3：全量验证与收尾

1. `pnpm -C apps/client test`。
2. `pnpm -C apps/client run lint`。
3. 源码闸/动画测试若有报错，只按规则修（不豁免闸）。
4. 核对 mockup 最终几何与实现一致；如实现微调则重绘并提交。
5. 独立 code review（子代理）→ 修复 Critical/Important → 重跑验证。
6. 更新 spec/plan 状态与审查记录；确认工作区干净。

## 回归预期

- client 全量测试通过数不低于当前基线；`vue-tsc` 无错误。
- 布局 400 例 + 256 例 HUD 矩阵 + 新增 1334×750 hud1.4 16 例矩阵 checks 全空。
- 无协议/服务端改动；仅 spec/plan/mockup + 4 个客户端源文件 + 对应测试变更。

## 状态

- Task 1（SeatChip）：完成，提交 `c4d9d14`。
- Task 2（布局 + PlayActions + Board 原子提交）：完成，提交 `f200a71`；代码审查修复提交 `9da5918`。
- Task 3（全量验证/收尾）：见下方「代码审查记录」与「验证记录」。

## 代码审查记录（独立代码审查 · 2026-12-27）

- Important 1 / Minor 2/3/4/6 已修（`9da5918`）：安全边测试改由真实布局 rect + SeatChip CSS 解析核算；SeatChip padding 精确四值断言；Board 注释同步；补 playBar needle；补 hud1.4 角标精确值。
- Minor 5（playBar=prompt 恒真 checks）接受为防重构护栏；Minor 7（picker 2 行）保持并在注释说明；Minor 8 文档回填完成。

## 验证记录

- 定向 5 文件 160 例通过（layout-v21 / play-actions / board / seat-chip / skin）。
- `vue-tsc --noEmit` 通过。
- 布局矩阵：400 例（25 画布 × 16 态）+ 256 例 HUD 矩阵 + 新增 16 例 `1334×750 hud1.4` 矩阵 checks 全空。
- 全量 client：`vitest run --exclude test/app-endpoint.test.ts` → 181 test files passed / 2 skipped，2516 tests passed / 2 skipped；`test/app-endpoint.test.ts` 单跑失败（SyntaxError: Invalid or unexpected token，导入 `scripts/build-app.mjs`；本切片未改该文件/脚本，与本改动无引用关系，记录为既有环境问题）。

## 计划审查记录（独立计划对抗审查 · 2026-12-27）

| 级别 | 发现 | 处置 |
|---|---|---|
| 阻断 1 | Board 测试遗漏 widthCap 断言（`:2045-2081`、`:2137-2193`，800×450 删 cap 后 hud=1.4） | 已写入 Task 2 Board 测试清单；改断言为 1.4/与 `mahjongHudScale` 一致 |
| 阻断 2 | Board 响应式用例默认未选牌却查 `.mj-play`（`:1782-1822`、`:1824-1853`），另漏 `:1953`、`:1077-1082` | 已改：用例先选牌/挂 hu 夹具；补 `:1940-1963`、`:1077-1082` 重写说明 |
| 高 1 | Task 1/2/3 分开提交会使中间提交全量红/vue-tsc 红 | 已合并布局+PlayActions+Board 为同一原子提交 Task 2；SeatChip 独立 |
| 高 2 | `playBar` 输出未走 `tr()` 可假绿 | 已定：帧内 `playBar=prompt`、`BaseLayout` 返回 `playBar: prompt`、输出 `tr(base.playBar)`；缩放循环/cap 用例断言 `playBar` |
| 高 3 | Picker 源码闸缺负断言（残留 `top:0`/`right:` 假绿） | 已加：picker 不含 `top:`/`right:`；保留 root `z-index:4`、按钮 `min-height:0`；规则体提取容忍 `.72/.72` |
| 高 4 | 安全边数值按字面会误红（8.485 vs 8.475、70h−4px） | 已改为文本顶 ≈8.475h、信息区 70h−4px、余量 ≥2.4h，并补头像顶 9h vs 6h 余量 3h |
| 低 | 行号清单/死 token 断言/BaseLayout 归属/右列 44/取消选中时序/hud 断言保留/浮层模型真实 slotTop/needle 文案/noUnusedLocals/旧 slot style 断言 | 已全部纳入 Task 2 清单 |
