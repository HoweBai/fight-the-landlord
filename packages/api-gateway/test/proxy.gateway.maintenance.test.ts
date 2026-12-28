import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Logger } from '@nestjs/common';
import type { Socket } from 'socket.io';
import { ErrCode } from '@fight-the-landlord/protocol';
import { maintenanceBlockedTotal } from '../src/metrics/maintenance.metrics';
import { clientGateBlockedTotal } from '../src/metrics/client-gate.metrics';
import { createCapturingSink, createRedactingLogger } from '@fight-the-landlord/shared';

const peerSockets: Array<Record<string, any>> = [];
const peerConnectCalls: Array<{ url: string; options: Record<string, unknown> }> = [];

vi.mock('socket.io-client', () => {
  const makePeer = (url: string, options: Record<string, unknown>) => {
    peerConnectCalls.push({ url, options });
    const handlers: Record<string, Array<(...args: unknown[]) => void>> = {};
    const anyHandlers: Array<(event: string, payload: unknown) => void> = [];
    const peer = {
      id: 'peer-1',
      connected: true,
      emitted: [] as Array<[string, unknown]>,
      emit: vi.fn((event: string, data: unknown) => {
        peer.emitted.push([event, data]);
        return true;
      }),
      on: vi.fn((event: string, fn: (...args: unknown[]) => void) => {
        (handlers[event] ??= []).push(fn);
        return peer;
      }),
      onAny: vi.fn((fn: (event: string, payload: unknown) => void) => {
        anyHandlers.push(fn);
        return peer;
      }),
      disconnect: vi.fn(),
      trigger: (event: string, ...args: unknown[]) => {
        for (const fn of handlers[event] ?? []) fn(...args);
        for (const fn of anyHandlers) fn(event, args[0]);
      },
    };
    peerSockets.push(peer);
    return peer;
  };
  return { default: vi.fn(makePeer), io: vi.fn(makePeer) };
});

const { ProxyGateway } = await import('../src/gateway/proxy.gateway');

type SocketDouble = Socket & {
  emitted: Array<[string, unknown]>;
  handlers: Record<string, Array<(...args: unknown[]) => void>>;
  trigger: (event: string, ...args: unknown[]) => void;
};

function makeClient(auth: Record<string, unknown>) {
  const handlers: Record<string, Array<(...args: unknown[]) => void>> = {};
  const client = {
    id: 'client-1',
    data: {},
    handshake: { auth, address: '10.0.0.1' },
    request: {},
    conn: { on: vi.fn() },
    connected: true,
    emitted: [] as Array<[string, unknown]>,
    emit: vi.fn((event: string, data: unknown) => {
      client.emitted.push([event, data]);
      return true;
    }),
    on: vi.fn((event: string, fn: (...args: unknown[]) => void) => {
      (handlers[event] ??= []).push(fn);
      return client;
    }),
    disconnect: vi.fn(),
    handlers,
    trigger: (event: string, ...args: unknown[]) => {
      for (const fn of handlers[event] ?? []) fn(...args);
    },
  };
  return client as unknown as SocketDouble;
}

const lastErrorFrame = (client: SocketDouble) =>
  client.emitted.filter(([type]) => type === 'system.error').at(-1)?.[1] as
    | { version: number; payload: { code: number; message: string } }
    | undefined;

async function count(): Promise<number> {
  const { values } = await maintenanceBlockedTotal.get();
  return values.filter((v) => v.labels.transport === 'ws').reduce((n, v) => n + v.value, 0);
}

async function clientGateCount(): Promise<number> {
  const { values } = await clientGateBlockedTotal.get();
  return values.reduce((n, v) => n + v.value, 0);
}

describe('ProxyGateway 全站维护闸（WS 握手 + 既有连接入局拦截）', () => {
  let gateway: InstanceType<typeof ProxyGateway>;
  let jwt: { verify: ReturnType<typeof vi.fn> };
  let session: { isActive: ReturnType<typeof vi.fn> };
  let redis: Record<string, ReturnType<typeof vi.fn>>;
  let gateAllows: ReturnType<typeof vi.fn>;
  let maintenance: boolean;

  beforeEach(() => {
    vi.clearAllMocks();
    peerSockets.length = 0;
    peerConnectCalls.length = 0;
    maintenanceBlockedTotal.reset();
    clientGateBlockedTotal.reset();
    process.env.INTERNAL_SERVICE_TOKEN = 'internal-secret';
    maintenance = false;
    jwt = { verify: vi.fn().mockReturnValue({ sub: 'user-1', typ: 'access', jti: 'jti-1' }) };
    session = { isActive: vi.fn(async () => true) };
    redis = {
      zremrangebyscore: vi.fn(async () => 0),
      zcard: vi.fn(async () => 0),
      zadd: vi.fn(async () => 1),
      zrem: vi.fn(async () => 1),
      expire: vi.fn(async () => 1),
      eval: vi.fn(async () => 0),
      exists: vi.fn(async () => 0),
    };
    gateAllows = vi.fn(() => true);
    gateway = new ProxyGateway(
      jwt as never,
      session as never,
      redis as never,
      { allows: gateAllows } as never,
      { maintenanceEnabled: () => maintenance } as never,
    );
  });

  afterEach(() => {
    Logger.overrideLogger(new Logger());
  });

  it('维护开 + 有效 token + app 端 ⇒ 10009 断连；不调端闸/验签/session；不增 client_gate', async () => {
    maintenance = true;
    const client = makeClient({ token: 'valid-token', clientPlatform: 'app' });
    await gateway.handleConnection(client);
    const frame = lastErrorFrame(client);
    expect(frame).toEqual({
      version: 0,
      payload: { code: ErrCode.SERVICE_MAINTENANCE, message: '系统维护中，请稍后再试' },
    });
    expect(client.disconnect).toHaveBeenCalledWith(true);
    expect(gateAllows).not.toHaveBeenCalled();
    expect(jwt.verify).not.toHaveBeenCalled();
    expect(session.isActive).not.toHaveBeenCalled();
    expect(peerConnectCalls).toHaveLength(0);
    expect(await count()).toBe(1);
    expect(await clientGateCount(), '维护拒绝不增 client_gate_blocked_total').toBe(0);
  });

  it('双向对照：维护关 + 端闸关 ⇒ 10008；维护开 + 端闸关 ⇒ 10009', async () => {
    maintenance = false;
    gateAllows.mockReturnValue(false);
    const c1 = makeClient({ token: 'valid-token', clientPlatform: 'app' });
    await gateway.handleConnection(c1);
    expect(lastErrorFrame(c1)?.payload.code).toBe(ErrCode.CLIENT_DISABLED);

    maintenance = true;
    const c2 = makeClient({ token: 'valid-token', clientPlatform: 'app' });
    await gateway.handleConnection(c2);
    expect(lastErrorFrame(c2)?.payload.code).toBe(ErrCode.SERVICE_MAINTENANCE);
  });

  it('维护关 ⇒ 正常握手进入下游；随后开启维护：既有连接不断开，game.play 转发，room.match/join 拦截', async () => {
    const client = makeClient({ token: 'valid-token', clientPlatform: 'app' });
    await gateway.handleConnection(client);
    expect(peerSockets).toHaveLength(1);
    const peer = peerSockets[0]!;
    expect(client.disconnect).not.toHaveBeenCalled();

    maintenance = true;
    // 在途动作继续转发
    client.trigger('game.play', { baseVersion: 1, cards: [] }, vi.fn());
    expect(peer.emitted.some(([ev]: [string, unknown]) => ev === 'game.play')).toBe(true);
    // 离房继续转发
    client.trigger('room.leave', {}, vi.fn());
    expect(peer.emitted.some(([ev]: [string, unknown]) => ev === 'room.leave')).toBe(true);
    // 入局动作被拦：不转发、ack 回 10009、计数 +1
    const before = peer.emitted.length;
    const ackMatch = vi.fn();
    client.trigger('room.match', {}, ackMatch);
    expect(ackMatch).toHaveBeenCalledWith({
      code: ErrCode.SERVICE_MAINTENANCE,
      message: '系统维护中，请稍后再试',
      data: null,
    });
    expect(peer.emitted.length).toBe(before);
    for (const type of ['room.match.extend', 'room.unmatch', 'room.join']) {
      const ack = vi.fn();
      client.trigger(type, {}, ack);
      expect(ack).toHaveBeenCalledWith(
        expect.objectContaining({ code: ErrCode.SERVICE_MAINTENANCE }),
      );
    }
    expect(await count()).toBe(4);
    expect(client.disconnect).not.toHaveBeenCalled();
  });

  it('既有连接无 ack 的入局消息 ⇒ 尽力发 system.error{10009} 且不转发；roomSock 未连接窗口也不入队', async () => {
    const client = makeClient({ token: 'valid-token', clientPlatform: 'app' });
    await gateway.handleConnection(client);
    const peer = peerSockets[0]!;
    peer.connected = false; // roomSock 尚未连好的窗口
    const emittedBefore = peer.emitted.length;
    maintenance = true;
    client.trigger('room.match', {});
    const frame = lastErrorFrame(client);
    expect(frame?.payload.code).toBe(ErrCode.SERVICE_MAINTENANCE);
    expect(peer.emitted.length, '被拦截消息不得转发给下游').toBe(emittedBefore);
    const pending = (gateway as unknown as { pendingOutbound: Map<string, unknown[]> }).pendingOutbound;
    expect((pending.get(client.id) ?? []).length, '不得进入 pendingOutbound 队列').toBe(0);
    // 有 ack 的同窗口拦截：ack 回 10009 且不入队
    const ack = vi.fn();
    client.trigger('room.join', {}, ack);
    expect(ack).toHaveBeenCalledWith({
      code: ErrCode.SERVICE_MAINTENANCE,
      message: '系统维护中，请稍后再试',
      data: null,
    });
    expect((pending.get(client.id) ?? []).length).toBe(0);
    expect(peer.emitted.length).toBe(emittedBefore);
  });

  it('WS 维护拒绝 warn 5s 限频采样（计数每次增，warn 只 1 条）', async () => {
    const { sink, records } = createCapturingSink();
    Logger.overrideLogger(createRedactingLogger(sink, { service: 'api-gateway' }));
    maintenance = true;
    for (let i = 0; i < 4; i += 1) {
      const client = makeClient({ token: 'valid-token', clientPlatform: 'app' });
      (client as unknown as { id: string }).id = `client-${i}`;
      await gateway.handleConnection(client);
    }
    expect(await count()).toBe(4);
    const warns = (records as Array<{ level: string; msg?: string; message?: string }>).filter(
      (r) => r.level === 'warn' && JSON.stringify(r).includes('site maintenance blocked'),
    );
    expect(warns.length).toBe(1);
  });
});
