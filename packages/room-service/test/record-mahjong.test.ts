import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Logger } from '@nestjs/common';
import type {
  MahjongHuInfo,
  MahjongSettlementResult,
  RecordWriteRequest,
} from '@fight-the-landlord/protocol';
import { WsGateway, type GameEvent } from '../src/gateway/ws.gateway';
import { RoomsService } from '../src/rooms/rooms.service';
import { asRedis, createFakeRedis } from './helpers/fake-redis';
import { asConfigCache, makeConfigCache } from './helpers/config-cache.stub';

/**
 * 血流 T21（设计 spec §4.5.6 / §4.7 / D16）：**麻将记录发送侧**的 variant/huHistory 透传。
 *
 * 判据（B-1：发送侧不能漏 —— 否则 user-service 持久化单测是假绿）：
 *  - 信封 `variant` ⇒ `RecordWriteRequest.variant` 顶层（xzdd 也原样透传）；
 *  - 信封 `seats[].huHistory` ⇒ 请求座位（纯新增字段）；
 *  - **旧信封**（无 variant/huHistory）⇒ 请求**不含**这两个键（xzdd 旧形状零变化）；
 *  - 既有字段（finalHand/melds/discards/lackSuit/isOut/fan/multiplier/delta/dealerSeat）不得丢。
 */

const T0 = 1_700_000_000_000;
const HAND27 = '0'.repeat(27);

type Envelope = Extract<NonNullable<GameEvent['record']>, { gameType: 'mahjong' }>;

const mjResult = (over: Partial<MahjongSettlementResult> = {}): MahjongSettlementResult => ({
  roomCode: 'MJ1',
  gameType: 'mahjong',
  playerCount: 4,
  baseScore: 15,
  winnerSeats: [3],
  variant: 'xlch',
  scoreChanges: [
    { seat: 0, delta: 0 },
    { seat: 1, delta: -30 },
    { seat: 2, delta: -30 },
    { seat: 3, delta: 60 },
  ],
  fanDetails: [],
  events: [],
  burn: [],
  rakeTotal: 0,
  chajiao: [],
  liuju: false,
  huazhuSeats: [],
  endReason: 'threeWinners',
  writtenOff: [],
  ...over,
});

/** 血流多次胡：同一座两条胡牌记录（最后一条 = `hu`/`fan`/`multiplier` 的镜像源）。 */
const HU_FIRST: MahjongHuInfo = {
  seat: 3,
  fromSeat: null,
  tile: { s: 1, r: 5 },
  fan: 3,
  multiplier: 8,
  items: ['自摸', '清一色'],
  selfDraw: true,
};
const HU_SECOND: MahjongHuInfo = {
  seat: 3,
  fromSeat: 1,
  tile: { s: 2, r: 2 },
  fan: 1,
  multiplier: 1,
  items: ['平胡'],
  selfDraw: false,
};

function envelopeSeat(
  seat: number,
  extra: Partial<Envelope['seats'][number]> = {},
): Envelope['seats'][number] {
  return {
    seat,
    playerId: `u${seat + 1}`,
    hand: HAND27,
    melds: [],
    discards: [],
    lackSuit: 0,
    isOut: false,
    delta: 0,
    ...extra,
  };
}

function makeHarness() {
  const redis = createFakeRedis();
  const config = makeConfigCache();
  // 血流房入座闸：4 名真人按 xlch 变体入座（T18 起 REST join 有闸）。
  config.mahjongVariantEnabled.mockReturnValue(true);
  const rooms = new RoomsService(asRedis(redis), asConfigCache(config));
  const recordClient = { write: vi.fn().mockResolvedValue(true) };
  const recordOutbox = {
    enqueue: vi.fn().mockResolvedValue({ status: 'queued' as const, raw: 'raw' }),
    ack: vi.fn().mockResolvedValue(true),
  };
  const settle = { settle: vi.fn().mockResolvedValue(undefined), bindBroadcast: vi.fn() };
  const gateway = new WsGateway(
    asRedis(redis),
    {} as never,
    {} as never,
    rooms,
    { startRoom: vi.fn().mockResolvedValue(true) } as never,
    {} as never,
    { release: vi.fn().mockResolvedValue(1) } as never,
    recordClient as never,
    asConfigCache(config),
    { get: vi.fn(), apply: vi.fn() } as never,
    settle as never,
    { report: vi.fn() } as never,
    { ensureProfiles: vi.fn().mockResolvedValue({ nicknames: new Map(), avatars: new Map() }) } as never,
    recordOutbox as never,
  );
  gateway.server = { to: vi.fn(() => ({ emit: vi.fn() })) } as never;
  return { redis, config, rooms, recordClient, gateway };
}

async function makeXlchRoom(rooms: RoomsService): Promise<void> {
  await rooms.create({ mode: 'random', roomCode: 'MJ1', gameType: 'mahjong', variant: 'xlch' });
  for (const id of ['u1', 'u2', 'u3', 'u4']) await rooms.join('MJ1', id, 'mahjong', 'xlch');
}

describe('血流 T21：麻将记录发送侧 variant/huHistory 透传', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    Logger.overrideLogger(new Logger());
  });

  it('xlch：信封 variant ⇒ 请求顶层；seats[].huHistory ⇒ 座位；既有字段不丢', async () => {
    const { rooms, recordClient, gateway } = makeHarness();
    await makeXlchRoom(rooms);

    const record: Envelope = {
      startedAt: T0,
      gameType: 'mahjong',
      playerCount: 4,
      variant: 'xlch',
      dealerSeat: 2,
      seats: [
        envelopeSeat(0, { huHistory: [] }),
        envelopeSeat(1, { huHistory: [] }),
        envelopeSeat(2, { huHistory: [] }),
        envelopeSeat(3, {
          finalHand: '1'.repeat(27),
          melds: [{ kind: 'peng', tiles: [{ s: 0, r: 1 }, { s: 0, r: 1 }, { s: 0, r: 1 }] }],
          discards: [{ s: 2, r: 9 }],
          lackSuit: 2,
          isOut: false,
          fan: 1,
          multiplier: 1,
          delta: 60,
          huHistory: [HU_FIRST, HU_SECOND],
        }),
      ],
    };

    gateway.onGameEvent({ event: 'game.ended', roomCode: 'MJ1', version: 7, result: mjResult(), record });

    await vi.waitFor(() => expect(recordClient.write).toHaveBeenCalledTimes(1));
    const request = recordClient.write.mock.calls[0]![0] as RecordWriteRequest;

    // 发送侧 B-1 的两个新增透传字段。
    expect(request.variant).toBe('xlch');
    const bySeat = new Map(request.seats.map((s) => [s.seat, s]));
    expect(bySeat.get(3)!.huHistory).toEqual([HU_FIRST, HU_SECOND]);
    expect(bySeat.get(0)!.huHistory).toEqual([]);

    // 既有组装字段不因新增字段而丢。
    expect(request.gameType).toBe('mahjong');
    expect(request.playerCount).toBe(4);
    expect(request.dealerSeat).toBe(2);
    expect(request).not.toHaveProperty('bottomCards');
    expect(bySeat.get(3)).toMatchObject({
      finalHand: '1'.repeat(27),
      melds: [{ kind: 'peng', tiles: [{ s: 0, r: 1 }, { s: 0, r: 1 }, { s: 0, r: 1 }] }],
      discards: [{ s: 2, r: 9 }],
      lackSuit: 2,
      isOut: false,
      fan: 1,
      multiplier: 1,
      delta: 60,
    });
  });

  it('xzdd：信封 variant="xzdd" 原样透传（新记录写 xzdd，不是缺省 NaN）', async () => {
    const { rooms, recordClient, gateway } = makeHarness();
    await makeXlchRoom(rooms);

    gateway.onGameEvent({
      event: 'game.ended',
      roomCode: 'MJ1',
      version: 8,
      // 旧结算不带 variant；真实源 = result.variant ?? req.variant ?? 'xzdd'
      result: mjResult({ variant: undefined }),
      record: {
        startedAt: T0,
        gameType: 'mahjong',
        playerCount: 4,
        variant: 'xzdd',
        dealerSeat: 0,
        seats: [0, 1, 2, 3].map((seat) => envelopeSeat(seat, { huHistory: [] })),
      },
    });

    await vi.waitFor(() => expect(recordClient.write).toHaveBeenCalledTimes(1));
    const request = recordClient.write.mock.calls[0]![0] as RecordWriteRequest;
    expect(request.variant).toBe('xzdd');
  });

  it('旧信封（无 variant/huHistory）⇒ 请求不含这两个键（旧形状零变化）', async () => {
    const { rooms, recordClient, gateway } = makeHarness();
    await makeXlchRoom(rooms);

    gateway.onGameEvent({
      event: 'game.ended',
      roomCode: 'MJ1',
      version: 9,
      result: mjResult({ variant: undefined }),
      record: {
        startedAt: T0,
        gameType: 'mahjong',
        playerCount: 4,
        dealerSeat: 1,
        seats: [
          envelopeSeat(0, { isOut: true, fan: 2, multiplier: 2, delta: 30 }),
          envelopeSeat(1),
          envelopeSeat(2),
          envelopeSeat(3),
        ],
      },
    });

    await vi.waitFor(() => expect(recordClient.write).toHaveBeenCalledTimes(1));
    const request = recordClient.write.mock.calls[0]![0] as RecordWriteRequest;
    expect(request).not.toHaveProperty('variant');
    for (const seat of request.seats) {
      expect(seat).not.toHaveProperty('huHistory');
    }
    // 旧字段 / hu 镜像（fan/multiplier）仍在。
    expect(request.seats.find((s) => s.seat === 0)).toMatchObject({
      isOut: true,
      fan: 2,
      multiplier: 2,
      delta: 30,
    });
  });
});
