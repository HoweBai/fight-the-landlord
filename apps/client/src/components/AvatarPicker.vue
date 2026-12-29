<script setup lang="ts">
/**
 * 头像选择弹层（2026-12-29）：64 张系统预置头像宫格。
 *
 * 复用方：登录/注册页（只改本地选中值）与大厅「我的」→ 更换头像（调 `auth.changeAvatar`）。
 * 哑组件：不取数、不调接口；`select` / `close` 由父层决定。
 * 形态照 `.lobby__menu`：全屏遮罩 + 居中可滚动面板；遮罩裸 click 关闭 + 面板 `@click.stop`。
 */
import { AVATAR_PRESETS, avatarPresetSrc } from '../game/avatar-presets';

const props = withDefaults(
  defineProps<{
    open: boolean;
    current?: string;
    busy?: boolean;
    note?: string;
    title?: string;
  }>(),
  {
    current: '',
    busy: false,
    note: '',
    title: '选择头像',
  },
);

const emit = defineEmits<{
  (e: 'select', id: string): void;
  (e: 'close'): void;
}>();

function onScrim(): void {
  if (!props.busy) emit('close');
}
function onClose(): void {
  if (!props.busy) emit('close');
}
function onSelect(id: string): void {
  if (!props.busy) emit('select', id);
}
</script>

<template>
  <view v-if="open" class="avatar-picker" @click="onScrim">
    <view class="avatar-picker__panel" @click.stop>
      <view class="avatar-picker__head">
        <text class="avatar-picker__title">{{ title }}</text>
        <button
          type="button"
          class="btn btn--small avatar-picker__close"
          :disabled="busy"
          @click="onClose"
        >
          关闭
        </button>
      </view>
      <text v-if="note" class="avatar-picker__note">{{ note }}</text>
      <view class="avatar-picker__grid">
        <button
          v-for="(id, idx) in AVATAR_PRESETS"
          :key="id"
          type="button"
          class="avatar-picker__item"
          :class="{ 'avatar-picker__item--active': id === current }"
          :aria-label="`头像 ${idx + 1}`"
          :aria-pressed="id === current ? 'true' : 'false'"
          :disabled="busy"
          @click="onSelect(id)"
        >
          <image class="avatar-picker__img" :src="avatarPresetSrc(id)" mode="aspectFill" />
        </button>
      </view>
    </view>
  </view>
</template>

<style scoped lang="scss">
.avatar-picker {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 10;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba($ftl-color-night-deep, 0.62);
}
.avatar-picker__panel {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: $ftl-space-4;
  width: 640px;
  max-width: 100%;
  max-height: 100%;
  padding: $ftl-space-6;
  overflow-y: auto;
  border: $ftl-hairline solid $ftl-color-night-deep;
  border-radius: $ftl-radius-lg;
  background: rgba($ftl-color-night, 0.9);
}
.avatar-picker__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: $ftl-space-5;
}
.avatar-picker__title {
  color: $ftl-gf-ivory;
  font-size: $ftl-font-lg;
  font-weight: 700;
}
.avatar-picker__close {
  @include ftl-btn;

  margin: 0;
}
.avatar-picker__note {
  color: $ftl-gf-vermilion;
  font-size: $ftl-font-sm;
  font-weight: 700;
}
.avatar-picker__grid {
  display: grid;
  grid-template-columns: repeat(8, 1fr);
  gap: $ftl-space-3;
}
.avatar-picker__item {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  aspect-ratio: 1;
  margin: 0;
  padding: 0;
  overflow: hidden;
  border: $ftl-hairline solid $ftl-gf-outline;
  border-radius: $ftl-radius-md;
  background: $ftl-gf-paper;
  line-height: 1;
}
.avatar-picker__item--active {
  border-color: $ftl-gf-gold;
  box-shadow: 0 0 0 $ftl-hairline $ftl-gf-gold;
}
.avatar-picker__img {
  width: 100%;
  height: 100%;
}
</style>
