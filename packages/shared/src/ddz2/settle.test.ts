import { describe, expect, it } from 'vitest';
import type { Card } from '@fight-the-landlord/protocol';
import { GameState } from '../ddz/types';
import { createDdz2Session, dealDdz2Cards } from './game';
import { settleDdz2Game } from './settle';
import type { Ddz2Session } from './types';

const c = (r: number): Card => ({ r, s: 0 });

function finished(over: {
  winner: 'landlord' | 'farmer';
  letCount?: number;
  bidMultiplier?: number;
  bombCount?: number;
  landlordPlays?: number;
  farmerPlays?: number;
  baseScore?: number;
}): Ddz2Session {
  const base = dealDdz2Cards(createDdz2Session('R1', ['u0', 'u1'], () => 0, over.baseScore ?? 15), () => 0);
  const players = base.players.map((p, seat) => {
    if (seat === 0) {
      return { ...p, isLandlord: true, hand: over.winner === 'landlord' ? [] : [c(9)] };
    }
    const letCount = over.letCount ?? 0;
    const hand = over.winner === 'farmer' ? Array.from({ length: letCount }, (_, i) => c(3 + i)) : [c(8)];
    return { ...p, isLandlord: false, hand };
  });
  return {
    ...base,
    state: GameState.Ended,
    baseScore: over.baseScore ?? 15,
    players,
    bidPhase: {
      ...base.bidPhase,
      landlordCandidate: 0,
      letCount: over.letCount ?? 0,
      bidMultiplier: over.bidMultiplier ?? 1,
    },
    playPhase: {
      bombCount: over.bombCount ?? 0,
      landlordPlays: over.landlordPlays ?? 1,
      farmerPlays: over.farmerPlays ?? 1,
      consecutivePasses: 0,
    },
  };
}

describe('ddz2 settlement', () => {
  it('未结束/底分非法/无地主抛错', () => {
    const base = dealDdz2Cards(createDdz2Session('R1', ['u0', 'u1'], () => 0, 15), () => 0);
    expect(() => settleDdz2Game(base)).toThrow(/Game not finished/);
    expect(() => settleDdz2Game(finished({ winner: 'landlord', baseScore: 0 }))).toThrow(/Invalid baseScore/);
    const noLandlord = finished({ winner: 'farmer' });
    noLandlord.players = noLandlord.players.map((p) => ({
      ...p,
      isLandlord: false,
      hand: [],
    }));
    expect(() => settleDdz2Game(noLandlord)).toThrow(/No landlord in session/);
  });

  it('地主胜：1v1 零和、倍数相乘、无春天', () => {
    const r = settleDdz2Game(
      finished({ winner: 'landlord', bidMultiplier: 2, bombCount: 1, farmerPlays: 1, baseScore: 15 }),
    );
    expect(r.winner).toBe('landlord');
    expect(r.multiplier).toBe(4);
    expect(r.landlordScoreChange).toBe(60);
    expect(r.farmerScoreChange).toBe(-60);
    expect(r.landlordScoreChange + r.farmerScoreChange).toBe(0);
    expect(r.farmerSeats).toEqual([1]);
    expect(r.spring).toBe('none');
  });

  it('春天：地主胜且农民一手未出 ⇒ ×2', () => {
    const r = settleDdz2Game(
      finished({ winner: 'landlord', bidMultiplier: 1, bombCount: 0, farmerPlays: 0, baseScore: 15 }),
    );
    expect(r.spring).toBe('spring');
    expect(r.multiplier).toBe(2);
    expect(r.landlordScoreChange).toBe(30);
    expect(r.farmerScoreChange).toBe(-30);
  });

  it('农民胜（提前胜）：1v1 分差相反数；反春：地主恰出一手 ⇒ ×2', () => {
    const r = settleDdz2Game(
      finished({ winner: 'farmer', letCount: 1, bidMultiplier: 1, bombCount: 0, landlordPlays: 1, baseScore: 15 }),
    );
    expect(r.winner).toBe('farmer');
    expect(r.spring).toBe('anti-spring');
    expect(r.multiplier).toBe(2);
    expect(r.landlordScoreChange).toBe(-30);
    expect(r.farmerScoreChange).toBe(30);
    expect(r.landlordScoreChange + r.farmerScoreChange).toBe(0);
    expect(r.farmerSeats).toHaveLength(1);
  });
});
