# 川麻红金 v21 响应式牌桌布局（超宽/高屏空间利用）设计

状态：**设计定稿（已过独立设计对抗审查并修订；最大拉伸上限 1800×1100 经用户 2026-12-15 确认）**；
下一步进入实现计划与计划对抗审查（§8 已回填独立审查处置）。

范围：纯客户端牌桌几何/布局改造 — 在 v21 已确认的四家扇区与固定牌河环基础上，把固定
1334×750 构图演进为「四区锚定 + 中央居中」响应式布局。沿用 v21 spec
`2026-12-14-mahjong-table-v21-design.md` 的全部视觉 token、组件职责、交互语义、层叠与动画纪律；
本 spec 只覆盖布局锚点的响应式演进与最大拉伸上限。

产物：几何原型 `2026-12-15-mahjong-table-responsive-geometry.mjs`（25 档画布 × 16 态 =
400 例自检 ALL GREEN，仅证明设计自洽，**不是实现保证**）。审查记录见 §8。

---

## 0. 背景与问题

v21（及 v15–v20）用固定 1334×750（16:9）构图，运行时 `LandscapeStage` 以
`k = min(usableW/1334, usableH/750)` 缩放，`layoutMetrics` 给出实际设计画布
`W×H ≥ 1334×750`（宽高比 16:9 时恰为 1334×750；更宽则 W>1334、H=750；更高则 W=1334、H>750）。
但 v21 的 `mahjongTableLayoutV21(W,H,input)` 仍把 1334×750 构图整体按
`u = min(W/1334,H/750)` 缩放（生产 u=1）并居中，多出的宽度/高度全部变成两侧/上下空白：

- 2400×1080（20:9，2.22:1）手机：设计画布 1666.67×750，v21 左右各留白约 166 设计 px
  （用户截图主诉：宽屏手机左右空白大）；
- 4:3 / 3:2 平板（如 1024×768 ⇒ 设计画布 1334×1000.5）：v21 上下各留白约 125 设计 px。

v21 spec 已将「超宽屏/高屏侧区贴安全区」登记为 P1 候选（D20 / §5）。本片落地该 P1。

---

## 1. 范围（做 / 不做）

**做**

- `apps/client/src/game/mahjong-layout-v21.ts` 演进为响应式几何：输入实际画布 W×H，
  派生设计画布并做四区锚定 + 中央居中；新导出上限常量（或 tokens 增项）与 prototypes 一致；
- `MahjongBoard.vue` 仍通过生产 `layoutMetrics` 注入的 `canvas.width/height` 调用布局
  （接线已存在）；如样式/测试需小幅适配则只改必要处；
- 单元测试更新/新增：16:9 逐值冻结、宽屏/高屏锚点断言、上限封顶与居中、400 例矩阵 checks 全绿、
  Board 注入宽/高画布的 DOM style 断言；
- 真浏览器多分辨率截图与 DOM rect 取证（16:9 基准、宽屏 2.17:1 / 21:9、4:3、2400×1080 等）。

**不做（YAGNI / 另立片）**

- 不改协议 / shared / game-service / 规则引擎 / 结算 / admin / 数据库 / 历史战绩 / 大厅；
- 不改 `MahjongBoard` 内组件交互语义（DecisionTray/PlayActions/SeatCallout/SeatChip/Hub/
  River/Meld/HandBacks/HandTile 均保持 v21 行为与 props 契约）；
- 不整体放大/裁切/拉伸牌面与字号；不改任何 v21 视觉 token 数值（`MAHJONG_TABLE_TOKENS_V21`
  只新增响应式上限常量，不改既有值）；不新增素材、不新增 JS 计时器、不新增动画类；
- 不做「过水提示」、不做侧边装饰栏、不改竖屏（竖屏仍由 `LandscapeStage` 旋转提示接管）；
- 不改 `useLandscapeCanvas.ts` / `LandscapeStage.vue` 的缩放模型（其设计画布已满足本片需求）。

---

## 2. 方案对比与推荐

| 方案 | 做法 | 问题 / 结论 |
|---|---|---|
| A. DOM/CSS flex 响应式 | 把 Board 绝对定位改成 flex/grid，按断点调整 | 改动面大、与 v21 135 例几何契约和大量 rect 断言冲突；CSS 视口单位被源码闸禁用；没有单测可证的零撞保证。不选 |
| B. 非等比拉伸/放大构图 | 让画布铺满时非等比缩放或整体放大裁切 | 拉伸牌面/字体；高屏横向会拉扁牌；违背「牌面视觉大小不变」。不选 |
| **C. 参数化响应式几何（推荐）** | 保留固定 token 与 rect 摆放，**只把静态锚点改成相对设计画布 W×H 的锚点**（左右贴边、上下贴顶底、中央环居中）；设计画布超过上限后按上限居中；恰 1334:750 比例退化为 v21 逐值现状 | 纯函数、可单测、原型 400 例零撞；Board 接线不变；不碰组件与协议。**采用** |

推荐方案 C 的核心不变量：
1. 所有元素尺寸 token 不变（牌 71.68×108、座位牌 124×48、中央盘 160×160……）；
2. 16:9（frame 1334×750）时全部公式回落到 v21 精确值；
3. 16:9 以外的额外空间只进入「缓冲区 / 区域间距」，元素间最小缓冲只增不减（以 16:9 为最小）。

---

## 3. 决策表

| # | 决策 | 依据 / 取值 |
|---|---|---|
| D1 | **输入模型**：`mahjongTableLayoutV21(W,H,input)` 的 W×H 为舞台画布（CSS px）。先消毒非法 W/H 回退 1334×750，再 `u = min(W/1334, H/750)`（允许浮点 eps：`|u-1| ≤ 1e-9` 时钳为 1），设计画布 `Wd = W/u`、`Hd = H/u`；保证 `Wd ≥ 1334 ∧ Hd ≥ 750`，且**公共入口的不变量**：`Wd = 1334` 或 `Hd = 750` 至少一边成立（`u` 取 min ⇒ 公共入口永远不会同时出现 `FW>1334 ∧ FH>750`；frame 域为 `{FW=1334, FH∈[750,1100]} ∪ {FW∈[1334,1800], FH=750}`）。除 `rects.bar` 外所有输出按 `out = (offset + design) * u` 等比缩放。合成物理分辨率口径与生产设计画布口径仅在 **insets=0（或传可用区）** 时数学等价；有刘海/安全区时一律经 `layoutMetrics(w,h,insets)` 拿设计画布再传入 Board/layout | 与 `useLandscapeCanvas.layoutMetrics` 同一数学：生产 Board 传 `canvas.width/height`（已是 Wd×Hd）⇒ u≈1，缩放由 Stage `transform: scale(k)` 承担；无安全区合成测试传物理分辨率（如 2400×1080）⇒ u=1.44 且设计画布等价为 1666.67×750。带 inset 的 `layout(viewportW,viewportH)` 会错误忽略被安全区吃掉的宽度，测试/截图必须走 `layoutMetrics` 设计画布口径 |
| D2 | **最大拉伸上限（用户 2026-12-15 确认）**：设计画布 px `maxDesignW = 1800`、`maxDesignH = 1100`（加入 `MAHJONG_TABLE_TOKENS_V21` 既有 token 表，不改既有值；不另设第二套常量）。`FW = min(Wd, 1800)`、`FH = min(Hd, 1100)`；`ox = (Wd-FW)/2`、`oy = (Hd-FH)/2` 为对称绒面缓冲。布局在 FW×FH 的 frame 内计算，再平移 (ox,oy) | 覆盖 18:9～21:9 手机（21:9 ⇒ Wd=1750≤1800）、2400×1080（Wd=1666.67）、4:3/5:4 平板（4:3 ⇒ Hd=1000.5、5:4 ⇒ Hd=1067.2≤1100）；1:1 方形（Hd=1334）与 32:9 带鱼屏（Wd=2666.7）超限后构图居中不再拉散 |
| D3 | **横向锚点**：左扇区水平坐标固定贴左安全边（frame 左）：座位牌 x=12、calloutLeft x=16、牌背列 x=180、副露 lane x=214.34、selfPlate x=12、calloutSelf x=16；右扇区镜像贴右：`x = FW - 常量`（座位牌 right=FW-12、calloutTop/Right right=FW-20、牌背列 right=FW-180、副露 lane right=FW-214.34、topPlate right=FW-12、discard/playSlots right=FW-12）。居中组：`cx=FW/2`（中央盘/四河环、prompt、手牌+副露组、听牌带、上家牌背+副露组）。横向额外宽度只增大左右扇区与中央环之间的缓冲 | 「左右扇区贴左右安全边」；水平方向无需比例拉伸，元素视觉大小恒定；基础最小间隙（如左副露右 254.74 到左河 345 的 90.26）只增不减 |
| D4 | **顶部锚点（相对 frame 顶固定）**：bar 为页面层全宽（`rects.bar` 输出恒 `(0,0,W,64u)`，**是唯一不走 `(ox+x)*u` 的 rect**；frame 校验用 `(0,0,FW,64)`，不随 cap 缩窄/下移）；上家牌背/副露 top=70；上家座位牌 top=76；calloutTop top=132 | 「顶部组贴顶」；在 4:3 等 FH≤1100 屏幕中即贴屏顶；cap 超高时随 frame 居中一起下移 |
| D5 | **底部锚点（相对 FH）**：`handTop = FH - 120`（外距 12 + 手牌高 108），手牌底 = FH-12；`bandTop = handTop - 5 - 45 = FH - 170`；自家副露底 = 手牌底；`selfPlateTop = handTop - 14 - 48 = FH - 182`；`calloutSelfTop = selfPlateTop - 12 - 88 = FH - 282`；`discardTop = handBottom - 16 - 64 = FH - 92`（底=handBottom-16）；`playSlot1Top = FH - 164`、`playSlot2Top = FH - 236` | 「底部组（手牌/副露/听牌/自家座位牌）贴底」；把 v21 固定 y（handTop 630、selfPlate 568、calloutSelf 468、discard 658 等）改为相对 H；出牌/胡杠槽跟手牌底同步上移 |
| D6 | **中央环**：尺寸与相互间距恒定（hub 160×160；上/下河 10×2 389.68×114 居 cx；左右河 4×5 230×193.84 距 hub 12；上河距 hub 29、下河距 hub 29）。垂直中心 `cy = 353 + (FH-750)/2 = (FH-44)/2`（等价于在合法区间 `cy ∈ [353, FH-397]` 取中点）。上河 top=`cy-223`、自家河 top=`cy+109`、左右河 top=`cy-96.92`；`prompt` 水平居中 cx，bottom=自家河底=`cy+223`，top=`cy+101`；hub 以 (cx,cy) 居中 | 「中央盘与四河环保持固定尺寸与相互间距并居中」；cy 区间上界保证上河与上家牌背至少留 14、下界保证自家河与听牌带至少留 4；FH=750 时 cy=353 与 v21 逐值一致；高屏多出的高度平分到环上、环下缓冲 |
| D7 | **左右扇区纵向跟随中央环**：`dy = (FH-750)/2`；side backs/melds top=`128+dy`、左右座位牌 top=`260+dy`、calloutLeft top=`160+dy`、calloutRight top=`316+dy`；侧牌背 pitch 仍取 `clamp((handTop-8-sideBackTop-sideBackH)/13, 8, 22)`，H≥750 时恒 22 | 避免「只移中央盘造成左右扇区脱节」；与中央环平移同量，内部相对关系与 16:9 完全一致；dy=0 时逐值回到 v21 |
| D8 | **最小缓冲 / 最大拉伸**：所有元素间距以 v21 16:9 值为**最小缓冲**（额外空间只让间距增大，公式不含缩小项）；最大拉伸由 D2 frame 上限封顶。超出上限后不继续拉散，构图整体居中，多出空间成为对称绒面缓冲 | 满足「超宽/超高设最小缓冲/最大拉伸上限（不能把元素拉得太散）」；对常见手机/平板全拉伸，对极端宽高比不出现元素被拉到屏幕两端 |
| D9 | **16:9 回归基线**：仅当输入比例恰为 **1334:750**（如 1334×750、2668×1500，`FW=1334/FH=750` 或等比整数倍）时，所有输出与 v21 **逐值一致**（锚点见 §4.2）。物理 16:9 视口（如 1280×720、1920×1080、2400×1350）经 `layoutMetrics` 实际得到设计画布 **1334×750.375**（因为基准 1334/750=1.778667 ≠ 16/9），此时 `dy=0.1875`，顶/底锚点在设计与物理口径相对 v21 有 ≤0.5 物理 px 的位移（环中心代数抵消不变）；自动化核验对此类视口使用 ≥0.5 物理 px 容差而非逐值 | 回归基线；现有 Board/组件 1334×750 断言全部保持有效；如实记录布局基准比例与 16:9 的微小差异 |
| D10 | **API / 接线不变 + 新增字段固定**：继续导出 `mahjongTableLayoutV21(W,H,input)`、`MAHJONG_TABLE_TOKENS_V21`（新增 `maxDesignW:1800`、`maxDesignH:1100` 两个只读字段）及全部既有输出字段。`TableLayoutV21` **必返**新增字段 `designW/designH/frameW/frameH`（均为**未 round 的设计 px raw 值**：`designW=Wd, designH=Hd, frameW=FW, frameH=FH`）；`u` 为 raw；`offsetX = ox*u`、`offsetY = oy*u`（raw；16:9 为 0）。公共返回类型**不包含**调试字段 `s/W/H/key`。`rects.bar` 按 D4 特例输出。Board 已用 `canvas.width/height` 调布局，无需改模板；`hubStyle`/`trusteeMaskStyle`/`rectStyle` 自动适配 | 最小改动面；纯几何替换；`--mj-u` 在生产恒 1，缩放仍由 Stage 承担；字段与原型/测试口径一致，便于断言 cap 与设计画布 |
| D11 | **机械检查扩展**：保留 v21 全部 checks（画布内、实体两两不相交、prompt 约束、19+N 容量、角标仅覆盖自己座位牌、topPlate×topGroup、discard×hand），并新增响应式锚点检查（左右贴边/顶部贴顶/底部贴底/居中组居中/环间距恒定/左右扇区含右侧与副露随 dy 平移/playSlots 随 discard/bannerAnchors 为 callout 中心/ting.band/bar frame 全宽/左右河对称/上下河同列）。frame 坐标算 checks；输出后再对实际 W×H 做一次越界检查，覆盖 `rects` 全部键 + 8 个 `cornerBadges` + 有值的 `rivers.*.badgeRect` + `bannerAnchors` 四点 + `ting.band`，并单独断言 `rects.bar = (0,0,W,64u)` | 防回归与防假绿；原型 400 例全绿；Board 单测锚定返回值的 DOM 样式。容差见 §6 |
| D12 | **不做清单**：协议/规则/服务端/结算/admin/DB/组件语义/素材/计时器/动画类全部不动；不改 `useLandscapeCanvas` 与 `LandscapeStage` | 范围控制（见 §1） |

---

## 4. 实现设计

### 4.1 坐标派生与缩放链

```
sanitize W,H (finite >0 else 1334/750)
u  = min(W/1334, H/750); 若 |u-1| ≤ 1e-9 则 u = 1   // 浮点护栏（分数视口 layoutMetrics 的 1e-13 级误差）
Wd = W/u; Hd = H/u                    // 设计画布，Wd≥1334, Hd≥750；公共入口必 Wd=1334 或 Hd=750
FW = min(Wd, 1800); FH = min(Hd, 1100) // cap frame（用户确认；上限为 tokens.maxDesignW/H）
ox = (Wd-FW)/2; oy = (Hd-FH)/2         // 对称绒面缓冲（设计坐标）
frame = layoutFrame(FW, FH, normalizedInput)  // §4.2；输入先走生产现有 Number.isFinite 归一
输出变换（rects.bar 除外）：
  rect = round2((ox + frame.left)*u, (oy + frame.top)*u, frame.width*u, frame.height*u)
  len(v) = round2(v*u)；point = ((ox+x)*u, (oy+y)*u)
rects.bar = { left:0, top:0, width:round2(W), height:round2(64*u) }  // 唯一特例：页面层全宽贴顶
offsetX = ox*u; offsetY = oy*u          // raw
designW = Wd; designH = Hd; frameW = FW; frameH = FH   // raw 设计 px，必返字段
```

典型口径（无安全区；带 insets 必须用 `layoutMetrics(w,h,insets)` 的设计画布传入，不能用物理分辨率直传等价）：

| 舞台画布 W×H | u | 设计画布 Wd×Hd | frame | 缓冲 (ox,oy) | 结论 |
|---|---|---|---|---|---|
| 1334×750（恰 1334:750） | 1 | 1334×750 | 1334×750 | 0,0 | 逐值 v21 |
| 2668×1500（恰 1334:750 ×2） | 2 | 1334×750 | 1334×750 | 0,0 | 逐值 v21 ×2 |
| 1280×720（物理 16:9） | 0.9595 | 1334×750.375 | 1334×750.375 | 0,0 | 非精确 1334:750；dy=0.1875 设计 px，视觉偏差 ≤0.5 物理 px |
| 1334×750.375（`layoutMetrics(1280,720)` 设计画布） | 1 | 1334×750.375 | 1334×750.375 | 0,0 | 生产口径（u=1；dy=0.1875） |
| 844×390（19.5:9 物理，无 inset） | 0.52 | 1623.076923×750 | 1623.076923×750 | 0,0 | 横向全拉伸，无侧边空白 |
| 1623.076923×750（`layoutMetrics(844,390)` 设计画布） | 1 | 1623.076923×750 | 同左 | 0,0 | 生产口径 |
| 2400×1080（20:9 物理，无 inset） | 1.44 | 1666.6667×750 | 1666.6667×750 | 0,0 | 横向全拉伸；牌面物理尺寸与 v21 同 token×k |
| 1750×750（21:9 设计） | 1 | 1750×750 | 1750×750 | 0,0 | 横向全拉伸（上限内） |
| 1334×1000.5（4:3 设计） | 1 | 1334×1000.5 | 1334×1000.5 | 0,0 | 纵向全拉伸 |
| 1334×889.33（3:2 设计） | 1 | 1334×889.33 | 1334×889.33 | 0,0 | 纵向全拉伸 |
| 3000×750（32:9 超宽） | 1 | 3000×750 | 1800×750 | 600,0 | 封顶居中，两侧各 600 绒面（bar 仍全宽 3000） |
| 1334×1334（1:1 方形） | 1 | 1334×1334 | 1334×1100 | 0,117 | 封顶居中，上下各 117 绒面（bar 仍全宽/顶） |

生产链路：`LandscapeStage` 的 `layoutMetrics(viewport)` 给出设计画布 `Wd×Hd` 与 `scale=k`；
Board 用 `canvas.width/height`（=Wd×Hd，故 u≈1）调布局，样式为设计 px；Stage 外层
`transform: scale(k)` 负责物理缩放。元素物理尺寸 = token × k，与 v21 完全一致（**牌面/字号视觉
大小不变**）。无安全区合成测试直接传物理分辨率时 u=k 把 frame 设计 px 换算成物理 px，与生产
设计画布×Stage scale 在容差内等价（舍入差最大约 0.013，见 §6）；带安全区时必须统一走
`layoutMetrics(w,h,insets)` 的设计画布口径（例如 844×390 带 left inset 47 ⇒ 设计画布
1532.69×750，而非 1623.08×750）。

### 4.2 frame 内锚点总表（FW∈[1334,1800]，FH∈[750,1100]，`dy=(FH-750)/2`）

| 元素 | 位置 / 公式 | 16:9 值 | 说明 |
|---|---|---|---|
| bar | 页面层全宽；输出 `rects.bar = (0,0,W,64u)`（唯一不走 `(ox+x)*u` 的 rect）；frame 校验用 `(0,0,FW,64)` | 1334×64 | 不随 cap 缩窄/下移 |
| 中央盘 hub | 160×160，中心 `(cx, cy)`；`cx=FW/2`；`cy=353+dy=(FH-44)/2` | (587,273) 160×160, cy=353 | 固定尺寸/居中 |
| 上家河 topRiver | `x=cx-194.84, y=cy-223, 389.68×114`（10×2） | y=130..244 | 距 hub 29 |
| 自家河 ownRiver | `x=cx-194.84, y=cy+109, 389.68×114`（10×2） | y=462..576 | 距 hub 29 |
| 左右河 sideRiver | 左 `x=cx-322`、右 `x=cx+92`，`y=cy-96.92`，230×193.84（4×5） | y=256.08..449.92 | 距 hub 12；上下河距 12 |
| 听牌带 band | `bandTop=FH-170`（=handTop-50），高 45；band x=cx-160, 320 宽；ting 居中 cx | y=580..625 | 贴手牌上 5 |
| 手牌 hand | `handTop=FH-120`，高 108；宽按张数+drawnSlot；与副露成组居中 cx | y=630..738 | 贴底 12 |
| 自家副露 selfMeld | 组内手牌左 14；底=手牌底 `FH-12`；tile 47.79×72 | y=666..738 | 同基线 |
| 自家座位牌 selfPlate | `x=12, y=FH-182`（=handTop-62），124×48 | (12,568) | 贴左+底组 |
| calloutSelf | `x=16, y=FH-282`（selfPlate.top-100），152×88 | (16,468) | 底组 |
| 出牌按钮 discard | `x=FW-108, y=FH-92`（底=handBottom-16），96×64 | (1226,658) | 贴右+底组 |
| 胡/杠槽 playSlot1/2 | 同 discard.x；`top=FH-164 / FH-236`（上移 72+72） | 586 / 514 | 随 discard |
| 上家座位牌 topPlate | `x=FW-136, y=76`，124×48 | (1198,76) | 贴右+顶 |
| 上家牌背/副露组 | top=70，高 46；整组居中 cx（牌背 + gap12 + 副露） | y=70..116 | 贴顶+居中 |
| calloutTop | `x=FW-172, y=132`，152×88 | (1162,132) | 贴右+顶 |
| 左座位牌 leftPlate | `x=12, y=260+dy`，124×48 | (12,260) | 贴左；随中央环 |
| 右座位牌 rightPlate | `x=FW-136, y=260+dy`，124×48 | (1198,260) | 贴右；随中央环 |
| 左/右牌背列 backs | 左 x=180、右 right=FW-180；top=`128+dy`；pitch 恒 22（clamp 公式保留） | 左 180..210.34, top128 | 贴左右；随中央环 |
| 左/右副露 lane melds | 左 x=214.34、右 right=FW-214.34；top=`128+dy`；0.65 固定尺寸 | (214.34,128) / (1079.26,128) | 贴牌背外侧 |
| calloutLeft | `x=16, y=160+dy`，152×88 | (16,160) | 贴左；随中央环 |
| calloutRight | `x=FW-172, y=316+dy`，152×88 | (1162,316) | 贴右；随中央环 |
| 决策带 prompt | `x=cx-280, y=cy+101 (bottom=ownRiver.bottom=cy+223), 560×122` | (387,454) | 居中；只盖自家河 |
| 角标浮标 | 相对自身座位牌：lack `x=plate.right-28, y=plate.top-6`；status 同 x, `y=plate.bottom-14`，36×18 | 同 v21 | 随座位牌移动 |
| 牌河 19+N / 牌河窗口 / 听牌 rect 等 | 算法与 v21 完全相同（只输入位置/张数变化） | 同 v21 | 不改变语义 |

**尺寸 token 全部保持 v21 数值不变**；无任何随 W/H 放大的尺寸。

### 4.3 检查与不变量（机械校验）

- frame 内：所有 rect 画布内；实体两两不相交（prompt 除外）；prompt 不撞 hub/侧河/听牌带/手牌/
  座位牌/callout/副露/牌背/playSlots/discard，下沿不超过自家河下沿，距 hub ≥4、距听牌带 ≥4、
  距选中上浮牌 ≥0；四河 19+N 容量；角标画布内、彼此不相交、只允许覆盖自己座位牌；
  topPlate×topGroup ≥4；discard×hand ≥8。
- 响应式锚点：左右扇区贴边（相对 FW）；顶部贴顶、底部贴底（相对 FH）；居中组 center=cx；
  hub 在上下河之间居中；hub 与侧河距恒 12、与上下河距恒 29；上下河间距恒 332、上下河同列对齐；
  左右河关于 cx 对称；左右座位牌/callout/牌背/副露（含右侧与副露 y）随 dy 平移；
  playSlots x 对齐 discard 且在其上方 72/144；bannerAnchors = callout 中心；ting.band 位置/
  尺寸固定；sideBackPitch=22；topMeld 随顶部组；selfMeld 与手牌同底；frame bar 全宽 FW×64。
- 输出后：按 u 缩放后的全部 `rects` 键、8 个 `cornerBadges`、有值的 `rivers.*.badgeRect`、
  `bannerAnchors` 四点、`ting.band` 仍在实际 W×H 内；`rects.bar` 单独断言
  `left=0, top=0, width=round2(W), height=round2(64*u)`。
- 缩放等价测试显式排除 `rects.bar`（单独断言），其余嵌套字段与设计画布布局×u 比较；容差见 §6。

### 4.4 组件接线

- `MahjongBoard.vue` 已有：
  `layout = computed(() => mahjongTableLayoutV21(canvas.value.width, canvas.value.height, loads.value))`
  以及 `rectStyle`/`handStyle`/`tingStyle`/`hubStyle`/`trusteeMaskStyle` 全部读 layout 输出。
  响应式改动后无需改模板与交互；只需同步注释（v21 布局说明）、并补 Board 的宽/高画布测试。
- Hub 的 CSS 固定设计 px + Board `hubStyle` 外置 `scale(layout.u)` 模型不变；生产 u=1。
- 顶栏 `.mj__bar` 仍是页面层 `width:100%`；`rects.bar` 只用于布局契约/检查。
- 层叠、动画、交互、防泄漏、计时器纪律全部沿用 v21，无变化。

---

## 5. 测试判据

1. **几何原型**：`node docs/superpowers/specs/2026-12-15-mahjong-table-responsive-geometry.mjs`
   → `ALL GREEN (400 cases)`（25 档画布：1334×750 基准、×2、1280×720 物理 16:9、1334×750.375
   layoutMetrics 设计画布、2400×1350 物理 16:9、18:9/19.5:9/20:9/21:9/18.7:9 设计、844×390 /
   2400×1080 / 1280×590 物理、16:10/3:2/4:3 设计、4:3 精确设计、1024×768 / 1500×1000 物理、
   cap 边界 1800×750 / 1334×1100、1:1 方形、32:9 超宽、超高、4000×1500 物理 cap；× 16 态，新增
   `fourteenBacks` 覆盖对手 14 张牌背）。
2. **几何单测**（`mahjong-layout-v21.test.ts`；**测试自建 fixtures，不 import 原型 .mjs**）：
   - **矩阵**：25 档画布 × 16 态 = **400 例** `checks === []`；describe/计数断言同步为 400；
     覆盖 16:9 基准/物理、宽屏、高屏、cap 边界、超限与 `fourteenBacks`；
   - **16:9 回归冻结**：1334×750 下所有 v21 既有锚点原测试保持通过（hub/河/手牌/副露/座位牌/
     callout/角标/prompt/discard/playSlots/听牌带/张数契约/19+N/防御归一）；2668×1500 逐值 ×2
     测试保留；`layoutMetrics(1280,720)` 设计画布 1334×750.375 断言 `dy=0.1875`（`hub.cy≈353.19`、
     `hand.top≈630.38`）且 `checks===[]`；
   - **宽屏**（`layoutMetrics(844,390).width≈1623.0769`、`1666.6667`、`1750`，H=750）：左右扇区
     逐项贴左右安全边（左 plate 12 / callout 16 / backs 180 / melds 214.34 / selfPlate 12；
     右 mirror + topPlate/calloutTop/discard/playSlots right=W-12 或 W-20）；居中组 center=W/2
     （hub/四河/prompt/手牌+副露组/topGroup/ting）；尺寸 token 不变；环相互间距不变；
   - **高屏**（1334×889.33、1334×1000.5、1334×1000）：顶部组贴顶（70/76/132）、底部组贴底
     （handTop=H-120、selfMeld.bottom=H-12、bandTop=H-170、selfPlate.top=H-182、
     calloutSelf.top=H-282、discard.top=H-92、playSlot1/2=H-164/H-236）、环 cy=`353+(H-750)/2`
     与固定间距；左右座位牌（含 right）/callout/牌背/副露（含 left+right melds）随 dy 平移、
     pitch 恒 22；牌河不随听牌/副露跳动；
   - **cap**：3000×750 → `designW=3000, designH=750, frameW=1800, frameH=750, offsetX=600,
     offsetY=0`（leftPlate.left=612、rightPlate.right=2388、ring cx=1500、rects.bar `0,0,3000,64`）；
     1334×1334 → `frameW=1334, frameH=1100, offsetY=117`（topBacks.top=70+117=187、
     hand.bottom=1205、ring cy=645、hub.rect.top=565、bar 仍 `0,0,1334,64`）；1334×1600 → oy=250；
     边界 1800×750 / 1334×1100 不截断；公共入口 2D 陷阱 `layout(1800,1100)` 得 `u≈1.3493`、
     `designW=1334, designH≈815.22`（不是 1800×1100）；
   - **缩放/嵌套输出**：2400×1080 → `u=1.44, offset=0, designW=1666.6667, designH=750`；
     旧测试改写为以设计画布 `layout(2400/1.44,750,state)` 为基准 ×u 比较（显式排除 `rects.bar`
     并单独断言 `bar=(0,0,2400,92.16)`），覆盖 `STATES.mid / raw21 / overlayWorst`（含
     `badgeRect`、四杠副露、14 张摸牌位）；2668×1500 → `u=2, designW=1334, designH=750` 与 v21
     相同；等价比较容差 0.05（`u≥3` 时按 `0.005*(1+u)+eps`）；
   - **安全区口径**：`layoutMetrics(844,390,{left:47})` → 设计画布约 1532.69×750；用该设计画布
     调 layout 断言 `u≈1`、checks 空、左右贴边相对 1532.69（不重复吃 inset）；
   - **防御**：非法 W/H 回退 base；输入归一化/不可变/负弃牌/副露截断保留；NaN/非数值
     `handCount` 回退 `13-3m`、`tingCount` 归 0 在宽/高画布上同样成立；`u≈1` 浮点护栏
     （带分数布局尺寸时 `toBeCloseTo(1,9)`）；
   - **导出/字段**：`MAHJONG_TABLE_TOKENS_V21.maxDesignW===1800` / `maxDesignH===1100`；
     `designW/designH/frameW/frameH/offsetX/offsetY` 为必返 raw 字段；返回对象不含 `key/s/W/H`。
3. **Board 组件测试**（`mahjong-board.test.ts`）：
   - 重写原「2400×1080 缩放模型」用例为**生产口径**：`const m = layoutMetrics(2400,1080)`
     （`width=1666.6667, height=750, scale=1.44`）同时 provide `CANVAS_METRICS_KEY` 与计算期望；
     断言 `layout.u≈1`、根 `--mj-u: 1`、`hubStyle transform: scale(1)`、各元素 style 与 layout 一致；
   - 新增宽画布用例：`m = layoutMetrics(844,390)` 同一对象 provide 与期望，断言左右座位牌贴边、
     手牌/河/角标/出牌/决策带 style 与响应式 layout 一致（使用 layout 返回值构造期望字符串，
     不写截断的 1623.08 硬编码）；
   - 新增高画布用例：`m = layoutMetrics(1024,768)`（1334×1000.5）同一对象，断言手牌/自家座位牌/
     角标/出牌/playSlots top 贴底、环 cy 居中；
   - 新增安全区用例：`m = layoutMetrics(844,390,{left:47})` 验证 Board 使用设计画布且无二次 inset；
   - 现有 1334×750 全部用例保持通过（16:9 回归基线）。
4. **全量验证**：`apps/client test` + `lint`（vue-tsc）、`packages/protocol test`、
   `packages/shared test`、`packages/game-service test`、`tools/conformance test` + `lint`、
   `apps/client build:h5` 真构建；真浏览器多分辨率截图（至少 1334×750、1623×750 或 1280×590
   2.17:1、2400×1080、1024×768 4:3、1334×1000），broken=0、控制台 0 错误、无溢出、
   DOM rect 与 layout 一致（按生产 `layoutMetrics` + Stage scale 折算，容差 ≥0.5 物理 px）、
   精确 1334:750 画布与 v21 基线一致。

---

## 6. 错误处理与边界

- W/H 非有限/≤0：按 v21 约定分别回退 1334/750，仍走统一公式（u=1、frame 1334×750）。
- 输入归一化（`discards/meldSizes/handCount/drawnSlot/revealed/tingCount`）**完全沿用生产 v21 的
  `Number.isFinite` 守卫**（`handCount` NaN/undefined → `13-3m` fallback、0/负 → 1、小数 floor；
  `tingCount` NaN/非数值/负 → 0）；原型已补齐同守卫，但生产实现仍以现有 TS 归一为唯一真源。
  宽/高画布上的 NaN/非法输入同样回归断言。
- u 极端小（如合成 1×1）：设计画布仍 ≥1334×750，输出按 u 缩放，不产生 NaN（用有限正数判断）。
- 浮点：rect/尺寸输出 `round2`；`u` 与 `|u-1| ≤ 1e-9` 时钳为 1（消除 `layoutMetrics` 分数视口
  产生的 `1334.0000000000002` 级误差，保证设计画布 ≥ 基准）；frame 推导使用原始浮点。
- **容差口径**：frame 内 checks 用 0.01/0.02；输出 inside 用 0.01（`round2` 后最坏 +0.01 被吸收）；
  合成物理分辨率 vs 设计画布×u 的等价比较用 0.05（理论上界约 `0.005*(1+u)+eps`，u≥3 时 >0.02）；
  16:9 物理基线（1334×750.375 等）与 v21 的视觉偏差按 ≥0.5 物理 px 容差；不要对 `layoutMetrics`
  的 `u` 写严格 `===1`（实现已钳回 1，测试仍用 close/toBeCloseTo）。
- 上限边界：Wd/Hd 略大于上限时由 `min` 截断并对称居中；原生 `layoutMetrics` 下生产画布
  design 比例至少一边等于基准，常见设备不触发 cap。公共入口不可能同时得到 `FW>1334 && FH>750`
  （测试不得把 `1800×1100` 当作可达设计画布）。
- 安全区（刘海/挖孔）：仍由 `LandscapeStage` 的 padding + `layoutMetrics` 处理；本片不重复处理；
  等价声明与测试只用无 inset 或 `layoutMetrics(w,h,insets)` 设计画布口径。
- 微窗小 scale（u<0.38）文案风险沿用 v21 登记，不新增。
- 现有 `.mj` 根样式 `--mj-u` 与 Hub 外置缩放模型不变；Board 的顶栏/felt 继续全屏。

---

## 7. 风险与涉及文件

**风险**

1. 现有 layout 缩放测试的 2400×1080 断言基于旧「居中留边」模型（offsetX=239.52 等），需按新
   「设计画布全拉伸」模型重写（offsetX=0、以 1666.6667×750 设计画布×1.44 为基准，覆盖
   raw21/overlayWorst 的 badgeRect/四杠/摸牌位）；现有 Board 2400×1080 用例注入的是合成物理
   画布而非生产 `layoutMetrics`，需改写为 `layoutMetrics(2400,1080)` 设计画布口径。
2. 16:9 回归面广（400 例矩阵中 1334×750/2668×1500 两档 + Board 大量 1334×750 rect 断言）：
   通过 `dy=0/extra=0` 公式退化 + 原锚点测试全保留冻结；物理 16:9 的 0.1875 设计 px 偏差按
   0.5 物理 px 容差登记。
3. 极端画布下的新碰撞：原型 25 档 × 16 态 = 400 例 checks 全绿；实现后扩展单测矩阵同样全绿；
   原型锚点检查已补右侧/副露随 dy、playSlots、bannerAnchors、ting.band、bar 与嵌套输出越界。
4. 真浏览器截图需经生产 `layoutMetrics` + Stage scale 口径核验（尤其 2400×1080 的物理 1.44
   缩放与 4:3 的纵向拉伸），带 inset 场景统一走 `layoutMetrics(w,h,insets)`；临时 preview 用完删除。
5. 回滚面：本片为 `mahjong-layout-v21.ts` 演化 + 测试/文档；整片 revert 可回 v21。不改协议/DB，
   无迁移回滚问题。

**涉及文件**

- Modify: `apps/client/src/game/mahjong-layout-v21.ts`
- Modify: `apps/client/test/mahjong-layout-v21.test.ts`
- Modify: `apps/client/test/mahjong-board.test.ts`（新增宽/高画布接线断言；既有用例保留）
- Modify: `apps/client/src/components/table/mahjong/MahjongBoard.vue`（仅注释/必要微调；首选零代码改动）
- Create: `docs/superpowers/specs/2026-12-15-mahjong-table-responsive-design.md`
- Create: `docs/superpowers/specs/2026-12-15-mahjong-table-responsive-geometry.mjs`
- Create: `docs/superpowers/plans/2026-12-15-mahjong-table-responsive.md`（实现计划）
- 可能更新：`docs/superpowers/plans/deviation-ledger.md`、交接文档/记忆索引（交付时）
- 过程产物（gitignored）：`.superpowers/mahjong-responsive/` 截图与临时 preview

---

## 8. 设计对抗审查记录

（2026-12-15，独立 reviewer 单轮）结论：**阻断 3 / 高 6 / 低 5**；处置如下（原型修订后 25 档 ×
16 态 = 400 例 ALL GREEN）：

### 阻断（已修入 spec / 原型）
- **B1 16:9 逐值冻结口径错误**：`layoutMetrics(1280,720)` 实为 1334×750.375（1334/750≠16/9），
  dy=0.1875，视觉偏差 ≤0.5 物理 px。→ D9/§4.1/§5.2/§6 改为「仅比例恰为 1334:750 时逐值冻结；
  物理 16:9 按 ≥0.5 物理 px 容差并补 1334×750.375 用例」；原型标签修正并补用例。
- **B2 `rects.bar` 特例与通用变换/输出检查矛盾**：→ D4/D10/§4.1/§4.3/§5.2 写死 `bar` 是唯一
  不走 `(ox+x)*u` 的字段（输出 `(0,0,W,64u)`，frame 校验 `(0,0,FW,64)`）；等价测试显式排除
  bar 并单独断言；原型与生产输出 checks 增加 8 角标 / badgeRect / bannerAnchors / ting.band /
  bar 输出检查。
- **B3 常量/字段/舍入口径未钉死**：→ D2/D10 固定 `MAHJONG_TABLE_TOKENS_V21` 增
  `maxDesignW:1800/maxDesignH:1100`（不另设第二套）；`TableLayoutV21` 必返 raw 字段
  `designW/designH/frameW/frameH`，`offsetX=ox*u/offsetY=oy*u` raw，不搬 `s/W/H/key` 调试字段；
  §5 测试明确使用这些字段。

### 高（已修入 spec / 原型）
- **H1 公共入口一维弹性不变量**：→ D1/§4.1 写明 `Wd=1334 或 Hd=750` 至少一边成立，frame 仅
  两端上限的并集；§5 增加 `layout(1800,1100)` 2D 陷阱用例（得 1334×815.22）。
- **H2 Board 2400×1080 用例为合成口径/硬编码假红**：→ §5.3 改写为 `layoutMetrics(2400,1080)`
  设计画布生产口径；新增宽/高/安全区 Board 用例统一用同一 `layoutMetrics` 对象 provide 与期望。
- **H3 舍入容差不足**：→ §6 明确等价比较 0.05（或 `0.005*(1+u)+eps`）、物理 16:9 ≥0.5px、
  frame checks 0.01/0.02。
- **H4 原型归一与生产不一致**：→ 原型 `normalizeSeat`/`tingCount` 补 `Number.isFinite` 守卫与
  生产一致；§6 明确生产 TS 归一为唯一真源；补宽/高画布 NaN 回归断言。
- **H5 原型 checks 覆盖不足/假绿**：→ 原型 checks 补 rightPlate/left+rightBacks/left+rightMelds
  随 dy、playSlots 随 discard、topMeld 贴顶、ting.band、bannerAnchors 中心、sideBackPitch、
  左右河对称、上下河同列、frame bar；输出阶段补嵌套越界检查；矩阵补 `fourteenBacks`、cap 边界
  1800×750/1334×1100、1334×750.375、旧 1778×750；缩放等价测试改用 mid+raw21+overlayWorst。
- **H6 安全区等价口径**：→ D1/§4.1/§6 将合成物理分辨率等价限定为 insets=0（或传可用区）；带
  inset 统一 `layoutMetrics(w,h,insets)` 设计画布，补 844×390+left47 用例。

### 低（已采纳）
- **L1** 日期/路径/状态统一为 2026-12-15，§8 已回填。
- **L2** `layout()` 增加 `|u-1|≤1e-9 → u=1` 浮点护栏；测试用 close 断言。
- **L3** 原型矩阵补旧 1778×750、cap 边界、1334×750.375、`fourteenBacks`；测试不 import 原型。
- **L4** 原型/生产返回去除 `W/H/key/s` 等调试残留（只保留约定字段）。
- **L5** §5 写死 25×16=400 矩阵与 describe/计数；明确旧 2400×1080 缩放测试重写、2668×1500 保留。

补充核验（reviewer 独立 fuzz）：12 万组随机有效状态 × 7 档 frame 零 checks 失败；极端画布
（1×1、4000×1500、10000×10000 等）无 NaN/越界；cap 数值与 spec 一致；Board 消费的全部 layout
字段锚点齐全；1334×750 公式与 v21 逐值一致。
