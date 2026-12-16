/** 推倒胡胡牌分解（34 牌；字牌只能作刻子/将）。 */
import { countTiles, type MahjongMeldView, type Tile } from '@fight-the-landlord/protocol';

export interface TdhSetDesc {
  kind: 'triplet' | 'sequence';
  /** 牌型 id（triplet = 牌本身；sequence = 起始牌型 id）。 */
  start: number;
}

export interface TdhDecomposition {
  sets: TdhSetDesc[];
  /** 标准型将牌牌型；七对/十三幺 = -1。 */
  pair: number;
  sevenPairs: boolean;
  thirteenOrphans: boolean;
  /** 手牌中四张相同的牌型（含七对/标准型；不含杠副露）。 */
  quadTypes: number[];
}

const THIRTEEN_ORPHAN_TYPES = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];

function counts34(tiles: readonly Tile[]): number[] {
  return countTiles(tiles, 34);
}

/** 七对：14 张、无副露、所有计数偶数、对子数恰 7（四张算两对）。 */
export function isTdhSevenPairs(hand: readonly Tile[]): boolean {
  if (hand.length !== 14) return false;
  const counts = counts34(hand);
  let pairs = 0;
  for (const n of counts) {
    if (n % 2 !== 0) return false;
    pairs += n / 2;
  }
  return pairs === 7;
}

/** 十三幺：14 张、无副露、13 种幺九/字牌各至少 1 张且恰 1 种重复。 */
export function isTdhThirteenOrphans(hand: readonly Tile[]): boolean {
  if (hand.length !== 14) return false;
  const counts = counts34(hand);
  let total = 0;
  for (let i = 0; i < 34; i += 1) {
    if (!THIRTEEN_ORPHAN_TYPES.includes(i) && counts[i]! > 0) return false;
    total += counts[i]!;
  }
  if (total !== 14) return false;
  return THIRTEEN_ORPHAN_TYPES.every((t) => counts[t]! >= 1);
}

function splitSets(
  counts: number[],
  needSets: number,
  sets: TdhSetDesc[],
): TdhSetDesc[][] {
  if (needSets === 0) {
    return counts.every((n) => n === 0) ? [sets] : [];
  }
  const first = counts.findIndex((n) => n > 0);
  if (first < 0) return [];
  const out: TdhSetDesc[][] = [];
  if (counts[first]! >= 3) {
    const next = [...counts];
    next[first] -= 3;
    out.push(...splitSets(next, needSets - 1, [...sets, { kind: 'triplet', start: first }]));
  }
  // 顺子仅数牌（0..26），且不跨门（1..7 起）。
  if (
    first < 27 &&
    first % 9 <= 6 &&
    counts[first]! > 0 &&
    counts[first + 1]! > 0 &&
    counts[first + 2]! > 0
  ) {
    const next = [...counts];
    next[first] -= 1;
    next[first + 1] -= 1;
    next[first + 2] -= 1;
    out.push(...splitSets(next, needSets - 1, [...sets, { kind: 'sequence', start: first }]));
  }
  return out;
}

function dedup(decomps: TdhDecomposition[]): TdhDecomposition[] {
  const seen = new Set<string>();
  const out: TdhDecomposition[] = [];
  for (const d of decomps) {
    const key = `${d.sevenPairs ? '7' : d.thirteenOrphans ? '13' : 's'}:${d.pair}:${d.sets
      .map((s) => `${s.kind}${s.start}`)
      .sort()
      .join(',')}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(d);
  }
  return out;
}

export function tdhStandardDecompositions(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
): TdhDecomposition[] {
  const needSets = 4 - melds.length;
  if (needSets < 0 || hand.length !== needSets * 3 + 2) return [];
  const counts = counts34(hand);
  const quadTypes = counts.map((n, type) => (n === 4 ? type : -1)).filter((t) => t >= 0);
  const out: TdhDecomposition[] = [];
  for (let pair = 0; pair < 34; pair += 1) {
    if (counts[pair]! < 2) continue;
    const rest = [...counts];
    rest[pair] -= 2;
    for (const sets of splitSets(rest, needSets, [])) {
      out.push({ sets, pair, sevenPairs: false, thirteenOrphans: false, quadTypes });
    }
  }
  return dedup(out);
}

/** 全部合法分解（标准型 / 七对 / 十三幺）；张数不符或无合法型 ⇒ 空。 */
export function tdhHuDecompositions(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
): TdhDecomposition[] {
  const out: TdhDecomposition[] = [];
  if (melds.length === 0 && isTdhThirteenOrphans(hand)) {
    out.push({ sets: [], pair: -1, sevenPairs: false, thirteenOrphans: true, quadTypes: [] });
  }
  if (melds.length === 0 && isTdhSevenPairs(hand)) {
    const counts = counts34(hand);
    out.push({
      sets: [],
      pair: -1,
      sevenPairs: true,
      thirteenOrphans: false,
      quadTypes: counts.map((n, type) => (n === 4 ? type : -1)).filter((t) => t >= 0),
    });
  }
  out.push(...tdhStandardDecompositions(hand, melds));
  return dedup(out);
}

export function canTdhHu(hand: readonly Tile[], melds: readonly MahjongMeldView[]): boolean {
  return tdhHuDecompositions(hand, melds).length > 0;
}
