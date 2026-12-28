/** 二人麻将胡牌/响应判定（纯函数；服务端唯一裁决）。 */
import { ermjRulesOf, tileType, type ErmjRulesConfig, type Tile } from '@fight-the-landlord/protocol';
import type { MahjongSession } from '../session';
import { ermjHuDecompositions } from './hu';
import { scoreErmjBestHand, type ErmjScoreResult } from './score';

export interface ErmjHuCheck {
  ok: boolean;
  score?: ErmjScoreResult;
}

export function sameErmjTile(a: Tile, b: Tile): boolean {
  return a.s === b.s && a.r === b.r;
}

export function ermjRulesConfigOf(session: MahjongSession): ErmjRulesConfig {
  return ermjRulesOf(session.rules);
}

/** 海底状态：和牌张是否为最后一张可摸牌的立即自摸或立即弃牌点炮。 */
export function ermjHaiDiOf(
  session: MahjongSession,
  seat: number,
  tile: Tile,
  selfDraw: boolean,
  robbingKong: boolean,
): boolean {
  const lw = session.lastWallDraw;
  if (!lw || lw.expired) return false;
  if (!sameErmjTile(lw.tile, tile)) return false;
  if (selfDraw) {
    return (
      lw.seat === seat &&
      session.lastDraw?.seat === seat &&
      sameErmjTile(session.lastDraw.tile, tile)
    );
  }
  if (robbingKong) return false;
  const pc = session.pendingClaims;
  return pc !== null && pc.kind === 'claim' && pc.fromSeat === lw.seat;
}

/** 明示牌（双方弃牌 + 双方明面副露，不含暗杠/自己手牌；点炮时不含当前待响应弃牌）。 */
function visibleTilesOf(session: MahjongSession, tile: Tile, selfDraw: boolean, robbingKong: boolean): Tile[] {
  const out: Tile[] = [];
  for (const p of session.players) {
    out.push(...p.discards.map((t) => ({ ...t })));
    for (const m of p.melds) {
      if (m.kind === 'angang') continue;
      out.push(...m.tiles.map((t) => ({ ...t })));
    }
  }
  if (!selfDraw && !robbingKong) {
    for (let i = out.length - 1; i >= 0; i -= 1) {
      if (sameErmjTile(out[i]!, tile)) {
        out.splice(i, 1);
        break;
      }
    }
  }
  return out;
}

/**
 * 该座位用 `tile` 能否胡（含门槛/过水锁/配置校验）。
 * `ignorePassHuLock` 仅用于过水锁判定“过之前是否存在合法胡候选”。
 */
export function ermjCheckHu(
  session: MahjongSession,
  seat: number,
  tile: Tile,
  selfDraw: boolean,
  robbingKong = false,
  _shootAfterKong = false,
  ignorePassHuLock = false,
): ErmjHuCheck {
  const player = session.players[seat];
  if (!player || player.isOut) return { ok: false };
  const rules = ermjRulesConfigOf(session);
  if (!selfDraw && !robbingKong && !rules.allowDiscardWin) return { ok: false };
  if (robbingKong && !rules.allowRobKong) return { ok: false };
  if (!ignorePassHuLock && player.ermjPassHuLocked === true) return { ok: false };
  const hand = selfDraw ? player.hand : [...player.hand, tile];
  if (ermjHuDecompositions(hand, player.melds).length === 0) return { ok: false };
  const score = scoreErmjBestHand({
    hand,
    melds: player.melds,
    wonTile: tile,
    winKind: selfDraw ? 'selfDraw' : robbingKong ? 'robKong' : 'discard',
    winAfterKong: selfDraw && session.lastDraw?.seat === seat && session.lastDraw.fromKong === true,
    haiDi: ermjHaiDiOf(session, seat, tile, selfDraw, robbingKong),
    visibleTiles: visibleTilesOf(session, tile, selfDraw, robbingKong),
    rules,
  });
  if (!score) return { ok: false };
  if (score.fan < rules.minFanToHu) return { ok: false };
  return { ok: true, score };
}

export function ermjCanPeng(session: MahjongSession, seat: number, tile: Tile): boolean {
  const player = session.players[seat];
  if (!player || player.isOut) return false;
  return player.hand.filter((t) => sameErmjTile(t, tile)).length >= 2;
}

export function ermjCanGangFromDiscard(session: MahjongSession, seat: number, tile: Tile): boolean {
  const player = session.players[seat];
  if (!player || player.isOut) return false;
  const rules = ermjRulesConfigOf(session);
  if (session.wall.length <= rules.drawWallLeft) return false;
  return player.hand.filter((t) => sameErmjTile(t, tile)).length >= 3;
}

/** 吃牌候选：仅万；返回所有可用两张手牌组合（最多 3 种）。 */
export function ermjChiOptions(hand: readonly Tile[], tile: Tile): Tile[][] {
  if (tile.s !== 0) return [];
  const suit = 0;
  const rank = tile.r;
  const has = (r: number): boolean => hand.some((t) => t.s === suit && t.r === r);
  const patterns: Array<[number, number]> = [];
  if (rank >= 3) patterns.push([rank - 2, rank - 1]);
  if (rank >= 2 && rank <= 8) patterns.push([rank - 1, rank + 1]);
  if (rank <= 7) patterns.push([rank + 1, rank + 2]);
  const out: Tile[][] = [];
  const seen = new Set<string>();
  for (const [a, b] of patterns) {
    if (!has(a) || !has(b)) continue;
    if (a === b && hand.filter((t) => t.s === suit && t.r === a).length < 2) continue;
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

export function ermjChiResponseValid(hand: readonly Tile[], discard: Tile, used: readonly Tile[]): boolean {
  if (used.length !== 2) return false;
  const usedKey = used.map(tileType).sort((a, b) => a - b).join(',');
  for (const t of used) {
    const have = hand.filter((h) => h.s === t.s && h.r === t.r).length;
    const need = used.filter((u) => u.s === t.s && u.r === t.r).length;
    if (have < need) return false;
  }
  return ermjChiOptions(hand, discard).some((opt) => {
    const key = opt.map(tileType).sort((a, b) => a - b).join(',');
    return key === usedKey;
  });
}

/** 响应窗口候选：胡 > 杠 > 碰 > 吃（2 人对手即唯一可响应者，无上家限制）。 */
export function ermjClaimCandidatesFor(
  session: MahjongSession,
  kind: 'claim' | 'rob',
  discard: Tile,
  fromSeat: number,
): number[] {
  const rules = ermjRulesConfigOf(session);
  const out: number[] = [];
  for (const player of session.players) {
    if (player.isOut || player.seat === fromSeat) continue;
    if (kind === 'rob') {
      if (rules.allowRobKong && ermjCheckHu(session, player.seat, discard, false, true).ok) {
        out.push(player.seat);
      }
      continue;
    }
    if (ermjCheckHu(session, player.seat, discard, false, false).ok) {
      out.push(player.seat);
      continue;
    }
    if (ermjCanGangFromDiscard(session, player.seat, discard)) {
      out.push(player.seat);
      continue;
    }
    if (ermjCanPeng(session, player.seat, discard)) {
      out.push(player.seat);
      continue;
    }
    if (rules.allowChi && ermjChiOptions(player.hand, discard).length > 0) {
      out.push(player.seat);
    }
  }
  return out;
}

/** 抢杠候选（补杠宣言者之外；2 人即对手）。 */
export function ermjRobKongCandidates(session: MahjongSession, declarerSeat: number, tile: Tile): number[] {
  const rules = ermjRulesConfigOf(session);
  if (!rules.allowRobKong) return [];
  const out: number[] = [];
  for (const player of session.players) {
    if (player.isOut || player.seat === declarerSeat) continue;
    if (ermjCheckHu(session, player.seat, tile, false, true).ok) out.push(player.seat);
  }
  return out;
}

export function ermjSeatDistance(fromSeat: number, seat: number): number {
  return (seat - fromSeat + 2) % 2;
}

export function ermjSortByDistance(fromSeat: number, seats: readonly number[]): number[] {
  return [...seats].sort(
    (a, b) => ermjSeatDistance(fromSeat, a) - ermjSeatDistance(fromSeat, b) || a - b,
  );
}
