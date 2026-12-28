import { describe, expect, it } from 'vitest';
import {
  assertMahjongRulesVariant,
  DEFAULT_CHENGDU_HZ_RULES_INPUT,
  parseMahjongRulesSnapshot,
} from '@fight-the-landlord/protocol';
import { hzRulesInput } from '../src/slices/slice-42-mahjong-hz';

describe('slice-42 hzRulesInput 规则夹具', () => {
  it('深拷贝 chengdu_hz 默认规则并切换 hz.hongzhong.exchangeable', () => {
    const on = hzRulesInput(true);
    const parsedOn = parseMahjongRulesSnapshot(on);
    expect(parsedOn.preset).toBe('chengdu_hz');
    expect(parsedOn.hz?.hongzhong.exchangeable).toBe(true);
    expect(parsedOn.hz?.hongzhong.discardable).toBe(true);
    expect(parsedOn.hz?.fan.goldenWaitMode).toBe('natural');
    assertMahjongRulesVariant('xzdd_hz', parsedOn);
    assertMahjongRulesVariant('xlch_hz', parsedOn);

    const off = hzRulesInput(false);
    const parsedOff = parseMahjongRulesSnapshot(off);
    expect(parsedOff.preset).toBe('chengdu_hz');
    expect(parsedOff.hz?.hongzhong.exchangeable).toBe(false);
    assertMahjongRulesVariant('xzdd_hz', parsedOff);
    assertMahjongRulesVariant('xlch_hz', parsedOff);
  });

  it('每次返回新引用且不修改冻结默认常量', () => {
    const a = hzRulesInput(true);
    const b = hzRulesInput(false);
    expect(a).not.toBe(b);
    expect(a.hz).not.toBe(b.hz);
    expect(a.hz).not.toBe(DEFAULT_CHENGDU_HZ_RULES_INPUT.hz);
    expect(a.hz!.hongzhong).not.toBe(DEFAULT_CHENGDU_HZ_RULES_INPUT.hz!.hongzhong);
    expect(DEFAULT_CHENGDU_HZ_RULES_INPUT.hz?.hongzhong.exchangeable).toBe(false);
  });
});
