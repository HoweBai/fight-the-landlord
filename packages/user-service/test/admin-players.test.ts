import { describe, expect, it, vi } from 'vitest';
import { ErrCode } from '@fight-the-landlord/protocol';
import { AdminPlayersService } from '../src/players/admin-players.service';
import { AdminPlayersController } from '../src/players/admin-players.controller';
import { DomainError } from '../src/http/errors';

function makeService(over: { redisFail?: boolean } = {}) {
  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    void params;
    // 顺序即判据：summary 的内层也含 pdk 子查询，必须先接。
    if (sql.includes('AS new_today')) {
      return [{ total: 2, new_today: 1, new_7d: 1, active_1d: 1, active_7d: 1, active_30d: 2, inactive_14d: 0, inactive_30d: 0, never_active: 0 }];
    }
    if (sql.includes('SELECT u.id, u.phone')) {
      return [{
        id: 'u1', phone: '13800000001', nickname: '阿明', status: 'active',
        createdAt: '2026-10-01T00:00:00.000Z', last_active_ms: 1761100000000,
      }];
    }
    if (sql.includes('game_record_players_pdk') && sql.includes('COUNT(*) AS games')) {
      return [{ user_id: 'u1', games: 4, wins: 3, last_game_ms: 1761100000000 }];
    }
    if (sql.includes('game_record_players_ddz2p') && sql.includes('COUNT(*) AS games')) return [];
    if (sql.includes('game_record_players_mahjong') && sql.includes('COUNT(*) AS games')) return [];
    if (sql.includes('SELECT p.record_id') && sql.includes('game_record_players_ddz2p')) return [];
    if (sql.includes('SELECT p.record_id') && sql.includes('game_record_players_mahjong')) return [];
    if (sql.includes('COUNT(*) AS total')) return [{ total: 2 }];
    if (sql.includes('COUNT(DISTINCT device_id)')) return [{ user_id: 'u1', devices: 2 }];
    if (sql.includes('SUM(p.won)')) return [{ user_id: 'u1', games: 10, wins: 6, last_game: '2026-10-20T00:00:00.000Z' }];
    if (sql.includes('FROM risk_reviews r')) return [{ user_id: 'u1', status: 'open' }];
    if (sql.includes('game_record_players_pdk') && sql.includes('p.record_id')) {
      return [{
        record_id: 8, mode: 'gold', base_score: 15, role: null, won: 1,
        score_change: 30, money_delta: 30, ended_at: 1761100000000,
      }];
    }
    if (sql.includes('SELECT p.record_id')) {
      return [{
        record_id: 7, mode: 'gold', base_score: 80, role: 'landlord', won: 1,
        score_change: 160, money_delta: 160, ended_at: 1760918400000,
      }];
    }
    if (sql.includes('SELECT id FROM users WHERE id')) return [{ id: 'u1' }];
    return [];
  });
  const redis = {
    zrangebyscore: over.redisFail
      ? vi.fn().mockRejectedValue(new Error('redis down'))
      : vi.fn().mockResolvedValue(['u1']),
    zscore: vi.fn().mockResolvedValue(String(Date.now())),
    zcount: vi.fn().mockResolvedValue(1),
  };
  return { service: new AdminPlayersService({ query } as never, redis as never, { riskDeviceWindowDays: () => 30 } as never), query, redis };
}

describe('AdminPlayersService', () => {
  it('列表映射 + 在线集合 + summary', async () => {
    const { service } = makeService();
    const out = await service.list({ page: 1, pageSize: 20, sort: 'lastActive' });
    expect(out.total).toBe(2);
    expect(out.items[0]).toMatchObject({
      userId: 'u1', phone: '13800000001', nickname: '阿明', online: true,
      deviceCount: 2, games: 14, wins: 9, riskStatus: 'open',
    });
    expect(out.items[0]!.lastActiveAt).toBe(1761100000000);
    expect(out.summary).toMatchObject({ totalPlayers: 2, onlineNow: 1, newToday: 1 });
  });

  it('A2：summary/lastActive 参数单位（active/inactive 阈值 = number；createdAt 阈值 = Date）', async () => {
    const { service, query } = makeService();
    await service.list({ page: 1, pageSize: 20, sort: 'lastActive' });

    const summaryCall = query.mock.calls.find(([sql]) => String(sql).includes('AS new_today'))!;
    const params = summaryCall[1] as unknown[];
    expect(params).toHaveLength(9);
    expect(params[0]).toBeInstanceOf(Date); // new_today
    expect(params[1]).toBeInstanceOf(Date); // new_7d
    for (const i of [2, 3, 4, 5, 7]) expect(typeof params[i], `params[${i}]`).toBe('number');
    expect(params[6]).toBeInstanceOf(Date); // inactive14 createdAt
    expect(params[8]).toBeInstanceOf(Date); // inactive30 createdAt

    const listCall = query.mock.calls.find(([sql]) => String(sql).includes('SELECT u.id, u.phone'))!;
    expect(String(listCall[0])).toContain('TIMESTAMPDIFF');
    expect(String(listCall[0])).toContain('game_record_players_pdk');
  });

  it('A2：activity 筛选阈值绑 number（epoch ms），不是 Date', async () => {
    const { service, query } = makeService();
    await service.list({ page: 1, pageSize: 20, sort: 'lastActive', activity: 'active7' });
    const countCall = query.mock.calls.find(([sql]) => String(sql).includes('COUNT(*) AS total'))!;
    expect(countCall[1]).toEqual([expect.any(Number)]);
    expect(String(countCall[0])).toContain('TIMESTAMPDIFF');
    expect(String(countCall[0])).toContain('game_record_players_pdk');
  });

  it('summary 60s 缓存：第二次不再查汇总 SQL', async () => {
    const { service, query } = makeService();
    await service.list({ page: 1, pageSize: 20, sort: 'lastActive' });
    await service.list({ page: 1, pageSize: 20, sort: 'lastActive' });
    const summaryCalls = query.mock.calls.filter(([sql]) => String(sql).includes('AS new_today'));
    expect(summaryCalls).toHaveLength(1);
  });

  it('Redis 故障降级：online=false，列表不抛错', async () => {
    const { service } = makeService({ redisFail: true });
    const out = await service.list({ page: 1, pageSize: 20, sort: 'lastActive', online: 'online' });
    expect(out.items[0]!.online).toBe(false);
    expect(out.summary.onlineNow).toBe(0);
  });

  it('二人斗地主：列表/汇总/最近对局并入且带 playerCount=2', async () => {
    const query = vi.fn(async (sql: string, params: unknown[] = []) => {
      void params;
      if (sql.includes('AS new_today')) {
        return [{ total: 1, new_today: 0, new_7d: 0, active_1d: 1, active_7d: 1, active_30d: 1, inactive_14d: 0, inactive_30d: 0, never_active: 0 }];
      }
      if (sql.includes('SELECT u.id, u.phone')) {
        expect(sql).toContain('game_record_players_ddz2p');
        return [{ id: 'u1', phone: '13800000001', nickname: '阿明', status: 'active', createdAt: '2026-10-01T00:00:00.000Z', last_active_ms: 1761105000000 }];
      }
      if (sql.includes('COUNT(*) AS total')) return [{ total: 1 }];
      if (sql.includes('COUNT(DISTINCT device_id)')) return [{ user_id: 'u1', devices: 1 }];
      if (sql.includes('game_record_players_ddz2p') && sql.includes('COUNT(*) AS games')) {
        return [{ user_id: 'u1', games: 2, wins: 1, last_game_ms: 1761105000000 }];
      }
      if (sql.includes('game_record_players_pdk') && sql.includes('COUNT(*) AS games')) return [];
      if (sql.includes('SUM(p.won)')) return [{ user_id: 'u1', games: 3, wins: 2, last_game: '2026-10-20T00:00:00.000Z' }];
      if (sql.includes('FROM risk_reviews r')) return [];
      if (sql.includes('SELECT p.record_id') && sql.includes('game_record_players_ddz2p')) {
        return [{ record_id: 9, mode: 'gold', base_score: 15, role: 'landlord', won: 1, score_change: 30, money_delta: 30, ended_at: 1761105000000 }];
      }
      if (sql.includes('game_record_players_pdk') && sql.includes('p.record_id')) return [];
      if (sql.includes('SELECT p.record_id')) return [];
      if (sql.includes('SELECT id FROM users WHERE id')) return [{ id: 'u1' }];
      return [];
    });
    const service = new AdminPlayersService(
      { query } as never,
      { zrangebyscore: vi.fn().mockResolvedValue(['u1']) } as never,
      { riskDeviceWindowDays: () => 30 } as never,
    );
    const out = await service.list({ page: 1, pageSize: 20, sort: 'lastActive' });
    expect(out.items[0]).toMatchObject({ games: 5, wins: 3, lastActiveAt: 1761105000000 });
    const rows = await service.recentGames('u1', 20);
    expect(rows).toEqual([
      {
        recordId: 9, gameType: 'doudizhu', playerCount: 2, mode: 'gold', baseScore: 15,
        role: 'landlord', won: true, scoreChange: 30, moneyDelta: 30, endedAt: 1761105000000,
      },
    ]);
  });

  it('麻将：列表/汇总/最近对局并入（旧行 variant 回落 xzdd、won 走 score_change 非 burn 口径）', async () => {
    const query = vi.fn(async (sql: string, params: unknown[] = []) => {
      void params;
      if (sql.includes('AS new_today')) {
        return [{ total: 1, new_today: 0, new_7d: 0, active_1d: 1, active_7d: 1, active_30d: 1, inactive_14d: 0, inactive_30d: 0, never_active: 0 }];
      }
      if (sql.includes('SELECT u.id, u.phone')) {
        return [{ id: 'u1', phone: '13800000001', nickname: '阿明', status: 'active', createdAt: '2026-10-01T00:00:00.000Z', last_active_ms: 1761106000000 }];
      }
      if (sql.includes('COUNT(*) AS total')) return [{ total: 1 }];
      if (sql.includes('COUNT(DISTINCT device_id)')) return [{ user_id: 'u1', devices: 1 }];
      if (sql.includes('game_record_players_mahjong') && sql.includes('COUNT(*) AS games')) {
        return [{ user_id: 'u1', games: 3, wins: 2, last_game_ms: 1761106000000 }];
      }
      if (sql.includes('game_record_players_pdk') && sql.includes('COUNT(*) AS games')) return [];
      if (sql.includes('game_record_players_ddz2p') && sql.includes('COUNT(*) AS games')) return [];
      if (sql.includes('SUM(p.won)')) return [{ user_id: 'u1', games: 0, wins: 0, last_game: null }];
      if (sql.includes('FROM risk_reviews r')) return [];
      if (sql.includes('SELECT p.record_id') && sql.includes('game_record_players_mahjong')) {
        return [{
          record_id: 10, mode: 'gold', base_score: 15, role: null, player_count: 2, variant: 'ermj',
          won: 1, score_change: 20, money_delta: 20, ended_at: 1761106000000,
        }];
      }
      if (sql.includes('SELECT p.record_id') && sql.includes('game_record_players_ddz2p')) return [];
      if (sql.includes('game_record_players_pdk') && sql.includes('p.record_id')) return [];
      if (sql.includes('SELECT p.record_id')) return [];
      if (sql.includes('SELECT id FROM users WHERE id')) return [{ id: 'u1' }];
      return [];
    });
    const service = new AdminPlayersService(
      { query } as never,
      { zrangebyscore: vi.fn().mockResolvedValue(['u1']) } as never,
      { riskDeviceWindowDays: () => 30 } as never,
    );

    const out = await service.list({ page: 1, pageSize: 20, sort: 'lastActive' });
    expect(out.items[0]).toMatchObject({ games: 3, wins: 2, lastActiveAt: 1761106000000 });

    const rows = await service.recentGames('u1', 20);
    expect(rows).toEqual([
      {
        recordId: 10, gameType: 'mahjong', playerCount: 2, variant: 'ermj', mode: 'gold',
        baseScore: 15, role: null, won: true, scoreChange: 20, moneyDelta: 20,
        endedAt: 1761106000000,
      },
    ]);

    const listSql = String(query.mock.calls.find(([sql]) => String(sql).includes('SELECT u.id, u.phone'))![0]);
    expect(listSql).toContain('game_record_players_mahjong');
    expect(listSql).toContain('COALESCE(mg.last_game_ms, 0)');
    expect(listSql).toContain('mg.last_game_ms IS NULL');
    const mjEnrichSql = String(
      query.mock.calls.find(([sql]) => String(sql).includes('game_record_players_mahjong') && String(sql).includes('COUNT(*) AS games'))![0],
    );
    expect(mjEnrichSql).toContain('p.score_change > 0');
    expect(mjEnrichSql).toContain("NOT JSON_CONTAINS(r.burn, JSON_OBJECT('seat', p.seat))");
    expect(mjEnrichSql).toContain("r.mode IN ('random','gold')");
    expect(mjEnrichSql).not.toContain('SUM(p.won)');
    const mjRecentSql = String(
      query.mock.calls.find(([sql]) => String(sql).includes('SELECT p.record_id') && String(sql).includes('game_record_players_mahjong'))![0],
    );
    expect(mjRecentSql).toContain("COALESCE(r.variant, 'xzdd') AS variant");
    expect(mjRecentSql).toContain('JSON_CONTAINS(r.burn');
    expect(mjRecentSql).not.toContain('p.won');
  });

  it('最近对局：未知用户 404', async () => {
    const query = vi.fn(async () => []);
    const service = new AdminPlayersService(
      { query } as never,
      { zrangebyscore: vi.fn() } as never,
      { riskDeviceWindowDays: () => 30 } as never,
    );
    await expect(service.recentGames('missing', 20)).rejects.toBeInstanceOf(DomainError);
  });

  it('最近对局：两玩法合并按 endedAt 降序、gameType 标注、PDK role=null', async () => {
    const { service } = makeService();
    const rows = await service.recentGames('u1', 20);
    expect(rows).toEqual([
      {
        recordId: 8,
        gameType: 'paodekuai',
        mode: 'gold',
        baseScore: 15,
        role: null,
        won: true,
        scoreChange: 30,
        moneyDelta: 30,
        endedAt: 1761100000000,
      },
      {
        recordId: 7,
        gameType: 'doudizhu',
        mode: 'gold',
        baseScore: 80,
        role: 'landlord',
        won: true,
        scoreChange: 160,
        moneyDelta: 160,
        endedAt: 1760918400000,
      },
    ]);
  });

  it('最近对局：合并后按 limit 截断（两表各取 limit，排序后截断）', async () => {
    const { service } = makeService();
    const rows = await service.recentGames('u1', 1);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.recordId).toBe(8);
  });
});

describe('AdminPlayersController 参数校验', () => {
  const controller = new AdminPlayersController({ list: vi.fn(), recentGames: vi.fn() } as never);

  it('未知 query ⇒ 400', async () => {
    await expect(controller.list({ foo: 'bar' })).rejects.toMatchObject({ status: 400 });
  });

  it('pageSize 非法 ⇒ 400', async () => {
    await expect(controller.list({ pageSize: '25' })).rejects.toMatchObject({ status: 400 });
  });

  it('status 非法 ⇒ 400', async () => {
    await expect(controller.list({ status: 'x' })).rejects.toMatchObject({ status: 400 });
  });

  it('games：limit 超界 / 未知键 ⇒ 400', async () => {
    await expect(controller.games('u1', { limit: '51' })).rejects.toMatchObject({ status: 400 });
    await expect(controller.games('u1', { foo: '1' })).rejects.toMatchObject({ status: 400 });
  });

  it('错误码走 10001', async () => {
    const err = await controller.list({ page: '0' }).catch((e) => e);
    expect(err.getStatus()).toBe(400);
    expect(err.getResponse().code).toBe(ErrCode.BAD_PARAM);
  });
});
