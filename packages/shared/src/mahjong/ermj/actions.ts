/** 二人麻将动作状态机（纯函数；超时/托管/机器人共用 decide = autoErmjAction）。 */
import {
  ProtocolError,
  tileType,
  type MahjongAction,
  type MahjongHuInfo,
  type Tile,
} from '@fight-the-landlord/protocol';
import type { MahjongPlayer, MahjongSession } from '../session';
import {
  makeAddedGang,
  makeChi,
  makeConcealedGang,
  makeMeldedGang,
  makePeng,
} from '../meld';
import {
  ermjCheckHu,
  ermjChiResponseValid,
  ermjClaimCandidatesFor,
  ermjRobKongCandidates,
  ermjRulesConfigOf,
  ermjSortByDistance,
  sameErmjTile,
} from './claims';
import { ERMJ_TILE_TYPES } from './deck';
import type { ErmjScoreResult } from './score';

function cloneSession(s: MahjongSession): MahjongSession {
  return {
    ...s,
    wall: [...s.wall],
    lastWallDraw: s.lastWallDraw
      ? { seat: s.lastWallDraw.seat, tile: { ...s.lastWallDraw.tile }, expired: s.lastWallDraw.expired }
      : (s.lastWallDraw ?? null),
    players: s.players.map((p) => ({
      ...p,
      hand: [...p.hand],
      melds: p.melds.map((m) => ({
        ...m,
        tiles: m.tiles.map((t) => ({ ...t })),
        ...(m.claimedTile ? { claimedTile: { ...m.claimedTile } } : {}),
      })),
      discards: [...p.discards],
      huHistory: (p.huHistory ?? []).map((h) => ({ ...h, items: [...h.items], tile: { ...h.tile } })),
      exchangePick: [...p.exchangePick],
      passedHu: [...p.passedHu],
    })),
    scoreEvents: s.scoreEvents.map((e) => ({ ...e })),
    initialHands: s.initialHands?.map((h) => [...h]),
    pendingClaims: s.pendingClaims
      ? {
          ...s.pendingClaims,
          candidates: [...s.pendingClaims.candidates],
          responses: s.pendingClaims.responses.map((r) => ({
            ...r,
            ...(r.tiles ? { tiles: r.tiles.map((t) => ({ ...t })) } : {}),
          })),
          fanBySeat: { ...(s.pendingClaims.fanBySeat ?? {}) },
        }
      : null,
  };
}

function bump(s: MahjongSession): MahjongSession {
  s.version += 1;
  s.wallCount = s.wall.length;
  return s;
}

function nextSeq(s: MahjongSession): number {
  return s.scoreEvents.reduce((max, e) => Math.max(max, e.seq), 0) + 1;
}

function hasHued(p: MahjongPlayer): boolean {
  return (p.huHistory?.length ?? 0) > 0 || p.hu !== null;
}

function finishErmj(s: MahjongSession, reason: 'win' | 'wallEmpty'): void {
  s.state = 'ended';
  s.endReason = reason;
  s.winnerSeats = s.players.filter((p) => hasHued(p)).map((p) => p.seat);
  s.liuju = s.winnerSeats.length === 0;
  s.windowSeq += 1;
  s.windowId = 'ended';
  s.pendingClaims = null;
}

function addGangEvent(
  s: MahjongSession,
  seat: number,
  kind: 'melded' | 'added' | 'concealed',
  tile: Tile,
  fromSeat?: number,
): void {
  const rules = ermjRulesConfigOf(s);
  if (!rules.gangPayEnabled) return;
  const factor = rules.gangScores[kind];
  const amount = factor * s.baseScore;
  if (amount <= 0) return;
  let payers: Array<{ seat: number; amount: number }> = [];
  if (kind === 'melded') {
    if (fromSeat === undefined) throw new ProtocolError('直杠缺少点杠者');
    payers = [{ seat: fromSeat, amount }];
  } else {
    payers = s.players.filter((p) => p.seat !== seat).map((p) => ({ seat: p.seat, amount }));
  }
  s.scoreEvents.push({
    kind: 'gang',
    seq: nextSeq(s),
    seat,
    gang: kind,
    tile: { ...tile },
    payers,
  });
}

function addHuEvent(
  s: MahjongSession,
  seat: number,
  fromSeat: number | null,
  score: ErmjScoreResult,
): void {
  const per = s.baseScore * score.cappedFan;
  const payers =
    fromSeat === null
      ? s.players.filter((p) => p.seat !== seat).map((p) => ({ seat: p.seat, amount: per }))
      : [{ seat: fromSeat, amount: per }];
  s.scoreEvents.push({
    kind: 'hu',
    seq: nextSeq(s),
    seat,
    fromSeat,
    fan: score.cappedFan,
    multiplier: score.cappedFan,
    payers,
    items: [...score.items],
  });
}

function markErmjHu(
  s: MahjongSession,
  seat: number,
  fromSeat: number | null,
  tile: Tile,
  score: ErmjScoreResult,
  rob: boolean,
): void {
  const player = s.players[seat]!;
  if (fromSeat !== null) {
    const source = s.players[fromSeat]!;
    if (rob) {
      const idx = source.hand.findIndex((t) => sameErmjTile(t, tile));
      if (idx >= 0) source.hand.splice(idx, 1);
    } else {
      const type = tileType(tile);
      const idx = source.discards.map((t) => tileType(t)).lastIndexOf(type);
      if (idx >= 0) source.discards.splice(idx, 1);
    }
    player.hand.push({ ...tile });
  }
  player.isOut = true;
  const info: MahjongHuInfo = {
    seat,
    fromSeat,
    tile: { ...tile },
    fan: score.cappedFan,
    multiplier: score.cappedFan,
    items: [...score.items],
    selfDraw: fromSeat === null,
  };
  player.huHistory = [...(player.huHistory ?? []), info];
  player.hu = info;
  addHuEvent(s, seat, fromSeat, score);
}

function drawErmjTile(s: MahjongSession, seat: number, fromKong: boolean): void {
  const rules = ermjRulesConfigOf(s);
  if (s.wall.length <= rules.drawWallLeft) {
    finishErmj(s, 'wallEmpty');
    return;
  }
  const next = s.wall.shift();
  if (!next) {
    finishErmj(s, 'wallEmpty');
    return;
  }
  const player = s.players[seat]!;
  // 过水锁：摸牌步骤开始时解除（先解锁再判自摸）
  if (player.ermjPassHuLocked) player.ermjPassHuLocked = false;
  player.hand.push(next);
  s.lastDraw = { seat, tile: { ...next }, fromKong };
  if (s.wall.length <= rules.drawWallLeft) {
    s.lastWallDraw = { seat, tile: { ...next }, expired: false };
  }
  s.state = 'play';
  s.currentPlayer = seat;
  s.windowSeq += 1;
  s.windowId = `turn:${s.windowSeq}`;
  s.pendingClaims = null;
  s.lastDiscard = null;
}

function advanceAfterDiscard(s: MahjongSession, fromSeat: number): void {
  if (s.state === 'ended') return;
  drawErmjTile(s, (fromSeat + 1) % 2, false);
}

function openClaimWindow(
  s: MahjongSession,
  kind: 'claim' | 'rob',
  discard: Tile,
  fromSeat: number,
  candidates: number[],
  opts: { gangMeldIndex?: number } = {},
): void {
  s.windowSeq += 1;
  s.windowId = `${kind}:${s.windowSeq}`;
  s.state = 'claim';
  if (kind === 'rob') s.lastDraw = null;
  s.pendingClaims = {
    kind,
    discard: { ...discard },
    fromSeat,
    candidates: [...candidates],
    responses: [],
    fanBySeat: {},
    ...(opts.gangMeldIndex === undefined ? {} : { gangMeldIndex: opts.gangMeldIndex }),
  };
}

function expireLastWallOnDiscard(s: MahjongSession, tile: Tile): void {
  const lw = s.lastWallDraw;
  if (lw && !lw.expired && !sameErmjTile(lw.tile, tile)) lw.expired = true;
}

function expireLastWallOnMeld(s: MahjongSession, tile: Tile): void {
  const lw = s.lastWallDraw;
  if (lw && !lw.expired && sameErmjTile(lw.tile, tile)) lw.expired = true;
}

function applyAddedGangNow(s: MahjongSession, seat: number, meldIndex: number, tile: Tile): void {
  const player = s.players[seat]!;
  const meld = player.melds[meldIndex];
  if (!meld) throw new ProtocolError('补杠副露不存在');
  const made = makeAddedGang(player.hand, meld, tile);
  player.hand = made.hand;
  player.melds[meldIndex] = made.meld;
  addGangEvent(s, seat, 'added', tile);
  drawErmjTile(s, seat, true);
}

function resolveErmjClaims(s: MahjongSession): void {
  const pc = s.pendingClaims;
  if (!pc) return;
  const rules = ermjRulesConfigOf(s);

  const huSeats: number[] = [];
  for (const r of pc.responses) {
    if (r.claim !== 'hu') continue;
    if (pc.kind === 'claim' && !rules.allowDiscardWin) continue;
    if (pc.kind === 'rob' && !rules.allowRobKong) continue;
    if (ermjCheckHu(s, r.seat, pc.discard, false, pc.kind === 'rob').ok) huSeats.push(r.seat);
  }
  if (huSeats.length > 0) {
    const winners = ermjSortByDistance(pc.fromSeat, huSeats).slice(0, 1);
    for (const seat of winners) {
      const check = ermjCheckHu(s, seat, pc.discard, false, pc.kind === 'rob');
      if (!check.ok) continue;
      markErmjHu(s, seat, pc.fromSeat, pc.discard, check.score!, pc.kind === 'rob');
    }
    s.pendingClaims = null;
    finishErmj(s, 'win');
    return;
  }

  if (pc.kind === 'rob') {
    s.pendingClaims = null;
    applyAddedGangNow(s, pc.fromSeat, pc.gangMeldIndex!, pc.discard);
    return;
  }

  const sorted = ermjSortByDistance(
    pc.fromSeat,
    pc.responses.map((r) => r.seat),
  );
  const respOf = (seat: number) => pc.responses.find((r) => r.seat === seat);

  // 杠 > 碰 > 吃 > 摸牌
  for (const seat of sorted) {
    const resp = respOf(seat);
    if (!resp || resp.claim !== 'gang') continue;
    const player = s.players[seat]!;
    if (!player || player.isOut) continue;
    if (s.wall.length <= rules.drawWallLeft) continue;
    if (player.hand.filter((t) => sameErmjTile(t, pc.discard)).length < 3) continue;
    const made = makeMeldedGang(player.hand, pc.discard, pc.fromSeat);
    player.hand = made.hand;
    player.melds.push(made.meld);
    s.pendingClaims = null;
    addGangEvent(s, seat, 'melded', pc.discard, pc.fromSeat);
    drawErmjTile(s, seat, true);
    return;
  }
  for (const seat of sorted) {
    const resp = respOf(seat);
    if (!resp || resp.claim !== 'peng') continue;
    const player = s.players[seat]!;
    if (!player || player.isOut) continue;
    if (player.hand.filter((t) => sameErmjTile(t, pc.discard)).length < 2) continue;
    const made = makePeng(player.hand, pc.discard, pc.fromSeat);
    player.hand = made.hand;
    player.melds.push(made.meld);
    expireLastWallOnMeld(s, pc.discard);
    s.pendingClaims = null;
    s.lastDiscard = null;
    s.lastDraw = null;
    s.state = 'play';
    s.currentPlayer = seat;
    s.windowSeq += 1;
    s.windowId = `turn:${s.windowSeq}`;
    return;
  }
  for (const seat of sorted) {
    const resp = respOf(seat);
    if (!resp || resp.claim !== 'chi' || !resp.tiles) continue;
    if (!rules.allowChi) continue;
    const player = s.players[seat]!;
    if (!player || player.isOut) continue;
    if (!ermjChiResponseValid(player.hand, pc.discard, resp.tiles)) continue;
    const made = makeChi(player.hand, pc.discard, pc.fromSeat, resp.tiles);
    player.hand = made.hand;
    player.melds.push(made.meld);
    expireLastWallOnMeld(s, pc.discard);
    s.pendingClaims = null;
    s.lastDiscard = null;
    s.lastDraw = null;
    s.state = 'play';
    s.currentPlayer = seat;
    s.windowSeq += 1;
    s.windowId = `turn:${s.windowSeq}`;
    return;
  }

  s.pendingClaims = null;
  advanceAfterDiscard(s, pc.fromSeat);
}

/** 动作入口（纯函数；返回新会话，不修改入参）。 */
export function applyErmjAction(
  session: MahjongSession,
  seat: number,
  action: MahjongAction,
  _random: () => number,
): MahjongSession {
  const s = cloneSession(session);
  const player = s.players[seat];
  if (!player) throw new ProtocolError(`座位 ${seat} 不存在`);
  if (s.state === 'ended') throw new ProtocolError('对局已结束');
  const rules = ermjRulesConfigOf(s);
  const oppSeat = 1 - seat;

  switch (action.type) {
    case 'discard': {
      if (s.state !== 'play') throw new ProtocolError('当前不是出牌阶段');
      if (s.currentPlayer !== seat) throw new ProtocolError('不是你的回合');
      const idx = player.hand.findIndex((t) => sameErmjTile(t, action.tile));
      if (idx < 0) throw new ProtocolError('牌不在手牌中');
      const [tile] = player.hand.splice(idx, 1);
      player.discards.push({ ...tile! });
      s.lastDiscard = { seat, tile: { ...tile! } };
      s.lastDraw = null;
      expireLastWallOnDiscard(s, tile!);
      const candidates = ermjClaimCandidatesFor(s, 'claim', tile!, seat);
      if (candidates.length === 0) {
        advanceAfterDiscard(s, seat);
      } else {
        openClaimWindow(s, 'claim', tile!, seat, candidates);
      }
      break;
    }
    case 'concealedGang': {
      if (s.state !== 'play' || s.currentPlayer !== seat) throw new ProtocolError('不是你的回合');
      if (!s.lastDraw || s.lastDraw.seat !== seat) throw new ProtocolError('吃/碰后需先出牌，未摸牌不能杠');
      if (s.wall.length <= rules.drawWallLeft) throw new ProtocolError('牌墙不足，不能杠');
      if (player.hand.filter((t) => sameErmjTile(t, action.tile)).length < 4) {
        throw new ProtocolError('手牌不足四张，不能暗杠');
      }
      const made = makeConcealedGang(player.hand, action.tile);
      player.hand = made.hand;
      player.melds.push(made.meld);
      addGangEvent(s, seat, 'concealed', action.tile);
      drawErmjTile(s, seat, true);
      break;
    }
    case 'addedGang': {
      if (s.state !== 'play' || s.currentPlayer !== seat) throw new ProtocolError('不是你的回合');
      if (!s.lastDraw || s.lastDraw.seat !== seat) throw new ProtocolError('吃/碰后需先出牌，未摸牌不能杠');
      if (s.wall.length <= rules.drawWallLeft) throw new ProtocolError('牌墙不足，不能杠');
      const meldIndex = player.melds.findIndex(
        (m) => m.kind === 'peng' && m.tiles[0] && sameErmjTile(m.tiles[0], action.tile),
      );
      if (meldIndex < 0) throw new ProtocolError('没有可补杠的碰');
      if (player.hand.filter((t) => sameErmjTile(t, action.tile)).length < 1) {
        throw new ProtocolError('手牌中没有补杠牌');
      }
      const robbers = ermjRobKongCandidates(s, seat, action.tile);
      if (robbers.length > 0) {
        openClaimWindow(s, 'rob', action.tile, seat, robbers, { gangMeldIndex: meldIndex });
      } else {
        applyAddedGangNow(s, seat, meldIndex, action.tile);
      }
      break;
    }
    case 'selfDrawHu': {
      if (s.state !== 'play' || s.currentPlayer !== seat) throw new ProtocolError('不是你的回合');
      const tile = s.lastDraw?.tile;
      if (!tile) throw new ProtocolError('没有刚摸到的牌');
      const check = ermjCheckHu(s, seat, tile, true);
      if (!check.ok) throw new ProtocolError('当前手牌不能自摸胡');
      markErmjHu(s, seat, null, tile, check.score!, false);
      finishErmj(s, 'win');
      break;
    }
    case 'claim': {
      const pc = s.pendingClaims;
      if (!pc || s.state !== 'claim') throw new ProtocolError('当前没有响应窗口');
      if (!pc.candidates.includes(seat)) throw new ProtocolError('你不在响应候选中');
      if (pc.responses.some((r) => r.seat === seat)) throw new ProtocolError('已响应');
      if (action.claim === 'hu') {
        if (pc.kind === 'claim' && !rules.allowDiscardWin) throw new ProtocolError('未开启点炮胡');
        if (pc.kind === 'rob' && !rules.allowRobKong) throw new ProtocolError('未开启抢杠胡');
        if (!ermjCheckHu(s, seat, pc.discard, false, pc.kind === 'rob').ok) {
          throw new ProtocolError('不能胡这张牌');
        }
      } else if (action.claim === 'pass') {
        if (rules.passHuLock) {
          // 过水锁：按“不考虑当前锁”计算当时是否存在合法胡候选
          const would = ermjCheckHu(s, seat, pc.discard, false, pc.kind === 'rob', false, true);
          if (would.ok) player.ermjPassHuLocked = true;
        }
      } else if (action.claim === 'gang') {
        if (pc.kind !== 'claim' || s.wall.length <= rules.drawWallLeft) {
          throw new ProtocolError('不能杠这张牌');
        }
        if (player.hand.filter((t) => sameErmjTile(t, pc.discard)).length < 3) {
          throw new ProtocolError('不能杠这张牌');
        }
      } else if (action.claim === 'peng') {
        if (pc.kind !== 'claim') throw new ProtocolError('不能碰这张牌');
        if (player.hand.filter((t) => sameErmjTile(t, pc.discard)).length < 2) {
          throw new ProtocolError('不能碰这张牌');
        }
      } else if (action.claim === 'chi') {
        if (pc.kind !== 'claim' || !rules.allowChi) throw new ProtocolError('未开启吃牌');
        if (!action.tiles || !ermjChiResponseValid(player.hand, pc.discard, action.tiles)) {
          throw new ProtocolError('吃牌组合不合法');
        }
      } else {
        throw new ProtocolError(`未知响应：${String(action.claim)}`);
      }
      pc.responses.push({
        seat,
        claim: action.claim,
        ...(action.tiles ? { tiles: action.tiles.map((t) => ({ ...t })) } : {}),
      });
      if (pc.responses.length === pc.candidates.length) resolveErmjClaims(s);
      break;
    }
    case 'exchange':
    case 'lack':
      throw new ProtocolError('二人麻将没有换三张/定缺阶段');
    default:
      throw new ProtocolError(`未知麻将动作：${JSON.stringify(action)}`);
  }
  void oppSeat;
  return bump(s);
}

const HONOR_START = 27;

/** 自动出牌选牌：字牌 → 孤张万 → 边张 1/9 万 → 其余按牌型升序（黄金判据）。 */
function pickAutoDiscard(hand: readonly Tile[]): Tile {
  const counts = new Map<number, number>();
  for (const t of hand) counts.set(tileType(t), (counts.get(tileType(t)) ?? 0) + 1);
  const hasNeighbor = (t: Tile): boolean => {
    if (t.s !== 0) return false;
    for (let d = -2; d <= 2; d += 1) {
      if (d === 0) continue;
      const r = t.r + d;
      if (r >= 1 && r <= 9 && counts.has((r - 1) as number)) return true;
    }
    return false;
  };
  const tier = (t: Tile): number => {
    const type = tileType(t);
    if (type >= HONOR_START) return 0;
    if ((counts.get(type) ?? 0) === 1 && !hasNeighbor(t)) return 1;
    if (t.r === 1 || t.r === 9) return 2;
    return 3;
  };
  const sorted = [...hand].sort((a, b) => {
    const dt = tier(a) - tier(b);
    if (dt !== 0) return dt;
    return tileType(a) - tileType(b);
  });
  const pick = sorted[0];
  if (!pick) throw new ProtocolError('手牌为空，无法自动出牌');
  return { ...pick };
}

/** 单一自动决策（机器人/托管/超时共用）：能胡即胡 → 暗杠/补杠 → 按优先级出牌；响应窗口能胡即胡否则过。 */
export function autoErmjAction(session: MahjongSession, seat: number): MahjongAction {
  if (session.state === 'claim') {
    const pc = session.pendingClaims;
    if (!pc || !pc.candidates.includes(seat)) throw new ProtocolError('当前没有可响应的窗口');
    const check = ermjCheckHu(session, seat, pc.discard, false, pc.kind === 'rob');
    return check.ok ? { type: 'claim', claim: 'hu' } : { type: 'claim', claim: 'pass' };
  }
  if (session.state === 'play') {
    if (session.currentPlayer !== seat) throw new ProtocolError('不是你的回合');
    const player = session.players[seat]!;
    const rules = ermjRulesConfigOf(session);
    const tile = session.lastDraw?.tile;
    if (tile && ermjCheckHu(session, seat, tile, true).ok) return { type: 'selfDrawHu' };
    if (session.lastDraw?.seat === seat && session.wall.length > rules.drawWallLeft) {
      for (const type of ERMJ_TILE_TYPES) {
        const tileOfType = player.hand.find((t) => tileType(t) === type);
        if (!tileOfType) continue;
        if (player.hand.filter((t) => tileType(t) === type).length >= 4) {
          return { type: 'concealedGang', tile: { ...tileOfType } };
        }
      }
      for (const meld of player.melds) {
        if (meld.kind !== 'peng' || !meld.tiles[0]) continue;
        if (player.hand.some((t) => sameErmjTile(t, meld.tiles[0]!))) {
          return { type: 'addedGang', tile: { ...meld.tiles[0] } };
        }
      }
    }
    return { type: 'discard', tile: pickAutoDiscard(player.hand) };
  }
  throw new ProtocolError(`当前状态 ${session.state} 没有自动动作`);
}

/** 窗口超时：响应默认按自动决策（能胡即胡否则过）；出牌阶段执行自动决策。 */
export function timeoutErmj(session: MahjongSession, random: () => number): MahjongSession {
  let s = session;
  if (s.state === 'claim') {
    while (s.state === 'claim') {
      const pc = s.pendingClaims;
      if (!pc) break;
      const seat = pc.candidates.find((x) => !pc.responses.some((r) => r.seat === x));
      if (seat === undefined) break;
      s = applyErmjAction(s, seat, autoErmjAction(s, seat), random);
    }
    return s;
  }
  if (s.state === 'play') {
    return applyErmjAction(s, s.currentPlayer, autoErmjAction(s, s.currentPlayer), random);
  }
  return s;
}
