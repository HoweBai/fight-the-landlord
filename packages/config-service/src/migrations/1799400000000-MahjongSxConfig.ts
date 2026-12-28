import type { MigrationInterface, QueryRunner } from 'typeorm';
import { DEFAULT_SHANXI_RULES_INPUT } from '@fight-the-landlord/protocol';

import { MAHJONG_DEFAULT_LEVELS } from './1798100000000-MahjongConfigSeed';

/**
 * 山西麻将（`sx`，麻将第四变体）配置种子（2026-12-18）。
 *
 * - **up**：缺省 11 键；`enabled`/场次/补位/SBR 全 false（暗上线），`entryMultiplier=10`、
 *   `rakePercent=0`，规则 JSON = `DEFAULT_SHANXI_RULES_INPUT`（4 键规范快照），档位 = 默认四档。
 *   `INSERT IGNORE` 幂等（不覆盖运营已写入）；version = max(全表 MAX, 1)。
 * - **down**：删除 11 键。
 */
export const SX_CONFIG_KEYS: readonly string[] = [
  'game.mahjong.sx.enabled',
  'game.mahjong.sx.freeRoomEnabled',
  'game.mahjong.sx.goldRoomEnabled',
  'game.mahjong.sx.friendRoomEnabled',
  'game.mahjong.sx.freeBotFillEnabled',
  'game.mahjong.sx.goldBotFillEnabled',
  'game.mahjong.sx.entryMultiplier',
  'game.mahjong.sx.rakePercent',
  'game.mahjong.sx.sbrGoldEnabled',
  'game.mahjong.sx.rules',
  'game.levels.mahjong.sx',
];

export class MahjongSxConfig1799400000000 implements MigrationInterface {
  name = 'MahjongSxConfig1799400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const maxRows = (await queryRunner.query(
      'SELECT MAX(`version`) AS maxVersion FROM `platform_config`',
    )) as Array<{ maxVersion: number | string | null }>;
    const rawMax = Number(maxRows?.[0]?.maxVersion ?? 0);
    const version = Number.isFinite(rawMax) ? Math.max(1, rawMax) : 1;

    const entries: Array<[string, unknown]> = [
      ['game.mahjong.sx.enabled', false],
      ['game.mahjong.sx.freeRoomEnabled', false],
      ['game.mahjong.sx.goldRoomEnabled', false],
      ['game.mahjong.sx.friendRoomEnabled', false],
      ['game.mahjong.sx.freeBotFillEnabled', false],
      ['game.mahjong.sx.goldBotFillEnabled', false],
      ['game.mahjong.sx.entryMultiplier', 10],
      ['game.mahjong.sx.rakePercent', 0],
      ['game.mahjong.sx.sbrGoldEnabled', false],
      ['game.mahjong.sx.rules', DEFAULT_SHANXI_RULES_INPUT],
      ['game.levels.mahjong.sx', MAHJONG_DEFAULT_LEVELS],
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
    const placeholders = SX_CONFIG_KEYS.map(() => '?').join(', ');
    await queryRunner.query(
      `DELETE FROM \`platform_config\` WHERE \`key\` IN (${placeholders})`,
      [...SX_CONFIG_KEYS],
    );
  }
}
