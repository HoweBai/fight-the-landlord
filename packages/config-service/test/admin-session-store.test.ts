import { describe, expect, it } from 'vitest';
import {
  ADMIN_CREATE_SESSION_LUA,
  ADMIN_REVOKE_ALL_SESSIONS_LUA,
  ADMIN_REVOKE_SESSION_LUA,
  ADMIN_SESSION_TTL_SECONDS,
  ADMIN_TOKEN_TTL_SECONDS,
  adminSessionIndexKey,
  adminSessionKey,
  adminVersionKey,
  createAdminSession,
  parseAdminVersion,
  readAdminVersion,
  revokeAdminSession,
  revokeAdminSessions,
} from '../src/admin/admin-session-store';
import { ADMIN_TOKEN_TTL_SECONDS as RE_EXPORTED_TTL } from '../src/config/admin-auth.service';
import { asAdminRedis, FakeAdminSessionRedis } from './helpers/admin-session-redis';

describe('admin-session-store（管理会话白名单 + 索引 + 版本）', () => {
  it('TTL 常量与 admin-auth 再导出同源：7200', () => {
    expect(ADMIN_TOKEN_TTL_SECONDS).toBe(7200);
    expect(ADMIN_SESSION_TTL_SECONDS).toBe(7200);
    expect(RE_EXPORTED_TTL).toBe(7200);
  });

  it('键字符串逐字钉死（与网关副本一致）', () => {
    expect(adminSessionKey('j1')).toBe('admin:session:j1');
    expect(adminSessionIndexKey('7')).toBe('admin:sessions:7');
    expect(adminVersionKey('7')).toBe('admin:user:7:ver');
  });

  it('Lua 文本含关键语义（单段原子撤销 + 原子版本校验签发 + 单会话撤销）', () => {
    expect(ADMIN_REVOKE_ALL_SESSIONS_LUA).toContain("SMEMBERS");
    expect(ADMIN_REVOKE_ALL_SESSIONS_LUA).toContain("INCR");
    expect(ADMIN_REVOKE_ALL_SESSIONS_LUA).toContain("DEL");
    expect(ADMIN_CREATE_SESSION_LUA).toContain("SET");
    expect(ADMIN_CREATE_SESSION_LUA).toContain("SADD");
    expect(ADMIN_CREATE_SESSION_LUA).toContain("EXPIRE");
    expect(ADMIN_CREATE_SESSION_LUA).toContain("return -1");
    expect(ADMIN_REVOKE_SESSION_LUA).toContain('DEL');
    expect(ADMIN_REVOKE_SESSION_LUA).toContain('SREM');
    expect(ADMIN_REVOKE_SESSION_LUA).not.toContain('INCR');
  });

  it('parseAdminVersion：缺省 0；数字串（含前导零按数值）；非法/空白/负数/小数/超安全整数抛错', async () => {
    expect(parseAdminVersion(null)).toBe(0);
    expect(parseAdminVersion(undefined)).toBe(0);
    expect(parseAdminVersion('3')).toBe(3);
    expect(parseAdminVersion('01')).toBe(1);
    for (const bad of ['abc', '', ' 1', '-1', '1.0', '1.5', '9007199254740992', '999999999999999999999']) {
      expect(() => parseAdminVersion(bad), bad).toThrow(/invalid admin version/);
    }

    const redis = new FakeAdminSessionRedis();
    redis.strings.set(adminVersionKey('7'), '2');
    await expect(readAdminVersion(asAdminRedis(redis), '7')).resolves.toBe(2);
  });

  it('createAdminSession：版本匹配写会话 JSON/EX 7200 + SADD 索引 + EXPIRE 7200，返回 1', async () => {
    const redis = new FakeAdminSessionRedis();
    const created = await createAdminSession(asAdminRedis(redis), {
      jti: 'j1',
      adminId: '7',
      role: 'finance',
      ver: 0,
    });
    expect(created).toBe(1);
    expect(redis.strings.get('admin:session:j1')).toBe(
      JSON.stringify({ sub: '7', role: 'finance' }),
    );
    expect(redis.ttls.get('admin:session:j1')).toBe(7200);
    expect([...(redis.sets.get('admin:sessions:7') ?? [])]).toEqual(['j1']);
    expect(redis.ttls.get('admin:sessions:7')).toBe(7200);
  });

  it('createAdminSession：版本不等返回 0 不写；版本键非法返回 -1；前导零按数值相等', async () => {
    const redis = new FakeAdminSessionRedis();
    await createAdminSession(asAdminRedis(redis), { jti: 'j1', adminId: '7', role: 'viewer', ver: 1 });
    expect(redis.strings.has('admin:session:j1')).toBe(false);
    expect(redis.sets.has('admin:sessions:7')).toBe(false);

    redis.strings.set(adminVersionKey('7'), '01');
    await expect(
      createAdminSession(asAdminRedis(redis), { jti: 'j2', adminId: '7', role: 'viewer', ver: 1 }),
    ).resolves.toBe(1);

    redis.strings.set(adminVersionKey('8'), 'abc');
    await expect(
      createAdminSession(asAdminRedis(redis), { jti: 'j3', adminId: '8', role: 'viewer', ver: 0 }),
    ).resolves.toBe(-1);
    redis.strings.set(adminVersionKey('9'), '-1');
    await expect(
      createAdminSession(asAdminRedis(redis), { jti: 'j4', adminId: '9', role: 'viewer', ver: 0 }),
    ).resolves.toBe(-1);
  });

  it('createAdminSession：异常响应（非 -1/0/1）抛错', async () => {
    const redis = new FakeAdminSessionRedis();
    redis.eval = (async () => 'weird') as never;
    await expect(
      createAdminSession(asAdminRedis(redis), { jti: 'j1', adminId: '7', role: 'viewer', ver: 0 }),
    ).rejects.toThrow(/invalid create session response/);
  });

  it('revokeAdminSessions：删除索引内全部会话键、清索引、版本 +1、不影响其他管理员；二次撤销 removed=0', async () => {
    const redis = new FakeAdminSessionRedis();
    await createAdminSession(asAdminRedis(redis), { jti: 'j1', adminId: '7', role: 'super_admin', ver: 0 });
    await createAdminSession(asAdminRedis(redis), { jti: 'j2', adminId: '7', role: 'super_admin', ver: 0 });
    await createAdminSession(asAdminRedis(redis), { jti: 'o1', adminId: '8', role: 'viewer', ver: 0 });

    await expect(revokeAdminSessions(asAdminRedis(redis), '7')).resolves.toEqual({
      removed: 2,
      version: 1,
    });
    expect(redis.strings.has('admin:session:j1')).toBe(false);
    expect(redis.strings.has('admin:session:j2')).toBe(false);
    expect(redis.sets.has('admin:sessions:7')).toBe(false);
    expect(redis.strings.get('admin:user:7:ver')).toBe('1');
    // 其他管理员不受影响
    expect(redis.strings.has('admin:session:o1')).toBe(true);
    expect([...(redis.sets.get('admin:sessions:8') ?? [])]).toEqual(['o1']);

    await expect(revokeAdminSessions(asAdminRedis(redis), '7')).resolves.toEqual({
      removed: 0,
      version: 2,
    });
  });

  it('revokeAdminSessions：非法响应抛错；Redis 异常上抛', async () => {
    const redis = new FakeAdminSessionRedis();
    redis.eval = (async () => ['not-a-number', 1]) as never;
    await expect(revokeAdminSessions(asAdminRedis(redis), '7')).rejects.toThrow(
      /invalid revokeAll response/,
    );

    const down = new FakeAdminSessionRedis();
    down.eval = (async () => {
      throw new Error('redis down');
    }) as never;
    await expect(revokeAdminSessions(asAdminRedis(down), '7')).rejects.toThrow('redis down');
    await expect(
      createAdminSession(asAdminRedis(down), { jti: 'j1', adminId: '7', role: 'viewer', ver: 0 }),
    ).rejects.toThrow('redis down');
  });

  it('revokeAdminSession：只删指定会话并 SREM 索引，不递增版本/不影响其他会话与其他管理员；幂等', async () => {
    const redis = new FakeAdminSessionRedis();
    await createAdminSession(asAdminRedis(redis), { jti: 'j1', adminId: '7', role: 'super_admin', ver: 0 });
    await createAdminSession(asAdminRedis(redis), { jti: 'j2', adminId: '7', role: 'super_admin', ver: 0 });
    await createAdminSession(asAdminRedis(redis), { jti: 'o1', adminId: '8', role: 'viewer', ver: 0 });

    await expect(revokeAdminSession(asAdminRedis(redis), 'j1', '7')).resolves.toEqual({
      removed: 1,
      srem: 1,
    });
    expect(redis.strings.has('admin:session:j1')).toBe(false);
    expect(redis.strings.has('admin:session:j2')).toBe(true);
    expect([...(redis.sets.get('admin:sessions:7') ?? [])]).toEqual(['j2']);
    expect(redis.strings.has(adminVersionKey('7'))).toBe(false);
    expect(redis.strings.has('admin:session:o1')).toBe(true);
    expect([...(redis.sets.get('admin:sessions:8') ?? [])]).toEqual(['o1']);

    await expect(revokeAdminSession(asAdminRedis(redis), 'j1', '7')).resolves.toEqual({
      removed: 0,
      srem: 0,
    });
    expect(redis.strings.has(adminVersionKey('7'))).toBe(false);

    // 会话键缺失但索引里还有该成员 ⇒ removed=0 / srem=1；清掉索引成员
    redis.strings.delete('admin:session:j2');
    await expect(revokeAdminSession(asAdminRedis(redis), 'j2', '7')).resolves.toEqual({
      removed: 0,
      srem: 1,
    });
    // 索引缺失但会话键仍在 ⇒ removed=1 / srem=0
    redis.strings.set('admin:session:j3', JSON.stringify({ sub: '7', role: 'viewer' }));
    await expect(revokeAdminSession(asAdminRedis(redis), 'j3', '7')).resolves.toEqual({
      removed: 1,
      srem: 0,
    });
  });

  it('revokeAdminSession：严格解析响应（null/空串/布尔/对象/长度≠2/负数/小数/非数字串/超安全整数抛错）；Redis 异常上抛', async () => {
    const badResponses: unknown[] = [
      null,
      '',
      true,
      {},
      [1],
      [1, 2, 3],
      [-1, 0],
      [1.5, 0],
      ['abc', 0],
      [9007199254740992, 0],
    ];
    for (const bad of badResponses) {
      const redis = new FakeAdminSessionRedis();
      redis.eval = (async () => bad) as never;
      await expect(
        revokeAdminSession(asAdminRedis(redis), 'j1', '7'),
        JSON.stringify(bad),
      ).rejects.toThrow(/invalid revoke session response/);
    }

    const down = new FakeAdminSessionRedis();
    down.eval = (async () => {
      throw new Error('redis down');
    }) as never;
    await expect(revokeAdminSession(asAdminRedis(down), 'j1', '7')).rejects.toThrow('redis down');
  });
});
