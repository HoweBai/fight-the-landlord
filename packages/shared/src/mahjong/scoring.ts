/**
 * 计分策略：
 * - `named`（成都）：取单一最高命名番 + 另加番；被取代的组成番不相加。
 * - `additive`（SBR）：规范特征逐项相加，3 番封顶。
 *
 * 多分解取最终番最大者；并列用固定优先级，保证真人/机器人/回放同结果。
 */
import {
  MAHJONG_FAN_INFO,
  ProtocolError,
  isRedDragon,
  tileFromType,
  tileType,
  type MahjongMeldView,
  type MahjongRulesConfig,
  type MahjongSuit,
  type Tile,
} from '@fight-the-landlord/protocol';
import {
  collectHuCompact,
  compareDecompositionKeys,
  decodeHuSets,
  huDecompositions,
  type Decomposition,
  type HuCompact,
} from './hu';
import { hzRulesOf, huWildcardOptionsOf } from './wildcard';
import {
  EMPTY_HU_CONTEXT,
  createHzFeatureContext,
  deriveFeatures,
  type HandFeatures,
  type HuContext,
} from './features';

export interface ScoreItem {
  name: string;
  fan: number;
}

export interface ScoreResult {
  fan: number;
  multiplier: number;
  items: string[];
  baseName: string;
  /** 自摸加底/加分的“每付款人额外 1×底”标记（0/1）。 */
  selfDrawBonusBase: number;
  features: HandFeatures;
}

/** 并列主番的固定优先级（越靠前越优先）。 */
export const NAMED_PRIORITY = [
  'qingLongQiDui',
  'qingQiDui',
  'qingYaoJiu',
  'longQiDui',
  'qingDui',
  'jiangDui',
  'qingYiSe',
  'daiYaoJiu',
  'qiDui',
  'duiDuiHu',
  'pingHu',
  'tianHu',
  'diHu',
  'shuangLong',
  'sanLong',
  'shiBaLuoHan',
] as const;

/** 番键 → 中文名：单一真源为 protocol 的 MAHJONG_FAN_INFO。 */
export const NAMED_LABELS: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(
    Object.entries(MAHJONG_FAN_INFO).map(([key, info]) => [key, info.label]),
  ),
);

function label(key: string): string {
  return NAMED_LABELS[key] ?? key;
}

function tableValue(table: Record<string, number>, key: string): number {
  return Number.isFinite(table[key]) ? (table[key] as number) : 0;
}

function push(items: ScoreItem[], name: string, fan: number): void {
  if (fan > 0) items.push({ name, fan });
}

function namedBase(features: HandFeatures, rules: MahjongRulesConfig): ScoreItem {
  const t = rules.fanTable;
  const candidates: ScoreItem[] = [];
  const add = (name: string, fan: number): void => {
    if (fan > 0) candidates.push({ name, fan });
  };
  add('pingHu', tableValue(t, 'pingHu'));
  if (features.allPungs) add('duiDuiHu', tableValue(t, 'duiDuiHu'));
  if (features.fullFlush) add('qingYiSe', tableValue(t, 'qingYiSe'));
  if (features.terminals) add('daiYaoJiu', tableValue(t, 'daiYaoJiu'));
  if (features.sevenPairs) add('qiDui', tableValue(t, 'qiDui'));
  if (features.fullFlush && features.allPungs) add('qingDui', tableValue(t, 'qingDui'));
  if (features.allPungs && features.all258) add('jiangDui', tableValue(t, 'jiangDui'));
  if (features.sevenPairs && features.dragonCount >= 1) add('longQiDui', tableValue(t, 'longQiDui'));
  if (features.fullFlush && features.sevenPairs) add('qingQiDui', tableValue(t, 'qingQiDui'));
  if (features.fullFlush && features.terminals) add('qingYaoJiu', tableValue(t, 'qingYaoJiu'));
  if (features.fullFlush && features.sevenPairs && features.dragonCount >= 1) {
    add('qingLongQiDui', tableValue(t, 'qingLongQiDui'));
  }

  const opt = rules.optionalFans;
  if (opt.shuangLong > 0 && features.sevenPairs && features.dragonCount >= 2) {
    add('shuangLong', opt.shuangLong);
  }
  if (opt.sanLong > 0 && features.sevenPairs && features.dragonCount >= 3) {
    add('sanLong', opt.sanLong);
  }
  if (opt.shiBaLuoHan > 0 && features.allPungs && features.kongCount >= 4) {
    add('shiBaLuoHan', opt.shiBaLuoHan);
  }
  if (opt.tianHu > 0 && features.context.tianHu) add('tianHu', opt.tianHu);
  if (opt.diHu > 0 && features.context.diHu) add('diHu', opt.diHu);

  const priority = (name: string): number => {
    const idx = NAMED_PRIORITY.indexOf(name as (typeof NAMED_PRIORITY)[number]);
    return idx < 0 ? NAMED_PRIORITY.length : idx;
  };
  const sorted = candidates.sort(
    (a, b) => b.fan - a.fan || priority(a.name) - priority(b.name) || a.name.localeCompare(b.name),
  );
  return sorted[0] ?? { name: 'pingHu', fan: Math.max(1, rules.fanBase) };
}

function scoreNamed(features: HandFeatures, rules: MahjongRulesConfig): ScoreResult {
  const base = namedBase(features, rules);
  const items: ScoreItem[] = [base];
  let fan = base.fan;
  const t = rules.fanTable;
  const ctx = features.context;

  if (base.name === 'tianHu' || base.name === 'diHu') {
    const capped = Math.min(rules.fanCap, fan);
    return {
      fan: capped,
      multiplier: 2 ** Math.max(0, capped - rules.fanBase),
      items: [`${label(base.name)}+${base.fan}`],
      baseName: base.name,
      selfDrawBonusBase: 0,
      features,
    };
  }

  if (ctx.winAfterKong) {
    const v = tableValue(t, 'gangShangHua');
    fan += v;
    push(items, 'gangShangHua', v);
  }
  if (ctx.shootAfterKong) {
    const v = tableValue(t, 'gangShangPao');
    fan += v;
    push(items, 'gangShangPao', v);
  }
  if (ctx.robbingKong) {
    const v = tableValue(t, 'qiangGangHu');
    fan += v;
    push(items, 'qiangGangHu', v);
  }
  if (features.goldenWait) {
    const v = tableValue(t, 'jinGouDiao');
    fan += v;
    push(items, 'jinGouDiao', v);
  }

  const longBase = base.name === 'longQiDui' || base.name === 'qingLongQiDui';
  const rootsForFan = Math.max(0, features.rootCount - (longBase ? 1 : 0));
  const genFan = tableValue(t, 'gen') * rootsForFan;
  fan += genFan;
  push(items, 'gen', genFan);

  if (ctx.selfDraw && rules.selfDrawMode === 'addFan') {
    const v = tableValue(t, 'ziMo');
    fan += v;
    push(items, 'ziMo', v);
  }
  if (!features.hasTerminalTile) {
    const v = rules.optionalFans.duanYaoJiu;
    fan += v;
    push(items, 'duanYaoJiu', v);
  }
  if (ctx.underTheSea) {
    const v = rules.optionalFans.haiDi;
    fan += v;
    push(items, 'haiDi', v);
  }
  if (features.kongCount > 0) {
    const v = rules.optionalFans.perGang * features.kongCount;
    fan += v;
    push(items, 'perGang', v);
  }

  const capped = Math.min(rules.fanCap, fan);
  const selfDrawBonusBase =
    ctx.selfDraw && (rules.selfDrawMode === 'addBase' || rules.selfDrawMode === 'addPoint') ? 1 : 0;
  return {
    fan: capped,
    multiplier: 2 ** Math.max(0, capped - rules.fanBase),
    items: items.map((i) => `${label(i.name)}+${i.fan}`),
    baseName: base.name,
    selfDrawBonusBase,
    features,
  };
}

function scoreAdditive(features: HandFeatures, rules: MahjongRulesConfig): ScoreResult {
  const t = rules.additiveFanTable;
  const items: ScoreItem[] = [];
  let fan = 0;
  const add = (key: string, n: number): void => {
    const v = tableValue(t, key) * n;
    fan += v;
    push(items, key, v);
  };
  add('root', features.rootCount);
  if (features.allPungs) add('allPungs', 1);
  if (features.goldenWait) add('goldenWait', 1);
  if (features.fullFlush) add('fullFlush', 1);
  if (features.sevenPairs) add('sevenPairs', 1);
  if (features.context.winAfterKong) add('winAfterKong', 1);
  if (features.context.shootAfterKong) add('shootAfterKong', 1);
  if (features.context.robbingKong) add('robbingKong', 1);
  if (features.context.underTheSea) add('underTheSea', 1);

  if (features.context.selfDraw && rules.selfDrawMode === 'addFan') {
    const v = tableValue(rules.fanTable, 'ziMo');
    fan += v;
    push(items, 'ziMo', v);
  }
  const capped = Math.min(rules.fanCap, fan);
  const selfDrawBonusBase =
    features.context.selfDraw &&
    (rules.selfDrawMode === 'addBase' || rules.selfDrawMode === 'addPoint')
      ? 1
      : 0;
  return {
    fan: capped,
    multiplier: 2 ** Math.max(0, capped - rules.fanBase),
    items: items.map((i) => `${label(i.name)}+${i.fan}`),
    baseName: 'sbr',
    selfDrawBonusBase,
    features,
  };
}

export function scoreFeatures(features: HandFeatures, rules: MahjongRulesConfig): ScoreResult {
  return rules.scoringPolicy === 'additive'
    ? scoreAdditive(features, rules)
    : scoreNamed(features, rules);
}

export interface ScoreInput {
  hand: readonly Tile[];
  melds: readonly MahjongMeldView[];
  lackSuit?: MahjongSuit;
  winningTile: Tile;
  context: HuContext;
  rules: MahjongRulesConfig;
}

/** 复用已算分解计分；hf 存在时并列追加完整规范分解键决胜（输入顺序无关）。 */
export function scoreDecomps(
  decomps: readonly Decomposition[],
  input: ScoreInput,
): ScoreResult {
  if (decomps.length === 0) throw new ProtocolError('手牌不是合法胡牌型');
  const hz = hzRulesOf(input.rules);
  const hzActive = hz !== null;
  const featureCtx = hzActive
    ? createHzFeatureContext(input.hand, input.melds, input.rules.rootIncludesKong)
    : undefined;
  let best: ScoreResult | undefined;
  let bestIndex = -1;
  for (let i = 0; i < decomps.length; i += 1) {
    const decomp = decomps[i]!;
    const features = deriveFeatures(
      input.hand,
      input.melds,
      decomp,
      input.winningTile,
      input.context,
      input.rules.rootIncludesKong,
      hz,
      featureCtx,
    );
    const score = scoreFeatures(features, input.rules);
    if (best === undefined) {
      best = score;
      bestIndex = i;
      continue;
    }
    let better = false;
    if (score.fan !== best.fan) {
      better = score.fan > best.fan;
    } else if (score.multiplier !== best.multiplier) {
      better = score.multiplier > best.multiplier;
    } else {
      const itemsA = score.items.join('|');
      const itemsB = best.items.join('|');
      if (itemsA !== itemsB) better = itemsA < itemsB;
      else if (hzActive) better = compareDecompositionKeys(decomp, decomps[bestIndex]!) < 0;
    }
    if (better) {
      best = score;
      bestIndex = i;
    }
  }
  return best!;
}

const NAMED_PRIORITY_INDEX: Readonly<Record<string, number>> = Object.freeze(
  Object.fromEntries(NAMED_PRIORITY.map((name, index) => [name, index])),
);

function pickNamedBase(
  features: HandFeatures,
  rules: MahjongRulesConfig,
): { name: string; fan: number } {
  const t = rules.fanTable;
  const opt = rules.optionalFans;
  let baseName = 'pingHu';
  let baseFan = Math.max(1, rules.fanBase);
  let hasCandidate = false;
  const priority = (name: string): number =>
    NAMED_PRIORITY_INDEX[name] ?? NAMED_PRIORITY.length;
  const consider = (name: string, fan: number): void => {
    if (fan <= 0) return;
    if (
      !hasCandidate ||
      fan > baseFan ||
      (fan === baseFan &&
        (priority(name) < priority(baseName) ||
          (priority(name) === priority(baseName) && name.localeCompare(baseName) < 0)))
    ) {
      baseName = name;
      baseFan = fan;
      hasCandidate = true;
    }
  };
  consider('pingHu', tableValue(t, 'pingHu'));
  if (features.allPungs) consider('duiDuiHu', tableValue(t, 'duiDuiHu'));
  if (features.fullFlush) consider('qingYiSe', tableValue(t, 'qingYiSe'));
  if (features.terminals) consider('daiYaoJiu', tableValue(t, 'daiYaoJiu'));
  if (features.sevenPairs) consider('qiDui', tableValue(t, 'qiDui'));
  if (features.fullFlush && features.allPungs) consider('qingDui', tableValue(t, 'qingDui'));
  if (features.allPungs && features.all258) consider('jiangDui', tableValue(t, 'jiangDui'));
  if (features.sevenPairs && features.dragonCount >= 1) {
    consider('longQiDui', tableValue(t, 'longQiDui'));
  }
  if (features.fullFlush && features.sevenPairs) consider('qingQiDui', tableValue(t, 'qingQiDui'));
  if (features.fullFlush && features.terminals) {
    consider('qingYaoJiu', tableValue(t, 'qingYaoJiu'));
  }
  if (features.fullFlush && features.sevenPairs && features.dragonCount >= 1) {
    consider('qingLongQiDui', tableValue(t, 'qingLongQiDui'));
  }
  if (opt.shuangLong > 0 && features.sevenPairs && features.dragonCount >= 2) {
    consider('shuangLong', opt.shuangLong);
  }
  if (opt.sanLong > 0 && features.sevenPairs && features.dragonCount >= 3) {
    consider('sanLong', opt.sanLong);
  }
  if (opt.shiBaLuoHan > 0 && features.allPungs && features.kongCount >= 4) {
    consider('shiBaLuoHan', opt.shiBaLuoHan);
  }
  if (opt.tianHu > 0 && features.context.tianHu) consider('tianHu', opt.tianHu);
  if (opt.diHu > 0 && features.context.diHu) consider('diHu', opt.diHu);
  return { name: baseName, fan: baseFan };
}

/** 与 scoreNamed 完全同口径，仅求封顶 fan（紧凑性能路径，不构造 items/标签）。 */
function compactNamedFan(features: HandFeatures, rules: MahjongRulesConfig): number {
  const t = rules.fanTable;
  const opt = rules.optionalFans;
  const base = pickNamedBase(features, rules);
  if (base.name === 'tianHu' || base.name === 'diHu') {
    return Math.min(rules.fanCap, base.fan);
  }
  let fan = base.fan;
  const ctx = features.context;
  if (ctx.winAfterKong) fan += tableValue(t, 'gangShangHua');
  if (ctx.shootAfterKong) fan += tableValue(t, 'gangShangPao');
  if (ctx.robbingKong) fan += tableValue(t, 'qiangGangHu');
  if (features.goldenWait) fan += tableValue(t, 'jinGouDiao');
  const longBase = base.name === 'longQiDui' || base.name === 'qingLongQiDui';
  const rootsForFan = Math.max(0, features.rootCount - (longBase ? 1 : 0));
  fan += tableValue(t, 'gen') * rootsForFan;
  if (ctx.selfDraw && rules.selfDrawMode === 'addFan') fan += tableValue(t, 'ziMo');
  if (!features.hasTerminalTile) fan += opt.duanYaoJiu;
  if (ctx.underTheSea) fan += opt.haiDi;
  if (features.kongCount > 0) fan += opt.perGang * features.kongCount;
  return Math.min(rules.fanCap, fan);
}

interface FastScoreInfo {
  fan: number;
  multiplier: number;
  items: string[];
  baseName: string;
  selfDrawBonusBase: number;
}

function fastNamedScore(features: HandFeatures, rules: MahjongRulesConfig): FastScoreInfo {
  const t = rules.fanTable;
  const opt = rules.optionalFans;
  const base = pickNamedBase(features, rules);
  if (base.name === 'tianHu' || base.name === 'diHu') {
    const capped = Math.min(rules.fanCap, base.fan);
    return {
      fan: capped,
      multiplier: 2 ** Math.max(0, capped - rules.fanBase),
      items: [`${label(base.name)}+${base.fan}`],
      baseName: base.name,
      selfDrawBonusBase: 0,
    };
  }
  const items: string[] = [`${label(base.name)}+${base.fan}`];
  let fan = base.fan;
  const push = (name: string, value: number): void => {
    if (value > 0) {
      fan += value;
      items.push(`${label(name)}+${value}`);
    }
  };
  const ctx = features.context;
  if (ctx.winAfterKong) push('gangShangHua', tableValue(t, 'gangShangHua'));
  if (ctx.shootAfterKong) push('gangShangPao', tableValue(t, 'gangShangPao'));
  if (ctx.robbingKong) push('qiangGangHu', tableValue(t, 'qiangGangHu'));
  if (features.goldenWait) push('jinGouDiao', tableValue(t, 'jinGouDiao'));
  const longBase = base.name === 'longQiDui' || base.name === 'qingLongQiDui';
  const rootsForFan = Math.max(0, features.rootCount - (longBase ? 1 : 0));
  push('gen', tableValue(t, 'gen') * rootsForFan);
  if (ctx.selfDraw && rules.selfDrawMode === 'addFan') push('ziMo', tableValue(t, 'ziMo'));
  if (!features.hasTerminalTile) push('duanYaoJiu', opt.duanYaoJiu);
  if (ctx.underTheSea) push('haiDi', opt.haiDi);
  if (features.kongCount > 0) push('perGang', opt.perGang * features.kongCount);
  const capped = Math.min(rules.fanCap, fan);
  const selfDrawBonusBase =
    ctx.selfDraw && (rules.selfDrawMode === 'addBase' || rules.selfDrawMode === 'addPoint') ? 1 : 0;
  return {
    fan: capped,
    multiplier: 2 ** Math.max(0, capped - rules.fanBase),
    items,
    baseName: base.name,
    selfDrawBonusBase,
  };
}

function fastAdditiveScore(features: HandFeatures, rules: MahjongRulesConfig): FastScoreInfo {
  const t = rules.additiveFanTable;
  const items: string[] = [];
  let fan = 0;
  const add = (name: string, count: number): void => {
    const value = tableValue(t, name) * count;
    if (value > 0) {
      fan += value;
      items.push(`${label(name)}+${value}`);
    }
  };
  add('root', features.rootCount);
  if (features.allPungs) add('allPungs', 1);
  if (features.goldenWait) add('goldenWait', 1);
  if (features.fullFlush) add('fullFlush', 1);
  if (features.sevenPairs) add('sevenPairs', 1);
  const ctx = features.context;
  if (ctx.winAfterKong) add('winAfterKong', 1);
  if (ctx.shootAfterKong) add('shootAfterKong', 1);
  if (ctx.robbingKong) add('robbingKong', 1);
  if (ctx.underTheSea) add('underTheSea', 1);
  if (ctx.selfDraw && rules.selfDrawMode === 'addFan') add('ziMo', tableValue(rules.fanTable, 'ziMo'));
  const capped = Math.min(rules.fanCap, fan);
  const selfDrawBonusBase =
    ctx.selfDraw && (rules.selfDrawMode === 'addBase' || rules.selfDrawMode === 'addPoint') ? 1 : 0;
  return {
    fan: capped,
    multiplier: 2 ** Math.max(0, capped - rules.fanBase),
    items,
    baseName: 'sbr',
    selfDrawBonusBase,
  };
}

/** 与 scoreAdditive 完全同口径，仅求封顶 fan。 */
function compactAdditiveFan(features: HandFeatures, rules: MahjongRulesConfig): number {
  const t = rules.additiveFanTable;
  let fan = 0;
  if (features.rootCount > 0) fan += tableValue(t, 'root') * features.rootCount;
  if (features.allPungs) fan += tableValue(t, 'allPungs');
  if (features.goldenWait) fan += tableValue(t, 'goldenWait');
  if (features.fullFlush) fan += tableValue(t, 'fullFlush');
  if (features.sevenPairs) fan += tableValue(t, 'sevenPairs');
  const ctx = features.context;
  if (ctx.winAfterKong) fan += tableValue(t, 'winAfterKong');
  if (ctx.shootAfterKong) fan += tableValue(t, 'shootAfterKong');
  if (ctx.robbingKong) fan += tableValue(t, 'robbingKong');
  if (ctx.underTheSea) fan += tableValue(t, 'underTheSea');
  if (ctx.selfDraw && rules.selfDrawMode === 'addFan') {
    fan += tableValue(rules.fanTable, 'ziMo');
  }
  return Math.min(rules.fanCap, fan);
}

/** ting 紧凑路径：与 huDecompositions + scoreDecomps 同集合/同口径，仅求最大 fan。 */
export function scoreCompactHuFan(
  compact: HuCompact,
  input: {
    hand: readonly Tile[];
    melds: readonly MahjongMeldView[];
    winningTile: Tile;
    rules: MahjongRulesConfig;
  },
): { found: boolean; fan: number } {
  const hz = hzRulesOf(input.rules);
  if (!hz) throw new ProtocolError('紧凑评分仅适用于 chengdu_hz 规则');
  const rules = input.rules;
  const ctx = createHzFeatureContext(input.hand, input.melds, rules.rootIncludesKong);
  const goldenDelta =
    rules.scoringPolicy === 'additive'
      ? tableValue(rules.additiveFanTable, 'goldenWait')
      : tableValue(rules.fanTable, 'jinGouDiao');
  const effectivePatterns = hz.fan.effectivePatterns;
  const additivePolicy = rules.scoringPolicy === 'additive';
  const wildcardRoot = hz.fan.wildcardRoot;
  const wildcardLongQiDui = hz.fan.wildcardLongQiDui;
  const gwMode = hz.fan.goldenWaitMode;
  const naturalCounts = ctx.naturalCounts;
  const naturalQuads = ctx.naturalQuads;
  const naturalKongs = ctx.naturalKongs;
  const kongCount = ctx.kongCount;
  const meldTypes = ctx.effectiveMeldTypes;
  let meldSuit = -2; // -2 = 无副露；-1 = 含字牌/混花色；>=0 = 单一数牌花色
  if (meldTypes.length > 0) {
    const firstMeldType = meldTypes[0]!;
    if (firstMeldType < 0 || firstMeldType >= 27) {
      meldSuit = -1;
    } else {
      const s0 = Math.floor(firstMeldType / 9);
      meldSuit = meldTypes.every(
        (type) => type >= 0 && type < 27 && Math.floor(type / 9) === s0,
      )
        ? s0
        : -1;
    }
  }
  const meldAll258 = meldTypes.every(
    (type) => type >= 0 && type < 27 && [2, 5, 8].includes((type % 9) + 1),
  );
  const meldAllTerminal = meldTypes.every(
    (type) => type >= 0 && type < 27 && ((type % 9) + 1 === 1 || (type % 9) + 1 === 9),
  );
  const meldHasTerminalEffective = ctx.hasTerminalMeldsEffective;
  const meldHasTerminalNatural = ctx.hasTerminalMeldsNatural;
  const meldAllPungs = input.melds.every((meld) => meld.kind !== 'chi');
  const hasWild = compact.wildcardsUsed > 0 || ctx.hasWildcardMeldSubstitution;
  const patternsEnabled = effectivePatterns || !hasWild;
  const winningIsRed = isRedDragon(input.winningTile);
  const winType = tileType(input.winningTile);

  // 复用同一个 features 视图对象，避免每个结构分配
  const view: HandFeatures = {
    sevenPairs: false,
    allPungs: false,
    goldenWait: false,
    fullFlush: false,
    terminals: false,
    all258: false,
    hasTerminalTile: false,
    rootCount: 0,
    dragonCount: 0,
    kongCount,
    pairType: 0,
    sets: [],
    winningTile: input.winningTile,
    context: EMPTY_HU_CONTEXT,
  };
  const eff = new Array<number>(27).fill(0);
  let found = false;
  let bestFan = 0;

  for (const structure of compact.standard) {
    eff.fill(0);
    eff[structure.pair]! += 2;
    let setsAllTriplets = true;
    let setsTerminalOk = true;
    for (let i = 0; i < compact.needSets; i += 1) {
      const id = (structure.setsPacked >> (i * 6)) & 63;
      if (id >= 27) {
        const start = id - 27;
        eff[start]! += 3;
        const rank = (start % 9) + 1;
        if (rank !== 1 && rank !== 9) setsTerminalOk = false;
      } else {
        setsAllTriplets = false;
        eff[id]! += 1;
        eff[id + 1]! += 1;
        eff[id + 2]! += 1;
        const rank = (id % 9) + 1;
        if (rank !== 1 && rank !== 7) setsTerminalOk = false;
      }
    }
    if (compact.meldCounts) {
      let tooMany = false;
      for (let type = 0; type < 27; type += 1) {
        if (eff[type]! + compact.meldCounts[type]! > 4) {
          tooMany = true;
          break;
        }
      }
      if (tooMany) continue;
    }
    let suit = -1;
    let sameSuit = true;
    let only258 = true;
    let hasTerminal = false;
    for (let type = 0; type < 27; type += 1) {
      if (eff[type]! <= 0) continue;
      const typeSuit = Math.floor(type / 9);
      if (suit < 0) suit = typeSuit;
      else if (typeSuit !== suit) sameSuit = false;
      const rank = (type % 9) + 1;
      if (rank !== 2 && rank !== 5 && rank !== 8) only258 = false;
      if (rank === 1 || rank === 9) hasTerminal = true;
    }
    let fullFlush = false;
    let allPungs = false;
    let terminals = false;
    let all258 = false;
    if (patternsEnabled) {
      fullFlush =
        suit >= 0 && sameSuit && (meldSuit === -2 || meldSuit === suit);
      allPungs = setsAllTriplets && meldAllPungs;
      all258 = only258 && meldAll258;
      const pairRank = (structure.pair % 9) + 1;
      terminals =
        setsTerminalOk &&
        meldAllTerminal &&
        (pairRank === 1 || pairRank === 9);
    }
    let hasTerminalTile = patternsEnabled
      ? hasTerminal || meldHasTerminalEffective
      : false;
    if (!effectivePatterns) {
      hasTerminalTile = ctx.naturalHasTerminal || meldHasTerminalNatural;
    }
    let rootCount = naturalQuads + naturalKongs;
    if (wildcardRoot) {
      for (let type = 0; type < 27; type += 1) {
        if (eff[type]! >= 4 && naturalCounts[type]! < 4) rootCount += 1;
      }
    }
    view.sevenPairs = false;
    view.allPungs = allPungs;
    view.goldenWait = false;
    view.fullFlush = fullFlush;
    view.terminals = terminals;
    view.all258 = all258;
    view.hasTerminalTile = hasTerminalTile;
    view.rootCount = rootCount;
    view.dragonCount = 0;
    view.pairType = structure.pair;
    let fan = additivePolicy ? compactAdditiveFan(view, rules) : compactNamedFan(view, rules);
    if (allPungs && gwMode !== 'off' && goldenDelta > 0) {
      // 将牌构成位 idx=nat*3+wild：nat>=1 为 bit3..8，wild>=1 为 bit1/2/4/5/7/8
      const canGolden = winningIsRed
        ? gwMode === 'effective' && (structure.variantMask & 0b110110110) !== 0
        : structure.pair === winType && (structure.variantMask & 0b111111000) !== 0;
      if (canGolden) fan = Math.min(rules.fanCap, fan + goldenDelta);
    }
    found = true;
    if (fan > bestFan) bestFan = fan;
  }

  for (const counts of compact.sevenPairs) {
    if (compact.meldCounts) {
      let tooMany = false;
      for (let type = 0; type < 27; type += 1) {
        if (counts[type]! + compact.meldCounts[type]! > 4) {
          tooMany = true;
          break;
        }
      }
      if (tooMany) continue;
    }
    let suit = -1;
    let sameSuit = true;
    let only258 = true;
    let allTerminals = true;
    let hasTerminal = false;
    for (let type = 0; type < 27; type += 1) {
      if (counts[type]! <= 0) continue;
      const typeSuit = Math.floor(type / 9);
      if (suit < 0) suit = typeSuit;
      else if (typeSuit !== suit) sameSuit = false;
      const rank = (type % 9) + 1;
      if (rank !== 2 && rank !== 5 && rank !== 8) only258 = false;
      if (rank === 1 || rank === 9) hasTerminal = true;
      else allTerminals = false;
    }
    let fullFlush = false;
    let terminals = false;
    let all258 = false;
    if (patternsEnabled) {
      fullFlush =
        suit >= 0 && sameSuit && (meldSuit === -2 || meldSuit === suit);
      terminals = allTerminals;
      all258 = only258 && meldAll258;
    }
    let hasTerminalTile = patternsEnabled
      ? hasTerminal || meldHasTerminalEffective
      : false;
    if (!effectivePatterns) {
      hasTerminalTile = ctx.naturalHasTerminal || meldHasTerminalNatural;
    }
    let rootCount = naturalQuads + naturalKongs;
    if (wildcardRoot) {
      for (let type = 0; type < 27; type += 1) {
        if (counts[type]! >= 4 && naturalCounts[type]! < 4) rootCount += 1;
      }
    }
    let dragonCount = 0;
    if (wildcardLongQiDui) {
      for (let type = 0; type < 27; type += 1) {
        if (counts[type]! >= 4) dragonCount += 1;
      }
    } else {
      dragonCount = naturalCounts.filter((n) => n === 4).length;
    }
    view.sevenPairs = true;
    view.allPungs = false;
    view.goldenWait = false;
    view.fullFlush = fullFlush;
    view.terminals = terminals;
    view.all258 = all258;
    view.hasTerminalTile = hasTerminalTile;
    view.rootCount = rootCount;
    view.dragonCount = dragonCount;
    view.pairType = -1;
    const fan = additivePolicy ? compactAdditiveFan(view, rules) : compactNamedFan(view, rules);
    found = true;
    if (fan > bestFan) bestFan = fan;
  }

  return { found, fan: found ? bestFan : 0 };
}

type CompactWinner =
  | { kind: 'standard'; pair: number; setsPacked: number; nat: number; wild: number }
  | { kind: 'seven'; counts: number[] };

function decompFromCompact(
  compact: HuCompact,
  winner: CompactWinner,
): Decomposition {
  if (winner.kind === 'seven') {
    const tiles: Tile[] = [];
    for (let type = 0; type < 27; type += 1) {
      for (let i = 0; i < winner.counts[type]!; i += 1) tiles.push(tileFromType(type));
    }
    return {
      sets: [],
      pair: -1,
      sevenPairs: true,
      quadTypes: [...compact.quadTypes],
      wildcardsUsed: compact.wildcardsUsed,
      effectiveHandTiles: tiles,
      pairNaturalCount: 0,
      pairWildcards: 0,
    };
  }
  const sets = decodeHuSets(winner.setsPacked, compact.needSets);
  const eff = new Array<number>(27).fill(0);
  eff[winner.pair]! += 2;
  for (const set of sets) {
    if (set.kind === 'triplet') eff[set.start]! += 3;
    else {
      eff[set.start]! += 1;
      eff[set.start + 1]! += 1;
      eff[set.start + 2]! += 1;
    }
  }
  const tiles: Tile[] = [];
  for (let type = 0; type < 27; type += 1) {
    for (let i = 0; i < eff[type]!; i += 1) tiles.push(tileFromType(type));
  }
  return {
    sets,
    pair: winner.pair,
    sevenPairs: false,
    quadTypes: [...compact.quadTypes],
    wildcardsUsed: compact.wildcardsUsed,
    effectiveHandTiles: tiles,
    pairNaturalCount: winner.nat,
    pairWildcards: winner.wild,
  };
}

function compareKeySegment(a: string, b: string, isLast: boolean): number {
  if (a === b) return 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i += 1) {
    const ca = a.charCodeAt(i);
    const cb = b.charCodeAt(i);
    if (ca !== cb) return ca - cb;
  }
  if (isLast) return a.length - b.length;
  return a.length < b.length ? 1 : -1;
}

const PAIR_LEX_RANK: ReadonlyMap<number, number> = new Map(
  Array.from({ length: 28 }, (_, i) => i - 1)
    .sort((a, b) => compareKeySegment(String(a), String(b), false))
    .map((value, rank) => [value, rank] as const),
);

function compareCompactKeys(
  kind: 's' | '7',
  pair: number,
  nat: number,
  wild: number,
  setsKey: string,
  effKey: string,
  bestKind: 's' | '7',
  bestPair: number,
  bestNat: number,
  bestWild: number,
  bestSetsKey: string,
  bestEffKey: string,
): number {
  if (kind !== bestKind) return kind === '7' ? -1 : 1;
  let c = (PAIR_LEX_RANK.get(pair) ?? 0) - (PAIR_LEX_RANK.get(bestPair) ?? 0);
  if (c !== 0) return c;
  if (nat !== bestNat) return nat - bestNat;
  if (wild !== bestWild) return wild - bestWild;
  c = compareKeySegment(setsKey, bestSetsKey, false);
  if (c !== 0) return c;
  return compareKeySegment(effKey, bestEffKey, false);
}

function scoreBestHandCompact(
  input: ScoreInput & { lackSuit: MahjongSuit },
  hz: NonNullable<ReturnType<typeof hzRulesOf>>,
): ScoreResult {
  const rules = input.rules;
  const compact = collectHuCompact(
    input.hand,
    input.melds,
    input.lackSuit,
    huWildcardOptionsOf(rules)!,
  );
  if (!compact) throw new ProtocolError('手牌不是合法胡牌型');
  const ctx = createHzFeatureContext(input.hand, input.melds, rules.rootIncludesKong);
  const additivePolicy = rules.scoringPolicy === 'additive';
  const effectivePatterns = hz.fan.effectivePatterns;
  const wildcardRoot = hz.fan.wildcardRoot;
  const wildcardLongQiDui = hz.fan.wildcardLongQiDui;
  const gwMode = hz.fan.goldenWaitMode;
  const goldenDelta =
    rules.scoringPolicy === 'additive'
      ? tableValue(rules.additiveFanTable, 'goldenWait')
      : tableValue(rules.fanTable, 'jinGouDiao');
  const naturalCounts = ctx.naturalCounts;
  const naturalQuads = ctx.naturalQuads;
  const naturalKongs = ctx.naturalKongs;
  const kongCount = ctx.kongCount;
  const meldTypes = ctx.effectiveMeldTypes;
  let meldSuit = -2;
  if (meldTypes.length > 0) {
    const firstMeldType = meldTypes[0]!;
    if (firstMeldType < 0 || firstMeldType >= 27) {
      meldSuit = -1;
    } else {
      const s0 = Math.floor(firstMeldType / 9);
      meldSuit = meldTypes.every(
        (type) => type >= 0 && type < 27 && Math.floor(type / 9) === s0,
      )
        ? s0
        : -1;
    }
  }
  const meldAll258 = meldTypes.every(
    (type) => type >= 0 && type < 27 && [2, 5, 8].includes((type % 9) + 1),
  );
  const meldAllTerminal = meldTypes.every(
    (type) => type >= 0 && type < 27 && ((type % 9) + 1 === 1 || (type % 9) + 1 === 9),
  );
  const meldHasTerminalEffective = ctx.hasTerminalMeldsEffective;
  const meldHasTerminalNatural = ctx.hasTerminalMeldsNatural;
  const meldAllPungs = input.melds.every((meld) => meld.kind !== 'chi');
  const hasWild = compact.wildcardsUsed > 0 || ctx.hasWildcardMeldSubstitution;
  const patternsEnabled = effectivePatterns || !hasWild;
  const winningIsRed = isRedDragon(input.winningTile);
  const winType = tileType(input.winningTile);

  const view: HandFeatures = {
    sevenPairs: false,
    allPungs: false,
    goldenWait: false,
    fullFlush: false,
    terminals: false,
    all258: false,
    hasTerminalTile: false,
    rootCount: 0,
    dragonCount: 0,
    kongCount,
    pairType: 0,
    sets: [],
    winningTile: input.winningTile,
    context: input.context,
  };
  const scoreView = (): FastScoreInfo =>
    additivePolicy ? fastAdditiveScore(view, rules) : fastNamedScore(view, rules);

  let best: FastScoreInfo | undefined;
  let bestKind: 's' | '7' | null = null;
  let bestPair = -1;
  let bestSetsPacked = 0;
  let bestNat = 0;
  let bestWild = 0;
  let bestCounts: number[] | undefined;
  let bestSetsKey = '';
  let bestEffKey = '';

  const consider = (
    score: FastScoreInfo,
    kind: 's' | '7',
    pair: number,
    setsPacked: number,
    nat: number,
    wild: number,
    counts: number[] | undefined,
    setsKey: string,
    effKey: string,
  ): void => {
    if (best === undefined) {
      best = score;
      bestKind = kind;
      bestPair = pair;
      bestSetsPacked = setsPacked;
      bestNat = nat;
      bestWild = wild;
      bestCounts = counts;
      bestSetsKey = setsKey;
      bestEffKey = effKey;
      return;
    }
    let better = false;
    if (score.fan !== best.fan) {
      better = score.fan > best.fan;
    } else if (score.multiplier !== best.multiplier) {
      better = score.multiplier > best.multiplier;
    } else {
      const itemsA = score.items.join('|');
      const itemsB = best.items.join('|');
      if (itemsA !== itemsB) {
        better = itemsA < itemsB;
      } else {
        better =
          compareCompactKeys(
            kind,
            pair,
            nat,
            wild,
            setsKey,
            effKey,
            bestKind!,
            bestPair,
            bestNat,
            bestWild,
            bestSetsKey,
            bestEffKey,
          ) < 0;
      }
    }
    if (better) {
      best = score;
      bestKind = kind;
      bestPair = pair;
      bestSetsPacked = setsPacked;
      bestNat = nat;
      bestWild = wild;
      bestCounts = counts;
      bestSetsKey = setsKey;
      bestEffKey = effKey;
    }
  };

  const eff = new Array<number>(27).fill(0);
  for (const structure of compact.standard) {
    eff.fill(0);
    eff[structure.pair]! += 2;
    let setsAllTriplets = true;
    let setsTerminalOk = true;
    for (let i = 0; i < compact.needSets; i += 1) {
      const id = (structure.setsPacked >> (i * 6)) & 63;
      if (id >= 27) {
        const start = id - 27;
        eff[start]! += 3;
        const rank = (start % 9) + 1;
        if (rank !== 1 && rank !== 9) setsTerminalOk = false;
      } else {
        setsAllTriplets = false;
        eff[id]! += 1;
        eff[id + 1]! += 1;
        eff[id + 2]! += 1;
        const rank = (id % 9) + 1;
        if (rank !== 1 && rank !== 7) setsTerminalOk = false;
      }
    }
    if (compact.meldCounts) {
      let tooMany = false;
      for (let type = 0; type < 27; type += 1) {
        if (eff[type]! + compact.meldCounts[type]! > 4) {
          tooMany = true;
          break;
        }
      }
      if (tooMany) continue;
    }
    let suit = -1;
    let sameSuit = true;
    let only258 = true;
    let hasTerminal = false;
    for (let type = 0; type < 27; type += 1) {
      if (eff[type]! <= 0) continue;
      const typeSuit = Math.floor(type / 9);
      if (suit < 0) suit = typeSuit;
      else if (typeSuit !== suit) sameSuit = false;
      const rank = (type % 9) + 1;
      if (rank !== 2 && rank !== 5 && rank !== 8) only258 = false;
      if (rank === 1 || rank === 9) hasTerminal = true;
    }
    let fullFlush = false;
    let allPungs = false;
    let terminals = false;
    let all258 = false;
    if (patternsEnabled) {
      fullFlush = suit >= 0 && sameSuit && (meldSuit === -2 || meldSuit === suit);
      allPungs = setsAllTriplets && meldAllPungs;
      all258 = only258 && meldAll258;
      const pairRank = (structure.pair % 9) + 1;
      terminals = setsTerminalOk && meldAllTerminal && (pairRank === 1 || pairRank === 9);
    }
    let hasTerminalTile = patternsEnabled
      ? hasTerminal || meldHasTerminalEffective
      : false;
    if (!effectivePatterns) {
      hasTerminalTile = ctx.naturalHasTerminal || meldHasTerminalNatural;
    }
    let rootCount = naturalQuads + naturalKongs;
    if (wildcardRoot) {
      for (let type = 0; type < 27; type += 1) {
        if (eff[type]! >= 4 && naturalCounts[type]! < 4) rootCount += 1;
      }
    }
    view.sevenPairs = false;
    view.allPungs = allPungs;
    view.goldenWait = false;
    view.fullFlush = fullFlush;
    view.terminals = terminals;
    view.all258 = all258;
    view.hasTerminalTile = hasTerminalTile;
    view.rootCount = rootCount;
    view.dragonCount = 0;
    view.pairType = structure.pair;
    const setsKey = setsKeyOfScoring(structure.setsPacked, compact.needSets);
    const effKey = eff.join(',');
    const mask = structure.variantMask;
    if (!(allPungs && gwMode !== 'off' && goldenDelta > 0)) {
      const idx = 31 - Math.clz32(mask & -mask);
      consider(
        scoreView(),
        's',
        structure.pair,
        structure.setsPacked,
        Math.floor(idx / 3),
        idx % 3,
        undefined,
        setsKey,
        effKey,
      );
    } else {
      let trueMask = 0;
      if (winningIsRed) {
        if (gwMode === 'effective') trueMask = mask & 0b110110110;
      } else if (structure.pair === winType) {
        trueMask = mask & 0b111111000;
      }
      const falseMask = mask & ~trueMask;
      if (falseMask !== 0) {
        const idx = 31 - Math.clz32(falseMask & -falseMask);
        consider(
          scoreView(),
          's',
          structure.pair,
          structure.setsPacked,
          Math.floor(idx / 3),
          idx % 3,
          undefined,
          setsKey,
          effKey,
        );
      }
      if (trueMask !== 0) {
        const idx = 31 - Math.clz32(trueMask & -trueMask);
        view.goldenWait = true;
        consider(
          scoreView(),
          's',
          structure.pair,
          structure.setsPacked,
          Math.floor(idx / 3),
          idx % 3,
          undefined,
          setsKey,
          effKey,
        );
      }
    }
  }

  for (const counts of compact.sevenPairs) {
    if (compact.meldCounts) {
      let tooMany = false;
      for (let type = 0; type < 27; type += 1) {
        if (counts[type]! + compact.meldCounts[type]! > 4) {
          tooMany = true;
          break;
        }
      }
      if (tooMany) continue;
    }
    let suit = -1;
    let sameSuit = true;
    let only258 = true;
    let allTerminals = true;
    let hasTerminal = false;
    for (let type = 0; type < 27; type += 1) {
      if (counts[type]! <= 0) continue;
      const typeSuit = Math.floor(type / 9);
      if (suit < 0) suit = typeSuit;
      else if (typeSuit !== suit) sameSuit = false;
      const rank = (type % 9) + 1;
      if (rank !== 2 && rank !== 5 && rank !== 8) only258 = false;
      if (rank === 1 || rank === 9) hasTerminal = true;
      else allTerminals = false;
    }
    let fullFlush = false;
    let terminals = false;
    let all258 = false;
    if (patternsEnabled) {
      fullFlush = suit >= 0 && sameSuit && (meldSuit === -2 || meldSuit === suit);
      terminals = allTerminals;
      all258 = only258 && meldAll258;
    }
    let hasTerminalTile = patternsEnabled
      ? hasTerminal || meldHasTerminalEffective
      : false;
    if (!effectivePatterns) {
      hasTerminalTile = ctx.naturalHasTerminal || meldHasTerminalNatural;
    }
    let rootCount = naturalQuads + naturalKongs;
    if (wildcardRoot) {
      for (let type = 0; type < 27; type += 1) {
        if (counts[type]! >= 4 && naturalCounts[type]! < 4) rootCount += 1;
      }
    }
    let dragonCount = 0;
    if (wildcardLongQiDui) {
      for (let type = 0; type < 27; type += 1) {
        if (counts[type]! >= 4) dragonCount += 1;
      }
    } else {
      dragonCount = naturalCounts.filter((n) => n === 4).length;
    }
    view.sevenPairs = true;
    view.allPungs = false;
    view.goldenWait = false;
    view.fullFlush = fullFlush;
    view.terminals = terminals;
    view.all258 = all258;
    view.hasTerminalTile = hasTerminalTile;
    view.rootCount = rootCount;
    view.dragonCount = dragonCount;
    view.pairType = -1;
    consider(scoreView(), '7', -1, 0, 0, 0, counts, '', counts.join(','));
  }

  if (!best || bestKind === null) throw new ProtocolError('手牌不是合法胡牌型');
  const winnerDecomp =
    bestKind === '7'
      ? decompFromCompact(compact, { kind: 'seven', counts: bestCounts! })
      : decompFromCompact(compact, {
          kind: 'standard',
          pair: bestPair,
          setsPacked: bestSetsPacked,
          nat: bestNat,
          wild: bestWild,
        });
  const finalFeatures = deriveFeatures(
    input.hand,
    input.melds,
    winnerDecomp,
    input.winningTile,
    input.context,
    rules.rootIncludesKong,
    hz,
    ctx,
  );
  return scoreFeatures(finalFeatures, rules);
}

function setsKeyOfScoring(setsPacked: number, count: number): string {
  let out = '';
  for (let i = 0; i < count; i += 1) {
    const id = (setsPacked >> (i * 6)) & 63;
    if (i > 0) out += ',';
    out += id >= 27 ? `t${id - 27}` : `s${id}`;
  }
  return out;
}

/** 多分解取最优；并列按 items 字典序（hz 再按完整规范分解键）稳定裁决。 */
export function scoreBestHand(
  input: ScoreInput & { lackSuit: MahjongSuit },
): ScoreResult {
  const hz = hzRulesOf(input.rules);
  if (hz !== null) return scoreBestHandCompact(input, hz);
  const decomps = huDecompositions(
    input.hand,
    input.melds,
    input.lackSuit,
    huWildcardOptionsOf(input.rules),
  );
  return scoreDecomps(decomps, input);
}
