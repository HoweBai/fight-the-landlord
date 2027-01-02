import { Inject, Injectable, Logger, Optional, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { Redis } from 'ioredis';
import { runWithTrace } from '@fight-the-landlord/shared';
import { ProxyGateway } from './proxy.gateway';
import { REVOCATION_AT_MIN_MS } from './session-revocation.constants';

export { REVOCATION_AT_MIN_MS } from './session-revocation.constants';

/**
 * 玩家会话撤销事件订阅（S2 实时踢线）。
 *
 * 频道与载荷由 spec D6/D7/D8 钉死（user-service 持有同字面量，服务之间不互相 import）：
 *  - channel: `session:revoked`
 *  - payload: `{ userId, reason: 'password_changed' | 'password_reset' | 'banned', version? }`
 *    或登出 `{ userId, reason: 'logout', jti: '<access jti>', sid? }`（无 version；新令牌带会话族 sid，
 *    网关按 userId +（sid 相等或 jti 精确）踢本地 WS；旧事件无 sid 回退 jti）；
 *    或设备解绑 `{ userId, reason: 'device_unbind' }`（第十二批；无 version/jti/sid，网关按 revoked
 *    文案踢该 userId 本实例全部本地连接）；第十三批：`banned` / `device_unbind` 可带可选 `at`
 *    （epoch ms ≥ 1e12，发布前捕获；网关按连接 JWT `iat` 跳过 `iat*1000 > at` 的新会话，缺省全踢；
 *    `logout` / `password_changed` / `password_reset` 带 `at` 视为 malformed）
 *
 * ⚠️ **独立 Redis 连接**：共享 `REDIS` provider 被 SessionGuard/限流/WS 名额共用，
 * 向它 subscribe 会进入订阅模式、使鉴权/限流命令失败（config-cache 既有警告）。
 * 本文件不 import/不注入共享 `REDIS`；默认 `new Redis(...)`（可用注入 factory 供测试）。
 *
 * 失败语义：pub/sub 为 at-most-once（断线/丢消息不补投），订阅失败/断线只 warn；
 * `ready` 时幂等重订（ioredis 5.8.2 握手竞态加固，同 config-cache）；关停闸拦迟到消息。
 */
export const SESSION_REVOKED_CHANNEL = 'session:revoked';
export const SESSION_REVOCATION_REDIS_FACTORY = 'SESSION_REVOCATION_REDIS_FACTORY';

export type SessionRevocationReason =
  | 'password_changed'
  | 'password_reset'
  | 'banned'
  | 'logout'
  | 'device_unbind';

export interface SessionRevocationEvent {
  userId: string;
  reason: SessionRevocationReason;
  version?: number;
  jti?: string;
  sid?: string;
  /** 第十三批：banned/device_unbind 内部事件时间（epoch ms；网关按 token iat 收敛迟到误踢）。 */
  at?: number;
}

export function parseSessionRevocationEvent(raw: string): SessionRevocationEvent | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  const p = parsed as {
    userId?: unknown;
    reason?: unknown;
    version?: unknown;
    jti?: unknown;
    sid?: unknown;
    at?: unknown;
  };
  if (typeof p.userId !== 'string' || p.userId.length === 0) return null;
  const reason = p.reason;
  if (
    reason !== 'password_changed' &&
    reason !== 'password_reset' &&
    reason !== 'banned' &&
    reason !== 'logout' &&
    reason !== 'device_unbind'
  ) {
    return null;
  }
  if (
    p.version !== undefined &&
    (typeof p.version !== 'number' || !Number.isSafeInteger(p.version) || p.version < 0)
  ) {
    return null;
  }
  if (
    p.at !== undefined &&
    (typeof p.at !== 'number' || !Number.isSafeInteger(p.at) || p.at < REVOCATION_AT_MIN_MS)
  ) {
    return null;
  }
  if (reason === 'device_unbind') {
    // 无 version/jti/sid：任一出现即 malformed；可选 at（第十三批）。
    if (p.version !== undefined || p.jti !== undefined || p.sid !== undefined) return null;
    return {
      userId: p.userId,
      reason: 'device_unbind',
      ...(p.at !== undefined ? { at: p.at } : {}),
    };
  }
  if (reason === 'logout') {
    if (typeof p.jti !== 'string' || p.jti.length === 0) return null;
    if (p.version !== undefined || p.at !== undefined) return null;
    if (p.sid !== undefined && (typeof p.sid !== 'string' || p.sid.length === 0)) return null;
    return {
      userId: p.userId,
      reason: 'logout',
      jti: p.jti,
      ...(p.sid !== undefined ? { sid: p.sid } : {}),
    };
  }
  if (p.jti !== undefined || p.sid !== undefined) return null;
  // at 仅 banned 允许（password_changed/password_reset 带 at ⇒ malformed）。
  if (p.at !== undefined && reason !== 'banned') return null;
  return {
    userId: p.userId,
    reason,
    ...(p.version !== undefined ? { version: p.version } : {}),
    ...(p.at !== undefined ? { at: p.at } : {}),
  };
}

@Injectable()
export class SessionRevocationSubscriber implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(SessionRevocationSubscriber.name);
  private subscriber: Redis | null = null;
  private shuttingDown = false;

  constructor(
    private readonly proxy: ProxyGateway,
    @Optional()
    @Inject(SESSION_REVOCATION_REDIS_FACTORY)
    private readonly redisFactory?: () => Redis,
  ) {}

  onModuleInit(): void {
    this.startSubscription();
  }

  onApplicationShutdown(): void {
    this.shuttingDown = true;
    const subscriber = this.subscriber;
    this.subscriber = null;
    if (subscriber) {
      try {
        // 订阅连接无需 flush 的命令；同步关闭避免 quit 在断线时挂起。
        subscriber.disconnect();
      } catch {
        // 尽力清理
      }
    }
  }

  private startSubscription(): void {
    const subscriber = this.redisFactory
      ? this.redisFactory()
      : new Redis(process.env.REDIS_URL || 'redis://localhost:6379');
    this.subscriber = subscriber;
    runWithTrace({ traceId: null, source: 'internal' }, () => {
      subscriber.on('error', (err: Error) =>
        runWithTrace({ traceId: null, source: 'internal' }, () =>
          this.logger.error(`Redis subscriber error: ${err.message}`),
        ),
      );
      subscriber.on('message', (channel: string, message: string) =>
        runWithTrace({ traceId: null, source: 'internal' }, () =>
          this.handleMessage(channel, message),
        ),
      );
      subscriber.on('ready', () => {
        void subscriber.subscribe(SESSION_REVOKED_CHANNEL).catch((err: unknown) => {
          const reason = err instanceof Error ? err.message : String(err);
          this.logger.warn(`resubscribe ${SESSION_REVOKED_CHANNEL} failed: ${reason}`);
        });
      });
      void subscriber
        .subscribe(SESSION_REVOKED_CHANNEL)
        .then(() => this.logger.log(`Subscribed to ${SESSION_REVOKED_CHANNEL}`))
        .catch((err: unknown) => {
          const reason = err instanceof Error ? err.message : String(err);
          this.logger.warn(`subscribe ${SESSION_REVOKED_CHANNEL} failed: ${reason}`);
        });
    });
  }

  private handleMessage(channel: string, raw: string): void {
    if (this.shuttingDown) return;
    if (channel !== SESSION_REVOKED_CHANNEL) return;
    const event = parseSessionRevocationEvent(raw);
    if (!event) {
      this.logger.warn('Ignoring malformed session revocation message');
      return;
    }
    try {
      this.proxy.kickUserForRevocation(event);
    } catch (err) {
      this.logger.error(
        `session revocation kick failed for userId=${event.userId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }
}
