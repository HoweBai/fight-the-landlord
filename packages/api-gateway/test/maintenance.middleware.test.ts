import { describe, it, expect, vi, beforeEach, beforeAll, afterAll } from 'vitest';
import {
  Controller,
  Get,
  Logger,
  Module,
  Post,
  type MiddlewareConsumer,
  type NestModule,
  type INestApplication,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'node:net';
import { ErrCode, type ConfigSnapshot } from '@fight-the-landlord/protocol';
import { createCapturingSink, createRedactingLogger } from '@fight-the-landlord/shared';
import { MaintenanceMiddleware } from '../src/auth/maintenance.middleware';
import { SiteGateService } from '../src/auth/site-gate.service';
import { ConfigCacheService } from '../src/config/config-cache.service';
import { maintenanceBlockedTotal } from '../src/metrics/maintenance.metrics';

const makeCache = (snap: ConfigSnapshot | null) =>
  ({ snapshotOrNull: () => snap }) as unknown as ConfigCacheService;
const snapWith = (value: unknown): ConfigSnapshot =>
  ({ 'site.maintenanceEnabled': { value, version: 1 } }) as unknown as ConfigSnapshot;

async function blocked(transport: 'http' | 'ws'): Promise<number> {
  const { values } = await maintenanceBlockedTotal.get();
  return values.find((v) => v.labels.transport === transport)?.value ?? 0;
}

describe('MaintenanceMiddleware（直驱）', () => {
  beforeEach(() => {
    maintenanceBlockedTotal.reset();
  });

  const run = (path: string, snapshot: ConfigSnapshot | null, method = 'GET') => {
    const mw = new MaintenanceMiddleware(new SiteGateService(makeCache(snapshot)));
    const next = vi.fn();
    try {
      mw.use({ originalUrl: path, url: path, method, headers: {} } as never, {} as never, next);
      return { err: null, next };
    } catch (err) {
      return { err, next };
    }
  };

  it('维护关/快照 null/缺键/坏值 ⇒ 放行', () => {
    for (const snap of [
      null,
      snapWith(false),
      {} as ConfigSnapshot,
      snapWith('true'),
      snapWith(1),
    ]) {
      const { err, next } = run('/api/rooms', snap);
      expect(err).toBeNull();
      expect(next).toHaveBeenCalledTimes(1);
    }
  });

  it('维护开 ⇒ 普通路径 503 + 精确信封；计数 +1；warn 含 path 不含 query', () => {
    const { sink, records } = createCapturingSink();
    Logger.overrideLogger(createRedactingLogger(sink, { service: 'api-gateway' }));
    const mw = new MaintenanceMiddleware(new SiteGateService(makeCache(snapWith(true))));
    let caught: unknown = null;
    try {
      mw.use({ originalUrl: '/api/rooms/abc?secret=1', url: '/api/rooms/abc?secret=1', method: 'GET', headers: {} } as never, {} as never, vi.fn());
    } catch (e) {
      caught = e;
    }
    Logger.overrideLogger(new Logger());
    const exc = caught as { getStatus(): number; getResponse(): unknown };
    expect(exc.getStatus()).toBe(503);
    expect(exc.getResponse()).toEqual({
      code: ErrCode.SERVICE_MAINTENANCE,
      message: '系统维护中，请稍后再试',
      data: null,
    });
    const warn = (records as Array<{ level: string; msg?: string; message?: string; fields?: Record<string, unknown> }>).find((r) => r.level === 'warn');
    const warnText = JSON.stringify(warn);
    expect(warnText).toContain('/api/rooms/abc');
    expect(warnText).not.toContain('secret');
  });

  it('豁免 5 路径放行；近邻/代理路径被拦', async () => {
    for (const path of [
      '/api/admin/config',
      '/api/health',
      '/api/health/live',
      '/api/config',
      '/api/config/boot',
    ]) {
      const { err, next } = run(path, snapWith(true));
      expect(err, path).toBeNull();
      expect(next).toHaveBeenCalledTimes(1);
    }
    for (const path of [
      '/api/healthz',
      '/api/configx',
      '/api/adminx',
      '/api/agent/login',
      '/api/auth/login',
    ]) {
      const { err } = run(path, snapWith(true));
      expect((err as { getStatus(): number }).getStatus(), path).toBe(503);
    }
    expect(await blocked('http')).toBe(5);
  });

  it('维护开多次请求：计数每次增；warn 5s 限频采样（实例字段）', async () => {
    const { sink, records } = createCapturingSink();
    Logger.overrideLogger(createRedactingLogger(sink, { service: 'api-gateway' }));
    const mw = new MaintenanceMiddleware(new SiteGateService(makeCache(snapWith(true))));
    const req = { originalUrl: '/api/rooms', url: '/api/rooms', method: 'GET', headers: {} } as never;
    for (let i = 0; i < 5; i += 1) {
      expect(() => mw.use(req, {} as never, vi.fn())).toThrow();
    }
    Logger.overrideLogger(new Logger());
    expect(await blocked('http')).toBe(5);
    const warns = (records as Array<{ level: string }>).filter((r) => r.level === 'warn');
    expect(warns.length).toBe(1);
  });

  it('快照切换即时（同一实例）：开→关→开', async () => {
    let snapshot: ConfigSnapshot | null = snapWith(false);
    const cache = { snapshotOrNull: () => snapshot } as unknown as ConfigCacheService;
    const mw = new MaintenanceMiddleware(new SiteGateService(cache));
    const req = { originalUrl: '/api/rooms', url: '/api/rooms', method: 'GET', headers: {} } as never;
    expect(() => mw.use(req, {} as never, vi.fn())).not.toThrow();
    snapshot = snapWith(true);
    expect(() => mw.use(req, {} as never, vi.fn())).toThrow();
    snapshot = snapWith(false);
    expect(() => mw.use(req, {} as never, vi.fn())).not.toThrow();
  });
});

@Controller()
class ProbeController {
  @Post('auth/login')
  login() {
    return { code: 0 };
  }
  @Get('rooms')
  rooms() {
    return { code: 0 };
  }
  @Get('health')
  health() {
    return { ok: true };
  }
}

const probeState: { snapshot: ConfigSnapshot | null } = { snapshot: null };

@Module({
  controllers: [ProbeController],
  providers: [
    {
      provide: ConfigCacheService,
      useValue: { snapshotOrNull: () => probeState.snapshot } as unknown as ConfigCacheService,
    },
    SiteGateService,
    MaintenanceMiddleware,
  ],
})
class ProbeModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(MaintenanceMiddleware).forRoutes('{/*splat}');
  }
}

describe('MaintenanceMiddleware 真 Nest 链（enableCors + OPTIONS）', () => {
  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [ProbeModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.enableCors({ exposedHeaders: ['X-Trace-Id'] });
    await app.init();
    await app.listen(0, '127.0.0.1');
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await app?.close();
  });
  beforeEach(() => {
    probeState.snapshot = snapWith(true);
  });

  it('维护开：POST /api/auth/login ⇒ 503 + 10009 信封；GET /api/health 豁免 ⇒ 200', async () => {
    const blockedRes = await fetch(`${baseUrl}/api/auth/login`, { method: 'POST' });
    expect(blockedRes.status).toBe(503);
    expect(await blockedRes.json()).toEqual({
      code: ErrCode.SERVICE_MAINTENANCE,
      message: '系统维护中，请稍后再试',
      data: null,
    });
    const health = await fetch(`${baseUrl}/api/health`);
    expect(health.status).toBe(200);
  });

  it('维护开：OPTIONS 预检被 cors 短路（204，不改写为 503）', async () => {
    const preflight = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://h5.example.com',
        'Access-Control-Request-Method': 'POST',
      },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBeTruthy();
  });
});
