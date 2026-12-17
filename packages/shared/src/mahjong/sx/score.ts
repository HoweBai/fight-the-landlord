/** 山西麻将计分与听牌（番数/倍数取最大；扣点模式按胡牌点数）。 */
import {
  countTiles,
  tileFromType,
  type MahjongMeldView,
  type SxFanKey,
  type SxRulesConfig,
  type Tile,
} from '@fight-the-landlord/protocol';
import { deriveSxFeatures, type SxHandFeatures } from './features';
import { sxHuDecompositions } from './hu';

export interface SxHuContext {
  selfDraw: boolean;
  winAfterKong: boolean;
  robbingKong: boolean;
  haiDi: boolean;
  winningTile: Tile;
}

export const SX_FAN_LABELS: Readonly<Record<SxFanKey, string>> = Object.freeze({
  pingHu: '平胡',
  pengPengHu: '碰碰胡',
  qiDui: '七对',
  qingYiSe: '清一色',
  haoHuaQiDui: '豪华七对',
  yiTiaoLong: '一条龙',
  qingLong: '龙套龙',
  ziYiSe: '字一色',
  shiSanYao: '十三幺',
});

const FAN_PRIORITY: readonly SxFanKey[] = [
  'shiSanYao',
  'qingLong',
  'ziYiSe',
  'qingYiSe',
  'haoHuaQiDui',
  'yiTiaoLong',
  'qiDui',
  'pengPengHu',
  'pingHu',
];

export interface SxScoreResult {
  /** fan 模式 = 牌型倍数；point 模式 = 胡牌点数。 */
  fan: number;
  /** fan 模式 = 牌型倍数 × 附加倍率；point 模式 = 总点数。 */
  multiplier: number;
  items: string[];
  baseKey: SxFanKey;
  baseMultiplier: number;
  features: SxHandFeatures;
}

export function tilePoint(tile: Tile): number {
  return tile.s >= 3 ? 10 : tile.r;
}

function satisfiedFans(f: SxHandFeatures): SxFanKey[] {
  if (f.thirteenOrphans) return ['shiSanYao'];
  const keys: SxFanKey[] = [];
  if (f.sevenPairs) {
    keys.push('qiDui');
    if (f.haoHuaQiDui) keys.push('haoHuaQiDui');
    if (f.fullFlush) keys.push('qingYiSe');
    if (f.allHonors) keys.push('ziYiSe');
    return keys;
  }
  if (f.allPungs) keys.push('pengPengHu');
  if (f.fullFlush) keys.push('qingYiSe');
  if (f.allHonors) keys.push('ziYiSe');
  if (f.yiTiaoLong) keys.push('yiTiaoLong');
  if (f.qingLong) keys.push('qingLong');
  return keys;
}

function pickBaseFan(
  features: SxHandFeatures,
  fanTable: SxRulesConfig['fanTable'],
): { key: SxFanKey; value: number } {
  const keys = satisfiedFans(features);
  const priority = (k: SxFanKey): number => FAN_PRIORITY.indexOf(k);
  let best: { key: SxFanKey; value: number } | null = null;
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
  const pingHu = fanTable.pingHu ?? 0;
  return { key: 'pingHu', value: pingHu > 0 ? pingHu : 1 };
}

export function sxScoreFeatures(
  features: SxHandFeatures,
  context: SxHuContext,
  rules: SxRulesConfig,
): SxScoreResult {
  if (rules.scoringMode === 'point') {
    const point = tilePoint(context.winningTile);
    const selfMul = context.selfDraw ? rules.pointSelfDrawMultiplier : 1;
    const total = point * selfMul;
    const items = [`点数×${point}`];
    if (context.selfDraw) items.push(`自摸×${selfMul}`);
    if (context.robbingKong) items.push('抢杠胡×1');
    return {
      fan: point,
      multiplier: total,
      items,
      baseKey: 'pingHu',
      baseMultiplier: point,
      features,
    };
  }
  const base = pickBaseFan(features, rules.fanTable);
  const items: string[] = [`${SX_FAN_LABELS[base.key]}×${base.value}`];
  let multiplier = base.value;
  const addMul = (key: keyof SxRulesConfig['multipliers'], label: string): void => {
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
  if (context.haiDi) addMul('haiDi', '海底');
  return {
    fan: base.value,
    multiplier,
    items,
    baseKey: base.key,
    baseMultiplier: base.value,
    features,
  };
}

export function sxScoreBestHand(input: {
  hand: readonly Tile[];
  melds: readonly MahjongMeldView[];
  context: SxHuContext;
  rules: SxRulesConfig;
}): SxScoreResult {
  const decomps = sxHuDecompositions(input.hand, input.melds, input.rules);
  if (decomps.length === 0) throw new Error('手牌不是合法山西麻将牌型');
  let best: SxScoreResult | null = null;
  for (const d of decomps) {
    const features = deriveSxFeatures(input.hand, input.melds, d);
    const score = sxScoreFeatures(features, input.context, input.rules);
    if (
      best === null ||
      score.multiplier > best.multiplier ||
      (score.multiplier === best.multiplier && score.fan > best.fan) ||
      (score.multiplier === best.multiplier &&
        score.fan === best.fan &&
        (FAN_PRIORITY.indexOf(score.baseKey) < FAN_PRIORITY.indexOf(best.baseKey) ||
          (FAN_PRIORITY.indexOf(score.baseKey) === FAN_PRIORITY.indexOf(best.baseKey) &&
            score.items.join('|') < best.items.join('|'))))
    ) {
      best = score;
    }
  }
  return best!;
}

export interface SxTingResult {
  tiles: Tile[];
  maxFan: number;
}

function missingSuit(fullTiles: readonly Tile[]): boolean {
  const suits = new Set<number>();
  for (const t of fullTiles) if (t.s <= 2) suits.add(t.s);
  return suits.size < 3;
}

function pointLive(tile: Tile, rules: SxRulesConfig): boolean {
  if (rules.scoringMode !== 'point') return true;
  const p = tilePoint(tile);
  if (p >= rules.pointMinSelfDraw) return true;
  if ((rules.allowDiscardWin || rules.allowRobKong) && p >= rules.pointMinDiscardWin) return true;
  return false;
}

/** 听牌枚举：合法牌型 + 将牌 + 缺门（候选胡牌张加入后 14 张全牌）+ point 可达性。 */
export function sxTingTiles(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  rules: SxRulesConfig,
): Tile[] {
  const meldTiles = melds.flatMap((m) => m.tiles);
  // 自己副露里的牌同样占用牌张：已碰/杠的牌不能计作可胡张（防“死听”）。
  const counts = countTiles([...hand, ...meldTiles], 34);
  const out: Tile[] = [];
  for (let type = 0; type < 34; type += 1) {
    if (counts[type]! >= 4) continue;
    const tile = tileFromType(type);
    if (!pointLive(tile, rules)) continue;
    const candidate = [...hand, tile];
    if (sxHuDecompositions(candidate, melds, rules).length === 0) continue;
    if (rules.lackMode === 'requireOne' && !missingSuit([...candidate, ...meldTiles])) continue;
    out.push(tile);
  }
  return out;
}

export function sxTingResult(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  rules: SxRulesConfig,
): SxTingResult {
  const tiles = sxTingTiles(hand, melds, rules);
  let maxFan = 0;
  for (const tile of tiles) {
    const score = sxScoreBestHand({
      hand: [...hand, tile],
      melds,
      context: { selfDraw: false, winAfterKong: false, robbingKong: false, haiDi: false, winningTile: tile },
      rules,
    });
    if (score.multiplier > maxFan) maxFan = score.multiplier;
  }
  return { tiles, maxFan };
}
