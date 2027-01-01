import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  COMPARE_AND_DELETE_LUA,
  REGISTER_PENDING_KEY_PREFIX,
  REGISTER_PENDING_TTL_MS,
  acquirePendingUserId,
  clearPendingUserId,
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

describe('registration-pending（第十二批注册重试 pending userId）', () => {
  it('常量与键形状：前缀/TTL/对比删除脚本逐字；sha256(phone.trim()) 且不含明文、与手机锁键不同', () => {
    expect(REGISTER_PENDING_KEY_PREFIX).toBe('register:pending:');
    expect(REGISTER_PENDING_TTL_MS).toBe(600_000);
    expect(COMPARE_AND_DELETE_LUA).toBe(
      "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
    );
    const phone = ' 13800000001 ';
    const key = registerPendingKey(phone);
    const hash = createHash('sha256').update('13800000001').digest('hex');
    expect(key).toBe(`register:pending:${hash}`);
    expect(key).toBe(registerPendingKey('13800000001'));
    expect(key).not.toContain('13800000001');
    expect(key).not.toBe(`register:phone:${hash}`);
  });

  it('acquirePendingUserId 分支（scripted mock）', async () => {
    const logger = makeLogger();
    const key = registerPendingKey('13800000001');

    // ① GET 命中合法 UUID ⇒ 直接返回、不 set、不续期
    {
      const { redis, get, set } = makeRedis({ get: vi.fn(async () => FIXED_UUID) });
      await expect(acquirePendingUserId(redis, '13800000001', logger)).resolves.toBe(FIXED_UUID);
      expect(get).toHaveBeenCalledWith(key);
      expect(set).not.toHaveBeenCalled();
      expect(logger.warn).not.toHaveBeenCalled();
    }

    // ② GET null + SET NX 'OK' ⇒ 返回 fresh、参数逐字
    {
      const { redis, get, set } = makeRedis();
      const got = await acquirePendingUserId(redis, '13800000001', logger);
      expect(got).toMatch(UUID_LIKE);
      expect(get).toHaveBeenCalledTimes(1);
      expect(set).toHaveBeenCalledTimes(1);
      expect(set).toHaveBeenCalledWith(key, got, 'PX', REGISTER_PENDING_TTL_MS, 'NX');
      expect(logger.warn).not.toHaveBeenCalled();
    }

    // ③ GET null + SET NX null + 再次 GET 合法 UUID ⇒ 返回后者（仅 1 次写）
    {
      const get = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(OTHER_UUID);
      const set = vi.fn(async () => null);
      const { redis } = makeRedis({ get, set });
      await expect(acquirePendingUserId(redis, '13800000001', logger)).resolves.toBe(OTHER_UUID);
      expect(get).toHaveBeenCalledTimes(2);
      expect(set).toHaveBeenCalledTimes(1);
    }

    // ④ GET null + SET NX null + 再次 GET null ⇒ 返回 fresh（不写回）
    {
      const get = vi.fn(async () => null);
      const set = vi.fn(async () => null);
      const { redis } = makeRedis({ get, set });
      const got = await acquirePendingUserId(redis, '13800000001', logger);
      expect(got).toMatch(UUID_LIKE);
      expect(get).toHaveBeenCalledTimes(2);
      expect(set).toHaveBeenCalledTimes(1);
    }

    // ⑤ 脏值（非 UUID / 空串）⇒ 无 NX 覆盖新 UUID + warn
    for (const dirty of ['not-a-uuid', '']) {
      const get = vi.fn(async () => dirty);
      const set = vi.fn(async () => 'OK');
      const { redis } = makeRedis({ get, set });
      logger.warn.mockClear();
      const got = await acquirePendingUserId(redis, '13800000001', logger);
      expect(got).toMatch(UUID_LIKE);
      expect(got).not.toBe(dirty);
      expect(get).toHaveBeenCalledTimes(1);
      expect(set).toHaveBeenCalledTimes(1);
      expect(set).toHaveBeenCalledWith(key, got, 'PX', REGISTER_PENDING_TTL_MS);
      expect(logger.warn).toHaveBeenCalledTimes(1);
      expect(String(logger.warn.mock.calls[0]![0])).toContain('registration pending userId invalid');
    }

    // ⑥ GET 抛错 ⇒ warn + 返回合法 UUID、不 set
    {
      const get = vi.fn(async () => {
        throw new Error('redis down');
      });
      const set = vi.fn(async () => 'OK');
      const { redis } = makeRedis({ get, set });
      logger.warn.mockClear();
      const got = await acquirePendingUserId(redis, '13800000001', logger);
      expect(got).toMatch(UUID_LIKE);
      expect(set).not.toHaveBeenCalled();
      expect(logger.warn).toHaveBeenCalledTimes(1);
      expect(String(logger.warn.mock.calls[0]![0])).toContain(
        'registration pending userId unavailable',
      );
    }

    // ⑦ SET NX 抛错 ⇒ warn + 返回合法 UUID
    {
      const get = vi.fn(async () => null);
      const set = vi.fn(async () => {
        throw new Error('set down');
      });
      const { redis } = makeRedis({ get, set });
      logger.warn.mockClear();
      const got = await acquirePendingUserId(redis, '13800000001', logger);
      expect(got).toMatch(UUID_LIKE);
      expect(logger.warn).toHaveBeenCalledTimes(1);
      expect(String(logger.warn.mock.calls[0]![0])).toContain(
        'registration pending userId unavailable',
      );
    }
  });

  it('clearPendingUserId：按值删除脚本参数逐字；异常只 warn 不抛', async () => {
    const logger = makeLogger();
    const key = registerPendingKey('13800000001');
    const evalMock = vi.fn(async () => 1);
    const redis = { eval: evalMock } as any;
    await expect(clearPendingUserId(redis, '13800000001', FIXED_UUID, logger)).resolves.toBeUndefined();
    expect(evalMock).toHaveBeenCalledWith(COMPARE_AND_DELETE_LUA, 1, key, FIXED_UUID);
    expect(logger.warn).not.toHaveBeenCalled();

    evalMock.mockRejectedValueOnce(new Error('eval down'));
    await expect(clearPendingUserId(redis, '13800000001', FIXED_UUID, logger)).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(String(logger.warn.mock.calls[0]![0])).toContain('registration pending userId clear failed');
  });
});
