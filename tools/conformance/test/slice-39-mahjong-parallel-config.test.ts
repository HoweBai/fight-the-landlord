import { describe, expect, it } from 'vitest';
import type { MahjongScoreEvent } from '@fight-the-landlord/protocol';
import {
  expectedDownConfigValues,
  expectedRakeTotal,
  expectedUpConfigValues,
  expectedWalletDeltaBySeat,
  halfVariantViolations,
  huEventViolations,
  VARIANT_WIRE_KEYS,
  type MigrationOldInput,
} from '../src/slices/slice-39-mahjong-parallel-config';

/**
 * slice-39 的纯函数单测（不连真栈；真栈由 slice-39 本片覆盖）。
 *
 * 覆盖三块「期望值模型」——它们与真栈断言是**同一份**实现（不是测试里另抄一份）：
 *  1. 迁移 up/down 的逐值映射（真栈夹具的期望就以它为准）；
 *  2. 抽水/钱包零和推导（rake-per-seat 模型）；
 *  3. 胡事件的番/倍率/付款额规则链（两变体判别基线的正确性）。
 */

const OLD: MigrationOldInput = {
  freeRoomEnabled: true,
  goldRoomEnabled: false,
  friendRoomEnabled: true,
  freeBotFillEnabled: false,
  goldBotFillEnabled: true,
  entryMultiplier: 25,
  rakePercent: 7,
  sbrGoldEnabled: true,
  rules: { preset: 'sbr', rulesVersion: 2 },
  levels: [{ name: '迁移场', baseScore: 95, entryFeePercent: 5 }],
  xlchEnabled: true,
  xlchEntryMultiplier: 40,
};

describe('slice-39 迁移夹具期望：up 映射（22 新键）', () => {
  const up = expectedUpConfigValues(OLD);

  it('恰 22 个新键（两变体各 11）', () => {
    expect(Object.keys(up)).toHaveLength(22);
  });

  it('xzdd.enabled=true / xlch.enabled=false（强制暗上线，不继承旧 xlchEnabled=true）', () => {
    expect(up['game.mahjong.xzdd.enabled']).toBe(true);
    expect(up['game.mahjong.xlch.enabled']).toBe(false);
  });

  it('两变体复制旧共用 9 字段 + 档位；xlch 倍率取旧 xlchEntryMultiplier=40', () => {
    for (const variant of ['xzdd', 'xlch'] as const) {
      expect(up[`game.mahjong.${variant}.freeRoomEnabled`]).toBe(true);
      expect(up[`game.mahjong.${variant}.goldRoomEnabled`]).toBe(false);
      expect(up[`game.mahjong.${variant}.friendRoomEnabled`]).toBe(true);
      expect(up[`game.mahjong.${variant}.freeBotFillEnabled`]).toBe(false);
      expect(up[`game.mahjong.${variant}.goldBotFillEnabled`]).toBe(true);
      expect(up[`game.mahjong.${variant}.rakePercent`]).toBe(7);
      expect(up[`game.mahjong.${variant}.sbrGoldEnabled`]).toBe(true);
      expect(up[`game.mahjong.${variant}.rules`]).toBe(OLD.rules);
      expect(up[`game.levels.mahjong.${variant}`]).toBe(OLD.levels);
    }
    expect(up['game.mahjong.xzdd.entryMultiplier']).toBe(25);
    expect(up['game.mahjong.xlch.entryMultiplier']).toBe(40);
  });
});

describe('slice-39 迁移夹具期望：down 映射（12 旧键）', () => {
  const up = expectedUpConfigValues(OLD);
  const down = expectedDownConfigValues(up);

  it('恰 12 个旧键且逐值来自 xzdd.* / xlch 两键', () => {
    expect(Object.keys(down)).toHaveLength(12);
    expect(down['game.mahjong.freeRoomEnabled']).toBe(true);
    expect(down['game.mahjong.goldRoomEnabled']).toBe(false);
    expect(down['game.mahjong.entryMultiplier']).toBe(25);
    expect(down['game.mahjong.rakePercent']).toBe(7);
    expect(down['game.mahjong.rules']).toBe(OLD.rules);
    expect(down['game.levels.mahjong']).toBe(OLD.levels);
    expect(down['game.mahjong.xlchEnabled']).toBe(false); // 来自 xlch.enabled
    expect(down['game.mahjong.xlchEntryMultiplier']).toBe(40); // 来自 xlch.entryMultiplier
  });
});

describe('slice-39 抽水/钱包零和推导', () => {
  const scoreChanges = [
    { seat: 0, delta: 30 },
    { seat: 1, delta: -10 },
    { seat: 2, delta: -20 },
    { seat: 3, delta: 0 },
  ];

  it('抽水只对正收益计，逐座 floor(delta×pct/100)', () => {
    expect(expectedRakeTotal(scoreChanges, 10)).toBe(3);
    expect(expectedRakeTotal(scoreChanges, 30)).toBe(9);
    expect(expectedRakeTotal(scoreChanges, 0)).toBe(0);
  });

  it('负收益/零收益不计抽水（任何 pct）', () => {
    expect(expectedRakeTotal([{ seat: 1, delta: -50 }], 50)).toBe(0);
  });

  it('floor 语义：25×10% = 2（不是四舍五入 3）', () => {
    expect(expectedRakeTotal([{ seat: 0, delta: 25 }], 10)).toBe(2);
  });

  it('逐座钱包变动 = 结算净额 − 该座抽水 − 该座 burn；Σ = −(rake+burn)', () => {
    const burn = [{ seat: 2, amount: 5 }];
    const deltas = expectedWalletDeltaBySeat(scoreChanges, 10, burn);
    expect(deltas.get(0)).toBe(30 - 3);
    expect(deltas.get(1)).toBe(-10);
    expect(deltas.get(2)).toBe(-20 - 5);
    expect(deltas.get(3)).toBe(0);
    const sum = [...deltas.values()].reduce((a, b) => a + b, 0);
    expect(sum).toBe(-(expectedRakeTotal(scoreChanges, 10) + 5));
  });
});

describe('slice-39 胡事件规则链（番/倍率/付款额）', () => {
  const hu = (over: Partial<Extract<MahjongScoreEvent, { kind: 'hu' }>>): MahjongScoreEvent => ({
    kind: 'hu',
    seq: 1,
    seat: 1,
    fromSeat: null,
    fan: 1,
    multiplier: 1,
    payers: [{ seat: 0, amount: 80 }],
    items: [],
    ...over,
  });

  it('xzdd 判别规则（fanCap=1/fanBase=1）：fan=1、multiplier=1、付款 ∈ {base, 2base}', () => {
    expect(
      huEventViolations([hu({ payers: [{ seat: 0, amount: 80 }, { seat: 2, amount: 160 }] })], {
        fanCap: 1,
        fanBase: 1,
        baseScore: 80,
      }),
    ).toEqual([]);
  });

  it('xlch 判别规则（fanCap=6/fanBase=0）：multiplier=2^fan、付款 ∈ {mult×base, mult×base+base}', () => {
    expect(
      huEventViolations(
        [
          hu({ fan: 3, multiplier: 8, payers: [{ seat: 0, amount: 120 }, { seat: 2, amount: 135 }] }),
          hu({ fan: 1, multiplier: 2, payers: [{ seat: 3, amount: 30 }] }),
        ],
        { fanCap: 6, fanBase: 0, baseScore: 15 },
      ),
    ).toEqual([]);
  });

  it('负例：番超封顶 / 倍率不符 / 付款额不在两档 ⇒ 逐条违例', () => {
    const violations = huEventViolations(
      [
        hu({ fan: 2, multiplier: 2, payers: [{ seat: 0, amount: 160 }] }), // fan 超 cap=1（倍率/付款自身自洽）
        hu({ fan: 1, multiplier: 4, payers: [{ seat: 0, amount: 80 }] }), // 倍率应为 1
        hu({ fan: 1, multiplier: 1, payers: [{ seat: 0, amount: 81 }] }), // 付款额不合法
      ],
      { fanCap: 1, fanBase: 1, baseScore: 80 },
    );
    expect(violations).toHaveLength(3);
    expect(violations[0]).toContain('fan 2 > cap 1');
    expect(violations[1]).toContain('multiplier 4 != 1');
    expect(violations[2]).toContain('amount 81');
  });

  it('非 hu 事件不参与判定', () => {
    const events: MahjongScoreEvent[] = [
      { kind: 'gang', seq: 1, seat: 0, gang: 'melded', tile: { s: 0, r: 1 }, payers: [{ seat: 1, amount: 160 }] },
      { kind: 'huazhu', seq: 2, seat: 2, amount: 3840, mode: 'burn48', payees: [] },
    ];
    expect(huEventViolations(events, { fanCap: 1, fanBase: 1, baseScore: 80 })).toEqual([]);
  });
});

describe('slice-39 半成品 variants 形状判定', () => {
  it('只含 enabled/entryMultiplier ⇒ 0 违例', () => {
    expect(
      halfVariantViolations({ enabled: true, entryMultiplier: 20 }, VARIANT_WIRE_KEYS),
    ).toEqual([]);
  });

  it('含合同外键 ⇒ 逐键报「多」', () => {
    expect(
      halfVariantViolations(
        { enabled: true, entryMultiplier: 20, enabledByMaster: true },
        VARIANT_WIRE_KEYS,
      ),
    ).toEqual(['多 enabledByMaster']);
  });

  it('合同键集恰 9 个（protocol ClientGameVariantConfig：全部可选）', () => {
    expect([...VARIANT_WIRE_KEYS]).toHaveLength(9);
    expect(VARIANT_WIRE_KEYS).toContain('baseScoreLevels');
    expect(VARIANT_WIRE_KEYS).toContain('mahjongRules');
    expect(VARIANT_WIRE_KEYS).toContain('supportedPlayerCounts');
    expect(VARIANT_WIRE_KEYS).toContain('exchangeThreeSelectable');
  });
});
