import { Injectable, Logger } from '@nestjs/common';
import { ConfigCacheService } from '../config/config-cache.service';
import { FAIL_CLOSED_WARN_INTERVAL_MS, parseFailClosedEnv } from './fail-closed-env';

/** 端标识值（§0 钉子：头值/字段恰 `app`/`h5` 小写；其余一律未识别）。 */
export function classifyClientPlatform(raw: unknown): 'app' | 'h5' | null {
  return raw === 'app' || raw === 'h5' ? raw : null;
}

/** 端 → 配置键（第 43/44 键逐字；两键独立 —— 不由任何单一开关塌缩代管）。 */
const KEY_BY_PLATFORM = { app: 'client.appEnabled', h5: 'client.h5Enabled' } as const;

/**
 * 端闸冷启 break-glass 环境变量（第十批；按端两个独立 env —— 保留「两键独立、不由单一开关
 * 塌缩」不变式；用户 2027-01-01 裁决）。裸字符串供 compose/k8s/测试同名引用。
 */
export const CLIENT_APP_FAIL_CLOSED_ENV = 'CLIENT_APP_FAIL_CLOSED';
export const CLIENT_H5_FAIL_CLOSED_ENV = 'CLIENT_H5_FAIL_CLOSED';

const ENV_BY_PLATFORM = {
  app: CLIENT_APP_FAIL_CLOSED_ENV,
  h5: CLIENT_H5_FAIL_CLOSED_ENV,
} as const;

/**
 * 端闸判定（客户端接入片 T5；socket 侧 T6 复用同一服务与同一分类器）。
 *
 * ⚠️ **软开关定位**（设计 §三/§七）：端标识是客户端**自报**值、不做验真、可伪造 ——
 * 本服务是 ops 控制手段，**不是**安全边界（安全面归鉴权/风控既有机制）。
 *
 * 判定（第十批补冷启 break-glass）：
 *  - `snapshotOrNull() !== null`：按快照 per-key（仅「拉到过且值恰为 `false`」才关；
 *    键缺/坏值一律放行）—— **完全忽略 env**（last-good 同样以快照为准）；
 *  - `snapshotOrNull() === null`（冷启未拉到）：
 *    - 对应端 env 严格真值（未设/空串=关；trim+lowercase 后仅 `1`/`true` 开；其它非空值
 *      按关并启动 warn，不回显值）⇒ 按关闭拦截（限频 5s 状态 warn，按端独立、首次必打）；
 *    - 否则放行（既有 fail-open 行为）；
 *  - 两端 env 独立：`CLIENT_APP_FAIL_CLOSED` 只影响 app、`CLIENT_H5_FAIL_CLOSED` 只影响 h5。
 * 环境变量在构造时读取一次（生产修改需重建容器 / 滚动重启 Pod）。
 *
 * 消费形态：`ClientGateMiddleware`（HTTP 第 0 步）与 T6 的 socket 握手闸。
 */
@Injectable()
export class ClientGateService {
  private readonly logger = new Logger(ClientGateService.name);
  private readonly failClosedByPlatform: Record<'app' | 'h5', boolean>;
  private readonly lastBreakGlassWarnAt: Record<'app' | 'h5', number> = {
    app: Number.NEGATIVE_INFINITY,
    h5: Number.NEGATIVE_INFINITY,
  };

  constructor(private readonly cache: ConfigCacheService) {
    const flags = { app: false, h5: false };
    for (const platform of ['app', 'h5'] as const) {
      const envName = ENV_BY_PLATFORM[platform];
      const parsed = parseFailClosedEnv(process.env[envName]);
      flags[platform] = parsed.enabled;
      if (parsed.invalid) {
        this.logger.warn(
          `${envName} ignored: value is not one of 1|true (break-glass disabled)`,
        );
      } else if (parsed.enabled) {
        this.logger.warn(
          `client gate break-glass enabled: ${envName}=on (rejects ${platform} only while config snapshot is unavailable)`,
        );
      }
    }
    this.failClosedByPlatform = flags;
  }

  /** 闸判定：快照存在按快照 per-key；快照 null 且对应端 break-glass 真值 ⇒ 拒绝；否则放行。 */
  allows(platform: 'app' | 'h5'): boolean {
    const snap = this.cache.snapshotOrNull();
    if (snap === null) {
      if (!this.failClosedByPlatform[platform]) return true;
      const now = Date.now();
      if (now - this.lastBreakGlassWarnAt[platform] >= FAIL_CLOSED_WARN_INTERVAL_MS) {
        this.lastBreakGlassWarnAt[platform] = now;
        this.logger.warn(
          `client gate break-glass active: config snapshot unavailable — rejecting ${platform} (${ENV_BY_PLATFORM[platform]})`,
        );
      }
      return false;
    }
    return snap[KEY_BY_PLATFORM[platform]]?.value !== false;
  }
}
