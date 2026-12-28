# 川麻红金 v20：碰杠左竖排 + 听牌居中（实现计划）

依据：`docs/superpowers/specs/2026-12-06-mahjong-meld-left-ting-center-design.md`（已过设计对抗审查）。

## Global Constraints

- 纯客户端：只动 `apps/client`；不碰 protocol / 服务端 / 数据库 / admin。
- 不新增计时器/动画；不改 `mahjong-layout-v2.ts`；不改动作带 218/右锚 50.34/90.74 几何。
- 每个任务：先改/写测试 → 跑红 → 最小实现 → 跑绿 → 提交（attribution `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`）。
- 定向测试命令：`pnpm -C apps/client exec vitest run test/<file>.test.ts`。
- 最终全量：`pnpm -C apps/client test` + `pnpm -C apps/client run lint`。

## T1 布局 v3：听牌 1×9 居中 + 左竖排副露 + 河带解耦

Files：`apps/client/src/game/mahjong-layout-v3.ts`、`apps/client/test/mahjong-layout-v3.test.ts`

### 测试（先写，预期红）

`mahjong-layout-v3.test.ts`：

1. 听牌块重钉（改写 `:360-380`、`:382-395`、`:397-410`、`:437-443`、`:490`）：
   0 张 0×0；1/5/6/9 张 → rows 恒 1、宽 30/158/190/286、
   `left = 667 − w/2`（652/588/572/524）、`top = 569`；2668×1500 → (1048, 1138, 572, 90)。
2. 听牌带耦合：`ting>0` ⇒ `rects.ownRiver.top = 451`；`ting=0 且无自副露` ⇒ 500；
   `自副露有、ting=0` ⇒ 仍 500（解耦证明）。
3. 自副露竖排（改写 `:539-552`）：1 组 `rect(146.23, 569.2, 81.2, 44.8)`、contentW 44.8；
   4 组杠 `rect(146.23, 410.8, 106.94, 203.2)`、contentW 203.2（**toBeCloseTo**）；
   `[5,2,3,3,4]` ⇒ width 106.94、contentW 203.2；`rivers.self.meldRect` 与 `rects.selfMeld`
   用 **`toEqual`**（两处各自 `tr()`，非同一对象）。
4. 新极端态：`self: seat(17, [4,4,4,4])`、`top: seat(8)`、`left: seat(29)`、`ting: 9` ⇒
   `leftRiver.left − selfMeld.right ≈ 61.82 ≥ 60`（toBeCloseTo）、
   `ting.left − selfMeld.right ≈ 270.83 ≥ 270`、checks 空。
5. 改写：`mid` 态 `hub.r → 81.1`；token `tingPerRow → 9`；删除 `actions×selfMeld` 断言；
   I11 用例改为「4 组杠 vs 左家 8 列/29 弃牌」两个间隙守护；v19「贴手牌左缘/128.76/10.76」
   用例整体替换为中央带语义（ting 与自家河纵向 ≈4.0、与左家河块横向 ≈95.01）。
6. 七档 × 十五态 checks 全绿（原样保留）。

`mahjong-board.test.ts`（同步改，仅布局派生值，T1 后全文件须绿）：`:797-824` 听牌 9 张改
`left 524 / top 569 / width 286 / height 45 / repeat(9, 30px)`；`:826-844` 6 张改
`repeat(6, 30px) / 宽 190 / 高 45`（1 行）。标签用例 `:1209-1235` 因差值公式未变（仍是
`ting.top − 18u`），T1 时用动态期望仍绿，留到 T3 改。

红：`pnpm -C apps/client exec vitest run test/mahjong-layout-v3.test.ts`（+ 同跑 board 文件确认）。

### 实现（`layoutBase`：整块替换 :423-432，删 :426-427 的 selfMeldContentW/selfMeldW 声明；保留 :432 ownRiverH）

```ts
// —— 底部栈（先算听牌带：河底随带）——
const tingCount = Math.min(input.tingCount, T.tingMax);
const tingCols = Math.min(tingCount, T.tingPerRow);
const tingRows = tingCount ? Math.ceil(tingCount / T.tingPerRow) : 0;
const tingW = tingCols * sc(T.tingW) + Math.max(0, tingCols - 1) * gapT;
const tingH = tingRows * sc(T.tingH) + Math.max(0, tingRows - 1) * gapT;
const bandTop = handTop - sc(T.handClearance) - tingH;          // tingH=0 时即 614
const ownRiverBottom = tingH ? bandTop - gap : handTop - sc(T.handClearance);

const selfSizes = input.bySlot.self.meldSizes;
const groupW = (n: number) => n * meldTileW - (n - 1) * meldOverlap;
const selfMeldW = selfSizes.length ? Math.max(...selfSizes.map(groupW)) : 0;
const selfMeldH = selfSizes.length
  ? selfSizes.length * meldTileH + (selfSizes.length - 1) * meldGroupGap
  : 0;
const selfMeld = selfMeldH
  ? rect(hand.left, handTop - sc(T.handClearance) - selfMeldH, selfMeldW, selfMeldH)
  : rect(0, 0, 0, 0);
```
- 删除 `selfMeld.left = centerCx - …`（:498）与动作区冲突左移块（:581-587）。
- `centerCx` 计算后生成 ting：`rect(centerCx - tingW/2, bandTop, tingW, tingH)`；删除旧 ting 块（:667-682）。
- `rivers.self.meld.contentW = selfMeldH`（竖排总高）；`rects` 不变。
- Token `tingPerRow: 5 → 9`；`RiverMeldV3.contentW` 注释改为「对家横向宽度；自己/侧家纵向长度」；
  文件头 v19 注释改为 v20 语义。
- checks：删 `['actions','selfMeld']`；增 `['selfMeld','leftRiver'] ['selfMeld','leftBacks']
  ['selfMeld','leftMelds'] ['selfMeld','ownRiver'] ['selfMeld','hub']`。

绿 + 提交：`feat(mahjong): v20 听牌 1×9 居中 + 自副露左竖排（布局）`。

> 注：本提交后 `mahjong-board.test.ts` 中听牌坐标/标签用例会红，由 T3 修复；本任务只保证布局测试绿。

## T2 River：`meldAxis` 竖排副露条

Files：`apps/client/src/components/table/mahjong/MahjongRiver.vue`、`apps/client/test/mahjong-river.test.ts`

### 测试（先写）

- 既有左右家用例（:229 附近）**加反面断言** `not.toContain('column-reverse')`（`column` 是
  `column-reverse` 的子串，只断言 toContain('column') 守护不了组序反转）；
- 新增：`direction:'my'` + **显式传 `meldRect`**（否则落 legacy 分支，测不到 meldAxis）+ `meldAxis:'column'`
  ⇒ 条带 `flex-direction: column-reverse; align-items: flex-start`；`MahjongMeld` 的 `vertical` 仍 false。

### 实现

```ts
meldAxis?: 'row' | 'column';
// withDefaults: meldAxis: undefined（可选，缺省 undefined）
const meldDir = computed(() =>
  props.meldAxis === 'column' ? 'column-reverse' : vertical.value ? 'column' : 'row',
);
// meldStripStyle：flexDirection: meldDir.value,
//   alignItems: props.meldAxis === 'column' ? 'flex-start' : 'center',
```
- `MahjongMeld :vertical="vertical"` 不变。

绿 + 提交：`feat(mahjong): River 副露条支持竖排轴（meldAxis）`。

## T3 Board：接线 + 标签左挂 + hand-hint 避让

Files：`apps/client/src/components/table/mahjong/MahjongBoard.vue`、`apps/client/test/mahjong-board.test.ts`

### 测试（先写/改）

- `.mj__ting` 9 张：`left: 524px / top: 569px / width: 286px / height: 45px`、`repeat(9, 30px)`；
- 6 张：`repeat(6, 30px)`、宽 190、高 45（替换原「5 列 158×92」用例，T1 已改）；
- 标签（改写 `:1209-1235`，含 `:1224` 的 `- 18u` 断言）：`left = ting.left − 8u`、
  `top = ting.top + ting.height/2`、`transform: translate(-100%, -50%)`；
- 自家 River `meldAxis === 'column'`；左右/对家无 `meldAxis`；
- 自副露局部坐标帧（阻断 1）：fixture 钉为**自家 0 弃牌 + 4 组 + 9 张听牌**（自家河 8 列，
  `left = 146.23 − 511.33 = −365.1`）；**不得 toContain 字面 `-40.2px`**（实际浮点
  `-40.19999999999999`）——从 style 解析 px 后 `toBeCloseTo(−40.2)` / `toBeCloseTo(−365.1)`；
- `.mj__hand-hint` 静态样式改为 `top: calc(-16px * var(--mj-u))`（**先确认 `--mj-u` 在 `.mj`
  根已定义**；若未定义则改在根样式补 `--mj-u: <u>px` 或改用内联 u 缩放），断言含该 calc；
  原固定 −16px 在 u<1 时仍会侵入听牌带（clearance 随 u 缩，提示顶不缩）。

### 实现

```ts
// tingLabelStyle
left: `${layout.value.ting.rect.left - 8 * layout.value.u}px`,
top: `${layout.value.ting.rect.top + layout.value.ting.rect.height / 2}px`,
transform: 'translate(-100%, -50%)',

// riverProps
meldAxis: seat === me.value ? ('column' as const) : undefined,

// .mj__hand-hint { top: calc(-16px * var(--mj-u)); }
```
（`me` 的取值方式以 Board 现有写法为准；模板已用 `me`。注释残留 2×5 一并改：
`MahjongBoard.vue:11/:267/:1653`、`mahjong-layout-v3.ts:10`。）

绿 + 提交：`feat(mahjong): 听牌标签左挂 + 自副露竖排接线 + 出牌提示避让`。

## T4 文档 supersede + 全量验证

- v15 spec §1.3 与 v19 spec 的听牌位置行加「v20 supersede」标注。
- `pnpm -C apps/client test`（全量）+ `pnpm -C apps/client run lint` 全绿；
  `git status` 干净。
- 代码审查（独立 reviewer，**`f30579cc..HEAD`**，不含计划文档提交）→ Critical/Important 修复。
- 视觉验收边界：jsdom 测不出 flex 方向/竖排叠放观感——H5 部署测试服后真浏览器/真机确认；
  本机不为此起全栈（登记为部署验收项）。
- 提交：`docs(mahjong): v20 supersede 标注 + 验证读数`。

## 回归命令与预期

| 命令 | 预期 |
|---|---|
| `pnpm -C apps/client exec vitest run test/mahjong-layout-v3.test.ts` | 全绿（T1 后） |
| `pnpm -C apps/client exec vitest run test/mahjong-river.test.ts` | 全绿（T2 后） |
| `pnpm -C apps/client exec vitest run test/mahjong-board.test.ts` | 全绿（T3 后） |
| `pnpm -C apps/client test` | 全绿 |
| `pnpm -C apps/client run lint` | 无错误 |

## 计划审查记录（2026-12-06，独立对抗审查 sonnet 单轮）

处置：阻断 1 / 高 4 / 低 6，全部采纳并已修订本计划。

- 阻断 1（局部坐标浮点断言必红）→ fixture 钉「自家 0 弃牌 + 4 组 + 听牌」；断言改为解析 px 后
  `toBeCloseTo`，不再 toContain 字面值。
- 高 2（必改锚点不全）→ T1/T3 明确列出 `:360-380/:382-395/:397-410/:437-443/:490/:539-552` 与
  board `:1209-1235`（含 :1224 的 −18u）。
- 高 3（中间提交红）→ T1 同步更新 board `:797-844`（仅布局派生值），每任务提交时相关文件全绿。
- 高 4（column 子串假绿）→ 左右家用例加 `not.toContain('column-reverse')`。
- 高 5（noUnusedLocals/撞名）→ T1 整块替换 :423-432、删 selfMeldContentW、保留 ownRiverH。
- 低 6/7（toEqual/toBeCloseTo）→ 已写入测试判据。
- 低 8（u<1 提示侵入）→ hand-hint 改 `calc(-16px * var(--mj-u))`（先验 `--mj-u` 定义）。
- 低 9（legacy 分支）→ river 新用例显式传 `meldRect`。
- 低 10（注释残留 2×5）→ 列入 T3 实现清单。
- 低 11（审查范围/视觉边界）→ 代码审查范围改 `f30579cc..HEAD`；视觉验收登记为部署后项。
