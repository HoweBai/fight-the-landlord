# 川麻红金 v20：碰杠左竖排 + 听牌居中（设计）

状态：已确认（2026-12-06，用户裁决：碰杠**全部**放听牌左侧空区；听牌放中间）。
> **v21 草案（2026-12-14，待用户确认）拟取代本 spec**：D1（碰杠左竖排）、D2（听牌居中）、
> D3（自家河随听牌跳动）、D4（标签位置）、D5（`meldAxis` 与 §2.5 局部坐标帧）、
> D6/D8（河/副露 checks 与几何）。以 `2026-12-14-mahjong-table-v21-design.md` 为准；
> 未列出的部分（视觉 token、音效、claim 窗口、动画纪律）仍有效。
范围：客户端布局（`mahjong-layout-v3.ts` + `MahjongRiver.vue` + `MahjongBoard.vue`）+ 测试。
不动：协议 / 服务端 / 数据库 / admin / 对家与左右家副露 / 听牌尺寸 30×45 / 动作带几何。

## 0. 背景与需求

v19 现状（base 1334×750）：

- 自家碰杠条：手牌上方**居中**（`selfMeld` 中心 = centerCx=667），y 569.2–614；有动作区时左移避让。
- 听牌行：贴手牌行左端 `x=146.23`，2 行×5 列（158×92），y 511（有副露时 462.2）。

用户要求：**碰杠牌与听牌提示位置交换**——听牌提示放中间，碰杠牌放到（右侧或）左侧空区；
2026-12-06 最终裁决：**碰杠全部放听牌左侧空区**（多行竖排），听牌居中。

几何硬约束（论证见会话评估与 §3）：

1. 正中位置被自家牌河占住（x 511–823 / 12 列 433–901）⇒ 听牌居中必须下移到手牌上方带。
2. 2 行×5 列听牌高 92 > 手牌上方垂直预算 47.2（上家碰杠时 hub 可用仅 ≈162，最小 160）
   ⇒ 听牌必须改 1 行 9 张（45 高）。
3. 右侧副露带上方被右家牌河块压到只剩 3.36px（I11）⇒ 右侧无法多行；左侧竖区
   x≈90–311（受左家牌河块 314.99 限制）、y 128–614 足够 4 组竖排（203.2 高、最宽 106.94）。

## 1. 决策表

| # | 决策 | 依据 |
|---|---|---|
| D1 | 碰杠**全部**放左侧竖排：`x = hand.left(146.23)`，宽 = 最大组宽（3 张 81.20 / 4 张 106.94），底边对齐 `handTop - handClearance = 614`，组自下而上堆叠（column-reverse，旧组不动、新组在上），组距 8、组高 44.8；最多 4 组 ⇒ 顶 ≤ 410.8 | 用户裁决 + 左侧净空实测 |
| D2 | 听牌改 **1 行 × 9 列**（`tingPerRow: 5→9`，`tingMax` 仍 9）：宽 = cols×30+(cols−1)×2（9 张 286），水平居中于 `centerCx`，`y = handTop − handClearance − 45 = 569` | 垂直预算 47.2；用户接受 1×9 |
| D3 | 自家河上移只跟**听牌带**（45）挂钩：`ownRiverBottom = bandH ? bandTop − gap : handTop − clearance`；不再随副露高度变化（解耦）。听牌带出现/消失时河/hub 上跳 49px，与旧版碰杠带跳动同款，可接受 | 左侧竖排不占河上方空间 |
| D4 | 「听 N 张」标签移到听牌行**左侧** `8u`、垂直居中（`translate(-100%, -50%)`） | 原「上方 18u」会压自家河下沿（带顶 569 − 18 = 551 < 河底 565.2） |
| D5 | `MahjongRiver` 新增 `meldAxis?: 'row' \| 'column'`（**缺省 null 时行为完全不变**）：条带方向 = `meldAxis === 'column' ? 'column-reverse' : (vertical ? 'column' : 'row')`；**仅** self 的 `column-reverse` 配 `align-items: flex-start`（组左缘贴 hand.left，混宽组不中移）；`MahjongMeld :vertical` 仍用原 `vertical`（self=false，牌面不转） | 修审查阻断：不得把左右家 `column` 变成 `column-reverse` |
| D6 | checks：新增 `selfMeld×leftRiver / leftBacks / leftMelds / ownRiver / hub`；删除 `actions×selfMeld`；其余不动 | 新位置的新相交面 |
| D7 | 不做：不改听牌牌面尺寸/文案/样式；不动左右/对家副露；不新增动画/计时器；不改动作带 218 几何；不改协议 | YAGNI |
| D8 | `rivers.self.meld.contentW` **保留字段名**（与侧家 lane 同为「布局轴内容长」：self/侧家=纵向，对家=横向），更新 v3 类型注释与「v2 严格超集」措辞；数值 = 竖排总高（4 组 203.2）；`scale` 恒 1 | 避免改动接口名；注释当前写明「自己为横向宽度」会误导 |

## 2. 实现设计（几何数字，base 1334×750）

### 2.1 听牌行（D2/D4）

- `tingCols = min(tingCount, 9)`，`tingRows = tingCount ? 1 : 0`；
- `tingW = cols*30 + (cols−1)*2`（1→30，5→158，6→190，9→286）；
- 居中：`tingX = centerCx − tingW/2`（9 张：524–810；1 张：652–682）；
- `tingY = handTop − handClearance − tingH`（= 569，高 45）；
- 标签：`left = ting.rect.left − 8u`，`top = ting.rect.top + ting.rect.height/2`，`transform: translate(-100%, -50%)`。

### 2.2 自家碰杠竖排（D1）

```
bandH   = tingCount ? 45 : 0
bandTop = handTop − handClearance − bandH
ownRiverBottom = bandH ? bandTop − gap : handTop − handClearance
selfMeld.w = sizes.length ? max(groupW(sizes)) : 0   // groupW = n*meldTileW − (n−1)*overlap
selfMeld.h = count ? count*meldTileH + (count−1)*groupGap : 0
selfMeld   = rect(hand.left, handTop − handClearance − h, w, h)
```

- 1 组：y 569.2–614（与听牌行同带）；2 组：y 516.4–614；4 组杠：y 410.8–614，x 146.23–253.17。
- 删除旧逻辑：`selfMeld.left = centerCx − w/2` 与「与动作区冲突左移」。
- 清空与动作带/自家河/听牌的重叠：`actions.left=1107.66`（远）、`ownRiver.left ≥ 432.99`、
  `leftRiver.left ≥ 314.99`、`leftBacks ⊆ [12,42]`、`leftMelds ⊆ [46.34,86.74]`、`hand.top=630`。

### 2.3 River 竖排副露（D5）

- props 增 `meldAxis?: 'row' | 'column'`（默认 null）。条带方向：
  `meldAxis === 'column' ? 'column-reverse' : (vertical ? 'column' : 'row')`；
  **左右家（meldAxis 缺省）保持现值 `column` 不动**（mahjong-river.test.ts:229 继续绿）。
- 仅 `meldAxis === 'column'` 时 `alignItems: 'flex-start'`（组左缘对齐 hand.left；混宽组不中移）。
- `MahjongMeld :vertical` 仍用 `vertical`（self=false，牌面不转）。
- Board `riverProps`：自家河传 `meldAxis: 'column'`（`seat === me.value`）。

### 2.4 自家河（D3）

`ownRiverBottom` 公式见上；`ownRiverH` 仍 114。mid 态 hub 可用 **162.2**（≥160，compact），
其余态不变。`centerBottom = ownRiver.top − gap` 自动跟随。

### 2.5 自副露局部坐标帧（审查高 3）

`rivers.self.meldRect` 是画布坐标；Board `localRect` 转成河内局部坐标后：

- 4 组 + 听牌：local top = 410.8 − 451 = **−40.2**；4 组无听牌：410.8 − 500 = **−89.2**；
- 1 组 + 听牌：local top = 118.2、local bottom = 163 > 河容器高 114（向下越界 49）。

因此必须依赖 `MahjongRiver.vue` 既有 `overflow: visible`（:146）与 `.mj-river__melds` 的
z-index:1（:281-288）；**实现不得把负/越界局部坐标钳 0**。Board 测试仿侧家 I14（:782-795）
加断言：自副露 local top < 0（4 组 + 听牌态）且 style top 原样透传。

## 3. 测试判据（含审查高 2 的锚点漏改清单）

1. `mahjong-layout-v3.test.ts`
   - 听牌：0 张 0×0；1/5/6/9 张 → 1 行、宽 30/158/190/286、`left = centerCx − w/2`、`top = 569`；
     2668×1500（u=2）等比。
   - 听牌带：ting>0 时 `ownRiver.top = 451`；ting=0 且无副露时 500；有副露但无听牌仍 500（解耦）。
   - 自副露：1/2/4 组位置与尺寸（x=146.23、底=614、宽=81.2/81.2/106.94、高=44.8/97.6/203.2）；
     `rivers.self.meldRect === rects.selfMeld`；4 组杠 + 听牌 + 左家 29 弃牌 + 自家 17 弃牌 ⇒
     `leftRiver.left − selfMeld.right ≥ 60`、`ting.left − selfMeld.right ≥ 270`、checks 空。
   - 七档 × 十五态 checks 全绿（原样）；新增上述极端态。
   - **已知必改锚点**：`:360-380 / :382-395 / :397-410 / :437-443 / :490`（听牌块整体重钉）、
     `:539-552`（自副露 contentW 451.75→203.2、width→106.94、top→410.8，浮点用 toBeCloseTo）、
     `:625` tingPerRow 断言 5→9；`:613-618` `[5,2,3,3,4]` 用例 contentW→**203.2（竖排总高）**、
     meldRect.width→**106.94**；`mid` 态 `hub.r` 81.2→**81.1**（162.2/2）；删除/改写
     `actions×selfMeld` 相关断言、I11「右侧河底 565.84 vs 副露顶 569.2 = 3.36px」改为左列间隙守护、
     v19「贴手牌左缘 / 128.76 / 10.76」用例改写为中央带语义；`rivers.self.meldRect` 与
     `rects.selfMeld` 比较用 toEqual（各自 tr() 非同一对象）。
2. `mahjong-board.test.ts`
   - `.mj__ting` 9 张：`left 524px / top 569px / width 286px / height 45px`、9 列 grid；
   - **`:826-844` 6 张用例**：5 列 158×92 → **6 列 190×45**（1 行）；
   - 标签（**改写 `:1209-1235`，含 :1224 的 −18u 断言**）：`left = ting.left − 8u`、
     `top = ting.top + 22.5px`、`transform: translate(-100%, -50%)`；
   - 自家 River `meldAxis === 'column'`；对家/侧家不受影响；
   - 自副露局部坐标帧（§2.5）：4 组 + 听牌态 local top < 0 且原样透传；
   - `.mj__hand-hint` 静态样式 `top: -16px`（避开听牌带底 614）。
3. `mahjong-river.test.ts`
   - 左右家 `column` 断言（:229）保持绿；新增：`meldAxis='column'` → `flex-direction: column-reverse` + `align-items: flex-start`。
4. 全量：`pnpm -C apps/client test` + `pnpm -C apps/client run lint` 全绿。

## 4. 边界与错误处理

- 听牌 > 9 张：钳制 9（现状）；1 张时行宽 30、标签左移后不与左家牌河块相交（y 582–601 > 565.84）。
- 0 副露：`selfMeld` 0×0，checks 跳过零尺寸；`Math.max` 前置 `sizes.length` 守卫（审查低 7）。
- 副露组尺寸非法：沿用 `normalizeSeat`（≤3 → 3，>3 → 4，最多 4 组）。
- 组数变化 → 竖排矩形向上生长；column-reverse 保证已展示组不动。
- `.mj__hand-hint`（审查低 4）：`top: -20px` → **`-16px`**，避免与听牌带底缘 614 重叠 4px；
  听牌带与出牌提示可同时出现（二者都在 play 阶段）。
- 无新增时钟/动画；新位置与既有元素 **x/y 均不相交**（除上述 hand-hint 已修）。

## 5. 风险

- 听牌带出现/消失时**自家河上跳 49px**（500→451）；hub 在 normal 态上移 24.5px（266→241.5），
  mid 态高度 200→162.2（审查低 5 修正；D3 已裁决可接受）。
- 听牌行 1×9 后与自家河底仅 **4.0px** 垂直间隙（569 − 565），后续改听牌尺寸/河高需重算。
- 4 组杠竖排顶 410.8 与 hub 同高但 x 不相交（146–253 vs 567–767）；若未来 hub 左移需重算。
- 左列最坏空隙：左家牌河 8 列时 `ting.left(524) − leftRiver.right(507.33) = 16.67`（最紧）；
  12 列时 95.01（见代码审查 Minor 1 修正）。
- **登记（代码审查 Minor 6）**：极小画布 u<≈0.377（画布 <~507×285，现实机型不触发）时，
  「听 N 张」标签（固定 12px 字号、不随 u 缩）右下角可轻蹭自家河左下角 ≤~2px；标签不在 checks。
  后续若要兼顾微窗口，把标签字号/padding 改为 `calc(* var(--mj-u))` 或纳入布局矩形。
- App 需重打 APK 才能看到（H5 部署即生效）。

## 6. 涉及文件

- `apps/client/src/game/mahjong-layout-v3.ts`（听牌/副露/河带/checks/注释）
- `apps/client/src/components/table/mahjong/MahjongRiver.vue`（meldAxis）
- `apps/client/src/components/table/mahjong/MahjongBoard.vue`（label 样式 + riverProps 传 meldAxis + hand-hint top）
- `apps/client/test/mahjong-layout-v3.test.ts`、`apps/client/test/mahjong-board.test.ts`、
  `apps/client/test/mahjong-river.test.ts`（审查阻断 1 补入）
- v15/v19 spec 标注 supersede（听牌位置部分）

## 7. 审查记录（2026-12-06，独立对抗审查 sonnet 单轮）

处置：阻断 1 / 高 2 / 低 5，全部采纳并已修订本 spec。

- 阻断 1（D5 公式反转左右家组序）→ 仅 `meldAxis==='column'` 走 `column-reverse`；缺省保持
  `vertical?'column':'row'`；mahjong-river.test.ts:229 继续绿；文件清单补 river 测试。
- 高 2（锚点假绿/必红清单）→ §3 增加 `:625` tingPerRow、`:613-618` contentW/width、
  mid `hub.r 81.1`、board `:826-844` 6 张 190×45 的必改清单。
- 高 3（局部坐标帧未设计）→ 新增 §2.5：负 top/−89.2、向下越界 163>114、依赖 overflow+z-index、
  Board 断言防钳 0。
- 低 4（hand-hint 与听牌带重叠 4px）→ `top:-20px→-16px`，纳入 §3/§4。
- 低 5（数值）→ 3.8→4.0、hub 跳动改为 river 49/hub 24.5、162.4→162.2 统一。
- 低 6（contentW 契约）→ 保留字段名、更新类型注释与超集措辞（D8）。
- 低 7（空组 max → −Infinity）→ 伪码加 `sizes.length` 守卫。
- 低 8（混宽组中移）→ self column 用 `align-items:flex-start`（D5）。

## 8. 代码审查记录（2026-12-06，独立 reviewer sonnet 单轮，`d4e4fb92..HEAD`）

Critical 无 / Important 无；Minor 6 条，处置：

1. 「左侧河块最坏 95.01」实为最大间隙 → 改为双断言：8 列最紧 **16.67**、12 列 95.01（已修复）。
2. `v2 的严格超集` 措辞未同步 → 注释改为「v2 的超集；v20 起 self 的 contentW 为纵向总高」（已修复）。
3. 自副露缺 2 组用例 → 补 2 组（97.6 高 / top 516.4）（已修复）。
4. Board 局部坐标用例自证循环 → 改为解析 style px 后 `toBeCloseTo(−365.1/−40.2)`（已修复）。
5. 侧家缺 `align-items:flex-start` 反向守护 → 已补 `not.toContain`（已修复）。
6. 极小画布 u<≈0.377 标签蹭河角 ≤2px → **登记**（§5），现实机型不触发。
