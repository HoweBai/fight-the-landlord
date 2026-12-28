/** 听牌枚举与最大番（hint/查叫/机器人共用）。 */
import {
  MAHJONG_TILE_TYPES,
  tileFromType,
  type MahjongMeldView,
  type MahjongRulesConfig,
  type MahjongSuit,
  type Tile,
} from '@fight-the-landlord/protocol';
import { EMPTY_HU_CONTEXT } from './features';
import { collectHuCompact, createHuSetMemo, huDecompositions } from './hu';
import { scoreCompactHuFan, scoreDecomps } from './scoring';
import { tdhTingResult, tdhTingTiles } from './tdh/score';
import { ermjTingResult, ermjTingTiles } from './ermj/score';
import { sxTingResult, sxTingTiles } from './sx/score';
import { hzRulesOf, huWildcardOptionsOf } from './wildcard';

export interface TingResult {
  tiles: Tile[];
  maxFan: number;
}

/** 听牌统一计算（每个候选只分解一次并复用 scoreDecomps）。 */
function computeTing(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  lackSuit: MahjongSuit | null,
  rules: MahjongRulesConfig,
): TingResult {
  if (rules.tdh) return tdhTingResult(hand, melds, rules.tdh);
  if (rules.sx) return sxTingResult(hand, melds, rules.sx);
  if (rules.ermj) return ermjTingResult(hand, melds, rules.ermj);
  if (lackSuit === null) return { tiles: [], maxFan: 0 };

  const hz = hzRulesOf(rules);
  const options = huWildcardOptionsOf(rules);
  const naturalCounts = new Array<number>(MAHJONG_TILE_TYPES).fill(0);
  let redCount = 0;
  for (const tile of hand) {
    if (tile.s <= 2) naturalCounts[tile.s * 9 + (tile.r - 1)]! += 1;
    if (
      options &&
      tile.s === options.wildcard.s &&
      tile.r === options.wildcard.r
    ) {
      redCount += 1;
    }
  }

  const tiles: Tile[] = [];
  let maxFan = 0;
  const memo = createHuSetMemo();
  const consider = (tile: Tile): void => {
    const candidate = [...hand, tile];
    let fan: number;
    if (options && hz) {
      const compact = collectHuCompact(candidate, melds, lackSuit, options, memo);
      if (!compact) return;
      const scored = scoreCompactHuFan(compact, {
        hand: candidate,
        melds,
        winningTile: tile,
        rules,
      });
      if (!scored.found) return;
      fan = scored.fan;
    } else {
      const decomps = huDecompositions(candidate, melds, lackSuit, options, memo);
      if (decomps.length === 0) return;
      fan = scoreDecomps(decomps, {
        hand: candidate,
        melds,
        winningTile: tile,
        context: EMPTY_HU_CONTEXT,
        rules,
      }).fan;
    }
    if (fan < rules.minFanToHu) return;
    tiles.push(tile);
    if (fan > maxFan) maxFan = fan;
  };

  for (let type = 0; type < MAHJONG_TILE_TYPES; type += 1) {
    if (naturalCounts[type]! >= 4) continue;
    const tile = tileFromType(type);
    if (tile.s === lackSuit) continue;
    consider(tile);
  }
  if (
    options &&
    hz &&
    hz.wildcard.asWinningTile &&
    hz.other.tingIncludesRedDragon &&
    redCount < 4
  ) {
    consider({ ...options.wildcard });
  }
  return { tiles, maxFan };
}

/** 所有能胡的牌型（去重、按牌型序；红中候选在末尾）。 */
export function tingTiles(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  lackSuit: MahjongSuit | null,
  rules: MahjongRulesConfig,
  ghostTypes: readonly number[] = [],
): Tile[] {
  if (rules.tdh) return tdhTingTiles(hand, melds, rules.tdh, ghostTypes);
  if (rules.sx) return sxTingTiles(hand, melds, rules.sx);
  if (rules.ermj) return ermjTingTiles(hand, melds);
  return computeTing(hand, melds, lackSuit, rules).tiles;
}

export function tingResult(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  lackSuit: MahjongSuit | null,
  rules: MahjongRulesConfig,
  ghostTypes: readonly number[] = [],
): TingResult {
  if (rules.tdh) return tdhTingResult(hand, melds, rules.tdh, ghostTypes);
  if (rules.sx) return sxTingResult(hand, melds, rules.sx);
  if (rules.ermj) return ermjTingResult(hand, melds, rules.ermj);
  return computeTing(hand, melds, lackSuit, rules);
}

export function isTing(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  lackSuit: MahjongSuit | null,
  rules: MahjongRulesConfig,
  ghostTypes: readonly number[] = [],
): boolean {
  return tingTiles(hand, melds, lackSuit, rules, ghostTypes).length > 0;
}
