import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ERMJ_RULES_CONFIG,
  type ErmjRulesConfig,
  type MahjongScoreEvent,
} from '@fight-the-landlord/protocol';
import {
  applyErmjEvents,
  ERMJ_CONFIG_KEYS,
  ermjRulesInput,
  wallEmptyBranchViolations,
  winBranchViolations,
} from '../src/slices/slice-43-mahjong-ermj';

const tile = { s: 0 as const, r: 1 };
const gangEvent: MahjongScoreEvent = {
  kind: 'gang',
  seq: 1,
  seat: 0,
  gang: 'melded',
  tile,
  payers: [{ seat: 1, amount: 15 }],
};
const refundEvent: MahjongScoreEvent = {
  kind: 'refund',
  seq: 2,
  ref: 1,
  fromSeat: 0,
  toSeats: [{ seat: 1, amount: 15 }],
  reason: 'drawRefund',
};

function rulesWith(over: Partial<ErmjRulesConfig>): ErmjRulesConfig {
  return { ...DEFAULT_ERMJ_RULES_CONFIG, gangScores: { ...DEFAULT_ERMJ_RULES_CONFIG.gangScores }, ...over };
}

function wallEmptySettlement(events: MahjongScoreEvent[], scoreChanges: Array<{ seat: number; delta: number }>) {
  return {
    gameType: 'mahjong',
    playerCount: 2,
    variant: 'ermj',
    rulesPreset: 'ermj',
    endReason: 'wallEmpty',
    liuju: true,
    winnerSeats: [],
    fanDetails: [],
    revealedHands: [],
    events,
    scoreChanges,
    baseScore: 15,
  };
}

function winSettlement(): any {
  return {
    gameType: 'mahjong',
    playerCount: 2,
    variant: 'ermj',
    rulesPreset: 'ermj',
    endReason: 'win',
    liuju: false,
    winnerSeats: [0],
    baseScore: 15,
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
    scoreChanges: [
      { seat: 0, delta: 90 },
      { seat: 1, delta: -90 },
    ],
  };
}

const winFinished = {
  gameType: 'mahjong',
  playerCount: 2,
  variant: 'ermj',
  endReason: 'win',
  winnerSeats: [0],
};

describe('slice-43 ermjRulesInput 规则夹具', () => {
  it('11 键清单与 migration 一致', () => {
    expect(ERMJ_CONFIG_KEYS).toHaveLength(11);
    expect(ERMJ_CONFIG_KEYS).toContain('game.mahjong.ermj.rules');
    expect(ERMJ_CONFIG_KEYS).toContain('game.levels.mahjong.ermj');
  });

  it('深拷贝默认 4 键快照并应用稀疏覆盖', () => {
    const plain = ermjRulesInput();
    expect(plain.preset).toBe('ermj');
    expect(plain.rulesVersion).toBe(1);
    expect(plain.claimWindowMs).toBe(5000);
    expect(plain.ermj).toEqual(DEFAULT_ERMJ_RULES_CONFIG);

    const over = ermjRulesInput({ minFanToHu: 2, gangScores: { melded: 3 } });
    expect(over.ermj.minFanToHu).toBe(2);
    expect(over.ermj.gangScores).toEqual({ melded: 3, added: 1, concealed: 2 });
    expect(over.ermj.allowChi).toBe(true);
    expect(over).not.toBe(plain);
    expect(over.ermj).not.toBe(DEFAULT_ERMJ_RULES_CONFIG);
    expect(DEFAULT_ERMJ_RULES_CONFIG.minFanToHu).toBe(0);
  });
});

describe('slice-43 结算事件推导与分支不变量', () => {
  it('applyErmjEvents：gang/hu/refund 净额', () => {
    expect(applyErmjEvents([gangEvent], 2)).toEqual([15, -15]);
    expect(applyErmjEvents([gangEvent, refundEvent], 2)).toEqual([0, 0]);
    expect(
      applyErmjEvents(
        [
          {
            kind: 'hu',
            seq: 1,
            seat: 1,
            fromSeat: 0,
            fan: 6,
            multiplier: 6,
            payers: [{ seat: 0, amount: 90 }],
            items: ['混一色×6'],
          },
        ],
        2,
      ),
    ).toEqual([-90, 90]);
  });

  it('wallEmpty 默认（gangPayEnabled=false）：events=[] 且全零通过；有事件/非零拒', () => {
    const rules = rulesWith({});
    expect(
      wallEmptyBranchViolations(
        wallEmptySettlement([], [
          { seat: 0, delta: 0 },
          { seat: 1, delta: 0 },
        ]),
        rules,
      ),
    ).toEqual([]);
    expect(wallEmptyBranchViolations(wallEmptySettlement([gangEvent], [{ seat: 0, delta: 0 }, { seat: 1, delta: 0 }]), rules).length).toBeGreaterThan(0);
    expect(
      wallEmptyBranchViolations(
        wallEmptySettlement([], [
          { seat: 0, delta: 15 },
          { seat: 1, delta: -15 },
        ]),
        rules,
      ).length,
    ).toBeGreaterThan(0);
  });

  it('wallEmpty gangPayEnabled=true, refundGangOnDraw=false：保留 gang 非零零和通过；refund/全零拒', () => {
    const rules = rulesWith({ gangPayEnabled: true, refundGangOnDraw: false });
    expect(
      wallEmptyBranchViolations(
        wallEmptySettlement([gangEvent], [
          { seat: 0, delta: 15 },
          { seat: 1, delta: -15 },
        ]),
        rules,
      ),
    ).toEqual([]);
    expect(
      wallEmptyBranchViolations(
        wallEmptySettlement([gangEvent, refundEvent], [
          { seat: 0, delta: 0 },
          { seat: 1, delta: 0 },
        ]),
        rules,
      ).length,
    ).toBeGreaterThan(0);
    expect(
      wallEmptyBranchViolations(
        wallEmptySettlement([gangEvent], [
          { seat: 0, delta: 0 },
          { seat: 1, delta: 0 },
        ]),
        rules,
      ).length,
    ).toBeGreaterThan(0);
  });

  it('wallEmpty gangPayEnabled=true, refundGangOnDraw=true：逐条 refund 且全零通过；缺 refund/非零拒', () => {
    const rules = rulesWith({ gangPayEnabled: true, refundGangOnDraw: true });
    expect(
      wallEmptyBranchViolations(
        wallEmptySettlement([gangEvent, refundEvent], [
          { seat: 0, delta: 0 },
          { seat: 1, delta: 0 },
        ]),
        rules,
      ),
    ).toEqual([]);
    // 无杠时零事件零分也合法
    expect(
      wallEmptyBranchViolations(
        wallEmptySettlement([], [
          { seat: 0, delta: 0 },
          { seat: 1, delta: 0 },
        ]),
        rules,
      ),
    ).toEqual([]);
    expect(
      wallEmptyBranchViolations(
        wallEmptySettlement([gangEvent], [
          { seat: 0, delta: 15 },
          { seat: 1, delta: -15 },
        ]),
        rules,
      ).length,
    ).toBeGreaterThan(0);
    const wrongRefund: MahjongScoreEvent = {
      ...refundEvent,
      toSeats: [{ seat: 1, amount: 10 }],
    };
    expect(
      wallEmptyBranchViolations(
        wallEmptySettlement([gangEvent, wrongRefund], [
          { seat: 0, delta: 0 },
          { seat: 1, delta: 0 },
        ]),
        rules,
      ).length,
    ).toBeGreaterThan(0);
  });

  it('win 分支：自摸 6 番通过；fan<6 / payer 少于单元 / 错额 拒', () => {
    const rules = rulesWith({});
    expect(winBranchViolations(winSettlement(), winFinished, rules)).toEqual([]);

    const lowFan = winSettlement();
    lowFan.fanDetails[0].fan = 5;
    lowFan.fanDetails[0].multiplier = 5;
    lowFan.events[0].fan = 5;
    lowFan.events[0].multiplier = 5;
    lowFan.events[0].payers[0].amount = 75;
    lowFan.scoreChanges = [
      { seat: 0, delta: 75 },
      { seat: 1, delta: -75 },
    ];
    expect(winBranchViolations(lowFan, winFinished, rules).some((x) => x.includes('fan=5'))).toBe(true);

    const wrongAmount = winSettlement();
    wrongAmount.events[0].payers[0].amount = 80;
    wrongAmount.scoreChanges = [
      { seat: 0, delta: 80 },
      { seat: 1, delta: -80 },
    ];
    expect(winBranchViolations(wrongAmount, winFinished, rules).length).toBeGreaterThan(0);

    const wrongFinished = { ...winFinished, playerCount: 4 };
    expect(winBranchViolations(winSettlement(), wrongFinished, rules).length).toBeGreaterThan(0);
  });
});
