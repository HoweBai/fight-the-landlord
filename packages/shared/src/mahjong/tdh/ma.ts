/** 推倒胡买马：方位分组与中马计算（纯函数）。 */
import type { MahjongMaResult, Tile } from '@fight-the-landlord/protocol';
import type { MahjongSession } from '../session';

/** 马牌方位组：0=庄(1/5/9/东)、1=下家(2/6/南/中)、2=对家(3/7/西/发)、3=上家(4/8/北/白)；花牌无组。 */
export function maGroupOfTile(tile: Tile): 0 | 1 | 2 | 3 | null {
  if (tile.s === 5) return null;
  if (tile.s <= 2) {
    const mod = tile.r % 4;
    return mod === 1 ? 0 : mod === 2 ? 1 : mod === 3 ? 2 : 3;
  }
  if (tile.s === 3) return (tile.r - 1) as 0 | 1 | 2 | 3;
  if (tile.s === 4) return tile.r as 1 | 2 | 3;
  return null;
}

/** 按庄家相对座位计算某座位的方位组。 */
export function maSeatGroup(seat: number, dealerSeat: number, playerCount: number): number {
  return ((seat - dealerSeat) % playerCount + playerCount) % playerCount;
}

/** 从牌墙前部只读翻 min(maCount, wall.length) 张，计算各赢家中马数。 */
export function resolveTdhMa(session: MahjongSession): MahjongMaResult | undefined {
  const maCount = session.rules.tdh?.maCount ?? 0;
  if (maCount <= 0 || session.state !== 'ended' || session.liuju) return undefined;
  const winnerSeats = session.players
    .filter((p) => (p.huHistory?.length ?? 0) > 0 || p.hu !== null)
    .map((p) => p.seat);
  if (winnerSeats.length === 0) return undefined;
  const playerCount = session.playerCount ?? 4;
  const tiles = session.wall.slice(0, Math.min(maCount, session.wall.length)).map((t) => ({ ...t }));
  const hitsBySeat = winnerSeats.map((seat) => {
    const group = maSeatGroup(seat, session.dealerSeat, playerCount);
    const hitCount = tiles.filter((t) => maGroupOfTile(t) === group).length;
    return { seat, hitCount };
  });
  return { tiles, hitsBySeat };
}
