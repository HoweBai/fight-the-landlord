/** 二人麻将牌堆：64 张（万 1–9 + 风 东南西北 + 箭 中发白 各 4 张；无筒条/花牌）。 */
import { isTile, tileType, type Tile } from '@fight-the-landlord/protocol';

export const ERMJ_SEATS = 2;
export const ERMJ_DEAL_SIZE = 13;
/** 发牌前 64；发牌后 38；庄家首摸后 37。 */
export const ERMJ_WALL_SIZE = 64;
export const ERMJ_WALL_AFTER_DEAL = ERMJ_WALL_SIZE - ERMJ_SEATS * ERMJ_DEAL_SIZE;

/** 16 种合法牌型 id：万 0..8、风 27..30、箭 31..33。 */
export const ERMJ_TILE_TYPES: readonly number[] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 27, 28, 29, 30, 31, 32, 33];

export function isErmjTile(t: unknown): t is Tile {
  return isTile(t) && (t.s === 0 || t.s >= 3);
}

export function createErmjDeck(): Tile[] {
  const out: Tile[] = [];
  for (const s of [0, 3, 4] as const) {
    const maxRank = s === 0 ? 9 : s === 3 ? 4 : 3;
    for (let r = 1; r <= maxRank; r += 1) {
      for (let copy = 0; copy < 4; copy += 1) out.push({ s, r });
    }
  }
  return out;
}

function shuffle<T>(items: T[], random: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return arr;
}

export interface ErmjDeal {
  /** 2 家各 13 张（按座位）。 */
  hands: Tile[][];
  /** 38 张牌墙（服务端内部）。 */
  wall: Tile[];
}

/** 发牌：2×13 + 38。`testWall` 给定时按原顺序使用（必须 ≥27 张且全为合法牌）；不替庄家摸第 14 张。 */
export function dealErmj(random: () => number, testWall?: readonly Tile[]): ErmjDeal {
  let deck: Tile[];
  if (testWall !== undefined) {
    for (const t of testWall) {
      if (!isErmjTile(t)) throw new Error(`ermj testWall contains invalid tile ${JSON.stringify(t)}`);
    }
    if (testWall.length < ERMJ_SEATS * ERMJ_DEAL_SIZE + 1) {
      throw new Error(`ermj testWall too short: ${testWall.length}`);
    }
    deck = testWall.map((t) => ({ ...t }));
  } else {
    deck = shuffle(createErmjDeck(), random);
  }
  const hands: Tile[][] = [[], []];
  for (let i = 0; i < ERMJ_SEATS; i += 1) {
    hands[i] = deck.slice(i * ERMJ_DEAL_SIZE, (i + 1) * ERMJ_DEAL_SIZE);
  }
  // 额外健壮性：所有牌必须为 ermj 合法牌
  for (const t of deck) {
    if (!isErmjTile(t)) throw new Error(`ermj deck contains invalid tile ${JSON.stringify(t)}`);
    if (tileType(t) < 0) throw new Error('unreachable');
  }
  return { hands, wall: deck.slice(ERMJ_SEATS * ERMJ_DEAL_SIZE) };
}
