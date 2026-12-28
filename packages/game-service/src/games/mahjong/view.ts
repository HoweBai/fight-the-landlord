/** 麻将视图投影（只给自己的手牌；牌墙/他人手牌/RNG 永不出站）。 */
import {
  countTiles,
  isHongzhongVariant,
  isXlchFlow,
  sortTiles,
  ermjRulesOf,
  sxRulesOf,
  tdhRulesOf,
  tileFromType,
  tileType,
  type MahjongClaimOption,
  type MahjongPlayerView,
  type Tile,
} from '@fight-the-landlord/protocol';
import type { MahjongSession, TingResult } from '@fight-the-landlord/shared';
import {
  activeSeats,
  canGangFromDiscard,
  canPeng,
  checkHu,
  effectiveMeldType,
  hzRulesOf,
  huHistoryOf,
  ERMJ_TILE_TYPES,
  ermjCanGangFromDiscard,
  ermjCanPeng,
  ermjCheckHu,
  ermjChiOptions,
  isForcedHu,
  isHued,
  isTing,
  lastHuOf,
  mustClearLack,
  sxCanDeclareTing,
  sxCanGangFromDiscard,
  sxCanPeng,
  sameErmjTile,
  sxCheckHu,
  sxGangWallOk,
  tdhCanGangFromDiscard,
  tdhCanPeng,
  tdhCheckHu,
  tdhChiOptions,
  tingResult,
  variantOf,
} from '@fight-the-landlord/shared';

function pendingSeats(session: MahjongSession): number[] {
  if (session.state === 'exchange') {
    return session.players.filter((p) => p.exchangePick.length === 0).map((p) => p.seat);
  }
  if (session.state === 'lack') {
    return session.players.filter((p) => p.lackSuit === null).map((p) => p.seat);
  }
  if (session.state === 'claim') {
    const pc = session.pendingClaims;
    if (!pc) return [];
    return pc.candidates.filter((s) => !pc.responses.some((r) => r.seat === s));
  }
  if (session.state === 'play') return [session.currentPlayer];
  return [];
}

interface SichuanTingCacheEntry {
  version: number;
  bySeat: Map<number, TingResult>;
  seats?: number[];
}

/**
 * 缓存契约：键 = session 对象 + session.version。所有会改变手牌/副露/定缺/规则的
 * 变更路径必须 bump version（生产 applyMahjongAction 统一 bump；loadSession 反序列化
 * 产生新对象自然 miss）；调用方不得在未 bump 的情况下原地改 session 后复用视图。
 */
const tingCaches = new WeakMap<MahjongSession, SichuanTingCacheEntry>();

function tingCacheFor(session: MahjongSession): SichuanTingCacheEntry {
  let entry = tingCaches.get(session);
  if (!entry || entry.version !== session.version) {
    entry = { version: session.version, bySeat: new Map() };
    tingCaches.set(session, entry);
  }
  return entry;
}

function cachedSichuanTing(session: MahjongSession, seat: number): TingResult {
  const entry = tingCacheFor(session);
  let result = entry.bySeat.get(seat);
  if (!result) {
    const player = session.players[seat]!;
    result = tingResult(player.hand, player.melds, player.lackSuit, session.rules);
    entry.bySeat.set(seat, result);
  }
  return result;
}

/** Batch 5：收集所有听牌座位。零作弊风险——只广播座位号。 */
function tingSeatsOf(session: MahjongSession): number[] {
  const variant = variantOf(session);
  if (variant !== 'tdh' && variant !== 'sx' && variant !== 'ermj') {
    const entry = tingCacheFor(session);
    if (entry.seats) return [...entry.seats];
    const xlch = isXlchFlow(variant);
    const out: number[] = [];
    for (const p of session.players) {
      if (!p || p.isOut) continue;
      if (xlch && isHued(p)) continue;
      if (p.lackSuit === null) continue;
      if (cachedSichuanTing(session, p.seat).tiles.length > 0) out.push(p.seat);
    }
    entry.seats = out;
    return [...out];
  }
  const out: number[] = [];
  for (const p of session.players) {
    if (!p || p.isOut) continue;
    if (variant === 'sx' && session.rules.sx?.tingMode === 'required') {
      if (p.declaredTing === true) out.push(p.seat);
      continue;
    }
    if (isTing(p.hand, p.melds, p.lackSuit, session.rules, session.ghostTypes ?? [])) out.push(p.seat);
  }
  return out;
}

function claimsForMeTdh(session: MahjongSession, seat: number): MahjongClaimOption[] {
  const player = session.players[seat];
  if (!player || player.isOut) return [];
  const rules = tdhRulesOf(session.rules);
  const out: MahjongClaimOption[] = [];
  const pc = session.pendingClaims;
  if (session.state === 'claim' && pc?.candidates.includes(seat)) {
    if (pc.responses.some((r) => r.seat === seat)) return [];
    const shoot = pc.kind === 'claim' && pc.gangShootSeq !== undefined;
    const hu = tdhCheckHu(session, seat, pc.discard, false, pc.kind === 'rob', shoot);
    if (hu.ok) out.push({ claim: 'hu', tile: { ...pc.discard }, fan: hu.score!.fan });
    if (pc.kind === 'claim') {
      if (tdhCanGangFromDiscard(session, seat, pc.discard)) {
        out.push({ claim: 'gang', tile: { ...pc.discard } });
      }
      if (tdhCanPeng(session, seat, pc.discard)) {
        out.push({ claim: 'peng', tile: { ...pc.discard } });
      }
      if (rules.allowChi && seat === (pc.fromSeat + 1) % (session.playerCount ?? 4)) {
        for (const tiles of tdhChiOptions(player.hand, pc.discard, session.ghostTypes ?? [])) {
          out.push({ claim: 'chi', tile: { ...pc.discard }, tiles: tiles.map((t) => ({ ...t })) });
        }
      }
    }
    out.push({ claim: 'pass' });
    return out;
  }
  if (session.state === 'play' && session.currentPlayer === seat) {
    const last = session.lastDraw?.tile;
    if (last) {
      const hu = tdhCheckHu(session, seat, last, true);
      if (hu.ok) out.push({ claim: 'hu', tile: { ...last }, fan: hu.score!.fan });
    }
    if (session.lastDraw?.seat === seat && session.wall.length > rules.drawWallLeft) {
      const ghosts = session.ghostTypes ?? [];
      const counts = countTiles(player.hand, 38).slice(0, 34);
      for (let type = 0; type < counts.length; type += 1) {
        if (ghosts.includes(type)) continue;
        if (counts[type] === 4) out.push({ claim: 'gang', tile: tileFromType(type) });
      }
      for (const meld of player.melds) {
        if (meld.kind !== 'peng') continue;
        const tile = meld.tiles[0]!;
        if (ghosts.includes(tileType(tile))) continue;
        if (player.hand.some((t) => t.s === tile.s && t.r === tile.r && !ghosts.includes(tileType(t)))) {
          out.push({ claim: 'gang', tile: { ...tile } });
        }
      }
    }
  }
  return out;
}

function claimsForMeSx(session: MahjongSession, seat: number): MahjongClaimOption[] {
  const player = session.players[seat];
  if (!player || player.isOut) return [];
  const rules = sxRulesOf(session.rules);
  const out: MahjongClaimOption[] = [];
  const pc = session.pendingClaims;
  if (session.state === 'claim' && pc?.candidates.includes(seat)) {
    if (pc.responses.some((r) => r.seat === seat)) return [];
    const hu = sxCheckHu(session, seat, pc.discard, false, pc.kind === 'rob');
    if (hu.ok) out.push({ claim: 'hu', tile: { ...pc.discard }, fan: hu.score!.fan });
    if (pc.kind === 'claim') {
      if (sxCanGangFromDiscard(session, seat, pc.discard)) {
        out.push({ claim: 'gang', tile: { ...pc.discard } });
      }
      if (sxCanPeng(session, seat, pc.discard)) {
        out.push({ claim: 'peng', tile: { ...pc.discard } });
      }
    }
    out.push({ claim: 'pass' });
    return out;
  }
  if (session.state === 'play' && session.currentPlayer === seat) {
    const last = session.lastDraw?.tile;
    if (last) {
      const hu = sxCheckHu(session, seat, last, true);
      if (hu.ok) out.push({ claim: 'hu', tile: { ...last }, fan: hu.score!.fan });
    }
    if (
      session.lastDraw?.seat === seat &&
      player.declaredTing !== true &&
      sxGangWallOk(session, rules)
    ) {
      const counts = countTiles(player.hand, 34);
      for (let type = 0; type < counts.length; type += 1) {
        if (counts[type] === 4) out.push({ claim: 'gang', tile: tileFromType(type) });
      }
      for (const meld of player.melds) {
        if (meld.kind !== 'peng') continue;
        const tile = meld.tiles[0]!;
        if (player.hand.some((t) => t.s === tile.s && t.r === tile.r)) {
          out.push({ claim: 'gang', tile: { ...tile } });
        }
      }
    }
  }
  return out;
}

function declareTingTilesFor(session: MahjongSession, seat: number): Tile[] | undefined {
  if (variantOf(session) !== 'sx') return undefined;
  const rules = sxRulesOf(session.rules);
  if (rules.tingMode !== 'required') return undefined;
  if (session.state !== 'play' || session.currentPlayer !== seat) return undefined;
  const player = session.players[seat];
  if (!player || player.isOut || player.declaredTing === true) return undefined;
  const seen = new Set<number>();
  const out: Tile[] = [];
  for (const t of sortTiles(player.hand)) {
    const type = tileType(t);
    if (seen.has(type)) continue;
    seen.add(type);
    if (sxCanDeclareTing(session, seat, t)) out.push({ ...t });
  }
  return out.length > 0 ? out : undefined;
}

function claimsForMeErmj(session: MahjongSession, seat: number): MahjongClaimOption[] {
  const player = session.players[seat];
  if (!player || player.isOut) return [];
  const rules = ermjRulesOf(session.rules);
  const out: MahjongClaimOption[] = [];
  const pc = session.pendingClaims;
  if (session.state === 'claim' && pc?.candidates.includes(seat)) {
    if (pc.responses.some((r) => r.seat === seat)) return [];
    const hu = ermjCheckHu(session, seat, pc.discard, false, pc.kind === 'rob');
    if (hu.ok) out.push({ claim: 'hu', tile: { ...pc.discard }, fan: hu.score!.cappedFan });
    if (pc.kind === 'claim') {
      if (ermjCanGangFromDiscard(session, seat, pc.discard)) {
        out.push({ claim: 'gang', tile: { ...pc.discard } });
      }
      if (ermjCanPeng(session, seat, pc.discard)) {
        out.push({ claim: 'peng', tile: { ...pc.discard } });
      }
      if (rules.allowChi) {
        for (const tiles of ermjChiOptions(player.hand, pc.discard)) {
          out.push({ claim: 'chi', tile: { ...pc.discard }, tiles: tiles.map((t) => ({ ...t })) });
        }
      }
    }
    out.push({ claim: 'pass' });
    return out;
  }
  if (session.state === 'play' && session.currentPlayer === seat) {
    const last = session.lastDraw?.seat === seat ? session.lastDraw.tile : undefined;
    if (last) {
      const hu = ermjCheckHu(session, seat, last, true);
      if (hu.ok) out.push({ claim: 'hu', tile: { ...last }, fan: hu.score!.cappedFan });
    }
    if (session.lastDraw?.seat === seat && session.wall.length > rules.drawWallLeft) {
      for (const type of ERMJ_TILE_TYPES) {
        const count = player.hand.filter((t) => tileType(t) === type).length;
        if (count === 4) out.push({ claim: 'gang', tile: tileFromType(type) });
      }
      for (const meld of player.melds) {
        if (meld.kind !== 'peng' || !meld.tiles[0]) continue;
        if (player.hand.some((t) => sameErmjTile(t, meld.tiles[0]!))) {
          out.push({ claim: 'gang', tile: { ...meld.tiles[0] } });
        }
      }
    }
  }
  return out;
}

function claimsForMe(session: MahjongSession, seat: number): MahjongClaimOption[] {
  if (variantOf(session) === 'sx') return claimsForMeSx(session, seat);
  if (variantOf(session) === 'tdh') return claimsForMeTdh(session, seat);
  if (variantOf(session) === 'ermj') return claimsForMeErmj(session, seat);
  const player = session.players[seat];
  if (!player || player.isOut) return [];
  const out: MahjongClaimOption[] = [];
  const pc = session.pendingClaims;
  if (session.state === 'claim' && pc?.candidates.includes(seat)) {
    if (pc.responses.some((r) => r.seat === seat)) return [];
    const hu = checkHu(
      session,
      seat,
      pc.discard,
      false,
      pc.kind === 'rob',
      pc.kind === 'claim' && pc.gangShootSeq !== undefined,
    );
    if (hu.ok) out.push({ claim: 'hu', tile: pc.discard, fan: hu.score!.fan });
    if (pc.kind === 'claim') {
      if (canGangFromDiscard(session, seat, pc.discard)) out.push({ claim: 'gang', tile: pc.discard });
      if (canPeng(session, seat, pc.discard)) out.push({ claim: 'peng', tile: pc.discard });
    }
    if (!isForcedHu(session, seat, pc.discard)) out.push({ claim: 'pass' });
    return out;
  }
  if (session.state === 'play' && session.currentPlayer === seat) {
    // 血流已胡者只能摸一打一：可自摸胡，但不能再暗杠（仍可弯杠，见下方 peng 分支）。
    // 服务端在 actions 层同样拒绝，这里过滤是为了不给死按钮（T6 报告 concern #1）。
    const huedXlch = isXlchFlow(variantOf(session)) && isHued(player);
    const last = session.lastDraw?.seat === seat ? session.lastDraw.tile : undefined;
    if (last) {
      const hu = checkHu(session, seat, last, true);
      if (hu.ok) out.push({ claim: 'hu', tile: last, fan: hu.score!.fan });
    }
    const hzRules =
      isHongzhongVariant(variantOf(session)) ? hzRulesOf(session.rules) : null;
    if (!huedXlch) {
      const counts = countTiles(player.hand, 34);
      for (let type = 0; type < 27; type += 1) {
        if (counts[type] === 4) {
          const tile = tileFromType(type);
          // 缺门牌不能杠（与 canPeng/canMeldedGang 同一条规则）。
          if (tile.s !== player.lackSuit) out.push({ claim: 'gang', tile });
        }
      }
      if (hzRules && hzRules.hongzhong.meldable && counts[31] === 4) {
        out.push({ claim: 'gang', tile: tileFromType(31) });
      }
    }
    const seenGangTypes = new Set<number>();
    for (let i = player.melds.length - 1; i >= 0; i -= 1) {
      const meld = player.melds[i]!;
      if (meld.kind !== 'peng') continue;
      const et = effectiveMeldType(meld);
      if (!((et >= 0 && et <= 26) || (et === 31 && hzRules !== null))) continue;
      if (et === 31 && !hzRules!.hongzhong.meldable) continue;
      if (seenGangTypes.has(et)) continue;
      seenGangTypes.add(et);
      const tile = tileFromType(et);
      if (player.hand.some((t) => t.s === tile.s && t.r === tile.r)) {
        out.push({ claim: 'gang', tile });
      }
    }
  }
  return out;
}

function pendingScoreChanges(session: MahjongSession): Array<{ seat: number; delta: number }> {
  const deltas: number[] = new Array<number>(session.players.length).fill(0);
  for (const e of session.scoreEvents) {
    if (e.kind !== 'gang') continue;
    for (const p of e.payers) {
      deltas[p.seat] -= p.amount;
      deltas[e.seat] += p.amount;
    }
  }
  return deltas.map((delta, seat) => ({ seat, delta })).filter((x) => x.delta !== 0);
}

export function buildMahjongView(session: MahjongSession, seat: number): MahjongPlayerView {
  const player = session.players[seat];
  if (!player) throw new Error(`mahjong view: seat ${seat} missing`);
  const variant = variantOf(session);
  const hued = isHued(player);
  const mustDiscardSuit = mustClearLack(player) ? player.lackSuit : null;
  const ting =
    variant === 'tdh' || variant === 'sx' || variant === 'ermj'
      ? hued
        ? undefined
        : tingResult(player.hand, player.melds, null, session.rules, session.ghostTypes ?? [])
      : player.lackSuit === null || (isXlchFlow(variant) && hued)
        ? undefined
        : cachedSichuanTing(session, seat);
  // 血流可多次胡：全量历史（by-seat 分块，不保证全局时序）；旧会话回落 hu 单条。
  const huInfos = session.players.flatMap((p) => huHistoryOf(p));
  // xlch：胡后不退场 ⇒ 已胡即亮；xzdd 保持「退场 + 已胡」（现状）。
  const revealedHands = session.players
    .filter((p) => (isXlchFlow(variant) ? isHued(p) : p.isOut && isHued(p)))
    .map((p) => ({ seat: p.seat, tiles: sortTiles([...p.hand]), huTile: lastHuOf(p)!.tile }));
  // D21 信息边界：刚摸到的牌只进本人视图（play 阶段当前行动者）。
  const lastDrawTile =
    session.state === 'play' && session.currentPlayer === seat && session.lastDraw?.seat === seat
      ? session.lastDraw.tile
      : undefined;
  // v21：换三张结果仅在 lack 阶段给本人；逐张拷贝避免共享 session 对象。
  const exchangePicks =
    session.state === 'lack' && session.exchangeResult ? session.exchangeResult.picks[seat] : undefined;
  const exchangeResult =
    session.state === 'lack' && session.exchangeResult && exchangePicks
      ? {
          direction: session.exchangeResult.direction,
          myPick: exchangePicks.map((t) => ({ ...t })),
        }
      : undefined;
  const declareTingTiles = declareTingTilesFor(session, seat);
  return {
    roomCode: session.roomCode,
    gameType: 'mahjong',
    playerCount: session.playerCount as 2 | 4,
    variant,
    version: session.version,
    state: session.state,
    baseScore: session.baseScore,
    seat,
    hand: [...player.hand],
    cardCounts: session.players.map((p) => p.hand.length),
    trustees: session.players.map((p) => p.trustee),
    currentPlayer: session.currentPlayer,
    recentActions: [],
    turnDeadlineAt: session.turnDeadlineAt,
    activeSeats: pendingSeats(session),
    tingSeats: tingSeatsOf(session),
    dealerSeat: session.dealerSeat,
    wallCount: session.wall.length,
    lackSuits: session.players.map((p) => p.lackSuit),
    melds: session.players.map((p) =>
      p.melds.map((m) => ({
        ...m,
        tiles: [...m.tiles],
        ...(m.claimedTile ? { claimedTile: { ...m.claimedTile } } : {}),
      })),
    ),
    discards: session.players.map((p) => [...p.discards]),
    isOut: session.players.map((p) => p.isOut),
    huInfos,
    claimsForMe: claimsForMe(session, seat),
    mustDiscardSuit,
    ...(ting === undefined
      ? {}
      : {
          tingTiles: ting.tiles.map((tile) => ({ ...tile })),
          maxFanForMe: ting.maxFan,
        }),
    mahjongRules: session.rules,
    pendingScoreChanges: pendingScoreChanges(session),
    revealedHands,
    windowId: session.windowId,
    ...(lastDrawTile === undefined ? {} : { lastDrawTile }),
    ...(exchangeResult === undefined ? {} : { exchangeResult }),
    ...(variant === 'sx'
      ? {
          declaredTing: session.players.map((p) => p.declaredTing === true),
          ...(declareTingTiles === undefined ? {} : { declareTingTiles }),
        }
      : {}),
    ...(session.ghostTypes && session.ghostTypes.length > 0
      ? { ghostTypes: [...session.ghostTypes] }
      : {}),
    ...(session.ghostIndicator === undefined ? {} : { ghostIndicator: { ...session.ghostIndicator } }),
    ...(session.state === 'ended' && session.maResult !== undefined
      ? { maResult: session.maResult }
      : {}),
  };
}

export function buildAllMahjongViews(session: MahjongSession): MahjongPlayerView[] {
  return session.players.map((p) => buildMahjongView(session, p.seat));
}

export { activeSeats };
