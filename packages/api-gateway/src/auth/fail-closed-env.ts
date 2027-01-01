/**
 * fail-closed break-glass 环境变量严格解析（第十批抽取；第九批 site-gate 同口径）。
 *  - `undefined` / `null` / `''` ⇒ 未设（关，不告警）；
 *  - trim + lowercase 后恰为 `'1'` 或 `'true'` ⇒ 开；
 *  - 其余任何非空值（含纯空白 / `'0'` / `'false'` / `'on'` / `'yes'` / `'2'`）⇒
 *    关 + `invalid: true`（启动 warn，不回显原始值）。
 */
export const FAIL_CLOSED_WARN_INTERVAL_MS = 5_000;

export interface FailClosedEnvParse {
  enabled: boolean;
  invalid: boolean;
}

export function parseFailClosedEnv(raw: string | undefined | null): FailClosedEnvParse {
  if (raw === undefined || raw === null || raw === '') {
    return { enabled: false, invalid: false };
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === '1' || normalized === 'true') {
    return { enabled: true, invalid: false };
  }
  return { enabled: false, invalid: true };
}
