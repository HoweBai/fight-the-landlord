import { describe, expect, it } from 'vitest';
import {
  ProtocolError,
  type MahjongMeldView,
  type MahjongRulesConfig,
  type MahjongSuit,
  type MahjongVariant,
  type Tile,
} from '@fight-the-landlord/protocol';
import { createMahjongDeck } from './deck';
import { DEFAULT_CHENGDU_HZ_RULES, DEFAULT_CHENGDU_RULES } from './rules';
import { createMahjongSession, type MahjongSession } from './session';
import { canDiscard, canDiscardWithRules } from './lack';
import { applyMahjongAction, autoAction, timeoutMahjong } from './actions';

const RED: Tile = { s: 4, r: 1 };
const t = (s: 0 | 1 | 2, r: number): Tile => ({ s, r });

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

interface HzSessionOpts {
  rules?: MahjongRulesConfig;
  variant?: MahjongVariant;
  hands?: Tile[][];
  currentPlayer?: number;
  lacks?: Array<MahjongSuit | null>;
  melds?: MahjongMeldView[][];
  wall?: Tile[];
  lastDraw?: MahjongSession['lastDraw'];
  hued?: number[];
}

function hzSession(opts: HzSessionOpts = {}): MahjongSession {
  const s = createMahjongSession({
    roomCode: 'S3',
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
    p.lackSuit = opts.lacks?.[i] ?? 2;
    p.exchangePick = [];
    p.melds = (opts.melds?.[i] ?? []).map((m) => ({ ...m, tiles: m.tiles.map((x) => ({ ...x })) }));
    p.discards = [];
    p.passedHu = [];
    p.isOut = false;
    p.hu = null;
    p.huHistory = [];
    if (opts.hued?.includes(i)) {
      const info = {
        seat: i,
        fromSeat: null,
        tile: t(0, 1),
        fan: 1,
        multiplier: 1,
        items: ['平胡+1'],
        selfDraw: true,
      };
      p.huHistory.push(info);
      p.hu = info;
    }
  });
  s.state = 'play';
  s.currentPlayer = opts.currentPlayer ?? 0;
  s.wall = opts.wall ? [...opts.wall] : createMahjongDeck().slice(52);
  s.wallCount = s.wall.length;
  s.lastDraw = opts.lastDraw ?? null;
  s.lastDiscard = null;
  s.pendingClaims = null;
  s.scoreEvents = [];
  return s;
}

const hzCtx = (rules: MahjongRulesConfig) => ({ hz: rules.hz! });

describe('canDiscardWithRules 纯函数矩阵', () => {
  it('普通规则（hz=null）与旧 canDiscard 等价', () => {
    const withLack = H('1m2s');
    const noLack = H('1m2p');
    const cases: Array<[Tile, MahjongSuit, Tile[], boolean]> = [
      [t(0, 1), 2, withLack, false],
      [t(2, 2), 2, withLack, true],
      [t(1, 9), 2, withLack, false], // 不在手牌
      [t(0, 1), 2, noLack, true],
      [t(1, 2), 2, noLack, true],
      [t(1, 9), 2, noLack, false],
    ];
    for (const [tile, lack, hand, expected] of cases) {
      expect(canDiscardWithRules(hand, lack, tile, { hz: null }), `${tile.s}-${tile.r}`).toBe(expected);
      expect(canDiscard(hand, lack, tile)).toBe(expected);
    }
  });

  it('discardable=true：红中受缺门优先约束', () => {
    const rules = hzRules();
    const ctx = hzCtx(rules);
    expect(canDiscardWithRules(H('5m9p中'), 2, RED, ctx)).toBe(true);
    expect(canDiscardWithRules(H('5m9p中'), 2, t(0, 5), ctx)).toBe(true);
    // 有缺门牌 ⇒ 仅缺门牌可打，红中（s=4）不可打
    const withLack = H('1m2s中');
    expect(canDiscardWithRules(withLack, 2, RED, ctx)).toBe(false);
    expect(canDiscardWithRules(withLack, 2, t(2, 2), ctx)).toBe(true);
    expect(canDiscardWithRules(withLack, 2, t(0, 1), ctx)).toBe(false);
    expect(canDiscardWithRules(H('中'), 2, RED, ctx)).toBe(true);
  });

  it('discardable=false：含非红中禁红中；仅红中兜底；缺门优先', () => {
    const rules = hzRules({ hongzhong: { discardable: false } });
    const ctx = hzCtx(rules);
    const mixed = H('5m9p中');
    expect(canDiscardWithRules(mixed, 2, RED, ctx)).toBe(false);
    expect(canDiscardWithRules(mixed, 2, t(0, 5), ctx)).toBe(true);
    expect(canDiscardWithRules(mixed, 2, t(1, 9), ctx)).toBe(true);
    // 仅红中（单红中 / 摸红中双红中）兜底
    expect(canDiscardWithRules(H('中中'), 2, RED, ctx)).toBe(true);
    expect(canDiscardWithRules(H('中'), 2, RED, ctx)).toBe(true);
    // 有缺门牌 ⇒ 只能打缺门（红中仍不可）
    const withLack = H('1m2s中');
    expect(canDiscardWithRules(withLack, 2, RED, ctx)).toBe(false);
    expect(canDiscardWithRules(withLack, 2, t(2, 2), ctx)).toBe(true);
    expect(canDiscardWithRules(withLack, 2, t(0, 1), ctx)).toBe(false);
  });

  it('xlchHued 非放宽：摸非红中只能打刚摸；手含缺门时仅刚摸牌为缺门才合法', () => {
    const rules = hzRules();
    const drawn = t(1, 9);
    const hand = H('5m9p5p');
    const ctx = { hz: rules.hz!, xlchHued: true, drawnTile: drawn };
    expect(canDiscardWithRules(hand, 2, drawn, ctx)).toBe(true);
    expect(canDiscardWithRules(hand, 2, t(0, 5), ctx)).toBe(false);
    expect(canDiscardWithRules(hand, 2, t(1, 5), ctx)).toBe(false);

    const withLack = H('5m9p2s');
    const ctxLack = { hz: rules.hz!, xlchHued: true, drawnTile: drawn };
    expect(canDiscardWithRules(withLack, 2, drawn, ctxLack)).toBe(false);
    expect(canDiscardWithRules(withLack, 2, t(2, 2), ctxLack)).toBe(false);
    expect(canDiscardWithRules(H('5m2s'), 2, t(2, 2), { hz: rules.hz!, xlchHued: true, drawnTile: t(2, 2) })).toBe(true);
    // 普通 xlch（hz=null）同规则
    expect(canDiscardWithRules(H('5m9p'), 2, t(1, 9), { hz: null, xlchHued: true, drawnTile: t(1, 9) })).toBe(true);
    expect(canDiscardWithRules(H('5m9p'), 2, t(0, 5), { hz: null, xlchHued: true, drawnTile: t(1, 9) })).toBe(false);
  });

  it('xlchHued 缺 drawnTile ⇒ 全部 false', () => {
    const rules = hzRules();
    expect(canDiscardWithRules(H('5m中'), 2, t(0, 5), { hz: rules.hz!, xlchHued: true, drawnTile: null })).toBe(false);
    expect(canDiscardWithRules(H('5m中'), 2, RED, { hz: rules.hz!, xlchHued: true })).toBe(false);
  });

  it('xlchHued + 摸红中 + discardable=false：任意非红中；含非红中时红中拒；仅红中兜底', () => {
    const rules = hzRules({ hongzhong: { discardable: false } });
    const mixed = H('5m9p中');
    const ctx = { hz: rules.hz!, xlchHued: true, drawnTile: RED };
    expect(canDiscardWithRules(mixed, 2, t(0, 5), ctx)).toBe(true);
    expect(canDiscardWithRules(mixed, 2, t(1, 9), ctx)).toBe(true);
    expect(canDiscardWithRules(mixed, 2, RED, ctx)).toBe(false);
    expect(canDiscardWithRules(H('中中'), 2, RED, ctx)).toBe(true);
    // 缺门守卫仍优先
    const withLack = H('5m2s中');
    expect(canDiscardWithRules(withLack, 2, t(2, 2), ctx)).toBe(true);
    expect(canDiscardWithRules(withLack, 2, t(0, 5), ctx)).toBe(false);
    expect(canDiscardWithRules(withLack, 2, RED, ctx)).toBe(false);
  });

  it('xlchHued + 摸红中 + discardable=true：只能打刚摸红中', () => {
    const rules = hzRules();
    const ctx = { hz: rules.hz!, xlchHued: true, drawnTile: RED };
    expect(canDiscardWithRules(H('5m9p中'), 2, RED, ctx)).toBe(true);
    expect(canDiscardWithRules(H('5m9p中'), 2, t(0, 5), ctx)).toBe(false);
    expect(canDiscardWithRules(H('5m9p中'), 2, t(1, 9), ctx)).toBe(false);
  });
});

describe('动作层 discardable 兜底与错误优先级', () => {
  it('discardable=true：红中正常可打；无窗口直接下家摸牌', () => {
    const s = hzSession({ hands: [H('5m9p中')] });
    const next = applyMahjongAction(s, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    expect(next.players[0]!.discards).toEqual([RED]);
    expect(next.players[0]!.hand).toEqual(H('5m9p'));
    expect(next.pendingClaims).toBeNull();
    expect(next.state).toBe('play');
    expect(next.currentPlayer).toBe(1);
  });

  it('discardable=false：打非红中成功、打红中抛「红中不可打出」', () => {
    const rules = hzRules({ hongzhong: { discardable: false } });
    const s1 = hzSession({ rules, hands: [H('5m9p中')] });
    const ok = applyMahjongAction(s1, 0, { type: 'discard', tile: t(0, 5) }, () => 0);
    expect(ok.players[0]!.discards).toEqual([t(0, 5)]);

    const s2 = hzSession({ rules, hands: [H('5m9p中')] });
    expect(() =>
      applyMahjongAction(s2, 0, { type: 'discard', tile: { ...RED } }, () => 0),
    ).toThrow(/红中不可打出/);
  });

  it('错误优先级：缺门优先 → 红中不可打出 → 牌不在手牌中；非 hz 已胡旧文案保留', () => {
    const rules = hzRules({ hongzhong: { discardable: false } });
    // 牌不在手牌且无缺门
    const sNoLack = hzSession({ rules, hands: [H('5m9p中')] });
    expect(() =>
      applyMahjongAction(sNoLack, 0, { type: 'discard', tile: t(1, 1) }, () => 0),
    ).toThrow(/牌不在手牌中/);
    // 有缺门：打红中与不在手牌都先报缺门，打缺门牌成功
    const sLack = hzSession({ rules, hands: [H('5m2s中')] });
    expect(() =>
      applyMahjongAction(sLack, 0, { type: 'discard', tile: { ...RED } }, () => 0),
    ).toThrow(/必须先打完缺门牌/);
    expect(() =>
      applyMahjongAction(sLack, 0, { type: 'discard', tile: t(1, 1) }, () => 0),
    ).toThrow(/必须先打完缺门牌/);
    expect(
      applyMahjongAction(sLack, 0, { type: 'discard', tile: t(2, 2) }, () => 0).players[0]!.discards,
    ).toEqual([t(2, 2)]);

    // 非 hz xlch 已胡打非摸牌：保留旧文案
    const sOld = hzSession({
      variant: 'xlch',
      rules: DEFAULT_CHENGDU_RULES,
      hands: [H('5m5p9p'), [], [], []],
      lastDraw: { seat: 0, tile: t(1, 9), fromKong: false },
      hued: [0],
    });
    expect(() =>
      applyMahjongAction(sOld, 0, { type: 'discard', tile: t(0, 5) }, () => 0),
    ).toThrow(/只能打出刚摸的牌/);
  });

  it('4 副露仅红中 + 摸红中双红中：直接 discard 红中成功', () => {
    const rules = hzRules({ hongzhong: { discardable: false } });
    const melds: MahjongMeldView[] = [
      { kind: 'peng', tiles: H('111m'), fromSeat: 1 },
      { kind: 'peng', tiles: H('222m'), fromSeat: 1 },
      { kind: 'peng', tiles: H('333m'), fromSeat: 1 },
      { kind: 'peng', tiles: H('444m'), fromSeat: 1 },
    ];
    const s = hzSession({
      rules,
      hands: [H('中中')],
      melds: [melds],
      lastDraw: { seat: 0, tile: RED, fromKong: false },
    });
    const next = applyMahjongAction(s, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    expect(next.players[0]!.discards).toEqual([RED]);
    expect(next.players[0]!.hand).toEqual(H('中'));
  });

  it('asWinningTile=false / 高 minFanToHu：autoAction 与 timeoutMahjong 弃红中兜底无死锁', () => {
    const melds: MahjongMeldView[] = [
      { kind: 'peng', tiles: H('111m'), fromSeat: 1 },
      { kind: 'peng', tiles: H('222m'), fromSeat: 1 },
      { kind: 'peng', tiles: H('333m'), fromSeat: 1 },
      { kind: 'peng', tiles: H('444m'), fromSeat: 1 },
    ];
    for (const rules of [
      hzRules({ hongzhong: { discardable: false }, wildcard: { asWinningTile: false } }),
      hzRules({ hongzhong: { discardable: false }, top: { minFanToHu: 99 } }),
    ]) {
      const s = hzSession({
        rules,
        hands: [H('中中')],
        melds: [melds],
        lastDraw: { seat: 0, tile: RED, fromKong: false },
      });
      const action = autoAction(s, 0);
      expect(action).toEqual({ type: 'discard', tile: RED });
      const applied = applyMahjongAction(s, 0, action, () => 0);
      expect(applied.players[0]!.discards).toEqual([RED]);

      const timed = timeoutMahjong(s, () => 0);
      expect(timed.players[0]!.discards).toEqual([RED]);
      expect(timed.state).toBe('play');
    }
  });

  it('discardable=false 自动决策优先非红中（夹具红中排序在前）', () => {
    const rules = hzRules({ hongzhong: { discardable: false } });
    const s = hzSession({ rules, hands: [H('5m9p中')] });
    const action = autoAction(s, 0);
    expect(action).toEqual({ type: 'discard', tile: t(0, 5) });
    const next = applyMahjongAction(s, 0, action, () => 0);
    expect(next.players[0]!.discards).toEqual([t(0, 5)]);
    const timed = timeoutMahjong(s, () => 0);
    expect(timed.players[0]!.discards).toEqual([t(0, 5)]);
  });
});

describe('xlch_hz 已胡摸一打一 + 红中兜底', () => {
  it('摸红中 discardable=false：打任意非红中成功、打红中被拒', () => {
    const rules = hzRules({ hongzhong: { discardable: false } });
    const s1 = hzSession({
      variant: 'xlch_hz',
      rules,
      hands: [H('5m9p中')],
      lastDraw: { seat: 0, tile: RED, fromKong: false },
      hued: [0],
    });
    const next = applyMahjongAction(s1, 0, { type: 'discard', tile: t(1, 9) }, () => 0);
    expect(next.players[0]!.discards).toEqual([t(1, 9)]);
    expect(next.players[0]!.hand).toEqual(H('5m中'));

    const s2 = hzSession({
      variant: 'xlch_hz',
      rules,
      hands: [H('5m9p中')],
      lastDraw: { seat: 0, tile: RED, fromKong: false },
      hued: [0],
    });
    expect(() =>
      applyMahjongAction(s2, 0, { type: 'discard', tile: { ...RED } }, () => 0),
    ).toThrow(/红中不可打出/);
  });

  it('摸红中 discardable=false 手仅红中：红中兜底成功；auto/timeout 同牌', () => {
    const rules = hzRules({
      hongzhong: { discardable: false },
      wildcard: { asWinningTile: false },
    });
    const s = hzSession({
      variant: 'xlch_hz',
      rules,
      hands: [H('中中')],
      lastDraw: { seat: 0, tile: RED, fromKong: false },
      hued: [0],
    });
    const action = autoAction(s, 0);
    expect(action).toEqual({ type: 'discard', tile: RED });
    const next = applyMahjongAction(s, 0, action, () => 0);
    expect(next.players[0]!.discards).toEqual([RED]);
    const timed = timeoutMahjong(s, () => 0);
    expect(timed.players[0]!.discards).toEqual([RED]);
  });

  it('摸红中 discardable=false：auto 跳过红中选高张非红中，timeout 同牌', () => {
    const rules = hzRules({ hongzhong: { discardable: false } });
    const s = hzSession({
      variant: 'xlch_hz',
      rules,
      hands: [H('5m9p中')],
      lastDraw: { seat: 0, tile: RED, fromKong: false },
      hued: [0],
    });
    const action = autoAction(s, 0);
    expect(action).toEqual({ type: 'discard', tile: t(0, 5) });
    const next = applyMahjongAction(s, 0, action, () => 0);
    expect(next.players[0]!.discards).toEqual([t(0, 5)]);
    const timed = timeoutMahjong(s, () => 0);
    expect(timed.players[0]!.discards).toEqual([t(0, 5)]);
  });

  it('摸红中 discardable=true：保持只能打刚摸红中', () => {
    const s = hzSession({
      variant: 'xlch_hz',
      rules: hzRules(),
      hands: [H('5m9p中')],
      lastDraw: { seat: 0, tile: RED, fromKong: false },
      hued: [0],
    });
    expect(() =>
      applyMahjongAction(s, 0, { type: 'discard', tile: t(0, 5) }, () => 0),
    ).toThrow(/只能打出刚摸的牌/);
    const next = applyMahjongAction(s, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    expect(next.players[0]!.discards).toEqual([RED]);
    expect(autoAction(s, 0)).toEqual({ type: 'discard', tile: RED });
  });

  it('lastDraw.seat !== seat 视为无刚摸牌：auto 与 discard 拒绝', () => {
    const hand = H('123m456m789m123p5p');
    const s = hzSession({
      variant: 'xlch_hz',
      rules: hzRules(),
      hands: [hand],
      lastDraw: { seat: 1, tile: t(1, 5), fromKong: false },
      hued: [0],
    });
    expect(() => autoAction(s, 0)).toThrow(/没有刚摸的牌可打/);
    expect(() =>
      applyMahjongAction(s, 0, { type: 'discard', tile: t(0, 1) }, () => 0),
    ).toThrow(/只能打出刚摸的牌/);
  });

  it('已胡手含缺门牌 + 摸非缺门：auto 与 discard 同错且不产出被拒动作', () => {
    const s = hzSession({
      variant: 'xlch_hz',
      rules: hzRules(),
      hands: [H('5m2s9p')],
      lastDraw: { seat: 0, tile: t(1, 9), fromKong: false },
      hued: [0],
    });
    expect(() => autoAction(s, 0)).toThrow(ProtocolError);
    let autoMsg = '';
    try {
      autoAction(s, 0);
    } catch (err) {
      autoMsg = (err as Error).message;
    }
    let discardMsg = '';
    try {
      applyMahjongAction(s, 0, { type: 'discard', tile: t(1, 9) }, () => 0);
    } catch (err) {
      discardMsg = (err as Error).message;
    }
    expect(autoMsg).toBe('必须先打完缺门牌');
    expect(discardMsg).toBe(autoMsg);
  });
});

describe('机器人/托管自动驱动一致性', () => {
  it('timeoutMahjong 与自动决策在兜底场景推进不卡死；play 自动循环合法', () => {
    const rules = hzRules({ hongzhong: { discardable: false } });
    const s = hzSession({ rules, hands: [H('5m9p中'), [], [], []] });
    const timed = timeoutMahjong(s, () => 0);
    expect(timed.players[0]!.discards).toEqual([t(0, 5)]);
    expect(timed.state).toBe('play');

    let cur = s;
    for (let i = 0; i < 3 && cur.state === 'play'; i += 1) {
      cur = applyMahjongAction(cur, cur.currentPlayer, autoAction(cur, cur.currentPlayer), () => 0);
    }
    expect(cur.state).toBe('play');
    expect(cur.players[0]!.discards).toHaveLength(1);
  });
});
