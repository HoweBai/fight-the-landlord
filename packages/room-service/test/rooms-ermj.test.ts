import 'reflect-metadata';
import { describe, it, expect, beforeEach } from 'vitest';
import {
  ErrCode,
  parseMahjongRules,
  type MahjongRulesConfig,
} from '@fight-the-landlord/protocol';
import { RoomsService, toRoomInfo } from '../src/rooms/rooms.service';
import { createFakeRedis, asRedis, type FakeRedis } from './helpers/fake-redis';
import { asConfigCache, makeConfigCache, type ConfigCacheStub } from './helpers/config-cache.stub';

describe('二人麻将（ermj）房间：快照/校验/旧客户端闸', () => {
  let redis: FakeRedis;
  let cache: ConfigCacheStub;
  let service: RoomsService;

  const ermjBase = (): MahjongRulesConfig =>
    parseMahjongRules({ preset: 'ermj', claimWindowMs: 8000, ermj: { minFanToHu: 2 } });

  beforeEach(() => {
    redis = createFakeRedis();
    cache = makeConfigCache();
    cache.mahjongVariantEnabled.mockReturnValue(true);
    cache.supportsRoomPlayerCount.mockImplementation(
      (gameType: string, playerCount: number, variant?: string) =>
        gameType !== 'mahjong' ? true : playerCount === (variant === 'ermj' ? 2 : 4),
    );
    cache.mahjongRules.mockImplementation((variant?: string) =>
      variant === 'ermj' ? ermjBase() : parseMahjongRules({ preset: 'chengdu' }),
    );
    service = new RoomsService(asRedis(redis), asConfigCache(cache));
  });

  it('create ermj：默认人数 2、冻结快照（覆盖合并）、meta/RoomInfo 仅 ermj 输出 ermjRules', async () => {
    const created = await service.create({
      mode: 'practice',
      gameType: 'mahjong',
      variant: 'ermj',
      baseScore: 15,
      ermjRules: { minFanToHu: 6, allowChi: false, gangScores: { concealed: 4 } },
    });
    expect(created.maxPlayers).toBe(2);
    expect(created.variant).toBe('ermj');
    expect(created.ermjRules).toBeDefined();
    expect(created.ermjRules!.claimWindowMs).toBe(8000);
    expect(created.ermjRules!.ermj).toMatchObject({
      minFanToHu: 6,
      allowChi: false,
      gangScores: { melded: 1, added: 1, concealed: 4 },
    });
    const hash = redis.hashes.get(`room:${created.code}`)!;
    expect(hash.ermjRules).toBe(JSON.stringify(created.ermjRules));
    expect(hash.mahjongRules).toBe('');
    const info = toRoomInfo(created);
    expect(info.ermjRules).toEqual(created.ermjRules);
    expect(info.mahjongRules).toBeUndefined();
    // 读回一致
    const loaded = await service.findOne(created.code);
    expect(loaded?.ermjRules).toEqual(created.ermjRules);
    // 原对象未被覆盖影响
    expect(ermjBase().ermj!.minFanToHu).toBe(2);
  });

  it('create ermj：不带人数默认 2；人数错配 / 非 practice 覆盖 / 通用 mahjongRules 拒绝', async () => {
    const created = await service.create({ mode: 'random', gameType: 'mahjong', variant: 'ermj', baseScore: 15 });
    expect(created.maxPlayers).toBe(2);
    // 匹配房也冻结全局默认快照
    expect(created.ermjRules!.ermj.minFanToHu).toBe(2);
    expect(created.ermjRules!.claimWindowMs).toBe(8000);
    // 人数错配
    await expect(
      service.create({ mode: 'random', gameType: 'mahjong', variant: 'ermj', playerCount: 4 }),
    ).rejects.toMatchObject({ code: ErrCode.GAME_UNAVAILABLE });
    await expect(
      service.create({ mode: 'random', gameType: 'mahjong', variant: 'ermj', ermjRules: { minFanToHu: 1 } }),
    ).rejects.toMatchObject({ code: ErrCode.BAD_PARAM });
    await expect(
      service.create({ mode: 'practice', gameType: 'mahjong', variant: 'ermj', ermjRules: [] }),
    ).rejects.toMatchObject({ code: ErrCode.BAD_PARAM });
    await expect(
      service.create({ mode: 'practice', gameType: 'doudizhu', ermjRules: {} }),
    ).rejects.toMatchObject({ code: ErrCode.BAD_PARAM });
    await expect(
      service.create({ mode: 'practice', gameType: 'mahjong', variant: 'ermj', mahjongRules: {} }),
    ).rejects.toMatchObject({ code: ErrCode.BAD_PARAM });
  });

  it('join：旧客户端缺 playerCount 被拦（占座前 12012）；带 playerCount=2 成功', async () => {
    const created = await service.create({ mode: 'practice', gameType: 'mahjong', variant: 'ermj', baseScore: 15 });
    await expect(
      service.join(created.code, 'u-old', 'mahjong', 'ermj', undefined),
    ).rejects.toMatchObject({ code: ErrCode.GAME_UNAVAILABLE });
    // 未占座
    expect(await service.findOne(created.code)).toMatchObject({ players: [] });
    const joined = await service.join(created.code, 'u-new', 'mahjong', 'ermj', 2);
    expect(joined.players).toHaveLength(1);
  });

  it('旧房（无 ermjRules 字段）可正常读回（可选字段兼容）', async () => {
    const created = await service.create({ mode: 'practice', gameType: 'mahjong', variant: 'ermj', baseScore: 15 });
    delete redis.hashes.get(`room:${created.code}`)!.ermjRules;
    const loaded = await service.findOne(created.code);
    expect(loaded).not.toBeNull();
    expect(loaded!.variant).toBe('ermj');
    expect(loaded!.ermjRules).toBeUndefined();
  });
});
