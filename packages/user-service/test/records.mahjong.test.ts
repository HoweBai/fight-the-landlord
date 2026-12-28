import { describe, expect, it } from 'vitest';
import { ErrCode } from '@fight-the-landlord/protocol';
import { RecordsService } from '../src/records/records.service';

/**
 * T12：麻将战绩查询面。
 *
 * 判据：只本人（SQL 身份参数）、只给自己的初始手牌（`ownHand`）、他人行不含手牌字段、
 * 座位/缺门/番/分差原样映射、游标由最后一行生成。
 *
 * T22（血流 spec §4.7 / D16）：页面读 `variant`、座位读 `won`/`hu_history`；
 * 旧行 `variant NULL ⇒ xzdd`、`hu_history NULL ⇒ []`（胡次数由 `won` 回落）。
 * T1 的可选字段（`variant`/`won`/`huHistory`）在出站 DTO 中**必出**。
 */
const T0 = Date.parse('2026-10-03T10:00:00.000Z');

/** 一条胡牌记录（`MahjongHuInfo` 形状；T21 落库 JSON 同形）。 */
const HU_S1 = {
  seat: 1,
  fromSeat: null,
  tile: { s: 2, r: 9 },
  fan: 1,
  multiplier: 2,
  items: ['自摸'],
  selfDraw: true,
};
const HU_S2_A = {
  seat: 2,
  fromSeat: 0,
  tile: { s: 1, r: 5 },
  fan: 3,
  multiplier: 8,
  items: ['对对胡'],
  selfDraw: false,
};
const HU_S2_B = {
  seat: 2,
  fromSeat: null,
  tile: { s: 0, r: 7 },
  fan: 2,
  multiplier: 4,
  items: ['自摸'],
  selfDraw: true,
};

function serviceWith(rows: {
  page: unknown[];
  players: unknown[];
}): { service: RecordsService; calls: Array<{ sql: string; params: unknown[] }> } {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const dataSource = {
    query: (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      if (sql.includes('FROM `game_record_players_mahjong` mine')) {
        return Promise.resolve(rows.page);
      }
      if (sql.includes('FROM `game_record_players_mahjong` WHERE')) {
        return Promise.resolve(rows.players);
      }
      return Promise.reject(new Error(`未识别 SQL：${sql}`));
    },
  };
  return { service: new RecordsService(dataSource as never), calls };
}

describe('RecordsService.getMyMahjongRecords', () => {
  /** 旧行形态：`variant`/`hu_history` 为 NULL（T21 迁移前落库）。 */
  const page = [
    {
      mine_id: 9,
      my_seat: 2,
      ended_at: T0 + 60_000,
      record_id: 7,
      room_code: 'MJ01',
      mode: 'gold',
      player_count: 4,
      variant: null,
      base_score: 15,
      dealer_seat: 1,
    },
  ];
  const players = [0, 1, 2, 3].map((seat) => ({
    record_id: 7,
    seat,
    nickname: seat === 0 ? '甲' : null,
    is_robot: seat === 3 ? 1 : 0,
    hand: '1'.repeat(27),
    final_hand: seat === 1 ? '2'.repeat(27) : null,
    melds: [],
    discards: [],
    lack_suit: seat,
    is_out: seat === 1 ? 1 : 0,
    won: seat === 1 ? 1 : 0,
    hu_history: null,
    fan: seat === 1 ? 3 : null,
    multiplier: seat === 1 ? 8 : null,
    score_change: seat === 1 ? 30 : seat === 2 ? -10 : -10,
  }));

  it('只查本人 + 只给自己的初始手牌；他人行不含 hand/finalHand', async () => {
    const { service, calls } = serviceWith({ page, players });
    const out = await service.getMyMahjongRecords('u-me');

    expect(calls[0]!.params[0]).toBe('u-me');
    expect(out.items).toHaveLength(1);
    const rec = out.items[0]!;
    expect(rec).toMatchObject({
      roomCode: 'MJ01',
      gameType: 'mahjong',
      mode: 'gold',
      playerCount: 4,
      dealerSeat: 1,
      ownSeat: 2,
      ownHand: '1'.repeat(27),
      endedAt: T0 + 60_000,
    });
    expect(rec.seats).toHaveLength(4);
    expect(rec.seats[0]).toMatchObject({ seat: 0, nickname: '甲' });
    expect(rec.seats[1]).toMatchObject({ seat: 1, isOut: true, fan: 3, delta: 30 });
    expect(rec.seats[3]).toMatchObject({ seat: 3 });
    expect(rec.seats[3]).not.toHaveProperty('isRobot');
    for (const seat of rec.seats) {
      expect(seat).not.toHaveProperty('hand');
      expect(seat).not.toHaveProperty('finalHand');
    }
    expect(out.nextCursor).toBeNull();
  });

  it('xlch：variant/won 必出；hu_history 多胡原样出站（对象与 JSON 串两种驱动形态）', async () => {
    const xlchPage = [{ ...page[0]!, variant: 'xlch' }];
    const xlchPlayers = [
      { ...players[0]!, won: 0, hu_history: null },
      // mysql2 对 tinyint 可能回 '1' 串；JSON 列通常回已解析对象，部分驱动回 JSON 串 —— 都要归一。
      { ...players[1]!, is_out: 0, fan: 1, multiplier: 2, won: '1', hu_history: JSON.stringify([HU_S1]) },
      { ...players[2]!, won: 1, hu_history: [HU_S2_A, HU_S2_B] },
      { ...players[3]!, won: 0, hu_history: null },
    ];
    const { service } = serviceWith({ page: xlchPage, players: xlchPlayers });
    const out = await service.getMyMahjongRecords('u-me');

    const rec = out.items[0]!;
    expect(rec.variant).toBe('xlch');
    expect('variant' in rec).toBe(true);
    expect(rec.seats[0]!.won).toBe(false);
    expect(rec.seats[0]!.huHistory).toEqual([]);
    expect(rec.seats[1]!.won).toBe(true);
    expect(rec.seats[1]!.huHistory).toEqual([HU_S1]);
    expect(rec.seats[2]!.won).toBe(true);
    expect(rec.seats[2]!.huHistory).toEqual([HU_S2_A, HU_S2_B]);
    expect(rec.seats[3]!.won).toBe(false);
    expect(rec.seats[3]!.huHistory).toEqual([]);
    for (const seat of rec.seats) {
      expect('won' in seat).toBe(true);
      expect('huHistory' in seat).toBe(true);
    }
  });

  it('旧行：variant NULL ⇒ xzdd；hu_history NULL ⇒ []（胡次数由 won 回落，服务端不造胡）', async () => {
    const { service } = serviceWith({ page, players });
    const out = await service.getMyMahjongRecords('u-me');

    const rec = out.items[0]!;
    expect(rec.variant).toBe('xzdd');
    expect('variant' in rec).toBe(true);
    expect(rec.seats[1]!.won).toBe(true);
    expect(rec.seats[1]!.huHistory).toEqual([]);
    expect(rec.seats[2]!.won).toBe(false);
    expect(rec.seats[2]!.huHistory).toEqual([]);
    for (const seat of rec.seats) {
      expect('won' in seat).toBe(true);
      expect('huHistory' in seat).toBe(true);
    }
  });

  it('坏值兜底：非法 variant ⇒ xzdd（不透出坏值）；hu_history 坏 JSON ⇒ []（不 500）', async () => {
    const bogusPage = [{ ...page[0]!, variant: 'bogus' }];
    const bogusPlayers = [
      { ...players[0]!, won: 0, hu_history: '{oops' },
      ...players.slice(1),
    ];
    const { service } = serviceWith({ page: bogusPage, players: bogusPlayers });
    const out = await service.getMyMahjongRecords('u-me');

    const rec = out.items[0]!;
    expect(rec.variant).toBe('xzdd');
    expect(rec.seats[0]!.huHistory).toEqual([]);
    expect(rec.seats[0]!.won).toBe(false);
  });

  it('SQL 显式选取新列：页面 r.variant；座位 won/hu_history', async () => {
    const { service, calls } = serviceWith({ page, players });
    await service.getMyMahjongRecords('u-me');

    expect(calls[0]!.sql).toContain('r.`variant`');
    expect(calls[1]!.sql).toContain('`won`');
    expect(calls[1]!.sql).toContain('`hu_history`');
  });

  it('翻页：多取一行判 hasMore，游标出自本页最后一行', async () => {
    const second = { ...page[0]!, mine_id: 8, ended_at: T0 };
    const { service } = serviceWith({ page: [page[0]!, second], players });
    const out = await service.getMyMahjongRecords('u-me', { limit: '1' });
    expect(out.items).toHaveLength(1);
    expect(out.nextCursor).not.toBeNull();
  });

  it('variant 筛选：非 xzdd 精确匹配；SQL 与 params 同序（userId → mode → variant → from/to → limit+1）', async () => {
    const { service, calls } = serviceWith({ page, players });
    await service.getMyMahjongRecords('u-me', {
      mode: 'gold',
      variant: 'xlch',
      from: T0,
      to: T0 + 86_400_000,
      limit: '1',
    });
    const q = calls[0]!;
    expect(q.params).toEqual(['u-me', 'gold', 'xlch', T0, T0 + 86_400_000, 2]);
    expect(q.sql).toMatch(
      /r\.`mode` = \? AND r\.`variant` = \? AND mine\.`ended_at` >= \? AND mine\.`ended_at` < \?/,
    );
  });

  it('variant=xzdd 时包含旧行 variant IS NULL；无 variant 不追加子句', async () => {
    const a = serviceWith({ page, players });
    await a.service.getMyMahjongRecords('u-me', { variant: 'xzdd' });
    expect(a.calls[0]!.sql).toContain('(r.`variant` = ? OR r.`variant` IS NULL)');
    expect(a.calls[0]!.params).toEqual(['u-me', 'xzdd', 21]);

    const b = serviceWith({ page, players });
    await b.service.getMyMahjongRecords('u-me');
    expect(b.calls[0]!.sql).not.toContain('r.`variant` = ?');
    expect(b.calls[0]!.params).toEqual(['u-me', 21]);
  });

  it('ermj 行：playerCount 读列与变体配对（2 座/34 位 ownHand）；variant=ermj 精确筛选', async () => {
    const ermjPage = [
      {
        mine_id: 11,
        my_seat: 0,
        ended_at: T0 + 120_000,
        record_id: 9,
        room_code: 'MJERMJ',
        mode: 'practice',
        player_count: 2,
        variant: 'ermj',
        base_score: 15,
        dealer_seat: 1,
      },
    ];
    const ermjPlayers = [0, 1].map((seat) => ({
      record_id: 9,
      seat,
      nickname: seat === 0 ? '甲' : null,
      is_robot: 0,
      hand: '0'.repeat(34),
      final_hand: null,
      melds: [],
      discards: [],
      lack_suit: null,
      is_out: seat === 0 ? 1 : 0,
      won: seat === 0 ? 1 : 0,
      hu_history: null,
      fan: null,
      multiplier: null,
      score_change: seat === 0 ? 90 : -90,
    }));
    const { service, calls } = serviceWith({ page: ermjPage, players: ermjPlayers });
    const out = await service.getMyMahjongRecords('u-me', { variant: 'ermj' });
    expect(calls[0]!.sql).toContain('r.`variant` = ?');
    expect(calls[0]!.sql).not.toContain('IS NULL');
    expect(calls[0]!.params).toEqual(['u-me', 'ermj', 21]);
    const rec = out.items[0]!;
    expect(rec.variant).toBe('ermj');
    expect(rec.playerCount).toBe(2);
    expect(rec.seats).toHaveLength(2);
    expect(rec.ownHand).toBe('0'.repeat(34));
    expect(rec.ownHand).not.toContain('undefined');

    // 坏/旧行列：variant=ermj 但 player_count=4 ⇒ 按变体归一为 2
    const badPage = [{ ...ermjPage[0]!, record_id: 10, player_count: 4 }];
    const badPlayers = ermjPlayers.map((p) => ({ ...p, record_id: 10 }));
    const bad = serviceWith({ page: badPage, players: badPlayers });
    const badOut = await bad.service.getMyMahjongRecords('u-me', { variant: 'ermj' });
    expect(badOut.items[0]!.playerCount).toBe(2);
  });

  it('非法 variant 抛 BAD_PARAM，文案列出合法变体（不是 mode 取值）', async () => {
    const { service } = serviceWith({ page, players });
    for (const bad of ['bogus', '']) {
      const err = await service.getMyMahjongRecords('u-me', { variant: bad }).catch((e: unknown) => e);
      expect(err).toMatchObject({
        code: ErrCode.BAD_PARAM,
        message: expect.stringContaining('variant 须为 xzdd/xlch/xzdd_hz/xlch_hz/tdh/sx'),
      });
      expect((err as Error).message).not.toContain('random/practice/gold');
    }
  });
});
