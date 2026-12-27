# 好友房规则表单字号/布局可读性优化设计 spec

> 日期：2026-12-27。分支：`dev`。状态：设计稿（已对抗审查并修订）。
> 依据：用户 2026-12-27 截图反馈「好友房创建房间页面字体太小看不清」，确认方案 **A+B**
> （放大字号/控件 + 面板加宽/列重排 + 可用的自定义勾选框 + 斗地主规则分组）。
> Mock：`docs/superpowers/demos/2026-12-27-friends-room-mockup-compare.png` /
> `docs/superpowers/demos/2026-12-27-friends-room-mockup-annotated.png`。

## 1. 背景与问题

- 好友房弹层在 `apps/client/src/pages/game/game.vue`（`.game__friends`，`<style scoped lang="scss">`）。
- 规则表单 `.game__sx-rules, .game__rule-form` 整块继承 `$ftl-font-xs`（22 设计 px）；
  `.game__sx-title` 未单独设字号（同样继承 22）。
- 页面由 `LandscapeStage` 整体 `transform: scale(k)`：844×390 手机横屏 k≈0.52
  （画布 1623×750）；22 设计 px → 22×0.52 ≈ **11.4 CSS px**，手机上看不清。
- 控件：`.game__sx-field select/input` 为 `84×30` 设计 px（≈ 15.6 CSS px 高）、字号 22；
  输入框 120→52.8 CSS px 等换算详见 §4。
- **勾选框现状是坏控件（本轮一并修复）**：模板里的 `<input type="checkbox">` 在 uni-app H5/App
  被改写成 `uni-input`（`type` 回退 `text`，`modelValue` 按字符串渲染），截图里每项上方
  实际显示的是小字 **`true`**，没有原生勾选框；`<label>` 点击也不会转发给 `uni-input`。
  jsdom 单测里它是原生 `HTMLInputElement`（`.checked`/`.setValue` 可用），
  所以既有单测一直假绿。
- 排版：`.game__sx-checks` 是 `flex-wrap`，`label` 未设 flex；左栏约 584 设计宽，规则 2 列时
  「封顶倍数（留空不限）」会折成 3 行。面板固定 `1120px`，手机宽画布 1623 设计下只占 69%，
  左栏拥挤、右侧「暂无房间」大片留白。
- 右栏「加入房间」已是 `$ftl-font-lg`(32) / `$ftl-control-h`(88)，不在本次问题范围。

## 2. 范围

**做**：
- 新增可复用组件 `apps/client/src/components/RuleCheckbox.vue`（`view role="checkbox"` 自绘勾选框，
  非 `<input type="checkbox">`），替换 `game.vue` 规则表单中全部 **31 处**勾选输入
  （山西 4、斗地主 8、跑得快 1 处 v-for 9 项、推倒胡 5、成都 3、红中 10）。
- `game.vue` 样式：
  - 规则容器字号 `$ftl-font-xs`(22) → `$ftl-font-md`(28)；规则标题 `.game__sx-title` → `$ftl-font-lg`(32)；
  - `.game__sx-checks` 改 2 列 grid（`--three` 3 列修饰）；移除原 `flex-wrap` 与勾选 `label/input` 样式；
  - 字段控件：输入框 `120×44`、下拉 `160×44`、字号 `$ftl-font-sm`(26)、内边距 6px；
    `.game__sx-inline input` 42→56 宽；新增 `.game__sx-field--full`（跨两列）与
    `.game__sx-field--full select { width: 360px; }`；
  - 新增 `.game__rule-group` / `.game__rule-group-title` 分组样式（标题 `$ftl-font-sm` 26、
    `rgba($ftl-color-on-primary, 0.75)`、`font-weight: 600`，不放 `letter-spacing: 1px`［触 ui-tokens 闸］）；
  - 面板宽 `1120px` → `1264px`，双栏 `1.2fr / 1fr` → `1.45fr / 1fr`。
- `game.vue` 模板：
  - 全部 `<label><input type="checkbox" …/>text</label>` → `<RuleCheckbox v-model="…" field="…">text</RuleCheckbox>`
    （带 `:disabled` 的原样传 `:disabled`；跑得快用 `v-for="f in pdkBoolFields" :key="f.key" v-model="pdkForm[f.key]" :field="f.key"`）；
  - 斗地主规则块包 3 个 `.game__rule-group`：`倍数`（2 个勾选 + 封顶倍数字段）、
    `牌型`（6 个勾选 + `game__sx-checks--three`）、`数量`（顺子/连对 2 个字段）；
  - 长下拉/长标签字段加 `game__sx-field--full`：斗地主 `multiplierCap`、
    山西 `baopaiMode`（包牌，选项「未报听点炮包三家」）、成都 `passHuMode`（过水规则，选项最长 12 字）、
    红中 `fan.goldenWaitMode`（金钩钓模式，选项 8 字）。
- 测试：
  - 新增 `apps/client/test/rule-checkbox.test.ts`（组件行为 + 样式/语义源码闸）；
  - 更新 `friend-room-rules.test.ts` / `mahjong-sx-client.test.ts`：checkbox 字段由
    `.checked`/`.setValue(bool)` 改为读 `aria-checked` / `trigger('click')`，禁用读 `aria-disabled`/`tabindex`；
  - 更新 `game-friends-layout.test.ts`：面板宽/列比；升级 `ruleBlock` helper（支持多选择器换行/空白归一）；
    新增 `readabilityProblems` 正负对照；新增斗地主分组 DOM 用例；
  - 定向回归加入 `ui-tokens.test.ts`（防 1px/裸色值）。
- 同步 mockup 标注（把「原生 checkbox / ≈7px」改为真实的「`type=checkbox` 在 H5 显示 `true` 文本」）。

**不做**：
- 不改右栏「加入房间 / 房间列表」的任何尺寸/样式；
- 不改任何表单字段名、`v-model` 绑定字段、`data-field` 值、可见文案、payload；
- 不改山西/跑得快/麻将（成都、血流、红中、推倒胡）表单的**分组结构**（只吃全局字号/控件/勾选/grid 与少量 `--full`）；
- 不改弹层打开逻辑、请求、探针锚点（`.game__create-room` 等）；
- 不改 `LandscapeStage` 缩放模型；不新增折叠等交互（方案 C 不做）。

## 3. 方案对比

| 方案 | 做法 | 取舍 |
|---|---|---|
| A（仅放大） | 字号 22→28、控件 30→44、自绘 checkbox；不改面板/列 | 改动小，但左栏 584 宽下长标签仍换行、表单变高后更挤；勾选框仍需单独重做（`type=checkbox` 不可用） |
| **A+B（选中）** | A + 面板 1120→1264 + 左栏 1.45fr + 勾选 grid 2/3 列 + 斗地主分组 + 自绘 RuleCheckbox | 利用手机宽画布两侧留白、消除折行、修掉 `true` 文本坏控件；改组件/样式/模板 + 测试同步 |
| C（渐进披露） | 牌型开关收进折叠 | 多一次点击、可发现性差；本轮不做，留给高表单后续 |

## 4. 决策表

| # | 决策 | 依据 / 后果 |
|---|---|---|
| D1 | 规则容器字号 `$ftl-font-md`(28)，`.game__sx-title` 字号 `$ftl-font-lg`(32)、`line-height: 1.2` | k=0.52 下 28→14.6 CSS px、32→16.6 CSS px；16:9（k≈0.96）下 27/30.7 CSS px 正常 |
| D2 | 新增 `RuleCheckbox.vue`：根 `<view>` `role="checkbox"`、`:aria-checked="modelValue ? 'true' : 'false'"`、`:aria-disabled`、`:tabindex="disabled ? -1 : 0"`、`:data-field="field || undefined"`；`@click` 与 `@keydown.enter.prevent/@keydown.space.prevent` 调用 `toggle()`（disabled 直接 return）；emit `update:modelValue`；slot 文本；自绘 24×24 勾选框（未选边框 `$ftl-color-gold`，选中金色底 + 深色对勾 view［border + `rotate(42deg)`］，禁用 `opacity: .45`）；根 `inline-flex; align-items:center; gap:$ftl-space-3; min-height:44px; font-size:$ftl-font-md; color:$ftl-color-on-primary`；`label` 允许换行（不 `nowrap`）；`:focus-visible` 金色描边 | 跨 H5/App/小程序可样式化；修掉 H5 显示 `true` 的坏控件与 label 不转发问题；点击热区 44 设计 px（≈22.9 CSS px，画布缩放下的可行上限）+ 整行文字可点；`data-field` 挂根节点，测试选择器保留；`<input type="checkbox">` 不再出现在规则表单 |
| D3 | `.game__sx-checks` 改 `display:grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap:$ftl-space-3 $ftl-space-5; margin-top:$ftl-space-3`；`.game__sx-checks--three { grid-template-columns: repeat(3, minmax(0,1fr)); }` | 1264 面板左栏内容宽 ≈701：2 列 cell ≈342.7，最长勾选「包本（剩1张付0）」约 257 ≤342.7（安全）；3 列 cell ≈224.5，只给斗地主「牌型」6 项短文案（最长「飞机带翅膀」170）；其余玩法保持 2 列 |
| D4 | 字段控件用两条**独立平铺规则**（避免同特指度/顺序陷阱）：`.game__sx-field input { width:120px; height:44px; padding:0 $ftl-space-3; font-size:$ftl-font-sm; … }`、`.game__sx-field select { width:160px; height:44px; padding:0 $ftl-space-3; font-size:$ftl-font-sm; … }`；`.game__sx-inline input { width:56px; }`（写在 input 规则之后）；新增 `.game__sx-field--full { grid-column: 1 / -1; }` 与 `.game__sx-field--full select { width: 360px; }` | k=0.52 下 44→22.9 CSS px、26→13.5 CSS px、120→62.4、160→83.2、360→187.2；`--full`（360 select）让长选项能显示完整当前值：「未报听点炮包三家」234+箭头/label ≤701、过水规则「自己摸牌前不可再胡同一张」312+label 476 ≤701、金钩钓「仅天然胡牌张在将」208+label 504 ≤701；inline 3 连「明/补/暗杠」≈316 ≤2 列 cell 345.7；sx 高级 4 连 ≈572 ≤全宽 697 |
| D5 | `.game__friends-panel` 宽 `1120px` → `1264px`（`max-width: 100%` 保留）；`.game__friends-body` 列 `1.2fr / 1fr` → `1.45fr / 1fr` | 面板内容宽（扣 border 4 + padding 32）：1264→1228；减 gap 16 → 1212；左栏 717.3 / 右栏 494.7（旧 1120：582.5 / 485.5，右栏反而略宽）。`.game__friends` 绝对定位锚在 `LandscapeStage` `.canvas`（position:relative）；最小设计宽 1334 下左右各余 35；16:9 时占宽 94.8%，属全屏弹层观感，可接受 |
| D6 | 新增 `.game__rule-group`（`display:flex; flex-direction:column; gap:$ftl-space-3; margin-top:$ftl-space-4`；`.game__sx-title-row + .game__rule-group` 去顶距；组内 `checks/grid` 去 `margin-top`）与 `.game__rule-group-title`（`font-size:$ftl-font-sm`(26→13.5 CSS px)、`color: rgba($ftl-color-on-primary, 0.75)`、`font-weight:600`、`line-height:1.2`；**不写 letter-spacing 1px**） | 分组标题读得清且符合 §5.2.1 标签 0.75 对比度口径；不使用会被 `ui-tokens.test.ts` 发丝线闸判红的裸 `1px`（用 2px 或省略） |
| D7 | 模板替换全部 31 处 checkbox 为 `RuleCheckbox`，并给斗地主规则块加 3 组分组（`倍数/牌型/数量`）：倍数 2 checks（默认 2 列）+ `multiplierCap`（`--full`）；牌型 6 checks 加 `--three`；数量 2 字段；另给 sx `baopaiMode`、chengdu `passHuMode`、hz `fan.goldenWaitMode` 的 field label 加 `game__sx-field--full`；`import RuleCheckbox from "../../components/RuleCheckbox.vue"` | `data-field` 值/顺序不变（`friend-room-rules.test.ts` 选择器保留，勾选断言改 `aria-checked`/click）；`<label>` 不再包 checkbox；长下拉能看清当前选项 |
| D8 | 测试同步：新建 `rule-checkbox.test.ts`（role/aria/click/键盘/禁用/slot/源码闸）；`friend-room-rules.test.ts` 与 `mahjong-sx-client.test.ts` checkbox 字段改 `trigger('click')` + `aria-checked`/`aria-disabled`；`game-friends-layout.test.ts` 升级 `ruleBlock`（空白归一、逗号多选择器拆分）、`layoutProblems` 改 1264/1.45fr + 负对照同步、`readabilityProblems` 正负对照、斗地主分组 DOM 用例（含 11 个 data-field、3 组标题顺序、6 个 `--three` 字段）；定向回归加 `ui-tokens.test.ts`；交付前跑 `build:h5` 并核对产物中 `rule-check` 样式存在、规则表单不再有 `type="checkbox"` 编译 | 防假绿：源码闸也校验「不使用 input type=checkbox / appearance」；组件测试跑真实 DOM 语义；H5 构建验证（真实浏览器无自动化环境时如实记录未跑，但以产物 grep + jsdom 断言补足） |

## 5. 实现设计

### 5.1 新增 `apps/client/src/components/RuleCheckbox.vue`

```vue
<script setup lang="ts">
/**
 * 好友房规则勾选项（哑组件）：view role="checkbox" + 自绘 24×24 金色勾选框。
 * 不用 <input type="checkbox">：uni-app H5/App 会把 checkbox 输入框编译成 type 回退 text 的
 * uni-input（渲染出 "true" 文本），label 点击也不会转发。
 */
const props = withDefaults(
  defineProps<{
    modelValue: boolean;
    disabled?: boolean;
    field?: string;
  }>(),
  { disabled: false, field: '' },
);
const emit = defineEmits<{ (e: 'update:modelValue', v: boolean): void }>();
function toggle(): void {
  if (props.disabled) return;
  emit('update:modelValue', !props.modelValue);
}
</script>

<template>
  <view
    class="rule-check"
    :class="{ 'rule-check--on': modelValue, 'rule-check--disabled': disabled }"
    role="checkbox"
    :aria-checked="modelValue ? 'true' : 'false'"
    :aria-disabled="disabled ? 'true' : 'false'"
    :tabindex="disabled ? -1 : 0"
    :data-field="field || undefined"
    @click="toggle"
    @keydown.enter.prevent="toggle"
    @keydown.space.prevent="toggle"
  >
    <view class="rule-check__box">
      <view v-if="modelValue" class="rule-check__tick" />
    </view>
    <text class="rule-check__label"><slot /></text>
  </view>
</template>

<style scoped lang="scss">
.rule-check {
  display: inline-flex;
  align-items: center;
  gap: $ftl-space-3;
  min-width: 0;
  min-height: 44px;
  color: $ftl-color-on-primary;
  font-size: $ftl-font-md;
  line-height: 1.25;
  cursor: pointer;
  user-select: none;
}
.rule-check--disabled { cursor: not-allowed; opacity: 0.45; }
.rule-check__box {
  box-sizing: border-box;
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: $ftl-hairline solid $ftl-color-gold;
  border-radius: 6px;
  background: rgba($ftl-color-night-deep, 0.6);
}
.rule-check--on .rule-check__box {
  border-color: $ftl-color-gold-light;
  background: $ftl-color-gold;
}
.rule-check__tick {
  width: 7px;
  height: 13px;
  border: solid $ftl-color-night-deep;
  border-width: 0 4px 4px 0;
  transform: rotate(42deg) translate(-2px, -2px);
}
.rule-check__label { min-width: 0; }
.rule-check:focus-visible {
  border-radius: $ftl-radius-sm;
  outline: $ftl-hairline solid $ftl-color-gold-light;
  outline-offset: 2px;
}
</style>
```

### 5.2 `game.vue` 样式

- import 新增 `RuleCheckbox`（文件头组件 import 区）。
- `.game__friends-panel`：`width: 1264px;`（注释同步 1264/1334 余 35）。
- `.game__friends-body`：`grid-template-columns: minmax(0, 1.45fr) minmax(0, 1fr);`。
- `.game__sx-rules, .game__rule-form`：`font-size: $ftl-font-md;`。
- `.game__sx-title`：新增 `font-size: $ftl-font-lg; line-height: 1.2;`。
- `.game__sx-title-row .game__sx-title` 后新增：
  ```scss
  .game__rule-group {
    display: flex;
    flex-direction: column;
    gap: $ftl-space-3;
    margin-top: $ftl-space-4;
  }
  .game__sx-title-row + .game__rule-group {
    margin-top: 0;
  }
  .game__rule-group .game__sx-checks,
  .game__rule-group .game__sx-grid {
    margin-top: 0;
  }
  .game__rule-group-title {
    color: rgba($ftl-color-on-primary, 0.75);
    font-size: $ftl-font-sm;
    font-weight: 600;
    line-height: 1.2;
  }
  ```
- `.game__sx-field--full`（放在 `.game__sx-field > text` 之后）：
  ```scss
  .game__sx-field--full {
    grid-column: 1 / -1;
  }
  ```
- 控件替换（删除原合并的 `select, input` 规则与 inline 规则，改三条）：
  ```scss
  .game__sx-field input {
    flex: 0 0 auto;
    width: 120px;
    height: 44px;
    box-sizing: border-box;
    padding: 0 $ftl-space-3;
    border: $ftl-hairline solid $ftl-color-border-control;
    border-radius: $ftl-radius-sm;
    background: $ftl-color-surface;
    color: $ftl-color-text;
    font-size: $ftl-font-sm;
  }
  .game__sx-field select {
    flex: 0 0 auto;
    width: 160px;
    height: 44px;
    box-sizing: border-box;
    padding: 0 $ftl-space-3;
    border: $ftl-hairline solid $ftl-color-border-control;
    border-radius: $ftl-radius-sm;
    background: $ftl-color-surface;
    color: $ftl-color-text;
    font-size: $ftl-font-sm;
  }
  .game__sx-field--full select {
    width: 360px;
  }
  .game__sx-inline {
    display: flex;
    gap: $ftl-space-3;
  }
  .game__sx-inline input {
    width: 56px;
  }
  ```
- 勾选区替换原 `.game__sx-checks` flex 规则：
  ```scss
  .game__sx-checks {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: $ftl-space-3 $ftl-space-5;
    margin-top: $ftl-space-3;
  }
  .game__sx-checks--three {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  ```
- 右栏 `.game__join` / `.game__rooms` / `.game__empty` 等规则不动。

### 5.3 `game.vue` 模板

- 全部 31 处 checkbox 替换为 `RuleCheckbox`（保留 `v-model` 字段、`data-field`→`field`、`disabled` 绑定、文案），例如：
  ```html
  <RuleCheckbox v-model="sxRules.allowDiscardWin" field="allowDiscardWin">点炮胡</RuleCheckbox>
  <RuleCheckbox
    v-model="ddzForm.fourWithTwoPairKickerAllowed"
    field="fourWithTwoPairKickerAllowed"
    :disabled="!ddzForm.fourWithTwoEnabled"
  >四带二带对</RuleCheckbox>
  <RuleCheckbox
    v-for="f in pdkBoolFields"
    :key="f.key"
    v-model="pdkForm[f.key]"
    :field="f.key"
  >{{ f.label }}</RuleCheckbox>
  ```
- 斗地主规则块（`.game__ddz-rules`）在 `.game__sx-title-row` 之后改为 3 个 `.game__rule-group`：
  - `倍数`：2 个 RuleCheckbox（炸弹翻倍、春天/反春翻倍）；`.game__sx-grid` 内 `multiplierCap` 的 label 加 `game__sx-field--full`；
  - `牌型`：`.game__sx-checks.game__sx-checks--three` 内 6 个 RuleCheckbox（三带一、三带二、飞机带翅膀、四带二、四带二带对、四带两对）；
  - `数量`：`.game__sx-grid` 内 2 个 input（顺子最少张数、连对最少对子数）。
- 长下拉字段 label 加 `game__sx-field--full`：sx `baopaiMode`、chengdu `passHuMode`、hz `fan.goldenWaitMode`（以及 ddz `multiplierCap` 已在上面）。

### 5.4 测试

#### 5.4.1 新增 `apps/client/test/rule-checkbox.test.ts`
- mount 测试：
  - 默认：根 `role="checkbox"`、`aria-checked="false"`、`aria-disabled="false"`、`tabindex="0"`、`data-field="x"`；slot 文案渲染；无 `.rule-check--on`；无 `.rule-check__tick`。
  - `modelValue=true`：`aria-checked="true"`、根含 `rule-check--on`、有 `.rule-check__tick`。
  - click：false → emit `update:modelValue` `true`（一次）；true → emit `false`。
  - 键盘：`keydown.enter` / `keydown.space`（`key: ' '`? VTU `trigger('keydown.enter')` 与 `trigger('keydown', { key: 'Enter' })` 均可；用 `trigger('keydown.enter')` 与 `trigger('keydown.space')` 各测一次）emit。
  - disabled：`aria-disabled="true"`、`tabindex="-1"`、click / 键盘不 emit。
  - 无 `field` 时无 `data-field` 属性。
- 源码闸：根节点不是 `<input`；含 `role="checkbox"`、`aria-checked`、`:aria-disabled`、`:tabindex`、`aria-label` 不需要但 `slot` 存在；样式含 `min-height: 44px`、`width: 24px`、`height: 24px`、`$ftl-color-gold`；不含 `appearance`、`type="checkbox"`、裸 `1px`、裸 hex、计时器。

#### 5.4.2 更新 `apps/client/test/friend-room-rules.test.ts`
- 加 helper（文件内）：
  ```ts
  function fieldChecked(w: VueWrapper, selector: string): boolean {
    const el = w.find(selector);
    expect(el.exists(), selector).toBe(true);
    return el.attributes('aria-checked') === 'true';
  }
  async function toggleField(w: VueWrapper, selector: string): Promise<void> {
    await w.find(selector).trigger('click');
  }
  ```
- 逐处替换（保留原断言意图）：
  - `:214` `(bomb.element as HTMLInputElement).checked` false → `bomb.attributes('aria-checked') === 'false'`；
  - `:227` `bomb.setValue(true)` → `await bomb.trigger('click')`；
  - `:278` trio checked false → aria-checked；`:297-298` pairKicker checked false + disabled true → `aria-checked === 'false'` + `aria-disabled === 'true'`（可加 `tabindex === '-1'`）；
  - `:314` trio setValue(true) → click；`:330` bomb setValue(false) → click；
  - `:381/399/401` master setValue(bool) → click；`:383-384/406-407` pairKicker checked/disabled → aria-checked/aria-disabled；
  - `:467-468` bareTrio checked true + setValue(false) → aria-checked true + click；
  - `:494` allowChi checked → aria-checked；`:497` allowDiscardWin setValue(true) → click；
  - `:534` exchangeThreeEnabled setValue(false) → click；
  - `:601-606` meldable/discardMeldable checked/disabled + setValue(false) → aria-checked / aria-disabled / click（`meldable` 点击后依赖联动清空 `discardMeldable` 并禁用）。
  - 其余 input/select 字段（`multiplierCap`、`straightMinLength`、`pairStraightMinLength`、`gangScores.melded`、`fanCap` 等）保持 `setValue` 不变。

#### 5.4.3 更新 `apps/client/test/mahjong-sx-client.test.ts`
- `:154` `allowDiscardWin` setValue(false) → `trigger('click')`（payload 断言不变）。

#### 5.4.4 更新 `apps/client/test/game-friends-layout.test.ts`
- 升级 `ruleBlock(style, selector)`：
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
  （注意先确认 `style` 中无嵌套规则影响；game.vue 样式为平铺规则；`flat` 后 selector 内多空格如 `.game__sx-grid.game__sx-grid--advanced` 无空格可精确匹配；`layoutProblems` 既有检查全部保持。）
- `layoutProblems`：列比正则改 `minmax(0, 1.45fr)`/`minmax(0, 1fr)`；面板宽 `/width:\s*1264px/`；负对照 `style.replace(/width:\s*1264px;/, 'width: 640px;')`。
- 新增 `readabilityProblems(style)`（返回问题串数组）：
  - `.game__sx-rules` 规则含 `font-size: $ftl-font-md`；
  - `.game__sx-title` 规则含 `font-size: $ftl-font-lg`；
  - `.game__sx-checks` 含 `display: grid` 与 `grid-template-columns: repeat(2, minmax(0, 1fr))`；
  - `.game__sx-checks--three` 含 `repeat(3, minmax(0, 1fr))`；
  - `.game__sx-checks` 不得含 `flex-wrap`；`.game__sx-checks` 规则不得含 `input[type=` 或 `appearance`；
  - `.game__sx-field input` 含 `width: 120px`、`height: 44px`、`font-size: $ftl-font-sm`；`.game__sx-field select` 含 `width: 160px`、`height: 44px`、`font-size: $ftl-font-sm`；`.game__sx-inline input` 含 `width: 56px` 且其在 `style` 中的位置晚于 `.game__sx-field input`；
  - `.game__sx-field--full` 含 `grid-column: 1 / -1`；`.game__sx-field--full select` 含 `width: 360px`；
  - `.game__rule-group` 存在；`.game__rule-group-title` 含 `font-size: $ftl-font-sm` 与 `rgba($ftl-color-on-primary, 0.75)`；
  - 顺序：`flatStyle.indexOf('.game__sx-inline input') > flatStyle.indexOf('.game__sx-field input')`；`.game__sx-checks {` 在 `.game__sx-checks--three` 之前；`.game__sx-field select {` 在 `.game__sx-field--full select` 之前；
  - 模板源码（`templateCode`，即剥注释后的整份 SFC，只对 `<template>` 语义断言）：不含 `type="checkbox"`；不含 `appearance`；含 `<RuleCheckbox` 且 ≥31 处；`field="…"` 覆盖 26 个唯一静态值（sx4/tdh 共享 4 + ddz8 + tdh allowChi + chengdu3 + hz10：`allowDiscardWin, allowMultiWin, allowRobKong, refundGangOnDraw, bombMultiplierEnabled, springMultiplierEnabled, trioWithSingleEnabled, trioWithPairEnabled, airplaneWithWingsEnabled, fourWithTwoEnabled, fourWithTwoPairKickerAllowed, fourWithTwoPairsEnabled, allowChi, exchangeThreeEnabled, lastFourForcedHu, chajiaoEnabled, hongzhong.discardable, hongzhong.meldable, hongzhong.exchangeable, hongzhong.discardMeldable, hongzhong.discardHuable, wildcard.substituteLackSuit, wildcard.asWinningTile, wildcard.useInClaims, fan.sevenPairsWithWildcard, other.tingIncludesRedDragon`）且含 `:field="f.key"`；含 3 个 `game__rule-group-title` 文案 `倍数`/`牌型`/`数量`；4 个长字段 label 写作 `class="game__sx-field game__sx-field--full"` 且包含 `data-field` 为 `multiplierCap`、`baopaiMode`、`passHuMode`、`fan.goldenWaitMode`（完整类名，缺 `game__sx-field` 即报错）。
  - 测试：`expect(readabilityProblems(style, code)).toEqual([])`；负对照：
    - 把 `.game__sx-rules` 规则块内 `$ftl-font-md` 改 `$ftl-font-xs`（用 `style.replace(/(\.game__sx-rules,[^}]*?font-size:\s*)\$ftl-font-md/, '$1$ftl-font-xs')`，并断言 `weakFont` 中 `.game__sx-rules,[^}]*font-size:\s*\$ftl-font-xs` 命中）→ 命中 `rule form font-size`；
    - 去掉 `.game__sx-field input` 的 `height: 44px`（定向 replace）→ 命中 `field input`；
    - 把模板 `type="checkbox"` 注入回 `code` → 命中 template checkbox。
- 新增斗地主分组 DOM 用例（需最小 doudizhu 配置，参考 `friend-room-rules.test.ts` `makeConfig` 的 `games.doudizhu`；复用本文件 `stubFetch`/`openFriends`/`mountGame`；`store.setActiveMode('doudizhu')`、`store.setSelectedBaseScore(15)`）：
  - `.game__ddz-rules` 存在且无 `input[type="checkbox"]`；
  - `.game__rule-group-title` 文本依次 `['倍数','牌型','数量']`；
  - `.game__ddz-rules .game__sx-checks--three [data-field]` 的 `data-field` 依次为
    `trioWithSingleEnabled, trioWithPairEnabled, airplaneWithWingsEnabled, fourWithTwoEnabled, fourWithTwoPairKickerAllowed, fourWithTwoPairsEnabled`；
  - 11 个 `data-field` 全部存在且每个勾选项根 `role="checkbox"`（逐字段断言存在，input 字段 `multiplierCap/straightMinLength/pairStraightMinLength` 仍为 input）；
  - 3 个勾选项各有 `aria-checked`，点击 `bombMultiplierEnabled` → `aria-checked` 从 `false` 变 `true`（或按 `DEFAULT_DDZ_RULES` 默认值断言后点击取反）；
  - `multiplierCap` 所在 label 含 `game__sx-field--full`。

## 6. 测试判据

| 改动面 | 命令 / 用例 | 预期 |
|---|---|---|
| 定向测试 | `corepack pnpm -C apps/client test -- --run test/rule-checkbox.test.ts test/game-friends-layout.test.ts test/friend-room-rules.test.ts test/mahjong-sx-client.test.ts test/ui-tokens.test.ts` | 全绿（先红后绿） |
| 客户端全量 | `corepack pnpm -C apps/client test` | 除既有无关 `app-endpoint.test.ts` 外全绿，如实记录 |
| 类型检查 | `corepack pnpm -C apps/client run lint` | 通过 |
| H5 构建 | `corepack pnpm -C apps/client run build:h5` | 通过；构建产物中 `game` 样式含 `.rule-check`，规则表单编译不再出现 `type:"checkbox"`（可用 grep 核对） |
| 真浏览器 | 如环境具备：本地 H5/测试服 844×390 打开好友房（斗地主/山西/跑得快/红中）截图核对字号、勾选框、滚动可达；不具备则如实记录未执行 | — |

## 7. 错误处理与边界

- **勾选框跨端**：`RuleCheckbox` 是纯 view 组件（H5/App/小程序同一实现），不依赖 `input` 浏览器控件；`data-field`、`aria-checked`/`aria-disabled`、`role=checkbox` 全在根 view 上；`disabled` 时不 emit、`tabindex=-1`；整行高 44 设计 px，文字可点。
- **高度增长**（按 28/26/44 与分组估算，设计 px）：斗地主 ≈638、山西折叠 ≈652、跑得快 ≈569、推倒胡 ≈681、成都 ≈690（`--full` 过水规则使 2 列网格多一行但仍 ≤750，不滚动）；山西高级展开 ≈802、红中 ≈936（>750，面板 `max-height:100%; overflow-y:auto` 滚动，需滚动才能看全底部按钮）。红中滚动为可接受折中；后续若要免滚动做方案 C 折叠。
- **窄视口/最小设计宽 1334**：面板 1264（`.game__friends` 锚在 `.canvas`）左右各余 35；左栏内容宽 ≈701；2 列 check cell ≈342.7（最长 257）、2 列 field cell ≈345.7（最紧「花猪赔付对象」332）；3 列 check cell ≈224.5（最长 170）；4 连 inline ≈572 ≤697。
- **16:9（1334×750）**：面板 1264 占 94.8%，接近全屏弹层但仍居中、不溢出；不额外加侧距上限。
- **长下拉文案**：`--full select` 宽 360 设计 px，覆盖当前最长选项（过水规则 12 字 ≈312、包牌 9 字 ≈234、金钩钓 8 字 ≈208）；其余 160 宽下拉仍可能截断长选项（原生 select 行为，降级不变）。
- **非 sx / 非 ddz**：`isSxActive=false` 不渲染 `.game__sx-rules`（既有测试）；斗地主分组只在 `isDdzActive`；其它玩法分组结构不变，仅吃全局样式。
- **既有测试驱动方式**：所有 checkbox 字段由 `.setValue(bool)` 改 `.trigger('click')`；input/select 字段仍用 `setValue`。`mahjong-sx-client` 与 `friend-room-rules` 的 payload 断言不变，证明替换控件未改数据链路。
- **探针锚点**：`.game__friends-panel` / `.game__create-room` / `.game__friends-body` / `.game__sx-checks` / 全部 `data-field` 值与文案保留。
- **样式闸**：新样式不使用裸 `1px`（一律 `$ftl-hairline` 或 2px）、无裸 hex、无 `rpx`；分组标题不使用 `letter-spacing: 1px`；`ui-tokens.test.ts` 纳入定向回归。
- **源码闸局限**：`section`/SFC 源码闸只查声明与语义，不渲染真实 uni 编译产物；以 `build:h5` 产物 grep + `RuleCheckbox` 组件 DOM 测试补足；真浏览器仍按 §6 如实记录。

## 8. 风险

- 替换 31 处 checkbox 为组件是模板面较大的机械改动，漏一处会残留 `type="checkbox"`（H5 仍显示 `true`）——用模板源闸 `not.toContain('type="checkbox"')` + 组件数量下限 + `friend-room-rules`/`mahjong-sx-client` 全量字段测试三重钉住。
- 红中表单在 844×390 上超过首屏需滚动（约 936 设计 px）；按钮在滚动区域底部可达，属已登记折中；真机如发现不可达再考虑折叠（方案 C）或规则卡内滚动。
- `ruleBlock` 升级后对旧用例的匹配口径变化（空白归一/多选择器拆分）需回归 `layoutProblems` 正负对照与既有测试；`game.vue` 存在同名选择器多块定义时 `ruleBlock` 返回首个块——实现时确保新增规则每个选择器只定义一次。
- 面板 1264 在 16:9 上接近全宽（94.8%）；若视觉验收觉得过满，可后续加 `calc(100% - 48px)` 上限（1334 下仍为 1264，不影响其它画布），本轮不做。
- `RuleCheckbox` 放 `src/components/` 会进入 animations 等组件扫描面（无计时器/动画，已核对不违规）。

## 9. 涉及文件

- Create：`apps/client/src/components/RuleCheckbox.vue`
- Modify：`apps/client/src/pages/game/game.vue`
- Create：`apps/client/test/rule-checkbox.test.ts`
- Modify：`apps/client/test/game-friends-layout.test.ts`
- Modify：`apps/client/test/friend-room-rules.test.ts`
- Modify：`apps/client/test/mahjong-sx-client.test.ts`
- （文档）`docs/superpowers/specs/2026-12-27-friends-room-rule-form-readability-design.md`
- （计划）`docs/superpowers/plans/2026-12-27-friends-room-rule-form-readability.md`

## 10. 审查记录

**独立设计对抗审查（2026-12-27，子代理）**：结论「需修订」，1 阻断、3 高、7 低。已全部修订：

| 级别 | 问题 | 处置 |
|---|---|---|
| 阻断 B1 | `<input type="checkbox">` 在 uni-app H5/App 被编译成 `type=text` 的 uni-input（渲染 `true` 文本），label 不转发；H5 现状本就没有可样式化 checkbox，jsdom 单测假绿 | D2 新增跨端 `RuleCheckbox.vue`（view role=checkbox + 自绘 24×24 勾选框），D7 替换全部 31 处；D8/§5.4 新增组件测试、更新 3 个测试文件的点击/aria 断言，源码闸禁止 `type="checkbox"`/`appearance`；§6 增加 build:h5 产物核对，mockup 标注同步改真实现状 |
| 高 H1 | `letter-spacing: 1px` 触 `ui-tokens.test.ts` 发丝线闸；spec 误称无裸 px 闸 | D6 删除 letter-spacing；§6 定向回归加入 `ui-tokens.test.ts`；§7/§8 更正 |
| 高 H2 | 分组标题用 `$ftl-font-xs`(22) 与 §5.2.1 的 0.75 对比度不符，仍是问题字号；k 换算系数写错 0.44 | D6 改 `$ftl-font-sm`(26→13.5 CSS px) + `rgba(on-primary, 0.75)`；D1/D4 全部按 k=0.52 重算 |
| 高 H3 | `ruleBlock` 不处理多选择器换行会假红；select/input 合并规则断言错位；负对照全局替换误伤；源码闸未钉顺序/旧声明 | §5.4.4 升级 `ruleBlock`（空白归一 + 拆分逗号选择器）；控件改两条独立平铺规则；负对照按规则块定位替换；增加顺序与「不得含 flex-wrap/input[type=/appearance」判据 |
| 低 L1 | 数值/锚点事实偏差（`.game__page` 不存在、右栏数字空着、cell 实测值） | 已按实测更新 D3/D5/§7：`.game__friends` 锚在 `.canvas`；左 717.3/右 494.7；cell 342.7/345.7/224.5 |
| 低 L2 | `white-space: nowrap` 未来超长文案会跨列重叠；「花猪赔付对象」cell 偏紧 | 组件 label 不设 nowrap（允许换行）；花猪赔付对象按实算 332 ≤345.7 保留 160 select（长选项字段用 --full 另处理） |
| 低 L3 | 160px 下拉截断长选项当前值（过水规则/包牌等） | D4/D7 新增 `.game__sx-field--full select { width: 360px }`，给 ddz multiplierCap、sx 包牌、成都过水规则、红中金钩钓模式加 `--full` |
| 低 L4 | 16:9 面板 1264 占 94.8% 偏满 | 保留 1264（1334 下余 35、居中不溢出）；§7/§8 登记，如需可后续加 `calc(100% - 48px)` 上限 |
| 低 L5 | 红中表单放大后超首屏需滚动，按钮在首屏外 | §7 登记高度估算（ddz 638 / sx 652 / pdk 569 / tdh 681 / chengdu 690 / sx 展开 802 / hz 936），明确面板滚动兜底与后续方案 C |
| 低 L6 | 勾选行 35 设计高热区偏小；未选中框 `gold-deep` 对比度 ~2.1:1 偏弱 | 组件 `min-height: 44px`（整行可点）；未选中边框改 `$ftl-color-gold` |
| 低 L7 | 范围声明「不改 input 元素」与 B1 冲突；mockup 文字与实机不符 | 已删冲突声明；mockup 对比/标注文字同步改为真实 H5 现状与 RuleCheckbox 方案 |

**计划对抗审查连带修订（2026-12-27）**：勾选对勾 `translate(-1px, -1px)` 改为
`translate(-2px, -2px)`（`-1px` 触 `ui-tokens` 发丝线闸）；`readabilityProblems` 负对照
`weakFont` 正则改为 `/(\.game__sx-rules,[^}]*?font-size:\s*)\$ftl-font-md/`；模板闸补齐
26 个唯一 `field` 值、3 个分组标题、4 个 `--full` 字段完整类名、2 条等特指度顺序断言；
`friend-room-rules` 的 `fieldChecked/toggleField` helper 必须实际调用并校验 `role="checkbox"`；
`mahjong-sx-client` 补 `role/aria-checked` 前后断言；`ruleBlock` 注明不得把被检查选择器
写进嵌套 SCSS。

**代码审查（2026-12-27，子代理，`db728cb`/`2bc6470`/`d0a1cfa`）**：结论「需修改」，无 Critical；
1 Important（`--full` 模板闸可跨 label 桥接，已改同 label 匹配 + 负对照）、2 Minor（gold token 子串断言、
分组字段归属/点击确定性断言）已修（`bad7d52`）。最终验证：定向 5 文件 57 passed、全量 2509 passed |
2 skipped（仅既有无关 `app-endpoint.test.ts` 失败）、lint 通过、build:h5 通过且产物核对
（`type:"checkbox"` 0 处、`role:"checkbox"` 1 处、`.rule-check` CSS 存在）；真浏览器未执行。
