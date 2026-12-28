import { GameState } from '../ddz/types';
import { compareCards } from '../ddz/game';
import { dealDdz2Cards } from './game';
import type { Ddz2Session } from './types';

/** 最多抢地主次数（官方规则：最多 5 轮；每抢 1 次让牌数 +1）。 */
export const DDZ2_MAX_GRABS = 5;

/** 2 人叫抢措辞恒为「抢地主/不抢」。 */
export function ddz2BidKindOf(): 'rob' {
  return 'rob';
}

function finalizeDdz2Bidding(session: Ddz2Session, landlordIdx: number): Ddz2Session {
  const players = session.players.map((p, idx) => {
    if (idx !== landlordIdx) return { ...p, isLandlord: false };
    return {
      ...p,
      isLandlord: true,
      hand: [...p.hand, ...session.landlordCards].sort(compareCards),
    };
  });

  return {
    ...session,
    players,
    state: GameState.Playing,
    currentPlayer: landlordIdx,
    lastPlayerIdx: -1,
    lastPlayedHand: null,
    bidPhase: { ...session.bidPhase, landlordCandidate: landlordIdx },
    actionLog: [],
    version: session.version + 1,
  };
}

function resetDdz2Bidding(session: Ddz2Session, random: () => number): Ddz2Session {
  const redealt = dealDdz2Cards(session, random);
  return {
    ...redealt,
    actionLog: [],
    bidPhase: {
      currentBidder: Math.floor(random() * 2),
      landlordCandidate: -1,
      grabCount: 0,
      letCount: 0,
      bidMultiplier: 1,
      redealCount: session.bidPhase.redealCount,
      decisions: [],
    },
  };
}

/**
 * 抢地主：
 * - 抢：自己成为候选，grabCount+1，letCount=grabCount，bidMultiplier=1+grabCount；
 *   grabCount 达 5 立即定地主；
 * - 不抢：已有候选 ⇒ 候选人为地主；无候选且双方都已不抢 ⇒ 流局重发；
 *   第 3 次流局随机指定地主（letCount=0, bidMultiplier=1）。
 */
export function handleDdz2Bid(
  session: Ddz2Session,
  playerId: string,
  bid: boolean,
  random: () => number = Math.random,
): Ddz2Session {
  const playerIdx = session.players.findIndex((p) => p.id === playerId);
  if (playerIdx === -1) throw new Error(`Player ${playerId} not found`);
  if (session.state !== GameState.Bidding) throw new Error('Game is not in bidding state');
  if (playerIdx !== session.bidPhase.currentBidder) throw new Error('Not your turn to bid');

  const newPhase = {
    ...session.bidPhase,
    decisions: [
      ...(session.bidPhase.decisions ?? []),
      { seat: playerIdx, kind: ddz2BidKindOf(), grab: bid },
    ],
  };

  if (bid) {
    newPhase.landlordCandidate = playerIdx;
    newPhase.grabCount += 1;
    newPhase.letCount = newPhase.grabCount;
    newPhase.bidMultiplier = 1 + newPhase.grabCount;
    if (newPhase.grabCount >= DDZ2_MAX_GRABS) {
      return finalizeDdz2Bidding({ ...session, bidPhase: newPhase }, playerIdx);
    }
    newPhase.currentBidder = (playerIdx + 1) % 2;
    return { ...session, bidPhase: newPhase, version: session.version + 1 };
  }

  if (newPhase.landlordCandidate !== -1) {
    return finalizeDdz2Bidding(
      { ...session, bidPhase: newPhase },
      newPhase.landlordCandidate,
    );
  }

  // 尚未有人抢：第一个不抢 ⇒ 轮到对手；双方都不抢 ⇒ 流局
  if (newPhase.decisions.length >= 2) {
    newPhase.redealCount += 1;
    if (newPhase.redealCount >= 3) {
      const randomIdx = Math.floor(random() * 2);
      newPhase.landlordCandidate = randomIdx;
      newPhase.grabCount = 0;
      newPhase.letCount = 0;
      newPhase.bidMultiplier = 1;
      newPhase.decisions = [];
      return finalizeDdz2Bidding({ ...session, bidPhase: newPhase }, randomIdx);
    }
    return resetDdz2Bidding({ ...session, bidPhase: newPhase }, random);
  }

  newPhase.currentBidder = (playerIdx + 1) % 2;
  return { ...session, bidPhase: newPhase, version: session.version + 1 };
}
