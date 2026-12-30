import { describe, it, expect, vi } from 'vitest';
import { SessionGuard, sessionKey, sessionVersionKey } from '../src/auth/session.guard';

describe('SessionGuard（§5.1 白名单）', () => {
  it('jti 在白名单 → true', async () => {
    const redis = { exists: vi.fn(async () => 1) } as any;
    const guard = new SessionGuard(redis);
    expect(await guard.isActive('jti-1')).toBe(true);
    expect(redis.exists).toHaveBeenCalledWith(sessionKey('jti-1'));
  });

  it('jti 不在白名单 → false', async () => {
    const guard = new SessionGuard({ exists: vi.fn(async () => 0) } as any);
    expect(await guard.isActive('jti-x')).toBe(false);
  });

  it('Redis 故障 → 抛错（调用方翻成 10007，不得静默放行）', async () => {
    const guard = new SessionGuard({ exists: vi.fn(async () => { throw new Error('down'); }) } as any);
    await expect(guard.isActive('jti-1')).rejects.toThrow('down');
  });

  it('键形状就是 user-service 的 session:{jti}（只复制键名，不 import 对方代码）', () => {
    expect(sessionKey('abc')).toBe('session:abc');
  });
});


describe('SessionGuard（账号安全闭环：会话版本）', () => {
  it('版本键形状与 user-service 逐字一致：session:user:{userId}:ver', () => {
    expect(sessionVersionKey('u1')).toBe('session:user:u1:ver');
  });

  it('传入 userId/ver：版本相等放行、不等拒绝、缺键按 0、ver 缺省按 0', async () => {
    const make = (raw: string | null) =>
      new SessionGuard({ exists: vi.fn(async () => 1), get: vi.fn(async () => raw) } as any);

    expect(await make('2').isActive('jti-1', 'u1', 2)).toBe(true);
    expect(await make('2').isActive('jti-1', 'u1', 1)).toBe(false);
    expect(await make(null).isActive('jti-1', 'u1', 0)).toBe(true);
    expect(await make(null).isActive('jti-1', 'u1', 1)).toBe(false);
    expect(await make('0').isActive('jti-1', 'u1')).toBe(true);
    expect(await make('1').isActive('jti-1', 'u1')).toBe(false);
  });

  it('版本键存在但非法 ⇒ 抛错（fail-closed，不得当 0）', async () => {
    for (const bad of ['abc', '', '-1', '1.5', ' 1', '1e3', '999999999999999999999']) {
      const guard = new SessionGuard({
        exists: vi.fn(async () => 1),
        get: vi.fn(async () => bad),
      } as any);
      await expect(guard.isActive('jti-1', 'u1', 0), bad).rejects.toThrow(/invalid session version/);
    }
  });

  it('版本 Redis 读故障上抛；白名单已缺失时不读版本键', async () => {
    const get = vi.fn(async () => {
      throw new Error('version down');
    });
    const guard = new SessionGuard({ exists: vi.fn(async () => 1), get } as any);
    await expect(guard.isActive('jti-1', 'u1', 0)).rejects.toThrow('version down');

    const get2 = vi.fn();
    const gone = new SessionGuard({ exists: vi.fn(async () => 0), get: get2 } as any);
    expect(await gone.isActive('jti-1', 'u1', 0)).toBe(false);
    expect(get2).not.toHaveBeenCalled();
  });
});
