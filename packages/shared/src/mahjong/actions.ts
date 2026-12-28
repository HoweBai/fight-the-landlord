/**
 * 麻将所有动作的状态机（纯函数）。
 *
 * 结算只产出**未截断**的事件账/净额；余额截断在 room-service 的 computeSettlement。
 * 版本号在每个成功动作 +1；窗口 id 在同一窗口内稳定（claim/rob/exchange/lack）。
 */
import {
  MAHJONG_SUIT_NAMES,
  isHongzhongVariant,
  isRedDragon,
  isXlchFlow,
  ProtocolError,
  tileType,
  type HzRulesConfig,
  type MahjongAction,
  type MahjongHuInfo,
  type MahjongMeldView,
  type MahjongScoreEvent,
  type MahjongSuit,
  type Tile,
} from '@fight-the-landlord/protocol';
import { effectiveMeldType, hzRulesOf, isWildcardTile, wildcardTileOf } from './wildcard';
import { huHistoryOf, isHued, variantOf, type MahjongSession } from './session';
import {
  autoExchangePick,
  exchangeDirectionFor,
  exchangeHands,
  validateExchangePick,
} from './exchange';
import {
  autoLackSuit,
  canDiscardWithRules,
  hasLackTiles,
  removeTile,
  validateLackSuit,
} from './lack';
import {
  makeAddedGang,
  makeConcealedGang,
  makeMeldedGang,
  makePeng,
  type MeldWildcardOptions,
} from './meld';
import {
  activeSeats,
  canGangFromDiscard,
  canPeng,
  checkHu,
  claimCandidates,
  isForcedHu,
  nextActiveSeat,
} from './claims';
import type { ScoreResult } from './scoring';
import { applyTdhAction, autoTdhAction, timeoutTdh } from './tdh';
import { applyErmjAction, autoErmjAction, timeoutErmj } from './ermj/actions';
import { applySxAction, autoSxAction, timeoutSx } from './sx';

function sessionHzRules(s: MahjongSession): HzRulesConfig | null {
  if (!isHongzhongVariant(variantOf(s))) return null;
  return hzRulesOf(s.rules);
}

function claimMeldOptions(s: MahjongSession): MeldWildcardOptions | undefined {
  const hz = sessionHzRules(s);
  if (!hz) return undefined;
  const wildcard = wildcardTileOf(s.rules);
  if (!wildcard) return undefined;
  const redDragonMeld = hz.hongzhong.discardMeldable && hz.hongzhong.meldable;
  if (!hz.wildcard.useInClaims && !redDragonMeld) return undefined;
  return { wildcard, useInClaims: hz.wildcard.useInClaims, redDragonMeld };
}

function cloneSession(s: MahjongSession): MahjongSession {
  return {
    ...s,
    wall: [...s.wall],
    players: s.players.map((p) => ({
      ...p,
      hand: [...p.hand],
      melds: p.melds.map((m) => ({
        ...m,
        tiles: [...m.tiles],
        ...(m.claimedTile ? { claimedTile: { ...m.claimedTile } } : {}),
      })),
      discards: [...p.discards],
      // 深拷 huHistory（每条新对象）；旧会话无字段时经 helper 回退 hu。
      huHistory: huHistoryOf(p).map((h) => ({ ...h })),
      exchangePick: [...p.exchangePick],
      passedHu: [...p.passedHu],
    })),
    scoreEvents: [...s.scoreEvents],
    ...(s.exchangeResult
      ? {
          exchangeResult: {
            direction: s.exchangeResult.direction,
            picks: s.exchangeResult.picks.map((p) => p.map((t) => ({ ...t }))),
          },
        }
      : {}),
    pendingClaims: s.pendingClaims
      ? {
          ...s.pendingClaims,
          candidates: [...s.pendingClaims.candidates],
          responses: [...s.pendingClaims.responses],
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

function nextTurn(s: MahjongSession, seat: number): void {
  s.state = 'play';
  s.currentPlayer = seat;
  s.windowSeq += 1;
  s.windowId = `turn:${s.windowSeq}`;
  s.pendingClaims = null;
  s.lastDiscard = null;
}

function finish(
  s: MahjongSession,
  reason: 'threeWinners' | 'wallEmpty' | 'wallEmptyWithHu' | 'win',
): void {
  s.state = 'ended';
  s.endReason = reason;
  // 赢家按「胡过」判：xlch 的已胡者不退场（isOut 恒 false），不能再用 isOut。
  s.winnerSeats = s.players.filter((p) => isHued(p)).map((p) => p.seat);
  // 荒庄 = 无赢家。
  s.liuju = s.winnerSeats.length === 0;
  s.windowSeq += 1;
  s.windowId = 'ended';
  s.pendingClaims = null;
}

/**
 * 本局是否已产生赢家：xlch 看「胡过」（已胡者不退场，isOut 恒 false）；
 * xzdd 看「退场」（胡即退场，语义与旧实现一致）。
 * 所有 `finish` 调用点用它决定 `wallEmpty` vs `wallEmptyWithHu`。
 */
function hasWinners(s: MahjongSession): boolean {
  return isXlchFlow(variantOf(s))
    ? s.players.some((p) => isHued(p))
    : s.players.some((p) => p.isOut);
}

function checkFinished(s: MahjongSession): boolean {
  // 血流成河只有墙空结束（已胡者不退场，不存在三家胡）。
  if (isXlchFlow(variantOf(s))) {
    if (s.wall.length === 0) {
      finish(s, hasWinners(s) ? 'wallEmptyWithHu' : 'wallEmpty');
      return true;
    }
    return false;
  }
  if (s.players.filter((p) => p.isOut).length >= 3) {
    finish(s, 'threeWinners');
    return true;
  }
  if (s.wall.length === 0) {
    finish(s, hasWinners(s) ? 'wallEmptyWithHu' : 'wallEmpty');
    return true;
  }
  return false;
}

function drawFor(s: MahjongSession, seat: number, fromKong: boolean): void {
  const next = s.wall.shift();
  if (!next) {
    finish(s, hasWinners(s) ? 'wallEmptyWithHu' : 'wallEmpty');
    return;
  }
  const player = s.players[seat]!;
  player.hand.push(next);
  // 过水锁：自己摸牌后解除（含杠后补牌；§3/§5.2）。放在强胡检查之前。
  player.passedHu = [];
  s.lastDraw = { seat, tile: next, fromKong };
  nextTurn(s, seat);
  // 最后 4 张能胡必胡：自摸自动胡。
  if (s.rules.lastFourForcedHu && s.wall.length <= 4) {
    const check = checkHu(s, seat, next, true);
    if (check.ok) {
      applySelfDrawHu(s, seat, check.score!);
    }
  }
}

function advanceAfterDiscard(s: MahjongSession, fromSeat: number): void {
  if (checkFinished(s)) return;
  const next = nextActiveSeat(s, fromSeat);
  if (next < 0) {
    finish(s, 'threeWinners');
    return;
  }
  drawFor(s, next, false);
}

function openClaimWindow(
  s: MahjongSession,
  kind: 'claim' | 'rob',
  discard: Tile,
  fromSeat: number,
  candidates: number[],
  gangMeldIndex?: number,
): void {
  s.windowSeq += 1;
  s.windowId = `${kind}:${s.windowSeq}`;
  s.state = 'claim';
  // 抢杠窗口不继承「上一次杠后补牌」的 lastDraw（否则抢杠胡会被再算一次杠上炮）。
  if (kind === 'rob') s.lastDraw = null;
  s.pendingClaims = {
    kind,
    discard,
    fromSeat,
    candidates,
    responses: [],
    fanBySeat: {},
    ...(gangMeldIndex === undefined ? {} : { gangMeldIndex }),
  };
}

function gangPayers(s: MahjongSession, seat: number, kind: 'melded' | 'added' | 'concealed', fromSeat?: number): Array<{ seat: number; amount: number }> {
  const others = activeSeats(s).filter((x) => x !== seat);
  const unit = s.baseScore;
  if (kind === 'melded') {
    if (fromSeat === undefined) throw new ProtocolError('直杠缺少点杠者');
    if (s.rules.directGangMode === 'contract') return [{ seat: fromSeat, amount: 2 * unit }];
    return [
      { seat: fromSeat, amount: 2 * unit },
      ...others.filter((x) => x !== fromSeat).map((x) => ({ seat: x, amount: unit })),
    ];
  }
  if (kind === 'added') return others.map((x) => ({ seat: x, amount: unit }));
  return others.map((x) => ({ seat: x, amount: 2 * unit }));
}

function addGangEvent(
  s: MahjongSession,
  seat: number,
  kind: 'melded' | 'added' | 'concealed',
  tile: Tile,
  fromSeat?: number,
): void {
  s.scoreEvents.push({
    kind: 'gang',
    seq: nextSeq(s),
    seat,
    gang: kind,
    tile,
    payers: gangPayers(s, seat, kind, fromSeat),
  });
}

function addHuEvent(
  s: MahjongSession,
  seat: number,
  fromSeat: number | null,
  score: ScoreResult,
): void {
  const payers =
    fromSeat === null
      ? activeSeats(s).filter((x) => x !== seat)
      : [fromSeat];
  const per = score.multiplier * s.baseScore + score.selfDrawBonusBase * s.baseScore;
  s.scoreEvents.push({
    kind: 'hu',
    seq: nextSeq(s),
    seat,
    fromSeat,
    fan: score.fan,
    multiplier: score.multiplier,
    payers: payers.map((x) => ({ seat: x, amount: per })),
    items: score.items,
  });
}

/**
 * 记一次胡牌与牌的物理归属（spec §4.3.2 矩阵）。
 *
 * xzdd 路径**逐字保留**旧行为：自摸保留第 14 张、点炮/抢杠把牌加入赢家手牌、
 * 胡即退场（多响时每个赢家都会尝试删来源弃牌——既有行为，L-2 登记、不在本任务修复）。
 *
 * xlch 路径：自摸移出 `lastDraw.tile`（回到冻结张数）；点炮/抢杠**不加入**赢家手牌，
 * 来源移除只由**第一个赢家**执行（`firstWinner`，不复用 `tileFromHand` 的旧语义）；
 * 胡不置 `isOut`。两种变体都同时 push `huHistory` 并更新 `hu`（= 最后一条的镜像）。
 */
function markHu(
  s: MahjongSession,
  seat: number,
  fromSeat: number | null,
  tile: Tile,
  score: ScoreResult,
  tileFromHand: boolean,
  firstWinner: boolean,
): void {
  const player = s.players[seat]!;
  if (isXlchFlow(variantOf(s))) {
    if (fromSeat === null) {
      // 自摸：移出刚摸到的牌。
      player.hand = removeTile(player.hand, tile);
    } else if (firstWinner) {
      // 点炮/抢杠：只有第一个赢家实际移除来源牌；后续赢家 no-op。
      const source = s.players[fromSeat]!;
      if (tileFromHand) {
        source.hand = removeTile(source.hand, tile);
      } else {
        const idx = source.discards.map((t) => tileType(t)).lastIndexOf(tileType(tile));
        if (idx >= 0) source.discards.splice(idx, 1);
      }
    }
  } else {
    if (fromSeat !== null) {
      const source = s.players[fromSeat]!;
      if (tileFromHand) {
        source.hand = removeTile(source.hand, tile);
      } else {
        const idx = source.discards.map((t) => tileType(t)).lastIndexOf(tileType(tile));
        if (idx >= 0) source.discards.splice(idx, 1);
      }
      player.hand.push(tile);
    }
    player.isOut = true;
  }
  const info: MahjongHuInfo = {
    seat,
    fromSeat,
    tile,
    fan: score.fan,
    multiplier: score.multiplier,
    items: score.items,
    selfDraw: fromSeat === null,
  };
  player.huHistory.push(info);
  // 兼容镜像：替换对象（不原地 mutate `hu`），cloneSession 依赖该约定。
  player.hu = info;
  addHuEvent(s, seat, fromSeat, score);
}

function applySelfDrawHu(s: MahjongSession, seat: number, score: ScoreResult): void {
  const tile = s.lastDraw?.tile;
  if (!tile) throw new ProtocolError('自摸缺少摸牌记录');
  markHu(s, seat, null, tile, score, true, true);
  if (checkFinished(s)) return;
  const next = nextActiveSeat(s, seat);
  if (next < 0) {
    finish(s, 'threeWinners');
    return;
  }
  drawFor(s, next, false);
}

/**
 * 杠上炮：把**指定杠事件**已收的杠分转给胡牌者（`gangTransfer`）。
 *
 * - `toEachWinner`：每个赢家各收**全额**杠分（一炮多响时杠家分别付；差额由后续截断兜底）；
 * - `split`：杠分均分给赢家，余数按座位升序；
 * - `none`：退回原付款人（reason=`shootAfterGang`）。
 * 同一笔杠分只生成一组转移/退回（`gangShootSeq` 每个弃牌窗口只指向一次杠）。
 */
function applyGangShoot(s: MahjongSession, seq: number, winners: readonly number[]): void {
  const gang = s.scoreEvents.find(
    (e): e is Extract<MahjongScoreEvent, { kind: 'gang' }> => e.kind === 'gang' && e.seq === seq,
  );
  if (!gang) throw new ProtocolError(`杠上炮引用的杠事件不存在：${seq}`);
  const total = gang.payers.reduce((acc, p) => acc + p.amount, 0);
  const sorted = [...winners].sort((a, b) => a - b);
  if (s.rules.gangTransfer === 'none') {
    s.scoreEvents.push({
      kind: 'refund',
      seq: nextSeq(s),
      ref: seq,
      fromSeat: gang.seat,
      toSeats: gang.payers.map((p) => ({ seat: p.seat, amount: p.amount })),
      reason: 'shootAfterGang',
    });
    return;
  }
  if (s.rules.gangTransfer === 'toEachWinner') {
    for (const seat of sorted) {
      s.scoreEvents.push({
        kind: 'transfer',
        seq: nextSeq(s),
        ref: seq,
        fromSeat: gang.seat,
        toSeat: seat,
        amount: total,
        reason: 'gangShoot',
      });
    }
    return;
  }
  // split：均分，余数按座位升序（与文档 §5 逐字）。
  const base = Math.floor(total / sorted.length);
  const remainder = total - base * sorted.length;
  sorted.forEach((seat, index) => {
    const amount = base + (index < remainder ? 1 : 0);
    if (amount <= 0) return;
    s.scoreEvents.push({
      kind: 'transfer',
      seq: nextSeq(s),
      ref: seq,
      fromSeat: gang.seat,
      toSeat: seat,
      amount,
      reason: 'gangShoot',
    });
  });
}

function resolveClaims(s: MahjongSession): void {
  const pc = s.pendingClaims;
  if (!pc) return;
  const huSeats: number[] = [];
  const huScores = new Map<number, ScoreResult>();
  for (const seat of pc.candidates) {
    if (pc.responses.some((r) => r.seat === seat && r.claim === 'hu')) {
      const check = checkHu(
        s,
        seat,
        pc.discard,
        false,
        pc.kind === 'rob',
        pc.kind === 'claim' && pc.gangShootSeq !== undefined,
      );
      if (check.ok) {
        huSeats.push(seat);
        huScores.set(seat, check.score!);
      }
    }
  }

  if (huSeats.length > 0) {
    // 杠上炮：先转移/退回杠分，再记胡事件（事件顺序 = 文档 §4.6 的 2→5）。
    if (pc.kind === 'claim' && pc.gangShootSeq !== undefined) {
      applyGangShoot(s, pc.gangShootSeq, huSeats);
    }
    for (let i = 0; i < huSeats.length; i += 1) {
      const seat = huSeats[i]!;
      // 复用候选阶段算好的分：一炮多响时首个 markHu 会改动来源弃牌/胡历史，
      // 若此处重算，天胡/地胡上下文可能被第二个赢家看到而翻转。
      const score = huScores.get(seat)!;
      // 抢杠一炮多响：物理杠牌只从杠者手牌移除一次；后续赢家按「复制一张」处理
      //（tileFromHand=false 不会去 discards 删除，只把牌加入自己手牌）——xzdd 既有行为。
      // xlch：来源移除只由第一个赢家执行（firstWinner），赢家手牌均不加牌；
      // `tileFromHand` 只在 firstWinner 时有意义（抢杠 i=0 为 true）。
      markHu(s, seat, pc.fromSeat, pc.discard, score, pc.kind === 'rob' && i === 0, i === 0);
    }
    s.pendingClaims = null;
    if (checkFinished(s)) return;
    const next = nextActiveSeat(s, pc.fromSeat);
    if (next < 0) {
      finish(s, 'threeWinners');
      return;
    }
    drawFor(s, next, false);
    return;
  }

  if (pc.kind === 'rob') {
    // 无人抢杠 ⇒ 补杠成立。
    s.pendingClaims = null;
    applyAddedGangNow(s, pc.fromSeat, pc.gangMeldIndex!, pc.discard);
    return;
  }

  const gangResponse = pc.responses.find((r) => r.claim === 'gang');
  if (gangResponse && canGangFromDiscard(s, gangResponse.seat, pc.discard)) {
    const player = s.players[gangResponse.seat]!;
    const made = makeMeldedGang(player.hand, pc.discard, pc.fromSeat, claimMeldOptions(s));
    player.hand = made.hand;
    player.melds.push(made.meld);
    s.pendingClaims = null;
    addGangEvent(s, gangResponse.seat, 'melded', pc.discard, pc.fromSeat);
    drawFor(s, gangResponse.seat, true);
    return;
  }

  const pengResponse = pc.responses.find((r) => r.claim === 'peng');
  if (pengResponse && canPeng(s, pengResponse.seat, pc.discard)) {
    const player = s.players[pengResponse.seat]!;
    const made = makePeng(player.hand, pc.discard, pc.fromSeat, claimMeldOptions(s));
    player.hand = made.hand;
    player.melds.push(made.meld);
    s.pendingClaims = null;
    s.lastDiscard = null;
    nextTurn(s, pengResponse.seat);
    s.lastDraw = null;
    return;
  }

  s.pendingClaims = null;
  advanceAfterDiscard(s, pc.fromSeat);
}

function applyAddedGangNow(s: MahjongSession, seat: number, meldIndex: number, tile: Tile): void {
  const player = s.players[seat]!;
  const meld = player.melds[meldIndex];
  if (!meld) throw new ProtocolError('补杠副露不存在');
  const made = makeAddedGang(player.hand, meld, tile);
  player.hand = made.hand;
  player.melds[meldIndex] = made.meld;
  addGangEvent(s, seat, 'added', tile);
  drawFor(s, seat, true);
}

function startExchange(s: MahjongSession, random: () => number): void {
  const picks = s.players.map((p) => p.exchangePick);
  if (picks.some((p) => p.length !== 3)) {
    throw new ProtocolError('换三张尚未全部完成');
  }
  const direction = exchangeDirectionFor(random, s.rules.exchangeDirection);
  const hands = exchangeHands(s.players.map((p) => p.hand), picks, direction, s.rules);
  // v21：清空 exchangePick 前先快照每座换出牌 + 方向（供本人 lack 阶段摘要）。
  s.exchangeResult = { direction, picks: picks.map((p) => p.map((t) => ({ ...t }))) };
  hands.forEach((hand, seat) => {
    s.players[seat]!.hand = hand;
    s.players[seat]!.exchangePick = [];
  });
  s.exchangeDirection = direction;
  s.state = 'lack';
  s.windowId = 'lack';
  s.windowSeq += 1;
}

function startPlayAfterLack(s: MahjongSession): void {
  if (s.players.some((p) => p.lackSuit === null)) throw new ProtocolError('定缺尚未全部完成');
  drawFor(s, s.dealerSeat, false);
}

/**
 * 动作入口。`random` 只用于换三张方向；其余动作确定性。
 */
export function applyMahjongAction(
  session: MahjongSession,
  seat: number,
  action: MahjongAction,
  random: () => number,
): MahjongSession {
  if (variantOf(session) === 'tdh') return applyTdhAction(session, seat, action, random);
  if (variantOf(session) === 'ermj') return applyErmjAction(session, seat, action, random);
  if (variantOf(session) === 'sx') return applySxAction(session, seat, action, random);
  const s = cloneSession(session);
  const player = s.players[seat];
  if (!player) throw new ProtocolError(`座位 ${seat} 不存在`);
  if (s.state === 'ended') throw new ProtocolError('对局已结束');

  switch (action.type) {
    case 'exchange': {
      if (s.state !== 'exchange') throw new ProtocolError('当前不是换三张阶段');
      if (player.exchangePick.length > 0) throw new ProtocolError('换三张已提交');
      validateExchangePick(player.hand, action.tiles, s.rules);
      player.exchangePick = [...action.tiles];
      if (s.players.every((p) => p.exchangePick.length === 3)) startExchange(s, random);
      break;
    }
    case 'lack': {
      if (s.state !== 'lack') throw new ProtocolError('当前不是定缺阶段');
      if (player.lackSuit !== null) throw new ProtocolError('定缺已提交');
      validateLackSuit(player.hand, action.suit);
      player.lackSuit = action.suit;
      if (s.players.every((p) => p.lackSuit !== null)) startPlayAfterLack(s);
      break;
    }
    case 'discard': {
      if (s.state !== 'play') throw new ProtocolError('当前不是出牌阶段');
      if (s.currentPlayer !== seat) throw new ProtocolError('不是你的回合');
      const hz = sessionHzRules(s);
      const drawn = s.lastDraw?.seat === seat ? s.lastDraw.tile : null;
      const huedXlch = isXlchFlow(variantOf(s)) && isHued(player);
      const hzRelax =
        hz !== null && !hz.hongzhong.discardable && drawn !== null && isRedDragon(drawn);
      // 血流已胡者摸一打一：只能打刚摸的牌（D9/§4.3.3）。缺门守卫保留在下方——
      // 已胡者摸到自己的缺门牌时，刚摸的牌正是缺门牌，两条规则一致放行同一张。
      // S3：hz 摸红中且 discardable=false 时放宽为任意非红中 / 仅红中兜底（见 canDiscardWithRules）。
      if (huedXlch && !hzRelax) {
        if (!drawn || drawn.s !== action.tile.s || drawn.r !== action.tile.r) {
          throw new ProtocolError('血流成河已胡后只能打出刚摸的牌');
        }
      }
      const lack = player.lackSuit!;
      if (
        !canDiscardWithRules(player.hand, lack, action.tile, {
          hz,
          xlchHued: huedXlch,
          drawnTile: drawn,
        })
      ) {
        if (hasLackTiles(player.hand, lack)) throw new ProtocolError('必须先打完缺门牌');
        if (!player.hand.some((t) => t.s === action.tile.s && t.r === action.tile.r)) {
          throw new ProtocolError('牌不在手牌中');
        }
        if (hz && isRedDragon(action.tile)) throw new ProtocolError('红中不可打出');
        throw new ProtocolError('血流成河已胡后只能打出刚摸的牌');
      }
      // 杠上炮判定：本张弃牌来自杠后补牌 ⇒ 记下那一次杠事件，胡牌时生成呼叫转移/退回。
      const gangShootSeq =
        s.lastDraw?.fromKong === true
          ? [...s.scoreEvents].reverse().find((e) => e.kind === 'gang' && e.seat === seat)?.seq
          : undefined;
      const priorDiscards =
        typeof s.discardCount === 'number'
          ? s.discardCount
          : s.players.reduce((n, p) => n + p.discards.length, 0);
      player.hand = removeTile(player.hand, action.tile);
      player.discards.push(action.tile);
      s.discardCount = priorDiscards + 1;
      s.lastDiscard = { seat, tile: action.tile };
      s.lastDraw = null;
      const pc = {
        kind: 'claim' as const,
        discard: action.tile,
        fromSeat: seat,
        candidates: [] as number[],
      };
      // 临时窗口用于候选计算（claimCandidates 读 pendingClaims）。
      s.pendingClaims = {
        ...pc,
        responses: [],
        fanBySeat: {},
        ...(gangShootSeq === undefined ? {} : { gangShootSeq }),
      };
      const candidates = claimCandidates(s);
      if (candidates.length === 0) {
        s.pendingClaims = null;
        advanceAfterDiscard(s, seat);
      } else {
        openClaimWindow(s, 'claim', action.tile, seat, candidates);
        // 杠上炮标记必须挂在**正式窗口**上（临时窗口会被 openClaimWindow 覆盖）。
        if (gangShootSeq !== undefined) s.pendingClaims.gangShootSeq = gangShootSeq;
      }
      break;
    }
    case 'concealedGang': {
      if (s.state !== 'play' || s.currentPlayer !== seat) throw new ProtocolError('不是你的回合');
      // 血流已胡者不能暗杠（可弯杠，见 addedGang；D9/§4.3.3）。
      if (isXlchFlow(variantOf(s)) && isHued(player)) {
        throw new ProtocolError('血流成河已胡后不能暗杠');
      }
      if (s.wall.length === 0) throw new ProtocolError('牌墙已空，不能杠');
      if (player.lackSuit !== null && action.tile.s === player.lackSuit) {
        throw new ProtocolError('缺门牌不能杠');
      }
      const hz = sessionHzRules(s);
      if (hz && isWildcardTile(action.tile, s.rules) && !hz.hongzhong.meldable) {
        throw new ProtocolError('红中不能暗杠');
      }
      const wordDragon =
        hz !== null && hz.hongzhong.meldable && isWildcardTile(action.tile, s.rules);
      const made = makeConcealedGang(
        player.hand,
        action.tile,
        wordDragon ? { wordDragon: true } : undefined,
      );
      player.hand = made.hand;
      player.melds.push(made.meld);
      addGangEvent(s, seat, 'concealed', action.tile);
      drawFor(s, seat, true);
      break;
    }
    case 'addedGang': {
      // 血流已胡者**允许**弯杠（D9/§4.3.3）；抢杠候选 = activeSeats（含已胡者，
      // 他们仍可继续被抢杠胡）——此处不做 isHued 门控，勿误加。
      if (s.state !== 'play' || s.currentPlayer !== seat) throw new ProtocolError('不是你的回合');
      if (s.wall.length === 0) throw new ProtocolError('牌墙已空，不能杠');
      const hz = sessionHzRules(s);
      if (hz && isWildcardTile(action.tile, s.rules) && !hz.hongzhong.meldable) {
        throw new ProtocolError('红中不能补杠');
      }
      const actionTileType = tileType(action.tile);
      let meldIndex = -1;
      for (let i = player.melds.length - 1; i >= 0; i -= 1) {
        const meld = player.melds[i]!;
        if (meld.kind === 'peng' && effectiveMeldType(meld) === actionTileType) {
          meldIndex = i;
          break;
        }
      }
      if (meldIndex < 0) throw new ProtocolError('没有可补杠的碰');
      if (!player.hand.some((t) => t.s === action.tile.s && t.r === action.tile.r)) {
        throw new ProtocolError('没有可补杠的牌');
      }
      const robbers = activeSeats(s).filter(
        (x) => x !== seat && checkHu(s, x, action.tile, false, true).ok,
      );
      if (robbers.length > 0) {
        openClaimWindow(s, 'rob', action.tile, seat, robbers, meldIndex);
      } else {
        applyAddedGangNow(s, seat, meldIndex, action.tile);
      }
      break;
    }
    case 'selfDrawHu': {
      if (s.state !== 'play' || s.currentPlayer !== seat) throw new ProtocolError('不是你的回合');
      const tile = s.lastDraw?.seat === seat ? s.lastDraw.tile : null;
      if (!tile) throw new ProtocolError('没有刚摸到的牌');
      const check = checkHu(s, seat, tile, true);
      if (!check.ok) throw new ProtocolError('当前手牌不能自摸胡');
      applySelfDrawHu(s, seat, check.score!);
      break;
    }
    case 'claim': {
      const pc = s.pendingClaims;
      if (!pc || s.state !== 'claim') throw new ProtocolError('当前没有响应窗口');
      if (!pc.candidates.includes(seat)) throw new ProtocolError('你不在响应候选中');
      if (pc.responses.some((r) => r.seat === seat)) throw new ProtocolError('已响应');
      if (action.claim === 'hu') {
        if (
          !checkHu(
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
        if (isForcedHu(s, seat, pc.discard)) throw new ProtocolError('最后四张能胡必胡');
        const passed = checkHu(
          s,
          seat,
          pc.discard,
          false,
          pc.kind === 'rob',
          pc.kind === 'claim' && pc.gangShootSeq !== undefined,
        );
        if (passed.ok) {
          player.passedHu.push({ tile: tileType(pc.discard), fan: passed.score!.fan });
        }
      } else if (action.claim === 'gang') {
        if (pc.kind !== 'claim' || !canGangFromDiscard(s, seat, pc.discard)) {
          throw new ProtocolError('不能杠这张牌');
        }
      } else if (action.claim === 'peng') {
        if (pc.kind !== 'claim' || !canPeng(s, seat, pc.discard)) {
          throw new ProtocolError('不能碰这张牌');
        }
      }
      pc.responses.push({ seat, claim: action.claim });
      if (pc.responses.length === pc.candidates.length) resolveClaims(s);
      break;
    }
    default:
      throw new ProtocolError(`未知麻将动作：${JSON.stringify(action)}`);
  }
  return bump(s);
}

/** 窗口超时：对每个 pending 座位执行默认动作（换/缺/过/自动出牌）。 */
export function timeoutMahjong(session: MahjongSession, random: () => number): MahjongSession {
  if (variantOf(session) === 'tdh') return timeoutTdh(session, random);
  if (variantOf(session) === 'ermj') return timeoutErmj(session, random);
  if (variantOf(session) === 'sx') return timeoutSx(session, random);
  let s = session;
  if (s.state === 'exchange') {
    for (const p of s.players) {
      if (p.exchangePick.length === 0) {
        s = applyMahjongAction(s, p.seat, { type: 'exchange', tiles: autoExchangePick(p.hand) }, random);
      }
    }
    return s;
  }
  if (s.state === 'lack') {
    for (const p of s.players) {
      if (p.lackSuit === null) {
        s = applyMahjongAction(s, p.seat, { type: 'lack', suit: autoLackSuit(p.hand) }, random);
      }
    }
    return s;
  }
  if (s.state === 'claim') {
    while (s.state === 'claim') {
      const pc = s.pendingClaims;
      if (!pc) break;
      const seat = pc.candidates.find((x) => !pc.responses.some((r) => r.seat === x));
      if (seat === undefined) break;
      const forced = isForcedHu(s, seat, pc.discard);
      s = applyMahjongAction(s, seat, { type: 'claim', claim: forced ? 'hu' : 'pass' }, random);
    }
    return s;
  }
  if (s.state === 'play') {
    return applyMahjongAction(s, s.currentPlayer, autoAction(s, s.currentPlayer), random);
  }
  return s;
}

/** 单一自动决策入口：超时/托管/机器人共用。 */
export function autoAction(session: MahjongSession, seat: number): MahjongAction {
  if (variantOf(session) === 'tdh') return autoTdhAction(session, seat);
  if (variantOf(session) === 'ermj') return autoErmjAction(session, seat);
  if (variantOf(session) === 'sx') return autoSxAction(session, seat);
  const player = session.players[seat]!;
  if (session.state === 'exchange') {
    return { type: 'exchange', tiles: autoExchangePick(player.hand) };
  }
  if (session.state === 'lack') {
    return { type: 'lack', suit: autoLackSuit(player.hand) };
  }
  if (session.state === 'claim') {
    const pc = session.pendingClaims!;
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
      return { type: 'claim', claim: 'hu' };
    }
    return { type: 'claim', claim: 'pass' };
  }
  if (session.state === 'play') {
    const tile = session.lastDraw?.seat === seat ? session.lastDraw.tile : null;
    if (tile && checkHu(session, seat, tile, true).ok) return { type: 'selfDrawHu' };
    const hz = sessionHzRules(session);
    const lack = player.lackSuit!;
    const sorted = [...player.hand].sort((a, b) => {
      const aLack = a.s === lack ? 0 : 1;
      const bLack = b.s === lack ? 0 : 1;
      return aLack - bLack || a.r - b.r || a.s - b.s;
    });
    // 血流已胡者摸一打一（D20）：只能打刚摸的牌；S3 hz 摸红中 + discardable=false
    // 放宽为任意非红中 / 仅红中兜底（与 discard 动作共用 canDiscardWithRules）。
    if (isXlchFlow(variantOf(session)) && isHued(player)) {
      const drawn = session.lastDraw?.seat === seat ? session.lastDraw.tile : null;
      if (!drawn) throw new ProtocolError('血流成河已胡后没有刚摸的牌可打');
      const pick = sorted.find((x) =>
        canDiscardWithRules(player.hand, lack, x, {
          hz,
          xlchHued: true,
          drawnTile: drawn,
        }),
      );
      if (!pick) {
        // 与 discard 动作同错：不产出会被 applyMahjongAction 拒绝的弃牌。
        throw new ProtocolError(
          hasLackTiles(player.hand, lack)
            ? '必须先打完缺门牌'
            : '血流成河已胡后只能打出刚摸的牌',
        );
      }
      return { type: 'discard', tile: pick };
    }
    const pick = sorted.find((x) =>
      canDiscardWithRules(player.hand, lack, x, {
        hz,
        xlchHued: false,
        drawnTile: null,
      }),
    );
    if (pick) return { type: 'discard', tile: pick };
    throw new ProtocolError('没有合法弃牌');
  }
  throw new ProtocolError(`当前状态 ${session.state} 没有自动动作`);
}

export function suitLabel(suit: MahjongSuit): string {
  return MAHJONG_SUIT_NAMES[suit]!;
}

export function meldTiles(melds: readonly MahjongMeldView[]): Tile[] {
  return melds.flatMap((m) => m.tiles);
}

export { makeAddedGang, makeConcealedGang, makeMeldedGang, makePeng };
