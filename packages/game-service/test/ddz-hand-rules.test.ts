import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Redis } from 'ioredis';
import {
  DEFAULT_DDZ_HAND_RULES,
  HandType,
  type Card,
  type Ddz2PlayerView,
  type PlayerView,
} from '@fight-the-landlord/protocol';
import { GameState, type GameSession, type Ddz2Session } from '@fight-the-landlord/shared';
import { GameService } from '../src/game/game.service';
import { DdzRuntime } from '../src/games/ddz/runtime';
import { Ddz2Runtime } from '../src/games/ddz2/runtime';
import { GameRegistry } from '../src/games/registry';
import { redisDouble, resetRedisDouble } from './helpers-ioredis';

vi.mock('ioredis', async () => {
  const { ioredisMockModule } = await import('./helpers-ioredis');
  return ioredisMockModule();
});

const h = (...ranks: number[]): Card[] => ranks.map((r) => ({ r, s: 0 }));
const ctxFor = (actorSeat: number) => ({
  now: Date.now(),
  random: () => 0,
  governance: { normal: 30000, accel: 10000, trustee: 2000, after: 3 },
  actorSeat,
});
const PLAYERS3 = [
  { id: 'u0', seat: 0, isRobot: false },
  { id: 'u1', seat: 1, isRobot: false },
  { id: 'u2', seat: 2, isRobot: false },
];
const PLAYERS2 = [
  { id: 'u0', seat: 0, isRobot: false },
  { id: 'u1', seat: 1, isRobot: false },
];

function playing3(rules?: unknown): GameSession {
  const session = new DdzRuntime().create({
    roomCode: 'R3',
    gameType: 'doudizhu',
    playerCount: 3,
    baseScore: 15,
    players: PLAYERS3,
    random: () => 0,
    ddzHandRules: rules,
  });
  return {
    ...session,
    state: GameState.Playing,
    currentPlayer: 1,
    lastPlayerIdx: -1,
    lastPlayedHand: null,
    players: session.players.map((p, i) => ({
      ...p,
      isLandlord: i === 0,
      hand: i === 1 ? h(3, 3, 3, 4, 5, 6) : p.hand,
    })),
    playPhase: { ...session.playPhase, consecutivePasses: 0 },
  };
}

function playing2(rules?: unknown): Ddz2Session {
  const session = new Ddz2Runtime().create({
    roomCode: 'R2',
    gameType: 'doudizhu',
    playerCount: 2,
    baseScore: 15,
    players: PLAYERS2,
    random: () => 0,
    ddzHandRules: rules,
  });
  return {
    ...session,
    state: GameState.Playing,
    currentPlayer: 1,
    lastPlayerIdx: 0,
    lastPlayedHand: {
      cards: h(3, 4, 5, 6),
      type: HandType.Straight,
      keyRank: 3,
      length: 4,
    },
    players: session.players.map((p, i) => ({
      ...p,
      isLandlord: i === 0,
      hand: i === 1 ? h(4, 5, 6, 7) : p.hand,
    })),
    playPhase: { ...session.playPhase, consecutivePasses: 0 },
  };
}

describe('DdzRuntime/Ddz2Runtime 牌型规则快照', () => {
  it('create：解析并保存 ddzHandRules；缺省不带键；非法抛错', () => {
    const r3 = new DdzRuntime();
    const s3 = r3.create({
      roomCode: 'C3',
      gameType: 'doudizhu',
      playerCount: 3,
      baseScore: 15,
      players: PLAYERS3,
      random: () => 0,
      ddzHandRules: { trioWithSingleEnabled: false },
    });
    expect(s3.ddzHandRules).toEqual({
      ...DEFAULT_DDZ_HAND_RULES,
      trioWithSingleEnabled: false,
    });
    const plain3 = r3.create({
      roomCode: 'C3P',
      gameType: 'doudizhu',
      playerCount: 3,
      baseScore: 15,
      players: PLAYERS3,
      random: () => 0,
    });
    expect(plain3).not.toHaveProperty('ddzHandRules');

    const r2 = new Ddz2Runtime();
    const s2 = r2.create({
      roomCode: 'C2',
      gameType: 'doudizhu',
      playerCount: 2,
      baseScore: 15,
      players: PLAYERS2,
      random: () => 0,
      ddzHandRules: { straightMinLength: 4 },
    });
    expect(s2.ddzHandRules).toEqual({ ...DEFAULT_DDZ_HAND_RULES, straightMinLength: 4 });

    expect(() =>
      r3.create({
        roomCode: 'CBAD',
        gameType: 'doudizhu',
        playerCount: 3,
        baseScore: 15,
        players: PLAYERS3,
        random: () => 0,
        ddzHandRules: { nope: true },
      }),
    ).toThrow();
  });

  it('视图：有快照输出 ddzHandRules；无快照不出现（3 人 + 2 人）', () => {
    const r3 = new DdzRuntime();
    const withRules = r3.create({
      roomCode: 'V3',
      gameType: 'doudizhu',
      playerCount: 3,
      baseScore: 15,
      players: PLAYERS3,
      random: () => 0,
      ddzHandRules: { straightMinLength: 4 },
    });
    expect((r3.buildView(withRules, 0) as PlayerView).ddzHandRules).toEqual(
      withRules.ddzHandRules,
    );
    const noRules = r3.create({
      roomCode: 'V3N',
      gameType: 'doudizhu',
      playerCount: 3,
      baseScore: 15,
      players: PLAYERS3,
      random: () => 0,
    });
    expect(r3.buildView(noRules, 0)).not.toHaveProperty('ddzHandRules');

    const r2 = new Ddz2Runtime();
    const s2 = r2.create({
      roomCode: 'V2',
      gameType: 'doudizhu',
      playerCount: 2,
      baseScore: 15,
      players: PLAYERS2,
      random: () => 0,
      ddzHandRules: { pairStraightMinLength: 2 },
    });
    expect((r2.buildView(s2, 0) as Ddz2PlayerView).ddzHandRules).toEqual(s2.ddzHandRules);
    const s2Plain = r2.create({
      roomCode: 'V2N',
      gameType: 'doudizhu',
      playerCount: 2,
      baseScore: 15,
      players: PLAYERS2,
      random: () => 0,
    });
    expect(r2.buildView(s2Plain, 0)).not.toHaveProperty('ddzHandRules');
  });

  it('applyAction：禁用三带一拒绝；自定义顺子最短长度通过', () => {
    const runtime = new DdzRuntime();
    const disabled = playing3({ trioWithSingleEnabled: false });
    expect(() =>
      runtime.applyAction(disabled, { kind: 'play', cards: h(3, 3, 3, 4) }, ctxFor(1)),
    ).toThrow(/不支持的牌型/);

    const shortStraight = playing3({ straightMinLength: 4 });
    const next = runtime.applyAction(
      shortStraight,
      { kind: 'play', cards: h(3, 4, 5, 6) },
      ctxFor(1),
    ).session;
    expect(next.lastPlayedHand).toMatchObject({
      type: HandType.Straight,
      keyRank: 3,
      length: 4,
    });
  });

  it('autoAction/onTimeout：按会话牌型规则得到可压顺子；默认规则无解 pass', () => {
    const runtime = new DdzRuntime();
    const base = playing3({ straightMinLength: 4 });
    const follow = {
      ...base,
      currentPlayer: 1,
      lastPlayerIdx: 0,
      lastPlayedHand: {
        cards: h(3, 4, 5, 6),
        type: HandType.Straight,
        keyRank: 3,
        length: 4,
      },
      players: base.players.map((p, i) => ({
        ...p,
        hand: i === 1 ? h(4, 5, 6, 7) : p.hand,
      })),
    };
    expect(runtime.autoAction(follow, 1)).toEqual({ kind: 'play', cards: h(4, 5, 6, 7) });
    expect(runtime.onTimeout(follow, ctxFor(1)).session.lastPlayedHand?.cards).toEqual(
      h(4, 5, 6, 7),
    );

    const defaultFollow = playing3();
    const defaultWithTarget = {
      ...defaultFollow,
      currentPlayer: 1,
      lastPlayerIdx: 0,
      lastPlayedHand: follow.lastPlayedHand,
      players: defaultFollow.players.map((p, i) => ({
        ...p,
        hand: i === 1 ? h(4, 5, 6, 7) : p.hand,
      })),
    };
    expect(runtime.autoAction(defaultWithTarget, 1)).toEqual({ kind: 'pass' });
  });

  it('Ddz2Runtime autoAction 读取会话牌型规则', () => {
    const runtime = new Ddz2Runtime();
    expect(runtime.autoAction(playing2({ straightMinLength: 4 }), 1)).toEqual({
      kind: 'play',
      cards: h(4, 5, 6, 7),
    });
    expect(runtime.autoAction(playing2(), 1)).toEqual({ kind: 'pass' });
  });
});

describe('GameService ddzHandRules 快照/加载/start 校验', () => {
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

  async function start3(roomCode: string, extra: Record<string, unknown> = {}) {
    return service.startGame({
      roomCode,
      gameType: 'doudizhu',
      playerCount: 3,
      baseScore: 15,
      ...extra,
      players: PLAYERS3,
    });
  }

  async function start2(roomCode: string, extra: Record<string, unknown> = {}) {
    return service.startGame({
      roomCode,
      gameType: 'doudizhu',
      playerCount: 2,
      baseScore: 15,
      ...extra,
      players: PLAYERS2,
    });
  }

  it('startGame 透传 ddzHandRules 到会话/视图；合法快照 loadSession 读回；无快照不带键', async () => {
    const snapshot = { ...DEFAULT_DDZ_HAND_RULES, straightMinLength: 4 };
    await start3('GR1', { ddzHandRules: snapshot });
    const view = (await service.getView('GR1', 0)) as PlayerView;
    expect(view.ddzHandRules).toEqual(snapshot);
    const fresh = new GameService(redisDouble as unknown as Redis);
    fresh.registry = service.registry;
    const loaded = (await fresh.loadSession<GameSession>('GR1'))!;
    expect(loaded.ddzHandRules).toEqual(snapshot);

    await start3('GR2');
    const plainView = (await service.getView('GR2', 0)) as PlayerView;
    expect(plainView).not.toHaveProperty('ddzHandRules');
  });

  it('loadSession 3 人：坏 ddzHandRules fail-closed null；麻将会话残留字段不误杀', async () => {
    await start3('GR3');
    const raw = JSON.parse((await redisDouble.get('game:session:GR3'))!) as Record<string, unknown>;
    raw.ddzHandRules = { nope: true };
    await redisDouble.set('game:session:GR3', JSON.stringify(raw));
    const fresh = new GameService(redisDouble as unknown as Redis);
    expect(await fresh.loadSession('GR3')).toBeNull();

    await redisDouble.set(
      'game:session:MJDH',
      JSON.stringify({
        roomCode: 'MJDH',
        gameType: 'mahjong',
        playerCount: 4,
        state: 'play',
        players: [
          { id: 'u0', seat: 0, hand: [], melds: [], isOut: false, huHistory: [] },
          { id: 'u1', seat: 1, hand: [], melds: [], isOut: false, huHistory: [] },
          { id: 'u2', seat: 2, hand: [], melds: [], isOut: false, huHistory: [] },
          { id: 'u3', seat: 3, hand: [], melds: [], isOut: false, huHistory: [] },
        ],
        rules: { preset: 'chengdu', rulesVersion: 1 },
        ddzHandRules: { nope: true },
      }),
    );
    expect(await fresh.loadSession('MJDH')).not.toBeNull();
  });

  it('loadSession 2 人早退分支：合法保留、坏字段 fail-closed null', async () => {
    const snapshot = { ...DEFAULT_DDZ_HAND_RULES, pairStraightMinLength: 2 };
    await start2('GR4', { ddzHandRules: snapshot });
    const view = (await service.getView('GR4', 0)) as Ddz2PlayerView;
    expect(view.ddzHandRules).toEqual(snapshot);
    const fresh = new GameService(redisDouble as unknown as Redis);
    fresh.registry = service.registry;
    const loaded = (await fresh.loadSession<Ddz2Session>('GR4'))!;
    expect(loaded.ddzHandRules).toEqual(snapshot);

    const raw = JSON.parse((await redisDouble.get('game:session:GR4'))!) as Record<string, unknown>;
    raw.ddzHandRules = { straightMinLength: 2 };
    await redisDouble.set('game:session:GR4', JSON.stringify(raw));
    expect(await fresh.loadSession('GR4')).toBeNull();
  });

  it('startGame：非斗地主携带 ddzHandRules 在 getSession 之前拒绝 10001（新房间与已有会话重试）', async () => {
    await expect(
      service.startGame({
        roomCode: 'PKNEW',
        gameType: 'paodekuai',
        playerCount: 3,
        baseScore: 15,
        ddzHandRules: {},
        players: PLAYERS3,
      }),
    ).rejects.toMatchObject({ code: 10001 });

    await redisDouble.set(
      'game:session:PKEX',
      JSON.stringify({
        roomCode: 'PKEX',
        gameType: 'paodekuai',
        playerCount: 3,
        rules: { bareTrioEnabled: true },
        players: PLAYERS3.map((p) => ({ ...p, hand: [] })),
        actionLog: [],
        currentPlayer: 0,
        lastPlayerIdx: -1,
        state: 'playing',
        version: 2,
      }),
    );
    const fresh = new GameService(redisDouble as unknown as Redis);
    fresh.registry = service.registry;
    await expect(
      fresh.startGame({
        roomCode: 'PKEX',
        gameType: 'paodekuai',
        playerCount: 3,
        baseScore: 15,
        ddzHandRules: {},
        players: PLAYERS3,
      }),
    ).rejects.toMatchObject({ code: 10001 });
  });

  it('startGame 幂等重试不同 ddzHandRules：不拒绝并保留首个快照', async () => {
    const first = { ...DEFAULT_DDZ_HAND_RULES, straightMinLength: 4 };
    await start3('GR5', { ddzHandRules: first });
    await expect(
      start3('GR5', { ddzHandRules: { ...DEFAULT_DDZ_HAND_RULES, straightMinLength: 6 } }),
    ).resolves.toMatchObject({ roomCode: 'GR5' });
    const session = (await service.getSession<GameSession>('GR5'))!;
    expect(session.ddzHandRules).toEqual(first);
  });
});
