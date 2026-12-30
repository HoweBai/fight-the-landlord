import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 玩家账号安全闭环（2026-12-31）：客服重置密码后的首次登录强制改密标志。
 *
 * - 列名 `mustChangePassword` 沿用 `users` 现有驼峰列名（`passwordHash`、`createdAt`），
 *   TypeORM 实体无需额外 `name` 映射；
 * - 默认 0：存量用户不受影响，仅管理面重置密码置 1；玩家改密成功后清 0；
 * - 时间戳 `1799900000005` 晚于 user-service 现有最新迁移 `1799400000000`；
 * - down 为 up 的镜像（删列；回滚前确认无待强制改密用户/可重跑迁移恢复）。
 */
export class UserMustChangePassword1799900000005 implements MigrationInterface {
  name = 'UserMustChangePassword1799900000005';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE `users` ADD COLUMN `mustChangePassword` tinyint(1) NOT NULL DEFAULT 0',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE `users` DROP COLUMN `mustChangePassword`');
  }
}
