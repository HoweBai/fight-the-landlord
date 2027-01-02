/**
 * 设备绑定片：`DeviceBindingsService` 单元测试。
 *
 * 与 `risk-admin.test.ts` 的分工：那份在真 Nest HTTP 管线上覆盖解绑（事务/审计/DEL/404）；
 * 本文件只覆盖登录闸 `checkOrBind` 的五态（放行不绑 / 首绑 / 一致 / 不一致 / 并发首绑落败）
 * + Redis 写透故障 fail-open。假件只实现本服务实际碰到的查询面。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrCode } from '@fight-the-landlord/protocol';
import {
  DeviceBindingsService,
  DEVICE_BINDING_SELECT_SQL,
  DEVICE_BINDING_INSERT_IGNORE_SQL,
  DEVICE_BINDING_DELETE_SQL,
  DEVICE_BINDING_LOCK_SELECT_SQL,
  DEVICE_UNBIND_AUDIT_INSERT_SQL,
  DEVICE_UNBIND_MARKER_CLEAR_AUDIT_INSERT_SQL,
  DEVICE_UNBIND_MARKER_CLEAR_AUDIT_UPDATE_SQL,
  READ_UNBIND_MARKER_LUA,
  RISK_UNBIND_TTL_MS,
  riskBindingKey,
  riskUnbindKey,
} from '../src/risk/device-bindings.service';
import { DomainError } from '../src/http/errors';

const FIXED_AT = 1_700_000_000_000;
afterEach(() => {
  vi.restoreAllMocks();
});

function makeConfig(enabled = true) {
  return { deviceBindingEnabled: vi.fn(() => enabled) };
}

interface FakeBindingRow {
  device_id: string;
}

/** 最小 DataSource 假件：用一个函数解释全部 query；事务 = 直接跑回调（manager 同一解释器）。 */
function makeDataSource(script: {
  /** SELECT 的返回队列（按调用顺序消费；缺省 []）。 */
  selectResults?: Array<FakeBindingRow[] | FakeBindingRow[] | FakeBindingRow[]>;
  onInsert?: (userId: string, deviceId: string) => void;
  onDelete?: (userId: string) => void;
  failClearAudit?: Error | null;
  clearAuditInsertResult?: unknown;
  failClearAuditUpdate?: Error | null;
  clearAuditUpdateResult?: unknown;
}) {
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  let selectIndex = 0;
  const exec = async (sql: string, params: unknown[] = []) => {
    queries.push({ sql, params });
    if (sql === DEVICE_BINDING_SELECT_SQL || sql === DEVICE_BINDING_LOCK_SELECT_SQL) {
      const queue = script.selectResults ?? [];
      return queue[Math.min(selectIndex++, queue.length - 1)] ?? [];
    }
    if (sql === DEVICE_BINDING_INSERT_IGNORE_SQL) {
      const [userId, deviceId] = params as [string, string];
      script.onInsert?.(userId, deviceId);
      return { affectedRows: 1 };
    }
    if (sql === DEVICE_BINDING_DELETE_SQL) {
      script.onDelete?.(String(params[0]));
      return { affectedRows: 1 };
    }
    if (sql === DEVICE_UNBIND_AUDIT_INSERT_SQL) return { affectedRows: 1 };
    if (sql === DEVICE_UNBIND_MARKER_CLEAR_AUDIT_INSERT_SQL) {
      if (script.failClearAudit) throw script.failClearAudit;
      return script.clearAuditInsertResult ?? { affectedRows: 1, insertId: 101 };
    }
    if (sql === DEVICE_UNBIND_MARKER_CLEAR_AUDIT_UPDATE_SQL) {
      if (script.failClearAuditUpdate) throw script.failClearAuditUpdate;
      return script.clearAuditUpdateResult ?? { affectedRows: 1 };
    }
    throw new Error(`未预期的 SQL：${sql}`);
  };
  return {
    queries,
    dataSource: {
      query: exec,
      transaction: async <T,>(cb: (manager: { query: typeof exec }) => Promise<T>) => cb({ query: exec }),
    },
  };
}

function fakeRedis(
  overrides: {
    get?: ReturnType<typeof vi.fn>;
    set?: ReturnType<typeof vi.fn>;
    del?: ReturnType<typeof vi.fn>;
    publish?: ReturnType<typeof vi.fn>;
    pttl?: ReturnType<typeof vi.fn>;
    eval?: ReturnType<typeof vi.fn>;
  } = {},
) {
  return {
    get: overrides.get ?? vi.fn(async () => null),
    set: overrides.set ?? vi.fn(async () => 'OK'),
    del: overrides.del ?? vi.fn(async () => 1),
    publish: overrides.publish ?? vi.fn(async () => 1),
    pttl: overrides.pttl ?? vi.fn(async () => -2),
    eval: overrides.eval ?? vi.fn(async () => [0, '', -2, 1, '']),
  } as any;
}

describe('DeviceBindingsService.checkOrBind（登录/注册/refresh 设备闸）', () => {
  it('无 deviceId ⇒ 直接放行：零 SQL、零 Redis（旧端/隐私模式 fail-open 且不绑）', async () => {
    const ds = makeDataSource({});
    const redis = fakeRedis();
    const svc = new DeviceBindingsService(ds.dataSource as any, redis, makeConfig() as any);

    await expect(svc.checkOrBind('u1', undefined)).resolves.toBeUndefined();
    expect(ds.queries).toHaveLength(0);
    expect(redis.get).not.toHaveBeenCalled();
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('无绑定行 ⇒ 静默首绑：INSERT IGNORE + 重读确认 + 写透 risk:binding:{userId}（无 TTL）', async () => {
    const ds = makeDataSource({ selectResults: [[], [{ device_id: 'dev-device-1234' }]] });
    const redis = fakeRedis();
    const svc = new DeviceBindingsService(ds.dataSource as any, redis, makeConfig() as any);

    await svc.checkOrBind('u1', 'dev-device-1234');

    expect(ds.queries.map((q) => q.sql)).toEqual([
      DEVICE_BINDING_SELECT_SQL,
      DEVICE_BINDING_INSERT_IGNORE_SQL,
      DEVICE_BINDING_SELECT_SQL,
    ]);
    expect(ds.queries[1]!.params).toEqual(['u1', 'dev-device-1234']);
    expect(redis.get).toHaveBeenCalledWith(riskUnbindKey('u1'));
    expect(redis.set).toHaveBeenCalledTimes(1);
    expect(redis.set).toHaveBeenCalledWith(riskBindingKey('u1'), 'dev-device-1234');
    // 无 TTL：SET 只有两个参数（键、值）。
    expect(redis.set.mock.calls[0]!).toHaveLength(2);
    expect(redis.del).toHaveBeenCalledWith(riskUnbindKey('u1'));
  });

  it('已绑同一设备 ⇒ 放行热路径：一次点查，无 INSERT、无 Redis 访问', async () => {
    const ds = makeDataSource({ selectResults: [[{ device_id: 'dev-device-1234' }]] });
    const redis = fakeRedis();
    const svc = new DeviceBindingsService(ds.dataSource as any, redis, makeConfig() as any);

    await expect(svc.checkOrBind('u1', 'dev-device-1234')).resolves.toBeUndefined();
    expect(ds.queries.map((q) => q.sql)).toEqual([DEVICE_BINDING_SELECT_SQL]);
    expect(redis.get).not.toHaveBeenCalled();
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('已绑其他设备 ⇒ 抛 11005（DEVICE_MISMATCH）；无 INSERT、无 Redis 写', async () => {
    const ds = makeDataSource({ selectResults: [[{ device_id: 'dev-device-9999' }]] });
    const redis = fakeRedis();
    const svc = new DeviceBindingsService(ds.dataSource as any, redis, makeConfig() as any);

    await expect(svc.checkOrBind('u1', 'dev-device-1234')).rejects.toMatchObject({
      code: ErrCode.DEVICE_MISMATCH,
      message: '账号已绑定其他设备',
    });
    expect(ds.queries.map((q) => q.sql)).toEqual([DEVICE_BINDING_SELECT_SQL]);
    expect(redis.get).not.toHaveBeenCalled();
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('无行 + 解绑标记=本机（旧设备）⇒ 11005 拒绑（零 INSERT/写透/清标记）', async () => {
    const ds = makeDataSource({ selectResults: [[], [{ device_id: 'dev-device-1234' }]] });
    const redis = fakeRedis({ get: vi.fn(async () => 'dev-device-1234') });
    const svc = new DeviceBindingsService(ds.dataSource as any, redis, makeConfig() as any);

    await expect(svc.checkOrBind('u1', 'dev-device-1234')).rejects.toMatchObject({
      code: ErrCode.DEVICE_MISMATCH,
      message: '账号已绑定其他设备',
    });
    expect(ds.queries.map((q) => q.sql)).toEqual([DEVICE_BINDING_SELECT_SQL]);
    expect(redis.get).toHaveBeenCalledWith(riskUnbindKey('u1'));
    expect(redis.set).not.toHaveBeenCalled();
    expect(redis.del).not.toHaveBeenCalled();
  });

  it('无行 + 解绑标记=异设备（新设备）⇒ 允许首绑并清标记', async () => {
    const ds = makeDataSource({ selectResults: [[], [{ device_id: 'dev-device-1234' }]] });
    const redis = fakeRedis({ get: vi.fn(async () => 'dev-device-old-9999') });
    const svc = new DeviceBindingsService(ds.dataSource as any, redis, makeConfig() as any);

    await expect(svc.checkOrBind('u1', 'dev-device-1234')).resolves.toBeUndefined();
    expect(redis.get).toHaveBeenCalledWith(riskUnbindKey('u1'));
    expect(redis.set).toHaveBeenCalledWith(riskBindingKey('u1'), 'dev-device-1234');
    expect(redis.del).toHaveBeenCalledWith(riskUnbindKey('u1'));
  });

  it('解绑标记读异常 ⇒ fail-open 放行 + warn；清标记失败只 warn', async () => {
    const ds = makeDataSource({ selectResults: [[], [{ device_id: 'dev-device-1234' }]] });
    const redis = fakeRedis({
      get: vi.fn(async () => {
        throw new Error('redis down');
      }),
      del: vi.fn(async () => {
        throw new Error('del down');
      }),
    });
    const svc = new DeviceBindingsService(ds.dataSource as any, redis, makeConfig() as any);
    const warnSpy = vi
      .spyOn((svc as unknown as { logger: { warn: (...a: unknown[]) => void } }).logger, 'warn')
      .mockImplementation(() => undefined);
    try {
      await expect(svc.checkOrBind('u1', 'dev-device-1234')).resolves.toBeUndefined();
      expect(redis.set).toHaveBeenCalledWith(riskBindingKey('u1'), 'dev-device-1234');
      const warns = warnSpy.mock.calls.map((c) => String(c[0])).join('\n');
      expect(warns).toContain('unbind marker read failed');
      expect(warns).toContain('unbind marker clear failed');
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('并发首绑落败（INSERT 被 PK 忽略、重读是别人的设备）⇒ 11005，且不写透自己的设备', async () => {
    const ds = makeDataSource({ selectResults: [[], [{ device_id: 'dev-device-9999' }]] });
    const redis = fakeRedis();
    const svc = new DeviceBindingsService(ds.dataSource as any, redis, makeConfig() as any);

    await expect(svc.checkOrBind('u1', 'dev-device-1234')).rejects.toBeInstanceOf(DomainError);
    await expect(svc.checkOrBind('u1', 'dev-device-1234')).rejects.toMatchObject({
      code: ErrCode.DEVICE_MISMATCH,
    });
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('首绑写透 Redis 失败 ⇒ 不抛（MySQL 是真相；登录闸已成立，WS 缓存残余只 warn）', async () => {
    const ds = makeDataSource({ selectResults: [[], [{ device_id: 'dev-device-1234' }]] });
    const redis = fakeRedis({ set: vi.fn(async () => { throw new Error('redis down（仿真）'); }) });
    const svc = new DeviceBindingsService(ds.dataSource as any, redis, makeConfig() as any);

    await expect(svc.checkOrBind('u1', 'dev-device-1234')).resolves.toBeUndefined();
  });
});

describe('DeviceBindingsService.unbind（管理面人工解绑）', () => {
  it('有绑定 ⇒ 返旧设备；锁读→删行→审计在同一事务，COMMIT 后 DEL 缓存', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(FIXED_AT);
const ds = makeDataSource({ selectResults: [[{ device_id: 'dev-device-1234' }]] });
    const redis = fakeRedis();
    const svc = new DeviceBindingsService(ds.dataSource as any, redis, makeConfig() as any);

    const result = await svc.unbind('u1', 'admin-a');

    expect(result).toEqual({ previousDeviceId: 'dev-device-1234' });
    const sqls = ds.queries.map((q) => q.sql);
    expect(sqls).toEqual([
      DEVICE_BINDING_LOCK_SELECT_SQL,
      DEVICE_BINDING_DELETE_SQL,
      DEVICE_UNBIND_AUDIT_INSERT_SQL,
    ]);
    // 审计参数：action 是 SQL 内定值；detail 携带旧设备。
    const auditParams = ds.queries[2]!.params as unknown[];
    expect(auditParams[0]).toBe('u1');
    expect(auditParams[1]).toBe('admin-a');
    expect(JSON.parse(String(auditParams[2]))).toEqual({ previousDeviceId: 'dev-device-1234' });
    expect(RISK_UNBIND_TTL_MS).toBe(7 * 24 * 60 * 60 * 1000);
    expect(redis.set).toHaveBeenCalledWith(
      riskUnbindKey('u1'),
      'dev-device-1234',
      'PX',
      RISK_UNBIND_TTL_MS,
    );
    expect(redis.del).toHaveBeenCalledWith(riskBindingKey('u1'));
    expect(redis.publish).toHaveBeenCalledTimes(1);
    expect(redis.publish).toHaveBeenCalledWith(
      'session:revoked',
      JSON.stringify({ userId: 'u1', reason: 'device_unbind', at: FIXED_AT }),
    );
    expect(redis.set.mock.invocationCallOrder[0]!).toBeLessThan(
      redis.del.mock.invocationCallOrder[0]!,
    );
    expect(redis.del.mock.invocationCallOrder[0]!).toBeLessThan(
      redis.publish.mock.invocationCallOrder[0]!,
    );
  });

  it('设备绑定开关关 ⇒ 不写解绑标记，仍 DEL 缓存并发布踢线', async () => {
    const ds = makeDataSource({ selectResults: [[{ device_id: 'dev-device-1234' }]] });
    const redis = fakeRedis();
    const svc = new DeviceBindingsService(ds.dataSource as any, redis, makeConfig(false) as any);
    const result = await svc.unbind('u1', 'admin-a');
    expect(result).toEqual({ previousDeviceId: 'dev-device-1234' });
    expect(redis.set).not.toHaveBeenCalled();
    expect(redis.del).toHaveBeenCalledWith(riskBindingKey('u1'));
    expect(redis.publish).toHaveBeenCalledTimes(1);
  });

  it('解绑标记 SET 失败只 warn，仍 DEL 缓存并发布踢线', async () => {
    const ds = makeDataSource({ selectResults: [[{ device_id: 'dev-device-1234' }]] });
    const redis = fakeRedis({
      set: vi.fn(async () => {
        throw new Error('set down');
      }),
    });
    const svc = new DeviceBindingsService(ds.dataSource as any, redis, makeConfig() as any);
    const warnSpy = vi
      .spyOn((svc as unknown as { logger: { warn: (...a: unknown[]) => void } }).logger, 'warn')
      .mockImplementation(() => undefined);
    try {
      await expect(svc.unbind('u1', 'admin-a')).resolves.toEqual({
        previousDeviceId: 'dev-device-1234',
      });
      expect(redis.del).toHaveBeenCalledWith(riskBindingKey('u1'));
      expect(redis.publish).toHaveBeenCalledTimes(1);
      expect(warnSpy.mock.calls.map((c) => String(c[0])).join('\n')).toContain(
        'unbind marker SET failed',
      );
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('无绑定行 ⇒ 11004（USER_NOT_FOUND 借码）；不删、不审计、不 SET 标记、不 DEL、不 publish', async () => {
    const ds = makeDataSource({ selectResults: [[]] });
    const redis = fakeRedis();
    const svc = new DeviceBindingsService(ds.dataSource as any, redis, makeConfig() as any);

    await expect(svc.unbind('ghost', 'admin-a')).rejects.toMatchObject({
      code: ErrCode.USER_NOT_FOUND,
    });
    expect(ds.queries.map((q) => q.sql)).toEqual([DEVICE_BINDING_LOCK_SELECT_SQL]);
    expect(redis.set).not.toHaveBeenCalled();
    expect(redis.del).not.toHaveBeenCalled();
    expect(redis.publish).not.toHaveBeenCalled();
  });

  it('DEL 失败只 warn 但仍发布踢线；publish 失败只 warn 且仍 resolve', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(FIXED_AT);
const ds1 = makeDataSource({ selectResults: [[{ device_id: 'dev-device-1234' }]] });
    const redis1 = fakeRedis({ del: vi.fn(async () => { throw new Error('del down'); }) });
    const svc1 = new DeviceBindingsService(ds1.dataSource as any, redis1, makeConfig() as any);
    const warn1 = vi
      .spyOn((svc1 as unknown as { logger: { warn: (...a: unknown[]) => void } }).logger, 'warn')
      .mockImplementation(() => undefined);
    await expect(svc1.unbind('u1', 'admin-a')).resolves.toEqual({ previousDeviceId: 'dev-device-1234' });
    expect(redis1.set).toHaveBeenCalledWith(
      riskUnbindKey('u1'),
      'dev-device-1234',
      'PX',
      RISK_UNBIND_TTL_MS,
    );
    expect(redis1.publish).toHaveBeenCalledWith(
      'session:revoked',
      JSON.stringify({ userId: 'u1', reason: 'device_unbind', at: FIXED_AT }),
    );
    expect(warn1.mock.calls.map((c) => String(c[0])).join('\n')).toContain('binding cache DEL failed');
    warn1.mockRestore();

    const ds2 = makeDataSource({ selectResults: [[{ device_id: 'dev-device-1234' }]] });
    const redis2 = fakeRedis({ publish: vi.fn(async () => { throw new Error('publish down'); }) });
    const svc2 = new DeviceBindingsService(ds2.dataSource as any, redis2, makeConfig() as any);
    const warn2 = vi
      .spyOn((svc2 as unknown as { logger: { warn: (...a: unknown[]) => void } }).logger, 'warn')
      .mockImplementation(() => undefined);
    await expect(svc2.unbind('u1', 'admin-a')).resolves.toEqual({ previousDeviceId: 'dev-device-1234' });
    expect(redis2.del).toHaveBeenCalledWith(riskBindingKey('u1'));
    const warn2Text = warn2.mock.calls.map((c) => String(c[0])).join('\n');
    expect(warn2Text).toContain('session revocation publish failed');
    expect(warn2Text).toContain('device_unbind');
    warn2.mockRestore();
  });
});


describe('DeviceBindingsService 解绑标记读取与管理清除（第十四批）', () => {
  const info = (svc: DeviceBindingsService) =>
    (svc as unknown as { logger: { warn: (...a: unknown[]) => void } }).logger;

  it('SQL 常量全文钉：unbind_clear 审计 INSERT 与 outcome UPDATE（M6）', () => {
    expect(DEVICE_UNBIND_MARKER_CLEAR_AUDIT_INSERT_SQL).toBe(
      "INSERT INTO risk_actions (user_id, action, actor, reason, review_id, detail) VALUES (?, 'unbind_clear', ?, NULL, NULL, ?)",
    );
    expect(DEVICE_UNBIND_MARKER_CLEAR_AUDIT_UPDATE_SQL).toBe(
      "UPDATE risk_actions SET detail = ? WHERE id = ? AND user_id = ? AND action = 'unbind_clear'",
    );
  });

  it('getUnbindMarker：无键/有值与 TTL/pttl -1/0/-2/pttl 失败含原因/eval 抛错/空串/非字符串/畸形返回', async () => {
    const ds = makeDataSource({});
    {
      const svc = new DeviceBindingsService(ds.dataSource as any, fakeRedis(), makeConfig() as any);
      await expect(svc.getUnbindMarker('u1')).resolves.toBeNull();
    }
    {
      const redis = fakeRedis({ eval: vi.fn(async () => [1, 'dev-old-1234', 123456, 1, '']) });
      const svc = new DeviceBindingsService(ds.dataSource as any, redis, makeConfig() as any);
      await expect(svc.getUnbindMarker('u1')).resolves.toEqual({
        deviceId: 'dev-old-1234',
        remainingTtlMs: 123456,
      });
      expect(redis.eval).toHaveBeenCalledWith(READ_UNBIND_MARKER_LUA, 1, riskUnbindKey('u1'));
      expect(redis.pttl).not.toHaveBeenCalled();
    }
    for (const ttl of [-1, 0]) {
      const svc = new DeviceBindingsService(
        ds.dataSource as any,
        fakeRedis({ eval: vi.fn(async () => [1, 'dev-old-1234', ttl, 1, '']) }),
        makeConfig() as any,
      );
      await expect(svc.getUnbindMarker('u1')).resolves.toEqual({
        deviceId: 'dev-old-1234',
        remainingTtlMs: null,
      });
    }
    {
      const svc = new DeviceBindingsService(
        ds.dataSource as any,
        fakeRedis({ eval: vi.fn(async () => [1, 'dev-old-1234', -2, 1, '']) }),
        makeConfig() as any,
      );
      await expect(svc.getUnbindMarker('u1')).resolves.toBeNull();
    }
    {
      const svc = new DeviceBindingsService(
        ds.dataSource as any,
        fakeRedis({ eval: vi.fn(async () => [1, '', 5000, 1, '']) }),
        makeConfig() as any,
      );
      await expect(svc.getUnbindMarker('u1')).resolves.toEqual({
        deviceId: '',
        remainingTtlMs: 5000,
      });
    }
    {
      const svc = new DeviceBindingsService(
        ds.dataSource as any,
        fakeRedis({ eval: vi.fn(async () => [1, 'dev-old-1234', -1, 0, 'pttl boom']) }),
        makeConfig() as any,
      );
      const warn = vi.spyOn(info(svc), 'warn').mockImplementation(() => undefined);
      try {
        await expect(svc.getUnbindMarker('u1')).resolves.toEqual({
          deviceId: 'dev-old-1234',
          remainingTtlMs: null,
        });
        expect(warn.mock.calls.map((c) => String(c[0])).join('\n')).toContain('unbind marker pttl failed');
        expect(warn.mock.calls.map((c) => String(c[0])).join('\n')).toContain('pttl boom');
      } finally {
        warn.mockRestore();
      }
    }
    {
      const svc = new DeviceBindingsService(
        ds.dataSource as any,
        fakeRedis({
          eval: vi.fn(async () => {
            throw new Error('get down');
          }),
        }),
        makeConfig() as any,
      );
      const warn = vi.spyOn(info(svc), 'warn').mockImplementation(() => undefined);
      try {
        await expect(svc.getUnbindMarker('u1')).resolves.toBeNull();
        expect(warn.mock.calls.map((c) => String(c[0])).join('\n')).toContain('unbind marker read failed');
      } finally {
        warn.mockRestore();
      }
    }
    for (const bad of [
      null,
      [],
      [0, '', -2, 1],
      [null, '', -2, 1, ''],
      [true, '', -2, 1, ''],
      ['', '', -2, 1, ''],
      [2, '', -2, 1, ''],
      [1, 12345, 5000, 1, ''],
      [1, 'dev-old-1234', '1.5', 1, ''],
      [1, 'dev-old-1234', 'x', 1, ''],
      [1, 'dev-old-1234', 5000, 2, ''],
      [1, 'dev-old-1234', 5000, null, ''],
    ]) {
      const svc = new DeviceBindingsService(
        ds.dataSource as any,
        fakeRedis({ eval: vi.fn(async () => bad) }),
        makeConfig() as any,
      );
      const warn = vi.spyOn(info(svc), 'warn').mockImplementation(() => undefined);
      try {
        await expect(svc.getUnbindMarker('u1'), JSON.stringify(bad)).resolves.toBeNull();
        expect(warn.mock.calls.length, JSON.stringify(bad)).toBeGreaterThan(0);
      } finally {
        warn.mockRestore();
      }
    }
  });

  it('eval 返回非字符串 value ⇒ getUnbindMarker=null；clear 按 readFailed=true 审计并仍尝试 DEL', async () => {
    const ds = makeDataSource({});
    const redis = fakeRedis({ eval: vi.fn(async () => [1, 12345, 5000, 1, '']) });
    const svc = new DeviceBindingsService(ds.dataSource as any, redis, makeConfig() as any);
    const warn = vi.spyOn(info(svc), 'warn').mockImplementation(() => undefined);
    try {
      await expect(svc.getUnbindMarker('u1')).resolves.toBeNull();
      await svc.clearUnbindMarkerByAdmin('u1', 'admin-a');
      expect(JSON.parse(String(ds.queries[0]!.params[2]))).toEqual({
        previousDeviceId: null,
        readFailed: true,
        outcome: 'attempted',
      });
      expect(redis.del).toHaveBeenCalledWith(riskUnbindKey('u1'));
    } finally {
      warn.mockRestore();
    }
  });

  it('clearUnbindMarkerByAdmin：有标记先审计后 DEL，insertId 回填 outcome；无标记 no-op；readFailed/DEL 失败/审计失败/UPDATE 失败/warn', async () => {
    const logsOf = (spy: { mock: { calls: unknown[][] } }): string =>
      spy.mock.calls.map((c) => String(c[0])).join('\n');
    // 有标记：INSERT(attempted) → DEL → UPDATE(cleared)；只 DEL risk:unbind。
    {
      const ds = makeDataSource({});
      const redis = fakeRedis({
        eval: vi.fn(async () => [1, 'dev-old-1234', 5000, 1, '']),
      });
      const svc = new DeviceBindingsService(ds.dataSource as any, redis, makeConfig() as any);
      await svc.clearUnbindMarkerByAdmin('u1', 'admin-a');
      expect(ds.queries.map((q) => q.sql)).toEqual([
        DEVICE_UNBIND_MARKER_CLEAR_AUDIT_INSERT_SQL,
        DEVICE_UNBIND_MARKER_CLEAR_AUDIT_UPDATE_SQL,
      ]);
      const insertParams = ds.queries[0]!.params as unknown[];
      expect(insertParams[0]).toBe('u1');
      expect(insertParams[1]).toBe('admin-a');
      expect(JSON.parse(String(insertParams[2]))).toEqual({
        previousDeviceId: 'dev-old-1234',
        readFailed: false,
        outcome: 'attempted',
      });
      expect(ds.queries[1]!.params[0]).toBe(
        JSON.stringify({ previousDeviceId: 'dev-old-1234', readFailed: false, outcome: 'cleared' }),
      );
      expect(ds.queries[1]!.params[1]).toBe(101);
      expect(ds.queries[1]!.params[2]).toBe('u1');
      expect(redis.eval).toHaveBeenCalledWith(READ_UNBIND_MARKER_LUA, 1, riskUnbindKey('u1'));
      expect(redis.del).toHaveBeenCalledWith(riskUnbindKey('u1'));
      expect(redis.set).not.toHaveBeenCalled();
      expect(redis.publish).not.toHaveBeenCalled();
    }
    // 无标记：幂等 no-op（零审计/零 DEL/零 UPDATE）。
    {
      const ds = makeDataSource({ selectResults: [] });
      const redis = fakeRedis();
      const svc = new DeviceBindingsService(ds.dataSource as any, redis, makeConfig() as any);
      await svc.clearUnbindMarkerByAdmin('u1', 'admin-a');
      expect(ds.queries).toHaveLength(0);
      expect(redis.del).not.toHaveBeenCalled();
    }
    // readFailed（eval 抛错）：INSERT readFailed:true → DEL → UPDATE cleared。
    {
      const ds = makeDataSource({});
      const redis = fakeRedis({
        eval: vi.fn(async () => {
          throw new Error('get down');
        }),
      });
      const svc = new DeviceBindingsService(ds.dataSource as any, redis, makeConfig() as any);
      const warn = vi.spyOn(info(svc), 'warn').mockImplementation(() => undefined);
      try {
        await svc.clearUnbindMarkerByAdmin('u1', 'admin-a');
        expect(JSON.parse(String(ds.queries[0]!.params[2]))).toEqual({
          previousDeviceId: null,
          readFailed: true,
          outcome: 'attempted',
        });
        expect(JSON.parse(String(ds.queries[1]!.params[0]))).toEqual({
          previousDeviceId: null,
          readFailed: true,
          outcome: 'cleared',
        });
        expect(redis.del).toHaveBeenCalledWith(riskUnbindKey('u1'));
      } finally {
        warn.mockRestore();
      }
    }
    // DEL 抛错：只 warn 不抛（审计已写；outcome=del_failed）。
    {
      const ds = makeDataSource({});
      const redis = fakeRedis({
        eval: vi.fn(async () => [1, 'dev-old-1234', 5000, 1, '']),
        del: vi.fn(async () => {
          throw new Error('del down');
        }),
      });
      const svc = new DeviceBindingsService(ds.dataSource as any, redis, makeConfig() as any);
      const warn = vi.spyOn(info(svc), 'warn').mockImplementation(() => undefined);
      try {
        await expect(svc.clearUnbindMarkerByAdmin('u1', 'admin-a')).resolves.toBeUndefined();
        expect(ds.queries).toHaveLength(2);
        expect(JSON.parse(String(ds.queries[1]!.params[0])).outcome).toBe('del_failed');
        expect(logsOf(warn)).toContain('unbind marker clear failed');
      } finally {
        warn.mockRestore();
      }
    }
    // 审计失败：抛错且零 DEL/零 UPDATE。
    {
      const ds = makeDataSource({ failClearAudit: new Error('audit down') });
      const redis = fakeRedis({
        eval: vi.fn(async () => [1, 'dev-old-1234', 5000, 1, '']),
      });
      const svc = new DeviceBindingsService(ds.dataSource as any, redis, makeConfig() as any);
      await expect(svc.clearUnbindMarkerByAdmin('u1', 'admin-a')).rejects.toThrow('audit down');
      expect(redis.del).not.toHaveBeenCalled();
      expect(
        ds.queries.some((q) => q.sql === DEVICE_UNBIND_MARKER_CLEAR_AUDIT_UPDATE_SQL),
      ).toBe(false);
    }
    // UPDATE 抛错/0 行/非法 affectedRows：warn 不抛、审计保留 attempted、仍 200 语义。
    for (const [inject, expectWarn] of [
      [{ failClearAuditUpdate: new Error('update down') }, 'outcome update failed'],
      [{ clearAuditUpdateResult: { affectedRows: 0 } }, 'affected 0 rows'],
      [{ clearAuditUpdateResult: {} }, 'outcome update failed'],
    ] as const) {
      const ds = makeDataSource(inject);
      const redis = fakeRedis({ eval: vi.fn(async () => [1, 'dev-old-1234', 5000, 1, '']) });
      const svc = new DeviceBindingsService(ds.dataSource as any, redis, makeConfig() as any);
      const warn = vi.spyOn(info(svc), 'warn').mockImplementation(() => undefined);
      try {
        await expect(svc.clearUnbindMarkerByAdmin('u1', 'admin-a')).resolves.toBeUndefined();
        expect(JSON.parse(String(ds.queries[0]!.params[2])).outcome).toBe('attempted');
        expect(logsOf(warn)).toContain(expectWarn);
      } finally {
        warn.mockRestore();
      }
    }
    // insertId 数字串归一为 number；'1' affectedRows 通过
    {
      const ds = makeDataSource({
        clearAuditInsertResult: { affectedRows: 1, insertId: '101' },
        clearAuditUpdateResult: { affectedRows: '1' },
      });
      const redis = fakeRedis({ eval: vi.fn(async () => [1, 'dev-old-1234', 5000, 1, '']) });
      const svc = new DeviceBindingsService(ds.dataSource as any, redis, makeConfig() as any);
      await svc.clearUnbindMarkerByAdmin('u1', 'admin-a');
      expect(ds.queries[1]!.params[1]).toBe(101);
    }
    // 缺/非法 insertId（0/'0'/缺失/affectedRows 0）：warn 跳过 UPDATE，仍 DEL。
    for (const insertResult of [
      {},
      { affectedRows: 1 },
      { affectedRows: 1, insertId: 0 },
      { affectedRows: 1, insertId: -1 },
      { affectedRows: 1, insertId: '0' },
      { affectedRows: 0, insertId: 101 },
    ] as const) {
      const ds = makeDataSource({ clearAuditInsertResult: insertResult });
      const redis = fakeRedis({ eval: vi.fn(async () => [1, 'dev-old-1234', 5000, 1, '']) });
      const svc = new DeviceBindingsService(ds.dataSource as any, redis, makeConfig() as any);
      const warn = vi.spyOn(info(svc), 'warn').mockImplementation(() => undefined);
      try {
        await expect(svc.clearUnbindMarkerByAdmin('u1', 'admin-a')).resolves.toBeUndefined();
        expect(logsOf(warn)).toContain('missing insertId');
        expect(redis.del).toHaveBeenCalledWith(riskUnbindKey('u1'));
        expect(
          ds.queries.some((q) => q.sql === DEVICE_UNBIND_MARKER_CLEAR_AUDIT_UPDATE_SQL),
        ).toBe(false);
      } finally {
        warn.mockRestore();
      }
    }
  });
});
