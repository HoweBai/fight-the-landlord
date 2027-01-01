import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  COMPARE_AND_DELETE_LUA,
  FREEZE_PENDING_GRANT_LUA,
  REGISTER_PENDING_KEY_PREFIX,
  REGISTER_PENDING_TTL_MS,
  acquirePendingRegistration,
  clearPendingUserId,
  encodePendingValue,
  freezePendingGrant,
  parsePendingValue,
  registerPendingKey,
} from '../src/auth/registration-pending';

const UUID_LIKE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FIXED_UUID = '11111111-2222-4333-8444-555555555555';
const OTHER_UUID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

function makeLogger() {
  return { warn: vi.fn() } as any;
}

function makeRedis(over: { get?: ReturnType<typeof vi.fn>; set?: ReturnType<typeof vi.fn> } = {}) {
  const get = over.get ?? vi.fn(async () => null);
  const set = over.set ?? vi.fn(async () => 'OK');
  return { redis: { get, set } as any, get, set };
}

describe('registration-pending（第十三批 pending JSON + grant 冻结）', () => {
  it('常量与键形状：前缀/TTL/两条 Lua 逐字；sha256(phone.trim()) 且不含明文、与手机锁键不同', () => {
    expect(REGISTER_PENDING_KEY_PREFIX).toBe('register:pending:');
    expect(REGISTER_PENDING_TTL_MS).toBe(600_000);
    expect(COMPARE_AND_DELETE_LUA).toBe(
      "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
    );
    expect(FREEZE_PENDING_GRANT_LUA).toBe(
      "local cur = redis.call('get', KEYS[1]); if cur ~= ARGV[1] then return 0 end; local ttl = redis.call('pttl', KEYS[1]); if ttl <= 0 then return 0 end; redis.call('set', KEYS[1], ARGV[2], 'PX', ttl); return 1",
    );
    const phone = ' 13800000001 ';
    const key = registerPendingKey(phone);
    const hash = createHash('sha256').update('13800000001').digest('hex');
    expect(key).toBe(`register:pending:${hash}`);
    expect(key).toBe(registerPendingKey('13800000001'));
    expect(key).not.toContain('13800000001');
    expect(key).not.toBe(`register:phone:${hash}`);
  });

  it('encodePendingValue / parsePendingValue：新 JSON 与 legacy UUID 兼容，非法输入拒绝', () => {
    expect(encodePendingValue(FIXED_UUID, null)).toBe(
      `{"userId":"${FIXED_UUID}","grant":null}`,
    );
    expect(encodePendingValue(FIXED_UUID, 100)).toBe(`{"userId":"${FIXED_UUID}","grant":100}`);
    expect(parsePendingValue(FIXED_UUID)).toEqual({ userId: FIXED_UUID, grant: null });
    expect(parsePendingValue(encodePendingValue(FIXED_UUID, null))).toEqual({
      userId: FIXED_UUID,
      grant: null,
    });
    expect(parsePendingValue(encodePendingValue(FIXED_UUID, 0))).toEqual({
      userId: FIXED_UUID,
      grant: 0,
    });
    expect(parsePendingValue(encodePendingValue(FIXED_UUID, 1_000_000))).toEqual({
      userId: FIXED_UUID,
      grant: 1_000_000,
    });
    // 缺 grant / grant undefined 容忍为 null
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
  });

  it('acquirePendingRegistration 分支（JS mocks）', async () => {
    const logger = makeLogger();
    const key = registerPendingKey('13800000001');

    // ① GET 命中 legacy UUID ⇒ 复用它、grant=null、不写、不续期
    {
      const { redis, get, set } = makeRedis({ get: vi.fn(async () => FIXED_UUID) });
      await expect(acquirePendingRegistration(redis, '13800000001', logger)).resolves.toEqual({
        userId: FIXED_UUID,
        grant: null,
        storedValue: FIXED_UUID,
      });
      expect(get).toHaveBeenCalledWith(key);
      expect(set).not.toHaveBeenCalled();
      expect(logger.warn).not.toHaveBeenCalled();
    }

    // ② GET 命中 JSON 快照 ⇒ 原样复用（含 grant 数字）
    {
      const raw = encodePendingValue(FIXED_UUID, 100);
      const { redis, set } = makeRedis({ get: vi.fn(async () => raw) });
      await expect(acquirePendingRegistration(redis, '13800000001', logger)).resolves.toEqual({
        userId: FIXED_UUID,
        grant: 100,
        storedValue: raw,
      });
      expect(set).not.toHaveBeenCalled();
    }

    // ③ GET null + SET NX 'OK' ⇒ 返回 fresh、参数逐字（JSON grant:null）
    {
      const { redis, get, set } = makeRedis();
      const got = await acquirePendingRegistration(redis, '13800000001', logger);
      expect(got.userId).toMatch(UUID_LIKE);
      expect(got.grant).toBeNull();
      expect(got.storedValue).toBe(encodePendingValue(got.userId, null));
      expect(get).toHaveBeenCalledTimes(1);
      expect(set).toHaveBeenCalledTimes(1);
      expect(set).toHaveBeenCalledWith(key, got.storedValue, 'PX', REGISTER_PENDING_TTL_MS, 'NX');
      expect(logger.warn).not.toHaveBeenCalled();
    }

    // ④ GET null + SET NX null + 再次 GET 合法 JSON ⇒ 返回后者（仅 1 次写）
    {
      const raw = encodePendingValue(OTHER_UUID, 50);
      const get = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(raw);
      const set = vi.fn(async () => null);
      const { redis } = makeRedis({ get, set });
      await expect(acquirePendingRegistration(redis, '13800000001', logger)).resolves.toEqual({
        userId: OTHER_UUID,
        grant: 50,
        storedValue: raw,
      });
      expect(get).toHaveBeenCalledTimes(2);
      expect(set).toHaveBeenCalledTimes(1);
    }

    // ⑤ GET null + SET NX null + 再次 GET null ⇒ 返回 fresh（不写回）
    {
      const get = vi.fn(async () => null);
      const set = vi.fn(async () => null);
      const { redis } = makeRedis({ get, set });
      const got = await acquirePendingRegistration(redis, '13800000001', logger);
      expect(got.userId).toMatch(UUID_LIKE);
      expect(got.grant).toBeNull();
      expect(got.storedValue).toBe(encodePendingValue(got.userId, null));
      expect(get).toHaveBeenCalledTimes(2);
      expect(set).toHaveBeenCalledTimes(1);
    }

    // ⑥ 脏值（非 UUID 字符串 / 坏 JSON / 非法字段 / 空串）⇒ 无 NX 覆盖新 JSON + warn
    for (const dirty of [
      'not-a-uuid',
      '',
      '{bad-json',
      JSON.stringify({ userId: FIXED_UUID, grant: -1 }),
      JSON.stringify({ userId: 'bad', grant: 1 }),
    ]) {
      const get = vi.fn(async () => dirty);
      const set = vi.fn(async () => 'OK');
      const { redis } = makeRedis({ get, set });
      logger.warn.mockClear();
      const got = await acquirePendingRegistration(redis, '13800000001', logger);
      expect(got.userId).toMatch(UUID_LIKE);
      expect(got.userId).not.toBe(dirty);
      expect(got.grant).toBeNull();
      expect(got.storedValue).toBe(encodePendingValue(got.userId, null));
      expect(get).toHaveBeenCalledTimes(1);
      expect(set).toHaveBeenCalledTimes(1);
      expect(set).toHaveBeenCalledWith(key, got.storedValue, 'PX', REGISTER_PENDING_TTL_MS);
      expect(logger.warn).toHaveBeenCalledTimes(1);
      expect(String(logger.warn.mock.calls[0]![0])).toContain('registration pending userId invalid');
    }

    // ⑦ GET 抛错 ⇒ warn + 返回合法 UUID 与同 uuid 的 JSON storedValue、不 set
    {
      const get = vi.fn(async () => {
        throw new Error('redis down');
      });
      const set = vi.fn(async () => 'OK');
      const { redis } = makeRedis({ get, set });
      logger.warn.mockClear();
      const got = await acquirePendingRegistration(redis, '13800000001', logger);
      expect(got.userId).toMatch(UUID_LIKE);
      expect(got.grant).toBeNull();
      expect(got.storedValue).toBe(encodePendingValue(got.userId, null));
      expect(set).not.toHaveBeenCalled();
      expect(logger.warn).toHaveBeenCalledTimes(1);
      expect(String(logger.warn.mock.calls[0]![0])).toContain(
        'registration pending userId unavailable',
      );
    }

    // ⑧ SET NX 抛错 ⇒ warn + 返回合法 UUID
    {
      const get = vi.fn(async () => null);
      const set = vi.fn(async () => {
        throw new Error('set down');
      });
      const { redis } = makeRedis({ get, set });
      logger.warn.mockClear();
      const got = await acquirePendingRegistration(redis, '13800000001', logger);
      expect(got.userId).toMatch(UUID_LIKE);
      expect(got.storedValue).toBe(encodePendingValue(got.userId, null));
      expect(logger.warn).toHaveBeenCalledTimes(1);
      expect(String(logger.warn.mock.calls[0]![0])).toContain(
        'registration pending userId unavailable',
      );
    }
  });

  it('freezePendingGrant：Lua 参数逐字；返回 1 冻结；返回 0 skip warn；抛错 failed warn', async () => {
    const logger = makeLogger();
    const key = registerPendingKey('13800000001');
    const expected = encodePendingValue(FIXED_UUID, null);
    const frozen = encodePendingValue(FIXED_UUID, 100);

    const evalMock = vi.fn(async () => 1);
    const redis = { eval: evalMock } as any;
    await expect(
      freezePendingGrant(redis, '13800000001', FIXED_UUID, expected, 100, logger),
    ).resolves.toEqual({ frozen: true, storedValue: frozen });
    expect(evalMock).toHaveBeenCalledWith(FREEZE_PENDING_GRANT_LUA, 1, key, expected, frozen);
    expect(logger.warn).not.toHaveBeenCalled();

    evalMock.mockResolvedValueOnce(0);
    await expect(
      freezePendingGrant(redis, '13800000001', FIXED_UUID, expected, 100, logger),
    ).resolves.toEqual({ frozen: false, storedValue: expected });
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(String(logger.warn.mock.calls[0]![0])).toContain(
      'registration pending grant freeze skipped',
    );

    logger.warn.mockClear();
    evalMock.mockRejectedValueOnce(new Error('eval down'));
    await expect(
      freezePendingGrant(redis, '13800000001', FIXED_UUID, expected, 100, logger),
    ).resolves.toEqual({ frozen: false, storedValue: expected });
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(String(logger.warn.mock.calls[0]![0])).toContain(
      'registration pending grant freeze failed',
    );
  });

  it('clearPendingUserId：按存储原值（JSON/legacy UUID）比较删除；异常只 warn 不抛', async () => {
    const logger = makeLogger();
    const key = registerPendingKey('13800000001');
    const evalMock = vi.fn(async () => 1);
    const redis = { eval: evalMock } as any;

    const jsonValue = encodePendingValue(FIXED_UUID, 100);
    await expect(
      clearPendingUserId(redis, '13800000001', jsonValue, logger),
    ).resolves.toBeUndefined();
    expect(evalMock).toHaveBeenCalledWith(COMPARE_AND_DELETE_LUA, 1, key, jsonValue);

    await expect(
      clearPendingUserId(redis, '13800000001', FIXED_UUID, logger),
    ).resolves.toBeUndefined();
    expect(evalMock).toHaveBeenCalledWith(COMPARE_AND_DELETE_LUA, 1, key, FIXED_UUID);
    expect(logger.warn).not.toHaveBeenCalled();

    evalMock.mockRejectedValueOnce(new Error('eval down'));
    await expect(
      clearPendingUserId(redis, '13800000001', jsonValue, logger),
    ).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(String(logger.warn.mock.calls[0]![0])).toContain(
      'registration pending userId clear failed',
    );
  });
});
