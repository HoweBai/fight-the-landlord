import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { UserEntity } from './users.entity';

/** 登录并发竞态修复：共享锁读最新行（与改密/重置的 FOR UPDATE 串行）。 */
export const USER_BY_ID_FOR_SHARE_SQL =
  'SELECT id, phone, passwordHash, nickname, avatar, status, mustChangePassword, createdAt FROM users WHERE id = ? FOR SHARE';

@Injectable()
export class UsersRepository {
  constructor(
    @InjectRepository(UserEntity)
    private readonly repo: Repository<UserEntity>,
  ) {}

  async findByPhone(phone: string): Promise<UserEntity | null> {
    return this.repo.findOneBy({ phone });
  }

  async findById(id: string): Promise<UserEntity | null> {
    return this.repo.findOneBy({ id });
  }

  /**
   * 登录用：`SELECT ... FOR SHARE` 读取最新行。改密/重置事务持有 `FOR UPDATE` 排他锁，
   * 本查询会等待其提交后再读（MySQL 8），消除“读旧行 + 拿新版本”绕过强制改密的竞态。
   */
  async findByIdForShare(id: string): Promise<UserEntity | null> {
    const rows = (await this.repo.manager.query(USER_BY_ID_FOR_SHARE_SQL, [id])) as Array<
      Record<string, unknown>
    >;
    if (rows.length === 0) return null;
    const row = rows[0]!;
    return {
      ...(row as unknown as UserEntity),
      mustChangePassword: row.mustChangePassword === true || Number(row.mustChangePassword) === 1,
    };
  }

  async create(data: Partial<UserEntity>): Promise<UserEntity> {
    const user = this.repo.create(data);
    return this.repo.save(user);
  }

  async update(id: string, data: Partial<UserEntity>): Promise<void> {
    await this.repo.update(id, data);
  }

  /** 昵称片：批量读昵称（2026-12-29 起同时读头像）。调用方保证 ids 非空且 ≤ 50（接收侧已校验）。 */
  async findNicknamesByIds(
    ids: string[],
  ): Promise<Array<{ id: string; nickname: string | null; avatar: string | null }>> {
    if (ids.length === 0) return [];
    return this.repo.find({ where: { id: In(ids) }, select: ['id', 'nickname', 'avatar'] });
  }
}
