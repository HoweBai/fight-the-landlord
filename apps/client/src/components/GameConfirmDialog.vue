<script setup lang="ts">
/** 新中式确认弹层（D20）：遮罩裸 click + 面板 @click.stop；哑组件，回调上抛。 */
withDefaults(
  defineProps<{
    title: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    danger?: boolean;
  }>(),
  { confirmText: '确定', cancelText: '取消', danger: false },
);
const emit = defineEmits<{ (e: 'confirm'): void; (e: 'cancel'): void }>();
</script>

<template>
  <view class="confirm" @click="emit('cancel')">
    <view class="confirm__panel" @click.stop>
      <text class="confirm__title">{{ title }}</text>
      <text class="confirm__msg">{{ message }}</text>
      <view class="confirm__actions">
        <button type="button" class="confirm__btn" @click="emit('cancel')">{{ cancelText }}</button>
        <button
          type="button"
          class="confirm__btn confirm__btn--primary"
          :class="{ 'confirm__btn--danger': danger }"
          @click="emit('confirm')"
        >
          {{ confirmText }}
        </button>
      </view>
    </view>
  </view>
</template>

<style scoped lang="scss">
.confirm {
  position: absolute;
  inset: 0;
  z-index: 30;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba($ftl-gf-ink, 0.58);
}
.confirm__panel {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: $ftl-space-6;
  width: 560px;
  padding: $ftl-space-8;
  border: $ftl-hairline solid $ftl-gf-outline;
  border-radius: $ftl-radius-lg;
  background: $ftl-gf-paper;
  box-shadow: $ftl-gf-shadow-card;
  color: $ftl-gf-ink;
}
.confirm__title { font-size: $ftl-font-lg; font-weight: 700; }
.confirm__msg { font-size: $ftl-font-sm; line-height: 1.5; color: $ftl-gf-ink-soft; }
.confirm__actions { display: flex; gap: $ftl-space-6; }
.confirm__btn {
  box-sizing: border-box;
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  height: $ftl-control-h-sm;
  min-height: $ftl-control-h-sm;
  margin: 0;
  padding: 0 $ftl-space-4;
  border: $ftl-hairline solid $ftl-gf-outline;
  border-radius: $ftl-radius-md;
  background: $ftl-gf-paper-deep;
  color: $ftl-gf-ink;
  font-size: $ftl-font-md;
  font-weight: 700;
  line-height: 1;
  text-align: center;
  &::after {
    border: none;
  }
}
.confirm__btn--primary { border-color: $ftl-gf-gold-light; background: $ftl-gf-jade; color: $ftl-gf-ivory; }
.confirm__btn--danger { border-color: $ftl-gf-vermilion-deep; background: $ftl-gf-vermilion; }
</style>
