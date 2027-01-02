/**
 * 注册 pending 主键纯 UUID + grant 侧车 2-key Lua 真实 Redis 契约（opt-in）：
 * 无 Redis 默认 skip；设置 `REDIS_CONTRACT_URL=redis://127.0.0.1:6379` 后执行真实 EVAL。
 */
import { describe, expect, it } from 'vitest';
import Redis from 'ioredis';
import {
  CLEAR_PENDING_REGISTRATION_LUA,
  FREEZE_PENDING_GRANT_LUA,
  NORMALIZE_LEGACY_PENDING_LUA,
  encodePendingGrantSnapshot,
  encodePendingValue,
} from '../src/auth/registration-pending';

const REDIS_URL = process.env.REDIS_CONTRACT_URL;
const itRedis = REDIS_URL ? it : it.skip;
const FIXED_UUID = '11111111-2222-4333-8444-555555555555';

describe('registration-pending 真实 Redis Lua 契约（opt-in）', () => {
  itRedis('2-key FREEZE（主键纯 UUID + 侧车快照保剩余 TTL）与 2-key CLEAR（按主键值删主键+侧车）', async () => {
    const redis = new Redis(REDIS_URL as string, { maxRetriesPerRequest: 1 });
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const mainKey = `register:pending:contract-${suffix}`;
    const grantKey = `register:pending:grant:contract-${suffix}`;
    try {
      const snapshot = encodePendingGrantSnapshot(FIXED_UUID, 100);
      await redis.set(mainKey, FIXED_UUID, 'PX', 600_000);
      await new Promise((r) => setTimeout(r, 5));
      const before = await redis.pttl(mainKey);
      await expect(
        redis.eval(FREEZE_PENDING_GRANT_LUA, 2, mainKey, grantKey, FIXED_UUID, snapshot),
      ).resolves.toBe(1);
      // 主键保持纯 UUID；侧车写入 JSON 且 TTL 保留剩余（不增）
      expect(await redis.get(mainKey)).toBe(FIXED_UUID);
      expect(await redis.get(grantKey)).toBe(snapshot);
      const after = await redis.pttl(mainKey);
      const grantTtl = await redis.pttl(grantKey);
      expect(after).toBeGreaterThan(0);
      expect(after).toBeLessThanOrEqual(before);
      expect(grantTtl).toBeGreaterThan(0);
      expect(grantTtl).toBeLessThanOrEqual(before);

      // 值不匹配 ⇒ 0 且不改侧车
      await expect(
        redis.eval(FREEZE_PENDING_GRANT_LUA, 2, mainKey, grantKey, 'other-uuid', snapshot),
      ).resolves.toBe(0);
      expect(await redis.get(grantKey)).toBe(snapshot);

      // 无 TTL 键 ⇒ 0 不写侧车
      await redis.del(grantKey);
      await redis.set(mainKey, FIXED_UUID);
      await expect(
        redis.eval(FREEZE_PENDING_GRANT_LUA, 2, mainKey, grantKey, FIXED_UUID, snapshot),
      ).resolves.toBe(0);
      expect(await redis.exists(grantKey)).toBe(0);

      // CLEAR：主键值不匹配 ⇒ 0 不删；匹配 ⇒ 同时删主键+侧车
      await redis.set(mainKey, FIXED_UUID, 'PX', 60_000);
      await redis.set(grantKey, snapshot, 'PX', 60_000);
      await expect(
        redis.eval(CLEAR_PENDING_REGISTRATION_LUA, 2, mainKey, grantKey, 'wrong'),
      ).resolves.toBe(0);
      expect(await redis.exists(mainKey)).toBe(1);
      expect(await redis.exists(grantKey)).toBe(1);
      await expect(
        redis.eval(CLEAR_PENDING_REGISTRATION_LUA, 2, mainKey, grantKey, FIXED_UUID),
      ).resolves.toBe(1);
      expect(await redis.exists(mainKey)).toBe(0);
      expect(await redis.exists(grantKey)).toBe(0);
    } finally {
      await redis.del(mainKey, grantKey);
      await redis.quit();
    }
  });

  itRedis('NORMALIZE_LEGACY_PENDING_LUA（先侧车后主键；保留 TTL；grant 0/null/不匹配/无 TTL）', async () => {
    const redis = new Redis(REDIS_URL as string, { maxRetriesPerRequest: 1 });
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const mainKey = `register:pending:legacy-${suffix}`;
    const grantKey = `register:pending:grant:legacy-${suffix}`;
    try {
      const legacy = encodePendingValue(FIXED_UUID, 100);
      const snapshot = encodePendingGrantSnapshot(FIXED_UUID, 100);
      await redis.set(mainKey, legacy, 'PX', 600_000);
      await new Promise((r) => setTimeout(r, 5));
      const before = await redis.pttl(mainKey);
      await expect(
        redis.eval(NORMALIZE_LEGACY_PENDING_LUA, 2, mainKey, grantKey, 'other', FIXED_UUID, snapshot),
      ).resolves.toBe(0);
      await expect(
        redis.eval(NORMALIZE_LEGACY_PENDING_LUA, 2, mainKey, grantKey, legacy, FIXED_UUID, snapshot),
      ).resolves.toBe(1);
      expect(await redis.get(mainKey)).toBe(FIXED_UUID);
      expect(await redis.get(grantKey)).toBe(snapshot);
      const after = await redis.pttl(mainKey);
      const grantTtl = await redis.pttl(grantKey);
      expect(after).toBeGreaterThan(0);
      expect(after).toBeLessThanOrEqual(before);
      expect(grantTtl).toBeGreaterThan(0);
      expect(grantTtl).toBeLessThanOrEqual(before);

      // grant 0：写侧车快照 0
      await redis.del(mainKey, grantKey);
      const legacy0 = encodePendingValue(FIXED_UUID, 0);
      await redis.set(mainKey, legacy0, 'PX', 60_000);
      await expect(
        redis.eval(
          NORMALIZE_LEGACY_PENDING_LUA,
          2,
          mainKey,
          grantKey,
          legacy0,
          FIXED_UUID,
          encodePendingGrantSnapshot(FIXED_UUID, 0),
        ),
      ).resolves.toBe(1);
      expect(await redis.get(grantKey)).toBe(encodePendingGrantSnapshot(FIXED_UUID, 0));

      // grant null：sidecar='' ⇒ 不写侧车
      await redis.del(mainKey, grantKey);
      const legacyNull = encodePendingValue(FIXED_UUID, null);
      await redis.set(mainKey, legacyNull, 'PX', 60_000);
      await expect(
        redis.eval(NORMALIZE_LEGACY_PENDING_LUA, 2, mainKey, grantKey, legacyNull, FIXED_UUID, ''),
      ).resolves.toBe(1);
      expect(await redis.get(mainKey)).toBe(FIXED_UUID);
      expect(await redis.exists(grantKey)).toBe(0);

      // 无 TTL：0 不迁移
      await redis.del(mainKey, grantKey);
      await redis.set(mainKey, legacy);
      await expect(
        redis.eval(NORMALIZE_LEGACY_PENDING_LUA, 2, mainKey, grantKey, legacy, FIXED_UUID, snapshot),
      ).resolves.toBe(0);
      expect(await redis.get(mainKey)).toBe(legacy);
      expect(await redis.exists(grantKey)).toBe(0);
    } finally {
      await redis.del(mainKey, grantKey);
      await redis.quit();
    }
  });
});
