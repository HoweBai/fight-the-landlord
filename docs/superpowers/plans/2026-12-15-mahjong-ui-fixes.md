# 麻将牌桌 UI 修复片 Implementation Plan

**Goal:** 按用户确认的三项产品裁决（关键 HUD 物理下限 / 无余额隐藏分数行 / 四色+标记+方位身份区分），
修复玩家视角审查 + 代码核对确认的全部真实 UI 缺陷，同时保持协议/服务端/规则/结算/admin/DB 与
v21 交互语义不变。

**Spec:** `docs/superpowers/specs/2026-12-15-mahjong-ui-fixes-design.md`（唯一真源 D1–D12 / §3 / §4 / §8）
**几何原型:** `docs/superpowers/specs/2026-12-15-mahjong-ui-fixes-geometry.mjs`（400 base + 256 hud = **656 例 ALL GREEN**，仅设计自洽证据；测试不得 import 它）

## Global Constraints

- **纯客户端**：只改 `apps/client` 的布局/组件/样式/测试；不改 `packages/protocol`、`packages/shared`、
  `packages/game-service`、`tools/conformance` 生产代码、admin、DB、规则/结算；`MahjongBoard` 交互语义/
  动画纪律/防泄漏/计时器纪律全部保留；不新增 JS 计时器、动画类、美术素材。
- **dist 前置**：任何 `apps/client test/lint/build` 前先 `pnpm -C packages/protocol build && pnpm -C packages/shared build`。
- **HUD 变量命名（阻断 B1）**：全部 HUD CSS 变量用 `--mj-hs*`（`--mj-hs`、`--mj-hs-hub`、`--mj-hs-tray`、
  `--mj-hs-lack`、`--mj-hs-soft`、`--mj-hs-bar`），**不得包含 `--mj-u` 子串**；`mahjong-skin`/`mahjong-hub`
  源码闸继续禁止 Hub 样式含 `--mj-u`；所有组件保留 `var(--mj-u` 用法。
- **无裸 hex / 裸 `1px` / 非法单位 / infinite**：新色值只进 `uni.scss` token；描边用 `$ftl-hairline`；
  `line-height` 无单位；不新增 infinite；新 token 进 `mahjong-skin.test.ts` 并做对比度 ≥4.5:1 静态测试。
- **HUD 模型（D1/D2/D11）**：
  - `mahjongHudScale(stageScale)`：非有限/0/负/字符串→1；否则 `clamp(1/k,1,1.4)`；
  - `mahjongTableLayoutV21(W,H,input?,options?: {hudScale?: number})`；布局内显式守卫
    `const raw=options?.hudScale; const hRaw=Number.isFinite(raw) ? clamp(raw as number,1,1.4) : 1`（字符串 '1.2'→1）；
    `widthCap=clamp((FW/2 - maxHandHalf - 8 - outer)/discardW,1,1.4)`，
    `maxHandHalf=(14*handTileW+13*tileGap+(drawnGap-tileGap))/2`；`h=min(hRaw,widthCap)`；
    输出 `hud: h`（raw；FW=1334 时 widthCap≈**1.32531**；1024×768 raw1.3027 未封顶）；
  - Tokens 改/增：`seatPlateW:156`（124→156）、`calloutH:96`（88→96）、`sideBadgeW:20`、`hudMax:1.4`；
    删除 `sideMeldXLeft`（改为派生 `leftMeldX=sideBackLeft+sideBackW+4`，base246.34）；
  - 几何公式按 spec D2：`seatW=156h,seatH=48h`；`sideBackLeft=12+seatW+44`（base212）；
    左右牌背/副露镜像；badges：lack/status `36h×18h`（右溢8/上溢6/下溢4固定），dealer/trustee
    `20h×18h` 在 `plate.left-4` / `y=top-6` 与 `y=bottom+4-18h`；callouts 宽152 高96：
    top y=`76+seatH+8`，left y=`260+dy-10-96`（base154），right y=`260+dy+seatH+8`，
    self y=`selfPlateTop-12-96`（base460）；discard/playSlots `96h×64h`、步进 `8+64h`；
    prompt `560×122` 不变；中央盘/四河/听牌带/手牌/副露/牌背牌面尺寸不变；
  - `CornerBadgeRectsV21` 增 `dealer/trustee`；frame checks 参数化全部新公式 + 四槽 pairwise +
    画布内 + 除自己牌外不撞实体 + 14张/四杠/最坏态；输出 bounds 覆盖四槽；
  - 新基准 16:9（hud=1）精确锚点按 spec §4.2 锁定（seatPlate 156×48、backs.x212、melds.x246.34、
    callout 96/154/316/460、badges 36×18 + dealer/trustee 20×18、discard/playSlots/环/手牌不变）。
- **组件 HUD 乘子表（D10）**：Board 根下发 `--mj-u:layout.u`、`--mj-hs:layout.hud`、
  `--mj-hs-hub:min(hud,1.15)`、`--mj-hs-tray:layout.hud`、`--mj-hs-lack:min(hud,1.2)`、
  `--mj-hs-soft:min(hud,1.15)`、`--mj-hs-bar:min(hud,1.3)`；所有 `var(--mj-hs*, 1)` 带兜底1；
  SeatChip 内部全乘 `--mj-u * --mj-hs`（含 nameline 行结构）；badges 字号13×hs；**Hub 只用 `--mj-hs-hub` 且样式严禁 `--mj-u`**；bar 用 `--mj-hs-bar`；
  DecisionTray/PlayActions 新增 `hud?: number` prop 默认1（Board 传 `layout.hud`；组件内 `safeHud=有限数?clamp(hud,1,1.4):1`）；
  SeatCallout **不加 hud prop**，chips 保持 base（tile 14/21*u、text 12*u、padding/gap*u），event 字号/padding 乘 `--mj-u * --mj-hs-soft`（cap1.15）；
  DecisionTray tile `scaled(n)=round2(n*u*cap)`（lack/lackWait cap1.2，其余1.4）；PlayActions tile `n*u*safeHud`；
  CSS 用对应 `--mj-hs*`；预算与真浏览器子 rect 门禁见 spec D10。
- **脚本/源码闸**：测试自建 fixtures 不 import `.mjs`；更新源码闸期望而不删判别力；无新计时器；
  组件保留 `anim-claim-pulse`/`anim-discard-land`/`anim-callout-pop`/`anim-decision-in` 等既有类。
- **提交**：每任务 TDD 红→绿→提交；提交末尾 `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。
- **全量验证通过后才 push dev / `bash scripts/deploy/deploy-dev.sh`**；临时 preview 不进 src、用完删除。

## Review Focus（实现对照）

1. **HUD 宽度封顶**：FW=1334 时 widthCap≈1.32531（断言 `toBeCloseTo(1.32531,4)` 或 `<=1.326`）；800×450/640×360/960×720/1000×1000/900×420 overlayWorst `discard.left≥hand.right+8`；1280×720 hud=1.042（16:9 非零回归是设计决定）；1334×750 hud=1；Board 根变量/组件 props 必须用 `layout.hud`（有效值，1.3253 而非 raw 1.4）。
2. **角标不遮字**：seatW=156h、SeatChip `padding-right:38h`、内容区仍 70h；`nameLine` 横向行结构（rel 14h+gap2h+name 54h；无 rel 时 name 满宽；7位分不截断）；dealer/trustee 20h×18h 在头像左角且不与 `.mj-chip__info` 水平相交；真浏览器 7 位分数+长昵称+四槽同显验证。
3. **组件 HUD 上限**：`--mj-hs-hub=1.15`（Hub 7字符省略态不溢出圆盘；**Hub 样式只含 `--mj-hs-hub`，严禁 `--mj-u`**；padding `0 4px*hs` 无裸1px）；`--mj-hs-soft=1.15`+slot96+event 横向 row；**Callout chips 保持 base 不乘 soft**（tile14/21*u、text12*u、padding/gap*u），最坏 active(row)+3 chips 2行 ≈86.8<96；`--mj-hs-lack=1.2`+head34 固定(+padding0)+**推荐标在圆钮内底部**（不溢出 560×122、不盖标题）；confirm 56×tray；exchange-row gap 固定 12u；claim/exchange 余量按 spec D10；真浏览器按子元素 rect 包含 + 子元素互不重叠门禁。
4. **听牌门控拆分**：`myTingVisible` 只控自己 `.mj__ting`/标签/弹层/tingCount；座位听角标用 `tingVisible && !isOut[seat] && !(isXlch && huInfos.some(h=>h.seat===seat)) && tingSeats.includes(seat)`；补「我胡/退场时他家听角标仍在、他家已胡隐藏、xzdd isOut、exchange/lack 全隐、loads.tingCount 随 myTingVisible」测试；`.mj__ting-label` 乘 `--mj-hs-soft`；drawn CSS 所有权归 Task2 实现+测试。
5. **HandBacks**：仅 `vertical && pitch >= 8 && shown>1` 分组，effStep 公式（结果 ≤pitch；异常钳≥4/退回 pitch），i>1 才 margin，首张无 margin；pitch=0/4/6、横排、亮牌、shown≤1 保持旧行为；revealed 用 background+inset box-shadow（无 border/padding，不改盒高）；总高≤原 rect 断言。
6. **PlayActions picker/Hub 指针**：picker `right:calc(100% + 8px * var(--mj-u, 1)); top:0; width:calc(190px * var(--mj-u, 1) * var(--mj-hs, 1))`；item `flex:0 0 calc(50% - 3px * var(--mj-u, 1) * var(--mj-hs, 1)); min-height:calc(40px * var(--mj-u, 1) * var(--mj-hs, 1))`（验证期 48→40，见 Task 4 记录）；padding/gap 乘 u*hs；允许覆盖右副露/牌背（z4>z1/2 opaque），不得与 calloutRight(z5)/手牌/画布外重叠（base/hud/窄帧算 + 真浏览器打开 picker 验证）；Hub 指针在圆盘内侧（top/bottom/left/right 2 设计px 内缩，无负偏移），尺寸/偏移仅乘 `--mj-hs-hub`。
7. **顶栏**：规则按钮 text「规则」、computed `rulesAria = compactRules ? '规则：'+compactRules : ''` 绑定 `:aria-label`、`v-if="compactRules"`、reset 样式 + `&::after{border:none}`；左组 min-width0/ellipsis；view=null（waitingForDeal）不渲染按钮；托管/更多胶囊。
8. **测试更新**：全部有判别力地更新到新基准/新样式（不能放宽成恒真）；CSS 断言用允许空白的 regex 且同时校验 `var(--mj-u` 与对应 `var(--mj-hs*`；对 null 分数、HandBacks margin、Hub 字号、Board/layout 锚点按下方「旧测试更新清单」执行；既有交互/动画/防泄漏测试保留。

---

### Task 1: 几何 / HUD 核心（`mahjong-layout-v21.ts` + 单测）

**Files:**
- Modify: `apps/client/src/game/mahjong-layout-v21.ts`
- Modify: `apps/client/test/mahjong-layout-v21.test.ts`

**Interfaces:**
- `MAHJONG_TABLE_TOKENS_V21`: `seatPlateW:156`、`calloutH:96`、`sideBadgeW:20`、`hudMax:1.4`；删除
  `sideMeldXLeft`（内部 `leftMeldX = outer + seatW + 44 + sideBackW + 4`）。
- `export interface TableLayoutOptionsV21 { hudScale?: number }`
- `export function mahjongHudScale(stageScale: number): number`：`Number.isFinite(k) && k>0 ? clamp(1/k,1,1.4) : 1`。
- `TableLayoutV21` 增 `hud: number`（layout 有效 hud）。
- `CornerBadgeRectsV21` 增 `dealer: Rect; trustee: Rect`。
- `mahjongTableLayoutV21(W,H,input?,options?: TableLayoutOptionsV21)`；`layoutFrame(FW,FH,input,h)` 内部
  `widthCap` 二次封顶（见 Global Constraints）；`layoutFrame` 返回 `hud`。
- 锚点公式见 spec §2 D2 与 §4.2；frame checks 更新：
  - 贴边：leftPlate.left=12、rightPlate.right=FW-12、selfPlate.left=12、topPlate.right=FW-12、
    calloutTop.right=FW-20、calloutLeft.left=16、calloutRight.right=FW-20、calloutSelf.left=16、
    leftBacks.left=`outer+seatW+44`、rightBacks.right=`FW-(outer+seatW+44)`、
    leftMelds.left=`leftMeldX`（有宽时）、rightMelds.right=`FW-leftMeldX`、discard/playSlots.right=FW-12；
  - 贴顶/底：topBacks.top=70、topPlate.top=76、calloutTop.top=`76+seatH+8`、topMeld.top=70、
    hand.bottom=FH-12、selfPlate.bottom=handTop-14、calloutSelf.bottom=selfPlateTop-12、
    discard.bottom=handBottom-16、ting.bandTop=handTop-50、selfMeld.bottom=hand.bottom；
  - 随 dy/中线：hubCy=353+dy、左右河 top=hubCy-sideRiverH/2、left/rightPlate.top=260+dy、
    left/rightBacks.top=128+dy、left/rightMelds.top=128+dy（有）、calloutLeft.top=`260+dy-10-96`、
    calloutRight.top=`260+dy+seatH+8`、sideBackPitch=22；
  - 其他：playSlots.x=discard.left、playSlot1.top=discard.top-(8+64h)、playSlot2.top=discard.top-2*(8+64h)；
    prompt/环间距/上下河/16:9 checks 按既有公式；cornerBadges：四槽 pairwise 不相交、画布内、
    除自己牌外不撞任何实体；
  - 输出 bounds：rects + 四槽 cornerBadges + badgeRect + bannerAnchors + ting.band + bar 输出。

**Test plan（`mahjong-layout-v21.test.ts`）:**
- 更新 base 1334×750 精确锚点：seatPlates.left `(12,260,156,48)`、right `(W-12-156,260,156,48)`、
  self `(12,568,156,48)`、top `(W-12-156,76,156,48)`；backs.left.x=212、backs.right 右缘=W-212；
  melds.left.x=246.34（mid 有副露）、melds.right 右缘=W-246.34；callout top `(W-172,132,152,96)`、
  left `(16,154,152,96)`、right `(W-172,316,152,96)`、self `(16,460,152,96)`；bannerAnchors 同步；
  cornerBadges base：lack/status 36×18 位置（top center y70/110? with h=1 plate top76: lack y70 x? plate.left+156-36+8=plate.right-28; status y76+48+4-18=110），
  dealer/trustee 20×18 位置（x=plate.left-4; dealer y=plate.top-6; trustee y=plate.top+48+4-18=plate.top+34）；
  discard/playSlots/hub/rivers/hand/ting 基准不变（discard W-108,658 96×64；slots 586/514 等）；
  prompt/河/听牌/手牌契约/19+N/防御归一原断言保留（锚点随新基准更新）；
- 新基准 16:9 逐值冻结（hud=1）全部上述值；
- HUD 测试：`mahjongHudScale` 全分支（含 NaN/±Infinity/0/负/字符串 '1.2'→1/越界）；layout `options.hudScale` 非法/字符串→1、
  越界夹取；测试约定**统一按物理视口调用 `layout(W,H,state,hudForViewport)`**；关键档：
  844×390 输出 plate≈113.6×34.9、badge 26.2×13.1、discard 69.9×46.6（`hud`=1.4——要测 1.4 必须用允许
  1.4 的帧如 844×390 或设计画布 1623.08×750，1334×750 会封顶1.32531）；1280×590/1024×768 plate≈156×48、
  discard96×64（1024 raw1.3027 未封顶）；1280×720 hud≈1.04218、plate156×48；800×450/640×360/960×720/
  1000×1000/900×420 FW=1334 档 hud≈**1.32531**（`toBeCloseTo(...,4)` 或 `<=1.326`）且 overlayWorst
  `discard.left ≥ hand.right+8`、checks=[]；1334×750/1920×1080/2400×1080 hud=1；
- 新矩阵：16 档 HUD 视口 × 16 态 = 256 例 `checks===[]`（测试自建 `hudViewports`/`STATES`，与原型
  400+256=656 例对齐；不 import 原型）；
- 四槽角标字段/rect/尺寸与 checks 断言（base + 844×390 hud1.4）；**行为矩阵强制 checks=[]**；
  源码守卫只锁定实现中实际存在的关键 check 文案（不硬塞无意义示例字符串）；
- **L2 保持每任务可全量绿**：Task1 同步更新 `mahjong-board.test.ts` 中硬编码到新基准的卡片锚点
  （如 `[data-badge]` 期望 left/top 公式、wide 264 等）且不改 Board 生产行为；Board 其它行为/顶栏/
  四槽/身份断言留 Task2。

**Steps:**
- [x] Step 0: dist 前置（`pnpm -C packages/protocol build && pnpm -C packages/shared build`）。
- [x] Step 1: 写/更新失败测试（红：旧实现无 hud/四槽、锚点不同）；同步更新 Board 测试中硬编码锚点。
- [x] Step 2: 跑红：`pnpm -C apps/client test -- mahjong-layout-v21 mahjong-board`。
- [x] Step 3: 实现 layout HUD/tokens/cornerBadges/checks/`mahjongHudScale`/options。
- [x] Step 4: 跑绿：`pnpm -C apps/client test -- mahjong-layout-v21 mahjong-board mahjong-claims` + `pnpm -C apps/client run lint` + 全量 client test 2073 passed / 2 skipped（146 files）；原型 656 ALL GREEN。
- [x] Step 5: Commit `feat(mahjong): HUD 物理下限几何 + 四槽角标/座位牌扩宽基准`。

---

### Task 2: Board 壳层 + 身份/角标/顶栏

**Files:**
- Modify: `apps/client/src/uni.scss`（4 个座位主题 token）
- Modify: `apps/client/src/components/table/mahjong/MahjongSeatChip.vue`
- Modify: `apps/client/src/components/table/mahjong/MahjongBoard.vue`（壳层/角标/顶栏/root vars/layout hud 接线）
- Tests: `apps/client/test/mahjong-board.test.ts`、`mahjong-seat-chip.test.ts`、`mahjong-skin.test.ts`（token 断言/对比度）、`ui-tokens.test.ts`（如涉及）

**Interfaces:**
- `MahjongSeatChip.vue`：
  - props 增 `side?: 'top'|'left'|'right'|'self'`、`relation?: '上'|'对'|'下'|null`、`relationLabel?: string`（aria-label 全称）；**不传 side 时不渲染 `mj-chip--side-*` 类**；`balance !== null` 才渲染 `.mj-chip__score`（无 score 时 info 垂直居中），金币场 `toLocaleString` 不变；
  - **模板信息区横向行结构**：
    ```html
    <view class="mj-chip__info">
      <view class="mj-chip__nameline">
        <text v-if="relation" class="mj-chip__rel" :aria-label="relationLabel">{{ relation }}</text>
        <text class="mj-chip__name">{{ name }}</text>
      </view>
      <text v-if="balance !== null" class="mj-chip__score">{{ scoreLabel }}</text>
    </view>
    ```
    CSS：`.mj-chip__nameline { display:flex; align-items:center; gap: calc(2px * var(--mj-u, 1) * var(--mj-hs, 1)); min-width:0; max-width:100%; }`；`.mj-chip__rel { flex:0 0 auto; max-width:calc(16px * var(--mj-u,1) * var(--mj-hs,1)); ... font-size:calc(14px * var(--mj-u,1) * var(--mj-hs,1)); }`；`.mj-chip__name { flex:1 1 auto; min-width:0; overflow:hidden; max-width:100%; text-overflow:ellipsis; white-space:nowrap; font-size:calc(15px * var(--mj-u,1) * var(--mj-hs,1)); font-weight:600; line-height:1.15; }`（无 rel 时 name 自动占满）；
  - CSS 尺寸：padding `4h 38h 4h 4h`、gap6h、avatar38h、score12h、radius12h 全部 `calc(Npx * var(--mj-u, 1) * var(--mj-hs, 1))`；侧色 token 用于 avatar `::after` box-shadow 环、chip 边框/方位字/底色；`.mj-chip--side-*` 写在 `--active-strong/--winner/--me` **之前**（active/winner 覆盖 root 边框/阴影但不改头像环；me 浅底+主题边框放在 side 之后、active/winner 之前）；`.mj-chip--active-strong`：highlight border + `box-shadow: 0 0 0 $ftl-hairline $ftl-color-mj-highlight, 0 0 16px rgba($ftl-color-mj-highlight,.85)`；`.mj-chip--winner`：gold border + `box-shadow: inset 0 0 0 $ftl-hairline rgba(gold,.45)`（无外发光）；`--active-line` 金边；保留 `--out`；无裸 hex/1px；无 animation/infinite。
- `uni.scss` 增 `$ftl-color-mj-seat-self:#8fe3d2;` `$ftl-color-mj-seat-right:#f2a07d;` `$ftl-color-mj-seat-top:#99c3ff;` `$ftl-color-mj-seat-left:#d8b4ff;`。
- `MahjongBoard.vue`：
  - 引入 `mahjongHudScale` / `mahjongTableLayoutV21` options；`const hudScale = computed(() => mahjongHudScale(canvas.value.scale));`；`layout = computed(() => mahjongTableLayoutV21(canvas.width, canvas.height, loads.value, { hudScale: hudScale.value }))`；
  - root `:style` 加 CSS 变量：`--mj-hs: layout.hud`、`--mj-hs-hub: Math.min(layout.hud,1.15)`、`--mj-hs-tray: layout.hud`、`--mj-hs-lack: Math.min(layout.hud,1.2)`、`--mj-hs-soft: Math.min(layout.hud,1.15)`、`--mj-hs-bar: Math.min(layout.hud,1.3)`（全部来自 **layout.hud**，非 raw stage hudScale）；
  - `badgesBySeat` 拆四槽：`statusText` 仅 `胡×N` / `听`；新增 `dealer:boolean`、`trustee:boolean`；模板渲染 4 个 `data-badge="${side}-lack|status|dealer|trustee"`，各自使用 `layout.cornerBadges[side].<slot>` rect；`dealer/trustee` 文本“庄/托”，class `mj__badge--dealer/trustee`；CSS `.mj__badge` font `calc(13px * var(--mj-u, 1) * var(--mj-hs, 1))`、radius 同步乘；`mj__badge--hu` 金渐变；`mj__badge--dealer` 金渐变；`mj__badge--trustee` 灰；`data-badge` 更新测试。
  - `chipProps`/模板：给 SeatChip 传 `:side="p.side"`、`relation`（side→上/对/下/self=null）、`relationLabel`（上家/对家/下家）；`nameOf` 保留。
  - 顶栏：模板 `.mj__bar-rules` 改 `<button type="button" class="mj__bar-rules" v-if="compactRules" :aria-label="rulesAria" @click="rulesOpen = true">规则</button>`（新增 `const rulesAria = computed(() => compactRules.value ? `规则：${compactRules.value}` : '');` 避免模板反引号）；CSS reset（background transparent、border `$ftl-hairline` 胶囊、padding、font `calc(16px * var(--mj-u, 1) * var(--mj-hs-bar, 1))`、min-height `calc(40px * var(--mj-u, 1) * var(--mj-hs-bar, 1))`、radius、`&::after{border:none}`）；标题/副标题/按钮字号/尺寸按 `--mj-hs-bar`（含 var 空格）；左组 min-width0、title/sub ellipsis/最大宽度防撞居中按钮；右侧托管/更多加边框/背景/圆角/最小高度；房间号保留；规则弹层不变。
  - 新增手牌 `.mj__hand :deep(.mj__hand-tile--drawn)` CSS（D7）；`tingVisible` 拆分 `myTingVisible`/座位 ting（按座位计算 hued：`isXlch && (view.huInfos??[]).some(h=>h.seat===seat)`）；`.mj__ting-label` font-size `calc(12px * var(--mj-u, 1) * var(--mj-hs-soft, 1))`；本任务实现+测试（Task3 不再保留模糊归属）。
  - 不用 `--mj-hud` 名字；新 CSS 变量均 `--mj-hs*`；所有 `var(--mj-hs*, 1)` 带兜底。
- Board/SeatChip/skin tests：更新 base anchors/style helpers（加入 hud 期望，见 spec §4.3）；新增 nameline 结构/rel/无 rel grid/长名省略/分数隐藏与0值/四色/mySeat≠0 旋转；四槽角标（庄/托常驻、胡/听不吞）；顶栏规则按钮文字/aria-label/v-if/view=null 不渲染/弹层；root vars（844×390 `--mj-hs:1.4`、hub/soft1.15、lack1.2、bar1.3；**800×450/960×720/1000×1000：`--mj-hs`=layout.hud≈1.32531 且传给子组件的 hud prop 同为 layout.hud（非1.4）**；1334×750 全1；1280×720 hs1.042）；ting 门控（我胡/退场时 `.mj__ting`/label 隐藏但 `[data-badge="top-status"]` 他家听仍在；他家已胡听隐藏；exchange/lack 全隐；loads.tingCount 随 myTingVisible）；`mahjong-skin.test.ts` 增 4 token 定义 + 对比度计算；SeatChip 断言改为同时含 `--mj-u` 与 `--mj-hs`（正则允许空白），null 分数改为 `.mj-chip__score` 不存在。

**Steps:**
- [x] Step 1: 写/更新失败测试（红：四槽/身份/顶栏/hud vars 缺失）。
- [x] Step 2: 跑红：`pnpm -C apps/client test -- mahjong-board mahjong-seat-chip mahjong-skin ui-tokens`。
- [x] Step 3: 实现 uni.scss/SeatChip/Board。
- [x] Step 4: 跑绿：上述测试 + `pnpm -C apps/client run lint`。
- [x] Step 5: Commit `feat(mahjong): HUD 接线 + 四槽角标/身份/顶栏降噪 + 听牌门控拆分`。

---

### Task 3: Hub / River / HandBacks / Callout / DecisionTray / PlayActions

**Files:**
- Modify: `MahjongHub.vue`、`MahjongRiver.vue`、`MahjongHandBacks.vue`、`MahjongSeatCallout.vue`、`MahjongDecisionTray.vue`、`MahjongPlayActions.vue`、`MahjongBoard.vue`（向 DecisionTray/PlayActions 传 `:hud="layout.hud"`；SeatCallout 不传 hud；手牌 drawn/ting 已在 Task2 完成）
- Tests: `mahjong-hub.test.ts`、`mahjong-river.test.ts`、`mahjong-hand-backs.test.ts`、`mahjong-seat-callout.test.ts`、`mahjong-decision-tray.test.ts`、`mahjong-play-actions.test.ts`、`mahjong-board.test.ts`（props/样式段）

**Interfaces / CSS：**
- `MahjongHub.vue`：模板顺序 `timer → status → wall → wall-label`；status 胶囊（font15 700 sheen、半透明 lacquer 底、`$ftl-hairline` border、**padding `0 calc(4px * var(--mj-hs-hub, 1))`（无裸 1px）**、radius、max-width100% 省略）；wall 30/800；timer13、label11；**全部 CSS 只用 `var(--mj-hs-hub, 1)`，样式/源码中严禁出现 `--mj-u` 子串**（Hub 外置 scale(layout.u) 由 Board hubStyle 承担）；pointer 移到圆盘内侧（top/bottom/left/right `calc(2px * var(--mj-hs-hub, 1))`，三角尺寸 `7px/10px * var(--mj-hs-hub, 1)`，无负偏移）；保留动画/flash/urgent/6字省略/endedText 优先/pointer 方向语义。
- `MahjongRiver.vue`：删除 `latestFilterStyle` 与模板内联 style；`.mj-river__tile--latest` 改 `outline: $ftl-hairline solid $ftl-color-mj-cream; outline-offset:0;` 无 filter/drop-shadow；保留 class+`anim-discard-land`。
- `MahjongHandBacks.vue`：分组仅在 `vertical && pitch >= 8 && shown>1`：`boundaries=Math.floor((shown-1)/3)`、`rawStep=((shown-1)*pitch - boundaries*8)/(shown-1)`、`effStep=rawStep>=4?rawStep:pitch`（总高≤原高）；模板 marginTop 仅 `i>1`（`effStep - tileH + (组首?8:0)`，组首 `(i-1)%3===0`）；横排/亮牌/`shown<=1`/`pitch<8` 保持旧 margin/0；`revealed` 根加 `.mj-backs--revealed`；CSS 该类只加 background/inset box-shadow/border-radius（无 border/padding/宽高变化）；保留 `dealNonce/tail/revealNonce` 逻辑与测试。
- `MahjongSeatCallout.vue`：**不加 hud prop**；event 改横向 row（`flex-direction: row; align-items: center; gap: calc(4px * var(--mj-u, 1) * var(--mj-hs-soft, 1))`）；event 字号/padding 乘 `--mj-u * --mj-hs-soft`（cap1.15）；**chips 保持 base 不乘 soft**：`scaled(n)=round2(n*props.u)`，chip text base 11→12px × `--mj-u`，chip padding/gap 只乘 `--mj-u`；chip 边框改 `rgba($ftl-color-mj-cream, .3)`；保持 active/chips 同显/DOM 顺序/动画/预算（最坏 active+sub+3 chips ≈86.8<96）。
- `MahjongDecisionTray.vue`：props 增 `hud?: number` 默认1（内部 `safeHud = Number.isFinite(hud) ? clamp(hud,1,1.4) : 1`）；`scaled(n)=round2(n*props.u*cap)`，cap 按 mode：lack/lackWait `min(safeHud,1.2)`，其余 `min(safeHud,1.4)`；CSS：根 padding `4px 14px`、gap `2px * var(--mj-u, 1)`；claim/exchange 用 `--mj-u * --mj-hs-tray`（btn height56/min-width84/font20/padding10、caption13、confirm height **56**/min-width116/font15/sub10、slots40×58、title17/subtitle12、**exchange-row gap 固定 `12px * var(--mj-u, 1)` 不乘 hs**）；lack/lackWait 用 `--mj-u * --mj-hs-lack`（title14、summary text11、tiles `scaled`、lack-btn 66×66/font26、rec11；**head height `calc(34px * var(--mj-u, 1))` 固定不乘 hs**；`.mj-tray--lack` padding-top/bottom 0；**`mj-tray__lack-rec` 移入圆钮内底部**：`top:auto; bottom: calc(4px * var(--mj-u, 1) * var(--mj-hs-lack, 1));`）；`.mj-tray__wait` 在 `.mj-tray--lack/.mj-tray--lackWait` 用 lack cap，其余 tray cap；保持所有模式文案/交互/emit/anim-decision-in/claim-pulse/背景不透明 ≥0.98。
- `MahjongPlayActions.vue`：props 增 `hud?: number` 默认1（内部 `safeHud=有限数?clamp(hud,1,1.4):1`）；`scaled(n)=round2(n*props.u*safeHud)`；CSS font22/sub12 用 `--mj-u * --mj-hs`；`.mj-play__gang-picker` 改 `right: calc(100% + 8px * var(--mj-u, 1)); top: 0; width: calc(190px * var(--mj-u, 1) * var(--mj-hs, 1)); padding/gap * var(--mj-u,1) * var(--mj-hs,1);`，item **`flex: 0 0 calc(50% - 3px * var(--mj-u, 1) * var(--mj-hs, 1)); min-height: calc(40px * var(--mj-u, 1) * var(--mj-hs, 1));`**（验证期修订 48→40，见 Task 4 记录） 且 padding/gap/font 乘 u*hs；保留 z-index4 root / pointer-events 规则；允许 popover 覆盖右副露/牌背（z4 高于 z1/2，不透明底），但不得与 calloutRight(z5)/手牌/画布外重叠（base/hud/窄帧公式算 + 真浏览器打开 picker 验证）；保持交互/多杠/关闭逻辑。
- `MahjongBoard.vue`：向 DecisionTray/PlayActions 传 `:hud="layout.hud"`（有效值）；不向 SeatCallout 传 hud；保留 root vars。
- Tests：组件测试更新并新增边界（Hub 顺序/新字号/`--mj-hs-hub`/严禁 `--mj-u` 子串/无负偏移 pointer/无裸1px；River 无 inline filter/cream outline/落桌动画；HandBacks 1..14/pitch0/4/6/首张无 margin/组缝/总高≤rect/亮牌底板无 border/padding/错峰；Callout event row/CSS soft1.15/chips base text12/无 hud prop/tile 不随 soft；DecisionTray 新 CSS 表达式/confirm56/head34/lack rec 内侧/hud tiles/mode caps/非法 hud→1/子元素预算；PlayActions picker 新位置/尺寸/flex-basis/hud tiles/非法 hud→1；Board 传 hud props，窄帧 800×450 等断言传 layout.hud=1.32531 而非 1.4）。

**Steps:**
- [x] Step 1: 写/更新失败测试（红）。
- [x] Step 2: 跑红：`pnpm -C apps/client test -- mahjong-hub mahjong-river mahjong-hand-backs mahjong-seat-callout mahjong-decision-tray mahjong-play-actions mahjong-board`。
- [x] Step 3: 实现 6 组件 + Board props（按 Interfaces）。
- [x] Step 4: 跑绿：上述 + `mahjong-skin animations ui-tokens` + `pnpm -C apps/client run lint`。
- [x] Step 5: Commit `feat(mahjong): UI 缺陷修复（Hub/River/手背/提示/决策带/操作区）`。

---

### Task 4: 全量验证 + 真浏览器截图 + 文档/交接/推送部署

**Files:**
- 临时（不进 src、仅 vue createApp、用完删除）：`apps/client/ui-fixes-preview.html` / `.ts`
- gitignored：`.superpowers/mahjong-ui-fixes/live-shoot.mjs` / `live-shots/*.png`
- 更新：`docs/superpowers/specs/2026-12-15-mahjong-ui-fixes-design.md`（如需）、本计划、
  `docs/superpowers/plans/deviation-ledger.md`、交接 `docs/superpowers/plans/2026-12-15-mahjong-ui-fixes-handoff.md`

**Steps / Verification:**
1. 独立代码审查：Task3 完成后派独立 reviewer 审 `3f0d9755..HEAD` diff 对照 spec/plan；Critical/Important 必修并补测试，复跑全量。
2. dist 前置 + 全量命令：`pnpm -C packages/protocol build && pnpm -C packages/shared build`；
   `pnpm -C apps/client test`、`pnpm -C apps/client run lint`、`packages/protocol test`、`packages/shared test`、
   `packages/game-service test`、`tools/conformance test && lint`、`pnpm -C apps/client build:h5`；
   原型 `node ...ui-fixes-geometry.mjs` → 656 ALL GREEN。
3. 真浏览器 preview（生产 `layoutMetrics` + Stage scale 复刻；fixture 覆盖 normal / claim / lack / exchange /
   ended + 四槽同显 + 7 位分数 + 长昵称 + xlch 多胡 chips（active+sub+3 chips+N）+ 多杠 picker 打开；
   balances=null 验证无分数行，再一档金币数值验证显示）：
   - 视口：844×390、1280×590、800×450、1280×720、1334×750、1024×768、1334×1000、2400×1080；
   - 测量前等待 ≥450ms 或经 CDP 注入 `animation:none!important;transition:none!important`（避免
     `anim-decision-in`/`anim-claim-pulse` 导致子 rect 抖动假红）；截图可另拍动画态；
   - 门禁：broken=0、控制台错误 0、无页面溢出；tray/callout 每个子元素 `getBoundingClientRect`
     完全包含在槽 rect 内且 tray/callout 子元素互不重叠（含 active+sub+3 chips、lack 推荐标与标题）；
     **Hub 按圆盘几何校验**：以 hub 中心为圆心、内半径 `width/2 - borderWidth`（留 1px 余量）
     检查每个非 flash/pointer 子元素四角距离 ≤ r（不能只比 160 方形槽）；源码断言顺序
     timer→status→wall→label；座位牌 `.mj-chip__info` rect 与右/左角标无交叠（含 7 位分/长名/四槽）；
     多杠 picker 打开时 rect 在画布内且不与 calloutRight/hand 重叠（允许覆盖 z1/2 右副露/牌背）；
     DOM rect 按 canvas scale/insets 折算与 layout 一致（≥0.5 物理 px）；HUD 物理尺寸达到 spec §3
     （844×390 plate≈113.6×34.9、discard≈69.9×46.6、badge≈26.2×13.1、800×450 plate≈124×38.1 等）；
     牌面/手牌/牌河/交环尺寸不变；Read 目视核对关键截图（含 844×390 小屏、1280×590、1334×750、
     2400×1080、claim/lack/exchange/ended/picker）。
   - 发现视觉/逻辑问题先修并补测试、删临时 preview、复跑全量与重拍，再继续。
4. 清理临时文件/进程；独立代码审查记录、验证记录写进本计划；更新 spec/台账/交接/记忆索引。
5. docs commit → 工作区干净 → `git push origin dev` → `bash scripts/deploy/deploy-dev.sh` → 记录 tag/部署结果；
   如部署后仅追加文档记录再补 docs commit + push。

---

## 旧测试更新清单（逐文件，H6）

- `mahjong-layout-v21.test.ts`：base 锚点 seatPlate124→156、backs.x180→212、melds.x214.34→246.34、
  calloutH88→96（top132/left154/right316/self460）、badge base 36×18 + 新 dealer/trustee20×18；
  2400×1080 断言 `leftPlate.left=12*u`、`rightPlate.right=2400-12*u` 等改为新 seatW/侧列；宽屏/高屏
  （backs180→212、melds214.34→246.34、selfPlate w156、calloutSelf H-282→H-290? 按新公式
  `selfPlateTop-12-96` 计算）；安全区右贴边按新 seatW；tokens `seatPlateW=156/calloutH=96/sideBadgeW20/hudMax1.4`、
  删除 `sideMeldXLeft` 断言/使用。
- `mahjong-board.test.ts`：Task1 先同步硬编码锚点（如 `right-lack left = r2(m.width-40)`→新公式
  以 layout 输出/新 seatW 计算、`top=254`→plateTop-6、`self-lack top=m.height-182-6`→新公式）；
  Task2 再更新角标（left 托→左 dealer+trustee 独立；右 status 仅胡/听；top 听保留）、顶栏
  `.mj__bar-rules` 文案「规则」+ aria-label 断言、无分数/四色/relation、hud vars/Board 期望
  `layout(m.width,m.height,loads,{hudScale: mahjongHudScale(m.scale)})`（含 800×450 等封顶用例）。
- `mahjong-seat-chip.test.ts`：头像/字号断言改为同时含 `var(--mj-u, 1)` 与 `var(--mj-hs, 1)`（允许空白正则）；
  `balance null` 由显示 `—` 改 `.mj-chip__score` 不存在；补 nameline/rel/side/me 样式与 CSS 顺序断言。
- `mahjong-hub.test.ts`：结构顺序 timer→status→wall→label；字号 timer13/wall30/status15/label11；
  样式不得含 `--mj-u`（含子串）；新增 `--mj-hs-hub` 断言；pointer 内侧无负偏移；保留 urgent/flash/6字省略。
- `mahjong-river.test.ts`：latest 无内联 style/filter；CSS cream outline、无 drop-shadow；保留 anim-discard-land。
- `mahjong-hand-backs.test.ts`：count13 第2张 margin 改为 `effStep(19.3333)-45.71 ≈ -26.38`；新增组首 i=4
  margin `-18.38`；`count=1/pitch0/4/6`、横排/亮牌不分组、总高≤原高、revealed 底板无 border/padding。
- `mahjong-seat-callout.test.ts`：chip 尺寸仍 `14u/21u`（不乘 soft）；chip text12u；event row；CSS 含
  `--mj-hs-soft`；无 hud prop；保留 active+chips/动画/reduced-motion 测试。
- `mahjong-decision-tray.test.ts`：CSS 正则改为 `calc(56px * var(--mj-u, 1) * var(--mj-hs-tray, 1))` 等
  （允许空白且同时含 `--mj-u`/`--mj-hs-*`）；confirm height56；lack head34（不再28）；
  lack rec 内侧 bottom；tile scaled cap 测试（lack1.2/claim1.4）；非法 hud→1；保留六模式行为测试。
- `mahjong-play-actions.test.ts`：picker 新定位（right/top/width/flex-basis/min-height=40u*hs）、tile `u*safeHud`、
  非法 hud→1；保留交互/多杠/关闭/源码闸（z4、无1px/hex/infinite）。
- `mahjong-skin.test.ts`：token 列表加 4 个 seat token + 对比度 ≥4.5（对 #1c0808）；Hub 不含 `--mj-u` 子串；
  needU 列表保留 `var(--mj-u`；无裸 hex/1px 扫描继续绿。
- `ui-tokens.test.ts`/`animations.test.ts`：预期零改动通过；若新增样式触发裸 1px/hex 立即修源不是放宽闸。

## 计划审查记录

（2026-12-15，独立 reviewer 单轮）结论：**阻断 3 / 高 8 / 低 10**；全部处置：
- **B1 Callout 最坏溢出** → chips 不乘 soft（tile14/21*u、text12*u、padding/gap*u），仅 event row 乘
  soft1.15；slot96 下 worst active+3chips ≈86.8<96；真浏览器子 rect 绑定。
- **B2 Hub padding 裸 1px** → `padding: 0 calc(4px * var(--mj-hs-hub,1))`。
- **B3 Hub `--mj-u` 矛盾** → Hub CSS 只用 `--mj-hs-hub`（含 pointer），严禁 `--mj-u`。
- **H1 SeatChip 行结构** → 新增 `nameline` 横向 row + rel/name flex/ellipsis；测试结构/长名/7位分。
- **H2 widthCap 测试与数值** → widthCap≈1.32531（`toBeCloseTo`/≤1.326）；Board 增 800×450/960×720/
  1000×1000 断言 root vars/子 props 用 layout.hud；1024×768 未封顶改正。
- **H3 options.hudScale 守卫** → 显式 `Number.isFinite`，字符串→1；组件 hud prop 同类守卫。
- **H4 picker** → flex-basis 含 hs；注册允许覆盖 z1/2 右副露/牌背，禁止与 calloutRight/hand/画布外重叠；
  base/hud/窄帧公式 + 真浏览器验证。
- **H5 HandBacks 低 pitch** → 分组条件 `pitch>=8`；pitch0/4/6 退回旧行为。
- **H6 旧测试清单** → 本节上方逐文件表；CSS 断言同时含 `--mj-u`/`--mj-hs*`。
- **H7 真浏览器门禁** → Hub 圆盘半径校验+顺序源码断言；测量前禁动画/等待；lack rec 内侧/head34/
  padding0 + 子元素互不重叠。
- **H8 听牌/drawn 归属** → 座位 hued 按 seat 计算；测试他人在我胡时保留；ting-label soft；
  drawn CSS 归 Task2 实现+测试。
- **L1-L10** 全采纳：§3 Callout 数字改 15.5/7.8/6.2；Task1 同步 Board 锚点保持每任务全绿；
  hud1.4 测试用 844×390/1623 帧；删无意义 check 示例；组件 hud/var 默认兜底1；SeatChip side 可选/CSS
  顺序；var 空格与 rulesAria computed；原型头注释/sideMeldXLeft 清理；Tray 值钉死（gap12u/head34u/
  rec 内底部/wait 变量）；计划先提交再开工、preview 清理后 commit。

---

## Task 4 代码审查与验证记录（2026-12-15）

### 独立代码审查（`f3c162d5..adbfcd7e`，rebase 前 `3f0d9755..3f581883`；独立 reviewer）
- 结论：**PASS WITH IMPORTANT FIXES**（1 Important + 2 Minor）。
- **Important**：PlayActions 多杠 picker 4 项 2 行外高 118，基座 1334×750 下底部 632 压手牌
  （top 630）2px、压抬升选中摸牌（top 620）12px、1280×720 hud1.042 下压抬升牌 8.7px；
  违反 D10/H4「不与手牌重叠」。处置：item `min-height` 48→40（同 u×hs），base 外高 102、
  底部 616（距选中摸牌顶 620 余 4）；补 PlayActions 多视口 picker 几何单测 + 真浏览器 picker
  选中牌重叠门禁；浏览器复验 gap：1334×750=14、844×390=26.85、800×450=26.78、
  1280×590=31.09、2400×1080=20.16 物理 px，overlapHand/overlapCalloutRight/overlapSelected 均 0。
- **Minor 已修**：补 Board `mySeat≠0` 方位/单字/全称旋转测试；补 SeatChip active-strong vs
  winner 样式分离与 CSS 顺序（side<me<active<winner）测试；补布局 四槽 vs info 安全边几何测试；
  清理 Board/原型过时注释（124×48/214.34）；临时 preview 已删除（不入库）。

### 全量验证（2026-12-15）
- `node docs/superpowers/specs/2026-12-15-mahjong-ui-fixes-geometry.mjs` → **ALL GREEN (400 base + 256 hud = 656 cases)**。
- dist 前置：`pnpm -C packages/protocol build && pnpm -C packages/shared build` 通过。
- `pnpm -C apps/client test` → rebase 前 **146 passed | 2 skipped (148)，2092 passed | 2 skipped (2094)**；
  合入远端 `origin/dev`（`f022ee3a` 跑得快 2/4 人布局，未改麻将文件）rebase 后
  **148 passed | 2 skipped (150)，2120 passed | 2 skipped (2122)**。
- `pnpm -C apps/client run lint`（vue-tsc）通过。
- `pnpm -C packages/protocol test` → 28 files / 388 passed；`packages/shared test` → 51 / 569 passed；
  `packages/game-service test` → 38 / 306 passed；`tools/conformance test` → 5 / 58 passed；
  `tools/conformance run lint` 通过；`pnpm -C apps/client build:h5` → DONE。
- 真浏览器（生产 `layoutMetrics` + `mahjongTableLayoutV21({hudScale})` 复刻；CDP 注入
  `animation:none!important;transition:none!important` + prefers-reduced-motion reduce；44 景全覆盖）：
  - 视口 8 档：844×390、1280×590、800×450、1280×720、1334×750、1024×768、1334×1000、2400×1080；
  - fixture：normal / worst（长昵称+7位分数+四槽同显+缺/胡×2/庄/托）/ claim / lack /
    exchange（自动选 3 张）/ ended / multiHu（active 自摸+sub 3 番+3 chips+2）/ picker（4 杠选项+
    选中末张抬升）/ free（balances=null）；
  - 结果：**44/44 ok**；`loadFailures=0`、控制台错误 0、`scrollOverflow=0`；
  - DOM rect vs layout：**最大物理偏差 0.01px**（容差 0.5）；
  - tray/callout：子叶 overrun=0、pair-overlap=0（最坏 claim 4 按钮 / lack 推荐标 / exchange 3 槽 /
    multiHu active+sub+3 chips+2 全覆盖）；
  - Hub 圆盘：全部叶角距离 ≤ 内半径-1px，最小余量 5.05 物理 px（picker-844×390），指针在盘内，
    顺序 timer→status→wall→label；
  - 座位牌 info vs 角标：0 交叠（含 7 位分数+长名+四槽）；长名省略样式 overflow hidden/ellipsis/nowrap；
  - picker：画布内、不与 calloutRight/hand/抬升选中牌重叠（见上 gap）；
  - HUD 物理尺寸（§3 目标，实测）：844×390 plate 113.56×34.94、badge 26.2×13.1、discard 69.88×46.59；
    800×450 123.99×38.15 / 28.61×14.31 / 76.29×50.86；1280×590 155.99×48 / 35.99×17.99 / 95.99×64；
    1024×768 155.99×47.99 / 35.99×17.99 / 95.99×64；1280×720 156×47.99 / 36×17.99 / 96×63.99；
    1334×750 156×48 / 36×18 / 96×64；2400×1080 224.64×69.12 / 51.84×25.92 / 138.24×92.16；
    字体/控件设计值与物理值全部通过（844×390：名 10.92、角标 9.46、Hub 墙 17.94/状态 8.97/
    timer 7.77、顶栏 14.87/10.82、callout main/sub/chip≈15.5/7.8/6.2、claim btn 高 40.8、
    confirm 高 40.8、lack 圆钮 41.2）；手牌/牌河/环牌面尺寸全部匹配 layout 不变。
  - 已目视核对截图：normal-844×390/1280×590/1334×750/2400×1080、worst-844×390、claim-844×390、
    lack-844×390、exchange-844×390、multiHu-844×390、picker-1334×750/844×390、ended-1334×750、
    free-844×390（无分数行）；截图在 gitignored `.superpowers/mahjong-ui-fixes/live-shots/`。
- 临时 preview 已删除、Vite 进程已停；`.superpowers/mahjong-ui-fixes/` 仅留 gitignored 取证。

### 远端集成分支说明（2026-12-15）
- `git push origin dev` 被拒（远端已有 `f1a4da29..f022ee3a` 10 个跑得快 2/4 人布局提交），
  `git rebase origin/dev` 无冲突（远端仅改 Seat/PlayArea/PdkBoard/uni.scss/PDK 测试/e2e/文档，
  未触麻将目录）；rebase 后重跑 `pnpm -C apps/client test`（148/2120）与 `lint`、`build:h5`、原型 656 全绿。
- 真浏览器 44 景取证在 rebase 前同一麻将源码上完成；rebase 未改麻将文件。

### 部署记录（2026-12-15）
- `git push origin dev`：`f022ee3a..96bb5860` 成功（rebase 集成远端跑得快布局后）。
- `bash scripts/deploy/deploy-dev.sh` → tag **`dev-96bb586`**，GitHub 构建 run 49357452562 成功；
  测试服冒烟三条通过（第 2/60 次尝试）、`/api/health` 钉 IP 200、`/admin/app.js` sha256 一致；
  回滚点 `dev-024f566`。
