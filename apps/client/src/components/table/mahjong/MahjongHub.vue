<script setup lang="ts">
/**
 * 血战盘（哑组件，v21）：倒计时胶囊 + 状态行 + 牌墙数字/标签 + 单指针（仅 play）。
 * 160×160 设计圆盘由 Board hubStyle 以 layout.u 外置缩放；
 * 内部 HUD 尺寸只乘 --mj-hs-hub（由 Board 根下发，cap 1.15），避免二次缩放。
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
      <text v-if="statusShown" class="mj-hub__status">{{ statusShown }}</text>
      <text class="mj-hub__wall">{{ wallShown }}</text>
      <text class="mj-hub__wall-label">牌墙余牌</text>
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
  box-sizing: border-box;
  padding: calc(2px * var(--mj-hs-hub, 1)) calc(8px * var(--mj-hs-hub, 1));
  border: $ftl-hairline solid rgba($ftl-color-mj-gold, .7);
  border-radius: calc(10px * var(--mj-hs-hub, 1));
  background: rgba($ftl-color-mj-lacquer, .75);
  color: $ftl-color-mj-sheen;
  font-size: calc(13px * var(--mj-hs-hub, 1));
  font-weight: 700;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.mj-hub__timer--urgent {
  border-color: $ftl-color-mj-urgent;
  color: $ftl-color-mj-urgent;
}
.mj-hub__status {
  box-sizing: border-box;
  margin-top: calc(6px * var(--mj-hs-hub, 1));
  max-width: 100%;
  overflow: hidden;
  padding: 0 calc(4px * var(--mj-hs-hub, 1));
  border: $ftl-hairline solid rgba($ftl-color-mj-gold, .55);
  border-radius: calc(10px * var(--mj-hs-hub, 1));
  background: rgba($ftl-color-mj-lacquer, .55);
  color: $ftl-color-mj-sheen;
  font-size: calc(15px * var(--mj-hs-hub, 1));
  font-weight: 700;
  line-height: 1.1;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mj-hub__wall {
  margin-top: calc(2px * var(--mj-hs-hub, 1));
  color: $ftl-color-mj-sheen;
  font-size: calc(30px * var(--mj-hs-hub, 1));
  font-weight: 800;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}
.mj-hub__wall-label {
  margin-top: calc(2px * var(--mj-hs-hub, 1));
  color: $ftl-color-mj-muted;
  font-size: calc(11px * var(--mj-hs-hub, 1));
  line-height: 1.1;
}
.mj-hub__pointer {
  position: absolute;
  width: 0;
  height: 0;
  pointer-events: none;
  filter: drop-shadow(0 0 calc(4px * var(--mj-hs-hub, 1)) rgba($ftl-color-mj-highlight, .8));
}
.mj-hub__pointer--top {
  top: calc(2px * var(--mj-hs-hub, 1));
  left: 50%;
  transform: translateX(-50%);
  border-left: calc(7px * var(--mj-hs-hub, 1)) solid transparent;
  border-right: calc(7px * var(--mj-hs-hub, 1)) solid transparent;
  border-bottom: calc(10px * var(--mj-hs-hub, 1)) solid $ftl-color-mj-highlight;
}
.mj-hub__pointer--self {
  bottom: calc(2px * var(--mj-hs-hub, 1));
  left: 50%;
  transform: translateX(-50%);
  border-left: calc(7px * var(--mj-hs-hub, 1)) solid transparent;
  border-right: calc(7px * var(--mj-hs-hub, 1)) solid transparent;
  border-top: calc(10px * var(--mj-hs-hub, 1)) solid $ftl-color-mj-highlight;
}
.mj-hub__pointer--left {
  left: calc(2px * var(--mj-hs-hub, 1));
  top: 50%;
  transform: translateY(-50%);
  border-top: calc(7px * var(--mj-hs-hub, 1)) solid transparent;
  border-bottom: calc(7px * var(--mj-hs-hub, 1)) solid transparent;
  border-right: calc(10px * var(--mj-hs-hub, 1)) solid $ftl-color-mj-highlight;
}
.mj-hub__pointer--right {
  right: calc(2px * var(--mj-hs-hub, 1));
  top: 50%;
  transform: translateY(-50%);
  border-top: calc(7px * var(--mj-hs-hub, 1)) solid transparent;
  border-bottom: calc(7px * var(--mj-hs-hub, 1)) solid transparent;
  border-left: calc(10px * var(--mj-hs-hub, 1)) solid $ftl-color-mj-highlight;
}
.mj-hub__flash {
  position: absolute;
  inset: 0;
  pointer-events: none;
  border-radius: 50%;
  background: radial-gradient(circle at 50% 50%, rgba($ftl-color-mj-gold, .35) 0%, rgba($ftl-color-mj-gold, 0) 70%);
}
</style>
