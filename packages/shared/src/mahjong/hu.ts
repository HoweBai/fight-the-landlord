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

/** 分解器后缀记忆化缓存（同一 ting 多次候选可共享；键含 allowedMask）。 */
export interface HuSetMemo {
  mask?: string;
  setLists: Map<number, Map<number, number[]>>;
  allWildLists: Map<number, number[]>;
}

export function createHuSetMemo(): HuSetMemo {
  return { setLists: new Map(), allWildLists: new Map() };
}

/** 共享数牌对象（只读约定；降低大量分解输出时的对象分配）。 */
const SHARED_NUMBER_TILES: readonly Tile[] = Object.freeze(
  Array.from({ length: MAHJONG_TILE_TYPES }, (_, type) => Object.freeze(tileFromType(type))),
) as readonly Tile[];

/** 面子 id 池：0..26 顺子（start），27..53 刻子（start=id-27）；id 升序即规范排序。 */
const SET_POOL: readonly SetDesc[] = Object.freeze([
  ...Array.from({ length: MAHJONG_TILE_TYPES }, (_, start) => Object.freeze({ kind: 'sequence' as const, start })),
  ...Array.from({ length: MAHJONG_TILE_TYPES }, (_, start) => Object.freeze({ kind: 'triplet' as const, start })),
]) as readonly SetDesc[];

const setDecodeOf = (id: number): SetDesc => SET_POOL[id] as SetDesc;

function sortSets(sets: readonly SetDesc[]): SetDesc[] {
  return sets
    .map((s) => ({ kind: s.kind, start: s.start }))
    .sort((a, b) => {
      const ra = a.kind === 'sequence' ? 0 : 1;
      const rb = b.kind === 'sequence' ? 0 : 1;
      return ra - rb || a.start - b.start;
    });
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

const DECOMPOSITION_KEY_CACHE = new WeakMap<Decomposition, string>();

/** 分解完整规范 key（含有效牌/将牌构成/面子结构），用于去重、排序与 hz 计分 tie-break。 */
export function decompositionKey(d: Decomposition): string {
  const cached = DECOMPOSITION_KEY_CACHE.get(d);
  if (cached !== undefined) return cached;
  const key = [
    d.sevenPairs ? '7' : 's',
    d.pair,
    d.pairNaturalCount,
    d.pairWildcards,
    d.wildcardsUsed,
    setsKeyOf(d.sets),
    counts27Key(d.effectiveHandTiles),
    [...d.quadTypes].sort((a, b) => a - b).join('.'),
  ].join('|');
  DECOMPOSITION_KEY_CACHE.set(d, key);
  return key;
}

/** hz 计分并列决胜键：与 `decompositionKey` 同公式，完整唯一且与输入顺序无关。 */
export function decompositionTieKey(d: Decomposition): string {
  return decompositionKey(d);
}

/** 规范 key 的分段字段比较：非末段字段后接 `|`(124) 大于所有字段字符 ⇒ 前缀时更长者在前。 */
function compareKeyField(a: string, b: string, isLast: boolean): number {
  if (a === b) return 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i += 1) {
    const ca = a.charCodeAt(i);
    const cb = b.charCodeAt(i);
    if (ca !== cb) return ca - cb;
  }
  if (isLast) return a.length - b.length;
  return a.length < b.length ? 1 : -1;
}

interface DecompositionParts {
  setsKey: string;
  effKey: string;
  quadKey: string;
}
const DECOMPOSITION_PARTS_CACHE = new WeakMap<object, DecompositionParts>();

function partsOf(d: Decomposition): DecompositionParts {
  const keyObj = d.sevenPairs ? d.effectiveHandTiles : d.sets;
  const cached = DECOMPOSITION_PARTS_CACHE.get(keyObj);
  if (cached) return cached;
  const quadKey = [...d.quadTypes].sort((x, y) => x - y).join('.');
  const parts = {
    setsKey: d.sevenPairs ? '' : setsKeyOf(d.sets),
    effKey: counts27Key(d.effectiveHandTiles),
    quadKey,
  };
  DECOMPOSITION_PARTS_CACHE.set(keyObj, parts);
  return parts;
}

/** 与 `decompositionKey(a) < decompositionKey(b)` 等价的快速比较器（负数 a<b）。 */
export function compareDecompositionKeys(a: Decomposition, b: Decomposition): number {
  if (a.sevenPairs !== b.sevenPairs) return a.sevenPairs ? -1 : 1;
  let c = compareKeyField(String(a.pair), String(b.pair), false);
  if (c !== 0) return c;
  c = compareKeyField(String(a.pairNaturalCount), String(b.pairNaturalCount), false);
  if (c !== 0) return c;
  c = compareKeyField(String(a.pairWildcards), String(b.pairWildcards), false);
  if (c !== 0) return c;
  c = compareKeyField(String(a.wildcardsUsed), String(b.wildcardsUsed), false);
  if (c !== 0) return c;
  const pa = partsOf(a);
  const pb = partsOf(b);
  c = compareKeyField(pa.setsKey, pb.setsKey, false);
  if (c !== 0) return c;
  c = compareKeyField(pa.effKey, pb.effKey, false);
  if (c !== 0) return c;
  return compareKeyField(pa.quadKey, pb.quadKey, true);
}

const PAIR_KEY_ORDER: readonly number[] = Array.from({ length: MAHJONG_TILE_TYPES }, (_, i) => i)
  .sort((x, y) => compareKeyField(String(x), String(y), false));

function tilesFromEffectiveCounts(counts: readonly number[]): Tile[] {
  const out: Tile[] = [];
  for (let type = 0; type < MAHJONG_TILE_TYPES; type += 1) {
    for (let i = 0; i < counts[type]!; i += 1) out.push(SHARED_NUMBER_TILES[type]!);
  }
  return out;
}

/** 向已排序 packed 面子列表中插入 id（保持升序；每项 6 bit）。 */
function prependSet(packed: number, count: number, id: number): number {
  let pos = 0;
  while (pos < count && ((packed >> (pos * 6)) & 63) < id) pos += 1;
  const shift = pos * 6;
  const lowerMask = shift === 0 ? 0 : (1 << shift) - 1;
  const lower = packed & lowerMask;
  const upper = packed & ~lowerMask;
  return lower | (id << shift) | (upper << 6);
}


const FIVE_POW = [1, 5, 25, 125, 625, 3125, 15625, 78125, 390625] as const;

interface WildcardCollected {
  needSets: number;
  W: number;
  quadTypes: number[];
  meldCounts: number[] | null;
  standardOut: Map<number, { pair: number; setsPacked: number; variantMask: number }>;
  sevenOut: Map<string, number[]>;
}

/** 紧凑分解结构（供 ting 性能路径；与 huDecompositions 同集合/同口径）。 */
export interface HuCompact {
  needSets: number;
  wildcardsUsed: number;
  quadTypes: number[];
  meldCounts: number[] | null;
  standard: Array<{ pair: number; setsPacked: number; variantMask: number }>;
  sevenPairs: number[][];
}

export function collectHuCompact(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  lackSuit: MahjongSuit,
  options: HuWildcardOptions,
  memo?: HuSetMemo,
): HuCompact | null {
  const collected = collectWildcardInternal(hand, melds, lackSuit, options, memo);
  if (!collected) return null;
  return {
    needSets: collected.needSets,
    wildcardsUsed: collected.W,
    quadTypes: collected.quadTypes,
    meldCounts: collected.meldCounts,
    standard: [...collected.standardOut.values()].map((r) => ({
      pair: r.pair,
      setsPacked: r.setsPacked,
      variantMask: r.variantMask,
    })),
    sevenPairs: [...collected.sevenOut.values()].map((counts) => [...counts]),
  };
}

/** 解码 packed 面子 id 列表（返回共享只读 SetDesc 引用）。 */
export function decodeHuSets(setsPacked: number, count: number): SetDesc[] {
  const out: SetDesc[] = [];
  for (let i = 0; i < count; i += 1) out.push(setDecodeOf((setsPacked >> (i * 6)) & 63));
  return out;
}

function collectWildcardInternal(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  lackSuit: MahjongSuit,
  options: HuWildcardOptions,
  memoInput?: HuSetMemo,
): WildcardCollected | null {
  const needSets = 4 - melds.length;
  if (melds.length > 4 || hand.length !== needSets * 3 + 2) return null;

  const wildcard = options.wildcard;
  const natural: Tile[] = [];
  let W = 0;
  for (const tile of hand) {
    if (tile.s === wildcard.s && tile.r === wildcard.r) W += 1;
    else natural.push(tile);
  }
  if (natural.some((tile) => tile.s > 2)) return null;
  if (natural.some((tile) => tile.s === lackSuit)) return null;

  const N = new Array<number>(MAHJONG_TILE_TYPES).fill(0);
  for (const tile of natural) N[tile.s * 9 + (tile.r - 1)]! += 1;
  let N0 = 0;
  let N1 = 0;
  let N2 = 0;
  for (let type = 0; type < MAHJONG_TILE_TYPES; type += 1) {
    const c = N[type]!;
    if (c === 0) continue;
    if (type < 9) N0 += c * FIVE_POW[type]!;
    else if (type < 18) N1 += c * FIVE_POW[type - 9]!;
    else N2 += c * FIVE_POW[type - 18]!;
  }
  let NMask = 0;
  for (let type = 0; type < MAHJONG_TILE_TYPES; type += 1) {
    if (N[type]! > 0) NMask |= 1 << type;
  }
  const quadTypes = N.map((n, type) => (n === 4 ? type : -1)).filter((type) => type >= 0);

  const allowed = new Array<boolean>(MAHJONG_TILE_TYPES).fill(false);
  const allowedTypes: number[] = [];
  for (let type = 0; type < MAHJONG_TILE_TYPES; type += 1) {
    if (!options.substituteLackSuit && Math.floor(type / 9) === lackSuit) continue;
    allowed[type] = true;
    allowedTypes.push(type);
  }
  let allowedMask = '';
  for (let type = 0; type < MAHJONG_TILE_TYPES; type += 1) allowedMask += allowed[type] ? '1' : '0';
  const meldCounts = options.allowOverFour ? null : effectiveMeldNumberCounts(melds);
  let memo = memoInput ?? createHuSetMemo();
  if (memo.mask !== undefined && memo.mask !== allowedMask) memo = createHuSetMemo();
  memo.mask = allowedMask;

  const sevenOut = new Map<string, number[]>();
  const standardOut = new Map<
    number,
    { pair: number; setsPacked: number; variantMask: number }
  >();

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
          const key = `7|${counts.join(',')}`;
          if (!sevenOut.has(key)) sevenOut.set(key, [...counts]);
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
  const allWildCombos = (count: number): number[] => {
    const hit = memo.allWildLists.get(count);
    if (hit) return hit;
    const descriptors: number[] = [];
    for (const type of allowedTypes) descriptors.push(27 + type);
    for (let suit = 0; suit < 3; suit += 1) {
      for (let offset = 0; offset <= 6; offset += 1) {
        const start = suit * 9 + offset;
        if (allowed[start] && allowed[start + 1] && allowed[start + 2]) {
          descriptors.push(start);
        }
      }
    }
    descriptors.sort((a, b) => a - b);
    const result: number[] = [];
    const walk = (startIndex: number, left: number, packed: number, chosenCount: number): void => {
      if (left === 0) {
        result.push(packed);
        return;
      }
      for (let i = startIndex; i < descriptors.length; i += 1) {
        walk(i, left - 1, packed | (descriptors[i]! << (chosenCount * 6)), chosenCount + 1);
      }
    };
    walk(0, count, 0, 0);
    memo.allWildLists.set(count, result);
    return result;
  };

  const enumerateSets = (
    counts: number[],
    mask: number,
    g0: number,
    g1: number,
    g2: number,
    wLeft: number,
    setsLeft: number,
  ): number[] => {
    if (setsLeft === 0) {
      return mask === 0 && wLeft === 0 ? [0] : [];
    }
    if (wLeft < 0) return [];
    const outerKey = g0 + g1 * 1953125;
    const innerKey = g2 * 1000 + wLeft * 10 + setsLeft;
    const outerMap = memo.setLists.get(outerKey);
    const cached = outerMap?.get(innerKey);
    if (cached) return cached;

    let results: number[] = [];
    const first = mask === 0 ? -1 : 31 - Math.clz32(mask & -mask);
    if (first < 0) {
      if (wLeft === setsLeft * 3) results = allWildCombos(setsLeft);
    } else {
      const tripletId = 27 + first;
      const maxNatural = Math.min(3, counts[first]!);
      const firstPow = FIVE_POW[first < 9 ? first : first < 18 ? first - 9 : first - 18]!;
      for (let k = 1; k <= maxNatural; k += 1) {
        const needWild = 3 - k;
        if (needWild > 0 && (!allowed[first] || wLeft < needWild)) continue;
        const dec = k * firstPow;
        const ng0 = first < 9 ? g0 - dec : g0;
        const ng1 = first >= 9 && first < 18 ? g1 - dec : g1;
        const ng2 = first >= 18 ? g2 - dec : g2;
        counts[first]! -= k;
        const ngMask = counts[first] === 0 ? mask & ~(1 << first) : mask;
        for (const suffix of enumerateSets(counts, ngMask, ng0, ng1, ng2, wLeft - needWild, setsLeft - 1)) {
          results.push(prependSet(suffix, setsLeft - 1, tripletId));
        }
        counts[first]! += k;
      }
      const base = Math.floor(first / 9) * 9;
      const baseG0 = first < 9 ? g0 - firstPow : g0;
      const baseG1 = first >= 9 && first < 18 ? g1 - firstPow : g1;
      const baseG2 = first >= 18 ? g2 - firstPow : g2;
      for (let offset = 0; offset <= 2; offset += 1) {
        const start = first - offset;
        if (start < base || start + 2 > base + 8) continue;
        const t1 = offset === 0 ? start + 1 : start;
        const t2 = offset === 2 ? start + 1 : start + 2;
        const p1 = FIVE_POW[t1 < 9 ? t1 : t1 < 18 ? t1 - 9 : t1 - 18]!;
        const p2 = FIVE_POW[t2 < 9 ? t2 : t2 < 18 ? t2 - 9 : t2 - 18]!;
        const hasNat1 = counts[t1]! > 0;
        const hasNat2 = counts[t2]! > 0;
        const canWild1 = wLeft > 0 && allowed[t1];
        const canWild2 = wLeft > 0 && allowed[t2];
        counts[first]! -= 1;
        const baseMask = counts[first] === 0 ? mask & ~(1 << first) : mask;
        // 1) 两个位置都用天然
        if (hasNat1 && hasNat2) {
          counts[t1]! -= 1;
          counts[t2]! -= 1;
          let ng0 = baseG0;
          let ng1 = baseG1;
          let ng2 = baseG2;
          if (t1 < 9) ng0 -= p1;
          else if (t1 < 18) ng1 -= p1;
          else ng2 -= p1;
          if (t2 < 9) ng0 -= p2;
          else if (t2 < 18) ng1 -= p2;
          else ng2 -= p2;
          const m1 = counts[t1] === 0 ? baseMask & ~(1 << t1) : baseMask;
          const m2 = counts[t2] === 0 ? m1 & ~(1 << t2) : m1;
          for (const suffix of enumerateSets(counts, m2, ng0, ng1, ng2, wLeft, setsLeft - 1)) {
            results.push(prependSet(suffix, setsLeft - 1, start));
          }
          counts[t2]! += 1;
          counts[t1]! += 1;
        }
        // 2) t1 天然 + t2 红中
        if (hasNat1 && canWild2) {
          counts[t1]! -= 1;
          let ng0 = baseG0;
          let ng1 = baseG1;
          let ng2 = baseG2;
          if (t1 < 9) ng0 -= p1;
          else if (t1 < 18) ng1 -= p1;
          else ng2 -= p1;
          const m1 = counts[t1] === 0 ? baseMask & ~(1 << t1) : baseMask;
          for (const suffix of enumerateSets(counts, m1, ng0, ng1, ng2, wLeft - 1, setsLeft - 1)) {
            results.push(prependSet(suffix, setsLeft - 1, start));
          }
          counts[t1]! += 1;
        }
        // 3) t1 红中 + t2 天然
        if (canWild1 && hasNat2) {
          counts[t2]! -= 1;
          let ng0 = baseG0;
          let ng1 = baseG1;
          let ng2 = baseG2;
          if (t2 < 9) ng0 -= p2;
          else if (t2 < 18) ng1 -= p2;
          else ng2 -= p2;
          const m2 = counts[t2] === 0 ? baseMask & ~(1 << t2) : baseMask;
          for (const suffix of enumerateSets(counts, m2, ng0, ng1, ng2, wLeft - 1, setsLeft - 1)) {
            results.push(prependSet(suffix, setsLeft - 1, start));
          }
          counts[t2]! += 1;
        }
        // 4) 两个位置都用红中
        if (canWild1 && canWild2 && wLeft >= 2) {
          for (const suffix of enumerateSets(counts, baseMask, baseG0, baseG1, baseG2, wLeft - 2, setsLeft - 1)) {
            results.push(prependSet(suffix, setsLeft - 1, start));
          }
        }
        counts[first]! += 1;
      }
    }

    const seen = new Set<number>();
    const deduped: number[] = [];
    for (const packed of results) {
      if (seen.has(packed)) continue;
      seen.add(packed);
      deduped.push(packed);
    }
    let outer = memo.setLists.get(outerKey);
    if (!outer) {
      outer = new Map();
      memo.setLists.set(outerKey, outer);
    }
    outer.set(innerKey, deduped);
    return deduped;
  };

  const emitStandard = (
    pair: number,
    pairNaturalCount: number,
    pairWildcards: number,
    setsPacked: number,
  ): void => {
    const structKey = setsPacked + (pair + 1) * 2 ** 24;
    let rec = standardOut.get(structKey);
    if (!rec) {
      rec = { pair, setsPacked, variantMask: 0 };
      standardOut.set(structKey, rec);
    }
    rec.variantMask |= 1 << (pairNaturalCount * 3 + pairWildcards);
  };

  for (let pair = 0; pair < MAHJONG_TILE_TYPES; pair += 1) {
    const pairPow = FIVE_POW[pair < 9 ? pair : pair < 18 ? pair - 9 : pair - 18]!;
    if (N[pair]! >= 2) {
      const rest = [...N];
      rest[pair]! -= 2;
      const dec = 2 * pairPow;
      const ng0 = pair < 9 ? N0 - dec : N0;
      const ng1 = pair >= 9 && pair < 18 ? N1 - dec : N1;
      const ng2 = pair >= 18 ? N2 - dec : N2;
      const restMask = rest[pair] === 0 ? NMask & ~(1 << pair) : NMask;
      for (const setsPacked of enumerateSets(rest, restMask, ng0, ng1, ng2, W, needSets)) {
        emitStandard(pair, 2, 0, setsPacked);
      }
    }
    if (N[pair]! >= 1 && W >= 1 && allowed[pair]) {
      const rest = [...N];
      rest[pair]! -= 1;
      const ng0 = pair < 9 ? N0 - pairPow : N0;
      const ng1 = pair >= 9 && pair < 18 ? N1 - pairPow : N1;
      const ng2 = pair >= 18 ? N2 - pairPow : N2;
      const restMask = rest[pair] === 0 ? NMask & ~(1 << pair) : NMask;
      for (const setsPacked of enumerateSets(rest, restMask, ng0, ng1, ng2, W - 1, needSets)) {
        emitStandard(pair, 1, 1, setsPacked);
      }
    }
    if (W >= 2 && allowed[pair]) {
      for (const setsPacked of enumerateSets([...N], NMask, N0, N1, N2, W - 2, needSets)) {
        emitStandard(pair, 0, 2, setsPacked);
      }
    }
  }
  return { needSets, W, quadTypes, meldCounts, standardOut, sevenOut };
}

function wildcardHuDecompositions(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  lackSuit: MahjongSuit,
  options: HuWildcardOptions,
  memoInput?: HuSetMemo,
): Decomposition[] {
  const collected = collectWildcardInternal(hand, melds, lackSuit, options, memoInput);
  if (!collected) return [];
  const { needSets, W, quadTypes, meldCounts, standardOut, sevenOut } = collected;
  /* ------------------------------ 构造输出 ------------------------------ */
  const out: Decomposition[] = [];
  const quadKey = quadTypes.join('.');
  const quadList = [...quadTypes];

  // 七对：F0='7' 在所有标准型（'s'）之前；同组按 effKey（F6）字典序
  const sevenEntries: Array<{ effKey: string; d: Decomposition }> = [];
  for (const counts of sevenOut.values()) {
    const effKey = counts.join(',');
    const tiles = tilesFromEffectiveCounts(counts);
    DECOMPOSITION_PARTS_CACHE.set(tiles, { setsKey: '', effKey, quadKey });
    sevenEntries.push({
      effKey,
      d: {
        sets: [],
        pair: -1,
        sevenPairs: true,
        quadTypes: [...quadList],
        wildcardsUsed: W,
        effectiveHandTiles: tiles,
        pairNaturalCount: 0,
        pairWildcards: 0,
      },
    });
  }
  sevenEntries.sort((a, b) => compareKeyField(a.effKey, b.effKey, false));
  for (const entry of sevenEntries) out.push(entry.d);

  // 标准型：按 pair 字符串序 → pairNat/pairWild 序 → setsKey/effKey 序
  const byPair = new Map<number, Array<{ setsKey: string; effKey: string; decomp: Decomposition }>>();
  for (const rec of standardOut.values()) {
    const eff = new Array<number>(MAHJONG_TILE_TYPES).fill(0);
    eff[rec.pair]! += 2;
    const sets: SetDesc[] = [];
    for (let i = 0; i < needSets; i += 1) {
      const id = (rec.setsPacked >> (i * 6)) & 63;
      const desc = setDecodeOf(id);
      sets.push(desc);
      if (desc.kind === 'triplet') {
        eff[desc.start]! += 3;
      } else {
        eff[desc.start]! += 1;
        eff[desc.start + 1]! += 1;
        eff[desc.start + 2]! += 1;
      }
    }
    if (meldCounts) {
      let tooMany = false;
      for (let type = 0; type < MAHJONG_TILE_TYPES; type += 1) {
        if (eff[type]! + meldCounts[type]! > 4) {
          tooMany = true;
          break;
        }
      }
      if (tooMany) continue;
    }
    const tiles = tilesFromEffectiveCounts(eff);
    const effKey = eff.join(',');
    const setsKey = sets
      .map((s) => `${s.kind === 'sequence' ? 's' : 't'}${s.start}`)
      .join(',');
    DECOMPOSITION_PARTS_CACHE.set(sets, { setsKey, effKey, quadKey });
    // 记录结构共享数据，供各将牌构成变体复用
    const variants: Array<{ nat: number; wild: number }> = [];
    for (let idx = 0; idx < 9; idx += 1) {
      if ((rec.variantMask & (1 << idx)) === 0) continue;
      variants.push({ nat: Math.floor(idx / 3), wild: idx % 3 });
    }
    let list = byPair.get(rec.pair);
    if (!list) {
      list = [];
      byPair.set(rec.pair, list);
    }
    for (const v of variants) {
      list.push({
        setsKey,
        effKey,
        decomp: {
          sets,
          pair: rec.pair,
          sevenPairs: false,
          quadTypes: [...quadList],
          wildcardsUsed: W,
          effectiveHandTiles: tiles,
          pairNaturalCount: v.nat,
          pairWildcards: v.wild,
        },
      });
    }
  }
  for (const pair of PAIR_KEY_ORDER) {
    const list = byPair.get(pair);
    if (!list) continue;
    // 同 pair 内分解 key 字段序为 pairNat → pairWild → setsKey → effKey
    list.sort(
      (a, b) =>
        compareKeyField(String(a.decomp.pairNaturalCount), String(b.decomp.pairNaturalCount), false) ||
        compareKeyField(String(a.decomp.pairWildcards), String(b.decomp.pairWildcards), false) ||
        compareKeyField(a.setsKey, b.setsKey, false) ||
        compareKeyField(a.effKey, b.effKey, false),
    );
    for (const entry of list) out.push(entry.decomp);
  }
  return out;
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
  memo?: HuSetMemo,
): Decomposition[] {
  if (options === null) return legacyHuDecompositions(hand, melds, lackSuit);
  return wildcardHuDecompositions(hand, melds, lackSuit, options, memo);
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
