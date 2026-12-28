# 跑得快 2 人局 · 对手正上方布局设计 spec

> 日期：2026-12-14。分支：`feature/pdk-two-player-top-layout`。
> 范围：**纯客户端牌桌布局**（`PdkBoard` + `Seat` 可选布局档），2 人局专用；3/4 人局零改动。
> 依据：用户确认的 v3 样式图（`.superpowers/brainstorm/541-1797256078/content/two-player-layout-v3.html`）
> 与参考图（对手居中置顶、出牌贴头像下方、底部手牌通栏）。

## 1. 背景与现状

- `PdkBoard` 当前 2 人布局把唯一对手放在 `.pdk__mid` 左侧（`seats = [(me+1)%2]`），
  与 3 人局共用左列结构；用户认为对手位置应在**正上方居中**，且参考图样式（对面大头像 +
  出牌在头像下方）比复用的 4 人顶部行（头像 + 出牌横向并排）更美观。
- 4 人局的 `.pdk__top` 是“头像在左、出牌列在右”的横向行；2 人局不复用它。
- 最终采用 v3：对手座位（头像 + 昵称/资产 + 剩余张数 + 倒计时）居中置顶，
  对手出牌紧贴其正下方，手牌/动作栏/底栏保持现状。

## 2. 范围

**做**：
- `Seat.vue` 新增可选 `layout?: "default" | "horizontal"`（默认 `default`，既有行为/样式零变化）；
  `horizontal` 仅用于 2 人局顶部对手：头像在左、昵称/资产/托管在右、剩余牌数徽章在右。
- `PdkBoard` 2 人局专用结构 `.pdk__two-opp` / `.pdk__two-play` / `.pdk__two-center`：
  对手座位居中置顶，对手最近一手牌（或「不出」）居中显示在其正下方，
  桌面中段保留弱化的场次名/底分提示。
- 2 人局座位映射改为顶部唯一对手；左/右列不再渲染。
- 更新 `pdk-board.test.ts` 的 2 人布局断言，补 2 人对手出牌/过牌/倒计时/mySeat 变体与 3/4 人回归；
  `browser-e2e.mjs` 的 pdk2 场景补几何断言（对手组水平居中、出牌区在下方、不越手牌区）。

**不做**：
- 不改 3 人 / 4 人布局与类名（`.pdk__top`、`.pdk__seat--top`、`.pdk__mid--four`、`.pdk__center` 保持）。
- 不改 `Seat.vue` 默认档渲染结构；不改 `TurnTimer.vue` / `PlayArea.vue` 接口。
- 不改协议、服务端、配置、admin、结算/记录、音效。
- 不新增定时器 / 动画（沿用既有 `anim-toast-in`、`anim-urgent-pulse`）。

## 3. 方案对比

| 方案 | 说明 | 取舍 |
|---|---|---|
| A（否决）复用 4 人 `.pdk__top` 横向行 | 最小改动，`topSeat` 支持 2 人 | 用户明确否决：4 人顶部行与左座拥挤、不美观 |
| B（否决）CSS 把 `.pdk__mid` 左列改到顶部 | 不动模板 | 与 3 人共享 DOM 结构，居中/宽度/出牌跟随难做，易伤 3 人 |
| C1（否决）只用 `PdkBoard :deep()` 覆盖 `Seat` 内部结构 | 不改 `Seat.vue` | `Seat` 的 `.seat__column > .seat__id + 资产` DOM 无法可靠形成“头像右侧上下两行”；同权重 scoped 覆盖依赖构建顺序 |
| C2（采用）`Seat` 新增 `layout="horizontal"` + `PdkBoard` 2 人专属顶部块 | 复用 `Seat`/`PlayArea`/`TurnTimer` 真源，结构由 `Seat` 自己保证 | 改动面多一个可选 prop，但默认分支零变化、样式可控可测 |

## 4. 决策表

| # | 决策 | 依据/后果 |
|---|---|---|
| D1 | 2 人唯一对手 `twoSeat = me === null ? 1 : (me + 1) % 2` | 与既有 2 人映射一致；无名片视角取 1 |
| D2 | `seats` 在 2 人局返回 `[]`；2 人分支与 3/4 分支用 `v-if / v-else` 隔离，`v-else` 内左侧 Seat 与左侧 `.pdk__play-col` 同在 `v-if="seats.length > 0"` 下 | 杜绝 2 人局残留左座/左列/幽灵座位；3/4 人逻辑不变 |
| D3 | 2 人新增结构：`.pdk__two-opp`（`Seat layout="horizontal"` + 绝对定位的 `TurnTimer` 槽）与 `.pdk__two-play`（`PlayArea` 或「不出」），同处 `.pdk__mid--two` 纵向列 | 顶部只占 110px，不挤压中段（中段 270px 可容纳 110+6+117=233px） |
| D4 | `Seat.vue` 新增 `layout?: "default" | "horizontal"`（默认 `default`）。仅 `size="opponent" && layout="horizontal"` 走 `.seat__hero`：头像槽 + 右侧 `.seat__hero-meta`（昵称胶囊、托管徽标、资产/底分）+ 右侧数字牌 | 复用头像/昵称/余额/托管/剩牌真源；默认档 DOM/CSS 零改动；不依赖 `:deep()` 覆盖内部类 |
| D5 | 水平档昵称做成深色玻璃胶囊（白字、pill、`max-width` 省略号），资产/底分在昵称下方左对齐；昵称前不加圆点；数字牌沿用 `Seat` 自带 `count-tile` | 对齐 v3 参考图的主要结构；复用既有组件视觉 |
| D6 | `TurnTimer` 放在 `.pdk__two-opp` 右侧绝对定位槽（`left:100%`），不参与居中布局；水平档 `.seat__hero-meta` 设 `min-width`（容纳托管徽标） | 钟显隐/托管徽标切换都不改变顶块宽度，整组不左右跳动 |
| D7 | 对手最近一手：`twoAction = actionOf(twoSeat)`；有牌渲染 `PlayArea`（居中换行扇），`cards === null` 渲染「不出」胶囊；无动作保留 `min-height: $ftl-card-mid-h` 占位 | 与 3/4 人出牌/过牌语义一致；占位防布局跳动 |
| D8 | 2 人 `.pdk__mid` 改纵向列（`pdk__mid--two`）：只放 `.pdk__two-opp` → `.pdk__two-play`（无 `.pdk__center`）；不给中段加 `position: relative` | 设计画布 1334×750 下中段可用 270px；顶块 110 + gap 6 + 出牌 117 = 233px，余 37px |
| D9 | 2 人桌面弱提示 `.pdk__two-center` 是 **`.pdk` 的直接子节点**（与 `.pdk__mid`、`.pdk__phase-overlay` 同级，不在 `.pdk__mid` 内），`position: absolute; top: 44%; left: 50%; transform: translate(-50%, -50%)`，只读 `levelName` + `sceneBase`；2 人不渲染阶段遮罩（`v-if="!settlementRevealed && playerCount !== 2"`） | 定位基准是 `.pdk` 高 750：`top: 44%` ≈ y 330（文本高约 31，覆盖 y≈314–346），位于出牌区底（y≈305）与动作栏可视内容顶（y≥357）之间；若放进中段会以 270px 为基准（y≈193）压住出牌区，故必须钉死在 `.pdk` 直接子节点 |
| D10 | 2 人出牌槽套用现有出牌列手法：`.pdk__two-play .pdk__played-slot :deep(.hand)` / `:deep(.hand .card)`，并补 `.pdk__played-slot` / `.table__played` 宽度约束 | 选择器权重与现有 3/4 人一致，压过 `PlayArea` scoped 样式；居中换行叠放 |
| D11 | 不改 `browser-e2e.mjs` 的 pdk2 既有座位数断言；在 pdk2 场景新增 geometry 断言（`.pdk__two-opp` 水平居中、`.pdk__two-play` 在对手组下方、对手组底不越过手牌区顶） | 纯布局改动需真浏览器几何保护；不新增场景 |
| D12 | 水平档活跃态头像环用金色光晕（`$ftl-color-gold-light` 令牌），不改 `Seat` 默认档蓝色活跃环 | 贴近 v3 样式图，仅 2 人顶座生效 |
| D13 | 覆盖 `Seat` 后显式重置 `.pdk__seat` 默认的 `align-self: flex-end; margin-bottom: $ftl-mid-seat-bottom-gap;`（在 `.pdk__two-opp .pdk__two-seat` 上） | 防止 2 人顶块被继承的 6px 底边距/底对齐挤出中段 |

## 5. 实现设计

### 5.1 `apps/client/src/components/Seat.vue`

- `defineProps` 增加 `layout?: "default" | "horizontal"`，默认 `"default"`。
- 模板在 `size === 'opponent'` 分支内：
  - `layout === 'default'`：现有 `.seat__stack` 原样（零变化）。
  - `layout === 'horizontal'`：新增 `.seat__hero`：
    ```html
    <view class="seat__hero">
      <view class="seat__avatar-slot">
        <view class="seat__avatar">
          <text class="seat__avatar-initial">{{ initial }}</text>
          <image class="seat__avatar-img" :src="avatarSrc" mode="aspectFill" />
        </view>
        <view class="seat__avatar-ring" />
        <view v-if="isLandlord" class="seat__badge" />
      </view>
      <view class="seat__hero-meta">
        <view class="seat__name"><text>{{ name }}</text></view>
        <text v-if="trustee" class="seat__trustee">托管中</text>
        <view v-if="balance !== null" class="seat__coin">
          <view class="seat__coin-icon" />
          <text class="seat__coin-value">{{ balanceText }}</text>
        </view>
        <view v-else-if="baseScore > 0" class="seat__score">
          <view class="seat__score-icon">分</view>
          <text class="seat__score-value">底分 {{ baseScore }}</text>
        </view>
      </view>
      <view class="seat__count-tile" :class="{ 'seat__count-tile--warn': tileWarn }">
        <text class="seat__count-tile-num">{{ cardCount }}</text>
      </view>
    </view>
    ```
- 根节点 class 增加 `seat--horizontal`（仅 `layout === "horizontal"` 时；配合 `seat--opponent`）。
- 样式（scoped，追加在文件末尾；覆盖旧 `.seat--opponent *` 规则时统一用
  `.seat--opponent.seat--horizontal .seat__*` 提高权重到 (0,3,0)）：
  - `.seat--opponent.seat--horizontal .seat__hero { display: flex; align-items: center; gap: $ftl-space-5; }`
  - `.seat--opponent.seat--horizontal .seat__hero-meta { display: flex; flex-direction: column; align-items: flex-start; gap: $ftl-space-2; min-width: 150px; max-width: 240px; }`
  - `.seat--opponent.seat--horizontal .seat__name { display: block; width: auto; max-width: 100%; min-width: 0; overflow: hidden; text-overflow: ellipsis; text-align: left; padding: 2px $ftl-space-5; border-radius: $ftl-radius-pill; background: rgba($ftl-color-night-deep, 0.55); color: $ftl-color-on-primary; line-height: 1.1; }`
  - `.seat--opponent.seat--horizontal .seat__trustee { line-height: 1.2; }`
  - `.seat--opponent.seat--horizontal .seat__coin, .seat--opponent.seat--horizontal .seat__score { width: auto; padding: 0; background: transparent; justify-content: flex-start; line-height: 1.1; }`
  - `.seat--opponent.seat--horizontal .seat__count-tile { margin-top: 0; align-self: center; }`
  - `.seat--opponent.seat--horizontal.seat--active .seat__avatar { box-shadow: 0 0 0 $ftl-space-2 rgba($ftl-color-gold-light, 0.45); }`
  - 显式无单位行高把 meta 列压到 ≤104px（昵称 28.6 + padding 4 + gap 4 + 托管 26.4 + gap 4 + 资产 28.6），顶块恒 110px；托管徽标在 meta 列中自然占一行，`min-width: 150px` 保证显隐不改变列宽。

### 5.2 `apps/client/src/components/table/pdk/PdkBoard.vue`

计算属性：

```ts
/** 2 人唯一对手（顶部居中）；3/4 人恒 null。 */
const twoSeat = computed<number | null>(() => {
  if (playerCount.value !== 2) return null;
  const me = props.mySeat;
  return me === null ? 1 : (me + 1) % 2;
});

const seats = computed<readonly number[]>(() => {
  const me = props.mySeat;
  if (playerCount.value === 2) return [];
  if (me === null) {
    if (playerCount.value === 4) return [3, 1];
    return [0, 1];
  }
  if (playerCount.value === 4) return [(me + 3) % 4, (me + 1) % 4];
  return [(me + 2) % 3, (me + 1) % 3];
});
```

- `leftAction = computed(() => (seats.value.length > 0 ? actionOf(seats.value[0]!) : null))`。
- 新增 `twoAction = computed(() => (twoSeat.value === null ? null : actionOf(twoSeat.value)))`。
- `topSeat` 保持仅 4 人。
- `seatProps(seat)` 增加 `layout` 仅由调用方传：在 2 人 `<Seat ... :layout="'horizontal'" />`；
  或在 template 上 `:layout="'horizontal'"` 覆盖（`Seat` 有 prop）。用 `v-bind="seatProps(twoSeat ?? 0)" :layout="'horizontal'"`。
  `seatProps` 返回值不变（3/4 人仍默认 layout）。

模板：

```html
<view
  class="pdk"
  :class="{ 'pdk--four': playerCount === 4, 'pdk--two': playerCount === 2 }"
>
```

阶段遮罩与 2 人弱提示都放在 `.pdk` 内、与 `.pdk__mid` 同级（`waitingForDeal` 的 `v-else` 内）：

```html
<view v-if="!settlementRevealed && playerCount !== 2" class="pdk__phase-overlay">
  ...
</view>
<view v-if="!settlementRevealed && playerCount === 2" class="pdk__two-center">
  <text v-if="levelName" class="pdk__two-center-name">{{ levelName }}</text>
  <text v-if="sceneBase !== null" class="pdk__two-center-base">底分 {{ sceneBase }}</text>
</view>
```

`.pdk__mid`：

```html
<view
  class="pdk__mid"
  :class="{ 'pdk__mid--two': playerCount === 2, 'pdk__mid--four': playerCount === 4 }"
>
  <template v-if="playerCount === 2">
    <view class="pdk__two-opp">
      <Seat
        v-bind="seatProps(twoSeat ?? 0)"
        :layout="'horizontal'"
        class="pdk__seat pdk__two-seat"
      />
      <view class="pdk__two-timer">
        <TurnTimer v-bind="timerProps(twoSeat ?? 0)" />
      </view>
    </view>
    <view class="pdk__two-play">
      <PlayArea
        v-if="twoAction && twoAction.cards"
        class="pdk__played-slot pdk__played-slot--two"
        :cards="twoAction.cards"
      />
      <text v-else-if="twoAction && twoAction.cards === null" class="pdk__play-pass anim-toast-in">不出</text>
    </view>
  </template>
  <template v-else>
    <template v-if="seats.length > 0">
      <!-- 现有左侧 Seat + 左出牌列（含 TurnTimer/PlayArea/不出） -->
    </template>
    <view class="pdk__center">...</view>
    <!-- 现有右侧 play-col + Seat（seats.length > 1） -->
  </template>
</view>
```

样式要点：

- `.pdk__mid--two { flex-direction: column; align-items: center; justify-content: flex-start; gap: $ftl-space-3; }`
  删除旧 `.pdk__mid--two .pdk__play-col/.pdk__center` 规则；不加 `position: relative`。
- `.pdk__two-opp { position: relative; display: flex; align-items: center; justify-content: center; }`
- `.pdk__two-opp .pdk__two-seat { align-self: center; margin-bottom: 0; }`
- `.pdk__two-timer { position: absolute; left: 100%; top: 50%; transform: translateY(-50%); margin-left: $ftl-space-5; }`
- `.pdk__two-play { display: flex; align-items: center; justify-content: center; width: 100%; min-height: $ftl-card-mid-h; }`
- `.pdk__two-play .pdk__played-slot { flex: 0 1 100%; max-width: 100%; min-width: 0; }`
- `.pdk__two-play .pdk__played-slot :deep(.table__played) { width: 100%; max-width: 100%; }`
- `.pdk__two-play .pdk__played-slot :deep(.hand) { box-sizing: border-box; width: 100%; flex-wrap: wrap; justify-content: center; column-gap: 0; row-gap: $ftl-space-3; padding-left: $ftl-card-overlap-mid; }`
- `.pdk__two-play .pdk__played-slot :deep(.hand .card) { margin-left: -$ftl-card-overlap-mid; }`
- `.pdk__two-center { position: absolute; top: 44%; left: 50%; transform: translate(-50%, -50%); z-index: 2; display: flex; align-items: center; gap: $ftl-space-4; pointer-events: none; white-space: nowrap; }`（必须是 `.pdk` 直接子节点，定位基准 = `.pdk` 的 750 高）
  `.pdk__two-center-name { color: rgba($ftl-color-on-primary, 0.5); font-size: $ftl-font-sm; font-weight: 600; line-height: 1.2; text-shadow: 0 2px 4px rgba($ftl-color-night-deep, 0.6); }`
  `.pdk__two-center-base { color: rgba($ftl-color-on-primary, 0.4); font-size: $ftl-font-xs; line-height: 1.2; }`
- 令牌/闸门：颜色/间距/圆角/字号优先 `$ftl-*` 令牌，允许既有 px 字面量（如 `min-width: 150px`、`padding: 2px`）；不得出现裸 hex、`1px`、`rpx`、`em/rem/vw/vh/pt`；`line-height` 必须无单位数值。

## 6. 测试判据

客户端 `apps/client/test/pdk-board.test.ts`：
1. 2 人布局（`mySeat: 0`）：`.pdk--two`、`.pdk__mid--two`、`.pdk__two-opp`、`.pdk__two-play` 存在；
   `.pdk > .pdk__two-center` 存在且 `.pdk__mid .pdk__two-center` 不存在；`.pdk__two-center` 文本含「休闲场」「底分 15」；
   `.pdk__seat` 恰 1；**集成断言** `.pdk__two-opp .seat--horizontal` 与 `.pdk__two-opp .seat__hero` 存在、
   `.pdk__two-opp .seat__stack` 与 `.pdk__two-opp .seat__column` 不存在；
   `.pdk__two-opp .seat__name` 为「甲」、`.pdk__two-opp .seat__count-tile` 为 `16`；
   无 `.pdk__seat--right` / `.pdk__play-col` / `.pdk__top` / `.pdk__center` / `.pdk__phase-overlay`。
2. 2 人 `mySeat: 1`：`seatNames: { 0: '乙' }`、`cardCounts: [16, 3]`、`trustees: [false, false]`、`balances: [null, null]`
   ⇒ `.pdk__two-opp .seat__name` 为「乙」、`.pdk__two-opp .seat__count-tile` 为 `16`、`.seat--horizontal` 存在。
3. 2 人 `mySeat: null`：`seatNames: { 0: '丙', 1: '甲' }`、`cardCounts: [12, 16]`、`trustees: [false, false]`、`balances: [null, null]`
   ⇒ `.pdk__two-opp .seat__name` 为「甲」、`.pdk__two-opp .seat__count-tile` 为 `16`、`.seat--horizontal` 存在。
4. 2 人对手出牌/过牌/无动作：
   - 对手 `recentActions: [{ seat: 1, cards: makeCards(8) }]` ⇒ `.pdk__two-play .card` 存在，`.pdk__two-play .pdk__played-slot` 存在；
   - 对手 `cards: null` ⇒ `.pdk__two-play .pdk__play-pass` 文本「不出」；
   - 仅我的动作 `[{ seat: 0, cards: makeCards(3) }]` ⇒ `.pdk__two-play` 内无 `.card` 且无 `pdk__play-pass`（不在此处断言我出牌回显，默认轮到我走动作按钮区）；
   - 无动作 ⇒ `.pdk__two-play` 仍存在且无牌/无不出。
5. 2 人倒计时：`currentPlayer = 1`、`seconds = 20` ⇒ `.pdk__two-timer .turn-timer` 存在且含 `20s`；
   `currentPlayer = 0` ⇒ `.pdk__two-timer .turn-timer` 不存在。
6. 3 人回归：`.pdk__seat` 2、`.pdk__play-col--right` 存在、`.pdk__center` 存在、无 `.pdk--two` / `.pdk__two-opp` / `.pdk__two-center` / `.pdk__two-play` / `.pdk__two-timer` / `.seat--horizontal` / `.seat__hero` / `.pdk__top`。
7. 4 人回归：`.pdk__seat` 3、`.pdk__seat--top` 文本「乙」、`.pdk--four`、`.pdk__mid--four`、`.pdk__center` 存在；
   无 `.pdk--two` / `.pdk__two-opp` / `.pdk__two-center` / `.pdk__two-play` / `.pdk__two-timer` / `.seat--horizontal` / `.seat__hero`。
8. 壳 2/4 人用例现有断言（`.pdk__seat` 数量）保持通过。

`scripts/browser-e2e.mjs`（`--scenario pdk2`）：
- 取几何前先 `await waitForSelector(cdp, '.pdk__two-opp', 12000)`、`.pdk__two-play`、`.pdk__two-center`、`.pdk__me`（避免 store 已更新而 DOM 未挂载的假红）；
- 新增 geometry 检查：`.pdk__two-opp` 水平中心对齐 `.stage .canvas` 中心（偏差 ≤ canvas 宽 5%）；
  `.pdk__two-play` 顶 ≥ 对手组底；`.pdk__two-play` 底 ≤ `.pdk__me` 顶且 ≤ 动作栏顶（或动作栏内容顶）；
  `.pdk__two-center` 顶 ≥ 出牌区底且底 ≤ 动作栏内容顶（不压牌/不压按钮）。

验证命令：
- `pnpm -C apps/client test -- pdk-board`
- `pnpm -C apps/client test`（含 ui-tokens、source-boundary）
- `pnpm -C apps/client run lint`

## 7. 错误处理与边界

| 场景 | 行为 |
|---|---|
| `mySeat === null`（无名片视角）2 人 | `twoSeat = 1`，仍渲染顶部对手座 |
| `mySeat === 1` 2 人 | `twoSeat = 0`，昵称/余额取 seat 0 |
| 2 人对手无最近动作 | `.pdk__two-play` 保留 `min-height: $ftl-card-mid-h` 占位，不跳动 |
| 2 人对手「不出」 | `.pdk__two-play` 居中显示 `.pdk__play-pass`「不出」 |
| 2 人只有我方动作 | `.pdk__two-play` 不展示；我方回显仍走动作行 `.pdk__my-play` / `.pdk__my-pass` |
| 2 人轮次切换（对手 ↔ 我） | `TurnTimer` 绝对定位，显隐不引起对手组居中漂移 |
| 2 人托管切换 | 水平档 meta 列 `min-width: 150px` 容纳「托管中」，顶块宽度不跳 |
| 2 人非出牌态 | `.pdk__two-center` 持续显示场次名/底分（不依赖阶段遮罩）；节点是 `.pdk` 直接子节点 |
| 2 人无动作/不出/有牌 | `.pdk__two-play` 占位恒在，不改变中段高度 |
| 2 人残留左座/左列 | `seats = []` + `v-else` 内左侧 Seat/play-col 统一 `v-if="seats.length > 0"` |
| 3/4 人 | DOM 结构、类名、样式零变化（`Seat` 默认 `layout="default"`） |

## 8. 风险

| 风险 | 处置 |
|---|---|
| 高度预算（设计画布 1334×750）：固定占用 480（padding 8 + gap 12 + bar 64 + action 140 + me 256）⇒ 中段 270px | 水平档顶块恒 110px（头像高；显式无单位行高把 meta 列压到 ≤104px）；覆盖 `.pdk__seat` 的 `margin-bottom: 6px`；110 + gap 6 + 117 = 233px ≤ 270px；真浏览器 pdk2 geometry 断言保护 |
| `.pdk__two-center` 定位基准错放中段会压牌 | 明确为 `.pdk` 直接子节点（单测断言 `.pdk > .pdk__two-center` 且 `.pdk__mid .pdk__two-center` 不存在）；`top: 44%`；e2e 断言不与出牌区/动作栏重叠 |
| `Seat` 默认档回归 | `layout` 默认 `default`，既有模板分支与样式不改；跑全量 client 测试与 `table-seat-geometry` |
| 2 人 `.pdk__two-play` 居中叠放被 `PlayArea` scoped 样式反压 | 选择器带 `.pdk__played-slot` 提高权重，且补宽度约束 |
| 阶段遮罩/桌心重叠 | 2 人不渲染 `.pdk__phase-overlay`；`.pdk__two-center` 放 `top: 44%` 空带（y≈330，覆盖 y≈314–346；出牌底≈305、动作栏内容顶≥357） |
| 4 人/3 人回归 | 模板 `v-else` 整块保留，补 `.pdk__center` / `.pdk__play-col--right` 断言 |
| 令牌闸（无 1px/裸 hex/rpx/非 px 单位） | 样式只用 `$ftl-*` 令牌与 2px 字面量；`ui-tokens` 全量跑 |
| `noUnusedLocals` | `topSeat`/`topAction`/`leftAction`/`seats` 仍被 3/4 人分支引用；2 人新增计算属性均被模板引用 |

## 9. 涉及文件

- `apps/client/src/components/Seat.vue`
- `apps/client/src/components/table/pdk/PdkBoard.vue`
- `apps/client/test/pdk-board.test.ts`
- `scripts/browser-e2e.mjs`
- `docs/superpowers/specs/2026-12-14-pdk-two-player-top-layout-design.md`
- `docs/superpowers/plans/2026-12-14-pdk-two-player-top-layout.md`

## 10. 设计对抗审查记录（2026-12-14）

独立 reviewer（只读）结论：**阻断 2 / 高 6 / 低 4**，全部处置：

| 级别 | 发现 | 处置 |
|---|---|---|
| 阻断 | 只靠 `:deep` 改 `Seat` 无法形成“头像右侧上下两行” | D4/§5.1：`Seat` 新增 `layout="horizontal"` 真两层结构，默认档零变化 |
| 阻断 | 高度预算漏算资产行与 `.pdk__seat` margin-bottom，会溢出中段 | D3/D13/§8：顶块恒 110px；显式 `margin-bottom: 0`；按中段 270px 重算 233 ≤ 270 |
| 高 | `:deep` 覆盖与子组件 scoped 同权重、缺冲突属性重置与宽度约束 | D4/D10/§5：Seat 内建水平档消除内部覆盖；出牌槽选择器带 `.pdk__played-slot` + 宽度约束 |
| 高 | 托管徽标出现会改变顶块宽度导致整组漂移 | D6/§5.1/§7：meta 列 `min-width: 150px`；测量说明 |
| 高 | 阶段遮罩 `top: 46%` 会压出牌区/不在空带 | D9/§5.2/§8：2 人不渲染阶段遮罩，改 `.pdk__two-center` 绝对定位于 `top: 44%` 空带 |
| 高 | 隐藏 `.pdk__center` 丢失 `levelName` 且与 v3 中央弱提示不一致 | D9/§5.2：新增 `.pdk__two-center` 持续显示场次名+底分，测试判据 1 断言 |
| 高 | 测试盲区：mySeat 写死、仅我方动作、无动作、3/4 回归、无几何断言 | §6：补 2–5 全量正反例、6/7 补 `.pdk__center`/`.pdk__play-col--right`、pdk2 geometry 断言 |
| 高 | `seats=[]` 守卫与模板描述矛盾、左列幽灵 | D2/§5.2/§6：`v-if/v-else` 分支隔离 + 左侧 Seat/play-col 同在 `seats.length > 0` 下，2 人断言无 `.pdk__play-col` |
| 低 | 令牌闸 / `1px` / 裸 hex / 单位 | §5.2：仅令牌与 2px；不写 `1px`；全量跑 `ui-tokens` |
| 低 | v3 活跃环金色/数字牌尺寸差异 | D12/§5.1：水平档活跃环用金色光晕；数字牌沿用 `Seat` 既有 36×49 count-tile |
| 低 | 出牌槽/宽度约束与 `pdk__seat` 类名兼容 | §5.2/§6：保留 `pdk__seat`，补 `.pdk__played-slot` 断言与宽度约束 |
| 低 | 纪律核查（无新时钟、无新依赖、source-boundary 安全） | 沿用既有组件与动画类；§8 |

### 计划对抗审查补充（2026-12-14）

独立 reviewer 对计划的结论：**阻断 1 / 高 5 / 低 9**，已同步修订 spec/计划：

- 阻断：`.pdk__two-center` 定位基准矛盾 → 钉死为 `.pdk` 直接子节点（不进 `.pdk__mid`），单测断言 DOM 归属、e2e 断言不重叠；`top: 44%`。
- 高：补 2 人集成断言 `.seat--horizontal`/`.seat__hero`、反断言 `.seat__stack/.seat__column`；3/4 人反断言新结构类；
  e2e 补 `waitForSelector`、`playBottom <= 动作栏/手牌顶` 与 `.pdk__two-center` 空带检查、居中基准改用 `.stage .canvas` 中心；
  水平档文本显式无单位 `line-height`；3/4 回归加 `.pdk__two-center/.pdk__two-play/.seat--horizontal` 缺席断言。
- 低：Seat 覆盖选择器固定 `.seat--opponent.seat--horizontal` 且追加末尾；明确 `.pdk__mid` 条件改 `playerCount === 2` 并删旧规则；
  定稿 mySeat=null 夹具（`cardCounts: [12, 16]`）；修正“仅我动作”括注；Seat 单测拆分金币/底分档；文档单独提交；
  约束措辞改为“令牌优先 + 既有 px 闸”；同步更新 PdkBoard/Seat 陈旧注释。
