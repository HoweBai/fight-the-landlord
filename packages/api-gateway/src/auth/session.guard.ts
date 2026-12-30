import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';

/** §5.1 的白名单键形状。user-service 是写入方；网关只读。 */
export function sessionKey(jti: string): string {
  return `session:${jti}`;
}

/** 账号安全闭环：用户会话版本键（user-service 在 revokeAll 时 INCR；网关只读）。 */
export function sessionVersionKey(userId: string): string {
  return `session:user:${userId}:ver`;
}

function parseSessionVersion(raw: string | null): number {
  if (raw === null) return 0;
  if (!/^\d+$/.test(raw)) throw new Error('invalid session version');
  const n = Number(raw);
  if (!Number.isSafeInteger(n)) throw new Error('invalid session version');
  return n;
}

/**
 * api-gateway 自己的 Redis DI token（R30）。
 *
 * 与 `user-service` 的 `REDIS` **同名但各自一份** —— 两边都不跨包 import
 * Nest 代码，也不为它新建 workspace 包（R23）。
 */
export const REDIS = 'REDIS';

/** 令牌吊销的唯一查询点（R26）。Redis 故障必须上抛：宁可 503 也不放行已吊销的令牌。 */
@Injectable()
export class SessionGuard {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  /**
   * 白名单（jti） + 可选会话版本校验：
   *  - 不传 userId ⇒ 保持旧一参语义（只查白名单）；
   *  - 传 userId/ver ⇒ 再比对 `session:user:{userId}:ver`（缺键按 0；非法值/Redis 故障上抛
   *    ⇒ 调用方 503 fail-closed）。
   */
  async isActive(jti: string, userId?: string, ver?: number): Promise<boolean> {
    if ((await this.redis.exists(sessionKey(jti))) !== 1) return false;
    if (userId === undefined) return true;
    const raw = await this.redis.get(sessionVersionKey(userId));
    return parseSessionVersion(raw) === (ver ?? 0);
  }
}
