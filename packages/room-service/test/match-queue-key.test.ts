/**
 * Task 2.1（spec §4.6.1 / D5）：队列键的两套形状与**实际键透传**。
 *
 * 判据分两层：
 *  ① 纯函数 —— 斗地主恒旧 3 段键（零迁移）、跑得快新 5 段键、解析器带 `legacy` 标记、
 *     `queueKeyOfTicket` 是**唯一**的发票→键映射；
 *  ② 服务层 —— `addToQueue`/`readMeta`/`cancelQueue`/扫描/`failMatch` 全部使用
 *     票/扫描结果里的**真实键**，绝不按解析值重建（spec §4.6.1 的机械红线）。
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { ErrCode } from '@fight-the-landlord/protocol';
import {
  matchQueueKey,
  parseMatchQueueKey,
  queueKeyOfTicket,
  type MatchTicket,
} from '../src/match/match.service';
import { makeMatchServiceHarness } from './helpers/match-service-harness';

const ticket = (over: Partial<MatchTicket> = {}): MatchTicket => ({
  playerId: 'p1',
  mode: 'random',
  baseScore: 15,
  region: 'global',
  enteredAt: 0,
  latency: 0,
  attempts: 0,
  ...over,
});

describe('matchQueueKey（D5：斗地主旧 3 段 / 跑得快新 5 段）', () => {
  it('斗地主恒旧 3 段键：match:queue:{mode}:{baseScore}:{region}（不因 playerCount 多出一段）', () => {
    expect(matchQueueKey('random', 'doudizhu', 3, 15)).toBe('match:queue:random:15:global');
    expect(matchQueueKey('gold', 'doudizhu', 3, 80, 'cn-east')).toBe('match:queue:gold:80:cn-east');
    expect(matchQueueKey('practice', 'doudizhu', 3, 1200)).toBe(
      'match:queue:practice:1200:global',
    );
  });

  it('跑得快新 5 段键：match:queue:{mode}:paodekuai:{playerCount}:{baseScore}:{region}', () => {
    expect(matchQueueKey('random', 'paodekuai', 3, 15)).toBe(
      'match:queue:random:paodekuai:3:15:global',
    );
    expect(matchQueueKey('gold', 'paodekuai', 2, 480, 'cn-east')).toBe(
      'match:queue:gold:paodekuai:2:480:cn-east',
    );
    expect(matchQueueKey('practice', 'paodekuai', 4, 1200)).toBe(
      'match:queue:practice:paodekuai:4:1200:global',
    );
  });
});

describe('parseMatchQueueKey（先 5 段、再 3 段；未知玩法/人数 ⇒ null）', () => {
  it('旧 3 段 ⇒ 斗地主/3 + legacy=true（部署窗口里的存量队列照常可扫）', () => {
    expect(parseMatchQueueKey('match:queue:random:15:global')).toEqual({
      key: 'match:queue:random:15:global',
      mode: 'random',
      gameType: 'doudizhu',
      playerCount: 3,
      baseScore: 15,
      region: 'global',
      legacy: true,
    });
    expect(parseMatchQueueKey('match:queue:gold:1200:cn-east')).toEqual({
      key: 'match:queue:gold:1200:cn-east',
      mode: 'gold',
      gameType: 'doudizhu',
      playerCount: 3,
      baseScore: 1200,
      region: 'cn-east',
      legacy: true,
    });
  });

  it('新 5 段 ⇒ 原玩法/人数 + legacy=false', () => {
    expect(parseMatchQueueKey('match:queue:random:paodekuai:3:15:global')).toEqual({
      key: 'match:queue:random:paodekuai:3:15:global',
      mode: 'random',
      gameType: 'paodekuai',
      playerCount: 3,
      baseScore: 15,
      region: 'global',
      legacy: false,
    });
    expect(parseMatchQueueKey('match:queue:gold:paodekuai:4:480:cn-east')).toMatchObject({
      gameType: 'paodekuai',
      playerCount: 4,
      baseScore: 480,
      region: 'cn-east',
      legacy: false,
    });
  });

  it('未知玩法/不支持的人数/坏键 ⇒ null（调用方跳过，不得把整轮扫描带崩）', () => {
    expect(parseMatchQueueKey('match:queue:random:ranked:3:15:global')).toBeNull();
    expect(parseMatchQueueKey('match:queue:random:paodekuai:5:15:global')).toBeNull();
    expect(parseMatchQueueKey('match:queue:random:doudizhu:2:15:global')).toMatchObject({
      gameType: 'doudizhu',
      playerCount: 2,
      legacy: false,
    });
    expect(parseMatchQueueKey('match:queue:random:doudizhu:3:15:global')).toBeNull();
    expect(parseMatchQueueKey('match:queue:random:doudizhu:4:15:global')).toBeNull();
    expect(parseMatchQueueKey('match:queue:ranked:15:global')).toBeNull();
    expect(parseMatchQueueKey('match:queue:random:abc:global')).toBeNull();
    expect(parseMatchQueueKey('match:meta:u1')).toBeNull();
  });

  it('两种形状的往返：parse(matchQueueKey(...)) 原样拆回（含 legacy 标记）', () => {
    const ddz = matchQueueKey('practice', 'doudizhu', 3, 80, 'cn-east');
    expect(parseMatchQueueKey(ddz)).toMatchObject({
      mode: 'practice',
      gameType: 'doudizhu',
      playerCount: 3,
      baseScore: 80,
      region: 'cn-east',
      legacy: true,
    });
    const pdk = matchQueueKey('random', 'paodekuai', 2, 15);
    expect(parseMatchQueueKey(pdk)).toMatchObject({
      mode: 'random',
      gameType: 'paodekuai',
      playerCount: 2,
      baseScore: 15,
      region: 'global',
      legacy: false,
    });
  });
});

describe('queueKeyOfTicket（发票 → 键的唯一映射）', () => {
  it('有 queueKey ⇒ 原键（哪怕它不符合当前构造规则）', () => {
    const t = ticket({ queueKey: 'match:queue:legacy-weird-key' });
    expect(queueKeyOfTicket(t)).toBe('match:queue:legacy-weird-key');
  });

  it('旧票（缺 gameType/playerCount/queueKey）⇒ 旧 3 段键（不得重建新键）', () => {
    expect(queueKeyOfTicket(ticket({ mode: 'gold', baseScore: 80, region: 'cn-east' }))).toBe(
      'match:queue:gold:80:cn-east',
    );
  });

  it('新票（有 gameType/playerCount）⇒ 按玩法构造：ddz 旧 3 段、pdk 新 5 段', () => {
    expect(queueKeyOfTicket(ticket({ gameType: 'doudizhu', playerCount: 3 }))).toBe(
      'match:queue:random:15:global',
    );
    expect(queueKeyOfTicket(ticket({ gameType: 'paodekuai', playerCount: 4 }))).toBe(
      'match:queue:random:paodekuai:4:15:global',
    );
  });
});

describe('服务层：真实键透传（不得用解析值重建新键）', () => {
  const harnesses: Array<ReturnType<typeof makeMatchServiceHarness>> = [];
  const make = (): ReturnType<typeof makeMatchServiceHarness> => {
    const h = makeMatchServiceHarness();
    harnesses.push(h);
    return h;
  };
  afterEach(async () => {
    for (const h of harnesses.splice(0)) await h.service.onApplicationShutdown();
  });

  it('addToQueue 写跑得快 5 段键；meta 带 gameType/playerCount/queueKey；readMeta 原样读回', async () => {
    const { service, redis } = make();
    service.setClock(() => 1_700_000_000_000);

    await service.addToQueue('p1', 'random', 15, undefined, undefined, {
      gameType: 'paodekuai',
      playerCount: 3,
    });

    expect(redis.zadd).toHaveBeenCalledWith(
      'match:queue:random:paodekuai:3:15:global',
      1_700_000_000_000,
      'p1',
    );
    expect(redis._hashes.get('match:meta:p1')).toMatchObject({
      gameType: 'paodekuai',
      playerCount: '3',
      queueKey: 'match:queue:random:paodekuai:3:15:global',
    });
    expect(await service.readMeta('p1')).toMatchObject({
      gameType: 'paodekuai',
      playerCount: 3,
      queueKey: 'match:queue:random:paodekuai:3:15:global',
    });
  });

  it('斗地主新票仍写旧 3 段键（零迁移）；legacy meta（无新字段）原样读回', async () => {
    const { service, redis } = make();
    service.setClock(() => 1000);

    await service.addToQueue('p1', 'random', 15);
    expect(redis.zadd).toHaveBeenCalledWith('match:queue:random:15:global', 1000, 'p1');
    expect(redis._hashes.get('match:meta:p1')).toMatchObject({
      gameType: 'doudizhu',
      playerCount: '3',
      queueKey: 'match:queue:random:15:global',
    });

    // 旧服务写的 meta（只有三座时代的字段）—— 必须读成 legacy 且不凭空补字段
    await redis.hset('match:meta:old', {
      playerId: 'old',
      mode: 'random',
      baseScore: '15',
      region: 'global',
      enteredAt: '1',
      latency: '0',
      attempts: '0',
    });
    const old = (await service.readMeta('old'))!;
    expect('gameType' in old).toBe(false);
    expect('playerCount' in old).toBe(false);
    expect('queueKey' in old).toBe(false);
    expect(queueKeyOfTicket(old)).toBe('match:queue:random:15:global');
  });

  it('cancelQueue 用 meta 的 queueKey / 旧 3 段键 —— 两票各清各的队列', async () => {
    const { service, redis } = make();
    service.setClock(() => 1000);

    // 新跑得快票
    await service.addToQueue('pdk', 'random', 15, undefined, undefined, {
      gameType: 'paodekuai',
      playerCount: 2,
    });
    // 旧斗地主票（meta 只有旧字段）
    await redis.hset('match:meta:legacy', {
      playerId: 'legacy',
      mode: 'random',
      baseScore: '15',
      region: 'global',
      enteredAt: '1',
      latency: '0',
      attempts: '0',
    });
    await redis.zadd('match:queue:random:15:global', 1, 'legacy');

    await service.cancelQueue('pdk');
    await service.cancelQueue('legacy');

    expect(redis._zsets.get('match:queue:random:paodekuai:2:15:global')?.has('pdk')).toBe(false);
    expect(redis._zsets.get('match:queue:random:15:global')?.has('legacy')).toBe(false);
    expect(redis._hashes.has('match:meta:pdk')).toBe(false);
    expect(redis._hashes.has('match:meta:legacy')).toBe(false);
  });

  it('addToQueue 按玩法校验底分：pdk 读 game.levels.paodekuai；不在表 ⇒ 10001（不建键）', async () => {
    const { service, redis, configCache } = make();
    configCache.baseScoreLevels.mockImplementation(async (gameType?: string) =>
      gameType === 'paodekuai'
        ? [{ name: '跑得快休闲', baseScore: 30 }]
        : [{ name: '休闲场', baseScore: 15 }],
    );
    service.setClock(() => 1000);

    await service.addToQueue('p1', 'random', 30, undefined, undefined, {
      gameType: 'paodekuai',
      playerCount: 3,
    });
    expect(configCache.baseScoreLevels).toHaveBeenCalledWith('paodekuai');
    expect(redis._zsets.get('match:queue:random:paodekuai:3:30:global')?.has('p1')).toBe(true);

    const err = await service
      .addToQueue('p2', 'random', 15, undefined, undefined, {
        gameType: 'paodekuai',
        playerCount: 3,
      })
      .catch((e: unknown) => e);
    expect(err).toMatchObject({ code: ErrCode.BAD_PARAM });
    expect(redis._zsets.get('match:queue:random:paodekuai:3:15:global')).toBeUndefined();
    expect(redis._hashes.has('match:meta:p2')).toBe(false);
  });

  it('扫描按**实际键**读队列：跑得快 5 段键被 zrange，旧 3 段键不被触碰', async () => {
    const { service, redis, configCache } = make();
    // 玩法开着（2026-10-24 起关闭玩法会在 processQueue 顶部暂停扫描）
    configCache.paodekuaiEnabled.mockReturnValue(true);
    configCache.paodekuaiTwoPlayerEnabled.mockReturnValue(true);
    // 关补机器人：2 人队列停在等待提示路径，不触发（本任务尚未支持的）pdk 开局。
    configCache.freeBotFillEnabled.mockReturnValue(false);
    service.setClock(() => 1_700_000_000_000);
    await service.addToQueue('u1', 'random', 15, undefined, undefined, {
      gameType: 'paodekuai',
      playerCount: 2,
    });
    await service.addToQueue('u2', 'random', 15, undefined, undefined, {
      gameType: 'paodekuai',
      playerCount: 2,
    });
    service.setClock(() => 1_700_000_001_000);

    await service.scanOnce();

    const zrange = redis.zrange as unknown as { mock: { calls: unknown[][] } };
    const keys = zrange.mock.calls.map((c) => String(c[0]));
    expect(keys).toContain('match:queue:random:paodekuai:2:15:global');
    expect(keys, '不得按解析值重建斗地主旧键').not.toContain('match:queue:random:15:global');
  });

  it('failMatch 按**实际键** ZREM（跑得快队列超时 ⇒ 只清 5 段键）', async () => {
    const { service, redis, configCache } = make();
    configCache.paodekuaiEnabled.mockReturnValue(true);
    configCache.paodekuaiTwoPlayerEnabled.mockReturnValue(true);
    configCache.freeBotFillEnabled.mockReturnValue(false);
    service.setClock(() => 1_700_000_000_000);
    await service.addToQueue('u1', 'random', 15, undefined, undefined, {
      gameType: 'paodekuai',
      playerCount: 2,
    });
    // 越过无机器人路径的总等待上限（桩缺省 300s）
    service.setClock(() => 1_700_000_400_000);

    await service.scanOnce();

    expect(redis.zrem).toHaveBeenCalledWith('match:queue:random:paodekuai:2:15:global', 'u1');
    expect(redis._zsets.get('match:queue:random:paodekuai:2:15:global')?.has('u1')).toBe(false);
    expect(redis._hashes.has('match:meta:u1')).toBe(false);
    const events = (redis.publish as unknown as { mock: { calls: unknown[][] } }).mock.calls
      .filter(([channel]) => channel === 'match:events')
      .map(([, payload]) => JSON.parse(String(payload)) as { event: string; playerIds: string[] });
    expect(events).toEqual([
      { event: 'match.timeout', playerIds: ['u1'], code: 12007, message: expect.any(String) },
    ]);
  });

  it('玩法关闭 ⇒ 扫描暂停：不建组、不抛错、票保留；重开后恢复（D11）', async () => {
    const { service, redis, configCache, rooms } = make();
    configCache.paodekuaiEnabled.mockReturnValue(false);
    service.setClock(() => 1_700_000_000_000);
    for (const u of ['u1', 'u2', 'u3']) {
      await service.addToQueue(u, 'random', 15, undefined, undefined, {
        gameType: 'paodekuai',
        playerCount: 3,
      });
    }
    service.setClock(() => 1_700_000_100_000);

    await expect(service.scanOnce()).resolves.toBeUndefined();
    expect(rooms.createGameRoom).not.toHaveBeenCalled();
    expect(redis._zsets.get('match:queue:random:paodekuai:3:15:global')?.size).toBe(3);

    configCache.paodekuaiEnabled.mockReturnValue(true);
    await service.scanOnce();
    expect(rooms.createGameRoom).toHaveBeenCalledTimes(1);
  });
});

// ─── 血流成河 S1（T14 / spec §4.5.2 / D4）：xlch 独立 6 段队列 ────────────────
//
// 契约三面：
//  ① 键构造 —— mahjong+xlch 独享 6 段键；xzdd/ddz/pdk 形状**逐字不变**（零迁移）；
//  ② 解析 —— 6 段（xlch）先于 5 段（mahjong ⇒ xzdd、pdk ⇒ 无 variant）先于 3 段，
//     部署窗口里的旧 5 段麻将票继续可撮合/清理；
//  ③ 票/维度 —— match:meta 的 `variant` **仅 xlch 写**；同一玩家在两条变体队列上互不串。

const T14_T0 = 1_700_000_000_000;

describe('血流 T14：matchQueueKey —— mahjong+xlch ⇒ 6 段（其余形状不变）', () => {
  it('xlch ⇒ match:queue:{mode}:mahjong:xlch:{playerCount}:{baseScore}:{region}', () => {
    expect(matchQueueKey('random', 'mahjong', 4, 15, 'global', 'xlch')).toBe(
      'match:queue:random:mahjong:xlch:4:15:global',
    );
    expect(matchQueueKey('gold', 'mahjong', 4, 480, 'cn-east', 'xlch')).toBe(
      'match:queue:gold:mahjong:xlch:4:480:cn-east',
    );
  });

  it('xzdd（显式或缺失）仍 5 段；ddz/pdk 不吃 variant 参数（零迁移红线）', () => {
    expect(matchQueueKey('random', 'mahjong', 4, 15)).toBe(
      'match:queue:random:mahjong:4:15:global',
    );
    expect(matchQueueKey('random', 'mahjong', 4, 15, 'global', 'xzdd')).toBe(
      'match:queue:random:mahjong:4:15:global',
    );
    expect(matchQueueKey('random', 'doudizhu', 3, 15, 'global', 'xlch')).toBe(
      'match:queue:random:15:global',
    );
    expect(matchQueueKey('random', 'paodekuai', 3, 15, 'global', 'xlch')).toBe(
      'match:queue:random:paodekuai:3:15:global',
    );
  });
});

describe('血流 T14：parseMatchQueueKey —— 6→5→3（旧 5 段麻将 = xzdd）', () => {
  it('6 段 ⇒ variant=xlch；5 段麻将 ⇒ variant=xzdd；pdk/旧 3 段无 variant 键', () => {
    expect(parseMatchQueueKey('match:queue:random:mahjong:xlch:4:15:global')).toEqual({
      key: 'match:queue:random:mahjong:xlch:4:15:global',
      mode: 'random',
      gameType: 'mahjong',
      playerCount: 4,
      baseScore: 15,
      region: 'global',
      legacy: false,
      variant: 'xlch',
    });
    // 旧 5 段麻将键（部署窗口里的存量票）⇒ xzdd —— 必须继续被扫到/撮合/清理。
    expect(parseMatchQueueKey('match:queue:gold:mahjong:4:480:cn-east')).toEqual({
      key: 'match:queue:gold:mahjong:4:480:cn-east',
      mode: 'gold',
      gameType: 'mahjong',
      playerCount: 4,
      baseScore: 480,
      region: 'cn-east',
      legacy: false,
      variant: 'xzdd',
    });
    expect('variant' in parseMatchQueueKey('match:queue:random:paodekuai:3:15:global')!).toBe(false);
    expect('variant' in parseMatchQueueKey('match:queue:random:15:global')!).toBe(false);
  });

  it('6 段只认 mahjong+xlch：坏变体/不支持人数/缺段 ⇒ null（跳过，不带崩扫描）', () => {
    expect(parseMatchQueueKey('match:queue:random:mahjong:xxdd:4:15:global')).toBeNull();
    expect(parseMatchQueueKey('match:queue:random:mahjong:xlch:3:15:global')).toBeNull();
    expect(parseMatchQueueKey('match:queue:random:mahjong:xlch:4:15')).toBeNull();
  });

  it('往返：xlch 6 段与 xzdd 5 段各自拆回，且两条键不相等（独立队列）', () => {
    const xlch = matchQueueKey('practice', 'mahjong', 4, 80, 'cn-east', 'xlch');
    const xzdd = matchQueueKey('practice', 'mahjong', 4, 80, 'cn-east', 'xzdd');
    expect(xlch).not.toBe(xzdd);
    expect(parseMatchQueueKey(xlch)).toMatchObject({
      mode: 'practice',
      gameType: 'mahjong',
      playerCount: 4,
      baseScore: 80,
      region: 'cn-east',
      variant: 'xlch',
    });
    expect(parseMatchQueueKey(xzdd)).toMatchObject({ variant: 'xzdd', baseScore: 80 });
  });
});

describe('血流 T14：queueKeyOfTicket / match:meta（variant 仅 xlch 写）', () => {
  it('queueKeyOfTicket：xlch 新票重建 6 段；xzdd 票仍 5 段', () => {
    expect(
      queueKeyOfTicket(ticket({ gameType: 'mahjong', playerCount: 4, variant: 'xlch' })),
    ).toBe('match:queue:random:mahjong:xlch:4:15:global');
    expect(queueKeyOfTicket(ticket({ gameType: 'mahjong', playerCount: 4 }))).toBe(
      'match:queue:random:mahjong:4:15:global',
    );
  });

  const harnesses: Array<ReturnType<typeof makeMatchServiceHarness>> = [];
  const make = (): ReturnType<typeof makeMatchServiceHarness> => {
    const h = makeMatchServiceHarness();
    harnesses.push(h);
    return h;
  };
  afterEach(async () => {
    for (const h of harnesses.splice(0)) await h.service.onApplicationShutdown();
  });

  it('addToQueue/readMeta：xlch 写 6 段键 + meta.variant；xzdd 与 pdk 不写 variant 字段', async () => {
    const { service, redis } = make();
    service.setClock(() => T14_T0);

    await service.addToQueue('x1', 'random', 15, undefined, undefined, {
      gameType: 'mahjong',
      playerCount: 4,
      variant: 'xlch',
    });
    expect(redis.zadd).toHaveBeenCalledWith(
      'match:queue:random:mahjong:xlch:4:15:global',
      T14_T0,
      'x1',
    );
    expect(redis._hashes.get('match:meta:x1')).toMatchObject({
      gameType: 'mahjong',
      playerCount: '4',
      variant: 'xlch',
      queueKey: 'match:queue:random:mahjong:xlch:4:15:global',
    });
    expect(await service.readMeta('x1')).toMatchObject({
      gameType: 'mahjong',
      playerCount: 4,
      variant: 'xlch',
    });

    await service.addToQueue('x2', 'random', 15, undefined, undefined, {
      gameType: 'mahjong',
      playerCount: 4,
      variant: 'xzdd',
    });
    expect(redis.zadd).toHaveBeenCalledWith('match:queue:random:mahjong:4:15:global', T14_T0, 'x2');
    // 「仅 xlch 写」：xzdd/pdk 的 meta 里**没有** variant 键（`in` 判据，toEqual 钉不住）。
    expect('variant' in (redis._hashes.get('match:meta:x2') ?? {})).toBe(false);
    expect('variant' in ((await service.readMeta('x2')) ?? {})).toBe(false);

    await service.addToQueue('x3', 'random', 15, undefined, undefined, {
      gameType: 'paodekuai',
      playerCount: 3,
    });
    expect('variant' in (redis._hashes.get('match:meta:x3') ?? {})).toBe(false);
  });

  it('readMeta：坏 variant ⇒ 归一 xzdd（不上字段）+ WARN；不抛', async () => {
    const { service, redis } = make();
    await redis.hset('match:meta:bad', {
      playerId: 'bad',
      mode: 'random',
      baseScore: '15',
      region: 'global',
      enteredAt: '1',
      latency: '0',
      attempts: '0',
      gameType: 'mahjong',
      playerCount: '4',
      variant: 'bogus',
    });
    const warn = vi.spyOn(Logger.prototype, 'warn');
    try {
      const t = (await service.readMeta('bad'))!;
      expect(t.gameType).toBe('mahjong');
      expect('variant' in t).toBe(false);
      expect(
        warn.mock.calls.some((c) => String(c[0]).includes('invalid variant')),
        '坏 variant 必须留下 WARN（读回归一 xzdd，与 gameType 同纪律）',
      ).toBe(true);
    } finally {
      warn.mockRestore();
    }
  });

  it('readMeta：非麻将票带 variant ⇒ 丢弃（ticket.variant 仅麻将，T15 守卫）', async () => {
    const { service, redis } = make();
    await redis.hset('match:meta:pdkv', {
      playerId: 'pdkv',
      mode: 'random',
      baseScore: '15',
      region: 'global',
      enteredAt: '1',
      latency: '0',
      attempts: '0',
      gameType: 'paodekuai',
      playerCount: '3',
      variant: 'xlch', // 坏 meta：非麻将票不得读回变体
    });
    const t = (await service.readMeta('pdkv'))!;
    expect(t.gameType).toBe('paodekuai');
    expect('variant' in t).toBe(false);
    // 同一条纪律：缺省 gameType（旧票 = 斗地主）同样丢弃。
    await redis.hset('match:meta:legacyv', {
      playerId: 'legacyv',
      mode: 'random',
      baseScore: '15',
      region: 'global',
      enteredAt: '1',
      latency: '0',
      attempts: '0',
      variant: 'xlch',
    });
    const l = (await service.readMeta('legacyv'))!;
    expect('variant' in l).toBe(false);
  });

  it('cancelQueue：xlch 票按真实 6 段键 ZREM；xzdd 票清 5 段键（互不串）', async () => {
    const { service, redis } = make();
    service.setClock(() => T14_T0);
    await service.addToQueue('x1', 'random', 15, undefined, undefined, {
      gameType: 'mahjong',
      playerCount: 4,
      variant: 'xlch',
    });
    await service.addToQueue('z1', 'random', 15, undefined, undefined, {
      gameType: 'mahjong',
      playerCount: 4,
    });

    await service.cancelQueue('x1');
    expect(redis._zsets.get('match:queue:random:mahjong:xlch:4:15:global')?.has('x1')).toBe(false);
    expect(redis._zsets.get('match:queue:random:mahjong:4:15:global')?.has('z1')).toBe(true);

    await service.cancelQueue('z1');
    expect(redis._zsets.get('match:queue:random:mahjong:4:15:global')?.has('z1')).toBe(false);
  });

  it('混合队列不串：xzdd 5 段与 xlch 6 段各凑各的 4 人房（建房均透传归一后的 variant）', async () => {
    const { service, rooms, configCache } = make();
    // 血流 T15：本用例测队列隔离（非关闸）—— 开变体闸，让 xlch 桶可撮合。
    configCache.mahjongVariantEnabled.mockReturnValue(true);
    service.setClock(() => T14_T0);
    for (const id of ['z1', 'z2', 'z3', 'z4']) {
      await service.addToQueue(id, 'random', 15, undefined, undefined, {
        gameType: 'mahjong',
        playerCount: 4,
      });
    }
    for (const id of ['l1', 'l2', 'l3', 'l4']) {
      await service.addToQueue(id, 'random', 15, undefined, undefined, {
        gameType: 'mahjong',
        playerCount: 4,
        variant: 'xlch',
      });
    }
    service.setClock(() => T14_T0 + 1_000);

    await service.scanOnce();

    expect(rooms.createGameRoom).toHaveBeenCalledTimes(2);
    expect(rooms.createGameRoom).toHaveBeenCalledWith(
      ['z1', 'z2', 'z3', 'z4'],
      'random',
      15,
      'mahjong',
      4,
      'xzdd',
    );
    expect(rooms.createGameRoom).toHaveBeenCalledWith(
      ['l1', 'l2', 'l3', 'l4'],
      'random',
      15,
      'mahjong',
      4,
      'xlch',
    );
    const xzddCall = rooms.createGameRoom.mock.calls.find(
      (c) => Array.isArray(c[0]) && (c[0] as string[]).includes('z1'),
    )!;
    expect(xzddCall[5], 'xzdd 建房的变体透传归一值（5 段键 → xzdd）').toBe('xzdd');
  });
});


describe('推倒胡 tdh 6 段队列键与 xzdd 5 段并存', () => {
  it('matchQueueKey：非默认变体 tdh/xlch 走 6 段；xzdd 保持 5 段', () => {
    expect(matchQueueKey('random', 'mahjong', 4, 15, 'global', 'tdh')).toBe(
      'match:queue:random:mahjong:tdh:4:15:global',
    );
    expect(matchQueueKey('gold', 'mahjong', 4, 80, 'global', 'xlch')).toBe(
      'match:queue:gold:mahjong:xlch:4:80:global',
    );
    expect(matchQueueKey('random', 'mahjong', 4, 15, 'global', 'xzdd')).toBe(
      'match:queue:random:mahjong:4:15:global',
    );
    expect(matchQueueKey('random', 'mahjong', 4, 15)).toBe('match:queue:random:mahjong:4:15:global');
  });

  it('parseMatchQueueKey：tdh 6 段回 tdh；xzdd 5 段回 xzdd；未知变体 6 段拒', () => {
    expect(parseMatchQueueKey('match:queue:random:mahjong:tdh:4:15:global')).toEqual({
      key: 'match:queue:random:mahjong:tdh:4:15:global',
      mode: 'random',
      gameType: 'mahjong',
      playerCount: 4,
      baseScore: 15,
      region: 'global',
      legacy: false,
      variant: 'tdh',
    });
    expect(parseMatchQueueKey('match:queue:random:mahjong:4:15:global')).toMatchObject({
      gameType: 'mahjong',
      legacy: false,
      variant: 'xzdd',
    });
    expect(parseMatchQueueKey('match:queue:random:mahjong:bogus:4:15:global')).toBeNull();
  });
});


describe('推倒胡二人场队列键（2026-12-28）', () => {
  it('tdh 6 段键允许 2 人；其余麻将变体/5 段键拒绝 2 人', () => {
    const key = matchQueueKey('random', 'mahjong', 2, 15, 'global', 'tdh');
    const parsed = parseMatchQueueKey(key);
    expect(parsed).toMatchObject({
      gameType: 'mahjong',
      playerCount: 2,
      variant: 'tdh',
      baseScore: 15,
    });
    expect(parseMatchQueueKey('match:queue:random:mahjong:xlch:2:15:global')).toBeNull();
    expect(parseMatchQueueKey('match:queue:random:mahjong:sx:2:15:global')).toBeNull();
    expect(parseMatchQueueKey('match:queue:random:mahjong:2:15:global')).toBeNull();
  });
});
