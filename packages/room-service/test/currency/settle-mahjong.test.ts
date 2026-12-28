/**
 * 麻将资金结算（spec §4.6）：**逐事件截断**。
 *
 * 判据：每个 payer 只按**当时余额**付这一笔；付不起 ⇒ 该笔收款人少收，
 * 不把缺口摊给其他赢家；burn 只烧剩余余额；抽水只对正收益计。
 * 所有期望值手算（不重引入被测公式）。
 */
import { describe, expect, it } from 'vitest';
import type {
  MahjongScoreEvent,
  MahjongSettlementResult,
  PdkSettlementResult,
} from '@fight-the-landlord/protocol';
import { computeMahjongSettlement, computeSettlement } from '../../src/currency/settle.service';

const SEATS = [
  { seat: 0, ownerId: 'alice', ownerType: 'user' as const },
  { seat: 1, ownerId: 'bob', ownerType: 'user' as const },
  { seat: 2, ownerId: 'carol', ownerType: 'user' as const },
  { seat: 3, ownerId: 'dave', ownerType: 'user' as const },
];

function result(over: Partial<MahjongSettlementResult> = {}): MahjongSettlementResult {
  return {
    roomCode: 'MJ01',
    gameType: 'mahjong',
    playerCount: 4,
    baseScore: 1,
    winnerSeats: [2],
    scoreChanges: [
      { seat: 0, delta: 0 },
      { seat: 1, delta: -2 },
      { seat: 2, delta: 7 },
      { seat: 3, delta: -5 },
    ],
    fanDetails: [],
    events: [
      {
        kind: 'gang',
        seq: 1,
        seat: 0,
        gang: 'melded',
        tile: { s: 0, r: 1 },
        payers: [
          { seat: 1, amount: 2 },
          { seat: 3, amount: 2 },
        ],
      },
      {
        kind: 'hu',
        seq: 2,
        seat: 2,
        fromSeat: 0,
        fan: 1,
        multiplier: 1,
        payers: [{ seat: 0, amount: 4 }],
        items: ['平胡'],
      },
      { kind: 'chajiao', seq: 3, fromSeat: 3, toSeat: 2, amount: 3, fan: 1 },
    ],
    burn: [{ seat: 3, amount: 48, reason: 'flowerPig' }],
    rakeTotal: 0,
    chajiao: [{ from: 3, to: 2, amount: 3 }],
    liuju: false,
    huazhuSeats: [3],
    endReason: 'wallEmpty',
    writtenOff: [],
    ...over,
  };
}

const bal = (entries: Record<string, number>): Map<string, number> =>
  new Map(Object.entries(entries));

function run(
  over: Partial<MahjongSettlementResult> = {},
  balances: Record<string, number> = { alice: 1000, bob: 1000, carol: 1000, dave: 1000 },
  rakePercent = 0,
) {
  return computeMahjongSettlement({
    roomCode: 'MJ01',
    version: 7,
    round: 1,
    result: result(over),
    seats: SEATS,
    balances: bal(balances),
    rakePercent,
  });
}

describe('computeMahjongSettlement：逐事件截断', () => {
  it('余额充足：逐座净额与事件一致；burn 单独截断并计入 deltas', () => {
    const out = run();
    expect(out.actionId).toBe('settle:MJ01:7');
    expect(out.deltas).toEqual([
      { seat: 0, delta: 0 },
      { seat: 1, delta: -2 },
      { seat: 2, delta: 7 },
      { seat: 3, delta: -53 },
    ]);
    expect(out.burnPenalty).toBe(48);
    expect(out.rakeTotal).toBe(0);
    expect(out.residue).toBe(0);
    expect(out.entries).toEqual([
      { ownerId: 'bob', ownerType: 'user', delta: -2 },
      { ownerId: 'carol', ownerType: 'user', delta: 7 },
      { ownerId: 'dave', ownerType: 'user', delta: -53 },
    ]);
    expect(out.entries.reduce((a, e) => a + e.delta, 0) + out.rakeTotal + out.burnPenalty).toBe(0);
  });

  it('payer 余额不足：只影响这一笔的收款人（不转嫁）', () => {
    // bob 只有 1（杠应付 2）；alice 0（胡应付 4）；dave 4（杠 2 + 查叫 3 只剩 2）。
    const out = run({}, { alice: 0, bob: 1, carol: 100, dave: 4 });
    expect(out.deltas).toEqual([
      { seat: 0, delta: 0 },
      { seat: 1, delta: -1 },
      { seat: 2, delta: 5 },
      { seat: 3, delta: -4 },
    ]);
    // dave 事件后余额 0 ⇒ 48 的花猪 burn 一分也烧不到。
    expect(out.burnPenalty).toBe(0);
    expect(out.entries.reduce((a, e) => a + e.delta, 0)).toBe(0);
  });

  it('转移事件按 seq 顺序：先收到的杠分可以转给胡牌者', () => {
    const events: MahjongScoreEvent[] = [
      {
        kind: 'gang',
        seq: 1,
        seat: 0,
        gang: 'melded',
        tile: { s: 0, r: 1 },
        payers: [{ seat: 1, amount: 2 }],
      },
      { kind: 'transfer', seq: 2, ref: 1, fromSeat: 0, toSeat: 2, amount: 2, reason: 'gangShoot' },
    ];
    const out = run(
      {
        scoreChanges: [
          { seat: 0, delta: 0 },
          { seat: 1, delta: -2 },
          { seat: 2, delta: 2 },
          { seat: 3, delta: 0 },
        ],
        events,
        burn: [],
        chajiao: [],
        huazhuSeats: [],
        endReason: 'threeWinners',
      },
      { alice: 0, bob: 100, carol: 0, dave: 100 },
    );
    expect(out.deltas).toEqual([
      { seat: 0, delta: 0 },
      { seat: 1, delta: -2 },
      { seat: 2, delta: 2 },
      { seat: 3, delta: 0 },
    ]);
  });

  it('抽水只对正收益计（10%）：赢家少收，rake 进销毁桶', () => {
    const out = run({ burn: [], chajiao: [], huazhuSeats: [], endReason: 'threeWinners' }, undefined, 10);
    // 原净额：0 / -2 / +7 / -5；carol +7 ⇒ rake floor(0.7)=0（整数截断）。
    expect(out.rakeTotal).toBe(0);
    const out2 = run(
      {
        scoreChanges: [
          { seat: 0, delta: -10 },
          { seat: 1, delta: 0 },
          { seat: 2, delta: 10 },
          { seat: 3, delta: 0 },
        ],
        events: [
          {
            kind: 'hu',
            seq: 1,
            seat: 2,
            fromSeat: 0,
            fan: 1,
            multiplier: 1,
            payers: [{ seat: 0, amount: 10 }],
            items: ['平胡'],
          },
        ],
        burn: [],
        chajiao: [],
        huazhuSeats: [],
        endReason: 'threeWinners',
      },
      { alice: 100, bob: 100, carol: 0, dave: 100 },
      10,
    );
    expect(out2.deltas[2]).toEqual({ seat: 2, delta: 9 });
    expect(out2.rakeTotal).toBe(1);
    expect(out2.entries.reduce((a, e) => a + e.delta, 0) + out2.rakeTotal).toBe(0);
  });

  it('余额缺失按 0：赢家收不到钱、burn 为 0（不造负余额）', () => {
    const out = run({}, {});
    expect(out.deltas.every((d) => d.delta === 0)).toBe(true);
    expect(out.entries).toEqual([]);
    expect(out.burnPenalty).toBe(0);
  });

  it('事件账与 scoreChanges 不一致 ⇒ fail closed', () => {
    expect(() =>
      run({ scoreChanges: [{ seat: 0, delta: 999 }, { seat: 1, delta: 0 }, { seat: 2, delta: 0 }, { seat: 3, delta: 0 }] }),
    ).toThrow(/event\/score mismatch/);
  });

  it('scoreChanges 不覆盖 4 座 ⇒ fail closed（形状守卫）', () => {
    expect(() => run({ events: [], scoreChanges: [], burn: [], chajiao: [], huazhuSeats: [] })).toThrow(
      /scoreChanges length/,
    );
  });
});

/* ─────────────── D12b（血流成河）：截断明细 writtenOff ───────────────
 * 逐笔截断处累计 `{seat, amount, reason}`；同座同 reason 合并；ddz/pdk 恒空。
 * 明细**不影响**资金算法（零和断言逐字保留）。
 */
describe('computeMahjongSettlement：截断明细 writtenOff（D12b）', () => {
  it('余额充足 ⇒ 空数组（正常局无明细）', () => {
    expect(run().writtenOff).toEqual([]);
  });

  it('逐笔截断精确落到 (seat, amount, reason)：gang/hu/chajiao/burn 全覆盖', () => {
    // bob 只有 1（杠应付 2 ⇒ 少 1）；alice 0，先收杠分 3、胡应付 4 ⇒ 少 1；
    // dave 4（杠 2 + 查叫 3 只剩 2 ⇒ 少 1）；事件后余额 0 ⇒ 48 花猪 burn 全数截断。
    // 同座 dave 两种 reason ⇒ 各一条（不合并跨 reason）。
    const out = run({}, { alice: 0, bob: 1, carol: 100, dave: 4 });
    expect(out.writtenOff).toEqual([
      { seat: 0, amount: 1, reason: 'insufficientBalance' },
      { seat: 1, amount: 1, reason: 'insufficientBalance' },
      { seat: 3, amount: 1, reason: 'insufficientBalance' },
      { seat: 3, amount: 48, reason: 'flowerPigBurn' },
    ]);
    // 明细纯观测：资金结果与既有用例逐字一致（零和不被明细动摇）。
    expect(out.entries.reduce((a, e) => a + e.delta, 0) + out.rakeTotal + out.burnPenalty).toBe(0);
  });

  it('同座同 reason 跨事件合并成一条（长局不产生上百条）', () => {
    const events: MahjongScoreEvent[] = [
      { kind: 'transfer', seq: 1, ref: 1, fromSeat: 1, toSeat: 0, amount: 2, reason: 'gangShoot' },
      { kind: 'transfer', seq: 2, ref: 2, fromSeat: 1, toSeat: 0, amount: 3, reason: 'gangShoot' },
    ];
    const out = run(
      {
        winnerSeats: [0],
        scoreChanges: [
          { seat: 0, delta: 5 },
          { seat: 1, delta: -5 },
          { seat: 2, delta: 0 },
          { seat: 3, delta: 0 },
        ],
        events,
        burn: [],
        chajiao: [],
        huazhuSeats: [],
        endReason: 'threeWinners',
      },
      { alice: 100, bob: 1, carol: 100, dave: 100 },
    );
    // bob 只有 1：第一笔付 1 少 1、第二笔付 0 少 3 ⇒ 合并为一条 4。
    expect(out.writtenOff).toEqual([{ seat: 1, amount: 4, reason: 'insufficientBalance' }]);
    expect(out.deltas).toEqual([
      { seat: 0, delta: 1 },
      { seat: 1, delta: -1 },
      { seat: 2, delta: 0 },
      { seat: 3, delta: 0 },
    ]);
  });

  it('全零局（无事件/无 burn）⇒ 明细空', () => {
    const out = run({
      winnerSeats: [],
      scoreChanges: [
        { seat: 0, delta: 0 },
        { seat: 1, delta: 0 },
        { seat: 2, delta: 0 },
        { seat: 3, delta: 0 },
      ],
      events: [],
      burn: [],
      chajiao: [],
      huazhuSeats: [],
      endReason: 'wallEmpty',
    });
    expect(out.deltas.every((d) => d.delta === 0)).toBe(true);
    expect(out.writtenOff).toEqual([]);
  });

  it('ddz/pdk ⇒ writtenOff 恒空数组（明细只来自麻将逐笔截断）', () => {
    const seats = [0, 1, 2].map((seat) => ({
      seat,
      ownerId: `u${seat}`,
      ownerType: 'user' as const,
    }));
    const zeroBalances = new Map(seats.map((s) => [s.ownerId, 0]));
    const ddz = computeSettlement({
      roomCode: 'R1',
      version: 1,
      round: 1,
      gameType: 'doudizhu',
      result: {
        roomCode: 'R1',
        baseScore: 15,
        winner: 'landlord',
        landlordSeat: 0,
        farmerSeats: [1, 2],
        multiplier: 2,
        spring: 'none',
        landlordScoreChange: 30,
        farmerScoreChange: -15,
      },
      seats,
      balances: zeroBalances,
      rakePercent: 0,
    });
    expect(ddz.writtenOff).toEqual([]);
    // 截断确实发生（pool=0）但明细恒空 —— ddz 的语义是净额 pool 分摊，不是逐笔扣款。
    expect(ddz.deltas.every((d) => d.delta === 0)).toBe(true);

    const pdkResult: PdkSettlementResult = {
      roomCode: 'R1',
      gameType: 'paodekuai',
      playerCount: 3,
      baseScore: 1,
      winnerSeats: [0],
      scoreChanges: [
        { seat: 0, delta: 2 },
        { seat: 1, delta: -1 },
        { seat: 2, delta: -1 },
      ],
      remaining: [0, 2, 3],
      multiplier: 1,
      bombCount: 0,
      guan: false,
      spring: false,
      baobenSeats: [],
    };
    const pdk = computeSettlement({
      roomCode: 'R1',
      version: 1,
      round: 1,
      gameType: 'paodekuai',
      result: pdkResult,
      seats,
      balances: zeroBalances,
      rakePercent: 0,
    });
    expect(pdk.writtenOff).toEqual([]);
  });
});

describe('computeMahjongSettlement：山西麻将 sx（variant=sx）', () => {
  it('包牌 3 份 hu + 流局退杠事件：逐笔截断且零和（含抽水）', () => {
    const sxResult: MahjongSettlementResult = {
      ...result(),
      variant: 'sx',
      rulesPreset: 'shanxi',
      endReason: 'wallEmpty',
      liuju: true,
      winnerSeats: [],
      scoreChanges: [
        { seat: 0, delta: 0 },
        { seat: 1, delta: 0 },
        { seat: 2, delta: 0 },
        { seat: 3, delta: 0 },
      ],
      events: [
        {
          kind: 'gang',
          seq: 1,
          seat: 1,
          gang: 'concealed',
          tile: { s: 3, r: 1 },
          payers: [
            { seat: 0, amount: 20 },
            { seat: 2, amount: 20 },
            { seat: 3, amount: 20 },
          ],
        },
        {
          kind: 'refund',
          seq: 2,
          ref: 1,
          fromSeat: 1,
          toSeats: [
            { seat: 0, amount: 20 },
            { seat: 2, amount: 20 },
            { seat: 3, amount: 20 },
          ],
          reason: 'drawRefund',
        },
      ],
      fanDetails: [],
      burn: [],
      chajiao: [],
      huazhuSeats: [],
      writtenOff: [],
    };
    const out = computeMahjongSettlement({
      roomCode: 'SX01',
      version: 3,
      round: 1,
      result: sxResult,
      seats: SEATS,
      balances: bal({ alice: 100, bob: 100, carol: 100, dave: 30 }),
      rakePercent: 0,
    });
    // 流局退杠后全员净额 0；dave 余额不足只影响中间步骤，最终通过 refund 归还
    expect(out.deltas.every((d) => d.delta === 0)).toBe(true);
    expect(out.entries).toEqual([]);
    expect(out.residue).toBe(0);
  });

  it('sx 包三家 hu 事件：payer 一人付三份，余额不足按逐笔截断', () => {
    const sxResult: MahjongSettlementResult = {
      ...result(),
      variant: 'sx',
      rulesPreset: 'shanxi',
      endReason: 'win',
      liuju: false,
      winnerSeats: [1],
      scoreChanges: [
        { seat: 0, delta: -60 },
        { seat: 1, delta: 60 },
        { seat: 2, delta: 0 },
        { seat: 3, delta: 0 },
      ],
      events: [
        {
          kind: 'hu',
          seq: 1,
          seat: 1,
          fromSeat: 0,
          fan: 1,
          multiplier: 2,
          payers: [{ seat: 0, amount: 60 }],
          items: ['平胡×1', '自摸×2'],
        },
      ],
      burn: [],
      chajiao: [],
      huazhuSeats: [],
      writtenOff: [],
      fanDetails: [{ seat: 1, fan: 1, multiplier: 2, items: ['平胡×1', '自摸×2'] }],
    };
    const out = computeMahjongSettlement({
      roomCode: 'SX02',
      version: 4,
      round: 1,
      result: sxResult,
      seats: SEATS,
      balances: bal({ alice: 40, bob: 100, carol: 100, dave: 100 }),
      rakePercent: 0,
    });
    expect(out.deltas).toEqual([
      { seat: 0, delta: -40 },
      { seat: 1, delta: 40 },
      { seat: 2, delta: 0 },
      { seat: 3, delta: 0 },
    ]);
    expect(out.writtenOff).toEqual([{ seat: 0, amount: 20, reason: 'insufficientBalance' }]);
  });
});
