import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { of } from 'rxjs';
import type { Redis } from 'ioredis';
import {
  DEFAULT_CHENGDU_RULES,
  DEFAULT_TUIDAOHU_RULES,
  RPC_PATTERNS,
} from '@fight-the-landlord/protocol';
import { RoomStartService } from '../src/rooms/rooms.start';
import { RoomsService } from '../src/rooms/rooms.service';
import { GameClient } from '../src/gateway/game.client';
import { RobotClient } from '../src/gateway/robot.client';
import { ReconnectService } from '../src/reconnect/reconnect.service';
import { createFakeRedis, asRedis, type FakeRedis } from './helpers/fake-redis';
import { asConfigCache, makeConfigCache, type ConfigCacheStub } from './helpers/config-cache.stub';

describe('RoomStartService 好友房规则快照优先（pdk / mahjong / ddz）', () => {
  let redis: FakeRedis;
  let rooms: RoomsService;
  let configCache: ConfigCacheStub;
  let service: RoomStartService;
  let calls: Array<{ pattern: string; data: unknown }>;

  beforeEach(() => {
    vi.clearAllMocks();
    redis = createFakeRedis();
    configCache = makeConfigCache();
    configCache.mahjongVariantEnabled.mockImplementation(
      (v: string) => v === 'xzdd' || v === 'tdh' || v === 'xzdd_hz',
    );
    rooms = new RoomsService(asRedis(redis), asConfigCache(configCache));
    calls = [];
    const handlers = new Map<string, (data: unknown) => unknown>();
    const send = vi.fn((pattern: string, data: unknown) => {
      calls.push({ pattern, data });
      const handler = handlers.get(pattern);
      if (handler) return handler(data);
      return of({ ok: true, data: {} });
    });
    const proxy = { send } as never;
    const currency = { get: vi.fn(), apply: vi.fn() };
    const robotFunding = { ensureBots: vi.fn(async () => undefined), afterSettle: vi.fn() };
    service = new RoomStartService(
      asRedis(redis) as Redis,
      rooms,
      new GameClient(proxy),
      new RobotClient(proxy),
      currency as never,
      robotFunding as never,
      new ReconnectService(asRedis(redis)),
      asConfigCache(configCache),
    );
  });

  function gameStartPayload(): { rules?: unknown; variant?: string } {
    return calls.find((c) => c.pattern === RPC_PATTERNS.gameStart)!.data as {
      rules?: unknown;
      variant?: string;
    };
  }

  it('跑得快：房间有 pdkRules 快照时使用快照且不读实时配置', async () => {
    configCache.paodekuaiEnabled.mockReturnValue(true);
    await rooms.create({
      mode: 'practice',
      roomCode: 'PDKS1',
      gameType: 'paodekuai',
      pdkRules: { bareTrioEnabled: false, multiplierCap: 16 },
    });
    for (const id of ['u1', 'u2', 'u3']) await rooms.join('PDKS1', id, 'paodekuai');
    const before = configCache.pdkRules.mock.calls.length;
    configCache.pdkRules.mockImplementation(() => {
      throw new Error('should not read live pdk rules');
    });
    const ok = await service.startRoom('PDKS1', { strict: true });
    expect(ok).toBe(true);
    expect(configCache.pdkRules.mock.calls.length).toBe(before);
    expect(gameStartPayload().rules).toMatchObject({
      bareTrioEnabled: false,
      multiplierCap: 16,
    });
  });

  it('麻将非 sx：有 mahjongRules 快照时使用快照且不读实时配置/不套 profile', async () => {
    configCache.mahjongVariantEnabled.mockReturnValue(true);
    await rooms.create({
      mode: 'practice',
      roomCode: 'MJRS1',
      gameType: 'mahjong',
      variant: 'tdh',
      mahjongRules: { tdh: { allowChi: true } },
    });
    for (const id of ['u1', 'u2', 'u3', 'u4']) await rooms.join('MJRS1', id, 'mahjong', 'tdh');
    const before = configCache.mahjongRules.mock.calls.length;
    configCache.mahjongRules.mockImplementation(() => {
      throw new Error('should not read live mahjong rules');
    });
    const ok = await service.startRoom('MJRS1', { strict: true });
    expect(ok).toBe(true);
    expect(configCache.mahjongRules.mock.calls.length).toBe(before);
    const payload = gameStartPayload();
    expect(payload.variant).toBe('tdh');
    expect(payload.rules).toMatchObject({ preset: 'tuidaohu', tdh: { allowChi: true } });
    expect((payload.rules as { tdh: { fanTable: unknown } }).tdh.fanTable).toEqual(
      DEFAULT_TUIDAOHU_RULES.tdh?.fanTable,
    );
  });

  it('麻将非 sx：无快照的旧房仍走实时配置（回归）', async () => {
    await rooms.create({
      mode: 'practice',
      roomCode: 'MJRS2',
      gameType: 'mahjong',
      variant: 'xzdd',
    });
    for (const id of ['u1', 'u2', 'u3', 'u4']) await rooms.join('MJRS2', id, 'mahjong', 'xzdd');
    configCache.mahjongRules.mockReturnValue(DEFAULT_CHENGDU_RULES);
    const ok = await service.startRoom('MJRS2', { strict: true });
    expect(ok).toBe(true);
    expect(configCache.mahjongRules).toHaveBeenCalledWith('xzdd');
    expect(gameStartPayload().rules).toEqual(DEFAULT_CHENGDU_RULES);
  });

  it('斗地主 3 人：房间 ddzRules 快照随 game.start 传递', async () => {
    await rooms.create({
      mode: 'practice',
      roomCode: 'DDZS1',
      gameType: 'doudizhu',
      ddzRules: { bombMultiplierEnabled: false },
    });
    for (const id of ['u1', 'u2', 'u3']) await rooms.join('DDZS1', id, 'doudizhu');
    const ok = await service.startRoom('DDZS1', { strict: true });
    expect(ok).toBe(true);
    expect(gameStartPayload().rules).toEqual({
      bombMultiplierEnabled: false,
      springMultiplierEnabled: true,
      multiplierCap: null,
    });
  });

  it('二人斗地主：ddzRules 快照随 game.start 传递', async () => {
    configCache.doudizhuTwoPlayerEnabled.mockReturnValue(true);
    configCache.supportsRoomPlayerCount.mockImplementation(
      (gameType: string, playerCount: number) =>
        gameType === 'doudizhu' && (playerCount === 2 || playerCount === 3),
    );
    await rooms.create({
      mode: 'practice',
      roomCode: 'DDZ2S1',
      gameType: 'doudizhu',
      playerCount: 2,
      ddzRules: { springMultiplierEnabled: false, multiplierCap: 8 },
    });
    for (const id of ['u1', 'u2']) await rooms.join('DDZ2S1', id, 'doudizhu', undefined, 2);
    const ok = await service.startRoom('DDZ2S1', { strict: true });
    expect(ok).toBe(true);
    expect(gameStartPayload().rules).toEqual({
      bombMultiplierEnabled: true,
      springMultiplierEnabled: false,
      multiplierCap: 8,
    });
  });
});
