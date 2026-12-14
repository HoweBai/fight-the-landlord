# 麻将牌桌 UI 修复片（玩家视角真实缺陷）设计

状态：**设计定稿（已过独立设计对抗审查并修订；用户 2026-12-15 确认三项产品取舍）**；
下一步进入实现计划与计划对抗审查。

用户确认的三项产品取舍：① 小屏采用「关键 HUD 物理下限」；② 无余额隐藏分数行；
③ 身份区分采用「四色 + 独立标记 + 方位文字」（不新增美术素材）。

范围：纯客户端展示层/几何/样式修复，针对上一轮「玩家视角 UI 审查 + 代码核对」确认的真实缺陷；
不改协议 / shared / game-service / 规则 / 结算 / admin / DB；不改 `MahjongBoard` 既有交互语义
（claim/rob、exchange、lack、play、托管、callout 队列、long-press 提示等全部保留）；不新增 JS
计时器、动画类、美术素材。沿用响应式布局空间锚点与 1800×1100 上限，但**有意调整以下 16:9 基准
几何**（见 D1/D2/D3）：座位牌宽 124→156、callout 槽高 88→96、左右牌背/副露列随牌宽右移、
`calloutLeft` top 160→154；并为角标新增 `dealer/trustee` 两槽。

产物：几何原型 `docs/superpowers/specs/2026-12-15-mahjong-ui-fixes-geometry.mjs`
（400 基准 + 256 HUD 物理下限 = **656 例 ALL GREEN**，仅证明设计自洽，不是实现保证）。
审查记录见 §8。

---

## 0. 背景与问题（已由代码核对确认的真实缺陷）

1. **行动信息主次 + active/winner 样式冲突**：Hub 墙数 34px/800 比状态 14px 醒目；指针仅
   7/10 设计 px 且仅 play；`.mj-chip--active-strong` 与 `.mj-chip--winner` 共用同一套金边+金光
   （`MahjongSeatChip.vue:119/123`），终局多家赢家同时发光，行动态无法区分。
2. **状态角标单枚优先级吞信息 + 尺寸过小**：`badgesBySeat` 严格 `胡 > 听 > 托 > 庄`
   （`MahjongBoard.vue:836`），胡/听会隐藏庄与托；角标 36×18、字号 11px，844×390（stage scale
   0.52）物理仅约 18.7×9.4px / 5.7px；且角标压在座位牌文字区上。
3. **金色高亮语义冲突/过量**：四家最新弃牌同时加金边+金光；选中手牌、last-draw、lack-first、
   active/winner、hub 金边、callout、decision tray 全用金色。
4. **小屏物理尺寸无下限**：所有设计 px 随 stage scale 等比缩小；844×390 下座位牌 64.5×25、
   出牌 50×33、claim 按钮高 29px、定缺钮 34px。
5. **对手牌背难数 + 已胡亮牌无分区**：`MahjongHandBacks` 逐张渲染，左右 pitch=22/牌高45.7 重叠
   一半；亮牌复用同容器/尺寸，无底板区分。
6. **顶栏信息过载、字小**：房间号 + 长规则摘要在暗色小字里拥挤；托管/更多纯文字无边框。
7. **操作区/手牌/听牌**：决策带按钮与副文小屏过小；`mj__hand-tile--drawn` 无 CSS（普通 play
   摸牌只有 10px 缝+8px 金点，小屏约 5/4px）；`tingVisible` 未挡 `isOut[me]`/`huedXlch`
   （服务端已过滤，客户端缺防御）；听牌标签小；听牌带已有牌面但无剩余张数（另立片，不在本片）。
8. **身份区分弱**：头像写死 `/static/ui/default.png`（保留不改，登记在 D12）；`.mj-chip--me`
   有类无样式；无方位文字；长昵称与角标拥挤。

不属于缺陷/不做：免费房分数 `—` 选「隐藏分数行」是产品裁决；主 token 对比度已达标（调字号/
透明度/语义而非换色）；不新增头像素材、剩余张数计算或协议字段。

---

## 1. 方案对比与产品决策

| 决策点 | 选择 |
|---|---|
| 小屏可读性 | **关键 HUD 物理下限（用户确认）**：布局新增 `hudScale`（1..1.4，且按帧宽二次封顶），Board 由 `layoutMetrics.scale` 计算；只放大 HUD/控件，牌面/手牌/牌河/副露/中央环尺寸不变 |
| 免费房分数 | **无余额隐藏分数行（用户确认）** |
| 身份区分 | **四色 + 独立庄/托标记 + 方位文字（用户确认，无新素材）** |
| 庄/托状态 | 拆为独立 `dealer`(左上) / `trustee`(左下) 角标槽；`status`(右下)只保留 `胡×N > 听`，四槽互不吞 |
| 顶栏降噪 | 居中紧凑摘要改为「规则」按钮（`aria-label` 保留摘要文本，点击开全文弹层）；房间号保留；托管/更多胶囊化 |
| 对手牌背计数 | 组件内竖排每 3 张加 8 设计 px 组缝（不改变 layout backs rect 高度） |
| 最新弃牌高亮 | 中性奶油细边、去光晕/内联 filter；金色只留可操作/当前行动 |
| 徽标避免遮字 | 座位牌基宽 124→156（右 padding 预留角标侵入区 38h，内容区仍 70h）；庄/托 20h 宽只叠头像角 |

---

## 2. 决策表

| # | 决策 | 依据 / 取值 |
|---|---|---|
| D1 | **HUD 物理下限模型**：导出 `mahjongHudScale(stageScale)` = `Number.isFinite(k)&&k>0 ? clamp(1/k,1,1.4) : 1`；`mahjongTableLayoutV21(W,H,input?,options?)` 第 4 参 `{ hudScale?: number }`；布局内 `h = min(clamp(options.hudScale ?? 1,1,1.4), widthCap)`，其中 `widthCap = clamp((FW/2 - maxHandHalf - 8 - T.outer)/T.discardW, 1, 1.4)`，`maxHandHalf=(14*handTileW+13*tileGap+(drawnGap-tileGap))/2`（≈519.76；FW=1334 时 widthCap≈1.325），保证 14 张摸牌位时 `discard.left ≥ hand.right+8`；`TableLayoutV21` 必返 raw `hud`（有效值）。Board 用注入 metrics 的 `scale` 算 `hudScale` 传入，并以 **layout.hud** 生成 CSS 变量。**所有 stage k<1 的视口都启用 HUD 物理下限**（包括物理 16:9 1280×720：k=.9595 ⇒ hud=1.042；物理成 16:9 设计画布精确 1334×750 与 k≥1 视口 hud=1）。本片其余 D3-D9 的 UI 修复在所有视口（含 16:9）同时生效——**16:9 不再是 v21 像素级基线**，基准回归以新原型 656 例 + 明确的新锚点为准；牌面/手牌/牌河/副露/中央环尺寸不变 | HUD 下限在 1280×590/1024×768 恢复 16:9 物理基准；844×390 及窄帧按 cap 提升且不碰撞；`--mj-u` 既有模型不动 |
| D2 | **受 h（layout.hud）影响的几何（frame 坐标，h=1 退化到本片新基准）**：<br>• 座位牌 `seatW=156h, seatH=48h`；topPlate x=`FW-12-seatW` y=76；左右 x=12 / `FW-12-seatW`，top=`260+dy`；selfPlate top=`handTop-14-seatH`；`seatW=156h` 含右侧 38h 角标安全内边距（牌内内容区仍 `70h` = 124h−4h−38h−6h−6h；`MahjongSeatChip` padding-right=38h、padding-left=4h）；<br>• 左右牌背/副露列：`sideBackLeft=12+seatW+44`（h=1 为 212）、右镜像；`leftMeldX=sideBackLeft+sideBackW+4`（h=1 为 246.34）、右镜像；<br>• 角标：lack/status `36h×18h`（右溢 8/上溢 6/下溢 4 固定）；dealer/trustee `20h×18h`（左溢 4；dealer y=plate.top-6，trustee y=plate.bottom+4-18h）；四槽 pairwise + 画布内 + 除自己牌外不撞实体；dealer/trustee 只允许叠在头像左角（画面设计），不与信息区相交；<br>• PlayActions 按钮 `96h×64h`，discard 右贴 `FW-12`、底贴 `handBottom-16`；playSlot1/2 步进 `8+64h`；<br>• Callout 槽固定 `152×96`（88→96）：top y=`76+seatH+8`；right y=`260+dy+seatH+8`；left y=`260+dy-10-96`（h=1 为 154；给左上角标留 4 间隙）；self y=`selfPlateTop-12-96`；x 不变；<br>• prompt 固定 `560×122`；中央盘/四河/听牌带/手牌/副露/牌背牌面尺寸不变 | 原型 656 例 checks 全绿；窄帧宽/高/1:1/小窗全部覆盖；徽标不压文字区 |
| D3 | **角标四槽拆分**：`CornerBadgeRectsV21` 扩为 `{ lack, status, dealer, trustee }`。`lack`（缺X，右上必显）；`status`（`胡×N > 听`，右下；**不再包含庄/托**）；`dealer`（庄，左上常驻）；`trustee`（托，左下常驻）。角标字号 11→13px 设计（`* --mj-u * --mj-hs`）；`36h` 宽下 `胡×2` 等 3 字仍放得下；右侧文字区因 seatW padding 与角标保持 ≥2h 间隙 | 庄/托/胡/听/缺任意组合可见；不遮昵称/分数 |
| D4 | **身份区分 + 无余额隐藏**：`MahjongSeatChip` 新增 props `side?: 'top'\|'left'\|'right'\|'self'`、`relation?: '上'\|'对'\|'下'\|null`、`hud?: number`（可不用，CSS 走 --mj-hs）；新增 uni.scss token（已做对比度校验 ≥4.5:1 on `#1c0808`）：`$ftl-color-mj-seat-self:#8fe3d2`、`$ftl-color-mj-seat-right:#f2a07d`、`$ftl-color-mj-seat-top:#99c3ff`、`$ftl-color-mj-seat-left:#d8b4ff`；`.mj-chip--side-*` 主题化头像环/边框/方位字；`.mj-chip--me { background: rgba($ftl-color-mj-seat-self,.14); border-color: rgba($ftl-color-mj-seat-self,.75); }`；方位单字 14px 设计×h 放昵称前（自己为 null，名“我”），`aria-label` 用完整「上家/对家/下家」；`balance===null` 不渲染 `.mj-chip__score`（info 垂直居中）；昵称仍省略号；分数仍完整不截断。Board relation 映射按座位相对 me 旋转：right=下 / top=对 / left=上 / self=null（`mySeat≠0` 测试验证旋转） | 无新素材；四色+标记+方位；内容区 70h 不变，方位占 16h，昵称留 54h；对比度静态测试 |
| D5 | **Hub 信息层级 + 指针**：模板顺序 `timer → status → wall → wall-label`；status 胶囊：font-size `15px` 设计、700、`$ftl-color-mj-sheen`、半透明 lacquer 底 + `rgba(gold,.55)` `$ftl-hairline` 描边、padding `1px 4px`、`max-width:100%` 省略；wall 34→30px/800；timer13、label11；**Hub 独立上限 `--mj-hs-hub = min(layout.hud, 1.15)`**（160 圆盘内径148；最坏 7 字符省略状态在 cap1.15 下宽 ≈132.7 < 状态行所在弦宽 ≈140，实浏览器强制校验所有子元素在圆盘边界内且不溢出）；指针三角/偏移乘 `--mj-hs-hub` 且**移到圆盘内侧**（top/bottom/left/right 2 单位内缩），不再越出 12px 侧河间隙；仍仅 play 指向 currentPlayer。Hub 外框 160 与品牌金环不变 | 状态成为首要文字；墙数降次；无溢出/不压侧河；行动/赢家样式分离见 D6 |
| D6 | **Active vs Winner + 金色语义**：<br>• `.mj-chip--active-strong`：`border-color:$ftl-color-mj-highlight; box-shadow: 0 0 0 $ftl-hairline $ftl-color-mj-highlight, 0 0 16px rgba($ftl-color-mj-highlight,.85)`；`.mj-chip--winner`：`border-color:$ftl-color-mj-gold; box-shadow: inset 0 0 0 $ftl-hairline rgba($ftl-color-mj-gold,.45)`（无外发光）；`.mj-chip--active-line` 保留金边；<br>• 最新弃牌：`MahjongRiver` 删除内联 `latestFilterStyle`，`.mj-river__tile--latest` 改 `outline: $ftl-hairline solid $ftl-color-mj-cream; outline-offset:0`，无 drop-shadow；保留 `anim-discard-land`；<br>• Callout 胡牌 chip 边框改 `rgba($ftl-color-mj-cream,.3)`；选中手牌/lack-first/last-draw/推荐定缺/主按钮保留金色；主题色环不被 active/winner 覆盖 | 四家最新弃牌不再四处发光；行动者/赢家一眼可分；无裸 `1px`（全部 `$ftl-hairline`） |
| D7 | **摸牌提示 + 听牌门控拆分**：新增 `.mj__hand :deep(.mj__hand-tile--drawn)` 规则（`outline:$ftl-hairline solid $ftl-color-mj-highlight; outline-offset: calc(2px*var(--mj-u)); border-radius:3px`）；拆为 `myTingVisible = tingVisible && !isOut[me] && !huedXlch` 只控自己听牌带/标签/长按弹层/`loads.tingCount`；座位“听”chips 独立判断：`tingVisible && !isOut[seat] && !(isXlch && seatHued) && tingSeats.includes(seat)`（保留其他家听牌广播，不因我胡/退场隐藏他人听角标）；听牌标签字号乘 `--mj-hs-soft`（cap1.15）；仍不显示剩余张数（另立片） | 普通 play 摸牌位清晰；不误杀他家听角标；防御 xzdd out 本人 |
| D8 | **对手牌背分组 + 亮牌分区**：`MahjongHandBacks` 仅 `vertical && pitch>0 && shown>1` 启用分组：`boundaries=floor((shown-1)/3)`，`effStep=((shown-1)*pitch - boundaries*8)/(shown-1)`（钳 ≥4；总高不超过原 rect），第1张无 margin（模板仅 i>1 计算），组首（`(i-1)%3===0 && i>1`）额外 +8；横排/亮牌/`shown≤1`/`pitch=0` 不分组；`revealed` 根加 `.mj-backs--revealed`，用 `background` + `box-shadow: inset ...` 做底板（**不用 border/padding**，不改变盒模型/总高）；测试覆盖 1..14 张、pitch=0、首张无 margin、dealNonce 错峰与亮牌总高 | 牌背 3-3-3-3-1 可数；亮牌有分区且布局零风险 |
| D9 | **顶栏降噪**：居中 `<button type="button" class="mj__bar-rules" :aria-label="'规则：'+compactRules" @click="rulesOpen=true">规则</button>`（`v-if="compactRules"`；原摘要文本只进 aria-label 与规则弹层）；CSS 显式 reset background/border/padding/margin/line-height + `&::after{border:none}`，做成描边胶囊；左侧保留返回 + `场次·底分` + 房间号；左组 `min-width:0`、title/sub 省略/最大宽度防与居中按钮重叠；右侧托管/更多改胶囊描边按钮；字体/按钮尺寸乘 `--mj-hs-bar = min(layout.hud,1.3)`（64 高顶栏内 back/action 40→52 设计可容纳）。不改 `MoreMenu.vue`/其他玩法 | 顶栏去长文本；规则一键可达；等待发牌（view=null）不渲染规则按钮；小屏字更大 |
| D10 | **组件 HUD 乘子/上限表（全部 CSS 变量名不含 `--mj-u` 子串以避免源码闸误判；统一 `--mj-hs*`）**：<br>Board 根 `:style` 下发：`--mj-u:layout.u`；`--mj-hs:layout.hud`；`--mj-hs-hub:min(layout.hud,1.15)`；`--mj-hs-tray:layout.hud`；`--mj-hs-lack:min(layout.hud,1.2)`；`--mj-hs-soft:min(layout.hud,1.15)`；`--mj-hs-bar:min(layout.hud,1.3)`。<br>• SeatChip：padding 4/4/4/38、gap6、avatar38、name15、score12、relation14、radius12 全部 `calc(Npx * --mj-u * --mj-hs)`；<br>• Board badges：font13 `* --mj-u * --mj-hs`；<br>• Hub：全部内部字号/margin/pointer 用 `--mj-hs-hub`（样式不得含 `--mj-u` 字符串）；<br>• Board bar：字体与 back/action/rules 尺寸用 `--mj-hs-bar`；<br>• PlayActions：新增 `hud?: number` prop（默认1，Board 传 layout.hud）；按钮矩形来自 layout（96h×64h）；CSS font22/sub12 用 `--mj-hs`；gang picker 宽 190px×u×hs、项 min-height48×u×hs、tile `scaled(n)=n*u*hud`；**picker 改定位 `right: calc(100% + 8px * --mj-u); top: 0;`**（在 gang 槽左侧、顶对齐，避免与 calloutRight 重叠）；<br>• DecisionTray：新增 `hud?: number` prop（默认1）；`scaled(n)` 按 mode cap：lack/lackWait 用 `min(hud,1.2)`，claim/rob/exchange/exchangeWait 用 `min(hud,1.4)`；CSS：根 padding `4px 14px`、gap2；claim/exchange 字号/按钮用 `--mj-hs-tray`（btn height56×tray、min-width84×tray、font20×tray、caption13×tray、confirm height **56**×tray、min-width116×tray、font15×tray/sub10×tray、slots40×58×tray、title17×tray/subtitle12×tray）；lack/lackWait 用 `--mj-hs-lack`（head height30 设计固定、title14×lack、summary text11×lack、tiles16×24×lack、lack-btn 66×66×lack、font26×lack、rec11×lack）；`.mj-tray--lack` padding-top/bottom 0；预算：claim 高 4(border)+8(padding)+21.84+2+78.4=114.2? 实际按 122 box：4+8+21.84+2+78.4=114.24 ≤122（余7.76）；exchange row max 81.2+8+4=93.2；lack 高 4(border)+0+30+2+79.2=115.2? ≤122（余6.8）；真浏览器以子元素 rect 是否越出 tray rect 为门禁；<br>• SeatCallout：新增 `hud?: number` prop（默认1）；内部 `soft=min(hud,1.15)` 用于 tile `scaled(n)=n*u*soft`；CSS 字号/chip/tile 乘 `--mj-hs-soft`；**event 改横向 flex row（main+sub 并排）**；chip text base 11→12；槽高 96 预算：最坏 active(sub)+3 chips（2 行）≤ ~88 设计 <96；真浏览器按每个子元素 rect 包含于 callout rect 校验；<br>• SeatChip/Board 其它未列元素不乘 hud（River/HandBacks 牌面不缩放；ting 标签用 soft；Meld 不变） | 每个组件放大范围/上限固定；避免 double-scale 与溢出假绿；所有 HUD tile 通过 props 按 cap 缩放 |
| D11 | **API / 兼容**：`mahjongTableLayoutV21(W,H,input?,options?)` 向后兼容；`TableLayoutV21` 增 `hud`；`MAHJONG_TABLE_TOKENS_V21` 增 `sideBadgeW:20`、`hudMax:1.4`，`seatPlateW 124→156`、`calloutH 88→96`；删除/标注 `sideMeldXLeft` 为仅 base 参考（layout 改为派生 `outer+seatW+44+sideBackW+4`）；`CornerBadgeRectsV21` 增 `dealer/trustee`；`mahjongHudScale` 导出；组件新增 `hud` prop 默认1（SeatChip 可不加，CSS 走变量） | 默认 `hud=1` 时原型新基准检查全绿；既有默认无 provider 单测保持非 HUD 语义；Board 生产 metrics 传 hud |
| D12 | **不做/登记**：不改协议/服务端/规则/结算/admin/DB；默认头像 `/static/ui/default.png` 保持不变（身份靠四色环/方位/庄托标记）；不新增剩余张数计算；不改 `MoreMenu.vue`/其他玩法；不改 v21 动画纪律/计时器纪律；不引入新素材 | 范围控制；交付时说明保留事项 |

---

## 3. 几何原型与物理尺寸证据

原型：`node docs/superpowers/specs/2026-12-15-mahjong-ui-fixes-geometry.mjs`
→ **ALL GREEN (400 base + 256 hud = 656 cases)**：
- 400 base = 25 档画布 × 16 态，hud=1；
- 256 hud = 16 档物理视口（844×390、1280×590、1024×768、1334×750、1280×720、960×540、
  800×450、640×360、900×420、800×480、800×600、960×720、1000×1000、1500×1000、
  1920×1080、2400×1080）× 16 态，`hudForViewport` 驱动；覆盖窄帧二次封顶（5:3/4:3/1:1/
  800×450/640×360 等 FW=1334 帧）、16:9 物理（1280×720 hud=1.042）、大屏 hud=1。

关键物理尺寸（无安全区，物理 px）：

| 视口 | u | hud | 座位牌 | 角标 | 出牌/胡杠按钮 |
|---|---|---|---|---|---|
| 844×390 | .520 | 1.400 | **113.6×34.9** | **26.2×13.1** | **69.9×46.6** |
| 1280×590 | .787 | 1.271 | **156.0×48.0** | 36.0×18.0 | 96.0×64.0 |
| 1024×768 | .768 | 1.303 | **156.0×48.0** | 36.0×18.0 | 96.0×64.0 |
| 1280×720（16:9） | .960 | 1.042 | 156.0×48.0 | 36.0×18.0 | 96.0×64.0 |
| 800×450（窄帧） | .600 | 1.325 | 124.0×38.1 | 28.6×14.3 | 76.3×50.9 |
| 640×360（窄帧） | .480 | 1.325 | 99.2×30.5 | 22.9×11.4 | 61.0×40.7 |
| 1334×750（基准） | 1 | 1 | 156.0×48.0 | 36.0×18.0 | 96.0×64.0 |

CSS 物理换算（844×390，hud=1.4/软 cap）：座位牌名 15→**10.9px**；角标字号 13→**9.5px**；
出牌按钮高 64→**46.6px**；claim 按钮 56→**40.8px**；lack 圆钮 66×1.2→**41.2px**；confirm
56→**40.8px**；Hub 墙数 30×1.15→**17.9px**、状态 15×1.15→**9.0px**、timer 13×1.15→**7.8px**；
顶栏标题 22×1.3→**14.9px**、action/sub 16×1.3→**10.8px**；Callout 主字 26×1.15→**16.1px**、
sub 13×1.15→**8.0px**、chip 12×1.15→**7.2px**；牌面/手牌/牌河/副露/中央环尺寸不变。

---

## 4. 测试判据

1. **几何原型**：656 例 ALL GREEN（含窄帧/16:9 物理/1:1/4:3/超宽/超高 HUD 全矩阵）。
2. **几何单测（`mahjong-layout-v21.test.ts`；自建 fixtures 不 import .mjs）**：
   - 既有 400 例更新到**新基准几何**（plateW156、calloutH96、左侧列 x212/246.34、calloutLeft
     top154、 dealer/trustee 槽）并保留响应式/缩放/防御/安全区全部判据；新增 16 档 HUD 视口×
     16 态矩阵（`hudForViewport`/`mahjongHudScale` 等价 fixture）checks 全空（至少 656 例总数
     与原型对齐；可只保留关键档+全矩阵，计数明确）；
   - `mahjongHudScale`：NaN/0/负/字符串/Infinity/越界安全；layout `options.hudScale` 夹取；
     窄帧 widthCap 断言（FW=1334 时 hud ≤1.325，800×450/640×360 overlayWorst `discard.left ≥
     hand.right+8`）；1280×720 hud 允许 1.042 且不再声称 16:9 零变化；
   - HUD 锚点：plate156h×48h、侧列 x=12+seatW+44 与镜像、leftMeldX=sideBackLeft+sideBackW+4、
     cornerBadges 四槽 rect（lack/status 36h×18h；dealer/trustee 20h×18h 在
     plate.left-4 / y=top-6 与 bottom+4-18h）、play buttons 96h×64h / 槽步进 8+64h、
     callouts 高度96/各 y 公式、prompt 560×122 不变、环/手牌/副露/牌背牌面尺寸不变；
   - 新基准 16:9 精确锚点（hud=1）逐值锁定：seatPlates.left w156 h48 at12,260；right at
     W-12-156；self at12,568；backs.left.x=212；melds.left.x=246.34；calloutTop y132 h96；
     calloutLeft y154；calloutRight y316；calloutSelf y460；discard `W-108,658 96×64` 不变；
     playSlots 586/514 不变；中央盘/四河/手牌/听牌不变；badges base 36×18 + new dealer/trustee
     20×18 精确 rect；checks 全空；
   - 四槽 pairwise/canvas/不撞实体检查；14 张/四杠/最坏态矩阵；
   - 返回对象含 `hud`；tokens `seatPlateW=156/calloutH=96/sideBadgeW=20/hudMax=1.4`，无悬空
     `sideMeldXLeft` 使用（如保留 token 标注 base）。
3. **组件/Board 测试**：
   - 新基准视觉/交互按 D3-D10 更新并保持判别力：Board 顶栏「规则」按钮（文案、aria-label、
     `v-if`、弹层开关、waitingForDeal 不渲染）；四槽角标（dealer/trustee 常驻不吞胡/听/缺、
     长昵称+7位分数+四槽同显时 info rect 与右/左角标无水平重叠——源码/几何断言 + 真浏览器）；
     无余额隐藏 `.mj-chip__score`、balance=0 显示0、金币场正常；四色 side class/me 样式/
     relation 单字映射（含 mySeat≠0 旋转）与 token 对比度静态测试；Hub 顺序/胶囊/字号新值
     （timer13/status15/wall30/label11）与源码闸（样式不得含 `--mj-u` 子串，允许 `--mj-hs-hub`）；
     active/winner CSS 分离且无裸 `1px`（用 `$ftl-hairline`）；River latest 无 inline filter、
     CSS cream outline、保留落桌动画；HandBacks 分组 1..14 张/pitch=0/首张无 margin/总高≤rect/
     亮牌无 border padding 的 inset 底板/revealNonce 错峰；drawn CSS 规则；myTing/seat ting
     拆分门控（我胡/退场时 `.mj__ting` 隐藏但他家听角标仍在；play 正常）；Board 注入 metrics
     `.scale` 计算 `--mj-hs*` 变量（844×390：hs1.4、hub/soft1.15、lack1.2、bar1.3；
     1334×750：全1；1280×720：hs1.042），layout 调用传 `{hudScale}` 且期望用同一有效 hud
     （窄帧 1024×768/844×390 等含宽帧封顶）；PlayActions picker 新定位/style、hud prop tile
     尺寸；DecisionTray 新 CSS 表达式/confirm56/lack head30/hud tile 尺寸；Callout event row/
     soft1.15/chip text12/hud tile 尺寸；
   - 源码闸同步：`mahjong-skin`（uni.scss 新 token、Hub 不得含 `--mj-u` 子串、needU 仍含
     `var(--mj-u` 且组件均保留）、`ui-tokens`（无裸 hex/1px，新 token 合法）、`animations`
     （无新计时器/infinite/动画类，保留既有类）、`mahjong-hub/seat-chip/...` 测试更新；
   - 既有交互/动画/防泄漏/结算/大厅测试全部保持通过（除明确列出的视觉/文案更新）。
4. **全量验证**：`apps/client test` + `lint`（vue-tsc）、`packages/protocol/shared/game-service test`、
   `tools/conformance test` + `lint`、`apps/client build:h5`；真浏览器多分辨率（至少 844×390、
   1280×590、800×450、1280×720、1334×750、1024×768、1334×1000、2400×1080；normal + claim +
   lack + exchange + ended + 多胡 chips/长昵称/四槽同显/多杠选择器打开）：
   broken=0、控制台 0 错误、无滚动溢出、tray/callout/hub 子元素 rect 全部包含在各自槽内
   （按 `getBoundingClientRect` 而非仅 scrollHeight；含 active+sub+3 chips 最坏态与 7 字符 Hub
   状态）、info rect 不被角标覆盖、DOM rect 与 layout 按 stage scale/insets 折算一致（≥0.5 物理 px
   容差）、HUD 物理尺寸达到 §3 目标、牌面/手牌/牌河/环尺寸不变。

---

## 5. 错误处理与边界

- hud 非法/缺失→1；layout `options.hudScale` 钳 [1,1.4] 且窄帧 widthCap 二次封顶；`widthCap` 在
  任意 FW≥1334 下 ≥1（FW=1334 时 1.325）。
- 所有 hud 上限单点：`--mj-hs-hub` 1.15、`--mj-hs-soft` 1.15、`--mj-hs-lack` 1.2、
  `--mj-hs-bar` 1.3、`--mj-hs`/`--mj-hs-tray` 1.4（有效 layout.hud）。
- 角标四槽：任何状态组合无互撞/越界/不撞非自己实体；dealer/trustee 仅叠头像角；信息区不被覆盖。
- HandBacks：1..14 张、pitch=0、横/竖、亮牌、动画 key/错峰、总高不超 rect；组缝条件不产生 NaN。
- Callout 最坏 active+sub+3 chips 在 152×96、soft1.15 内不越界；Hub 7 字符省略态在 160 圆盘内不溢出；
  Tray claim/lack/exchange 在各 cap 下预算余量≥4 设计 px，真浏览器子 rect 包含门禁。
- 顶栏：规则按钮 reset 无默认边框/伪元素；左组 ellipsis；view=null 不渲染规则按钮。
- 听牌门控：我胡/退场只隐藏自己的带/标签，不隐藏他家座位听角标；服务端数据仍唯一来源。
- 主 token 对比度不降；新座位色对比度静态测试 ≥4.5:1；无裸 hex/1px、无新素材/计时器/infinite。

---

## 6. 风险与涉及文件

**风险**
1. 基准几何有意变更（plateW156、calloutH96、侧列 x、calloutLeft y）导致现有大量测试期望更新；
   必须逐项按新基准更新并保持判别力，不能只放宽断言。
2. 组件 CSS 变量/hud 乘子多，易漏某元素变大/错乘导致溢出或样式不一致；以 D10 表 + 源码/单测 +
   真浏览器子 rect 门禁锁死。
3. 角标四槽 + 庄/托常驻增加组件与测试面；原型 656 例 checks + 真浏览器长名/7位分数/四槽用例兜底。
4. Callout/Tray/Hub 文本溢出判断易假绿：真浏览器必须按子元素 rect 与槽 rect 比较，不只 scrollHeight。
5. 16:9 不再是 v21 像素级基线：文档/测试统一按新基准；回滚面为整片 revert 到 `f1a4da29`。

**涉及文件**
- `apps/client/src/game/mahjong-layout-v21.ts`、`apps/client/src/uni.scss`
- `apps/client/src/components/table/mahjong/{MahjongBoard,MahjongSeatChip,MahjongHub,MahjongRiver,MahjongHandBacks,MahjongSeatCallout,MahjongDecisionTray,MahjongPlayActions}.vue`
- 测试：`mahjong-layout-v21.test.ts`、`mahjong-board.test.ts`、`mahjong-seat-chip.test.ts`、
  `mahjong-hub.test.ts`、`mahjong-river.test.ts`、`mahjong-hand-backs.test.ts`、
  `mahjong-seat-callout.test.ts`、`mahjong-decision-tray.test.ts`、
  `mahjong-play-actions.test.ts`、`mahjong-skin.test.ts`、`ui-tokens.test.ts`
- 文档：本 spec、几何原型、`docs/superpowers/plans/2026-12-15-mahjong-ui-fixes.md`、偏差台账/交接
- 过程产物（gitignored）：`.superpowers/mahjong-ui-fixes/` 截图与临时 preview

---

## 8. 设计对抗审查记录

（2026-12-15，独立 reviewer 单轮）结论：**阻断 6 / 高 9 / 低 6**；全部处置：

### 阻断（已修入 spec / 原型）
- **B1 `--mj-hud` 含 `--mj-u` 子串触发源码闸** → 全部变量改名 `--mj-hs*`
  （`--mj-hs`/`--mj-hs-hub`/`--mj-hs-tray`/`--mj-hs-lack`/`--mj-hs-soft`/`--mj-hs-bar`）。
- **B2 窄帧 FW=1334 高 hud 碰撞且原型漏检** → 布局加帧宽二次封顶 `widthCap`（FW=1334 时
  hud≤1.325）；原型 HUD 视口扩为 16 档（含 800×450/640×360/960×540/800×600/960×720/1000×1000/
  900×420/5:3/1280×720/1334×750 等）× 16 态 = 256 例，总 656 例 ALL GREEN。
- **B3 16:9 零回归矛盾** → 明确 HUD 对**所有 k<1** 生效（含物理 16:9 1280×720 hud1.042）；
  本片 D3-D9 也改变 16:9 视觉/基准几何；删除「16:9 像素级不变」表述，§3/§4/风险统一按新基准。
- **B4 `0 0 0 1px` 踩裸 1px 闸** → active 外环改 `$ftl-hairline`。
- **B5 Hub 圆盘溢出** → Hub 独立 cap `--mj-hs-hub=1.15`，状态胶囊 padding 收紧，最坏 7 字符宽
  ≈132.7 < 弦宽 ≈140；真浏览器按子 rect 校验。
- **B6 Callout soft1.25 必溢出** → callout 槽高 88→96；event 改横向 row；soft cap 1.15；chip 文字
  11→12；最坏 active+sub+3 chip 估算 ≤~88 设计 <96；真浏览器按子 rect 校验（非 scrollHeight）。

### 高（已修入 spec / 原型）
- **H1 角标增大遮文字** → 座位牌基宽 124→156h（右侧 padding 38h 预留角标侵入区，内容区仍
  70h）；庄/托缩为 20h×18h 且仅叠头像左角；真浏览器校验 info rect 与角标无水平重叠。
- **H2 生产 checks 未参数化** → spec D2/D11 明确列出全部新公式与检查（侧列/派生 leftMeldX/
  callout 位置/playSlots 步进/四槽 pairwise/帧宽封顶）；测试矩阵强制 checks 空。
- **H3 `tingVisible` 全局门控误杀他家听角标** → 拆 `myTingVisible` 与座位 `tingVisible &&
  !isOut[seat] && !(isXlch && seatHued) && tingSeats.includes(seat)`；补回归测试。
- **H4 Tray 预算矛盾** → D10 给出逐模式预算（claim/lack/exchange 均留 ≥4 设计 px 余量）；
  root padding 4px/gap2；lack padding 0/head height30；真浏览器子 rect 门禁。
- **H5 HandBacks 边界/盒模型** → 仅 vertical&&pitch>0&&shown>1 分组、shown≤1 无 margin、
  effStep 钳≥4；亮牌底板用 background/inset box-shadow 不动 border/padding；测试覆盖 1..14。
- **H6 HUD 组件作用面/上限** → D10 全乘子表（SeatChip 内部全乘 hs、badges、Hub、bar、
  PlayActions/picker、DecisionTray mode cap、Callout soft）并明确 `hud` props 与内部 cap。
- **H7 基准测试冲突** → spec/§4/风险列明更新清单；不再声称旧测试不变；新增 confirm 56 断言。
- **H8 四色/方位** → 具体 token hex + 对比度静态测试；方位单字 14h（物理 10.2px@844）；Board
  测试 mySeat≠0 旋转；长名+分数+四槽真浏览器验证。
- **H9 PlayActions picker/指针碰撞** → picker 改 `right:calc(100%+8u); top:0` 并在 gang 槽左侧
  （各 hud/窄帧下不与 calloutRight/手牌重叠）；Hub 指针移入圆盘内侧并按 hs-hub 缩放，不越侧河间隙。

### 低（已采纳）
- `mahjongHudScale` 非法值（NaN/0/负/字符串/Infinity）守卫与测试；选项命名 `{hudScale}` 明确。
- 顶栏规则按钮 reset/伪元素清除/v-if/view=null 不渲染；左组 ellipsis 防重叠。
- River latest 改 `$ftl-color-mj-cream` 中性细边（不再金色系）。
- 原型按 `CANVASES/HUD_VIEWPORTS` 派生矩阵、同步计数；测试不 import `.mjs`。
- 真浏览器取证明确子 rect 包含、scale/insets 折算容差 ≥0.5px；16:9 仅断言新基准锚点/非目标区；
  §3 注明无 inset 口径。
- D12 登记默认头像不改；`sideMeldXLeft` 删除/标注仅 base 参考。
