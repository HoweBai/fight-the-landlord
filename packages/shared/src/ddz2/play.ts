import type { Card } from '@fight-the-landlord/protocol';
import { GameState } from '../ddz/types';
import { Rank } from '../card/card';
import { HandType, canBeat, parseHand, type BeatTarget } from '../rule/rule';
import { findSmallestBeatingCards } from '../rule/autoplay';
import type { Ddz2Session } from './types';

export function handleDdz2PlayCards(
  session: Ddz2Session,
  playerId: string,
  cards: Card[],
): Ddz2Session {
  const playerIdx = session.players.findIndex((p) => p.id === playerId);
  if (playerIdx === -1) throw new Error(`Player ${playerId} not found`);
  if (session.state !== GameState.Playing) throw new Error('Game is not in playing state');
  if (playerIdx !== session.currentPlayer) throw new Error('Not your turn');

  const hand = [...session.players[playerIdx]!.hand];
  for (const card of cards) {
    const idx = hand.findIndex((h) => h.r === card.r && h.s === card.s);
    if (idx === -1) throw new Error(`Card ${card.r}-${card.s} not in hand`);
    hand.splice(idx, 1);
  }

  const playedHand = parseHand(cards, session.ddzHandRules);
  if (playedHand.type === HandType.Invalid) {
    throw new Error(`不支持的牌型: ${cards.map((c) => c.r).join(',')}`);
  }

  if (session.lastPlayedHand && session.lastPlayerIdx !== playerIdx) {
    const last: BeatTarget = session.lastPlayedHand;
    if (!canBeat(playedHand, last)) throw new Error('Invalid move - cannot beat last hand');
  }

  const players = session.players.map((p, idx) => (idx === playerIdx ? { ...p, hand } : p));
  const isBomb = playedHand.type === HandType.Bomb || playedHand.type === HandType.Rocket;
  const isLandlord = session.players[playerIdx]!.isLandlord;
  const newPlayPhase = {
    ...session.playPhase,
    bombCount: session.playPhase.bombCount + (isBomb ? 1 : 0),
    landlordPlays: isLandlord ? session.playPhase.landlordPlays + 1 : session.playPhase.landlordPlays,
    farmerPlays: isLandlord ? session.playPhase.farmerPlays : session.playPhase.farmerPlays + 1,
    consecutivePasses: 0,
  };

  const next: Ddz2Session = {
    ...session,
    players,
    lastPlayedHand: {
      cards,
      type: playedHand.type,
      keyRank: playedHand.keyRank,
      length: playedHand.length,
    },
    lastPlayerIdx: playerIdx,
    currentPlayer: (playerIdx + 1) % 2,
    playPhase: newPlayPhase,
    version: session.version + 1,
    actionLog: [
      ...(session.actionLog ?? []),
      { version: session.version + 1, seat: playerIdx, cards: [...cards], kind: 'play' as const },
    ],
  };
  assertDdz2PlayInvariants(next);
  return next;
}

export function handleDdz2Pass(session: Ddz2Session, playerId: string): Ddz2Session {
  const playerIdx = session.players.findIndex((p) => p.id === playerId);
  if (playerIdx === -1) throw new Error(`Player ${playerId} not found`);
  if (session.state !== GameState.Playing) throw new Error('Game is not in playing state');
  if (playerIdx !== session.currentPlayer) throw new Error('Not your turn');
  if (session.lastPlayedHand === null) throw new Error('Cannot pass on the opening lead');
  if (session.lastPlayerIdx === playerIdx) throw new Error('Cannot pass when you last played');

  const passEntry = {
    version: session.version + 1,
    seat: playerIdx,
    cards: [] as Card[],
    kind: 'pass' as const,
  };
  // 2 人局：对手过牌即结束一墩，最后出牌者重新领出
  const next: Ddz2Session = {
    ...session,
    lastPlayedHand: null,
    currentPlayer: session.lastPlayerIdx,
    playPhase: { ...session.playPhase, consecutivePasses: 0 },
    version: session.version + 1,
    actionLog: [...(session.actionLog ?? []), passEntry],
  };
  assertDdz2PlayInvariants(next);
  return next;
}

/** 地主出完 ⇒ 地主胜；农民剩余手牌 ≤ 让牌数 ⇒ 农民立即胜。 */
export function checkDdz2WinCondition(session: Ddz2Session): 'landlord' | 'farmer' | null {
  const landlord = session.players.find((p) => p.isLandlord);
  if (landlord?.hand.length === 0) return 'landlord';
  const farmer = session.players.find((p) => !p.isLandlord);
  if (farmer && farmer.hand.length <= session.bidPhase.letCount) return 'farmer';
  return null;
}

export function assertDdz2PlayInvariants(session: Ddz2Session): void {
  if (session.lastPlayedHand !== null && session.currentPlayer === session.lastPlayerIdx) {
    throw new Error(
      'invariant violated: lastPlayedHand !== null requires currentPlayer !== lastPlayerIdx',
    );
  }
  if (!Number.isInteger(session.currentPlayer) || session.currentPlayer < 0 || session.currentPlayer > 1) {
    throw new Error(`invariant violated: currentPlayer must be 0/1, got ${String(session.currentPlayer)}`);
  }
  if (session.lastPlayedHand === null && session.playPhase.consecutivePasses !== 0) {
    throw new Error('invariant violated: lastPlayedHand === null requires consecutivePasses === 0');
  }
}

/** 出牌阶段超时：跟牌=最小可压/否则过牌；首出=最小单张。 */
export function handleDdz2PlayTimeout(session: Ddz2Session, playerId: string): Ddz2Session {
  const playerIdx = session.players.findIndex((p) => p.id === playerId);
  if (playerIdx === -1) throw new Error(`Player ${playerId} not found`);
  const hand = session.players[playerIdx]!.hand;
  if (hand.length === 0) throw new Error(`Player ${playerId} has no card to play`);

  if (session.lastPlayedHand !== null) {
    const beating = findSmallestBeatingCards(hand, session.lastPlayedHand, session.ddzHandRules);
    if (beating && beating.length > 0) return handleDdz2PlayCards(session, playerId, beating);
    return handleDdz2Pass(session, playerId);
  }

  const smallest = findSmallestBeatingCards(
    hand,
    {
      type: HandType.Invalid,
      keyRank: 0 as Rank,
      length: 0,
    },
    session.ddzHandRules,
  );
  if (!smallest || smallest.length === 0) {
    throw new Error(`Player ${playerId} has no card to play`);
  }
  return handleDdz2PlayCards(session, playerId, smallest);
}
