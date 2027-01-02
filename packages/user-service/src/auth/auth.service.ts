import { Inject, Injectable, Logger } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { randomUUID, createHash } from 'crypto';
import type { Redis } from 'ioredis';
import { ErrCode, isAvatarPresetId, normalizeAvatarId, type AvatarPresetId } from '@fight-the-landlord/protocol';
import { UsersRepository } from '../users/users.repository';
import { userRegistrationsTotal, userRegistrationFailuresTotal } from '../metrics/player.metrics';
import { RegisterDto, LoginDto } from '../users/users.dto';
import { validatePasswordPolicy } from '../users/password-policy';
import { TokenService, type TokenPair, REDIS } from './token.service';
import { DomainError } from '../http/errors';
import {
  assertNotRateLimited,
  authLoginKey,
  authLoginLockKey,
  authReauthKey,
  authReauthLockKey,
  clearAuthFailures,
  recordAuthFailure,
} from './auth-rate-limit';
import { ConfigCacheService } from '../config/config-cache.service';
import { DeviceBindingsService } from '../risk/device-bindings.service';
import { normalizeSid } from './session-store';
import { publishSessionLogout } from './session-revocation';
import {
  COMPARE_AND_DELETE_LUA,
  acquirePendingRegistration,
  clearPendingUserId,
  freezePendingGrant,
} from './registration-pending';
// ⚠️ **值导入**（DI 陷阱纪律）：上面两个类型同理 —— 类型导入会被擦除 ⇒ 真容器解析
// 构造参数时只见 undefined、启动即崩（单测直接 new、tsc 都看不见）。
import { CurrencyClient, CurrencyServiceError, TRANSPORT_FAILURE_MESSAGE } from '../currency/currency.client';

export interface AuthResult extends TokenPair {
  user: {
    id: string;
    phone: string;
    nickname: string | null;
    mustChangePassword: boolean;
    avatar: AvatarPresetId | null;
  };
}

function mustChangeOf(value: unknown): boolean {
  return value === true || Number(value) === 1;
}

/** reauth 一次性票据的 Redis key 拼法（唯一入口，勿在别处拼字符串）。 */
export const REAUTH_KEY_PREFIX = 'reauth:';
/** reauth 票据 TTL：5 分钟（一次提现申请的窗口）。 */
export const REAUTH_TTL_SECONDS = 300;

export {
  AUTH_FAIL_WINDOW_MS,
  AUTH_FAIL_THRESHOLD,
  AUTH_LOCK_BASE_MS,
  AUTH_LOCK_MAX_MS,
  AUTH_RATE_LIMIT_MESSAGE,
  RECORD_AUTH_FAILURE_LUA,
  authLoginKey,
  authLoginLockKey,
  authReauthKey,
  authReauthLockKey,
} from './auth-rate-limit';

@Injectable()
export class AuthService {
  private readonly saltRounds = 10;
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly usersRepo: UsersRepository,
    private readonly tokens: TokenService,
    private readonly configCache: ConfigCacheService,
    private readonly currencyClient: CurrencyClient,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly deviceBindings: DeviceBindingsService,
  ) {}

  /**
   * 设备绑定闸（设备绑定片；总开关第 49 键默认关）：
   * 开关关 ⇒ 一步不进绑定服务（零行为变化）；开关开 ⇒ 委托 `DeviceBindingsService`
   * （无 deviceId 放行不绑 / 无绑定行静默首绑 / 不一致抛 `11005`）。
   */
  private async enforceDeviceBinding(userId: string, deviceId: string | undefined): Promise<void> {
    if (!this.configCache.deviceBindingEnabled()) return;
    await this.deviceBindings.checkOrBind(userId, deviceId);
  }

  /**
   * 注册（货币片 T6：接入规格 §2.7 / 设计 §4.4 的**先货币后落库**时序）。
   *
   * 1. 校验 / 重复预检（既有逻辑）；`userId` 从手机号 pending 记录取得（第十二/十三批；既有生成点
   *    **提前**到发币之前 —— 它是幂等锚 `signup:<userId>` 的组成部分，必须在这一步定下来）；
   * 2. bind 成功后（或无码）读 `grant = pending.grant ?? configCache.signupGrant()`（第十三批：
   *    pending 已冻结快照则沿用、不再读当前配置；缺失/坏值 ⇒ 0，见 getter；§2.8）；
   *    首次即将 apply 前（grant>0 且尚无快照）冻结 `{userId,grant}`（保留剩余 TTL）；
   *    grant=0 或 bind 失败不冻结（配置就绪后重试可取当前值，不固化冷启 0）；
   * 3. `grant > 0` ⇒ `currency.apply`（`actionId: signup:<userId>`、source `signup_grant`、
   *    `entries: [{ ownerId: userId, delta: grant }]`、`refId: userId`；**3s 超时/不重试**
   *    见 `currency.client.ts`）—— **任何失败（业务码/传输）⇒ 注册整体失败：503 + 10007
   *    信封、本地零行、重试干净**（⚙️8）；`grant = 0` ⇒ **一步都不进货币服务**（D4 原文）；
   * 4. 落 `users` 行（既有事务）。
   *
   * ⚠️ **顺序不得反过来**：先落库则发币失败会留下「有用户、无赠送」的**静默缺口**；
   * 先发币的唯一残余是「半程失败留下孤儿钱包」—— R1 登记的已知残余，有指标可观测，
   * 不做自动回收。重试幂等：`signup:<userId>` 恒定 ⇒ 同一次注册的任何重发不重复发币。
   * 🔴 **失败一律抛 `DomainError(UPSTREAM_UNAVAILABLE)`**（**不是**裸
   * `CurrencyServiceError`）：`toHttpException()` 只翻 `DomainError` 的码，裸错误会
   * 退化成 400 —— 那是「最像正确答案的错」（HTTP_STATUS 里 10007 ⇒ 503）。
   * 失败原因按「不透传 ≠ 不留痕」只进日志（warn 行），响应固定为 `10007` 信封。
   */
  async register(dto: RegisterDto): Promise<AuthResult> {
    // 预设头像（2026-12-29）：在手机锁与任何副作用之前显式校验（10001 信封）。
    if (dto.avatar !== undefined && !isAvatarPresetId(dto.avatar)) {
      throw new DomainError(ErrCode.BAD_PARAM, '头像无效');
    }
    // 紧急止血（2026-12-26）：注册闸关 ⇒ 在手机号短锁与任何副作用之前拒绝（登录/refresh 不受影响）。
    if (!this.configCache.registerEnabled()) {
      userRegistrationFailuresTotal.inc({ reason: 'register_disabled' });
      throw new DomainError(ErrCode.REGISTER_DISABLED, '当前暂停注册，请稍后再试');
    }
    validatePasswordPolicy(dto.password, '密码');
    const release = await this.acquirePhoneLock(dto.phone);
    try {
      return await this.registerLocked(dto);
    } finally {
      await release();
    }
  }

  /**
   * 同手机号注册短锁（2026-11-03）：防止并发注册各烧一枚一次性邀请码、重复发赠币。
   * key 用手机号 SHA-256（不把明文手机号写进 Redis）；TTL 10s 覆盖最坏注册链路；
   * 释放用 token 比对（Lua），避免 TTL 过期后误删后来者的锁。
   * Redis 异常 ⇒ WARN 后 fail-open（不阻断注册；令牌签发本身仍依赖 Redis）。
   */
  private async acquirePhoneLock(phone: string): Promise<() => Promise<void>> {
    const key = `register:phone:${createHash('sha256').update(phone.trim()).digest('hex')}`;
    const token = randomUUID();
    const noop = async () => undefined;
    try {
      const ok = await this.redis.set(key, token, 'PX', 10_000, 'NX');
      if (ok !== 'OK') {
        userRegistrationFailuresTotal.inc({ reason: 'rate_limited' });
        throw new DomainError(ErrCode.RATE_LIMITED, '操作太频繁，请稍后再试');
      }
    } catch (err) {
      if (err instanceof DomainError) throw err;
      this.logger.warn(`registration phone lock unavailable: ${String(err)}`);
      return noop;
    }
    return async () => {
      try {
        await this.redis.eval(COMPARE_AND_DELETE_LUA, 1, key, token);
      } catch (err) {
        this.logger.warn(`registration phone lock release failed: ${String(err)}`);
      }
    };
  }

  private async registerLocked(dto: RegisterDto): Promise<AuthResult> {
    const existing = await this.usersRepo.findByPhone(dto.phone);
    if (existing) {
      userRegistrationFailuresTotal.inc({ reason: 'phone_taken' });
      throw new DomainError(ErrCode.PHONE_TAKEN, '手机号已注册');
    }

    // 代理分润（2026-10-26）：邀请码绑定 **先于** signup grant / 落库（fail-closed）。
    // - 无效码 ⇒ 11006，不建用户、不发赠币；
    // - 传输/其它业务错 ⇒ 10007（与 grant 同一姿态）；
    // - `ignored`（功能关闭）/`already_bound` 都算成功（注册照常）。
    // ⚠️ 绑定写在用户行之前：若后续 grant/落库失败，可能留下孤儿绑定（管理员可解绑+发新码）。
    // 第十二批（2026-11-03 spec §6 H3 收口）：所有注册路径在 bind/grant/落库前从手机号维度
    // pending 键复用同一 userId（TTL 10 分钟，见 registration-pending.ts）——同手机号重试时
    // currency 命中同 ownerId 同代理 already_bound（不消费新码）、apply 同 actionId 重放
    // （不双发赠币）、create 同 id 补齐用户行（带码失败→无码重试也复用，保留前次绑定归属）。
    // 第十四批（D6）：主键 `register:pending:{hash}` 新写入纯 UUID（旧 pod 兼容，不再把 JSON
    // 当脏值覆盖/重置 TTL）；grant 快照存侧车 `register:pending:grant:{hash}`（{userId,grant}，
    // TTL=主键剩余 PTTL），仅在**首次即将调用 apply 前**冻结（freezePendingGrant 2-key Lua）：
    // 同 actionId 同 delta 重放，关闭「TTL 内改 signupGrant ⇒ actionId 冲突 14002」。bind 失败/
    // grant=0 未 apply 不冻结（配置就绪可取当前值，不固化冷启 0）；legacy JSON/UUID 兼容；
    // 主键读成功即权威（侧车读失败只 grant=null 不改 userId）；残余：TTL 外同码 11006 已被使用、
    // TTL 内改码异代理 11006 邀请码无效、孤儿绑定/钱包（登记接受 + 管理面只读对账/只读 SQL）、
    // 旧 pod 不读侧车（滚动窗口 grant 变更 14002）、旧 pod 只删主键残留侧车 TTL、冻结失败退化、
    // 主键/侧车非原子、Redis 故障回退随机 UUID。
    const inviteCode = typeof dto.inviteCode === 'string' ? dto.inviteCode.trim().toUpperCase() : '';
    // 代理分润（2026-11-03）：必填 = 入口开 && 必填开；空码在进入货币服务之前拒绝。
    const inviteRequired =
      this.configCache.agentInviteEnabled() && this.configCache.agentInviteRequired();
    if (inviteRequired && inviteCode.length === 0) {
      userRegistrationFailuresTotal.inc({ reason: 'invite_missing' });
      throw new DomainError(ErrCode.AGENT_INVITE_INVALID, '请填写邀请码');
    }
    const pending = await acquirePendingRegistration(this.redis, dto.phone, this.logger);
    const userId = pending.userId;
    if (inviteCode.length > 0) {
      try {
        const bind = await this.currencyClient.agentBind({
          ownerId: userId,
          code: inviteCode,
          phone: dto.phone,
          source: 'signup',
        });
        if (bind.status === 'ignored' && inviteRequired) {
          this.logger.warn(
            `agent bind ignored while invite required (userId=${userId}, reason=${bind.reason ?? 'unknown'})`,
          );
        }
      } catch (err) {
        if (err instanceof CurrencyServiceError && err.code === ErrCode.AGENT_INVITE_INVALID) {
          userRegistrationFailuresTotal.inc({ reason: 'invite_invalid' });
          throw new DomainError(ErrCode.AGENT_INVITE_INVALID, err.message);
        }
        const reason = err instanceof CurrencyServiceError ? `code=${err.code}` : String(err);
        this.logger.warn(`agent bind failed (userId=${userId}): ${reason}`);
        userRegistrationFailuresTotal.inc({ reason: 'upstream' });
        throw new DomainError(ErrCode.UPSTREAM_UNAVAILABLE, TRANSPORT_FAILURE_MESSAGE);
      }
    }
    // bind 成功后才读当前配置；已冻结的快照优先（不依赖当前配置）。
    const grant = pending.grant ?? this.configCache.signupGrant();
    let expectedPendingValue = pending.storedValue;
    if (grant > 0 && pending.grant === null) {
      const frozen = await freezePendingGrant(
        this.redis,
        dto.phone,
        userId,
        expectedPendingValue,
        grant,
        this.logger,
      );
      expectedPendingValue = frozen.storedValue;
    }
    if (grant > 0) {
      try {
        await this.currencyClient.apply({
          actionId: `signup:${userId}`,
          source: 'signup_grant',
          entries: [{ ownerId: userId, delta: grant }],
          refId: userId,
        });
      } catch (err) {
        const reason = err instanceof CurrencyServiceError ? `code=${err.code}` : String(err);
        this.logger.warn(`signup grant failed (userId=${userId}): ${reason}`);
        userRegistrationFailuresTotal.inc({ reason: 'upstream' });
        throw new DomainError(ErrCode.UPSTREAM_UNAVAILABLE, TRANSPORT_FAILURE_MESSAGE);
      }
    }

    let user: Awaited<ReturnType<UsersRepository['create']>>;
    try {
      user = await this.usersRepo.create({
        id: userId,
        phone: dto.phone,
        passwordHash: await bcrypt.hash(dto.password, this.saltRounds),
        nickname: dto.nickname.trim(),
        avatar: dto.avatar ?? null,
        status: 'active' as const,
        mustChangePassword: false,
      });
    } catch (err) {
      userRegistrationFailuresTotal.inc({ reason: 'db' });
      throw err;
    }
    // 用户行已落库 ⇒ 待完成 userId 使命完成（按当前期望值删除；失败只 warn，TTL 兜底）。
    // 放在设备闸之前：即使设备闸抛 11005，用户行已存在，重试走 phone_taken 而非复用 pending。
    await clearPendingUserId(this.redis, dto.phone, expectedPendingValue, this.logger);
    // 设备绑定片：新 userId 不可能已有绑定行 ⇒ 有 deviceId 即静默首绑（开关关则零操作）；
    // 放在签 token 之前——绑定闸不过不发令牌。
    await this.enforceDeviceBinding(user.id, dto.deviceId);
    // 玩家管理页（2026-10-22）：签发成功后才算注册成功。
    const issued = this.issue(user);
    userRegistrationsTotal.inc();
    return issued;
  }

  async login(dto: LoginDto): Promise<AuthResult> {
    const failKey = authLoginKey(dto.phone);
    const lockKey = authLoginLockKey(dto.phone);
    await assertNotRateLimited(this.redis, lockKey, 'login', this.logger);
    const initial = await this.usersRepo.findByPhone(dto.phone);
    if (!initial) throw new DomainError(ErrCode.USER_NOT_FOUND, '用户不存在');
    // 账号安全闭环（竞态修复）：先快照会话版本，再以 FOR SHARE 重读最新行（与改密/重置的
    // FOR UPDATE 串行），签发使用快照版本。
    //  - 重置在版本快照前提交 ⇒ 共享锁等到提交后读新行（新 hash/mustChangePassword）+ 新版本；
    //  - 重置在快照后提交 ⇒ 版本递增，按旧版本签发的令牌立即失效（网关/rotate 拒绝）；
    //  - 共享锁保证不会“读旧行 + 新版本”签发无 mcp 令牌绕过强制改密。
    const ver = await this.tokens.currentVersion(initial.id);
    const user = await this.usersRepo.findByIdForShare(initial.id);
    if (!user) throw new DomainError(ErrCode.USER_NOT_FOUND, '用户不存在');
    if (user.status === 'banned') throw new DomainError(ErrCode.USER_BANNED, '用户已被封禁');
    if (!(await bcrypt.compare(dto.password, user.passwordHash))) {
      await recordAuthFailure(this.redis, failKey, lockKey, 'login', this.logger);
      throw new DomainError(ErrCode.BAD_CREDENTIALS, '密码错误');
    }
    await clearAuthFailures(this.redis, failKey, lockKey, 'login', this.logger);
    // 设备绑定片：密码 + 封禁校验之后、签 token 之前过设备闸（首登静默首绑 / 不一致 11005）。
    await this.enforceDeviceBinding(user.id, dto.deviceId);
    return this.issue(user, ver);
  }

  /**
   * §5.1：refresh 轮换。失败一律 `10004`（调用方只暴露「令牌不可用」这一事实）。
   *
   * 设备绑定片：闸在轮换**成功之后**（rotate 的 DEL 是原子防重放硬闸，不可提前）。
   * 设备不一致 ⇒ 旧 refresh jti 已被本次轮换消费、新对不发出（= 偷走会话的一方烧掉落手
   * token 仍一无所获；绑定设备上的会话是另一个 jti，不受影响）。
   */
  async refresh(refreshToken: string, deviceId?: string): Promise<TokenPair> {
    const result = await this.tokens.rotate(refreshToken);
    if (!result.ok) throw new DomainError(ErrCode.TOKEN_EXPIRED, 'refresh token is not usable');
    await this.enforceDeviceBinding(result.userId, deviceId);
    return result.pair;
  }

  /**
   * §5.1：登出撤销当前会话（第八批：按会话族 `sid` 删除同族全部 jti，含 rotate 遗留旧 access；
   * 旧令牌无 sid 时退化为仅撤销当前 access/refresh）。refresh 与 access 不同属一次会话时
   * 只删能解析的那些。access 的 Redis 故障必须上抛（控制器翻 503）；仅 refresh 的
   * verify/revoke 失败按既有语义忽略（令牌已不可用 ⇒ 目标状态已达成）。
   *
   * 第七批：吊销成功后发布 `logout` 事件（按 access jti 精准踢当前会话 WS）；第八批附带会话族
   * `sid`（旧令牌无 sid）；发布失败只 warn，不影响登出成功。userId 优先取网关注入的已验真
   * `X-User-Id`，缺失时用 refresh claims.sub 兜底。
   */
  async logout(accessJti: string, refreshToken?: string, userId?: string): Promise<void> {
    const session = await this.tokens.sessionState(accessJti);
    let refreshClaims: { sub: string; jti: string; sid?: string } | undefined;
    if (refreshToken) {
      try {
        const claims = this.tokens.verify(refreshToken, 'refresh');
        refreshClaims = {
          sub: claims.sub,
          jti: claims.jti,
          sid: normalizeSid(claims.sid),
        };
      } catch {
        // refresh token 已经不可用 → 目标状态已达成，不算失败
      }
    }
    const eventUserId = userId || refreshClaims?.sub;
    const sid = session.sid ?? (!session.present ? refreshClaims?.sid : undefined);
    if (sid && eventUserId) {
      const sameUserRefresh =
        refreshClaims && refreshClaims.sub === eventUserId ? refreshClaims : undefined;
      const result = await this.tokens.revokeFamily(
        accessJti,
        sameUserRefresh?.jti,
        eventUserId,
        sid,
      );
      this.logger.log(
        `logout family revoked userId=${eventUserId} removed=${result.removed} srem=${result.srem}`,
      );
      if (refreshClaims && !sameUserRefresh) {
        try {
          await this.tokens.revoke(refreshClaims.jti, refreshClaims.sub);
        } catch {
          // 白名单已删；仅 refresh 的 revoke 失败按既有语义忽略
        }
      }
    } else {
      if (sid && !eventUserId) {
        this.logger.warn('logout family skipped: missing userId');
      }
      this.logger.log(
        `logout legacy fallback userId=${eventUserId ?? 'unknown'} jti=${accessJti}`,
      );
      await this.tokens.revoke(accessJti, userId);
      if (refreshClaims) {
        try {
          await this.tokens.revoke(refreshClaims.jti, refreshClaims.sub);
        } catch {
          // 白名单已删；仅 refresh 的 revoke 失败按既有语义忽略
        }
      }
    }
    if (eventUserId) {
      await publishSessionLogout(this.redis, eventUserId, accessJti, this.logger, sid);
    }
  }

  /**
   * 提现敏感操作再认证（提交 3）。
   *
   *  客户端拿到 access token 后，提现前弹密码框，调本方法验证登录密码：
   *  成功 → 写 Redis `reauth:{userId}:{uuid}` TTL 300s → 返回 `{ ticket: uuid }`；
   *  失败 → 抛 DomainError(BAD_CREDENTIALS)。
   *
   *  票据**一次性消费**——payment-service withdraw.apply 里用 `DEL` 吃掉。
   *  userId 已编入 Redis key，天然防跨用户串用。
   */
  async reauth(userId: string, password: string): Promise<{ ticket: string }> {
    const failKey = authReauthKey(userId);
    const lockKey = authReauthLockKey(userId);
    await assertNotRateLimited(this.redis, lockKey, 'reauth', this.logger);
    const user = await this.usersRepo.findById(userId);
    if (!user) throw new DomainError(ErrCode.USER_NOT_FOUND, '用户不存在');
    if (!(await bcrypt.compare(password, user.passwordHash))) {
      await recordAuthFailure(this.redis, failKey, lockKey, 'reauth', this.logger);
      throw new DomainError(ErrCode.BAD_CREDENTIALS, '密码错误');
    }
    await clearAuthFailures(this.redis, failKey, lockKey, 'reauth', this.logger);
    const ticket = randomUUID();
    await this.redis.set(`${REAUTH_KEY_PREFIX}${userId}:${ticket}`, '1', 'EX', REAUTH_TTL_SECONDS);
    return { ticket };
  }

  /**
   * `GET /api/users/me` 的内容，**手工挑选字段**。
   *
   * 原先直接 `return this.usersRepo.findById(userId)` —— 那会把整个 `UserEntity`
   * （含 `passwordHash`）交给调用方。`passwordHash` 属于「永不出口」类字段，
   * 即使当前路由走的是 `UsersService.getMe`、这条路径不可达，也不留这个地雷。
   */
  async getMe(
    userId: string,
  ): Promise<{ id: string; phone: string; nickname: string | null; avatar: AvatarPresetId | null } | null> {
    const user = await this.usersRepo.findById(userId);
    if (!user) return null;
    return {
      id: user.id,
      phone: user.phone,
      nickname: user.nickname,
      avatar: normalizeAvatarId(user.avatar),
    };
  }

  private async issue(
    user: {
      id: string;
      phone: string;
      nickname: string | null;
      mustChangePassword?: unknown;
      avatar: string | null;
    },
    expectedVersion?: number,
  ): Promise<AuthResult> {
    const mustChangePassword = mustChangeOf(user.mustChangePassword);
    const pair = await this.tokens.issuePair(
      { id: user.id, phone: user.phone, mustChangePassword },
      expectedVersion,
    );
    return {
      ...pair,
      user: {
        id: user.id,
        phone: user.phone,
        nickname: user.nickname,
        mustChangePassword,
        avatar: normalizeAvatarId(user.avatar),
      },
    };
  }
}
