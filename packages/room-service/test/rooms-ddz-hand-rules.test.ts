import 'reflect-metadata';
import { beforeEach, describe, expect, it } from 'vitest';
import { ValidationPipe } from '@nestjs/common';
import {
  DEFAULT_DDZ_HAND_RULES,
  DEFAULT_DDZ_RULES,
  ErrCode,
} from '@fight-the-landlord/protocol';
import { RoomsService, toRoomInfo } from '../src/rooms/rooms.service';
import { CreateRoomDto } from '../src/rooms/rooms.dto';
import { createFakeRedis, asRedis, type FakeRedis } from './helpers/fake-redis';
import { asConfigCache, makeConfigCache, type ConfigCacheStub } from './helpers/config-cache.stub';

describe('好友房斗地主牌型规则（ddzHandRules）', () => {
  let redis: FakeRedis;
  let cache: ConfigCacheStub;
  let service: RoomsService;

  beforeEach(() => {
    redis = createFakeRedis();
    cache = makeConfigCache();
    service = new RoomsService(asRedis(redis), asConfigCache(cache));
  });

  it('建房：稀疏覆盖合并默认并冻结快照；RoomInfo 条件输出；不读配置不落 ddzRules', async () => {
    const created = await service.create({
      mode: 'practice',
      roomCode: 'DDZH1',
      gameType: 'doudizhu',
      ddzHandRules: { trioWithSingleEnabled: false, straightMinLength: 4 },
    });
    expect(created.ddzHandRules).toEqual({
      ...DEFAULT_DDZ_HAND_RULES,
      trioWithSingleEnabled: false,
      straightMinLength: 4,
    });
    expect(JSON.parse(redis.hashes.get('room:DDZH1')!.ddzHandRules!)).toEqual(
      created.ddzHandRules,
    );
    expect(redis.hashes.get('room:DDZH1')!.ddzRules).toBe('');
    const info = toRoomInfo({ ...created, players: [] });
    expect(info.ddzHandRules).toEqual(created.ddzHandRules);
    expect(info).not.toHaveProperty('ddzRules');
    expect(cache.pdkRules).not.toHaveBeenCalled();
  });

  it('空覆盖 {} 冻结默认快照；未提供不落快照', async () => {
    const empty = await service.create({
      mode: 'practice',
      roomCode: 'DDZH2',
      gameType: 'doudizhu',
      ddzHandRules: {},
    });
    expect(empty.ddzHandRules).toEqual(DEFAULT_DDZ_HAND_RULES);
    expect(JSON.parse(redis.hashes.get('room:DDZH2')!.ddzHandRules!)).toEqual(
      DEFAULT_DDZ_HAND_RULES,
    );

    const plain = await service.create({
      mode: 'practice',
      roomCode: 'DDZH3',
      gameType: 'doudizhu',
    });
    expect(plain).not.toHaveProperty('ddzHandRules');
    expect(redis.hashes.get('room:DDZH3')!.ddzHandRules).toBe('');
    expect(toRoomInfo({ ...plain, players: [] })).not.toHaveProperty('ddzHandRules');
  });

  it('2 人斗地主也可带牌型规则快照', async () => {
    cache.supportsRoomPlayerCount.mockImplementation(
      (gameType: string, playerCount: number) =>
        gameType === 'doudizhu' && (playerCount === 2 || playerCount === 3),
    );
    const created = await service.create({
      mode: 'practice',
      roomCode: 'DDZH4',
      gameType: 'doudizhu',
      playerCount: 2,
      ddzHandRules: { pairStraightMinLength: 2 },
    });
    expect(created.ddzHandRules).toEqual({
      ...DEFAULT_DDZ_HAND_RULES,
      pairStraightMinLength: 2,
    });
  });

  it('校验：仅 practice + doudizhu；形状/未知键/越界/错类型 ⇒ 10001 且不写房', async () => {
    cache.paodekuaiEnabled.mockReturnValue(true);
    const cases: Array<{ label: string; input: Parameters<RoomsService['create']>[0] }> = [
      {
        label: 'random',
        input: { mode: 'random', gameType: 'doudizhu', ddzHandRules: {} },
      },
      {
        label: 'wrong game',
        input: { mode: 'practice', gameType: 'paodekuai', ddzHandRules: {} },
      },
      {
        label: 'null',
        input: { mode: 'practice', gameType: 'doudizhu', ddzHandRules: null },
      },
      {
        label: 'array',
        input: { mode: 'practice', gameType: 'doudizhu', ddzHandRules: [] },
      },
      {
        label: 'string',
        input: { mode: 'practice', gameType: 'doudizhu', ddzHandRules: 'x' },
      },
      {
        label: 'unknown key',
        input: { mode: 'practice', gameType: 'doudizhu', ddzHandRules: { nope: 1 } },
      },
      {
        label: 'straight range low',
        input: {
          mode: 'practice',
          gameType: 'doudizhu',
          ddzHandRules: { straightMinLength: 2 },
        },
      },
      {
        label: 'straight range high',
        input: {
          mode: 'practice',
          gameType: 'doudizhu',
          ddzHandRules: { straightMinLength: 13 },
        },
      },
      {
        label: 'pair straight range',
        input: {
          mode: 'practice',
          gameType: 'doudizhu',
          ddzHandRules: { pairStraightMinLength: 1 },
        },
      },
      {
        label: 'wrong type',
        input: {
          mode: 'practice',
          gameType: 'doudizhu',
          ddzHandRules: { fourWithTwoEnabled: 'yes' },
        },
      },
    ];
    let i = 0;
    for (const c of cases) {
      i += 1;
      const code = `BADDH${String(i).padStart(2, '0')}`;
      const err = await service.create({ ...c.input, roomCode: code }).catch((e: unknown) => e);
      expect(err, c.label).toMatchObject({ code: ErrCode.BAD_PARAM });
      expect(redis.hashes.has(`room:${code}`), c.label).toBe(false);
    }
  });

  it('ValidationPipe：ddzHandRules 用 @Allow 保留给服务层，未声明字段仍被剥离', async () => {
    const pipe = new ValidationPipe({ whitelist: true, transform: true });
    for (const bad of ['x', [], null]) {
      const out = await pipe.transform(
        { mode: 'practice', ddzHandRules: bad, timeoutMs: 1 },
        { type: 'body', metatype: CreateRoomDto },
      );
      expect(out.ddzHandRules).toEqual(bad);
      expect(out).not.toHaveProperty('timeoutMs');
    }
  });

  it('readMeta：旧 Hash 缺字段可读；错玩法/坏 JSON/坏规则判坏房', async () => {
    await service.create({
      mode: 'practice',
      roomCode: 'DDZHM1',
      gameType: 'doudizhu',
      ddzHandRules: { straightMinLength: 4 },
    });
    delete redis.hashes.get('room:DDZHM1')!.ddzHandRules;
    const old = await service.findOne('DDZHM1');
    expect(old).not.toBeNull();
    expect(old).not.toHaveProperty('ddzHandRules');

    await service.create({ mode: 'practice', roomCode: 'DDZHM2', gameType: 'doudizhu' });
    redis.hashes.get('room:DDZHM2')!.ddzHandRules = JSON.stringify(DEFAULT_DDZ_HAND_RULES);
    redis.hashes.get('room:DDZHM2')!.gameType = 'paodekuai';
    expect(await service.findOne('DDZHM2')).toBeNull();

    await service.create({ mode: 'practice', roomCode: 'DDZHM3', gameType: 'doudizhu' });
    redis.hashes.get('room:DDZHM3')!.ddzHandRules = '{bad';
    expect(await service.findOne('DDZHM3')).toBeNull();

    await service.create({ mode: 'practice', roomCode: 'DDZHM4', gameType: 'doudizhu' });
    redis.hashes.get('room:DDZHM4')!.ddzHandRules = JSON.stringify({
      ...DEFAULT_DDZ_HAND_RULES,
      straightMinLength: 2,
    });
    expect(await service.findOne('DDZHM4')).toBeNull();
  });

  it('toRoomInfo / writeMeta 条件按归一 gameType（缺省=doudizhu）判断', async () => {
    const created = await service.create({
      mode: 'practice',
      roomCode: 'DDZHM5',
      gameType: 'doudizhu',
      ddzHandRules: { straightMinLength: 4 },
    });
    const wrong = toRoomInfo({
      ...created,
      players: [],
      gameType: 'paodekuai',
    });
    expect(wrong).not.toHaveProperty('ddzHandRules');
    const noGameType = toRoomInfo({
      ...created,
      players: [],
      gameType: undefined,
    });
    expect(noGameType.ddzHandRules).toEqual(created.ddzHandRules);

    const created2 = await service.create({
      mode: 'practice',
      roomCode: 'DDZHM6',
      gameType: 'doudizhu',
      ddzHandRules: { straightMinLength: 4 },
    });
    // 缺省 gameType 的 Room 写回仍保留快照（不写成空串）
    await (
      service as unknown as { writeMeta: (room: unknown) => Promise<void> }
    ).writeMeta({ ...created2, players: [], gameType: undefined });
    expect(JSON.parse(redis.hashes.get('room:DDZHM6')!.ddzHandRules!)).toEqual(
      created2.ddzHandRules,
    );
    // 非斗地主房不写该字段
    const created3 = await service.create({
      mode: 'practice',
      roomCode: 'DDZHM7',
      gameType: 'doudizhu',
      ddzHandRules: { straightMinLength: 4 },
    });
    await (
      service as unknown as { writeMeta: (room: unknown) => Promise<void> }
    ).writeMeta({ ...created3, players: [], gameType: 'paodekuai' });
    expect(redis.hashes.get('room:DDZHM7')!.ddzHandRules).toBe('');
    expect(DEFAULT_DDZ_RULES).toBeDefined();
  });
});
