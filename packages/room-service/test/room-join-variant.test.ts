/**
 * 血流成河 T16 / spec §4.5.4 / D6 / D18：WS `room.join` 的 variant 校验与 xlch 关闸。
 *
 * 三条判据（与 REST join 同款语义，全部在**登记投递/清票/入座之前**）：
 *  - 变体相等校验：双方归一 `xzdd`（旧房 Hash 缺 variant / 旧客户端缺 variant）；
 *    xlch 房缺/错 variant ⇒ `12012`；
 *  - xlch + 关闸（`game.mahjong.xlch.enabled=false`）+ `room.status==='waiting'` ⇒ `12012`；
 *  - 进行中的 `playing` 房**不拦**（关闸不打断在途局 —— 断线回来的玩家照常回桌）。
 *
 * `room.state_update` 的 meta 同时带 variant（麻将房归一 `xzdd`；非麻将不出现该键）。
 */
import 'reflect-metadata';
import { describe, it, expect } from 'vitest';
import type { Socket } from 'socket.io';
import { ErrCode } from '@fight-the-landlord/protocol';
import { C, makeDeps, makeSocket, route } from './helpers/router-deps';
import { seat } from './helpers/room-fixture';

/** 麻将房夹具：默认 xlch + waiting（要别的形态用 `over`）。 */
const mahjongRoom = (over: Record<string, unknown> = {}) => ({
  code: 'ROOM1',
  mode: 'random' as const,
  players: [seat('alice', 0)],
  maxPlayers: 4,
  status: 'waiting' as const,
  baseScore: 15,
  createdAt: Date.now(),
  timeoutAt: Date.now() + 30_000,
  gameType: 'mahjong' as const,
  variant: 'xlch' as const,
  ...over,
});

const sock = (): Socket => makeSocket('alice') as unknown as Socket;

describe('WS room.join 的 variant 校验（血流 T16 / D18）', () => {
  it('xlch 房 + 客户端缺 variant ⇒ 12012，且不 join socket / 不 touch / 不清票', async () => {
    const { deps, rooms, reconnect, match } = makeDeps();
    rooms.findOne.mockResolvedValue(mahjongRoom());

    const socket = sock();
    const ack = await route(deps, socket, C('room.join', { roomCode: 'ROOM1', gameType: 'mahjong' }));

    expect(ack.code).toBe(ErrCode.GAME_UNAVAILABLE);
    expect(socket.join).not.toHaveBeenCalled();
    expect(reconnect.touch).not.toHaveBeenCalled();
    expect(match.cancelQueue).not.toHaveBeenCalled();
  });

  it('xlch 房 + 客户端 xzdd ⇒ 12012（错变体同样在占座/清票之前拒绝）', async () => {
    const { deps, rooms, reconnect, match } = makeDeps();
    rooms.findOne.mockResolvedValue(mahjongRoom());

    const socket = sock();
    const ack = await route(
      deps,
      socket,
      C('room.join', { roomCode: 'ROOM1', gameType: 'mahjong', variant: 'xzdd' }),
    );

    expect(ack.code).toBe(ErrCode.GAME_UNAVAILABLE);
    expect(socket.join).not.toHaveBeenCalled();
    expect(reconnect.touch).not.toHaveBeenCalled();
    expect(match.cancelQueue).not.toHaveBeenCalled();
  });

  it('xzdd 房（旧 Hash 缺 variant）+ 旧客户端（缺 variant）⇒ 放行（零变化）', async () => {
    const { deps, rooms } = makeDeps();
    rooms.findOne.mockResolvedValue(mahjongRoom({ variant: undefined }));

    const ack = await route(deps, sock(), C('room.join', { roomCode: 'ROOM1', gameType: 'mahjong' }));

    expect(ack.code).toBe(ErrCode.OK);
  });

  it('xzdd 房 + 新客户端显式 xzdd ⇒ 放行', async () => {
    const { deps, rooms } = makeDeps();
    rooms.findOne.mockResolvedValue(mahjongRoom({ variant: 'xzdd' }));

    const ack = await route(
      deps,
      sock(),
      C('room.join', { roomCode: 'ROOM1', gameType: 'mahjong', variant: 'xzdd' }),
    );

    expect(ack.code).toBe(ErrCode.OK);
  });
});

describe('WS room.join 的 xlch 关闸（血流 T16 / D6）', () => {
  it('xlch + 关闸 + waiting 房 ⇒ 12012（血流成河暂未开放），不入座/不清票', async () => {
    const { deps, rooms, reconnect, match, roomStateEvents, seatEvents } = makeDeps();
    expect(deps.configCache.mahjongVariantEnabled('xlch')).toBe(false); // 缺省关闸（暗上线）
    rooms.findOne.mockResolvedValue(mahjongRoom());

    const socket = sock();
    const ack = await route(
      deps,
      socket,
      C('room.join', { roomCode: 'ROOM1', gameType: 'mahjong', variant: 'xlch' }),
    );

    expect(ack).toMatchObject({ code: ErrCode.GAME_UNAVAILABLE, message: '血流成河暂未开放' });
    expect(socket.join).not.toHaveBeenCalled();
    expect(reconnect.touch).not.toHaveBeenCalled();
    expect(match.cancelQueue).not.toHaveBeenCalled();
    expect(roomStateEvents).toHaveLength(0);
    expect(seatEvents).toHaveLength(0);
  });

  it('xlch + 关闸 + **playing** 房 ⇒ 放行（关闸不打断在途局）', async () => {
    const { deps, rooms } = makeDeps();
    rooms.findOne.mockResolvedValue(mahjongRoom({ status: 'playing' }));

    const ack = await route(
      deps,
      sock(),
      C('room.join', { roomCode: 'ROOM1', gameType: 'mahjong', variant: 'xlch' }),
    );

    expect(ack.code).toBe(ErrCode.OK);
  });

  it('xlch + 开闸 + waiting 房 ⇒ 放行', async () => {
    const { deps, rooms, configCache } = makeDeps();
    configCache.mahjongVariantEnabled.mockReturnValue(true);
    rooms.findOne.mockResolvedValue(mahjongRoom());

    const ack = await route(
      deps,
      sock(),
      C('room.join', { roomCode: 'ROOM1', gameType: 'mahjong', variant: 'xlch' }),
    );

    expect(ack.code).toBe(ErrCode.OK);
  });
});

describe('room.state_update 的 variant（血流 T16 / §4.5.4）', () => {
  it('入座广播的 meta 带麻将变体（xlch）', async () => {
    const { deps, rooms, configCache, roomStateEvents } = makeDeps();
    configCache.mahjongVariantEnabled.mockReturnValue(true);
    rooms.findOne.mockResolvedValue(mahjongRoom());

    await route(deps, sock(), C('room.join', { roomCode: 'ROOM1', gameType: 'mahjong', variant: 'xlch' }));

    expect(roomStateEvents).toHaveLength(1);
    expect(roomStateEvents[0]).toMatchObject({
      roomCode: 'ROOM1',
      gameType: 'mahjong',
      variant: 'xlch',
    });
  });

  it('旧麻将房（Hash 缺 variant）入座广播归一 xzdd', async () => {
    const { deps, rooms, roomStateEvents } = makeDeps();
    rooms.findOne.mockResolvedValue(mahjongRoom({ variant: undefined }));

    await route(deps, sock(), C('room.join', { roomCode: 'ROOM1', gameType: 'mahjong' }));

    expect(roomStateEvents[0]).toMatchObject({ variant: 'xzdd' });
  });

  it('非麻将房入座广播**不出现** variant 键（协议：variant 仅麻将载荷合法）', async () => {
    const { deps, rooms, roomStateEvents } = makeDeps();
    rooms.findOne.mockResolvedValue(
      mahjongRoom({ gameType: 'doudizhu', variant: undefined, maxPlayers: 3 }),
    );

    await route(deps, sock(), C('room.join', { roomCode: 'ROOM1' }));

    expect(roomStateEvents).toHaveLength(1);
    expect(roomStateEvents[0]).not.toHaveProperty('variant');
  });

  it('离座广播同样带 variant（麻将 xlch 房）', async () => {
    const { deps, rooms, roomStateEvents } = makeDeps();
    rooms.findOne.mockResolvedValue(mahjongRoom());

    await route(deps, sock(), C('room.leave', { roomCode: 'ROOM1' }));

    expect(roomStateEvents).toHaveLength(1);
    expect(roomStateEvents[0]).toMatchObject({ roomCode: 'ROOM1', variant: 'xlch' });
  });
});
