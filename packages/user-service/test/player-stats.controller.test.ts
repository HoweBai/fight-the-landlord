import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PlayerStatsController } from '../src/records/player-stats.controller';

const svc = (over: Partial<{ getPlayerMahjongStats: (...a: unknown[]) => Promise<unknown> }> = {}) =>
  ({ getPlayerMahjongStats: async () => ({ games: 3, wins: 1, maxFan: 2 }), ...over }) as never;

describe('PlayerStatsController', () => {
  it('ok：返回统一信封 { code: 0, data }', async () => {
    const c = new PlayerStatsController(svc());
    await expect(c.mahjongStats('u-caller', 'u-1')).resolves.toEqual({
      code: 0, data: { games: 3, wins: 1, maxFan: 2 },
    });
  });
  it('缺 X-User-Id ⇒ 401', async () => {
    const c = new PlayerStatsController(svc());
    await expect(c.mahjongStats(undefined, 'u-1')).rejects.toMatchObject({ status: 401 });
  });
  it.each(['', 'a/b', 'a b', 'x'.repeat(65), 'a.b'])('非法 userId %j ⇒ 400', async (bad) => {
    const c = new PlayerStatsController(svc());
    await expect(c.mahjongStats('u-caller', bad)).rejects.toMatchObject({ status: 400 });
  });
  it('seat-1 合法（返回零统计，走服务）', async () => {
    const calls: string[] = [];
    const c = new PlayerStatsController(svc({ getPlayerMahjongStats: async (id: unknown) => { calls.push(String(id)); return { games: 0, wins: 0, maxFan: null }; } }));
    await expect(c.mahjongStats('u-caller', 'seat-1')).resolves.toEqual({ code: 0, data: { games: 0, wins: 0, maxFan: null } });
    expect(calls).toEqual(['seat-1']);
  });
  it('DB 异常 ⇒ toHttpException 既有口径 400/10001', async () => {
    const c = new PlayerStatsController(svc({ getPlayerMahjongStats: async () => { throw new Error('db down'); } }));
    await expect(c.mahjongStats('u-caller', 'u-1')).rejects.toMatchObject({ status: 400 });
  });
  it('app.module 已注册 PlayerStatsController', () => {
    const mod = readFileSync(fileURLToPath(new URL('../src/app.module.ts', import.meta.url)), 'utf8');
    expect(mod).toContain('PlayerStatsController');
  });
});
