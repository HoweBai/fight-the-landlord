import type { MigrationInterface, QueryRunner } from 'typeorm';
import { DEFAULT_CHENGDU_RULES } from '@fight-the-landlord/protocol';

import { MAHJONG_DEFAULT_LEVELS } from './1798100000000-MahjongConfigSeed';

/**
 * 麻将两变体完整平行配置拆分（2026-12-05，spec §5 / D4）。
 *
 * - **up**：把旧 12 个共用键的值复制到 `xzdd.*` / `xlch.*` 两套 22 键，
 *   再删除旧 12 键（保留域总闸 `game.mahjong.enabled`）。
 *   - `xzdd.enabled = true`、`xlch.enabled = false`（**强制暗上线，不继承旧 `xlchEnabled`**）；
 *   - `xlch.entryMultiplier = 旧 xlchEntryMultiplier ?? 旧共用倍率 ?? 10`；
 *   - 其余字段两变体都复制旧共用值，旧键缺失时写代码默认（与四川麻将种子一致）。
 * - **down**：旧共用 10 键从 `xzdd.*` 回填；`xlchEnabled` / `xlchEntryMultiplier`
 *   从 `xlch.*` 回填；删除 22 个新键。
 * - 写法照 `1796600000000-SplitGameConfig`：`normalizeDbJson`（mysql2 的 json 列
 *   可能返回字符串）、`INSERT IGNORE` 幂等（不覆盖运营已写入的新键）、
 *   新键 version = max(全表 MAX, 源行 version)（至少 1；迁移不保证全局 version 前进，
 *   发布流程重启/排空配置缓存）。
 * - 不 publish `config:changed`（启动迁移；发布重启缓存）。
 */

/** 旧共用场次/倍率/规则等 9 个字段（`game.levels.mahjong` 与两个 xlch 专属键单独处理）。 */
const OLD_SHARED_FIELDS = [
  'freeRoomEnabled',
  'goldRoomEnabled',
  'friendRoomEnabled',
  'freeBotFillEnabled',
  'goldBotFillEnabled',
  'entryMultiplier',
  'rakePercent',
  'sbrGoldEnabled',
  'rules',
] as const;

/** 缺键默认（xzdd 与 xlch 共用；enabled/entryMultiplier 单独处理）。 */
const SHARED_DEFAULTS: Readonly<Record<(typeof OLD_SHARED_FIELDS)[number], unknown>> = {
  freeRoomEnabled: false,
  goldRoomEnabled: false,
  friendRoomEnabled: false,
  freeBotFillEnabled: false,
  goldBotFillEnabled: false,
  entryMultiplier: 10,
  rakePercent: 0,
  sbrGoldEnabled: false,
  rules: DEFAULT_CHENGDU_RULES,
};

const OLD_KEYS: readonly string[] = [
  ...OLD_SHARED_FIELDS.map((field) => `game.mahjong.${field}`),
  'game.mahjong.xlchEnabled',
  'game.mahjong.xlchEntryMultiplier',
  'game.levels.mahjong',
];

const VARIANTS = ['xzdd', 'xlch'] as const;

const NEW_KEYS: readonly string[] = VARIANTS.flatMap((variant) => [
  `game.mahjong.${variant}.enabled`,
  ...OLD_SHARED_FIELDS.map((field) => `game.mahjong.${variant}.${field}`),
  `game.levels.mahjong.${variant}`,
]);

type SqlRow = { key: string; value: unknown; version: number };

/** mysql2 对 json 列可能返回字符串；统一还原成 JS 值后再 stringify 回写。 */
function normalizeDbJson(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

/** 从已读行里取值（先 normalizeDbJson）；缺行/值 null ⇒ fallback。 */
function readValue(
  byKey: ReadonlyMap<string, SqlRow>,
  key: string,
  fallback: unknown,
): unknown {
  const row = byKey.get(key);
  if (row === undefined) return fallback;
  return normalizeDbJson(row.value) ?? fallback;
}

/** 旧共用字段值（`game.mahjong.<field>`）；缺行 ⇒ 默认。 */
function readShared(
  byKey: ReadonlyMap<string, SqlRow>,
  field: (typeof OLD_SHARED_FIELDS)[number],
): unknown {
  return readValue(byKey, `game.mahjong.${field}`, SHARED_DEFAULTS[field]);
}

async function selectRows(
  queryRunner: QueryRunner,
  keys: readonly string[],
): Promise<Map<string, SqlRow>> {
  const placeholders = keys.map(() => '?').join(', ');
  const rows = (await queryRunner.query(
    `SELECT \`key\`, \`value\`, \`version\` FROM \`platform_config\` WHERE \`key\` IN (${placeholders})`,
    [...keys],
  )) as unknown as SqlRow[];
  return new Map(rows.map((row) => [row.key, row]));
}

async function globalMaxVersion(queryRunner: QueryRunner): Promise<number> {
  const maxRows = (await queryRunner.query(
    'SELECT MAX(`version`) AS maxVersion FROM `platform_config`',
  )) as Array<{ maxVersion: number | string | null }>;
  const rawMax = Number(maxRows[0]?.maxVersion ?? 0);
  return Number.isFinite(rawMax) ? Math.max(1, rawMax) : 1;
}

export class MahjongVariantConfigSplit1799000000000 implements MigrationInterface {
  name = 'MahjongVariantConfigSplit1799000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1) 旧 12 键现值（含行 version，用于 max(globalMax, sourceVersion)）
    const byKey = await selectRows(queryRunner, OLD_KEYS);
    // 2) 全表全局 MAX（至少 1）
    const globalMax = await globalMaxVersion(queryRunner);

    const sourceVersion = (oldKey: string): number =>
      Math.max(globalMax, Number(byKey.get(oldKey)?.version ?? 1));

    const sharedEntryMultiplier = readShared(byKey, 'entryMultiplier');
    const sharedLevels = readValue(byKey, 'game.levels.mahjong', MAHJONG_DEFAULT_LEVELS);
    // 旧 xlch 专属倍率优先；缺失/null 回退旧共用倍率（readShared 已兜底 10）
    const xlchEntryMultiplier = readValue(
      byKey,
      'game.mahjong.xlchEntryMultiplier',
      sharedEntryMultiplier,
    );

    const entries: Array<[key: string, value: unknown, version: number]> = [];
    for (const variant of VARIANTS) {
      // 3) 变体开关：xzdd 默认开、xlch 强制暗上线（不继承旧 xlchEnabled）
      entries.push([
        `game.mahjong.${variant}.enabled`,
        variant === 'xzdd',
        globalMax,
      ]);
      for (const field of OLD_SHARED_FIELDS) {
        const value =
          variant === 'xlch' && field === 'entryMultiplier'
            ? xlchEntryMultiplier
            : readShared(byKey, field);
        entries.push([
          `game.mahjong.${variant}.${field}`,
          value,
          sourceVersion(`game.mahjong.${field}`),
        ]);
      }
      entries.push([
        `game.levels.mahjong.${variant}`,
        sharedLevels,
        sourceVersion('game.levels.mahjong'),
      ]);
    }

    // 4) 一条多值 INSERT IGNORE（22 键同一版本面/审计面；逐键 22 条不做）
    const tuplePlaceholders = entries.map(() => '(?, ?, ?, NOW(3), ?)').join(', ');
    const params = entries.flatMap(([key, value, version]) => [
      key,
      JSON.stringify(value),
      version,
      'seed',
    ]);
    await queryRunner.query(
      'INSERT IGNORE INTO `platform_config` (`key`, `value`, `version`, `updated_at`, `updated_by`) VALUES ' +
        tuplePlaceholders,
      params,
    );

    // 5) 删除旧 12 键（保留 `game.mahjong.enabled` 域总闸）
    const oldPlaceholders = OLD_KEYS.map(() => '?').join(', ');
    await queryRunner.query(
      `DELETE FROM \`platform_config\` WHERE \`key\` IN (${oldPlaceholders})`,
      [...OLD_KEYS],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // 1) 新 22 键现值
    const byKey = await selectRows(queryRunner, NEW_KEYS);
    // 2) 全局 MAX ⇒ down 回填 version = globalMax + 1（回填行明确前进一格）
    const version = (await globalMaxVersion(queryRunner)) + 1;

    const xzddEntryMultiplier = readValue(
      byKey,
      'game.mahjong.xzdd.entryMultiplier',
      10,
    );

    const entries: Array<[key: string, value: unknown]> = [];
    for (const field of OLD_SHARED_FIELDS) {
      entries.push([
        `game.mahjong.${field}`,
        readValue(
          byKey,
          `game.mahjong.xzdd.${field}`,
          SHARED_DEFAULTS[field],
        ),
      ]);
    }
    entries.push([
      'game.levels.mahjong',
      readValue(byKey, 'game.levels.mahjong.xzdd', MAHJONG_DEFAULT_LEVELS),
    ]);
    entries.push([
      'game.mahjong.xlchEnabled',
      readValue(byKey, 'game.mahjong.xlch.enabled', false),
    ]);
    entries.push([
      'game.mahjong.xlchEntryMultiplier',
      readValue(
        byKey,
        'game.mahjong.xlch.entryMultiplier',
        xzddEntryMultiplier,
      ),
    ]);

    // 3) 一条 ODKU 回填 12 个旧键（已存在则覆盖 value/version/updated_*）
    const tuplePlaceholders = entries.map(() => '(?, ?, ?, NOW(3), ?)').join(', ');
    const params = entries.flatMap(([key, value]) => [
      key,
      JSON.stringify(value),
      version,
      'seed',
    ]);
    await queryRunner.query(
      'INSERT INTO `platform_config` (`key`, `value`, `version`, `updated_at`, `updated_by`) VALUES ' +
        tuplePlaceholders +
        ' ON DUPLICATE KEY UPDATE `value`=VALUES(`value`), `version`=VALUES(`version`), `updated_at`=NOW(3), `updated_by`=VALUES(`updated_by`)',
      params,
    );

    // 4) 删除 22 个新键
    const newPlaceholders = NEW_KEYS.map(() => '?').join(', ');
    await queryRunner.query(
      `DELETE FROM \`platform_config\` WHERE \`key\` IN (${newPlaceholders})`,
      [...NEW_KEYS],
    );
  }
}
