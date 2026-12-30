import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 财务/代理模式维度（2026-12-30 夜）：为 `currency_ops` 与 `currency_entry_fee_skips`
 * 增加 `game_variant`（麻将变体；仅麻将）与 `player_count`（对局人数 2..4；仅游戏相关来源）。
 * 旧行保持 NULL（未标注）；不新增索引（沿用 game_type 索引的过滤面）。
 */
export class OpsModeColumns1799900000100 implements MigrationInterface {
  name = 'OpsModeColumns1799900000100';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE `currency_ops` ' +
        'ADD COLUMN `game_variant` varchar(16) NULL DEFAULT NULL, ' +
        'ADD COLUMN `player_count` tinyint NULL DEFAULT NULL',
    );
    await queryRunner.query(
      'ALTER TABLE `currency_entry_fee_skips` ' +
        'ADD COLUMN `game_variant` varchar(16) NULL DEFAULT NULL, ' +
        'ADD COLUMN `player_count` tinyint NULL DEFAULT NULL',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE `currency_entry_fee_skips` ' +
        'DROP COLUMN `player_count`, ' +
        'DROP COLUMN `game_variant`',
    );
    await queryRunner.query(
      'ALTER TABLE `currency_ops` ' +
        'DROP COLUMN `player_count`, ' +
        'DROP COLUMN `game_variant`',
    );
  }
}
