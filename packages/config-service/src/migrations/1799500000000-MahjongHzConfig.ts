import type { MigrationInterface, QueryRunner } from 'typeorm';
import { DEFAULT_CHENGDU_HZ_RULES_INPUT } from '@fight-the-landlord/protocol';

import { MAHJONG_DEFAULT_LEVELS } from './1798100000000-MahjongConfigSeed';

/**
 * 红中麻将（xzdd_hz / xlch_hz，第五/第六变体）配置种子（2026-12-19）。
 *
 * - **up**：缺省 22 键（每变体 11 键）；`enabled`/场次/补位/SBR 全 false（暗上线），`entryMultiplier=10`、
 *   `rakePercent=0`，规则 JSON = `DEFAULT_CHENGDU_HZ_RULES_INPUT`，档位 = 默认四档。
 *   `INSERT IGNORE` 幂等（不覆盖运营已写入）；version = max(全表 MAX, 1)。
 * - **down**：删除 22 键。
 */
export const HZ_CONFIG_KEYS: readonly string[] = [
  'game.mahjong.xzdd_hz.enabled',
  'game.mahjong.xzdd_hz.freeRoomEnabled',
  'game.mahjong.xzdd_hz.goldRoomEnabled',
  'game.mahjong.xzdd_hz.friendRoomEnabled',
  'game.mahjong.xzdd_hz.freeBotFillEnabled',
  'game.mahjong.xzdd_hz.goldBotFillEnabled',
  'game.mahjong.xzdd_hz.entryMultiplier',
  'game.mahjong.xzdd_hz.rakePercent',
  'game.mahjong.xzdd_hz.sbrGoldEnabled',
  'game.mahjong.xzdd_hz.rules',
  'game.levels.mahjong.xzdd_hz',
  'game.mahjong.xlch_hz.enabled',
  'game.mahjong.xlch_hz.freeRoomEnabled',
  'game.mahjong.xlch_hz.goldRoomEnabled',
  'game.mahjong.xlch_hz.friendRoomEnabled',
  'game.mahjong.xlch_hz.freeBotFillEnabled',
  'game.mahjong.xlch_hz.goldBotFillEnabled',
  'game.mahjong.xlch_hz.entryMultiplier',
  'game.mahjong.xlch_hz.rakePercent',
  'game.mahjong.xlch_hz.sbrGoldEnabled',
  'game.mahjong.xlch_hz.rules',
  'game.levels.mahjong.xlch_hz',
];

export class MahjongHzConfig1799500000000 implements MigrationInterface {
  name = 'MahjongHzConfig1799500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const maxRows = (await queryRunner.query(
      'SELECT MAX(`version`) AS maxVersion FROM `platform_config`',
    )) as Array<{ maxVersion: number | string | null }>;
    const rawMax = Number(maxRows?.[0]?.maxVersion ?? 0);
    const version = Number.isFinite(rawMax) ? Math.max(1, rawMax) : 1;

    const entries: Array<[string, unknown]> = ['xzdd_hz', 'xlch_hz'].flatMap((v) => [
      [`game.mahjong.${v}.enabled`, false],
      [`game.mahjong.${v}.freeRoomEnabled`, false],
      [`game.mahjong.${v}.goldRoomEnabled`, false],
      [`game.mahjong.${v}.friendRoomEnabled`, false],
      [`game.mahjong.${v}.freeBotFillEnabled`, false],
      [`game.mahjong.${v}.goldBotFillEnabled`, false],
      [`game.mahjong.${v}.entryMultiplier`, 10],
      [`game.mahjong.${v}.rakePercent`, 0],
      [`game.mahjong.${v}.sbrGoldEnabled`, false],
      [`game.mahjong.${v}.rules`, DEFAULT_CHENGDU_HZ_RULES_INPUT],
      [`game.levels.mahjong.${v}`, MAHJONG_DEFAULT_LEVELS],
    ] as Array<[string, unknown]>);
    const placeholders = entries.map(() => '(?, ?, ?, NOW(3), ?)').join(', ');
    const params = entries.flatMap(([key, value]) => [key, JSON.stringify(value), version, 'seed']);
    await queryRunner.query(
      'INSERT IGNORE INTO `platform_config` (`key`, `value`, `version`, `updated_at`, `updated_by`) VALUES ' +
        placeholders,
      params,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const placeholders = HZ_CONFIG_KEYS.map(() => '?').join(', ');
    await queryRunner.query(
      `DELETE FROM \`platform_config\` WHERE \`key\` IN (${placeholders})`,
      [...HZ_CONFIG_KEYS],
    );
  }
}
