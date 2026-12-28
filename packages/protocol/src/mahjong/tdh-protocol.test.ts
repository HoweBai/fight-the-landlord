import { describe, expect, it } from 'vitest';
import { ProtocolError, validateClientMessage, validateOutbound } from '../validate';
import { isMahjongVariant, MAHJONG_VARIANTS } from './variant';
import { parseMahjongVariant } from './types';

const wire = (payload: unknown) => ({
  reqId: 'r-tdh',
  baseVersion: 0,
  timestamp: Date.now(),
  payload,
});

describe('tdh 变体协议校验', () => {
  it('MAHJONG_VARIANTS 四值；parse 缺省/tdh/非法', () => {
    expect(MAHJONG_VARIANTS).toEqual(['xzdd', 'xlch', 'xzdd_hz', 'xlch_hz', 'tdh', 'sx', 'ermj']);
    expect(isMahjongVariant('tdh')).toBe(true);
    expect(parseMahjongVariant('tdh', 'v')).toBe('tdh');
    expect(parseMahjongVariant(undefined, 'v')).toBe('xzdd');
    expect(() => parseMahjongVariant('bogus', 'v')).toThrow(ProtocolError);
  });

  it('game.play claim chi：2 张同花色合法；缺/错数量/字牌/异花色/非 chi 带 tiles 拒', () => {
    const ok = (tiles: unknown) =>
      validateClientMessage(
        'game.play',
        wire({ windowId: 'claim:1', mahjong: { type: 'claim', claim: 'chi', tiles } }),
      );
    expect(() =>
      ok([
        { s: 0, r: 1 },
        { s: 0, r: 2 },
      ]),
    ).not.toThrow();
    for (const bad of [
      undefined,
      [{ s: 0, r: 1 }],
      [{ s: 0, r: 1 }, { s: 0, r: 2 }, { s: 0, r: 3 }],
      [{ s: 0, r: 1 }, { s: 1, r: 2 }],
      [{ s: 3, r: 1 }, { s: 3, r: 2 }],
    ]) {
      expect(() => ok(bad), JSON.stringify(bad)).toThrow(ProtocolError);
    }
    expect(() =>
      validateClientMessage(
        'game.play',
        wire({ mahjong: { type: 'claim', claim: 'pass', tiles: [{ s: 0, r: 1 }, { s: 0, r: 2 }] } }),
      ),
    ).toThrow(ProtocolError);
  });

  it('endReason=win 通过 settlement / game.finished 校验；非法值仍拒', () => {
    const settlement = {
      roomCode: 'R',
      gameType: 'mahjong',
      playerCount: 4,
      baseScore: 10,
      variant: 'tdh',
      winnerSeats: [0],
      scoreChanges: [
        { seat: 0, delta: 30 },
        { seat: 1, delta: -10 },
        { seat: 2, delta: -10 },
        { seat: 3, delta: -10 },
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
      revealedHands: [{ seat: 0, tiles: [{ s: 3, r: 1 }], huTile: { s: 3, r: 1 } }],
    };
    expect(() =>
      validateOutbound({ type: 'game.settlement', version: 1, payload: settlement }),
    ).not.toThrow();
    expect(() =>
      validateOutbound({
        type: 'game.finished',
        version: 1,
        payload: {
          gameType: 'mahjong',
          winnerSeats: [0],
          endReason: 'win',
          huazhuSeats: [],
          variant: 'tdh',
        },
      }),
    ).not.toThrow();
    expect(() =>
      validateOutbound({
        type: 'game.finished',
        version: 1,
        payload: { gameType: 'mahjong', winnerSeats: [0], endReason: 'nope', huazhuSeats: [] },
      }),
    ).toThrow(ProtocolError);
  });

  it('旧变体视图仍拒绝字牌（按 variant 收紧）', () => {
    const view = (variant: string) => ({
      roomCode: 'R',
      gameType: 'mahjong',
      playerCount: 4,
      variant,
      version: 1,
      state: 'play',
      baseScore: 10,
      seat: 0,
      hand: [{ s: 3, r: 1 }],
      cardCounts: [1, 13, 13, 13],
      trustees: [false, false, false, false],
      currentPlayer: 0,
      recentActions: [],
      turnDeadlineAt: Date.now() + 5000,
      activeSeats: [0],
      tingSeats: [],
      dealerSeat: 0,
      wallCount: 80,
      lackSuits: [null, null, null, null],
      melds: [[], [], [], []],
      discards: [[], [], [], []],
      isOut: [false, false, false, false],
      huInfos: [],
      claimsForMe: [],
      mahjongRules: {},
      revealedHands: [],
      windowId: 'turn:1',
    });
    expect(() =>
      validateOutbound({ type: 'game.state_update', version: 1, payload: view('tdh') }),
    ).not.toThrow();
    expect(() =>
      validateOutbound({ type: 'game.state_update', version: 1, payload: view('xzdd') }),
    ).toThrow(ProtocolError);
  });
});
