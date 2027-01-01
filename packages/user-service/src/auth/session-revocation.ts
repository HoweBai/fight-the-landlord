import type { Logger } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { normalizeSid } from './session-store';

/**
 * 跨服务会话撤销事件（S2 实时踢线）。
 *
 * 频道与载荷由 spec D6 钉死（网关 `SessionRevocationSubscriber` 持有同字面量，
 * 服务之间不互相 import，由两侧测试钉字符串一致）：
 *  - `session:revoked`
 *  - `{ userId, reason, version? }`：
 *    - `password_changed` / `password_reset` 携带 `revokeAllSessions` 返回的新版本，
 *      网关只踢 `ver < version` 的旧连接（避免误踢撤销后新登录的合法连接）；
 *    - `banned` 不携带版本，网关踢该用户在本实例的全部连接；
 *    - `logout`（第七批 + 第八批 sid）携带 `jti`（当前登出 access token 的 jti）与可选 `sid`
 *      （会话族标识；旧令牌无 sid），无 version；网关只踢该用户下 `jti` 精确匹配或
 *      `sid` 相等的本地连接（不影响其他设备/其他登录）；
 *    - `device_unbind`（第十二批）无 version/jti/sid；网关按其既有非 banned/logout 分支以
 *      `reason:'revoked'` 文案踢该 userId 本实例全部本地连接（只踢 WS，不吊销令牌）。
 *
 * 发布失败只 warn（已提交的 DB/令牌吊销不受影响），绝不抛出阻断业务动作。
 * pub/sub 为 at-most-once，无持久化/补投（残余登记于 spec §5）。
 */
export const SESSION_REVOKED_CHANNEL = 'session:revoked';
/** 事件时间戳 `at` 合法下限（epoch ms；拒绝秒级/0 误值导致网关误跳过全部踢线）。 */
export const REVOCATION_AT_MIN_MS = 1_000_000_000_000;

export type SessionRevocationReason = 'password_changed' | 'password_reset' | 'banned';

/** 事件 reason：既有三值 + `logout`（第七批：玩家主动登出按 access jti/sid 精准踢当前会话）。 */
export type SessionRevocationEventReason = SessionRevocationReason | 'logout' | 'device_unbind';

export interface SessionRevocationEvent {
  userId: string;
  reason: SessionRevocationEventReason;
  version?: number;
  jti?: string;
  sid?: string;
  /** 第十三批：banned / device_unbind 内部事件时间（epoch ms，发布前捕获；网关按 token iat 收敛迟到误踢）。 */
  at?: number;
}

async function publishEvent(
  redis: Pick<Redis, 'publish'>,
  payload: SessionRevocationEvent,
  logger: Pick<Logger, 'warn'>,
): Promise<void> {
  try {
    await redis.publish(SESSION_REVOKED_CHANNEL, JSON.stringify(payload));
  } catch (err) {
    logger.warn(
      `session revocation publish failed for userId=${payload.userId} (${payload.reason}): ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
  }
}

export async function publishSessionRevoked(
  redis: Pick<Redis, 'publish'>,
  userId: string,
  reason: SessionRevocationReason,
  logger: Pick<Logger, 'warn'>,
  version?: number,
  at?: number,
): Promise<void> {
  const payload: SessionRevocationEvent = {
    userId,
    reason,
    ...(typeof version === 'number' ? { version } : {}),
    ...(reason === 'banned' ? { at: typeof at === 'number' ? at : Date.now() } : {}),
  };
  await publishEvent(redis, payload, logger);
}

/**
 * 玩家登出事件（第七批 + 第八批 sid）：载荷 `{ userId, reason:'logout', jti, sid? }`（无 version）。
 * 网关按 `userId` +（`jti` 精确或 `sid` 相等）踢本地 WS；发布失败只 warn。
 */
export async function publishSessionLogout(
  redis: Pick<Redis, 'publish'>,
  userId: string,
  jti: string,
  logger: Pick<Logger, 'warn'>,
  sid?: string,
): Promise<void> {
  const familySid = normalizeSid(sid);
  const payload: SessionRevocationEvent = {
    userId,
    reason: 'logout',
    jti,
    ...(familySid ? { sid: familySid } : {}),
  };
  await publishEvent(redis, payload, logger);
}

/**
 * 设备解绑踢线事件（第十二批 + 第十三批 at）：载荷 `{ userId, reason:'device_unbind', at }`
 * （无 version/jti/sid；`at`=发布前捕获的 epoch ms）。网关按其既有非 banned/logout 分支发
 * `system.error {code:10004, message:'登录状态已失效，请重新登录', reason:'revoked'}`，并跳过
 * token `iat*1000 > at` 的解绑后新会话（迟到/重投误踢收敛）；发布失败只 warn（已提交的解绑不受影响）。
 * ⚠️ 只踢 WS，不吊销令牌/不递增版本（U4）；旧设备 7d 内首绑被 `risk:unbind` 标记拒绝（C8）。
 */
export async function publishDeviceUnbindKicked(
  redis: Pick<Redis, 'publish'>,
  userId: string,
  logger: Pick<Logger, 'warn'>,
  at: number = Date.now(),
): Promise<void> {
  await publishEvent(redis, { userId, reason: 'device_unbind', at }, logger);
}
