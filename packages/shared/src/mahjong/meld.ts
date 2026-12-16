/** 碰/杠副露构造（纯函数；不修改入参）。 */
import { ProtocolError, tileType, type MahjongMeldView, type Tile } from '@fight-the-landlord/protocol';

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

export function makePeng(
  hand: readonly Tile[],
  tile: Tile,
  fromSeat: number,
): { meld: MahjongMeldView; hand: Tile[] } {
  const { removed, rest } = take(hand, tile, 2);
  return { meld: { kind: 'peng', tiles: [...removed, tile], fromSeat }, hand: rest };
}

export function makeMeldedGang(
  hand: readonly Tile[],
  tile: Tile,
  fromSeat: number,
): { meld: MahjongMeldView; hand: Tile[] } {
  const { removed, rest } = take(hand, tile, 3);
  return { meld: { kind: 'gang', tiles: [...removed, tile], fromSeat }, hand: rest };
}

export function makeConcealedGang(
  hand: readonly Tile[],
  tile: Tile,
): { meld: MahjongMeldView; hand: Tile[] } {
  const { removed, rest } = take(hand, tile, 4);
  return { meld: { kind: 'angang', tiles: removed }, hand: rest };
}

export function makeAddedGang(
  hand: readonly Tile[],
  meld: MahjongMeldView,
  tile: Tile,
): { meld: MahjongMeldView; hand: Tile[] } {
  if (meld.kind !== 'peng') throw new ProtocolError('补杠只能从碰升级');
  if (!meld.tiles.every((t) => t.s === meld.tiles[0]!.s && t.r === meld.tiles[0]!.r)) {
    throw new ProtocolError('补杠的碰副露形状非法');
  }
  const { removed, rest } = take(hand, tile, 1);
  return {
    meld: { kind: 'gang', tiles: [...meld.tiles, ...removed], fromSeat: meld.fromSeat },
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
