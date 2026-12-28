/**
 * 紧凑性能路径等价性回归：
 * - tingResult / scoreCompactHuFan 与 huDecompositions + scoreDecomps 公共路径结果逐字一致；
 * - scoreBestHand(hz) 与 scoreDecomps(huDecompositions) 的 ScoreResult 深度一致（含代表分解）。
 */
import { describe, expect, it } from 'vitest';
import {
  MAHJONG_TILE_TYPES,
  tileFromType,
  type HzRulesConfig,
  type MahjongMeldView,
  type MahjongRulesConfig,
  type Tile,
} from '@fight-the-landlord/protocol';
import { DEFAULT_CHENGDU_HZ_RULES } from './rules';
import { EMPTY_HU_CONTEXT, type HuContext } from './features';
import { huDecompositions, type HuWildcardOptions } from './hu';
import { scoreBestHand, scoreDecomps } from './scoring';
import { tingResult, type TingResult } from './ting';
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

function hzRules(patch: {
  hongzhong?: Partial<HzRulesConfig['hongzhong']>;
  wildcard?: Partial<HzRulesConfig['wildcard']>;
  fan?: Partial<HzRulesConfig['fan']>;
  other?: Partial<HzRulesConfig['other']>;
  top?: Partial<MahjongRulesConfig>;
}): MahjongRulesConfig {
  const base = DEFAULT_CHENGDU_HZ_RULES;
  const hz = base.hz!;
  return {
    ...base,
    ...(patch.top ?? {}),
    hz: {
      hongzhong: { ...hz.hongzhong, ...(patch.hongzhong ?? {}) },
      wildcard: { ...hz.wildcard, ...(patch.wildcard ?? {}) },
      fan: { ...hz.fan, ...(patch.fan ?? {}) },
      other: { ...hz.other, ...(patch.other ?? {}) },
    },
  };
}

function referenceTing(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  lack: 0 | 1 | 2,
  rules: MahjongRulesConfig,
): TingResult {
  const options: HuWildcardOptions | null = huWildcardOptionsOf(rules);
  const hz = rules.hz ?? null;
  const naturalCounts = new Array<number>(MAHJONG_TILE_TYPES).fill(0);
  let redCount = 0;
  for (const tile of hand) {
    if (tile.s <= 2) naturalCounts[tile.s * 9 + (tile.r - 1)]! += 1;
    if (options && tile.s === options.wildcard.s && tile.r === options.wildcard.r) redCount += 1;
  }
  const tiles: Tile[] = [];
  let maxFan = 0;
  const consider = (tile: Tile): void => {
    const candidate = [...hand, tile];
    const decomps = huDecompositions(candidate, melds, lack, options);
    if (decomps.length === 0) return;
    const score = scoreDecomps(decomps, {
      hand: candidate,
      melds,
      winningTile: tile,
      context: EMPTY_HU_CONTEXT,
      rules,
    });
    if (score.fan < rules.minFanToHu) return;
    tiles.push(tile);
    if (score.fan > maxFan) maxFan = score.fan;
  };
  for (let type = 0; type < MAHJONG_TILE_TYPES; type += 1) {
    if (naturalCounts[type]! >= 4) continue;
    const tile = tileFromType(type);
    if (tile.s === lack) continue;
    consider(tile);
  }
  if (
    options &&
    hz &&
    hz.wildcard.asWinningTile &&
    hz.other.tingIncludesRedDragon &&
    redCount < 4
  ) {
    consider({ ...options.wildcard });
  }
  return { tiles, maxFan };
}

const WILD_PENG: MahjongMeldView = {
  kind: 'peng',
  tiles: [t(1, 5), t(1, 5), { ...RED }],
  effectiveType: 13,
  wildcardCount: 1,
  fromSeat: 1,
};
const HONOR_PENG: MahjongMeldView = {
  kind: 'peng',
  tiles: [{ ...RED }, { ...RED }, { ...RED }],
  effectiveType: 31,
  wildcardCount: 0,
  fromSeat: 1,
};

describe('紧凑评分路径与公共完整路径等价', () => {
  const tingCases: Array<{
    name: string;
    hand: Tile[];
    melds: MahjongMeldView[];
    rules: MahjongRulesConfig;
  }> = [
    { name: 'hz13 默认', hand: H('中中中中123456789m'), melds: [], rules: hzRules({}) },
    { name: '只胡红中 默认', hand: H('1111m444m555m666m'), melds: [], rules: hzRules({}) },
    {
      name: '只胡红中 不含红中候选',
      hand: H('1111m444m555m666m'),
      melds: [],
      rules: hzRules({ other: { tingIncludesRedDragon: false } }),
    },
    {
      name: 'allowOverFour=false',
      hand: H('1111m444m555m666m'),
      melds: [],
      rules: hzRules({ wildcard: { allowOverFour: false } }),
    },
    {
      name: '七对/龙七对链路',
      hand: H('111m22m33m44p55p66p中'),
      melds: [],
      rules: hzRules({ fan: { wildcardLongQiDui: true, wildcardRoot: true } }),
    },
    {
      name: '七对禁用',
      hand: H('112233m445566p中中'),
      melds: [],
      rules: hzRules({ fan: { sevenPairsWithWildcard: false } }),
    },
    {
      name: 'substituteLackSuit=true',
      hand: H('中中中中123m456m789m5p'),
      melds: [],
      rules: hzRules({ wildcard: { substituteLackSuit: true } }),
    },
    {
      name: 'useInClaims 癞子副露',
      hand: H('中123456789m'),
      melds: [WILD_PENG],
      rules: hzRules({ wildcard: { useInClaims: true } }),
    },
    {
      name: 'meldable 红中字牌副露',
      hand: H('中123456789m'),
      melds: [HONOR_PENG],
      rules: hzRules({ hongzhong: { meldable: true } }),
    },
    {
      name: '金钩钓 effective + 全 258/根',
      hand: H('222m555m888m222p55p'),
      melds: [],
      rules: hzRules({ fan: { goldenWaitMode: 'effective' } }),
    },
    {
      name: 'additive 计分',
      hand: H('中中中中123456789m'),
      melds: [],
      rules: hzRules({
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
      }),
    },
    {
      name: 'effectivePatterns=false + 断幺九',
      hand: H('234m234m234m55p中中中'),
      melds: [],
      rules: hzRules({
        fan: { effectivePatterns: false },
        top: {
          optionalFans: {
            ...DEFAULT_CHENGDU_HZ_RULES.optionalFans,
            duanYaoJiu: 1,
          },
        },
      }),
    },
  ];

  for (const c of tingCases) {
    it(`tingResult 等价：${c.name}`, () => {
      const actual = tingResult(c.hand, c.melds, 2, c.rules);
      const expected = referenceTing(c.hand, c.melds, 2, c.rules);
      expect(actual).toEqual(expected);
    });
  }

  const scoreCases: Array<{
    name: string;
    hand: Tile[];
    melds: MahjongMeldView[];
    winning: Tile;
    context: HuContext;
    rules: MahjongRulesConfig;
  }> = [
    {
      name: 'hz14 默认 pingHu',
      hand: H('中中中中123456789m5p'),
      melds: [],
      winning: t(1, 5),
      context: EMPTY_HU_CONTEXT,
      rules: hzRules({}),
    },
    {
      name: '清龙七对 + wildcardRoot/LongQiDui',
      hand: H('111m22m33m44m55m66m中'),
      melds: [],
      winning: t(0, 2),
      context: EMPTY_HU_CONTEXT,
      rules: hzRules({ fan: { wildcardLongQiDui: true, wildcardRoot: true } }),
    },
    {
      name: '清一色 + 金钩钓 natural + 自摸 addFan',
      hand: H('111m222m333m444m中中'),
      melds: [],
      winning: t(0, 1),
      context: { ...EMPTY_HU_CONTEXT, selfDraw: true },
      rules: hzRules({
        top: {
          selfDrawMode: 'addFan',
          fanTable: { ...DEFAULT_CHENGDU_HZ_RULES.fanTable, ziMo: 1 },
        },
      }),
    },
    {
      name: '金钩钓 effective 红中胡',
      hand: H('111m222m333m555p中中'),
      melds: [],
      winning: { ...RED },
      context: { ...EMPTY_HU_CONTEXT, robbingKong: true },
      rules: hzRules({ fan: { goldenWaitMode: 'effective' } }),
    },
    {
      name: 'effectivePatterns=false + 天然字牌副露',
      hand: H('111m222m333m55p'),
      melds: [HONOR_PENG],
      winning: t(1, 5),
      context: EMPTY_HU_CONTEXT,
      rules: hzRules({ fan: { effectivePatterns: false, goldenWaitMode: 'off' } }),
    },
    {
      name: '癞子副露 + 龙七对禁用',
      hand: H('中123456789m1m'),
      melds: [WILD_PENG],
      winning: t(0, 1),
      context: EMPTY_HU_CONTEXT,
      rules: hzRules({
        wildcard: { useInClaims: true, allowOverFour: false },
        fan: { sevenPairsWithWildcard: false },
      }),
    },
    {
      name: '七对 wildcardLongQiDui=false',
      hand: H('111m22m33m44p55p66p中'),
      melds: [],
      winning: t(0, 1),
      context: EMPTY_HU_CONTEXT,
      rules: hzRules({}),
    },
    {
      name: 'additive + 上下文',
      hand: H('中中中中123456789m5p'),
      melds: [],
      winning: t(1, 5),
      context: { ...EMPTY_HU_CONTEXT, winAfterKong: true, selfDraw: true },
      rules: hzRules({
        top: {
          scoringPolicy: 'additive',
          fanBase: 0,
          fanCap: 3,
          selfDrawMode: 'addPoint',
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
      }),
    },
    {
      name: '天胡 early-return',
      hand: H('123456789m123p55p'),
      melds: [],
      winning: t(0, 1),
      context: { ...EMPTY_HU_CONTEXT, selfDraw: true, tianHu: true },
      rules: hzRules({
        top: {
          optionalFans: { ...DEFAULT_CHENGDU_HZ_RULES.optionalFans, tianHu: 6 },
        },
      }),
    },
    {
      name: '地胡 early-return',
      hand: H('123456789m123p55p'),
      melds: [],
      winning: t(0, 1),
      context: { ...EMPTY_HU_CONTEXT, diHu: true },
      rules: hzRules({
        top: {
          optionalFans: { ...DEFAULT_CHENGDU_HZ_RULES.optionalFans, diHu: 6 },
        },
      }),
    },
    {
      name: 'selfDrawMode=addBase selfDrawBonusBase',
      hand: H('中中中中123456789m5p'),
      melds: [],
      winning: t(1, 5),
      context: { ...EMPTY_HU_CONTEXT, selfDraw: true },
      rules: hzRules({ top: { selfDrawMode: 'addBase' } }),
    },
    {
      name: 'selfDrawMode=addPoint selfDrawBonusBase',
      hand: H('中中中中123456789m5p'),
      melds: [],
      winning: t(1, 5),
      context: { ...EMPTY_HU_CONTEXT, selfDraw: true },
      rules: hzRules({ top: { selfDrawMode: 'addPoint' } }),
    },
    {
      name: 'selfDrawMode=none',
      hand: H('中中中中123456789m5p'),
      melds: [],
      winning: t(1, 5),
      context: { ...EMPTY_HU_CONTEXT, selfDraw: true },
      rules: hzRules({ top: { selfDrawMode: 'none' } }),
    },
    {
      name: 'optionalFans perGang',
      hand: H('123m456m789m55p'),
      melds: [
        { kind: 'gang', tiles: [t(0, 1), t(0, 1), t(0, 1), t(0, 1)] },
      ],
      winning: t(1, 5),
      context: EMPTY_HU_CONTEXT,
      rules: hzRules({
        top: {
          optionalFans: { ...DEFAULT_CHENGDU_HZ_RULES.optionalFans, perGang: 1 },
        },
      }),
    },
    {
      name: 'optionalFans haiDi',
      hand: H('123456789m123p55p'),
      melds: [],
      winning: t(0, 1),
      context: { ...EMPTY_HU_CONTEXT, underTheSea: true },
      rules: hzRules({
        top: {
          optionalFans: { ...DEFAULT_CHENGDU_HZ_RULES.optionalFans, haiDi: 1 },
        },
      }),
    },
    {
      name: 'optionalFans shuangLong',
      hand: H('1111m2222m33p44p55p'),
      melds: [],
      winning: t(0, 1),
      context: EMPTY_HU_CONTEXT,
      rules: hzRules({
        top: {
          fanCap: 8,
          optionalFans: { ...DEFAULT_CHENGDU_HZ_RULES.optionalFans, shuangLong: 8 },
        },
      }),
    },
    {
      name: 'optionalFans sanLong',
      hand: H('1111m2222m3333m55p'),
      melds: [],
      winning: t(0, 1),
      context: EMPTY_HU_CONTEXT,
      rules: hzRules({
        top: {
          fanCap: 8,
          optionalFans: { ...DEFAULT_CHENGDU_HZ_RULES.optionalFans, sanLong: 8 },
        },
      }),
    },
    {
      name: 'fanCap 金钩钓 true/false 同 fan 时 items 决胜 + 多将牌构成',
      hand: H('111m222m333m444m中中'),
      melds: [],
      winning: t(0, 1),
      context: EMPTY_HU_CONTEXT,
      rules: hzRules({ top: { fanCap: 2 } }),
    },
    {
      name: 'additive + 七对',
      hand: H('112233m445566p77p'),
      melds: [],
      winning: t(0, 1),
      context: EMPTY_HU_CONTEXT,
      rules: hzRules({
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
      }),
    },
  ];

  for (const c of scoreCases) {
    it(`scoreBestHand 等价：${c.name}`, () => {
      const options = huWildcardOptionsOf(c.rules);
      const decomps = huDecompositions(c.hand, c.melds, 2, options);
      const expected = scoreDecomps(decomps, {
        hand: c.hand,
        melds: c.melds,
        winningTile: c.winning,
        context: c.context,
        rules: c.rules,
      });
      const actual = scoreBestHand({
        hand: c.hand,
        melds: c.melds,
        lackSuit: 2,
        winningTile: c.winning,
        context: c.context,
        rules: c.rules,
      });
      expect(actual).toEqual(expected);
    });
  }
});
