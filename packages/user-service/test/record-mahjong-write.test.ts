import { describe, it, expect, beforeEach, vi } from 'vitest';
import type {
  MahjongHuInfo,
  MahjongSettlementResult,
  RecordWriteRequest,
} from '@fight-the-landlord/protocol';
import { ErrCode } from '@fight-the-landlord/protocol';
import { RecordRpcController } from '../src/rpc/record.rpc.controller';

/**
 * 血流 T21（设计 spec §4.7 / D16）：麻将记录**持久化侧**的 variant / hu_history / won。
 *
 * 判据：
 *  - `game_records_mahjong.variant`：真源 `result.variant ?? req.variant ?? 'xzdd'`；
 *  - `game_record_players_mahjong.hu_history`：座位 JSON（旧请求缺省 ⇒ NULL）；
 *  - `fan`/`multiplier`：优先取 `huHistory` 最后一条（xzdd 旧请求回落座位自带值）；
 *  - `won` = `result.winnerSeats.includes(seat)`（不再用 `isOut`）；`is_out` 继续写；
 *  - 幂等键 / 拒收行为不弱化（旧 xzdd 形状零变化）。
 *
 * ⚠️ 与既有 pdk 写入测试同口径：假库是**最小仿真**（事务缓冲 + 唯一键 + 指定列路由），
 * 断言落在「发了哪些 SQL / 参数是什么」。
 */

const T0 = Date.parse('2026-11-28T12:00:00.000Z');
const HAND27 = '0'.repeat(27);

interface MahjongRecordRow {
  id: number;
  room_code: string;
  game_version: number;
  ended_at: number;
  params: unknown[];
}

interface MahjongPlayerRow {
  record_id: number;
  seat: number;
  money_delta: number | null;
  params: unknown[];
}

const HU_FIRST: MahjongHuInfo = {
  seat: 2,
  fromSeat: null,
  tile: { s: 1, r: 5 },
  fan: 3,
  multiplier: 8,
  items: ['自摸', '清一色'],
  selfDraw: true,
};
const HU_SECOND: MahjongHuInfo = {
  seat: 2,
  fromSeat: 1,
  tile: { s: 2, r: 2 },
  fan: 1,
  multiplier: 1,
  items: ['平胡'],
  selfDraw: false,
};

function mkMahjongReq(over: Partial<RecordWriteRequest> = {}): RecordWriteRequest {
  const base: RecordWriteRequest = {
    roomCode: 'MJ001',
    gameVersion: 5,
    mode: 'gold',
    baseScore: 15,
    gameType: 'mahjong',
    playerCount: 4,
    dealerSeat: 1,
    variant: 'xlch',
    result: {
      roomCode: 'MJ001',
      gameType: 'mahjong',
      playerCount: 4,
      baseScore: 15,
      variant: 'xlch',
      winnerSeats: [2],
      scoreChanges: [
        { seat: 0, delta: 0 },
        { seat: 1, delta: -10 },
        { seat: 2, delta: 30 },
        { seat: 3, delta: -20 },
      ],
      fanDetails: [],
      events: [],
      burn: [],
      rakeTotal: 0,
      chajiao: [],
      liuju: false,
      huazhuSeats: [],
      endReason: 'threeWinners',
      writtenOff: [],
    },
    seats: [
      { seat: 0, userId: 'u-A', isRobot: false, robotId: null, hand: HAND27, isOut: false, huHistory: [] },
      // isOut=true 但**不在** winnerSeats：won 必须按 winnerSeats 写 0（不再等于 isOut）。
      {
        seat: 1,
        userId: 'u-B',
        isRobot: false,
        robotId: null,
        hand: HAND27,
        isOut: true,
        fan: 9,
        multiplier: 9,
        huHistory: [],
      },
      {
        seat: 2,
        userId: 'u-C',
        isRobot: false,
        robotId: null,
        hand: HAND27,
        finalHand: '2'.repeat(27),
        melds: [],
        discards: [{ s: 2, r: 9 }],
        lackSuit: 1,
        // xlch 真实状态：胡牌不退场（isOut 恒 false）—— won 只能从 winnerSeats 来。
        isOut: false,
        delta: 30,
        huHistory: [HU_FIRST, HU_SECOND],
      },
      { seat: 3, userId: null, isRobot: true, robotId: 'bot-1', hand: HAND27, isOut: false, huHistory: [] },
    ],
    startedAt: T0,
    endedAt: T0 + 180_000,
  };
  return { ...base, ...over };
}

/**
 * 最小麻将双表 DB 仿真：事务缓冲 + `(room_code, game_version)` 唯一键；
 * 斗地主/pdk 表的任何 SQL 都记进 `otherQueries`（麻将分支必须为空）。
 */
class FakeMahjongDb {
  records: MahjongRecordRow[] = [];
  players: MahjongPlayerRow[] = [];
  nextId = 1;
  users = new Map<string, string | null>();
  queries: Array<{ sql: string; params: unknown[] }> = [];
  otherQueries: string[] = [];
  transactionCalls = 0;

  dataSource = {
    query: (sql: string, params: unknown[] = []): Promise<unknown> => {
      this.queries.push({ sql, params });
      return Promise.resolve(this.route(this, sql, params));
    },
    transaction: async <T>(
      cb: (m: { query: (sql: string, params?: unknown[]) => Promise<unknown> }) => Promise<T>,
    ): Promise<T> => {
      this.transactionCalls += 1;
      const staged: FakeMahjongDb = Object.assign(Object.create(FakeMahjongDb.prototype), this, {
        records: this.records.map((r) => ({ ...r, params: [...r.params] })),
        players: this.players.map((p) => ({ ...p, params: [...p.params] })),
        queries: this.queries,
        otherQueries: this.otherQueries,
      });
      const manager = {
        query: (sql: string, params: unknown[] = []): Promise<unknown> => {
          this.queries.push({ sql, params });
          return Promise.resolve(this.route(staged, sql, params));
        },
      };
      const result = await cb(manager);
      this.records = staged.records;
      this.players = staged.players;
      this.nextId = staged.nextId;
      return result;
    },
  };

  private route(state: FakeMahjongDb, sql: string, params: unknown[]): unknown {
    if (/FROM `game_records_mahjong`/.test(sql)) {
      return state.records
        .filter((r) => r.room_code === params[0] && r.game_version === params[1])
        .map((r) => ({ id: r.id, ended_at: String(r.ended_at) }));
    }
    if (/INSERT INTO `game_records_mahjong`/.test(sql)) {
      const id = state.nextId++;
      state.records.push({
        id,
        room_code: String(params[0]),
        game_version: Number(params[1]),
        // 列序：room_code, game_version, mode, game_type, player_count, variant, base_score,
        //       dealer_seat, end_reason, liuju, winner_seats, huazhu_seats, fan_details, events,
        //       burn, rake_total, started_at, ended_at
        ended_at: Number(params[17]),
        params: [...params],
      });
      return { insertId: id };
    }
    if (/INSERT INTO `game_record_players_mahjong`/.test(sql)) {
      state.players.push({
        record_id: Number(params[0]),
        seat: Number(params[1]),
        money_delta: null,
        params: [...params],
      });
      return undefined;
    }
    if (/SELECT p\.seat FROM game_record_players_mahjong/.test(sql)) {
      const record = state.records.find(
        (r) => r.room_code === params[0] && r.game_version === params[1],
      );
      if (!record) return [];
      return state.players
        .filter((p) => p.record_id === record.id)
        .map((p) => ({ seat: p.seat }));
    }
    if (/UPDATE game_record_players_mahjong/.test(sql)) {
      const record = state.records.find(
        (r) => r.room_code === params[1] && r.game_version === params[2],
      );
      if (record) {
        const row = state.players.find((p) => p.record_id === record.id && p.seat === params[3]);
        if (row) row.money_delta = Number(params[0]);
      }
      return undefined;
    }
    if (/FROM `users`/.test(sql)) {
      return [...state.users.entries()].map(([id, nickname]) => ({ id, nickname }));
    }
    if (/`game_record_players`|`game_records`|`game_records_pdk`|`game_record_players_pdk`/.test(sql)) {
      state.otherQueries.push(sql);
      return [];
    }
    throw new Error(`unexpected SQL in mahjong fake: ${sql}`);
  }
}

function makeController(db: FakeMahjongDb): RecordRpcController {
  return new RecordRpcController(db.dataSource as never);
}

describe('T21：record.write 的麻将 variant/hu_history/won（spec §4.7 / D16）', () => {
  let db: FakeMahjongDb;

  beforeEach(() => {
    db = new FakeMahjongDb();
    db.users.set('u-A', '甲');
    db.users.set('u-B', '乙');
    db.users.set('u-C', '丙');
  });

  it('xlch：variant 落父行、hu_history JSON 落座位、fan/multiplier 取最后一条、won 按 winnerSeats', async () => {
    const res = await makeController(db).write(mkMahjongReq());

    expect(res).toEqual({ ok: true, data: { written: true } });
    expect(db.records).toHaveLength(1);
    expect(db.players).toHaveLength(4);
    expect(db.otherQueries).toEqual([]);

    // 父行：variant 在 player_count 之后。
    const parent = db.records[0]!;
    expect(parent.params[3]).toBe('mahjong');
    expect(parent.params[4]).toBe(4);
    expect(parent.params[5]).toBe('xlch');
    expect(parent.params[6]).toBe(15);
    expect(parent.params[7]).toBe(1);

    const bySeat = new Map(db.players.map((p) => [p.seat, p]));
    // 座位参数序：record_id, seat, user_id, is_robot, robot_id, nickname, hand, final_hand,
    //            melds, discards, lack_suit, is_out, fan, multiplier, hu_history, score_change,
    //            won, ended_at
    const seat2 = bySeat.get(2)!.params;
    expect(seat2[0]).toBe(1);
    expect(seat2[1]).toBe(2);
    expect(seat2[2]).toBe('u-C');
    expect(seat2[6]).toBe(HAND27);
    expect(seat2[7]).toBe('2'.repeat(27));
    expect(seat2[8]).toBe('[]'); // melds
    expect(seat2[9]).toBe(JSON.stringify([{ s: 2, r: 9 }])); // discards
    expect(seat2[10]).toBe(1); // lack_suit
    // xlch：胡牌不退场 ⇒ is_out=0；won 仍必须为 1（真判别：won 不来自 isOut）。
    expect(seat2[11]).toBe(0); // is_out
    expect(seat2[12]).toBe(1); // fan = 最后一条胡
    expect(seat2[13]).toBe(1); // multiplier = 最后一条胡
    expect(JSON.parse(String(seat2[14]))).toEqual([HU_FIRST, HU_SECOND]);
    expect(seat2[15]).toBe(30); // score_change
    expect(seat2[16]).toBe(1); // won
    expect(seat2[17]).toBe(T0 + 180_000);

    // seat 1：isOut=true 但不在 winnerSeats ⇒ won=0；huHistory=[] ⇒ '[]'；
    // seat.fan/multiplier 仅在无 huHistory 最后一条时兜底 —— 这里是空数组，走座位自带值。
    const seat1 = bySeat.get(1)!.params;
    expect(seat1[11]).toBe(1); // is_out 保留
    expect(seat1[12]).toBe(9);
    expect(seat1[13]).toBe(9);
    expect(seat1[14]).toBe('[]');
    expect(seat1[16]).toBe(0); // won = winnerSeats.includes(1) === false

    // seat 0（非机器人）：昵称来自 users 表；hu_history '[]'；won=0。
    const seat0 = bySeat.get(0)!.params;
    expect(seat0[5]).toBe('甲');
    expect(seat0[14]).toBe('[]');
    expect(seat0[16]).toBe(0);

    // 机器人座：userId NULL，昵称 NULL。
    const seat3 = bySeat.get(3)!.params;
    expect(seat3[2]).toBeNull();
    expect(seat3[3]).toBe(1);
    expect(seat3[4]).toBe('bot-1');
    expect(seat3[5]).toBeNull();
  });

  it('variant 真源：result.variant > req.variant > 缺省 xzdd；双源冲突拒收', async () => {
    const controller = makeController(db);

    // result 缺 variant ⇒ 用 req.variant
    await controller.write(mkMahjongReq({
      gameVersion: 6,
      variant: 'xlch',
      result: { ...(mkMahjongReq().result as MahjongSettlementResult), variant: undefined },
    }));
    expect(db.records[0]!.params[5]).toBe('xlch');

    // req 缺 variant ⇒ 用 result.variant
    await controller.write(mkMahjongReq({
      gameVersion: 7,
      variant: undefined,
      result: { ...(mkMahjongReq().result as MahjongSettlementResult), variant: 'xlch' },
    }));
    expect(db.records[1]!.params[5]).toBe('xlch');

    // result 与 req 双源冲突 ⇒ 拒收（spec D14：不再静默按 result 落库）
    const conflict = await controller.write(mkMahjongReq({
      gameVersion: 8,
      variant: 'xzdd',
      result: { ...(mkMahjongReq().result as MahjongSettlementResult), variant: 'xlch' },
    }));
    expect(conflict.ok).toBe(false);
    if (conflict.ok) throw new Error('unreachable: conflict 应被拒收');
    expect(conflict.code).toBe(ErrCode.BAD_PARAM);
    expect(conflict.message).toMatch(/冲突/);

    // 双源都缺 ⇒ xzdd（旧请求/旧结算）
    await controller.write(mkMahjongReq({
      gameVersion: 9,
      variant: undefined,
      result: { ...(mkMahjongReq().result as MahjongSettlementResult), variant: undefined },
    }));
    expect(db.records[2]!.params[5]).toBe('xzdd');
  });

  it('xzdd 旧形状（无 variant / 无 huHistory）⇒ variant=xzdd、hu_history=NULL、fan/multiplier 回落座位值', async () => {
    const old = mkMahjongReq({
      gameVersion: 9,
      variant: undefined,
      result: {
        ...(mkMahjongReq().result as MahjongSettlementResult),
        variant: undefined,
      } as MahjongSettlementResult,
      seats: [
        { seat: 0, userId: 'u-A', isRobot: false, robotId: null, hand: HAND27, isOut: false },
        { seat: 1, userId: 'u-B', isRobot: false, robotId: null, hand: HAND27, isOut: true },
        {
          seat: 2,
          userId: 'u-C',
          isRobot: false,
          robotId: null,
          hand: HAND27,
          isOut: true,
          fan: 4,
          multiplier: 16,
        },
        { seat: 3, userId: null, isRobot: true, robotId: 'bot-1', hand: HAND27, isOut: false },
      ],
    });

    const res = await makeController(db).write(old);
    expect(res).toEqual({ ok: true, data: { written: true } });
    expect(db.records[0]!.params[5]).toBe('xzdd');

    const bySeat = new Map(db.players.map((p) => [p.seat, p]));
    expect(bySeat.get(2)!.params[12]).toBe(4); // fan 仍来自座位（旧行为不弱化）
    expect(bySeat.get(2)!.params[13]).toBe(16); // multiplier
    expect(bySeat.get(2)!.params[14]).toBeNull(); // hu_history NULL（旧请求缺省）
    expect(bySeat.get(2)!.params[16]).toBe(1); // won 仍按 winnerSeats
  });

  it('幂等：同一 (room_code, game_version) 重复投递 ⇒ written=false、不新增行（BIGINT 串不误报）', async () => {
    const controller = makeController(db);
    await controller.write(mkMahjongReq());
    const errorSpy = vi
      .spyOn((controller as unknown as { logger: { error: (...args: unknown[]) => void } }).logger, 'error')
      .mockImplementation(() => undefined);

    const second = await controller.write(mkMahjongReq());

    expect(second).toEqual({ ok: true, data: { written: false } });
    expect(db.records).toHaveLength(1);
    expect(db.players).toHaveLength(4);
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('拒收：variant 非法 / huHistory 非数组（校验先于任何库操作）', async () => {
    const badVariant = await makeController(db).write(
      mkMahjongReq({ variant: 'nope' as never }),
    );
    expect(badVariant.ok).toBe(false);
    if (badVariant.ok) throw new Error('unreachable: 上一行已断言 ok=false');
    expect(badVariant.code).toBe(ErrCode.BAD_PARAM);
    expect(badVariant.message).toMatch(/variant/);

    const badResultVariant = await makeController(db).write(
      mkMahjongReq({
        result: {
          ...(mkMahjongReq().result as MahjongSettlementResult),
          variant: 'nope' as never,
        },
      }),
    );
    expect(badResultVariant.ok).toBe(false);
    if (badResultVariant.ok) throw new Error('unreachable: 上一行已断言 ok=false');
    expect(badResultVariant.code).toBe(ErrCode.BAD_PARAM);
    expect(badResultVariant.message).toMatch(/variant/);

    const badHistory = await makeController(db).write(
      mkMahjongReq({
        seats: mkMahjongReq().seats.map((s) =>
          s.seat === 0 ? { ...s, huHistory: 'nope' as never } : s,
        ),
      }),
    );
    expect(badHistory.ok).toBe(false);
    if (badHistory.ok) throw new Error('unreachable: 上一行已断言 ok=false');
    expect(badHistory.code).toBe(ErrCode.BAD_PARAM);
    expect(badHistory.message).toMatch(/huHistory/);

    // 元素最小形状（审查 Minor 2）：fan/multiplier 非数值 ⇒ 拒收。
    const badHistoryEntry = await makeController(db).write(
      mkMahjongReq({
        seats: mkMahjongReq().seats.map((s) =>
          s.seat === 0 ? { ...s, huHistory: [{ ...HU_FIRST, fan: '3' as never }] } : s,
        ),
      }),
    );
    expect(badHistoryEntry.ok).toBe(false);
    if (badHistoryEntry.ok) throw new Error('unreachable: 上一行已断言 ok=false');
    expect(badHistoryEntry.code).toBe(ErrCode.BAD_PARAM);
    expect(badHistoryEntry.message).toMatch(/huHistory/);

    expect(db.records).toHaveLength(0);
    expect(db.players).toHaveLength(0);
  });

  it('推倒胡 tdh：34 位手牌接受并写 variant=tdh；27 位 tdh 手牌拒收', async () => {
    const HAND34 = '0'.repeat(34);
    const base = mkMahjongReq();
    const tdhReq = mkMahjongReq({
      gameVersion: 31,
      variant: 'tdh',
      result: { ...(base.result as MahjongSettlementResult), variant: 'tdh' },
      seats: base.seats.map((s) => ({ ...s, hand: HAND34, ...(s.finalHand ? { finalHand: HAND34 } : {}) })),
    });
    const ok = await makeController(db).write(tdhReq);
    expect(ok).toEqual({ ok: true, data: { written: true } });
    expect(db.records[0]!.params[5]).toBe('tdh');
    expect(db.players.map((p) => p.params[6])).toEqual([HAND34, HAND34, HAND34, HAND34]);

    const bad = await makeController(db).write(
      mkMahjongReq({
        gameVersion: 32,
        variant: 'tdh',
        result: { ...(base.result as MahjongSettlementResult), variant: 'tdh' },
      }),
    );
    expect(bad.ok).toBe(false);
    if (bad.ok) throw new Error('unreachable: 上一行已断言 ok=false');
    expect(bad.code).toBe(ErrCode.BAD_PARAM);
    expect(bad.message).toMatch(/34/);
  });

  it('山西麻将 sx：34 位手牌接受并写 variant=sx；27 位 sx 手牌拒收；非法 variant 文案含 sx', async () => {
    const HAND34 = '0'.repeat(34);
    const base = mkMahjongReq();
    const sxReq = mkMahjongReq({
      gameVersion: 33,
      variant: 'sx',
      result: { ...(base.result as MahjongSettlementResult), variant: 'sx' },
      seats: base.seats.map((s) => ({ ...s, hand: HAND34, ...(s.finalHand ? { finalHand: HAND34 } : {}) })),
    });
    const ok = await makeController(db).write(sxReq);
    expect(ok).toEqual({ ok: true, data: { written: true } });
    expect(db.records[0]!.params[5]).toBe('sx');
    expect(db.players.map((p) => p.params[6])).toEqual([HAND34, HAND34, HAND34, HAND34]);

    const bad = await makeController(db).write(
      mkMahjongReq({
        gameVersion: 34,
        variant: 'sx',
        result: { ...(base.result as MahjongSettlementResult), variant: 'sx' },
      }),
    );
    expect(bad.ok).toBe(false);
    if (bad.ok) throw new Error('unreachable: 上一行已断言 ok=false');
    expect(bad.code).toBe(ErrCode.BAD_PARAM);
    expect(bad.message).toMatch(/34/);

    const badVariant = await makeController(db).write(
      mkMahjongReq({
        gameVersion: 35,
        variant: 'bogus' as never,
        result: { ...(base.result as MahjongSettlementResult), variant: 'bogus' as never },
      }),
    );
    expect(badVariant.ok).toBe(false);
    if (badVariant.ok) throw new Error('unreachable: 上一行已断言 ok=false');
    expect(badVariant.message).toContain('xzdd/xlch/xzdd_hz/xlch_hz/tdh/sx');
  });

  it('红中变体 xzdd_hz/xlch_hz：34 位手牌接受；27 位拒收', async () => {
    const HAND34 = '0'.repeat(34);
    for (const [idx, variant] of (['xzdd_hz', 'xlch_hz'] as const).entries()) {
      const base = mkMahjongReq();
      const okReq = mkMahjongReq({
        gameVersion: 40 + idx * 2,
        variant,
        result: { ...(base.result as MahjongSettlementResult), variant },
        seats: base.seats.map((s) => ({ ...s, hand: HAND34, ...(s.finalHand ? { finalHand: HAND34 } : {}) })),
      });
      const ok = await makeController(db).write(okReq);
      expect(ok, variant).toEqual({ ok: true, data: { written: true } });
      expect(db.records.at(-1)!.params[5]).toBe(variant);

      const bad = await makeController(db).write(
        mkMahjongReq({
          gameVersion: 41 + idx * 2,
          variant,
          result: { ...(base.result as MahjongSettlementResult), variant },
        }),
      );
      expect(bad.ok, variant).toBe(false);
      if (bad.ok) throw new Error('unreachable: 上一行已断言 ok=false');
      expect(bad.code).toBe(ErrCode.BAD_PARAM);
      expect(bad.message).toMatch(/34/);
    }
  });
});

describe('S4：record.write 麻将副露 effectiveType/wildcardCount 校验', () => {
  let db: FakeMahjongDb;

  beforeEach(() => {
    db = new FakeMahjongDb();
    db.users.set('u-A', '甲');
    db.users.set('u-B', '乙');
    db.users.set('u-C', '丙');
  });

  function reqWithVariant(
    variant: 'xzdd' | 'xlch' | 'xzdd_hz' | 'xlch_hz' | 'tdh' | 'sx',
    over: Partial<RecordWriteRequest> = {},
  ): RecordWriteRequest {
    const base = mkMahjongReq();
    const hand = variant === 'xzdd' || variant === 'xlch' ? HAND27 : '0'.repeat(34);
    const req = mkMahjongReq({
      variant,
      result: { ...(base.result as MahjongSettlementResult), variant },
      seats: base.seats.map((s) => ({
        ...s,
        hand,
        ...(s.finalHand ? { finalHand: hand } : {}),
      })),
    });
    return { ...req, ...over };
  }

  function withSeat2Melds(req: RecordWriteRequest, melds: unknown): RecordWriteRequest {
    return {
      ...req,
      seats: req.seats.map((s) => (s.seat === 2 ? { ...s, melds: melds as never } : s)),
    };
  }

  it('hz 合法副露落库保留字段与 claimedTile', async () => {
    const melds = [
      { kind: 'peng', tiles: [{ s: 0, r: 5 }, { s: 0, r: 5 }, { s: 0, r: 5 }] },
      {
        kind: 'peng',
        tiles: [{ s: 0, r: 5 }, { s: 4, r: 1 }, { s: 0, r: 5 }],
        fromSeat: 1,
        claimedTile: { s: 0, r: 5 },
        effectiveType: 4,
        wildcardCount: 1,
      },
      {
        kind: 'peng',
        tiles: [{ s: 4, r: 1 }, { s: 4, r: 1 }, { s: 4, r: 1 }],
        fromSeat: 1,
        effectiveType: 31,
        wildcardCount: 0,
      },
    ];
    const res = await makeController(db).write(withSeat2Melds(reqWithVariant('xzdd_hz'), melds));
    expect(res).toEqual({ ok: true, data: { written: true } });
    const seat2 = db.players.find((p) => p.seat === 2)!;
    expect(JSON.parse(String(seat2.params[8]))).toEqual(melds);
  });

  it('xlch_hz 合法副露接受；显式 melds=[] 放行', async () => {
    db = new FakeMahjongDb();
    const melds = [
      {
        kind: 'peng',
        tiles: [{ s: 1, r: 5 }, { s: 4, r: 1 }, { s: 1, r: 5 }],
        fromSeat: 1,
        claimedTile: { s: 1, r: 5 },
        effectiveType: 13,
        wildcardCount: 1,
      },
    ];
    const ok = await makeController(db).write(withSeat2Melds(reqWithVariant('xlch_hz'), melds));
    expect(ok).toEqual({ ok: true, data: { written: true } });
    const seat2 = db.players.find((p) => p.seat === 2)!;
    expect(JSON.parse(String(seat2.params[8]))).toEqual(melds);

    db = new FakeMahjongDb();
    const empty = await makeController(db).write(withSeat2Melds(reqWithVariant('xlch_hz'), []));
    expect(empty).toEqual({ ok: true, data: { written: true } });
  });

  it('hz 非法字段拒绝（BAD_PARAM、message 含 melds、事务未调用）', async () => {
    const cases: Array<[string, unknown]> = [
      ['effectiveType out of range', [{ kind: 'peng', tiles: [{ s: 0, r: 5 }], effectiveType: 32 }]],
      ['effectiveType non-integer', [{ kind: 'peng', tiles: [{ s: 0, r: 5 }], effectiveType: 1.5 }]],
      ['wc>0 without et', [{ kind: 'peng', tiles: [{ s: 4, r: 1 }], wildcardCount: 1 }]],
      ['wc>0 et=27', [{ kind: 'peng', tiles: [{ s: 4, r: 1 }], effectiveType: 27, wildcardCount: 1 }]],
      ['et=31 wc=1', [{ kind: 'peng', tiles: [{ s: 4, r: 1 }], effectiveType: 31, wildcardCount: 1 }]],
      ['angang + wc>0', [{ kind: 'angang', tiles: [{ s: 4, r: 1 }], effectiveType: 4, wildcardCount: 1 }]],
      ['wc out of range', [{ kind: 'peng', tiles: [{ s: 4, r: 1 }], effectiveType: 4, wildcardCount: 4 }]],
      ['melds not array', { nope: true }],
    ];
    for (const [name, melds] of cases) {
      db = new FakeMahjongDb();
      const res = await makeController(db).write(withSeat2Melds(reqWithVariant('xlch_hz'), melds));
      expect(res.ok, name).toBe(false);
      if (res.ok) throw new Error('unreachable: 上一行已断言 ok=false');
      expect(res.code, name).toBe(ErrCode.BAD_PARAM);
      expect(res.message, name).toMatch(/melds/);
      expect(db.records, name).toHaveLength(0);
      expect(db.players, name).toHaveLength(0);
      expect(db.transactionCalls, name).toBe(0);
      expect(db.queries, name).toHaveLength(0);
    }
  });

  it('普通变体（xzdd/xlch/tdh/sx）带特殊字段拒绝、合法普通副露与缺省放行', async () => {
    const special = [
      {
        kind: 'peng',
        tiles: [{ s: 0, r: 5 }, { s: 0, r: 5 }, { s: 0, r: 5 }],
        effectiveType: 4,
        wildcardCount: 1,
      },
    ];
    for (const variant of ['xzdd', 'xlch', 'tdh', 'sx'] as const) {
      db = new FakeMahjongDb();
      const bad = await makeController(db).write(withSeat2Melds(reqWithVariant(variant), special));
      expect(bad.ok, variant).toBe(false);
      if (bad.ok) throw new Error('unreachable');
      expect(bad.code, variant).toBe(ErrCode.BAD_PARAM);
      expect(bad.message, variant).toMatch(/melds/);
      expect(db.transactionCalls, variant).toBe(0);
    }
    for (const variant of ['xzdd', 'xlch', 'tdh', 'sx'] as const) {
      db = new FakeMahjongDb();
      const normal = [{ kind: 'peng', tiles: [{ s: 0, r: 5 }, { s: 0, r: 5 }, { s: 0, r: 5 }] }];
      const ok = await makeController(db).write(withSeat2Melds(reqWithVariant(variant), normal));
      expect(ok, variant).toEqual({ ok: true, data: { written: true } });
    }
    // 旧请求：melds 缺省放行
    db = new FakeMahjongDb();
    const base = reqWithVariant('xlch');
    const omitted = {
      ...base,
      seats: base.seats.map((s) => {
        const { melds: _m, ...rest } = s;
        return rest;
      }),
    };
    const okOld = await makeController(db).write(omitted);
    expect(okOld).toEqual({ ok: true, data: { written: true } });
  });
});

describe('T7：二人麻将（ermj）记录校验与持久化', () => {
  const HAND34 = '0'.repeat(34);

  function mkErmjReq(over: Partial<RecordWriteRequest> = {}): RecordWriteRequest {
    const base: RecordWriteRequest = {
      roomCode: 'ERMJ01',
      gameVersion: 1,
      mode: 'practice',
      baseScore: 15,
      gameType: 'mahjong',
      playerCount: 2,
      dealerSeat: 0,
      variant: 'ermj',
      result: {
        roomCode: 'ERMJ01',
        gameType: 'mahjong',
        playerCount: 2,
        baseScore: 15,
        variant: 'ermj',
        winnerSeats: [0],
        scoreChanges: [
          { seat: 0, delta: 90 },
          { seat: 1, delta: -90 },
        ],
        fanDetails: [{ seat: 0, fan: 6, multiplier: 6, items: ['混一色×6'] }],
        events: [
          {
            kind: 'hu',
            seq: 1,
            seat: 0,
            fromSeat: null,
            fan: 6,
            multiplier: 6,
            payers: [{ seat: 1, amount: 90 }],
            items: ['混一色×6'],
          },
        ],
        burn: [],
        rakeTotal: 0,
        chajiao: [],
        liuju: false,
        huazhuSeats: [],
        endReason: 'win',
        writtenOff: [],
        revealedHands: [{ seat: 0, tiles: [], huTile: { s: 0, r: 1 } }],
        meldsBySeat: [
          { seat: 0, melds: [] },
          { seat: 1, melds: [] },
        ],
        lackSuits: [null, null],
        rulesPreset: 'ermj',
      } as MahjongSettlementResult,
      seats: [
        {
          seat: 0,
          userId: 'u-A',
          isRobot: false,
          robotId: null,
          hand: HAND34,
          isOut: true,
          huHistory: [
            {
              seat: 0,
              fromSeat: null,
              tile: { s: 0, r: 1 },
              fan: 6,
              multiplier: 6,
              items: ['混一色×6'],
              selfDraw: true,
            },
          ],
        },
        {
          seat: 1,
          userId: 'u-B',
          isRobot: false,
          robotId: null,
          hand: HAND34,
          isOut: false,
          huHistory: [],
        },
      ],
      startedAt: T0,
      endedAt: T0 + 60_000,
    };
    return { ...base, ...over };
  }

  it('合法 2 座/34 位/筒条位全 0：通过并写 player_count=2、variant=ermj', async () => {
    const db = new FakeMahjongDb();
    const res = await makeController(db).write(mkErmjReq());
    expect(res).toEqual({ ok: true, data: { written: true } });
    expect(db.records).toHaveLength(1);
    expect(db.records[0]!.params[4]).toBe(2); // player_count
    expect(db.records[0]!.params[5]).toBe('ermj'); // variant
    expect(db.players).toHaveLength(2);
    expect(db.players.map((p) => p.params[6])).toEqual([HAND34, HAND34]);
  });

  it('拒收矩阵：人数/座位/手牌位数与筒条位/座位范围重复/variant 冲突', async () => {
    const cases: Array<{ name: string; req: RecordWriteRequest; match: RegExp }> = [
      {
        name: 'result.playerCount=4',
        req: mkErmjReq({
          playerCount: 2,
          result: {
            ...(mkErmjReq().result as MahjongSettlementResult),
            playerCount: 4,
          } as MahjongSettlementResult,
        }),
        match: /playerCount 必须是 2/,
      },
      {
        name: 'req.playerCount=4',
        req: mkErmjReq({ playerCount: 4 }),
        match: /playerCount 必须是 2/,
      },
      {
        name: 'seats 长度 3',
        req: mkErmjReq({
          seats: [
            ...mkErmjReq().seats,
            { seat: 1, userId: 'u-C', isRobot: false, robotId: null, hand: HAND34, isOut: false, huHistory: [] },
          ],
        }),
        match: /seats 必须恰 2 条/,
      },
      {
        name: 'hand 筒位非 0（idx 9）',
        req: mkErmjReq({
          seats: mkErmjReq().seats.map((s) =>
            s.seat === 0 ? { ...s, hand: `${'0'.repeat(9)}1${'0'.repeat(24)}` } : s,
          ),
        }),
        match: /筒\/条位为 0/,
      },
      {
        name: 'finalHand 条位非 0（idx 26）',
        req: mkErmjReq({
          seats: mkErmjReq().seats.map((s) =>
            s.seat === 1 ? { ...s, finalHand: `${'0'.repeat(26)}1${'0'.repeat(7)}` } : s,
          ),
        }),
        match: /finalHand 必须是 34 位数字且筒\/条位为 0/,
      },
      {
        name: 'hand 非数字',
        req: mkErmjReq({
          seats: mkErmjReq().seats.map((s) =>
            s.seat === 0 ? { ...s, hand: `x${'0'.repeat(33)}` } : s,
          ),
        }),
        match: /34 位数字/,
      },
      {
        name: 'seats[].seat 越界',
        req: mkErmjReq({
          seats: mkErmjReq().seats.map((s) => (s.seat === 1 ? { ...s, seat: 2 } : s)),
        }),
        match: /seats\[\]\.seat 必须是 0\.\.1/,
      },
      {
        name: 'seats[].seat 重复',
        req: mkErmjReq({
          seats: mkErmjReq().seats.map((s) => ({ ...s, seat: 0 })),
        }),
        match: /不能重复/,
      },
      {
        name: 'winnerSeats 越界',
        req: mkErmjReq({
          result: {
            ...(mkErmjReq().result as MahjongSettlementResult),
            winnerSeats: [2],
          } as MahjongSettlementResult,
        }),
        match: /winnerSeats 必须是 0\.\.1/,
      },
      {
        name: 'scoreChanges 长度 4',
        req: mkErmjReq({
          result: {
            ...(mkErmjReq().result as MahjongSettlementResult),
            scoreChanges: [
              { seat: 0, delta: 10 },
              { seat: 1, delta: -10 },
              { seat: 2, delta: 0 },
              { seat: 3, delta: 0 },
            ],
          } as MahjongSettlementResult,
        }),
        match: /scoreChanges 必须恰 2 条/,
      },
      {
        name: 'scoreChanges seat 重复（零和假象）',
        req: mkErmjReq({
          result: {
            ...(mkErmjReq().result as MahjongSettlementResult),
            scoreChanges: [
              { seat: 0, delta: 10 },
              { seat: 0, delta: -10 },
            ],
          } as MahjongSettlementResult,
        }),
        match: /scoreChanges\.seat 不能重复/,
      },
      {
        name: 'variant 冲突（req xzdd / result ermj）',
        req: mkErmjReq({ variant: 'xzdd' }),
        match: /冲突/,
      },
    ];
    for (const c of cases) {
      const db = new FakeMahjongDb();
      const res = await makeController(db).write(c.req);
      expect(res.ok, `${c.name} 应被拒收`).toBe(false);
      if (res.ok) continue;
      expect(res.code, c.name).toBe(ErrCode.BAD_PARAM);
      expect(res.message, c.name).toMatch(c.match);
      expect(db.records, `${c.name} 拒绝时不得落库`).toHaveLength(0);
    }
  });
});
