import { describe, it, expect, beforeEach, vi } from 'vitest';
import { JwtService } from '@nestjs/jwt';
import { Logger } from '@nestjs/common';
import { createCapturingSink, createRedactingLogger } from '@fight-the-landlord/shared';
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
import { TokenService } from '../src/auth/token.service';
import { REVOKE_ALL_SESSIONS_LUA, sessionIndexKey, sessionVersionKey } from '../src/auth/session-store';
import { ErrCode } from '@fight-the-landlord/protocol';
import * as bcrypt from 'bcrypt';
import { DomainError, toHttpException } from '../src/http/errors';
import type { ConfigCacheService } from '../src/config/config-cache.service';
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
      if (script !== RECORD_AUTH_FAILURE_LUA) {
        // 注册手机号短锁释放脚本：GET==token 才 DEL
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

  it('logout 删掉两个 jti', async () => {
    const res = await service.register({ phone: '13800000002', password: 'passw0rd', nickname: '阿豆' } as any);
    const access = tokens.verify(res.accessToken, 'access');
    const refresh = tokens.verify(res.refreshToken, 'refresh');
    await service.logout(access.jti, res.refreshToken);
    expect(await tokens.isActive(access.jti)).toBe(false);
    expect(await tokens.isActive(refresh.jti)).toBe(false);
  });

  it('logout 发布 logout 事件 {userId, reason:"logout", jti:accessJti}（无 version）', async () => {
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
    });
    expect('version' in JSON.parse(raw)).toBe(false);
  });

  it('logout 缺 userId ⇒ 用 refresh claims.sub 兜底发布；既无 userId 又无 refresh ⇒ 跳过发布且不抛', async () => {
    const res = await service.register({ phone: '13800000004', password: 'passw0rd', nickname: '阿豆' } as any);
    const access = tokens.verify(res.accessToken, 'access');
    redisMock.publish.mockClear();

    await service.logout(access.jti, res.refreshToken);
    expect(redisMock.publish).toHaveBeenCalledTimes(1);
    expect(JSON.parse(redisMock.publish.mock.calls[0]![1])).toEqual({
      userId: res.user.id,
      reason: 'logout',
      jti: access.jti,
    });

    redisMock.publish.mockClear();
    await expect(service.logout(access.jti)).resolves.toBeUndefined();
    expect(redisMock.publish).not.toHaveBeenCalled();
  });

  it('logout 发布失败只 warn 不阻断；access 吊销失败仍抛 503 且不发布', async () => {
    const res = await service.register({ phone: '13800000005', password: 'passw0rd', nickname: '阿豆' } as any);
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

      redisMock.publish.mockClear();
      redisMock.del.mockRejectedValueOnce(new Error('redis down'));
      await expect(service.logout(access.jti, res.refreshToken, res.user.id)).rejects.toMatchObject({
        code: ErrCode.UPSTREAM_UNAVAILABLE,
      });
      expect(redisMock.publish).not.toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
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

    it('同手机号锁：成功/失败都释放（Lua 条件删）', async () => {
      await service.register({ phone: '13800000081', password: 'passw0rd', nickname: '阿豆' } as any);
      expect(redisMock.eval).toHaveBeenCalledTimes(1);

      redisMock.eval.mockClear();
      configCache.agentInviteEnabled.mockReturnValue(true);
      configCache.agentInviteRequired.mockReturnValue(true);
      await expect(
        service.register({ phone: '13800000082', password: 'passw0rd', nickname: '阿豆' } as any),
      ).rejects.toMatchObject({ code: ErrCode.AGENT_INVITE_INVALID });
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

});
