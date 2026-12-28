import type { MigrationInterface, QueryRunner } from 'typeorm';
import { DEFAULT_ERMJ_RULES_INPUT } from '@fight-the-landlord/protocol';

import { MAHJONG_DEFAULT_LEVELS } from './1798100000000-MahjongConfigSeed';

/**
 * 二人麻将（`ermj`，麻将第七变体）配置种子（2026-12-28）。
 *
 * - **up**：缺省 11 键；`enabled`/场次/补位/SBR 全 false（暗上线），`entryMultiplier=10`、
 *   `rakePercent=0`，规则 JSON = `DEFAULT_ERMJ_RULES_INPUT`（4 键规范快照），档位 = 默认四档。
 *   `INSERT IGNORE` 幂等（不覆盖运营已写入）；version = max(全表 MAX, 1)。
 * - **down**：删除 11 键。
 */
export const ERMJ_CONFIG_KEYS: readonly string[] = [
  'game.mahjong.ermj.enabled',
  'game.mahjong.ermj.freeRoomEnabled',
  'game.mahjong.ermj.goldRoomEnabled',
  'game.mahjong.ermj.friendRoomEnabled',
  'game.mahjong.ermj.freeBotFillEnabled',
  'game.mahjong.ermj.goldBotFillEnabled',
  'game.mahjong.ermj.entryMultiplier',
  'game.mahjong.ermj.rakePercent',
  'game.mahjong.ermj.sbrGoldEnabled',
  'game.mahjong.ermj.rules',
  'game.levels.mahjong.ermj',
];

export class MahjongErmjConfig1799800000000 implements MigrationInterface {
  name = 'MahjongErmjConfig1799800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const maxRows = (await queryRunner.query(
      'SELECT MAX(`version`) AS maxVersion FROM `platform_config`',
    )) as Array<{ maxVersion: number | string | null }>;
    const rawMax = Number(maxRows?.[0]?.maxVersion ?? 0);
    const version = Number.isFinite(rawMax) ? Math.max(1, rawMax) : 1;

    const entries: Array<[string, unknown]> = [
      ['game.mahjong.ermj.enabled', false],
      ['game.mahjong.ermj.freeRoomEnabled', false],
      ['game.mahjong.ermj.goldRoomEnabled', false],
      ['game.mahjong.ermj.friendRoomEnabled', false],
      ['game.mahjong.ermj.freeBotFillEnabled', false],
      ['game.mahjong.ermj.goldBotFillEnabled', false],
      ['game.mahjong.ermj.entryMultiplier', 10],
      ['game.mahjong.ermj.rakePercent', 0],
      ['game.mahjong.ermj.sbrGoldEnabled', false],
      ['game.mahjong.ermj.rules', DEFAULT_ERMJ_RULES_INPUT],
      ['game.levels.mahjong.ermj', MAHJONG_DEFAULT_LEVELS],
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
    const placeholders = ERMJ_CONFIG_KEYS.map(() => '?').join(', ');
    await queryRunner.query(
      `DELETE FROM \`platform_config\` WHERE \`key\` IN (${placeholders})`,
      [...ERMJ_CONFIG_KEYS],
    );
  }
}
