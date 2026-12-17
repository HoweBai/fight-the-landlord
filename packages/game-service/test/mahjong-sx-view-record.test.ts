import { describe, expect, it } from 'vitest';
import { createSxDeck } from '@fight-the-landlord/shared';
import { parseMahjongRules, validateOutbound, type MahjongPlayerView, type Tile } from '@fight-the-landlord/protocol';
import { MahjongRuntime } from '../src/games/mahjong/runtime';

const runtime = new MahjongRuntime();
const t = (s: 0 | 1 | 2 | 3 | 4, r: number): Tile => ({ s, r });
const ctxOf = (seat: number) => ({
  now: Date.now(),
  random: () => 0,
  governance: { normal: 1500, accel: 1000, trustee: 400, after: 3 },
  actorSeat: seat,
});

function create(sx: Record<string, unknown> = {}) {
  const rules = parseMahjongRules({ preset: 'shanxi', sx });
  return runtime.create({
    roomCode: 'SX',
    gameType: 'mahjong',
    playerCount: 4,
    baseScore: 10,
    players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isRobot: false })),
    rules,
    variant: 'sx',
    random: () => 0,
    testTiles: createSxDeck(),
  });
}

function feed(s: ReturnType<typeof create>) {
  for (const seat of [1, 2, 3]) {
    s.players[seat]!.hand = [
      t(0, 4), t(0, 5), t(0, 6), t(1, 4), t(1, 5), t(1, 6),
      t(2, 4), t(2, 5), t(2, 6), t(3, 1), t(3, 2), t(3, 3), t(3, 4),
    ];
  }
  return s;
}

function waitHand(): Tile[] {
  // 万123 + 万456 + 筒789 + 条111 + 筒1（听 1 筒，平胡）
  return [
    t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6),
    t(1, 7), t(1, 8), t(1, 9),
    t(2, 1), t(2, 1), t(2, 1), t(1, 1),
  ];
}

describe('game-service 山西麻将视图/记录', () => {
  it('视图 variant/lackSuits/mahjongRules.sx/declaredTing；outbound 校验通过', () => {
    const s = create({ tingMode: 'required' });
    const view = runtime.buildView(s, s.dealerSeat) as MahjongPlayerView;
    expect(view.variant).toBe('sx');
    expect(view.lackSuits).toEqual([null, null, null, null]);
    expect(view.mahjongRules.sx?.tingMode).toBe('required');
    expect(view.declaredTing).toEqual([false, false, false, false]);
    expect(view.lastDrawTile).toBeDefined();
    expect(() =>
      validateOutbound({ type: 'game.state_update', version: 1, payload: view }),
    ).not.toThrow();
    const robot = runtime.buildRobotInput(s, s.dealerSeat);
    expect((robot.features as { variant?: string }).variant).toBe('sx');
  });

  it('declareTingTiles 仅当前行动者可报听时输出；报听后不再给出碰/杠候选；declaredTing 全座位', () => {
    const s = feed(create({ tingMode: 'required' }));
    s.players[0]!.hand = [...waitHand(), t(2, 8)];
    s.wall = Array.from({ length: 20 }, () => t(2, 9));
    s.wallCount = 20;
    s.state = 'play';
    s.currentPlayer = 0;
    s.lastDraw = { seat: 0, tile: t(2, 8), fromKong: false };
    const view0 = runtime.buildView(s, 0) as MahjongPlayerView;
    expect(view0.declareTingTiles?.map((x) => `${x.s}-${x.r}`)).toContain('2-8');
    expect(runtime.buildView(s, 1) as MahjongPlayerView).not.toHaveProperty('declareTingTiles');

    const after = runtime.applyAction(
      s,
      { kind: 'mahjong', action: { type: 'declareTing', tile: t(2, 8) } },
      ctxOf(0),
    ).session;
    let views: MahjongPlayerView[] = [];
    try {
      views = [0, 1, 2, 3].map((seat) => runtime.buildView(after, seat) as MahjongPlayerView);
    } catch (err) {
      throw err;
    }
    expect(views.every((v) => v.declaredTing?.[0] === true)).toBe(true);
    expect(views.every((v) => v.declareTingTiles === undefined)).toBe(true);

    // 已报听玩家摸牌后只能自摸/弃摸牌：不再有碰/杠候选（仅可胡时给 hu）
    const tinged = after.players[0]!;
    tinged.hand.push(t(1, 1));
    after.state = 'play';
    after.currentPlayer = 0;
    after.lastDraw = { seat: 0, tile: t(1, 1), fromKong: false };
    const v0 = runtime.buildView(after, 0) as MahjongPlayerView;
    expect(v0.claimsForMe.some((o) => o.claim === 'gang' || o.claim === 'peng')).toBe(false);
    expect(v0.claimsForMe.some((o) => o.claim === 'hu')).toBe(true);
  });

  it('tingSeats：required 模式只广播已报听座位；none 模式按 isTing；本人 tingTiles 输出', () => {
    const required = feed(create({ tingMode: 'required' }));
    required.players[0]!.hand = waitHand();
    required.players[0]!.declaredTing = false;
    expect((runtime.buildView(required, 1) as MahjongPlayerView).tingSeats).not.toContain(0);
    const declared = feed(create({ tingMode: 'required' }));
    declared.players[0]!.hand = waitHand();
    declared.players[0]!.declaredTing = true;
    const v1 = runtime.buildView(declared, 1) as MahjongPlayerView;
    expect(v1.tingSeats).toContain(0);
    const own = runtime.buildView(declared, 0) as MahjongPlayerView;
    expect(own.tingTiles?.map((x) => `${x.s}-${x.r}`)).toEqual(['1-1']);

    const none = feed(create());
    none.players[0]!.hand = waitHand();
    expect((runtime.buildView(none, 1) as MahjongPlayerView).tingSeats).toContain(0);
  });

  it('claimsForMe：点炮胡/碰/杠/过与自摸胡候选', () => {
    const s = feed(create({ allowDiscardWin: true }));
    s.players[0]!.hand = [t(1, 1), t(1, 4), t(1, 5), t(1, 6), t(2, 4), t(2, 5), t(2, 6), t(3, 1), t(3, 2), t(3, 3), t(3, 4), t(4, 1), t(4, 2), t(4, 3)];
    s.players[0]!.hand = s.players[0]!.hand.slice(0, 14);
    s.players[1]!.hand = [...waitHand()];
    s.players[2]!.hand = [t(1, 1), t(1, 1), t(1, 1), t(0, 4), t(0, 5), t(0, 6), t(2, 4), t(2, 5), t(2, 6), t(3, 1), t(3, 2), t(3, 3), t(3, 4)];
    s.players[3]!.hand = [t(1, 1), t(1, 1), t(0, 4), t(0, 5), t(0, 6), t(2, 4), t(2, 5), t(2, 6), t(3, 1), t(3, 2), t(3, 3), t(3, 4), t(4, 1)];
    s.wall = Array.from({ length: 20 }, () => t(2, 9));
    s.wallCount = 20;
    s.state = 'play';
    s.currentPlayer = 0;
    s.lastDraw = { seat: 0, tile: t(1, 1), fromKong: false };
    const after = runtime.applyAction(
      s,
      { kind: 'mahjong', action: { type: 'discard', tile: t(1, 1) } },
      ctxOf(0),
    ).session;
    expect(after.state).toBe('claim');
    const v1 = runtime.buildView(after, 1) as MahjongPlayerView;
    expect(v1.claimsForMe.some((o) => o.claim === 'hu')).toBe(true);
    expect(v1.claimsForMe.some((o) => o.claim === 'pass')).toBe(true);
    const v2 = runtime.buildView(after, 2) as MahjongPlayerView;
    expect(v2.claimsForMe.some((o) => o.claim === 'gang')).toBe(true);
    const v3 = runtime.buildView(after, 3) as MahjongPlayerView;
    expect(v3.claimsForMe.some((o) => o.claim === 'peng')).toBe(true);

    // play 阶段自摸胡候选
    const play = create();
    play.state = 'play';
    play.currentPlayer = 0;
    play.players[0]!.hand = [...waitHand(), t(1, 1)];
    play.lastDraw = { seat: 0, tile: t(1, 1), fromKong: false };
    const v0 = runtime.buildView(play, 0) as MahjongPlayerView;
    expect(v0.claimsForMe.some((o) => o.claim === 'hu')).toBe(true);
  });

  it('记录：variant=sx、34 位手牌、endReason=win、resultSummary 取 settle', () => {
    const s = create();
    s.state = 'play';
    s.currentPlayer = 0;
    s.dealerSeat = 0;
    s.players[0]!.hand = [
      t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6),
      t(1, 7), t(1, 8), t(1, 9),
      t(2, 1), t(2, 1), t(2, 1), t(1, 2), t(1, 2),
    ];
    s.initialHands = s.players.map((p) => p.hand.slice(0, 13));
    s.lastDraw = { seat: 0, tile: t(1, 2), fromKong: false };
    const tr = runtime.applyAction(s, { kind: 'mahjong', action: { type: 'selfDrawHu' } }, ctxOf(0));
    expect(tr.ended).toBe(true);
    const record = runtime.buildRecord(tr.session) as unknown as {
      variant?: string;
      rules: { preset: string; sx?: unknown };
      seats: Array<{ hand: string; finalHand?: string; huHistory?: unknown[] }>;
      resultSummary: { endReason: string; liuju: boolean; fanDetails: unknown[] };
    };
    expect(record.variant).toBe('sx');
    expect(record.rules.preset).toBe('shanxi');
    expect(record.rules.sx).toBeDefined();
    expect(record.seats[0]!.hand).toHaveLength(34);
    expect(record.seats[0]!.finalHand).toHaveLength(34);
    expect(record.seats[0]!.huHistory).toHaveLength(1);
    expect(record.resultSummary.endReason).toBe('win');
    expect(record.resultSummary.liuju).toBe(false);
    expect(record.resultSummary.fanDetails).toHaveLength(1);
    const settled = runtime.settle(tr.session) as unknown as {
      variant?: string;
      rulesPreset?: string;
      scoreChanges: Array<{ delta: number }>;
    };
    expect(settled.variant).toBe('sx');
    expect(settled.rulesPreset).toBe('shanxi');
    expect(settled.scoreChanges.map((c) => c.delta)).toEqual([60, -20, -20, -20]);
  });

  it('runtime.create 拒绝 sx 与错 preset 规则', () => {
    expect(() =>
      runtime.create({
        roomCode: 'BAD',
        gameType: 'mahjong',
        playerCount: 4,
        baseScore: 10,
        players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isRobot: false })),
        rules: parseMahjongRules({ preset: 'chengdu' }),
        variant: 'sx',
        random: () => 0,
        testTiles: createSxDeck(),
      }),
    ).toThrow();
  });
});
