/** 服务端 `GET /api/players/:userId/mahjong-stats` 的 data 形状（三字段白名单）。 */
export interface PlayerMahjongStats {
  games: number;
  wins: number;
  maxFan: number | null;
}
/** 信息卡战绩区 UI 状态。 */
export type SeatStatsState =
  | { status: 'loading' }
  | ({ status: 'ok' } & PlayerMahjongStats)
  | { status: 'error' };

export function formatWinRate(games: number, wins: number): string {
  if (!Number.isFinite(games) || !Number.isFinite(wins) || games <= 0) return '—';
  return `${Math.round((wins / games) * 100)}%`;
}
export function formatStatsGames(games: number): string {
  if (!Number.isFinite(games) || games < 0) return '—';
  return Math.round(games).toLocaleString('en-US');
}
export function formatMaxFan(maxFan: number | null): string {
  if (maxFan === null || !Number.isFinite(maxFan)) return '—';
  return String(maxFan);
}
