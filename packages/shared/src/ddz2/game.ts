import type { Card } from '@fight-the-landlord/protocol';
import { createDeck } from '../card/card';
import { GameState } from '../ddz/types';
import { compareCards } from '../ddz/game';
import type { Ddz2Session } from './types';

/** 注入式洗牌（Fisher-Yates；`random` 值域 [0,1)）。 */
export function shuffleDdz2Deck(deck: Card[], random: () => number = Math.random): Card[] {
  const out = [...deck];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** 建立 2 人会话（`playerIds` 必须恰 2 个；起始抢地主座位随机）。 */
export function createDdz2Session(
  roomCode: string,
  playerIds: string[],
  random: () => number = Math.random,
  baseScore = 0,
): Ddz2Session {
  if (playerIds.length !== 2) {
    throw new Error('ddz2 requires exactly 2 players');
  }
  const players = playerIds.map((id, seat) => ({
    id,
    seat,
    hand: [] as Card[],
    isLandlord: false,
    isBot: false,
    isOffline: false,
    timeoutCount: 0,
    trustee: false,
  }));

  return {
    roomCode,
    gameType: 'doudizhu',
    playerCount: 2,
    baseScore,
    state: GameState.Init,
    players,
    landlordCards: [],
    deadCards: [],
    currentPlayer: 0,
    lastPlayedHand: null,
    lastPlayerIdx: -1,
    turnDeadlineAt: 0,
    version: 0,
    actionLog: [],
    bidPhase: {
      currentBidder: Math.floor(random() * 2),
      landlordCandidate: -1,
      grabCount: 0,
      letCount: 0,
      bidMultiplier: 1,
      redealCount: 0,
      decisions: [],
    },
    playPhase: {
      bombCount: 0,
      landlordPlays: 0,
      farmerPlays: 0,
      consecutivePasses: 0,
    },
    createdAt: Date.now(),
    finishedAt: null,
  };
}

/**
 * 发牌：54 张 → 3 张地主牌 + 9 张废牌 + 两名玩家各 21 张。
 * 同时写入 `initialHands`（21×2 冻结副本）；流局重发会覆盖它。
 */
export function dealDdz2Cards(
  session: Ddz2Session,
  random: () => number = Math.random,
): Ddz2Session {
  const deck = shuffleDdz2Deck(createDeck(), random);
  const landlordCards = deck.slice(0, 3);
  const deadCards = deck.slice(3, 12);
  const hands: Card[][] = [deck.slice(12, 33), deck.slice(33, 54)];

  const players = session.players.map((player, idx) => ({
    ...player,
    hand: [...hands[idx]!].sort(compareCards),
  }));

  return {
    ...session,
    landlordCards: [...landlordCards],
    deadCards: [...deadCards],
    players,
    initialHands: players.map((p) => [...p.hand]),
    state: GameState.Bidding,
    version: session.version + 1,
  };
}
