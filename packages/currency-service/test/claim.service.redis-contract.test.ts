/**
 * 广告救助领取凭证 Lua 真实 Redis 契约（opt-in）：本机/CI 无 Redis 时默认 skip；
 * 设置 `REDIS_CONTRACT_URL=redis://127.0.0.1:6379` 后执行真实 EVAL（条件删 / 条件写 done / 条件续期）。
 */
import { describe, expect, it } from 'vitest';
import Redis from 'ioredis';
import {
  ClaimService,
  RELIEF_CLAIM_DONE_TTL_SECONDS,
  RELIEF_CLAIM_TTL_SECONDS,
} from '../src/ads/claim.service';
import { CONDITIONAL_DEL_CLAIM_INDEX_LUA, MARK_CLAIM_DONE_LUA, RENEW_CLAIM_LUA } from '../src/ads/claim-lua';

const REDIS_URL = process.env.REDIS_CONTRACT_URL;
const itRedis = REDIS_URL ? it : it.skip;

const REC = (nonce: string): string => `relief:claim:${nonce}`;
const IDX = (userId: string): string => `relief:claim:u:${userId}`;

const recordJson = (over: Record<string, unknown> = {}): string =>
  JSON.stringify({ userId: 'u-1', date: '2026-10-01', state: 'issued', ...over });

describe('claim 真实 Redis Lua 契约（opt-in）', () => {
  itRedis('条件删：等值删返回 1 / 不等保留返回 0 / 缺失 0；findOrCreate 悬垂恢复走真实 Lua', async () => {
    const redis = new Redis(REDIS_URL as string, { maxRetriesPerRequest: 1 });
    const user = `contract-claim-del-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const idxKey = IDX(user);
    try {
      await redis.set(idxKey, 'n1', 'EX', 60);
      await expect(redis.eval(CONDITIONAL_DEL_CLAIM_INDEX_LUA, 1, idxKey, 'n1')).resolves.toBe(1);
      expect(await redis.exists(idxKey)).toBe(0);

      await redis.set(idxKey, 'winner', 'EX', 60);
      await expect(redis.eval(CONDITIONAL_DEL_CLAIM_INDEX_LUA, 1, idxKey, 'ghost')).resolves.toBe(0);
      expect(await redis.get(idxKey)).toBe('winner');
      await expect(redis.eval(CONDITIONAL_DEL_CLAIM_INDEX_LUA, 1, idxKey, 'winner')).resolves.toBe(1);

      await expect(
        redis.eval(CONDITIONAL_DEL_CLAIM_INDEX_LUA, 1, idxKey, 'ghost'),
      ).resolves.toBe(0);

      // findOrCreate：悬垂索引（记录不在）被真实 Lua 条件删后新签，恰两键
      await redis.set(idxKey, 'ghost-nonce', 'EX', 60);
      const svc = new ClaimService(redis as never);
      const res = await svc.findOrCreate(user);
      expect(res.reused).toBe(false);
      expect(await redis.get(idxKey)).toBe(res.nonce);
      expect(await redis.exists(REC('ghost-nonce'))).toBe(0);
      expect(await redis.ttl(REC(res.nonce))).toBeGreaterThan(0);
      expect(await redis.ttl(REC(res.nonce))).toBeLessThanOrEqual(RELIEF_CLAIM_TTL_SECONDS);
      await redis.del(REC(res.nonce), idxKey);
    } finally {
      await redis.del(idxKey);
      await redis.quit();
    }
  });

  itRedis('markDone：issued→done EX 172800+删索引；缺失/畸形/数组/null/result:null/字段不匹配 no-op；并发保胜者', async () => {
    const redis = new Redis(REDIS_URL as string, { maxRetriesPerRequest: 1 });
    const tag = `contract-claim-done-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const keys: string[] = [];
    try {
      // 1) 正常 issued → done
      const u1 = `${tag}-u1`;
      const n1 = `${tag}-n1`;
      keys.push(REC(n1), IDX(u1));
      await redis.set(REC(n1), recordJson({ userId: u1, date: '2026-10-01' }), 'EX', 900);
      await redis.set(IDX(u1), n1, 'EX', 900);
      const svc = new ClaimService(redis as never);
      await svc.markDone(n1, 'granted');
      expect(JSON.parse((await redis.get(REC(n1))) ?? 'null')).toEqual({
        userId: u1,
        date: '2026-10-01',
        state: 'done',
        result: 'granted',
      });
      const ttl = await redis.ttl(REC(n1));
      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(RELIEF_CLAIM_DONE_TTL_SECONDS);
      expect(await redis.exists(IDX(u1))).toBe(0);

      // 2) 缺失 no-op
      await svc.markDone(`${tag}-missing`, 'granted');
      expect(await redis.exists(REC(`${tag}-missing`))).toBe(0);

      // 3) 畸形/已终态/非法 result：预读短路不写不删
      const u3 = `${tag}-u3`;
      const nBad = `${tag}-bad`;
      keys.push(REC(nBad), IDX(u3));
      await redis.set(REC(nBad), 'not-json{', 'EX', 900);
      await redis.set(IDX(u3), nBad, 'EX', 900);
      await svc.markDone(nBad, 'granted');
      expect(await redis.get(REC(nBad))).toBe('not-json{');
      expect(await redis.get(IDX(u3))).toBe(nBad);

      // 4) 直接脚本校验（预读后当前记录被改的形态）：返回 0 不改记录不删索引
      const u4 = `${tag}-u4`;
      const n4 = `${tag}-n4`;
      keys.push(REC(n4), IDX(u4));
      const doneJson = JSON.stringify({ userId: u4, date: '2026-10-01', state: 'done', result: 'granted' });
      const badRaws = [
        recordJson({ userId: u4, date: '2026-10-01', state: 'done', result: 'replayed' }),
        recordJson({ userId: u4, date: '2026-10-01', state: 'weird' }),
        'not-json{',
        '[1,2,3]',
        'null',
        '123',
        JSON.stringify({ userId: u4, date: '2026-10-01' }),
        recordJson({ userId: u4, date: '2026-10-01', result: null }),
        recordJson({ userId: u4, date: '2026-10-01', result: 'weird' }),
        '{"userId":"u-4","date":"2026-10-01","state":"issued"}garbage',
      ];
      for (const raw of badRaws) {
        await redis.set(REC(n4), raw, 'EX', 900);
        await redis.set(IDX(u4), n4, 'EX', 900);
        const ret = await redis.eval(
          MARK_CLAIM_DONE_LUA,
          2,
          REC(n4),
          IDX(u4),
          doneJson,
          u4,
          '2026-10-01',
          String(RELIEF_CLAIM_DONE_TTL_SECONDS),
        );
        expect(ret, raw).toBe(0);
        expect(await redis.get(REC(n4)), raw).toBe(raw);
        expect(await redis.get(IDX(u4)), raw).toBe(n4);
      }
      // 字段不匹配（当前记录仍是合法 issued 但 userId/date 不同）
      await redis.set(REC(n4), recordJson({ userId: u4, date: '2026-10-01' }), 'EX', 900);
      await redis.set(IDX(u4), n4, 'EX', 900);
      await expect(
        redis.eval(
          MARK_CLAIM_DONE_LUA,
          2,
          REC(n4),
          IDX(u4),
          doneJson,
          'other-user',
          '2026-10-01',
          String(RELIEF_CLAIM_DONE_TTL_SECONDS),
        ),
      ).resolves.toBe(0);
      expect(await redis.get(REC(n4))).toContain('"state":"issued"');
      expect(await redis.get(IDX(u4))).toBe(n4);

      // 5) 并发两 result：保留先落者，索引删除，双方 resolve
      const u5 = `${tag}-u5`;
      const n5 = `${tag}-n5`;
      keys.push(REC(n5), IDX(u5));
      await redis.set(REC(n5), recordJson({ userId: u5, date: '2026-10-01' }), 'EX', 900);
      await redis.set(IDX(u5), n5, 'EX', 900);
      const s1 = new ClaimService(redis as never);
      const s2 = new ClaimService(redis as never);
      await Promise.all([s1.markDone(n5, 'granted'), s2.markDone(n5, 'replayed')]);
      const final = JSON.parse((await redis.get(REC(n5))) ?? 'null');
      expect(final.state).toBe('done');
      expect(['granted', 'replayed']).toContain(final.result);
      expect(await redis.exists(IDX(u5))).toBe(0);

      // 6) 二次 markDone no-op 不覆盖
      await s1.markDone(n5, 'disabled');
      expect(JSON.parse((await redis.get(REC(n5))) ?? 'null').result).toBe(final.result);
    } finally {
      if (keys.length > 0) await redis.del(...keys);
      await redis.quit();
    }
  });

  itRedis('RENEW_CLAIM_LUA：正常续期两键回 900 / done 不缩短 / 索引不匹配或缺失不续期 / 畸形字段不续期 / 二次幂等', async () => {
    const redis = new Redis(REDIS_URL as string, { maxRetriesPerRequest: 1 });
    const tag = `contract-claim-renew-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const keys: string[] = [];
    const date = '2026-10-01';
    try {
      // 1) 正常续期：两键 TTL 均 >100 且 <=900（非 60 种子），值/索引不变；二次幂等
      const u1 = `${tag}-u1`;
      const n1 = `${tag}-n1`;
      keys.push(REC(n1), IDX(u1));
      const rec1 = recordJson({ userId: u1, date });
      await redis.set(REC(n1), rec1, 'EX', 60);
      await redis.set(IDX(u1), n1, 'EX', 60);
      await expect(
        redis.eval(RENEW_CLAIM_LUA, 2, REC(n1), IDX(u1), n1, u1, date, '900'),
      ).resolves.toBe(1);
      for (const k of [REC(n1), IDX(u1)]) {
        const ttl = await redis.ttl(k);
        expect(ttl, k).toBeGreaterThan(100);
        expect(ttl, k).toBeLessThanOrEqual(RELIEF_CLAIM_TTL_SECONDS);
      }
      expect(await redis.get(REC(n1))).toBe(rec1);
      expect(await redis.get(IDX(u1))).toBe(n1);
      await expect(
        redis.eval(RENEW_CLAIM_LUA, 2, REC(n1), IDX(u1), n1, u1, date, '900'),
      ).resolves.toBe(1);

      // 2) done 不缩短：markDone 后直接续期返 0，done TTL 保持 >172000、索引仍不存在
      const svc = new ClaimService(redis as never);
      await svc.markDone(n1, 'granted');
      const doneTtl = await redis.ttl(REC(n1));
      expect(doneTtl).toBeGreaterThan(172000);
      expect(doneTtl).toBeLessThanOrEqual(RELIEF_CLAIM_DONE_TTL_SECONDS);
      expect(await redis.exists(IDX(u1))).toBe(0);
      await expect(
        redis.eval(RENEW_CLAIM_LUA, 2, REC(n1), IDX(u1), n1, u1, date, '900'),
      ).resolves.toBe(0);
      expect(await redis.ttl(REC(n1))).toBeGreaterThan(172000);
      expect(await redis.exists(IDX(u1))).toBe(0);
      expect(JSON.parse((await redis.get(REC(n1))) ?? 'null')).toMatchObject({
        state: 'done',
        result: 'granted',
      });

      // 3) 索引不匹配（指向他 nonce）：不续期，记录 TTL 保持 <=60
      const u2 = `${tag}-u2`;
      const n2 = `${tag}-n2`;
      keys.push(REC(n2), IDX(u2));
      await redis.set(REC(n2), recordJson({ userId: u2, date }), 'EX', 60);
      await redis.set(IDX(u2), 'other-nonce', 'EX', 60);
      await expect(
        redis.eval(RENEW_CLAIM_LUA, 2, REC(n2), IDX(u2), n2, u2, date, '900'),
      ).resolves.toBe(0);
      const t2 = await redis.ttl(REC(n2));
      expect(t2).toBeGreaterThan(0);
      expect(t2).toBeLessThanOrEqual(60);
      expect(await redis.get(IDX(u2))).toBe('other-nonce');

      // 4) 索引缺失：不续期，记录 TTL 保持 <=60
      const u3 = `${tag}-u3`;
      const n3 = `${tag}-n3`;
      keys.push(REC(n3), IDX(u3));
      await redis.set(REC(n3), recordJson({ userId: u3, date }), 'EX', 60);
      await expect(
        redis.eval(RENEW_CLAIM_LUA, 2, REC(n3), IDX(u3), n3, u3, date, '900'),
      ).resolves.toBe(0);
      const t3 = await redis.ttl(REC(n3));
      expect(t3).toBeGreaterThan(0);
      expect(t3).toBeLessThanOrEqual(60);

      // 5) 畸形/非 issued/字段失配/result:null/数组/null：返回 0、不改记录、TTL 不回升
      const u4 = `${tag}-u4`;
      const n4 = `${tag}-n4`;
      keys.push(REC(n4), IDX(u4));
      const badRaws = [
        'not-json{',
        '[1,2,3]',
        'null',
        recordJson({ userId: u4, date, state: 'done', result: 'granted' }),
        recordJson({ userId: u4, date: '2026-10-02' }),
        recordJson({ userId: u4, date, result: null }),
        recordJson({ userId: u4, date, result: 'weird' }),
        `{"userId":"${u4}","date":"${date}","state":"issued"}garbage`,
      ];
      for (const raw of badRaws) {
        await redis.set(REC(n4), raw, 'EX', 60);
        await redis.set(IDX(u4), n4, 'EX', 60);
        await expect(
          redis.eval(RENEW_CLAIM_LUA, 2, REC(n4), IDX(u4), n4, u4, date, '900'),
          raw,
        ).resolves.toBe(0);
        expect(await redis.get(REC(n4)), raw).toBe(raw);
        const ttl = await redis.ttl(REC(n4));
        expect(ttl, raw).toBeGreaterThan(0);
        expect(ttl, raw).toBeLessThanOrEqual(60);
        expect(await redis.get(IDX(u4)), raw).toBe(n4);
      }
      // 记录合法 issued 但预期 userId 不同（快照失配）
      await redis.set(REC(n4), recordJson({ userId: u4, date }), 'EX', 60);
      await redis.set(IDX(u4), n4, 'EX', 60);
      await expect(
        redis.eval(RENEW_CLAIM_LUA, 2, REC(n4), IDX(u4), n4, 'other-user', date, '900'),
      ).resolves.toBe(0);
      expect(await redis.get(REC(n4))).toContain('"state":"issued"');
      const ttl4 = await redis.ttl(REC(n4));
      expect(ttl4).toBeGreaterThan(0);
      expect(ttl4).toBeLessThanOrEqual(60);
    } finally {
      if (keys.length > 0) await redis.del(...keys);
      await redis.quit();
    }
  });
});
