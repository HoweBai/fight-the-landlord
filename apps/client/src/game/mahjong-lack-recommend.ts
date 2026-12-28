/** 定缺推荐（展示性）：只按万/筒/条三门统计；红中 `s=4` 不参与任何花色。 */
import type { MahjongSuit, Tile } from '@fight-the-landlord/protocol';

export function lackRecommendationOf(hand: readonly Tile[]): MahjongSuit | null {
  if (hand.length < 10) return null;
  const counts = [0, 0, 0];
  for (const t of hand) {
    if (t.s === 0 || t.s === 1 || t.s === 2) counts[t.s] += 1;
  }
  let minIdx: MahjongSuit = 0;
  let minCount = counts[0]!;
  let hasUniqueMin = true;
  for (let i = 1; i < 3; i += 1) {
    if (counts[i]! < minCount) {
      minCount = counts[i]!;
      minIdx = i as MahjongSuit;
      hasUniqueMin = true;
    } else if (counts[i] === minCount) {
      hasUniqueMin = false;
    }
  }
  if (!hasUniqueMin) return null;
  if (minCount === 0) return null;
  return minIdx;
}
