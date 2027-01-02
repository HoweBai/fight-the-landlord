import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { JwtService } from '@nestjs/jwt';
import { Logger } from '@nestjs/common';
import { createHash } from 'crypto';
import { createCapturingSink, createRedactingLogger } from '@fight-the-landlord/shared';
import {
  CLEAR_PENDING_REGISTRATION_LUA,
  FREEZE_PENDING_GRANT_LUA,
  NORMALIZE_LEGACY_PENDING_LUA,
  REGISTER_PENDING_KEY_PREFIX,
  REGISTER_PENDING_TTL_MS,
  encodePendingGrantSnapshot,
  encodePendingValue,
  parsePendingGrantSnapshot,
  parsePendingValue,
  registerPendingGrantKey,
  registerPendingKey,
} from '../src/auth/registration-pending';
import {
  AuthService,
  AUTH_FAIL_WINDOW_MS,
  AUTH_FAIL_THRESHOLD,
  AUTH_LOCK_BASE_MS,
  AUTH_LOCK_MAX_MS,
  AUTH_RATE_LIMIT_MESSAGE,
  RECORD_AUTH_FAILURE_LUA,
  authLoginKey,
  authLoginLockKey,
  authReauthKey,
  authReauthLockKey,
} from '../src/auth/auth.service';
import { TokenService, REFRESH_TOKEN_TTL_SECONDS } from '../src/auth/token.service';
import {
  ISSUE_SESSION_PAIR_LUA,
  REVOKE_ALL_SESSIONS_LUA,
  REVOKE_SESSION_FAMILY_LUA,
  ROTATE_SESSION_LUA,
  sessionIndexKey,
  sessionKey,
  sessionVersionKey,
} from '../src/auth/session-store';
import { ErrCode } from '@fight-the-landlord/protocol';
import * as bcrypt from 'bcrypt';
import { DomainError, toHttpException } from '../src/http/errors';
import { ConfigCacheService } from '../src/config/config-cache.service';
import {
  CurrencyServiceError,
  TRANSPORT_FAILURE_MESSAGE,
  type CurrencyClient,
} from '../src/currency/currency.client';

function fakeRedis() {
  let now = 1_700_000_000_000;
  const store = new Map<string, { value: string; expiresAt: number | null }>();
  const sets = new Map<string, Set<string>>();
  const live = (key: string) => {
    const entry = store.get(key);
    if (!entry) return null;
    if (entry.expiresAt !== null && entry.expiresAt <= now) {
      store.delete(key);
      return null;
    }
    return entry;
  };
  const api = {
    sets,
    now: () => now,
    advance: (ms: number) => {
      now += ms;
    },
    peek: (key: string) => live(key),
    set: vi.fn(async (k: string, v: string, ...args: unknown[]) => {
      const nx = args.includes('NX');
      if (nx && live(k) !== null) return null;
      let expiresAt: number | null = null;
      const pxIdx = args.indexOf('PX');
      if (pxIdx >= 0) expiresAt = now + Number(args[pxIdx + 1]);
      const exIdx = args.indexOf('EX');
      if (exIdx >= 0) expiresAt = now + Number(args[exIdx + 1]) * 1000;
      store.set(k, { value: v, expiresAt });
      return 'OK';
    }),
    get: vi.fn(async (k: string) => live(k)?.value ?? null),
    del: vi.fn(async (...keys: string[]) => {
      let removed = 0;
      for (const k of keys) {
        const a = live(k) !== null;
        const b = sets.delete(k);
        if (a) store.delete(k);
        if (a || b) removed += 1;
      }
      return removed;
    }),
    exists: vi.fn(async (k: string) => (live(k) !== null || sets.has(k) ? 1 : 0)),
    sadd: vi.fn(async (k: string, ...members: string[]) => {
      const set = sets.get(k) ?? new Set<string>();
      let added = 0;
      for (const m of members) {
        if (!set.has(m)) {
          set.add(m);
          added += 1;
        }
      }
      sets.set(k, set);
      return added;
    }),
    srem: vi.fn(async (k: string, ...members: string[]) => {
      const set = sets.get(k);
      if (!set) return 0;
      let removed = 0;
      for (const m of members) {
        if (set.delete(m)) removed += 1;
      }
      if (set.size === 0) sets.delete(k);
      return removed;
    }),
    expire: vi.fn(async (k: string, seconds: number) => {
      const entry = live(k);
      if (entry) {
        entry.expiresAt = now + seconds * 1000;
        return 1;
      }
      if (sets.has(k)) {
        // 索引 TTL 在 fake 中不参与判定，只记录存在性；返回 1 模拟真实 Redis。
        return 1;
      }
      return 0;
    }),
    eval: vi.fn(async (script: string, _numKeys: number, ...rest: unknown[]) => {
      if (script === NORMALIZE_LEGACY_PENDING_LUA) {
        const [mainKeyRaw, grantKeyRaw, expectedRaw, newMainRaw, sidecarRaw] = rest.map(String) as string[];
        const entry = live(mainKeyRaw);
        if (!entry || entry.value !== expectedRaw) return 0;
        const ttl = entry.expiresAt === null ? -1 : entry.expiresAt - now;
        if (ttl <= 0) return 0;
        // 第十五批：先侧车后主键；保留剩余 TTL。
        if (sidecarRaw !== '') {
          store.set(grantKeyRaw, { value: sidecarRaw, expiresAt: entry.expiresAt });
        }
        store.set(mainKeyRaw, { value: newMainRaw, expiresAt: entry.expiresAt });
        return 1;
      }
      if (script === FREEZE_PENDING_GRANT_LUA) {
        const [mainKeyRaw, grantKeyRaw, expectedRaw, newRaw] = rest.map(String) as string[];
        const entry = live(mainKeyRaw);
        if (!entry || entry.value !== expectedRaw) return 0;
        const ttl = entry.expiresAt === null ? -1 : entry.expiresAt - now;
        if (ttl <= 0) return 0;
        // 第十四批 2-key：侧车写入快照（TTL=主键剩余），主键值不变。
        store.set(grantKeyRaw, { value: newRaw, expiresAt: entry.expiresAt });
        return 1;
      }
      if (script === CLEAR_PENDING_REGISTRATION_LUA) {
        const [mainKeyRaw, grantKeyRaw, expectedRaw] = rest.map(String) as string[];
        const entry = live(mainKeyRaw);
        if (!entry || entry.value !== expectedRaw) return 0;
        store.delete(mainKeyRaw);
        store.delete(grantKeyRaw);
        return 1;
      }
      if (script === REVOKE_ALL_SESSIONS_LUA) {
        const [indexKeyRaw, versionKeyRaw, prefixRaw] = rest;
        const indexKey = String(indexKeyRaw);
        const members = [...(sets.get(indexKey) ?? [])];
        for (const jti of members) store.delete(String(prefixRaw) + jti);
        sets.delete(indexKey);
        const verKey = String(versionKeyRaw);
        const next = Number(live(verKey)?.value ?? '0') + 1;
        store.set(verKey, { value: String(next), expiresAt: null });
        return [members.length, next];
      }
      if (script === REVOKE_SESSION_FAMILY_LUA) {
        const [indexKeyRaw, prefixRaw, sidRaw, accessRaw, refreshRaw] = rest;
        const indexKey = String(indexKeyRaw);
        const prefix = String(prefixRaw);
        const sid = String(sidRaw);
        const set = sets.get(indexKey);
        let removed = 0;
        let srem = 0;
        for (const m of [...(set ?? [])]) {
          if (live(prefix + m)?.value === sid) {
            store.delete(prefix + m);
            if (set?.delete(m)) srem += 1;
            removed += 1;
          }
        }
        for (const jti of [String(accessRaw), String(refreshRaw)]) {
          if (!jti) continue;
          if (live(prefix + jti) !== null) {
            store.delete(prefix + jti);
            removed += 1;
          }
          if (set?.delete(jti)) srem += 1;
        }
        if (set && set.size === 0) sets.delete(indexKey);
        return [removed, srem];
      }
      if (script === ROTATE_SESSION_LUA) {
        const [kOld, kNewA, kNewR, kIdx, kVer, oldJti, expArg, newA, newR, sv, aTtl, rTtl] =
          rest.map(String) as string[];
        const rawVer = live(kVer)?.value;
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
          set?.delete(oldJti);
          if (set && set.size === 0) sets.delete(kIdx);
          return ['expired'];
        }
        if (live(kOld) === null) return ['expired'];
        store.delete(kOld);
        const next = set ?? new Set<string>();
        next.delete(oldJti);
        next.add(newA);
        next.add(newR);
        sets.set(kIdx, next);
        store.set(kNewA, { value: sv, expiresAt: now + Number(aTtl) * 1000 });
        store.set(kNewR, { value: sv, expiresAt: now + Number(rTtl) * 1000 });
        return ['ok'];
      }
      if (script === ISSUE_SESSION_PAIR_LUA) {
        const [kA, kR, kIdx, sv, aTtl, rTtl, aJti, rJti] = rest.map(String) as string[];
        if (store.has(kIdx)) return ['invalid-state'];
        const set = sets.get(kIdx) ?? new Set<string>();
        set.add(aJti);
        set.add(rJti);
        sets.set(kIdx, set);
        store.set(kA, { value: sv, expiresAt: now + Number(aTtl) * 1000 });
        store.set(kR, { value: sv, expiresAt: now + Number(rTtl) * 1000 });
        return ['ok'];
      }
      if (script !== RECORD_AUTH_FAILURE_LUA) {
        // 注册手机号短锁释放脚本：GET==token 才 DEL（其余未知脚本当场抛，防吞错）
        if (!script.startsWith("if redis.call('get', KEYS[1]) == ARGV[1]")) {
          throw new Error('unexpected eval');
        }
        const [keyRaw, tokenRaw] = rest;
        const key = String(keyRaw);
        if (live(key)?.value === String(tokenRaw)) {
          store.delete(key);
          return 1;
        }
        return 0;
      }
      const [failKeyRaw, lockKeyRaw, windowRaw, thresholdRaw, baseRaw, maxRaw] = rest;
      const failKey = String(failKeyRaw);
      const lockKey = String(lockKeyRaw);
      const count = Number(live(failKey)?.value ?? '0') + 1;
      store.set(failKey, { value: String(count), expiresAt: now + Number(windowRaw) });
      const threshold = Number(thresholdRaw);
      if (count >= threshold) {
        const excess = Math.min(count - threshold, 4);
        const lockMs = Math.min(Number(baseRaw) * 2 ** excess, Number(maxRaw));
        store.set(lockKey, { value: '1', expiresAt: now + lockMs });
      }
      return count;
    }),
    publish: vi.fn(async (_channel: string, _message: string) => 1),
  };
  return api as any;
}

describe('AuthService（§5.1 / §7.2）', () => {
  let repo: any;
  let service: AuthService;
  let tokens: TokenService;
  let redisMock: ReturnType<typeof fakeRedis>;
  /** 配置缓存假件（货币片 T6：`signupGrant()`；设备绑定片：`deviceBindingEnabled()` 的读点）。 */
  let configCache: {
    signupGrant: ReturnType<typeof vi.fn>;
    deviceBindingEnabled: ReturnType<typeof vi.fn>;
    agentInviteEnabled: ReturnType<typeof vi.fn>;
    agentInviteRequired: ReturnType<typeof vi.fn>;
    registerEnabled: ReturnType<typeof vi.fn>;
  };
  /** 货币客户端假件（货币片 T6：`currency.apply` 的发送点）。 */
  let currency: {
    apply: ReturnType<typeof vi.fn>;
    agentBind: ReturnType<typeof vi.fn>;
  };
  /** 设备绑定服务假件（设备绑定片：`checkOrBind` 的调用点；11005 由它抛）。 */
  let deviceBindings: { checkOrBind: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    repo = {
      findByPhone: vi.fn(async () => null),
      create: vi.fn(async (data: any) => ({ ...data, nickname: data.nickname ?? null })),
      update: vi.fn(async () => undefined),
    };
    // 登录两段读（findByPhone → 版本快照 → findById 最新行）：默认让 findById 回放最近
    // 一次 findByPhone 解析出的同 id 用户，保持既有用例只 mock findByPhone 的写法；
    // 用例显式 mock findById（reauth/竞态）时覆盖本实现。
    const findByIdFallback = vi.fn(async (id: string) => {
      const results = repo.findByPhone.mock.results as Array<{ type: string; value?: unknown }>;
      for (let i = results.length - 1; i >= 0; i -= 1) {
        const r = results[i];
        if (r?.type !== 'return') continue;
        try {
          const u = await (r.value as Promise<{ id?: string } | null>);
          if (u && u.id === id) return u;
        } catch {
          // 忽略被拒绝的 mock 结果
        }
      }
      return null;
    });
    repo.findById = findByIdFallback;
    repo.findByIdForShare = vi.fn(async (id: string) => findByIdFallback(id));
    const redis = fakeRedis();
    redisMock = redis;
    tokens = new TokenService(new JwtService({ secret: 'test-secret' }), redis);
    // 缺省即「生产默认」：`currency.signupGrant` 种子 0（规格 §2.8）⇒ 注册不碰货币服务；
    // 设备绑定开关种子 false ⇒ 绑定闸短路（既有用例零变化）。
    configCache = {
      signupGrant: vi.fn(() => 0),
      deviceBindingEnabled: vi.fn(() => false),
      agentInviteEnabled: vi.fn(() => false),
      agentInviteRequired: vi.fn(() => false),
      registerEnabled: vi.fn(() => true),
    };
    currency = {
      apply: vi.fn(async () => ({ opId: 1, actionId: 'x', entries: [], replayed: false })),
      agentBind: vi.fn(async () => ({ status: 'bound' })),
    };
    deviceBindings = { checkOrBind: vi.fn(async () => undefined) };
    service = new AuthService(
      repo,
      tokens,
      configCache as unknown as ConfigCacheService,
      currency as unknown as CurrencyClient,
      // 提现再认证片：`reauth()` 用 REDIS 存一次性票据（构造器第 5 参）。
      redis,
      // 设备绑定片：构造器第 6 参（登录/注册/refresh 的绑定闸委托它）。
      deviceBindings as any,
    );
  });

  it('注册闸关 ⇒ 11008/403，且在 Redis 手机锁/查重/货币/落库之前拒绝；登录照常', async () => {
    configCache.registerEnabled.mockReturnValue(false);
    await expect(
      service.register({ phone: '13800000001', password: 'passw0rd', nickname: '阿豆' } as any),
    ).rejects.toMatchObject({ code: ErrCode.REGISTER_DISABLED, message: '当前暂停注册，请稍后再试' });
    expect(redisMock.set).not.toHaveBeenCalled();
    expect(repo.findByPhone).not.toHaveBeenCalled();
    expect(currency.apply).not.toHaveBeenCalled();
    expect(currency.agentBind).not.toHaveBeenCalled();
    expect(repo.create).not.toHaveBeenCalled();
    const mapped = toHttpException(new DomainError(ErrCode.REGISTER_DISABLED, '当前暂停注册，请稍后再试'));
    expect(mapped.getStatus()).toBe(403);

    const hash = await bcrypt.hash('right', 10);
    repo.findByPhone.mockResolvedValueOnce({
      id: 'u1',
      phone: '13800000001',
      passwordHash: hash,
      status: 'active',
      nickname: null,
    });
    await expect(service.login({ phone: '13800000001', password: 'right' } as any)).resolves.toMatchObject({
      accessToken: expect.any(String),
    });
  });

  it('register 返回双令牌 + user，并把密码哈希（不是明文）落库', async () => {
    const res = await service.register({ phone: '13800000001', password: 'passw0rd', nickname: '阿豆' } as any);
    expect(res.accessToken).toBeTruthy();
    expect(res.refreshToken).toBeTruthy();
    expect(res.user.phone).toBe('13800000001');
    const created = repo.create.mock.calls[0][0];
    expect(created.nickname).toBe('阿豆');
    expect(created.passwordHash).not.toBe('passw0rd');
    expect(await bcrypt.compare('passw0rd', created.passwordHash)).toBe(true);
  });

  it('手机号已注册 → 11001', async () => {
    repo.findByPhone.mockResolvedValueOnce({ id: 'u1' });
    await expect(service.register({ phone: '13800000001', password: 'passw0rd', nickname: '阿豆' } as any)).rejects.toMatchObject({
      code: ErrCode.PHONE_TAKEN,
    });
  });

  it('用户不存在 → 11004；密码错 → 11002；封禁 → 11003', async () => {
    await expect(service.login({ phone: '13800000009', password: 'x' } as any)).rejects.toMatchObject({
      code: ErrCode.USER_NOT_FOUND,
    });

    const hash = await bcrypt.hash('right', 10);
    repo.findByPhone.mockResolvedValueOnce({ id: 'u1', phone: '13800000001', passwordHash: hash, status: 'active', nickname: null });
    await expect(service.login({ phone: '13800000001', password: 'wrong' } as any)).rejects.toMatchObject({
      code: ErrCode.BAD_CREDENTIALS,
    });

    repo.findByPhone.mockResolvedValueOnce({ id: 'u1', phone: '13800000001', passwordHash: hash, status: 'banned', nickname: null });
    await expect(service.login({ phone: '13800000001', password: 'right' } as any)).rejects.toMatchObject({
      code: ErrCode.USER_BANNED,
    });
  });

  const signLegacy = (
    payload: Record<string, unknown>,
    ttl = 3600,
  ) =>
    new JwtService({ secret: 'test-secret' }).sign(
      { phone: '13800000000', typ: 'access', ver: 0, ...payload },
      { expiresIn: ttl },
    );

  it('logout 删掉两个 jti', async () => {
    const res = await service.register({ phone: '13800000002', password: 'passw0rd', nickname: '阿豆' } as any);
    const access = tokens.verify(res.accessToken, 'access');
    const refresh = tokens.verify(res.refreshToken, 'refresh');
    await service.logout(access.jti, res.refreshToken);
    expect(await tokens.isActive(access.jti)).toBe(false);
    expect(await tokens.isActive(refresh.jti)).toBe(false);
  });

  it('logout 发布 logout 事件 {userId, reason:"logout", jti:accessJti, sid}（无 version）', async () => {
    const res = await service.register({ phone: '13800000003', password: 'passw0rd', nickname: '阿豆' } as any);
    const access = tokens.verify(res.accessToken, 'access');
    redisMock.publish.mockClear();

    await service.logout(access.jti, res.refreshToken, res.user.id);

    expect(redisMock.publish).toHaveBeenCalledTimes(1);
    const [channel, raw] = redisMock.publish.mock.calls[0]!;
    expect(channel).toBe('session:revoked');
    expect(JSON.parse(raw)).toEqual({
      userId: res.user.id,
      reason: 'logout',
      jti: access.jti,
      sid: access.sid,
    });
    expect('version' in JSON.parse(raw)).toBe(false);
  });

  it('logout 缺 userId ⇒ 用 refresh claims.sub/sid 兜底发布；既无 userId 又无 refresh ⇒ 跳过发布且不抛', async () => {
    const res = await service.register({ phone: '13800000004', password: 'passw0rd', nickname: '阿豆' } as any);
    const access = tokens.verify(res.accessToken, 'access');
    redisMock.publish.mockClear();

    await service.logout(access.jti, res.refreshToken);
    expect(redisMock.publish).toHaveBeenCalledTimes(1);
    expect(JSON.parse(redisMock.publish.mock.calls[0]![1])).toEqual({
      userId: res.user.id,
      reason: 'logout',
      jti: access.jti,
      sid: access.sid,
    });

    redisMock.publish.mockClear();
    await expect(service.logout(access.jti)).resolves.toBeUndefined();
    expect(redisMock.publish).not.toHaveBeenCalled();
  });

  it('logout 族撤销：删除 rotate 遗留旧 access、保留同用户另一 sid 会话与版本键、记录日志', async () => {
    const res = await service.register({ phone: '13800000010', password: 'passw0rd', nickname: '阿豆' } as any);
    const userId = res.user.id;
    const firstAccess = tokens.verify(res.accessToken, 'access');
    const rotated = await tokens.rotate(res.refreshToken);
    expect(rotated.ok).toBe(true);
    if (!rotated.ok) return;
    const newAccess = tokens.verify(rotated.pair.accessToken, 'access');
    const newRefresh = tokens.verify(rotated.pair.refreshToken, 'refresh');
    expect(newAccess.sid).toBe(firstAccess.sid);

    const other = await tokens.issuePair({ id: userId, phone: res.user.phone }, 0);
    const otherAccess = tokens.verify(other.accessToken, 'access');
    const otherRefresh = tokens.verify(other.refreshToken, 'refresh');
    expect(otherAccess.sub).toBe(userId);
    expect(otherAccess.sid).not.toBe(newAccess.sid);
    await redisMock.set(sessionVersionKey(userId), '2');

    const logSpy = vi
      .spyOn((service as unknown as { logger: { log: (m: string) => void } }).logger, 'log')
      .mockImplementation(() => undefined);
    redisMock.publish.mockClear();
    try {
      await service.logout(newAccess.jti, rotated.pair.refreshToken, userId);

      expect(await tokens.isActive(firstAccess.jti)).toBe(false);
      expect(await tokens.isActive(newAccess.jti)).toBe(false);
      expect(await tokens.isActive(newRefresh.jti)).toBe(false);
      expect(await tokens.isActive(otherAccess.jti)).toBe(true);
      expect(await tokens.isActive(otherRefresh.jti)).toBe(true);
      const index = redisMock.sets.get(sessionIndexKey(userId)) ?? new Set();
      expect(index.has(firstAccess.jti)).toBe(false);
      expect(index.has(newAccess.jti)).toBe(false);
      expect(index.has(newRefresh.jti)).toBe(false);
      expect(index.has(otherAccess.jti)).toBe(true);
      expect(index.has(otherRefresh.jti)).toBe(true);
      expect(redisMock.peek(sessionVersionKey(userId))?.value).toBe('2');
      expect(JSON.parse(redisMock.publish.mock.calls[0]![1])).toEqual({
        userId,
        reason: 'logout',
        jti: newAccess.jti,
        sid: newAccess.sid,
      });
      const logs = logSpy.mock.calls.flat().join(' ');
      expect(logs).toContain('logout family revoked');
      expect(logs).toContain('removed=3');
      expect(logs).toContain('srem=3');
    } finally {
      logSpy.mockRestore();
    }
  });

  it('logout access 键已缺失（重试）⇒ 用 refresh claims.sid 仍撤销族并发布含 sid 事件', async () => {
    const res = await service.register({ phone: '13800000011', password: 'passw0rd', nickname: '阿豆' } as any);
    const access = tokens.verify(res.accessToken, 'access');
    const refresh = tokens.verify(res.refreshToken, 'refresh');
    await redisMock.del(sessionKey(access.jti));
    redisMock.publish.mockClear();

    await service.logout(access.jti, res.refreshToken, res.user.id);

    expect(await tokens.isActive(refresh.jti)).toBe(false);
    expect(redisMock.publish).toHaveBeenCalledTimes(1);
    expect(JSON.parse(redisMock.publish.mock.calls[0]![1])).toEqual({
      userId: res.user.id,
      reason: 'logout',
      jti: access.jti,
      sid: access.sid,
    });
  });

  it('logout refresh 无效/过期但 access 有效 ⇒ 仍族撤销并发布含 sid 事件', async () => {
    const res = await service.register({ phone: '13800000012', password: 'passw0rd', nickname: '阿豆' } as any);
    const access = tokens.verify(res.accessToken, 'access');
    redisMock.publish.mockClear();

    await service.logout(access.jti, 'bad-refresh', res.user.id);

    expect(await tokens.isActive(access.jti)).toBe(false);
    expect(JSON.parse(redisMock.publish.mock.calls[0]![1])).toEqual({
      userId: res.user.id,
      reason: 'logout',
      jti: access.jti,
      sid: access.sid,
    });
  });

  it('legacy 令牌（值 1、无 sid）：仅删当前 access/refresh、事件无 sid、不误删其他会话，记录回退日志', async () => {
    const userId = 'u-legacy-1';
    const accessJti = 'leg-a';
    const refreshJti = 'leg-r';
    const otherJti = 'leg-other';
    const legacyRefresh = signLegacy({ sub: userId, jti: refreshJti, typ: 'refresh' }, REFRESH_TOKEN_TTL_SECONDS);
    await redisMock.set(sessionKey(accessJti), '1');
    await redisMock.set(sessionKey(refreshJti), '1');
    await redisMock.set(sessionKey(otherJti), 'sid-other');
    await redisMock.sadd(sessionIndexKey(userId), accessJti, refreshJti, otherJti);
    await redisMock.set(sessionVersionKey(userId), '5');

    const logSpy = vi
      .spyOn((service as unknown as { logger: { log: (m: string) => void } }).logger, 'log')
      .mockImplementation(() => undefined);
    redisMock.publish.mockClear();
    try {
      await service.logout(accessJti, legacyRefresh, userId);

      expect(await tokens.isActive(accessJti)).toBe(false);
      expect(await tokens.isActive(refreshJti)).toBe(false);
      expect(await tokens.isActive(otherJti)).toBe(true);
      const index = redisMock.sets.get(sessionIndexKey(userId)) ?? new Set();
      expect(index.has(accessJti)).toBe(false);
      expect(index.has(refreshJti)).toBe(false);
      expect(index.has(otherJti)).toBe(true);
      expect(redisMock.peek(sessionVersionKey(userId))?.value).toBe('5');
      const parsed = JSON.parse(redisMock.publish.mock.calls[0]![1]);
      expect(parsed).toEqual({ userId, reason: 'logout', jti: accessJti });
      expect('sid' in parsed).toBe(false);
      expect(logSpy.mock.calls.flat().join(' ')).toContain('logout legacy fallback');
    } finally {
      logSpy.mockRestore();
    }
  });

  it('legacy 无 userId 有 refresh：access 删除但索引成员保留（既有 revoke(accessJti, undefined) 行为），事件无 sid', async () => {
    const userId = 'u-legacy-2';
    const accessJti = 'leg2-a';
    const refreshJti = 'leg2-r';
    const legacyRefresh = signLegacy({ sub: userId, jti: refreshJti, typ: 'refresh' }, REFRESH_TOKEN_TTL_SECONDS);
    await redisMock.set(sessionKey(accessJti), '1');
    await redisMock.set(sessionKey(refreshJti), '1');
    await redisMock.sadd(sessionIndexKey(userId), accessJti, refreshJti);
    redisMock.publish.mockClear();

    await service.logout(accessJti, legacyRefresh);

    expect(await tokens.isActive(accessJti)).toBe(false);
    expect(await tokens.isActive(refreshJti)).toBe(false);
    const index = redisMock.sets.get(sessionIndexKey(userId)) ?? new Set();
    expect(index.has(accessJti)).toBe(true);
    expect(index.has(refreshJti)).toBe(false);
    const parsed = JSON.parse(redisMock.publish.mock.calls[0]![1]);
    expect(parsed).toEqual({ userId, reason: 'logout', jti: accessJti });
    expect('sid' in parsed).toBe(false);
  });

  it('access 值 legacy 1 但 refresh claims 带 sid ⇒ 仍走 legacy，不借 refresh 升级族撤销', async () => {
    const userId = 'u-legacy-3';
    const accessJti = 'leg3-a';
    const refreshJti = 'leg3-r';
    const sameSidAccess = 'same-sid-a';
    const refreshWithSid = signLegacy(
      { sub: userId, jti: refreshJti, typ: 'refresh', sid: 'sid-a' },
      REFRESH_TOKEN_TTL_SECONDS,
    );
    await redisMock.set(sessionKey(accessJti), '1');
    await redisMock.set(sessionKey(refreshJti), 'sid-a');
    await redisMock.set(sessionKey(sameSidAccess), 'sid-a');
    await redisMock.sadd(sessionIndexKey(userId), accessJti, refreshJti, sameSidAccess);
    redisMock.publish.mockClear();

    await service.logout(accessJti, refreshWithSid, userId);

    expect(await tokens.isActive(accessJti)).toBe(false);
    expect(await tokens.isActive(refreshJti)).toBe(false);
    expect(await tokens.isActive(sameSidAccess)).toBe(true);
    const parsed = JSON.parse(redisMock.publish.mock.calls[0]![1]);
    expect(parsed).toEqual({ userId, reason: 'logout', jti: accessJti });
    expect('sid' in parsed).toBe(false);
  });

  it('access 缺失且 refresh claims sid 为 legacy 1/非字符串 ⇒ 仍走 legacy、不 503、事件无 sid', async () => {
    for (const [idx, sid] of [
      [0, '1'],
      [1, ''],
      [2, 123],
    ] as const) {
      const userId = `u-legacy-fallback-${idx}`;
      const accessJti = `legf-a-${idx}`;
      const refreshJti = `legf-r-${idx}`;
      const refresh = signLegacy(
        { sub: userId, jti: refreshJti, typ: 'refresh', sid },
        REFRESH_TOKEN_TTL_SECONDS,
      );
      await redisMock.set(sessionKey(refreshJti), '1');
      await redisMock.sadd(sessionIndexKey(userId), accessJti, refreshJti);

      redisMock.publish.mockClear();
      await expect(service.logout(accessJti, refresh, userId)).resolves.toBeUndefined();

      expect(await tokens.isActive(refreshJti)).toBe(false);
      const parsed = JSON.parse(redisMock.publish.mock.calls[0]![1]);
      expect(parsed, String(sid)).toEqual({ userId, reason: 'logout', jti: accessJti });
      expect('sid' in parsed).toBe(false);
    }
  });

  it('同用户另一 sid 的 refresh 传给 logout ⇒ 显式删除该 refresh jti，不删其族 access', async () => {
    const res = await service.register({ phone: '13800000013', password: 'passw0rd', nickname: '阿豆' } as any);
    const userId = res.user.id;
    const s1Access = tokens.verify(res.accessToken, 'access');
    const s2 = await tokens.issuePair({ id: userId, phone: res.user.phone }, 0);
    const s2Access = tokens.verify(s2.accessToken, 'access');
    const s2Refresh = tokens.verify(s2.refreshToken, 'refresh');
    expect(s2Access.sid).not.toBe(s1Access.sid);
    redisMock.publish.mockClear();

    await service.logout(s1Access.jti, s2.refreshToken, userId);

    expect(await tokens.isActive(s1Access.jti)).toBe(false);
    expect(await tokens.isActive(s2Refresh.jti)).toBe(false);
    expect(await tokens.isActive(s2Access.jti)).toBe(true);
    const index = redisMock.sets.get(sessionIndexKey(userId)) ?? new Set();
    expect(index.has(s2Refresh.jti)).toBe(false);
    expect(index.has(s2Access.jti)).toBe(true);
    const parsed = JSON.parse(redisMock.publish.mock.calls[0]![1]);
    expect(parsed.sid).toBe(s1Access.sid);
  });

  it('跨用户 refresh 边界：不并入 u1 族 Lua，另以 refresh 自己的 sub best-effort revoke', async () => {
    const res = await service.register({ phone: '13800000014', password: 'passw0rd', nickname: '阿豆' } as any);
    const access = tokens.verify(res.accessToken, 'access');
    const u2RefreshJti = 'u2-refresh-jti';
    const u2Refresh = signLegacy(
      { sub: 'u2', jti: u2RefreshJti, typ: 'refresh', sid: 'sid-u2' },
      REFRESH_TOKEN_TTL_SECONDS,
    );
    await redisMock.set(sessionKey(u2RefreshJti), 'sid-u2');
    await redisMock.sadd(sessionIndexKey('u2'), u2RefreshJti);
    redisMock.publish.mockClear();
    redisMock.del.mockClear();

    await service.logout(access.jti, u2Refresh, res.user.id);

    expect(await tokens.isActive(access.jti)).toBe(false);
    expect(await tokens.isActive(u2RefreshJti)).toBe(false);
    expect(redisMock.del).toHaveBeenCalledWith(sessionKey(u2RefreshJti));
    expect(redisMock.sets.get(sessionIndexKey('u2'))?.has(u2RefreshJti) ?? false).toBe(false);
    expect(redisMock.sets.get(sessionIndexKey(res.user.id))?.has(u2RefreshJti) ?? false).toBe(false);
  });

  it('access 键缺失 + 提交的 refresh 属于同用户另一 sid ⇒ 回退撤销该 sid 族（接受边界）', async () => {
    const res = await service.register({ phone: '13800000015', password: 'passw0rd', nickname: '阿豆' } as any);
    const userId = res.user.id;
    const s1Access = tokens.verify(res.accessToken, 'access');
    const s2 = await tokens.issuePair({ id: userId, phone: res.user.phone }, 0);
    const s2Access = tokens.verify(s2.accessToken, 'access');
    const s2Refresh = tokens.verify(s2.refreshToken, 'refresh');
    await redisMock.del(sessionKey(s1Access.jti));
    redisMock.publish.mockClear();

    await service.logout(s1Access.jti, s2.refreshToken, userId);

    expect(await tokens.isActive(s2Access.jti)).toBe(false);
    expect(await tokens.isActive(s2Refresh.jti)).toBe(false);
    const parsed = JSON.parse(redisMock.publish.mock.calls[0]![1]);
    expect(parsed).toEqual({
      userId,
      reason: 'logout',
      jti: s1Access.jti,
      sid: s2Access.sid,
    });
  });

  it('sessionState 带 sid 但无 userId 且无 refresh ⇒ warn 并退化 legacy，不发布', async () => {
    const res = await service.register({ phone: '13800000016', password: 'passw0rd', nickname: '阿豆' } as any);
    const access = tokens.verify(res.accessToken, 'access');
    const warnSpy = vi
      .spyOn((service as unknown as { logger: { warn: (m: string) => void } }).logger, 'warn')
      .mockImplementation(() => undefined);
    const logSpy = vi
      .spyOn((service as unknown as { logger: { log: (m: string) => void } }).logger, 'log')
      .mockImplementation(() => undefined);
    redisMock.publish.mockClear();
    try {
      await expect(service.logout(access.jti)).resolves.toBeUndefined();
      expect(await tokens.isActive(access.jti)).toBe(false);
      expect(redisMock.publish).not.toHaveBeenCalled();
      expect(warnSpy.mock.calls.flat().join(' ')).toContain('logout family skipped: missing userId');
      expect(logSpy.mock.calls.flat().join(' ')).toContain('logout legacy fallback');
    } finally {
      warnSpy.mockRestore();
      logSpy.mockRestore();
    }
  });

  it('logout 族路径 eval 前置失败 ⇒ 503 不发布且键仍在', async () => {
    const res = await service.register({ phone: '13800000017', password: 'passw0rd', nickname: '阿豆' } as any);
    const access = tokens.verify(res.accessToken, 'access');
    const refresh = tokens.verify(res.refreshToken, 'refresh');
    redisMock.publish.mockClear();
    redisMock.eval.mockRejectedValueOnce(new Error('redis down'));

    await expect(service.logout(access.jti, res.refreshToken, res.user.id)).rejects.toMatchObject({
      code: ErrCode.UPSTREAM_UNAVAILABLE,
    });
    expect(redisMock.publish).not.toHaveBeenCalled();
    expect(await tokens.isActive(access.jti)).toBe(true);
    expect(await tokens.isActive(refresh.jti)).toBe(true);
  });

  it('logout sessionState GET 失败 ⇒ 503 不发布且键仍在', async () => {
    const res = await service.register({ phone: '13800000018', password: 'passw0rd', nickname: '阿豆' } as any);
    const access = tokens.verify(res.accessToken, 'access');
    const refresh = tokens.verify(res.refreshToken, 'refresh');
    redisMock.publish.mockClear();
    redisMock.get.mockRejectedValueOnce(new Error('redis down'));

    await expect(service.logout(access.jti, res.refreshToken, res.user.id)).rejects.toMatchObject({
      code: ErrCode.UPSTREAM_UNAVAILABLE,
    });
    expect(redisMock.publish).not.toHaveBeenCalled();
    expect(await tokens.isActive(access.jti)).toBe(true);
    expect(await tokens.isActive(refresh.jti)).toBe(true);
  });

  it('logout legacy 路径 del 失败 ⇒ 503 不发布', async () => {
    const userId = 'u-legacy-fail';
    const accessJti = 'legf-a';
    const refreshJti = 'legf-r';
    const legacyRefresh = signLegacy({ sub: userId, jti: refreshJti, typ: 'refresh' }, REFRESH_TOKEN_TTL_SECONDS);
    await redisMock.set(sessionKey(accessJti), '1');
    await redisMock.set(sessionKey(refreshJti), '1');
    await redisMock.sadd(sessionIndexKey(userId), accessJti, refreshJti);
    redisMock.publish.mockClear();
    redisMock.del.mockRejectedValueOnce(new Error('redis down'));

    await expect(service.logout(accessJti, legacyRefresh, userId)).rejects.toMatchObject({
      code: ErrCode.UPSTREAM_UNAVAILABLE,
    });
    expect(redisMock.publish).not.toHaveBeenCalled();
  });

  it('logout 发布失败只 warn 不阻断（已吊销）', async () => {
    const res = await service.register({ phone: '13800000019', password: 'passw0rd', nickname: '阿豆' } as any);
    const access = tokens.verify(res.accessToken, 'access');
    const warnSpy = vi
      .spyOn((service as unknown as { logger: { warn: (m: string) => void } }).logger, 'warn')
      .mockImplementation(() => undefined);
    try {
      redisMock.publish.mockClear();
      redisMock.publish.mockRejectedValueOnce(new Error('redis down'));
      await expect(service.logout(access.jti, res.refreshToken, res.user.id)).resolves.toBeUndefined();
      expect(warnSpy.mock.calls.flat().join(' ')).toContain('session revocation publish failed');
      expect(await tokens.isActive(access.jti)).toBe(false);
    } finally {
      warnSpy.mockRestore();
    }
  });


  it('先 logout 后 rotate 旧 refresh：TOKEN_EXPIRED、无新键/无存活同 sid 新对', async () => {
    const res = await service.register({ phone: '13800000061', password: 'passw0rd', nickname: '阿豆' } as any);
    const userId = res.user.id;
    const access = tokens.verify(res.accessToken, 'access');
    const refresh = tokens.verify(res.refreshToken, 'refresh');
    await service.logout(access.jti, res.refreshToken, userId);
    expect(await tokens.isActive(access.jti)).toBe(false);
    expect(await tokens.isActive(refresh.jti)).toBe(false);
    expect(redisMock.sets.has(sessionIndexKey(userId))).toBe(false);

    redisMock.set.mockClear();
    redisMock.eval.mockClear();
    const rotated = await tokens.rotate(res.refreshToken);
    expect(rotated).toEqual({ ok: false, code: ErrCode.TOKEN_EXPIRED });
    expect(redisMock.set).not.toHaveBeenCalled();
    expect(redisMock.eval).toHaveBeenCalledTimes(1);
    expect(redisMock.eval.mock.calls[0]![0]).toBe(ROTATE_SESSION_LUA);
    expect(redisMock.sets.has(sessionIndexKey(userId))).toBe(false);
  });

  it('rotate 完成后 logout（仅 access）：同族旧 access/新 access/新 refresh 全失效、索引清族、版本不变', async () => {
    const res = await service.register({ phone: '13800000062', password: 'passw0rd', nickname: '阿豆' } as any);
    const userId = res.user.id;
    const oldAccess = tokens.verify(res.accessToken, 'access');
    const rotated = await tokens.rotate(res.refreshToken);
    expect(rotated.ok).toBe(true);
    if (!rotated.ok) return;
    const newAccess = tokens.verify(rotated.pair.accessToken, 'access');
    const newRefresh = tokens.verify(rotated.pair.refreshToken, 'refresh');

    await service.logout(newAccess.jti, undefined, userId);
    expect(await tokens.isActive(oldAccess.jti)).toBe(false);
    expect(await tokens.isActive(newAccess.jti)).toBe(false);
    expect(await tokens.isActive(newRefresh.jti)).toBe(false);
    const index = redisMock.sets.get(sessionIndexKey(userId)) ?? new Set();
    for (const jti of [oldAccess.jti, newAccess.jti, newRefresh.jti]) expect(index.has(jti)).toBe(false);
    expect(redisMock.peek(sessionVersionKey(userId))).toBe(null);
  });

  it('接口层交错：rotate 已验签签名待 eval 时 logout 先完成族撤销 ⇒ rotate expired 无新对存活', async () => {
    const res = await service.register({ phone: '13800000063', password: 'passw0rd', nickname: '阿豆' } as any);
    const userId = res.user.id;
    const access = tokens.verify(res.accessToken, 'access');
    const refresh = tokens.verify(res.refreshToken, 'refresh');
    const orig = redisMock.eval.getMockImplementation()!;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered!: () => void;
    const enteredP = new Promise<void>((resolve) => {
      entered = resolve;
    });
    let gated = false;
    redisMock.eval.mockImplementation(async (script: string, n: number, ...rest: unknown[]) => {
      if (script === ROTATE_SESSION_LUA && !gated) {
        gated = true;
        entered();
        await gate;
      }
      return (orig as (...a: unknown[]) => Promise<unknown>)(script, n, ...rest);
    });
    try {
      const pending = tokens.rotate(res.refreshToken);
      await enteredP;
      await service.logout(access.jti, undefined, userId);
      expect(await tokens.isActive(access.jti)).toBe(false);
      expect(await tokens.isActive(refresh.jti)).toBe(false);
      expect(redisMock.sets.has(sessionIndexKey(userId))).toBe(false);
      redisMock.set.mockClear();
      release();
      const rotated = await pending;
      expect(rotated).toEqual({ ok: false, code: ErrCode.TOKEN_EXPIRED });
      expect(redisMock.set).not.toHaveBeenCalled();
      expect(redisMock.sets.has(sessionIndexKey(userId))).toBe(false);
    } finally {
      release();
      redisMock.eval.mockImplementation(orig);
    }
  });

  it('接口层双轮换并发：恰一个胜者、同族恰一对新键入索引', async () => {
    const res = await service.register({ phone: '13800000064', password: 'passw0rd', nickname: '阿豆' } as any);
    const userId = res.user.id;
    const oldAccess = tokens.verify(res.accessToken, 'access');
    const [a, b] = await Promise.all([
      tokens.rotate(res.refreshToken),
      tokens.rotate(res.refreshToken),
    ]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    const winner = a.ok ? a : b;
    expect(winner.ok).toBe(true);
    if (!winner.ok) return;
    const na = tokens.verify(winner.pair.accessToken, 'access');
    const nr = tokens.verify(winner.pair.refreshToken, 'refresh');
    expect(na.sid).toBe(oldAccess.sid);
    const index = redisMock.sets.get(sessionIndexKey(userId)) ?? new Set();
    expect([...index].sort()).toEqual([oldAccess.jti, na.jti, nr.jti].sort());
  });

  describe('代理邀请码绑定（2026-10-26）', () => {
    it('带码注册：agent.bind 先于落库；code 归一大写；ownerId = 新 userId', async () => {
      const res = await service.register({
        phone: '13800000050',
        password: 'passw0rd',
        nickname: '阿豆',
        inviteCode: ' abcd2345 ',
      } as any);
      expect(currency.agentBind).toHaveBeenCalledWith({
        ownerId: res.user.id,
        code: 'ABCD2345',
        phone: '13800000050',
        source: 'signup',
      });
      const bindOrder = currency.agentBind.mock.invocationCallOrder[0]!;
      const createOrder = repo.create.mock.invocationCallOrder[0]!;
      expect(bindOrder).toBeLessThan(createOrder);
    });

    it('不带码/空码 ⇒ 不调 agent.bind', async () => {
      await service.register({ phone: '13800000051', password: 'passw0rd', nickname: '阿豆' } as any);
      await service.register({ phone: '13800000052', password: 'passw0rd', nickname: '阿豆', inviteCode: '   ' } as any);
      expect(currency.agentBind).not.toHaveBeenCalled();
    });

    it('无效码 ⇒ 11006，且不落库/不发赠币', async () => {
      currency.agentBind.mockRejectedValueOnce(
        new CurrencyServiceError(ErrCode.AGENT_INVITE_INVALID, '邀请码无效'),
      );
      configCache.signupGrant.mockReturnValueOnce(100);
      await expect(
        service.register({ phone: '13800000053', password: 'passw0rd', nickname: '阿豆', inviteCode: 'BAD' } as any),
      ).rejects.toMatchObject({ code: ErrCode.AGENT_INVITE_INVALID });
      expect(repo.create).not.toHaveBeenCalled();
      expect(currency.apply).not.toHaveBeenCalled();
    });

    it('绑定传输/其它业务失败 ⇒ 10007 fail-closed', async () => {
      currency.agentBind.mockRejectedValueOnce(
        new CurrencyServiceError(ErrCode.UPSTREAM_UNAVAILABLE, TRANSPORT_FAILURE_MESSAGE),
      );
      await expect(
        service.register({ phone: '13800000054', password: 'passw0rd', nickname: '阿豆', inviteCode: 'ABCD2345' } as any),
      ).rejects.toMatchObject({ code: ErrCode.UPSTREAM_UNAVAILABLE });
      expect(repo.create).not.toHaveBeenCalled();
    });

    it('ignored / already_bound 均视为成功（注册照常）', async () => {
      for (const status of ['ignored', 'already_bound'] as const) {
        currency.agentBind.mockResolvedValueOnce({ status });
        const res = await service.register({
          phone: status === 'ignored' ? '13800000055' : '13800000056',
          password: 'passw0rd',
          nickname: '阿豆',
          inviteCode: 'ABCD2345',
        } as any);
        expect(res.accessToken).toBeTruthy();
      }
    });

    it('必填开 + 缺码 ⇒ 11006 请填写邀请码，且不建用户/不发赠币/不调 agent.bind', async () => {
      configCache.agentInviteEnabled.mockReturnValue(true);
      configCache.agentInviteRequired.mockReturnValue(true);
      configCache.signupGrant.mockReturnValue(100);
      await expect(
        service.register({ phone: '13800000060', password: 'passw0rd', nickname: '阿豆' } as any),
      ).rejects.toMatchObject({ code: ErrCode.AGENT_INVITE_INVALID, message: '请填写邀请码' });
      expect(currency.agentBind).not.toHaveBeenCalled();
      expect(currency.apply).not.toHaveBeenCalled();
      expect(repo.create).not.toHaveBeenCalled();
    });

    it('必填开 + 空白串 ⇒ 同上', async () => {
      configCache.agentInviteEnabled.mockReturnValue(true);
      configCache.agentInviteRequired.mockReturnValue(true);
      await expect(
        service.register({ phone: '13800000061', password: 'passw0rd', nickname: '阿豆', inviteCode: '   ' } as any),
      ).rejects.toMatchObject({ code: ErrCode.AGENT_INVITE_INVALID, message: '请填写邀请码' });
    });

    it('必填关 / 入口关 ⇒ 缺码照常注册', async () => {
      for (const flags of [
        { enabled: true, required: false },
        { enabled: false, required: true },
        { enabled: false, required: false },
      ]) {
        configCache.agentInviteEnabled.mockReturnValue(flags.enabled);
        configCache.agentInviteRequired.mockReturnValue(flags.required);
        const res = await service.register({
          phone: `138000000${62 + Number(flags.enabled)}${Number(flags.required)}` as any,
          password: 'passw0rd',
          nickname: '阿豆',
        } as any);
        expect(res.accessToken).toBeTruthy();
      }
    });

    it('必填开 + agent.bind ignored(reason) ⇒ 注册成功且日志带 reason', async () => {
      configCache.agentInviteEnabled.mockReturnValue(true);
      configCache.agentInviteRequired.mockReturnValue(true);
      currency.agentBind.mockResolvedValueOnce({ status: 'ignored', reason: 'settings_disabled' });
      const { sink, records } = createCapturingSink();
      Logger.overrideLogger(createRedactingLogger(sink, { service: 'user-service' }));
      try {
        const res = await service.register({
          phone: '13800000070', password: 'passw0rd', nickname: '阿豆', inviteCode: 'ABCD2345',
        } as any);
        expect(res.accessToken).toBeTruthy();
        expect(records.some((r) => r.msg.includes('settings_disabled'))).toBe(true);
      } finally {
        Logger.overrideLogger(false as never);
      }
    });

    it('同手机号锁：SET NX 拿不到 ⇒ 429/10006，不建用户', async () => {
      redisMock.set.mockResolvedValueOnce(null);
      const err = (await service
        .register({ phone: '13800000080', password: 'passw0rd', nickname: '阿豆' } as any)
        .catch((e: unknown) => e)) as DomainError;
      expect(err).toMatchObject({ code: ErrCode.RATE_LIMITED });
      expect(toHttpException(err).getStatus()).toBe(429);
      expect(repo.create).not.toHaveBeenCalled();
    });

    it('同手机号锁：成功/失败都释放（Lua 条件删）；成功注册另走 pending clear + ISSUE_SESSION_PAIR_LUA，空码失败在签发前拒绝', async () => {
      const releasePrefix = "if redis.call('get', KEYS[1]) == ARGV[1]";
      const releaseCalls = (keyPrefix: string) =>
        redisMock.eval.mock.calls.filter(
          (c: unknown[]) => String(c[0]).startsWith(releasePrefix) && String(c[2]).startsWith(keyPrefix),
        ).length;
      const issueCalls = () =>
        redisMock.eval.mock.calls.filter((c: unknown[]) => c[0] === ISSUE_SESSION_PAIR_LUA)
          .length;

      await service.register({ phone: '13800000081', password: 'passw0rd', nickname: '阿豆' } as any);
      expect(releaseCalls('register:phone:')).toBe(1);
      expect(releaseCalls('register:pending:')).toBe(1);
      expect(issueCalls()).toBe(1);
      expect(redisMock.eval).toHaveBeenCalledTimes(3);

      redisMock.eval.mockClear();
      configCache.agentInviteEnabled.mockReturnValue(true);
      configCache.agentInviteRequired.mockReturnValue(true);
      await expect(
        service.register({ phone: '13800000082', password: 'passw0rd', nickname: '阿豆' } as any),
      ).rejects.toMatchObject({ code: ErrCode.AGENT_INVITE_INVALID });
      expect(releaseCalls('register:phone:')).toBe(1);
      expect(releaseCalls('register:pending:')).toBe(0);
      expect(issueCalls()).toBe(0);
      expect(redisMock.eval).toHaveBeenCalledTimes(1);
    });

    it('Redis 异常 ⇒ fail-open，注册照常', async () => {
      redisMock.set.mockRejectedValueOnce(new Error('redis down'));
      const res = await service.register({
        phone: '13800000083', password: 'passw0rd', nickname: '阿豆',
      } as any);
      expect(res.accessToken).toBeTruthy();
    });
  });

  // ─── 注册赠送链路（货币片 T6 / 规格 §2.7 + ⚙️8；§6.1 user-service 行全列）─────────

  /** `apply` 成功的下游回执样本（形状 = `CurrencyApplyData`）。 */
  const APPLY_DATA = {
    opId: 7,
    actionId: 'signup:x',
    entries: [{ ownerId: 'x', balanceAfter: 100 }],
    replayed: false,
  };

  it('grant=0（默认）⇒ 货币客户端**未被调用** + 用户照常落库（D4：一步都不进货币服务）', async () => {
    const res = await service.register({ phone: '13800000003', password: 'passw0rd', nickname: '阿豆' } as any);

    expect(res.user.phone).toBe('13800000003');
    expect(res.accessToken).toBeTruthy();
    expect(configCache.signupGrant).toHaveBeenCalled(); // 步骤 2 的读发生（无论值是多少）
    expect(currency.apply).not.toHaveBeenCalled();
    expect(repo.create).toHaveBeenCalledTimes(1);
  });

  it('grant>0 ⇒ **先货币后落库**：apply 载荷逐字（`signup:<userId>` / `signup_grant` / refId=userId），随后以同一 id 落库', async () => {
    configCache.signupGrant.mockReturnValue(100);
    currency.apply.mockResolvedValue(APPLY_DATA);

    const res = await service.register({ phone: '13800000004', password: 'passw0rd', nickname: '阿豆' } as any);

    expect(currency.apply).toHaveBeenCalledTimes(1);
    const applyReq = currency.apply.mock.calls[0]![0];
    const createdId = repo.create.mock.calls[0]![0].id as string;

    // actionId 形状 = `signup:<userId>`（设计 §5.1 的调用方约定）；userId = 落库那个 id。
    expect(applyReq).toEqual({
      actionId: `signup:${createdId}`,
      source: 'signup_grant',
      entries: [{ ownerId: createdId, delta: 100 }],
      refId: createdId,
    });
    expect(applyReq.actionId).toMatch(/^signup:[0-9a-f-]{36}$/);
    expect(res.user.id).toBe(createdId);
    // 时序：apply **先于**落库（invocationCallOrder）。
    expect(currency.apply.mock.invocationCallOrder[0]!).toBeLessThan(
      repo.create.mock.invocationCallOrder[0]!,
    );
  });

  it('grant>0 且 apply 业务失败（14002）⇒ 503+10007 信封、**本地零行**；原因只进日志', async () => {
    configCache.signupGrant.mockReturnValue(100);
    currency.apply.mockRejectedValue(
      new CurrencyServiceError(ErrCode.E_ACTION_CONFLICT, 'actionId 冲突（同 id 不同载荷）'),
    );
    const { sink, records } = createCapturingSink();
    Logger.overrideLogger(createRedactingLogger(sink, { service: 'user-service' }));
    try {
      const err = (await service
        .register({ phone: '13800000005', password: 'passw0rd', nickname: '阿豆' } as any)
        .catch((e: unknown) => e)) as DomainError;

      // 🔴 必须是 DomainError（裸 CurrencyServiceError 会被 toHttpException 翻成 400 ——
      // 「最像正确答案的错」；HTTP_STATUS[10007] = 503）。
      expect(err).toBeInstanceOf(DomainError);
      expect(err.code).toBe(ErrCode.UPSTREAM_UNAVAILABLE);
      expect(err.code).toBe(10007);
      expect(err.message).toBe(TRANSPORT_FAILURE_MESSAGE); // 固定文案（不内插下游原因）

      // HTTP 边界用**真映射函数**走一遍：同一个错误对象 ⇒ 503 + 10007 信封（⚙️8）。
      const httpErr = toHttpException(err);
      expect(httpErr.getStatus()).toBe(503);
      expect(httpErr.getResponse()).toMatchObject({ code: 10007, data: null });

      // 零本地行：users 落库**没有发生**（重试干净的前提）。
      expect(repo.create).not.toHaveBeenCalled();

      // 不透传 ≠ 不留痕：下游码进日志。
      const warns = records.filter((r) => r.level === 'warn').map((r) => r.msg).join('\n');
      expect(warns).toContain('code=14002');
    } finally {
      Logger.overrideLogger(new Logger());
    }
  });

  it('grant>0 且 apply 传输失败 ⇒ 同上（10007 固定文案）、零本地行；重试干净（第二次恰落一行）', async () => {
    configCache.signupGrant.mockReturnValue(100);
    currency.apply.mockRejectedValueOnce(
      new CurrencyServiceError(ErrCode.UPSTREAM_UNAVAILABLE, TRANSPORT_FAILURE_MESSAGE),
    );

    await expect(
      service.register({ phone: '13800000006', password: 'passw0rd', nickname: '阿豆' } as any),
    ).rejects.toMatchObject({ code: ErrCode.UPSTREAM_UNAVAILABLE, message: TRANSPORT_FAILURE_MESSAGE });
    expect(repo.create).not.toHaveBeenCalled(); // 第一次：零本地行

    // 客户端重试（一次全新的注册）：apply 成功 ⇒ 正常落库 —— 本地没有任何半程残留。
    currency.apply.mockResolvedValueOnce(APPLY_DATA);
    const res = await service.register({ phone: '13800000006', password: 'passw0rd', nickname: '阿豆' } as any);
    expect(res.user.phone).toBe('13800000006');
    expect(repo.create).toHaveBeenCalledTimes(1);
    expect(currency.apply).toHaveBeenCalledTimes(2); // 失败 1 + 重试 1（无从「看到」第一次的失败）
  });

  it('手机号预检**先于**赠送读取/发币：已注册 ⇒ 11001，且 signupGrant/apply 都未被碰', async () => {
    repo.findByPhone.mockResolvedValueOnce({ id: 'u1' });

    await expect(
      service.register({ phone: '13800000001', password: 'passw0rd', nickname: '阿豆' } as any),
    ).rejects.toMatchObject({ code: ErrCode.PHONE_TAKEN });

    expect(configCache.signupGrant).not.toHaveBeenCalled();
    expect(currency.apply).not.toHaveBeenCalled();
  });

  // ─── 设备绑定闸（设备绑定片；开关 risk.deviceBindingEnabled 默认关）──────────────────

  it('设备开关关（默认）⇒ register/login/refresh 都**不碰**绑定服务（零行为变化）', async () => {
    const hash = await bcrypt.hash('passw0rd', 10);
    repo.findByPhone.mockResolvedValueOnce({
      id: 'u1', phone: '13800000001', passwordHash: hash, status: 'active', nickname: null,
    });
    await service.login({ phone: '13800000001', password: 'passw0rd', deviceId: 'dev-device-1234' } as any);
    await service.register({ phone: '13800000010', password: 'passw0rd', nickname: '阿豆', deviceId: 'dev-device-1234' } as any);
    const pair = await service.register({ phone: '13800000011', password: 'passw0rd', nickname: '阿豆' } as any);
    await service.refresh(pair.refreshToken, 'dev-device-1234');

    expect(deviceBindings.checkOrBind).not.toHaveBeenCalled();
  });

  it('设备开关开 ⇒ register/login 以 (userId, deviceId) 过闸；无 deviceId 透传 undefined（fail-open 在服务侧）', async () => {
    configCache.deviceBindingEnabled.mockReturnValue(true);

    const registered = await service.register({
      phone: '13800000020', password: 'passw0rd', nickname: '阿豆', deviceId: 'dev-device-1234',
    } as any);
    expect(deviceBindings.checkOrBind).toHaveBeenLastCalledWith(registered.user.id, 'dev-device-1234');

    const hash = await bcrypt.hash('passw0rd', 10);
    repo.findByPhone.mockResolvedValueOnce({
      id: 'u9', phone: '13800000009', passwordHash: hash, status: 'active', nickname: null,
    });
    await service.login({ phone: '13800000009', password: 'passw0rd' } as any);
    expect(deviceBindings.checkOrBind).toHaveBeenLastCalledWith('u9', undefined);
  });

  it('设备开关开 + 绑定不一致 ⇒ login 抛 11005（密码已验证之后；不发令牌）', async () => {
    configCache.deviceBindingEnabled.mockReturnValue(true);
    const hash = await bcrypt.hash('passw0rd', 10);
    repo.findByPhone.mockResolvedValueOnce({
      id: 'u1', phone: '13800000001', passwordHash: hash, status: 'active', nickname: null,
    });
    deviceBindings.checkOrBind.mockRejectedValueOnce(
      new DomainError(ErrCode.DEVICE_MISMATCH, '账号已绑定其他设备'),
    );

    await expect(
      service.login({ phone: '13800000001', password: 'passw0rd', deviceId: 'dev-device-1234' } as any),
    ).rejects.toMatchObject({ code: ErrCode.DEVICE_MISMATCH });
  });

  it('设备开关开 + refresh：闸在轮换成功之后——闸抛 11005 时旧 refresh jti 已被消费', async () => {
    // 先在开关关时建一个真会话拿到 refresh token。
    const pair = await service.register({ phone: '13800000030', password: 'passw0rd', nickname: '阿豆' } as any);
    const refreshClaims = tokens.verify(pair.refreshToken, 'refresh');
    expect(await tokens.isActive(refreshClaims.jti)).toBe(true);

    configCache.deviceBindingEnabled.mockReturnValue(true);
    deviceBindings.checkOrBind.mockRejectedValueOnce(
      new DomainError(ErrCode.DEVICE_MISMATCH, '账号已绑定其他设备'),
    );
    await expect(service.refresh(pair.refreshToken, 'dev-device-1234')).rejects.toMatchObject({
      code: ErrCode.DEVICE_MISMATCH,
    });
    // rotate 的原子 DEL 已发生：偷走会话的一方烧掉了落手 token，绑定设备的其他会话不受影响。
    expect(await tokens.isActive(refreshClaims.jti)).toBe(false);
    expect(deviceBindings.checkOrBind).toHaveBeenLastCalledWith(refreshClaims.sub, 'dev-device-1234');
  });

  describe('登录/再认证失败限流（第三批 T1）', () => {
    const hashFor = (pw: string) => bcrypt.hash(pw, 10);

    it('常量与键形状：窗口/阈值/退避封顶；登录键按 trim 归一且不含明文手机号', () => {
      expect(AUTH_FAIL_WINDOW_MS).toBe(15 * 60_000);
      expect(AUTH_FAIL_THRESHOLD).toBe(5);
      expect(AUTH_LOCK_BASE_MS).toBe(60_000);
      expect(AUTH_LOCK_MAX_MS).toBe(15 * 60_000);
      expect(authLoginKey(' 13800000100 ')).toBe(authLoginKey('13800000100'));
      expect(authLoginKey('13800000100')).toMatch(/^ratelimit:player-login-fail:[0-9a-f]{64}$/);
      expect(authLoginKey('13800000100')).not.toContain('13800000100');
      expect(authLoginLockKey('13800000100')).toBe(
        'ratelimit:player-login-lock:' + authLoginKey('13800000100').split(':').pop(),
      );
      expect(authReauthKey('u1')).toBe('ratelimit:player-reauth-fail:u1');
      expect(authReauthLockKey('u1')).toBe('ratelimit:player-reauth-lock:u1');
    });

    it('登录 5 次错密后第 6 次（含正确密码）10006/429 且不查库；退避 60/120/240/480/900s 封顶', async () => {
      const hash = await hashFor('right');
      const phone = '13800000100';
      repo.findByPhone.mockResolvedValue({
        id: 'u1',
        phone,
        passwordHash: hash,
        status: 'active',
        nickname: null,
      });

      for (let i = 0; i < 5; i += 1) {
        await expect(service.login({ phone, password: 'wrong' } as any)).rejects.toMatchObject({
          code: ErrCode.BAD_CREDENTIALS,
        });
      }
      const callsBefore = repo.findByPhone.mock.calls.length;
      const err = (await service
        .login({ phone, password: 'right' } as any)
        .catch((e: unknown) => e)) as DomainError;
      expect(err).toMatchObject({ code: ErrCode.RATE_LIMITED, message: AUTH_RATE_LIMIT_MESSAGE });
      expect(toHttpException(err).getStatus()).toBe(429);
      expect(repo.findByPhone.mock.calls.length).toBe(callsBefore); // 锁命中不查库

      const lockTtl = (): number => {
        const entry = redisMock.peek(authLoginLockKey(phone));
        if (entry === null) throw new Error('lock key missing');
        return entry.expiresAt === null ? -1 : entry.expiresAt - redisMock.now();
      };
      expect(lockTtl()).toBe(60_000);

      // 锁到期后下一次错密把计数推到 6 ⇒ 120s，再 7⇒240s、8⇒480s、9⇒900s（封顶）
      const expected = [120_000, 240_000, 480_000, 900_000];
      for (const ttl of expected) {
        redisMock.advance(lockTtl());
        await expect(service.login({ phone, password: 'wrong' } as any)).rejects.toMatchObject({
          code: ErrCode.BAD_CREDENTIALS,
        });
        expect(lockTtl()).toBe(ttl);
      }

      // 锁满 900s 后（失败计数窗亦到期）正确密码可重新登录并清零
      redisMock.advance(900_000);
      await expect(service.login({ phone, password: 'right' } as any)).resolves.toMatchObject({
        accessToken: expect.any(String),
      });
      expect(redisMock.peek(authLoginKey(phone))).toBeNull();
      expect(redisMock.peek(authLoginLockKey(phone))).toBeNull();
    });

    it('成功登录清零：4 次错密后成功，随后 4 次错密仍不锁定；第 5 次才锁', async () => {
      const hash = await hashFor('right');
      const phone = '13800000101';
      repo.findByPhone.mockResolvedValue({
        id: 'u1', phone, passwordHash: hash, status: 'active', nickname: null,
      });

      for (let i = 0; i < 4; i += 1) {
        await expect(service.login({ phone, password: 'wrong' } as any)).rejects.toMatchObject({
          code: ErrCode.BAD_CREDENTIALS,
        });
      }
      await expect(service.login({ phone, password: 'right' } as any)).resolves.toMatchObject({
        accessToken: expect.any(String),
      });
      expect(redisMock.peek(authLoginKey(phone))).toBeNull();
      for (let i = 0; i < 4; i += 1) {
        await expect(service.login({ phone, password: 'wrong' } as any)).rejects.toMatchObject({
          code: ErrCode.BAD_CREDENTIALS,
        });
      }
      expect(redisMock.peek(authLoginLockKey(phone))).toBeNull();
      expect((redisMock.peek(authLoginKey(phone))?.value ?? '')).toBe('4');
    });

    it('不同手机号互不影响；键按 trim 归一但查库保持原值', async () => {
      const hash = await hashFor('right');
      const lockedPhone = '13800000102';
      const otherPhone = '13800000103';
      const user = {
        id: 'u1', phone: lockedPhone, passwordHash: hash, status: 'active', nickname: null,
      };
      repo.findByPhone.mockImplementation(async (p: string) =>
        p === lockedPhone || p === otherPhone ? user : null,
      );
      for (let i = 0; i < 5; i += 1) {
        await expect(service.login({ phone: lockedPhone, password: 'wrong' } as any)).rejects.toMatchObject({
          code: ErrCode.BAD_CREDENTIALS,
        });
      }
      await expect(service.login({ phone: otherPhone, password: 'right' } as any)).resolves.toMatchObject({
        accessToken: expect.any(String),
      });

      const padded = ` ${lockedPhone} `;
      const callsBefore = repo.findByPhone.mock.calls.length;
      await expect(service.login({ phone: padded, password: 'right' } as any)).rejects.toMatchObject({
        code: ErrCode.RATE_LIMITED,
      });
      expect(repo.findByPhone.mock.calls.length).toBe(callsBefore); // 锁命中不查库
      expect(redisMock.peek(authLoginLockKey(padded))).not.toBeNull();
    });

    it('仅密码错误计次：不存在/封禁不计；密码正确但设备绑定失败仍清零', async () => {
      const missingPhone = '13800000104';
      await expect(service.login({ phone: missingPhone, password: 'x' } as any)).rejects.toMatchObject({
        code: ErrCode.USER_NOT_FOUND,
      });
      expect(redisMock.peek(authLoginKey(missingPhone))).toBeNull();

      const bannedPhone = '13800000105';
      const hash = await hashFor('right');
      repo.findByPhone.mockResolvedValueOnce({
        id: 'u1', phone: bannedPhone, passwordHash: hash, status: 'banned', nickname: null,
      });
      await expect(service.login({ phone: bannedPhone, password: 'right' } as any)).rejects.toMatchObject({
        code: ErrCode.USER_BANNED,
      });
      expect(redisMock.peek(authLoginKey(bannedPhone))).toBeNull();

      const devicePhone = '13800000106';
      repo.findByPhone.mockResolvedValue({
        id: 'u2', phone: devicePhone, passwordHash: hash, status: 'active', nickname: null,
      });
      for (let i = 0; i < 4; i += 1) {
        await expect(service.login({ phone: devicePhone, password: 'wrong' } as any)).rejects.toMatchObject({
          code: ErrCode.BAD_CREDENTIALS,
        });
      }
      configCache.deviceBindingEnabled.mockReturnValue(true);
      deviceBindings.checkOrBind.mockRejectedValueOnce(
        new DomainError(ErrCode.DEVICE_MISMATCH, '账号已绑定其他设备'),
      );
      await expect(
        service.login({ phone: devicePhone, password: 'right', deviceId: 'dev-device-1234' } as any),
      ).rejects.toMatchObject({ code: ErrCode.DEVICE_MISMATCH });
      expect(redisMock.peek(authLoginKey(devicePhone))).toBeNull();
      expect(redisMock.peek(authLoginLockKey(devicePhone))).toBeNull();
    });

    it('Redis 故障 fail-open（get/eval/del 抛错仍按原错误语义/成功路径）+ warn 留痕', async () => {
      const { sink, records } = createCapturingSink();
      Logger.overrideLogger(createRedactingLogger(sink, { service: 'user-service' }));
      try {
        const hash = await hashFor('right');
        const phone = '13800000107';
        repo.findByPhone.mockResolvedValue({
          id: 'u3', phone, passwordHash: hash, status: 'active', nickname: null,
        });
        redisMock.get.mockRejectedValueOnce(new Error('redis down'));
        redisMock.eval.mockRejectedValueOnce(new Error('redis down'));
        await expect(service.login({ phone, password: 'wrong' } as any)).rejects.toMatchObject({
          code: ErrCode.BAD_CREDENTIALS,
        });
        redisMock.get.mockRejectedValueOnce(new Error('redis down'));
        redisMock.del.mockRejectedValueOnce(new Error('redis down'));
        await expect(service.login({ phone, password: 'right' } as any)).resolves.toMatchObject({
          accessToken: expect.any(String),
        });
        // reauth 同样 fail-open（get/eval/del 故障）
        const reauthUser = {
          id: 'u4', phone: '13800000110', passwordHash: hash, status: 'active', nickname: null,
        };
        repo.findById.mockResolvedValue(reauthUser);
        redisMock.get.mockRejectedValueOnce(new Error('redis down'));
        redisMock.eval.mockRejectedValueOnce(new Error('redis down'));
        await expect(service.reauth(reauthUser.id, 'wrong')).rejects.toMatchObject({
          code: ErrCode.BAD_CREDENTIALS,
        });
        redisMock.get.mockRejectedValueOnce(new Error('redis down'));
        redisMock.del.mockRejectedValueOnce(new Error('redis down'));
        await expect(service.reauth(reauthUser.id, 'right')).resolves.toEqual({
          ticket: expect.any(String),
        });
        const warns = records.filter((r) => r.level === 'warn').map((r) => r.msg);
        expect(warns.some((m) => m.includes('auth rate limit check unavailable'))).toBe(true);
        expect(warns.some((m) => m.includes('auth failure counter unavailable'))).toBe(true);
        expect(warns.some((m) => m.includes('auth failure counter clear failed'))).toBe(true);
      } finally {
        Logger.overrideLogger(new Logger());
      }
    });

    it('键按 trim 归一但未锁路径查库仍传原始 dto.phone（兼容历史注册形状）', async () => {
      const hash = await hashFor('right');
      const rawPhone = ' 13800000111 ';
      const user = {
        id: 'u5', phone: '13800000111', passwordHash: hash, status: 'active', nickname: null,
      };
      repo.findByPhone.mockResolvedValue(user);
      await expect(service.login({ phone: rawPhone, password: 'right' } as any)).resolves.toMatchObject({
        accessToken: expect.any(String),
      });
      expect(repo.findByPhone).toHaveBeenLastCalledWith(rawPhone);
    });

    it('再认证失败限流：5 次错密锁、第 6 次不查库；成功清零；与登录桶互不影响', async () => {
      const hash = await hashFor('right');
      const user = { id: 'u-reauth', phone: '13800000108', passwordHash: hash, status: 'active', nickname: null };
      repo.findById.mockResolvedValue(user);

      for (let i = 0; i < 5; i += 1) {
        await expect(service.reauth(user.id, 'wrong')).rejects.toMatchObject({
          code: ErrCode.BAD_CREDENTIALS,
        });
      }
      const callsBefore = repo.findById.mock.calls.length;
      const err = (await service.reauth(user.id, 'right').catch((e: unknown) => e)) as DomainError;
      expect(err).toMatchObject({ code: ErrCode.RATE_LIMITED, message: AUTH_RATE_LIMIT_MESSAGE });
      expect(repo.findById.mock.calls.length).toBe(callsBefore);

      // 登录桶不受 reauth 锁影响
      repo.findByPhone.mockResolvedValue({ ...user, id: 'u-login', phone: '13800000109' });
      await expect(
        service.login({ phone: '13800000109', password: 'right' } as any),
      ).resolves.toMatchObject({ accessToken: expect.any(String) });

      // 锁到期后正确密码成功并清零
      redisMock.advance(60_000);
      await expect(service.reauth(user.id, 'right')).resolves.toEqual({ ticket: expect.any(String) });
      expect(redisMock.peek(authReauthKey(user.id))).toBeNull();
      expect(redisMock.peek(authReauthLockKey(user.id))).toBeNull();
    });
  });

  describe('账号安全闭环：mustChangePassword / 登录版本快照 / mcp / logout 索引', () => {
    it('注册返回 mustChangePassword=false 且令牌无 mcp；登录行 1 ⇒ true + mcp；refresh 保留 mcp', async () => {
      const reg = await service.register({
        phone: '13800000201', password: 'passw0rd', nickname: '阿豆',
      } as any);
      expect(reg.user.mustChangePassword).toBe(false);
      expect(tokens.verify(reg.accessToken, 'access').mcp).toBeUndefined();
      expect(tokens.verify(reg.refreshToken, 'refresh').mcp).toBeUndefined();

      const hash = await bcrypt.hash('right', 10);
      repo.findByPhone.mockResolvedValueOnce({
        id: 'u-mcp', phone: '13800000202', passwordHash: hash, status: 'active', nickname: null, mustChangePassword: 1,
      });
      repo.findByIdForShare.mockResolvedValueOnce({
        id: 'u-mcp', phone: '13800000202', passwordHash: hash, status: 'active', nickname: null, mustChangePassword: 1,
      });
      const login = await service.login({ phone: '13800000202', password: 'right' } as any);
      expect(login.user.mustChangePassword).toBe(true);
      const access = tokens.verify(login.accessToken, 'access');
      const refresh = tokens.verify(login.refreshToken, 'refresh');
      expect(access.mcp).toBe(true);
      expect(refresh.mcp).toBe(true);

      const refreshed = await service.refresh(login.refreshToken);
      expect(tokens.verify(refreshed.accessToken, 'access').mcp).toBe(true);
      expect(tokens.verify(refreshed.refreshToken, 'refresh').mcp).toBe(true);
    });

    it('登录两段读：旧行+新版本场景以最新行 mustChangePassword 签发，且 expectedVersion=快照版本', async () => {
      const hash = await bcrypt.hash('right', 10);
      await redisMock.set(sessionVersionKey('u1'), '2');
      repo.findByPhone.mockResolvedValueOnce({
        id: 'u1', phone: '13800000203', passwordHash: hash, status: 'active', nickname: null, mustChangePassword: 0,
      });
      repo.findByIdForShare.mockResolvedValueOnce({
        id: 'u1', phone: '13800000203', passwordHash: hash, status: 'active', nickname: null, mustChangePassword: true,
      });
      const res = await service.login({ phone: '13800000203', password: 'right' } as any);
      expect(res.user.mustChangePassword).toBe(true);
      const access = tokens.verify(res.accessToken, 'access');
      expect(access.ver).toBe(2);
      expect(access.mcp).toBe(true);
    });

    it('登录后签发前版本被 revokeAll 递增：仍按快照版本签发（旧版本令牌，不会拿到新版本）', async () => {
      const hash = await bcrypt.hash('right', 10);
      repo.findByPhone.mockResolvedValueOnce({
        id: 'u1', phone: '13800000204', passwordHash: hash, status: 'active', nickname: null, mustChangePassword: 0,
      });
      repo.findByIdForShare.mockResolvedValueOnce({
        id: 'u1', phone: '13800000204', passwordHash: hash, status: 'active', nickname: null, mustChangePassword: 0,
      });
      const origIssue = tokens.issuePair.bind(tokens);
      const issueSpy = vi.spyOn(tokens, 'issuePair').mockImplementation(async (user, expected) => {
        await redisMock.set(sessionVersionKey(user.id), '1');
        return origIssue(user, expected);
      });
      const res = await service.login({ phone: '13800000204', password: 'right' } as any);
      expect(issueSpy).toHaveBeenCalledWith(expect.objectContaining({ id: 'u1' }), 0);
      expect(tokens.verify(res.accessToken, 'access').ver).toBe(0);
      expect(Number(redisMock.peek(sessionVersionKey('u1'))?.value)).toBe(1);
      issueSpy.mockRestore();
    });

    it('logout 第三参 userId：access/refresh 都从用户索引移除', async () => {
      const res = await service.register({
        phone: '13800000205', password: 'passw0rd', nickname: '阿豆',
      } as any);
      const userId = res.user.id;
      const access = tokens.verify(res.accessToken, 'access');
      const refresh = tokens.verify(res.refreshToken, 'refresh');
      expect(redisMock.sets.get(sessionIndexKey(userId))?.has(access.jti)).toBe(true);
      await service.logout(access.jti, res.refreshToken, userId);
      expect(redisMock.sets.get(sessionIndexKey(userId))?.has(access.jti) ?? false).toBe(false);
      expect(redisMock.sets.get(sessionIndexKey(userId))?.has(refresh.jti) ?? false).toBe(false);
    });

    it('register 入口校验密码策略：5/65/超 72 字节 ⇒ BAD_PARAM，且在查重/邀请码/货币/落库之前', async () => {
      for (const bad of ['12345', 'a'.repeat(65), '密'.repeat(25)]) {
        await expect(
          service.register({ phone: '13800000206', password: bad, nickname: '阿豆' } as any),
        ).rejects.toMatchObject({ code: ErrCode.BAD_PARAM });
      }
      expect(repo.findByPhone).not.toHaveBeenCalled();
      expect(repo.create).not.toHaveBeenCalled();
      expect(currency.apply).not.toHaveBeenCalled();
      expect(currency.agentBind).not.toHaveBeenCalled();
    });
  });


  describe('注册闸冷启 fail-closed（第十批：真实 ConfigCacheService）', () => {
    const ENV = 'AUTH_REGISTER_FAIL_CLOSED';
    const prevEnv = process.env[ENV];
    const prevPush = process.env.CONFIG_SYNC_DISABLE_PUSH;
    const prevNet = process.env.CONFIG_SYNC_SAFETY_NET_MS;

    const restoreEnv = () => {
      if (prevEnv === undefined) delete process.env[ENV];
      else process.env[ENV] = prevEnv;
      if (prevPush === undefined) delete process.env.CONFIG_SYNC_DISABLE_PUSH;
      else process.env.CONFIG_SYNC_DISABLE_PUSH = prevPush;
      if (prevNet === undefined) delete process.env.CONFIG_SYNC_SAFETY_NET_MS;
      else process.env.CONFIG_SYNC_SAFETY_NET_MS = prevNet;
    };

    const realCacheNull = (): ConfigCacheService =>
      new ConfigCacheService({ snapshot: vi.fn() } as never);

    const buildWith = (cache: ConfigCacheService): AuthService =>
      new AuthService(
        repo,
        tokens,
        cache,
        currency as unknown as CurrencyClient,
        redisMock,
        deviceBindings as never,
      );

    afterEach(() => {
      Logger.overrideLogger(new Logger());
      vi.restoreAllMocks();
      restoreEnv();
    });

    it('env=1 + 快照 null ⇒ register 11008/403 且零手机锁/查库/货币/落库；启动/active warn 可见', async () => {
      process.env[ENV] = '1';
      const { sink, records } = createCapturingSink();
      Logger.overrideLogger(createRedactingLogger(sink, { service: 'user-service' }));
      const svc = buildWith(realCacheNull());

      await expect(
        svc.register({ phone: '13800000301', password: 'passw0rd', nickname: '阿豆' } as any),
      ).rejects.toMatchObject({
        code: ErrCode.REGISTER_DISABLED,
        message: '当前暂停注册，请稍后再试',
      });
      expect(
        toHttpException(
          new DomainError(ErrCode.REGISTER_DISABLED, '当前暂停注册，请稍后再试'),
        ).getStatus(),
      ).toBe(403);
      expect(redisMock.set).not.toHaveBeenCalled();
      expect(repo.findByPhone).not.toHaveBeenCalled();
      expect(repo.create).not.toHaveBeenCalled();
      expect(currency.apply).not.toHaveBeenCalled();
      expect(currency.agentBind).not.toHaveBeenCalled();
      const all = records.map((r) => JSON.stringify(r)).join('\n');
      expect(all).toContain(`${ENV}=on`);
      expect(all).toContain('break-glass active');
    });

    it('env 未设 + 快照 null ⇒ 注册正常成功（既有行为）', async () => {
      delete process.env[ENV];
      const svc = buildWith(realCacheNull());
      const res = await svc.register({
        phone: '13800000302',
        password: 'passw0rd',
        nickname: '阿豆',
      } as any);
      expect(res.accessToken).toBeTruthy();
      expect(repo.create).toHaveBeenCalledTimes(1);
      expect(redisMock.set).toHaveBeenCalled();
    });

    it('快照优先：env=1 + 快照 registerEnabled=true ⇒ 注册成功', async () => {
      process.env[ENV] = '1';
      process.env.CONFIG_SYNC_DISABLE_PUSH = '1';
      const { sink } = createCapturingSink();
      Logger.overrideLogger(createRedactingLogger(sink, { service: 'user-service' }));
      const snapshot = vi.fn(async () => ({
        config: { 'auth.registerEnabled': { value: true, version: 1 } },
        version: 1,
      }));
      const cache = new ConfigCacheService({ snapshot } as never);
      cache.onModuleInit();
      try {
        await cache.waitForFirstSnapshot();
        const svc = buildWith(cache);
        const res = await svc.register({
          phone: '13800000303',
          password: 'passw0rd',
          nickname: '阿豆',
        } as any);
        expect(res.accessToken).toBeTruthy();
        expect(repo.create).toHaveBeenCalledTimes(1);
      } finally {
        cache.onApplicationShutdown();
      }
    });

    it('快照优先：env=1 + 快照 registerEnabled=false ⇒ 11008 且零副作用', async () => {
      process.env[ENV] = '1';
      process.env.CONFIG_SYNC_DISABLE_PUSH = '1';
      const { sink } = createCapturingSink();
      Logger.overrideLogger(createRedactingLogger(sink, { service: 'user-service' }));
      const snapshot = vi.fn(async () => ({
        config: { 'auth.registerEnabled': { value: false, version: 1 } },
        version: 1,
      }));
      const cache = new ConfigCacheService({ snapshot } as never);
      cache.onModuleInit();
      try {
        await cache.waitForFirstSnapshot();
        const svc = buildWith(cache);
        await expect(
          svc.register({ phone: '13800000304', password: 'passw0rd', nickname: '阿豆' } as any),
        ).rejects.toMatchObject({ code: ErrCode.REGISTER_DISABLED });
        expect(redisMock.set).not.toHaveBeenCalled();
        expect(repo.findByPhone).not.toHaveBeenCalled();
        expect(repo.create).not.toHaveBeenCalled();
        expect(currency.apply).not.toHaveBeenCalled();
      } finally {
        cache.onApplicationShutdown();
      }
    });
  });

  describe('注册重试幂等（第十四批：主键纯 UUID + grant 侧车键）', () => {
    const UUID_LIKE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const baseDto = (phone: string, inviteCode?: string) => ({
      phone,
      password: 'passw0rd',
      nickname: '阿豆',
      ...(inviteCode === undefined ? {} : { inviteCode }),
    });
    /** 零断言 helper：主键与侧车（同前缀）一并匹配（用于「无任何 pending 操作」断言）。 */
    const pendingCalls = (mock: ReturnType<typeof vi.fn>, argIndex = 0) =>
      mock.mock.calls.filter((c: unknown[]) =>
        String(c[argIndex]).startsWith(REGISTER_PENDING_KEY_PREFIX),
      );
    /** 精确主键过滤（`register:pending:{hash}` 恰等；排除侧车 `register:pending:grant:...`）。 */
    const pendingMainCalls = (mock: ReturnType<typeof vi.fn>, phone: string, argIndex = 0) =>
      mock.mock.calls.filter((c: unknown[]) => String(c[argIndex]) === registerPendingKey(phone));
    /** 读取主键 + 侧车；默认强制主键 raw 为纯 UUID（legacy JSON 集成用例显式 allowLegacyJson）。 */
    const pendingOf = (phone: string, opts: { allowLegacyJson?: boolean } = {}) => {
      const raw = redisMock.peek(registerPendingKey(phone))?.value;
      if (raw === undefined || raw === null) return null;
      const parsed = parsePendingValue(raw);
      if (parsed === null) return null;
      const mainIsUuid = UUID_LIKE.test(raw);
      if (!mainIsUuid && !opts.allowLegacyJson) {
        throw new Error(`pendingOf(${phone}): 主键值必须为纯 UUID（收到 ${raw}）`);
      }
      const sidecarRaw = redisMock.peek(registerPendingGrantKey(phone))?.value ?? null;
      let grant = parsed.grant;
      if (grant === null && sidecarRaw !== null) {
        const snap = parsePendingGrantSnapshot(sidecarRaw, parsed.userId);
        if (snap !== null) grant = snap.grant;
      }
      return {
        userId: parsed.userId,
        grant,
        raw,
        mainIsUuid,
        sidecarRaw,
      };
    };
    const withFakeEval = async (
      override: (orig: (...args: unknown[]) => Promise<unknown>, ...args: unknown[]) => Promise<unknown>,
      fn: () => Promise<void>,
    ) => {
      const orig = redisMock.eval.getMockImplementation()!;
      redisMock.eval.mockImplementation((script: string, n: number, ...rest: unknown[]) =>
        override(orig, script, n, ...rest),
      );
      try {
        await fn();
      } finally {
        redisMock.eval.mockImplementation(orig);
      }
    };

    it('bind 响应丢失重试：复用同 ownerId；第一次 apply 0 次，第二次 apply 1 次同 actionId；pending 成功后删除', async () => {
      const phone = '13800009001';
      configCache.agentInviteEnabled.mockReturnValue(true);
      configCache.signupGrant.mockReturnValue(100);
      currency.agentBind
        .mockRejectedValueOnce(
          new CurrencyServiceError(ErrCode.UPSTREAM_UNAVAILABLE, TRANSPORT_FAILURE_MESSAGE),
        )
        .mockResolvedValueOnce({ status: 'already_bound' });

      await expect(
        service.register(baseDto(phone, 'ABCD2345') as any),
      ).rejects.toMatchObject({ code: ErrCode.UPSTREAM_UNAVAILABLE });
      expect(currency.agentBind).toHaveBeenCalledTimes(1);
      expect(currency.apply).not.toHaveBeenCalled();
      expect(repo.create).not.toHaveBeenCalled();
      const p1 = pendingOf(phone);
      expect(p1?.userId).toMatch(UUID_LIKE);
      expect(p1?.grant).toBeNull();
      // bind 失败发生在 apply 前 ⇒ 不冻结 grant（JSON 且 grant:null）
      expect(p1?.mainIsUuid).toBe(true);
      expect(p1?.raw).toBe(p1?.userId);
      expect(p1?.sidecarRaw).toBeNull();

      const res = await service.register(baseDto(phone, 'ABCD2345') as any);
      expect(res.accessToken).toBeTruthy();
      expect(currency.agentBind).toHaveBeenCalledTimes(2);
      const owner1 = currency.agentBind.mock.calls[0]![0].ownerId;
      const owner2 = currency.agentBind.mock.calls[1]![0].ownerId;
      expect(owner1).toBe(owner2);
      expect(owner2).toBe(res.user.id);
      expect(repo.create).toHaveBeenCalledTimes(1);
      expect(repo.create.mock.calls[0]![0].id).toBe(owner2);
      expect(currency.apply).toHaveBeenCalledTimes(1);
      expect(currency.apply.mock.calls[0]![0].actionId).toBe(`signup:${owner2}`);
      expect(currency.apply.mock.calls[0]![0].entries).toEqual([{ ownerId: owner2, delta: 100 }]);
      expect(redisMock.peek(registerPendingKey(phone))).toBeNull();
    });

    it('bind 成功 + grant 失败重试：复用同 ownerId/actionId，第二次 replayed；pending 首次含冻结 grant', async () => {
      const phone = '13800009002';
      configCache.signupGrant.mockReturnValue(100);
      currency.agentBind
        .mockResolvedValueOnce({ status: 'bound' })
        .mockResolvedValueOnce({ status: 'already_bound' });
      currency.apply
        .mockRejectedValueOnce(
          new CurrencyServiceError(ErrCode.UPSTREAM_UNAVAILABLE, TRANSPORT_FAILURE_MESSAGE),
        )
        .mockResolvedValueOnce({ ...APPLY_DATA, replayed: true });

      await expect(
        service.register(baseDto(phone, 'ABCD2345') as any),
      ).rejects.toMatchObject({ code: ErrCode.UPSTREAM_UNAVAILABLE });
      const p1 = pendingOf(phone);
      expect(p1?.userId).toMatch(UUID_LIKE);
      expect(p1?.grant).toBe(100);
      expect(p1?.mainIsUuid).toBe(true);
      expect(p1?.sidecarRaw).toBe(encodePendingGrantSnapshot(p1!.userId, 100));

      const res = await service.register(baseDto(phone, 'ABCD2345') as any);
      expect(currency.agentBind).toHaveBeenCalledTimes(2);
      expect(currency.agentBind.mock.calls[0]![0].ownerId).toBe(
        currency.agentBind.mock.calls[1]![0].ownerId,
      );
      expect(currency.apply).toHaveBeenCalledTimes(2);
      const action1 = currency.apply.mock.calls[0]![0].actionId;
      const action2 = currency.apply.mock.calls[1]![0].actionId;
      expect(action1).toBe(`signup:${res.user.id}`);
      expect(action2).toBe(action1);
      expect(repo.create).toHaveBeenCalledTimes(1);
      expect(redisMock.peek(registerPendingKey(phone))).toBeNull();
    });

    it('bind+grant 成功 + create 失败重试：两次 create 同 id（=ownerId），pending 首次保留、成功后删', async () => {
      const phone = '13800009003';
      configCache.signupGrant.mockReturnValue(100);
      currency.agentBind
        .mockResolvedValueOnce({ status: 'bound' })
        .mockResolvedValueOnce({ status: 'already_bound' });
      currency.apply.mockResolvedValue(APPLY_DATA as any);
      repo.create.mockRejectedValueOnce(new Error('db down'));

      await expect(
        service.register(baseDto(phone, 'ABCD2345') as any),
      ).rejects.toThrow('db down');
      const p1 = pendingOf(phone);
      expect(p1?.userId).toMatch(UUID_LIKE);
      expect(p1?.grant).toBe(100);
      expect(p1?.mainIsUuid).toBe(true);
      expect(p1?.sidecarRaw).toBe(encodePendingGrantSnapshot(p1!.userId, 100));

      const res = await service.register(baseDto(phone, 'ABCD2345') as any);
      expect(repo.create).toHaveBeenCalledTimes(2);
      expect(repo.create.mock.calls[0]![0].id).toBe(res.user.id);
      expect(repo.create.mock.calls[1]![0].id).toBe(res.user.id);
      expect(currency.agentBind.mock.calls[1]![0].ownerId).toBe(res.user.id);
      expect(redisMock.peek(registerPendingKey(phone))).toBeNull();
    });

    it('带码失败 → 无码重试（U8）：重试不调 agentBind、apply 同 actionId、create 同 id、不双发赠币', async () => {
      const phone = '13800009004';
      configCache.agentInviteEnabled.mockReturnValue(true);
      configCache.signupGrant.mockReturnValue(100);
      currency.agentBind.mockResolvedValueOnce({ status: 'bound' });
      currency.apply
        .mockResolvedValueOnce(APPLY_DATA as any)
        .mockResolvedValueOnce({ ...APPLY_DATA, replayed: true });
      repo.create.mockRejectedValueOnce(new Error('db down'));

      await expect(
        service.register(baseDto(phone, 'ABCD2345') as any),
      ).rejects.toThrow('db down');
      const owner = currency.agentBind.mock.calls[0]![0].ownerId;
      const p1 = pendingOf(phone);
      expect(p1?.userId).toBe(owner);
      expect(p1?.grant).toBe(100);
      expect(p1?.mainIsUuid).toBe(true);
      expect(p1?.sidecarRaw).toBe(encodePendingGrantSnapshot(p1!.userId, 100));

      const res = await service.register(baseDto(phone) as any);
      expect(currency.agentBind).toHaveBeenCalledTimes(1);
      expect(currency.apply).toHaveBeenCalledTimes(2);
      expect(currency.apply.mock.calls[0]![0].actionId).toBe(`signup:${owner}`);
      expect(currency.apply.mock.calls[1]![0].actionId).toBe(`signup:${owner}`);
      expect(repo.create).toHaveBeenCalledTimes(2);
      expect(repo.create.mock.calls[1]![0].id).toBe(owner);
      expect(res.user.id).toBe(owner);
      expect(redisMock.peek(registerPendingKey(phone))).toBeNull();
    });

    it('无码注册重试（U8）：grant 失败后重试复用同 userId/actionId，不调 agentBind', async () => {
      const phone = '13800009005';
      configCache.signupGrant.mockReturnValue(100);
      currency.apply
        .mockRejectedValueOnce(
          new CurrencyServiceError(ErrCode.UPSTREAM_UNAVAILABLE, TRANSPORT_FAILURE_MESSAGE),
        )
        .mockResolvedValueOnce({ ...APPLY_DATA, replayed: true });

      await expect(service.register(baseDto(phone) as any)).rejects.toMatchObject({
        code: ErrCode.UPSTREAM_UNAVAILABLE,
      });
      const p1 = pendingOf(phone);
      expect(p1?.userId).toMatch(UUID_LIKE);
      expect(p1?.grant).toBe(100);
      expect(p1?.mainIsUuid).toBe(true);
      expect(p1?.sidecarRaw).toBe(encodePendingGrantSnapshot(p1!.userId, 100));

      const res = await service.register(baseDto(phone) as any);
      expect(currency.agentBind).not.toHaveBeenCalled();
      expect(currency.apply).toHaveBeenCalledTimes(2);
      expect(currency.apply.mock.calls[0]![0].actionId).toBe(`signup:${res.user.id}`);
      expect(currency.apply.mock.calls[1]![0].actionId).toBe(`signup:${res.user.id}`);
      expect(repo.create.mock.calls[0]![0].id).toBe(res.user.id);
      expect(redisMock.peek(registerPendingKey(phone))).toBeNull();
    });

    it('grant 快照：首次 apply 前冻结 100；配置改 200 后重试仍同 delta=100/同 actionId 重放', async () => {
      const phone = '13800009021';
      configCache.signupGrant.mockReturnValue(100);
      currency.agentBind
        .mockResolvedValueOnce({ status: 'bound' })
        .mockResolvedValueOnce({ status: 'already_bound' });
      currency.apply
        .mockResolvedValueOnce(APPLY_DATA as any)
        .mockResolvedValueOnce({ ...APPLY_DATA, replayed: true });
      repo.create.mockRejectedValueOnce(new Error('db down'));

      await expect(
        service.register(baseDto(phone, 'ABCD2345') as any),
      ).rejects.toThrow('db down');
      expect(pendingOf(phone)?.grant).toBe(100);

      configCache.signupGrant.mockReturnValue(200);
      configCache.signupGrant.mockClear();
      const res = await service.register(baseDto(phone, 'ABCD2345') as any);
      expect(configCache.signupGrant).not.toHaveBeenCalled(); // 已冻结，不依赖当前配置
      expect(currency.apply).toHaveBeenCalledTimes(2);
      expect(currency.apply.mock.calls[1]![0]).toEqual({
        actionId: `signup:${res.user.id}`,
        source: 'signup_grant',
        entries: [{ ownerId: res.user.id, delta: 100 }],
        refId: res.user.id,
      });
      expect(redisMock.peek(registerPendingKey(phone))).toBeNull();
    });

    it('冷启/未 apply 不冻结：grant=0 或 bind 失败后重试可取当前配置（不固化 0）', async () => {
      // bind 失败 ⇒ grant 未冻结
      {
        const phone = '13800009022';
        configCache.signupGrant.mockReturnValue(100);
        currency.agentBind
          .mockRejectedValueOnce(
            new CurrencyServiceError(ErrCode.UPSTREAM_UNAVAILABLE, TRANSPORT_FAILURE_MESSAGE),
          )
          .mockResolvedValueOnce({ status: 'bound' });
        currency.apply.mockResolvedValueOnce(APPLY_DATA as any);
        await expect(
          service.register(baseDto(phone, 'ABCD2345') as any),
        ).rejects.toMatchObject({ code: ErrCode.UPSTREAM_UNAVAILABLE });
        const p1 = pendingOf(phone);
        expect(p1?.grant).toBeNull();
        expect(p1?.mainIsUuid).toBe(true);
      expect(p1?.raw).toBe(p1?.userId);
      expect(p1?.sidecarRaw).toBeNull();

        configCache.signupGrant.mockReturnValue(150);
        const res = await service.register(baseDto(phone, 'ABCD2345') as any);
        expect(currency.apply).toHaveBeenCalledTimes(1);
        expect(currency.apply.mock.calls[0]![0].entries).toEqual([
          { ownerId: res.user.id, delta: 150 },
        ]);
        expect(redisMock.peek(registerPendingKey(phone))).toBeNull();
      }
      // 冷启 grant=0（不调 apply）⇒ 不冻结；配置就绪 100 后重试发 100
      {
        const phone = '13800009023';
        configCache.signupGrant.mockReturnValue(0);
        repo.create.mockRejectedValueOnce(new Error('db down'));
        const applyBefore = currency.apply.mock.calls.length;
        await expect(service.register(baseDto(phone) as any)).rejects.toThrow('db down');
        const p1 = pendingOf(phone);
        expect(currency.apply.mock.calls.length).toBe(applyBefore);
        expect(p1?.grant).toBeNull();
        expect(p1?.mainIsUuid).toBe(true);
      expect(p1?.raw).toBe(p1?.userId);
      expect(p1?.sidecarRaw).toBeNull();

        configCache.signupGrant.mockReturnValue(100);
        currency.apply.mockResolvedValueOnce(APPLY_DATA as any);
        const res = await service.register(baseDto(phone) as any);
        expect(currency.apply.mock.calls.length).toBe(applyBefore + 1);
        expect(currency.apply.mock.calls[applyBefore]![0].entries).toEqual([
          { ownerId: res.user.id, delta: 100 },
        ]);
        expect(redisMock.peek(registerPendingKey(phone))).toBeNull();
      }
    });

    it('freeze eval 首败再成（第十五批有限重试）：第 2 次冻结成功写侧车，重试复用同 grant/UUID，成功后清两键', async () => {
      const phone = '13800009031';
      configCache.signupGrant.mockReturnValue(100);
      repo.create.mockRejectedValueOnce(new Error('db down'));
      let freezeCalls = 0;
      await withFakeEval(
        async (orig, script, n, ...rest) => {
          if (script === FREEZE_PENDING_GRANT_LUA) {
            freezeCalls += 1;
            if (freezeCalls === 1) throw new Error('freeze transient');
          }
          return orig(script, n, ...rest);
        },
        async () => {
          await expect(service.register(baseDto(phone) as any)).rejects.toThrow('db down');
        },
      );
      expect(freezeCalls).toBe(2);
      const p1 = pendingOf(phone);
      expect(p1?.userId).toMatch(UUID_LIKE);
      expect(p1?.grant).toBe(100);
      expect(p1?.sidecarRaw).toBe(encodePendingGrantSnapshot(p1!.userId, 100));
      expect(currency.apply).toHaveBeenCalledTimes(1);
      expect(currency.apply.mock.calls[0]![0].entries).toEqual([
        { ownerId: p1!.userId, delta: 100 },
      ]);

      configCache.signupGrant.mockReturnValue(200);
      const res = await service.register(baseDto(phone) as any);
      expect(res.user.id).toBe(p1?.userId);
      expect(currency.apply).toHaveBeenCalledTimes(2);
      expect(currency.apply.mock.calls[1]![0].entries).toEqual([
        { ownerId: p1!.userId, delta: 100 },
      ]);
      expect(redisMock.peek(registerPendingKey(phone))).toBeNull();
      expect(redisMock.peek(registerPendingGrantKey(phone))).toBeNull();
    });

    it('freeze 返回 0 ⇒ 仍按当前 grant apply + skip warn + 成功后清理', async () => {
      const phone = '13800009024';
      configCache.signupGrant.mockReturnValue(100);
      currency.apply.mockResolvedValueOnce(APPLY_DATA as any);
      const { sink, records } = createCapturingSink();
      Logger.overrideLogger(createRedactingLogger(sink, { service: 'user-service' }));
      try {
        await withFakeEval(
          async (orig, script, n, ...rest) => {
            if (script === FREEZE_PENDING_GRANT_LUA) return 0;
            return orig(script, n, ...rest);
          },
          async () => {
            const res = await service.register(baseDto(phone) as any);
            expect(res.accessToken).toBeTruthy();
          },
        );
        expect(currency.apply).toHaveBeenCalledTimes(1);
        expect(currency.apply.mock.calls[0]![0].entries[0].delta).toBe(100);
        expect(redisMock.peek(registerPendingKey(phone))).toBeNull();
        expect(
          records.some((r) => r.msg.includes('registration pending grant freeze skipped')),
        ).toBe(true);
      } finally {
        Logger.overrideLogger(new Logger());
      }
    });

    it('freeze 已生效但响应丢失 ⇒ 仍按当前 grant apply + failed warn；主键值未变，clear 仍命中删除主键+侧车', async () => {
      const phone = '13800009025';
      configCache.signupGrant.mockReturnValue(100);
      currency.apply.mockResolvedValueOnce(APPLY_DATA as any);
      const { sink, records } = createCapturingSink();
      Logger.overrideLogger(createRedactingLogger(sink, { service: 'user-service' }));
      try {
        await withFakeEval(
          async (orig, script, n, ...rest) => {
            if (script === FREEZE_PENDING_GRANT_LUA) {
              await orig(script, n, ...rest);
              throw new Error('freeze response lost');
            }
            return orig(script, n, ...rest);
          },
          async () => {
            const res = await service.register(baseDto(phone) as any);
            expect(res.accessToken).toBeTruthy();
          },
        );
        expect(currency.apply).toHaveBeenCalledTimes(1);
        expect(redisMock.peek(registerPendingKey(phone))).toBeNull();
        expect(redisMock.peek(registerPendingGrantKey(phone))).toBeNull();
        expect(
          redisMock.eval.mock.calls.filter((c: unknown[]) => c[0] === FREEZE_PENDING_GRANT_LUA),
        ).toHaveLength(3);
        expect(records.some((r) => r.msg.includes('registration pending grant freeze failed'))).toBe(
          true,
        );
      } finally {
        Logger.overrideLogger(new Logger());
      }
    });

    it('freeze 抛错且未生效 ⇒ 仍 apply + failed warn；clear 旧值命中删除', async () => {
      const phone = '13800009026';
      configCache.signupGrant.mockReturnValue(100);
      currency.apply.mockResolvedValueOnce(APPLY_DATA as any);
      const { sink, records } = createCapturingSink();
      Logger.overrideLogger(createRedactingLogger(sink, { service: 'user-service' }));
      try {
        await withFakeEval(
          async (orig, script, n, ...rest) => {
            if (script === FREEZE_PENDING_GRANT_LUA) throw new Error('freeze eval down');
            return orig(script, n, ...rest);
          },
          async () => {
            const res = await service.register(baseDto(phone) as any);
            expect(res.accessToken).toBeTruthy();
          },
        );
        expect(currency.apply).toHaveBeenCalledTimes(1);
        expect(redisMock.peek(registerPendingKey(phone))).toBeNull();
        expect(
          redisMock.eval.mock.calls.filter((c: unknown[]) => c[0] === FREEZE_PENDING_GRANT_LUA),
        ).toHaveLength(3);
        expect(records.some((r) => r.msg.includes('registration pending grant freeze failed'))).toBe(
          true,
        );
      } finally {
        Logger.overrideLogger(new Logger());
      }
    });

    it('legacy 纯 UUID 待完成键兼容：复用 id；2-key 冻结写侧车（expected=UUID 主键），clear 2-key 删除主键+侧车', async () => {
      const phone = '13800009027';
      const fixed = '11111111-2222-4333-8444-555555555555';
      configCache.signupGrant.mockReturnValue(100);
      currency.apply.mockResolvedValueOnce(APPLY_DATA as any);
      await redisMock.set(registerPendingKey(phone), fixed, 'PX', REGISTER_PENDING_TTL_MS);
      redisMock.eval.mockClear();

      const res = await service.register(baseDto(phone) as any);
      expect(res.user.id).toBe(fixed);
      expect(currency.apply.mock.calls[0]![0].actionId).toBe(`signup:${fixed}`);
      const freezeCall = redisMock.eval.mock.calls.find(
        (c: unknown[]) => c[0] === FREEZE_PENDING_GRANT_LUA,
      );
      expect(freezeCall).toEqual([
        FREEZE_PENDING_GRANT_LUA,
        2,
        registerPendingKey(phone),
        registerPendingGrantKey(phone),
        fixed,
        encodePendingGrantSnapshot(fixed, 100),
      ]);
      const clearCall = redisMock.eval.mock.calls.find(
        (c: unknown[]) => c[0] === CLEAR_PENDING_REGISTRATION_LUA,
      );
      expect(clearCall).toEqual([
        CLEAR_PENDING_REGISTRATION_LUA,
        2,
        registerPendingKey(phone),
        registerPendingGrantKey(phone),
        fixed,
      ]);
      expect(redisMock.peek(registerPendingKey(phone))).toBeNull();
      expect(redisMock.peek(registerPendingGrantKey(phone))).toBeNull();
    });

    it('legacy JSON 主键含 grant（batch13 遗留）⇒ 归一化为 UUID（不改 grant，不重冻结）；clear 期望新 UUID 并删两键', async () => {
      const phone = '13800009035';
      const fixed = '11111111-2222-4333-8444-555555555555';
      const legacy = encodePendingValue(fixed, 100);
      configCache.signupGrant.mockReturnValue(200);
      await redisMock.set(registerPendingKey(phone), legacy, 'PX', REGISTER_PENDING_TTL_MS);
      redisMock.eval.mockClear();
      currency.apply.mockResolvedValueOnce(APPLY_DATA as any);

      const res = await service.register(baseDto(phone) as any);
      expect(res.user.id).toBe(fixed);
      expect(currency.apply).toHaveBeenCalledTimes(1);
      expect(currency.apply.mock.calls[0]![0].entries).toEqual([{ ownerId: fixed, delta: 100 }]);
      const normalizeCall = redisMock.eval.mock.calls.find(
        (c: unknown[]) => c[0] === NORMALIZE_LEGACY_PENDING_LUA,
      );
      expect(normalizeCall).toEqual([
        NORMALIZE_LEGACY_PENDING_LUA,
        2,
        registerPendingKey(phone),
        registerPendingGrantKey(phone),
        legacy,
        fixed,
        encodePendingGrantSnapshot(fixed, 100),
      ]);
      expect(
        redisMock.eval.mock.calls.some((c: unknown[]) => c[0] === FREEZE_PENDING_GRANT_LUA),
      ).toBe(false);
      const clearCall = redisMock.eval.mock.calls.find(
        (c: unknown[]) => c[0] === CLEAR_PENDING_REGISTRATION_LUA,
      );
      expect(clearCall).toEqual([
        CLEAR_PENDING_REGISTRATION_LUA,
        2,
        registerPendingKey(phone),
        registerPendingGrantKey(phone),
        fixed,
      ]);
      expect(redisMock.peek(registerPendingKey(phone))).toBeNull();
      expect(redisMock.peek(registerPendingGrantKey(phone))).toBeNull();
    });

    it('legacy JSON 主键 grant:null ⇒ 归一化 UUID（先写主键），首次 apply 前 freeze 2-key 写侧车（expected=新 UUID），clear 期望新 UUID', async () => {
      const phone = '13800009036';
      const fixed = '11111111-2222-4333-8444-555555555555';
      const legacy = encodePendingValue(fixed, null);
      configCache.signupGrant.mockReturnValue(100);
      await redisMock.set(registerPendingKey(phone), legacy, 'PX', REGISTER_PENDING_TTL_MS);
      redisMock.eval.mockClear();
      currency.apply.mockResolvedValueOnce(APPLY_DATA as any);
      repo.create.mockRejectedValueOnce(new Error('db down'));

      await expect(service.register(baseDto(phone) as any)).rejects.toThrow('db down');
      const p1 = pendingOf(phone);
      expect(p1?.userId).toBe(fixed);
      expect(p1?.mainIsUuid).toBe(true);
      expect(p1?.raw).toBe(fixed);
      expect(p1?.grant).toBe(100);
      expect(p1?.sidecarRaw).toBe(encodePendingGrantSnapshot(fixed, 100));
      const normalizeCall = redisMock.eval.mock.calls.find(
        (c: unknown[]) => c[0] === NORMALIZE_LEGACY_PENDING_LUA,
      );
      expect(normalizeCall).toEqual([
        NORMALIZE_LEGACY_PENDING_LUA,
        2,
        registerPendingKey(phone),
        registerPendingGrantKey(phone),
        legacy,
        fixed,
        '',
      ]);
      const freezeCall = redisMock.eval.mock.calls.find(
        (c: unknown[]) => c[0] === FREEZE_PENDING_GRANT_LUA,
      );
      expect(freezeCall).toEqual([
        FREEZE_PENDING_GRANT_LUA,
        2,
        registerPendingKey(phone),
        registerPendingGrantKey(phone),
        fixed,
        encodePendingGrantSnapshot(fixed, 100),
      ]);

      configCache.signupGrant.mockReturnValue(200);
      currency.apply.mockResolvedValueOnce({ ...APPLY_DATA, replayed: true });
      const res = await service.register(baseDto(phone) as any);
      expect(res.user.id).toBe(fixed);
      expect(currency.apply).toHaveBeenCalledTimes(2);
      expect(currency.apply.mock.calls[1]![0].actionId).toBe(`signup:${fixed}`);
      expect(currency.apply.mock.calls[1]![0].entries).toEqual([{ ownerId: fixed, delta: 100 }]);
      const clearCalls = redisMock.eval.mock.calls.filter(
        (c: unknown[]) => c[0] === CLEAR_PENDING_REGISTRATION_LUA,
      );
      expect(clearCalls[clearCalls.length - 1]).toEqual([
        CLEAR_PENDING_REGISTRATION_LUA,
        2,
        registerPendingKey(phone),
        registerPendingGrantKey(phone),
        fixed,
      ]);
      expect(redisMock.peek(registerPendingKey(phone))).toBeNull();
      expect(redisMock.peek(registerPendingGrantKey(phone))).toBeNull();
    });

    it('legacy JSON grant:null + 既有匹配侧车 100 ⇒ 归一化保留侧车 grant（不得覆盖/按当前配置重冻结）', async () => {
      const phone = '13800009037';
      const fixed = '11111111-2222-4333-8444-555555555555';
      const legacy = encodePendingValue(fixed, null);
      configCache.signupGrant.mockReturnValue(200);
      await redisMock.set(registerPendingKey(phone), legacy, 'PX', REGISTER_PENDING_TTL_MS);
      await redisMock.set(
        registerPendingGrantKey(phone),
        encodePendingGrantSnapshot(fixed, 100),
        'PX',
        REGISTER_PENDING_TTL_MS,
      );
      redisMock.eval.mockClear();
      currency.apply.mockResolvedValueOnce(APPLY_DATA as any);

      const res = await service.register(baseDto(phone) as any);
      expect(res.user.id).toBe(fixed);
      expect(currency.apply).toHaveBeenCalledTimes(1);
      expect(currency.apply.mock.calls[0]![0].entries).toEqual([{ ownerId: fixed, delta: 100 }]);
      const normalizeCall = redisMock.eval.mock.calls.find(
        (c: unknown[]) => c[0] === NORMALIZE_LEGACY_PENDING_LUA,
      );
      expect(normalizeCall).toEqual([
        NORMALIZE_LEGACY_PENDING_LUA,
        2,
        registerPendingKey(phone),
        registerPendingGrantKey(phone),
        legacy,
        fixed,
        '',
      ]);
      expect(
        redisMock.eval.mock.calls.some((c: unknown[]) => c[0] === FREEZE_PENDING_GRANT_LUA),
      ).toBe(false);
      const clearCall = redisMock.eval.mock.calls.find(
        (c: unknown[]) => c[0] === CLEAR_PENDING_REGISTRATION_LUA,
      );
      expect(clearCall).toEqual([
        CLEAR_PENDING_REGISTRATION_LUA,
        2,
        registerPendingKey(phone),
        registerPendingGrantKey(phone),
        fixed,
      ]);
      expect(redisMock.peek(registerPendingKey(phone))).toBeNull();
      expect(redisMock.peek(registerPendingGrantKey(phone))).toBeNull();
    });

    it('主键纯 UUID + 侧车 GET 抛错 ⇒ 复用同 userId、grant 按当前配置（不 set 主键/不更换 id）', async () => {
      const phone = '13800009033';
      const fixed = '11111111-2222-4333-8444-555555555555';
      configCache.signupGrant.mockReturnValue(200);
      await redisMock.set(registerPendingKey(phone), fixed, 'PX', REGISTER_PENDING_TTL_MS);
      await redisMock.set(
        registerPendingGrantKey(phone),
        encodePendingGrantSnapshot(fixed, 100),
        'PX',
        REGISTER_PENDING_TTL_MS,
      );
      repo.create.mockRejectedValueOnce(new Error('db down'));
      const origGet = redisMock.get.getMockImplementation()!;
      redisMock.get.mockImplementation(async (k: string) => {
        if (k === registerPendingGrantKey(phone)) throw new Error('sidecar down');
        return origGet(k);
      });
      redisMock.set.mockClear();
      try {
        await expect(service.register(baseDto(phone) as any)).rejects.toThrow('db down');
      } finally {
        redisMock.get.mockImplementation(origGet);
      }
      expect(currency.agentBind).not.toHaveBeenCalled();
      expect(currency.apply).toHaveBeenCalledTimes(1);
      expect(currency.apply.mock.calls[0]![0].actionId).toBe(`signup:${fixed}`);
      expect(currency.apply.mock.calls[0]![0].entries).toEqual([{ ownerId: fixed, delta: 200 }]);
      // 不因侧车失败而重写主键/重置 TTL
      expect(redisMock.peek(registerPendingKey(phone))?.value).toBe(fixed);
      expect(redisMock.set.mock.calls.some((c: unknown[]) => String(c[0]) === registerPendingKey(phone))).toBe(false);
    });

    it('旧 pod 只删主键残留侧车（userId mismatch）⇒ 新列表新 UUID 忽略旧侧车，成功清两键', async () => {
      const phone = '13800009034';
      const fixed = '11111111-2222-4333-8444-555555555555';
      configCache.signupGrant.mockReturnValue(200);
      // 模拟旧 pod 成功注册后只删了主键；侧车残留（旧 userId + grant 100）
      await redisMock.set(
        registerPendingGrantKey(phone),
        encodePendingGrantSnapshot(fixed, 100),
        'PX',
        REGISTER_PENDING_TTL_MS,
      );
      currency.apply.mockResolvedValueOnce(APPLY_DATA as any);
      const res = await service.register(baseDto(phone) as any);
      expect(res.user.id).not.toBe(fixed);
      expect(currency.apply.mock.calls[0]![0].entries).toEqual([
        { ownerId: res.user.id, delta: 200 },
      ]);
      expect(redisMock.peek(registerPendingKey(phone))).toBeNull();
      expect(redisMock.peek(registerPendingGrantKey(phone))).toBeNull();
    });

    it('首次预置 legacy pending userId ⇒ 复用该 id；成功后键删', async () => {
      const phone = '13800009006';
      const fixed = '11111111-2222-4333-8444-555555555555';
      await redisMock.set(registerPendingKey(phone), fixed, 'PX', REGISTER_PENDING_TTL_MS);
      const res = await service.register(baseDto(phone, 'ABCD2345') as any);
      expect(currency.agentBind.mock.calls[0]![0].ownerId).toBe(fixed);
      expect(res.user.id).toBe(fixed);
      expect(redisMock.peek(registerPendingKey(phone))).toBeNull();
    });

    it('键形状/TTL/无明文：PX 600000 NX、值为 JSON grant:null、sha256(phone.trim())、与手机锁键不同', async () => {
      const phone = ' 13800009007 ';
      const normalizedPhone = '13800009007';
      await service.register(baseDto(normalizedPhone) as any);
      const pendingSet = pendingMainCalls(redisMock.set, normalizedPhone).find(
        (c: unknown[]) => c[2] === 'PX' && c[4] === 'NX',
      );
      expect(pendingSet).toBeDefined();
      expect(pendingSet![0]).toBe(registerPendingKey(normalizedPhone));
      expect(String(pendingSet![0])).toBe(
        `register:pending:${createHash('sha256').update(normalizedPhone).digest('hex')}`,
      );
      expect(String(pendingSet![0])).not.toContain(normalizedPhone);
      const mainValue = String(pendingSet![1]);
      expect(mainValue).toMatch(UUID_LIKE);
      expect(mainValue).toBe(pendingSet![1]);
      expect(pendingSet![3]).toBe(REGISTER_PENDING_TTL_MS);
      expect(REGISTER_PENDING_TTL_MS).toBe(600_000);
      expect(registerPendingKey(normalizedPhone)).not.toBe(
        `register:phone:${createHash('sha256').update(normalizedPhone).digest('hex')}`,
      );
      expect(registerPendingKey(phone)).toBe(registerPendingKey(normalizedPhone));
    });

    it('冻结后 TTL 自首次写入起算：到期后新 ownerId/新键（不续期），成功后删除', async () => {
      const phone = '13800009008';
      configCache.agentInviteEnabled.mockReturnValue(true);
      configCache.signupGrant.mockReturnValue(100);
      currency.agentBind.mockResolvedValue({ status: 'bound' });
      currency.apply.mockResolvedValue(APPLY_DATA as any);
      repo.create.mockRejectedValueOnce(new Error('db down'));
      const firstNow = redisMock.now();

      // 首次 bind+apply 成功、create 失败 ⇒ grant 已冻结（JSON grant:100），pending 保留
      await expect(
        service.register(baseDto(phone, 'ABCD2345') as any),
      ).rejects.toThrow('db down');
      const p1 = pendingOf(phone);
      expect(p1?.grant).toBe(100);
      expect(p1?.mainIsUuid).toBe(true);
      expect(p1?.sidecarRaw).toBe(encodePendingGrantSnapshot(p1!.userId, 100));
      expect((redisMock.peek(registerPendingKey(phone)) as any)?.expiresAt).toBe(
        firstNow + REGISTER_PENDING_TTL_MS,
      );
      expect((redisMock.peek(registerPendingGrantKey(phone)) as any)?.expiresAt).toBe(
        firstNow + REGISTER_PENDING_TTL_MS,
      );
      const owner1 = currency.agentBind.mock.calls[0]![0].ownerId;

      redisMock.advance(REGISTER_PENDING_TTL_MS + 1);
      const res = await service.register(baseDto(phone, 'ABCD2345') as any);
      const owner2 = currency.agentBind.mock.calls[1]![0].ownerId;
      expect(owner2).not.toBe(owner1);
      expect(res.user.id).toBe(owner2);
      expect(redisMock.peek(registerPendingKey(phone))).toBeNull();
    });

    it('TTL 自首次写入起算：冻结后重复失败不重置 TTL（expiresAt 保持首写）', async () => {
      const phone = '13800009028';
      configCache.signupGrant.mockReturnValue(100);
      currency.apply.mockResolvedValue(APPLY_DATA as any);
      repo.create.mockRejectedValue(new Error('db down'));
      const first = redisMock.now();
      await expect(service.register(baseDto(phone) as any)).rejects.toThrow('db down');
      const exp1 = (redisMock.peek(registerPendingKey(phone)) as any)?.expiresAt as number;
      expect(exp1).toBe(first + REGISTER_PENDING_TTL_MS);
      redisMock.advance(10_000);
      await expect(service.register(baseDto(phone) as any)).rejects.toThrow('db down');
      const exp2 = (redisMock.peek(registerPendingKey(phone)) as any)?.expiresAt as number;
      expect(exp2).toBe(exp1);
    });

    it('脏值自愈（非 UUID/空串/坏 JSON/坏 grant）⇒ 无 NX 覆盖新 JSON 并使用之', async () => {
      for (const [phone, dirty] of [
        ['13800009009', 'not-a-uuid'],
        ['13800009010', ''],
        ['13800009029', '{bad-json'],
        ['13800009030', JSON.stringify({ userId: '11111111-2222-4333-8444-555555555555', grant: -1 })],
      ] as const) {
        await redisMock.set(registerPendingKey(phone), dirty, 'PX', REGISTER_PENDING_TTL_MS);
        redisMock.set.mockClear();
        const res = await service.register(baseDto(phone) as any);
        const pendingSet = redisMock.set.mock.calls.find((c: unknown[]) => c[0] === registerPendingKey(phone));
        expect(pendingSet).toBeDefined();
        expect(pendingSet![2]).toBe('PX');
        expect(pendingSet![3]).toBe(REGISTER_PENDING_TTL_MS);
        expect(pendingSet!.length).toBe(4); // 无 NX
        const mainValue = String(pendingSet![1]);
        expect(mainValue).toMatch(UUID_LIKE);
        expect(mainValue).not.toBe(dirty);
        expect(res.user.id).toBe(mainValue);
        expect(redisMock.peek(registerPendingKey(phone))).toBeNull();
        expect(redisMock.peek(registerPendingGrantKey(phone))).toBeNull();
      }
    });

    it('Redis pending 异常 fail-open：注册成功且 warn 留痕（不阻断）', async () => {
      const phone = '13800009011';
      redisMock.get.mockRejectedValueOnce(new Error('redis down'));
      const { sink, records } = createCapturingSink();
      Logger.overrideLogger(createRedactingLogger(sink, { service: 'user-service' }));
      try {
        const res = await service.register(baseDto(phone, 'ABCD2345') as any);
        expect(res.accessToken).toBeTruthy();
        expect(res.user.id).toMatch(UUID_LIKE);
        expect(currency.agentBind.mock.calls[0]![0].ownerId).toBe(res.user.id);
        expect(records.some((r) => r.msg.includes('registration pending userId unavailable'))).toBe(true);
      } finally {
        Logger.overrideLogger(new Logger());
      }
    });

    it('必填空码先于 pending：11006 请填写邀请码，零 pending 读写', async () => {
      const phone = '13800009012';
      configCache.agentInviteEnabled.mockReturnValue(true);
      configCache.agentInviteRequired.mockReturnValue(true);
      await expect(service.register(baseDto(phone) as any)).rejects.toMatchObject({
        code: ErrCode.AGENT_INVITE_INVALID,
        message: '请填写邀请码',
      });
      expect(pendingCalls(redisMock.get)).toHaveLength(0);
      expect(pendingCalls(redisMock.set)).toHaveLength(0);
      expect(pendingCalls(redisMock.eval, 2)).toHaveLength(0);
    });

    it('ignored（settings_disabled/config_unavailable）与 already_bound 均注册成功且清理 pending', async () => {
      for (const [phone, bindRes] of [
        ['13800009013', { status: 'ignored', reason: 'settings_disabled' }],
        ['13800009014', { status: 'ignored', reason: 'config_unavailable' }],
        ['13800009015', { status: 'already_bound' }],
      ] as const) {
        currency.agentBind.mockResolvedValueOnce(bindRes as any);
        const res = await service.register(baseDto(phone, 'ABCD2345') as any);
        expect(res.accessToken).toBeTruthy();
        expect(redisMock.peek(registerPendingKey(phone))).toBeNull();
      }
    });

    it('不同手机号不共享 pending（A 失败留键 → B 注册新 ownerId → A 重试仍用 A 原 ownerId）', async () => {
      const phoneA = '13800009016';
      const phoneB = '13800009017';
      configCache.agentInviteEnabled.mockReturnValue(true);
      currency.agentBind
        .mockRejectedValueOnce(
          new CurrencyServiceError(ErrCode.UPSTREAM_UNAVAILABLE, TRANSPORT_FAILURE_MESSAGE),
        )
        .mockResolvedValueOnce({ status: 'bound' })
        .mockResolvedValueOnce({ status: 'already_bound' });

      await expect(
        service.register(baseDto(phoneA, 'ABCD2345') as any),
      ).rejects.toMatchObject({ code: ErrCode.UPSTREAM_UNAVAILABLE });
      const ownerA = currency.agentBind.mock.calls[0]![0].ownerId;

      const resB = await service.register(baseDto(phoneB, 'ABCD2345') as any);
      const ownerB = currency.agentBind.mock.calls[1]![0].ownerId;
      expect(ownerB).not.toBe(ownerA);
      expect(resB.user.id).toBe(ownerB);

      const resA = await service.register(baseDto(phoneA, 'ABCD2345') as any);
      expect(currency.agentBind.mock.calls[2]![0].ownerId).toBe(ownerA);
      expect(resA.user.id).toBe(ownerA);
      expect(redisMock.peek(registerPendingKey(phoneA))).toBeNull();
    });

    it('clear 失败只 warn：注册成功、pending 键残留（TTL 兜底）、日志留痕', async () => {
      const phone = '13800009018';
      redisMock.eval.mockRejectedValueOnce(new Error('clear down'));
      const { sink, records } = createCapturingSink();
      Logger.overrideLogger(createRedactingLogger(sink, { service: 'user-service' }));
      try {
        const res = await service.register(baseDto(phone) as any);
        expect(res.accessToken).toBeTruthy();
        expect(pendingOf(phone)?.userId).toBe(res.user.id);
        expect(records.some((r) => r.msg.includes('registration pending userId clear failed'))).toBe(
          true,
        );
      } finally {
        Logger.overrideLogger(new Logger());
      }
    });

    it('create 成功后设备闸抛 11005 仍清理 pending（clear 在设备闸之前）', async () => {
      const phone = '13800009020';
      configCache.deviceBindingEnabled.mockReturnValue(true);
      deviceBindings.checkOrBind.mockRejectedValueOnce(
        new DomainError(ErrCode.DEVICE_MISMATCH, '账号已绑定其他设备'),
      );
      await expect(
        service.register({ ...baseDto(phone), deviceId: 'dev-device-1234' } as any),
      ).rejects.toMatchObject({ code: ErrCode.DEVICE_MISMATCH });
      expect(repo.create).toHaveBeenCalledTimes(1);
      expect(redisMock.peek(registerPendingKey(phone))).toBeNull();
    });

    it('手机号锁命中不触碰 pending：429/10006 且零 register:pending: 操作', async () => {
      const phone = '13800009019';
      redisMock.set.mockResolvedValueOnce(null);
      await expect(service.register(baseDto(phone) as any)).rejects.toMatchObject({
        code: ErrCode.RATE_LIMITED,
      });
      expect(pendingCalls(redisMock.get)).toHaveLength(0);
      expect(pendingCalls(redisMock.set)).toHaveLength(0);
      expect(pendingCalls(redisMock.eval, 2)).toHaveLength(0);
    });

    it('手机号预检先于 pending/signupGrant：已注册 ⇒ 11001 且零 pending 操作/零 signupGrant', async () => {
      const phone = '13800009031';
      repo.findByPhone.mockResolvedValueOnce({ id: 'u1', phone, passwordHash: 'x', status: 'active' });
      await expect(service.register(baseDto(phone) as any)).rejects.toMatchObject({
        code: ErrCode.PHONE_TAKEN,
      });
      expect(pendingCalls(redisMock.get)).toHaveLength(0);
      expect(pendingCalls(redisMock.set)).toHaveLength(0);
      expect(configCache.signupGrant).not.toHaveBeenCalled();
      expect(currency.apply).not.toHaveBeenCalled();
    });

    it('grant 配置变更（100→200）且未落账前重试：冻结后同 delta replay 不再 14002', async () => {
      const phone = '13800009032';
      configCache.signupGrant.mockReturnValue(100);
      currency.agentBind
        .mockResolvedValueOnce({ status: 'bound' })
        .mockResolvedValueOnce({ status: 'already_bound' });
      // 首次 apply 实际已落账但响应模拟失败（如超时）
      currency.apply.mockRejectedValueOnce(
        new CurrencyServiceError(ErrCode.UPSTREAM_UNAVAILABLE, TRANSPORT_FAILURE_MESSAGE),
      );
      await expect(
        service.register(baseDto(phone, 'ABCD2345') as any),
      ).rejects.toMatchObject({ code: ErrCode.UPSTREAM_UNAVAILABLE });
      expect(pendingOf(phone)?.grant).toBe(100);

      configCache.signupGrant.mockReturnValue(200);
      currency.apply.mockResolvedValueOnce({ ...APPLY_DATA, replayed: true });
      const res = await service.register(baseDto(phone, 'ABCD2345') as any);
      expect(res.accessToken).toBeTruthy();
      expect(currency.apply).toHaveBeenCalledTimes(2);
      expect(currency.apply.mock.calls[0]![0].actionId).toBe(currency.apply.mock.calls[1]![0].actionId);
      expect(currency.apply.mock.calls[0]![0].entries).toEqual(currency.apply.mock.calls[1]![0].entries);
      expect(currency.apply.mock.calls[1]![0].entries[0].delta).toBe(100);
    });
  });

  describe('玩家头像（2026-12-29）', () => {
    it('注册带合法 avatar：落库并随 user 返回；缺省落 null', async () => {
      const res = await service.register({
        phone: '13800000041', password: 'passw0rd', nickname: '阿豆', avatar: 'preset_02',
      } as any);
      expect(repo.create.mock.calls[0][0].avatar).toBe('preset_02');
      expect(res.user.avatar).toBe('preset_02');

      const res2 = await service.register({
        phone: '13800000042', password: 'passw0rd', nickname: '小北',
      } as any);
      expect(repo.create.mock.calls[1][0].avatar).toBeNull();
      expect(res2.user.avatar).toBeNull();
    });

    it('注册非法 avatar（任意串/null/空串/数字）⇒ 10001 且在任何副作用之前拒绝', async () => {
      for (const avatar of ['http://x', null, '', 7]) {
        await expect(
          service.register({
            phone: '13800000043', password: 'passw0rd', nickname: '阿豆', avatar,
          } as any),
        ).rejects.toMatchObject({ code: ErrCode.BAD_PARAM, message: '头像无效' });
      }
      expect(repo.create).not.toHaveBeenCalled();
      expect(redisMock.set).not.toHaveBeenCalled();
      expect(currency.apply).not.toHaveBeenCalled();
      expect(currency.agentBind).not.toHaveBeenCalled();
    });

    it('登录/issue 与 getMe 输出归一：合法原样、存量脏值 → null', async () => {
      const hash = await bcrypt.hash('passw0rd', 4);
      repo.findByPhone.mockResolvedValueOnce({
        id: 'u1', phone: '13800000001', passwordHash: hash, status: 'active', nickname: '阿豆', avatar: 'preset_04',
      });
      const ok = await service.login({ phone: '13800000001', password: 'passw0rd' } as any);
      expect(ok.user.avatar).toBe('preset_04');

      repo.findByPhone.mockResolvedValueOnce({
        id: 'u2', phone: '13800000002', passwordHash: hash, status: 'active', nickname: '小北', avatar: 'http://img',
      });
      const dirty = await service.login({ phone: '13800000002', password: 'passw0rd' } as any);
      expect(dirty.user.avatar).toBeNull();

      repo.findById.mockResolvedValueOnce({
        id: 'u1', phone: '13800000001', passwordHash: hash, status: 'active', nickname: '阿豆', avatar: 'preset_04',
      });
      expect((await service.getMe('u1'))?.avatar).toBe('preset_04');

      repo.findById.mockResolvedValueOnce({
        id: 'u2', phone: '13800000002', passwordHash: hash, status: 'active', nickname: '小北', avatar: 'http://img',
      });
      expect((await service.getMe('u2'))?.avatar).toBeNull();
    });
  });
});

