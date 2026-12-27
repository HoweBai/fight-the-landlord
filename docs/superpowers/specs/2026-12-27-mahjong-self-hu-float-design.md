# 麻将自家胡牌浮动手牌上方 + 去除方位字设计 spec

> 日期：2026-12-27。分支：`dev`。状态：设计稿已通过对抗审查并修订（待实现计划）。
> 依据：用户 2026-12-27 截图与逐轮确认：
> 问题 1（自家胡牌/自摸显示在左侧，离「我」太远、像上家的）选 **方案 C：浮动在自家手牌正上方**；
> 问题 2（上/对/下紧贴头像、与昵称混淆）选 **直接去掉文字**。
> Mock 参考：`docs/superpowers/demos/2026-12-27-mahjong-mockup-r1c.png` /
> `docs/superpowers/demos/2026-12-27-mahjong-mockup-r1c-annotated.png`。

## 1. 背景与问题

### 1.1 自家胡牌提示贴左缘，归属感错误
- `mahjong-layout-v21.ts` 的 `callouts.self = rect(outer + 4, selfPlateTop - 12 - 96, 152, 96)`，
  与上家 callout 同处左列（`callouts.left` 在上家牌上方）。两者同组件同样式，
  截图里自家「自摸 1番 / 胡 六条」看起来像上家的提示。
- 2026-12-26 已取消自家副露（碰/吃/杠/刮风/下雨）的座位 callout；自家槽现在只会出现
  「胡 / 自摸 + 番/得分」与常驻胡牌张 chip（最多 3 张 + `+N`）。
- 备选位置逐一评估后的结论：
  - Hub 中央：用户否决（不适合并入中央状态）；
  - 右侧出牌按钮列上方横条（R1）：可用，但离手牌较远；
  - 手牌右上角、按钮列左侧竖排（B）：可用；
  - **手牌正上方悬浮条（C，选中）**：最近手牌、与「听牌带」同一条空带、天然不与按钮/牌河/下家副露冲突。

### 1.2 方位字与昵称混淆
- `MahjongSeatChip` 在昵称行内渲染 `.mj-chip__rel`（`上/对/下`，14px，按 `side` 用
  `$ftl-color-mj-seat-*` 主题色，`.mj-chip__nameline` 为 `align-items: center`，昵称继承
  cream 色 15px），紧跟头像、与昵称同一行，读起来像昵称前缀（如「上 水水」），
  还占 66px 信息区里约 16px。
- 用户裁决：视觉上直接去掉文字，只靠座位方位辨认（左=上家、顶=对家、右=下家）。

### 1.3 左侧区域现状盘点（一并收口）
- 左列现存：上家 callout（碰/吃/杠/刮风/下雨/胡/自摸 + 番/得分 + 胡牌张 chip，位于上家牌上方）
  + 上家座位牌/角标 + 上家牌背/副露/牌河；
- 自家座位牌角标：缺X（右上）、听/已报听/胡/胡×N（右下）、庄（左上）、托（左下）。
  胡时右下「胡 / 胡×N」与胡牌条重复；
- 听牌带位于手牌正上方居中（`ting.band`，宽 320、高 45，`bandTop = handTop - 50`）；
- 决策带 `prompt` 在自家河下沿（16:9 为 y 454..576）；
- 右侧出牌/胡/杠按钮列在右缘，下家副露/手背列在右侧中段。
- 本轮一并优化：自家胡牌张浮到手牌上方；自家 `胡/胡×N` 状态角标取消；
  左列只归上家；听牌带与自家胡牌条互斥。

## 2. 范围

**做**：
- `mahjong-layout-v21.ts`：`callouts.self` 改锚到自家手牌正上方居中（单行带 480×44），
  新增 `selfCalloutW / selfCalloutH` token；`bannerAnchors.self` 随新 rect 中心；
  更新 checks 与碰撞约束（见 §4.1）。
- `MahjongSeatCallout.vue`：新增 `variant?: 'stack' | 'row'`（默认 `stack`），
  自家使用 `row`（事件 + 胡牌张同一行居中，不换行）；既有 `stack` 零变化。
- `MahjongBoard.vue`：
  - 自家 callout 传 `variant="row"`；
  - 自家已胡时隐藏自家 `status` 角标 `胡 / 胡×N`（`听 / 已报听` 保留，其他三家不变）；
  - 自家存在胡牌信息时隐藏听牌带（与浮动条互斥，防服务端残留 `tingTiles`）；
  - 去掉传给 `MahjongSeatChip` 的 `relation`；保留 `relation-label`。
- `MahjongSeatChip.vue`：删除 `relation` prop、`.mj-chip__rel` 节点与全部相关样式；
  `relationLabel` 改为 `.mj-chip__nameline` 的 `aria-label`（读屏保留方位，视觉无文字）。
- 测试更新与新增（§5）。

**不做**：
- 不改协议/服务端/规则/结算/音效/voice；
- 不改 2/3/5 项其他玩法牌桌；不改 `mahjong-layout-v2.ts` / `-v3.ts` 历史布局文件；
- 不改对手三家的 callout 位置/尺寸/样式（仍为 152×96 竖排，贴各自座位牌）；
- 不改决策带、听牌带内容与位置、出牌/胡/杠按钮列、牌河、座位牌尺寸与角标四槽布局；
- 不新增计时器/动画（沿用 `anim-callout-pop` 与既有 queue/done）；
- 不改 `MahjongSeatChip` 四方位主题边框/头像环颜色（仅删方位文字）。

## 3. 决策表

| # | 决策 | 依据 / 后果 |
|---|---|---|
| D1 | 新增 token `selfCalloutW: 480`、`selfCalloutH: 44`；`callouts.self = rect(hubCx - selfCalloutW/2, handTop - 6 - selfCalloutH, selfCalloutW, selfCalloutH)`。1334×750 下为 `{ left: 427, top: 580, width: 480, height: 44 }`（中心 667,602），即原听牌带同一水平带（`bandTop = handTop - 50 = 580`） | 距手牌上沿 6；距自家河下沿 `4+dy ≥ 4`；`dy=(FH-750)/2 ≥ 0`（`u=min` 决定 `FH` 恒 ≥750）；宽 480 容纳「事件 + 3 张 chip + +N」预算（现有排版 ≈385–400u，6 位得分约 418u）且远小于 W/2（最小设计宽 1334）；水平居中于 `hubCx = W/2`，与听牌带/自家底组（副露+手牌）居中口径一致（**不**等入手牌 rect 中心，有副露时手牌右偏） |
| D2 | `MahjongSeatCallout` 新增 `variant?: 'stack' | 'row'`（默认 `'stack'`），root 加 `mj-callout--row` 类；`row` 下容器 `flex-direction: row`、`gap` 用 `--mj-u`/`--mj-hs-soft`、`white-space: nowrap`、`chips` 单独顶层规则 `.mj-callout--row .mj-callout__chips { flex-wrap: nowrap }`；**row 覆盖 `z-index: 7`**（高于 Board 托管遮罩 z 6）；不新增字体/颜色 token，复用现有 `__event/__main/__sub/__chip/__more` 样式 | 单一组件承载四家；默认 `stack` 对对手零回归；row 复用既有排版，mockup 字体/描边与现有 callout 一致；chips 最多 3 张 + `+N` 逻辑不变；z-index 7 防止托管自动胡时浮条被 `.mj__trustee-mask`（z 6，居中覆盖 580 带）整块盖住（对抗审查 H1）；`pointer-events: none` 不挡「取消托管」点击 |
| D3 | `layout-v21` 碰撞：`solidNames` 仍保留 `calloutSelf`，只在主循环里跳过 `calloutSelf×ting` 这一对（`(a==='calloutSelf'&&b==='ting')\|\|(a==='ting'&&b==='calloutSelf')` 时 continue），其余 solid 与 `cornerBadges` 碰撞检查原样生效；新增显式 checks：`calloutSelf×ownRiver 相交`、`calloutSelf×hand 相交`、`calloutSelf×hub 相交`、`calloutSelf 距自家河不足 4`、`calloutSelf 距手牌不足 4`、`calloutSelf 未水平居中`、`calloutSelf 未贴手牌上`、`calloutSelf 尺寸异常`；原 `calloutSelf 未贴左` / `未贴底组` 删除；`prompt` 碰撞清单保留 `calloutSelf`（上下间距 ≥4）；`bannerAnchors` 统一用各自 rect 的 width/height 求中心 | `calloutSelf` 与 `ting` rect 几何上重叠是**设计内互斥**（见 D4），只跳过这一对；若整项排除 `calloutSelf`，未来与 playSlot/selfMeld/侧列/座位牌/角标的碰撞会静默通过（对抗审查 L1）。显式 checks 钉住真正禁止的相交（河/手牌/中心盘/决策带）；`bannerAnchors.self` 仍为 callout 中心（当前无 UI 消费方，测试钉） |
| D4 | `MahjongBoard` 新增 `myHuShown = computed(() => huInfos.some(h => h.seat === me.value))`；`myTingVisible` 增加 `&& !myHuShown`（在现有 `!myIsOut && !huedXlch` 之上兜底）。同时 `badgesBySeat` 中 `v.hu && seat === me.value` ⇒ `statusText = null`、`statusKind = null`（不落回 `已报听`）；自家非胡的 `听/已报听` 与其他三家 `胡/胡×N` 保持不变 | 保证浮动条与听牌带绝不叠字（即使服务端在胡后仍下发 `tingTiles` 或 `isOut` 尚未翻）；自家胡信息由浮动条（事件 + 胡牌张 + `+N`）完整表达，取消重复的右下角「胡」；角标 rect 仍在（仅不渲染）。`mySeat=null` 时 seat0 副露事件仍进 self 槽（既有语义），可能与听牌带同带重叠——生产仅异常/看牌态，记 §6 边界不处理 |
| D5 | `MahjongSeatChip` 删除 `relation` prop 与 `.mj-chip__rel` 节点/样式（含 `.mj-chip--side-* .mj-chip__rel` 颜色规则）；保留 `relationLabel?: string`，在 `.mj-chip__nameline` 上加条件 `:role="relationLabel ? 'group' : undefined"` 与 `:aria-label="relationLabel || undefined"`（`<view>` 是通用元素，裸 `aria-label` 对 AT 不可靠，需 `role="group"` 让组命名合法，子节点昵称仍单独播报；无 `relationLabel` 时两者都不输出）；`MahjongBoard` 不再传 `relation`，`relationOf` 缩为 `relationLabelOf(side)` 返回 `上家/对家/下家/''`；文件头注释「四色主题 + 方位」同步去掉方位 | 视觉上昵称行只剩昵称，昵称获得完整宽度；读屏仍可区分上/对/下且不吞昵称；四方位主题边框/头像环不受影响；不传 `relation` 后无残留 prop；测试断言 role/aria 属性（属性级钉住，真实 AT 行为不宣称已端到端验证） |
| D6 | 自家 callout 仍在 `seatEntries` 四家循环内渲染，slot 保持 `'self'`，只多传 `:variant="p.side === 'self' ? 'row' : 'stack'"`；左列 `callouts.left`（上家）位置/尺寸/样式零变化 | 队列、`data-callout`、动画 `done`、reduced-motion 出队、settlement 清空、seed 不补播全部沿用；测试选择器 `.mj-callout--self` 保持可用 |
| D7 | 测试同步：布局锚点/检查/token（含 400 例主矩阵 + 256 例 HUD 矩阵）、Board 自家胡/听互斥与角标/托管叠层、callout row 变体与源闸、seat chip 去方位字与 role/aria、旋转用例 aria-label | 防假绿：可见性（无 `.mj-chip__rel`、无 `self-status`、有 `.mj-callout--row`）+ 几何（`callouts.self` 精确 rect 与中心、checks 空）+ 源码闸（row 嵌套 chips nowrap、row z-index 7、无裸色值、relation prop 正则不含 relationLabel）同时钉住 |

## 4. 实现设计

### 4.1 `apps/client/src/game/mahjong-layout-v21.ts`

- Token（`MAHJONG_TABLE_TOKENS_V21`，`calloutW/calloutH` 附近）：
  ```ts
  /// 自家胡牌浮动条（2026-12-27）：手牌正上方居中单行带，事件 + 最多 3 张胡牌张 + +N。
  selfCalloutW: 480,
  selfCalloutH: 44,
  ```
- `callouts` 计算（`handTop`、`hubCx`、`ownRiver` 已在前文定义）：
  ```ts
  const callouts = {
    top: …（不变）,
    left: …（不变）,
    right: …（不变）,
    self: rect(
      hubCx - T.selfCalloutW / 2,
      handTop - 6 - T.selfCalloutH,
      T.selfCalloutW,
      T.selfCalloutH,
    ),
  };
  ```
  1334×750：`left = 667 - 240 = 427`，`top = 630 - 50 = 580`，`right = 907`，`bottom = 624`。
- `bannerAnchors`：四项统一 `{ x: r.left + r.width / 2, y: r.top + r.height / 2 }`
  （`self` 不再用 `calloutW/calloutH`；其余数值不变）。
- 碰撞：
  - `solidNames` 保持 `Object.keys(rects).filter((k) => k !== 'prompt')`（**不要**排除 `calloutSelf`）；
    主循环 `for i < j` 命中判断前加：
    ```ts
    if (
      (a === 'calloutSelf' && b === 'ting') ||
      (a === 'ting' && b === 'calloutSelf')
    ) {
      continue;
    }
    ```
    `cornerBadges` 循环与 `prompt` 碰撞清单照常包含 `calloutSelf`。
  - prompt 碰撞清单保留 `'calloutSelf'`（不删），并新增显式检查（放在 prompt 检查附近）：
    ```ts
    if (hit(callouts.self, ownRiver.rect)) checks.push('calloutSelf×ownRiver 相交');
    if (hit(callouts.self, hand)) checks.push('calloutSelf×hand 相交');
    if (hit(callouts.self, hubRect)) checks.push('calloutSelf×hub 相交');
    if (callouts.self.top < bottom(ownRiver.rect) + 4 - 0.01) {
      checks.push('calloutSelf 距自家河不足 4');
    }
    if (bottom(callouts.self) > handTop - 4 + 0.01) {
      checks.push('calloutSelf 距手牌不足 4');
    }
    ```
    注：`calloutSelf×ting` 允许几何重叠（互斥由 D4 保证），不加命中检查；`calloutSelf` 与
    `calloutTop/Left/Right` 分处上下左右，不会相交（仍由 solidNames 内三者互相约束）。
  - 锚点检查：删除
    `if (!near(callouts.self.left, outer + 4)) checks.push('calloutSelf 未贴左');` 与
    `if (!near(bottom(callouts.self), selfPlateTop - 12)) checks.push('calloutSelf 未贴底组');`，
    替换为：
    ```ts
    if (!near(callouts.self.left + callouts.self.width / 2, FW / 2)) {
      checks.push('calloutSelf 未水平居中');
    }
    if (!near(callouts.self.top, handTop - 6 - T.selfCalloutH)) {
      checks.push('calloutSelf 未贴手牌上');
    }
    if (!near(callouts.self.width, T.selfCalloutW) || !near(callouts.self.height, T.selfCalloutH)) {
      checks.push('calloutSelf 尺寸异常');
    }
    ```
  - `rects.calloutSelf` 保留（输出与 prompt 检查依赖）。

### 4.2 `apps/client/src/components/table/mahjong/MahjongSeatCallout.vue`

- Props 增加：
  ```ts
  variant?: 'stack' | 'row';
  ```
  默认 `'stack'`。
- 根节点 class：
  ```html
  :class="[`mj-callout--${slot}`, { 'mj-callout--row': variant === 'row' }]"
  ```
- 样式（放在 `.mj-callout` 规则后；**两条平铺规则**，不要嵌套，便于源码闸精确匹配）：
  ```scss
  .mj-callout--row {
    flex-direction: row;
    flex-wrap: nowrap;
    gap: calc(4px * var(--mj-u, 1) * var(--mj-hs-soft, 1));
    white-space: nowrap;
    z-index: 7;
  }
  .mj-callout--row .mj-callout__chips {
    flex-wrap: nowrap;
  }
  ```
  其余 `__event/__main/__sub/__chip/__more` 规则零改动。`pointer-events: none` 沿用。
  `z-index: 7` 必须压过 Board 托管遮罩 `.mj__trustee-mask`（z 6，居中覆盖手牌上方带），
  否则托管自动胡时浮条被盖住；`pointer-events: none` 保证不挡遮罩上的「取消托管」按钮。

### 4.3 `apps/client/src/components/table/mahjong/MahjongBoard.vue`

- `relationOf` → `relationLabelOf(side: Side): string`：
  `right → '下家'`，`top → '对家'`，`left → '上家'`，`self → ''`。模板改为
  `:relation-label="relationLabelOf(p.side)"`，删除 `:relation="relationOf(p.side).text"`。
- `badgesBySeat`：
  ```ts
  if (v.hu) {
    if (seat !== me.value) {
      statusText = v.huCount > 1 ? `胡×${v.huCount}` : '胡';
      statusKind = 'hu';
    }
  } else if (v.declaredTing) { … } else if (v.ting) { … }
  ```
- 听牌带互斥：
  ```ts
  const myHuShown = computed(() =>
    (props.view?.huInfos ?? []).some((h) => h.seat === me.value),
  );
  const myTingVisible = computed(
    () => tingVisible.value && !myIsOut.value && !huedXlch.value && !myHuShown.value,
  );
  ```
- 模板 callout 循环：
  ```html
  <MahjongSeatCallout
    :slot="p.side"
    :variant="p.side === 'self' ? 'row' : 'stack'"
    …
  />
  ```
  其余 props（`active/seq/hu-infos/u/@done`）与 `rectStyle(layout.callouts[p.side])` 不变。

### 4.4 `apps/client/src/components/table/mahjong/MahjongSeatChip.vue`

- Props：删除 `relation?: '上' | '对' | '下' | null` 与默认值 `relation: null`；保留
  `relationLabel?: string`（默认 `''`）。
- 模板：`__nameline` 内删除 `<text v-if="relation" class="mj-chip__rel">…</text>`；
  nameline 增加 `:role="relationLabel ? 'group' : undefined"` 与
  `:aria-label="relationLabel || undefined"`；昵称仍是 `.mj-chip__name`。
- 样式：删除 `.mj-chip__rel` 规则块与四方位主题下的 `.mj-chip__rel { color: … }` 行
  （主题边框与头像环规则不动）。`sideClass` 保留。文件头注释「四色主题 + 方位」改为「四色主题」。

### 4.5 文档/mock
- 不改 mockup 文件（已入库 `2026-12-27-mahjong-mockup-r1c*.png`）。

## 5. 测试判据

| 改动面 | 测试 | 预期 |
|---|---|---|
| 布局几何 | `apps/client/test/mahjong-layout-v21.test.ts`：normal `callouts.self` 新 rect `{427,580,480,44}`（替换旧 `{16,460,152,96}`，含 `:596` 的 `callouts.self.left === 16` 断言）；`bannerAnchors.self = {x:667,y:602}`；高屏 `:672/:675` 改 `callouts.self.top = H-170`、`height = 44`、中心 W/2；1623 HUD `:985` 改 `top = 580`、left = `W/2-240`、width 480、height 44；水平居中组补 `callouts.self` 中心 = W/2；token `selfCalloutW=480`、`selfCalloutH=44`；源码闸含 `calloutSelf 未水平居中`、`calloutSelf 未贴手牌上`、`calloutSelf×ownRiver 相交`、`calloutSelf 距手牌不足 4`，且不含旧 `calloutSelf 未贴左` / `未贴底组`；主矩阵 **25 档 × 16 态 = 400 例** 与 HUD 矩阵 **16 档 × 16 态 = 256 例** checks 全空（含听牌态）；新增用例：`tingCount>0` 时 `hit(calloutSelf, ting.rect)` 为 true 但 checks 为空，`hit(calloutSelf, ownRiver)`/`hand`/`playSlots.*`/`selfMeld` 为 false（证明只豁免 ting 一对） | 先红后绿 |
| Board 浮条 | `apps/client/test/mahjong-board.test.ts`：自家胡 callout 位于 `layout.callouts.self`（left/top），带 `.mj-callout--row`；对手右侧 callout 无 row 且 rect 不变；自家 5 次胡 chip 3 张 + `+N`、事件与 chips 同屏；`reduced-motion`/settlement/seed 既有用例保持；1024×768 响应式 `:1723` 改 `callout--self` top = `m.height - 170`（= layout 值）且 left = `m.width/2 - 240`、width 480、height 44（**不**断言等于 hand 中心） | 先红后绿 |
| Board 互斥/角标 | 自家胡 + 他座胡：`self-status` 不存在，`right-status` 为 `胡/胡×2`；自家仅报听/听仍渲染 `self-status`；**自家胡 + `declaredTing[me]=true` → `self-status` 不存在（不回落 `已报听`）**；自家 `huInfos` 非空、`variant: 'xzdd'`（非 xlch）、`isOut[0]=false`、`phase='play'`、`tingTiles` 非空（模拟服务端残留）→ `.mj__ting` 不存在、`.mj-callout--self .mj-callout__chip` 存在（**必须非 xlch 且 isOut=false**，否则既有 `huedXlch`/`myIsOut` 已隐藏听牌带，测不到新门控）；托管 + 自家胡：`trustees[me]=true` 时 `.mj__trustee-mask` 存在且 `.mj-callout--self.mj-callout--row` 仍渲染（叠层由源码闸钉 z-index） | 先红后绿 |
| callout 变体 | `apps/client/test/mahjong-seat-callout.test.ts`：`base` 夹具补 `variant: 'stack' as 'stack' \| 'row'`；mount `slot='self', variant='row'` ⇒ 根含 `mj-callout--row`；默认/`right` 无 row；源码闸：`.mj-callout--row` 规则含 `flex-direction: row`、`flex-wrap: nowrap`、`z-index: 7`，且独立规则 `.mj-callout--row .mj-callout__chips` 含 `flex-wrap: nowrap`（不能只断言 root），既有 `.mj-callout` 仍 `z-index: 5`；既有 stack 用例全绿；源闸（无计时器/裸 hex/裸 1px）保持 | 先红后绿 |
| 方位字 | `apps/client/test/mahjong-seat-chip.test.ts`：任何 props 下无 `.mj-chip__rel`；`:118-125` 的 `themed` mount **删掉 `relation: '上'`**，改断言 `.mj-chip__nameline` `role="group"`、`aria-label="上家"`；无 `relationLabel` 时无 `role`/`aria-label`；源码闸用 `not.toMatch(/:relation=/)` 与 `not.toMatch(/\brelation\s*\??:/)`（**不要**用 `not.toContain('relation')`，会误伤 `relationLabel`），并断言源码不含 `mj-chip__rel`；`mahjong-board.test.ts` 默认夹具改断言 `rightChip.props('relationLabel') === '下家'`、`selfChip.props('relationLabel') === ''`；旋转用例 `:2081-2094` 改断言三张对手牌 `.mj-chip__name` 正确、`.mj-chip__nameline` role/aria-label 为 `上家`/`下家`/`对家`、自家 nameline 无 aria-label，全桌无 `.mj-chip__rel` | 先红后绿 |
| 全量 | `corepack pnpm -C apps/client test`；`corepack pnpm -C apps/client run lint`；`corepack pnpm -C apps/client run build:h5` | 全绿（如实记录既有无关失败，如 `app-endpoint.test.ts`） |
| 真浏览器 | 如环境具备：`node scripts/browser-e2e.mjs`（本轮无 e2e 选择器变更；可选截图核对浮条） | 通过或如实记录未执行 |

## 6. 错误处理与边界

- **听牌带互斥**：Board 以 `myHuShown` 兜底隐藏听牌带；layout 允许 `calloutSelf` 与 `ting` rect 重叠（checks 排除），由 Board 互斥保证不同屏。若未来新增其它使用听牌带的玩法，必须保持此不变量（测试已钉）。
- **托管遮罩（H1）**：托管期间 `.mj__trustee-mask`（z 6）居中覆盖手牌上方带；row 浮条 `z-index: 7` 压在其上，`pointer-events: none` 不挡「取消托管」按钮；服务端托管自动胡（`autoAction` 返回 hu/selfDrawHu）时浮条与胡牌张仍可见。浮条会压住遮罩中上部文字但可读遮罩按钮；不做遮罩移位。
- **血流成河（xlch）继续打**：已胡后 `huedXlch` 为 true，听牌带本就不显示；浮动条与胡牌张常驻手牌上方，不占右侧按钮列/不挡出牌按钮。轮到己方时出牌按钮仍可点；`pointer-events: none`。
- **决策带**：`prompt` 底边 = `ownRiverTop + 114 = 576 + dy`，浮动条顶边 = `580 + 2dy`，间距 `4 + dy ≥ 4`，不重叠；claim 阶段同时出现也成立。
- **选牌上浮**：`handLift = 10`，选中牌顶边 = `handTop - 10 = 620 + 2dy`；浮动条 root rect 底边 = `handTop - 6 = 624 + 2dy`（root 无背景）；实际绘制的事件框在 `--mj-hs-soft ≤ 1.15` 时高约 `26×1.15 + 2×2×1.15 + 4 = 38.5u`，底边约 `580 + 38.5 = 618.5u` 居中于 44u root 时约 621.25u，与选中牌顶 620u 最多重叠 **≤1.25u**（soft=1 时底边 619u 完全不重叠）；且仅 xlch 已胡后己方选牌时。`pointer-events: none` 不挡点击，可接受，不做调整（若未来要消除，需同时收 row 事件竖向 padding，不能只把 `selfCalloutH` 降到 40——38.5u 只剩 1.5u 余量）。
- **多胡**：chip 最多 3 张 + `+N`（既有逻辑）；事件按队列逐条；宽度预算 ≤480 设计单位（事件 + 3 chip + +N ≈415）。
- **高屏 / 超宽**：`dy ≥ 0` 时 top 相对手牌固定 6 间距，距河下沿 `4+dy`；横屏 hud 1.4 时仍 `u*` 统一缩放；W≥1334 时 `hubCx ± 240` 不越界。有副露时手牌 rect 右偏，浮条以 `hubCx` 居中（悬在副露+手牌底组上方，极端 4 副露时主要位于副露上方，与听牌带口径一致）。
- **mySeat=null**：沿用 `me = mySeat ?? 0`；`slotOf(0)='self'` 的 callout 同样走 row 浮条；副露 watcher 对 `mySeat=null` 不吞 seat0 事件的既有语义不变（若此时 seat0 副露事件与听牌带同屏，可能同带重叠；生产仅异常/看牌态，登记为已知低风险边界不处理）。
- **reduced-motion / settlement**：沿用 `currentCallout` 队列与 `settlementRevealed` 清空；row 变体不引入动画/计时器。
- **自家胡角标**：仅 `v.hu && seat===me` 隐藏 status；`缺/庄/托` 保留；`听/已报听`（未胡时）保留；其他三家 `胡/胡×N` 保留。
- **昵称/读屏**：去掉方位字后昵称可用宽度增加；`aria-label` 组合 `上家 甲` 等，self 无方位标签；`MahjongSeatChip` 不再接受 `relation`。
- **长番/得分文案**：`sub`（如 `得分 12`）仍单行；row 容器 `white-space: nowrap`，超宽由容器居中溢出（480 宽预算足够现有文案）；不新增换行。

## 7. 风险

- 浮动条与听牌带是同一水平带：几何碰撞检查必须排除 `calloutSelf` 并补显式检查，否则有听牌态的 HUD 矩阵 checks 会全红；反过来若只排除不补检查，可能掩盖与河/手牌/决策带的真实碰撞。计划中逐条写清。
- `badgesBySeat` 优先链改动可能影响自家 `已报听`（胡时不应回落显示）；测试需覆盖「自家胡 + declaredTing」与「自家未胡 + declaredTing」。
- 删除 `relation` prop 波及 `MahjongSeatChip` 单测、Board 旋转用例与默认夹具三处；漏改会编译/测试失败（好事），但 aria-label 断言需同步新挂载点（nameline）。
- `MahjongSeatCallout` 变体改变容器方向；chips 在 row 下 `flex-wrap: nowrap` 需覆盖 scoped 规则，否则多胡会换行撑出 44 高条带；用源码级 + mount 类名测试双钉。
- 选牌上浮与浮动条底边最多 1.25u 视觉重叠为已知低风险边界（仅 xlch 已胡后选牌瞬间）；`selfCalloutH` 降到 40 余量过紧（38.5u），不采用。
- 托管遮罩 z 6 与新浮条 z 5 的层叠冲突已由 row `z-index: 7` 解决，并由 seat-callout 源闸钉住；后续若调遮罩层级需同步。
- 方位读屏改为 `role="group"` + aria-label 属属性级保障，不宣称真实读屏端到端验证。
- 现有 `bannerAnchors.self` 数值变化会影响布局单测期望（非 UI 消费方）；只改测试。

## 8. 涉及文件

- `apps/client/src/game/mahjong-layout-v21.ts`
- `apps/client/src/components/table/mahjong/MahjongSeatCallout.vue`
- `apps/client/src/components/table/mahjong/MahjongSeatChip.vue`
- `apps/client/src/components/table/mahjong/MahjongBoard.vue`
- `apps/client/test/mahjong-layout-v21.test.ts`
- `apps/client/test/mahjong-board.test.ts`
- `apps/client/test/mahjong-seat-callout.test.ts`
- `apps/client/test/mahjong-seat-chip.test.ts`
- （文档）`docs/superpowers/specs/2026-12-27-mahjong-self-hu-float-design.md`
- （计划）`docs/superpowers/plans/2026-12-27-mahjong-self-hu-float.md`

## 9. 审查记录

**独立设计对抗审查（2026-12-27，子代理）**：结论「需修订」，无阻断；2 高、3 低。已全部修订：

| 级别 | 问题 | 处置 |
|---|---|---|
| 高 H1 | 托管遮罩 `.mj__trustee-mask`（z 6，居中覆盖手牌上方 y 580..624）会永久盖住新 row 浮条（z 5）；托管自动胡时浮条 + 已删角标导致自家胡信息两处都看不到 | D2/§4.2 增加 `.mj-callout--row { z-index: 7 }`；§6 补托管路径；§5 增加托管 + 自家胡用例与源闸 z-index 7 |
| 高 H2 | `aria-label` 挂在通用 `<view>`（`.mj-chip__nameline`）上读屏不可靠，方位信息可能丢失 | D5/§4.4 改为 `role="group"` + `aria-label=relationLabel`，子节点昵称仍单独播报；§5 断言 role/aria 属性（不宣称 AT 端到端） |
| 低 L1 | 把 `calloutSelf` 整项移出 `solidNames` 丢掉与 playSlot/selfMeld/侧列/座位牌/角标的碰撞检查 | D3/§4.1 改为保留 `calloutSelf`，只跳过 `calloutSelf×ting` 这一对；§5 增加「只豁免 ting 一对」用例 |
| 低 L2 | 测试判据漏 400 例主矩阵与具体断言行；源闸 `relation` 子串会误伤 `relationLabel`；row 只断言 root 不能证明 chips 不换行；互斥用例若用 xlch 会假绿；缺「自家胡+declaredTing」与 `variant` 夹具 | §5 全部补齐并点名行号/正则/非 xlch 条件；§4.2 改两条平铺规则便于精确匹配 |
| 低 L3 | §1.2 方位字颜色/对齐描述不准；4u 重叠数值不准（实际 ≤1.25u）；「手牌正上方」实际居中于 hubCx（底组居中）；mySeat=null 边界；文件头注释 | 已修订 §1.2、§5、§6、§7、D1、D5；保留 H=44 不降 40（余量过紧） |

**计划对抗审查连带修订（2026-12-27）**：`role="group"` 改为条件绑定
`:role="relationLabel ? 'group' : undefined"`（仅在传入 `relationLabel` 时输出），
避免与「无 `relationLabel` 时无 `role`」判据冲突；其余实施顺序/断言补强见计划审查记录。

**代码审查（2026-12-27，子代理，`666823f..b5561aa`）**：结论「可交付」，无 Critical/Important；
3 条 Minor（selfMeld 恒真断言、缺自家「听」角标断言、陈旧注释）已修（`f2c0223`）。
最终验证：定向 4 文件 144 passed；客户端全量 2502 passed | 2 skipped（仅既有无关
`test/app-endpoint.test.ts` 失败）；lint 通过；build:h5 通过；真浏览器 e2e 未执行。
