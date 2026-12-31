import { Injectable, Logger } from '@nestjs/common';
import { ConfigCacheService } from '../config/config-cache.service';

/** 维护拒绝 warn 日志限频窗口（同一 transport 内至多 1 条 / 5s；计数不受限频影响）。 */
export const MAINTENANCE_WARN_INTERVAL_MS = 5_000;

/**
 * S3（2027-01-01 第九批）：冷启快照不可达时的 break-glass 环境变量名。
 *
 * 语义（方案① fail-closed）：**仅当** `ConfigCacheService.snapshotOrNull() === null`
 * （冷启动尚未拉到快照）且 env 为严格真值时，`maintenanceEnabled()` 按维护开拦截；
 * 一旦拿到快照（无论 true/false/键缺/坏值）⇒ **以快照为准**（恢复自动解除）。
 * 有 last-good 快照时完全忽略 env；快照不可用时默认仍 fail-open（未设 env 的既有行为）。
 *
 * ⚠️ 运维控制手段，不是安全边界。生产修改 env 需重建容器 / 滚动重启 Pod。
 */
export const BREAK_GLASS_ENV = 'SITE_MAINTENANCE_FAIL_CLOSED';

export interface BreakGlassEnvParse {
  enabled: boolean;
  invalid: boolean;
}

/**
 * 严格解析 break-glass env：
 *  - `undefined` / `null` / `''` ⇒ 未设（关，不告警）；
 *  - trim + lowercase 后恰为 `'1'` 或 `'true'` ⇒ 开；
 *  - 其余任何非空值（含纯空白 / `'0'` / `'false'` / `'on'` / `'yes'` / `'2'`）⇒
 *    关 + `invalid: true`（启动 warn，不回显原始值）。
 */
export function parseBreakGlassEnv(raw: string | undefined | null): BreakGlassEnvParse {
  if (raw === undefined || raw === null || raw === '') {
    return { enabled: false, invalid: false };
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === '1' || normalized === 'true') {
    return { enabled: true, invalid: false };
  }
  return { enabled: false, invalid: true };
}

/**
 * 全站维护闸判定（2026-12-26 紧急止血；2027-01-01 第九批 break-glass）。
 *
 * 读网关的配置快照缓存（与 `ClientGateService` 同源 last-good 语义）：
 *  - 快照存在：仅 `site.maintenanceEnabled === true` ⇒ 维护开（**快照优先**，忽略 env）；
 *  - 快照为 `null`（冷启未拉到）：`SITE_MAINTENANCE_FAIL_CLOSED` 严格真值 ⇒ 按维护开拦截
 *    （限频状态 warn）；否则 false（默认放行 = 现有行为）。
 *
 * ⚠️ 运维控制手段，不是安全边界。
 */
@Injectable()
export class SiteGateService {
  private readonly logger = new Logger(SiteGateService.name);
  private readonly failClosed: boolean;
  private lastBreakGlassWarnAt = Number.NEGATIVE_INFINITY;

  constructor(private readonly cache: ConfigCacheService) {
    const parsed = parseBreakGlassEnv(process.env[BREAK_GLASS_ENV]);
    this.failClosed = parsed.enabled;
    if (parsed.invalid) {
      this.logger.warn(
        `${BREAK_GLASS_ENV} ignored: value is not one of 1|true (break-glass disabled)`,
      );
    } else if (parsed.enabled) {
      this.logger.warn(
        `site maintenance break-glass enabled: ${BREAK_GLASS_ENV}=on (blocks only while config snapshot is unavailable)`,
      );
    }
  }

  maintenanceEnabled(): boolean {
    const snap = this.cache.snapshotOrNull();
    if (snap === null) {
      if (!this.failClosed) return false;
      const now = Date.now();
      if (now - this.lastBreakGlassWarnAt >= MAINTENANCE_WARN_INTERVAL_MS) {
        this.lastBreakGlassWarnAt = now;
        this.logger.warn(
          'site maintenance break-glass active: config snapshot unavailable — blocking (SITE_MAINTENANCE_FAIL_CLOSED)',
        );
      }
      return true;
    }
    return snap['site.maintenanceEnabled']?.value === true;
  }
}
