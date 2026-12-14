<script setup lang="ts">
/**
 * 麻将座位牌（哑组件，v21）：统一 124×48 胶囊（布局 rect 决定实际尺寸）。
 * 牌内只有头像 38 + 昵称 15/600 单行省略号 + 分数 12（完整千分位，不截断）；
 * 缺牌/状态浮标由 Board 用 layout.cornerBadges 独立渲染。
 * 保留语义样式类：activeLevel(strong/line) / winner / isOut / isMe。
 */
import { computed } from 'vue';

const props = withDefaults(defineProps<{
  name: string;
  balance: number | null;
  isMe?: boolean;
  isOut?: boolean;
  activeLevel?: 'strong' | 'line' | 'weak' | null;
  winner?: boolean;
}>(), {
  isMe: false,
  isOut: false,
  activeLevel: null,
  winner: false,
});

const scoreLabel = computed(() =>
  props.balance === null ? '—' : props.balance.toLocaleString('en-US'),
);
</script>

<template>
  <view
    class="mj-chip"
    :class="{
      'mj-chip--me': isMe,
      'mj-chip--out': isOut,
      'mj-chip--active-strong': activeLevel === 'strong',
      'mj-chip--active-line': activeLevel === 'line' || activeLevel === 'weak',
      'mj-chip--winner': winner,
    }"
  >
    <view class="mj-chip__avatar-box">
      <image class="mj-chip__avatar" src="/static/ui/default.png" mode="aspectFit" />
    </view>
    <view class="mj-chip__info">
      <text class="mj-chip__name">{{ name }}</text>
      <text class="mj-chip__score">{{ scoreLabel }}</text>
    </view>
  </view>
</template>

<style scoped lang="scss">
.mj-chip {
  position: relative;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: calc(6px * var(--mj-u, 1));
  width: 100%;
  height: 100%;
  min-width: 0;
  padding: calc(4px * var(--mj-u, 1)) calc(6px * var(--mj-u, 1)) calc(4px * var(--mj-u, 1)) calc(4px * var(--mj-u, 1));
  overflow: hidden;
  background: rgba($ftl-color-mj-lacquer, 0.88);
  border: $ftl-hairline solid $ftl-color-mj-border;
  border-radius: calc(12px * var(--mj-u, 1));
  color: $ftl-color-mj-cream;
}
.mj-chip__avatar-box {
  position: relative;
  flex: 0 0 auto;
  width: calc(38px * var(--mj-u, 1));
  height: calc(38px * var(--mj-u, 1));
  overflow: hidden;
  border-radius: calc(10px * var(--mj-u, 1));
  background: rgba($ftl-color-mj-hub-core, 0.6);
  &::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: calc(10px * var(--mj-u, 1));
    box-shadow: inset 0 0 0 $ftl-hairline rgba($ftl-color-mj-gold, 0.5);
    pointer-events: none;
  }
}
.mj-chip__avatar {
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  border-radius: calc(10px * var(--mj-u, 1));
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
.mj-chip__name {
  overflow: hidden;
  max-width: 100%;
  font-size: calc(15px * var(--mj-u, 1));
  font-weight: 600;
  line-height: 1.15;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mj-chip__score {
  flex: 0 0 auto;
  color: $ftl-color-mj-sheen;
  font-size: calc(12px * var(--mj-u, 1));
  font-variant-numeric: tabular-nums;
  line-height: 1.15;
  white-space: nowrap;
}
.mj-chip--out {
  opacity: 0.6;
}
.mj-chip--active-strong {
  border-color: $ftl-color-mj-gold;
  box-shadow: 0 0 12px rgba($ftl-color-mj-gold, 0.55);
}
.mj-chip--winner {
  border-color: $ftl-color-mj-gold;
  box-shadow: 0 0 12px rgba($ftl-color-mj-gold, 0.55);
}
.mj-chip--active-line {
  border-color: $ftl-color-mj-gold;
}
</style>
