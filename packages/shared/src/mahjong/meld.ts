/** 碰/杠副露构造（纯函数；不修改入参）。 */
import { ProtocolError, isRedDragon, tileType, type MahjongMeldView, type Tile } from '@fight-the-landlord/protocol';

function take(hand: readonly Tile[], tile: Tile, n: number): { removed: Tile[]; rest: Tile[] } {
  const rest = [...hand];
  const removed: Tile[] = [];
  for (let i = 0; i < n; i += 1) {
    const idx = rest.findIndex((t) => t.s === tile.s && t.r === tile.r);
    if (idx < 0) throw new ProtocolError(`手牌中没有足够的 ${tile.s}-${tile.r}（需要 ${n} 张）`);
    removed.push(rest[idx]!);
    rest.splice(idx, 1);
  }
  return { removed, rest };
}

export interface MeldWildcardOptions {
  /** 癞子牌（红中）；仅在 hz 变体时由调用方传入。 */
  wildcard: Tile;
  /** 是否允许非红中目标用红中补足（缺省 true 兼容 S4 直接调用；动作层传 hz.wildcard.useInClaims）。 */
  useInClaims?: boolean;
  /** hz + discardMeldable && meldable：响应红中时产出红中字牌副露（effectiveType=31,wildcardCount=0）。 */
  redDragonMeld?: boolean;
}

function wildcardApplicable(tile: Tile, options?: MeldWildcardOptions): boolean {
  return (
    options !== undefined &&
    options.useInClaims !== false &&
    tile.s <= 2 &&
    !(tile.s === options.wildcard.s && tile.r === options.wildcard.r)
  );
}

/**
 * 碰/直杠构造核心：天然同型牌优先，红中补足。
 * 天然足够时产出与旧版逐字段一致的普通副露（无 effectiveType/wildcardCount/claimedTile）；
 * 用到红中时按 `[天然..., 红中..., claimed]` 排布并写特殊字段与 claimedTile。
 */
function buildClaimMeld(
  kind: 'peng' | 'gang',
  hand: readonly Tile[],
  tile: Tile,
  fromSeat: number,
  need: number,
  options?: MeldWildcardOptions,
): { meld: MahjongMeldView; hand: Tile[] } {
  const isWildTarget =
    options !== undefined &&
    tile.s === options.wildcard.s &&
    tile.r === options.wildcard.r;
  if (isWildTarget && options?.redDragonMeld) {
    const { removed, rest } = take(hand, tile, need);
    return {
      meld: {
        kind,
        tiles: [...removed, tile],
        fromSeat,
        effectiveType: 31,
        wildcardCount: 0,
      },
      hand: rest,
    };
  }
  if (!wildcardApplicable(tile, options)) {
    const { removed, rest } = take(hand, tile, need);
    return { meld: { kind, tiles: [...removed, tile], fromSeat }, hand: rest };
  }
  const wildcard = options!.wildcard;
  const naturalCount = hand.filter((t) => t.s === tile.s && t.r === tile.r).length;
  const naturalUsed = Math.min(need, naturalCount);
  const wildUsed = need - naturalUsed;
  const rest = [...hand];
  const naturalRemoved: Tile[] = [];
  const wildRemoved: Tile[] = [];
  for (let i = 0; i < naturalUsed; i += 1) {
    const idx = rest.findIndex((t) => t.s === tile.s && t.r === tile.r);
    if (idx < 0) throw new ProtocolError(`手牌中没有足够的天然同型牌（需要 ${need} 张）`);
    naturalRemoved.push(rest[idx]!);
    rest.splice(idx, 1);
  }
  for (let i = 0; i < wildUsed; i += 1) {
    const idx = rest.findIndex((t) => t.s === wildcard.s && t.r === wildcard.r);
    if (idx < 0) {
      throw new ProtocolError(`手牌中没有足够的天然同型牌或红中补足（需要 ${need} 张）`);
    }
    wildRemoved.push(rest[idx]!);
    rest.splice(idx, 1);
  }
  if (wildUsed === 0) {
    return { meld: { kind, tiles: [...naturalRemoved, tile], fromSeat }, hand: rest };
  }
  return {
    meld: {
      kind,
      tiles: [...naturalRemoved, ...wildRemoved, tile],
      fromSeat,
      claimedTile: { ...tile },
      effectiveType: tileType(tile),
      wildcardCount: wildUsed,
    },
    hand: rest,
  };
}

export function makePeng(
  hand: readonly Tile[],
  tile: Tile,
  fromSeat: number,
  options?: MeldWildcardOptions,
): { meld: MahjongMeldView; hand: Tile[] } {
  return buildClaimMeld('peng', hand, tile, fromSeat, 2, options);
}

export function makeMeldedGang(
  hand: readonly Tile[],
  tile: Tile,
  fromSeat: number,
  options?: MeldWildcardOptions,
): { meld: MahjongMeldView; hand: Tile[] } {
  return buildClaimMeld('gang', hand, tile, fromSeat, 3, options);
}

export function makeConcealedGang(
  hand: readonly Tile[],
  tile: Tile,
  options?: { wordDragon?: boolean },
): { meld: MahjongMeldView; hand: Tile[] } {
  if (options?.wordDragon && tileType(tile) !== 31) {
    throw new ProtocolError('红中字牌暗杠只能使用红中');
  }
  const { removed, rest } = take(hand, tile, 4);
  return {
    meld: options?.wordDragon
      ? { kind: 'angang', tiles: removed, effectiveType: 31, wildcardCount: 0 }
      : { kind: 'angang', tiles: removed },
    hand: rest,
  };
}

export function makeAddedGang(
  hand: readonly Tile[],
  meld: MahjongMeldView,
  tile: Tile,
): { meld: MahjongMeldView; hand: Tile[] } {
  if (meld.kind !== 'peng') throw new ProtocolError('补杠只能从碰升级');
  const rawWc: unknown = meld.wildcardCount;
  if (
    rawWc !== undefined &&
    (typeof rawWc !== 'number' || !Number.isInteger(rawWc) || rawWc < 0 || rawWc > 3)
  ) {
    throw new ProtocolError('补杠的碰副露形状非法');
  }
  const rawEt: unknown = meld.effectiveType;
  if (
    rawEt !== undefined &&
    (typeof rawEt !== 'number' || !Number.isInteger(rawEt) || rawEt < 0 || rawEt > 31)
  ) {
    throw new ProtocolError('补杠的碰副露形状非法');
  }
  const wc = rawWc ?? 0;
  const et = rawEt as number | undefined;
  if (wc > 0) {
    if (et === undefined || et < 0 || et > 26) {
      throw new ProtocolError('补杠的碰副露形状非法');
    }
    const redCount = meld.tiles.filter((t) => isRedDragon(t)).length;
    if (
      meld.tiles.length !== 3 ||
      redCount !== wc ||
      wc >= meld.tiles.length ||
      !meld.tiles.every((t) => isRedDragon(t) || tileType(t) === et)
    ) {
      throw new ProtocolError('补杠的碰副露形状非法');
    }
    if (tileType(tile) !== et) {
      throw new ProtocolError('补杠只能使用有效牌型的天然牌');
    }
  } else {
    const first = meld.tiles[0];
    if (!first) throw new ProtocolError('补杠的碰副露形状非法');
    if (!meld.tiles.every((t) => t.s === first.s && t.r === first.r)) {
      throw new ProtocolError('补杠的碰副露形状非法');
    }
    if (et !== undefined && tileType(first) !== et) {
      throw new ProtocolError('补杠的碰副露形状非法');
    }
    if (tileType(tile) !== tileType(first)) {
      throw new ProtocolError('补杠的牌型必须与碰一致');
    }
    if (
      et === 31 &&
      (meld.tiles.length !== 3 || meld.claimedTile !== undefined)
    ) {
      throw new ProtocolError('补杠的碰副露形状非法');
    }
  }
  const { removed, rest } = take(hand, tile, 1);
  return {
    meld: {
      ...meld,
      kind: 'gang',
      tiles: [...meld.tiles, ...removed],
      ...(meld.claimedTile ? { claimedTile: { ...meld.claimedTile } } : {}),
    },
    hand: rest,
  };
}

/**
 * 吃牌副露（推倒胡）：移除两张 `used` 手牌 + 弃牌 `tile` 成顺子。
 * 校验：两张手牌确实在手、与弃牌同花色、三张点数连续且互不相同。
 */
export function makeChi(
  hand: readonly Tile[],
  tile: Tile,
  fromSeat: number,
  used: readonly Tile[],
): { meld: MahjongMeldView; hand: Tile[] } {
  if (used.length !== 2) throw new ProtocolError('吃牌需要恰好两张手牌');
  if (tile.s > 2) throw new ProtocolError('字牌不能吃');
  const ranks = [tile.r, used[0]!.r, used[1]!.r].sort((a, b) => a - b);
  const valid =
    used.every((t) => t.s === tile.s) &&
    new Set(ranks).size === 3 &&
    ranks[1] === ranks[0]! + 1 &&
    ranks[2] === ranks[1]! + 1;
  if (!valid) throw new ProtocolError('吃牌必须组成同花色顺子');
  let rest = [...hand];
  for (const t of used) {
    const idx = rest.findIndex((h) => h.s === t.s && h.r === t.r);
    if (idx < 0) throw new ProtocolError('吃牌手牌不存在');
    rest.splice(idx, 1);
  }
  const tiles = [...used, tile].map((t) => ({ ...t })).sort((a, b) => tileType(a) - tileType(b));
  return {
    meld: { kind: 'chi', tiles, fromSeat, claimedTile: { ...tile } },
    hand: rest,
  };
}
