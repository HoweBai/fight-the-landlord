import { createCounter } from '@fight-the-landlord/shared';

/**
 * 全站维护闸拒绝计数（2026-12-26 紧急止血）。
 *
 * 标签只分 `transport`（`http` | `ws`），不引入 path/userId 等高基数标签。
 * ⚠️ 显式 `ReturnType<typeof createCounter>`：避免 declaration emit TS2742（同 client-gate.metrics.ts）。
 */
export const maintenanceBlockedTotal: ReturnType<typeof createCounter> = createCounter(
  'maintenance_blocked_total',
  '全站维护闸拦截计数（按传输形态）',
  ['transport'],
);
