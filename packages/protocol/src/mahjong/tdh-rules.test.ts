import { describe, expect, it } from 'vitest';
import { ProtocolError } from '../validate';
import {
  DEFAULT_CHENGDU_RULES,
  DEFAULT_SBR_RULES,
  DEFAULT_TUIDAOHU_RULES,
  DEFAULT_TUIDAOHU_RULES_INPUT,
  mahjongRulesPreset,
  parseMahjongRulesSnapshot,
  parseMahjongRules,
} from './rules';
import { DEFAULT_TDH_RULES, parseTdhRules, tdhRulesOf } from './tdh-rules';

describe('广东推倒胡规则 preset（tuidaohu）', () => {
  it('默认值 = DEFAULT_TUIDAOHU_RULES，嵌套 tdh = DEFAULT_TDH_RULES', () => {
    const parsed = parseMahjongRules({ preset: 'tuidaohu' });
    expect(parsed).toEqual(JSON.parse(JSON.stringify(DEFAULT_TUIDAOHU_RULES)));
    expect(parsed.tdh).toEqual(DEFAULT_TDH_RULES);
    expect(mahjongRulesPreset('tuidaohu')).toEqual(parsed);
    expect(DEFAULT_TUIDAOHU_RULES.preset).toBe('tuidaohu');
    expect(DEFAULT_TUIDAOHU_RULES.tdh!.allowChi).toBe(false);
    expect(DEFAULT_TUIDAOHU_RULES.tdh!.allowDiscardWin).toBe(false);
    expect(DEFAULT_TUIDAOHU_RULES.tdh!.allowRobKong).toBe(true);
    expect(DEFAULT_TUIDAOHU_RULES.tdh!.drawWallLeft).toBe(10);
    expect(DEFAULT_TUIDAOHU_RULES.tdh!.gangScores).toEqual({ melded: 3, added: 1, concealed: 2 });
    expect(DEFAULT_TUIDAOHU_RULES.tdh!.fanTable.shiSanYao).toBe(10);
    expect(DEFAULT_TUIDAOHU_RULES.tdh!.multipliers.selfDraw).toBe(2);
    expect(tdhRulesOf(DEFAULT_TUIDAOHU_RULES)).toEqual(DEFAULT_TDH_RULES);
  });

  it('tdh 轻开关可配置并严格校验（未知键/类型/范围）', () => {
    const parsed = parseMahjongRules({
      preset: 'tuidaohu',
      claimWindowMs: 8000,
      tdh: {
        allowChi: true,
        allowDiscardWin: true,
        allowMultiWin: true,
        allowRobKong: false,
        drawWallLeft: 0,
        refundGangOnDraw: true,
        gangScores: { melded: 0, added: 2, concealed: 4 },
        multipliers: { selfDraw: 1, haiDi: 3 },
        fanTable: { jiHu: 0, qingYiSe: 9 },
      },
    });
    expect(parsed.claimWindowMs).toBe(8000);
    expect(parsed.tdh).toMatchObject({
      allowChi: true,
      allowDiscardWin: true,
      allowMultiWin: true,
      allowRobKong: false,
      drawWallLeft: 0,
      refundGangOnDraw: true,
      gangScores: { melded: 0, added: 2, concealed: 4 },
      multipliers: { selfDraw: 1, haiDi: 3 },
      fanTable: { jiHu: 0, qingYiSe: 9 },
    });
    for (const bad of [
      { tdh: { unknown: true } },
      { tdh: { allowChi: 'true' } },
      { tdh: { drawWallLeft: 33 } },
      { tdh: { drawWallLeft: -1 } },
      { tdh: { gangScores: { melded: 11 } } },
      { tdh: { multipliers: { selfDraw: 0 } } },
      { tdh: { fanTable: { nope: 1 } } },
      { tdh: { fanTable: { jiHu: 65 } } },
      { claimWindowMs: 999 },
      { scoringPolicy: 'bogus' },
      { unknownKey: 1 },
      { tdh: 'x' },
    ]) {
      expect(() => parseMahjongRules({ preset: 'tuidaohu', ...bad }), JSON.stringify(bad)).toThrow(
        ProtocolError,
      );
    }
    expect(() => parseTdhRules({ allowChi: 1 })).toThrow(ProtocolError);
  });

  it('旧预设不带 tdh：chengdu/sbr 解析与默认值保持不变；带 tdh 键被拒', () => {
    expect(parseMahjongRules(undefined)).toEqual(JSON.parse(JSON.stringify(DEFAULT_CHENGDU_RULES)));
    expect(parseMahjongRules({ preset: 'sbr' })).toEqual(JSON.parse(JSON.stringify(DEFAULT_SBR_RULES)));
    expect(parseMahjongRules({})).toEqual(JSON.parse(JSON.stringify(DEFAULT_CHENGDU_RULES)));
    expect(() => parseMahjongRules({ tdh: {} })).toThrow(ProtocolError);
    expect(() => parseMahjongRules({ preset: 'chengdu', tdh: {} })).toThrow(ProtocolError);
    expect(() => parseMahjongRules({ preset: 'sbr', tdh: {} })).toThrow(ProtocolError);
    expect(() => tdhRulesOf(DEFAULT_CHENGDU_RULES)).toThrow(ProtocolError);
    expect(parseMahjongRules(DEFAULT_TUIDAOHU_RULES_INPUT)).toEqual(JSON.parse(JSON.stringify(DEFAULT_TUIDAOHU_RULES)));
    expect(parseMahjongRulesSnapshot(DEFAULT_TUIDAOHU_RULES)).toEqual(JSON.parse(JSON.stringify(DEFAULT_TUIDAOHU_RULES)));
    expect(() => parseMahjongRules(DEFAULT_TUIDAOHU_RULES)).toThrow(ProtocolError);
  });
});
