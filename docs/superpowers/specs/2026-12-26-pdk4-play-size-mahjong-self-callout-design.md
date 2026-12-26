# 跑得快 4 人统一出牌尺寸 + 麻将自家副露 callout 优化设计 spec

> 日期：2026-12-26。分支：`dev`。状态：已实现并通过代码审查/全量测试（真浏览器 pdk4 未执行）。
> 依据：用户 2026-12-26 截图反馈与确认：4 人出牌四家统一大小（由开发方选合适方案）；麻将「我」的碰牌提示按方案 A（取消自家副露座位 callout）。

## 1. 背景与问题

### 1.1 跑得快 4 人出牌大小不一致且偏小
- 现状：三家对手出牌使用 `PlayArea size="small"`（50×65）；自己的出牌在动作栏使用默认 `mid`（90×117）。四家不一致，且对手出牌相对牌桌明显偏小。
- 约束：
  - 横向：4 人中央舞台左右槽单列最小宽 **343**（1334 − 根 margin 16 − `.pdk` padding 24 − 2×侧列 292 − 2×column-gap 8 = 1294 → (1294−584−16−8)/2 = 343）。12 张牌必须单行，牌宽受此限制。
  - 纵向：当前 4 人 `.pdk` 高 734（8px inset）；固定占用 bar 64 + action-bar 140 + me 256 + gap 12 + padding 8 = 480 ⇒ `.pdk__four` = 254；top 92 + gap 4 ⇒ body 158。现 stage（65+4+32+4+65）=170 已超出 body 12（隐藏进动作栏顶部空白），本次一并修正并保证 e2e 几何 `stage.bottom <= bar.top + 1` 成立。
  - 中央「休闲场 / 底分」行与顶栏「底分 / 炸弹」重复，占 32px + 2×gap 4 = 40px。

### 1.2 麻将自家碰/吃/杠提示位置突兀
- 现状：`MahjongBoard` 在 `melds` 新增时对**所有座位**（含自己）调用 `enqueueCallout`；`MahjongSeatCallout` 的 self 槽固定在 `layout.callouts.self`（左下「我」座位牌上方，靠左边缘）。玩家自己碰牌后，手牌左侧的副露组已弹出动画，同时左下角又冒出一个「碰」字，信息重复且位置离副露结果远。
- 其他三家的事件提示用于告知对手动作，仍有价值；自家胡/自摸是重要结果反馈，保留。

## 2. 范围

**做**：
- 新增 4 人共用出牌牌面档 `play4`（66×86，重叠 41），四家出牌统一使用。
- 4 人局动作栏高度专用 112px；删除 4 人舞台中央场次行，场次名并入顶栏；修正 4 人纵向预算与 e2e/单元测试。
- 麻将取消自家副露（碰/吃/杠/刮风/下雨）座位 callout；保留其他三家与自家胡/自摸 callout。

**不做**：
- 不改 2/3 人出牌尺寸（仍 `mid 90×117`）、不改斗地主/麻将出牌牌面。
- 不改协议、规则、结算、音效触发；不改 `small` 档现有语义（底牌、历史页等消费方零变化）。
- 不改 4 人座位映射、中央舞台宽度、侧列 292 宽度。
- 不改变胡牌 callout 机制（仅副露事件对 self 不再入队）。

## 3. 决策表

| # | 决策 | 依据 / 后果 |
|---|---|---|
| D1 | 新增第 4 档牌面 `play4`：`$ftl-card-play4-w: 66px`、`$ftl-card-play4-h: 86px`、`$ftl-card-overlap-play4: 41px`；`Card.vue` 支持 `size="play4"`（`.card--play4`，投影用 `$ftl-shadow-card-sm`，兜底字号沿用 `$ftl-font-card-small` 规则）；`Hand.vue` / `PlayArea.vue` 的 `size` 联合加入 `'play4'` | 66/86 = 0.767 贴住源图 0.769（差 0.2%）；12 张 = 66+11×(66−41)=**341 ≤ 343**；净露 25/66=**37.9%**，与手牌/出牌 38.1% 同口径；比 50×65 大约 32% |
| D2 | 4 人局三个对手槽改用 `size="play4"`；自己的出牌（动作栏内 **2 处** `PlayArea`：`isEnded` 分支与 `isPlaying && myAction` 分支）在 `playerCount === 4` 时也用 `play4`，其余人数仍 `mid`。**4 人自家出牌的相邻重叠必须同步覆盖为 `$ftl-card-overlap-play4`**（`.pdk--four .pdk__my-play :deep(.card + .card) { margin-left: -$ftl-card-overlap-play4; }`），否则沿用 PlayArea 的 mid overlap 56 会让 66 宽牌只剩 10px 净露 | 四家出牌大小与叠放节奏一致；2/3 人零变化；避免自家出牌叠成一摞 |
| D3 | 4 人局动作栏高度专用 `$ftl-size-action-bar-h-four: 112px`（`.pdk--four .pdk__action-bar`）；2/3 人仍 140px | 112 容纳 92 高时钟、86 高 play4 牌、60 高按钮，纵向留 ≥10px；释放 28px 给 4 人舞台，同时修复 8px inset 后原 12px 纵向溢出 |
| D4 | 删除 `.pdk__four-center` 节点与 CSS；4 人舞台 grid 行改为 `auto auto`（top 行 + 底行），row-gap 4；顶栏 center 在 4 人局增加场次名 `.pdk__level`（`休闲场 底分 5 炸弹 0`） | 释放中间 32px 行；信息不丢且与顶栏统一；4 人舞台内容高 86+4+86=176 + padding-top 2 =178，4 人 body 重新核算为 186（见实现设计），余 8px |
| D5 | 4 人纵向新账：`.pdk` 734 − padding 8 = 726；固定 bar 64 + **action 112** + me 256 + gap 12 = 444 ⇒ `.pdk__four` = **282**；top 92 + gap 4 ⇒ body **186**；stage 178 ≤ 186（余 8）。e2e 继续断言 `stage.bottom <= bar.top + 1` | 5 处预算在测试/注释中同步，避免再出现隐藏溢出 |
| D6 | 麻将副露事件：`MahjongBoard` 的 meld watcher 仍为新增副露写入 `seenMeldKeys` / `newMeldKeySet` 以触发副露弹出动画，但当 `props.mySeat !== null && ev.seat === props.mySeat` 时**不入队 callout**（不依赖 `me.value` 的 null→0 缺省）；对手座位与自家胡/自摸入队逻辑不变 | 自家副露由牌面弹出 + 音效反馈；消除左下角重复「碰」；对手动作提示与胡牌提示保留；避免 mySeat=null 时误吞 seat0 对手提示 |
| D7 | 测试覆盖：`PlayArea` size=play4；`Card`/`Hand` 类型与源码级牌面令牌（4 档比例、预算）；`PdkBoard` 4 人四家均渲染 `card--play4`（含 4 人 `isEnded` 分支；2/3 人 `my-play` 仍 `card--mid`）、无 `.pdk__four-center`、顶栏显示场次名（含长名截断/空名边界）、动作栏 112 与 my-play/槽重叠源码断言、grid-row 1/2 断言；`MahjongBoard` 自家副露不产生 callout、对手副露仍产生、同一更新里自家+对手副露只弹对手、自家胡仍产生；`browser-e2e.mjs` 移除 `.pdk__four-center` 依赖并保留阶段几何断言 | 防假绿：可见性/真实 DOM 类名与几何同时钉住 |

## 4. 实现设计

### 4.1 令牌与牌面档
- `apps/client/src/uni.scss`：
  - 牌面档令牌区新增：
    ```scss
    /// 跑得快 4 人共用出牌档（2026-12-26）：四家出牌统一 66×86，重叠 41。
    /// 12 张 = 66 + 11×(66−41) = 341 ≤ 4 人单列 343；净露 25/66 ≈ 37.9%。
    $ftl-card-play4-w: 66px;
    $ftl-card-play4-h: 86px;
    $ftl-card-overlap-play4: 41px;
    ```
  - 动作栏高度令牌区新增：
    ```scss
    /// 跑得快 4 人动作栏专用高度（2026-12-26）：容纳时钟 92 / play4 86 / 按钮 60，
    /// 同时把释放的纵向空间还给 4 人舞台（原 140 在 8px inset 后会导致 stage 溢出）。
    $ftl-size-action-bar-h-four: 112px;
    ```
- `apps/client/src/components/Card.vue`：
  - `size?: "normal" | "mid" | "small" | "play4"`（更新注释）。
  - `.card--play4 { flex-basis: $ftl-card-play4-w; width: $ftl-card-play4-w; height: $ftl-card-play4-h; font-size: $ftl-font-card-small; box-shadow: $ftl-shadow-card-sm; }`
  - `.card__center` 规则：`.card--small .card__center, .card--play4 .card__center { font-size: $ftl-font-card-small; }`。
  - 牌背/其他规则不涉及 play4（play4 只用于正面出牌）。
- `apps/client/src/components/Hand.vue`：`size?: 'normal' | 'mid' | 'small' | 'play4'`（更新注释与默认说明）。
- `apps/client/src/components/PlayArea.vue`：`size?: "mid" | "small" | "play4"`（透传 Hand）。

### 4.2 PdkBoard
- `<PlayArea>` 三个 4 人槽（top/left/right）`size="play4"`。
- 自己的出牌：新增计算 `const myPlaySize = computed(() => (playerCount.value === 4 ? 'play4' : 'mid'));`；动作栏内 **2 处** `PlayArea`（`isEnded` 分支、`isPlaying && myAction` 分支）传 `:size="myPlaySize"`。
- 4 人自家出牌重叠覆盖（放在 PdkBoard 既有样式区、**不得**写在文件末尾 `.pdk` 铺满覆盖之后，否则会破坏 `board-full-bleed.test.ts` 以最后一个 `.pdk` 块为判据）：
  ```scss
  .pdk--four .pdk__my-play :deep(.card + .card) {
    margin-left: -$ftl-card-overlap-play4;
  }
  ```
- 顶栏 center：
  ```html
  <text v-if="playerCount === 4 && levelName" class="pdk__level">{{ levelName }}</text>
  <text v-if="sceneBase !== null" class="pdk__base">底分 {{ sceneBase }}</text>
  <text class="pdk__bombs">炸弹 {{ bombCount }}</text>
  ```
  CSS `.pdk__level` 与 `.pdk__base/.pdk__bombs` 同规则。
- 模板删除 4 人 `.pdk__four-center` 节点；`.pdk__four-stage` 改为两行网格：
  ```scss
  grid-template-rows: auto auto;
  ```
  top 槽 `grid-row: 1`，left/right `grid-row: 2`；删除 `.pdk__four-center` / `-name` / `-base` 规则。
- `.pdk--four .pdk__action-bar { height: $ftl-size-action-bar-h-four; }`（放在 action-bar 基础规则后；基础 `.pdk__action-bar` 保持 140）。
- 4 人槽内叠放**保持现有形态**：`padding-left: $ftl-card-overlap-play4;` + `.hand .card { margin-left: -$ftl-card-overlap-play4; }`（**不是** `.card + .card`；首张也负 margin、靠 padding-left 抵消，12 张实际牌边宽 341 ≤ 343）；`.pdk__four-slot` `min-height: $ftl-card-play4-h`。
- 4 人舞台 grid 显式行号：`.pdk__four-slot--top { grid-row: 1 }`、`--left/--right { grid-row: 2 }`；不得残留 `grid-row: 3`。
- 注释更新：4 人预算（282/186/178）、单列 343、play4 341、动作栏 112。

### 4.3 麻将自家副露 callout
- `apps/client/src/components/table/mahjong/MahjongBoard.vue` meld watcher 的 `for (const ev of added)` 循环开头：
  ```ts
  // 自家副露由副露牌弹出 + 音效反馈；座位 callout 只给其他三家（2026-12-26）。
  if (props.mySeat !== null && ev.seat === props.mySeat) continue;
  ```
- `newMeldKeySet` / `seenMeldKeys` 仍在循环前的收集阶段写入，副露弹出动画不受影响；胡牌 `huInfos` watcher 不变（自家胡/自摸仍显示 callout）。

### 4.4 测试与 e2e
- `apps/client/test/play-area-size.test.ts`：`mountArea` size 联合加 `'play4'`；新增 `size="play4"` ⇒ `.card--play4`，无 `--mid/--small`。
- `apps/client/test/card-hand-interaction.test.ts`：牌面档 tiers 增加 `['4人出牌', 'ftl-card-play4-w', 'ftl-card-play4-h']`；可另断言 12 张预算（由 pdk-board 测试负责）。
- `apps/client/test/pdk-board.test.ts`：
  - 4 人布局测试：`.pdk__four-center` 不再存在；顶栏 `.pdk__bar-center` 文本含「休闲场」「底分 15」「炸弹 0」（4 人时）；额外覆盖长场次名（`.pdk__level` 截断样式）与 `levelName=null` 不渲染 `.pdk__level`。
  - 4 人中央三槽测试：`.card--play4` 替代 `.card--small`；`.card--mid` 仍为 0。
  - 4 人仅我动作：`.pdk__my-play .card--play4` 存在且 `.card--mid` 为 0；4 人 `isEnded` 分支同样 `card--play4`；2/3 人 `my-play` 仍 `card--mid`（回归）。
  - 4 人结算揭示：改为断言 `.pdk__four` 仍在、3 个槽仍在、顶栏仍显示场次/底分/炸弹；源码级断言 `PdkBoard.vue` 不再出现 `pdk__four-center`。
  - 源码级预算测试：读取 `ftl-card-play4-w` / `ftl-card-overlap-play4` 计算 12 张 ≤ slotW（343）；断言 `grid-template-rows: auto auto`、top row 1 / left,right row 2、槽叠放 **`.hand .card` 统一负 margin** 与 `padding-left` 都消费 `$ftl-card-overlap-play4`、4 人 `.pdk--four .pdk__my-play` 相邻牌消费 `$ftl-card-overlap-play4`（非 mid 56）、4 人动作栏消费 `$ftl-size-action-bar-h-four`。
- `apps/client/test/mahjong-board.test.ts`：新增用例：
  - 初始 `melds: [[],[],[],[]]`，setProps 自家（me）新增碰 → 副露层/`newMeldKeySet` 动画仍在（`mj__meld-layer[data-meld-layer="self"]` 有组），但 `.mj-callout__main` 不存在；
  - 同一 view 更新里自家与对手同时新增碰 → 只弹对手座位 callout（自家不入队）；
  - 对手座位单独新增碰 → 对手 callout 显示「碰」；
  - 自家胡仍显示「自摸/胡」（沿用既有 hu 用例，不改）。
- `scripts/browser-e2e.mjs`：
  - 4 人等待选择器 `.pdk__four-center` → `.pdk__four-slot--top`（恒渲染）；
  - geometry eval 删除 `center` 查询/返回/守卫；保留 `centerTol`（画布/座位居中容差）、`stage.bottom <= bar.top + 1`、紧凑环绕与铺满断言；
  - 可选：检查 4 人出牌卡（若 DOM 有 `.pdk__four-slot .card`）均带 `.card--play4` —— 依赖当前是否已有出牌，不稳定，仍由单测钉。

## 5. 测试判据

| 改动面 | 命令 | 预期 |
|---|---|---|
| 客户端定向 | `corepack pnpm -C apps/client test -- --run test/play-area-size.test.ts test/card-hand-interaction.test.ts test/pdk-board.test.ts test/mahjong-board.test.ts` | 全绿；先红后绿 |
| 客户端全量 | `corepack pnpm -C apps/client test` | 除既有无关 `app-endpoint.test.ts` 外全绿（如实记录） |
| H5 构建 | `corepack pnpm -C apps/client run build:h5` | 通过（SCSS 变量/模板编译校验） |
| 类型检查 | `corepack pnpm -C apps/client run lint` | 通过 |
| 真浏览器 pdk4 | `node scripts/browser-e2e.mjs --scenario pdk4` | 环境具备真栈时通过；否则如实记录未执行 |

## 6. 错误处理与边界

- 2/3 人：`myPlaySize` 为 `mid`，动作栏 140，中央弱提示保留；测试回归确保无 `card--play4`。
- 4 人无场次名（`levelName=null`）：顶栏不渲染 `.pdk__level`；其余不变。
- 4 人结算揭示：`.pdk__four` 仍渲染但无 center；与旧测试「结算揭示隐藏中央提示」兼容（改为断言无 center 节点本身）。
- 自家副露在挂载时已存在：原本只 seed 不播事件；仍不播；中途新增自家副露也不弹 callout。
- 自家胡/自摸：仍通过 hu watcher 入队，显示在 self callout；不改变现有多胡 chip 行为。
- reduced-motion：`.anim-meld-pop` 被降级为 `animation: none` 时，自家副露只剩副露牌组出现 + 音效反馈（`useTableSound` 独立按 melds 差分）；这是可接受的降级态，不影响其他三家 callout。
- 顶栏长场次名：`.pdk__level` 需要 `white-space: nowrap; max-width: 240px; overflow: hidden; text-overflow: ellipsis`，避免撑宽绝对居中的 `.pdk__bar-center` 或撑高 64px 顶栏。
- 4 人 12 张出牌边界：341 ≤ 343；若未来改宽需同步测试预算。

## 7. 风险

- 新牌面档改动 `Card/Hand/PlayArea` 公共组件，需确保 2/3 人/斗地主/历史页 `small`/`mid` 零回归（类型联合扩展即可，不改既有分支）。
- 4 人动作栏高度从 140 降到 112 会改变按钮/钟的垂直位置；需确认真浏览器 e2e 时钟与出牌按钮不压牌（值 112 ≥ 时钟 92 + 20）。
- 删除 `.pdk__four-center` 影响测试与 e2e 选择器；计划中逐一同步。
- Mahjong 自家副露动画仍依赖 `newMeldKeySet`；跳过 callout 时不能跳过 `newMeldKeySet.add`，否则弹出动画丢失。
- 当前 4 人纵向在 8px inset 后原本已溢出 12px；本方案通过动作栏 112 一并修正，需在代码审查/测试中确认注释与算式一致。

## 8. 涉及文件

- `apps/client/src/uni.scss`（Task 1 新增 play4 令牌并更新 small 注释；Task 2 新增 action-bar 令牌并删除零消费者的 `$ftl-card-overlap-small`）
- `apps/client/src/components/Card.vue`
- `apps/client/src/components/Hand.vue`
- `apps/client/src/components/PlayArea.vue`
- `apps/client/src/components/table/pdk/PdkBoard.vue`
- `apps/client/src/components/table/mahjong/MahjongBoard.vue`
- `apps/client/test/play-area-size.test.ts`
- `apps/client/test/card-hand-interaction.test.ts`
- `apps/client/test/pdk-board.test.ts`
- `apps/client/test/mahjong-board.test.ts`
- `scripts/browser-e2e.mjs`
- 相关测试注释/断言（如 `pdk-board.test.ts`、`mahjong-board.test.ts`）

## 9. 审查记录

**独立设计对抗审查（2026-12-26）**：结论「需修订」，1 阻断、1 高、若干低；已修订：

| 级别 | 问题 | 处置 |
|---|---|---|
| 阻断 | 4 人自家出牌改 `play4` 后未覆盖 PlayArea 的 mid overlap（56），66 宽牌净露仅 10px | D2/§4.2 增加 `.pdk--four .pdk__my-play :deep(.card + .card) { margin-left: -$ftl-card-overlap-play4; }`，测试补源码/渲染断言 |
| 高 | 4 人槽叠放 spec 写成 `padding-left + .card + .card`，与现有 `.hand .card` 统一负 margin 相反；照写会越界且算术测试仍绿 | §4.2 明确保持 `.hand .card` 统一负 margin + `padding-left`，测试同时钉选择器形态与令牌 |
| 低 | grid-row 3→2 未钉；顶栏 `.pdk__level` 缺截断；纵向账 170/12 应为 172/14；测试假绿/2 处 PlayArea；Mahjong 同更新/`mySeat=null`；过期注释/令牌；e2e 等待点 | 均已在 §1.1/§4.2/§4.4/§6 修订并纳入测试清单 |

