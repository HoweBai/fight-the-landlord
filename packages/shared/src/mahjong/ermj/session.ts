/** 二人麻将会话创建（纯函数）。 */
import { ermjRulesOf } from '@fight-the-landlord/protocol';
import type { CreateMahjongSessionInput, MahjongPlayer, MahjongSession } from '../session';
import { dealErmj } from './deck';

export function createErmjSession(input: CreateMahjongSessionInput): MahjongSession {
  ermjRulesOf(input.rules);
  const deal = dealErmj(input.random, input.testWall);
  const players = input.players
    .slice()
    .sort((a, b) => a.seat - b.seat)
    .map<MahjongPlayer>((p) => ({
      id: p.id,
      seat: p.seat,
      hand: [...(deal.hands[p.seat] ?? [])],
      isBot: p.isBot,
      isOffline: false,
      timeoutCount: 0,
      trustee: false,
      melds: [],
      discards: [],
      lackSuit: null,
      isOut: false,
      hu: null,
      huHistory: [],
      exchangePick: [],
      passedHu: [],
      ermjPassHuLocked: false,
    }));
  const dealerSeat = Math.floor(input.random() * 2);
  const dealer = players.find((p) => p.seat === dealerSeat);
  if (!dealer) throw new Error(`ermj dealer seat ${dealerSeat} missing`);
  const first = deal.wall.shift();
  if (!first) throw new Error('ermj wall is empty at deal');
  dealer.hand.push(first);
  return {
    roomCode: input.roomCode,
    gameType: 'mahjong',
    playerCount: 2,
    baseScore: input.baseScore,
    state: 'play',
    players,
    currentPlayer: dealerSeat,
    turnDeadlineAt: 0,
    version: 1,
    actionLog: [],
    createdAt: input.createdAt ?? Date.now(),
    finishedAt: null,
    rules: input.rules,
    variant: 'ermj',
    dealerSeat,
    wall: deal.wall,
    wallCount: deal.wall.length,
    pendingClaims: null,
    lastDiscard: null,
    lastDraw: { seat: dealerSeat, tile: first, fromKong: false },
    lastWallDraw: null,
    scoreEvents: [],
    windowId: 'turn:1',
    windowSeq: 1,
    rngSeed: input.rngSeed,
    initialHands: deal.hands.map((h) => [...h]),
  };
}
