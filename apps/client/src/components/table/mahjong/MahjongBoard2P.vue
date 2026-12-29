<script setup lang="ts">
/**
 * 二人麻将（variant='ermj'，playerCount=2）独立牌桌：自己在下 / 对手在上。
 * 与 MahjongBoard 同一 props/emit 边界；复用 MahjongTile 牌面素材与音效（由页面接线）。
 * 4 人 MahjongBoard 零改动（table.vue 按 playerCount 分流）。
 */
import { computed, inject, ref, watch } from 'vue';
import {
  buildMahjongRuleSummary,
  buildMahjongRuleSummaryCompact,
  sortTiles,
  tileLabel,
  tileType,
  type MahjongAction,
  type MahjongPlayerView,
  type Tile,
} from '@fight-the-landlord/protocol';
import { CANVAS_METRICS_KEY } from '../../../composables/useLandscapeCanvas';
import { mahjongTableLayout2P } from '../../../game/mahjong-layout-2p';
import MahjongTile from './MahjongTile.vue';

const props = defineProps<{
  view: MahjongPlayerView | null;
  mySeat: number | null;
  seconds: number;
  busy: boolean;
  interactive: boolean;
  settlementArrived: boolean;
  settlementRevealed: boolean;
  waitingForDeal: boolean;
  roomCode: string | null;
  seatNames: Record<number, string>;
  balances: Array<number | null>;
  levelName: string | null;
}>();

const emit = defineEmits<{
  (e: 'mahjong', action: MahjongAction, windowId?: string): void;
  (e: 'select'): void;
  (e: 'trustee', on: boolean): void;
  (e: 'more'): void;
  (e: 'leave'): void;
}>();

const me = computed(() => props.mySeat ?? 0);
const opp = computed(() => 1 - me.value);
const view = computed(() => props.view);
const phase = computed(() => props.view?.state ?? 'draw');
const interactive = computed(() => props.interactive && !props.settlementArrived);
const hand = computed<readonly Tile[]>(() => sortTiles(props.view?.hand ?? []));
const activeSeats = computed<number[]>(() => [...(props.view?.activeSeats ?? [])]);
const amActive = computed(() => activeSeats.value.includes(me.value));
const isMyTurn = computed(
  () => phase.value === 'play' && props.view?.currentPlayer === me.value && amActive.value,
);
const myClaims = computed(() => [...(props.view?.claimsForMe ?? [])]);
const selectedIndex = ref<number | null>(null);
watch(
  () => props.view?.version,
  () => {
    selectedIndex.value = null;
  },
);
const stageMetrics = inject(CANVAS_METRICS_KEY, null);
const canvas = computed(() => stageMetrics?.value ?? { width: 1334, height: 750, scale: 1 });
const layout = computed(() =>
  mahjongTableLayout2P(canvas.value.width, canvas.value.height, {
    self: { handCount: hand.value.length },
    top: { handCount: props.view?.cardCounts[opp.value] ?? 0 },
    tingCount: props.view?.tingTiles?.length ?? 0,
  }),
);
const handX = computed(() => layout.value.hands.self.x);
const oppBacks = computed(() => {
  const n = props.view?.cardCounts[opp.value] ?? 0;
  return Math.min(n, 14);
});
const selfDiscards = computed(() => props.view?.discards[me.value] ?? []);
const oppDiscards = computed(() => props.view?.discards[opp.value] ?? []);
const selfMelds = computed(() => props.view?.melds[me.value] ?? []);
const oppMelds = computed(() => props.view?.melds[opp.value] ?? []);
const myTing = computed(() => props.view?.tingTiles ?? []);
const ruleCompact = computed(() =>
  buildMahjongRuleSummaryCompact(props.view?.mahjongRules, props.view?.variant ?? 'ermj', props.view?.playerCount),
);
const ruleFull = computed(() =>
  buildMahjongRuleSummary(props.view?.mahjongRules, props.view?.variant ?? 'ermj', props.view?.playerCount),
);
const ruleOpen = ref(false);
const nameOf = (seat: number): string => props.seatNames[seat] ?? `玩家${seat}`;

function clickHandTile(i: number): void {
  if (!interactive.value || !isMyTurn.value) return;
  const tile = hand.value[i];
  if (!tile) return;
  if (selectedIndex.value === i) {
    emit('mahjong', { type: 'discard', tile }, props.view?.windowId);
    selectedIndex.value = null;
    return;
  }
  selectedIndex.value = i;
  emit('select');
}

function claimAction(opt: (typeof myClaims.value)[number], idx: number): void {
  if (!interactive.value || !props.view) return;
  if (phase.value === 'claim') {
    if (opt.claim === 'chi') {
      emit(
        'mahjong',
        { type: 'claim', claim: 'chi', ...(opt.tiles ? { tiles: opt.tiles } : {}) },
        props.view.windowId,
      );
    } else {
      emit('mahjong', { type: 'claim', claim: opt.claim }, props.view.windowId);
    }
    return;
  }
  if (phase.value === 'play') {
    if (opt.claim === 'hu') {
      emit('mahjong', { type: 'selfDrawHu' }, props.view.windowId);
      return;
    }
    if (opt.claim === 'gang' && opt.tile) {
      const t = opt.tile;
      const count = hand.value.filter((h) => tileType(h) === tileType(t)).length;
      if (count >= 4) emit('mahjong', { type: 'concealedGang', tile: t }, props.view.windowId);
      else emit('mahjong', { type: 'addedGang', tile: t }, props.view.windowId);
    }
  }
  void idx;
}

const claimLabel = (claim: string): string => {
  if (claim === 'hu') return '胡';
  if (claim === 'gang') return '杠';
  if (claim === 'peng') return '碰';
  if (claim === 'chi') return '吃';
  return '过';
};
</script>

<template>
  <view class="mj2p">
    <view class="mj2p__topbar">
      <text class="mj2p__room">房间 {{ roomCode ?? '—' }} · 二人麻将</text>
      <text class="mj2p__wall">余 {{ view?.wallCount ?? 0 }} 张</text>
      <text class="mj2p__timer">{{ seconds }}s</text>
      <button type="button" class="mj2p__more" @click="emit('more')">更多</button>
      <button type="button" class="mj2p__leave" @click="emit('leave')">返回大厅</button>
    </view>
    <view class="mj2p__rule" @click="ruleOpen = true">{{ ruleCompact }}</view>

    <!-- 对手（上） -->
    <view class="mj2p__plate mj2p__plate--top">
      <text class="mj2p__name">{{ nameOf(opp) }}</text>
      <text class="mj2p__score">{{ balances[opp] ?? '—' }}</text>
      <text v-if="view?.dealerSeat === opp" class="mj2p__badge">庄</text>
    </view>
    <view class="mj2p__backs">
      <MahjongTile v-for="i in oppBacks" :key="`back-${i}`" back direction="top" size="sm" />
    </view>
    <view class="mj2p__melds mj2p__melds--top">
      <view v-for="(m, mi) in oppMelds" :key="`om-${mi}`" class="mj2p__meld">
        <MahjongTile v-for="(t, ti) in m.tiles" :key="`om-${mi}-${ti}`" :tile="t" direction="top" size="sm" />
      </view>
    </view>
    <view class="mj2p__river mj2p__river--top">
      <MahjongTile v-for="(t, i) in oppDiscards" :key="`od-${i}`" :tile="t" direction="top" size="sm" />
    </view>

    <!-- 自己（下） -->
    <view class="mj2p__plate mj2p__plate--self">
      <text class="mj2p__name">{{ nameOf(me) }}</text>
      <text class="mj2p__score">{{ balances[me] ?? '—' }}</text>
      <text v-if="view?.dealerSeat === me" class="mj2p__badge">庄</text>
      <text v-if="view?.trustees[me]" class="mj2p__badge">托</text>
    </view>
    <view class="mj2p__melds mj2p__melds--self">
      <view v-for="(m, mi) in selfMelds" :key="`sm-${mi}`" class="mj2p__meld">
        <MahjongTile v-for="(t, ti) in m.tiles" :key="`sm-${mi}-${ti}`" :tile="t" direction="my" size="sm" />
      </view>
    </view>
    <view class="mj2p__river mj2p__river--self">
      <MahjongTile v-for="(t, i) in selfDiscards" :key="`sd-${i}`" :tile="t" direction="my" size="sm" />
    </view>

    <view v-if="myTing.length > 0" class="mj2p__ting">
      <text>听：</text>
      <text v-for="(t, i) in myTing" :key="`ting-${i}`" class="mj2p__ting-tile">{{ tileLabel(t) }}</text>
      <text v-if="view?.maxFanForMe !== undefined">（最高结构番 {{ view.maxFanForMe }}）</text>
    </view>

    <!-- 操作条：响应/出牌候选全部来自服务端 claimsForMe -->
    <view class="mj2p__actions">
      <template v-if="(phase === 'claim' || phase === 'play') && interactive">
        <button
          v-for="(opt, i) in myClaims"
          :key="`claim-${i}`"
          type="button"
          class="mj2p__action"
          :disabled="busy"
          @click="claimAction(opt, i)"
        >
          {{ claimLabel(opt.claim) }}<text v-if="opt.fan !== undefined">·{{ opt.fan }}番</text>
        </button>
      </template>
      <text v-if="phase === 'play' && isMyTurn" class="mj2p__hint">
        {{ selectedIndex !== null ? '再点一次打出' : '点选一张牌' }}
      </text>
    </view>

    <view class="mj2p__hand" :style="{ left: `${handX}px` }">
      <view
        v-for="(tile, i) in hand"
        :key="`hand-${i}-${tile.s}-${tile.r}`"
        class="mj2p__hand-tile"
        :class="{ 'mj2p__hand-tile--selected': selectedIndex === i }"
        @click="clickHandTile(i)"
      >
        <MahjongTile :tile="tile" direction="my" size="md" :selected="selectedIndex === i" />
      </view>
    </view>

    <view v-if="ruleOpen" class="mj2p__rule-modal" @click="ruleOpen = false">
      <view class="mj2p__rule-card" @click.stop>
        <text class="mj2p__rule-title">二人麻将规则</text>
        <text class="mj2p__rule-body">{{ ruleFull }}</text>
        <button type="button" @click="ruleOpen = false">知道了</button>
      </view>
    </view>

    <slot name="overlays" />
  </view>
</template>

<style lang="scss" scoped>
.mj2p {
  position: absolute;
  inset: 0;
  overflow: hidden;
  color: $ftl-color-mj-cream;
  background: radial-gradient(ellipse at center, $ftl-color-mj-felt-1 0%, $ftl-color-mj-felt-2 60%, $ftl-color-mj-felt-3 100%);
}
.mj2p__topbar {
  position: absolute;
  top: 8px;
  right: 12px;
  display: flex;
  gap: 12px;
  align-items: center;
  font-size: 13px;
}
.mj2p__more,
.mj2p__leave {
  padding: 4px 10px;
  font-size: 12px;
  color: $ftl-color-mj-cream;
  background: rgba($ftl-color-mj-lacquer, 0.6);
  border: $ftl-hairline solid rgba($ftl-color-mj-gold, 0.6);
  border-radius: 8px;
}
.mj2p__rule {
  position: absolute;
  top: 8px;
  left: 200px;
  max-width: 520px;
  overflow: hidden;
  font-size: 12px;
  color: $ftl-color-mj-status;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mj2p__plate {
  position: absolute;
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 8px 12px;
  background: rgba(0, 0, 0, 0.3);
  border-radius: 12px;
}
.mj2p__plate--top {
  top: 24px;
  left: 24px;
}
.mj2p__plate--self {
  bottom: 34px;
  left: 24px;
}
.mj2p__badge {
  padding: 0 6px;
  font-size: 11px;
  color: $ftl-color-mj-ink;
  background: $ftl-color-mj-gold-light;
  border-radius: 6px;
}
.mj2p__backs,
.mj2p__melds,
.mj2p__river {
  position: absolute;
  display: flex;
  gap: 4px;
  align-items: center;
}
.mj2p__backs {
  top: 64px;
  left: 50%;
  transform: translateX(-50%);
}
.mj2p__melds--top {
  top: 24px;
  left: 200px;
}
.mj2p__melds--self {
  bottom: 34px;
  left: 200px;
}
.mj2p__river--top {
  top: 138px;
  left: 50%;
  flex-wrap: wrap;
  width: 460px;
  transform: translateX(-50%);
}
.mj2p__river--self {
  bottom: 140px;
  left: 50%;
  flex-wrap: wrap;
  width: 460px;
  transform: translateX(-50%);
}
.mj2p__ting {
  position: absolute;
  bottom: 132px;
  left: 50%;
  display: flex;
  gap: 6px;
  align-items: center;
  padding: 4px 10px;
  font-size: 12px;
  background: rgba(0, 0, 0, 0.35);
  border-radius: 8px;
  transform: translateX(-50%);
}
.mj2p__actions {
  position: absolute;
  bottom: 210px;
  left: 50%;
  display: flex;
  gap: 8px;
  align-items: center;
  transform: translateX(-50%);
}
.mj2p__action {
  padding: 6px 14px;
  font-size: 15px;
  color: $ftl-color-mj-ink;
  background: $ftl-color-mj-gold-light;
  border-radius: 10px;
}
.mj2p__hint {
  padding: 4px 8px;
  font-size: 12px;
  background: rgba(0, 0, 0, 0.35);
  border-radius: 8px;
}
.mj2p__hand {
  position: absolute;
  bottom: 18px;
  display: flex;
  gap: 2px;
  align-items: flex-end;
  height: 96px;
}
.mj2p__hand-tile {
  transition: transform 0.12s ease;
}
.mj2p__hand-tile--selected {
  transform: translateY(-10px);
}
.mj2p__rule-modal {
  position: absolute;
  inset: 0;
  z-index: 30;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.55);
}
.mj2p__rule-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: 80%;
  max-height: 75%;
  padding: 18px;
  color: $ftl-color-text;
  background: $ftl-color-surface;
  border-radius: 14px;
}
.mj2p__rule-body {
  overflow: auto;
  font-size: 13px;
  white-space: pre-wrap;
}
</style>
