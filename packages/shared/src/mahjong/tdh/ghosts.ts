/** 推倒胡鬼牌类型解析（纯函数）。 */
import { MAHJONG_TILE_TYPES_ALL, tileType, type Tile, type TdhGhostRules } from '@fight-the-landlord/protocol';

/** 循环顺序的下一/下 n 个牌型：数牌同花色 1→..→9→1；字牌 东→南→西→北→中→发→白→东。 */
export function nextTileType(type: number, step: number): number {
  if (!Number.isInteger(type) || type < 0 || type >= MAHJONG_TILE_TYPES_ALL) {
    throw new Error(`tile type out of range: ${type}`);
  }
  if (type < 27) {
    const suit = Math.floor(type / 9);
    const rank = type % 9;
    return suit * 9 + ((rank + step) % 9);
  }
  return 27 + (((type - 27 + step) % 7) + 7) % 7;
}

export function ghostTypesOfMode(ghost: TdhGhostRules, indicator?: Tile): number[] {
  switch (ghost.mode) {
    case 'none':
      return [];
    case 'baiBan':
      return [33];
    case 'hongZhong':
      return [31];
    case 'flowers':
      return [34, 35, 36, 37];
    case 'fan': {
      if (!indicator) return [];
      return [nextTileType(tileType(indicator), 1)];
    }
    case 'fanDouble': {
      if (!indicator) return [];
      const first = nextTileType(tileType(indicator), 1);
      return [first, nextTileType(first, 1)];
    }
    default:
      return [];
  }
}

export function isGhostTile(tile: Tile, ghostTypes: readonly number[]): boolean {
  return ghostTypes.length > 0 && ghostTypes.includes(tileType(tile));
}
