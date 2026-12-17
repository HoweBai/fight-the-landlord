<script setup lang="ts">
/**
 * 麻将自家出牌回合操作（哑组件，v21）：右下「出牌」常驻 + 侧栏 胡/杠竖排槽。
 * 多杠点开牌面选择列表；拒绝自摸/杠 = 直接出牌（无「过」）。只渲染 props / emit。
 */
import { computed, ref, watch, type CSSProperties } from 'vue';
import {
  tileLabel,
  type MahjongClaimOption,
  type Tile,
} from '@fight-the-landlord/protocol';
import MahjongTile from './MahjongTile.vue';

const props = withDefaults(
  defineProps<{
    u?: number;
    hud?: number;
    discardStyle: CSSProperties;
    slot1Style: CSSProperties;
    slot2Style: CSSProperties;
    busy?: boolean;
    selectedCount?: number;
    huOption?: MahjongClaimOption | null;
    gangOptions?: MahjongClaimOption[];
    tingOptions?: readonly Tile[];
    tingTile?: Tile | null;
  }>(),
  {
    u: 1,
    hud: 1,
    busy: false,
    selectedCount: 0,
    huOption: null,
    gangOptions: () => [],
    tingOptions: () => [],
    tingTile: null,
  },
);

const emit = defineEmits<{
  (e: 'discard'): void;
  (e: 'hu', option: MahjongClaimOption): void;
  (e: 'gang', option: MahjongClaimOption): void;
  (e: 'ting', tile: Tile): void;
}>();

const gangOpen = ref(false);
const gangSignature = computed(() =>
  props.gangOptions.map((o) => `${o.claim}:${o.tile?.s ?? '-'}-${o.tile?.r ?? '-'}`).join(','),
);
watch(gangSignature, () => {
  gangOpen.value = false;
});

function onDiscard(): void {
  if (props.busy || props.selectedCount !== 1) return;
  emit('discard');
}
function onHu(): void {
  if (props.busy || !props.huOption) return;
  emit('hu', props.huOption);
}
function onTing(): void {
  if (props.busy || !props.tingTile) return;
  emit('ting', props.tingTile);
}
function onGangClick(): void {
  if (props.busy || props.gangOptions.length === 0) return;
  if (props.gangOptions.length === 1) {
    emit('gang', props.gangOptions[0]!);
    return;
  }
  gangOpen.value = !gangOpen.value;
}
function pickGang(opt: MahjongClaimOption): void {
  if (props.busy) return;
  gangOpen.value = false;
  emit('gang', opt);
}
function gangLabel(opt: MahjongClaimOption): string {
  return opt.tile ? tileLabel(opt.tile) : '杠';
}
const safeHud = computed(() => {
  const h = props.hud;
  return typeof h === 'number' && Number.isFinite(h) ? Math.min(1.4, Math.max(1, h)) : 1;
});
function scaled(n: number): number {
  return Math.round(n * props.u * safeHud.value * 100) / 100;
}
</script>

<template>
  <view class="mj-play">
    <button
      type="button"
      class="mj-play__btn mj-play__discard"
      :style="discardStyle"
      :disabled="busy || selectedCount !== 1"
      @click="onDiscard"
    >出牌</button>

    <view v-if="huOption" class="mj-play__slot" data-slot="hu" :style="slot1Style">
      <button
        type="button"
        class="mj-play__btn mj-play__slot-action mj-play__slot-action--primary mj-play__slot-action--hu"
        :disabled="busy"
        @click="onHu"
      >胡</button>
    </view>
    <view
      v-else-if="tingOptions.length > 0"
      class="mj-play__slot"
      data-slot="ting"
      :style="slot1Style"
    >
      <button
        type="button"
        class="mj-play__btn mj-play__slot-action mj-play__slot-action--primary mj-play__slot-action--ting"
        :disabled="busy || !tingTile"
        @click="onTing"
      >报听</button>
    </view>

    <view v-if="gangOptions.length > 0" class="mj-play__slot" data-slot="gang" :style="slot2Style">
      <button
        type="button"
        class="mj-play__btn mj-play__slot-action mj-play__slot-action--gang"
        :disabled="busy"
        @click="onGangClick"
      >
        <text>杠</text>
        <text v-if="gangOptions.length > 1" class="mj-play__sub">{{ gangOptions.length }}</text>
      </button>
      <view v-if="gangOpen && gangOptions.length > 1" class="mj-play__gang-picker">
        <button
          v-for="(opt, i) in gangOptions"
          :key="`${opt.claim}-${i}`"
          type="button"
          class="mj-play__gang-item"
          :disabled="busy"
          @click="pickGang(opt)"
        >
          <MahjongTile
            v-if="opt.tile"
            :tile="opt.tile"
            direction="my"
            :w="scaled(20)"
            :h="scaled(30)"
          />
          <text>{{ gangLabel(opt) }}</text>
        </button>
      </view>
    </view>
  </view>
</template>

<style scoped lang="scss">
.mj-play {
  position: absolute;
  inset: 0;
  z-index: 4;
  pointer-events: none;
}
.mj-play__slot {
  pointer-events: none;
}
.mj-play__btn {
  @include ftl-btn;
  box-sizing: border-box;
  pointer-events: auto;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: calc(4px * var(--mj-u, 1) * var(--mj-hs, 1));
  min-height: 0;
  padding: 0;
  border: $ftl-hairline solid $ftl-color-mj-border;
  border-radius: calc(12px * var(--mj-u, 1) * var(--mj-hs, 1));
  background: rgba($ftl-color-mj-lacquer, .92);
  color: $ftl-color-mj-cream;
  font-size: calc(22px * var(--mj-u, 1) * var(--mj-hs, 1));
  font-weight: 800;
  line-height: 1;
  box-shadow: 0 calc(4px * var(--mj-u, 1) * var(--mj-hs, 1)) 0 $ftl-color-mj-border;
}
.mj-play__btn[disabled] {
  opacity: 0.5;
}
.mj-play__discard {
  border-color: $ftl-color-mj-edge;
  background: linear-gradient($ftl-color-mj-status, $ftl-color-mj-gold);
  color: $ftl-color-mj-ink;
}
.mj-play__slot-action {
  width: 100%;
  height: 100%;
}
.mj-play__slot-action--primary {
  border-color: $ftl-color-mj-edge;
  background: linear-gradient($ftl-color-mj-status, $ftl-color-mj-gold);
  color: $ftl-color-mj-ink;
}
.mj-play__slot-action--gang {
  border-color: rgba($ftl-color-mj-gold, .75);
  color: $ftl-color-mj-gold-light;
}
.mj-play__sub {
  font-size: calc(12px * var(--mj-u, 1) * var(--mj-hs, 1));
  font-weight: 400;
  line-height: 1;
  opacity: .85;
}
.mj-play__gang-picker {
  position: absolute;
  right: calc(100% + 8px * var(--mj-u, 1));
  top: 0;
  display: flex;
  flex-wrap: wrap;
  gap: calc(6px * var(--mj-u, 1) * var(--mj-hs, 1));
  width: calc(190px * var(--mj-u, 1) * var(--mj-hs, 1));
  padding: calc(6px * var(--mj-u, 1) * var(--mj-hs, 1));
  border: $ftl-hairline solid rgba($ftl-color-mj-gold, .65);
  border-radius: calc(12px * var(--mj-u, 1) * var(--mj-hs, 1));
  background: rgba($ftl-color-mj-lacquer, .96);
  pointer-events: auto;
  z-index: 1;
}
.mj-play__gang-item {
  @include ftl-btn;
  box-sizing: border-box;
  display: flex;
  flex: 0 0 calc(50% - 3px * var(--mj-u, 1) * var(--mj-hs, 1));
  align-items: center;
  justify-content: center;
  gap: calc(3px * var(--mj-u, 1) * var(--mj-hs, 1));
  min-height: calc(40px * var(--mj-u, 1) * var(--mj-hs, 1));
  padding: 0 calc(4px * var(--mj-u, 1) * var(--mj-hs, 1));
  border: $ftl-hairline solid rgba($ftl-color-mj-gold, .7);
  border-radius: calc(10px * var(--mj-u, 1) * var(--mj-hs, 1));
  background: rgba($ftl-color-mj-lacquer, .92);
  color: $ftl-color-mj-cream;
  font-size: calc(13px * var(--mj-u, 1) * var(--mj-hs, 1));
  font-weight: 700;
  line-height: 1;
}
.mj-play__gang-item[disabled] {
  opacity: 0.5;
}
</style>
