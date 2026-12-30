import { describe, expect, it, vi } from 'vitest';
import {
  SESSION_INDEX_TTL_SECONDS,
  REVOKE_ALL_SESSIONS_LUA,
  escapeRedisGlob,
  parseSessionVersion,
  readSessionVersion,
  revokeAllSessions,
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
