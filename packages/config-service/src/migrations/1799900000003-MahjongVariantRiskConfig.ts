import type { MigrationInterface, QueryRunner } from 'typeorm';
import {
  MAHJONG_RISK_PARENT_KEYS,
  MAHJONG_RISK_VARIANTS,
  resolveMahjongVariantRiskSeeds,
} from '../migration-support/risk-thresholds';

export const MAHJONG_VARIANT_RISK_CONFIG_KEYS: readonly string[] = MAHJONG_RISK_VARIANTS.flatMap(
  (variant) => [
    `game.mahjong.risk.${variant}.winRateThreshold`,
    `game.mahjong.risk.${variant}.minGames`,
  ],
);

export const MAHJONG_VARIANT_RISK_PARENT_KEYS: readonly string[] = MAHJONG_RISK_PARENT_KEYS;

/**
 * 麻将按变体风控阈值种子（2026-12-30 第三批 T4）。
 * - up：按迁移时有效回退链回填 7 变体 14 键（4 人变体/tdh 取 player4 链，ermj 取 player2 链；
 *   缺失/非法 ⇒ 代码默认 0.8/100）；`INSERT IGNORE` 幂等；version = max(全表 MAX, 1)。
 * - down：删除 14 键。
 */
export class MahjongVariantRiskConfig1799900000003 implements MigrationInterface {
  name = 'MahjongVariantRiskConfig1799900000003';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const placeholdersIn = MAHJONG_RISK_PARENT_KEYS.map(() => '?').join(', ');
    const rows = (await queryRunner.query(
      `SELECT \`key\`, \`value\` FROM \`platform_config\` WHERE \`key\` IN (${placeholdersIn})`,
      [...MAHJONG_RISK_PARENT_KEYS],
    )) as Array<{ key: string; value: unknown }>;
    const entries = resolveMahjongVariantRiskSeeds(rows ?? []);
    const maxRows = (await queryRunner.query(
      'SELECT MAX(`version`) AS maxVersion FROM `platform_config`',
    )) as Array<{ maxVersion: number | string | null }>;
    const rawMax = Number(maxRows?.[0]?.maxVersion ?? 0);
    const version = Number.isFinite(rawMax) ? Math.max(1, rawMax) : 1;
    const placeholders = entries.map(() => '(?, ?, ?, NOW(3), ?)').join(', ');
    const params = entries.flatMap(([key, value]) => [key, JSON.stringify(value), version, 'seed']);
    await queryRunner.query(
      'INSERT IGNORE INTO `platform_config` (`key`, `value`, `version`, `updated_at`, `updated_by`) VALUES ' +
        placeholders,
      params,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const placeholders = MAHJONG_VARIANT_RISK_CONFIG_KEYS.map(() => '?').join(', ');
    await queryRunner.query(
      `DELETE FROM \`platform_config\` WHERE \`key\` IN (${placeholders})`,
      [...MAHJONG_VARIANT_RISK_CONFIG_KEYS],
    );
  }
}
