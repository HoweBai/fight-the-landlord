import { describe, expect, it } from 'vitest';
import {
  exchangeResultIsolationViolations,
  type ExchangeResultViewLike,
} from '../src/lib/assert';

const t = (s: number, r: number) => ({ s, r });

function picksBySeat(): Map<number, Array<{ s: number; r: number }>> {
  return new Map([
    [0, [t(0, 1), t(0, 2), t(0, 3)]],
    [1, [t(1, 1), t(1, 2), t(1, 3)]],
    [2, [t(2, 1), t(2, 2), t(2, 3)]],
    [3, [t(0, 4), t(0, 5), t(0, 6)]],
  ]);
}

function goodViews(): ExchangeResultViewLike[] {
  const picks = picksBySeat();
  return [0, 1, 2, 3].map((seat) => ({
    seat,
    state: 'lack',
    exchangeResult: { direction: 'clockwise', myPick: picks.get(seat) },
  }));
}

describe('exchangeResultIsolationViolations（v21 防泄漏纯函数）', () => {
  it('正样本：4 座 lack 视图各带本人 myPick、方向一致 ⇒ 空数组', () => {
    expect(
      exchangeResultIsolationViolations({ views: goodViews(), submittedPicks: picksBySeat() }),
    ).toEqual([]);
  });

  it('负样本：缺字段 / 非 lack / direction=random / 方向不一致', () => {
    const missing = goodViews();
    delete missing[1]!.exchangeResult;
    expect(
      exchangeResultIsolationViolations({ views: missing, submittedPicks: picksBySeat() }).join('|'),
    ).toContain('缺 exchangeResult');

    const wrongState = goodViews();
    wrongState[2]!.state = 'play';
    expect(
      exchangeResultIsolationViolations({ views: wrongState, submittedPicks: picksBySeat() }).join('|'),
    ).toContain('≠ lack');

    const random = goodViews();
    random[0]!.exchangeResult = { direction: 'random', myPick: picksBySeat().get(0) };
    expect(
      exchangeResultIsolationViolations({ views: random, submittedPicks: picksBySeat() }).join('|'),
    ).toContain('非三值枚举');

    const mismatch = goodViews();
    mismatch[3]!.exchangeResult = {
      direction: 'opposite',
      myPick: picksBySeat().get(3),
    };
    expect(
      exchangeResultIsolationViolations({ views: mismatch, submittedPicks: picksBySeat() }).join('|'),
    ).toContain('不一致');
  });

  it('负样本：myPick 与提交不一致 / 非 3 张 / 非同一花色 / 非法牌面', () => {
    const wrongPick = goodViews();
    wrongPick[0]!.exchangeResult = { direction: 'clockwise', myPick: [t(0, 1), t(0, 2), t(0, 9)] };
    expect(
      exchangeResultIsolationViolations({ views: wrongPick, submittedPicks: picksBySeat() }).join('|'),
    ).toContain('与提交牌不一致');

    const shortPick = goodViews();
    shortPick[1]!.exchangeResult = { direction: 'clockwise', myPick: [t(1, 1), t(1, 2)] };
    expect(
      exchangeResultIsolationViolations({ views: shortPick, submittedPicks: picksBySeat() }).join('|'),
    ).toContain('不是 3 张');

    const mixedSuit = goodViews();
    mixedSuit[2]!.exchangeResult = {
      direction: 'clockwise',
      myPick: [t(2, 1), t(1, 2), t(2, 3)],
    };
    expect(
      exchangeResultIsolationViolations({ views: mixedSuit, submittedPicks: picksBySeat() }).join('|'),
    ).toContain('非同一花色');

    const badTile = goodViews();
    badTile[0]!.exchangeResult = {
      direction: 'clockwise',
      myPick: [t(0, 1), { s: 9, r: 1 }, t(0, 3)],
    };
    expect(
      exchangeResultIsolationViolations({ views: badTile, submittedPicks: picksBySeat() }).join('|'),
    ).toContain('非法牌面');
  });

  it('负样本：泄漏 exchangePick / picks / 座位重复 / 视图数量不足', () => {
    const leakInternal = goodViews();
    leakInternal[0] = { ...leakInternal[0]!, exchangePick: [] };
    expect(
      exchangeResultIsolationViolations({ views: leakInternal, submittedPicks: picksBySeat() }).join('|'),
    ).toContain('泄漏 exchangePick');

    const leakPicks = goodViews();
    leakPicks[1] = { ...leakPicks[1]!, picks: [] };
    expect(
      exchangeResultIsolationViolations({ views: leakPicks, submittedPicks: picksBySeat() }).join('|'),
    ).toContain('泄漏 picks');

    const dup = goodViews();
    dup[3] = { ...dup[3]!, seat: 2 };
    expect(
      exchangeResultIsolationViolations({ views: dup, submittedPicks: picksBySeat() }).join('|'),
    ).toContain('座位重复');

    const fewer = goodViews().slice(0, 3);
    expect(
      exchangeResultIsolationViolations({ views: fewer, submittedPicks: picksBySeat() }).join('|'),
    ).toContain('应为 4');
  });
});
