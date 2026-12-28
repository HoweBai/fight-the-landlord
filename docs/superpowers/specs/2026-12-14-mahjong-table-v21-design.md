# 川麻红金 v21：四家扇区布局 + 中央决策带（设计）

状态：**设计定稿（已过独立设计对抗审查并修订；2026-12-14 用户确认最终摆法：座位牌 124×48 +
缺牌/庄/听全部贴角浮动 + 昵称单行省略号）**；下一步进入实现计划（plan）与计划对抗审查。
产物：几何原型 `2026-12-14-mahjong-table-v21-geometry.mjs`（135 例自检 ALL GREEN，仅证明设计自洽，
**不是实现保证**）；mockup 截图 `.superpowers/mahjong-v21/shots/`（过程产物不入库）。审查记录见 §8。

范围：客户端牌桌空间布局与操作提示——①玩家位置（座位牌/牌背/副露区）；②牌的布局（手牌、副露、
牌河环、听牌带、胡/碰/杠事件提示）；③操作提示（换三张、定缺、碰杠胡过、等待/倒计时）。

取代：**v20 `2026-12-06-mahjong-meld-left-ting-center-design.md` 的 D1（自家副露左竖排）、D2（听牌
居中）、D3（自家河随听牌跳动）、D4（标签位置）、D5（`meldAxis`/局部帧 §2.5）、D6/D8（河/副露 checks）
整体**。v15/v18/v19/v20 中未列出的部分（视觉 token 体系、音效 cue 判定、claim 窗口语义、
动画纪律、reduced-motion）保持不变。若获批，本 spec 为布局唯一真源。

---

## 0. 背景与需求

用户反馈（2026-12-14）：

1. **每个玩家的位置**不优雅：顶家座位牌压在顶栏上（`topPlate y=4..60` 与 bar `0..64` 重叠）、
   左右座位牌贴顶角与自家牌列脱节、自家座位牌缩水成 64×76；
2. **牌的布局**不优雅：自家副露 v20 左竖排、与手牌方向/尺寸都不同；上家/自家牌河随副露/听牌
   上下跳动；上家弃牌紧贴牌背像手牌一部分；左右河与上下河不在同一环带；
   胡/碰/杠提示只有浮动 banner + 座位小角标 + hub 重复徽标，缺少座位旁的事件表达；
3. **操作提示**不优雅：碰/杠/胡/过挤在右下角 218px 小条；换三张只有右下角「已选 x/3」按钮，
   无提示语/提交后等待/换出结果方向；定缺只是右下角三个 66px 小按钮。

用户授权：借鉴参考项目（Cocos `D:\Repos\majiang-cocos-creator`）及主流麻将（雀魂/欢乐麻将/天月）
的空间语法与交互状态；先出 **spec + 几何原型 + mockup 截图**，用户确定摆法后再进入实现计划与 TDD。

### 0.1 参考调研摘要（只借空间语法与交互状态，不搬素材）

- **参考项目（1280×720 场景实测节点）**：每人一个扇区——上家牌背 `(−239,239)` + 副露同排右
  `(198,239)` + 座位牌 `(370,248)`；左右家牌背沿边竖列、副露接列端；自家手牌底中 `(0,−273)`、
  副露同基线左端 `(−575,−291)`、座位牌左下 `(−499,−84)`；操作面板 `ops` 底部中央 4 响应位
  (`x≈342..974, y≈488`) + 独立「过」82×82；定缺全屏 bg + 3 个 **118×118** 圆形筒/条/万按钮
  (`x≈530/640/750, y≈523`) + 提示语 + 推荐动画 + 选后遮罩；换三张手牌上方 751×107 长条 +
  手牌遮罩 + 提交后「等待其他玩家选牌...」+ 换完 toast 方向 + 3 张换出牌 + 方向箭头 + 座位
  「选牌中/已选」；每座 `play_efx` 事件大字 + `HuPai` 常驻标 + `hupailist` 血流逐张胡牌张；
  `PengGangMyself` 55×84 横排贴手牌左端、`PengGangLeftAndRight` 49×40 竖列；`wanfa` 顶部一行摘要。
- **雀魂/欢乐/天月**（`.superpowers/mahjong-layout-research/`、`.superpowers/mahjong-visual/`）：
  四家扇区 + 围绕中心面板的方形牌河环；手牌始终明亮；手牌与副露同向贴边；头像/名牌贴各自牌区。

---

## 1. 范围（做 / 不做）

**做**

- 牌桌几何 v21（四家扇区、座位牌、牌背、副露、牌河固定环、中央盘、听牌带、决策带、出牌按钮+
  自家回合 胡/杠槽、四家 callout 提示槽、全屏铺底与全宽顶栏）；
- 组件级重排（`MahjongBoard/River/Meld/SeatChip/Hub/HandBacks/ActionBar(→DecisionTray)`；
  副露改 Board 兄弟层；HuBanner 并入统一座位 callout）；
- 换三张 / 定缺 / 碰杠胡过 / 自家回合操作 的统一「决策带 + 侧栏槽」交互与文案；
- 座位扇区事件大字（碰/杠/胡/自摸/刮风/下雨）+ 常驻胡章 + 血流逐张胡牌张（用现有 `huInfos`）；
- **随附协议小片**：换三张结果 `exchangeResult: { direction, myPick }`（仅本人）与紧凑规则摘要 API。

**不做（YAGNI / 另立片）**

- 不改规则引擎/服务端玩法语义/数据库/admin/结算面板/历史战绩页；
- **不做「过水」提示**：`MahjongPlayerView` 无过水状态、`passedHu` 是协议禁键、`passHuMode` 可配置；
  客户端自推会变规则判断。登记为另立协议片（需只读字段，如 `passHuLock`）——本片不含；
- 不新增 JS 计时器（沿用 `turnDeadlineAt/seconds`）；不改音效 cue 判定；不新做美术素材；
- 不搬参考项目的贴图/字体/绿色皮肤；不重画牌面/牌背素材；
- 不改 `MahjongSettlement` / `history` / 大厅；
- 超宽屏/高屏的「侧区贴安全区边缘」列 P1 候选（见 §5 L1）。

---

## 2. 决策表（v2 修订版）

| # | 决策 | 依据 |
|---|---|---|
| D1 | 沿用 **base 1334×750 构图 + `u = min(W/1334, H/750)` 居中缩放**；背景/顶栏/外框由 CSS **全屏铺满**（不再露出 `$ftl-color-mj-stage` 深色留边；**Board 不直接用 `rects.bar` 定宽**，顶栏是页面层 `100vw` 元素，内容用 layout offset/u 对齐） | 与 v15–v20 同形；2400×1080 不留黑边；`layout()` 135 例含 2400×1080 画布内检查 |
| D2 | 四家座位牌统一 **124×48** 胶囊（头像 38 + 昵称 15/600 单行省略号 + 分数 12 等宽）。**徽标全部移出牌内、贴角浮动**：`缺万/缺条/缺筒` 在**右上角**、状态徽标（`胡(×N) > 听 > 托 > 庄`，最多 1 枚）在**右下角**；角标 36×18（右溢 8、上溢 6 / 下溢 4）。位置：**上家 `1198..1322 × 76..124`、左右家 `12..136 / 1198..1322 × 260..308`、自家 `12..136 × 568..616`**。昵称超出用单行省略号（`text-overflow: ellipsis`，如「江南烟雨客」→「江南烟…」），分数不截断（完整显示/千分位） | 用户 2026-12-14 裁决：保留横向方案，但缺牌与庄/听也贴角浮动、更贴角；牌宽 160→124（−22.5%）；角标不撞任何实体（原型 checks 135 例）；长昵称省略号防撑宽 |
| D3 | 上家牌背（**实际张数 `cardCounts`**）与副露**同一行居中成组**（副露在牌背右侧）：tile 30.53×46、gap 2；副露 tile 同尺寸、overlap 2、组距 6、离牌背 12 | 张数用实际值而非 `14−3m` 公式；最坏 4 杠组宽 557.6（`388.2..945.8`），与右上座位牌留 ≥216 |
| D4 | 左/右家：牌背列固定 `x=180..210.34`（右镜像 `1123.66..1154`）、top 128、pitch 22、**实际张数**决定列高；副露 lane 固定 `x≈214.34..254.74`（右镜像）、top 128、缩放恒 **0.65**（tile 36.4×29.71、overlap 4、组距 8），**删除 0.4 下限动态缩小** | 4 组杠高 451.4 不需要缩；牌背/副露紧邻座位牌 |
| D5 | 自家：**手牌张数 = 实际渲染张数**（`view.hand.length` 或 `revealedHands.tiles.length`），**`drawnSlot` 独立布尔**只表示是否有独立摸牌包裹层/摸牌缝（不由张数反推）；width = `n*tileW + (n−1)*tileGap + (drawnSlot ? drawnGap−tileGap : 0)`（`tileGap=2, drawnGap=12`，避免旧公式多算 2px）；副露横排（tile 47.79×72、overlap 4、组距 8、离手牌 14、底边同基线）在手牌**左端**，手牌+副露成组居中。取消 v20 左竖排 | 覆盖：exchange/lack 13 张；碰后 10 张无 drawnSlot；杠后补牌；血战亮牌 14−3m；血流 13−3m；4 副露无摸牌 1 张；结算后亮牌（原型状态表含 13/14/10/2/1 等） |
| D6 | **牌河固定环**（与副露/听牌/张数解耦，永不跳动）：上/下河 **10 列×2 行**（tile 37.168×56、gap 2），`x=472.16..861.84`，`y=130..244` / `462..576`；左右河 **4 列×5 行**（tile 56×37.168、gap 2），`x=345..575` / `759..989`，`y=256.08..449.92`。四河统一 **20 格**：`raw ≤ 20` 全显无徽标；`raw > 20` ⇒ 窗口 **19 张 + `+N` 徽标（第 20 格）**；输出含 `badgeRect`。**牌河永远只画弃牌**（亮牌不再替换左右河网格，见 D11） | 上河与牌背留 14px 空气；四河围绕 hub；`mahjong-claims.ts` 的 `riverWindow`（原 24/23）同步到 19+N 或改由 layout 输出推导 |
| D7 | 中央盘 **160×160** 固定 `(587..747, 273..433)`（cx=667, cy=353）。**重做内部**：删除旧 66×66 方孔与四扇形徽标结构；内部竖直排布＝倒计时胶囊（13px，≤5s 变红，不新增音效）→ 牌墙数字 34px `font-weight 800` + 「牌墙余牌」11px → 状态 14px bold（≤6 字，超长省略）；**单指针只在 play 相位指向 `currentPlayer`**；claim/rob/exchange/lack 不画单指针，改用座位 chip 高亮（既有 `seatActiveLevel`）+ 状态字表达，倒计时统一显示在盘内 | 14px×6 字 ≈84px 适合圆盘；解决多行动方指针语义缺失 |
| D8 | 听牌带固定在自家河与手牌之间 **`y=580..625`（45 高，无论有无听牌都占带）**：tile 30×45、gap 2、1 行 ≤9 张、水平居中；「听 N 张」标签在行左 8px、垂直居中。**相位门控**：仅 `state ∈ {play, claim, rob}` 展示 `tingTiles` / `tingSeats`（服务端在 `lack` 阶段只要 `lackSuit!==null` 就可能下发听牌；客户端必须门控，避免定缺/重连 lack 出现听牌带与座位「听」章） | 消除河跳动；修复 H4 相位门控 |
| D9 | **决策带（DecisionTray）** 固定浮层 `(387..947, 454..576)`（560×122），**只覆盖自家河**（462..576），不盖中心盘（底 433，距 21）/侧河（底 449.92，距 4）/听牌带（580 起，距 4）/手牌（630 起；选中上浮 10 → 620，距 44）。**只在存在真实待决策时渲染**：exchange 选择、lack 选择、claim/rob 响应；等待态/托管不渲染。面板底不透明（≥0.98） | 修复 H1/H3：原 462..624 盖听牌带且撞上浮牌；高度 122 仍容下 碰杠胡过（56 高按钮）/换三张槽/定缺 66 圆钮 |
| D10 | **操作区真值表**：<br>• `claim/rob`（`state==='claim'/'rob'`）：隐藏「出牌」按钮与侧栏槽；决策带按服务端 `claimsForMe` **实际返回**的选项渲染（顺序 胡→杠→碰→过；`pass` 缺失时（强制胡）不渲染「过」）；rob 文案「抢杠胡 · 来自 X 的杠牌」，来源高亮用 `claimSourceMeldKey` 的副露高亮；claim 文案「X 打出 Y」；<br>• `play`（`state==='play'` 且 `currentPlayer===me`）：**「出牌」按钮始终常驻右下** `(1226..1322, 658..722)`；有 胡/杠 候选时在出牌上方竖排槽显示（`playSlot1 (1226,586,96,64)`→胡、`playSlot2 (1226,514,96,64)`→杠；多杠点「杠」展开牌面选择器）；出牌始终可用（除 `busy`/结算/托管）；拒绝自摸/杠＝直接出牌，不需要「过」；<br>• exchange/lack：走决策带；出牌按钮隐藏；<br>• 非我回合/等待：无决策带；Hub 显示状态 | 修复 H2 死路/条件化；play 的 胡/杠 不遮听牌带（x 1226 起，听牌带 ≤810） |
| D11 | 事件提示座位扇区化：**合并 HuBanner 与事件大字为单一 `SeatCallout`**（不双播），显示在四家 callout 槽：`calloutTop (1162..1314,132..220)`、`calloutLeft (16..168,160..248)`、`calloutRight (1162..1314,316..404)`、`calloutSelf (16..168,468..556)`（152×88，全部与实体矩形零重叠并在原型 checks 内）；内容：事件词（碰/杠/胡/自摸/刮风/下雨，刮风/下雨沿用 `useTableSound` 的同座同牌碰→杠判定）+ 番/来源；**胡牌常驻**：座位牌「胡」章 + 该座 callout 槽挂胡牌张 chip（血流逐张，`view.huInfos` 按座筛选；最多 3 张 + `+N`）；**亮牌渲染**：血战/血流已胡亮牌一律显示在**各自手牌位**（上家牌背行 / 左右牌背列 replaced by 亮牌，方向素材沿用 hand-backs 槽尺寸），**不替换牌河**（牌河仍可见、claim 来源可点，修复 L6）；亮牌去掉 `dim`。banner 锚点＝callout 槽中心（组件居中，不再 `translate(-100%)`） | 修复 H3/H9/L3/L6；`huInfos` 现有字段足够，无协议改动 |
| D12 | 换三张状态机（**无阻塞完成态、无计时器**）：<br>• `exchange` 且我未交：决策带＝选择态（「换三张 · 选 3 张同花色的牌」+ 3 槽预览 + `确认交换`（3 同花才亮）+ 「已选 x/3」；手牌选中上浮 10px+金描边；校验沿用 `exchangeReady`），未交座位数 = `activeSeats.length`（仅 exchange 相位语义）；<br>• `exchange` 且我已交：决策带＝「已提交，等待其他玩家… (已交 4−activeSeats.length/4)」；手牌锁定；<br>• **进入 `lack`**（服务端原子切换）：**立即呈现定缺 UI**；若 view 带 `exchangeResult`，在决策带顶部加一行摘要「换给下家/对家/上家 · 我的 3 张换出牌（小牌面）」并**保持到 `state` 离开 `lack`**（无定时、无动画依赖；挂载/重连到 lack 同样直接显示，不重播动画；reduced-motion 天然无问题）；<br>• 不新增 JS 计时器；不接 NoticeStack（本片无需） | 修复 B1；方向映射：`clockwise`→下家(seat+1)、`counterclockwise`→上家(seat+3)、`opposite`→对家(seat+2)，与 `exchangeTarget` 一致 |
| D13 | 定缺：决策带「请定缺 — 选择你要缺的花色」+ 三个 **66px 圆形大钮**（万红/筒蓝/条绿：新增 `$ftl-color-mj-suit-wan/tong/tiao` token；推荐项金环 + 「推荐」小标，沿用 `lackRecommendation`）；点选即提交 → waiting 态「等待其他玩家定缺 (未定 n=activeSeats.length/4)」+ 座位 chip 即时显示已选者 `缺X`（`lackSuits`）、未选者状态另示；**exchange/lack 阶段座位牌不显示尚未产生的 缺/听 徽标**（缺只在 `lackSuits[seat] !== null` 显示；听按 D8 相位门控） | 修复 H4/H8；`lackSuits/activeSeats` 均需按 `state` 门控 |
| D14 | 碰/杠/胡/过牌面化：claim/rob 决策带内按钮高 56、宽 ≥84（`胡` 金主色 / `杠` / `碰` / `过` 弱化）；`胡/杠/碰` 带 20×30 目标牌面缩略图（`claimsForMe[].tile`）；多杠用牌面列表（20×30 牌面 + 牌名，替换文字「5万」）；`pass` 缺失（强制胡）时不渲染；play 模式胡/杠槽同样支持多杠选择器 | 修复 H2 |
| D15 | 可读性与提示收敛：Hub 状态 ≥14px；手牌「再点一次出牌 / 先打完X」提示**移入 Hub 状态行**（删除 `.mj__hand-hint` 浮条，消除与听牌带 614/625 重叠）；倒计时 ≤5s 仅变红（现有 `Mj_timeup_alarm` 仅在 0 秒，无新增 ≤5s 音效）；不新增 NoticeStack 接线（过水另立片） | 修复 H3/L5/L6 |
| D16 | 置灰清理范围：**删除全部亮牌 `dim`**（Board `shownRevealedHand`、River 亮牌、HandBacks 亮牌）；「不可交互」不再用视觉 opacity 0.45 表达（点击仍由 `handSelectable` 拦）；保留两类**语义化**视觉提示：`lack-blocked`（缺门引导非缺门牌，独立语义类）与 `drawOnly`（血流已胡只能打摸到的牌，摸牌金边高亮 + 其它牌非置灰弱化），由测试精确白名单断言，不再用模糊的「除出局语义」例外 | 修复 H9 |
| D17 | 副露渲染从 `MahjongRiver` 移出，改由 `Board` 直接按画布 `rect` 渲染四家副露兄弟层（`L.melds.*`）；`MahjongRiver` 只负责弃牌网格 + `+N` 徽标 + claimed 描边/可点（亮牌不再进 River）；删除 `meldAxis` 与 negative-local 依赖；布局输出补齐 `meld` 度量（tileW/tileH/overlap/groupGap/axis + rect） | 修复 H5/L2；简化 River 接口 |
| D18 | 顶栏规则摘要：在 protocol `rule-summary.ts` 新增**紧凑一行 API**（如 `buildMahjongRuleSummaryCompact(rules, variant)`），Board 只渲染该函数输出（点击展开完整规则页/弹层），不在客户端拼第二份文案真源 | 修复 H7 |
| D19 | 色板：不改现有 `$ftl-color-mj-*` 色值，**新增**花色/徽标 token（`$ftl-color-mj-suit-wan/tong/tiao` 及徽标变体）到 `uni.scss`；组件禁止裸 hex（`ui-tokens.test.ts` / `mahjong-skin.test.ts` 继续执法） | 修复 H8 |
| D20 | 明确不做：不改结算/战绩/大厅；不改玩法规则；不引入新 JS 计时器；不照搬参考项目素材/代码；超宽/高屏侧区贴安全区列 P1 候选；**过水提示另立协议片** | 范围控制 |

---

## 3. 实现设计

### 3.1 几何总表（base 1334×750，px；精确值见原型）

| 元素 | 位置 / 尺寸 | 备注 |
|---|---|---|
| 顶栏 `bar` | 页面层 `100vw` 全宽，高 `64u`；内容左右对齐屏幕安全边，规则摘要居中 | Board 不直接用 `rects.bar` 定宽 |
| 中央盘 `hub` | `587..747 × 273..433`（160×160，cx 667 / cy 353） | 倒计时胶囊 + 牌墙余牌带标签 + 状态 14px；单指针仅 play |
| 上家牌河 `topRiver` | `472.16..861.84 × 130..244`（10×2，tile 37.168×56） | 固定；与牌背底 116 留 14px |
| 自家牌河 `ownRiver` | `472.16..861.84 × 462..576` | 固定；距 hub 29px；底距听牌带 4px |
| 左/右家牌河 `sideRiver` | 左 `345..575`、右 `759..989`，`y=256.08..449.92`（4×5，tile 56×37.168） | 距 hub 12px；距上下河 12px |
| 听牌带 `ting` | `y=580..625` 居中，30×45 gap2 ≤9 张；标签左 8px | 无听牌也占带（0×0 rect，带位置固定） |
| 手牌 `hand` | `y=630..738`；tile 71.68×108 gap2；width = n×71.68+(n−1)×2+(drawnSlot?10:0)；与副露成组居中 | 13 张无摸牌：`189.1..1144.9`；14 张含摸牌：`147.2..1186.8`；1 副露 11 张含摸牌：`332.4..1150.9` |
| 自家副露 `selfMeld` | tile 47.79×72 overlap4 组距8，底对齐 `y=666..738`，在 hand 左 14px | 1 组宽 135.4；4 杠宽 740.6（mid：melds 183.1，hand 332.4..1150.9；selfFourGang：meld 212..952.6，hand 966.6..1122.0） |
| 上家牌背/副露 | `y=70..116`；牌背 = 实际张数（tile 30.53×46 gap2）+ 副露同排右（同尺寸 overlap2 组距6 距牌背12）；整组居中 | 13 张：`456.5..877.5`（含副露 `455.5..878.5`）；4 杠（2 张牌背+4 组）：`388.2..945.8` |
| 左右家牌背/副露 | 左背 `180..210.34`、左副露 `214.34..254.74`，top 128；pitch 22；副露 0.65 固定 | 右镜像；列高随实际张数 |
| 座位牌 | 上 `1198..1322 × 76..124`；左 `12..136 × 260..308`；右 `1198..1322 × 260..308`；自 `12..136 × 568..616` | 统一 124×48；头像 38；昵称 15 单行省略号；分数 12 |
| 角标浮标（每座 2 槽，允许覆盖自己座位牌两角） | 缺X：右上角 `(plate.right−28 .. plate.right+8, plate.top−6 .. plate.top+12)`；状态：右下角 `(同 x, plate.bottom−14 .. plate.bottom+4)`；36×18，圆角 9 | 缺=花色实心色（万红/条绿/筒蓝）；状态=金/青/灰；`胡×N` 等 ≤3 字适配 36 宽；与 all solid 矩形（除自己座位牌）零交集 |
| 决策带 `prompt` | `387..947 × 454..576`（560×122，overlay，只盖自家河） | 距盘 21 / 侧河 4.08 / 听牌带 4 / 上浮牌 44；只决策时渲染 |
| 出牌按钮 `discard` | `1226..1322 × 658..722`（96×64） | play 态常驻 |
| 自家胡/杠槽 `playSlot1/2` | `1226..1322 × 586..650` / `514..578`（96×64） | 仅 play 有对应候选时显示；不遮听牌带 |
| Callout 槽 | Top `1162..1314 × 132..220`；Left `16..168 × 160..248`；Right `1162..1314 × 316..404`；Self `16..168 × 468..556`（152×88） | 事件大字 + 胡牌张 chip；全部与实体矩形零交集 |

**缩放**：`u=min(W/1334,H/750)`，居中 offset；原型矩阵 9 档画布 × 15 态 = **135 例**
（含 `early` 13 张、`afterPeng` 10 张无摸牌、`fourMeldsNoDrawn` 1 张、`raw20/raw21`、`revealed*`）。

### 3.2 数据映射（现有 view 字段 + 1 个随附协议字段）

| UI | 数据来源 | 边界/门控 |
|---|---|---|
| 换三张选择/提交 | `state==='exchange'`、`activeSeats`（未提交座位）、`windowId` | `activeSeats` 仅在 exchange 阶段表示未提交；其它相位语义不同（play=`[currentPlayer]`、claim=未响应候选、lack=未定缺）→ 使用必须按 `state` 门控 |
| 换三张结果 | **新增** `exchangeResult?: { direction: 'clockwise'\|'counterclockwise'\|'opposite'; myPick: Tile[] }`（仅本人；`direction` 是实际方向，与规则配置 `mahjongRules.exchangeDirection` 区分；`validate.ts` 只接受三值枚举、拒 `'random'`） | 展示在 `state==='lack'` 的决策带顶部摘要，离开 lack 即消失；旧会话缺字段则整行省略；四座防泄漏 |
| 定缺 | `lackSuits[]`、`activeSeats`、`lackRecommendation` | 只在 `state==='lack'` 用 `activeSeats`；已选者 `lackSuits` 非空即显示 缺X |
| 听牌 | `tingTiles[]`、`tingSeats[]` | **仅 `state ∈ {play,claim,rob}` 展示**；exchange/lack 隐藏 |
| 碰杠胡过 | `claimsForMe[]`、`state==='claim'/'rob'`、`claimSource` | 按钮按实际 options 渲染（pass 可缺）；rob 用 `claimSourceMeldKey` |
| 自家回合 胡/杠 | `claimsForMe`（play 分支只有 hu/gang，无 pass）、`drawOnly`（xlch 已胡） | 出牌常驻；胡/杠在侧栏槽；拒绝即出牌 |
| 事件/胡牌张 | `huInfos[]`（`seat/tile/fromSeat/selfDraw/fan/items`，xlch 同座多条）、`melds[][]` 增量 | callout 用现有 FIFO/挂载 seed 不重播；reduced-motion 由下一版 view 出队 |
| 倒计时/指针 | `turnDeadlineAt`/`seconds`、`state`、`currentPlayer` | 指针仅 play→currentPlayer；多行动方用座位高亮 |

**随附协议小片（D12 / 阻断 2 修复）**：
- `packages/shared/src/mahjong/session.ts` + `actions.ts`：session 增加 `exchangeResult` 快照
  （或在 `startExchange` 清空 `exchangePick` 前写入每座换出牌 + direction），`cloneSession` 深拷贝；
  旧 session 缺字段兼容（缺失则不投影）；
- `packages/protocol/src/mahjong/types.ts` + `validate.ts`：`MahjongPlayerView.exchangeResult?`；
  校验三值枚举、3 张同花/合法牌面、仅本人；**不得进入** settlement/record/robot 视图；
- `packages/game-service/src/games/mahjong/view.ts`：仅给 `seat` 本人投 `myPick`；
- 防泄漏测试：四座视角下非本人无 `myPick`/无 `exchangeResult`；`tools/conformance` 断言补
  `exchangeResult` 字段与 `exchangePick` 禁键同族（`LEAK_KEYS` 扩展按前缀/字段断言）；
- 方向→相对方位：`clockwise`→下家 `(seat+1)%4`、`counterclockwise`→上家 `(seat+3)%4`、
  `opposite`→对家 `(seat+2)%4`（4 座×3 方向单测）。

### 3.3 组件职责

- **几何**：`mahjong-layout-v3.ts` 重写为 v21（或新文件 `mahjong-layout-v21.ts` 并切产线）；
  输入为实际张数契约：`self: { discards, meldSizes, handCount, drawnSlot }`；
  `top/left/right: { discards, meldSizes, handCount }`；`tingCount`；无 `14-3m` 公式反推。
  输出：`rects`、`hub`、`rivers`（含 `badgeRect/window*/latestIndex/cols/rows/tileW/H/gap`）、
  `melds`（rect + tileW/H/overlap/groupGap/axis/sizes）、`backs`（count/rect/tileW/H/pitch）、
  `hand`（count/drawnSlot/rect/tile/gap/drawnGap/meldGap/lift）、`ting`、`callouts`、
  `playSlots`、`discard`、`bannerAnchors`、`checks`。删除旧 `RiverLayoutV3.visible/overflow/meldRect/
  laneWidth/meld/fit` 语义（如保留字段名需在 spec/类型注释写新语义）；
  `apps/client/src/game/mahjong-claims.ts` 的 `riverWindow` 24/23 口径同步为 19+N（或由 layout 派生），
  测试 `mahjong-claims.test.ts` 同步。
- **Board**：按新 rect 摆放；**副露改 Board 兄弟层**（不再塞进 River；删除 negative-local 依赖与
  `meldAxis`）；手牌/亮牌去置灰（D16）；决策带/侧栏槽/座位 callout 挂载；顶栏全宽与规则摘要；
  手牌宽度由 `view.hand.length` + `displayTiles` 是否有 drawn 包裹决定 `handCount/drawnSlot`；
  亮牌座位用 `revealedHands.tiles.length` 渲染在手牌位（不替换牌河）。
- **River**：只保留弃牌网格（`align-content:center`，固定 10×2 / 4×5，gap）+ `+N` 徽标（第 20 格）
  + claimed 描边/可点；移除 melds/revealed/meldAxis props（测试同步）。牌河永远画弃牌。
- **Meld**：尺寸由几何传参；自家/上家横排、左右家竖列；暗杠金边沿用。
- **SeatChip**：统一 **124×48**；删除 self 特殊变体；牌内只有头像 38 + 昵称 15/600（单行省略号）+ 分数 12；
  **角标浮标**（不占牌内宽度，允许覆盖自己座位牌右上/右下两角）：右上=缺X（有则必显，花色实心 chip），
  右下=状态 chip（优先级 `胡(×N) > 听 > 托 > 庄`，最多 1 枚；其余省略）；36×18，正文字号 11；
  昵称 `text-overflow: ellipsis`（5+ 字如「江南烟雨客」显示「江南烟…」）；分数完整不截断；
  免费场 `—` 按既有逻辑保留或显 0（实现定，测试锚定）。
- **Hub**：160×160 重做内部（D7）；删除 66×66 方孔/四扇形/旧徽标槽；新增指针仅 play。
- **DecisionTray（复用/替换 ActionBar）**：四模式（claim/rob、exchange 选择+等待、lack 选择+等待）
  + 顶部换牌结果摘要；按钮 56 高、牌面缩略图、多杠牌面列表；`busy` 防双击。
- **SeatCallout**（替代/改造 HuBanner）：callout 槽内事件词 + 番/来源；常驻胡牌张 chip（≤3+N）；
  挂载 seed 不重播；reduced-motion 由下一版 view 出队；无 JS 计时器。
- **动画与 token**：新增 callout/decision 类登记进 `animations.scss` 与
  `apps/client/test/animations.test.ts` reduced-motion 清单；新增花色 token 进 `uni.scss`
  并经 `ui-tokens.test.ts`/`mahjong-skin.test.ts` 校验。
- **规则摘要**：`packages/protocol/src/mahjong/rule-summary.ts` 新增紧凑一行 API + 单测；Board 引用。
- **z-index 分层（固定）**：felt/背景 0 < 牌河/副露 1 < 座位牌/听牌带 2 < 角标浮标（缺/状态） 3 <
  决策带/侧栏槽 4 < callout/选中上浮手牌 5 < 托管遮罩 6 < 弹层/结算 10。托管遮罩覆盖决策区时
  阻止点击；决策带渲染时与托管互斥（测试）。

### 3.4 交互状态机与文案

```
claim/rob（state claim|rob，claimsForMe 非空）：
  决策带：caption（claim「X 打出 Y · 请响应」/ rob「抢杠胡 · 来自 X 的杠牌」）
          + 按 server options 渲染 [胡][杠][碰][过]（pass 可缺；胡/杠/碰带目标牌面）
  → 出牌按钮隐藏
exchange：
  active 含我 → 决策带：标题「换三张 · 选 3 张同花色的牌」+ 3 槽 + 确认交换(3同花亮) + 已选 x/3
  active 不含我 → 决策带：「已提交，等待其他玩家… (已交 4-activeSeats.length/4)」；手牌锁定
lack（原子进入）：
  决策带：若有 exchangeResult → 顶行摘要「换给下家/对家/上家 + 我的 3 张牌面」；
           标题「请定缺 — 选择你要缺的花色」+ [万][筒][条] 66px 圆钮（推荐金环）
  未定他人 → 「等待其他玩家定缺 (未定 n/4)」；已定者座位 chip 显示 缺X
play（currentPlayer === me）：
  出牌按钮常驻；有 胡/杠 候选时：playSlot1=胡（金）/ playSlot2=杠（多杠展开牌面列表）
  等待他人：无决策带；Hub 状态「等待 X 出牌」+ 指针指向 currentPlayer
```

---

## 4. 测试判据（实现阶段）

**说明**：原型 `ALL GREEN` 只是设计自洽检查（手写原型 + 合成态，不是生产组件渲染）。实现验收以
以下测试与真实构建截图为准。

1. **几何单测**（v21 layout）：9 档 × 15 态 135 例 `checks === []`；钉死：
   - `hand` 13 张无摸牌 `189.1..1144.9`；14 张含摸牌 `147.2..1186.8`；11 张含摸牌+1 副露 `332.4..1150.9`
     （自副露 `183.1..318.5`）；`afterPeng` 10 张无摸牌 `374.3..1109.1`；4 杠无摸牌 `fourMeldsNoDrawn`
     手牌 1 张 `1008.5..1080.1`；`raw20` 四河 `20+0`；`raw21` `19+2`；
   - 四河矩形与 19+N 窗口 + `badgeRect`；`ting` 0/1/6/9 与无听牌时 `ownRiver.top===462` 恒等；
   - `prompt (387,454,560,122)` 且 `prompt.right/**不**与 hub/左右河/ting/hand/plates/callouts/
     playSlots/discard 相交`；`discard (1226,658)`；`playSlot1/2`；四 callout 槽与实体零交集；
   - 座位牌四矩形（124×48）与八个角标槽（每座 lack 右上 / status 右下，36×18）：角标画布内、
     仅允许覆盖自己座位牌、与其它实体零交集；昵称超长用省略号且不撑宽牌面、分数不截断；
   - 所有新增输入为实际张数契约（无 `14-3m` 反推）；不同张数/副露组合覆盖。
2. **协议/shared 测试**：`exchangeResult` 快照写入/`cloneSession`/旧会话缺字段/超时自动换牌路径；
   4 座视角防泄漏（仅 `seat` 有 `myPick`）；`validate` 三值枚举、3 张同花、拒 `'random'`；
   direction→方位 4×3；conformance 交换往返断言；紧凑规则摘要单测。
3. **组件测试**（Board/River/Meld/Hub/SeatChip/DecisionTray/Callout）：
   - 手牌/亮牌**全部**无置灰：Board `shownRevealedHand`、HandBacks/River 亮牌不再有 `dim`；
     `lack-blocked` 与 `drawOnly` 语义类精确白名单断言；非我回合手牌无 `disabled` 视觉类；
   - 决策带只在真实待决策渲染（等待/托管不渲染）；claim/rob 隐藏出牌按钮、按 server options
     渲染、强制胡无「过」、rob caption/来源副露高亮；play 出牌按钮始终与 胡/杠 并存、busy 防双击；
   - exchange/lack 13 张无摸牌位、等待计数 = 4−activeSeats.length、lack 立即呈现（含最后一手提交者/
     重连 lack/reduced-motion 不重播）；`exchangeResult` 摘要仅 lack 阶段显示；
   - 听牌/座位「听」在 exchange/lack 门控隐藏，进入 play 第一帧出现；
   - `prompt`/选中上浮/hand-hint（已移入 Hub）/callout/banner 锚点/托管遮罩与 z-index 互斥；
     血流多条胡牌张、挂载 seed 不重播、reduced-motion 由下一版出队；
   - River 只渲染弃牌/徽标/claim 高亮；副露兄弟层 rect；claims `riverWindow` 19+N。
4. **源码闸**：新动画类进 reduced-motion 清单；花色新 token 进 `uni.scss` 且组件无裸 hex；
   `animations.test` 禁新 JS 计时器。
5. **全量**：`pnpm -C apps/client test`、`pnpm -C apps/client run lint`（vue-tsc）、
   `pnpm -C packages/protocol test`、`pnpm -C packages/shared test`、`pnpm -C packages/game-service test`、
   conformance 相关 slice；真浏览器截图覆盖 1334×750、1623×750、1334×1000、2400×1080（H5 构建）。
6. **本阶段原型证据**：`node docs/superpowers/specs/2026-12-14-mahjong-table-v21-geometry.mjs`
   → `ALL GREEN (135 cases)`；mockup 11 张截图（§7）无破图、无控制台错误；原型/截图不是实现保证。

---

## 5. 错误处理与边界

- 副露最多 4 组、尺寸归一 3/4；听牌 >9 钳 9；手牌张数下限 1（`fourMeldsNoDrawn` = 1 张）；
  牌河 `raw>20` 恒 `19+N`，`raw=20` 满格无徽标；四河同口径；`badgeRect` 落在第 20 格。
- 决策带只盖自家河，不盖盘/侧河/听牌带/手牌；不渲染时下方信息完整可见。
- 亮牌：各座亮牌永远渲染在手牌位（backs 槽），不替换牌河；血流已胡者仍可出牌/被 claim。
- 高屏（1334×1000 / 1334×1334）：base 构图居中缩放，上下留绒面；顶栏全宽贴屏顶、框全屏；
  侧区贴安全区列 P1 候选（登记，不在本片）。
- 超宽屏（2400×1080）：base 居中，绒面/顶栏/框全屏铺满；侧区元素仍在 base 构图内（约离屏边
  240px 物理），P1 候选。
- 小画布 `u<0.38` 微窗文案风险沿用 v20 登记；新 class 一律 `--mj-u` 缩放或登记。
- reduced-motion：callout/决策带入场降级；无 animationend 时由下一版 view 出队；无 JS 计时器。
- 重连/回放：全部由快照驱动；挂载 seed 不重播事件 callout；重连到 lack 直接呈现定缺 + 换牌摘要。
- 过水提示：本片不做（另立协议片）。

---

## 6. 风险

1. **v20 刚上线即被取代**：v20 的听牌/副露/河基线与测试需成批重写（`mahjong-layout-v3.test.ts`、
   `mahjong-board.test.ts`、`mahjong-river.test.ts` 等）。回滚面是**整片 commit revert / 分支/tag**，
   不是「保留一个 layout 文件可切回」。
2. **协议随附小片**（`exchangeResult`）改动 shared/session/actions/protocol validate/view/conformance；
   若拆步：先落布局与操作提示，换牌结果摘要后补（但 D12 选择/等待态不依赖该字段）。
3. **决策带/侧栏槽/托管/callout 层叠**：需按 §3.3 z-index 表与组件测试锁定。
4. **顶栏全屏铺底与框**：只改麻将 Board 作用域样式；不碰 `LandscapeStage` 其它玩法。
5. **组件测试锚点大面积更新**：实现按「几何单测 → 协议测试 → 组件测试 → 真构建截图」顺序推进。
6. **紧凑规则摘要新 API**：需 protocol 单测防止与完整摘要文案漂移。

---

## 7. 涉及文件与产物

**本阶段（已产出，待用户确认摆法）**

- 设计 spec：`docs/superpowers/specs/2026-12-14-mahjong-table-v21-design.md`（本文件）
- 几何原型：`docs/superpowers/specs/2026-12-14-mahjong-table-v21-geometry.mjs`（135 例自检）
- mockup 与截图（`.superpowers/mahjong-v21/`，gitignored）：`mockup.html`、`shoot.mjs`、
  `shots/{normal,claim,exchange,lack,melds,hu,selfplay,stress,longname,normal-wide-2400x1080,lack-wide-2400x1080,normal-tall-1334x1000}.png`（定稿：124×48 牌 + 双角浮标 + 昵称省略号）

**实现阶段（预期，完整清单）**

- 客户端几何/组件：`apps/client/src/game/mahjong-layout-v3.ts`（或新 v21）、`mahjong-claims.ts`、
  `components/table/mahjong/{MahjongBoard,MahjongRiver,MahjongMeld,MahjongSeatChip,MahjongHub,
  MahjongActionBar(→DecisionTray),MahjongHuBanner(→SeatCallout),MahjongHandBacks,MahjongTile}.vue`、
  `styles/animations.scss`、`uni.scss`、`pages/table/table.vue`（如涉及接管/弹层接线）
- protocol：`packages/protocol/src/mahjong/types.ts`、`validate.ts`、`rule-summary.ts`（紧凑 API）
  及单测
- shared：`packages/shared/src/mahjong/session.ts`、`actions.ts` 及单测
- game-service：`packages/game-service/src/games/mahjong/view.ts` 及单测
- conformance：`tools/conformance/src/lib/assert.ts` 与相关 slice（`exchangeResult` 防泄漏/一致性）
- 测试：`apps/client/test/{mahjong-layout-v21,mahjong-board,mahjong-river,mahjong-hub,
  mahjong-seat-chip,mahjong-action-bar,mahjong-hand-backs,mahjong-tile-meld,mahjong-claims,
  animations,ui-tokens,mahjong-skin}.test.ts`（新增或重写）、protocol/shared/game-service 对应测试
- 旧 spec 标注：`docs/superpowers/specs/2026-12-06-mahjong-meld-left-ting-center-design.md` 顶部
  标注 v21 supersede 范围（待用户确认后落）

---

## 8. 设计对抗审查记录（2026-12-14，独立 reviewer 单轮）

结论：**阻断 4 / 高 10 / 低 6**；全部处置如下（阻断已修，高全部处置，低已采纳/登记）。

### 阻断（已修）
1. **B1 换三张完成态阻塞/计时器/reduced-motion/重连矛盾** → D12 改为：进入 `lack` 立即呈现定缺
   UI；换牌结果作为 `lack` 决策带顶部摘要常驻到离开 lack；无 2s/2.5s 阻塞态、无 JS 计时器、
   reduced-motion/重连安全；补对应测试判据（§4.3）。
2. **B2 `myExchangePick` 无服务端来源/泄漏/文件清单不全** → 改为随附协议小片 `exchangeResult:
   { direction, myPick }`：shared session 快照 + clone + actions 清空前写入；view 仅本人投；
   validate 三值枚举/牌面/仅本人；conformance 防泄漏；方向映射写死并测 4×3；§7 补齐文件。
3. **B3 张数/摸牌位输入契约缺失与公式错误** → 几何输入改实际渲染张数（`handCount` via
   `view.hand.length`/`cardCounts`/`revealedHands.tiles.length`）+ 独立 `drawnSlot`；删 `14-3m`
   反推；修 `drawnGap` 公式；新增 `early/afterPeng/fourMeldsNoDrawn/raw20/raw21` 等状态；
   mockup exchange/lack 改 13 张；原型重跑 135 例全绿。
4. **B4 过水提示无数据源/撞禁键/与可配置规则冲突** → 本片删除过水提示，登记另立协议片
   （只读字段），D15/§3.4 同步移除。

### 高（已处置）
- **H1 等待态决策带常驻遮挡** → D9：只在真实待决策渲染；等待态仅 Hub 状态；play 胡/杠改侧栏槽。
- **H2 play 自摸/杠与出牌死路、claim/rob 条件化** → D10 真值表：play 出牌常驻；claim/rob 隐藏出牌
  并按 server options 渲染（pass 可缺/强制胡）；rob 独立文案与来源副露高亮。
- **H3 数值碰撞/层叠** → 决策带改 `(454..576)` 只盖自家河；选中上浮 10px 不撞；hand-hint 移入 Hub
  状态；callout 四槽纳入原型 rect/checks；banner 锚点改槽中心；补 z-index 分层表；托管互斥测试。
- **H4 定缺阶段听牌门控** → D8/§3.2：`tingTiles/tingSeats` 仅 `play/claim/rob` 展示；补测试。
- **H5 副露 River 负局部坐标矛盾** → D17：副露改 Board 兄弟层；River 只画弃牌/徽标/claim。
- **H6 原型/截图覆盖假绿** → 原型扩至 135 例并纳入 prompt/callout/playSlots/raw20 等 checks；spec §4
  明示原型自检≠实现保证；组件测试判据扩充；截图覆盖 4 档画布。
- **H7 文件清单遗漏** → §7 补 shared/session+actions、validate、conformance、animations+测试、
  uni.scss+token 测试、claims/riverWindow、rule-summary 紧凑 API、bar 全屏解耦。
- **H8 花色色板与「不改色板」冲突** → D19 新增 `$ftl-color-mj-suit-*` token，D16 措辞改为不改现有
  色值、仅新增 token；组件禁止裸 hex。
- **H9 `dim`/置灰范围不清与假绿例外** → D16 列全三处亮牌去 dim；删「除出局语义」例外；保留
  `lack-blocked`/`drawOnly` 语义类白名单并测。
- **H10 Hub 内部/指针/多行动方** → D7 重定义 Hub 内部结构与字号；指针仅 play→currentPlayer；
  多行动方用座位高亮；补 Hub 新锚点测试。

### 低（采纳/登记）
- L1 高屏/超宽留白：登记为 P1；§3.1/§5 说明全屏 bar/felt/frame 与 base 构图解耦；截图补
  1334×1000/2400×1080。
- L2 输出契约/River 字段：§3.3 列明新输出字段与新语义；`riverWindow` 同步 19+N。
- L3 徽标溢出/胡牌张位置：D2 优先级（缺 + 胡×N>听>托>庄，最多 2 枚）；胡牌张 chip 固定放
  callout 槽（≤3+N，纳入 checks）。
- L4 取代范围/回滚面：§头部列全被取代项（v20 D1–D6/D8 等）；§6 回滚面改整片 revert；
  v20 spec 待用户确认后标 supersede。
- L5 activeSeats 相位门控/≤5s 音效/字段撞名：§3.2 写死相位语义；D15 改为仅变红、沿用 0 秒既有
  提示音；`exchangeResult.direction` 与规则 `exchangeDirection` 区分 + validate 枚举。
- L6 xlch 已胡者 claim/双播：D11 亮牌改为手牌位、不替换牌河（claim 可点）；HuBanner 与事件大字
  合并为单一 SeatCallout；刮风/下雨沿用 useTableSound 同座同牌判定；reduced-motion 由下一版 view
  出队。

### 产品侧修订（用户确认，2026-12-14）

用户反馈：整体布局可以，但头像/昵称/徽标占宽太长 → 依次评审 A/B/C 紧凑方案后，用户裁决：
**保留横向座位牌方案，将缺牌与庄/听等状态全部改为贴角浮动，昵称超长用省略号**。最终定稿：

- 座位牌 `160×56 → 124×48`（头像 38、昵称 15/600、分数 12；去掉牌内徽标列）；
- 角标浮标 `36×18`：右上角=缺X（右溢 8、上溢 6），右下角=状态 chip（右溢 8、下溢 4），
  覆盖自己座位牌两角为设计，其余实体零交集；缺/状态优先级与原 D2 一致（缺必显 + 状态最多 1 枚）；
- 昵称单行省略号（预览以「江南烟雨客」→「江南烟…」验证）；分数完整不截断；
- 四家牌卡锚点随之更新（D2 / §3.1 / §4），callout 槽保持原位置不变（与角标留 ≥4px 间隙）；
- 原型重跑 `ALL GREEN (135 cases)`，最终 mockup 12 张截图覆盖 1334×750 / 2400×1080 / 1334×1000。

### 实现计划审查补充裁决（2026-12-14）

- **D9「等待态不渲染决策带」口径**：以 D12/D13/§3.4 与交接为准——`exchange`/`lack` 阶段我已提交的等待态渲染**只读等待式决策带（无按钮）**（可含 exchangeResult 摘要）；`play` 等待他人、`claim/rob` 非我 active、托管时不渲染决策带。
- **conformance `exchangeResult` 防泄漏**：不把 `exchangeResult` 加入全局 `LEAK_KEYS`（本人 lack 视图合法携带该字段）；改为有判别力的四座隔离断言（本人 myPick 等于提交牌、非本人无该字段、`exchangePick` 仍为全局禁键）。
- **rob 生产形态**：服务器抢杠窗口为 `state='claim' + windowId='rob:N'`；客户端 `isRob` 必须同时识别 `state==='rob'` 与 `windowId` 前缀 `rob:`。
- **代码审查补充（2026-12-14）**：callout 槽 x 统一为原型代码 `1162..1314`（修正本文 D11/§3.1 笔误）；lack 决策带带 exchangeResult 时用紧凑单行 header（摘要缩略图 16×24）保证 560×122 不溢出；SeatCallout 紧凑尺寸（main 26px/chip 14×21）保证 88px 槽不溢出；claim 来源过滤始终保留「过」；reconnect 首个非空 view 只 seed 不补播；drawnSlot 优先由 `lastDrawTile` 推导以覆盖杠后补牌。
