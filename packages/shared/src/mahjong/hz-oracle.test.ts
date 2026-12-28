/**
 * 红中癞子分解器独立暴力 oracle。
 *
 * 本文件刻意不共享生产实现：
 * - 不 import `wildcard.ts` helpers、`decompositionKey` / `decompositionTieKey`、`hu.ts` 内部函数；
 * - 只 import protocol 类型/常量与待测 `huDecompositions`（对照用）；
 * - 自行实现拆牌、红中分配枚举、标准型/七对枚举、将牌构成展开、副露有效计数、allowOverFour 与规范化。
 */
import { describe, expect, it } from 'vitest';
import { tileType, type MahjongMeldView, type Tile } from '@fight-the-landlord/protocol';
import { huDecompositions, type Decomposition, type HuWildcardOptions } from './hu';

const RED: Tile = { s: 4, r: 1 };
const t = (s: 0 | 1 | 2, r: number): Tile => ({ s, r });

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

const BASE_OPTIONS: HuWildcardOptions = {
  wildcard: { ...RED },
  allowOverFour: true,
  substituteLackSuit: false,
  sevenPairsWithWildcard: true,
  wildcardRoot: false,
  wildcardLongQiDui: false,
};
const opts = (patch: Partial<HuWildcardOptions> = {}): HuWildcardOptions => ({
  ...BASE_OPTIONS,
  ...patch,
});

interface OSet {
  kind: 'triplet' | 'sequence';
  start: number;
}

interface ODecomp {
  sets: OSet[];
  pair: number;
  sevenPairs: boolean;
  quadTypes: number[];
  wildcardsUsed: number;
  effCounts: number[];
  pairNaturalCount: number;
  pairWildcards: number;
}

const kindRank = (k: OSet['kind']): number => (k === 'sequence' ? 0 : 1);
function sortSets(sets: readonly OSet[]): OSet[] {
  return [...sets].sort((a, b) => kindRank(a.kind) - kindRank(b.kind) || a.start - b.start);
}
function setsKey(sets: readonly OSet[]): string {
  return sortSets(sets)
    .map((s) => `${s.kind === 'sequence' ? 's' : 't'}${s.start}`)
    .join(',');
}
function normKey(d: ODecomp): string {
  return [
    d.sevenPairs ? '7' : 's',
    d.pair,
    d.pairNaturalCount,
    d.pairWildcards,
    d.wildcardsUsed,
    setsKey(d.sets),
    d.effCounts.join(','),
    [...d.quadTypes].sort((a, b) => a - b).join('.'),
  ].join('|');
}

/* ------------------------------ 独立副露计数 ------------------------------ */
function oracleMeldCounts(melds: readonly MahjongMeldView[]): number[] {
  const counts = new Array<number>(27).fill(0);
  for (const meld of melds) {
    const et = meld.effectiveType;
    if (typeof et === 'number' && Number.isInteger(et)) {
      if (et >= 0 && et < 27) counts[et] += meld.tiles.length;
    } else {
      for (const tile of meld.tiles) {
        if (tile.s <= 2) counts[tile.s * 9 + (tile.r - 1)] += 1;
      }
    }
  }
  return counts;
}

/* --------------------------- 红中多重集分配枚举 --------------------------- */
const allocCache = new Map<string, number[][]>();
function wildcardAllocations(w: number, allowed: readonly number[]): number[][] {
  const key = `${w}|${allowed.join(',')}`;
  const hit = allocCache.get(key);
  if (hit) return hit;
  const out: number[][] = [];
  const cur = new Array<number>(27).fill(0);
  const walk = (startIndex: number, left: number): void => {
    if (left === 0) {
      out.push([...cur]);
      return;
    }
    for (let i = startIndex; i < allowed.length; i += 1) {
      const type = allowed[i]!;
      cur[type]! += 1;
      walk(i, left - 1);
      cur[type]! -= 1;
    }
  };
  walk(0, w);
  allocCache.set(key, out);
  return out;
}

/* --------------------- 独立具体牌计数（无红中）枚举 --------------------- */
const concreteMemo = new Map<string, Array<{ sets: OSet[]; pair: number }>>();
function enumerateConcreteStandard(
  eff: readonly number[],
  needSets: number,
): Array<{ sets: OSet[]; pair: number }> {
  const memoKey = `${eff.join(',')}|${needSets}`;
  const hit = concreteMemo.get(memoKey);
  if (hit) return hit;
  const result: Array<{ sets: OSet[]; pair: number }> = [];
  const split = (counts: number[], need: number, acc: OSet[], out: OSet[][]): void => {
    if (need === 0) {
      if (counts.every((n) => n === 0)) out.push(acc.map((s) => ({ ...s })));
      return;
    }
    let first = -1;
    for (let i = 0; i < 27; i += 1) {
      if (counts[i]! > 0) {
        first = i;
        break;
      }
    }
    if (first < 0) return;
    if (counts[first]! >= 3) {
      counts[first]! -= 3;
      acc.push({ kind: 'triplet', start: first });
      split(counts, need - 1, acc, out);
      acc.pop();
      counts[first]! += 3;
    }
    const rank = first % 9;
    if (rank <= 6 && counts[first + 1]! > 0 && counts[first + 2]! > 0) {
      counts[first]! -= 1;
      counts[first + 1]! -= 1;
      counts[first + 2]! -= 1;
      acc.push({ kind: 'sequence', start: first });
      split(counts, need - 1, acc, out);
      acc.pop();
      counts[first]! += 1;
      counts[first + 1]! += 1;
      counts[first + 2]! += 1;
    }
  };
  for (let pair = 0; pair < 27; pair += 1) {
    if (eff[pair]! < 2) continue;
    const rest = [...eff];
    rest[pair]! -= 2;
    const lists: OSet[][] = [];
    split(rest, needSets, [], lists);
    for (const sets of lists) result.push({ sets, pair });
  }
  concreteMemo.set(memoKey, result);
  return result;
}

/* ------------------------------- oracle 主逻辑 ------------------------------- */
function oracleKeys(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  lack: 0 | 1 | 2,
  options: HuWildcardOptions,
): string[] {
  const natural: Tile[] = [];
  let w = 0;
  for (const tile of hand) {
    if (tile.s === options.wildcard.s && tile.r === options.wildcard.r) w += 1;
    else natural.push(tile);
  }
  if (natural.some((x) => x.s > 2)) return [];
  if (natural.some((x) => x.s === lack)) return [];
  const needSets = 4 - melds.length;
  if (needSets < 0 || hand.length !== needSets * 3 + 2) return [];

  const n = new Array<number>(27).fill(0);
  for (const tile of natural) n[tile.s * 9 + (tile.r - 1)] += 1;
  const quadTypes = n
    .map((count, type) => (count === 4 ? type : -1))
    .filter((type) => type >= 0);

  const allowed: number[] = [];
  for (let type = 0; type < 27; type += 1) {
    if (!options.substituteLackSuit && Math.floor(type / 9) === lack) continue;
    allowed.push(type);
  }
  const meldCounts = oracleMeldCounts(melds);

  const out: ODecomp[] = [];
  const seen = new Set<string>();
  const push = (d: ODecomp): void => {
    const key = normKey(d);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(d);
  };

  for (const alloc of wildcardAllocations(w, allowed)) {
    const eff = n.map((count, type) => count + alloc[type]!);
    if (!options.allowOverFour) {
      let tooMany = false;
      for (let type = 0; type < 27; type += 1) {
        if (eff[type]! + meldCounts[type]! > 4) {
          tooMany = true;
          break;
        }
      }
      if (tooMany) continue;
    }

    // 七对（仅无副露）
    if (
      melds.length === 0 &&
      hand.length === 14 &&
      (w === 0 || options.sevenPairsWithWildcard) &&
      eff.every((count) => count % 2 === 0) &&
      eff.reduce((a, b) => a + b, 0) === 14
    ) {
      push({
        sets: [],
        pair: -1,
        sevenPairs: true,
        quadTypes: [...quadTypes],
        wildcardsUsed: w,
        effCounts: [...eff],
        pairNaturalCount: 0,
        pairWildcards: 0,
      });
    }

    // 标准型：将牌构成按可行区间展开
    for (const structure of enumerateConcreteStandard(eff, needSets)) {
      const pair = structure.pair;
      const lower = Math.max(0, n[pair]! - (eff[pair]! - 2));
      const upper = Math.min(2, n[pair]!);
      for (let naturalInPair = lower; naturalInPair <= upper; naturalInPair += 1) {
        push({
          sets: sortSets(structure.sets),
          pair,
          sevenPairs: false,
          quadTypes: [...quadTypes],
          wildcardsUsed: w,
          effCounts: [...eff],
          pairNaturalCount: naturalInPair,
          pairWildcards: 2 - naturalInPair,
        });
      }
    }
  }

  return out.map(normKey).sort();
}

function productionKeys(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  lack: 0 | 1 | 2,
  options: HuWildcardOptions,
): string[] {
  const decomps = huDecompositions(hand, melds, lack, options);
  const keys = decomps.map((d: Decomposition) => {
    const eff = new Array<number>(27).fill(0);
    for (const tile of d.effectiveHandTiles) {
      if (tile.s > 2) throw new Error(`effectiveHandTiles 含非数牌: ${JSON.stringify(tile)}`);
      eff[tileType(tile)] += 1;
    }
    const normalized: ODecomp = {
      sets: d.sets.map((s) => ({ ...s })),
      pair: d.pair,
      sevenPairs: d.sevenPairs,
      quadTypes: [...d.quadTypes],
      wildcardsUsed: d.wildcardsUsed,
      effCounts: eff,
      pairNaturalCount: d.pairNaturalCount,
      pairWildcards: d.pairWildcards,
    };
    return normKey(normalized);
  });
  // 生产输出应无重复、且 key 单调；集合比较前排序（oracle 也排序）
  expect(new Set(keys).size, '生产分解不得重复').toBe(keys.length);
  return keys.sort();
}

/* --------------------------------- 夹具与覆盖 --------------------------------- */
const normalPeng = (r: number, suit: 0 | 1 | 2 = 1): MahjongMeldView => ({
  kind: 'peng',
  tiles: [t(suit, r), t(suit, r), t(suit, r)],
});
const normalGang = (r: number, suit: 0 | 1 | 2 = 1): MahjongMeldView => ({
  kind: 'gang',
  tiles: [t(suit, r), t(suit, r), t(suit, r), t(suit, r)],
});
const concealedGang = (r: number, suit: 0 | 1 | 2 = 1): MahjongMeldView => ({
  kind: 'angang',
  tiles: [t(suit, r), t(suit, r), t(suit, r), t(suit, r)],
});
const wildPeng = (r: number, suit: 0 | 1 | 2 = 1): MahjongMeldView => {
  const type = suit * 9 + (r - 1);
  return {
    kind: 'peng',
    tiles: [t(suit, r), t(suit, r), { ...RED }],
    effectiveType: type,
    wildcardCount: 1,
  };
};
const wildGang = (r: number, suit: 0 | 1 | 2 = 1): MahjongMeldView => {
  const type = suit * 9 + (r - 1);
  return {
    kind: 'gang',
    tiles: [t(suit, r), t(suit, r), t(suit, r), { ...RED }],
    effectiveType: type,
    wildcardCount: 1,
  };
};
const honorPeng: MahjongMeldView = {
  kind: 'peng',
  tiles: [{ ...RED }, { ...RED }, { ...RED }],
  effectiveType: 31,
  wildcardCount: 0,
};
const honorGang: MahjongMeldView = {
  kind: 'gang',
  tiles: [{ ...RED }, { ...RED }, { ...RED }, { ...RED }],
  effectiveType: 31,
  wildcardCount: 0,
};

describe('红中癞子分解器独立暴力 oracle', () => {
  it('维度覆盖矩阵：w0..4 / 副露 0..4 类型 / 缺门 / 三个开关双向 / useInClaims 夹具', () => {
    const coverage = new Set<string>();
    const check = (
      label: string,
      hand: readonly Tile[],
      melds: readonly MahjongMeldView[],
      lack: 0 | 1 | 2,
      options: HuWildcardOptions,
      tags: readonly string[],
    ): void => {
      const prod = productionKeys(hand, melds, lack, options);
      const oracle = oracleKeys(hand, melds, lack, options);
      expect(prod, label).toEqual(oracle);
      for (const tag of tags) coverage.add(tag);
    };

    const zeros = [
      ['w0', H('123456789m123p55p')],
      ['w1', H('123456789m123p5p中')],
      ['w2', H('123456789m123p中中')],
      ['w3', H('123456789m11p中中中')],
      ['w4', H('123456789m5p中中中中')],
    ] as const;
    for (const [tag, hand] of zeros) {
      check(`标准 ${tag}`, hand, [], 2, opts(), [tag, 'melds0', 'lack2', 'allowOverFour-true', 'substituteLackSuit-false', 'sevenPairsWithWildcard-true']);
    }

    // 三个开关双向（用 w2 夹具控制运行预算）
    for (const allowOverFour of [true, false]) {
      for (const substituteLackSuit of [true, false]) {
        for (const sevenPairsWithWildcard of [true, false]) {
          const o = opts({ allowOverFour, substituteLackSuit, sevenPairsWithWildcard });
          check(
            `flags std ${allowOverFour}/${substituteLackSuit}/${sevenPairsWithWildcard}`,
            H('123456789m123p中中'),
            [],
            2,
            o,
            [
              `allowOverFour-${allowOverFour}`,
              `substituteLackSuit-${substituteLackSuit}`,
              `sevenPairsWithWildcard-${sevenPairsWithWildcard}`,
              'melds0',
            ],
          );
          check(
            `flags 7p ${allowOverFour}/${substituteLackSuit}/${sevenPairsWithWildcard}`,
            H('112233m445566p中中'),
            [],
            2,
            o,
            [
              `allowOverFour-${allowOverFour}`,
              `substituteLackSuit-${substituteLackSuit}`,
              `sevenPairsWithWildcard-${sevenPairsWithWildcard}`,
              'melds0',
            ],
          );
        }
      }
    }

    // 七对夹具：含红中 / 天然 / 多红中
    check('7p w1', H('111m22m33m44p55p66p中'), [], 2, opts(), ['w1', 'melds0']);
    check('7p w4', H('112233m4455p中中中中'), [], 2, opts(), ['w4', 'melds0']);
    check('7p natural', H('114477m225588p99p'), [], 2, opts({ sevenPairsWithWildcard: false }), ['w0', 'melds0', 'sevenPairsWithWildcard-false']);

    // 缺门 0/1/2（自然牌避开缺门；substitute 双向）
    for (const lack of [0, 1, 2] as const) {
      const hand = lack === 0 ? H('123456789p55s中中中') : lack === 1 ? H('123456789m55s中中中') : H('123456789m55p中中中');
      for (const substituteLackSuit of [false, true]) {
        check(
          `lack${lack}-sub${substituteLackSuit}`,
          hand,
          [],
          lack,
          opts({ substituteLackSuit }),
          [`lack${lack}`, `substituteLackSuit-${substituteLackSuit}`, 'melds0'],
        );
      }
    }
    // 天然缺门永远 []
    check('natural lack', H('123m456m789m1s中中中中'), [], 2, opts({ substituteLackSuit: true }), ['lack2']);

    // 副露 0..4 与各类型
    const meld11 = H('123456789m中中');
    check('meld1 normal peng', meld11, [normalPeng(5)], 2, opts(), ['melds1', 'meld-normal-peng', 'w2']);
    check('meld1 normal gang', meld11, [normalGang(5)], 2, opts(), ['melds1', 'meld-normal-gang']);
    check('meld1 angang', meld11, [concealedGang(5)], 2, opts(), ['melds1', 'meld-angang']);
    check('meld1 wild peng', meld11, [wildPeng(5)], 2, opts(), ['melds1', 'meld-wild-peng', 'useInClaims-fixture']);
    check('meld1 wild gang', meld11, [wildGang(5)], 2, opts(), ['melds1', 'meld-wild-gang', 'useInClaims-fixture']);
    check('meld1 honor peng', meld11, [honorPeng], 2, opts(), ['melds1', 'meld-honor-peng']);
    check('meld1 honor gang', meld11, [honorGang], 2, opts(), ['melds1', 'meld-honor-gang']);

    // w4 副露夹具
    check(
      'meld2 mixed w4',
      H('1234m中中中中'),
      [wildPeng(5), normalPeng(9)],
      2,
      opts(),
      ['melds2', 'meld-wild-peng', 'meld-normal-peng', 'w4'],
    );
    // 副露有效计数联动 allowOverFour 双向（构造：A 手牌有效 1p=2 + 副露 3 → 5；B 手牌有效 1p=1 → 4）
    const meld2Hand = H('111m1234p中');
    const meld2 = [wildPeng(1), normalPeng(5)];
    for (const allowOverFour of [true, false]) {
      check(
        `meld overfour ${allowOverFour}`,
        meld2Hand,
        meld2,
        2,
        opts({ allowOverFour }),
        ['melds2', `allowOverFour-${allowOverFour}`, 'meld-wild-peng', 'useInClaims-fixture'],
      );
    }

    check(
      'meld3 mixed',
      H('123m中中'),
      [normalPeng(5), normalGang(9), honorPeng],
      2,
      opts(),
      ['melds3', 'meld-normal-peng', 'meld-normal-gang', 'meld-honor-peng', 'w2'],
    );
    check(
      'meld4 all types',
      H('中中'),
      [normalPeng(5), normalGang(9), concealedGang(7), honorPeng],
      2,
      opts(),
      ['melds4', 'meld-normal-peng', 'meld-normal-gang', 'meld-angang', 'meld-honor-peng', 'w2'],
    );
    check(
      'meld4 natural pair',
      H('44p'),
      [normalPeng(5), normalGang(9), concealedGang(7), honorPeng],
      2,
      opts(),
      ['melds4', 'w0'],
    );

    // 特殊结构：全红中面子、2 红将、4 自然+红中同型、5 张同型双向
    check('all-wild set', H('1234567899m中中中中'), [], 2, opts(), ['w4', 'allWildSet']);
    check('two-red pair', H('111m222m333m444m中中'), [], 2, opts(), ['w2', 'twoRedPair']);
    check('pair composition', H('111m222m333m4444p中'), [], 2, opts(), ['w1', 'pairComposition']);
    for (const allowOverFour of [true, false]) {
      check(
        `five-of-kind ${allowOverFour}`,
        H('1111m23456789m中中'),
        [],
        2,
        opts({ allowOverFour }),
        ['w2', `allowOverFour-${allowOverFour}`, 'fiveOfKind'],
      );
    }

    for (const tag of [
      'w0', 'w1', 'w2', 'w3', 'w4',
      'melds0', 'melds1', 'melds2', 'melds3', 'melds4',
      'meld-normal-peng', 'meld-normal-gang', 'meld-angang',
      'meld-wild-peng', 'meld-wild-gang', 'meld-honor-peng', 'meld-honor-gang',
      'lack0', 'lack1', 'lack2',
      'allowOverFour-true', 'allowOverFour-false',
      'substituteLackSuit-true', 'substituteLackSuit-false',
      'sevenPairsWithWildcard-true', 'sevenPairsWithWildcard-false',
      'useInClaims-fixture', 'allWildSet', 'twoRedPair', 'pairComposition', 'fiveOfKind',
    ]) {
      expect(coverage.has(tag), `覆盖矩阵缺维度标签 ${tag}`).toBe(true);
    }
  }, 90000);

  it('生产输出按独立规范 key 升序（排序稳定性复核）', () => {
    const fixtures: Array<[Tile[], 0 | 1 | 2, HuWildcardOptions]> = [
      [H('123456789m123p中中'), 2, opts()],
      [H('111m222m333m444m中中'), 2, opts()],
      [H('1234567899m中中中中'), 2, opts({ substituteLackSuit: true })],
      [H('1111m23456789m中中'), 2, opts({ allowOverFour: false })],
    ];
    for (const [hand, lack, options] of fixtures) {
      const keys = huDecompositions(hand, [], lack, options).map((d) => {
        const eff = new Array<number>(27).fill(0);
        for (const tile of d.effectiveHandTiles) eff[tileType(tile)] += 1;
        return normKey({
          sets: d.sets.map((s) => ({ ...s })),
          pair: d.pair,
          sevenPairs: d.sevenPairs,
          quadTypes: [...d.quadTypes],
          wildcardsUsed: d.wildcardsUsed,
          effCounts: eff,
          pairNaturalCount: d.pairNaturalCount,
          pairWildcards: d.pairWildcards,
        });
      });
      expect(keys, JSON.stringify(hand)).toEqual([...keys].sort());
    }
  });

  it('allowOverFour=false：5 张同型分解在双方均不存在；true 侧双方均存在', () => {
    const hand = H('1111m23456789m中中');
    const countType0 = (decomps: Decomposition[]): number =>
      decomps.filter((d) => d.effectiveHandTiles.filter((x) => x.s === 0 && x.r === 1).length >= 5)
        .length;
    const on = huDecompositions(hand, [], 2, opts({ allowOverFour: true }));
    const off = huDecompositions(hand, [], 2, opts({ allowOverFour: false }));
    expect(countType0(on)).toBeGreaterThan(0);
    expect(countType0(off)).toBe(0);
    expect(off.length).toBeGreaterThan(0);
    // oracle 侧同样检查（独立遍历产物；effCounts 为 normKey 第 7 段）
    const hasFiveType0 = (keys: string[]): boolean =>
      keys.some((key) => key.split('|')[6]!.split(',')[0] === '5');
    expect(hasFiveType0(oracleKeys(hand, [], 2, opts({ allowOverFour: true })))).toBe(true);
    expect(hasFiveType0(oracleKeys(hand, [], 2, opts({ allowOverFour: false })))).toBe(false);
  });
});
