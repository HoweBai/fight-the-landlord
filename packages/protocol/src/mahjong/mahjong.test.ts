import { describe, expect, it } from 'vitest';
import { GAME_META } from '../game';
import { resolveGameType } from '../views';
import { validateClientMessage, validateOutbound, ProtocolError } from '../validate';
import { decodeMahjongHand, encodeMahjongHand, type MahjongSuit, type Tile } from './tile';
import { DEFAULT_CHENGDU_RULES, DEFAULT_SBR_RULES, parseMahjongRules } from './rules';
import type { MahjongPlayerView, MahjongSettlementResult } from './types';
import type { MahjongRulesConfig } from './rules';

const tile = (s: 0 | 1 | 2, r: number): Tile => ({ s, r });

function baseView(): MahjongPlayerView {
  return {
    roomCode: 'R1',
    gameType: 'mahjong',
    playerCount: 4,
    version: 1,
    state: 'play',
    baseScore: 10,
    seat: 0,
    hand: [tile(0, 1), tile(0, 1)],
    cardCounts: [2, 13, 13, 13],
    trustees: [false, false, false, false],
    currentPlayer: 0,
    recentActions: [],
    turnDeadlineAt: Date.now() + 5000,
    activeSeats: [0],
    tingSeats: [],
    dealerSeat: 0,
    wallCount: 40,
    lackSuits: [null, null, null, null],
    melds: [[], [], [], []],
    discards: [[], [], [], []],
    isOut: [false, false, false, false],
    huInfos: [],
    claimsForMe: [],
    mahjongRules: {} as MahjongRulesConfig,
    revealedHands: [],
    windowId: 'turn:1',
  };
}

function baseSettlement(): MahjongSettlementResult {
  return {
    roomCode: 'R1',
    gameType: 'mahjong',
    playerCount: 4,
    baseScore: 10,
    winnerSeats: [0],
    scoreChanges: [
      { seat: 0, delta: 10 },
      { seat: 1, delta: -10 },
      { seat: 2, delta: 0 },
      { seat: 3, delta: 0 },
    ],
    fanDetails: [],
    events: [],
    burn: [],
    rakeTotal: 0,
    chajiao: [],
    liuju: false,
    huazhuSeats: [],
    endReason: 'threeWinners',
    writtenOff: [],
  };
}

describe('mahjong protocol', () => {
  it('tile codec roundtrip and 27-char count string', () => {
    const tiles = [tile(0, 1), tile(0, 1), tile(1, 9), tile(2, 3)];
    expect(encodeMahjongHand(tiles)).toBe('200000000000000001001000000');
    expect(decodeMahjongHand(encodeMahjongHand(tiles), 4)).toEqual(tiles);
    expect(() => decodeMahjongHand('0'.repeat(26))).toThrow(/27/);
    expect(() => decodeMahjongHand(`${'0'.repeat(26)}5`)).toThrow(/0\.\.4/);
    expect(() => decodeMahjongHand(encodeMahjongHand(tiles), 13)).toThrow(/sum/);
  });

  it('GAME_META.mahjong supports 2 and 4 players', () => {
    expect(GAME_META.mahjong.supportedPlayerCounts).toEqual([2, 4]);
    expect(GAME_META.mahjong.defaultPlayerCount).toBe(4);
  });

  it('resolveGameType recognizes mahjong', () => {
    expect(resolveGameType(baseView())).toBe('mahjong');
  });

  it('game.play accepts exactly one of cards|mahjong, with optional windowId', () => {
    const body = {
      reqId: 'r1',
      baseVersion: 1,
      timestamp: Date.now(),
      windowId: 'claim:3',
      payload: { mahjong: { type: 'exchange', tiles: [tile(0, 1), tile(0, 2), tile(0, 3)] } },
    };
    expect(validateClientMessage('game.play', body).meta.windowId).toBe('claim:3');
    expect(() => validateClientMessage('game.play', { ...body, payload: {} })).toThrow(ProtocolError);
    expect(() =>
      validateClientMessage('game.play', {
        ...body,
        payload: { cards: [{ r: 3, s: 0 }], mahjong: { type: 'selfDrawHu' } },
      }),
    ).toThrow(ProtocolError);
    // S6：协议层不再校验同花色（由引擎 validateExchangePick 权威校验）。
    expect(() =>
      validateClientMessage('game.play', {
        ...body,
        payload: { mahjong: { type: 'exchange', tiles: [tile(0, 1), tile(1, 2), tile(0, 3)] } },
      }),
    ).not.toThrow();
    // 形状非法（风牌/非 3 张）仍协议层拒绝。
    expect(() =>
      validateClientMessage('game.play', {
        ...body,
        payload: { mahjong: { type: 'exchange', tiles: [{ s: 3, r: 1 }, tile(0, 2), tile(0, 3)] } },
      }),
    ).toThrow(ProtocolError);
    expect(() =>
      validateClientMessage('game.play', {
        ...body,
        payload: { mahjong: { type: 'exchange', tiles: [tile(0, 1), tile(0, 2)] } },
      }),
    ).toThrow(ProtocolError);
  });

  it('outbound mahjong view passes leak guard', () => {
    expect(() =>
      validateOutbound({ type: 'game.state_update', version: 1, payload: baseView() }),
    ).not.toThrow();
  });

  it('outbound mahjong view rejects wall/rngSeed leaks', () => {
    expect(() =>
      validateOutbound({
        type: 'game.state_update',
        version: 1,
        payload: { ...baseView(), wall: [] },
      }),
    ).toThrow(/wall/);
    expect(() =>
      validateOutbound({
        type: 'game.state_update',
        version: 1,
        payload: { ...baseView(), rngSeed: 'x' },
      }),
    ).toThrow(/rngSeed/);
  });

  it('mustDiscardSuit：可选、值域 0|1|2|null、语义=lackSuits[seat] 且在手牌', () => {
    const ok = {
      ...baseView(),
      lackSuits: [0, null, null, null] as Array<MahjongSuit | null>,
      mustDiscardSuit: 0 as MahjongSuit,
    };
    expect(() =>
      validateOutbound({ type: 'game.state_update', version: 1, payload: ok }),
    ).not.toThrow();
    expect(() =>
      validateOutbound({
        type: 'game.state_update',
        version: 1,
        payload: { ...baseView(), mustDiscardSuit: null },
      }),
    ).not.toThrow();
    for (const bad of [3, -1, '0'] as unknown[]) {
      expect(() =>
        validateOutbound({ type: 'game.state_update', version: 1, payload: { ...ok, mustDiscardSuit: bad } }),
      ).toThrow(ProtocolError);
    }
    // 与 lackSuits[seat] 不一致
    expect(() =>
      validateOutbound({
        type: 'game.state_update',
        version: 1,
        payload: { ...ok, lackSuits: [1, null, null, null] },
      }),
    ).toThrow(ProtocolError);
    // 手牌不含该花色
    expect(() =>
      validateOutbound({
        type: 'game.state_update',
        version: 1,
        payload: { ...baseView(), lackSuits: [1, null, null, null], mustDiscardSuit: 1 },
      }),
    ).toThrow(ProtocolError);
  });

  it('mahjong settlement must be zero-sum', () => {
    const ok = baseSettlement();
    expect(() =>
      validateOutbound({ type: 'game.settlement', version: 1, payload: ok }),
    ).not.toThrow();
    const bad = baseSettlement();
    bad.scoreChanges[0]!.delta = 11;
    expect(() =>
      validateOutbound({ type: 'game.settlement', version: 1, payload: bad }),
    ).toThrow(/zero-sum/);
  });

  it('exchangeResult：可选、三值方向、3 张同花色牌面；拒绝 random 与非法形状', () => {
    const ok = {
      ...baseView(),
      state: 'lack' as const,
      exchangeResult: {
        direction: 'clockwise' as const,
        myPick: [tile(0, 1), tile(0, 2), tile(0, 3)],
      },
    };
    expect(() =>
      validateOutbound({ type: 'game.state_update', version: 1, payload: ok }),
    ).not.toThrow();
    // 缺省字段通过
    expect(() =>
      validateOutbound({ type: 'game.state_update', version: 1, payload: baseView() }),
    ).not.toThrow();
    for (const direction of ['clockwise', 'counterclockwise', 'opposite'] as const) {
      expect(() =>
        validateOutbound({
          type: 'game.state_update',
          version: 1,
          payload: { ...ok, exchangeResult: { ...ok.exchangeResult, direction } },
        }),
      ).not.toThrow();
    }
    const badCases: unknown[] = [
      { direction: 'random', myPick: [tile(0, 1), tile(0, 2), tile(0, 3)] },
      { direction: 'nope', myPick: [tile(0, 1), tile(0, 2), tile(0, 3)] },
      { myPick: [tile(0, 1), tile(0, 2), tile(0, 3)] },
      { direction: 'opposite', myPick: [tile(0, 1), tile(0, 2)] },
      { direction: 'opposite', myPick: [tile(0, 1), tile(1, 2), tile(0, 3)] },
      { direction: 'opposite', myPick: [tile(0, 1), tile(0, 2), { s: 9, r: 1 }] },
      null,
    ];
    for (const exchangeResult of badCases) {
      expect(
        () =>
          validateOutbound({
            type: 'game.state_update',
            version: 1,
            payload: { ...ok, exchangeResult },
          }),
        JSON.stringify(exchangeResult),
      ).toThrow(ProtocolError);
    }
    // 非 lack 阶段误带 exchangeResult ⇒ 拒绝
    expect(() =>
      validateOutbound({
        type: 'game.state_update',
        version: 1,
        payload: { ...ok, state: 'play' },
      }),
    ).toThrow(ProtocolError);
  });

  it('rules preset: chengdu 6/32×, sbr 3/8×, overrides and unknown key', () => {
    expect(parseMahjongRules(undefined)).toMatchObject({
      preset: 'chengdu',
      fanCap: 6,
      exchangeThreeEnabled: true,
      huazhuMode: 'payEach',
    });
    expect(parseMahjongRules({ preset: 'sbr' })).toMatchObject({
      preset: 'sbr',
      fanCap: DEFAULT_SBR_RULES.fanCap,
      exchangeThreeEnabled: false,
      huazhuMode: 'burn48',
      gangTransfer: 'none',
    });
    expect(parseMahjongRules({ preset: 'chengdu', fanCap: 4 }).fanCap).toBe(4);
    expect(parseMahjongRules({ preset: 'chengdu', fanTable: { qingYiSe: 5 } }).fanTable.qingYiSe).toBe(5);
    expect(() => parseMahjongRules({ nope: 1 })).toThrow(/unknown key/);
    expect(() => parseMahjongRules({ fanCap: 99 })).toThrow(/fanCap/);
    expect(DEFAULT_CHENGDU_RULES.preset).toBe('chengdu');
  });
});
