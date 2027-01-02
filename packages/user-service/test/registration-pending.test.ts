import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  CLEAR_PENDING_REGISTRATION_LUA,
  COMPARE_AND_DELETE_LUA,
  FREEZE_PENDING_GRANT_LUA,
  REGISTER_PENDING_GRANT_KEY_PREFIX,
  REGISTER_PENDING_KEY_PREFIX,
  REGISTER_PENDING_TTL_MS,
  acquirePendingRegistration,
  clearPendingUserId,
  encodePendingGrantSnapshot,
  encodePendingUserId,
  encodePendingValue,
  freezePendingGrant,
  parsePendingGrantSnapshot,
  parsePendingValue,
  registerPendingGrantKey,
  registerPendingKey,
} from '../src/auth/registration-pending';

const UUID_LIKE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FIXED_UUID = '11111111-2222-4333-8444-555555555555';
const OTHER_UUID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

function makeLogger() {
  return { warn: vi.fn() } as any;
}

describe('registration-pending（第十四批：主键纯 UUID + grant 侧车键）', () => {
  it('常量与键形状：前缀/TTL/三条 Lua 逐字；sha256(phone.trim()) 侧车键不重叠于主键精确值', () => {
    expect(REGISTER_PENDING_KEY_PREFIX).toBe('register:pending:');
    expect(REGISTER_PENDING_GRANT_KEY_PREFIX).toBe('register:pending:grant:');
    expect(REGISTER_PENDING_TTL_MS).toBe(600_000);
    expect(COMPARE_AND_DELETE_LUA).toBe(
      "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
    );
    expect(FREEZE_PENDING_GRANT_LUA).toBe(
      "local cur = redis.call('get', KEYS[1]); if cur ~= ARGV[1] then return 0 end; local ttl = redis.call('pttl', KEYS[1]); if ttl <= 0 then return 0 end; redis.call('set', KEYS[2], ARGV[2], 'PX', ttl); return 1",
    );
    expect(CLEAR_PENDING_REGISTRATION_LUA).toBe(
      "if redis.call('get', KEYS[1]) == ARGV[1] then redis.call('del', KEYS[1]); redis.call('del', KEYS[2]); return 1 else return 0 end",
    );
    const phone = ' 13800000001 ';
    const hash = createHash('sha256').update('13800000001').digest('hex');
    expect(registerPendingKey(phone)).toBe(`register:pending:${hash}`);
    expect(registerPendingKey(phone)).toBe(registerPendingKey('13800000001'));
    expect(registerPendingGrantKey(phone)).toBe(`register:pending:grant:${hash}`);
    expect(registerPendingKey(phone)).not.toContain('13800000001');
    expect(registerPendingGrantKey(phone)).not.toBe(registerPendingKey(phone));
    expect(registerPendingKey(phone)).not.toBe(`register:phone:${hash}`);
  });

  it('编码/解析：主键纯 UUID、legacy JSON、侧车快照校验（userId 必须匹配）', () => {
    expect(encodePendingUserId(FIXED_UUID)).toBe(FIXED_UUID);
    expect(encodePendingGrantSnapshot(FIXED_UUID, 100)).toBe(
      `{"userId":"${FIXED_UUID}","grant":100}`,
    );
    expect(encodePendingValue(FIXED_UUID, null)).toBe(
      `{"userId":"${FIXED_UUID}","grant":null}`,
    );
    expect(parsePendingValue(FIXED_UUID)).toEqual({ userId: FIXED_UUID, grant: null });
    expect(parsePendingValue(encodePendingValue(FIXED_UUID, null))).toEqual({
      userId: FIXED_UUID,
      grant: null,
    });
    expect(parsePendingValue(encodePendingValue(FIXED_UUID, 100))).toEqual({
      userId: FIXED_UUID,
      grant: 100,
    });
    expect(parsePendingValue(JSON.stringify({ userId: FIXED_UUID }))).toEqual({
      userId: FIXED_UUID,
      grant: null,
    });
    for (const bad of [
      '',
      'not-a-uuid',
      '[]',
      'null',
      '{"userId":"not-uuid","grant":1}',
      JSON.stringify({ userId: FIXED_UUID, grant: -1 }),
      JSON.stringify({ userId: FIXED_UUID, grant: 1_000_001 }),
      JSON.stringify({ userId: FIXED_UUID, grant: 1.5 }),
      JSON.stringify({ userId: FIXED_UUID, grant: '100' }),
      '{bad-json',
    ]) {
      expect(parsePendingValue(bad), bad).toBeNull();
    }

    expect(parsePendingGrantSnapshot(encodePendingGrantSnapshot(FIXED_UUID, 100), FIXED_UUID)).toEqual({
      userId: FIXED_UUID,
      grant: 100,
    });
    for (const bad of [
      '',
      'not-json',
      '[]',
      'null',
      encodePendingGrantSnapshot(OTHER_UUID, 100), // userId mismatch
      JSON.stringify({ userId: FIXED_UUID, grant: null }),
      JSON.stringify({ userId: FIXED_UUID, grant: -1 }),
      JSON.stringify({ userId: FIXED_UUID, grant: 1_000_001 }),
      JSON.stringify({ userId: FIXED_UUID, grant: 1.5 }),
      JSON.stringify({ userId: 'bad', grant: 1 }),
    ]) {
      expect(parsePendingGrantSnapshot(bad, FIXED_UUID), bad).toBeNull();
    }
  });

  it('acquirePendingRegistration：纯 UUID + 侧车 grant / legacy JSON / 脏值覆盖写纯 UUID / 竞败 / fail-open / 侧车失败不改 userId', async () => {
    const logger = makeLogger();
    const phone = '13800000001';
    const mainKey = registerPendingKey(phone);
    const grantKey = registerPendingGrantKey(phone);

    // ① 主键纯 UUID + 侧车合法 grant ⇒ 复用，不写不续期
    {
      const get = vi.fn(async (k: string) =>
        k === mainKey ? FIXED_UUID : k === grantKey ? encodePendingGrantSnapshot(FIXED_UUID, 100) : null,
      );
      const set = vi.fn(async () => 'OK');
      await expect(acquirePendingRegistration({ get, set } as any, phone, logger)).resolves.toEqual({
        userId: FIXED_UUID,
        grant: 100,
        storedValue: FIXED_UUID,
      });
      expect(get).toHaveBeenCalledWith(mainKey);
      expect(get).toHaveBeenCalledWith(grantKey);
      expect(set).not.toHaveBeenCalled();
      expect(logger.warn).not.toHaveBeenCalled();
    }

    // ② 主键纯 UUID + 无侧车 ⇒ grant null
    {
      const get = vi.fn(async (k: string) => (k === mainKey ? FIXED_UUID : null));
      const set = vi.fn(async () => 'OK');
      await expect(acquirePendingRegistration({ get, set } as any, phone, logger)).resolves.toEqual({
        userId: FIXED_UUID,
        grant: null,
        storedValue: FIXED_UUID,
      });
    }

    // ③ 主键纯 UUID + 侧车 userId mismatch/非法 ⇒ grant null（不覆盖主键）
    for (const badGrant of [
      encodePendingGrantSnapshot(OTHER_UUID, 100),
      'not-json',
      JSON.stringify({ userId: FIXED_UUID, grant: 1.5 }),
    ]) {
      const get = vi.fn(async (k: string) => (k === mainKey ? FIXED_UUID : badGrant));
      const set = vi.fn(async () => 'OK');
      await expect(acquirePendingRegistration({ get, set } as any, phone, logger)).resolves.toEqual({
        userId: FIXED_UUID,
        grant: null,
        storedValue: FIXED_UUID,
      });
      expect(set).not.toHaveBeenCalled();
    }

    // ④ 主键纯 UUID + 侧车 GET 抛错 ⇒ 同 userId/grant null/不 set（绝不 fresh UUID）
    {
      logger.warn.mockClear();
      const get = vi.fn(async (k: string) => {
        if (k === mainKey) return FIXED_UUID;
        throw new Error('sidecar down');
      });
      const set = vi.fn(async () => 'OK');
      await expect(acquirePendingRegistration({ get, set } as any, phone, logger)).resolves.toEqual({
        userId: FIXED_UUID,
        grant: null,
        storedValue: FIXED_UUID,
      });
      expect(set).not.toHaveBeenCalled();
      expect(logger.warn.mock.calls.map((c: unknown[]) => String(c[0])).join('\n')).toContain(
        'registration pending grant snapshot read failed',
      );
    }

    // ⑤ legacy JSON 主键（batch13）：含 grant 直接复用（不读侧车）；grant null 时读侧车
    {
      const raw = encodePendingValue(FIXED_UUID, 50);
      const get = vi.fn(async (k: string) => (k === mainKey ? raw : null));
      const set = vi.fn(async () => 'OK');
      await expect(acquirePendingRegistration({ get, set } as any, phone, logger)).resolves.toEqual({
        userId: FIXED_UUID,
        grant: 50,
        storedValue: raw,
      });
      expect(get).not.toHaveBeenCalledWith(grantKey);
    }
    {
      const raw = encodePendingValue(FIXED_UUID, null);
      const get = vi.fn(async (k: string) =>
        k === mainKey ? raw : k === grantKey ? encodePendingGrantSnapshot(FIXED_UUID, 80) : null,
      );
      const set = vi.fn(async () => 'OK');
      await expect(acquirePendingRegistration({ get, set } as any, phone, logger)).resolves.toEqual({
        userId: FIXED_UUID,
        grant: 80,
        storedValue: raw,
      });
    }

    // ⑥ GET null + SET NX 'OK' ⇒ 返回 fresh、参数逐字（纯 UUID，不是 JSON）
    {
      const get = vi.fn(async () => null);
      const set = vi.fn(async () => 'OK');
      const got = await acquirePendingRegistration({ get, set } as any, phone, logger);
      expect(got.userId).toMatch(UUID_LIKE);
      expect(got.grant).toBeNull();
      expect(got.storedValue).toBe(got.userId);
      expect(UUID_LIKE.test(got.storedValue)).toBe(true);
      expect(set).toHaveBeenCalledWith(mainKey, got.userId, 'PX', REGISTER_PENDING_TTL_MS, 'NX');
      expect(set).toHaveBeenCalledTimes(1);
    }

    // ⑦ GET null + SET NX null + 再次 GET 合法纯 UUID + 侧车 ⇒ 返回后者
    {
      const get = vi
        .fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(OTHER_UUID)
        .mockResolvedValueOnce(encodePendingGrantSnapshot(OTHER_UUID, 50));
      const set = vi.fn(async () => null);
      await expect(acquirePendingRegistration({ get, set } as any, phone, logger)).resolves.toEqual({
        userId: OTHER_UUID,
        grant: 50,
        storedValue: OTHER_UUID,
      });
      expect(set).toHaveBeenCalledTimes(1);
    }

    // ⑧ GET null + SET NX null + 再次 GET null ⇒ fresh 不写回
    {
      const get = vi.fn(async () => null);
      const set = vi.fn(async () => null);
      const got = await acquirePendingRegistration({ get, set } as any, phone, logger);
      expect(got.userId).toMatch(UUID_LIKE);
      expect(got.storedValue).toBe(got.userId);
      expect(set).toHaveBeenCalledTimes(1);
    }

    // ⑨ 脏值（非 UUID 字符串/坏 JSON/非法字段/空串）⇒ 无 NX 覆盖写纯 UUID + warn
    for (const dirty of [
      'not-a-uuid',
      '',
      '{bad-json',
      JSON.stringify({ userId: FIXED_UUID, grant: -1 }),
      JSON.stringify({ userId: 'bad', grant: 1 }),
    ]) {
      const get = vi.fn(async (k: string) => (k === mainKey ? dirty : null));
      const set = vi.fn(async () => 'OK');
      logger.warn.mockClear();
      const got = await acquirePendingRegistration({ get, set } as any, phone, logger);
      expect(got.userId).toMatch(UUID_LIKE);
      expect(got.grant).toBeNull();
      expect(got.storedValue).toBe(got.userId);
      expect(set).toHaveBeenCalledWith(mainKey, got.userId, 'PX', REGISTER_PENDING_TTL_MS);
      expect(logger.warn.mock.calls.map((c: unknown[]) => String(c[0])).join('\n')).toContain(
        'registration pending userId invalid',
      );
    }

    // ⑩ 主键 GET 抛错 ⇒ fail-open fresh UUID（storedValue UUID）/不 set
    {
      logger.warn.mockClear();
      const get = vi.fn(async () => {
        throw new Error('redis down');
      });
      const set = vi.fn(async () => 'OK');
      const got = await acquirePendingRegistration({ get, set } as any, phone, logger);
      expect(got.userId).toMatch(UUID_LIKE);
      expect(got.grant).toBeNull();
      expect(got.storedValue).toBe(got.userId);
      expect(set).not.toHaveBeenCalled();
      expect(logger.warn.mock.calls.map((c: unknown[]) => String(c[0])).join('\n')).toContain(
        'registration pending userId unavailable',
      );
    }

    // ⑪ SET NX 抛错 ⇒ warn + fresh
    {
      const get = vi.fn(async () => null);
      const set = vi.fn(async () => {
        throw new Error('set down');
      });
      logger.warn.mockClear();
      const got = await acquirePendingRegistration({ get, set } as any, phone, logger);
      expect(got.userId).toMatch(UUID_LIKE);
      expect(got.storedValue).toBe(got.userId);
      expect(logger.warn.mock.calls.map((c: unknown[]) => String(c[0])).join('\n')).toContain(
        'registration pending userId unavailable',
      );
    }
  });

  it('freezePendingGrant：2-key Lua 参数逐字；返回 1 冻结（storedValue 仍主键值）；0 skip / 异常 failed', async () => {
    const logger = makeLogger();
    const phone = '13800000001';
    const mainKey = registerPendingKey(phone);
    const grantKey = registerPendingGrantKey(phone);
    const expected = FIXED_UUID;
    const frozen = encodePendingGrantSnapshot(FIXED_UUID, 100);

    const evalMock = vi.fn(async () => 1);
    const redis = { eval: evalMock } as any;
    await expect(
      freezePendingGrant(redis, phone, FIXED_UUID, expected, 100, logger),
    ).resolves.toEqual({ frozen: true, storedValue: expected });
    expect(evalMock).toHaveBeenCalledWith(
      FREEZE_PENDING_GRANT_LUA,
      2,
      mainKey,
      grantKey,
      expected,
      frozen,
    );
    expect(logger.warn).not.toHaveBeenCalled();

    evalMock.mockResolvedValueOnce(0);
    await expect(
      freezePendingGrant(redis, phone, FIXED_UUID, expected, 100, logger),
    ).resolves.toEqual({ frozen: false, storedValue: expected });
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(String(logger.warn.mock.calls[0]![0])).toContain(
      'registration pending grant freeze skipped',
    );

    logger.warn.mockClear();
    evalMock.mockRejectedValueOnce(new Error('eval down'));
    await expect(
      freezePendingGrant(redis, phone, FIXED_UUID, expected, 100, logger),
    ).resolves.toEqual({ frozen: false, storedValue: expected });
    expect(String(logger.warn.mock.calls[0]![0])).toContain(
      'registration pending grant freeze failed',
    );
  });

  it('clearPendingUserId：2-key Lua 按主键原值比较同时删主键+侧车；异常只 warn 不抛', async () => {
    const logger = makeLogger();
    const phone = '13800000001';
    const mainKey = registerPendingKey(phone);
    const grantKey = registerPendingGrantKey(phone);
    const evalMock = vi.fn(async () => 1);
    const redis = { eval: evalMock } as any;

    await expect(clearPendingUserId(redis, phone, FIXED_UUID, logger)).resolves.toBeUndefined();
    expect(evalMock).toHaveBeenCalledWith(
      CLEAR_PENDING_REGISTRATION_LUA,
      2,
      mainKey,
      grantKey,
      FIXED_UUID,
    );
    const legacyJson = encodePendingValue(FIXED_UUID, 100);
    await expect(clearPendingUserId(redis, phone, legacyJson, logger)).resolves.toBeUndefined();
    expect(evalMock).toHaveBeenCalledWith(
      CLEAR_PENDING_REGISTRATION_LUA,
      2,
      mainKey,
      grantKey,
      legacyJson,
    );
    expect(logger.warn).not.toHaveBeenCalled();

    evalMock.mockRejectedValueOnce(new Error('eval down'));
    await expect(clearPendingUserId(redis, phone, FIXED_UUID, logger)).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(String(logger.warn.mock.calls[0]![0])).toContain(
      'registration pending userId clear failed',
    );
  });
});
