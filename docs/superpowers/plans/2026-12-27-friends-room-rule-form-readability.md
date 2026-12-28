# 好友房规则表单可读性优化 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 好友房「创建房间」规则表单在 844×390 手机横屏可读：字号 22→28、输入/下拉 30→44、修掉 H5 上 `<input type="checkbox">` 被编译成 `true` 文本的坏控件（换自绘 `RuleCheckbox`）、面板 1120→1264、左栏加宽、斗地主规则按倍数/牌型/数量分组且牌型 3 列。

**Architecture:** 纯客户端。
- 新增哑组件 `apps/client/src/components/RuleCheckbox.vue`（`<view role="checkbox">` + 24×24 金色勾选框 + aria-checked/aria-disabled/tabindex + data-field + click/Enter/Space + slot 文本）。
- `apps/client/src/pages/game/game.vue`：31 处 checkbox 输入全部替换为 `RuleCheckbox`；规则表单样式放大、勾选 grid 2/3 列、字段控件 120/160×44、`--full` 长下拉 360；面板 1264 + 列 1.45fr/1fr；斗地主分组；sx 包牌 / 成都过水 / 红中金钩钓 `--full`。
- 测试：新建 `rule-checkbox.test.ts`；`friend-room-rules.test.ts`、`mahjong-sx-client.test.ts` checkbox 断言改 `aria-checked` + `click`；`game-friends-layout.test.ts` 升级 `ruleBlock`、`layoutProblems`、新增 `readabilityProblems` + 斗地主分组 DOM 用例。

**Spec:** `docs/superpowers/specs/2026-12-27-friends-room-rule-form-readability-design.md`（已对抗审查并修订）

**Mock:** `docs/superpowers/demos/2026-12-27-friends-room-mockup-compare.png` / `-annotated.png`

## Global Constraints

- `dev` 分支；一任务一 commit；提交信息末尾 `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。
- TDD：先写失败测试 → 跑红（记录失败）→ 最小实现 → 跑绿 → 提交。
- 纯客户端；不改协议/服务端/请求 payload/`data-field` 值/可见文案/探针锚点；不新增计时器/动画；不改 `LandscapeStage`；不改右栏加入房间/房间列表样式。
- 样式纪律：全部 `.vue` 的 `<style>` 必须 `lang="scss"`；禁裸 `1px`（一律 `$ftl-hairline` 或 2px）、禁裸 hex、禁 `rpx`、`line-height` 无单位（`ui-tokens.test.ts` 扫描全仓）。
- 关键数值（k=0.52，844×390 设计画布 1623×750）：
  - 规则容器 `$ftl-font-md`(28)、标题 `$ftl-font-lg`(32)、字段字号 `$ftl-font-sm`(26)；
  - 输入 `120×44`、下拉 `160×44`、inline 输入 `56×44`、`--full select` `360×44`；
  - 勾选 grid 2 列（`--three` 3 列）；`RuleCheckbox` 24×24、`min-height: 44px`；
  - 面板 `width: 1264px`、双栏 `minmax(0, 1.45fr) minmax(0, 1fr)`；
  - 分组标题 `$ftl-font-sm` + `rgba($ftl-color-on-primary, 0.75)`，**不得**出现 `letter-spacing: 1px`。
- checkbox 控件统一用 `RuleCheckbox`，`game.vue` 模板最终不得残留 `type="checkbox"`。
- 本机 `pnpm` 不在 PATH，用 `corepack pnpm`。
- 基线：`corepack pnpm -C apps/client test -- --run test/game-friends-layout.test.ts test/friend-room-rules.test.ts test/mahjong-sx-client.test.ts` = 37 passed（改动前）。

## Review Focus

1. `RuleCheckbox` 语义/交互：role=checkbox、aria-checked/aria-disabled、tabindex、data-field、click 与 Enter/Space、disabled 不触发、slot 文本、24×24 勾选框/44 行高/无裸 1px/无 `appearance`。
2. 模板替换完整性：31 处 checkbox 全部替换（SX4/DDZ8/PDK v-for/ TDH5/成都3/红中10），`v-model` 绑定字段、`:disabled`、文案、`field` 值逐一对应，无残留 `type="checkbox"`。
3. 样式：字号/控件/grid/分组/`--full select`；`ruleBlock` 升级后能匹配多选择器与换行；`readabilityProblems` 正负对照真实可红；`layoutProblems` 改 1264/1.45fr 且负对照同步。
4. 斗地主分组 DOM：3 个组标题顺序、牌型 6 项在 `--three`、11 个 data-field 全在、checkbox 根 role/aria、multiplierCap 父 label 含 `--full`。
5. 回归：`friend-room-rules` 既有 payload 断言全保、`mahjong-sx-client` 通过、`ui-tokens` 通过。

---

### Task 1: `RuleCheckbox.vue` 组件 + 单测

**Files:**
- Create: `apps/client/src/components/RuleCheckbox.vue`
- Create: `apps/client/test/rule-checkbox.test.ts`

- [x] **Step 1: 写失败测试 `rule-checkbox.test.ts`**

```ts
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import RuleCheckbox from '../src/components/RuleCheckbox.vue';
import { stripComments } from './helpers/source-scan';

const base = { modelValue: false };
function mountCheck(props: Record<string, unknown> = {}) {
  return mount(RuleCheckbox, { props: { ...base, ...props } });
}
const src = readFileSync('src/components/RuleCheckbox.vue', 'utf8');
const code = stripComments(src);
const style = [...code.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]!).join('\n');

describe('RuleCheckbox（好友房规则勾选项）', () => {
  it('默认：role=checkbox / aria 状态 / tabindex / data-field / slot 文案', () => {
    const w = mount(RuleCheckbox, { props: { ...base, field: 'foo' }, slots: { default: '炸弹翻倍' } });
    expect(w.attributes('role')).toBe('checkbox');
    expect(w.attributes('aria-checked')).toBe('false');
    expect(w.attributes('aria-disabled')).toBe('false');
    expect(w.attributes('tabindex')).toBe('0');
    expect(w.attributes('data-field')).toBe('foo');
    expect(w.text()).toBe('炸弹翻倍');
    expect(w.classes()).not.toContain('rule-check--on');
    expect(w.find('.rule-check__tick').exists()).toBe(false);
    expect(mountCheck().attributes('data-field')).toBeUndefined();
  });

  it('modelValue=true：aria-checked=true、on 类、显示对勾', () => {
    const w = mountCheck({ modelValue: true });
    expect(w.attributes('aria-checked')).toBe('true');
    expect(w.classes()).toContain('rule-check--on');
    expect(w.find('.rule-check__tick').exists()).toBe(true);
  });

  it('click 与 Enter/Space 切换：emit update:modelValue 取反', async () => {
    const w = mountCheck();
    await w.trigger('click');
    expect(w.emitted('update:modelValue')).toEqual([[true]]);
    const on = mountCheck({ modelValue: true });
    await on.trigger('click');
    expect(on.emitted('update:modelValue')).toEqual([[false]]);
    const kb = mountCheck();
    await kb.trigger('keydown.enter');
    await kb.trigger('keydown.space');
    expect(kb.emitted('update:modelValue')).toEqual([[true], [true]]);
  });

  it('disabled：aria-disabled=true、tabindex=-1、click/键盘不 emit', async () => {
    const w = mountCheck({ disabled: true });
    expect(w.attributes('aria-disabled')).toBe('true');
    expect(w.attributes('tabindex')).toBe('-1');
    expect(w.classes()).toContain('rule-check--disabled');
    await w.trigger('click');
    await w.trigger('keydown.enter');
    await w.trigger('keydown.space');
    expect(w.emitted('update:modelValue')).toBeUndefined();
  });

  it('源码闸：非 input 控件、无 appearance/裸 1px/裸 hex/计时器；24px 框与 44px 行高', () => {
    expect(code).not.toMatch(/<input\b/);
    expect(code).not.toContain('appearance');
    expect(code).not.toMatch(/setTimeout|setInterval/);
    expect(code).toContain('role="checkbox"');
    expect(code).toContain('aria-checked');
    expect(code).toContain('aria-disabled');
    expect(code).toMatch(/@keydown\.enter/);
    expect(code).toMatch(/@keydown\.space/);
    expect(style).toContain('min-height: 44px');
    expect(style).toContain('width: 24px');
    expect(style).toContain('height: 24px');
    expect(style).toContain('$ftl-color-gold');
    for (const line of style.split('\n')) {
      expect(/(?:^|[^\d])1px\b/.test(line), line).toBe(false);
      expect(/#[0-9a-fA-F]{3,8}\b/.test(line), line).toBe(false);
    }
    const lh = /line-height:\s*([^;]+);/.exec(style);
    if (lh) expect(lh[1]!.trim()).toMatch(/^-?[\d.]+$/);
  });
});
```

- [x] **Step 2: 跑红**

`corepack pnpm -C apps/client test -- --run test/rule-checkbox.test.ts`
预期：模块不存在（无法解析 `../src/components/RuleCheckbox.vue`）。

- [x] **Step 3: 实现 `RuleCheckbox.vue`**

按 spec §5.1 全文落盘（script setup ts、模板 class/aria/tabindex/data-field/事件、scoped scss）。注意：
- 根 view 用 `role="checkbox"`、`:aria-checked`、`:aria-disabled`、`:tabindex="disabled ? -1 : 0"`、`:data-field="field || undefined"`；
- `toggle()`：`if (props.disabled) return; emit('update:modelValue', !props.modelValue);`
- `@click="toggle"`、`@keydown.enter.prevent="toggle"`、`@keydown.space.prevent="toggle"`；
- 对勾用 `<view v-if="modelValue" class="rule-check__tick" />`（CSS border + rotate，不用字符 ✓）；
- 对勾 transform 必须写 `rotate(42deg) translate(-2px, -2px)`（**不得**写 `-1px`：会触 ui-tokens 发丝线闸与组件源码闸）；
- 样式按 spec §5.1（`$ftl-hairline`、`$ftl-color-gold/gold-light/night-deep/on-primary`、`$ftl-font-md`、`$ftl-space-3`、`$ftl-radius-sm`）。

- [x] **Step 4: 跑绿**

`corepack pnpm -C apps/client test -- --run test/rule-checkbox.test.ts` → 全绿。

- [x] **Step 5: 提交**

```bash
git add apps/client/src/components/RuleCheckbox.vue apps/client/test/rule-checkbox.test.ts
git commit -m "feat(client): 新增跨端可样式化的好友房规则勾选组件 RuleCheckbox

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

### Task 2: `game.vue` 替换 31 处 checkbox + 更新点击/aria 测试

**Files:**
- Modify: `apps/client/src/pages/game/game.vue`
- Modify: `apps/client/test/friend-room-rules.test.ts`
- Modify: `apps/client/test/mahjong-sx-client.test.ts`

- [x] **Step 1: 写失败测试（改既有断言）**

`friend-room-rules.test.ts`：顶部/helper 区加
```ts
function fieldChecked(w: VueWrapper, selector: string): boolean {
  const el = w.find(selector);
  expect(el.exists(), selector).toBe(true);
  expect(el.attributes('role'), selector).toBe('checkbox');
  return el.attributes('aria-checked') === 'true';
}
async function toggleField(w: VueWrapper, selector: string): Promise<void> {
  const el = w.find(selector);
  expect(el.exists(), selector).toBe(true);
  expect(el.attributes('role'), selector).toBe('checkbox');
  await el.trigger('click');
}
```
逐处替换（保持原意图；**所有 checkbox 断言/点击必须实际调用上面两个 helper**，避免 `noUnusedLocals` 报 TS6133，也用 helper 断言 `role="checkbox"`）：
- `:214` → `expect(fieldChecked(wrapper!, '.game__ddz-rules [data-field="bombMultiplierEnabled"]')).toBe(false);`
- `:227` → `await toggleField(wrapper!, '.game__ddz-rules [data-field="bombMultiplierEnabled"]');`
- `:278` → `expect(fieldChecked(wrapper!, '.game__ddz-rules [data-field="trioWithSingleEnabled"]')).toBe(false);`
- `:297-298` pairKicker → `expect(fieldChecked(wrapper!, '.game__ddz-rules [data-field="fourWithTwoPairKickerAllowed"]')).toBe(false);` + 保留 `pairKicker` 的 `aria-disabled === 'true'`、`tabindex === '-1'`；
- `:314` → `await toggleField(wrapper!, '.game__ddz-rules [data-field="trioWithSingleEnabled"]');`
- `:330` → `await toggleField(wrapper!, '.game__ddz-rules [data-field="bombMultiplierEnabled"]');`
- `:381` → `await toggleField(wrapper!, '.game__ddz-rules [data-field="fourWithTwoEnabled"]');`
- `:383-384` pairKicker → `expect(fieldChecked(wrapper!, '.game__ddz-rules [data-field="fourWithTwoPairKickerAllowed"]')).toBe(false);` + `aria-disabled === 'true'`；
- `:399/401` master2 → `await toggleField(wrapper!, '.game__ddz-rules [data-field="fourWithTwoEnabled"]');` ×2；
- `:406-407` pair2 → `expect(fieldChecked(wrapper!, '.game__ddz-rules [data-field="fourWithTwoPairKickerAllowed"]')).toBe(false);` + `aria-disabled === 'false'`；
- `:467-468` bareTrio → `expect(fieldChecked(wrapper!, '.game__pdk-rules [data-field="bareTrioEnabled"]')).toBe(true);` + `await toggleField(wrapper!, '.game__pdk-rules [data-field="bareTrioEnabled"]');`
- `:494` allowChi → `expect(fieldChecked(wrapper!, '[data-field="allowChi"]')).toBe(true);`
- `:497` → `await toggleField(wrapper!, '[data-field="allowDiscardWin"]');`
- `:534` → `await toggleField(wrapper!, '[data-field="exchangeThreeEnabled"]');`
- `:601-606` → `expect(fieldChecked(wrapper!, '[data-field="hongzhong.meldable"]')).toBe(true);`、`expect(fieldChecked(wrapper!, '[data-field="hongzhong.discardMeldable"]')).toBe(true);`、`await toggleField(wrapper!, '[data-field="hongzhong.meldable"]');`、之后 `expect(fieldChecked(wrapper!, '[data-field="hongzhong.discardMeldable"]')).toBe(false);` + discardMeldable `aria-disabled === 'true'`、`tabindex === '-1'`。
- 其余 input/select 字段（`multiplierCap`、`straightMinLength`、`pairStraightMinLength`、`fanCap`、`gangScores.*`、`drawWallStacks`、selects 等）保持 `.setValue`。

`mahjong-sx-client.test.ts`：`allowDiscardWin` 处改为（默认 `DEFAULT_SX_RULES.allowDiscardWin=true`）：
```ts
const allowCard = wrapper.find('[data-field="allowDiscardWin"]');
expect(allowCard.attributes('role')).toBe('checkbox');
expect(allowCard.attributes('aria-checked')).toBe('true');
await allowCard.trigger('click');
expect(allowCard.attributes('aria-checked')).toBe('false');
```
（payload 断言 `allowDiscardWin: false` 保持不变。）

- [x] **Step 2: 跑红**

`corepack pnpm -C apps/client test -- --run test/friend-room-rules.test.ts test/mahjong-sx-client.test.ts`
预期：断言 `role="checkbox"`/`aria-checked`/`aria-disabled`/`tabindex="-1"` 的站点失败（原生 input 上不存在）；仅把 `.setValue(bool)` 换成 `trigger('click')` 且未读 role/aria 的站点在原生 checkbox 上可能先通过（因此 helper 必须带 role 断言，`mahjong-sx-client` 必须带 role/aria 前后断言）。

- [x] **Step 3: 实现 `game.vue` 替换**

1) import 区（`SettingsDialog` 等组件 import 附近）加：
```ts
import RuleCheckbox from "../../components/RuleCheckbox.vue";
```
2) 将全部 31 处 `<label><input type="checkbox" …/>文案</label>` 改为 `RuleCheckbox`（保留 `v-model` 字段、`:disabled`、文案，`data-field="x"` → `field="x"`）。逐区块替换清单：

- **山西（4）**：`sxRules.allowDiscardWin`(点炮胡)、`sxRules.allowMultiWin`(一炮多响)、`sxRules.allowRobKong`(抢杠胡)、`sxRules.refundGangOnDraw`(流局退杠)。
  例：`<RuleCheckbox v-model="sxRules.allowDiscardWin" field="allowDiscardWin">点炮胡</RuleCheckbox>`
- **斗地主（8）**：`ddzForm.bombMultiplierEnabled`(炸弹翻倍)、`springMultiplierEnabled`(春天/反春翻倍)、`trioWithSingleEnabled`(三带一)、`trioWithPairEnabled`(三带二)、`airplaneWithWingsEnabled`(飞机带翅膀)、`fourWithTwoEnabled`(四带二)、`fourWithTwoPairKickerAllowed`(四带二带对，`:disabled="!ddzForm.fourWithTwoEnabled"`)、`fourWithTwoPairsEnabled`(四带两对)。
- **跑得快 v-for**：
  ```html
  <RuleCheckbox
    v-for="f in pdkBoolFields"
    :key="f.key"
    v-model="pdkForm[f.key]"
    :field="f.key"
  >{{ f.label }}</RuleCheckbox>
  ```
- **推倒胡（5）**：`tdhForm.allowChi`(可吃)、`tdhForm.allowDiscardWin`(点炮胡)、`tdhForm.allowMultiWin`(一炮多响)、`tdhForm.allowRobKong`(抢杠胡)、`tdhForm.refundGangOnDraw`(流局退杠)。
- **成都（3）**：`chengduForm.exchangeThreeEnabled`(换三张)、`chengduForm.lastFourForcedHu`(最后四张必胡)、`chengduForm.chajiaoEnabled`(查叫)。
- **红中（10）**：`hzForm.hongzhong.discardable`(红中可打出)、`hzForm.hongzhong.meldable`(红中可碰/杠)、`hzForm.hongzhong.exchangeable`(红中可参与换三张)、`hzForm.hongzhong.discardMeldable`(弃牌可被碰杠，`:disabled="!hzForm.hongzhong.meldable || !hzForm.hongzhong.discardable"`)、`hzForm.hongzhong.discardHuable`(红中可被点炮胡，`:disabled="!hzForm.hongzhong.discardable || !hzForm.wildcard.asWinningTile"`)、`hzForm.wildcard.substituteLackSuit`(癞子可代缺门)、`hzForm.wildcard.asWinningTile`(红中可作胡牌张)、`hzForm.wildcard.useInClaims`(癞子可替牌碰杠)、`hzForm.fan.sevenPairsWithWildcard`(七对可红中补对)、`hzForm.other.tingIncludesRedDragon`(听牌包含红中)。

- [x] **Step 4: 跑绿（定向）**

`corepack pnpm -C apps/client test -- --run test/rule-checkbox.test.ts test/friend-room-rules.test.ts test/mahjong-sx-client.test.ts test/game-friends-layout.test.ts` → 全绿。

- [x] **Step 5: 提交**

```bash
git add apps/client/src/pages/game/game.vue apps/client/test/friend-room-rules.test.ts apps/client/test/mahjong-sx-client.test.ts
git commit -m "fix(client): 好友房规则勾选改用 RuleCheckbox，修复 H5 checkbox 显示 true

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

### Task 3: 样式放大 + 面板加宽 + 斗地主分组 + 可读性测试

**Files:**
- Modify: `apps/client/src/pages/game/game.vue`
- Modify: `apps/client/test/game-friends-layout.test.ts`

- [x] **Step 1: 改写/新增测试（红）**

`game-friends-layout.test.ts`：

1) 升级 `ruleBlock`（替换原实现）：
```ts
function ruleBlock(style: string, selector: string): string {
  const flat = style.replace(/\s+/g, ' ');
  for (const m of flat.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sels = m[1]!.split(',').map((s) => s.trim());
    if (sels.includes(selector)) return m[2]!;
  }
  return '';
}
```
2) `layoutProblems`：列比正则改 `1\.45fr` / `1fr`；面板宽 `/width:\s*1264px/`；`noWidth` 负对照改 `style.replace(/width:\s*1264px;/, 'width: 640px;')`；注释同步。
3) 新增 `readabilityProblems(style: string, templateCode: string): string[]`（**不要**在模块顶层或 helper 外声明 `const code = ...game...`；`game`/`code` 只在下面的用例内声明一次）：
```ts
function readabilityProblems(style: string, templateCode: string): string[] {
  const problems: string[] = [];
  const body = (sel: string) => ruleBlock(style, sel);
  if (!/font-size:\s*\$ftl-font-md/.test(body('.game__sx-rules'))) problems.push('rule form font-size');
  if (!/font-size:\s*\$ftl-font-lg/.test(body('.game__sx-title'))) problems.push('rule title font-size');
  const checks = body('.game__sx-checks');
  if (!/display:\s*grid/.test(checks)) problems.push('checks grid');
  if (!/grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/.test(checks)) problems.push('checks columns 2');
  if (/flex-wrap/.test(checks)) problems.push('checks still flex-wrap');
  if (/input\[type=|appearance/.test(checks)) problems.push('checks input styling');
  if (!/repeat\(3,\s*minmax\(0,\s*1fr\)\)/.test(body('.game__sx-checks--three'))) problems.push('checks three columns');
  const fieldInput = body('.game__sx-field input');
  if (!/width:\s*120px/.test(fieldInput) || !/height:\s*44px/.test(fieldInput) || !/font-size:\s*\$ftl-font-sm/.test(fieldInput)) problems.push('field input size');
  const fieldSelect = body('.game__sx-field select');
  if (!/width:\s*160px/.test(fieldSelect) || !/height:\s*44px/.test(fieldSelect) || !/font-size:\s*\$ftl-font-sm/.test(fieldSelect)) problems.push('field select size');
  if (!/width:\s*56px/.test(body('.game__sx-inline input'))) problems.push('inline input width');
  const flatStyle = style.replace(/\s+/g, ' ');
  if (!(flatStyle.indexOf('.game__sx-inline input') > flatStyle.indexOf('.game__sx-field input'))) problems.push('inline input order');
  if (!/grid-column:\s*1 \/ -1/.test(body('.game__sx-field--full'))) problems.push('field full span');
  if (!/width:\s*360px/.test(body('.game__sx-field--full select'))) problems.push('field full select width');
  if (!body('.game__rule-group')) problems.push('rule group');
  const groupTitle = body('.game__rule-group-title');
  if (!/font-size:\s*\$ftl-font-sm/.test(groupTitle) || !/rgba\(\$ftl-color-on-primary,\s*0\.75\)/.test(groupTitle)) problems.push('group title');
  if (!(flatStyle.indexOf('.game__sx-checks {') < flatStyle.indexOf('.game__sx-checks--three'))) problems.push('checks three order');
  if (!(flatStyle.indexOf('.game__sx-field select {') < flatStyle.indexOf('.game__sx-field--full select'))) problems.push('field full select order');
  if (/type="checkbox"/.test(templateCode)) problems.push('template checkbox input');
  if (!templateCode.includes('<RuleCheckbox')) problems.push('template RuleCheckbox');
  if ((templateCode.match(/<RuleCheckbox\b/g) ?? []).length < 31) problems.push('RuleCheckbox count');
  if (/appearance\s*:/.test(templateCode)) problems.push('template appearance');
  for (const f of [
    'allowDiscardWin', 'allowMultiWin', 'allowRobKong', 'refundGangOnDraw',
    'bombMultiplierEnabled', 'springMultiplierEnabled', 'trioWithSingleEnabled', 'trioWithPairEnabled',
    'airplaneWithWingsEnabled', 'fourWithTwoEnabled', 'fourWithTwoPairKickerAllowed',
    'fourWithTwoPairsEnabled', 'allowChi',
    'exchangeThreeEnabled', 'lastFourForcedHu', 'chajiaoEnabled',
    'hongzhong.discardable', 'hongzhong.meldable', 'hongzhong.exchangeable',
    'hongzhong.discardMeldable', 'hongzhong.discardHuable',
    'wildcard.substituteLackSuit', 'wildcard.asWinningTile', 'wildcard.useInClaims',
    'fan.sevenPairsWithWildcard', 'other.tingIncludesRedDragon',
  ]) {
    if (!templateCode.includes(`field="${f}"`)) problems.push(`RuleCheckbox field ${f}`);
  }
  if (!templateCode.includes(':field="f.key"')) problems.push('pdk RuleCheckbox field');
  for (const label of ['倍数', '牌型', '数量']) {
    if (!new RegExp(`game__rule-group-title">${label}</text>`).test(templateCode)) problems.push(`group title ${label}`);
  }
  for (const field of ['multiplierCap', 'baopaiMode', 'passHuMode', 'fan.goldenWaitMode']) {
    const esc = field.replace('.', '\\.');
    if (!new RegExp(`<label class="game__sx-field game__sx-field--full">[\\s\\S]*?data-field="${esc}"`).test(templateCode)) {
      problems.push(`field full label ${field}`);
    }
  }
  return problems;
}
```
（含嵌套 SCSS 的块会让 `([^{}]+)` 产出垃圾选择器；被本闸检查的选择器必须保持顶层平铺，不得写进 `&:hover` 等嵌套块。）
（放在 `layoutProblems` 下方；`const code` 在用例内取 `stripComments(game.content)` 传入。）
4) 新增用例：
```ts
it('规则表单可读性：字号/控件/勾选 grid/分组/--full 源码闸 + 负对照', () => {
  const game = collectSourceFiles().find((f) => f.path === 'src/pages/game/game.vue')!;
  const code = stripComments(game.content);
  const style = [...code.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]!).join('\n');
  expect(readabilityProblems(style, code)).toEqual([]);
  const weakFont = style.replace(/(\.game__sx-rules,[^}]*?font-size:\s*)\$ftl-font-md/, '$1$ftl-font-xs');
  expect(weakFont).not.toBe(style);
  expect(weakFont).toMatch(/\.game__sx-rules,[^}]*font-size:\s*\$ftl-font-xs/);
  expect(readabilityProblems(weakFont, code)).toContain('rule form font-size');
  const smallInput = style.replace(/(\.game__sx-field input\s*\{[^}]*?)height:\s*44px;/, '$1height: 30px;');
  expect(smallInput).not.toBe(style);
  expect(readabilityProblems(smallInput, code)).toContain('field input size');
  const threeFirst = '.game__sx-checks--three { grid-template-columns: repeat(3, minmax(0, 1fr)); }\n' + style;
  expect(readabilityProblems(threeFirst, code)).toContain('checks three order');
  const fullFirst = '.game__sx-field--full select { width: 360px; }\n' + style;
  expect(readabilityProblems(fullFirst, code)).toContain('field full select order');
  const at = code.lastIndexOf('</template>');
  expect(readabilityProblems(style, code.slice(0, at) + '<input type="checkbox" />' + code.slice(at))).toContain('template checkbox input');
});
```
5) 新增斗地主分组 DOM 用例（放在 Task 6 describe 内或新 describe）：
```ts
it('斗地主规则分组：倍数/牌型/数量 + 牌型 3 列 + 11 个 data-field 仍为 RuleCheckbox/input', async () => {
  const store = useGameStore();
  store.setClientConfig(ddzConfig());
  store.setActiveMode('doudizhu');
  store.setSelectedBaseScore(15);
  stubFetch();
  const wrapper = mountGame();
  await flushPromises();
  await openFriends(wrapper);
  expect(wrapper.find('.game__ddz-rules').exists()).toBe(true);
  expect(wrapper.find('.game__ddz-rules input[type="checkbox"]').exists()).toBe(false);
  expect(wrapper.findAll('.game__ddz-rules .game__rule-group')).toHaveLength(3);
  expect(
    wrapper.findAll('.game__ddz-rules .game__rule-group-title').map((t) => flat(t.text())),
  ).toEqual(['倍数', '牌型', '数量']);
  expect(
    wrapper
      .findAll('.game__ddz-rules .game__sx-checks--three [data-field]')
      .map((el) => el.attributes('data-field')),
  ).toEqual([
    'trioWithSingleEnabled',
    'trioWithPairEnabled',
    'airplaneWithWingsEnabled',
    'fourWithTwoEnabled',
    'fourWithTwoPairKickerAllowed',
    'fourWithTwoPairsEnabled',
  ]);
  for (const f of [
    'bombMultiplierEnabled', 'springMultiplierEnabled', 'trioWithSingleEnabled', 'trioWithPairEnabled',
    'airplaneWithWingsEnabled', 'fourWithTwoEnabled', 'fourWithTwoPairKickerAllowed',
    'fourWithTwoPairsEnabled',
  ]) {
    const el = wrapper.find(`.game__ddz-rules [data-field="${f}"]`);
    expect(el.exists(), f).toBe(true);
    expect(el.attributes('role'), f).toBe('checkbox');
    expect(['true', 'false'], f).toContain(el.attributes('aria-checked'));
  }
  for (const f of ['multiplierCap', 'straightMinLength', 'pairStraightMinLength']) {
    expect(wrapper.find(`.game__ddz-rules [data-field="${f}"]`).element.tagName, f).toBe('INPUT');
  }
  const cap = wrapper.find('.game__ddz-rules [data-field="multiplierCap"]');
  expect(cap.element.closest('label')?.classList.contains('game__sx-field')).toBe(true);
  expect(cap.element.closest('label')?.classList.contains('game__sx-field--full')).toBe(true);
  const bomb = wrapper.find('.game__ddz-rules [data-field="bombMultiplierEnabled"]');
  const before = bomb.attributes('aria-checked');
  await bomb.trigger('click');
  expect(bomb.attributes('aria-checked')).not.toBe(before);
});
```
`ddzConfig()` helper 加在 `sxConfig()` 旁（复用 sxConfig 并补 `games.doudizhu`）：
```ts
function ddzConfig(): ClientConfigState {
  const cfg = sxConfig();
  return {
    ...cfg,
    games: {
      ...cfg.games!,
      doudizhu: {
        enabled: true,
        supportedPlayerCounts: [3],
        defaultPlayerCount: 3,
        baseScoreLevels: [{ name: '场', baseScore: 15 }],
        freeRoomEnabled: true,
        goldRoomEnabled: false,
        friendRoomEnabled: true,
        entryMultiplier: 10,
      },
    },
  } as ClientConfigState;
}
```
（字段以 `ClientConfigState` 类型为准；如需 `setActiveMode('doudizhu')` 签名不同，参考 `friend-room-rules.test.ts:194-202`。）

- [x] **Step 2: 跑红**

`corepack pnpm -C apps/client test -- --run test/game-friends-layout.test.ts`
预期：layoutProblems 列比/宽失败；readabilityProblems 多项失败；分组用例找不到 `.game__rule-group-title`。

- [x] **Step 3: 实现 `game.vue` 样式与模板**

按 spec §5.2 / §5.3：
1) 样式：
- `.game__friends-panel` width 1264（注释同步）；`.game__friends-body` 列 `minmax(0, 1.45fr) minmax(0, 1fr)`；
- `.game__sx-rules, .game__rule-form` font-size `$ftl-font-md`；
- `.game__sx-title` 加 `font-size: $ftl-font-lg; line-height: 1.2;`；
- `.game__sx-title-row .game__sx-title` 后新增 `.game__rule-group` / `.game__sx-title-row + .game__rule-group` / `.game__rule-group .game__sx-checks/.game__sx-grid` / `.game__rule-group-title`；
- `.game__sx-field` 后新增 `.game__sx-field--full { grid-column: 1 / -1; }`；
- 删除原合并 `select, input` 规则与 `.game__sx-inline input { width: 42px }`，替换为独立 `.game__sx-field input`、`.game__sx-field select`、`.game__sx-field--full select`、`.game__sx-inline`、`.game__sx-inline input`（顺序：input → select → --full select → inline → inline input）；
- 删除原 `.game__sx-checks` flex 规则，替换为 grid 2 列 + `.game__sx-checks--three`；不要保留旧 `flex-wrap`。
2) 模板：
- 斗地主 `.game__ddz-rules`：`.game__sx-title-row` 之后包 3 个 `.game__rule-group`（`倍数`/`牌型`/`数量`）；牌型 checks 加 `game__sx-checks--three`；`multiplierCap` label 加 `game__sx-field--full`；
- 给以下 field label **在保留 `game__sx-field` 的基础上追加** `game__sx-field--full`（写作 `class="game__sx-field game__sx-field--full"`；只写 `--full` 会让 `.game__sx-field input/select` 与 `> text` 规则失配）：sx `baopaiMode`、chengdu `passHuMode`、hz `fan.goldenWaitMode`（ddz `multiplierCap` 同上，源码闸按 `class="game__sx-field game__sx-field--full"` 精确匹配这 4 处）。
3) 不改右栏任何规则/模板。

- [x] **Step 4: 跑绿（定向）**

`corepack pnpm -C apps/client test -- --run test/rule-checkbox.test.ts test/game-friends-layout.test.ts test/friend-room-rules.test.ts test/mahjong-sx-client.test.ts test/ui-tokens.test.ts` → 全绿。

- [x] **Step 5: 提交**

```bash
git add apps/client/src/pages/game/game.vue apps/client/test/game-friends-layout.test.ts
git commit -m "feat(client): 好友房规则表单放大字号/控件并加宽面板，斗地主规则分组

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

### Task 4: 全量验证、构建产物核对、代码审查与收尾

- [x] **Step 1: 定向回归**

```bash
corepack pnpm -C apps/client test -- --run test/rule-checkbox.test.ts test/game-friends-layout.test.ts test/friend-room-rules.test.ts test/mahjong-sx-client.test.ts test/ui-tokens.test.ts test/animations.test.ts
```

- [x] **Step 2: 客户端全量 + lint + build:h5**

```bash
corepack pnpm -C apps/client test       # 如实记录既有无关 app-endpoint.test.ts
corepack pnpm -C apps/client run lint
corepack pnpm -C apps/client run build:h5
```
构建后核对产物（路径以实际输出为准）：
- `grep -rl "rule-check" apps/client/dist/build/h5/assets` 命中样式/资源；
- `grep -R "type:\"checkbox\"\|type: \"checkbox\"" apps/client/dist/build/h5/assets/pages-game-game*.js` 不应命中规则表单（既有其它页面不受影响）；
- 若环境具备可起本地 H5 打开好友房 844×390 截图核对；否则如实记录未执行。

- [x] **Step 3: 代码审查（独立子代理，BASE..HEAD）**

派发独立 reviewer 审 diff 对照 spec/plan；Critical/Important 必须修并补测试；结论写进本计划与 spec 审查记录。

- [x] **Step 4: 计划勾选 + 工作区干净**

更新本计划全部 `- [x]`、追加代码审查记录与验证结果，提交；`git status --short` 为空。

## 计划审查记录

**独立计划对抗审查（2026-12-27，子代理）**：结论「需修订」，3 阻断、3 高、5 低。已全部修订：

| 级别 | 问题 | 处置 |
|---|---|---|
| 阻断 B1 | 对勾 `translate(-1px,-1px)` 含裸 `1px`，同时打红组件源码闸与 `ui-tokens` | Task 1 Step 3 与 spec §5.1 改为 `translate(-2px,-2px)` |
| 阻断 B2 | `readabilityProblems` 片段顶层引用未定义的 `game`，`code` 与用例内同名变量遮蔽 | 删除顶层 `const code`；helper 只收 `(style, templateCode)`，`game`/`code` 仅在用例内声明一次 |
| 阻断 B3 | `weakFont` 负对照正则 `\{\s*font-size:` 命不中 `.game__sx-rules` 块（跨块改写 `.game__item`），必红 | 正则改 `/(\.game__sx-rules,[^}]*?font-size:\s*)\$ftl-font-md/`，并断言替换真的命中 `.game__sx-rules` 的 `$ftl-font-xs` |
| 高 H1 | `friend-room-rules` 新增 helper 无人调用 → `noUnusedLocals` 使 lint 必红 | 所有 checkbox 断言/点击改为实际调用 `fieldChecked`/`toggleField`（helper 内校验 `role="checkbox"`） |
| 高 H2 | `--three` / `--full select` 依赖等特指度书写顺序但无判据 | `readabilityProblems` 增加两条顺序断言 + 前置规则负对照 |
| 高 H3 | 3 处长下拉 `--full` 零测试覆盖；只写 `--full` 会丢 `game__sx-field` | 模板闸按 `class="game__sx-field game__sx-field--full"` 校验 4 处；Task 3 指令明确保留两个类；DOM 用例同时断言两个类名 |
| 低 L1 | 点击类替换在原生 checkbox 上可能假绿；sx 测试无 role/aria 判别力 | helper 强制 `role="checkbox"`；sx 测试补 `role`/`aria-checked` 前后断言；跑红预期同步 |
| 低 L2 | 模板闸只数数量，未钉字段映射；红中 field 点前缀未列全 | 模板闸校验 26 个唯一 `field` 值 + `:field="f.key"`；计划列全红中 field 字面量 |
| 低 L3 | 分组 DOM 未校验 3 个 `.game__rule-group` 包裹与标题文案源闸 | DOM 用例加 `.game__rule-group` 长度 3；模板闸加 3 个标题文案检查 |
| 低 L4/L5 | `ruleBlock` 对嵌套 SCSS 产生垃圾匹配；`templateCode` 语义说明；负对照用 `lastIndexOf('</template>')` | 计划注明被检查选择器保持顶层平铺；参数命名 `templateCode`；负对照改 `lastIndexOf` |


## 代码审查记录

**独立代码审查（2026-12-27，子代理，范围 `9d49664..HEAD` 的 3 个代码 commit `db728cb`/`2bc6470`/`d0a1cfa`）**：结论「需修改」，无 Critical；1 Important、2 Minor 已全部修复（提交 `bad7d52`）：

| 级别 | 问题 | 处置 |
|---|---|---|
| Important I1 | `readabilityProblems` 的 4 处 `--full` 模板闸用 `[\s\S]*?` 可跨 `<label>` 桥接，删掉 `passHuMode`/`fan.goldenWaitMode` 的 `--full` 仍绿 | 正则改为同 label 内匹配 `(?:(?!</label>)[\s\S])*?`；新增 `noPassFull` 与 `onlyFull`（只留 `--full` 丢 `game__sx-field`）两条负对照 |
| Minor M1 | `toContain('$ftl-color-gold')` 会被 `$ftl-color-gold-light` 满足 | 改 `/\$ftl-color-gold(?![-\w])/` + 精确断言 `border: $ftl-hairline solid $ftl-color-gold;`；所有 `line-height` 声明循环校验无单位 |
| Minor M2 | 斗地主分组 DOM 未钉字段归属；点击断言 `not.toBe(before)` 遇 undefined 也过 | 按 3 个 `.game__rule-group` 断言各自 `[data-field]` 列表与 `--three` 归属；点击断言变为确定的 `'true'`/`'false'` 翻转 |

**审查备注**：审查期间仓库出现其它会话的无关 docs 提交（`508e426`/`36f6595`），不在本次范围内，未改动。

## 验证结果（2026-12-27）

- 定向 5 文件（`rule-checkbox` / `game-friends-layout` / `friend-room-rules` / `mahjong-sx-client` / `ui-tokens`）：修复后重跑 **57 passed**；另 `animations.test.ts` 37 passed。
- 客户端全量：**2509 passed | 2 skipped**；唯一失败 `test/app-endpoint.test.ts`（既有无关 SyntaxError，0 test，与改动前一致）。
- `corepack pnpm -C apps/client run lint`（vue-tsc）：通过（修复后重跑）。
- `corepack pnpm -C apps/client run build:h5`：`DONE Build complete.`；产物核对：
  - `apps/client/dist/build/h5/assets/game-*.css` 含 `.rule-check` / `.rule-check__box` 等规则；
  - `apps/client/dist/build/h5/assets/pages-game-game*.js`：`type:"checkbox"` 0 处、`role:"checkbox"` 1 处（RuleCheckbox 组件定义），含 4 处 `game__sx-field--full`、3 处 `game__rule-group-title`、`game__sx-checks--three`、30 个静态 `field` 字面量 + pdk 动态；
  - `dist/` 为 gitignored，构建产物未入库。
- 真浏览器：未执行（需起真栈/截图；本轮无 e2e 选择器变更，以 jsdom + 构建产物核对补足），如实记录。
