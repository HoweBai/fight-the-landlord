# 实现计划：二人麻将 / 推倒胡二人场牌桌统一（复用 v21 `MahjongBoard`）

> 对应 spec：`docs/superpowers/specs/2026-12-29-two-player-mahjong-ui-unify-design.md`
> 日期：2026-12-29。分支：`dev`。计划对抗审查已完成并修订。

## Global Constraints

- 纯客户端改动：不碰 `packages/**`、服务端、配置、admin、协议。
- 不新增计时器、动画、设计令牌、素材；4 人桌（xzdd/xlch/hz/sx/tdh-4p）模板/布局/样式零变化（除鬼牌浮条位置缺陷修复，仅鬼牌变体可见）。
- 保留 `MahjongTile` / `MahjongRiver` / `MahjongMeld` / `MahjongDecisionTray` / `MahjongPlayActions` / `MahjongSeatChip` / `MahjongSeatCallout` / `MahjongHandBacks` / `MahjongHub` 既有契约。
- 本机测试命令：`cd apps/client && ./node_modules/.bin/vitest run <files> --pool=threads --maxWorkers=1 --testTimeout=20000`（默认 forks worker 在本机会超时）。
- 类型检查：`./node_modules/.bin/vue-tsc --noEmit`。
- 每个任务 TDD：先写失败测试 → 跑红 → 最小实现 → 跑绿 → 提交。
- 提交信息末尾：`Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。

## T1 牌桌组件补齐：ermj 文案 / 听牌结构番 / 2P 称谓 / 鬼牌浮条 / 胡按钮 aria

**Files**
- `apps/client/src/components/table/mahjong/MahjongBoard.vue`
- `apps/client/src/components/table/mahjong/MahjongDecisionTray.vue`
- `apps/client/src/components/table/mahjong/MahjongPlayActions.vue`
- Tests: `apps/client/test/mahjong-board.test.ts`、`test/mahjong-decision-tray.test.ts`、`test/mahjong-play-actions.test.ts`

**夹具（写进 `test/mahjong-board.test.ts`）**

- 顶部补导入：`DEFAULT_ERMJ_RULES_CONFIG`、`parseMahjongRules`、`tileType`（`@fight-the-landlord/protocol`）。
- `ermjRules(over = {})`：照 `test/mahjong-ermj-ui.test.ts:29-38`，`parseMahjongRules({ preset: 'ermj', ermj: { ...DEFAULT_ERMJ_RULES_CONFIG, gangScores: {...}, ...over } })`。
- `twoErmjView(over: Partial<MahjongPlayerView> = {})`：`roomCode:'ERMJ1'`, `gameType:'mahjong'`, `playerCount:2`, `variant:'ermj'`, `version:1`, `state:'play'`, `baseScore:15`, `seat:0`, `hand:[tile(0,1)]`, `cardCounts:[1,13]`, `trustees:[false,false]`, `currentPlayer:0`, `activeSeats:[0]`, `tingSeats:[]`, `dealerSeat:0`, `wallCount:37`, `lackSuits:[null,null]`, `melds:[[],[]]`, `discards:[[],[]]`, `isOut:[false,false]`, `huInfos:[]`, `claimsForMe:[]`, `mahjongRules: ermjRules({ allowChi:false, allowDiscardWin:false, passHuLock:true, minFanToHu:88 })`, `revealedHands:[]`, `windowId:'turn:1'`, `recentActions:[]`, `turnDeadlineAt:1_700_000_030_000`；并断言按座数组长度=2。
- `twoTdhView(over)`：同上但 `variant:'tdh'`, `mahjongRules: DEFAULT_TUIDAOHU_RULES`, `ghostTypes`/`ghostIndicator` 按用例传。
- `twoProps(over = {})`：`props({ view: twoErmjView(), mySeat: 0, seatNames: { 0: '乙', 1: '对手' }, balances: [1000, 1000], ...over })`；`mySeat:1` 用例显式传 `view: twoErmjView({ seat:1, hand:[tile(0,1)], cardCounts:[13,1], currentPlayer:0, activeSeats:[0] })` 与 `mySeat:1`。
- 所有 play 交互用例显式 `interactive:true, settlementArrived:false, state:'play', currentPlayer:0, activeSeats` 含本人（默认 `twoProps` 已满足）。

**用例（红）**

1. 二人麻将装配：2 个 `.mj__plate`、2 条 `MahjongRiver`、1 个 `MahjongHandBacks`；无 `[data-plate="left/right"]`；`.mj__bar-rules` 的 `aria-label` 含 `二人麻将`；点击 `.mj__bar-rules` 后 `.mj__rules` 文本含 `二人麻将`；关系称谓：`w.findAllComponents(MahjongSeatChip).find(c => c.props('side') === 'top')!.props('relationLabel')` === `对手`，4P `props()` 对照 === `对家`。
2. `mySeat:1`：top 座位牌 `props('name')` === `乙`（seat 0）、self 为 `我`；`MahjongHub` `props('pointerDir')` === `top`（`currentPlayer:0`）；`MahjongRiver`（`mj-river--top`）`props('discards')` === 传入 seat0 的 `discards[0]`；`MahjongHandBacks` top `props('count')` === `cardCounts[0]`。
3. ermj 听牌：`twoErmjView({ tingTiles:[tile(0,2),tile(0,3)], maxFanForMe:24 })` → `.mj__ting-label` 文本 `听 2 张 · 最高结构番 24 番`；`handAll(w)[0]!.trigger('longpress')`（复用既有 `mahjong-board.test.ts:745` 形态）→ `.mj__hand-hint-popup__ting` 文本同；4P 对照：`props({ view: view({ variant:'tdh', mahjongRules: DEFAULT_TUIDAOHU_RULES, state:'play', currentPlayer:0, activeSeats:[0], tingTiles:[tile(0,4),tile(0,5)], maxFanForMe:24 }) })` → `.mj__ting-label` 文本 `听 2 张`（不含 `最高结构番`）。
4. ermj ended：`twoErmjView({ state:'ended', huInfos:[hu(0,6)] })` → Hub `props('statusText')` === `胡牌`；`huInfos:[]` → `流局`。4P tdh 对照：`view({ variant:'tdh', mahjongRules: DEFAULT_TUIDAOHU_RULES, state:'ended', huInfos:[hu(0,6)] })` → `胡牌`；空 → `流局`。
5. ermj claim（`twoErmjView({ state:'claim', currentPlayer:1, activeSeats:[0], windowId:'claim:1', discards:[[], [tile(0,3)]], claimsForMe:[{claim:'chi', tile:tile(0,3), tiles:[tile(0,1),tile(0,2)]},{claim:'chi', tile:tile(0,6), tiles:[tile(0,5),tile(0,7)]},{claim:'pass'}] })`）：`.mj-tray__btn` 文本 `['吃 1万2万','吃 5万7万','过']`；点 top 河来源牌 `.mj-river--top .mj-tile`（最后一张）→ 过滤为 `['吃 1万2万','过']`；再点取消过滤回 3 项；点吃按钮 emit `[{ type:'claim', claim:'chi', tiles:[tile(0,1),tile(0,2)] }, 'claim:1']`。
6. 只给 `pass`：决策带文本 `['过']`，无 吃/胡/碰/杠。
7. `rob:1`：`state:'claim', windowId:'rob:1', currentPlayer:1, activeSeats:[0], claimsForMe:[{claim:'hu', tile:tile(0,3)}]` → `.mj-tray__caption` 文本 `抢杠胡 · 来自 对手 的杠牌`（`nameOf(1)`=seatNames[1]=`对手`）。
8. 自摸胡：`twoErmjView({ state:'play', currentPlayer:0, activeSeats:[0], windowId:'turn:1', claimsForMe:[{claim:'hu', tile:tile(0,1), fan:8}] })` → `.mj-play__slot-action--hu` 文本 `胡`、`aria-label` = `胡·8番`；点击 emit `[{ type:'selfDrawHu' }, 'turn:1']`。
9. 推倒胡二人场：`twoTdhView({ ghostIndicator: tile(0,5), ghostTypes:[tileType(tile(0,2))], hand:[tile(0,2),tile(0,3)], cardCounts:[2,13] })` → `.mj__ghost-indicator` 文本含 `翻鬼：5万`；`.mj-tile--ghost` 存在且含 `.mj-tile__ghost-badge` 文本 `鬼`；`.mj__bar-rules` aria 含 `广东推倒胡`、不含 `二人麻将`；仅 2 座。
10. 鬼牌浮条源码闸：只取 `boardStyle` 中 `.mj__ghost-indicator { ... }` 规则块（`/\.mj__ghost-indicator\s*\{([^}]*)\}/`），断言含 `top: calc(64px * var(--mj-u`、`left: calc(14px * var(--mj-u`、`pointer-events: none`，且块内不含 `left: 50%` / `translateX`。
11. `test/mahjong-decision-tray.test.ts`：hu 选项 `fan:8` → `aria-label="胡·8番"`；无 fan → aria-label = `胡`（`claimLabel`）。照既有 tray 测试夹具挂载。
12. `test/mahjong-play-actions.test.ts`：`huOption:{claim:'hu',tile,fan:8}` → `.mj-play__slot-action--hu` `aria-label="胡·8番"`；`fan` 缺省 → `胡`。

跑红：`./node_modules/.bin/vitest run test/mahjong-board.test.ts test/mahjong-decision-tray.test.ts test/mahjong-play-actions.test.ts --pool=threads --maxWorkers=1 --testTimeout=20000`（新用例红，既有绿）。

**实现（绿）**

- `MahjongBoard.vue`：
  - `const isErmj = computed(() => props.view?.variant === 'ermj');`
  - `statusText` ended（`:892-901`）：`if (isTdh.value || isSx.value || isErmj.value) return (props.view?.huInfos.length ?? 0) > 0 ? '胡牌' : '流局';`
  - `const tingLabelText = computed(() => shownTingTiles.value.length === 0 ? '' : \`听 ${shownTingTiles.value.length} 张\` + (isErmj.value && typeof props.view?.maxFanForMe === 'number' ? \` · 最高结构番 ${props.view.maxFanForMe} 番\` : ''));`
  - 模板 `.mj__ting-label`（`:1569`）改 `{{ tingLabelText }}`；`.mj__hand-hint-popup__ting`（`:1730`）改 `{{ tingLabelText }}`。
  - `relationLabelOf`（`:821-826`）：`if (side === 'top') return isTwoPlayer.value ? '对手' : '对家';`
  - `.mj__ghost-indicator`（`:1741-1752`）：替换为 `top: calc(64px * var(--mj-u, 1) + 6px); left: calc(14px * var(--mj-u, 1)); transform: none; font-size: calc(13px * var(--mj-u, 1)); z-index: 5; pointer-events: none;`（其余 padding/radius/background/color 保留）。
- `MahjongDecisionTray.vue`（`:128-150`）：`function claimAria(opt) { return opt.claim === 'hu' && opt.fan !== undefined ? \`胡·${opt.fan}番\` : claimLabel(opt); }`；按钮加 `:aria-label="claimAria(opt)"`。
- `MahjongPlayActions.vue`（`:95-100`）：胡按钮加 `:aria-label="huOption && huOption.fan !== undefined ? \`胡·${huOption.fan}番\` : '胡'"`。
- 跑绿上述三文件全量（确认 4P 无回归）。

**提交**：`feat(client): 麻将牌桌补齐 ermj/二人场文案与鬼牌浮条位置` + attribution。

## T2 路由统一 + 删除独立 2P 牌桌 + 测试改写 + 文档注记

**Files**
- `apps/client/src/pages/table/table.vue`
- 删除 `apps/client/src/components/table/mahjong/MahjongBoard2P.vue`、`apps/client/src/game/mahjong-layout-2p.ts`
- Tests: `apps/client/test/mahjong-ermj-ui.test.ts`、`test/mahjong-ermj-client.test.ts`
- Docs: `docs/superpowers/specs/2026-12-28-ermj-two-player-mahjong-design.md`、`docs/superpowers/plans/2026-12-28-ermj-two-player-mahjong.md`（顶部 superseded 一行）

**TDD 步骤（红）**

1. 改写 `test/mahjong-ermj-client.test.ts`：
   - 删除 `mahjongTableLayout2P` 导入与几何/Board2P 源码闸用例；按新用法保留 `describe/it/expect`，新增 `existsSync`、`collectSourceFiles`、`stripComments`、`mount`、`flushPromises`、`createPinia`、`setActivePinia`、`useAuthStore`、`useGameStore`、`startGameSession`、`stopGameSession`、`FakeSocket`、`TablePage` 等导入（无未使用导入，`noUnusedLocals` 已开）。
   - 源码闸（`stripComments`）：`table.vue` 含 `<MahjongBoard`、不含 `MahjongBoard2P`、不含 `:is=`；`collectSourceFiles()` 中无路径/内容含 `MahjongBoard2P` 或 `mahjong-layout-2p`；`existsSync(join(APP_ROOT, 'src/components/table/mahjong/MahjongBoard2P.vue'))` 与 `.../src/game/mahjong-layout-2p.ts` 均为 false。
   - 运行时路由用例（独立 `beforeEach` 建 `pinia`/`setActivePinia`、`afterEach` unmount + `stopGameSession()`）：
     - 装配：`const socket = new FakeSocket(); startGameSession(() => socket); const auth = useAuthStore(); auth.enterAsDevUser(); auth.navigate('table'); const store = useGameStore(); store.setRoom('ERMJ1', 0); store.applySnapshot(twoErmjView())`（**此路径绕过协议校验**，只作路由渲染断言）→ `mount(TablePage, { global: { plugins: [pinia] } })` + `flushPromises()` → `.mj` 存在、`.mj2p` 不存在、`.mj__plate` 长度 2。
     - 动作接线（单独用例避免 `busy`/pending 串行锁）：同一装配但 `twoErmjView({ state:'claim', currentPlayer:1, activeSeats:[0], windowId:'claim:1', discards:[[],[tile(0,3)]], claimsForMe:[{claim:'chi', tile:tile(0,3), tiles:[tile(0,1),tile(0,2)]},{claim:'pass'}] })`；点 `.mj-tray__btn--chi` → `await flushPromises()` → `socket.emittedOf('game.play')[0]!.env.payload` 等于 `{ mahjong: { type:'claim', claim:'chi', tiles:[...] } }`，windowId 字段按 `socket.emittedOf('game.play')[0]!.env.windowId` 断言为 `'claim:1'`（若无此字段改断言传给 `client.send` 的参数，以 FakeSocket 实际形态为准）。
   - 保留大厅卡用例。
2. 改写 `test/mahjong-ermj-ui.test.ts` 的 `mountBoard`：导入改 `import MahjongBoard from '../src/components/table/mahjong/MahjongBoard.vue'`（删 `MahjongBoard2P`）；`mountBoard` 挂 `MahjongBoard`，props 同形（`seatNames:{0:'我',1:'对手'}`, `balances:[1000,1000]`, `interactive:true`, `roomCode:'ERMJ1'` 等），`ermjView` 保持原夹具但用例内显式补 `scalar` 字段；`GamePage` 表单用例与结算用例原样保留。
   - 用例：
     - 只给 `pass`（`state:'claim'`, `currentPlayer:1`, `activeSeats:[0]`, `windowId:'claim:1'`, `claimsForMe:[{claim:'pass'}]`）→ `.mj-tray__btn` 文本 `['过']`，不含 吃/胡/碰/杠；
     - 吃候选（`state:'claim'`, `currentPlayer:1`, `activeSeats:[0]`, `windowId:'claim:1'`, `discards:[[],[tile(0,3)]]`, `claimsForMe:[{claim:'chi', tile:tile(0,3), tiles:[tile(0,1),tile(0,2)]},{claim:'pass'}]`）→ 文本 `['吃 1万2万','过']`；点第一个 emit `[{ type:'claim', claim:'chi', tiles:[tile(0,1),tile(0,2)] }, 'claim:1']`；
     - 自摸胡（`state:'play'`, `currentPlayer:0`, `activeSeats:[0]`, `windowId:'turn:1'`, `claimsForMe:[{claim:'hu', tile:tile(0,1), fan:8}]`）→ `.mj-play__slot-action--hu` 文本 `胡`、`aria-label='胡·8番'`，点击 emit `[{ type:'selfDrawHu' }, 'turn:1']`。
3. 跑红：源码闸、路由用例（旧 `table.vue` 仍引用 `MahjongBoard2P` → 断言失败）与（删除文件前的）新闸失败；T2 的 ui 改写用例在 T1 完成后即绿，属预期（红来自源码闸/路由用例）。

**实现（绿）**

- `table.vue`：删 `import MahjongBoard2P ...`（`:41`）；麻将分支（`:665-667`）改 `<MahjongBoard v-else ...>`（props/事件/`#overlays` 原样）。
- 删除两文件。
- 两份旧文档顶部加：`> ⚠️ 独立 2P 牌桌（MahjongBoard2P / mahjong-layout-2p）约束已被 docs/superpowers/specs/2026-12-29-two-player-mahjong-ui-unify-design.md 取代（统一复用 MahjongBoard）。`
- 跑绿：`test/mahjong-ermj-client.test.ts test/mahjong-ermj-ui.test.ts test/mahjong-board.test.ts test/mahjong-skin.test.ts test/animations.test.ts test/mahjong-decision-tray.test.ts test/mahjong-play-actions.test.ts`。

**提交**：`feat(client): 二人麻将与推倒胡二人场统一复用 v21 MahjongBoard，删除 Board2P/2p 布局` + attribution。

## T3 全量验证 + 独立代码审查 + 台账

1. 定向回归（上述文件）全绿。
2. 全量客户端：`./node_modules/.bin/vitest run --pool=threads --maxWorkers=2 --testTimeout=20000`（必要时分片 `--maxWorkers=1`），记录通过数/已知环境失败（既有 `app-endpoint.test.ts`）。
3. 类型：`./node_modules/.bin/vue-tsc --noEmit`。
4. 真实验证：尝试 `node ../../scripts/browser-e2e.mjs`（或本地 H5 + 截图走查 ermj / tdh-2P 鬼牌局各一局）；环境不可用则登记已知边界与结算遮罩 z-index 说明（与 4P 现状一致）。
5. 独立代码审查子代理审 `BASE..HEAD` diff（对照 spec/plan）；Critical/Important 必须修并补测。
6. 更新 `docs/superpowers/plans/deviation-ledger.md` 与新 spec 审查记录；提交文档（带 attribution）；确认 `git status` 干净。

## 回归命令与预期

- `apps/client` 定向测试：全绿（既有 `mahjong-board.test.ts` + 新增用例）。
- `vue-tsc --noEmit`：0 error。
- 全量 vitest：除既有环境失败外全绿。

## 计划审查记录

### 计划对抗审查（独立 reviewer，2026-12-29）

结论：无阻断项；高危 5 项、低危 4 项，全部已并入本计划：

- 高-1 T2 路由运行时用例缺会话装配/清理与 `busy` 串行锁：T2 已写清 `pinia/setActivePinia/FakeSocket/startGameSession/auth.enterAsDevUser/afterEach stopGameSession`，吃与出牌拆成独立用例并断言 `game.play` payload。
- 高-2 协议校验 vs `applySnapshot`：夹具已给足 2 长度数组与 `cardCounts=[hand.length, ...]`；明确 T2 路由用例用 `applySnapshot`（绕过校验，仅渲染断言），`mySeat` 与 `view.seat/cardCounts` 对应。
- 高-3 spec §5 漏测项：T1 用例已补 tdh-2P `ghostIndicator`/鬼牌角标/规则摘要、ermj 规则弹层、top 河点击过滤/取消、`rob:N` 文案、`mySeat=1` 河/牌背归属。
- 高-4 选择器/夹具写法风险：关系称谓改用 `findAllComponents(MahjongSeatChip).props('relationLabel')`；Hub 用 `findComponent(MahjongHub).props('pointerDir')`；chi 夹具补 `tile`；play 用例显式满足 `interactive/state/currentPlayer/activeSeats`；长按沿用既有 `trigger('longpress')` 形态说明。
- 高-5 导入与 `noUnusedLocals`：已列所需导入与清理；`twoProps` 明确 `seatNames/balances` 作为挂载 props 传入；`mahjong-ermj-ui.test.ts` 只改 `mountBoard` 段与导入，其余用例保留。
- 低：T2 红灯来源说明；`tingLabelText` 用 `typeof === 'number'`；鬼牌浮条源码闸限定规则块；`src/` 扫描用 `collectSourceFiles()`；T3 增加文档提交。
