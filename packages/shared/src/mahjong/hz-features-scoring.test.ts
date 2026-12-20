import { describe, expect, it } from 'vitest';
import {
  ProtocolError,
  tileFromType,
  type HzRulesConfig,
  type MahjongMeldView,
  type MahjongRulesConfig,
  type Tile,
} from '@fight-the-landlord/protocol';
import {
  DEFAULT_CHENGDU_HZ_RULES,
  DEFAULT_CHENGDU_RULES,
} from './rules';
import {
  EMPTY_HU_CONTEXT,
  deriveFeatures,
  type HuContext,
} from './features';
import {
  decompositionTieKey,
  huDecompositions,
  type Decomposition,
  type SetDesc,
} from './hu';
import { scoreBestHand, scoreDecomps, scoreFeatures } from './scoring';
import { huWildcardOptionsOf } from './wildcard';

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

interface HzPatch {
  hz?: Partial<Omit<HzRulesConfig, 'hongzhong' | 'wildcard' | 'fan' | 'other'>> & {
    hongzhong?: Partial<HzRulesConfig['hongzhong']>;
    wildcard?: Partial<HzRulesConfig['wildcard']>;
    fan?: Partial<HzRulesConfig['fan']>;
    other?: Partial<HzRulesConfig['other']>;
  };
  top?: Partial<MahjongRulesConfig>;
}

function hzRules(patch: HzPatch = {}): MahjongRulesConfig {
  const base = DEFAULT_CHENGDU_HZ_RULES;
  const h = base.hz!;
  const p = patch.hz ?? {};
  return {
    ...base,
    ...(patch.top ?? {}),
    hz: {
      hongzhong: { ...h.hongzhong, ...(p.hongzhong ?? {}) },
      wildcard: { ...h.wildcard, ...(p.wildcard ?? {}) },
      fan: { ...h.fan, ...(p.fan ?? {}) },
      other: { ...h.other, ...(p.other ?? {}) },
    },
  };
}

function tilesOfSets(sets: readonly SetDesc[], pair: number): Tile[] {
  const counts = new Array<number>(27).fill(0);
  if (pair >= 0) counts[pair]! += 2;
  for (const s of sets) {
    if (s.kind === 'triplet') counts[s.start]! += 3;
    else {
      counts[s.start]! += 1;
      counts[s.start + 1]! += 1;
      counts[s.start + 2]! += 1;
    }
  }
  const out: Tile[] = [];
  counts.forEach((n, type) => {
    for (let i = 0; i < n; i += 1) out.push(tileFromType(type));
  });
  return out;
}

function decompOf(
  sets: SetDesc[],
  pair: number,
  extra: Partial<Decomposition> = {},
): Decomposition {
  return {
    sets,
    pair,
    sevenPairs: false,
    quadTypes: [],
    wildcardsUsed: 0,
    effectiveHandTiles: tilesOfSets(sets, pair),
    pairNaturalCount: 2,
    pairWildcards: 0,
    ...extra,
  };
}

const TRIPLET = (start: number): SetDesc => ({ kind: 'triplet', start });
const SEQ = (start: number): SetDesc => ({ kind: 'sequence', start });

const honorPeng: MahjongMeldView = {
  kind: 'peng',
  tiles: [{ ...RED }, { ...RED }, { ...RED }],
  effectiveType: 31,
  wildcardCount: 0,
};
const wildPeng5p: MahjongMeldView = {
  kind: 'peng',
  tiles: [t(1, 5), t(1, 5), { ...RED }],
  effectiveType: 13,
  wildcardCount: 1,
};
const normalGang1m: MahjongMeldView = {
  kind: 'gang',
  tiles: [t(0, 1), t(0, 1), t(0, 1), t(0, 1)],
};
const honorGang: MahjongMeldView = {
  kind: 'gang',
  tiles: [{ ...RED }, { ...RED }, { ...RED }, { ...RED }],
  effectiveType: 31,
  wildcardCount: 0,
};
const wildGang: MahjongMeldView = {
  kind: 'gang',
  tiles: [t(1, 5), t(1, 5), t(1, 5), { ...RED }],
  effectiveType: 13,
  wildcardCount: 1,
};

function featuresOf(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  decomp: Decomposition,
  winning: Tile,
  rules: MahjongRulesConfig,
  context: HuContext = EMPTY_HU_CONTEXT,
) {
  return deriveFeatures(
    hand,
    melds,
    decomp,
    winning,
    context,
    rules.rootIncludesKong,
    rules.hz ?? null,
  );
}

function scoreOf(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  decomp: Decomposition,
  winning: Tile,
  rules: MahjongRulesConfig,
) {
  return scoreFeatures(featuresOf(hand, melds, decomp, winning, rules), rules);
}

describe('deriveFeatures：effectivePatterns / 天然红中字牌副露例外 / hasTerminalTile', () => {
  const fullFlushHand = H('123456789m111m中中');
  const fullFlushDecomp = decompOf(
    [TRIPLET(0), SEQ(0), SEQ(3), SEQ(6)],
    4,
    { wildcardsUsed: 2, pairNaturalCount: 0, pairWildcards: 2 },
  );

  it('effectivePatterns=true 按有效牌（清一色+根）；false 有癞子代位时五特征全 false（仍计根）', () => {
    const onRules = hzRules();
    const offRules = hzRules({ hz: { fan: { effectivePatterns: false } } });
    const onFeatures = featuresOf(fullFlushHand, [], fullFlushDecomp, t(0, 1), onRules);
    expect(onFeatures.fullFlush).toBe(true);
    expect(onFeatures.allPungs).toBe(false);
    expect(onFeatures.terminals).toBe(false);
    expect(onFeatures.all258).toBe(false);
    expect(onFeatures.rootCount).toBe(1);
    const onScore = scoreOf(fullFlushHand, [], fullFlushDecomp, t(0, 1), onRules);
    expect(onScore.baseName).toBe('qingYiSe');
    expect(onScore.fan).toBe(4);
    expect(onScore.multiplier).toBe(8);
    expect(onScore.items).toEqual(['清一色+3', '根+1']);

    const offFeatures = featuresOf(fullFlushHand, [], fullFlushDecomp, t(0, 1), offRules);
    expect(offFeatures.fullFlush).toBe(false);
    expect(offFeatures.allPungs).toBe(false);
    expect(offFeatures.terminals).toBe(false);
    expect(offFeatures.all258).toBe(false);
    expect(offFeatures.rootCount).toBe(1);
    const offScore = scoreOf(fullFlushHand, [], fullFlushDecomp, t(0, 1), offRules);
    expect(offScore.baseName).toBe('pingHu');
    expect(offScore.fan).toBe(2);
    expect(offScore.items).toEqual(['平胡+1', '根+1']);
  });

  it('天然红中字牌副露（wildcardCount=0）在对对胡例外；癞子副露按配置开关', () => {
    const hand = H('111m222m333m55p');
    const decomp = decompOf([TRIPLET(0), TRIPLET(1), TRIPLET(2)], 13);
    const rules = hzRules({
      hz: { fan: { effectivePatterns: false, goldenWaitMode: 'off' } },
    });
    const fHonor = featuresOf(hand, [honorPeng], decomp, t(1, 5), rules);
    expect(fHonor.allPungs).toBe(true);
    expect(fHonor.fullFlush).toBe(false);
    expect(fHonor.terminals).toBe(false);
    expect(fHonor.all258).toBe(false);
    const sHonor = scoreOf(hand, [honorPeng], decomp, t(1, 5), rules);
    expect(sHonor.baseName).toBe('duiDuiHu');
    expect(sHonor.fan).toBe(2);
    expect(sHonor.items).toEqual(['对对胡+2']);

    const fWild = featuresOf(hand, [wildPeng5p], decomp, t(1, 5), rules);
    expect(fWild.allPungs).toBe(false);
    const sWild = scoreOf(hand, [wildPeng5p], decomp, t(1, 5), rules);
    expect(sWild.baseName).toBe('pingHu');
    expect(sWild.items).toEqual(['平胡+1']);
    const sWildOn = scoreOf(
      hand,
      [wildPeng5p],
      decomp,
      t(1, 5),
      hzRules({ hz: { fan: { goldenWaitMode: 'off' } } }),
    );
    expect(sWildOn.baseName).toBe('duiDuiHu');
    expect(sWildOn.items).toEqual(['对对胡+2']);
  });

  it('hasTerminalTile：effectivePatterns 双向与红中不算幺九（断幺九精确）', () => {
    // 手牌全 2..8 天然 + 3 红中代位成一万刻子（有效牌出现 1m）
    const hand = H('234m234m234m55p中中中');
    const decomp = decompOf(
      [SEQ(1), SEQ(1), SEQ(1), TRIPLET(0)],
      13,
      { wildcardsUsed: 3 },
    );
    const withDuan = (effectivePatterns: boolean): MahjongRulesConfig =>
      hzRules({
        hz: { fan: { effectivePatterns } },
        top: {
          optionalFans: {
            ...DEFAULT_CHENGDU_HZ_RULES.optionalFans,
            duanYaoJiu: 1,
          },
        },
      });
    const on = featuresOf(hand, [], decomp, t(0, 2), withDuan(true));
    expect(on.hasTerminalTile).toBe(true);
    const onScore = scoreOf(hand, [], decomp, t(0, 2), withDuan(true));
    expect(onScore.items).toEqual(['平胡+1']);

    const off = featuresOf(hand, [], decomp, t(0, 2), withDuan(false));
    expect(off.hasTerminalTile).toBe(false);
    const offScore = scoreOf(hand, [], decomp, t(0, 2), withDuan(false));
    expect(offScore.baseName).toBe('pingHu');
    expect(offScore.fan).toBe(2);
    expect(offScore.items).toEqual(['平胡+1', '断幺九+1']);
  });
});

describe('deriveFeatures：rootCount / dragonCount', () => {
  it('wildcardRoot 双向：3 天然+1 红、4 红中同型、4 天然+1 红只 1 根', () => {
    // 3 天然 1m + 1 红：123m×2 用 1m×2，将 1m(天然)+1m(红) → 有效 1m=4
    const hand3 = H('111m22m33m456p789p中');
    const decomp3 = decompOf(
      [SEQ(0), SEQ(0), SEQ(12), SEQ(15)],
      0,
      { wildcardsUsed: 1, pairNaturalCount: 1, pairWildcards: 1 },
    );
    const f3Off = featuresOf(hand3, [], decomp3, t(0, 1), hzRules());
    expect(f3Off.rootCount).toBe(0);
    const f3On = featuresOf(
      hand3,
      [],
      decomp3,
      t(0, 1),
      hzRules({ hz: { fan: { wildcardRoot: true } } }),
    );
    expect(f3On.rootCount).toBe(1);

    // 4 红中代同型：红中刻子 + 红中补顺子首 → 有效 1m=4，天然 1m=0
    const handRed = H('23m456p789p99p中中中中');
    const decompRed = decompOf(
      [TRIPLET(0), SEQ(0), SEQ(12), SEQ(15)],
      17,
      { wildcardsUsed: 4 },
    );
    const fRedOff = featuresOf(handRed, [], decompRed, t(0, 1), hzRules());
    expect(fRedOff.rootCount).toBe(0);
    const fRedOn = featuresOf(
      handRed,
      [],
      decompRed,
      t(0, 1),
      hzRules({ hz: { fan: { wildcardRoot: true } } }),
    );
    expect(fRedOn.rootCount).toBe(1);

    // 4 天然 1m + 1 红：111m + 234m + 567p + 789p，将 1m(天然)+1m(红) → 有效 1m=5
    const hand4 = H('1111m234m567p789p中');
    const decomp4 = decompOf(
      [TRIPLET(0), SEQ(1), SEQ(13), SEQ(15)],
      0,
      { wildcardsUsed: 1, pairNaturalCount: 1, pairWildcards: 1 },
    );
    const f4Off = featuresOf(hand4, [], decomp4, t(0, 1), hzRules());
    expect(f4Off.rootCount).toBe(1);
    const f4On = featuresOf(
      hand4,
      [],
      decomp4,
      t(0, 1),
      hzRules({ hz: { fan: { wildcardRoot: true } } }),
    );
    expect(f4On.rootCount).toBe(1);
  });

  it('naturalKongs：天然数牌杠计根；红中字牌杠/癞子杠不计根', () => {
    const hand = H('55p');
    const decomp = decompOf([], 13);
    const on = featuresOf(
      hand,
      [normalGang1m, honorGang, wildGang],
      decomp,
      t(1, 5),
      hzRules(),
    );
    expect(on.rootCount).toBe(0);
    const onWithKong = deriveFeatures(
      hand,
      [normalGang1m, honorGang, wildGang],
      decomp,
      t(1, 5),
      EMPTY_HU_CONTEXT,
      true,
      DEFAULT_CHENGDU_HZ_RULES.hz,
    );
    expect(onWithKong.rootCount).toBe(1);
    expect(onWithKong.kongCount).toBe(3);
  });

  it('防御：畸形副露（3 张 gang / effectiveType 不一致）不计天然杠根', () => {
    const hand = H('55p');
    const decomp = decompOf([], 13);
    const malformed: MahjongMeldView[] = [
      { kind: 'gang', tiles: [t(0, 1), t(0, 1), t(0, 1)] },
      {
        kind: 'gang',
        tiles: [t(0, 2), t(0, 2), t(0, 2), t(0, 2)],
        effectiveType: 3,
      },
    ];
    const features = deriveFeatures(
      hand,
      malformed,
      decomp,
      t(1, 5),
      EMPTY_HU_CONTEXT,
      true,
      DEFAULT_CHENGDU_HZ_RULES.hz,
    );
    expect(features.kongCount).toBe(2);
    expect(features.rootCount).toBe(0);
  });

  it('dragonCount / wildcardLongQiDui 双向：龙七对、清龙七对、双龙、三龙与 gen 扣 1', () => {
    // 天然龙七对（四张 1m）
    const naturalLong = H('1111m22m33m44p55p66p');
    const rNatural = scoreBestHand({
      hand: naturalLong,
      melds: [],
      lackSuit: 2,
      winningTile: t(0, 1),
      context: EMPTY_HU_CONTEXT,
      rules: hzRules(),
    });
    expect(rNatural.features.dragonCount).toBe(1);
    expect(rNatural.features.rootCount).toBe(1);
    expect(rNatural.baseName).toBe('longQiDui');
    expect(rNatural.fan).toBe(5);
    expect(rNatural.items).toEqual(['龙七对+5']);

    // 3 天然 1m + 1 红成四张：wildcardLongQiDui=false 仅七对；true 龙七对
    const wildLong = H('111m22m33m44p55p66p中');
    const offRules = hzRules();
    const onRules = hzRules({ hz: { fan: { wildcardLongQiDui: true } } });
    const off = scoreBestHand({
      hand: wildLong,
      melds: [],
      lackSuit: 2,
      winningTile: t(0, 1),
      context: EMPTY_HU_CONTEXT,
      rules: offRules,
    });
    expect(off.features.dragonCount).toBe(0);
    expect(off.baseName).toBe('qiDui');
    expect(off.fan).toBe(3);
    expect(off.items).toEqual(['七对+3']);
    const on = scoreBestHand({
      hand: wildLong,
      melds: [],
      lackSuit: 2,
      winningTile: t(0, 1),
      context: EMPTY_HU_CONTEXT,
      rules: onRules,
    });
    expect(on.features.dragonCount).toBe(1);
    expect(on.baseName).toBe('longQiDui');
    expect(on.fan).toBe(5);
    expect(on.items).toEqual(['龙七对+5']);
    // wildcardRoot=true 时根=1 但 longBase 扣 1 ⇒ 不计根
    const onRoot = scoreBestHand({
      hand: wildLong,
      melds: [],
      lackSuit: 2,
      winningTile: t(0, 1),
      context: EMPTY_HU_CONTEXT,
      rules: hzRules({ hz: { fan: { wildcardLongQiDui: true, wildcardRoot: true } } }),
    });
    expect(onRoot.features.rootCount).toBe(1);
    expect(onRoot.items).toEqual(['龙七对+5']);

    // 清龙七对 / 清七对
    const qingLong = H('111m22m33m44m55m66m中');
    const qOff = scoreBestHand({
      hand: qingLong,
      melds: [],
      lackSuit: 2,
      winningTile: t(0, 1),
      context: EMPTY_HU_CONTEXT,
      rules: hzRules(),
    });
    expect(qOff.baseName).toBe('qingQiDui');
    expect(qOff.fan).toBe(5);
    expect(qOff.items).toEqual(['清七对+5']);
    const qOn = scoreBestHand({
      hand: qingLong,
      melds: [],
      lackSuit: 2,
      winningTile: t(0, 1),
      context: EMPTY_HU_CONTEXT,
      rules: hzRules({ hz: { fan: { wildcardLongQiDui: true } } }),
    });
    expect(qOn.baseName).toBe('qingLongQiDui');
    expect(qOn.fan).toBe(6);
    expect(qOn.items).toEqual(['清龙七对+6']);

    // 双龙 / 三龙（可选主番）
    const shuang = scoreBestHand({
      hand: H('1111m2222m33p44p55p'),
      melds: [],
      lackSuit: 2,
      winningTile: t(0, 1),
      context: EMPTY_HU_CONTEXT,
      rules: hzRules({
        top: {
          fanCap: 8,
          optionalFans: { ...DEFAULT_CHENGDU_HZ_RULES.optionalFans, shuangLong: 8 },
        },
      }),
    });
    expect(shuang.features.dragonCount).toBe(2);
    expect(shuang.baseName).toBe('shuangLong');
    expect(shuang.fan).toBe(8);
    expect(shuang.items).toEqual(['双龙七对+8', '根+2']);

    const san = scoreBestHand({
      hand: H('1111m2222m3333m55p'),
      melds: [],
      lackSuit: 2,
      winningTile: t(0, 1),
      context: EMPTY_HU_CONTEXT,
      rules: hzRules({
        top: {
          fanCap: 8,
          optionalFans: { ...DEFAULT_CHENGDU_HZ_RULES.optionalFans, sanLong: 8 },
        },
      }),
    });
    expect(san.features.dragonCount).toBe(3);
    expect(san.baseName).toBe('sanLong');
    expect(san.fan).toBe(8);
    expect(san.items).toEqual(['三龙七对+8', '根+3']);
  });
});

describe('deriveFeatures：goldenWaitMode off / natural / effective', () => {
  const naturalPairHand = H('111m222m333m444m55p');
  const naturalPairDecomp = decompOf(
    [TRIPLET(0), TRIPLET(1), TRIPLET(2), TRIPLET(3)],
    13,
  );
  const mixedPairHand = H('111m222m333m444m5p中');
  const mixedPairDecomp = decompOf(
    [TRIPLET(0), TRIPLET(1), TRIPLET(2), TRIPLET(3)],
    13,
    { wildcardsUsed: 1, pairNaturalCount: 1, pairWildcards: 1 },
  );
  const twoRedPairHand = H('111m222m333m555p中中');
  const twoRedPairDecomp = decompOf(
    [TRIPLET(0), TRIPLET(1), TRIPLET(2), TRIPLET(13)],
    13,
    { wildcardsUsed: 2, pairNaturalCount: 0, pairWildcards: 2 },
  );

  const modeRules = (goldenWaitMode: 'off' | 'natural' | 'effective') =>
    hzRules({ hz: { fan: { goldenWaitMode } } });

  it('天然将：natural/effective 均成立，off 恒 false；精确 items', () => {
    const off = scoreOf(
      naturalPairHand,
      [],
      naturalPairDecomp,
      t(1, 5),
      modeRules('off'),
    );
    expect(off.fan).toBe(2);
    expect(off.items).toEqual(['对对胡+2']);
    const natural = scoreOf(
      naturalPairHand,
      [],
      naturalPairDecomp,
      t(1, 5),
      modeRules('natural'),
    );
    expect(natural.fan).toBe(3);
    expect(natural.items).toEqual(['对对胡+2', '金钩钓+1']);
    const effective = scoreOf(
      naturalPairHand,
      [],
      naturalPairDecomp,
      t(1, 5),
      modeRules('effective'),
    );
    expect(effective.fan).toBe(3);
    expect(effective.items).toEqual(['对对胡+2', '金钩钓+1']);
  });

  it('1 天然 + 1 红将：天然胡牌张满足 pairNaturalCount>=1', () => {
    expect(
      featuresOf(mixedPairHand, [], mixedPairDecomp, t(1, 5), modeRules('natural')).goldenWait,
    ).toBe(true);
    expect(
      featuresOf(mixedPairHand, [], mixedPairDecomp, t(1, 5), modeRules('effective')).goldenWait,
    ).toBe(true);
    expect(
      featuresOf(mixedPairHand, [], mixedPairDecomp, t(1, 5), modeRules('off')).goldenWait,
    ).toBe(false);
  });

  it('2 红将：天然胡牌张与红中全将均不成立；红中胡牌在 effective 成立', () => {
    expect(
      featuresOf(twoRedPairHand, [], twoRedPairDecomp, t(1, 5), modeRules('natural')).goldenWait,
    ).toBe(false);
    expect(
      featuresOf(twoRedPairHand, [], twoRedPairDecomp, t(1, 5), modeRules('effective')).goldenWait,
    ).toBe(false);
    expect(
      featuresOf(twoRedPairHand, [], twoRedPairDecomp, { ...RED }, modeRules('natural')).goldenWait,
    ).toBe(false);
    expect(
      featuresOf(twoRedPairHand, [], twoRedPairDecomp, { ...RED }, modeRules('effective')).goldenWait,
    ).toBe(true);
    // 红中胡牌但将牌全天然（pairWildcards=0）⇒ effective 不成立
    expect(
      featuresOf(
        naturalPairHand,
        [],
        naturalPairDecomp,
        { ...RED },
        modeRules('effective'),
      ).goldenWait,
    ).toBe(false);
  });

  it('与 selfDraw 无关', () => {
    const a = featuresOf(
      naturalPairHand,
      [],
      naturalPairDecomp,
      t(1, 5),
      modeRules('natural'),
      { ...EMPTY_HU_CONTEXT, selfDraw: true },
    );
    const b = featuresOf(
      naturalPairHand,
      [],
      naturalPairDecomp,
      t(1, 5),
      modeRules('natural'),
      { ...EMPTY_HU_CONTEXT, selfDraw: false },
    );
    expect(a.goldenWait).toBe(true);
    expect(b.goldenWait).toBe(true);
  });
});

describe('计分端到端与 scoreDecomps', () => {
  it('named 精确牌例（清一色/对对胡）+ additive 特征化', () => {
    const flushRules = hzRules();
    const flush = scoreBestHand({
      hand: H('123456789m111m中中'),
      melds: [],
      lackSuit: 2,
      winningTile: t(0, 1),
      context: EMPTY_HU_CONTEXT,
      rules: flushRules,
    });
    expect(flush.baseName).toBe('qingYiSe');
    expect(flush.fan).toBe(4);
    expect(flush.items).toEqual(['清一色+3', '根+1']);

    const pungs = scoreBestHand({
      hand: H('111m222m333m444m55p'),
      melds: [],
      lackSuit: 2,
      winningTile: t(1, 5),
      context: EMPTY_HU_CONTEXT,
      rules: hzRules(),
    });
    expect(pungs.baseName).toBe('duiDuiHu');
    expect(pungs.fan).toBe(3);
    expect(pungs.items).toEqual(['对对胡+2', '金钩钓+1']);

    const additiveRules = hzRules({
      top: {
        scoringPolicy: 'additive',
        fanBase: 0,
        fanCap: 3,
        additiveFanTable: {
          root: 1,
          allPungs: 1,
          goldenWait: 1,
          fullFlush: 2,
          sevenPairs: 2,
          winAfterKong: 1,
          shootAfterKong: 1,
          robbingKong: 1,
          underTheSea: 1,
        },
      },
    });
    const additive = scoreBestHand({
      hand: H('111m222m333m444m55p'),
      melds: [],
      lackSuit: 2,
      winningTile: t(1, 5),
      context: EMPTY_HU_CONTEXT,
      rules: additiveRules,
    });
    expect(additive.baseName).toBe('sbr');
    expect(additive.fan).toBe(2);
    expect(additive.multiplier).toBe(4);
    expect(additive.items).toEqual(['碰碰胡+1', '金钩钓+1']);

    const additiveOff = scoreBestHand({
      hand: H('111m222m333m444m55p'),
      melds: [],
      lackSuit: 2,
      winningTile: t(1, 5),
      context: EMPTY_HU_CONTEXT,
      rules: hzRules({
        hz: { fan: { goldenWaitMode: 'off' } },
        top: {
          scoringPolicy: 'additive',
          fanBase: 0,
          fanCap: 3,
          additiveFanTable: additiveRules.additiveFanTable,
        },
      }),
    });
    expect(additiveOff.fan).toBe(1);
    expect(additiveOff.items).toEqual(['碰碰胡+1']);
  });

  it('scoreDecomps：与 scoreBestHand 等值、hz tie-break 输入顺序无关、普通局保留首个、空分解抛错', () => {
    const hand = H('111222333444m55p');
    const rules = hzRules();
    const decomps = huDecompositions(hand, [], 2, huWildcardOptionsOf(rules));
    const expected = scoreBestHand({
      hand,
      melds: [],
      lackSuit: 2,
      winningTile: t(1, 5),
      context: EMPTY_HU_CONTEXT,
      rules,
    });
    const direct = scoreDecomps(decomps, {
      hand,
      melds: [],
      winningTile: t(1, 5),
      context: EMPTY_HU_CONTEXT,
      rules,
    });
    expect(direct).toEqual(expected);
    expect(decompositionTieKey(decomps[0]!)).toBe(
      decompositionTieKey({ ...decomps[0]! }),
    );

    // 两个同分（平胡）分解，仅 sets 不同
    const decX = decompOf([TRIPLET(0), SEQ(1), SEQ(1), SEQ(1)], 13);
    const decY = decompOf([SEQ(0), SEQ(0), SEQ(0), TRIPLET(3)], 13);
    const keyX = decompositionTieKey(decX);
    const keyY = decompositionTieKey(decY);
    expect(keyX).not.toBe(keyY);
    const minKey = keyX < keyY ? keyX : keyY;
    const minDec = keyX < keyY ? decX : decY;
    const xy = scoreDecomps([decX, decY], {
      hand,
      melds: [],
      winningTile: t(1, 5),
      context: EMPTY_HU_CONTEXT,
      rules,
    });
    const yx = scoreDecomps([decY, decX], {
      hand,
      melds: [],
      winningTile: t(1, 5),
      context: EMPTY_HU_CONTEXT,
      rules,
    });
    expect(decompositionTieKey(minDec)).toBe(minKey);
    expect(xy.features.sets).toEqual(minDec.sets);
    expect(yx.features.sets).toEqual(minDec.sets);
    expect(xy.fan).toBe(1);
    expect(xy.items).toEqual(['平胡+1']);

    // 普通局（无 hz）tie-break 保持旧行为：保留先出现者
    const ordXY = scoreDecomps([decX, decY], {
      hand,
      melds: [],
      winningTile: t(1, 5),
      context: EMPTY_HU_CONTEXT,
      rules: DEFAULT_CHENGDU_RULES,
    });
    const ordYX = scoreDecomps([decY, decX], {
      hand,
      melds: [],
      winningTile: t(1, 5),
      context: EMPTY_HU_CONTEXT,
      rules: DEFAULT_CHENGDU_RULES,
    });
    expect(ordXY.features.sets).toEqual(decX.sets);
    expect(ordYX.features.sets).toEqual(decY.sets);

    expect(() =>
      scoreDecomps([], {
        hand,
        melds: [],
        winningTile: t(1, 5),
        context: EMPTY_HU_CONTEXT,
        rules,
      }),
    ).toThrow(ProtocolError);
  });
});
