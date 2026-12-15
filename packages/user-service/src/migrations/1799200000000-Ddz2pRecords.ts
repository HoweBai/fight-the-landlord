import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 二人斗地主（竞技版 · 21 张让牌）独立战绩两表（2026-12-16）。
 * 与 3 人斗地主两张表彻底隔离：旧查询/旧客户端永不读到 ddz2p 行。
 * - `game_records_ddz2p`：每局 1 行；`uk_ddz2p_room_version` 为幂等硬闸；
 * - `game_record_players_ddz2p`：每局 2 行；hand 21 张 = 42 hex；
 * - bottom_cards = 3 张地主牌（6 hex）；dead_cards = 9 张废牌（18 hex）；
 * - started_at/ended_at 用 BIGINT epoch ms（与 pdk 同口径）。
 */
export class Ddz2pRecords1799200000000 implements MigrationInterface {
  name = 'Ddz2pRecords1799200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'CREATE TABLE IF NOT EXISTS `game_records_ddz2p` (' +
        '`id` bigint NOT NULL AUTO_INCREMENT, ' +
        '`room_code` varchar(16) NOT NULL, ' +
        '`game_version` int NOT NULL, ' +
        '`mode` varchar(16) NOT NULL, ' +
        '`player_count` tinyint NOT NULL DEFAULT 2, ' +
        '`base_score` int NOT NULL, ' +
        '`winner` varchar(8) NOT NULL, ' +
        '`landlord_seat` tinyint NOT NULL, ' +
        '`let_count` tinyint NOT NULL, ' +
        '`grab_count` tinyint NOT NULL, ' +
        '`multiplier` int NOT NULL, ' +
        '`spring` varchar(16) NOT NULL, ' +
        '`landlord_score_change` int NOT NULL, ' +
        '`farmer_score_change` int NOT NULL, ' +
        '`bottom_cards` char(6) NOT NULL, ' +
        '`dead_cards` char(18) NOT NULL, ' +
        '`started_at` bigint NOT NULL, ' +
        '`ended_at` bigint NOT NULL, ' +
        '`created_at` timestamp DEFAULT CURRENT_TIMESTAMP, ' +
        'PRIMARY KEY (`id`), ' +
        'UNIQUE KEY `uk_ddz2p_room_version` (`room_code`, `game_version`), ' +
        'KEY `idx_ddz2p_ended_at` (`ended_at`)' +
        ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci',
    );
    await queryRunner.query(
      'CREATE TABLE IF NOT EXISTS `game_record_players_ddz2p` (' +
        '`id` bigint NOT NULL AUTO_INCREMENT, ' +
        '`record_id` bigint NOT NULL, ' +
        '`seat` tinyint NOT NULL, ' +
        '`user_id` varchar(64) NULL, ' +
        '`is_robot` tinyint(1) NOT NULL, ' +
        '`robot_id` varchar(64) NULL, ' +
        '`nickname` varchar(64) NULL, ' +
        '`role` varchar(8) NOT NULL, ' +
        '`score_change` int NOT NULL, ' +
        '`won` tinyint(1) NOT NULL, ' +
        '`hand` char(42) NOT NULL, ' +
        '`money_delta` int NULL, ' +
        '`ended_at` bigint NOT NULL, ' +
        'PRIMARY KEY (`id`), ' +
        'UNIQUE KEY `uk_ddz2p_record_seat` (`record_id`, `seat`), ' +
        'KEY `idx_ddz2p_user` (`user_id`), ' +
        'KEY `idx_ddz2p_ended_at_player` (`ended_at`), ' +
        'KEY `idx_ddz2p_record` (`record_id`)' +
        ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS `game_record_players_ddz2p`');
    await queryRunner.query('DROP TABLE IF EXISTS `game_records_ddz2p`');
  }
}
