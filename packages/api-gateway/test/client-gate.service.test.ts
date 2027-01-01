/**
 * ClientGateService 冷启 fail-closed（第十批）：按端两个独立 env
 * `CLIENT_APP_FAIL_CLOSED` / `CLIENT_H5_FAIL_CLOSED`（严格 1|true；仅快照 null 生效；
 * 有快照完全忽略 env；启动/按端 5s 限频状态 warn，不回显值）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { createCapturingSink, createRedactingLogger } from '@fight-the-landlord/shared';
import type { ConfigSnapshot } from '@fight-the-landlord/protocol';
import {
  CLIENT_APP_FAIL_CLOSED_ENV,
  CLIENT_H5_FAIL_CLOSED_ENV,
  ClientGateService,
} from '../src/auth/client-gate.service';
import type { ConfigCacheService } from '../src/config/config-cache.service';

const ENV_APP = CLIENT_APP_FAIL_CLOSED_ENV;
const ENV_H5 = CLIENT_H5_FAIL_CLOSED_ENV;
const prevApp = process.env[ENV_APP];
const prevH5 = process.env[ENV_H5];

const snapshotWith = (over: Record<string, unknown> = {}): ConfigSnapshot => {
  const config = {} as ConfigSnapshot;
  for (const [key, value] of Object.entries(over)) {
    (config as Record<string, { value: unknown; version: number }>)[key] = { value, version: 1 };
  }
  return config;
};

function makeService(holder: { snap: ConfigSnapshot | null }): ClientGateService {
  return new ClientGateService({
    snapshotOrNull: () => holder.snap,
  } as unknown as ConfigCacheService);
}

function warns(records: unknown[]): string[] {
  return (records as Array<{ level?: string } & Record<string, unknown>>)
    .filter((r) => r.level === 'warn')
    .map((r) => JSON.stringify(r));
}

describe('ClientGateService：冷启 fail-closed 按端独立 env', () => {
  beforeEach(() => {
    delete process.env[ENV_APP];
    delete process.env[ENV_H5];
    Logger.overrideLogger(new Logger());
  });

  afterEach(() => {
    Logger.overrideLogger(new Logger());
    vi.restoreAllMocks();
    if (prevApp === undefined) delete process.env[ENV_APP];
    else process.env[ENV_APP] = prevApp;
    if (prevH5 === undefined) delete process.env[ENV_H5];
    else process.env[ENV_H5] = prevH5;
  });

  it('未设/空串 + 快照 null ⇒ app/h5 均放行且无 warn', () => {
    for (const raw of [undefined, ''] as const) {
      if (raw === undefined) delete process.env[ENV_APP];
      else process.env[ENV_APP] = raw;
      const { sink, records } = createCapturingSink();
      Logger.overrideLogger(createRedactingLogger(sink, { service: 'api-gateway' }));
      const svc = makeService({ snap: null });
      expect(svc.allows('app')).toBe(true);
      expect(svc.allows('h5')).toBe(true);
      expect(warns(records)).toHaveLength(0);
    }
  });

  it('仅 h5 env 空串 + 快照 null ⇒ h5 放行且无 warn（与未设同义）', () => {
    process.env[ENV_H5] = '';
    const { sink, records } = createCapturingSink();
    Logger.overrideLogger(createRedactingLogger(sink, { service: 'api-gateway' }));
    const svc = makeService({ snap: null });
    expect(svc.allows('app')).toBe(true);
    expect(svc.allows('h5')).toBe(true);
    expect(warns(records)).toHaveLength(0);
  });

  it('仅 app env 非法非空 + null ⇒ app 仍放行、启动 ignored warn 1 条不回显值、无 active warn、h5 不受影响', () => {
    process.env[ENV_APP] = 'secret-ish';
    const { sink, records } = createCapturingSink();
    Logger.overrideLogger(createRedactingLogger(sink, { service: 'api-gateway' }));
    const svc = makeService({ snap: null });
    expect(svc.allows('app')).toBe(true);
    expect(svc.allows('h5')).toBe(true);
    const w = warns(records);
    expect(w).toHaveLength(1);
    expect(w[0]).toContain(`${ENV_APP} ignored`);
    expect(w[0]).not.toContain('secret-ish');
  });

  it('仅 app env 真值 + null ⇒ app 拒、h5 通；启动 enabled warn 1 + app active warn 首次必打(Date.now=0)且 5s 限频；h5 无 active warn', () => {
    for (const raw of ['1', 'true', ' TRUE '] as const) {
      process.env[ENV_APP] = raw;
      const now = vi.spyOn(Date, 'now').mockReturnValue(0);
      const { sink, records } = createCapturingSink();
      Logger.overrideLogger(createRedactingLogger(sink, { service: 'api-gateway' }));
      const svc = makeService({ snap: null });
      expect(svc.allows('h5')).toBe(true);
      expect(svc.allows('h5')).toBe(true);
      expect(svc.allows('app')).toBe(false);
      expect(svc.allows('app')).toBe(false);
      expect(svc.allows('app')).toBe(false);
      const active = (r: unknown[]) =>
        (r as Array<Record<string, unknown>>).filter(
          (x) => x.level === 'warn' && JSON.stringify(x).includes('break-glass active'),
        );
      expect(active(records)).toHaveLength(1);
      expect(JSON.stringify(active(records)[0])).toContain('rejecting app');
      expect(JSON.stringify(active(records)[0])).toContain(ENV_APP);
      now.mockReturnValue(4_999);
      expect(svc.allows('app')).toBe(false);
      expect(active(records)).toHaveLength(1);
      now.mockReturnValue(5_000);
      expect(svc.allows('app')).toBe(false);
      expect(active(records)).toHaveLength(2);
      const all = warns(records);
      expect(all.filter((x) => x.includes(`${ENV_APP}=on`))).toHaveLength(1);
      expect(all.some((x) => x.includes(`${ENV_H5}`))).toBe(false);
      now.mockRestore();
      Logger.overrideLogger(new Logger());
    }
  });

  it('仅 h5 env 真值 + null ⇒ h5 拒、app 通对称', () => {
    process.env[ENV_H5] = 'true';
    const { sink, records } = createCapturingSink();
    Logger.overrideLogger(createRedactingLogger(sink, { service: 'api-gateway' }));
    const svc = makeService({ snap: null });
    expect(svc.allows('app')).toBe(true);
    expect(svc.allows('h5')).toBe(false);
    const all = warns(records);
    expect(all.filter((x) => x.includes(`${ENV_H5}=on`))).toHaveLength(1);
    expect(all.some((x) => x.includes(ENV_APP))).toBe(false);
    expect(all.filter((x) => x.includes('break-glass active'))).toHaveLength(1);
  });

  it('两 env 皆真值 + null ⇒ 两端皆拒；两启动 warn 各自独立', () => {
    process.env[ENV_APP] = '1';
    process.env[ENV_H5] = '1';
    const { sink, records } = createCapturingSink();
    Logger.overrideLogger(createRedactingLogger(sink, { service: 'api-gateway' }));
    const svc = makeService({ snap: null });
    expect(svc.allows('app')).toBe(false);
    expect(svc.allows('h5')).toBe(false);
    const all = warns(records);
    expect(all.filter((x) => x.includes(`${ENV_APP}=on`))).toHaveLength(1);
    expect(all.filter((x) => x.includes(`${ENV_H5}=on`))).toHaveLength(1);
    expect(all.filter((x) => x.includes('break-glass active'))).toHaveLength(2);
  });

  it('快照存在时完全忽略 env（按快照 per-key；键缺/坏值放行；仅恰为 false 才拒；无 active warn）', () => {
    process.env[ENV_APP] = '1';
    process.env[ENV_H5] = '1';
    const holder: { snap: ConfigSnapshot | null } = {
      snap: snapshotWith({ 'client.appEnabled': true, 'client.h5Enabled': true }),
    };
    const { sink, records } = createCapturingSink();
    Logger.overrideLogger(createRedactingLogger(sink, { service: 'api-gateway' }));
    const svc = makeService(holder);
    expect(svc.allows('app')).toBe(true);
    expect(svc.allows('h5')).toBe(true);

    holder.snap = snapshotWith({ 'client.appEnabled': false, 'client.h5Enabled': true });
    expect(svc.allows('app')).toBe(false);
    expect(svc.allows('h5')).toBe(true);

    holder.snap = snapshotWith({ 'client.appEnabled': true, 'client.h5Enabled': false });
    expect(svc.allows('app')).toBe(true);
    expect(svc.allows('h5')).toBe(false);

    holder.snap = snapshotWith({});
    expect(svc.allows('app')).toBe(true);
    expect(svc.allows('h5')).toBe(true);

    holder.snap = snapshotWith({ 'client.appEnabled': 'false', 'client.h5Enabled': 0 });
    expect(svc.allows('app')).toBe(true);
    expect(svc.allows('h5')).toBe(true);
    expect(warns(records).filter((x) => x.includes('break-glass active'))).toHaveLength(0);
  });

  it('last-good 快照切换即时（env 设/未设一致）：true → false → true', () => {
    for (const env of [undefined, '1'] as const) {
      if (env === undefined) delete process.env[ENV_APP];
      else process.env[ENV_APP] = env;
      const holder: { snap: ConfigSnapshot | null } = {
        snap: snapshotWith({ 'client.appEnabled': true }),
      };
      const svc = makeService(holder);
      expect(svc.allows('app')).toBe(true);
      holder.snap = snapshotWith({ 'client.appEnabled': false });
      expect(svc.allows('app')).toBe(false);
      holder.snap = snapshotWith({ 'client.appEnabled': true });
      expect(svc.allows('app')).toBe(true);
    }
  });
});
