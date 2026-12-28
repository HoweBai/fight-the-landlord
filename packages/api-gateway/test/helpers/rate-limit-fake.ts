import { vi } from 'vitest';
import {
  ACQUIRE_WS_CONN_SLOT_LUA,
  HIT_SLIDING_WINDOW_LUA,
} from '../../src/http/rate-limit';

/**
 * **假 `EVAL` 的唯一实现**（2026-12-03 限流并发竞态修复）。
 *
 * 网关的 ZSET 限流桶从「三步命令」改为「单次 EVAL」后，所有状态化替身都要能执行
 * 这两段脚本。若各写一份，就会出现「同一个脚本、两套语义」——第二真源；语义一旦漂移，
 * 并发/阈值判据会一起变成空测。
 *
 * ⚠️ 三条纪律（与 room-service `test/helpers/fake-redis.ts#makeFakeEval` 同族）：
 *  1. **只认这两段脚本**（字面量比对）；别的脚本抛错，绝不返回看起来成功的假结果。
 *  2. **按脚本语义真执行**（真的清窗外、判定、记账、记 TTL），不是返回预设值。
 *  3. 新增脚本请同步扩展本文件。
 *
 * ⚠️ **它证不了 Redis 原子性**：JS 替身没有命令交错面。原子性落在真栈 conformance
 * （slice-20 的 3/1s 并发档）。
 */

export interface RateLimitFakeState {
  /** 键 → (member → score)；ZSET 的真状态。 */
  zsets: Map<string, Map<string, number>>;
  /** 键 → TTL 秒（`EXPIRE` 的真状态）。 */
  ttls: Map<string, number>;
}

export function makeFakeRateLimitEval(state: RateLimitFakeState) {
  return vi.fn(async (script: string, _numKeys: number, key: string, ...args: unknown[]) => {
    if (script === HIT_SLIDING_WINDOW_LUA) {
      const now = Number(args[0]);
      const windowMs = Number(args[1]);
      const max = Number(args[2]);
      const member = String(args[3]);
      const zset = state.zsets.get(key);
      if (zset) {
        for (const [m, score] of [...zset]) if (score <= now - windowMs) zset.delete(m);
      }
      if ((zset?.size ?? 0) >= max) return 1;
      const target = zset ?? new Map<string, number>();
      state.zsets.set(key, target);
      target.set(member, now);
      state.ttls.set(key, Math.ceil(windowMs / 1000));
      return 0;
    }
    if (script === ACQUIRE_WS_CONN_SLOT_LUA) {
      const now = Number(args[0]);
      const member = String(args[1]);
      const max = Number(args[2]);
      const ttl = Number(args[3]);
      const zset = state.zsets.get(key);
      if ((zset?.size ?? 0) >= max) return 0;
      const target = zset ?? new Map<string, number>();
      state.zsets.set(key, target);
      target.set(member, now);
      state.ttls.set(key, ttl);
      return 1;
    }
    throw new Error(
      'fake rate-limit eval 只实现了 HIT_SLIDING_WINDOW_LUA / ACQUIRE_WS_CONN_SLOT_LUA（新增脚本请同步扩展本替身）',
    );
  });
}
