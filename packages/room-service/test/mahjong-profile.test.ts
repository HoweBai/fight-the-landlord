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
