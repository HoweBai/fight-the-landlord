/**
 * C3 资金异常阈值默认值单一来源（第三批 T5）。
 * 无依赖模块：config-cache 校验回落与 fund-scan 派生常量共用，避免双份数值漂移/模块环。
 */
export const FUND_DEFAULTS = {
  sameDeviceMinGames: 3,
  window7dDays: 7,
  pairMinGames: 5,
  pairWinRateThreshold: 0.8,
  pairMinNetWin: 1000,
  pairFrequencyMinGames: 10,
  scanWindowHours: 26,
  rakeMinGames: 20,
  rakeMinAmount: 5000,
  opsWindowHours: 27,
} as const;
