import { describe, expect, it } from 'vitest';
import { createTdhDeck } from '@fight-the-landlord/shared';
import { parseMahjongRules, validateOutbound, type MahjongPlayerView, type Tile } from '@fight-the-landlord/protocol';
import { MahjongRuntime } from '../src/games/mahjong/runtime';

const runtime = new MahjongRuntime();
const t = (s: 0 | 1 | 2 | 3 | 4, r: number): Tile => ({ s, r });
const E = t(3, 1);
const ctxOf = (seat: number) => ({
  now: Date.now(),
  random: () => 0,
  governance: { normal: 1500, accel: 1000, trustee: 400, after: 3 },
  actorSeat: seat,
});

function create(tdh: Record<string, unknown> = {}) {
  const rules = parseMahjongRules({ preset: 'tuidaohu', tdh });
  return runtime.create({
    roomCode: 'TDH',
    gameType: 'mahjong',
    playerCount: 4,
    baseScore: 10,
    players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isRobot: false })),
    rules,
    variant: 'tdh',
    random: () => 0,
    testTiles: createTdhDeck(),
  });
}

describe('game-service 推倒胡视图/记录', () => {
  it('视图 variant/lackSuits/mahjongRules.tdh/lastDrawTile；outbound 校验通过', () => {
    const s = create({ allowChi: true });
    const view = runtime.buildView(s, s.dealerSeat) as MahjongPlayerView;
    expect(view.variant).toBe('tdh');
    expect(view.lackSuits).toEqual([null, null, null, null]);
    expect(view.mahjongRules.tdh?.allowChi).toBe(true);
    expect(view.lastDrawTile).toBeDefined();
    expect(() =>
      validateOutbound({ type: 'game.state_update', version: 1, payload: view }),
    ).not.toThrow();
    const robot = runtime.buildRobotInput(s, s.dealerSeat);
    expect((robot.features as { variant?: string }).variant).toBe('tdh');
  });

  it('claimsForMe：吃候选带 tile+tiles；自摸/暗杠/补杠候选；听牌可算', () => {
    const s = create({ allowChi: true, allowDiscardWin: true });
    s.players[0]!.hand = [t(0, 3), t(1, 9), t(1, 9), t(2, 5), t(2, 5), t(2, 6), t(2, 6), t(2, 7), t(2, 7), E, t(3, 2), t(3, 3), t(3, 4), t(4, 1)];
    s.players[1]!.hand = [t(0, 1), t(0, 2), t(0, 5), t(0, 6), t(1, 1), t(1, 2), t(1, 3), t(2, 1), t(2, 2), t(2, 3), E, t(3, 2), t(3, 3)];
    s.players[2]!.hand = [...s.players[1]!.hand];
    s.players[3]!.hand = [...s.players[1]!.hand];
    s.currentPlayer = 0;
    s.state = 'play';
    s.lastDraw = { seat: 0, tile: t(4, 1), fromKong: false };
    const afterDiscard = runtime.applyAction(s, { kind: 'mahjong', action: { type: 'discard', tile: t(0, 3) } }, ctxOf(0)).session;
    const view1 = runtime.buildView(afterDiscard, 1) as MahjongPlayerView;
    const chi = view1.claimsForMe.find((o) => o.claim === 'chi');
    expect(chi).toMatchObject({ claim: 'chi', tile: t(0, 3), tiles: [t(0, 1), t(0, 2)] });
    expect(view1.claimsForMe.some((o) => o.claim === 'pass')).toBe(true);

    // play 阶段：自摸 + 暗杠 + 补杠
    const play = create();
    play.state = 'play';
    play.currentPlayer = 0;
    play.players[0]!.melds = [{ kind: 'peng', tiles: [t(0, 5), t(0, 5), t(0, 5)], fromSeat: 1 }];
    play.players[0]!.hand = [E, E, E, E, t(0, 5), t(0, 6), t(0, 7), t(0, 8), t(0, 9), t(1, 1), t(1, 1), t(1, 1)];
    play.lastDraw = { seat: 0, tile: t(1, 1), fromKong: false };
    play.wall = Array.from({ length: 20 }, () => t(2, 9));
    play.wallCount = 20;
    const view0 = runtime.buildView(play, 0) as MahjongPlayerView;
    const g1 = view0.claimsForMe.filter((o) => o.claim === 'gang');
    expect(g1.some((o) => o.tile?.s === 3 && o.tile.r === 1)).toBe(true);
    expect(g1.some((o) => o.tile?.s === 0 && o.tile.r === 5)).toBe(true);

    // 听牌：123筒 456筒 789筒 111条 + 单吊万1
    const ting = create();
    ting.players[0]!.hand = [t(1, 1), t(1, 2), t(1, 3), t(1, 4), t(1, 5), t(1, 6), t(1, 7), t(1, 8), t(1, 9), t(2, 1), t(2, 1), t(2, 1), t(0, 1)];
    ting.players[0]!.melds = [];
    const tingView = runtime.buildView(ting, 0) as MahjongPlayerView;
    expect(tingView.tingTiles?.map((x) => `${x.s}-${x.r}`)).toEqual(['0-1']);
    expect(tingView.tingSeats).toContain(0);
  });

  it('记录：variant=tdh、34 位手牌、endReason=win、resultSummary 取 settle', () => {
    const s = create();
    s.state = 'play';
    s.currentPlayer = 0;
    s.dealerSeat = 0;
    s.players[0]!.hand = [t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8), t(0, 9), t(1, 1), t(1, 1), t(1, 1), t(2, 2), t(2, 2)];
    s.initialHands = s.players.map((p) => p.hand.slice(0, 13));
    s.lastDraw = { seat: 0, tile: t(2, 2), fromKong: false };
    const tr = runtime.applyAction(s, { kind: 'mahjong', action: { type: 'selfDrawHu' } }, ctxOf(0));
    expect(tr.ended).toBe(true);
    const record = runtime.buildRecord(tr.session) as unknown as {
      variant?: string;
      seats: Array<{ hand: string; finalHand?: string; huHistory?: unknown[] }>;
      resultSummary: { endReason: string; liuju: boolean; fanDetails: unknown[] };
    };
    expect(record.variant).toBe('tdh');
    expect(record.seats[0]!.hand).toHaveLength(34);
    expect(record.seats[0]!.finalHand).toHaveLength(34);
    expect(record.seats[0]!.huHistory).toHaveLength(1);
    expect(record.resultSummary.endReason).toBe('win');
    expect(record.resultSummary.liuju).toBe(false);
    expect(record.resultSummary.fanDetails).toHaveLength(1);
    const settled = runtime.settle(tr.session) as unknown as { variant?: string; scoreChanges: Array<{ delta: number }> };
    expect(settled.variant).toBe('tdh');
    expect(settled.scoreChanges.map((c) => c.delta)).toEqual([120, -40, -40, -40]);
  });
});
