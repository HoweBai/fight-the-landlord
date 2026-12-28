# 跑得快 4 人恢复旧环绕布局 + play4 放大（74×96）实现计划

> 对应 spec：`docs/superpowers/specs/2026-12-27-pdk4-restore-legacy-layout-play4-plus-design.md`
> 日期：2026-12-27。分支：`dev`。
> 基线：`03c0bc5`（spec 提交）。参考旧实现：`807a487`；保留：`5c28b34` 底分去重、`807a487` 2x 素材。
> 状态：已实现并完成代码审查（Critical/Important 0；Minor 已处置）。代码提交：`158da10`（play4 档）、`d39fa51`（旧环绕布局）、`8977005`（e2e）。真浏览器 `browser-e2e.mjs --scenario pdk4` 未执行（仅语法校验）。

## Global Constraints

- 纯客户端改动；不动 protocol / game-service / config / admin / 数据库。
- 牌桌区不得新造时钟（无 `setTimeout`/`setInterval` 改动）。
- 所有设计尺寸走 `src/uni.scss` 令牌；不新增裸 hex；不新增 `1px` 字面量（`ui-tokens` 闸只禁 `1px`/`rpx`，旧布局恢复所需的 `292px`、`padding-top: 2px` 等既有字面量允许保留，无需为它们造令牌）。
- 每次提交末尾加：`Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。
- 每个任务：先写/改失败测试 → 跑红 → 最小实现 → 跑绿 → 提交。
- 不夹带无关重构；历史 spec/plan 文档不改写。
- 保留 `5c28b34`：`PdkBoard.seatProps.baseScore = 0`；`PdkBoard` 2/3 人中央 `.pdk__two-center-base` / `.pdk__scene-base` 已删除；自家 Seat 不传 `base-score`。
- 目标数值：`play4` 74×96；`$ftl-card-overlap-play4: 50px`（pitch 24；12 张 338 ≤ 343）；`$ftl-size-action-bar-h-four: 100px`；4 人四家（含自家）出牌统一 `play4`；动作栏/舞台纵向账 four 294 / body 198 / stage 198。

---

## Task 1：恢复 `play4` 牌档与令牌（不碰 PdkBoard 布局）

**Files**
- `apps/client/src/uni.scss`
- `apps/client/src/components/Card.vue`
- `apps/client/src/components/Hand.vue`
- `apps/client/src/components/PlayArea.vue`
- `apps/client/test/card-hand-interaction.test.ts`
- `apps/client/test/play-area-size.test.ts`
- `apps/client/test/pdk-board.test.ts`（仅删除 de436f9 的「全仓 play4 零命中」断言块，因本任务重新引入 play4；其余源码断言留到 Task 2）

**TDD 步骤**
1. 改测试（先红）：
   - `card-hand-interaction.test.ts`：
     - `it('源码级：四档牌框各自贴住真牌 0.769…')` 标题由「三档」改「四档」；
     - `tiers` 增加 `['4人出牌', 'ftl-card-play4-w', 'ftl-card-play4-h']`；
     - `sourceRatio` 保持 `160 / 208`（不得还原成 80/104）；注释更新为四档；
     - 恢复用例 `it('源码级：Card.vue 定义 .card--play4 尺寸规则与 play4 中心字号降档', …)`：
       ```ts
       const card = stripComments(
         collectSourceFiles().find((f) => f.path === 'src/components/Card.vue')!.content,
       );
       const block = /\.card--play4\s*\{([^}]*)\}/.exec(card)?.[1] ?? '';
       expect(block, '.card--play4 规则必须存在').not.toBe('');
       expect(block).toMatch(/flex-basis:\s*\$ftl-card-play4-w;/);
       expect(block).toMatch(/width:\s*\$ftl-card-play4-w;/);
       expect(block).toMatch(/height:\s*\$ftl-card-play4-h;/);
       const center =
         /\.card--small \.card__center,\s*\.card--play4 \.card__center\s*\{([^}]*)\}/.exec(card)?.[1] ?? '';
       expect(center).toContain('$ftl-font-card-small');
       ```
   - `play-area-size.test.ts`：
     - 头部注释恢复「2026-12-27 起 4 人恢复 play4 四家共用档」；
     - `mountArea` 的 `size` 类型加 `'play4'`；
     - 恢复用例：
       ```ts
       it('size="play4"：card--play4，无 card--mid / card--small', () => {
         const wrapper = mountArea(makeCards(3, 4, 5), 'play4');
         expect(wrapper.findAll('.card--play4')).toHaveLength(3);
         expect(wrapper.find('.card--mid').exists()).toBe(false);
         expect(wrapper.find('.card--small').exists()).toBe(false);
       });
       ```
     - ⚠️ 该运行时用例在实现前也是绿的（`Card` 用动态 `card--${size}`、`PlayArea`/`Hand` 原样透传，无运行时 validator），**不是 Task 1 的红证据**；类型联合由实现后 `run lint`（vue-tsc，含 test）兜底。
   - `pdk-board.test.ts`：删除源码级测试末尾的循环：
     ```ts
     for (const f of files) {
       const code = stripComments(f.content);
       expect(code, `${f.path} 不得残留 play4 相关标识`).not.toMatch(/play4|.../);
     }
     ```
     （仅删此循环，**该删除本身不构成红证据**；`.pdk--four .pdk__my-play`/`.pdk--four .pdk__action-bar` 空断言与其余保留，Task 2 再整块重写。）
2. 跑红：`corepack pnpm -C apps/client test -- --run test/card-hand-interaction.test.ts test/play-area-size.test.ts test/pdk-board.test.ts`（红证据来自 `card-hand-interaction` 的 `ftl-card-play4-w/h` token 用例与 `Card.vue .card--play4` 源码用例）。
3. 实现：
   - `uni.scss`：四档注释；新增（**暂保留 `$ftl-card-overlap-four: 60px`，Task 2 删除**）：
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
   - `Card.vue`：`size?: "normal" | "mid" | "small" | "play4"`；注释四档 + 源图 160×208；恢复：
     ```scss
     /** 跑得快 4 人共用出牌档（74×96；四家出牌统一使用，2026-12-27）。 */
     .card--play4 {
       flex-basis: $ftl-card-play4-w;
       width: $ftl-card-play4-w;
       height: $ftl-card-play4-h;
       font-size: $ftl-font-card-small;
       box-shadow: $ftl-shadow-card-sm;
     }
     ```
     与 `.card--small .card__center, .card--play4 .card__center { font-size: $ftl-font-card-small; }`。
   - `Hand.vue`：`size?: 'normal' | 'mid' | 'small' | 'play4'`，注释四档（默认仍 `mid` 不变）。
   - `PlayArea.vue`：`size?: "mid" | "small" | "play4"`，注释「跑得快 4 人局四家出牌统一使用 `play4`（74×96）」。
4. 跑绿：
   `corepack pnpm -C apps/client test -- --run test/card-hand-interaction.test.ts test/play-area-size.test.ts test/pdk-board.test.ts test/ui-tokens.test.ts`
   以及类型检查 `corepack pnpm -C apps/client run lint`（钉住 Card/Hand/PlayArea 的 `size` 类型联合包含 `play4`）。
5. 提交：`feat(client): 恢复跑得快 4 人 play4 牌档并放大至 74×96`

---

## Task 2：PdkBoard 恢复旧 4 人环绕布局

**Files**
- `apps/client/src/components/table/pdk/PdkBoard.vue`
- `apps/client/src/uni.scss`（删除 `$ftl-card-overlap-four: 60px` 及其注释）
- `apps/client/test/pdk-board.test.ts`

**TDD 步骤 1：改测试（先红）**
- 4 人结构（约 357-405 行）：
  - `.pdk__four-top .pdk__seat` 恰 1 个且为 `.pdk__seat--top`；
  - `.pdk__four-body > *` 恰 3 个，**按顺序**为 `.pdk__four-side--left`、`.pdk__four-stage`、`.pdk__four-side--right`（用 `wrapper.findAll('.pdk__four-body > *').map(w => w.classes())` 断言顺序）；
  - 删除 `wrapper.findAll('.pdk__four-top .pdk__seat')).toHaveLength(3)`；保留左右座名字/`--right`/`seat--right` 断言；
  - `.pdk__four-stage > .pdk__four-slot` 恰 3 个。
- 4 人出牌（约 452-515 行）：
  - 三槽 `card--mid` → `card--play4`；断言三槽无 `card--mid` / `card--small`；
  - `mineOnly` / `ended`：`.pdk__my-play .card--play4` 存在、`.card--mid` 不存在。
- 2 人 `mineOnly`（约 248-260 行）补：`expect(mineOnly.find('.pdk__my-play .card--mid').exists()).toBe(true)` 与 `.card--play4` 为 false。
- 源码级测试：**整体重写该 `it` 块（从起止行完整替换，当前 HEAD 约 593-703 行；不截断 `norm`/`cssBlock` 定义与 624-626 行自检）**：
  - 开头取 `const rawUni = uni!.content;`（与现有 `rawBoard = board!.content` 并列）；删除旧绑定 `midW`/`midH`/`overlapFour`，保留 `const actionH = token('ftl-size-action-bar-h'); expect(actionH).toBe(140);` 作为 2/3 人回归；新增 `play4W = token('ftl-card-play4-w')`、`play4H = token('ftl-card-play4-h')`、`overlapPlay4 = token('ftl-card-overlap-play4')`、`actionFour = token('ftl-size-action-bar-h-four')`、`barH`、`topH`；
  - 预算：
    ```ts
    expect(play4W).toBe(74);
    expect(play4H).toBe(96);
    expect(overlapPlay4).toBe(50);
    expect(actionFour).toBe(100);
    const cols = 2;
    const sideCol = 292;
    const columnGap = 8;
    const innerW = 1334 - 2 * 8 - 2 * 12;
    const stageW = innerW - 2 * sideCol - 2 * columnGap;
    const slotW = (stageW - columnGap) / cols;
    const twelveCards = play4W + 11 * (play4W - overlapPlay4);
    expect(slotW).toBe(343);
    expect(twelveCards).toBeLessThanOrEqual(slotW);
    expect(twelveCards).toBe(338);
    const pdkH = 750 - 2 * 8;
    const contentH = pdkH - 2 * 4;
    const fourH = contentH - barH - actionFour - 256 - 3 * 4;
    const bodyH = fourH - topH - 4;
    const stageH = 2 + play4H * 2 + 4;
    expect(fourH).toBe(294);
    expect(bodyH).toBe(198);
    expect(stageH).toBe(198);
    expect(stageH).toBeLessThanOrEqual(bodyH);
    ```
  - 逐块正向断言（全部用 `norm()` 空白宽容）：
    - `.pdk__four-top`：含 `justify-content: center`、`height: $ftl-size-clock-h`；不含 `position: relative`、`space-between`；
    - `.pdk__four-seat-wrap`：不要只靠子串 `cssBlock`（当前实现 `indexOf('.pdk__four-seat-wrap {')` 会误匹配嵌套 `.pdk__four-top .pdk__four-seat-wrap {`）；用：
      ```ts
      expect(boardCode).not.toMatch(/\.pdk__four-top\s+\.pdk__four-seat-wrap/);
      expect(norm(boardCode)).toMatch(/\.pdk__four-seat-wrap\s*\{[^}]*position:\s*relative/);
      expect(norm(boardCode)).not.toMatch(/\.pdk__four-seat-wrap\s*\{[^}]*position:\s*absolute/);
      ```
    - `.pdk__four-side`：含 `height: $ftl-size-clock-h`、`align-items: center`；`.pdk__four-side--right` 含 `justify-content: flex-end`；
    - `.pdk__four-body`：含 `display: grid`、`grid-template-columns: 292px minmax(0, 1fr) 292px`、`column-gap: $ftl-space-4`、`align-items: start`；不含 `display: flex`、`justify-content: center`；
    - `.pdk__four-stage`：含 `grid-template-columns: 1fr 1fr`、`grid-template-rows: auto auto`、`align-content: start`、`padding-top: 2px`、`row-gap: $ftl-space-2`、`column-gap: $ftl-space-4`；不含 `1fr 1fr 1fr`；
    - 槽位：
      ```ts
      expect(norm(cssBlock(boardCode, '.pdk__four-slot--top'))).toContain('grid-column: 1 / 3');
      expect(cssBlock(boardCode, '.pdk__four-slot--top')).toMatch(/grid-row:\s*1/);
      expect(cssBlock(boardCode, '.pdk__four-slot--left')).toMatch(/grid-column:\s*1/);
      expect(cssBlock(boardCode, '.pdk__four-slot--left')).toMatch(/grid-row:\s*2/);
      expect(cssBlock(boardCode, '.pdk__four-slot--right')).toMatch(/grid-column:\s*2/);
      expect(cssBlock(boardCode, '.pdk__four-slot--right')).toMatch(/grid-row:\s*2/);
      expect(boardCode).not.toMatch(/grid-row:\s*3/);
      expect(boardCode).not.toMatch(/grid-column:\s*3/);
      ```
    - `.pdk__four .pdk__four-seat` 含 `margin-bottom: 0`；
    - `.pdk__four-slot` 含 `min-height: $ftl-card-play4-h;`；
    - 槽叠放与自家出牌（统一 `norm()` 空白宽容）：
      ```ts
      expect(norm(cssBlock(boardCode, '.pdk__four-slot .pdk__played-slot :deep(.hand)'))).toContain('padding-left: $ftl-card-overlap-play4;');
      expect(norm(cssBlock(boardCode, '.pdk__four-slot .pdk__played-slot :deep(.hand .card)'))).toContain('margin-left: -$ftl-card-overlap-play4;');
      expect(norm(cssBlock(boardCode, '.pdk--four .pdk__my-play :deep(.card + .card)'))).toContain('margin-left: -$ftl-card-overlap-play4;');
      expect(norm(cssBlock(boardCode, '.pdk--four .pdk__action-bar'))).toContain('height: $ftl-size-action-bar-h-four;');
      ```
    - 负向清理（raw 文本，精确词）：
      ```ts
      expect(rawUni).not.toContain('ftl-card-overlap-four');
      expect(rawBoard).not.toContain('ftl-card-overlap-four');
      expect(uniCode).not.toContain('ftl-card-overlap-four');
      expect(boardCode).not.toContain('ftl-card-overlap-four');
      ```
      （`rawUni` 由 `uni!.content` 取原始文本；`rawBoard` 已存在；注释一并清理后亦通过）；
    - 正向落盘新 token：`expect(uniCode).toContain('$ftl-card-play4-w: 74px;')`、`$ftl-card-play4-h: 96px;`、`$ftl-card-overlap-play4: 50px;`、`$ftl-size-action-bar-h-four: 100px;`；
    - 保留 `.pdk__level` 四条、`boardCode` 不含 `pdk__four-center`、`rawBoard` 不含「最小列宽 351」、`seatCode` trustee 断言；
    - 删除：`token('ftl-card-overlap-four')`、body flex / no grid 断言、stage `1fr 1fr 1fr` / no grid-template-rows / no align-content / no padding-top 断言、全文件 `not.toMatch(/\bgrid-row\s*:/)`、`.pdk--four` 两规则空断言、全仓 play4 零命中循环（Task 1 已删）。
  - 保留全部 `5c28b34` 底分去重断言与金币场余额断言。
- 跑红：`corepack pnpm -C apps/client test -- --run test/pdk-board.test.ts`。

**TDD 步骤 2：实现 `PdkBoard.vue`（参考 `807a487`，按下方数字更新）**
- 脚本：恢复
  ```ts
  /** 我的出牌牌面档：4 人局与三家对手统一 play4；2/3 人沿用 mid。 */
  const myPlaySize = computed(() => (playerCount.value === 4 ? "play4" : "mid"));
  ```
- 模板 4 人段：
  ```html
  <!-- 4 人局：紧凑环绕（顶部对家 + 左右侧座 + 中央共享出牌区） -->
  <view v-if="playerCount === 4" class="pdk__four">
    <view class="pdk__four-top">
      <view class="pdk__four-seat-wrap">
        <Seat v-bind="seatProps(topSeat ?? 0)" layout="compact" class="pdk__seat pdk__seat--top pdk__four-seat" />
        <view class="pdk__four-timer pdk__four-timer--top">
          <TurnTimer v-bind="timerProps(topSeat ?? 0)" />
        </view>
      </view>
    </view>
    <view class="pdk__four-body">
      <view class="pdk__four-side pdk__four-side--left">
        <view class="pdk__four-side-seat">
          <Seat v-bind="seatProps(seats[0] ?? 0)" layout="compact" class="pdk__seat pdk__four-seat" />
          <view class="pdk__four-timer pdk__four-timer--left"><TurnTimer v-bind="timerProps(seats[0] ?? 0)" /></view>
        </view>
      </view>
      <view class="pdk__four-stage">
        <view class="pdk__four-slot pdk__four-slot--top">
          <PlayArea v-if="topAction && topAction.cards" class="pdk__played-slot" :cards="topAction.cards" size="play4" />
          <text v-else-if="topAction && topAction.cards === null" class="pdk__play-pass anim-toast-in">不出</text>
        </view>
        <view class="pdk__four-slot pdk__four-slot--left">
          <PlayArea v-if="leftAction && leftAction.cards" class="pdk__played-slot" :cards="leftAction.cards" size="play4" />
          <text v-else-if="leftAction && leftAction.cards === null" class="pdk__play-pass anim-toast-in">不出</text>
        </view>
        <view class="pdk__four-slot pdk__four-slot--right">
          <PlayArea v-if="rightAction && rightAction.cards" class="pdk__played-slot" :cards="rightAction.cards" size="play4" />
          <text v-else-if="rightAction && rightAction.cards === null" class="pdk__play-pass anim-toast-in">不出</text>
        </view>
      </view>
      <view class="pdk__four-side pdk__four-side--right">
        <view class="pdk__four-side-seat">
          <Seat v-bind="seatProps(seats[1] ?? 0)" layout="compact" :mirror="true" class="pdk__seat pdk__seat--right pdk__four-seat" />
          <view class="pdk__four-timer pdk__four-timer--right"><TurnTimer v-bind="timerProps(seats[1] ?? 0)" /></view>
        </view>
      </view>
    </view>
  </view>
  ```
  - 自家 `isEnded` 与 `isPlaying` 两处 `PlayArea` 恢复 `:size="myPlaySize"`。
  - 保持 `5c28b34` 改动：`seatProps` `baseScore: 0`；2/3 人中央无 `.pdk__two-center-base` / `.pdk__scene-base`；自家 Seat 不传 `base-score`；顶部保留对应注释。
- 样式 4 人段恢复到 807a487 形态并更新注释/数字：
  ```scss
  /* —— 4 人中段（2026-12-14 紧凑环绕：顶部对家 + 左右侧座 + 中央共享出牌区） —— */
  .pdk__four { display: flex; flex-direction: column; gap: $ftl-space-2; flex: 1 1 0; min-height: 0; }
  /** 顶行固定 92（$ftl-size-clock-h），吸收 compact 托管/金币行高差并容纳顶座钟。 */
  .pdk__four-top { display: flex; justify-content: center; align-items: center; height: $ftl-size-clock-h; flex: 0 0 auto; }
  .pdk__four-seat-wrap { position: relative; display: flex; align-items: center; }
  .pdk__four-body { flex: 1 1 0; min-height: 0; display: grid; grid-template-columns: 292px minmax(0, 1fr) 292px; column-gap: $ftl-space-4; align-items: start; }
  .pdk__four-side { height: $ftl-size-clock-h; display: flex; align-items: center; }
  .pdk__four-side--right { justify-content: flex-end; }
  .pdk__four-side-seat { position: relative; display: flex; align-items: center; }
  .pdk__four .pdk__four-seat { align-self: center; margin-bottom: 0; }
  .pdk__four-timer { position: absolute; z-index: 2; }
  .pdk__four-timer--top, .pdk__four-timer--left { left: 100%; top: 50%; transform: translateY(-50%); margin-left: $ftl-space-4; }
  .pdk__four-timer--right { right: 100%; top: 50%; transform: translateY(-50%); margin-right: $ftl-space-4; }
  .pdk__four-stage { min-width: 0; display: grid; grid-template-columns: 1fr 1fr; grid-template-rows: auto auto; align-items: center; justify-items: center; align-content: start; padding-top: 2px; row-gap: $ftl-space-2; column-gap: $ftl-space-4; }
  .pdk__four-slot { display: flex; align-items: center; justify-content: center; width: 100%; min-height: $ftl-card-play4-h; }
  .pdk__four-slot--top { grid-column: 1 / 3; grid-row: 1; }
  .pdk__four-slot--left { grid-column: 1; grid-row: 2; }
  .pdk__four-slot--right { grid-column: 2; grid-row: 2; }
  .pdk__four-slot .pdk__played-slot { flex: 0 1 100%; max-width: 100%; min-width: 0; }
  .pdk__four-slot .pdk__played-slot :deep(.table__played) { width: 100%; max-width: 100%; }
  /** 4 人最多 12 张：play4 74×96 + overlap-play4 50 叠放（pitch 24）⇒ 12 张宽 338 ≤ 单列 343，强制单行。
   *  ⚠️ 必须保持 `.hand .card` 统一负 margin + `padding-left` 形态（首张也负 margin、靠 padding 抵消）；
   *     改成 `.card + .card` 会多出 50px 首张偏移导致越界。 */
  .pdk__four-slot .pdk__played-slot :deep(.hand) { box-sizing: border-box; width: 100%; flex-wrap: nowrap; justify-content: center; column-gap: 0; row-gap: 0; padding-left: $ftl-card-overlap-play4; }
  .pdk__four-slot .pdk__played-slot :deep(.hand .card) { margin-left: -$ftl-card-overlap-play4; }
  ```
  - 自家出牌覆盖恢复：
    ```scss
    /** 4 人自家出牌与对手槽同用 play4：必须覆盖 PlayArea 的 mid overlap（56），改走 play4 overlap（50）。 */
    .pdk--four .pdk__my-play :deep(.card + .card) { margin-left: -$ftl-card-overlap-play4; }
    ```
  - 动作栏：恢复
    ```scss
    /** 4 人动作栏专用高度：容纳 play4 96 / 时钟 92 / 按钮 60，并把纵向空间还给 4 人舞台。 */
    .pdk--four .pdk__action-bar { height: $ftl-size-action-bar-h-four; }
    ```
  - 动作栏注释更新纵向账：`.pdk` 734−padding 8=726；固定 bar 64 + action 100 + me 256 + 3 gap 12 = 432 ⇒ `.pdk__four` 294；顶座行 92 + gap 4 + 舞台 198 = 294（零余量；stage 2+96×2+4=198）。
- `uni.scss`：删除 `$ftl-card-overlap-four: 60px` 及其注释块。
- 跑绿：`corepack pnpm -C apps/client test -- --run test/pdk-board.test.ts test/card-hand-interaction.test.ts test/play-area-size.test.ts test/board-full-bleed.test.ts test/ui-tokens.test.ts test/table-bid-ui.test.ts test/seat-layout.test.ts` 以及 `corepack pnpm -C apps/client run lint`。
- 提交：`feat(client): 跑得快 4 人恢复旧环绕布局并放大 play4 至 74×96`

---

## Task 3：e2e 4 人几何恢复与收尾

**Files**
- `scripts/browser-e2e.mjs`
- `apps/client/src/components/table/pdk/PdkBoard.vue`（仅注释/plan 勾选若需）
- `docs/superpowers/plans/2026-12-27-pdk4-restore-legacy-layout-play4-plus.md`（勾选状态）

**步骤**
1. 按**两段**替换（行号基于当前 HEAD，应用前先 `nl -ba` 复核；旧实现取 `git show 807a487:scripts/browser-e2e.mjs`）：
   - **等待块**（当前约 1185-1191 行，`if (playerCount === 4)` 内）：用旧 1185-1191 行替换——`waitForSelectorCount(cdp, '.pdk__four .pdk__seat', 3)`、`waitForSelector(cdp, '.pdk__four-stage')`、`waitForSelector(cdp, '.pdk__four-slot--top')`、`waitForSelectorCount(cdp, '.pdk__four .seat--compact', 3)`。**不动** 2 人等待块（约 1178-1184）与 `opponentSeats` 计数（约 1192-1197）。
   - **geometry/断言块**（当前约 1198-1317 行，含 try/finally）：用旧 1198-1299 行的 `geometry` 查询 + 3 条 `check`（「顶部对家在左右座上方」「紧凑环绕几何」「牌桌铺满画布」）替换，保留当前 `finally { Emulation.clearDeviceMetricsOverride }` 形态。
     - 查询字段：`top` `.pdk__seat--top`、`left` `.pdk__seat:not(.pdk__seat--top):not(.pdk__seat--right)`、`right` `.pdk__seat--right`、`stage`、`canvas`、`bar`、`topSlot`、`topTimer = .pdk__four-timer--top .turn-timer`、`board`、`compactCount`；**删除** `leftSlot/rightSlot/timers` 查询与「三座同一行」「三列出牌舞台」两条 `check`；
     - 断言 2 末尾条件恢复为 `(!geometry.topTimer || geometry.topTimer.bottom <= geometry.topSlot.top + 1)`（仅顶座时钟，不泛化到全部 timers）；
     - 追加「对家出牌槽跨两列居中」`check`，带 `geometry !== null &&` 守卫：
       ```js
       check(
         'S6.4(4p)：对家出牌槽跨两列并居中',
         geometry !== null &&
           Math.abs((geometry.topSlot.left + geometry.topSlot.right) / 2 - stageCenter) <= 1 &&
           geometry.topSlot.width >= geometry.stage.width - 1,
         JSON.stringify({ ...geometry, currentPlayer: state.pdkCurrentPlayer }),
       );
       ```
   - 不改 2/3 人段、不改 16:9 视口强制逻辑。
2. 语法校验：至少确认 `node --check scripts/browser-e2e.mjs` 或等价 ESM 语法检查通过；真栈 `node scripts/browser-e2e.mjs --scenario pdk4` 有环境时跑，否则如实记录未执行。
3. 更新计划「计划审查记录 / 状态」与 spec 状态（不引入复选框），提交：`test(e2e): 跑得快 4 人几何断言恢复旧环绕布局`（只暂存本任务文件；工作区并行改动不纳入）。

---

## Task 4：代码审查与全量验证

1. 独立 reviewer 审 `03c0bc5..HEAD`（含 Task1-3 diff），对照 spec/plan；Critical/Important 必改，修完补测试。
2. 全量验证：
   - `corepack pnpm -C apps/client test`
   - `corepack pnpm -C apps/client run lint`
   - `corepack pnpm -C apps/client run build:h5`
   - 记录既有无关失败（如 `app-endpoint.test.ts`）；不得用「测试通过」代替真浏览器验证；真栈 e2e 能跑则跑。
3. 工作区干净；更新计划状态；提交审查修复与文档。

## 回归命令与预期

| 命令 | 预期 |
|---|---|
| `corepack pnpm -C apps/client test -- --run test/pdk-board.test.ts test/card-hand-interaction.test.ts test/play-area-size.test.ts test/seat-layout.test.ts test/asset-budget.test.ts test/board-full-bleed.test.ts test/ui-tokens.test.ts test/table-bid-ui.test.ts` | 全绿 |
| `corepack pnpm -C apps/client test` | 除既有无关失败外全绿（如实记录） |
| `corepack pnpm -C apps/client run lint` | 通过 |
| `corepack pnpm -C apps/client run build:h5` | 通过 |
| `node scripts/browser-e2e.mjs --scenario pdk4` | 真栈可用时通过；否则记录未执行 |

## 计划审查记录

**独立计划对抗审查（2026-12-27，子代理）**：结论「需修订」，阻断 0 / 高 3 / 低 4；处置：
- **H1（高，已修）**：Task 3 改为按两段替换（等待块当前约 1185-1191；geometry/断言块当前约 1198-1317，保留 `opponentSeats` 1192-1197 与 `finally`），不再用跨段行号范围；新增 `topSlot` 断言带 `geometry !== null &&` 守卫。
- **H2（高，已修）**：Task 1 注明 `play-area-size` 运行时用例与 pdk-board 循环删除不是红证据；红证据为 `card-hand-interaction` 的 token/Card 源码用例；Task 1 跑绿门槛加入 `run lint`。
- **H3（高，已修）**：Task 2 明确整体重写完整 `it` 块（约 593-703，保留 `norm`/`cssBlock` 定义与自检），显式定义 `rawUni`、删除旧绑定 `midW/midH/overlapFour`、保留 `actionH === 140`；Task 2 跑绿门槛加入 `run lint`。
- **L1（低，已修）**：负向清理改为 rawUni + rawBoard 精确词 `ftl-card-overlap-four`；保留清单补 `pdk__four-center` 与 `actionH === 140`。
- **L2（低，已修）**：`.pdk__four-seat-wrap` 改用行首/独立选择器正则断言并兼容 `norm()`；叠放/自家出牌断言统一 `norm()`；补充 `not.toMatch(/\.pdk__four-top\s+\.pdk__four-seat-wrap/)`。
- **L3（低，已修）**：Global Constraints 改为「不新增裸 hex 与 `1px`」；明确旧布局恢复的 `292px`/`2px` 既有字面量允许。
- **L4（低，已修）**：计划审查期间存在并行会话改动（麻将文档/测试），提交与验证只暂存/声明本任务文件；计划在开工前先提交；Task 3 改为更新「计划审查记录/状态」而非不存在的勾选。工作区并行改动不在本次范围，最终报告如实说明。

