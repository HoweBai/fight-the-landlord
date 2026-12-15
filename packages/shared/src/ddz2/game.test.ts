import { describe, expect, it } from 'vitest';
import { compareCards } from '../ddz/game';
import { createDdz2Session, dealDdz2Cards } from './game';

const keyOf = (c: { r: number; s: number }) => `${c.r}-${c.s}`;

describe('ddz2 game deal', () => {
  it('createDdz2Session 建立 2 人会话，起始座位随机', () => {
    const s0 = createDdz2Session('R1', ['u0', 'u1'], () => 0, 15);
    expect(s0.gameType).toBe('doudizhu');
    expect(s0.playerCount).toBe(2);
    expect(s0.players.map((p) => p.id)).toEqual(['u0', 'u1']);
    expect(s0.bidPhase.currentBidder).toBe(0);
    expect(s0.bidPhase.bidMultiplier).toBe(1);
    expect(s0.bidPhase.letCount).toBe(0);
    expect(s0.baseScore).toBe(15);
    const s1 = createDdz2Session('R1', ['u0', 'u1'], () => 0.9);
    expect(s1.bidPhase.currentBidder).toBe(1);
  });

  it('必须恰 2 名玩家', () => {
    expect(() => createDdz2Session('R1', ['u0'])).toThrow(/2/);
    expect(() => createDdz2Session('R1', ['u0', 'u1', 'u2'])).toThrow(/2/);
  });

  it('发牌：21/21 + 3 地主牌 + 9 废牌 = 54 张不重不漏，且手牌已排序', () => {
    const dealt = dealDdz2Cards(createDdz2Session('R1', ['u0', 'u1'], () => 0), () => 0);
    expect(dealt.state).toBe('bidding');
    expect(dealt.players[0]!.hand).toHaveLength(21);
    expect(dealt.players[1]!.hand).toHaveLength(21);
    expect(dealt.landlordCards).toHaveLength(3);
    expect(dealt.deadCards).toHaveLength(9);

    const all = [
      ...dealt.players[0]!.hand,
      ...dealt.players[1]!.hand,
      ...dealt.landlordCards,
      ...dealt.deadCards,
    ].map(keyOf);
    expect(all).toHaveLength(54);
    expect(new Set(all).size).toBe(54);

    for (const p of dealt.players) {
      expect(p.hand).toEqual([...p.hand].sort(compareCards));
    }
    expect(dealt.initialHands).toHaveLength(2);
    expect(dealt.initialHands![0]).toEqual(dealt.players[0]!.hand);
    expect(dealt.initialHands![1]).toEqual(dealt.players[1]!.hand);
    expect(dealt.initialHands![0]).not.toBe(dealt.players[0]!.hand);
  });

  it('随机源可注入：相同 random 产生相同发牌', () => {
    const a = dealDdz2Cards(createDdz2Session('R1', ['u0', 'u1'], () => 0), () => 0.25);
    const b = dealDdz2Cards(createDdz2Session('R1', ['u0', 'u1'], () => 0), () => 0.25);
    expect(a.players[0]!.hand).toEqual(b.players[0]!.hand);
    expect(a.landlordCards).toEqual(b.landlordCards);
    expect(a.deadCards).toEqual(b.deadCards);
  });
});
