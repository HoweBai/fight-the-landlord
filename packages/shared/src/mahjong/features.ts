/** 胡牌后的规范特征（计分策略的唯一输入）。 */
import {
  MAHJONG_TILE_TYPES,
  isRedDragon,
  tileType,
  type HzRulesConfig,
  type MahjongMeldView,
  type Tile,
} from '@fight-the-landlord/protocol';
import type { Decomposition, SetDesc } from './hu';
import {
  effectiveMeldType,
  effectiveMeldWildcardCount,
  meldHasWildcardSubstitution,
} from './wildcard';

export interface HuContext {
  selfDraw: boolean;
  winAfterKong: boolean;
  shootAfterKong: boolean;
  robbingKong: boolean;
  underTheSea: boolean;
  lastFour: boolean;
  tianHu?: boolean;
  diHu?: boolean;
}

export interface HandFeatures {
  sevenPairs: boolean;
  allPungs: boolean;
  goldenWait: boolean;
  fullFlush: boolean;
  terminals: boolean;
  all258: boolean;
  hasTerminalTile: boolean;
  /** 根数：天然四张 +（根含杠时）天然杠 +（wildcardRoot 时）有效牌凑成的四张。 */
  rootCount: number;
  /** 龙七对驱动数：普通局=七对天然四张数、非七对 0；red hz 按 wildcardLongQiDui。 */
  dragonCount: number;
  kongCount: number;
  pairType: number;
  sets: SetDesc[];
  winningTile: Tile;
  context: HuContext;
}

/** 手牌/副露级特征预计算（同一候选的多分解共享，避免重复扫描）。 */
export interface HzFeatureContext {
  naturalCounts: number[];
  naturalHasTerminal: boolean;
  effectiveMeldTypes: number[];
  hasWildcardMeldSubstitution: boolean;
  hasTerminalMeldsEffective: boolean;
  hasTerminalMeldsNatural: boolean;
  naturalQuads: number;
  naturalKongs: number;
  kongCount: number;
}

/** 紧凑分解输入（供 ting 性能路径共用特征推导；字段语义同 Decomposition）。 */
export interface HzCompactDecomp {
  sets: readonly SetDesc[];
  pair: number;
  sevenPairs: boolean;
  wildcardsUsed: number;
  effectiveCounts: readonly number[];
  pairNaturalCount: number;
  pairWildcards: number;
}

export function allTiles(hand: readonly Tile[], melds: readonly MahjongMeldView[]): Tile[] {
  return [...hand, ...melds.flatMap((m) => m.tiles)];
}

function isTerminalRank(type: number): boolean {
  const rank = (type % 9) + 1;
  return rank === 1 || rank === 9;
}

function isNumberType(type: number): boolean {
  return type >= 0 && type < MAHJONG_TILE_TYPES;
}

function isTerminalType(type: number): boolean {
  return isNumberType(type) && isTerminalRank(type);
}

function setContainsTerminal(set: SetDesc): boolean {
  if (!isNumberType(set.start)) return false;
  const startRank = (set.start % 9) + 1;
  return set.kind === 'triplet' ? startRank === 1 || startRank === 9 : startRank === 1 || startRank === 7;
}

function meldContainsTerminal(meld: MahjongMeldView): boolean {
  const tile = meld.tiles[0]!;
  return isTerminalRank(tileType(tile));
}

export function createHzFeatureContext(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  rootIncludesKong: boolean,
): HzFeatureContext {
  const naturalCounts = new Array<number>(MAHJONG_TILE_TYPES).fill(0);
  for (const tile of hand) {
    if (tile.s <= 2) naturalCounts[tileType(tile)]! += 1;
  }
  let naturalHasTerminal = false;
  for (let type = 0; type < MAHJONG_TILE_TYPES; type += 1) {
    if (naturalCounts[type]! > 0 && isTerminalRank(type)) {
      naturalHasTerminal = true;
      break;
    }
  }
  const effectiveMeldTypes = melds.map((meld) => effectiveMeldType(meld));
  let hasWildcardMeldSubstitution = false;
  let hasTerminalMeldsEffective = false;
  let hasTerminalMeldsNatural = false;
  let naturalKongs = 0;
  let kongCount = 0;
  for (let i = 0; i < melds.length; i += 1) {
    const meld = melds[i]!;
    const type = effectiveMeldTypes[i]!;
    if (meldHasWildcardSubstitution(meld)) hasWildcardMeldSubstitution = true;
    if (isTerminalType(type)) hasTerminalMeldsEffective = true;
    if (effectiveMeldWildcardCount(meld) === 0 && isTerminalType(type)) {
      hasTerminalMeldsNatural = true;
    }
    if (meld.kind === 'gang' || meld.kind === 'angang') {
      kongCount += 1;
      if (
        rootIncludesKong &&
        effectiveMeldWildcardCount(meld) === 0 &&
        isNumberType(type)
      ) {
        const first = meld.tiles[0];
        if (
          first &&
          meld.tiles.length === 4 &&
          (meld.effectiveType === undefined ||
            (Number.isInteger(meld.effectiveType) &&
              first.s <= 2 &&
              meld.effectiveType === tileType(first))) &&
          meld.tiles.every(
            (tile) => tile.s <= 2 && tile.s === first.s && tile.r === first.r,
          )
        ) {
          naturalKongs += 1;
        }
      }
    }
  }
  return {
    naturalCounts,
    naturalHasTerminal,
    effectiveMeldTypes,
    hasWildcardMeldSubstitution,
    hasTerminalMeldsEffective,
    hasTerminalMeldsNatural,
    naturalQuads: naturalCounts.filter((n) => n === 4).length,
    naturalKongs,
    kongCount,
  };
}

/** 金钩钓判定真值（独立导出供紧凑路径复用，语义同 §4.2.3）。 */
export function computeGoldenWait(
  hz: HzRulesConfig,
  sevenPairs: boolean,
  allPungs: boolean,
  pair: number,
  pairNaturalCount: number,
  pairWildcards: number,
  winningTile: Tile,
): boolean {
  if (sevenPairs || !allPungs) return false;
  const mode = hz.fan.goldenWaitMode;
  if (mode === 'off') return false;
  const winningIsRed = isRedDragon(winningTile);
  if (mode === 'natural') {
    return (
      !winningIsRed &&
      pair === tileType(winningTile) &&
      pairNaturalCount >= 1
    );
  }
  return winningIsRed
    ? pairWildcards >= 1
    : pair === tileType(winningTile) && pairNaturalCount >= 1;
}

function deriveLegacyFeatures(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  decomp: Decomposition,
  winningTile: Tile,
  context: HuContext,
  rootIncludesKong: boolean,
): HandFeatures {
  const tiles = allTiles(hand, melds);
  const fullFlush = tiles.every((t) => t.s === tiles[0]!.s);
  const all258 = tiles.every((t) => [2, 5, 8].includes(t.r));
  const hasTerminalTile = tiles.some((t) => t.r === 1 || t.r === 9);
  const sevenPairs = decomp.sevenPairs;
  const allPungs = !sevenPairs && decomp.sets.every((s) => s.kind === 'triplet');
  const goldenWait =
    !sevenPairs &&
    allPungs &&
    decomp.pair === tileType(winningTile);

  const terminals = sevenPairs
    ? hand.every((t) => t.r === 1 || t.r === 9)
    : decomp.sets.every(setContainsTerminal) &&
      melds.every(meldContainsTerminal) &&
      isTerminalRank(decomp.pair);

  const counts = new Array<number>(MAHJONG_TILE_TYPES).fill(0);
  for (const t of hand) counts[tileType(t)] += 1;
  const handQuads = counts.filter((n) => n === 4).length;
  const kongMelds = melds.filter((m) => m.kind === 'gang' || m.kind === 'angang').length;
  const rootCount = handQuads + (rootIncludesKong ? kongMelds : 0);

  return {
    sevenPairs,
    allPungs,
    goldenWait,
    fullFlush,
    terminals,
    all258,
    hasTerminalTile,
    rootCount,
    dragonCount: sevenPairs ? handQuads : 0,
    kongCount: kongMelds,
    pairType: decomp.pair,
    sets: decomp.sets,
    winningTile,
    context,
  };
}

export function deriveHzFeaturesCompact(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  decomp: HzCompactDecomp,
  winningTile: Tile,
  context: HuContext,
  rootIncludesKong: boolean,
  hz: HzRulesConfig,
  precomputed?: HzFeatureContext,
): HandFeatures {
  const ctx = precomputed ?? createHzFeatureContext(hand, melds, rootIncludesKong);
  const effectiveCounts = decomp.effectiveCounts;
  const sevenPairs = decomp.sevenPairs;
  const hasWildcardSubstitution =
    decomp.wildcardsUsed > 0 || ctx.hasWildcardMeldSubstitution;
  const patternsEnabled = hz.fan.effectivePatterns || !hasWildcardSubstitution;

  let fullFlush = false;
  let allPungs = false;
  let terminals = false;
  let all258 = false;
  let hasTerminalTile = false;
  if (patternsEnabled) {
    let suit = -1;
    let sameSuit = true;
    let only258 = true;
    let allTerminals = true;
    let hasTerminal = false;
    for (let type = 0; type < MAHJONG_TILE_TYPES; type += 1) {
      if (effectiveCounts[type]! <= 0) continue;
      const typeSuit = Math.floor(type / 9);
      if (suit < 0) suit = typeSuit;
      else if (typeSuit !== suit) sameSuit = false;
      const rank = (type % 9) + 1;
      if (rank !== 2 && rank !== 5 && rank !== 8) only258 = false;
      if (rank === 1 || rank === 9) hasTerminal = true;
      else allTerminals = false;
    }
    fullFlush =
      suit >= 0 &&
      sameSuit &&
      ctx.effectiveMeldTypes.every(
        (type) => isNumberType(type) && Math.floor(type / 9) === suit,
      );
    allPungs =
      !sevenPairs &&
      decomp.sets.every((s) => s.kind === 'triplet') &&
      melds.every((meld) => meld.kind !== 'chi');
    all258 =
      only258 &&
      ctx.effectiveMeldTypes.every(
        (type) => isNumberType(type) && [2, 5, 8].includes((type % 9) + 1),
      );
    terminals = sevenPairs
      ? allTerminals
      : decomp.sets.every(setContainsTerminal) &&
        ctx.effectiveMeldTypes.every((type) => isTerminalType(type)) &&
        isTerminalType(decomp.pair);
    hasTerminalTile = hasTerminal || ctx.hasTerminalMeldsEffective;
  }
  if (!hz.fan.effectivePatterns) {
    hasTerminalTile = ctx.naturalHasTerminal || ctx.hasTerminalMeldsNatural;
  }

  const goldenWait = computeGoldenWait(
    hz,
    sevenPairs,
    allPungs,
    decomp.pair,
    decomp.pairNaturalCount,
    decomp.pairWildcards,
    winningTile,
  );

  let wildcardQuads = 0;
  if (hz.fan.wildcardRoot) {
    for (let type = 0; type < MAHJONG_TILE_TYPES; type += 1) {
      if (effectiveCounts[type]! >= 4 && ctx.naturalCounts[type]! < 4) wildcardQuads += 1;
    }
  }
  const rootCount = ctx.naturalQuads + ctx.naturalKongs + wildcardQuads;

  let dragonCount = 0;
  if (sevenPairs) {
    if (hz.fan.wildcardLongQiDui) {
      dragonCount = effectiveCounts.filter((n) => n >= 4).length;
    } else {
      dragonCount = ctx.naturalCounts.filter((n) => n === 4).length;
    }
  }

  return {
    sevenPairs,
    allPungs,
    goldenWait,
    fullFlush,
    terminals,
    all258,
    hasTerminalTile,
    rootCount,
    dragonCount,
    kongCount: ctx.kongCount,
    pairType: decomp.pair,
    sets: decomp.sets as SetDesc[],
    winningTile,
    context,
  };
}

function deriveHzFeatures(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  decomp: Decomposition,
  winningTile: Tile,
  context: HuContext,
  rootIncludesKong: boolean,
  hz: HzRulesConfig,
  precomputed?: HzFeatureContext,
): HandFeatures {
  const effectiveCounts = new Array<number>(MAHJONG_TILE_TYPES).fill(0);
  for (const tile of decomp.effectiveHandTiles) {
    if (tile.s <= 2) effectiveCounts[tileType(tile)]! += 1;
  }
  return deriveHzFeaturesCompact(
    hand,
    melds,
    {
      sets: decomp.sets,
      pair: decomp.pair,
      sevenPairs: decomp.sevenPairs,
      wildcardsUsed: decomp.wildcardsUsed,
      effectiveCounts,
      pairNaturalCount: decomp.pairNaturalCount,
      pairWildcards: decomp.pairWildcards,
    },
    winningTile,
    context,
    rootIncludesKong,
    hz,
    precomputed,
  );
}

export function deriveFeatures(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  decomp: Decomposition,
  winningTile: Tile,
  context: HuContext,
  rootIncludesKong: boolean,
  hz: HzRulesConfig | null = null,
  precomputed?: HzFeatureContext,
): HandFeatures {
  if (hz === null) {
    return deriveLegacyFeatures(hand, melds, decomp, winningTile, context, rootIncludesKong);
  }
  return deriveHzFeatures(
    hand,
    melds,
    decomp,
    winningTile,
    context,
    rootIncludesKong,
    hz,
    precomputed,
  );
}

export const EMPTY_HU_CONTEXT: HuContext = Object.freeze({
  selfDraw: false,
  winAfterKong: false,
  shootAfterKong: false,
  robbingKong: false,
  underTheSea: false,
  lastFour: false,
  tianHu: false,
  diHu: false,
});
