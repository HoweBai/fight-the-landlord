import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Redis } from 'ioredis';
import {
  createDdz2Session,
  dealDdz2Cards,
  type Ddz2Session,
} from '@fight-the-landlord/shared';
import {
  encodeCards,
  encodeHand,
  validateOutbound,
  type Ddz2PlayerView,
  type PlayerView,
  type DdzSettlementResult,
  type GameView,
} from '@fight-the-landlord/protocol';
import { GameService } from '../src/game/game.service';
import { Ddz2Runtime } from '../src/games/ddz2/runtime';
import type { DdzRecordEnvelope } from '../src/games/runtime';
import { GameRegistry } from '../src/games/registry';
import { DdzRuntime } from '../src/games/ddz/runtime';
import { redisDouble, resetRedisDouble } from './helpers-ioredis';

vi.mock('ioredis', async () => {
  const { ioredisMockModule } = await import('./helpers-ioredis');
  return ioredisMockModule();
});

const ctxFor = (actorSeat: number) => ({
  now: Date.now(),
  random: () => 0,
  governance: { normal: 30000, accel: 10000, trustee: 2000, after: 3 },
  actorSeat,
});

describe('Ddz2Runtime', () => {
  it('create：21/21 + 3 地主牌 + 9 废牌；拒绝机器人/错误人数', () => {
    const runtime = new Ddz2Runtime();
    const session = runtime.create({
      roomCode: 'R2',
      gameType: 'doudizhu',
      playerCount: 2,
      baseScore: 15,
      players: [
        { id: 'u0', seat: 0, isRobot: false },
        { id: 'u1', seat: 1, isRobot: false },
      ],
      random: () => 0,
    });
    expect(session.gameType).toBe('doudizhu');
    expect(session.playerCount).toBe(2);
    expect(session.players[0]!.hand).toHaveLength(21);
    expect(session.players[1]!.hand).toHaveLength(21);
    expect(session.landlordCards).toHaveLength(3);
    expect(session.deadCards).toHaveLength(9);
    expect(session.initialHands![0]).toHaveLength(21);
    expect(() =>
      runtime.create({
        roomCode: 'R2',
        gameType: 'doudizhu',
        playerCount: 2,
        baseScore: 15,
        players: [
          { id: 'u0', seat: 0, isRobot: true },
          { id: 'u1', seat: 1, isRobot: false },
        ],
        random: () => 0,
      }),
    ).toThrow(/robot/);
  });

  it('视图：叫抢不出站地主牌与废牌；定地主后公开 3 张底牌；ended 后公开 9 张废牌；无 landlordCards 泄漏', () => {
    const runtime = new Ddz2Runtime();
    let session = runtime.create({
      roomCode: 'R2',
      gameType: 'doudizhu',
      playerCount: 2,
      baseScore: 15,
      players: [
        { id: 'u0', seat: 0, isRobot: false },
        { id: 'u1', seat: 1, isRobot: false },
      ],
      random: () => 0,
    });
    const v0 = runtime.buildView(session, 0) as Ddz2PlayerView;
    expect(v0.gameType).toBe('doudizhu');
    expect(v0.playerCount).toBe(2);
    expect(v0.cardCounts).toEqual([21, 21]);
    expect(v0.trustees).toEqual([false, false]);
    expect(v0.bottomCards).toBeNull();
    expect(v0.deadCards).toBeNull();
    expect(JSON.stringify(v0)).not.toContain('landlordCards');
    expect(() => validateOutbound({ type: 'game.state_update', version: 1, payload: v0 })).not.toThrow();

    const s1 = runtime.applyAction(session, { kind: 'bid', grab: true }, ctxFor(0)).session;
    const s2 = runtime.applyAction(s1, { kind: 'bid', grab: false }, ctxFor(1)).session;
    expect(s2.state).toBe('playing');
    const vPlay = runtime.buildView(s2, 1) as Ddz2PlayerView;
    expect(vPlay.bottomCards).toEqual(s2.landlordCards);
    expect(vPlay.bottomCards).toHaveLength(3);
    expect(vPlay.deadCards).toBeNull();
    expect(vPlay.landlordSeat).toBe(0);
    expect(vPlay.cardCounts).toEqual([24, 21]);
    expect(vPlay.hand).toHaveLength(21);

    const ended = runtime.finish(
      {
        ...s2,
        players: s2.players.map((p, i) => (i === 0 ? { ...p, hand: [] } : p)),
      },
      Date.now(),
    );
    const vEnded = runtime.buildView(ended, 1) as Ddz2PlayerView;
    expect(vEnded.state).toBe('ended');
    expect(vEnded.bottomCards).toHaveLength(3);
    expect(vEnded.deadCards).toHaveLength(9);
    expect(vEnded.winner).toBe('landlord');
  });

  it('结算 1v1 零和与记录信封（21 张 42hex / 3 张 6hex / 9 张 18hex / let/grab）', () => {
    const runtime = new Ddz2Runtime();
    const base = dealDdz2Cards(createDdz2Session('R2', ['u0', 'u1'], () => 0, 15), () => 0);
    const playing = {
      ...base,
      state: 'playing' as typeof base.state,
      players: base.players.map((p, i) => ({
        ...p,
        isLandlord: i === 0,
        hand: i === 0 ? [] : p.hand,
      })),
      bidPhase: { ...base.bidPhase, landlordCandidate: 0, letCount: 1, grabCount: 1, bidMultiplier: 2 },
      playPhase: { ...base.playPhase, landlordPlays: 1, farmerPlays: 1 },
    };
    const ended = runtime.finish(playing, 123);
    const settlement = runtime.settle(ended) as DdzSettlementResult;
    expect(settlement.winner).toBe('landlord');
    expect(settlement.farmerSeats).toEqual([1]);
    expect(settlement.landlordScoreChange).toBe(30);
    expect(settlement.farmerScoreChange).toBe(-30);

    const rec = runtime.buildRecord(ended) as DdzRecordEnvelope;
    expect(rec).toMatchObject({ gameType: 'doudizhu', playerCount: 2, letCount: 1, grabCount: 1 });
    expect(rec!.seats).toHaveLength(2);
    expect(rec!.seats[0]!.hand).toBe(encodeHand(base.initialHands![0]!, 21));
    expect(rec!.seats[0]!.hand).toHaveLength(42);
    expect(rec!.bottomCards).toBe(encodeCards(base.landlordCards, 3));
    expect(rec!.bottomCards).toHaveLength(6);
    expect(rec!.deadCards).toBe(encodeCards(base.deadCards, 9));
    expect(rec!.deadCards).toHaveLength(18);
    expect(() => runtime.buildRobotInput(ended, 0)).toThrow(/robot/i);
  });
});

describe('GameRegistry 按 (gameType, playerCount) 分派', () => {
  it('ddz 3 人 / 2 人精确注册；通配兼容；无人数多精确抛歧义；重复注册抛错', () => {
    const registry = new GameRegistry();
    registry.register(new DdzRuntime(), { playerCounts: [3] });
    registry.register(new Ddz2Runtime(), { playerCounts: [2] });
    expect(registry.get('doudizhu', 2)).toBeInstanceOf(Ddz2Runtime);
    expect(registry.get('doudizhu', 3)).toBeInstanceOf(DdzRuntime);
    expect(() => registry.get('doudizhu')).toThrow(/ambiguous/);
    expect(() => registry.get('doudizhu', 4)).toThrow(/unknown game runtime/);
    expect(registry.has('doudizhu')).toBe(true);
    expect(registry.list()).toEqual(['doudizhu']);
    expect(() => registry.register(new Ddz2Runtime(), { playerCounts: [2] })).toThrow(/already registered/);

    const wild = new GameRegistry();
    const wildcardRuntime = new DdzRuntime();
    wild.register(wildcardRuntime);
    expect(wild.get('doudizhu')).toBe(wildcardRuntime);
    expect(wild.get('doudizhu', 2)).toBe(wildcardRuntime);
  });
});

describe('GameService 二人斗地主集成', () => {
  let service: GameService;

  beforeEach(() => {
    vi.clearAllMocks();
    resetRedisDouble();
    service = new GameService(redisDouble as unknown as Redis);
    service.random = () => 0;
    const registry = new GameRegistry();
    registry.register(new DdzRuntime(), { playerCounts: [3] });
    registry.register(new Ddz2Runtime(), { playerCounts: [2] });
    service.registry = registry;
  });

  it('startGame(playerCount=2) → bid/play 视图；loadSession 不被 3 人迁移污染', async () => {
    const started = await service.startGame({
      roomCode: 'D2R1',
      gameType: 'doudizhu',
      playerCount: 2,
      baseScore: 15,
      players: [
        { id: 'u0', seat: 0, isRobot: false },
        { id: 'u1', seat: 1, isRobot: false },
      ],
    });
    expect(started.state).toBe('bidding');
    const snap = await service.getSnapshot<Ddz2Session>('D2R1');
    expect(snap!.playerCount).toBe(2);
    expect(snap!.players[0]!.hand).toHaveLength(21);

    const v1 = await service.actAndView('D2R1', 'u0', 'bid', { grab: true });
    const bidView = v1 as Ddz2PlayerView;
    expect(bidView.gameType).toBe('doudizhu');
    expect(bidView.playerCount).toBe(2);
    expect(bidView.bidPhase.kind).toBe('rob');
    expect(bidView.bidPhase.letCount).toBe(1);
    expect(bidView.bidPhase.grabCount).toBe(1);

    const v2 = await service.actAndView('D2R1', 'u1', 'bid', { grab: false });
    const playView = v2 as Ddz2PlayerView;
    expect(playView.state).toBe('playing');
    expect(playView.landlordSeat).toBe(0);
    expect(playView.cardCounts).toEqual([24, 21]);

    // 清进程内缓存后从 Redis 重读：应走 ddz2 早退分支，不补 firstCaller/antiRobGranted
    const fresh = new GameService(redisDouble as unknown as Redis);
    fresh.registry = service.registry;
    const loaded = await fresh.loadSession<Ddz2Session>('D2R1');
    expect(loaded).not.toBeNull();
    expect(loaded!.playerCount).toBe(2);
    const loadedBid = loaded!.bidPhase as unknown as Record<string, unknown>;
    expect('firstCaller' in loadedBid).toBe(false);
    expect('antiRobGranted' in loadedBid).toBe(false);

    // 3 人仍走旧路径
    const started3 = await service.startGame({
      roomCode: 'D3R1',
      gameType: 'doudizhu',
      playerCount: 3,
      baseScore: 15,
      players: [
        { id: 'a', seat: 0, isRobot: false },
        { id: 'b', seat: 1, isRobot: false },
        { id: 'c', seat: 2, isRobot: false },
      ],
    });
    expect(started3.state).toBe('bidding');
    const snap3 = await service.getSnapshot('D3R1');
    expect(snap3!.playerCount).toBe(3);
    expect(snap3!.players[0]!.hand).toHaveLength(17);
  });

  it('快照与视图类型兼容：Ddz2 视图可被通用 GameView 消费', async () => {
    await service.startGame({
      roomCode: 'D2R2',
      gameType: 'doudizhu',
      playerCount: 2,
      baseScore: 15,
      players: [
        { id: 'u0', seat: 0, isRobot: false },
        { id: 'u1', seat: 1, isRobot: false },
      ],
    });
    const view: GameView = await service.actAndView('D2R2', 'u0', 'bid', { grab: false });
    expect(view.playerCount).toBe(2);
  });
});

describe('GameService 斗地主规则快照（ddzRules）', () => {
  let service: GameService;

  beforeEach(() => {
    vi.clearAllMocks();
    resetRedisDouble();
    service = new GameService(redisDouble as unknown as Redis);
    service.random = () => 0;
    const registry = new GameRegistry();
    registry.register(new DdzRuntime(), { playerCounts: [3] });
    registry.register(new Ddz2Runtime(), { playerCounts: [2] });
    service.registry = registry;
  });

  it('3 人：rules 入会话/视图；loadSession 读回一致；无 rules 不带键', async () => {
    const rules = {
      bombMultiplierEnabled: false,
      springMultiplierEnabled: true,
      multiplierCap: 16 as number | null,
    };
    await service.startGame({
      roomCode: 'DDR1',
      gameType: 'doudizhu',
      playerCount: 3,
      baseScore: 15,
      rules,
      players: [
        { id: 'u0', seat: 0, isRobot: false },
        { id: 'u1', seat: 1, isRobot: false },
        { id: 'u2', seat: 2, isRobot: false },
      ],
    });
    const view = (await service.getView('DDR1', 0)) as PlayerView;
    expect(view.ddzRules).toEqual(rules);
    expect(() =>
      validateOutbound({ type: 'game.state_update', version: view.version, payload: view }),
    ).not.toThrow();

    const fresh = new GameService(redisDouble as unknown as Redis);
    fresh.registry = service.registry;
    const loaded = (await fresh.loadSession('DDR1')) as unknown as {
      rules?: unknown;
    };
    expect(loaded.rules).toEqual(rules);
    // 3 人坏 rules ⇒ loadSession fail-closed null
    const raw = JSON.parse((await redisDouble.get('game:session:DDR1'))!) as Record<string, unknown>;
    raw.rules = { bombMultiplierEnabled: 'yes' };
    await redisDouble.set('game:session:DDR1', JSON.stringify(raw));
    expect(await fresh.loadSession('DDR1')).toBeNull();

    await service.startGame({
      roomCode: 'DDR2',
      gameType: 'doudizhu',
      playerCount: 3,
      baseScore: 15,
      players: [
        { id: 'a', seat: 0, isRobot: false },
        { id: 'b', seat: 1, isRobot: false },
        { id: 'c', seat: 2, isRobot: false },
      ],
    });
    const plainView = (await service.getView('DDR2', 0)) as PlayerView;
    expect('ddzRules' in plainView).toBe(false);
  });

  it('2 人：rules 入会话/视图；早退分支 loadSession 校验合法/坏 rules', async () => {
    const rules = { bombMultiplierEnabled: true, springMultiplierEnabled: false, multiplierCap: null };
    await service.startGame({
      roomCode: 'DDR3',
      gameType: 'doudizhu',
      playerCount: 2,
      baseScore: 15,
      rules,
      players: [
        { id: 'u0', seat: 0, isRobot: false },
        { id: 'u1', seat: 1, isRobot: false },
      ],
    });
    const view = (await service.getView('DDR3', 0)) as Ddz2PlayerView;
    expect(view.ddzRules).toEqual(rules);
    const fresh = new GameService(redisDouble as unknown as Redis);
    fresh.registry = service.registry;
    const loaded = (await fresh.loadSession<Ddz2Session>('DDR3'))!;
    expect(loaded.rules).toEqual(rules);

    // 坏 rules ⇒ loadSession fail-closed null（2 人早退分支）
    const raw = JSON.parse((await redisDouble.get('game:session:DDR3'))!) as Record<string, unknown>;
    raw.rules = { bombMultiplierEnabled: 'yes' };
    await redisDouble.set('game:session:DDR3', JSON.stringify(raw));
    expect(await fresh.loadSession('DDR3')).toBeNull();
  });

  it('非法 rules ⇒ startGame 拒绝 10001（BAD_PARAM）', async () => {
    await expect(
      service.startGame({
        roomCode: 'DDR4',
        gameType: 'doudizhu',
        playerCount: 3,
        baseScore: 15,
        rules: { nope: true },
        players: [
          { id: 'x', seat: 0, isRobot: false },
          { id: 'y', seat: 1, isRobot: false },
          { id: 'z', seat: 2, isRobot: false },
        ],
      }),
    ).rejects.toMatchObject({ code: 10001 });
  });

  it('麻将会话带 rules 时 loadSession 不被 ddz 规则校验误杀（回归）', async () => {
    const mahjongRules = { preset: 'chengdu', rulesVersion: 1 };
    await redisDouble.set(
      'game:session:MJLOAD',
      JSON.stringify({
        roomCode: 'MJLOAD',
        gameType: 'mahjong',
        playerCount: 4,
        state: 'play',
        players: [
          { id: 'u0', seat: 0, hand: [], melds: [], isOut: false, huHistory: [] },
          { id: 'u1', seat: 1, hand: [], melds: [], isOut: false, huHistory: [] },
          { id: 'u2', seat: 2, hand: [], melds: [], isOut: false, huHistory: [] },
          { id: 'u3', seat: 3, hand: [], melds: [], isOut: false, huHistory: [] },
        ],
        rules: mahjongRules,
      }),
    );
    const fresh = new GameService(redisDouble as unknown as Redis);
    const loaded = await fresh.loadSession('MJLOAD');
    expect(loaded).not.toBeNull();
    expect((loaded as unknown as { rules?: unknown }).rules).toEqual(mahjongRules);
  });
});
