import { describe, expect, it } from 'vitest';
import {
  ProtocolError,
  type MahjongRulesConfig,
  type Tile,
} from '@fight-the-landlord/protocol';
import { createMahjongDeck } from './deck';
import {
  DEFAULT_CHENGDU_HZ_RULES,
  DEFAULT_CHENGDU_RULES,
  DEFAULT_SHANXI_RULES,
  DEFAULT_TUIDAOHU_RULES,
} from './rules';
import { createMahjongSession } from './session';
import { autoExchangePick, exchangeHands, validateExchangePick } from './exchange';
import { applyMahjongAction, autoAction, timeoutMahjong } from './actions';

const RED: Tile = { s: 4, r: 1 };
const FA = { s: 4, r: 2 } as Tile;
const WHITE = { s: 4, r: 3 } as Tile;
const WIND = { s: 3, r: 1 } as Tile;
const t = (s: 0 | 1 | 2, r: number): Tile => ({ s, r });

function hzRules(exchangeable: boolean): MahjongRulesConfig {
  const base = DEFAULT_CHENGDU_HZ_RULES;
  const hz = base.hz!;
  return {
    ...base,
    hz: {
      ...hz,
      hongzhong: { ...hz.hongzhong, exchangeable },
    },
  };
}

function isRed(tile: Tile): boolean {
  return tile.s === 4 && tile.r === 1;
}

function redCount(tiles: readonly Tile[]): number {
  return tiles.filter(isRed).length;
}

/**
 * 112 张确定性牌墙：前 4×13 为含 4 红中手牌（seat0=3红+10数、seat1=13数、
 * seat2=13数、seat3=1红+12数），余 60 张数牌入墙。
 */
function hzTestWall(): Tile[] {
  const pool = createMahjongDeck(); // 108 数牌
  const take = (s: 0 | 1 | 2, r: number): Tile => {
    const idx = pool.findIndex((x) => x.s === s && x.r === r);
    if (idx < 0) throw new Error(`test pool exhausted: ${s}-${r}`);
    return pool.splice(idx, 1)[0]!;
  };
  const hand = (reds: number, nums: Array<[0 | 1 | 2, number]>): Tile[] => {
    const out: Tile[] = [];
    for (let i = 0; i < reds; i += 1) out.push({ ...RED });
    for (const [s, r] of nums) out.push(take(s, r));
    return out;
  };
  const h0 = hand(3, [
    [0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [0, 6], [0, 7], [0, 8], [0, 9], [1, 1],
  ]);
  const h1 = hand(0, [
    [1, 1], [1, 2], [1, 3], [1, 1], [1, 2], [1, 3], [1, 4], [1, 5], [1, 6], [1, 7], [1, 8], [1, 9], [2, 1],
  ]);
  const h2 = hand(0, [
    [2, 1], [2, 2], [2, 3], [2, 2], [2, 3], [2, 4], [2, 5], [2, 6], [2, 7], [2, 8], [2, 9], [0, 1], [0, 2],
  ]);
  const h3 = hand(1, [
    [0, 8], [0, 9], [0, 7], [0, 6], [0, 5], [0, 4], [0, 3], [0, 2], [0, 1], [1, 4], [1, 5], [1, 6],
  ]);
  const wall = [...h0, ...h1, ...h2, ...h3, ...pool];
  expect(wall).toHaveLength(112);
  expect(redCount(wall)).toBe(4);
  return wall;
}

function makeExchangeSession(rules: MahjongRulesConfig, wall = hzTestWall()) {
  return createMahjongSession({
    roomCode: 'S6',
    baseScore: 10,
    players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isBot: false })),
    rules,
    variant: 'xzdd_hz',
    random: () => 0,
    testWall: wall,
  });
}

describe('validateExchangePick(hand, tiles, rules) 矩阵', () => {
  const hzHand = [RED, RED, RED, t(0, 1), t(0, 2), t(0, 3), t(1, 1), t(1, 2), t(1, 3)];
  const numericHand = [t(0, 1), t(0, 2), t(0, 3), t(1, 1), t(1, 2), t(1, 3), t(2, 1), t(2, 2), t(2, 3)];

  it('普通/tdh/sx 规则：同花数牌通过；混合/红中/非法牌拒绝', () => {
    expect(() => validateExchangePick(numericHand, [t(0, 1), t(0, 2), t(0, 3)], DEFAULT_CHENGDU_RULES)).not.toThrow();
    expect(() =>
      validateExchangePick(numericHand, [t(0, 1), t(1, 1), t(0, 2)], DEFAULT_CHENGDU_RULES),
    ).toThrow(/同花色/);
    expect(() => validateExchangePick(hzHand, [RED, RED, RED], DEFAULT_CHENGDU_RULES)).toThrow(/同花色/);
    expect(() =>
      validateExchangePick(hzHand, [RED, t(0, 1), t(0, 2)], DEFAULT_CHENGDU_RULES),
    ).toThrow(/同花色/);
    expect(() =>
      validateExchangePick(numericHand, [t(0, 9), t(0, 9), t(0, 9)], DEFAULT_CHENGDU_RULES),
    ).toThrow(/不在手牌/);
    expect(() => validateExchangePick(numericHand, [t(0, 1), t(0, 2)], DEFAULT_CHENGDU_RULES)).toThrow(/3 张/);
    expect(() =>
      validateExchangePick([...numericHand, WIND], [WIND, WIND, WIND], DEFAULT_CHENGDU_RULES),
    ).toThrow(ProtocolError);
    for (const rules of [DEFAULT_TUIDAOHU_RULES, DEFAULT_SHANXI_RULES]) {
      expect(() => validateExchangePick(hzHand, [RED, RED, RED], rules)).toThrow(ProtocolError);
    }
  });

  it('hz exchangeable=true：同花/混红/3红允许；混花/非法牌/不在手牌拒绝', () => {
    const rules = hzRules(true);
    expect(() => validateExchangePick(hzHand, [t(0, 1), t(0, 2), t(0, 3)], rules)).not.toThrow();
    expect(() => validateExchangePick(hzHand, [RED, t(0, 1), t(0, 2)], rules)).not.toThrow();
    expect(() => validateExchangePick(hzHand, [RED, RED, t(0, 1)], rules)).not.toThrow();
    expect(() => validateExchangePick(hzHand, [RED, RED, RED], rules)).not.toThrow();
    expect(() =>
      validateExchangePick(numericHand, [t(0, 1), t(1, 1), t(0, 2)], rules),
    ).toThrow(/同花色/);
    expect(() =>
      validateExchangePick(hzHand, [RED, t(0, 1), t(1, 1)], rules),
    ).toThrow(/同花色/);
    expect(() =>
      validateExchangePick(hzHand, [RED, RED, { s: 4, r: 9 }], rules),
    ).toThrow(ProtocolError);
    for (const bad of [WIND, FA, WHITE]) {
      expect(() =>
        validateExchangePick([...hzHand, bad], [bad, t(0, 1), t(0, 2)], rules),
      ).toThrow(ProtocolError);
    }
    // 红中不在手牌 / 张数不足
    expect(() =>
      validateExchangePick([t(0, 1), t(0, 2), t(0, 3)], [RED, t(0, 1), t(0, 2)], rules),
    ).toThrow(/不在手牌/);
    expect(() =>
      validateExchangePick([RED, t(0, 1), t(0, 2), t(0, 3)], [RED, RED, t(0, 1)], rules),
    ).toThrow(/不在手牌/);
  });

  it('hz exchangeable=false/默认：红中拒绝、同花数牌通过；伪造 hz 不生效', () => {
    for (const rules of [DEFAULT_CHENGDU_HZ_RULES, hzRules(false)]) {
      expect(() => validateExchangePick(hzHand, [t(0, 1), t(0, 2), t(0, 3)], rules)).not.toThrow();
      expect(() => validateExchangePick(hzHand, [RED, t(0, 1), t(0, 2)], rules)).toThrow(/同花色/);
      expect(() => validateExchangePick(hzHand, [RED, RED, RED], rules)).toThrow(/同花色/);
    }
    // 坏 hz 规则（缺 hongzhong）容错按 false，不抛 TypeError
    const missingHongzhong = {
      ...DEFAULT_CHENGDU_HZ_RULES,
      hz: {} as unknown as NonNullable<MahjongRulesConfig['hz']>,
    } as MahjongRulesConfig;
    expect(() =>
      validateExchangePick(hzHand, [t(0, 1), t(0, 2), t(0, 3)], missingHongzhong),
    ).not.toThrow();
    expect(() =>
      validateExchangePick(hzHand, [RED, RED, RED], missingHongzhong),
    ).toThrow(/同花色/);
    const forged = {
      ...DEFAULT_CHENGDU_RULES,
      hz: hzRules(true).hz,
    } as unknown as MahjongRulesConfig;
    expect(() => validateExchangePick(hzHand, [RED, RED, RED], forged)).toThrow(/同花色/);
  });

  it('variant↔rules 错配不可建局（普通 variant 不接受 hz 规则）', () => {
    expect(() =>
      createMahjongSession({
        roomCode: 'S6M',
        baseScore: 10,
        players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isBot: false })),
        rules: hzRules(true),
        variant: 'xzdd',
        random: () => 0,
        testWall: hzTestWall(),
      }),
    ).toThrow(ProtocolError);
  });
});

describe('exchangeHands 传递 rules 与实体转移', () => {
  const wall = hzTestWall();
  const hands = [0, 1, 2, 3].map((seat) => wall.slice(seat * 13, seat * 13 + 13));
  const picks: Tile[][] = [
    [RED, RED, RED],
    [t(1, 1), t(1, 2), t(1, 3)],
    [t(2, 1), t(2, 2), t(2, 3)],
    [RED, t(0, 8), t(0, 9)],
  ];

  it('普通规则既有行为（entities transfer）不回归', () => {
    const numericHands = [
      [t(0, 1), t(0, 2), t(0, 3), ...Array.from({ length: 10 }, (_, i) => t(1, (i % 9) + 1))],
      [t(1, 4), t(1, 5), t(1, 6), ...Array.from({ length: 10 }, (_, i) => t(2, (i % 9) + 1))],
      [t(2, 7), t(2, 8), t(2, 9), ...Array.from({ length: 10 }, (_, i) => t(0, (i % 9) + 1))],
      [t(0, 7), t(0, 8), t(0, 9), ...Array.from({ length: 10 }, (_, i) => t(1, (i % 9) + 1))],
    ];
    const numericPicks = numericHands.map((h) => h.slice(0, 3));
    const out = exchangeHands(numericHands, numericPicks, 'clockwise', DEFAULT_CHENGDU_RULES);
    expect(out.map((h) => h.length)).toEqual([13, 13, 13, 13]);
    expect(out[0]!.some((x) => x.s === 0 && x.r <= 3)).toBe(false);
  });

  it('hz exchangeable=true：红中/3红参与交换、红中守恒、入参不变', () => {
    const snapHands = hands.map((h) => h.map((x) => ({ ...x })));
    const snapPicks = picks.map((p) => p.map((x) => ({ ...x })));
    const out = exchangeHands(hands, picks, 'clockwise', hzRules(true));
    expect(out).toHaveLength(4);
    expect(out.every((h) => h.length === 13)).toBe(true);
    expect(redCount(out.flat())).toBe(4);
    expect(redCount(out[0]!)).toBe(1); // 收到 seat3 的 1 红 + 2 数牌
    expect(redCount(out[1]!)).toBe(3); // 收到 seat0 的 3 红
    expect(redCount(out[2]!)).toBe(0);
    expect(redCount(out[3]!)).toBe(0);
    expect(hands).toEqual(snapHands);
    expect(picks).toEqual(snapPicks);
  });

  it('非法 picks（混花/红中不允许）按 rules 抛 ProtocolError', () => {
    expect(() =>
      exchangeHands(hands, [[t(0, 1), t(1, 1), t(0, 2)], picks[1]!, picks[2]!, picks[3]!], 'clockwise', hzRules(true)),
    ).toThrow(/同花色/);
    expect(() => exchangeHands(hands, picks, 'clockwise', hzRules(false))).toThrow(/同花色/);
    expect(() => exchangeHands(hands, picks, 'clockwise', DEFAULT_CHENGDU_RULES)).toThrow(ProtocolError);
  });
});

describe('动作流 exchange（hz exchangeable）', () => {
  it('3 红 + 混合红 → lack，快照含红中、实体转移、红中守恒、流程继续', () => {
    const rules = hzRules(true);
    const s0 = makeExchangeSession(rules);
    expect(s0.state).toBe('exchange');
    expect(s0.wall).toHaveLength(60);
    expect(redCount(s0.players.map((p) => p.hand).flat())).toBe(4);
    expect(s0.initialHands!.map((h) => redCount(h))).toEqual([3, 0, 0, 1]);

    let s = applyMahjongAction(s0, 0, { type: 'exchange', tiles: [RED, RED, RED] }, () => 0);
    expect(s.state).toBe('exchange');
    expect(s.exchangeResult).toBeUndefined();
    s = applyMahjongAction(s, 1, { type: 'exchange', tiles: [t(1, 1), t(1, 2), t(1, 3)] }, () => 0);
    s = applyMahjongAction(s, 2, { type: 'exchange', tiles: [t(2, 1), t(2, 2), t(2, 3)] }, () => 0);
    expect(s.state).toBe('exchange');
    s = applyMahjongAction(s, 3, { type: 'exchange', tiles: [{ ...RED }, t(0, 8), t(0, 9)] }, () => 0);

    expect(s.state).toBe('lack');
    expect(s.exchangeResult?.direction).toBe('clockwise');
    expect(s.exchangeResult?.picks[0]).toEqual([RED, RED, RED]);
    expect(s.exchangeResult?.picks[3]).toEqual([RED, t(0, 8), t(0, 9)]);
    expect(s.players.map((p) => p.hand.length)).toEqual([13, 13, 13, 13]);
    expect(redCount(s.players.map((p) => p.hand).flat())).toBe(4);
    expect(redCount(s.players[0]!.hand)).toBe(1);
    expect(redCount(s.players[1]!.hand)).toBe(3);
    // 快照深拷贝：修改快照不影响手牌实体
    const receivedRed = s.players[0]!.hand.find(isRed)!;
    expect(s.exchangeResult!.picks[3]![0]).not.toBe(receivedRed);
    const before = s.players[0]!.hand.map((x) => ({ ...x }));
    s.exchangeResult!.picks[0]![0]!.r = 9;
    expect(s.players[0]!.hand).toEqual(before);

    // 定缺 → play 流程继续（112 张/60 牌墙）
    for (const seat of [0, 1, 2, 3]) {
      const lackAction = autoAction(s, seat);
      expect(lackAction.type).toBe('lack');
      s = applyMahjongAction(s, seat, lackAction, () => 0);
    }
    expect(s.state).toBe('play');
    expect(s.players[s.dealerSeat]!.hand.length).toBe(14);
    expect(s.wall).toHaveLength(59); // 112 − 52 = 60 牌墙；庄家摸第 14 张后 59
  });

  it('exchangeable=false 与 exchangeable=true 混花：伪造交换抛错且状态不变', () => {
    const sFalse = makeExchangeSession(hzRules(false));
    for (const tiles of [
      [RED, RED, RED],
      [RED, t(0, 1), t(0, 2)],
      [t(0, 1), t(1, 1), t(0, 2)],
    ]) {
      expect(() => applyMahjongAction(sFalse, 0, { type: 'exchange', tiles }, () => 0)).toThrow(ProtocolError);
      expect(sFalse.state).toBe('exchange');
      expect(sFalse.players[0]!.exchangePick).toEqual([]);
    }
    const sTrue = makeExchangeSession(hzRules(true));
    expect(() =>
      applyMahjongAction(sTrue, 0, { type: 'exchange', tiles: [t(0, 1), t(1, 1), t(0, 2)] }, () => 0),
    ).toThrow(/同花色/);
    expect(sTrue.state).toBe('exchange');
    expect(sTrue.players[0]!.exchangePick).toEqual([]);
  });

  it('普通 xzdd 回归：同花正常；混合/红中拒绝', () => {
    const numericWall = createMahjongDeck();
    const s0 = createMahjongSession({
      roomCode: 'S6N',
      baseScore: 10,
      players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isBot: false })),
      rules: DEFAULT_CHENGDU_RULES,
      variant: 'xzdd',
      random: () => 0,
      testWall: numericWall,
    });
    expect(() =>
      applyMahjongAction(s0, 0, { type: 'exchange', tiles: [t(0, 1), t(1, 1), t(0, 2)] }, () => 0),
    ).toThrow(/同花色/);
    // 普通牌墙无红中但直接校验红中仍拒
    expect(() =>
      applyMahjongAction(s0, 0, { type: 'exchange', tiles: [RED, RED, RED] }, () => 0),
    ).toThrow(/同花色/);
    const firstAction = autoAction(s0, 0);
    expect(firstAction.type).toBe('exchange');
    if (firstAction.type === 'exchange') {
      let s = s0;
      for (const seat of [0, 1, 2, 3]) {
        s = applyMahjongAction(s, seat, autoAction(s, seat), () => 0);
      }
      expect(s.state).toBe('lack');
      expect(s.exchangeResult?.picks.flat().every((x) => x.s <= 2)).toBe(true);
    }
  });

  it('自动/超时：hz exchangeable=true 优先纯数牌同花，不选红中', () => {
    const rules = hzRules(true);
    const s0 = makeExchangeSession(rules);
    const auto = autoAction(s0, 0);
    expect(auto.type).toBe('exchange');
    if (auto.type === 'exchange') {
      expect(auto.tiles.every((x) => x.s <= 2)).toBe(true);
      expect(new Set(auto.tiles.map((x) => x.s)).size).toBe(1);
      expect(() => validateExchangePick(s0.players[0]!.hand, auto.tiles, rules)).not.toThrow();
    }
    const s = timeoutMahjong(s0, () => 0);
    expect(s.state).toBe('lack');
    const picks = s.exchangeResult!.picks.flat();
    expect(picks).toHaveLength(12);
    expect(picks.every((x) => x.s <= 2)).toBe(true);
    expect(redCount(picks)).toBe(0);
  });
});

describe('autoExchangePick 不选红中', () => {
  it('4 红 + 3/3/3 数牌与 4 红 + 1/4/4 数牌均选纯数牌同花', () => {
    const handA: Tile[] = [
      RED, RED, RED, RED,
      t(0, 1), t(0, 2), t(0, 3),
      t(1, 1), t(1, 2), t(1, 3),
      t(2, 1), t(2, 2), t(2, 3),
    ];
    const pickA = autoExchangePick(handA);
    expect(pickA).toEqual([t(0, 1), t(0, 2), t(0, 3)]);
    expect(redCount(pickA)).toBe(0);
    expect(() => validateExchangePick(handA, pickA, DEFAULT_CHENGDU_RULES)).not.toThrow();
    expect(() => validateExchangePick(handA, pickA, hzRules(false))).not.toThrow();
    expect(() => validateExchangePick(handA, pickA, hzRules(true))).not.toThrow();

    const handB: Tile[] = [
      RED, RED, RED, RED,
      t(0, 9),
      t(1, 1), t(1, 2), t(1, 3), t(1, 4),
      t(2, 1), t(2, 2), t(2, 3), t(2, 4),
    ];
    const pickB = autoExchangePick(handB);
    expect(pickB).toEqual([t(1, 1), t(1, 2), t(1, 3)]);
    expect(redCount(pickB)).toBe(0);
    expect(() => validateExchangePick(handB, pickB, hzRules(true))).not.toThrow();
  });
});
