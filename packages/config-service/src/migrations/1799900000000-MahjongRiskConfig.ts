import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 麻将风控阈值键种子（2026-12-30）。
 *
 * - **up**：`game.mahjong.risk.winRateThreshold=0.8` / `game.mahjong.risk.minGames=100`；
 *   `INSERT IGNORE` 幂等（不覆盖运营已写入）；version = max(全表 MAX, 1)。
 * - **down**：删除两键。
 */
export const MAHJONG_RISK_CONFIG_KEYS: readonly string[] = [
  'game.mahjong.risk.winRateThreshold',
  'game.mahjong.risk.minGames',
];

export class MahjongRiskConfig1799900000000 implements MigrationInterface {
  name = 'MahjongRiskConfig1799900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const maxRows = (await queryRunner.query(
      'SELECT MAX(`version`) AS maxVersion FROM `platform_config`',
    )) as Array<{ maxVersion: number | string | null }>;
    const rawMax = Number(maxRows?.[0]?.maxVersion ?? 0);
    const version = Number.isFinite(rawMax) ? Math.max(1, rawMax) : 1;
    const entries: Array<[string, unknown]> = [
      ['game.mahjong.risk.winRateThreshold', 0.8],
      ['game.mahjong.risk.minGames', 100],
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
    const placeholders = MAHJONG_RISK_CONFIG_KEYS.map(() => '?').join(', ');
    await queryRunner.query(
      `DELETE FROM \`platform_config\` WHERE \`key\` IN (${placeholders})`,
      [...MAHJONG_RISK_CONFIG_KEYS],
    );
  }
}
