/** 二人麻将胡牌分解：标准型（4 面子 + 将）/ 七对族 / 九莲宝灯（仅万+字 16 种牌）。 */
import { tileType, type MahjongMeldView, type Tile } from '@fight-the-landlord/protocol';
import { ERMJ_TILE_TYPES } from './deck';

export interface ErmjSetInfo {
  kind: 'chow' | 'pung' | 'kong';
  /** chow: 起始牌型 id（0..6 万）；pung/kong: 牌型 id（0..8 或 27..33）。 */
  type: number;
  /** 是否暗刻/暗杠（手牌内成组）；副露为 false。 */
  concealed: boolean;
  /** 杠类型（仅 kind='kong'）：gang=明杠（直杠/补杠）、angang=暗杠。 */
  gangKind?: 'gang' | 'angang';
}

export interface ErmjDecomposition {
  family: 'standard' | 'sevenPairs';
  /** 将牌牌型 id；七对族为 null。 */
  pair: number | null;
  /** 全部面子（含副露），长度 = 4（七对族为空）。 */
  sets: ErmjSetInfo[];
  /** 手牌明牌计数（34 位；不含副露）。 */
  concealedCounts: number[];
  /** 全部牌计数（34 位；含副露，杠按 4 张计）。 */
  allCounts: number[];
  /** 特殊牌型标记。 */
  special?: 'sevenPairs' | 'lianQiDui' | 'jiuLian';
}

const HONOR_START = 27;

function counts34(tiles: readonly Tile[]): number[] {
  const c = new Array<number>(34).fill(0);
  for (const t of tiles) c[tileType(t)]! += 1;
  return c;
}

function meldSetInfo(meld: MahjongMeldView): ErmjSetInfo {
  const tiles = meld.tiles;
  if (meld.kind === 'chi') {
    const minType = Math.min(...tiles.map((t) => tileType(t)));
    return { kind: 'chow', type: minType, concealed: false };
  }
  const type = tileType(tiles[0]!);
  if (meld.kind === 'angang') return { kind: 'kong', type, concealed: true, gangKind: 'angang' };
  if (meld.kind === 'gang') return { kind: 'kong', type, concealed: false, gangKind: 'gang' };
  return { kind: 'pung', type, concealed: false };
}

function allCountsOf(concealed: number[], melds: readonly MahjongMeldView[]): number[] {
  const all = [...concealed];
  for (const meld of melds) {
    for (const t of meld.tiles) all[tileType(t)]! += 1;
  }
  return all;
}

/** 标准型分解（穷举所有不重复分解）。 */
export function ermjStandardDecompositions(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[] = [],
): ErmjDecomposition[] {
  const counts = counts34(hand);
  // 任何非法牌型（筒条或越界）直接空
  for (let i = 0; i < 34; i += 1) {
    if (counts[i]! > 0 && !ERMJ_TILE_TYPES.includes(i)) return [];
  }
  const meldCount = melds.length;
  if (meldCount > 4) return [];
  const setsNeeded = 4 - meldCount;
  if (hand.length !== setsNeeded * 3 + 2) return [];
  for (const t of hand) {
    if (!ERMJ_TILE_TYPES.includes(tileType(t))) return [];
    if (t.s === 0 && (t.r < 1 || t.r > 9)) return [];
  }
  const meldSets = melds.map(meldSetInfo);
  const all = allCountsOf(counts, melds);
  const out: ErmjDecomposition[] = [];

  const trySets = (
    work: number[],
    sets: ErmjSetInfo[],
    startSearch: number,
  ): void => {
    let first = -1;
    for (let i = startSearch; i < 34; i += 1) {
      if (work[i]! > 0) {
        first = i;
        break;
      }
    }
    if (first < 0) {
      if (sets.length === setsNeeded) {
        out.push({
          family: 'standard',
          pair: -1, // 调用方回填
          sets: [...sets, ...meldSets],
          concealedCounts: [...counts],
          allCounts: [...all],
        });
      }
      return;
    }
    // 刻子（万或字）
    if (work[first]! >= 3) {
      work[first]! -= 3;
      trySets(work, [...sets, { kind: 'pung', type: first, concealed: true }], first);
      work[first]! += 3;
    }
    // 顺子：仅万（type 0..8，起始 0..6）
    if (first < 7 && work[first + 1]! > 0 && work[first + 2]! > 0) {
      work[first]! -= 1;
      work[first + 1]! -= 1;
      work[first + 2]! -= 1;
      trySets(work, [...sets, { kind: 'chow', type: first, concealed: true }], first);
      work[first]! += 1;
      work[first + 1]! += 1;
      work[first + 2]! += 1;
    }
  };

  for (const pairType of ERMJ_TILE_TYPES) {
    if (counts[pairType]! < 2) continue;
    const work = [...counts];
    work[pairType]! -= 2;
    const before = out.length;
    trySets(work, [], 0);
    for (let i = before; i < out.length; i += 1) out[i]!.pair = pairType;
  }
  return out;
}

/** 七对：7 个对子（4 张相同算两对）。仅门清 14 张。 */
export function isErmjSevenPairs(hand: readonly Tile[], melds: readonly MahjongMeldView[] = []): boolean {
  if (melds.length > 0 || hand.length !== 14) return false;
  const counts = counts34(hand);
  let pairs = 0;
  for (let i = 0; i < 34; i += 1) {
    const c = counts[i]!;
    if (c > 0 && !ERMJ_TILE_TYPES.includes(i)) return false;
    if (c % 2 !== 0) return false;
    pairs += c / 2;
  }
  return pairs === 7;
}

/** 连七对：同花色 7 个连续对子（仅万：1–7 / 2–8 / 3–9）。 */
export function isErmjLianQiDui(hand: readonly Tile[], melds: readonly MahjongMeldView[] = []): boolean {
  if (melds.length > 0 || hand.length !== 14) return false;
  if (!hand.every((t) => t.s === 0)) return false;
  const counts = counts34(hand);
  for (const start of [0, 1, 2]) {
    let ok = true;
    for (let i = 0; i < 9; i += 1) {
      const expected = i >= start && i < start + 7 ? 2 : 0;
      if (counts[i] !== expected) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

/** 九莲宝灯：门清，万 1112345678999 + 任意一张万。 */
export function isErmjJiuLianBaoDeng(hand: readonly Tile[], melds: readonly MahjongMeldView[] = []): boolean {
  if (melds.length > 0 || hand.length !== 14) return false;
  if (!hand.every((t) => t.s === 0)) return false;
  const counts = counts34(hand);
  const base = [3, 1, 1, 1, 1, 1, 1, 1, 3];
  let extra = 0;
  for (let i = 0; i < 9; i += 1) {
    const diff = counts[i]! - base[i]!;
    if (diff < 0 || diff > 1) return false;
    extra += diff;
  }
  return extra === 1;
}

/** 全部可胡分解：标准型 + 七对 + 连七对 + 九莲宝灯特型（后者复用任一标准分解并打标）。 */
export function ermjHuDecompositions(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[] = [],
): ErmjDecomposition[] {
  const counts = counts34(hand);
  for (let i = 0; i < 34; i += 1) {
    if (counts[i]! > 0 && !ERMJ_TILE_TYPES.includes(i)) return [];
  }
  const standard = ermjStandardDecompositions(hand, melds);
  const out: ErmjDecomposition[] = [...standard];
  const all = allCountsOf(counts, melds);
  if (isErmjSevenPairs(hand, melds)) {
    out.push({
      family: 'sevenPairs',
      pair: null,
      sets: [],
      concealedCounts: [...counts],
      allCounts: [...all],
      special: 'sevenPairs',
    });
  }
  if (isErmjLianQiDui(hand, melds)) {
    const base = standard[0];
    if (base) {
      out.push({ ...base, sets: base.sets.map((s) => ({ ...s })), special: 'lianQiDui' });
    } else {
      out.push({
        family: 'sevenPairs',
        pair: null,
        sets: [],
        concealedCounts: [...counts],
        allCounts: [...all],
        special: 'lianQiDui',
      });
    }
  }
  if (isErmjJiuLianBaoDeng(hand, melds)) {
    const base = standard[0];
    if (base) {
      out.push({ ...base, sets: base.sets.map((s) => ({ ...s })), special: 'jiuLian' });
    }
  }
  return out;
}

export function canErmjHu(hand: readonly Tile[], melds: readonly MahjongMeldView[] = []): boolean {
  return ermjHuDecompositions(hand, melds).length > 0;
}

void HONOR_START;
