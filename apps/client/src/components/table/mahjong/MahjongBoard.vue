<script setup lang="ts">
/**
 * 四川麻将·血战到底牌桌（川麻红金牌桌 v21 装配）。
 *
 * 与 DdzBoard/PdkBoard 同一套边界：只收 props、只 emit（不读 store）；
 * 所有合法性/番数/可响应动作都来自 `MahjongPlayerView`（`claimsForMe`/`activeSeats`/
 * `tingTiles` 等），客户端只做**展示性**选择与按钮禁用。
 *
 * v21 装配契约：
 *  - 布局：`mahjongTableLayoutV21`（四家扇区 / 64×90 座位牌：头像 64 + 金币条 26；单字角标落在头像盒内 / 牌河固定环 19+N /
 *    听牌固定带 / 决策带只盖自家河 / 居中操作条复用决策带槽位）；
 *  - 牌河：claimed 过滤（`visibleDiscards`）后的可见数组 + 布局窗口字段；副露在 Board 兄弟层；
 *  - 手牌张数 = 实际渲染张数（`displayTiles` / `revealedHands`），`drawnSlot` 独立布尔；
 *  - 听牌只在 `play/claim/rob` 相位展示（exchange/lack 门控）；
 *  - 座位牌内只有头像/金币（微乐风）；缺/状态/庄/托四槽浮标按 `layout.cornerBadges` 贴角独立渲染；
 *  - 点击座位牌（或信息卡重试）emit `seat-info`（本组件不拉网络），信息卡贴 `mahjongSeatInfoAnchor`；
 *  - 提示（再点一次出牌 / 先打完X）移入 Hub 状态行，无 `.mj__hand-hint` 浮条；
 *  - 无新 JS 计时器。
 */
import { computed, inject, onMounted, onUnmounted, ref, watch, type CSSProperties } from 'vue';
import { hintIconSrc } from '../../../game/ui-icons';
import {
  MAHJONG_SUIT_NAMES,
  buildMahjongRuleSummary,
  buildMahjongRuleSummaryCompact,
  sortTiles,
  tileLabel,
  isHongzhongVariant,
  isXlchFlow,
  isValidMahjongExchangePick,
  tileType,
  type MahjongAction,
  type MahjongClaimOption,
  type MahjongHuInfo,
  type MahjongMeldView,
  type MahjongPhase,
  type MahjongPlayerView,
  type MahjongSuit,
  type Tile,
} from '@fight-the-landlord/protocol';
import { CANVAS_METRICS_KEY } from '../../../composables/useLandscapeCanvas';
import {
  mahjongHudScale,
  mahjongTableLayoutV21,
  type MeldLayoutV21,
  type Rect,
  type RiverLayoutV21,
  type SeatLoadV21,
  type TableInputV21,
} from '../../../game/mahjong-layout-v21';
import {
  claimSource,
  visibleDiscards,
  visibleIndexMap,
  type ClaimSourceInfo,
  type VisibleDiscardsOpts,
} from '../../../game/mahjong-claims';
import { meldKey, parseMeldKey } from '../../../game/mahjong-keys';
import { lackRecommendationOf } from '../../../game/mahjong-lack-recommend';
import {
  SEAT_INFO_CARD_H,
  SEAT_INFO_CARD_W,
  mahjongSeatInfoAnchor,
} from '../../../game/mahjong-info-anchor';
import type { SeatStatsState } from '../../../game/seat-stats';
import MahjongSeatChip from './MahjongSeatChip.vue';
import MahjongSeatInfoCard from './MahjongSeatInfoCard.vue';
import MahjongHandBacks from './MahjongHandBacks.vue';
import MahjongRiver from './MahjongRiver.vue';
import MahjongHub from './MahjongHub.vue';
import MahjongTile from './MahjongTile.vue';
import MahjongMeld from './MahjongMeld.vue';
import MahjongSeatCallout from './MahjongSeatCallout.vue';
import MahjongDecisionTray from './MahjongDecisionTray.vue';
import MahjongPlayActions from './MahjongPlayActions.vue';
import { haptic } from '../../../feedback/haptics';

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
  /** 按座位的玩家预设头像 ID（缺省/非法回落首字） */
  seatAvatars?: Record<number, string>;
  /** 按座位的名册玩家 ID（缺省 = 无 ID，不请求战绩；仅用于信息卡判断可拉取性，不展示）。 */
  seatIds?: Record<number, string>;
  /** 按座位的玩家麻将战绩 UI 状态（信息卡底部三格）。 */
  seatStats?: Record<number, SeatStatsState>;
  levelName: string | null;
}>();

const emit = defineEmits<{
  (e: 'mahjong', action: MahjongAction, windowId?: string): void;
  /** 手牌被点选（换三张多选 / 出牌选中；选牌音效由页面接线，Board 不碰音频）。 */
  (e: 'select'): void;
  (e: 'trustee', on: boolean): void;
  (e: 'more'): void;
  (e: 'leave'): void;
  /** 打开座位信息卡 / 信息卡重试拉取战绩（页面接线决定是否请求）。 */
  (e: 'seat-info', seat: number): void;
}>();

type Side = 'top' | 'left' | 'right' | 'self';

const me = computed(() => props.mySeat ?? 0);
const ghostTypeSet = computed(() => new Set(props.view?.ghostTypes ?? []));
function isGhostTile(tile: Tile): boolean {
  return ghostTypeSet.value.has(tileType(tile));
}
/** 鬼牌默认不可出；只有手牌全为鬼牌时允许打出（无牌可打例外）。 */
function isGhostBlocked(tile: Tile): boolean {
  if (!isGhostTile(tile)) return false;
  return (props.view?.hand ?? []).some((t) => !isGhostTile(t));
}
const seatCount = computed(() => (props.view?.playerCount === 2 ? 2 : 4));
const isTwoPlayer = computed(() => seatCount.value === 2);
const leftSeat = computed(() => (isTwoPlayer.value ? -1 : (me.value + 3) % 4));
const rightSeat = computed(() => (isTwoPlayer.value ? -1 : (me.value + 1) % 4));
const topSeat = computed(() => (me.value + (isTwoPlayer.value ? 1 : 2)) % seatCount.value);

/** revealedHands 防御性排序：服务端返回可能是原始未排序的手牌顺序。 */
const sortedRevealedHands = computed(() =>
  props.view?.revealedHands.map((r) => ({ ...r, tiles: sortTiles(r.tiles) })) ?? [],
);

const stageMetrics = inject(CANVAS_METRICS_KEY, null);
const canvas = computed(() => stageMetrics?.value ?? { width: 1334, height: 750, scale: 1 });
const hudScale = computed(() => mahjongHudScale(canvas.value.scale));
const canvasH = computed(() =>
  Number.isFinite(canvas.value.height) && canvas.value.height > 0 ? canvas.value.height : 750,
);

const view = computed(() => props.view);
const phase = computed(() => props.view?.state ?? null);
const hubPhase = computed<MahjongPhase>(() => phase.value ?? 'draw');
const hand = computed<readonly Tile[]>(() => sortTiles(props.view?.hand ?? []));
const myRevealed = computed(
  () => sortedRevealedHands.value.find((r) => r.seat === me.value) ?? null,
);
const wallCount = computed(() => props.view?.wallCount ?? 0);
const dealerSeat = computed(() => props.view?.dealerSeat ?? 0);
const activeSeats = computed<number[]>(() => [...(props.view?.activeSeats ?? [])]);
const amActive = computed(() => activeSeats.value.includes(me.value));
/** v18 缺门出牌引导：只在「我的出牌回合」暴露必打缺门。 */
const mustDiscardSuit = computed(() =>
  phase.value === 'play' && amActive.value ? (props.view?.mustDiscardSuit ?? null) : null,
);
const mustDiscardName = computed(() =>
  mustDiscardSuit.value === null ? '' : MAHJONG_SUIT_NAMES[mustDiscardSuit.value],
);
const myClaims = computed<MahjongClaimOption[]>(() => [...(props.view?.claimsForMe ?? [])]);
/** 血流成河：所有 xlch 差异化行为一律以此为门控（xzdd/缺省 = 血战零变化）。 */
const isXlch = computed(() => isXlchFlow(props.view?.variant));
const isTdh = computed(() => props.view?.variant === 'tdh');
const isSx = computed(() => props.view?.variant === 'sx');
const isErmj = computed(() => props.view?.variant === 'ermj');
const declaredTingSeats = computed<boolean[]>(() => props.view?.declaredTing ?? []);
const isSxMyDeclared = computed(
  () => isSx.value && declaredTingSeats.value[me.value] === true,
);
/** 我是否已胡（血流已胡不退场，`isOut` 仍专用于血战退场态）。 */
const huedXlch = computed(
  () => isXlch.value && (props.view?.huInfos ?? []).some((h) => h.seat === me.value),
);
/** S3：红中玩法规则读取（镜像 hzRulesOf：hz 变体 + preset='chengdu_hz' + hz；旧视图缺字段按 null）。 */
const hzHongzhong = computed(() => {
  const v = props.view;
  if (!v || !isHongzhongVariant(v.variant ?? 'xzdd')) return null;
  if (v.mahjongRules?.preset !== 'chengdu_hz' || !v.mahjongRules.hz) return null;
  return v.mahjongRules.hz.hongzhong;
});
/** S6：exchangeable=true 时换三张允许红中补任意花色（旧视图/缺字段按 false 不抛）。 */
const exchangeAllowRedDragon = computed(() => hzHongzhong.value?.exchangeable === true);
function isRedDragonTile(t: Tile): boolean {
  return t.s === 4 && t.r === 1;
}
/** 血流已胡摸到红中且 discardable=false：放宽摸一打一（任意非红中 / 仅红中兜底）。 */
const hzRedFallbackRelax = computed(() => {
  const hz = hzHongzhong.value;
  if (!hz || hz.discardable !== false || !huedXlch.value) return false;
  const draw = props.view?.lastDrawTile;
  return !!draw && isRedDragonTile(draw);
});
/** 手牌区唯一渲染源：血战已胡 ⇒ 亮牌快照；血流已胡者继续渲染本人手牌。 */
const shownRevealedHand = computed(() => (huedXlch.value ? null : myRevealed.value));

const myTrustee = computed(() => props.view?.trustees[me.value] ?? false);
const sceneBase = computed<number | null>(() => props.view?.baseScore ?? null);
const tingTiles = computed<readonly Tile[]>(() => props.view?.tingTiles ?? []);
/** v21 D8：听牌只在 play/claim/rob 展示（服务端 lack 阶段也可能下发）。 */
const tingVisible = computed(
  () => phase.value === 'play' || phase.value === 'claim' || phase.value === 'rob',
);
const myIsOut = computed(() => props.view?.isOut?.[me.value] ?? false);
const myHuShown = computed(() =>
  (props.view?.huInfos ?? []).some((h) => h.seat === me.value),
);
const myTingVisible = computed(
  () => tingVisible.value && !myIsOut.value && !huedXlch.value && !myHuShown.value,
);
const shownTingTiles = computed<readonly Tile[]>(() =>
  myTingVisible.value ? tingTiles.value : [],
);
/** 听牌文案：ermj 额外展示最高结构番；其他变体保持「听 N 张」。 */
const tingLabelText = computed(() => {
  const n = shownTingTiles.value.length;
  if (n === 0) return '';
  const maxFan = props.view?.maxFanForMe;
  return isErmj.value && typeof maxFan === 'number'
    ? `听 ${n} 张 · 最高结构番 ${maxFan} 番`
    : `听 ${n} 张`;
});

const claimSrc = computed<ClaimSourceInfo>(() =>
  props.view
    ? claimSource(props.view, me.value)
    : { tile: null, sourceSeat: null, canClick: false, claimSourceMeldKey: null },
);

const discardClickTarget = ref<Tile | null>(null);

const visibleClaims = computed<MahjongClaimOption[]>(() => {
  if (!huedXlch.value) return myClaims.value;
  if (phase.value === 'claim' || phase.value === 'rob') {
    return myClaims.value.filter((o) => o.claim === 'hu' || o.claim === 'pass');
  }
  if (phase.value === 'play') {
    return myClaims.value.filter((o) => {
      if (o.claim !== 'gang' || !o.tile) return true;
      const t = o.tile;
      return hand.value.filter((x) => x.s === t.s && x.r === t.r).length < 4;
    });
  }
  return myClaims.value;
});
const filteredClaims = computed<MahjongClaimOption[]>(() => {
  const target = discardClickTarget.value;
  if (!target) return visibleClaims.value;
  const type = tileType(target);
  // 「过」不属于某个牌型过滤，始终保留（D10：只在服务端未给 pass 时省略）。
  return visibleClaims.value.filter(
    (o) => o.claim === 'pass' || (o.tile != null && tileType(o.tile) === type),
  );
});

function riverOf(seat: number): RiverLayoutV21 {
  if (seat === topSeat.value) return layout.value.rivers.top;
  if (seat === leftSeat.value) return layout.value.rivers.left;
  if (seat === rightSeat.value) return layout.value.rivers.right;
  return layout.value.rivers.own;
}
function claimSourceIndexFor(seat: number): number | null {
  if (!claimSrc.value.canClick || claimSrc.value.sourceSeat !== seat) return null;
  const latest = riverOf(seat).latestIndex;
  return latest !== null && latest >= 0 ? latest : null;
}
function onDiscardClick(seat: number, payload: { tile: Tile; index: number }): void {
  if (!claimSrc.value.canClick || claimSrc.value.sourceSeat !== seat) return;
  const sourceIndex = claimSourceIndexFor(seat);
  if (sourceIndex === null || payload.index !== sourceIndex) return;
  discardClickTarget.value =
    discardClickTarget.value && tileType(discardClickTarget.value) === tileType(payload.tile)
      ? null
      : payload.tile;
}
const claimsSignature = computed(() =>
  myClaims.value
    .map(
      (o) =>
        `${o.claim}:${o.tile ? tileType(o.tile) : '-'}:${(o.tiles ?? []).map(tileType).sort().join('.')}`,
    )
    .join(','),
);
const claimSourceSignature = computed(() => {
  const src = claimSrc.value;
  return `${src.canClick}:${src.sourceSeat ?? '-'}:${src.tile ? tileType(src.tile) : '-'}`;
});
watch(phase, (to) => {
  if (to !== 'claim') discardClickTarget.value = null;
});
watch(claimsSignature, () => {
  discardClickTarget.value = null;
});
watch(claimSourceSignature, () => {
  discardClickTarget.value = null;
});

const meldsBySeat = computed<MahjongMeldView[][]>(() =>
  props.view?.melds ?? Array.from({ length: seatCount.value }, () => []),
);
const serverDiscards = computed<Tile[][]>(() =>
  props.view?.discards ?? Array.from({ length: seatCount.value }, () => []),
);
function visibleOptsFor(seat: number): VisibleDiscardsOpts {
  return {
    phase: phase.value ?? 'play',
    windowId: props.view?.windowId ?? null,
    seat,
    sourceSeat: claimSrc.value.sourceSeat === seat ? seat : null,
  };
}
const visibleBySeat = computed<Tile[][]>(() => {
  if (!props.view) return Array.from({ length: seatCount.value }, () => []);
  return Array.from({ length: seatCount.value }, (_, seat) => seat).map((seat) =>
    visibleDiscards(serverDiscards.value[seat] ?? [], meldsBySeat.value, visibleOptsFor(seat)),
  );
});

// —— 摸牌分离 / display 顺序（保留 T9 行为） ——
const drawnType = ref<number | null>(null);
const prevHandTypes = ref<number[]>([]);
let handBootstrapped = false;
function findAdded(prev: number[], next: number[]): number | null {
  const counts = new Map<number, number>();
  for (const t of prev) counts.set(t, (counts.get(t) ?? 0) + 1);
  for (const t of next) {
    const c = counts.get(t) ?? 0;
    if (c > 0) counts.set(t, c - 1);
    else return t;
  }
  return null;
}
function sameTypes(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false;
  const counts = new Map<number, number>();
  for (const t of a) counts.set(t, (counts.get(t) ?? 0) + 1);
  for (const t of b) {
    const c = counts.get(t) ?? 0;
    if (c <= 0) return false;
    counts.set(t, c - 1);
  }
  return true;
}
watch(
  () => (props.view?.hand ?? []).map((t) => tileType(t)),
  (next) => {
    if (!handBootstrapped) {
      handBootstrapped = true;
      prevHandTypes.value = next;
      return;
    }
    const prev = prevHandTypes.value;
    if (sameTypes(prev, next)) return;
    drawnType.value = next.length === prev.length + 1 ? findAdded(prev, next) : null;
    prevHandTypes.value = next;
  },
  { immediate: true },
);
watch(
  () => props.view?.state,
  (to) => {
    if (to === 'exchange' || to === 'ended' || to === undefined) drawnType.value = null;
  },
);
interface HandEntry {
  tile: Tile;
  drawn: boolean;
  dealNonce: number | null;
}
/**
 * 当前行动者视图的 lastDrawTile（含杠后补牌）：即使手牌数减少（杠换牌）也能定位摸牌位。
 * 仅在 play 且我是 currentPlayer 时服务端才下发；非本人/非 play 恒 null。
 */
const serverDrawnType = computed<number | null>(() => {
  if (phase.value !== 'play') return null;
  if ((props.view?.currentPlayer ?? -1) !== me.value) return null;
  const last = props.view?.lastDrawTile;
  return last ? tileType(last) : null;
});
const effectiveDrawnType = computed<number | null>(() =>
  serverDrawnType.value !== null ? serverDrawnType.value : drawnType.value,
);
const displayTiles = computed<HandEntry[]>(() => {
  const entries = hand.value.map((t) => ({ tile: t, drawn: false, dealNonce: dealEpoch.value }));
  const drawnTarget = effectiveDrawnType.value;
  if (drawnTarget === null) return entries;
  const idx = entries.findIndex((e) => tileType(e.tile) === drawnTarget);
  if (idx < 0) return entries;
  const [entry] = entries.splice(idx, 1);
  return [...entries, { tile: entry!.tile, drawn: true, dealNonce: null }];
});

// —— v21 布局输入：实际渲染张数 + 独立 drawnSlot ——
function revealedFor(seat: number) {
  return sortedRevealedHands.value.find((r) => r.seat === seat) ?? null;
}
const loads = computed<TableInputV21>(() => {
  const seatLoad = (seat: number): SeatLoadV21 => {
    const rev = revealedFor(seat);
    let handCount: number;
    if (seat === me.value) {
      handCount = shownRevealedHand.value
        ? shownRevealedHand.value.tiles.length
        : displayTiles.value.length;
    } else {
      handCount = rev ? rev.tiles.length : (props.view?.cardCounts[seat] ?? 0);
    }
    const drawnSlot =
      seat === me.value &&
      !shownRevealedHand.value &&
      displayTiles.value.some((e) => e.drawn);
    return {
      discards: visibleBySeat.value[seat]?.length ?? 0,
      meldSizes: (props.view?.melds[seat] ?? []).map((m) => m.tiles.length),
      handCount: Math.max(1, handCount),
      drawnSlot,
      revealed: rev !== null,
    };
  };
  return {
    self: seatLoad(me.value),
    top: seatLoad(topSeat.value),
    left: seatLoad(leftSeat.value),
    right: seatLoad(rightSeat.value),
    tingCount: shownTingTiles.value.length,
  };
});
const layout = computed(() =>
  mahjongTableLayoutV21(canvas.value.width, canvas.value.height, loads.value, {
    hudScale: hudScale.value,
  }),
);
const rootVars = computed<Record<string, string>>(() => {
  const h = layout.value.hud;
  return {
    '--mj-u': `${layout.value.u}`,
    '--mj-hs': `${h}`,
    '--mj-hs-hub': `${Math.min(h, 1.15)}`,
    '--mj-hs-tray': `${h}`,
    '--mj-hs-lack': `${Math.min(h, 1.2)}`,
    '--mj-hs-soft': `${Math.min(h, 1.15)}`,
    '--mj-hs-bar': `${Math.min(h, 1.3)}`,
  };
});

function rectStyle(r: Rect) {
  return {
    position: 'absolute' as const,
    left: `${r.left}px`,
    top: `${r.top}px`,
    width: `${r.width}px`,
    height: `${r.height}px`,
  };
}
const handStyle = computed(() => ({
  ...rectStyle(layout.value.hand.rect),
  gap: `${layout.value.hand.gap}px`,
  '--mj-tile-lift': `${layout.value.hand.lift}px`,
}));
const tingStyle = computed(() => ({
  ...rectStyle(layout.value.ting.rect),
  display: 'grid',
  gridTemplateColumns: `repeat(${Math.max(1, layout.value.ting.cols)}, ${layout.value.ting.tileW}px)`,
  gridAutoRows: `${layout.value.ting.tileH}px`,
  gap: `${layout.value.ting.gap}px`,
}));
const tingLabelStyle = computed(() => ({
  position: 'absolute' as const,
  left: `${layout.value.ting.rect.left - 8 * layout.value.u}px`,
  top: `${layout.value.ting.rect.top + layout.value.ting.rect.height / 2}px`,
  transform: 'translate(-100%, -50%)',
}));
const hubStyle = computed(() => ({
  position: 'absolute' as const,
  left: `${layout.value.hub.cx - 80}px`,
  top: `${layout.value.hub.cy - 80}px`,
  width: '160px',
  height: '160px',
  transform: `scale(${layout.value.u})`,
  transformOrigin: 'center',
}));
const trusteeMaskStyle = computed(() => ({
  bottom: `${canvasH.value - (layout.value.hand.rect.top - 8 * layout.value.u)}px`,
}));

// —— 顶栏规则摘要 / 弹层 ——
const compactRules = computed(() =>
  props.view
    ? buildMahjongRuleSummaryCompact(props.view.mahjongRules, props.view.variant ?? 'xzdd', props.view.playerCount)
    : '',
);
const rulesAria = computed(() =>
  compactRules.value ? `规则：${compactRules.value}` : '',
);
const fullRules = computed(() =>
  props.view
    ? buildMahjongRuleSummary(props.view.mahjongRules, props.view.variant ?? 'xzdd', props.view.playerCount)
    : '',
);
const rulesOpen = ref(false);
/** 当前打开信息卡的座位（null = 未打开）；打开/重试均 emit `seat-info` 由页面拉战绩。 */
const infoSeat = ref<number | null>(null);
function openSeatInfo(seat: number): void {
  if (props.settlementRevealed) return;
  rulesOpen.value = false;
  infoSeat.value = seat;
  emit('seat-info', seat);
}
function closeSeatInfo(): void {
  infoSeat.value = null;
}
watch(
  () => props.settlementRevealed,
  (on) => {
    infoSeat.value = null;
    if (on) rulesOpen.value = false;
  },
);
watch(
  () => props.view?.roomCode,
  () => {
    infoSeat.value = null;
    rulesOpen.value = false;
  },
);

/** 顶栏标题：场次 + 底分合成一行。 */
const barTitle = computed(() => {
  const parts: string[] = [];
  if (props.levelName) parts.push(props.levelName);
  if (sceneBase.value !== null) parts.push(`底分 ${sceneBase.value}`);
  return parts.join(' · ');
});

// —— last-discard：serverDiscards 绝对下标 → 可见窗口 latest ——
const initialDiscards = props.view?.discards ?? [];
function seededLastAbs(seat: number): number | null {
  const len = initialDiscards[seat]?.length ?? 0;
  return len > 0 ? len - 1 : null;
}
const lastDiscardAbs = ref<Array<number | null>>(
  Array.from({ length: seatCount.value }, (_, seat) => seededLastAbs(seat)),
);
const prevDiscardLens = ref<number[]>(
  Array.from({ length: seatCount.value }, (_, seat) => initialDiscards[seat]?.length ?? 0),
);
watch(
  () => (props.view?.discards ?? []).map((d) => d.length),
  (lens) => {
    for (let seat = 0; seat < seatCount.value; seat += 1) {
      const len = lens[seat] ?? 0;
      const prev = prevDiscardLens.value[seat] ?? 0;
      if (len > prev) lastDiscardAbs.value[seat] = len - 1;
      else if (len < prev) lastDiscardAbs.value[seat] = null;
      prevDiscardLens.value[seat] = len;
    }
  },
);
function latestIndexFor(seat: number, river: RiverLayoutV21): number | null {
  const abs = lastDiscardAbs.value[seat];
  if (abs == null) return null;
  const map = visibleIndexMap(
    serverDiscards.value[seat] ?? [],
    meldsBySeat.value,
    visibleOptsFor(seat),
  );
  const vis = map[abs];
  if (vis == null || vis < 0) return null;
  if (vis < river.windowStart || vis >= river.windowStart + river.windowCount) return null;
  return vis - river.windowStart;
}

// —— 发牌：dealEpoch / dealNonce ——
const dealEpoch = ref<number | null>(
  props.view &&
    props.view.version === 1 &&
    (props.view.state === 'exchange' || props.view.state === 'lack')
    ? 1
    : null,
);
const seenRevealedSeats = new Set<number>((props.view?.revealedHands ?? []).map((r) => r.seat));
const revealNonce = ref(0);
const seenHuCounts = new Map<number, number>();
const initialBootDone = ref(false);
const seenMeldKeys = new Set<string>();
const newMeldKeySet = ref<Set<string>>(new Set());
const maxHuSeen = ref(props.view?.huInfos.length ?? 0);
const huFlashKey = ref(0);

watch(
  () => props.view?.state,
  (to, from) => {
    if (to === 'exchange' && from !== 'exchange' && props.view?.version === 1) {
      dealEpoch.value = props.view?.version ?? null;
      seenRevealedSeats.clear();
      revealNonce.value = 0;
      seenHuCounts.clear();
      maxHuSeen.value = props.view?.huInfos.length ?? 0;
    }
  },
);
watch(
  () => props.view?.revealedHands.map((r) => r.seat),
  (seats, prev) => {
    if (!seats) return;
    if (prev === undefined) {
      for (const seat of seats) seenRevealedSeats.add(seat);
      return;
    }
    let added = false;
    for (const seat of seats) {
      if (!seenRevealedSeats.has(seat)) {
        seenRevealedSeats.add(seat);
        added = true;
      }
    }
    if (added) revealNonce.value += 1;
  },
);

const handSelectable = computed(() => {
  if (shownRevealedHand.value) return false;
  if (!props.interactive || props.settlementArrived) return false;
  if (phase.value === 'exchange') return amActive.value;
  if (phase.value === 'play') return amActive.value;
  return false;
});

const selected = ref<number[]>([]);
const lastClickIndex = ref<number>(-1);
const lastClickTime = ref<number>(0);
const lackBlockedHint = ref(false);
watch(handSelectable, () => {
  lackBlockedHint.value = false;
});
watch(
  () => hand.value.map(tileType).join(','),
  () => {
    selected.value = [];
    lastClickIndex.value = -1;
    lackBlockedHint.value = false;
  },
);

// —— T30 血流摸一打一 / 山西报听摸一打一 ——
const lastDrawTile = computed<Tile | null>(() =>
  (huedXlch.value || isSxMyDeclared.value) && phase.value === 'play'
    ? (props.view?.lastDrawTile ?? null)
    : null,
);
const lastDrawIndex = computed<number | null>(() => {
  const draw = lastDrawTile.value;
  if (!draw) return null;
  const entries = displayTiles.value;
  const drawnIdx = entries.findIndex(
    (e) => e.drawn && e.tile.s === draw.s && e.tile.r === draw.r,
  );
  if (drawnIdx >= 0) return drawnIdx;
  const anyIdx = entries.findIndex((e) => e.tile.s === draw.s && e.tile.r === draw.r);
  return anyIdx >= 0 ? anyIdx : null;
});
const drawOnly = computed(() => lastDrawIndex.value !== null && !hzRedFallbackRelax.value);
watch([drawOnly, lastDrawIndex], () => {
  if (!drawOnly.value) return;
  if (selected.value.length !== 1 || selected.value[0] !== lastDrawIndex.value) {
    selected.value = [];
  }
  lastClickIndex.value = -1;
});
watch(mustDiscardSuit, (suit) => {
  if (suit !== null && selected.value.some((i) => displayTiles.value[i]?.tile.s !== suit)) {
    selected.value = [];
    lastClickIndex.value = -1;
  }
  lackBlockedHint.value = false;
});
function isLackFirst(entry: HandEntry): boolean {
  return mustDiscardSuit.value !== null && entry.tile.s === mustDiscardSuit.value;
}
function isLackBlocked(entry: HandEntry): boolean {
  return mustDiscardSuit.value !== null && entry.tile.s !== mustDiscardSuit.value;
}
/** S3：discardable=false 时，手中仍有非红中牌则红中不可打（服务端权威，这里只做展示拦截）。 */
function isHzRedBlocked(tile: Tile): boolean {
  const hz = hzHongzhong.value;
  if (!hz || hz.discardable !== false) return false;
  if (!isRedDragonTile(tile)) return false;
  return hand.value.some((t) => !isRedDragonTile(t));
}
function dealOffsetX(index: number): string {
  const count = displayTiles.value.filter((e) => !e.drawn).length;
  const center = (count - 1) / 2;
  const pitch = layout.value.hand.tileW + layout.value.hand.gap;
  return `${Math.round((center - index) * pitch)}px`;
}
function handTileBind(entry: HandEntry, i: number) {
  const lockedByDraw = drawOnly.value && i !== lastDrawIndex.value;
  return {
    tile: entry.tile,
    direction: 'my' as const,
    w: layout.value.hand.tileW,
    h: layout.value.hand.tileH,
    ghost: isGhostTile(entry.tile),
    selected: selected.value.includes(i),
    class: {
      'anim-deal-in-radial':
        entry.dealNonce != null && entry.dealNonce === dealEpoch.value && !entry.drawn,
      'mj__hand-tile--drawn': entry.drawn,
      'mj__hand-tile--last-draw': lastDrawIndex.value !== null && i === lastDrawIndex.value,
      'mj__hand-tile--lack-first': isLackFirst(entry),
      'mj__hand-tile--lack-blocked': isLackBlocked(entry),
      'mj__hand-tile--draw-muted': lockedByDraw,
    },
    style: {
      '--ftl-delay': `${i * 30}ms`,
      '--mj-deal-x': dealOffsetX(i),
    },
  };
}
const drawnWrapStyle = computed(() => ({
  width: `${layout.value.hand.tileW}px`,
  height: `${layout.value.hand.tileH}px`,
  marginLeft: `${layout.value.hand.drawnGap - layout.value.hand.gap}px`,
}));

function onTileClick(index: number): void {
  if (!handSelectable.value) return;
  if (drawOnly.value && index !== lastDrawIndex.value) {
    lastClickIndex.value = -1;
    return;
  }
  const guard = mustDiscardSuit.value;
  const entry = displayTiles.value[index];
  if (guard !== null && entry && entry.tile.s !== guard) {
    lackBlockedHint.value = true;
    lastClickIndex.value = -1;
    return;
  }
  if (phase.value === 'play' && entry && isHzRedBlocked(entry.tile)) {
    lackBlockedHint.value = false;
    lastClickIndex.value = -1;
    return;
  }
  if (phase.value === 'play' && entry && isGhostBlocked(entry.tile)) {
    lackBlockedHint.value = false;
    lastClickIndex.value = -1;
    return;
  }
  if (
    phase.value === 'exchange' &&
    entry &&
    !exchangeAllowRedDragon.value &&
    !selected.value.includes(index) &&
    isRedDragonTile(entry.tile)
  ) {
    lackBlockedHint.value = false;
    lastClickIndex.value = -1;
    return;
  }
  lackBlockedHint.value = false;
  emit('select');
  haptic('light');
  if (phase.value === 'exchange') {
    const at = selected.value.indexOf(index);
    if (at >= 0) selected.value.splice(at, 1);
    else if (selected.value.length < 3) selected.value.push(index);
    lastClickIndex.value = -1;
    return;
  }
  const now = Date.now();
  const isDoubleClick =
    lastClickIndex.value === index && now - lastClickTime.value < 400;
  if (isDoubleClick) {
    const target = displayTiles.value[index];
    if (target && !props.busy) {
      submit({ type: 'discard', tile: target.tile });
      selected.value = [];
      lastClickIndex.value = -1;
    }
    return;
  }
  selected.value =
    selected.value.length === 1 && selected.value[0] === index ? [] : [index];
  lastClickIndex.value = index;
  lastClickTime.value = now;
}

const selectedTiles = computed<Tile[]>(() =>
  selected.value
    .map((i) => displayTiles.value[i]?.tile)
    .filter((t): t is Tile => t !== undefined),
);
const exchangeReady = computed(
  () =>
    phase.value === 'exchange' &&
    isValidMahjongExchangePick(selectedTiles.value, exchangeAllowRedDragon.value),
);

function submit(action: MahjongAction): void {
  emit('mahjong', action, props.view?.windowId);
}
function onExchange(): void {
  if (!exchangeReady.value || props.busy) return;
  submit({ type: 'exchange', tiles: selectedTiles.value });
}
function onLack(suit: MahjongSuit): void {
  if (props.busy) return;
  submit({ type: 'lack', suit });
}
function onDiscard(): void {
  const tile = selectedTiles.value[0];
  if (!tile || props.busy) return;
  if (drawOnly.value) {
    const draw = lastDrawTile.value;
    if (!draw || tile.s !== draw.s || tile.r !== draw.r) return;
  }
  if (phase.value === 'play' && isHzRedBlocked(tile)) return;
  if (phase.value === 'play' && isGhostBlocked(tile)) return;
  submit({ type: 'discard', tile });
}
function onTrustee(on: boolean): void {
  emit('trustee', on);
}
function selfGangAction(tile: Tile): MahjongAction {
  const count = hand.value.filter((t) => t.s === tile.s && t.r === tile.r).length;
  return count >= 4
    ? { type: 'concealedGang', tile }
    : { type: 'addedGang', tile };
}
function onTrayClaim(opt: MahjongClaimOption): void {
  if (props.busy) return;
  submit({
    type: 'claim',
    claim: opt.claim,
    ...(opt.claim === 'chi' && opt.tiles ? { tiles: opt.tiles } : {}),
  });
}
function onTrayPass(): void {
  if (props.busy) return;
  submit({ type: 'claim', claim: 'pass' });
}
function onPlayDiscard(): void {
  onDiscard();
}
function onPlayHu(opt: MahjongClaimOption): void {
  if (props.busy) return;
  void opt;
  submit({ type: 'selfDrawHu' });
}
function onPlayGang(opt: MahjongClaimOption): void {
  if (props.busy || !opt.tile) return;
  submit(selfGangAction(opt.tile));
}
function onPlayTing(tile: Tile): void {
  if (props.busy) return;
  submit({ type: 'declareTing', tile });
}

function nameOf(seat: number): string {
  if (seat === me.value) return '我';
  return props.seatNames[seat] || `玩家${seat}`;
}
function relationLabelOf(side: Side): string {
  if (side === 'right') return '下家';
  if (side === 'top') return isTwoPlayer.value ? '对手' : '对家';
  if (side === 'left') return '上家';
  return '';
}
function seatBalance(seat: number): number | null {
  return props.balances[seat] ?? null;
}
/** 座位牌 / 信息卡昵称：自家固定「我」，其他家缺省「玩家{seat}」。 */
function seatInfoName(seat: number): string {
  if (seat === me.value) return props.seatNames[seat] || '我';
  return props.seatNames[seat] || `玩家${seat}`;
}
/** 信息卡状态标签（按顺序：庄 / 缺 / 托管中 / 胡 / 听 / 已出局）。 */
function seatStatusTags(seat: number): string[] {
  const v = seatView(seat);
  const tags: string[] = [];
  if (seat === dealerSeat.value) tags.push('庄');
  if (v.lackSuit !== null) tags.push(`缺${MAHJONG_SUIT_NAMES[v.lackSuit]}`);
  if (v.trustee) tags.push('托管中');
  if (v.huCount > 0) tags.push(v.huCount > 1 ? `胡×${v.huCount}` : '胡');
  else if (v.declaredTing) tags.push('已报听');
  else if (v.ting) tags.push('听');
  if (v.isOut) tags.push('已出局');
  return tags;
}
/** 座位牌根 aria-label：昵称 + 关系（自家省略）+ 千分位金币 + 状态标签。 */
function seatCardAriaLabel(seat: number, side: Side): string {
  const parts: string[] = [seatInfoName(seat)];
  if (side !== 'self') parts.push(relationLabelOf(side));
  const balance = seatBalance(seat);
  if (balance !== null) parts.push(`金币 ${balance.toLocaleString('en-US')}`);
  parts.push(...seatStatusTags(seat));
  return parts.join('，');
}

const SEAT_DIRECTIONS = ['my', 'top', 'left', 'right'] as const;
type Direction = (typeof SEAT_DIRECTIONS)[number];
function directionOf(seat: number): Direction {
  if (seat === me.value) return 'my';
  if (seat === topSeat.value) return 'top';
  if (seat === leftSeat.value) return 'left';
  if (seat === rightSeat.value) return 'right';
  return 'my';
}
function slotOf(seat: number): Side {
  if (seat === me.value) return 'self';
  if (seat === topSeat.value) return 'top';
  if (seat === leftSeat.value) return 'left';
  return 'right';
}

/** 打开中的信息卡：贴座位牌外侧展开并夹在画布内（坐标 = layout 输出 px）。 */
const infoCard = computed<{ seat: number; side: Side; rect: Rect } | null>(() => {
  if (infoSeat.value === null) return null;
  const seat = infoSeat.value;
  const side = slotOf(seat);
  // 卡片内部尺寸走 `--mj-u × --mj-hs`（layout.hud 最大 1.4），外框同步乘 hud，
  // 否则窄画布（hud=1.4）时内容会撑满甚至裁切卡片。
  const r2 = (n: number): number => Math.round(n * 100) / 100;
  const cardW = r2(SEAT_INFO_CARD_W * layout.value.u * layout.value.hud);
  const cardH = r2(SEAT_INFO_CARD_H * layout.value.u * layout.value.hud);
  const rect = mahjongSeatInfoAnchor(
    layout.value.seatPlates[side],
    side,
    cardW,
    cardH,
    canvas.value.width,
    canvas.value.height,
  );
  return { seat, side, rect };
});

function seatActiveLevel(seat: number): 'strong' | 'line' | null {
  switch (phase.value) {
    case 'claim':
    case 'rob':
      if (seat === me.value && amActive.value) return 'strong';
      if (seat === props.view?.currentPlayer) return 'line';
      return null;
    case 'play':
      return seat === props.view?.currentPlayer ? 'strong' : null;
    case 'exchange':
    case 'lack':
      return seat === me.value && amActive.value ? 'strong' : null;
    default:
      return null;
  }
}

// —— 长按手牌看牌型 ——
const handHintIndex = ref<number | null>(null);
function onTileLongPress(index: number) {
  if (!handSelectable.value || phase.value !== 'play') return;
  if (props.settlementArrived) return;
  handHintIndex.value = index;
}
function closeHandHint() {
  handHintIndex.value = null;
}
watch(phase, () => {
  handHintIndex.value = null;
  lackBlockedHint.value = false;
});
watch(() => hand.value.length, () => {
  handHintIndex.value = null;
});
const handHintAffected = computed(() => {
  if (handHintIndex.value === null) return null;
  const hintEntry = displayTiles.value[handHintIndex.value];
  if (!hintEntry) return null;
  const handWithout = displayTiles.value.filter((_, i) => i !== handHintIndex.value!);
  const stillHas = handWithout.some((e) => tileType(e.tile) === tileType(hintEntry.tile));
  return { tile: hintEntry.tile, stillSafe: !stillHas };
});

// —— 状态文案（提示移入 Hub，D15）——
const endReason = computed(() => props.view?.isOut.filter(Boolean).length ?? 0);
const statusText = computed(() => {
  if (phase.value === 'ended') {
    if (isTdh.value || isSx.value || isErmj.value) {
      return (props.view?.huInfos.length ?? 0) > 0 ? '胡牌' : '流局';
    }
    if (isXlch.value) {
      return (props.view?.huInfos.length ?? 0) > 0 ? '牌墙摸完' : '荒庄';
    }
    return endReason.value > 0 ? `已胡${endReason.value}家` : '本局结束';
  }
  switch (phase.value) {
    case 'exchange':
      return amActive.value
        ? exchangeAllowRedDragon.value
          ? '选3张（红中可补花）'
          : '选同花3张'
        : '等待换三张';
    case 'lack':
      return amActive.value ? '请定缺' : '等待定缺';
    case 'play':
      if (!amActive.value) return '等待出牌';
      if (lackBlockedHint.value && mustDiscardSuit.value !== null) {
        return `先打完${mustDiscardName.value}`;
      }
      if (selected.value.length === 1) return '再点一次出牌';
      if (mustDiscardSuit.value !== null) return `先打完${mustDiscardName.value}`;
      return '请出牌';
    case 'claim':
    case 'rob':
      return amActive.value ? '请响应' : '等待响应';
    default:
      return '';
  }
});

// —— 胡牌信息按座汇总 ——
const huBySeat = computed(() => {
  const last = new Map<number, MahjongHuInfo>();
  const count = new Map<number, number>();
  for (const info of props.view?.huInfos ?? []) {
    last.set(info.seat, info);
    count.set(info.seat, (count.get(info.seat) ?? 0) + 1);
  }
  return { last, count };
});
function lastHuFor(seat: number): MahjongHuInfo | null {
  return huBySeat.value.last.get(seat) ?? null;
}
function huCountFor(seat: number): number {
  return huBySeat.value.count.get(seat) ?? 0;
}

// —— 座位牌 / 角标 / 牌背 / 河 / 副露层 props ——
const seatEntries = computed<Array<{ side: Side; seat: number }>>(() => {
  const entries: Array<{ side: Side; seat: number }> = [
    { side: 'top', seat: topSeat.value },
    { side: 'left', seat: leftSeat.value },
    { side: 'right', seat: rightSeat.value },
    { side: 'self', seat: me.value },
  ];
  return entries.filter((e) => e.seat >= 0);
});
function seatTingVisible(seat: number): boolean {
  if (!tingVisible.value) return false;
  if (props.view?.isOut?.[seat]) return false;
  if (
    isXlch.value &&
    (props.view?.huInfos ?? []).some((h) => h.seat === seat)
  ) {
    return false;
  }
  return (props.view?.tingSeats ?? []).includes(seat);
}
function seatView(seat: number) {
  return {
    cardCount: props.view?.cardCounts[seat] ?? 0,
    lackSuit: props.view?.lackSuits[seat] ?? null,
    hu: lastHuFor(seat),
    huCount: huCountFor(seat),
    isOut: props.view?.isOut[seat] ?? false,
    trustee: props.view?.trustees[seat] ?? false,
    ting: seatTingVisible(seat),
    declaredTing: declaredTingSeats.value[seat] === true,
    revealed: revealedFor(seat),
  };
}
interface BadgeState {
  /** 角标单字（万/筒/条）；牌桌色块只显示单字。 */
  lackChar: string | null;
  /** 全称（缺万/缺筒/缺条）；保留给 aria / 信息卡。 */
  lackText: string | null;
  lackKind: 'wan' | 'tong' | 'tiao' | null;
  statusText: string | null;
  statusKind: 'hu' | 'ting' | null;
  dealer: boolean;
  trustee: boolean;
}
const SUIT_KINDS = ['wan', 'tong', 'tiao'] as const;
const badgesBySeat = computed<Record<number, BadgeState>>(() => {
  const out: Record<number, BadgeState> = {};
  for (let seat = 0; seat < seatCount.value; seat += 1) {
    const v = seatView(seat);
    const lackSuit = v.lackSuit;
    let statusText: string | null = null;
    let statusKind: BadgeState['statusKind'] = null;
    if (v.hu) {
      if (seat !== me.value) {
        statusText = v.huCount > 1 ? `胡×${v.huCount}` : '胡';
        statusKind = 'hu';
      }
    } else if (v.declaredTing) {
      statusText = '已报听';
      statusKind = 'ting';
    } else if (v.ting) {
      statusText = '听';
      statusKind = 'ting';
    }
    out[seat] = {
      lackChar: lackSuit === null ? null : MAHJONG_SUIT_NAMES[lackSuit],
      lackText: lackSuit === null ? null : `缺${MAHJONG_SUIT_NAMES[lackSuit]}`,
      lackKind: lackSuit === null ? null : SUIT_KINDS[lackSuit]!,
      statusText,
      statusKind,
      dealer: seat === dealerSeat.value,
      trustee: v.trustee,
    };
  }
  return out;
});
function chipProps(seat: number) {
  const v = seatView(seat);
  return {
    name: nameOf(seat),
    avatar: props.seatAvatars?.[seat] ?? '',
    balance: seatBalance(seat),
    isMe: seat === me.value,
    isOut: v.isOut,
    activeLevel: seatActiveLevel(seat),
    winner:
      phase.value === 'ended' && (v.isOut || (isXlch.value && lastHuFor(seat) !== null)),
  };
}
function backsProps(seat: number) {
  const v = seatView(seat);
  const isTop = seat === topSeat.value;
  const isLeft = seat === leftSeat.value;
  if (isTop) {
    const backs = layout.value.backs.top;
    return {
      count: v.revealed ? 0 : v.cardCount,
      direction: 'top' as const,
      tileW: backs.tileW,
      tileH: backs.tileH,
      gap: backs.gap,
      pitch: 0,
      revealed: v.revealed,
      dealNonce: dealEpoch.value,
      tail: v.cardCount >= 14,
      revealNonce: revealNonce.value,
    };
  }
  const backs = isLeft ? layout.value.backs.left : layout.value.backs.right;
  return {
    count: v.revealed ? 0 : v.cardCount,
    direction: (isLeft ? 'left' : 'right') as 'left' | 'right',
    tileW: backs.tileW,
    tileH: backs.tileH,
    gap: backs.gap,
    pitch: backs.pitch,
    revealed: v.revealed,
    revealedCols: backs.cols,
    dealNonce: dealEpoch.value,
    tail: v.cardCount >= 14,
    revealNonce: revealNonce.value,
  };
}
function riverMelds(seat: number) {
  return (props.view?.melds[seat] ?? []).map((m, i) => {
    const key = meldKey(seat, m, i);
    return { key, meld: m, pop: newMeldKeySet.value.has(key) };
  });
}
function meldLayoutOf(side: Side): MeldLayoutV21 {
  return layout.value.melds[side];
}
function meldLayerStyle(side: Side): CSSProperties {
  const ml = meldLayoutOf(side);
  return {
    ...rectStyle(ml.rect),
    display: 'flex',
    flexDirection: ml.axis === 'column' ? 'column' : 'row',
    alignItems: ml.axis === 'column' ? 'flex-start' : 'center',
    justifyContent: 'center',
    gap: `${ml.groupGap}px`,
    overflow: 'visible',
  };
}
const meldLayerEntries = computed<Array<{ side: Side; seat: number }>>(() => {
  const entries: Array<{ side: Side; seat: number }> = [
    { side: 'top', seat: topSeat.value },
    { side: 'left', seat: leftSeat.value },
    { side: 'right', seat: rightSeat.value },
    { side: 'self', seat: me.value },
  ];
  return entries.filter((e) => e.seat >= 0);
});
const riverEntries = computed<Array<{ dir: Direction; seat: number }>>(() => {
  const entries: Array<{ dir: Direction; seat: number }> = [
    { dir: 'top', seat: topSeat.value },
    { dir: 'left', seat: leftSeat.value },
    { dir: 'right', seat: rightSeat.value },
    { dir: 'my', seat: me.value },
  ];
  return entries.filter((e) => e.seat >= 0);
});
function localRect(r: Rect | null, origin: Rect): Rect | null {
  return r
    ? { left: r.left - origin.left, top: r.top - origin.top, width: r.width, height: r.height }
    : null;
}
function riverProps(seat: number) {
  const river = riverOf(seat);
  const isSource = claimSrc.value.canClick && claimSrc.value.sourceSeat === seat;
  return {
    discards: visibleBySeat.value[seat] ?? [],
    direction: directionOf(seat),
    tileW: river.tileW,
    tileH: river.tileH,
    gap: river.gap,
    cols: river.cols,
    rows: river.rows,
    interactive: isSource,
    claimSourceIndex: claimSourceIndexFor(seat),
    windowStart: river.windowStart,
    windowCount: river.windowCount,
    latestIndex: latestIndexFor(seat, river),
    badgeCount: river.badgeCount,
    badgeRect: localRect(river.badgeRect, river.rect),
  };
}
const hubPointerDir = computed<Side | null>(() =>
  phase.value === 'play' && props.view ? slotOf(props.view.currentPlayer) : null,
);

// —— 决策带 / 居中操作条（v21 D10/D12/D13）——
/** 抢杠窗口生产形态 = state='claim' + windowId='rob:N'；兼容 state='rob'。 */
const isRob = computed(
  () => phase.value === 'rob' || props.view?.windowId?.startsWith('rob:') === true,
);
const isClaimWindow = computed(() => phase.value === 'claim' || isRob.value);
type TrayMode = 'claim' | 'rob' | 'exchange' | 'exchangeWait' | 'lack' | 'lackWait';
const decisionMode = computed<TrayMode | null>(() => {
  if (
    !props.view ||
    !props.interactive ||
    props.settlementArrived ||
    props.settlementRevealed ||
    myTrustee.value
  ) {
    return null;
  }
  if (isClaimWindow.value) {
    if (!amActive.value || visibleClaims.value.length === 0) return null;
    return isRob.value ? 'rob' : 'claim';
  }
  if (phase.value === 'exchange') return amActive.value ? 'exchange' : 'exchangeWait';
  if (phase.value === 'lack') return amActive.value ? 'lack' : 'lackWait';
  return null;
});
const showDecisionTray = computed(() => decisionMode.value !== null);
function tileLabelOf(t: Tile): string {
  if (t.s <= 2) return `${MAHJONG_SUIT_NAMES[t.s]}${t.r}`;
  return tileLabel(t);
}
const trayCaption = computed(() => {
  if (decisionMode.value === 'rob') {
    return `抢杠胡 · 来自 ${nameOf(props.view?.currentPlayer ?? 0)} 的杠牌`;
  }
  if (decisionMode.value === 'claim') {
    const sourceSeat = claimSrc.value.sourceSeat ?? props.view?.currentPlayer ?? 0;
    const srcTile =
      claimSrc.value.tile ?? visibleBySeat.value[sourceSeat]?.slice(-1)[0] ?? null;
    const label = srcTile ? tileLabelOf(srcTile) : '';
    return `${nameOf(sourceSeat)} 打出 ${label} · 请响应`;
  }
  return '';
});
const exchangeResultForTray = computed(() =>
  phase.value === 'lack' ? (props.view?.exchangeResult ?? null) : null,
);
const exchangeSubmittedCount = computed(() => Math.max(0, 4 - activeSeats.value.length));
const lackWaitingCount = computed(() => activeSeats.value.length);
const playHuOption = computed(
  () => visibleClaims.value.find((o) => o.claim === 'hu') ?? null,
);
const playGangOptions = computed(() =>
  visibleClaims.value.filter((o) => o.claim === 'gang'),
);
/** 山西麻将报听候选（仅当前行动者 play 阶段有值；未选中合法报听牌时 null）。 */
const playTingTiles = computed<readonly Tile[]>(() =>
  isSx.value && phase.value === 'play' ? (props.view?.declareTingTiles ?? []) : [],
);
const selectedTingTile = computed<Tile | null>(() => {
  if (playTingTiles.value.length === 0) return null;
  const picked = selectedTiles.value[0];
  if (!picked || selectedTiles.value.length !== 1) return null;
  return playTingTiles.value.find((t) => t.s === picked.s && t.r === picked.r) ?? null;
});
const playActionsVisible = computed(
  () =>
    !!props.view &&
    phase.value === 'play' &&
    (props.view.currentPlayer ?? -1) === me.value &&
    props.interactive &&
    !props.settlementArrived &&
    !props.settlementRevealed &&
    !myTrustee.value,
);
/** 方案 B：选中 1 张或有胡/杠/报听可选时才显示居中操作条。 */
const playBarVisible = computed(
  () =>
    playActionsVisible.value &&
    (selected.value.length === 1 ||
      playHuOption.value !== null ||
      playGangOptions.value.length > 0 ||
      playTingTiles.value.length > 0),
);

const lackRecommendation = computed<MahjongSuit | null>(() => {
  if (phase.value !== 'lack' || !amActive.value) return null;
  return lackRecommendationOf(hand.value);
});

// —— SeatCallout 统一事件队列（合并原 HuBanner 与座位事件大字；不双播）——
function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}
interface CalloutInputEvent {
  seat: number;
  main: string;
  sub?: string;
}
interface CalloutEvent extends CalloutInputEvent {
  seq: number;
}
const calloutQueue = ref<CalloutInputEvent[]>([]);
const currentCallout = ref<CalloutEvent | null>(null);
const calloutAtVersion = ref<number | null>(null);
let calloutSeqCounter = 0;
function showNextCallout(): void {
  calloutSeqCounter += 1;
  const next = calloutQueue.value.shift() ?? null;
  currentCallout.value = next ? { ...next, seq: calloutSeqCounter } : null;
  calloutAtVersion.value = props.view?.version ?? null;
}
function enqueueCallout(ev: CalloutInputEvent): void {
  calloutQueue.value.push(ev);
  if (!currentCallout.value) showNextCallout();
}
function onCalloutDone(): void {
  showNextCallout();
}
function calloutActiveFor(seat: number): { main: string; sub?: string } | null {
  const cur = currentCallout.value;
  if (!cur || cur.seat !== seat) return null;
  return cur.sub === undefined ? { main: cur.main } : { main: cur.main, sub: cur.sub };
}
const huInfosBySeat = computed<Record<number, MahjongHuInfo[]>>(() => {
  const out: Record<number, MahjongHuInfo[]> = { 0: [], 1: [], 2: [], 3: [] };
  for (const info of props.view?.huInfos ?? []) {
    if (out[info.seat]) out[info.seat]!.push(info);
  }
  return out;
});
function countHuBySeat(infos: readonly MahjongHuInfo[]): Map<number, number> {
  const counts = new Map<number, number>();
  for (const info of infos) counts.set(info.seat, (counts.get(info.seat) ?? 0) + 1);
  return counts;
}
watch(
  () => props.view?.huInfos.length,
  (next, prev) => {
    if (next === undefined) return;
    if (prev === undefined) {
      maxHuSeen.value = Math.max(maxHuSeen.value, next);
      return;
    }
    if (next <= maxHuSeen.value) return;
    maxHuSeen.value = next;
    if (!prefersReducedMotion()) huFlashKey.value += 1;
  },
);
let motionQuery: MediaQueryList | null = null;
let motionLegacy = false;
function onReducedMotionChange(e: MediaQueryListEvent): void {
  if (e.matches) huFlashKey.value = 0;
}
onMounted(() => {
  const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  if (!mq) return;
  motionQuery = mq;
  if (typeof mq.addEventListener === 'function') {
    mq.addEventListener('change', onReducedMotionChange);
  } else if (typeof mq.addListener === 'function') {
    motionLegacy = true;
    mq.addListener(onReducedMotionChange);
  }
});
onUnmounted(() => {
  if (motionQuery) {
    if (motionLegacy && typeof motionQuery.removeListener === 'function') {
      motionQuery.removeListener(onReducedMotionChange);
    } else if (typeof motionQuery.removeEventListener === 'function') {
      motionQuery.removeEventListener('change', onReducedMotionChange);
    }
  }
  motionLegacy = false;
  motionQuery = null;
});
watch(
  () => props.view?.huInfos,
  (infos, prev) => {
    if (!infos) return;
    if (prev === undefined) {
      for (const [seat, n] of countHuBySeat(infos)) seenHuCounts.set(seat, n);
      return;
    }
    const newlyAdded: Array<{ seat: number; fan: number; selfDraw: boolean }> = [];
    const nthBySeat = new Map<number, number>();
    for (const info of infos) {
      const nth = (nthBySeat.get(info.seat) ?? 0) + 1;
      nthBySeat.set(info.seat, nth);
      if (nth > (seenHuCounts.get(info.seat) ?? 0)) {
        newlyAdded.push({ seat: info.seat, fan: info.fan, selfDraw: info.selfDraw });
      }
    }
    for (const [seat, nth] of nthBySeat) {
      seenHuCounts.set(seat, Math.max(seenHuCounts.get(seat) ?? 0, nth));
    }
    for (const ev of newlyAdded) {
      enqueueCallout({
        seat: ev.seat,
        main: ev.selfDraw ? '自摸' : '胡',
        ...(ev.fan > 0 ? { sub: isSx.value ? `得分 ${ev.fan}` : `${ev.fan} 番` } : {}),
      });
    }
  },
  { deep: true },
);
watch(
  () => props.view?.version,
  (v) => {
    if (!currentCallout.value) return;
    if (!prefersReducedMotion()) return;
    if (calloutAtVersion.value === (v ?? null)) return;
    showNextCallout();
  },
);
watch(
  () => props.settlementRevealed,
  (on) => {
    if (on) {
      calloutQueue.value = [];
      currentCallout.value = null;
    }
  },
);
function bootstrapSeen(): void {
  for (const [seat, n] of countHuBySeat(props.view?.huInfos ?? [])) seenHuCounts.set(seat, n);
  (props.view?.melds ?? []).forEach((seatMelds, seat) => {
    seatMelds.forEach((m, i) => seenMeldKeys.add(meldKey(seat, m, i)));
  });
  initialBootDone.value = true;
}
bootstrapSeen();
watch(
  () => props.view?.melds,
  (allMelds, prev) => {
    if (!allMelds) return;
    // 首个非空 view（重连/中途进房/挂载时 view 为 null）只 seed，不补播事件/动画。
    if (prev === undefined) {
      allMelds.forEach((seatMelds, seat) => {
        seatMelds.forEach((m, i) => seenMeldKeys.add(meldKey(seat, m, i)));
      });
      initialBootDone.value = true;
      return;
    }
    if (!initialBootDone.value) return;
    const prevPongs = new Set(
      [...seenMeldKeys]
        .map((key) => parseMeldKey(key))
        .filter((k): k is NonNullable<typeof k> => k?.kind === 'peng')
        .map((k) => `${k.seat}:${k.tileType}`),
    );
    const added: Array<{
      seat: number;
      kind: 'peng' | 'gang' | 'angang' | 'chi';
      tileType: number;
    }> = [];
    allMelds.forEach((seatMelds, seat) => {
      seatMelds.forEach((m, i) => {
        const k = meldKey(seat, m, i);
        if (!seenMeldKeys.has(k)) {
          seenMeldKeys.add(k);
          newMeldKeySet.value.add(k);
          const parsed = parseMeldKey(k);
          if (parsed) added.push(parsed);
        }
      });
    });
    for (const ev of added) {
      // 自家副露由副露牌弹出 + 音效反馈；座位 callout 只给其他三家（2026-12-26）。
      if (props.mySeat !== null && ev.seat === props.mySeat) continue;
      let main: string;
      if (ev.kind === 'peng') main = '碰';
      else if (ev.kind === 'chi') main = '吃';
      else if (ev.kind === 'angang') main = '下雨';
      else main = prevPongs.has(`${ev.seat}:${ev.tileType}`) ? '杠' : '刮风';
      enqueueCallout({ seat: ev.seat, main });
    }
  },
  { deep: true },
);
function onMeldPopDone(key: string) {
  newMeldKeySet.value.delete(key);
}
</script>

<template>
  <view class="mj" :style="rootVars">
    <view class="mj__felt" aria-hidden="true">
      <view class="mj__felt-line" />
    </view>

    <view class="mj__bar">
      <view class="mj__bar-left">
        <button type="button" class="mj__back" aria-label="返回大厅" @click="emit('leave')">
          <image
            class="mj__back-icon"
            src="/static/ui/back_arrow.png"
            mode="aspectFit"
            aria-hidden="true"
          />
        </button>
        <text v-if="barTitle" class="mj__bar-title">{{ barTitle }}</text>
        <text v-if="roomCode" class="mj__bar-sub">房间 {{ roomCode }}</text>
      </view>
      <button
        v-if="compactRules"
        type="button"
        class="mj__bar-rules"
        :aria-label="rulesAria"
        @click="rulesOpen = true"
      >规则</button>
      <view class="mj__bar-right">
        <button
          v-if="!settlementRevealed && phase !== 'ended'"
          type="button"
          class="mj__bar-action mj__trustee"
          :class="{ 'mj__bar-action--on': myTrustee }"
          :aria-pressed="myTrustee"
          @click="onTrustee(!myTrustee)"
        >托管</button>
        <button
          v-if="!settlementRevealed"
          type="button"
          class="mj__bar-action mj__more"
          @click="emit('more')"
        >更多</button>
      </view>
    </view>

    <view v-if="waitingForDeal" class="mj__waiting">已进房，等待发牌…</view>
    <template v-else>
      <view v-if="view?.ghostIndicator" class="mj__ghost-indicator">
        <text>翻鬼：{{ tileLabel(view.ghostIndicator) }}</text>
      </view>
      <!-- 四家牌河（固定环，只画弃牌） -->
      <MahjongRiver
        v-for="r in riverEntries"
        :key="`river-${r.dir}`"
        class="mj-river-slot"
        :class="`mj-river-slot--${r.dir}`"
        v-bind="riverProps(r.seat)"
        :style="rectStyle(riverOf(r.seat).rect)"
        @discard-click="onDiscardClick(r.seat, $event)"
      />

      <!-- 四家副露兄弟层 -->
      <template v-for="layer in meldLayerEntries" :key="`meld-${layer.side}`">
        <view
          v-if="riverMelds(layer.seat).length > 0"
          class="mj__meld-layer"
          :data-meld-layer="layer.side"
          :style="meldLayerStyle(layer.side)"
        >
          <view v-for="m in riverMelds(layer.seat)" :key="`${layer.side}-${m.key}`" class="mj__meld-group">
            <MahjongMeld
              :meld="m.meld"
              :direction="directionOf(layer.seat)"
              :tile-w="meldLayoutOf(layer.side).tileW"
              :tile-h="meldLayoutOf(layer.side).tileH"
              :overlap="meldLayoutOf(layer.side).overlap"
              :vertical="meldLayoutOf(layer.side).axis === 'column'"
              :pop="m.pop"
              :highlight="claimSrc.claimSourceMeldKey != null && m.key === claimSrc.claimSourceMeldKey"
              @pop-done="onMeldPopDone(m.key)"
            />
          </view>
        </view>
      </template>

      <!-- 对手牌背/亮牌 -->
      <MahjongHandBacks
        class="mj-backs-slot mj-backs-slot--top"
        v-bind="backsProps(topSeat)"
        :style="rectStyle(layout.backs.top.rect)"
      />
      <MahjongHandBacks
        v-if="!isTwoPlayer"
        class="mj-backs-slot mj-backs-slot--left"
        v-bind="backsProps(leftSeat)"
        :style="rectStyle(layout.backs.left.rect)"
      />
      <MahjongHandBacks
        v-if="!isTwoPlayer"
        class="mj-backs-slot mj-backs-slot--right"
        v-bind="backsProps(rightSeat)"
        :style="rectStyle(layout.backs.right.rect)"
      />

      <!-- 四家座位牌 + 贴角浮标 -->
      <template v-for="p in seatEntries" :key="`plate-${p.side}`">
        <MahjongSeatChip
          v-bind="chipProps(p.seat)"
          class="mj__plate"
          :data-plate="p.side"
          :side="p.side"
          :relation-label="relationLabelOf(p.side)"
          :aria-label="seatCardAriaLabel(p.seat, p.side)"
          :style="rectStyle(layout.seatPlates[p.side])"
          @click="openSeatInfo(p.seat)"
        />
        <text
          v-if="badgesBySeat[p.seat].lackChar"
          :data-badge="`${p.side}-lack`"
          class="mj__badge mj__badge--lack"
          :class="`mj__badge--${badgesBySeat[p.seat].lackKind}`"
          :style="rectStyle(layout.cornerBadges[p.side].lack)"
        >{{ badgesBySeat[p.seat].lackChar }}</text>
        <text
          v-if="badgesBySeat[p.seat].statusText"
          :data-badge="`${p.side}-status`"
          class="mj__badge mj__badge--status"
          :class="`mj__badge--${badgesBySeat[p.seat].statusKind}`"
          :style="rectStyle(layout.cornerBadges[p.side].status)"
        >{{ badgesBySeat[p.seat].statusText }}</text>
        <text
          v-if="badgesBySeat[p.seat].dealer"
          :data-badge="`${p.side}-dealer`"
          class="mj__badge mj__badge--dealer"
          :style="rectStyle(layout.cornerBadges[p.side].dealer)"
        >庄</text>
        <text
          v-if="badgesBySeat[p.seat].trustee"
          :data-badge="`${p.side}-trustee`"
          class="mj__badge mj__badge--trustee"
          :style="rectStyle(layout.cornerBadges[p.side].trustee)"
        >托</text>
      </template>

      <!-- 座位信息卡（点击座位牌打开；遮罩 z13 / 卡片 z14） -->
      <template v-if="infoSeat !== null && infoCard">
        <view class="mj__info-mask" @click="closeSeatInfo" />
        <MahjongSeatInfoCard
          class="mj-info-slot"
          :style="rectStyle(infoCard.rect)"
          :name="seatInfoName(infoSeat)"
          :avatar="seatAvatars?.[infoSeat] ?? ''"
          :balance="seatBalance(infoSeat)"
          :relation-label="infoCard.side === 'self' ? '我' : relationLabelOf(infoCard.side)"
          :status-tags="seatStatusTags(infoSeat)"
          :stats="seatStats?.[infoSeat]"
          :has-player-id="Boolean(seatIds?.[infoSeat])"
          @close="closeSeatInfo"
          @retry="emit('seat-info', infoSeat)"
        />
      </template>

      <MahjongHub
        v-if="view"
        :wall-count="wallCount"
        :seconds="seconds"
        :phase="hubPhase"
        :status-text="statusText"
        ended-text=""
        :flash-key="huFlashKey"
        :pointer-dir="hubPointerDir"
        :style="hubStyle"
        @flash-done="huFlashKey = 0"
      />

      <text v-if="shownTingTiles.length > 0" class="mj__ting-label" :style="tingLabelStyle">{{ tingLabelText }}</text>
      <view v-if="shownTingTiles.length > 0" class="mj__ting" :style="tingStyle">
        <MahjongTile
          v-for="(t, i) in shownTingTiles.slice(0, 9)"
          :key="`ting-${i}`"
          :tile="t"
          direction="my"
          :w="layout.ting.tileW"
          :h="layout.ting.tileH"
        />
      </view>

      <view class="mj__hand" :class="{ 'mj__hand--selectable': handSelectable }" :style="handStyle">
        <template v-if="shownRevealedHand">
          <MahjongTile
            v-for="(t, i) in shownRevealedHand.tiles"
            :key="`my-revealed-${i}`"
            :tile="t"
            direction="my"
            :w="layout.hand.tileW"
            :h="layout.hand.tileH"
          />
        </template>
        <template v-else>
          <template v-for="(entry, i) in displayTiles" :key="`hand-${entry.dealNonce ?? 'seed'}-${i}`">
            <view
              v-if="entry.drawn"
              class="mj__hand-drawn"
              :class="{
                'mj__hand-drawn--selected': selected.includes(i),
                'mj__hand-drawn--blocked': isLackBlocked(entry),
              }"
              :style="drawnWrapStyle"
            >
              <MahjongTile v-bind="handTileBind(entry, i)" @click="onTileClick(i)" @longpress="onTileLongPress(i)" />
              <view class="mj__hand-drawn-dot" />
            </view>
            <MahjongTile
              v-else
              v-bind="handTileBind(entry, i)"
              @click="onTileClick(i)"
              @longpress="onTileLongPress(i)"
            />
          </template>
        </template>
      </view>

      <!-- 决策带（claim/rob、exchange 选择/等待、lack 选择/等待；只盖自家河） -->
      <MahjongDecisionTray
        v-if="showDecisionTray"
        :mode="decisionMode ?? 'claim'"
        :options="filteredClaims"
        :busy="busy"
        :caption="trayCaption"
        :selected-tiles="selectedTiles"
        :selected-count="selected.length"
        :exchange-ready="exchangeReady"
        :exchange-allow-red-dragon="exchangeAllowRedDragon"
        :recommended-suit="lackRecommendation"
        :exchange-result="exchangeResultForTray"
        :submitted-count="exchangeSubmittedCount"
        :waiting-count="lackWaitingCount"
        :u="layout.u"
        :hud="layout.hud"
        :style="rectStyle(layout.prompt)"
        @claim="onTrayClaim"
        @pass="onTrayPass"
        @exchange="onExchange"
        @lack="onLack"
      />

      <!-- 四家座位 callout（事件大字 + 常驻胡牌张 chip） -->
      <template v-for="p in seatEntries" :key="`callout-${p.side}`">
        <MahjongSeatCallout
          :slot="p.side"
          :variant="p.side === 'self' ? 'row' : 'stack'"
          :style="rectStyle(layout.callouts[p.side])"
          :active="calloutActiveFor(p.seat)"
          :seq="currentCallout && currentCallout.seat === p.seat ? currentCallout.seq : 0"
          :hu-infos="huInfosBySeat[p.seat] ?? []"
          :u="layout.u"
          @done="onCalloutDone"
        />
      </template>

      <!-- 自家出牌回合：居中操作条（方案 B：选中 1 张或有胡/杠/报听可选时显示；与决策带同槽位） -->
      <MahjongPlayActions
        v-if="playBarVisible"
        :u="layout.u"
        :hud="layout.hud"
        :bar-style="rectStyle(layout.playBar)"
        :busy="busy"
        :selected-count="selected.length"
        :hu-option="playHuOption"
        :gang-options="playGangOptions"
        :ting-options="playTingTiles"
        :ting-tile="selectedTingTile"
        @discard="onPlayDiscard"
        @hu="onPlayHu"
        @gang="onPlayGang"
        @ting="onPlayTing"
      />

      <view
        v-if="myTrustee && !settlementRevealed && phase !== 'ended'"
        class="mj__trustee-mask"
        :style="trusteeMaskStyle"
        @click.stop
      >
        <text class="mj__trustee-title">托管中</text>
        <text class="mj__trustee-desc">轮到你时将自动出牌</text>
        <button
          type="button"
          class="btn btn--primary mj__trustee-cancel"
          :disabled="busy"
          @click="onTrustee(false)"
        >取消托管</button>
      </view>
    </template>

    <view v-if="rulesOpen" class="mj__rules-mask" @click="rulesOpen = false">
      <view class="mj__rules" @click.stop>
        <view class="mj__rules-head">
          <text class="mj__rules-title">规则介绍</text>
          <button type="button" class="mj__rules-close" aria-label="关闭" @click="rulesOpen = false">
            <image
              class="mj__rules-close-icon"
              src="/static/ui/icon-close.png"
              mode="aspectFit"
              aria-hidden="true"
            />
          </button>
        </view>
        <text class="mj__rules-body">{{ fullRules }}</text>
      </view>
    </view>

    <view
      v-if="handHintIndex !== null && handHintAffected"
      class="mj__hand-hint-popup"
      @click="closeHandHint"
    >
      <view class="mj__hand-hint-popup__card" @click.stop>
        <text class="mj__hand-hint-popup__title">
          打出 {{ tileLabelOf(handHintAffected.tile) }}
        </text>
        <view
          class="mj__hand-hint-popup__result"
          :class="{
            'mj__hand-hint-popup__result--safe': handHintAffected.stillSafe,
            'mj__hand-hint-popup__result--warn': !handHintAffected.stillSafe,
          }"
        >
          <image
            class="mj__hand-hint-popup__result-icon"
            :src="hintIconSrc(handHintAffected.stillSafe ? 'check' : 'warn')"
            mode="aspectFit"
            aria-hidden="true"
          />
          <text>{{ handHintAffected.stillSafe ? '仍能听牌' : '可能影响听牌' }}</text>
        </view>
        <text v-if="shownTingTiles.length > 0" class="mj__hand-hint-popup__ting">
          {{ tingLabelText }}
        </text>
      </view>
    </view>

    <slot name="overlays" />
  </view>
</template>

<style scoped lang="scss">
.mj__ghost-indicator {
  position: absolute;
  top: calc(64px * var(--mj-u, 1) + 6px);
  left: calc(14px * var(--mj-u, 1));
  z-index: 5;
  padding: 2px 8px;
  border-radius: 8px;
  background: $ftl-color-mj-frame;
  color: $ftl-color-mj-cream;
  font-size: calc(13px * var(--mj-u, 1));
  pointer-events: none;
}
@import "../../../styles/animations.scss";

.mj {
  box-sizing: border-box;
  display: block;
  width: 100%;
  height: 100%;
  padding: 0;
  position: relative;
  color: $ftl-color-text;
  font-family: "Microsoft YaHei", "PingFang SC", sans-serif;
  background: $ftl-color-mj-stage;
  overflow: hidden;
}

/* —— 全屏绒面 + 木框桌沿（纯 inset box-shadow）+ 全宽金线内框（v21 D1） —— */
.mj__felt {
  position: absolute;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  background: radial-gradient(ellipse at 50% 46%, $ftl-color-mj-felt-1 0%, $ftl-color-mj-felt-2 46%, $ftl-color-mj-felt-3 100%);
  box-shadow: inset 0 0 0 calc(12px * var(--mj-u, 1)) $ftl-color-mj-wood, inset 0 0 calc(24px * var(--mj-u, 1)) rgba($ftl-color-mj-wood-deep, 0.45);
}
.mj__felt-line {
  position: absolute;
  inset: calc(12px * var(--mj-u, 1));
  box-sizing: border-box;
  border: $ftl-hairline solid $ftl-color-mj-gold-line;
  pointer-events: none;
}

/* —— 顶栏（页面层全宽 100vw；内容贴屏幕安全边） —— */
.mj__bar {
  position: absolute;
  left: 0;
  top: 0;
  width: 100%;
  z-index: 5;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: calc(10px * var(--mj-u, 1) * var(--mj-hs-bar, 1));
  height: calc(64px * var(--mj-u, 1));
  padding: 0 calc(14px * var(--mj-u, 1) * var(--mj-hs-bar, 1));
  background: linear-gradient($ftl-color-mj-bar-top, $ftl-color-mj-lacquer);
  border-bottom: $ftl-hairline solid $ftl-color-mj-gold;
}
.mj__bar-left,
.mj__bar-right {
  display: flex;
  flex: 0 1 auto;
  align-items: center;
  gap: calc(10px * var(--mj-u, 1) * var(--mj-hs-bar, 1));
  min-width: 0;
}
.mj__bar-left {
  max-width: calc(50% - 34px * var(--mj-u, 1) * var(--mj-hs-bar, 1));
}
.mj__bar-right {
  flex: 0 0 auto;
}
.mj__bar-title {
  overflow: hidden;
  max-width: 100%;
  color: $ftl-color-mj-cream;
  font-size: calc(22px * var(--mj-u, 1) * var(--mj-hs-bar, 1));
  letter-spacing: 0.4px;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.mj__bar-sub {
  overflow: hidden;
  max-width: 100%;
  color: $ftl-color-mj-muted;
  font-size: calc(16px * var(--mj-u, 1) * var(--mj-hs-bar, 1));
  white-space: nowrap;
  text-overflow: ellipsis;
}
.mj__bar-rules {
  position: absolute;
  left: 50%;
  top: 50%;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: calc(40px * var(--mj-u, 1) * var(--mj-hs-bar, 1));
  margin: 0;
  padding: 0 calc(12px * var(--mj-u, 1) * var(--mj-hs-bar, 1));
  transform: translate(-50%, -50%);
  border: $ftl-hairline solid rgba($ftl-color-mj-gold, .6);
  border-radius: calc(10px * var(--mj-u, 1) * var(--mj-hs-bar, 1));
  background: rgba($ftl-color-mj-lacquer, .6);
  color: rgba($ftl-color-mj-cream, .92);
  font-size: calc(16px * var(--mj-u, 1) * var(--mj-hs-bar, 1));
  font-weight: 700;
  line-height: 1.2;
  white-space: nowrap;
  cursor: pointer;
  &::after {
    border: none;
  }
}
.mj__bar-action {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: calc(40px * var(--mj-u, 1) * var(--mj-hs-bar, 1));
  margin: 0;
  padding: 0 calc(10px * var(--mj-u, 1) * var(--mj-hs-bar, 1));
  border: $ftl-hairline solid rgba($ftl-color-mj-border, .85);
  border-radius: calc(10px * var(--mj-u, 1) * var(--mj-hs-bar, 1));
  background: rgba($ftl-color-mj-lacquer, .55);
  color: $ftl-color-mj-cream;
  font-size: calc(16px * var(--mj-u, 1) * var(--mj-hs-bar, 1));
  line-height: 1.2;
  &::after {
    border: none;
  }
}
.mj__bar-action--on {
  color: $ftl-color-mj-status;
}
.mj__back {
  box-sizing: border-box;
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  width: calc(40px * var(--mj-u, 1) * var(--mj-hs-bar, 1));
  height: calc(40px * var(--mj-u, 1) * var(--mj-hs-bar, 1));
  min-width: calc(40px * var(--mj-u, 1) * var(--mj-hs-bar, 1));
  min-height: calc(40px * var(--mj-u, 1) * var(--mj-hs-bar, 1));
  padding: 0;
  border: $ftl-hairline solid $ftl-color-mj-gold;
  border-radius: calc(10px * var(--mj-u, 1) * var(--mj-hs-bar, 1));
  background: transparent;
  color: $ftl-color-mj-gold;
  font-size: calc(28px * var(--mj-u, 1) * var(--mj-hs-bar, 1));
  line-height: 1;
  &::after {
    border: none;
  }
}
.mj__back-icon {
  width: calc(26px * var(--mj-u, 1) * var(--mj-hs-bar, 1));
  height: calc(26px * var(--mj-u, 1) * var(--mj-hs-bar, 1));
}

.mj__waiting {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  z-index: 5;
  max-width: 80%;
  padding: $ftl-space-4 $ftl-space-7;
  border: $ftl-hairline solid rgba($ftl-color-mj-gold, 0.4);
  border-radius: $ftl-radius-md;
  background: rgba($ftl-color-mj-lacquer, 0.85);
  color: $ftl-color-mj-cream;
  font-size: $ftl-font-md;
  text-align: center;
  white-space: nowrap;
}

/* —— 分层：河/副露 1、座位牌/听牌带 2、角标 3、操作条/决策带 4、托管 6、弹层 10、信息卡 13/14 —— */
.mj-river-slot {
  z-index: 1;
}
.mj__meld-layer {
  z-index: 1;
  pointer-events: none;
}
.mj__meld-group {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
}
.mj__plate {
  z-index: 2;
}
.mj__badge {
  position: absolute;
  z-index: 3;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  border-radius: calc(6px * var(--mj-u, 1) * var(--mj-hs, 1));
  font-size: calc(13px * var(--mj-u, 1) * var(--mj-hs, 1));
  font-weight: 700;
  line-height: 1;
  text-align: center;
  white-space: nowrap;
  pointer-events: none;
}
.mj__badge--wan {
  background: $ftl-gf-vermilion;
  color: $ftl-gf-ivory;
}
.mj__badge--tiao {
  background: $ftl-gf-jade;
  color: $ftl-gf-ivory;
}
.mj__badge--tong {
  background: $ftl-gf-azure-deep;
  color: $ftl-gf-ivory;
}
.mj__badge--dealer {
  background: $ftl-gf-gold;
  color: $ftl-gf-ink-on-gold;
}
.mj__badge--trustee {
  background: $ftl-gf-azure-deep;
  color: $ftl-gf-ivory;
}
.mj__badge--hu {
  background: $ftl-gf-gold;
  color: $ftl-gf-ink-on-gold;
}
.mj__badge--ting {
  background: $ftl-gf-jade;
  color: $ftl-gf-ivory;
}
.mj__badge--status {
  font-size: calc(12px * var(--mj-u, 1) * var(--mj-hs, 1));
}

/* —— 座位信息卡（遮罩透传点击关闭；卡片 z 高于遮罩） —— */
.mj__info-mask {
  position: absolute;
  inset: 0;
  z-index: 13;
  background: transparent;
}
.mj-info-slot {
  z-index: 14;
}

.mj__ting {
  position: absolute;
  z-index: 2;
}
.mj__ting-label {
  position: absolute;
  z-index: 2;
  padding: 2px 4px;
  border: $ftl-hairline solid $ftl-color-mj-gold;
  border-radius: 6px;
  background: rgba($ftl-color-mj-lacquer, .9);
  color: $ftl-color-mj-sheen;
  font-size: calc(12px * var(--mj-u, 1) * var(--mj-hs-soft, 1));
  line-height: 1.2;
  white-space: nowrap;
}

/* —— 手牌 —— */
.mj__hand {
  position: absolute;
  z-index: 2;
  display: flex;
  align-items: flex-end;
  justify-content: flex-start;
  overflow: visible;
}
.mj__hand :deep(.mj-tile--selected) {
  z-index: 10;
}
.mj__hand--selectable :deep(.mj-tile) {
  cursor: pointer;
}
.mj__hand :deep(.mj__hand-tile--lack-first) {
  outline: $ftl-hairline solid $ftl-color-mj-gold;
  outline-offset: 0;
}
.mj__hand :deep(.mj__hand-tile--lack-blocked) {
  opacity: .45;
}
.mj__hand :deep(.mj__hand-tile--draw-muted) {
  opacity: .6;
}
.mj__hand :deep(.mj__hand-tile--last-draw) {
  outline: $ftl-hairline solid $ftl-color-mj-gold;
  outline-offset: calc(2px * var(--mj-u, 1));
  border-radius: 3px;
}
.mj__hand :deep(.mj__hand-tile--drawn) {
  outline: $ftl-hairline solid $ftl-color-mj-highlight;
  outline-offset: calc(2px * var(--mj-u, 1));
  border-radius: 3px;
}
.mj__hand-drawn {
  position: relative;
  flex: 0 0 auto;
}
.mj__hand-drawn--selected {
  z-index: 10;
}
.mj__hand-drawn-dot {
  position: absolute;
  top: calc(-2px * var(--mj-u, 1));
  right: calc(-2px * var(--mj-u, 1));
  width: calc(8px * var(--mj-u, 1));
  height: calc(8px * var(--mj-u, 1));
  border-radius: 50%;
  background: $ftl-color-mj-gold;
  box-shadow: 0 0 calc(6px * var(--mj-u, 1)) $ftl-color-mj-gold;
  transition: transform .08s;
  pointer-events: none;
}
.mj__hand :deep(.mj-tile--selected) + .mj__hand-drawn-dot {
  transform: translateY(calc(-1 * var(--mj-tile-lift, 10px)));
}
.mj__hand-drawn--blocked .mj__hand-drawn-dot {
  opacity: .45;
}

/* —— 托管遮罩（z 6） —— */
.mj__trustee-mask {
  position: absolute;
  right: 50%;
  bottom: 96px;
  transform: translateX(50%);
  z-index: 6;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: $ftl-space-2;
  padding: $ftl-space-4 $ftl-space-7;
  border-radius: $ftl-radius-md;
  background: rgba($ftl-color-mj-lacquer, 0.85);
  border: $ftl-hairline solid rgba($ftl-color-mj-gold, 0.4);
}
.mj__trustee-title {
  color: $ftl-color-mj-gold;
  font-size: $ftl-font-md;
  font-weight: 700;
}
.mj__trustee-desc {
  color: $ftl-color-mj-muted;
  font-size: $ftl-font-sm;
}
.mj__trustee-cancel {
  margin-top: $ftl-space-2;
}

/* —— 规则弹层（z 10） —— */
.mj__rules-mask {
  position: absolute;
  inset: 0;
  z-index: 10;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, .55);
}
.mj__rules {
  box-sizing: border-box;
  width: 78%;
  max-height: 82%;
  overflow: auto;
  padding: calc(16px * var(--mj-u, 1));
  border: $ftl-hairline solid rgba($ftl-color-mj-gold, .6);
  border-radius: 12px;
  background: rgba($ftl-color-mj-lacquer, .96);
  color: $ftl-color-mj-cream;
}
.mj__rules-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: calc(8px * var(--mj-u, 1));
}
.mj__rules-title {
  color: $ftl-color-mj-gold;
  font-size: calc(18px * var(--mj-u, 1));
  font-weight: 700;
}
.mj__rules-close {
  display: flex;
  align-items: center;
  justify-content: center;
  width: calc(32px * var(--mj-u, 1));
  height: calc(32px * var(--mj-u, 1));
  padding: 0;
  border: $ftl-hairline solid $ftl-color-mj-border;
  border-radius: 8px;
  background: transparent;
  color: $ftl-color-mj-cream;
  font-size: calc(18px * var(--mj-u, 1));
  line-height: 1;
  &::after {
    border: none;
  }
}
.mj__rules-close-icon {
  width: calc(24px * var(--mj-u, 1));
  height: calc(24px * var(--mj-u, 1));
}
.mj__rules-body {
  display: block;
  color: $ftl-color-mj-cream;
  font-size: calc(12px * var(--mj-u, 1));
  line-height: 1.55;
  text-align: left;
  white-space: pre-wrap;
}

/* —— 长按手牌弹层 —— */
.mj__hand-hint-popup {
  position: fixed;
  inset: 0;
  z-index: 10;
  background: rgba(0, 0, 0, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
}
.mj__hand-hint-popup__card {
  padding: 16px 24px;
  border-radius: 12px;
  background: rgba($ftl-color-mj-lacquer, 0.92);
  border: 2px solid rgba($ftl-color-mj-gold, 0.6);
  text-align: center;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.mj__hand-hint-popup__title { color: rgba(255,255,255,0.9); font-size: 16px; }
.mj__hand-hint-popup__result {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
}
.mj__hand-hint-popup__result-icon {
  flex: 0 0 auto;
  width: 22px;
  height: 22px;
}
.mj__hand-hint-popup__result--safe { color: $ftl-color-hint-safe; font-size: 18px; font-weight: 700; }
.mj__hand-hint-popup__result--warn { color: $ftl-color-hint-warn; font-size: 18px; font-weight: 700; }
.mj__hand-hint-popup__ting { color: $ftl-color-text-muted; font-size: 12px; }

/* —— 托管取消按钮 —— */
.btn {
  @include ftl-btn;
  border-color: $ftl-color-mj-border;
  border-radius: $ftl-radius-md;
  background: rgba($ftl-color-mj-lacquer, 0.92);
  color: $ftl-color-mj-cream;
  background-image: none;
}
.btn--primary {
  border-color: $ftl-color-mj-edge;
  background: linear-gradient($ftl-color-mj-status, $ftl-color-mj-gold);
  color: $ftl-color-mj-ink;
}
.btn[disabled] {
  opacity: 0.55;
  cursor: not-allowed;
}
</style>
