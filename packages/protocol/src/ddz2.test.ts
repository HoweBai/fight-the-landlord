import { describe, expect, it } from 'vitest';
import type { Card } from './views';
import { validateClientMessage, validateOutbound } from './validate';

const card = (r: number, s = 0): Card => ({ r, s });

function view(over: Record<string, unknown> = {}) {
  return {
    type: 'game.state_update',
    version: 1,
    payload: {
      roomCode: 'ROOM1',
      gameType: 'doudizhu',
      playerCount: 2,
      version: 1,
      state: 'bidding',
      baseScore: 15,
      seat: 0,
      hand: [card(3), card(4)],
      cardCounts: [2, 2],
      trustees: [false, false],
      currentPlayer: 0,
      recentActions: [],
      turnDeadlineAt: 123456,
      bottomCards: null,
      deadCards: null,
      landlordSeat: null,
      bidPhase: {
        currentBidder: 0,
        bidMultiplier: 1,
        landlordCandidate: -1,
        grabCount: 0,
        letCount: 0,
        redealCount: 0,
        kind: 'rob',
        decisions: [],
      },
      playPhase: { bombCount: 0 },
      ...over,
    },
  };
}

function mutate(mut: (p: Record<string, unknown>) => void) {
  const msg = view();
  mut(msg.payload as Record<string, unknown>);
  return msg;
}

describe('Ddz2PlayerView 协议校验', () => {
  it('合法 2 人视图通过', () => {
    expect(() => validateOutbound(view())).not.toThrow();
  });

  it('ended 后可公开 3 张地主牌 + 9 张废牌', () => {
    const msg = mutate((p) => {
      p.state = 'ended';
      p.bottomCards = [card(3), card(4), card(5)];
      p.deadCards = Array.from({ length: 9 }, (_, i) => card(6 + i));
      p.landlordSeat = 0;
      p.winner = 'landlord';
    });
    expect(() => validateOutbound(msg)).not.toThrow();
  });

  it('必填 gameType/playerCount，3 人视图走旧校验', () => {
    expect(() => validateOutbound(mutate((p) => delete p.gameType))).toThrow(/gameType|3-tuple|playerCount/);
    expect(() => validateOutbound(mutate((p) => { p.playerCount = 3; }))).toThrow(/playerCount|3-tuple/);
  });

  it('拒绝 3 元组/越界座位/错误状态', () => {
    expect(() => validateOutbound(mutate((p) => { p.cardCounts = [2, 2, 2]; }))).toThrow(/2-tuple/);
    expect(() => validateOutbound(mutate((p) => { p.seat = 2; }))).toThrow(/0\.\.1/);
    expect(() => validateOutbound(mutate((p) => { p.state = 'bogus'; }))).toThrow(/state/);
  });

  it('叫抢期 bottomCards/deadCards 必须为 null', () => {
    expect(() => validateOutbound(mutate((p) => { p.bottomCards = [card(3), card(4), card(5)]; }))).toThrow(/bottomCards/);
    expect(() => validateOutbound(mutate((p) => { p.deadCards = Array.from({ length: 9 }, (_, i) => card(6 + i)); }))).toThrow(/deadCards/);
  });

  it('playing 公开 3 张底牌；缺底牌或 deadCards 非 null 拒绝', () => {
    expect(() =>
      validateOutbound(mutate((p) => {
        p.state = 'playing';
        p.bottomCards = [card(3), card(4), card(5)];
        p.landlordSeat = 0;
      })),
    ).not.toThrow();
    expect(() => validateOutbound(mutate((p) => { p.state = 'playing'; p.landlordSeat = 0; }))).toThrow(/bottomCards/);
    expect(() =>
      validateOutbound(mutate((p) => {
        p.state = 'playing';
        p.bottomCards = [card(3), card(4), card(5)];
        p.landlordSeat = 0;
      })),
    ).not.toThrow();
    expect(() =>
      validateOutbound(mutate((p) => {
        p.state = 'playing';
        p.bottomCards = [card(3), card(4), card(5)];
      })),
    ).toThrow(/landlordSeat/);
    expect(() =>
      validateOutbound(mutate((p) => {
        p.state = 'playing';
        p.bottomCards = [card(3)];
        p.landlordSeat = 0;
      })),
    ).toThrow(/bottomCards/);
    expect(() =>
      validateOutbound(mutate((p) => {
        p.state = 'playing';
        p.bottomCards = [card(3), card(4), card(5)];
        p.landlordSeat = 0;
        p.deadCards = Array.from({ length: 9 }, (_, i) => card(6 + i));
      })),
    ).toThrow(/deadCards/);
  });

  it('ended 后张数必须 3/9 且 landlordSeat 必须已确定', () => {
    expect(() => validateOutbound(mutate((p) => { p.state = 'ended'; p.bottomCards = [card(3)]; }))).toThrow(/bottomCards/);
    expect(() => validateOutbound(mutate((p) => {
      p.state = 'ended';
      p.bottomCards = [card(3), card(4), card(5)];
      p.deadCards = [card(3)];
      p.landlordSeat = 0;
    }))).toThrow(/deadCards/);
    expect(() => validateOutbound(mutate((p) => {
      p.state = 'ended';
      p.bottomCards = [card(3), card(4), card(5)];
      p.deadCards = Array.from({ length: 9 }, (_, i) => card(6 + i));
    }))).toThrow(/landlordSeat/);
    expect(() =>
      validateOutbound(mutate((p) => {
        p.state = 'ended';
        p.bottomCards = [card(3), card(4), card(5)];
        p.deadCards = Array.from({ length: 9 }, (_, i) => card(6 + i));
        p.landlordSeat = 0;
        p.winner = 'landlord';
      })),
    ).not.toThrow();
  });

  it('bidPhase 范围与 kind/decisions 上限', () => {
    expect(() => validateOutbound(mutate((p) => {
      (p.bidPhase as Record<string, unknown>).kind = 'call';
    }))).toThrow(/kind/);
    expect(() => validateOutbound(mutate((p) => {
      (p.bidPhase as Record<string, unknown>).grabCount = 6;
    }))).toThrow(/grabCount/);
    expect(() => validateOutbound(mutate((p) => {
      (p.bidPhase as Record<string, unknown>).decisions = Array.from({ length: 7 }, () => ({ seat: 0, kind: 'rob', grab: true }));
    }))).toThrow(/at most 6/);
    expect(() => validateOutbound(mutate((p) => {
      (p.bidPhase as Record<string, unknown>).decisions = [{ seat: 2, kind: 'rob', grab: true }];
    }))).toThrow(/0\.\.1/);
  });

  it('landlordCards 禁止出站', () => {
    expect(() => validateOutbound(mutate((p) => { p.landlordCards = [card(3), card(4), card(5)]; }))).toThrow(/landlordCards|forbidden|leak/i);
  });

  it('room.join 接受可选 playerCount（2..4），非法值拒', () => {
    const body = (payload: Record<string, unknown>) => ({
      reqId: 'r1',
      baseVersion: 0,
      timestamp: 1,
      payload,
    });
    expect(() => validateClientMessage('room.join', body({ roomCode: 'ROOM1', gameType: 'doudizhu', playerCount: 2 }))).not.toThrow();
    expect(() => validateClientMessage('room.join', body({ roomCode: 'ROOM1' }))).not.toThrow();
    expect(() => validateClientMessage('room.join', body({ roomCode: 'ROOM1', playerCount: 5 }))).toThrow(/playerCount/);
    expect(() => validateClientMessage('room.join', body({ roomCode: 'ROOM1', playerCount: '2' }))).toThrow(/playerCount/);
  });

  it('Ddz 结算：拒绝空/重复/越界/落在 landlordSeat 的 farmerSeats 与不守恒', () => {
    const settle = (payload: Record<string, unknown>) => ({
      type: 'game.settlement',
      version: 1,
      payload: {
        roomCode: 'ROOM1',
        baseScore: 15,
        winner: 'landlord',
        landlordSeat: 0,
        farmerSeats: [1],
        multiplier: 1,
        spring: 'none',
        landlordScoreChange: 15,
        farmerScoreChange: -15,
        ...payload,
      },
    });
    const two = (payload: Record<string, unknown>) => settle({ playerCount: 2, ...payload });
    expect(() => validateOutbound(settle({ farmerSeats: [1, 2], landlordScoreChange: 30, farmerScoreChange: -15 }))).not.toThrow();
    expect(() => validateOutbound(settle({ farmerSeats: [1] }))).toThrow(/farmerSeats must have length 2/);
    expect(() => validateOutbound(two({}))).not.toThrow();
    expect(() => validateOutbound(two({ farmerSeats: [1, 2] }))).toThrow(/length 1/);
    expect(() => validateOutbound(two({ landlordSeat: 2, farmerSeats: [0], landlordScoreChange: 15, farmerScoreChange: -15 }))).toThrow(/0\.\.1/);
    expect(() => validateOutbound(two({ farmerSeats: [0] }))).toThrow(/landlordSeat/);
    expect(() => validateOutbound(two({ landlordSeat: 1, farmerSeats: [0], landlordScoreChange: 15, farmerScoreChange: -15 }))).not.toThrow();
    expect(() => validateOutbound(two({ landlordScoreChange: 30, farmerScoreChange: -15 }))).toThrow(/opposite/);
    expect(() => validateOutbound(settle({ farmerSeats: [] }))).toThrow(/farmerSeats/);
    expect(() => validateOutbound(settle({ farmerSeats: [0, 1] }))).toThrow(/landlordSeat/);
    expect(() => validateOutbound(settle({ farmerSeats: [1, 1], landlordSeat: 2 }))).toThrow(/duplicates/);
    expect(() => validateOutbound(settle({ farmerSeats: [1, 3], farmerScoreChange: -7.5, landlordScoreChange: 15 }))).toThrow(/0\.\.2/);
    expect(() => validateOutbound(settle({ farmerSeats: [1, 2], farmerScoreChange: -15, landlordScoreChange: 15 }))).toThrow(/conserved/);
  });
});
