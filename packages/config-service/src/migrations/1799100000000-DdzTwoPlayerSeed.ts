import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 斗地主 2 人竞技版开关种子（2026-12-16）：`game.doudizhu.twoPlayerEnabled` = false。
 * - version 起点 = 全表 MAX（至少 1）；
 * - INSERT IGNORE：可重跑且不覆盖运营已改的值；
 * - down() 只删本迁移新增的键。
 */
export class DdzTwoPlayerSeed1799100000000 implements MigrationInterface {
  name = 'DdzTwoPlayerSeed1799100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const maxRows = (await queryRunner.query(
      'SELECT MAX(`version`) AS maxVersion FROM `platform_config`',
    )) as Array<{ maxVersion: number | string | null }>;
    const rawMax = Number(maxRows[0]?.maxVersion ?? 0);
    const version = Number.isFinite(rawMax) ? Math.max(1, rawMax) : 1;

    await queryRunner.query(
      'INSERT IGNORE INTO `platform_config` (`key`, `value`, `version`, `updated_at`, `updated_by`) VALUES (?, ?, ?, NOW(3), ?)',
      ['game.doudizhu.twoPlayerEnabled', JSON.stringify(false), version, 'seed'],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DELETE FROM `platform_config` WHERE `key` = ?', [
      'game.doudizhu.twoPlayerEnabled',
    ]);
  }
}
