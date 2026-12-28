/** 广东推倒胡会话创建（纯函数）。 */
import { tdhRulesOf } from '@fight-the-landlord/protocol';
import type { CreateMahjongSessionInput, MahjongPlayer, MahjongSession } from '../session';
import { dealTdh } from './deck';
import { ghostTypesOfMode } from './ghosts';

const seatCountOf = (input: CreateMahjongSessionInput): 2 | 4 => input.playerCount ?? 4;

export function createTdhSession(input: CreateMahjongSessionInput): MahjongSession {
  // 规则快照必须带 tdh 对象（parseMahjongRules 已校验）。
  const rules = tdhRulesOf(input.rules);
  const playerCount = seatCountOf(input);
  const deal = dealTdh(input.random, input.testWall, playerCount, rules.ghost.mode);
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
    }));
  const dealerSeat = Math.floor(input.random() * playerCount);
  const dealer = players.find((p) => p.seat === dealerSeat);
  if (!dealer) throw new Error(`tdh dealer seat ${dealerSeat} missing`);
  // 庄家首摸第 14 张（不走摸牌前流局判定）；开局后牌墙 83 张。
  const first = deal.wall.shift();
  if (!first) throw new Error('tdh wall is empty at deal');
  dealer.hand.push(first);
  return {
    roomCode: input.roomCode,
    gameType: 'mahjong',
    playerCount,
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
    variant: 'tdh',
    dealerSeat,
    wall: deal.wall,
    wallCount: deal.wall.length,
    pendingClaims: null,
    lastDiscard: null,
    lastDraw: { seat: dealerSeat, tile: first, fromKong: false },
    scoreEvents: [],
    windowId: 'turn:1',
    windowSeq: 1,
    rngSeed: input.rngSeed,
    initialHands: deal.hands.map((h) => [...h]),
    ghostTypes: ghostTypesOfMode(rules.ghost, deal.indicator),
    ...(deal.indicator === undefined ? {} : { ghostIndicator: { ...deal.indicator } }),
  };
}
