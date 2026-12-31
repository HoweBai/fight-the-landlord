import { describe, it, expect, vi, beforeEach } from 'vitest';
import { JwtService } from '@nestjs/jwt';
import { ErrCode } from '@fight-the-landlord/protocol';
import {
  TokenService,
  sessionKey,
  ACCESS_TOKEN_TTL_SECONDS,
  REFRESH_TOKEN_TTL_SECONDS,
} from '../src/auth/token.service';
import {
  REVOKE_ALL_SESSIONS_LUA,
  REVOKE_SESSION_FAMILY_LUA,
  SESSION_INDEX_TTL_SECONDS,
  sessionIndexKey,
  sessionVersionKey,
} from '../src/auth/session-store';
import { DomainError } from '../src/http/errors';

/** Redis 替身：支持 session 白名单、用户索引 SET、版本键与 revokeAll Lua 语义。 */
function fakeRedis() {
  const store = new Map<string, string>();
  const sets = new Map<string, Set<string>>();
  const ttl = new Map<string, number>();
  const api = {
    store,
    sets,
    ttl,
    set: vi.fn(async (key: string, v: string, ex?: string, seconds?: number) => {
      store.set(key, v);
      if (ex === 'EX' && typeof seconds === 'number') ttl.set(key, seconds);
      return 'OK';
    }),
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    del: vi.fn(async (...keys: string[]) => {
      let removed = 0;
      for (const key of keys) {
        const a = store.delete(key);
        const b = sets.delete(key);
        if (a || b) {
          removed += 1;
          ttl.delete(key);
        }
      }
      return removed;
    }),
    exists: vi.fn(async (key: string) => (store.has(key) || sets.has(key) ? 1 : 0)),
    sadd: vi.fn(async (key: string, ...members: string[]) => {
      const set = sets.get(key) ?? new Set<string>();
      let added = 0;
      for (const m of members) {
        if (!set.has(m)) {
          set.add(m);
          added += 1;
        }
      }
      sets.set(key, set);
      return added;
    }),
    srem: vi.fn(async (key: string, ...members: string[]) => {
      const set = sets.get(key);
      if (!set) return 0;
      let removed = 0;
      for (const m of members) {
        if (set.delete(m)) removed += 1;
      }
      if (set.size === 0) sets.delete(key);
      return removed;
    }),
    expire: vi.fn(async (key: string, seconds: number) => {
      if (!store.has(key) && !sets.has(key)) return 0;
      ttl.set(key, seconds);
      return 1;
    }),
    eval: vi.fn(async (script: string, _numKeys: number, ...args: string[]) => {
      if (script === REVOKE_SESSION_FAMILY_LUA) {
        const [indexKey, prefix, sid, accessJti, refreshJti] = args as [
          string,
          string,
          string,
          string,
          string,
        ];
        const set = sets.get(indexKey);
        let removed = 0;
        let srem = 0;
        for (const m of [...(set ?? [])]) {
          if (store.get(prefix + m) === sid) {
            if (store.delete(prefix + m)) removed += 1;
            if (set?.delete(m)) srem += 1;
          }
        }
        for (const jti of [accessJti, refreshJti]) {
          if (!jti) continue;
          if (store.delete(prefix + jti)) removed += 1;
          if (set?.delete(jti)) srem += 1;
        }
        if (set && set.size === 0) sets.delete(indexKey);
        return [removed, srem];
      }
      if (script !== REVOKE_ALL_SESSIONS_LUA) throw new Error('unexpected eval');
      const [indexKey, versionKey, prefix] = args as [string, string, string];
      const members = [...(sets.get(indexKey) ?? [])];
      for (const jti of members) store.delete(prefix + jti);
      sets.delete(indexKey);
      const version = Number(store.get(versionKey) ?? '0') + 1;
      store.set(versionKey, String(version));
      return [members.length, version];
    }),
  };
  return api as any;
}

describe('TokenService（§5.1 + 会话索引/版本/强制改密声明）', () => {
  let redis: ReturnType<typeof fakeRedis>;
  let service: TokenService;

  beforeEach(() => {
    redis = fakeRedis();
    service = new TokenService(new JwtService({ secret: 'test-secret' }), redis);
  });

  it('access 2h / refresh 7d，写两枚 session:{jti}，并登记用户索引+7d TTL+ver=0', async () => {
    const pair = await service.issuePair({ id: 'u1', phone: '13800000000' });
    const access = service.verify(pair.accessToken, 'access');
    const refresh = service.verify(pair.refreshToken, 'refresh');

    expect(redis.set).toHaveBeenCalledTimes(2);
    expect(access.exp - access.iat).toBe(ACCESS_TOKEN_TTL_SECONDS);
    expect(refresh.exp - refresh.iat).toBe(REFRESH_TOKEN_TTL_SECONDS);
    expect(redis.ttl.get(sessionKey(access.jti))).toBe(ACCESS_TOKEN_TTL_SECONDS);
    expect(redis.ttl.get(sessionKey(refresh.jti))).toBe(REFRESH_TOKEN_TTL_SECONDS);
    expect(access.ver).toBe(0);
    expect(refresh.ver).toBe(0);
    expect(access.mcp).toBeUndefined();
    expect(access.sid).toBeTruthy();
    expect(refresh.sid).toBe(access.sid);
    expect(redis.store.get(sessionKey(access.jti))).toBe(access.sid);
    expect(redis.store.get(sessionKey(refresh.jti))).toBe(access.sid);

    const indexKey = sessionIndexKey('u1');
    expect([...(redis.sets.get(indexKey) ?? [])].sort()).toEqual([access.jti, refresh.jti].sort());
    expect(redis.ttl.get(indexKey)).toBe(SESSION_INDEX_TTL_SECONDS);
  });

  it('mustChangePassword=true 签发 mcp:true；显式 expectedVersion 按快照签发（不读当前版本）', async () => {
    redis.store.set(sessionVersionKey('u1'), '3');
    const pair = await service.issuePair(
      { id: 'u1', phone: '13800000000', mustChangePassword: true },
      2,
    );
    const access = service.verify(pair.accessToken, 'access');
    const refresh = service.verify(pair.refreshToken, 'refresh');
    expect(access.ver).toBe(2);
    expect(refresh.ver).toBe(2);
    expect(access.mcp).toBe(true);
    expect(refresh.mcp).toBe(true);

    const normal = await service.issuePair({ id: 'u2', phone: '13800000001' });
    expect(service.verify(normal.accessToken, 'access').ver).toBe(0);
  });

  it('refresh token 不能当 access token 用（R24）', async () => {
    const pair = await service.issuePair({ id: 'u1', phone: '13800000000' });
    expect(() => service.verify(pair.refreshToken, 'access')).toThrow(/typ/);
  });

  it('轮换：旧 refresh 立即失效，新对保留 mcp 与同一 ver；索引移除旧 refresh', async () => {
    const first = await service.issuePair({
      id: 'u1',
      phone: '13800000000',
      mustChangePassword: true,
    });
    const firstRefresh = service.verify(first.refreshToken, 'refresh');
    const firstAccess = service.verify(first.accessToken, 'access');
    const rotated = await service.rotate(first.refreshToken);
    expect(rotated.ok).toBe(true);
    if (!rotated.ok) return;

    const nextAccess = service.verify(rotated.pair.accessToken, 'access');
    const nextRefresh = service.verify(rotated.pair.refreshToken, 'refresh');
    expect(nextAccess.mcp).toBe(true);
    expect(nextRefresh.mcp).toBe(true);
    expect(nextAccess.ver).toBe(firstAccess.ver);
    expect(nextRefresh.ver).toBe(firstAccess.ver);
    expect(nextAccess.sid).toBe(firstAccess.sid);
    expect(nextRefresh.sid).toBe(firstAccess.sid);
    expect(redis.store.get(sessionKey(nextAccess.jti))).toBe(firstAccess.sid);
    expect(redis.store.get(sessionKey(nextRefresh.jti))).toBe(firstAccess.sid);
    expect(redis.store.has(sessionKey(firstAccess.jti))).toBe(true);
    expect(redis.sets.get(sessionIndexKey('u1'))?.has(firstRefresh.jti)).toBe(false);
    expect(redis.sets.get(sessionIndexKey('u1'))?.has(nextAccess.jti)).toBe(true);
    expect(redis.sets.get(sessionIndexKey('u1'))?.has(nextRefresh.jti)).toBe(true);

    const again = await service.rotate(first.refreshToken); // 旧的重放
    expect(again.ok).toBe(false);
    expect((await service.rotate(rotated.pair.refreshToken)).ok).toBe(true);
  });

  it('轮换版本不匹配：返回 TOKEN_EXPIRED 且不发新对', async () => {
    const first = await service.issuePair({ id: 'u1', phone: '13800000000' });
    redis.store.set(sessionVersionKey('u1'), '1');
    const setBefore = redis.set.mock.calls.length;

    const rotated = await service.rotate(first.refreshToken);
    expect(rotated).toEqual({ ok: false, code: ErrCode.TOKEN_EXPIRED });
    expect(redis.set.mock.calls.length).toBe(setBefore);
  });

  it('轮换签发后版本变化（与 revokeAll 竞态）：清理新对并失败', async () => {
    const first = await service.issuePair({ id: 'u1', phone: '13800000000' });
    // rotate 读取版本 3 次：pre=0、del 后=0、签发后=1（模拟 revokeAll 插入）
    redis.get
      .mockResolvedValueOnce('0')
      .mockResolvedValueOnce('0')
      .mockResolvedValueOnce('1');

    const rotated = await service.rotate(first.refreshToken);
    expect(rotated).toEqual({ ok: false, code: ErrCode.TOKEN_EXPIRED });
    const index = redis.sets.get(sessionIndexKey('u1')) ?? new Set();
    // 除旧 access 外不应残留新签发的 jti
    expect(index.size).toBeLessThanOrEqual(1);
  });

  it('被吊销的 jti 不再活跃（登出语义）；revoke 提供 userId 时清索引成员', async () => {
    const pair = await service.issuePair({ id: 'u1', phone: '13800000000' });
    const claims = service.verify(pair.accessToken, 'access');
    expect(await service.isActive(claims.jti)).toBe(true);
    await service.revoke(claims.jti, 'u1');
    expect(await service.isActive(claims.jti)).toBe(false);
    expect(redis.sets.get(sessionIndexKey('u1'))?.has(claims.jti)).toBe(false);
  });

  it('revokeAll：删除索引全部 jti、清索引、版本 +1；旧令牌/轮换全部失效', async () => {
    const p1 = await service.issuePair({ id: 'u1', phone: '13800000000' });
    const p2 = await service.issuePair({ id: 'u1', phone: '13800000000' });
    const other = await service.issuePair({ id: 'u2', phone: '13800000001' });
    const a1 = service.verify(p1.accessToken, 'access');
    const r1 = service.verify(p1.refreshToken, 'refresh');
    const a2 = service.verify(p2.accessToken, 'access');
    const otherA = service.verify(other.accessToken, 'access');

    const res = await service.revokeAll('u1');
    expect(res).toEqual({ removed: 4, version: 1 });
    expect(redis.store.has(sessionKey(a1.jti))).toBe(false);
    expect(redis.store.has(sessionKey(r1.jti))).toBe(false);
    expect(redis.store.has(sessionKey(a2.jti))).toBe(false);
    expect(redis.sets.has(sessionIndexKey('u1'))).toBe(false);
    expect(redis.store.get(sessionVersionKey('u1'))).toBe('1');
    expect(redis.store.has(sessionKey(otherA.jti))).toBe(true);
    expect((await service.rotate(p1.refreshToken)).ok).toBe(false);
  });

  it('旧无索引会话在版本 +1 后 rotate 也被拒绝', async () => {
    const pair = await service.issuePair({ id: 'u1', phone: '13800000000' });
    const refresh = service.verify(pair.refreshToken, 'refresh');
    // 模拟上线前无索引：只保留 session:{jti}，无索引成员、无版本键
    redis.sets.delete(sessionIndexKey('u1'));
    redis.store.delete(sessionVersionKey('u1'));
    await service.revokeAll('u1'); // 版本置 1
    expect((await service.rotate(pair.refreshToken)).ok).toBe(false);
    expect(redis.store.has(sessionKey(refresh.jti))).toBe(false);
  });

  it('并发轮换：两个 rotate 同时进行，恰好一个 ok（旧 jti 必须被原子占用）', async () => {
    const first = await service.issuePair({ id: 'u1', phone: '13800000000' });
    const issuedBefore = redis.set.mock.calls.length;

    const [a, b] = await Promise.all([
      service.rotate(first.refreshToken),
      service.rotate(first.refreshToken),
    ]);

    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    expect(redis.set.mock.calls.length - issuedBefore).toBe(2);
    const loser = a.ok ? b : a;
    expect(loser.ok).toBe(false);
    if (!loser.ok) expect(loser.code).toBe(ErrCode.TOKEN_EXPIRED);
  });

  it('两次 issuePair 生成不同 sid；rotate 保留 sid；legacy refresh（无 sid/空串/1）轮换后仍无 sid 并写值 1', async () => {
    const a = await service.issuePair({ id: 'u1', phone: '13800000000' });
    const b = await service.issuePair({ id: 'u1', phone: '13800000000' });
    const aClaims = service.verify(a.accessToken, 'access');
    const bClaims = service.verify(b.accessToken, 'access');
    expect(aClaims.sid).toBeTruthy();
    expect(bClaims.sid).toBeTruthy();
    expect(aClaims.sid).not.toBe(bClaims.sid);

    const jwt = new JwtService({ secret: 'test-secret' });
    for (const [jti, sid] of [
      ['legacy-r', undefined],
      ['empty-r', ''],
      ['one-r', '1'],
    ] as const) {
      const token = jwt.sign(
        {
          sub: 'u1',
          phone: '13800000000',
          jti,
          typ: 'refresh',
          ver: 0,
          ...(sid !== undefined ? { sid } : {}),
        },
        { expiresIn: REFRESH_TOKEN_TTL_SECONDS },
      );
      redis.store.set(sessionKey(jti), '1');
      redis.sets.set(sessionIndexKey('u1'), new Set([...(redis.sets.get(sessionIndexKey('u1')) ?? []), jti]));
      const rotated = await service.rotate(token);
      expect(rotated.ok, jti).toBe(true);
      if (!rotated.ok) continue;
      const na = service.verify(rotated.pair.accessToken, 'access');
      const nr = service.verify(rotated.pair.refreshToken, 'refresh');
      expect(na.sid, jti).toBeUndefined();
      expect(nr.sid, jti).toBeUndefined();
      expect(redis.store.get(sessionKey(na.jti)), jti).toBe('1');
      expect(redis.store.get(sessionKey(nr.jti)), jti).toBe('1');
    }
  });

  it('sessionState：缺键/undefined/legacy/空串/带 sid；Redis 故障 ⇒ 503', async () => {
    await expect(service.sessionState('missing')).resolves.toEqual({ present: false });

    redis.get.mockResolvedValueOnce(null as never);
    await expect(service.sessionState('null-key')).resolves.toEqual({ present: false });
    redis.get.mockResolvedValueOnce(undefined as never);
    await expect(service.sessionState('undefined-key')).resolves.toEqual({ present: false });

    redis.store.set(sessionKey('legacy-jti'), '1');
    await expect(service.sessionState('legacy-jti')).resolves.toEqual({ present: true });
    redis.store.set(sessionKey('empty-jti'), '');
    await expect(service.sessionState('empty-jti')).resolves.toEqual({ present: true });
    redis.store.set(sessionKey('sid-jti'), 'sid-1');
    await expect(service.sessionState('sid-jti')).resolves.toEqual({
      present: true,
      sid: 'sid-1',
    });

    redis.get.mockRejectedValueOnce(new Error('redis down'));
    await expect(service.sessionState('sid-jti')).rejects.toMatchObject({
      code: ErrCode.UPSTREAM_UNAVAILABLE,
    });
  });

  it('revokeFamily：删除同 sid 全部（含旧轮换 access）+ 显式 jti，保留其他 sid；非法/故障 ⇒ 503', async () => {
    const p1 = await service.issuePair({ id: 'u1', phone: '13800000000' });
    const a1 = service.verify(p1.accessToken, 'access');
    const rotated = await service.rotate(p1.refreshToken);
    expect(rotated.ok).toBe(true);
    if (!rotated.ok) return;
    const a2 = service.verify(rotated.pair.accessToken, 'access');
    const r2 = service.verify(rotated.pair.refreshToken, 'refresh');
    const p3 = await service.issuePair({ id: 'u1', phone: '13800000000' });
    const a3 = service.verify(p3.accessToken, 'access');

    await expect(service.revokeFamily(a2.jti, r2.jti, 'u1', a2.sid as string)).resolves.toEqual({
      removed: 3,
      srem: 3,
    });
    expect(redis.store.has(sessionKey(a1.jti))).toBe(false);
    expect(redis.store.has(sessionKey(a2.jti))).toBe(false);
    expect(redis.store.has(sessionKey(r2.jti))).toBe(false);
    expect(redis.store.has(sessionKey(a3.jti))).toBe(true);
    const index = redis.sets.get(sessionIndexKey('u1')) ?? new Set();
    expect(index.has(a1.jti)).toBe(false);
    expect(index.has(a2.jti)).toBe(false);
    expect(index.has(r2.jti)).toBe(false);
    expect(index.has(a3.jti)).toBe(true);

    redis.eval.mockRejectedValueOnce(new Error('redis down'));
    await expect(service.revokeFamily(a2.jti, r2.jti, 'u1', 'sid-1')).rejects.toMatchObject({
      code: ErrCode.UPSTREAM_UNAVAILABLE,
    });
    redis.eval.mockResolvedValueOnce(['x', 0]);
    await expect(service.revokeFamily(a2.jti, r2.jti, 'u1', 'sid-1')).rejects.toMatchObject({
      code: ErrCode.UPSTREAM_UNAVAILABLE,
    });
    redis.eval.mockClear();
    await expect(service.revokeFamily(a2.jti, r2.jti, 'u1', '')).rejects.toMatchObject({
      code: ErrCode.UPSTREAM_UNAVAILABLE,
    });
    await expect(service.revokeFamily(a2.jti, r2.jti, 'u1', '1')).rejects.toMatchObject({
      code: ErrCode.UPSTREAM_UNAVAILABLE,
    });
    expect(redis.eval).not.toHaveBeenCalled();
  });

  it('Redis 故障：currentVersion/issuePair/rotate/revokeAll 抛 DomainError(UPSTREAM_UNAVAILABLE) 而非裸错', async () => {
    redis.get.mockRejectedValueOnce(new Error('down'));
    await expect(service.currentVersion('u1')).rejects.toMatchObject({
      code: ErrCode.UPSTREAM_UNAVAILABLE,
    });

    redis.set.mockRejectedValueOnce(new Error('down'));
    await expect(service.issuePair({ id: 'u1', phone: '1' }, 0)).rejects.toMatchObject({
      code: ErrCode.UPSTREAM_UNAVAILABLE,
    });

    const first = await service.issuePair({ id: 'u1', phone: '1' });
    redis.del.mockRejectedValueOnce(new Error('down'));
    await expect(service.rotate(first.refreshToken)).rejects.toMatchObject({
      code: ErrCode.UPSTREAM_UNAVAILABLE,
    });

    redis.eval.mockRejectedValueOnce(new Error('down'));
    await expect(service.revokeAll('u1')).rejects.toMatchObject({
      code: ErrCode.UPSTREAM_UNAVAILABLE,
    });
    expect(new DomainError(ErrCode.UPSTREAM_UNAVAILABLE, 'x')).toBeInstanceOf(DomainError);
  });
});
