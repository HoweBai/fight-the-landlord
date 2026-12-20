import { describe, expect, it } from 'vitest';
import type {
  MahjongHuInfo,
  MahjongRulesConfig,
  MahjongScoreEvent,
  MahjongVariant,
  Tile,
} from '@fight-the-landlord/protocol';
import { createMahjongDeck } from './deck';
import { DEFAULT_CHENGDU_HZ_RULES, DEFAULT_CHENGDU_RULES } from './rules';
import { createMahjongSession, finishMahjong, type MahjongSession } from './session';
import { settleMahjong } from './settle';
import { applyMahjongAction } from './actions';

const RED: Tile = { s: 4, r: 1 };
const t = (s: 0 | 1 | 2, r: number): Tile => ({ s, r });
const RED_WAIT = H('123m456m789m111p5p');

function H(spec: string): Tile[] {
  const out: Tile[] = [];
  const re = /([1-9]+)([mps])|中/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(spec)) !== null) {
    if (m[0] === '中') {
      out.push({ ...RED });
      continue;
    }
    const suit = m[2] === 'm' ? 0 : m[2] === 'p' ? 1 : 2;
    for (const ch of m[1]!) out.push({ s: suit as 0 | 1 | 2, r: Number(ch) });
  }
  return out;
}

function hzRules(patch: {
  hongzhong?: Partial<NonNullable<MahjongRulesConfig['hz']>['hongzhong']>;
  wildcard?: Partial<NonNullable<MahjongRulesConfig['hz']>['wildcard']>;
  other?: Partial<NonNullable<MahjongRulesConfig['hz']>['other']>;
  top?: Partial<MahjongRulesConfig>;
} = {}): MahjongRulesConfig {
  const base = DEFAULT_CHENGDU_HZ_RULES;
  const hz = base.hz!;
  return {
    ...base,
    ...(patch.top ?? {}),
    hz: {
      hongzhong: { ...hz.hongzhong, ...(patch.hongzhong ?? {}) },
      wildcard: { ...hz.wildcard, ...(patch.wildcard ?? {}) },
      fan: { ...hz.fan },
      other: { ...hz.other, ...(patch.other ?? {}) },
    },
  };
}

function hzSession(opts: {
  rules?: MahjongRulesConfig;
  variant?: MahjongVariant;
  hands?: Tile[][];
  wall?: Tile[];
}): MahjongSession {
  const s = createMahjongSession({
    roomCode: 'S3S',
    baseScore: 10,
    players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isBot: false })),
    rules: DEFAULT_CHENGDU_RULES,
    random: () => 0,
    testWall: createMahjongDeck(),
  });
  s.variant = opts.variant ?? 'xzdd_hz';
  s.rules = opts.rules ?? DEFAULT_CHENGDU_HZ_RULES;
  s.players.forEach((p, i) => {
    p.hand = [...(opts.hands?.[i] ?? [])];
    p.lackSuit = 2;
    p.exchangePick = [];
    p.melds = [];
    p.discards = [];
    p.passedHu = [];
    p.isOut = false;
    p.hu = null;
    p.huHistory = [];
  });
  s.state = 'play';
  s.currentPlayer = 0;
  s.wall = opts.wall ? [...opts.wall] : createMahjongDeck().slice(52);
  s.wallCount = s.wall.length;
  s.lastDraw = null;
  s.lastDiscard = null;
  s.pendingClaims = null;
  s.scoreEvents = [];
  return s;
}

const READY = H('123m123m456m789m1p');
const NOT_READY = H('111m444m777m1p4p7p9p');
const NOT_READY_2 = H('222m555m888m2p5p8p9p');
const RED_ONLY = H('1111m444m555m666m');

function huInfo(seat: number, tile: Tile = t(0, 1)): MahjongHuInfo {
  return {
    seat,
    fromSeat: null,
    tile,
    fan: 1,
    multiplier: 1,
    items: ['平胡+1'],
    selfDraw: true,
  };
}

function endedSession(opts: {
  variant: MahjongVariant;
  rules: MahjongRulesConfig;
  hands: Tile[][];
  endReason: 'threeWinners' | 'wallEmpty' | 'wallEmptyWithHu';
  hued?: number[];
  isOut?: number[];
  scoreEvents?: MahjongScoreEvent[];
}): MahjongSession {
  const s = hzSession({ variant: opts.variant, rules: opts.rules, hands: opts.hands });
  for (const seat of opts.isOut ?? (opts.variant === 'xzdd_hz' ? (opts.hued ?? []) : [])) {
    s.players[seat]!.isOut = true;
  }
  for (const seat of opts.hued ?? []) {
    const info = huInfo(seat, RED);
    s.players[seat]!.huHistory.push(info);
    s.players[seat]!.hu = info;
  }
  s.wall = [];
  s.wallCount = 0;
  s.scoreEvents.push(...(opts.scoreEvents ?? []));
  s.state = 'ended';
  s.endReason = opts.endReason;
  return finishMahjong(s, Date.now());
}

const sumDeltas = (result: ReturnType<typeof settleMahjong>): number =>
  result.scoreChanges.reduce((a, b) => a + b.delta, 0);

describe('红中弃牌点炮结算', () => {
  it('discardHuable=true 红中点炮：hu 事件 fromSeat、fanDetails、winnerSeats、零和', () => {
    const rules = hzRules({ hongzhong: { discardHuable: true } });
    let s = hzSession({ rules, hands: [H('5m9p中'), RED_WAIT, [], []] });
    s = applyMahjongAction(s, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    s = applyMahjongAction(s, 1, { type: 'claim', claim: 'hu' }, () => 0);
    s.endReason = 'threeWinners';
    const ended = finishMahjong(s, Date.now());
    const result = settleMahjong(ended);
    expect(result.winnerSeats).toEqual([1]);
    const hu = result.events.find((e) => e.kind === 'hu');
    expect(hu).toMatchObject({ kind: 'hu', seat: 1, fromSeat: 0 });
    if (hu?.kind === 'hu') {
      expect(hu.payers).toEqual([{ seat: 0, amount: hu.payers[0]!.amount }]);
      expect(hu.payers[0]!.amount).toBeGreaterThan(0);
    }
    expect(result.fanDetails).toHaveLength(1);
    expect(result.fanDetails[0]!.seat).toBe(1);
    expect(sumDeltas(result)).toBe(0);
  });

  it('过水（tileType=31）后结束：passedHu 不产生额外结算事件、零和', () => {
    const rules = hzRules({ hongzhong: { discardHuable: true } });
    let s = hzSession({ rules, hands: [H('5m9p中'), RED_WAIT, [], []] });
    s = applyMahjongAction(s, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    s = applyMahjongAction(s, 1, { type: 'claim', claim: 'pass' }, () => 0);
    expect(s.players[1]!.passedHu[0]!.tile).toBe(31);
    s.endReason = 'threeWinners';
    const result = settleMahjong(finishMahjong(s, Date.now()));
    expect(result.events).toEqual([]);
    expect(sumDeltas(result)).toBe(0);
  });
});

describe('xlch_hz 红中弃牌/杠后炮结算', () => {
  it('xlch_hz 红中弃牌点炮（discardHuable=true）：赢家不退场、hu 事件/零和', () => {
    const rules = hzRules({ hongzhong: { discardHuable: true } });
    let s = hzSession({
      variant: 'xlch_hz',
      rules,
      hands: [H('5m9p中'), RED_WAIT, [], []],
    });
    s = applyMahjongAction(s, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    s = applyMahjongAction(s, 1, { type: 'claim', claim: 'hu' }, () => 0);
    expect(s.players[1]!.isOut).toBe(false);
    s.endReason = 'threeWinners';
    const result = settleMahjong(finishMahjong(s, Date.now()));
    expect(result.winnerSeats).toEqual([1]);
    expect(result.events.some((e) => e.kind === 'hu' && e.seat === 1 && e.fromSeat === 0)).toBe(
      true,
    );
    expect(sumDeltas(result)).toBe(0);
  });

  it('xlch_hz 杠后补红中打出被胡：transfer 转移、不重复荒庄退税、零和', () => {
    const rules = hzRules({ hongzhong: { discardHuable: true } });
    let s = hzSession({
      variant: 'xlch_hz',
      rules,
      hands: [[...H('5555p'), ...H('123m456m789m')], RED_WAIT, [], []],
      wall: [{ ...RED }, ...createMahjongDeck().slice(52)],
    });
    s = applyMahjongAction(s, 0, { type: 'concealedGang', tile: t(1, 5) }, () => 0);
    const gang = s.scoreEvents.find((e) => e.kind === 'gang')!;
    s = applyMahjongAction(s, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    s = applyMahjongAction(s, 1, { type: 'claim', claim: 'hu' }, () => 0);
    expect(s.players[1]!.isOut).toBe(false);
    s.endReason = 'wallEmptyWithHu';
    const result = settleMahjong(finishMahjong(s, Date.now()));
    expect(
      result.events.some((e) => e.kind === 'transfer' && e.ref === gang.seq && e.toSeat === 1),
    ).toBe(true);
    expect(
      result.events.some(
        (e) => e.kind === 'refund' && e.reason === 'notReady' && e.ref === gang.seq,
      ),
    ).toBe(false);
    expect(sumDeltas(result)).toBe(0);
  });
});

describe('杠后补红中打出被胡的结算', () => {
  function redGangShoot(rules: MahjongRulesConfig): MahjongSession {
    let s = hzSession({
      rules,
      hands: [[...H('5555p'), ...H('123m456m789m')], RED_WAIT, [], []],
      wall: [{ ...RED }, ...createMahjongDeck().slice(52)],
    });
    s = applyMahjongAction(s, 0, { type: 'concealedGang', tile: t(1, 5) }, () => 0);
    s = applyMahjongAction(s, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    return applyMahjongAction(s, 1, { type: 'claim', claim: 'hu' }, () => 0);
  }

  it('toEachWinner：荒庄不退已转移杠分、事件账零和', () => {
    const rules = hzRules({ hongzhong: { discardHuable: true } });
    const s = redGangShoot(rules);
    const gang = s.scoreEvents.find((e) => e.kind === 'gang')!;
    s.endReason = 'wallEmpty';
    const result = settleMahjong(finishMahjong(s, Date.now()));
    expect(
      result.events.some((e) => e.kind === 'transfer' && e.ref === gang.seq && e.toSeat === 1),
    ).toBe(true);
    expect(
      result.events.some(
        (e) => e.kind === 'refund' && e.reason === 'notReady' && e.ref === gang.seq,
      ),
    ).toBe(false);
    expect(result.events.some((e) => e.kind === 'hu' && e.fromSeat === 0)).toBe(true);
    expect(sumDeltas(result)).toBe(0);
  });

  it('none：shootAfterGang 退回原付款人、荒庄不重复退税、零和', () => {
    const rules = hzRules({
      hongzhong: { discardHuable: true },
      top: { gangTransfer: 'none' },
    });
    const s = redGangShoot(rules);
    const gang = s.scoreEvents.find((e) => e.kind === 'gang')!;
    s.endReason = 'wallEmpty';
    const result = settleMahjong(finishMahjong(s, Date.now()));
    expect(
      result.events.some(
        (e) => e.kind === 'refund' && e.reason === 'shootAfterGang' && e.ref === gang.seq,
      ),
    ).toBe(true);
    expect(
      result.events.some(
        (e) => e.kind === 'refund' && e.reason === 'notReady' && e.ref === gang.seq,
      ),
    ).toBe(false);
    expect(sumDeltas(result)).toBe(0);
  });

  it('split：双赢家均分、零和', () => {
    const rules = hzRules({
      hongzhong: { discardHuable: true },
      top: { gangTransfer: 'split' },
    });
    let s = hzSession({
      rules,
      hands: [[...H('5555p'), ...H('123m456m789m')], RED_WAIT, RED_WAIT, []],
      wall: [{ ...RED }, ...createMahjongDeck().slice(52)],
    });
    s = applyMahjongAction(s, 0, { type: 'concealedGang', tile: t(1, 5) }, () => 0);
    s = applyMahjongAction(s, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    s = applyMahjongAction(s, 1, { type: 'claim', claim: 'hu' }, () => 0);
    s = applyMahjongAction(s, 2, { type: 'claim', claim: 'hu' }, () => 0);
    s.endReason = 'threeWinners';
    const result = settleMahjong(finishMahjong(s, Date.now()));
    expect(result.winnerSeats).toEqual([1, 2]);
    expect(result.events.filter((e) => e.kind === 'transfer')).toHaveLength(2);
    expect(sumDeltas(result)).toBe(0);
  });
});

describe('抢红中杠胡结算', () => {
  it('asWinningTile=true 抢红中杠：无 gang 事件、有 hu 事件、零和', () => {
    const rules = hzRules({ hongzhong: { meldable: true } });
    let s = hzSession({
      rules,
      hands: [H('中123456789m'), RED_WAIT, [], []],
    });
    s.players[0]!.melds = [{ kind: 'peng', tiles: [RED, RED, RED], fromSeat: 1 }];
    s = applyMahjongAction(s, 0, { type: 'addedGang', tile: { ...RED } }, () => 0);
    s = applyMahjongAction(s, 1, { type: 'claim', claim: 'hu' }, () => 0);
    s.endReason = 'threeWinners';
    const result = settleMahjong(finishMahjong(s, Date.now()));
    expect(result.events.some((e) => e.kind === 'gang')).toBe(false);
    expect(result.events.some((e) => e.kind === 'hu' && e.seat === 1)).toBe(true);
    expect(result.winnerSeats).toEqual([1]);
    expect(sumDeltas(result)).toBe(0);
  });
});

describe('荒庄组合：花猪/查叫/退税/burn48 与红中胡零和', () => {
  const gangBySeat3: MahjongScoreEvent = {
    kind: 'gang',
    seq: 2,
    seat: 3,
    gang: 'concealed',
    tile: t(0, 9),
    payers: [0, 1, 2].map((seat) => ({ seat, amount: 20 })),
  };
  const huBySeat0: MahjongScoreEvent = {
    kind: 'hu',
    seq: 1,
    seat: 0,
    fromSeat: 1,
    fan: 1,
    multiplier: 1,
    payers: [{ seat: 1, amount: 20 }],
    items: ['平胡+1'],
  };
  const hands = [H('123m456m789m55p中'), H('123m456m789m1s2s3s中'), READY, NOT_READY];

  it('xlch_hz wallEmptyWithHu：花猪忽略红中、查叫/退税/花猪与红中胡事件账零和', () => {
    const s = endedSession({
      variant: 'xlch_hz',
      rules: DEFAULT_CHENGDU_HZ_RULES,
      hands,
      hued: [0],
      endReason: 'wallEmptyWithHu',
      scoreEvents: [huBySeat0, gangBySeat3],
    });
    const r = settleMahjong(s);
    expect(r.winnerSeats).toEqual([0]);
    expect(r.huazhuSeats).toEqual([1]);
    expect(r.chajiao.some((c) => c.from === 3 && c.to === 2)).toBe(true);
    expect(r.events.some((e) => e.kind === 'refund' && e.ref === 2 && e.fromSeat === 3)).toBe(true);
    expect(r.events.some((e) => e.kind === 'hu' && e.seat === 0 && e.fromSeat === 1)).toBe(true);
    expect(r.events.some((e) => e.kind === 'huazhu' && e.seat === 1)).toBe(true);
    expect(sumDeltas(r)).toBe(0);
  });

  it('huazhuMode=burn48 组合：burn 事件 48*base 且零和', () => {
    const s = endedSession({
      variant: 'xlch_hz',
      rules: hzRules({ top: { huazhuMode: 'burn48' } }),
      hands,
      hued: [0],
      endReason: 'wallEmptyWithHu',
      scoreEvents: [huBySeat0, gangBySeat3],
    });
    const r = settleMahjong(s);
    expect(r.huazhuSeats).toEqual([1]);
    expect(r.burn).toEqual([{ seat: 1, amount: 48 * 10, reason: 'flowerPig' }]);
    expect(r.events.some((e) => e.kind === 'huazhu' && e.mode === 'burn48')).toBe(true);
    expect(sumDeltas(r)).toBe(0);
  });

  it('asWinningTile=false：只胡红中手牌按未听（查叫/退税），与默认规则对照', () => {
    const gangBySeat0: MahjongScoreEvent = {
      kind: 'gang',
      seq: 1,
      seat: 0,
      gang: 'concealed',
      tile: t(0, 9),
      payers: [1, 2, 3].map((seat) => ({ seat, amount: 20 })),
    };
    const off = settleMahjong(
      endedSession({
        variant: 'xzdd_hz',
        rules: hzRules({ wildcard: { asWinningTile: false } }),
        hands: [RED_ONLY, READY, NOT_READY, NOT_READY_2],
        endReason: 'wallEmpty',
        scoreEvents: [gangBySeat0],
      }),
    );
    expect(off.chajiao.some((c) => c.from === 0 && c.to === 1)).toBe(true);
    expect(off.events.some((e) => e.kind === 'refund' && e.ref === 1 && e.fromSeat === 0)).toBe(
      true,
    );
    expect(sumDeltas(off)).toBe(0);

    const on = settleMahjong(
      endedSession({
        variant: 'xzdd_hz',
        rules: DEFAULT_CHENGDU_HZ_RULES,
        hands: [RED_ONLY, READY, NOT_READY, NOT_READY_2],
        endReason: 'wallEmpty',
        scoreEvents: [gangBySeat0],
      }),
    );
    expect(on.chajiao.some((c) => c.from === 0)).toBe(false);
    expect(on.chajiao.some((c) => c.to === 0)).toBe(true);
    expect(on.events.some((e) => e.kind === 'refund' && e.ref === 1 && e.fromSeat === 0)).toBe(
      false,
    );
    expect(sumDeltas(on)).toBe(0);
  });
});
