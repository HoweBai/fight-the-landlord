import { describe, expect, it } from 'vitest';
import type { MahjongRulesConfig, Tile } from '@fight-the-landlord/protocol';
import { DEFAULT_CHENGDU_HZ_RULES, DEFAULT_CHENGDU_RULES, DEFAULT_TUIDAOHU_RULES, DEFAULT_SHANXI_RULES } from './rules';
import { createMahjongDeck, dealMahjong } from './deck';
import { createMahjongSession } from './session';
import { suitCounts, autoExchangePick } from './exchange';
import { autoLackSuit, presentSuits } from './lack';
import { tingResult, tingTiles } from './ting';
import {
  RED_DRAGON_TILE,
  allowedSubstituteTypes,
  deckTilesForRules,
  hzRulesOf,
  isWildcardTile,
  splitWildcards,
  wallSizeForRules,
  wildcardTileOf,
} from './wildcard';
import { DEFAULT_CHENGDU_HZ_RULES_INPUT } from './rules';

const rd: Tile = { s: 4, r: 1 };
const t = (s: 0 | 1 | 2, r: number): Tile => ({ s, r });

describe('wildcard.ts 红中牌规则 helpers', () => {
  it('hzRulesOf/wildcardTileOf/isWildcardTile', () => {
    expect(hzRulesOf(DEFAULT_CHENGDU_RULES)).toBeNull();
    expect(wildcardTileOf(DEFAULT_CHENGDU_RULES)).toBeNull();
    expect(isWildcardTile(rd, DEFAULT_CHENGDU_RULES)).toBe(false);

    const hz = hzRulesOf(DEFAULT_CHENGDU_HZ_RULES);
    expect(hz).toEqual(DEFAULT_CHENGDU_HZ_RULES.hz);
    expect(wildcardTileOf(DEFAULT_CHENGDU_HZ_RULES)).toEqual(RED_DRAGON_TILE);
    expect(isWildcardTile(rd, DEFAULT_CHENGDU_HZ_RULES)).toBe(true);
    expect(isWildcardTile({ s: 4, r: 2 }, DEFAULT_CHENGDU_HZ_RULES)).toBe(false);
    expect(isWildcardTile(t(0, 1), DEFAULT_CHENGDU_HZ_RULES)).toBe(false);
  });

  it('splitWildcards 拆分天然牌与红中数', () => {
    const tiles = [rd, t(0, 1), rd, t(1, 5)];
    expect(splitWildcards(tiles, DEFAULT_CHENGDU_HZ_RULES)).toEqual({
      natural: [t(0, 1), t(1, 5)],
      wildcardCount: 2,
    });
    expect(splitWildcards(tiles, DEFAULT_CHENGDU_RULES)).toEqual({
      natural: tiles,
      wildcardCount: 0,
    });
  });

  it('allowedSubstituteTypes：非缺门 18 型；substituteLackSuit=true 扩为 27 型', () => {
    const base = allowedSubstituteTypes(1, DEFAULT_CHENGDU_HZ_RULES);
    expect(base).toHaveLength(18);
    expect(base.every((type) => Math.floor(type / 9) !== 1)).toBe(true);
    const rules: MahjongRulesConfig = {
      ...DEFAULT_CHENGDU_HZ_RULES,
      hz: {
        ...DEFAULT_CHENGDU_HZ_RULES.hz!,
        wildcard: { ...DEFAULT_CHENGDU_HZ_RULES.hz!.wildcard, substituteLackSuit: true },
      },
    };
    expect(allowedSubstituteTypes(1, rules)).toHaveLength(27);
    expect(allowedSubstituteTypes(1, DEFAULT_CHENGDU_RULES)).toEqual([]);
  });

  it('牌堆长度与红中数量', () => {
    expect(wallSizeForRules(DEFAULT_CHENGDU_RULES)).toBe(108);
    expect(wallSizeForRules(DEFAULT_CHENGDU_HZ_RULES)).toBe(112);
    expect(deckTilesForRules(DEFAULT_CHENGDU_RULES)).toHaveLength(108);
    const hzDeck = deckTilesForRules(DEFAULT_CHENGDU_HZ_RULES);
    expect(hzDeck).toHaveLength(112);
    expect(hzDeck.filter((x) => x.s === 4 && x.r === 1)).toHaveLength(4);
  });
});

describe('deck/session 红中骨架', () => {
  it('dealMahjong：hz 规则 4×13 + 60 牌墙；testWall 长度 112/108 校验', () => {
    const hz = dealMahjong(() => 0.5, undefined, DEFAULT_CHENGDU_HZ_RULES);
    expect(hz.hands.map((h) => h.length)).toEqual([13, 13, 13, 13]);
    expect(hz.wall).toHaveLength(60);
    const all = [...hz.hands.flat(), ...hz.wall];
    expect(all.filter((x) => x.s === 4 && x.r === 1)).toHaveLength(4);

    const normal = dealMahjong(() => 0.5);
    expect(normal.wall).toHaveLength(56);

    const hzWall = deckTilesForRules(DEFAULT_CHENGDU_HZ_RULES);
    expect(dealMahjong(() => 0.5, hzWall, DEFAULT_CHENGDU_HZ_RULES).wall).toHaveLength(60);
    expect(() => dealMahjong(() => 0.5, createMahjongDeck(), DEFAULT_CHENGDU_HZ_RULES)).toThrow(
      /112/,
    );
    expect(() => dealMahjong(() => 0.5, hzWall, DEFAULT_CHENGDU_RULES)).toThrow(/108/);
  });

  it('createMahjongSession：红中变体真实建局（112 张/60 牌墙）；错 preset 拒绝；普通变体不受影响', () => {
    const players = [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isBot: false }));
    for (const variant of ['xzdd_hz', 'xlch_hz'] as const) {
      const s = createMahjongSession({
        roomCode: 'H1',
        baseScore: 1,
        players,
        rules: DEFAULT_CHENGDU_HZ_RULES,
        variant,
        random: () => 0.5,
        testWall: deckTilesForRules(DEFAULT_CHENGDU_HZ_RULES),
      });
      expect(s.variant).toBe(variant);
      expect(s.wallCount).toBe(60);
      expect(s.players.map((p) => p.hand.length)).toEqual([13, 13, 13, 13]);
      expect(() =>
        createMahjongSession({
          roomCode: 'H2',
          baseScore: 1,
          players,
          rules: DEFAULT_CHENGDU_RULES,
          variant,
          random: () => 0.5,
          testWall: createMahjongDeck(),
        }),
      ).toThrow();
    }
    const normal = createMahjongSession({
      roomCode: 'N1',
      baseScore: 1,
      players,
      rules: DEFAULT_CHENGDU_RULES,
      random: () => 0.5,
      testWall: createMahjongDeck(),
    });
    expect(normal.wallCount).toBe(56);
    // 普通四川规则配 chengdu_hz 预设也拒绝
    expect(() =>
      createMahjongSession({
        roomCode: 'N2',
        baseScore: 1,
        players,
        rules: DEFAULT_CHENGDU_HZ_RULES_INPUT,
        variant: 'xzdd',
        random: () => 0.5,
      }),
    ).toThrow();
  });
});

describe('exchange/lack/ting 红中安全', () => {
  it('suitCounts 忽略红中；presentSuits/autoLackSuit/autoExchangePick 不越界', () => {
    const hand = [rd, rd, t(0, 1), t(0, 2), t(0, 3), t(1, 4), t(1, 5), t(1, 6), t(2, 7), t(2, 8), t(2, 9), rd, rd];
    expect(suitCounts(hand)).toEqual([3, 3, 3]);
    expect(presentSuits(hand)).toEqual([0, 1, 2]);
    expect(autoLackSuit(hand)).toBe(0);
    expect(autoLackSuit([rd, t(0, 1), t(0, 2), t(0, 3)])).not.toBe(0);
    const pick = autoExchangePick(hand);
    expect(pick).toHaveLength(3);
    expect(pick.every((x) => x.s <= 2)).toBe(true);
    expect(new Set(pick.map((x) => x.s)).size).toBe(1);
  });

  it('缺门红中手牌 ting 返回空；非缺门红中手牌可正常听牌', () => {
    const handWithLack = [rd, t(0, 1), t(0, 2), t(0, 3), t(1, 1), t(1, 2), t(1, 3), t(2, 1), t(2, 2), t(2, 3), t(0, 4), t(0, 5), t(0, 6)];
    expect(tingTiles(handWithLack, [], 2, DEFAULT_CHENGDU_HZ_RULES)).toEqual([]);
    expect(tingResult(handWithLack, [], 2, DEFAULT_CHENGDU_HZ_RULES)).toEqual({ tiles: [], maxFan: 0 });

    const handOk = [
      rd,
      t(0, 1), t(0, 2), t(0, 3),
      t(1, 1), t(1, 2), t(1, 3),
      t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8), t(0, 9),
    ];
    const r = tingResult(handOk, [], 2, DEFAULT_CHENGDU_HZ_RULES);
    expect(r.tiles.length).toBeGreaterThan(0);
  });
});


describe('tdh/sx deck 自洽（I2）', () => {
  it('136 张牌堆与 wallSizeForRules 一致且可发牌', () => {
    for (const rules of [DEFAULT_TUIDAOHU_RULES, DEFAULT_SHANXI_RULES] as const) {
      expect(wallSizeForRules(rules)).toBe(136);
      const deck = deckTilesForRules(rules);
      expect(deck).toHaveLength(136);
      expect(deck.filter((t) => t.s === 3)).toHaveLength(16);
      expect(deck.filter((t) => t.s === 4)).toHaveLength(12);
      const dealt = dealMahjong(() => 0.5, deck, rules);
      expect(dealt.hands.map((h) => h.length)).toEqual([13, 13, 13, 13]);
      expect(dealt.wall).toHaveLength(84);
    }
  });
});
