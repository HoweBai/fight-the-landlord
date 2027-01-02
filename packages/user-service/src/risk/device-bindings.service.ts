// packages/user-service/src/risk/device-bindings.service.ts
import { Inject, Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { Redis } from 'ioredis';
import { ErrCode } from '@fight-the-landlord/protocol';
import { REDIS } from '../auth/token.service';
import { publishDeviceUnbindKicked } from '../auth/session-revocation';
import { ConfigCacheService } from '../config/config-cache.service';
import { DomainError } from '../http/errors';

/**
 * `risk:binding:{userId}` 键（唯一拼法；登录闸写透 / 解绑 DEL / 网关 WS 握手跨服务读 ——
 * 网关侧各自持有文本，服务间不互相 import 是本仓结构性事实，先例 = `riskBannedKey`）。
 * **无 TTL**：绑定生命周期 = 表行生命周期（解绑/换绑只走管理面 DELETE）。
 */
export function riskBindingKey(userId: string): string {
  return `risk:binding:${userId}`;
}

/** 解绑后旧设备首绑拒绝标记键（第十三批；网关 `RISK_UNBIND_KEY_PREFIX` 逐字同形）。 */
export const RISK_UNBIND_KEY_PREFIX = 'risk:unbind:';
/** 旧设备拒绝窗口：7d（覆盖 refresh 令牌生命周期）。 */
export const RISK_UNBIND_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export function riskUnbindKey(userId: string): string {
  return `${RISK_UNBIND_KEY_PREFIX}${userId}`;
}

/** 绑定行读（登录热路径每请求一次；`user_id` 是 PK，点查）。 */
export const DEVICE_BINDING_SELECT_SQL =
  'SELECT device_id, bound_at FROM user_device_bindings WHERE user_id = ?';

/** 首绑写（**INSERT IGNORE + PK(user_id)**：两台设备并发首绑时只有第一台落行——竞态由 PK 裁决）。 */
export const DEVICE_BINDING_INSERT_IGNORE_SQL =
  'INSERT IGNORE INTO user_device_bindings (user_id, device_id) VALUES (?, ?)';

/** 管理面解绑（管理详情先验存在；删行 = 绑定真相消失，下一台登录设备静默重绑）。 */
export const DEVICE_BINDING_DELETE_SQL = 'DELETE FROM user_device_bindings WHERE user_id = ?';

/** 解绑事务内的锁定读（串行化并发解绑；FOR UPDATE 与审核队列状态迁移同族）。 */
export const DEVICE_BINDING_LOCK_SELECT_SQL =
  'SELECT device_id FROM user_device_bindings WHERE user_id = ? FOR UPDATE';

/** 解绑审计（`risk_actions` 动作全集第八值 `device_unbind`；review_id 恒 NULL——非队列动作）。 */
export const DEVICE_UNBIND_AUDIT_INSERT_SQL =
  "INSERT INTO risk_actions (user_id, action, actor, reason, review_id, detail) VALUES (?, 'device_unbind', ?, NULL, NULL, ?)";

/** 管理面清除解绑标记审计（第十四批：`action='unbind_clear'`，12 字符 ≤ varchar(16)；detail `{previousDeviceId, readFailed, outcome}`）。 */
export const DEVICE_UNBIND_MARKER_CLEAR_AUDIT_INSERT_SQL =
  "INSERT INTO risk_actions (user_id, action, actor, reason, review_id, detail) VALUES (?, 'unbind_clear', ?, NULL, NULL, ?)";

/** 第十五批：清除审计结果回填（按 INSERT 返回 id 更新 detail；不改表结构/事务语义；服务端同请求受控例外）。 */
export const DEVICE_UNBIND_MARKER_CLEAR_AUDIT_UPDATE_SQL =
  "UPDATE risk_actions SET detail = ? WHERE id = ? AND user_id = ? AND action = 'unbind_clear'";

function positiveInsertId(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  if (typeof value === 'string' && /^[1-9]\d*$/.test(value)) {
    const n = Number(value);
    return Number.isSafeInteger(n) ? n : null;
  }
  return null;
}

function insertIdOf(result: unknown): number | null {
  if (typeof result !== 'object' || result === null) return null;
  const affected = (result as { affectedRows?: unknown }).affectedRows;
  if (affected !== undefined) {
    const n = typeof affected === 'number' ? affected : typeof affected === 'string' && /^\d+$/.test(affected) ? Number(affected) : NaN;
    if (n !== 1) return null;
  }
  return positiveInsertId((result as { insertId?: unknown }).insertId);
}

function affectedRowsOf(result: unknown): number {
  const affected = (result as { affectedRows?: unknown } | null)?.affectedRows;
  const n =
    typeof affected === 'number'
      ? affected
      : typeof affected === 'string' && /^\d+$/.test(affected)
        ? Number(affected)
        : NaN;
  if (!Number.isSafeInteger(n) || n < 0) {
    throw new Error(`unbind clear audit outcome update：驱动未返回 affectedRows（收到 ${JSON.stringify(result)}）`);
  }
  return n;
}

/**
 * 第十五批：解绑标记单段原子读（get + pttl 一次返回，消除两跳过期/覆盖竞态）。
 * 返回 `{found, value, ttl, pttlOk, pttlErr}`：found=0 键不存在；pttlOk=0 表示 pttl 调用抛错
 * （ttl 置 -1、pttlErr 为错误串；调用侧保留 deviceId + remainingTtlMs null，readFailed=false）；
 * get 遇到 wrongtype 等由 Redis 抛错 ⇒ eval 异常 ⇒ readFailed=true（语义同旧非字符串分支）。
 */
export const READ_UNBIND_MARKER_LUA =
  "local v = redis.call('get', KEYS[1]); if not v then return {0, '', -2, 1, ''} end; local ok, t = pcall(redis.call, 'pttl', KEYS[1]); if not ok then return {1, v, -1, 0, tostring(t)} end; return {1, v, t, 1, ''}";

function strictInt01(value: unknown): number | null {
  if (value === 0 || value === 1) return value;
  if (value === '0' || value === '1') return Number(value);
  return null;
}

function strictSafeInt(value: unknown): number | null {
  if (typeof value === 'number') return Number.isSafeInteger(value) ? value : null;
  if (typeof value === 'string' && /^-?\d+$/.test(value)) {
    const n = Number(value);
    return Number.isSafeInteger(n) ? n : null;
  }
  return null;
}

/** 11005 文案（与 protocol §11.2 码义逐字；客户端 net/errors 同族文案）。 */
const DEVICE_MISMATCH_MESSAGE = '账号已绑定其他设备';

/** 绑定行的读出形状（`bound_at` 为驱动原始时间形态，管理面自行映射 epoch ms）。 */
export interface DeviceBindingRow {
  deviceId: string;
  boundAt: unknown;
}

/**
 * 单账号设备绑定的**唯一写入口 + 登录闸读面**（设备绑定安全功能）。
 *
 * 语义（总开关在调用侧 `ConfigCacheService.deviceBindingEnabled()`：登录闸由 `auth.service`
 * 门控短路；第十三批 `unbind` 亦读该开关仅决定是否写解绑标记——开关关闭零行为变化/不写新标记）：
 *  - `deviceId` 缺省（旧端 / 隐私模式拿不到指纹）⇒ **放行且不绑**（fail-open：绝不锁死玩家）；
 *  - 绑定行不存在 ⇒ 旧设备解绑标记命中（===本机）⇒ 11005；否则**静默首绑**（INSERT IGNORE 只认第一台），
 *    并写透 Redis + best-effort 清解绑标记；
 *  - 绑定行一致 ⇒ 放行（热路径零 Redis 访问）；
 *  - 绑定行存在且不一致 ⇒ **`DomainError(11005)`**。
 *
 * MySQL 是真相；Redis `risk:binding:{userId}` 是网关 WS 握手的读缓存。SET 失败只 warn：
 * REST 登录闸本身以本表为准（攻击者在登录处就被挡），Redis 暂时缺键只影响 WS 第二闸，
 * 下次同台设备登录不再补 SET（热路径零额外写）——残余窗口与封禁旗同族可接受。
 *
 * 第十三批（C8）：管理面解绑成功后写入 `risk:unbind:{userId}` = previousDeviceId（TTL 7d，
 * 仅总开关开时写；fail-open）：无绑定行分支中旧设备（标记===本机）⇒ 11005 拒绝首绑；新设备
 * 首绑成功后 best-effort 清除标记；Redis 故障/无 deviceId 仍 fail-open。网关 WS 握手同口径。
 */
@Injectable()
export class DeviceBindingsService {
  private readonly logger = new Logger(DeviceBindingsService.name);

  constructor(
    /** ⚠️ **值导入** + 显式 `@Inject`（DI 陷阱纪律；同 `DevicesService`）。 */
    @Inject(DataSource) private readonly dataSource: DataSource,
    @Inject(REDIS) private readonly redis: Redis,
    /** 第十三批：仅用于 `unbind` 写解绑标记的开关门控（`risk.deviceBindingEnabled`）。 */
    @Inject(ConfigCacheService) private readonly configCache: ConfigCacheService,
  ) {}

  /**
   * 登录/注册/refresh 的设备闸（见类注释三态）。
   * `deviceId` 已在 DTO 层过 `@Length(8,64)` + 字符域，这里不重复校验。
   */
  async checkOrBind(userId: string, deviceId: string | undefined): Promise<void> {
    if (!deviceId) return; // 无指纹 ⇒ 放行不绑。

    const rows = (await this.dataSource.query(DEVICE_BINDING_SELECT_SQL, [userId])) as Array<{
      device_id: unknown;
    }>;
    const bound = rows[0] ? String(rows[0].device_id) : null;
    if (bound !== null) {
      if (bound !== deviceId) throw new DomainError(ErrCode.DEVICE_MISMATCH, DEVICE_MISMATCH_MESSAGE);
      return; // 已绑本设备 ⇒ 放行（热路径：一次点查，无写、无 Redis 访问）。
    }

    // 第十三批（C8）：解绑后旧设备首绑拒绝（须在 INSERT 前判——否则旧设备会先落行）。
    if (await this.isUnbindBlocked(userId, deviceId)) {
      throw new DomainError(ErrCode.DEVICE_MISMATCH, DEVICE_MISMATCH_MESSAGE);
    }

    // 无绑定行 ⇒ 静默首绑。INSERT IGNORE 后**重读裁决**：并发首绑落败者必须按不一致拒绝，
    // 不能因为自己这条 INSERT 被忽略就当成功（SELECT-then-INSERT 的 check-then-act 窗口）。
    await this.dataSource.query(DEVICE_BINDING_INSERT_IGNORE_SQL, [userId, deviceId]);
    const after = (await this.dataSource.query(DEVICE_BINDING_SELECT_SQL, [userId])) as Array<{
      device_id: unknown;
    }>;
    const winner = after[0] ? String(after[0].device_id) : null;
    if (winner !== deviceId) {
      throw new DomainError(ErrCode.DEVICE_MISMATCH, DEVICE_MISMATCH_MESSAGE);
    }
    await this.writeThrough(userId, deviceId);
    await this.clearUnbindMarkerAfterRebind(userId);
  }

  /** 管理面读：当前绑定行（无 ⇒ null）。 */
  async getBinding(userId: string): Promise<DeviceBindingRow | null> {
    const rows = (await this.dataSource.query(DEVICE_BINDING_SELECT_SQL, [userId])) as Array<{
      device_id: unknown;
      bound_at: unknown;
    }>;
    if (rows.length === 0) return null;
    return { deviceId: String(rows[0]!.device_id), boundAt: rows[0]!.bound_at };
  }

  /**
   * 管理面人工解绑：事务内「锁定读验存在 → 删行 → 审计一行」，COMMIT 后（开关开时）先写
   * `risk:unbind:{userId}`=旧设备（TTL 7d）→ DEL `risk:binding:{userId}` → 发布
   * `session:revoked {userId, reason:'device_unbind', at}` 踢线事件（第十二批 + 第十三批；
   * 网关按 `revoked` 文案踢该 userId 本实例全部本地连接，并跳过 `iat*1000 > at` 的新会话）。
   *
   * 404：无绑定行（用户不存在同形）⇒ `DomainError(11004)`（控制器翻 404；管理面借既有码）。
   * 只踢 WS，**不吊销令牌/不递增版本**（U4）；第十三批 C8：旧设备 7d 内首绑/握手/刷新返 11005
   * （原设备含唯一设备亦受拦；第十四批新增管理详情展示 + `clearUnbindMarkerByAdmin` 清除手柄，审计 `unbind_clear`；TTL 到期/标记写失败/滚动窗口后仍可抢回残余）。
   * 标记 SET、DEL 缓存与 publish 均 post-commit best-effort（各自失败只 warn，不回滚已提交解绑）；
   * 滚动升级旧实例/旧网关与 at-most-once 残余已登记。
   */
  async unbind(userId: string, actor: string): Promise<{ previousDeviceId: string }> {
    const previousDeviceId = await this.dataSource.transaction(async (manager) => {
      const lockRows = (await manager.query(DEVICE_BINDING_LOCK_SELECT_SQL, [userId])) as Array<{
        device_id: unknown;
      }>;
      if (lockRows.length === 0) {
        throw new DomainError(ErrCode.USER_NOT_FOUND, '该用户未绑定设备');
      }
      const previous = String(lockRows[0]!.device_id);
      await manager.query(DEVICE_BINDING_DELETE_SQL, [userId]);
      await manager.query(DEVICE_UNBIND_AUDIT_INSERT_SQL, [
        userId,
        actor,
        JSON.stringify({ previousDeviceId: previous }),
      ]);
      return previous;
    });

    // COMMIT 后：先写「解绑标记」（旧设备 7d 首绑拒绝；仅设备绑定总开关开时写；失败只 warn），
    // 再删缓存（DEL 失败只 warn：登录闸以 MySQL 为准，缓存至多残留至下次解绑/写透），
    // 最后发布踢线事件（第十二批）：只踢 WS，不吊销令牌；各自失败只 warn 不阻断。
    // 第十三批：事件时间在 post-commit Redis 操作之前捕获（缩小迟到误踢窗口）。
    const kickedAt = Date.now();
    if (this.configCache.deviceBindingEnabled()) {
      try {
        await this.redis.set(riskUnbindKey(userId), previousDeviceId, 'PX', RISK_UNBIND_TTL_MS);
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        this.logger.warn(
          `unbind marker SET failed for userId=${userId} (旧设备可能重新首绑): ${reason}`,
        );
      }
    }
    try {
      await this.redis.del(riskBindingKey(userId));
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      this.logger.warn(`binding cache DEL failed for userId=${userId} after unbind: ${reason}`);
    }
    // 无论 DEL 成功/失败都发布踢线事件（第十二批）：只踢 WS，不吊销令牌；失败只 warn 不阻断。
    await publishDeviceUnbindKicked(this.redis, userId, this.logger, kickedAt);
    return { previousDeviceId };
  }

  /** 管理面只读：解绑标记（旧设备 + 剩余 TTL；无/读失败 ⇒ null；pttl 失败/-1/0 ⇒ remainingTtlMs null；单段 Lua 原子读）。 */
  async getUnbindMarker(userId: string): Promise<{ deviceId: string; remainingTtlMs: number | null } | null> {
    const { existing } = await this.readUnbindMarker(userId);
    return existing;
  }

  /**
   * 读解绑标记并区分读失败（第十五批：单段 Lua `get + pttl` 一次返回）。
   * `readFailed=true`：eval 抛错（含 wrongtype）/ 返回非字符串 value / 畸形返回；
   * `pttl` 失败（pttlOk=0）不算 readFailed：warn 含原因，仍返回 deviceId + remainingTtlMs:null。
   * 空串 `''` 属字符串，按旧语义返回 `{deviceId:''}`。
   */
  private async readUnbindMarker(userId: string): Promise<{
    existing: { deviceId: string; remainingTtlMs: number | null } | null;
    readFailed: boolean;
  }> {
    const key = riskUnbindKey(userId);
    try {
      const res: unknown = await this.redis.eval(READ_UNBIND_MARKER_LUA, 1, key);
      if (!Array.isArray(res) || res.length < 5) {
        this.logger.warn(`unbind marker read failed for userId=${userId} (malformed eval response)`);
        return { existing: null, readFailed: true };
      }
      const found = strictInt01(res[0]);
      const pttlOk = strictInt01(res[3]);
      if (found === null || pttlOk === null) {
        this.logger.warn(`unbind marker read failed for userId=${userId} (malformed eval response)`);
        return { existing: null, readFailed: true };
      }
      if (found === 0) return { existing: null, readFailed: false };
      const raw = res[1];
      if (typeof raw !== 'string') {
        this.logger.warn(`unbind marker read failed for userId=${userId} (non-string value)`);
        return { existing: null, readFailed: true };
      }
      const ttl = strictSafeInt(res[2]);
      if (ttl === null) {
        this.logger.warn(`unbind marker read failed for userId=${userId} (malformed eval response)`);
        return { existing: null, readFailed: true };
      }
      if (pttlOk === 0) {
        const reason = typeof res[4] === 'string' && res[4].length > 0 ? res[4] : 'unknown';
        this.logger.warn(`unbind marker pttl failed for userId=${userId} (remaining TTL unknown): ${reason}`);
      }
      if (ttl === -2) return { existing: null, readFailed: false };
      return {
        existing: { deviceId: raw, remainingTtlMs: ttl > 0 ? ttl : null },
        readFailed: false,
      };
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      this.logger.warn(`unbind marker read failed for userId=${userId} (fail-open): ${reason}`);
      return { existing: null, readFailed: true };
    }
  }

  /**
   * 管理面清除解绑标记（第十四批 + 第十五批 outcome）：
   * 无标记（读成功且为空）⇒ 幂等 no-op（不审计不 DEL）；
   * 有标记或读失败 ⇒ **先写审计**（outcome=attempted；失败上抛 500 且不 DEL）→ DEL `risk:unbind:{userId}`
   * （失败只 warn 不翻错，outcome=del_failed；成功 outcome=cleared=DEL 调用成功返回）→ 按 insertId 回填 detail
   * （UPDATE 失败/0 行/无 insertId 只 warn，审计保留 attempted）。
   * 只 DEL 标记：不删绑定行/不改 `risk:binding`/不动令牌/不 revokeAll/不 publish/不读开关。
   */
  async clearUnbindMarkerByAdmin(userId: string, actor: string): Promise<void> {
    const { existing, readFailed } = await this.readUnbindMarker(userId);
    if (!readFailed && existing === null) return;
    const detailBase = { previousDeviceId: existing?.deviceId ?? null, readFailed };
    const insertResult = await this.dataSource.query(DEVICE_UNBIND_MARKER_CLEAR_AUDIT_INSERT_SQL, [
      userId,
      actor,
      JSON.stringify({ ...detailBase, outcome: 'attempted' }),
    ]);
    const auditId = insertIdOf(insertResult);
    if (auditId === null) {
      this.logger.warn(`unbind clear audit insert result missing insertId for userId=${userId}`);
    }
    let outcome: 'cleared' | 'del_failed' = 'cleared';
    try {
      await this.redis.del(riskUnbindKey(userId));
    } catch (err) {
      outcome = 'del_failed';
      const reason = err instanceof Error ? err.message : String(err);
      this.logger.warn(`unbind marker clear failed for userId=${userId} (admin clear): ${reason}`);
    }
    if (auditId !== null) {
      try {
        const updated = await this.dataSource.query(DEVICE_UNBIND_MARKER_CLEAR_AUDIT_UPDATE_SQL, [
          JSON.stringify({ ...detailBase, outcome }),
          auditId,
          userId,
        ]);
        if (affectedRowsOf(updated) !== 1) {
          this.logger.warn(
            `unbind marker clear audit outcome update affected 0 rows for userId=${userId} (outcome stays attempted)`,
          );
        }
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        this.logger.warn(
          `unbind marker clear audit outcome update failed for userId=${userId} (outcome stays attempted): ${reason}`,
        );
      }
    }
  }

  /** 首绑写透 Redis（无 TTL；失败只 warn，见类注释）。 */
  private async writeThrough(userId: string, deviceId: string): Promise<void> {
    try {
      await this.redis.set(riskBindingKey(userId), deviceId);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      this.logger.warn(`binding cache SET failed for userId=${userId} (login gate still enforces): ${reason}`);
    }
  }

  /** 解绑标记闸：无绑定行时仅拒绝与标记相同设备的首绑（Redis 异常 fail-open）。 */
  private async isUnbindBlocked(userId: string, deviceId: string): Promise<boolean> {
    try {
      const blocked = await this.redis.get(riskUnbindKey(userId));
      return blocked === deviceId;
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      this.logger.warn(`unbind marker read failed for userId=${userId} (fail-open): ${reason}`);
      return false;
    }
  }

  /** 新设备首绑成功后尽力清除解绑标记（失败只 warn，TTL 兜底；绑定行已存在后标记本不再读取；不写审计）。 */
  private async clearUnbindMarkerAfterRebind(userId: string): Promise<void> {
    try {
      await this.redis.del(riskUnbindKey(userId));
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      this.logger.warn(`unbind marker clear failed for userId=${userId}: ${reason}`);
    }
  }
}
