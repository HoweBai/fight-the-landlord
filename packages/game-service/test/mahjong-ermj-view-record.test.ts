import { describe, expect, it } from 'vitest';
import { createErmjDeck } from '@fight-the-landlord/shared';
import {
  parseMahjongRules,
  validateOutbound,
  type MahjongPlayerView,
  type MahjongRecordEnvelope,
  type Tile,
} from '@fight-the-landlord/protocol';
import { MahjongRuntime } from '../src/games/mahjong/runtime';

const runtime = new MahjongRuntime();
const w = (r: number): Tile => ({ s: 0, r });
const f = (r: number): Tile => ({ s: 3, r });
const j = (r: number): Tile => ({ s: 4, r });
const rep = (tile: Tile, n: number): Tile[] => Array.from({ length: n }, () => ({ ...tile }));

function create(ermj: Record<string, unknown> = {}) {
  const rules = parseMahjongRules({ preset: 'ermj', ermj });
  return runtime.create({
    roomCode: 'EM',
    gameType: 'mahjong',
    playerCount: 2,
    baseScore: 10,
    players: [0, 1].map((seat) => ({ id: `p${seat}`, seat, isRobot: false })),
    rules,
    variant: 'ermj',
    random: () => 0,
    testTiles: createErmjDeck(),
  });
}

describe('game-service 二人麻将视图/记录', () => {
  it('2 座视图：字段长度/playerCount:2/variant/规则快照；outbound 校验通过；机器人特征', () => {
    const s = create();
    expect(s.playerCount).toBe(2);
    const view = runtime.buildView(s, s.dealerSeat) as MahjongPlayerView;
    expect(view.playerCount).toBe(2);
    expect(view.variant).toBe('ermj');
    expect(view.cardCounts).toHaveLength(2);
    expect(view.trustees).toHaveLength(2);
    expect(view.lackSuits).toEqual([null, null]);
    expect(view.melds).toHaveLength(2);
    expect(view.discards).toHaveLength(2);
    expect(view.isOut).toHaveLength(2);
    expect(view.wallCount).toBe(37);
    expect(view).not.toHaveProperty('declaredTing');
    expect(view).not.toHaveProperty('exchangeResult');
    expect(view.mahjongRules.preset).toBe('ermj');
    expect(() =>
      validateOutbound({ type: 'game.state_update', version: 1, payload: view }),
    ).not.toThrow();
    const all = runtime.buildAllViews(s) as MahjongPlayerView[];
    expect(all).toHaveLength(2);
    const robot = runtime.buildRobotInput(s, s.dealerSeat);
    expect((robot.features as { variant?: string }).variant).toBe('ermj');
  });

  it('人数错配：runtime.create 拒绝 ermj+4 / xzdd+2', () => {
    const rules = parseMahjongRules({ preset: 'ermj' });
    expect(() =>
      runtime.create({
        roomCode: 'EM2',
        gameType: 'mahjong',
        playerCount: 4,
        baseScore: 10,
        players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isRobot: false })),
        rules,
        variant: 'ermj',
        random: () => 0,
      }),
    ).toThrow(/playerCount/);
    expect(() =>
      runtime.create({
        roomCode: 'EM3',
        gameType: 'mahjong',
        playerCount: 2,
        baseScore: 10,
        players: [0, 1].map((seat) => ({ id: `p${seat}`, seat, isRobot: false })),
        rules: parseMahjongRules({ preset: 'chengdu' }),
        variant: 'xzdd',
        random: () => 0,
      }),
    ).toThrow(/playerCount/);
  });

  it('claimsForMe：吃多条候选（allowChi=false 无吃）；风/箭暗杠与补杠；过水锁无胡候选；封顶 F′', () => {
    const s = create({ fanCap: 10 });
    // 手牌给 seat0：可吃 2万3万 + 4 张东（暗杠）+ 碰中 + 手中中（补杠）
    s.players[0]!.hand = [w(2), w(3), ...rep(f(1), 4), ...rep(j(1), 2), w(5), w(6), w(7)];
    s.players[1]!.hand = [w(1), ...rep(w(9), 4)];
    s.players[0]!.melds = [{ kind: 'peng', tiles: [j(1), j(1), j(1)], fromSeat: 1 }];
    s.players[1]!.discards = [];
    s.wall = [...rep(w(8), 5)];
    s.wallCount = s.wall.length;
    s.state = 'play';
    s.currentPlayer = 1;
    // seat1 打 1万 → seat0 可吃 23万
    let next = runtime.applyAction(
      s,
      { kind: 'mahjong', action: { type: 'discard', tile: w(1) } },
      { now: Date.now(), random: () => 0, governance: { normal: 1500, accel: 1000, trustee: 400, after: 3 }, actorSeat: 1 },
    ).session;
    const v0 = runtime.buildView(next, 0) as MahjongPlayerView;
    const chis = v0.claimsForMe.filter((o) => o.claim === 'chi');
    expect(chis.length).toBeGreaterThan(0);
    for (const c of chis) {
      expect(c.tile).toEqual(w(1));
      expect(c.tiles).toHaveLength(2);
    }
    expect(v0.claimsForMe.some((o) => o.claim === 'hu')).toBe(false);
    // allowChi=false 无吃候选
    const noChi = create({ allowChi: false });
    noChi.players[0]!.hand = [w(2), w(3), w(5), w(6), w(7), w(8), w(9), f(1), f(1), f(1), f(2), f(2), f(2)];
    noChi.players[1]!.hand = [w(1), ...rep(w(9), 3), ...rep(w(8), 2), f(3), f(3), f(3)];
    noChi.wall = [...rep(w(4), 5)];
    noChi.wallCount = 5;
    noChi.state = 'play';
    noChi.currentPlayer = 1;
    const n2 = runtime.applyAction(
      noChi,
      { kind: 'mahjong', action: { type: 'discard', tile: w(1) } },
      { now: Date.now(), random: () => 0, governance: { normal: 1500, accel: 1000, trustee: 400, after: 3 }, actorSeat: 1 },
    ).session;
    const nv = runtime.buildView(n2, 0) as MahjongPlayerView;
    expect(nv.claimsForMe.some((o) => o.claim === 'chi')).toBe(false);
    // 自摸回合候选：风/箭暗杠与补杠（吃碰后禁杠由 lastDraw 控制）
    const g = create();
    g.players[0]!.hand = [...rep(f(1), 4), ...rep(j(2), 3), w(1), w(2), w(3), w(4), w(5), w(6), w(7)];
    g.players[0]!.melds = [{ kind: 'peng', tiles: [j(2), j(2), j(2)], fromSeat: 1 }];
    g.players[1]!.hand = rep(w(9), 13);
    g.wall = [...rep(w(8), 10)];
    g.wallCount = 10;
    g.state = 'play';
    g.currentPlayer = 0;
    g.lastDraw = { seat: 0, tile: f(1), fromKong: false };
    const gv = runtime.buildView(g, 0) as MahjongPlayerView;
    const gangs = gv.claimsForMe.filter((o) => o.claim === 'gang');
    expect(gangs.some((o) => o.tile!.s === 3 && o.tile!.r === 1)).toBe(true); // 暗杠 东（字牌 27..30）
    expect(gangs.some((o) => o.tile!.s === 4 && o.tile!.r === 2)).toBe(true); // 补杠 发财（箭 31..33）
    // 过水锁：锁存时无胡候选
    g.players[0]!.ermjPassHuLocked = true;
    const locked = create();
    locked.players[0]!.hand = [w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), ...rep(f(1), 3), j(3)];
    locked.players[0]!.ermjPassHuLocked = true;
    locked.players[1]!.hand = [...rep(w(1), 3), w(2), w(3), w(4), w(5), w(6), w(7), ...rep(f(2), 3)];
    locked.wall = [...rep(w(8), 3)];
    locked.wallCount = 3;
    locked.state = 'claim';
    locked.pendingClaims = {
      kind: 'claim',
      discard: j(3),
      fromSeat: 1,
      candidates: [0],
      responses: [],
    };
    const lv = runtime.buildView(locked, 0) as MahjongPlayerView;
    expect(lv.claimsForMe.some((o) => o.claim === 'hu')).toBe(false);
    expect(lv.claimsForMe.some((o) => o.claim === 'pass')).toBe(true);
    // 封顶：ting maxFan 截断 & 自摸候选 fan 为 cappedFan
    const capped = create({ fanCap: 10 });
    capped.players[0]!.hand = [w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), ...rep(f(1), 3), j(3)];
    capped.players[1]!.hand = rep(w(9), 13);
    capped.wall = [...rep(w(8), 5)];
    capped.wallCount = 5;
    capped.state = 'play';
    capped.currentPlayer = 0;
    const tv = runtime.buildView(capped, 0) as MahjongPlayerView;
    expect(tv.tingTiles?.length ?? 0).toBeGreaterThan(0);
    expect(tv.maxFanForMe).toBeLessThanOrEqual(10);
    expect(tv.tingSeats).toContain(0);
  });

  it('即时杠分：pendingScoreChanges 只含 gang 事件；记录 playerCount=2/hand 34 位', () => {
    const s = create({ gangPayEnabled: true });
    s.players[0]!.hand = [f(1), w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), j(1), j(1), j(2)];
    s.players[1]!.hand = [f(1), f(1), f(1), w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), j(2)];
    s.wall = [f(2), f(2)];
    s.wallCount = 2;
    s.state = 'play';
    s.currentPlayer = 0;
    let cur = runtime.applyAction(
      s,
      { kind: 'mahjong', action: { type: 'discard', tile: f(1) } },
      { now: Date.now(), random: () => 0, governance: { normal: 1500, accel: 1000, trustee: 400, after: 3 }, actorSeat: 0 },
    ).session;
    cur = runtime.applyAction(
      cur,
      { kind: 'mahjong', action: { type: 'claim', claim: 'gang' } },
      { now: Date.now(), random: () => 0, governance: { normal: 1500, accel: 1000, trustee: 400, after: 3 }, actorSeat: 1 },
    ).session;
    const v1 = runtime.buildView(cur, 0) as MahjongPlayerView;
    expect(v1.pendingScoreChanges).toEqual([
      { seat: 0, delta: -10 },
      { seat: 1, delta: 10 },
    ]);
    const rec = runtime.buildRecord(cur) as MahjongRecordEnvelope;
    expect(rec.playerCount).toBe(2);
    expect(rec.seats).toHaveLength(2);
    expect(rec.seats[0]!.hand).toHaveLength(34);
    expect(rec.seats[0]!.hand.slice(9, 27)).toBe('0'.repeat(18));
    // 非 ended 兜底 deltas 长度为 2（全 0，尚未结算）
    expect(rec.seats.map((x) => x.delta)).toEqual([0, 0]);
  });
});

