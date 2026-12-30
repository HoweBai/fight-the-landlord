import { describe, expect, it } from 'vitest';
import { pickHumanAction } from '../src/lib/ddz-driver';

const baseView = (over: Record<string, unknown> = {}) =>
  ({
    roomCode: 'R',
    version: 1,
    state: 'playing',
    seat: 0,
    hand: [{ r: 7, s: 0 }, { r: 9, s: 0 }],
    cardCounts: [2, 2],
    bottomCards: null,
    landlordSeat: 0,
    currentPlayer: 0,
    recentActions: [],
    turnDeadlineAt: 0,
    bidPhase: { currentBidder: 0, bidMultiplier: 1, landlordCandidate: -1, grabActions: 0, redealCount: 0 },
    playPhase: { bombCount: 0 },
    ...over,
  }) as never;

describe('ddz-driver pickHumanAction（2 人局新墩领出）', () => {
  it('自己上一手仍在窗口（2 人对手过牌后）⇒ 必须领出最小单张，不得 pass', () => {
    const action = pickHumanAction(
      baseView({
        recentActions: [
          { seat: 0, cards: [{ r: 14, s: 0 }] },
          { seat: 1, cards: null },
        ],
      }),
      0,
    );
    expect(action).toEqual({ kind: 'play', cards: [{ r: 7, s: 0 }], why: expect.any(String) });
  });

  it('对手出单张且可压 ⇒ 最小可压单张；压不过 ⇒ pass', () => {
    expect(
      pickHumanAction(baseView({ recentActions: [{ seat: 1, cards: [{ r: 5, s: 0 }] }] }), 0),
    ).toEqual({ kind: 'play', cards: [{ r: 7, s: 0 }], why: expect.any(String) });
    expect(
      pickHumanAction(baseView({ recentActions: [{ seat: 1, cards: [{ r: 14, s: 0 }] }] }), 0),
    ).toMatchObject({ kind: 'pass' });
  });

  it('空窗口 ⇒ 首出最小单张', () => {
    expect(pickHumanAction(baseView(), 0)).toEqual({
      kind: 'play',
      cards: [{ r: 7, s: 0 }],
      why: expect.any(String),
    });
  });
});
