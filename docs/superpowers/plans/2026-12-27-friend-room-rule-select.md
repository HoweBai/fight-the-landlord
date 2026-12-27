# 好友房规则表单自定义下拉（RuleSelect）实现计划

> spec：`docs/superpowers/specs/2026-12-27-friend-room-rule-select-design.md`。分支：`dev`。
> 验证：`pnpm -C apps/client test`、`pnpm -C apps/client run lint`（本机用 `apps/client/node_modules/.bin/vitest` / `vue-tsc`）。

## Task 1：新增 `RuleSelect.vue` + 组件测试（独立提交）

**Files**：`apps/client/src/components/RuleSelect.vue`、`apps/client/test/rule-select.test.ts`

**步骤（TDD）**：
1. 写 `rule-select.test.ts`：
   - 渲染当前 label；根 `data-field`/`data-value`、`aria-disabled` 恒 `'true'/'false'`；trigger `role=combobox`/`aria-expanded`/`aria-haspopup="listbox"`；
   - 点击 trigger 展开 `.rule-select__menu`（闭合态无 `[data-option]`）；选项 `[data-option=value]` 文案完整；点击选项 emit `update:modelValue` 并收起；点同值项仅收起不 emit；
   - `modelValue` 不在 options 时显示原始值；
   - `disabled`：root `aria-disabled=true`、trigger disabled、点击不展开；disabled 变 true 时已展开菜单关闭；
   - 外部点击（`document.body.dispatchEvent` 或 attachTo）关闭；另一个下拉打开时前一个关闭（单开）；Escape 关闭；unmount 后监听移除（可 spy document.addEventListener/removeEventListener 成对）；
   - 源码闸：抽 `ruleSelectProblems(style, code)`（真实源码返回 []，变异样本分别注入 menu absolute、裸 hex、裸 1px、`<select`、animation、setTimeout → 判负）；校验 trigger `box-sizing: border-box`、`height: 44px`、`font-size: $ftl-font-sm`、`border: $ftl-hairline solid $ftl-color-border-control`、trigger 与 option 均 `&::after { border: none }`、无 `position: absolute|fixed`、无 animation；单根断言用 mount wrapper 根元素。
2. 跑 `./node_modules/.bin/vitest run test/rule-select.test.ts` → 红。
3. 实现 `RuleSelect.vue`（按 spec D1-D4/D8-D10）：
   - `withDefaults(defineProps<{ modelValue: string; options: ReadonlyArray<{ value: string; label: string }>; field?: string; disabled?: boolean }>(), { field: '', disabled: false })`；
   - `uid` 模块自增；`uid = 'rs-' + (++rsSeq)`；根 `:data-rs-id="uid"`；
   - `activeClose` 模块级；`open()` 先调用 `activeClose?.()`，再注册 `document.addEventListener('click', onDocClick, true)` / `keydown`；`close()` 移除监听并清 activeClose（仅当自身）；`onBeforeUnmount(close)`；`watch(() => props.disabled, d => d && close())`；
   - `onDocClick(e)`：`const host = (e.target as Element | null)?.closest?.('[data-rs-id]'); if (!host || host.getAttribute('data-rs-id') !== uid) close();`；
   - trigger `@click="onTriggerClick"`（首行 `if (props.disabled) return; toggle`）、`@keydown.enter.prevent`、`@keydown.space.prevent`；
   - `import { computed, ref, watch, onBeforeUnmount } from 'vue'`；`open = ref(false)`；`currentLabel = computed(() => props.options.find(o => o.value === props.modelValue)?.label ?? props.modelValue)`；`close()` 首行 `if (!open.value) return;` 移除监听（`removeEventListener('click', onDocClick, true)` / keydown 同）并置 open=false、按需清 activeClose；选项点击同值仅 `close()`，异值 `emit(...)` 后 `close()`；`typeof document !== 'undefined'` 守卫；`watch(() => props.disabled, d => { if (d) close(); })`；
   - template：根 view > trigger button（`@click="onTriggerClick"` 首行 disabled return；`@keydown.enter.prevent="onTriggerClick"`、`@keydown.space.prevent="onTriggerClick"`；`<view class="rule-select__value"><text>{{ currentLabel }}</text></view>` + `.rule-select__arrow`）+ `v-if="open"` `.rule-select__menu[role=listbox]` > option button `[role=option][:aria-selected="opt.value===modelValue ? 'true':'false'"]` `[data-option]` `<text>{{ opt.label }}</text>`；
   - 样式按 spec D4/D11，全部 token；`width:100%; min-width:0`。
4. 跑绿；提交 `feat(client): 新增好友房规则下拉组件 RuleSelect`。

## Task 2：`game.vue` 14 处替换 + 排版 + 测试（同一原子提交，保持全绿）

**Files**：`apps/client/src/pages/game/game.vue`、`apps/client/test/rule-select.test.ts`（game.vue 闸）、`apps/client/test/game-friends-layout.test.ts`、`apps/client/test/mahjong-sx-client.test.ts`（以及其它因 `inputValue`/`setValue` 失败的测试）

**步骤（TDD）**：
1. 先改测试（预期红）：
   - `game-friends-layout.test.ts`：
     - `inputValue(wrapper, field)`：若元素 `tagName === 'INPUT'` 返回 `(el as HTMLInputElement).value`，否则返回 `attributes('data-value') ?? ''`；
     - 新增 `chooseOption(wrapper, field, value)`：在字段根内先断言闭合态无 `[data-option]` → 触发 `.rule-select__trigger` click → 触发字段内 `[data-option="${value}"]` click（`await nextTick()`）；替换所有 select `.setValue()` 调用（`lackMode`、`baopaiMode`、`tingMode` 等）；
     - disabled 断言：`[data-field="baopaiMode"] .rule-select__trigger` 有 `disabled` 属性，且根 `aria-disabled="true"`；
     - `readabilityProblems(style, code)` 更新：
       - 删 `.game__sx-field select` / `--full select` 宽度断言；改 `.game__sx-select` 宽度 `168px` 与 `.game__sx-field--full .game__sx-select` `360px`、顺序 `.game__sx-select` 先于 `--full`；旧负对照 `fullFirst` selector/期望消息同步更新；
       - `fieldInput` 断言保持（input 120×44/font-sm）；
       - 字段全宽断言：`multiplierCap` 仍是 `<label class="game__sx-field game__sx-field--full">...data-field="multiplierCap"`；`baopaiMode`/`passHuMode`/`fan.goldenWaitMode` 改为 `<view class="game__sx-field game__sx-field--full[^"]*">(?:(?!</view>)[\s\S])*?field="…"`（old `<label>` 负对照 L476/L482 同步改）；
       - 新增 game.vue 闸：`<select` 零命中、`<RuleSelect` 恰 14（>==14 或 ===14）、14 个字段名 `field="..."` 全部存在；负对照：删掉 `field="exchangeDirection"` 或塞回 `<select` → 判负；
     - 「前端四槽角标...」等其它用例如因 DOM 改变失败同步修。
   - `mahjong-sx-client.test.ts`：
     - `tingSelect` 初值断言改 `inputValue`/`data-value`；`lackMode`/`scoringMode`/`tingMode`/`baopaiMode` 改 `chooseOption`；disabled 断言改 trigger disabled + root aria-disabled；点击后 `await nextTick()` 确保 watcher 清包牌生效；其余 payload 期望不变。
   - 新增 `rule-select.test.ts` 页面级用例（或加到 game-friends-layout）：打开成都规则表单，依次用 chooseOption 修改 `exchangeDirection`/`passHuMode`/`gangTransfer`/`huazhuPayees`，创建房间 payload 与默认一致映射；源码闸 game.vue 无 `<select`。
   - 运行相关测试确认红。
2. 实现 `game.vue`：
   - import `RuleSelect`；删除 `selectValue`；
   - 新增选项常量（SCREAMING_SNAKE，按字段值逐字对应现有 option）：
     `SX_TING_OPTIONS`、`SX_LACK_OPTIONS`、`SX_JIANG_OPTIONS`、`SX_SCORING_OPTIONS`、`SX_BAOPAI_OPTIONS`、`PDK_AIRPLANE_WINGS_OPTIONS`、`CD_EXCHANGE_DIRECTION_OPTIONS`、`CD_PASS_HU_OPTIONS`、`CD_DIRECT_GANG_OPTIONS`、`CD_GANG_TRANSFER_OPTIONS`、`CD_REFUND_DRAW_OPTIONS`、`CD_HUAZHU_MODE_OPTIONS`、`CD_HUAZHU_PAYEES_OPTIONS`、`HZ_GOLDEN_WAIT_OPTIONS`；
   - 新增 `setRuleField(obj: Record<string, unknown>, key: string, v: string): void { obj[key] = v; }`（template 中传 form 对象需可断言：`(sxRules as unknown as Record<string, unknown>)`? 直接在 template 传 `sxRules as any`? 禁止 any 可能 lint; 可定义 `function setRuleField(form: object, key: string, v: string): void { (form as Record<string, unknown>)[key] = v; }`）；template 显式 `@update:model-value="(v: string) => setRuleField(sxRules, 'tingMode', v)"`；
   - 14 处模板替换为：
     ```html
     <view class="game__sx-field game__sx-field--select">
       <text>换三张方向</text>
       <view class="game__sx-select">
         <RuleSelect :model-value="chengduForm.exchangeDirection" :options="CD_EXCHANGE_DIRECTION_OPTIONS" field="exchangeDirection" @update:model-value="(v) => setRuleField(chengduForm, 'exchangeDirection', v)" />
       </view>
     </view>
     ```
     `--full` 字段容器 `class="game__sx-field game__sx-field--full game__sx-field--select"`；`baopaiMode` 带 `:disabled="sxRules.tingMode !== 'required'"`；所有 14 处原 `<label>` 改 `<view>`。
   - CSS：
     - `.game__sx-grid { align-items: start; }`；
     - 新增 `.game__sx-field--select { align-items: flex-start; }`、`.game__sx-field--select > text { min-height: 44px; box-sizing: border-box; padding: $ftl-space-3 0; line-height: 1.25; }`（禁止 px line-height，ui-tokens 闸）；
     - 替换 `.game__sx-field select` / `--full select` 为：
       ```scss
       .game__sx-select { flex: 0 0 168px; width: 168px; min-width: 0; }
       .game__sx-field--full .game__sx-select { flex-basis: 360px; width: 360px; }
       ```
     - 确认 `.game__sx-field > text { flex:1 1 auto; min-width:0; white-space:normal; }`；
     - 删除 `selectValue()` 后跑 `vue-tsc --noEmit` 确保无未用变量/类型错误。
3. 跑定向 + `vue-tsc` 绿；提交 `feat(client): 好友房规则表单改用自定义 RuleSelect 下拉并修复排版`。

## Task 3：全量验证与收尾

1. `pnpm -C apps/client test`（全量，含 app-endpoint 现应全绿）。
2. `pnpm -C apps/client run lint`。
3. 独立代码审查（子代理）→ 修复 Critical/Important → 重跑。
4. 回填 spec/plan 审查与验证记录；工作区干净。

## Global Constraints

- 不改协议/服务端/规则/payload/字段名/可见文案/`data-field` 值；不改右栏/弹层结构/其它页面。
- 新组件遵循 RuleCheckbox 约定：dumb 单根 `<view>`、`lang="scss"`、withDefaults、无 store/网络、无动画/计时器、无裸 hex/裸 `1px`、line-height 无单位。
- 每个提交全量测试 + vue-tsc 绿（Task 1 独立；Task 2 一次性替换 14 处 + 测试）。

## 计划审查记录（独立计划对抗审查 · 2026-12-27）

- 阻断 1：`line-height: 44px` 会撞 ui-tokens 闸 → 改为 `min-height:44px + padding + line-height:1.25`。
- 阻断 2：`readabilityProblems` 全宽字段漏 `baopaiMode`、`<view>` class 含 `--select`、`field=` 非 `data-field`、旧负对照 selector → 已拆分并同步正负对照。
- 高 3-6：spec 旧口径残留、`setRuleField` 签名、RuleSelect 实现纲要（imports/close 早退/监听 capture 参数/enter handler/document 守卫）、VTU attached DOM 测试假设 → 已写入 spec §9 与 Task1/Task2。
- 低 7-9：源码闸纯函数负对照、option `::after`、精确测试行号、mp wrapper 结论 → 已纳入。

**状态**：Task 1（`8f5b4f8`）、Task 2（`7444c16`）完成；Task 3 全量验证与代码审查完成（见 spec §10 与 §10 验证记录）；代码审查 Minor 修复另提交。

