import { describe, expect, it, vi } from 'vitest';
import { ProxyGateway } from '../src/gateway/proxy.gateway';
import { attachWsConnSlot } from '../src/http/rate-limit';

describe('ProxyGateway 优雅停机（spec 2026-10-27 D16）', () => {
  it('SIGTERM 时释放每个连接的 WS 名额并断开', async () => {
    const gw = Object.create(ProxyGateway.prototype) as any;
    gw.logger = { error: vi.fn() };
    gw.redis = { zrem: vi.fn().mockResolvedValue(1) };
    gw.userSockets = new Map();
    gw.socketUsers = new Map();
    gw.kickTimers = new Set();

    const request = {};
    attachWsConnSlot(request, { ip: '203.0.113.7', member: 'm-1' });
    const withSlot = { id: 'c1', request, disconnect: vi.fn() };
    const withoutSlot = { id: 'c2', request: {}, disconnect: vi.fn() };
    gw.clients = new Set([withSlot, withoutSlot]);

    await gw.onApplicationShutdown();

    expect(gw.redis.zrem).toHaveBeenCalledWith('ratelimit:ws-conn:203.0.113.7', 'm-1');
    expect(withSlot.disconnect).toHaveBeenCalledWith(true);
    expect(withoutSlot.disconnect).toHaveBeenCalledWith(true);
    expect(gw.clients.size).toBe(0);
    expect(gw.userSockets.size).toBe(0);
    expect(gw.socketUsers.size).toBe(0);
  });

  it('停机清除未触发的踢线定时器，避免关停后再调 disconnect', async () => {
    vi.useFakeTimers();
    try {
      const gw = Object.create(ProxyGateway.prototype) as any;
      gw.logger = { error: vi.fn() };
      gw.redis = { zrem: vi.fn().mockResolvedValue(1) };
      gw.userSockets = new Map([['u1', new Set([{ id: 'c-timer' }])]]);
      gw.socketUsers = new Map([['c-timer', { userId: 'u1', jti: 'j', ver: 0 }]]);
      const fire = vi.fn();
      const timer = setTimeout(fire, 25);
      gw.kickTimers = new Set([timer]);
      const client = { id: 'c-timer', request: {}, disconnect: vi.fn() };
      gw.clients = new Set([client]);

      await gw.onApplicationShutdown();
      vi.advanceTimersByTime(50);

      expect(fire).not.toHaveBeenCalled();
      expect(client.disconnect).toHaveBeenCalledTimes(1); // 仅停机那次
      expect(gw.kickTimers.size).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('释放失败只记日志，不阻断其它连接关闭', async () => {
    const gw = Object.create(ProxyGateway.prototype) as any;
    gw.logger = { error: vi.fn() };
    gw.redis = { zrem: vi.fn().mockRejectedValue(new Error('redis down')) };
    gw.userSockets = new Map();
    gw.socketUsers = new Map();
    gw.kickTimers = new Set();

    const request = {};
    attachWsConnSlot(request, { ip: '203.0.113.8', member: 'm-2' });
    const client = { id: 'c3', request, disconnect: vi.fn() };
    gw.clients = new Set([client]);

    await expect(gw.onApplicationShutdown()).resolves.toBeUndefined();
    expect(client.disconnect).toHaveBeenCalledWith(true);
    expect(gw.logger.error).toHaveBeenCalled();
  });
});
