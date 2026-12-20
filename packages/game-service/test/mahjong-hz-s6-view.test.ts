import { describe, expect, it } from 'vitest';
import {
  ProtocolError,
  validateOutbound,
  type MahjongPlayerView,
  type MahjongRulesConfig,
  type Tile,
} from '@fight-the-landlord/protocol';
import {
  DEFAULT_CHENGDU_HZ_RULES,
  DEFAULT_CHENGDU_RULES,
  DEFAULT_TUIDAOHU_RULES,
  createMahjongDeck,
  type MahjongSession,
} from '@fight-the-landlord/shared';
import { MahjongRuntime } from '../src/games/mahjong/runtime';
import { buildMahjongView } from '../src/games/mahjong/view';
import { buildMahjongRecord } from '../src/games/mahjong/record';

const runtime = new MahjongRuntime();
const RED: Tile = { s: 4, r: 1 };
const t = (s: 0 | 1 | 2, r: number): Tile => ({ s, r });

const ctx = (seat: number) => ({
  now: Date.now(),
  random: () => 0,
  governance: { normal: 1500, accel: 1000, trustee: 400, after: 3 },
  actorSeat: seat,
});

function hzRules(exchangeable: boolean): MahjongRulesConfig {
  const base = DEFAULT_CHENGDU_HZ_RULES;
  const hz = base.hz!;
  return {
    ...base,
    hz: { ...hz, hongzhong: { ...hz.hongzhong, exchangeable } },
  };
}

function isRed(tile: Tile): boolean {
  return tile.s === 4 && tile.r === 1;
}

function hzTestWall(): Tile[] {
  const pool = createMahjongDeck(); // 108 数牌
  const take = (s: 0 | 1 | 2, r: number): Tile => {
    const idx = pool.findIndex((x) => x.s === s && x.r === r);
    if (idx < 0) throw new Error(`test pool exhausted: ${s}-${r}`);
    return pool.splice(idx, 1)[0]!;
  };
  const hand = (reds: number, nums: Array<[0 | 1 | 2, number]>): Tile[] => {
    const out: Tile[] = [];
    for (let i = 0; i < reds; i += 1) out.push({ ...RED });
    for (const [s, r] of nums) out.push(take(s, r));
    return out;
  };
  const h0 = hand(3, [
    [0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [0, 6], [0, 7], [0, 8], [0, 9], [1, 1],
  ]);
  const h1 = hand(0, [
    [1, 1], [1, 2], [1, 3], [1, 1], [1, 2], [1, 3], [1, 4], [1, 5], [1, 6], [1, 7], [1, 8], [1, 9], [2, 1],
  ]);
  const h2 = hand(0, [
    [2, 1], [2, 2], [2, 3], [2, 2], [2, 3], [2, 4], [2, 5], [2, 6], [2, 7], [2, 8], [2, 9], [0, 1], [0, 2],
  ]);
  const h3 = hand(1, [
    [0, 8], [0, 9], [0, 7], [0, 6], [0, 5], [0, 4], [0, 3], [0, 2], [0, 1], [1, 4], [1, 5], [1, 6],
  ]);
  const wall = [...h0, ...h1, ...h2, ...h3, ...pool];
  expect(wall).toHaveLength(112);
  expect(wall.filter(isRed)).toHaveLength(4);
  return wall;
}

function makeHzExchangeSession(exchangeable: boolean): MahjongSession {
  return runtime.create({
    roomCode: 'S6V',
    gameType: 'mahjong',
    playerCount: 4,
    baseScore: 10,
    variant: 'xzdd_hz',
    players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isRobot: false })),
    rules: hzRules(exchangeable),
    random: () => 0,
    testTiles: hzTestWall(),
  });
}

function completeHzExchange(exchangeable: boolean): {
  session: MahjongSession;
  picks: Tile[][];
} {
  let s = makeHzExchangeSession(exchangeable);
  const picks: Tile[][] = [
    [RED, RED, RED],
    [t(1, 1), t(1, 2), t(1, 3)],
    [t(2, 1), t(2, 2), t(2, 3)],
    [RED, t(0, 8), t(0, 9)],
  ];
  for (const seat of [0, 1, 2, 3]) {
    s = runtime.applyAction(
      s,
      { kind: 'mahjong', action: { type: 'exchange', tiles: picks[seat]! } },
      ctx(seat),
    ).session;
  }
  return { session: s, picks };
}

function completeNormalExchange(): MahjongSession {
  let s = runtime.create({
    roomCode: 'S6N',
    gameType: 'mahjong',
    playerCount: 4,
    baseScore: 10,
    players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isRobot: false })),
    rules: DEFAULT_CHENGDU_RULES,
    random: () => 0,
    testTiles: createMahjongDeck(),
  });
  for (const seat of [0, 1, 2, 3]) {
    s = runtime.applyAction(s, runtime.autoAction(s, seat), ctx(seat)).session;
  }
  return s;
}

describe('S6 红中换三张视图/记录/出站', () => {
  it('hz exchangeable=true 真实动作流：视图 exchangeResult 保留红中并深拷贝，出站通过', () => {
    const { session, picks } = completeHzExchange(true);
    expect(session.state).toBe('lack');
    expect(session.exchangeResult?.picks[0]).toEqual([RED, RED, RED]);
    expect(session.exchangeResult?.picks[3]).toEqual([RED, t(0, 8), t(0, 9)]);

    for (const seat of [0, 1, 2, 3]) {
      const view = buildMahjongView(session, seat) as MahjongPlayerView;
      expect(view.state).toBe('lack');
      expect(view.exchangeResult?.direction).toBe('clockwise');
      expect(view.exchangeResult?.myPick).toEqual(picks[seat]);
      expect(view.exchangeResult?.myPick).not.toBe(picks[seat]);
      expect(view.exchangeResult?.myPick[0]).not.toBe(picks[seat]![0]);
      expect(view.hand.length).toBe(view.cardCounts[seat]);
      expect(() =>
        validateOutbound({ type: 'game.state_update', version: view.version, payload: view }),
      ).not.toThrow();
    }
    // 红中进入换后手牌：seat1 收到 seat0 的 3 红
    const view1 = buildMahjongView(session, 1) as MahjongPlayerView;
    expect(view1.hand.filter(isRed)).toHaveLength(3);
    // 机器人视图仍不带 exchangeResult
    const robot = runtime.buildRobotInput(session, 0);
    expect('exchangeResult' in robot.view).toBe(false);
    expect(JSON.stringify(robot)).not.toContain('exchangeResult');
    expect(JSON.stringify(robot)).not.toContain('myPick');
  });

  it('hz exchangeable=true：记录保留 34 位红中编码与规则，且不含 exchangeResult/myPick', () => {
    const { session } = completeHzExchange(true);
    const record = buildMahjongRecord(session);
    expect(record.variant).toBe('xzdd_hz');
    expect(record.rules.hz?.hongzhong.exchangeable).toBe(true);
    for (const seat of record.seats) {
      expect(seat.hand).toHaveLength(34);
      expect(seat.finalHand).toHaveLength(34);
    }
    // tileType(红中)=31：seat1 最终手牌含 3 红中，seat0 含 1 红中
    expect(record.seats[1]!.finalHand?.[31]).toBe('3');
    expect(record.seats[0]!.finalHand?.[31]).toBe('1');
    const json = JSON.stringify(record);
    expect(json).not.toContain('exchangeResult');
    expect(json).not.toContain('myPick');
  });

  it('hz exchangeable=false 视图含红 myPick 出站拒绝；同花数牌视图通过', () => {
    const { session } = completeHzExchange(true);
    // exchangeable=false 下真实动作流本就无法提交含红 picks；这里手动校验出站防线。
    const base = buildMahjongView(session, 0) as MahjongPlayerView;
    const withRed: MahjongPlayerView = {
      ...base,
      mahjongRules: hzRules(false),
      exchangeResult: {
        direction: 'clockwise',
        myPick: [
          { s: 4, r: 1 } as Tile,
          { s: 4, r: 1 } as Tile,
          { s: 4, r: 1 } as Tile,
        ],
      },
    };
    expect(() =>
      validateOutbound({ type: 'game.state_update', version: withRed.version, payload: withRed }),
    ).toThrow(ProtocolError);
    const withSameSuit: MahjongPlayerView = {
      ...base,
      mahjongRules: hzRules(false),
      exchangeResult: {
        direction: 'clockwise',
        myPick: [t(0, 1), t(0, 2), t(0, 3)],
      },
    };
    expect(() =>
      validateOutbound({ type: 'game.state_update', version: withSameSuit.version, payload: withSameSuit }),
    ).not.toThrow();
  });

  it('hz exchangeable=true 视图混花/风牌 myPick 出站拒绝', () => {
    const { session } = completeHzExchange(true);
    const base = buildMahjongView(session, 0) as MahjongPlayerView;
    for (const myPick of [
      [t(0, 1), t(1, 2), t(2, 3)],
      [{ s: 3, r: 1 } as Tile, t(0, 2), t(0, 3)],
    ]) {
      const view = { ...base, exchangeResult: { direction: 'clockwise', myPick } } as MahjongPlayerView;
      expect(() =>
        validateOutbound({ type: 'game.state_update', version: view.version, payload: view }),
      ).toThrow(/exchangeResult\.myPick/);
    }
  });

  it('普通 xzdd/tdh 视图含红 myPick 出站拒绝；普通 xzdd 真实交换视图回归', () => {
    const normal = completeNormalExchange();
    const view0 = buildMahjongView(normal, 0) as MahjongPlayerView;
    expect(view0.state).toBe('lack');
    expect(() =>
      validateOutbound({ type: 'game.state_update', version: view0.version, payload: view0 }),
    ).not.toThrow();
    const withRed = {
      ...view0,
      exchangeResult: { direction: 'clockwise', myPick: [RED, RED, RED] },
    } as MahjongPlayerView;
    expect(() =>
      validateOutbound({ type: 'game.state_update', version: withRed.version, payload: withRed }),
    ).toThrow(/exchangeResult\.myPick/);

    const tdhSession = runtime.create({
      roomCode: 'S6T',
      gameType: 'mahjong',
      playerCount: 4,
      baseScore: 10,
      variant: 'tdh',
      players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isRobot: false })),
      rules: DEFAULT_TUIDAOHU_RULES,
      random: () => 0,
      testTiles: createMahjongDeck(DEFAULT_TUIDAOHU_RULES),
    });
    const tdhView = buildMahjongView({ ...tdhSession, state: 'lack' }, 0) as MahjongPlayerView;
    const tdhWithRed = {
      ...tdhView,
      exchangeResult: { direction: 'clockwise', myPick: [RED, RED, RED] },
    } as MahjongPlayerView;
    expect(() =>
      validateOutbound({ type: 'game.state_update', version: tdhWithRed.version, payload: tdhWithRed }),
    ).toThrow(/exchangeResult\.myPick/);
  });
});
