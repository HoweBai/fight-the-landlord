import { describe, expect, it } from 'vitest';
import { parseMahjongRules, type Tile } from '@fight-the-landlord/protocol';
import { createMahjongSession, type MahjongSession } from '../session';
import { applyMahjongAction } from '../actions';
import { settleMahjong } from '../settle';
import { dealTdh, createTdhDeck } from './deck';

const t = (s: 0 | 1 | 2 | 3 | 4, r: number): Tile => ({ s, r });

function rules(tdh: Record<string, unknown> = {}) {
  return parseMahjongRules({ preset: 'tuidaohu', tdh });
}

function makeWall(hands: Tile[][], extra: Tile[]): Tile[] {
  const used = [...hands.flat(), ...extra];
  const key = (x: Tile) => `${x.s}-${x.r}`;
  const remaining = [...createTdhDeck()];
  for (const tile of used) {
    const idx = remaining.findIndex((r) => key(r) === key(tile));
    if (idx < 0) throw new Error(`tile unavailable: ${key(tile)}`);
    remaining.splice(idx, 1);
  }
  return [...hands.flat(), ...extra, ...remaining];
}

function make2p(hand0: Tile[], hand1: Tile[], draw: Tile, overTdh: Record<string, unknown> = {}): MahjongSession {
  const wall = makeWall([hand0, hand1], [draw]);
  return createMahjongSession({
    roomCode: 'T2',
    baseScore: 10,
    players: [
      { id: 'p0', seat: 0, isBot: false },
      { id: 'p1', seat: 1, isBot: false },
    ],
    rules: rules(overTdh),
    variant: 'tdh',
    playerCount: 2,
    random: () => 0,
    testWall: wall,
  });
}

const hand0Junk = (): Tile[] => [
  t(0, 1), t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7),
  t(0, 8), t(0, 9), t(1, 1), t(1, 2), t(1, 3),
];
const hand1Junk = (): Tile[] => [
  t(0, 2), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8),
  t(0, 9), t(1, 2), t(1, 3), t(1, 4), t(1, 5),
];

describe('tdh two-player core', () => {
  it('发牌 2×13 + 110；庄家首摸后墙 109；庄家 ∈ {0,1}', () => {
    const deck = createTdhDeck();
    const deal = dealTdh(() => 0.5, deck, 2);
    expect(deal.hands).toHaveLength(2);
    expect(deal.hands.every((h) => h.length === 13)).toBe(true);
    expect(deal.wall).toHaveLength(110);

    const s = make2p(hand0Junk(), hand1Junk(), t(2, 1));
    expect(s.playerCount).toBe(2);
    expect(s.dealerSeat).toBe(0);
    expect(s.players.map((p) => p.hand.length)).toEqual([14, 13]);
    expect(s.wall).toHaveLength(109);
  });

  it('2 人轮转 (seat+1)%2', () => {
    const s = make2p(hand0Junk(), hand1Junk(), t(2, 1));
    const next = applyMahjongAction(s, 0, { type: 'discard', tile: t(0, 1) }, () => 0);
    expect(next.currentPlayer).toBe(1);
    expect(next.wall).toHaveLength(108);
  });

  it('2 人自摸：对手付 1 份，结算长度 2 零和', () => {
    const winning = [
      t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8),
      t(0, 9), t(1, 1), t(1, 1), t(1, 1), t(1, 2),
    ];
    const s = make2p(winning, hand1Junk(), t(1, 2));
    const ended = applyMahjongAction(s, 0, { type: 'selfDrawHu' }, () => 0);
    expect(ended.state).toBe('ended');
    const settled = settleMahjong(ended);
    expect(settled.playerCount).toBe(2);
    expect(settled.scoreChanges).toHaveLength(2);
    expect(settled.scoreChanges[0]!.delta).toBeGreaterThan(0);
    expect(settled.scoreChanges[0]!.delta + settled.scoreChanges[1]!.delta).toBe(0);
    const hu = settled.events.find((e) => e.kind === 'hu');
    expect(hu?.payers).toHaveLength(1);
    expect(hu?.payers[0]).toMatchObject({ seat: 1, amount: settled.scoreChanges[0]!.delta });
  });

  it('2 人暗杠：只有对手付款 2×底', () => {
    const h0 = [t(0, 1), t(0, 1), t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8), t(1, 1), t(1, 2), t(1, 3)];
    const s = make2p(h0, hand1Junk(), t(0, 1));
    const next = applyMahjongAction(s, 0, { type: 'concealedGang', tile: t(0, 1) }, () => 0);
    const gang = next.scoreEvents.find((e) => e.kind === 'gang');
    expect(gang?.payers).toEqual([{ seat: 1, amount: 20 }]);
  });

  it('2 人抢杠：被抢者付 1 份（不再包三家）', () => {
    const h0 = [t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8), t(0, 9), t(1, 4), t(1, 5), t(1, 6), t(1, 7)];
    const h1 = [t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8), t(0, 9), t(1, 1), t(1, 1), t(1, 1), t(1, 2), t(1, 2)];
    const s = make2p(h0, h1, t(2, 1));
    // 手工构造：seat0 已碰 1万，摸到第 4 张 1万补杠；seat1 听 1万/4万
    s.players[0]!.hand = [t(0, 1), t(1, 4), t(1, 5), t(1, 6), t(1, 7)];
    s.players[0]!.melds = [{ kind: 'peng', tiles: [t(0, 1), t(0, 1), t(0, 1)], fromSeat: 1 }];
    // seat1 13 张等待 1万/4万：234 567 89 + 1万 组成 123/456/789 + 111 + 22
    s.players[1]!.hand = [t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8), t(0, 9), t(1, 1), t(1, 1), t(1, 1), t(1, 2), t(1, 2)];
    s.currentPlayer = 0;
    s.lastDraw = { seat: 0, tile: t(0, 1), fromKong: false };
    s.state = 'play';
    const robWindow = applyMahjongAction(s, 0, { type: 'addedGang', tile: t(0, 1) }, () => 0);
    expect(robWindow.state).toBe('claim');
    expect(robWindow.pendingClaims?.kind).toBe('rob');
    const resolved = applyMahjongAction(robWindow, 1, { type: 'claim', claim: 'hu' }, () => 0);
    expect(resolved.state).toBe('ended');
    const hu = resolved.scoreEvents.find((e) => e.kind === 'hu');
    expect(hu?.payers).toHaveLength(1);
    expect(hu?.payers[0]!.seat).toBe(0);
    // 抢杠包其余玩家 = (2-1) 份
    expect(hu?.payers[0]!.amount).toBe(10 * (hu!.multiplier as number));
  });
});
