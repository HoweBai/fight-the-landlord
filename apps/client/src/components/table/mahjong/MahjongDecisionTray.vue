<script setup lang="ts">
/**
 * 麻将决策带（哑组件，v21）：claim/rob、exchange 选择/等待、lack 选择/等待六模式，
 * 顶部可带换三张结果摘要。只渲染 props / emit 动作；不判规则、不造计时器。
 * 由 Board 用 layout.prompt rect 定位（只盖自家河），z-index 4。
 */
import { computed } from 'vue';
import {
  MAHJONG_SUIT_NAMES,
  tileLabel,
  type MahjongClaimOption,
  type MahjongExchangeResult,
  type MahjongSuit,
  type Tile,
} from '@fight-the-landlord/protocol';
import { exchangeRecipientLabel } from '../../../game/mahjong-exchange';
import MahjongTile from './MahjongTile.vue';

type TrayMode = 'claim' | 'rob' | 'exchange' | 'exchangeWait' | 'lack' | 'lackWait';

const props = withDefaults(
  defineProps<{
    mode: TrayMode;
    options?: MahjongClaimOption[];
    busy?: boolean;
    caption?: string;
    selectedTiles?: Tile[];
    selectedCount?: number;
    exchangeReady?: boolean;
    /** S6：hz exchangeable=true 时 exchange 副标题提示红中可补花色。 */
    exchangeAllowRedDragon?: boolean;
    recommendedSuit?: MahjongSuit | null;
    exchangeResult?: MahjongExchangeResult | null;
    submittedCount?: number;
    waitingCount?: number;
    u?: number;
    hud?: number;
  }>(),
  {
    options: () => [],
    busy: false,
    caption: '',
    selectedTiles: () => [],
    selectedCount: 0,
    exchangeReady: false,
    exchangeAllowRedDragon: false,
    recommendedSuit: null,
    exchangeResult: null,
    submittedCount: 0,
    waitingCount: 0,
    u: 1,
    hud: 1,
  },
);

const emit = defineEmits<{
  (e: 'claim', option: MahjongClaimOption): void;
  (e: 'pass'): void;
  (e: 'exchange'): void;
  (e: 'lack', suit: MahjongSuit): void;
}>();

const SUITS: readonly MahjongSuit[] = [0, 1, 2];
const SUIT_KEYS = ['wan', 'tong', 'tiao'] as const;
const slotIndexes = [0, 1, 2] as const;

const countShown = computed(() =>
  props.selectedCount || props.selectedTiles.length,
);
const confirmDisabled = computed(() => props.busy || !props.exchangeReady);

function claimLabel(opt: MahjongClaimOption): string {
  if (opt.claim === 'hu') return '胡';
  if (opt.claim === 'gang') return '杠';
  if (opt.claim === 'peng') return '碰';
  if (opt.claim === 'chi') {
    return opt.tiles && opt.tiles.length > 0
      ? `吃 ${opt.tiles.map(tileLabel).join('')}`
      : '吃';
  }
  return '过';
}

function claimAria(opt: MahjongClaimOption): string {
  return opt.claim === 'hu' && opt.fan !== undefined ? `胡·${opt.fan}番` : claimLabel(opt);
}

function onOptionClick(opt: MahjongClaimOption): void {
  if (props.busy) return;
  if (opt.claim === 'pass') {
    emit('pass');
    return;
  }
  emit('claim', opt);
}

function onExchange(): void {
  if (confirmDisabled.value) return;
  emit('exchange');
}

function onLack(suit: MahjongSuit): void {
  if (props.busy) return;
  emit('lack', suit);
}

const summaryLabel = computed(() =>
  props.exchangeResult
    ? `换给${exchangeRecipientLabel(props.exchangeResult.direction)} · 我的 3 张换出牌`
    : '',
);

const safeHud = computed(() => {
  const h = props.hud;
  return typeof h === 'number' && Number.isFinite(h) ? Math.min(1.4, Math.max(1, h)) : 1;
});
const sizeCap = computed(() => {
  const lackMode = props.mode === 'lack' || props.mode === 'lackWait';
  return lackMode ? Math.min(safeHud.value, 1.2) : Math.min(safeHud.value, 1.4);
});

function scaled(n: number): number {
  return Math.round(n * props.u * sizeCap.value * 100) / 100;
}
</script>

<template>
  <view class="mj-tray anim-decision-in" :class="`mj-tray--${mode}`">
    <template v-if="mode === 'claim' || mode === 'rob'">
      <text v-if="caption" class="mj-tray__caption">{{ caption }}</text>
      <view v-if="options.length > 0" class="mj-tray__actions">
        <button
          v-for="(opt, i) in options"
          :key="`${opt.claim}-${i}`"
          type="button"
          class="mj-tray__btn anim-claim-pulse"
          :class="{
            'mj-tray__btn--primary': opt.claim === 'hu',
            'mj-tray__btn--gang': opt.claim === 'gang',
            'mj-tray__btn--chi': opt.claim === 'chi',
            'mj-tray__btn--pass': opt.claim === 'pass',
          }"
          :disabled="busy"
          :aria-label="claimAria(opt)"
          @click="onOptionClick(opt)"
        >
          <MahjongTile
            v-if="opt.claim !== 'pass' && opt.tile"
            :tile="opt.tile"
            direction="my"
            :w="scaled(20)"
            :h="scaled(30)"
          />
          <text>{{ claimLabel(opt) }}</text>
        </button>
      </view>
    </template>

    <template v-else-if="mode === 'exchange'">
      <view class="mj-tray__exchange-row">
        <view class="mj-tray__exchange-left">
          <text class="mj-tray__title">换三张</text>
          <text class="mj-tray__subtitle">{{
            exchangeAllowRedDragon ? '选 3 张同花色牌（红中可补花色）' : '选 3 张同花色的牌'
          }}</text>
        </view>
        <view class="mj-tray__slots">
          <view v-for="i in slotIndexes" :key="`slot-${i}`" class="mj-tray__slot">
            <MahjongTile
              v-if="selectedTiles[i]"
              :tile="selectedTiles[i]"
              direction="my"
              :w="scaled(36)"
              :h="scaled(54)"
            />
          </view>
        </view>
        <button
          type="button"
          class="mj-tray__confirm"
          :class="{ 'mj-tray__confirm--ready': exchangeReady && !busy }"
          :disabled="confirmDisabled"
          @click="onExchange"
        >
          <text>确认交换</text>
          <text class="mj-tray__confirm-sub">已选 {{ countShown }}/3</text>
        </button>
      </view>
    </template>

    <template v-else-if="mode === 'exchangeWait'">
      <text class="mj-tray__wait">已提交，等待其他玩家… (已交 {{ submittedCount }}/4)</text>
    </template>

    <template v-else>
      <template v-if="mode === 'lack'">
        <view class="mj-tray__lack-head">
          <view v-if="exchangeResult" class="mj-tray__summary mj-tray__summary--compact">
            <text class="mj-tray__summary-text">{{ summaryLabel }}</text>
            <view class="mj-tray__summary-tiles">
              <MahjongTile
                v-for="(t, i) in exchangeResult.myPick.slice(0, 3)"
                :key="`pick-${i}`"
                :tile="t"
                direction="my"
                :w="scaled(16)"
                :h="scaled(24)"
              />
            </view>
          </view>
          <text class="mj-tray__title">请定缺 — 选择你要缺的花色</text>
        </view>
        <view class="mj-tray__lack-row">
          <button
            v-for="suit in SUITS"
            :key="`lack-${suit}`"
            type="button"
            class="mj-tray__lack-btn"
            :class="[
              `mj-tray__lack-btn--${SUIT_KEYS[suit]}`,
              { 'mj-tray__lack-btn--rec': recommendedSuit === suit },
            ]"
            :disabled="busy"
            @click="onLack(suit)"
          >
            <text v-if="recommendedSuit === suit" class="mj-tray__lack-rec">推荐</text>
            <text>{{ MAHJONG_SUIT_NAMES[suit] }}</text>
          </button>
        </view>
      </template>
      <template v-else>
        <view v-if="exchangeResult" class="mj-tray__summary">
          <text class="mj-tray__summary-text">{{ summaryLabel }}</text>
          <view class="mj-tray__summary-tiles">
            <MahjongTile
              v-for="(t, i) in exchangeResult.myPick.slice(0, 3)"
              :key="`pick-${i}`"
              :tile="t"
              direction="my"
              :w="scaled(16)"
              :h="scaled(24)"
            />
          </view>
        </view>
        <text class="mj-tray__wait">等待其他玩家定缺 (未定 {{ waitingCount }}/4)</text>
      </template>
    </template>
  </view>
</template>

<style scoped lang="scss">
@import '../../../styles/animations.scss';

.mj-tray {
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  z-index: 4;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: calc(2px * var(--mj-u, 1));
  padding: calc(4px * var(--mj-u, 1)) calc(14px * var(--mj-u, 1));
  overflow: hidden;
  border: $ftl-hairline solid rgba($ftl-color-mj-gold, .55);
  border-radius: calc(16px * var(--mj-u, 1));
  background: rgba($ftl-color-mj-lacquer, 0.985);
  box-shadow: 0 calc(8px * var(--mj-u, 1)) calc(24px * var(--mj-u, 1)) rgba(0, 0, 0, .45);
  color: $ftl-color-mj-cream;
  text-align: center;
}
.mj-tray__caption {
  color: rgba($ftl-color-mj-cream, .9);
  font-size: calc(13px * var(--mj-u, 1) * var(--mj-hs-tray, 1));
  line-height: 1.2;
  white-space: nowrap;
}
.mj-tray__actions {
  display: flex;
  align-items: center;
  gap: calc(8px * var(--mj-u, 1) * var(--mj-hs-tray, 1));
}
.mj-tray__btn {
  @include ftl-btn;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: calc(4px * var(--mj-u, 1) * var(--mj-hs-tray, 1));
  height: calc(56px * var(--mj-u, 1) * var(--mj-hs-tray, 1));
  min-height: 0;
  min-width: calc(84px * var(--mj-u, 1) * var(--mj-hs-tray, 1));
  padding: 0 calc(10px * var(--mj-u, 1) * var(--mj-hs-tray, 1));
  border: $ftl-hairline solid $ftl-color-mj-border;
  border-radius: calc(12px * var(--mj-u, 1) * var(--mj-hs-tray, 1));
  background: rgba($ftl-color-mj-lacquer, .92);
  color: $ftl-color-mj-cream;
  font-size: calc(20px * var(--mj-u, 1) * var(--mj-hs-tray, 1));
  font-weight: 700;
  line-height: 1;
  box-shadow: 0 calc(3px * var(--mj-u, 1) * var(--mj-hs-tray, 1)) 0 $ftl-color-mj-border;
}
.mj-tray__btn--primary {
  border-color: $ftl-color-mj-edge;
  background: linear-gradient($ftl-color-mj-status, $ftl-color-mj-gold);
  color: $ftl-color-mj-ink;
}
.mj-tray__btn--gang {
  border-color: rgba($ftl-color-mj-gold, .75);
  color: $ftl-color-mj-gold-light;
}
.mj-tray__btn--pass {
  border-color: rgba($ftl-color-mj-muted, .45);
  background: rgba($ftl-color-mj-lacquer, .55);
  color: $ftl-color-mj-muted;
}
.mj-tray__btn[disabled],
.mj-tray__confirm[disabled],
.mj-tray__lack-btn[disabled] {
  opacity: 0.5;
}
.mj-tray__exchange-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  gap: calc(12px * var(--mj-u, 1));
}
.mj-tray__exchange-left {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: calc(2px * var(--mj-u, 1) * var(--mj-hs-tray, 1));
  min-width: 0;
}
.mj-tray__title {
  color: $ftl-color-mj-sheen;
  font-size: calc(17px * var(--mj-u, 1) * var(--mj-hs-tray, 1));
  font-weight: 700;
  line-height: 1.2;
  white-space: nowrap;
}
.mj-tray__subtitle {
  color: $ftl-color-mj-muted;
  font-size: calc(12px * var(--mj-u, 1) * var(--mj-hs-tray, 1));
  line-height: 1.2;
  white-space: nowrap;
}
.mj-tray__slots {
  display: flex;
  gap: calc(4px * var(--mj-u, 1) * var(--mj-hs-tray, 1));
}
.mj-tray__slot {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  width: calc(40px * var(--mj-u, 1) * var(--mj-hs-tray, 1));
  height: calc(58px * var(--mj-u, 1) * var(--mj-hs-tray, 1));
  border: $ftl-hairline dashed rgba($ftl-color-mj-gold, .55);
  border-radius: calc(4px * var(--mj-u, 1) * var(--mj-hs-tray, 1));
  background: rgba(0, 0, 0, .2);
}
.mj-tray__confirm {
  @include ftl-btn;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-width: calc(116px * var(--mj-u, 1) * var(--mj-hs-tray, 1));
  height: calc(56px * var(--mj-u, 1) * var(--mj-hs-tray, 1));
  min-height: 0;
  padding: 0 calc(8px * var(--mj-u, 1) * var(--mj-hs-tray, 1));
  border: $ftl-hairline solid $ftl-color-mj-border;
  border-radius: calc(12px * var(--mj-u, 1) * var(--mj-hs-tray, 1));
  background: rgba($ftl-color-mj-lacquer, .8);
  color: $ftl-color-mj-muted;
  font-size: calc(15px * var(--mj-u, 1) * var(--mj-hs-tray, 1));
  font-weight: 700;
  line-height: 1.15;
}
.mj-tray__confirm--ready {
  border-color: $ftl-color-mj-edge;
  background: linear-gradient($ftl-color-mj-status, $ftl-color-mj-gold);
  color: $ftl-color-mj-ink;
  box-shadow: 0 calc(3px * var(--mj-u, 1) * var(--mj-hs-tray, 1)) 0 $ftl-color-mj-border;
}
.mj-tray__confirm-sub {
  font-size: calc(10px * var(--mj-u, 1) * var(--mj-hs-tray, 1));
  font-weight: 400;
  opacity: .85;
}
.mj-tray__wait {
  color: $ftl-color-mj-sheen;
  font-size: calc(15px * var(--mj-u, 1) * var(--mj-hs-tray, 1));
  font-weight: 700;
  line-height: 1.3;
  white-space: nowrap;
}
.mj-tray__summary {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: calc(4px * var(--mj-u, 1) * var(--mj-hs-lack, 1));
  padding: 0 calc(6px * var(--mj-u, 1) * var(--mj-hs-lack, 1));
  border: $ftl-hairline solid rgba($ftl-color-mj-gold, .45);
  border-radius: calc(8px * var(--mj-u, 1) * var(--mj-hs-lack, 1));
  background: rgba($ftl-color-mj-hub-core, .8);
}
.mj-tray__summary-text {
  color: $ftl-color-mj-sheen;
  font-size: calc(11px * var(--mj-u, 1) * var(--mj-hs-lack, 1));
  line-height: 1.2;
  white-space: nowrap;
}
.mj-tray__summary-tiles {
  display: flex;
  align-items: center;
  gap: calc(2px * var(--mj-u, 1) * var(--mj-hs-lack, 1));
}
.mj-tray--lack {
  padding-top: 0;
  padding-bottom: 0;
}
.mj-tray--lack .mj-tray__wait,
.mj-tray--lackWait .mj-tray__wait {
  font-size: calc(15px * var(--mj-u, 1) * var(--mj-hs-lack, 1));
}
.mj-tray__lack-head {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: calc(8px * var(--mj-u, 1));
  width: 100%;
  min-width: 0;
  height: calc(34px * var(--mj-u, 1));
}
.mj-tray__lack-head .mj-tray__title {
  font-size: calc(14px * var(--mj-u, 1) * var(--mj-hs-lack, 1));
}
.mj-tray__lack-row {
  display: flex;
  align-items: center;
  gap: calc(22px * var(--mj-u, 1) * var(--mj-hs-lack, 1));
  margin-top: 0;
}
.mj-tray__lack-btn {
  @include ftl-btn;
  position: relative;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  width: calc(66px * var(--mj-u, 1) * var(--mj-hs-lack, 1));
  height: calc(66px * var(--mj-u, 1) * var(--mj-hs-lack, 1));
  min-height: 0;
  padding: 0;
  border: $ftl-hairline solid rgba(0, 0, 0, .35);
  border-radius: 50%;
  color: $ftl-color-mj-cream;
  font-size: calc(26px * var(--mj-u, 1) * var(--mj-hs-lack, 1));
  font-weight: 800;
  line-height: 1;
  box-shadow: 0 calc(3px * var(--mj-u, 1) * var(--mj-hs-lack, 1)) 0 rgba(0, 0, 0, .35), inset 0 2px 4px rgba(255, 255, 255, .25);
}
.mj-tray__lack-btn--wan {
  background: radial-gradient(circle at 35% 30%, $ftl-color-mj-suit-wan, $ftl-color-mj-suit-wan);
}
.mj-tray__lack-btn--tong {
  background: radial-gradient(circle at 35% 30%, $ftl-color-mj-suit-tong, $ftl-color-mj-suit-tong);
}
.mj-tray__lack-btn--tiao {
  background: radial-gradient(circle at 35% 30%, $ftl-color-mj-suit-tiao, $ftl-color-mj-suit-tiao);
}
.mj-tray__lack-btn--rec {
  box-shadow: 0 0 0 calc(3px * var(--mj-u, 1) * var(--mj-hs-lack, 1)) $ftl-color-mj-highlight, 0 calc(3px * var(--mj-u, 1) * var(--mj-hs-lack, 1)) 0 rgba(0, 0, 0, .35), inset 0 2px 4px rgba(255, 255, 255, .25);
}
.mj-tray__lack-rec {
  position: absolute;
  top: auto;
  bottom: calc(4px * var(--mj-u, 1) * var(--mj-hs-lack, 1));
  left: 50%;
  transform: translateX(-50%);
  padding: 0 calc(5px * var(--mj-u, 1) * var(--mj-hs-lack, 1));
  border-radius: calc(8px * var(--mj-u, 1) * var(--mj-hs-lack, 1));
  background: $ftl-color-mj-highlight;
  color: $ftl-color-mj-ink;
  font-size: calc(11px * var(--mj-u, 1) * var(--mj-hs-lack, 1));
  font-weight: 700;
  line-height: 1.2;
  white-space: nowrap;
}
</style>
