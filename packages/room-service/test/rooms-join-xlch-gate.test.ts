/**
 * 血流成河 T18 复审（spec §4.5.4 / D6）+ 麻将两变体 B3（2026-12-05）：
 * **REST 入座**的变体闸与总闸执法点。
 *
 * 与 WS `handleJoin` 同款口径，判据落在 `RoomsService.join()`：
 *  - 变体相等校验之后（错变体仍按 T13 契约 12012，文案不同）；
 *  - `claimSeat` 之前（零占座）；
 *  - `status !== 'waiting'` 已在前一道 ⇒ `playing` 房关闸仍先 `12008`（关闸不打断在途局）；
 *  - practice 好友房 `12006` 仍在本方法最前（REST 保持 12006 第一道）；
 *  - 变体闸 xzdd/xlch **同一套**；join 补齐缺失的麻将总闸检查（新入座 12012）。
 */
import 'reflect-metadata';
import { describe, it, expect, beforeEach } from 'vitest';
import { ErrCode } from '@fight-the-landlord/protocol';
import { RoomsService } from '../src/rooms/rooms.service';
import { createFakeRedis, asRedis, type FakeRedis } from './helpers/fake-redis';
import { asConfigCache, makeConfigCache, type ConfigCacheStub } from './helpers/config-cache.stub';
import { seat } from './helpers/room-fixture';

describe('RoomsService.join 的 xlch 关闸（T18 复审 / D6）', () => {
  let redis: FakeRedis;
  let cache: ConfigCacheStub;
  let service: RoomsService;

  beforeEach(() => {
    redis = createFakeRedis();
    cache = makeConfigCache();
    service = new RoomsService(asRedis(redis), asConfigCache(cache));
  });

  it('waiting xlch + 关闸（种子 false）+ 正确变体 ⇒ 12012，且零占座', async () => {
    await service.create({
      mode: 'random',
      roomCode: 'XLCH01',
      gameType: 'mahjong',
      variant: 'xlch',
    });

    const err = await service.join('XLCH01', 'u1', 'mahjong', 'xlch').catch((e: unknown) => e);

    expect(err).toMatchObject({ code: ErrCode.GAME_UNAVAILABLE, message: '血流成河暂未开放' });
    expect(await redis.hgetall('room:XLCH01:seats')).toEqual({});
  });

  it('变体相等校验仍先于关闸：xlch 房 + 关闸 + 错变体 ⇒ 文案是「变体不符」', async () => {
    await service.create({
      mode: 'random',
      roomCode: 'XLCH02',
      gameType: 'mahjong',
      variant: 'xlch',
    });

    const err = await service.join('XLCH02', 'u1', 'mahjong', 'xzdd').catch((e: unknown) => e);

    expect(err).toMatchObject({
      code: ErrCode.GAME_UNAVAILABLE,
      message: '房间玩法与当前选择不一致，请重新选择玩法',
    });
    expect(await redis.hgetall('room:XLCH02:seats')).toEqual({});
  });

  it('xzdd 房关闸不受影响（缺省客户端/显式 xzdd 都放行）', async () => {
    await service.create({ mode: 'random', roomCode: 'XZDD01', gameType: 'mahjong' });
    cache.mahjongVariantEnabled.mockImplementation((v: string) => v === 'xzdd'); // xzdd 开 / xlch 关

    const oldClient = await service.join('XZDD01', 'u1', 'mahjong');
    expect(oldClient.players).toEqual([seat('u1', 0)]);

    const explicit = await service.join('XZDD01', 'u2', 'mahjong', 'xzdd');
    expect(explicit.players).toEqual([seat('u1', 0), seat('u2', 1)]);
  });

  it('开闸 ⇒ xlch 房可入座', async () => {
    await service.create({
      mode: 'random',
      roomCode: 'XLCH03',
      gameType: 'mahjong',
      variant: 'xlch',
    });
    cache.mahjongVariantEnabled.mockReturnValue(true);

    const joined = await service.join('XLCH03', 'u1', 'mahjong', 'xlch');

    expect(joined.players).toEqual([seat('u1', 0)]);
  });

  it('practice xlch + 好友房关 + 关闸 ⇒ 12006 优先（好友房仍是第一道）', async () => {
    await service.create({
      mode: 'practice',
      roomCode: 'XLCH04',
      gameType: 'mahjong',
      variant: 'xlch',
    });
    cache.friendRoomEnabled.mockReturnValue(false);
    cache.mahjongVariantEnabled.mockReturnValue(false);

    const err = await service.join('XLCH04', 'u1', 'mahjong', 'xlch').catch((e: unknown) => e);

    expect(err).toMatchObject({ code: ErrCode.FRIEND_ROOM_FAILED, message: '好友房暂未开放' });
    expect(await redis.hgetall('room:XLCH04:seats')).toEqual({});
  });

  it('playing xlch + 关闸 ⇒ 12008 不变（已开局先于关闸；关闸不打断在途局）', async () => {
    await service.create({
      mode: 'random',
      roomCode: 'XLCH05',
      gameType: 'mahjong',
      variant: 'xlch',
    });
    await service.updateStatus('XLCH05', 'playing');
    cache.mahjongVariantEnabled.mockReturnValue(false);

    const err = await service.join('XLCH05', 'u1', 'mahjong', 'xlch').catch((e: unknown) => e);

    expect(err).toMatchObject({ code: ErrCode.ROOM_ALREADY_STARTED });
    expect(await redis.hgetall('room:XLCH05:seats')).toEqual({});
  });

  /**
   * 麻将两变体（2026-12-05，B3 / spec §6.2 执法点 4）：xzdd 与 xlch **同一套**变体闸
   * —— 关 xzdd 时新入座同样 12012；在途局（playing）先 12008，不打断。
   */
  it('xzdd + 关闸 + waiting 房 ⇒ 12012（血战到底暂未开放），零占座', async () => {
    await service.create({ mode: 'random', roomCode: 'XZDDOF', gameType: 'mahjong' });
    cache.mahjongVariantEnabled.mockReturnValue(false);

    const err = await service.join('XZDDOF', 'u1', 'mahjong', 'xzdd').catch((e: unknown) => e);

    expect(err).toMatchObject({ code: ErrCode.GAME_UNAVAILABLE, message: '血战到底暂未开放' });
    expect(await redis.hgetall('room:XZDDOF:seats')).toEqual({});
  });

  it('xzdd + 关闸 + playing 房 ⇒ 12008（先于变体闸；关闸不打断在途局）', async () => {
    await service.create({ mode: 'random', roomCode: 'XZDDP2', gameType: 'mahjong' });
    await service.updateStatus('XZDDP2', 'playing');
    cache.mahjongVariantEnabled.mockReturnValue(false);

    const err = await service.join('XZDDP2', 'u1', 'mahjong', 'xzdd').catch((e: unknown) => e);

    expect(err).toMatchObject({ code: ErrCode.ROOM_ALREADY_STARTED });
  });

  /**
   * B3：join 此前缺**总闸**检查 —— 总闸关时已有 waiting 麻将房仍可 REST 入座。
   * 本片补齐：新入座 12012（与 create()/match 同口径）；只拦 waiting 房。
   */
  it('麻将总闸关 + 已有 waiting 房 join ⇒ 12012（该玩法暂未开放），零占座', async () => {
    await service.create({ mode: 'random', roomCode: 'MJTOFF', gameType: 'mahjong' });
    cache.gameEnabled.mockImplementation((gameType: string) => gameType !== 'mahjong');

    const err = await service.join('MJTOFF', 'u1', 'mahjong').catch((e: unknown) => e);

    expect(err).toMatchObject({ code: ErrCode.GAME_UNAVAILABLE, message: '该玩法暂未开放' });
    expect(await redis.hgetall('room:MJTOFF:seats')).toEqual({});
  });

  it('麻将总闸关 + playing 房 ⇒ 12008 不变（在途局不打断；总闸只拦新入座）', async () => {
    await service.create({ mode: 'random', roomCode: 'MJTPLY', gameType: 'mahjong' });
    await service.updateStatus('MJTPLY', 'playing');
    cache.gameEnabled.mockImplementation((gameType: string) => gameType !== 'mahjong');

    const err = await service.join('MJTPLY', 'u1', 'mahjong').catch((e: unknown) => e);

    expect(err).toMatchObject({ code: ErrCode.ROOM_ALREADY_STARTED });
  });
});
