import { describe, expect, it, vi } from 'vitest';
import {
  AdminSessionGuard,
  adminSessionKey,
  adminVersionKey,
} from '../src/auth/admin-session.guard';

function makeRedis(values: Record<string, string | null>) {
  return {
    get: vi.fn(async (key: string) => (key in values ? values[key]! : null)),
  };
}

const sessionJson = JSON.stringify({ sub: '7', role: 'finance' });

describe('AdminSessionGuard（管理会话白名单 + 版本）', () => {
  it('键字符串逐字与 config-service 一致：admin:session:{jti} / admin:user:{id}:ver', () => {
    expect(adminSessionKey('j1')).toBe('admin:session:j1');
    expect(adminVersionKey('7')).toBe('admin:user:7:ver');
  });

  it('会话 JSON {sub,role} 匹配且版本相等（缺键按 0）⇒ true；读两个键', async () => {
    const redis = makeRedis({
      'admin:session:j1': sessionJson,
      'admin:user:7:ver': '2',
    });
    const guard = new AdminSessionGuard(redis as never);

    await expect(guard.isActive('j1', '7', 'finance', 2)).resolves.toBe(true);
    expect(redis.get).toHaveBeenCalledWith('admin:session:j1');
    expect(redis.get).toHaveBeenCalledWith('admin:user:7:ver');

    const zero = makeRedis({ 'admin:session:j1': sessionJson });
    await expect(new AdminSessionGuard(zero as never).isActive('j1', '7', 'finance', 0)).resolves.toBe(
      true,
    );
  });

  it('缺会话/版本不等/sub 不同/role 不同 ⇒ false', async () => {
    await expect(
      new AdminSessionGuard(
        makeRedis({ 'admin:user:7:ver': '0' }) as never,
      ).isActive('j1', '7', 'finance', 0),
    ).resolves.toBe(false);

    await expect(
      new AdminSessionGuard(
        makeRedis({ 'admin:session:j1': sessionJson, 'admin:user:7:ver': '1' }) as never,
      ).isActive('j1', '7', 'finance', 0),
    ).resolves.toBe(false);

    await expect(
      new AdminSessionGuard(makeRedis({ 'admin:session:j1': sessionJson }) as never).isActive(
        'j1',
        '8',
        'finance',
        0,
      ),
    ).resolves.toBe(false);

    await expect(
      new AdminSessionGuard(makeRedis({ 'admin:session:j1': sessionJson }) as never).isActive(
        'j1',
        '7',
        'super_admin',
        0,
      ),
    ).resolves.toBe(false);
  });

  it('版本键存在但非法 ⇒ 抛错 fail-closed（不得当 0）；损坏会话 JSON/字段 ⇒ 抛错', async () => {
    for (const bad of ['abc', '', ' 1', '-1', '1.0', '1.5', '9007199254740992']) {
      const guard = new AdminSessionGuard(
        makeRedis({ 'admin:session:j1': sessionJson, 'admin:user:7:ver': bad }) as never,
      );
      await expect(guard.isActive('j1', '7', 'finance', 0), bad).rejects.toThrow(
        /invalid admin version/,
      );
    }

    for (const badSession of ['not-json', '[]', 'null', '{"sub":7,"role":"finance"}', '{"sub":"7"}']) {
      const guard = new AdminSessionGuard(
        makeRedis({ 'admin:session:j1': badSession }) as never,
      );
      await expect(guard.isActive('j1', '7', 'finance', 0), badSession).rejects.toThrow(
        /invalid admin session/,
      );
    }
  });

  it('Redis get 抛错上抛（调用方 503 fail-closed）', async () => {
    const guard = new AdminSessionGuard({
      get: vi.fn(async () => {
        throw new Error('redis down');
      }),
    } as never);
    await expect(guard.isActive('j1', '7', 'finance', 0)).rejects.toThrow('redis down');
  });
});
