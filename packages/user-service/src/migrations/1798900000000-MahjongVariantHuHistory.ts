import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 血流 T21（设计 spec §4.7 / D16）：麻将记录链的变体与多胡快照。
 *
 * - `game_records_mahjong.variant` VARCHAR(8) NULL：`xzdd`/`xlch`；**旧行 NULL**
 *   （读取侧按 xzdd 解读，T22 面）。
 * - `game_record_players_mahjong.hu_history` JSON NULL：血流可多次胡的全部记录；
 *   旧行/旧请求 NULL ⇒ 读取侧按空数组（`huCount` 回落 `won ? 1 : 0`）。
 */
export class MahjongVariantHuHistory1798900000000 implements MigrationInterface {
  name = 'MahjongVariantHuHistory1798900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE `game_records_mahjong` ADD COLUMN `variant` varchar(8) NULL',
    );
    await queryRunner.query(
      'ALTER TABLE `game_record_players_mahjong` ADD COLUMN `hu_history` json NULL',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE `game_record_players_mahjong` DROP COLUMN `hu_history`',
    );
    await queryRunner.query(
      'ALTER TABLE `game_records_mahjong` DROP COLUMN `variant`',
    );
  }
}
