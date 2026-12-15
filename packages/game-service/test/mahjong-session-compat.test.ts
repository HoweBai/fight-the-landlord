/**
 * T9（血流成河 S1 / D7 / D22）：game-service 旧麻将会话归一与 `game.start` variant 幂等。
 *
 * 部署窗口（SESSION_TTL 1h）内的在途 xzdd 会话由**旧代码**写出：
 * 没有 `session.variant` 字段、每座没有 `player.huHistory` 字段。类型层两者是必填
 * ⇒ 必须在 `loadSession` 读入时归一，否则新代码视图/结算会拿到 `undefined`。
 *
 * 判据：
 * - `loadSession`：`variant ?? 'xzdd'`、每座 `huHistory ?? (hu ? [hu] : [])`；
 *   **不改 `version`、不落盘**（下一次状态转移自然写回）；
 * - 旧会话 `buildView` 不抛：`variant === 'xzdd'`、`huInfos` 可取（旧 `hu` 单条）；
 * - `game.start` 幂等按**归一后** variant 比较：`undefined ≡ 'xzdd'`，不一致 ⇒ 12012；
 * - 非麻将带 variant ⇒ 10001；非法 variant（类型逃逸）⇒ 10001。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Redis } from 'ioredis';
import {
  createMahjongDeck,
  DEFAULT_CHENGDU_RULES,
  type MahjongSession,
} from '@fight-the-landlord/shared';
import {
  ErrCode,
  type MahjongHuInfo,
  type MahjongPlayerView,
} from '@fight-the-landlord/protocol';
import { GameService } from '../src/game/game.service';
import { GameRegistry } from '../src/games/registry';
import { DdzRuntime } from '../src/games/ddz/runtime';
import { MahjongRuntime } from '../src/games/mahjong/runtime';
import { redisDouble, resetRedisDouble } from './helpers-ioredis';

vi.mock('ioredis', async () => {
  const { ioredisMockModule } = await import('./helpers-ioredis');
  return ioredisMockModule();
});

const runtime = new MahjongRuntime();
const ctx = (seat: number) => ({
  now: Date.now(),
  random: () => 0,
  governance: { normal: 1500, accel: 1000, trustee: 400, after: 3 },
  actorSeat: seat,
});

/** 旧会话里的「已胡座位」：xzdd 口径 `isOut=true` + `hu` 单条。 */
function oldHu(seat: number): MahjongHuInfo {
  return {
    seat,
    fromSeat: null,
    tile: { s: 0, r: 1 },
    fan: 1,
    multiplier: 1,
    items: ['平胡'],
    selfDraw: true,
  };
}

/** 建局并推进到 `play`（换三张 + 定缺窗口全部结算）。 */
function advanceToPlay(): MahjongSession {
  let s = runtime.create({
    roomCode: 'MJ-OLD',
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
  for (const seat of [0, 1, 2, 3]) {
    s = runtime.applyAction(s, runtime.autoAction(s, seat), ctx(seat)).session;
  }
  return s;
}

/**
 * 部署窗口内的旧 xzdd 会话 JSON：无 `variant`、每座无 `huHistory`；
 * 座位 1 已胡（`hu` 单条 + `isOut`）；座位 2 缺治理态字段（`timeoutCount`/`trustee`）。
 */
function oldMahjongJson(): { raw: string; version: number; hu: MahjongHuInfo } {
  const session = advanceToPlay();
  const hu = oldHu(1);
  const old = JSON.parse(JSON.stringify(session)) as {
    version: number;
    players: Array<Record<string, unknown>>;
    [key: string]: unknown;
  };
  delete old.variant;
  for (const p of old.players) delete p.huHistory;
  // 判别「麻将分支不得早退」：治理态归一是麻将/ddz 共享的既有迁移 ——
  // 若有人把麻将分支改回 early-return，这两个字段会停在 undefined（测试红）。
  delete old.players[2]!.timeoutCount;
  delete old.players[2]!.trustee;
  old.players[1]!.hu = hu;
  old.players[1]!.isOut = true;
  return { raw: JSON.stringify(old), version: old.version, hu };
}

const MJ_PLAYERS = [0, 1, 2, 3].map((seat) => ({ id: `u${seat}`, seat, isRobot: false }));

const MJ_REQ = {
  roomCode: 'MJ-START',
  gameType: 'mahjong' as const,
  playerCount: 4 as const,
  baseScore: 10,
  players: MJ_PLAYERS,
  rules: DEFAULT_CHENGDU_RULES,
};

/** 装配 ddz + mahjong registry 的 GameService（单测直连构造，不走容器）。 */
function makeService(): GameService {
  const service = new GameService(redisDouble as unknown as Redis);
  const registry = new GameRegistry();
  registry.register(new DdzRuntime(), { playerCounts: [3] });
  registry.register(new MahjongRuntime());
  service.registry = registry;
  service.random = () => 0;
  return service;
}

describe('T9 旧麻将会话归一（loadSession / D7）', () => {
  beforeEach(() => {
    resetRedisDouble();
  });

  it('旧 JSON（无 variant/huHistory）⇒ variant=xzdd、每座 huHistory 补齐；version 不变且不落盘', async () => {
    const { raw, version, hu } = oldMahjongJson();
    redisDouble._store.set('game:session:MJ-OLD', raw);

    const service = makeService();
    const session = (await service.loadSession<MahjongSession>('MJ-OLD'))!;

    expect(session).not.toBeNull();
    expect(session.variant, '旧会话缺 variant ⇒ 归一为 xzdd').toBe('xzdd');
    expect(session.version, '迁移不得改 version（在途客户端 CAS）').toBe(version);
    expect(session.players.map((p) => p.huHistory)).toEqual([[], [hu], [], []]);

    // 判别「麻将分支不早退」：治理态归一是共享既有迁移，早退实现会漏掉。
    expect(session.players[2], '治理态归一不得因麻将分支早退而跳过').toMatchObject({
      timeoutCount: 0,
      trustee: false,
    });

    // 不落盘：Redis 里仍是旧 JSON（下一次状态转移才自然写回）。
    const persisted = JSON.parse(redisDouble._store.get('game:session:MJ-OLD')!) as {
      variant?: unknown;
      players: Array<{ huHistory?: unknown; timeoutCount?: unknown; trustee?: unknown }>;
    };
    expect(persisted.variant).toBeUndefined();
    expect(persisted.players.every((p) => p.huHistory === undefined)).toBe(true);
    expect(persisted.players[2]!.timeoutCount).toBeUndefined();
    expect(persisted.players[2]!.trustee).toBeUndefined();
  });

  it('旧会话 buildView 不抛：视图 variant=xzdd、huInfos 含旧 hu、revealedHands 含已胡座位', async () => {
    const { raw, hu } = oldMahjongJson();
    redisDouble._store.set('game:session:MJ-OLD', raw);

    const service = makeService();
    const view = (await service.getView('MJ-OLD', 0)) as MahjongPlayerView;

    expect(view).not.toBeNull();
    expect(view.variant).toBe('xzdd');
    expect(view.huInfos).toEqual([hu]);
    expect(view.revealedHands.map((r) => r.seat)).toEqual([1]);
  });

  it('旧会话不冻结：game.start 归一后比较（xzdd / 缺省都成功），xlch ⇒ 12012', async () => {
    const { raw, version } = oldMahjongJson();
    redisDouble._store.set('game:session:MJ-OLD', raw);

    const service = makeService();
    const req = { ...MJ_REQ, roomCode: 'MJ-OLD' };

    const retried = await service.startGame({ ...req, variant: 'xzdd' });
    expect(retried.version, '旧会话（无 variant）按归一后 xzdd 比较 ⇒ 幂等复用').toBe(version);

    const byDefault = await service.startGame({ ...req });
    expect(byDefault.version).toBe(version);

    await expect(service.startGame({ ...req, variant: 'xlch' })).rejects.toMatchObject({
      code: ErrCode.GAME_UNAVAILABLE,
    });
  });
});

describe('T9 game.start variant 幂等（D22）', () => {
  beforeEach(() => {
    resetRedisDouble();
  });

  it('variant 透传到会话；同 variant 重试幂等（同 version），rules 漂移仍只 WARN', async () => {
    const service = makeService();
    const warn = vi
      .spyOn(
        (service as unknown as { logger: { warn: (...args: unknown[]) => void } }).logger,
        'warn',
      )
      .mockImplementation(() => undefined);

    const first = await service.startGame({ ...MJ_REQ, roomCode: 'MJ-V1', variant: 'xlch' });
    const session = (await service.getSession<MahjongSession>('MJ-V1'))!;
    expect(session.variant).toBe('xlch');

    const second = await service.startGame({
      ...MJ_REQ,
      roomCode: 'MJ-V1',
      variant: 'xlch',
      rules: { ...DEFAULT_CHENGDU_RULES, lackWindowMs: 16000 },
    });
    expect(second.version, '同 variant 重试不得重新发牌').toBe(first.version);
    expect(warn, 'rules 漂移只 WARN、不拒绝（P1-3 纪律不变）').toHaveBeenCalledTimes(1);

    await expect(
      service.startGame({ ...MJ_REQ, roomCode: 'MJ-V1', variant: 'xzdd' }),
    ).rejects.toMatchObject({ code: ErrCode.GAME_UNAVAILABLE });
  });

  it('未带 variant 与 variant=xzdd 归一后等价；xlch ⇒ 12012', async () => {
    const service = makeService();

    const first = await service.startGame({ ...MJ_REQ, roomCode: 'MJ-DEF' });
    const session = (await service.getSession<MahjongSession>('MJ-DEF'))!;
    expect(session.variant, '新会话缺省 xzdd').toBe('xzdd');
    const second = await service.startGame({ ...MJ_REQ, roomCode: 'MJ-DEF', variant: 'xzdd' });
    expect(second.version).toBe(first.version);

    // 反向：先显式 xzdd，再缺省重试。
    const third = await service.startGame({ ...MJ_REQ, roomCode: 'MJ-DEF2', variant: 'xzdd' });
    const fourth = await service.startGame({ ...MJ_REQ, roomCode: 'MJ-DEF2' });
    expect(fourth.version).toBe(third.version);

    await expect(
      service.startGame({ ...MJ_REQ, roomCode: 'MJ-DEF2', variant: 'xlch' }),
    ).rejects.toMatchObject({ code: ErrCode.GAME_UNAVAILABLE });
  });

  it('非麻将带 variant ⇒ 10001，且不建会话', async () => {
    const service = makeService();
    const dto = {
      roomCode: 'DDZ-VAR',
      baseScore: 100,
      variant: 'xlch' as const,
      players: [
        { id: 'user-1', seat: 0, isRobot: false },
        { id: 'user-2', seat: 1, isRobot: false },
        { id: 'user-3', seat: 2, isRobot: false },
      ],
    };
    await expect(service.startGame(dto)).rejects.toMatchObject({ code: ErrCode.BAD_PARAM });
    expect(await service.getSnapshot('DDZ-VAR')).toBeNull();
  });

  it('非法 variant（类型逃逸）⇒ 10001，且不建会话', async () => {
    const service = makeService();
    const dto = {
      ...MJ_REQ,
      roomCode: 'MJ-BAD',
      variant: 'blood',
    } as unknown as Parameters<GameService['startGame']>[0];

    await expect(service.startGame(dto)).rejects.toMatchObject({ code: ErrCode.BAD_PARAM });
    expect(await service.getSnapshot('MJ-BAD')).toBeNull();
  });
});
