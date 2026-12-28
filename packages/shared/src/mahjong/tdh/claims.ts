/** 推倒胡胡牌/响应判定（纯函数；服务端唯一裁决）。 */
import {
  tdhRulesOf,
  tileType,
  type Tile,
} from '@fight-the-landlord/protocol';
import type { MahjongSession } from '../session';
import { tdhHuDecompositions } from './hu';
import { scoreTdhBestHand, type TdhHuContext, type TdhScoreResult } from './score';

export interface TdhHuCheck {
  ok: boolean;
  score?: TdhScoreResult;
}

export function tdhHuContext(
  session: MahjongSession,
  seat: number,
  selfDraw: boolean,
  robbingKong = false,
  shootAfterKong = false,
): TdhHuContext {
  const rules = tdhRulesOf(session.rules);
  const last = session.lastDraw;
  return {
    selfDraw,
    winAfterKong: selfDraw && last?.seat === seat && last.fromKong === true,
    shootAfterKong:
      !selfDraw &&
      !robbingKong &&
      (shootAfterKong || (last?.fromKong === true && last.seat !== seat)),
    robbingKong,
    haiDi: session.wall.length <= rules.drawWallLeft,
  };
}

/**
 * 该座位用 `tile` 能否胡。默认只允许自摸/抢杠（`allowDiscardWin=false` 时点炮胡返回 false）。
 * `selfDraw` 时 hand 已含 tile；点炮/抢杠时 hand 不含 tile（临时加入）。
 */
export function tdhCheckHu(
  session: MahjongSession,
  seat: number,
  tile: Tile,
  selfDraw: boolean,
  robbingKong = false,
  shootAfterKong = false,
): TdhHuCheck {
  const player = session.players[seat];
  if (!player || player.isOut) return { ok: false };
  const rules = tdhRulesOf(session.rules);
  if (!selfDraw && !robbingKong && !rules.allowDiscardWin) return { ok: false };
  if (robbingKong && !rules.allowRobKong) return { ok: false };
  const ghostTypes = session.ghostTypes ?? [];
  if (!selfDraw && ghostTypes.includes(tileType(tile))) return { ok: false };
  const hand = selfDraw ? player.hand : [...player.hand, tile];
  const decomps = tdhHuDecompositions(hand, player.melds, ghostTypes.length > 0 ? { ghostTypes } : null);
  const ghostCount = ghostTypes.length === 0
    ? 0
    : hand.filter((t) => ghostTypes.includes(tileType(t))).length;
  const manGui =
    rules.ghost.mode !== 'none' && rules.ghost.fullGhostsHu && ghostCount >= 4 && selfDraw;
  if (decomps.length === 0 && !manGui) return { ok: false };
  const score = scoreTdhBestHand({
    hand,
    melds: player.melds,
    context: tdhHuContext(session, seat, selfDraw, robbingKong, shootAfterKong),
    rules,
    ghostTypes,
  });
  return { ok: true, score };
}

function nonGhostCount(session: MahjongSession, hand: readonly Tile[], tile: Tile): number {
  const ghosts = session.ghostTypes ?? [];
  if (ghosts.includes(tileType(tile))) return 0;
  return hand.filter(
    (t) => t.s === tile.s && t.r === tile.r && !ghosts.includes(tileType(t)),
  ).length;
}

export function tdhCanPeng(session: MahjongSession, seat: number, tile: Tile): boolean {
  const player = session.players[seat];
  if (!player || player.isOut) return false;
  return nonGhostCount(session, player.hand, tile) >= 2;
}

export function tdhCanGangFromDiscard(session: MahjongSession, seat: number, tile: Tile): boolean {
  const player = session.players[seat];
  if (!player || player.isOut) return false;
  const rules = tdhRulesOf(session.rules);
  if (session.wall.length <= rules.drawWallLeft) return false;
  return nonGhostCount(session, player.hand, tile) >= 3;
}

/**
 * 吃牌候选：返回所有可用的两张手牌组合（同一花色顺子；最多 3 种）。
 * 仅数牌可吃；字牌返回空。
 */
export function tdhChiOptions(
  hand: readonly Tile[],
  tile: Tile,
  ghostTypes: readonly number[] = [],
): Tile[][] {
  if (tile.s > 2 || ghostTypes.includes(tileType(tile))) return [];
  const normal = hand.filter((t) => !ghostTypes.includes(tileType(t)));
  const suit = tile.s;
  const rank = tile.r;
  const need = (r: number): boolean => normal.some((t) => t.s === suit && t.r === r);
  const hasOne = (r: number): boolean => normal.filter((t) => t.s === suit && t.r === r).length >= 1;
  const patterns: Array<[number, number]> = [];
  if (rank >= 3) patterns.push([rank - 2, rank - 1]);
  if (rank >= 2 && rank <= 8) patterns.push([rank - 1, rank + 1]);
  if (rank <= 7) patterns.push([rank + 1, rank + 2]);
  const out: Tile[][] = [];
  const seen = new Set<string>();
  for (const [a, b] of patterns) {
    if (!need(a) || !need(b)) continue;
    if (a === b && !(hasOne(a) && normal.filter((t) => t.s === suit && t.r === a).length >= 2)) {
      continue;
    }
    const key = `${suit}-${a}-${b}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push([
      { s: suit, r: a },
      { s: suit, r: b },
    ]);
  }
  return out;
}

/** 校验响应的两张手牌是否恰为 `tdhChiOptions` 之一（按牌型多重集比较）。 */
export function tdhChiResponseValid(
  hand: readonly Tile[],
  discard: Tile,
  used: readonly Tile[],
  ghostTypes: readonly number[] = [],
): boolean {
  if (used.length !== 2) return false;
  if (used.some((t) => ghostTypes.includes(tileType(t)))) return false;
  const usedKey = used.map(tileType).sort((a, b) => a - b).join(',');
  // 两张手牌必须实际存在于手牌中（同牌型计数足够）。
  for (const t of used) {
    const have = hand.filter((h) => h.s === t.s && h.r === t.r).length;
    const need = used.filter((u) => u.s === t.s && u.r === t.r).length;
    if (have < need) return false;
  }
  return tdhChiOptions(hand, discard, ghostTypes).some((opt) => {
    const key = opt.map(tileType).sort((a, b) => a - b).join(',');
    return key === usedKey;
  });
}

/**
 * 计算响应窗口候选座位（升序；每座只出现一次）。
 * 胡（仅 rob 或 allowDiscardWin）> 杠 > 碰 > 吃（仅下家、allowChi）。
 */
export function tdhClaimCandidatesFor(
  session: MahjongSession,
  kind: 'claim' | 'rob',
  discard: Tile,
  fromSeat: number,
): number[] {
  const rules = tdhRulesOf(session.rules);
  const ghosts = session.ghostTypes ?? [];
  if (ghosts.includes(tileType(discard))) return [];
  const out: number[] = [];
  for (const player of session.players) {
    if (player.isOut || player.seat === fromSeat) continue;
    if (
      kind === 'rob' &&
      rules.allowRobKong &&
      tdhCheckHu(session, player.seat, discard, false, true).ok
    ) {
      out.push(player.seat);
      continue;
    }
    if (kind === 'claim') {
      if (tdhCheckHu(session, player.seat, discard, false, false).ok) {
        out.push(player.seat);
        continue;
      }
      if (tdhCanGangFromDiscard(session, player.seat, discard)) {
        out.push(player.seat);
        continue;
      }
      if (tdhCanPeng(session, player.seat, discard)) {
        out.push(player.seat);
        continue;
      }
      if (
        rules.allowChi &&
        player.seat === (fromSeat + 1) % (session.playerCount ?? 4) &&
        tdhChiOptions(player.hand, discard, ghosts).length > 0
      ) {
        out.push(player.seat);
      }
    }
  }
  return out;
}

/** 抢杠候选：补杠宣言者之外可抢杠的座位（升序）。 */
export function tdhRobKongCandidates(session: MahjongSession, declarerSeat: number, tile: Tile): number[] {
  const rules = tdhRulesOf(session.rules);
  if (!rules.allowRobKong) return [];
  const out: number[] = [];
  for (const player of session.players) {
    if (player.isOut || player.seat === declarerSeat) continue;
    if (tdhCheckHu(session, player.seat, tile, false, true).ok) out.push(player.seat);
  }
  return out;
}

/** 相对点炮者的座位距离（1..N-1；越小越近）。 */
export function tdhSeatDistance(fromSeat: number, seat: number, playerCount: number = 4): number {
  const n = playerCount;
  return (seat - fromSeat + n) % n;
}

export function tdhSortByDistance(
  fromSeat: number,
  seats: readonly number[],
  playerCount: number = 4,
): number[] {
  return [...seats].sort(
    (a, b) => tdhSeatDistance(fromSeat, a, playerCount) - tdhSeatDistance(fromSeat, b, playerCount) || a - b,
  );
}
