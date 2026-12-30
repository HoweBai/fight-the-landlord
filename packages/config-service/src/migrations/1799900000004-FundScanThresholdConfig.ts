import type { MigrationInterface, QueryRunner } from 'typeorm';

export const FUND_SCAN_THRESHOLD_CONFIG_KEYS: readonly string[] = [
  'risk.fund.sameDeviceMinGames',
  'risk.fund.window7dDays',
  'risk.fund.pairMinGames',
  'risk.fund.pairWinRateThreshold',
  'risk.fund.pairMinNetWin',
  'risk.fund.pairFrequencyMinGames',
  'risk.fund.scanWindowHours',
  'risk.fund.rakeMinGames',
  'risk.fund.rakeMinAmount',
  'risk.fund.opsWindowHours',
];

/**
 * C3 资金异常阈值与窗口种子（2026-12-30 第三批 T5）。
 * 默认值 = 原 fund-scan 硬编码常量；`INSERT IGNORE` 幂等；version = max(全表 MAX, 1)。
 */
export class FundScanThresholdConfig1799900000004 implements MigrationInterface {
  name = 'FundScanThresholdConfig1799900000004';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const maxRows = (await queryRunner.query(
      'SELECT MAX(`version`) AS maxVersion FROM `platform_config`',
    )) as Array<{ maxVersion: number | string | null }>;
    const rawMax = Number(maxRows?.[0]?.maxVersion ?? 0);
    const version = Number.isFinite(rawMax) ? Math.max(1, rawMax) : 1;
    const entries: Array<[string, unknown]> = [
      ['risk.fund.sameDeviceMinGames', 3],
      ['risk.fund.window7dDays', 7],
      ['risk.fund.pairMinGames', 5],
      ['risk.fund.pairWinRateThreshold', 0.8],
      ['risk.fund.pairMinNetWin', 1000],
      ['risk.fund.pairFrequencyMinGames', 10],
      ['risk.fund.scanWindowHours', 26],
      ['risk.fund.rakeMinGames', 20],
      ['risk.fund.rakeMinAmount', 5000],
      ['risk.fund.opsWindowHours', 27],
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
    const placeholders = FUND_SCAN_THRESHOLD_CONFIG_KEYS.map(() => '?').join(', ');
    await queryRunner.query(
      `DELETE FROM \`platform_config\` WHERE \`key\` IN (${placeholders})`,
      [...FUND_SCAN_THRESHOLD_CONFIG_KEYS],
    );
  }
}
