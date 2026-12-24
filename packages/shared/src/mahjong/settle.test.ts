/**
 * settle.ts 专项测试（T7：血流成河结算口径）。
 *
 * 覆盖：
 * - xlch `wallEmptyWithHu`（墙空有赢家）仍跑花猪/查叫/退税；
 * - 已胡者（xlch：`huHistory` 非空；xzdd：`isOut`）不赔/不收/不退/不作为退税收款人；
 * - xzdd 默认路径回归（wallEmpty / wallEmptyWithHu / threeWinners）；
 * - `huazhuPayees='nonFlowerPig'` 的有意修正（参与集合改 eligible）；
 * - 零和与 `variant` 返回（D16 记录真源）。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type {
  MahjongHuInfo,
  MahjongRulesConfig,
  MahjongScoreEvent,
  MahjongSettlementResult,
  MahjongVariant,
  Tile,
} from '@fight-the-landlord/protocol';
import { createMahjongDeck } from './deck';
import { DEFAULT_CHENGDU_RULES } from './rules';
import { createMahjongSession, finishMahjong, type MahjongSession } from './session';
import { settleMahjong } from './settle';
import { tingResult } from './ting';

const t = (s: 0 | 1 | 2, r: number): Tile => ({ s, r });
const ranks = (s: 0 | 1 | 2, rs: number[]): Tile[] => rs.map((r) => t(s, r));

/** 听牌：万 123123 456789 + 筒 1（单吊筒 1）。 */
const READY: Tile[] = [...ranks(0, [1, 2, 3, 1, 2, 3, 4, 5, 6, 7, 8, 9]), t(1, 1)];
/** 未听且非花猪：万 111/444/777 + 筒 1/4/7/9（两门、缺条、无缺门牌）。 */
const NOT_READY: Tile[] = [
  ...ranks(0, [1, 1, 1, 4, 4, 4, 7, 7, 7]),
  t(1, 1),
  t(1, 4),
  t(1, 7),
  t(1, 9),
];
/** 另一手未听非花猪（形状同 NOT_READY，不同点数）。 */
const NOT_READY_2: Tile[] = [
  ...ranks(0, [2, 2, 2, 5, 5, 5, 8, 8, 8]),
  t(1, 2),
  t(1, 5),
  t(1, 8),
  t(1, 9),
];
/** 花猪：三门且含缺门（条），缺条但手里有 条 1。 */
const FLOWER_PIG: Tile[] = [
  t(2, 1),
  ...ranks(0, [1, 2, 3, 4, 5, 6]),
  ...ranks(1, [1, 2, 3, 4, 5, 6]),
];

const LACK = 2 as const;
const BASE = 10;

interface Fixture {
  variant: MahjongVariant;
  hands: [Tile[], Tile[], Tile[], Tile[]];
  /** 已胡者（每座写一条 huHistory + hu 镜像）。 */
  hued?: number[];
  /** 显式 `isOut`；缺省 = xzdd 下 hued 退场、xlch 下不退场。 */
  isOut?: number[];
  endReason: 'threeWinners' | 'wallEmpty' | 'wallEmptyWithHu';
  rules?: MahjongRulesConfig;
  scoreEvents?: MahjongScoreEvent[];
}

function huInfo(seat: number): MahjongHuInfo {
  return {
    seat,
    fromSeat: null,
    tile: t(0, 1),
    fan: 1,
    multiplier: 1,
    items: ['平胡+1'],
    selfDraw: true,
  };
}

function endedSession(fx: Fixture): MahjongSession {
  const s = createMahjongSession({
    roomCode: 'R',
    baseScore: BASE,
    players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isBot: false })),
    rules: fx.rules ?? DEFAULT_CHENGDU_RULES,
    random: () => 0,
    testWall: createMahjongDeck(),
    variant: fx.variant,
  });
  s.players.forEach((p, i) => {
    p.hand = [...fx.hands[i]!];
    p.lackSuit = LACK;
    p.exchangePick = [];
    p.discards = [];
    p.melds = [];
  });
  const hued = fx.hued ?? [];
  const out = fx.isOut ?? (fx.variant === 'xzdd' ? hued : []);
  for (const seat of out) s.players[seat]!.isOut = true;
  for (const seat of hued) {
    const info = huInfo(seat);
    s.players[seat]!.huHistory.push(info);
    s.players[seat]!.hu = info;
  }
  s.wall = [];
  s.wallCount = 0;
  s.scoreEvents.push(...(fx.scoreEvents ?? []));
  s.state = 'ended';
  s.endReason = fx.endReason;
  return finishMahjong(s, Date.now());
}

function gang(seq: number, seat: number, payerSeats: number[], amount = 20): MahjongScoreEvent {
  return {
    kind: 'gang',
    seq,
    seat,
    gang: 'concealed',
    tile: t(0, 9),
    payers: payerSeats.map((s) => ({ seat: s, amount })),
  };
}

function expectZeroSum(result: MahjongSettlementResult): void {
  expect(result.scoreChanges.reduce((a, b) => a + b.delta, 0)).toBe(0);
}

describe('settle.ts 夹具前置（tingResult 真值）', () => {
  it('READY 听牌 / NOT_READY 未听 / FLOWER_PIG 含缺门', () => {
    const rules = DEFAULT_CHENGDU_RULES;
    expect(tingResult(READY, [], LACK, rules).tiles.length).toBeGreaterThan(0);
    expect(tingResult(NOT_READY, [], LACK, rules).tiles.length).toBe(0);
    expect(tingResult(NOT_READY_2, [], LACK, rules).tiles.length).toBe(0);
    expect(FLOWER_PIG.some((x) => x.s === LACK)).toBe(true);
  });
});

describe('血流成河（xlch）：wallEmptyWithHu 仍跑花猪/查叫/退税', () => {
  it('参与集合 = 未胡者：产生 chajiao/huazhu/refund，winnerSeats 用 huHistory', () => {
    const s = endedSession({
      variant: 'xlch',
      hands: [READY, READY, NOT_READY, FLOWER_PIG],
      hued: [0],
      endReason: 'wallEmptyWithHu',
      // seat 2（未听、未胡）暗杠，付款人含已胡 seat 0。
      scoreEvents: [gang(1, 2, [0, 1, 3])],
    });
    const result = settleMahjong(s);

    // D16：结算返回变体真源。
    expect(result.variant).toBe('xlch');
    // winnerSeats 从 huHistory（xlch 的已胡者 isOut=false）。
    expect(result.winnerSeats).toEqual([0]);
    expect(result.liuju).toBe(false);
    expect(result.revealedHands).toHaveLength(1);
    expect(result.revealedHands![0]!.seat).toBe(0);
    expect(result.revealedHands![0]!.huTile).toEqual(t(0, 1));

    // 花猪：只算未胡者；seat 3 花猪，收款人 = eligible 内非花猪 = {1,2}（已胡 seat 0 不收）。
    expect(result.huazhuSeats).toEqual([3]);
    const huazhu = result.events.filter((e) => e.kind === 'huazhu');
    expect(huazhu).toHaveLength(1);
    if (huazhu[0]!.kind === 'huazhu') {
      expect(huazhu[0]!.seat).toBe(3);
      expect(huazhu[0]!.payees.map((p) => p.seat)).toEqual([1, 2]);
    }

    // 查叫：未听者 seat 2 → 听牌者 seat 1；已胡 seat 0（即使 READY）不收。
    expect(result.chajiao).toHaveLength(1);
    expect(result.chajiao[0]).toMatchObject({ from: 2, to: 1 });
    expect(result.events.some((e) => e.kind === 'chajiao' && e.toSeat === 0)).toBe(false);

    // 荒庄退税：杠者 seat 2 未听 ⇒ 退；收款人只保留 eligible 付款人 {1,3}（已胡 seat 0 不退）。
    const refund = result.events.find((e) => e.kind === 'refund' && e.ref === 1);
    expect(refund).toMatchObject({ kind: 'refund', fromSeat: 2, reason: 'notReady' });
    if (refund?.kind === 'refund') {
      expect(refund.toSeats.map((p) => p.seat)).toEqual([1, 3]);
    }

    expectZeroSum(result);
  });

  it('已胡者：不赔花猪、不付查叫、不退税、不收退税', () => {
    const s = endedSession({
      variant: 'xlch',
      // seat 0 已胡但手牌三门（若参与花猪必中）；seat 1 已胡且 READY（若参与查叫必收）。
      hands: [FLOWER_PIG, READY, NOT_READY, READY],
      hued: [0, 1],
      endReason: 'wallEmptyWithHu',
      scoreEvents: [
        gang(1, 0, [1, 2, 3]), // 已胡者暗杠：不退税
        gang(2, 2, [0, 1, 3]), // 未胡未听者暗杠：退，payer 只留 eligible {3}
      ],
    });
    const result = settleMahjong(s);

    expect(result.winnerSeats).toEqual([0, 1]);
    // 已胡 seat 0 的手牌虽三门，也不算花猪（不赔）。
    expect(result.huazhuSeats).toEqual([]);
    expect(result.events.some((e) => e.kind === 'huazhu')).toBe(false);

    // 查叫只有 未听 seat 2 → 听牌 seat 3；已胡且 READY 的 seat 1 不收。
    expect(result.chajiao).toHaveLength(1);
    expect(result.chajiao[0]).toMatchObject({ from: 2, to: 3 });

    // 已胡杠者（seat 0）不退税；未胡杠者（seat 2）只退给 eligible 付款人 seat 3。
    expect(result.events.some((e) => e.kind === 'refund' && e.ref === 1)).toBe(false);
    const refund = result.events.find((e) => e.kind === 'refund' && e.ref === 2);
    expect(refund).toMatchObject({ kind: 'refund', fromSeat: 2 });
    if (refund?.kind === 'refund') {
      expect(refund.toSeats.map((p) => p.seat)).toEqual([3]);
    }

    expectZeroSum(result);
  });

  it('全部已胡（eligible 为空）：无花猪/查叫/退税事件，winningSeats 全座、零和', () => {
    const s = endedSession({
      variant: 'xlch',
      hands: [READY, NOT_READY, FLOWER_PIG, NOT_READY_2],
      hued: [0, 1, 2, 3],
      endReason: 'wallEmptyWithHu',
      scoreEvents: [gang(1, 1, [0, 2, 3])],
    });
    const result = settleMahjong(s);

    expect(result.winnerSeats).toEqual([0, 1, 2, 3]);
    expect(result.liuju).toBe(false);
    expect(result.huazhuSeats).toEqual([]);
    expect(result.chajiao).toEqual([]);
    expect(result.events.some((e) => e.kind === 'chajiao' || e.kind === 'huazhu')).toBe(false);
    // 已胡者作为杠者不被退税。
    expect(result.events.some((e) => e.kind === 'refund')).toBe(false);
    expectZeroSum(result);
  });
});

describe('血战到底（xzdd）：默认路径不变', () => {
  it('wallEmpty 无赢家：花猪/查叫按 activeSeats；liuju=true', () => {
    const s = endedSession({
      variant: 'xzdd',
      hands: [READY, NOT_READY, FLOWER_PIG, NOT_READY_2],
      endReason: 'wallEmpty',
    });
    const result = settleMahjong(s);

    expect(result.variant).toBe('xzdd');
    expect(result.winnerSeats).toEqual([]);
    expect(result.liuju).toBe(true);
    expect(result.revealedHands).toEqual([]);
    expect(result.huazhuSeats).toEqual([2]);
    const huazhu = result.events.find((e) => e.kind === 'huazhu');
    if (huazhu?.kind === 'huazhu') {
      // 默认 huazhuPayees='active'：未退场且非花猪 = {0,1,3}。
      expect(huazhu.payees.map((p) => p.seat)).toEqual([0, 1, 3]);
    }
    // 未听 {1,3} → 听牌 {0}。
    expect(result.chajiao.map((c) => `${c.from}->${c.to}`).sort()).toEqual(['1->0', '3->0']);
    expectZeroSum(result);
  });

  it('wallEmptyWithHu：xzdd 不跑花猪/查叫/退税（旧栅栏逐字保留）', () => {
    const s = endedSession({
      variant: 'xzdd',
      hands: [NOT_READY, READY, FLOWER_PIG, READY],
      hued: [0],
      endReason: 'wallEmptyWithHu',
      scoreEvents: [gang(1, 1, [0, 2, 3])],
    });
    const result = settleMahjong(s);

    expect(result.variant).toBe('xzdd');
    expect(result.winnerSeats).toEqual([0]);
    expect(result.liuju).toBe(false);
    expect(result.revealedHands).toHaveLength(1);
    expect(result.revealedHands![0]!.seat).toBe(0);
    expect(result.huazhuSeats).toEqual([]);
    expect(result.chajiao).toEqual([]);
    expect(result.events.some((e) => e.kind === 'refund' || e.kind === 'huazhu' || e.kind === 'chajiao')).toBe(false);
    expectZeroSum(result);
  });

  it('threeWinners：winnerSeats 用 isHued（= isOut 旧口径），无结算事件', () => {
    const s = endedSession({
      variant: 'xzdd',
      hands: [NOT_READY, READY, NOT_READY_2, FLOWER_PIG],
      hued: [0, 1],
      endReason: 'threeWinners',
    });
    const result = settleMahjong(s);

    expect(result.variant).toBe('xzdd');
    expect(result.winnerSeats).toEqual([0, 1]);
    expect(result.liuju).toBe(false);
    expect(result.revealedHands!.map((h) => h.seat)).toEqual([0, 1]);
    expect(result.events.some((e) => e.kind === 'refund' || e.kind === 'huazhu' || e.kind === 'chajiao')).toBe(false);
    expectZeroSum(result);
  });
});

describe('huazhuPayees=nonFlowerPig 的有意修正（参与集合改 eligible）', () => {
  const nonFlowerPigRules: MahjongRulesConfig = {
    ...DEFAULT_CHENGDU_RULES,
    huazhuPayees: 'nonFlowerPig',
  };

  it('xzdd：已退场（已胡）者不再被列为花猪收款人', () => {
    const s = endedSession({
      variant: 'xzdd',
      hands: [NOT_READY, FLOWER_PIG, READY, NOT_READY_2],
      hued: [0],
      endReason: 'wallEmpty',
      rules: nonFlowerPigRules,
    });
    const result = settleMahjong(s);

    expect(result.huazhuSeats).toEqual([1]);
    const huazhu = result.events.find((e) => e.kind === 'huazhu');
    expect(huazhu).toBeTruthy();
    if (huazhu?.kind === 'huazhu') {
      // 旧实现 [0,1,2,3] 硬编码会把已退场 seat 0 与花猪 seat 1 一起排除后错误保留 0；
      // 修正后 = eligible {1,2,3} 去掉花猪 {1} = {2,3}。
      expect(huazhu.payees.map((p) => p.seat)).toEqual([2, 3]);
    }
    expectZeroSum(result);
  });

  it('xlch：已胡者不再被列为花猪收款人', () => {
    const s = endedSession({
      variant: 'xlch',
      hands: [READY, FLOWER_PIG, READY, NOT_READY],
      hued: [0],
      endReason: 'wallEmptyWithHu',
      rules: nonFlowerPigRules,
    });
    const result = settleMahjong(s);

    expect(result.huazhuSeats).toEqual([1]);
    const huazhu = result.events.find((e) => e.kind === 'huazhu');
    expect(huazhu).toBeTruthy();
    if (huazhu?.kind === 'huazhu') {
      // eligible = 未胡 {1,2,3}；去掉花猪 {1} ⇒ {2,3}（已胡 seat 0 不在收款侧）。
      expect(huazhu.payees.map((p) => p.seat)).toEqual([2, 3]);
    }
    expectZeroSum(result);
  });
});

describe('旧会话兼容：缺省 variant 按 xzdd 结算', () => {
  it('无 variant 字段的会话 settle 返回 variant=xzdd', () => {
    const s = endedSession({
      variant: 'xzdd',
      hands: [READY, NOT_READY, FLOWER_PIG, NOT_READY_2],
      endReason: 'wallEmpty',
    });
    const legacy = { ...s, variant: undefined };
    const result = settleMahjong(legacy);
    expect(result.variant).toBe('xzdd');
    expectZeroSum(result);
  });
});

describe('规则对齐：查叫全员同状态已废弃', () => {
  it('混合状态：none/pay 两档事件账完全一致（都产生查叫）', () => {
    const base = settleMahjong(endedSession({
      variant: 'xzdd',
      hands: [READY, NOT_READY, NOT_READY_2, FLOWER_PIG],
      endReason: 'wallEmpty',
    }));
    const withNone = settleMahjong(endedSession({
      variant: 'xzdd',
      hands: [READY, NOT_READY, NOT_READY_2, FLOWER_PIG],
      endReason: 'wallEmpty',
      rules: { ...DEFAULT_CHENGDU_RULES, huazhuMode: 'off', chajiaoAllSameState: 'none' },
    }));
    const withPay = settleMahjong(endedSession({
      variant: 'xzdd',
      hands: [READY, NOT_READY, NOT_READY_2, FLOWER_PIG],
      endReason: 'wallEmpty',
      rules: { ...DEFAULT_CHENGDU_RULES, huazhuMode: 'off', chajiaoAllSameState: 'pay' },
    }));
    expect(base.chajiao.length).toBeGreaterThan(0);
    expect(withNone.chajiao).toEqual(withPay.chajiao);
    expect(withNone.events).toEqual(withPay.events);
    expect(withNone.scoreChanges).toEqual(withPay.scoreChanges);
  });

  it('全员同状态（全听/全未听）：两档都不产生查叫事件', () => {
    for (const hands of [
      [READY, READY, READY, READY] as [Tile[], Tile[], Tile[], Tile[]],
      [NOT_READY, NOT_READY_2, NOT_READY, NOT_READY_2] as [Tile[], Tile[], Tile[], Tile[]],
    ]) {
      for (const mode of ['none', 'pay'] as const) {
        const r = settleMahjong(endedSession({
          variant: 'xzdd',
          hands,
          endReason: 'wallEmpty',
          rules: { ...DEFAULT_CHENGDU_RULES, huazhuMode: 'off', chajiaoAllSameState: mode },
        }));
        expect(r.chajiao, mode).toEqual([]);
      }
    }
  });

  it('源码契约：settle.ts 不再读取 chajiaoAllSameState', () => {
    const src = readFileSync(join(__dirname, 'settle.ts'), 'utf8');
    expect(src).not.toContain('rules.chajiaoAllSameState');
  });
});
