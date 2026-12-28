import { describe, expect, it } from 'vitest';
import {
  countTiles,
  decodeMahjongHand,
  encodeMahjongHand,
  isSichuanTile,
  isTile,
  MAHJONG_TILE_TYPES,
  MAHJONG_TILE_TYPES_ALL,
  tileFromType,
  tileLabel,
  tileType,
  type Tile,
} from './tile';
import {
  DEFAULT_TUIDAOHU_RULES,
  parseMahjongRules,
} from './rules';
import { mahjongRulesClientView, MAHJONG_RULES_CLIENT_KEYS } from './client-view';
import { buildMahjongRuleSummary, buildMahjongRuleSummaryCompact, MAHJONG_TDH_RULE_SUMMARY } from './rule-summary';

const t = (s: 0 | 1 | 2 | 3 | 4, r: number): Tile => ({ s, r });

describe('Tile 34 牌扩展（27 位四川保持）', () => {
  it('isTile 接受 34 牌并拒绝越界；isSichuanTile 仅 0..2', () => {
    expect(MAHJONG_TILE_TYPES).toBe(27);
    expect(MAHJONG_TILE_TYPES_ALL).toBe(34);
    expect(isTile(t(3, 4))).toBe(true);
    expect(isTile(t(4, 3))).toBe(true);
    expect(isSichuanTile(t(3, 1))).toBe(false);
    expect(isSichuanTile(t(0, 1))).toBe(true);
    expect(isTile({ s: 5, r: 1 })).toBe(true);
    expect(isTile({ s: 5, r: 4 })).toBe(true);
    for (const bad of [
      t(3, 5),
      t(4, 4),
      { s: 5, r: 5 },
      { s: 5, r: 0 },
      { s: 0, r: 0 },
      { s: 0, r: 10 },
      null,
    ]) {
      expect(isTile(bad), JSON.stringify(bad)).toBe(false);
    }
  });

  it('tileType/tileFromType 0..33 往返；字牌排在最后；tileLabel', () => {
    for (let i = 0; i < 34; i += 1) {
      expect(tileType(tileFromType(i))).toBe(i);
    }
    expect(tileType(t(3, 1))).toBe(27);
    expect(tileType(t(3, 4))).toBe(30);
    expect(tileType(t(4, 1))).toBe(31);
    expect(tileType(t(4, 3))).toBe(33);
    expect(tileLabel(t(0, 1))).toBe('1万');
    expect(tileLabel(t(3, 1))).toBe('东');
    expect(tileLabel(t(4, 3))).toBe('白');
  });

  it('27 位编码默认不变；34 位按 tdh 往返；countTiles 越界抛错', () => {
    const suited = [t(0, 1), t(0, 1), t(1, 9), t(2, 5)];
    const twentySeven = encodeMahjongHand(suited);
    expect(twentySeven).toHaveLength(27);
    expect(decodeMahjongHand(twentySeven, 4)).toEqual(suited);
    const withHonors = [...suited, t(3, 1), t(4, 3), t(4, 3)];
    const thirtyFour = encodeMahjongHand(withHonors, 34);
    expect(thirtyFour).toHaveLength(34);
    expect(decodeMahjongHand(thirtyFour, 7, 34)).toEqual(withHonors);
    expect(() => encodeMahjongHand(withHonors)).toThrow(/exceeds/);
    expect(() => countTiles([t(3, 1)])).toThrow(/exceeds/);
    expect(countTiles(withHonors, 34)[27]).toBe(1);
    expect(() => decodeMahjongHand(thirtyFour, 7, 27)).toThrow(/27/);
  });
});

describe('推倒胡客户端规则视图与摘要', () => {
  it('client view：chengdu 键集不变；tuidaohu 带 tdh 对象', () => {
    const chengdu = mahjongRulesClientView(parseMahjongRules(undefined));
    expect(Object.keys(chengdu).sort()).toEqual([...MAHJONG_RULES_CLIENT_KEYS].sort());
    expect(chengdu).not.toHaveProperty('tdh');
    const tdh = mahjongRulesClientView(parseMahjongRules({ preset: 'tuidaohu' }));
    expect(tdh.tdh).toEqual(DEFAULT_TUIDAOHU_RULES.tdh);
  });

  it('summary：静态/动态/紧凑均覆盖 tdh', () => {
    expect(MAHJONG_TDH_RULE_SUMMARY).toContain('136 张');
    expect(MAHJONG_TDH_RULE_SUMMARY).toContain('广东推倒胡');
    expect(buildMahjongRuleSummary(undefined, 'tdh')).toBe(MAHJONG_TDH_RULE_SUMMARY);
    const dynamic = buildMahjongRuleSummary(
      mahjongRulesClientView(parseMahjongRules({ preset: 'tuidaohu', tdh: { allowChi: true } })),
      'tdh',
    );
    expect(dynamic).toContain('允许下家吃');
    expect(dynamic).toContain('牌型倍数');
    expect(buildMahjongRuleSummaryCompact(undefined, 'tdh')).toContain('广东推倒胡');
  });
});
