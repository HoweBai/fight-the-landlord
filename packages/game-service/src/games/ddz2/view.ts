import {
  validateOutbound,
  type Ddz2PlayerView,
  type ServerMessage,
} from '@fight-the-landlord/protocol';
import {
  GameState,
  projectDdz2RecentActions,
  type Ddz2Session,
} from '@fight-the-landlord/shared';

/** 把内部 Ddz2Session 裁剪成接收者视角（仅自己手牌明文；地主确定后公开底牌，ended 后公开废牌）。 */
export function buildDdz2PlayerView(session: Ddz2Session, seat: number): Ddz2PlayerView {
  if (!Number.isInteger(seat) || seat < 0 || seat > 1) {
    throw new Error(`seat must be 0 or 1, got ${String(seat)}`);
  }
  const players = session.players;
  const ended = session.state === GameState.Ended;
  const bottomCardsVisible =
    session.state !== GameState.Init && session.state !== GameState.Bidding;
  const landlord = players.find((p) => p.isLandlord && (p.seat === 0 || p.seat === 1));
  const candidate = session.bidPhase?.landlordCandidate ?? -1;
  const landlordSeat =
    landlord !== undefined
      ? landlord.seat
      : candidate >= 0 && candidate <= 1
        ? candidate
        : null;
  const hand = players[seat]?.hand ?? [];
  const cardCounts = [players[0]?.hand.length ?? 0, players[1]?.hand.length ?? 0];
  const trustees = players.map((p, i) => {
    const botId = session.botIds?.[i];
    const isBot = typeof botId === 'string' && botId.length > 0;
    return isBot ? false : p.trustee === true;
  });
  const view: Ddz2PlayerView = {
    roomCode: session.roomCode,
    gameType: 'doudizhu',
    playerCount: 2,
    version: session.version,
    state: session.state,
    baseScore: session.baseScore,
    seat,
    hand,
    cardCounts,
    trustees,
    bottomCards: bottomCardsVisible ? session.landlordCards : null,
    deadCards: ended ? session.deadCards : null,
    landlordSeat,
    currentPlayer: session.currentPlayer,
    recentActions: projectDdz2RecentActions(session),
    turnDeadlineAt: session.turnDeadlineAt,
    bidPhase: {
      currentBidder: session.bidPhase.currentBidder,
      bidMultiplier: session.bidPhase.bidMultiplier,
      landlordCandidate: session.bidPhase.landlordCandidate,
      grabCount: session.bidPhase.grabCount,
      letCount: session.bidPhase.letCount,
      redealCount: session.bidPhase.redealCount,
      kind: 'rob',
      decisions: session.bidPhase.decisions ?? [],
    },
    playPhase: { bombCount: session.playPhase.bombCount },
  };
  if (session.winner) view.winner = session.winner;
  if (session.rules) view.ddzRules = session.rules;
  if (session.ddzHandRules) view.ddzHandRules = session.ddzHandRules;
  validateOutbound({ type: 'game.state_update', version: view.version, payload: view });
  return view;
}

export function buildAllDdz2Views(session: Ddz2Session): Ddz2PlayerView[] {
  return [0, 1].map((seat) => buildDdz2PlayerView(session, seat));
}

export function outboundDdz2<T extends ServerMessage['type']>(
  type: T,
  version: number,
  payload: unknown,
): ServerMessage {
  return validateOutbound({ type, version, payload });
}
