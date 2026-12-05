/**
 * 血流成河 T15（spec §4.5.2 / D6 / D12 / H-3）：匹配入口关闸、门槛倍率与关闸时序。
 *
 * 契约：
 *  ① `room.match`：xlch + `game.mahjong.xlch.enabled=false` ⇒ **12012 且不入队**；
 *     判定位置在玩法/人数/场次/门槛校验之中、`pendingQueueSwitch` 撤票**之前**
 *     （xzdd 在队 + 请求 xlch + 关闸 ⇒ 12012 且**旧票仍在**，P1-9 不丢队）；
 *  ② 入场门槛 `needed = baseScore × entryMultiplier(gameType, variant)`
 *     —— 麻将按 `game.mahjong.<v>.entryMultiplier` 读（2026-12-05 两变体完整平行），
 *     其它玩法逐字不变；
 *  ③ 非麻将带 variant ⇒ 10001（协议层，路由不得落成入队）；
 *  ④ `processQueue`：关闸**不得**在扫描入口早退 —— 先跑前置筛选与 `failExpired`
 *     （30s 补位窗口语义，**不是** 60s），再跳过 xlch 桶；xzdd 桶同轮照常撮合。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { ErrCode } from '@fight-the-landlord/protocol';
import { C, makeDeps, makeSocket, route } from './helpers/router-deps';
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
});

describe('processQueue × xlch 关闸时序（血流 T15 / D6 / H-3）', () => {
  const harnesses: Array<ReturnType<typeof makeMatchServiceHarness>> = [];
  const make = (): ReturnType<typeof makeMatchServiceHarness> => {
    const h = makeMatchServiceHarness();
    harnesses.push(h);
    return h;
  };
  afterEach(async () => {
    for (const h of harnesses.splice(0)) await h.service.onApplicationShutdown();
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
