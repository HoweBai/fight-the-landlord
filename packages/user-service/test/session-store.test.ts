import { describe, expect, it, vi } from 'vitest';
import {
  SESSION_INDEX_TTL_SECONDS,
  ISSUE_SESSION_PAIR_LUA,
  ROTATE_SESSION_LUA,
  REVOKE_ALL_SESSIONS_LUA,
  REVOKE_SESSION_FAMILY_LUA,
  escapeRedisGlob,
  issueSessionPair,
  normalizeSid,
  parseSessionSid,
  parseSessionVersion,
  readSessionVersion,
  revokeAllSessions,
  revokeSessionFamily,
  rotateSession,
  sessionIndexKey,
  sessionKey,
  sessionVersionKey,
  type IssueSessionPairParams,
  type RotateSessionParams,
} from '../src/auth/session-store';

describe('session-store（会话索引/版本唯一拼法）', () => {
  it('键名精确：session:{jti} / session:user:{userId} / session:user:{userId}:ver', () => {
    expect(sessionKey('jti-1')).toBe('session:jti-1');
    expect(sessionIndexKey('u1')).toBe('session:user:u1');
    expect(sessionVersionKey('u1')).toBe('session:user:u1:ver');
    expect(SESSION_INDEX_TTL_SECONDS).toBe(7 * 24 * 60 * 60);
  });

  it('parseSessionVersion：缺省 0、合法非负整数、非法值抛错（fail-closed）', () => {
    expect(parseSessionVersion(null)).toBe(0);
    expect(parseSessionVersion(undefined)).toBe(0);
    expect(parseSessionVersion('0')).toBe(0);
    expect(parseSessionVersion('3')).toBe(3);
    for (const bad of ['abc', '-1', '1.5', '*', '', ' 1', '1e3']) {
      expect(() => parseSessionVersion(bad), bad).toThrow(/invalid session version/);
    }
  });

  it('readSessionVersion 读取版本键；缺省/非法按契约处理', async () => {
    const redis = { get: vi.fn(async () => '7') } as any;
    await expect(readSessionVersion(redis, 'u1')).resolves.toBe(7);
    expect(redis.get).toHaveBeenCalledWith('session:user:u1:ver');

    const missing = { get: vi.fn(async () => null) } as any;
    await expect(readSessionVersion(missing, 'u1')).resolves.toBe(0);

    const bad = { get: vi.fn(async () => 'oops') } as any;
    await expect(readSessionVersion(bad, 'u1')).rejects.toThrow(/invalid session version/);
  });

  it('revokeAllSessions 调用 Lua（索引键/版本键/前缀），解析 [删除数, 新版本]', async () => {
    const redis = { eval: vi.fn(async () => [2, '5']) } as any;
    await expect(revokeAllSessions(redis, 'u1')).resolves.toEqual({ removed: 2, version: 5 });
    expect(redis.eval).toHaveBeenCalledWith(
      REVOKE_ALL_SESSIONS_LUA,
      2,
      'session:user:u1',
      'session:user:u1:ver',
      'session:',
    );
  });

  it('revokeAllSessions：响应形态异常抛错', async () => {
    const bad = { eval: vi.fn(async () => ['x', 'y']) } as any;
    await expect(revokeAllSessions(bad, 'u1')).rejects.toThrow(/invalid revokeAll response/);
  });

  it('REVOKE_ALL_SESSIONS_LUA 语义（fake Redis）：删索引内 jti + 清索引 + 版本 INCR', async () => {
    const store = new Map<string, string>();
    const sets = new Map<string, Set<string>>();
    store.set('session:a', '1');
    store.set('session:b', '1');
    store.set('session:other', '1');
    sets.set('session:user:u1', new Set(['a', 'b']));
    const redis = {
      eval: vi.fn(async (_script: string, _n: number, indexKey: string, verKey: string, prefix: string) => {
        const members = [...(sets.get(indexKey) ?? [])];
        for (const jti of members) store.delete(prefix + jti);
        sets.delete(indexKey);
        const ver = Number(store.get(verKey) ?? '0') + 1;
        store.set(verKey, String(ver));
        return [members.length, ver];
      }),
    } as any;

    await revokeAllSessions(redis, 'u1');
    expect(store.has('session:a')).toBe(false);
    expect(store.has('session:b')).toBe(false);
    expect(store.has('session:other')).toBe(true); // 其他用户不受影响
    expect(sets.has('session:user:u1')).toBe(false);
    expect(store.get('session:user:u1:ver')).toBe('1');
  });

  it('escapeRedisGlob：先转义反斜杠与 * ? [ ]（防 reauth 扫描误匹配）', () => {
    expect(escapeRedisGlob('u1')).toBe('u1');
    expect(escapeRedisGlob('a*b?c[d]')).toBe('a\\*b\\?c\\[d\\]');
    expect(escapeRedisGlob('a\\*')).toBe('a\\\\\\*');
  });
});

describe('session-store（会话族 sid 与撤销 Lua）', () => {
  it('normalizeSid / parseSessionSid：空/legacy 哨兵 ⇒ undefined，合法 sid 原样', () => {
    for (const raw of [null, undefined, '', '1', 1, {}]) {
      expect(normalizeSid(raw)).toBeUndefined();
    }
    expect(normalizeSid('sid-1')).toBe('sid-1');
    expect(normalizeSid('123e4567-e89b-42d3-a456-426614174000')).toBe(
      '123e4567-e89b-42d3-a456-426614174000',
    );

    expect(parseSessionSid(null)).toBeUndefined();
    expect(parseSessionSid(undefined)).toBeUndefined();
    expect(parseSessionSid('')).toBeUndefined();
    expect(parseSessionSid('1')).toBeUndefined();
    expect(parseSessionSid('sid-1')).toBe('sid-1');
  });

  it('REVOKE_SESSION_FAMILY_LUA 文本含索引扫描/删除/显式 jti 循环，不触碰版本', () => {
    expect(REVOKE_SESSION_FAMILY_LUA).toContain('SMEMBERS');
    expect(REVOKE_SESSION_FAMILY_LUA).toContain('GET');
    expect(REVOKE_SESSION_FAMILY_LUA).toContain('DEL');
    expect(REVOKE_SESSION_FAMILY_LUA).toContain('SREM');
    expect(REVOKE_SESSION_FAMILY_LUA).toContain('KEYS[1]');
    expect(REVOKE_SESSION_FAMILY_LUA).toContain('ARGV[1]');
    expect(REVOKE_SESSION_FAMILY_LUA).toContain('ARGV[2]');
    expect(REVOKE_SESSION_FAMILY_LUA).toContain('for j = 3, #ARGV');
    expect(REVOKE_SESSION_FAMILY_LUA).toContain('ARGV[j]');
    expect(REVOKE_SESSION_FAMILY_LUA).not.toContain('INCR');
  });

  it('revokeSessionFamily 调用 Lua（索引键/前缀/sid/显式 jti），非法 sid 不调用', async () => {
    const redis = { eval: vi.fn(async () => [1, '2']) } as any;
    await expect(revokeSessionFamily(redis, 'u1', 'sid-1', 'a1', 'r1')).resolves.toEqual({
      removed: 1,
      srem: 2,
    });
    expect(redis.eval).toHaveBeenCalledWith(
      REVOKE_SESSION_FAMILY_LUA,
      1,
      'session:user:u1',
      'session:',
      'sid-1',
      'a1',
      'r1',
    );

    await revokeSessionFamily(redis, 'u1', 'sid-1', 'a1');
    expect(redis.eval).toHaveBeenLastCalledWith(
      REVOKE_SESSION_FAMILY_LUA,
      1,
      'session:user:u1',
      'session:',
      'sid-1',
      'a1',
      '',
    );

    redis.eval.mockClear();
    for (const bad of ['', '1', 1 as never]) {
      await expect(
        revokeSessionFamily(redis, 'u1', bad, 'a1', 'r1'),
      ).rejects.toThrow(/invalid session family response/);
    }
    expect(redis.eval).not.toHaveBeenCalled();
  });

  it('revokeSessionFamily：严格解析响应（含稀疏数组/前导零/超安全整数）', async () => {
    const ok = { eval: vi.fn(async () => [0, 0]) } as any;
    await expect(revokeSessionFamily(ok, 'u1', 'sid-1', 'a1')).resolves.toEqual({
      removed: 0,
      srem: 0,
    });

    const sparse = new Array(2);
    const bads: unknown[] = [
      null,
      '',
      true,
      {},
      [],
      [1],
      [1, 2, 3],
      [-1, 0],
      [1.5, 0],
      ['abc', 0],
      ['01', 0],
      [9007199254740992, 0],
      sparse,
    ];
    for (const raw of bads) {
      const redis = { eval: vi.fn(async () => raw) } as any;
      await expect(revokeSessionFamily(redis, 'u1', 'sid-1', 'a1')).rejects.toThrow(
        /invalid session family response/,
      );
    }

    const erroring = { eval: vi.fn(async () => Promise.reject(new Error('redis down'))) } as any;
    await expect(revokeSessionFamily(erroring, 'u1', 'sid-1', 'a1')).rejects.toThrow('redis down');
  });

  it('fake Redis 语义：族撤销只删同 sid + 显式 jti，保留异 sid/legacy/其他用户/缺失键成员，幂等', async () => {
    const store = new Map<string, string>();
    const sets = new Map<string, Set<string>>();
    store.set('session:a1', 'sid-1');
    store.set('session:a2', 'sid-1');
    store.set('session:r2', 'sid-1');
    store.set('session:a3', 'sid-2');
    store.set('session:r3', 'sid-2');
    store.set('session:legacy', '1');
    store.set('session:other', 'sid-1');
    store.set('session:x1', 'sid-1');
    store.set('session:user:u1:ver', '3');
    sets.set('session:user:u1', new Set(['a1', 'a2', 'r2', 'a3', 'r3', 'legacy', 'ghost']));

    const redis = {
      eval: vi.fn(
        async (_script: string, _n: number, indexKey: string, prefix: string, sid: string, ...jtis: string[]) => {
          let removed = 0;
          let srem = 0;
          const members = [...(sets.get(indexKey) ?? [])];
          for (const m of members) {
            if (store.get(prefix + m) === sid) {
              if (store.delete(prefix + m)) removed += 1;
              if (sets.get(indexKey)?.delete(m)) srem += 1;
            }
          }
          for (const jti of jtis) {
            if (jti === '') continue;
            if (store.delete(prefix + jti)) removed += 1;
            if (sets.get(indexKey)?.delete(jti)) srem += 1;
          }
          if (sets.get(indexKey)?.size === 0) sets.delete(indexKey);
          return [removed, srem];
        },
      ),
    } as any;

    await expect(revokeSessionFamily(redis, 'u1', 'sid-1', 'a1', 'x1')).resolves.toEqual({
      removed: 4,
      srem: 3,
    });
    for (const k of ['a1', 'a2', 'r2', 'x1']) expect(store.has(`session:${k}`)).toBe(false);
    for (const k of ['a3', 'r3', 'legacy', 'other']) expect(store.get(`session:${k}`)).toBeTruthy();
    expect([...(sets.get('session:user:u1') ?? [])].sort()).toEqual(['a3', 'ghost', 'legacy', 'r3']);
    expect(store.get('session:user:u1:ver')).toBe('3');

    await expect(revokeSessionFamily(redis, 'u1', 'sid-1', 'a1', 'x1')).resolves.toEqual({
      removed: 0,
      srem: 0,
    });
  });
});


describe('session-store（ROTATE_SESSION_LUA 原子轮换）', () => {
  const params: RotateSessionParams = {
    userId: 'u1',
    oldRefreshJti: 'r1',
    expectedVersion: 2,
    newAccessJti: 'a2',
    newRefreshJti: 'r2',
    sessionValue: 'sid-1',
    accessTtl: 7200,
    refreshTtl: 604800,
    indexTtl: 604800,
  };

  /** 同步 JS 模拟两段 Lua 的真实语义（rotate + revokeSessionFamily）。 */
  function sessionFake() {
    const store = new Map<string, string>();
    const sets = new Map<string, Set<string>>();
    const ttl = new Map<string, number>();
    const redis = {
      store,
      sets,
      ttl,
      eval: vi.fn(async (script: string, _numKeys: number, ...args: string[]) => {
        if (script === ROTATE_SESSION_LUA) {
          const [kOld, kNewA, kNewR, kIdx, kVer, oldJti, expArg, newA, newR, sessionValue, aTtl, rTtl, iTtl] =
            args;
          const rawVer = store.get(kVer);
          let cur = 0;
          if (rawVer !== undefined) {
            if (!/^\d+$/.test(rawVer)) return ['invalid-version'];
            cur = Number(rawVer);
            if (!Number.isSafeInteger(cur)) return ['invalid-version'];
          }
          if (store.has(kIdx)) return ['invalid-state']; // 模拟索引键错类型（string）
          const expOk = expArg !== '' && /^\d+$/.test(expArg) && Number.isSafeInteger(Number(expArg));
          if (!expOk || cur !== Number(expArg)) {
            store.delete(kOld);
            ttl.delete(kOld);
            const s = sets.get(kIdx);
            s?.delete(oldJti);
            if (s && s.size === 0) sets.delete(kIdx);
            return ['expired'];
          }
          if (!store.has(kOld)) return ['expired'];
          store.delete(kOld);
          ttl.delete(kOld);
          const s = sets.get(kIdx) ?? new Set<string>();
          s.delete(oldJti);
          s.add(newA);
          s.add(newR);
          sets.set(kIdx, s);
          ttl.set(kIdx, Number(iTtl));
          store.set(kNewA, sessionValue);
          ttl.set(kNewA, Number(aTtl));
          store.set(kNewR, sessionValue);
          ttl.set(kNewR, Number(rTtl));
          return ['ok'];
        }
        if (script === REVOKE_SESSION_FAMILY_LUA) {
          const [indexKey, prefix, sid, ...jtis] = args;
          const s = sets.get(indexKey);
          let removed = 0;
          let srem = 0;
          for (const m of [...(s ?? [])]) {
            if (store.get(prefix + m) === sid) {
              if (store.delete(prefix + m)) {
                ttl.delete(prefix + m);
                removed += 1;
              }
              if (s?.delete(m)) srem += 1;
            }
          }
          for (const jti of jtis) {
            if (!jti) continue;
            if (store.delete(prefix + jti)) {
              ttl.delete(prefix + jti);
              removed += 1;
            }
            if (s?.delete(jti)) srem += 1;
          }
          if (s && s.size === 0) sets.delete(indexKey);
          return [removed, srem];
        }
        throw new Error('unexpected eval');
      }),
    };
    return redis;
  }

  it('脚本静态断言：含关键命令/下标/状态、不含 INCR、SADD 先于 SET、TYPE 预检先于失配清理', () => {
    for (const token of [
      'GET', 'TYPE', 'DEL', 'SREM', 'SADD', 'EXPIRE', 'SET',
      "'ok'", "'expired'", "'invalid-version'", "'invalid-state'",
      'KEYS[5]', 'ARGV[8]',
    ]) {
      expect(ROTATE_SESSION_LUA, token).toContain(token);
    }
    expect(ROTATE_SESSION_LUA).not.toContain('INCR');
    expect(ROTATE_SESSION_LUA.indexOf('SADD')).toBeLessThan(ROTATE_SESSION_LUA.indexOf("'SET', KEYS[2]"));
    expect(ROTATE_SESSION_LUA.indexOf("'TYPE', KEYS[4]")).toBeLessThan(
      ROTATE_SESSION_LUA.indexOf("redis.call('DEL', KEYS[1])"),
    );
  });

  it('rotateSession 调用参数逐字；expectedVersion 非法/负数编码为空串', async () => {
    const redis = { eval: vi.fn(async () => ['ok']) } as any;
    await expect(rotateSession(redis, params)).resolves.toBe('ok');
    expect(redis.eval).toHaveBeenLastCalledWith(
      ROTATE_SESSION_LUA,
      5,
      'session:r1',
      'session:a2',
      'session:r2',
      'session:user:u1',
      'session:user:u1:ver',
      'r1',
      '2',
      'a2',
      'r2',
      'sid-1',
      '7200',
      '604800',
      '604800',
    );

    for (const bad of [-1, 1.5, 9007199254740992, '2' as never, Number.NaN]) {
      await rotateSession(redis, { ...params, expectedVersion: bad });
      expect(redis.eval.mock.calls.at(-1)![8]).toBe('');
    }
  });

  it('严格解析脚本响应', async () => {
    const okExpired = { eval: vi.fn(async () => ['expired']) } as any;
    await expect(rotateSession(okExpired, params)).resolves.toBe('expired');

    const invalidVersion = { eval: vi.fn(async () => ['invalid-version']) } as any;
    await expect(rotateSession(invalidVersion, params)).rejects.toThrow(/invalid session version/);

    const invalidState = { eval: vi.fn(async () => ['invalid-state']) } as any;
    await expect(rotateSession(invalidState, params)).rejects.toThrow(/invalid rotate session state/);

    const bads: unknown[] = [null, '', true, {}, [], ['ok', 'x'], ['weird'], [1], new Array(1)];
    for (const raw of bads) {
      const redis = { eval: vi.fn(async () => raw) } as any;
      await expect(rotateSession(redis, params)).rejects.toThrow(/invalid rotate session response/);
    }

    const erroring = { eval: vi.fn(async () => Promise.reject(new Error('redis down'))) } as any;
    await expect(rotateSession(erroring, params)).rejects.toThrow('redis down');
  });

  it('fake 语义：成功轮换/版本失配清理/坏版本/坏索引/重放', async () => {
    const r = sessionFake();
    r.store.set('session:a1', 'sid-1');
    r.store.set('session:r1', 'sid-1');
    r.store.set('session:user:u1:ver', '2');
    r.sets.set('session:user:u1', new Set(['a1', 'r1']));

    await expect(rotateSession(r as any, params)).resolves.toBe('ok');
    expect(r.store.has('session:r1')).toBe(false);
    expect(r.store.get('session:a1')).toBe('sid-1'); // 旧 access 保留
    expect(r.store.get('session:a2')).toBe('sid-1');
    expect(r.store.get('session:r2')).toBe('sid-1');
    expect(r.ttl.get('session:a2')).toBe(7200);
    expect(r.ttl.get('session:r2')).toBe(604800);
    expect(r.ttl.get('session:user:u1')).toBe(604800);
    expect([...(r.sets.get('session:user:u1') ?? [])].sort()).toEqual(['a1', 'a2', 'r2']);
    expect(r.store.get('session:user:u1:ver')).toBe('2');

    // 重放：旧 refresh 已删 ⇒ expired 且不写新键/不改索引/TTL
    const indexBefore = [...(r.sets.get('session:user:u1') ?? [])].sort();
    const ttlBefore = new Map(r.ttl);
    await expect(
      rotateSession(r as any, { ...params, newAccessJti: 'x1', newRefreshJti: 'x2' }),
    ).resolves.toBe('expired');
    expect(r.store.has('session:x1')).toBe(false);
    expect(r.store.has('session:x2')).toBe(false);
    expect(r.store.has('session:a2')).toBe(true);
    expect([...(r.sets.get('session:user:u1') ?? [])].sort()).toEqual(indexBefore);
    expect(r.ttl).toEqual(ttlBefore);

    // 版本失配：清理旧 refresh + 索引，不写新键
    const m = sessionFake();
    m.store.set('session:a1', 'sid-1');
    m.store.set('session:r1', 'sid-1');
    m.store.set('session:user:u1:ver', '1');
    m.sets.set('session:user:u1', new Set(['a1', 'r1']));
    await expect(rotateSession(m as any, params)).resolves.toBe('expired');
    expect(m.store.has('session:r1')).toBe(false);
    expect(m.store.has('session:a1')).toBe(true);
    expect(m.store.has('session:a2')).toBe(false);
    expect([...(m.sets.get('session:user:u1') ?? [])]).toEqual(['a1']);
    expect(m.store.get('session:user:u1:ver')).toBe('1');

    // 坏版本值：invalid-version 且不改键
    const badVer = sessionFake();
    badVer.store.set('session:r1', 'sid-1');
    badVer.store.set('session:user:u1:ver', 'abc');
    badVer.sets.set('session:user:u1', new Set(['r1']));
    await expect(rotateSession(badVer as any, params)).rejects.toThrow(/invalid session version/);
    expect(badVer.store.has('session:r1')).toBe(true);
    expect(badVer.store.has('session:a2')).toBe(false);
    expect([...(badVer.sets.get('session:user:u1') ?? [])]).toEqual(['r1']);

    // 坏索引类型：invalid-state 且不改键（先于失配清理）
    const badIdx = sessionFake();
    badIdx.store.set('session:r1', 'sid-1');
    badIdx.store.set('session:user:u1:ver', '1'); // 同时版本失配
    badIdx.store.set('session:user:u1', 'not-a-set');
    await expect(rotateSession(badIdx as any, params)).rejects.toThrow(/invalid rotate session state/);
    expect(badIdx.store.has('session:r1')).toBe(true);
    expect(badIdx.store.has('session:a2')).toBe(false);
    expect(badIdx.store.get('session:user:u1')).toBe('not-a-set');
  });

  it('fake 语义：与 revokeSessionFamily 两串行序均不留同 sid 新对', async () => {
    const seed = () => {
      const r = sessionFake();
      r.store.set('session:a1', 'sid-1');
      r.store.set('session:r1', 'sid-1');
      r.store.set('session:user:u1:ver', '2');
      r.sets.set('session:user:u1', new Set(['a1', 'r1']));
      return r;
    };

    // 先 rotate 后族撤销：新对已入索引且值=sid ⇒ 同族全删
    const r1 = seed();
    await expect(rotateSession(r1 as any, params)).resolves.toBe('ok');
    await expect(revokeSessionFamily(r1 as any, 'u1', 'sid-1', 'a2', 'r2')).resolves.toEqual({
      removed: 3,
      srem: 3,
    });
    for (const k of ['a1', 'a2', 'r2']) expect(r1.store.has(`session:${k}`)).toBe(false);
    expect(r1.sets.has('session:user:u1')).toBe(false);

    // 先族撤销后 rotate：旧 refresh 已删 ⇒ expired 且无新键
    const r2 = seed();
    await expect(revokeSessionFamily(r2 as any, 'u1', 'sid-1', 'a1', 'r1')).resolves.toEqual({
      removed: 2,
      srem: 2,
    });
    await expect(rotateSession(r2 as any, params)).resolves.toBe('expired');
    expect(r2.store.has('session:a2')).toBe(false);
    expect(r2.store.has('session:r2')).toBe(false);
    expect(r2.store.has('session:r1')).toBe(false);
    expect(r2.sets.has('session:user:u1')).toBe(false);

    // 先族撤销后 rotate（仅 access 显式，索引已清但旧 refresh 已被族删除）同理
    const r3 = seed();
    await expect(revokeSessionFamily(r3 as any, 'u1', 'sid-1', 'a1')).resolves.toEqual({
      removed: 2,
      srem: 2,
    });
    await expect(rotateSession(r3 as any, params)).resolves.toBe('expired');
    expect(r3.store.has('session:a2')).toBe(false);
  });
});

describe('session-store（ISSUE_SESSION_PAIR_LUA 原子签发会话对，第十一批）', () => {
  const params: IssueSessionPairParams = {
    userId: 'u1',
    accessJti: 'a1',
    refreshJti: 'r1',
    sessionValue: 'sid-1',
    accessTtl: 7200,
    refreshTtl: 604800,
    indexTtl: 604800,
  };

  /** 同步 JS 模拟 ISSUE_SESSION_PAIR_LUA 的真实语义（TYPE 预检 → SADD → EXPIRE → 两 SET EX）。 */
  function issueFake() {
    const store = new Map<string, string>();
    const sets = new Map<string, Set<string>>();
    const ttl = new Map<string, number>();
    const redis = {
      store,
      sets,
      ttl,
      eval: vi.fn(async (script: string, _numKeys: number, ...args: string[]) => {
        if (script === ISSUE_SESSION_PAIR_LUA) {
          const [kA, kR, kIdx, sv, aTtl, rTtl, aJti, rJti, iTtl] = args;
          if (store.has(kIdx)) return ['invalid-state'];
          const set = sets.get(kIdx) ?? new Set<string>();
          set.add(aJti);
          set.add(rJti);
          sets.set(kIdx, set);
          ttl.set(kIdx, Number(iTtl));
          store.set(kA, sv);
          ttl.set(kA, Number(aTtl));
          store.set(kR, sv);
          ttl.set(kR, Number(rTtl));
          return ['ok'];
        }
        throw new Error('unexpected eval');
      }),
    };
    return redis;
  }

  it('脚本静态断言：TYPE 预检 + SADD/EXPIRE 索引 + 两次 SET EX + 返回 ok/invalid-state；无 DEL/INCR；索引写入先于会话键', () => {
    for (const token of [
      'TYPE',
      'SADD',
      'EXPIRE',
      'SET',
      "'EX'",
      "'ok'",
      "'invalid-state'",
      'KEYS[3]',
      'ARGV[4]',
      'ARGV[5]',
      'ARGV[6]',
    ]) {
      expect(ISSUE_SESSION_PAIR_LUA, token).toContain(token);
    }
    expect(ISSUE_SESSION_PAIR_LUA.match(/redis\.call\('SET'/g) ?? []).toHaveLength(2);
    expect(ISSUE_SESSION_PAIR_LUA).not.toContain('DEL');
    expect(ISSUE_SESSION_PAIR_LUA).not.toContain('INCR');
    expect(ISSUE_SESSION_PAIR_LUA.indexOf("'TYPE', KEYS[3]")).toBeLessThan(
      ISSUE_SESSION_PAIR_LUA.indexOf("redis.call('SADD'"),
    );
    expect(ISSUE_SESSION_PAIR_LUA.indexOf("'TYPE', KEYS[3]")).toBeLessThan(
      ISSUE_SESSION_PAIR_LUA.indexOf("redis.call('SET'"),
    );
    expect(ISSUE_SESSION_PAIR_LUA.indexOf("redis.call('SADD'")).toBeLessThan(
      ISSUE_SESSION_PAIR_LUA.indexOf("redis.call('SET'"),
    );
    expect(ISSUE_SESSION_PAIR_LUA.indexOf("redis.call('EXPIRE'")).toBeLessThan(
      ISSUE_SESSION_PAIR_LUA.indexOf("redis.call('SET'"),
    );
  });

  it('issueSessionPair 调用参数逐字（3 KEYS、6 ARGV）', async () => {
    const redis = { eval: vi.fn(async () => ['ok']) } as any;
    await expect(issueSessionPair(redis, params)).resolves.toBe('ok');
    expect(redis.eval).toHaveBeenLastCalledWith(
      ISSUE_SESSION_PAIR_LUA,
      3,
      'session:a1',
      'session:r1',
      'session:user:u1',
      'sid-1',
      '7200',
      '604800',
      'a1',
      'r1',
      '604800',
    );
  });

  it('严格解析响应：ok / invalid-state / 非法形态；eval reject 上抛', async () => {
    const ok = { eval: vi.fn(async () => ['ok']) } as any;
    await expect(issueSessionPair(ok, params)).resolves.toBe('ok');

    const badState = { eval: vi.fn(async () => ['invalid-state']) } as any;
    await expect(issueSessionPair(badState, params)).rejects.toThrow(
      /invalid issue session pair state/,
    );

    const bads: unknown[] = [null, '', true, {}, [], ['ok', 'x'], ['weird'], [1], new Array(1)];
    for (const raw of bads) {
      const redis = { eval: vi.fn(async () => raw) } as any;
      await expect(issueSessionPair(redis, params)).rejects.toThrow(
        /invalid issue session pair response/,
      );
    }

    const erroring = { eval: vi.fn(async () => Promise.reject(new Error('redis down'))) } as any;
    await expect(issueSessionPair(erroring, params)).rejects.toThrow('redis down');
  });

  it('fake 语义：成功签发两键值/TTL、索引成员/TTL、版本键不变；legacy 1；二次幂等不重复；索引已有成员保留', async () => {
    const r = issueFake();
    await expect(issueSessionPair(r as any, params)).resolves.toBe('ok');
    expect(r.store.get('session:a1')).toBe('sid-1');
    expect(r.store.get('session:r1')).toBe('sid-1');
    expect(r.ttl.get('session:a1')).toBe(7200);
    expect(r.ttl.get('session:r1')).toBe(604800);
    expect([...(r.sets.get('session:user:u1') ?? [])].sort()).toEqual(['a1', 'r1']);
    expect(r.ttl.get('session:user:u1')).toBe(SESSION_INDEX_TTL_SECONDS);
    expect(r.store.has(sessionVersionKey('u1'))).toBe(false);

    // 二次幂等：索引成员不重复、TTL 保持
    await expect(issueSessionPair(r as any, params)).resolves.toBe('ok');
    expect([...(r.sets.get('session:user:u1') ?? [])].sort()).toEqual(['a1', 'r1']);
    expect(r.ttl.get('session:user:u1')).toBe(SESSION_INDEX_TTL_SECONDS);

    // 索引已有其他成员保留
    r.sets.set('session:user:u1', new Set(['existing']));
    await expect(issueSessionPair(r as any, params)).resolves.toBe('ok');
    expect([...(r.sets.get('session:user:u1') ?? [])].sort()).toEqual(['a1', 'existing', 'r1']);

    // legacy 值 '1'
    const r2 = issueFake();
    await expect(
      issueSessionPair(r2 as any, { ...params, sessionValue: '1' }),
    ).resolves.toBe('ok');
    expect(r2.store.get('session:a1')).toBe('1');
    expect(r2.store.get('session:r1')).toBe('1');
    expect(r2.ttl.get('session:a1')).toBe(7200);
    expect(r2.ttl.get('session:r1')).toBe(604800);
  });

  it('fake 语义：坏索引类型（string）⇒ invalid-state 且零写入', async () => {
    const r = issueFake();
    r.store.set('session:user:u1', 'not-a-set');
    await expect(issueSessionPair(r as any, params)).rejects.toThrow(
      /invalid issue session pair state/,
    );
    expect(r.store.has('session:a1')).toBe(false);
    expect(r.store.has('session:r1')).toBe(false);
    expect(r.store.get('session:user:u1')).toBe('not-a-set');
    expect(r.sets.has('session:user:u1')).toBe(false);
    expect(r.ttl.size).toBe(0);
  });
});
