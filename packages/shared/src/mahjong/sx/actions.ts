/** 山西麻将动作状态机（纯函数）。 */
import {
  ProtocolError,
  sxRulesOf,
  tileType,
  type MahjongAction,
  type MahjongHuInfo,
  type SxRulesConfig,
  type Tile,
} from '@fight-the-landlord/protocol';
import type { MahjongPlayer, MahjongSession } from '../session';
import {
  makeAddedGang,
  makeConcealedGang,
  makeMeldedGang,
  makePeng,
} from '../meld';
import {
  sxCanDeclareTing,
  sxCanGangFromDiscard,
  sxCanPeng,
  sxCheckHu,
  sxClaimCandidatesFor,
  sxDrawThreshold,
  sxGangWallOk,
  sxRobKongCandidates,
  sxSortByDistance,
} from './claims';
import type { SxScoreResult } from './score';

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

function hasHued(p: MahjongPlayer): boolean {
  return (p.huHistory?.length ?? 0) > 0 || p.hu !== null;
}

function finishSx(s: MahjongSession, reason: 'win' | 'wallEmpty'): void {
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
  const rules = sxRulesOf(s.rules);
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

function huShare(
  s: MahjongSession,
  rules: SxRulesConfig,
  winnerSeat: number,
  payerSeat: number,
  per: number,
): number {
  const mult =
    winnerSeat === s.dealerSeat || payerSeat === s.dealerSeat ? rules.dealerMultiplier : 1;
  return per * mult;
}

function addHuEvent(
  s: MahjongSession,
  seat: number,
  fromSeat: number | null,
  score: SxScoreResult,
  rob: boolean,
): void {
  const rules = sxRulesOf(s.rules);
  const per = s.baseScore * score.multiplier;
  let payers: Array<{ seat: number; amount: number }>;
  if (fromSeat === null) {
    payers = s.players
      .filter((p) => p.seat !== seat)
      .map((p) => ({ seat: p.seat, amount: huShare(s, rules, seat, p.seat, per) }));
  } else if (rob) {
    payers = [{ seat: fromSeat, amount: 3 * huShare(s, rules, seat, fromSeat, per) }];
  } else {
    const discarder = s.players[fromSeat]!;
    if (
      rules.baopaiMode === 'notReadyPaysAll' &&
      rules.tingMode === 'required'
    ) {
      if (discarder.declaredTing !== true) {
        payers = [{ seat: fromSeat, amount: 3 * huShare(s, rules, seat, fromSeat, per) }];
      } else {
        payers = s.players
          .filter((p) => p.seat !== seat)
          .map((p) => ({ seat: p.seat, amount: huShare(s, rules, seat, p.seat, per) }));
      }
    } else {
      payers = [{ seat: fromSeat, amount: huShare(s, rules, seat, fromSeat, per) }];
    }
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

function markSxHu(
  s: MahjongSession,
  seat: number,
  fromSeat: number | null,
  tile: Tile,
  score: SxScoreResult,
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

function drawSxTile(s: MahjongSession, seat: number, fromKong: boolean): void {
  const rules = sxRulesOf(s.rules);
  const threshold = sxDrawThreshold(s, rules);
  if (s.wall.length <= threshold) {
    finishSx(s, 'wallEmpty');
    return;
  }
  const next = s.wall.shift();
  if (!next) {
    finishSx(s, 'wallEmpty');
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
  drawSxTile(s, (fromSeat + 1) % 4, false);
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

function applyAddedGangNow(s: MahjongSession, seat: number, meldIndex: number, tile: Tile): void {
  const player = s.players[seat]!;
  const meld = player.melds[meldIndex];
  if (!meld) throw new ProtocolError('补杠副露不存在');
  const made = makeAddedGang(player.hand, meld, tile);
  player.hand = made.hand;
  player.melds[meldIndex] = made.meld;
  addGangEvent(s, seat, 'added', tile);
  drawSxTile(s, seat, true);
}

function resolveSxClaims(s: MahjongSession): void {
  const pc = s.pendingClaims;
  if (!pc) return;
  const rules = sxRulesOf(s.rules);

  const huSeats: number[] = [];
  for (const r of pc.responses) {
    if (r.claim !== 'hu') continue;
    if (pc.kind === 'claim' && !rules.allowDiscardWin) continue;
    if (pc.kind === 'rob' && !rules.allowRobKong) continue;
    if (sxCheckHu(s, r.seat, pc.discard, false, pc.kind === 'rob').ok) huSeats.push(r.seat);
  }
  if (huSeats.length > 0) {
    let winners = sxSortByDistance(pc.fromSeat, huSeats);
    if (!rules.allowMultiWin) winners = winners.slice(0, 1);
    for (let i = 0; i < winners.length; i += 1) {
      const seat = winners[i]!;
      const check = sxCheckHu(s, seat, pc.discard, false, pc.kind === 'rob');
      if (!check.ok) continue;
      markSxHu(s, seat, pc.fromSeat, pc.discard, check.score!, pc.kind === 'rob', i === 0);
    }
    s.pendingClaims = null;
    finishSx(s, 'win');
    return;
  }

  if (pc.kind === 'rob') {
    s.pendingClaims = null;
    applyAddedGangNow(s, pc.fromSeat, pc.gangMeldIndex!, pc.discard);
    return;
  }

  const sorted = sxSortByDistance(
    pc.fromSeat,
    pc.responses.map((r) => r.seat),
  );
  const respOf = (seat: number) => pc.responses.find((r) => r.seat === seat);

  // 杠 > 碰 > 摸牌（无吃）
  for (const seat of sorted) {
    const resp = respOf(seat);
    if (!resp || resp.claim !== 'gang') continue;
    const player = s.players[seat]!;
    if (!player || player.isOut || player.declaredTing === true) continue;
    if (!sxGangWallOk(s, rules)) continue;
    const have = player.hand.filter((t) => t.s === pc.discard.s && t.r === pc.discard.r).length;
    if (have < 3) continue;
    const made = makeMeldedGang(player.hand, pc.discard, pc.fromSeat);
    player.hand = made.hand;
    player.melds.push(made.meld);
    s.pendingClaims = null;
    addGangEvent(s, seat, 'melded', pc.discard, pc.fromSeat);
    drawSxTile(s, seat, true);
    return;
  }
  for (const seat of sorted) {
    const resp = respOf(seat);
    if (!resp || resp.claim !== 'peng') continue;
    const player = s.players[seat]!;
    if (!player || player.isOut || player.declaredTing === true) continue;
    const have = player.hand.filter((t) => t.s === pc.discard.s && t.r === pc.discard.r).length;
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

  s.pendingClaims = null;
  advanceAfterDiscard(s, pc.fromSeat);
}

/** 动作入口（纯函数；返回新会话，不修改入参）。 */
export function applySxAction(
  session: MahjongSession,
  seat: number,
  action: MahjongAction,
  _random: () => number,
): MahjongSession {
  const s = cloneSession(session);
  const player = s.players[seat];
  if (!player) throw new ProtocolError(`座位 ${seat} 不存在`);
  if (s.state === 'ended') throw new ProtocolError('对局已结束');
  const rules = sxRulesOf(s.rules);

  const performDiscard = (tile: Tile): void => {
    const idx = player.hand.findIndex((t) => t.s === tile.s && t.r === tile.r);
    if (idx < 0) throw new ProtocolError('牌不在手牌中');
    const [removed] = player.hand.splice(idx, 1);
    player.discards.push(removed!);
    s.lastDiscard = { seat, tile: removed! };
    s.lastDraw = null;
    const candidates = sxClaimCandidatesFor(s, 'claim', removed!, seat);
    if (candidates.length === 0) {
      advanceAfterDiscard(s, seat);
    } else {
      openClaimWindow(s, 'claim', removed!, seat, candidates);
    }
  };

  switch (action.type) {
    case 'discard': {
      if (s.state !== 'play') throw new ProtocolError('当前不是出牌阶段');
      if (s.currentPlayer !== seat) throw new ProtocolError('不是你的回合');
      if (player.declaredTing === true) {
        const draw = s.lastDraw;
        if (!draw || draw.seat !== seat || draw.tile.s !== action.tile.s || draw.tile.r !== action.tile.r) {
          throw new ProtocolError('报听后只能打出刚摸到的牌');
        }
      }
      performDiscard(action.tile);
      break;
    }
    case 'declareTing': {
      if (rules.tingMode !== 'required') throw new ProtocolError('当前规则未开启报听');
      if (s.state !== 'play') throw new ProtocolError('当前不是出牌阶段');
      if (s.currentPlayer !== seat) throw new ProtocolError('不是你的回合');
      if (player.declaredTing === true) throw new ProtocolError('已经报听');
      if (!sxCanDeclareTing(s, seat, action.tile)) throw new ProtocolError('当前不能报听这张牌');
      player.declaredTing = true;
      performDiscard(action.tile);
      break;
    }
    case 'concealedGang': {
      if (s.state !== 'play' || s.currentPlayer !== seat) throw new ProtocolError('不是你的回合');
      if (player.declaredTing === true) throw new ProtocolError('报听后不能杠');
      if (!s.lastDraw || s.lastDraw.seat !== seat) throw new ProtocolError('吃/碰后需先出牌，未摸牌不能杠');
      if (!sxGangWallOk(s, rules)) throw new ProtocolError('牌墙不足，不能杠');
      if (player.hand.filter((t) => t.s === action.tile.s && t.r === action.tile.r).length < 4) {
        throw new ProtocolError('手牌不足四张，不能暗杠');
      }
      const made = makeConcealedGang(player.hand, action.tile);
      player.hand = made.hand;
      player.melds.push(made.meld);
      addGangEvent(s, seat, 'concealed', action.tile);
      drawSxTile(s, seat, true);
      break;
    }
    case 'addedGang': {
      if (s.state !== 'play' || s.currentPlayer !== seat) throw new ProtocolError('不是你的回合');
      if (player.declaredTing === true) throw new ProtocolError('报听后不能杠');
      if (!s.lastDraw || s.lastDraw.seat !== seat) throw new ProtocolError('吃/碰后需先出牌，未摸牌不能杠');
      if (!sxGangWallOk(s, rules)) throw new ProtocolError('牌墙不足，不能杠');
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
      const robbers = sxRobKongCandidates(s, seat, action.tile);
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
      const check = sxCheckHu(s, seat, tile, true);
      if (!check.ok) throw new ProtocolError('当前手牌不能自摸胡');
      markSxHu(s, seat, null, tile, check.score!, false, true);
      finishSx(s, 'win');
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
        if (!sxCheckHu(s, seat, pc.discard, false, pc.kind === 'rob').ok) {
          throw new ProtocolError('不能胡这张牌');
        }
      } else if (action.claim === 'pass') {
        // no-op
      } else if (action.claim === 'gang') {
        if (pc.kind !== 'claim' || !sxCanGangFromDiscard(s, seat, pc.discard)) {
          throw new ProtocolError('不能杠这张牌');
        }
      } else if (action.claim === 'peng') {
        if (pc.kind !== 'claim' || !sxCanPeng(s, seat, pc.discard)) {
          throw new ProtocolError('不能碰这张牌');
        }
      } else if (action.claim === 'chi') {
        throw new ProtocolError('山西麻将不能吃牌');
      } else {
        throw new ProtocolError(`未知响应：${String(action.claim)}`);
      }
      pc.responses.push({ seat, claim: action.claim });
      if (pc.responses.length === pc.candidates.length) resolveSxClaims(s);
      break;
    }
    case 'exchange':
    case 'lack':
      throw new ProtocolError('山西麻将没有换三张/定缺阶段');
    default:
      throw new ProtocolError(`未知麻将动作：${JSON.stringify(action)}`);
  }
  return bump(s);
}

/** 单一自动决策入口（托管/机器人/超时共用；不自动碰/杠，required 模式自动报听）。 */
export function autoSxAction(session: MahjongSession, seat: number): MahjongAction {
  const rules = sxRulesOf(session.rules);
  if (session.state === 'claim') {
    const pc = session.pendingClaims;
    if (!pc || !pc.candidates.includes(seat)) throw new ProtocolError('当前没有可响应的窗口');
    const check = sxCheckHu(session, seat, pc.discard, false, pc.kind === 'rob');
    return check.ok ? { type: 'claim', claim: 'hu' } : { type: 'claim', claim: 'pass' };
  }
  if (session.state === 'play') {
    if (session.currentPlayer !== seat) throw new ProtocolError('不是你的回合');
    const player = session.players[seat]!;
    const tile = session.lastDraw?.tile;
    if (tile && sxCheckHu(session, seat, tile, true).ok) return { type: 'selfDrawHu' };
    if (player.declaredTing === true && tile) return { type: 'discard', tile: { ...tile } };
    const sorted = [...player.hand].sort((a, b) => tileType(a) - tileType(b));
    if (rules.tingMode === 'required' && player.declaredTing !== true) {
      const seen = new Set<number>();
      for (const t of sorted) {
        const type = tileType(t);
        if (seen.has(type)) continue;
        seen.add(type);
        if (sxCanDeclareTing(session, seat, t)) {
          return { type: 'declareTing', tile: { ...t } };
        }
      }
    }
    const pick = sorted[0];
    if (!pick) throw new ProtocolError('手牌为空，无法自动出牌');
    return { type: 'discard', tile: pick };
  }
  throw new ProtocolError(`当前状态 ${session.state} 没有自动动作`);
}

/** 窗口超时：响应默认过；出牌阶段执行自动决策。 */
export function timeoutSx(session: MahjongSession, random: () => number): MahjongSession {
  let s = session;
  if (s.state === 'claim') {
    while (s.state === 'claim') {
      const pc = s.pendingClaims;
      if (!pc) break;
      const seat = pc.candidates.find((x) => !pc.responses.some((r) => r.seat === x));
      if (seat === undefined) break;
      s = applySxAction(s, seat, { type: 'claim', claim: 'pass' }, random);
    }
    return s;
  }
  if (s.state === 'play') {
    return applySxAction(s, s.currentPlayer, autoSxAction(s, s.currentPlayer), random);
  }
  return s;
}
