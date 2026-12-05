/**
 * 血流成河 T15 / 麻将两变体（2026-12-05，spec §6.2）：匹配入口变体闸、门槛倍率与关闸时序。
 *
 * 契约（xzdd 与 xlch **同一套**，D5）：
 *  ① `room.match`：变体开关 `game.mahjong.<v>.enabled=false` ⇒ **12012 且不入队**；
 *     判定位置在玩法/人数/场次/门槛校验之中、`pendingQueueSwitch` 撤票**之前**
 *     （xzdd 在队 + 请求 xlch + 关闸 ⇒ 12012 且**旧票仍在**，P1-9 不丢队）；
 *     已在队**同维度**仍先 12009（D8 顺序契约不变）；
 *  ② 场次开关按变体：`free/goldRoomEnabled(gameType, variant)` ⇒ 关 ⇒ 12010；
 *  ③ 入场门槛 `needed = baseScore × entryMultiplier(gameType, variant)`
 *     —— 麻将按 `game.mahjong.<v>.entryMultiplier` 读，其它玩法逐字不变；
 *     档位表 `baseScoreLevels(gameType, variant)` 同款；
 *  ④ 非麻将带 variant ⇒ 10001（协议层，路由不得落成入队）；
 *  ⑤ `processQueue`：**总闸**（`gameEnabled`）保持入口早退（票保留、无 12007）；
 *     **变体闸**不在入口早退 —— 先跑前置筛选与 `failExpired`（30s 补位窗口语义，
 *     **不是** 60s），再跳过该变体桶；另一变体桶同轮照常撮合。xzdd 5 段键归一 xzdd。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { ErrCode } from '@fight-the-landlord/protocol';
import { C, makeDeps, makeSocket, route } from './helpers/router-deps';
import { asConfigCache } from './helpers/config-cache.stub';
import { makeMatchServiceHarness } from './helpers/match-service-harness';

const XLCH_KEY = 'match:queue:random:mahjong:xlch:4:15:global';
const XZDD_KEY = 'match:queue:random:mahjong:4:15:global';
const T0 = 1_700_000_000_000;

const legacyTicket = (over: Record<string, unknown> = {}) => ({
  playerId: 'alice',
  mode: 'random',
  baseScore: 15,
  region: 'global',
  enteredAt: Date.now(),
  latency: 0,
  attempts: 0,
  ...over,
});

/** 取 `match:events` 上发布过的消息（`failMatch` 的 12007 载体）。 */
function matchEvents(redis: {
  publish: unknown;
}): Array<{ event: string; playerIds: string[]; code?: number; message?: string }> {
  const publish = redis.publish as unknown as { mock: { calls: unknown[][] } };
  return publish.mock.calls
    .filter(([channel]) => channel === 'match:events')
    .map(([, payload]) => JSON.parse(String(payload)) as { event: string; playerIds: string[] });
}

describe('room.match × xlch 总闸（血流 T15 / §4.5.2）', () => {
  it('关闸（种子 false）⇒ xlch 匹配 12012，不入队', async () => {
    const { deps, match } = makeDeps(); // mahjongVariantEnabled('xlch') 缺省 false（= 种子）

    const ack = await route(
      deps,
      makeSocket('alice'),
      C('room.match', {
        mode: 'random',
        baseScore: 15,
        gameType: 'mahjong',
        playerCount: 4,
        variant: 'xlch',
      }),
    );

    expect(ack.code).toBe(ErrCode.GAME_UNAVAILABLE);
    expect(ack.message).toBe('血流成河暂未开放');
    expect(match.addToQueue).not.toHaveBeenCalled();
  });

  it('开闸（xlch.enabled=true）⇒ 入队，variant 维度透传', async () => {
    const { deps, match, configCache } = makeDeps();
    configCache.mahjongVariantEnabled.mockReturnValue(true);

    const ack = await route(
      deps,
      makeSocket('alice'),
      C('room.match', {
        mode: 'random',
        baseScore: 15,
        gameType: 'mahjong',
        playerCount: 4,
        variant: 'xlch',
      }),
    );

    expect(ack.code).toBe(0);
    expect(match.addToQueue).toHaveBeenCalledWith('alice', 'random', 15, undefined, {}, {
      gameType: 'mahjong',
      playerCount: 4,
      variant: 'xlch',
    });
  });

  it('xzdd（缺省变体）不受 xlch 总闸影响 —— 关闸下照常入队（零变化）', async () => {
    const { deps, match } = makeDeps(); // 关闸

    const ack = await route(
      deps,
      makeSocket('alice'),
      C('room.match', { mode: 'random', baseScore: 15, gameType: 'mahjong', playerCount: 4 }),
    );

    expect(ack.code).toBe(0);
    expect(match.addToQueue).toHaveBeenCalledWith('alice', 'random', 15, undefined, {}, {
      gameType: 'mahjong',
      playerCount: 4,
    });
  });

  it('xzdd 在队 + 请求 xlch + 关闸 ⇒ 12012 且旧票仍在（撤票校验之前，P1-9）', async () => {
    const { deps, redis, match } = makeDeps();
    match.readMeta.mockResolvedValue(
      legacyTicket({ gameType: 'mahjong', playerCount: 4, queueKey: XZDD_KEY }),
    );
    await redis.zadd(XZDD_KEY, Date.now(), 'alice');

    const ack = await route(
      deps,
      makeSocket('alice'),
      C('room.match', {
        mode: 'random',
        baseScore: 15,
        gameType: 'mahjong',
        playerCount: 4,
        variant: 'xlch',
      }),
    );

    expect(ack.code).toBe(ErrCode.GAME_UNAVAILABLE);
    expect(match.cancelQueue).not.toHaveBeenCalled();
    expect(match.addToQueue).not.toHaveBeenCalled();
    expect(
      await redis.zscore(XZDD_KEY, 'alice'),
      '关闸拒绝不得把玩家从旧队列撤走（凭空丢队）',
    ).not.toBeNull();
  });

  it('xlch 门槛 = baseScore × xlch 倍率（14003 携带所需金额）', async () => {
    const { deps, currency, configCache, match } = makeDeps();
    configCache.mahjongVariantEnabled.mockReturnValue(true);
    // 变体专属倍率经 `entryMultiplier(gameType, variant)` 的单一门控（2026-12-05 两变体平行）。
    configCache.entryMultiplier.mockImplementation((_gameType: string, variant?: string) =>
      variant === 'xlch' ? 25 : 10,
    );
    currency.get.mockResolvedValue({
      balances: [{ ownerId: 'alice', balance: 374, exists: true }],
    });

    const low = await route(
      deps,
      makeSocket('alice'),
      C('room.match', {
        mode: 'gold',
        baseScore: 15,
        gameType: 'mahjong',
        playerCount: 4,
        variant: 'xlch',
      }),
    );
    // 15 × 25 = 375 > 374 ⇒ 14003（若误用麻将普通倍率 10 则 150 会被放行）
    expect(low.code).toBe(ErrCode.E_ENTRY_THRESHOLD);
    expect(low.message).toContain('375');
    expect(match.addToQueue).not.toHaveBeenCalled();

    currency.get.mockResolvedValue({
      balances: [{ ownerId: 'alice', balance: 375, exists: true }],
    });
    const ok = await route(
      deps,
      makeSocket('alice'),
      C('room.match', {
        mode: 'gold',
        baseScore: 15,
        gameType: 'mahjong',
        playerCount: 4,
        variant: 'xlch',
      }),
    );
    expect(ok.code).toBe(0);
    expect(match.addToQueue).toHaveBeenCalledTimes(1);
  });

  it('xzdd 门槛逐字不变（baseScore × 麻将普通倍率 10）', async () => {
    const { deps, currency } = makeDeps();
    currency.get.mockResolvedValue({
      balances: [{ ownerId: 'alice', balance: 149, exists: true }],
    });

    const low = await route(
      deps,
      makeSocket('alice'),
      C('room.match', { mode: 'gold', baseScore: 15, gameType: 'mahjong', playerCount: 4 }),
    );
    expect(low.code).toBe(ErrCode.E_ENTRY_THRESHOLD);
    expect(low.message).toContain('150');

    currency.get.mockResolvedValue({
      balances: [{ ownerId: 'alice', balance: 150, exists: true }],
    });
    const ok = await route(
      deps,
      makeSocket('alice'),
      C('room.match', { mode: 'gold', baseScore: 15, gameType: 'mahjong', playerCount: 4 }),
    );
    expect(ok.code).toBe(0);
  });

  it('非麻将带 variant ⇒ 10001（协议层拒绝，路由不得落成入队）', async () => {
    const { deps, match } = makeDeps();

    const explicit = await route(
      deps,
      makeSocket('alice'),
      C('room.match', { mode: 'random', baseScore: 15, gameType: 'doudizhu', variant: 'xlch' }),
    );
    expect(explicit.code).toBe(ErrCode.BAD_PARAM);

    // 缺省 gameType（= 斗地主）同样拒。
    const implicit = await route(
      deps,
      makeSocket('bob'),
      C('room.match', { mode: 'random', baseScore: 15, variant: 'xlch' }),
    );
    expect(implicit.code).toBe(ErrCode.BAD_PARAM);

    expect(match.addToQueue).not.toHaveBeenCalled();
  });

  it('场次开关按变体：xzdd free 关 / xlch free 开', async () => {
    const { deps, configCache } = makeDeps();
    configCache.mahjongVariantEnabled.mockReturnValue(true); // 两变体都开着，只测场次闸
    configCache.freeRoomEnabled.mockImplementation((_g: string, v?: string) => v === 'xlch');

    const xzdd = await route(
      deps,
      makeSocket('alice'),
      C('room.match', {
        mode: 'random',
        gameType: 'mahjong',
        playerCount: 4,
        variant: 'xzdd',
        baseScore: 15,
      }),
    );
    expect(xzdd.code).toBe(ErrCode.ROOM_MODE_DISABLED); // 12010：该变体的免费场关着
    const xlch = await route(
      deps,
      makeSocket('alice'),
      C('room.match', {
        mode: 'random',
        gameType: 'mahjong',
        playerCount: 4,
        variant: 'xlch',
        baseScore: 15,
      }),
    );
    expect(xlch.code).toBe(0);
    expect(configCache.freeRoomEnabled).toHaveBeenCalledWith('mahjong', 'xzdd');
    expect(configCache.freeRoomEnabled).toHaveBeenCalledWith('mahjong', 'xlch');

    // 金币场同款：xzdd 的金币场关着 ⇒ 12010（闸在入场门槛之前，currency 不会被问）。
    configCache.goldRoomEnabled.mockImplementation((_g: string, v?: string) => v === 'xlch');
    const xzddGold = await route(
      deps,
      makeSocket('alice'),
      C('room.match', {
        mode: 'gold',
        gameType: 'mahjong',
        playerCount: 4,
        variant: 'xzdd',
        baseScore: 15,
      }),
    );
    expect(xzddGold.code).toBe(ErrCode.ROOM_MODE_DISABLED);
    expect(configCache.goldRoomEnabled).toHaveBeenCalledWith('mahjong', 'xzdd');
  });

  it('xzdd 关：新匹配 12012；xlch 不受影响', async () => {
    const { deps, match, configCache } = makeDeps();
    configCache.mahjongVariantEnabled.mockImplementation((v: string) => v === 'xlch');

    const xzdd = await route(
      deps,
      makeSocket('alice'),
      C('room.match', {
        mode: 'random',
        gameType: 'mahjong',
        playerCount: 4,
        variant: 'xzdd',
        baseScore: 15,
      }),
    );
    expect(xzdd.code).toBe(ErrCode.GAME_UNAVAILABLE);
    expect(xzdd.message).toBe('血战到底暂未开放');
    expect(match.addToQueue).not.toHaveBeenCalled(); // 关闸不得入队

    const xlch = await route(
      deps,
      makeSocket('alice'),
      C('room.match', {
        mode: 'random',
        gameType: 'mahjong',
        playerCount: 4,
        variant: 'xlch',
        baseScore: 15,
      }),
    );
    expect(xlch.code).toBe(0);
    expect(match.addToQueue).toHaveBeenCalledTimes(1);
  });

  it('已在队同维度先 12009（变体关闸不改变 D8 判定顺序）', async () => {
    const { deps, redis, match, configCache } = makeDeps();
    configCache.mahjongVariantEnabled.mockImplementation((v: string) => v === 'xlch'); // xzdd 关
    match.readMeta.mockResolvedValue(
      legacyTicket({ gameType: 'mahjong', playerCount: 4, queueKey: XZDD_KEY }),
    );
    await redis.zadd(XZDD_KEY, Date.now(), 'alice');

    const ack = await route(
      deps,
      makeSocket('alice'),
      C('room.match', {
        mode: 'random',
        gameType: 'mahjong',
        playerCount: 4,
        variant: 'xzdd',
        baseScore: 15,
      }),
    );

    expect(ack.code).toBe(ErrCode.ALREADY_IN_QUEUE); // 12009 先于变体闸
    expect(match.cancelQueue).not.toHaveBeenCalled(); // 也不得换队的撤票
    expect(match.addToQueue).not.toHaveBeenCalled();
  });

  it('档位按变体：xlch 底分 5 不在 xlch 表 ⇒ 10001', async () => {
    // 档位校验在 `MatchService.addToQueue` 内部（路由只做前置闸）⇒ 用真实服务接线，
    // 断言仍走 `routeClientMessage` 的公开入口（不直接调私有 `assertKnownBaseScore`）。
    const h = makeMatchServiceHarness();
    try {
      h.configCache.mahjongVariantEnabled.mockReturnValue(true);
      h.configCache.baseScoreLevels.mockImplementation(async (_g?: string, v?: string) =>
        v === 'xlch' ? [{ name: 'B', baseScore: 15 }] : [{ name: 'A', baseScore: 5 }],
      );
      const { deps } = makeDeps({
        match: h.service,
        configCache: asConfigCache(h.configCache),
      });

      const ack = await route(
        deps,
        makeSocket('alice'),
        C('room.match', {
          mode: 'random',
          gameType: 'mahjong',
          playerCount: 4,
          variant: 'xlch',
          baseScore: 5,
        }),
      );

      expect(ack.code).toBe(ErrCode.BAD_PARAM); // 10001：xlch 表不认 5（xzdd 表才认）
      expect(h.configCache.baseScoreLevels).toHaveBeenCalledWith('mahjong', 'xlch');
    } finally {
      await h.service.onApplicationShutdown();
    }
  });
});

describe('processQueue × 变体关闸时序（D5：总闸早退在前、变体闸在 failExpired 之后）', () => {
  const harnesses: Array<ReturnType<typeof makeMatchServiceHarness>> = [];
  const make = (): ReturnType<typeof makeMatchServiceHarness> => {
    const h = makeMatchServiceHarness();
    harnesses.push(h);
    return h;
  };
  afterEach(async () => {
    for (const h of harnesses.splice(0)) await h.service.onApplicationShutdown();
  });

  it('总闸关 ⇒ 入口早退：票保留、零事件（不新增 fatal/12007），且不读变体闸', async () => {
    const h = make();
    h.configCache.gameEnabled.mockImplementation((g: string) => g !== 'mahjong');
    await h.service.addToQueue('u1', 'random', 15, undefined, undefined, {
      gameType: 'mahjong',
      playerCount: 4,
    });
    h.clock.advance(61_000); // 越过 60s 也不行：总闸语义 = 暂停、票保留

    await h.service.scanOnce();

    expect(matchEvents(h.redis)).toEqual([]);
    expect(h.rooms.createGameRoom).not.toHaveBeenCalled();
    expect(h.redis._zsets.get(XZDD_KEY)?.has('u1'), '总闸关：存量票保留').toBe(true);
    expect(h.redis._hashes.has('match:meta:u1'), '总闸关：meta 保留').toBe(true);
    expect(h.configCache.mahjongVariantEnabled, '总闸早退在变体闸之前').not.toHaveBeenCalled();
  });

  it('xzdd 关闸存量票：越过 30s 补位窗口 ⇒ 下一轮扫描 12007（5 段队列归一 xzdd），不建房', async () => {
    const h = make();
    h.configCache.mahjongVariantEnabled.mockImplementation((v: string) => v === 'xlch'); // xzdd 关
    // 不带 variant 维度 ⇒ 5 段 xzdd 键（生产旧客户端/旧票形状）。
    await h.service.addToQueue('u1', 'random', 15, undefined, undefined, {
      gameType: 'mahjong',
      playerCount: 4,
    });
    h.clock.advance(31_000);

    await h.service.scanOnce();

    expect(h.configCache.mahjongVariantEnabled).toHaveBeenCalledWith('xzdd');
    expect(matchEvents(h.redis)).toEqual([
      { event: 'match.timeout', playerIds: ['u1'], code: ErrCode.MATCH_TIMEOUT, message: expect.any(String) },
    ]);
    expect(h.rooms.createGameRoom).not.toHaveBeenCalled();
    expect(h.redis._zsets.get(XZDD_KEY)?.has('u1') ?? false).toBe(false);
    expect(h.redis._hashes.has('match:meta:u1')).toBe(false);
  });

  it('变体闸只跳过 xzdd 桶：同轮 xlch 桶照常撮合建房（两变体互不连坐）', async () => {
    const h = make();
    h.configCache.mahjongVariantEnabled.mockImplementation((v: string) => v === 'xlch'); // xzdd 关
    for (const id of ['l1', 'l2', 'l3', 'l4']) {
      await h.service.addToQueue(id, 'random', 15, undefined, undefined, {
        gameType: 'mahjong',
        playerCount: 4,
        variant: 'xlch',
      });
    }
    await h.service.addToQueue('z5', 'random', 15, undefined, undefined, {
      gameType: 'mahjong',
      playerCount: 4,
    });
    h.clock.advance(31_000);

    await h.service.scanOnce();

    expect(h.rooms.createGameRoom).toHaveBeenCalledTimes(1);
    expect(h.rooms.createGameRoom).toHaveBeenCalledWith(
      ['l1', 'l2', 'l3', 'l4'],
      'random',
      15,
      'mahjong',
      4,
      'xlch',
    );
    expect(matchEvents(h.redis)).toMatchObject([
      { event: 'match.timeout', playerIds: ['z5'], code: ErrCode.MATCH_TIMEOUT },
    ]);
    expect(h.redis._zsets.get(XZDD_KEY)?.has('z5') ?? false).toBe(false);
  });

  it('关闸存量票：越过 30s 补位窗口 ⇒ 下一轮扫描 12007（不是 60s），不建房', async () => {
    const h = make(); // mahjongVariantEnabled('xlch') 缺省 false
    await h.service.addToQueue('u1', 'random', 15, undefined, undefined, {
      gameType: 'mahjong',
      playerCount: 4,
      variant: 'xlch',
    });
    h.clock.advance(31_000);

    await h.service.scanOnce();

    expect(matchEvents(h.redis)).toEqual([
      { event: 'match.timeout', playerIds: ['u1'], code: ErrCode.MATCH_TIMEOUT, message: expect.any(String) },
    ]);
    expect(h.rooms.createGameRoom).not.toHaveBeenCalled();
    expect(h.redis._zsets.get(XLCH_KEY)?.has('u1') ?? false).toBe(false);
    expect(h.redis._hashes.has('match:meta:u1')).toBe(false);
  });

  it('关闸窗口内（<30s）票留队不误杀；越窗后的下一轮才 12007', async () => {
    const h = make();
    await h.service.addToQueue('u1', 'random', 15, undefined, undefined, {
      gameType: 'mahjong',
      playerCount: 4,
      variant: 'xlch',
    });

    h.clock.advance(10_000);
    await h.service.scanOnce();
    expect(matchEvents(h.redis)).toEqual([]);
    expect(h.redis._zsets.get(XLCH_KEY)?.has('u1')).toBe(true);
    expect(h.redis._hashes.has('match:meta:u1')).toBe(true);
    expect(h.rooms.createGameRoom).not.toHaveBeenCalled();

    h.clock.advance(21_000); // 共 31s
    await h.service.scanOnce();
    expect(matchEvents(h.redis)).toMatchObject([
      { event: 'match.timeout', playerIds: ['u1'], code: ErrCode.MATCH_TIMEOUT },
    ]);
    expect(h.redis._zsets.get(XLCH_KEY)?.has('u1') ?? false).toBe(false);
  });

  it('关闸 + 满桶（4 张 xlch 票）⇒ 仍不撮合、全员 12007（skip 先于匹配块）', async () => {
    const h = make(); // mahjongVariantEnabled('xlch') 缺省 false
    for (const id of ['u1', 'u2', 'u3', 'u4']) {
      await h.service.addToQueue(id, 'random', 15, undefined, undefined, {
        gameType: 'mahjong',
        playerCount: 4,
        variant: 'xlch',
      });
    }
    h.clock.advance(31_000);

    await h.service.scanOnce();

    // 满桶（alive ≥ playerCount）本来走随机抽取成组 —— 关闸必须在匹配块**之前**短路。
    expect(h.rooms.createGameRoom).not.toHaveBeenCalled();
    expect(matchEvents(h.redis)).toEqual([
      {
        event: 'match.timeout',
        playerIds: ['u1', 'u2', 'u3', 'u4'],
        code: ErrCode.MATCH_TIMEOUT,
        message: expect.any(String),
      },
    ]);
    expect(h.redis._zsets.get(XLCH_KEY)?.size ?? 0).toBe(0);
  });

  it('关闸只跳过 xlch 桶：同轮 xzdd 桶照常撮合建房', async () => {
    const h = make();
    for (const id of ['z1', 'z2', 'z3', 'z4']) {
      await h.service.addToQueue(id, 'random', 15, undefined, undefined, {
        gameType: 'mahjong',
        playerCount: 4,
      });
    }
    await h.service.addToQueue('u5', 'random', 15, undefined, undefined, {
      gameType: 'mahjong',
      playerCount: 4,
      variant: 'xlch',
    });
    h.clock.advance(31_000);

    await h.service.scanOnce();

    expect(h.rooms.createGameRoom).toHaveBeenCalledTimes(1);
    expect(h.rooms.createGameRoom).toHaveBeenCalledWith(
      ['z1', 'z2', 'z3', 'z4'],
      'random',
      15,
      'mahjong',
      4,
      'xzdd',
    );
    expect(matchEvents(h.redis)).toMatchObject([
      { event: 'match.timeout', playerIds: ['u5'], code: ErrCode.MATCH_TIMEOUT },
    ]);
  });

  it('关闸时前置筛选照跑：xlch 桶孤儿票（meta 不在）静默清出、零事件', async () => {
    const h = make();
    await h.redis.zadd(XLCH_KEY, T0, 'ghost'); // 无 meta ⇒ 孤儿

    await h.service.scanOnce();

    expect(h.redis._zsets.get(XLCH_KEY)?.has('ghost') ?? false).toBe(false);
    expect(matchEvents(h.redis)).toEqual([]);
    expect(h.rooms.createGameRoom).not.toHaveBeenCalled();
  });
});
