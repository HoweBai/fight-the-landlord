import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { REDIS } from './session.guard';

/**
 * 管理令牌会话校验（S1 管理令牌吊销；网关只读）。
 *
 * 与 config-service `admin-session-store.ts` 的键字符串必须逐字一致（服务间不互相
 * import，由两侧测试钉住）：
 *  - `admin:session:{jti}`       值为 JSON `{"sub":"<adminId>","role":"<role>"}`（TTL 7200）
 *  - `admin:user:{adminId}:ver`  管理员令牌版本（整数，缺省 0，无 TTL；撤销时 INCR）
 *
 * fail-closed：Redis 故障/版本值非法/会话 JSON 损坏一律上抛（中间件翻 503/10007）；
 * 键缺失或 sub/role/版本不匹配返回 false（中间件 401/10005）。
 */
export function adminSessionKey(jti: string): string {
  return `admin:session:${jti}`;
}

export function adminVersionKey(adminId: string): string {
  return `admin:user:${adminId}:ver`;
}

export function parseAdminVersion(raw: string | null): number {
  if (raw === null) return 0;
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) {
    throw new Error('invalid admin version');
  }
  const n = Number(raw);
  if (!Number.isSafeInteger(n)) throw new Error('invalid admin version');
  return n;
}

@Injectable()
export class AdminSessionGuard {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async isActive(jti: string, adminId: string, role: string, ver: number): Promise<boolean> {
    const [rawSession, rawVer] = await Promise.all([
      this.redis.get(adminSessionKey(jti)),
      this.redis.get(adminVersionKey(adminId)),
    ]);
    const currentVer = parseAdminVersion(rawVer);
    if (currentVer !== ver) return false;
    if (rawSession === null) return false;
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawSession);
    } catch {
      throw new Error('invalid admin session');
    }
    if (typeof parsed !== 'object' || parsed === null) {
      throw new Error('invalid admin session');
    }
    const { sub, role: storedRole } = parsed as { sub?: unknown; role?: unknown };
    if (typeof sub !== 'string' || typeof storedRole !== 'string') {
      throw new Error('invalid admin session');
    }
    return sub === adminId && storedRole === role;
  }
}
