/** 推倒胡胡牌分解（34 牌；字牌只能作刻子/将）。 */
import { countTiles, tileType, type MahjongMeldView, type Tile } from '@fight-the-landlord/protocol';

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
  /** 鬼牌分解后的有效牌 34 计数（仅含鬼牌路径出现；普通路径缺省）。 */
  effectiveCounts?: number[];
}

export interface TdhGhostOptions {
  readonly ghostTypes: readonly number[];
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
      .join(',')}:${d.effectiveCounts ? d.effectiveCounts.join('') : ''}`;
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

const ORPHAN_SET = new Set(THIRTEEN_ORPHAN_TYPES);

function ghostCountIn(hand: readonly Tile[], ghostTypes: readonly number[]): number {
  if (ghostTypes.length === 0) return 0;
  const set = new Set(ghostTypes);
  let n = 0;
  for (const t of hand) if (set.has(tileType(t))) n += 1;
  return n;
}

function addEff(eff: number[], type: number, n: number): boolean {
  if (type < 0 || type >= 34) return false;
  eff[type]! += n;
  return eff[type]! <= 4;
}

function jokerCandidates(counts: readonly number[]): number[] {
  const out = new Set<number>([0, 9, 18, 27, 31]);
  for (let i = 0; i < 34; i += 1) if (counts[i]! > 0) out.add(i);
  return [...out];
}

function jokerOnlySets(
  counts: readonly number[],
  needSets: number,
  sets: TdhSetDesc[],
  eff: number[],
): TdhDecomposition[] {
  const out: TdhDecomposition[] = [];
  const types = jokerCandidates(counts);
  const seqStarts: number[] = [];
  for (const suit of [0, 1, 2]) seqStarts.push(suit * 9);
  const structures: TdhSetDesc[] = [
    ...types.map((t) => ({ kind: 'triplet' as const, start: t })),
    ...seqStarts.map((st) => ({ kind: 'sequence' as const, start: st })),
  ];
  const rec = (left: number, cur: TdhSetDesc[], curEff: number[]): void => {
    if (left === 0) {
      out.push({
        sets: [...sets, ...cur],
        pair: -1,
        sevenPairs: false,
        thirteenOrphans: false,
        quadTypes: [],
        effectiveCounts: [...curEff],
      });
      return;
    }
    for (const st of structures) {
      const nextEff = [...curEff];
      if (st.kind === 'triplet') {
        if (!addEff(nextEff, st.start, 3)) continue;
      } else {
        if (!addEff(nextEff, st.start, 1)) continue;
        if (!addEff(nextEff, st.start + 1, 1)) continue;
        if (!addEff(nextEff, st.start + 2, 1)) continue;
      }
      rec(left - 1, [...cur, st], nextEff);
    }
  };
  rec(needSets, [], eff);
  // dedup joker-only combos to keep explosion bounded
  return dedup(out);
}

function splitSetsWithGhosts(
  counts: number[],
  needSets: number,
  jokers: number,
  sets: TdhSetDesc[],
  eff: number[],
  originalEff: number[],
  out: TdhDecomposition[],
): void {
  if (needSets === 0) {
    if (jokers === 0 && counts.every((n) => n === 0)) {
      out.push({
        sets: [...sets],
        pair: -1,
        sevenPairs: false,
        thirteenOrphans: false,
        quadTypes: [],
        effectiveCounts: [...eff],
      });
    }
    return;
  }
  const first = counts.findIndex((n) => n > 0);
  if (first < 0) {
    for (const d of jokerOnlySets(originalEff, needSets, sets, eff)) {
      out.push({
        ...d,
        pair: -1,
        effectiveCounts: d.effectiveCounts ? [...d.effectiveCounts] : undefined,
      });
    }
    return;
  }
  // 刻子：尽量用天然牌，不足用鬼牌补
  const natural = Math.min(3, counts[first]!);
  const missing = 3 - natural;
  if (missing <= jokers) {
    const nextCounts = [...counts];
    nextCounts[first]! -= natural;
    const nextEff = [...eff];
    if (missing === 0 || addEff(nextEff, first, missing)) {
      splitSetsWithGhosts(
        nextCounts,
        needSets - 1,
        jokers - missing,
        [...sets, { kind: 'triplet', start: first }],
        nextEff,
        originalEff,
        out,
      );
    }
  }
  // 顺子：仅数牌同门；起点可向下最多 2 位（最小自然牌可为 8/9，由鬼牌补低端）
  if (first < 27) {
    const suitStart = Math.floor(first / 9) * 9;
    for (let back = 0; back <= 2; back += 1) {
      const start = first - back;
      if (start < suitStart) continue;
      const startRank = start % 9;
      if (startRank > 6) continue;
      const nextCounts = [...counts];
      const nextEff = [...eff];
      let usedJokers = 0;
      let ok = true;
      for (let k = 0; k < 3; k += 1) {
        const t = start + k;
        if (nextCounts[t]! > 0) nextCounts[t]! -= 1;
        else {
          usedJokers += 1;
          if (!addEff(nextEff, t, 1)) ok = false;
        }
      }
      if (ok && usedJokers <= jokers) {
        splitSetsWithGhosts(
          nextCounts,
          needSets - 1,
          jokers - usedJokers,
          [...sets, { kind: 'sequence', start }],
          nextEff,
          originalEff,
          out,
        );
      }
    }
  }
}

function standardWithGhostsFull(
  naturalCounts: number[],
  jokers: number,
  melds: readonly MahjongMeldView[],
): TdhDecomposition[] {
  const needSets = 4 - melds.length;
  if (needSets < 0) return [];
  const out: TdhDecomposition[] = [];
  for (let pairType = 0; pairType < 34; pairType += 1) {
    const have = naturalCounts[pairType]!;
    const variants: Array<{ nat: number; jok: number }> = [];
    if (have >= 2) variants.push({ nat: 2, jok: 0 });
    if (have >= 1 && jokers >= 1) variants.push({ nat: 1, jok: 1 });
    if (jokers >= 2) variants.push({ nat: 0, jok: 2 });
    for (const pv of variants) {
      const counts = [...naturalCounts];
      counts[pairType]! -= pv.nat;
      const eff = [...naturalCounts];
      if (pv.jok > 0 && !addEff(eff, pairType, pv.jok)) continue;
      const tmp: TdhDecomposition[] = [];
      splitSetsWithGhosts(counts, needSets, jokers - pv.jok, [], eff, naturalCounts, tmp);
      for (const d of tmp) {
        out.push({ ...d, pair: pairType, effectiveCounts: d.effectiveCounts ? [...d.effectiveCounts] : undefined });
      }
    }
  }
  return dedup(out);
}

function sevenPairsWithGhosts(naturalCounts: number[], jokers: number): TdhDecomposition[] {
  const odd: number[] = [];
  let pairs = 0;
  for (let i = 0; i < 34; i += 1) {
    const c = naturalCounts[i]!;
    if (c % 2 === 1) odd.push(i);
    pairs += Math.floor(c / 2);
  }
  if (jokers < odd.length) return [];
  const rest = jokers - odd.length;
  if (rest % 2 !== 0) return [];
  if (pairs + odd.length + rest / 2 !== 7) return [];
  const base = [...naturalCounts];
  for (const t of odd) base[t]! += 1;
  const remainderPairs = rest / 2;
  const candidates = remainderPairs > 0 ? jokerCandidates(naturalCounts) : [0];
  const out: TdhDecomposition[] = [];
  for (const c of candidates) {
    const eff = [...base];
    if (!addEff(eff, c, remainderPairs * 2)) continue;
    out.push({
      sets: [],
      pair: -1,
      sevenPairs: true,
      thirteenOrphans: false,
      quadTypes: eff.map((n, t) => (n === 4 ? t : -1)).filter((t) => t >= 0),
      effectiveCounts: eff,
    });
  }
  return dedup(out);
}

function thirteenOrphansWithGhosts(naturalCounts: number[], jokers: number): TdhDecomposition[] {
  for (let i = 0; i < 34; i += 1) {
    if (naturalCounts[i]! > 0 && !ORPHAN_SET.has(i)) return [];
    if (naturalCounts[i]! > 2) return [];
  }
  let missing = 0;
  for (const t of THIRTEEN_ORPHAN_TYPES) if (naturalCounts[t]! === 0) missing += 1;
  if (jokers < missing) return [];
  const eff = [...naturalCounts];
  for (const t of THIRTEEN_ORPHAN_TYPES) {
    if (eff[t]! === 0) eff[t] = 1;
  }
  const rest = jokers - missing;
  const total = eff.reduce((a, b) => a + b, 0) + rest;
  if (total !== 14) return [];
  const out: TdhDecomposition[] = [];
  if (rest === 0) {
    const twos = THIRTEEN_ORPHAN_TYPES.filter((t) => eff[t] === 2);
    if (twos.length !== 1) return [];
    out.push({
      sets: [],
      pair: -1,
      sevenPairs: false,
      thirteenOrphans: true,
      quadTypes: [],
      effectiveCounts: eff,
    });
  } else if (rest === 1) {
    for (const t of THIRTEEN_ORPHAN_TYPES) {
      if (eff[t] !== 1) continue;
      const e2 = [...eff];
      e2[t] = 2;
      out.push({
        sets: [],
        pair: -1,
        sevenPairs: false,
        thirteenOrphans: true,
        quadTypes: [],
        effectiveCounts: e2,
      });
    }
  }
  return dedup(out);
}

/** 全部合法分解（标准型 / 七对 / 十三幺）；张数不符或无合法型 ⇒ 空。带鬼牌时做万能替代。 */
export function tdhHuDecompositions(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  ghost?: TdhGhostOptions | null,
): TdhDecomposition[] {
  const ghostTypes = ghost?.ghostTypes ?? [];
  const gCount = ghostCountIn(hand, ghostTypes);
  if (ghostTypes.length === 0 || gCount === 0) {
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
  const needSets = 4 - melds.length;
  if (hand.length !== needSets * 3 + 2) return [];
  const ghostSet = new Set(ghostTypes);
  const naturalCounts = new Array<number>(34).fill(0);
  for (const tile of hand) {
    const type = tileType(tile);
    if (ghostSet.has(type)) continue;
    if (type >= 34) throw new Error('non-ghost flower tile is invalid');
    naturalCounts[type]! += 1;
  }
  const meldCounts = new Array<number>(34).fill(0);
  for (const m of melds) {
    for (const tile of m.tiles) {
      const t = tileType(tile);
      if (t < 34) meldCounts[t]! += 1;
    }
  }
  const out: TdhDecomposition[] = [];
  out.push(...standardWithGhostsFull(naturalCounts, gCount, melds));
  if (melds.length === 0) {
    out.push(...sevenPairsWithGhosts(naturalCounts, gCount));
    out.push(...thirteenOrphansWithGhosts(naturalCounts, gCount));
  }
  const filtered = out.filter(
    (d) =>
      !d.effectiveCounts ||
      d.effectiveCounts.every((n, t) => n + (meldCounts[t] ?? 0) <= 4),
  );
  return dedup(filtered);
}

export function canTdhHu(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  ghost?: TdhGhostOptions | null,
): boolean {
  return tdhHuDecompositions(hand, melds, ghost).length > 0;
}
