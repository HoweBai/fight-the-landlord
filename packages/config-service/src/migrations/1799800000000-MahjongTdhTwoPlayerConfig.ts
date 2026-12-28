import type { MigrationInterface, QueryRunner } from 'typeorm';

/** 广东推倒胡二人场开关（2026-12-28）：种子 `game.mahjong.tdh.twoPlayerEnabled=false`（暗上线）。 */
export class MahjongTdhTwoPlayerConfig1799800000000 implements MigrationInterface {
  name = 'MahjongTdhTwoPlayerConfig1799800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const maxRows = (await queryRunner.query(
      'SELECT MAX(`version`) AS maxVersion FROM `platform_config`',
    )) as Array<{ maxVersion: number | string | null }>;
    const rawMax = Number(maxRows?.[0]?.maxVersion ?? 0);
    const version = Number.isFinite(rawMax) ? Math.max(1, rawMax) : 1;
    await queryRunner.query(
      'INSERT IGNORE INTO `platform_config` (`key`, `value`, `version`, `updated_at`, `updated_by`) VALUES (?, ?, ?, NOW(3), ?)',
      ['game.mahjong.tdh.twoPlayerEnabled', JSON.stringify(false), version, 'seed'],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DELETE FROM `platform_config` WHERE `key` = ?', [
      'game.mahjong.tdh.twoPlayerEnabled',
    ]);
  }
}
