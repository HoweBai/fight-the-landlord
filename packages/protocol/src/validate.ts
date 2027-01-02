/**
 * 运行期校验器。
 *
 * 这是把契约从「约定」变成「断言」的关键：类型只在编译期存在，
 * 而两端是**独立编译**的——服务端发了契约里没有的东西、或客户端
 * 误会了某个字段，只有运行期校验能当场抓住。
 *
 * 两个使用点（§6.2）：
 *  - 服务端：`validateOutbound(msg)` —— 发送前调用，拦住越界出站
 *  - 客户端：`validateInbound(msg)` —— 处理前调用，开发期即发现服务端漂移
 */

import { isValidDouZeroCard } from './codec';
import { isAvatarPresetId } from './avatar';
import { GAME_TYPES } from './game-types';
import {
  CLIENT_MESSAGE_TYPES,
  SERVER_MESSAGE_TYPES,
  type ClientMessage,
  type ClientMessageType,
  type ServerMessage,
  type ServerMessageType,
} from './messages';
import type { Card, Ddz2PlayerView, GameView, PlayerView, RoomPlayer } from './views';
import type { DdzSettlementResult } from './views';
import type { PdkPlayerView, PdkSettlementResult } from './pdk/types';
import type { MahjongAction } from './mahjong/actions';
import type { MahjongMeldView, MahjongPlayerView, MahjongSettlementResult } from './mahjong/types';
import {
  isRedDragon,
  isSichuanOrRedDragonTile,
  isSichuanTile,
  isTile,
  tileType,
  type Tile,
} from './mahjong/tile';
import { isValidMahjongExchangePick } from './mahjong/exchange';
// 变体的叶子谓词（零 import，不会与 validate.ts 成环）。
import {
  isHongzhongVariant,
  isMahjongVariant,
  MAHJONG_VARIANTS,
  type MahjongVariant,
} from './mahjong/variant';
import { isMahjongProfileId } from './mahjong/profile';
import { pdkRecentActionsWindow } from './pdk/window';
import type { SettlementResult } from './settlement';

export class ProtocolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProtocolError';
  }
}

/**
 * 永不出站的字段名（§4.2）。**出现任何一个都视为数据泄漏。**
 *
 * 注意 `hand` 不在这个列表里——自己的 `hand` 是要下发的；
 * 「他人的 hand」靠 `PlayerView` 的结构本身保证（它只有一个 `hand`）。
 */
export const FORBIDDEN_OUTBOUND_KEYS: readonly string[] = [
  'actionLog',
  'isRobot',
  'botId',
  'skillLevel',
  'thinkingSpeed', // 拟人化思考延迟：服务端内部字段，玩家面永不出站
  'deviceId', // K3：服务器可见；玩家面永不出站
  // 多玩法片：服务端内部/规则态字段，永不出站
  'rules', // 会话规则快照；视图用 pdkRules（白名单字段）
  'lastPlayedHand', // 规则跟牌目标；出站只给 recentActions 显示窗口
  'unusedCards', // 2 人局扣牌（审计用）
  'initialHands', // 发牌快照
  'landlordCards', // 2 人地主牌（内部字段；出站只给公开后的 bottomCards）
  'botIds',
  'botSkillLevels',
  'botThinkingSpeeds',
  // 麻将：牌墙/RNG/过水内部结构，永不出站
  'wall',
  'rngSeed',
  'passedHu',
] as const;

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function assertNum(v: unknown, path: string): asserts v is number {
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    throw new ProtocolError(`${path} must be a finite number, got ${JSON.stringify(v)}`);
  }
}

function assertStr(v: unknown, path: string): asserts v is string {
  if (typeof v !== 'string') {
    throw new ProtocolError(`${path} must be a string, got ${JSON.stringify(v)}`);
  }
}

/** 整数 + 闭区间校验（`assertNum` 只保证有限数 —— 它允许 `-1`/`99`/`1.5`）。 */
function assertInt(v: unknown, path: string, min: number, max: number): asserts v is number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
    throw new ProtocolError(
      `${path} must be an integer in ${min}..${max}, got ${JSON.stringify(v)}`,
    );
  }
}

/**
 * 多玩法可选字段：**只有 undefined 算缺省**；空串/未知 id 报错（K3）。
 * 审查 P2-5：复用叶子模块的 `GAME_TYPES`（零 import，不会与 game.ts 成环）；
 * 新增玩法时这里自动跟随，不再需要手工同步第二份元组。
 */
const KNOWN_GAME_TYPES = GAME_TYPES;

function assertOptionalGameType(v: unknown, path: string): void {
  if (v === undefined) return;
  if (typeof v !== 'string' || !(KNOWN_GAME_TYPES as readonly string[]).includes(v)) {
    throw new ProtocolError(
      `${path} must be one of ${KNOWN_GAME_TYPES.join(' | ')}, got ${JSON.stringify(v)}`,
    );
  }
}

function assertOptionalPlayerCount(v: unknown, path: string): void {
  if (v === undefined) return;
  assertInt(v, path, 2, 4);
}

/**
 * 麻将变体：可选枚举（`xzdd` | `xlch`）。只有 `undefined` 算缺省
 * （与 `assertOptionalGameType` 同口径：空串/`null`/未知 id 都报错）。
 * 变体**不进** `MahjongRulesConfig`——它只随房间/匹配/视图/结算/记录字段走。
 */
function assertOptionalMahjongVariant(v: unknown, path: string): void {
  if (v === undefined) return;
  if (!isMahjongVariant(v)) {
    throw new ProtocolError(`${path} must be one of ${MAHJONG_VARIANTS.join(' | ')}, got ${JSON.stringify(v)}`);
  }
}

/**
 * 血流成河 S1 内联校验：`variant` **仅麻将载荷**合法。
 *
 * 用于 `room.match` / `room.join` / `room.matched` / `room.state_update` 四处——
 * 非麻将载荷带 variant ⇒ `ProtocolError`（⇒ `10001`）。旧客户端/旧服务端不带该键，
 * 完全不受影响。
 */
function assertVariantOnlyForMahjong(p: Record<string, unknown>, path: string): void {
  if (p.variant === undefined) return;
  if (p.gameType !== 'mahjong') {
    throw new ProtocolError(
      `${path}.variant is only valid for mahjong payloads (gameType must be 'mahjong', got ${JSON.stringify(p.gameType)})`,
    );
  }
  assertOptionalMahjongVariant(p.variant, `${path}.variant`);
}

/** 麻将 profileId（2026-12-21）：仅麻将载荷合法、形状受注册表 id 约束。 */
function assertProfileIdOnlyForMahjong(p: Record<string, unknown>, path: string): void {
  if (p.profileId === undefined) return;
  if (p.gameType !== 'mahjong') {
    throw new ProtocolError(
      `${path}.profileId is only valid for mahjong payloads (gameType must be 'mahjong', got ${JSON.stringify(p.gameType)})`,
    );
  }
  if (!isMahjongProfileId(p.profileId)) {
    throw new ProtocolError(
      `${path}.profileId must match /^[a-z][a-z0-9_]{1,48}$/, got ${JSON.stringify(p.profileId)}`,
    );
  }
}

/**
 * `Card[]` 的形状校验（R696）。
 *
 * ⚠️ **不做同 `r` 去重**——两张王的 `r` 本就不同（20 / 30），去重规则无处生效；
 * 四条同点数不同花色的牌是合法的。
 */
function assertCardArray(v: unknown, path: string): asserts v is Card[] {
  if (!Array.isArray(v)) throw new ProtocolError(`${path} must be an array`);
  v.forEach((c, i) => {
    if (!isObj(c)) {
      throw new ProtocolError(`${path}[${i}] must be a Card object with {r, s}`);
    }
    if (!isValidDouZeroCard(c.r)) {
      throw new ProtocolError(
        `${path}[${i}].r is not a valid DouZero card value: ${JSON.stringify(c.r)}`,
      );
    }
    if (!Number.isInteger(c.s) || (c.s as number) < 0 || (c.s as number) > 4) {
      throw new ProtocolError(
        `${path}[${i}].s must be an integer in 0..4, got ${JSON.stringify(c.s)}`,
      );
    }
  });
}

/** 递归扫描，任何禁止字段出现即抛错。 */
export function assertNoLeak(node: unknown, path = '$'): void {
  if (Array.isArray(node)) {
    node.forEach((n, i) => assertNoLeak(n, `${path}[${i}]`));
    return;
  }
  if (!isObj(node)) return;
  for (const key of Object.keys(node)) {
    if (FORBIDDEN_OUTBOUND_KEYS.includes(key)) {
      throw new ProtocolError(
        `outbound payload leaks forbidden field "${key}" at ${path}.${key} — see docs/design.md §4.2`,
      );
    }
    assertNoLeak(node[key], `${path}.${key}`);
  }
}

function assertPlayerView(v: unknown, path: string): asserts v is PlayerView {
  if (!isObj(v)) throw new ProtocolError(`${path} must be a PlayerView object`);
  assertOptionalGameType(v.gameType, `${path}.gameType`);
  assertOptionalPlayerCount(v.playerCount, `${path}.playerCount`);
  if (v.playerCount !== undefined && v.playerCount !== 3) {
    throw new ProtocolError(`${path}.playerCount must be 3 for 3-player doudizhu PlayerView`);
  }
  assertStr(v.roomCode, `${path}.roomCode`);
  assertNum(v.version, `${path}.version`);
  if (v.state !== 'init' && v.state !== 'bidding' && v.state !== 'playing' && v.state !== 'ended') {
    throw new ProtocolError(`${path}.state is not a valid game state: ${JSON.stringify(v.state)}`);
  }
  assertNum(v.seat, `${path}.seat`);
  assertNum(v.baseScore, `${path}.baseScore`);
  if ((v.baseScore as number) <= 0) {
    throw new ProtocolError(`${path}.baseScore must be positive, got ${JSON.stringify(v.baseScore)}`);
  }
  assertCardArray(v.hand, `${path}.hand`);
  if (!Array.isArray(v.cardCounts) || v.cardCounts.length !== 3) {
    throw new ProtocolError(`${path}.cardCounts must be a 3-tuple`);
  }
  v.cardCounts.forEach((n, i) => assertNum(n, `${path}.cardCounts[${i}]`));
  // 挂机治理（C23）：按座位的托管态——恰三元、全 boolean，与 cardCounts 同族
  if (!Array.isArray(v.trustees) || v.trustees.length !== 3) {
    throw new ProtocolError(`${path}.trustees must be a 3-tuple`);
  }
  v.trustees.forEach((b, i) => {
    if (typeof b !== 'boolean') {
      throw new ProtocolError(`${path}.trustees[${i}] must be a boolean, got ${JSON.stringify(b)}`);
    }
  });
  // 不变式：自己的手牌张数必须与公开的计数一致
  if (v.hand.length !== (v.cardCounts as number[])[v.seat as number]) {
    throw new ProtocolError(
      `${path}: hand.length (${v.hand.length}) must equal cardCounts[seat] (${String((v.cardCounts as number[])[v.seat as number])})`,
    );
  }
  if (v.bottomCards !== null) assertCardArray(v.bottomCards, `${path}.bottomCards`);
  if (v.landlordSeat !== null) assertNum(v.landlordSeat, `${path}.landlordSeat`);
  assertNum(v.currentPlayer, `${path}.currentPlayer`);
  // 协议 ④：窗口 = 2、「不出」用 null 表示
  if (!Array.isArray(v.recentActions)) {
    throw new ProtocolError(`${path}.recentActions must be an array`);
  }
  if (v.recentActions.length > 2) {
    throw new ProtocolError(
      `${path}.recentActions must have at most 2 items (窗口 2), got ${v.recentActions.length}`,
    );
  }
  v.recentActions.forEach((a, i) => {
    const p = `${path}.recentActions[${i}]`;
    if (!isObj(a)) throw new ProtocolError(`${p} must be an object`);
    // ⚠️ 现全校验器**从不检查键存在性** ⇒ 必须显式判，否则「cards 缺失」与
    //    「cards: null」在窄化后无法区分（而后者是合法的「不出」）
    if (!('seat' in a)) throw new ProtocolError(`${p} must have a "seat" key`);
    if (!('cards' in a)) throw new ProtocolError(`${p} must have a "cards" key`);
    assertInt(a.seat, `${p}.seat`, 0, 2);
    if (a.cards === null) return; // 「不出」—— 合法且**必须**是这个字面值
    // 🔴 不得把 null 塞进 assertCardArray（它与 hand/bottomCards 共用、会因 null 变红）
    assertCardArray(a.cards, `${p}.cards`);
    if ((a.cards as Card[]).length === 0) {
      throw new ProtocolError(`${p}.cards must not be empty (空手出牌不存在；「不出」用 null 表示)`);
    }
  });
  assertNum(v.turnDeadlineAt, `${path}.turnDeadlineAt`);
  if (!isObj(v.bidPhase)) throw new ProtocolError(`${path}.bidPhase must be an object`);
  assertNum((v.bidPhase as Record<string, unknown>).currentBidder, `${path}.bidPhase.currentBidder`);
  assertNum((v.bidPhase as Record<string, unknown>).grabActions, `${path}.bidPhase.grabActions`);
  const bp = v.bidPhase as Record<string, unknown>;
  if (bp.kind !== 'call' && bp.kind !== 'rob') {
    throw new ProtocolError(`${path}.bidPhase.kind must be 'call' or 'rob', got ${JSON.stringify(bp.kind)}`);
  }
  if (!Array.isArray(bp.decisions)) {
    throw new ProtocolError(`${path}.bidPhase.decisions must be an array`);
  }
  if (bp.decisions.length > 4) {
    throw new ProtocolError(
      `${path}.bidPhase.decisions must have at most 4 items (一轮制 + 一次反抢), got ${bp.decisions.length}`,
    );
  }
  bp.decisions.forEach((d, i) => {
    const p = `${path}.bidPhase.decisions[${i}]`;
    if (!isObj(d)) throw new ProtocolError(`${p} must be an object`);
    // ⚠️ 现全校验器**从不检查键存在性** ⇒ 这里必须显式判，否则「缺 seat」会被当成合法
    if (!('seat' in d)) throw new ProtocolError(`${p} must have a "seat" key`);
    if (!('kind' in d)) throw new ProtocolError(`${p} must have a "kind" key`);
    if (!('grab' in d)) throw new ProtocolError(`${p} must have a "grab" key`);
    assertInt(d.seat, `${p}.seat`, 0, 2);
    if (d.kind !== 'call' && d.kind !== 'rob') {
      throw new ProtocolError(`${p}.kind must be 'call' or 'rob', got ${JSON.stringify(d.kind)}`);
    }
    if (typeof d.grab !== 'boolean') {
      throw new ProtocolError(`${p}.grab must be a boolean, got ${JSON.stringify(d.grab)}`);
    }
  });
}

function assertDdz2PlayerView(v: unknown, path: string): asserts v is Ddz2PlayerView {
  if (!isObj(v)) throw new ProtocolError(`${path} must be a Ddz2PlayerView object`);
  if (v.gameType !== 'doudizhu') {
    throw new ProtocolError(`${path}.gameType must be 'doudizhu' for 2-player doudizhu`);
  }
  if (v.playerCount !== 2) {
    throw new ProtocolError(`${path}.playerCount must be 2 for 2-player doudizhu`);
  }
  assertStr(v.roomCode, `${path}.roomCode`);
  assertNum(v.version, `${path}.version`);
  if (v.state !== 'init' && v.state !== 'bidding' && v.state !== 'playing' && v.state !== 'ended') {
    throw new ProtocolError(`${path}.state is not a valid game state: ${JSON.stringify(v.state)}`);
  }
  assertInt(v.seat, `${path}.seat`, 0, 1);
  assertNum(v.baseScore, `${path}.baseScore`);
  if ((v.baseScore as number) <= 0) {
    throw new ProtocolError(`${path}.baseScore must be positive, got ${JSON.stringify(v.baseScore)}`);
  }
  assertCardArray(v.hand, `${path}.hand`);
  if (!Array.isArray(v.cardCounts) || v.cardCounts.length !== 2) {
    throw new ProtocolError(`${path}.cardCounts must be a 2-tuple`);
  }
  v.cardCounts.forEach((n, i) => assertNum(n, `${path}.cardCounts[${i}]`));
  if (!Array.isArray(v.trustees) || v.trustees.length !== 2) {
    throw new ProtocolError(`${path}.trustees must be a 2-tuple`);
  }
  v.trustees.forEach((b, i) => {
    if (typeof b !== 'boolean') {
      throw new ProtocolError(`${path}.trustees[${i}] must be a boolean, got ${JSON.stringify(b)}`);
    }
  });
  if (v.hand.length !== (v.cardCounts as number[])[v.seat as number]) {
    throw new ProtocolError(
      `${path}: hand.length (${v.hand.length}) must equal cardCounts[seat] (${String((v.cardCounts as number[])[v.seat as number])})`,
    );
  }
  // 底牌：叫抢/init 阶段恒 null；地主确定后（playing/ended）公开 3 张（与三人版一致）。
  // 废牌：仅 ended 后公开 9 张。
  if (v.state === 'init' || v.state === 'bidding') {
    if (v.bottomCards !== null || v.deadCards !== null) {
      throw new ProtocolError(`${path}: bottomCards/deadCards must be null before playing`);
    }
  } else {
    if (!Array.isArray(v.bottomCards) || v.bottomCards.length !== 3) {
      throw new ProtocolError(`${path}.bottomCards must be 3 cards after bidding`);
    }
    assertCardArray(v.bottomCards, `${path}.bottomCards`);
    if (v.state === 'ended') {
      if (!Array.isArray(v.deadCards) || v.deadCards.length !== 9) {
        throw new ProtocolError(`${path}.deadCards must be 9 cards when ended`);
      }
      assertCardArray(v.deadCards, `${path}.deadCards`);
    } else if (v.deadCards !== null) {
      throw new ProtocolError(`${path}: deadCards must be null before ended`);
    }
  }
  if (v.landlordSeat !== null) assertInt(v.landlordSeat, `${path}.landlordSeat`, 0, 1);
  if ((v.state === 'playing' || v.state === 'ended') && v.landlordSeat === null) {
    throw new ProtocolError(`${path}.landlordSeat must be 0 or 1 after bidding`);
  }
  assertInt(v.currentPlayer, `${path}.currentPlayer`, 0, 1);
  if (!Array.isArray(v.recentActions)) {
    throw new ProtocolError(`${path}.recentActions must be an array`);
  }
  if (v.recentActions.length > 2) {
    throw new ProtocolError(`${path}.recentActions must have at most 2 items`);
  }
  v.recentActions.forEach((a, i) => {
    const p = `${path}.recentActions[${i}]`;
    if (!isObj(a)) throw new ProtocolError(`${p} must be an object`);
    if (!('seat' in a)) throw new ProtocolError(`${p} must have a "seat" key`);
    if (!('cards' in a)) throw new ProtocolError(`${p} must have a "cards" key`);
    assertInt(a.seat, `${p}.seat`, 0, 1);
    if (a.cards === null) return;
    assertCardArray(a.cards, `${p}.cards`);
    if ((a.cards as Card[]).length === 0) {
      throw new ProtocolError(`${p}.cards must not be empty`);
    }
  });
  assertNum(v.turnDeadlineAt, `${path}.turnDeadlineAt`);
  if (!isObj(v.bidPhase)) throw new ProtocolError(`${path}.bidPhase must be an object`);
  const bp = v.bidPhase as Record<string, unknown>;
  assertInt(bp.currentBidder, `${path}.bidPhase.currentBidder`, 0, 1);
  assertInt(bp.landlordCandidate, `${path}.bidPhase.landlordCandidate`, -1, 1);
  assertInt(bp.grabCount, `${path}.bidPhase.grabCount`, 0, 5);
  assertInt(bp.letCount, `${path}.bidPhase.letCount`, 0, 5);
  if ((bp.letCount as number) > (bp.grabCount as number)) {
    throw new ProtocolError(`${path}.bidPhase.letCount must be <= grabCount`);
  }
  assertNum(bp.bidMultiplier, `${path}.bidPhase.bidMultiplier`);
  assertInt(bp.redealCount, `${path}.bidPhase.redealCount`, 0, 999);
  if (bp.kind !== 'rob') {
    throw new ProtocolError(`${path}.bidPhase.kind must be 'rob' for 2-player doudizhu`);
  }
  if (!Array.isArray(bp.decisions)) {
    throw new ProtocolError(`${path}.bidPhase.decisions must be an array`);
  }
  if (bp.decisions.length > 6) {
    throw new ProtocolError(`${path}.bidPhase.decisions must have at most 6 items`);
  }
  bp.decisions.forEach((d, i) => {
    const p = `${path}.bidPhase.decisions[${i}]`;
    if (!isObj(d)) throw new ProtocolError(`${p} must be an object`);
    if (!('seat' in d)) throw new ProtocolError(`${p} must have a "seat" key`);
    if (!('kind' in d)) throw new ProtocolError(`${p} must have a "kind" key`);
    if (!('grab' in d)) throw new ProtocolError(`${p} must have a "grab" key`);
    assertInt(d.seat, `${p}.seat`, 0, 1);
    if (d.kind !== 'rob') throw new ProtocolError(`${p}.kind must be 'rob'`);
    if (typeof d.grab !== 'boolean') throw new ProtocolError(`${p}.grab must be a boolean`);
  });
  if (!isObj(v.playPhase)) throw new ProtocolError(`${path}.playPhase must be an object`);
  assertNum((v.playPhase as Record<string, unknown>).bombCount, `${path}.playPhase.bombCount`);
  if (v.winner !== undefined && v.winner !== 'landlord' && v.winner !== 'farmer') {
    throw new ProtocolError(`${path}.winner must be 'landlord' | 'farmer'`);
  }
}

function assertPdkPlayerView(v: unknown, path: string): asserts v is PdkPlayerView {
  if (!isObj(v)) throw new ProtocolError(`${path} must be a PdkPlayerView object`);
  if (v.gameType !== 'paodekuai') {
    throw new ProtocolError(`${path}.gameType must be 'paodekuai', got ${JSON.stringify(v.gameType)}`);
  }
  assertOptionalPlayerCount(v.playerCount, `${path}.playerCount`);
  if (v.playerCount === undefined) {
    throw new ProtocolError(`${path}.playerCount is required for paodekuai`);
  }
  const playerCount = v.playerCount as number;
  assertStr(v.roomCode, `${path}.roomCode`);
  assertNum(v.version, `${path}.version`);
  if (v.state !== 'playing' && v.state !== 'ended') {
    throw new ProtocolError(`${path}.state must be 'playing' | 'ended', got ${JSON.stringify(v.state)}`);
  }
  assertNum(v.seat, `${path}.seat`);
  assertInt(v.seat, `${path}.seat`, 0, playerCount - 1);
  assertNum(v.baseScore, `${path}.baseScore`);
  if ((v.baseScore as number) <= 0) {
    throw new ProtocolError(`${path}.baseScore must be positive`);
  }
  assertCardArray(v.hand, `${path}.hand`);
  if (!Array.isArray(v.cardCounts) || v.cardCounts.length !== playerCount) {
    throw new ProtocolError(`${path}.cardCounts must have length === playerCount (${playerCount})`);
  }
  v.cardCounts.forEach((n, i) => assertNum(n, `${path}.cardCounts[${i}]`));
  if (!Array.isArray(v.trustees) || v.trustees.length !== playerCount) {
    throw new ProtocolError(`${path}.trustees must have length === playerCount (${playerCount})`);
  }
  v.trustees.forEach((b, i) => {
    if (typeof b !== 'boolean') throw new ProtocolError(`${path}.trustees[${i}] must be a boolean`);
  });
  if (v.hand.length !== (v.cardCounts as number[])[v.seat as number]) {
    throw new ProtocolError(
      `${path}: hand.length (${v.hand.length}) must equal cardCounts[seat] (${String((v.cardCounts as number[])[v.seat as number])})`,
    );
  }
  assertNum(v.currentPlayer, `${path}.currentPlayer`);
  assertInt(v.currentPlayer, `${path}.currentPlayer`, 0, playerCount - 1);
  if (
    !Array.isArray(v.recentActions) ||
    v.recentActions.length > pdkRecentActionsWindow(playerCount)
  ) {
    throw new ProtocolError(
      `${path}.recentActions must be an array with at most ${pdkRecentActionsWindow(playerCount)} items (playerCount ${playerCount})`,
    );
  }
  v.recentActions.forEach((a, i) => {
    const p = `${path}.recentActions[${i}]`;
    if (!isObj(a)) throw new ProtocolError(`${p} must be an object`);
    if (!('seat' in a)) throw new ProtocolError(`${p} must have a "seat" key`);
    if (!('cards' in a)) throw new ProtocolError(`${p} must have a "cards" key`);
    assertInt(a.seat, `${p}.seat`, 0, playerCount - 1);
    if (a.cards === null) return;
    assertCardArray(a.cards, `${p}.cards`);
    if ((a.cards as Card[]).length === 0) {
      throw new ProtocolError(`${p}.cards must not be empty (「不出」用 null 表示)`);
    }
  });
  assertNum(v.turnDeadlineAt, `${path}.turnDeadlineAt`);
  if (typeof v.canPass !== 'boolean') {
    throw new ProtocolError(`${path}.canPass must be a boolean`);
  }
  assertNum(v.bombCount, `${path}.bombCount`);
  if (!isObj(v.pdkRules)) {
    throw new ProtocolError(`${path}.pdkRules must be an object`);
  }
  if (v.winnerSeats !== undefined) {
    if (!Array.isArray(v.winnerSeats) || v.winnerSeats.length === 0) {
      throw new ProtocolError(`${path}.winnerSeats must be a non-empty array`);
    }
    v.winnerSeats.forEach((s, i) => assertInt(s, `${path}.winnerSeats[${i}]`, 0, playerCount - 1));
  }
}

type TileMode = 'sichuan' | 'sichuan+redDragon' | 'all' | 'wan+honor' | 'tdh38';

function tileModeOfVariant(variant: unknown, allowFlowers = false): TileMode {
  if (variant === 'ermj') return 'wan+honor';
  if (variant === 'tdh') return allowFlowers ? 'tdh38' : 'all';
  if (variant === 'sx') return 'all';
  if (variant === 'xzdd_hz' || variant === 'xlch_hz') return 'sichuan+redDragon';
  return 'sichuan';
}

function tileMatchesMode(v: unknown, mode: TileMode): v is Tile {
  if (mode === 'tdh38') return isTile(v);
  if (mode === 'all') return isTile(v) && (v as Tile).s <= 4;
  if (mode === 'wan+honor') return isTile(v) && (v.s === 0 || (v.s >= 3 && v.s <= 4));
  if (mode === 'sichuan+redDragon') return isSichuanOrRedDragonTile(v);
  return isSichuanTile(v);
}

function assertTile(v: unknown, path: string, mode: TileMode | boolean = 'sichuan'): asserts v is Tile {
  const resolved: TileMode = mode === true ? 'all' : mode === false ? 'sichuan' : mode;
  if (!tileMatchesMode(v, resolved)) {
    throw new ProtocolError(
      `${path} must be a mahjong tile ${
        resolved === 'tdh38'
          ? '{s:0..5,r:1..9|4|3|4}'
          : resolved === 'all'
            ? '{s:0..4,r:1..9|4|3}'
            : resolved === 'wan+honor'
              ? '{s:0|3|4,r:1..9|4|3}'
              : resolved === 'sichuan+redDragon'
                ? '{s:0|1|2,r:1..9} or {s:4,r:1}'
                : '{s:0|1|2,r:1..9}'
      }`,
    );
  }
}

function assertTileArray(v: unknown, path: string, mode: TileMode | boolean = 'sichuan'): asserts v is Tile[] {
  if (!Array.isArray(v)) throw new ProtocolError(`${path} must be a Tile array`);
  v.forEach((t, i) => assertTile(t, `${path}[${i}]`, mode));
}

/** 麻将变体允许的人数：ermj 恒 2；tdh 允许 2 或 4；其余恒 4。 */
export function mahjongPlayerCountOfVariant(
  variant: unknown,
  playerCount: 2 | 4 = 4,
): 2 | 4 {
  if (variant === 'ermj') return 2;
  if (variant === 'tdh') return playerCount === 2 ? 2 : 4;
  return 4;
}

function assertSeatListUnique(v: unknown, path: string, pc: number): void {
  if (!Array.isArray(v)) throw new ProtocolError(`${path} must be an array`);
  const seen = new Set<number>();
  v.forEach((s, i) => {
    assertInt(s, `${path}[${i}]`, 0, pc - 1);
    if (seen.has(s as number)) {
      throw new ProtocolError(`${path} must not contain duplicate seat ${String(s)}`);
    }
    seen.add(s as number);
  });
}

function assertMahjongVariantPlayerCountPair(
  v: { gameType?: unknown; variant?: unknown; playerCount?: unknown },
  path: string,
): void {
  if (v.playerCount === undefined) return;
  const isMahjong = v.gameType === 'mahjong' || isMahjongVariant(v.variant);
  if (!isMahjong) return;
  const variant = isMahjongVariant(v.variant) ? v.variant : 'xzdd';
  if (
    (v.playerCount !== 2 && v.playerCount !== 4) ||
    v.playerCount !== mahjongPlayerCountOfVariant(variant, v.playerCount)
  ) {
    throw new ProtocolError(
      `${path}.playerCount (${String(v.playerCount)}) 不适用于麻将变体 ${variant}`,
    );
  }
}


/**
 * 麻将副露运行期校验（view / settlement / 记录接收侧共用）。
 *
 * - 普通副露（无 effectiveType/wildcardCount）对所有变体放行；
 * - hz 变体：effectiveType 可选整数 0..31；wildcardCount 可选整数 0..3；
 *   wildcardCount>0 ⇒ effectiveType 0..26 且 kind∈{peng,gang}，且 tiles 形状匹配（peng 3/gang 4、
 *   红中数=wildcardCount、至少 1 张非红中且牌型=effectiveType）；
 *   effectiveType=31 ⇒ wildcardCount 缺省或 0，kind∈{peng,gang,angang}，tiles 为全红中
 *   （peng 3 / gang|angang 4）且不得携带 claimedTile；
 * - 非 hz 变体不得出现任一特殊字段（undefined 才算缺省）。
 */
export function assertMahjongMeldView(
  v: unknown,
  path: string,
  variant: MahjongVariant | undefined,
): asserts v is MahjongMeldView {
  if (!isObj(v)) throw new ProtocolError(`${path} must be a MahjongMeldView object`);
  const kind = v.kind;
  if (kind !== 'peng' && kind !== 'gang' && kind !== 'angang' && kind !== 'chi') {
    throw new ProtocolError(`${path}.kind must be peng|gang|angang|chi`);
  }
  const tileMode = tileModeOfVariant(variant);
  if (!Array.isArray(v.tiles) || v.tiles.length === 0) {
    throw new ProtocolError(`${path}.tiles must be a non-empty Tile array`);
  }
  v.tiles.forEach((tile, i) => assertTile(tile, `${path}.tiles[${i}]`, tileMode));
  if (v.claimedTile !== undefined) {
    assertTile(v.claimedTile, `${path}.claimedTile`, tileMode);
  }
  if (v.fromSeat !== undefined) assertNum(v.fromSeat, `${path}.fromSeat`);
  if (variant === 'ermj') {
    const tiles = v.tiles as Tile[];
    const expectedLen = kind === 'peng' || kind === 'chi' ? 3 : 4;
    if (tiles.length !== expectedLen) {
      throw new ProtocolError(`${path}.tiles must have length ${expectedLen} for ${String(kind)}`);
    }
    if (kind === 'chi') {
      const ranks = tiles.map((t) => t.r).sort((a, b) => a - b);
      if (
        !tiles.every((t) => t.s === 0) ||
        new Set(ranks).size !== 3 ||
        ranks[1] !== (ranks[0] as number) + 1 ||
        ranks[2] !== (ranks[1] as number) + 1
      ) {
        throw new ProtocolError(`${path}.tiles must be a 3-rank consecutive wan sequence for chi`);
      }
    } else if (!tiles.every((t) => t.s === tiles[0]!.s && t.r === tiles[0]!.r)) {
      throw new ProtocolError(`${path}.tiles must be identical for ${String(kind)}`);
    }
    if (v.fromSeat !== undefined) assertInt(v.fromSeat, `${path}.fromSeat`, 0, 1);
    if (
      v.claimedTile !== undefined &&
      !tiles.some(
        (t) => t.s === (v.claimedTile as Tile).s && t.r === (v.claimedTile as Tile).r,
      )
    ) {
      throw new ProtocolError(`${path}.claimedTile must be part of tiles`);
    }
  }
  if (!isHongzhongVariant(variant ?? 'xzdd')) {
    if (v.effectiveType !== undefined || v.wildcardCount !== undefined) {
      throw new ProtocolError(
        `${path}.effectiveType/wildcardCount are only allowed for hongzhong variants`,
      );
    }
    return;
  }
  if (v.effectiveType !== undefined) {
    assertInt(v.effectiveType, `${path}.effectiveType`, 0, 31);
  }
  if (v.wildcardCount !== undefined) {
    assertInt(v.wildcardCount, `${path}.wildcardCount`, 0, 3);
  }
  const et = v.effectiveType as number | undefined;
  const wc = v.wildcardCount as number | undefined;
  if (wc !== undefined && wc > 0) {
    if (et === undefined || et < 0 || et > 26) {
      throw new ProtocolError(`${path}: wildcardCount>0 requires effectiveType in 0..26`);
    }
    if (kind !== 'peng' && kind !== 'gang') {
      throw new ProtocolError(`${path}: wildcardCount>0 is only allowed for peng|gang melds`);
    }
    const tiles = v.tiles as Tile[];
    const redCount = tiles.filter((tile) => isRedDragon(tile)).length;
    const expectedLen = kind === 'peng' ? 3 : 4;
    if (
      tiles.length !== expectedLen ||
      redCount !== wc ||
      wc >= tiles.length ||
      !tiles.every((tile) => isRedDragon(tile) || tileType(tile) === et)
    ) {
      throw new ProtocolError(`${path}: wildcard meld tiles shape is invalid`);
    }
  }
  if (et === 31 && wc !== undefined && wc !== 0) {
    throw new ProtocolError(`${path}: effectiveType=31 requires wildcardCount omitted or 0`);
  }
  if (et === 31) {
    if (kind !== 'peng' && kind !== 'gang' && kind !== 'angang') {
      throw new ProtocolError(
        `${path}: effectiveType=31 is only allowed for peng|gang|angang melds`,
      );
    }
    const tiles = v.tiles as Tile[];
    const expectedLen = kind === 'peng' ? 3 : 4;
    if (tiles.length !== expectedLen || !tiles.every((tile) => isRedDragon(tile))) {
      throw new ProtocolError(
        `${path}: effectiveType=31 meld tiles must be ${expectedLen} red dragons`,
      );
    }
    if (v.claimedTile !== undefined) {
      throw new ProtocolError(`${path}: effectiveType=31 meld must not include claimedTile`);
    }
  }
}

function assertClientMahjongAction(v: unknown, path: string): asserts v is MahjongAction {
  if (!isObj(v)) throw new ProtocolError(`${path} must be a MahjongAction object`);
  assertStr(v.type, `${path}.type`);
  switch (v.type) {
    case 'exchange': {
      // S6：协议层只校验形状（3 张四川数牌或红中），不校验同花色/配置/手牌归属；
      // 这些由引擎 validateExchangePick(hand, tiles, rules) 权威校验。
      assertTileArray(v.tiles, `${path}.tiles`, 'sichuan+redDragon');
      if (v.tiles.length !== 3) throw new ProtocolError(`${path}.tiles must have exactly 3 tiles`);
      break;
    }
    case 'lack':
      if (v.suit !== 0 && v.suit !== 1 && v.suit !== 2) {
        throw new ProtocolError(`${path}.suit must be 0|1|2`);
      }
      break;
    case 'discard':
    case 'concealedGang':
    case 'addedGang':
      // tdh flowers 模式鬼牌（s=5）允许进入动作载荷，由引擎按规则裁决。
      assertTile(v.tile, `${path}.tile`, 'tdh38');
      break;
    case 'declareTing':
      assertTile(v.tile, `${path}.tile`, true);
      break;
    case 'selfDrawHu':
      break;
    case 'claim':
      if (v.claim !== 'hu' && v.claim !== 'gang' && v.claim !== 'peng' && v.claim !== 'chi' && v.claim !== 'pass') {
        throw new ProtocolError(`${path}.claim must be hu|gang|peng|chi|pass`);
      }
      if (v.claim === 'chi') {
        assertTileArray(v.tiles, `${path}.tiles`, true);
        if ((v.tiles as Tile[]).length !== 2) {
          throw new ProtocolError(`${path}.tiles must have exactly 2 tiles for chi`);
        }
        const [a, b] = v.tiles as Tile[];
        if (a!.s > 2 || b!.s > 2 || a!.s !== b!.s) {
          throw new ProtocolError(`${path}.tiles must be two suited tiles of the same suit for chi`);
        }
      } else if (v.tiles !== undefined) {
        throw new ProtocolError(`${path}.tiles is only allowed for claim chi`);
      }
      break;
    default:
      throw new ProtocolError(`${path}.type is unknown: ${JSON.stringify(v.type)}`);
  }
}

function hzExchangeableFlag(rules: unknown): boolean {
  if (!isObj(rules)) return false;
  if (rules.preset !== 'chengdu_hz') return false;
  const hz = rules.hz;
  if (!isObj(hz)) return false;
  const hongzhong = hz.hongzhong;
  if (!isObj(hongzhong)) return false;
  return hongzhong.exchangeable === true;
}

function assertMahjongPlayerView(v: unknown, path: string): asserts v is MahjongPlayerView {
  if (!isObj(v)) throw new ProtocolError(`${path} must be a MahjongPlayerView object`);
  if (v.gameType !== 'mahjong') throw new ProtocolError(`${path}.gameType must be 'mahjong'`);
  if (v.playerCount !== 2 && v.playerCount !== 4) {
    throw new ProtocolError(`${path}.playerCount must be 2 | 4`);
  }
  assertOptionalMahjongVariant(v.variant, `${path}.variant`);
  const viewVariant = isMahjongVariant(v.variant) ? v.variant : undefined;
  const pc = v.playerCount as number;
  if (pc !== mahjongPlayerCountOfVariant(viewVariant, pc as 2 | 4)) {
    throw new ProtocolError(
      `${path}.playerCount (${pc}) 不适用于变体 ${String(v.variant ?? 'xzdd')}`,
    );
  }
  const viewRules = isObj(v.mahjongRules) ? v.mahjongRules : null;
  const tdhGhost = viewRules && isObj(viewRules.tdh) ? viewRules.tdh.ghost : undefined;
  const allowFlowers =
    viewVariant === 'tdh' &&
    ((isObj(tdhGhost) && tdhGhost.mode === 'flowers') ||
      (Array.isArray(v.ghostTypes) && v.ghostTypes.some((x) => typeof x === 'number' && x >= 34)));
  const tileMode = tileModeOfVariant(v.variant, allowFlowers);
  assertStr(v.roomCode, `${path}.roomCode`);
  assertNum(v.version, `${path}.version`);
  assertInt(v.seat, `${path}.seat`, 0, pc - 1);
  assertNum(v.baseScore, `${path}.baseScore`);
  const phases = ['exchange', 'lack', 'play', 'claim', 'rob', 'draw', 'ended'];
  if (!phases.includes(v.state as string)) throw new ProtocolError(`${path}.state is invalid`);
  assertTileArray(v.hand, `${path}.hand`, tileMode);
  // 血流：刚摸到的牌（仅本人；投影由 game-service 负责，这里只校验形状）。
  if (v.lastDrawTile !== undefined) assertTile(v.lastDrawTile, `${path}.lastDrawTile`, tileMode);
  // v21 换三张结果：仅 lack 阶段、仅本人 myPick；方向三值枚举（拒绝 random）。
  // S6：hz 且 hz.hongzhong.exchangeable=true 允许红中参与校验；其余沿用同花四川数牌限制。
  if (v.exchangeResult !== undefined) {
    if (v.state !== 'lack') {
      throw new ProtocolError(`${path}.exchangeResult is only allowed in lack state`);
    }
    const er = v.exchangeResult;
    if (!isObj(er)) throw new ProtocolError(`${path}.exchangeResult must be an object`);
    if (
      er.direction !== 'clockwise' &&
      er.direction !== 'counterclockwise' &&
      er.direction !== 'opposite'
    ) {
      throw new ProtocolError(
        `${path}.exchangeResult.direction must be one of clockwise | counterclockwise | opposite, got ${JSON.stringify(er.direction)}`,
      );
    }
    if (!Array.isArray(er.myPick) || er.myPick.length !== 3) {
      throw new ProtocolError(`${path}.exchangeResult.myPick must have length 3`);
    }
    const allowExchangeRedDragon =
      isHongzhongVariant(viewVariant ?? 'xzdd') && hzExchangeableFlag(v.mahjongRules);
    if (!isValidMahjongExchangePick(er.myPick, allowExchangeRedDragon)) {
      throw new ProtocolError(
        allowExchangeRedDragon
          ? `${path}.exchangeResult.myPick must be 3 tiles of the same suit or red dragons`
          : `${path}.exchangeResult.myPick must be 3 Sichuan tiles of the same suit`,
      );
    }
  }
  if (!Array.isArray(v.cardCounts) || v.cardCounts.length !== pc) {
    throw new ProtocolError(`${path}.cardCounts must have length ${pc}`);
  }
  v.cardCounts.forEach((n, i) => assertNum(n, `${path}.cardCounts[${i}]`));
  // 不变式：自己的手牌张数必须与公开的计数一致（与 ddz/pdk 对齐，提前拦截远端数据漂移）。
  if (v.hand.length !== (v.cardCounts as number[])[v.seat as number]) {
    throw new ProtocolError(
      `${path}: hand.length (${v.hand.length}) must equal cardCounts[seat] (${String((v.cardCounts as number[])[v.seat as number])})`,
    );
  }
  if (!Array.isArray(v.trustees) || v.trustees.length !== pc) {
    throw new ProtocolError(`${path}.trustees must have length ${pc}`);
  }
  v.trustees.forEach((b, i) => {
    if (typeof b !== 'boolean') throw new ProtocolError(`${path}.trustees[${i}] must be a boolean`);
  });
  assertInt(v.dealerSeat, `${path}.dealerSeat`, 0, pc - 1);
  assertNum(v.wallCount, `${path}.wallCount`);
  if (!Array.isArray(v.lackSuits) || v.lackSuits.length !== pc) {
    throw new ProtocolError(`${path}.lackSuits must have length ${pc}`);
  }
  for (let i = 0; i < pc; i += 1) {
    const suit = v.lackSuits[i];
    if (suit !== null && suit !== 0 && suit !== 1 && suit !== 2) {
      throw new ProtocolError(`${path}.lackSuits[${i}] must be null|0|1|2`);
    }
  }
  if (v.mustDiscardSuit !== undefined) {
    const m = v.mustDiscardSuit;
    if (m !== null && m !== 0 && m !== 1 && m !== 2) {
      throw new ProtocolError(`${path}.mustDiscardSuit must be null|0|1|2`);
    }
    if (m !== null) {
      if ((v.lackSuits as Array<number | null>)[v.seat as number] !== m) {
        throw new ProtocolError(`${path}.mustDiscardSuit must equal lackSuits[seat]`);
      }
      if (!(v.hand as Tile[]).some((t) => t.s === m)) {
        throw new ProtocolError(`${path}.mustDiscardSuit must be present in hand`);
      }
    }
  }
  if (!Array.isArray(v.melds) || v.melds.length !== pc) {
    throw new ProtocolError(`${path}.melds must have length ${pc}`);
  }
  {
    v.melds.forEach((list, seat) => {
      if (!Array.isArray(list)) {
        throw new ProtocolError(`${path}.melds[${seat}] must be an array`);
      }
      list.forEach((meld, i) => {
        assertMahjongMeldView(meld, `${path}.melds[${seat}][${i}]`, viewVariant);
      });
    });
  }
  if (!Array.isArray(v.discards) || v.discards.length !== pc) {
    throw new ProtocolError(`${path}.discards must have length ${pc}`);
  }
  v.discards.forEach((d, i) => assertTileArray(d, `${path}.discards[${i}]`, tileMode));
  if (!Array.isArray(v.isOut) || v.isOut.length !== pc) {
    throw new ProtocolError(`${path}.isOut must have length ${pc}`);
  }
  if (!Array.isArray(v.huInfos)) throw new ProtocolError(`${path}.huInfos must be an array`);
  v.huInfos.forEach((h, i) => {
    if (!isObj(h)) throw new ProtocolError(`${path}.huInfos[${i}] must be an object`);
    if (h.seat !== undefined) assertInt(h.seat, `${path}.huInfos[${i}].seat`, 0, pc - 1);
    if (h.tile !== undefined) assertTile(h.tile, `${path}.huInfos[${i}].tile`, tileMode);
  });
  assertSeatListUnique(v.activeSeats, `${path}.activeSeats`, pc);
  if (v.tingSeats !== undefined) assertSeatListUnique(v.tingSeats, `${path}.tingSeats`, pc);
  if (v.pendingScoreChanges !== undefined) {
    if (!Array.isArray(v.pendingScoreChanges)) {
      throw new ProtocolError(`${path}.pendingScoreChanges must be an array`);
    }
    v.pendingScoreChanges.forEach((c, i) => {
      if (!isObj(c)) throw new ProtocolError(`${path}.pendingScoreChanges[${i}] must be an object`);
      assertInt(c.seat, `${path}.pendingScoreChanges[${i}].seat`, 0, pc - 1);
      assertNum(c.delta, `${path}.pendingScoreChanges[${i}].delta`);
    });
  }
  if (!Array.isArray(v.claimsForMe)) throw new ProtocolError(`${path}.claimsForMe must be an array`);
  v.claimsForMe.forEach((opt, i) => {
    if (!isObj(opt)) throw new ProtocolError(`${path}.claimsForMe[${i}] must be an object`);
    if (opt.tile !== undefined) assertTile(opt.tile, `${path}.claimsForMe[${i}].tile`, tileMode);
    if (opt.tiles !== undefined) assertTileArray(opt.tiles, `${path}.claimsForMe[${i}].tiles`, tileMode);
  });
  if (!isObj(v.mahjongRules)) throw new ProtocolError(`${path}.mahjongRules must be an object`);
  if (!Array.isArray(v.revealedHands)) throw new ProtocolError(`${path}.revealedHands must be an array`);
  v.revealedHands.forEach((h, i) => {
    if (!isObj(h)) throw new ProtocolError(`${path}.revealedHands[${i}] must be an object`);
    assertInt(h.seat, `${path}.revealedHands[${i}].seat`, 0, pc - 1);
    assertTileArray(h.tiles, `${path}.revealedHands[${i}].tiles`, tileMode);
    assertTile(h.huTile, `${path}.revealedHands[${i}].huTile`, tileMode);
  });
  if (v.windowId !== undefined) assertStr(v.windowId, `${path}.windowId`);
  if (v.declaredTing !== undefined) {
    if (!Array.isArray(v.declaredTing) || v.declaredTing.length !== pc) {
      throw new ProtocolError(`${path}.declaredTing must have length ${pc}`);
    }
    v.declaredTing.forEach((b, i) => {
      if (typeof b !== 'boolean') throw new ProtocolError(`${path}.declaredTing[${i}] must be a boolean`);
    });
  }
  if (v.declareTingTiles !== undefined) {
    assertTileArray(v.declareTingTiles, `${path}.declareTingTiles`, tileMode);
  }
  if (v.ghostTypes !== undefined) {
    if (!Array.isArray(v.ghostTypes)) throw new ProtocolError(`${path}.ghostTypes must be an array`);
    v.ghostTypes.forEach((t, i) => assertInt(t, `${path}.ghostTypes[${i}]`, 0, 37));
  }
  if (v.ghostIndicator !== undefined) {
    assertTile(v.ghostIndicator, `${path}.ghostIndicator`, 'all');
  }
  if (v.maResult !== undefined) {
    if (v.state !== 'ended') throw new ProtocolError(`${path}.maResult is only allowed in ended state`);
    assertMahjongMaResult(v.maResult, `${path}.maResult`, pc, tileMode);
  }
}

function assertMahjongMaResult(
  v: unknown,
  path: string,
  playerCount: number,
  tileMode: TileMode,
): void {
  if (!isObj(v)) throw new ProtocolError(`${path} must be an object`);
  assertTileArray(v.tiles, `${path}.tiles`, tileMode);
  if (!Array.isArray(v.hitsBySeat)) throw new ProtocolError(`${path}.hitsBySeat must be an array`);
  for (const [i, h] of v.hitsBySeat.entries()) {
    if (!isObj(h)) throw new ProtocolError(`${path}.hitsBySeat[${i}] must be an object`);
    assertInt(h.seat, `${path}.hitsBySeat[${i}].seat`, 0, playerCount - 1);
    assertInt(h.hitCount, `${path}.hitsBySeat[${i}].hitCount`, 0, 16);
  }
}

function assertMahjongSettlement(v: unknown, path: string): asserts v is MahjongSettlementResult {
  if (!isObj(v)) throw new ProtocolError(`${path} must be a MahjongSettlementResult object`);
  if (v.gameType !== 'mahjong') throw new ProtocolError(`${path}.gameType must be 'mahjong'`);
  if (v.playerCount !== 2 && v.playerCount !== 4) {
    throw new ProtocolError(`${path}.playerCount must be 2 | 4`);
  }
  assertOptionalMahjongVariant(v.variant, `${path}.variant`);
  const settlementVariant = isMahjongVariant(v.variant) ? v.variant : undefined;
  const pc = v.playerCount as number;
  if (pc !== mahjongPlayerCountOfVariant(settlementVariant, pc as 2 | 4)) {
    throw new ProtocolError(
      `${path}.playerCount (${pc}) 不适用于变体 ${String(v.variant ?? 'xzdd')}`,
    );
  }
  const allowSettlementFlowers =
    settlementVariant === 'tdh' &&
    ((Array.isArray(v.ghostTypes) && v.ghostTypes.some((x) => typeof x === 'number' && x >= 34)) ||
      (Array.isArray(v.revealedHands) &&
        v.revealedHands.some(
          (h) =>
            isObj(h) &&
            Array.isArray(h.tiles) &&
            h.tiles.some((t) => isTile(t) && t.s === 5),
        )));
  const tileMode = tileModeOfVariant(v.variant, allowSettlementFlowers);
  assertStr(v.roomCode, `${path}.roomCode`);
  assertNum(v.baseScore, `${path}.baseScore`);
  if (!Array.isArray(v.winnerSeats)) throw new ProtocolError(`${path}.winnerSeats must be an array`);
  assertSeatListUnique(v.winnerSeats, `${path}.winnerSeats`, pc);
  if (!Array.isArray(v.scoreChanges) || v.scoreChanges.length !== pc) {
    throw new ProtocolError(`${path}.scoreChanges must have length ${pc}`);
  }
  let sum = 0;
  const scoreSeats = new Set<number>();
  v.scoreChanges.forEach((c, i) => {
    if (!isObj(c)) throw new ProtocolError(`${path}.scoreChanges[${i}] must be an object`);
    assertInt(c.seat, `${path}.scoreChanges[${i}].seat`, 0, pc - 1);
    if (scoreSeats.has(c.seat as number)) {
      throw new ProtocolError(`${path}.scoreChanges must not duplicate seat ${String(c.seat)}`);
    }
    scoreSeats.add(c.seat as number);
    assertNum(c.delta, `${path}.scoreChanges[${i}].delta`);
    sum += c.delta as number;
  });
  if (sum !== 0) throw new ProtocolError(`${path}: scoreChanges must be zero-sum, got ${sum}`);
  if (!Array.isArray(v.fanDetails)) throw new ProtocolError(`${path}.fanDetails must be an array`);
  v.fanDetails.forEach((fd, i) => {
    if (!isObj(fd)) throw new ProtocolError(`${path}.fanDetails[${i}] must be an object`);
    assertInt(fd.seat, `${path}.fanDetails[${i}].seat`, 0, pc - 1);
    assertNum(fd.fan, `${path}.fanDetails[${i}].fan`);
    assertNum(fd.multiplier, `${path}.fanDetails[${i}].multiplier`);
  });
  if (!Array.isArray(v.events)) throw new ProtocolError(`${path}.events must be an array`);
  v.events.forEach((ev, i) => {
    const ep = `${path}.events[${i}]`;
    if (!isObj(ev)) throw new ProtocolError(`${ep} must be an object`);
    const kind = ev.kind;
    if (
      kind !== 'gang' &&
      kind !== 'hu' &&
      kind !== 'ma' &&
      kind !== 'transfer' &&
      kind !== 'refund' &&
      kind !== 'chajiao' &&
      kind !== 'huazhu'
    ) {
      throw new ProtocolError(`${ep}.kind is invalid`);
    }
    assertInt(ev.seq, `${ep}.seq`, 1, Number.MAX_SAFE_INTEGER);
    if (kind === 'ma') {
      assertInt(ev.seat, `${ep}.seat`, 0, pc - 1);
      assertInt(ev.hitCount, `${ep}.hitCount`, 0, 16);
      assertTileArray(ev.tiles, `${ep}.tiles`, tileMode);
      if (!Array.isArray(ev.payers)) throw new ProtocolError(`${ep}.payers must be an array`);
      ev.payers.forEach((x, j) => {
        if (!isObj(x)) throw new ProtocolError(`${ep}.payers[${j}] must be an object`);
        assertInt(x.seat, `${ep}.payers[${j}].seat`, 0, pc - 1);
        assertNum(x.amount, `${ep}.payers[${j}].amount`);
      });
    } else if (kind === 'gang' || kind === 'hu' || kind === 'huazhu') {
      assertInt(ev.seat, `${ep}.seat`, 0, pc - 1);
      if (kind === 'hu') {
        if (ev.fromSeat !== null && ev.fromSeat !== undefined) {
          assertInt(ev.fromSeat, `${ep}.fromSeat`, 0, pc - 1);
        }
        assertNum(ev.fan, `${ep}.fan`);
        assertNum(ev.multiplier, `${ep}.multiplier`);
      }
      const listKey = kind === 'huazhu' ? 'payees' : 'payers';
      const list = ev[listKey];
      if (!Array.isArray(list)) throw new ProtocolError(`${ep}.${listKey} must be an array`);
      list.forEach((x, j) => {
        if (!isObj(x)) throw new ProtocolError(`${ep}.${listKey}[${j}] must be an object`);
        assertInt(x.seat, `${ep}.${listKey}[${j}].seat`, 0, pc - 1);
        assertNum(x.amount, `${ep}.${listKey}[${j}].amount`);
      });
    } else if (kind === 'refund') {
      assertInt(ev.ref, `${ep}.ref`, 1, Number.MAX_SAFE_INTEGER);
      assertInt(ev.fromSeat, `${ep}.fromSeat`, 0, pc - 1);
      if (!Array.isArray(ev.toSeats)) throw new ProtocolError(`${ep}.toSeats must be an array`);
      ev.toSeats.forEach((x, j) => {
        if (!isObj(x)) throw new ProtocolError(`${ep}.toSeats[${j}] must be an object`);
        assertInt(x.seat, `${ep}.toSeats[${j}].seat`, 0, pc - 1);
        assertNum(x.amount, `${ep}.toSeats[${j}].amount`);
      });
    } else if (kind === 'transfer') {
      assertInt(ev.ref, `${ep}.ref`, 1, Number.MAX_SAFE_INTEGER);
      assertInt(ev.fromSeat, `${ep}.fromSeat`, 0, pc - 1);
      assertInt(ev.toSeat, `${ep}.toSeat`, 0, pc - 1);
      assertNum(ev.amount, `${ep}.amount`);
    } else if (kind === 'chajiao') {
      assertInt(ev.fromSeat, `${ep}.fromSeat`, 0, pc - 1);
      assertInt(ev.toSeat, `${ep}.toSeat`, 0, pc - 1);
      assertNum(ev.amount, `${ep}.amount`);
    }
  });
  if (!Array.isArray(v.burn)) throw new ProtocolError(`${path}.burn must be an array`);
  assertNum(v.rakeTotal, `${path}.rakeTotal`);
  if (!Array.isArray(v.chajiao)) throw new ProtocolError(`${path}.chajiao must be an array`);
  if (typeof v.liuju !== 'boolean') throw new ProtocolError(`${path}.liuju must be boolean`);
  if (!Array.isArray(v.huazhuSeats)) throw new ProtocolError(`${path}.huazhuSeats must be an array`);
  assertSeatListUnique(v.huazhuSeats, `${path}.huazhuSeats`, pc);
  if (
    v.endReason !== 'threeWinners' &&
    v.endReason !== 'wallEmpty' &&
    v.endReason !== 'wallEmptyWithHu' &&
    v.endReason !== 'win'
  ) {
    throw new ProtocolError(`${path}.endReason is invalid`);
  }
  if (
    settlementVariant === 'ermj' &&
    v.endReason !== 'win' &&
    v.endReason !== 'wallEmpty'
  ) {
    throw new ProtocolError(`${path}.endReason must be win | wallEmpty for variant ermj`);
  }
  if (!Array.isArray(v.writtenOff)) throw new ProtocolError(`${path}.writtenOff must be an array`);
  if (v.revealedHands !== undefined) {
    if (!Array.isArray(v.revealedHands)) throw new ProtocolError(`${path}.revealedHands must be an array`);
    v.revealedHands.forEach((h, i) => {
      if (!isObj(h)) throw new ProtocolError(`${path}.revealedHands[${i}] must be an object`);
      assertNum(h.seat, `${path}.revealedHands[${i}].seat`);
      assertTileArray(h.tiles, `${path}.revealedHands[${i}].tiles`, tileMode);
      assertTile(h.huTile, `${path}.revealedHands[${i}].huTile`, tileMode);
    });
  }
  if (v.meldsBySeat !== undefined) {
    if (!Array.isArray(v.meldsBySeat)) throw new ProtocolError(`${path}.meldsBySeat must be an array`);
    const settlementVariant = isMahjongVariant(v.variant) ? v.variant : undefined;
    v.meldsBySeat.forEach((m, i) => {
      if (!isObj(m)) throw new ProtocolError(`${path}.meldsBySeat[${i}] must be an object`);
      assertInt(m.seat, `${path}.meldsBySeat[${i}].seat`, 0, pc - 1);
      if (!Array.isArray(m.melds)) throw new ProtocolError(`${path}.meldsBySeat[${i}].melds must be an array`);
      m.melds.forEach((meld, j) => {
        assertMahjongMeldView(meld, `${path}.meldsBySeat[${i}].melds[${j}]`, settlementVariant);
      });
    });
  }
  if (v.lackSuits !== undefined) {
    if (!Array.isArray(v.lackSuits) || v.lackSuits.length !== pc) {
      throw new ProtocolError(`${path}.lackSuits must have length ${pc}`);
    }
  }
  if (v.rulesPreset !== undefined) assertStr(v.rulesPreset, `${path}.rulesPreset`);
  if (v.ghostTypes !== undefined) {
    if (!Array.isArray(v.ghostTypes)) throw new ProtocolError(`${path}.ghostTypes must be an array`);
    v.ghostTypes.forEach((t, i) => assertInt(t, `${path}.ghostTypes[${i}]`, 0, 37));
  }
  if (v.ghostIndicator !== undefined) assertTile(v.ghostIndicator, `${path}.ghostIndicator`, 'all');
  if (v.maResult !== undefined) {
    assertMahjongMaResult(v.maResult, `${path}.maResult`, pc, tileMode);
  }
}

function assertGameView(v: unknown, path: string): asserts v is GameView {
  if (isObj(v) && v.gameType === 'paodekuai') {
    assertPdkPlayerView(v, path);
    return;
  }
  if (isObj(v) && v.gameType === 'mahjong') {
    assertMahjongPlayerView(v, path);
    return;
  }
  if (isObj(v) && v.gameType === 'doudizhu' && v.playerCount === 2) {
    assertDdz2PlayerView(v, path);
    return;
  }
  assertPlayerView(v, path);
}

function assertDdzSettlement(v: unknown, path: string): asserts v is DdzSettlementResult {
  if (!isObj(v)) throw new ProtocolError(`${path} must be a SettlementResult object`);
  assertStr(v.roomCode, `${path}.roomCode`);
  assertNum(v.baseScore, `${path}.baseScore`);
  if (v.winner !== 'landlord' && v.winner !== 'farmer') {
    throw new ProtocolError(`${path}.winner must be 'landlord' | 'farmer'`);
  }
  if (v.playerCount !== undefined && v.playerCount !== 2) {
    throw new ProtocolError(`${path}.playerCount must be 2 when present`);
  }
  const isTwo = v.playerCount === 2;
  const maxSeat = isTwo ? 1 : 2;
  assertInt(v.landlordSeat, `${path}.landlordSeat`, 0, maxSeat);
  if (!Array.isArray(v.farmerSeats) || v.farmerSeats.length === 0) {
    throw new ProtocolError(`${path}.farmerSeats must be a non-empty array`);
  }
  const expectedFarmerCount = isTwo ? 1 : 2;
  if (v.farmerSeats.length !== expectedFarmerCount) {
    throw new ProtocolError(
      `${path}.farmerSeats must have length ${expectedFarmerCount} (${isTwo ? '2-player' : '3-player'})`,
    );
  }
  const seenFarmer = new Set<number>();
  v.farmerSeats.forEach((s, i) => {
    assertInt(s, `${path}.farmerSeats[${i}]`, 0, maxSeat);
    if (s === v.landlordSeat) {
      throw new ProtocolError(`${path}.farmerSeats[${i}] must not equal landlordSeat`);
    }
    if (seenFarmer.has(s as number)) {
      throw new ProtocolError(`${path}.farmerSeats must not contain duplicates`);
    }
    seenFarmer.add(s as number);
  });
  for (let s = 0; s <= maxSeat; s += 1) {
    if (s !== v.landlordSeat && !seenFarmer.has(s)) {
      throw new ProtocolError(`${path}.farmerSeats must cover every non-landlord seat`);
    }
  }
  assertNum(v.multiplier, `${path}.multiplier`);
  if (v.spring !== 'none' && v.spring !== 'spring' && v.spring !== 'anti-spring') {
    throw new ProtocolError(`${path}.spring must be 'none' | 'spring' | 'anti-spring'`);
  }
  assertNum(v.landlordScoreChange, `${path}.landlordScoreChange`);
  assertNum(v.farmerScoreChange, `${path}.farmerScoreChange`);
  if (isTwo && v.landlordScoreChange !== -v.farmerScoreChange) {
    throw new ProtocolError(`${path}: 1v1 landlord/farmer score changes must be opposite`);
  }
  // 不变式：分数必须守恒（玩法 §8.4）
  const sum = (v.landlordScoreChange as number) + (v.farmerScoreChange as number) * (v.farmerSeats as number[]).length;
  if (sum !== 0) throw new ProtocolError(`${path}: score must be conserved, got sum=${sum}`);
}

function assertPdkSettlement(v: unknown, path: string): asserts v is PdkSettlementResult {
  if (!isObj(v)) throw new ProtocolError(`${path} must be a PdkSettlementResult object`);
  if (v.gameType !== 'paodekuai') {
    throw new ProtocolError(`${path}.gameType must be 'paodekuai'`);
  }
  assertOptionalPlayerCount(v.playerCount, `${path}.playerCount`);
  if (v.playerCount === undefined) {
    throw new ProtocolError(`${path}.playerCount is required for paodekuai`);
  }
  const playerCount = v.playerCount as number;
  assertStr(v.roomCode, `${path}.roomCode`);
  assertNum(v.baseScore, `${path}.baseScore`);
  if (!Array.isArray(v.winnerSeats) || v.winnerSeats.length === 0) {
    throw new ProtocolError(`${path}.winnerSeats must be a non-empty array`);
  }
  v.winnerSeats.forEach((s, i) => assertInt(s, `${path}.winnerSeats[${i}]`, 0, playerCount - 1));

  if (!Array.isArray(v.scoreChanges) || v.scoreChanges.length !== playerCount) {
    throw new ProtocolError(`${path}.scoreChanges must have length === playerCount (${playerCount})`);
  }
  let sum = 0;
  v.scoreChanges.forEach((c, i) => {
    const p = `${path}.scoreChanges[${i}]`;
    if (!isObj(c)) throw new ProtocolError(`${p} must be an object`);
    assertInt(c.seat, `${p}.seat`, 0, playerCount - 1);
    assertNum(c.delta, `${p}.delta`);
    if (i > 0 && (c.seat as number) <= (v.scoreChanges as { seat: number }[])[i - 1]!.seat) {
      throw new ProtocolError(`${path}.scoreChanges must be sorted by seat ascending`);
    }
    sum += c.delta as number;
  });
  if (sum !== 0) throw new ProtocolError(`${path}: score must be conserved, got sum=${sum}`);

  if (!Array.isArray(v.remaining) || v.remaining.length !== playerCount) {
    throw new ProtocolError(`${path}.remaining must have length === playerCount (${playerCount})`);
  }
  v.remaining.forEach((n, i) => assertInt(n, `${path}.remaining[${i}]`, 0, 999));
  assertNum(v.multiplier, `${path}.multiplier`);
  assertInt(v.bombCount, `${path}.bombCount`, 0, 999);
  if (typeof v.guan !== 'boolean') throw new ProtocolError(`${path}.guan must be a boolean`);
  if (typeof v.spring !== 'boolean') throw new ProtocolError(`${path}.spring must be a boolean`);
  if (!Array.isArray(v.baobenSeats)) {
    throw new ProtocolError(`${path}.baobenSeats must be an array`);
  }
  v.baobenSeats.forEach((s, i) => assertInt(s, `${path}.baobenSeats[${i}]`, 0, playerCount - 1));
}

function assertSettlement(v: unknown, path: string): asserts v is SettlementResult {
  if (isObj(v) && v.gameType === 'paodekuai') {
    assertPdkSettlement(v, path);
    return;
  }
  if (isObj(v) && v.gameType === 'mahjong') {
    assertMahjongSettlement(v, path);
    return;
  }
  assertDdzSettlement(v, path);
}

function assertRoomPlayer(v: unknown, path: string): asserts v is RoomPlayer {
  if (!isObj(v)) throw new ProtocolError(`${path} must be a RoomPlayer object`);
  assertStr(v.id, `${path}.id`);
  assertNum(v.seat, `${path}.seat`);
  if (v.nickname !== undefined) assertStr(v.nickname, `${path}.nickname`);
  if (v.avatar !== undefined && !isAvatarPresetId(v.avatar)) {
    throw new ProtocolError(`${path}.avatar is not a preset avatar id`);
  }
}

/** 服务端**发送前**调用。违反契约即抛错，让 bug 在服务端就暴露。 */
export function validateOutbound(msg: unknown): ServerMessage {
  assertNoLeak(msg);
  if (!isObj(msg)) throw new ProtocolError('message must be an object');
  const { type } = msg;
  assertStr(type, '$.type');
  if (!SERVER_MESSAGE_TYPES.includes(type as ServerMessageType)) {
    throw new ProtocolError(`unknown S→C message type: "${type}" (see docs/design.md §6.3)`);
  }
  assertNum(msg.version, '$.version');
  const p = msg.payload;
  switch (type as ServerMessageType) {
    case 'game.deal':
    case 'game.state_update':
      assertGameView(p, '$.payload');
      // 快照类消息的版本**只有一个来源**：外层信封的 version。
      // 载荷里的 version 必须与它相等，否则客户端会在两个值之间摇摆。
      if ((p as GameView).version !== msg.version) {
        throw new ProtocolError(
          `$.payload.version (${String((p as GameView).version)}) must equal the envelope version (${String(msg.version)})`,
        );
      }
      break;
    case 'game.settlement':
      assertSettlement(p, '$.payload');
      break;
    case 'game.balances': {
      // 多玩法：长度 = playerCount（缺失 = 斗地主/3）；座位升序、各座至多一条。
      if (!isObj(p)) throw new ProtocolError('$.payload must be an object');
      assertOptionalGameType(p.gameType, '$.payload.gameType');
      assertOptionalPlayerCount(p.playerCount, '$.payload.playerCount');
      const expected = (p.playerCount as number | undefined) ?? 3;
      if (!Array.isArray(p.balances)) throw new ProtocolError('$.payload.balances must be an array');
      if (p.balances.length !== expected) {
        throw new ProtocolError(
          `$.payload.balances must have exactly ${expected} items (playerCount), got ${p.balances.length}`,
        );
      }
      p.balances.forEach((b, i) => {
        const path = `$.payload.balances[${i}]`;
        if (!isObj(b)) throw new ProtocolError(`${path} must be an object`);
        assertInt(b.seat, `${path}.seat`, 0, expected - 1);
        assertNum(b.balance, `${path}.balance`);
        if (i > 0 && (b.seat as number) <= (p.balances as { seat: number }[])[i - 1]!.seat) {
          throw new ProtocolError(`$.payload.balances must be sorted by seat ascending (座位升序、各座至多一条)`);
        }
      });
      // D12b 截断明细（血流成河）：可选；旧服务端/旧 outbox 条目缺失 = 空。
      // seat 为非负整数（且落在本场座位内）、amount 为正整数、reason 两枚举之一。
      if (p.writtenOff !== undefined) {
        if (!Array.isArray(p.writtenOff)) {
          throw new ProtocolError('$.payload.writtenOff must be an array');
        }
        p.writtenOff.forEach((w, i) => {
          const path = `$.payload.writtenOff[${i}]`;
          if (!isObj(w)) throw new ProtocolError(`${path} must be an object`);
          assertInt(w.seat, `${path}.seat`, 0, expected - 1);
          if (
            typeof w.amount !== 'number' ||
            !Number.isInteger(w.amount) ||
            (w.amount as number) <= 0
          ) {
            throw new ProtocolError(
              `${path}.amount must be a positive integer, got ${JSON.stringify(w.amount)}`,
            );
          }
          if (w.reason !== 'insufficientBalance' && w.reason !== 'flowerPigBurn') {
            throw new ProtocolError(
              `${path}.reason must be 'insufficientBalance' | 'flowerPigBurn', got ${JSON.stringify(w.reason)}`,
            );
          }
        });
      }
      break;
    }
    case 'room.matched': {
      if (!isObj(p)) throw new ProtocolError('$.payload must be an object');
      assertStr(p.roomCode, '$.payload.roomCode');
      assertNum(p.seat, '$.payload.seat');
      assertOptionalGameType(p.gameType, '$.payload.gameType');
      assertOptionalPlayerCount(p.playerCount, '$.payload.playerCount');
      assertVariantOnlyForMahjong(p, '$.payload');
      assertProfileIdOnlyForMahjong(p, '$.payload');
      assertMahjongVariantPlayerCountPair(p, '$.payload');
      break;
    }
    case 'room.state_update': {
      if (!isObj(p)) throw new ProtocolError('$.payload must be an object');
      assertStr(p.status, '$.payload.status');
      assertOptionalGameType(p.gameType, '$.payload.gameType');
      assertOptionalPlayerCount(p.playerCount, '$.payload.playerCount');
      /**
       * 血流成河 T29（防御纵深）：客户端会把该字段回写 `activeVariant` ⇒ 入站校验
       * 与 `room.matched` 同闸（非麻将带 variant / 非法枚举 ⇒ 10001）。
       */
      assertVariantOnlyForMahjong(p, '$.payload');
      assertProfileIdOnlyForMahjong(p, '$.payload');
      assertMahjongVariantPlayerCountPair(p, '$.payload');
      if (!Array.isArray(p.players)) throw new ProtocolError('$.payload.players must be an array');
      p.players.forEach((pl, i) => assertRoomPlayer(pl, `$.payload.players[${i}]`));
      break;
    }
    case 'match.wait_prompt': {
      if (!isObj(p)) throw new ProtocolError('$.payload must be an object');
      assertStr(p.message, '$.payload.message');
      break;
    }
    case 'game.card_counter': {
      if (!isObj(p)) throw new ProtocolError('$.payload must be an object');
      assertStr(p.roomCode, '$.payload.roomCode');
      if (typeof p.active !== 'boolean') {
        throw new ProtocolError('$.payload.active must be a boolean');
      }
      if (
        p.source !== undefined &&
        !['pass', 'credit', 'none', 'unknown'].includes(p.source as string)
      ) {
        throw new ProtocolError("$.payload.source must be 'pass' | 'credit' | 'none' | 'unknown'");
      }
      break;
    }
    case 'game.current_turn': {
      if (!isObj(p)) throw new ProtocolError('$.payload must be an object');
      assertNum(p.seat, '$.payload.seat');
      assertNum(p.timeoutMs, '$.payload.timeoutMs');
      break;
    }
    case 'game.finished': {
      if (!isObj(p)) throw new ProtocolError('$.payload must be an object');
      if (p.gameType === 'paodekuai') {
        if (!Array.isArray(p.winnerSeats) || p.winnerSeats.length === 0) {
          throw new ProtocolError('$.payload.winnerSeats must be a non-empty array');
        }
        p.winnerSeats.forEach((s, i) => assertInt(s, `$.payload.winnerSeats[${i}]`, 0, 3));
        break;
      }
      if (p.gameType === 'mahjong') {
        assertOptionalMahjongVariant(p.variant, '$.payload.variant');
        assertOptionalPlayerCount(p.playerCount, '$.payload.playerCount');
        const payloadVariant = isMahjongVariant(p.variant) ? p.variant : 'xzdd';
        if (p.playerCount === undefined) {
          if (payloadVariant === 'ermj') {
            throw new ProtocolError('$.payload.playerCount is required for variant ermj');
          }
        } else if (p.playerCount !== mahjongPlayerCountOfVariant(payloadVariant, p.playerCount as 2 | 4)) {
          throw new ProtocolError(
            `$.payload.playerCount (${String(p.playerCount)}) 不适用于变体 ${payloadVariant}`,
          );
        }
        const upper = (p.playerCount === undefined ? 4 : (p.playerCount as number)) - 1;
        // 血战可能无人胡（荒庄）⇒ winnerSeats 允许空数组。
        if (!Array.isArray(p.winnerSeats)) {
          throw new ProtocolError('$.payload.winnerSeats must be an array');
        }
        p.winnerSeats.forEach((s, i) => assertInt(s, `$.payload.winnerSeats[${i}]`, 0, upper));
        if (
          p.endReason !== 'threeWinners' &&
          p.endReason !== 'wallEmpty' &&
          p.endReason !== 'wallEmptyWithHu' &&
          p.endReason !== 'win'
        ) {
          throw new ProtocolError(
            "$.payload.endReason must be 'threeWinners' | 'wallEmpty' | 'wallEmptyWithHu' | 'win'",
          );
        }
        if (payloadVariant === 'ermj' && p.endReason !== 'win' && p.endReason !== 'wallEmpty') {
          throw new ProtocolError("$.payload.endReason must be 'win' | 'wallEmpty' for variant ermj");
        }
        if (!Array.isArray(p.huazhuSeats)) {
          throw new ProtocolError('$.payload.huazhuSeats must be an array');
        }
        p.huazhuSeats.forEach((s, i) => assertInt(s, `$.payload.huazhuSeats[${i}]`, 0, upper));
        break;
      }
      if (p.winner !== 'landlord' && p.winner !== 'farmer') {
        throw new ProtocolError("$.payload.winner must be 'landlord' | 'farmer'");
      }
      break;
    }
    case 'system.error':
    case 'system.warning': {
      if (!isObj(p)) throw new ProtocolError('$.payload must be an object');
      assertNum(p.code, '$.payload.code');
      assertStr(p.message, '$.payload.message');
      if (
        type === 'system.error' &&
        p.reason !== undefined &&
        p.reason !== 'revoked' &&
        p.reason !== 'banned' &&
        p.reason !== 'logout'
      ) {
        throw new ProtocolError("$.payload.reason must be 'revoked' | 'banned' | 'logout'");
      }
      break;
    }
    default: {
      // 穷尽性检查：新增 S→C 消息类型时这里会编译失败
      const never: never = type as never;
      throw new ProtocolError(`unhandled S→C message type: ${String(never)}`);
    }
  }
  return msg as ServerMessage;
}

/**
 * 客户端**处理前**调用。与服务端同一套检查——契约是双向的。
 *
 * ⚠️ **S→C 的线格式把事件名与消息体分开了**（B2 修复）：socket.io 的**事件名**承载 `type`，
 * 消息体只有 `{ version, payload }` —— 真实网关就是这么发的
 * （`api-gateway/src/gateway/proxy.gateway.ts`：`client.emit(type, message)`，而它只在**出站校验前**
 * 临时补 `type`）。⇒ 客户端**必须**把事件名 `type` 一起传进来，由本函数合回完整消息再校验。
 *
 * ⚠️ **为什么 `type` 是必填而不是可选**：它可选的话，「有人忘了传」就会退化成「要求 body 带 `type`」
 * —— 而那正是**对着 mock 能过、对着真网关必抛**的那个漂移形态（`mock-server` 发的是
 * `socket.emit(checked.type, checked)`，body 里**带** `type`）。必填能让编译器把漏传钉死在编译期。
 */
export function validateInbound(type: ServerMessageType, msg: unknown): ServerMessage {
  if (!isObj(msg)) throw new ProtocolError('message must be an object');
  // 事件名是 `type` 的**唯一**来源；body 里若也带了 `type`（mock 形态），以事件名为准覆盖之，
  // 避免「同一个字段两个来源」在服务端漂移时静默通过。
  return validateOutbound({ ...(msg as Record<string, unknown>), type });
}

/**
 * 校验 C→S 请求。
 *
 * **线格式是扁平的**（§6.2）：`type` 由 **socket.io 的事件名**承载，meta 字段**平铺**在请求体里。
 *
 * ```ts
 * socket.timeout(5000).emit(type, { reqId, baseVersion, timestamp, payload }, (err, res) => ...)
 * ```
 *
 * 本函数把扁平体组装成逻辑格式 `{ type, meta, payload }` 再返回。
 * **请求体里不重复 `type`**——这是 §6.2 的约定，校验器必须迁就线格式，而不是反过来。
 */
export function validateClientMessage(type: unknown, body: unknown): ClientMessage {
  assertStr(type, 'event name');
  if (!CLIENT_MESSAGE_TYPES.includes(type as ClientMessageType)) {
    throw new ProtocolError(`unknown C→S message type: "${String(type)}" (see docs/design.md §6.3)`);
  }
  if (!isObj(body)) throw new ProtocolError('request body must be an object');
  assertStr(body.reqId, '$.reqId');
  assertNum(body.baseVersion, '$.baseVersion');
  assertNum(body.timestamp, '$.timestamp');
  if (body.windowId !== undefined) assertStr(body.windowId, '$.windowId');
  const p = body.payload;
  if (!isObj(p)) throw new ProtocolError('$.payload must be an object');
  switch (type as ClientMessageType) {
    case 'room.match':
      if (p.mode !== 'random' && p.mode !== 'practice' && p.mode !== 'gold') {
        throw new ProtocolError("$.payload.mode must be 'random' | 'practice' | 'gold'");
      }
      // 片规格 §2.4 协议②：baseScore **必填**。可选的话撮合键那一维可能是 undefined、
      // 产生两种 key；必填让「不同底分不会同房」在类型上就成立。
      assertNum(p.baseScore, '$.payload.baseScore');
      assertOptionalGameType(p.gameType, '$.payload.gameType');
      assertOptionalPlayerCount(p.playerCount, '$.payload.playerCount');
      // 风控片 T1（规格 §2.1-1 / C13）：deviceId 可缺省（旧客户端）；存在 ⇒ string、
      // 长度 8..64、charset [A-Za-z0-9._-]（客户端 randomUUID 与 `dev-<base36>` 形态），
      // 否则 ProtocolError（⇒ 400 / 10001）。
      if (p.deviceId !== undefined) {
        if (
          typeof p.deviceId !== 'string' ||
          p.deviceId.length < 8 ||
          p.deviceId.length > 64 ||
          !/^[A-Za-z0-9._-]+$/.test(p.deviceId)
        ) {
          throw new ProtocolError(
            '$.payload.deviceId must be a string of 8..64 chars matching [A-Za-z0-9._-]',
          );
        }
      }
      // 血流成河 S1：variant 仅麻将载荷合法（非麻将带 variant ⇒ 10001）。
      assertVariantOnlyForMahjong(p, '$.payload');
      assertProfileIdOnlyForMahjong(p, '$.payload');
      assertMahjongVariantPlayerCountPair(p, '$.payload');
      break;
    case 'room.join':
      assertStr(p.roomCode, '$.payload.roomCode');
      assertOptionalGameType(p.gameType, '$.payload.gameType');
      assertOptionalPlayerCount(p.playerCount, '$.payload.playerCount');
      // 血流成河 S1：variant 仅麻将载荷合法（非麻将带 variant ⇒ 10001）。
      assertVariantOnlyForMahjong(p, '$.payload');
      assertProfileIdOnlyForMahjong(p, '$.payload');
      assertMahjongVariantPlayerCountPair(p, '$.payload');
      break;
    case 'room.leave':
      assertStr(p.roomCode, '$.payload.roomCode');
      break;
    case 'game.bid':
      if (typeof p.grab !== 'boolean') throw new ProtocolError('$.payload.grab must be a boolean');
      break;
    // 挂机治理：托管开关（manual via 由 room-service 转发时补齐）。
    // ⛔ 不得写成裸 `break` —— `on` 必须严格 boolean（字符串 'false' 也拒 ⇒ 10001）。
    case 'game.trustee':
      if (typeof p.on !== 'boolean') throw new ProtocolError('$.payload.on must be a boolean');
      break;
    case 'game.play': {
      const hasCards = p.cards !== undefined;
      const hasMahjong = p.mahjong !== undefined;
      if (hasCards === hasMahjong) {
        throw new ProtocolError('$.payload must contain exactly one of cards|mahjong');
      }
      if (hasCards) {
        assertCardArray(p.cards, '$.payload.cards');
        if ((p.cards as Card[]).length === 0) {
          throw new ProtocolError('$.payload.cards must not be empty — use game.pass instead');
        }
      } else {
        assertClientMahjongAction(p.mahjong, '$.payload.mahjong');
      }
      break;
    }
    case 'game.reconnect':
      if (p.lastVersion !== undefined) assertNum(p.lastVersion, '$.payload.lastVersion');
      break;
    case 'room.unmatch':
    case 'room.match.extend':
    case 'game.pass':
    case 'game.resync':
      break;
    default: {
      const never: never = type as never;
      throw new ProtocolError(`unhandled C→S message type: ${String(never)}`);
    }
  }
  return {
    type,
    meta: {
      reqId: body.reqId as string,
      baseVersion: body.baseVersion as number,
      timestamp: body.timestamp as number,
      ...(body.windowId === undefined ? {} : { windowId: body.windowId as string }),
    },
    payload: p,
  } as ClientMessage;
}
