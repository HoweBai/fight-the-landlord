import type { MigrationInterface, QueryRunner } from 'typeorm';
import {
  DOUDIZHU_RISK_PARENT_KEYS,
  resolveDoudizhuRiskSeed,
} from '../migration-support/risk-thresholds';

export const DOUDIZHU_RISK_PLAYER_CONFIG_KEYS: readonly string[] = [
  'game.doudizhu.risk.player2.winRateThreshold',
  'game.doudizhu.risk.player2.minGames',
  'game.doudizhu.risk.player3.winRateThreshold',
  'game.doudizhu.risk.player3.minGames',
];

export { DOUDIZHU_RISK_PARENT_KEYS };

/**
 * 斗地主按人数风控阈值种子（2026-12-30 第三批 T3）。
 * - up：读取现有父键有效值回填 player2/player3（缺失/非法 ⇒ 代码默认 0.8/100）；
 *   `INSERT IGNORE` 幂等；version = max(全表 MAX, 1)。
 * - down：删除 4 键。
 */
export class DoudizhuRiskPlayerCountConfig1799900000002 implements MigrationInterface {
  name = 'DoudizhuRiskPlayerCountConfig1799900000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const placeholdersIn = DOUDIZHU_RISK_PARENT_KEYS.map(() => '?').join(', ');
    const rows = (await queryRunner.query(
      `SELECT \`key\`, \`value\` FROM \`platform_config\` WHERE \`key\` IN (${placeholdersIn})`,
      [...DOUDIZHU_RISK_PARENT_KEYS],
    )) as Array<{ key: string; value: unknown }>;
    const seed = resolveDoudizhuRiskSeed(rows ?? []);
    const maxRows = (await queryRunner.query(
      'SELECT MAX(`version`) AS maxVersion FROM `platform_config`',
    )) as Array<{ maxVersion: number | string | null }>;
    const rawMax = Number(maxRows?.[0]?.maxVersion ?? 0);
    const version = Number.isFinite(rawMax) ? Math.max(1, rawMax) : 1;
    const entries: Array<[string, unknown]> = [
      ['game.doudizhu.risk.player2.winRateThreshold', seed.winRateThreshold],
      ['game.doudizhu.risk.player2.minGames', seed.minGames],
      ['game.doudizhu.risk.player3.winRateThreshold', seed.winRateThreshold],
      ['game.doudizhu.risk.player3.minGames', seed.minGames],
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
    const placeholders = DOUDIZHU_RISK_PLAYER_CONFIG_KEYS.map(() => '?').join(', ');
    await queryRunner.query(
      `DELETE FROM \`platform_config\` WHERE \`key\` IN (${placeholders})`,
      [...DOUDIZHU_RISK_PLAYER_CONFIG_KEYS],
    );
  }
}
