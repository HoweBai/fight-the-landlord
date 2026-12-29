/**
 * Task 2.2 / spec §4.6.2：`RoomMeta` / `RoomInfo` 的玩法字段。
 *
 * 三条硬约束：
 *  ① `RoomMeta.gameType` 进 `META_FIELDS`，但**旧 Hash 缺它不得当坏房**（读作 doudizhu + WARN）；
 *  ② `writeMeta` 写 `gameType ?? 'doudizhu'` —— 绝不落盘字符串 `"undefined"`；
 *  ③ `RoomInfo.playerCount` 仍是**当前占用**（不是容量），容量看 `maxPlayers`。
 *
 * T13（血流成河 S1 / spec §4.5.1 / D5 起）：`variant` 同族纪律 ——
 *  - 房间 Hash **恒 9 字段**（非麻将/未指定写空串，绝不写 `"undefined"`）；
 *  - 读：空串/缺失 ⇒ `undefined`（使用方归一 xzdd）；非空非法 ⇒ 坏房 `null` + error；
 *  - `RoomInfo.variant` **仅麻将房**输出；ddz/pdk 保持旧键集。
 */
import 'reflect-metadata';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Logger } from '@nestjs/common';
import { createCapturingSink, createRedactingLogger, type LogRecord } from '@fight-the-landlord/shared';
import { ErrCode } from '@fight-the-landlord/protocol';
import { RoomsService, toRoomInfo } from '../src/rooms/rooms.service';
import { startAttemptsKey } from '../src/rooms/rooms.seats';
import { createFakeRedis, asRedis, type FakeRedis } from './helpers/fake-redis';
import { asConfigCache, makeConfigCache, type ConfigCacheStub } from './helpers/config-cache.stub';
import { seat } from './helpers/room-fixture';

describe('RoomMeta / RoomInfo 多玩法字段（Task 2.2）', () => {
  let redis: FakeRedis;
  let cache: ConfigCacheStub;
  let service: RoomsService;

  beforeEach(() => {
    redis = createFakeRedis();
    cache = makeConfigCache();
    service = new RoomsService(asRedis(redis), asConfigCache(cache));
  });

  afterEach(() => {
    Logger.overrideLogger(new Logger());
  });

  it('create 默认写 gameType=doudizhu；Hash 恰十四个字段（含空串 variant/sxRules/四规则快照），且没有字符串 "undefined"', async () => {
    const created = await service.create({ mode: 'random', roomCode: 'META01' });

    expect(created.gameType).toBe('doudizhu');
    expect(created.maxPlayers).toBe(3);
    const hash = redis.hashes.get('room:META01')!;
    expect(Object.keys(hash).sort()).toEqual(
      [
        'baseScore',
        'code',
        'createdAt',
        'gameType',
        'maxPlayers',
        'mode',
        'status',
        'timeoutAt',
        'variant',
        'sxRules',
        'ermjRules',
        'pdkRules',
        'mahjongRules',
        'ddzRules',
        'ddzHandRules',
      ].sort(),
    );
    expect(hash.sxRules).toBe('');
    expect(hash.pdkRules).toBe('');
    expect(hash.mahjongRules).toBe('');
    expect(hash.ddzRules).toBe('');
    expect(hash.ddzHandRules).toBe('');
    expect(hash.gameType).toBe('doudizhu');
    expect(hash.gameType).not.toBe('undefined');
    // 血流成河 S1（D5）：非麻将写**空串** —— 绝不写字符串 "undefined"
    expect(hash.variant).toBe('');
    expect(hash.variant).not.toBe('undefined');
    for (const value of Object.values(hash)) expect(typeof value).toBe('string');
  });

  it('create 跑得快 3 人 / 4 人 ⇒ gameType 与 maxPlayers 跟随；档位读 pdk 表', async () => {
    cache.paodekuaiEnabled.mockReturnValue(true);
    cache.paodekuaiNonThreePlayerEnabled.mockReturnValue(true);
    cache.baseScoreLevels.mockResolvedValue([{ name: '跑得快休闲', baseScore: 30 }]);

    const three = await service.create({ mode: 'random', roomCode: 'PDK003', gameType: 'paodekuai' });
    expect(three).toMatchObject({ gameType: 'paodekuai', maxPlayers: 3, baseScore: 30 });
    expect(cache.baseScoreLevels).toHaveBeenCalledWith('paodekuai');

    const four = await service.create({
      mode: 'random',
      roomCode: 'PDK004',
      gameType: 'paodekuai',
      playerCount: 4,
    });
    expect(four).toMatchObject({ gameType: 'paodekuai', maxPlayers: 4 });
    expect(redis.hashes.get('room:PDK004')!.maxPlayers).toBe('4');
  });

  it('旧 Hash 缺 gameType/variant ⇒ gameType 读作 doudizhu、variant 读作 undefined；写回补齐后再读一致', async () => {
    await service.create({ mode: 'random', roomCode: 'OLD001' });
    // 模拟部署窗口里的旧服务写下的 Hash（既没有 gameType 字段，也没有 variant 字段）
    delete redis.hashes.get('room:OLD001')!.gameType;
    delete redis.hashes.get('room:OLD001')!.variant;

    const old = await service.findOne('OLD001');
    expect(old).not.toBeNull();
    expect(old!.gameType).toBe('doudizhu');
    expect(old!.variant).toBeUndefined();

    // 任意一次写回（updateStatus 走 writeMeta）必须补齐 —— 不得把 undefined 写成字符串
    await service.updateStatus('OLD001', 'finished');
    expect(redis.hashes.get('room:OLD001')!.gameType).toBe('doudizhu');
    expect(redis.hashes.get('room:OLD001')!.variant).toBe('');

    const again = await service.findOne('OLD001');
    expect(again!.gameType).toBe('doudizhu');
    expect(again!.variant).toBeUndefined();
  });

  it('非法 gameType（含历史写回的字符串 "undefined"）⇒ doudizhu + WARN（不消失）', async () => {
    const { sink, records } = createCapturingSink();
    Logger.overrideLogger(createRedactingLogger(sink, { service: 'room-service' }));

    await service.create({ mode: 'random', roomCode: 'BAD001' });
    redis.hashes.get('room:BAD001')!.gameType = 'undefined';

    const room = await service.findOne('BAD001');
    expect(room).not.toBeNull();
    expect(room!.gameType).toBe('doudizhu');
    expect(records.some((r: LogRecord) => r.msg.includes('gameType'))).toBe(true);
  });

  it('玩法关闭 / 人数未开放 ⇒ 12012（且一个键都不写）', async () => {
    const disabled = await service
      .create({ mode: 'random', roomCode: 'PDKX01', gameType: 'paodekuai' })
      .catch((e: unknown) => e);
    expect(disabled).toMatchObject({ code: ErrCode.GAME_UNAVAILABLE });
    expect(redis.hashes.has('room:PDKX01')).toBe(false);

    cache.paodekuaiEnabled.mockReturnValue(true); // 玩法开，但 2/4 人闸仍关
    const four = await service
      .create({ mode: 'random', roomCode: 'PDKX02', gameType: 'paodekuai', playerCount: 4 })
      .catch((e: unknown) => e);
    expect(four).toMatchObject({ code: ErrCode.GAME_UNAVAILABLE });
    expect(redis.hashes.has('room:PDKX02')).toBe(false);

    const ddzFour = await service
      .create({ mode: 'random', roomCode: 'DDZX01', playerCount: 4 })
      .catch((e: unknown) => e);
    expect(ddzFour).toMatchObject({ code: ErrCode.GAME_UNAVAILABLE });
    expect(redis.hashes.has('room:DDZX01')).toBe(false);

    cache.doudizhuEnabled.mockReturnValue(false);
    const ddzOff = await service
      .create({ mode: 'random', roomCode: 'DDZX02' })
      .catch((e: unknown) => e);
    expect(ddzOff).toMatchObject({ code: ErrCode.GAME_UNAVAILABLE });
    expect(redis.hashes.has('room:DDZX02')).toBe(false);
    cache.doudizhuEnabled.mockReturnValue(true);
  });

  it('deleteRoom 删除集包含 room:{code}:start_attempts（开局重试预算键）', async () => {
    await service.create({ mode: 'random', roomCode: 'DEL001' });
    redis.strings.set(startAttemptsKey('DEL001'), '3');

    await service.deleteRoom('DEL001');

    expect(redis.strings.has(startAttemptsKey('DEL001'))).toBe(false);
  });

  it('deleteRoom 删除集包含 room:{code}:avatars（头像缓存派生键）', async () => {
    await service.create({ mode: 'random', roomCode: 'DELAV1' });
    await redis.hset('room:DELAV1:avatars', { u1: 'preset_03' });

    await service.deleteRoom('DELAV1');

    expect(await redis.hgetall('room:DELAV1:avatars')).toEqual({});
  });

  it('toRoomInfo：gameType 出站、playerCount = 当前占用（容量在 maxPlayers）', async () => {
    cache.paodekuaiEnabled.mockReturnValue(true);
    await service.create({ mode: 'random', roomCode: 'INFO01', gameType: 'paodekuai' });
    await service.join('INFO01', 'u1', 'paodekuai');

    const info = toRoomInfo((await service.findOne('INFO01'))!);
    expect(info).toEqual({
      code: 'INFO01',
      mode: 'random',
      status: 'waiting',
      playerCount: 1,
      maxPlayers: 3,
      baseScore: 15,
      gameType: 'paodekuai',
    });
  });
});

/** 房间 Hash 的恰集（血流成河 S1 起 **9 字段**）。 */
const ROOM_META_KEYS = [
  'baseScore',
  'code',
  'createdAt',
  'gameType',
  'maxPlayers',
  'mode',
  'status',
  'timeoutAt',
  'variant',
  'sxRules',
  'ermjRules',
  'pdkRules',
  'mahjongRules',
  'ddzRules',
  'ddzHandRules',
].sort();

describe('血流成河 S1（T13）：房间 variant meta 与入座校验', () => {
  let redis: FakeRedis;
  let cache: ConfigCacheStub;
  let service: RoomsService;

  beforeEach(() => {
    redis = createFakeRedis();
    cache = makeConfigCache();
    service = new RoomsService(asRedis(redis), asConfigCache(cache));
  });

  afterEach(() => {
    Logger.overrideLogger(new Logger());
  });

  it('麻将房 variant 落盘；未指定/非麻将 ⇒ 空串（Hash 恒十字段）', async () => {
    const xlch = await service.create({
      mode: 'random',
      roomCode: 'MJXL01',
      gameType: 'mahjong',
      variant: 'xlch',
    });
    expect(xlch.variant).toBe('xlch');
    expect(redis.hashes.get('room:MJXL01')!.variant).toBe('xlch');

    const xzdd = await service.create({
      mode: 'random',
      roomCode: 'MJXZ01',
      gameType: 'mahjong',
      variant: 'xzdd',
    });
    expect(xzdd.variant).toBe('xzdd');
    expect(redis.hashes.get('room:MJXZ01')!.variant).toBe('xzdd');

    // 未指定 ⇒ 空串（默认路径/旧客户端行为零变化）
    const plain = await service.create({ mode: 'random', roomCode: 'MJDF01', gameType: 'mahjong' });
    expect(plain.variant).toBeUndefined();
    expect(redis.hashes.get('room:MJDF01')!.variant).toBe('');

    for (const code of ['MJXL01', 'MJXZ01', 'MJDF01']) {
      expect(Object.keys(redis.hashes.get(`room:${code}`)!).sort()).toEqual(ROOM_META_KEYS);
    }
  });

  it('非麻将带 variant ⇒ 12012，且一个键都不写', async () => {
    const ddz = await service
      .create({ mode: 'random', roomCode: 'DDZV01', variant: 'xzdd' })
      .catch((e: unknown) => e);
    expect(ddz).toMatchObject({ code: ErrCode.GAME_UNAVAILABLE });
    expect(redis.hashes.has('room:DDZV01')).toBe(false);

    cache.paodekuaiEnabled.mockReturnValue(true);
    const pdk = await service
      .create({ mode: 'random', roomCode: 'PDKV01', gameType: 'paodekuai', variant: 'xlch' })
      .catch((e: unknown) => e);
    expect(pdk).toMatchObject({ code: ErrCode.GAME_UNAVAILABLE });
    expect(redis.hashes.has('room:PDKV01')).toBe(false);
  });

  it('readMeta：xlch 原样读回；旧 Hash 缺 variant / 空串 ⇒ undefined（房间不消失）', async () => {
    await service.create({
      mode: 'random',
      roomCode: 'MJRD01',
      gameType: 'mahjong',
      variant: 'xlch',
    });
    expect((await service.findOne('MJRD01'))!.variant).toBe('xlch');

    // 部署窗口：上一版本写下的麻将房 Hash 没有 variant 字段
    delete redis.hashes.get('room:MJRD01')!.variant;
    const legacy = await service.findOne('MJRD01');
    expect(legacy).not.toBeNull();
    expect(legacy!.variant).toBeUndefined();

    redis.hashes.get('room:MJRD01')!.variant = '';
    const blank = await service.findOne('MJRD01');
    expect(blank).not.toBeNull();
    expect(blank!.variant).toBeUndefined();

    // 任意一次写回必须补空串（不是字符串 "undefined"）
    await service.updateStatus('MJRD01', 'finished');
    expect(redis.hashes.get('room:MJRD01')!.variant).toBe('');
  });

  it('readMeta：非空非法 variant ⇒ 坏房（null + error），不猜', async () => {
    const { sink, records } = createCapturingSink();
    Logger.overrideLogger(createRedactingLogger(sink, { service: 'room-service' }));

    await service.create({
      mode: 'random',
      roomCode: 'MJBAD1',
      gameType: 'mahjong',
      variant: 'xlch',
    });
    for (const bad of ['bogus', 'undefined', 'XLCH']) {
      redis.hashes.get('room:MJBAD1')!.variant = bad;
      expect(await service.findOne('MJBAD1'), JSON.stringify(bad)).toBeNull();
    }
    expect(records.filter((r) => r.msg.includes('invalid variant')).length).toBe(3);
  });

  it('join：房间与客户端变体归一后不一致 ⇒ 12012，且**占座之前**拒绝', async () => {
    await service.create({
      mode: 'random',
      roomCode: 'MJXL01',
      gameType: 'mahjong',
      variant: 'xlch',
    });

    // 旧客户端缺省 xzdd 进 xlch 房 ⇒ 12012，不占座（D18）
    const oldClient = await service
      .join('MJXL01', 'old-user', 'mahjong')
      .catch((e: unknown) => e);
    expect(oldClient).toMatchObject({
      code: ErrCode.GAME_UNAVAILABLE,
      message: '房间玩法与当前选择不一致，请重新选择玩法', // 相等校验先于 T18 的 xlch 入座闸
    });
    expect(await redis.hgetall('room:MJXL01:seats')).toEqual({});

    // 显式错变体 ⇒ 同样 12012，不占座
    const wrong = await service
      .join('MJXL01', 'wrong-user', 'mahjong', 'xzdd')
      .catch((e: unknown) => e);
    expect(wrong).toMatchObject({ code: ErrCode.GAME_UNAVAILABLE });
    expect(await redis.hgetall('room:MJXL01:seats')).toEqual({});

    // 相等 ⇒ 入座（T18 复审：xlch 房须**开闸**才能入座，见 rooms-join-xlch-gate.test.ts）
    cache.mahjongVariantEnabled.mockReturnValue(true);
    const joined = await service.join('MJXL01', 'xlch-user', 'mahjong', 'xlch');
    expect(joined.players).toEqual([seat('xlch-user', 0)]);
  });

  it('join：xzdd/旧麻将房与缺省客户端两边都归一 xzdd ⇒ 放行；xlch ⇒ 12012', async () => {
    // 旧 Hash（无 variant 字段）+ 新客户端显式 xzdd / 旧客户端缺省 —— 三种组合都放行
    await service.create({ mode: 'random', roomCode: 'MJLG01', gameType: 'mahjong' });
    delete redis.hashes.get('room:MJLG01')!.variant;

    await expect(service.join('MJLG01', 'u1', 'mahjong')).resolves.toMatchObject({
      code: 'MJLG01',
    });
    await expect(service.join('MJLG01', 'u2', 'mahjong', 'xzdd')).resolves.toMatchObject({
      code: 'MJLG01',
    });

    const wrong = await service
      .join('MJLG01', 'u3', 'mahjong', 'xlch')
      .catch((e: unknown) => e);
    expect(wrong).toMatchObject({ code: ErrCode.GAME_UNAVAILABLE });
    expect((await redis.hgetall('room:MJLG01:seats'))['2']).toBeUndefined(); // 占座之前拒绝
  });

  it('toRoomInfo：仅麻将房出 variant（旧麻将房归一 xzdd）；ddz/pdk 保持旧键集', async () => {
    await service.create({
      mode: 'random',
      roomCode: 'MJXL01',
      gameType: 'mahjong',
      variant: 'xlch',
    });
    const xlchInfo = toRoomInfo((await service.findOne('MJXL01'))!);
    expect(Object.keys(xlchInfo).sort()).toEqual(
      [
        'baseScore',
        'code',
        'gameType',
        'maxPlayers',
        'mode',
        'playerCount',
        'status',
        'variant',
      ].sort(),
    );
    expect(xlchInfo).toMatchObject({ gameType: 'mahjong', variant: 'xlch' });

    // 旧麻将房（Hash 缺 variant）⇒ 出站归一 xzdd
    await service.create({ mode: 'random', roomCode: 'MJLG01', gameType: 'mahjong' });
    delete redis.hashes.get('room:MJLG01')!.variant;
    expect(toRoomInfo((await service.findOne('MJLG01'))!).variant).toBe('xzdd');

    // 非麻将：旧键集（**没有** variant 这个键，不是 undefined 值）
    await service.create({ mode: 'random', roomCode: 'DDZK01' });
    const ddzInfo = toRoomInfo((await service.findOne('DDZK01'))!);
    expect(Object.keys(ddzInfo).sort()).toEqual(
      ['baseScore', 'code', 'gameType', 'maxPlayers', 'mode', 'playerCount', 'status'].sort(),
    );
    expect('variant' in ddzInfo).toBe(false);

    cache.paodekuaiEnabled.mockReturnValue(true);
    await service.create({ mode: 'random', roomCode: 'PDKI01', gameType: 'paodekuai' });
    const pdkInfo = toRoomInfo((await service.findOne('PDKI01'))!);
    expect('variant' in pdkInfo).toBe(false);
  });
});
