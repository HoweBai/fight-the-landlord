import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { of } from 'rxjs';
import type { Redis } from 'ioredis';
import { DEFAULT_CHENGDU_RULES } from '@fight-the-landlord/shared';
import { ErrCode, RPC_PATTERNS } from '@fight-the-landlord/protocol';
import { RoomStartService } from '../src/rooms/rooms.start';
import { RoomsService, toRoomInfo } from '../src/rooms/rooms.service';
import { matchQueueKey, parseMatchQueueKey, queueKeyOfTicket } from '../src/match/match.service';
import { GameClient } from '../src/gateway/game.client';
import { RobotClient } from '../src/gateway/robot.client';
import { ReconnectService } from '../src/reconnect/reconnect.service';
import { createFakeRedis, asRedis, type FakeRedis } from './helpers/fake-redis';
import { asConfigCache, makeConfigCache, type ConfigCacheStub } from './helpers/config-cache.stub';
import { makeMatchServiceHarness } from './helpers/match-service-harness';
import { C, makeDeps, makeSocket, route } from './helpers/router-deps';
import { CHANNELS } from '../src/channels';

describe('麻将 profile 队列键（2026-12-21）', () => {
  it('option profile 使用独立 p 段键；解析回 baseVariant/profileId；未知 profile 拒绝', () => {
    const key = matchQueueKey('random', 'mahjong', 4, 15, 'global', 'xzdd', 'xzdd_exchange_off');
    expect(key).toBe('match:queue:random:mahjong:p:xzdd_exchange_off:4:15:global');
    expect(parseMatchQueueKey(key)).toEqual({
      key,
      mode: 'random',
      gameType: 'mahjong',
      playerCount: 4,
      baseScore: 15,
      region: 'global',
      legacy: false,
      variant: 'xzdd',
      profileId: 'xzdd_exchange_off',
    });
    expect(parseMatchQueueKey('match:queue:random:mahjong:p:unknown_profile:4:15:global')).toBeNull();
    // base profile 仍走既有键形状
    expect(matchQueueKey('random', 'mahjong', 4, 15, 'global', 'xzdd')).toBe(
      'match:queue:random:mahjong:4:15:global',
    );
  });

  it('addToQueue/readMeta/queueKeyOfTicket/cancelQueue 冻结 option profile 键', async () => {
    const h = makeMatchServiceHarness();
    h.configCache.mahjongVariantEnabled.mockReturnValue(true);
    await h.service.addToQueue('p1', 'random', 15, undefined, undefined, {
      gameType: 'mahjong',
      playerCount: 4,
      variant: 'xzdd',
      profileId: 'xzdd_exchange_off',
    });
    const key = 'match:queue:random:mahjong:p:xzdd_exchange_off:4:15:global';
    expect(h.redis._zsets.get(key)?.has('p1')).toBe(true);
    const meta = await h.service.readMeta('p1');
    expect(meta?.profileId).toBe('xzdd_exchange_off');
    expect(queueKeyOfTicket(meta!)).toBe(key);
    await h.service.cancelQueue('p1');
    expect(h.redis._zsets.get(key)?.has('p1') ?? false).toBe(false);
  });
});

describe('RoomsService / RoomStartService：option profile 建房入房开局', () => {
  let redis: FakeRedis;
  let rooms: RoomsService;
  let configCache: ConfigCacheStub;
  let service: RoomStartService;
  let calls: Array<{ pattern: string; data: unknown }>;

  beforeEach(() => {
    redis = createFakeRedis();
    configCache = makeConfigCache();
    rooms = new RoomsService(asRedis(redis), asConfigCache(configCache));
    calls = [];
    const rpcSend = vi.fn((pattern: string, data: unknown) => {
      calls.push({ pattern, data });
      return of({ ok: true, data: {} });
    });
    const proxy = { send: rpcSend } as never;
    service = new RoomStartService(
      asRedis(redis) as Redis,
      rooms,
      new GameClient(proxy),
      new RobotClient(proxy),
      { get: vi.fn(), apply: vi.fn(), entryFeeSkip: vi.fn(async () => ({ inserted: true })) } as never,
      { ensureBots: vi.fn(), afterSettle: vi.fn() } as never,
      new ReconnectService(asRedis(redis)),
      asConfigCache(configCache),
    );
  });

  async function optionRoom(code: string, profileId = 'xzdd_exchange_off') {
    configCache.mahjongVariantEnabled.mockReturnValue(true);
    configCache.mahjongExchangeThreeSelectable.mockReturnValue(true);
    await rooms.create({
      mode: 'practice',
      roomCode: code,
      gameType: 'mahjong',
      variant: 'xzdd',
      profileId,
    });
    for (const id of ['u1', 'u2', 'u3', 'u4']) {
      await rooms.join(code, id, 'mahjong', 'xzdd', undefined, profileId);
    }
  }

  const startRules = () =>
    [...calls].reverse().find((c) => c.pattern === RPC_PATTERNS.gameStart)?.data as {
      rules?: { exchangeThreeEnabled?: boolean };
    };

  it('option profile 建房落盘 profileId，RoomInfo 输出 profileId；selectable 关闭拒绝建房', async () => {
    configCache.mahjongVariantEnabled.mockReturnValue(true);
    configCache.mahjongExchangeThreeSelectable.mockReturnValue(true);
    const room = await rooms.create({
      mode: 'practice',
      roomCode: 'OPT001',
      gameType: 'mahjong',
      profileId: 'xzdd_exchange_off',
    });
    expect(room.variant).toBe('xzdd');
    expect(room.profileId).toBe('xzdd_exchange_off');
    expect(toRoomInfo({ ...room, players: [] })).toMatchObject({
      variant: 'xzdd',
      profileId: 'xzdd_exchange_off',
    });
    configCache.mahjongExchangeThreeSelectable.mockReturnValue(false);
    await expect(
      rooms.create({
        mode: 'practice',
        roomCode: 'OPT002',
        gameType: 'mahjong',
        profileId: 'xzdd_exchange_off',
      }),
    ).rejects.toMatchObject({ code: ErrCode.GAME_UNAVAILABLE });
  });

  it('入房按 profile 相等校验：base/xzdd 不能进 option 房；option 房匹配入房成功', async () => {
    configCache.mahjongVariantEnabled.mockReturnValue(true);
    configCache.mahjongExchangeThreeSelectable.mockReturnValue(true);
    await rooms.create({
      mode: 'practice',
      roomCode: 'OPT003',
      gameType: 'mahjong',
      variant: 'xzdd',
      profileId: 'xzdd_exchange_off',
    });
    await expect(rooms.join('OPT003', 'u1', 'mahjong', 'xzdd')).rejects.toMatchObject({
      code: ErrCode.GAME_UNAVAILABLE,
    });
    await expect(
      rooms.join('OPT003', 'u2', 'mahjong', 'xzdd', undefined, 'xzdd_exchange_on'),
    ).rejects.toMatchObject({ code: ErrCode.GAME_UNAVAILABLE });
    const joined = await rooms.join('OPT003', 'u3', 'mahjong', 'xzdd', undefined, 'xzdd_exchange_off');
    expect(joined.players).toHaveLength(1);
  });

  it('开局按 option profile 覆盖规则：off ⇒ exchangeThreeEnabled=false；on ⇒ true', async () => {
    await optionRoom('OPT004', 'xzdd_exchange_off');
    configCache.mahjongRules.mockReturnValue({ ...DEFAULT_CHENGDU_RULES });
    expect(await service.startRoomOutcome('OPT004', { strict: false })).toBe('started');
    expect(startRules().rules?.exchangeThreeEnabled).toBe(false);
    const announced = (redis.publish as ReturnType<typeof vi.fn>).mock.calls
      .filter(([ch]) => ch === CHANNELS.matchEvents)
      .map(([, raw]) => JSON.parse(String(raw)) as { event?: string; profileId?: string })
      .filter((e) => e.event === 'room.matched');
    expect(announced.some((e) => e.profileId === 'xzdd_exchange_off')).toBe(true);

    await optionRoom('OPT005', 'xzdd_exchange_on');
    configCache.mahjongRules.mockReturnValue({ ...DEFAULT_CHENGDU_RULES });
    expect(await service.startRoomOutcome('OPT005', { strict: false })).toBe('started');
    expect(startRules().rules?.exchangeThreeEnabled).toBe(true);
  });

  it('开局时 selectable 已关闭 ⇒ fatal 取消、不调 game.start', async () => {
    await optionRoom('OPT006', 'xzdd_exchange_off');
    configCache.mahjongExchangeThreeSelectable.mockReturnValue(false);
    configCache.mahjongRules.mockReturnValue({ ...DEFAULT_CHENGDU_RULES });
    expect(await service.startRoomOutcome('OPT006', { strict: false })).toBe('fatal');
    expect(calls.some((c) => c.pattern === RPC_PATTERNS.gameStart)).toBe(false);
    expect((await rooms.findOne('OPT006'))!.status).toBe('cancelled');
  });
});

describe('message.router：换三张大厅选项 profile 校验', () => {
  it('room.match：option profile + selectable=true 入队携带 profileId；selectable=false 拒绝 12012', async () => {
    const { deps, match, configCache } = makeDeps();
    match.readMeta.mockResolvedValue(null);
    configCache.mahjongVariantEnabled.mockReturnValue(true);
    configCache.mahjongExchangeThreeSelectable.mockReturnValue(true);
    const ok = await route(
      deps,
      makeSocket('alice'),
      C('room.match', {
        mode: 'random',
        baseScore: 15,
        gameType: 'mahjong',
        profileId: 'xzdd_exchange_off',
      }),
    );
    expect(ok.code).toBe(0);
    expect(match.addToQueue).toHaveBeenCalledWith(
      'alice',
      'random',
      15,
      undefined,
      expect.any(Object),
      expect.objectContaining({
        gameType: 'mahjong',
        playerCount: 4,
        profileId: 'xzdd_exchange_off',
      }),
    );

    const { deps: deps2, match: match2, configCache: config2 } = makeDeps();
    match2.readMeta.mockResolvedValue(null);
    config2.mahjongVariantEnabled.mockReturnValue(true);
    config2.mahjongExchangeThreeSelectable.mockReturnValue(false);
    const denied = await route(
      deps2,
      makeSocket('bob'),
      C('room.match', {
        mode: 'random',
        baseScore: 15,
        gameType: 'mahjong',
        profileId: 'xzdd_exchange_off',
      }),
    );
    expect(denied.code).toBe(ErrCode.GAME_UNAVAILABLE);
    expect(match2.addToQueue).not.toHaveBeenCalled();
  });

  it('room.join：option 房要求相同 profileId；base 请求或缺 profileId 均拒绝 12012', async () => {
    const { deps, rooms, configCache } = makeDeps();
    configCache.mahjongVariantEnabled.mockReturnValue(true);
    configCache.mahjongExchangeThreeSelectable.mockReturnValue(true);
    rooms.findOne.mockResolvedValue({
      code: 'ROOM1',
      mode: 'practice',
      players: [{ userId: 'u1', seat: 0, isRobot: false }],
      maxPlayers: 4,
      status: 'waiting',
      baseScore: 15,
      createdAt: Date.now(),
      timeoutAt: Date.now() + 30_000,
      gameType: 'mahjong',
      variant: 'xzdd',
      profileId: 'xzdd_exchange_off',
    });
    const missing = await route(
      deps,
      makeSocket('bob'),
      C('room.join', { roomCode: 'ROOM1', gameType: 'mahjong', variant: 'xzdd' }),
    );
    expect(missing.code).toBe(ErrCode.GAME_UNAVAILABLE);
    const base = await route(
      deps,
      makeSocket('bob'),
      C('room.join', { roomCode: 'ROOM1', gameType: 'mahjong', variant: 'xzdd', profileId: 'xzdd' }),
    );
    expect(base.code).toBe(ErrCode.GAME_UNAVAILABLE);
    const wrong = await route(
      deps,
      makeSocket('bob'),
      C('room.join', {
        roomCode: 'ROOM1',
        gameType: 'mahjong',
        variant: 'xzdd',
        profileId: 'xzdd_exchange_on',
      }),
    );
    expect(wrong.code).toBe(ErrCode.GAME_UNAVAILABLE);
    const ok = await route(
      deps,
      makeSocket('u1'),
      C('room.join', {
        roomCode: 'ROOM1',
        gameType: 'mahjong',
        variant: 'xzdd',
        profileId: 'xzdd_exchange_off',
      }),
    );
    expect(ok.code).toBe(0);
  });

  it('room.join：带 mahjongRules 快照的房忽略大厅 profileId，只校验 baseVariant', async () => {
    const { deps, rooms, configCache } = makeDeps();
    configCache.mahjongVariantEnabled.mockReturnValue(true);
    // selectable=false 也不应拦截快照房（规则由房间快照决定）
    configCache.mahjongExchangeThreeSelectable.mockReturnValue(false);
    const snapshot = { ...DEFAULT_CHENGDU_RULES, exchangeThreeEnabled: false };
    rooms.findOne.mockResolvedValue({
      code: 'SNAP01',
      mode: 'practice',
      players: [{ userId: 'u1', seat: 0, isRobot: false }],
      maxPlayers: 4,
      status: 'waiting',
      baseScore: 15,
      createdAt: Date.now(),
      timeoutAt: Date.now() + 30_000,
      gameType: 'mahjong',
      variant: 'xzdd',
      mahjongRules: snapshot,
    });
    for (const payload of [
      { gameType: 'mahjong', variant: 'xzdd' },
      { gameType: 'mahjong', variant: 'xzdd', profileId: 'xzdd_exchange_on' },
      { gameType: 'mahjong', profileId: 'xzdd_exchange_off' },
    ]) {
      const ack = await route(
        deps,
        makeSocket('u1'),
        C('room.join', { roomCode: 'SNAP01', ...payload }),
      );
      expect(ack.code, JSON.stringify(payload)).toBe(0);
    }
    const wrongVariant = await route(
      deps,
      makeSocket('u1'),
      C('room.join', {
        roomCode: 'SNAP01',
        gameType: 'mahjong',
        variant: 'xlch',
        profileId: 'xlch_exchange_on',
      }),
    );
    expect(wrongVariant.code).toBe(ErrCode.GAME_UNAVAILABLE);
    const crossProfile = await route(
      deps,
      makeSocket('u1'),
      C('room.join', {
        roomCode: 'SNAP01',
        gameType: 'mahjong',
        profileId: 'xlch_exchange_on',
      }),
    );
    expect(crossProfile.code).toBe(ErrCode.GAME_UNAVAILABLE);
  });
});
