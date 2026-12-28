import { describe, expect, it } from 'vitest';
import type { Card } from './views';
import { HandType, parseHand } from './rule';
import {
  DDZ_HAND_RULES_KEYS,
  DDZ_MAX_PAIR_STRAIGHT_LENGTH,
  DDZ_MAX_PLANE_LENGTH,
  DDZ_MAX_STRAIGHT_LENGTH,
  DDZ_PAIR_STRAIGHT_MIN_RANGE,
  DDZ_STRAIGHT_MIN_RANGE,
  DEFAULT_DDZ_HAND_RULES,
  isDdzHandRulesConfig,
  parseDdzHandRules,
  resolveDdzHandRules,
} from './ddz-hand-rules';
import { mergeDdzHandRoomRules, parseDdzHandRoomOverrides } from './room-rules';

const H = (...ranks: number[]): Card[] => ranks.map((r) => ({ r, s: 0 }));

describe('DdzHandRulesConfig 默认值与解析', () => {
  it('默认值等于标准规则，范围/上限常量固定', () => {
    expect(DEFAULT_DDZ_HAND_RULES).toEqual({
      trioWithSingleEnabled: true,
      trioWithPairEnabled: true,
      airplaneWithWingsEnabled: true,
      fourWithTwoEnabled: true,
      fourWithTwoPairKickerAllowed: true,
      fourWithTwoPairsEnabled: true,
      straightMinLength: 5,
      pairStraightMinLength: 3,
    });
    expect(DDZ_HAND_RULES_KEYS).toHaveLength(8);
    expect(DDZ_STRAIGHT_MIN_RANGE).toEqual({ min: 3, max: 12 });
    expect(DDZ_PAIR_STRAIGHT_MIN_RANGE).toEqual({ min: 2, max: 12 });
    expect(DDZ_MAX_STRAIGHT_LENGTH).toBe(12);
    expect(DDZ_MAX_PAIR_STRAIGHT_LENGTH).toBe(12);
    expect(DDZ_MAX_PLANE_LENGTH).toBe(12);
  });

  it('parseDdzHandRules：undefined 返回默认副本；缺键补默认；非法输入抛错', () => {
    const parsed = parseDdzHandRules(undefined);
    expect(parsed).toEqual(DEFAULT_DDZ_HAND_RULES);
    expect(parsed).not.toBe(DEFAULT_DDZ_HAND_RULES);
    parsed.straightMinLength = 6;
    expect(DEFAULT_DDZ_HAND_RULES.straightMinLength).toBe(5);

    expect(parseDdzHandRules({ trioWithSingleEnabled: false, straightMinLength: 4 })).toEqual({
      ...DEFAULT_DDZ_HAND_RULES,
      trioWithSingleEnabled: false,
      straightMinLength: 4,
    });

    for (const bad of [
      null,
      [],
      'x',
      { nope: true },
      { trioWithSingleEnabled: 1 },
      { straightMinLength: 2 },
      { straightMinLength: 13 },
      { straightMinLength: 4.5 },
      { straightMinLength: '4' },
      { pairStraightMinLength: 1 },
      { pairStraightMinLength: 13 },
      { pairStraightMinLength: 2.5 },
    ]) {
      expect(() => parseDdzHandRules(bad), JSON.stringify(bad)).toThrow();
    }
  });

  it('resolveDdzHandRules：部分对象补默认，非法/未知字段回落默认且不抛错', () => {
    expect(resolveDdzHandRules(undefined)).toEqual(DEFAULT_DDZ_HAND_RULES);
    expect(resolveDdzHandRules(null)).toEqual(DEFAULT_DDZ_HAND_RULES);
    expect(resolveDdzHandRules({ straightMinLength: 4 })).toEqual({
      ...DEFAULT_DDZ_HAND_RULES,
      straightMinLength: 4,
    });
    const resolved = resolveDdzHandRules({
      nope: true,
      straightMinLength: 1,
      trioWithSingleEnabled: 'no',
    } as never);
    expect(resolved).toEqual(DEFAULT_DDZ_HAND_RULES);
    expect('nope' in resolved).toBe(false);
  });

  it('isDdzHandRulesConfig 完整形状守卫', () => {
    expect(isDdzHandRulesConfig(DEFAULT_DDZ_HAND_RULES)).toBe(true);
    const { trioWithSingleEnabled: _omit, ...missing } = DEFAULT_DDZ_HAND_RULES;
    expect(isDdzHandRulesConfig(missing)).toBe(false);
    expect(isDdzHandRulesConfig({ ...DEFAULT_DDZ_HAND_RULES, nope: true })).toBe(false);
    expect(isDdzHandRulesConfig({ ...DEFAULT_DDZ_HAND_RULES, straightMinLength: 2 })).toBe(false);
    expect(isDdzHandRulesConfig({ ...DEFAULT_DDZ_HAND_RULES, quartet: 1 })).toBe(false);
    expect(isDdzHandRulesConfig({ ...DEFAULT_DDZ_HAND_RULES, pairStraightMinLength: '3' })).toBe(
      false,
    );
    expect(isDdzHandRulesConfig(null)).toBe(false);
  });
});

describe('DdzHandRoomRulesOverrides 稀疏覆盖与合并', () => {
  it('parseDdzHandRoomOverrides 只保留给出键，忽略显式 undefined', () => {
    expect(
      parseDdzHandRoomOverrides({
        trioWithSingleEnabled: false,
        straightMinLength: 4,
        pairStraightMinLength: undefined,
      }),
    ).toEqual({ trioWithSingleEnabled: false, straightMinLength: 4 });
    for (const bad of [
      null,
      [],
      'x',
      { nope: true },
      { straightMinLength: 2 },
      { pairStraightMinLength: 13 },
      { fourWithTwoEnabled: 'yes' },
    ]) {
      expect(() => parseDdzHandRoomOverrides(bad), JSON.stringify(bad)).toThrow();
    }
  });

  it('mergeDdzHandRoomRules：以 base 为基底逐字段覆盖并全量校验', () => {
    const base = { ...DEFAULT_DDZ_HAND_RULES, pairStraightMinLength: 4 };
    expect(mergeDdzHandRoomRules(base, { straightMinLength: 6 })).toEqual({
      ...DEFAULT_DDZ_HAND_RULES,
      pairStraightMinLength: 4,
      straightMinLength: 6,
    });
    expect(mergeDdzHandRoomRules(DEFAULT_DDZ_HAND_RULES, {})).toEqual(DEFAULT_DDZ_HAND_RULES);
  });
});

describe('parseHand 按规则闸门化', () => {
  it('三带一/三带二开关', () => {
    expect(parseHand(H(3, 3, 3, 4)).type).toBe(HandType.TrioWithSingle);
    expect(parseHand(H(3, 3, 3, 4), { trioWithSingleEnabled: false }).type).toBe(
      HandType.Invalid,
    );
    expect(parseHand(H(3, 3, 3, 4, 4)).type).toBe(HandType.TrioWithPair);
    expect(parseHand(H(3, 3, 3, 4, 4), { trioWithPairEnabled: false }).type).toBe(
      HandType.Invalid,
    );
  });

  it('飞机带翅膀总开关：带单/带对/4 三张特判非法，裸飞机仍合法', () => {
    const off = { airplaneWithWingsEnabled: false };
    expect(parseHand(H(3, 3, 3, 4, 4, 4, 5, 6)).type).toBe(HandType.PlaneWithSingles);
    expect(parseHand(H(3, 3, 3, 4, 4, 4, 5, 6), off).type).toBe(HandType.Invalid);
    expect(parseHand(H(3, 3, 3, 4, 4, 4, 5, 5, 6, 6)).type).toBe(HandType.PlaneWithPairs);
    expect(parseHand(H(3, 3, 3, 4, 4, 4, 5, 5, 6, 6), off).type).toBe(HandType.Invalid);
    expect(parseHand(H(3, 3, 3, 4, 4, 4, 5, 5, 5, 7, 7, 7)).type).toBe(
      HandType.PlaneWithSingles,
    );
    expect(parseHand(H(3, 3, 3, 4, 4, 4, 5, 5, 5, 7, 7, 7), off).type).toBe(HandType.Invalid);
    expect(parseHand(H(3, 3, 3, 4, 4, 4), off).type).toBe(HandType.Plane);
  });

  it('四带二三开关组合', () => {
    expect(parseHand(H(3, 3, 3, 3, 4, 5)).type).toBe(HandType.FourWithTwo);
    expect(parseHand(H(3, 3, 3, 3, 4, 4)).type).toBe(HandType.FourWithTwo);
    expect(parseHand(H(3, 3, 3, 3, 4, 4, 5, 5)).type).toBe(HandType.FourWithTwoPairs);

    const masterOff = { fourWithTwoEnabled: false };
    expect(parseHand(H(3, 3, 3, 3, 4, 5), masterOff).type).toBe(HandType.Invalid);
    expect(parseHand(H(3, 3, 3, 3, 4, 4), masterOff).type).toBe(HandType.Invalid);
    expect(parseHand(H(3, 3, 3, 3, 4, 4, 5, 5), masterOff).type).toBe(
      HandType.FourWithTwoPairs,
    );

    const noPairKicker = { fourWithTwoPairKickerAllowed: false };
    expect(parseHand(H(3, 3, 3, 3, 4, 5), noPairKicker).type).toBe(HandType.FourWithTwo);
    expect(parseHand(H(3, 3, 3, 3, 4, 4), noPairKicker).type).toBe(HandType.Invalid);
    expect(parseHand(H(3, 3, 3, 3, 4, 4, 5, 5), noPairKicker).type).toBe(
      HandType.FourWithTwoPairs,
    );

    const pairsOff = { fourWithTwoPairsEnabled: false };
    expect(parseHand(H(3, 3, 3, 3, 4, 4, 5, 5), pairsOff).type).toBe(HandType.Invalid);
    expect(parseHand(H(3, 3, 3, 3, 4, 5), pairsOff).type).toBe(HandType.FourWithTwo);
  });

  it('顺子/连对最短长度', () => {
    expect(parseHand(H(3, 4, 5, 6)).type).toBe(HandType.Invalid);
    expect(parseHand(H(3, 4, 5, 6), { straightMinLength: 4 })).toMatchObject({
      type: HandType.Straight,
      keyRank: 3,
      length: 4,
    });
    expect(parseHand(H(3, 4, 5, 6, 7), { straightMinLength: 6 }).type).toBe(HandType.Invalid);
    expect(parseHand(H(3, 4, 5, 6, 7, 8), { straightMinLength: 6 }).type).toBe(
      HandType.Straight,
    );

    expect(parseHand(H(3, 3, 4, 4)).type).toBe(HandType.Invalid);
    expect(parseHand(H(3, 3, 4, 4), { pairStraightMinLength: 2 })).toMatchObject({
      type: HandType.PairStraight,
      keyRank: 3,
      length: 2,
    });
    expect(parseHand(H(3, 3, 4, 4, 5, 5), { pairStraightMinLength: 4 }).type).toBe(
      HandType.Invalid,
    );
    expect(parseHand(H(3, 3, 4, 4, 5, 5, 6, 6), { pairStraightMinLength: 4 }).type).toBe(
      HandType.PairStraight,
    );
  });

  it('部分规则对象经 resolve 归一，不把未给字段当 falsy 关闭', () => {
    expect(parseHand(H(3, 3, 3, 4), { straightMinLength: 4 }).type).toBe(
      HandType.TrioWithSingle,
    );
    expect(
      parseHand(H(3, 3, 3, 4), { trioWithSingleEnabled: false, straightMinLength: 4 }).type,
    ).toBe(HandType.Invalid);
  });
});
