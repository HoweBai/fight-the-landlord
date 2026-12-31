import { Inject, Injectable, Logger } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import type { Redis } from 'ioredis';
import { DataSource } from 'typeorm';
import { ErrCode } from '@fight-the-landlord/protocol';
import { DomainError } from '../http/errors';
import { REDIS } from '../auth/token.service';
import {
  assertNotRateLimited,
  authLoginKey,
  authLoginLockKey,
  authReauthKey,
  authReauthLockKey,
  clearAuthFailures,
  recordAuthFailure,
} from '../auth/auth-rate-limit';
import {
  escapeRedisGlob,
  revokeAllSessions,
} from '../auth/session-store';
import { validatePasswordPolicy } from './password-policy';
import { publishSessionRevoked } from '../auth/session-revocation';

/** 锁定读取用户密码行（列名沿用 users 现有驼峰：passwordHash / mustChangePassword）。 */
export const USER_PASSWORD_LOCK_SQL =
  'SELECT id, phone, passwordHash, mustChangePassword FROM users WHERE id = ? FOR UPDATE';

/** 改密 CAS 更新：仅当哈希仍是刚校验过的旧哈希时写入（防并发覆盖）。 */
export const USER_PASSWORD_CAS_UPDATE_SQL =
  'UPDATE users SET passwordHash = ?, mustChangePassword = 0 WHERE id = ? AND passwordHash = ?';

/** 客服重置：写入新哈希并置首登强制改密。 */
export const USER_RESET_UPDATE_SQL =
  'UPDATE users SET passwordHash = ?, mustChangePassword = 1 WHERE id = ?';

/** 客服重置审计（非风控队列动作；复用 risk_actions；detail 不写密码/哈希/虚假撤销结果）。 */
export const PASSWORD_RESET_AUDIT_INSERT_SQL =
  "INSERT INTO risk_actions (user_id, action, actor, reason, review_id, detail) VALUES (?, 'password_reset', ?, NULL, NULL, ?)";

const UPSTREAM_MESSAGE = '服务暂时不可用，请稍后重试';

function affectedRowsOf(result: unknown): number {
  if (typeof result === 'object' && result !== null) {
    const r = result as { affectedRows?: unknown; 0?: { affectedRows?: unknown } };
    const direct = Number(r.affectedRows);
    if (Number.isFinite(direct)) return direct;
    const first = Number(r[0]?.affectedRows);
    if (Number.isFinite(first)) return first;
  }
  return 0;
}

interface PasswordRow {
  id: unknown;
  phone: unknown;
  passwordHash: unknown;
  mustChangePassword?: unknown;
}

/**
 * 玩家账号安全写面：改密（后续任务追加客服重置）。
 *
 * 关键安全设计（spec §3.2）：
 *  - 行锁事务内校验旧密码 + CAS 更新 + 提交前预撤销会话（失败回滚，密码不变）；
 *  - commit 后复核撤销（重试一次；失败只记录，预撤销已吊销旧会话）；
 *  - 限流复用再认证桶（锁检查/失败计数用已验签输入 userId，不先查库）；
 *  - Redis 限流读写故障 fail-open+warn（既有语义）；会话撤销/DB 故障包装 503。
 */
@Injectable()
export class AccountSecurityService {
  private readonly saltRounds = 10;
  private readonly logger = new Logger(AccountSecurityService.name);

  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(DataSource) private readonly dataSource: DataSource,
  ) {}

  async changePassword(
    userId: string,
    oldPassword: string,
    newPassword: string,
  ): Promise<{ relogin: true }> {
    if (typeof oldPassword !== 'string' || oldPassword.length === 0) {
      throw new DomainError(ErrCode.BAD_PARAM, '旧密码不能为空');
    }
    validatePasswordPolicy(newPassword, '新密码');
    await assertNotRateLimited(this.redis, authReauthLockKey(userId), 'change-password', this.logger);

    let newHash: string;
    try {
      newHash = await bcrypt.hash(newPassword, this.saltRounds);
    } catch (err) {
      this.logger.error(
        `changePassword hash failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      throw new DomainError(ErrCode.UPSTREAM_UNAVAILABLE, UPSTREAM_MESSAGE);
    }
    let outcome: { id: string; phone: string; version: number };
    try {
      outcome = await this.dataSource.transaction(async (manager) => {
        const rows = (await manager.query(USER_PASSWORD_LOCK_SQL, [userId])) as PasswordRow[];
        if (rows.length === 0) {
          throw new DomainError(ErrCode.USER_NOT_FOUND, '用户不存在');
        }
        const row = rows[0]!;
        // 规范 id/phone：后续 Redis 键/审计/清理唯一来源（不信任路径大小写）。
        const id = String(row.id);
        const phone = String(row.phone);
        const currentHash = String(row.passwordHash);
        if (!(await bcrypt.compare(oldPassword, currentHash))) {
          throw new DomainError(ErrCode.BAD_CREDENTIALS, '旧密码错误');
        }
        if (newPassword === oldPassword) {
          throw new DomainError(ErrCode.BAD_PARAM, '新密码不能与旧密码相同');
        }
        const updated = await manager.query(USER_PASSWORD_CAS_UPDATE_SQL, [newHash, id, currentHash]);
        if (affectedRowsOf(updated) !== 1) {
          throw new DomainError(ErrCode.UPSTREAM_UNAVAILABLE, '密码更新失败，请重试');
        }
        // 提交前预撤销：失败则事务回滚（密码不变）；成功则版本递增，阻断旧令牌/并发登录。
        const revoked = await revokeAllSessions(this.redis, id);
        return { id, phone, version: revoked.version };
      });
    } catch (err) {
      if (err instanceof DomainError) {
        if (err.code === ErrCode.BAD_CREDENTIALS) {
          await recordAuthFailure(
            this.redis,
            authReauthKey(userId),
            authReauthLockKey(userId),
            'change-password',
            this.logger,
          );
        }
        throw err;
      }
      this.logger.error(
        `changePassword failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      throw new DomainError(ErrCode.UPSTREAM_UNAVAILABLE, UPSTREAM_MESSAGE);
    }

    // 提交后发布实时踢线事件（失败只 warn，不阻断已提交的改密）。
    await publishSessionRevoked(
      this.redis,
      outcome.id,
      'password_changed',
      this.logger,
      outcome.version,
    );

    await clearAuthFailures(
      this.redis,
      authLoginKey(outcome.phone),
      authLoginLockKey(outcome.phone),
      'change-password',
      this.logger,
    );
    await clearAuthFailures(
      this.redis,
      authReauthKey(outcome.id),
      authReauthLockKey(outcome.id),
      'change-password',
      this.logger,
    );
    if (userId !== outcome.id) {
      await clearAuthFailures(
        this.redis,
        authReauthKey(userId),
        authReauthLockKey(userId),
        'change-password',
        this.logger,
      );
    }
    await this.revokeReauthTickets(outcome.id);
    if (userId !== outcome.id) await this.revokeReauthTickets(userId);
    return { relogin: true };
  }

  /**
   * 客服/管理面重置玩家密码：生成 12 位一次性初始密码（仅调用方返回一次），事务内锁定读、
   * 更新哈希 + mustChangePassword=1、写 `risk_actions(password_reset)`、提交前预撤销会话；
   * commit 后复核撤销、清失败桶/reauth 票据。不把密码/哈希写入日志或审计。
   */
  async resetPassword(userId: string, actor: string): Promise<{ password: string }> {
    let password = '';
    let outcome: { id: string; phone: string; version: number };
    try {
      outcome = await this.dataSource.transaction(async (manager) => {
        const rows = (await manager.query(USER_PASSWORD_LOCK_SQL, [userId])) as PasswordRow[];
        if (rows.length === 0) {
          throw new DomainError(ErrCode.USER_NOT_FOUND, '未找到该用户');
        }
        const row = rows[0]!;
        const id = String(row.id);
        const phone = String(row.phone);
        // 确认用户存在后再生成/哈希（避免对不存在 userId 白烧 bcrypt CPU）；bcrypt 失败也回滚。
        password = randomBytes(9).toString('base64url');
        const hash = await bcrypt.hash(password, this.saltRounds);
        await manager.query(USER_RESET_UPDATE_SQL, [hash, id]);
        await manager.query(PASSWORD_RESET_AUDIT_INSERT_SQL, [
          id,
          actor,
          JSON.stringify({ mustChangePassword: true }),
        ]);
        // 提交前预撤销：失败则回滚（密码/标志/审计均不变，不返回密码）。
        const revoked = await revokeAllSessions(this.redis, id);
        return { id, phone, version: revoked.version };
      });
    } catch (err) {
      if (err instanceof DomainError) throw err;
      this.logger.error(
        `resetPassword failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      throw new DomainError(ErrCode.UPSTREAM_UNAVAILABLE, UPSTREAM_MESSAGE);
    }
    // 提交后发布实时踢线事件（失败只 warn，不阻断已提交的重置）。
    await publishSessionRevoked(
      this.redis,
      outcome.id,
      'password_reset',
      this.logger,
      outcome.version,
    );
    await clearAuthFailures(
      this.redis,
      authLoginKey(outcome.phone),
      authLoginLockKey(outcome.phone),
      'password-reset',
      this.logger,
    );
    await clearAuthFailures(
      this.redis,
      authReauthKey(outcome.id),
      authReauthLockKey(outcome.id),
      'password-reset',
      this.logger,
    );
    if (userId !== outcome.id) {
      await clearAuthFailures(
        this.redis,
        authReauthKey(userId),
        authReauthLockKey(userId),
        'password-reset',
        this.logger,
      );
    }
    await this.revokeReauthTickets(outcome.id);
    if (userId !== outcome.id) await this.revokeReauthTickets(userId);
    return { password };
  }

  private async revokeReauthTickets(userId: string): Promise<void> {
    const pattern = `reauth:${escapeRedisGlob(userId)}:*`;
    try {
      let cursor = '0';
      do {
        const res = await this.redis.scan(cursor, 'MATCH', pattern, 'COUNT', '100');
        if (!Array.isArray(res)) break;
        cursor = String(res[0] ?? '0');
        const keys = Array.isArray(res[1]) ? res[1].map(String) : [];
        if (keys.length > 0) await this.redis.del(...keys);
      } while (cursor !== '0');
    } catch (err) {
      this.logger.warn(
        `reauth ticket cleanup failed for ${userId}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
