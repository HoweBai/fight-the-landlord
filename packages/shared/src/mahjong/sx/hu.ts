/** 山西麻将胡牌分解：复用推倒胡 34 牌分解，按 jiangMode 过滤将牌。 */
import type { MahjongMeldView, SxRulesConfig, Tile } from '@fight-the-landlord/protocol';
import { tdhHuDecompositions, type TdhDecomposition } from '../tdh/hu';

export type SxDecomposition = TdhDecomposition;

function pairAllowed(type: number, rules: SxRulesConfig): boolean {
  if (rules.jiangMode === 'any') return true;
  // 必须是数牌 2/5/8（type 0..26；字牌 27..33 一律不得作将）
  return type >= 0 && type < 27 && [1, 4, 7].includes(type % 9);
}

export function sxHuDecompositions(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  rules: SxRulesConfig,
): SxDecomposition[] {
  const all = tdhHuDecompositions(hand, melds);
  if (rules.jiangMode === 'any') return all;
  return all.filter(
    (d) => d.sevenPairs || d.thirteenOrphans || pairAllowed(d.pair, rules),
  );
}

export function canSxHu(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  rules: SxRulesConfig,
): boolean {
  return sxHuDecompositions(hand, melds, rules).length > 0;
}
