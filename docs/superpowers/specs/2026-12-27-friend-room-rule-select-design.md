# 好友房规则表单自定义下拉（RuleSelect）设计 spec

> 日期：2026-12-27。分支：`dev`。状态：已实现并通过独立代码审查（设计/计划审查见 §8/§9，代码审查见 §10）。
> 依据：用户 2026-12-27 截图（图3）：好友房「麻将规则（仅本房生效）」表单中，原生 `<select>` 展开后为
> 系统白底大字列表、溢出面板盖住「创建房间」，且多个下拉选项/标签互相压叠。用户确认按推荐方案做：
> 自定义 `RuleSelect` 组件 + 配套排版修复（方案 A）。

## 1. 背景与问题

- `apps/client/src/pages/game/game.vue` 好友房规则表单共 **14 处原生 `<select>`**（山西 5、跑得快 1、
  成都 7、红中 1）。
- 原生 `<select>` 的弹出列表由浏览器/系统绘制，**不受舞台 `transform: scale(k)` 与主题控制**：
  - 弹出层白底、字号按系统默认（相对被缩小的舞台显得巨大）、溢出面板遮挡「创建房间」按钮；
  - 选项长文案（「自己摸牌前需番更高」「仅点杠者付」「未退场者付」）在 160px 控件内被裁切/与邻列标签压叠
    （截图图3 中「直杠付分」下拉压住「杠分转移」等）。
- 既有 `.game__sx-field select { width:160px; height:44px }` 与 `--full select { width:360px }` 规则对
  原生弹层无效；测试里用 `.setValue()` 驱动 select，也是假绿面（jsdom 原生行为）。

## 2. 范围

**做**
- 新增哑组件 `apps/client/src/components/RuleSelect.vue`（自定义下拉：闭合触发器 + **文档流内展开**选项列表）。
- `game.vue` 14 处 `<select>` 全部替换为
  `<view class="game__sx-select"><RuleSelect :model-value="…" :options="…" field="…" @update:model-value="(v) => setRuleField(…, v)" [:disabled] /></view>`；
  删除 `selectValue()`；选项 value/label 逐字保留；新增常量选项表（按字段联合类型 `as const`）。
  含 RuleSelect 的 14 个字段容器一律由 `<label>` 改为 `<view>`（防止 uni-h5 label 点击转发二次触发，见 §8 阻断 1），并加 `game__sx-field--select`；
  纯 input 字段保留 `<label>`。
- 排版：父级自有 wrapper `.game__sx-select` 宽 164px（`--full` 360px），RuleSelect 自身 `width:100%`；触发器值单行省略；`select` CSS 规则替换；`.game__sx-grid { align-items: start; }`。
- 测试：新增 `rule-select.test.ts`；更新 `mahjong-sx-client.test.ts`、`game-friends-layout.test.ts`
  （`.setValue`/`inputValue`/disabled/源码闸）等依赖 select 的断言。

**不做**
- 不改字段名、`v-model` 绑定、payload 结构、`data-field` 值、可见文案、提交/重置/联动逻辑；
- 不改右栏加入房间/房间列表、弹层结构、LandscapeStage 缩放模型；
- 不改其它页面（大厅/牌桌/管理后台）的控件；不新增动画/计时器。

## 3. 方案对比

| 方案 | 做法 | 结论 |
|---|---|---|
| **A. 自定义 `RuleSelect` + 排版（选中）** | 触发器沿用控件视觉（44 高/浅色底/边框/字号 `$ftl-font-sm`），点击在**文档流内**展开选项按钮列表；随舞台缩放、主题一致、不越界不裁切 | 彻底去掉系统白底弹层；跨 H5/App/小程序一致；需新组件 + 模板/测试同步 |
| B. 短选项改分段/单选 | 2~4 项做 pill/radio | 交互快但表单变高、字段样式分叉；不做 |
| C. 保留原生 select 只调宽高 | CSS 加宽 | 白底大字弹层仍在；不选 |

## 4. 决策表

| # | 决策 | 依据 / 后果 |
|---|---|---|
| D1 | 新增 `RuleSelect.vue`：props `{ modelValue: string; options: ReadonlyArray<{ value: string; label: string }>; field?: string; disabled?: boolean }`；emit `update:modelValue`。根 `<view class="rule-select" :data-field="field||undefined" :data-value="modelValue" :aria-disabled="disabled?'true':'false'">`，内含 trigger `<button type="button" class="rule-select__trigger" role="combobox" :aria-expanded="open?'true':'false'" aria-haspopup="listbox" :disabled="disabled">` + `.rule-select__value` 文本 + CSS 三角 `.rule-select__arrow` | `data-field`/`data-value` 保住测试/探针锚点；`role=combobox`+`aria-expanded` 保证可访问性基础 |
| D2 | 选项列表 `v-if="open"` 渲染在 `.rule-select` 内部、**文档流内**（非 absolute/fixed 浮层）：`.rule-select__menu[role=listbox]` 紧跟 trigger，`v-for` 选项 `<button type="button" class="rule-select__option" role="option" :aria-selected="…" :data-option="opt.value">`；选中项 `.is-selected` 浅金底 `$ftl-color-primary-soft` + `$ftl-color-primary` 文字；选项文本 `white-space: normal` 可换行，展示完整文案 | 文档流内展开不会被 `.game__friends-panel { overflow-y: auto }` 裁切、无需 portal/fixed、跨端稳定、随舞台缩放；展开时把后续字段/按钮往下推，面板可滚动 |
| D3 | 交互：点 trigger 切换 `open`；点 option 关闭并 emit 新值（同值仅关闭不 emit）；`disabled` 时 trigger 禁用且不展开；打开时注册 `document` click 监听（capture=true，data-rs-id 判断外部点击）与 `keydown` Escape 关闭；组件卸载/关闭时移除同一 handler 监听；trigger `@keydown.enter.prevent="onTriggerClick"` / `@keydown.space.prevent="onTriggerClick"` | 无定时器/动画；无全局状态；见 D9 单开与跨端细节 |
| D4 | 样式（token，无裸 hex/1px）：trigger 100% 宽、高度 44px、`padding: 0 $ftl-space-4`、`border: $ftl-hairline solid $ftl-color-border-control`、`border-radius: $ftl-radius-sm`、`background: $ftl-color-surface`、`color: $ftl-color-text`、`font-size: $ftl-font-sm`、`display:flex; align-items:center; justify-content:space-between; gap:$ftl-space-3; margin:0; line-height:1.2; &::after{border:none}`；`.rule-select__value { flex:1 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; text-align:left; }`；arrow 为 8×6px CSS 三角，展开旋转 180°（transition 可选，不做动画类）；menu：`display:flex; flex-direction:column; gap:2px; margin-top:$ftl-space-2; padding:$ftl-space-2; border:$ftl-hairline solid $ftl-color-border-control; border-radius:$ftl-radius-sm; background:$ftl-color-surface;`；option：`box-sizing:border-box; width:100%; min-height:40px; margin:0; padding:$ftl-space-3 $ftl-space-4; border:none; border-radius:$ftl-radius-sm; background:transparent; color:$ftl-color-text; font-size:$ftl-font-sm; line-height:1.25; text-align:left; white-space:normal; &::after{border:none}`；`.is-selected` 高亮 | 与现输入框同视觉；闭合长值省略不撑破卡片；展开后长文案完整可读 |
| D5 | 排版：`game.vue` 删除 `.game__sx-field select` / `.game__sx-field--full select`，改为 父级 wrapper `.game__sx-select { flex: 0 0 168px; width: 168px; min-width: 0; }` 与 `.game__sx-field--full .game__sx-select { flex-basis: 360px; width: 360px; }`；`RuleSelect` 根自身 `width:100%`；`.game__sx-field > text { flex:1 1 auto; min-width:0 }` 保留。半栏列宽约 346，最宽半栏标签 6 字（156px）+ gap8 + 168 = 332 可容纳；5 字选项（130px）+ padding16 + arrow+gaps ≈160 ≤168 不省略 | 修复压叠；长标签/长选项（过水规则、包牌、金钩钓）沿用既有 `--full` 360 完整显示 |
| D6 | 模板替换 14 处 `<select>` → `<view class="game__sx-select"><RuleSelect :model-value="…" :options="…" field="…" @update:model-value="(v: string) => setRuleField(form, '…', v)" [:disabled] /></view>`，选项数组放到 `<script setup>` 常量（`SX_TING_OPTIONS` 等，`{value,label}` 与现有 option 逐字一致）；删除 `selectValue()`。`chengdu`/`hz` 等 `v-model` 绑定字段与 payload 不变；`baopaiMode` 的 `:disabled` 保留 | 行为/请求契约零变化；`data-field` 保留在组件根；去 `noUnusedLocals` 风险 |
| D7 | 测试同步：新增 `rule-select.test.ts`（渲染当前 label、展开/选择 emit、disabled、外部点击/Esc 关闭、data-field/data-value/aria、源码闸 token/无裸 1px/hex/无 select 标签）；`mahjong-sx-client`/`game-friends-layout` 的 select 交互改为 `openField(wrapper, field)` + 点击 `[data-option=value]`，值读取改 `data-value`，禁用断言改 trigger `disabled`/root `aria-disabled`；`readabilityProblems` 改校验 `.rule-select` 宽度 168/360 与顺序；新增「game.vue 无原生 `<select>`」源码闸 | 防假绿：保证真的走新组件点击路径、旧原生 select 不会残留 |

| D8 | **类型**：`RuleSelect` 保持非 generic（规避 uni 编译链差异）：`modelValue: string`、options `{value:string;label:string}[]`、emit `(e:'update:modelValue', v:string)`。`game.vue` 统一用 `:model-value` + `@update:model-value="(v: string) => setRuleField(form, 'field', v)"`，并定死签名 `function setRuleField(form: object, key: string, v: string): void { (form as Record<string, unknown>)[key] = v; }`（14 处统一，不依赖 v-model 对联合类型的赋值兼容） | 通过 `vue-tsc`；payload/字段不变；选项值仍来自常量数组 |
| D9 | **关闭/单开/外部点击**：不用模板 ref（uni H5 `<view>` ref 不可靠）；模块级自增 `uid`，根加 `:data-rs-id="uid"`；`import { computed, ref, watch, onBeforeUnmount } from 'vue'`；`close()` 仅当 `open` 时执行（移除与注册同引用的 click/keydown 监听，移除时传同一 `capture=true`）并置 `open=false`；触发选项时异值 `emit` 后必须走 `close()`（不是只置 open=false）；模块级 `activeClose` 保证同一时间只开一个（打开新下拉先关旧的，含键盘打开）。打开时在 `document` 上注册 `click`（**capture=true**，规避 disabled uni-button stopImmediatePropagation）与 `keydown`(Escape)；文档级不可用时（typeof document === 'undefined'）跳过注册但单开逻辑仍生效；处理函数用 `(e.target as Element)?.closest?.('[data-rs-id]')` 判断是否自身；close/unmount/disabled 变 true 时移除监听；仅当 `activeClose === self` 时清空；trigger `@click` 首行 `if (props.disabled) return`（jsdom 也会派发 disabled click） | 解决 uni-h5 label/ref/disabled 事件问题；多开/键盘/小程序单开可用；无定时器/动画 |
| D10 | **交互细节**：选中当前同值项 → 仅收起、不 emit；`modelValue` 不在 options 中 → 触发器显示原始 `modelValue`（fallback），测试覆盖；Escape 后焦点不主动迁移（不依赖 ref，记录为已接受边界）；菜单展开会把后续字段/按钮下推、面板已有 `overflow-y:auto` 可滚动（不自动滚到视口，已接受） | 行为确定、可测；跨端稳妥 |
| D11 | **样式修正**：trigger `box-sizing:border-box; width:100%; min-width:0; height:44px; font-size:$ftl-font-sm; border:$ftl-hairline solid $ftl-color-border-control; &::after{border:none}`；option `&::after{border:none}`；disabled 视觉 `opacity:.45; cursor:not-allowed`；arrow 用显式 `$ftl-color-text` 边框三角（8×5px），**不做 transition/animation**；value/option 文案包 `<text>`；`.game__sx-field--select { align-items:flex-start }`（规则置于 `.game__sx-field` 之后）+ `> text { min-height:44px; box-sizing:border-box; padding:$ftl-space-3 0; line-height:1.25; }`（**禁止 px line-height**，满足 ui-tokens 闸；展开时标签不跳）；`.game__sx-grid { align-items:start }`；wrapper `.game__sx-select` 宽 **168px** / `--full` 360px | 修复样式溢出/跳动/小程序父样式隔离/line-height 闸冲突 |
| D12 | **测试/源码闸**：`rule-select.test.ts` 增纯函数 `ruleSelectProblems(style, code)` 源码闸（trigger 44px/`$ftl-font-sm`/hairline border-control/trigger 与 option 的 `&::after{border:none}`；menu/option 非 absolute/fixed；无 `<select`/裸 1px/hex/animation/定时器；aria-disabled 恒 'true'/'false'、aria-selected 字符串；含变异负对照）；`readabilityProblems` 改校验 wrapper `.game__sx-select` 168/360 与顺序；全宽字段拆两类：`multiplierCap` 仍 `<label class="game__sx-field game__sx-field--full">...data-field="multiplierCap"`，`baopaiMode`/`passHuMode`/`fan.goldenWaitMode` 为 `<view class="game__sx-field game__sx-field--full[^"]*">(?:(?!</view>)[\s\S])*?field="…"`（负对照同步）；game.vue 闸：`<select` 零命中、`<RuleSelect` === 14、14 个 `field="…"` 齐全（负对照删一个/塞回 select 必红）；sx/layout 测试改 `chooseOption`（字段内先断言闭合态无 `[data-option]`→点 trigger→点 `[data-option=value]`+`nextTick`）+ `inputValue` 读 `data-value` + disabled 断 trigger/root aria；组件测试用 `attachTo:document.body` 或 `document.dispatchEvent` 测外部点击/Escape，覆盖跨组件 capture 单开；unmount 前先 open 或 afterEach 清理 | 防假绿，守住新组件与替换完整性 |

## 5. 测试判据

- `RuleSelect`：默认显示当前 label；点击 trigger 展开菜单（选项数与文案完整）；点击选项 emit `update:modelValue` 并收起；同值点击也收起；`disabled` 不展开；点 document 外部/Escape 收起；卸载移除监听；`data-field`/`data-value`/`role`/`aria-expanded`/`aria-selected` 正确；源码无裸 hex / 裸 1px / animation / 定时器。
- 页面：山西/成都/红中/跑得快规则表单渲染 RuleSelect；用点击选项更新表单后创建房间 payload 与原先一致；包牌联动（tingMode none → baopaiMode none 且 trigger disabled）；重置恢复默认；game.vue 模板无 `<select`，14 个 `field` 均在。
- 源码闸：`readabilityProblems` 校验 `.rule-select` 宽度；`ui-tokens` / skin 闸仍通过。
- 全量 `pnpm -C apps/client test`、`vue-tsc` 通过。

## 6. 边界与风险

- 文档流内展开会推动后续字段/按钮；面板已有 `overflow-y:auto`，不会裁切；极端窄画布可滚动。
- 多下拉同时打开：document 监听各自判断 `root.contains(target)`；点另一触发器会先关闭前一个（target 在外）。
- 小程序/App 端：不用 portal/fixed/teleport；`document` 监听仅在 H5 存在，需守卫 `typeof document !== 'undefined'`（uni-app 非 H5 下 document 可能不存在于逻辑层）；模板/样式只用 view/button/text 与 CSS。
- `RuleSelect` 根被 `<label>` 包裹：点击 label 文本可能触发内部 button click（原生 label 行为），可能造成展开/收起抖动；实现/测试需覆盖点击 trigger 正常展开，必要时 `.game__sx-field` 由 `<label>` 改为 `<view>`（保留字段文本，不影响测试选择器）。**审查重点**。
- 源码闸 `readabilityProblems` 有负对照断言，更新时保持正/负对照可判别。


## 8. 审查记录（独立设计对抗审查 · 2026-12-27；计划对抗审查回填见 §9）

| 级别 | 发现 | 处置 |
|---|---|---|
| 阻断 1 | `<label>` 包裹 RuleSelect 在 uni-h5 会二次转发点击（button 内 text 点击触发 label 转发 click → 开/关抖动、点选项重新打开）；jsdom 假绿 | 已改 D6/D12：14 个含 RuleSelect 的字段容器改 `<view>`；readability 正则/负对照同步 |
| 阻断 2 | `v-model` 对联合类型字段（sx tingMode/lackMode/jiangMode/scoringMode/baopaiMode、pdk airplaneWings）类型不兼容，`vue-tsc` 会红 | 已加 D8：RuleSelect 非 generic、统一 `:model-value` + `setRuleField` 写入 |
| 阻断 3 | `<view ref>` 在 uni-h5 不可靠（仓库 Hand.vue 已有实证），`root.contains` 关闭逻辑失效且测试假绿 | 已加 D9：`data-rs-id` + `closest` 判断，不用 ref |
| 高 4 | 多处可同时打开、键盘打开不走 document click、无 document 环境关不掉 | D9：模块级 `activeClose` 单开；cleanup 时移除监听；Escape 处理 |
| 高 5 | disabled uni-button 吞冒泡，document 冒泡监听关不掉其他下拉；jsdom disabled click 仍派发 | D9：capture 监听 + trigger 首行 disabled return |
| 高 6 | 样式缺口：未 box-sizing；disabled 视觉；菜单展开导致同行/标签跳动；6 字标签+168 控制临界（scrollbar）；父 scoped 样式在 mp 达不到子根；arrow currentColor 不稳 | 已定 D11：box-sizing/disabled/align-items start/--select 修饰/wrapper `.game__sx-select` 164×360/显式色 arrow；`game__sx-grid align-items:start` |
| 高 7 | 测试/源码闸遗漏（select 旧闸删除后丢 44px/font-sm 检查、负对照、字段数、data-value 等） | 已纳入 D12；无 select 与 14 字段负对照 |
| 低 8 | modelValue 不存在选项时兜底、同值选择语义、焦点、展开推动内容、组件约定 | 已定 D10 + `RuleSelect` 遵循 RuleCheckbox 约定（withDefaults、dumb、单根、lang=scss）；焦点迁移登记为不做 |
| 低 9 | 已核对 `friend-room-rules` 不碰 select；ui-tokens/RuleCheckbox/uni-api/source-boundary/animations 闸兼容；`selectValue` 可安全删；e2e 无 select 锚点 | 无额外改动 |


## 9. 计划审查记录（独立计划对抗审查 · 2026-12-27）

| 级别 | 发现 | 处置 |
|---|---|---|
| 阻断 1 | `line-height: 44px` 违反 ui-tokens 无单位 line-height 闸 | D11 改为 `min-height:44px; padding:$ftl-space-3 0; line-height:1.25; box-sizing:border-box` |
| 阻断 2 | `readabilityProblems` 全宽字段漏 `baopaiMode`、`<view>` class 含 `--select`、`field=` 非 `data-field`；旧负对照 selector/消息未更新 | D12/计划已拆两类并同步全部正负对照（含 `full select` 负对照改 wrapper-168/360 与消息） |
| 高 3 | spec 多处旧口径残留（aria-disabled/D5 168 vs 164/D3 vs D9/v-model vs D8/164 临界/arrow/transition） | 已统一：aria 恒 true/false；wrapper 168/360；D3 指向 D9；D8 非 v-model；箭头 8×5、无 transition |
| 高 4 | `setRuleField` 签名未定、object/Record 不兼容风险 | 已定死 `(form: object, key: string, v: string)` + `(form as Record<string, unknown>)` 写入 |
| 高 5 | RuleSelect 实现纲要缺 imports/computed/open/close 早退/移除监听同 capture 参数/enter handler 绑定/document 守卫 | 已补入 D9/D10/D11 与计划 Task1 |
| 高 6 | VTU detached DOM 外部点击/Escape/disabled 异步/监听成对测试假设 | 计划 Task1 测试用 document.dispatchEvent/attachTo、open 后 unmount、`await nextTick` |
| 低 7 | 源码闸负对照需可注入、option 也要 `::after` 去边、aria-selected 字符串 | 已纳入 D11/D12 与计划 |
| 低 8/9 | 精确测试行号清单；mp scoping 结论 | 已列计划 Task2；wrapper 方案保持 |


## 10. 代码审查记录（独立代码审查 · 2026-12-27）

审查范围：`087d5b4..HEAD`（`67163e3` 确认弹层按钮、`8f5b4f8` RuleSelect、`7444c16` game.vue 接入；另含文档提交）。
结论：**无 Critical / 无 Important**。Minor 处置：
- `rule-select.test.ts` 的 `style.replace('position: relative;'...)` 无操作假断言 → 已改为真实正对照（`position: relative` 放行）+ 负对照。
- game.vue 成都/红中 8 处缩进不一致（标签平衡、编译通过）→ 记为样式 Minor 不阻塞（不影响行为；后续格式化可顺手处理）。
- 成都/红中 DOM 级选项选择未单独覆盖（共享 `setRuleField` 与 SX/PDK 路径已测，选项数组与更换前逐字一致、14 字段 gate 已测）→ 接受为低风险。
- a11y（aria-controls/方向键）与鼠标打开多下拉/ keydown 监听移除断言 → 记为可选增强；现有单开、capture 外部点击、Escape、click 监听成对已测。

验证记录：
- 定向：`rule-select` 7 + `game-friends-layout` + `mahjong-sx-client` + `friend-room-rules` + `ui-tokens` 共 59 例通过；`dialog-components`/`ui-tokens` 18 例通过。
- `vue-tsc --noEmit` 通过；源码闸（ui-tokens/skin/animations/source-boundary）通过。
- 全量 client：`vitest run` 182 files passed / 2 skipped，2534 tests passed / 2 skipped；另 1 例 `mahjong-board.test.ts` 在并行负载下 5s 超时（单跑 99/99 通过，属既有超时抖动）。
