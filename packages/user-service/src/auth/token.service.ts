import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'crypto';
import type { Redis } from 'ioredis';
import { ErrCode } from '@fight-the-landlord/protocol';
import { DomainError } from '../http/errors';
import {
  SESSION_INDEX_TTL_SECONDS,
  normalizeSid,
  parseSessionSid,
  readSessionVersion,
  revokeAllSessions,
  revokeSessionFamily,
  sessionIndexKey,
  sessionKey,
  type RevokeSessionFamilyResult,
} from './session-store';

export { sessionKey } from './session-store';

/** §5.1：access 2 小时 / refresh 7 天。 */
export const ACCESS_TOKEN_TTL_SECONDS = 2 * 60 * 60;
export const REFRESH_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60;

export type TokenType = 'access' | 'refresh';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

export interface TokenClaims {
  sub: string;
  phone: string;
  jti: string;
  typ: TokenType;
  iat: number;
  exp: number;
  /** 签发时的会话版本（旧令牌缺省按 0）；revokeAll 后递增，旧版本令牌失效。 */
  ver?: number;
  /** 登录会话族标识：同一次登录及其 rotate 派生令牌共享；旧令牌缺省无 sid。 */
  sid?: string;
  /** 强制首次登录改密（客服重置后的临时密码会话）；仅在 true 时写入载荷。 */
  mcp?: boolean;
}

export const REDIS = 'REDIS';

const UPSTREAM_MESSAGE = '服务暂时不可用，请稍后重试';

function upstreamError(): DomainError {
  return new DomainError(ErrCode.UPSTREAM_UNAVAILABLE, UPSTREAM_MESSAGE);
}

/**
 * 令牌的签发、校验、轮换与吊销（§5.1 + 账号安全闭环 + 第八批会话族 sid）。
 *
 * 两张令牌**都**写入 `session:{jti}`（TTL = 该令牌的剩余有效期），值为会话族 `sid`
 * （旧存量值 `'1'` 视为无 sid），因此都可被吊销。
 * 同时写入用户索引 `session:user:{userId}`（SET，TTL 7d）并在载荷写入 `ver`；
 * `revokeAll()` 用原子 Lua 删除索引内全部 jti 并递增版本；
 * `revokeFamily()` 按 sid 删除同族全部 jti（含 rotate 遗留旧 access）。
 *
 * 所有 Redis 故障统一抛 `DomainError(UPSTREAM_UNAVAILABLE)`（503/10007），
 * 避免从 controller 冒泡成笼统的 400。
 */
@Injectable()
export class TokenService {
  constructor(
    private readonly jwt: JwtService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  async currentVersion(userId: string): Promise<number> {
    try {
      return await readSessionVersion(this.redis, userId);
    } catch {
      throw upstreamError();
    }
  }

  /**
   * 签发一对令牌。`expectedVersion` 由调用方（登录快照 / rotate 的旧令牌版本）显式传入，
   * 避免“读到旧用户行但用了新版本”的竞态；缺省时现读当前版本（新用户注册等）。
   * 新登录生成新的会话族 `sid`，access/refresh 共用。
   */
  async issuePair(
    user: { id: string; phone: string; mustChangePassword?: boolean },
    expectedVersion?: number,
  ): Promise<TokenPair> {
    const ver = expectedVersion ?? (await this.currentVersion(user.id));
    const pair = await this.issuePairAtVersion(user, ver, randomUUID());
    return pair;
  }

  private async issuePairAtVersion(
    user: { id: string; phone: string; mustChangePassword?: boolean },
    ver: number,
    sid?: string,
  ): Promise<TokenPair> {
    const familySid = normalizeSid(sid);
    const access = this.sign(user, 'access', ACCESS_TOKEN_TTL_SECONDS, ver, familySid);
    const refresh = this.sign(user, 'refresh', REFRESH_TOKEN_TTL_SECONDS, ver, familySid);
    const sessionValue = familySid ?? '1';
    try {
      await Promise.all([
        this.redis.set(sessionKey(access.jti), sessionValue, 'EX', ACCESS_TOKEN_TTL_SECONDS),
        this.redis.set(sessionKey(refresh.jti), sessionValue, 'EX', REFRESH_TOKEN_TTL_SECONDS),
        this.redis.sadd(sessionIndexKey(user.id), access.jti, refresh.jti),
        this.redis.expire(sessionIndexKey(user.id), SESSION_INDEX_TTL_SECONDS),
      ]);
    } catch {
      throw upstreamError();
    }
    return { accessToken: access.token, refreshToken: refresh.token };
  }

  /** 校验签名与 `typ`。失败一律 `DomainError`（调用方翻成契约错误码）。 */
  verify(token: string, typ: TokenType): TokenClaims {
    let claims: TokenClaims;
    try {
      claims = this.jwt.verify(token) as TokenClaims;
    } catch (err) {
      const name = (err as { name?: string })?.name ?? '';
      throw new DomainError(
        name === 'TokenExpiredError' ? ErrCode.TOKEN_EXPIRED : ErrCode.TOKEN_INVALID,
        'Invalid or expired token',
      );
    }
    if (claims?.typ !== typ) {
      throw new DomainError(ErrCode.TOKEN_INVALID, `token typ must be "${typ}"`);
    }
    if (!claims.sub || !claims.jti) {
      throw new DomainError(ErrCode.TOKEN_INVALID, 'token is missing sub or jti');
    }
    return claims;
  }

  /**
   * 轮换（§5.1）：旧 refresh token 立即失效，返回新的一对。
   * 旧 jti 不在白名单 / 已过期 / typ 不对 / 版本不匹配 → `ok: false`。
   *
   * ⚠️ 占用旧 jti 必须是**原子**的：`DEL` 的返回值是「我删掉了几个」，谁拿到 `1`
   * 谁才是唯一赢家。版本复核（DEL 前、DEL 后、签发后）防止与 `revokeAll` 竞态时
   * 签发“新版本死令牌”或“旧版本复活令牌”；签发使用旧令牌的 `claims.ver`，不重读版本。
   */
  async rotate(
    refreshToken: string,
  ): Promise<{ ok: true; userId: string; pair: TokenPair } | { ok: false; code: ErrCode }> {
    let claims: TokenClaims;
    try {
      claims = this.verify(refreshToken, 'refresh');
    } catch (err) {
      return { ok: false, code: err instanceof DomainError ? err.code : ErrCode.TOKEN_INVALID };
    }
    const expectedVer = claims.ver ?? 0;
    if ((await this.safeVersion(claims.sub)) !== expectedVer) {
      await this.cleanupClaims(claims);
      return { ok: false, code: ErrCode.TOKEN_EXPIRED };
    }

    let claimed: number;
    try {
      claimed = await this.redis.del(sessionKey(claims.jti));
    } catch {
      throw upstreamError();
    }
    if (claimed !== 1) return { ok: false, code: ErrCode.TOKEN_EXPIRED };
    // 旧 refresh jti 已占用：先移出索引（best-effort：白名单已删，残留成员会被 revokeAll 忽略）
    try {
      await this.redis.srem(sessionIndexKey(claims.sub), claims.jti);
    } catch {
      // 索引清理失败不影响已占用事实。
    }
    if ((await this.safeVersion(claims.sub)) !== expectedVer) {
      return { ok: false, code: ErrCode.TOKEN_EXPIRED };
    }

    const pair = await this.issuePairAtVersion(
      { id: claims.sub, phone: claims.phone, mustChangePassword: claims.mcp === true },
      expectedVer,
      normalizeSid(claims.sid),
    );
    if ((await this.safeVersion(claims.sub)) !== expectedVer) {
      await this.cleanupNewPair(claims.sub, pair);
      return { ok: false, code: ErrCode.TOKEN_EXPIRED };
    }
    return { ok: true, userId: claims.sub, pair };
  }

  async revoke(jti: string, userId?: string): Promise<void> {
    try {
      await this.redis.del(sessionKey(jti));
    } catch {
      throw upstreamError();
    }
    if (userId) {
      try {
        await this.redis.srem(sessionIndexKey(userId), jti);
      } catch {
        // 白名单已删；索引成员残留由 revokeAll/TTL 清理，不把已吊销报成失败。
      }
    }
  }

  async revokeAll(userId: string): Promise<{ removed: number; version: number }> {
    try {
      return await revokeAllSessions(this.redis, userId);
    } catch {
      throw upstreamError();
    }
  }

  /** 读取当前 access 会话形态：缺键/legacy('1')/带 sid；Redis 错误 ⇒ 503。 */
  async sessionState(jti: string): Promise<{ present: boolean; sid?: string }> {
    let raw: string | null;
    try {
      raw = await this.redis.get(sessionKey(jti));
    } catch {
      throw upstreamError();
    }
    if (raw == null) return { present: false };
    const sid = parseSessionSid(raw);
    return sid ? { present: true, sid } : { present: true };
  }

  /** 撤销会话族（含当前 access/refresh 显式删除）；返回计数；Redis/响应异常 ⇒ 503。 */
  async revokeFamily(
    accessJti: string,
    refreshJti: string | undefined,
    userId: string,
    sid: string,
  ): Promise<RevokeSessionFamilyResult> {
    try {
      return await revokeSessionFamily(this.redis, userId, sid, accessJti, refreshJti);
    } catch {
      throw upstreamError();
    }
  }

  async isActive(jti: string): Promise<boolean> {
    return (await this.redis.exists(sessionKey(jti))) === 1;
  }

  private async safeVersion(userId: string): Promise<number> {
    try {
      return await readSessionVersion(this.redis, userId);
    } catch {
      throw upstreamError();
    }
  }

  private async cleanupClaims(claims: TokenClaims): Promise<void> {
    try {
      await this.redis.del(sessionKey(claims.jti));
      await this.redis.srem(sessionIndexKey(claims.sub), claims.jti);
    } catch {
      // 版本已失配 ⇒ 令牌必被网关拒绝；清理失败只留待 TTL。
    }
  }

  private async cleanupNewPair(userId: string, pair: TokenPair): Promise<void> {
    try {
      const access = this.verify(pair.accessToken, 'access');
      const refresh = this.verify(pair.refreshToken, 'refresh');
      await this.redis.del(sessionKey(access.jti), sessionKey(refresh.jti));
      await this.redis.srem(sessionIndexKey(userId), access.jti, refresh.jti);
    } catch {
      // 新令牌版本已落后 ⇒ 网关拒绝；清理失败只留待 TTL。
    }
  }

  private sign(
    user: { id: string; phone: string; mustChangePassword?: boolean },
    typ: TokenType,
    ttl: number,
    ver: number,
    sid?: string,
  ) {
    const jti = randomUUID();
    const familySid = normalizeSid(sid);
    const payload: Record<string, unknown> = {
      sub: user.id,
      phone: user.phone,
      jti,
      typ,
      ver,
      ...(familySid ? { sid: familySid } : {}),
    };
    if (user.mustChangePassword === true) payload.mcp = true;
    const token = this.jwt.sign(payload, { expiresIn: ttl });
    return { token, jti };
  }
}
