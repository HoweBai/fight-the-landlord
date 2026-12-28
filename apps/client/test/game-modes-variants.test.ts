/**
 * T25：麻将双卡数据层（血流成河 S3 客户端入口）。
 *
 * 本任务只做**数据 + 纯函数**：卡片表与规则文案按 variant 参数化。
 * lobby/store/game 的接线在 T26/T27 —— 这里刻意不挂载页面，不靠 `GAME_MODES`
 * 数据假绿（lobby 行为由 `lobby-modes.test.ts` 等既有契约继续守）。
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MODE_ID,
  GAME_MODES,
  findMode,
  findModeByKey,
  modeKeyOf,
  type GameModeKey,
} from '../src/gameModes';
import {
  GAME_META,
  MAHJONG_RULE_SUMMARY,
  MAHJONG_XLCH_RULE_SUMMARY,
  MAHJONG_XZDD_HZ_RULE_SUMMARY,
  MAHJONG_XLCH_HZ_RULE_SUMMARY,
  MAHJONG_TDH_RULE_SUMMARY,
} from '@fight-the-landlord/protocol';

const MAHJONG = GAME_META.mahjong.id;

describe('T25 麻将双卡：卡片身份与复合键', () => {
  it('modeKeyOf：非麻将 = id；麻将 = mahjong:<variant>；全部键唯一', () => {
    const keys = GAME_MODES.map((m) => modeKeyOf(m));
    // 顺序是数据契约的一部分（xzdd 在 xlch 前 ⇒ findMode('mahjong') 返回血战卡）。
    expect(keys).toEqual(['doudizhu', 'mahjong:xzdd', 'mahjong:xlch', 'mahjong:xzdd_hz', 'mahjong:xlch_hz', 'mahjong:tdh', 'mahjong:sx', 'mahjong:ermj', 'paodekuai']);
    expect(new Set(keys).size, '卡片键不得重复（复合键的核心判据）').toBe(GAME_MODES.length);
    // store 形态（activeMode + activeVariant）：同一函数服务 T27 的 activeModeKey getter。
    expect(modeKeyOf({ id: 'mahjong', variant: 'xlch' })).toBe('mahjong:xlch');
    expect(modeKeyOf({ id: 'mahjong', variant: 'xzdd_hz' })).toBe('mahjong:xzdd_hz');
    expect(modeKeyOf({ id: 'mahjong', variant: 'xlch_hz' })).toBe('mahjong:xlch_hz');
    expect(modeKeyOf({ id: 'mahjong', variant: 'tdh' })).toBe('mahjong:tdh');
    expect(modeKeyOf({ id: 'mahjong', variant: 'sx' })).toBe('mahjong:sx');
    expect(modeKeyOf({ id: 'doudizhu' })).toBe('doudizhu');
    // 防御：麻将缺 variant ⇒ 回落 xzdd（全局缺省约定；永远给复合键）。
    expect(modeKeyOf({ id: 'mahjong' })).toBe('mahjong:xzdd');
  });

  it('GameModeKey 复合键联合覆盖八张卡（类型层由 vue-tsc 检查）', () => {
    const typed: GameModeKey[] = ['doudizhu', 'paodekuai', 'mahjong:xzdd', 'mahjong:xlch', 'mahjong:xzdd_hz', 'mahjong:xlch_hz', 'mahjong:tdh', 'mahjong:sx', 'mahjong:ermj'];
    expect(typed).toHaveLength(GAME_MODES.length);
  });

  it('负例（@ts-expect-error ⇒ vue-tsc 闸）：非法卡片键在类型层不可赋值', () => {
    // 运行时只是字符串赋值（类型擦除）；「拒绝」由 vue-tsc 检查 ——
    // 若 `GAME_META` 的 id 被拓宽回 GameType（键联合退化成「三玩法 × 两变体 + 裸 id」），
    // 下面三条指令会「未使用」（TS2578）⇒ `pnpm -C apps/client run lint` 直接红。
    // @ts-expect-error 裸 'mahjong' 不是卡片键（身份 = (id, variant)）
    const bareMahjong: GameModeKey = 'mahjong';
    // @ts-expect-error 非麻将条目没有 xlch 变体
    const doudizhuXlch: GameModeKey = 'doudizhu:xlch';
    // @ts-expect-error 非麻将条目没有 xzdd 变体
    const paodekuaiXzdd: GameModeKey = 'paodekuai:xzdd';
    expect([bareMahjong, doudizhuXlch, paodekuaiXzdd]).toEqual([
      'mahjong',
      'doudizhu:xlch',
      'paodekuai:xzdd',
    ]);
  });

  it('麻将拆成七条卡：同 id、key 唯一、名称各就位', () => {
    const cards = GAME_MODES.filter((m) => m.id === MAHJONG);
    expect(cards, '麻将必须是七条卡（血战 + 血流 + 红中血战 + 红中血流 + 广东推倒胡 + 山西麻将 + 二人麻将）').toHaveLength(7);
    expect(cards.map((m) => modeKeyOf(m))).toEqual(['mahjong:xzdd', 'mahjong:xlch', 'mahjong:xzdd_hz', 'mahjong:xlch_hz', 'mahjong:tdh', 'mahjong:sx', 'mahjong:ermj']);
    expect(cards.map((m) => m.name)).toEqual(['四川麻将·血战到底', '四川麻将·血流成河', '四川麻将·红中血战', '四川麻将·红中血流', '广东推倒胡', '山西麻将', '二人麻将']);
    for (const card of cards) {
      // `as const` 条目只含实际写出的键：每条都显式写 icon（P0 图标素材文件名）。
      expect(card.icon, '每条都要显式写 icon 键').toMatch(/^mode-[a-z0-9-]+\.png$/);
      expect(card.description.length).toBeGreaterThan(100);
      expect(card.tagline.length).toBeGreaterThan(0);
    }
    const xzdd = findModeByKey('mahjong:xzdd')!;
    const xlch = findModeByKey('mahjong:xlch')!;
    expect(xzdd.variant).toBe('xzdd');
    expect(xlch.variant).toBe('xlch');
    expect(findModeByKey('mahjong:xzdd_hz')?.variant).toBe('xzdd_hz');
    expect(findModeByKey('mahjong:xlch_hz')?.variant).toBe('xlch_hz');
    expect(findModeByKey('mahjong:tdh')?.variant).toBe('tdh');
    expect(findModeByKey('mahjong:sx')?.variant).toBe('sx');
  });

  it('findModeByKey：复合键精确命中；裸 mahjong / 未知键 ⇒ undefined', () => {
    for (const mode of GAME_MODES) {
      expect(findModeByKey(modeKeyOf(mode)), `key = ${modeKeyOf(mode)}`).toMatchObject({
        id: mode.id,
        name: mode.name,
      });
    }
    expect(findModeByKey('mahjong:xzdd')?.name).toBe('四川麻将·血战到底');
    expect(findModeByKey('mahjong:xlch')?.name).toBe('四川麻将·血流成河');
    expect(findModeByKey('mahjong:xzdd_hz')?.name).toBe('四川麻将·红中血战');
    expect(findModeByKey('mahjong:xlch_hz')?.name).toBe('四川麻将·红中血流');
    expect(findModeByKey('mahjong:tdh')?.name).toBe('广东推倒胡');
    expect(findModeByKey('mahjong:sx')?.name).toBe('山西麻将');
    expect(findModeByKey('mahjong:sx')?.variant).toBe('sx');
    expect(findModeByKey('mahjong'), '裸 mahjong 不是合法卡片键（身份 = (id, variant)）').toBeUndefined();
    expect(findModeByKey('mahjong:xx')).toBeUndefined();
    expect(findModeByKey('nope')).toBeUndefined();
  });

  it('findMode 保留按 GameType 的辅助：麻将返回首条（xzdd），供历史页使用', () => {
    expect(findMode('mahjong')?.variant).toBe('xzdd');
    expect(findMode('doudizhu')?.name).toBe('斗地主');
    expect(findMode('paodekuai')?.name).toBe('跑得快');
    expect(findMode('nope')).toBeUndefined();
    expect(DEFAULT_MODE_ID).toBe('doudizhu');
  });
});

describe('T25 麻将双卡：按变体的规则文案', () => {
  it('xlch 卡文案：血流关键词在场，且 = protocol 静态血流版', () => {
    const xlch = findModeByKey('mahjong:xlch')!;
    for (const keyword of ['血流成河', '冻结手牌', '只能打摸牌', '只能打出刚摸的这张', '多次胡', '牌墙摸完']) {
      expect(xlch.description, `xlch 卡文案缺「${keyword}」`).toContain(keyword);
    }
    expect(xlch.description).toBe(MAHJONG_XLCH_RULE_SUMMARY);
    expect(xlch.tagline).toContain('多次胡');
  });

  it('xzdd 卡文案：血战口径 + 静态版逐字不变；矛盾句「一家胡牌后不离场」已修', () => {
    const xzdd = findModeByKey('mahjong:xzdd')!;
    expect(xzdd.description).toBe(MAHJONG_RULE_SUMMARY);
    expect(xzdd.description).toContain('【血战到底】');
    expect(xzdd.description).toContain('一家胡牌后退场');
    expect(xzdd.description).not.toContain('一家胡牌后不离场');
    expect(xzdd.description).not.toContain('【血流成河】');
  });

  it('tdh 卡文案：广东推倒胡口径 + 静态版', () => {
    const tdh = findModeByKey('mahjong:tdh')!;
    for (const keyword of ['广东推倒胡', '136 张', '不能吃', '抢补杠胡', '底分 × 牌型最大倍数']) {
      expect(tdh.description, keyword).toContain(keyword);
    }
    expect(tdh.description).toBe(MAHJONG_TDH_RULE_SUMMARY);
    expect(tdh.tagline).toContain('倍数');
  });
});


describe('T25 红中玩法卡片', () => {
  it('红中卡文案与静态摘要', () => {
    const xzddHz = findModeByKey('mahjong:xzdd_hz')!;
    const xlchHz = findModeByKey('mahjong:xlch_hz')!;
    expect(xzddHz.description).toBe(MAHJONG_XZDD_HZ_RULE_SUMMARY);
    expect(xlchHz.description).toBe(MAHJONG_XLCH_HZ_RULE_SUMMARY);
    expect(xzddHz.description).toContain('112 张');
    expect(xzddHz.description).toContain('红中');
    expect(xlchHz.description).toContain('血流成河');
    expect(xzddHz.tagline).toContain('红中');
    expect(xlchHz.tagline).toContain('胡后不退场');
    expect(xzddHz.theme).toBe('xzdd_hz');
    expect(xlchHz.theme).toBe('xlch_hz');
  });
});
