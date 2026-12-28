import 'reflect-metadata';
import { beforeEach, describe, expect, it } from 'vitest';
import { ValidationPipe } from '@nestjs/common';
import {
  DEFAULT_CHENGDU_HZ_RULES,
  DEFAULT_CHENGDU_RULES,
  DEFAULT_DDZ_RULES,
  DEFAULT_PDK_RULES,
  DEFAULT_TUIDAOHU_RULES,
  ErrCode,
} from '@fight-the-landlord/protocol';
import { RoomsService, toRoomInfo } from '../src/rooms/rooms.service';
import { CreateRoomDto } from '../src/rooms/rooms.dto';
import { createFakeRedis, asRedis, type FakeRedis } from './helpers/fake-redis';
import { asConfigCache, makeConfigCache, type ConfigCacheStub } from './helpers/config-cache.stub';

describe('好友房自定义规则（pdkRules / mahjongRules / ddzRules）', () => {
  let redis: FakeRedis;
  let cache: ConfigCacheStub;
  let service: RoomsService;

  beforeEach(() => {
    redis = createFakeRedis();
    cache = makeConfigCache();
    service = new RoomsService(asRedis(redis), asConfigCache(cache));
  });

  it('跑得快：覆盖合并全局默认并冻结快照；RoomInfo 条件输出', async () => {
    cache.paodekuaiEnabled.mockReturnValue(true);
    cache.pdkRules.mockReturnValue({
      ...DEFAULT_PDK_RULES,
      bareAirplaneEnabled: true,
      multiplierCap: 64,
    });
    const created = await service.create({
      mode: 'practice',
      roomCode: 'PDKCR1',
      gameType: 'paodekuai',
      pdkRules: { bareTrioEnabled: false, multiplierCap: 32 },
    });
    expect(created.pdkRules).toEqual({
      ...DEFAULT_PDK_RULES,
      bareAirplaneEnabled: true,
      bareTrioEnabled: false,
      multiplierCap: 32,
    });
    const hash = redis.hashes.get('room:PDKCR1')!;
    expect(JSON.parse(hash.pdkRules!)).toEqual(created.pdkRules);
    expect(hash.mahjongRules).toBe('');
    expect(hash.ddzRules).toBe('');
    expect(toRoomInfo({ ...created, players: [] })).toMatchObject({
      pdkRules: created.pdkRules,
    });
    expect(toRoomInfo({ ...created, players: [] })).not.toHaveProperty('ddzRules');
    expect(cache.pdkRules).toHaveBeenCalledTimes(1);
  });

  it('斗地主：ddzRules 合并默认并冻结快照；无覆盖不读配置也不落快照', async () => {
    const created = await service.create({
      mode: 'practice',
      roomCode: 'DDZCR1',
      gameType: 'doudizhu',
      ddzRules: { bombMultiplierEnabled: false, multiplierCap: 16 },
    });
    expect(created.ddzRules).toEqual({
      ...DEFAULT_DDZ_RULES,
      bombMultiplierEnabled: false,
      multiplierCap: 16,
    });
    expect(JSON.parse(redis.hashes.get('room:DDZCR1')!.ddzRules!)).toEqual(created.ddzRules);
    expect(toRoomInfo({ ...created, players: [] }).ddzRules).toEqual(created.ddzRules);

    const plain = await service.create({
      mode: 'practice',
      roomCode: 'DDZCR2',
      gameType: 'doudizhu',
    });
    expect(plain).not.toHaveProperty('ddzRules');
    expect(redis.hashes.get('room:DDZCR2')!.ddzRules).toBe('');
    expect(toRoomInfo({ ...plain, players: [] })).not.toHaveProperty('ddzRules');
  });

  it('成都麻将：换三张进规则快照、不落 profileId、RoomInfo 派生 profileId', async () => {
    cache.mahjongRules.mockReturnValue({ ...DEFAULT_CHENGDU_RULES, fanCap: 6 });
    const created = await service.create({
      mode: 'practice',
      roomCode: 'MJCR01',
      gameType: 'mahjong',
      variant: 'xzdd',
      mahjongRules: { exchangeThreeEnabled: false, fanCap: 4 },
    });
    expect(created.profileId).toBeUndefined();
    expect(created.mahjongRules).toMatchObject({
      preset: 'chengdu',
      exchangeThreeEnabled: false,
      fanCap: 4,
    });
    expect(created.variant).toBe('xzdd');
    const hash = redis.hashes.get('room:MJCR01')!;
    expect(hash.variant).toBe('xzdd');
    expect(hash.profileId).toBeUndefined();
    expect(JSON.parse(hash.mahjongRules!).exchangeThreeEnabled).toBe(false);
    const info = toRoomInfo({ ...created, players: [] });
    expect(info.profileId).toBe('xzdd_exchange_off');
    expect(info.mahjongRules).toEqual(created.mahjongRules);
    expect(cache.mahjongRules).toHaveBeenCalledWith('xzdd');

    // 换三张开 ⇒ 派生 _exchange_on；tdh 快照房不派生 profileId
    const on = await service.create({
      mode: 'practice',
      roomCode: 'MJCR02',
      gameType: 'mahjong',
      variant: 'xlch',
      mahjongRules: { exchangeThreeEnabled: true },
    });
    expect(toRoomInfo({ ...on, players: [] }).profileId).toBe('xlch_exchange_on');

    // 空覆盖对象（客户端未改表单但仍要冻结快照）⇒ 按全局规则冻结并派生 profileId
    cache.mahjongRules.mockReturnValue(DEFAULT_CHENGDU_RULES);
    const emptyOv = await service.create({
      mode: 'practice',
      roomCode: 'MJCR03',
      gameType: 'mahjong',
      variant: 'xzdd',
      mahjongRules: {},
    });
    expect(emptyOv.mahjongRules).toEqual(DEFAULT_CHENGDU_RULES);
    expect(toRoomInfo({ ...emptyOv, players: [] }).profileId).toBe('xzdd_exchange_on');
  });

  it('推倒胡：tdh 4 键合并保留 fanTable 与未覆盖子键；base 缺 tdh 用默认', async () => {
    cache.mahjongRules.mockReturnValue({
      ...DEFAULT_TUIDAOHU_RULES,
      rulesVersion: 7,
      claimWindowMs: 8000,
    });
    const created = await service.create({
      mode: 'practice',
      roomCode: 'TDHCR1',
      gameType: 'mahjong',
      variant: 'tdh',
      mahjongRules: { tdh: { allowChi: true, gangScores: { melded: 8 } } },
    });
    expect(created.mahjongRules?.preset).toBe('tuidaohu');
    expect(created.mahjongRules?.rulesVersion).toBe(7);
    expect(created.mahjongRules?.claimWindowMs).toBe(8000);
    expect(created.mahjongRules?.tdh).toMatchObject({
      allowChi: true,
      gangScores: meldedGang(8),
    });
    expect(created.mahjongRules?.tdh?.fanTable).toEqual(DEFAULT_TUIDAOHU_RULES.tdh?.fanTable);
    expect(toRoomInfo({ ...created, players: [] }).profileId).toBeUndefined();

    // base 缺 tdh（旧/手写配置）仍应能合并默认基底
    cache.mahjongRules.mockReturnValue({ ...DEFAULT_TUIDAOHU_RULES, tdh: undefined });
    const created2 = await service.create({
      mode: 'practice',
      roomCode: 'TDHCR2',
      gameType: 'mahjong',
      variant: 'tdh',
      mahjongRules: { tdh: { allowDiscardWin: true } },
    });
    expect(created2.mahjongRules?.tdh?.allowDiscardWin).toBe(true);
    expect(created2.mahjongRules?.tdh?.allowChi).toBe(false);
  });

  it('红中：hz 子集覆盖合并并校验依赖', async () => {
    cache.mahjongVariantEnabled.mockReturnValue(true);
    cache.mahjongRules.mockReturnValue(DEFAULT_CHENGDU_HZ_RULES);
    const created = await service.create({
      mode: 'practice',
      roomCode: 'HZCR01',
      gameType: 'mahjong',
      variant: 'xzdd_hz',
      mahjongRules: {
        exchangeThreeEnabled: false,
        hz: { hongzhong: { meldable: true, discardMeldable: true } },
      },
    });
    expect(created.mahjongRules?.preset).toBe('chengdu_hz');
    expect(created.mahjongRules?.hz?.hongzhong).toMatchObject({
      meldable: true,
      discardMeldable: true,
    });
    expect(toRoomInfo({ ...created, players: [] }).profileId).toBe('xzdd_hz_exchange_off');

    const bad = await service
      .create({
        mode: 'practice',
        roomCode: 'HZCR02',
        gameType: 'mahjong',
        variant: 'xzdd_hz',
        mahjongRules: { hz: { hongzhong: { discardMeldable: true } } },
      })
      .catch((e: unknown) => e);
    expect(bad).toMatchObject({ code: ErrCode.BAD_PARAM });
    expect(redis.hashes.has('room:HZCR02')).toBe(false);
  });

  it('校验：仅 practice + 对应玩法/变体；形状/未知键/越界/冲突 ⇒ 10001 且不写房', async () => {
    cache.paodekuaiEnabled.mockReturnValue(true);
    cache.mahjongVariantEnabled.mockReturnValue(true);
    cache.mahjongExchangeThreeSelectable.mockReturnValue(true);
    const cases: Array<{ label: string; input: Parameters<RoomsService['create']>[0] }> = [
      { label: 'pdk random', input: { mode: 'random', gameType: 'paodekuai', pdkRules: {} } },
      { label: 'pdk wrong game', input: { mode: 'practice', gameType: 'doudizhu', pdkRules: {} } },
      { label: 'ddz random', input: { mode: 'random', gameType: 'doudizhu', ddzRules: {} } },
      { label: 'ddz wrong game', input: { mode: 'practice', gameType: 'paodekuai', ddzRules: {} } },
      { label: 'mahjong random', input: { mode: 'random', gameType: 'mahjong', variant: 'xzdd', mahjongRules: {} } },
      { label: 'mahjong on sx', input: { mode: 'practice', gameType: 'mahjong', variant: 'sx', mahjongRules: {} } },
      { label: 'mahjong wrong game', input: { mode: 'practice', gameType: 'doudizhu', mahjongRules: {} } },
      {
        label: 'profileId + mahjongRules',
        input: {
          mode: 'practice',
          gameType: 'mahjong',
          variant: 'xzdd',
          profileId: 'xzdd_exchange_on',
          mahjongRules: {},
        },
      },
      { label: 'pdk null', input: { mode: 'practice', gameType: 'paodekuai', pdkRules: null } },
      { label: 'ddz array', input: { mode: 'practice', gameType: 'doudizhu', ddzRules: [] } },
      { label: 'mahjong string', input: { mode: 'practice', gameType: 'mahjong', variant: 'xzdd', mahjongRules: 'x' } },
      { label: 'pdk unknown', input: { mode: 'practice', gameType: 'paodekuai', pdkRules: { nope: 1 } } },
      { label: 'ddz range', input: { mode: 'practice', gameType: 'doudizhu', ddzRules: { multiplierCap: 0 } } },
      { label: 'mahjong fanTable', input: { mode: 'practice', gameType: 'mahjong', variant: 'xzdd', mahjongRules: { fanTable: { pingHu: 2 } } } },
      { label: 'tdh fanTable', input: { mode: 'practice', gameType: 'mahjong', variant: 'tdh', mahjongRules: { tdh: { fanTable: {} } } } },
    ];
    let i = 0;
    for (const c of cases) {
      i += 1;
      const code = `BADCR${String(i).padStart(2, '0')}`;
      const err = await service.create({ ...c.input, roomCode: code }).catch((e: unknown) => e);
      expect(err, c.label).toMatchObject({ code: ErrCode.BAD_PARAM });
      expect(redis.hashes.has(`room:${code}`), c.label).toBe(false);
    }
  });

  it('配置不可用 / tdh preset 不匹配 ⇒ 10007 且不写房；无覆盖不读配置', async () => {
    cache.paodekuaiEnabled.mockReturnValue(true);
    cache.mahjongVariantEnabled.mockReturnValue(true);
    cache.pdkRules.mockImplementation(() => {
      throw new Error('bad config');
    });
    await expect(
      service.create({
        mode: 'practice',
        roomCode: 'CFG001',
        gameType: 'paodekuai',
        pdkRules: { bareTrioEnabled: false },
      }),
    ).rejects.toMatchObject({ code: ErrCode.UPSTREAM_UNAVAILABLE });
    expect(redis.hashes.has('room:CFG001')).toBe(false);

    // 无覆盖时不读配置（即使配置读取会抛错）
    const plain = await service.create({
      mode: 'practice',
      roomCode: 'CFG002',
      gameType: 'paodekuai',
    });
    expect(plain).not.toHaveProperty('pdkRules');
    expect(redis.hashes.get('room:CFG002')!.pdkRules).toBe('');

    // tdh：配置行返回 chengdu 预设（缺行默认/写错）⇒ 10007，不归成用户 10001
    cache.mahjongRules.mockReturnValue(DEFAULT_CHENGDU_RULES);
    await expect(
      service.create({
        mode: 'practice',
        roomCode: 'CFG003',
        gameType: 'mahjong',
        variant: 'tdh',
        mahjongRules: { tdh: { allowChi: true } },
      }),
    ).rejects.toMatchObject({ code: ErrCode.UPSTREAM_UNAVAILABLE });
    expect(redis.hashes.has('room:CFG003')).toBe(false);
  });

  it('readMeta：新字段坏数据/错玩法/错 preset 判坏房；旧 Hash 缺字段仍可读', async () => {
    cache.paodekuaiEnabled.mockReturnValue(true);
    cache.mahjongVariantEnabled.mockReturnValue(true);
    await service.create({
      mode: 'practice',
      roomCode: 'META01',
      gameType: 'paodekuai',
      pdkRules: { bareTrioEnabled: false },
    });
    expect(await service.findOne('META01')).not.toBeNull();
    // 旧 Hash 缺三个新字段 ⇒ 仍可读
    delete redis.hashes.get('room:META01')!.pdkRules;
    delete redis.hashes.get('room:META01')!.mahjongRules;
    delete redis.hashes.get('room:META01')!.ddzRules;
    const old = await service.findOne('META01');
    expect(old).not.toBeNull();
    expect(old).not.toHaveProperty('pdkRules');

    // ddz 房出现 pdkRules ⇒ 坏房
    await service.create({ mode: 'practice', roomCode: 'META02', gameType: 'doudizhu' });
    redis.hashes.get('room:META02')!.pdkRules = JSON.stringify(DEFAULT_PDK_RULES);
    expect(await service.findOne('META02')).toBeNull();

    // 坏 JSON
    await service.create({
      mode: 'practice',
      roomCode: 'META03',
      gameType: 'paodekuai',
      pdkRules: { bareTrioEnabled: false },
    });
    redis.hashes.get('room:META03')!.pdkRules = '{bad';
    expect(await service.findOne('META03')).toBeNull();

    // 麻将快照 preset 与变体不符
    await service.create({
      mode: 'practice',
      roomCode: 'META04',
      gameType: 'mahjong',
      variant: 'tdh',
      mahjongRules: { tdh: { allowChi: true } },
    });
    redis.hashes.get('room:META04')!.mahjongRules = JSON.stringify(DEFAULT_CHENGDU_RULES);
    expect(await service.findOne('META04')).toBeNull();

    // sx 房出现 mahjongRules ⇒ 坏房
    await service.create({
      mode: 'practice',
      roomCode: 'META05',
      gameType: 'mahjong',
      variant: 'sx',
      sxRules: {},
    });
    redis.hashes.get('room:META05')!.mahjongRules = JSON.stringify(DEFAULT_CHENGDU_RULES);
    expect(await service.findOne('META05')).toBeNull();

    // mahjongRules + profileId 同时出现 ⇒ 坏房
    await service.create({
      mode: 'practice',
      roomCode: 'META06',
      gameType: 'mahjong',
      variant: 'xzdd',
      mahjongRules: { exchangeThreeEnabled: false },
    });
    redis.hashes.get('room:META06')!.profileId = 'xzdd_exchange_on';
    expect(await service.findOne('META06')).toBeNull();
  });

  it('join：带 mahjongRules 快照的房只校验 baseVariant，忽略大厅 profileId / selectable 门控', async () => {
    cache.mahjongRules.mockReturnValue(DEFAULT_CHENGDU_RULES);
    await service.create({
      mode: 'practice',
      roomCode: 'JOIN01',
      gameType: 'mahjong',
      variant: 'xzdd',
      mahjongRules: { exchangeThreeEnabled: false },
    });
    expect(redis.hashes.get('room:JOIN01')!.profileId).toBeUndefined();
    cache.mahjongExchangeThreeSelectable.mockReturnValue(false);

    // 同 baseVariant 的 option profile（与快照相反/相同）都放行
    await expect(
      service.join('JOIN01', 'u1', 'mahjong', undefined, undefined, 'xzdd_exchange_on'),
    ).resolves.toMatchObject({ code: 'JOIN01' });
    await expect(
      service.join('JOIN01', 'u2', 'mahjong', 'xzdd', undefined, 'xzdd_exchange_off'),
    ).resolves.toMatchObject({ code: 'JOIN01' });
    // 缺省 profileId 放行
    await expect(service.join('JOIN01', 'u3', 'mahjong')).resolves.toMatchObject({
      code: 'JOIN01',
    });

    // 跨 baseVariant 的合法 profileId / 错 variant ⇒ 12012
    await expect(
      service.join('JOIN01', 'u4', 'mahjong', undefined, undefined, 'xlch_exchange_on'),
    ).rejects.toMatchObject({ code: ErrCode.GAME_UNAVAILABLE });
    await expect(service.join('JOIN01', 'u5', 'mahjong', 'xlch')).rejects.toMatchObject({
      code: ErrCode.GAME_UNAVAILABLE,
    });

    // 无快照房保持既有 profile 相等校验（option 与 base 不相等 ⇒ 12012）
    await service.create({
      mode: 'practice',
      roomCode: 'JOIN02',
      gameType: 'mahjong',
      variant: 'xzdd',
    });
    await expect(
      service.join('JOIN02', 'u1', 'mahjong', undefined, undefined, 'xzdd_exchange_on'),
    ).rejects.toMatchObject({ code: ErrCode.GAME_UNAVAILABLE });
  });

  it('错误优先级：既有 12012 闸先于规则校验；profileId+mahjongRules 互斥先于 selectable 闸', async () => {
    cache.paodekuaiEnabled.mockReturnValue(false);
    await expect(
      service.create({
        mode: 'practice',
        roomCode: 'ORD001',
        gameType: 'paodekuai',
        pdkRules: { nope: 1 },
      }),
    ).rejects.toMatchObject({ code: ErrCode.GAME_UNAVAILABLE });
    expect(redis.hashes.has('room:ORD001')).toBe(false);

    cache.doudizhuTwoPlayerEnabled.mockReturnValue(false);
    await expect(
      service.create({
        mode: 'practice',
        roomCode: 'ORD002',
        gameType: 'doudizhu',
        playerCount: 2,
        ddzRules: { nope: 1 },
      }),
    ).rejects.toMatchObject({ code: ErrCode.GAME_UNAVAILABLE });

    cache.mahjongExchangeThreeSelectable.mockReturnValue(false);
    await expect(
      service.create({
        mode: 'practice',
        roomCode: 'ORD003',
        gameType: 'mahjong',
        variant: 'xzdd',
        profileId: 'xzdd_exchange_on',
        mahjongRules: {},
      }),
    ).rejects.toMatchObject({ code: ErrCode.BAD_PARAM });
    expect(redis.hashes.has('room:ORD003')).toBe(false);
  });

  it('ValidationPipe：新规则字段用 @Allow 不在 pipe 层抛 400；未声明字段仍被剥离', async () => {
    const pipe = new ValidationPipe({ whitelist: true, transform: true });
    for (const bad of ['x', [], null]) {
      const out = await pipe.transform(
        { mode: 'practice', pdkRules: bad, timeoutMs: 1 },
        { type: 'body', metatype: CreateRoomDto },
      );
      expect(out.pdkRules).toEqual(bad);
      expect(out).not.toHaveProperty('timeoutMs');
    }
  });
});

function meldedGang(melded: number) {
  return expect.objectContaining({ melded });
}
