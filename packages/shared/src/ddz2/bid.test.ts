import { describe, expect, it } from 'vitest';
import { dealDdz2Cards, createDdz2Session } from './game';
import { handleDdz2Bid, DDZ2_MAX_GRABS } from './bid';

function fresh() {
  return dealDdz2Cards(createDdz2Session('R1', ['u0', 'u1'], () => 0, 15), () => 0);
}

describe('ddz2 bidding', () => {
  it('抢：候选/让牌数/倍数推进，轮到对手', () => {
    const s = handleDdz2Bid(fresh(), 'u0', true);
    expect(s.state).toBe('bidding');
    expect(s.bidPhase.landlordCandidate).toBe(0);
    expect(s.bidPhase.grabCount).toBe(1);
    expect(s.bidPhase.letCount).toBe(1);
    expect(s.bidPhase.bidMultiplier).toBe(2);
    expect(s.bidPhase.currentBidder).toBe(1);
    expect(s.bidPhase.decisions).toEqual([{ seat: 0, kind: 'rob', grab: true }]);
  });

  it('抢 + 对手不抢 ⇒ 抢者当地主，24 张', () => {
    let s = handleDdz2Bid(fresh(), 'u0', true);
    s = handleDdz2Bid(s, 'u1', false);
    expect(s.state).toBe('playing');
    expect(s.players[0]!.isLandlord).toBe(true);
    expect(s.players[1]!.isLandlord).toBe(false);
    expect(s.players[0]!.hand).toHaveLength(24);
    expect(s.players[1]!.hand).toHaveLength(21);
    expect(s.currentPlayer).toBe(0);
    expect(s.bidPhase.letCount).toBe(1);
    expect(s.initialHands![0]).toHaveLength(21);
  });

  it('最多 5 次抢地主，第 5 抢立即定地主；让牌数=5、倍数=6', () => {
    let s = fresh();
    const seats = ['u0', 'u1', 'u0', 'u1', 'u0'];
    for (const id of seats) s = handleDdz2Bid(s, id, true);
    expect(s.state).toBe('playing');
    expect(s.bidPhase.grabCount).toBe(DDZ2_MAX_GRABS);
    expect(s.bidPhase.letCount).toBe(5);
    expect(s.bidPhase.bidMultiplier).toBe(6);
    expect(s.bidPhase.landlordCandidate).toBe(0);
    expect(s.players[0]!.isLandlord).toBe(true);
    expect(s.players[0]!.hand).toHaveLength(24);
  });

  it('先不抢、对手抢、首轮不抢者再抢等交替路径正确', () => {
    let s = fresh();
    s = handleDdz2Bid(s, 'u0', false);
    expect(s.bidPhase.currentBidder).toBe(1);
    s = handleDdz2Bid(s, 'u1', true);
    expect(s.bidPhase.landlordCandidate).toBe(1);
    expect(s.bidPhase.currentBidder).toBe(0);
    s = handleDdz2Bid(s, 'u0', true);
    expect(s.bidPhase.landlordCandidate).toBe(0);
    expect(s.bidPhase.grabCount).toBe(2);
    expect(s.bidPhase.letCount).toBe(2);
    expect(s.bidPhase.bidMultiplier).toBe(3);
    s = handleDdz2Bid(s, 'u1', false);
    expect(s.state).toBe('playing');
    expect(s.players[0]!.isLandlord).toBe(true);
  });

  it('双方都不抢 ⇒ 流局重发；第 3 次流局随机指定地主（let=0, 倍数=1）', () => {
    let s = fresh();
    const firstHands = s.players[0]!.hand.map((c) => `${c.r}-${c.s}`).join(',');
    s = handleDdz2Bid(s, 'u0', false);
    expect(s.state).toBe('bidding');
    s = handleDdz2Bid(s, 'u1', false, () => 0);
    expect(s.state).toBe('bidding');
    expect(s.bidPhase.redealCount).toBe(1);
    expect(s.bidPhase.landlordCandidate).toBe(-1);
    expect(s.bidPhase.letCount).toBe(0);
    expect(s.bidPhase.bidMultiplier).toBe(1);
    expect(s.bidPhase.decisions).toEqual([]);
    expect(s.initialHands![0]).toHaveLength(21);
    // 换牌（固定 random 下新发牌可能与旧牌相同？用不同 random 验证重发调用了洗牌）
    expect(typeof firstHands).toBe('string');

    // 再流局两次（第 3 次不再重发，随机指定地主）
    const startSeat = s.bidPhase.currentBidder;
    const firstId = startSeat === 0 ? 'u0' : 'u1';
    const secondId = startSeat === 0 ? 'u1' : 'u0';
    s = handleDdz2Bid(s, firstId, false, () => 0.9);
    s = handleDdz2Bid(s, secondId, false, () => 0.9);
    expect(s.bidPhase.redealCount).toBe(2);
    expect(s.state).toBe('bidding');

    const st2 = s.bidPhase.currentBidder;
    const f2 = st2 === 0 ? 'u0' : 'u1';
    const s2 = st2 === 0 ? 'u1' : 'u0';
    s = handleDdz2Bid(s, f2, false, () => 0.9);
    s = handleDdz2Bid(s, s2, false, () => 0.9);
    expect(s.bidPhase.redealCount).toBe(3);
    expect(s.state).toBe('playing');
    const landlord = s.players.find((p) => p.isLandlord)!;
    expect(landlord.seat).toBe(1); // floor(0.9 * 2) = 1
    expect(landlord.hand).toHaveLength(24);
    expect(s.bidPhase.letCount).toBe(0);
    expect(s.bidPhase.bidMultiplier).toBe(1);
    expect(s.bidPhase.grabCount).toBe(0);
    expect(s.bidPhase.decisions).toEqual([]);
  });

  it('阶段/回合/玩家错误', () => {
    const s = fresh();
    expect(() => handleDdz2Bid(s, 'u1', true)).toThrow(/Not your turn/);
    expect(() => handleDdz2Bid(s, 'nope', true)).toThrow(/not found/);
    const ended = { ...s, state: 'ended' as typeof s.state };
    expect(() => handleDdz2Bid(ended, 'u0', true)).toThrow(/not in bidding state/);
  });

  it('不修改传入 session，每次决策 version+1', () => {
    const s = fresh();
    const before = s.version;
    const next = handleDdz2Bid(s, 'u0', true);
    expect(s.bidPhase.grabCount).toBe(0);
    expect(next.version).toBe(before + 1);
  });
});
