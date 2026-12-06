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

1. 听牌块重钉：0 张 0×0；1/5/6/9 张 → rows 恒 1、宽 30/158/190/286、
   `left = 667 − w/2`（652/588/572/524）、`top = 569`；2668×1500 → (1048, 1138, 572, 90)。
2. 听牌带耦合：`ting>0` ⇒ `rects.ownRiver.top = 451`；`ting=0 且无自副露` ⇒ 500；
   `自副露有、ting=0` ⇒ 仍 500（解耦证明）。
3. 自副露竖排：1 组 `rect(146.23, 569.2, 81.2, 44.8)`、contentW 44.8；
   4 组杠 `rect(146.23, 410.8, 106.94, 203.2)`、contentW 203.2；`[5,2,3,3,4]` ⇒
   width 106.94、contentW 203.2；`rivers.self.meldRect === rects.selfMeld`。
4. 新极端态：`self: seat(17, [4,4,4,4])`、`top: seat(8)`、`left: seat(29)`、`ting: 9` ⇒
   `leftRiver.left(314.99) − selfMeld.right(253.17) = 61.82 ≥ 60`、`ting.left − selfMeld.right = 270.83 ≥ 270`、checks 空。
5. 改写：`mid` 态 `hub.r → 81.1`；token `tingPerRow → 9`；删除 `actions×selfMeld` 断言；
   I11 用例改为「4 组杠 vs 左家 8 列/29 弃牌」两个间隙守护；v19「贴手牌左缘/128.76/10.76」
   用例整体替换为中央带语义（ting 与自家河纵向 4.0px、与左家河块横向 95.01）。
6. 七档 × 十五态 checks 全绿（原样保留）。

红：`pnpm -C apps/client exec vitest run test/mahjong-layout-v3.test.ts`。

### 实现（`layoutBase`）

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

- 既有左右家 `flex-direction: column`（:229 附近）保持绿。
- 新增：`direction:'my'` + `meldAxis:'column'` ⇒ 条带 `flex-direction: column-reverse; align-items: flex-start`；
  `MahjongMeld` 的 `vertical` 仍 false（牌面不转）。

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
- 6 张：`repeat(6, 30px)`、宽 190、高 45（替换原「5 列 158×92」用例）；
- 标签：`left = ting.left − 8u`、`top = ting.top + ting.height/2`、`transform: translate(-100%, -50%)`；
- 自家 River `meldAxis === 'column'`；左右/对家无 `meldAxis`；
- 自副露局部坐标帧：自家 4 组 + 9 张听牌 ⇒ 条带 style 含 `left: -365.1px; top: -40.2px`（负值原样透传，不钳 0）；
- `.mj__hand-hint` 静态样式含 `top: -16px`。

### 实现

```ts
// tingLabelStyle
left: `${layout.value.ting.rect.left - 8 * layout.value.u}px`,
top: `${layout.value.ting.rect.top + layout.value.ting.rect.height / 2}px`,
transform: 'translate(-100%, -50%)',

// riverProps
meldAxis: seat === me.value ? ('column' as const) : undefined,

// .mj__hand-hint { top: -16px; }
```
（`me` 的取值方式以 Board 现有写法为准；模板已用 `me`。）

绿 + 提交：`feat(mahjong): 听牌标签左挂 + 自副露竖排接线 + 出牌提示避让`。

## T4 文档 supersede + 全量验证

- v15 spec §1.3 与 v19 spec 的听牌位置行加「v20 supersede」标注。
- `pnpm -C apps/client test`（全量）+ `pnpm -C apps/client run lint` 全绿；
  `git status` 干净。
- 代码审查（独立 reviewer，`7fe90fcc..HEAD`）→ Critical/Important 修复。
- 提交：`docs(mahjong): v20 supersede 标注 + 验证读数`。

## 回归命令与预期

| 命令 | 预期 |
|---|---|
| `pnpm -C apps/client exec vitest run test/mahjong-layout-v3.test.ts` | 全绿（T1 后） |
| `pnpm -C apps/client exec vitest run test/mahjong-river.test.ts` | 全绿（T2 后） |
| `pnpm -C apps/client exec vitest run test/mahjong-board.test.ts` | 全绿（T3 后） |
| `pnpm -C apps/client test` | 全绿 |
| `pnpm -C apps/client run lint` | 无错误 |

## 计划审查记录

（待计划对抗审查后填写）
