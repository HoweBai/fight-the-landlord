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
.rule-check--disabled {
  cursor: not-allowed;
  opacity: 0.45;
}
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
.rule-check__label {
  min-width: 0;
}
.rule-check:focus-visible {
  border-radius: $ftl-radius-sm;
  outline: $ftl-hairline solid $ftl-color-gold-light;
  outline-offset: 2px;
}
</style>
