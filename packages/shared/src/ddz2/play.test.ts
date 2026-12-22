import { describe, expect, it } from 'vitest';
import type { Card } from '@fight-the-landlord/protocol';
import { DEFAULT_DDZ_HAND_RULES, HandType } from '@fight-the-landlord/protocol';
import { GameState } from '../ddz/types';
import { createDdz2Session, dealDdz2Cards } from './game';
import {
  assertDdz2PlayInvariants,
  checkDdz2WinCondition,
  handleDdz2Pass,
  handleDdz2PlayCards,
  handleDdz2PlayTimeout,
} from './play';
import { decideDdz2AutoAction } from './autoplay';
import { projectDdz2RecentActions } from './recent';
import type { Ddz2Session } from './types';

const c = (r: number, s = 0): Card => ({ r, s });

function playing(hands: [Card[], Card[]], opts: {
  landlordSeat?: number;
  letCount?: number;
  lastPlayedHand?: Ddz2Session['lastPlayedHand'];
  lastPlayerIdx?: number;
  currentPlayer?: number;
  landlordPlays?: number;
  farmerPlays?: number;
  bombCount?: number;
} = {}): Ddz2Session {
  const base = dealDdz2Cards(createDdz2Session('R1', ['u0', 'u1'], () => 0, 15), () => 0);
  const landlordSeat = opts.landlordSeat ?? 0;
  const players = base.players.map((p, i) => ({
    ...p,
    isLandlord: i === landlordSeat,
    hand: hands[i]!,
  }));
  return {
    ...base,
    state: GameState.Playing,
    players,
    currentPlayer: opts.currentPlayer ?? landlordSeat,
    lastPlayedHand: opts.lastPlayedHand ?? null,
    lastPlayerIdx: opts.lastPlayerIdx ?? -1,
    bidPhase: {
      ...base.bidPhase,
      landlordCandidate: landlordSeat,
      letCount: opts.letCount ?? 0,
      grabCount: opts.letCount ?? 0,
      bidMultiplier: 1 + (opts.letCount ?? 0),
    },
    playPhase: {
      bombCount: opts.bombCount ?? 0,
      landlordPlays: opts.landlordPlays ?? 0,
      farmerPlays: opts.farmerPlays ?? 1,
      consecutivePasses: 0,
    },
  };
}

describe('ddz2 play', () => {
  it('地主出牌：摘牌/轮转/记录/计数', () => {
    const s = playing([[c(3), c(4), c(5)], [c(6), c(7)]]);
    const next = handleDdz2PlayCards(s, 'u0', [c(3)]);
    expect(next.players[0]!.hand.map((x) => x.r)).toEqual([4, 5]);
    expect(next.currentPlayer).toBe(1);
    expect(next.lastPlayerIdx).toBe(0);
    expect(next.lastPlayedHand).toMatchObject({ type: 1, keyRank: 3, length: 0 });
    expect(next.playPhase.landlordPlays).toBe(1);
    expect(next.actionLog).toHaveLength(1);
    expect(s.players[0]!.hand).toHaveLength(3);
  });

  it('跟牌压过；对手过牌即结束一墩、最后出牌者领出', () => {
    let s = playing([[c(3), c(4)], [c(5), c(6)]]);
    s = handleDdz2PlayCards(s, 'u0', [c(3)]);
    s = handleDdz2PlayCards(s, 'u1', [c(5)]);
    expect(s.currentPlayer).toBe(0);
    s = handleDdz2Pass(s, 'u0');
    expect(s.lastPlayedHand).toBeNull();
    expect(s.currentPlayer).toBe(1);
    expect(s.playPhase.consecutivePasses).toBe(0);
    expect(s.actionLog).toHaveLength(3);
    expect(projectDdz2RecentActions(s)).toEqual([
      { seat: 1, cards: [c(5)] },
      { seat: 0, cards: null },
    ]);
  });

  it('首出不可过牌；压不过/非法牌型/牌不在手/非回合均拒绝', () => {
    const s = playing([[c(3), c(4)], [c(3), c(5), c(6)]]);
    expect(() => handleDdz2Pass(s, 'u0')).toThrow(/Cannot pass on the opening lead/);
    let s2 = handleDdz2PlayCards(s, 'u0', [c(4)]);
    expect(() => handleDdz2PlayCards(s2, 'u1', [c(3)])).toThrow(/cannot beat/);
    expect(() => handleDdz2PlayCards(s2, 'u1', [c(5), c(6)])).toThrow(/不支持的牌型/);
    expect(() => handleDdz2PlayCards(s2, 'u1', [c(9)])).toThrow(/not in hand/);
    expect(() => handleDdz2PlayCards(s2, 'u0', [c(3)])).toThrow(/Not your turn/);
    const ended = { ...s2, state: GameState.Ended };
    expect(() => handleDdz2PlayCards(ended, 'u1', [c(5)])).toThrow(/not in playing state/);
  });

  it('炸弹/王炸计入 bombCount；农民出牌计入 farmerPlays', () => {
    const s = playing([[c(3), c(4)], [c(7), c(7), c(7), c(7), c(8)]], {
      landlordSeat: 0,
      landlordPlays: 0,
      farmerPlays: 0,
    });
    let next = handleDdz2PlayCards(s, 'u0', [c(3)]);
    next = handleDdz2PlayCards(next, 'u1', [c(7), c(7), c(7), c(7)]);
    expect(next.playPhase.bombCount).toBe(1);
    expect(next.playPhase.farmerPlays).toBe(1);
    expect(next.playPhase.landlordPlays).toBe(1);
  });

  it('胜负：地主手牌为空；农民剩余 ≤ 让牌数立即胜（let=0 需出完）', () => {
    const s = playing([[c(3)], [c(4), c(5)]], { letCount: 0 });
    const won = handleDdz2PlayCards(s, 'u0', [c(3)]);
    expect(checkDdz2WinCondition(won)).toBe('landlord');

    const early = playing([[c(3), c(4)], [c(5), c(6), c(7)]], { letCount: 2, currentPlayer: 1, lastPlayerIdx: 0, lastPlayedHand: { cards: [c(3)], type: 1, keyRank: 3, length: 0 } });
    const after = handleDdz2PlayCards(early, 'u1', [c(5)]);
    expect(after.players[1]!.hand).toHaveLength(2);
    expect(checkDdz2WinCondition(after)).toBe('farmer');

    const noEarly = playing([[c(3), c(4)], [c(5), c(6), c(7)]], { letCount: 0, currentPlayer: 1, lastPlayerIdx: 0, lastPlayedHand: { cards: [c(3)], type: 1, keyRank: 3, length: 0 } });
    const after2 = handleDdz2PlayCards(noEarly, 'u1', [c(5)]);
    expect(checkDdz2WinCondition(after2)).toBeNull();
  });

  it('不变式防御', () => {
    const s = playing([[c(3)], [c(4)]]);
    expect(() => assertDdz2PlayInvariants({ ...s, currentPlayer: 2 })).toThrow(/invariant violated/);
    expect(() =>
      assertDdz2PlayInvariants({ ...s, lastPlayedHand: { cards: [c(3)], type: 1, keyRank: 3, length: 0 }, lastPlayerIdx: 0, currentPlayer: 0 }),
    ).toThrow(/invariant violated/);
  });

  it('超时/托管自动动作：首出最小单张、跟牌最小可压/无则过', () => {
    const lead = playing([[c(4), c(9)], [c(5), c(6)]]);
    expect(decideDdz2AutoAction(lead, 0)).toEqual({ kind: 'play', cards: [c(4)] });

    const follow = playing([[c(9)], [c(5), c(6)]], {
      currentPlayer: 1,
      lastPlayerIdx: 0,
      lastPlayedHand: { cards: [c(3)], type: 1, keyRank: 3, length: 0 },
    });
    expect(decideDdz2AutoAction(follow, 1)).toEqual({ kind: 'play', cards: [c(5)] });
    const next = handleDdz2PlayTimeout(follow, 'u1');
    expect(next.players[1]!.hand.map((x) => x.r)).toEqual([6]);

    const cannot = playing([[c(9)], [c(5)]], {
      currentPlayer: 1,
      lastPlayerIdx: 0,
      lastPlayedHand: { cards: [c(8)], type: 1, keyRank: 8, length: 0 },
    });
    expect(decideDdz2AutoAction(cannot, 1)).toEqual({ kind: 'pass' });
    const timed = handleDdz2PlayTimeout(cannot, 'u1');
    expect(timed.lastPlayedHand).toBeNull();
    expect(timed.currentPlayer).toBe(0);
  });

  it('叫抢阶段自动动作=不抢', () => {
    const s = dealDdz2Cards(createDdz2Session('R1', ['u0', 'u1'], () => 0), () => 0);
    expect(decideDdz2AutoAction(s, 0)).toEqual({ kind: 'bid', grab: false });
  });
});

describe('ddz2 自定义牌型规则', () => {
  it('handleDdz2PlayCards 读取 session.ddzHandRules：禁用三带一拒绝', () => {
    const s = {
      ...playing([[c(3), c(3), c(3), c(4)], [c(5), c(6)]]),
      ddzHandRules: { ...DEFAULT_DDZ_HAND_RULES, trioWithSingleEnabled: false },
    };
    expect(() =>
      handleDdz2PlayCards(s, 'u0', [c(3), c(3), c(3), c(4)]),
    ).toThrow(/不支持的牌型/);
    const ok = handleDdz2PlayCards(
      playing([[c(3), c(3), c(3), c(4)], [c(5), c(6)]]),
      'u0',
      [c(3), c(3), c(3), c(4)],
    );
    expect(ok.lastPlayedHand?.type).toBe(HandType.TrioWithSingle);
  });

  it('autoAction / timeout 读取 session.ddzHandRules：4 张顺子目标按规则可跟', () => {
    const last = {
      cards: [c(3), c(4), c(5), c(6)],
      type: HandType.Straight,
      keyRank: 3,
      length: 4,
    };
    const make = (rules?: typeof DEFAULT_DDZ_HAND_RULES) => ({
      ...playing(
        [[c(3), c(4), c(5), c(6)], [c(4), c(5), c(6), c(7)]],
        { currentPlayer: 1, lastPlayerIdx: 0, lastPlayedHand: last },
      ),
      ...(rules ? { ddzHandRules: rules } : {}),
    });
    const rules = { ...DEFAULT_DDZ_HAND_RULES, straightMinLength: 4 };
    expect(decideDdz2AutoAction(make(rules), 1)).toEqual({
      kind: 'play',
      cards: [c(4), c(5), c(6), c(7)],
    });
    expect(decideDdz2AutoAction(make(), 1)).toEqual({ kind: 'pass' });
    const timed = handleDdz2PlayTimeout(make(rules), 'u1');
    expect(timed.lastPlayedHand?.cards).toEqual([c(4), c(5), c(6), c(7)]);
  });
});
