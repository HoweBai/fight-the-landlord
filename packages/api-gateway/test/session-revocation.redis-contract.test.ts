import { describe, expect, it, vi } from 'vitest';
import Redis from 'ioredis';
import {
  SESSION_REVOKED_CHANNEL,
  SessionRevocationSubscriber,
} from '../src/gateway/session-revocation.subscriber';

/**
 * 玩家撤销事件 pub/sub 真实 Redis 契约（第五批 Task 11）：本机/CI 无 Redis 时默认 skip；
 * 设置 `REDIS_CONTRACT_URL=redis://127.0.0.1:6379` 后执行真实 SUBSCRIBE / PUBLISH。
 */
const REDIS_URL = process.env.REDIS_CONTRACT_URL;
const itRedis = REDIS_URL ? it : it.skip;

describe('SessionRevocationSubscriber 真实 Redis pub/sub 契约（opt-in）', () => {
  itRedis(
    '独立订阅连接收到另一连接 PUBLISH 的 session:revoked 并回调 kickUserForRevocation（payload 一致）',
    async () => {
      let factoryCalls = 0;
      const factory = (): Redis => {
        factoryCalls += 1;
        return new Redis(REDIS_URL as string, { maxRetriesPerRequest: 1 });
      };
      const publisher = new Redis(REDIS_URL as string, { maxRetriesPerRequest: 1 });
      const proxy = { kickUserForRevocation: vi.fn() };
      const subscriber = new SessionRevocationSubscriber(proxy as never, factory);
      try {
        subscriber.onModuleInit();
        expect(factoryCalls).toBe(1);

        const expected = {
          userId: `contract-u-${Date.now()}`,
          reason: 'password_changed' as const,
          version: 3,
        };
        // 等订阅就绪：pub/sub at-most-once，重试发布直到收到或超时 2s
        const deadline = Date.now() + 2000;
        while (
          proxy.kickUserForRevocation.mock.calls.length === 0 &&
          Date.now() < deadline
        ) {
          await publisher.publish(SESSION_REVOKED_CHANNEL, JSON.stringify(expected));
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        expect(proxy.kickUserForRevocation).toHaveBeenCalled();
        expect(proxy.kickUserForRevocation).toHaveBeenCalledWith(expected);
      } finally {
        subscriber.onApplicationShutdown();
        try {
          await publisher.quit();
        } catch {
          publisher.disconnect();
        }
      }
    },
    15_000,
  );
});
