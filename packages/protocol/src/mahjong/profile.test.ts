import { describe, expect, it } from 'vitest';
import {
  MAHJONG_PROFILES,
  baseMahjongProfile,
  isMahjongProfileId,
  mahjongProfileById,
  optionMahjongProfile,
  resolveMahjongProfileRules,
} from './profile';
import { DEFAULT_CHENGDU_RULES, DEFAULT_CHENGDU_HZ_RULES } from './rules';
import { CONFIG_KEYS, parseConfigValue } from '../config';
import { validateClientMessage } from '../validate';

const body = (payload: unknown) => ({
  reqId: 'r1',
  baseVersion: 1,
  timestamp: Date.now(),
  payload,
});

describe('麻将 profile 注册表', () => {
  it('包含 7 个 base profile 与成都四变体各 on/off option profile', () => {
    const bases = MAHJONG_PROFILES.filter((p) => !p.option);
    expect(bases.map((p) => p.id)).toEqual(['xzdd', 'xlch', 'xzdd_hz', 'xlch_hz', 'tdh', 'sx', 'ermj']);
    expect(bases.every((p) => Object.keys(p.options).length === 0)).toBe(true);
    for (const variant of ['xzdd', 'xlch', 'xzdd_hz', 'xlch_hz'] as const) {
      const off = optionMahjongProfile(variant, false);
      const on = optionMahjongProfile(variant, true);
      expect(off?.baseVariant).toBe(variant);
      expect(off?.options).toEqual({ exchangeThree: false });
      expect(on?.options).toEqual({ exchangeThree: true });
      expect(off?.option).toBe(true);
      expect(on?.id).not.toBe(off?.id);
      expect(mahjongProfileById(off!.id)).toBe(off);
      expect(baseMahjongProfile(variant)?.id).toBe(variant);
    }
    expect(optionMahjongProfile('tdh', true)).toBeNull();
    expect(optionMahjongProfile('sx', false)).toBeNull();
    expect(mahjongProfileById('nope')).toBeNull();
  });

  it('profileId shape 约束：小写字母开头、字母数字下划线、长度有界', () => {
    for (const id of MAHJONG_PROFILES.map((p) => p.id)) expect(isMahjongProfileId(id)).toBe(true);
    for (const bad of ['', 'Bad', '-bad', 'a:b', 'a'.repeat(80), '1abc']) {
      expect(isMahjongProfileId(bad), bad).toBe(false);
    }
  });

  it('resolveMahjongProfileRules：option profile 覆盖 exchangeThreeEnabled 且不修改入参', () => {
    const base = DEFAULT_CHENGDU_RULES;
    const on = optionMahjongProfile('xzdd', true)!;
    const off = optionMahjongProfile('xzdd', false)!;
    const baseProfile = baseMahjongProfile('xzdd')!;
    expect(resolveMahjongProfileRules(base, baseProfile)).toBe(base);
    expect(resolveMahjongProfileRules(base, on).exchangeThreeEnabled).toBe(true);
    const resolvedOff = resolveMahjongProfileRules(base, off);
    expect(resolvedOff.exchangeThreeEnabled).toBe(false);
    expect(resolvedOff.fanTable).toEqual(base.fanTable);
    expect(base.exchangeThreeEnabled).toBe(true);
    const hz = optionMahjongProfile('xzdd_hz', false)!;
    expect(resolveMahjongProfileRules(DEFAULT_CHENGDU_HZ_RULES, hz).exchangeThreeEnabled).toBe(false);
  });
});

describe('换三张大厅选项后台配置键', () => {
  const KEYS = [
    'game.mahjong.xzdd.exchangeThreeSelectable',
    'game.mahjong.xlch.exchangeThreeSelectable',
    'game.mahjong.xzdd_hz.exchangeThreeSelectable',
    'game.mahjong.xlch_hz.exchangeThreeSelectable',
  ] as const;

  it('CONFIG_KEYS 含四键，严格 boolean 解析', () => {
    for (const key of KEYS) {
      expect(CONFIG_KEYS).toContain(key);
      expect(parseConfigValue(key, true)).toBe(true);
      expect(parseConfigValue(key, false)).toBe(false);
      for (const bad of ['true', 0, 1, null, undefined, [], {}]) {
        expect(() => parseConfigValue(key, bad), `${key}:${JSON.stringify(bad)}`).toThrow();
      }
    }
    expect(CONFIG_KEYS).toHaveLength(194);
  });
});

describe('room.match / room.join profileId 协议校验', () => {
  it('麻将可带合法 profileId；非麻将/非法形状拒绝', () => {
    expect(() =>
      validateClientMessage(
        'room.match',
        body({ mode: 'random', baseScore: 15, gameType: 'mahjong', variant: 'xzdd', profileId: 'xzdd_exchange_off' }),
      ),
    ).not.toThrow();
    expect(() =>
      validateClientMessage(
        'room.join',
        body({ roomCode: 'R1', gameType: 'mahjong', variant: 'xzdd', profileId: 'xzdd_exchange_on' }),
      ),
    ).not.toThrow();
    expect(() =>
      validateClientMessage(
        'room.match',
        body({ mode: 'random', baseScore: 15, gameType: 'mahjong', profileId: 'Bad:Id' }),
      ),
    ).toThrow(/profileId/);
    expect(() =>
      validateClientMessage(
        'room.match',
        body({ mode: 'random', baseScore: 15, gameType: 'doudizhu', profileId: 'xzdd' }),
      ),
    ).toThrow(/profileId/);
    expect(() =>
      validateClientMessage('room.join', body({ roomCode: 'R1', gameType: 'paodekuai', profileId: 'xzdd' })),
    ).toThrow(/profileId/);
  });
});
