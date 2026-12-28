import { describe, expect, it } from 'vitest';
import {
  encodeCards,
  encodeHand,
  type Card,
  type RecordMoneyDeltaRequest,
  type RecordWriteRequest,
} from '@fight-the-landlord/protocol';
import { RecordRpcController } from '../src/rpc/record.rpc.controller';

function fullDeck(): Card[] {
  const cards: Card[] = [];
  for (let r = 3; r <= 14; r += 1) for (let s = 0; s < 4; s += 1) cards.push({ r, s });
  for (let s = 0; s < 4; s += 1) cards.push({ r: 17, s });
  cards.push({ r: 20, s: 4 }, { r: 30, s: 4 });
  return cards;
}
const DECK = fullDeck();
const HAND42 = encodeHand(DECK.slice(0, 21), 21);
const HAND42_B = encodeHand(DECK.slice(21, 42), 21);
const BOTTOM6 = encodeCards(DECK.slice(42, 45), 3);
const DEAD18 = encodeCards(DECK.slice(45, 54), 9);

function validReq(over: Partial<RecordWriteRequest> = {}): RecordWriteRequest {
  return {
    roomCode: 'D2R1',
    gameVersion: 3,
    mode: 'random',
    baseScore: 15,
    gameType: 'doudizhu',
    playerCount: 2,
    result: {
      roomCode: 'D2R1',
      baseScore: 15,
      winner: 'landlord',
      landlordSeat: 0,
      farmerSeats: [1],
      multiplier: 2,
      spring: 'none',
      landlordScoreChange: 30,
      farmerScoreChange: -30,
      playerCount: 2,
    },
    seats: [
      { seat: 0, userId: 'u0', isRobot: false, robotId: null, hand: HAND42 },
      { seat: 1, userId: 'u1', isRobot: false, robotId: null, hand: HAND42_B },
    ],
    bottomCards: BOTTOM6,
    deadCards: DEAD18,
    letCount: 1,
    grabCount: 1,
    startedAt: 1000,
    endedAt: 2000,
    ...over,
  };
}

function makeController() {
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  const route = async (sql: string, params: unknown[] = []) => {
    queries.push({ sql, params });
    if (sql.startsWith('SELECT `id`, `ended_at` FROM `game_records_ddz2p`')) return [];
    if (sql.includes('FROM `users`')) return [];
    if (sql.startsWith('INSERT INTO `game_records_ddz2p`')) return { insertId: 5 };
    if (sql.startsWith('INSERT INTO `game_record_players_ddz2p`')) return {};
    if (sql.startsWith('INSERT INTO `game_records`')) return { insertId: 9 };
    if (sql.startsWith('INSERT INTO `game_record_players`')) return {};
    if (sql.startsWith('SELECT p.seat FROM game_record_players_ddz2p')) {
      return [{ seat: 0 }, { seat: 1 }];
    }
    if (sql.startsWith('UPDATE game_record_players_ddz2p')) return {};
    return [];
  };
  const dataSource = {
    query: route,
    transaction: async (cb: (m: { query: typeof route }) => Promise<boolean>) =>
      cb({ query: route }),
  };
  const controller = new RecordRpcController(dataSource as never);
  return { controller, queries };
}

describe('record.write / new ddz2 branch', () => {
  it('合法 2 人载荷写入独立两表（不触碰 3 人表）', async () => {
    const { controller, queries } = makeController();
    const res = await controller.write(validReq());
    expect(res).toMatchObject({ ok: true, data: { written: true } });
    const sqls = queries.map((q) => q.sql);
    expect(sqls.some((s) => s.startsWith('INSERT INTO `game_records_ddz2p`'))).toBe(true);
    expect(sqls.filter((s) => s.startsWith('INSERT INTO `game_record_players_ddz2p`'))).toHaveLength(2);
    expect(sqls.some((s) => /INSERT INTO `game_records`/.test(s))).toBe(false);
    const recordInsert = queries.find((q) => q.sql.startsWith('INSERT INTO `game_records_ddz2p`'))!;
    expect(recordInsert.params).toContain(2);
    expect(recordInsert.params).toContain(BOTTOM6);
    expect(recordInsert.params).toContain(DEAD18);
    expect(recordInsert.params).toContain(1);
  });

  it('校验反例：缺/错 deadCards、let/grab、hand、seats、farmerSeats、score 均拒', async () => {
    const bads: Array<[string, RecordWriteRequest]> = [
      ['hand 34', validReq({ seats: [{ seat: 0, userId: 'u0', isRobot: false, robotId: null, hand: '0f'.repeat(17) }, { seat: 1, userId: 'u1', isRobot: false, robotId: null, hand: HAND42_B }] })],
      ['seats 3', validReq({ seats: [...validReq().seats, { seat: 2, userId: 'u2', isRobot: false, robotId: null, hand: HAND42 }] })],
      ['无 deadCards', validReq({ deadCards: undefined })],
      ['deadCards 6', validReq({ deadCards: BOTTOM6 })],
      ['let != grab', validReq({ letCount: 2, grabCount: 1 })],
      ['let > 5', validReq({ letCount: 6, grabCount: 6 })],
      ['farmerSeats 2', validReq({ result: { ...(validReq().result as unknown as Record<string, unknown>), farmerSeats: [1, 2] } as never })],
      ['farmerSeats 地主座', validReq({ result: { ...(validReq().result as unknown as Record<string, unknown>), farmerSeats: [0] } as never })],
      ['分差不相反', validReq({ result: { ...(validReq().result as unknown as Record<string, unknown>), farmerScoreChange: -15 } as never })],
      ['非法 hex 手牌', validReq({ seats: [{ ...validReq().seats[0]!, hand: 'zz'.repeat(21) }, validReq().seats[1]!] })],
      ['重复牌面', validReq({ seats: [{ ...validReq().seats[0]!, hand: HAND42 }, { ...validReq().seats[1]!, hand: HAND42 }] })],
    ];
    for (const [name, req] of bads) {
      const { controller, queries } = makeController();
      const res = await controller.write(req);
      expect(res.ok, name).toBe(false);
      expect(queries, name).toHaveLength(0);
    }
  });

  it('缺 playerCount 仍按 3 人斗地主校验（旧请求兼容）', async () => {
    const { controller, queries } = makeController();
    const req = {
      ...validReq(),
      playerCount: undefined,
      result: {
        roomCode: 'D2R1',
        baseScore: 15,
        winner: 'landlord',
        landlordSeat: 0,
        farmerSeats: [1, 2],
        multiplier: 2,
        spring: 'none',
        landlordScoreChange: 30,
        farmerScoreChange: -15,
      },
      seats: [
        { seat: 0, userId: 'u0', isRobot: false, robotId: null, hand: '0f'.repeat(17) },
        { seat: 1, userId: 'u1', isRobot: false, robotId: null, hand: '0f'.repeat(17) },
        { seat: 2, userId: 'u2', isRobot: false, robotId: null, hand: '0f'.repeat(17) },
      ],
    };
    const res = await controller.write(req as unknown as RecordWriteRequest);
    expect(res, JSON.stringify(res)).toMatchObject({ ok: true });
    expect(queries.some((q) => q.sql.startsWith('INSERT INTO `game_records`'))).toBe(true);
    expect(queries.some((q) => q.sql.includes('game_records_ddz2p'))).toBe(false);
  });

  it('moneyDelta：二 人斗地主只更新 ddz2p 玩家行，matched 按存在集合', async () => {
    const { controller, queries } = makeController();
    const req: RecordMoneyDeltaRequest = {
      roomCode: 'D2R1',
      gameVersion: 3,
      gameType: 'doudizhu',
      playerCount: 2,
      deltas: [
        { seat: 0, delta: 30 },
        { seat: 1, delta: -30 },
      ],
    };
    const res = await controller.moneyDelta(req);
    expect(res).toEqual({ ok: true, data: { matched: [0, 1] } });
    expect(queries.some((q) => q.sql.includes('game_record_players_ddz2p'))).toBe(true);
    expect(queries.some((q) => /game_record_players[^_]/.test(q.sql))).toBe(false);
  });
});
