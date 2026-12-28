/** 广东推倒胡牌堆：136 张（万/筒/条 1–9 + 风 东南西北 + 箭 中发白 各 4 张）。 */
import type { Tile, TdhGhostMode } from '@fight-the-landlord/protocol';
import { shuffleTiles } from '../deck';

export const TDH_DEAL_SIZE = 13;
export const TDH_SEATS = 4;
/** 发牌前牌墙 136；发牌后 84（庄家首摸后 83）。 */
export const TDH_WALL_SIZE = 136;
export const TDH_WALL_AFTER_DEAL = TDH_WALL_SIZE - TDH_SEATS * TDH_DEAL_SIZE;

export function createTdhDeck(ghostMode: TdhGhostMode = 'none'): Tile[] {
  const out: Tile[] = [];
  for (let s = 0 as 0 | 1 | 2 | 3 | 4; s <= 4; s = (s + 1) as 0 | 1 | 2 | 3 | 4) {
    const maxRank = s <= 2 ? 9 : s === 3 ? 4 : 3;
    for (let r = 1; r <= maxRank; r += 1) {
      for (let copy = 0; copy < 4; copy += 1) out.push({ s, r });
    }
  }
  if (ghostMode === 'flowers') {
    for (let r = 1; r <= 4; r += 1) out.push({ s: 5, r });
  }
  return out;
}

export interface TdhDeal {
  /** 各座位 13 张（按座位；玩家数 2 或 4）。 */
  hands: Tile[][];
  /** 余牌墙（4 人 84 / 2 人 110；flowers 模式 4 人 88 / 2 人 114；fan 指示牌已移出）。 */
  wall: Tile[];
  /** fan/fanDouble 的翻鬼指示牌（已从牌墙移出）。 */
  indicator?: Tile;
}

/** 发牌：playerCount×13 + 余牌墙。`testWall` 给定时必须恰总张数（136，flowers=140）；不替庄家摸第 14 张。 */
export function dealTdh(
  random: () => number,
  testWall?: readonly Tile[],
  playerCount: number = TDH_SEATS,
  ghostMode: TdhGhostMode = 'none',
): TdhDeal {
  if (playerCount !== 2 && playerCount !== 4) {
    throw new Error(`tdh playerCount must be 2 or 4, got ${String(playerCount)}`);
  }
  const wall = testWall === undefined ? shuffleTiles(createTdhDeck(ghostMode), random) : [...testWall];
  const expected = ghostMode === 'flowers' ? TDH_WALL_SIZE + 4 : TDH_WALL_SIZE;
  if (wall.length !== expected) {
    throw new Error(`tdh wall must be ${expected} tiles, got ${wall.length}`);
  }
  const hands: Tile[][] = [];
  let cursor = 0;
  for (let seat = 0; seat < playerCount; seat += 1) {
    hands.push(wall.slice(cursor, cursor + TDH_DEAL_SIZE));
    cursor += TDH_DEAL_SIZE;
  }
  let rest = wall.slice(cursor);
  let indicator: Tile | undefined;
  if (ghostMode === 'fan' || ghostMode === 'fanDouble') {
    indicator = rest[0];
    if (!indicator) throw new Error('tdh fan indicator missing');
    rest = rest.slice(1);
  }
  return { hands, wall: rest, ...(indicator === undefined ? {} : { indicator }) };
}
