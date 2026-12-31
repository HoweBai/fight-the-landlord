/**
 * ② 金币场 T5（规格 §5 失败分级表逐条 + 收尾链）：**写边/读边的分级**与**收尾三态**。
 *
 * 判据形态：
 *  - 超时/传输/10007 ⇒ 同 id 同载荷重发 ≤2 次（300ms/1s）；超时后重发 replayed ⇒
 *    **只记一次账**（apply 恰好两次、moneyDelta/广播各恰好一次）；
 *  - 14001 ⇒ 重读重算、`:r2` 至多一轮（断言第二次 actionId 与重算后的 entries）；
 *    仍 14001 ⇒ 入 outbox（round=2）；
 *  - 10001/14002 ⇒ 终态：**一次 apply 都不重发**、不入 outbox、dropped + ERROR；
 *  - 读边失败 ⇒ 同阶梯重发；最终失败 ⇒ dropped 且**不调 apply**（不编造 delta）；
 *  - `game.balances` 三态：成功=balanceAfter / replayed=历史快照（标注=结算时刻值）/
 *    全零=get 值；零 delta 座无 balanceAfter ⇒ 机器人钩子跳过该座。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrCode, type MahjongSettlementResult } from '@fight-the-landlord/protocol';
import { CurrencyServiceError } from '../../src/currency/currency.client';
import type { Room } from '../../src/rooms/rooms.service';
import { metricValue } from '../helpers/metric-readout';
import { currencySettleResidueTotal } from '../../src/metrics/room.metrics';
import {
  applyOk,
  balancesFor,
  installSink,
  makeHarness,
  restoreLogger,
  resultCount,
  validInput,
  type SettleHarness,
} from './helpers';

afterEach(() => {
  restoreLogger();
});

const ENTRY = [
  { ownerId: 'alice', ownerType: 'user', delta: 30 },
  { ownerId: 'bot-int-1', ownerType: 'robot', delta: -15 },
  { ownerId: 'carol', ownerType: 'user', delta: -15 },
];

/** 用假定时器把 settle 推到结束（退避 300ms/1s 的阶梯）。 */
async function settleWithTimers(h: SettleHarness, input = validInput()): Promise<void> {
  vi.useFakeTimers();
  try {
    const p = h.svc.settle(input);
    const expectation = expect(p).resolves.toBeUndefined();
    await vi.advanceTimersByTimeAsync(2_000);
    await expectation;
  } finally {
    vi.useRealTimers();
  }
}

describe('10007（超时/传输）：同 id 同载荷重发 ≤2 次 ⇒ 仍失败入 settle:outbox', () => {
  it('apply 恰 3 次（首发+2 重发，载荷逐字相同）；outbox 条目结构逐字段；两个指标', async () => {
    const h = makeHarness();
    h.currency.get.mockResolvedValue(balancesFor());
    h.currency.apply.mockRejectedValue(
      new CurrencyServiceError(ErrCode.UPSTREAM_UNAVAILABLE, 'transport down'),
    );
    const retriedBefore = await resultCount('retried');
    const outboxedBefore = await resultCount('outboxed');

    await settleWithTimers(h);

    expect(h.currency.apply).toHaveBeenCalledTimes(3);
    for (const call of h.currency.apply.mock.calls) {
      expect(call[0]).toEqual({
        actionId: 'settle:ROOM01:7',
        source: 'game_settle',
        entries: ENTRY,
        refId: 'ROOM01:7',
        burn: { residue: 0, rake: 0 },
        gameType: 'doudizhu',
        playerCount: 3,
      });
    }
    await expect(resultCount('retried')).resolves.toBe(retriedBefore + 2);
    await expect(resultCount('outboxed')).resolves.toBe(outboxedBefore + 1);

    const outbox = await h.redis.hgetall('settle:outbox');
    const entry = JSON.parse(outbox['ROOM01:7']!) as Record<string, unknown>;
    expect(entry).toEqual({
      actionId: 'settle:ROOM01:7',
      entries: ENTRY,
      roomCode: 'ROOM01',
      gameVersion: 7,
      round: 1,
      residue: 0,
      rakeTotal: 0,
      seats: [
        { seat: 0, ownerId: 'alice', ownerType: 'user' },
        { seat: 1, ownerId: 'bot-int-1', ownerType: 'robot' },
        { seat: 2, ownerId: 'carol', ownerType: 'user' },
      ],
      createdAt: expect.any(Number),
      // 多玩法（Task 2.5 / N2）：条目本身带玩法/人数（重发从条目取，不得缺省 3 座）。
      gameType: 'doudizhu',
      playerCount: 3,
      baseScore: 15,
    });
    expect('variant' in entry, '血流 T19：斗地主条目不得凭空补变体（重放指纹零变化）').toBe(false);
    // 收尾链**不得**在 outbox 路径发生（没有 effective 的 apply 结果）
    expect(h.broadcasts).toEqual([]);
    expect(h.record.moneyDelta).not.toHaveBeenCalled();
    expect(h.robotHook.afterSettle).not.toHaveBeenCalled();
  });

  it('ERROR 日志响亮（含 roomCode/version）', async () => {
    const records = installSink();
    const h = makeHarness();
    h.currency.get.mockResolvedValue(balancesFor());
    h.currency.apply.mockRejectedValue(
      new CurrencyServiceError(ErrCode.UPSTREAM_UNAVAILABLE, 'transport down'),
    );

    await settleWithTimers(h);

    const line = records.find((r) => r.msg.includes('outboxed'));
    expect(line, '入箱必须 ERROR（宁可账面可见地没结算，不可静默）').toBeDefined();
    expect(line!.level).toBe('error');
    expect(line!.msg).toContain('ROOM01');
  });

  it('入箱**写入失败** ⇒ ERROR「未入箱、按 actionId 对账」+ dropped（**不计 outboxed**——条目不存在）', async () => {
    const records = installSink();
    const h = makeHarness();
    h.currency.get.mockResolvedValue(balancesFor());
    h.currency.apply.mockRejectedValue(
      new CurrencyServiceError(ErrCode.UPSTREAM_UNAVAILABLE, 'transport down'),
    );
    h.redis.hset.mockRejectedValueOnce(new Error('redis write down'));
    const outboxedBefore = await resultCount('outboxed');
    const droppedBefore = await resultCount('dropped');

    await settleWithTimers(h);

    // 本流程只有入箱这一次 hset（收尾链未发生）——确认失败的正是写箱
    expect(h.redis.hset).toHaveBeenCalledTimes(1);
    await expect(
      resultCount('outboxed'),
      '写箱失败不得计 outboxed：条目不存在，sweeper 永远不会认领它（虚假承诺会把告警面口径带偏）',
    ).resolves.toBe(outboxedBefore);
    await expect(resultCount('dropped'), '钱未动且无自动重试 ⇒ 落 dropped 口径').resolves.toBe(
      droppedBefore + 1,
    );
    await expect(h.redis.hgetall('settle:outbox'), '条目确实没入箱').resolves.toEqual({});
    const line = records.find((r) => r.msg.includes('NOT queued'));
    expect(line, '写箱失败必须响亮 ERROR（否则钱静默没结算且无队列留痕）').toBeDefined();
    expect(line!.level).toBe('error');
    expect(line!.msg).toContain('manual reconciliation by actionId=settle:ROOM01:7');
    expect(records.some((r) => r.msg.includes('sweeper will resend'))).toBe(false);
  });
});

describe('超时后重发 replayed ⇒ 只记一次账', () => {
  it('apply 恰 2 次；replayed 响应照走收尾；广播用历史快照值（语义=结算时刻值）', async () => {
    const h = makeHarness();
    h.currency.get.mockResolvedValue(balancesFor());
    h.currency.apply
      .mockRejectedValueOnce(new CurrencyServiceError(ErrCode.UPSTREAM_UNAVAILABLE, 'timed out'))
      .mockImplementationOnce(async (req: { actionId: string; entries: typeof ENTRY }) =>
        applyOk(req.actionId, req.entries, { alice: 1030, 'bot-int-1': 985, carol: 985 }, true),
      );
    const retriedBefore = await resultCount('retried');
    const replayedBefore = await resultCount('replayed');

    await settleWithTimers(h);

    // 只记一次账：一次成功（replayed）——apply 恰两次、moneyDelta 恰一次、广播恰一次
    expect(h.currency.apply).toHaveBeenCalledTimes(2);
    expect(h.record.moneyDelta).toHaveBeenCalledTimes(1);
    expect(h.record.moneyDelta).toHaveBeenCalledWith({
      roomCode: 'ROOM01',
      gameVersion: 7,
      deltas: [
        { seat: 0, delta: 30 },
        { seat: 1, delta: -15 },
        { seat: 2, delta: -15 },
      ],
    });
    expect(h.broadcasts).toEqual([
      {
        roomCode: 'ROOM01',
        version: 7,
        balances: [
          { seat: 0, balance: 1030 },
          { seat: 1, balance: 985 },
          { seat: 2, balance: 985 },
        ],
      },
    ]);
    expect(h.robotHook.afterSettle).toHaveBeenCalledTimes(1);
    await expect(resultCount('retried')).resolves.toBe(retriedBefore + 1);
    await expect(resultCount('replayed')).resolves.toBe(replayedBefore + 1);
    await expect(h.redis.hgetall('settle:outbox')).resolves.toEqual({});
  });
});

describe('成功（ok）：收尾三件事的完整契约', () => {
  it('广播=balanceAfter（三座升序）/ moneyDelta matched 齐三座 / 机器人钩子收机器人座的 balanceAfter', async () => {
    const h = makeHarness();
    h.currency.get.mockResolvedValue(balancesFor());
    h.currency.apply.mockImplementation(async (req: { actionId: string; entries: typeof ENTRY }) =>
      applyOk(req.actionId, req.entries, { alice: 1030, 'bot-int-1': 985, carol: 985 }),
    );
    const okBefore = await resultCount('ok');

    await h.svc.settle(validInput());

    await expect(resultCount('ok')).resolves.toBe(okBefore + 1);
    expect(h.broadcasts).toHaveLength(1);
    expect(h.broadcasts[0]!.balances).toEqual([
      { seat: 0, balance: 1030 },
      { seat: 1, balance: 985 },
      { seat: 2, balance: 985 },
    ]);
    expect(h.record.moneyDelta).toHaveBeenCalledTimes(1);
    // B4：抽水按（玩法, 变体）读 —— 非麻将变体恒 undefined（调用形状只多一个显式 undefined）。
    expect(h.configCache.rakePercent).toHaveBeenCalledWith('doudizhu', undefined);
    // 血流 T19：第三参 = 变体（斗地主恒 undefined —— 调用形状零变化）。
    expect(h.robotHook.afterSettle).toHaveBeenCalledWith(
      [{ botId: 'bot-int-1', balanceAfter: 985 }],
      'doudizhu',
      undefined,
      3,
      15,
    );
    await expect(h.redis.hgetall('recordmoney:outbox')).resolves.toEqual({});
  });
});

describe('14001 ⇒ 重读余额、重算、`:r2` 重发至多一轮', () => {
  it('r2 成功：第二次 apply 带 `:r2` 与重算后的 entries；广播/回写用新值', async () => {
    const h = makeHarness();
    // 农民赢（地主 alice 应付 60）：第一读 alice 100（全付）；第二读（r2 重读）alice 只剩 25 ⇒ 截断
    const farmersWin = validInput({
      result: {
        roomCode: 'ROOM01',
        baseScore: 15,
        winner: 'farmer',
        landlordSeat: 0,
        farmerSeats: [1, 2],
        multiplier: 2,
        spring: 'none',
        landlordScoreChange: -60,
        farmerScoreChange: 30,
      },
    });
    h.currency.get
      .mockResolvedValueOnce(balancesFor({ alice: 100 }))
      .mockResolvedValueOnce(balancesFor({ alice: 25 }));
    h.currency.apply.mockRejectedValueOnce(
      new CurrencyServiceError(ErrCode.E_INSUFFICIENT_FUNDS, 'insufficient'),
    );
    h.currency.apply.mockImplementationOnce(async (req: { actionId: string; entries: typeof ENTRY }) =>
      applyOk(req.actionId, req.entries, { alice: 0, 'bot-int-1': 1013, carol: 1012 }),
    );
    const r2Before = await resultCount('r2');
    const residueBefore = await metricValue(currencySettleResidueTotal);

    await h.svc.settle(farmersWin);

    expect(h.currency.get).toHaveBeenCalledTimes(2);
    expect(h.currency.apply).toHaveBeenCalledTimes(2);
    const first = h.currency.apply.mock.calls[0]![0] as { actionId: string; entries: unknown; burn: unknown };
    expect(first.actionId).toBe('settle:ROOM01:7');
    expect(first.entries).toEqual([
      { ownerId: 'alice', ownerType: 'user', delta: -60 },
      { ownerId: 'bot-int-1', ownerType: 'robot', delta: 30 },
      { ownerId: 'carol', ownerType: 'user', delta: 30 },
    ]);
    const second = h.currency.apply.mock.calls[1]![0] as { actionId: string; entries: unknown; burn: unknown };
    expect(second.actionId).toBe('settle:ROOM01:7:r2');
    // 重算：P=25、g=floor(30×25/60)=12，余数 1 给座位小者 ⇒ 13/12；residue 0
    expect(second.entries).toEqual([
      { ownerId: 'alice', ownerType: 'user', delta: -25 },
      { ownerId: 'bot-int-1', ownerType: 'robot', delta: 13 },
      { ownerId: 'carol', ownerType: 'user', delta: 12 },
    ]);
    expect(first.burn).toEqual({ residue: 0, rake: 0 }); // 第一轮 alice 付满 60 ⇒ 无销毁
    expect(second.burn).toEqual({ residue: 0, rake: 0 }); // 零头分给赢家 ⇒ 无销毁
    await expect(resultCount('r2')).resolves.toBe(r2Before + 1);
    // 两轮 residue 均 0 ⇒ 指标不变
    await expect(metricValue(currencySettleResidueTotal)).resolves.toBe(residueBefore);
    expect(h.broadcasts[0]!.balances).toEqual([
      { seat: 0, balance: 0 },
      { seat: 1, balance: 1013 },
      { seat: 2, balance: 1012 },
    ]);
  });

  it('r2 仍 14001 ⇒ 入 outbox（round=2、actionId 带 `:r2`，不再是原载荷）', async () => {
    const h = makeHarness();
    h.currency.get.mockResolvedValue(balancesFor({ alice: 100 }));
    h.currency.apply.mockRejectedValue(
      new CurrencyServiceError(ErrCode.E_INSUFFICIENT_FUNDS, 'insufficient'),
    );
    const r2Before = await resultCount('r2');

    await h.svc.settle(validInput());

    expect(h.currency.apply).toHaveBeenCalledTimes(2); // 首发 + r2，各一次（14001 不属重发类）
    await expect(resultCount('r2')).resolves.toBe(r2Before + 1);
    const outbox = await h.redis.hgetall('settle:outbox');
    const entry = JSON.parse(outbox['ROOM01:7']!) as { actionId: string; round: number };
    expect(entry.actionId).toBe('settle:ROOM01:7:r2');
    expect(entry.round).toBe(2);
  });
});

describe('10001 / 14002 ⇒ 终态：不重试、不入 outbox、dropped + ERROR', () => {
  it('10001：apply 恰 1 次；无 outbox；无收尾；dropped +1', async () => {
    const records = installSink();
    const h = makeHarness();
    h.currency.get.mockResolvedValue(balancesFor());
    h.currency.apply.mockRejectedValue(new CurrencyServiceError(ErrCode.BAD_PARAM, 'type gate'));
    const droppedBefore = await resultCount('dropped');

    await h.svc.settle(validInput());

    expect(h.currency.apply).toHaveBeenCalledTimes(1); // 确定性回滚 ⇒ 同参重发无益
    await expect(h.redis.hgetall('settle:outbox')).resolves.toEqual({});
    await expect(resultCount('dropped')).resolves.toBe(droppedBefore + 1);
    expect(h.record.moneyDelta).not.toHaveBeenCalled();
    const line = records.find((r) => r.msg.includes('10001'));
    expect(line?.level).toBe('error');
  });

  it('14002：同上；ERROR 明示 money_delta 留 NULL 与 currency_flows 核对', async () => {
    const records = installSink();
    const h = makeHarness();
    h.currency.get.mockResolvedValue(balancesFor());
    h.currency.apply.mockRejectedValue(new CurrencyServiceError(ErrCode.E_ACTION_CONFLICT, 'conflict'));

    await h.svc.settle(validInput());

    expect(h.currency.apply).toHaveBeenCalledTimes(1);
    await expect(h.redis.hgetall('settle:outbox')).resolves.toEqual({});
    expect(h.record.moneyDelta).not.toHaveBeenCalled();
    const line = records.find((r) => r.msg.includes('14002'));
    expect(line?.level).toBe('error');
    expect(line!.msg).toContain('currency_flows');
  });
});

describe('读边（currency.get）失败：同阶梯重发；最终失败 ⇒ dropped 且不调 apply', () => {
  it('10007 恒失败 ⇒ get 恰 3 次、apply 0 次、dropped +1、无广播', async () => {
    const h = makeHarness();
    h.currency.get.mockRejectedValue(
      new CurrencyServiceError(ErrCode.UPSTREAM_UNAVAILABLE, 'read down'),
    );
    const droppedBefore = await resultCount('dropped');

    await settleWithTimers(h);

    expect(h.currency.get).toHaveBeenCalledTimes(3);
    expect(h.currency.apply).not.toHaveBeenCalled();
    await expect(resultCount('dropped')).resolves.toBe(droppedBefore + 1);
    expect(h.broadcasts).toEqual([]);
  });

  it('一次 10007 后成功 ⇒ 照常结算（读边重发的判别力 —— 实现决策①）', async () => {
    const h = makeHarness();
    h.currency.get
      .mockRejectedValueOnce(new CurrencyServiceError(ErrCode.UPSTREAM_UNAVAILABLE, 'blip'))
      .mockResolvedValueOnce(balancesFor());
    h.currency.apply.mockImplementation(async (req: { actionId: string; entries: typeof ENTRY }) =>
      applyOk(req.actionId, req.entries, { alice: 1030, 'bot-int-1': 985, carol: 985 }),
    );

    await settleWithTimers(h);

    expect(h.currency.get).toHaveBeenCalledTimes(2);
    expect(h.currency.apply).toHaveBeenCalledTimes(1);
  });
});

describe('全零局（三态之二）：不调 apply，仍走「广播(get 值) + moneyDelta(全 0)」，机器人钩子整体跳过', () => {
  it('余额全 0 ⇒ entries 空；广播=get 值；deltas 含 0；hook 不调', async () => {
    const h = makeHarness();
    h.currency.get.mockResolvedValue(balancesFor({}, 0));
    const okBefore = await resultCount('ok');

    await h.svc.settle(validInput());

    expect(h.currency.apply).not.toHaveBeenCalled();
    await expect(resultCount('ok')).resolves.toBe(okBefore + 1);
    expect(h.broadcasts[0]!.balances).toEqual([
      { seat: 0, balance: 0 },
      { seat: 1, balance: 0 },
      { seat: 2, balance: 0 },
    ]);
    expect(h.record.moneyDelta).toHaveBeenCalledWith({
      roomCode: 'ROOM01',
      gameVersion: 7,
      deltas: [
        { seat: 0, delta: 0 },
        { seat: 1, delta: 0 },
        { seat: 2, delta: 0 },
      ],
    });
    expect(h.robotHook.afterSettle).not.toHaveBeenCalled();
  });

  it('零 delta 座无 balanceAfter ⇒ 机器人钩子跳过该座（广播仍用结算前读数兜底）', async () => {
    const h = makeHarness();
    // 机器人座余额 0 ⇒ 应付 15 被截到 0 ⇒ 无 entry ⇒ 钩子没有它的输入
    h.currency.get.mockResolvedValue(balancesFor({ 'bot-int-1': 0 }));
    h.currency.apply.mockImplementation(async (req: { actionId: string; entries: typeof ENTRY }) =>
      applyOk(req.actionId, req.entries, { alice: 1015, carol: 985 }),
    );

    await h.svc.settle(validInput());

    expect(h.robotHook.afterSettle).not.toHaveBeenCalled();
    expect(h.broadcasts[0]!.balances).toEqual([
      { seat: 0, balance: 1015 },
      { seat: 1, balance: 0 }, // 零 delta 座：结算前读数（= 结算时刻值）
      { seat: 2, balance: 985 },
    ]);
  });
});

/* ─────────────────────── 血流 T19（spec §4.6 / D12 / H-4）───────────────────────
 * 机器人水位的变体真源：麻将 = `result.variant ?? room.variant ?? 'xzdd'`（双源以
 * 结算结果为准，与记录链 §4.7 同口径）；非麻将恒 undefined（ddz/pdk 形状零变化）。
 * 变体随 outbox 条目走 —— sweeper 晚到重放没有房间可读。
 */

const MJ_OWNERS = ['alice', 'bot-int-1', 'carol', 'dave'] as const;

const mjRoom = (over: Partial<Room> = {}): Room => ({
  code: 'ROOM01',
  mode: 'gold',
  gameType: 'mahjong',
  variant: 'xlch',
  baseScore: 1,
  maxPlayers: 4,
  status: 'playing',
  createdAt: 0,
  timeoutAt: 0,
  players: [
    { seat: 0, userId: 'alice', isRobot: false },
    { seat: 1, userId: 'p_bot0001', isRobot: true },
    { seat: 2, userId: 'carol', isRobot: false },
    { seat: 3, userId: 'dave', isRobot: false },
  ],
  ...over,
});

/** 最小合法麻将结算：座位 1（机器人）转 2 分给座位 0（零和，事件账与服务座位齐）。 */
const mjResult = (over: Partial<MahjongSettlementResult> = {}): MahjongSettlementResult => ({
  roomCode: 'ROOM01',
  gameType: 'mahjong',
  playerCount: 4,
  baseScore: 1,
  variant: 'xlch',
  winnerSeats: [0],
  scoreChanges: [
    { seat: 0, delta: 2 },
    { seat: 1, delta: -2 },
    { seat: 2, delta: 0 },
    { seat: 3, delta: 0 },
  ],
  fanDetails: [],
  events: [
    { kind: 'transfer', seq: 1, ref: 1, fromSeat: 1, toSeat: 0, amount: 2, reason: 'gangShoot' },
  ],
  burn: [],
  rakeTotal: 0,
  chajiao: [],
  liuju: false,
  huazhuSeats: [],
  endReason: 'threeWinners',
  writtenOff: [],
  ...over,
});

const mjBalances = () => ({
  balances: MJ_OWNERS.map((ownerId) => ({ ownerId, balance: 1000, exists: true })),
});

const mjInput = (result: MahjongSettlementResult = mjResult(), room = mjRoom()) => ({
  roomCode: 'ROOM01',
  version: 7,
  result,
  room,
  botBySeat: new Map([[1, 'bot-int-1']]),
});

const applyMahjongOk =
  () =>
  async (req: { actionId: string; entries: Array<{ ownerId: string; delta: number }> }) =>
    applyOk(req.actionId, req.entries, {
      alice: 1002,
      'bot-int-1': 998,
      carol: 1000,
      dave: 1000,
    });

describe('血流 T19：结算链的 variant 透传（机器人水位按变体倍率）', () => {
  it('xlch 麻将房：afterSettle 收到 (机器人座余额, "mahjong", "xlch")', async () => {
    const h = makeHarness();
    h.currency.get.mockResolvedValue(mjBalances());
    h.currency.apply.mockImplementation(applyMahjongOk());

    await h.svc.settle(mjInput());

    expect(h.robotHook.afterSettle).toHaveBeenCalledTimes(1);
    expect(h.robotHook.afterSettle).toHaveBeenCalledWith(
      [{ botId: 'bot-int-1', balanceAfter: 998 }],
      'mahjong',
      'xlch',
      4,
      1,
    );
    expect(h.currency.apply.mock.calls[0]![0]).toMatchObject({
      gameType: 'mahjong',
      gameVariant: 'xlch',
      playerCount: 4,
    });
  });

  it('result.variant 缺失 ⇒ 回落房间变体（旧结算 + xlch 房仍按 xlch）', async () => {
    const h = makeHarness();
    h.currency.get.mockResolvedValue(mjBalances());
    h.currency.apply.mockImplementation(applyMahjongOk());

    await h.svc.settle(mjInput(mjResult({ variant: undefined })));

    expect(h.robotHook.afterSettle).toHaveBeenCalledWith(
      [{ botId: 'bot-int-1', balanceAfter: 998 }],
      'mahjong',
      'xlch',
      4,
      1,
    );
  });

  it('xzdd 麻将房（结算与房间都无变体）⇒ "xzdd"（xzdd 行为零变化）', async () => {
    const h = makeHarness();
    h.currency.get.mockResolvedValue(mjBalances());
    h.currency.apply.mockImplementation(applyMahjongOk());

    await h.svc.settle(mjInput(mjResult({ variant: undefined }), mjRoom({ variant: undefined })));

    expect(h.robotHook.afterSettle).toHaveBeenCalledWith(
      [{ botId: 'bot-int-1', balanceAfter: 998 }],
      'mahjong',
      'xzdd',
      4,
      1,
    );
  });

  it('结果有 variant、房间无 variant ⇒ **result 优先**（部署错位：旧房 meta + 新结算仍按 xlch）', async () => {
    const h = makeHarness();
    h.currency.get.mockResolvedValue(mjBalances());
    h.currency.apply.mockImplementation(applyMahjongOk());

    await h.svc.settle(mjInput(mjResult({ variant: 'xlch' }), mjRoom({ variant: undefined })));

    expect(h.robotHook.afterSettle).toHaveBeenCalledWith(
      [{ botId: 'bot-int-1', balanceAfter: 998 }],
      'mahjong',
      'xlch',
      4,
      1,
    );
  });

  it('result/room 不一致 ⇒ result 胜（result xlch + room xzdd）', async () => {
    const h = makeHarness();
    h.currency.get.mockResolvedValue(mjBalances());
    h.currency.apply.mockImplementation(applyMahjongOk());

    await h.svc.settle(mjInput(mjResult({ variant: 'xlch' }), mjRoom({ variant: 'xzdd' })));

    expect(h.robotHook.afterSettle).toHaveBeenCalledWith(
      [{ botId: 'bot-int-1', balanceAfter: 998 }],
      'mahjong',
      'xlch',
      4,
      1,
    );
  });

  it('result 优先同样体现在入箱条目（result xlch + 房间无 variant ⇒ entry.variant="xlch"）', async () => {
    const h = makeHarness();
    h.currency.get.mockResolvedValue(mjBalances());
    h.currency.apply.mockRejectedValue(
      new CurrencyServiceError(ErrCode.UPSTREAM_UNAVAILABLE, 'transport down'),
    );

    await settleWithTimers(h, mjInput(mjResult({ variant: 'xlch' }), mjRoom({ variant: undefined })));

    const outbox = await h.redis.hgetall('settle:outbox');
    const entry = JSON.parse(outbox['ROOM01:7']!) as { variant?: string; baseScore?: number };
    expect(entry.variant).toBe('xlch');
    expect(entry.baseScore).toBe(1);
  });

  it('入箱条目携带 variant（sweeper 晚到重放没有房间可读 ⇒ 必须从条目取）', async () => {
    const h = makeHarness();
    h.currency.get.mockResolvedValue(mjBalances());
    h.currency.apply.mockRejectedValue(
      new CurrencyServiceError(ErrCode.UPSTREAM_UNAVAILABLE, 'transport down'),
    );

    await settleWithTimers(h, mjInput());

    const outbox = await h.redis.hgetall('settle:outbox');
    const entry = JSON.parse(outbox['ROOM01:7']!) as {
      gameType?: string;
      variant?: string;
      baseScore?: number;
    };
    expect(entry.gameType).toBe('mahjong');
    expect(entry.variant).toBe('xlch');
    expect(entry.baseScore).toBe(1);
  });
});

/* ───────────── D12b：截断明细 writtenOff 随 game.balances 实时下发 ─────────────
 * 截断只发生在 settle 的逐笔扣款里（规则分差是未截断的）；`game.balances` 是结算完成后
 * 唯一玩家可见消息 ⇒ 明细挂在它的第 5 参上。不含明细的旧形状必须**不带键**（旧客户端兼容）。
 */
const mjBalancesOf = (over: Record<string, number> = {}) => ({
  balances: MJ_OWNERS.map((ownerId) => ({
    ownerId,
    balance: over[ownerId] ?? 1000,
    exists: true,
  })),
});

describe('D12b：截断明细随 game.balances 实时下发', () => {
  it('麻将金币局余额不足 ⇒ 广播带第 5 参（座位/金额/原因精确）', async () => {
    const h = makeHarness();
    // 机器人座仅 1 分，应付转移 2 ⇒ 少付 1（不欠账）。
    h.currency.get.mockResolvedValue(mjBalancesOf({ 'bot-int-1': 1 }));
    h.currency.apply.mockImplementation(
      async (req: { actionId: string; entries: Array<{ ownerId: string; delta: number }> }) =>
        applyOk(req.actionId, req.entries, { alice: 1001, 'bot-int-1': 0 }),
    );

    await h.svc.settle(mjInput());

    expect(h.broadcasts).toEqual([
      {
        roomCode: 'ROOM01',
        version: 7,
        balances: [
          { seat: 0, balance: 1001 },
          { seat: 1, balance: 0 },
          { seat: 2, balance: 1000 },
          { seat: 3, balance: 1000 },
        ],
        gameType: 'mahjong',
        playerCount: 4,
        writtenOff: [{ seat: 1, amount: 1, reason: 'insufficientBalance' }],
      },
    ]);
  });

  it('xzdd 正常局（余额足）⇒ 广播不带 writtenOff 键（旧形状零变化）', async () => {
    const h = makeHarness();
    h.currency.get.mockResolvedValue(mjBalances());
    h.currency.apply.mockImplementation(applyMahjongOk());

    await h.svc.settle(mjInput(mjResult({ variant: undefined }), mjRoom({ variant: 'xzdd' })));

    expect(h.broadcasts).toHaveLength(1);
    expect('writtenOff' in h.broadcasts[0]!, '余额足 ⇒ 无明细，不得发空键').toBe(false);
  });

  it('全员余额 0 且有事件 ⇒ apply 零调用，但明细仍随全零收尾的 game.balances 下发', async () => {
    // 回归钉（审查 Minor）：entries 为空只是「不调 apply」，**不是**「无截断」——
    // 未来若有人把「entries 空 ⇒ 跳过明细」当优化，截断明细会在全零局静默消失。
    const h = makeHarness();
    h.currency.get.mockResolvedValue(mjBalancesOf({ alice: 0, 'bot-int-1': 0, carol: 0, dave: 0 }));

    await h.svc.settle(mjInput());

    expect(h.currency.apply, '全零局不调 apply（既有三态契约）').not.toHaveBeenCalled();
    expect(h.broadcasts).toEqual([
      {
        roomCode: 'ROOM01',
        version: 7,
        balances: [
          { seat: 0, balance: 0 },
          { seat: 1, balance: 0 },
          { seat: 2, balance: 0 },
          { seat: 3, balance: 0 },
        ],
        gameType: 'mahjong',
        playerCount: 4,
        // 转移应付 2、实际 0 ⇒ 全额截断（seat 1 = 机器人座）。
        writtenOff: [{ seat: 1, amount: 2, reason: 'insufficientBalance' }],
      },
    ]);
  });

  it('未收尾（入 outbox）⇒ 明细随条目落箱（重放时余额已不可复现）', async () => {
    const h = makeHarness();
    h.currency.get.mockResolvedValue(mjBalancesOf({ 'bot-int-1': 1 }));
    h.currency.apply.mockRejectedValue(
      new CurrencyServiceError(ErrCode.UPSTREAM_UNAVAILABLE, 'transport down'),
    );

    await settleWithTimers(h, mjInput());

    const outbox = await h.redis.hgetall('settle:outbox');
    const entry = JSON.parse(outbox['ROOM01:7']!) as {
      writtenOff?: Array<{ seat: number; amount: number; reason: string }>;
    };
    expect(entry.writtenOff).toEqual([{ seat: 1, amount: 1, reason: 'insufficientBalance' }]);
    expect(h.broadcasts).toEqual([]); // 入箱路径不收尾（无 apply 结果）
  });
});

/* ───────────── B4（麻将两变体完整平行配置）：抽水按变体 ─────────────
 * `rakePercent(gameType, variant)` —— 麻将变体经 `settleVariantOf` 归一 xzdd/xlch；
 * 两套判别值（5 / 10）从 burn.rake（= computed.rakeTotal）与赢家净额上读。
 */
const rakeTransferResult = (variant: 'xzdd' | 'xlch'): MahjongSettlementResult =>
  mjResult({
    variant,
    winnerSeats: [0],
    scoreChanges: [
      { seat: 0, delta: 100 },
      { seat: 1, delta: -100 },
      { seat: 2, delta: 0 },
      { seat: 3, delta: 0 },
    ],
    events: [
      { kind: 'transfer', seq: 1, ref: 1, fromSeat: 1, toSeat: 0, amount: 100, reason: 'gangShoot' },
    ],
  });

describe('B4：抽水按变体（rakePercent(gameType, variant)）', () => {
  const rakeByVariant = (h: SettleHarness) => {
    h.configCache.rakePercent.mockImplementation((_g?: string, v?: string) =>
      v === 'xlch' ? 10 : 5,
    );
  };

  it('xzdd ⇒ rakePercent("mahjong","xzdd")=5：burn.rake=5、赢家净额 +95', async () => {
    const h = makeHarness();
    h.currency.get.mockResolvedValue(mjBalances());
    h.currency.apply.mockImplementation(applyMahjongOk());
    rakeByVariant(h);

    await h.svc.settle(mjInput(rakeTransferResult('xzdd'), mjRoom({ variant: 'xzdd' })));

    expect(h.configCache.rakePercent).toHaveBeenCalledWith('mahjong', 'xzdd');
    const req = h.currency.apply.mock.calls[0]![0] as {
      burn: { residue: number; rake: number };
      entries: Array<{ ownerId: string; delta: number }>;
    };
    expect(req.burn).toEqual({ residue: 0, rake: 5 });
    expect(req.entries).toContainEqual({ ownerId: 'alice', ownerType: 'user', delta: 95 });
    // 零和：Σdelta + rake = 0（既有结算语义逐字保留）。
    expect(req.entries.reduce((a, e) => a + e.delta, 0) + req.burn.rake).toBe(0);
  });

  it('xlch ⇒ rakePercent("mahjong","xlch")=10：burn.rake=10、赢家净额 +90', async () => {
    const h = makeHarness();
    h.currency.get.mockResolvedValue(mjBalances());
    h.currency.apply.mockImplementation(applyMahjongOk());
    rakeByVariant(h);

    await h.svc.settle(mjInput(rakeTransferResult('xlch'), mjRoom({ variant: 'xlch' })));

    expect(h.configCache.rakePercent).toHaveBeenCalledWith('mahjong', 'xlch');
    const req = h.currency.apply.mock.calls[0]![0] as {
      burn: { residue: number; rake: number };
      entries: Array<{ ownerId: string; delta: number }>;
    };
    expect(req.burn).toEqual({ residue: 0, rake: 10 });
    expect(req.entries).toContainEqual({ ownerId: 'alice', ownerType: 'user', delta: 90 });
    expect(req.entries.reduce((a, e) => a + e.delta, 0) + req.burn.rake).toBe(0);
  });

  it('旧结算/旧房缺 variant ⇒ 归一 xzdd（读 xzdd 抽水，行为同 T19 的归一规则）', async () => {
    const h = makeHarness();
    h.currency.get.mockResolvedValue(mjBalances());
    h.currency.apply.mockImplementation(applyMahjongOk());
    rakeByVariant(h);

    await h.svc.settle(
      mjInput(
        { ...rakeTransferResult('xzdd'), variant: undefined },
        mjRoom({ variant: undefined }),
      ),
    );

    expect(h.configCache.rakePercent).toHaveBeenCalledWith('mahjong', 'xzdd');
    const req = h.currency.apply.mock.calls[0]![0] as { burn: { rake: number } };
    expect(req.burn.rake).toBe(5);
  });
});
