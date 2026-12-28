import { describe, expect, it } from 'vitest';
import type { Tile } from '@fight-the-landlord/protocol';
import { lackRecommendationOf } from '../src/game/mahjong-lack-recommend';

const t = (s: 0 | 1 | 2, r: number): Tile => ({ s, r });
const RED: Tile = { s: 4, r: 1 };

describe('lackRecommendationOf（红中变体定缺推荐）', () => {
  it('普通手牌：返回唯一最小且 >0 的花色；并列/最小 0/不足 10 张返回 null', () => {
    const uniqueMin = [
      t(0, 1), t(0, 2), t(0, 3),
      t(1, 1), t(1, 2), t(1, 3), t(1, 4), t(1, 5),
      t(2, 1), t(2, 2), t(2, 3), t(2, 4), t(2, 5),
    ];
    expect(lackRecommendationOf(uniqueMin)).toBe(0);

    const tie = [
      t(0, 1), t(0, 2), t(0, 3), t(0, 4),
      t(1, 1), t(1, 2), t(1, 3), t(1, 4),
      t(2, 1), t(2, 2), t(2, 3), t(2, 4), t(2, 5),
    ];
    expect(lackRecommendationOf(tie)).toBeNull();

    const zeroSuit = [
      t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6),
      t(1, 1), t(1, 2), t(1, 3), t(1, 4), t(1, 5), t(1, 6), t(1, 7),
    ];
    expect(lackRecommendationOf(zeroSuit)).toBeNull();

    expect(lackRecommendationOf([t(0, 1), t(1, 1), t(1, 2), t(2, 1), t(2, 2), t(2, 3), t(2, 4), t(2, 5), t(2, 6)])).toBeNull();
  });

  it('红中不计入任何花色：3 红中 + 10 数牌与去红中后推荐一致', () => {
    const numeric = [
      t(0, 1), t(0, 2), t(0, 3), t(0, 4),
      t(1, 1), t(1, 2), t(1, 3), t(1, 4),
      t(2, 1), t(2, 2),
    ]; // 10 张数牌；万4 筒4 条2 ⇒ 推荐条(2)
    const withReds = [
      { ...RED }, { ...RED }, { ...RED },
      ...numeric.map((x) => ({ ...x })),
    ];
    expect(withReds).toHaveLength(13);
    expect(lackRecommendationOf(withReds)).toBe(2);
    expect(lackRecommendationOf(numeric)).toBe(2);
  });

  it('红中不影响最小计数与并列；全红中不抛错', () => {
    const allTieWithRed = [
      { ...RED },
      t(0, 1), t(0, 2), t(0, 3), t(0, 4),
      t(1, 1), t(1, 2), t(1, 3), t(1, 4),
      t(2, 1), t(2, 2), t(2, 3), t(2, 4),
    ];
    expect(lackRecommendationOf(allTieWithRed)).toBeNull();
    expect(lackRecommendationOf(Array.from({ length: 13 }, () => ({ ...RED })))).toBeNull();
  });
});
