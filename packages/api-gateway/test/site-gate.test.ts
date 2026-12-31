/**
 * SiteGateService 维护闸 break-glass（SITE_MAINTENANCE_FAIL_CLOSED）单测：
 * 严格 env 解析、快照 null/有快照优先/ last-good、启动与状态 warn（限频、不回显值）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { createCapturingSink, createRedactingLogger } from '@fight-the-landlord/shared';
import type { ConfigSnapshot } from '@fight-the-landlord/protocol';
import {
  BREAK_GLASS_ENV,
  SiteGateService,
  parseBreakGlassEnv,
} from '../src/auth/site-gate.service';
import type { ConfigCacheService } from '../src/config/config-cache.service';

const ENV = BREAK_GLASS_ENV;
const prevEnv = process.env[ENV];

const snapWith = (value: unknown): ConfigSnapshot =>
  ({ 'site.maintenanceEnabled': { value, version: 1 } }) as unknown as ConfigSnapshot;

function makeService(holder: { snap: ConfigSnapshot | null }): SiteGateService {
  return new SiteGateService({
    snapshotOrNull: () => holder.snap,
  } as unknown as ConfigCacheService);
}

function warns(records: unknown[]): Array<Record<string, unknown>> {
  return (records as Array<{ level?: string } & Record<string, unknown>>).filter(
    (r) => r.level === 'warn',
  );
}
const textOf = (r: unknown): string => JSON.stringify(r);

describe('parseBreakGlassEnv：严格真值解析', () => {
  it('未设/空串 ⇒ 未启用非非法；1/true（trim+大小写）⇒ enabled；其余非空 ⇒ invalid 且禁用', () => {
    expect(parseBreakGlassEnv(undefined)).toEqual({ enabled: false, invalid: false });
    expect(parseBreakGlassEnv(null)).toEqual({ enabled: false, invalid: false });
    expect(parseBreakGlassEnv('')).toEqual({ enabled: false, invalid: false });
    for (const raw of ['1', 'true', 'TRUE', 'True', ' true ', '\ttrue\n']) {
      expect(parseBreakGlassEnv(raw), raw).toEqual({ enabled: true, invalid: false });
    }
    for (const raw of [' ', '0', 'false', 'FALSE', 'on', 'yes', '2', 'enabled', 't']) {
      expect(parseBreakGlassEnv(raw), raw).toEqual({ enabled: false, invalid: true });
    }
  });
});

describe('SiteGateService：break-glass 语义与日志', () => {
  beforeEach(() => {
    delete process.env[ENV];
    Logger.overrideLogger(new Logger());
  });

  afterEach(() => {
    Logger.overrideLogger(new Logger());
    vi.restoreAllMocks();
    if (prevEnv === undefined) delete process.env[ENV];
    else process.env[ENV] = prevEnv;
  });

  it('env 未设/空串 + 快照 null ⇒ false 且无任何 warn', () => {
    for (const raw of [undefined, ''] as const) {
      if (raw === undefined) delete process.env[ENV];
      else process.env[ENV] = raw;
      const { sink, records } = createCapturingSink();
      Logger.overrideLogger(createRedactingLogger(sink, { service: 'api-gateway' }));
      const svc = makeService({ snap: null });
      expect(svc.maintenanceEnabled()).toBe(false);
      expect(warns(records)).toHaveLength(0);
    }
  });

  it('非法非空值 + 快照 null ⇒ false + 启动 ignored warn 1 条且不回显原始值、无状态 warn', () => {
    process.env[ENV] = 'secret-ish';
    const { sink, records } = createCapturingSink();
    Logger.overrideLogger(createRedactingLogger(sink, { service: 'api-gateway' }));
    const svc = makeService({ snap: null });
    expect(svc.maintenanceEnabled()).toBe(false);
    const w = warns(records);
    expect(w).toHaveLength(1);
    expect(textOf(w[0])).toContain('ignored');
    expect(textOf(w[0])).not.toContain('secret-ish');
  });

  it('env=1/true + 快照 null ⇒ true；启动 enabled warn 1 条 + 状态 active warn 首次必打（Date.now=0）且 5s 限频', () => {
    process.env[ENV] = '1';
    const now = vi.spyOn(Date, 'now').mockReturnValue(0);
    const { sink, records } = createCapturingSink();
    Logger.overrideLogger(createRedactingLogger(sink, { service: 'api-gateway' }));
    const svc = makeService({ snap: null });
    expect(svc.maintenanceEnabled()).toBe(true);
    expect(svc.maintenanceEnabled()).toBe(true);
    expect(svc.maintenanceEnabled()).toBe(true);
    const all = warns(records);
    expect(all.filter((r) => textOf(r).includes('break-glass enabled'))).toHaveLength(1);
    expect(all.filter((r) => textOf(r).includes('break-glass active'))).toHaveLength(1);
    now.mockReturnValue(4_999);
    expect(svc.maintenanceEnabled()).toBe(true);
    expect(warns(records).filter((r) => textOf(r).includes('break-glass active'))).toHaveLength(1);
    now.mockReturnValue(5_000);
    expect(svc.maintenanceEnabled()).toBe(true);
    expect(warns(records).filter((r) => textOf(r).includes('break-glass active'))).toHaveLength(2);
  });

  it('env=true 形式同样生效', () => {
    process.env[ENV] = 'true';
    const svc = makeService({ snap: null });
    expect(svc.maintenanceEnabled()).toBe(true);
  });

  it('有快照优先：env 真值下快照 true/false/键缺/坏值分别按快照（不触发 break-glass 状态 warn）', () => {
    process.env[ENV] = '1';
    const holder: { snap: ConfigSnapshot | null } = { snap: snapWith(true) };
    const { sink, records } = createCapturingSink();
    Logger.overrideLogger(createRedactingLogger(sink, { service: 'api-gateway' }));
    const svc = makeService(holder);
    expect(svc.maintenanceEnabled()).toBe(true);

    holder.snap = snapWith(false);
    expect(svc.maintenanceEnabled()).toBe(false);
    holder.snap = {} as ConfigSnapshot;
    expect(svc.maintenanceEnabled()).toBe(false);
    holder.snap = snapWith('true');
    expect(svc.maintenanceEnabled()).toBe(false);
    holder.snap = snapWith(1);
    expect(svc.maintenanceEnabled()).toBe(false);
    expect(warns(records).filter((r) => textOf(r).includes('break-glass active'))).toHaveLength(0);
  });

  it('last-good 快照切换即时（env 设/未设一致）：true → false → true', () => {
    for (const env of [undefined, '1'] as const) {
      if (env === undefined) delete process.env[ENV];
      else process.env[ENV] = env;
      const holder: { snap: ConfigSnapshot | null } = { snap: snapWith(true) };
      const svc = makeService(holder);
      expect(svc.maintenanceEnabled()).toBe(true);
      holder.snap = snapWith(false);
      expect(svc.maintenanceEnabled()).toBe(false);
      holder.snap = snapWith(true);
      expect(svc.maintenanceEnabled()).toBe(true);
    }
  });

  it('env 未设 + 快照 null ⇒ false；env 未设 + 快照 true ⇒ true（既有语义）', () => {
    const holder: { snap: ConfigSnapshot | null } = { snap: null };
    const svc = makeService(holder);
    expect(svc.maintenanceEnabled()).toBe(false);
    holder.snap = snapWith(true);
    expect(svc.maintenanceEnabled()).toBe(true);
  });
});
