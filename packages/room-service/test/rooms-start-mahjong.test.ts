/**
 * T11 / spec §3.2：麻将开局资损闸。
 *
 * `sbr` 预设的 48×底花猪 burn 在金币场默认**不开**；仅 `game.mahjong.sbrGoldEnabled=true`
 * 放行。失败走 `failPdkStart`（不 announce/不 start/房间保持 waiting）——与规则读取失败同形。
 */
import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { of } from 'rxjs';
import type { Redis } from 'ioredis';
import { DEFAULT_CHENGDU_RULES, DEFAULT_SBR_RULES } from '@fight-the-landlord/shared';
import { RPC_PATTERNS } from '@fight-the-landlord/protocol';
import { RoomStartService } from '../src/rooms/rooms.start';
import { RoomsService } from '../src/rooms/rooms.service';
import { GameClient } from '../src/gateway/game.client';
import { RobotClient } from '../src/gateway/robot.client';
import { createFakeRedis, asRedis, type FakeRedis } from './helpers/fake-redis';
import { asConfigCache, makeConfigCache, type ConfigCacheStub } from './helpers/config-cache.stub';
import { ReconnectService } from '../src/reconnect/reconnect.service';
import { CHANNELS } from '../src/channels';

describe('RoomStartService：麻将 sbr 金币场资损闸', () => {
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
      { get: vi.fn(), apply: vi.fn() } as never,
      { ensureBots: vi.fn(), afterSettle: vi.fn() } as never,
      new ReconnectService(asRedis(redis)),
      asConfigCache(configCache),
    );
  });

  async function mahjongRoom(code = 'MJ001'): Promise<void> {
    await rooms.create({ mode: 'gold', roomCode: code, gameType: 'mahjong' });
    for (const id of ['u1', 'u2', 'u3', 'u4']) await rooms.join(code, id, 'mahjong');
  }

  /** 血流（xlch）麻将房：4 人全部按房间变体入座。 */
  async function xlchRoom(code = 'XLCH01'): Promise<void> {
    await rooms.create({ mode: 'gold', roomCode: code, gameType: 'mahjong', variant: 'xlch' });
    for (const id of ['u1', 'u2', 'u3', 'u4']) await rooms.join(code, id, 'mahjong', 'xlch');
  }

  /** `room.matched` 公告载荷（`match:events` 频道上的 JSON）。 */
  const announced = () =>
    (redis.publish as ReturnType<typeof vi.fn>).mock.calls
      .filter(([channel]) => channel === CHANNELS.matchEvents)
      .map(
        ([, message]) =>
          JSON.parse(String(message)) as { event?: string; gameType?: string; variant?: string },
      )
      .filter((event) => event.event === 'room.matched');

  it('金币场 + sbr(burn48) + 闸关 ⇒ 不开局，房间仍 waiting', async () => {
    await mahjongRoom();
    configCache.mahjongRules.mockReturnValue({ ...DEFAULT_SBR_RULES });
    configCache.mahjongSbrGoldEnabled.mockReturnValue(false);

    const outcome = await service.startRoomOutcome('MJ001', { strict: false });

    expect(outcome).not.toBe('started');
    expect((await rooms.findOne('MJ001'))!.status).toBe('waiting');
    expect(calls.some((c) => c.pattern === RPC_PATTERNS.gameStart)).toBe(false);
  });

  it('闸开 ⇒ 正常开局并带麻将规则快照', async () => {
    await mahjongRoom();
    configCache.mahjongRules.mockReturnValue({ ...DEFAULT_SBR_RULES });
    configCache.mahjongSbrGoldEnabled.mockReturnValue(true);

    const outcome = await service.startRoomOutcome('MJ001', { strict: false });

    expect(outcome).toBe('started');
    const start = calls.find((c) => c.pattern === RPC_PATTERNS.gameStart)?.data as {
      gameType?: string;
      rules?: unknown;
    };
    expect(start.gameType).toBe('mahjong');
    expect(start.rules).toEqual(DEFAULT_SBR_RULES);
  });

  it('chengdu(payEach) 金币场不读闸 ⇒ 默认规则正常开局', async () => {
    await mahjongRoom();
    configCache.mahjongRules.mockReturnValue({ ...DEFAULT_CHENGDU_RULES });
    configCache.mahjongSbrGoldEnabled.mockReturnValue(false);

    const outcome = await service.startRoomOutcome('MJ001', { strict: false });

    expect(outcome).toBe('started');
  });

  /**
   * 血流 T16（spec §4.5.4 / D18）：`room.matched` 的第一个生产者 —— `announce` 必须
   * 从房间 meta 取 variant；旧麻将房（Hash 缺 variant）出站归一 `xzdd`（与 `RoomInfo` 同规则）。
   */
  it('T16：room.matched 公告带麻将变体（旧房归一 xzdd）', async () => {
    await mahjongRoom();
    configCache.mahjongRules.mockReturnValue({ ...DEFAULT_CHENGDU_RULES });

    await service.startRoomOutcome('MJ001', { strict: false });

    expect(announced()).toHaveLength(1);
    expect(announced()[0]).toMatchObject({ gameType: 'mahjong', variant: 'xzdd' });
  });

  it('T16：xlch 房的 room.matched 公告带 xlch（从房间 meta 取）', async () => {
    await xlchRoom();
    // T17 起关闸会在开局处拦 xlch；开闸让本用例只看公告装配（前向兼容）。
    configCache.mahjongXlchEnabled.mockReturnValue(true);
    configCache.mahjongRules.mockReturnValue({ ...DEFAULT_CHENGDU_RULES });

    const outcome = await service.startRoomOutcome('XLCH01', { strict: false });

    expect(outcome).toBe('started');
    expect(announced()).toHaveLength(1);
    expect(announced()[0]).toMatchObject({ gameType: 'mahjong', variant: 'xlch' });
  });

  it('T16：非麻将房（斗地主）的公告不带 variant 键（协议：仅麻将载荷合法）', async () => {
    await rooms.create({ mode: 'practice', roomCode: 'DDZ001' });
    for (const id of ['u1', 'u2', 'u3']) await rooms.join('DDZ001', id);

    await service.startRoomOutcome('DDZ001', { strict: true });

    expect(announced()).toHaveLength(1);
    expect(announced()[0]).not.toHaveProperty('variant');
  });
});
