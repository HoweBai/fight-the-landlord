import 'reflect-metadata';
import { Logger, Module, ValidationPipe, type DynamicModule, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { AddressInfo } from 'node:net';
import type { Redis } from 'ioredis';
import type { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ErrCode } from '@fight-the-landlord/protocol';
import { ReconcileService, type OrphanReconcileReport } from '../src/reconcile/reconcile.service';
import {
  ORPHAN_BINDINGS_COUNT_FRESH_SQL,
  ORPHAN_BINDINGS_COUNT_SQL,
  ORPHAN_BINDINGS_LIST_FRESH_SQL,
  ORPHAN_BINDINGS_LIST_SQL,
  ORPHAN_FRESH_WINDOW_MINUTES,
  ORPHAN_WALLETS_COUNT_FRESH_SQL,
  ORPHAN_WALLETS_COUNT_SQL,
  ORPHAN_WALLETS_LIST_FRESH_SQL,
  ORPHAN_WALLETS_LIST_SQL,
} from '../src/reconcile/orphan-reconcile.sql';
import { AdminFinanceController } from '../src/admin/admin-finance.controller';
import { FinanceQueryService } from '../src/admin/finance-query.service';
import { ReverseService } from '../src/admin/reverse.service';
import { ApplyService } from '../src/apply/apply.service';
import { RecordsReconcileService } from '../src/reconcile/records-reconcile.service';
import type { ConfigCacheService } from '../src/config/config-cache.service';

interface BindingRow {
  ownerId: string;
  agentId: string;
  boundAt: Date;
  ageSeconds: number;
}
interface WalletRow {
  ownerId: string;
  ownerType: string;
  balance: number;
  updatedAt: Date;
  ageSeconds: number;
}

class FakeOrphanDb {
  bindings: BindingRow[] = [];
  wallets: WalletRow[] = [];
  queries: Array<{ sql: string; params: unknown[] }> = [];
  /** 注入畸形回执行（严格读测试）。 */
  override?: (sql: string) => unknown[] | undefined;

  get dataSource(): DataSource {
    return this as unknown as DataSource;
  }

  async query(sql: string, params: unknown[] = []): Promise<unknown> {
    this.queries.push({ sql, params });
    if (!sql.trimStart().toUpperCase().startsWith('SELECT')) {
      throw new Error(`只读对账不得执行非 SELECT SQL：${sql}`);
    }
    const over = this.override?.(sql);
    if (over !== undefined) return over;
    const aged = (ageSeconds: number) => ageSeconds >= ORPHAN_FRESH_WINDOW_MINUTES * 60;
    if (sql === ORPHAN_BINDINGS_LIST_SQL || sql === ORPHAN_BINDINGS_LIST_FRESH_SQL) {
      const fresh = sql === ORPHAN_BINDINGS_LIST_FRESH_SQL;
      return this.bindings
        .filter((r) => fresh || aged(r.ageSeconds))
        .sort((a, b) => b.boundAt.getTime() - a.boundAt.getTime() || a.ownerId.localeCompare(b.ownerId))
        .slice(0, Number(params[0]))
        .map((r) => ({
          ownerId: r.ownerId,
          agentId: r.agentId,
          boundAt: r.boundAt,
          ageSeconds: r.ageSeconds,
        }));
    }
    if (sql === ORPHAN_BINDINGS_COUNT_SQL || sql === ORPHAN_BINDINGS_COUNT_FRESH_SQL) {
      const fresh = sql === ORPHAN_BINDINGS_COUNT_FRESH_SQL;
      return [{ total: this.bindings.filter((r) => fresh || aged(r.ageSeconds)).length }];
    }
    if (sql === ORPHAN_WALLETS_LIST_SQL || sql === ORPHAN_WALLETS_LIST_FRESH_SQL) {
      const fresh = sql === ORPHAN_WALLETS_LIST_FRESH_SQL;
      return this.wallets
        .filter((r) => r.ownerType === 'user' && (fresh || aged(r.ageSeconds)))
        .sort((a, b) => a.ownerId.localeCompare(b.ownerId))
        .slice(0, Number(params[0]))
        .map((r) => ({
          ownerId: r.ownerId,
          balance: r.balance,
          updatedAt: r.updatedAt,
          ageSeconds: r.ageSeconds,
        }));
    }
    if (sql === ORPHAN_WALLETS_COUNT_SQL || sql === ORPHAN_WALLETS_COUNT_FRESH_SQL) {
      const fresh = sql === ORPHAN_WALLETS_COUNT_FRESH_SQL;
      return [
        {
          total: this.wallets.filter((r) => r.ownerType === 'user' && (fresh || aged(r.ageSeconds))).length,
        },
      ];
    }
    throw new Error(`FakeOrphanDb 未识别的 SQL：${sql}`);
  }
}

const T0 = Date.parse('2026-10-06T04:00:00.000Z');
function seedAll(db: FakeOrphanDb): void {
  db.bindings = [
    { ownerId: 'u-old', agentId: 'a1', boundAt: new Date(T0 - 3_600_000), ageSeconds: 3600 },
    { ownerId: 'u-fresh', agentId: 'a2', boundAt: new Date(T0 - 60_000), ageSeconds: 60 },
  ];
  db.wallets = [
    { ownerId: 'u-old', ownerType: 'user', balance: 5, updatedAt: new Date(T0 - 3_600_000), ageSeconds: 3600 },
    { ownerId: '=cmd()', ownerType: 'user', balance: 1, updatedAt: new Date(T0 - 7_200_000), ageSeconds: 7200 },
    { ownerId: 'u-fresh2', ownerType: 'user', balance: 6, updatedAt: new Date(T0 - 30_000), ageSeconds: 30 },
    { ownerId: 'bot-1', ownerType: 'robot', balance: 999, updatedAt: new Date(T0 - 3_600_000), ageSeconds: 3600 },
  ];
}

const READ_AUTH = { 'x-admin': '1' };

@Module({})
class OrphanProbeModule {
  static wiring(db: FakeOrphanDb, svc: ReconcileService): DynamicModule {
    return {
      module: OrphanProbeModule,
      controllers: [AdminFinanceController],
      providers: [
        { provide: FinanceQueryService, useValue: {} as FinanceQueryService },
        { provide: ReverseService, useValue: {} as ReverseService },
        { provide: ApplyService, useValue: {} as ApplyService },
        {
          provide: ReconcileService,
          useValue: {
            collectOrphans: (opts: { limit: number; includeFresh: boolean }) => svc.collectOrphans(opts),
            getStatus: () => svc.getStatus(),
            runReconcileOnce: () => svc.runReconcileOnce(),
          } as unknown as ReconcileService,
        },
        { provide: RecordsReconcileService, useValue: { getStatus: () => ({}) } as unknown as RecordsReconcileService },
      ],
    };
  }
}

interface RawRes {
  status: number;
  headers: Headers;
  text: string;
  buffer: Buffer;
  json: any;
}

let app: INestApplication;
let baseUrl = '';
const ctx: { db: FakeOrphanDb; svc: ReconcileService } = {
  db: new FakeOrphanDb(),
  svc: null as unknown as ReconcileService,
};

async function request(path: string, headers: Record<string, string> = READ_AUTH): Promise<RawRes> {
  const res = await fetch(`${baseUrl}${path}`, { headers });
  const buffer = Buffer.from(await res.arrayBuffer());
  const text = buffer.toString('utf-8');
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, headers: res.headers, text, buffer, json };
}

beforeAll(async () => {
  const probeDs = {
    query: (sql: string, params: unknown[] = []) => ctx.db.query(sql, params),
  } as unknown as DataSource;
  ctx.svc = new ReconcileService(
    probeDs,
    {} as Redis,
    { reconcileIntervalMs: () => 3_600_000 } as unknown as ConfigCacheService,
  );
  app = await NestFactory.create(OrphanProbeModule.wiring(ctx.db, ctx.svc), { logger: false });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.setGlobalPrefix('api');
  await app.listen(0, '127.0.0.1');
  baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
});

afterAll(async () => {
  await app.close();
});

beforeEach(() => {
  ctx.db = new FakeOrphanDb();
  seedAll(ctx.db);
});

function mkService(db: FakeOrphanDb): ReconcileService {
  return new ReconcileService(
    db as unknown as DataSource,
    {} as Redis,
    { reconcileIntervalMs: () => 3_600_000 } as unknown as ConfigCacheService,
  );
}

describe('孤儿只读对账 SQL/服务（第十四批）', () => {
  it('SQL 常量 pinned：只读 SELECT、owner_type=user、15 分钟时窗、新鲜变体无时窗', () => {
    expect(ORPHAN_FRESH_WINDOW_MINUTES).toBe(15);
    expect(ORPHAN_BINDINGS_LIST_SQL).toBe(
      'SELECT b.`owner_id` AS `ownerId`, b.`agent_id` AS `agentId`, b.`bound_at` AS `boundAt`, TIMESTAMPDIFF(SECOND, b.`bound_at`, NOW(3)) AS `ageSeconds` FROM `agent_bindings` b LEFT JOIN `users` u ON u.`id` = b.`owner_id` WHERE u.`id` IS NULL AND b.`bound_at` < NOW(3) - INTERVAL 15 MINUTE ORDER BY b.`bound_at` DESC, b.`owner_id` ASC LIMIT ?',
    );
    expect(ORPHAN_BINDINGS_LIST_FRESH_SQL).toBe(
      'SELECT b.`owner_id` AS `ownerId`, b.`agent_id` AS `agentId`, b.`bound_at` AS `boundAt`, TIMESTAMPDIFF(SECOND, b.`bound_at`, NOW(3)) AS `ageSeconds` FROM `agent_bindings` b LEFT JOIN `users` u ON u.`id` = b.`owner_id` WHERE u.`id` IS NULL ORDER BY b.`bound_at` DESC, b.`owner_id` ASC LIMIT ?',
    );
    expect(ORPHAN_BINDINGS_COUNT_SQL).toBe(
      'SELECT COUNT(*) AS `total` FROM `agent_bindings` b LEFT JOIN `users` u ON u.`id` = b.`owner_id` WHERE u.`id` IS NULL AND b.`bound_at` < NOW(3) - INTERVAL 15 MINUTE',
    );
    expect(ORPHAN_BINDINGS_COUNT_FRESH_SQL).toBe(
      'SELECT COUNT(*) AS `total` FROM `agent_bindings` b LEFT JOIN `users` u ON u.`id` = b.`owner_id` WHERE u.`id` IS NULL',
    );
    expect(ORPHAN_WALLETS_LIST_SQL).toBe(
      "SELECT a.`owner_id` AS `ownerId`, a.`balance` AS `balance`, a.`updated_at` AS `updatedAt`, TIMESTAMPDIFF(SECOND, a.`updated_at`, NOW(3)) AS `ageSeconds` FROM `currency_accounts` a LEFT JOIN `users` u ON u.`id` = a.`owner_id` WHERE a.`owner_type` = 'user' AND u.`id` IS NULL AND a.`updated_at` < NOW(3) - INTERVAL 15 MINUTE ORDER BY a.`owner_id` ASC LIMIT ?",
    );
    expect(ORPHAN_WALLETS_LIST_FRESH_SQL).toBe(
      "SELECT a.`owner_id` AS `ownerId`, a.`balance` AS `balance`, a.`updated_at` AS `updatedAt`, TIMESTAMPDIFF(SECOND, a.`updated_at`, NOW(3)) AS `ageSeconds` FROM `currency_accounts` a LEFT JOIN `users` u ON u.`id` = a.`owner_id` WHERE a.`owner_type` = 'user' AND u.`id` IS NULL ORDER BY a.`owner_id` ASC LIMIT ?",
    );
    expect(ORPHAN_WALLETS_COUNT_SQL).toBe(
      "SELECT COUNT(*) AS `total` FROM `currency_accounts` a LEFT JOIN `users` u ON u.`id` = a.`owner_id` WHERE a.`owner_type` = 'user' AND u.`id` IS NULL AND a.`updated_at` < NOW(3) - INTERVAL 15 MINUTE",
    );
    expect(ORPHAN_WALLETS_COUNT_FRESH_SQL).toBe(
      "SELECT COUNT(*) AS `total` FROM `currency_accounts` a LEFT JOIN `users` u ON u.`id` = a.`owner_id` WHERE a.`owner_type` = 'user' AND u.`id` IS NULL",
    );
    for (const sql of [
      ORPHAN_BINDINGS_LIST_SQL,
      ORPHAN_BINDINGS_LIST_FRESH_SQL,
      ORPHAN_BINDINGS_COUNT_SQL,
      ORPHAN_BINDINGS_COUNT_FRESH_SQL,
      ORPHAN_WALLETS_LIST_SQL,
      ORPHAN_WALLETS_LIST_FRESH_SQL,
      ORPHAN_WALLETS_COUNT_SQL,
      ORPHAN_WALLETS_COUNT_FRESH_SQL,
    ]) {
      expect(sql).toMatch(/^SELECT /);
      expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE|DROP|ALTER)\b/i);
    }
  });

  it('collectOrphans：默认 15 分钟时窗/owner_type=user/includeFresh/limit 截断/空结果/严格读异常', async () => {
    const db = new FakeOrphanDb();
    seedAll(db);
    const svc = mkService(db);
    const def: OrphanReconcileReport = await svc.collectOrphans({ limit: 50, includeFresh: false });
    expect(def.freshnessWindowMinutes).toBe(15);
    expect(def.includeFresh).toBe(false);
    expect(def.orphanBindings).toEqual({
      total: 1,
      items: [
        {
          ownerId: 'u-old',
          agentId: 'a1',
          boundAt: Date.parse('2026-10-06T03:00:00.000Z'),
          ageSeconds: 3600,
        },
      ],
      truncated: false,
    });
    expect(def.orphanWallets.total).toBe(2);
    expect(def.orphanWallets.items.map((x) => x.ownerId).sort()).toEqual(['=cmd()', 'u-old']);
    expect(def.orphanWallets.items.find((x) => x.ownerId === 'u-old')).toEqual({
      ownerId: 'u-old',
      balance: 5,
      updatedAt: Date.parse('2026-10-06T03:00:00.000Z'),
      ageSeconds: 3600,
    });

    const all = await svc.collectOrphans({ limit: 50, includeFresh: true });
    expect(all.includeFresh).toBe(true);
    expect(all.orphanBindings.total).toBe(2);
    expect(all.orphanBindings.items.map((x) => x.ownerId)).toEqual(['u-fresh', 'u-old']);
    expect(all.orphanWallets.total).toBe(3); // robot 被 owner_type='user' 排除
    expect(all.orphanWallets.items.some((x) => x.ownerId === 'bot-1')).toBe(false);

    const cut = await svc.collectOrphans({ limit: 1, includeFresh: true });
    expect(cut.orphanBindings.items).toHaveLength(1);
    expect(cut.orphanBindings.total).toBe(2);
    expect(cut.orphanBindings.truncated).toBe(true);
    expect(cut.orphanWallets.items).toHaveLength(1);
    expect(cut.orphanWallets.truncated).toBe(true);

    // 空结果
    const emptyDb = new FakeOrphanDb();
    const empty = await mkService(emptyDb).collectOrphans({ limit: 50, includeFresh: false });
    expect(empty.orphanBindings).toEqual({ total: 0, items: [], truncated: false });
    expect(empty.orphanWallets).toEqual({ total: 0, items: [], truncated: false });

    // 严格读：COUNT 非恰一行 / 时间非法 / 计数非法
    const badDb = new FakeOrphanDb();
    badDb.override = (sql) =>
      sql === ORPHAN_BINDINGS_COUNT_SQL ? [{ total: 1 }, { total: 2 }] : undefined;
    await expect(mkService(badDb).collectOrphans({ limit: 50, includeFresh: false })).rejects.toThrow(
      '应恰回一行',
    );
    const badTime = new FakeOrphanDb();
    badTime.override = (sql) =>
      sql === ORPHAN_BINDINGS_LIST_SQL
        ? [{ ownerId: 'u', agentId: 'a', boundAt: 'not-a-date', ageSeconds: 3600 }]
        : sql === ORPHAN_BINDINGS_COUNT_SQL
          ? [{ total: 1 }]
          : sql === ORPHAN_WALLETS_COUNT_SQL
            ? [{ total: 0 }]
            : sql === ORPHAN_WALLETS_LIST_SQL
              ? []
              : undefined;
    await expect(mkService(badTime).collectOrphans({ limit: 50, includeFresh: false })).rejects.toThrow(
      '不是有限毫秒',
    );
  });
});

describe('GET /api/admin/wallet/reconcile/orphans[/.csv]（真 Nest 管线）', () => {
  it('JSON 默认时窗 / includeFresh / limit 截断 / 校验 400 先于查库 / 缺 x-admin 401', async () => {
    const res = await request('/api/admin/wallet/reconcile/orphans');
    expect(res.status).toBe(200);
    expect(res.json.code).toBe(ErrCode.OK);
    expect(res.json.data.includeFresh).toBe(false);
    expect(res.json.data.freshnessWindowMinutes).toBe(15);
    expect(res.json.data.orphanBindings.total).toBe(1);
    expect(res.json.data.orphanBindings.truncated).toBe(false);
    expect(res.json.data.orphanWallets.total).toBe(2);

    const fresh = await request('/api/admin/wallet/reconcile/orphans?includeFresh=true');
    expect(fresh.status).toBe(200);
    expect(fresh.json.data.includeFresh).toBe(true);
    expect(fresh.json.data.orphanBindings.total).toBe(2);
    expect(fresh.json.data.orphanWallets.total).toBe(3);

    const cut = await request('/api/admin/wallet/reconcile/orphans?limit=1&includeFresh=true');
    expect(cut.status).toBe(200);
    expect(cut.json.data.orphanBindings.items).toHaveLength(1);
    expect(cut.json.data.orphanBindings.truncated).toBe(true);
    expect(cut.json.data.orphanWallets.truncated).toBe(true);

    const before = ctx.db.queries.length;
    for (const [q, message] of [
      ['limit=0', 'limit 非法：须为 1–200 的整数'],
      ['limit=201', 'limit 非法：须为 1–200 的整数'],
      ['limit=abc', 'limit 非法：须为 1–200 的整数'],
      ['includeFresh=yes', 'includeFresh 非法：须为 true 或 false'],
      ['includeFresh=1', 'includeFresh 非法：须为 true 或 false'],
      ['x=1', '未知查询参数：x'],
    ] as const) {
      const bad = await request(`/api/admin/wallet/reconcile/orphans?${q}`);
      expect(bad.status, q).toBe(400);
      expect(bad.json, q).toEqual({ code: ErrCode.BAD_PARAM, message, data: null });
    }
    expect(ctx.db.queries.length).toBe(before); // 校验先于查库：零查询

    const noAdmin = await request('/api/admin/wallet/reconcile/orphans', {});
    expect(noAdmin.status).toBe(401);
  });

  it('CSV：BOM/CRLF/表头/绑定与钱包行/公式消毒/文件名', async () => {
    const res = await request('/api/admin/wallet/reconcile/orphans.csv?includeFresh=true');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(res.headers.get('content-disposition')).toMatch(
      /^attachment; filename="orphan-reconcile-\d{8}-\d{6}\.csv"$/,
    );
    expect([res.buffer[0], res.buffer[1], res.buffer[2]]).toEqual([0xef, 0xbb, 0xbf]);
    const lines = res.text.split('\r\n');
    expect(lines[0]).toBe('\uFEFFkind,owner_id,agent_id,balance,bound_at,updated_at,age_seconds');
    // 绑定两行（u-fresh 新 → u-old 旧），钱包三行（按 owner_id 升序：'=cmd()' < 'u-fresh2' < 'u-old'）
    expect(lines[1]).toContain('binding,u-fresh,a2,,');
    expect(lines[2]).toContain('binding,u-old,a1,,');
    expect(lines[3]).toContain("wallet,'=cmd(),,1,,");
    expect(lines[4]).toContain('wallet,u-fresh2,,6,,');
    expect(lines[5]).toContain('wallet,u-old,,5,,');
    expect(res.text.endsWith('\r\n')).toBe(true);
    expect(lines.filter((l) => l.length > 0)).toHaveLength(6); // 表头 + 5 行

    const fresh = await request('/api/admin/wallet/reconcile/orphans.csv');
    expect(fresh.status).toBe(200);
    expect(fresh.text.split('\r\n').filter((l) => l.length > 0)).toHaveLength(4); // 表头 + 1 绑定 + 2 钱包
    const bad = await request('/api/admin/wallet/reconcile/orphans.csv?limit=0');
    expect(bad.status).toBe(400);
    expect(bad.json.message).toBe('limit 非法：须为 1–200 的整数');
  });
});
