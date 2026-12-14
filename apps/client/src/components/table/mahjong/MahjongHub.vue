<script setup lang="ts">
/**
 * 血战盘（哑组件，v21）：倒计时胶囊 + 牌墙数字/标签 + 状态行 + 单指针（仅 play）。
 * 视觉恒为紧凑档（160×160 设计 px，由 Board hubStyle scale(u) 定位）；
 * 内部尺寸为固定设计 px（不再乘 --mj-u，避免二次缩放）。
 * 只渲染 props，不判规则、不取数、不造计时器；保留胡牌金光覆盖层。
 */
import { computed } from 'vue';
import type { MahjongPhase } from '@fight-the-landlord/protocol';

type PointerDir = 'top' | 'left' | 'right' | 'self';

const props = withDefaults(
  defineProps<{
    wallCount: number;
    seconds: number;
    phase: MahjongPhase;
    statusText?: string;
    endedText?: string;
    flashKey?: number;
    pointerDir?: PointerDir | null;
  }>(),
  {
    statusText: '',
    endedText: '',
    flashKey: 0,
    pointerDir: null,
  },
);

const emit = defineEmits<{
  (e: 'flash-done'): void;
}>();

const statusShown = computed(() => {
  const chars = Array.from(props.endedText || props.statusText || '');
  return chars.length > 6 ? `${chars.slice(0, 6).join('')}…` : chars.join('');
});

const wallShown = computed(() => Math.max(0, Math.floor(Number(props.wallCount) || 0)));
const secondsShown = computed(() => Math.max(0, Math.floor(Number(props.seconds) || 0)));
const urgent = computed(() => secondsShown.value > 0 && secondsShown.value <= 5);
const pulse = computed(() => urgent.value && props.phase === 'play');

/** 金光播完才清键。scoped 构建会把 @keyframes 重命名（`ftl-mj-hub-flash-<hash>`）⇒ 只判前缀。 */
function onFlashEnd(e: AnimationEvent): void {
  const name = (e as Partial<AnimationEvent> | undefined)?.animationName ?? '';
  if (name.startsWith('ftl-mj-hub-flash')) emit('flash-done');
}
</script>

<template>
  <view class="mj-hub">
    <view class="mj-hub__stack">
      <text
        class="mj-hub__timer"
        :class="{ 'mj-hub__timer--urgent': urgent, 'anim-mj-urgent': pulse }"
      >{{ secondsShown }}s</text>
      <text class="mj-hub__wall">{{ wallShown }}</text>
      <text class="mj-hub__wall-label">牌墙余牌</text>
      <text v-if="statusShown" class="mj-hub__status">{{ statusShown }}</text>
    </view>
    <view
      v-if="pointerDir"
      class="mj-hub__pointer"
      :class="`mj-hub__pointer--${pointerDir}`"
    />
    <view
      v-if="flashKey > 0"
      :key="flashKey"
      class="mj-hub__flash anim-mj-hub-flash"
      @animationend="onFlashEnd"
    />
  </view>
</template>

<style scoped lang="scss">
// `anim-mj-urgent` / `anim-mj-hub-flash` 的类与 keyframes 都在 animations.scss（scoped 会重命名 @keyframes ⇒ 必须导入）。
@import '../../../styles/animations.scss';

.mj-hub {
  position: relative;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  border: 6px solid $ftl-color-mj-gold;
  border-radius: 50%;
  background: radial-gradient(circle at 50% 42%, $ftl-color-mj-hub-core 0%, $ftl-color-mj-lacquer 70%);
  box-shadow: 0 0 0 $ftl-hairline $ftl-color-mj-border, 0 0 28px rgba($ftl-color-mj-gold, .25), inset 0 0 24px rgba(0, 0, 0, .6);
  color: $ftl-color-mj-cream;
  text-align: center;
}
.mj-hub__stack {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-width: 0;
  max-width: 100%;
}
.mj-hub__timer {
  padding: 2px 8px;
  border: $ftl-hairline solid rgba($ftl-color-mj-gold, .7);
  border-radius: 10px;
  background: rgba($ftl-color-mj-lacquer, .75);
  color: $ftl-color-mj-sheen;
  font-size: 13px;
  font-weight: 700;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.mj-hub__timer--urgent {
  border-color: $ftl-color-mj-urgent;
  color: $ftl-color-mj-urgent;
}
.mj-hub__wall {
  margin-top: 2px;
  color: $ftl-color-mj-sheen;
  font-size: 34px;
  font-weight: 800;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}
.mj-hub__wall-label {
  margin-top: 2px;
  color: $ftl-color-mj-muted;
  font-size: 11px;
  line-height: 1.1;
}
.mj-hub__status {
  margin-top: 6px;
  max-width: 100%;
  overflow: hidden;
  color: $ftl-color-mj-status;
  font-size: 14px;
  font-weight: 700;
  line-height: 1.1;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mj-hub__pointer {
  position: absolute;
  width: 0;
  height: 0;
  border-left: 7px solid transparent;
  border-right: 7px solid transparent;
  pointer-events: none;
  filter: drop-shadow(0 0 4px rgba($ftl-color-mj-highlight, .8));
}
.mj-hub__pointer--top {
  top: -14px;
  left: 50%;
  transform: translateX(-50%);
  border-bottom: 10px solid $ftl-color-mj-highlight;
}
.mj-hub__pointer--self {
  bottom: -14px;
  left: 50%;
  transform: translateX(-50%);
  border-top: 10px solid $ftl-color-mj-highlight;
}
.mj-hub__pointer--left {
  left: -14px;
  top: 50%;
  transform: translateY(-50%);
  border-top: 7px solid transparent;
  border-bottom: 7px solid transparent;
  border-left: 0;
  border-right: 10px solid $ftl-color-mj-highlight;
}
.mj-hub__pointer--right {
  right: -14px;
  top: 50%;
  transform: translateY(-50%);
  border-top: 7px solid transparent;
  border-bottom: 7px solid transparent;
  border-right: 0;
  border-left: 10px solid $ftl-color-mj-highlight;
}
.mj-hub__flash {
  position: absolute;
  inset: 0;
  pointer-events: none;
  border-radius: 50%;
  background: radial-gradient(circle at 50% 50%, rgba($ftl-color-mj-gold, .35) 0%, rgba($ftl-color-mj-gold, 0) 70%);
}
</style>
