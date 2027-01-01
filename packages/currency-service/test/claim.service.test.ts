/**
 * 广告片 T12：**claim 双键服务**（规格 §2.6 逐字）—— claim 族判据 + FakeRedis 扩展语义自证。
 *
 * ─── 判据来源（§5.1 P3 claim 族）──────────────────────────────────────────
 *  复用同 nonce·续期（TTL 回 900）· 连发键数不增 · 悬垂恢复（删记录留索引 ⇒ 新签且索引
 *  更新；记录非 issued 同）· **条件删**（交错下不误删并发胜者的新索引——两个窗口各一例）·
 *  竞败补偿（自家记录被 DEL）· done 后新签 · 读取故障 ⇒ `'read-failure'`（**与 `null` 不
 *  混同**）· `markDone` 条件写（仅 issued⇒done、EX 172800、DEL 索引、竞败不覆盖）。
 *
 * ─── 测试形态（硬约束）────────────────────────────────────────────────────
 *  **单测不得依赖真 Redis**（CI Stage 4 无 redis、仓内零 testcontainers；`ci.sh:96`）——
 *  形态 = 扩展既有假库（`helpers/fake-currency-db.ts` 的 FakeRedis，T12 首创 watch/multi/exec
 *  语义；**第十批**起 claim 两处条件操作改为 Lua `eval`，**第十一批**起复用续期也改为
 *  `RENEW_CLAIM_LUA`（`eval` 同步模拟）；假库保留 watch/multi/exec 仅作通用语义测试，
 *  **注释与单测互指**：假库 T12/第十批/第十一批段 ↔ 本文件「① FakeRedis 扩展语义」
 *  「①b 条件删/条件写 Lua」「①c 复用续期条件 Lua」组）。真 Redis 面由 slice-24 ③⑩ 与
 *  `claim.service.redis-contract.test.ts`（opt-in）覆盖。
 *
 * ─── 并发交错构造（「两客户端 + 手动插入对手操作」）───────────────────────
 *  `redis.secondClient()` = 同库第二客户端（共享键值/版本，独立 WATCH 快照与 calls/failKeys）；
 *  `redis.injectBefore(op, fn, { key, repeat })` = 在**下一次**（或每次）op 进入时先调用
 *  对手操作（`eval` 多 KEYS 按任一命中）。**第十批 Lua 原子化后**原 WATCH/EXEC 两层保护合并为
 *  脚本内「当前值 === 观察值」比对层：两处交错用例均在 `eval` 执行前注入对手写新胜者索引，
 *  断言条件删不误删新索引、按胜者复用、零孤儿。
 *  **判别力自证**：把实现的 `conditionalDelIdx` 换成**非条件 DEL** ⇒ 交错用例必红
 *  （防「测试恒绿」）。
 *
 * ─── 日期口径 ────────────────────────────────────────────────────────────
 *  `todayShanghai()` 与 `reliefActionId` 同源（`util/shanghai-date.ts` 唯一实现点）——
 *  跨 UTC 日界样本直取口径函数断言（e2e 不得照搬：现行种子金额 ≥ 门槛，回调后余额闸先接走）。
 */
import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Redis } from 'ioredis';
import { AppModule } from '../src/app.module';
import {
  ClaimService,
  ClaimTransientError,
  RELIEF_CLAIM_DONE_TTL_SECONDS,
  RELIEF_CLAIM_TTL_SECONDS,
} from '../src/ads/claim.service';
import { reliefActionId } from '../src/wallet/wallet.controller';
import { FakeRedis } from './helpers/fake-currency-db';
import { CONDITIONAL_DEL_CLAIM_INDEX_LUA, MARK_CLAIM_DONE_LUA, RENEW_CLAIM_LUA } from '../src/ads/claim-lua';

/* ------------------------------------------------------------------ *
 * 键形/记录帮助（规格 §2.6 逐字；**测试侧独立副本** —— 不 import 实现，防两边一起改）
 * ------------------------------------------------------------------ */

const REC = (nonce: string): string => `relief:claim:${nonce}`;
const IDX = (userId: string): string => `relief:claim:u:${userId}`;

/** 服务端「今天」（Asia/Shanghai）—— 测试侧独立副本（照 `relief.test.ts:56-63` 先例）。 */
const shanghaiToday = (): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

/** 记录 JSON（§2.6 值形逐字；over 覆写按需）。 */
const recordJson = (over: Record<string, unknown> = {}): string =>
  JSON.stringify({ userId: 'u-1', date: '2026-10-01', state: 'issued', ...over });

/* ==================================================================== *
 * ① FakeRedis 扩展语义（T12 首创；互指 `helpers/fake-currency-db.ts` 的 T12 段）
 * ==================================================================== */

describe('① FakeRedis 扩展语义（watch/multi/exec/NX/EX/expire；T12 首创）', () => {
  it("set：无选项 ⇒ 'OK'（清 TTL）；'EX' ⇒ 记 TTL；'EX'+'NX' 已存在 ⇒ null 且不覆盖；缺键 ⇒ 'OK'；未识别形态 ⇒ 当场抛（形态漂移现形）", async () => {
    const r = new FakeRedis();
    expect(await r.set('k', 'v1')).toBe('OK');
    expect(r.store.get('k')).toBe('v1');
    expect(r.ttls.has('k')).toBe(false); // 无 EX 的 SET ⇒ 清 TTL（真语义）

    expect(await r.set('k', 'v2', 'EX', 60)).toBe('OK');
    expect(r.ttls.get('k')).toBe(60);

    expect(await r.set('k', 'v3', 'EX', 60, 'NX')).toBeNull(); // NX 命中已存在 ⇒ null
    expect(r.store.get('k')).toBe('v2'); // 未覆盖

    expect(await r.set('fresh', 'v4', 'EX', 900, 'NX')).toBe('OK');
    expect(r.store.get('fresh')).toBe('v4');
    expect(r.ttls.get('fresh')).toBe(900);

    await expect(r.set('k', 'v5', 'PX', 10)).rejects.toThrow(/未识别/);
  });

  it('expire：键在 ⇒ 1（TTL 记入）；键不在 ⇒ 0（真语义）', async () => {
    const r = new FakeRedis();
    await r.set('k', 'v');
    expect(await r.expire('k', 900)).toBe(1);
    expect(r.ttls.get('k')).toBe(900);
    expect(await r.expire('missing', 900)).toBe(0);
    expect(r.ttls.has('missing')).toBe(false);
  });

  it('watch → multi → exec：未变 ⇒ 依序执行、返各命令结果的数组（ioredis 形态 [[null, r], …]）；EXEC 后 WATCH 清空', async () => {
    const r = new FakeRedis();
    await r.set('a', '1');
    await r.watch('a');

    const results = await r.multi().set('b', '2').del('a').exec();
    expect(results).toEqual([
      [null, 'OK'],
      [null, 1],
    ]);
    expect(r.store.get('b')).toBe('2');
    expect(r.store.has('a')).toBe(false);

    await r.set('c', '3'); // EXEC 后 watch 已清空 ⇒ 无 watch 的 multi 照常执行
    expect(await r.multi().del('c').exec()).toEqual([[null, 1]]);
  });

  it('WATCH 键在 EXEC 前被改（对手 secondClient 写）⇒ EXEC 返 null 且**队列一条都不执行**（事务弃）', async () => {
    const r = new FakeRedis();
    const other = r.secondClient();
    await r.set('a', '1');
    await r.set('b', '1');

    await r.watch('a');
    await other.set('a', '2'); // 对手写（真 Redis：他方改被 WATCH 的键）

    expect(await r.multi().del('b').exec()).toBeNull();
    expect(r.store.has('b')).toBe(true); // DEL 未执行（事务弃 = 队列不跑）
    expect(r.store.get('a')).toBe('2'); // 对手写保留
  });

  it('判定按「被改过」而非「值不同」：A→B→A 的中间写同样弃事务（真 Redis 语义）', async () => {
    const r = new FakeRedis();
    const other = r.secondClient();
    await r.set('a', '1');
    await r.watch('a');
    await other.set('a', '2');
    await other.set('a', '1'); // 值回到原样
    expect(await r.multi().del('a').exec()).toBeNull();
    expect(r.store.has('a')).toBe(true);
  });

  it('unwatch：解除保护（此后他方写不影响 EXEC——条件删的「否则 UNWATCH」分支依赖它）', async () => {
    const r = new FakeRedis();
    const other = r.secondClient();
    await r.set('a', '1');
    await r.watch('a');
    await other.set('a', '2');
    expect(await r.unwatch()).toBe('OK');
    expect(await r.multi().del('a').exec()).toEqual([[null, 1]]);
  });
});

/* ==================================================================== *
 * ①b 条件删 Lua（第十批）：静态断言 + FakeRedis eval 语义
 * ==================================================================== */

describe('①b 条件删 Lua 与 FakeRedis eval 语义（第十批）', () => {
  it('CONDITIONAL_DEL_CLAIM_INDEX_LUA 静态断言：GET 比较当前值 === 观察值才 DEL，否则 return 0', () => {
    expect(CONDITIONAL_DEL_CLAIM_INDEX_LUA).toContain("redis.call('GET', KEYS[1])");
    expect(CONDITIONAL_DEL_CLAIM_INDEX_LUA).toContain('== ARGV[1]');
    expect(CONDITIONAL_DEL_CLAIM_INDEX_LUA).toContain("redis.call('DEL', KEYS[1])");
    expect(CONDITIONAL_DEL_CLAIM_INDEX_LUA).toContain('ARGV[1]');
    expect(CONDITIONAL_DEL_CLAIM_INDEX_LUA).toMatch(/return 0/);
  });

  it('MARK_CLAIM_DONE_LUA 静态断言：cjson/形状/state/字段匹配/result 枚举/SET EX/DEL 索引/返回 0|1', () => {
    for (const token of [
      "redis.call('GET', KEYS[1])",
      'pcall(cjson.decode',
      "type(rec) ~= 'table'",
      'ARGV[2]',
      'ARGV[3]',
      'ARGV[4]',
      "rec.state ~= 'issued'",
      'granted',
      'replayed',
      'disabled',
      'balance_ok',
      "'SET'",
      "'EX'",
      "DEL', KEYS[2]",
      'return 0',
      'return 1',
    ]) {
      expect(MARK_CLAIM_DONE_LUA, token).toContain(token);
    }
  });

  it('FakeRedis eval：精确脚本识别（未知脚本抛）、calls 只记一条 eval；等值删/不等保留/缺失 0；failKeys 抛错', async () => {
    const r = new FakeRedis();
    await expect(r.eval('not-a-known-script', 1, 'k')).rejects.toThrow(/未识别/);

    await r.set(IDX('u-1'), 'n1', 'EX', 900);
    r.calls.length = 0;
    await expect(r.eval(CONDITIONAL_DEL_CLAIM_INDEX_LUA, 1, IDX('u-1'), 'n1')).resolves.toBe(1);
    expect(r.store.has(IDX('u-1'))).toBe(false);
    expect(r.ttls.has(IDX('u-1'))).toBe(false);
    expect(r.calls).toEqual([
      { op: 'eval', key: IDX('u-1'), value: CONDITIONAL_DEL_CLAIM_INDEX_LUA },
    ]);

    await r.set(IDX('u-1'), 'winner');
    await expect(r.eval(CONDITIONAL_DEL_CLAIM_INDEX_LUA, 1, IDX('u-1'), 'ghost')).resolves.toBe(0);
    expect(r.store.get(IDX('u-1'))).toBe('winner');

    await expect(r.eval(CONDITIONAL_DEL_CLAIM_INDEX_LUA, 1, IDX('u-2'), 'ghost')).resolves.toBe(0);

    r.failKeys.add(IDX('u-1'));
    await expect(r.eval(CONDITIONAL_DEL_CLAIM_INDEX_LUA, 1, IDX('u-1'), 'winner')).rejects.toThrow(
      /redis down/,
    );
  });
});

/* ==================================================================== *
 * ①c 复用续期条件 Lua（第十一批：关闭 L7 done TTL 被缩短残余）
 * ==================================================================== */

describe('①c 复用续期条件 Lua 与 FakeRedis 续期语义（第十一批）', () => {
  /** 种子：合法 issued 记录 + 索引指向它（TTL 可控；默认 100/100 便于识别续期）。 */
  function seedIssued(
    r: FakeRedis,
    over: { nonce?: string; userId?: string; date?: string; recTtl?: number; idxTtl?: number } = {},
  ) {
    const nonce = over.nonce ?? 'n-renew';
    const userId = over.userId ?? 'u-1';
    const date = over.date ?? '2026-10-01';
    r.store.set(REC(nonce), recordJson({ userId, date }));
    r.store.set(IDX(userId), nonce);
    r.ttls.set(REC(nonce), over.recTtl ?? 100);
    r.ttls.set(IDX(userId), over.idxTtl ?? 100);
    return { nonce, userId, date };
  }

  it('RENEW_CLAIM_LUA 静态断言：cjson/table/字段快照/state/result 枚举/索引比对/EXPIRE 双键/返回 0|1；不含 DEL/SET', () => {
    for (const token of [
      "redis.call('GET', KEYS[1])",
      'pcall(cjson.decode',
      "type(rec) ~= 'table'",
      "type(rec.userId) ~= 'string'",
      "type(rec.date) ~= 'string'",
      'ARGV[2]',
      'ARGV[3]',
      'ARGV[4]',
      "rec.state ~= 'issued'",
      'granted',
      'replayed',
      'disabled',
      'balance_ok',
      "redis.call('GET', KEYS[2])",
      '~= ARGV[1]',
      "redis.call('EXPIRE', KEYS[1], ARGV[4])",
      "redis.call('EXPIRE', KEYS[2], ARGV[4])",
      'e1 == 1 and e2 == 1',
      'return 0',
      'return 1',
    ]) {
      expect(RENEW_CLAIM_LUA, token).toContain(token);
    }
    expect(RENEW_CLAIM_LUA).not.toContain('== ARGV[1]');
    expect(RENEW_CLAIM_LUA).not.toContain("'DEL'");
    expect(RENEW_CLAIM_LUA).not.toContain("'SET'");
  });

  it('FakeRedis eval 续期：成功两键回 900、值/索引不变、额外字段允许；一条 eval call；未知脚本仍抛', async () => {
    const r = new FakeRedis();
    const { nonce, userId, date } = seedIssued(r, { recTtl: 100, idxTtl: 100 });
    r.store.set(
      REC(nonce),
      recordJson({ userId, date, extra: 'ignored' }),
    );
    r.calls.length = 0;

    await expect(
      r.eval(RENEW_CLAIM_LUA, 2, REC(nonce), IDX(userId), nonce, userId, date, '900'),
    ).resolves.toBe(1);
    expect(r.ttls.get(REC(nonce))).toBe(900);
    expect(r.ttls.get(IDX(userId))).toBe(900);
    expect(r.store.get(REC(nonce))).toBe(recordJson({ userId, date, extra: 'ignored' }));
    expect(r.store.get(IDX(userId))).toBe(nonce);
    expect(r.calls).toEqual([
      { op: 'eval', key: `${REC(nonce)},${IDX(userId)}`, value: RENEW_CLAIM_LUA },
    ]);

    await expect(r.eval('not-a-known-script', 1, 'k')).rejects.toThrow(/未识别/);
  });

  it('FakeRedis eval 续期：记录缺失/畸形/数组/null/标量/尾随垃圾/字段失配/非 issued/result 非法/索引改指或缺失 ⇒ 0 且 TTL 不变', async () => {
    type Case = {
      name: string;
      mutate: (r: FakeRedis, ctx: { nonce: string; userId: string; date: string }) => void;
      recTtl: number | undefined;
      idxTtl: number | undefined;
      expectedRec: string | null;
      expectedIdx: string | null;
    };
    const cases: Case[] = [
      {
        name: 'record-missing',
        mutate: (r, c) => {
          r.store.delete(REC(c.nonce));
          r.ttls.delete(REC(c.nonce));
        },
        recTtl: undefined,
        idxTtl: 100,
        expectedRec: null,
        expectedIdx: 'n-renew',
      },
      {
        name: 'malformed-json',
        mutate: (r, c) => r.store.set(REC(c.nonce), 'not-json{'),
        recTtl: 100,
        idxTtl: 100,
        expectedRec: 'not-json{',
        expectedIdx: 'n-renew',
      },
      {
        name: 'array',
        mutate: (r, c) => r.store.set(REC(c.nonce), '[1,2,3]'),
        recTtl: 100,
        idxTtl: 100,
        expectedRec: '[1,2,3]',
        expectedIdx: 'n-renew',
      },
      {
        name: 'null',
        mutate: (r, c) => r.store.set(REC(c.nonce), 'null'),
        recTtl: 100,
        idxTtl: 100,
        expectedRec: 'null',
        expectedIdx: 'n-renew',
      },
      {
        name: 'scalar',
        mutate: (r, c) => r.store.set(REC(c.nonce), '123'),
        recTtl: 100,
        idxTtl: 100,
        expectedRec: '123',
        expectedIdx: 'n-renew',
      },
      {
        name: 'trailing-garbage',
        mutate: (r, c) =>
          r.store.set(
            REC(c.nonce),
            '{"userId":"u-1","date":"2026-10-01","state":"issued"}garbage',
          ),
        recTtl: 100,
        idxTtl: 100,
        expectedRec: '{"userId":"u-1","date":"2026-10-01","state":"issued"}garbage',
        expectedIdx: 'n-renew',
      },
      {
        name: 'missing-user',
        mutate: (r, c) =>
          r.store.set(REC(c.nonce), JSON.stringify({ date: '2026-10-01', state: 'issued' })),
        recTtl: 100,
        idxTtl: 100,
        expectedRec: JSON.stringify({ date: '2026-10-01', state: 'issued' }),
        expectedIdx: 'n-renew',
      },
      {
        name: 'missing-date',
        mutate: (r, c) =>
          r.store.set(REC(c.nonce), JSON.stringify({ userId: 'u-1', state: 'issued' })),
        recTtl: 100,
        idxTtl: 100,
        expectedRec: JSON.stringify({ userId: 'u-1', state: 'issued' }),
        expectedIdx: 'n-renew',
      },
      {
        name: 'user-mismatch',
        mutate: (r, c) =>
          r.store.set(REC(c.nonce), recordJson({ userId: 'u-other', date: c.date })),
        recTtl: 100,
        idxTtl: 100,
        expectedRec: recordJson({ userId: 'u-other', date: '2026-10-01' }),
        expectedIdx: 'n-renew',
      },
      {
        name: 'date-mismatch',
        mutate: (r, c) =>
          r.store.set(REC(c.nonce), recordJson({ userId: c.userId, date: '2026-10-02' })),
        recTtl: 100,
        idxTtl: 100,
        expectedRec: recordJson({ userId: 'u-1', date: '2026-10-02' }),
        expectedIdx: 'n-renew',
      },
      {
        name: 'done',
        mutate: (r, c) =>
          r.store.set(REC(c.nonce), recordJson({ userId: c.userId, date: c.date, state: 'done', result: 'granted' })),
        recTtl: 100,
        idxTtl: 100,
        expectedRec: recordJson({ userId: 'u-1', date: '2026-10-01', state: 'done', result: 'granted' }),
        expectedIdx: 'n-renew',
      },
      {
        name: 'weird-state',
        mutate: (r, c) =>
          r.store.set(REC(c.nonce), recordJson({ userId: c.userId, date: c.date, state: 'weird' })),
        recTtl: 100,
        idxTtl: 100,
        expectedRec: recordJson({ userId: 'u-1', date: '2026-10-01', state: 'weird' }),
        expectedIdx: 'n-renew',
      },
      {
        name: 'result-null',
        mutate: (r, c) =>
          r.store.set(REC(c.nonce), recordJson({ userId: c.userId, date: c.date, result: null })),
        recTtl: 100,
        idxTtl: 100,
        expectedRec: recordJson({ userId: 'u-1', date: '2026-10-01', result: null }),
        expectedIdx: 'n-renew',
      },
      {
        name: 'bad-result',
        mutate: (r, c) =>
          r.store.set(REC(c.nonce), recordJson({ userId: c.userId, date: c.date, result: 'weird' })),
        recTtl: 100,
        idxTtl: 100,
        expectedRec: recordJson({ userId: 'u-1', date: '2026-10-01', result: 'weird' }),
        expectedIdx: 'n-renew',
      },
      {
        name: 'result-number',
        mutate: (r, c) =>
          r.store.set(REC(c.nonce), recordJson({ userId: c.userId, date: c.date, result: 1 })),
        recTtl: 100,
        idxTtl: 100,
        expectedRec: recordJson({ userId: 'u-1', date: '2026-10-01', result: 1 }),
        expectedIdx: 'n-renew',
      },
      {
        name: 'index-mismatch',
        mutate: (r, c) => r.store.set(IDX(c.userId), 'other-nonce'),
        recTtl: 100,
        idxTtl: 100,
        expectedRec: recordJson({ userId: 'u-1', date: '2026-10-01' }),
        expectedIdx: 'other-nonce',
      },
      {
        name: 'index-missing',
        mutate: (r, c) => {
          r.store.delete(IDX(c.userId));
          r.ttls.delete(IDX(c.userId));
        },
        recTtl: 100,
        idxTtl: undefined,
        expectedRec: recordJson({ userId: 'u-1', date: '2026-10-01' }),
        expectedIdx: null,
      },
    ];

    for (const c of cases) {
      const r = new FakeRedis();
      const ctx = seedIssued(r);
      c.mutate(r, ctx);
      const ret = await r.eval(
        RENEW_CLAIM_LUA,
        2,
        REC(ctx.nonce),
        IDX(ctx.userId),
        ctx.nonce,
        ctx.userId,
        ctx.date,
        '900',
      );
      expect(ret, c.name).toBe(0);
      expect(r.ttls.get(REC(ctx.nonce)), c.name).toBe(c.recTtl);
      expect(r.ttls.get(IDX(ctx.userId)), c.name).toBe(c.idxTtl);
      expect(r.store.get(REC(ctx.nonce)) ?? null, c.name).toBe(c.expectedRec);
      expect(r.store.get(IDX(ctx.userId)) ?? null, c.name).toBe(c.expectedIdx);
    }
  });

  it('FakeRedis eval 续期：failKeys 命中任一 KEYS 抛错；calls 只一条 eval', async () => {
    for (const keyOf of [(n: string, _u: string) => REC(n), (_n: string, u: string) => IDX(u)]) {
      const r = new FakeRedis();
      const { nonce, userId, date } = seedIssued(r);
      r.calls.length = 0;
      r.failKeys.add(keyOf(nonce, userId));
      await expect(
        r.eval(RENEW_CLAIM_LUA, 2, REC(nonce), IDX(userId), nonce, userId, date, '900'),
      ).rejects.toThrow(/redis down/);
      expect(r.calls).toHaveLength(1);
      expect(r.calls[0]).toMatchObject({ op: 'eval', value: RENEW_CLAIM_LUA });
    }
  });

  it('findOrCreate 观察命中复用：恰一次 RENEW eval（参数逐字）、无 multi/expire、两键回 900', async () => {
    const r = new FakeRedis();
    const s = new ClaimService(r as unknown as Redis);
    const first = await s.findOrCreate('u-1');
    r.ttls.set(REC(first.nonce), 100);
    r.ttls.set(IDX('u-1'), 100);
    r.calls.length = 0;

    const spy = vi.spyOn(r, 'eval');
    const again = await s.findOrCreate('u-1');
    expect(again).toEqual({ nonce: first.nonce, date: first.date, reused: true });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(
      RENEW_CLAIM_LUA,
      2,
      REC(first.nonce),
      IDX('u-1'),
      first.nonce,
      'u-1',
      first.date,
      '900',
    );
    expect(r.calls.some((c) => c.op === 'multi' || c.op === 'expire')).toBe(false);
    expect(r.ttls.get(REC(first.nonce))).toBe(RELIEF_CLAIM_TTL_SECONDS);
    expect(r.ttls.get(IDX('u-1'))).toBe(RELIEF_CLAIM_TTL_SECONDS);
    spy.mockRestore();
  });

  it('done 先于续期：直接脚本 ⇒ 0、done TTL 172800、索引保持已删；findOrCreate 交错 ⇒ done TTL 172800、result 不覆盖、旧 nonce 不复用并收敛新建', async () => {
    const r = new FakeRedis();
    const s = new ClaimService(r as unknown as Redis);
    const first = await s.findOrCreate('u-1');
    await s.markDone(first.nonce, 'granted');
    expect(r.ttls.get(REC(first.nonce))).toBe(RELIEF_CLAIM_DONE_TTL_SECONDS);
    expect(r.store.has(IDX('u-1'))).toBe(false);

    // 直接脚本：done 记录不缩短、索引保持已删
    await expect(
      r.eval(RENEW_CLAIM_LUA, 2, REC(first.nonce), IDX('u-1'), first.nonce, 'u-1', first.date, '900'),
    ).resolves.toBe(0);
    expect(r.ttls.get(REC(first.nonce))).toBe(RELIEF_CLAIM_DONE_TTL_SECONDS);
    expect(r.store.has(IDX('u-1'))).toBe(false);

    // findOrCreate 交错：在 RENEW eval 前 markDone 落定
    const r2 = new FakeRedis();
    const s2 = new ClaimService(r2 as unknown as Redis);
    const old = await s2.findOrCreate('u-1');
    r2.injectBefore(
      'eval',
      async () => {
        await s2.markDone(old.nonce, 'granted');
      },
      { key: REC(old.nonce) },
    );
    const conv = await s2.findOrCreate('u-1');
    expect(r2.ttls.get(REC(old.nonce))).toBe(RELIEF_CLAIM_DONE_TTL_SECONDS);
    expect(JSON.parse(r2.store.get(REC(old.nonce)) ?? 'null')).toMatchObject({
      state: 'done',
      result: 'granted',
    });
    expect(conv.reused).toBe(false);
    expect(conv.nonce).not.toBe(old.nonce);
    expect(r2.store.get(IDX('u-1'))).toBe(conv.nonce);
    expect(r2.ttls.get(REC(conv.nonce))).toBe(RELIEF_CLAIM_TTL_SECONDS);
  });

  it('续期先于 done：复用成功后 markDone ⇒ 最终 done TTL 172800、索引删除、result 正确', async () => {
    const r = new FakeRedis();
    const s = new ClaimService(r as unknown as Redis);
    const first = await s.findOrCreate('u-1');
    r.ttls.set(REC(first.nonce), 100);
    r.ttls.set(IDX('u-1'), 100);
    await expect(s.findOrCreate('u-1')).resolves.toMatchObject({ nonce: first.nonce, reused: true });
    expect(r.ttls.get(REC(first.nonce))).toBe(RELIEF_CLAIM_TTL_SECONDS);

    await s.markDone(first.nonce, 'replayed');
    expect(r.ttls.get(REC(first.nonce))).toBe(RELIEF_CLAIM_DONE_TTL_SECONDS);
    expect(r.store.has(IDX('u-1'))).toBe(false);
    expect(JSON.parse(r.store.get(REC(first.nonce)) ?? 'null')).toMatchObject({
      state: 'done',
      result: 'replayed',
    });
  });

  it('不续期交错：记录畸形/非 issued ⇒ 旧记录 TTL 不回升、悬垂清理新建；索引改指他 nonce ⇒ 旧记录不续期、胜者续期复用；索引缺失 ⇒ 旧记录不续期、新建', async () => {
    // a) 记录被对手改成畸形（带 EX 100 保留种子 TTL）
    {
      const r = new FakeRedis();
      const opponent = r.secondClient();
      const s = new ClaimService(r as unknown as Redis);
      const first = await s.findOrCreate('u-1');
      r.ttls.set(REC(first.nonce), 100);
      r.ttls.set(IDX('u-1'), 100);
      r.injectBefore(
        'eval',
        async () => {
          await opponent.set(REC(first.nonce), 'not-json{', 'EX', 100);
        },
        { key: REC(first.nonce) },
      );
      const res = await s.findOrCreate('u-1');
      expect(r.ttls.get(REC(first.nonce))).toBe(100);
      expect(r.store.get(REC(first.nonce))).toBe('not-json{');
      expect(res.reused).toBe(false);
      expect(res.nonce).not.toBe(first.nonce);
      expect(r.store.get(IDX('u-1'))).toBe(res.nonce);
    }

    // b) 记录被对手改成 done（带 EX 100）⇒ 不续期、不覆盖 result、悬垂清理新建
    {
      const r = new FakeRedis();
      const opponent = r.secondClient();
      const s = new ClaimService(r as unknown as Redis);
      const first = await s.findOrCreate('u-1');
      r.ttls.set(REC(first.nonce), 100);
      r.ttls.set(IDX('u-1'), 100);
      const doneJson = recordJson({ date: first.date, state: 'done', result: 'granted' });
      r.injectBefore(
        'eval',
        async () => {
          await opponent.set(REC(first.nonce), doneJson, 'EX', 100);
        },
        { key: REC(first.nonce) },
      );
      const res = await s.findOrCreate('u-1');
      expect(r.ttls.get(REC(first.nonce))).toBe(100);
      expect(r.store.get(REC(first.nonce))).toBe(doneJson);
      expect(res.reused).toBe(false);
      expect(res.nonce).not.toBe(first.nonce);
    }

    // c) 索引改指他 nonce（合法 issued winner）⇒ 旧记录不续期、胜者续期复用、不重锚
    {
      const r = new FakeRedis();
      const opponent = r.secondClient();
      const s = new ClaimService(r as unknown as Redis);
      const first = await s.findOrCreate('u-1');
      r.ttls.set(REC(first.nonce), 100);
      r.ttls.set(IDX('u-1'), 100);
      const win = 'winner-nonce-000000000';
      r.injectBefore(
        'eval',
        async () => {
          await opponent.set(REC(win), recordJson({ date: '2026-10-02' }), 'EX', 100);
          await opponent.set(IDX('u-1'), win, 'EX', 100);
        },
        { key: REC(first.nonce) },
      );
      const res = await s.findOrCreate('u-1');
      expect(res).toEqual({ nonce: win, date: '2026-10-02', reused: true });
      expect(r.ttls.get(REC(first.nonce))).toBe(100); // 旧记录未被续期
      expect(r.ttls.get(REC(win))).toBe(RELIEF_CLAIM_TTL_SECONDS);
      expect(r.ttls.get(IDX('u-1'))).toBe(RELIEF_CLAIM_TTL_SECONDS);
    }

    // d) 索引缺失 ⇒ 旧记录不续期、收敛新建新凭证
    {
      const r = new FakeRedis();
      const opponent = r.secondClient();
      const s = new ClaimService(r as unknown as Redis);
      const first = await s.findOrCreate('u-1');
      r.ttls.set(REC(first.nonce), 100);
      r.ttls.set(IDX('u-1'), 100);
      r.injectBefore(
        'eval',
        async () => {
          await opponent.del(IDX('u-1'));
        },
        { key: REC(first.nonce) },
      );
      const res = await s.findOrCreate('u-1');
      expect(r.ttls.get(REC(first.nonce))).toBe(100);
      expect(res.reused).toBe(false);
      expect(res.nonce).not.toBe(first.nonce);
      expect(r.store.get(IDX('u-1'))).toBe(res.nonce);
    }
  });

  it('字段失配拆两类：直接脚本用旧快照 ⇒ 0/TTL 不变；findOrCreate 交错改合法 issued ⇒ 第 2 轮新快照续期返回新 date（不返回旧 date）', async () => {
    // 直接脚本：记录 userId 与预期快照不符 ⇒ 0、TTL 不变
    {
      const r = new FakeRedis();
      const { nonce } = seedIssued(r, { recTtl: 100, idxTtl: 100 });
      r.store.set(REC(nonce), recordJson({ userId: 'u-other', date: '2026-10-01' }));
      await expect(
        r.eval(RENEW_CLAIM_LUA, 2, REC(nonce), IDX('u-1'), nonce, 'u-1', '2026-10-01', '900'),
      ).resolves.toBe(0);
      expect(r.ttls.get(REC(nonce))).toBe(100);
      expect(r.ttls.get(IDX('u-1'))).toBe(100);
    }

    // findOrCreate 交错：对手把记录改成另一条合法 issued（date 2026-10-02，EX 100）
    {
      const r = new FakeRedis();
      const opponent = r.secondClient();
      const s = new ClaimService(r as unknown as Redis);
      const first = await s.findOrCreate('u-1');
      r.ttls.set(REC(first.nonce), 100);
      r.ttls.set(IDX('u-1'), 100);
      r.injectBefore(
        'eval',
        async () => {
          await opponent.set(REC(first.nonce), recordJson({ date: '2026-10-02' }), 'EX', 100);
        },
        { key: REC(first.nonce) },
      );
      const res = await s.findOrCreate('u-1');
      expect(res.nonce).toBe(first.nonce);
      expect(res.reused).toBe(true);
      expect(res.date).toBe('2026-10-02'); // 第 2 轮新快照收敛，不返回旧 date
      expect(res.date).not.toBe(first.date);
      expect(r.ttls.get(REC(first.nonce))).toBe(RELIEF_CLAIM_TTL_SECONDS);
    }
  });

  it('有界性：合法 issued 记录 + 索引稳定但 RENEW 连续返回 0 ⇒ 恰 2 次 RENEW 后 ClaimTransientError，不改键', async () => {
    const r = new FakeRedis();
    const s = new ClaimService(r as unknown as Redis);
    const first = await s.findOrCreate('u-1');
    const recBefore = r.store.get(REC(first.nonce));
    const idxBefore = r.store.get(IDX('u-1'));
    const origEval = r.eval.bind(r);
    let renewCalls = 0;
    const spy = vi.spyOn(r, 'eval').mockImplementation((async (
      script: string,
      numKeys: number,
      ...args: unknown[]
    ) => {
      if (script === RENEW_CLAIM_LUA) {
        renewCalls += 1;
        return 0;
      }
      return (origEval as (...a: unknown[]) => Promise<unknown>)(script, numKeys, ...args);
    }) as never);

    await expect(s.findOrCreate('u-1')).rejects.toThrow(ClaimTransientError);
    expect(renewCalls).toBe(2);
    expect(r.store.get(REC(first.nonce))).toBe(recBefore);
    expect(r.store.get(IDX('u-1'))).toBe(idxBefore);
    expect(r.ttls.get(REC(first.nonce))).toBe(RELIEF_CLAIM_TTL_SECONDS);
    spy.mockRestore();
  });

  it('严格响应负例与 eval reject ⇒ ClaimTransientError，记录保持 issued、TTL/索引不变', async () => {
    const bads: unknown[] = [null, '', 2, -1, 1.5, '01', {}, [], true, 'ok'];
    for (const raw of bads) {
      const r = new FakeRedis();
      const s = new ClaimService(r as unknown as Redis);
      const first = await s.findOrCreate('u-1');
      r.ttls.set(REC(first.nonce), 100);
      r.ttls.set(IDX('u-1'), 100);
      const recBefore = r.store.get(REC(first.nonce));
      const spy = vi.spyOn(r, 'eval').mockResolvedValueOnce(raw);
      await expect(s.findOrCreate('u-1'), String(raw)).rejects.toThrow(ClaimTransientError);
      expect(r.store.get(REC(first.nonce))).toBe(recBefore);
      expect(r.store.get(IDX('u-1'))).toBe(first.nonce);
      expect(r.ttls.get(REC(first.nonce))).toBe(100);
      expect(r.ttls.get(IDX('u-1'))).toBe(100);
      spy.mockRestore();
    }
    const r = new FakeRedis();
    const s = new ClaimService(r as unknown as Redis);
    const first = await s.findOrCreate('u-1');
    r.ttls.set(REC(first.nonce), 100);
    r.ttls.set(IDX('u-1'), 100);
    const spy = vi.spyOn(r, 'eval').mockRejectedValueOnce(new Error('redis down'));
    await expect(s.findOrCreate('u-1')).rejects.toThrow(ClaimTransientError);
    expect(r.ttls.get(REC(first.nonce))).toBe(100);
    spy.mockRestore();
  });

  it('同实例并发 findOrCreate × markDone：done TTL 恒 172800、result 为 granted、绝不出现 done→900', async () => {
    for (let i = 0; i < 5; i += 1) {
      const r = new FakeRedis();
      const s1 = new ClaimService(r as unknown as Redis);
      const s2 = new ClaimService(r as unknown as Redis);
      const userId = `u-conc-${i}`;
      const { nonce } = await s1.findOrCreate(userId);
      await Promise.all([
        s1.findOrCreate(userId),
        s2.markDone(nonce, 'granted'),
      ]);
      expect(JSON.parse(r.store.get(REC(nonce)) ?? 'null'), `round ${i}`).toMatchObject({
        state: 'done',
        result: 'granted',
      });
      expect(r.ttls.get(REC(nonce)), `round ${i}`).toBe(RELIEF_CLAIM_DONE_TTL_SECONDS);
      const idx = r.store.get(IDX(userId)) ?? null;
      if (idx !== null) {
        expect(idx, `round ${i}`).not.toBe(nonce);
        expect(JSON.parse(r.store.get(REC(idx)) ?? 'null').state, `round ${i}`).toBe('issued');
      }
    }
  });
});

/* ==================================================================== *
 * ② 常量（⚙️C 逐字）
 * ==================================================================== */

describe('② 常量（⚙️C；不设配置键）', () => {
  it('RELIEF_CLAIM_TTL_SECONDS = 900 · RELIEF_CLAIM_DONE_TTL_SECONDS = 172800', () => {
    expect(RELIEF_CLAIM_TTL_SECONDS).toBe(900);
    expect(RELIEF_CLAIM_DONE_TTL_SECONDS).toBe(172800);
  });
});

/* ==================================================================== *
 * ③ findOrCreate（§2.6「找到或创建」）
 * ==================================================================== */

describe('③ findOrCreate（复用·续期·悬垂·条件删·竞败补偿）', () => {
  let redis: FakeRedis;
  let svc: ClaimService;

  beforeEach(() => {
    redis = new FakeRedis();
    svc = new ClaimService(redis as unknown as Redis);
  });

  it('首签：nonce 22 位 base64url（⚙️B）· date=今天(Asia/Shanghai) · 双键恰两键（键形逐字）、TTL 各 900（⚙️C）', async () => {
    const res = await svc.findOrCreate('u-1');
    expect(res.reused).toBe(false);
    expect(res.nonce).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(res.date).toBe(shanghaiToday());

    expect([...redis.store.keys()].sort()).toEqual([`relief:claim:u:u-1`, `relief:claim:${res.nonce}`].sort());
    expect(JSON.parse(redis.store.get(REC(res.nonce)) ?? 'null')).toEqual({
      userId: 'u-1',
      date: res.date,
      state: 'issued',
    });
    expect(redis.store.get(IDX('u-1'))).toBe(res.nonce);
    expect(redis.ttls.get(REC(res.nonce))).toBe(RELIEF_CLAIM_TTL_SECONDS);
    expect(redis.ttls.get(IDX('u-1'))).toBe(RELIEF_CLAIM_TTL_SECONDS);
  });

  it('复用同 nonce + 续期：两键 EXPIRE 同置回 900（窗起点=确认步骤；§2.6「EXPIRE 两键 = TTL」）', async () => {
    const first = await svc.findOrCreate('u-1');
    // 模拟窗内流逝（假库不做时间流逝——直接压 TTL 表）
    redis.ttls.set(REC(first.nonce), 100);
    redis.ttls.set(IDX('u-1'), 100);

    const second = await svc.findOrCreate('u-1');
    expect(second).toEqual({ nonce: first.nonce, date: first.date, reused: true });
    expect(redis.ttls.get(REC(first.nonce))).toBe(RELIEF_CLAIM_TTL_SECONDS);
    expect(redis.ttls.get(IDX('u-1'))).toBe(RELIEF_CLAIM_TTL_SECONDS);
  });

  it('连发 GET 键数不增（键数 O(用户数)）：连发 5 次恒同 nonce、恒 2 键', async () => {
    const first = await svc.findOrCreate('u-1');
    for (let i = 0; i < 4; i++) {
      const again = await svc.findOrCreate('u-1');
      expect(again.nonce).toBe(first.nonce);
      expect(again.reused).toBe(true);
    }
    expect(redis.store.size).toBe(2);
  });

  it('悬垂恢复①：索引在、记录不在（已过期）⇒ 新签且索引更新；悬垂索引被条件删、零孤儿', async () => {
    redis.store.set(IDX('u-1'), 'ghost-nonce-0000000000'); // 只留索引（记录从未写入/已过期）

    const res = await svc.findOrCreate('u-1');
    expect(res.reused).toBe(false);
    expect(res.nonce).not.toBe('ghost-nonce-0000000000');
    expect(redis.store.get(IDX('u-1'))).toBe(res.nonce);
    expect(redis.store.has(REC('ghost-nonce-0000000000'))).toBe(false);
    expect([...redis.store.keys()].sort()).toEqual([IDX('u-1'), REC(res.nonce)].sort());
  });

  it('悬垂恢复②：索引在、记录非 issued（done）⇒ 同样新签；旧 done 记录保留（48h 重投短路面不动）', async () => {
    redis.store.set(IDX('u-1'), 'stale-nonce-0000000000');
    redis.store.set(REC('stale-nonce-0000000000'), recordJson({ state: 'done', result: 'granted' }));

    const res = await svc.findOrCreate('u-1');
    expect(res.reused).toBe(false);
    expect(redis.store.get(IDX('u-1'))).toBe(res.nonce);
    expect(JSON.parse(redis.store.get(REC('stale-nonce-0000000000')) ?? 'null')).toMatchObject({
      state: 'done',
      result: 'granted',
    });
  });

  it('条件删·Lua 观察值比对层（交错一）：对手在 eval 前改写索引 ⇒ 当前值 ≠ 观察值 ⇒ 不删、按胜者复用', async () => {
    const opponent = redis.secondClient();
    const win = 'winner-nonce-000000000';
    redis.store.set(IDX('u-1'), 'ghost-nonce-0000000000'); // 悬垂（记录不在）
    // 注入窗口：下一次 eval 进入时、脚本执行前——脚本内「GET == ARGV[1]」比较层必须拦住。
    // 对手与真竞窗同形：条件删掉陈旧索引、再落自己的新索引（del + SET NX，先删后写）。
    redis.injectBefore(
      'eval',
      async () => {
        await opponent.del(IDX('u-1'));
        await opponent.set(REC(win), recordJson({ date: '2026-10-01' }), 'EX', RELIEF_CLAIM_TTL_SECONDS, 'NX');
        await opponent.set(IDX('u-1'), win, 'EX', RELIEF_CLAIM_TTL_SECONDS, 'NX');
      },
      { key: IDX('u-1') },
    );

    const res = await svc.findOrCreate('u-1');
    expect(res).toEqual({ nonce: win, date: '2026-10-01', reused: true }); // 胜者索引未被误删
    expect(redis.store.get(IDX('u-1'))).toBe(win);
    expect([...redis.store.keys()].sort()).toEqual([IDX('u-1'), REC(win)].sort()); // 自家瞬时记录已补偿
  });

  it('条件删·Lua 原子脚本 vs 新胜者索引（交错二）：对手在 eval 前改写并断言机制为单次 eval（无 WATCH）', async () => {
    const opponent = redis.secondClient();
    const win = 'winner-nonce-000000000';
    redis.store.set(IDX('u-1'), 'ghost-nonce-0000000000'); // 悬垂（记录不在）
    // 注入窗口：下一次 eval 进入时、脚本执行前——对手在观察后改写索引（条件删必须按当前值比对，不误删新索引）
    redis.injectBefore(
      'eval',
      async () => {
        // 对手（第二客户端）与真竞窗同形：先删掉陈旧索引、再落自己的新索引
        await opponent.del(IDX('u-1'));
        await opponent.set(REC(win), recordJson({ date: '2026-10-01' }), 'EX', RELIEF_CLAIM_TTL_SECONDS, 'NX');
        await opponent.set(IDX('u-1'), win, 'EX', RELIEF_CLAIM_TTL_SECONDS, 'NX');
      },
      { key: IDX('u-1') },
    );

    const res = await svc.findOrCreate('u-1');
    expect(res).toEqual({ nonce: win, date: '2026-10-01', reused: true });
    expect(redis.store.get(IDX('u-1'))).toBe(win);
    expect([...redis.store.keys()].sort()).toEqual([IDX('u-1'), REC(win)].sort());
    // 形态钉：条件删走 Lua eval（非裸 DEL——判别力由对照组/交错注入实跑自证）
    expect(
      redis.calls.some(
        (c) => c.op === 'eval' && c.key === IDX('u-1') && c.value === CONDITIONAL_DEL_CLAIM_INDEX_LUA,
      ),
    ).toBe(true);
    expect(redis.calls.some((c) => c.op === 'watch')).toBe(false);
  });

  it('竞败补偿：索引 NX 败 ⇒ 自家记录被 DEL（不留无人引用的记录），按胜者复用返回', async () => {
    const opponent = redis.secondClient();
    const win = 'winner-nonce-000000000';
    // 观察时索引缺失（对手在「自家记录 SET」瞬间才落子——竞窗后才可见）
    redis.injectBefore('set', async () => {
      await opponent.set(REC(win), recordJson({ date: '2026-10-01' }), 'EX', RELIEF_CLAIM_TTL_SECONDS, 'NX');
      await opponent.set(IDX('u-1'), win, 'EX', RELIEF_CLAIM_TTL_SECONDS, 'NX');
    });

    const res = await svc.findOrCreate('u-1');
    expect(res).toEqual({ nonce: win, date: '2026-10-01', reused: true });
    expect(redis.store.get(IDX('u-1'))).toBe(win);
    expect([...redis.store.keys()].sort()).toEqual([IDX('u-1'), REC(win)].sort()); // 自家记录已补偿删除
  });

  it('重试耗尽（两轮皆败）⇒ ClaimTransientError（上层 503 / 回调 5xx 统一出口）；两轮自家记录全补偿、零残留', async () => {
    const opponent = redis.secondClient();
    redis.injectBefore(
      'set',
      async () => {
        // 每次自家记录 SET 前，对手写回一个**悬垂**索引（记录不存在 ⇒ 下一轮同样败）
        await opponent.set(IDX('u-1'), 'ghost-nonce-0000000000', 'EX', RELIEF_CLAIM_TTL_SECONDS, 'NX');
      },
      { repeat: true },
    );

    await expect(svc.findOrCreate('u-1')).rejects.toThrow(ClaimTransientError);
    // 零残留：两轮自家记录全被补偿删除、悬垂索引被条件删（耗尽路径不留下任何键）
    expect(redis.store.size).toBe(0);
  });

  it('Redis 连接故障 ⇒ ClaimTransientError（统一出口，非裸抛）', async () => {
    redis.failKeys.add(IDX('u-1'));
    await expect(svc.findOrCreate('u-1')).rejects.toThrow(ClaimTransientError);
  });

  it('条件删 eval 失败/严格响应非法 ⇒ ClaimTransientError 且不改键、不建新记录', async () => {
    const cases: Array<[string, () => Promise<unknown>]> = [
      ['reject', async () => Promise.reject(new Error('redis down'))],
      ['null-resp', async () => null],
      ['empty-str', async () => ''],
      ['02', async () => '01'],
      ['2', async () => 2],
      ['neg', async () => -1],
      ['float', async () => 1.5],
      ['object', async () => ({})],
      ['bool', async () => true],
    ];
    for (const [name, impl] of cases) {
      const r = new FakeRedis();
      const s = new ClaimService(r as unknown as Redis);
      r.store.set(IDX('u-1'), 'ghost-nonce-0000000000'); // 悬垂索引，触发条件删 eval
      const spy = vi.spyOn(r, 'eval').mockImplementationOnce(impl as never);
      await expect(s.findOrCreate('u-1'), name).rejects.toThrow(ClaimTransientError);
      expect(r.store.get(IDX('u-1')), name).toBe('ghost-nonce-0000000000');
      expect([...r.store.keys()], name).toEqual([IDX('u-1')]); // 无新记录/无孤儿
      spy.mockRestore();
    }
  });
});

/* ==================================================================== *
 * ④ read（读取故障分类：'read-failure' 与 null 不得混同）
 * ==================================================================== */

describe('④ read（读取故障分类；⚙️ r3 🟡-6）', () => {
  let redis: FakeRedis;
  let svc: ClaimService;

  beforeEach(() => {
    redis = new FakeRedis();
    svc = new ClaimService(redis as unknown as Redis);
  });

  it('issued 记录 ⇒ {userId, date, state}（无 result 字段）', async () => {
    const { nonce } = await svc.findOrCreate('u-1');
    expect(await svc.read(nonce)).toEqual({ userId: 'u-1', date: shanghaiToday(), state: 'issued' });
  });

  it('done 记录 ⇒ state done + result（轮询读终态的载体）', async () => {
    redis.store.set(REC('done-nonce-00000000000'), recordJson({ state: 'done', result: 'replayed' }));
    expect(await svc.read('done-nonce-00000000000')).toEqual({
      userId: 'u-1',
      date: '2026-10-01',
      state: 'done',
      result: 'replayed',
    });
  });

  it("不存在 ⇒ null；读取故障 ⇒ 'read-failure' —— **不得混同**（同一用例双侧断言）", async () => {
    expect(await svc.read('never-existed-nonce00')).toBeNull();

    redis.store.set(REC('n1'), recordJson());
    redis.failKeys.add(REC('n1'));
    const failure = await svc.read('n1');
    expect(failure).toBe('read-failure'); // 瞬态：上层 5xx 可重投（不归 claim_invalid）
    expect(failure).not.toBeNull(); // 与「不存在」分类互斥
  });

  it('畸形记录（非 JSON / 形状不符 / result 不在值域）⇒ null（按「无凭证」——与 resolveClaim 的「畸形 ⇒ invalid」归类一致）', async () => {
    redis.store.set(REC('bad-json'), 'not-json{');
    redis.store.set(REC('bad-shape'), JSON.stringify({ userId: 'u-1' }));
    redis.store.set(REC('bad-result'), recordJson({ state: 'done', result: 'weird' }));
    expect(await svc.read('bad-json')).toBeNull();
    expect(await svc.read('bad-shape')).toBeNull();
    expect(await svc.read('bad-result')).toBeNull();
  });
});

/* ==================================================================== *
 * ⑤ markDone（条件写：仅 issued⇒done，EX 172800，DEL 索引）
 * ==================================================================== */

describe('⑤ markDone（条件写 done；§2.6 末条）', () => {
  let redis: FakeRedis;
  let svc: ClaimService;

  beforeEach(() => {
    redis = new FakeRedis();
    svc = new ClaimService(redis as unknown as Redis);
  });

  it('issued ⇒ done：记录 {userId, date, state:done, result} · TTL 换 172800（⚙️C）· 索引被删（done 落定删索引——⚙️E）', async () => {
    const { nonce } = await svc.findOrCreate('u-1');
    await svc.markDone(nonce, 'granted');

    expect(JSON.parse(redis.store.get(REC(nonce)) ?? 'null')).toEqual({
      userId: 'u-1',
      date: shanghaiToday(),
      state: 'done',
      result: 'granted',
    });
    expect(redis.ttls.get(REC(nonce))).toBe(RELIEF_CLAIM_DONE_TTL_SECONDS);
    expect(redis.store.has(IDX('u-1'))).toBe(false); // 索引删除（无自致悬垂）
  });

  it('done 后新签：findOrCreate 不复用 done 记录（新 nonce、索引更新、旧 48h 记录保留）', async () => {
    const first = await svc.findOrCreate('u-1');
    await svc.markDone(first.nonce, 'granted');

    const second = await svc.findOrCreate('u-1');
    expect(second.reused).toBe(false);
    expect(second.nonce).not.toBe(first.nonce);
    expect(redis.store.get(IDX('u-1'))).toBe(second.nonce);
    expect(JSON.parse(redis.store.get(REC(first.nonce)) ?? 'null')).toMatchObject({ state: 'done', result: 'granted' });
  });

  it('幂等：done ⇒ 再 markDone 不覆盖（仅 issued⇒done——重复投递/竞败后到达者不夺胜者 result）', async () => {
    const { nonce } = await svc.findOrCreate('u-1');
    await svc.markDone(nonce, 'granted');
    await svc.markDone(nonce, 'replayed'); // 晚到者
    expect(JSON.parse(redis.store.get(REC(nonce)) ?? 'null')).toMatchObject({ result: 'granted' });
  });

  it('并发竞败（预读后 eval 前记录已被对手改）⇒ Lua 返回 0：不覆盖胜者 result、不删索引', async () => {
    const opponent = redis.secondClient();
    const { nonce } = await svc.findOrCreate('u-1');

    redis.injectBefore(
      'eval',
      async () => {
        // 对手（另一并发回调）在预读后、eval 前抢先落 done:replayed
        await opponent.set(
          REC(nonce),
          recordJson({ date: shanghaiToday(), state: 'done', result: 'replayed' }),
          'EX',
          RELIEF_CLAIM_DONE_TTL_SECONDS,
        );
      },
      { key: REC(nonce) },
    );

    await svc.markDone(nonce, 'granted');
    expect(JSON.parse(redis.store.get(REC(nonce)) ?? 'null')).toMatchObject({ result: 'replayed' }); // 胜者优先
    expect(redis.store.has(IDX('u-1'))).toBe(true); // Lua 返回 0 ⇒ 未执行 DEL idx（对手未删索引）
  });

  it('markDone 走单次 MARK_CLAIM_DONE_LUA eval（带 done JSON/TTL 172800），无 WATCH/MULTI/EXEC', async () => {
    const { nonce } = await svc.findOrCreate('u-1');
    redis.calls.length = 0;
    const spy = vi.spyOn(redis, 'eval');

    await svc.markDone(nonce, 'replayed');
    expect(spy).toHaveBeenCalledTimes(1);
    const args = spy.mock.calls[0]!;
    expect(args[0]).toBe(MARK_CLAIM_DONE_LUA);
    expect(args[1]).toBe(2);
    expect(args[2]).toBe(REC(nonce));
    expect(args[3]).toBe(IDX('u-1'));
    expect(JSON.parse(String(args[4]))).toEqual({
      userId: 'u-1',
      date: shanghaiToday(),
      state: 'done',
      result: 'replayed',
    });
    expect(args[5]).toBe('u-1');
    expect(args[6]).toBe(shanghaiToday());
    expect(args[7]).toBe('172800');
    expect(redis.calls.some((c) => c.op === 'watch' || c.op === 'multi' || c.op === 'exec')).toBe(false);
    spy.mockRestore();
  });

  it('预读即短路（缺失/畸形/形状不符/非法 result/非 issued）⇒ 不调 eval、不写不删不抛', async () => {
    const cases: Array<[string, string | null]> = [
      ['missing', null],
      ['bad-json', 'not-json{'],
      ['bad-shape', JSON.stringify({ userId: 'u-1' })],
      ['bad-result', recordJson({ state: 'issued', result: 'weird' })],
      ['done', recordJson({ state: 'done', result: 'granted' })],
      ['array', '[1,2]'],
      ['null', 'null'],
    ];
    for (const [name, raw] of cases) {
      const r = new FakeRedis();
      const s = new ClaimService(r as unknown as Redis);
      if (raw !== null) r.store.set(REC(name), raw);
      r.store.set(IDX('u-1'), name);
      const spy = vi.spyOn(r, 'eval');
      await expect(s.markDone(name, 'granted'), name).resolves.toBeUndefined();
      expect(spy, name).not.toHaveBeenCalled();
      if (raw === null) expect(r.store.has(REC(name)), name).toBe(false);
      else expect(r.store.get(REC(name)), name).toBe(raw);
      expect(r.store.get(IDX('u-1')), name).toBe(name);
      spy.mockRestore();
    }
  });

  it('预读后 eval 前对手改记录：Lua 内 cjson/形状/state/字段/result 校验各分支均返回 0 不覆盖不删索引', async () => {
    const mutations: Array<[string, string]> = [
      ['done', recordJson({ state: 'done', result: 'replayed' })],
      ['weird-state', JSON.stringify({ userId: 'u-1', date: '2026-10-01', state: 'weird' })],
      ['malformed', 'not-json{'],
      ['array', '[1,2,3]'],
      ['null', 'null'],
      ['scalar', '123'],
      ['missing-user', JSON.stringify({ date: '2026-10-01', state: 'issued' })],
      ['user-mismatch', recordJson({ userId: 'u-other', state: 'issued' })],
      ['date-mismatch', recordJson({ date: '2026-10-02', state: 'issued' })],
      ['result-null', JSON.stringify({ userId: 'u-1', date: '2026-10-01', state: 'issued', result: null })],
      ['bad-result', recordJson({ state: 'issued', result: 'weird' })],
      ['trailing-garbage', '{"userId":"u-1","date":"2026-10-01","state":"issued"}garbage'],
    ];
    for (const [name, mutated] of mutations) {
      const r = new FakeRedis();
      const opponent = r.secondClient();
      const s = new ClaimService(r as unknown as Redis);
      const nonce = `n-${name}`;
      r.store.set(REC(nonce), recordJson({ state: 'issued' }));
      r.store.set(IDX('u-1'), nonce);
      r.injectBefore(
        'eval',
        async () => {
          await opponent.set(REC(nonce), mutated);
        },
        { key: REC(nonce) },
      );
      await expect(s.markDone(nonce, 'granted'), name).resolves.toBeUndefined();
      expect(r.store.get(REC(nonce)), name).toBe(mutated); // 胜者/被改值保持（含结果不被覆盖）
      expect(r.store.get(IDX('u-1')), name).toBe(nonce); // 索引未被删
    }
  });

  it('重复 markDone 第二次不调 eval、不覆盖；并发两 result 仅一个胜出且索引删除', async () => {
    const r = new FakeRedis();
    const s1 = new ClaimService(r as unknown as Redis);
    const s2 = new ClaimService(r as unknown as Redis);
    const { nonce } = await s1.findOrCreate('u-1');

    await Promise.all([s1.markDone(nonce, 'granted'), s2.markDone(nonce, 'replayed')]);
    const final = JSON.parse(r.store.get(REC(nonce)) ?? 'null');
    expect(final.state).toBe('done');
    expect(['granted', 'replayed']).toContain(final.result);
    expect(r.store.has(IDX('u-1'))).toBe(false);
    expect(r.ttls.get(REC(nonce))).toBe(RELIEF_CLAIM_DONE_TTL_SECONDS);

    const spy = vi.spyOn(r, 'eval');
    await s1.markDone(nonce, 'disabled');
    expect(spy).not.toHaveBeenCalled();
    expect(JSON.parse(r.store.get(REC(nonce)) ?? 'null').result).toBe(final.result);
    spy.mockRestore();
  });

  it('严格响应负例与 eval 失败 ⇒ ClaimTransientError，记录保持 issued、索引保留', async () => {
    const bads: unknown[] = [null, '', 2, -1, 1.5, '01', {}, [], true, 'ok'];
    for (const raw of bads) {
      const r = new FakeRedis();
      const s = new ClaimService(r as unknown as Redis);
      r.store.set(REC('n-resp'), recordJson({ state: 'issued' }));
      r.store.set(IDX('u-1'), 'n-resp');
      const spy = vi.spyOn(r, 'eval').mockResolvedValueOnce(raw);
      await expect(s.markDone('n-resp', 'granted'), String(raw)).rejects.toThrow(ClaimTransientError);
      expect(r.store.get(REC('n-resp'))).toContain('"state":"issued"');
      expect(r.store.get(IDX('u-1'))).toBe('n-resp');
      spy.mockRestore();
    }
    const r = new FakeRedis();
    const s = new ClaimService(r as unknown as Redis);
    r.store.set(REC('n-err'), recordJson({ state: 'issued' }));
    r.store.set(IDX('u-1'), 'n-err');
    const spy = vi.spyOn(r, 'eval').mockRejectedValueOnce(new Error('redis down'));
    await expect(s.markDone('n-err', 'granted')).rejects.toThrow(ClaimTransientError);
    expect(r.store.get(REC('n-err'))).toContain('"state":"issued"');
    expect(r.store.get(IDX('u-1'))).toBe('n-err');
    spy.mockRestore();
  });

  it('同实例并发 findOrCreate：多路并发收敛单 nonce、恰两键、无孤儿记录', async () => {
    const r = new FakeRedis();
    const s1 = new ClaimService(r as unknown as Redis);
    const s2 = new ClaimService(r as unknown as Redis);
    const results = await Promise.all([
      s1.findOrCreate('u-1'),
      s2.findOrCreate('u-1'),
      s1.findOrCreate('u-1'),
    ]);
    const nonces = new Set(results.map((x) => x.nonce));
    expect(nonces.size).toBe(1);
    const winner = [...nonces][0]!;
    expect([...r.store.keys()].sort()).toEqual([IDX('u-1'), REC(winner)].sort());
    expect(r.store.get(IDX('u-1'))).toBe(winner);
    expect(JSON.parse(r.store.get(REC(winner)) ?? 'null')).toMatchObject({
      userId: 'u-1',
      state: 'issued',
    });
  });

  it('记录不存在 ⇒ no-op（不建键、不抛——claim_invalid 不建键）', async () => {
    await svc.markDone('ghost-nonce-0000000000', 'granted');
    expect(redis.store.size).toBe(0);
  });

  it('Redis 连接故障 ⇒ ClaimTransientError（统一出口）', async () => {
    const { nonce } = await svc.findOrCreate('u-1');
    redis.failKeys.add(REC(nonce));
    await expect(svc.markDone(nonce, 'granted')).rejects.toThrow(ClaimTransientError);
  });
});

/* ==================================================================== *
 * ⑥ 日期口径（两处同源）与注册面
 * ==================================================================== */

describe('⑥ 日期口径（两处同源）与注册面', () => {
  let redis: FakeRedis;
  let svc: ClaimService;

  beforeEach(() => {
    redis = new FakeRedis();
    svc = new ClaimService(redis as unknown as Redis);
  });
  afterEach(() => {
    vi.useRealTimers(); // 跨日用例的 Date 假时钟兜底还原（异常路径也不漏）
  });

  it('date = Asia/Shanghai 签发日；复用续窗**不重锚**（跨 UTC 日界样本）——且与 reliefActionId 同源互证', async () => {
    vi.useFakeTimers();
    const beforeMidnight = new Date('2026-10-11T15:59:00Z'); // 沪 2026-10-11 23:59
    vi.setSystemTime(beforeMidnight);

    const first = await svc.findOrCreate('u-mid');
    expect(first.date).toBe('2026-10-11');
    // 同源互证：账本幂等锚内嵌的日期 == claim 签发日（两处同源判据——跨日界时若两处分歧，
    // 「凭证锚 A 日、账本查 B 日」会让回调判重放/发放错位）
    expect(reliefActionId('u-mid', beforeMidnight)).toBe(`relief:u-mid:${first.date}`);

    vi.setSystemTime(new Date('2026-10-11T16:01:00Z')); // 沪 2026-10-12 00:01
    const reused = await svc.findOrCreate('u-mid');
    expect(reused.nonce).toBe(first.nonce);
    expect(reused.reused).toBe(true);
    expect(reused.date).toBe('2026-10-11'); // 首发时刻固定——复用续窗不重锚（§2.6）

    const fresh = await svc.findOrCreate('u-mid-2'); // 另一用户在新的一天
    expect(fresh.date).toBe('2026-10-12');
  });

  it('注册面（T6/T11 教训）：`ClaimService` ∈ `AppModule.providers`（未注册 = 真容器解析注入即崩）', () => {
    const providers = Reflect.getMetadata('providers', AppModule) as unknown[];
    expect(providers).toContain(ClaimService);
  });
});
