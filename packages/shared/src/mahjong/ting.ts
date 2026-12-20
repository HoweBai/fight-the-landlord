/** 听牌枚举与最大番（hint/查叫/机器人共用）。 */
import {
  MAHJONG_TILE_TYPES,
  countTiles,
  tileFromType,
  type MahjongMeldView,
  type MahjongRulesConfig,
  type MahjongSuit,
  type Tile,
} from '@fight-the-landlord/protocol';
import { EMPTY_HU_CONTEXT } from './features';
import { huDecompositions } from './hu';
import { scoreBestHand } from './scoring';
import { tdhTingResult, tdhTingTiles } from './tdh/score';
import { sxTingResult, sxTingTiles } from './sx/score';
import { hzRulesOf, huWildcardOptionsOf } from './wildcard';

export interface TingResult {
  tiles: Tile[];
  maxFan: number;
}

/** 所有能胡的牌型（去重、按牌型序）。 */
export function tingTiles(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  lackSuit: MahjongSuit | null,
  rules: MahjongRulesConfig,
): Tile[] {
  if (rules.tdh) return tdhTingTiles(hand, melds, rules.tdh);
  if (rules.sx) return sxTingTiles(hand, melds, rules.sx);
  if (rules.preset === 'chengdu_hz' || hzRulesOf(rules)) return []; // S1：癞子胡牌尚未实现
  if (lackSuit === null) return [];
  const counts = countTiles(hand);
  const out: Tile[] = [];
  for (let type = 0; type < MAHJONG_TILE_TYPES; type += 1) {
    if (counts[type]! >= 4) continue;
    const tile = tileFromType(type);
    if (tile.s === lackSuit) continue;
    const candidate = [...hand, tile];
    if (huDecompositions(candidate, melds, lackSuit, huWildcardOptionsOf(rules)).length === 0) continue;
    const score = scoreBestHand({
      hand: candidate,
      melds,
      lackSuit,
      winningTile: tile,
      context: EMPTY_HU_CONTEXT,
      rules,
    });
    if (score.fan >= rules.minFanToHu) out.push(tile);
  }
  return out;
}

export function tingResult(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  lackSuit: MahjongSuit | null,
  rules: MahjongRulesConfig,
): TingResult {
  if (rules.tdh) return tdhTingResult(hand, melds, rules.tdh);
  if (rules.sx) return sxTingResult(hand, melds, rules.sx);
  if (rules.preset === 'chengdu_hz' || hzRulesOf(rules)) return { tiles: [], maxFan: 0 };
  if (lackSuit === null) return { tiles: [], maxFan: 0 };
  const tiles = tingTiles(hand, melds, lackSuit, rules);
  let maxFan = 0;
  for (const tile of tiles) {
    const score = scoreBestHand({
      hand: [...hand, tile],
      melds,
      lackSuit,
      winningTile: tile,
      context: EMPTY_HU_CONTEXT,
      rules,
    });
    if (score.fan > maxFan) maxFan = score.fan;
  }
  return { tiles, maxFan };
}

export function isTing(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  lackSuit: MahjongSuit | null,
  rules: MahjongRulesConfig,
): boolean {
  return tingTiles(hand, melds, lackSuit, rules).length > 0;
}
