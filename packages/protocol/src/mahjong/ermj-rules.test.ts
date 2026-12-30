import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ERMJ_RULES,
  DEFAULT_ERMJ_RULES_CONFIG,
  DEFAULT_ERMJ_RULES_INPUT,
  MAHJONG_VARIANTS,
  MAHJONG_VARIANT_LABELS,
  CONFIG_KEYS,
  assertMahjongRulesVariant,
  mahjongPresetMatchesVariant,
  mahjongVariantPlayerCount,
  mergeErmjRules,
  parseConfigValue,
  parseErmjRoomOverrides,
  parseErmjRules,
  parseMahjongRules,
  parseMahjongRulesSnapshot,
  parseMahjongRoomOverrides,
  toErmjRulesInput,
} from '../index';
import { ProtocolError } from '../validate';
import type { ConfigKey } from '../config';

const DEFAULT = {
  allowDiscardWin: true,
  allowRobKong: true,
  allowChi: true,
  minFanToHu: 0,
  fanCap: 0,
  drawWallLeft: 0,
  passHuLock: false,
  gangPayEnabled: false,
  gangScores: { melded: 1, added: 1, concealed: 2 },
  refundGangOnDraw: false,
};

describe('ermj 变体与人数', () => {
  it('MAHJONG_VARIANTS 七项、标签、flow 与人数真值表', () => {
    expect(MAHJONG_VARIANTS).toEqual(['xzdd', 'xlch', 'xzdd_hz', 'xlch_hz', 'tdh', 'sx', 'ermj']);
    expect(MAHJONG_VARIANT_LABELS.ermj).toBe('二人麻将');
    expect(mahjongVariantPlayerCount('ermj')).toBe(2);
    for (const v of ['xzdd', 'xlch', 'xzdd_hz', 'xlch_hz', 'tdh', 'sx'] as const) {
      expect(mahjongVariantPlayerCount(v)).toBe(4);
    }
  });
});

describe('ermj 规则对象 12 字段', () => {
  it('默认值与 4 键输入', () => {
    expect(DEFAULT_ERMJ_RULES_CONFIG).toEqual(DEFAULT);
    expect(parseErmjRules(undefined)).toEqual(DEFAULT);
    expect(DEFAULT_ERMJ_RULES_INPUT).toEqual({
      preset: 'ermj',
      rulesVersion: 1,
      claimWindowMs: 5000,
      ermj: DEFAULT,
    });
  });

  it('严格校验：未知键/类型错/越界/null 均拒绝', () => {
    expect(() => parseErmjRules(null)).toThrow(ProtocolError);
    expect(() => parseErmjRules([])).toThrow(ProtocolError);
    expect(() => parseErmjRules({ bogus: 1 })).toThrow(ProtocolError);
    expect(() => parseErmjRules({ allowChi: 'true' })).toThrow(ProtocolError);
    expect(() => parseErmjRules({ minFanToHu: 201 })).toThrow(ProtocolError);
    expect(() => parseErmjRules({ minFanToHu: -1 })).toThrow(ProtocolError);
    expect(() => parseErmjRules({ fanCap: 1000 })).toThrow(ProtocolError);
    expect(() => parseErmjRules({ drawWallLeft: 33 })).toThrow(ProtocolError);
    expect(() => parseErmjRules({ gangScores: { melded: 11 } })).toThrow(ProtocolError);
    expect(() => parseErmjRules({ gangScores: { bogus: 1 } })).toThrow(ProtocolError);
    expect(() => parseErmjRules({ gangScores: null })).toThrow(ProtocolError);
    expect(parseErmjRules({ minFanToHu: 6, fanCap: 88, drawWallLeft: 2, gangScores: { added: 3 } })).toMatchObject({
      minFanToHu: 6,
      fanCap: 88,
      drawWallLeft: 2,
      gangScores: { melded: 1, added: 3, concealed: 2 },
    });
    expect(parseErmjRules({ minFanToHu: 200, fanCap: 999, drawWallLeft: 32 }).minFanToHu).toBe(200);
  });

  it('建房覆盖白名单：12 字段（gangScores 允许子集），拒绝未知键/越界', () => {
    expect(parseErmjRoomOverrides(undefined)).toEqual({});
    expect(parseErmjRoomOverrides({ minFanToHu: 2, gangScores: { melded: 5 } })).toEqual({
      minFanToHu: 2,
      gangScores: { melded: 5 },
    });
    expect(() => parseErmjRoomOverrides(null)).toThrow(ProtocolError);
    expect(() => parseErmjRoomOverrides({ claimWindowMs: 9000 })).toThrow(ProtocolError);
    expect(() => parseErmjRoomOverrides({ preset: 'ermj' })).toThrow(ProtocolError);
    expect(() => parseErmjRoomOverrides({ gangScores: { bogus: 1 } })).toThrow(ProtocolError);
  });

  it('parseMahjongRules ermj 分支：4 键白名单、缺 ermj 补默认、ermj:null 拒', () => {
    const full = parseMahjongRules({ preset: 'ermj' });
    expect(full.preset).toBe('ermj');
    expect(full.ermj).toEqual(DEFAULT);
    expect(full).toEqual(DEFAULT_ERMJ_RULES);
    expect(full.claimWindowMs).toBe(5000);
    expect(parseMahjongRules({ preset: 'ermj', claimWindowMs: 9000, ermj: { allowChi: false } })).toMatchObject({
      claimWindowMs: 9000,
      ermj: { allowChi: false },
    });
    expect(() => parseMahjongRules({ preset: 'ermj', ermj: null })).toThrow(ProtocolError);
    expect(() => parseMahjongRules({ preset: 'ermj', fanCap: 1 })).toThrow(ProtocolError);
    expect(() => parseMahjongRules({ preset: 'ermj', bogus: 1 })).toThrow(ProtocolError);
    // 旧预设拒绝 ermj 键
    expect(() => parseMahjongRules({ preset: 'chengdu', ermj: {} })).toThrow(ProtocolError);
  });

  it('parseMahjongRulesSnapshot 双形态：4 键输入与完整规范化配置均可读', () => {
    const fromInput = parseMahjongRulesSnapshot(DEFAULT_ERMJ_RULES_INPUT);
    expect(fromInput.preset).toBe('ermj');
    expect(fromInput.ermj).toEqual(DEFAULT);
    const full = parseMahjongRules({ preset: 'ermj', claimWindowMs: 7000, ermj: { fanCap: 88 } });
    const reread = parseMahjongRulesSnapshot(full);
    expect(reread.claimWindowMs).toBe(7000);
    expect(reread.ermj).toEqual({ ...DEFAULT, fanCap: 88 });
    // 不残留未知顶层键：只有完整配置里被抽出的 4 键参与
    expect(parseMahjongRulesSnapshot({ ...full, someExtra: 1 })).toEqual(reread);
  });

  it('assertMahjongRulesVariant 互斥与 preset 匹配', () => {
    const ermj = parseMahjongRules({ preset: 'ermj' });
    expect(() => assertMahjongRulesVariant('ermj', ermj)).not.toThrow();
    expect(() => assertMahjongRulesVariant('xzdd', ermj)).toThrow(ProtocolError);
    expect(() => assertMahjongRulesVariant('sx', ermj)).toThrow(ProtocolError);
    expect(() => assertMahjongRulesVariant('ermj', parseMahjongRules({ preset: 'chengdu' }))).toThrow(ProtocolError);
    expect(mahjongPresetMatchesVariant('ermj', ermj)).toBe(true);
    expect(mahjongPresetMatchesVariant('xzdd', ermj)).toBe(false);
  });

  it('mergeErmjRules：全局 + 覆盖合并、保留 claimWindowMs、gangScores 逐键合并', () => {
    const base = parseMahjongRules({ preset: 'ermj', claimWindowMs: 8000, ermj: { allowChi: false } });
    const merged = mergeErmjRules(base, { minFanToHu: 6, gangScores: { concealed: 4 } });
    expect(merged.claimWindowMs).toBe(8000);
    expect(merged.ermj).toMatchObject({
      allowChi: false,
      minFanToHu: 6,
      gangScores: { melded: 1, added: 1, concealed: 4 },
    });
    expect(toErmjRulesInput(merged)).toEqual({
      preset: 'ermj',
      rulesVersion: 1,
      claimWindowMs: 8000,
      ermj: merged.ermj,
    });
    expect(() => toErmjRulesInput(parseMahjongRules({ preset: 'chengdu' }))).toThrow(ProtocolError);
    expect(() => mergeErmjRules(parseMahjongRules({ preset: 'chengdu' }), {})).toThrow(ProtocolError);
  });

  it('room-rules 通用通道对 ermj 拒绝', () => {
    expect(() => parseMahjongRoomOverrides('ermj', {})).toThrow(ProtocolError);
    expect(() => parseMahjongRoomOverrides('ermj', { ermj: {} })).toThrow(ProtocolError);
  });
});

describe('config：ermj 11 键与 198 总数', () => {
  const KEYS = [
    'game.mahjong.ermj.enabled',
    'game.mahjong.ermj.freeRoomEnabled',
    'game.mahjong.ermj.goldRoomEnabled',
    'game.mahjong.ermj.friendRoomEnabled',
    'game.mahjong.ermj.freeBotFillEnabled',
    'game.mahjong.ermj.goldBotFillEnabled',
    'game.mahjong.ermj.entryMultiplier',
    'game.mahjong.ermj.rakePercent',
    'game.mahjong.ermj.sbrGoldEnabled',
    'game.mahjong.ermj.rules',
    'game.levels.mahjong.ermj',
  ];

  it('CONFIG_KEYS 含 11 键且总数 198', () => {
    for (const key of KEYS) expect(CONFIG_KEYS).toContain(key as ConfigKey);
    expect(CONFIG_KEYS).toHaveLength(198);
  });

  it('布尔/数值/档位/rules 解析', () => {
    for (const key of [
      'game.mahjong.ermj.enabled',
      'game.mahjong.ermj.freeRoomEnabled',
      'game.mahjong.ermj.goldRoomEnabled',
      'game.mahjong.ermj.friendRoomEnabled',
      'game.mahjong.ermj.freeBotFillEnabled',
      'game.mahjong.ermj.goldBotFillEnabled',
      'game.mahjong.ermj.sbrGoldEnabled',
    ] as const) {
      expect(parseConfigValue(key, true)).toBe(true);
      expect(() => parseConfigValue(key, 'true')).toThrow();
    }
    expect(parseConfigValue('game.mahjong.ermj.entryMultiplier', 10)).toBe(10);
    expect(parseConfigValue('game.mahjong.ermj.rakePercent', 0)).toBe(0);
    expect(parseConfigValue('game.levels.mahjong.ermj', [{ name: 'A', baseScore: 15, entryFeePercent: 0 }])).toEqual([
      { name: 'A', baseScore: 15, entryFeePercent: 0 },
    ]);
    const parsed = parseConfigValue('game.mahjong.ermj.rules', DEFAULT_ERMJ_RULES_INPUT);
    expect(parsed).toMatchObject({ preset: 'ermj', ermj: DEFAULT });
    // 双形态：规范化完整配置可再次读取（admin PUT 往返）
    const reread = parseConfigValue('game.mahjong.ermj.rules', parsed);
    expect(reread).toMatchObject({ preset: 'ermj', ermj: DEFAULT });
    expect(() => parseConfigValue('game.mahjong.ermj.rules', { preset: 'chengdu' })).toThrow(ProtocolError);
  });
});
