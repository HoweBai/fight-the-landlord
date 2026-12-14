# 跑得快 4 人局 · 紧凑环绕（方案 A）布局设计 spec

> 日期：2026-12-14。分支：`feature/pdk-four-player-layout`（基于 `feature/pdk-two-player-top-layout`）。
> 范围：**纯客户端牌桌布局**（`Seat` 紧凑档 + `PlayArea` 尺寸档 + `PdkBoard` 4 人布局）；
> 2 人/3 人布局零回归。
> 依据：用户确认的方案 A（四方位紧凑环绕：对家顶部居中、左右家两侧紧凑座、
> 三家出牌进中央共享区、自己的手牌/动作栏/底栏不动）。

## 1. 背景与现状

当前 4 人布局（`.pdk__top` + `.pdk__mid` 左右列）在 1334×750 设计画布上严重超预算：

- `.pdk__top` 使用默认竖排 `Seat`：头像 110 + 昵称 + 金币 ≈ 190px 高；顶部出牌列与座位横向并排；
- 固定占用：padding 8 + 4 个 flex 间距 16 + bar 64 + 动作栏 140 + 我的区域 ≈ 256 = 484px；
  顶部 + 中段仅剩 ≈ 266px，顶部占 ≈ 190px ⇒ 中段仅剩 ≈ 76px；
- 左右 `Seat` 同样 ≈ 190px 高且 `align-self: flex-end` 贴底 ⇒ 向上溢出压住顶部对家、向下顶到动作栏；
- 顶部/左右出牌区分散在三个方向，中央区被挤压，与已完成 2 人局 v3 的视觉语言不统一。

## 2. 范围

**做**：
- `Seat.vue` 新增 `layout="compact"`（在既有 `horizontal` 档基础上缩小头像/信息列），
  用于 4 人局三个对手座（头像 80、信息列 min 120 / max 170、昵称/资产字号 xs）。
- `PlayArea.vue` 新增可选 `size?: "mid" | "small"`（默认 `"mid"`，既有调用零变化），
  4 人局中央出牌槽使用 `size="small"`（50×65 牌 + 24px 叠放）。
- `PdkBoard.vue` 4 人局新增专属 `.pdk__four` 布局：
  - 顶部对家：紧凑水平座居中，行高 80px；
  - 左右对手：紧凑水平座分列中段左右两侧（`.pdk__four-side--left/right`）；
  - 中央共享出牌区 `.pdk__four-stage`：上=对家出牌槽，下左=左家出牌槽，下右=右家出牌槽，
    中间弱提示 `.pdk__four-center`（场次名 + 底分）；
  - 三个对手的 `TurnTimer` 绝对定位在各自座位旁（对家右侧、左家右侧、右家左侧），不参与布局；
  - 4 人局不再渲染 `.pdk__phase-overlay` / `.pdk__center` / `.pdk__top` / 左右 `.pdk__play-col`。
- 更新 `pdk-board.test.ts`、`seat-layout.test.ts`、`browser-e2e.mjs` 的 4 人布局断言。

**不做**：
- 不改 2 人局（`.pdk__two-*`）与 3 人局布局、类名、行为。
- 不改 `Seat` 默认档（`layout="default"`）与既有 `layout="horizontal"` 行为（2 人局继续用 horizontal）。
- 不改协议/服务端/配置/admin/结算/记录/音效；不新增依赖、定时器、动画。

## 3. 方案对比（4 人布局）

| 方案 | 说明 | 取舍 |
|---|---|---|
| B（否决）压缩现有顶部行/左右列 | 顶部改水平档、左右仍竖排放在 `.pdk__mid` | 中段只有 ~149px，左右竖排 190px 仍溢出；仍是旧视觉 |
| C（否决）全牌桌麻将式四角小卡改造 | 四角小卡 + 中央多方牌区 | 改动面/测试面最大，超出本次“优化 4 人布局”范围 |
| A（采用）紧凑环绕 + 中央共享出牌区 | 三对手统一 compact 档；顶部对家 + 左右侧座；出牌进中央 2×2 网格；4 人出牌用 small 牌 | 结构清晰、高度账可锁死、与 2 人 v3 语言一致 |

## 4. 决策表

| # | 决策 | 依据/后果 |
|---|---|---|
| D1 | 4 人三个对手统一用新 `Seat layout="compact"`：头像 80×80（`.seat__avatar-slot/.seat__avatar`）、hero 间距 `$ftl-space-4`、信息列 `min-width: 120px; max-width: 160px`、昵称/资产字号 `$ftl-font-xs`；保留既有 `count-tile` 36×49、托管徽标、活跃金色环 | 三个对手视觉统一；单座宽 252–292px（内容高：无托管 ≈80、托管 ≈88.6、托管+金币 ≈90.6，最高 90.6） |
| D2 | `Seat` 模板共用既有 `.seat__hero`（`layout !== "default"` 时渲染）；根 class 在 `size === "opponent"` 时按档位加 `seat--horizontal` / `seat--compact`，并统一加 `seat--hero` 供共享样式使用 | 不复制第三套模板；horizontal（2 人）与 compact（4 人）只差尺寸；默认档零变化 |
| D3 | `PlayArea` 新增 `size?: "mid" | "small"`（默认 `"mid"`），透传给 `Hand :size`；4 人槽使用 `size="small"` | 4 人手牌最多 12 张：small 牌宽 50、叠放 24px ⇒ 最大行宽 50 + 11×26 = 336px；最小列宽 351px（见 D6），余 15px |
| D4 | 4 人布局用 `.pdk__four` 直接替换原 `.pdk__top` + 4 人 `.pdk__mid`：`.pdk__four` 为 `.pdk` 直接子节点（flex: 1），内部 `.pdk__four-top`（**固定高 `$ftl-size-clock-h` = 92px**）+ gap 4 + `.pdk__four-body`（flex: 1，750 画布下 174px；可随画布更高而增长） | 高度账：4 人 `.pdk` 固定占用 480（padding 8 + 3 gap 12 + bar 64 + action 140 + me 256）⇒ `.pdk__four` 最低 270px；92 + 4 + 174 = 270；92 固定高吸收 compact 最高 90.6px 的托管/金币行高差 |
| D5 | 顶部对家 `.pdk__four-top .pdk__four-seat-wrap` 居中放 compact `Seat`（class 保留 `pdk__seat pdk__seat--top pdk__four-seat`）；左右家放 `.pdk__four-body` 固定等宽侧列（292px）内的 `.pdk__four-side-seat` 包装，左列贴左、右列贴右，`Seat` 保留 `.pdk__seat` / 右侧 `.pdk__seat--right` 且传 `:mirror="true"` | 侧列等宽 292 保证中央舞台/顶座/画布三者共轴（不随左右昵称长度偏移）；顶座底 ≤ 左右座顶（e2e 4p 既有几何断言成立）；右座镜像语义保留 |
| D6 | `.pdk__four-body` 用 3 列网格 `grid-template-columns: 292px minmax(0, 1fr) 292px; column-gap: 8px`（总宽 1310 − 584 − 16 = 710px）；中央 `.pdk__four-stage` 为 2 列 × 3 行网格：行1 `.pdk__four-slot--top`（跨两列）、行2 `.pdk__four-center`（跨两列，固定行高 32px）、行3 `.pdk__four-slot--left` / `.pdk__four-slot--right`；单列宽 (710 − 8) / 2 = **351px**；显式 `grid-row: 1/2/3`；`align-content: start; padding-top: 2px`（顶锚，750 最紧档与更高画布几何一致） | 内容高度 = 65 + 4 + 32 + 4 + 65 = 170；750 档 body 174：2 + 170 = 172 ≤ 174（底余 2px）；行2 固定 32px，`settlementRevealed` 隐藏 center 后行3 不上移；画布更高时多出的高度留在舞台下方，不拉开座位/出牌区 |
| D7 | 每个出牌槽 `.pdk__four-slot` 恒定 `min-height: $ftl-card-h-small`（65px），内有牌渲染 `PlayArea size="small"`（槽内 `.pdk__played-slot`），`cards === null` 渲染 `.pdk__play-pass`「不出」，无动作留空 | 有牌/不出/无动作切换不跳动；槽内 hand 居中、`flex-wrap: nowrap`（4 人最多 12 张，336 ≤ 351 保证单行）、`column-gap: 0`、`row-gap: 0`、`padding-left: $ftl-space-8`、**所有** `.card` 统一 `margin-left: -$ftl-space-8`（首张与 padding 抵消） |
| D8 | `TurnTimer` 挂到座位包装上并绝对定位：对家 `.pdk__four-seat-wrap`（高 92）内 `left:100%; top:50%; translateY(-50%); margin-left:$ftl-space-4`；左家 `.pdk__four-side-seat` `left:100%; top:50%; translateY(-50%); margin-left:$ftl-space-4`；右家 `right:100%; top:50%; translateY(-50%); margin-right:$ftl-space-4`；左右侧列 `.pdk__four-side` 固定高 92、座位顶对齐/垂直居中于 92 内 | 钟显隐不改变布局/居中；对家钟占行内 y=0..92，行1出牌槽顶 = 92+4+2 = 98（相对 `.pdk__four`）⇒ 净空 6px；钟宽 88（`$ftl-size-clock-w`），按 1334×750 设计坐标随座宽 252/292 核算：左钟 x=272..312（左缘）/ 360..400（右缘），并集 x∈[272,400]；右钟 x=934..974（左缘）/ 1022..1062（右缘），并集 x∈[934,1062]；y∈[96,188]；行1牌最多 x∈[499,835]、y∈[98,163]，行3牌 y∈[203,268] ⇒ 互不压；`.pdk__four-seat` 还必须重置 `.pdk__seat` 的 `align-self:flex-end; margin-bottom:6px` |
| D9 | 4 人 `.pdk__four-center` 显示 `levelName` + `底分 sceneBase`（弱化字色/行高 1.2，`max-width:100%; min-width:0`，名称可省略），`!settlementRevealed` 时渲染（行2 显式占位，隐藏不推动行3）；4 人不渲染 `.pdk__phase-overlay`（阶段遮罩只留 3 人） | 与 2 人视觉一致；底分仍在顶栏；避免遮罩压中央出牌区；结算时网格行高稳定 |
| D10 | 座位/动作映射不变：`topSeat=(me+2)%4`（me=null→2）、`seats=[(me+3)%4,(me+1)%4]`（me=null→[3,1]）；`topAction/leftAction/rightAction` 继续走 `actionOf` | 4 人窗口 3 的既有协议/跟牌逻辑零变化 |
| D11 | 保留 `.pdk--four` 根修饰类；4 人不渲染 `.pdk__mid--four` / `.pdk__top` / `.pdk__play-col*`；模板 2/3 人分支不变 | 明确新旧分界；测试按新类断言并保留 3 人回归 |
| D12 | 样式只用令牌与既有 px 字面量（80/120/160/292px 尺寸、2px padding 合法）；禁 `1px`/裸 hex/`rpx`/`em/rem/vw/vh/pt`；`line-height` 无单位 | 过 `ui-tokens` 闸 |
| D13 | 右侧 compact Seat 在 `.seat__hero` 下镜像：`.seat--opponent.seat--hero.seat--right .seat__hero { flex-direction: row-reverse; }`，meta 右对齐、昵称右对齐；PdkBoard 右座传 `:mirror="true"` | 左右座面对中心对称；兼容既有 `seat--right` 语义；2 人/3 人默认档不受影响 |
| D14 | 画布高度 `≥750` 不固定：4 人舞台顶锚（`align-content:start`）、侧列/顶行固定高 92；750 为最紧档，更高画布在舞台下方留白；e2e `pdk4` 量几何前用 CDP `Emulation.setDeviceMetricsOverride({width:1280,height:720})` 切到 16:9 最紧档，量完 `clearDeviceMetricsOverride` | 防止 4:3/默认 headless 视口下漏测 750 最紧档或座位与舞台脱节 |

## 5. 实现设计

### 5.1 `apps/client/src/components/Seat.vue`

- `layout?: "default" | "horizontal" | "compact"`，默认 `"default"`。
- 根 class：
  ```ts
  {
    'seat--active': isActive,
    'seat--right': mirror,
    'seat--horizontal': size === 'opponent' && layout === 'horizontal',
    'seat--compact': size === 'opponent' && layout === 'compact',
    'seat--hero': size === 'opponent' && layout !== 'default',
  }
  ```
- 对手分支：`v-if="layout !== 'default'"` 渲染既有 `.seat__hero`；`v-else` 保留 `.seat__stack`。
- CSS：既有水平档共享规则前缀从 `.seat--opponent.seat--horizontal` 改为 `.seat--opponent.seat--hero`；
  新增 compact 覆盖与镜像（追加末尾）：
  ```scss
  .seat--opponent.seat--compact .seat__hero { gap: $ftl-space-4; }
  .seat--opponent.seat--compact .seat__hero-meta { min-width: 120px; max-width: 160px; }
  .seat--opponent.seat--compact .seat__avatar-slot,
  .seat--opponent.seat--compact .seat__avatar { width: 80px; height: 80px; }
  .seat--opponent.seat--compact .seat__name,
  .seat--opponent.seat--compact .seat__coin-value { font-size: $ftl-font-xs; }
  .seat--opponent.seat--compact .seat__name { padding: 2px $ftl-space-4; }
  .seat--opponent.seat--hero.seat--right .seat__hero { flex-direction: row-reverse; }
  .seat--opponent.seat--hero.seat--right .seat__hero-meta { align-items: flex-end; }
  .seat--opponent.seat--hero.seat--right .seat__name { text-align: left; }
  ```
  注：右座昵称仍 `text-align: left`（不写 `right`），避免 LTR 文本超宽时 ellipsis 裁掉开头；药丸位置由 meta `align-items: flex-end` 贴右。
  活跃金色环沿用 `.seat--opponent.seat--hero.seat--active .seat__avatar`。
  compact meta 最大内容高度：昵称(22×1.1+4≈28.2)+gap4+托管(22×1.2≈26.4)+gap4+资产(≈26)=88.6（金币图标 28 时 ≈90.6）；
  `.pdk__four-top` 固定高 92 吸收该差值。

### 5.2 `apps/client/src/components/PlayArea.vue`

- `props` 增加 `size?: "mid" | "small"`，`withDefaults` 设 `size: "mid"`（PlayArea 当前使用 `defineProps` 无默认；改为 `withDefaults`）。
- `Hand` 传 `:size="size"`。
- 默认输出与既有完全一致。

### 5.3 `apps/client/src/components/table/pdk/PdkBoard.vue`

- 模板：
  - 阶段遮罩条件改为 `v-if="!settlementRevealed && playerCount === 3"`（3 人专用）。
  - `waitingForDeal` 的 `v-else` 内：
    - `v-if="playerCount === 4"` 渲染 `.pdk__four`：
      ```html
      <view v-if="playerCount === 4" class="pdk__four">
        <view class="pdk__four-top">
          <view class="pdk__four-seat-wrap">
            <Seat
              v-bind="seatProps(topSeat ?? 0)"
              layout="compact"
              class="pdk__seat pdk__seat--top pdk__four-seat"
            />
            <view class="pdk__four-timer pdk__four-timer--top">
              <TurnTimer v-bind="timerProps(topSeat ?? 0)" />
            </view>
          </view>
        </view>
        <view class="pdk__four-body">
          <view class="pdk__four-side pdk__four-side--left">
            <view class="pdk__four-side-seat">
              <Seat
                v-bind="seatProps(seats[0] ?? 0)"
                layout="compact"
                class="pdk__seat pdk__four-seat"
              />
              <view class="pdk__four-timer pdk__four-timer--left">
                <TurnTimer v-bind="timerProps(seats[0] ?? 0)" />
              </view>
            </view>
          </view>
          <view class="pdk__four-stage">
            <view class="pdk__four-slot pdk__four-slot--top">
              <PlayArea v-if="topAction && topAction.cards" class="pdk__played-slot" :cards="topAction.cards" size="small" />
              <text v-else-if="topAction && topAction.cards === null" class="pdk__play-pass anim-toast-in">不出</text>
            </view>
            <view v-if="!settlementRevealed" class="pdk__four-center">
              <text v-if="levelName" class="pdk__four-center-name">{{ levelName }}</text>
              <text v-if="sceneBase !== null" class="pdk__four-center-base">底分 {{ sceneBase }}</text>
            </view>
            <view class="pdk__four-slot pdk__four-slot--left">
              <PlayArea v-if="leftAction && leftAction.cards" class="pdk__played-slot" :cards="leftAction.cards" size="small" />
              <text v-else-if="leftAction && leftAction.cards === null" class="pdk__play-pass anim-toast-in">不出</text>
            </view>
            <view class="pdk__four-slot pdk__four-slot--right">
              <PlayArea v-if="rightAction && rightAction.cards" class="pdk__played-slot" :cards="rightAction.cards" size="small" />
              <text v-else-if="rightAction && rightAction.cards === null" class="pdk__play-pass anim-toast-in">不出</text>
            </view>
          </view>
          <view class="pdk__four-side pdk__four-side--right">
            <view class="pdk__four-side-seat">
              <Seat
                v-bind="seatProps(seats[1] ?? 0)"
                layout="compact"
                :mirror="true"
                class="pdk__seat pdk__seat--right pdk__four-seat"
              />
              <view class="pdk__four-timer pdk__four-timer--right">
                <TurnTimer v-bind="timerProps(seats[1] ?? 0)" />
              </view>
            </view>
          </view>
        </view>
      </view>
      ```
    - `v-else` 渲染 `.pdk__mid`（2 人/3 人原结构；`.pdk__mid` class 仅保留 `pdk__mid--two`）。
  - 移除原 4 人 `.pdk__top` 块与 4 人 `.pdk__mid` 分支（3 人 `v-else` 左/中/右保留；原 `seats.length > 0` 守卫保留）。
- CSS：
  - 删除 `.pdk--four .pdk__phase-overlay`、`.pdk__top`、`.pdk__seat--top`、`.pdk__play-col--top`、`.pdk__mid--four` 规则（如无其他引用；不删 3 人共用 `.pdk__phase-overlay` 基础规则）。
  - 新增：
    ```scss
    .pdk__four {
      display: flex;
      flex-direction: column;
      gap: $ftl-space-2;
      flex: 1 1 0;
      min-height: 0;
    }
    .pdk__four-top {
      display: flex;
      justify-content: center;
      align-items: center;
      height: $ftl-size-clock-h;
      flex: 0 0 auto;
    }
    .pdk__four-seat-wrap {
      position: relative;
      display: flex;
      align-items: center;
    }
    .pdk__four-body {
      flex: 1 1 0;
      min-height: 0;
      display: grid;
      grid-template-columns: 292px minmax(0, 1fr) 292px;
      column-gap: $ftl-space-4;
      align-items: start;
    }
    .pdk__four-side {
      height: $ftl-size-clock-h;
      display: flex;
      align-items: center;
    }
    .pdk__four-side--right { justify-content: flex-end; }
    .pdk__four-side-seat {
      position: relative;
      display: flex;
      align-items: center;
    }
    .pdk__four .pdk__four-seat { align-self: center; margin-bottom: 0; }
    .pdk__four-timer { position: absolute; z-index: 2; }
    .pdk__four-timer--top,
    .pdk__four-timer--left {
      left: 100%;
      top: 50%;
      transform: translateY(-50%);
      margin-left: $ftl-space-4;
    }
    .pdk__four-timer--right {
      right: 100%;
      top: 50%;
      transform: translateY(-50%);
      margin-right: $ftl-space-4;
    }
    .pdk__four-stage {
      min-width: 0;
      display: grid;
      grid-template-columns: 1fr 1fr;
      grid-template-rows: auto 32px auto;
      align-items: center;
      justify-items: center;
      align-content: start;
      padding-top: 2px;
      row-gap: $ftl-space-2;
      column-gap: $ftl-space-4;
    }
    .pdk__four-slot {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      min-height: $ftl-card-h-small;
    }
    .pdk__four-slot--top,
    .pdk__four-center { grid-column: 1 / 3; grid-row: 1; }
    .pdk__four-center { grid-row: 2; max-width: 100%; min-width: 0; overflow: hidden; }
    .pdk__four-slot--left { grid-column: 1; grid-row: 3; }
    .pdk__four-slot--right { grid-column: 2; grid-row: 3; }
    .pdk__four-slot .pdk__played-slot { flex: 0 1 100%; max-width: 100%; min-width: 0; }
    .pdk__four-slot .pdk__played-slot :deep(.table__played) { width: 100%; max-width: 100%; }
    .pdk__four-slot .pdk__played-slot :deep(.hand) {
      box-sizing: border-box;
      width: 100%;
      flex-wrap: nowrap;
      justify-content: center;
      column-gap: 0;
      row-gap: 0;
      padding-left: $ftl-space-8;
    }
    .pdk__four-slot .pdk__played-slot :deep(.hand .card) { margin-left: -$ftl-space-8; }
    .pdk__four-center {
      display: flex;
      align-items: center;
      gap: $ftl-space-4;
      pointer-events: none;
      white-space: nowrap;
    }
    .pdk__four-center-name {
      max-width: 240px;
      overflow: hidden;
      text-overflow: ellipsis;
      color: rgba($ftl-color-on-primary, 0.5);
      font-size: $ftl-font-sm;
      font-weight: 600;
      line-height: 1.2;
      text-shadow: 0 2px 4px rgba($ftl-color-night-deep, 0.6);
    }
    .pdk__four-center-base {
      color: rgba($ftl-color-on-primary, 0.4);
      font-size: $ftl-font-xs;
      line-height: 1.2;
      white-space: nowrap;
    }
    ```
  - 高度/宽度账（750 最紧档）：`.pdk__four` 270 = top 92 + gap 4 + body 174；stage 顶锚 `2 + 170 = 172 ≤ 174`；
    三列 `292 + 8 + 710 + 8 + 292 = 1310`；stage 单列 `(710 − 8) / 2 = 351 ≥ 336`；`12` 张 small 牌单行；
    中心行固定 32px（center 隐藏时行高不塌）。
  - 复用 `.pdk__play-pass` 现有样式。
  - 注释同步：文件头 4 人布局说明、`.pdk__seat`/`.pdk__me` 等相关注释；shell 4 人用例标题不再写“顶部行”。

## 6. 测试判据

`apps/client/test/seat-layout.test.ts`：
- 既有默认/horizontal 用例保持通过；默认档根无 `.seat--hero` / `.seat--compact`；horizontal 根含 `.seat--hero`；默认/水平档不含 `.seat--compact`。
- 新增 `layout="compact"`：根含 `.seat--compact` + `.seat--hero`、不含 `.seat--horizontal`；无 `.seat__stack` / `.seat__column`；
  `.seat__hero` 内容（头像/昵称/数字牌/金币或底分/托管）正常；补 compact + 托管 / 金币 / 底分 / 活跃 / 长昵称 DOM 覆盖；
- 新增 compact + `:mirror="true"` ⇒ 根含 `.seat--right`（镜像语义）；
- `size="me"` + `layout="compact"` 不挂 `.seat--compact` / `.seat__hero`。
- 源码级闸：`Seat.vue` 样式含 `.seat--opponent.seat--hero` 选择器、不含 `.seat--opponent.seat--horizontal` 选择器（防共享前缀只改一半）。

`apps/client/test/pdk-board.test.ts`：
1. 4 人布局（**改写既有 4 人用例**）：`.pdk--four`、`.pdk__four`、`.pdk__four-top`、`.pdk__four-body`、`.pdk__four-stage`、`.pdk__four-center` 存在；
   `.pdk__four-center` 作用域文本含「休闲场」「底分 15」；
   `.pdk__seat` 恰 3、`.pdk__four .pdk__four-seat` 恰 3、`.pdk__four .seat--compact` 恰 3、`.pdk__four .seat--hero` 恰 3、无 `.seat__stack/.seat__column`；
   `.pdk__seat--top` 昵称「乙」、`.pdk__seat--right` 昵称「甲」、左侧座昵称「丁」；
   `.pdk__four-top .pdk__seat--top`、`.pdk__four-side--left .pdk__seat`、`.pdk__four-side--right .pdk__seat--right`、`.pdk__four-side--right .seat--right` 存在；
   无 `.pdk__top` / `.pdk__mid` / `.pdk__mid--four` / `.pdk__center` / `.pdk__phase-overlay` / `.pdk__play-col` / `.pdk__two-opp` / `.pdk__two-center` / `.pdk__two-play` / `.pdk__two-timer` / `.seat--horizontal`；
   `.pdk__me .card` 12 张。
2. 4 人出牌/不出/无动作进中央槽（三条槽恒为 3 个）：
   - `recentActions: [{seat:2,cards:makeCards(8)}, {seat:3,cards:null}, {seat:1,cards:makeCards(9)}]`（左=3、右=1、上=2）
     ⇒ `.pdk__four-slot--top .card--small` 存在、`.pdk__four-slot--top .pdk__played-slot` 存在、`.pdk__four-slot--left .pdk__play-pass` 文本「不出」、`.pdk__four-slot--right .card--small` 存在；
   - **三槽同时有牌**（如 `[{seat:2,cards:makeCards(8)}, {seat:3,cards:makeCards(7)}, {seat:1,cards:makeCards(9)}]`）⇒ top/left/right 三槽均 `.card--small`，且 `.pdk__four-slot .card--mid` 数量为 0（作用域内，动作行不受影响）；
   - 无动作 ⇒ `.pdk__four-slot` 恰 3 且各槽无 `.card` / `.pdk__play-pass`；
   - 仅我动作：`recentActions:[{seat:0,cards:makeCards(3)}]`、`currentPlayer:1` ⇒ 三个 `.pdk__four-slot` 内无 `.card`；我的回显仍在动作行（`.pdk__my-play .card`），不得全局断言无 `.card--mid`。
3. 4 人倒计时：`currentPlayer=2` ⇒ `.pdk__four-timer--top .turn-timer` 存在，且 `.pdk__four-timer--left/right .turn-timer` 不存在；`currentPlayer=3` ⇒ left 有钟；`currentPlayer=1` ⇒ right 有钟；`currentPlayer=0` ⇒ `.pdk__four .turn-timer` 总数为 0。
4. 4 人座位映射：
   - `mySeat=1`：`seatNames: {0:'丙',1:'我',2:'乙',3:'丁'}`、`cardCounts: [11,2,13,4]`、`trustees:[false,false,false,false]` ⇒ top（seat3）=丁/4、left（seat0）=丙/11、right（seat2）=乙/13，逐座断言昵称与数字牌；
   - `mySeat=null`：`seatNames:{0:'甲',1:'乙',2:'丙',3:'丁'}`、`cardCounts:[11,12,13,14]` ⇒ top(seat2,丙)=13、left(seat3,丁)=14、right(seat1,乙)=12。
5. 4 人中心提示/等待/结算：`settlementRevealed:true` ⇒ `.pdk__four` 仍存在、`.pdk__four-center` 不存在、无 `.pdk__phase-overlay`；`waitingForDeal:true` ⇒ `.pdk__waiting` 存在、`.pdk__four` 不存在。
6. 3 人回归：`.pdk__seat` 2、`.pdk__play-col--right`、`.pdk__center`、`.pdk__phase-overlay` 存在；无 `.pdk--four` / `.pdk__four` / `.pdk__four-center` / `.seat--compact` / `.seat__hero` / `.pdk__two-opp`；3 人出牌用例在 `.pdk__play-col` 作用域断言 `.card--mid` 存在、`.card--small` 不存在。
7. 2 人回归（现有用例）：`.pdk__two-*`、`.seat--horizontal`、`.pdk__two-center`、`.pdk__two-opp .seat--hero` 保持不变；2 人出牌用例断言 `.pdk__two-play .card--mid` 存在、`.card--small` 不存在；无 `.pdk__four` / `.seat--compact` / `.pdk__four-center`。
8. 壳 4 人用例：`.pdk__seat` 3、`.pdk__seat--top` 存在、正常渲染；壳标题改为「紧凑环绕」。

`scripts/browser-e2e.mjs`：
- 在 `opponentSeats` 计数之前：`playerCount===4` 时 `await waitForSelectorCount(cdp,'.pdk__four .pdk__seat',3,12000)`，再等 `.pdk__four-stage`、`.pdk__four-center`、`.pdk__four .seat--compact`（count 3）；`playerCount===2` 保留既有等待。
- `pdk4` 几何测量在 try/finally 内：先 CDP `Emulation.setDeviceMetricsOverride({width:1280,height:720,deviceScaleFactor:1,mobile:false})`；有界轮询（≤3s）等 `window.innerWidth===1280 && window.innerHeight===720` 且 `.stage .canvas` rect 宽 ≥1279、高 ≤721、宽高比接近 1280/720；**单独 check** override 生效并把 `innerWidth/innerHeight/canvasRectW/H` 写进 detail；finally `Emulation.clearDeviceMetricsOverride()`。
- 保留既有断言：`.pdk__seat` 数 3、topBottom ≤ max(leftTop,rightTop)（同一 override 窗口内）；
- 补 4 人 geometry：三个座位均 `.seat--compact`；`.pdk__four-top` 中顶座中心 vs `.stage .canvas` 中心偏差 ≤ canvasWidth×5%；stage 中心 vs 顶座中心偏差 ≤ canvasWidth×5%；
  `stage.left ≥ left.right - 1`、`stage.right ≤ right.left + 1`、`stage.top ≥ top.bottom - 1`、`stage.bottom ≤ actionBar.top + 1`（±1px 容差）；
  仅量 `.pdk__four-timer--top .turn-timer`（存在才取 rect，`topTimer.bottom ≤ topSlot.top + 1`），输出 `currentPlayer` 与 timer 选择结果便于诊断。
- 输出完整 rect JSON；全部使用 `waitForSelector` 有界等待。

验证命令：
- `corepack pnpm -C apps/client test -- pdk-board seat-layout ui-tokens source-boundary`
- `corepack pnpm -C apps/client test`（全量，记录既有无关失败）
- `corepack pnpm -C apps/client run lint`
- 真浏览器 `--scenario pdk4`：本机无 Docker 时登记未跑。

## 7. 错误处理与边界

| 场景 | 行为 |
|---|---|
| 座位映射 me=0/1/2/3 或 null | 沿用 topSeat/seats 既有公式；4 人无左右列，全部进 `.pdk__four` |
| 4 人对手无动作/不出/有牌 | `.pdk__four-slot` 恒定 `min-height: 65px`；对应槽显示牌/「不出」/留空 |
| 4 人某座长昵称（≤20 字） | compact Seat `max-width: 160px` + ellipsis + `box-sizing: border-box`；侧列固定 292 不随昵称伸缩 |
| 4 人 12 张最大出牌 | small 牌 50×65 + 24px 叠放 ⇒ 336px ≤ 最小列宽 351px（余 15px），`flex-wrap: nowrap` 单行不溢出 |
| 4 人托管/金币行高变化 | `.pdk__four-top` 与 `.pdk__four-side` 固定高 92（`$ftl-size-clock-h`），吸收 compact 最高 90.6px 的内容高度；不引起行高/舞台漂移 |
| 4 人轮次切换 | 钟绝对定位在各自座位包装内（高 92），不引起布局/居中变化 |
| 4 人结算揭示/等待发牌 | `!settlementRevealed` 才渲染 `.pdk__four-center`（行2 固定 32px，行列显式定位不塌）；`waitingForDeal` 走等待文案，不渲染 `.pdk__four` |
| 画布更高（4:3/正方形） | 舞台/侧列顶锚，750 最紧档几何不变；多出的空间留在舞台下方 |
| 2 人/3 人 | 模板分支保持原结构，仅 4 人走新分支；Seat 默认档/2 人 horizontal 档不变 |

## 8. 风险

| 风险 | 处置 |
|---|---|
| 高度预算溢出（4 人 `.pdk` 固定 480，中间最低 270） | `.pdk__four` top 92 + gap 4 + body 174（750 档）；stage 顶锚 2 + 170 = 172 ≤ 174；`.pdk__four-seat` 重置 `margin-bottom: 0`；左右座/侧列固定高 92 |
| 4 人最大 12 张出牌宽度溢出 | `PlayArea size="small"` + 24px 叠放 ⇒ 336px；左右列最小 351px；`flex-wrap: nowrap`（4 人最多 12 张，保证单行） |
| 左右座内容宽度不对称导致舞台偏移 | `.pdk__four-body` 固定三列 `292px minmax(0,1fr) 292px`；左右座各自贴外缘；stage 中心 = 顶座中心 = 画布中心 |
| 顶座 timer 与出牌槽净空 | 顶行固定 92、钟在行内 y=0..92；顶槽顶 = 92+4+2 = 98（净空 6px）；左右钟位于舞台横向外侧不压牌 |
| 画布高度可变（≥750） | 顶锚舞台与固定高侧列；750 为最紧档；e2e `pdk4` 用 1280×720 CDP override 量最紧档 |
| Seat 既有 2 人 horizontal 回归 | 共享样式改 `.seat--hero` 前缀；2 人根仍挂 `seat--horizontal`（测试保持断言）；compact 新类单独测试 |
| 3 人/2 人分支被 4 人改动误伤 | 模板 `v-if/v-else` 分支隔离；3/2 人回归断言保留 |
| PlayArea 默认调用受影响 | `size` 默认 `mid`；`PlayArea` 现有源码闸断言（nowrap/负 margin 等）保留不动，只加 prop 透传 |
| 令牌闸 | 颜色/间距/字号优先 `$ftl-*`；头像 80px/meta 120–160px/侧列 292px 等 px 字面量合法；禁 1px/裸 hex/rpx/非 px 单位/单位行高 |
| e2e 既有 4 人 geometry 断言依赖“顶座在左右座上方” | 新布局顶部行固定 92 在 body 之上；顶座底 ≤ body 顶 < 左右座顶 ⇒ 断言保持成立 |

## 9. 涉及文件

- `apps/client/src/components/Seat.vue`
- `apps/client/src/components/PlayArea.vue`
- `apps/client/src/components/table/pdk/PdkBoard.vue`
- `apps/client/test/seat-layout.test.ts`
- `apps/client/test/pdk-board.test.ts`
- `scripts/browser-e2e.mjs`
- `docs/superpowers/specs/2026-12-14-pdk-four-player-layout-design.md`
- `docs/superpowers/plans/2026-12-14-pdk-four-player-layout.md`

## 10. 设计对抗审查记录（2026-12-14）

独立 reviewer（只读）结论：**阻断 1 / 高 7 / 低 2**，全部处置：

| 级别 | 发现 | 处置 |
|---|---|---|
| 阻断 | compact 内容含托管/金币可高 90.6px，叠加 `.pdk__seat` 6px 底边距会挤扁舞台并随托管漂移 | D1/D4/D5/D6/§5.3：`.pdk__four-seat` 重置 `margin-bottom: 0`；顶行/侧列固定高 92；side 列 292；body 174；stage 170 ≤ 172；数字与行高账更新 |
| 高 | 顶座 timer 与顶槽净空仅 0.4px 且横向重叠；左右 timer 覆盖顶槽盒 | D8/§5.3：顶行固定 92，钟在行内；顶槽顶 98（净空 6px）；左右钟在舞台横向外侧，e2e 检查 timer 底 ≤ 顶槽顶 |
| 高 | 列宽漏减 column-gap（341 非 345）；wrap 兜底会撑破高度；“相邻牌”措辞会写错选择器 | D3/D6/D7/§8：meta max 160、侧列 292、stage 710、列宽 351；`flex-wrap: nowrap`；所有 `.card` 统一 `margin-left:-$ftl-space-8` 与 padding 抵消 |
| 高 | 左右座宽度不对称导致舞台中心偏移最多 25px | D5/D6/§5.3：固定 3 列网格 `292px minmax(0,1fr) 292px`；左右内层 `.pdk__four-side-seat` 让 timer 相对实际座位宽定位；e2e 校验 stage 中心 = 顶座中心 = 画布中心 |
| 高 | 画布高度 ≥750 不固定，4:3/headless 默认视口会漏测 750 最紧档、座位与舞台脱节 | D6/D14/§5.3：舞台顶锚 `align-content:start`、固定高侧列；750 为最紧档；e2e `pdk4` 用 CDP 1280×720 override |
| 高 | 右侧 compact 丢 `:mirror="true"` 镜像语义 | D5/D13/§5.1：右座传 mirror；`.seat--hero.seat--right` 行反转 + meta/昵称右对齐；测试断言 `.seat--right` |
| 高 | e2e 4 人计数/几何无 DOM 等待，可能假红 | §6 e2e：计数前 `waitForSelectorCount('.pdk__four .pdk__seat', 3)` + 等 stage/center/compact；几何输出 rect；16:9 override |
| 高 | 测试判据缺口：仅我动作 fixture 无 seat0、全局 `.card--mid` 断言、timer wrapper 不能判无钟、中心文本需作用域、旧 4 人断言要改、缺 mySeat 映射/无动作/三槽用例 | §6 全部补定稿（1–8 逐条） |
| 低 | 网格文案“3 列”/center 长场次名溢出/结算 center 消失导致行塌/旧注释与 2 人用例标题 | D6/D9/§5.3/§6：2 列×3 行；center `max-width/ellipsis`；行2 固定 32px + 显式 grid-row；同步注释与测试标题 |
| 低 | 令牌闸/PlayArea 源码闸/浏览器等待等核查 | 已核对：`withDefaults` 默认 mid 不影响既有源码闸；新增 px 字面量不触 `ui-tokens`；无新时钟/依赖 |
