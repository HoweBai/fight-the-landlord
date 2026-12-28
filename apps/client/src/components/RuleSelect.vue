<script lang="ts">
/** 模块级：保证同一时间只展开一个 RuleSelect（含键盘打开/无 document 环境）。 */
let rsSeq = 0;
let activeClose: (() => void) | null = null;
</script>

<script setup lang="ts">
/**
 * 好友房规则下拉（哑组件）：闭合触发器 + 文档流内展开的选项列表。
 * 不用原生 <select>：uni-app/浏览器系统弹层不随舞台缩放、白底大字、会溢出面板。
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';

const props = withDefaults(
  defineProps<{
    modelValue: string;
    options: ReadonlyArray<{ value: string; label: string }>;
    field?: string;
    disabled?: boolean;
  }>(),
  { field: '', disabled: false },
);
const emit = defineEmits<{ (e: 'update:modelValue', v: string): void }>();

const uid = `rs-${++rsSeq}`;
const open = ref(false);
const currentLabel = computed(
  () => props.options.find((o) => o.value === props.modelValue)?.label ?? props.modelValue,
);

function onDocClick(e: Event): void {
  const target = e.target as Element | null;
  const host = target?.closest?.('[data-rs-id]');
  if (!host || host.getAttribute('data-rs-id') !== uid) close();
}
function onDocKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape') close();
}
function close(): void {
  if (!open.value) return;
  open.value = false;
  if (typeof document !== 'undefined') {
    document.removeEventListener('click', onDocClick, true);
    document.removeEventListener('keydown', onDocKeydown);
  }
  if (activeClose === close) activeClose = null;
}
function openMenu(): void {
  if (props.disabled || open.value) return;
  activeClose?.();
  open.value = true;
  if (typeof document !== 'undefined') {
    document.addEventListener('click', onDocClick, true);
    document.addEventListener('keydown', onDocKeydown);
  }
  activeClose = close;
}
function onTriggerClick(): void {
  if (props.disabled) return;
  if (open.value) close();
  else openMenu();
}
function pick(value: string): void {
  if (props.disabled) return;
  if (value !== props.modelValue) emit('update:modelValue', value);
  close();
}
watch(
  () => props.disabled,
  (d) => {
    if (d) close();
  },
);
onBeforeUnmount(close);
</script>

<template>
  <view
    class="rule-select"
    :class="{ 'rule-select--open': open, 'rule-select--disabled': disabled }"
    :data-rs-id="uid"
    :data-field="field || undefined"
    :data-value="modelValue"
    :aria-disabled="disabled ? 'true' : 'false'"
  >
    <button
      type="button"
      class="rule-select__trigger"
      role="combobox"
      aria-haspopup="listbox"
      :aria-expanded="open ? 'true' : 'false'"
      :disabled="disabled"
      @click="onTriggerClick"
      @keydown.enter.prevent="onTriggerClick"
      @keydown.space.prevent="onTriggerClick"
    >
      <view class="rule-select__value"><text>{{ currentLabel }}</text></view>
      <view class="rule-select__arrow" aria-hidden="true" />
    </button>
    <view v-if="open" class="rule-select__menu" role="listbox">
      <button
        v-for="opt in options"
        :key="opt.value"
        type="button"
        class="rule-select__option"
        :class="{ 'is-selected': opt.value === modelValue }"
        role="option"
        :aria-selected="opt.value === modelValue ? 'true' : 'false'"
        :data-option="opt.value"
        @click="pick(opt.value)"
      >
        <text>{{ opt.label }}</text>
      </button>
    </view>
  </view>
</template>

<style scoped lang="scss">
.rule-select {
  display: block;
  width: 100%;
  min-width: 0;
}
.rule-select__trigger {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: $ftl-space-3;
  width: 100%;
  min-width: 0;
  height: 44px;
  min-height: 0;
  margin: 0;
  padding: 0 $ftl-space-4;
  border: $ftl-hairline solid $ftl-color-border-control;
  border-radius: $ftl-radius-sm;
  background: $ftl-color-surface;
  color: $ftl-color-text;
  font-size: $ftl-font-sm;
  line-height: 1.2;
  text-align: left;
  &::after {
    border: none;
  }
}
.rule-select--disabled .rule-select__trigger {
  opacity: 0.45;
  cursor: not-allowed;
}
.rule-select__value {
  display: block;
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.rule-select__arrow {
  flex: 0 0 auto;
  width: 0;
  height: 0;
  border-left: 4px solid transparent;
  border-right: 4px solid transparent;
  border-top: 5px solid $ftl-color-text;
}
.rule-select--open .rule-select__arrow {
  border-top-color: transparent;
  border-bottom: 5px solid $ftl-color-text;
}
.rule-select__menu {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-top: $ftl-space-2;
  padding: $ftl-space-2;
  border: $ftl-hairline solid $ftl-color-border-control;
  border-radius: $ftl-radius-sm;
  background: $ftl-color-surface;
}
.rule-select__option {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  width: 100%;
  min-height: 40px;
  margin: 0;
  padding: $ftl-space-3 $ftl-space-4;
  border: none;
  border-radius: $ftl-radius-sm;
  background: transparent;
  color: $ftl-color-text;
  font-size: $ftl-font-sm;
  line-height: 1.25;
  text-align: left;
  white-space: normal;
  &::after {
    border: none;
  }
}
.rule-select__option.is-selected {
  background: $ftl-color-primary-soft;
  color: $ftl-color-primary;
  font-weight: 700;
}
</style>
