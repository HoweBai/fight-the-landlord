import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CHENGDU_HZ_RULES,
  DEFAULT_CHENGDU_RULES,
  DEFAULT_DDZ_HAND_RULES,
  DEFAULT_DDZ_RULES,
  DEFAULT_HZ_RULES,
  DEFAULT_PDK_RULES,
  DEFAULT_TDH_RULES,
  DEFAULT_TUIDAOHU_RULES,
  parseDdzRoomOverrides,
  parseDdzRules,
  parseDdzHandRoomOverrides,
  parseDdzHandRules,
  parseMahjongRoomOverrides,
  parseMahjongRoomRulesSnapshot,
  parsePdkRoomOverrides,
  mergeDdzRoomRules,
  mergeDdzHandRoomRules,
  mergeMahjongRoomRules,
  mergePdkRoomRules,
  isDdzRulesConfig,
  isDdzHandRulesConfig,
  isPdkRulesConfig,
  resolveTdhRulesForPlayerCount,
} from './index';

describe('斗地主规则（ddzRules）', () => {
  it('默认全开不封顶；parseDdzRules 严格校验', () => {
    expect(DEFAULT_DDZ_RULES).toEqual({
      bombMultiplierEnabled: true,
      springMultiplierEnabled: true,
      multiplierCap: null,
    });
    expect(parseDdzRules(undefined)).toEqual(DEFAULT_DDZ_RULES);
    expect(parseDdzRules({ bombMultiplierEnabled: false, multiplierCap: 16 })).toEqual({
      bombMultiplierEnabled: false,
      springMultiplierEnabled: true,
      multiplierCap: 16,
    });
    for (const bad of [
      null,
      [],
      { nope: 1 },
      { bombMultiplierEnabled: 'x' },
      { multiplierCap: 0 },
      { multiplierCap: 1025 },
      { multiplierCap: 1.5 },
      { multiplierCap: '4' },
    ]) {
      expect(() => parseDdzRules(bad), JSON.stringify(bad)).toThrow();
    }
  });

  it('parseDdzRoomOverrides + mergeDdzRoomRules 半覆盖/全键', () => {
    const ov = parseDdzRoomOverrides({ springMultiplierEnabled: false });
    expect(ov).toEqual({ springMultiplierEnabled: false });
    expect(mergeDdzRoomRules({ ...DEFAULT_DDZ_RULES, multiplierCap: 32 }, ov)).toEqual({
      bombMultiplierEnabled: true,
      springMultiplierEnabled: false,
      multiplierCap: 32,
    });
    expect(mergeDdzRoomRules(DEFAULT_DDZ_RULES, { multiplierCap: null })).toEqual(
      DEFAULT_DDZ_RULES,
    );
    for (const bad of [null, [], 'x', { nope: 1 }, { multiplierCap: 0 }]) {
      expect(() => parseDdzRoomOverrides(bad), JSON.stringify(bad)).toThrow();
    }
    expect(isDdzRulesConfig(DEFAULT_DDZ_RULES)).toBe(true);
    expect(isDdzRulesConfig({ ...DEFAULT_DDZ_RULES, multiplierCap: 0 })).toBe(false);
    expect(isDdzRulesConfig({ ...DEFAULT_DDZ_RULES, bombMultiplierEnabled: 1 })).toBe(false);
    expect(isDdzRulesConfig({ ...DEFAULT_DDZ_RULES, nope: true })).toBe(false);
  });
});

describe('跑得快规则（pdkRules）', () => {
  it('parsePdkRoomOverrides 11 键白名单/类型/范围', () => {
    expect(parsePdkRoomOverrides({ bareTrioEnabled: false, airplaneWings: 'both' })).toEqual({
      bareTrioEnabled: false,
      airplaneWings: 'both',
    });
    for (const bad of [
      null,
      [],
      'x',
      { nope: 1 },
      { bareTrioEnabled: 'true' },
      { airplaneWings: 'pair' },
      { multiplierCap: 0 },
      { multiplierCap: 1025 },
      { multiplierCap: 1.5 },
    ]) {
      expect(() => parsePdkRoomOverrides(bad), JSON.stringify(bad)).toThrow();
    }
  });

  it('mergePdkRoomRules 只覆盖给定字段，保留 base 非覆盖值', () => {
    const base = { ...DEFAULT_PDK_RULES, bareAirplaneEnabled: true, multiplierCap: 32 };
    expect(mergePdkRoomRules(base, { bareTrioEnabled: false })).toEqual({
      ...base,
      bareTrioEnabled: false,
    });
    expect(isPdkRulesConfig(DEFAULT_PDK_RULES)).toBe(true);
    expect(isPdkRulesConfig({ ...DEFAULT_PDK_RULES, airplaneWings: 'bad' })).toBe(false);
    expect(isPdkRulesConfig(undefined)).toBe(false);
    expect(isPdkRulesConfig({ ...DEFAULT_PDK_RULES, nope: 1 })).toBe(false);
  });
});

describe('麻将房间规则覆盖（mahjongRules）', () => {
  it('xzdd/xlch：接受 13 个成都键，拒绝 tdh/hz/fanTable/未知键/越界/sx', () => {
    const ov = parseMahjongRoomOverrides('xzdd', {
      exchangeThreeEnabled: false,
      exchangeDirection: 'clockwise',
      lastFourForcedHu: false,
      passHuMode: 'off',
      minFanToHu: 2,
      fanCap: 4,
      directGangMode: 'everyone',
      gangTransfer: 'split',
      refundOnDraw: 'kongDeclarerOnly',
      huazhuMode: 'off',
      huazhuPayees: 'nonFlowerPig',
      chajiaoEnabled: false,
      chajiaoAllSameState: 'none',
    });
    expect(Object.keys(ov).sort()).toEqual([
      'chajiaoAllSameState',
      'chajiaoEnabled',
      'directGangMode',
      'exchangeDirection',
      'exchangeThreeEnabled',
      'fanCap',
      'gangTransfer',
      'huazhuMode',
      'huazhuPayees',
      'lastFourForcedHu',
      'minFanToHu',
      'passHuMode',
      'refundOnDraw',
    ]);
    const merged = mergeMahjongRoomRules('xzdd', DEFAULT_CHENGDU_RULES, ov);
    expect(merged).toMatchObject({
      preset: 'chengdu',
      exchangeThreeEnabled: false,
      exchangeDirection: 'clockwise',
      lastFourForcedHu: false,
      passHuMode: 'off',
      minFanToHu: 2,
      fanCap: 4,
      directGangMode: 'everyone',
      gangTransfer: 'split',
      refundOnDraw: 'kongDeclarerOnly',
      huazhuMode: 'off',
      huazhuPayees: 'nonFlowerPig',
      chajiaoEnabled: false,
      chajiaoAllSameState: 'none',
    });
    // 未覆盖的全局字段保留（以非默认 base 验证）
    const base = { ...DEFAULT_CHENGDU_RULES, selfDrawMode: 'none' as const, fanCap: 7 };
    expect(mergeMahjongRoomRules('xlch', base, { fanCap: 3 }).fanCap).toBe(3);
    expect(mergeMahjongRoomRules('xlch', base, { fanCap: 3 }).selfDrawMode).toBe('none');

    for (const bad of [
      null,
      [],
      { tdh: { allowChi: true } },
      { hz: { other: { tingIncludesRedDragon: false } } },
      { fanTable: { pingHu: 2 } },
      { nope: 1 },
      { fanCap: 9 },
      { fanCap: 0 },
      { minFanToHu: 7 },
      { exchangeDirection: 'north' },
      { passHuMode: 'yes' },
    ]) {
      expect(() => parseMahjongRoomOverrides('xzdd', bad), JSON.stringify(bad)).toThrow();
    }
    expect(() => parseMahjongRoomOverrides('sx', {})).toThrow();
  });

  it('tdh：只接受 tdh 子集，4 键构造合并保留 base fanTable 与未覆盖子键', () => {
    const base = {
      ...DEFAULT_TUIDAOHU_RULES,
      tdh: {
        ...DEFAULT_TDH_RULES,
        allowChi: true,
        gangScores: { melded: 4, added: 2, concealed: 3 },
        fanTable: { ...DEFAULT_TDH_RULES.fanTable, jiHu: 3 },
      },
    };
    const ov = parseMahjongRoomOverrides('tdh', {
      tdh: {
        allowDiscardWin: true,
        drawWallLeft: 6,
        gangScores: { melded: 8 },
        multipliers: { selfDraw: 4 },
      },
    });
    expect(ov).toEqual({
      tdh: {
        allowDiscardWin: true,
        drawWallLeft: 6,
        gangScores: { melded: 8 },
        multipliers: { selfDraw: 4 },
      },
    });
    const merged = mergeMahjongRoomRules('tdh', base, ov);
    expect(merged.preset).toBe('tuidaohu');
    expect(merged.tdh).toMatchObject({
      allowChi: true,
      allowDiscardWin: true,
      drawWallLeft: 6,
      gangScores: { melded: 8, added: 2, concealed: 3 },
      multipliers: { selfDraw: 4, winAfterKong: 2 },
      fanTable: { jiHu: 3 },
    });
    const mergedFor2 = mergeMahjongRoomRules('tdh', base, {
      tdh: { drawWallLeft: 6, refundGangOnDraw: false, maCount: 2, ghost: { mode: 'hongZhong' } },
    });
    const merged2 = resolveTdhRulesForPlayerCount(mergedFor2.tdh!, 2);
    expect(merged2.drawWallLeft).toBe(6);
    expect(merged2.refundGangOnDraw).toBe(false);
    expect(merged2.maCount).toBe(2);
    expect(merged2.ghost.mode).toBe('hongZhong');
    // base 缺 tdh 也能合并（默认基底）
    const noTdh = { ...DEFAULT_TUIDAOHU_RULES, tdh: undefined };
    expect(mergeMahjongRoomRules('tdh', noTdh as never, { tdh: { allowChi: true } }).tdh?.allowChi).toBe(true);
    // base preset 不是 tuidaohu ⇒ 抛错（配置不可用由调用方映射）
    expect(() =>
      mergeMahjongRoomRules('tdh', { ...DEFAULT_CHENGDU_RULES }, { tdh: { allowChi: true } }),
    ).toThrow();

    for (const bad of [
      { allowChi: true },
      { tdh: null },
      { tdh: [] },
      { tdh: { nope: 1 } },
      { tdh: { fanTable: { jiHu: 2 } } },
      { tdh: { drawWallLeft: 33 } },
      { tdh: { gangScores: { melded: 11 } } },
      { tdh: { multipliers: { selfDraw: 0 } } },
      { hz: {} },
    ]) {
      expect(() => parseMahjongRoomOverrides('tdh', bad), JSON.stringify(bad)).toThrow();
    }
  });

  it('红中 hz：接受白名单子集并保留 base 非覆盖组；拒绝 fanTable/未知键/越界', () => {
    const base = {
      ...DEFAULT_CHENGDU_HZ_RULES,
      hz: {
        ...DEFAULT_HZ_RULES,
        hongzhong: { ...DEFAULT_HZ_RULES.hongzhong, discardable: true },
        fan: { ...DEFAULT_HZ_RULES.fan, goldenWaitMode: 'effective' as const },
      },
    };
    const ov = parseMahjongRoomOverrides('xzdd_hz', {
      exchangeThreeEnabled: false,
      hz: {
        hongzhong: { meldable: true, discardMeldable: true },
        wildcard: { asWinningTile: true, useInClaims: true },
        fan: { sevenPairsWithWildcard: false, goldenWaitMode: 'off' },
        other: { tingIncludesRedDragon: false },
      },
    });
    const merged = mergeMahjongRoomRules('xzdd_hz', base, ov);
    expect(merged.preset).toBe('chengdu_hz');
    expect(merged.exchangeThreeEnabled).toBe(false);
    expect(merged.hz).toMatchObject({
      hongzhong: { discardable: true, meldable: true, discardMeldable: true },
      wildcard: { asWinningTile: true, useInClaims: true },
      fan: { sevenPairsWithWildcard: false, goldenWaitMode: 'off' },
      other: { tingIncludesRedDragon: false },
    });

    // 依赖冲突：merge 后由 parseHzRules 拒绝
    expect(() =>
      mergeMahjongRoomRules('xzdd_hz', DEFAULT_CHENGDU_HZ_RULES, {
        hz: { hongzhong: { discardMeldable: true } },
      }),
    ).toThrow();
    expect(() =>
      mergeMahjongRoomRules('xzdd_hz', DEFAULT_CHENGDU_HZ_RULES, {
        hz: { wildcard: { asWinningTile: false }, hongzhong: { discardHuable: true, discardable: true } },
      }),
    ).toThrow();

    for (const bad of [
      { hz: { nope: {} } },
      { hz: { hongzhong: { allowOverFour: true } } },
      { hz: { wildcard: { nope: true } } },
      { hz: { fan: { goldenWaitMode: 'maybe' } } },
      { hz: { fan: { goldenWaitMode: true } } },
      { hz: { other: { tingIncludesRedDragon: 'no' } } },
      { hz: { fan: { effectivePatterns: true } } },
      { tdh: {} },
    ]) {
      expect(() => parseMahjongRoomOverrides('xzdd_hz', bad), JSON.stringify(bad)).toThrow();
    }
  });

  it('parseMahjongRoomRulesSnapshot 按变体族严格校验 preset', () => {
    expect(parseMahjongRoomRulesSnapshot('xzdd', DEFAULT_CHENGDU_RULES).preset).toBe('chengdu');
    expect(parseMahjongRoomRulesSnapshot('tdh', DEFAULT_TUIDAOHU_RULES).preset).toBe('tuidaohu');
    expect(parseMahjongRoomRulesSnapshot('xzdd_hz', DEFAULT_CHENGDU_HZ_RULES).preset).toBe(
      'chengdu_hz',
    );
    expect(() => parseMahjongRoomRulesSnapshot('tdh', DEFAULT_CHENGDU_RULES)).toThrow();
    expect(() => parseMahjongRoomRulesSnapshot('xzdd', DEFAULT_TUIDAOHU_RULES)).toThrow();
    expect(() => parseMahjongRoomRulesSnapshot('xzdd', DEFAULT_CHENGDU_HZ_RULES)).toThrow();
    expect(() => parseMahjongRoomRulesSnapshot('xzdd_hz', DEFAULT_CHENGDU_RULES)).toThrow();
    expect(() => parseMahjongRoomRulesSnapshot('sx', DEFAULT_CHENGDU_RULES)).toThrow();
    expect(() =>
      parseMahjongRoomRulesSnapshot('tdh', {
        preset: 'tuidaohu',
        nope: true,
      }),
    ).toThrow();
  });
});

describe('斗地主牌型规则（ddzHandRules）', () => {
  it('稀疏覆盖解析与合并（复用 protocol 校验）', () => {
    const ov = parseDdzHandRoomOverrides({ trioWithSingleEnabled: false, straightMinLength: 4 });
    expect(ov).toEqual({ trioWithSingleEnabled: false, straightMinLength: 4 });
    expect(mergeDdzHandRoomRules(DEFAULT_DDZ_HAND_RULES, ov)).toEqual({
      ...DEFAULT_DDZ_HAND_RULES,
      trioWithSingleEnabled: false,
      straightMinLength: 4,
    });
    expect(mergeDdzHandRoomRules(DEFAULT_DDZ_HAND_RULES, {})).toEqual(DEFAULT_DDZ_HAND_RULES);
    expect(parseDdzHandRules(undefined)).toEqual(DEFAULT_DDZ_HAND_RULES);
    expect(isDdzHandRulesConfig(DEFAULT_DDZ_HAND_RULES)).toBe(true);
    expect(isDdzHandRulesConfig({ ...DEFAULT_DDZ_HAND_RULES, straightMinLength: 2 })).toBe(false);
    for (const bad of [null, [], 'x', { nope: 1 }, { straightMinLength: 2 }]) {
      expect(() => parseDdzHandRoomOverrides(bad), JSON.stringify(bad)).toThrow();
    }
  });
});
