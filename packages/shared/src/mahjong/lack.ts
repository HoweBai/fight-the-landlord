/** 定缺：强制规则、缺门优先、碰/杠限制。 */
import {
  MAHJONG_SUITS,
  ProtocolError,
  isRedDragon,
  type HzRulesConfig,
  type MahjongSuit,
  type Tile,
} from '@fight-the-landlord/protocol';
import { suitCounts } from './exchange';

export function presentSuits(hand: readonly Tile[]): MahjongSuit[] {
  const counts = suitCounts(hand);
  return MAHJONG_SUITS.filter((s) => counts[s]! > 0);
}

/** 3 门任选；2 门强制缺第三门；1 门只能在另两门中选。 */
export function validateLackSuit(hand: readonly Tile[], suit: MahjongSuit): void {
  if (!MAHJONG_SUITS.includes(suit)) throw new ProtocolError(`定缺花色必须是 0|1|2，收到 ${String(suit)}`);
  const present = presentSuits(hand);
  if (present.length === 1 && present[0] === suit) {
    throw new ProtocolError('手牌只有一门时，定缺必须选另外两门之一');
  }
  if (present.length === 2 && present.includes(suit)) {
    throw new ProtocolError('手牌只有两门时，定缺必须选缺少的那门');
  }
}

export function autoLackSuit(hand: readonly Tile[]): MahjongSuit {
  const present = presentSuits(hand);
  if (present.length === 1) {
    return MAHJONG_SUITS.find((s) => s !== present[0])!;
  }
  if (present.length === 2) {
    return MAHJONG_SUITS.find((s) => !present.includes(s))!;
  }
  const counts = suitCounts(hand);
  return [...MAHJONG_SUITS].sort((a, b) => counts[a]! - counts[b]! || a - b)[0]!;
}

export function hasLackTiles(hand: readonly Tile[], lack: MahjongSuit): boolean {
  return hand.some((t) => t.s === lack);
}

/** 有缺门牌 ⇒ 只能打缺门；否则任意手牌。 */
export function canDiscard(hand: readonly Tile[], lack: MahjongSuit, tile: Tile): boolean {
  if (!hand.some((t) => t.s === tile.s && t.r === tile.r)) return false;
  return hasLackTiles(hand, lack) ? tile.s === lack : true;
}

/** 红中/血流弃牌规则上下文（hz 由调用方双门控后传入；null = 普通规则）。 */
export interface DiscardRulesContext {
  hz: HzRulesConfig | null;
  /** 血流成河（含 xlch_hz）已胡摸一打一。 */
  xlchHued?: boolean;
  /** xlchHued 时本回合刚摸到的牌；缺失时摸一打一不成立。 */
  drawnTile?: Tile | null;
}

/**
 * 服务端弃牌合法性唯一真源（`discard` 动作与 `autoAction` 共用）。
 *
 * 规则顺序：
 * 1. 牌必须在手牌中；
 * 2. `xlchHued` 摸一打一：
 *    - 放宽（hz 且 discardable=false 且刚摸为红中）：缺门优先；否则任意非红中，仅红中兜底；
 *    - 非放宽：必须刚摸牌，且仍守缺门优先（旧动作：精确检查先于 canDiscard）；
 * 3. 非已胡：缺门优先；hz 红中在 discardable=false 时仅手中无任何非红中牌可打（兜底）；
 * 4. 其余合法。
 */
export function canDiscardWithRules(
  hand: readonly Tile[],
  lack: MahjongSuit,
  tile: Tile,
  ctx: DiscardRulesContext,
): boolean {
  if (!hand.some((t) => t.s === tile.s && t.r === tile.r)) return false;
  if (ctx.xlchHued) {
    const drawn = ctx.drawnTile ?? null;
    if (!drawn) return false;
    const relax =
      ctx.hz !== null && !ctx.hz.hongzhong.discardable && isRedDragon(drawn);
    if (relax) {
      if (hasLackTiles(hand, lack)) return tile.s === lack;
      if (isRedDragon(tile)) return hand.every(isRedDragon);
      return true;
    }
    if (tile.s !== drawn.s || tile.r !== drawn.r) return false;
    return !hasLackTiles(hand, lack) || tile.s === lack;
  }
  if (hasLackTiles(hand, lack)) return tile.s === lack;
  if (ctx.hz !== null && isRedDragon(tile) && !ctx.hz.hongzhong.discardable) {
    return hand.every(isRedDragon);
  }
  return true;
}

/** 缺门牌不能碰/杠。 */
export function canPengOrGang(hand: readonly Tile[], lack: MahjongSuit, tile: Tile): boolean {
  if (tile.s === lack) return false;
  return hand.filter((t) => t.s === tile.s && t.r === tile.r).length >= 2;
}

export function canMeldedGang(hand: readonly Tile[], lack: MahjongSuit, tile: Tile): boolean {
  if (!canPengOrGang(hand, lack, tile)) return false;
  return hand.filter((t) => t.s === tile.s && t.r === tile.r).length >= 3;
}

export function removeTile(hand: readonly Tile[], tile: Tile): Tile[] {
  const idx = hand.findIndex((t) => t.s === tile.s && t.r === tile.r);
  if (idx < 0) throw new ProtocolError(`牌不在手牌中：${tile.s}-${tile.r}`);
  const out = [...hand];
  out.splice(idx, 1);
  return out;
}
