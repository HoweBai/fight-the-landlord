import { describe, expect, it } from 'vitest';
import Redis from 'ioredis';
import {
  readSessionVersion,
  revokeAllSessions,
  revokeSessionFamily,
  sessionIndexKey,
  sessionKey,
  sessionVersionKey,
} from '../src/auth/session-store';

/**
 * 真实 Redis Lua 契约（I3）：本机/CI 无 Redis 时默认 skip；设置
 * `REDIS_CONTRACT_URL=redis://127.0.0.1:6379` 后执行真实 EVAL。
 */
const REDIS_URL = process.env.REDIS_CONTRACT_URL;
const itRedis = REDIS_URL ? it : it.skip;

describe('session-store 真实 Redis Lua 契约（opt-in）', () => {
  itRedis('revokeAllSessions：删除索引内全部 session:{jti} + 清索引 + 版本 INCR；非法键行为', async () => {
    const redis = new Redis(REDIS_URL as string, { maxRetriesPerRequest: 1 });
    const userId = `contract-${Date.now()}`;
    try {
      await redis.set(sessionKey('j1'), '1', 'EX', 60);
      await redis.set(sessionKey('j2'), '1', 'EX', 60);
      await redis.set(sessionKey('other'), '1', 'EX', 60);
      await redis.sadd(sessionIndexKey(userId), 'j1', 'j2');
      expect(await readSessionVersion(redis, userId)).toBe(0);

      const res = await revokeAllSessions(redis, userId);
      expect(res).toEqual({ removed: 2, version: 1 });
      expect(await redis.exists(sessionKey('j1'))).toBe(0);
      expect(await redis.exists(sessionKey('j2'))).toBe(0);
      expect(await redis.exists(sessionKey('other'))).toBe(1);
      expect(await redis.exists(sessionIndexKey(userId))).toBe(0);
      expect(await readSessionVersion(redis, userId)).toBe(1);

      // 再次吊销（索引已空）版本继续单调递增
      expect(await revokeAllSessions(redis, userId)).toEqual({ removed: 0, version: 2 });
    } finally {
      await redis.del(sessionKey('other'), sessionVersionKey(userId));
      await redis.quit();
    }
  });

  itRedis('revokeSessionFamily：只删同 sid + 显式 jti，保留异 sid/legacy/其他用户，幂等，版本不变', async () => {
    const redis = new Redis(REDIS_URL as string, { maxRetriesPerRequest: 1 });
    const userId = `contract-family-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const user2 = `${userId}-b`;
    const sid1 = `${userId}-sid1`;
    const sid2 = `${userId}-sid2`;
    const sidX = `${userId}-sidX`;
    const j = (name: string) => `${userId}-${name}`;
    const keys = [
      sessionKey(j('a1')),
      sessionKey(j('a2')),
      sessionKey(j('r2')),
      sessionKey(j('a3')),
      sessionKey(j('r3')),
      sessionKey(j('legacy')),
      sessionKey(j('other')),
      sessionKey(j('x1')),
      sessionKey(j('x2')),
      sessionIndexKey(userId),
      sessionIndexKey(user2),
      sessionVersionKey(userId),
    ];
    try {
      await redis.set(sessionKey(j('a1')), sid1, 'EX', 60);
      await redis.set(sessionKey(j('a2')), sid1, 'EX', 60);
      await redis.set(sessionKey(j('r2')), sid1, 'EX', 60);
      await redis.set(sessionKey(j('a3')), sid2, 'EX', 60);
      await redis.set(sessionKey(j('r3')), sid2, 'EX', 60);
      await redis.set(sessionKey(j('legacy')), '1', 'EX', 60);
      await redis.set(sessionKey(j('other')), sid1, 'EX', 60);
      await redis.set(sessionKey(j('x1')), sidX, 'EX', 60);
      await redis.set(sessionKey(j('x2')), sidX, 'EX', 60);
      await redis.sadd(
        sessionIndexKey(userId),
        j('a1'),
        j('a2'),
        j('r2'),
        j('a3'),
        j('r3'),
        j('legacy'),
        'ghost',
      );

      await expect(
        revokeSessionFamily(redis, userId, sid1, j('a1'), j('r2')),
      ).resolves.toEqual({ removed: 3, srem: 3 });
      for (const name of ['a1', 'a2', 'r2']) {
        expect(await redis.exists(sessionKey(j(name)))).toBe(0);
      }
      for (const name of ['a3', 'r3', 'legacy', 'other']) {
        expect(await redis.exists(sessionKey(j(name)))).toBe(1);
      }
      expect(
        (await redis.smembers(sessionIndexKey(userId))).sort(),
      ).toEqual([j('a3'), 'ghost', j('legacy'), j('r3')].sort());
      expect(await redis.exists(sessionVersionKey(userId))).toBe(0);

      await expect(
        revokeSessionFamily(redis, userId, sid1, j('a1'), j('r2')),
      ).resolves.toEqual({ removed: 0, srem: 0 });

      // 索引缺失：仅显式 jti 被删除
      await expect(
        revokeSessionFamily(redis, user2, sidX, j('x1')),
      ).resolves.toEqual({ removed: 1, srem: 0 });
      expect(await redis.exists(sessionKey(j('x1')))).toBe(0);
      expect(await redis.exists(sessionKey(j('x2')))).toBe(1);
    } finally {
      await redis.del(...keys);
      await redis.quit();
    }
  });
});
