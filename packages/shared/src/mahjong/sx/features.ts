/** 山西麻将牌型特征（34 牌；清一色/字一色/碰碰胡/七对/豪华七对/一条龙/龙套龙）。 */
import { countTiles, type MahjongMeldView, type Tile } from '@fight-the-landlord/protocol';
import type { TdhDecomposition } from '../tdh/hu';

export interface SxHandFeatures {
  sevenPairs: boolean;
  thirteenOrphans: boolean;
  allPungs: boolean;
  haoHuaQiDui: boolean;
  fullFlush: boolean;
  allHonors: boolean;
  yiTiaoLong: boolean;
  qingLong: boolean;
}

export function deriveSxFeatures(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  decomp: TdhDecomposition,
): SxHandFeatures {
  const tiles = [...hand, ...melds.flatMap((m) => m.tiles)];
  const counts = countTiles(tiles, 34);
  const suitedSuits = new Set<number>();
  let hasHonors = false;
  for (const t of tiles) {
    if (t.s <= 2) suitedSuits.add(t.s);
    else hasHonors = true;
  }
  const fullFlush = suitedSuits.size === 1 && !hasHonors;
  const allHonors = tiles.every((t) => t.s >= 3);
  const sevenPairs = decomp.sevenPairs;
  const thirteenOrphans = decomp.thirteenOrphans;
  const standard = !sevenPairs && !thirteenOrphans;
  const allPungs =
    standard &&
    melds.every((m) => m.kind !== 'chi') &&
    decomp.sets.every((s) => s.kind === 'triplet');
  const haoHuaQiDui = sevenPairs && counts.some((n) => n === 4);
  let yiTiaoLong = false;
  if (standard) {
    const seqStarts = new Set(
      decomp.sets.filter((s) => s.kind === 'sequence').map((s) => s.start),
    );
    for (let suit = 0; suit < 3; suit += 1) {
      const base = suit * 9;
      if (seqStarts.has(base) && seqStarts.has(base + 3) && seqStarts.has(base + 6)) {
        yiTiaoLong = true;
        break;
      }
    }
  }
  const qingLong = fullFlush && yiTiaoLong;
  return {
    sevenPairs,
    thirteenOrphans,
    allPungs,
    haoHuaQiDui,
    fullFlush,
    allHonors,
    yiTiaoLong,
    qingLong,
  };
}
