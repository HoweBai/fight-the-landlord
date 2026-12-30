import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 麻将风控按人数阈值键种子（2026-12-30 夜）。
 * - up：player2/player4 各 winRateThreshold=0.8/minGames=100；INSERT IGNORE；version=max(全表MAX,1)。
 * - down：删除 4 键。
 */
export const MAHJONG_RISK_PLAYER_CONFIG_KEYS: readonly string[] = [
  'game.mahjong.risk.player2.winRateThreshold',
  'game.mahjong.risk.player2.minGames',
  'game.mahjong.risk.player4.winRateThreshold',
  'game.mahjong.risk.player4.minGames',
];

export class MahjongRiskPlayerCountConfig1799900000001 implements MigrationInterface {
  name = 'MahjongRiskPlayerCountConfig1799900000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const maxRows = (await queryRunner.query(
      'SELECT MAX(`version`) AS maxVersion FROM `platform_config`',
    )) as Array<{ maxVersion: number | string | null }>;
    const rawMax = Number(maxRows?.[0]?.maxVersion ?? 0);
    const version = Number.isFinite(rawMax) ? Math.max(1, rawMax) : 1;
    const entries: Array<[string, unknown]> = [
      ['game.mahjong.risk.player2.winRateThreshold', 0.8],
      ['game.mahjong.risk.player2.minGames', 100],
      ['game.mahjong.risk.player4.winRateThreshold', 0.8],
      ['game.mahjong.risk.player4.minGames', 100],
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
    const placeholders = MAHJONG_RISK_PLAYER_CONFIG_KEYS.map(() => '?').join(', ');
    await queryRunner.query(
      `DELETE FROM \`platform_config\` WHERE \`key\` IN (${placeholders})`,
      [...MAHJONG_RISK_PLAYER_CONFIG_KEYS],
    );
  }
}
