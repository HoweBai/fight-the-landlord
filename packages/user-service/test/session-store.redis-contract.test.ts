import { describe, expect, it } from 'vitest';
import Redis from 'ioredis';
import {
  readSessionVersion,
  revokeAllSessions,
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
});
