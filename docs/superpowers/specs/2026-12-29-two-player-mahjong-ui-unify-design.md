# 二人麻将 / 推倒胡二人场牌桌统一（复用 v21 `MahjongBoard`）设计 spec

> 日期：2026-12-29。分支：`dev`。状态：已实现，设计/计划/代码审查全部完成（2026-12-29）。
> 触发：用户使用中反馈二人桌与四人桌差距明显，要求交互能力与动态反馈全部对齐四人桌，且尽量不影响现有玩法布局、回归测试完整。
> 本 spec **取代** `2026-12-28-ermj-two-player-mahjong-design.md` 中「独立 `MahjongBoard2P.vue` + `mahjong-layout-2p.ts`」的约束（D15⑤ / H4 / R5 / 文件清单）；其余 ermj 规则与服务端约束不变。

## 1. 背景与问题

- 现有两条二人麻将入口都路由到独立组件 `MahjongBoard2P.vue`（`table.vue` 仅按 `playerCount === 2` 分流）：
  - 二人麻将（`variant='ermj'`，64 张、52 番加法计番、可吃/点炮、起胡门槛/过水锁）；
  - 推倒胡二人场（`variant='tdh'` + `playerCount=2`，136+4 花牌、鬼牌、买马、默认只自摸+抢补杠胡）。
- `MahjongBoard2P.vue`（407 行）是独立最小实现：只复用 `MahjongTile`，牌背/牌河/副露/座位牌/听牌/操作条均为临时拼装，位置写死 CSS 像素；未消费 `mahjong-layout-2p` 的多数矩形；缺失 v21 四人桌的顶栏/金框/`MahjongHub`/`MahjongSeatChip`/`MahjongHandBacks`/`MahjongRiver`/`MahjongMeld`/`MahjongSeatCallout`/`MahjongDecisionTray`/`MahjongPlayActions`/碰杠与胡牌播报动画/托管遮罩/手牌提示/听牌牌面。
- `MahjongBoard2P.vue:84` 把规则摘要变体写死为 `'ermj'`，推倒胡二人场显示错误的规则说明；推倒胡二人场分支交付的鬼牌指示、鬼牌角标、花牌字面、座位播报等在合并（`2166d036`）后被 `table.vue` 的 `playerCount === 2` 分流绕过（回归）。
- 合并进来的推倒胡二人场分支已把 `MahjongBoard.vue` 参数化为 2/4 座（`seatCount`/`isTwoPlayer`/`leftSeat=-1`/`rightSeat=-1`/`topSeat`，模板隐藏左右牌背，`riverEntries`/`seatEntries`/`meldLayerEntries` 过滤 `seat >= 0`），并有既有测试「二人推倒胡：仅渲染自己与上方对手（无左右家）」。
- 因此“抽共用 composable + 两桌薄模板”的方案可以收窄为更彻底的**单一牌桌**：二人麻将与推倒胡二人场直接复用 `MahjongBoard`，删除 `MahjongBoard2P.vue` 与 `mahjong-layout-2p.ts`。视觉、交互、动态反馈与四人桌天然一致，四人桌模板/布局零改动。

## 2. 范围

**做**

- `apps/client/src/pages/table/table.vue`：麻将分支恒渲染 `MahjongBoard`（删除 `MahjongBoard2P` 导入与动态 `component :is` 分流）。
- `apps/client/src/components/table/mahjong/MahjongBoard.vue`：
  - 保留既有 2/4 座逻辑（v21 布局 + 隐藏左右家）；
  - `statusText` ended 增 `isErmj` 分支：有胡 → `胡牌`，无胡 → `流局`（与 Board 内 tdh/sx 一致；结算面板仍为 `流局（黄庄）`，不改）；
  - 听牌文案统一：`tingLabelText = isErmj && maxFanForMe !== undefined ? \`听 N 张 · 最高结构番 M 番\` : \`听 N 张\``，供听牌带标签与长按看牌型弹层共用（其他变体保持 `听 N 张` 不变）；
  - 2 人局 `relationLabelOf('top')` 返回 `对手`（非 2 人仍 `对家`，仅 aria 语义）；
  - 鬼牌指示浮条 `.mj__ghost-indicator` 移出顶栏中心（改左上、`top: calc(64px * var(--mj-u,1) + 6px)`、`left: calc(14px * var(--mj-u,1))`、字号随 `--mj-u` 缩放、`pointer-events: none`），避免压住 `规则` 按钮且小画布不重叠（4P tdh 鬼牌模式同步受益）。
- `MahjongDecisionTray.vue` / `MahjongPlayActions.vue`：按钮视觉文案保持 `胡/杠/碰/吃 <牌名>/过`；为胡选项补 `aria-label` 含番数（如 `胡·8番`，`opt.fan` 存在时），不改变可见布局。
- 删除 `apps/client/src/components/table/mahjong/MahjongBoard2P.vue` 与 `apps/client/src/game/mahjong-layout-2p.ts`。
- 测试更新与新增（见 §5）。
- 文档：两份旧 ermj 设计文档顶部加 superseded 注记（仅独立 2P Board 相关约束）。

**不做**

- 不改协议、服务端、配置、admin、结算面板（结算已按变体处理）。
- 不改 v21 四人桌几何/模板/骨架/样式（除鬼牌浮条位置这一缺陷修复，且不改非鬼牌变体）；不新增设计令牌、素材、动画、计时器。
- 不新增 composable 或共享壳组件（无需：单一牌桌即共享）。
- 不保留 `MahjongBoard2P.vue` 兼容壳（二座渲染由 `MahjongBoard` 覆盖）。
- 不改推倒胡二人场 / 二人麻将规则与计分逻辑。
- 不扩展发牌动画到“开局即 play”的变体：ermj/tdh 二人场与 4P tdh 一样无 `exchange/lack` 阶段，发牌动画与发牌音本就不触发（既有 4P tdh 同样如此），本次不改变该口径。

## 3. 决策表

| # | 决策 | 结论与理由 |
|---|---|---|
| D1 | 统一载体 | 复用 `MahjongBoard`（v21），删除 `MahjongBoard2P` + `mahjong-layout-2p`。相比“抽 composable + 两模板”：更少代码、无长期漂移、四人桌零改动；二人桌自动获得全部组件/动画/交互。 |
| D2 | `table.vue` 路由 | 麻将视图统一 `<MahjongBoard v-else ...>`，移除 `MahjongBoard2P` 导入与 `:is` 判断。 |
| D3 | 二座布局 | 沿用既有 v21 + `isTwoPlayer`（左右座位 `-1`，模板过滤 `seat >= 0`，左右牌背 `v-if="!isTwoPlayer"`）；不新增 2P 布局模块。`loads.left/right` 对 `-1` 座仍为哑值（`handCount:1`），对应 rect 不渲染，**不得**拿 `layout.checks` 或左右 rect 作 2P 断言。 |
| D4 | ermj 结束文案 | `statusText` ended 增加 `isErmj`：`huInfos.length > 0 ? '胡牌' : '流局'`（与 Board tdh/sx 一致）。 |
| D5 | ermj 听牌最高结构番 | 仅 ermj 且 `maxFanForMe !== undefined` 时听牌标签与长按弹层显示 `听 N 张 · 最高结构番 M 番`；其他变体（服务端也下发 `maxFanForMe`）保持 `听 N 张`，避免四人桌视觉变化。 |
| D6 | 响应按钮文案与可访问名 | 可见文案与四人桌一致：`胡/杠/碰/吃 <tiles 牌名>/过`（去掉 Board2P 的 `·N番` 可见后缀）；胡选项 `aria-label` 保留 `胡·N番` 信息。 |
| D7 | 2 人对手称谓 | `relationLabelOf`：`isTwoPlayer && side==='top'` → `对手`，否则原逻辑（`left=上家/right=下家/top=对家`）。 |
| D8 | 规则摘要/规则弹层 | `MahjongBoard` 已按 `view.variant ?? 'xzdd'` 生成摘要与全文；`table.vue` 的 `GameRuleDialog` 已支持 ermj/tdh，不再写死 `'ermj'`。 |
| D9 | 鬼牌/花牌 | 复用 `MahjongBoard` 既有 `ghostIndicator`、`isGhostTile/isGhostBlocked`、`MahjongTile` 鬼角标与花牌字面；并修鬼牌浮条与顶栏规则按钮重叠缺陷（见 §4.2）。 |
| D10 | 回归护栏 | 四人桌现有 `mahjong-board.test.ts` 全量保持通过；新增二座（`mySeat=0/1`）与 ermj/tdh-2p 断言；全量 `vitest` + `vue-tsc`。 |

## 4. 实现设计

### 4.1 `table.vue`

- 删除 `import MahjongBoard2P ...`。
- 麻将分支由
  `<component :is="mahjongView?.playerCount === 2 ? MahjongBoard2P : MahjongBoard" v-else ...>`
  改为 `<MahjongBoard v-else ...>`（props/事件/overlays 槽保持不变）。

### 4.2 `MahjongBoard.vue`

- 新增 `const isErmj = computed(() => props.view?.variant === 'ermj');`
- `statusText` ended 分支：`if (isTdh.value || isSx.value || isErmj.value) return huInfos.length > 0 ? '胡牌' : '流局';`
- 听牌标签与长按弹层共用 `tingLabelText`：
  `computed(() => \`听 ${shownTingTiles.value.length} 张\` + (isErmj.value && props.view?.maxFanForMe !== undefined ? \` · 最高结构番 ${props.view.maxFanForMe} 番\` : ''))`。
- `relationLabelOf(side)`：`side==='top'` 时 `isTwoPlayer ? '对手' : '对家'`。
- `.mj__ghost-indicator` 样式改为：
  `top: calc(64px * var(--mj-u, 1) + 6px); left: calc(14px * var(--mj-u, 1)); transform: none; font-size: calc(13px * var(--mj-u, 1)); z-index: 5; pointer-events: none;`（避开居中规则按钮与顶背/顶河；不再居中）。

### 4.3 响应按钮可访问名

- `MahjongDecisionTray.vue`：按钮增加 `:aria-label="claimAria(opt)"`，`opt.claim==='hu' && opt.fan !== undefined` 时 `胡·${opt.fan}番`，否则取 `claimLabel(opt)`。
- `MahjongPlayActions.vue`：胡按钮 `:aria-label="huOption?.fan !== undefined ? \`胡·${huOption.fan}番\` : '胡'"`。

### 4.4 删除文件

- `apps/client/src/components/table/mahjong/MahjongBoard2P.vue`
- `apps/client/src/game/mahjong-layout-2p.ts`

### 4.5 文档注记

- `docs/superpowers/specs/2026-12-28-ermj-two-player-mahjong-design.md` 与 `docs/superpowers/plans/2026-12-28-ermj-two-player-mahjong.md` 顶部各加一行：独立 2P Board / `mahjong-layout-2p` 约束已被 2026-12-29 spec 取代。

## 5. 测试判据

- `test/mahjong-board.test.ts`（新增，夹具按座数组长度必须=2，抽 `twoPlayerView(over)` 并断言长度）：
  - 二人麻将（`variant='ermj'`, `playerCount=2`, `mySeat=0`）：只渲染 2 座位牌（top/self）、2 条河、1 组对手牌背；无 left/right；顶栏紧凑规则摘要含 `二人麻将`、点击弹全文；关系 aria：top=`对手`（4P 对照仍 `对家`）；
  - 二人麻将 `mySeat=1`：`topSeat=0`；top 座位牌显示 seat 0 昵称/余额；`hubPointerDir` 在 play 指向 top；对手河/牌背数据归属 seat 0；
  - ermj 听牌（`state='play'`）：`tingTiles` + `maxFanForMe=24` → 标签 `听 N 张 · 最高结构番 24 番`；长按手牌弹层同文案；4P 对照（`variant='tdh'/'sx'/'xzdd'` 带 `maxFanForMe`）仍只显示 `听 N 张`；
  - ermj ended：`huInfos` 非空 → Hub 状态 `胡牌`；空 → `流局`；4P tdh ended 文案对照（胡/流局）；
  - ermj claim（真实 `windowId:'claim:1'`，`currentPlayer:1`）：服务端给 `chi`（带 `tiles:[1万,2万]`）→ 决策带按钮文本 `吃 1万2万`、`过`；点吃 emit `{type:'claim',claim:'chi',tiles}` + windowId；只给 `pass` 时只有 `过`；点对手（top）河最后一张候选牌过滤/取消过滤（`onDiscardClick` 等价）；`rob:N` 窗口显示 `抢杠胡 · 来自 X 的杠牌`；
  - ermj play 自摸胡：`claimsForMe=[{claim:'hu',tile,fan:8}]` → 操作条 `.mj-play__slot-action--hu` 文本 `胡`、`aria-label='胡·8番'`；点击 emit `selfDrawHu` + windowId；
  - 推倒胡二人场：`ghostIndicator` 渲染 `翻鬼：…`；`.mj__ghost-indicator` 样式源码闸：`top: calc(64px * var(--mj-u`、`left: calc(14px * var(--mj-u`、`pointer-events: none`，不含 `left: 50%`；鬼牌手牌带 ghost 角标；只渲染 2 座；紧凑规则摘要含 `广东推倒胡` 且不含 `二人麻将`。
- `test/mahjong-ermj-ui.test.ts`（改写）：按钮显隐/吃候选/自摸胡三条用例改挂 `MahjongBoard`，断言决策带 `.mj-tray__btn`、操作条 `.mj-play__slot-action--hu` 与 emit 载荷；期望可见文案与四人桌一致（`吃 1万2万`、`过`、`胡`）。
- `test/mahjong-ermj-client.test.ts`（改写）：基于 `stripComments` 的源码闸断言 `table.vue` 含 `<MahjongBoard`、无 `MahjongBoard2P`、麻将分支无 `:is=`；`src/` 无 `MahjongBoard2P`/`mahjong-layout-2p` 引用；两文件不存在；保留大厅卡用例；补 TablePage 挂 2P 视图的运行时用例（若无既有夹具难以挂载则至少以源码闸 + `MahjongBoard` 2P 用例覆盖，并在计划中说明）。
- `test/mahjong-decision-tray.test.ts` / `mahjong-play-actions.test.ts`：补胡选项 `aria-label` 含番数与无番时回落。
- 回归：`apps/client` 全量 `vitest run`（本机用 `--pool=threads --testTimeout=20000`）通过、`vue-tsc --noEmit` 通过。
- 真实行为验证：按 dev-process §8 尝试 `node scripts/browser-e2e.mjs`（或本地 H5 + 截图走查 ermj / tdh-2P 鬼牌局各一局，检查布局/遮挡/结算遮罩）；若无后端/浏览器环境不可用，在交付报告与计划中登记已知边界（与既有先例一致）。结算遮罩 z-index（`table__scrim` z1 vs Board 顶栏 z5）与 4P 现状一致，属对齐副作用，浏览器走查时确认。

## 6. 错误处理与边界

- `view` 为 null/等待发牌：同四人桌（`waitingForDeal` 占位）。
- 旧服务端视图缺 `variant`：按 `xzdd` 渲染（既有兜底），不影响二人场实际下发。
- `maxFanForMe` 缺失：不追加番数文案。
- 2 人局的 `loads.left/right`（seat=-1）为哑值（`handCount:1`），对应 rect 不渲染；不改变 v21 纯函数。
- 推倒胡二人场此前因 `Board2P` 缺失的鬼牌/花牌/播报 UI 由本次统一恢复；结算/规则弹层既有实现不动。
- 结算遮罩层级与 4P 现状一致（不再压暗顶栏/座位牌），按对齐验收。

## 7. 风险

- 删除组件可能残留引用：`apps/client/src` 仅 `table.vue` 与两旧文件互相引用；`test/` 仅两份 ermj 测试；`scripts/`、CI、e2e 无引用；旧 spec/plan 文档有契约文字（按 §4.5 加注记）。删后麻将目录仍 10 个 `.vue`，满足 `mahjong-skin.test.ts`（≥9）与 `animations.test.ts`（≥8）扫描面自证。
- 鬼牌浮条位置修改影响 4P tdh 鬼牌模式视觉（由重叠缺陷修复带来的改善）；补源码闸与用例。
- 二人桌视觉从居中简版变为 v21 四人桌骨架（顶栏/金框/座位牌靠角/中央 Hub），属预期“风格统一”；无四人桌布局变化。
- `mahjong-ermj-ui.test.ts` 选择器改写需确认 v21 按钮 class 与文案（`mj-tray__btn`、`mj-play__slot-action--hu`、吃按钮含牌名）。

## 8. 涉及文件

- `apps/client/src/pages/table/table.vue`
- `apps/client/src/components/table/mahjong/MahjongBoard.vue`
- `apps/client/src/components/table/mahjong/MahjongDecisionTray.vue`
- `apps/client/src/components/table/mahjong/MahjongPlayActions.vue`
- 删除：`apps/client/src/components/table/mahjong/MahjongBoard2P.vue`、`apps/client/src/game/mahjong-layout-2p.ts`
- `apps/client/test/mahjong-board.test.ts`、`test/mahjong-ermj-ui.test.ts`、`test/mahjong-ermj-client.test.ts`、`test/mahjong-decision-tray.test.ts`、`test/mahjong-play-actions.test.ts`
- 文档注记：`docs/superpowers/specs/2026-12-28-ermj-two-player-mahjong-design.md`、`docs/superpowers/plans/2026-12-28-ermj-two-player-mahjong.md`

## 9. 审查记录

### 设计对抗审查（独立 reviewer，2026-12-29）

结论：无阻断项；4 高 / 8 低，全部已处置并并入上文：

- 高-1 吃按钮文案实为 `吃 1万2万`（`MahjongDecisionTray.claimLabel`）：§5 断言已改。
- 高-2 `.mj__ghost-indicator` 居中压住顶栏规则按钮且不缩放：§4.2 改为左上 + `--mj-u` 缩放 + `pointer-events: none`，并补源码闸。
- 高-3 2P 测试假绿风险（只测 mySeat=0、夹具长度 4、假 windowId 不触发 claimSource/rob）：§5 补 `mySeat=1`、长度=2 夹具、真实 `claim:N`/`rob:N`、top 河点击用例。
- 高-4 缺 tdh-2P 规则摘要/4P 对照/真实验证：§5 补对应断言与浏览器走查要求。
- 低-5 发牌动画在 2P（开局即 play）本不触发：§2 不做清单已更正口径。
- 低-6 长按弹层听牌文案未统一 / 结构番措辞：§4.2 共用 `tingLabelText` 且用「最高结构番 M 番」。
- 低-7 路由源码闸加固 + 运行时用例：§5 已改。
- 低-8 「流局」与结算文案差异：§2/D4 改为「与 Board tdh/sx 一致」。
- 低-9 `loads.left/right` 哑值=1 不得用于 2P 断言：D3/§6 已注明。
- 低-10 结算遮罩 z-index 与 4P 一致：§5 验收项已登记。
- 低-11 旧文档契约：§4.5 已加 superseded 注记。
- 低-12 按钮番数可见信息：D6 增加胡选项 `aria-label` 保留番数。

### 代码审查（独立 reviewer，`2166d036..HEAD`，2026-12-29）

结论：无 Critical / Important；Minor 4 项全部处置：

- Minor-1 决策带 hu 无 fan 回落 `aria-label='胡'` 补测；
- Minor-2 `mySeat=1` 顶部座位牌补断言余额；
- Minor-3 ermj 缺 `maxFanForMe` 回落 `听 N 张` 补测；
- Minor-4 计划 T3 台账/审查记录/真实验证边界补录（本条与 `deviation-ledger.md`）。

### 验证与已知边界（2026-12-29）

- 定向：8 个相关测试文件 225 用例全绿；全量 `apps/client` vitest：185 文件通过 / 2 skipped（2573 passed / 2 skipped）；`vue-tsc --noEmit` exit 0。
- 真浏览器 `scripts/browser-e2e.mjs`：本机无 Docker（9 个后端容器不可用），未执行；属已知边界（与既往先例一致）。结算遮罩 z-index 与 4P 现状一致（`table__scrim` z1 不压暗顶栏/座位牌），按“对齐 4P”验收，待在真栈/真浏览器环境确认观感。
