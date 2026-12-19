/**
 * T11 / spec §3.2：麻将开局资损闸。
 *
 * `sbr` 预设的 48×底花猪 burn 在金币场默认**不开**；仅 `game.mahjong.<v>.sbrGoldEnabled=true`
 * 放行。失败走 `failPdkStart(..., fatal:true)` —— 与变体关闸同形：一次终局取消 +
 * `10007`「已取消」+ 清票 + 归池，不 announce/不 start。
 *
 * T17 / spec §4.5.3 / D6：血流开局闸与 variant 透传 —— xlch 关闸 ⇒ **fatal**（一次性取消，
 * 不进 5 次重试）；`game.start({ variant })` 携带房间变体（xzdd 归一）；rules 仍纯。
 */
import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { of } from 'rxjs';
import type { Redis } from 'ioredis';
import { DEFAULT_CHENGDU_RULES, DEFAULT_SBR_RULES } from '@fight-the-landlord/shared';
import { ErrCode, RPC_PATTERNS } from '@fight-the-landlord/protocol';
import { RoomStartService, START_CANCELLED_WARNING_MESSAGE } from '../src/rooms/rooms.start';
import { RoomsService } from '../src/rooms/rooms.service';
import { CurrencyServiceError } from '../src/currency/currency.client';
import { GameClient } from '../src/gateway/game.client';
import { RobotClient } from '../src/gateway/robot.client';
import { createFakeRedis, asRedis, type FakeRedis } from './helpers/fake-redis';
import { asConfigCache, makeConfigCache, type ConfigCacheStub } from './helpers/config-cache.stub';
import { ReconnectService } from '../src/reconnect/reconnect.service';
import { CHANNELS } from '../src/channels';
import { botsKey } from '../src/rooms/rooms.bots';
import { startAttemptsKey } from '../src/rooms/rooms.seats';
import { gameStartFailuresTotal } from '../src/metrics/room.metrics';
import { exactSeriesValue } from './helpers/metric-readout';

describe('RoomStartService：麻将 sbr 金币场资损闸', () => {
  let redis: FakeRedis;
  let rooms: RoomsService;
  let configCache: ConfigCacheStub;
  let service: RoomStartService;
  let calls: Array<{ pattern: string; data: unknown }>;
  let currency: {
    get: ReturnType<typeof vi.fn>;
    apply: ReturnType<typeof vi.fn>;
    entryFeeSkip: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    redis = createFakeRedis();
    configCache = makeConfigCache();
    rooms = new RoomsService(asRedis(redis), asConfigCache(configCache));
    calls = [];
    const rpcSend = vi.fn((pattern: string, data: unknown) => {
      calls.push({ pattern, data });
      return of({ ok: true, data: {} });
    });
    const proxy = { send: rpcSend } as never;
    currency = {
      get: vi.fn(),
      apply: vi.fn(),
      entryFeeSkip: vi.fn(async () => ({ inserted: true })),
    };
    service = new RoomStartService(
      asRedis(redis) as Redis,
      rooms,
      new GameClient(proxy),
      new RobotClient(proxy),
      currency as never,
      { ensureBots: vi.fn(), afterSettle: vi.fn() } as never,
      new ReconnectService(asRedis(redis)),
      asConfigCache(configCache),
    );
  });

  async function mahjongRoom(code = 'MJ001'): Promise<void> {
    await rooms.create({ mode: 'gold', roomCode: code, gameType: 'mahjong' });
    for (const id of ['u1', 'u2', 'u3', 'u4']) await rooms.join(code, id, 'mahjong');
  }

  /** 血流（xlch）麻将房：4 人全部按房间变体入座。 */
  async function xlchRoom(code = 'XLCH01'): Promise<void> {
    // T18 复审起 REST join 有 xlch 入座闸：先临时开闸把 4 人坐进来；开局用例再自行关闸。
    configCache.mahjongVariantEnabled.mockReturnValue(true);
    await rooms.create({ mode: 'gold', roomCode: code, gameType: 'mahjong', variant: 'xlch' });
    for (const id of ['u1', 'u2', 'u3', 'u4']) await rooms.join(code, id, 'mahjong', 'xlch');
  }

  /** `room.matched` 公告载荷（`match:events` 频道上的 JSON）。 */
  const announced = () =>
    (redis.publish as ReturnType<typeof vi.fn>).mock.calls
      .filter(([channel]) => channel === CHANNELS.matchEvents)
      .map(
        ([, message]) =>
          JSON.parse(String(message)) as { event?: string; gameType?: string; variant?: string },
      )
      .filter((event) => event.event === 'room.matched');

  it('金币场 + sbr(burn48) + 闸关 ⇒ 立即 fatal 取消（一次终局、清票、10007 已取消、归池）', async () => {
    await mahjongRoom();
    configCache.mahjongRules.mockReturnValue({ ...DEFAULT_SBR_RULES });
    configCache.mahjongSbrGoldEnabled.mockReturnValue(false);
    const onSeats = vi.fn(async () => undefined);

    const outcome = await service.startRoomOutcome('MJ001', { strict: false, onSeats });

    expect(outcome).toBe('fatal');
    expect((await rooms.findOne('MJ001'))!.status).toBe('cancelled');
    expect(calls.some((c) => c.pattern === RPC_PATTERNS.gameStart)).toBe(false);
    expect(announced()).toHaveLength(0);
    // 一次即终局：重试预算只记 1，而不是 5。
    expect(redis.strings.get(startAttemptsKey('MJ001'))).toBe('1');
    // 玩家收到 10007「已取消」而不是「正在重试」。
    expect(warnings()).toHaveLength(1);
    expect(warnings()[0]).toMatchObject({
      playerIds: ['u1', 'u2', 'u3', 'u4'],
      code: ErrCode.UPSTREAM_UNAVAILABLE,
      message: START_CANCELLED_WARNING_MESSAGE,
    });
    // 终局取消要清票（与变体关闸 / pdk 预算耗尽的 fatal 同语义）。
    expect(onSeats).toHaveBeenCalledTimes(1);
  });

  it('闸开 ⇒ 正常开局并带麻将规则快照', async () => {
    await mahjongRoom();
    configCache.mahjongRules.mockReturnValue({ ...DEFAULT_SBR_RULES });
    configCache.mahjongSbrGoldEnabled.mockReturnValue(true);

    const outcome = await service.startRoomOutcome('MJ001', { strict: false });

    expect(outcome).toBe('started');
    const start = calls.find((c) => c.pattern === RPC_PATTERNS.gameStart)?.data as {
      gameType?: string;
      rules?: unknown;
    };
    expect(start.gameType).toBe('mahjong');
    expect(start.rules).toEqual(DEFAULT_SBR_RULES);
  });

  it('chengdu(payEach) 金币场不读闸 ⇒ 默认规则正常开局', async () => {
    await mahjongRoom();
    configCache.mahjongRules.mockReturnValue({ ...DEFAULT_CHENGDU_RULES });
    configCache.mahjongSbrGoldEnabled.mockReturnValue(false);

    const outcome = await service.startRoomOutcome('MJ001', { strict: false });

    expect(outcome).toBe('started');
  });

  /**
   * 血流 T16（spec §4.5.4 / D18）：`room.matched` 的第一个生产者 —— `announce` 必须
   * 从房间 meta 取 variant；旧麻将房（Hash 缺 variant）出站归一 `xzdd`（与 `RoomInfo` 同规则）。
   */
  it('T16：room.matched 公告带麻将变体（旧房归一 xzdd）', async () => {
    await mahjongRoom();
    configCache.mahjongRules.mockReturnValue({ ...DEFAULT_CHENGDU_RULES });

    await service.startRoomOutcome('MJ001', { strict: false });

    expect(announced()).toHaveLength(1);
    expect(announced()[0]).toMatchObject({ gameType: 'mahjong', variant: 'xzdd' });
  });

  it('T16：xlch 房的 room.matched 公告带 xlch（从房间 meta 取）', async () => {
    await xlchRoom();
    // T17 起关闸会在开局处拦 xlch；开闸让本用例只看公告装配（前向兼容）。
    configCache.mahjongVariantEnabled.mockReturnValue(true);
    configCache.mahjongRules.mockReturnValue({ ...DEFAULT_CHENGDU_RULES });

    const outcome = await service.startRoomOutcome('XLCH01', { strict: false });

    expect(outcome).toBe('started');
    expect(announced()).toHaveLength(1);
    expect(announced()[0]).toMatchObject({ gameType: 'mahjong', variant: 'xlch' });
  });

  it('T16：非麻将房（斗地主）的公告不带 variant 键（协议：仅麻将载荷合法）', async () => {
    await rooms.create({ mode: 'practice', roomCode: 'DDZ001' });
    for (const id of ['u1', 'u2', 'u3']) await rooms.join('DDZ001', id);

    await service.startRoomOutcome('DDZ001', { strict: true });

    expect(announced()).toHaveLength(1);
    expect(announced()[0]).not.toHaveProperty('variant');
  });

  // ─── T17 / spec §4.5.3 / D6：血流开局闸与 variant 透传 ──────────────────────

  /** `system_warning` 事件（`match:events` 频道）。 */
  const warnings = () =>
    (redis.publish as ReturnType<typeof vi.fn>).mock.calls
      .filter(([channel]) => channel === CHANNELS.matchEvents)
      .map(([, raw]) => JSON.parse(String(raw)) as Record<string, unknown>)
      .filter((e) => e.event === 'system_warning');

  const startPayload = () =>
    calls.find((c) => c.pattern === RPC_PATTERNS.gameStart)?.data as {
      gameType?: string;
      variant?: string;
      rules?: Record<string, unknown>;
    };

  it('T17：xlch 开闸开局 ⇒ game.start 带 variant=xlch；rules 仍为纯规则快照', async () => {
    await xlchRoom();
    configCache.mahjongVariantEnabled.mockReturnValue(true);
    configCache.mahjongRules.mockReturnValue({ ...DEFAULT_CHENGDU_RULES });

    const outcome = await service.startRoomOutcome('XLCH01', { strict: false });

    expect(outcome).toBe('started');
    const start = startPayload();
    expect(start.gameType).toBe('mahjong');
    // spec §4.5.3：variant 作为**独立参数**传给 game.start（不进规则快照）。
    expect(start.variant).toBe('xlch');
    expect(start.rules).toEqual(DEFAULT_CHENGDU_RULES);
    expect(start.rules).not.toHaveProperty('variant');
  });

  it('T17：xzdd 房开局不受 xlch 闸影响 ⇒ game.start 归一 variant=xzdd，rules 仍纯', async () => {
    await mahjongRoom();
    // 变体闸缺省镜像种子：xzdd 开、xlch 关 —— xzdd 路径必须零感知。
    configCache.mahjongVariantEnabled.mockImplementation((v: string) => v === 'xzdd');
    configCache.mahjongRules.mockReturnValue({ ...DEFAULT_CHENGDU_RULES });

    const outcome = await service.startRoomOutcome('MJ001', { strict: false });

    expect(outcome).toBe('started');
    const start = startPayload();
    expect(start.variant).toBe('xzdd');
    expect(start.rules).toEqual(DEFAULT_CHENGDU_RULES);
    expect(start.rules).not.toHaveProperty('variant');
  });

  it('T17：xlch 关闸 ⇒ 开局立即 fatal 取消（一次即终局，不进 5 次重试；10007 已取消 warning）', async () => {
    await xlchRoom();
    configCache.mahjongVariantEnabled.mockReturnValue(false);
    const onSeats = vi.fn(async () => undefined);

    const outcome = await service.startRoomOutcome('XLCH01', { strict: false, onSeats });

    expect(outcome).toBe('fatal');
    expect((await rooms.findOne('XLCH01'))!.status).toBe('cancelled');
    // 关闸期间重试不可能成功 ⇒ 不调 game.start、不 announce。
    expect(calls.some((c) => c.pattern === RPC_PATTERNS.gameStart)).toBe(false);
    expect(announced()).toHaveLength(0);
    // 一次即终局：重试预算只记 1，而不是 5。
    expect(redis.strings.get(startAttemptsKey('XLCH01'))).toBe('1');
    // 玩家收到 10007「已取消」而不是「正在重试」。
    expect(warnings()).toHaveLength(1);
    expect(warnings()[0]).toMatchObject({
      playerIds: ['u1', 'u2', 'u3', 'u4'],
      code: ErrCode.UPSTREAM_UNAVAILABLE,
      message: START_CANCELLED_WARNING_MESSAGE,
    });
    // 终局取消要清票（与 pdk 预算耗尽的 fatal 同语义）。
    expect(onSeats).toHaveBeenCalledTimes(1);
  });

  it('T17：xlch 关闸 fatal ⇒ 归池本房已绑定机器人（闸在 fillBots 之前，不白补）', async () => {
    // T18 复审：入座需开闸（waiting xlch 房关闸 ⇒ 12012）；坐进来之后再关闸跑开局。
    configCache.mahjongVariantEnabled.mockReturnValue(true);
    await rooms.create({ mode: 'gold', roomCode: 'XLCH02', gameType: 'mahjong', variant: 'xlch' });
    await rooms.join('XLCH02', 'u1', 'mahjong', 'xlch');
    configCache.mahjongVariantEnabled.mockReturnValue(false);
    // 模拟上一轮已补位（绑定表是归池的唯一来源）；闸关后本房不再补位、只归池。
    await redis.hset(botsKey('XLCH02'), { 1: 'bot-1', 2: 'bot-2', 3: 'bot-3' });

    const outcome = await service.startRoomOutcome('XLCH02', { strict: false });

    expect(outcome).toBe('fatal');
    expect(
      calls.some((c) => c.pattern === RPC_PATTERNS.robotAcquire),
      '闸在 fillBots 之前 ⇒ 不白补机器人',
    ).toBe(false);
    const releases = calls.filter((c) => c.pattern === RPC_PATTERNS.robotRelease);
    expect(releases).toHaveLength(1);
    expect((releases[0]!.data as { botIds: string[] }).botIds.sort()).toEqual([
      'bot-1',
      'bot-2',
      'bot-3',
    ]);
    expect(redis.hashes.has(botsKey('XLCH02'))).toBe(false);
  });

  it('T17：fatal 的指标标签用真实 game_type=mahjong（修复 failPdkStart 恒 paodekuai），reason=xlch_off', async () => {
    await xlchRoom();
    configCache.mahjongVariantEnabled.mockReturnValue(false);
    const beforeOff =
      (await exactSeriesValue(gameStartFailuresTotal, { game_type: 'mahjong', reason: 'xlch_off' })) ?? 0;
    const beforeCancelled =
      (await exactSeriesValue(gameStartFailuresTotal, { game_type: 'mahjong', reason: 'cancelled' })) ?? 0;
    const beforePdkOff =
      (await exactSeriesValue(gameStartFailuresTotal, { game_type: 'paodekuai', reason: 'xlch_off' })) ?? 0;

    await service.startRoomOutcome('XLCH01', { strict: false });

    expect(
      await exactSeriesValue(gameStartFailuresTotal, { game_type: 'mahjong', reason: 'xlch_off' }),
    ).toBe(beforeOff + 1);
    expect(
      await exactSeriesValue(gameStartFailuresTotal, { game_type: 'mahjong', reason: 'cancelled' }),
    ).toBe(beforeCancelled + 1);
    expect(
      (await exactSeriesValue(gameStartFailuresTotal, { game_type: 'paodekuai', reason: 'xlch_off' })) ?? 0,
      '指标标签必须跟随真实玩法，不能恒 paodekuai',
    ).toBe(beforePdkOff);
  });
  // ─── B4（麻将两变体完整平行配置）：开局链的变体泛化 ─────────────────────────
  // 变体闸对**两个变体**同一套（xzdd 关同样 fatal；总闸不新增 fatal）；
  // 台费费率 / 档位名（免单记账反查）按房间变体取（xlch 不读 xzdd 的表）。

  it('B4：xzdd 变体关 ⇒ 开局 fatal 取消（一次终局、不试 5 次、10007 已取消、归池机器人）', async () => {
    await mahjongRoom('MJ002');
    // 入座后关 xzdd 闸（B3 的 join 闸在关闸时 12012 ⇒ 必须先坐进来）。
    configCache.mahjongVariantEnabled.mockReturnValue(false);
    const onSeats = vi.fn(async () => undefined);

    const outcome = await service.startRoomOutcome('MJ002', { strict: false, onSeats });

    expect(outcome).toBe('fatal');
    expect((await rooms.findOne('MJ002'))!.status).toBe('cancelled');
    expect(calls.some((c) => c.pattern === RPC_PATTERNS.gameStart)).toBe(false);
    // 一次即终局：重试预算只记 1。
    expect(redis.strings.get(startAttemptsKey('MJ002'))).toBe('1');
    expect(warnings()).toHaveLength(1);
    expect(warnings()[0]).toMatchObject({
      code: ErrCode.UPSTREAM_UNAVAILABLE,
      message: START_CANCELLED_WARNING_MESSAGE,
    });
    expect(onSeats, '终局取消要清票（与 xlch 关闸同语义）').toHaveBeenCalledTimes(1);
  });

  it('B4：xzdd 关闸 fatal 的指标 reason=xzdd_off、game_type=mahjong', async () => {
    await mahjongRoom('MJ003');
    configCache.mahjongVariantEnabled.mockReturnValue(false);
    const before =
      (await exactSeriesValue(gameStartFailuresTotal, { game_type: 'mahjong', reason: 'xzdd_off' })) ?? 0;

    await service.startRoomOutcome('MJ003', { strict: false });

    expect(
      await exactSeriesValue(gameStartFailuresTotal, { game_type: 'mahjong', reason: 'xzdd_off' }),
    ).toBe(before + 1);
  });

  it('B4：xlch 金币房台费/档位名按变体读（entryFeePercents 与 baseScoreLevels 都透传 xlch）', async () => {
    await xlchRoom('XLCH03');
    configCache.mahjongRules.mockReturnValue({ ...DEFAULT_CHENGDU_RULES });
    // 15 × 10% ⇒ fee = max(1, floor(1.5)) = 1（该房 baseScore=15）。
    configCache.entryFeePercents.mockReturnValue([{ baseScore: 15, percent: 10 }]);
    // 免单记账（14001）触发 recordEntryFeeSkip → levelNameFor → baseScoreLevels 的变体透传。
    currency.apply.mockRejectedValue(
      new CurrencyServiceError(ErrCode.E_INSUFFICIENT_FUNDS, 'insufficient'),
    );

    const outcome = await service.startRoomOutcome('XLCH03', { strict: false });

    expect(outcome).toBe('started');
    expect(configCache.entryFeePercents).toHaveBeenCalledWith('mahjong', 'xlch');
    expect(configCache.baseScoreLevels).toHaveBeenCalledWith('mahjong', 'xlch');
    expect(currency.entryFeeSkip).toHaveBeenCalledWith(
      expect.objectContaining({ gameType: 'mahjong', reason: 'insufficient_funds' }),
    );
  });

  it('B4：xlch 开局链的 rules/SBR 读取也带变体（mahjongRules/mahjongSbrGoldEnabled 收 xlch）', async () => {
    await xlchRoom('XLCH04');
    // burn48 才会读 SBR 资损闸（chengdu payEach 会短路该 getter）；开闸让开局成功。
    configCache.mahjongRules.mockReturnValue({ ...DEFAULT_SBR_RULES });
    configCache.mahjongSbrGoldEnabled.mockReturnValue(true);

    const outcome = await service.startRoomOutcome('XLCH04', { strict: false });

    expect(outcome).toBe('started');
    expect(configCache.mahjongRules).toHaveBeenCalledWith('xlch');
    expect(configCache.mahjongSbrGoldEnabled, '资损闸按变体读（xlch 不借用 xzdd 的 SBR 开关）').toHaveBeenCalledWith(
      'xlch',
    );
    const start = calls.find((c) => c.pattern === RPC_PATTERNS.gameStart)?.data as {
      variant?: string;
      rules?: unknown;
    };
    expect(start.variant).toBe('xlch');
    expect(start.rules).toEqual(DEFAULT_SBR_RULES);
  });

  it('tdh：关闸 fatal（tdh_off）；开闸开局带 tdh 规则且不触发 SBR 闸', async () => {
    const tdhRules = { ...DEFAULT_CHENGDU_RULES };
    (tdhRules as { preset?: string }).preset = 'tuidaohu';
    // 直接以 service 层建满 4 人（绕过 REST join 闸）
    configCache.mahjongVariantEnabled.mockReturnValue(true);
    const roomCode = 'TDH02';
    await rooms.create({ mode: 'gold', roomCode, gameType: 'mahjong', variant: 'tdh' });
    for (const id of ['u1', 'u2', 'u3', 'u4']) await rooms.join(roomCode, id, 'mahjong', 'tdh');
    configCache.mahjongRules.mockReturnValue(tdhRules);
    configCache.mahjongVariantEnabled.mockReturnValue(false);
    const before =
      (await exactSeriesValue(gameStartFailuresTotal, { game_type: 'mahjong', reason: 'tdh_off' })) ?? 0;
    const off = await service.startRoomOutcome(roomCode, { strict: false });
    expect(off).toBe('fatal');
    expect(
      await exactSeriesValue(gameStartFailuresTotal, { game_type: 'mahjong', reason: 'tdh_off' }),
    ).toBe(before + 1);

    configCache.mahjongVariantEnabled.mockReturnValue(true);
    await rooms.create({ mode: 'gold', roomCode: 'TDH03', gameType: 'mahjong', variant: 'tdh' });
    for (const id of ['u1', 'u2', 'u3', 'u4']) await rooms.join('TDH03', id, 'mahjong', 'tdh');
    configCache.mahjongRules.mockReturnValue(tdhRules);
    const on = await service.startRoomOutcome('TDH03', { strict: false });
    expect(on).toBe('started');
    const start = calls.find((c) => c.pattern === RPC_PATTERNS.gameStart)?.data as { variant?: string; rules?: unknown };
    expect(start.variant).toBe('tdh');
    expect(start.rules).toEqual(tdhRules);
  });

  it('红中变体 S1 硬闸：服务层 create 直接拒绝 12012；开局闸 fatal 且 reason 为 xzdd_hz_off', async () => {
    // 服务层防御：默认桩 mahjongVariantEnabled 对 hz 返回 false
    await expect(
      rooms.create({ mode: 'practice', roomCode: 'HZDENY', gameType: 'mahjong', variant: 'xzdd_hz' }),
    ).rejects.toMatchObject({ code: ErrCode.GAME_UNAVAILABLE });
    expect(redis.hashes.has('room:HZDENY')).toBe(false);

    // 正常建房/入座后关闸 → startRoomOutcome fatal
    configCache.mahjongVariantEnabled.mockReturnValue(true);
    await rooms.create({ mode: 'gold', roomCode: 'HZ01', gameType: 'mahjong', variant: 'xzdd_hz' });
    for (const id of ['u1', 'u2', 'u3', 'u4']) await rooms.join('HZ01', id, 'mahjong', 'xzdd_hz');
    configCache.mahjongVariantEnabled.mockReturnValue(false);
    const outcome = await service.startRoomOutcome('HZ01', { strict: false });
    expect(outcome).toBe('fatal');
    expect((await rooms.findOne('HZ01'))!.status).toBe('cancelled');
    expect(calls.some((c) => c.pattern === RPC_PATTERNS.gameStart)).toBe(false);
  });
});
