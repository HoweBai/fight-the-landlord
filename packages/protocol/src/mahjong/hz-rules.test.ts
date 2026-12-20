import { describe, expect, it } from 'vitest';
import { ProtocolError } from '../validate';
import {
  assertMahjongRulesVariant,
  DEFAULT_CHENGDU_HZ_RULES,
  DEFAULT_CHENGDU_HZ_RULES_INPUT,
  DEFAULT_CHENGDU_RULES,
  DEFAULT_HZ_RULES,
  HZ_RULE_DEPENDENCIES,
  mahjongRulesPreset,
  parseHzRules,
  parseMahjongRules,
  parseMahjongRulesSnapshot,
  type HzRulesConfig,
  type MahjongVariant,
} from './index';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

describe('hz 规则对象（chengdu_hz）', () => {
  it('DEFAULT_HZ_RULES 默认值逐字段', () => {
    expect(DEFAULT_HZ_RULES).toEqual({
      hongzhong: {
        discardable: true,
        discardHuable: false,
        discardMeldable: false,
        meldable: false,
        exchangeable: false,
      },
      wildcard: {
        substituteLackSuit: false,
        allowOverFour: true,
        asWinningTile: true,
        useInClaims: false,
      },
      fan: {
        effectivePatterns: true,
        sevenPairsWithWildcard: true,
        wildcardRoot: false,
        wildcardLongQiDui: false,
        goldenWaitMode: 'natural',
      },
      other: { tingIncludesRedDragon: true },
    });
  });

  it('exchangeable：默认 false；单项开启仅改该项且不引入依赖冲突', () => {
    expect(DEFAULT_HZ_RULES.hongzhong.exchangeable).toBe(false);
    expect(parseHzRules({ hongzhong: { exchangeable: true } })).toEqual({
      ...DEFAULT_HZ_RULES,
      hongzhong: { ...DEFAULT_HZ_RULES.hongzhong, exchangeable: true },
    });
    const parsed = parseMahjongRules({
      preset: 'chengdu_hz',
      hz: { hongzhong: { exchangeable: true } },
    });
    expect(parsed.hz?.hongzhong.exchangeable).toBe(true);
    expect(parsed.hz?.hongzhong.discardable).toBe(DEFAULT_HZ_RULES.hongzhong.discardable);
    expect(parsed.hz?.hongzhong.meldable).toBe(DEFAULT_HZ_RULES.hongzhong.meldable);
    expect(parsed.exchangeThreeEnabled).toBe(DEFAULT_CHENGDU_RULES.exchangeThreeEnabled);
  });

  it('parseHzRules：缺省/部分合并默认/合法开启', () => {
    expect(parseHzRules(undefined)).toEqual(DEFAULT_HZ_RULES);
    expect(parseHzRules({})).toEqual(DEFAULT_HZ_RULES);
    const parsed = parseHzRules({
      hongzhong: { discardable: false, meldable: true },
      wildcard: { allowOverFour: false, useInClaims: true },
      fan: { goldenWaitMode: 'effective', wildcardRoot: true },
      other: { tingIncludesRedDragon: false },
    });
    expect(parsed).toEqual({
      hongzhong: { ...DEFAULT_HZ_RULES.hongzhong, discardable: false, meldable: true },
      wildcard: { ...DEFAULT_HZ_RULES.wildcard, allowOverFour: false, useInClaims: true },
      fan: { ...DEFAULT_HZ_RULES.fan, goldenWaitMode: 'effective', wildcardRoot: true },
      other: { tingIncludesRedDragon: false },
    });
  });

  it('parseHzRules：未知键/类型/枚举/null 拒绝', () => {
    for (const bad of [
      null,
      'x',
      [],
      { unknown: true },
      { hongzhong: null },
      { hongzhong: { unknown: true } },
      { hongzhong: { discardable: 1 } },
      { hongzhong: { exchangeable: 'yes' } },
      { wildcard: { allowOverFour: 0 } },
      { fan: { goldenWaitMode: 'sometimes' } },
      { other: { tingIncludesRedDragon: 'true' } },
    ]) {
      expect(() => parseHzRules(bad), JSON.stringify(bad)).toThrow(ProtocolError);
    }
  });

  it('parseHzRules：依赖冲突拒绝', () => {
    // discardMeldable 需要 discardable && meldable
    expect(() => parseHzRules({ hongzhong: { discardMeldable: true } })).toThrow(ProtocolError);
    expect(() =>
      parseHzRules({ hongzhong: { discardMeldable: true, discardable: false, meldable: true } }),
    ).toThrow(ProtocolError);
    expect(() =>
      parseHzRules({ hongzhong: { discardMeldable: true, discardable: true, meldable: true } }),
    ).not.toThrow();
    // discardHuable 需要 discardable && asWinningTile
    expect(() => parseHzRules({ hongzhong: { discardHuable: true } })).not.toThrow();
    expect(() =>
      parseHzRules({ hongzhong: { discardHuable: true, discardable: false } }),
    ).toThrow(ProtocolError);
    expect(() =>
      parseHzRules({ hongzhong: { discardHuable: true }, wildcard: { asWinningTile: false } }),
    ).toThrow(ProtocolError);
    expect(() =>
      parseHzRules({ hongzhong: { discardHuable: true, discardable: true } }),
    ).not.toThrow();
  });

  it('chengdu_hz 完整默认/往返/预设工厂', () => {
    const parsed = parseMahjongRules({ preset: 'chengdu_hz' });
    expect(parsed).toEqual(JSON.parse(JSON.stringify(DEFAULT_CHENGDU_HZ_RULES)));
    expect(parsed.preset).toBe('chengdu_hz');
    expect(parsed.hz).toEqual(DEFAULT_HZ_RULES);
    // 顶层四川字段沿用 chengdu 默认
    expect(parsed.exchangeThreeEnabled).toBe(DEFAULT_CHENGDU_RULES.exchangeThreeEnabled);
    expect(parsed.fanCap).toBe(DEFAULT_CHENGDU_RULES.fanCap);
    expect(parsed.fanTable).toEqual(DEFAULT_CHENGDU_RULES.fanTable);

    expect(parseMahjongRules(DEFAULT_CHENGDU_HZ_RULES)).toEqual(clone(DEFAULT_CHENGDU_HZ_RULES));
    expect(parseMahjongRulesSnapshot(DEFAULT_CHENGDU_HZ_RULES_INPUT)).toEqual(
      clone(DEFAULT_CHENGDU_HZ_RULES),
    );
    expect(mahjongRulesPreset('chengdu_hz')).toEqual(clone(DEFAULT_CHENGDU_HZ_RULES));

    const custom = parseMahjongRules({
      preset: 'chengdu_hz',
      exchangeThreeEnabled: false,
      exchangeDirection: 'clockwise',
      fanCap: 4,
      hz: { hongzhong: { exchangeable: true }, fan: { wildcardLongQiDui: true } },
    });
    expect(custom.exchangeThreeEnabled).toBe(false);
    expect(custom.fanCap).toBe(4);
    expect(custom.hz).toMatchObject({
      hongzhong: { exchangeable: true },
      fan: { wildcardLongQiDui: true },
    });
  });

  it('chengdu_hz 分支拒绝未知键/tdh/sx/hz:null；普通分支拒绝 hz/chengdu_hz', () => {
    for (const bad of [
      { preset: 'chengdu_hz', unknown: 1 },
      { preset: 'chengdu_hz', hz: null },
      { preset: 'chengdu_hz', hz: { hongzhong: { discardable: 1 } } },
      { preset: 'chengdu_hz', tdh: {} },
      { preset: 'chengdu_hz', sx: {} },
      { preset: 'chengdu', hz: {} },
      { preset: 'sbr', hz: {} },
      { hz: {} },
    ]) {
      expect(() => parseMahjongRules(bad), JSON.stringify(bad)).toThrow(ProtocolError);
    }
    expect(parseMahjongRules({})).toEqual(clone(DEFAULT_CHENGDU_RULES));
  });

  it('HZ_RULE_DEPENDENCIES：内容与 requires 顺序', () => {
    expect(HZ_RULE_DEPENDENCIES).toEqual([
      {
        path: 'hongzhong.discardMeldable',
        requires: ['hongzhong.meldable', 'hongzhong.discardable'],
      },
      {
        path: 'hongzhong.discardHuable',
        requires: ['hongzhong.discardable', 'wildcard.asWinningTile'],
      },
    ]);
  });

  it('HZ_RULE_DEPENDENCIES 与 parseHzRules 拒绝语义一致（32 组合真值表）', () => {
    const boolAt = (hz: Pick<HzRulesConfig, 'hongzhong' | 'wildcard'>, path: string): boolean => {
      const [group, key] = path.split('.') as ['hongzhong' | 'wildcard', string];
      return (hz[group] as unknown as Record<string, boolean>)[key]!;
    };
    for (let mask = 0; mask < 32; mask += 1) {
      const input = {
        hongzhong: {
          discardable: Boolean(mask & 1),
          meldable: Boolean(mask & 2),
          discardHuable: Boolean(mask & 4),
          discardMeldable: Boolean(mask & 8),
        },
        wildcard: {
          asWinningTile: Boolean(mask & 16),
        },
      };
      const merged = {
        hongzhong: { ...DEFAULT_HZ_RULES.hongzhong, ...input.hongzhong },
        wildcard: { ...DEFAULT_HZ_RULES.wildcard, ...input.wildcard },
      };
      const violated = HZ_RULE_DEPENDENCIES.some(
        (dep) =>
          boolAt(merged, dep.path) &&
          dep.requires.some((req) => !boolAt(merged, req)),
      );
      if (violated) {
        expect(() => parseHzRules(input), `mask=${mask} 应拒绝`).toThrow(ProtocolError);
      } else {
        expect(() => parseHzRules(input), `mask=${mask} 应接受`).not.toThrow();
        const parsed = parseHzRules(input);
        expect(parsed.hongzhong).toEqual(merged.hongzhong);
        expect(parsed.wildcard.asWinningTile).toBe(merged.wildcard.asWinningTile);
      }
    }
  });

  it('parseHzRules：依赖冲突首错顺序与 HZ_RULE_DEPENDENCIES 顺序一致', () => {
    // discardMeldable 先查 meldable，再查 discardable；discardHuable 后查且先查 discardable
    expect(() =>
      parseHzRules({
        hongzhong: { discardable: false, meldable: false, discardMeldable: true, discardHuable: true },
        wildcard: { asWinningTile: false },
      }),
    ).toThrow(/discardMeldable=true 要求 meldable=true/);
    expect(() =>
      parseHzRules({
        hongzhong: { discardable: false, meldable: true, discardMeldable: true, discardHuable: true },
        wildcard: { asWinningTile: false },
      }),
    ).toThrow(/discardMeldable=true 要求 discardable=true/);
    expect(() =>
      parseHzRules({
        hongzhong: { discardable: false, discardHuable: true },
      }),
    ).toThrow(/discardHuable=true 要求 discardable=true/);
    expect(() =>
      parseHzRules({
        hongzhong: { discardable: false, discardHuable: true },
        wildcard: { asWinningTile: false },
      }),
    ).toThrow(/discardHuable=true 要求 discardable=true/);
    expect(() =>
      parseHzRules({
        hongzhong: { discardable: true, discardHuable: true },
        wildcard: { asWinningTile: false },
      }),
    ).toThrow(/discardHuable=true 要求 mahjongRules\.hz\.wildcard\.asWinningTile=true/);
  });

  it('assertMahjongRulesVariant：红中变体 ⇔ chengdu_hz+hz，其它变体互斥', () => {
    const hzRules = DEFAULT_CHENGDU_HZ_RULES as unknown as { preset?: string; hz?: unknown };
    const chengdu = DEFAULT_CHENGDU_RULES as unknown as { preset?: string; hz?: unknown; sx?: unknown };
    const shankxi = { preset: 'shanxi', sx: {} };

    expect(() => assertMahjongRulesVariant('xzdd_hz', hzRules)).not.toThrow();
    expect(() => assertMahjongRulesVariant('xlch_hz', hzRules)).not.toThrow();
    expect(() => assertMahjongRulesVariant('xzdd', chengdu)).not.toThrow();
    expect(() => assertMahjongRulesVariant('xlch', chengdu)).not.toThrow();
    expect(() => assertMahjongRulesVariant('tdh', { preset: 'tuidaohu' })).not.toThrow();
    expect(() => assertMahjongRulesVariant('sx', shankxi)).not.toThrow();

    // hz 变体不接受普通/其它预设；普通变体不接受 hz/chengdu_hz
    for (const variant of ['xzdd_hz', 'xlch_hz'] as const) {
      for (const bad of [
        {},
        chengdu,
        { preset: 'sbr' },
        { preset: 'tuidaohu' },
        shankxi,
        { preset: 'chengdu_hz' },
      ]) {
        expect(() => assertMahjongRulesVariant(variant, bad), `${variant} ${JSON.stringify(bad)}`).toThrow(
          ProtocolError,
        );
      }
    }
    for (const variant of ['xzdd', 'xlch', 'tdh'] as MahjongVariant[]) {
      for (const bad of [hzRules, { preset: 'chengdu_hz' }, { preset: 'chengdu', hz: {} }]) {
        expect(() => assertMahjongRulesVariant(variant, bad), `${variant}`).toThrow(ProtocolError);
      }
    }
    // sx 原校验保持 + 拒绝 hz
    expect(() => assertMahjongRulesVariant('sx', { preset: 'chengdu' })).toThrow(ProtocolError);
    expect(() => assertMahjongRulesVariant('sx', { ...shankxi, hz: {} })).toThrow(ProtocolError);
    // 四川普通变体拒绝 tuidaohu/shanxi 预设（I2）
    for (const variant of ['xzdd', 'xlch'] as const) {
      expect(() => assertMahjongRulesVariant(variant, { preset: 'tuidaohu' })).toThrow(ProtocolError);
      expect(() => assertMahjongRulesVariant(variant, { preset: 'shanxi', sx: {} })).toThrow(ProtocolError);
    }
  });
});
