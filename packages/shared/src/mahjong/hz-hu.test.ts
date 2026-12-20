import { describe, expect, it } from 'vitest';
import type { MahjongMeldView, Tile } from '@fight-the-landlord/protocol';
import { DEFAULT_CHENGDU_HZ_RULES, DEFAULT_CHENGDU_RULES } from './rules';
import {
  canHuShape,
  decompositionKey,
  decompositionTieKey,
  huDecompositions,
  standardDecompositions,
  type Decomposition,
  type HuWildcardOptions,
} from './hu';
import {
  effectiveMeldNumberCounts,
  effectiveMeldType,
  effectiveMeldWildcardCount,
  huWildcardOptionsOf,
  meldHasWildcardSubstitution,
} from './wildcard';

const RED: Tile = { s: 4, r: 1 };
const t = (s: 0 | 1 | 2, r: number): Tile => ({ s, r });

/** 牌面记号：`1m`=万、`1p`=筒、`1s`=条、`中`=红中；`111m` 表示三张 1m。 */
function H(spec: string): Tile[] {
  const out: Tile[] = [];
  const re = /([1-9]+)([mps])|中/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(spec)) !== null) {
    if (m[0] === '中') {
      out.push({ ...RED });
      continue;
    }
    const suit = m[2] === 'm' ? 0 : m[2] === 'p' ? 1 : 2;
    for (const ch of m[1]!) out.push({ s: suit as 0 | 1 | 2, r: Number(ch) });
  }
  return out;
}

const BASE: HuWildcardOptions = {
  wildcard: { ...RED },
  allowOverFour: true,
  substituteLackSuit: false,
  sevenPairsWithWildcard: true,
  wildcardRoot: false,
  wildcardLongQiDui: false,
};

function opts(patch: Partial<HuWildcardOptions> = {}): HuWildcardOptions {
  return { ...BASE, ...patch };
}

function typesOf(tiles: readonly Tile[]): number[] {
  return tiles.map((x) => x.s * 9 + (x.r - 1));
}

function effCount(d: Decomposition, type: number): number {
  return typesOf(d.effectiveHandTiles).filter((x) => x === type).length;
}

describe('wildcard.ts helpers（唯一真源）', () => {
  it('huWildcardOptionsOf：普通规则 null；hz 规则映射四组字段', () => {
    expect(huWildcardOptionsOf(DEFAULT_CHENGDU_RULES)).toBeNull();
    const def = huWildcardOptionsOf(DEFAULT_CHENGDU_HZ_RULES);
    expect(def).toEqual({
      wildcard: { s: 4, r: 1 },
      allowOverFour: true,
      substituteLackSuit: false,
      sevenPairsWithWildcard: true,
      wildcardRoot: false,
      wildcardLongQiDui: false,
    });
    const base = DEFAULT_CHENGDU_HZ_RULES.hz!;
    const custom = {
      ...DEFAULT_CHENGDU_HZ_RULES,
      hz: {
        ...base,
        wildcard: { ...base.wildcard, allowOverFour: false, substituteLackSuit: true },
        fan: {
          ...base.fan,
          sevenPairsWithWildcard: false,
          wildcardRoot: true,
          wildcardLongQiDui: true,
        },
      },
    };
    expect(huWildcardOptionsOf(custom)).toMatchObject({
      allowOverFour: false,
      substituteLackSuit: true,
      sevenPairsWithWildcard: false,
      wildcardRoot: true,
      wildcardLongQiDui: true,
    });
  });

  it('有效副露 helpers：有效类型/癞子数/有效数牌计数/异常值防御', () => {
    const normalPeng: MahjongMeldView = { kind: 'peng', tiles: [t(1, 5), t(1, 5), t(1, 5)] };
    const normalGang: MahjongMeldView = {
      kind: 'gang',
      tiles: [t(0, 1), t(0, 1), t(0, 1), t(0, 1)],
    };
    const wildPeng: MahjongMeldView = {
      kind: 'peng',
      tiles: [t(1, 5), t(1, 5), { ...RED }],
      effectiveType: 13,
      wildcardCount: 1,
    };
    const honorPeng: MahjongMeldView = {
      kind: 'peng',
      tiles: [{ ...RED }, { ...RED }, { ...RED }],
      effectiveType: 31,
      wildcardCount: 0,
    };
    expect(effectiveMeldType(normalPeng)).toBe(13);
    expect(effectiveMeldType(wildPeng)).toBe(13);
    expect(effectiveMeldType(honorPeng)).toBe(31);
    expect(effectiveMeldType({ kind: 'peng', tiles: [] })).toBe(-1);
    expect(effectiveMeldWildcardCount(wildPeng)).toBe(1);
    expect(effectiveMeldWildcardCount(normalPeng)).toBe(0);
    expect(meldHasWildcardSubstitution(wildPeng)).toBe(true);
    expect(meldHasWildcardSubstitution(normalPeng)).toBe(false);
    expect(meldHasWildcardSubstitution(honorPeng)).toBe(false);

    const counts = effectiveMeldNumberCounts([normalPeng, normalGang, wildPeng, honorPeng]);
    expect(counts[13]).toBe(3 + 3); // 普通碰 5p ×3 + 癞子碰有效 5p ×3
    expect(counts[0]).toBe(4); // 普通杠 1m ×4
    expect(counts.reduce((a, b) => a + b, 0)).toBe(10);
    // 异常副露：null/越界 effectiveType 走逐张 fallback / 忽略，不抛错不越界
    const weird = [
      { kind: 'peng', tiles: [t(0, 2), t(0, 2), t(0, 2)], effectiveType: null } as unknown as MahjongMeldView,
      { kind: 'peng', tiles: [t(0, 3), t(0, 3), t(0, 3)], effectiveType: 99 } as MahjongMeldView,
      { kind: 'peng', tiles: [], effectiveType: 1.5 } as unknown as MahjongMeldView,
    ];
    const weirdCounts = effectiveMeldNumberCounts(weird);
    expect(weirdCounts).toHaveLength(27);
    expect(weirdCounts[1]).toBe(3); // fallback 逐张
    expect(weirdCounts[2]).toBe(0); // 越界 99 忽略
    expect(weirdCounts.reduce((a, b) => a + b, 0)).toBe(3);
  });
});

describe('huDecompositions null 快路径 golden', () => {
  const multi = H('111222333444m55p');
  const multiEffective = [
    ...Array.from({ length: 3 }, () => t(0, 1)),
    ...Array.from({ length: 3 }, () => t(0, 2)),
    ...Array.from({ length: 3 }, () => t(0, 3)),
    ...Array.from({ length: 3 }, () => t(0, 4)),
    t(1, 5),
    t(1, 5),
  ];

  it('标准型多分解：输出顺序/sets 顺序/新字段默认值逐字保持', () => {
    const expected = [
      {
        sets: [
          { kind: 'triplet', start: 0 },
          { kind: 'triplet', start: 1 },
          { kind: 'triplet', start: 2 },
          { kind: 'triplet', start: 3 },
        ],
        pair: 13,
        sevenPairs: false,
        quadTypes: [],
        wildcardsUsed: 0,
        effectiveHandTiles: multiEffective,
        pairNaturalCount: 2,
        pairWildcards: 0,
      },
      {
        sets: [
          { kind: 'triplet', start: 0 },
          { kind: 'sequence', start: 1 },
          { kind: 'sequence', start: 1 },
          { kind: 'sequence', start: 1 },
        ],
        pair: 13,
        sevenPairs: false,
        quadTypes: [],
        wildcardsUsed: 0,
        effectiveHandTiles: multiEffective,
        pairNaturalCount: 2,
        pairWildcards: 0,
      },
      {
        sets: [
          { kind: 'sequence', start: 0 },
          { kind: 'sequence', start: 0 },
          { kind: 'sequence', start: 0 },
          { kind: 'triplet', start: 3 },
        ],
        pair: 13,
        sevenPairs: false,
        quadTypes: [],
        wildcardsUsed: 0,
        effectiveHandTiles: multiEffective,
        pairNaturalCount: 2,
        pairWildcards: 0,
      },
    ];
    expect(huDecompositions(multi, [], 2, null)).toEqual(expected);
    expect(standardDecompositions(multi, [])).toEqual(expected);
  });

  it('七对 golden 与 canHuShape(null)', () => {
    const hand = H('114477m225588p99p');
    const expected = [
      {
        sets: [],
        pair: -1,
        sevenPairs: true,
        quadTypes: [],
        wildcardsUsed: 0,
        effectiveHandTiles: [
          t(0, 1), t(0, 1), t(0, 4), t(0, 4), t(0, 7), t(0, 7),
          t(1, 2), t(1, 2), t(1, 5), t(1, 5), t(1, 8), t(1, 8), t(1, 9), t(1, 9),
        ],
        pairNaturalCount: 0,
        pairWildcards: 0,
      },
    ];
    expect(huDecompositions(hand, [], 2, null)).toEqual(expected);
    expect(canHuShape(hand, [], 2, null)).toBe(true);
    expect(canHuShape(H('123m'), [], 2, null)).toBe(false);
    expect(canHuShape(multi, [], 2, null)).toBe(true);
  });
});

describe('huDecompositions 红中癞子路径', () => {
  it('4 红中 + 10 天然：分解字段、有效手牌不含红中且按牌型升序、稳定排序/去重', () => {
    const hand = H('中中中中123456789m5p');
    const decomps = huDecompositions(hand, [], 2, opts());
    expect(decomps.length).toBeGreaterThan(0);
    for (const d of decomps) {
      expect(d.wildcardsUsed).toBe(4);
      expect(d.effectiveHandTiles).toHaveLength(14);
      expect(d.effectiveHandTiles.every((x) => x.s <= 2)).toBe(true);
      expect(typesOf(d.effectiveHandTiles)).toEqual([...typesOf(d.effectiveHandTiles)].sort((a, b) => a - b));
    }
    const keys = decomps.map((d) => decompositionKey(d));
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toEqual([...keys].sort());
    expect(huDecompositions(hand, [], 2, opts())).toEqual(decomps);
    expect(canHuShape(hand, [], 2, opts())).toBe(true);
  });

  it('天然缺门永远不能胡；substituteLackSuit 双向（false 无缺门有效牌，true 出现）', () => {
    const withLack = H('123m456m789m1s中中中中');
    expect(huDecompositions(withLack, [], 2, opts({ substituteLackSuit: false }))).toEqual([]);
    expect(huDecompositions(withLack, [], 2, opts({ substituteLackSuit: true }))).toEqual([]);

    const hand = H('中中中中123m456m789m5p');
    const off = huDecompositions(hand, [], 2, opts({ substituteLackSuit: false }));
    const on = huDecompositions(hand, [], 2, opts({ substituteLackSuit: true }));
    expect(off.length).toBeGreaterThan(0);
    expect(on.length).toBeGreaterThan(off.length);
    expect(off.every((d) => d.effectiveHandTiles.every((x) => x.s !== 2))).toBe(true);
    expect(on.some((d) => d.effectiveHandTiles.some((x) => x.s === 2))).toBe(true);
  });

  it('sevenPairsWithWildcard 双向：含红中七对受控；天然七对不受影响', () => {
    const hzPairs = H('112233m445566p中中');
    expect(huDecompositions(hzPairs, [], 2, opts({ sevenPairsWithWildcard: true })).some((d) => d.sevenPairs)).toBe(true);
    expect(huDecompositions(hzPairs, [], 2, opts({ sevenPairsWithWildcard: false })).some((d) => d.sevenPairs)).toBe(false);
    const natural = H('114477m225588p99p');
    expect(huDecompositions(natural, [], 2, opts({ sevenPairsWithWildcard: false })).some((d) => d.sevenPairs)).toBe(true);
    expect(huDecompositions(natural, [], 2, opts({ sevenPairsWithWildcard: true })).some((d) => d.sevenPairs)).toBe(true);
  });

  it('顺子红中补首/中/尾（含 2 红补尾部）与将牌三种构成', () => {
    // 首补：23m + 中 -> 123m；中补：13p + 中 -> 123p
    const headMid = H('99m23m13p456p789p中中');
    const hm = huDecompositions(headMid, [], 2, opts());
    expect(
      hm.some(
        (d) =>
          d.pair === 8 &&
          d.sets.some((s) => s.kind === 'sequence' && s.start === 0) &&
          d.sets.some((s) => s.kind === 'sequence' && s.start === 9) &&
          d.sets.some((s) => s.kind === 'sequence' && s.start === 12) &&
          d.sets.some((s) => s.kind === 'sequence' && s.start === 15),
      ),
    ).toBe(true);

    // 尾补 1 红：7p8p + 中 -> 789p
    const tail = H('456m789m456p99p78p中');
    const td = huDecompositions(tail, [], 2, opts());
    expect(
      td.some(
        (d) =>
          d.sets.some((s) => s.kind === 'sequence' && s.start === 3) &&
          d.sets.some((s) => s.kind === 'sequence' && s.start === 6) &&
          d.sets.some((s) => s.kind === 'sequence' && s.start === 12) &&
          d.sets.some((s) => s.kind === 'sequence' && s.start === 15),
      ),
    ).toBe(true);

    // 尾部 2 红：4m + 中中 -> 234m（f 位于顺子尾部；其余三组为筒顺子）
    const tail2 = H('4m123p456p789p99p中中');
    const t2 = huDecompositions(tail2, [], 2, opts());
    expect(
      t2.some(
        (d) =>
          d.pair === 17 &&
          d.sets.some((s) => s.kind === 'sequence' && s.start === 1) &&
          d.sets.some((s) => s.kind === 'sequence' && s.start === 9) &&
          d.sets.some((s) => s.kind === 'sequence' && s.start === 12) &&
          d.sets.some((s) => s.kind === 'sequence' && s.start === 15) &&
          d.effectiveHandTiles.filter((x) => x.s === 0 && x.r === 4).length >= 1,
      ),
    ).toBe(true);

    // 将牌 3 构成：2 天然 / 1 天然+1 红 / 2 红（4p×4 + 中 + 三组刻子）
    const pairSrc = H('111m222m333m4444p中');
    const pd = huDecompositions(pairSrc, [], 2, opts());
    const sameStructure = pd.filter(
      (d) =>
        d.pair === 12 && // 4p
        d.sets.length === 4 &&
        d.sets.some((s) => s.kind === 'triplet' && s.start === 12) &&
        d.sets.some((s) => s.kind === 'triplet' && s.start === 0) &&
        d.sets.some((s) => s.kind === 'triplet' && s.start === 1) &&
        d.sets.some((s) => s.kind === 'triplet' && s.start === 2),
    );
    expect(sameStructure.map((d) => `${d.pairNaturalCount}/${d.pairWildcards}`).sort()).toEqual(
      ['1/1', '2/0'],
    );
    const redPair = huDecompositions(H('111m222m333m444m中中'), [], 2, opts());
    expect(
      redPair.some(
        (d) => d.sevenPairs === false && d.pairNaturalCount === 0 && d.pairWildcards === 2,
      ),
    ).toBe(true);
  });

  it('allowOverFour 双向：5 张同型分解精确存在/不存在，仍有其他合法分解', () => {
    // 1m×4 + 2..9m + 中×2：A(111m/234m/567m/789m + 1m+中 将) 有效 1m=5；B(pair=中中) 1m=4
    const hand = H('1111m23456789m中中');
    const on = huDecompositions(hand, [], 2, opts({ allowOverFour: true }));
    const off = huDecompositions(hand, [], 2, opts({ allowOverFour: false }));
    const five = (ds: Decomposition[]) => ds.filter((d) => effCount(d, 0) === 5);
    expect(five(on).length).toBeGreaterThan(0);
    expect(five(off)).toEqual([]);
    expect(off.length).toBeGreaterThan(0);
    expect(off.every((d) => effCount(d, 0) <= 4)).toBe(true);
    // 副露有效计数联动：副露碰 1p(有效3) 让 A(手牌有效1p=2) 超4被丢弃，B(手牌有效1p=1) 保留
    const melds: MahjongMeldView[] = [
      { kind: 'peng', tiles: [t(1, 1), t(1, 1), { ...RED }], effectiveType: 9, wildcardCount: 1 },
      { kind: 'peng', tiles: [t(1, 5), t(1, 5), t(1, 5)], fromSeat: 1 },
    ];
    const meldHand = H('111m1234p中');
    const mOn = huDecompositions(meldHand, melds, 2, opts({ allowOverFour: true }));
    const mOff = huDecompositions(meldHand, melds, 2, opts({ allowOverFour: false }));
    expect(mOn.some((d) => effCount(d, 9) === 2)).toBe(true);
    expect(mOff.some((d) => effCount(d, 9) === 2)).toBe(false);
    expect(mOff.some((d) => effCount(d, 9) === 1)).toBe(true);
    expect(mOff.every((d) => effCount(d, 9) <= 1)).toBe(true);
  });

  it('全红中面子与 2 红将夹具', () => {
    const hand = H('1234567899m中中中中');
    const decomps = huDecompositions(hand, [], 2, opts());
    // 期望存在一组全红中面子（某面子牌型在天然手牌中不存在）
    expect(
      decomps.some((d) => {
        const nat = new Set(typesOf(hand.filter((x) => x.s <= 2)));
        return d.sets.some((s) => {
          if (s.kind === 'triplet') return !nat.has(s.start);
          return !nat.has(s.start) && !nat.has(s.start + 1) && !nat.has(s.start + 2);
        });
      }),
    ).toBe(true);
    // 1234567899m = 9 natural; +4 red=14; 全红中面子 via triplet in suit1/2
  });

  it('错误边界逐项返回 []', () => {
    // 张数不符
    expect(huDecompositions(H('中中中中123m'), [], 2, opts())).toEqual([]);
    // 副露 >4
    const fiveMelds: MahjongMeldView[] = Array.from({ length: 5 }, () => ({
      kind: 'peng',
      tiles: [t(0, 1), t(0, 1), t(0, 1)],
    }));
    expect(huDecompositions([t(1, 5), t(1, 5)], fiveMelds, 2, opts())).toEqual([]);
    // 天然非数牌/非红中字牌
    expect(huDecompositions([{ s: 3, r: 1 }, ...H('中中中中123456789m')], [], 2, opts())).toEqual([]);
    // 天然缺门（即使 substituteLackSuit=true）
    expect(huDecompositions(H('123m456m789m1s中中中中'), [], 2, opts({ substituteLackSuit: true }))).toEqual([]);
    // decompositionTieKey 与 decompositionKey 为完整规范键
    const ds = huDecompositions(H('111222333444m55p'), [], 2, opts());
    expect(decompositionTieKey(ds[0]!)).toBe(decompositionKey(ds[0]!));
    expect(effCount(ds[0]!, 0)).toBe(3);
  });
});
