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

function isTerminalTile(tile: Tile): boolean {
  return tile.s <= 2 && (tile.r === 1 || tile.r === 9);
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

function deriveHzFeatures(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  decomp: Decomposition,
  winningTile: Tile,
  context: HuContext,
  rootIncludesKong: boolean,
  hz: HzRulesConfig,
): HandFeatures {
  const effectiveTiles = decomp.effectiveHandTiles;
  const effectiveCounts = new Array<number>(MAHJONG_TILE_TYPES).fill(0);
  for (const tile of effectiveTiles) {
    if (tile.s <= 2) effectiveCounts[tileType(tile)]! += 1;
  }
  const naturalCounts = new Array<number>(MAHJONG_TILE_TYPES).fill(0);
  for (const tile of hand) {
    if (tile.s <= 2) naturalCounts[tileType(tile)]! += 1;
  }

  const sevenPairs = decomp.sevenPairs;
  const hasWildcardSubstitution =
    decomp.wildcardsUsed > 0 || melds.some((meld) => meldHasWildcardSubstitution(meld));
  const effectiveMeldTypes = melds.map((meld) => effectiveMeldType(meld));
  const patternsEnabled = hz.fan.effectivePatterns || !hasWildcardSubstitution;

  let fullFlush = false;
  let allPungs = false;
  let terminals = false;
  let all258 = false;
  if (patternsEnabled) {
    const suit = effectiveTiles[0]?.s;
    fullFlush =
      suit !== undefined &&
      effectiveTiles.every((tile) => tile.s === suit) &&
      effectiveMeldTypes.every((type) => isNumberType(type) && Math.floor(type / 9) === suit);
    allPungs =
      !sevenPairs &&
      decomp.sets.every((s) => s.kind === 'triplet') &&
      melds.every((meld) => meld.kind !== 'chi');
    all258 =
      effectiveTiles.every((tile) => [2, 5, 8].includes(tile.r)) &&
      effectiveMeldTypes.every(
        (type) => isNumberType(type) && [2, 5, 8].includes((type % 9) + 1),
      );
    terminals = sevenPairs
      ? effectiveTiles.every((tile) => isTerminalTile(tile))
      : decomp.sets.every(setContainsTerminal) &&
        effectiveMeldTypes.every((type) => isTerminalType(type)) &&
        isTerminalType(decomp.pair);
  }

  const hasTerminalTile = hz.fan.effectivePatterns
    ? effectiveTiles.some((tile) => isTerminalTile(tile)) ||
      effectiveMeldTypes.some((type) => isTerminalType(type))
    : hand.some((tile) => isTerminalTile(tile)) ||
      melds.some(
        (meld) =>
          effectiveMeldWildcardCount(meld) === 0 &&
          isTerminalType(effectiveMeldType(meld)),
      );

  const winningIsRed = isRedDragon(winningTile);
  let goldenWait = false;
  if (hz.fan.goldenWaitMode === 'natural') {
    goldenWait =
      !sevenPairs &&
      allPungs &&
      !winningIsRed &&
      decomp.pair === tileType(winningTile) &&
      decomp.pairNaturalCount >= 1;
  } else if (hz.fan.goldenWaitMode === 'effective') {
    if (!sevenPairs && allPungs) {
      goldenWait = winningIsRed
        ? decomp.pairWildcards >= 1
        : decomp.pair === tileType(winningTile) && decomp.pairNaturalCount >= 1;
    }
  }

  const naturalQuads = naturalCounts.filter((n) => n === 4).length;
  let naturalKongs = 0;
  if (rootIncludesKong) {
    for (const meld of melds) {
      if (meld.kind !== 'gang' && meld.kind !== 'angang') continue;
      if (effectiveMeldWildcardCount(meld) > 0) continue;
      if (!isNumberType(effectiveMeldType(meld))) continue;
      const first = meld.tiles[0];
      if (
        !first ||
        !meld.tiles.every((tile) => tile.s <= 2 && tile.s === first.s && tile.r === first.r)
      ) {
        continue;
      }
      naturalKongs += 1;
    }
  }
  let wildcardQuads = 0;
  if (hz.fan.wildcardRoot) {
    for (let type = 0; type < MAHJONG_TILE_TYPES; type += 1) {
      if (effectiveCounts[type]! >= 4 && naturalCounts[type]! < 4) wildcardQuads += 1;
    }
  }
  const rootCount = naturalQuads + naturalKongs + wildcardQuads;

  let dragonCount = 0;
  if (sevenPairs) {
    dragonCount = hz.fan.wildcardLongQiDui
      ? effectiveCounts.filter((n) => n >= 4).length
      : naturalCounts.filter((n) => n === 4).length;
  }

  const kongCount = melds.filter((m) => m.kind === 'gang' || m.kind === 'angang').length;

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
    kongCount,
    pairType: decomp.pair,
    sets: decomp.sets,
    winningTile,
    context,
  };
}

export function deriveFeatures(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  decomp: Decomposition,
  winningTile: Tile,
  context: HuContext,
  rootIncludesKong: boolean,
  hz: HzRulesConfig | null = null,
): HandFeatures {
  if (hz === null) {
    return deriveLegacyFeatures(hand, melds, decomp, winningTile, context, rootIncludesKong);
  }
  return deriveHzFeatures(hand, melds, decomp, winningTile, context, rootIncludesKong, hz);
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
