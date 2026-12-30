import { describe, expect, it, vi } from 'vitest';
import { USER_BY_ID_FOR_SHARE_SQL, UsersRepository } from '../src/users/users.repository';

describe('UsersRepository.findByIdForShare（登录竞态修复）', () => {
  it('使用 SELECT ... FOR SHARE 并归一 mustChangePassword（number/boolean 兼容）', async () => {
    const query = vi.fn(async () => [
      {
        id: 'u1',
        phone: '13800000001',
        passwordHash: 'hash',
        nickname: '阿豆',
        avatar: null,
        status: 'active',
        mustChangePassword: 1,
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    ]);
    const repo = new UsersRepository({ manager: { query } } as never);
    const user = await repo.findByIdForShare('u1');
    expect(query).toHaveBeenCalledWith(USER_BY_ID_FOR_SHARE_SQL, ['u1']);
    expect(USER_BY_ID_FOR_SHARE_SQL).toContain('FOR SHARE');
    expect(user?.id).toBe('u1');
    expect(user?.mustChangePassword).toBe(true);

    query.mockResolvedValueOnce([{ ...(await query.mock.results[0]!.value)[0], mustChangePassword: 0 }] as never);
    expect((await repo.findByIdForShare('u1'))?.mustChangePassword).toBe(false);
  });

  it('无行 ⇒ null', async () => {
    const repo = new UsersRepository({ manager: { query: vi.fn(async () => []) } } as never);
    await expect(repo.findByIdForShare('ghost')).resolves.toBeNull();
  });
});
