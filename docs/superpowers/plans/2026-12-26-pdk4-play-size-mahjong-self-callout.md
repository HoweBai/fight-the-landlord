# 跑得快 4 人统一出牌尺寸 + 麻将自家副露 callout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 跑得快 4 人四家出牌统一为 `play4`（66×86）档并修正 4 人纵向预算；麻将取消自家副露的座位 callout。

**Architecture:** 纯客户端。新增第 4 档牌面 `play4` 令牌与 `Card/Hand/PlayArea` 支持；`PdkBoard` 4 人槽与自家出牌统一用 `play4`，动作栏 4 人专用 112px，删除中间 `.pdk__four-center` 行并把场次名并入顶栏（`.pdk__level`）；`MahjongBoard` 副露 watcher 跳过自家座位的 callout 入队但保留副露动画。

**Tech Stack:** Vue 3 `<script setup>`, uni-app, Vitest, SCSS design tokens, browser CDP e2e script.

**Spec:** `docs/superpowers/specs/2026-12-26-pdk4-play-size-mahjong-self-callout-design.md`

## Global Constraints

- `dev` 分支；一任务一 commit；提交信息末尾 `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。
- TDD：先写失败测试 → 跑红 → 最小实现 → 跑绿 → 提交。
- 客户端样式只用设计像素与令牌；禁裸 `1px`、`rpx`、裸 hex、`vw/vh`、带单位 `line-height`；新规则不得写文件末尾第二个 `.pdk {}` 块（`board-full-bleed.test.ts` 以最后一个 `.pdk` 块为铺满判据）。
- `play4` 令牌：W=66px、H=86px、overlap=41px（12 张 = 341 ≤ 343）。
- 4 人槽叠放保持 `.hand .card` 统一负 margin + `padding-left`；4 人自家出牌覆盖 `.pdk--four .pdk__my-play :deep(.card + .card)`；不要混用两种形态。
- 4 人动作栏 112px；2/3 人仍 140px；2/3 人出牌仍 `mid`。
- 麻将自家副露判断用 `props.mySeat !== null && ev.seat === props.mySeat`；`newMeldKeySet`/`seenMeldKeys` 收集不能跳过。
- 本机 `pnpm` 不在 PATH，用 `corepack pnpm`。
- 不触碰外部会话已合入的提交；不改结算/协议/规则。

## Review Focus

1. **4 人自家出牌叠放**：12 张 `play4` 在我出牌区必须是 pitch 25（不是 mid 56 导致净露 10）；源码与渲染双断言。
2. **4 人/2-3 人切档隔离**：4 人四家（含 `isEnded`）都是 `card--play4`；2/3 人 `my-play` 保持 `card--mid`，动作栏仍 140。
3. **4 人纵向与顶栏**：stage 总高 178 ≤ body 186；顶栏长场次名截断、`levelName=null` 不占位；2/3 人顶栏不渲染 `.pdk__level`。
4. **麻将同更新事件**：同一 view 更新里自家与对手同时新增副露，只弹对手 callout；自家副露动画仍触发；`mySeat=null` 不误吞 seat 0。
5. **旧引用清理**：`.pdk__four-center` 在源码/测试/e2e 中清零；零消费者 `$ftl-card-overlap-small` 删除且不再有测试引用。

---

### Task 1: 新增 `play4` 牌面档令牌与 Card/Hand/PlayArea 支持

**Files:**
- Modify: `apps/client/src/uni.scss`（**仅新增** `$ftl-card-play4-w/h`、`$ftl-card-overlap-play4`；更新 small 注释 40×52→50×65；`$ftl-card-overlap-small` 留到 Task 2 与消费方同提交删除）
- Modify: `apps/client/src/components/Card.vue`（size 联合 + 样式 + small/play4 注释）
- Modify: `apps/client/src/components/Hand.vue`（size 联合 + small/play4 注释）
- Modify: `apps/client/src/components/PlayArea.vue`（size 联合 + 注释：4 人槽改 play4）
- Test: `apps/client/test/play-area-size.test.ts`
- Test: `apps/client/test/card-hand-interaction.test.ts`

**Interfaces:**
- Produces: `Card` / `Hand` `size?: 'normal' | 'mid' | 'small' | 'play4'`；`PlayArea` `size?: 'mid' | 'small' | 'play4'`；令牌 `$ftl-card-play4-w: 66px`、`$ftl-card-play4-h: 86px`、`$ftl-card-overlap-play4: 41px`。

- [x] **Step 1: 写失败测试**

`play-area-size.test.ts`：`mountArea` size 类型加 `'play4'`，新增：

```ts
it('size="play4"：card--play4，无 card--mid / card--small', () => {
  const wrapper = mountArea(makeCards(3, 4, 5), 'play4');
  expect(wrapper.findAll('.card--play4')).toHaveLength(3);
  expect(wrapper.find('.card--mid').exists()).toBe(false);
  expect(wrapper.find('.card--small').exists()).toBe(false);
});
```

`card-hand-interaction.test.ts` 的 tiers 增加：

```ts
['4人出牌', 'ftl-card-play4-w', 'ftl-card-play4-h'],
```

并把该用例标题「三档牌框」改为「四档牌框」；新增源码级用例（防只加令牌不加 Card 规则）：

```ts
it('源码级：Card.vue 定义 .card--play4 尺寸规则与 play4 中心字号降档', () => {
  const card = stripComments(
    collectSourceFiles().find((f) => f.path === 'src/components/Card.vue')!.content,
  );
  const block = /\.card--play4\s*\{([^}]*)\}/.exec(card)?.[1] ?? '';
  expect(block, '.card--play4 规则必须存在').not.toBe('');
  expect(block).toMatch(/flex-basis:\s*\$ftl-card-play4-w;/);
  expect(block).toMatch(/width:\s*\$ftl-card-play4-w;/);
  expect(block).toMatch(/height:\s*\$ftl-card-play4-h;/);
  const center = /\.card--small \.card__center,\s*\.card--play4 \.card__center\s*\{([^}]*)\}/.exec(card)?.[1] ?? '';
  expect(center).toContain('$ftl-font-card-small');
});
```

说明：`play-area-size.test.ts` 的类名用例在实现前因 `Card` 动态类名可能直接通过，真正的 RED 来自 `card-hand-interaction` 缺令牌/缺 Card 源码规则与 `vue-tsc` 类型联合。

- [x] **Step 2: 跑红**

Run: `corepack pnpm -C apps/client test -- --run test/play-area-size.test.ts test/card-hand-interaction.test.ts`
Expected: FAIL（类型/类名/令牌缺失）。

- [x] **Step 3: 实现**

- `uni.scss` 新增 3 个 play4 令牌（注释写 12 张 = 341 ≤ 343、净露 37.9%）；**不删除** `$ftl-card-overlap-small`；small 注释改为 50×65，Card/Hand/PlayArea 的 size 注释同步补 play4。
- `Card.vue`：size 联合加 `'play4'`；新增：

```scss
.card--play4 {
  flex-basis: $ftl-card-play4-w;
  width: $ftl-card-play4-w;
  height: $ftl-card-play4-h;
  font-size: $ftl-font-card-small;
  box-shadow: $ftl-shadow-card-sm;
}
```

并把 `.card__center` 降档规则扩为 `.card--small .card__center, .card--play4 .card__center { font-size: $ftl-font-card-small; }`。

- `Hand.vue` / `PlayArea.vue`：size 联合与注释加 `play4`；PlayArea 透传 Hand 不变。

- [x] **Step 4: 跑绿**

Run: `corepack pnpm -C apps/client test -- --run test/play-area-size.test.ts test/card-hand-interaction.test.ts test/ui-tokens.test.ts`
Expected: PASS；再跑 `corepack pnpm -C apps/client run lint` 与 `corepack pnpm -C apps/client run build:h5` 均通过（H5 构建验证 SCSS 变量）。

- [x] **Step 5: 提交**

```bash
git add apps/client/src/uni.scss apps/client/src/components/Card.vue apps/client/src/components/Hand.vue apps/client/src/components/PlayArea.vue apps/client/test/play-area-size.test.ts apps/client/test/card-hand-interaction.test.ts
git commit -m "feat(client): 新增跑得快 4 人出牌 play4 牌面档" -m "Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

### Task 2: PdkBoard 4 人统一 play4、动作栏 112、删除中间场次行、顶栏场次名

**Files:**
- Modify: `apps/client/src/components/table/pdk/PdkBoard.vue`
- Modify: `apps/client/src/uni.scss`（新增 `$ftl-size-action-bar-h-four: 112px` 及注释；删除零消费者的 `$ftl-card-overlap-small` 及旧注释）
- Test: `apps/client/test/pdk-board.test.ts`
- Modify: `scripts/browser-e2e.mjs`（4 人等待点/geometry 去掉 center）

**Interfaces:**
- Consumes: Task 1 的 `play4` 档与 overlap 令牌。
- Produces: 4 人三个对手槽与自家出牌均 `card--play4`；`.pdk__four-center` 完全移除；顶栏 4 人有 `.pdk__level`；4 人动作栏 112。

- [x] **Step 1: 写失败测试（pdk-board）**

新增/修改用例（选择器断言必须锚定规则块，避免假绿）：
- 4 人布局测试：`expect(wrapper.find('.pdk__four-center').exists()).toBe(false)`；顶栏 `.pdk__bar-center` 文本含 `休闲场`、`底分 15`、`炸弹 0`；2/3 人布局测试断言 `.pdk__level` 不存在（`wrapper.find('.pdk__level').exists()` 为 false）。
- 4 人 `levelName=null`：不渲染 `.pdk__level`、不抛错；长场次名：仍渲染 `.pdk__level`（截断由源码断言覆盖）。
- 4 人中央三槽测试：`card--small` 断言改为 `card--play4`；`.card--mid` 仍为 0；`.pdk__my-play .card--play4` 存在且 `.card--mid` 为 0（覆盖 `mineOnly` 与 `isEnded` 两个分支，`isEnded` 用例需传 `state: 'ended'` 与 `recentActions` 仅我）。
- 2/3 人回归：`my-play`（例如 3 人仅我动作/结束）仍 `card--mid`，无 `card--play4`。
- 4 人结算揭示用例：改为断言 `.pdk__four` 仍存在、`.pdk__four-slot` 3 个、顶栏仍显示场次/底分/炸弹；源码断言 `PdkBoard.vue` 不含 `pdk__four-center`。
- 源码级规则块辅助（放在测试文件内，供下面断言使用）：

```ts
function cssBlock(code: string, selector: string): string {
  const start = code.indexOf(`${selector} {`);
  if (start < 0) return '';
  let depth = 1;
  let i = start + selector.length + 1;
  const from = i;
  while (i < code.length && depth > 0) {
    if (code[i] === '{') depth += 1;
    else if (code[i] === '}') depth -= 1;
    i += 1;
  }
  return depth === 0 ? code.slice(from, i - 1) : '';
}
```

  - 源码预算测试：
    - 读取 `ftl-card-play4-w` / `ftl-card-play4-h` / `ftl-card-overlap-play4` / `ftl-size-action-bar-h-four` / `ftl-bar-h` / `ftl-size-clock-h`；断言 `twelveCards = play4W + 11 * (play4W - overlapPlay4) = 341 ≤ slotW(343)`。
    - 纵向机械账：`actionFour === 112`；`pdkH = 750 - 2*8`（734）；`contentH = pdkH - 8`（726）；`fourH = contentH - bar(64) - actionFour - me(256) - 3*4`（282）；`bodyH = fourH - top(92) - 4`（186）；`stageH = 2 + play4H*2 + 4`（178）；断言 `stageH <= bodyH`。
    - `cssBlock(boardCode, '.pdk__four-slot .pdk__played-slot :deep(.hand)')` 含 `padding-left: $ftl-card-overlap-play4;`；
    - `cssBlock(boardCode, '.pdk__four-slot .pdk__played-slot :deep(.hand .card)')` 含 `margin-left: -$ftl-card-overlap-play4;`；
    - `cssBlock(boardCode, '.pdk--four .pdk__my-play :deep(.card + .card)')` 含 `margin-left: -$ftl-card-overlap-play4;`（不得被 mid 56 覆盖）；
    - `cssBlock(boardCode, '.pdk--four .pdk__action-bar')` 含 `height: $ftl-size-action-bar-h-four;`；
    - `cssBlock(boardCode, '.pdk__four-slot')` 含 `min-height: $ftl-card-play4-h;`；
    - `cssBlock(boardCode, '.pdk__level')` 含 `max-width: 240px;`、`overflow: hidden;`、`text-overflow: ellipsis;`、`white-space: nowrap;`；
    - `grid-template-rows: auto auto`；`.pdk__four-slot--top` 块含 `grid-row: 1`；`--left`/`--right` 块含 `grid-row: 2`；`boardCode` 不含 `grid-row: 3` 与 `pdk__four-center`；
    - 旧注释 351 用**未剥注释**的 `board.content`（或原始文本）断言不再包含 `351` 对应旧句（例如 `not.toContain('≤ 最小列宽 351')`）。
    - 补 cssBlock 正反样本自证（含 `:deep(.card + .card)` 选择器与嵌套花括号）。
- 删除/更新 `pdk-board.test.ts` 所有 `.pdk__four-center` 引用（现 L105、L153、L345-348、L573 与测试标题/注释）：删除 3/2 人断言两行，4 人布局断言改为不存在，结算用例改结构断言。

- [x] **Step 2: 跑红**

Run: `corepack pnpm -C apps/client test -- --run test/pdk-board.test.ts`
Expected: FAIL（仍是 small/mid、center 节点仍在、无动作栏 112）。

- [x] **Step 3: 实现 PdkBoard + 令牌**

- `uni.scss` 动作栏令牌区新增 `$ftl-size-action-bar-h-four: 112px`（注释：容纳 92 钟/86 play4/60 按钮，释放 28px 给 4 人舞台）。
- 模板：
  - 顶栏中心加 `<text v-if="playerCount === 4 && levelName" class="pdk__level">{{ levelName }}</text>`；
  - 三个 4 人槽 PlayArea `size="play4"`；
  - 删除 `.pdk__four-center` 节点；
  - 动作栏 2 处 PlayArea（isEnded、isPlaying myAction）改为 `:size="myPlaySize"`（新增 computed：4 人 `'play4'`，否则 `'mid'`）。
- 样式（全部放在既有区、文件末尾 `.pdk` 铺满覆盖之前）：
  - `.pdk__level` 与 `.pdk__base/.pdk__bombs` 共用字号/颜色，并单独加 `white-space: nowrap; max-width: 240px; overflow: hidden; text-overflow: ellipsis;`；
  - `.pdk--four .pdk__action-bar { height: $ftl-size-action-bar-h-four; }`；
  - `.pdk__four-stage { grid-template-rows: auto auto; }`；删除 `.pdk__four-center*` 规则；top row 1、left/right row 2；
  - `.pdk__four-slot` `min-height: $ftl-card-play4-h`；
  - 4 人槽叠放：`padding-left: $ftl-card-overlap-play4;` + `.hand .card { margin-left: -$ftl-card-overlap-play4; }`；
  - `.pdk--four .pdk__my-play :deep(.card + .card) { margin-left: -$ftl-card-overlap-play4; }`；
  - 更新预算注释（282/186/178/343/341）。

- [x] **Step 4: 更新 e2e**

`scripts/browser-e2e.mjs`：
- 4 人等待：`.pdk__four-center` → `.pdk__four-slot--top`；
- geometry eval 删除 `const center` / 返回 `center` / guard 中 `!center`；保留 `centerTol`、stage/bar/topSlot/topTimer 断言与铺满断言。

- [x] **Step 5: 跑绿**

Run: `corepack pnpm -C apps/client test -- --run test/pdk-board.test.ts test/play-area-size.test.ts test/card-hand-interaction.test.ts test/board-full-bleed.test.ts test/ui-tokens.test.ts`
Expected: PASS；`corepack pnpm -C apps/client run lint` 与 `corepack pnpm -C apps/client run build:h5` 均通过。

- [x] **Step 6: 提交**

```bash
git add apps/client/src/components/table/pdk/PdkBoard.vue apps/client/src/uni.scss apps/client/test/pdk-board.test.ts scripts/browser-e2e.mjs
git commit -m "feat(client): 跑得快 4 人四家统一 play4 出牌并修正纵向预算" -m "Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

### Task 3: 麻将取消自家副露座位 callout

**Files:**
- Modify: `apps/client/src/components/table/mahjong/MahjongBoard.vue`
- Test: `apps/client/test/mahjong-board.test.ts`

**Interfaces:**
- Consumes: 现有 `enqueueCallout`、`newMeldKeySet`、`props.mySeat`。
- Produces: 新增副露 `ev.seat === props.mySeat`（且 `mySeat !== null`）时不入队 callout；对手仍入队；自家胡仍入队。

- [x] **Step 1: 写失败测试**

在 `MahjongBoard v21：SeatCallout` describe 内新增：

```ts
it('自家新增副露不弹座位 callout；同更新对手副露仍弹；副露组仍在', async () => {
  const peng = { kind: 'peng' as const, tiles: [tile(0, 5), tile(0, 5), tile(0, 5)] };
  const w = mount(MahjongBoard, { props: props({ view: view({ melds: [[], [], [], []] }) }) });
  await w.setProps({
    view: view({ version: 2, melds: [[peng], [], [], []] }), // seat0 = 我
  });
  await nextTick();
  expect(activeMain(w), '自家副露不弹 callout').toBeNull();
  expect(w.find('.mj__meld-layer[data-meld-layer="self"] .mj__meld-group').exists()).toBe(true);
  expect(w.find('.mj__meld-layer[data-meld-layer="self"] .anim-meld-pop').exists(), '自家副露弹出动画仍在').toBe(true);

  // 同一更新：自家 + 对手同时新增副露 ⇒ 只弹对手
  const w2 = mount(MahjongBoard, { props: props({ view: view({ melds: [[], [], [], []] }) }) });
  await w2.setProps({
    view: view({ version: 2, melds: [[peng], [], [peng], []] }),
  });
  await nextTick();
  expect(activeMain(w2)).toBe('碰');
  expect(callout(w2, 'top').find('.mj-callout__main').exists()).toBe(true);
  expect(callout(w2, 'self').find('.mj-callout__main').exists()).toBe(false);
});
```

并加 `mySeat: null` 边界（具体挂载/断言）：

```ts
it('mySeat=null 时 seat0 新增副露仍弹 callout（不依赖 me.value 的 null→0 缺省）', async () => {
  const peng = { kind: 'peng' as const, tiles: [tile(0, 5), tile(0, 5), tile(3, 5)] };
  const w = mount(MahjongBoard, {
    props: props({ mySeat: null, view: view({ melds: [[], [], [], []] }) }),
  });
  await w.setProps({ view: view({ version: 2, melds: [[peng], [], [], []] }) });
  await nextTick();
  expect(callout(w, 'self').find('.mj-callout__main').text()).toBe('碰');
});
```

- [x] **Step 2: 跑红**

Run: `corepack pnpm -C apps/client test -- --run test/mahjong-board.test.ts`
Expected: FAIL（自家碰当前会弹 callout）。

- [x] **Step 3: 实现**

`MahjongBoard.vue` meld watcher 的 `for (const ev of added)` 循环开头加：

```ts
// 自家副露由副露牌弹出 + 音效反馈；座位 callout 只给其他三家（2026-12-26）。
if (props.mySeat !== null && ev.seat === props.mySeat) continue;
```

保持 `seenMeldKeys` / `newMeldKeySet` 收集与动画类不变。

- [x] **Step 4: 跑绿**

Run: `corepack pnpm -C apps/client test -- --run test/mahjong-board.test.ts test/mahjong-claims.test.ts test/animations.test.ts`
Expected: PASS；`corepack pnpm -C apps/client run lint` 通过。

- [x] **Step 5: 提交**

```bash
git add apps/client/src/components/table/mahjong/MahjongBoard.vue apps/client/test/mahjong-board.test.ts
git commit -m "fix(client): 麻将自家副露不再弹出座位事件提示" -m "Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

### Task 4: 代码审查、全量验证与收尾

**Files:** 按审查结果修补对应文件。

- [x] **Step 1: 独立代码审查**

派独立 reviewer 审 `BASE..HEAD`（起点为本次 spec 前的提交），对照 spec/plan 与 Review Focus；Critical/Important 必须修并补测试。

- [x] **Step 2: 定向 + 全量验证**

```bash
corepack pnpm -C apps/client test -- --run test/play-area-size.test.ts test/card-hand-interaction.test.ts test/pdk-board.test.ts test/mahjong-board.test.ts test/mahjong-claims.test.ts test/board-full-bleed.test.ts test/ui-tokens.test.ts test/animations.test.ts
corepack pnpm -C apps/client run lint
corepack pnpm -C apps/client run build:h5
corepack pnpm -C apps/client test
```
Expected: 定向全绿、vue-tsc 通过；全量除既有无关 `test/app-endpoint.test.ts` 外全绿（如实记录）。

- [ ] **Step 3: 真浏览器 pdk4（环境允许时）**（未执行：本机无 9 容器真栈）

Run: `node scripts/browser-e2e.mjs --scenario pdk4`
Expected: 有真栈时通过；否则如实记录未执行（本机无 9 容器真栈）。

- [x] **Step 4: 更新计划/审查记录并提交文档**

勾选本计划步骤；把独立代码审查结论与 Minor 登记写入本计划；执行：
```bash
git add docs/superpowers/specs/2026-12-26-pdk4-play-size-mahjong-self-callout-design.md docs/superpowers/plans/2026-12-26-pdk4-play-size-mahjong-self-callout.md
git commit -m "docs: 更新 4 人出牌与麻将自家 callout 计划状态" -m "Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```
确认 `git status --short` 干净。

- [x] **Step 5: 交付报告**

报告变更行为、验证证据、提交 SHA、未推送/未部署、已知边界（reduced-motion 自家副露仅牌组+音效、e2e 是否执行）。


## 计划审查记录（2026-12-26）

**独立计划对抗审查**：结论「需修订」，无阻断、4 高、若干低；已全部修订：

| 级别 | 问题 | 处置 |
|---|---|---|
| 高 | Task 1 删除 `$ftl-card-overlap-small` 会让 Task 1 提交即红/H5 编译失败（消费方在 Task 2 才迁移） | 删除动作移到 Task 2 与 PdkBoard/测试同提交；Task 1/Task 2 验证补 `build:h5` |
| 高 | Task 1 play4 测试缺判别力（动态类名运行时就绿；未钉 Card 规则） | 新增 Card.vue 源码级 `.card--play4`/`.card__center` 规则断言；注明 RED 真实来源 |
| 高 | Task 2 源码断言未锚定选择器（my-play/槽规则会互相满足）；`.pdk__level` 截断断言恒真；旧 351 注释在 stripComments 后测不到 | 新增 `cssBlock` 提取器与正反样本自证，逐规则块断言；351 用未剥注释原文断言 |
| 高 | 4 人纵向预算无机械断言（e2e 本机不跑） | 源码预算用例加入 `actionFour=112`、`fourH=282`、`bodyH=186`、`stageH=178 ≤ bodyH` 的令牌算式断言，并钉 `.pdk__four-slot` min-height |
| 低 | `.pdk__four-center` 残留断言（L105/L153 等）、2/3 人 `.pdk__level` 缺失用例、Task 3 动画/边界写法、spec §4.3 snippet 矛盾、过期注释、计划审查记录/文档提交命令、ui-tokens/build | 已全部写入 spec/plan 对应步骤 |


## 代码审查记录（2026-12-26）

- 独立代码审查范围：`039b61a..HEAD`（实现提交 `3aa43c0`、`b2d4bc0`、`d97b85c`）。
- **Critical / Important**：无。
- **已核对**：play4 档令牌/样式/类型与 2/3 人/底牌/历史页零回归；PdkBoard 四家（含 `isEnded`）均 play4，`.pdk--four .pdk__my-play`（0,5,0）覆盖 PlayArea mid overlap（0,4,0），四槽保持 `.hand .card` 统一负 margin + padding-left；4 人动作栏 112 仅限 `.pdk--four`；`.pdk__four-center` 源码/测试/e2e 清零；纵向账 282/186/178 成立；MahjongBoard guard 位于动画收集之后、`mySeat=null` fail-safe；e2e 等待 `.pdk__four-slot--top` 且 centerTol/几何断言保留。
- **Minor（登记，未在本片处理）**：
  1. `card-hand-interaction.test.ts` 新 play4 用例插在 `.card--selected` 的 JSDoc 与用例之间（注释挂错位置）；
  2. `PdkBoard.vue` 源码注释未补 282/186/178 纵向账（只在测试算式里）；
  3. `pdk-board.test.ts` 纵向预算仍有若干硬编码常量（750/16/8/256/12/92/4），判别力有限；
  4. 2 人顶栏无 `.pdk__level` 与 2 人 my-play mid 未显式断言，`levelName: ''` 边界未测；
  5. 麻将自家副露仅测 `mySeat:0` 与 `mySeat:null`，未测非零 mySeat 旋转座位；
  6. `Card.vue` / `Hand.vue` 旧注释仍写「两档/三个消费方」。
- **验证**：定向 8 文件 230 passed；客户端全量 178 files / 2482 tests passed + 2 skipped，唯一失败套件 `test/app-endpoint.test.ts` 为既有 `SyntaxError`；lint（vue-tsc）与 `build:h5` 通过；`node --check scripts/browser-e2e.mjs` 通过；真浏览器 pdk4 未执行（本机无真栈）。
