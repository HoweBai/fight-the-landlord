import { describe, expect, it } from 'vitest';
import Redis from 'ioredis';
import {
  ISSUE_SESSION_PAIR_LUA,
  issueSessionPair,
  readSessionVersion,
  revokeAllSessions,
  revokeSessionFamily,
  rotateSession,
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

describe('session-store 真实 Redis Lua 契约：rotateSession（第十批，opt-in）', () => {
  itRedis('rotate 真实 Lua：成功/重放/版本失配清理/坏版本/坏索引/legacy/revokeAll 前后/族撤销前后', async () => {
    const redis = new Redis(REDIS_URL as string, { maxRetriesPerRequest: 1 });
    const tag = `contract-rotate-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const keys: string[] = [];
    const cleanup = (k: string) => {
      keys.push(k);
      return k;
    };
    try {
      const mk = (suffix: string) => {
        const userId = `${tag}-${suffix}`;
        const sid = `${userId}-sid`;
        const jti = (n: string) => `${userId}-${n}`;
        const sk = (n: string) => cleanup(sessionKey(jti(n)));
        const ik = cleanup(sessionIndexKey(userId));
        const vk = cleanup(sessionVersionKey(userId));
        return { userId, sid, jti, sk, ik, vk };
      };
      const rotateParams = (u: ReturnType<typeof mk>, oldJti: string, newA: string, newR: string, sid = u.sid, expectedVersion = 0) => ({
        userId: u.userId,
        oldRefreshJti: oldJti,
        expectedVersion,
        newAccessJti: newA,
        newRefreshJti: newR,
        sessionValue: sid,
        accessTtl: 7200,
        refreshTtl: 604800,
        indexTtl: 604800,
      });

      // 1) 成功轮换 + 重放
      const u1 = mk('ok');
      await redis.set(u1.sk('a1'), u1.sid, 'EX', 60);
      await redis.set(u1.sk('r1'), u1.sid, 'EX', 60);
      await redis.sadd(u1.ik, u1.jti('a1'), u1.jti('r1'));
      await expect(rotateSession(redis, rotateParams(u1, u1.jti('r1'), u1.jti('a2'), u1.jti('r2')))).resolves.toBe('ok');
      expect(await redis.exists(u1.sk('a1'))).toBe(1);
      expect(await redis.exists(u1.sk('r1'))).toBe(0);
      expect(await redis.get(u1.sk('a2'))).toBe(u1.sid);
      expect(await redis.get(u1.sk('r2'))).toBe(u1.sid);
      expect(await redis.ttl(u1.sk('a2'))).toBeGreaterThan(7100);
      expect(await redis.ttl(u1.sk('r2'))).toBeGreaterThan(604000);
      expect((await redis.smembers(u1.ik)).sort()).toEqual(
        [u1.jti('a1'), u1.jti('a2'), u1.jti('r2')].sort(),
      );
      expect(await redis.ttl(u1.ik)).toBeGreaterThan(604000);
      expect(await redis.exists(u1.vk)).toBe(0);
      await expect(
        rotateSession(redis, rotateParams(u1, u1.jti('r1'), u1.jti('x1'), u1.jti('x2'))),
      ).resolves.toBe('expired');
      expect(await redis.exists(u1.sk('x1'))).toBe(0);
      expect(await redis.exists(u1.sk('x2'))).toBe(0);

      // 2) 版本失配 ⇒ 清理旧 refresh+SREM、无新键、版本键不变
      await redis.set(u1.vk, '1');
      await expect(
        rotateSession(redis, rotateParams(u1, u1.jti('r2'), u1.jti('x1'), u1.jti('x2'), u1.sid, 0)),
      ).resolves.toBe('expired');
      expect(await redis.exists(u1.sk('r2'))).toBe(0);
      expect(await redis.exists(u1.sk('a2'))).toBe(1);
      expect(await redis.exists(u1.sk('x1'))).toBe(0);
      expect(await redis.sismember(u1.ik, u1.jti('r2'))).toBe(0);
      expect(await redis.get(u1.vk)).toBe('1');

      // 3) 坏版本值 ⇒ invalid-version 且不改键
      const u2 = mk('badver');
      await redis.set(u2.sk('r1'), u2.sid, 'EX', 60);
      await redis.set(u2.vk, 'abc');
      await redis.sadd(u2.ik, u2.jti('r1'));
      await expect(
        rotateSession(redis, rotateParams(u2, u2.jti('r1'), u2.jti('a2'), u2.jti('r2'))),
      ).rejects.toThrow(/invalid session version/);
      expect(await redis.exists(u2.sk('r1'))).toBe(1);
      expect(await redis.exists(u2.sk('a2'))).toBe(0);

      // 4) 坏索引类型（string）+ 版本失配 ⇒ invalid-state 且不改键（TYPE 先于失配清理）
      const u3 = mk('badidx');
      await redis.set(u3.sk('r1'), u3.sid, 'EX', 60);
      await redis.set(u3.vk, '1');
      await redis.set(u3.ik, 'not-a-set');
      await expect(
        rotateSession(redis, rotateParams(u3, u3.jti('r1'), u3.jti('a2'), u3.jti('r2'), u3.sid, 0)),
      ).rejects.toThrow(/invalid rotate session state/);
      expect(await redis.exists(u3.sk('r1'))).toBe(1);
      expect(await redis.exists(u3.sk('a2'))).toBe(0);
      expect(await redis.get(u3.ik)).toBe('not-a-set');

      // 5) legacy 值 '1'
      const u4 = mk('legacy');
      await redis.set(u4.sk('r1'), '1', 'EX', 60);
      await redis.sadd(u4.ik, u4.jti('r1'));
      await expect(
        rotateSession(redis, rotateParams(u4, u4.jti('r1'), u4.jti('a2'), u4.jti('r2'), '1')),
      ).resolves.toBe('ok');
      expect(await redis.get(u4.sk('a2'))).toBe('1');
      expect(await redis.get(u4.sk('r2'))).toBe('1');

      // 6) revokeAll 在 rotate 之前 ⇒ 版本失配拒绝、不写新键
      const u5 = mk('revoke-before');
      await redis.set(u5.sk('a1'), u5.sid, 'EX', 60);
      await redis.set(u5.sk('r1'), u5.sid, 'EX', 60);
      await redis.sadd(u5.ik, u5.jti('a1'), u5.jti('r1'));
      await revokeAllSessions(redis, u5.userId);
      await expect(
        rotateSession(redis, rotateParams(u5, u5.jti('r1'), u5.jti('a2'), u5.jti('r2'))),
      ).resolves.toBe('expired');
      expect(await redis.exists(u5.sk('a2'))).toBe(0);
      expect(await redis.exists(u5.sk('r2'))).toBe(0);
      expect(await redis.get(u5.vk)).toBe('1');

      // 7) rotate 之后 revokeAll ⇒ 新对随索引删除、版本递增
      const u6 = mk('revoke-after');
      await redis.set(u6.sk('a1'), u6.sid, 'EX', 60);
      await redis.set(u6.sk('r1'), u6.sid, 'EX', 60);
      await redis.sadd(u6.ik, u6.jti('a1'), u6.jti('r1'));
      await expect(rotateSession(redis, rotateParams(u6, u6.jti('r1'), u6.jti('a2'), u6.jti('r2')))).resolves.toBe('ok');
      await expect(revokeAllSessions(redis, u6.userId)).resolves.toEqual({ removed: 3, version: 1 });
      for (const n of ['a1', 'a2', 'r2']) expect(await redis.exists(u6.sk(n))).toBe(0);

      // 8) 族撤销在 rotate 之前 ⇒ 旧 refresh 已删，rotate expired 无新键
      const u7 = mk('family-before');
      await redis.set(u7.sk('a1'), u7.sid, 'EX', 60);
      await redis.set(u7.sk('r1'), u7.sid, 'EX', 60);
      await redis.sadd(u7.ik, u7.jti('a1'), u7.jti('r1'));
      await expect(
        revokeSessionFamily(redis, u7.userId, u7.sid, u7.jti('a1'), u7.jti('r1')),
      ).resolves.toEqual({ removed: 2, srem: 2 });
      await expect(
        rotateSession(redis, rotateParams(u7, u7.jti('r1'), u7.jti('a2'), u7.jti('r2'))),
      ).resolves.toBe('expired');
      expect(await redis.exists(u7.sk('a2'))).toBe(0);
      expect(await redis.exists(u7.sk('r2'))).toBe(0);

      // 9) 族撤销在 rotate 之后 ⇒ 同族旧 access + 新对全删
      const u8 = mk('family-after');
      await redis.set(u8.sk('a1'), u8.sid, 'EX', 60);
      await redis.set(u8.sk('r1'), u8.sid, 'EX', 60);
      await redis.sadd(u8.ik, u8.jti('a1'), u8.jti('r1'));
      await expect(rotateSession(redis, rotateParams(u8, u8.jti('r1'), u8.jti('a2'), u8.jti('r2')))).resolves.toBe('ok');
      await expect(
        revokeSessionFamily(redis, u8.userId, u8.sid, u8.jti('a2'), u8.jti('r2')),
      ).resolves.toEqual({ removed: 3, srem: 3 });
      for (const n of ['a1', 'a2', 'r2']) expect(await redis.exists(u8.sk(n))).toBe(0);
    } finally {
      if (keys.length > 0) await redis.del(...keys);
      await redis.quit();
    }
  });
});

describe('session-store 真实 Redis Lua 契约：issueSessionPair（第十一批，opt-in）', () => {
  itRedis('issueSessionPair 真实 Lua：成功两键+索引+TTL / 版本键不变 / 幂等不重复 / legacy / 坏类型 invalid-state 零写入', async () => {
    const redis = new Redis(REDIS_URL as string, { maxRetriesPerRequest: 1 });
    const tag = `contract-issue-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const keys: string[] = [];
    const params = (userId: string, suffix: string, sessionValue: string) => ({
      userId,
      accessJti: `${suffix}-a1`,
      refreshJti: `${suffix}-r1`,
      sessionValue,
      accessTtl: 7200,
      refreshTtl: 604800,
      indexTtl: 604800,
    });
    try {
      // 1) 成功签发：两键值/TTL、索引成员/TTL、版本键不变
      const u1 = `${tag}-u1`;
      const sid1 = `${u1}-sid`;
      const p1 = params(u1, `${tag}-1`, sid1);
      keys.push(
        sessionKey(p1.accessJti),
        sessionKey(p1.refreshJti),
        sessionIndexKey(u1),
        sessionVersionKey(u1),
      );
      await redis.set(sessionVersionKey(u1), '3');
      await expect(issueSessionPair(redis, p1)).resolves.toBe('ok');
      expect(await redis.get(sessionKey(p1.accessJti))).toBe(sid1);
      expect(await redis.get(sessionKey(p1.refreshJti))).toBe(sid1);
      const aTtl = await redis.ttl(sessionKey(p1.accessJti));
      expect(aTtl).toBeGreaterThan(7100);
      expect(aTtl).toBeLessThanOrEqual(7200);
      const rTtl = await redis.ttl(sessionKey(p1.refreshJti));
      expect(rTtl).toBeGreaterThan(604000);
      expect(rTtl).toBeLessThanOrEqual(604800);
      expect((await redis.smembers(sessionIndexKey(u1))).sort()).toEqual(
        [p1.accessJti, p1.refreshJti].sort(),
      );
      const iTtl = await redis.ttl(sessionIndexKey(u1));
      expect(iTtl).toBeGreaterThan(604000);
      expect(iTtl).toBeLessThanOrEqual(604800);
      expect(await redis.get(sessionVersionKey(u1))).toBe('3');

      // 2) 幂等/不重复（重复同参数索引成员仍恰 2；已有成员保留）
      await expect(issueSessionPair(redis, p1)).resolves.toBe('ok');
      expect(await redis.smembers(sessionIndexKey(u1))).toHaveLength(2);
      await redis.sadd(sessionIndexKey(u1), 'existing');
      await expect(issueSessionPair(redis, p1)).resolves.toBe('ok');
      expect((await redis.smembers(sessionIndexKey(u1))).sort()).toEqual(
        ['existing', p1.accessJti, p1.refreshJti].sort(),
      );

      // 3) legacy 值 '1'
      const u2 = `${tag}-u2`;
      const p2 = params(u2, `${tag}-2`, '1');
      keys.push(
        sessionKey(p2.accessJti),
        sessionKey(p2.refreshJti),
        sessionIndexKey(u2),
      );
      await expect(issueSessionPair(redis, p2)).resolves.toBe('ok');
      expect(await redis.get(sessionKey(p2.accessJti))).toBe('1');
      expect(await redis.get(sessionKey(p2.refreshJti))).toBe('1');
      expect(await redis.ttl(sessionKey(p2.accessJti))).toBeGreaterThan(7100);
      expect(await redis.ttl(sessionKey(p2.refreshJti))).toBeGreaterThan(604000);

      // 4) 错误脚本响应映射：索引坏类型（string）⇒ invalid-state 且两键零写入
      const u3 = `${tag}-u3`;
      const p3 = params(u3, `${tag}-3`, `${u3}-sid`);
      keys.push(
        sessionKey(p3.accessJti),
        sessionKey(p3.refreshJti),
        sessionIndexKey(u3),
      );
      await redis.set(sessionIndexKey(u3), 'not-a-set');
      await expect(issueSessionPair(redis, p3)).rejects.toThrow(
        /invalid issue session pair state/,
      );
      expect(await redis.exists(sessionKey(p3.accessJti))).toBe(0);
      expect(await redis.exists(sessionKey(p3.refreshJti))).toBe(0);
      expect(await redis.get(sessionIndexKey(u3))).toBe('not-a-set');

      // 5) 直接脚本响应形态：坏索引类型返回 ['invalid-state']（严格解析依据）
      const u4 = `${tag}-u4`;
      const p4 = params(u4, `${tag}-4`, `${u4}-sid`);
      keys.push(
        sessionKey(p4.accessJti),
        sessionKey(p4.refreshJti),
        sessionIndexKey(u4),
      );
      await redis.set(sessionIndexKey(u4), 'not-a-set');
      await expect(
        redis.eval(
          ISSUE_SESSION_PAIR_LUA,
          3,
          sessionKey(p4.accessJti),
          sessionKey(p4.refreshJti),
          sessionIndexKey(u4),
          p4.sessionValue,
          String(p4.accessTtl),
          String(p4.refreshTtl),
          p4.accessJti,
          p4.refreshJti,
          String(p4.indexTtl),
        ),
      ).resolves.toEqual(['invalid-state']);
      expect(await redis.exists(sessionKey(p4.accessJti))).toBe(0);
    } finally {
      if (keys.length > 0) await redis.del(...keys);
      await redis.quit();
    }
  });
});
