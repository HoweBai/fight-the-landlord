import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ERMJ_RULES_CONFIG,
  tileType,
  type ErmjRulesConfig,
  type MahjongMeldView,
  type Tile,
} from '@fight-the-landlord/protocol';
import {
  ERMJ_FAN_KEYS,
  ERMJ_FAN_LABELS,
  ERMJ_FAN_VALUES,
  ERMJ_SEATS,
  ERMJ_TILE_TYPES,
  ERMJ_WALL_AFTER_DEAL,
  ERMJ_WALL_SIZE,
  applyErmjExclusions,
  canErmjHu,
  computeErmjFanHits,
  createErmjDeck,
  dealErmj,
  ermjHuDecompositions,
  ermjStandardDecompositions,
  ermjTingResult,
  ermjTingTiles,
  isErmjJiuLianBaoDeng,
  isErmjLianQiDui,
  isErmjSevenPairs,
  scoreErmjBestHand,
  type ErmjFanKey,
  type ErmjWinKind,
} from './index';

const w = (r: number): Tile => ({ s: 0, r });
const f = (r: number): Tile => ({ s: 3, r }); // 1东 2南 3西 4北
const j = (r: number): Tile => ({ s: 4, r }); // 1中 2发 3白
const rep = (t: Tile, n: number): Tile[] => Array.from({ length: n }, () => ({ ...t }));
const meld = (kind: MahjongMeldView['kind'], tiles: Tile[]): MahjongMeldView => ({ kind, tiles });

function score(
  hand: Tile[],
  opts: Partial<{
    melds: MahjongMeldView[];
    wonTile: Tile;
    winKind: ErmjWinKind;
    winAfterKong: boolean;
    haiDi: boolean;
    visibleTiles: Tile[];
    rules: ErmjRulesConfig;
  }> = {},
) {
  return scoreErmjBestHand({
    hand,
    melds: opts.melds ?? [],
    wonTile: opts.wonTile ?? hand[hand.length - 1]!,
    winKind: opts.winKind ?? 'discard',
    winAfterKong: opts.winAfterKong ?? false,
    haiDi: opts.haiDi ?? false,
    visibleTiles: opts.visibleTiles ?? [],
    rules: opts.rules ?? DEFAULT_ERMJ_RULES_CONFIG,
  });
}

function keysOf(hand: Tile[], opts: Parameters<typeof score>[1] = {}): ErmjFanKey[] {
  const r = score(hand, opts);
  if (!r) throw new Error('hand is not a valid win');
  return r.keys;
}

describe('ermj deck / deal', () => {
  it('64 张：万36 + 风16 + 箭12；仅 16 种合法牌型', () => {
    const deck = createErmjDeck();
    expect(deck).toHaveLength(64);
    expect(ERYMJ_LEN(deck)).toBe(16);
    const counts = new Map<number, number>();
    for (const t of deck) counts.set(tileType(t), (counts.get(tileType(t)) ?? 0) + 1);
    for (const type of ERMJ_TILE_TYPES) expect(counts.get(type)).toBe(4);
    expect(ERMJ_SEATS).toBe(2);
    expect(ERMJ_WALL_SIZE).toBe(64);
    expect(ERMJ_WALL_AFTER_DEAL).toBe(38);
  });

  it('发牌 13×2 + 墙 38；testWall 透传且顺序保留', () => {
    let seed = 7;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const deal = dealErmj(random);
    expect(deal.hands[0]).toHaveLength(13);
    expect(deal.hands[1]).toHaveLength(13);
    expect(deal.wall).toHaveLength(38);
    const all = [...deal.hands[0]!, ...deal.hands[1]!, ...deal.wall];
    expect(all).toHaveLength(64);
    const testWall = createErmjDeck().slice(0, 30);
    const fixed = dealErmj(random, testWall);
    expect(fixed.hands[0]).toEqual(testWall.slice(0, 13));
    expect(fixed.hands[1]).toEqual(testWall.slice(13, 26));
    expect(fixed.wall).toEqual(testWall.slice(26));
    expect(() => dealErmj(random, [w(1), w(2)])).toThrow();
    expect(() => dealErmj(random, Array.from({ length: 30 }, () => ({ s: 1, r: 1 })))).toThrow();
  });
});

function ERYMJ_LEN(deck: Tile[]): number {
  return new Set(deck.map((t) => tileType(t))).size;
}

describe('ermj 胡牌分解', () => {
  it('标准型/七对/连七对/九莲/非胡', () => {
    const std = [...rep(w(1), 1), ...rep(w(2), 1), ...rep(w(3), 1), ...rep(w(4), 1), ...rep(w(5), 1), ...rep(w(6), 1), ...rep(f(1), 3), ...rep(f(2), 3), ...rep(j(3), 2)];
    expect(ermjStandardDecompositions(std)).toHaveLength(1);
    expect(canErmjHu(std, [])).toBe(true);
    // 七对（4 张算两对）
    const qidui = [...rep(w(1), 4), ...rep(w(2), 2), ...rep(w(3), 2), ...rep(f(1), 2), ...rep(j(3), 2), ...rep(j(2), 2)];
    expect(qidui).toHaveLength(14);
    expect(isErmjSevenPairs(qidui)).toBe(true);
    expect(isErmjLianQiDui(qidui)).toBe(false);
    // 连七对 1-7 / 2-8 / 3-9
    for (const start of [1, 2, 3]) {
      const hand = Array.from({ length: 7 }, (_, i) => rep(w(start + i), 2)).flat();
      expect(isErmjLianQiDui(hand), `start ${start}`).toBe(true);
      expect(canErmjHu(hand)).toBe(true);
    }
    // 九莲
    const jl = [...rep(w(1), 3), w(2), w(3), w(4), w(5), w(5), w(6), w(7), w(8), ...rep(w(9), 3)];
    expect(isErmjJiuLianBaoDeng(jl)).toBe(true);
    expect(ermjHuDecompositions(jl).some((d) => d.special === 'jiuLian')).toBe(true);
    // 非胡
    const bad = [...rep(w(1), 3), ...rep(w(2), 3), ...rep(w(3), 3), ...rep(w(4), 3), w(5), w(7)];
    expect(canErmjHu(bad)).toBe(false);
    // 筒条混入直接非胡
    expect(canErmjHu([{ s: 1, r: 1 }, ...std.slice(1)])).toBe(false);
  });
});

interface Fixture {
  key: ErmjFanKey;
  hand: Tile[];
  opts?: Parameters<typeof score>[1];
}

const CASES: Fixture[] = [
  // 1 番
  { key: 'bianZhang', hand: [...rep(w(1), 1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), ...rep(f(1), 3), ...rep(j(1), 2)], opts: { wonTile: w(3) } },
  { key: 'kanZhang', hand: [w(2), w(3), w(4), w(6), w(7), w(8), ...rep(f(1), 3), ...rep(j(1), 3), ...rep(j(3), 2)], opts: { wonTile: w(3) } },
  { key: 'danDiaoJiang', hand: [w(1), w(2), w(3), w(4), w(5), w(6), ...rep(f(1), 3), ...rep(j(1), 3), ...rep(j(3), 2)], opts: { wonTile: j(3) } },
  { key: 'yaoJiuKe', hand: [...rep(w(1), 3), w(2), w(3), w(4), w(5), w(6), w(7), ...rep(w(9), 2), ...rep(f(1), 3)] },
  { key: 'mingGang', hand: [w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), ...rep(j(3), 2)], opts: { melds: [meld('gang', rep(f(1), 4))] } },
  { key: 'lianLiu', hand: [w(1), w(2), w(3), w(4), w(5), w(6), ...rep(f(1), 3), ...rep(j(1), 3), ...rep(j(3), 2)] },
  { key: 'ziMo', hand: [w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), ...rep(j(3), 2)], opts: { melds: [meld('peng', rep(f(1), 3))], winKind: 'selfDraw', wonTile: j(3) } },
  { key: 'laoShaoFu', hand: [w(1), w(2), w(3), w(7), w(8), w(9), ...rep(f(1), 3), ...rep(j(1), 3), ...rep(j(3), 2)] },
  { key: 'yiBanGao', hand: [w(1), w(2), w(3), w(1), w(2), w(3), w(4), w(5), w(6), ...rep(f(1), 3), ...rep(j(3), 2)] },
  // 2 番
  { key: 'siGuiYi', hand: [w(3), w(4), w(5), w(4), w(5), w(6), ...rep(f(1), 3), ...rep(j(1), 3), ...rep(w(5), 2)] },
  { key: 'menQianQing', hand: [w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), ...rep(f(1), 3), ...rep(j(3), 2)], opts: { wonTile: j(3) } },
  { key: 'shuangAnKe', hand: [...rep(f(1), 3), ...rep(f(2), 3), w(1), w(2), w(3), w(4), w(5), w(6), ...rep(j(3), 2)] },
  { key: 'jianKe', hand: [...rep(j(1), 3), w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), ...rep(j(3), 2)] },
  { key: 'anGang', hand: [w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), ...rep(j(3), 2)], opts: { melds: [meld('angang', rep(f(1), 4))] } },
  { key: 'duanYao', hand: [w(2), w(3), w(4), w(3), w(4), w(5), w(4), w(5), w(6), w(5), w(6), w(7), ...rep(w(8), 2)] },
  { key: 'buQiuRen', hand: [w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), ...rep(f(1), 3), ...rep(j(3), 2)], opts: { winKind: 'selfDraw', wonTile: j(3) } },
  { key: 'quanDaiYao', hand: [w(1), w(2), w(3), w(7), w(8), w(9), ...rep(f(1), 3), ...rep(j(1), 3), ...rep(w(9), 2)] },
  { key: 'huJueZhang', hand: [w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), ...rep(f(1), 3), ...rep(j(3), 2)], opts: { wonTile: j(3), visibleTiles: [j(3), j(3), j(3)] } },
  { key: 'shuangMingGang', hand: [w(1), w(2), w(3), w(4), w(5), w(6), ...rep(j(3), 2)], opts: { melds: [meld('gang', rep(f(1), 4)), meld('gang', rep(f(2), 4))] } },
  // 6 番
  { key: 'shuangAnGang', hand: [w(1), w(2), w(3), w(4), w(5), w(6), ...rep(j(3), 2)], opts: { melds: [meld('angang', rep(f(1), 4)), meld('angang', rep(f(2), 4))] } },
  { key: 'shuangJianKe', hand: [...rep(j(1), 3), ...rep(j(2), 3), w(1), w(2), w(3), w(4), w(5), w(6), ...rep(f(1), 2)] },
  { key: 'hunYiSe', hand: [w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), ...rep(f(1), 3), ...rep(j(3), 2)] },
  { key: 'pengPengHu', hand: [...rep(w(1), 3), ...rep(w(3), 3), ...rep(j(3), 2)], opts: { melds: [meld('peng', rep(f(1), 3)), meld('peng', rep(f(2), 3))] } },
  { key: 'quanQiuRen', hand: [...rep(j(3), 2)], opts: { wonTile: j(3), melds: [meld('chi', [w(1), w(2), w(3)]), meld('peng', rep(f(1), 3)), meld('peng', rep(f(2), 3)), meld('peng', rep(j(1), 3))] } },
  // 8 番
  { key: 'qiangGangHu', hand: [w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), ...rep(f(1), 3), ...rep(j(3), 2)], opts: { winKind: 'robKong', wonTile: j(3) } },
  { key: 'gangShangKaiHua', hand: [w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), ...rep(f(1), 3), ...rep(j(3), 2)], opts: { winKind: 'selfDraw', winAfterKong: true, wonTile: j(3) } },
  { key: 'haiDiLaoYue', hand: [w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), ...rep(f(1), 3), ...rep(j(3), 2)], opts: { haiDi: true, wonTile: j(3) } },
  // 12 番
  { key: 'sanFengKe', hand: [...rep(f(1), 3), ...rep(f(2), 3), ...rep(f(3), 3), w(1), w(2), w(3), ...rep(j(3), 2)] },
  { key: 'xiaoYuWu', hand: [w(1), w(2), w(3), w(1), w(2), w(3), w(2), w(3), w(4), w(2), w(3), w(4), ...rep(w(1), 2)] },
  { key: 'daYuWu', hand: [w(6), w(7), w(8), w(6), w(7), w(8), w(7), w(8), w(9), w(7), w(8), w(9), ...rep(w(9), 2)] },
  // 16 番
  { key: 'qingLong', hand: [w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), ...rep(f(1), 3), ...rep(j(3), 2)] },
  { key: 'sanAnKe', hand: [...rep(f(1), 3), ...rep(f(2), 3), ...rep(f(3), 3), w(1), w(2), w(3), ...rep(j(3), 2)] },
  { key: 'yiSeSanBuGao', hand: [w(1), w(2), w(3), w(2), w(3), w(4), w(3), w(4), w(5), ...rep(f(1), 3), ...rep(j(3), 2)] },
  // 24 番
  { key: 'qiDui', hand: [...rep(f(1), 2), ...rep(f(2), 2), ...rep(f(3), 2), ...rep(f(4), 2), ...rep(j(1), 2), ...rep(j(2), 2), ...rep(j(3), 2)] },
  { key: 'qingYiSe', hand: [w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), w(2), w(3), w(4), ...rep(w(5), 2)] },
  { key: 'yiSeSanTongShun', hand: [w(1), w(2), w(3), w(1), w(2), w(3), w(4), w(5), w(6), ...rep(j(3), 2)], opts: { melds: [meld('chi', [w(1), w(2), w(3)])] } },
  { key: 'yiSeSanJieGao', hand: [...rep(w(1), 3), ...rep(w(2), 3), ...rep(w(3), 3), ...rep(f(1), 3), ...rep(j(3), 2)] },
  // 32 番
  { key: 'hunYaoJiu', hand: [...rep(w(1), 3), ...rep(w(9), 3), ...rep(f(1), 3), ...rep(j(1), 3), ...rep(j(3), 2)] },
  { key: 'sanGang', hand: [w(1), w(2), w(3), ...rep(w(9), 2)], opts: { melds: [meld('gang', rep(f(1), 4)), meld('gang', rep(f(2), 4)), meld('gang', rep(j(1), 4))] } },
  { key: 'yiSeSiBuGao', hand: [w(1), w(2), w(3), w(2), w(3), w(4), w(3), w(4), w(5), w(4), w(5), w(6), ...rep(f(1), 2)] },
  // 48 番
  { key: 'yiSeSiTongShun', hand: [w(1), w(2), w(3), w(1), w(2), w(3), w(1), w(2), w(3), w(1), w(2), w(3), ...rep(f(1), 2)] },
  { key: 'yiSeSiJieGao', hand: [...rep(w(1), 3), ...rep(w(2), 3), ...rep(w(3), 3), ...rep(w(4), 3), ...rep(f(1), 2)] },
  // 64 番
  { key: 'ziYiSe', hand: [...rep(f(1), 2), ...rep(f(2), 2), ...rep(f(3), 2), ...rep(f(4), 2), ...rep(j(1), 2), ...rep(j(2), 2), ...rep(j(3), 2)] },
  { key: 'xiaoSiXi', hand: [...rep(f(1), 3), ...rep(f(2), 3), ...rep(f(3), 3), ...rep(f(4), 2), w(1), w(2), w(3)] },
  { key: 'xiaoSanYuan', hand: [...rep(j(1), 3), ...rep(j(2), 3), ...rep(j(3), 2), w(1), w(2), w(3), w(4), w(5), w(6)] },
  { key: 'siAnKe', hand: [...rep(f(1), 3), ...rep(f(2), 3), ...rep(f(3), 3), ...rep(f(4), 3), ...rep(j(3), 2)] },
  { key: 'yiSeShuangLongHui', hand: [w(1), w(2), w(3), w(1), w(2), w(3), w(7), w(8), w(9), w(7), w(8), w(9), ...rep(w(5), 2)] },
  // 88 番
  { key: 'daSiXi', hand: [...rep(f(1), 3), ...rep(f(2), 3), ...rep(f(3), 3), ...rep(f(4), 3), ...rep(j(3), 2)] },
  { key: 'daSanYuan', hand: [...rep(j(1), 3), ...rep(j(2), 3), ...rep(j(3), 3), w(1), w(2), w(3), ...rep(f(1), 2)] },
  { key: 'lianQiDui', hand: Array.from({ length: 7 }, (_, i) => rep(w(i + 1), 2)).flat() },
  { key: 'siGang', hand: [...rep(j(3), 2)], opts: { melds: [meld('angang', rep(f(1), 4)), meld('angang', rep(f(2), 4)), meld('angang', rep(f(3), 4)), meld('angang', rep(j(1), 4))] } },
  { key: 'jiuLianBaoDeng', hand: [...rep(w(1), 3), w(2), w(3), w(4), w(5), w(5), w(6), w(7), w(8), ...rep(w(9), 3)] },
];

describe('ermj 52 番种正例', () => {
  it('番表恰 52 项且每个 key 有标签/番值', () => {
    expect(ERMJ_FAN_KEYS).toHaveLength(52);
    for (const k of ERMJ_FAN_KEYS) {
      expect(ERMJ_FAN_LABELS[k]).toBeTruthy();
      expect(ERMJ_FAN_VALUES[k]).toBeGreaterThan(0);
    }
    expect(new Set(ERMJ_FAN_KEYS).size).toBe(52);
  });

  it('逐番种正例命中（52/52）', () => {
    expect(CASES).toHaveLength(52);
    const seen = new Set<ErmjFanKey>();
    for (const c of CASES) {
      seen.add(c.key);
      const keys = keysOf(c.hand, c.opts);
      expect(keys, `${c.key} 未命中；实际=${keys.join(',')}`).toContain(c.key);
    }
    expect(seen.size).toBe(52);
  });
});

describe('ermj 不计关系与反例', () => {
  it('不求人 剔除 门前清/自摸', () => {
    const keys = keysOf([w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), ...rep(f(1), 3), ...rep(j(3), 2)], { winKind: 'selfDraw', wonTile: j(3) });
    expect(keys).toContain('buQiuRen');
    expect(keys).not.toContain('ziMo');
    expect(keys).not.toContain('menQianQing');
  });

  it('大四喜 剔除 三风刻/碰碰胡/幺九刻', () => {
    const keys = keysOf([...rep(f(1), 3), ...rep(f(2), 3), ...rep(f(3), 3), ...rep(f(4), 3), ...rep(j(3), 2)]);
    expect(keys).toContain('daSiXi');
    expect(keys).not.toContain('sanFengKe');
    expect(keys).not.toContain('pengPengHu');
    expect(keys).not.toContain('yaoJiuKe');
  });

  it('连七对 剔除 清一色/七对；九莲 剔除 清一色', () => {
    const lian = keysOf(Array.from({ length: 7 }, (_, i) => rep(w(i + 1), 2)).flat());
    expect(lian).toContain('lianQiDui');
    expect(lian).not.toContain('qingYiSe');
    expect(lian).not.toContain('qiDui');
    const jiu = keysOf([...rep(w(1), 3), w(2), w(3), w(4), w(5), w(5), w(6), w(7), w(8), ...rep(w(9), 3)]);
    expect(jiu).toContain('jiuLianBaoDeng');
    expect(jiu).not.toContain('qingYiSe');
  });

  it('双明杠/双暗杠 剔除 明杠/暗杠/双暗刻；清龙 剔除 连六/老少副；一色四同顺 剔除 三同顺/一般高', () => {
    const m2 = keysOf([w(1), w(2), w(3), w(4), w(5), w(6), ...rep(j(3), 2)], { melds: [meld('gang', rep(f(1), 4)), meld('gang', rep(f(2), 4))] });
    expect(m2).toContain('shuangMingGang');
    expect(m2).not.toContain('mingGang');
    const a2 = keysOf([w(1), w(2), w(3), w(4), w(5), w(6), ...rep(j(3), 2)], { melds: [meld('angang', rep(f(1), 4)), meld('angang', rep(f(2), 4))] });
    expect(a2).toContain('shuangAnGang');
    expect(a2).not.toContain('anGang');
    expect(a2).not.toContain('shuangAnKe');
    const ql = keysOf([w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), ...rep(f(1), 3), ...rep(j(3), 2)]);
    expect(ql).toContain('qingLong');
    expect(ql).not.toContain('lianLiu');
    expect(ql).not.toContain('laoShaoFu');
    const s4 = keysOf([w(1), w(2), w(3), w(1), w(2), w(3), w(1), w(2), w(3), w(1), w(2), w(3), ...rep(f(1), 2)]);
    expect(s4).toContain('yiSeSiTongShun');
    expect(s4).not.toContain('yiSeSanTongShun');
    expect(s4).not.toContain('yiBanGao');
  });

  it('反例：断幺 false / 清一色 false / 混一色 false / 字一色 false', () => {
    const notDuan = keysOf([...rep(w(1), 3), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), ...rep(f(1), 3)]);
    expect(notDuan).not.toContain('duanYao');
    const mixed = keysOf([w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), ...rep(f(1), 3), ...rep(j(3), 2)]);
    expect(mixed).toContain('hunYiSe');
    expect(mixed).not.toContain('qingYiSe');
    expect(mixed).not.toContain('ziYiSe');
  });

  it('七对 不计单吊将；抢杠胡 不计胡绝张与海底', () => {
    const q = keysOf([...rep(f(1), 2), ...rep(f(2), 2), ...rep(f(3), 2), ...rep(f(4), 2), ...rep(j(1), 2), ...rep(j(2), 2), ...rep(j(3), 2)], { wonTile: j(3) });
    expect(q).toContain('qiDui');
    expect(q).not.toContain('danDiaoJiang');
    const rob = keysOf([w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), ...rep(f(1), 3), ...rep(j(3), 2)], { winKind: 'robKong', wonTile: j(3), visibleTiles: [j(3), j(3), j(3)], haiDi: true });
    expect(rob).toContain('qiangGangHu');
    expect(rob).not.toContain('huJueZhang');
    expect(rob).not.toContain('haiDiLaoYue');
  });

  it('applyErmjExclusions 直接校验大三元/小三元', () => {
    const hits = new Set<ErmjFanKey>(['daSanYuan', 'shuangJianKe', 'jianKe']);
    expect([...applyErmjExclusions(hits)].sort()).toEqual(['daSanYuan']);
  });
});

describe('ermj 计分：封顶 / 听牌', () => {
  it('F_actual 与 cappedFan、items 不截断', () => {
    const hand = [...rep(f(1), 3), ...rep(f(2), 3), ...rep(f(3), 3), ...rep(f(4), 3), ...rep(j(3), 2)];
    const r = score(hand, { rules: { ...DEFAULT_ERMJ_RULES_CONFIG, fanCap: 10 } });
    expect(r).not.toBeNull();
    expect(r!.fan).toBeGreaterThan(10);
    expect(r!.cappedFan).toBe(10);
    expect(r!.items.some((i) => i.startsWith('大四喜×88'))).toBe(true);
    expect(r!.keys[0]).toBe('daSiXi');
    expect(r!.items[0]).toBe('大四喜×88');
  });

  it('听牌枚举与 maxFan（结构番、按 fanCap 截断、不按门槛过滤）', () => {
    // 123456789万 + 东东东 + 白 听 白（单吊）→ 听 白；也可能其他？用简单手牌
    const hand = [w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), ...rep(f(1), 3), j(3)];
    const tiles = ermjTingTiles(hand, []);
    expect(tiles.some((t) => tileType(t) === tileType(j(3)))).toBe(true);
    expect(tiles.length).toBeGreaterThan(0);
    const res = ermjTingResult(hand, [], { ...DEFAULT_ERMJ_RULES_CONFIG, fanCap: 16, minFanToHu: 88 });
    expect(res.tiles.length).toBeGreaterThan(0);
    expect(res.maxFan).toBeLessThanOrEqual(16);
    expect(res.maxFan).toBeGreaterThan(0);
  });

  it('胡绝张：明示牌 3 张才算；2 张不计', () => {
    const hand = [w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), ...rep(f(1), 3), ...rep(j(3), 2)];
    expect(score(hand, { wonTile: j(3), visibleTiles: [j(3), j(3), j(3)] })!.keys).toContain('huJueZhang');
    expect(score(hand, { wonTile: j(3), visibleTiles: [j(3), j(3)] })!.keys).not.toContain('huJueZhang');
  });
});

void computeErmjFanHits;

describe('代码审查修复：暗刻口径 / 连七对与九莲分解 / 不计关系不级联 / 听牌结构番', () => {
  it('点炮/抢杠补成刻子按明刻计（不计入暗刻）：三暗刻+碰碰胡，而非四暗刻', () => {
    const hand = [
      ...rep(w(1), 3), ...rep(w(2), 3), ...rep(w(3), 3),
      ...rep(f(1), 2), ...rep(f(2), 2), f(2),
    ];
    const discardKeys = keysOf(hand, { winKind: 'discard', wonTile: f(2) });
    expect(discardKeys).not.toContain('siAnKe');
    expect(discardKeys).toContain('sanAnKe');
    expect(discardKeys).toContain('pengPengHu');
    expect(discardKeys).toContain('hunYiSe');

    const robKeys = keysOf(hand, { winKind: 'robKong', wonTile: f(2) });
    expect(robKeys).not.toContain('siAnKe');
    expect(robKeys).toContain('sanAnKe');
    expect(robKeys).toContain('qiangGangHu');

    // 自摸同一手牌：刻子仍是暗刻 ⇒ 四暗刻（排除碰碰胡/三暗刻/不求人），自摸独立保留
    const selfKeys = keysOf(hand, { winKind: 'selfDraw', wonTile: f(2) });
    expect(selfKeys).toContain('siAnKe');
    expect(selfKeys).not.toContain('pengPengHu');
    expect(selfKeys).not.toContain('sanAnKe');
    expect(selfKeys).not.toContain('buQiuRen');
    expect(selfKeys).toContain('ziMo');
  });

  it('连七对：独立七对族分解，不带顺子番（连六/一般高）', () => {
    const lian = Array.from({ length: 7 }, (_, i) => rep(w(i + 1), 2)).flat();
    const r = score(lian, { winKind: 'discard', wonTile: w(7) });
    expect(r).not.toBeNull();
    expect(r!.keys).toEqual(['lianQiDui', 'menQianQing']);
    expect(r!.fan).toBe(88 + 2);
  });

  it('九莲宝灯自摸：不计不求人但保留自摸 + 不计关系不级联', () => {
    const jiu = [...rep(w(1), 3), w(2), w(3), w(4), w(5), w(5), w(6), w(7), w(8), ...rep(w(9), 3)];
    const keys = keysOf(jiu, { winKind: 'selfDraw', wonTile: w(9) });
    expect(keys).toContain('jiuLianBaoDeng');
    expect(keys).toContain('ziMo');
    expect(keys).not.toContain('buQiuRen');
    expect(keys).not.toContain('menQianQing');
    expect(keys).not.toContain('qingYiSe');
  });

  it('applyErmjExclusions：被排除番种不再级联排除（不求人被连七对排除 ⇒ 自摸保留）', () => {
    const hits = new Set<ErmjFanKey>(['lianQiDui', 'buQiuRen', 'ziMo', 'qingYiSe']);
    expect([...applyErmjExclusions(hits)].sort()).toEqual(['lianQiDui', 'ziMo']);
    const alone = new Set<ErmjFanKey>(['buQiuRen', 'ziMo', 'menQianQing']);
    expect([...applyErmjExclusions(alone)].sort()).toEqual(['buQiuRen']);
    // 同番值排除（2 番→2 番）与集合插入顺序无关
    const equalOrder = new Set<ErmjFanKey>(['menQianQing', 'buQiuRen']);
    expect([...applyErmjExclusions(equalOrder)]).toEqual(['buQiuRen']);
  });

  it('听牌 maxFan 只计结构番（剔除与和牌张相关的边张/坎张/单吊将）', () => {
    const hand = [w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), ...rep(f(1), 3), j(3)];
    const res = ermjTingResult(hand, [], DEFAULT_ERMJ_RULES_CONFIG);
    expect(res.tiles.some((t) => tileType(t) === tileType(j(3)))).toBe(true);
    // 清龙 16 + 混一色 6 + 幺九刻 1 = 23（不含单吊将 1 / 门前清）
    expect(res.maxFan).toBe(23);
  });
});
