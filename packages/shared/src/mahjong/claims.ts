/** 响应窗口候选/胡牌合法性（服务端唯一裁决）。 */
import {
  isHongzhongVariant,
  isXlchFlow,
  tileType,
  type HzRulesConfig,
  type MahjongMeldView,
  type Tile,
} from '@fight-the-landlord/protocol';
import { isHued, variantOf, type MahjongPlayer, type MahjongSession } from './session';
import { canMeldedGang, hasLackTiles } from './lack';
import { huDecompositions } from './hu';
import { hzRulesOf, huWildcardOptionsOf, isWildcardTile } from './wildcard';
import { scoreDecomps, type ScoreResult } from './scoring';
import { EMPTY_HU_CONTEXT, type HuContext } from './features';
import { tdhCanGangFromDiscard, tdhCanPeng, tdhCheckHu, tdhClaimCandidatesFor } from './tdh';
import { ermjCanGangFromDiscard, ermjCanPeng, ermjCheckHu, ermjClaimCandidatesFor } from './ermj/claims';
import {
  sxCanGangFromDiscard,
  sxCanPeng,
  sxCheckHu,
  sxClaimCandidatesFor,
} from './sx/claims';

/** D13 双门控：仅红中变体 + chengdu_hz 规则启用红中语义。 */
function sessionHzRules(session: MahjongSession): HzRulesConfig | null {
  if (!isHongzhongVariant(variantOf(session))) return null;
  return hzRulesOf(session.rules);
}

export function activeSeats(session: MahjongSession): number[] {
  return session.players.filter((p) => !p.isOut).map((p) => p.seat);
}

export function nextActiveSeat(session: MahjongSession, from: number): number {
  for (let step = 1; step <= 4; step += 1) {
    const seat = (from + step) % 4;
    if (!session.players[seat]?.isOut) return seat;
  }
  return -1;
}

export function meldsOf(player: MahjongPlayer): MahjongMeldView[] {
  return player.melds;
}

export function huContext(
  session: MahjongSession,
  seat: number,
  selfDraw: boolean,
  robbingKong = false,
  /** 杠上炮的**显式事实**（弃牌来自杠后补牌）；抢杠窗口必须传 false。 */
  shootAfterKong = false,
): HuContext {
  const last = session.lastDraw;
  const players = session.players ?? [];
  const discardCount =
    typeof session.discardCount === 'number'
      ? session.discardCount
      : players.reduce((n, p) => n + (p.discards?.length ?? 0), 0);
  const anyGang = (session.scoreEvents ?? []).some((e) => e.kind === 'gang');
  const anyHu = players.some((p) => isHued(p));
  const dealer = session.dealerSeat;
  const tianHu =
    selfDraw &&
    discardCount === 0 &&
    dealer !== undefined &&
    seat === dealer &&
    !anyGang &&
    !anyHu &&
    last?.fromKong !== true;
  const diHu =
    !selfDraw &&
    !robbingKong &&
    discardCount === 1 &&
    dealer !== undefined &&
    seat !== dealer &&
    session.lastDiscard?.seat === dealer &&
    !anyGang &&
    !anyHu;
  return {
    ...EMPTY_HU_CONTEXT,
    selfDraw,
    winAfterKong: selfDraw && last?.seat === seat && last.fromKong === true,
    shootAfterKong:
      !selfDraw &&
      !robbingKong &&
      (shootAfterKong || (last?.fromKong === true && last.seat !== seat)),
    robbingKong,
    underTheSea: session.wall.length === 0,
    lastFour: session.wall.length <= 4,
    tianHu,
    diHu,
  };
}

export interface HuCheck {
  ok: boolean;
  score?: ScoreResult;
}

/**
 * 该座位用 `tile` 能否胡；`selfDraw` 时 hand 已含 tile。
 *
 * 仍**只拒绝 `isOut`**：xlch 已胡者不退场（多次胡），必须继续可胡（§4.3.3/D9）；
 * xzdd 的已胡者本就 `isOut`。碰/直杠的已胡者门控见 `canPeng`/`canGangFromDiscard`。
 */
export function checkHu(
  session: MahjongSession,
  seat: number,
  tile: Tile,
  selfDraw: boolean,
  robbingKong = false,
  shootAfterKong = false,
): HuCheck {
  if (variantOf(session) === 'tdh') return tdhCheckHu(session, seat, tile, selfDraw, robbingKong, shootAfterKong) as unknown as HuCheck;
  if (variantOf(session) === 'ermj') return ermjCheckHu(session, seat, tile, selfDraw, robbingKong, shootAfterKong) as unknown as HuCheck;
  if (variantOf(session) === 'sx') return sxCheckHu(session, seat, tile, selfDraw, robbingKong) as unknown as HuCheck;
  const player = session.players[seat];
  if (!player || player.isOut) return { ok: false };
  if (tile.s === player.lackSuit) return { ok: false };
  const hz = sessionHzRules(session);
  if (hz && isWildcardTile(tile, session.rules)) {
    if (!hz.wildcard.asWinningTile) return { ok: false };
    if (!selfDraw && !robbingKong && !hz.hongzhong.discardHuable) return { ok: false };
  }
  const hand = selfDraw ? player.hand : [...player.hand, tile];
  const decomps = huDecompositions(
    hand,
    player.melds,
    player.lackSuit!,
    huWildcardOptionsOf(session.rules),
  );
  if (decomps.length === 0) return { ok: false };
  const score = scoreDecomps(decomps, {
    hand,
    melds: player.melds,
    winningTile: tile,
    context: huContext(session, seat, selfDraw, robbingKong, shootAfterKong),
    rules: session.rules,
  });
  if (score.fan < session.rules.minFanToHu) return { ok: false };
  if (!selfDraw && !robbingKong) {
    const passed = player.passedHu.find((p) => p.tile === tileType(tile));
    if (passed) {
      if (session.rules.passHuMode === 'sameTile') return { ok: false };
      if (session.rules.passHuMode === 'sameTileOrHigherFan' && score.fan <= passed.fan) {
        return { ok: false };
      }
    }
  }
  return { ok: true, score };
}

/**
 * xlch 已胡者只能胡/过（§4.3.3/D9）：手牌冻结，碰/直杠一律不可；
 * 弯杠（addedGang）仍允许，在 actions 层单独判定。xzdd 的已胡者本就 `isOut`。
 */
function huedInXlch(session: MahjongSession, player: MahjongPlayer): boolean {
  return isXlchFlow(variantOf(session)) && isHued(player);
}


/** hz + useInClaims：红中可替非缺门非红中数牌补足碰/直杠需求（天然同型优先）。 */
function canWildcardClaim(
  session: MahjongSession,
  player: MahjongPlayer,
  tile: Tile,
  need: number,
): boolean {
  const hz = sessionHzRules(session);
  if (!hz || !hz.wildcard.useInClaims) return false;
  if (tile.s > 2 || isWildcardTile(tile, session.rules)) return false;
  if (tile.s === player.lackSuit) return false;
  const natural = player.hand.filter((t) => t.s === tile.s && t.r === tile.r).length;
  const wild = player.hand.filter((t) => isWildcardTile(t, session.rules)).length;
  return natural + wild >= need;
}

export function canPeng(session: MahjongSession, seat: number, tile: Tile): boolean {
  if (variantOf(session) === 'tdh') return tdhCanPeng(session, seat, tile);
  if (variantOf(session) === 'ermj') return ermjCanPeng(session, seat, tile);
  if (variantOf(session) === 'sx') return sxCanPeng(session, seat, tile);
  const player = session.players[seat];
  if (!player || player.isOut) return false;
  if (huedInXlch(session, player)) return false;
  if (tile.s === player.lackSuit) return false;
  const hz = sessionHzRules(session);
  if (
    hz &&
    isWildcardTile(tile, session.rules) &&
    !(hz.hongzhong.discardMeldable && hz.hongzhong.meldable)
  ) {
    return false;
  }
  if (canWildcardClaim(session, player, tile, 2)) return true;
  return player.hand.filter((t) => t.s === tile.s && t.r === tile.r).length >= 2;
}

export function canGangFromDiscard(session: MahjongSession, seat: number, tile: Tile): boolean {
  if (variantOf(session) === 'tdh') return tdhCanGangFromDiscard(session, seat, tile);
  if (variantOf(session) === 'ermj') return ermjCanGangFromDiscard(session, seat, tile);
  if (variantOf(session) === 'sx') return sxCanGangFromDiscard(session, seat, tile);
  const player = session.players[seat];
  if (!player || player.isOut) return false;
  if (huedInXlch(session, player)) return false;
  const hz = sessionHzRules(session);
  if (
    hz &&
    isWildcardTile(tile, session.rules) &&
    !(hz.hongzhong.discardMeldable && hz.hongzhong.meldable)
  ) {
    return false;
  }
  if (canWildcardClaim(session, player, tile, 3)) return true;
  return canMeldedGang(player.hand, player.lackSuit!, tile);
}

/**
 * 窗口候选：胡优先；非抢杠窗口才可杠/碰。
 *
 * xlch 已胡者仍经胡分支进入候选；碰/直杠分支被 `canPeng`/`canGangFromDiscard`
 * 的已胡者门控自然过滤 ⇒ 已胡者只会以「胡/过」出现。
 */
export function claimCandidates(session: MahjongSession): number[] {
  const pc = session.pendingClaims;
  if (!pc) return [];
  if (variantOf(session) === 'tdh') return tdhClaimCandidatesFor(session, pc.kind, pc.discard, pc.fromSeat);
  if (variantOf(session) === 'ermj') return ermjClaimCandidatesFor(session, pc.kind, pc.discard, pc.fromSeat);
  if (variantOf(session) === 'sx') return sxClaimCandidatesFor(session, pc.kind, pc.discard, pc.fromSeat);
  const out: number[] = [];
  for (const seat of activeSeats(session)) {
    if (seat === pc.fromSeat) continue;
    if (
      checkHu(
        session,
        seat,
        pc.discard,
        false,
        pc.kind === 'rob',
        pc.kind === 'claim' && pc.gangShootSeq !== undefined,
      ).ok
    ) {
      out.push(seat);
      continue;
    }
    if (pc.kind === 'claim' && canGangFromDiscard(session, seat, pc.discard)) {
      out.push(seat);
      continue;
    }
    if (pc.kind === 'claim' && canPeng(session, seat, pc.discard)) out.push(seat);
  }
  return out;
}

/** 最后四张必胡：走 `checkHu` ⇒ 对 xlch 已胡者同样生效（§4.3.3）。 */
export function isForcedHu(session: MahjongSession, seat: number, tile: Tile): boolean {
  if (variantOf(session) === 'tdh') return false;
  if (variantOf(session) === 'sx') return false;
  if (variantOf(session) === 'ermj') return false;
  const pc = session.pendingClaims;
  return (
    session.rules.lastFourForcedHu &&
    session.wall.length <= 4 &&
    checkHu(
      session,
      seat,
      tile,
      false,
      pc?.kind === 'rob',
      pc?.kind === 'claim' && pc.gangShootSeq !== undefined,
    ).ok
  );
}

/** 有缺门牌的玩家不能碰/杠（lookup 用）。 */
export function mustClearLack(player: MahjongPlayer): boolean {
  return player.lackSuit !== null && hasLackTiles(player.hand, player.lackSuit);
}
