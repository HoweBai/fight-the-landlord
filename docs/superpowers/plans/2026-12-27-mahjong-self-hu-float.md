# 麻将自家胡牌浮动手牌上方 + 去除方位字 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 自家胡牌/自摸事件 + 常驻胡牌张从左侧贴边槽改为浮动在自家底组（副露+手牌）正上方居中单行带；左列只归上家；自家胡状态角标取消并与听牌带互斥；座位牌去掉上/对/下可视文字（读屏用 role=group+aria-label 保留）。

**Architecture:** 纯客户端。`mahjong-layout-v21.ts` 重锚 `callouts.self`（480×44，`hubCx` 居中，`top = handTop - 6 - 44`，1334×750 为 `{427,580,480,44}`）并仅豁免 `calloutSelf×ting` 一对碰撞；`MahjongSeatCallout` 增 `variant: 'stack' | 'row'`（row 平铺规则、chips nowrap、z-index 7 压过托管遮罩 z 6）；`MahjongBoard` 自家传 row、胡时隐藏自家 `胡/胡×N` 状态角标、`myHuShown` 兜底隐藏听牌带、`relationLabelOf` 替代 `relationOf`；`MahjongSeatChip` 删除 `relation`/`.mj-chip__rel`，`relationLabel` 挂 `.mj-chip__nameline` 的 `role="group"` + `aria-label`。

**Tech Stack:** Vue 3 `<script setup>`, uni-app, Vitest + @vue/test-utils, SCSS tokens, TypeScript（vue-tsc lint）。

**Spec:** `docs/superpowers/specs/2026-12-27-mahjong-self-hu-float-design.md`（已通过设计对抗审查并修订）

**Mock:** `docs/superpowers/demos/2026-12-27-mahjong-mockup-r1c.png` / `...-annotated.png`

## Global Constraints

- `dev` 分支；一任务一 commit；提交信息末尾 `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`（CLAUDE.md 规则）。
- TDD：每任务先写失败测试 → 跑红（记录失败信息）→ 最小实现 → 跑绿 → 提交。
- 纯客户端；不改协议/服务端/规则/结算/音效/voice；不新增计时器/动画（沿用 `anim-callout-pop`/既有 queue/reduced-motion/settlement 机制）。
- 样式只用设计 token/`var(--mj-u)` 等；`MahjongSeatCallout.vue`/`MahjongSeatChip.vue` 源闸禁裸 `1px`、裸 hex、带单位 `line-height`、`infinite`；`MahjongSeatChip.vue` 源闸禁 `animation`。
- 布局数值：`selfCalloutW = 480`、`selfCalloutH = 44`；`callouts.self = rect(hubCx - 240, handTop - 6 - 44, 480, 44)`；1334×750 = `{ left: 427, top: 580, width: 480, height: 44 }`，`bannerAnchors.self = { x: 667, y: 602 }`。
- 碰撞：`solidNames` 保留 `calloutSelf`；主循环只跳过 `calloutSelf×ting` 一对；新增显式 check 文案 `calloutSelf×ownRiver 相交`、`calloutSelf×hand 相交`、`calloutSelf×hub 相交`、`calloutSelf 距自家河不足 4`、`calloutSelf 距手牌不足 4`、`calloutSelf 未水平居中`、`calloutSelf 未贴手牌上`、`calloutSelf 尺寸异常`；删除旧 `calloutSelf 未贴左`、`calloutSelf 未贴底组`。
- `MahjongSeatCallout` row 规则必须平铺两条：`.mj-callout--row { … z-index: 7; }` 与 `.mj-callout--row .mj-callout__chips { flex-wrap: nowrap; }`；基础 `.mj-callout` 保持 `z-index: 5`；Board `.mj__trustee-mask` 保持 z 6。
- 本机 `pnpm` 不在 PATH，用 `corepack pnpm`。定向测试命令：
  `corepack pnpm -C apps/client test -- --run test/mahjong-layout-v21.test.ts test/mahjong-board.test.ts test/mahjong-seat-callout.test.ts test/mahjong-seat-chip.test.ts`
- 基线（2026-12-27 改动前）：上述 4 个文件 136 tests 全绿。

## Review Focus

1. 布局：`callouts.self` 精确 rect/中心/top 公式在 1334、宽屏、高屏、1623 HUD 全对；400 例 + 256 例矩阵 checks 全空；只豁免 `calloutSelf×ting`，仍检查与河/手牌/按钮/副露/座位牌/角标。
2. callout row：默认 stack 零回归；row 的 `flex-direction: row`、`white-space: nowrap`、独立 chips `flex-wrap: nowrap`、`z-index: 7`；无新裸色值/裸 1px。
3. Board：自家 callout 为 row 且位于 `layout.callouts.self`；自家胡时 `self-status` 不渲染且不回落 `已报听`；`myHuShown` 在非 xlch、isOut=false 时也能隐藏听牌带；托管 + 自家胡浮条仍在 DOM；对手 callout/角标零变化。
4. Chip：任何 props 无 `.mj-chip__rel`；`relationLabel` 渲染在 `.mj-chip__nameline` 的 `role="group"` 与 `aria-label`（值即 `上家/下家/对家`，self 无）；源码不含 `:relation=` 且 `\brelation\s*\??:` 不命中 `relationLabel`。
5. 测试不改语义凑绿：断言行号/关键条件（非 xlch + isOut=false、declaredTing、托管）齐全。

---

### Task 0: 提交计划（含审查记录）

**Files:** `docs/superpowers/plans/2026-12-27-mahjong-self-hu-float.md`（及同步后的 spec）

- [x] 确认计划与 spec 的修订已落盘并提交，保证工作区干净后开工：
```bash
git add docs/superpowers/specs/2026-12-27-mahjong-self-hu-float-design.md docs/superpowers/plans/2026-12-27-mahjong-self-hu-float.md
git commit -m "docs: 麻将自家胡牌浮动手牌上方+去方位字实现计划及计划对抗审查

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

### Task 1: 布局 v21 —— 自家浮条 rect / token / checks

**Files:**
- Modify: `apps/client/src/game/mahjong-layout-v21.ts`
- Test: `apps/client/test/mahjong-layout-v21.test.ts`
- Test: `apps/client/test/mahjong-board.test.ts`（仅同步 `:1723` 旧公式断言，保证本任务提交时全绿）

**Interfaces:**
- Produces：`MAHJONG_TABLE_TOKENS_V21.selfCalloutW = 480`、`selfCalloutH = 44`；
  `callouts.self: Rect`（新公式）；`bannerAnchors.self: Point`（新中心）；
  checks 新文案；`layout.checks` 对 `calloutSelf×ting` 豁免。
- Consumes：既有 `hubCx`、`handTop`、`ownRiver`、`hubRect`、`rects`、`solidNames`。

- [x] **Step 1: 写失败测试（改期望 + 新增用例）**

在 `apps/client/test/mahjong-layout-v21.test.ts`：

1) `base 1334×750 锚点` 的 normal 用例：
```ts
closeRect(l.callouts.self, { left: 427, top: 580, width: 480, height: 44 });
expect(l.bannerAnchors.self).toEqual({ x: 667, y: 602 });
```
（替换原 `closeRect(l.callouts.self, { left: 16, top: 460, width: 152, height: 96 });` 与
`expect(l.bannerAnchors.self).toEqual({ x: 92, y: 508 });`）

2) 宽屏用例（`宽屏：左右扇区贴安全边…`，原 `close(l.callouts.self.left, 16, tol);` 附近）：
```ts
close(l.callouts.self.left + l.callouts.self.width / 2, W / 2, tol);
close(l.callouts.self.width, 480, tol);
close(l.callouts.self.height, 44, tol);
```
（删除 `close(l.callouts.self.left, 16, tol);`）

3) 高屏用例（`高屏：顶部贴顶…`）：
```ts
close(l.callouts.self.top, H - 170, tol);
close(l.callouts.self.left + l.callouts.self.width / 2, W / 2, tol);
close(l.callouts.self.height, 44, tol);
```
（替换 `close(l.callouts.self.top, H - 290, tol);` 与 `close(l.callouts.self.height, 96, tol);`）

4) HUD 几何锚点（1623.08×750 hud1.4）用例：
```ts
close(l.callouts.self.top, 630 - 6 - 44, 0.01);
close(l.callouts.self.left, W / 2 - 240, 0.05);
close(l.callouts.self.width, 480, 0.01);
close(l.callouts.self.height, 44, 0.01);
```
（替换 `close(l.callouts.self.top, 630 - 14 - seatH - 12 - 96, 0.05);`）

5) 新增用例（放在 base anchors describe 内）：
```ts
it('自家浮条：只豁免 calloutSelf×ting 一对，仍避开河/手牌/按钮/副露/座位牌', () => {
  const l = mahjongTableLayoutV21(1334, 750, STATES.top29!);
  expect(l.ting.rect.width).toBeGreaterThan(0);
  expect(hit(l.callouts.self, l.ting.rect)).toBe(true);
  expect(l.checks).toEqual([]);
  expect(hit(l.callouts.self, l.rivers.own.rect)).toBe(false);
  expect(hit(l.callouts.self, l.hand.rect)).toBe(false);
  expect(hit(l.callouts.self, l.playSlots.first)).toBe(false);
  expect(hit(l.callouts.self, l.playSlots.second)).toBe(false);
  expect(hit(l.callouts.self, l.melds.self.rect)).toBe(false);
  expect(hit(l.callouts.self, l.seatPlates.self)).toBe(false);
});
```

6) 源码闸用例（`源码包含响应式锚点 check 文案…`）：
```ts
for (const needle of [
  'leftPlate 未贴左',
  'rightPlate 未随中线弹性',
  'leftMelds 未随中线弹性',
  'hubCy 未随中线弹性',
  '左河未随中线垂直居中',
  'leftBacks 未随中线弹性',
  'playSlots 未随 discard 上移',
  'bannerAnchors.${side} 非 callout 中心',
  'ting.band 位置/尺寸异常',
  'bar 输出非全宽/64u',
  'calloutSelf 未水平居中',
  'calloutSelf 未贴手牌上',
  'calloutSelf 尺寸异常',
  'calloutSelf 距自家河不足 4',
  'calloutSelf 距手牌不足 4',
  'calloutSelf×ownRiver 相交',
  'calloutSelf×hand 相交',
  'calloutSelf×hub 相交',
]) {
  expect(code, needle).toContain(needle);
}
expect(code).not.toContain('calloutSelf 未贴左');
expect(code).not.toContain('calloutSelf 未贴底组');
// 只豁免 calloutSelf×ting 一对：solidNames 仍含 calloutSelf，主循环不得整项排除
expect(code).toContain("filter((k) => k !== 'prompt')");
expect(code).not.toMatch(/filter\([^)]*calloutSelf/);
expect(code).toMatch(/a === 'calloutSelf' && b === 'ting'/);
expect(code).toMatch(/a === 'ting' && b === 'calloutSelf'/);
expect(code).not.toMatch(/a === 'calloutSelf' \|\| b === 'calloutSelf'/);
```

7) token 表用例（`主 token 表与原型一致…`）追加：
```ts
expect(MAHJONG_TABLE_TOKENS_V21.selfCalloutW).toBe(480);
expect(MAHJONG_TABLE_TOKENS_V21.selfCalloutH).toBe(44);
```

8) 同步 `apps/client/test/mahjong-board.test.ts` 高设计画布用例（约 `:1723`）：
```ts
    near(styleNum(w, '.mj-callout--self', 'top'), r2(m.height - 170));
    near(styleNum(w, '.mj-callout--self', 'left'), r2(m.width / 2 - 240));
    near(styleNum(w, '.mj-callout--self', 'width'), 480);
    near(styleNum(w, '.mj-callout--self', 'height'), 44);
```
（替换原 `near(styleNum(w, '.mj-callout--self', 'top'), r2(m.height - 242 - seatH));`）

- [x] **Step 2: 跑红**

`corepack pnpm -C apps/client test -- --run test/mahjong-layout-v21.test.ts test/mahjong-board.test.ts`
预期失败：normal rect 仍为 `{16,460,152,96}`、bannerAnchors.self `{92,508}`、源码闸缺新 check 文案、token 未定义、board 的 callout--self 位置仍为旧公式等。

- [x] **Step 3: 最小实现 `mahjong-layout-v21.ts`**

1) token（`calloutW: 152, calloutH: 96,` 附近）：
```ts
  /// 自家胡牌浮条（2026-12-27）：自家底组正上方居中单行带，事件 + 最多 3 张胡牌张 + +N。
  selfCalloutW: 480,
  selfCalloutH: 44,
```

2) `callouts.self`（`const callouts = { … self: rect(outer + 4, selfPlateTop - 12 - calloutH, calloutW, calloutH), };` 替换 self 项）：
```ts
    self: rect(
      hubCx - T.selfCalloutW / 2,
      handTop - 6 - T.selfCalloutH,
      T.selfCalloutW,
      T.selfCalloutH,
    ),
```

3) `bannerAnchors`（`const bannerAnchors = { … };` 整体替换）：
```ts
  const center = (r: Rect): Point => ({
    x: r.left + r.width / 2,
    y: r.top + r.height / 2,
  });
  const bannerAnchors = {
    top: center(callouts.top),
    left: center(callouts.left),
    right: center(callouts.right),
    self: center(callouts.self),
  };
```
（`Point` 已定义/导入；如未导入用已有类型即可。）

4) 主碰撞循环（`if (hit(rects[a]!, rects[b]!)) {` 之前）加豁免：
```ts
      if (
        (a === 'calloutSelf' && b === 'ting') ||
        (a === 'ting' && b === 'calloutSelf')
      ) {
        continue;
      }
```
`solidNames` 保持 `Object.keys(rects).filter((k) => k !== 'prompt')`（不得排除 `calloutSelf`）。

5) prompt 检查之后新增显式检查：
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

6) 响应式锚点检查：
- 删除 `if (!near(callouts.self.left, outer + 4)) checks.push('calloutSelf 未贴左');`
- 删除 `if (!near(bottom(callouts.self), selfPlateTop - 12)) checks.push('calloutSelf 未贴底组');`
- 在附近新增：
```ts
  if (!near(callouts.self.left + callouts.self.width / 2, FW / 2)) {
    checks.push('calloutSelf 未水平居中');
  }
  if (!near(callouts.self.top, handTop - 6 - T.selfCalloutH)) {
    checks.push('calloutSelf 未贴手牌上');
  }
  if (
    !near(callouts.self.width, T.selfCalloutW) ||
    !near(callouts.self.height, T.selfCalloutH)
  ) {
    checks.push('calloutSelf 尺寸异常');
  }
```

- [x] **Step 4: 跑绿**

`corepack pnpm -C apps/client test -- --run test/mahjong-layout-v21.test.ts test/mahjong-board.test.ts` → 全绿。

- [x] **Step 5: 提交**

```bash
git add apps/client/src/game/mahjong-layout-v21.ts apps/client/test/mahjong-layout-v21.test.ts apps/client/test/mahjong-board.test.ts
git commit -m "feat(client): 麻将自家胡牌浮条布局锚点与碰撞检查

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

### Task 2: MahjongSeatCallout row 变体

**Files:**
- Modify: `apps/client/src/components/table/mahjong/MahjongSeatCallout.vue`
- Test: `apps/client/test/mahjong-seat-callout.test.ts`

**Interfaces:**
- Produces：`variant?: 'stack' | 'row'`（默认 `'stack'`）；row 根类 `mj-callout--row`。
- Consumes：既有 slot/active/huInfos/u/done 逻辑不变。

- [x] **Step 1: 写失败测试**

`mahjong-seat-callout.test.ts`：
1) `base` 夹具加字段：
```ts
const base = {
  slot: 'right' as 'top' | 'left' | 'right' | 'self',
  variant: 'stack' as 'stack' | 'row',
  active: null as { main: string; sub?: string } | null,
  seq: 0,
  huInfos: [] as MahjongHuInfo[],
  u: 1,
};
```
2) 文件顶部（`const style = …` 后）加共用规则读取 helper：
```ts
function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?:^|[\\n}])\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(style);
  expect(m, `${selector} 规则必须存在`).not.toBeNull();
  return m![1]!.replace(/\s+/g, ' ');
}
```
3) 新增用例：
```ts
it('variant=row：根挂 mj-callout--row；默认/stack 不挂；row 单行 + chips nowrap + z-index 7 源码闸', () => {
  const row = mountCallout({
    slot: 'self',
    variant: 'row',
    active: { main: '自摸', sub: '1 番' },
    huInfos: [huInfo(0)],
  });
  expect(row.classes()).toContain('mj-callout--row');
  expect(row.classes()).toContain('mj-callout--self');
  expect(row.find('.mj-callout__main').text()).toBe('自摸');
  expect(row.find('.mj-callout__chip').exists()).toBe(true);

  const stack = mountCallout({ slot: 'right' });
  expect(stack.classes()).not.toContain('mj-callout--row');

  const rowRule = rule('.mj-callout--row');
  expect(rowRule).toContain('flex-direction: row');
  expect(rowRule).toContain('flex-wrap: nowrap');
  expect(rowRule).toContain('white-space: nowrap');
  expect(rowRule).toContain('z-index: 7');
  expect(rowRule).toContain('calc(4px * var(--mj-u, 1) * var(--mj-hs-soft, 1))');
  expect(rule('.mj-callout--row .mj-callout__chips')).toContain('flex-wrap: nowrap');
  expect(rule('.mj-callout')).toContain('z-index: 5');
  // 覆盖顺序：row 规则必须在基础 .mj-callout 之后（同特异性，顺序决定 z-index 7 生效）
  const baseAt = style.search(/\.mj-callout\s*\{/);
  const rowAt = style.search(/\.mj-callout--row\s*\{/);
  expect(rowAt).toBeGreaterThan(baseAt);
});
```
（原 HUD 用例里的局部 `rule()` 可保留或改用顶部 helper，二选一，避免重复声明冲突。）

- [x] **Step 2: 跑红**

`corepack pnpm -C apps/client test -- --run test/mahjong-seat-callout.test.ts`
预期：row 根无 `mj-callout--row`，`.mj-callout--row` 规则不存在。

- [x] **Step 3: 实现 `MahjongSeatCallout.vue`**

1) props `withDefaults` 增：
```ts
    variant?: 'stack' | 'row';
```
默认值：
```ts
    variant: 'stack',
```
2) 模板根节点 class：
```html
    :class="[`mj-callout--${slot}`, { 'mj-callout--row': variant === 'row' }]"
```
3) 样式（`.mj-callout { … }` 之后平铺追加）：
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
不要改动 `.mj-callout` 基础 `z-index: 5` 与既有 `__event/__main/__sub/__chip/__more` 规则。

- [x] **Step 4: 跑绿**

`corepack pnpm -C apps/client test -- --run test/mahjong-seat-callout.test.ts` → 全绿（既有源闸无裸 1px/hex/line-height 违例）。

- [x] **Step 5: 提交**

```bash
git add apps/client/src/components/table/mahjong/MahjongSeatCallout.vue apps/client/test/mahjong-seat-callout.test.ts
git commit -m "feat(client): 麻将座位 callout 支持 row 变体（自家浮条）

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

### Task 3: MahjongSeatChip 去方位文字 + role/aria

**Files:**
- Modify: `apps/client/src/components/table/mahjong/MahjongSeatChip.vue`
- Test: `apps/client/test/mahjong-seat-chip.test.ts`

**Interfaces:**
- 删除：`relation?: '上' | '对' | '下' | null` prop 与 `.mj-chip__rel` 节点/样式。
- 保留：`relationLabel?: string`（默认 `''`），输出到 `.mj-chip__nameline` 的 `role="group"` + `:aria-label="relationLabel || undefined"`。

- [x] **Step 1: 写失败测试**

`mahjong-seat-chip.test.ts`：
1) `UI 修复…` 用例里 `themed` 删除 `relation: '上',`，改为：
```ts
    const themed = mountChip({
      side: 'left',
      relationLabel: '上家',
    });
    expect(themed.classes()).toContain('mj-chip--side-left');
    const line = themed.find('.mj-chip__nameline');
    expect(line.exists()).toBe(true);
    expect(line.find('.mj-chip__rel').exists()).toBe(false);
    expect(line.attributes('role')).toBe('group');
    expect(line.attributes('aria-label')).toBe('上家');
    expect(themed.find('.mj-chip__name').text()).toBe('枫叶');
    const plainLine = mountChip({}).find('.mj-chip__nameline');
    expect(plainLine.attributes('role')).toBeUndefined();
    expect(plainLine.attributes('aria-label')).toBeUndefined();
```
2) 源码闸用例追加：
```ts
  it('去方位字：无 mj-chip__rel 节点/规则；源码无 relation prop（不误伤 relationLabel）', () => {
    expect(code).not.toContain('mj-chip__rel');
    expect(code).not.toMatch(/:relation=/);
    expect(code).not.toMatch(/\brelation\s*\??:/);
    expect(code).toContain('relationLabel');
    expect(code).toMatch(/:role="relationLabel \? 'group' : undefined"/);
  });
```
3) 同步 `apps/client/test/mahjong-board.test.ts`（先把 Board 侧改好，避免中间提交红）：
- 默认夹具（约 `:1905-1915`）：删除 `expect(selfChip.props('relation')).toBeNull();` 与
  `expect(rightChip.props('relation')).toBe('下');`，改为：
  ```ts
  expect(selfChip.props('relationLabel')).toBe('');
  expect(rightChip.props('relationLabel')).toBe('下家');
  ```
- 旋转用例（约 `:2077-2096`）重写 relation 断言（见 Task 4 Step 1 第 3 条同一段代码）。
- 新增源闸（可放在该 describe 或默认夹具用例里）：
  ```ts
  expect(boardCode).not.toMatch(/:relation=/);
  expect(boardCode).not.toContain('relationOf(');
  ```

- [x] **Step 2: 跑红**

`corepack pnpm -C apps/client test -- --run test/mahjong-seat-chip.test.ts test/mahjong-board.test.ts`
预期：`.mj-chip__rel` 仍存在；nameline 无条件 role/aria-label；源码仍含 `mj-chip__rel`/`relationOf(`。

- [x] **Step 3: 实现（Chip + Board 方位/关系一次改完）**

**`MahjongSeatChip.vue`**
1) 文件头注释：「四色主题 + 方位 + 无余额隐藏分数行」→「四色主题（无方位文字）+ 无余额隐藏分数行」。
2) Props：删除 `relation?: '上' | '对' | '下' | null;` 与 `relation: null,` 默认；
   `relationLabel` 保留（默认 `''`）。
3) 模板：
- 删除 `<text v-if="relation" class="mj-chip__rel" :aria-label="relationLabel || undefined">{{ relation }}</text>`。
- `.mj-chip__nameline` 增加 **条件** role 与 aria：
  ```html
  :role="relationLabel ? 'group' : undefined"
  :aria-label="relationLabel || undefined"
  ```
  （不要写静态 `role="group"`：无 `relationLabel` 时不应输出 role，测试已钉。）
4) 样式：删除 `.mj-chip__rel { … }` 规则块；删除四方位主题（`--side-self/right/top/left`）内的 `.mj-chip__rel { color: … }` 行；其余不动。

**`MahjongBoard.vue`（仅 relation 部分）**
1) `relationOf`（约 `:792-797`）替换为：
```ts
function relationLabelOf(side: Side): string {
  if (side === 'right') return '下家';
  if (side === 'top') return '对家';
  if (side === 'left') return '上家';
  return '';
}
```
2) 模板座位牌 props：删除 `:relation="relationOf(p.side).text"`，改
`:relation-label="relationLabelOf(p.side)"`。

- [x] **Step 4: 跑绿**

`corepack pnpm -C apps/client test -- --run test/mahjong-seat-chip.test.ts test/mahjong-board.test.ts` → 全绿。

- [x] **Step 5: 提交**

```bash
git add apps/client/src/components/table/mahjong/MahjongSeatChip.vue apps/client/src/components/table/mahjong/MahjongBoard.vue apps/client/test/mahjong-seat-chip.test.ts apps/client/test/mahjong-board.test.ts
git commit -m "feat(client): 麻将座位牌去上/对/下文字，Board 改传 relationLabel

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

### Task 4: MahjongBoard 接线（自家 row、角标、互斥、relationLabel）

**Files:**
- Modify: `apps/client/src/components/table/mahjong/MahjongBoard.vue`
- Test: `apps/client/test/mahjong-board.test.ts`

**Interfaces:**
- Consumes：`MahjongSeatCallout` `variant`；`MahjongSeatChip` `relationLabel`（无 `relation`）；
  `layout.callouts.self` 新 rect。
- Produces：
  - `relationLabelOf(side: Side): string`（right→`下家`、top→`对家`、left→`上家`、self→`''`）；
  - `myHuShown` computed；`myTingVisible` 增加 `&& !myHuShown`；
  - `badgesBySeat` 自家 `v.hu` 不产生 status；
  - 自家 callout `:variant="p.side === 'self' ? 'row' : 'stack'"`。

- [x] **Step 1: 写失败测试（新增用例；relation 断言已在 Task 3 改完）**

`mahjong-board.test.ts` 在 `SeatCallout 事件 / 胡牌张 chip（Task 5）` describe 内新增用例（含 Task 3 已合入的旋转/默认夹具断言）：
```ts
  it('自家浮条：row 变体、位于 layout.callouts.self（手牌上方），对手仍 stack', () => {
    const w = mount(MahjongBoard, {
      props: props({ view: view({ huInfos: [hu(0, 1)] }) }),
    });
    const self = callout(w, 'self');
    expect(self.classes()).toContain('mj-callout--row');
    const layout = mahjongTableLayoutV21(1334, 750, loadsFor(view(), 0));
    expect(self.attributes('style')).toContain(`left: ${layout.callouts.self.left}px`);
    expect(self.attributes('style')).toContain(`top: ${layout.callouts.self.top}px`);
    expect(self.attributes('style')).toContain(`width: ${layout.callouts.self.width}px`);
    expect(self.attributes('style')).toContain(`height: ${layout.callouts.self.height}px`);
    const right = callout(w, 'right');
    expect(right.classes()).not.toContain('mj-callout--row');
    expect(right.attributes('style')).toContain(`left: ${layout.callouts.right.left}px`);
  });

  it('自家胡：隐藏自家 status 角标（不回落已报听）；他家胡保留；自家未胡报听仍显示', () => {
    const both = mount(MahjongBoard, {
      props: props({
        view: view({
          variant: 'xzdd',
          huInfos: [hu(0, 1), hu(1, 4), hu(1, 6)],
          declaredTing: [true, false, false, false],
        }),
      }),
    });
    expect(both.find('[data-badge="self-status"]').exists()).toBe(false);
    expect(both.find('[data-badge="right-status"]').text()).toBe('胡×2');
    expect(callout(both, 'self').findAll('.mj-callout__chip')).toHaveLength(1);

    const declared = mount(MahjongBoard, {
      props: props({
        view: view({ declaredTing: [true, false, false, false] }),
      }),
    });
    expect(declared.find('[data-badge="self-status"]').text()).toBe('已报听');
  });

  it('自家胡信息存在即隐藏听牌带（非 xlch、isOut=false 兜底）；无胡时听牌带仍显示', () => {
    const baseView = {
      variant: 'xzdd' as const,
      state: 'play' as const,
      isOut: [false, false, false, false] as boolean[],
      tingTiles: [tile(0, 2), tile(0, 5)],
    };
    const w = mount(MahjongBoard, {
      props: props({ view: view({ ...baseView, huInfos: [hu(0, 1)] }) }),
    });
    expect(w.find('.mj__ting').exists()).toBe(false);
    expect(w.find('.mj__ting-label').exists()).toBe(false);
    expect(callout(w, 'self').findAll('.mj-callout__chip')).toHaveLength(1);

    const plain = mount(MahjongBoard, {
      props: props({ view: view({ ...baseView }) }),
    });
    expect(plain.find('.mj__ting').exists()).toBe(true);

    // 他家胡（me=0）：我的听牌带必须保留（防 myHuShown 写成 length>0）
    const otherHu = mount(MahjongBoard, {
      props: props({ view: view({ ...baseView, huInfos: [hu(1, 4)] }) }),
    });
    expect(otherHu.find('.mj__ting').exists()).toBe(true);
    expect(otherHu.find('[data-badge="right-status"]').text()).toBe('胡');

    // mySeat=1 旋转：按 me 座位匹配（防写死 seat 0）
    const rotHu = mount(MahjongBoard, {
      props: props({
        mySeat: 1,
        view: view({ seat: 1, ...baseView, huInfos: [hu(1, 1)] }),
      }),
    });
    expect(rotHu.find('.mj__ting').exists()).toBe(false);
    expect(rotHu.find('[data-badge="self-status"]').exists()).toBe(false);
    const rotOther = mount(MahjongBoard, {
      props: props({
        mySeat: 1,
        view: view({ seat: 1, ...baseView, huInfos: [hu(0, 4)] }),
      }),
    });
    expect(rotOther.find('.mj__ting').exists()).toBe(true);
    expect(rotOther.find('[data-badge="left-status"]').text()).toBe('胡');
    expect(rotOther.find('[data-badge="self-status"]').exists()).toBe(false);
  });

  it('自家 5 次胡：Board 层 callout 最多 3 张 chip + +N', () => {
    const w = mount(MahjongBoard, {
      props: props({
        view: view({
          variant: 'xlch',
          huInfos: [hu(0, 1), hu(0, 2), hu(0, 3), hu(0, 4), hu(0, 5)],
        }),
      }),
    });
    const self = callout(w, 'self');
    expect(self.findAll('.mj-callout__chip')).toHaveLength(3);
    expect(self.find('.mj-callout__more').text()).toBe('+2');
  });

  it('托管 + 自家胡：遮罩仍在，自家浮条 row 与胡牌张仍渲染；Board 遮罩保持 z 6', () => {
    const w = mount(MahjongBoard, {
      props: props({
        view: view({
          variant: 'xzdd',
          trustees: [true, false, false, false],
          huInfos: [hu(0, 1)],
        }),
      }),
    });
    expect(w.find('.mj__trustee-mask').exists()).toBe(true);
    const self = callout(w, 'self');
    expect(self.classes()).toContain('mj-callout--row');
    expect(self.findAll('.mj-callout__chip')).toHaveLength(1);
    expect(boardCode).toMatch(/\.mj__trustee-mask\s*\{[^}]*z-index:\s*6/);
  });
```
（`boardCode` 已在该测试文件定义；如格式/变量名不同以文件为准。）

- [x] **Step 2: 跑红**

`corepack pnpm -C apps/client test -- --run test/mahjong-board.test.ts`
预期失败：callout self 无 row 类；新增角标/互斥/托管/5 胡用例失败（relation 断言已在 Task 3 随实现变绿）。

- [x] **Step 3: 实现 `MahjongBoard.vue`**

1) `myHuShown` + `myTingVisible`（约 `:141-179`）：
```ts
const myHuShown = computed(() =>
  (props.view?.huInfos ?? []).some((h) => h.seat === me.value),
);
...
const myTingVisible = computed(
  () => tingVisible.value && !myIsOut.value && !huedXlch.value && !myHuShown.value,
);
```
2) `badgesBySeat`（约 `:955-982`）：
```ts
    if (v.hu) {
      if (seat !== me.value) {
        statusText = v.huCount > 1 ? `胡×${v.huCount}` : '胡';
        statusKind = 'hu';
      }
    } else if (v.declaredTing) {
      …
```
3) 模板 callout 循环（约 `:1588-1596`）增加 variant：
```html
          :variant="p.side === 'self' ? 'row' : 'stack'"
```

- [x] **Step 4: 跑绿（定向 4 文件）**

`corepack pnpm -C apps/client test -- --run test/mahjong-layout-v21.test.ts test/mahjong-board.test.ts test/mahjong-seat-callout.test.ts test/mahjong-seat-chip.test.ts`
预期全绿（每任务提交前都跑这 4 文件）。

- [x] **Step 5: 提交**

```bash
git add apps/client/src/components/table/mahjong/MahjongBoard.vue apps/client/test/mahjong-board.test.ts
git commit -m "feat(client): 麻将自家胡牌提示接入手牌上方浮条并去方位文案

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

### Task 5: 全量验证、代码审查与收尾

**Files:**
- Modify: `docs/superpowers/plans/2026-12-27-mahjong-self-hu-float.md`（勾选 + 审查记录）
- 必要时：`docs/superpowers/specs/2026-12-27-mahjong-self-hu-float-design.md`（偏差台账）

- [x] **Step 1: 定向回归**

```bash
corepack pnpm -C apps/client test -- --run test/mahjong-layout-v21.test.ts test/mahjong-board.test.ts test/mahjong-seat-callout.test.ts test/mahjong-seat-chip.test.ts
```

- [x] **Step 2: 客户端全量测试 + 类型检查 + H5 构建**

```bash
corepack pnpm -C apps/client test
corepack pnpm -C apps/client run lint
corepack pnpm -C apps/client run build:h5
```
如实记录既有无关失败（如 `app-endpoint.test.ts`）；任何本轮引入失败必须修。

- [x] **Step 3: 真浏览器（如环境具备）**

`node scripts/browser-e2e.mjs`（本轮无 e2e 选择器变更）；若缺真栈/依赖则如实记录未执行。可选：本地 H5 起服后截图确认浮条与方位字视觉。

- [x] **Step 4: 代码审查（独立子代理，BASE..HEAD）**

派发独立 reviewer 审 diff，对照 spec/plan 检查：Critical/Important 必须修并补测试；审查结论写进本计划与 spec 审查记录。

- [x] **Step 5: 计划状态提交 + 工作区干净**

```bash
git add docs/superpowers/specs/2026-12-27-mahjong-self-hu-float-design.md docs/superpowers/plans/2026-12-27-mahjong-self-hu-float.md
git commit -m "docs: 麻将自家胡牌浮动手牌上方+去方位字实现计划勾选与审查记录

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
git status --short   # 必须为空（计划已在 Task 0 入库，本步提交勾选/审查记录）
```

## 计划审查记录

**独立计划对抗审查（2026-12-27，子代理）**：结论「需修订」，1 阻断、3 高、3 低。已全部修订：

| 级别 | 问题 | 处置 |
|---|---|---|
| 阻断 B1 | Task 3 要求静态 `role="group"`，但测试/spec 要求无 `relationLabel` 时无 role，按字面执行必红 | 改为条件 `:role="relationLabel ? 'group' : undefined"`；源闸改匹配该表达式；spec §4.4/D5/§5 同步 |
| 高 H1 | Task 1 改 `callouts.self` 后 board test `:1723` 旧断言变红；Task 3 删 relation 后 board test 默认夹具/旋转用例变红，跨任务不绿 | Task 1 并入 `:1723` 断言更新并跑 layout+board；Board 的 `relationLabelOf`/模板/board 测试断言并入 Task 3（Chip+Board 一次提交），Task 4 只做 row/角标/互斥/myHuShown |
| 高 H2 | `myHuShown` 测试只测 me=0 自家胡，错实现（`length>0` 或写死 seat0）也能全绿 | 新增「他家胡 + 我听牌带保留」「mySeat=1 自家胡隐藏 / 他家胡保留 + 角标归属」用例 |
| 高 H3 | 新用例未钉住 `solidNames` 不变量（整项排除 calloutSelf 也能绿） | 源闸追加：`filter((k) => k !== 'prompt')`、不得 `filter(...calloutSelf`、必须有 `a === 'calloutSelf' && b === 'ting'` 与反向、不得 `a === 'calloutSelf' \|\| b === 'calloutSelf'`；needs 列表补 `calloutSelf×hand 相交`/`calloutSelf×hub 相交` |
| 低 L1 | row `z-index: 7` 与基础 `z-index: 5` 的顺序未钉 | callout 测试增加 `style.search(row) > style.search(base)` 顺序断言 |
| 低 L2 | 计划文件未入库时 `git status` 不可能为空；Task 4 跑红描述残留 relation 断言 | 新增 Task 0 提交计划；Task 5 Step 5 先提交计划再校验干净；修正 Task 4 跑红预期 |
| 低 L3 | Board 无 `:relation=` 残留源闸；spec §5 的 Board 5 胡断言未落地 | Task 3 增加 `boardCode` 不含 `:relation=`/`relationOf(`；Task 4 新增 Board 层 5 胡 → 3 chip + `+2` 用例 |


## 代码审查记录

**独立代码审查（2026-12-27，子代理，范围 `666823f..b5561aa`）**：结论「可交付」，无 Critical / Important，3 条 Minor 已全部处理（提交 `f2c0223`）：

| 级别 | 问题 | 处置 |
|---|---|---|
| Minor 1 | 布局测试用 `STATES.top29` 无自家副露，`melds.self.rect` 为零矩形，`hit(calloutSelf, melds.self.rect)` 恒真 | 改用 `STATES.mid` 并断言 `melds.self.rect.width > 0` |
| Minor 2 | 缺「自家未胡仅『听』仍渲染 self-status」断言；自家胡 + tingSeats 未同测 | 新增 `tingSeats:[0]` → `self-status` 为 `听`；`both` 用例补 `tingSeats:[0]` 断言仍无 self-status |
| Minor 3 | 布局注释仍写「四家 152×96」；callout 头注释未提 variant；chip 用例标题陈旧 | 三处注释/标题更新 |

## 验证结果（2026-12-27）

- 定向 4 文件：`144 passed`（修复后重跑）。
- 客户端全量：`2502 passed | 2 skipped`；唯一失败 `test/app-endpoint.test.ts`（既有无关 SyntaxError，0 test；与改动前一致）。
- `corepack pnpm -C apps/client run lint`：通过（vue-tsc 无输出）。
- `corepack pnpm -C apps/client run build:h5`：`DONE Build complete.`（修复后重跑）。
- 真浏览器 e2e：未执行（本轮无 e2e 选择器变更，环境未起真栈）。
