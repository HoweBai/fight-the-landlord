import {
  GAME_META,
  encodeCards,
  parseDdzRules,
  parseDdzHandRules,
  encodeHand,
  type GameType,
  type GameView,
  type SettlementResult,
} from '@fight-the-landlord/protocol';
import {
  GameState,
  checkDdz2WinCondition,
  createDdz2Session,
  dealDdz2Cards,
  decideDdz2AutoAction,
  handleDdz2Bid,
  handleDdz2Pass,
  handleDdz2PlayCards,
  handleDdz2PlayTimeout,
  settleDdz2Game,
  turnDurationFor,
  type Ddz2Session,
  type GameAction,
  type GovernanceDurations,
} from '@fight-the-landlord/shared';
import type {
  CreateGameInput,
  GameRobotInput,
  GameRuntime,
  RecordEnvelope,
  RuntimeCtx,
  Transition,
} from '../runtime';
import { buildAllDdz2Views, buildDdz2PlayerView } from './view';

/** 二人斗地主（竞技版 · 21 张让牌）runtime：仅处理 `playerCount===2`。 */
export class Ddz2Runtime implements GameRuntime<Ddz2Session> {
  readonly gameType: GameType = 'doudizhu';
  readonly meta = GAME_META.doudizhu;

  create(input: CreateGameInput): Ddz2Session {
    if (input.playerCount !== 2 || input.players.length !== 2) {
      throw new Error(`ddz2 requires playerCount=2 and exactly 2 players`);
    }
    if (input.players.some((p) => p.isRobot)) {
      throw new Error('ddz2 does not support robot players');
    }
    const session = createDdz2Session(
      input.roomCode,
      input.players.map((p) => p.id),
      input.random,
      input.baseScore,
    );
    session.botIds = input.players.map(() => undefined);
    session.botSkillLevels = input.players.map(() => undefined);
    session.botThinkingSpeeds = input.players.map(() => undefined);
    if (input.rules !== undefined) session.rules = parseDdzRules(input.rules);
    if (input.ddzHandRules !== undefined) {
      session.ddzHandRules = parseDdzHandRules(input.ddzHandRules);
    }
    return dealDdz2Cards(session, input.random);
  }

  applyAction(
    session: Ddz2Session,
    action: GameAction,
    ctx: RuntimeCtx,
  ): Transition<Ddz2Session> {
    const playerId = session.players[ctx.actorSeat]?.id;
    if (!playerId) throw new Error(`ddz2 action impossible: seat ${ctx.actorSeat} has no player`);
    let updated: Ddz2Session;
    if (action.kind === 'bid') {
      updated = handleDdz2Bid(session, playerId, action.grab, ctx.random);
    } else if (action.kind === 'play') {
      updated = handleDdz2PlayCards(session, playerId, action.cards);
    } else if (action.kind === 'pass') {
      updated = handleDdz2Pass(session, playerId);
    } else {
      throw new Error('ddz2 does not support mahjong actions');
    }
    return { session: updated, ended: this.isFinished(updated) };
  }

  onTimeout(session: Ddz2Session, ctx: RuntimeCtx): Transition<Ddz2Session> {
    const playerId = session.players[ctx.actorSeat]?.id;
    if (!playerId) throw new Error(`ddz2 timeout impossible: seat ${ctx.actorSeat} has no player`);
    const updated =
      session.state === GameState.Bidding
        ? handleDdz2Bid(session, playerId, false, ctx.random)
        : handleDdz2PlayTimeout(session, playerId);
    return { session: updated, ended: this.isFinished(updated) };
  }

  isFinished(session: Ddz2Session): boolean {
    return checkDdz2WinCondition(session) !== null;
  }

  finish(session: Ddz2Session, now: number): Ddz2Session {
    const winner = checkDdz2WinCondition(session);
    if (!winner) return session;
    return { ...session, winner, state: GameState.Ended, finishedAt: now };
  }

  settle(session: Ddz2Session): SettlementResult {
    return settleDdz2Game(session);
  }

  buildView(session: Ddz2Session, seat: number): GameView {
    return buildDdz2PlayerView(session, seat);
  }

  buildAllViews(session: Ddz2Session): GameView[] {
    return buildAllDdz2Views(session);
  }

  buildRobotInput(_session: Ddz2Session, _seat: number): GameRobotInput {
    throw new Error('ddz2 does not support robots');
  }

  buildRecord(session: Ddz2Session): RecordEnvelope | undefined {
    const initialHands = session.initialHands;
    if (!initialHands) return undefined;
    try {
      return {
        startedAt: session.createdAt,
        seats: session.players.map((p, seat) => ({
          seat,
          playerId: p.id,
          hand: encodeHand(initialHands[seat]!, 21),
        })),
        bottomCards: encodeCards(session.landlordCards, 3),
        deadCards: encodeCards(session.deadCards, 9),
        letCount: session.bidPhase.letCount,
        grabCount: session.bidPhase.grabCount,
        gameType: 'doudizhu',
        playerCount: 2,
      };
    } catch {
      return undefined;
    }
  }

  currentActor(session: Ddz2Session): number {
    return session.state === GameState.Bidding
      ? session.bidPhase.currentBidder
      : session.currentPlayer;
  }

  timerPhase(session: Ddz2Session): 'bid' | 'play' {
    return session.state === GameState.Bidding ? 'bid' : 'play';
  }

  turnDuration(session: Ddz2Session, seat: number, policy: GovernanceDurations): number {
    return turnDurationFor(session.players[seat]!, policy);
  }

  autoAction(session: Ddz2Session, seat: number): GameAction {
    return decideDdz2AutoAction(session, seat);
  }
}
