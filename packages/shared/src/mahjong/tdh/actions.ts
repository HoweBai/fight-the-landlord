/** 广东推倒胡动作状态机（纯函数）。 */
import {
  ProtocolError,
  tdhRulesOf,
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
import { tdhChiResponseValid, tdhClaimCandidatesFor, tdhCheckHu, tdhRobKongCandidates, tdhSortByDistance } from './claims';
import { resolveTdhMa } from './ma';
import type { TdhScoreResult } from './score';

function cloneSession(s: MahjongSession): MahjongSession {
  return {
    ...s,
    wall: [...s.wall],
    players: s.players.map((p) => ({
      ...p,
      hand: [...p.hand],
      melds: p.melds.map((m) => ({ ...m, tiles: m.tiles.map((t) => ({ ...t })), ...(m.claimedTile ? { claimedTile: { ...m.claimedTile } } : {}) })),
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

function seatCountOf(s: MahjongSession): number {
  return s.playerCount ?? 4;
}

function hasHued(p: MahjongPlayer): boolean {
  return (p.huHistory?.length ?? 0) > 0 || p.hu !== null;
}

function finishTdh(s: MahjongSession, reason: 'win' | 'wallEmpty'): void {
  s.state = 'ended';
  s.endReason = reason;
  s.winnerSeats = s.players.filter((p) => hasHued(p)).map((p) => p.seat);
  s.liuju = s.winnerSeats.length === 0;
  s.windowSeq += 1;
  s.windowId = 'ended';
  s.pendingClaims = null;
  if (reason === 'win' && s.maResult === undefined) {
    const ma = resolveTdhMa(s);
    if (ma !== undefined) {
      s.maResult = ma;
      for (const hit of ma.hitsBySeat) {
        if (hit.hitCount <= 0) continue;
        const huEvent = [...s.scoreEvents]
          .reverse()
          .find((e) => e.kind === 'hu' && e.seat === hit.seat);
        if (!huEvent || huEvent.kind !== 'hu') continue;
        const payerSeats = [...new Set(huEvent.payers.map((p) => p.seat))];
        const amount = s.baseScore * hit.hitCount;
        s.scoreEvents.push({
          kind: 'ma',
          seq: nextSeq(s),
          seat: hit.seat,
          tiles: ma.tiles.map((t) => ({ ...t })),
          hitCount: hit.hitCount,
          payers: payerSeats.map((seat) => ({ seat, amount })),
        });
      }
    }
  }
}

function addGangEvent(
  s: MahjongSession,
  seat: number,
  kind: 'melded' | 'added' | 'concealed',
  tile: Tile,
  fromSeat?: number,
): void {
  const rules = tdhRulesOf(s.rules);
  const unit = s.baseScore;
  let payers: Array<{ seat: number; amount: number }> = [];
  if (kind === 'melded') {
    if (fromSeat === undefined) throw new ProtocolError('直杠缺少点杠者');
    const amount = rules.gangScores.melded * unit;
    payers = amount > 0 ? [{ seat: fromSeat, amount }] : [];
  } else {
    const factor = kind === 'added' ? rules.gangScores.added : rules.gangScores.concealed;
    const amount = factor * unit;
    if (amount > 0) {
      payers = s.players
        .filter((p) => p.seat !== seat)
        .map((p) => ({ seat: p.seat, amount }));
    }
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
  score: TdhScoreResult,
  rob: boolean,
): void {
  const per = s.baseScore * score.multiplier;
  let payers: Array<{ seat: number; amount: number }>;
  if (fromSeat === null) {
    payers = s.players
      .filter((p) => p.seat !== seat)
      .map((p) => ({ seat: p.seat, amount: per }));
  } else if (rob) {
    // 抢杠包其余所有玩家：被抢者付 (N-1) 份（4 人=3 份，2 人=1 份）。
    payers = [{ seat: fromSeat, amount: per * (seatCountOf(s) - 1) }];
  } else {
    payers = [{ seat: fromSeat, amount: per }];
  }
  s.scoreEvents.push({
    kind: 'hu',
    seq: nextSeq(s),
    seat,
    fromSeat,
    fan: score.fan,
    multiplier: score.multiplier,
    payers,
    items: [...score.items],
  });
}

function markTdhHu(
  s: MahjongSession,
  seat: number,
  fromSeat: number | null,
  tile: Tile,
  score: TdhScoreResult,
  rob: boolean,
  firstWinner: boolean,
): void {
  const player = s.players[seat]!;
  if (fromSeat !== null) {
    const source = s.players[fromSeat]!;
    if (firstWinner) {
      if (rob) {
        const idx = source.hand.findIndex((t) => t.s === tile.s && t.r === tile.r);
        if (idx >= 0) source.hand.splice(idx, 1);
      } else {
        const type = tileType(tile);
        const idx = source.discards.map((t) => tileType(t)).lastIndexOf(type);
        if (idx >= 0) source.discards.splice(idx, 1);
      }
    }
    player.hand.push({ ...tile });
  }
  player.isOut = true;
  const info: MahjongHuInfo = {
    seat,
    fromSeat,
    tile: { ...tile },
    fan: score.fan,
    multiplier: score.multiplier,
    items: [...score.items],
    selfDraw: fromSeat === null,
  };
  player.huHistory = [...(player.huHistory ?? []), info];
  player.hu = info;
  addHuEvent(s, seat, fromSeat, score, rob);
}

function drawTdhTile(s: MahjongSession, seat: number, fromKong: boolean): void {
  const rules = tdhRulesOf(s.rules);
  if (s.wall.length <= rules.drawWallLeft) {
    finishTdh(s, 'wallEmpty');
    return;
  }
  const next = s.wall.shift();
  if (!next) {
    finishTdh(s, 'wallEmpty');
    return;
  }
  const player = s.players[seat]!;
  player.hand.push(next);
  s.lastDraw = { seat, tile: next, fromKong };
  s.state = 'play';
  s.currentPlayer = seat;
  s.windowSeq += 1;
  s.windowId = `turn:${s.windowSeq}`;
  s.pendingClaims = null;
  s.lastDiscard = null;
}

function advanceAfterDiscard(s: MahjongSession, fromSeat: number): void {
  if (s.state === 'ended') return;
  drawTdhTile(s, (fromSeat + 1) % seatCountOf(s), false);
}

function openClaimWindow(
  s: MahjongSession,
  kind: 'claim' | 'rob',
  discard: Tile,
  fromSeat: number,
  candidates: number[],
  opts: { gangMeldIndex?: number; gangShootSeq?: number } = {},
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
    ...(opts.gangShootSeq === undefined ? {} : { gangShootSeq: opts.gangShootSeq }),
  };
}

function applyAddedGangNow(s: MahjongSession, seat: number, meldIndex: number, tile: Tile): void {
  const player = s.players[seat]!;
  const meld = player.melds[meldIndex];
  if (!meld) throw new ProtocolError('补杠副露不存在');
  const made = makeAddedGang(player.hand, meld, tile);
  player.hand = made.hand;
  player.melds[meldIndex] = made.meld;
  addGangEvent(s, seat, 'added', tile);
  drawTdhTile(s, seat, true);
}

function resolveTdhClaims(s: MahjongSession): void {
  const pc = s.pendingClaims;
  if (!pc) return;
  const rules = tdhRulesOf(s.rules);
  const shootFlag = pc.kind === 'claim' && pc.gangShootSeq !== undefined;

  const huSeats: number[] = [];
  for (const r of pc.responses) {
    if (r.claim !== 'hu') continue;
    if (pc.kind === 'claim' && !rules.allowDiscardWin) continue;
    if (pc.kind === 'rob' && !rules.allowRobKong) continue;
    if (tdhCheckHu(s, r.seat, pc.discard, false, pc.kind === 'rob', shootFlag).ok) {
      huSeats.push(r.seat);
    }
  }
  if (huSeats.length > 0) {
    let winners = tdhSortByDistance(pc.fromSeat, huSeats, seatCountOf(s));
    if (!rules.allowMultiWin) winners = winners.slice(0, 1);
    for (let i = 0; i < winners.length; i += 1) {
      const seat = winners[i]!;
      const check = tdhCheckHu(s, seat, pc.discard, false, pc.kind === 'rob', shootFlag);
      if (!check.ok) continue;
      markTdhHu(s, seat, pc.fromSeat, pc.discard, check.score!, pc.kind === 'rob', i === 0);
    }
    s.pendingClaims = null;
    finishTdh(s, 'win');
    return;
  }

  if (pc.kind === 'rob') {
    s.pendingClaims = null;
    applyAddedGangNow(s, pc.fromSeat, pc.gangMeldIndex!, pc.discard);
    return;
  }

  const sorted = tdhSortByDistance(
    pc.fromSeat,
    pc.responses.map((r) => r.seat),
    seatCountOf(s),
  );
  const respOf = (seat: number) => pc.responses.find((r) => r.seat === seat);

  // 杠 > 碰 > 吃 > 摸牌
  for (const seat of sorted) {
    const resp = respOf(seat);
    if (!resp || resp.claim !== 'gang') continue;
    const player = s.players[seat]!;
    if (!player || player.isOut) continue;
    if (s.wall.length <= rules.drawWallLeft) continue;
    const ghostsNow = s.ghostTypes ?? [];
    const have = player.hand.filter(
      (t) => t.s === pc.discard.s && t.r === pc.discard.r && !ghostsNow.includes(tileType(t)),
    ).length;
    if (have < 3) continue;
    const made = makeMeldedGang(player.hand, pc.discard, pc.fromSeat);
    player.hand = made.hand;
    player.melds.push(made.meld);
    s.pendingClaims = null;
    addGangEvent(s, seat, 'melded', pc.discard, pc.fromSeat);
    drawTdhTile(s, seat, true);
    return;
  }
  for (const seat of sorted) {
    const resp = respOf(seat);
    if (!resp || resp.claim !== 'peng') continue;
    const player = s.players[seat]!;
    if (!player || player.isOut) continue;
    const ghostsNow = s.ghostTypes ?? [];
    const have = player.hand.filter(
      (t) => t.s === pc.discard.s && t.r === pc.discard.r && !ghostsNow.includes(tileType(t)),
    ).length;
    if (have < 2) continue;
    const made = makePeng(player.hand, pc.discard, pc.fromSeat);
    player.hand = made.hand;
    player.melds.push(made.meld);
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
    if (!rules.allowChi || seat !== (pc.fromSeat + 1) % seatCountOf(s)) continue;
    const player = s.players[seat]!;
    if (!player || player.isOut) continue;
    if (!tdhChiResponseValid(player.hand, pc.discard, resp.tiles, s.ghostTypes ?? [])) continue;
    const made = makeChi(player.hand, pc.discard, pc.fromSeat, resp.tiles);
    player.hand = made.hand;
    player.melds.push(made.meld);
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
export function applyTdhAction(
  session: MahjongSession,
  seat: number,
  action: MahjongAction,
  _random: () => number,
): MahjongSession {
  const s = cloneSession(session);
  const player = s.players[seat];
  if (!player) throw new ProtocolError(`座位 ${seat} 不存在`);
  if (s.state === 'ended') throw new ProtocolError('对局已结束');
  const rules = tdhRulesOf(s.rules);

  switch (action.type) {
    case 'discard': {
      if (s.state !== 'play') throw new ProtocolError('当前不是出牌阶段');
      if (s.currentPlayer !== seat) throw new ProtocolError('不是你的回合');
      const idx = player.hand.findIndex((t) => t.s === action.tile.s && t.r === action.tile.r);
      if (idx < 0) throw new ProtocolError('牌不在手牌中');
      const ghosts = s.ghostTypes ?? [];
      const isGhost = ghosts.includes(tileType(action.tile));
      if (isGhost) {
        const hasNonGhost = player.hand.some(
          (t) => !(t.s === action.tile.s && t.r === action.tile.r) && !ghosts.includes(tileType(t)),
        );
        if (!rules.ghost.discardable && hasNonGhost) {
          throw new ProtocolError('鬼牌不可打出');
        }
      }
      const fromKong = s.lastDraw?.seat === seat && s.lastDraw.fromKong === true;
      const shootSeq = fromKong
        ? [...s.scoreEvents].reverse().find((e) => e.kind === 'gang' && e.seat === seat)?.seq
        : undefined;
      const [tile] = player.hand.splice(idx, 1);
      player.discards.push(tile!);
      s.lastDiscard = { seat, tile: tile! };
      s.lastDraw = null;
      const candidates = tdhClaimCandidatesFor(s, 'claim', tile!, seat);
      if (candidates.length === 0) {
        advanceAfterDiscard(s, seat);
      } else {
        openClaimWindow(s, 'claim', tile!, seat, candidates, shootSeq === undefined ? {} : { gangShootSeq: shootSeq });
      }
      break;
    }
    case 'concealedGang': {
      if (s.state !== 'play' || s.currentPlayer !== seat) throw new ProtocolError('不是你的回合');
      if (!s.lastDraw || s.lastDraw.seat !== seat) throw new ProtocolError('吃/碰后需先出牌，未摸牌不能杠');
      if (s.wall.length <= rules.drawWallLeft) throw new ProtocolError('牌墙不足，不能杠');
      if ((s.ghostTypes ?? []).includes(tileType(action.tile))) {
        throw new ProtocolError('鬼牌不能杠');
      }
      if (player.hand.filter((t) => t.s === action.tile.s && t.r === action.tile.r).length < 4) {
        throw new ProtocolError('手牌不足四张，不能暗杠');
      }
      const made = makeConcealedGang(player.hand, action.tile);
      player.hand = made.hand;
      player.melds.push(made.meld);
      addGangEvent(s, seat, 'concealed', action.tile);
      drawTdhTile(s, seat, true);
      break;
    }
    case 'addedGang': {
      if (s.state !== 'play' || s.currentPlayer !== seat) throw new ProtocolError('不是你的回合');
      if (!s.lastDraw || s.lastDraw.seat !== seat) throw new ProtocolError('吃/碰后需先出牌，未摸牌不能杠');
      if (s.wall.length <= rules.drawWallLeft) throw new ProtocolError('牌墙不足，不能杠');
      if ((s.ghostTypes ?? []).includes(tileType(action.tile))) {
        throw new ProtocolError('鬼牌不能杠');
      }
      const meldIndex = player.melds.findIndex(
        (m) =>
          m.kind === 'peng' &&
          m.tiles[0]?.s === action.tile.s &&
          m.tiles[0]?.r === action.tile.r,
      );
      if (meldIndex < 0) throw new ProtocolError('没有可补杠的碰');
      if (player.hand.filter((t) => t.s === action.tile.s && t.r === action.tile.r).length < 1) {
        throw new ProtocolError('手牌中没有补杠牌');
      }
      const robbers = tdhRobKongCandidates(s, seat, action.tile);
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
      const check = tdhCheckHu(s, seat, tile, true);
      if (!check.ok) throw new ProtocolError('当前手牌不能自摸胡');
      markTdhHu(s, seat, null, tile, check.score!, false, true);
      finishTdh(s, 'win');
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
        if (
          !tdhCheckHu(
            s,
            seat,
            pc.discard,
            false,
            pc.kind === 'rob',
            pc.kind === 'claim' && pc.gangShootSeq !== undefined,
          ).ok
        ) {
          throw new ProtocolError('不能胡这张牌');
        }
      } else if (action.claim === 'pass') {
        // no-op
      } else if (action.claim === 'gang') {
        if (pc.kind !== 'claim' || s.wall.length <= rules.drawWallLeft) throw new ProtocolError('不能杠这张牌');
        const ghostsNow = s.ghostTypes ?? [];
        const have = player.hand.filter(
          (t) => t.s === pc.discard.s && t.r === pc.discard.r && !ghostsNow.includes(tileType(t)),
        ).length;
        if (have < 3) throw new ProtocolError('不能杠这张牌');
      } else if (action.claim === 'peng') {
        if (pc.kind !== 'claim') throw new ProtocolError('不能碰这张牌');
        const ghostsNow = s.ghostTypes ?? [];
        const have = player.hand.filter(
          (t) => t.s === pc.discard.s && t.r === pc.discard.r && !ghostsNow.includes(tileType(t)),
        ).length;
        if (have < 2) throw new ProtocolError('不能碰这张牌');
      } else if (action.claim === 'chi') {
        if (pc.kind !== 'claim' || !rules.allowChi) throw new ProtocolError('未开启吃牌');
        if (seat !== (pc.fromSeat + 1) % seatCountOf(s)) throw new ProtocolError('只能吃上家打出的牌');
        if (!action.tiles || !tdhChiResponseValid(player.hand, pc.discard, action.tiles, s.ghostTypes ?? [])) {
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
      if (pc.responses.length === pc.candidates.length) resolveTdhClaims(s);
      break;
    }
    case 'exchange':
    case 'lack':
      throw new ProtocolError('推倒胡没有换三张/定缺阶段');
    default:
      throw new ProtocolError(`未知麻将动作：${JSON.stringify(action)}`);
  }
  return bump(s);
}

/** 单一自动决策入口（托管/机器人/超时出牌共用；不自动吃碰杠）。 */
export function autoTdhAction(session: MahjongSession, seat: number): MahjongAction {
  if (session.state === 'claim') {
    const pc = session.pendingClaims;
    if (!pc || !pc.candidates.includes(seat)) throw new ProtocolError('当前没有可响应的窗口');
    const check = tdhCheckHu(
      session,
      seat,
      pc.discard,
      false,
      pc.kind === 'rob',
      pc.kind === 'claim' && pc.gangShootSeq !== undefined,
    );
    return check.ok ? { type: 'claim', claim: 'hu' } : { type: 'claim', claim: 'pass' };
  }
  if (session.state === 'play') {
    if (session.currentPlayer !== seat) throw new ProtocolError('不是你的回合');
    const player = session.players[seat]!;
    const tile = session.lastDraw?.tile;
    if (tile && tdhCheckHu(session, seat, tile, true).ok) return { type: 'selfDrawHu' };
    const ghosts = session.ghostTypes ?? [];
    const nonGhost = player.hand.filter((t) => !ghosts.includes(tileType(t)));
    const pool = nonGhost.length > 0 ? nonGhost : player.hand;
    const sorted = [...pool].sort((a, b) => tileType(a) - tileType(b));
    const pick = sorted[0];
    if (!pick) throw new ProtocolError('手牌为空，无法自动出牌');
    return { type: 'discard', tile: pick };
  }
  throw new ProtocolError(`当前状态 ${session.state} 没有自动动作`);
}

/** 窗口超时：响应默认过；出牌阶段执行自动决策。 */
export function timeoutTdh(session: MahjongSession, random: () => number): MahjongSession {
  let s = session;
  if (s.state === 'claim') {
    while (s.state === 'claim') {
      const pc = s.pendingClaims;
      if (!pc) break;
      const seat = pc.candidates.find((x) => !pc.responses.some((r) => r.seat === x));
      if (seat === undefined) break;
      s = applyTdhAction(s, seat, { type: 'claim', claim: 'pass' }, random);
    }
    return s;
  }
  if (s.state === 'play') {
    return applyTdhAction(s, s.currentPlayer, autoTdhAction(s, s.currentPlayer), random);
  }
  return s;
}

