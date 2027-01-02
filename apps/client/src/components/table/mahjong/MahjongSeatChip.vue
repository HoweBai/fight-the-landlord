<script setup lang="ts">
/**
 * 麻将座位卡（哑组件，微乐风：方形圆角头像 64×64 + 下方金币条 64×26）。
 * 牌桌常驻只显示头像 + 金币（`balance === null` 时金币条不渲染）；昵称不再上牌桌，只进 aria-label / 信息卡。
 * 外框 64×90 由布局 rect + --mj-hs 决定；根是可点击控件（role=button，点击 / Enter / Space emit('click')）。
 */
import { computed, ref, watch } from 'vue';
import { avatarCharOf, avatarToneOf } from '../../../game/avatar';
import { avatarPresetSrc } from '../../../game/avatar-presets';
import { formatCompactAmount } from '../../../game/amount-format';

type SeatSide = 'top' | 'left' | 'right' | 'self';

const props = withDefaults(defineProps<{
  name: string;
  balance: number | null;
  isMe?: boolean;
  isOut?: boolean;
  activeLevel?: 'strong' | 'line' | 'weak' | null;
  winner?: boolean;
  side?: SeatSide | null;
  relationLabel?: string;
  /** 玩家预设头像 ID（2026-12-29）：空/非法回落首字+tone。 */
  avatar?: string;
  /** 根节点无障碍名称（缺省回落昵称）。 */
  ariaLabel?: string;
}>(), {
  isMe: false,
  isOut: false,
  activeLevel: null,
  winner: false,
  side: null,
  relationLabel: '',
  avatar: '',
  ariaLabel: '',
});

const emit = defineEmits<{ (e: 'click'): void }>();

const avatarSrc = computed(() => avatarPresetSrc(props.avatar));
const imgFailed = ref(false);
watch(
  () => props.avatar,
  () => {
    imgFailed.value = false;
  },
);

const coinText = computed(() =>
  props.balance === null ? '' : formatCompactAmount(props.balance),
);
const sideClass = computed(() => (props.side ? `mj-chip--side-${props.side}` : null));
</script>

<template>
  <view
    class="mj-chip"
    :class="[
      {
        'mj-chip--me': isMe,
        'mj-chip--out': isOut,
        'mj-chip--active-strong': activeLevel === 'strong',
        'mj-chip--active-line': activeLevel === 'line' || activeLevel === 'weak',
        'mj-chip--winner': winner,
      },
      sideClass,
    ]"
    role="button"
    tabindex="0"
    :aria-label="ariaLabel || name"
    @click.stop="emit('click')"
    @keydown.enter.prevent.stop="emit('click')"
    @keydown.space.prevent.stop="emit('click')"
  >
    <view class="mj-chip__avatar-box">
      <view
        class="mj-chip__avatar"
        :class="`ftl-avatar-tone-${avatarToneOf(name)}`"
      >
        <text class="mj-chip__avatar-char">{{ avatarCharOf(name) }}</text>
        <image
          v-if="avatarSrc && !imgFailed"
          class="mj-chip__avatar-img"
          :src="avatarSrc"
          mode="aspectFill"
          @error="imgFailed = true"
        />
      </view>
    </view>
    <view v-if="balance !== null" class="mj-chip__coin">
      <view class="mj-chip__coin-dot" aria-hidden="true" />
      <text class="mj-chip__coin-value">{{ coinText }}</text>
    </view>
  </view>
</template>

<style scoped lang="scss">
.mj-chip {
  position: relative;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  width: 100%;
  height: 100%;
  min-width: 0;
  padding: 0;
  overflow: visible;
  background: transparent;
  border: 0;
  color: $ftl-color-mj-cream;
}
.mj-chip__avatar-box {
  position: relative;
  flex: 0 0 auto;
  box-sizing: border-box;
  width: calc(64px * var(--mj-u, 1) * var(--mj-hs, 1));
  height: calc(64px * var(--mj-u, 1) * var(--mj-hs, 1));
  overflow: hidden;
  background: rgba($ftl-color-mj-hub-core, 0.6);
  border: $ftl-hairline solid rgba($ftl-color-mj-border, 0.9);
  border-radius: calc(8px * var(--mj-u, 1) * var(--mj-hs, 1));
}
.mj-chip__avatar-box::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: calc(8px * var(--mj-u, 1) * var(--mj-hs, 1));
  box-shadow: inset 0 0 0 $ftl-hairline rgba($ftl-color-mj-gold, 0.5);
  pointer-events: none;
}
.mj-chip__avatar {
  position: relative;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  overflow: hidden;
  border-radius: calc(6px * var(--mj-u, 1) * var(--mj-hs, 1));
  background: var(--ftl-avatar-bg, rgba($ftl-color-mj-hub-core, 0.6));
}
.mj-chip__avatar-img {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
}
.mj-chip__avatar-char {
  color: $ftl-color-mj-cream;
  font-size: calc(24px * var(--mj-u, 1) * var(--mj-hs, 1));
  font-weight: 700;
  line-height: 1;
}
.mj-chip__coin {
  box-sizing: border-box;
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  gap: calc(3px * var(--mj-u, 1) * var(--mj-hs, 1));
  width: calc(64px * var(--mj-u, 1) * var(--mj-hs, 1));
  height: calc(26px * var(--mj-u, 1) * var(--mj-hs, 1));
  padding: 0 calc(3px * var(--mj-u, 1) * var(--mj-hs, 1));
  overflow: hidden;
  background: rgba($ftl-color-mj-lacquer, 0.86);
  border: $ftl-hairline solid rgba($ftl-color-mj-border, 0.8);
  border-radius: calc(8px * var(--mj-u, 1) * var(--mj-hs, 1));
}
.mj-chip__coin-dot {
  flex: 0 0 auto;
  width: calc(11px * var(--mj-u, 1) * var(--mj-hs, 1));
  height: calc(11px * var(--mj-u, 1) * var(--mj-hs, 1));
  border-radius: 50%;
  background: linear-gradient(
    145deg,
    $ftl-color-mj-gold-light,
    $ftl-color-mj-gold 55%,
    $ftl-color-gold-deep
  );
  box-shadow: inset 0 0 calc(3px * var(--mj-u, 1) * var(--mj-hs, 1)) rgba($ftl-color-mj-cream, 0.45);
}
.mj-chip__coin-value {
  flex: 0 1 auto;
  min-width: 0;
  color: $ftl-color-mj-gold-light;
  font-size: calc(13px * var(--mj-u, 1) * var(--mj-hs, 1));
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  line-height: 1.1;
  white-space: nowrap;
}

/* 主题色（写在 active/winner/me 之前：行动/赢家边框优先，头像环保留主题色） */
.mj-chip--side-self .mj-chip__avatar-box {
  border-color: rgba($ftl-color-mj-seat-self, 0.55);
}
.mj-chip--side-self .mj-chip__avatar-box::after {
  box-shadow: inset 0 0 0 $ftl-hairline rgba($ftl-color-mj-seat-self, 0.85);
}
.mj-chip--side-right .mj-chip__avatar-box {
  border-color: rgba($ftl-color-mj-seat-right, 0.55);
}
.mj-chip--side-right .mj-chip__avatar-box::after {
  box-shadow: inset 0 0 0 $ftl-hairline rgba($ftl-color-mj-seat-right, 0.85);
}
.mj-chip--side-top .mj-chip__avatar-box {
  border-color: rgba($ftl-color-mj-seat-top, 0.55);
}
.mj-chip--side-top .mj-chip__avatar-box::after {
  box-shadow: inset 0 0 0 $ftl-hairline rgba($ftl-color-mj-seat-top, 0.85);
}
.mj-chip--side-left .mj-chip__avatar-box {
  border-color: rgba($ftl-color-mj-seat-left, 0.55);
}
.mj-chip--side-left .mj-chip__avatar-box::after {
  box-shadow: inset 0 0 0 $ftl-hairline rgba($ftl-color-mj-seat-left, 0.85);
}
.mj-chip--me .mj-chip__avatar-box {
  background: rgba($ftl-color-mj-seat-self, 0.14);
  border-color: rgba($ftl-color-mj-seat-self, 0.75);
}
.mj-chip--out {
  opacity: 0.6;
}
.mj-chip--active-strong .mj-chip__avatar-box {
  border-color: $ftl-color-mj-highlight;
  box-shadow:
    0 0 0 $ftl-hairline $ftl-color-mj-highlight,
    0 0 calc(16px * var(--mj-u, 1) * var(--mj-hs, 1)) rgba($ftl-color-mj-highlight, 0.85);
}
.mj-chip--winner .mj-chip__avatar-box {
  border-color: $ftl-color-mj-gold;
  box-shadow: inset 0 0 0 $ftl-hairline rgba($ftl-color-mj-gold, 0.45);
}
.mj-chip--active-line .mj-chip__avatar-box {
  border-color: $ftl-color-mj-gold;
}
</style>
