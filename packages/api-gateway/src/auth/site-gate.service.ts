import { Injectable } from '@nestjs/common';
import { ConfigCacheService } from '../config/config-cache.service';

/** 维护拒绝 warn 日志限频窗口（同一 transport 内至多 1 条 / 5s；计数不受限频影响）。 */
export const MAINTENANCE_WARN_INTERVAL_MS = 5_000;

/**
 * 全站维护闸判定（2026-12-26 紧急止血）。
 *
 * 读网关的配置快照缓存（与 `ClientGateService` 同源 last-good 语义）：
 *  - 仅值恰为 `true` ⇒ 维护开；
 *  - 快照未拉到（冷启动）/ 键缺失 / 坏值 ⇒ false（默认放行 = 现网行为）。
 *
 * ⚠️ 运维控制手段，不是安全边界。
 */
@Injectable()
export class SiteGateService {
  constructor(private readonly cache: ConfigCacheService) {}

  maintenanceEnabled(): boolean {
    const snap = this.cache.snapshotOrNull();
    if (snap === null) return false;
    return snap['site.maintenanceEnabled']?.value === true;
  }
}
