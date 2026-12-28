import { describe, expect, it } from 'vitest';
import { RecordsService } from '../src/records/records.service';
import { RecordsController } from '../src/records/records.controller';

const HAND42 = '0f'.repeat(21);
const BOTTOM6 = '0f'.repeat(3);
const DEAD18 = '0f'.repeat(9);

function makeService() {
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  const dataSource = {
    query: async (sql: string, params: unknown[] = []) => {
      queries.push({ sql, params });
      if (sql.includes('FROM `game_record_players_ddz2p` mine')) {
        return [
          {
            mine_id: 11,
            my_seat: 0,
            money_delta: null,
            ended_at: 2000,
            record_id: 5,
            room_code: 'D2R1',
            mode: 'random',
            player_count: 2,
            base_score: 15,
            winner: 'landlord',
            landlord_seat: 0,
            let_count: 2,
            grab_count: 2,
            multiplier: 3,
            spring: 'none',
            landlord_score_change: 45,
            farmer_score_change: -45,
            bottom_cards: BOTTOM6,
            dead_cards: DEAD18,
          },
        ];
      }
      if (sql.includes('FROM `game_record_players_ddz2p` WHERE')) {
        return [
          { record_id: 5, seat: 0, nickname: 'Alice', role: 'landlord', score_change: 45, won: 1, hand: HAND42 },
          { record_id: 5, seat: 1, nickname: 'Bob', role: 'farmer', score_change: -45, won: 0, hand: HAND42 },
        ];
      }
      throw new Error(`unexpected SQL: ${sql}`);
    },
  };
  return { service: new RecordsService(dataSource as never), queries };
}

describe('records 查询：二人斗地主独立表', () => {
  it('getMyDdz2Records 返回 2 人 DTO：21 张手牌 / 3 地主牌 / 9 废牌 / 让牌数 / 角色分差', async () => {
    const { service, queries } = makeService();
    const page = await service.getMyDdz2Records('u0', { limit: '5' });
    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).toBeNull();
    const r = page.items[0]!;
    expect(r.gameType).toBe('doudizhu');
    expect(r.playerCount).toBe(2);
    expect(r.letCount).toBe(2);
    expect(r.grabCount).toBe(2);
    expect(r.spring).toBe('none');
    expect(r.landlordScoreChange).toBe(45);
    expect(r.farmerScoreChange).toBe(-45);
    expect(r.bottomCards).toHaveLength(3);
    expect(r.deadCards).toHaveLength(9);
    expect(r.players).toHaveLength(2);
    expect(r.players[0]!.hand).toHaveLength(21);
    expect(r.players[0]!.role).toBe('landlord');
    expect(r.players[1]!.won).toBe(false);
    expect(queries[0]!.sql).toContain('game_record_players_ddz2p');
    expect(queries[0]!.params[0]).toBe('u0');
  });

  it('controller playerCount 参数矩阵：仅 2 + doudizhu/缺省 查 ddz2；其余 10001', async () => {
    const calls: unknown[][] = [];
    const stub = {
      getMyDdz2Records: async (...args: unknown[]) => {
        calls.push(['ddz2', ...args]);
        return { items: [], nextCursor: null };
      },
      getMyRecords: async (...args: unknown[]) => {
        calls.push(['ddz3', ...args]);
        return { items: [], nextCursor: null };
      },
      getMyPdkRecords: async (...args: unknown[]) => {
        calls.push(['pdk', ...args]);
        return { items: [], nextCursor: null };
      },
      getMyMahjongRecords: async (...args: unknown[]) => {
        calls.push(['mj', ...args]);
        return { items: [], nextCursor: null };
      },
    };
    const controller = new RecordsController(stub as never);
    const res = await controller.mine('u0', undefined, undefined, undefined, undefined, undefined, undefined, '2');
    expect(res.code).toBe(0);
    expect(calls[0]?.[0]).toBe('ddz2');
    await expect(
      controller.mine('u0', undefined, undefined, undefined, undefined, undefined, 'paodekuai', '2'),
    ).rejects.toThrow(/playerCount/);
    await controller.mine('u0', undefined, undefined, undefined, undefined, undefined, 'doudizhu', '3');
    expect(calls.at(-1)?.[0]).toBe('ddz3');
    await expect(
      controller.mine('u0', undefined, undefined, undefined, undefined, undefined, 'doudizhu', '4'),
    ).rejects.toThrow(/playerCount/);
    await controller.mine('u0', undefined, undefined, undefined, undefined, undefined, 'doudizhu', undefined);
    expect(calls.at(-1)?.[0]).toBe('ddz3');
  });
});
