<script setup lang="ts">
/**
 * 单座牌河（哑组件，v21）：固定弃牌网格 + `+N` 徽标 + claimed 来源描边 + 弃牌点击。
 * 副露由 Board 兄弟层渲染、亮牌在各自手牌位渲染；牌河永远只画弃牌。
 * 只渲染 props；是否响应点击由父组件决定（这里只 emit）。
 * `badgeRect` 为河内局部坐标（Board 已减去河 rect 的 left/top）。
 */
import { computed } from 'vue';
import { tileType, type Tile } from '@fight-the-landlord/protocol';
import type { Rect } from '../../../game/mahjong-layout-v21';
import MahjongTile from './MahjongTile.vue';

type Direction = 'my' | 'top' | 'left' | 'right';

const props = withDefaults(
  defineProps<{
    discards: Tile[];
    direction: Direction;
    tileW: number;
    tileH: number;
    gap: number;
    cols: number;
    rows: number;
    interactive?: boolean;
    windowStart?: number;
    windowCount?: number;
    latestIndex?: number | null;
    badgeCount?: number;
    badgeRect?: Rect | null;
    filterTileType?: number | null;
    claimSourceIndex?: number | null;
  }>(),
  {
    interactive: false,
    windowStart: 0,
    windowCount: undefined,
    latestIndex: undefined,
    badgeCount: 0,
    badgeRect: null,
    filterTileType: null,
    claimSourceIndex: null,
  },
);

const emit = defineEmits<{
  (e: 'discard-click', payload: { tile: Tile; index: number }): void;
}>();

const windowStart = computed(() => Math.max(0, props.windowStart));
const windowCount = computed(() => Math.max(0, props.windowCount ?? props.discards.length));
const windowDiscards = computed(() =>
  props.discards.slice(windowStart.value, windowStart.value + windowCount.value),
);
const latestIndex = computed(() =>
  props.latestIndex === undefined ? windowCount.value - 1 : props.latestIndex,
);

const gridStyle = computed<Record<string, string>>(() => ({
  display: 'grid',
  gridTemplateColumns: `repeat(${props.cols}, ${props.tileW}px)`,
  gridAutoRows: `${props.tileH}px`,
  gap: `${props.gap}px`,
}));

const badgeStyle = computed<Record<string, string> | undefined>(() =>
  props.badgeRect
    ? {
        left: `${props.badgeRect.left + props.badgeRect.width / 2}px`,
        top: `${props.badgeRect.top + props.badgeRect.height / 2}px`,
        transform: 'translate(-50%, -50%)',
      }
    : undefined,
);

function isLatest(i: number): boolean {
  const latest = latestIndex.value;
  return latest !== null && latest >= 0 && i === latest;
}

const latestFilterStyle = { filter: 'drop-shadow(0 0 6px rgba(255, 216, 115, 0.8))' };

function isFiltered(i: number, t: Tile): boolean {
  if (props.claimSourceIndex != null) return i === props.claimSourceIndex;
  return props.filterTileType !== null && tileType(t) === props.filterTileType;
}

function onDiscardClick(t: Tile, index: number): void {
  if (!props.interactive) return;
  if (props.claimSourceIndex != null && index !== props.claimSourceIndex) return;
  emit('discard-click', { tile: t, index });
}
</script>

<template>
  <view class="mj-river" :class="`mj-river--${direction}`">
    <view class="mj-river__grid" :style="gridStyle">
      <MahjongTile
        v-for="(t, i) in windowDiscards"
        :key="`discard-${windowStart + i}`"
        :tile="t"
        :direction="direction"
        :w="tileW"
        :h="tileH"
        :class="{
          'mj-river__tile--latest': isLatest(i),
          'anim-discard-land': isLatest(i),
          'mj-river__tile--filtered': isFiltered(i, t),
          'mj-river__tile--clickable': interactive,
        }"
        :style="isLatest(i) ? latestFilterStyle : undefined"
        @click="onDiscardClick(t, i)"
      />
    </view>
    <text
      v-if="badgeCount > 0 && badgeRect"
      class="mj-river__badge"
      :style="badgeStyle"
    >+{{ badgeCount }}</text>
  </view>
</template>

<style scoped lang="scss">
// Task 10：最新弃牌落桌动画。scoped CSS 按组件重命名 @keyframes ⇒ 必须导入动画类文件
//（不能 @use，见 animations.scss 顶部注释）。
@import '../../../styles/animations.scss';

.mj-river {
  box-sizing: border-box;
  position: relative;
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
}
.mj-river__grid {
  position: absolute;
  inset: 0;
  display: grid;
  align-content: center;
  justify-content: start;
}
.mj-river__tile--latest {
  outline: $ftl-hairline solid $ftl-color-mj-highlight;
  outline-offset: 0;
  filter: drop-shadow(0 0 6px rgba($ftl-color-mj-highlight, .8));
}
.mj-river__tile--filtered {
  outline: $ftl-hairline solid $ftl-color-mj-gold;
  outline-offset: 0;
}
.mj-river__tile--clickable {
  cursor: pointer;
}
.mj-river__badge {
  position: absolute;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 2px 4px;
  border-radius: 6px;
  background: $ftl-color-mj-gold;
  color: $ftl-color-mj-ink;
  font-size: calc(16px * var(--mj-u, 1));
  font-weight: 700;
  line-height: 1;
  white-space: nowrap;
  pointer-events: none;
}
</style>
