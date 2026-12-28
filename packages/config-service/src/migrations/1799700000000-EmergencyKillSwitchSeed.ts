import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 紧急止血配置种子（2026-12-26）：全站维护闸 + 注册闸。
 *
 * - up：缺省 `site.maintenanceEnabled=false`（维护关）、`auth.registerEnabled=true`（注册开）；
 *   `INSERT IGNORE` 幂等（不覆盖运营已写入）；version = max(全表 MAX, 1)。
 * - down：删除两键。
 *
 * ⚠️ 不导出任何函数/额外类：TypeORM 迁移发现会扫描所有函数型导出，非 13 位时间戳类会导致
 *    config-service 真栈起不来（迁移发现闸见 test/migration.test.ts）。
 */
export class EmergencyKillSwitchSeed1799700000000 implements MigrationInterface {
  name = 'EmergencyKillSwitchSeed1799700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const maxRows = (await queryRunner.query(
      'SELECT MAX(`version`) AS maxVersion FROM `platform_config`',
    )) as Array<{ maxVersion: number | string | null }>;
    const rawMax = Number(maxRows?.[0]?.maxVersion ?? 0);
    const version = Number.isFinite(rawMax) ? Math.max(1, rawMax) : 1;

    const entries: Array<[string, unknown]> = [
      ['site.maintenanceEnabled', false],
      ['auth.registerEnabled', true],
    ];
    const placeholders = entries.map(() => '(?, ?, ?, NOW(3), ?)').join(', ');
    const params = entries.flatMap(([key, value]) => [key, JSON.stringify(value), version, 'seed']);
    await queryRunner.query(
      'INSERT IGNORE INTO `platform_config` (`key`, `value`, `version`, `updated_at`, `updated_by`) VALUES ' +
        placeholders,
      params,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DELETE FROM `platform_config` WHERE `key` IN (?, ?)',
      ['site.maintenanceEnabled', 'auth.registerEnabled'],
    );
  }
}
