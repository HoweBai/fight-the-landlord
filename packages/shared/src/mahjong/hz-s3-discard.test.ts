import { describe, expect, it } from 'vitest';
import {
  ProtocolError,
  tileType,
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
import { canGangFromDiscard, canPeng, checkHu, claimCandidates } from './claims';
import { tingTiles } from './ting';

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

  it('xlchHued + discardable=false + 摸非红中：非放宽，只能打刚摸牌（红中也拒），缺门优先', () => {
    const rules = hzRules({ hongzhong: { discardable: false } });
    const ctx = { hz: rules.hz!, xlchHued: true, drawnTile: t(1, 9) };
    expect(canDiscardWithRules(H('5m9p中'), 2, t(1, 9), ctx)).toBe(true);
    expect(canDiscardWithRules(H('5m9p中'), 2, t(0, 5), ctx)).toBe(false);
    expect(canDiscardWithRules(H('5m9p中'), 2, RED, ctx)).toBe(false);
    // 缺门优先：手含缺门牌且刚摸非缺门 ⇒ 无合法弃牌
    const withLack = H('5m2s9p');
    expect(canDiscardWithRules(withLack, 2, t(1, 9), ctx)).toBe(false);
    expect(canDiscardWithRules(withLack, 2, t(2, 2), ctx)).toBe(false);
    expect(
      canDiscardWithRules(withLack, 2, t(2, 2), {
        hz: rules.hz!,
        xlchHued: true,
        drawnTile: t(2, 2),
      }),
    ).toBe(true);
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

  it('错误优先级：缺门优先 → 牌不在手牌 → 红中不可打出；非 hz 已胡旧文案保留', () => {
    const rules = hzRules({ hongzhong: { discardable: false } });
    // 牌不在手牌且无缺门
    const sNoLack = hzSession({ rules, hands: [H('5m9p中')] });
    expect(() =>
      applyMahjongAction(sNoLack, 0, { type: 'discard', tile: t(1, 1) }, () => 0),
    ).toThrow(/牌不在手牌中/);
    // 无缺门但手中无红中：打红中报「牌不在手牌中」
    const sNoRed = hzSession({ rules, hands: [H('5m9p')] });
    expect(() =>
      applyMahjongAction(sNoRed, 0, { type: 'discard', tile: { ...RED } }, () => 0),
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

  it('xlch_hz 已胡 discardable=false 摸非红中：非放宽仍只能打刚摸牌（红中也拒），auto/timeout 同牌', () => {
    const rules = hzRules({ hongzhong: { discardable: false } });
    const s = hzSession({
      variant: 'xlch_hz',
      rules,
      hands: [H('5m9p中')],
      lastDraw: { seat: 0, tile: t(1, 9), fromKong: false },
      hued: [0],
    });
    expect(() =>
      applyMahjongAction(s, 0, { type: 'discard', tile: t(0, 5) }, () => 0),
    ).toThrow(/只能打出刚摸的牌/);
    expect(() =>
      applyMahjongAction(s, 0, { type: 'discard', tile: { ...RED } }, () => 0),
    ).toThrow(/只能打出刚摸的牌/);
    const next = applyMahjongAction(s, 0, { type: 'discard', tile: t(1, 9) }, () => 0);
    expect(next.players[0]!.discards).toEqual([t(1, 9)]);
    expect(next.players[0]!.hand).toEqual(H('5m中'));
    expect(autoAction(s, 0)).toEqual({ type: 'discard', tile: t(1, 9) });
    const timed = timeoutMahjong(s, () => 0);
    expect(timed.players[0]!.discards).toEqual([t(1, 9)]);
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

const RED_WAIT = H('123m456m789m111p5p'); // 13 张：加红中成将即胡（缺条）
const huableRules = hzRules({ hongzhong: { discardHuable: true } });

function redGangFixture(rules: MahjongRulesConfig, variant: MahjongVariant = 'xzdd_hz'): MahjongSession {
  const gangHand = [...H('5555p'), ...H('123m456m789m')]; // 13：暗杠 5p 后补红中（非胡形）
  return hzSession({
    variant,
    rules,
    hands: [gangHand, RED_WAIT, [], []],
    wall: [{ ...RED }, ...createMahjongDeck().slice(52)],
  });
}

describe('红中弃牌响应（discardHuable）与过水 tileType=31', () => {  it('默认 discardHuable=false && discardMeldable=false：不开窗口、不写 passedHu、直接下家摸牌', () => {
    const s = hzSession({
      rules: DEFAULT_CHENGDU_HZ_RULES,
      hands: [H('5m9p中'), RED_WAIT, H('中中中123m456m789m'), []],
    });
    expect(canPeng(s, 1, RED)).toBe(false);
    expect(canGangFromDiscard(s, 1, RED)).toBe(false);
    expect(canPeng(s, 2, RED)).toBe(false);
    expect(canGangFromDiscard(s, 2, RED)).toBe(false);
    const next = applyMahjongAction(s, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    expect(next.state).toBe('play');
    expect(next.currentPlayer).toBe(1);
    expect(next.pendingClaims).toBeNull();
    expect(next.players[0]!.discards).toEqual([RED]);
    expect(next.players[1]!.passedHu).toEqual([]);
    expect(next.scoreEvents).toEqual([]);
  });

  it('discardHuable=true：开窗口、候选仅胡（无碰/杠）、胡成立；tileType(红中)=31', () => {
    expect(tileType(RED)).toBe(31);
    const s = hzSession({
      rules: huableRules,
      hands: [H('5m9p中'), RED_WAIT, H('中中中123m456m789m'), []],
    });
    expect(canPeng(s, 2, RED)).toBe(false);
    expect(canGangFromDiscard(s, 2, RED)).toBe(false);
    const win = applyMahjongAction(s, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    expect(win.state).toBe('claim');
    expect(win.pendingClaims?.kind).toBe('claim');
    expect(win.pendingClaims?.discard).toEqual(RED);
    expect(win.pendingClaims?.candidates).toEqual([1]);
    expect(win.pendingClaims?.gangShootSeq).toBeUndefined();
    expect(claimCandidates(win)).toEqual([1]);

    const done = applyMahjongAction(win, 1, { type: 'claim', claim: 'hu' }, () => 0);
    expect(done.players[1]!.isOut).toBe(true);
    expect(done.players[1]!.huHistory[0]!.tile).toEqual(RED);
    expect(done.players[1]!.hand).toHaveLength(14);
    const hu = done.scoreEvents.find((e) => e.kind === 'hu');
    expect(hu?.kind === 'hu' ? hu.fromSeat : null).toBe(0);
    expect(done.scoreEvents.some((e) => e.kind === 'transfer' || e.kind === 'refund')).toBe(false);
  });

  it('discardHuable=true 真实窗口 pass：写 passedHu {tile:31,fan} 并推进（非下家过水仍保留）', () => {
    const s = hzSession({ rules: huableRules, hands: [H('5m9p中'), [], RED_WAIT, []] });
    const win = applyMahjongAction(s, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    expect(win.state).toBe('claim');
    expect(win.pendingClaims?.candidates).toEqual([2]);
    const pass = applyMahjongAction(win, 2, { type: 'claim', claim: 'pass' }, () => 0);
    expect(pass.players[2]!.passedHu).toHaveLength(1);
    expect(pass.players[2]!.passedHu[0]!.tile).toBe(31);
    expect(pass.players[2]!.passedHu[0]!.fan).toBeGreaterThan(0);
  });

  it('discardHuable=true 下家过水后立即自己摸牌 ⇒ passedHu 清除（摸牌后解禁）', () => {
    const s = hzSession({ rules: huableRules, hands: [H('5m9p中'), RED_WAIT, [], []] });
    const win = applyMahjongAction(s, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    expect(win.state).toBe('claim');
    const pass = applyMahjongAction(win, 1, { type: 'claim', claim: 'pass' }, () => 0);
    expect(pass.currentPlayer).toBe(1);
    expect(pass.lastDraw?.seat).toBe(1);
    expect(pass.players[1]!.passedHu).toEqual([]);
  });

  it('过水锁：sameTile 禁止再胡红中；sameTileOrHigherFan 按 tileType=31 比较番', () => {
    const fanBase = checkHu(
      hzSession({ rules: huableRules, hands: [H('5m9p中'), RED_WAIT, [], []] }),
      1,
      RED,
      false,
    ).score!.fan;
    expect(fanBase).toBeGreaterThan(0);

    const same = hzRules({ hongzhong: { discardHuable: true }, top: { passHuMode: 'sameTile' } });
    const sSame = hzSession({ rules: same, hands: [H('5m9p中'), RED_WAIT, [], []] });
    expect(checkHu(sSame, 1, RED, false).ok).toBe(true);
    sSame.players[1]!.passedHu = [{ tile: 31, fan: fanBase - 1 }];
    expect(checkHu(sSame, 1, RED, false).ok).toBe(false);

    const higher = hzRules({
      hongzhong: { discardHuable: true },
      top: { passHuMode: 'sameTileOrHigherFan' },
    });
    const sHi = hzSession({ rules: higher, hands: [H('5m9p中'), RED_WAIT, [], []] });
    sHi.players[1]!.passedHu = [{ tile: 31, fan: fanBase }];
    expect(checkHu(sHi, 1, RED, false).ok).toBe(false);
    sHi.players[1]!.passedHu = [{ tile: 31, fan: fanBase - 1 }];
    expect(checkHu(sHi, 1, RED, false).ok).toBe(true);
  });
});

describe('xlch_hz 红中弃牌响应（markHu 冻结手牌语义）', () => {
  it('默认 discardHuable=false：无窗口、不写 passedHu、下家摸牌', () => {
    const s = hzSession({
      variant: 'xlch_hz',
      rules: DEFAULT_CHENGDU_HZ_RULES,
      hands: [H('5m9p中'), RED_WAIT, H('中中中123m456m789m'), []],
    });
    const next = applyMahjongAction(s, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    expect(next.state).toBe('play');
    expect(next.currentPlayer).toBe(1);
    expect(next.pendingClaims).toBeNull();
    expect(next.players[1]!.passedHu).toEqual([]);
    expect(next.scoreEvents).toEqual([]);
    expect(next.players[0]!.discards).toEqual([RED]);
  });

  it('discardHuable=true：胡后不置 isOut、冻结手牌不收红中、来源弃牌移除、零和', () => {
    const rules = hzRules({ hongzhong: { discardHuable: true } });
    const s = hzSession({
      variant: 'xlch_hz',
      rules,
      hands: [H('5m9p中'), RED_WAIT, [], []],
    });
    const win = applyMahjongAction(s, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    expect(win.state).toBe('claim');
    expect(win.pendingClaims?.candidates).toEqual([1]);
    const done = applyMahjongAction(win, 1, { type: 'claim', claim: 'hu' }, () => 0);
    expect(done.players[1]!.isOut).toBe(false);
    expect(done.players[1]!.huHistory[0]!.tile).toEqual(RED);
    // 点炮胡不收红中（冻结手牌 = 原 13 张 + 下家轮转摸牌 1 张）
    expect(done.players[1]!.hand.some((x) => x.s === 4 && x.r === 1)).toBe(false);
    expect(done.players[1]!.hand).toHaveLength(14);
    expect(done.players[0]!.discards).toEqual([]);
    const hu = done.scoreEvents.find((e) => e.kind === 'hu');
    expect(hu?.kind === 'hu' ? hu.fromSeat : null).toBe(0);
  });

  it('discardHuable=true 真实窗口 pass：写 passedHu tile=31 并推进（非下家过水仍保留）', () => {
    const rules = hzRules({ hongzhong: { discardHuable: true } });
    const s = hzSession({
      variant: 'xlch_hz',
      rules,
      hands: [H('5m9p中'), [], RED_WAIT, []],
    });
    const win = applyMahjongAction(s, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    expect(win.state).toBe('claim');
    expect(win.pendingClaims?.candidates).toEqual([2]);
    const pass = applyMahjongAction(win, 2, { type: 'claim', claim: 'pass' }, () => 0);
    expect(pass.players[2]!.passedHu[0]!.tile).toBe(31);
    expect(pass.state).toBe('play');
    expect(pass.currentPlayer).toBe(1);
  });
});

describe('杠后补红中打出（gangShootSeq）与转移/退回', () => {
  it('discardHuable=false：杠后补红中弃牌不开窗口、不挂 gangShootSeq、无转移/退回', () => {
    let s = redGangFixture(DEFAULT_CHENGDU_HZ_RULES);
    s = applyMahjongAction(s, 0, { type: 'concealedGang', tile: t(1, 5) }, () => 0);
    expect(s.lastDraw).toMatchObject({ seat: 0, tile: RED, fromKong: true });
    const next = applyMahjongAction(s, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    expect(next.pendingClaims).toBeNull();
    expect(next.players[1]!.passedHu).toEqual([]);
    expect(next.scoreEvents.filter((e) => e.kind === 'gang')).toHaveLength(1);
    expect(next.scoreEvents.some((e) => e.kind === 'transfer' || e.kind === 'refund')).toBe(false);
  });

  it('discardHuable=true：挂 gangShootSeq；toEachWinner 转移杠分且胡 items 含杠上炮', () => {
    let s = redGangFixture(huableRules);
    s = applyMahjongAction(s, 0, { type: 'concealedGang', tile: t(1, 5) }, () => 0);
    const gang = s.scoreEvents.find((e) => e.kind === 'gang')!;
    const win = applyMahjongAction(s, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    expect(win.state).toBe('claim');
    expect(win.pendingClaims?.kind).toBe('claim');
    expect(win.pendingClaims?.gangShootSeq).toBe(gang.seq);
    expect(win.pendingClaims?.candidates).toEqual([1]);

    const done = applyMahjongAction(win, 1, { type: 'claim', claim: 'hu' }, () => 0);
    const transfer = done.scoreEvents.find((e) => e.kind === 'transfer' && e.ref === gang.seq);
    expect(transfer).toMatchObject({
      kind: 'transfer',
      fromSeat: 0,
      toSeat: 1,
      amount: 60,
      reason: 'gangShoot',
    });
    const hu = done.scoreEvents.find((e) => e.kind === 'hu');
    expect(hu?.kind === 'hu' ? hu.items.join('|') : '').toContain('杠上炮');
  });

  it('discardHuable=true + gangTransfer=none：退回原付款人（shootAfterGang）', () => {
    const rules = hzRules({
      hongzhong: { discardHuable: true },
      top: { gangTransfer: 'none' },
    });
    let s = redGangFixture(rules);
    s = applyMahjongAction(s, 0, { type: 'concealedGang', tile: t(1, 5) }, () => 0);
    const gang = s.scoreEvents.find((e) => e.kind === 'gang')!;
    const win = applyMahjongAction(s, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    const done = applyMahjongAction(win, 1, { type: 'claim', claim: 'hu' }, () => 0);
    const refund = done.scoreEvents.find((e) => e.kind === 'refund' && e.ref === gang.seq);
    expect(refund).toMatchObject({ kind: 'refund', reason: 'shootAfterGang', fromSeat: 0 });
    if (refund?.kind === 'refund') {
      expect(refund.toSeats.map((x) => x.amount)).toEqual([20, 20, 20]);
    }
    expect(done.scoreEvents.some((e) => e.kind === 'transfer')).toBe(false);
  });

  it('discardHuable=true + gangTransfer=split：双赢家均分杠分', () => {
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
    const gang = s.scoreEvents.find((e) => e.kind === 'gang')!;
    const win = applyMahjongAction(s, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    expect(win.pendingClaims?.candidates).toEqual([1, 2]);
    let after = applyMahjongAction(win, 1, { type: 'claim', claim: 'hu' }, () => 0);
    after = applyMahjongAction(after, 2, { type: 'claim', claim: 'hu' }, () => 0);
    const transfers = after.scoreEvents.filter(
      (e) => e.kind === 'transfer' && e.ref === gang.seq,
    );
    expect(transfers).toHaveLength(2);
    expect(transfers.map((e) => (e.kind === 'transfer' ? [e.toSeat, e.amount] : null))).toEqual([
      [1, 30],
      [2, 30],
    ]);
  });

  it('xlch_hz 杠后补红中 discardHuable=true：transfer + 胡后不退场/不收红中/来源弃牌移除', () => {
    let s = redGangFixture(huableRules, 'xlch_hz');
    s = applyMahjongAction(s, 0, { type: 'concealedGang', tile: t(1, 5) }, () => 0);
    const gang = s.scoreEvents.find((e) => e.kind === 'gang')!;
    const win = applyMahjongAction(s, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    expect(win.pendingClaims?.gangShootSeq).toBe(gang.seq);
    const done = applyMahjongAction(win, 1, { type: 'claim', claim: 'hu' }, () => 0);
    expect(done.players[1]!.isOut).toBe(false);
    expect(done.players[1]!.hand.some((x) => x.s === 4 && x.r === 1)).toBe(false);
    expect(done.players[0]!.discards).toEqual([]);
    expect(
      done.scoreEvents.some((e) => e.kind === 'transfer' && e.ref === gang.seq && e.toSeat === 1),
    ).toBe(true);
    expect(done.scoreEvents.some((e) => e.kind === 'hu' && e.fromSeat === 0)).toBe(true);
  });

  it('xlch_hz 杠后补红中 discardHuable=true + gangTransfer=none：refund(shootAfterGang)', () => {
    const rules = hzRules({
      hongzhong: { discardHuable: true },
      top: { gangTransfer: 'none' },
    });
    let s = redGangFixture(rules, 'xlch_hz');
    s = applyMahjongAction(s, 0, { type: 'concealedGang', tile: t(1, 5) }, () => 0);
    const gang = s.scoreEvents.find((e) => e.kind === 'gang')!;
    const win = applyMahjongAction(s, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    const done = applyMahjongAction(win, 1, { type: 'claim', claim: 'hu' }, () => 0);
    expect(
      done.scoreEvents.some(
        (e) => e.kind === 'refund' && e.ref === gang.seq && e.reason === 'shootAfterGang',
      ),
    ).toBe(true);
    expect(done.scoreEvents.some((e) => e.kind === 'transfer')).toBe(false);
    expect(done.players[1]!.isOut).toBe(false);
  });
});

describe('最后四张必胡与红中弃牌', () => {
  it('discardHuable=true：pass 被拒、timeoutMahjong 自动胡红中', () => {
    const s = hzSession({ rules: huableRules, hands: [H('5m9p中'), RED_WAIT, [], []] });
    s.wall = [t(2, 5), t(2, 6), t(2, 7), t(2, 8)];
    s.wallCount = 4;
    const win = applyMahjongAction(s, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    expect(win.state).toBe('claim');
    expect(() =>
      applyMahjongAction(win, 1, { type: 'claim', claim: 'pass' }, () => 0),
    ).toThrow(/能胡必胡/);
    const timed = timeoutMahjong(win, () => 0);
    expect(timed.players[1]!.isOut).toBe(true);
    expect(timed.players[1]!.huHistory[0]!.tile).toEqual(RED);
  });

  it('discardHuable=false：最后四张也不开红中窗口', () => {
    const s = hzSession({
      rules: DEFAULT_CHENGDU_HZ_RULES,
      hands: [H('5m9p中'), RED_WAIT, [], []],
    });
    s.wall = [t(2, 5), t(2, 6), t(2, 7), t(2, 8)];
    s.wallCount = 4;
    const next = applyMahjongAction(s, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    expect(next.pendingClaims).toBeNull();
    expect(next.players[1]!.isOut).toBe(false);
    expect(next.players[1]!.huHistory).toEqual([]);
    expect(next.scoreEvents).toEqual([]);
  });
});

describe('抢红中杠（meldable=true 基本路径）与 asWinningTile 真值', () => {
  function robKongSession(rules: MahjongRulesConfig): MahjongSession {
    return hzSession({
      rules,
      hands: [H('中123456789m'), RED_WAIT, [], []],
      melds: [[{ kind: 'peng', tiles: [RED, RED, RED], fromSeat: 1 }]],
    });
  }

  it('asWinningTile=true（discardHuable=false）可抢杠：杠不成立、无 gang 事件、副露仍 3 张 peng', () => {
    const rules = hzRules({ hongzhong: { meldable: true } });
    const s = robKongSession(rules);
    const win = applyMahjongAction(s, 0, { type: 'addedGang', tile: { ...RED } }, () => 0);
    expect(win.state).toBe('claim');
    expect(win.pendingClaims?.kind).toBe('rob');
    expect(win.pendingClaims?.discard).toEqual(RED);
    expect(win.pendingClaims?.candidates).toEqual([1]);
    expect(win.pendingClaims?.gangMeldIndex).toBe(0);

    const done = applyMahjongAction(win, 1, { type: 'claim', claim: 'hu' }, () => 0);
    expect(done.scoreEvents.some((e) => e.kind === 'gang')).toBe(false);
    expect(done.players[0]!.melds[0]!.kind).toBe('peng');
    expect(done.players[0]!.melds[0]!.tiles).toHaveLength(3);
    expect(done.players[0]!.hand.some((x) => x.s === 4 && x.r === 1)).toBe(false);
    expect(done.players[1]!.isOut).toBe(true);
    expect(done.players[1]!.huHistory[0]!.tile).toEqual(RED);
    const hu = done.scoreEvents.find((e) => e.kind === 'hu');
    expect(hu?.kind === 'hu' ? hu.items.join('|') : '').toContain('抢杠');
  });

  it('asWinningTile=false：无抢杠窗口，补杠成立 4 张 gang、产生 gang 事件并补牌', () => {
    const rules = hzRules({
      hongzhong: { meldable: true },
      wildcard: { asWinningTile: false },
    });
    const s = robKongSession(rules);
    const done = applyMahjongAction(s, 0, { type: 'addedGang', tile: { ...RED } }, () => 0);
    expect(done.pendingClaims).toBeNull();
    expect(done.players[0]!.melds[0]!.kind).toBe('gang');
    expect(done.players[0]!.melds[0]!.tiles).toHaveLength(4);
    const gang = done.scoreEvents.find((e) => e.kind === 'gang');
    expect(gang?.kind === 'gang' ? gang.gang : null).toBe('added');
    expect(done.lastDraw).toMatchObject({ seat: 0, fromKong: true });
    expect(done.state).toBe('play');
    expect(done.currentPlayer).toBe(0);
    expect(done.players[1]!.huHistory).toEqual([]);
  });
});

describe('asWinningTile=false 审计与无死锁', () => {
  it('自摸红中：默认可胡；asWinningTile=false 拒绝；lastFour 摸红中不自动胡', () => {
    const selfHand = H('123m456m789m111p5p中');
    const sOn = hzSession({
      rules: DEFAULT_CHENGDU_HZ_RULES,
      hands: [selfHand, [], [], []],
      lastDraw: { seat: 0, tile: { ...RED }, fromKong: false },
    });
    const hu = applyMahjongAction(sOn, 0, { type: 'selfDrawHu' }, () => 0);
    expect(hu.players[0]!.huHistory[0]!.tile).toEqual(RED);

    const rulesOff = hzRules({ wildcard: { asWinningTile: false } });
    const sOff = hzSession({
      rules: rulesOff,
      hands: [selfHand, [], [], []],
      lastDraw: { seat: 0, tile: { ...RED }, fromKong: false },
    });
    expect(() =>
      applyMahjongAction(sOff, 0, { type: 'selfDrawHu' }, () => 0),
    ).toThrow(/不能自摸胡/);

    // 最后四张摸红中：asWinningTile=false 不自动自摸胡
    const sDrawOff = hzSession({ rules: rulesOff, hands: [H('5m9p'), RED_WAIT, [], []] });
    sDrawOff.wall = [{ ...RED }, t(2, 5), t(2, 6), t(2, 7)];
    sDrawOff.wallCount = 4;
    const nextOff = applyMahjongAction(sDrawOff, 0, { type: 'discard', tile: t(0, 5) }, () => 0);
    expect(nextOff.state).toBe('play');
    expect(nextOff.currentPlayer).toBe(1);
    expect(nextOff.players[1]!.huHistory).toEqual([]);
    expect(nextOff.players[1]!.hand).toContainEqual(RED);

    // 正例：默认 asWinningTile=true 时 drawFor 最后四张自摸红中自动胡
    const sDrawOn = hzSession({
      rules: hzRules(),
      hands: [H('5m9p'), RED_WAIT, [], []],
    });
    sDrawOn.wall = [{ ...RED }, t(2, 5), t(2, 6), t(2, 7)];
    sDrawOn.wallCount = 4;
    const nextOn = applyMahjongAction(sDrawOn, 0, { type: 'discard', tile: t(0, 5) }, () => 0);
    expect(nextOn.players[1]!.huHistory).toHaveLength(1);
    expect(nextOn.players[1]!.huHistory[0]!.tile).toEqual(RED);
    expect(nextOn.players[1]!.huHistory[0]!.selfDraw).toBe(true);
  });

  it('红中听牌/点炮候选只看手牌红中数（4 红中不列；外部弃牌不影响）', () => {
    const redOnlyHand = H('1111m444m555m666m');
    expect(tileType(RED)).toBe(31);
    // 手牌 0 红中：红中作为候选（tingIncludesRedDragon 默认开）
    expect(tingTiles(redOnlyHand, [], 2, DEFAULT_CHENGDU_HZ_RULES)).toEqual([RED]);
    // 手牌 4 红中：红中不在候选（现有口径只数手牌）
    const fourRed = H('中中中中123456789m');
    expect(tingTiles(fourRed, [], 2, DEFAULT_CHENGDU_HZ_RULES).some((x) => x.s === 4)).toBe(false);
    // 手牌 1 红中：候选中仍列红中（不按外部可见张数扣减）。手牌 10 + 1 副露听红中成将
    const oneRed = H('123m456m789m中');
    const melds: MahjongMeldView[] = [{ kind: 'peng', tiles: H('555p'), fromSeat: 1 }];
    expect(tingTiles(oneRed, melds, 2, DEFAULT_CHENGDU_HZ_RULES).some((x) => x.s === 4)).toBe(true);
    const redMeld: MahjongMeldView[] = [
      { kind: 'peng', tiles: [{ ...RED }, { ...RED }, { ...RED }], fromSeat: 1 },
    ];
    expect(
      tingTiles(oneRed, redMeld, 2, DEFAULT_CHENGDU_HZ_RULES).some((x) => x.s === 4),
    ).toBe(true);
    // checkHu 点炮红中：默认 discardHuable=false 拒；discardHuable=true 可胡（只看手牌+红中）
    const s = hzSession({ rules: DEFAULT_CHENGDU_HZ_RULES, hands: [redOnlyHand, [], [], []] });
    s.players[1]!.discards = [{ ...RED }, { ...RED }];
    expect(checkHu(s, 0, RED, false).ok).toBe(false);
    const huable = hzSession({ rules: huableRules, hands: [redOnlyHand, [], [], []] });
    expect(checkHu(huable, 0, RED, false).ok).toBe(true);
  });

  it('自摸/操作 lastDraw.seat 必须等于当前座位（错 seat 不给自摸胡）', () => {
    const selfHand = H('123m456m789m111p5p中');
    const s = hzSession({
      rules: DEFAULT_CHENGDU_HZ_RULES,
      hands: [selfHand, [], [], []],
      lastDraw: { seat: 1, tile: { ...RED }, fromKong: false },
    });
    const auto = autoAction(s, 0);
    expect(auto.type).not.toBe('selfDrawHu');
    expect(auto.type).toBe('discard');
    expect(() =>
      applyMahjongAction(s, 0, { type: 'selfDrawHu' }, () => 0),
    ).toThrow(/没有刚摸到的牌/);
  });
});
