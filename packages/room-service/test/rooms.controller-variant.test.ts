/**
 * 血流成河 T18 / spec §4.5.4 / D6 / D18：REST 好友房/入座的 **variant 传输面**。
 *
 * 本任务只碰 REST 边界（服务层变体校验是 T13、WS 入座是 T16、开局闸是 T17）：
 *  - DTO 声明 `variant?`（`@IsIn(['xzdd','xlch'])`）—— `ValidationPipe({whitelist:true})`
 *    会把未声明属性**静默剥掉**，所以「声明了」本身需要判据；
 *  - `create()`：好友房开关**仍第一道**（12006）；随后 xlch + 关闸 ⇒ 12012（入口短路，
 *    service 零调用）；白名单 input 必须带 variant（非麻将 variant 由 service 拒 12012）；
 *  - `join()`：variant 透传给 `RoomsService.join`（旧客户端缺省 → 三参调用形状不变）。
 */
import 'reflect-metadata';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { HttpException } from '@nestjs/common';
import { validate } from 'class-validator';
import { ErrCode } from '@fight-the-landlord/protocol';
import { RoomsController } from '../src/rooms/rooms.controller';
import { CreateRoomDto, JoinRoomDto, RoomMode } from '../src/rooms/rooms.dto';
import { MANUAL_ROOM_TIMEOUT_MS } from '../src/rooms/rooms.timeout';
import { DomainError } from '../src/http/errors';
import type { Room, RoomsService } from '../src/rooms/rooms.service';
import { asConfigCache, makeConfigCache, type ConfigCacheStub } from './helpers/config-cache.stub';

const room = (over: Partial<Room> = {}): Room => ({
  code: 'AAA111',
  mode: 'random',
  baseScore: 15,
  players: [],
  maxPlayers: 3,
  status: 'waiting',
  createdAt: Date.now(),
  timeoutAt: Date.now() + 30_000,
  ...over,
});

describe('T18：DTO 的 variant 校验元数据（whitelist 不会剥掉它们）', () => {
  it('CreateRoomDto 接受 xzdd/xlch，拒绝非法变体', async () => {
    for (const variant of ['xzdd', 'xlch'] as const) {
      const ok = Object.assign(new CreateRoomDto(), {
        mode: 'practice',
        gameType: 'mahjong',
        variant,
      });
      await expect(validate(ok), variant).resolves.toEqual([]);
    }
    for (const bad of ['bogus', 'XLCH', '']) {
      const dto = Object.assign(new CreateRoomDto(), { mode: 'practice', variant: bad });
      expect((await validate(dto)).length, JSON.stringify(bad)).toBeGreaterThan(0);
    }
  });

  it('JoinRoomDto 接受 xzdd/xlch，拒绝非法变体', async () => {
    for (const variant of ['xzdd', 'xlch'] as const) {
      const ok = Object.assign(new JoinRoomDto(), { gameType: 'mahjong', variant });
      await expect(validate(ok), variant).resolves.toEqual([]);
    }
    for (const bad of ['bogus', 'XLCH', '']) {
      const dto = Object.assign(new JoinRoomDto(), { variant: bad });
      expect((await validate(dto)).length, JSON.stringify(bad)).toBeGreaterThan(0);
    }
  });
});

describe('POST /api/rooms 的 variant（T18）：白名单透传与 xlch 关闸', () => {
  let cache: ConfigCacheStub;
  let rooms: {
    findAll: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    join: ReturnType<typeof vi.fn>;
    setFillDeadline: ReturnType<typeof vi.fn>;
  };
  let controller: RoomsController;

  beforeEach(() => {
    vi.clearAllMocks();
    cache = makeConfigCache();
    cache.friendRoomEnabled.mockReturnValue(true);
    rooms = {
      findAll: vi.fn(),
      create: vi.fn(),
      join: vi.fn(),
      setFillDeadline: vi.fn(async () => undefined),
    };
    controller = new RoomsController(rooms as unknown as RoomsService, asConfigCache(cache));
  });

  it('麻将 xlch 房（闸开）⇒ 白名单 input 带 variant，出站 RoomInfo 带 variant', async () => {
    cache.mahjongVariantEnabled.mockReturnValue(true);
    rooms.create.mockResolvedValue(
      room({ code: 'MJXL01', mode: 'practice', gameType: 'mahjong', variant: 'xlch' }),
    );

    const resp = await controller.create({
      mode: RoomMode.PRACTICE,
      gameType: 'mahjong',
      variant: 'xlch',
    });

    expect(rooms.create).toHaveBeenCalledWith(
      { mode: 'practice', gameType: 'mahjong', variant: 'xlch' },
      { timeoutMs: MANUAL_ROOM_TIMEOUT_MS },
    );
    expect(resp.code).toBe(ErrCode.OK);
    expect(resp.data).toMatchObject({ gameType: 'mahjong', variant: 'xlch' });
  });

  it('xlch + 关闸（种子 false）⇒ 12012，且入口短路（service 零调用）', async () => {
    rooms.create.mockResolvedValue(room());

    const err = await controller
      .create({ mode: RoomMode.PRACTICE, gameType: 'mahjong', variant: 'xlch' })
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(HttpException);
    expect((err as HttpException).getStatus()).toBe(400); // design.md §11.2：12012 ⇒ 400
    expect((err as HttpException).getResponse()).toMatchObject({ code: ErrCode.GAME_UNAVAILABLE });
    expect(rooms.create, '关闸拒绝必须在入口 —— service 一步都不许被碰').not.toHaveBeenCalled();
    expect(rooms.setFillDeadline).not.toHaveBeenCalled();
  });

  it('好友房开关关 + xlch 关闸 ⇒ 12006 优先（好友房仍是第一道）', async () => {
    cache.friendRoomEnabled.mockReturnValue(false);
    cache.mahjongVariantEnabled.mockReturnValue(false);

    const err = await controller
      .create({ mode: RoomMode.PRACTICE, gameType: 'mahjong', variant: 'xlch' })
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(HttpException);
    expect((err as HttpException).getResponse()).toMatchObject({
      code: ErrCode.FRIEND_ROOM_FAILED,
      message: '好友房暂未开放',
    });
    expect(rooms.create).not.toHaveBeenCalled();
  });

  it('xzdd / 缺省 variant 不受 xlch 关闸影响（旧客户端路径零变化）', async () => {
    rooms.create.mockResolvedValue(room({ code: 'MJXZ01', gameType: 'mahjong', variant: 'xzdd' }));

    await controller.create({ mode: RoomMode.PRACTICE, gameType: 'mahjong', variant: 'xzdd' });
    expect(rooms.create).toHaveBeenCalledWith(
      { mode: 'practice', gameType: 'mahjong', variant: 'xzdd' },
      expect.any(Object),
    );

    rooms.create.mockClear();
    await controller.create({ mode: RoomMode.RANDOM });
    expect(rooms.create).toHaveBeenCalledWith({ mode: 'random' }, expect.any(Object));
  });

  it('非麻将带 variant ⇒ 透传给 service（由其 12012 拒绝），HTTP 映射 400', async () => {
    rooms.create.mockRejectedValue(
      new DomainError(ErrCode.GAME_UNAVAILABLE, '非麻将玩法不支持变体'),
    );

    const err = await controller
      .create({ mode: RoomMode.RANDOM, variant: 'xzdd' })
      .catch((e: unknown) => e);

    // variant 必须进白名单（否则 service 根本看不到它 ⇒ 非法请求会静默建房成功）
    expect(rooms.create).toHaveBeenCalledWith(
      { mode: 'random', variant: 'xzdd' },
      expect.any(Object),
    );
    expect(err).toBeInstanceOf(HttpException);
    expect((err as HttpException).getStatus()).toBe(400);
    expect((err as HttpException).getResponse()).toMatchObject({ code: ErrCode.GAME_UNAVAILABLE });
  });
});

describe('POST /api/rooms/:code/join 的 variant（T18）', () => {
  let cache: ConfigCacheStub;
  let rooms: {
    findAll: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    join: ReturnType<typeof vi.fn>;
    setFillDeadline: ReturnType<typeof vi.fn>;
  };
  let controller: RoomsController;

  beforeEach(() => {
    vi.clearAllMocks();
    cache = makeConfigCache();
    rooms = { findAll: vi.fn(), create: vi.fn(), join: vi.fn(), setFillDeadline: vi.fn() };
    controller = new RoomsController(rooms as unknown as RoomsService, asConfigCache(cache));
  });

  it('variant 透传给 service；xlch 房错变体 ⇒ service 12012 映射 HTTP 400（不吞变体）', async () => {
    rooms.join.mockRejectedValueOnce(
      new DomainError(ErrCode.GAME_UNAVAILABLE, '房间玩法变体与客户端不符'),
    );

    const err = await controller
      .join('MJXL01', 'u1', { gameType: 'mahjong', variant: 'xzdd' })
      .catch((e: unknown) => e);

    expect(rooms.join).toHaveBeenCalledWith('MJXL01', 'u1', 'mahjong', 'xzdd');
    expect(err).toBeInstanceOf(HttpException);
    expect((err as HttpException).getStatus()).toBe(400);
    expect((err as HttpException).getResponse()).toMatchObject({ code: ErrCode.GAME_UNAVAILABLE });

    rooms.join.mockResolvedValueOnce(
      room({ code: 'MJXL01', gameType: 'mahjong', variant: 'xlch', players: [] }),
    );
    const ok = await controller.join('MJXL01', 'u2', { gameType: 'mahjong', variant: 'xlch' });
    expect(rooms.join).toHaveBeenLastCalledWith('MJXL01', 'u2', 'mahjong', 'xlch');
    expect(ok.data).toMatchObject({ gameType: 'mahjong', variant: 'xlch' });
  });

  it('旧客户端（无 body / 无 variant）⇒ 三参调用形状不变（xzdd 路径零变化）', async () => {
    rooms.join.mockResolvedValue(room({ code: 'OLD001' }));

    await controller.join('OLD001', 'u1');

    expect(rooms.join).toHaveBeenCalledWith('OLD001', 'u1', 'doudizhu');
  });
});
