# 川麻牌桌座位牌瘦身 + 居中操作条（方案 B · 72% 半透明面板）实现计划

> 对应 spec：`docs/superpowers/specs/2026-12-27-mahjong-table-compact-actions-design.md`
> 分支：`dev`。纯客户端展示层切片。
> 验证命令（每任务后跑定向 + 最终全量）：
> - 定向：`pnpm -C apps/client exec vitest run test/<file>.test.ts`
> - 全量：`pnpm -C apps/client test`、`pnpm -C apps/client run lint`

## Global Constraints

- 不改协议/服务端/规则/结算/音效/大厅/历史/admin/其它玩法牌桌/历史布局文件 `mahjong-layout(-v2/-v3).ts`。
- 不改决策带、听牌带、自家胡牌浮条、座位 callout 组件、手牌/牌河/中央盘几何。
- 不新增 JS 计时器、不新增动画类；所有新样式走 `--mj-u`/`--mj-hs` 与 SCSS token，无裸 hex / 裸 `1px`。
- 每个任务：先写/改失败测试 → 跑红 → 最小实现 → 跑绿 → 提交（commit 尾行 attribution）。
- 不夹带无关重构；每任务只碰需要的文件。

## Task 1：布局 v21 几何 + checks（`mahjong-layout-v21.ts`）

**Files**：`apps/client/src/game/mahjong-layout-v21.ts`、`apps/client/test/mahjong-layout-v21.test.ts`

**Interfaces**：
- `MAHJONG_TABLE_TOKENS_V21`：`seatPlateW: 116`、`topPlateTop: 84`、`sidePlateTop: 290`；新增
  `badgeOutY: 12`、`sideBackGap: 48`、`playBtnW: 88`、`playBtnH: 56`、`playBtnGap: 8`；删除 `discardW`、
  `discardH`、`discardTop`、`playSlotGap`、`badgeOverhangTop`、`badgeOverhangBottom`、`selfPlateTop`。
- `TableLayoutV21`：删除 `discard`、`playSlots`；新增 `playBar: Rect`（恒等于 `prompt`，不在 `rects`）。
  `BaseLayout` 同步删除 discard/playSlots 字段。
- `hud = clamp(rawHud, 1, 1.4)`（删除 `maxHandHalf`/`hudByWidth`）。

**步骤（TDD）**：
1. 改 `mahjong-layout-v21.test.ts`：
   - 删除/替换 `discard`/`playSlots`（约 228-230、508-510、535、558、572-573、626-629、695-698、748、762、928-929、933-959、995-999 等）、widthCap 用例、`156` 相关断言、旧 callout/badge/selfPlate/backs 冻结值；
   - 源码 needle 删除 `'playSlots 未随 discard 上移'`（约 1188），新增 playBar/按钮 fit 等 check 文案断言；
   - 「座位牌信息区安全边」用例（约 1233-1261）按新口径重写：头像 30h、右 padding 6h、信息区 70h（40h 文字区+gap/留白），上下角标侵入 6h 与文本顶 ≥8.5h 留 ≥2.4h，不再断言 38h/48h；
   - 新增/更新精确锚点（base 1334×750 hud1）：
     `seatPlates.top {1206,84,116,48}`、`left {12,290,116,48}`、`right {1206,290,116,48}`、
     `self {12,556,116,48}`；`playBar = prompt {387,454,560,122}`；
     badges：top `lack {1294,72}` / `status {1294,126}` / `dealer {1202,72}` / `trustee {1202,126}`；
     left `lack {100,278}` / `status {100,332}` / `dealer {8,278}` / `trustee {8,332}`；
     right `lack {1294,278}` / `status {1294,332}` / `dealer {1202,278}` / `trustee {1202,332}`；
     self `lack {100,544}` / `status {100,598}` / `dealer {8,544}` / `trustee {8,598}`；
     callouts：top `{1162,148,152,96}`、left `{16,178,152,96}`、right `{1162,354,152,96}`、
     self `{427,580,480,44}`；bannerAnchors：top `{1238,196}`、left `{92,226}`、right `{1238,402}`、self `{667,602}`；
     backs.left `left=176`、right 右缘 `1158`、melds.left `left=210.34`；
   - hud1.4（1623.076923×750）：`seatW=162.4`、`seatH=67.2`、`topPlate.left=1448.676923`、`top=84`、
     `left/right plate.top=290`、`selfPlate.top=532`、`outY=16.8`、`badgeW=50.4`、
     `top.lack {1568.676923,67.2}`、`top.status top=142.8`、`top.dealer {1444.676923,67.2}`、
     `left.lack {132,273.2}`、`left.status top=348.8`、`left.dealer {8,273.2}`、
     `self.lack top=515.2`、`self.status top=590.8`、callouts top 172 / left 173.2 / right 378 / self 580、
     backs.left `left=222.4`、`leftMeldX=256.74`；
   - `1334×750 {hudScale:1.4}` → `l.hud=1.4` 且 checks 空（替换旧 widthCap 断言）；新增
     `1334×750 {hudScale:1.4}` × 16 态矩阵 checks 全空（约 16 例，总例数另注）；
   - `playBar` 与 prompt 矩等；`expect('discard' in l).toBe(false)`、`expect('playSlots' in l).toBe(false)`、
     `expect('playBar' in l.rects).toBe(false)`；
   - 400 例主矩阵与 256 例 HUD 矩阵维持 checks 空；角标仅覆盖自己座位牌且不撞上浮手牌/callout；
     侧牌列距侧 callout ≥4；token 表断言更新（`seatPlateW=116`、`badgeOutY=12`、`sideBackGap=48`、`playBtnW/H/Gap`）。
2. 运行 `pnpm -C apps/client exec vitest run test/mahjong-layout-v21.test.ts` → 红。
3. 实现 token/几何/checks（按 spec §5.1 代码片段）。要点：
   - `badgeOverhangRight: 8`、`dealer/trustee` 左溢 −4 不乘 hud；`badgeOutY` 乘 hud；
   - `sideBackLeft = outer + seatW + T.sideBackGap`（48）；checks 同步；
   - `playBar = prompt` 且不加入 `rects`；rects 去掉 `discard/playSlot1/playSlot2`；
   - prompt 碰撞名单去掉 `discard/playSlot1/playSlot2`；删除废弃 checks；新增 playBar/fit/liftedHand/badge/backs-gap checks。
4. 跑绿；如矩阵报碰撞，按报错微调锚点并记录（提交信息 / spec §8）。
5. 提交 `feat(client): 麻将布局 v21 座位牌 116 瘦身 + 角标骑边 + 居中操作条几何`。

## Task 2：座位牌组件瘦身（`MahjongSeatChip.vue`）

**Files**：`apps/client/src/components/table/mahjong/MahjongSeatChip.vue`、`apps/client/test/mahjong-seat-chip.test.ts`

**步骤（TDD）**：
1. 更新 `mahjong-seat-chip.test.ts`：头像盒断言 `30px * var(--mj-u, 1)`；`.mj-chip` padding 右距 `6px`
   （断言不含 `38px`）；昵称 15px / 分数 12px / 省略规则断言保持。
2. 跑红。3. 改 `MahjongSeatChip.vue`：`.mj-chip` padding `4h 6h 4h 4h`；`.mj-chip__avatar-box`
   宽高 30px；文件头注释同步（去「右侧 38h padding 为角标安全区」）。4. 跑绿；提交
   `feat(client): 麻将座位牌瘦身（头像 30h、去右侧 38h 留白）`。

## Task 3：居中操作条组件（`MahjongPlayActions.vue`）

**Files**：`apps/client/src/components/table/mahjong/MahjongPlayActions.vue`、`apps/client/test/mahjong-play-actions.test.ts`

**Interfaces**：props `barStyle: CSSProperties`（替代 `discardStyle/slot1Style/slot2Style`）；其余 props/emit 不变。

**步骤（TDD）**：
1. 重写 `mahjong-play-actions.test.ts`：
   - base props 改 `barStyle`（示例 `{position:'absolute', left:'531.54px', top:'454px', width:'560px', height:'122px'}`）；
   - 根 `.mj-play` style 含四值；DOM 按钮顺序（胡+杠+选中时）为 `胡`、`杠`、`出牌`；无胡/杠时仅 `出牌`；
   - 「出牌始终渲染；selectedCount 0/2 disabled，1 可点 emit discard」；busy 全禁；胡/报听/杠/多杠/浮层行为断言沿用（data-slot 选择器保留）；
   - 源码闸：`.mj-play` 含 `rgba($ftl-color-mj-hub-core, .72)`（或等价 `.72` 写法）、
     `rgba($ftl-color-mj-gold, .55)`、`calc(16px * var(--mj-u, 1))`、`pointer-events: none`、`overflow: visible`；
     `.mj-play__btn` 含 `88px`、`56px`、`21px`、`gap: calc(4px * var(--mj-u, 1) * var(--mj-hs, 1))`、`pointer-events: auto`；
     `.mj-play__row` gap `calc(8px * var(--mj-u, 1))`（不乘 hs）；
     `.mj-play__gang-picker` 含 `bottom: calc(100% + 8px * var(--mj-u, 1))`、`left: 50%`、`translateX(-50%)`、`pointer-events: auto`；
     仍无裸 hex / 裸 1px / animation；
   - 浮层几何模型测试重写（替换旧 playSlots 左弹模型，约 194-239）：对多视口，
     `pickerH = 80*u*h + 6*u*h + 12*u*h + 4`，断言 `bar.top − 8u − pickerH ≥ 0`（向上不越画布顶）；
     宽度 `pickerW = 190*u*h + 12*u*h + 4` 以 3 按钮居中行与 2 按钮居中行为例，断言 picker 左/右界在 `[0, designW]`；
     `bar` 底 576 与 ting/calloutSelf 不交。
2. 跑红。3. 重写组件模板/样式（按 spec §5.3）：根 `.mj-play` = 面板；`.mj-play__row` flex 居中；
   `.mj-play__slot` 为 flex item（relative 以锚定浮层）；`出牌` 放 DOM 最后；按钮 88×56h/字号 21h；
   浮层向上居中弹出；`u`/`hud` props 保留（供 `scaled()` 用）；`overflow: visible`。
4. 跑绿；提交 `feat(client): 麻将自身回合操作条改居中 88×56 半透明面板`。

## Task 4：Board 接线与方案 B 显示门控（`MahjongBoard.vue`）

**Files**：`apps/client/src/components/table/mahjong/MahjongBoard.vue`、`apps/client/test/mahjong-board.test.ts`

**步骤（TDD）**：
1. 改 `mahjong-board.test.ts`：
   - Task 4 第一用例（约 1023）：play 我回合未选牌且无胡/杠/报听 → `.mj-play` 不存在；点 wan1 → `.mj-play`
     存在且根 style 含 `layout.playBar` 四值、`.mj-play__discard` 启用；点出牌 emit；再次点选取消 → `.mj-play` 消失；
     busy 时选中后按钮禁用；
   - 胡/杠用例：`.mj-play` 立即显示（未选牌），`.mj-play__discard` disabled；胡/杠点击 emit 不变；
     多杠浮层列表不变；选中 1 张后出牌启用；
   - SX 报听用例（约 2249-2275）：未选牌时 `.mj-play` 存在且 `[data-slot="ting"]` 仍存在、报听 disabled；
     选中合法报听牌后启用并 emit（补断言）；
   - claim/rob/exchange/lack/等待/托管用例：保持 `.mj-play` 不存在；
   - 响应式 DOM 断言（约 1782-1879）：`.mj-play` 的 style 对照 `layout.playBar`；
     座位牌 `116*hud`；badge 位置按新 layout 值（去硬编码 254/6）；selfPlate top = `r2(m.height - 124 - 10 - 12h - seatH)`；
     旧 `playSlots` 用例重写为操作条居中/浮层；
   - `findComponent(MahjongPlayActions)` 用例（约 2137-2165）：未选牌时组件不存在，选牌后存在且 props 含 barStyle；
   - xlch_hz 已胡用例（约 2301+）：选中后再找 `.mj-play__discard`（现有流程已是先选牌，确认仍绿）；
   - 双击仍直接 discard（现有用例保留）；如可构造，血流自家胡牌浮条与操作条同时存在且均渲染。
2. 跑红。3. 实现 Board：新增 `playBarVisible = playActionsVisible && (selected.length===1 || playHuOption ||
   playGangOptions.length>0 || playTingTiles.length>0)`；模板 `v-if="playBarVisible"`、
   `:bar-style="rectStyle(layout.playBar)"`；删除旧 discard/playSlots 接线；注释同步。
4. 跑绿；提交 `feat(client): 麻将操作条方案 B 显示门控与居中槽位接线`。

## Task 5：全量验证与收尾

1. `pnpm -C apps/client test`（全部 client 测试）。
2. `pnpm -C apps/client run lint`（vue-tsc）。
3. 如 `mahjong-skin.test.ts` / `animations.test.ts` / 其它源码闸因新样式报错，只按规则修（不豁免闸）。
4. 核对 mockup 最终几何（已按 290/84/532/48 重绘）与实现一致；如实现微调则重绘并提交。
5. 独立 code review（子代理）→ 修复 Critical/Important → 重跑验证。
6. 更新 spec/plan 状态与审查记录；确认工作区干净。

## 回归预期

- client 全量测试通过数不低于当前基线；`vue-tsc` 无错误。
- 布局 400 例 + 256 例 HUD 矩阵 + 新增 1334×750 hud1.4 矩阵 checks 全空。
- 无协议/服务端改动；`git diff --stat` 仅含 spec/plan/mockup 与上述 4 个客户端源文件 + 对应测试。

## 计划审查记录

（待计划对抗审查后回填）
