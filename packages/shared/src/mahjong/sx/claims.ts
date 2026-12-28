/** 山西麻将胡牌/响应判定（纯函数；服务端唯一裁决）。 */
import {
  sxRulesOf,
  type SxRulesConfig,
  type Tile,
} from '@fight-the-landlord/protocol';
import type { MahjongSession } from '../session';
import { sxHuDecompositions } from './hu';
import { sxScoreBestHand, sxTingTiles, tilePoint, type SxHuContext, type SxScoreResult } from './score';

export interface SxHuCheck {
  ok: boolean;
  score?: SxScoreResult;
}

export function sxGangCount(session: Pick<MahjongSession, 'scoreEvents'>): number {
  return session.scoreEvents.filter((e) => e.kind === 'gang').length;
}

/** 流局阈值：2 × (drawWallStacks + drawWallStacksPerGang × 已开杠数)。 */
export function sxDrawThreshold(
  session: Pick<MahjongSession, 'scoreEvents'>,
  rules: SxRulesConfig,
): number {
  return 2 * (rules.drawWallStacks + rules.drawWallStacksPerGang * sxGangCount(session));
}

/** 杠可执行条件：是否还有至少一张可补牌（阈值按杠后杠数增加）. */
export function sxGangWallOk(
  session: Pick<MahjongSession, 'scoreEvents' | 'wall'>,
  rules: SxRulesConfig,
): boolean {
  const nextThreshold = sxDrawThreshold(session, rules) + 2 * rules.drawWallStacksPerGang;
  return session.wall.length > nextThreshold;
}

function missingSuit(tiles: readonly Tile[]): boolean {
  const suits = new Set<number>();
  for (const t of tiles) if (t.s <= 2) suits.add(t.s);
  return suits.size < 3;
}

export function sxHuContext(
  session: MahjongSession,
  seat: number,
  tile: Tile,
  selfDraw: boolean,
  robbingKong = false,
): SxHuContext {
  const rules = sxRulesOf(session.rules);
  const last = session.lastDraw;
  return {
    selfDraw,
    winAfterKong: selfDraw && last?.seat === seat && last.fromKong === true,
    robbingKong,
    haiDi: session.wall.length <= sxDrawThreshold(session, rules),
    winningTile: tile,
  };
}

export function sxCheckHu(
  session: MahjongSession,
  seat: number,
  tile: Tile,
  selfDraw: boolean,
  robbingKong = false,
): SxHuCheck {
  const player = session.players[seat];
  if (!player || player.isOut) return { ok: false };
  const rules = sxRulesOf(session.rules);
  if (rules.tingMode === 'required' && player.declaredTing !== true) return { ok: false };
  if (!selfDraw && !robbingKong && !rules.allowDiscardWin) return { ok: false };
  if (robbingKong && !rules.allowRobKong) return { ok: false };
  const hand = selfDraw ? player.hand : [...player.hand, tile];
  if (sxHuDecompositions(hand, player.melds, rules).length === 0) return { ok: false };
  if (rules.lackMode === 'requireOne') {
    const all = [...hand, ...player.melds.flatMap((m) => m.tiles)];
    if (!missingSuit(all)) return { ok: false };
  }
  if (rules.scoringMode === 'point') {
    const point = tilePoint(tile);
    if (selfDraw) {
      if (point < rules.pointMinSelfDraw) return { ok: false };
    } else if (point < rules.pointMinDiscardWin) {
      return { ok: false };
    }
  }
  const score = sxScoreBestHand({
    hand,
    melds: player.melds,
    context: sxHuContext(session, seat, tile, selfDraw, robbingKong),
    rules,
  });
  return { ok: true, score };
}

export function sxCanPeng(session: MahjongSession, seat: number, tile: Tile): boolean {
  const player = session.players[seat];
  if (!player || player.isOut) return false;
  if (player.declaredTing === true) return false;
  return player.hand.filter((t) => t.s === tile.s && t.r === tile.r).length >= 2;
}

export function sxCanGangFromDiscard(session: MahjongSession, seat: number, tile: Tile): boolean {
  const player = session.players[seat];
  if (!player || player.isOut) return false;
  if (player.declaredTing === true) return false;
  const rules = sxRulesOf(session.rules);
  if (!sxGangWallOk(session, rules)) return false;
  return player.hand.filter((t) => t.s === tile.s && t.r === tile.r).length >= 3;
}

export function sxClaimCandidatesFor(
  session: MahjongSession,
  kind: 'claim' | 'rob',
  discard: Tile,
  fromSeat: number,
): number[] {
  const rules = sxRulesOf(session.rules);
  const out: number[] = [];
  for (const player of session.players) {
    if (player.isOut || player.seat === fromSeat) continue;
    if (
      kind === 'rob' &&
      rules.allowRobKong &&
      sxCheckHu(session, player.seat, discard, false, true).ok
    ) {
      out.push(player.seat);
      continue;
    }
    if (kind === 'claim') {
      if (sxCheckHu(session, player.seat, discard, false, false).ok) {
        out.push(player.seat);
        continue;
      }
      if (sxCanGangFromDiscard(session, player.seat, discard)) {
        out.push(player.seat);
        continue;
      }
      if (sxCanPeng(session, player.seat, discard)) out.push(player.seat);
    }
  }
  return out;
}

export function sxRobKongCandidates(session: MahjongSession, declarerSeat: number, tile: Tile): number[] {
  const rules = sxRulesOf(session.rules);
  if (!rules.allowRobKong) return [];
  const out: number[] = [];
  for (const player of session.players) {
    if (player.isOut || player.seat === declarerSeat) continue;
    if (sxCheckHu(session, player.seat, tile, false, true).ok) out.push(player.seat);
  }
  return out;
}

export function sxSeatDistance(fromSeat: number, seat: number): number {
  return (seat - fromSeat + 4) % 4;
}

export function sxSortByDistance(fromSeat: number, seats: readonly number[]): number[] {
  return [...seats].sort(
    (a, b) => sxSeatDistance(fromSeat, a) - sxSeatDistance(fromSeat, b) || a - b,
  );
}

/** 报听声明前校验：移除该牌后的 13 张手牌必须仍有合法听牌（含缺门/将牌/point 门槛）。 */
export function sxCanDeclareTing(session: MahjongSession, seat: number, tile: Tile): boolean {
  const rules = sxRulesOf(session.rules);
  if (rules.tingMode !== 'required') return false;
  const player = session.players[seat];
  if (!player || player.isOut || player.declaredTing === true) return false;
  const idx = player.hand.findIndex((t) => t.s === tile.s && t.r === tile.r);
  if (idx < 0) return false;
  const handAfter = [...player.hand];
  handAfter.splice(idx, 1);
  if (handAfter.length + player.melds.length * 3 !== 13) return false;
  // 复用听牌枚举（含缺门、将牌、point 可达性）
  return sxTingTiles(handAfter, player.melds, rules).length > 0;
}
