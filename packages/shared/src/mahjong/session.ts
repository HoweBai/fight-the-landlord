/**
 * 麻将会话（服务端内部；纯规则层共用）。
 *
 * T2 先给内核窗口/类型判别提供形状；T5 再补完整状态机字段。
 * `actionLog` 用麻将自己的条目类型（`GameSessionBase<P,L>` 的 L 位）。
 */
import {
  assertMahjongRulesVariant,
  type MahjongActionRecord,
  type MahjongHuInfo,
  type MahjongMeldView,
  type MahjongPhase,
  type MahjongRulesConfig,
  type MahjongScoreEvent,
  type MahjongSuit,
  type MahjongVariant,
  type Tile,
} from '@fight-the-landlord/protocol';
import type { ActionLogEntryBase, GamePlayerBase, GameSessionBase } from '../core/session';
import type { ExchangeDirection } from './exchange';
import { dealMahjong } from './deck';
import { createTdhSession } from './tdh/session';
import { createSxSession } from './sx/session';
import { createErmjSession } from './ermj/session';

export interface MahjongPlayer extends GamePlayerBase<Tile> {
  melds: MahjongMeldView[];
  discards: Tile[];
  lackSuit: MahjongSuit | null;
  isOut: boolean;
  /** 胡牌信息兼容镜像 = `huHistory` 最后一条（旧读侧不变）。 */
  hu: MahjongHuInfo | null;
  /**
   * 本局胡牌历史（血流成河可多次胡）。**新代码必写**；旧会话（滚动部署窗口内
   * 的在途会话）缺该字段，读点统一走 `huHistoryOf` / `isHued` / `lastHuOf`。
   */
  huHistory: MahjongHuInfo[];
  /** 换三张选择（3 张同花色数牌；hz exchangeable=true 时可含红中）；窗口结算后清空。 */
  exchangePick: Tile[];
  /** 过水锁：本次摸牌前不能胡的牌型 + 当时番。 */
  passedHu: Array<{ tile: number; fan: number }>;
  /** 山西麻将：是否已报听/上架（旧会话/其他变体可省略）。 */
  declaredTing?: boolean;
  /** 二人麻将：过水锁（passHuLock=true 时响应窗口过掉可胡牌后置 true；自己下一次摸牌步骤开始时解除）。 */
  ermjPassHuLocked?: boolean;
}

export type MahjongActionLogEntry = MahjongActionRecord;

/** v21：换三张完成快照（服务端审计/本人视图投影来源；永不出站原样）。 */
export interface MahjongExchangeResultSnapshot {
  direction: ExchangeDirection;
  /** 按座位：各座换出的 3 张牌。 */
  picks: Tile[][];
}

export interface MahjongPendingClaims {
  kind: 'claim' | 'rob';
  discard: Tile;
  fromSeat: number;
  candidates: number[];
  responses: Array<{ seat: number; claim: 'hu' | 'gang' | 'peng' | 'chi' | 'pass'; tiles?: Tile[] }>;
  /** 胡候选的当前番（过水加番判定/展示）。 */
  fanBySeat?: Record<number, number>;
  /** 抢杠窗口：待应用的补杠。 */
  gangMeldIndex?: number;
  /** 杠上炮：本次弃牌来自杠后补牌时，对应杠事件的 seq（结算生成转移/退回）。 */
  gangShootSeq?: number;
}

export interface MahjongSession extends GameSessionBase<Tile, MahjongActionRecord> {  gameType: 'mahjong';
  state: MahjongPhase;
  dealerSeat: number;
  /** 牌墙（服务端内部，永不出站）。 */
  wall: Tile[];
  wallCount: number;
  players: MahjongPlayer[];
  rules: MahjongRulesConfig;
  /**
   * 玩法变体（血流成河 S1）：`xzdd` | `xlch`。**新会话必写**；旧会话缺省，
   * 读点统一 `variantOf(s)`（缺省 xzdd）。
   */
  variant?: MahjongVariant;
  /** 已胡座位（结算/日志用）。 */
  winnerSeats?: number[];
  pendingClaims: MahjongPendingClaims | null;
  lastDiscard: { seat: number; tile: Tile } | null;
  lastDraw: { seat: number; tile: Tile; fromKong: boolean } | null;
  /**
   * 本局累计弃牌次数（**单调递增，不因 markHu 删除来源弃牌而回落**）。
   * 用于天胡/地胡判定；旧会话缺字段时 `huContext` 回退按 `players[].discards` 求和。
   */
  discardCount?: number;
  scoreEvents: MahjongScoreEvent[];
  /** 换三张方向（记录/回放审计）。 */
  exchangeDirection?: 'clockwise' | 'counterclockwise' | 'opposite';
  /**
   * v21 换三张结果快照（换三张结算时写入；`exchangePick` 清空后仍保留）。
   * 旧会话缺该字段 ⇒ 视图省略 exchangeResult。
   */
  exchangeResult?: MahjongExchangeResultSnapshot;
  /** 本局 RNG 种子（服务端审计；永不出站）。 */
  rngSeed?: string;
  /** 当前窗口 id（与 runtime.windowId 同源）。 */
  windowId: string;
  /** 窗口序号（windowId 的稳定后缀）。 */
  windowSeq: number;
  /** 二人麻将：最后一张可摸牌标记（牌张按 s/r 值相等比较；旧会话/缺字段按 null 兼容）。 */
  lastWallDraw?: { seat: number; tile: Tile; expired: boolean } | null;
  /** 荒庄标记 / 结束原因（2026-10-30 起三值：墙空但已有人胡 ⇒ `wallEmptyWithHu`，不算荒庄）。 */
  liuju?: boolean;
  endReason?: 'threeWinners' | 'wallEmpty' | 'wallEmptyWithHu' | 'win';
  /** 推倒胡鬼牌类型（排序去重牌型 id；无鬼可省略）。 */
  ghostTypes?: number[];
  /** 推倒胡翻鬼指示牌。 */
  ghostIndicator?: Tile;
  /** 推倒胡买马结果（终局生成）。 */
  maResult?: import('@fight-the-landlord/protocol').MahjongMaResult;
}

/** T2 用：动作日志的基础形状（不含旧 ddz 的 play/pass 语义）。 */
export type MahjongBaseLogEntry = ActionLogEntryBase<Tile>;

export interface CreateMahjongSessionInput {
  roomCode: string;
  baseScore: number;
  players: Array<{ id: string; seat: number; isBot: boolean }>;
  rules: MahjongRulesConfig;
  /** 玩法变体（缺省 xzdd；血流成河 S1）。 */
  variant?: MahjongVariant;
  /** 人数（缺省 4；2 仅 tdh 支持）。 */
  playerCount?: 2 | 4;
  random: () => number;
  testWall?: readonly Tile[];
  rngSeed?: string;
  createdAt?: number;
}

/** 建局：发牌 4×13 + 56；换三张开则 state=exchange，否则直接 lack。 */
export function createMahjongSession(input: CreateMahjongSessionInput): MahjongSession {
  const variant = input.variant ?? 'xzdd';
  assertMahjongRulesVariant(variant, input.rules);
  if (input.playerCount === 2 && variant !== 'tdh' && variant !== 'ermj') {
    throw new Error(`playerCount 2 is only supported for tdh/ermj, got variant ${variant}`);
  }
  if (variant === 'sx') return createSxSession(input);
  if (variant === 'tdh') return createTdhSession(input);
  if (variant === 'ermj') return createErmjSession(input);
  const deal = dealMahjong(input.random, input.testWall, input.rules);
  const players: MahjongPlayer[] = input.players
    .slice()
    .sort((a, b) => a.seat - b.seat)
    .map((p) => ({
      id: p.id,
      seat: p.seat,
      hand: deal.hands[p.seat] ?? [],
      isBot: p.isBot,
      isOffline: false,
      timeoutCount: 0,
      trustee: false,
      melds: [],
      discards: [],
      lackSuit: null,
      isOut: false,
      hu: null,
      huHistory: [],
      exchangePick: [],
      passedHu: [],
    }));
  const exchange = input.rules.exchangeThreeEnabled;
  return {
    roomCode: input.roomCode,
    gameType: 'mahjong',
    playerCount: 4,
    baseScore: input.baseScore,
    state: exchange ? 'exchange' : 'lack',
    players,
    currentPlayer: 0,
    turnDeadlineAt: 0,
    version: 1,
    actionLog: [],
    createdAt: input.createdAt ?? Date.now(),
    finishedAt: null,
    rules: input.rules,
    variant: input.variant ?? 'xzdd',
    dealerSeat: Math.floor(input.random() * 4),
    wall: deal.wall,
    wallCount: deal.wall.length,
    pendingClaims: null,
    lastDiscard: null,
    lastDraw: null,
    discardCount: 0,
    scoreEvents: [],
    windowId: exchange ? 'exchange' : 'lack',
    windowSeq: 0,
    rngSeed: input.rngSeed,
    initialHands: deal.hands.map((h) => [...h]),
  };
}

/** 变体读取唯一入口：旧会话无 `variant` ⇒ 按 xzdd（血战到底）。 */
export function variantOf(session: Pick<MahjongSession, 'variant'>): MahjongVariant {
  return session.variant ?? 'xzdd';
}

/**
 * 胡牌历史读取唯一入口：`hu` 是兼容镜像（最后一条）。
 *
 * 旧会话（滚动部署窗口内的在途对局）没有 `huHistory` **字段** ⇒ 回退为 `[hu]`；
 * 字段存在（含空数组）时以 `huHistory` 为准。
 */
export function huHistoryOf(player: {
  hu: MahjongHuInfo | null;
  huHistory?: MahjongHuInfo[];
}): MahjongHuInfo[] {
  return player.huHistory ?? (player.hu ? [player.hu] : []);
}

/** 是否胡过（血流成河可多次胡；xzdd 的 hued 同时 `isOut`）。 */
export function isHued(player: {
  hu: MahjongHuInfo | null;
  huHistory?: MahjongHuInfo[];
}): boolean {
  return huHistoryOf(player).length > 0;
}

/**
 * 未退场且未胡的座位（升序）。
 *
 * 血流成河下胡后 `isOut` 仍为 false，不能再用 `activeSeats` 表达「还没胡过的人」。
 */
export function notHuedSeats(session: MahjongSession): number[] {
  return session.players.filter((p) => !p.isOut && !isHued(p)).map((p) => p.seat);
}

/** 最后一条胡牌信息（旧形状回退 `hu`；无胡为 null）。 */
export function lastHuOf(player: {
  hu: MahjongHuInfo | null;
  huHistory?: MahjongHuInfo[];
}): MahjongHuInfo | null {
  return huHistoryOf(player).at(-1) ?? player.hu ?? null;
}

export function isMahjongFinished(session: MahjongSession): boolean {
  return session.state === 'ended';
}

export function finishMahjong(session: MahjongSession, now: number): MahjongSession {
  const winnerSeats = session.players.filter((p) => isHued(p)).map((p) => p.seat);
  const endReason =
    session.endReason ??
    (variantOf(session) === 'tdh' || variantOf(session) === 'sx' || variantOf(session) === 'ermj'
      ? winnerSeats.length > 0
        ? 'win'
        : 'wallEmpty'
      : winnerSeats.length >= 3
        ? 'threeWinners'
        : 'wallEmpty');
  return {
    ...session,
    state: 'ended',
    finishedAt: now,
    winnerSeats,
    // 荒庄 = 无赢家（xlch 下已胡者不退场，不能再用 isOut 判）。
    liuju: winnerSeats.length === 0,
    endReason,
    windowId: 'ended',
    pendingClaims: null,
  };
}
