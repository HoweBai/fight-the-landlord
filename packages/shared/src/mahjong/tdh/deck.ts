/** 广东推倒胡牌堆：136 张（万/筒/条 1–9 + 风 东南西北 + 箭 中发白 各 4 张）。 */
import type { Tile } from '@fight-the-landlord/protocol';
import { shuffleTiles } from '../deck';

export const TDH_DEAL_SIZE = 13;
export const TDH_SEATS = 4;
/** 发牌前牌墙 136；发牌后 84（庄家首摸后 83）。 */
export const TDH_WALL_SIZE = 136;
export const TDH_WALL_AFTER_DEAL = TDH_WALL_SIZE - TDH_SEATS * TDH_DEAL_SIZE;

export function createTdhDeck(): Tile[] {
  const out: Tile[] = [];
  for (let s = 0 as 0 | 1 | 2 | 3 | 4; s <= 4; s = (s + 1) as 0 | 1 | 2 | 3 | 4) {
    const maxRank = s <= 2 ? 9 : s === 3 ? 4 : 3;
    for (let r = 1; r <= maxRank; r += 1) {
      for (let copy = 0; copy < 4; copy += 1) out.push({ s, r });
    }
  }
  return out;
}

export interface TdhDeal {
  /** 4 家各 13 张（按座位）。 */
  hands: Tile[][];
  /** 84 张牌墙（服务端内部）。 */
  wall: Tile[];
}

/** 发牌：4×13 + 84。`testWall` 给定时必须恰 136 张；不替庄家摸第 14 张。 */
export function dealTdh(random: () => number, testWall?: readonly Tile[]): TdhDeal {
  const wall = testWall === undefined ? shuffleTiles(createTdhDeck(), random) : [...testWall];
  if (wall.length !== TDH_WALL_SIZE) {
    throw new Error(`tdh wall must be ${TDH_WALL_SIZE} tiles, got ${wall.length}`);
  }
  const hands: Tile[][] = [];
  let cursor = 0;
  for (let seat = 0; seat < TDH_SEATS; seat += 1) {
    hands.push(wall.slice(cursor, cursor + TDH_DEAL_SIZE));
    cursor += TDH_DEAL_SIZE;
  }
  return { hands, wall: wall.slice(cursor) };
}
