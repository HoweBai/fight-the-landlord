<script setup lang="ts">
/**
 * 麻将座位牌（哑组件，UI 修复片：四色主题 + 方位 + 无余额隐藏分数行）。
 * 外框尺寸/位置由布局 rect + --mj-hs 决定；右侧 38h padding 为角标安全区（信息区仍 66h 宽）。
 */
import { computed } from 'vue';
import { avatarCharOf, avatarToneOf } from '../../../game/avatar';

type SeatSide = 'top' | 'left' | 'right' | 'self';

const props = withDefaults(defineProps<{
  name: string;
  balance: number | null;
  isMe?: boolean;
  isOut?: boolean;
  activeLevel?: 'strong' | 'line' | 'weak' | null;
  winner?: boolean;
  side?: SeatSide | null;
  relation?: '上' | '对' | '下' | null;
  relationLabel?: string;
}>(), {
  isMe: false,
  isOut: false,
  activeLevel: null,
  winner: false,
  side: null,
  relation: null,
  relationLabel: '',
});

const scoreLabel = computed(() =>
  props.balance === null ? '' : props.balance.toLocaleString('en-US'),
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
  >
    <view class="mj-chip__avatar-box">
      <view
        class="mj-chip__avatar"
        :class="`ftl-avatar-tone-${avatarToneOf(name)}`"
      >
        <text class="mj-chip__avatar-char">{{ avatarCharOf(name) }}</text>
      </view>
    </view>
    <view class="mj-chip__info">
      <view class="mj-chip__nameline">
        <text
          v-if="relation"
          class="mj-chip__rel"
          :aria-label="relationLabel || undefined"
        >{{ relation }}</text>
        <text class="mj-chip__name">{{ name }}</text>
      </view>
      <text v-if="balance !== null" class="mj-chip__score">{{ scoreLabel }}</text>
    </view>
  </view>
</template>

<style scoped lang="scss">
.mj-chip {
  position: relative;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: calc(6px * var(--mj-u, 1) * var(--mj-hs, 1));
  width: 100%;
  height: 100%;
  min-width: 0;
  padding:
    calc(4px * var(--mj-u, 1) * var(--mj-hs, 1))
    calc(38px * var(--mj-u, 1) * var(--mj-hs, 1))
    calc(4px * var(--mj-u, 1) * var(--mj-hs, 1))
    calc(4px * var(--mj-u, 1) * var(--mj-hs, 1));
  overflow: hidden;
  background: rgba($ftl-color-mj-lacquer, 0.88);
  border: $ftl-hairline solid $ftl-color-mj-border;
  border-radius: calc(12px * var(--mj-u, 1) * var(--mj-hs, 1));
  color: $ftl-color-mj-cream;
}
.mj-chip__avatar-box {
  position: relative;
  flex: 0 0 auto;
  width: calc(38px * var(--mj-u, 1) * var(--mj-hs, 1));
  height: calc(38px * var(--mj-u, 1) * var(--mj-hs, 1));
  overflow: hidden;
  border-radius: calc(10px * var(--mj-u, 1) * var(--mj-hs, 1));
  background: rgba($ftl-color-mj-hub-core, 0.6);
  &::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: calc(10px * var(--mj-u, 1) * var(--mj-hs, 1));
    box-shadow: inset 0 0 0 $ftl-hairline rgba($ftl-color-mj-gold, 0.5);
    pointer-events: none;
  }
}
.mj-chip__avatar {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  border-radius: calc(10px * var(--mj-u, 1) * var(--mj-hs, 1));
  background: var(--ftl-avatar-bg, rgba($ftl-color-mj-hub-core, 0.6));
}
.mj-chip__avatar-char {
  color: $ftl-color-mj-cream;
  font-size: calc(18px * var(--mj-u, 1) * var(--mj-hs, 1));
  font-weight: 700;
  line-height: 1;
}
.mj-chip__info {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: 0;
  min-width: 0;
}
.mj-chip__nameline {
  display: flex;
  align-items: center;
  gap: calc(2px * var(--mj-u, 1) * var(--mj-hs, 1));
  width: 100%;
  min-width: 0;
  max-width: 100%;
}
.mj-chip__rel {
  flex: 0 0 auto;
  max-width: calc(16px * var(--mj-u, 1) * var(--mj-hs, 1));
  overflow: hidden;
  color: $ftl-color-mj-muted;
  font-size: calc(14px * var(--mj-u, 1) * var(--mj-hs, 1));
  font-weight: 700;
  line-height: 1.15;
  white-space: nowrap;
}
.mj-chip__name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  max-width: 100%;
  font-size: calc(15px * var(--mj-u, 1) * var(--mj-hs, 1));
  font-weight: 600;
  line-height: 1.15;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mj-chip__score {
  flex: 0 0 auto;
  color: $ftl-color-mj-sheen;
  font-size: calc(12px * var(--mj-u, 1) * var(--mj-hs, 1));
  font-variant-numeric: tabular-nums;
  line-height: 1.15;
  white-space: nowrap;
}

/* 主题色（写在 active/winner/me 之前：行动/赢家边框优先，头像环保留主题色） */
.mj-chip--side-self {
  border-color: rgba($ftl-color-mj-seat-self, 0.55);
  .mj-chip__avatar-box::after {
    box-shadow: inset 0 0 0 $ftl-hairline rgba($ftl-color-mj-seat-self, 0.85);
  }
  .mj-chip__rel { color: $ftl-color-mj-seat-self; }
}
.mj-chip--side-right {
  border-color: rgba($ftl-color-mj-seat-right, 0.55);
  .mj-chip__avatar-box::after {
    box-shadow: inset 0 0 0 $ftl-hairline rgba($ftl-color-mj-seat-right, 0.85);
  }
  .mj-chip__rel { color: $ftl-color-mj-seat-right; }
}
.mj-chip--side-top {
  border-color: rgba($ftl-color-mj-seat-top, 0.55);
  .mj-chip__avatar-box::after {
    box-shadow: inset 0 0 0 $ftl-hairline rgba($ftl-color-mj-seat-top, 0.85);
  }
  .mj-chip__rel { color: $ftl-color-mj-seat-top; }
}
.mj-chip--side-left {
  border-color: rgba($ftl-color-mj-seat-left, 0.55);
  .mj-chip__avatar-box::after {
    box-shadow: inset 0 0 0 $ftl-hairline rgba($ftl-color-mj-seat-left, 0.85);
  }
  .mj-chip__rel { color: $ftl-color-mj-seat-left; }
}
.mj-chip--me {
  background: rgba($ftl-color-mj-seat-self, 0.14);
  border-color: rgba($ftl-color-mj-seat-self, 0.75);
}
.mj-chip--out {
  opacity: 0.6;
}
.mj-chip--active-strong {
  border-color: $ftl-color-mj-highlight;
  box-shadow:
    0 0 0 $ftl-hairline $ftl-color-mj-highlight,
    0 0 16px rgba($ftl-color-mj-highlight, 0.85);
}
.mj-chip--winner {
  border-color: $ftl-color-mj-gold;
  box-shadow: inset 0 0 0 $ftl-hairline rgba($ftl-color-mj-gold, 0.45);
}
.mj-chip--active-line {
  border-color: $ftl-color-mj-gold;
}
</style>
