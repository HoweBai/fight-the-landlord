import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 换三张大厅选项（成都四变体，2026-12-21）：4 键严格 boolean，默认 false（暗上线）。
 * `INSERT IGNORE` 幂等；down 删除 4 键。
 */
export const MAHJONG_EXCHANGE_OPTION_KEYS: readonly string[] = [
  'game.mahjong.xzdd.exchangeThreeSelectable',
  'game.mahjong.xlch.exchangeThreeSelectable',
  'game.mahjong.xzdd_hz.exchangeThreeSelectable',
  'game.mahjong.xlch_hz.exchangeThreeSelectable',
];

export class MahjongExchangeOption1799600000000 implements MigrationInterface {
  name = 'MahjongExchangeOption1799600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const maxRows = (await queryRunner.query(
      'SELECT MAX(`version`) AS maxVersion FROM `platform_config`',
    )) as Array<{ maxVersion: number | string | null }>;
    const rawMax = Number(maxRows?.[0]?.maxVersion ?? 0);
    const version = Number.isFinite(rawMax) ? Math.max(1, rawMax) : 1;
    const placeholders = MAHJONG_EXCHANGE_OPTION_KEYS.map(() => '(?, ?, ?, NOW(3), ?)').join(', ');
    const params = MAHJONG_EXCHANGE_OPTION_KEYS.flatMap((key) => [
      key,
      JSON.stringify(false),
      version,
      'seed',
    ]);
    await queryRunner.query(
      'INSERT IGNORE INTO `platform_config` (`key`, `value`, `version`, `updated_at`, `updated_by`) VALUES ' +
        placeholders,
      params,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const placeholders = MAHJONG_EXCHANGE_OPTION_KEYS.map(() => '?').join(', ');
    await queryRunner.query(
      `DELETE FROM \`platform_config\` WHERE \`key\` IN (${placeholders})`,
      [...MAHJONG_EXCHANGE_OPTION_KEYS],
    );
  }
}
