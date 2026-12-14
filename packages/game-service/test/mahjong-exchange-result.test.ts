import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CHENGDU_RULES,
  createMahjongDeck,
  finishMahjong,
  settleMahjong,
  type MahjongSession,
} from '@fight-the-landlord/shared';
import {
  validateOutbound,
  type MahjongPlayerView,
  type Tile,
} from '@fight-the-landlord/protocol';
import { MahjongRuntime } from '../src/games/mahjong/runtime';
import { buildMahjongView } from '../src/games/mahjong/view';
import { buildMahjongRecord } from '../src/games/mahjong/record';

const runtime = new MahjongRuntime();
const ctx = (seat: number) => ({
  now: Date.now(),
  random: () => 0,
  governance: { normal: 1500, accel: 1000, trustee: 400, after: 3 },
  actorSeat: seat,
});

function makeExchangeSession(): MahjongSession {
  return runtime.create({
    roomCode: 'EX1',
    gameType: 'mahjong',
    playerCount: 4,
    baseScore: 10,
    players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isRobot: false })),
    rules: DEFAULT_CHENGDU_RULES,
    random: () => 0,
    testTiles: createMahjongDeck(),
  });
}

function completeExchange(session: MahjongSession): {
  session: MahjongSession;
  picks: Tile[][];
} {
  let s = session;
  const picks: Tile[][] = [[], [], [], []];
  for (const seat of [0, 1, 2, 3]) {
    const action = runtime.autoAction(s, seat);
    if (action.kind !== 'mahjong' || action.action.type !== 'exchange') {
      throw new Error(`expected exchange action for seat ${seat}`);
    }
    picks[seat] = [...action.action.tiles];
    s = runtime.applyAction(s, action, ctx(seat)).session;
  }
  return { session: s, picks };
}

describe('exchangeResult 视图投影（v21 随附协议片）', () => {
  it('lack 阶段：四座各只拿到自己的 myPick；方向一致；通过出站校验', () => {
    const { session, picks } = completeExchange(makeExchangeSession());
    expect(session.state).toBe('lack');
    expect(session.exchangeResult?.direction).toBe('clockwise');

    const views = [0, 1, 2, 3].map((seat) => buildMahjongView(session, seat));
    for (const [seat, view] of views.entries()) {
      expect(view.state).toBe('lack');
      expect(view.exchangeResult, `seat ${seat} 应有本人摘要`).toBeDefined();
      expect(view.exchangeResult!.direction).toBe('clockwise');
      expect(view.exchangeResult!.myPick).toEqual(picks[seat]);
      expect(view.exchangeResult!.myPick).not.toBe(session.exchangeResult!.picks[seat]);
      expect(view.exchangeResult!.myPick[0]).not.toBe(session.exchangeResult!.picks[seat]![0]);
      expect(view.exchangeResult!.myPick.every((t) => t.s === picks[seat]![0]!.s)).toBe(true);
      // 视图里不得出现 picks 全集或 exchangePick 内部字段。
      const json = JSON.stringify(view);
      expect(json).not.toContain('"exchangePick"');
      expect(json).not.toContain('"picks"');
      expect(() =>
        validateOutbound({ type: 'game.state_update', version: view.version, payload: view }),
      ).not.toThrow();
    }
    // 四座 myPick 是各自提交的牌（互不串）。
    for (let seat = 0; seat < 4; seat += 1) {
      const others = views[seat]!.exchangeResult!.myPick;
      for (let other = 0; other < 4; other += 1) {
        if (other === seat) continue;
        // 同一花色下不同座位可能同名牌；比较对象引用即可证明不是同一数组。
        expect(others, `seat ${seat} 不得直接引用 seat ${other} 的 picks`).not.toBe(picks[other]);
      }
    }
  });

  it('进入 play 后视图不再携带 exchangeResult（离开 lack 即消失）', () => {
    const { session } = completeExchange(makeExchangeSession());
    let s = session;
    for (const seat of [0, 1, 2, 3]) {
      const action = runtime.autoAction(s, seat);
      s = runtime.applyAction(s, action, ctx(seat)).session;
    }
    expect(s.state).toBe('play');
    for (const seat of [0, 1, 2, 3]) {
      const view = buildMahjongView(s, seat) as MahjongPlayerView;
      expect('exchangeResult' in view, `seat ${seat}`).toBe(false);
    }
  });

  it('旧会话缺 exchangeResult 字段：lack 视图不带该 key', () => {
    const { session } = completeExchange(makeExchangeSession());
    const legacy = { ...session };
    delete legacy.exchangeResult;
    const view = buildMahjongView(legacy, 0);
    expect('exchangeResult' in view).toBe(false);
  });

  it('结算 / 记录信封与机器人公开特征均不含 exchangeResult / myPick', () => {
    const { session } = completeExchange(makeExchangeSession());
    const ended = finishMahjong(session, Date.now());
    const settlement = settleMahjong(ended);
    const settlementJson = JSON.stringify(settlement);
    expect(settlementJson).not.toContain('exchangeResult');
    expect(settlementJson).not.toContain('myPick');
    const recordJson = JSON.stringify(buildMahjongRecord(session));
    expect(recordJson).not.toContain('exchangeResult');
    expect(recordJson).not.toContain('myPick');
    for (const seat of [0, 1, 2, 3]) {
      const robot = runtime.buildRobotInput(session, seat);
      const featuresJson = JSON.stringify(robot.features);
      const viewJson = JSON.stringify(robot.view);
      expect(featuresJson, `robot features seat ${seat}`).not.toContain('exchangeResult');
      expect(featuresJson, `robot features seat ${seat}`).not.toContain('myPick');
      expect(viewJson, `robot view seat ${seat}`).not.toContain('exchangeResult');
      expect(viewJson, `robot view seat ${seat}`).not.toContain('myPick');
    }
  });
});
