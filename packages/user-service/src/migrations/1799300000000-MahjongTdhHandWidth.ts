import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 广东推倒胡 34 位手牌编码（2026-12-17）：历史记录 `hand`/`final_hand` 扩到 varchar(34)。
 * 旧 27 位（四川麻将）行保持兼容；down 回退 27（若已写入 34 位行会被截断，仅作回滚用途）。
 */
export class MahjongTdhHandWidth1799300000000 implements MigrationInterface {
  name = 'MahjongTdhHandWidth1799300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE `game_record_players_mahjong` MODIFY COLUMN `hand` varchar(34) NOT NULL, MODIFY COLUMN `final_hand` varchar(34) NULL',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE `game_record_players_mahjong` MODIFY COLUMN `hand` varchar(27) NOT NULL, MODIFY COLUMN `final_hand` varchar(27) NULL',
    );
  }
}
