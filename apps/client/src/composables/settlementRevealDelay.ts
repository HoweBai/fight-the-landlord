/** 终局结算延迟展示时长（生产默认值；用户裁决 2000ms）。 */
export const SETTLEMENT_REVEAL_DELAY_MS = 2000;
/** 二人斗地主终局亮牌停留（2026-12-17 用户裁决；比默认多 1s，可点「立即结算」跳过）。 */
export const SETTLEMENT_REVEAL_TWO_PLAYER_DELAY_MS = 3000;

let delayMs = SETTLEMENT_REVEAL_DELAY_MS;
let twoPlayerDelayMs = SETTLEMENT_REVEAL_TWO_PLAYER_DELAY_MS;

export function getSettlementRevealDelayMs(twoPlayer = false): number {
  return twoPlayer ? twoPlayerDelayMs : delayMs;
}

/** 仅供测试：覆写延迟（0 = 立即揭示）。有限、非负；同时作用于两档。 */
export function __setSettlementRevealDelayForTest(ms: number): void {
  if (!Number.isFinite(ms) || ms < 0) {
    throw new Error(`settlement reveal delay must be finite and >= 0 (got ${ms})`);
  }
  delayMs = ms;
  twoPlayerDelayMs = ms;
}

/** 仅供测试：恢复生产默认值。 */
export function __resetSettlementRevealDelayForTest(): void {
  delayMs = SETTLEMENT_REVEAL_DELAY_MS;
  twoPlayerDelayMs = SETTLEMENT_REVEAL_TWO_PLAYER_DELAY_MS;
}
