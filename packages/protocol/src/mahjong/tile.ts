/**
 * 麻将牌（协议层唯一形状）。
 *
 * - `s`：0=万、1=筒、2=条（四川三花色，`MAHJONG_SUIT_NAMES` 逐字钉死）；
 *   3=风（r 1..4 东南西北）、4=箭（r 1..3 中发白）（广东推倒胡 136 张）；
 * - `r`：数牌 1..9；风 1..4；箭 1..3；
 * - 一张牌没有独立 id：同花色同点数的 4 张完全等价。
 *
 * 编码：27 位（四川 108 张）或 34 位（推倒胡 136 张）计数串（每位 0..4），
 * 用于记录/日志；出站视图用 `Tile[]`。旧 27 位调用全部默认 27，零变化。
 * 本文件不 import `validate.ts`（避免与 views→mahjong→validate 成环）；
 * 解码抛普通 `Error`，由调用方包成 `ProtocolError`。
 */

export type MahjongSuit = 0 | 1 | 2;
export type TileSuit = MahjongSuit | 3 | 4 | 5;

export const MAHJONG_SUITS: readonly MahjongSuit[] = [0, 1, 2] as const;

/** 0=万、1=筒、2=条。客户端/规则文档必须用同一顺序。 */
export const MAHJONG_SUIT_NAMES: readonly string[] = ['万', '筒', '条'] as const;

/** 34 牌花色名：0..4。 */
export const TILE_SUIT_NAMES: readonly string[] = ['万', '筒', '条', '风', '箭'] as const;
export const HONOR_WIND_NAMES: readonly string[] = ['东', '南', '西', '北'] as const;
export const HONOR_DRAGON_NAMES: readonly string[] = ['中', '发', '白'] as const;

export interface Tile {
  s: TileSuit;
  r: number;
}

/** 四川麻将 27 种牌（旧编码长度；保留旧调用语义）。 */
export const MAHJONG_TILE_TYPES = 27;
/** 推倒胡 34 种牌（含风/箭）。 */
export const MAHJONG_TILE_TYPES_ALL = 34;
/** 推倒胡四花牌（梅/兰/竹/菊）追加后的 38 种牌（仅 tdh flowers 模式）。 */
export const MAHJONG_TILE_TYPES_WITH_FLOWERS = 38;
/** 花牌牌面名（s=5, r=1..4）。 */
export const MAHJONG_FLOWER_NAMES: readonly string[] = ['梅', '兰', '竹', '菊'] as const;
export const MAHJONG_SICHUAN_TILE_TYPES = MAHJONG_TILE_TYPES;
export const MAHJONG_HAND_SIZE = 14;
export const MAHJONG_WALL_SIZE = 108;
/** 推倒胡 136 张牌墙（发牌前）。 */
export const MAHJONG_TDH_WALL_SIZE = 136;
/** 红中牌实体的牌面与张数（红中变体牌堆 108 + 4 = 112）。 */
export const MAHJONG_RED_DRAGON_TILE = Object.freeze({ s: 4 as const, r: 1 }) as { readonly s: 4; readonly r: 1 };
export const MAHJONG_RED_DRAGON_COUNT = 4;

export function isTile(value: unknown): value is Tile {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const t = value as { s?: unknown; r?: unknown };
  if (!Number.isInteger(t.s) || !Number.isInteger(t.r)) return false;
  const s = t.s as number;
  const r = t.r as number;
  if (s === 0 || s === 1 || s === 2) return r >= 1 && r <= 9;
  if (s === 3) return r >= 1 && r <= 4;
  if (s === 4) return r >= 1 && r <= 3;
  if (s === 5) return r >= 1 && r <= 4;
  return false;
}

/** 仅四川 108 张牌（xzdd/xlch 的严格校验用）。 */
export function isSichuanTile(value: unknown): value is Tile {
  return isTile(value) && value.s <= 2;
}

/** 精确红中 `{s:4,r:1}`（箭牌「中」）。 */
export function isRedDragon(t: Tile): boolean {
  return t.s === 4 && t.r === 1;
}

/** 四川数牌或精确红中（红中变体校验用）；仍拒绝风牌/发财/白板。 */
export function isSichuanOrRedDragonTile(value: unknown): value is Tile {
  return isTile(value) && (value.s <= 2 || (value.s === 4 && value.r === 1));
}

/** 牌型 id：0..26 四川编码（万1..9=0..8，筒1..9=9..17，条1..9=18..26）；27..33 字牌（风 27..30，箭 31..33）。 */
export function tileType(t: Tile): number {
  if (t.s <= 2) return t.s * 9 + (t.r - 1);
  if (t.s === 3) return 27 + (t.r - 1);
  if (t.s === 5) return 34 + (t.r - 1);
  return 31 + (t.r - 1);
}

export function tileFromType(type: number): Tile {
  if (!Number.isInteger(type) || type < 0 || type >= MAHJONG_TILE_TYPES_WITH_FLOWERS) {
    throw new Error(`tile type out of range: ${type}`);
  }
  if (type < 27) {
    return { s: Math.floor(type / 9) as MahjongSuit, r: (type % 9) + 1 };
  }
  if (type < 31) return { s: 3, r: type - 26 };
  if (type < 34) return { s: 4, r: type - 30 };
  return { s: 5, r: type - 33 };
}

/** 牌面文字（兼容 27/34 两种牌）。 */
export function tileLabel(t: Tile): string {
  if (t.s <= 2) return `${t.r}${MAHJONG_SUIT_NAMES[t.s]}`;
  if (t.s === 3) return HONOR_WIND_NAMES[t.r - 1] ?? `风${t.r}`;
  if (t.s === 5) return MAHJONG_FLOWER_NAMES[t.r - 1] ?? `花${t.r}`;
  return HONOR_DRAGON_NAMES[t.r - 1] ?? `箭${t.r}`;
}

/** 按牌型稳定升序；不修改入参。 */
export function sortTiles(tiles: readonly Tile[]): Tile[] {
  return [...tiles].sort((a, b) => tileType(a) - tileType(b));
}

export function countTiles(tiles: readonly Tile[], types: 27 | 34 | 38 = MAHJONG_TILE_TYPES): number[] {
  const counts = new Array<number>(types).fill(0);
  for (const tile of tiles) {
    if (!isTile(tile)) throw new Error(`invalid tile: ${JSON.stringify(tile)}`);
    const type = tileType(tile);
    if (type >= types) {
      throw new Error(`tile type ${type} exceeds count length ${types}`);
    }
    counts[type] += 1;
  }
  return counts;
}

export function tilesFromCounts(counts: readonly number[], types: 27 | 34 | 38 = MAHJONG_TILE_TYPES): Tile[] {
  if (!Array.isArray(counts) || counts.length !== types) {
    throw new Error(`mahjong counts must have ${types} entries`);
  }
  const out: Tile[] = [];
  counts.forEach((n, type) => {
    if (!Number.isInteger(n) || n < 0 || n > 4) {
      throw new Error(`mahjong count at ${type} must be 0..4, got ${String(n)}`);
    }
    if (types === 38 && type >= 34 && n > 1) {
      throw new Error(`mahjong flower count at ${type} must be 0..1, got ${String(n)}`);
    }
    for (let i = 0; i < n; i += 1) out.push(tileFromType(type));
  });
  return out;
}

/** 27 位或 34 位计数串；不校验总和（13/14/张数由调用方按场景校验）。 */
export function encodeMahjongHand(tiles: readonly Tile[], types: 27 | 34 | 38 = MAHJONG_TILE_TYPES): string {
  return countTiles(tiles, types).join('');
}

/**
 * 计数串 → 牌。`expectedCards` 给定时校验总张数（记录写入用 13/14）。
 * `types` 默认 27（旧四川记录）；推倒胡传 34。
 * 非法长度/字符/越界/张数不符 ⇒ 抛普通 `Error`。
 */
export function decodeMahjongHand(
  s: string,
  expectedCards?: number,
  types: 27 | 34 | 38 = MAHJONG_TILE_TYPES,
): Tile[] {
  if (typeof s !== 'string' || s.length !== types) {
    throw new Error(`mahjong hand must be ${types} chars, got ${typeof s === 'string' ? s.length : typeof s}`);
  }
  const counts = [...s].map((ch, i) => {
    if (!/^[0-4]$/.test(ch)) throw new Error(`mahjong hand char ${i} must be 0..4, got ${JSON.stringify(ch)}`);
    return Number(ch);
  });
  const total = counts.reduce((a, b) => a + b, 0);
  if (expectedCards !== undefined && total !== expectedCards) {
    throw new Error(`mahjong hand must sum to ${expectedCards}, got ${total}`);
  }
  return tilesFromCounts(counts, types);
}
