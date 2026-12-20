/**
 * 换三张选牌的纯形状校验（不校验手牌归属，供协议/引擎/出站/客户端共用）。
 *
 * - 恰好 3 张；
 * - 每张为合法四川数牌，或 `allowRedDragon=true` 时的精确红中 `{s:4,r:1}`；
 * - 非红中牌必须同花色；3 张全红中合法。
 */
import { isRedDragon, isSichuanTile, isTile } from './tile';

export function isValidMahjongExchangePick(tiles: unknown, allowRedDragon: boolean): boolean {
  if (!Array.isArray(tiles) || tiles.length !== 3) return false;
  let suit: number | null = null;
  for (const tile of tiles) {
    if (isSichuanTile(tile)) {
      if (suit === null) suit = tile.s;
      else if (tile.s !== suit) return false;
    } else if (!(allowRedDragon && isTile(tile) && isRedDragon(tile))) {
      return false;
    }
  }
  return true;
}
