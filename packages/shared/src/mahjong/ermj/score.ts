/** 二人麻将计番（加法 + 不重复 + 多解取最大）与听牌枚举。 */
import {
  tileFromType,
  tileType,
  type ErmjRulesConfig,
  type MahjongMeldView,
  type Tile,
} from '@fight-the-landlord/protocol';
import { ERMJ_TILE_TYPES } from './deck';
import {
  applyErmjExclusions,
  ERMJ_FAN_KEYS,
  ERMJ_FAN_LABELS,
  ERMJ_FAN_VALUES,
  computeErmjFanHits,
  type ErmjFanContext,
  type ErmjFanKey,
  type ErmjWinKind,
} from './fan';
import { canErmjHu, ermjHuDecompositions, type ErmjDecomposition } from './hu';

export interface ErmjScoreInput {
  /** 含和牌张的手牌（14 张等价：3*剩余面子+2+和牌张）。 */
  hand: Tile[];
  melds: MahjongMeldView[];
  wonTile: Tile;
  winKind: ErmjWinKind;
  winAfterKong: boolean;
  haiDi: boolean;
  /** 明示牌（双方弃牌 + 明面副露；不含自己手牌、暗杠、当前待响应弃牌）。 */
  visibleTiles: readonly Tile[];
  rules: ErmjRulesConfig;
}

export interface ErmjScoreResult {
  /** F_actual：命中番种之和（去重后、封顶前）。 */
  fan: number;
  /** F'：fanCap > 0 ? min(F_actual, fanCap) : F_actual。 */
  cappedFan: number;
  /** `${番种中文名}×${番数}`，按番数降序、同番按规则表顺序。 */
  items: string[];
  keys: ErmjFanKey[];
}

export interface ErmjTingResult {
  tiles: Tile[];
  /** 结构番最大值（按 fanCap 截断）。 */
  maxFan: number;
}

const KEY_ORDER = new Map<ErmjFanKey, number>(ERMJ_FAN_KEYS.map((k, i) => [k, i]));

function sortedKeys(hits: Set<ErmjFanKey>): ErmjFanKey[] {
  return [...hits].sort((a, b) => {
    const dv = ERMJ_FAN_VALUES[b] - ERMJ_FAN_VALUES[a];
    if (dv !== 0) return dv;
    return (KEY_ORDER.get(a) ?? 0) - (KEY_ORDER.get(b) ?? 0);
  });
}

function buildItems(keys: ErmjFanKey[]): string[] {
  return keys.map((k) => `${ERMJ_FAN_LABELS[k]}×${ERMJ_FAN_VALUES[k]}`);
}

/** 单个分解计番（已应用不计关系）。 */
export function scoreErmjDecomposition(
  decomp: ErmjDecomposition,
  ctx: ErmjFanContext,
): { fan: number; items: string[]; keys: ErmjFanKey[] } {
  const hits = applyErmjExclusions(computeErmjFanHits(decomp, ctx));
  const keys = sortedKeys(hits);
  const fan = keys.reduce((sum, k) => sum + ERMJ_FAN_VALUES[k], 0);
  return { fan, items: buildItems(keys), keys };
}

function huJueZhangOf(input: ErmjScoreInput): boolean {
  if (input.winKind === 'robKong') return false;
  const wt = tileType(input.wonTile);
  let n = 0;
  for (const t of input.visibleTiles) {
    if (tileType(t) === wt) n += 1;
  }
  return n >= 3;
}

function scoreContext(
  input: ErmjScoreInput,
  structuralOnly: boolean,
): ErmjFanContext {
  return {
    winKind: input.winKind,
    winAfterKong: input.winAfterKong,
    haiDi: input.haiDi,
    huJueZhang: structuralOnly ? false : huJueZhangOf(input),
    winTile: input.wonTile,
    structuralOnly,
  };
}

function capFan(fan: number, rules: ErmjRulesConfig): number {
  return rules.fanCap > 0 ? Math.min(fan, rules.fanCap) : fan;
}

/** 全部合法分解取总番最大；无胡返回 null。tie-break：最高单番大者 → items 字典序小者。 */
export function scoreErmjBestHand(input: ErmjScoreInput): ErmjScoreResult | null {
  const decomps = ermjHuDecompositions(input.hand, input.melds);
  if (decomps.length === 0) return null;
  const ctx = scoreContext(input, false);
  let best: { fan: number; items: string[]; keys: ErmjFanKey[]; maxSingle: number } | null = null;
  for (const d of decomps) {
    const r = scoreErmjDecomposition(d, ctx);
    const maxSingle = r.keys.length > 0 ? ERMJ_FAN_VALUES[r.keys[0]!] : 0;
    if (
      best === null ||
      r.fan > best.fan ||
      (r.fan === best.fan && maxSingle > best.maxSingle) ||
      (r.fan === best.fan &&
        maxSingle === best.maxSingle &&
        r.items.join('|') < best.items.join('|'))
    ) {
      best = { ...r, maxSingle };
    }
  }
  if (best === null) return null;
  return {
    fan: best.fan,
    cappedFan: capFan(best.fan, input.rules),
    items: best.items,
    keys: best.keys,
  };
}

/** 听牌候选：枚举 16 种牌（手牌+副露该牌 <4 张），加入后成胡即入列（排序按牌型顺序）。 */
export function ermjTingTiles(hand: readonly Tile[], melds: readonly MahjongMeldView[] = []): Tile[] {
  const used = new Map<number, number>();
  for (const t of hand) used.set(tileType(t), (used.get(tileType(t)) ?? 0) + 1);
  for (const m of melds) {
    for (const t of m.tiles) used.set(tileType(t), (used.get(tileType(t)) ?? 0) + 1);
  }
  const out: Tile[] = [];
  for (const type of ERMJ_TILE_TYPES) {
    if ((used.get(type) ?? 0) >= 4) continue;
    const tile = tileFromType(type);
    if (canErmjHu([...hand, tile], melds)) out.push(tile);
  }
  return out;
}

/** 听牌结果：tiles 同 ermjTingTiles；maxFan = 结构番最大（按 fanCap 截断；不按 minFanToHu 过滤）。 */
export function ermjTingResult(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  rules: ErmjRulesConfig,
): ErmjTingResult {
  const tiles = ermjTingTiles(hand, melds);
  let maxStructural = 0;
  for (const tile of tiles) {
    const input: ErmjScoreInput = {
      hand: [...hand, tile],
      melds: [...melds],
      wonTile: tile,
      winKind: 'discard',
      winAfterKong: false,
      haiDi: false,
      visibleTiles: [],
      rules,
    };
    const decomps = ermjHuDecompositions(input.hand, input.melds);
    const ctx = scoreContext(input, true);
    for (const d of decomps) {
      const r = scoreErmjDecomposition(d, ctx);
      if (r.fan > maxStructural) maxStructural = r.fan;
    }
  }
  return { tiles, maxFan: capFan(maxStructural, rules) };
}
