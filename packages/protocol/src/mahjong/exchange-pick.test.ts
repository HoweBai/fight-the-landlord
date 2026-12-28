import { describe, expect, it } from 'vitest';
import { ProtocolError, validateClientMessage, validateOutbound } from '../validate';
import { isValidMahjongExchangePick } from './index';
import { DEFAULT_CHENGDU_HZ_RULES } from './rules';
import type { MahjongPlayerView } from './types';
import type { Tile } from './tile';
import type { MahjongRulesConfig } from './rules';

const tile = (s: 0 | 1 | 2, r: number): Tile => ({ s, r });
const red = { s: 4, r: 1 } as unknown as Tile;
const wind = { s: 3, r: 1 } as unknown as Tile;
const fa = { s: 4, r: 2 } as unknown as Tile;
const white = { s: 4, r: 3 } as unknown as Tile;

function hzRules(exchangeable: boolean): MahjongRulesConfig {
  const base = DEFAULT_CHENGDU_HZ_RULES;
  const hz = base.hz!;
  return {
    ...base,
    hz: { ...hz, hongzhong: { ...hz.hongzhong, exchangeable } },
  };
}

function baseView(over: Record<string, unknown> = {}): MahjongPlayerView {
  return {
    roomCode: 'R1',
    gameType: 'mahjong',
    playerCount: 4,
    version: 1,
    state: 'lack',
    baseScore: 10,
    seat: 0,
    hand: [tile(0, 1), tile(0, 2)],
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
    windowId: 'lack',
    ...over,
  } as MahjongPlayerView;
}

function outbound(over: Record<string, unknown> = {}) {
  return validateOutbound({ type: 'game.state_update', version: 1, payload: baseView(over) });
}

function exchangeResult(myPick: unknown[]) {
  return { direction: 'clockwise' as const, myPick };
}

function actionBody(tiles: unknown) {
  return {
    reqId: 'r1',
    baseVersion: 1,
    timestamp: Date.now(),
    windowId: 'exchange',
    payload: { mahjong: { type: 'exchange', tiles } },
  };
}

describe('isValidMahjongExchangePick 纯形状函数矩阵', () => {
  const sameSuit = [tile(0, 1), tile(0, 2), tile(0, 3)];
  const mixedSuits = [tile(0, 1), tile(1, 2), tile(2, 3)];
  const redWithSameSuit = [tile(0, 1), tile(0, 2), red];
  const redWithMixedSuits = [tile(0, 1), tile(1, 2), red];
  const threeRed = [red, red, red];

  it('allowRedDragon=false：同花数牌通过；混合/红中/3红/非法牌拒绝', () => {
    expect(isValidMahjongExchangePick(sameSuit, false)).toBe(true);
    expect(isValidMahjongExchangePick(mixedSuits, false)).toBe(false);
    expect(isValidMahjongExchangePick([tile(0, 1), tile(0, 2), red], false)).toBe(false);
    expect(isValidMahjongExchangePick(threeRed, false)).toBe(false);
    for (const bad of [
      [tile(0, 1), tile(0, 2), wind],
      [tile(0, 1), tile(0, 2), fa],
      [tile(0, 1), tile(0, 2), white],
      [tile(0, 1), tile(0, 2), { s: 9, r: 1 }],
      [tile(0, 1), tile(0, 2), null],
      [tile(0, 1), tile(0, 2)],
      [tile(0, 1), tile(0, 2), tile(0, 3), tile(0, 4)],
      'nope',
      null,
    ]) {
      expect(isValidMahjongExchangePick(bad, false), JSON.stringify(bad)).toBe(false);
    }
  });

  it('allowRedDragon=true：同花/红中+同花/3红通过；混合/非法拒绝', () => {
    expect(isValidMahjongExchangePick(sameSuit, true)).toBe(true);
    expect(isValidMahjongExchangePick(redWithSameSuit, true)).toBe(true);
    expect(isValidMahjongExchangePick([red, red, tile(0, 5)], true)).toBe(true);
    expect(isValidMahjongExchangePick([tile(2, 9), red, red], true)).toBe(true);
    expect(isValidMahjongExchangePick(threeRed, true)).toBe(true);
    expect(isValidMahjongExchangePick(mixedSuits, true)).toBe(false);
    expect(isValidMahjongExchangePick(redWithMixedSuits, true)).toBe(false);
    for (const bad of [
      [tile(0, 1), tile(0, 2), wind],
      [tile(0, 1), tile(0, 2), fa],
      [tile(0, 1), tile(0, 2), white],
      [tile(0, 1), tile(0, 2), { s: 9, r: 1 }],
      [tile(0, 1), tile(0, 2)],
      [red, red, red, red],
      'nope',
    ]) {
      expect(isValidMahjongExchangePick(bad, true), JSON.stringify(bad)).toBe(false);
    }
  });
});

describe('协议动作 game.play exchange 形状', () => {
  it('通过：同花数牌/3红/红中+同花数牌/混合花色/红中+混合花色（不校验同花色）', () => {
    for (const tiles of [
      [tile(0, 1), tile(0, 2), tile(0, 3)],
      [red, red, red],
      [tile(0, 1), tile(0, 2), red],
      [tile(0, 1), tile(1, 2), tile(2, 3)],
      [tile(0, 1), tile(1, 2), red],
    ]) {
      expect(() => validateClientMessage('game.play', actionBody(tiles)), JSON.stringify(tiles)).not.toThrow();
    }
  });

  it('拒绝：风/发/白/非法结构/非 3 张/非数组', () => {
    for (const tiles of [
      [tile(0, 1), tile(0, 2), wind],
      [tile(0, 1), tile(0, 2), fa],
      [tile(0, 1), tile(0, 2), white],
      [tile(0, 1), tile(0, 2), { s: 9, r: 1 }],
      [tile(0, 1), tile(0, 2)],
      [tile(0, 1), tile(0, 2), tile(0, 3), tile(0, 4)],
      [],
      'nope',
    ]) {
      expect(() => validateClientMessage('game.play', actionBody(tiles)), JSON.stringify(tiles)).toThrow(
        ProtocolError,
      );
    }
  });
});

describe('出站 exchangeResult.myPick 按变体/规则校验', () => {
  const sameSuit = [tile(0, 1), tile(0, 2), tile(0, 3)];
  const mixed = [tile(0, 1), tile(1, 2), tile(2, 3)];
  const threeRed = [red, red, red];
  const redPlusSuit = [tile(0, 1), tile(0, 2), red];
  const windSameSuit = [wind, wind, wind];

  function expectReject(over: Record<string, unknown>, pattern?: RegExp) {
    const fn = () => outbound(over);
    expect(fn, JSON.stringify(over)).toThrow(ProtocolError);
    if (pattern) expect(fn, JSON.stringify(over)).toThrow(pattern);
  }

  it('正例：普通/tdh/sx 同花数牌；hz exchangeable=true 允许红中/混红', () => {
    for (const variant of [undefined, 'xzdd', 'xlch', 'tdh', 'sx']) {
      const over: Record<string, unknown> = {
        variant,
        exchangeResult: exchangeResult(sameSuit),
      };
      expect(() => outbound(over), String(variant)).not.toThrow();
    }
    for (const variant of ['xzdd_hz', 'xlch_hz']) {
      for (const pick of [sameSuit, threeRed, redPlusSuit]) {
        expect(
          () =>
            outbound({
              variant,
              mahjongRules: hzRules(true),
              exchangeResult: exchangeResult(pick),
            }),
          `${variant} ${JSON.stringify(pick)}`,
        ).not.toThrow();
      }
    }
    // hz exchangeable=false 仍是同花数牌合法
    expect(() =>
      outbound({
        variant: 'xzdd_hz',
        mahjongRules: hzRules(false),
        exchangeResult: exchangeResult(sameSuit),
      }),
    ).not.toThrow();
  });

  it('负例：普通/tdh/sx 拒绝混合/红中/风牌，即使伪造 hz exchangeable=true', () => {
    for (const variant of [undefined, 'xzdd', 'xlch', 'tdh', 'sx']) {
      expectReject({ variant, exchangeResult: exchangeResult(mixed) }, /exchangeResult\.myPick/);
      expectReject({ variant, exchangeResult: exchangeResult(threeRed) }, /exchangeResult\.myPick/);
      expectReject({ variant, exchangeResult: exchangeResult(windSameSuit) }, /exchangeResult\.myPick/);
      expectReject(
        {
          variant,
          mahjongRules: hzRules(true),
          exchangeResult: exchangeResult(threeRed),
        },
        /exchangeResult\.myPick/,
      );
    }
  });

  it('负例：hz exchangeable=false 拒绝红中；true 拒绝混合/非法；错配 preset 拒绝红中', () => {
    expectReject(
      { variant: 'xzdd_hz', mahjongRules: hzRules(false), exchangeResult: exchangeResult(threeRed) },
      /exchangeResult\.myPick/,
    );
    expectReject(
      { variant: 'xzdd_hz', mahjongRules: hzRules(false), exchangeResult: exchangeResult(redPlusSuit) },
      /exchangeResult\.myPick/,
    );
    expectReject(
      { variant: 'xzdd_hz', mahjongRules: hzRules(false), exchangeResult: exchangeResult(mixed) },
      /exchangeResult\.myPick/,
    );
    expectReject(
      { variant: 'xzdd_hz', mahjongRules: hzRules(true), exchangeResult: exchangeResult(mixed) },
      /exchangeResult\.myPick/,
    );
    expectReject(
      {
        variant: 'xzdd_hz',
        mahjongRules: hzRules(true),
        exchangeResult: exchangeResult([tile(0, 1), tile(1, 2), red]),
      },
      /exchangeResult\.myPick/,
    );
    expectReject(
      {
        variant: 'xzdd_hz',
        mahjongRules: hzRules(true),
        exchangeResult: exchangeResult([tile(0, 1), tile(0, 2), wind]),
      },
      /exchangeResult\.myPick/,
    );
    // hz 变体但 preset 非 chengdu_hz（错配）不允许红中（双门控）
    const wrongPreset = { ...hzRules(true), preset: 'chengdu' } as unknown as MahjongRulesConfig;
    expectReject(
      {
        variant: 'xzdd_hz',
        mahjongRules: wrongPreset,
        exchangeResult: exchangeResult(threeRed),
      },
      /exchangeResult\.myPick/,
    );
    expect(() =>
      outbound({
        variant: 'xzdd_hz',
        mahjongRules: wrongPreset,
        exchangeResult: exchangeResult(sameSuit),
      }),
    ).not.toThrow();
  });

  it('负例：缺字段/坏 mahjongRules 按 false 不抛非 ProtocolError；长度/阶段错误保持旧契约', () => {
    // 既有视图校验要求 mahjongRules 为对象；null/字符串走原 ProtocolError（非 TypeError）。
    for (const mahjongRules of [null, 'nope']) {
      expect(() =>
        outbound({
          variant: 'xzdd_hz',
          mahjongRules,
          exchangeResult: exchangeResult(sameSuit),
        }),
        JSON.stringify(mahjongRules),
      ).toThrow(ProtocolError);
    }
    for (const mahjongRules of [
      {},
      { hz: null },
      { preset: 'chengdu_hz', hz: {} },
      { preset: 'chengdu_hz', hz: { hongzhong: null } },
      { preset: 'chengdu_hz', hz: { hongzhong: { exchangeable: 'true' } } },
    ]) {
      expect(() =>
        outbound({
          variant: 'xzdd_hz',
          mahjongRules,
          exchangeResult: exchangeResult(sameSuit),
        }),
        JSON.stringify(mahjongRules),
      ).not.toThrow();
      expectReject(
        { variant: 'xzdd_hz', mahjongRules, exchangeResult: exchangeResult(threeRed) },
        /exchangeResult\.myPick/,
      );
    }
    expectReject(
      { exchangeResult: { direction: 'clockwise', myPick: [tile(0, 1), tile(0, 2)] } },
      /exchangeResult\.myPick/,
    );
    expectReject({ exchangeResult: { direction: 'clockwise', myPick: 'nope' } }, /exchangeResult\.myPick/);
    // 非 lack 阶段误带 exchangeResult ⇒ 拒绝
    expect(() =>
      outbound({
        state: 'play',
        exchangeResult: exchangeResult(sameSuit),
      }),
    ).toThrow(ProtocolError);
  });
});
