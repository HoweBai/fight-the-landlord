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
  ISSUE_SESSION_PAIR_LUA,
  REVOKE_ALL_SESSIONS_LUA,
  REVOKE_SESSION_FAMILY_LUA,
  ROTATE_SESSION_LUA,
  SESSION_INDEX_TTL_SECONDS,
  issueSessionPair,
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
      if (script === ISSUE_SESSION_PAIR_LUA) {
        const [kA, kR, kIdx, sv, aTtl, rTtl, aJti, rJti, iTtl] = args as string[];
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
      if (script === ROTATE_SESSION_LUA) {
        const [kOld, kNewA, kNewR, kIdx, kVer, oldJti, expArg, newA, newR, sv, aTtl, rTtl, iTtl] =
          args as string[];
        const rawVer = store.get(kVer);
        let cur = 0;
        if (rawVer !== undefined) {
          if (!/^\d+$/.test(rawVer)) return ['invalid-version'];
          cur = Number(rawVer);
          if (!Number.isSafeInteger(cur)) return ['invalid-version'];
        }
        if (store.has(kIdx)) return ['invalid-state'];
        const expOk = expArg !== '' && /^\d+$/.test(expArg) && Number.isSafeInteger(Number(expArg));
        const set = sets.get(kIdx);
        if (!expOk || cur !== Number(expArg)) {
          store.delete(kOld);
          ttl.delete(kOld);
          set?.delete(oldJti);
          if (set && set.size === 0) sets.delete(kIdx);
          return ['expired'];
        }
        if (!store.has(kOld)) return ['expired'];
        store.delete(kOld);
        ttl.delete(kOld);
        const s = set ?? new Set<string>();
        s.delete(oldJti);
        s.add(newA);
        s.add(newR);
        sets.set(kIdx, s);
        ttl.set(kIdx, Number(iTtl));
        store.set(kNewA, sv);
        ttl.set(kNewA, Number(aTtl));
        store.set(kNewR, sv);
        ttl.set(kNewR, Number(rTtl));
        return ['ok'];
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

  it('access 2h / refresh 7d：单次 eval（ISSUE_SESSION_PAIR_LUA）签发两枚 session:{jti} + 用户索引+7d TTL+ver=0', async () => {
    const pair = await service.issuePair({ id: 'u1', phone: '13800000000' });
    const access = service.verify(pair.accessToken, 'access');
    const refresh = service.verify(pair.refreshToken, 'refresh');

    expect(redis.eval).toHaveBeenCalledTimes(1);
    expect(redis.eval).toHaveBeenCalledWith(
      ISSUE_SESSION_PAIR_LUA,
      3,
      sessionKey(access.jti),
      sessionKey(refresh.jti),
      sessionIndexKey('u1'),
      access.sid,
      String(ACCESS_TOKEN_TTL_SECONDS),
      String(REFRESH_TOKEN_TTL_SECONDS),
      access.jti,
      refresh.jti,
      String(SESSION_INDEX_TTL_SECONDS),
    );
    expect(redis.set).not.toHaveBeenCalled();
    expect(redis.sadd).not.toHaveBeenCalled();
    expect(redis.expire).not.toHaveBeenCalled();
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
    expect(access.sid).toBeTruthy();
    expect(refresh.sid).toBe(access.sid);
    expect(redis.store.get(sessionKey(access.jti))).toBe(access.sid);
    expect(redis.store.get(sessionKey(refresh.jti))).toBe(access.sid);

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
    redis.eval.mockClear();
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
    expect(redis.eval).toHaveBeenCalledTimes(1);
    expect(redis.eval.mock.calls[0]![0]).toBe(ROTATE_SESSION_LUA);

    const again = await service.rotate(first.refreshToken); // 旧的重放
    expect(again.ok).toBe(false);
    expect((await service.rotate(rotated.pair.refreshToken)).ok).toBe(true);
  });

  it('轮换版本不匹配：返回 TOKEN_EXPIRED、清理旧 refresh、无新对（单次 eval）', async () => {
    const first = await service.issuePair({ id: 'u1', phone: '13800000000' });
    const firstAccess = service.verify(first.accessToken, 'access');
    const firstRefresh = service.verify(first.refreshToken, 'refresh');
    redis.store.set(sessionVersionKey('u1'), '1');
    const setBefore = redis.set.mock.calls.length;
    redis.eval.mockClear();

    const rotated = await service.rotate(first.refreshToken);
    expect(rotated).toEqual({ ok: false, code: ErrCode.TOKEN_EXPIRED });
    expect(redis.set.mock.calls.length).toBe(setBefore);
    expect(redis.eval).toHaveBeenCalledTimes(1);
    expect(redis.eval.mock.calls[0]![0]).toBe(ROTATE_SESSION_LUA);
    expect(redis.store.has(sessionKey(firstRefresh.jti))).toBe(false);
    expect(redis.store.has(sessionKey(firstAccess.jti))).toBe(true);
    expect([...(redis.sets.get(sessionIndexKey('u1')) ?? [])]).toEqual([firstAccess.jti]);
  });

  it('revokeAll 在 rotate 之前：版本失配拒绝且不写新对', async () => {
    const first = await service.issuePair({ id: 'u1', phone: '13800000000' });
    await service.revokeAll('u1');
    const keysBefore = [...redis.store.keys()].sort();
    redis.eval.mockClear();

    const rotated = await service.rotate(first.refreshToken);
    expect(rotated).toEqual({ ok: false, code: ErrCode.TOKEN_EXPIRED });
    expect([...redis.store.keys()].sort()).toEqual(keysBefore);
    expect(redis.sets.has(sessionIndexKey('u1'))).toBe(false);
    expect(redis.eval).toHaveBeenCalledTimes(1);
    expect(redis.eval.mock.calls[0]![0]).toBe(ROTATE_SESSION_LUA);
  });

  it('rotate 成功后 revokeAll：新对随索引删除、版本递增使新令牌失效且旧 refresh 重放拒绝', async () => {
    const first = await service.issuePair({ id: 'u1', phone: '13800000000' });
    const rotated = await service.rotate(first.refreshToken);
    expect(rotated.ok).toBe(true);
    if (!rotated.ok) return;
    const nextAccess = service.verify(rotated.pair.accessToken, 'access');
    const nextRefresh = service.verify(rotated.pair.refreshToken, 'refresh');

    await expect(service.revokeAll('u1')).resolves.toEqual({ removed: 3, version: 1 });
    expect(await service.isActive(nextAccess.jti)).toBe(false);
    expect(await service.isActive(nextRefresh.jti)).toBe(false);
    expect(redis.store.get(sessionVersionKey('u1'))).toBe('1');
    expect((await service.rotate(first.refreshToken)).ok).toBe(false);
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
    const firstAccess = service.verify(first.accessToken, 'access');
    const firstRefresh = service.verify(first.refreshToken, 'refresh');
    const issuedBefore = redis.set.mock.calls.length;
    redis.eval.mockClear();

    const [a, b] = await Promise.all([
      service.rotate(first.refreshToken),
      service.rotate(first.refreshToken),
    ]);

    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    expect(redis.set.mock.calls.length - issuedBefore).toBe(0); // rotate 不逐条 set
    expect(redis.eval.mock.calls.filter((c: unknown[]) => c[0] === ROTATE_SESSION_LUA)).toHaveLength(2);
    const winner = a.ok ? a : b;
    const loser = a.ok ? b : a;
    expect(loser.ok).toBe(false);
    if (!loser.ok) expect(loser.code).toBe(ErrCode.TOKEN_EXPIRED);
    if (!winner.ok) return;
    const na = service.verify(winner.pair.accessToken, 'access');
    const nr = service.verify(winner.pair.refreshToken, 'refresh');
    expect(redis.store.get(sessionKey(na.jti))).toBe(firstAccess.sid);
    expect(redis.store.get(sessionKey(nr.jti))).toBe(firstAccess.sid);
    expect(redis.store.has(sessionKey(firstRefresh.jti))).toBe(false);
    const index = redis.sets.get(sessionIndexKey('u1')) ?? new Set();
    expect(index.has(firstRefresh.jti)).toBe(false);
    expect(index.has(firstAccess.jti)).toBe(true);
    expect(index.has(na.jti)).toBe(true);
    expect(index.has(nr.jti)).toBe(true);
    expect(index.size).toBe(3);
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
      expect(redis.eval.mock.calls.at(-1)![0], jti).toBe(ROTATE_SESSION_LUA);
      expect(redis.eval.mock.calls.at(-1)![11], jti).toBe('1');
    }
  });

  it('rotate 保留 ver/mcp/sid；单次 eval 不改用 set/del/sadd/srem/expire', async () => {
    const jwt = new JwtService({ secret: 'test-secret' });
    const oldJti = 'rr-mcp-1';
    const token = jwt.sign(
      { sub: 'u1', phone: '13800000000', jti: oldJti, typ: 'refresh', ver: 2, mcp: true, sid: 'sid-x' },
      { expiresIn: REFRESH_TOKEN_TTL_SECONDS },
    );
    redis.store.set(sessionVersionKey('u1'), '2');
    redis.store.set(sessionKey(oldJti), 'sid-x');
    redis.sets.set(sessionIndexKey('u1'), new Set([oldJti]));
    redis.set.mockClear();
    redis.del.mockClear();
    redis.sadd.mockClear();
    redis.srem.mockClear();
    redis.expire.mockClear();
    redis.eval.mockClear();

    const rotated = await service.rotate(token);
    expect(rotated.ok).toBe(true);
    if (!rotated.ok) return;
    const na = service.verify(rotated.pair.accessToken, 'access');
    const nr = service.verify(rotated.pair.refreshToken, 'refresh');
    expect(na.ver).toBe(2);
    expect(nr.ver).toBe(2);
    expect(na.mcp).toBe(true);
    expect(nr.mcp).toBe(true);
    expect(na.sid).toBe('sid-x');
    expect(nr.sid).toBe('sid-x');
    expect(redis.store.get(sessionKey(na.jti))).toBe('sid-x');
    expect(redis.store.get(sessionKey(nr.jti))).toBe('sid-x');
    expect(redis.ttl.get(sessionKey(na.jti))).toBe(ACCESS_TOKEN_TTL_SECONDS);
    expect(redis.ttl.get(sessionKey(nr.jti))).toBe(REFRESH_TOKEN_TTL_SECONDS);
    expect(redis.eval).toHaveBeenCalledTimes(1);
    expect(redis.eval.mock.calls[0]![0]).toBe(ROTATE_SESSION_LUA);
    expect(redis.set).not.toHaveBeenCalled();
    expect(redis.del).not.toHaveBeenCalled();
    expect(redis.sadd).not.toHaveBeenCalled();
    expect(redis.srem).not.toHaveBeenCalled();
    expect(redis.expire).not.toHaveBeenCalled();
  });

  it('rotate 异常/非法响应 ⇒ 503；EVAL 响应丢失 ⇒ 503 且旧 refresh 已消费、新对已写并索引但未返回', async () => {
    const first = await service.issuePair({ id: 'u1', phone: '13800000000' });
    const firstRefresh = service.verify(first.refreshToken, 'refresh');
    for (const raw of [['invalid-version'], ['invalid-state'], ['weird'], null, []]) {
      redis.eval.mockResolvedValueOnce(raw);
      await expect(service.rotate(first.refreshToken)).rejects.toMatchObject({
        code: ErrCode.UPSTREAM_UNAVAILABLE,
      });
    }
    // 上面 mock 只覆盖一次响应，旧 refresh 仍在（未真正执行脚本）
    expect(redis.store.has(sessionKey(firstRefresh.jti))).toBe(true);

    const orig = redis.eval.getMockImplementation()!;
    redis.eval.mockImplementationOnce(async (...args: unknown[]) => {
      await (orig as (...a: unknown[]) => Promise<unknown>)(...args);
      throw new Error('response lost');
    });
    await expect(service.rotate(first.refreshToken)).rejects.toMatchObject({
      code: ErrCode.UPSTREAM_UNAVAILABLE,
    });
    expect(redis.store.has(sessionKey(firstRefresh.jti))).toBe(false);
    const sessionKeys = [...redis.store.keys()].filter(
      (k) => k.startsWith('session:') && !k.startsWith('session:user:'),
    );
    expect(sessionKeys).toHaveLength(3); // 旧 access + 新 access + 新 refresh
    const retry = await service.rotate(first.refreshToken);
    expect(retry).toEqual({ ok: false, code: ErrCode.TOKEN_EXPIRED });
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

  it('issueSessionPair legacy 值 1：直调写两键 1/TTL/索引；issuePairAtVersion 无 sid 同样写 1 且令牌无 sid', async () => {
    const r = fakeRedis();
    await expect(
      issueSessionPair(r, {
        userId: 'u-leg',
        accessJti: 'la',
        refreshJti: 'lr',
        sessionValue: '1',
        accessTtl: ACCESS_TOKEN_TTL_SECONDS,
        refreshTtl: REFRESH_TOKEN_TTL_SECONDS,
        indexTtl: SESSION_INDEX_TTL_SECONDS,
      }),
    ).resolves.toBe('ok');
    expect(r.store.get(sessionKey('la'))).toBe('1');
    expect(r.store.get(sessionKey('lr'))).toBe('1');
    expect(r.ttl.get(sessionKey('la'))).toBe(ACCESS_TOKEN_TTL_SECONDS);
    expect(r.ttl.get(sessionKey('lr'))).toBe(REFRESH_TOKEN_TTL_SECONDS);
    expect([...(r.sets.get(sessionIndexKey('u-leg')) ?? [])].sort()).toEqual(['la', 'lr']);

    const svc = new TokenService(new JwtService({ secret: 'test-secret' }), r);
    const pair = await (
      svc as unknown as {
        issuePairAtVersion: (
          u: { id: string; phone: string },
          v: number,
          sid?: string,
        ) => Promise<{ accessToken: string; refreshToken: string }>;
      }
    ).issuePairAtVersion({ id: 'u-leg2', phone: '1' }, 0, undefined);
    const a = svc.verify(pair.accessToken, 'access');
    const rf = svc.verify(pair.refreshToken, 'refresh');
    expect(a.sid).toBeUndefined();
    expect(rf.sid).toBeUndefined();
    expect(r.store.get(sessionKey(a.jti))).toBe('1');
    expect(r.store.get(sessionKey(rf.jti))).toBe('1');
    expect(r.ttl.get(sessionKey(a.jti))).toBe(ACCESS_TOKEN_TTL_SECONDS);
    expect(r.ttl.get(sessionKey(rf.jti))).toBe(REFRESH_TOKEN_TTL_SECONDS);
    expect([...(r.sets.get(sessionIndexKey('u-leg2')) ?? [])].sort()).toEqual(
      [a.jti, rf.jti].sort(),
    );
  });

  it('issuePair 严格响应/非法响应/坏索引类型 ⇒ 503 且不返回令牌、不半写会话键', async () => {
    for (const raw of [['invalid-state'], ['weird'], null, [], ['ok', 'x'], {}, true]) {
      const r = fakeRedis();
      const svc = new TokenService(new JwtService({ secret: 'test-secret' }), r);
      r.eval.mockResolvedValueOnce(raw);
      await expect(svc.issuePair({ id: 'u1', phone: '1' }, 0), String(raw)).rejects.toMatchObject({
        code: ErrCode.UPSTREAM_UNAVAILABLE,
      });
    }

    const r = fakeRedis();
    const svc = new TokenService(new JwtService({ secret: 'test-secret' }), r);
    r.store.set(sessionIndexKey('u1'), 'not-a-set');
    await expect(svc.issuePair({ id: 'u1', phone: '1' }, 0)).rejects.toMatchObject({
      code: ErrCode.UPSTREAM_UNAVAILABLE,
    });
    const sessionKeys = [...r.store.keys()].filter(
      (k) => k.startsWith('session:') && k !== sessionIndexKey('u1'),
    );
    expect(sessionKeys).toHaveLength(0);
    expect(r.store.get(sessionIndexKey('u1'))).toBe('not-a-set');
    expect(r.sets.has(sessionIndexKey('u1'))).toBe(false);
  });

  it('Redis 故障：currentVersion/issuePair/rotate/revokeAll 抛 DomainError(UPSTREAM_UNAVAILABLE) 而非裸错', async () => {
    redis.get.mockRejectedValueOnce(new Error('down'));
    await expect(service.currentVersion('u1')).rejects.toMatchObject({
      code: ErrCode.UPSTREAM_UNAVAILABLE,
    });

    redis.eval.mockRejectedValueOnce(new Error('down'));
    await expect(service.issuePair({ id: 'u1', phone: '1' }, 0)).rejects.toMatchObject({
      code: ErrCode.UPSTREAM_UNAVAILABLE,
    });

    const first = await service.issuePair({ id: 'u1', phone: '1' });
    redis.eval.mockRejectedValueOnce(new Error('down'));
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
