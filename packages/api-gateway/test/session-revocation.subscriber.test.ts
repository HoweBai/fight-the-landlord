import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  SESSION_REVOCATION_REDIS_FACTORY,
  SESSION_REVOKED_CHANNEL,
  SessionRevocationSubscriber,
  parseSessionRevocationEvent,
} from '../src/gateway/session-revocation.subscriber';

class FakeSubConnection {
  handlers: Record<string, Array<(...args: unknown[]) => void>> = {};
  subscribe = vi.fn(async (_channel: string) => {
    return 1;
  });
  disconnect = vi.fn();

  on(event: string, fn: (...args: unknown[]) => void): this {
    (this.handlers[event] ??= []).push(fn);
    return this;
  }

  emitEvent(event: string, ...args: unknown[]): void {
    for (const fn of this.handlers[event] ?? []) fn(...args);
  }
}

const makeProxy = () => ({ kickUserForRevocation: vi.fn() });

describe('session-revocation.subscriber', () => {
  it('频道字面量 = session:revoked；factory token 常量存在', () => {
    expect(SESSION_REVOKED_CHANNEL).toBe('session:revoked');
    expect(SESSION_REVOCATION_REDIS_FACTORY).toBe('SESSION_REVOCATION_REDIS_FACTORY');
  });

  it('parseSessionRevocationEvent：既有三 reason 合法（含/不含 version）；logout 需 jti 且无 version；非法一律 null', () => {
    expect(parseSessionRevocationEvent(JSON.stringify({ userId: 'u1', reason: 'password_changed', version: 2 }))).toEqual({
      userId: 'u1',
      reason: 'password_changed',
      version: 2,
    });
    expect(parseSessionRevocationEvent(JSON.stringify({ userId: 'u1', reason: 'password_reset', version: 0 }))).toEqual({
      userId: 'u1',
      reason: 'password_reset',
      version: 0,
    });
    expect(parseSessionRevocationEvent(JSON.stringify({ userId: 'u1', reason: 'banned' }))).toEqual({
      userId: 'u1',
      reason: 'banned',
    });
    expect(
      parseSessionRevocationEvent(JSON.stringify({ userId: 'u1', reason: 'logout', jti: 'jti-1' })),
    ).toEqual({
      userId: 'u1',
      reason: 'logout',
      jti: 'jti-1',
    });
    const withSid = parseSessionRevocationEvent(
      JSON.stringify({ userId: 'u1', reason: 'logout', jti: 'jti-1', sid: 'sid-1' }),
    );
    expect(withSid).toEqual({
      userId: 'u1',
      reason: 'logout',
      jti: 'jti-1',
      sid: 'sid-1',
    });
    expect(
      parseSessionRevocationEvent(
        JSON.stringify({ userId: 'u1', reason: 'logout', jti: 'jti-1' }),
      ),
    ).not.toHaveProperty('sid');
    expect(
      parseSessionRevocationEvent(
        JSON.stringify({ userId: 'u1', reason: 'logout', jti: 'jti-1', sid: '1' }),
      ),
    ).toEqual({ userId: 'u1', reason: 'logout', jti: 'jti-1', sid: '1' });
    // 第十二批：设备解绑踢线（无 version/jti/sid）；第十三批可选 at（合理毫秒）
    expect(
      parseSessionRevocationEvent(JSON.stringify({ userId: 'u1', reason: 'device_unbind' })),
    ).toEqual({ userId: 'u1', reason: 'device_unbind' });
    expect(
      parseSessionRevocationEvent(
        JSON.stringify({ userId: 'u1', reason: 'device_unbind', at: 1_700_000_000_000 }),
      ),
    ).toEqual({ userId: 'u1', reason: 'device_unbind', at: 1_700_000_000_000 });
    expect(
      parseSessionRevocationEvent(
        JSON.stringify({ userId: 'u1', reason: 'banned', at: 1_700_000_000_000 }),
      ),
    ).toEqual({ userId: 'u1', reason: 'banned', at: 1_700_000_000_000 });

    const bad = [
      'not-json',
      'null',
      '[]',
      JSON.stringify({ reason: 'banned' }),
      JSON.stringify({ userId: '', reason: 'banned' }),
      JSON.stringify({ userId: 1, reason: 'banned' }),
      JSON.stringify({ userId: 'u1', reason: 'logout' }),
      JSON.stringify({ userId: 'u1', reason: 'logout', jti: '' }),
      JSON.stringify({ userId: 'u1', reason: 'logout', jti: 1 }),
      JSON.stringify({ userId: 'u1', reason: 'logout', jti: 'jti-1', version: 1 }),
      JSON.stringify({ userId: 'u1', reason: 'logout', jti: 'jti-1', sid: '' }),
      JSON.stringify({ userId: 'u1', reason: 'logout', jti: 'jti-1', sid: 1 }),
      JSON.stringify({ userId: 'u1', reason: 'logout', jti: 'jti-1', sid: null }),
      JSON.stringify({ userId: 'u1', reason: 'password_changed', jti: 'jti-1' }),
      JSON.stringify({ userId: 'u1', reason: 'password_changed', version: 1, sid: 'sid-1' }),
      JSON.stringify({ userId: 'u1', reason: 'banned', sid: 'sid-1' }),
      JSON.stringify({ userId: 'u1', reason: 'other', jti: 'jti-1' }),
      JSON.stringify({ userId: 'u1', reason: 'banned', version: -1 }),
      JSON.stringify({ userId: 'u1', reason: 'banned', version: 1.5 }),
      JSON.stringify({ userId: 'u1', reason: 'banned', version: '1' }),
      JSON.stringify({ userId: 'u1', reason: 'banned', version: 9007199254740992 }),
      JSON.stringify({ userId: 'u1', reason: 'device_unbind', version: 0 }),
      JSON.stringify({ userId: 'u1', reason: 'device_unbind', version: 1.5 }),
      JSON.stringify({ userId: 'u1', reason: 'device_unbind', version: '1' }),
      JSON.stringify({ userId: 'u1', reason: 'device_unbind', jti: 'jti-1' }),
      JSON.stringify({ userId: 'u1', reason: 'device_unbind', sid: 'sid-1' }),
      JSON.stringify({ userId: '', reason: 'device_unbind' }),
      JSON.stringify({ reason: 'device_unbind' }),
      // 第十三批 at 校验：仅 banned/device_unbind 允许；合理毫秒（≥1e12 安全整数）
      JSON.stringify({ userId: 'u1', reason: 'banned', at: 0 }),
      JSON.stringify({ userId: 'u1', reason: 'banned', at: 1_700_000_000 }),
      JSON.stringify({ userId: 'u1', reason: 'banned', at: -1 }),
      JSON.stringify({ userId: 'u1', reason: 'banned', at: 1.5 }),
      JSON.stringify({ userId: 'u1', reason: 'banned', at: '1700000000000' }),
      JSON.stringify({ userId: 'u1', reason: 'banned', at: 9007199254740992 }),
      JSON.stringify({ userId: 'u1', reason: 'device_unbind', at: 0 }),
      JSON.stringify({ userId: 'u1', reason: 'device_unbind', at: 1_700_000_000 }),
      JSON.stringify({ userId: 'u1', reason: 'password_changed', version: 1, at: 1_700_000_000_000 }),
      JSON.stringify({ userId: 'u1', reason: 'password_reset', version: 1, at: 1_700_000_000_000 }),
      JSON.stringify({ userId: 'u1', reason: 'logout', jti: 'jti-1', at: 1_700_000_000_000 }),
      JSON.stringify({ userId: 'u1', reason: 'device_unbind', version: 0, at: 1_700_000_000_000 }),
    ];
    for (const raw of bad) expect(parseSessionRevocationEvent(raw), raw).toBeNull();
  });

  it('独立连接：factory 创建连接、订阅频道；合法消息调 proxy.kickUserForRevocation；ready 重订', async () => {
    const conn = new FakeSubConnection();
    const factory = vi.fn(() => conn as never);
    const proxy = makeProxy();
    const sub = new SessionRevocationSubscriber(proxy as never, factory as never);

    sub.onModuleInit();
    expect(factory).toHaveBeenCalledTimes(1);
    expect(conn.subscribe).toHaveBeenCalledWith('session:revoked');

    const event = { userId: 'u1', reason: 'password_changed', version: 3 };
    conn.emitEvent('message', 'session:revoked', JSON.stringify(event));
    expect(proxy.kickUserForRevocation).toHaveBeenCalledWith(event);

    // 第七批 + 第八批：合法 logout 事件（含/不含 sid）通过解析并调 proxy
    proxy.kickUserForRevocation.mockClear();
    const logoutEvent = { userId: 'u1', reason: 'logout', jti: 'jti-1' };
    conn.emitEvent('message', 'session:revoked', JSON.stringify(logoutEvent));
    expect(proxy.kickUserForRevocation).toHaveBeenCalledWith(logoutEvent);

    proxy.kickUserForRevocation.mockClear();
    const logoutWithSid = { userId: 'u1', reason: 'logout', jti: 'jti-1', sid: 'sid-1' };
    conn.emitEvent('message', 'session:revoked', JSON.stringify(logoutWithSid));
    expect(proxy.kickUserForRevocation).toHaveBeenCalledWith(logoutWithSid);

    // 第十二批：device_unbind 事件分发；第十三批：at 透传
    proxy.kickUserForRevocation.mockClear();
    const unbindEvent = { userId: 'u1', reason: 'device_unbind' };
    conn.emitEvent('message', 'session:revoked', JSON.stringify(unbindEvent));
    expect(proxy.kickUserForRevocation).toHaveBeenCalledWith(unbindEvent);

    proxy.kickUserForRevocation.mockClear();
    const unbindAtEvent = { userId: 'u1', reason: 'device_unbind', at: 1_700_000_000_000 };
    conn.emitEvent('message', 'session:revoked', JSON.stringify(unbindAtEvent));
    expect(proxy.kickUserForRevocation).toHaveBeenCalledWith(unbindAtEvent);

    proxy.kickUserForRevocation.mockClear();
    const bannedAtEvent = { userId: 'u1', reason: 'banned', at: 1_700_000_000_000 };
    conn.emitEvent('message', 'session:revoked', JSON.stringify(bannedAtEvent));
    expect(proxy.kickUserForRevocation).toHaveBeenCalledWith(bannedAtEvent);

    // 缺 jti 的 logout 被忽略并 warn
    proxy.kickUserForRevocation.mockClear();
    conn.emitEvent('message', 'session:revoked', JSON.stringify({ userId: 'u1', reason: 'logout' }));
    expect(proxy.kickUserForRevocation).not.toHaveBeenCalled();

    // 非固定频道忽略
    proxy.kickUserForRevocation.mockClear();
    conn.emitEvent('message', 'other:channel', JSON.stringify(event));
    expect(proxy.kickUserForRevocation).not.toHaveBeenCalled();

    // ready ⇒ 幂等重订
    conn.subscribe.mockClear();
    conn.emitEvent('ready');
    expect(conn.subscribe).toHaveBeenCalledWith('session:revoked');
  });

  it('非法消息只 warn 不调用 proxy；回调抛错不炸事件循环；error/subscribe 失败只 warn', async () => {
    const conn = new FakeSubConnection();
    const proxy = makeProxy();
    const logger = { warn: vi.fn(), error: vi.fn() };
    const sub = new SessionRevocationSubscriber(proxy as never, (() => conn) as never);
    (sub as unknown as { logger: typeof logger }).logger = logger;

    conn.subscribe.mockRejectedValueOnce(new Error('subscribe down'));
    sub.onModuleInit();
    await Promise.resolve();
    await Promise.resolve();

    conn.emitEvent('message', 'session:revoked', 'bad-json');
    expect(proxy.kickUserForRevocation).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalled();

    proxy.kickUserForRevocation.mockImplementationOnce(() => {
      throw new Error('kick boom');
    });
    conn.emitEvent('message', 'session:revoked', JSON.stringify({ userId: 'u1', reason: 'banned' }));
    expect(logger.error).toHaveBeenCalled();

    conn.emitEvent('error', new Error('redis error'));
    expect(logger.error).toHaveBeenCalled();
  });

  it('shutdown 后不再处理迟到消息并关闭连接', async () => {
    const conn = new FakeSubConnection();
    const proxy = makeProxy();
    const sub = new SessionRevocationSubscriber(proxy as never, (() => conn) as never);
    sub.onModuleInit();

    sub.onApplicationShutdown();
    expect(conn.disconnect).toHaveBeenCalledTimes(1);

    conn.emitEvent('message', 'session:revoked', JSON.stringify({ userId: 'u1', reason: 'banned' }));
    expect(proxy.kickUserForRevocation).not.toHaveBeenCalled();
  });

  it('多副本：同一事件广播到两个订阅者，各自调用本实例 proxy（互不干扰）', () => {
    const connA = new FakeSubConnection();
    const connB = new FakeSubConnection();
    const proxyA = makeProxy();
    const proxyB = makeProxy();
    const subA = new SessionRevocationSubscriber(proxyA as never, (() => connA) as never);
    const subB = new SessionRevocationSubscriber(proxyB as never, (() => connB) as never);
    subA.onModuleInit();
    subB.onModuleInit();

    const raw = JSON.stringify({ userId: 'u1', reason: 'password_changed', version: 1 });
    connA.emitEvent('message', 'session:revoked', raw);
    connB.emitEvent('message', 'session:revoked', raw);

    expect(proxyA.kickUserForRevocation).toHaveBeenCalledWith({
      userId: 'u1',
      reason: 'password_changed',
      version: 1,
    });
    expect(proxyB.kickUserForRevocation).toHaveBeenCalledWith({
      userId: 'u1',
      reason: 'password_changed',
      version: 1,
    });

    // 第七批：logout 事件同样广播到两个副本，各自只调本实例 proxy
    proxyA.kickUserForRevocation.mockClear();
    proxyB.kickUserForRevocation.mockClear();
    const logoutRaw = JSON.stringify({ userId: 'u1', reason: 'logout', jti: 'jti-1' });
    connA.emitEvent('message', 'session:revoked', logoutRaw);
    connB.emitEvent('message', 'session:revoked', logoutRaw);
    expect(proxyA.kickUserForRevocation).toHaveBeenCalledWith({
      userId: 'u1',
      reason: 'logout',
      jti: 'jti-1',
    });
    expect(proxyB.kickUserForRevocation).toHaveBeenCalledWith({
      userId: 'u1',
      reason: 'logout',
      jti: 'jti-1',
    });

    proxyA.kickUserForRevocation.mockClear();
    proxyB.kickUserForRevocation.mockClear();
    const logoutSidRaw = JSON.stringify({
      userId: 'u1',
      reason: 'logout',
      jti: 'jti-1',
      sid: 'sid-1',
    });
    connA.emitEvent('message', 'session:revoked', logoutSidRaw);
    connB.emitEvent('message', 'session:revoked', logoutSidRaw);
    expect(proxyA.kickUserForRevocation).toHaveBeenCalledWith({
      userId: 'u1',
      reason: 'logout',
      jti: 'jti-1',
      sid: 'sid-1',
    });
    expect(proxyB.kickUserForRevocation).toHaveBeenCalledWith({
      userId: 'u1',
      reason: 'logout',
      jti: 'jti-1',
      sid: 'sid-1',
    });
  });

  it('源码闸：不用共享 REDIS（不 import REDIS/不 @Inject(REDIS)），使用独立 new Redis/factory', () => {
    const src = readFileSync(
      resolve(__dirname, '../src/gateway/session-revocation.subscriber.ts'),
      'utf8',
    );
    expect(src).not.toMatch(/import\s*\{[^}]*\bREDIS\b[^}]*\}\s*from\s*['"]\.\/session\.guard['"]/);
    expect(src).not.toContain('@Inject(REDIS)');
    expect(src).toContain('new Redis(');
    expect(src).toContain('SESSION_REVOCATION_REDIS_FACTORY');
  });
});
