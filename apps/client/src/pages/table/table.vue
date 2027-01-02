<script setup lang="ts">
/**
 * 牌桌**通用壳**（S5.2 / spec §4.10.2）。
 *
 * 壳只持有玩法无关职责：
 *  - 会话接线（`useGameSession`）、房间状态、通知（`NoticeStack`）、连接（`ConnectionOverlay`）；
 *  - 结算揭示（`useSettlementReveal`）、倒计时（`useCountdown`）、通用音效/BGM、返回/重开；
 *  - 按 `view.gameType` 渲染对应 board（首版 `DdzBoard`；S6 起 `PdkBoard`）。
 *
 * board 约定：只收 `view/mySeat/...` props、只 emit 动作（`bid/play/pass/trustee/more/leave`），
 * **不读 store**；发送、busy、通知、返回确认都在壳这一层。
 *
 * 返回大厅（K1/K3，判定链次序写死）：
 *  ① `view === null`（等待房）与 `state === 'ended'`（结算）⇒ **只导航**；
 *  ② 其余（`init/bidding/playing`）⇒ 确认弹窗 → `room.leave` 真弃局。
 *
 * 「再来一局」：只写意向 + 回玩法页（`room.match` 的唯一实现仍在玩法页）。
 */
import { computed, onMounted, onUnmounted, ref, toRef, watch } from "vue";
import {
  ErrCode,
  isDdzHandRulesConfig,
  isDdzRulesConfig,
  isMahjongSettlementResult,
  isPdkSettlementResult,
  type Card,
  type DdzHandRulesConfig,
  type DdzPlayerView,
  type DdzRulesConfig,
  type MahjongAction,
} from "@fight-the-landlord/protocol";
import ConnectionOverlay from "../../components/ConnectionOverlay.vue";
import NoticeStack from "../../components/NoticeStack.vue";
import MoreMenu from "../../components/MoreMenu.vue";
import GameRuleDialog from "../../components/GameRuleDialog.vue";
import Settlement from "../../components/Settlement.vue";
import PdkSettlement from "../../components/PdkSettlement.vue";
import MahjongSettlement from "../../components/MahjongSettlement.vue";
import DdzBoard from "../../components/table/ddz/DdzBoard.vue";
import PdkBoard from "../../components/table/pdk/PdkBoard.vue";
import MahjongBoard from "../../components/table/mahjong/MahjongBoard.vue";
import { useGameStore } from "../../stores/game";
import { CLIENT_TABLE_PLAYER_COUNTS, modeKeyFromView } from "../../gameModes";
import { recordRecentPlay } from "../../net/storage";
import { useAuthStore } from "../../stores/auth";
import { currentSession, getGameSession } from "../../composables/useGameSession";
import { useCountdown } from "../../composables/useCountdown";
/** 等待上限（`room.leave` 的 5s 本地超时）：计时器本体在 composable（R675 闸的合规落点）。 */
import { raceTimeout } from "../../composables/raceTimeout";
import { usePageAlignment } from "../../composables/usePageAlignment";
import { useAppVisibility } from "../../composables/useAppVisibility";
import { useTableSound } from "../../composables/useTableSound";
import { useRedealNotice } from "../../composables/useRedealNotice";
import { usePlayedCards } from "../../composables/usePlayedCards";
import { useSettlementReveal } from "../../composables/useSettlementReveal";
import { usePageNotices } from "../../composables/usePageNotices";
import { actionCopyFor } from "../../net/action-copy";
import type { SeatStatsState } from "../../game/seat-stats";
/** 死态 fail-fast 的拦下原因：页面据此**不写**本地提示（呈现交给 `ConnectionOverlay`）。 */
import { ConnectionDeadError } from "../../net/socket";
import {
  loadAudioPrefs,
  playBgm,
  playCue,
  preheatCues,
  stopBgm,
  stopCues,
  isMusicOn,
  isSfxOn,
  setMusicOn,
  setSfxOn,
  getVolume,
  setVolume,
} from "../../audio";
import { CUES, type CueName } from "../../audio/cues";
import {
  haptic,
  isHapticsEnabled,
  loadHapticsPrefs,
  setHapticsEnabled,
} from "../../feedback/haptics";
import LandscapeStage from "../../components/LandscapeStage.vue";
import GameConfirmDialog from "../../components/GameConfirmDialog.vue";

const store = useGameStore();
const auth = useAuthStore();
usePageAlignment("table");

/**
 * 「最近玩过」= 真正进牌桌（2026-12-29）：只看服务端权威 `store.view` 的玩法，
 * 不用 `activeModeKey` 猜测；`immediate` 覆盖挂载前 view 已存在（重连/冷启动恢复），
 * 同玩法重复 state_update 不重复写存储。
 */
const playedModeKey = computed(() => modeKeyFromView(store.view));
let recordedPlayedModeKey: string | null = null;
watch(
  playedModeKey,
  (key) => {
    if (key === null || key === recordedPlayedModeKey) return;
    recordedPlayedModeKey = key;
    recordRecentPlay(auth.userId, key);
  },
  { immediate: true },
);

/**
 * 提示单通道（提示收敛 Task 10）：`table-local`（忙锁/离开失败）与 `table-12003`
 * 由本页写；其余 WS ack 非 0 由 session notice 呈现。
 */
const notices = usePageNotices();
const { items: noticeItems } = notices;

/** 动作忙锁（board 只读该值禁用按钮）。 */
const busy = ref(false);
/** 二级弹层（D16）开合；开在壳、由 board 的「更多」emit 触发。 */
const moreOpen = ref(false);
/** 牌桌规则弹层（2026-12-23）：由「更多 → 规则」打开，按 view（或等待期 roomSnapshot）展示。 */
const ruleOpen = ref(false);
function openRules(): void {
  moreOpen.value = false;
  ruleOpen.value = true;
}

/**
 * 记牌器权益门（统一判定表，spec §2.7）：壳计算，board 只消费结果。
 *
 * ⚠️ P1-10：总开关的 `false` 有两种含义 —— 服务端明确关（权威）与配置拉取失败
 *（FAILSAFE = 未知）。后者不得覆盖本房 `game.card_counter{active}` 这个服务端权益事实。
 */
const cardCounterGate = computed(() => {
  if (!store.cardCounterEnabled) {
    /**
     * P1-10：配置拉取失败时 `cardCounterEnabled=false` 是 **FAILSAFE = 未知**，不是
     * 「服务端说关」。此时以**本房服务端权益**为准：`game.card_counter{active}` 是权威
     * entitlement（开局时下发）⇒ 已付费的记牌器不得被一次配置抖动隐藏。
     * 非 FAILSAFE（服务端明确关）仍按原语义一律不渲染。
     */
    const status = store.cardCounterStatus;
    return (
      store.clientConfigFailsafe &&
      status !== null &&
      status.roomCode === store.roomCode &&
      status.active
    );
  }
  const status = store.cardCounterStatus;
  if (status !== null && status.roomCode === store.roomCode) return status.active;
  if (
    store.cardCounterPricePerGameCoins === null ||
    store.cardCounterPricePerHourCoins === null
  ) {
    return true;
  }
  return false;
});

/** 按座位昵称 / 余额（board 只收投影，不读 store）；人数按视图（缺省 3）。 */
const seatNames = computed<Record<number, string>>(() => ({ ...store.seatNicknames }));
/** 座位头像（2026-12-29）：己座以本地会话头像**非空**覆盖（老会话空串不盖服务端值）。 */
const seatAvatars = computed<Record<number, string>>(() => ({
  ...store.seatAvatars,
  ...(store.mySeat !== null && auth.avatar ? { [store.mySeat]: auth.avatar } : {}),
}));
const balances = computed<Array<number | null>>(() => {
  const count = store.view?.playerCount ?? 3;
  return Array.from({ length: count }, (_, seat) => store.seatBalance(seat));
});
/**
 * 麻将信息卡战绩（2027-01-01）：按座位把名册 id 的 store 缓存投影成 `{ seat: 状态 }`。
 * 无 id / 未请求的座位不写入（卡片自行按 `has-player-id` 区分「…」与「—」）。
 */
const mahjongSeatStats = computed<Record<number, SeatStatsState>>(() => {
  const out: Record<number, SeatStatsState> = {};
  for (const [seatStr, id] of Object.entries(store.seatIds)) {
    const st = store.playerStats[id];
    if (st) out[Number(seatStr)] = st;
  }
  return out;
});

/**
 * S5.3：`store.view` 是 ddz/pdk/麻将联合；斗地主壳这一侧先窄化（S6/R T11 按 gameType 渲染 board）。
 * pdk/麻将视图不交给 DdzBoard（绝不把别的玩法当斗地主渲染）。
 */
const ddzView = computed<DdzPlayerView | null>(() =>
  store.view && store.view.gameType !== 'paodekuai' && store.view.gameType !== 'mahjong'
    ? (store.view as DdzPlayerView)
    : null,
);

/** 本局斗地主规则快照（形状守卫；只用于结算说明，缺失/坏形状为 undefined，不回退 roomSnapshot）。 */
const ddzRules = computed<DdzRulesConfig | undefined>(() => {
  const raw = ddzView.value?.ddzRules;
  return isDdzRulesConfig(raw) ? raw : undefined;
});
const ddzHandRules = computed<DdzHandRulesConfig | undefined>(() => {
  const raw = ddzView.value?.ddzHandRules;
  return isDdzHandRulesConfig(raw) ? raw : undefined;
});

/** S5.3：结算联合；斗地主结算面板只接旧 9 键形状（pdk/麻将各自面板）。 */
const ddzSettlement = computed(() =>
  store.settlement && !isPdkSettlementResult(store.settlement) && !isMahjongSettlementResult(store.settlement)
    ? store.settlement
    : null,
);

/** S6：跑得快视图/结算（2/3/4 人）。 */
const pdkView = computed(() =>
  store.view && store.view.gameType === 'paodekuai' ? store.view : null,
);
const isPdk = computed(() => pdkView.value !== null);
const pdkSettlement = computed(() =>
  store.settlement && isPdkSettlementResult(store.settlement) ? store.settlement : null,
);

/** T11：麻将视图/结算（4 人血战到底）。 */
const mahjongView = computed(() => store.mahjongView);
const isMahjong = computed(() => mahjongView.value !== null);
const mahjongSettlement = computed(() =>
  store.settlement && isMahjongSettlementResult(store.settlement) ? store.settlement : null,
);

/**
 * `room.leave` 的本地超时（本片 §0.3-7）：发送层对 leave 没有安全时钟。
 * 定义在首个使用点（人数闸 watch，immediate）之前 —— 否则 immediate 回调会撞 TDZ。
 */
const LEAVE_TIMEOUT_MS = 5000;

/** 斗地主人数守卫：客户端能力表不支持的人数 ⇒ 退房回大厅（旧服务端缺 playerCount 视为 3）。 */
watch(
  ddzView,
  (v) => {
    if (!v) return;
    const count = v.playerCount ?? 3;
    if (CLIENT_TABLE_PLAYER_COUNTS.doudizhu.includes(count)) return;
    const roomCode = store.roomCode;
    if (roomCode) {
      void raceTimeout(
        getGameSession()
          .client.sendQueued("room.leave", { roomCode }, 5)
          .catch(() => null),
        LEAVE_TIMEOUT_MS,
      );
    }
    notices.setNotice("ddz-unsupported", "暂不支持该人数的斗地主，已返回大厅", {
      level: "warn",
    });
    store.reset();
    auth.navigate("lobby");
  },
  { immediate: true },
);

/**
 * S6.1：客户端已实现 2/3/4 人跑得快（2026-10-25）。
 * 收到客户端未实现的人数（4）⇒ 尽力退房（必须带 roomCode，且不阻塞导航）→ 提示 → 回大厅
 *（不得把不支持的人数渲染成 3 人牌桌 —— 座位/牌数都会说谎）。
 */
watch(
  pdkView,
  (v) => {
    if (!v) return;
    if (CLIENT_TABLE_PLAYER_COUNTS.paodekuai.includes(v.playerCount)) return;
    const roomCode = store.roomCode;
    if (roomCode) {
      void raceTimeout(
        getGameSession()
          .client.sendQueued("room.leave", { roomCode }, 5)
          .catch(() => null),
        LEAVE_TIMEOUT_MS,
      );
    }
    notices.setNotice("pdk-unsupported", "暂不支持该人数的跑得快，已返回大厅", {
      level: "warn",
    });
    store.reset();
    auth.navigate("lobby");
  },
  { immediate: true },
);

/**
 * 结算面板出现时清本地提示：走查实测它们会留在遮罩后露出红边，而「本局已结束」才是事实。
 * （`clearNotice` 只清 `source:'action'`，连接类提示不受影响。）
 */
watch(
  () => store.settlement,
  (settlement) => {
    if (!settlement) return;
    notices.dismiss("table-local");
    getGameSession().clearNotice();
  },
);

const { seconds, start: startCountdown } = useCountdown({
  deadlineAt: () => store.deadlineAt,
  version: toRef(store, "currentVersion"),
});
startCountdown();

/** T11：麻将行动窗口到点（0 秒）且轮到我 ⇒ 警示音；其他玩法不受影响。 */
watch(seconds, (s) => {
  if (s !== 0) return;
  if (store.gameType !== 'mahjong' || !store.isMyTurn) return;
  playCue('MjTimeup');
});

/**
 * 项 4 预热名单：高频对局内音效。U5 的 48 条牌型播报刻意不预热（D8）。
 */
const PREHEAT_CUES = [
  "Order",
  "Rob1",
  "NoOrder",
  "Buyao1",
  "Buyao2",
  "Buyao3",
  "Baojing1",
  "Baojing2",
  "SingleLittleJoker",
  "SingleBigJoker",
  "Win",
  "Lose",
] as const satisfies readonly CueName[];

/** 音效/BGM（spec §7 / R698 / U4）：BGM 随页面挂载/卸载；视图 diff 音效在 `useTableSound`。 */
loadAudioPrefs();
loadHapticsPrefs();
preheatCues(PREHEAT_CUES);
/** T11：麻将用自己的两首 BGM（大厅/对局），其余玩法沿用斗地主牌桌 BGM。 */
const tableBgm = computed<string>(() =>
  store.gameType === 'mahjong'
    ? store.mahjongView?.state === 'play'
      ? CUES.BgmMahjongFight
      : CUES.BgmMahjong
    : CUES.BgmTable,
);
playBgm(tableBgm.value);
useTableSound();
const { visible: redealVisible, epoch: redealEpoch } = useRedealNotice();
/** 重发后本局内恒为 `redeal`（D9：不与横幅可见性绑定）。 */
const dealEnterMode = computed<"deal" | "redeal">(() =>
  redealEpoch.value > 0 ? "redeal" : "deal",
);
watch(redealEpoch, (n, o) => {
  if (n > o) haptic("medium");
});
/** 项 3：进牌桌即启动记牌累积器（单例）。 */
usePlayedCards();

/** 终局结算延迟揭示（默认 2s；2 人斗地主 3s，可「立即结算」跳过）。揭示瞬间复位「更多」开态。 */
const {
  revealed: settlementRevealed,
  receivedAt: settlementReceivedAt,
  revealNow: revealSettlementNow,
} = useSettlementReveal();
/** 2 人斗地主结算面板可临时收起「查看牌桌」。 */
const settlementMinimized = ref(false);
watch(settlementRevealed, (revealed) => {
  if (!revealed) {
    settlementMinimized.value = false;
    return;
  }
  moreOpen.value = false;
  ruleOpen.value = false;
});
/** 换房（view.roomCode 变化）时关闭规则弹层，避免展示上一房内容。 */
watch(
  () => store.roomCode,
  () => {
    ruleOpen.value = false;
  },
);
/** 2 人斗地主：结算面板「查看牌桌」按钮开关（按 settlement.playerCount 判定，3 人/跑得快/麻将不显示）。 */
const isTwoPlayerDdz = computed(() => ddzSettlement.value?.playerCount === 2);
/** settlement 变化（含直接替换）时复位查看牌桌状态。 */
watch(
  () => store.settlement,
  () => {
    settlementMinimized.value = false;
  },
);
onUnmounted(() => {
  stopBgm();
  stopCues();
});

/** 设置受控状态：初值取自音频/触感层，变更经 MoreMenu emit 回来落盘。 */
const musicOn = ref(isMusicOn());
const sfxOn = ref(isSfxOn());
const hapticsOn = ref(isHapticsEnabled());
const audioVolume = ref(getVolume());
/** T11：视图玩法到达后切换麻将/斗地主 BGM（音乐关时只更新选择，不强行播放）。 */
watch(tableBgm, (cue) => {
  if (musicOn.value) playBgm(cue);
});
function onMusic(on: boolean) {
  setMusicOn(on);
  musicOn.value = on;
  if (on) playBgm(tableBgm.value);
}
function onSfx(on: boolean) {
  setSfxOn(on);
  sfxOn.value = on;
}
function onHaptics(on: boolean) {
  setHapticsEnabled(on);
  hapticsOn.value = on;
}
function onVolume(value: number) {
  setVolume(value);
  audioVolume.value = value;
}

/** 连接相位（重连提示条 / 终态遮罩只读它）。 */
const connectionState = computed(
  () => currentSession.value?.connectionState.value ?? null,
);
function onConnectionRetry() {
  getGameSession().client.retryConnect();
}

/**
 * 发一个动作，并把服务端的应答变成玩家能看懂的一句话（➎ / R651）。
 *
 * 红线「文案 ≠ 判定」：被拒时只翻译服务端 code；合法性/轮次/能否过牌全归服务端。
 * 来源分流：忙锁 ⇒ `table-local`；12003 ⇒ 就地提示一次；其余非 0 ⇒ session notice；
 * `ConnectionDeadError` ⇒ 静默（呈现归 ConnectionOverlay）。
 */
async function send(
  type: "game.bid" | "game.play" | "game.pass" | "game.trustee",
  payload: unknown,
  windowId?: string,
) {
  if (busy.value) return;
  busy.value = true;
  notices.dismiss("table-local");
  notices.dismiss("table-12003");
  try {
    const outcome = await getGameSession().client.send(type, payload, windowId);
    if (outcome.status === "blocked") {
      if (outcome.reason instanceof ConnectionDeadError) return;
      notices.setNotice("table-local", "上一个操作尚未确认，请稍候", { level: "warn" });
      haptic("medium");
      return;
    }
    if (outcome.code === ErrCode.NOT_YOUR_TURN) {
      notices.setNotice("table-12003", actionCopyFor(ErrCode.NOT_YOUR_TURN)!, {
        level: "warn",
      });
      haptic("heavy");
      return;
    }
    if (outcome.code !== ErrCode.OK) {
      haptic("heavy");
      return;
    }
    haptic("light");
  } catch (e) {
    if (e instanceof ConnectionDeadError) return;
    throw e;
  } finally {
    busy.value = false;
  }
}

function onBid(grab: boolean): void {
  void send("game.bid", { grab });
}
function onPlay(cards: Card[]): void {
  void send("game.play", { cards });
}
function onPass(): void {
  void send("game.pass", {});
}
/** T11：麻将动作（服务端权威；窗口 id 原样回传）。 */
function onMahjong(action: MahjongAction, windowId?: string): void {
  void send("game.play", { mahjong: action }, windowId);
}
function onTrustee(on: boolean): void {
  void send("game.trustee", { on });
}
/** 麻将座位牌点击 / 信息卡重试：由 store 判断有无 id 与缓存，页面只转发。 */
function onSeatInfo(seat: number): void {
  void store.fetchPlayerStats(seat);
}

/**
 * 「再来一局」：只写一次性意向 + 回玩法页（`room.match` 的唯一实现仍在玩法页）。
 */
function onAgain() {
  if (store.selectedBaseScore === null && store.view?.baseScore != null) {
    store.setSelectedBaseScore(store.view.baseScore);
  }
  store.requestRematch();
  auth.navigate("game");
}

/**
 * 顶栏「返回大厅」的唯一处理体（K1/K3）：等待房/结算只导航；进行中确认后 `room.leave`。
 */
const leaveConfirm = ref(false);
function onBackToLobby(): void {
  const v = store.view;
  if (v === null || v.state === "ended") {
    auth.navigate("lobby");
    return;
  }
  leaveConfirm.value = true;
}
function confirmLeave(): void {
  leaveConfirm.value = false;
  void doLeave();
}

/**
 * 确认退出：发 `room.leave`，成功（或 12001 视为成功）才 reset + 回大厅。
 * 超时/非零 ⇒ 留守 + 提示，绝不假装已离场。
 */
async function doLeave(): Promise<void> {
  const roomCode = store.roomCode;
  if (!roomCode) {
    auth.navigate("lobby");
    return;
  }
  notices.dismiss("table-local");
  const outcome = await raceTimeout(
    getGameSession()
      .client.sendQueued("room.leave", { roomCode }, 5)
      .catch(() => null),
    LEAVE_TIMEOUT_MS,
  );
  if (outcome === null || outcome === "timeout" || outcome.status !== "sent") {
    notices.setNotice("table-local", "退出失败，请重试", { level: "error" });
    return;
  }
  if (outcome.code === ErrCode.OK || outcome.code === ErrCode.ROOM_NOT_FOUND) {
    if (outcome.code === ErrCode.ROOM_NOT_FOUND) getGameSession().clearNotice();
    store.reset();
    auth.navigate("lobby");
    return;
  }
  notices.setNotice("table-local", "退出失败，请重试", { level: "error" });
}

/** 回前台补快照的节流窗口（项 1）。 */
const FOREGROUND_RESYNC_THROTTLE_MS = 500;
const appVisibility = useAppVisibility();
let lastForegroundResyncAt = 0;
appVisibility.onShow(() => {
  if (store.currentVersion < 0 || store.view === null) return;
  if (!getGameSession().client.connected) return;
  const now = Date.now();
  if (now - lastForegroundResyncAt < FOREGROUND_RESYNC_THROTTLE_MS) return;
  lastForegroundResyncAt = now;
  void getGameSession().client.resync();
});

onMounted(() => {
  if (store.currentVersion >= 0 && store.view === null) {
    void getGameSession().client.resync();
  }
});
</script>

<template>
  <LandscapeStage backdrop="table">
    <DdzBoard
      v-if="!isPdk && !isMahjong"
      :view="ddzView"
      :my-seat="store.mySeat"
      :seconds="seconds"
      :busy="busy"
      :interactive="store.settlement === null"
      :settlement-arrived="store.settlement !== null"
      :settlement-revealed="settlementRevealed"
      :waiting-for-deal="store.waitingForDeal"
      :room-code="store.roomCode"
      :seat-names="seatNames"
      :seat-avatars="seatAvatars"
      :balances="balances"
      :level-name="store.viewLevelName"
      :card-counter-gate="cardCounterGate && ddzView?.playerCount !== 2"
      :redeal-visible="redealVisible"
      :redeal-epoch="redealEpoch"
      :deal-enter-mode="dealEnterMode"
      @bid="onBid"
      @play="onPlay"
      @pass="onPass"
      @trustee="onTrustee"
      @more="moreOpen = true"
      @leave="onBackToLobby"
      @skip-reveal="revealSettlementNow"
    >
      <template #overlays>
        <view
          v-if="store.settlement && settlementRevealed && !settlementMinimized"
          class="table__scrim"
        />
        <Settlement
          v-if="ddzSettlement && settlementRevealed && !settlementMinimized"
          :settlement="ddzSettlement"
          :settlement-received-at="settlementReceivedAt ?? undefined"
          :show-inspect="isTwoPlayerDdz"
          :ddz-rules="ddzRules"
          :ddz-hand-rules="ddzHandRules"
          @inspect="settlementMinimized = true"
          @again="onAgain"
          @back="auth.navigate('lobby')"
        />
        <button
          v-if="isTwoPlayerDdz && ddzSettlement && settlementRevealed && settlementMinimized"
          type="button"
          class="table__settlement-restore"
          @click="settlementMinimized = false"
        >
          返回结算
        </button>
        <MoreMenu
          v-if="moreOpen && !settlementRevealed"
          :music-on="musicOn"
          :sfx-on="sfxOn"
          :haptics-on="hapticsOn"
          :volume="audioVolume"
          @close="moreOpen = false"
          @rules="openRules"
          @music="onMusic"
          @sfx="onSfx"
          @haptics="onHaptics"
          @volume="onVolume"
        />
        <ConnectionOverlay
          v-if="connectionState !== null && connectionState.phase !== 'connected'"
          :state="connectionState"
          @retry="onConnectionRetry"
          @back="auth.navigate('lobby')"
          @relogin="auth.clearLocalSession()"
        />
      </template>
    </DdzBoard>

    <PdkBoard
      v-else-if="isPdk"
      :view="pdkView"
      :my-seat="store.mySeat"
      :seconds="seconds"
      :busy="busy"
      :interactive="store.settlement === null"
      :settlement-arrived="store.settlement !== null"
      :settlement-revealed="settlementRevealed"
      :waiting-for-deal="store.waitingForDeal"
      :room-code="store.roomCode"
      :seat-names="seatNames"
      :seat-avatars="seatAvatars"
      :balances="balances"
      :level-name="store.viewLevelName"
      @play="onPlay"
      @pass="onPass"
      @trustee="onTrustee"
      @more="moreOpen = true"
      @leave="onBackToLobby"
    >
      <template #overlays>
        <view
          v-if="store.settlement && settlementRevealed"
          class="table__scrim"
        />
        <Settlement
          v-if="ddzSettlement && settlementRevealed"
          :settlement="ddzSettlement"
          :settlement-received-at="settlementReceivedAt ?? undefined"
          @again="onAgain"
          @back="auth.navigate('lobby')"
        />
        <PdkSettlement
          v-if="pdkSettlement && settlementRevealed"
          :settlement="pdkSettlement"
          :settlement-received-at="settlementReceivedAt ?? undefined"
          @again="onAgain"
          @back="auth.navigate('lobby')"
        />
        <MoreMenu
          v-if="moreOpen && !settlementRevealed"
          :music-on="musicOn"
          :sfx-on="sfxOn"
          :haptics-on="hapticsOn"
          :volume="audioVolume"
          @close="moreOpen = false"
          @rules="openRules"
          @music="onMusic"
          @sfx="onSfx"
          @haptics="onHaptics"
          @volume="onVolume"
        />
        <ConnectionOverlay
          v-if="connectionState !== null && connectionState.phase !== 'connected'"
          :state="connectionState"
          @retry="onConnectionRetry"
          @back="auth.navigate('lobby')"
          @relogin="auth.clearLocalSession()"
        />
      </template>
    </PdkBoard>

    <MahjongBoard
      v-else
      :view="mahjongView"
      :my-seat="store.mySeat"
      :seconds="seconds"
      :busy="busy"
      :interactive="store.settlement === null"
      :settlement-arrived="store.settlement !== null"
      :settlement-revealed="settlementRevealed"
      :waiting-for-deal="store.waitingForDeal"
      :room-code="store.roomCode"
      :seat-names="seatNames"
      :seat-avatars="seatAvatars"
      :balances="balances"
      :seat-ids="store.seatIds"
      :seat-stats="mahjongSeatStats"
      :level-name="store.viewLevelName"
      @mahjong="onMahjong"
      @seat-info="onSeatInfo"
      @select="playCue('MjSort')"
      @trustee="onTrustee"
      @more="moreOpen = true"
      @leave="onBackToLobby"
    >
      <template #overlays>
        <view
          v-if="store.settlement && settlementRevealed"
          class="table__scrim"
        />
        <MahjongSettlement
          v-if="mahjongSettlement && settlementRevealed"
          :settlement="mahjongSettlement"
          :settlement-received-at="settlementReceivedAt ?? undefined"
          @again="onAgain"
          @back="auth.navigate('lobby')"
        />
        <MoreMenu
          v-if="moreOpen && !settlementRevealed"
          :music-on="musicOn"
          :sfx-on="sfxOn"
          :haptics-on="hapticsOn"
          :volume="audioVolume"
          @close="moreOpen = false"
          @rules="openRules"
          @music="onMusic"
          @sfx="onSfx"
          @haptics="onHaptics"
          @volume="onVolume"
        />
        <ConnectionOverlay
          v-if="connectionState !== null && connectionState.phase !== 'connected'"
          :state="connectionState"
          @retry="onConnectionRetry"
          @back="auth.navigate('lobby')"
          @relogin="auth.clearLocalSession()"
        />
      </template>
    </MahjongBoard>

    <GameConfirmDialog
      v-if="leaveConfirm"
      title="退出本局"
      message="本局将由系统自动打完（金币场按结果结算），期间无法回到本局。"
      confirm-text="退出"
      cancel-text="取消"
      danger
      @confirm="confirmLeave"
      @cancel="leaveConfirm = false"
    />

    <template #overlay>
      <GameRuleDialog
        v-if="ruleOpen"
        :mode-key="store.activeModeKey"
        prefix="table"
        :view="store.view ?? undefined"
        :room="store.view === null ? (store.roomSnapshot ?? undefined) : undefined"
        @close="ruleOpen = false"
      />
      <NoticeStack :items="noticeItems" surface="table" @dismiss="notices.dismiss" />
    </template>
  </LandscapeStage>
</template>

<style scoped lang="scss">
/**
 * 结算遮罩（壳持有；slot 内容的 scoped id 属于壳，因此样式必须在这里）。
 * ⚠️ 与结算面板同生同灭；定位基准是 board 的 `.table`（position: relative）。
 */
.table__scrim {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 1;
  background: rgb(0 0 0 / 45%);
}
/** 2 人斗地主「查看牌桌」期间的返回结算浮动按钮（结算面板临时收起）。 */
.table__settlement-restore {
  position: absolute;
  right: $ftl-space-6;
  top: 76px;
  z-index: 5;
  min-width: 160px;
  min-height: $ftl-control-h-sm;
  padding: 0 $ftl-space-7;
  border: $ftl-hairline solid $ftl-color-gold;
  border-radius: $ftl-radius-pill;
  background: rgba($ftl-color-night-deep, 0.85);
  color: $ftl-color-gold-light;
  font-size: $ftl-font-sm;
  font-weight: 600;
  box-shadow: 0 6px 20px rgba($ftl-color-night-deep, 0.45);
}
</style>
