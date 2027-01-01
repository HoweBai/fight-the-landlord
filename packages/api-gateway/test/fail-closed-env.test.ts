/**
 * fail-closed env 严格解析（第十批：维护闸/端闸/注册闸同族口径）。
 *  - 未设/空串 ⇒ 关（不告警）；
 *  - trim + lowercase 后仅 1|true ⇒ 开；
 *  - 其它非空 ⇒ 关 + invalid（启动 warn，不回显原始值）。
 */
import { describe, expect, it } from 'vitest';
import {
  FAIL_CLOSED_WARN_INTERVAL_MS,
  parseFailClosedEnv,
} from '../src/auth/fail-closed-env';

describe('parseFailClosedEnv：严格真值解析（同第九批口径）', () => {
  it('未设/空串 ⇒ disabled 且非非法', () => {
    for (const raw of [undefined, null, '']) {
      expect(parseFailClosedEnv(raw), String(raw)).toEqual({ enabled: false, invalid: false });
    }
  });

  it('1/true（trim + 大小写归一）⇒ enabled', () => {
    for (const raw of ['1', 'true', 'TRUE', 'True', ' true ', '\ttrue\n']) {
      expect(parseFailClosedEnv(raw), raw).toEqual({ enabled: true, invalid: false });
    }
  });

  it('其它非空值 ⇒ disabled + invalid（白名单外一律拒绝）', () => {
    for (const raw of [' ', '0', 'false', 'FALSE', 'on', 'yes', '2', 'enabled', 't', 'secret-ish']) {
      expect(parseFailClosedEnv(raw), raw).toEqual({ enabled: false, invalid: true });
    }
  });

  it('限频窗口常数 = 5s', () => {
    expect(FAIL_CLOSED_WARN_INTERVAL_MS).toBe(5_000);
  });
});
