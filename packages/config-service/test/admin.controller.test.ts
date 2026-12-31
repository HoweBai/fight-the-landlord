import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONFIG_KEYS, ErrCode } from '@fight-the-landlord/protocol';
import {
  ADMIN_EXEMPT_ROUTES,
  ADMIN_HEADER,
  ADMIN_ID_HEADER,
  ADMIN_TOKEN_JTI_HEADER,
  isAdminExemptRoute,
} from '../src/config/admin.controller';
import { ADMIN_ACTOR_HEADER } from '../src/admin/accounts.controller';
import {
  adminSessionIndexKey,
  adminSessionKey,
  adminVersionKey,
  createAdminSession,
} from '../src/admin/admin-session-store';
import { FakeAdminDb, makeService, seedDb, startHttpProbe, type HttpProbe } from './helpers/config-probe';
import { asAdminRedis } from './helpers/admin-session-redis';

/**
 * `/api/admin/*` 的管理面契约（规格 §2.5；C5 集成半边 / C12 面 / 「豁免恰好一条」）。
 *
 * 判据（三态 + 形状）：
 *  - 除 login 外**全部** admin 路由 fail-closed 校验 `X-Admin: 1`（缺 / 伪造值 ⇒ 401，且
 *    **碰不到 handler**（PUT 被拦时值必须原样））；
 *  - `PUT` 非法 ⇒ **400 + 原因**且**不落库**（C5：「400 了却先落库」是最像正确答案的错实现）；
 *  - `PUT` 成功 ⇒ `{saved:true, announced, version}`（announced 如实透传 C12）；
 *  - `GET /api/admin/config` ⇒ 全量 126 键 + 每键 `{value, version}` + 全局 MAX；
 *  - ③ T4：`PUT` 的 `X-Admin-Actor` 缺失/非法 ⇒ **401 fail-closed**（不回退）；成功写 ⇒
 *    `config_changes` 留痕行 `{key, oldValue, newValue, actor}` + `updated_by = actor`（§2.6）。
 *
 * HTTP 侧走**真 Nest 管线**（guard / 异常过滤器 / 状态码都是真的，见 helpers 头注释）。
 * ③ T3 起登录面改版（库内账号 + 归一 + 新文案）：本文件的「豁免恰一条」行为面用**库内有号 +
 * 错口令**证明「到达的是 handler（文案 `用户名或口令错误`）而不是 guard（`admin header required`）」。
 */

/** 管理读写的常用头（③ T4 起写面必带 actor——T5 网关上线后由网关注入）。 */
const AUTH = { [ADMIN_HEADER]: '1', [ADMIN_ACTOR_HEADER]: 'admin' };
/** 直接查假库的一行（读侧断言不经 HTTP —— 不用被测系统证明被测系统）。 */
const row = (db: ReturnType<typeof seedDb>, key: string) => db.rows.get(key) as { value: unknown; version: number };

describe('X-Admin fail-closed（真 guard）', () => {
  let probe: HttpProbe;
  let db: ReturnType<typeof seedDb>;

  beforeAll(async () => {
    const a = makeService(seedDb());
    db = a.db;
    const adminDb = new FakeAdminDb();
    // 形状合法的库内账号（占位哈希——本组只走 ⑤ verify fail 分支，判别点在「文案来自 handler」）
    adminDb.addAccount({ username: 'admin', role: 'super_admin' });
    probe = await startHttpProbe(a.svc, adminDb);
  });
  afterAll(async () => {
    await probe.close();
  });

  it('无 X-Admin：GET /api/admin/config ⇒ 401 + 10002，且不带任何配置值', async () => {
    const res = await probe.get('/api/admin/config');

    expect(res.status).toBe(401);
    expect(res.body.code).toBe(ErrCode.UNAUTHENTICATED);
    expect(res.body.data).toBeNull();
  });

  it('伪造值 must be exactly `1`（fail-closed）：`0` / `true` / 空串 / `01` 全部 401', async () => {
    // ⚠️ 不要拿 `'1 '` 当伪造值：HTTP 规范剥掉头值的首尾空白，线上到达 guard 的就是 `1`
    //    （实测 fetch 会把 `'1 '` 归一成 `'1'`）—— 那是协议行为，不是守卫的洞。
    for (const forged of ['0', 'true', '', '01']) {
      const res = await probe.get('/api/admin/config', { [ADMIN_HEADER]: forged });
      expect(res.status, `X-Admin: ${JSON.stringify(forged)}`).toBe(401);
    }
  });

  it('无 X-Admin 的 PUT 被拦在 handler 之前：401 且值**逐字未变**（连 version 都不动）', async () => {
    const before = { ...row(db, 'game.doudizhu.friendRoomEnabled') };

    const res = await probe.putJson('/api/admin/config/game.doudizhu.friendRoomEnabled', { value: true });

    expect(res.status).toBe(401);
    expect(row(db, 'game.doudizhu.friendRoomEnabled')).toEqual(before);
  });

  it('X-Admin: 1 ⇒ 放行（GET 200 / PUT 200）—— 判别力：401 不是「恒红」', async () => {
    const get = await probe.get('/api/admin/config', AUTH);
    expect(get.status).toBe(200);

    const put = await probe.putJson('/api/admin/config/game.doudizhu.friendRoomEnabled', { value: false }, AUTH);
    expect(put.status).toBe(200);
    expect(row(db, 'game.doudizhu.friendRoomEnabled').value).toBe(false);
  });

  it('豁免**恰好一条**：豁免表 = [POST /api/admin/login]（结构钉死），行为与表一致', async () => {
    expect(ADMIN_EXEMPT_ROUTES).toEqual([{ method: 'POST', path: '/api/admin/login' }]);
    expect(isAdminExemptRoute('POST', '/api/admin/login')).toBe(true);
    // 近邻全部不豁免（防「顺手多豁免」的洞）
    expect(isAdminExemptRoute('GET', '/api/admin/login')).toBe(false);
    expect(isAdminExemptRoute('POST', '/api/admin/login/extra')).toBe(false);
    expect(isAdminExemptRoute('POST', '/api/admin/config')).toBe(false);
    expect(isAdminExemptRoute('PUT', '/api/admin/config/game.doudizhu.friendRoomEnabled')).toBe(false);

    // 行为面：login 不带 X-Admin 也能**到达 handler**（错口令 ⇒ 401 来自 login 自身——
    // 文案是 handler 的「用户名或口令错误」，不是 guard 的 'admin header required'）
    const res = await probe.postJson('/api/admin/login', { username: 'admin', password: 'wrong' });
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('用户名或口令错误'); // ← 不是 guard 的 'admin header required'
  });
});

describe('PUT /api/admin/config/:key（C5 集成半边 / C12 面）', () => {
  let probe: HttpProbe;
  let db: ReturnType<typeof seedDb>;
  let publish: ReturnType<typeof vi.fn>;

  beforeAll(async () => {
    const a = makeService(seedDb());
    db = a.db;
    publish = a.publish;
    probe = await startHttpProbe(a.svc);
  });
  afterAll(async () => {
    await probe.close();
  });

  it('非法值 ⇒ 400 + 原因（parseConfigValue 的中文消息）且**不落库**（值 + version 都未变）', async () => {
    const before = { ...row(db, 'game.doudizhu.friendRoomEnabled') };
    publish.mockClear();

    const res = await probe.putJson(
      '/api/admin/config/game.doudizhu.friendRoomEnabled',
      { value: 'true' }, // 严格 boolean：字符串不算
      AUTH,
    );

    expect(res.status).toBe(400);
    expect(res.body.code).toBe(ErrCode.BAD_PARAM);
    expect(res.body.message).toContain('boolean'); // 「400 + 原因」的「原因」不是泛化文案
    expect(row(db, 'game.doudizhu.friendRoomEnabled')).toEqual(before);
    expect(publish).not.toHaveBeenCalled(); // 校验在**任何**库操作之前（含广播）
  });

  it('未知键 ⇒ 400（不是 500、更不是静默落库）', async () => {
    const res = await probe.putJson('/api/admin/config/nope.key', { value: 1 }, AUTH);

    expect(res.status).toBe(400);
    expect(res.body.message).toContain('未知配置键');
  });

  it('成功 ⇒ `{saved:true, announced:true, version:v0+1}`；值已落库、广播已发', async () => {
    const v0 = row(db, 'game.doudizhu.friendRoomEnabled').version;

    const res = await probe.putJson('/api/admin/config/game.doudizhu.friendRoomEnabled', { value: true }, AUTH);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      code: ErrCode.OK,
      data: { saved: true, announced: true, version: v0 + 1 },
    });
    expect(row(db, 'game.doudizhu.friendRoomEnabled')).toMatchObject({ value: true, version: v0 + 1 });
    expect(publish).toHaveBeenCalledWith(
      'config:changed',
      JSON.stringify({ keys: ['game.doudizhu.friendRoomEnabled'] }),
    );
  });

  it('C12 面：publish 失败 ⇒ 仍 200 `{saved:true, announced:false}`（值**已落库**，如实报未广播）', async () => {
    const v0 = row(db, 'room.reapIntervalMs').version;
    publish.mockRejectedValueOnce(new Error('redis down'));

    const res = await probe.putJson('/api/admin/config/room.reapIntervalMs', { value: 61000 }, AUTH);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ saved: true, announced: false, version: v0 + 1 });
    expect(row(db, 'room.reapIntervalMs')).toMatchObject({ value: 61000, version: v0 + 1 });
  });

  it('紧急止血两键可写：PUT site.maintenanceEnabled=true 落库、记审计、广播', async () => {
    const v0 = row(db, 'site.maintenanceEnabled').version;
    const res = await probe.putJson('/api/admin/config/site.maintenanceEnabled', { value: true }, AUTH);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      code: ErrCode.OK,
      data: { saved: true, announced: true, version: v0 + 1 },
    });
    expect(row(db, 'site.maintenanceEnabled')).toMatchObject({ value: true, version: v0 + 1 });
    expect(db.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: 'site.maintenanceEnabled', oldValue: false, newValue: true, actor: 'admin' }),
      ]),
    );
    expect(publish).toHaveBeenCalledWith(
      'config:changed',
      JSON.stringify({ keys: ['site.maintenanceEnabled'] }),
    );
  });

  it('GET /api/admin/config：全量 CONFIG_KEYS（190 键）、每键 {value, version}、全局 version = MAX', async () => {
    const res = await probe.get('/api/admin/config', AUTH);

    expect(res.status).toBe(200);
    expect(res.body.code).toBe(ErrCode.OK);
    const config = res.body.data.config as Record<string, { value: unknown; version: number }>;
    expect(Object.keys(config).sort()).toEqual([...CONFIG_KEYS].sort());
    for (const [key, cell] of Object.entries(config)) {
      expect(Object.keys(cell).sort(), key).toEqual(['value', 'version']);
      expect(typeof cell.version, key).toBe('number');
    }
    expect(config['game.baseScoreLevels']!.value).toEqual(row(db, 'game.baseScoreLevels').value);
    // 金币场第 14 键：种子 10（本用例前面的 PUT 都未碰它）
    expect(config['currency.entryMultiplier']!.value).toBe(10);
    // 麻将六变体（170 键；2026-12-19）：xzdd 默认开，xlch/tdh/sx 强制暗上线；xzdd_hz/xlch_hz 种子暗上线 false
    expect(config['game.mahjong.xzdd.enabled']!.value).toBe(true);
    expect(config['game.mahjong.xlch.enabled']!.value).toBe(false);
    expect(config['game.mahjong.xlch.entryMultiplier']!.value).toBe(10);
    expect(config['game.mahjong.sx.enabled']!.value).toBe(false);
    expect(config['game.mahjong.sx.entryMultiplier']!.value).toBe(10);
    expect(res.body.data.version).toBe(Math.max(...Object.values(config).map((c) => c.version)));
  });
});

describe('PUT actor（§2.6）：fail-closed + 留痕接线', () => {
  let probe: HttpProbe;
  let db: ReturnType<typeof seedDb>;

  beforeAll(async () => {
    const a = makeService(seedDb());
    db = a.db;
    probe = await startHttpProbe(a.svc);
  });
  afterAll(async () => {
    await probe.close();
  });

  it('actor 头缺失/非法 ⇒ 401 + 10002「管理身份缺失」（不回退），值逐字未变、无留痕、未广播', async () => {
    const key = 'game.doudizhu.friendRoomEnabled';
    const before = { ...row(db, key) };

    const missing = await probe.putJson(
      `/api/admin/config/${key}`,
      { value: true },
      { [ADMIN_HEADER]: '1' },
    );
    expect(missing.status).toBe(401);
    expect(missing.body).toEqual({
      code: ErrCode.UNAUTHENTICATED,
      message: '管理身份缺失',
      data: null,
    });

    const invalid = await probe.putJson(
      `/api/admin/config/${key}`,
      { value: true },
      { [ADMIN_HEADER]: '1', [ADMIN_ACTOR_HEADER]: 'Has Space' },
    );
    expect(invalid.status).toBe(401);
    expect(invalid.body.message).toBe('管理身份缺失');

    expect(row(db, key)).toEqual(before); // 连锁定读都没发生（值/版本原样）
    expect(db.changes).toEqual([]);
  });

  it('成功 PUT ⇒ 留痕行 {key, oldValue=旧值, newValue=归一后值, actor}，且 updated_by = actor（同一次状态变化）', async () => {
    const key = 'game.doudizhu.friendRoomEnabled';

    const res = await probe.putJson(
      `/api/admin/config/${key}`,
      { value: true },
      { [ADMIN_HEADER]: '1', [ADMIN_ACTOR_HEADER]: 'ops.user' },
    );

    expect(res.status).toBe(200);
    expect(db.changes).toEqual([
      { key, oldValue: false, newValue: true, actor: 'ops.user' }, // 旧值 = 种子 false
    ]);
    expect(row(db, key)).toMatchObject({ value: true, updatedBy: 'ops.user' });
  });
});

describe('POST /api/admin/logout（第七批：管理端单会话登出）', () => {
  let probe: HttpProbe;
  let adminDb: FakeAdminDb;

  beforeAll(async () => {
    const a = makeService(seedDb());
    adminDb = new FakeAdminDb();
    adminDb.addAccount({ username: 'admin', role: 'super_admin' });
    probe = await startHttpProbe(a.svc, adminDb);
  });
  afterAll(async () => {
    await probe.close();
  });
  beforeEach(() => {
    probe.redis.reset();
    adminDb.resetLogs();
  });

  const seedSessions = async () => {
    await createAdminSession(asAdminRedis(probe.redis), {
      jti: 'j1',
      adminId: '7',
      role: 'super_admin',
      ver: 0,
    });
    await createAdminSession(asAdminRedis(probe.redis), {
      jti: 'j2',
      adminId: '7',
      role: 'super_admin',
      ver: 0,
    });
    await createAdminSession(asAdminRedis(probe.redis), {
      jti: 'o1',
      adminId: '8',
      role: 'viewer',
      ver: 0,
    });
  };

  const logoutHeaders = (over: Record<string, string> = {}) => ({
    [ADMIN_HEADER]: '1',
    [ADMIN_TOKEN_JTI_HEADER]: 'j1',
    [ADMIN_ID_HEADER]: '7',
    ...over,
  });

  it('头常量逐字固定；logout 不在豁免表（仍要求 X-Admin）', async () => {
    expect(ADMIN_TOKEN_JTI_HEADER).toBe('x-admin-token-jti');
    expect(ADMIN_ID_HEADER).toBe('x-admin-id');
    expect(isAdminExemptRoute('POST', '/api/admin/logout')).toBe(false);
    expect(ADMIN_EXEMPT_ROUTES).toEqual([{ method: 'POST', path: '/api/admin/login' }]);

    const res = await probe.postJson('/api/admin/logout', {}, {
      [ADMIN_TOKEN_JTI_HEADER]: 'j1',
      [ADMIN_ID_HEADER]: '7',
    });
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ code: ErrCode.UNAUTHENTICATED, data: null });
  });

  it('有 X-Admin 但缺/空 X-Admin-Token-Jti 或 X-Admin-Id ⇒ 503/10007 admin session identity required，不触 Redis', async () => {
    const cases: Array<[string, Record<string, string>]> = [
      ['缺 jti', { [ADMIN_HEADER]: '1', [ADMIN_ID_HEADER]: '7' }],
      ['jti 空串', { [ADMIN_HEADER]: '1', [ADMIN_TOKEN_JTI_HEADER]: '', [ADMIN_ID_HEADER]: '7' }],
      ['缺 id', { [ADMIN_HEADER]: '1', [ADMIN_TOKEN_JTI_HEADER]: 'j1' }],
      ['id 空串', { [ADMIN_HEADER]: '1', [ADMIN_TOKEN_JTI_HEADER]: 'j1', [ADMIN_ID_HEADER]: '' }],
    ];
    for (const [label, headers] of cases) {
      const before = probe.redis.calls.length;
      const res = await probe.postJson('/api/admin/logout', {}, headers);
      expect({ label, status: res.status }).toEqual({ label, status: 503 });
      expect(res.body, label).toEqual({
        code: ErrCode.UPSTREAM_UNAVAILABLE,
        message: 'admin session identity required',
        data: null,
      });
      expect(probe.redis.calls.length, label).toBe(before);
    }
  });

  it('成功：删当前会话 + SREM 索引，保留同管理员其他会话/其他管理员会话，不动版本键、无 DB 写；重复调用幂等', async () => {
    await seedSessions();

    const first = await probe.postJson('/api/admin/logout', {}, logoutHeaders());
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ code: ErrCode.OK, data: null });
    expect(probe.redis.strings.has(adminSessionKey('j1'))).toBe(false);
    expect(probe.redis.strings.has(adminSessionKey('j2'))).toBe(true);
    expect([...(probe.redis.sets.get(adminSessionIndexKey('7')) ?? [])]).toEqual(['j2']);
    expect(probe.redis.strings.has(adminVersionKey('7'))).toBe(false);
    expect(probe.redis.strings.has(adminSessionKey('o1'))).toBe(true);
    expect([...(probe.redis.sets.get(adminSessionIndexKey('8')) ?? [])]).toEqual(['o1']);
    expect(adminDb.queries).toEqual([]);
    expect(adminDb.events).toEqual([]);

    const second = await probe.postJson('/api/admin/logout', {}, logoutHeaders());
    expect(second.status).toBe(200);
    expect(second.body).toEqual({ code: ErrCode.OK, data: null });
    expect(probe.redis.strings.has(adminSessionKey('j2'))).toBe(true);
    expect(probe.redis.strings.has(adminVersionKey('7'))).toBe(false);
  });

  it('Redis eval 抛错 ⇒ 503/10007 fail-closed（事务无、无成功假象）', async () => {
    await seedSessions();
    const original = probe.redis.eval.bind(probe.redis);
    probe.redis.eval = (async () => {
      throw new Error('redis down');
    }) as never;
    try {
      const res = await probe.postJson('/api/admin/logout', {}, logoutHeaders());
      expect(res.status).toBe(503);
      expect(res.body).toEqual({
        code: ErrCode.UPSTREAM_UNAVAILABLE,
        message: '服务暂时不可用，请稍后重试',
        data: null,
      });
      expect(probe.redis.strings.has(adminSessionKey('j1'))).toBe(true);
    } finally {
      probe.redis.eval = original as never;
    }
  });
});
