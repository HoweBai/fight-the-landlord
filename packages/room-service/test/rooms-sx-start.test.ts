import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { of } from 'rxjs';
import type { Redis } from 'ioredis';
import { RPC_PATTERNS, parseMahjongRules } from '@fight-the-landlord/protocol';
import { RoomStartService } from '../src/rooms/rooms.start';
import { RoomsService } from '../src/rooms/rooms.service';
import { GameClient } from '../src/gateway/game.client';
import { RobotClient } from '../src/gateway/robot.client';
import { ReconnectService } from '../src/reconnect/reconnect.service';
import { createFakeRedis, asRedis, type FakeRedis } from './helpers/fake-redis';
import { asConfigCache, makeConfigCache, type ConfigCacheStub } from './helpers/config-cache.stub';

describe('RoomStartService 山西麻将 sx：开局读房间快照 / 关闸 sx_off', () => {
  let redis: FakeRedis;
  let rooms: RoomsService;
  let configCache: ConfigCacheStub;
  let service: RoomStartService;
  let calls: Array<{ pattern: string; data: unknown }>;

  beforeEach(() => {
    vi.clearAllMocks();
    redis = createFakeRedis();
    configCache = makeConfigCache();
    configCache.mahjongVariantEnabled.mockImplementation((v: string) => v === 'xzdd' || v === 'sx');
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

  async function sxRoom(code: string) {
    await rooms.create({
      mode: 'practice',
      roomCode: code,
      gameType: 'mahjong',
      variant: 'sx',
      sxRules: { tingMode: 'required', drawWallStacks: 5 },
    });
    for (const id of ['u1', 'u2', 'u3', 'u4']) await rooms.join(code, id, 'mahjong', 'sx');
  }

  it('开局使用房间 sxRules 快照（含 claimWindowMs），不读实时全局配置', async () => {
    configCache.mahjongRules.mockImplementation((v?: string) =>
      v === 'sx'
        ? parseMahjongRules({ preset: 'shanxi', claimWindowMs: 9000, sx: { tingMode: 'required' } })
        : parseMahjongRules({ preset: 'chengdu' }),
    );
    await sxRoom('SXSTART');
    // 建房后把全局默认改成完全不同的值；开局仍必须用房间快照
    configCache.mahjongRules.mockImplementation(() =>
      parseMahjongRules({ preset: 'shanxi', claimWindowMs: 3000, sx: { lackMode: 'requireOne' } }),
    );
    const before = configCache.mahjongRules.mock.calls.length;
    const ok = await service.startRoom('SXSTART', { strict: true });
    expect(ok).toBe(true);
    expect(configCache.mahjongRules.mock.calls.length).toBe(before);
    const start = calls.find((c) => c.pattern === RPC_PATTERNS.gameStart)!.data as {
      variant?: string;
      rules: { preset: string; claimWindowMs: number; sx?: { tingMode?: string; drawWallStacks?: number; lackMode?: string } };
    };
    expect(start.variant).toBe('sx');
    expect(start.rules.preset).toBe('shanxi');
    expect(start.rules.claimWindowMs).toBe(9000);
    expect(start.rules.sx).toMatchObject({ tingMode: 'required', drawWallStacks: 5 });
    expect(start.rules.sx?.lackMode).toBe('none');
  });

  it('sx 关闸 ⇒ fatal（sx_off），不调 game.start', async () => {
    await sxRoom('SXOFF1');
    configCache.mahjongVariantEnabled.mockImplementation((v: string) => v === 'xzdd');
    const result = await service.startRoomOutcome('SXOFF1', { strict: true });
    expect(result).toBe('fatal');
    expect(calls.some((c) => c.pattern === RPC_PATTERNS.gameStart)).toBe(false);
    expect((await rooms.findOne('SXOFF1'))?.status).toBe('cancelled');
  });

});
