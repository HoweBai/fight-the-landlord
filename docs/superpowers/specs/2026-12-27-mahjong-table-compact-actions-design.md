# 川麻牌桌：座位牌瘦身 + 居中操作条（方案 B · 72% 半透明面板）设计 spec

> 日期：2026-12-27。分支：`dev`。状态：已实现并通过独立代码审查（设计对抗审查见 §10；代码审查见 §11）。
> 依据：用户 2026-12-27 截图反馈与逐轮确认：
> · 座位牌头像/名称占宽大、牌内右侧留白浪费 → 选 **方案 A：去右侧 38h 留白 + 角标改骑上下沿 + 头像 38→30（156→116）**；
> · 出牌/胡/杠等操作按钮移到**手牌正上方居中**；
> · 按钮尺寸 **88×56**（基准 × hud）；
> · 背景选 **72% 半透明面板**；
> · 按钮显示时机选 **方案 B：选中 1 张手牌或存在胡/杠/报听选项时才显示操作条；有可选项时「出牌」以禁用占位显示**。
> Mock 参考：`docs/superpowers/demos/2026-12-27-mahjong-table-compact-compare.png`（主对比，方案 B 四态）、
> `2026-12-27-mahjong-playbar-size-compare.png`、`2026-12-27-mahjong-playbar-translucent-compare.png`。

## 1. 背景与问题

### 1.1 座位牌过宽、牌内右侧空白

- `MAHJONG_TOKENS_V21.seatPlateW = 156`，hud 最高 1.4 → 218×67 设计 px；构成 = 4 左距 + 38 头像 +
  6 间距 + 70 文本区 + **38 右侧角标安全留白**（缺/状态角标叠在牌内右上/右下角）。
- 小屏 `hud=1.4` 时右侧 53 设计 px 空白占牌宽约 24%；座位牌变宽同时把左右牌背/副露列
  （`sideBackLeft = outer + seatW + sideBackGap`）往中间推。

### 1.2 操作按钮在右下角纵列，离手牌远

- `MahjongPlayActions.vue`：出牌常驻右下（96×64h，x=W-12-96h，bottom=handBottom-16），胡/报听、杠在其上方
  竖排两槽（96×64h）。右下角被占满，操作按钮与手牌分离。
- 手牌顶到自家河下沿之间只有 54 设计 px 窄带，且被听牌带（320×45）与自家胡牌浮条（480×44）共用，
  `hud=1.4` 时按钮高 90px 无法塞入；因此居中操作条**复用决策带 `prompt` 的 560×122 槽位**
  （自家河中央、紧贴手牌上方，与决策带按相位互斥）。

### 1.3 出牌按钮当前显示时机

- 现行为：轮到我出牌（`playActionsVisible`）即渲染「出牌」，未选牌时禁用（opacity .5），选中恰好 1 张后启用；
  胡/杠/报听有选项才出现。
- 用户选择 **方案 B**：回合开始未选牌且无胡/杠/报听时**不显示**操作条（自家河完整可见）；选中 1 张后操作条出现
  「出牌」可用；有胡/杠/报听时回合开始即显示对应按钮，「出牌」以禁用占位显示（避免选牌时按钮跳动）。

## 2. 范围

**做**

- `apps/client/src/game/mahjong-layout-v21.ts`：token/锚点/角标/座位牌/操作条几何 + checks + 类型；
  - `seatPlateW 156→116`、`topPlateTop 76→84`、`sidePlateTop 260→290`、新增 `badgeOutY: 12`、
    `sideBackGap: 48`（替代字面量 44）、`playBtnW: 88`、`playBtnH: 56`、`playBtnGap: 8`；
    删除 `discardW/H/discardTop/playSlotGap`、`badgeOverhangTop/Bottom`、死 token `selfPlateTop`；
  - 角标改为骑上下沿（纵向溢出 12h / 牌内 6h），横向位置保持既有；
  - 移除 `discard` / `playSlots` 输出，新增 `playBar`（= `prompt` 矩形的别名）；
  - 删除基于 `discardW` 的 `hudByWidth` 宽度封顶（`hud = clamp(rawHud,1,1.4)`）；
  - 更新/新增 checks（含上浮手牌、侧牌列最小间隙）。
- `apps/client/src/components/table/mahjong/MahjongSeatChip.vue`：头像 38h→30h、右侧 padding 38h→6h
  （总内容宽 4+30+6+70+6=116h）；昵称/分数/字号/省略规则不变。
- `apps/client/src/components/table/mahjong/MahjongPlayActions.vue`：改为居中面板 + flex 单行按钮
  （胡/报听 → 杠 → 出牌），按钮 88×56h、字号 21h；72% 半透明面板（`rgba($ftl-color-mj-hub-core, 0.72)`
  + 金边 + 投影）；杠选择浮层向上弹出；根节点 `pointer-events: none`、按钮/浮层 `auto`。
- `apps/client/src/components/table/mahjong/MahjongBoard.vue`：
  - 方案 B 显示门控 `playBarVisible = playActionsVisible && (selected.length===1 || playHuOption !== null ||
    playGangOptions.length>0 || playTingTiles.length>0)`；
  - 向 PlayActions 传 `:bar-style="rectStyle(layout.playBar)"`；去掉 discard/playSlots 接线；
  - 注释同步。
- 测试：`mahjong-layout-v21.test.ts`、`mahjong-board.test.ts`、`mahjong-play-actions.test.ts`、
  `mahjong-seat-chip.test.ts`、必要的 skin 测试修正；源闸（无裸 1px/hex、无新动画/计时器）。
- 文档：主 mockup 已按最终几何（侧牌 290、顶牌 84、自家牌 532/599.2@hud1.4、牌背列 gap 48）重绘。

**不做**

- 不改协议/服务端/规则/结算/音效/语音/大厅/历史/admin/配置中心；
- 不改 2/3/5 人其它玩法牌桌与 `mahjong-layout(-v2/-v3).ts` 历史布局；
- 不改决策带（`MahjongDecisionTray.vue`）视觉与交互、听牌带、自家胡牌浮条位置与样式、座位 callout 组件；
- 不新增/修改素材、不新增 JS 计时器、不新增动画类；
- 不改手牌牌面尺寸、牌河尺寸、中央盘/河环几何；
- 不改变选中/取消/双击出牌等手牌交互语义与 Hub 文案；
- 不把「再点一次出牌」提示改成按钮文案，不改 trustee/托管遮罩行为。

## 3. 方案对比（已由用户裁决）

| 主题 | 备选 | 结论 |
|---|---|---|
| 座位牌 | A 去右侧留白 + 角标骑上下沿 + 头像 38→30（156→116）；B 仅缩头像/留白到 136；C 降 hud 上限 | 用户选 **A** |
| 按钮位置 | 右上方贴右横条；**居中复用决策带槽位**；严格居中但压缩环绕/手牌 | 用户选 **居中复用决策带槽位** |
| 按钮尺寸 | 96×64（原）；**88×56**；84×56 | 用户选 **88×56** |
| 面板背景 | 不透明 560×122；**72% 半透明**；无背景；紧凑底板 | 用户选 **72% 半透明** |
| 显示时机 | A 常驻禁用；**B 选牌/有可选动作才出现**；C 只显示可用 | 用户选 **B**（触发项含胡/杠/报听） |

## 4. 决策表

| # | 决策 | 依据 / 后果 |
|---|---|---|
| D1 | **座位牌尺寸**：`seatPlateW: 156→116`（×hud），高仍 `48h`。内容 = 左 padding 4h + 头像 30h + gap 6h + 信息区 70h + 右 padding 6h = 116h；`MahjongSeatChip` 同步 padding-right `38px→6px`、avatar-box `38px→30px`（圆角 10h、字 18h 不变）、昵称 15h/分数 12h/省略规则不变 | 手机 hud1.4 时 218→162.4（−26%）；文本区仍 70h，昵称截断不变；左右牌背/副露列按 `outer+seatW+sideBackGap` 外移（base 40−4=36、hud1.4 约 52 设计 px） |
| D2 | **角标骑上下沿**：新增 token `badgeOutY: 12`（×hud）。缺/庄 `top = plate.top - 12h`（牌外 12h、牌内 6h，badgeH=18h）；状态/托 `top = plate.bottom - 6h`（牌内 6h、牌外 12h）。横向保持既有：缺/状态 `x = plate.right - 36h + badgeOverhangRight(8)`（8 不乘 hud），庄/托 `x = plate.left - 4`（不乘 hud）。缺/状态靠右、庄/托靠左不变 | 消除右侧 38h 横向留白；角标只压住牌面上下沿 6h 条带，信息两行文本顶部 ≥8.5h，余量 ≥2.4h，不压昵称/分数 |
| D3 | **锚点联动**：`topPlateTop 76→84`（hud1.4 时顶部角标顶 = 84−16.8=67.2 > bar 64）；`sidePlateTop 260→290`（必须 ≥ 188+72h：`calloutTop` 底 = `184+60h`，右牌顶部角标顶 = `sidePlateTop−12h`，留 4 → h1.4 需 ≥288.8；取 290 留 5.2）；`selfPlateTop = handTop − handLift(10) − 4 − 12h − seatH`（底部角标底 = `handTop−14`，与选中上浮手牌顶 `handTop−10` 留 4）；`sideBackLeft = outer + seatW + sideBackGap(48)`（base 176：右 backs 右缘 1158 与 `calloutRight` 左缘 1162 留 4，hud1.4 留 50.4；左 backs 左缘 176 与 `calloutLeft` 右缘 168 留 8）；callout：`top.y = topPlateTop + seatH + 12h + 4`、`left.y = sidePlateTop + dy - 12h - 4 - calloutH`、`right.y = sidePlateTop + dy + seatH + 12h + 4`、`self` 不变 | 角标绝不撞 bar/上浮手牌/其他槽位/侧牌角标；四家 callout 与角标外沿留 4 gap；高屏 dy 仍随中线弹性；修正审查阻断 1 与高 2 |
| D4 | **操作条布局**：移除 `TableLayoutV21.discard`、`playSlots` 及 rects 中 `discard`/`playSlot1`/`playSlot2`；新增顶层 `playBar: Rect`，恒等于 `prompt`（560×122，left=FW/2−280，bottom=自家河下沿；base {387,454,560,122}）。`playBar` 不进入 `rects`（避免与 `prompt` 重复碰撞项）。删除 tokens `discardW/discardH/discardTop/playSlotGap`，新增 `playBtnW: 88`、`playBtnH: 56`、`playBtnGap: 8`；同步清理内部 `BaseLayout` 中的 discard/playSlots 字段 | 操作条与决策带同槽位、同尺寸，回合切换不跳动；与决策带按相位互斥（play vs claim/rob/exchange/lack）。布局不再输出按钮坐标，由组件内部 flex 居中（按钮数量随胡/杠/听变化） |
| D5 | **布局 checks 更新**：删除 `discard`/`playSlot*` 相关断言（与手牌间隙、贴右、贴底、步进、对齐）与 prompt 碰撞名单中 `discard/playSlot1/playSlot2`；新增：`playBar` 四值与 `prompt` 相等且不在 `rects`；`playBar` 水平居中、尺寸 560×122；`3*playBtnW*hud + 2*playBtnGap ≤ promptW − 28`（gap 不乘 hud，与 CSS 一致）；`playBtnH*hud ≤ promptH − 8`；角标 vs `liftedHand = hand.top − handLift` 无相交；`rightBacks.right ≤ calloutRight.left − 4`、`leftBacks.left ≥ calloutLeft.right + 4`；更新 callout/selfPlate/badge 锚点断言 | 防止按钮在极端 hud 下溢出面板；防止底角标压选中上浮牌与侧牌列贴 callout；消除死几何；机械矩阵继续 400 例 + 256 例 HUD 矩阵全绿 |
| D6 | **去掉 discard 宽度封顶**：删除 `hudByWidth` 与 `maxHandHalf` 计算，`hudScale = clamp(rawHud, 1, 1.4)`（`rawHud` 守卫不变）。`mahjongHudScale` 不变 | 该封顶只为保证旧右下出牌不与 14 张手牌相撞；新操作条居中在 prompt 槽位（宽 560），与手牌无水平冲突。**注意**：旧 HUD 矩阵在 FW≈1334 帧被 `hudByWidth` 静默钳到 1.32531，删 cap 后 1334 帧真正以 1.4 参与矩阵（审查发现 80 例会暴露 calloutTop×右牌角标，已由 D3 sidePlateTop=290 修复）；实现必须以保证 400+256 矩阵与新 `1334×750 {hudScale:1.4}` 全绿为准 |
| D7 | **PlayActions 组件**：props 改为 `barStyle`（替代 discardStyle/slot1Style/slot2Style）；根 `.mj-play` 用 style 定位为 560×122 面板：`background: rgba($ftl-color-mj-hub-core, .72)`、`border: $ftl-hairline solid rgba($ftl-color-mj-gold, .55)`、`border-radius: calc(16px * var(--mj-u,1))`、`box-shadow: 0 calc(8px*var(--mj-u,1)) calc(24px*var(--mj-u,1)) rgba(0,0,0,.45)`、`overflow: visible`、`pointer-events: none`；内部 `.mj-play__row` flex 居中、gap `8px * u`（不乘 hs）；按钮 88×56h、字号 21h、圆角 12h、3D 底边 4h、**保留 `gap: calc(4px * u * hs)`**（杠+数字角标需要），肤**色/渐变与现有一致**、`pointer-events:auto`；DOM 顺序 胡/报听（`data-slot="hu"|"ting"`）→ 杠（`data-slot="gang"`）→ 出牌（`.mj-play__discard`，始终渲染，未选中/多选 disabled）。`[disabled]` opacity .5 不变。杠选择浮层 `position:absolute; bottom: calc(100% + 8px*var(--mj-u,1)); left:50%; transform: translateX(-50%)`，宽度 190u*hs 与 item 样式不变，`pointer-events:auto; z-index:1` | 72% 半透明用 hub-core（深漆底 `#0f3a30`）而非 lacquer（`#14523f` 与绒面近色，72% 几乎不可见）；面板沿用决策带圆角/金边/阴影语言；按钮顺序与旧竖列语义等价（出牌主按钮最右）；浮层向上弹，多杠时短暂覆盖中央盘与左右河内缘（z4 高于河 z1、hub 无 z），不撞按钮/bar（bar z5）/顶部区域 |
| D8 | **Board 显示门控（方案 B）**：新增 `playBarVisible = playActionsVisible && (selected.value.length === 1 || playHuOption.value !== null || playGangOptions.value.length > 0 || playTingTiles.value.length > 0)`；模板 `v-if="playBarVisible"`，`:bar-style="rectStyle(layout.playBar)"`。`playActionsVisible` 原有 busy/trustee/结算/interactive 条件保留。选中 1 张被取消 → 条隐藏（有胡/杠/报听时仍显示占位）；胡/杠/报听存在但未选牌 → 条显示且「出牌」禁用占位（报听按钮在未选合法牌时 disabled，选中合法牌后启用） | 回合开始未选牌（无任何选项）时不遮挡自家河；选牌后条出现「出牌」直接可用；SX 报听入口回合开始仍可见（既有 `data-slot="ting"` 测试继续成立）；选项状态行按钮数稳定不跳动；组件渲染时始终含「出牌」 |
| D9 | **交互与层叠边界**：操作条与决策带按相位互斥（`play` vs claim/rob/exchange/lack）；`playBarVisible` 需要 `props.interactive && !myTrustee`（沿用现状，托管时不显示）；根节点 `pointer-events:none`，点击穿透到河流/底层，按钮与浮层 `auto`；z-index 4（与决策带同层，不同时出现）；选中上浮手牌 z-index 10 在 `.mj__hand` 内层叠，面板底 576 与手牌顶 630 不相交 | 不遮挡点击；杠浮层在 `.mj-play` 层叠上下文内绘制于按钮之上、中央盘（无 z-index）之上；听牌带/自家胡牌浮条在 y 580..624，与面板底 576 留 4 gap 不受影响 |
| D10 | **测试同步**：布局测试重写 base 1334×750、HUD 1623×750 hud1.4 锚点与角标契约；删除/替换 widthCap 与 discard/playSlots 用例；删除源码 needle `playSlots 未随 discard 上移`；重写「座位牌信息区安全边」用例为纵向 6h 侵入 vs 文本 ≥8.5h + 新 padding 6h/40h 口径；保留 400 例与 256 例 HUD 矩阵并加 `1334×750 {hudScale:1.4}` 矩阵、playBar/按钮 fit/上浮手牌/侧牌列间隙 checks；Board 测试覆盖：`:1023` 未选无条→选中出现、`:1782-1822`/`:1824-1853` 响应式断言改 `.mj-play` 对 `layout.playBar`、`:1855-1879` playSlots 用例重写为新操作条、`:2137-2165` 未选牌时 `findComponent(MahjongPlayActions)` 不存在、`:2249-2275` SX 报听未选仍显示 `data-slot="ting"`、`:2301+` xlch_hz 选中后出牌、外加取消选中隐藏/busy 禁用/胡杠未选占位；PlayActions 测试改 barStyle、按钮 DOM 顺序、尺寸源码闸（88/56/21、rgba hub-core .72、gold .55、radius 16、pointer-events、overflow visible、浮层 bottom 100% 居中）与向上浮层几何模型（`picker top = bar.top − 8u − pickerH ≥ 0`、水平不越画布）；SeatChip 测试更新 30h/6h padding | 防止假绿：几何用数值断言，显示时机用 DOM 存在性 + disabled，样式用源码规则断言 |
| D11 | **不动清单**：协议/服务端/规则/结算/音效/语音/大厅/历史/admin/其它玩法牌桌/历史布局文件/决策带/听牌带/胡牌浮条/手牌与牌河尺寸/动画与计时器均不改；`calloutSelf` 盒与上浮手牌 4px 重叠为既有现象，不在本片处理 | 范围控制；纯客户端展示层切片 |

## 5. 实现设计

### 5.1 布局（`mahjong-layout-v21.ts`）

- Tokens 变更：`seatPlateW 156→116`、`topPlateTop 76→84`、`sidePlateTop 260→290`；新增
  `badgeOutY: 12`、`sideBackGap: 48`、`playBtnW: 88`、`playBtnH: 56`、`playBtnGap: 8`；删除 `discardW`、
  `discardH`、`discardTop`、`playSlotGap`、`badgeOverhangTop`、`badgeOverhangBottom`、`selfPlateTop`（死 token）；
  保留 `badgeOverhangRight: 8`、`badgeW/H`、`sideBadgeW`、`promptW/H`。
- hud：删除 `maxHandHalf`/`hudByWidth`；`const hudScale = clamp(rawHud, 1, T.hudMax)`。
- 座位牌：
  ```ts
  const seatW = T.seatPlateW * hudScale;   // 116h
  const seatH = T.seatPlateH * hudScale;
  const topPlate = rect(W - outer - seatW, T.topPlateTop, seatW, seatH);          // top 84
  const leftPlate = rect(outer, T.sidePlateTop + dy, seatW, seatH);               // top 290+dy
  const rightPlate = rect(W - outer - seatW, T.sidePlateTop + dy, seatW, seatH);
  const selfPlateTop = handTop - T.handLift - 4 - T.badgeOutY * hudScale - seatH; // base 556 / h1.4 532
  const selfPlate = rect(outer, selfPlateTop, seatW, seatH);
  ```
- 侧牌背/副露列：`sideBackLeft = outer + seatW + T.sideBackGap`（48）；`leftMeldX = sideBackLeft + sideBackW + 4`；
  右镜像；checks 同步 `outer + seatW + T.sideBackGap`。
- 角标：
  ```ts
  const outY = T.badgeOutY * hudScale;     // 12h
  const topY = (plate: Rect) => plate.top - outY;                       // 牌内 6h（badgeH 18h）
  const bottomY = (plate: Rect) => plate.top + plate.height - (badgeH - outY); // = bottom + outY - badgeH
  const rightX = (plate: Rect) => plate.right - badgeW + T.badgeOverhangRight;
  const makeBadges = (plate: Rect) => ({
    lack: rect(rightX(plate), topY(plate), badgeW, badgeH),
    status: rect(rightX(plate), bottomY(plate), badgeW, badgeH),
    dealer: rect(plate.left - 4, topY(plate), sideBadgeW, badgeH),
    trustee: rect(plate.left - 4, bottomY(plate), sideBadgeW, badgeH),
  });
  ```
- callouts：
  ```ts
  top: rect(W - outer - 8 - calloutW, T.topPlateTop + seatH + outY + 4, calloutW, calloutH),
  left: rect(outer + 4, T.sidePlateTop + dy - outY - 4 - calloutH, calloutW, calloutH),
  right: rect(W - outer - 8 - calloutW, T.sidePlateTop + dy + seatH + outY + 4, calloutW, calloutH),
  self: 不变，
  ```
- 操作条：`const playBar = prompt;` `TableLayoutV21` 新增 `playBar: Rect`，删除 `discard`/`playSlots`；
  `rects` 不加 `playBar`；`BaseLayout` 同步删除 discard/playSlots 字段。
- checks 更新：
  - 删除 prompt 碰撞名单 `discard/playSlot1/playSlot2`；删除 `discard×hand`、`discard 未贴右`、`playSlots 未贴右`、
    `discard 未贴底组`、`playSlots x 未对齐`、`playSlots 未随 discard 上移`；
  - 新增/更新：
    ```ts
    // playBar
    if (!near(playBar.left, prompt.left) || !near(playBar.top, prompt.top) ||
        !near(playBar.width, prompt.width) || !near(playBar.height, prompt.height)) checks.push('playBar 未对齐 prompt');
    if (!near(playBar.left + playBar.width / 2, FW / 2)) checks.push('playBar 未水平居中');
    if (!near(playBar.width, T.promptW) || !near(playBar.height, T.promptH)) checks.push('playBar 尺寸异常');
    if (3 * T.playBtnW * hudScale + 2 * T.playBtnGap > T.promptW - 28) checks.push('操作条按钮行超出面板');
    if (T.playBtnH * hudScale > T.promptH - 8) checks.push('操作条按钮高度超出面板');
    // 角标 vs 选中上浮手牌
    const liftedHand = rect(hand.left, hand.top - T.handLift, hand.width, hand.height);
    // 在 cornerBadges 循环内：if (hit(badge, liftedHand)) checks.push(`cornerBadge ${side}.${slot}×上浮手牌 相交`);
    // 侧牌列与侧 callout 最小间隙
    if (right(rightBacks) > callouts.right.left - 4 + 0.01) checks.push('rightBacks 距 calloutRight 不足 4');
    if (leftBacks.left < right(callouts.left) + 4 - 0.01) checks.push('leftBacks 距 calloutLeft 不足 4');
    ```
  - 更新：`calloutTop 未贴顶` → `T.topPlateTop + seatH + outY + 4`；`calloutLeft 未随中线弹性` →
    `T.sidePlateTop + dy - outY - 4 - calloutH`；`calloutRight 未随中线弹性` →
    `T.sidePlateTop + dy + seatH + outY + 4`；`selfPlate 未贴底组` →
    `bottom(selfPlate) === handTop - T.handLift - 4 - outY`（底部角标底 = `handTop - handLift - 4`）；
    `leftBacks/rightBacks 未贴（左/右）列` 用 `outer + seatW + T.sideBackGap`。
- 输出：`TableLayoutV21` 去掉 `discard`/`playSlots`，加 `playBar: Rect`；返回对象加 `playBar`。

### 5.2 `MahjongSeatChip.vue`

- `.mj-chip` padding：`4h 6h 4h 4h`（原 `4h 38h 4h 4h`）。
- `.mj-chip__avatar-box`：宽高 `30px * u * hs`（原 38px）；`border-radius` 仍 `10px`。
- `.mj-chip__avatar-char`：`18px` 不变（30h 内居中）。
- 文件头注释同步（去「右侧 38h padding 为角标安全区」）。
- 其余不变（name/score/nameline/主题色/active/winner/out）。

### 5.3 `MahjongPlayActions.vue`

- props：
  ```ts
  barStyle: CSSProperties;
  u?: number; hud?: number; busy?: boolean; selectedCount?: number;
  huOption?: MahjongClaimOption | null; gangOptions?: MahjongClaimOption[];
  tingOptions?: readonly Tile[]; tingTile?: Tile | null;
  ```
  （删除 `discardStyle`/`slot1Style`/`slot2Style`。）
- 模板：
  ```html
  <view class="mj-play" :style="barStyle">
    <view class="mj-play__row">
      <view v-if="huOption" class="mj-play__slot" data-slot="hu">
        <button class="mj-play__btn mj-play__slot-action mj-play__slot-action--primary mj-play__slot-action--hu" ...>胡</button>
      </view>
      <view v-else-if="tingOptions.length > 0" class="mj-play__slot" data-slot="ting">
        <button class="mj-play__btn mj-play__slot-action mj-play__slot-action--primary mj-play__slot-action--ting" ...>报听</button>
      </view>
      <view v-if="gangOptions.length > 0" class="mj-play__slot" data-slot="gang">
        <button class="mj-play__btn mj-play__slot-action mj-play__slot-action--gang" ...>…</button>
        <view v-if="gangOpen && gangOptions.length > 1" class="mj-play__gang-picker">…</view>
      </view>
      <button class="mj-play__btn mj-play__discard" :disabled="busy || selectedCount !== 1" @click="onDiscard">出牌</button>
    </view>
  </view>
  ```
- 样式要点（全部走 `--mj-u`/`--mj-hs` token，无裸 hex/1px）：
  ```scss
  .mj-play {
    box-sizing: border-box;
    z-index: 4;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: visible;
    border: $ftl-hairline solid rgba($ftl-color-mj-gold, .55);
    border-radius: calc(16px * var(--mj-u, 1));
    background: rgba($ftl-color-mj-hub-core, .72);
    box-shadow: 0 calc(8px * var(--mj-u, 1)) calc(24px * var(--mj-u, 1)) rgba(0, 0, 0, .45);
    pointer-events: none;
  }
  .mj-play__row { display: flex; align-items: center; justify-content: center; gap: calc(8px * var(--mj-u, 1)); width: 100%; height: 100%; }
  .mj-play__slot { position: relative; flex: 0 0 auto; width: calc(88px * var(--mj-u, 1) * var(--mj-hs, 1)); height: calc(56px * var(--mj-u, 1) * var(--mj-hs, 1)); pointer-events: none; }
  .mj-play__btn { @include ftl-btn; box-sizing: border-box; pointer-events: auto; display: flex; align-items: center; justify-content: center; gap: calc(4px * var(--mj-u, 1) * var(--mj-hs, 1)); width: calc(88px * var(--mj-u, 1) * var(--mj-hs, 1)); height: calc(56px * var(--mj-u, 1) * var(--mj-hs, 1)); min-height: 0; padding: 0; border: $ftl-hairline solid $ftl-color-mj-border; border-radius: calc(12px * var(--mj-u, 1) * var(--mj-hs, 1)); background: rgba($ftl-color-mj-lacquer, .92); color: $ftl-color-mj-cream; font-size: calc(21px * var(--mj-u, 1) * var(--mj-hs, 1)); font-weight: 800; line-height: 1; box-shadow: 0 calc(4px * var(--mj-u, 1) * var(--mj-hs, 1)) 0 $ftl-color-mj-border; }
  .mj-play__slot-action { width: 100%; height: 100%; }
  .mj-play__btn[disabled] { opacity: 0.5; }
  /* 渐变/描边/文字色沿用原 .mj-play__discard / --primary / --gang / __sub / __gang-picker / __gang-item 规则 */
  .mj-play__gang-picker {
    position: absolute; bottom: calc(100% + 8px * var(--mj-u, 1)); left: 50%;
    transform: translateX(-50%); /* width/其它不变 */ pointer-events: auto; z-index: 1;
  }
  ```
  按钮顺序 DOM = 胡/报听、杠、出牌。
- 行为：`onDiscard/onHu/onGangClick/pickGang/onTing` 逻辑不变；`watch(gangSignature)` 关浮层不变。

### 5.4 `MahjongBoard.vue`

- 替换 `playActionsVisible` 在模板中的使用为 `playBarVisible`：
  ```ts
  const playBarVisible = computed(
    () =>
      playActionsVisible.value &&
      (selected.value.length === 1 ||
        playHuOption.value !== null ||
        playGangOptions.value.length > 0 ||
        playTingTiles.value.length > 0),
  );
  ```
- 模板：
  ```html
  <MahjongPlayActions
    v-if="playBarVisible"
    :u="layout.u"
    :hud="layout.hud"
    :bar-style="rectStyle(layout.playBar)"
    :busy="busy"
    :selected-count="selected.length"
    :hu-option="playHuOption"
    :gang-options="playGangOptions"
    :ting-options="playTingTiles"
    :ting-tile="selectedTingTile"
    @discard="onPlayDiscard" @hu="onPlayHu" @gang="onPlayGang" @ting="onPlayTing"
  />
  ```
- 文件头注释与分区注释更新（不再写「出牌常驻右下 + 胡杠侧栏槽」；`MjPlayActions` 风格说明同步）。

## 6. 测试判据

- 布局：
  - 400 例矩阵（25 画布 × 16 态，hud=1）checks 全空；256 例 HUD 矩阵 checks 全空；
    新增 `1334×750 {hudScale:1.4}` × 16 态 checks 全空（真正覆盖 1334 帧 hud1.4，不再被旧 widthCap 钳制）；
  - base 1334×750（hud=1）精确值：
    `seatPlates.top {left:1206, top:84, width:116, height:48}`；
    `seatPlates.left {12, 290, 116, 48}`、`seatPlates.right {1206, 290, 116, 48}`；
    `seatPlates.self {12, 556, 116, 48}`；
    `playBar = prompt = {left:387, top:454, width:560, height:122}`，且 `'discard' in l === false`、
    `'playSlots' in l === false`、`playBar` 不在 `l.rects`；
    badge：`top.lack {left:1294, top:72}`、`top.status {left:1294, top:126}`、
    `top.dealer {left:1202, top:72}`、`top.trustee {left:1202, top:126}`；
    `left.lack {left:100, top:278}`、`left.status {left:100, top:332}`、
    `left.dealer {left:8, top:278}`、`left.trustee {left:8, top:332}`；
    `right.lack {left:1294, top:278}`、`right.status {left:1294, top:332}`、
    `right.dealer {left:1202, top:278}`、`right.trustee {left:1202, top:332}`；
    `self.lack {left:100, top:544}`、`self.status {left:100, top:598}`、
    `self.dealer {left:8, top:544}`、`self.trustee {left:8, top:598}`；
    callouts：top `{1162,148,152,96}`、left `{16,178,152,96}`、right `{1162,354,152,96}`、
    self `{427,580,480,44}`；bannerAnchors：top `{1238,196}`、left `{92,226}`、right `{1238,402}`、
    self `{667,602}`；
    backs：left `left=176`（`12+116+48`）、right 右缘 `1158`、pitch 22；melds.left `left=210.34`；
  - hud1.4 1623.076923×750：`seatW=162.4`、`seatH=67.2`；`topPlate.left=1448.676923`、`top=84`；
    `leftPlate/rightPlate.top=290`；`selfPlate.top=532`（`630−10−4−16.8−67.2`）；
    `outY=16.8`、`badgeH−outY=8.4`、`badgeW=50.4`；
    `top.lack {left:1568.676923, top:67.2}`、`top.status top=142.8`、`top.dealer {left:1444.676923, top:67.2}`；
    `left.lack {132, 273.2}`、`left.status top=348.8`、`left.dealer {8, 273.2}`；
    `self.lack top=515.2`、`self.status top=590.8`；
    callouts top 172 / left 173.2 / right 378 / self 580；
    backs `left=222.4`、`leftMeldX=256.74`；
  - 1334×750 传 `hudScale:1.4` → `l.hud === 1.4`（不再钳 1.32531），checks 空；
  - 角标仅允许覆盖自己座位牌，且不撞任何其它 solid / callout / bar / 上浮手牌；侧牌列距侧 callout ≥4；
    按钮 fit checks 在 hud=1/1.4 通过。
- SeatChip：头像 30px、padding-right 6px（源码规则断言无 38px 留白）；昵称/分数规则不变。
- PlayActions：根 `.mj-play` style 含 barStyle 四值；DOM 按钮顺序「胡/报听 → 杠 → 出牌」；出牌始终渲染且未选/多选 disabled；胡/杠/多杠/报听 emit 行为不变；源码闸断言面板 rgba($ftl-color-mj-hub-core, .72)、金边 .55、radius 16u、按钮 88/56/21、保留 gap 4u*hs、根 pointer-events none + overflow visible、按钮/浮层 auto、浮层 bottom:100% + translateX(-50%)；无裸色值/1px/新动画；向上浮层几何模型：对多视口 picker `top = bar.top − 8u − pickerH ≥ 0`、水平不越画布。
- Board：
  - play 我回合未选牌且无胡/杠/报听：`.mj-play` 不存在；点选一张手牌 → `.mj-play` 出现，根 style 等于 `layout.playBar` 四值，`.mj-play__discard` 启用可点击 emit discard；
  - 再次点击取消选中（同牌 >400ms）→ 操作条消失；双击仍在 400ms 内直接 discard；
  - 胡/杠/报听可用未选牌：`.mj-play` 立即显示，胡/杠/报听按各自 disabled 逻辑渲染，「出牌」disabled；选中 1 张后「出牌」启用；SX `declareTingTiles` 未选牌时 `data-slot="ting"` 仍存在；
  - busy：按钮全禁用不 emit；等待他人/claim/rob/exchange/lack/托管：`.mj-play` 不存在；
  - 自摸胡/单杠/多杠/报听 emit 与现状一致；响应式 DOM style 断言改查 `.mj-play`（`layout.playBar`）；
  - 既有用例逐项核对：`:1023`、`:1782-1822`、`:1824-1853`、`:1855-1879`、`:2137-2165`、`:2249-2275`、`:2301+`（xlch_hz 选中后出牌）。

## 7. 错误处理与边界

- hud 非法值（NaN/±Infinity/0/负/字符串）→ 1（既有守卫）；`clamp` 后 ≤1.4。
- 选中数量 Play 阶段只可能是 0/1；多选（exchange 等）不显示操作条。
- 无胡/杠/报听时选牌时操作条出现/消失不产生额外计时器或动画；不新增 `animation`。
- 杠选择浮层仅在多杠（≥2）点击后显示，点击选项后关闭；选项变化自动关闭（既有 watch）；浮层向上弹出，
  多杠时短暂覆盖中央盘与左右河内缘，视为可接受临时层（不越画布顶、不撞 bar）。
- 摸一打一（xlch drawOnly）选中仅摸牌、双击/按钮出牌语义不变。
- 自家胡后（血流）继续回合：若胡牌浮条与操作条同时存在，浮条在 y 580..624 居中带、操作条面板底 576，互不相交。
- `calloutSelf` 盒与上浮手牌 4px 重叠为既有现象（本次不改 calloutSelf）；本片新增的角标检查已避开上浮手牌。

## 8. 风险

- 布局矩阵：seatPlateW/topPlateTop/sidePlateTop/badge/sideBackGap 全面改动；实现后必须跑通 400 例 + 256 例
  HUD 矩阵 + 新增 `1334×750 {hudScale:1.4}` 矩阵与精确锚点；如仍有报错，按矩阵报错微调（并记录偏离）。
- 删除 hud 宽度封顶后 1334 帧第一次真正以 hud=1.4 进入矩阵；已通过把 `sidePlateTop` 提到 290 解决
  calloutTop×右牌角标，其他潜在碰撞以矩阵为准。
- 方案 B 依赖 `selected` 状态即时更新；已列「取消选中隐藏」「busy 保持显示禁用」「胡/杠/报听未选占位」测试。
- 72% 半透明用 `hub-core` 而非 `lacquer`（后者与绒面近色会看不出面板）；skin 测试允许 token。
- 主 mockup 已按最终几何（侧牌 290、顶牌 84、自家牌上移含 handLift、牌背列 gap 48）重绘；如实现中微调锚点需同步 mockup。

## 9. 涉及文件

- `apps/client/src/game/mahjong-layout-v21.ts`
- `apps/client/src/components/table/mahjong/MahjongSeatChip.vue`
- `apps/client/src/components/table/mahjong/MahjongPlayActions.vue`
- `apps/client/src/components/table/mahjong/MahjongBoard.vue`
- `apps/client/test/mahjong-layout-v21.test.ts`
- `apps/client/test/mahjong-board.test.ts`
- `apps/client/test/mahjong-play-actions.test.ts`
- `apps/client/test/mahjong-seat-chip.test.ts`
- （可能）`apps/client/test/mahjong-skin.test.ts` 等源码闸测试

## 10. 审查记录（独立设计对抗审查 · 2026-12-27）

审查方式：独立子代理攻击设计（几何矩阵、方案 B 边界、API/测试、源码闸）。结论与处置：

| 级别 | 发现 | 处置 |
|---|---|---|
| 阻断 | 1. `calloutTop`（底 184+60h）在高 hud 下与右座位牌顶部角标（顶 `sidePlateTop−12h`）相交；h=1.4 需 `sidePlateTop ≥ 288.8` | 采纳：`sidePlateTop 290`（留 5.2 gap）；D3/§5.1/§6 同步；mockup 同步 |
| 高 | 2. `selfPlate` 未考虑选中手牌上浮 `handLift=10`，底部角标压住上浮手牌（hud>~1.1 时重叠 6px） | 采纳：`selfPlateTop = handTop − handLift − 4 − 12h − seatH`（base 556 / h1.4 532），新增角标×上浮手牌 check |
| 高 | 3. 方案 B 门控漏 `playTingTiles`，SX 报听回合开始消失且既有测试失败 | 采纳：`playBarVisible` 加入 `playTingTiles.length > 0`（与胡/杠一致显示占位/禁用） |
| 低 | 4. §6 数值错误（topPlate.left、旧 backs 数值）、D1 外移方向/量表述、Board 断言应绑 `.mj-play`、D6 关于矩阵已验证的表述不实 | 已全部修正：§6 新精确值；D1 改为按 seatW 外移量（并引入 sideBackGap 48）；Board 测试绑 `.mj-play`；D6/§8 如实说明旧矩阵被钳制、实现须以新矩阵全绿为准 |
| 低 | 5. 测试清单不全/假绿（源码 needle `playSlots 未随 discard 上移`、信息区安全边旧公式、Board 多处用例、PlayActions 浮层几何模型、浮层 auto/overflow visible） | 已纳入 D10/§6 测试判据与计划 Task 1/3/4 |
| 低 | 6. CSS 细节：gap 是否乘 hud 不一致、按钮漏 `gap`、死 token `selfPlateTop`、注释残留、`playBar` 不进 rects/旧字段删除需断言 | 已统一：gap 不乘 hud 且检查同步；按钮保留 `gap 4u*hs`；删除死 token 并同步注释；D4/D5/D10 显式断言 |
| 低 | 7. 杠浮层实际会临时盖住 hub 与左右河内缘，描述不实 | 已在 D7/§7 如实描述并定边界（不越画布顶、不撞 bar） |
| 低 | 8. `calloutSelf` 盒与上浮手牌 4px 重叠（既有） | 登记为本片不处理（D11/§7）；仅新增角标检查避开上浮手牌 |

审查自检确认成立项：新几何 + 修复后 400 矩阵/各 HUD 视口无碰撞；按钮 fit（3×88×1.4+2×8=385.6 ≤ 532、56×1.4=78.4 ≤ 114）；
方案 B 主体逻辑（取消选中、双击、busy、drawOnly、各相位/托管/结算门控）；z-index/pointer-events；源码闸 token 合法；
仓库仅 Board + 3 个测试消费 v21 布局。


## 11. 代码审查记录（独立代码审查 · 2026-12-27）

审查范围：`7d3a7ee..HEAD`（`c4d9d14` 座位牌瘦身 + `f200a71` 布局/操作条/Board 原子提交），对照本 spec 与实现计划。

| 级别 | 发现 | 处置 |
|---|---|---|
| Important 1 | 「座位牌信息区安全边」测试用硬编码常量自证（含 `9*scale - 6*scale ≥ 3*scale` 恒真断言），且 SeatChip 测试的 padding 正则会被 `gap: 6px` 误满足，无法守住角标不压文本 | 已修（`9da5918`）：测试改为解析 `MahjongSeatChip.vue` 真实 CSS（padding/gap/头像/字号/行高）+ 布局实际 `cornerBadges` rect 核算文本顶/底、头像顶与角标内沿余量、信息区宽 `70h−4px`；SeatChip 测试改为精确四值 padding 断言 |
| Minor 2 | padding 断言弱 | 同上修复（精确 `4h 6h 4h 4h`） |
| Minor 3 | Board `决策带 / 出牌侧栏槽` 注释残留 | 已改为「决策带 / 居中操作条」（`9da5918`） |
| Minor 4 | 源码 needle 缺 `playBar 未水平居中` / `playBar 尺寸异常` | 已补（`9da5918`） |
| Minor 5 | `playBar = prompt` 别名使三条 playBar checks 恒真 | 接受为防未来重构的回归护栏（当前无害；保持 spec D5 要求） |
| Minor 6 | hud1.4 角标只覆盖 left 公式 | 已补 top/right/self 精确字面断言（`9da5918`） |
| Minor 7 | picker 模型按 2 行（≤4 选项） | 保持（杠选项最多 4 项，2 行即最坏态；已在注释说明） |
| Minor 8 | 文档未回填状态/审查记录 | 本节回填；计划审查记录同步 |

审查自检通过项：D1-D11 几何精确值、选项 B 门控（含报听/托管/busy/取消选中）、PlayActions 样式与源码闸、SeatChip 尺寸与安全区、z-index/层叠、源闸（无裸 hex/1px/动画/计时器）、无旧字段消费方。

验证证据（实现提交后）：
- 定向：`mahjong-layout-v21`、`mahjong-play-actions`、`mahjong-board`、`mahjong-seat-chip`、`mahjong-skin` 共 160 例通过；
- 源码闸：`mahjong-skin` / `animations` / `source-boundary` 73 例通过；
- 类型检查：`vue-tsc --noEmit` 通过；
- 全量 client：`vitest run --exclude test/app-endpoint.test.ts` → 181 files / 2516 tests passed（2 skipped）；`test/app-endpoint.test.ts` 单跑失败为既有环境问题（导入 `scripts/build-app.mjs` SyntaxError，与本切片无引用关系）。
