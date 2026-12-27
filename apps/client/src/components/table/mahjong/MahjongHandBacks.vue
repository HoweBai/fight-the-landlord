<script setup lang="ts">
/**
 * 对手手牌区（哑组件，v21）：牌背横排/竖排；已胡者亮牌显示在各自手牌位（不置灰、无 dim）。
 * 只渲染 props，不判规则、不取数。
 *
 * 发牌契约（v6 §4 / Task 8 / Task 10）：
 *  - `dealNonce` 非空时牌背挂 `anim-deal-in-side`；key 为 `${dealNonce ?? 'seed'}-${i}`；
 *  - `tail` 为真时最后一张是「摸牌尾部」：独立 key、不挂发牌类（13→14 不重播发牌）；
 *  - `revealNonce > 0` 时亮牌挂 `anim-reveal-in` + 40ms 错峰（挂载 seed=0 不播）。
 */
import { computed } from 'vue';
import type { Tile } from '@fight-the-landlord/protocol';
import MahjongTile from './MahjongTile.vue';

type Direction = 'top' | 'left' | 'right';

const props = withDefaults(
  defineProps<{
    count: number;
    direction: Direction;
    tileW: number;
    tileH: number;
    /** 横排间距（top）。 */
    gap?: number;
    /** 竖排间距（left/right，小于 tileH 时叠压）。 */
    pitch?: number;
    /** 已胡者亮牌；非空时完全替换牌背。 */
    revealed?: { tiles: Tile[]; huTile: Tile } | null;
    /** 发牌 epoch 哨兵：非空 ⇒ 牌背播发牌动画。 */
    dealNonce?: number | null;
    /** 最后一张是摸牌尾部：独立 key、不播发牌动画。 */
    tail?: boolean;
    /** 亮牌翻转帧序号：0/null = seed 不播；>0 播翻转。 */
    revealNonce?: number;
    /** 竖排亮牌列数（1 = 旧单列叠压；2 = 左右家 2 列网格）。 */
    revealedCols?: number;
  }>(),
  { gap: 0, pitch: 0, revealed: null, dealNonce: null, tail: false, revealNonce: 0, revealedCols: 1 },
);

const shown = computed(() => Math.max(0, Math.min(14, Math.floor(props.count))));
const vertical = computed(() => props.direction === 'left' || props.direction === 'right');
/** 竖排亮牌 2 列网格（列优先：左列前 rows 张）；非有限/≤1 回退旧路径。 */
const revealColumns = computed(() => {
  const revealed = props.revealed;
  const tiles = revealed?.tiles ?? [];
  const rawCols = Number.isFinite(props.revealedCols) ? Math.floor(props.revealedCols) : 1;
  const cols = Math.min(Math.max(1, rawCols), tiles.length);
  if (!revealed || !vertical.value || cols <= 1 || tiles.length === 0) return null;
  const rows = Math.ceil(tiles.length / cols);
  return Array.from({ length: cols }, (_, c) => ({
    key: `col-${c}`,
    tiles: tiles
      .map((tile, idx) => ({ tile, idx }))
      .slice(c * rows, c * rows + rows),
  })).filter((col) => col.tiles.length > 0);
});
const rootStyle = computed(() =>
  revealColumns.value
    ? { gap: `${props.gap}px` }
    : { gap: vertical.value ? '0px' : `${props.gap}px` },
);
const overlapTop = computed(() =>
  vertical.value && props.pitch > 0 ? props.pitch - props.tileH : 0,
);
/** D8：仅竖排牌背（未亮牌）pitch≥8 且 >1 张时分 3-3-3-3-1 组。 */
const groupEligible = computed(
  () =>
    vertical.value &&
    !props.revealed &&
    props.pitch >= 8 &&
    shown.value > 1,
);
const groupBoundaries = computed(() => Math.floor((shown.value - 1) / 3));
const groupEffStep = computed(() => {
  const n = shown.value - 1;
  if (!groupEligible.value || n <= 0) return props.pitch;
  const raw = (n * props.pitch - groupBoundaries.value * 8) / n;
  return raw >= 4 ? raw : props.pitch;
});

function backMarginTop(i: number): number | null {
  if (i <= 1) return null;
  if (groupEligible.value) {
    const extra = (i - 1) % 3 === 0 ? 8 : 0;
    return groupEffStep.value - props.tileH + extra;
  }
  return overlapTop.value !== 0 ? overlapTop.value : null;
}

function isTail(i: number): boolean {
  return props.tail && i === shown.value;
}

function backKey(i: number): string {
  return isTail(i) ? `tail-${i}` : `${props.dealNonce ?? 'seed'}-${i}`;
}

function backAnimated(i: number): boolean {
  return props.dealNonce != null && !isTail(i);
}
</script>

<template>
  <view
    class="mj-backs"
    :class="[
      `mj-backs--${direction}`,
      {
        'mj-backs--vertical': vertical,
        'mj-backs--revealed': !!revealed,
        'mj-backs--grid': !!revealColumns,
      },
    ]"
    :style="rootStyle"
  >
    <template v-if="revealColumns">
      <view
        v-for="col in revealColumns"
        :key="col.key"
        class="mj-backs__col"
        :style="{ gap: `${gap}px` }"
      >
        <MahjongTile
          v-for="item in col.tiles"
          :key="`revealed-${revealNonce}-${item.idx}`"
          :tile="item.tile"
          :direction="direction"
          :w="tileW"
          :h="tileH"
          :class="{ 'anim-reveal-in': revealNonce > 0 }"
          :style="{ '--ftl-delay': `${item.idx * 40}ms` }"
        />
      </view>
    </template>
    <template v-else-if="revealed">
      <MahjongTile
        v-for="(t, i) in revealed.tiles"
        :key="`revealed-${revealNonce}-${i}`"
        :tile="t"
        :direction="direction"
        :w="tileW"
        :h="tileH"
        :class="{ 'anim-reveal-in': revealNonce > 0 }"
        :style="{
          ...(i > 0 && overlapTop !== 0 ? { marginTop: `${overlapTop}px` } : {}),
          '--ftl-delay': `${i * 40}ms`,
        }"
      />
    </template>
    <template v-else>
      <MahjongTile
        v-for="i in shown"
        :key="backKey(i)"
        back
        :direction="direction"
        :w="tileW"
        :h="tileH"
        :class="{ 'anim-deal-in-side': backAnimated(i) }"
        :style="{
          ...(backMarginTop(i) !== null ? { marginTop: `${backMarginTop(i)}px` } : {}),
          '--ftl-delay': `${(i - 1) * 20}ms`,
        }"
      />
    </template>
  </view>
</template>

<style scoped lang="scss">
// 闸纪律：scoped CSS 会按组件重命名 @keyframes，Board 的拷贝匹配不到这里的元素，
// 必须把动画类 `@import` 进本组件（不能 @use，见 animations.scss 顶部注释）。
@import '../../../styles/animations.scss';

.mj-backs {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 0;
  min-height: 0;
}
.mj-backs--top {
  flex-direction: row;
  flex-wrap: nowrap;
}
.mj-backs--vertical {
  flex-direction: column;
  flex-wrap: nowrap;
  /* 列顶与同侧牌河顶对齐；剩余高度放在脚下 */
  justify-content: flex-start;
}
/* 亮牌 2 列网格：必须声明在 .mj-backs--vertical 之后覆盖 column/center。 */
.mj-backs--grid {
  flex-direction: row;
  flex-wrap: nowrap;
  align-items: flex-start;
  justify-content: flex-start;
}
.mj-backs__col {
  display: flex;
  flex-direction: column;
  flex-wrap: nowrap;
  justify-content: flex-start;
}
.mj-backs--revealed {
  border-radius: 6px;
  background: rgba($ftl-color-mj-ink, .38);
  box-shadow: inset 0 0 0 $ftl-hairline rgba($ftl-color-mj-cream, .18);
}
</style>
