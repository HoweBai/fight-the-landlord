/**
 * 注册 pending grant 冻结 Lua 真实 Redis 契约（opt-in）：无 Redis 默认 skip；
 * 设置 `REDIS_CONTRACT_URL=redis://127.0.0.1:6379` 后执行真实 EVAL。
 */
import { describe, expect, it } from 'vitest';
import Redis from 'ioredis';
import {
  COMPARE_AND_DELETE_LUA,
  FREEZE_PENDING_GRANT_LUA,
  encodePendingValue,
} from '../src/auth/registration-pending';

const REDIS_URL = process.env.REDIS_CONTRACT_URL;
const itRedis = REDIS_URL ? it : it.skip;
const FIXED_UUID = '11111111-2222-4333-8444-555555555555';

describe('registration-pending 真实 Redis Lua 契约（opt-in）', () => {
  itRedis('FREEZE_PENDING_GRANT_LUA：匹配且 TTL>0 冻结保剩余 TTL；不匹配/无 TTL ⇒ 0；legacy 兼容', async () => {
    const redis = new Redis(REDIS_URL as string, { maxRetriesPerRequest: 1 });
    const key = `register:pending:contract-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    try {
      const initial = encodePendingValue(FIXED_UUID, null);
      const frozen = encodePendingValue(FIXED_UUID, 100);
      await redis.set(key, initial, 'PX', 600_000);
      await new Promise((r) => setTimeout(r, 5));
      const before = await redis.pttl(key);
      await expect(
        redis.eval(FREEZE_PENDING_GRANT_LUA, 1, key, initial, frozen),
      ).resolves.toBe(1);
      expect(await redis.get(key)).toBe(frozen);
      const after = await redis.pttl(key);
      expect(after).toBeGreaterThan(0);
      expect(after).toBeLessThanOrEqual(before);

      // 值不匹配 ⇒ 0 且不改
      await expect(
        redis.eval(FREEZE_PENDING_GRANT_LUA, 1, key, initial, frozen),
      ).resolves.toBe(0);
      expect(await redis.get(key)).toBe(frozen);

      // legacy 纯 UUID → JSON 冻结
      await redis.set(key, FIXED_UUID, 'PX', 60_000);
      await expect(
        redis.eval(FREEZE_PENDING_GRANT_LUA, 1, key, FIXED_UUID, frozen),
      ).resolves.toBe(1);
      expect(await redis.get(key)).toBe(frozen);

      // 无 TTL 键 ⇒ 0 不改
      await redis.set(key, initial);
      await expect(
        redis.eval(FREEZE_PENDING_GRANT_LUA, 1, key, initial, frozen),
      ).resolves.toBe(0);
      expect(await redis.get(key)).toBe(initial);

      // 按值删除（JSON/不匹配）
      await redis.set(key, frozen, 'PX', 60_000);
      await expect(redis.eval(COMPARE_AND_DELETE_LUA, 1, key, initial)).resolves.toBe(0);
      expect(await redis.exists(key)).toBe(1);
      await expect(redis.eval(COMPARE_AND_DELETE_LUA, 1, key, frozen)).resolves.toBe(1);
      expect(await redis.exists(key)).toBe(0);
    } finally {
      await redis.del(key);
      await redis.quit();
    }
  });
});
