import 'reflect-metadata';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_SHANXI_RULES_INPUT,
  DEFAULT_SX_RULES,
  ErrCode,
  parseMahjongRules,
  type SxRulesInput,
} from '@fight-the-landlord/protocol';
import { RoomsService, toRoomInfo } from '../src/rooms/rooms.service';
import { parseMatchQueueKey, matchQueueKey } from '../src/match/match.service';
import { createFakeRedis, asRedis, type FakeRedis } from './helpers/fake-redis';
import { asConfigCache, makeConfigCache } from './helpers/config-cache.stub';

describe('rooms-service 山西麻将 sx：建房规则快照/覆盖/meta/队列', () => {
  let redis: FakeRedis;
  let cache: ReturnType<typeof makeConfigCache>;
  let service: RoomsService;

  beforeEach(() => {
    redis = createFakeRedis();
    cache = makeConfigCache();
    service = new RoomsService(asRedis(redis), asConfigCache(cache));
  });

  it('无覆盖：用全局默认（含 claimWindowMs）冻结 4 键快照；meta 读写一致；RoomInfo 仅 sx 输出 sxRules', async () => {
    cache.mahjongRules.mockImplementation((variant?: string) =>
      variant === 'sx'
        ? parseMahjongRules({ preset: 'shanxi', claimWindowMs: 9000, sx: { tingMode: 'required' } })
        : parseMahjongRules({ preset: 'chengdu' }),
    );
    const created = await service.create({
      mode: 'practice',
      roomCode: 'SX0001',
      gameType: 'mahjong',
      variant: 'sx',
    });
    const expected: SxRulesInput = {
      preset: 'shanxi',
      rulesVersion: 1,
      claimWindowMs: 9000,
      sx: { ...DEFAULT_SX_RULES, tingMode: 'required' },
    };
    expect(created.sxRules).toEqual(expected);
    const hash = redis.hashes.get('room:SX0001')!;
    expect(JSON.parse(hash.sxRules!)).toEqual(expected);
    expect(hash.variant).toBe('sx');
    const read = await service.findOne('SX0001');
    expect(read?.sxRules).toEqual(expected);
    const info = toRoomInfo(read!);
    expect(info.variant).toBe('sx');
    expect(info.sxRules).toEqual(expected);
    expect(Object.keys(hash).sort()).toContain('sxRules');
  });

  it('带覆盖：白名单开关+数值嵌套合并；fanTable/顶层键/非法值/互斥冲突拒绝', async () => {
    const created = await service.create({
      mode: 'practice',
      roomCode: 'SX0002',
      gameType: 'mahjong',
      variant: 'sx',
      sxRules: {
        tingMode: 'required',
        baopaiMode: 'notReadyPaysAll',
        gangScores: { melded: 5 },
        multipliers: { haiDi: 3 },
        dealerMultiplier: 4,
      },
    });
    expect(created.sxRules?.sx).toMatchObject({
      tingMode: 'required',
      baopaiMode: 'notReadyPaysAll',
      gangScores: { melded: 5, added: 1, concealed: 2 },
      multipliers: { selfDraw: 2, winAfterKong: 2, robbingKong: 2, haiDi: 3 },
      dealerMultiplier: 4,
    });
    expect(created.sxRules?.sx.fanTable).toEqual(DEFAULT_SX_RULES.fanTable);
    expect(created.sxRules?.claimWindowMs).toBe(5000);

    for (const bad of [
      { fanTable: { pingHu: 2 } },
      { preset: 'shanxi' },
      { claimWindowMs: 8000 },
      { rulesVersion: 2 },
      { nope: 1 },
      { drawWallStacks: 99 },
      { tingMode: 'none', baopaiMode: 'notReadyPaysAll' },
      null as unknown as Record<string, unknown>,
    ]) {
      const code = `BAD${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
      await expect(
        service.create({
          mode: 'practice',
          roomCode: code,
          gameType: 'mahjong',
          variant: 'sx',
          sxRules: bad,
        }),
        JSON.stringify(bad),
      ).rejects.toMatchObject({ code: ErrCode.BAD_PARAM });
      expect(redis.hashes.has(`room:${code}`)).toBe(false);
    }
  });

  it('sxRules 仅允许 sx + practice；非 sx/非 practice/非麻将拒绝', async () => {
    for (const dto of [
      { mode: 'random', gameType: 'mahjong', variant: 'sx', sxRules: {} },
      { mode: 'practice', gameType: 'mahjong', variant: 'xzdd', sxRules: {} },
      { mode: 'practice', gameType: 'doudizhu', sxRules: {} },
    ] as const) {
      await expect(
        service.create({ ...dto, roomCode: 'BAD001' }),
      ).rejects.toMatchObject({ code: ErrCode.BAD_PARAM });
      expect(redis.hashes.has('room:BAD001')).toBe(false);
    }
  });

  it('meta 读侧：旧房缺键/非 sx 空串省略字段；非 sx 非空/坏 JSON/错 preset 判坏房 null', async () => {
    // 非 sx 房写空串 → 读回不含 sxRules 键
    await service.create({ mode: 'practice', roomCode: 'DDZ001' });
    expect(redis.hashes.get('room:DDZ001')!.sxRules).toBe('');
    const readDdz = await service.findOne('DDZ001');
    expect(readDdz).not.toHaveProperty('sxRules');
    expect(toRoomInfo(readDdz!)).not.toHaveProperty('sxRules');

    // 非 sx 房出现非空 sxRules → 坏房
    const nonSx = await service.create({
      mode: 'practice',
      roomCode: 'DDZ002',
      gameType: 'mahjong',
      variant: 'xzdd',
    });
    expect(toRoomInfo(nonSx)).not.toHaveProperty('sxRules');
    redis.hashes.get('room:DDZ002')!.sxRules = JSON.stringify(DEFAULT_SHANXI_RULES_INPUT);
    expect(await service.findOne('DDZ002')).toBeNull();

    // sx 房坏 JSON / 错 preset → 坏房
    await service.create({ mode: 'practice', roomCode: 'SX0003', gameType: 'mahjong', variant: 'sx' });
    redis.hashes.get('room:SX0003')!.sxRules = '{bad';
    expect(await service.findOne('SX0003')).toBeNull();

    await service.create({ mode: 'practice', roomCode: 'SX0004', gameType: 'mahjong', variant: 'sx' });
    redis.hashes.get('room:SX0004')!.sxRules = JSON.stringify({ preset: 'chengdu' });
    expect(await service.findOne('SX0004')).toBeNull();

    await service.create({ mode: 'practice', roomCode: 'SX0004B', gameType: 'mahjong', variant: 'sx' });
    redis.hashes.get('room:SX0004B')!.sxRules = JSON.stringify({ preset: 'shanxi', sx: null });
    expect(await service.findOne('SX0004B')).toBeNull();

    // 旧 sx 房缺 sxRules 键（模拟旧 Hash）→ 读回省略 sxRules（不判坏房）
    await service.create({ mode: 'practice', roomCode: 'SX0005', gameType: 'mahjong', variant: 'sx' });
    delete redis.hashes.get('room:SX0005')!.sxRules;
    const old = await service.findOne('SX0005');
    expect(old).not.toBeNull();
    expect(old).not.toHaveProperty('sxRules');
  });

  it('匹配队列 6 段键支持 sx：生成/解析', () => {
    const key = matchQueueKey('random', 'mahjong', 4, 15, 'global', 'sx');
    expect(key).toBe('match:queue:random:mahjong:sx:4:15:global');
    expect(parseMatchQueueKey(key)).toMatchObject({
      gameType: 'mahjong',
      variant: 'sx',
      playerCount: 4,
      baseScore: 15,
      legacy: false,
    });
  });

  it('config-cache stub：sx 规则缺省/默认', async () => {
    const rulesOf = cache.mahjongRules as unknown as (v?: string) => { preset?: string };
    const sbrOf = cache.mahjongSbrGoldEnabled as unknown as (v?: string) => boolean;
    expect(rulesOf('sx').preset).toBe('shanxi');
    expect(sbrOf('sx')).toBe(false);
    const created = await service.create({
      mode: 'practice', roomCode: 'SX0006', gameType: 'mahjong', variant: 'sx',
    });
    expect(created.sxRules).toEqual(DEFAULT_SHANXI_RULES_INPUT);
  });
});
