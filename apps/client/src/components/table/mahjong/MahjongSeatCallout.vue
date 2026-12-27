<script setup lang="ts">
/**
 * 座位事件/胡牌提示（哑组件，v21）：合并原 HuBanner 与事件大字为单一 callout。
 * - variant='stack'（默认，对手三家）竖排；variant='row'（自家浮条）事件与 chips 单行居中；
 * - active 事件词（碰/杠/胡/自摸/刮风/下雨）+ 番/来源；
 * - 常驻胡牌张 chip（血流逐张；最多 3 张 + `+N`）；
 * - 动画结束 emit done（reduced-motion 由 Board 下一版 view 出队）；不造计时器。
 */
import { computed } from 'vue';
import {
  tileLabel,
  type MahjongHuInfo,
} from '@fight-the-landlord/protocol';
import MahjongTile from './MahjongTile.vue';

const props = withDefaults(
  defineProps<{
    slot: 'top' | 'left' | 'right' | 'self';
    variant?: 'stack' | 'row';
    active?: { main: string; sub?: string } | null;
    seq?: number;
    huInfos?: MahjongHuInfo[];
    u?: number;
  }>(),
  {
    variant: 'stack',
    active: null,
    seq: 0,
    huInfos: () => [],
    u: 1,
  },
);

const emit = defineEmits<{ (e: 'done'): void }>();

const chips = computed(() => (props.huInfos ?? []).slice(0, 3));
const extraCount = computed(() => Math.max(0, (props.huInfos ?? []).length - 3));

function scaled(n: number): number {
  return Math.round(n * props.u * 100) / 100;
}

function chipLabel(info: MahjongHuInfo): string {
  return `胡 ${tileLabel(info.tile)}`;
}

function onAnimEnd(e: AnimationEvent): void {
  const name = (e as Partial<AnimationEvent> | undefined)?.animationName ?? '';
  if (name.startsWith('ftl-callout-pop')) emit('done');
}
</script>

<template>
  <view
    class="mj-callout"
    :class="[`mj-callout--${slot}`, { 'mj-callout--row': variant === 'row' }]"
    :data-callout="slot"
  >
    <view
      v-if="active"
      :key="`event-${seq}`"
      class="mj-callout__event anim-callout-pop"
      @animationend="onAnimEnd"
    >
      <text class="mj-callout__main">{{ active.main }}</text>
      <text v-if="active.sub" class="mj-callout__sub">{{ active.sub }}</text>
    </view>
    <view v-if="chips.length > 0" class="mj-callout__chips">
      <view v-for="(info, i) in chips" :key="`chip-${i}`" class="mj-callout__chip">
        <MahjongTile
          :tile="info.tile"
          direction="my"
          :w="scaled(14)"
          :h="scaled(21)"
        />
        <text class="mj-callout__chip-text">{{ chipLabel(info) }}</text>
      </view>
      <text v-if="extraCount > 0" class="mj-callout__more">+{{ extraCount }}</text>
    </view>
  </view>
</template>

<style scoped lang="scss">
@import '../../../styles/animations.scss';

.mj-callout {
  position: absolute;
  z-index: 5;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: calc(2px * var(--mj-u, 1));
  width: 100%;
  height: 100%;
  pointer-events: none;
  text-align: center;
}
.mj-callout--row {
  flex-direction: row;
  flex-wrap: nowrap;
  gap: calc(4px * var(--mj-u, 1) * var(--mj-hs-soft, 1));
  white-space: nowrap;
  z-index: 7;
}
.mj-callout--row .mj-callout__chips {
  flex-wrap: nowrap;
}
.mj-callout__event {
  box-sizing: border-box;
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  gap: calc(4px * var(--mj-u, 1) * var(--mj-hs-soft, 1));
  padding: calc(2px * var(--mj-u, 1) * var(--mj-hs-soft, 1)) calc(8px * var(--mj-u, 1) * var(--mj-hs-soft, 1));
  border: $ftl-hairline solid rgba($ftl-color-mj-gold, .65);
  border-radius: calc(12px * var(--mj-u, 1) * var(--mj-hs-soft, 1));
  background: rgba($ftl-color-mj-lacquer, .86);
  box-shadow: 0 calc(4px * var(--mj-u, 1)) calc(14px * var(--mj-u, 1)) rgba(0, 0, 0, .4);
}
.mj-callout__main {
  color: $ftl-color-mj-sheen;
  font-size: calc(26px * var(--mj-u, 1) * var(--mj-hs-soft, 1));
  font-weight: 900;
  line-height: 1;
  letter-spacing: calc(2px * var(--mj-u, 1) * var(--mj-hs-soft, 1));
  text-shadow: 0 0 calc(14px * var(--mj-u, 1)) rgba($ftl-color-mj-highlight, .75), 0 calc(3px * var(--mj-u, 1)) 0 $ftl-color-mj-border;
}
.mj-callout__sub {
  padding: calc(2px * var(--mj-u, 1) * var(--mj-hs-soft, 1)) calc(6px * var(--mj-u, 1) * var(--mj-hs-soft, 1));
  border-radius: calc(8px * var(--mj-u, 1) * var(--mj-hs-soft, 1));
  background: linear-gradient($ftl-color-mj-status, $ftl-color-mj-gold);
  color: $ftl-color-mj-ink;
  font-size: calc(13px * var(--mj-u, 1) * var(--mj-hs-soft, 1));
  font-weight: 700;
  line-height: 1.1;
  white-space: nowrap;
  box-shadow: 0 calc(2px * var(--mj-u, 1)) 0 $ftl-color-mj-border;
}
.mj-callout__chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: calc(4px * var(--mj-u, 1));
  max-width: 100%;
}
.mj-callout__chip {
  display: flex;
  align-items: center;
  gap: calc(4px * var(--mj-u, 1));
  padding: 0 calc(6px * var(--mj-u, 1));
  border: $ftl-hairline solid rgba($ftl-color-mj-cream, .3);
  border-radius: calc(8px * var(--mj-u, 1));
  background: rgba($ftl-color-mj-lacquer, .9);
}
.mj-callout__chip-text {
  color: $ftl-color-mj-sheen;
  font-size: calc(12px * var(--mj-u, 1));
  font-weight: 700;
  line-height: 1.1;
  white-space: nowrap;
}
.mj-callout__more {
  padding: 2px calc(4px * var(--mj-u, 1));
  border-radius: calc(6px * var(--mj-u, 1));
  background: $ftl-color-mj-gold;
  color: $ftl-color-mj-ink;
  font-size: calc(10px * var(--mj-u, 1));
  font-weight: 700;
  line-height: 1.1;
  white-space: nowrap;
}
</style>
