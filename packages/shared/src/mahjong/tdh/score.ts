/**
 * 推倒胡牌型/倍数与听牌（34 牌）。
 *
 * 牌型取 fanTable 最大项（不叠加）；附加倍率按条件相乘。
 * 纯函数、无外部依赖；游戏/测试/机器人共用。
 */
import {
  countTiles,
  tileFromType,
  tileType,
  type MahjongMeldView,
  type TdhFanKey,
  type TdhRulesConfig,
  type Tile,
} from '@fight-the-landlord/protocol';
import {
  tdhHuDecompositions,
  type TdhDecomposition,
  type TdhSetDesc,
} from './hu';

export interface TdhHuContext {
  selfDraw: boolean;
  winAfterKong: boolean;
  shootAfterKong: boolean;
  robbingKong: boolean;
  haiDi: boolean;
}

export const EMPTY_TDH_CONTEXT: TdhHuContext = Object.freeze({
  selfDraw: false,
  winAfterKong: false,
  shootAfterKong: false,
  robbingKong: false,
  haiDi: false,
});

export const TDH_FAN_LABELS: Readonly<Record<TdhFanKey, string>> = Object.freeze({
  jiHu: '鸡胡',
  pengPengHu: '碰碰胡',
  qiDui: '七对',
  hunYiSe: '混一色',
  qingYiSe: '清一色',
  haoHuaQiDui: '豪华七对',
  hunPeng: '混碰',
  hunYaoJiu: '混幺九',
  xiaoSanYuan: '小三元',
  xiaoSiXi: '小四喜',
  qingPeng: '清碰',
  qingQiDui: '清七对',
  ziYiSe: '字一色',
  qingYaoJiu: '清幺九',
  daSanYuan: '大三元',
  daSiXi: '大四喜',
  shiSanYao: '十三幺',
});

const FAN_PRIORITY: readonly TdhFanKey[] = [
  'shiSanYao',
  'daSiXi',
  'daSanYuan',
  'qingYaoJiu',
  'ziYiSe',
  'qingQiDui',
  'qingPeng',
  'xiaoSiXi',
  'xiaoSanYuan',
  'hunYaoJiu',
  'hunPeng',
  'haoHuaQiDui',
  'qingYiSe',
  'hunYiSe',
  'qiDui',
  'pengPengHu',
  'jiHu',
];

export interface TdhHandFeatures {
  sevenPairs: boolean;
  thirteenOrphans: boolean;
  allPungs: boolean;
  haoHuaQiDui: boolean;
  qingQiDui: boolean;
  fullFlush: boolean;
  halfFlush: boolean;
  allHonors: boolean;
  hunPeng: boolean;
  qingPeng: boolean;
  hunYaoJiu: boolean;
  qingYaoJiu: boolean;
  xiaoSanYuan: boolean;
  daSanYuan: boolean;
  xiaoSiXi: boolean;
  daSiXi: boolean;
  menQing: boolean;
  duanYaoJiu: boolean;
  allYaoJiu: boolean;
  /** 手牌/副露是否含鬼牌（无鬼加倍判定）。 */
  hasGhost: boolean;
  ghostCount: number;
}

export interface TdhScoreResult {
  /** 牌型最大倍数（兼容现有 fan 字段）。 */
  fan: number;
  /** 总倍数 = 牌型倍数 × 附加倍率乘积。 */
  multiplier: number;
  items: string[];
  baseKey: TdhFanKey;
  baseMultiplier: number;
  features: TdhHandFeatures;
}

function isTerminalOrHonorType(type: number): boolean {
  if (type >= 27) return true;
  const rank = (type % 9) + 1;
  return rank === 1 || rank === 9;
}

function setHasYao(set: TdhSetDesc): boolean {
  if (set.kind === 'triplet') return isTerminalOrHonorType(set.start);
  const startRank = (set.start % 9) + 1;
  return startRank === 1 || startRank === 7;
}

function meldHasYao(meld: MahjongMeldView): boolean {
  if (meld.kind === 'chi') {
    return meld.tiles.some((t) => t.s <= 2 && (t.r === 1 || t.r === 9));
  }
  return meld.tiles.every((t) => isTerminalOrHonorType(tileType(t)));
}

function allTilesOf(hand: readonly Tile[], melds: readonly MahjongMeldView[]): Tile[] {
  return [...hand, ...melds.flatMap((m) => m.tiles)];
}

export function deriveTdhFeatures(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  decomp: TdhDecomposition,
  ghostTypes: readonly number[] = [],
): TdhHandFeatures {
  const ghostSet = new Set(ghostTypes);
  const handGhostCount = ghostTypes.length === 0 ? 0 : hand.filter((t) => ghostSet.has(tileType(t))).length;
  let counts: number[];
  if (decomp.effectiveCounts) {
    counts = [...decomp.effectiveCounts];
    for (const m of melds) for (const t of m.tiles) counts[tileType(t)]! += 1;
  } else {
    const tiles = allTilesOf(hand, melds);
    counts = countTiles(tiles, 34) as number[];
  }
  const suitedSuits = new Set<number>();
  let hasHonors = false;
  let allTilesYao = true;
  let duanYaoJiu = true;
  let total = 0;
  for (let type = 0; type < 34; type += 1) {
    const n = counts[type]!;
    if (n <= 0) continue;
    total += n;
    if (type < 27) {
      const suit = Math.floor(type / 9);
      const rank = (type % 9) + 1;
      suitedSuits.add(suit);
      if (rank === 1 || rank === 9) duanYaoJiu = false;
      else allTilesYao = false;
    } else {
      hasHonors = true;
      duanYaoJiu = false;
    }
  }
  const fullFlush = suitedSuits.size === 1 && !hasHonors;
  const halfFlush = suitedSuits.size === 1 && hasHonors;
  const allHonors = total > 0 && suitedSuits.size === 0 && hasHonors;
  const sevenPairs = decomp.sevenPairs;
  const thirteenOrphans = decomp.thirteenOrphans;
  const standard = !sevenPairs && !thirteenOrphans;
  const meldsAllTriplets = melds.every((m) => m.kind !== 'chi');
  const allPungs = standard && meldsAllTriplets && decomp.sets.every((s) => s.kind === 'triplet');
  const haoHuaQiDui = sevenPairs && counts.some((n) => n >= 4);
  const qingQiDui = sevenPairs && fullFlush;

  const dragons = [31, 32, 33];
  const winds = [27, 28, 29, 30];
  const dragonTriplets = dragons.filter((t) => counts[t]! >= 3).length;
  const windTriplets = winds.filter((t) => counts[t]! >= 3).length;
  const daSanYuan = standard && dragonTriplets === 3;
  const xiaoSanYuan =
    standard &&
    dragonTriplets === 2 &&
    dragons.some((t) => counts[t]! >= 2 && counts[t]! < 3);
  const daSiXi = standard && windTriplets === 4;
  const xiaoSiXi =
    standard &&
    windTriplets === 3 &&
    winds.some((t) => counts[t]! >= 2 && counts[t]! < 3);

  const hunYaoJiu = standard && allTilesYao && hasHonors && suitedSuits.size > 0;
  const qingYaoJiu = standard && allTilesYao && fullFlush;

  const hunPeng = halfFlush && allPungs;
  const qingPeng = fullFlush && allPungs;

  const menQing = melds.length === 0;
  const allYaoJiu =
    standard &&
    decomp.sets.every(setHasYao) &&
    isTerminalOrHonorType(decomp.pair) &&
    melds.every(meldHasYao);

  return {
    sevenPairs,
    thirteenOrphans,
    allPungs,
    haoHuaQiDui,
    qingQiDui,
    fullFlush,
    halfFlush,
    allHonors,
    hunPeng,
    qingPeng,
    hunYaoJiu,
    qingYaoJiu,
    xiaoSanYuan,
    daSanYuan,
    xiaoSiXi,
    daSiXi,
    menQing,
    duanYaoJiu,
    allYaoJiu,
    hasGhost: handGhostCount > 0,
    ghostCount: handGhostCount,
  };
}

function satisfiedFans(f: TdhHandFeatures): TdhFanKey[] {
  if (f.thirteenOrphans) return ['shiSanYao'];
  const keys: TdhFanKey[] = [];
  if (f.sevenPairs) {
    keys.push('qiDui');
    if (f.haoHuaQiDui) keys.push('haoHuaQiDui');
    if (f.qingQiDui) keys.push('qingQiDui');
    if (f.fullFlush) keys.push('qingYiSe');
    if (f.halfFlush) keys.push('hunYiSe');
    if (f.allHonors) keys.push('ziYiSe');
    return keys;
  }
  if (f.allPungs) keys.push('pengPengHu');
  if (f.halfFlush) keys.push('hunYiSe');
  if (f.fullFlush) keys.push('qingYiSe');
  if (f.allHonors) keys.push('ziYiSe');
  if (f.hunPeng) keys.push('hunPeng');
  if (f.qingPeng) keys.push('qingPeng');
  if (f.hunYaoJiu) keys.push('hunYaoJiu');
  if (f.qingYaoJiu) keys.push('qingYaoJiu');
  if (f.xiaoSanYuan) keys.push('xiaoSanYuan');
  if (f.xiaoSiXi) keys.push('xiaoSiXi');
  if (f.daSanYuan) keys.push('daSanYuan');
  if (f.daSiXi) keys.push('daSiXi');
  return keys;
}

function pickBaseFan(
  features: TdhHandFeatures,
  fanTable: TdhRulesConfig['fanTable'],
): { key: TdhFanKey; value: number } {
  const keys = satisfiedFans(features);
  const priority = (k: TdhFanKey): number => FAN_PRIORITY.indexOf(k);
  let best: { key: TdhFanKey; value: number } | null = null;
  for (const key of keys) {
    const value = fanTable[key] ?? 0;
    if (value <= 0) continue;
    if (
      best === null ||
      value > best.value ||
      (value === best.value && priority(key) < priority(best.key))
    ) {
      best = { key, value };
    }
  }
  if (best) return best;
  const jiHu = fanTable.jiHu ?? 0;
  return { key: 'jiHu', value: jiHu > 0 ? jiHu : 1 };
}

export function scoreTdhFeatures(
  features: TdhHandFeatures,
  context: TdhHuContext,
  rules: TdhRulesConfig,
): TdhScoreResult {
  const base = pickBaseFan(features, rules.fanTable);
  const items: string[] = [`${TDH_FAN_LABELS[base.key]}×${base.value}`];
  let multiplier = base.value;
  const addMul = (key: keyof TdhRulesConfig['multipliers'], label: string): void => {
    const m = rules.multipliers[key];
    if (m > 1) {
      multiplier *= m;
      items.push(`${label}×${m}`);
    }
  };
  if (context.selfDraw) addMul('selfDraw', '自摸');
  if (context.winAfterKong) addMul('winAfterKong', '杠上开花');
  if (context.robbingKong) {
    const m = rules.multipliers.robbingKong;
    if (m > 1) multiplier *= m;
    items.push(`抢杠胡×${m}`);
  }
  if (context.shootAfterKong) addMul('shootAfterKong', '杠上炮');
  if (features.menQing) addMul('menQing', '门清');
  if (features.duanYaoJiu) addMul('duanYaoJiu', '断幺九');
  if (features.allYaoJiu) addMul('allYaoJiu', '全带幺');
  if (context.haiDi) addMul('haiDi', '海底');
  if (rules.ghost.mode !== 'none' && features.ghostCount === 0) {
    const m = rules.ghost.noGhostMultiplier;
    if (m > 1) {
      multiplier *= m;
      items.push(`无鬼×${m}`);
    }
  }
  return {
    fan: base.value,
    multiplier,
    items,
    baseKey: base.key,
    baseMultiplier: base.value,
    features,
  };
}

function emptyFeatures(ghostCount: number): TdhHandFeatures {
  return {
    sevenPairs: false,
    thirteenOrphans: false,
    allPungs: false,
    haoHuaQiDui: false,
    qingQiDui: false,
    fullFlush: false,
    halfFlush: false,
    allHonors: false,
    hunPeng: false,
    qingPeng: false,
    hunYaoJiu: false,
    qingYaoJiu: false,
    xiaoSanYuan: false,
    daSanYuan: false,
    xiaoSiXi: false,
    daSiXi: false,
    menQing: false,
    duanYaoJiu: false,
    allYaoJiu: false,
    hasGhost: ghostCount > 0,
    ghostCount,
  };
}

function scoreTdhManGui(
  ghostCount: number,
  context: TdhHuContext,
  rules: TdhRulesConfig,
): TdhScoreResult {
  const base = rules.ghost.manGuiFan;
  const items: string[] = [`满鬼×${base}`];
  let multiplier = base;
  const addMul = (key: keyof TdhRulesConfig['multipliers'], label: string): void => {
    const m = rules.multipliers[key];
    if (m > 1) {
      multiplier *= m;
      items.push(`${label}×${m}`);
    }
  };
  if (context.selfDraw) addMul('selfDraw', '自摸');
  if (context.winAfterKong) addMul('winAfterKong', '杠上开花');
  if (context.haiDi) addMul('haiDi', '海底');
  return {
    fan: base,
    multiplier,
    items,
    baseKey: 'jiHu',
    baseMultiplier: base,
    features: emptyFeatures(ghostCount),
  };
}

export function scoreTdhBestHand(input: {
  hand: readonly Tile[];
  melds: readonly MahjongMeldView[];
  context: TdhHuContext;
  rules: TdhRulesConfig;
  ghostTypes?: readonly number[];
}): TdhScoreResult {
  const ghostTypes = input.ghostTypes ?? [];
  const ghostSet = new Set(ghostTypes);
  const ghostCount =
    ghostTypes.length === 0 ? 0 : input.hand.filter((t) => ghostSet.has(tileType(t))).length;
  const decomps = tdhHuDecompositions(
    input.hand,
    input.melds,
    ghostTypes.length > 0 ? { ghostTypes } : null,
  );
  const manGuiEligible =
    input.rules.ghost.mode !== 'none' && input.rules.ghost.fullGhostsHu && ghostCount >= 4;
  if (decomps.length === 0 && !manGuiEligible) throw new Error('手牌不是合法推倒胡牌型');
  let best: TdhScoreResult | null = manGuiEligible
    ? scoreTdhManGui(ghostCount, input.context, input.rules)
    : null;
  for (const d of decomps) {
    const features = deriveTdhFeatures(input.hand, input.melds, d, ghostTypes);
    const score = scoreTdhFeatures(features, input.context, input.rules);
    if (
      best === null ||
      score.multiplier > best.multiplier ||
      (score.multiplier === best.multiplier && score.fan > best.fan) ||
      (score.multiplier === best.multiplier &&
        score.fan === best.fan &&
        score.items.join('|') < best.items.join('|'))
    ) {
      best = score;
    }
  }
  return best!;
}

export interface TdhTingResult {
  tiles: Tile[];
  maxFan: number;
}

/** 所有能胡的牌型（去重、按牌型序）；maxFan = 最大总倍数（无附加倍率上下文）。 */
export function tdhTingTiles(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  rules: TdhRulesConfig,
  ghostTypes: readonly number[] = [],
): Tile[] {
  void rules;
  const countsRaw = countTiles(hand, 38);
  const counts = countsRaw.slice(0, 34);
  const ghostSet = new Set(ghostTypes);
  const out: Tile[] = [];
  const ghostOpts = ghostTypes.length > 0 ? { ghostTypes } : null;
  for (let type = 0; type < 34; type += 1) {
    if (counts[type]! >= 4 && !ghostSet.has(type)) continue;
    // 鬼牌张数校验：手牌已持有的鬼牌数不能达到总数（常规牌型 4 张）
    const tile = tileFromType(type);
    const candidate = [...hand, tile];
    if (tdhHuDecompositions(candidate, melds, ghostOpts).length === 0) continue;
    out.push(tile);
  }
  for (const g of ghostTypes) {
    if (g < 34) continue; // 花牌鬼：仅未持有该花且牌堆可能有
    if (hand.some((t) => tileType(t) === g)) continue;
    const tile = tileFromType(g);
    if (tdhHuDecompositions([...hand, tile], melds, ghostOpts).length === 0) continue;
    out.push(tile);
  }
  return out;
}

export function tdhTingResult(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  rules: TdhRulesConfig,
  ghostTypes: readonly number[] = [],
): TdhTingResult {
  const tiles = tdhTingTiles(hand, melds, rules, ghostTypes);
  let maxFan = 0;
  for (const tile of tiles) {
    const score = scoreTdhBestHand({
      hand: [...hand, tile],
      melds,
      context: EMPTY_TDH_CONTEXT,
      rules,
      ghostTypes,
    });
    if (score.multiplier > maxFan) maxFan = score.multiplier;
  }
  return { tiles, maxFan };
}
