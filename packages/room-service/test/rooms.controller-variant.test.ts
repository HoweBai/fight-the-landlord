/**
 * 血流成河 T18 / spec §4.5.4 / D6 / D18 + 麻将两变体 B3（2026-12-05）：
 * REST 好友房/列表/建房的 **variant 传输面与变体闸**。
 *
 * 本任务只碰 REST 边界（服务层变体校验是 T13、WS 入座是 T16、开局闸是 T17）：
 *  - DTO 声明 `variant?`（`@IsIn(['xzdd','xlch'])`）—— `ValidationPipe({whitelist:true})`
 *    会把未声明属性**静默剥掉**，所以「声明了」本身需要判据；
 *  - `create()`：好友房开关**仍第一道**（按 `dto.variant ?? 'xzdd'` 读，12006）；随后
 *    变体开关（xzdd/xlch 同一套）关 ⇒ 12012（入口短路，service 零调用）；
 *    白名单 input 必须带 variant（非麻将 variant 由 service 拒 12012）；
 *  - `join()`：variant 透传给 `RoomsService.join`（旧客户端缺省 → 三参调用形状不变）；
 *  - `findAll()`：麻将列表按**逐房变体**过滤（非麻将保持入口短路）。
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

  /**
   * B3（2026-12-05，spec §6.3）：REST 建房好友房闸按**该次建房的变体**读 ——
   * 否则麻将两变体共用一份缺省（xzdd）判定，xlch 开/关会被 xzdd 的开关误伤。
   */
  it('建房好友房闸按 dto 变体读：xzdd 关 / xlch 开 ⇒ xzdd 12006、xlch 放行', async () => {
    cache.friendRoomEnabled.mockImplementation(
      (gameType: string, variant?: string) => gameType !== 'mahjong' || variant === 'xlch',
    );
    cache.mahjongVariantEnabled.mockReturnValue(true);
    rooms.create.mockResolvedValue(room({ code: 'MJXL02', gameType: 'mahjong', variant: 'xlch' }));

    const err = await controller
      .create({ mode: RoomMode.PRACTICE, gameType: 'mahjong', variant: 'xzdd' })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HttpException);
    expect((err as HttpException).getResponse()).toMatchObject({
      code: ErrCode.FRIEND_ROOM_FAILED,
      message: '好友房暂未开放',
    });
    expect(rooms.create).not.toHaveBeenCalled();

    await controller.create({ mode: RoomMode.PRACTICE, gameType: 'mahjong', variant: 'xlch' });
    expect(rooms.create).toHaveBeenCalledWith(
      { mode: 'practice', gameType: 'mahjong', variant: 'xlch' },
      expect.any(Object),
    );
    expect(cache.friendRoomEnabled).toHaveBeenCalledWith('mahjong', 'xzdd');
    expect(cache.friendRoomEnabled).toHaveBeenCalledWith('mahjong', 'xlch');
  });

  /**
   * B3：变体开关执法**两变体同一套**（spec §6.2 执法点 3）—— xzdd 关时旧客户端
   * （缺省 variant = xzdd）与显式 xzdd 建房都必须 12012，且入口短路。
   */
  it('xzdd 变体关 ⇒ 麻将建房 12012（血战到底暂未开放），入口短路（service 零调用）', async () => {
    cache.mahjongVariantEnabled.mockReturnValue(false);

    const err = await controller
      .create({ mode: RoomMode.PRACTICE, gameType: 'mahjong' })
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(HttpException);
    expect((err as HttpException).getStatus()).toBe(400); // design.md §11.2：12012 ⇒ 400
    expect((err as HttpException).getResponse()).toMatchObject({
      code: ErrCode.GAME_UNAVAILABLE,
      message: '血战到底暂未开放',
    });
    expect(rooms.create).not.toHaveBeenCalled();
    expect(rooms.setFillDeadline).not.toHaveBeenCalled();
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
      new DomainError(ErrCode.GAME_UNAVAILABLE, '房间玩法与当前选择不一致，请重新选择玩法'),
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
  it('二人斗地主 join body 带 playerCount=2 ⇒ 透传给 service（第 5 参）', async () => {
    rooms.join.mockResolvedValue(room({ code: 'D2R1', maxPlayers: 2 }));
    await controller.join('D2R1', 'u1', { gameType: 'doudizhu', playerCount: 2 });
    expect(rooms.join).toHaveBeenCalledWith('D2R1', 'u1', 'doudizhu', undefined, 2);
  });
});

/**
 * B3（2026-12-05，spec §6.3 / 审查低-9）：**好友房列表按房间变体逐房过滤** ——
 * 只返回「该房变体的 `friendRoomEnabled=true`」的房间；**不得入口一刀切**
 * （全局 `friendRoomEnabled('mahjong')` 会读缺省 xzdd 键，把开的那个变体连坐隐藏）。
 * 非麻将保持既有入口短路（开关关 ⇒ 空列表且不扫库）。
 */
describe('GET /api/rooms 的变体逐房过滤（B3）', () => {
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

  it('xlch 好友房：xzdd 关、xlch 开 ⇒ 只返回 xlch 房；xzdd 房（含旧房归一）不出现', async () => {
    cache.friendRoomEnabled.mockImplementation(
      (gameType: string, variant?: string) => gameType !== 'mahjong' || variant === 'xlch',
    );
    rooms.findAll.mockResolvedValue([
      room({ code: 'MJXZ01', gameType: 'mahjong', variant: 'xzdd' }),
      room({ code: 'MJXL01', gameType: 'mahjong', variant: 'xlch' }),
      // 旧麻将房（Hash 缺 variant）按 xzdd 归一 ⇒ 同样被滤掉
      room({ code: 'MJOLD1', gameType: 'mahjong', variant: undefined }),
      room({ code: 'DDZ001' }),
    ]);

    const resp = await controller.findAll('mahjong');

    expect(resp.code).toBe(ErrCode.OK);
    expect(resp.data.map((r) => r.code)).toEqual(['MJXL01']);
    // 不得入口短路：非空列表必扫库，并按**每一房**的变体读开关
    expect(rooms.findAll).toHaveBeenCalledTimes(1);
    expect(cache.friendRoomEnabled).toHaveBeenCalledWith('mahjong', 'xzdd');
    expect(cache.friendRoomEnabled).toHaveBeenCalledWith('mahjong', 'xlch');
  });

  it('反向：xlch 关、xzdd 开 ⇒ 返回 xzdd 房与旧麻将房（归一 xzdd）', async () => {
    cache.friendRoomEnabled.mockImplementation(
      (gameType: string, variant?: string) => gameType !== 'mahjong' || variant === 'xzdd',
    );
    rooms.findAll.mockResolvedValue([
      room({ code: 'MJXZ01', gameType: 'mahjong', variant: 'xzdd' }),
      room({ code: 'MJXL01', gameType: 'mahjong', variant: 'xlch' }),
      room({ code: 'MJOLD1', gameType: 'mahjong', variant: undefined }),
    ]);

    const resp = await controller.findAll('mahjong');

    expect(resp.data.map((r) => r.code)).toEqual(['MJXZ01', 'MJOLD1']);
  });

  it('非麻将保持现状：入口短路（开关关 ⇒ 空列表且不扫库）', async () => {
    cache.friendRoomEnabled.mockReturnValue(false);

    expect(await controller.findAll('paodekuai')).toEqual({ code: ErrCode.OK, data: [] });
    expect(rooms.findAll).not.toHaveBeenCalled();
  });
});


describe('红中变体开关（REST 创建）', () => {
  it('xzdd_hz/xlch_hz 默认 mahjongVariantEnabled=false ⇒ 12012 入口短路', async () => {
    const cache = makeConfigCache();
    cache.friendRoomEnabled.mockReturnValue(true);
    const rooms = { findAll: vi.fn(), create: vi.fn(), join: vi.fn(), setFillDeadline: vi.fn() };
    const controller = new RoomsController(rooms as never, asConfigCache(cache));
    for (const variant of ['xzdd_hz', 'xlch_hz'] as const) {
      const err = await controller
        .create({ mode: RoomMode.PRACTICE, gameType: 'mahjong', variant })
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getResponse()).toMatchObject({ code: ErrCode.GAME_UNAVAILABLE });
      expect(rooms.create).not.toHaveBeenCalled();
    }
  });
});
