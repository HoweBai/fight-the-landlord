import { describe, expect, it } from 'vitest';
import { RecordsService } from '../src/records/records.service';

function make(aggRows: unknown[], historyRows: unknown[]) {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const dataSource = {
    query: (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      if (sql.includes('MAX(p.fan)')) return Promise.resolve(aggRows);
      if (sql.includes('hu_history')) return Promise.resolve(historyRows);
      return Promise.reject(new Error(`未识别 SQL：${sql}`));
    },
  };
  return { service: new RecordsService(dataSource as never), calls };
}

describe('RecordsService.getPlayerMahjongStats', () => {
  it('全量对局 + 净胜聚合，数值字符串归一（Number）', async () => {
    const { service, calls } = make([{ games: '12', wins: '7', maxFanCol: '4' }], []);
    await expect(service.getPlayerMahjongStats('u-1')).resolves.toEqual({ games: 12, wins: 7, maxFan: 4 });
    expect(calls[0]!.params).toEqual(['u-1']);
    expect(calls[0]!.sql).toContain('p.score_change > 0');
    expect(calls[0]!.sql).toContain('JSON_CONTAINS(r.burn');
    expect(calls[0]!.sql).not.toContain('is_robot');
    expect(calls[0]!.sql).not.toContain('mode IN');
  });
  it('最高番取 hu_history 多条胡的最大（JSON 字符串/数组皆可），与 fan 列取大', async () => {
    const hist = [
      { hu_history: JSON.stringify([{ fan: 2 }, { fan: 6 }]) },
      { hu_history: [{ fan: 3 }] },
    ];
    const { service } = make([{ games: 5, wins: 2, maxFanCol: 4 }], hist);
    await expect(service.getPlayerMahjongStats('u-1')).resolves.toEqual({ games: 5, wins: 2, maxFan: 6 });
  });
  it('无记录 / 查无此人（如 seat-1）⇒ {0,0,null}', async () => {
    const { service } = make([{ games: '0', wins: '0', maxFanCol: null }], []);
    await expect(service.getPlayerMahjongStats('seat-1')).resolves.toEqual({ games: 0, wins: 0, maxFan: null });
    const none = make([], []);
    await expect(none.service.getPlayerMahjongStats('u-x')).resolves.toEqual({ games: 0, wins: 0, maxFan: null });
  });
  it('hu_history 坏 JSON / 非数组 / fan 非数值：忽略，不抛错', async () => {
    const hist = [{ hu_history: 'not-json' }, { hu_history: '{"fan":9}' }, { hu_history: [{ fan: 'x' }, { fan: 0 }] }];
    const { service } = make([{ games: 1, wins: 0, maxFanCol: 1 }], hist);
    await expect(service.getPlayerMahjongStats('u-1')).resolves.toEqual({ games: 1, wins: 0, maxFan: 1 });
  });
});
