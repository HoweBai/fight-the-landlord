/**
 * 红中麻将牌规则唯一真源（S1：牌堆/红中拆分类 helpers；癞子分解在 S2）。
 *
 * 只有 `preset === 'chengdu_hz'` 且带 `hz` 配置的规则启用红中规则；普通四川/tdh/sx 返回空/null。
 */
import {
  MAHJONG_RED_DRAGON_COUNT,
  MAHJONG_RED_DRAGON_TILE,
  MAHJONG_SICHUAN_TILE_TYPES,
  tileType,
  type HzRulesConfig,
  type MahjongMeldView,
  type MahjongRulesConfig,
  type MahjongSuit,
  type Tile,
} from '@fight-the-landlord/protocol';

/** 癞子分解/计分所需 options（`null` = 普通无癞子快路径）。定义于此作为唯一真源。 */
export interface HuWildcardOptions {
  wildcard: Tile;
  allowOverFour: boolean;
  substituteLackSuit: boolean;
  sevenPairsWithWildcard: boolean;
  wildcardRoot: boolean;
  wildcardLongQiDui: boolean;
}

export const RED_DRAGON_TILE: Readonly<Tile> = Object.freeze({
  s: MAHJONG_RED_DRAGON_TILE.s,
  r: MAHJONG_RED_DRAGON_TILE.r,
}) as Readonly<Tile>;

/** 红中规则对象；仅 chengdu_hz 预设返回，否则 null。 */
export function hzRulesOf(rules: MahjongRulesConfig): HzRulesConfig | null {
  return rules.preset === 'chengdu_hz' && rules.hz ? rules.hz : null;
}

/** 本局癞子牌；仅红中变体返回 `{s:4,r:1}`。 */
export function wildcardTileOf(rules: MahjongRulesConfig): Tile | null {
  return hzRulesOf(rules) ? { s: 4, r: 1 } : null;
}

export function isWildcardTile(tile: Tile, rules: MahjongRulesConfig): boolean {
  const w = wildcardTileOf(rules);
  return w !== null && tile.s === w.s && tile.r === w.r;
}

/** 拆分天然牌与红中张数（无红中规则时全部视为天然）。 */
export function splitWildcards(
  tiles: readonly Tile[],
  rules: MahjongRulesConfig,
): { natural: Tile[]; wildcardCount: number } {
  const wildcard = wildcardTileOf(rules);
  if (wildcard === null) return { natural: [...tiles], wildcardCount: 0 };
  const natural: Tile[] = [];
  let wildcardCount = 0;
  for (const tile of tiles) {
    if (tile.s === wildcard.s && tile.r === wildcard.r) wildcardCount += 1;
    else natural.push(tile);
  }
  return { natural, wildcardCount };
}

/** 癞子可代位的牌型 id 集合：默认排除缺门（18 型）；substituteLackSuit=true 时 27 型。 */
export function allowedSubstituteTypes(
  lackSuit: MahjongSuit,
  rules: MahjongRulesConfig,
): number[] {
  const hz = hzRulesOf(rules);
  if (!hz) return [];
  const out: number[] = [];
  for (let type = 0; type < MAHJONG_SICHUAN_TILE_TYPES; type += 1) {
    if (!hz.wildcard.substituteLackSuit && Math.floor(type / 9) === lackSuit) continue;
    out.push(type);
  }
  return out;
}

/** 按规则生成完整牌堆：普通四川 108；红中变体 108 + 4 红中。 */
export function deckTilesForRules(rules?: MahjongRulesConfig | null): Tile[] {
  const out: Tile[] = [];
  for (let s = 0 as 0 | 1 | 2; s <= 2; s = (s + 1) as 0 | 1 | 2) {
    for (let r = 1; r <= 9; r += 1) {
      for (let copy = 0; copy < 4; copy += 1) out.push({ s, r });
    }
  }
  if (rules && hzRulesOf(rules)) {
    for (let i = 0; i < MAHJONG_RED_DRAGON_COUNT; i += 1) {
      out.push({ s: MAHJONG_RED_DRAGON_TILE.s, r: MAHJONG_RED_DRAGON_TILE.r });
    }
  } else if (rules && (rules.preset === 'tuidaohu' || rules.preset === 'shanxi')) {
    // 136 张完整牌（含风牌 4×4 与箭牌 3×4）；与 wallSizeForRules 的 136 自洽。
    for (let r = 1; r <= 4; r += 1) {
      for (let copy = 0; copy < 4; copy += 1) out.push({ s: 3, r });
    }
    for (let r = 1; r <= 3; r += 1) {
      for (let copy = 0; copy < 4; copy += 1) out.push({ s: 4, r });
    }
  }
  return out;
}

/** 发牌前牌堆张数：普通四川 108；红中变体 112；tdh/sx 136。 */
export function wallSizeForRules(rules: MahjongRulesConfig): number {
  if (hzRulesOf(rules)) return 108 + MAHJONG_RED_DRAGON_COUNT;
  if (rules.preset === 'tuidaohu' || rules.preset === 'shanxi') return 136;
  return 108;
}

/** 由规则生成癞子分解 options；非 chengdu_hz 规则返回 null（走无癞子快路径）。 */
export function huWildcardOptionsOf(rules: MahjongRulesConfig): HuWildcardOptions | null {
  const hz = hzRulesOf(rules);
  const wildcard = wildcardTileOf(rules);
  if (!hz || !wildcard) return null;
  return {
    wildcard,
    allowOverFour: hz.wildcard.allowOverFour,
    substituteLackSuit: hz.wildcard.substituteLackSuit,
    sevenPairsWithWildcard: hz.fan.sevenPairsWithWildcard,
    wildcardRoot: hz.fan.wildcardRoot,
    wildcardLongQiDui: hz.fan.wildcardLongQiDui,
  };
}

function validEffectiveType(meld: MahjongMeldView): number | null {
  const et: unknown = meld.effectiveType;
  if (typeof et === 'number' && Number.isInteger(et)) return et;
  return null;
}

/** 副露有效牌型 id（0..33）：有效整数 effectiveType 优先，否则取 tiles[0] 的 tileType；空副露 -1。 */
export function effectiveMeldType(meld: MahjongMeldView): number {
  const et = validEffectiveType(meld);
  if (et !== null) return et;
  const first = meld.tiles[0];
  return first ? tileType(first) : -1;
}

/** 副露中作为癞子代位的红中张数（缺省 0）。 */
export function effectiveMeldWildcardCount(meld: MahjongMeldView): number {
  return meld.wildcardCount ?? 0;
}

/** 副露是否含癞子代位（wildcardCount>0）。 */
export function meldHasWildcardSubstitution(meld: MahjongMeldView): boolean {
  return effectiveMeldWildcardCount(meld) > 0;
}

/**
 * 副露有效数牌计数（27 型）：
 * - effectiveType 为有效整数：0..26 ⇒ 整副张数计入该型；其余（字牌/越界）忽略；
 * - effectiveType 缺失/非整数：逐张按 tile.s<=2 的 tileType 计入（字牌忽略）。
 */
export function effectiveMeldNumberCounts(melds: readonly MahjongMeldView[]): number[] {
  const counts = new Array<number>(MAHJONG_SICHUAN_TILE_TYPES).fill(0);
  for (const meld of melds) {
    const et = validEffectiveType(meld);
    if (et !== null) {
      if (et >= 0 && et < MAHJONG_SICHUAN_TILE_TYPES) counts[et]! += meld.tiles.length;
      continue;
    }
    for (const tile of meld.tiles) {
      if (tile.s <= 2) counts[tile.s * 9 + (tile.r - 1)]! += 1;
    }
  }
  return counts;
}
