import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ErrCode } from '@fight-the-landlord/protocol';
import { Request, Response, NextFunction } from 'express';
import {
  isAdminPath,
  isClientConfigPath,
  isHealthPath,
  requestPath,
} from './public-paths';
import { MAINTENANCE_WARN_INTERVAL_MS, SiteGateService } from './site-gate.service';
import { maintenanceBlockedTotal } from '../metrics/maintenance.metrics';

export const MAINTENANCE_MESSAGE = '系统维护中，请稍后再试';

/**
 * 全站维护闸（2026-12-26 紧急止血）—— HTTP 链上**最先**（先于 ClientGateMiddleware）。
 *
 * - 豁免：`/api/admin/*`（管理员要能关掉闸）、`/api/health`、`/api/health/live`（编排探针）、
 *   `/api/config`、`/api/config/boot`（客户端配置初始化面）。复用 `public-paths.ts` 单一真源。
 * - 非豁免且 `site.maintenanceEnabled=true` ⇒ 503 + `{code:10009,message,data:null}`。
 * - 只拦新请求；不主动断开既有 WS 连接（由 ProxyGateway 拦既有连接的入局消息）。
 * - warn 日志按 transport 限频采样（首条必打 + 每 5s 至多 1 条），计数不丢。
 * - ⚠️ ops 控制手段，不是安全边界。
 */
@Injectable()
export class MaintenanceMiddleware {
  private readonly logger = new Logger(MaintenanceMiddleware.name);
  private lastWarnAt = 0;

  constructor(private readonly siteGate: SiteGateService) {}

  use(req: Request, _res: Response, next: NextFunction): void {
    const path = requestPath(req);
    if (isAdminPath(path) || isHealthPath(path) || isClientConfigPath(path)) {
      next();
      return;
    }
    if (!this.siteGate.maintenanceEnabled()) {
      next();
      return;
    }
    maintenanceBlockedTotal.inc({ transport: 'http' });
    const now = Date.now();
    if (now - this.lastWarnAt >= MAINTENANCE_WARN_INTERVAL_MS) {
      this.lastWarnAt = now;
      this.logger.warn(`site maintenance blocked transport=http path=${path}`);
    }
    throw new ServiceUnavailableException({
      code: ErrCode.SERVICE_MAINTENANCE,
      message: MAINTENANCE_MESSAGE,
      data: null,
    });
  }
}
