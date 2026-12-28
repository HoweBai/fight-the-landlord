import type { MigrationInterface, QueryRunner } from 'typeorm';
import { DEFAULT_TUIDAOHU_RULES_INPUT } from '@fight-the-landlord/protocol';

import { MAHJONG_DEFAULT_LEVELS } from './1798100000000-MahjongConfigSeed';

/**
 * 广东推倒胡（`tdh`，麻将第三变体）配置种子（2026-12-17）。
 *
 * - **up**：缺省 11 键；`enabled`/场次/补位/SBR 全 false（暗上线），`entryMultiplier=10`、
 *   `rakePercent=0`，规则 JSON = `DEFAULT_TUIDAOHU_RULES`（单一真源），档位 = 默认四档。
 *   `INSERT IGNORE` 幂等（不覆盖运营已写入）；version = max(全表 MAX, 1)。
 * - **down**：删除 11 键。
 */
export const TDH_CONFIG_KEYS: readonly string[] = [
  'game.mahjong.tdh.enabled',
  'game.mahjong.tdh.freeRoomEnabled',
  'game.mahjong.tdh.goldRoomEnabled',
  'game.mahjong.tdh.friendRoomEnabled',
  'game.mahjong.tdh.freeBotFillEnabled',
  'game.mahjong.tdh.goldBotFillEnabled',
  'game.mahjong.tdh.entryMultiplier',
  'game.mahjong.tdh.rakePercent',
  'game.mahjong.tdh.sbrGoldEnabled',
  'game.mahjong.tdh.rules',
  'game.levels.mahjong.tdh',
];

export class MahjongTdhConfig1799200000000 implements MigrationInterface {
  name = 'MahjongTdhConfig1799200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const maxRows = (await queryRunner.query(
      'SELECT MAX(`version`) AS maxVersion FROM `platform_config`',
    )) as Array<{ maxVersion: number | string | null }>;
    const rawMax = Number(maxRows?.[0]?.maxVersion ?? 0);
    const version = Number.isFinite(rawMax) ? Math.max(1, rawMax) : 1;

    const entries: Array<[string, unknown]> = [
      ['game.mahjong.tdh.enabled', false],
      ['game.mahjong.tdh.freeRoomEnabled', false],
      ['game.mahjong.tdh.goldRoomEnabled', false],
      ['game.mahjong.tdh.friendRoomEnabled', false],
      ['game.mahjong.tdh.freeBotFillEnabled', false],
      ['game.mahjong.tdh.goldBotFillEnabled', false],
      ['game.mahjong.tdh.entryMultiplier', 10],
      ['game.mahjong.tdh.rakePercent', 0],
      ['game.mahjong.tdh.sbrGoldEnabled', false],
      ['game.mahjong.tdh.rules', DEFAULT_TUIDAOHU_RULES_INPUT],
      ['game.levels.mahjong.tdh', MAHJONG_DEFAULT_LEVELS],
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
    const placeholders = TDH_CONFIG_KEYS.map(() => '?').join(', ');
    await queryRunner.query(
      `DELETE FROM \`platform_config\` WHERE \`key\` IN (${placeholders})`,
      [...TDH_CONFIG_KEYS],
    );
  }
}
