import { describe, expect, it } from 'vitest';
import { validateOutbound, validateClientMessage, ProtocolError } from '../validate';
import type { Tile } from './tile';
import type { MahjongRulesConfig } from './rules';
import type { MahjongPlayerView, MahjongSettlementResult } from './types';

const tile = (s: 0 | 1 | 2, r: number): Tile => ({ s, r });

function twoPlayerView(): MahjongPlayerView {
  return {
    roomCode: 'R2',
    gameType: 'mahjong',
    playerCount: 2,
    variant: 'tdh',
    version: 1,
    state: 'play',
    baseScore: 10,
    seat: 0,
    hand: [tile(0, 1), tile(0, 2)],
    cardCounts: [2, 13],
    trustees: [false, false],
    currentPlayer: 0,
    recentActions: [],
    turnDeadlineAt: Date.now() + 5000,
    activeSeats: [0],
    tingSeats: [],
    dealerSeat: 1,
    wallCount: 100,
    lackSuits: [null, null],
    melds: [[], []],
    discards: [[], []],
    isOut: [false, false],
    huInfos: [],
    claimsForMe: [],
    mahjongRules: {} as MahjongRulesConfig,
    revealedHands: [],
    windowId: 'turn:1',
  } as unknown as MahjongPlayerView;
}

function twoPlayerSettlement(): MahjongSettlementResult {
  return {
    roomCode: 'R2',
    gameType: 'mahjong',
    playerCount: 2,
    variant: 'tdh',
    baseScore: 10,
    winnerSeats: [0],
    scoreChanges: [
      { seat: 0, delta: 10 },
      { seat: 1, delta: -10 },
    ],
    fanDetails: [],
    events: [],
    burn: [],
    rakeTotal: 0,
    chajiao: [],
    liuju: false,
    huazhuSeats: [],
    endReason: 'win',
    writtenOff: [],
  } as unknown as MahjongSettlementResult;
}

describe('mahjong protocol two-player', () => {
  it('accepts a 2-player tdh view and settlement', () => {
    expect(() =>
      validateOutbound({ type: 'game.state_update', version: 1, payload: twoPlayerView() }),
    ).not.toThrow();
    expect(() =>
      validateOutbound({
        type: 'game.settlement',
        version: 1,
        payload: twoPlayerSettlement(),
      }),
    ).not.toThrow();
  });

  it('rejects 2-player view for non-tdh variants', () => {
    const view = { ...twoPlayerView(), variant: 'xzdd' };
    expect(() =>
      validateOutbound({ type: 'game.state_update', version: 1, payload: view }),
    ).toThrow(ProtocolError);
  });

  it('rejects invalid playerCount and wrong array lengths', () => {
    expect(() =>
      validateOutbound({
        type: 'game.state_update',
        version: 1,
        payload: { ...twoPlayerView(), playerCount: 3 },
      }),
    ).toThrow(/playerCount must be 2 or 4/);
    expect(() =>
      validateOutbound({
        type: 'game.state_update',
        version: 1,
        payload: { ...twoPlayerView(), cardCounts: [2, 13, 13, 13] },
      }),
    ).toThrow(/cardCounts must have length 2/);
    expect(() =>
      validateOutbound({
        type: 'game.state_update',
        version: 1,
        payload: { ...twoPlayerView(), seat: 2 },
      }),
    ).toThrow(ProtocolError);
  });

  it('rejects 2-player settlement with 4 scoreChanges or non-tdh variant', () => {
    expect(() =>
      validateOutbound({
        type: 'game.settlement',
        version: 1,
        payload: { ...twoPlayerSettlement(), scoreChanges: twoPlayerSettlement().scoreChanges.concat([{ seat: 0, delta: 0 }, { seat: 1, delta: 0 }]) },
      }),
    ).toThrow(/scoreChanges must have length 2/);
    expect(() =>
      validateOutbound({
        type: 'game.settlement',
        version: 1,
        payload: { ...twoPlayerSettlement(), variant: 'xlch' },
      }),
    ).toThrow(ProtocolError);
  });

  it('tdh flowers 花牌可出现在客户端 discard 动作载荷（引擎裁决）', () => {
    const body = {
      reqId: 'r1',
      baseVersion: 1,
      timestamp: Date.now(),
      payload: { mahjong: { type: 'discard', tile: { s: 5, r: 1 } } },
    };
    expect(() => validateClientMessage('game.play', body)).not.toThrow();
  });
});
