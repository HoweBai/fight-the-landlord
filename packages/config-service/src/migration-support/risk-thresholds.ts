/**
 * 风控阈值迁移回填的纯函数（第三批 T3/T4）。
 *
 * 目的：新增人数/变体阈值键时，先读取迁移时仍生效的父键值并种入子键，避免子键默认值
 * 永久遮蔽运营已调过的父级阈值（与运行时 getter 的回退链同口径）。
 */

export const DEFAULT_RISK_WIN_RATE = 0.8;
export const DEFAULT_RISK_MIN_GAMES = 100;

export interface ConfigRowLike {
  key: string;
  value: unknown;
}

function normalizeDbJson(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

function rowMap(rows: readonly ConfigRowLike[]): Map<string, unknown> {
  const map = new Map<string, unknown>();
  for (const row of rows) map.set(String(row.key), normalizeDbJson(row.value));
  return map;
}

function isValidWinRate(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0.5 &&
    value <= 1 &&
    Math.round(value * 100) / 100 === value
  );
}

function isValidMinGames(value: unknown): value is number {
  return (
    typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 100_000
  );
}

function resolveChain<T extends number>(
  map: ReadonlyMap<string, unknown>,
  keys: readonly string[],
  isValid: (value: unknown) => value is T,
  fallback: T,
): T {
  for (const key of keys) {
    if (!map.has(key)) continue;
    const value = map.get(key);
    return isValid(value) ? value : fallback;
  }
  return fallback;
}

export const DOUDIZHU_RISK_PARENT_KEYS: readonly string[] = [
  'game.doudizhu.risk.winRateThreshold',
  'game.doudizhu.risk.minGames',
  'risk.winRateThreshold',
  'risk.minGames',
];

export function resolveDoudizhuRiskSeed(rows: readonly ConfigRowLike[]): {
  winRateThreshold: number;
  minGames: number;
} {
  const map = rowMap(rows);
  return {
    winRateThreshold: resolveChain(
      map,
      ['game.doudizhu.risk.winRateThreshold', 'risk.winRateThreshold'],
      isValidWinRate,
      DEFAULT_RISK_WIN_RATE,
    ),
    minGames: resolveChain(
      map,
      ['game.doudizhu.risk.minGames', 'risk.minGames'],
      isValidMinGames,
      DEFAULT_RISK_MIN_GAMES,
    ),
  };
}

export const MAHJONG_RISK_VARIANTS: readonly string[] = [
  'xzdd',
  'xlch',
  'xzdd_hz',
  'xlch_hz',
  'tdh',
  'sx',
  'ermj',
];

export const MAHJONG_RISK_PARENT_KEYS: readonly string[] = [
  'game.mahjong.risk.player2.winRateThreshold',
  'game.mahjong.risk.player2.minGames',
  'game.mahjong.risk.player4.winRateThreshold',
  'game.mahjong.risk.player4.minGames',
  'game.mahjong.risk.winRateThreshold',
  'game.mahjong.risk.minGames',
  'game.doudizhu.risk.winRateThreshold',
  'game.doudizhu.risk.minGames',
  'risk.winRateThreshold',
  'risk.minGames',
];

/**
 * 变体回填取值链：xzdd/xlch/xzdd_hz/xlch_hz/sx/tdh 取 player4 链（tdh 2/4 共用，按 4 人主场景），
 * ermj 取 player2 链；每层「键存在且非法 ⇒ 默认，不再回退」。
 */
export function resolveMahjongVariantRiskSeeds(
  rows: readonly ConfigRowLike[],
): Array<[string, number]> {
  const map = rowMap(rows);
  const out: Array<[string, number]> = [];
  for (const variant of MAHJONG_RISK_VARIANTS) {
    const n = variant === 'ermj' ? 2 : 4;
    const winRate = resolveChain(
      map,
      [
        `game.mahjong.risk.player${n}.winRateThreshold`,
        'game.mahjong.risk.winRateThreshold',
        'game.doudizhu.risk.winRateThreshold',
        'risk.winRateThreshold',
      ],
      isValidWinRate,
      DEFAULT_RISK_WIN_RATE,
    );
    const minGames = resolveChain(
      map,
      [
        `game.mahjong.risk.player${n}.minGames`,
        'game.mahjong.risk.minGames',
        'game.doudizhu.risk.minGames',
        'risk.minGames',
      ],
      isValidMinGames,
      DEFAULT_RISK_MIN_GAMES,
    );
    out.push([`game.mahjong.risk.${variant}.winRateThreshold`, winRate]);
    out.push([`game.mahjong.risk.${variant}.minGames`, minGames]);
  }
  return out;
}
