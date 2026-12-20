/**
 * 胡牌分解（纯函数）。
 *
 * 输出**全部**合法分解；计分策略在 `scoring.ts` 里按规则选最优。
 * 缺门/张数/副露形状在这里统一校验。
 *
 * `huDecompositions(..., options: null)` 走无癞子快路径（原有输出结构/顺序逐字保留，
 * 仅附加新字段默认值）；`chengdu_hz` 传 `huWildcardOptionsOf(rules)` 走红中癞子路径。
 */
import {
  MAHJONG_TILE_TYPES,
  ProtocolError,
  tileFromType,
  tileType,
  type MahjongMeldView,
  type MahjongSuit,
  type Tile,
} from '@fight-the-landlord/protocol';
import {
  effectiveMeldNumberCounts,
  type HuWildcardOptions,
} from './wildcard';

export type { HuWildcardOptions } from './wildcard';
export { huWildcardOptionsOf } from './wildcard';

export interface SetDesc {
  kind: 'triplet' | 'sequence';
  /** 三张：牌型 id；顺子：起始牌型 id（同花色，start%9<=6）。 */
  start: number;
}

export interface Decomposition {
  /** 标准型：4 副（含副露）；七对：空数组。 */
  sets: SetDesc[];
  /** 标准型将牌牌型；七对 -1。 */
  pair: number;
  sevenPairs: boolean;
  /** 手中天然 4 张相同的牌型（含七对/标准型；不含已杠副露）。 */
  quadTypes: number[];
  /** 本分解用掉的红中（手牌内）张数；无癞子路径恒 0。 */
  wildcardsUsed: number;
  /** 天然 + 红中代位后的有效手牌（不含红中本体，按牌型升序）。 */
  effectiveHandTiles: Tile[];
  /** 标准型将牌中的天然牌张数；七对固定 0。 */
  pairNaturalCount: number;
  /** 标准型将牌中的红中张数；七对固定 0。 */
  pairWildcards: number;
}

function countsOf(tiles: readonly Tile[]): number[] {
  const counts = new Array<number>(MAHJONG_TILE_TYPES).fill(0);
  for (const t of tiles) counts[tileType(t)] += 1;
  return counts;
}

function sortByTileType(tiles: readonly Tile[]): Tile[] {
  return tiles
    .map((t) => ({ ...t }))
    .sort((a, b) => tileType(a) - tileType(b));
}

/** 七对：14 张、无副露、所有计数为偶数、对子数恰 7（四张算两对）。 */
export function isSevenPairs(hand: readonly Tile[]): boolean {
  if (hand.length !== 14) return false;
  const counts = countsOf(hand);
  let pairs = 0;
  for (const n of counts) {
    if (n % 2 !== 0) return false;
    pairs += n / 2;
  }
  return pairs === 7;
}

function splitSets(
  counts: number[],
  needSets: number,
  sets: SetDesc[],
): SetDesc[][] {
  if (needSets === 0) {
    return counts.every((n) => n === 0) ? [sets] : [];
  }
  const first = counts.findIndex((n) => n > 0);
  if (first < 0) return [];
  const out: SetDesc[][] = [];
  // 刻子
  if (counts[first]! >= 3) {
    const next = [...counts];
    next[first] -= 3;
    out.push(...splitSets(next, needSets - 1, [...sets, { kind: 'triplet', start: first }]));
  }
  // 顺子（同花色；first%9 <= 6 才能 start..start+2）
  if (first % 9 <= 6 && counts[first + 1]! > 0 && counts[first + 2]! > 0) {
    const next = [...counts];
    next[first] -= 1;
    next[first + 1] -= 1;
    next[first + 2] -= 1;
    out.push(...splitSets(next, needSets - 1, [...sets, { kind: 'sequence', start: first }]));
  }
  return out;
}

function dedup(decomps: Decomposition[]): Decomposition[] {
  const seen = new Set<string>();
  const out: Decomposition[] = [];
  for (const d of decomps) {
    const key = `${d.sevenPairs ? '7' : 's'}:${d.pair}:${d.sets
      .map((s) => `${s.kind}${s.start}`)
      .sort()
      .join(',')}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(d);
  }
  return out;
}

/**
 * 标准型分解（无癞子内部工具；仅天然牌）。副露占 (4 - needSets) 副。
 * 输出顺序与字段用途见文件头注释；新字段填无癞子默认值。
 */
export function standardDecompositions(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
): Decomposition[] {
  const needSets = 4 - melds.length;
  if (needSets < 0 || hand.length !== needSets * 3 + 2) return [];
  const counts = countsOf(hand);
  const quadTypes = counts
    .map((n, type) => (n === 4 ? type : -1))
    .filter((type) => type >= 0);
  const out: Decomposition[] = [];
  for (let pair = 0; pair < MAHJONG_TILE_TYPES; pair += 1) {
    if (counts[pair]! < 2) continue;
    const rest = [...counts];
    rest[pair] -= 2;
    for (const sets of splitSets(rest, needSets, [])) {
      out.push({
        sets,
        pair,
        sevenPairs: false,
        quadTypes,
        wildcardsUsed: 0,
        effectiveHandTiles: sortByTileType(hand),
        pairNaturalCount: 2,
        pairWildcards: 0,
      });
    }
  }
  return dedup(out);
}

/** 无癞子快路径（原 `huDecompositions` 行为逐字保留，仅附加默认新字段）。 */
function legacyHuDecompositions(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  lackSuit: MahjongSuit,
): Decomposition[] {
  if (hand.some((t) => t.s === lackSuit)) return [];
  const out: Decomposition[] = [];
  if (melds.length === 0 && isSevenPairs(hand)) {
    const counts = countsOf(hand);
    out.push({
      sets: [],
      pair: -1,
      sevenPairs: true,
      quadTypes: counts.map((n, type) => (n === 4 ? type : -1)).filter((t) => t >= 0),
      wildcardsUsed: 0,
      effectiveHandTiles: sortByTileType(hand),
      pairNaturalCount: 0,
      pairWildcards: 0,
    });
  }
  out.push(...standardDecompositions(hand, melds));
  return dedup(out);
}

/* ------------------------------ 红中癞子路径 ------------------------------ */

const SET_KIND_RANK: Record<SetDesc['kind'], number> = { sequence: 0, triplet: 1 };

function compareSets(a: SetDesc, b: SetDesc): number {
  return SET_KIND_RANK[a.kind] - SET_KIND_RANK[b.kind] || a.start - b.start;
}

function sortSets(sets: readonly SetDesc[]): SetDesc[] {
  return sets
    .map((s) => ({ kind: s.kind, start: s.start }))
    .sort(compareSets);
}

function setsKeyOf(sets: readonly SetDesc[]): string {
  return sortSets(sets)
    .map((s) => `${s.kind === 'sequence' ? 's' : 't'}${s.start}`)
    .join(',');
}

function counts27Key(tiles: readonly Tile[]): string {
  const counts = new Array<number>(MAHJONG_TILE_TYPES).fill(0);
  for (const tile of tiles) counts[tileType(tile)]! += 1;
  return counts.join(',');
}

/** 分解完整规范 key（含有效牌/将牌构成/面子结构），用于去重、排序与 hz 计分 tie-break。 */
export function decompositionKey(d: Decomposition): string {
  return [
    d.sevenPairs ? '7' : 's',
    d.pair,
    d.pairNaturalCount,
    d.pairWildcards,
    d.wildcardsUsed,
    setsKeyOf(d.sets),
    counts27Key(d.effectiveHandTiles),
    [...d.quadTypes].sort((a, b) => a - b).join('.'),
  ].join('|');
}

/** hz 计分并列决胜键：与 `decompositionKey` 同公式，完整唯一且与输入顺序无关。 */
export function decompositionTieKey(d: Decomposition): string {
  return decompositionKey(d);
}

function tilesFromEffectiveCounts(counts: readonly number[]): Tile[] {
  const out: Tile[] = [];
  for (let type = 0; type < MAHJONG_TILE_TYPES; type += 1) {
    for (let i = 0; i < counts[type]!; i += 1) out.push(tileFromType(type));
  }
  return out;
}

function wildcardHuDecompositions(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  lackSuit: MahjongSuit,
  options: HuWildcardOptions,
): Decomposition[] {
  const needSets = 4 - melds.length;
  if (melds.length > 4 || hand.length !== needSets * 3 + 2) return [];

  const wildcard = options.wildcard;
  const natural: Tile[] = [];
  let W = 0;
  for (const tile of hand) {
    if (tile.s === wildcard.s && tile.r === wildcard.r) W += 1;
    else natural.push(tile);
  }
  if (natural.some((tile) => tile.s > 2)) return [];
  if (natural.some((tile) => tile.s === lackSuit)) return [];

  const N = new Array<number>(MAHJONG_TILE_TYPES).fill(0);
  for (const tile of natural) N[tile.s * 9 + (tile.r - 1)]! += 1;
  const quadTypes = N.map((n, type) => (n === 4 ? type : -1)).filter((type) => type >= 0);

  const allowed = new Array<boolean>(MAHJONG_TILE_TYPES).fill(false);
  const allowedTypes: number[] = [];
  for (let type = 0; type < MAHJONG_TILE_TYPES; type += 1) {
    if (!options.substituteLackSuit && Math.floor(type / 9) === lackSuit) continue;
    allowed[type] = true;
    allowedTypes.push(type);
  }
  const meldCounts = options.allowOverFour ? null : effectiveMeldNumberCounts(melds);

  const outByKey = new Map<string, Decomposition>();
  const emit = (d: Decomposition): void => {
    const key = decompositionKey(d);
    if (!outByKey.has(key)) outByKey.set(key, d);
  };

  /* ------------------------------- 七对 ------------------------------- */
  if (melds.length === 0 && (W === 0 || options.sevenPairsWithWildcard)) {
    const oddTypes: number[] = [];
    for (let type = 0; type < MAHJONG_TILE_TYPES; type += 1) {
      if (N[type]! % 2 === 1) oddTypes.push(type);
    }
    if (oddTypes.every((type) => allowed[type]) && oddTypes.length <= W) {
      const remaining = W - oddTypes.length;
      if (remaining % 2 === 0) {
        const base = [...N];
        for (const type of oddTypes) base[type]! += 1;
        const emitSeven = (counts: number[]): void => {
          if (meldCounts) {
            for (let type = 0; type < MAHJONG_TILE_TYPES; type += 1) {
              if (counts[type]! + meldCounts[type]! > 4) return;
            }
          }
          emit({
            sets: [],
            pair: -1,
            sevenPairs: true,
            quadTypes: [...quadTypes],
            wildcardsUsed: W,
            effectiveHandTiles: tilesFromEffectiveCounts(counts),
            pairNaturalCount: 0,
            pairWildcards: 0,
          });
        };
        const distribute = (startIndex: number, left: number, counts: number[]): void => {
          if (left === 0) {
            emitSeven(counts);
            return;
          }
          for (let i = startIndex; i < allowedTypes.length; i += 1) {
            const type = allowedTypes[i]!;
            counts[type]! += 2;
            distribute(i, left - 1, counts);
            counts[type]! -= 2;
          }
        };
        distribute(0, remaining / 2, base);
      }
    }
  }

  /* ------------------------------- 标准型 ------------------------------- */
  const allWildDescriptors: SetDesc[] = [];
  for (const type of allowedTypes) allWildDescriptors.push({ kind: 'triplet', start: type });
  for (let suit = 0; suit < 3; suit += 1) {
    for (let offset = 0; offset <= 6; offset += 1) {
      const start = suit * 9 + offset;
      if (allowed[start] && allowed[start + 1] && allowed[start + 2]) {
        allWildDescriptors.push({ kind: 'sequence', start });
      }
    }
  }
  allWildDescriptors.sort(compareSets);

  const allWildMemo = new Map<number, SetDesc[][]>();
  const allWildCombos = (count: number): SetDesc[][] => {
    const hit = allWildMemo.get(count);
    if (hit) return hit;
    const result: SetDesc[][] = [];
    const chosen: SetDesc[] = [];
    const walk = (startIndex: number, left: number): void => {
      if (left === 0) {
        result.push(sortSets(chosen));
        return;
      }
      for (let i = startIndex; i < allWildDescriptors.length; i += 1) {
        chosen.push(allWildDescriptors[i]!);
        walk(i, left - 1);
        chosen.pop();
      }
    };
    walk(0, count);
    allWildMemo.set(count, result);
    return result;
  };

  const setMemo = new Map<string, SetDesc[][]>();
  const enumerateSets = (
    counts: number[],
    wLeft: number,
    setsLeft: number,
  ): SetDesc[][] => {
    if (setsLeft === 0) {
      return counts.every((n) => n === 0) && wLeft === 0 ? [[]] : [];
    }
    if (wLeft < 0) return [];
    const stateKey = `${counts.join(',')}|${wLeft}|${setsLeft}`;
    const cached = setMemo.get(stateKey);
    if (cached) return cached;

    let results: SetDesc[][] = [];
    let first = -1;
    for (let i = 0; i < MAHJONG_TILE_TYPES; i += 1) {
      if (counts[i]! > 0) {
        first = i;
        break;
      }
    }
    if (first < 0) {
      if (wLeft === setsLeft * 3) results = allWildCombos(setsLeft);
    } else {
      // 刻子：消耗 k 张天然 first + (3-k) 红中
      const maxNatural = Math.min(3, counts[first]!);
      for (let k = 1; k <= maxNatural; k += 1) {
        const needWild = 3 - k;
        if (needWild > 0 && (!allowed[first] || wLeft < needWild)) continue;
        const next = [...counts];
        next[first]! -= k;
        for (const suffix of enumerateSets(next, wLeft - needWild, setsLeft - 1)) {
          results.push(sortSets([{ kind: 'triplet', start: first }, ...suffix]));
        }
      }
      // 顺子：first 可位于首/中/尾（start = first - offset）
      const base = Math.floor(first / 9) * 9;
      for (let offset = 0; offset <= 2; offset += 1) {
        const start = first - offset;
        if (start < base || start + 2 > base + 8) continue;
        const others = [start, start + 1, start + 2].filter((t) => t !== first);
        const nextBase = [...counts];
        nextBase[first]! -= 1;
        const branchOthers = (idx: number, current: number[], wl: number): void => {
          if (idx === others.length) {
            for (const suffix of enumerateSets(current, wl, setsLeft - 1)) {
              results.push(sortSets([{ kind: 'sequence', start }, ...suffix]));
            }
            return;
          }
          const target = others[idx]!;
          if (current[target]! > 0) {
            const next = [...current];
            next[target]! -= 1;
            branchOthers(idx + 1, next, wl);
          }
          if (wl > 0 && allowed[target]) {
            branchOthers(idx + 1, current, wl - 1);
          }
        };
        branchOthers(0, nextBase, wLeft);
      }
    }

    const seen = new Set<string>();
    const deduped: SetDesc[][] = [];
    for (const list of results) {
      const sorted = sortSets(list);
      const key = setsKeyOf(sorted);
      if (seen.has(key)) continue;
      seen.add(key);
      deduped.push(sorted);
    }
    setMemo.set(stateKey, deduped);
    return deduped;
  };

  const emitStandard = (
    pair: number,
    pairNaturalCount: number,
    pairWildcards: number,
    sets: SetDesc[],
  ): void => {
    const eff = new Array<number>(MAHJONG_TILE_TYPES).fill(0);
    eff[pair]! += 2;
    for (const s of sets) {
      if (s.kind === 'triplet') {
        eff[s.start]! += 3;
      } else {
        eff[s.start]! += 1;
        eff[s.start + 1]! += 1;
        eff[s.start + 2]! += 1;
      }
    }
    if (meldCounts) {
      for (let type = 0; type < MAHJONG_TILE_TYPES; type += 1) {
        if (eff[type]! + meldCounts[type]! > 4) return;
      }
    }
    emit({
      sets,
      pair,
      sevenPairs: false,
      quadTypes: [...quadTypes],
      wildcardsUsed: W,
      effectiveHandTiles: tilesFromEffectiveCounts(eff),
      pairNaturalCount,
      pairWildcards,
    });
  };

  for (let pair = 0; pair < MAHJONG_TILE_TYPES; pair += 1) {
    // 2 天然
    if (N[pair]! >= 2) {
      const rest = [...N];
      rest[pair]! -= 2;
      for (const sets of enumerateSets(rest, W, needSets)) {
        emitStandard(pair, 2, 0, sets);
      }
    }
    // 1 天然 + 1 红中
    if (N[pair]! >= 1 && W >= 1 && allowed[pair]) {
      const rest = [...N];
      rest[pair]! -= 1;
      for (const sets of enumerateSets(rest, W - 1, needSets)) {
        emitStandard(pair, 1, 1, sets);
      }
    }
    // 2 红中
    if (W >= 2 && allowed[pair]) {
      for (const sets of enumerateSets([...N], W - 2, needSets)) {
        emitStandard(pair, 0, 2, sets);
      }
    }
  }

  return [...outByKey.keys()].sort().map((key) => outByKey.get(key)!);
}

/**
 * 全部合法分解。缺门有牌 ⇒ 空；张数不符 ⇒ 空。
 * 七对只允许无副露。
 *
 * `options === null`：无癞子快路径（普通四川/tdh/sx 之外的共享四川引擎）；
 * `options !== null`：`chengdu_hz` 红中癞子路径（调用方用 `huWildcardOptionsOf(rules)`）。
 */
export function huDecompositions(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  lackSuit: MahjongSuit,
  options: HuWildcardOptions | null,
): Decomposition[] {
  if (options === null) return legacyHuDecompositions(hand, melds, lackSuit);
  return wildcardHuDecompositions(hand, melds, lackSuit, options);
}

export function canHuShape(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  lackSuit: MahjongSuit,
  options: HuWildcardOptions | null,
): boolean {
  return huDecompositions(hand, melds, lackSuit, options).length > 0;
}

/** 缺门/副露/张数形状校验（抛错版本，供动作入口用；仅校验天然输入，无癞子 options）。 */
export function assertHuInput(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  lackSuit: MahjongSuit,
): void {
  if (hand.some((t) => t.s === lackSuit)) {
    throw new ProtocolError('手中有缺门牌，不能胡');
  }
  const needSets = 4 - melds.length;
  if (needSets < 0 || hand.length !== needSets * 3 + 2) {
    throw new ProtocolError(
      `手牌张数非法：副露 ${melds.length} 副时应为 ${needSets * 3 + 2} 张，收到 ${hand.length}`,
    );
  }
}
