import { describe, expect, it, vi } from 'vitest';
import {
  SESSION_INDEX_TTL_SECONDS,
  REVOKE_ALL_SESSIONS_LUA,
  REVOKE_SESSION_FAMILY_LUA,
  escapeRedisGlob,
  normalizeSid,
  parseSessionSid,
  parseSessionVersion,
  readSessionVersion,
  revokeAllSessions,
  revokeSessionFamily,
  sessionIndexKey,
  sessionKey,
  sessionVersionKey,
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
