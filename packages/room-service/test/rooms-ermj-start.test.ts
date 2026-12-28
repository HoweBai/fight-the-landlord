import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { of } from 'rxjs';
import type { Redis } from 'ioredis';
import { RPC_PATTERNS, parseMahjongRules, type ErmjRoomRulesOverrides } from '@fight-the-landlord/protocol';
import { RoomStartService } from '../src/rooms/rooms.start';
import { RoomsService } from '../src/rooms/rooms.service';
import { GameClient } from '../src/gateway/game.client';
import { RobotClient } from '../src/gateway/robot.client';
import { ReconnectService } from '../src/reconnect/reconnect.service';
import { createFakeRedis, asRedis, type FakeRedis } from './helpers/fake-redis';
import { asConfigCache, makeConfigCache, type ConfigCacheStub } from './helpers/config-cache.stub';

describe('RoomStartService 二人麻将 ermj：开局读房间快照 / 旧房 fallback 回填 / 关闸 ermj_off', () => {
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
      (v: string) => v === 'xzdd' || v === 'ermj',
    );
    configCache.supportsRoomPlayerCount.mockImplementation(
      (gameType: string, playerCount: number, variant?: string) =>
        gameType !== 'mahjong' ? true : playerCount === (variant === 'ermj' ? 2 : 4),
    );
    configCache.mahjongRules.mockImplementation(() =>
      parseMahjongRules({ preset: 'ermj', claimWindowMs: 9000, ermj: { minFanToHu: 2 } }),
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

  async function ermjRoom(
    code: string,
    overrides?: ErmjRoomRulesOverrides,
  ): Promise<void> {
    const created = await rooms.create({
      mode: 'practice',
      roomCode: code,
      gameType: 'mahjong',
      variant: 'ermj',
      baseScore: 15,
      ...(overrides === undefined ? {} : { ermjRules: overrides }),
    });
    expect(created.maxPlayers).toBe(2);
    for (const id of ['u1', 'u2']) await rooms.join(code, id, 'mahjong', 'ermj', 2);
  }

  it('开局使用房间 ermjRules 快照（含 claimWindowMs），不读实时全局配置', async () => {
    await ermjRoom('ERMJST1', { minFanToHu: 6, allowChi: false });
    // 建房后把全局默认改成完全不同的值；开局仍必须用房间快照
    configCache.mahjongRules.mockImplementation(() =>
      parseMahjongRules({ preset: 'ermj', claimWindowMs: 3000, ermj: { fanCap: 88 } }),
    );
    const before = configCache.mahjongRules.mock.calls.length;
    const ok = await service.startRoom('ERMJST1', { strict: true });
    expect(ok).toBe(true);
    expect(configCache.mahjongRules.mock.calls.length).toBe(before);
    const start = calls.find((c) => c.pattern === RPC_PATTERNS.gameStart)!.data as {
      variant?: string;
      playerCount: number;
      rules: {
        preset: string;
        claimWindowMs: number;
        ermj?: { minFanToHu?: number; allowChi?: boolean; fanCap?: number };
      };
    };
    expect(start.variant).toBe('ermj');
    expect(start.playerCount).toBe(2);
    expect(start.rules.preset).toBe('ermj');
    expect(start.rules.claimWindowMs).toBe(9000);
    expect(start.rules.ermj).toMatchObject({ minFanToHu: 6, allowChi: false, fanCap: 0 });
  });

  it('旧房无 ermjRules 快照：fallback 读全局规则并回填快照', async () => {
    await ermjRoom('ERMJOLD', undefined);
    const hash = redis.hashes.get('room:ERMJOLD')!;
    delete hash.ermjRules;
    const loaded = await rooms.findOne('ERMJOLD');
    expect(loaded?.ermjRules).toBeUndefined();

    const ok = await service.startRoom('ERMJOLD', { strict: true });
    expect(ok).toBe(true);
    const backfilled = redis.hashes.get('room:ERMJOLD')!.ermjRules;
    expect(typeof backfilled).toBe('string');
    const parsed = JSON.parse(String(backfilled)) as {
      preset: string;
      claimWindowMs: number;
      ermj: { minFanToHu: number };
    };
    expect(parsed.preset).toBe('ermj');
    expect(parsed.claimWindowMs).toBe(9000);
    expect(parsed.ermj.minFanToHu).toBe(2);
    const start = calls.find((c) => c.pattern === RPC_PATTERNS.gameStart)?.data as
      | { rules: { preset: string; ermj?: { minFanToHu?: number } } }
      | undefined;
    expect(start?.rules.preset).toBe('ermj');
    expect(start?.rules.ermj?.minFanToHu).toBe(2);
  });

  it('ermj 关闸 ⇒ fatal（ermj_off），不调 game.start', async () => {
    await ermjRoom('ERMJOF1', { minFanToHu: 2 });
    configCache.mahjongVariantEnabled.mockImplementation((v: string) => v === 'xzdd');
    const result = await service.startRoomOutcome('ERMJOF1', { strict: true });
    expect(result).toBe('fatal');
    expect(calls.some((c) => c.pattern === RPC_PATTERNS.gameStart)).toBe(false);
    expect((await rooms.findOne('ERMJOF1'))?.status).toBe('cancelled');
  });
});
