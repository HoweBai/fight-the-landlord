import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 广东推倒胡二人场记录（2026-12-28）：
 * - 手牌计数串扩到 varchar(38)（flowers 模式含 4 位花牌位）；
 * - 父表增 ghost_types / ghost_indicator / ma_result 可空 JSON 列。
 * down 回退 varchar(34)（已有 38 位行会被截断，仅作回滚用途）并删除新列。
 */
export class MahjongTwoPlayerRecords1799400000000 implements MigrationInterface {
  name = 'MahjongTwoPlayerRecords1799400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE `game_record_players_mahjong` MODIFY COLUMN `hand` varchar(38) NOT NULL, MODIFY COLUMN `final_hand` varchar(38) NULL',
    );
    await queryRunner.query(
      'ALTER TABLE `game_records_mahjong` ' +
        'ADD COLUMN `ghost_types` json NULL, ' +
        'ADD COLUMN `ghost_indicator` json NULL, ' +
        'ADD COLUMN `ma_result` json NULL',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE `game_records_mahjong` ' +
        'DROP COLUMN `ma_result`, DROP COLUMN `ghost_indicator`, DROP COLUMN `ghost_types`',
    );
    await queryRunner.query(
      'ALTER TABLE `game_record_players_mahjong` MODIFY COLUMN `hand` varchar(34) NOT NULL, MODIFY COLUMN `final_hand` varchar(34) NULL',
    );
  }
}
