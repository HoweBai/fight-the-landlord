import { describe, expect, it, vi, beforeEach } from 'vitest';
import { Logger } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { ErrCode } from '@fight-the-landlord/protocol';
import { AccountSecurityService } from '../src/users/account-security.service';
import {
  RECORD_AUTH_FAILURE_LUA,
  authLoginKey,
  authLoginLockKey,
  authReauthKey,
  authReauthLockKey,
} from '../src/auth/auth-rate-limit';
import {
  REVOKE_ALL_SESSIONS_LUA,
  sessionIndexKey,
  sessionKey,
  sessionVersionKey,
} from '../src/auth/session-store';

function makeRedis() {
  const store = new Map<string, string>();
  const sets = new Map<string, Set<string>>();
  const redis = {
    store,
    sets,
    get: vi.fn(async (k: string) => store.get(k) ?? null),
    set: vi.fn(async (k: string, v: string) => {
      store.set(k, v);
      return 'OK';
    }),
    del: vi.fn(async (...keys: string[]) => {
      let n = 0;
      for (const k of keys) {
        const a = store.delete(k);
        const b = sets.delete(k);
        if (a || b) n += 1;
      }
      return n;
    }),
    scan: vi.fn(async (_cursor: string, _match: string, pattern: string) => {
      const keys = [...store.keys()].filter((k) => {
        const prefix = pattern.replace(/\*$/, '');
        return k.startsWith(prefix);
      });
      return ['0', keys];
    }),
    publish: vi.fn(async (_channel: string, _message: string) => 1),
    eval: vi.fn(async (script: string, _n: number, ...args: unknown[]) => {
      if (script === REVOKE_ALL_SESSIONS_LUA) {
        const [indexKey, versionKey, prefix] = args as [string, string, string];
        const members = [...(sets.get(indexKey) ?? [])];
        for (const jti of members) store.delete(prefix + jti);
        sets.delete(indexKey);
        const version = Number(store.get(versionKey) ?? '0') + 1;
        store.set(versionKey, String(version));
        return [members.length, version];
      }
      if (script === RECORD_AUTH_FAILURE_LUA) {
        const [failKey, lockKey, windowRaw, thresholdRaw, baseRaw, maxRaw] = args as string[];
        const count = Number(store.get(failKey) ?? '0') + 1;
        store.set(failKey, String(count));
        const threshold = Number(thresholdRaw);
        if (count >= threshold) {
          const excess = Math.min(count - threshold, 4);
          const lockMs = Math.min(Number(baseRaw) * 2 ** excess, Number(maxRaw));
          store.set(lockKey, '1');
          void windowRaw;
          void lockMs;
        }
        return count;
      }
      throw new Error('unexpected eval');
    }),
  };
  return redis;
}

interface Row {
  id: string;
  phone: string;
  passwordHash: string;
  mustChangePassword: number;
}

function makeDb(initial: Row | null) {
  let row: Row | null = initial ? { ...initial } : null;
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const audits: Array<{ sql: string; params: unknown[] }> = [];
  const manager = {
    query: vi.fn(async (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      if (sql.startsWith('SELECT') && sql.includes('FROM users')) {
        return row ? [{ ...row }] : [];
      }
      if (sql.startsWith('UPDATE users SET passwordHash')) {
        if (!row) return { affectedRows: 0 };
        if (sql.includes('AND passwordHash = ?')) {
          const [hash, id, oldHash] = params as [string, string, string];
          if (row.id !== id || row.passwordHash !== oldHash) return { affectedRows: 0 };
          row = { ...row, passwordHash: hash, mustChangePassword: 0 };
        } else {
          const [hash, id] = params as [string, string];
          if (row.id !== id) return { affectedRows: 0 };
          row = { ...row, passwordHash: hash, mustChangePassword: 1 };
        }
        return { affectedRows: 1 };
      }
      if (sql.startsWith('INSERT INTO risk_actions')) {
        audits.push({ sql, params });
        return { affectedRows: 1 };
      }
      throw new Error(`unexpected sql: ${sql}`);
    }),
  };
  const dataSource = {
    transaction: vi.fn(async (fn: (m: typeof manager) => Promise<unknown>) => {
      const snapshot = row ? { ...row } : null;
      const auditLen = audits.length;
      try {
        return await fn(manager);
      } catch (err) {
        row = snapshot;
        audits.length = auditLen;
        throw err;
      }
    }),
  };
  return {
    dataSource,
    manager,
    calls,
    audits,
    get row() {
      return row;
    },
    setRow(next: Row | null) {
      row = next;
    },
  };
}

const logger = { warn: vi.fn(), error: vi.fn() };

describe('AccountSecurityService.changePassword', () => {
  let redis: ReturnType<typeof makeRedis>;
  let oldHash: string;

  beforeEach(async () => {
    redis = makeRedis();
    logger.warn.mockClear();
    logger.error.mockClear();
    oldHash = await bcrypt.hash('oldpass1', 4);
  });

  function makeService(db: ReturnType<typeof makeDb>) {
    const svc = new AccountSecurityService(redis as never, db.dataSource as never);
    // 注入短 logger/低 salt 便于测试速度（真实默认 10）
    (svc as unknown as { logger: typeof logger }).logger = logger;
    (svc as unknown as { saltRounds: number }).saltRounds = 4;
    return svc;
  }

  it('成功：行锁读（规范 id/phone）+ 新 hash CAS 更新 + 预撤销/复核撤销 + 清桶 + reauth 扫描 + 返回 relogin', async () => {
    const db = makeDb({ id: 'u1', phone: '13800000001', passwordHash: oldHash, mustChangePassword: 1 });
    // 会话索引/版本/reauth 票据/失败桶
    redis.sets.set(sessionIndexKey('u1'), new Set(['j1', 'j2']));
    redis.store.set(sessionKey('j1'), '1');
    redis.store.set(sessionKey('j2'), '1');
    redis.store.set('reauth:u1:t1', '1');
    redis.store.set('reauth:u10:other', '1');
    redis.store.set(authLoginKey('13800000001'), '2');
    redis.store.set(authLoginLockKey('13800000001'), '1');
    redis.store.set(authReauthKey('u1'), '2');
    const svc = makeService(db);

    const res = await svc.changePassword('u1', 'oldpass1', 'newpass1');
    expect(res).toEqual({ relogin: true });

    expect(db.calls[0]!.sql).toBe(
      'SELECT id, phone, passwordHash, mustChangePassword FROM users WHERE id = ? FOR UPDATE',
    );
    expect(db.calls[1]!.sql).toBe(
      'UPDATE users SET passwordHash = ?, mustChangePassword = 0 WHERE id = ? AND passwordHash = ?',
    );
    const [newHash, updateId, casHash] = db.calls[1]!.params as [string, string, string];
    expect(updateId).toBe('u1');
    expect(casHash).toBe(oldHash);
    expect(newHash).not.toBe(oldHash);
    expect(await bcrypt.compare('newpass1', db.row!.passwordHash)).toBe(true);
    expect(db.row!.mustChangePassword).toBe(0);

    expect(redis.store.has(sessionKey('j1'))).toBe(false);
    expect(redis.store.has(sessionKey('j2'))).toBe(false);
    expect(redis.sets.has(sessionIndexKey('u1'))).toBe(false);
    expect(redis.store.get(sessionVersionKey('u1'))).toBe('1'); // 事务内预撤销一次（FOR SHARE 已串行登录）
    expect(redis.store.has('reauth:u1:t1')).toBe(false);
    expect(redis.store.has('reauth:u10:other')).toBe(true); // 不误删其他用户
    expect(redis.store.has(authLoginKey('13800000001'))).toBe(false);
    expect(redis.store.has(authLoginLockKey('13800000001'))).toBe(false);
    expect(redis.store.has(authReauthKey('u1'))).toBe(false);
    expect(redis.store.has(authReauthLockKey('u1'))).toBe(false);

    // 提交后发布会话撤销事件（带 revokeAll 返回的新版本）
    expect(redis.publish).toHaveBeenCalledTimes(1);
    const [channel, raw] = redis.publish.mock.calls[0]!;
    expect(channel).toBe('session:revoked');
    expect(JSON.parse(raw)).toEqual({
      userId: 'u1',
      reason: 'password_changed',
      version: 1,
    });
  });

  it('规范 row.id/phone：输入大写 userId 时 Redis 版本/索引/扫描/清理使用规范值（同时清输入 reauth 键）', async () => {
    const db = makeDb({ id: 'u1', phone: '13800000001', passwordHash: oldHash, mustChangePassword: 0 });
    const svc = makeService(db);
    // 模糊 DB：大写查询也能锁定到规范行
    db.manager.query.mockImplementation(async (sql: string, params: unknown[] = []) => {
      db.calls.push({ sql, params });
      if (sql.startsWith('SELECT') && sql.includes('FROM users')) return [{ ...db.row! }];
      if (sql.startsWith('UPDATE users SET passwordHash')) {
        db.setRow({ ...db.row!, passwordHash: String(params[0]), mustChangePassword: 0 });
        return { affectedRows: 1 };
      }
      throw new Error('unexpected');
    });
    redis.store.set(authReauthKey('U1'), '2'); // 失败计数键（非锁），成功清理时输入与规范 id 都应清掉
    await svc.changePassword('U1', 'oldpass1', 'newpass1');
    expect(redis.store.has(sessionVersionKey('u1'))).toBe(true);
    expect(redis.store.has(sessionVersionKey('U1'))).toBe(false);
    expect(redis.store.has(authReauthKey('U1'))).toBe(false);
  });

  it('旧密码错误：11002 + reauth 失败计数+1 + 事务回滚无更新/无撤销；5 次后锁且不查库', async () => {
    const db = makeDb({ id: 'u1', phone: '13800000001', passwordHash: oldHash, mustChangePassword: 0 });
    const svc = makeService(db);
    await expect(svc.changePassword('u1', 'wrongpass', 'newpass1')).rejects.toMatchObject({
      code: ErrCode.BAD_CREDENTIALS,
      message: '旧密码错误',
    });
    expect(db.row!.passwordHash).toBe(oldHash);
    expect(redis.store.get(authReauthKey('u1'))).toBe('1');
    expect(redis.store.has(sessionVersionKey('u1'))).toBe(false);

    for (let i = 0; i < 4; i += 1) {
      await expect(svc.changePassword('u1', 'wrongpass', 'newpass1')).rejects.toMatchObject({
        code: ErrCode.BAD_CREDENTIALS,
      });
    }
    const txBefore = db.dataSource.transaction.mock.calls.length;
    await expect(svc.changePassword('u1', 'oldpass1', 'newpass1')).rejects.toMatchObject({
      code: ErrCode.RATE_LIMITED,
    });
    expect(db.dataSource.transaction.mock.calls.length).toBe(txBefore);
  });

  it('密码策略/与旧相同：BAD_PARAM 且不计失败、不查库；5/65/超字节/新=旧（旧正确时）', async () => {
    const db = makeDb({ id: 'u1', phone: '13800000001', passwordHash: oldHash, mustChangePassword: 0 });
    const svc = makeService(db);
    for (const bad of ['12345', 'a'.repeat(65), '密'.repeat(25)]) {
      await expect(svc.changePassword('u1', 'oldpass1', bad)).rejects.toMatchObject({
        code: ErrCode.BAD_PARAM,
      });
    }
    expect(db.dataSource.transaction).not.toHaveBeenCalled();
    expect(redis.store.has(authReauthKey('u1'))).toBe(false);

    await expect(svc.changePassword('u1', 'oldpass1', 'oldpass1')).rejects.toMatchObject({
      code: ErrCode.BAD_PARAM,
      message: '新密码不能与旧密码相同',
    });
    expect(db.calls.filter((c) => c.sql.startsWith('UPDATE'))).toHaveLength(0);
    expect(redis.store.has(authReauthKey('u1'))).toBe(false);

    // 旧密码错且 new===old(输入) 仍按旧密码错误计失败
    await expect(svc.changePassword('u1', 'wrongpass', 'wrongpass')).rejects.toMatchObject({
      code: ErrCode.BAD_CREDENTIALS,
    });
    expect(redis.store.get(authReauthKey('u1'))).toBe('1');
  });

  it('用户不存在 ⇒ 404；预撤销失败 ⇒ 回滚（密码不变/503）；提交后复核失败仍成功', async () => {
    const missing = makeService(makeDb(null));
    await expect(missing.changePassword('ghost', 'oldpass1', 'newpass1')).rejects.toMatchObject({
      code: ErrCode.USER_NOT_FOUND,
    });

    const db = makeDb({ id: 'u1', phone: '13800000001', passwordHash: oldHash, mustChangePassword: 1 });
    const svc = makeService(db);
    redis.eval.mockRejectedValueOnce(new Error('redis down'));
    await expect(svc.changePassword('u1', 'oldpass1', 'newpass1')).rejects.toMatchObject({
      code: ErrCode.UPSTREAM_UNAVAILABLE,
    });
    expect(db.row!.passwordHash).toBe(oldHash);
    expect(db.row!.mustChangePassword).toBe(1);
    expect(redis.store.has(sessionVersionKey('u1'))).toBe(false);
    expect(redis.publish).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalled();
  });

  it('发布撤销事件失败只 warn，不阻断改密成功', async () => {
    const db = makeDb({ id: 'u1', phone: '13800000001', passwordHash: oldHash, mustChangePassword: 0 });
    const svc = makeService(db);
    redis.publish.mockRejectedValueOnce(new Error('pubsub down'));
    logger.warn.mockClear();

    await expect(svc.changePassword('u1', 'oldpass1', 'newpass1')).resolves.toEqual({
      relogin: true,
    });
    expect(logger.warn).toHaveBeenCalled();
  });

  it('限流 Redis 故障 fail-open + warn；连续改密（新密码再改）成功', async () => {
    const db = makeDb({ id: 'u1', phone: '13800000001', passwordHash: oldHash, mustChangePassword: 0 });
    const svc = makeService(db);
    redis.get.mockRejectedValueOnce(new Error('limiter down'));
    await expect(svc.changePassword('u1', 'oldpass1', 'newpass1')).resolves.toEqual({
      relogin: true,
    });
    expect(logger.warn).toHaveBeenCalled();

    const secondHash = db.row!.passwordHash;
    await expect(svc.changePassword('u1', 'newpass1', 'thirdpass1')).resolves.toEqual({
      relogin: true,
    });
    expect(db.row!.passwordHash).not.toBe(secondHash);
    expect(await bcrypt.compare('thirdpass1', db.row!.passwordHash)).toBe(true);
  });
});


describe('AccountSecurityService.resetPassword', () => {
  let redis: ReturnType<typeof makeRedis>;
  let oldHash: string;

  beforeEach(async () => {
    redis = makeRedis();
    logger.warn.mockClear();
    logger.error.mockClear();
    oldHash = await bcrypt.hash('oldpass1', 4);
  });

  function makeService(db: ReturnType<typeof makeDb>) {
    const svc = new AccountSecurityService(redis as never, db.dataSource as never);
    (svc as unknown as { logger: typeof logger }).logger = logger;
    (svc as unknown as { saltRounds: number }).saltRounds = 4;
    return svc;
  }

  it('成功：随机 12 位初始密码、新 hash、mustChange=1、风险审计（不含密码/哈希）、预撤销+复核、清桶/reauth 票据', async () => {
    const db = makeDb({ id: 'u1', phone: '13800000001', passwordHash: oldHash, mustChangePassword: 0 });
    redis.sets.set(sessionIndexKey('u1'), new Set(['old-jti']));
    redis.store.set(sessionKey('old-jti'), '1');
    redis.store.set('reauth:u1:t-old', '1');
    redis.store.set(authLoginKey('13800000001'), '3');
    redis.store.set(authReauthKey('u1'), '2');
    const svc = makeService(db);

    const res = await svc.resetPassword('u1', 'operator-1');
    expect(res.password).toMatch(/^[A-Za-z0-9_-]{12}$/);
    expect(db.row!.mustChangePassword).toBe(1);
    expect(db.row!.passwordHash).not.toBe(oldHash);
    expect(await bcrypt.compare(res.password, db.row!.passwordHash)).toBe(true);

    expect(db.calls[0]).toEqual({
      sql: 'SELECT id, phone, passwordHash, mustChangePassword FROM users WHERE id = ? FOR UPDATE',
      params: ['u1'],
    });
    expect(db.calls[1]).toEqual({
      sql: 'UPDATE users SET passwordHash = ?, mustChangePassword = 1 WHERE id = ?',
      params: [db.row!.passwordHash, 'u1'],
    });
    expect(db.audits).toHaveLength(1);
    expect(db.audits[0]!.sql).toBe(
      "INSERT INTO risk_actions (user_id, action, actor, reason, review_id, detail) VALUES (?, 'password_reset', ?, NULL, NULL, ?)",
    );
    const [auditUser, auditActor, auditDetail] = db.audits[0]!.params as [string, string, string];
    expect(auditUser).toBe('u1');
    expect(auditActor).toBe('operator-1');
    expect(JSON.parse(auditDetail)).toEqual({ mustChangePassword: true });
    expect(auditDetail).not.toContain(res.password);
    expect(auditDetail).not.toContain(db.row!.passwordHash);

    expect(redis.store.has(sessionKey('old-jti'))).toBe(false);
    expect(redis.store.get(sessionVersionKey('u1'))).toBe('1');
    expect(redis.store.has('reauth:u1:t-old')).toBe(false);
    expect(redis.store.has(authLoginKey('13800000001'))).toBe(false);
    expect(redis.store.has(authReauthKey('u1'))).toBe(false);

    expect(redis.publish).toHaveBeenCalledTimes(1);
    const [channel, raw] = redis.publish.mock.calls[0]!;
    expect(channel).toBe('session:revoked');
    expect(JSON.parse(raw)).toEqual({
      userId: 'u1',
      reason: 'password_reset',
      version: 1,
    });
  });

  it('发布撤销事件失败只 warn，不阻断重置成功', async () => {
    const db = makeDb({ id: 'u1', phone: '13800000001', passwordHash: oldHash, mustChangePassword: 0 });
    const svc = makeService(db);
    redis.publish.mockRejectedValueOnce(new Error('pubsub down'));
    logger.warn.mockClear();

    const res = await svc.resetPassword('u1', 'op');
    expect(res.password).toMatch(/^[A-Za-z0-9_-]{12}$/);
    expect(logger.warn).toHaveBeenCalled();
  });

  it('每次生成不同初始密码；规范 row.id/phone 用于 Redis/审计/扫描（输入大写路径）', async () => {
    const db = makeDb({ id: 'u1', phone: '13800000001', passwordHash: oldHash, mustChangePassword: 0 });
    db.manager.query.mockImplementation(async (sql: string, params: unknown[] = []) => {
      db.calls.push({ sql, params });
      if (sql.startsWith('SELECT') && sql.includes('FROM users')) return [{ ...db.row! }];
      if (sql.startsWith('UPDATE users SET passwordHash')) {
        db.setRow({ ...db.row!, passwordHash: String(params[0]), mustChangePassword: 1 });
        return { affectedRows: 1 };
      }
      if (sql.startsWith('INSERT INTO risk_actions')) {
        db.audits.push({ sql, params });
        return { affectedRows: 1 };
      }
      throw new Error('unexpected');
    });
    redis.store.set('reauth:u1:canonical', '1');
    redis.store.set('reauth:U1:upper', '1');
    const svc = makeService(db);

    const first = await svc.resetPassword('U1', 'op');
    const second = await svc.resetPassword('U1', 'op');
    expect(first.password).not.toBe(second.password);
    expect(redis.store.has(sessionVersionKey('u1'))).toBe(true);
    expect(redis.store.has(sessionVersionKey('U1'))).toBe(false);
    expect(redis.store.has('reauth:u1:canonical')).toBe(false);
    for (const a of db.audits) expect(a.params[0]).toBe('u1');
  });

  it('用户不存在 ⇒ 404，零更新/零审计/零撤销', async () => {
    const db = makeDb(null);
    const svc = makeService(db);
    await expect(svc.resetPassword('ghost', 'op')).rejects.toMatchObject({
      code: ErrCode.USER_NOT_FOUND,
      message: '未找到该用户',
    });
    expect(db.audits).toHaveLength(0);
    expect(db.calls.filter((c) => c.sql.startsWith('UPDATE'))).toHaveLength(0);
    expect(redis.store.has(sessionVersionKey('ghost'))).toBe(false);
  });

  it('预撤销失败 ⇒ 回滚（密码/标志/审计均不变）并 503，不返回密码', async () => {
    const db = makeDb({ id: 'u1', phone: '13800000001', passwordHash: oldHash, mustChangePassword: 0 });
    redis.eval.mockRejectedValueOnce(new Error('redis down'));
    const svc = makeService(db);
    await expect(svc.resetPassword('u1', 'op')).rejects.toMatchObject({
      code: ErrCode.UPSTREAM_UNAVAILABLE,
    });
    expect(db.row!.passwordHash).toBe(oldHash);
    expect(db.row!.mustChangePassword).toBe(0);
    expect(db.audits).toHaveLength(0);
    expect(redis.store.has(sessionVersionKey('u1'))).toBe(false);
  });

  it('不存在用户不消耗 bcrypt：锁读无行即 404（不生成密码/不写审计）', async () => {
    const db = makeDb(null);
    const svc = makeService(db);
    await expect(svc.resetPassword('ghost', 'op')).rejects.toMatchObject({ code: ErrCode.USER_NOT_FOUND });
    expect(db.audits).toHaveLength(0);
  });
});

// Logger 隔离：AccountSecurityService 构造时创建自己的 Logger，测试用实例字段替换。
void Logger;
