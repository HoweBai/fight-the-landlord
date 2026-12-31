import type { Logger } from '@nestjs/common';
import type { Redis } from 'ioredis';

/**
 * 跨服务会话撤销事件（S2 实时踢线）。
 *
 * 频道与载荷由 spec D6 钉死（网关 `SessionRevocationSubscriber` 持有同字面量，
 * 服务之间不互相 import，由两侧测试钉字符串一致）：
 *  - `session:revoked`
 *  - `{ userId, reason, version? }`：
 *    - `password_changed` / `password_reset` 携带 `revokeAllSessions` 返回的新版本，
 *      网关只踢 `ver < version` 的旧连接（避免误踢撤销后新登录的合法连接）；
 *    - `banned` 不携带版本，网关踢该用户在本实例的全部连接。
 *
 * 发布失败只 warn（已提交的 DB/令牌吊销不受影响），绝不抛出阻断业务动作。
 * pub/sub 为 at-most-once，无持久化/补投（残余登记于 spec §5）。
 */
export const SESSION_REVOKED_CHANNEL = 'session:revoked';

export type SessionRevocationReason = 'password_changed' | 'password_reset' | 'banned';

export interface SessionRevocationEvent {
  userId: string;
  reason: SessionRevocationReason;
  version?: number;
}

export async function publishSessionRevoked(
  redis: Pick<Redis, 'publish'>,
  userId: string,
  reason: SessionRevocationReason,
  logger: Pick<Logger, 'warn'>,
  version?: number,
): Promise<void> {
  const payload: SessionRevocationEvent = {
    userId,
    reason,
    ...(typeof version === 'number' ? { version } : {}),
  };
  try {
    await redis.publish(SESSION_REVOKED_CHANNEL, JSON.stringify(payload));
  } catch (err) {
    logger.warn(
      `session revocation publish failed for userId=${userId} (${reason}): ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
  }
}
