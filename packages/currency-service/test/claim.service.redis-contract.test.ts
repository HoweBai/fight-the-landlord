/**
 * 广告救助领取凭证 Lua 真实 Redis 契约（opt-in）：本机/CI 无 Redis 时默认 skip；
 * 设置 `REDIS_CONTRACT_URL=redis://127.0.0.1:6379` 后执行真实 EVAL（条件删 / 条件写 done）。
 */
import { describe, expect, it } from 'vitest';
import Redis from 'ioredis';
import {
  ClaimService,
  RELIEF_CLAIM_DONE_TTL_SECONDS,
  RELIEF_CLAIM_TTL_SECONDS,
} from '../src/ads/claim.service';
import { CONDITIONAL_DEL_CLAIM_INDEX_LUA, MARK_CLAIM_DONE_LUA } from '../src/ads/claim-lua';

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
});
