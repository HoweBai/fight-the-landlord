import { describe, expect, it } from 'vitest';
import Redis from 'ioredis';
import {
  ADMIN_SESSION_TTL_SECONDS,
  adminSessionIndexKey,
  adminSessionKey,
  adminVersionKey,
  createAdminSession,
  readAdminVersion,
  revokeAdminSession,
  revokeAdminSessions,
} from '../src/admin/admin-session-store';

/**
 * 管理会话存储真实 Redis Lua 契约（第五批 Task 11）：本机/CI 无 Redis 时默认 skip；
 * 设置 `REDIS_CONTRACT_URL=redis://127.0.0.1:6379` 后执行真实 EVAL。
 */
const REDIS_URL = process.env.REDIS_CONTRACT_URL;
const itRedis = REDIS_URL ? it : it.skip;

const uniqueId = (label: string): string =>
  `${label}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

describe('admin-session-store 真实 Redis Lua 契约（opt-in）', () => {
  itRedis('createAdminSession / revokeAdminSessions：原子签发、版本递增、删会话清索引、不影响其他管理员', async () => {
    const redis = new Redis(REDIS_URL as string, { maxRetriesPerRequest: 1 });
    const adminId = uniqueId('contract-admin');
    const otherAdminId = uniqueId('contract-other');
    const j1 = uniqueId('j1');
    const j2 = uniqueId('j2');
    const j3 = uniqueId('j3');
    const j4 = uniqueId('j4');
    const otherJti = uniqueId('other-j');
    try {
      // 初始版本 0
      expect(await readAdminVersion(redis, adminId)).toBe(0);

      // 首次原子签发：版本匹配 ⇒ 1，写会话 JSON + TTL + 索引成员
      expect(
        await createAdminSession(redis, { jti: j1, adminId, role: 'finance', ver: 0 }),
      ).toBe(1);
      const sessionRaw = await redis.get(adminSessionKey(j1));
      expect(sessionRaw).toBe(JSON.stringify({ sub: adminId, role: 'finance' }));
      const sessionTtl = await redis.ttl(adminSessionKey(j1));
      expect(sessionTtl).toBeGreaterThan(0);
      expect(sessionTtl).toBeLessThanOrEqual(ADMIN_SESSION_TTL_SECONDS);
      expect(await redis.smembers(adminSessionIndexKey(adminId))).toContain(j1);
      const indexTtl = await redis.ttl(adminSessionIndexKey(adminId));
      expect(indexTtl).toBeGreaterThan(0);
      expect(indexTtl).toBeLessThanOrEqual(ADMIN_SESSION_TTL_SECONDS);

      // 同管理员第二次签发（同版本）⇒ 1，索引含两个成员
      expect(
        await createAdminSession(redis, { jti: j2, adminId, role: 'finance', ver: 0 }),
      ).toBe(1);
      expect((await redis.smembers(adminSessionIndexKey(adminId))).sort()).toEqual([j1, j2].sort());

      // 版本不匹配 ⇒ 0，不写会话、不入索引
      expect(
        await createAdminSession(redis, { jti: j3, adminId, role: 'finance', ver: 1 }),
      ).toBe(0);
      expect(await redis.exists(adminSessionKey(j3))).toBe(0);
      expect(await redis.smembers(adminSessionIndexKey(adminId))).not.toContain(j3);

      // 另一管理员会话：撤销 admin 后不受影响
      expect(
        await createAdminSession(redis, {
          jti: otherJti,
          adminId: otherAdminId,
          role: 'operator',
          ver: 0,
        }),
      ).toBe(1);

      // 撤销：返回 {索引成员数, 新版本}，删全会话键、清索引、版本递增
      const revoked = await revokeAdminSessions(redis, adminId);
      expect(revoked).toEqual({ removed: 2, version: 1 });
      expect(await redis.exists(adminSessionKey(j1))).toBe(0);
      expect(await redis.exists(adminSessionKey(j2))).toBe(0);
      expect(await redis.exists(adminSessionIndexKey(adminId))).toBe(0);
      expect(await readAdminVersion(redis, adminId)).toBe(1);

      // 其他管理员会话与版本不受影响
      expect(await redis.exists(adminSessionKey(otherJti))).toBe(1);
      expect(await redis.smembers(adminSessionIndexKey(otherAdminId))).toEqual([otherJti]);
      expect(await readAdminVersion(redis, otherAdminId)).toBe(0);

      // 二次撤销：索引已空 ⇒ removed=0，版本继续递增
      expect(await revokeAdminSessions(redis, adminId)).toEqual({ removed: 0, version: 2 });

      // 撤销后旧版本签发必败（0），新版本签发成功（1）
      expect(
        await createAdminSession(redis, { jti: j3, adminId, role: 'finance', ver: 0 }),
      ).toBe(0);
      expect(
        await createAdminSession(redis, { jti: j4, adminId, role: 'finance', ver: 2 }),
      ).toBe(1);
    } finally {
      await redis.del(
        adminSessionKey(j1),
        adminSessionKey(j2),
        adminSessionKey(j3),
        adminSessionKey(j4),
        adminSessionKey(otherJti),
        adminSessionIndexKey(adminId),
        adminSessionIndexKey(otherAdminId),
        adminVersionKey(adminId),
        adminVersionKey(otherAdminId),
      );
      await redis.quit();
    }
  });

  itRedis('版本键解析边界：非法值 -1 fail-closed；前导零按数值比较', async () => {
    const redis = new Redis(REDIS_URL as string, { maxRetriesPerRequest: 1 });
    const invalidAdminId = uniqueId('contract-invalid');
    const leadingZeroAdminId = uniqueId('contract-leading-zero');
    const jtiInvalid = uniqueId('j-invalid');
    const jtiLeading = uniqueId('j-leading');
    const jtiLeadingMismatch = uniqueId('j-leading-mismatch');
    try {
      for (const raw of ['abc', '-1', '1.0', '']) {
        await redis.set(adminVersionKey(invalidAdminId), raw);
        expect(
          await createAdminSession(redis, {
            jti: jtiInvalid,
            adminId: invalidAdminId,
            role: 'viewer',
            ver: 0,
          }),
          `非法版本键 ${JSON.stringify(raw)} ⇒ -1`,
        ).toBe(-1);
        expect(await redis.exists(adminSessionKey(jtiInvalid))).toBe(0);
      }

      // 前导零 '01' 与 expectedVersion=1 数值相等 ⇒ 1；与 0 不等 ⇒ 0
      await redis.set(adminVersionKey(leadingZeroAdminId), '01');
      expect(
        await createAdminSession(redis, {
          jti: jtiLeadingMismatch,
          adminId: leadingZeroAdminId,
          role: 'viewer',
          ver: 0,
        }),
      ).toBe(0);
      expect(
        await createAdminSession(redis, {
          jti: jtiLeading,
          adminId: leadingZeroAdminId,
          role: 'viewer',
          ver: 1,
        }),
      ).toBe(1);
    } finally {
      await redis.del(
        adminSessionKey(jtiInvalid),
        adminSessionKey(jtiLeading),
        adminSessionKey(jtiLeadingMismatch),
        adminSessionIndexKey(invalidAdminId),
        adminSessionIndexKey(leadingZeroAdminId),
        adminVersionKey(invalidAdminId),
        adminVersionKey(leadingZeroAdminId),
      );
      await redis.quit();
    }
  });

  itRedis('revokeAdminSession：只删指定会话并 SREM 索引、不递增版本、重复调用幂等、不影响其他管理员', async () => {
    const redis = new Redis(REDIS_URL as string, { maxRetriesPerRequest: 1 });
    const adminId = uniqueId('contract-single-admin');
    const otherAdminId = uniqueId('contract-single-other');
    const j1 = uniqueId('sj1');
    const j2 = uniqueId('sj2');
    const o1 = uniqueId('so1');
    try {
      expect(await createAdminSession(redis, { jti: j1, adminId, role: 'operator', ver: 0 })).toBe(1);
      expect(await createAdminSession(redis, { jti: j2, adminId, role: 'operator', ver: 0 })).toBe(1);
      expect(
        await createAdminSession(redis, { jti: o1, adminId: otherAdminId, role: 'viewer', ver: 0 }),
      ).toBe(1);

      expect(await revokeAdminSession(redis, j1, adminId)).toEqual({ removed: 1, srem: 1 });
      expect(await redis.exists(adminSessionKey(j1))).toBe(0);
      expect(await redis.exists(adminSessionKey(j2))).toBe(1);
      expect(await redis.smembers(adminSessionIndexKey(adminId))).toEqual([j2]);
      expect(await redis.exists(adminVersionKey(adminId))).toBe(0);
      expect(await redis.exists(adminSessionKey(o1))).toBe(1);
      expect(await redis.smembers(adminSessionIndexKey(otherAdminId))).toEqual([o1]);

      expect(await revokeAdminSession(redis, j1, adminId)).toEqual({ removed: 0, srem: 0 });
      expect(await redis.exists(adminVersionKey(adminId))).toBe(0);
    } finally {
      await redis.del(
        adminSessionKey(j1),
        adminSessionKey(j2),
        adminSessionKey(o1),
        adminSessionIndexKey(adminId),
        adminSessionIndexKey(otherAdminId),
        adminVersionKey(adminId),
        adminVersionKey(otherAdminId),
      );
      await redis.quit();
    }
  });
});
