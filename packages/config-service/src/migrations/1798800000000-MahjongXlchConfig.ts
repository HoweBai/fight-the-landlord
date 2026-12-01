import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 血流成河两键种子（2026-12-01，spec §4.6 / D12 / D14）：第 114/115 键。
 *
 * - `game.mahjong.xlchEnabled` = `false`：**默认暗上线**（客户端 xlch 卡不渲染、服务端
 *   所有 xlch 入口 12012）；
 * - `game.mahjong.xlchEntryMultiplier` = `10`：入场门槛/机器人水位/客户端门槛**三处共用**，
 *   默认与血战（`game.mahjong.entryMultiplier`）一致，可调高（D12）。
 *
 * 纪律照 `1798700000000-AgentInviteRequiredSeed`：
 * - **version 起点 = 全表 MAX（至少 1）**：新键若从 1 起写，在旧键版本更高的库里后续 PUT
 *   永远推不动全局 version；
 * - `INSERT IGNORE`：现有库/重放可重跑，且**不覆盖**运营已改的值；
 * - `down()` 只删本迁移新增的两键；
 * - 时间戳全仓唯一（1798800000000），晚于 config-service 既有最大迁移（1798700000000）。
 */
export class MahjongXlchConfig1798800000000 implements MigrationInterface {
  name = 'MahjongXlchConfig1798800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const maxRows = (await queryRunner.query(
      'SELECT MAX(`version`) AS maxVersion FROM `platform_config`',
    )) as Array<{ maxVersion: number | string | null }>;
    const rawMax = Number(maxRows[0]?.maxVersion ?? 0);
    const version = Number.isFinite(rawMax) ? Math.max(1, rawMax) : 1;

    await queryRunner.query(
      'INSERT IGNORE INTO `platform_config` (`key`, `value`, `version`, `updated_at`, `updated_by`) VALUES (?, ?, ?, NOW(3), ?), (?, ?, ?, NOW(3), ?)',
      [
        'game.mahjong.xlchEnabled',
        JSON.stringify(false),
        version,
        'seed',
        'game.mahjong.xlchEntryMultiplier',
        JSON.stringify(10),
        version,
        'seed',
      ],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DELETE FROM `platform_config` WHERE `key` IN (?, ?)', [
      'game.mahjong.xlchEnabled',
      'game.mahjong.xlchEntryMultiplier',
    ]);
  }
}
