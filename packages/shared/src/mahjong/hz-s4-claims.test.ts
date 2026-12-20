import { describe, expect, it } from 'vitest';
import {
  ProtocolError,
  tileType,
  type MahjongMeldView,
  type MahjongRulesConfig,
  type MahjongVariant,
  type Tile,
} from '@fight-the-landlord/protocol';
import { createMahjongDeck } from './deck';
import { DEFAULT_CHENGDU_HZ_RULES, DEFAULT_CHENGDU_RULES } from './rules';
import { createMahjongSession, type MahjongSession } from './session';
import {
  makeAddedGang,
  makeConcealedGang,
  makeMeldedGang,
  makePeng,
} from './meld';
import { canGangFromDiscard, canPeng, checkHu, claimCandidates } from './claims';
import { applyMahjongAction } from './actions';
import { settleMahjong } from './settle';
import { huDecompositions } from './hu';
import { huWildcardOptionsOf } from './wildcard';
import { tingTiles } from './ting';
import { scoreBestHand } from './scoring';
import { EMPTY_HU_CONTEXT } from './features';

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
  fan?: Partial<NonNullable<MahjongRulesConfig['hz']>['fan']>;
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
      fan: { ...hz.fan, ...(patch.fan ?? {}) },
      other: { ...hz.other },
    },
  };
}

const useRules = () => hzRules({ wildcard: { useInClaims: true } });
const wildOpts = { wildcard: { ...RED } };

interface HzSessionOpts {
  rules?: MahjongRulesConfig;
  variant?: MahjongVariant;
  hands?: Tile[][];
  currentPlayer?: number;
  lacks?: Array<0 | 1 | 2 | null>;
  melds?: MahjongMeldView[][];
  wall?: Tile[];
  lastDraw?: MahjongSession['lastDraw'];
}

function hzSession(opts: HzSessionOpts = {}): MahjongSession {
  const s = createMahjongSession({
    roomCode: 'S4',
    baseScore: 10,
    players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isBot: false })),
    rules: DEFAULT_CHENGDU_RULES,
    random: () => 0,
    testWall: createMahjongDeck(),
  });
  s.variant = opts.variant ?? 'xzdd_hz';
  s.rules = opts.rules ?? useRules();
  s.players.forEach((p, i) => {
    p.hand = [...(opts.hands?.[i] ?? [])];
    p.lackSuit = opts.lacks?.[i] ?? 2;
    p.exchangePick = [];
    p.melds = (opts.melds?.[i] ?? []).map((m) => ({
      ...m,
      tiles: m.tiles.map((x) => ({ ...x })),
      ...(m.claimedTile ? { claimedTile: { ...m.claimedTile } } : {}),
    }));
    p.discards = [];
    p.passedHu = [];
    p.isOut = false;
    p.hu = null;
    p.huHistory = [];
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

describe('useInClaims 副露构造：天然优先消耗与字段', () => {
  it('makePeng：2天然（红中留手、普通副露）；1天然+1红；0天然+2红（红中排在天然前的夹具）', () => {
    const twoNat = makePeng([{ ...RED }, t(0, 5), t(0, 5)], t(0, 5), 1, wildOpts);
    expect(twoNat.hand).toEqual([RED]);
    expect(twoNat.meld).toEqual({
      kind: 'peng',
      tiles: [t(0, 5), t(0, 5), t(0, 5)],
      fromSeat: 1,
    });
    expect('effectiveType' in twoNat.meld).toBe(false);
    expect('wildcardCount' in twoNat.meld).toBe(false);
    expect('claimedTile' in twoNat.meld).toBe(false);

    const oneOne = makePeng([{ ...RED }, t(0, 5), t(1, 9)], t(0, 5), 1, wildOpts);
    expect(oneOne.hand).toEqual([t(1, 9)]);
    expect(oneOne.meld).toMatchObject({
      kind: 'peng',
      tiles: [t(0, 5), RED, t(0, 5)],
      fromSeat: 1,
      claimedTile: t(0, 5),
      effectiveType: tileType(t(0, 5)),
      wildcardCount: 1,
    });
    expect(oneOne.meld.claimedTile).not.toBe(oneOne.meld.tiles[2]);

    const zeroTwo = makePeng([{ ...RED }, { ...RED }, t(1, 9)], t(0, 5), 1, wildOpts);
    expect(zeroTwo.hand).toEqual([t(1, 9)]);
    expect(zeroTwo.meld).toMatchObject({
      kind: 'peng',
      tiles: [RED, RED, t(0, 5)],
      fromSeat: 1,
      claimedTile: t(0, 5),
      effectiveType: tileType(t(0, 5)),
      wildcardCount: 2,
    });
  });

  it('makePeng：目标红中不把其他牌当癞子；天然不足/未传 options 抛错', () => {
    const redTarget = makePeng([{ ...RED }, { ...RED }, t(0, 5)], RED, 1, wildOpts);
    expect(redTarget.hand).toEqual([t(0, 5)]);
    expect(redTarget.meld).toEqual({ kind: 'peng', tiles: [RED, RED, RED], fromSeat: 1 });
    expect(() => makePeng([RED, t(0, 5)], RED, 1, wildOpts)).toThrow(ProtocolError);

    expect(() => makePeng([t(0, 5), t(1, 9)], t(0, 5), 1, wildOpts)).toThrow(ProtocolError);
    expect(() => makePeng([RED, t(0, 5)], t(0, 5), 1)).toThrow(ProtocolError);
    const legacy = makePeng([t(0, 5), t(0, 5), RED], t(0, 5), 1);
    expect(legacy.meld).toEqual({ kind: 'peng', tiles: [t(0, 5), t(0, 5), t(0, 5)], fromSeat: 1 });
  });

  it('makeMeldedGang：3天然/2+1/1+2/0+3 与不足抛错', () => {
    const three = makeMeldedGang([RED, t(0, 5), t(0, 5), t(0, 5)], t(0, 5), 1, wildOpts);
    expect(three.hand).toEqual([RED]);
    expect(three.meld).toEqual({
      kind: 'gang',
      tiles: [t(0, 5), t(0, 5), t(0, 5), t(0, 5)],
      fromSeat: 1,
    });

    const twoOne = makeMeldedGang([RED, t(0, 5), t(0, 5), t(1, 9)], t(0, 5), 1, wildOpts);
    expect(twoOne.hand).toEqual([t(1, 9)]);
    expect(twoOne.meld).toMatchObject({
      kind: 'gang',
      tiles: [t(0, 5), t(0, 5), RED, t(0, 5)],
      wildcardCount: 1,
      effectiveType: tileType(t(0, 5)),
      claimedTile: t(0, 5),
    });

    const oneTwo = makeMeldedGang([RED, RED, t(0, 5)], t(0, 5), 1, wildOpts);
    expect(oneTwo.meld).toMatchObject({
      tiles: [t(0, 5), RED, RED, t(0, 5)],
      wildcardCount: 2,
    });
    expect(oneTwo.hand).toEqual([]);

    const zeroThree = makeMeldedGang([RED, RED, RED, t(1, 9)], t(0, 5), 1, wildOpts);
    expect(zeroThree.hand).toEqual([t(1, 9)]);
    expect(zeroThree.meld).toMatchObject({
      tiles: [RED, RED, RED, t(0, 5)],
      wildcardCount: 3,
      effectiveType: tileType(t(0, 5)),
    });

    const redTargetGang = makeMeldedGang([RED, RED, RED, t(0, 5)], RED, 1, wildOpts);
    expect(redTargetGang.hand).toEqual([t(0, 5)]);
    expect(redTargetGang.meld).toEqual({ kind: 'gang', tiles: [RED, RED, RED, RED], fromSeat: 1 });
    expect(() => makeMeldedGang([RED, RED, t(0, 5), t(0, 5)], RED, 1, wildOpts)).toThrow(ProtocolError);
    expect(() => makeMeldedGang([RED, t(0, 5)], t(0, 5), 1, wildOpts)).toThrow(ProtocolError);
    expect(() => makeMeldedGang([RED, t(0, 5), t(0, 5)], t(0, 5), 1)).toThrow(ProtocolError);
  });

  it('makeAddedGang：癞子碰用天然牌补杠保留字段/claimedTile；拒绝红中/错牌型/畸形', () => {
    const peng1 = makePeng([RED, t(0, 5), t(1, 9)], t(0, 5), 0, wildOpts).meld;
    const gang1 = makeAddedGang([t(0, 5), t(1, 8)], peng1, t(0, 5));
    expect(gang1.hand).toEqual([t(1, 8)]);
    expect(gang1.meld).toMatchObject({
      kind: 'gang',
      tiles: [t(0, 5), RED, t(0, 5), t(0, 5)],
      effectiveType: tileType(t(0, 5)),
      wildcardCount: 1,
      claimedTile: t(0, 5),
      fromSeat: 0,
    });
    expect(gang1.meld.claimedTile).not.toBe(peng1.claimedTile);

    const peng2 = makePeng([RED, RED, t(1, 9)], t(0, 5), 0, wildOpts).meld;
    expect(peng2.tiles[0]).toEqual(RED);
    const gang2 = makeAddedGang([t(0, 5)], peng2, t(0, 5));
    expect(gang2.meld).toMatchObject({
      kind: 'gang',
      tiles: [RED, RED, t(0, 5), t(0, 5)],
      effectiveType: tileType(t(0, 5)),
      wildcardCount: 2,
    });

    expect(() => makeAddedGang([RED], peng1, RED)).toThrow(/有效牌型/);
    expect(() => makeAddedGang([t(0, 6)], peng1, t(0, 6))).toThrow(/有效牌型/);
    const malformedAllRed: MahjongMeldView = {
      kind: 'peng',
      tiles: [RED, RED, RED],
      fromSeat: 0,
      effectiveType: tileType(t(0, 5)),
      wildcardCount: 3,
    };
    expect(() => makeAddedGang([t(0, 5)], malformedAllRed, t(0, 5))).toThrow(ProtocolError);
    const malformedCount: MahjongMeldView = {
      kind: 'peng',
      tiles: [t(0, 5), t(0, 5), t(0, 5)],
      fromSeat: 0,
      effectiveType: tileType(t(0, 5)),
      wildcardCount: 1,
    };
    expect(() => makeAddedGang([t(0, 5)], malformedCount, t(0, 5))).toThrow(ProtocolError);
    const badWc = { ...peng1, wildcardCount: 4 } as MahjongMeldView;
    expect(() => makeAddedGang([t(0, 5)], badWc, t(0, 5))).toThrow(ProtocolError);

    // 普通碰路径：错牌型 / 显式 effectiveType 不一致拒绝；匹配成功字段不变
    const plain: MahjongMeldView = { kind: 'peng', tiles: [t(0, 5), t(0, 5), t(0, 5)], fromSeat: 1 };
    expect(() => makeAddedGang([t(0, 6)], plain, t(0, 6))).toThrow(ProtocolError);
    const mismatch: MahjongMeldView = { ...plain, effectiveType: tileType(t(1, 1)) };
    expect(() => makeAddedGang([t(0, 5)], mismatch, t(0, 5))).toThrow(ProtocolError);
    const matched: MahjongMeldView = { ...plain, effectiveType: tileType(t(0, 5)) };
    const ok = makeAddedGang([t(0, 5)], matched, t(0, 5));
    expect(ok.meld).toEqual({
      kind: 'gang',
      tiles: [t(0, 5), t(0, 5), t(0, 5), t(0, 5)],
      fromSeat: 1,
      effectiveType: tileType(t(0, 5)),
    });
  });

  it('makeConcealedGang 不允许癞子补足（3 天然 + 红中抛错）', () => {
    expect(() =>
      makeConcealedGang([t(0, 5), t(0, 5), t(0, 5), RED], t(0, 5)),
    ).toThrow(ProtocolError);
    const an = makeConcealedGang([t(0, 5), t(0, 5), t(0, 5), t(0, 5)], t(0, 5));
    expect(an.meld).toEqual({ kind: 'angang', tiles: [t(0, 5), t(0, 5), t(0, 5), t(0, 5)] });
  });
});

describe('canPeng/canGangFromDiscard/claimCandidates：useInClaims 门控矩阵', () => {
  function pending(discard: Tile, fromSeat = 0) {
    return {
      kind: 'claim' as const,
      discard,
      fromSeat,
      candidates: [],
      responses: [],
      fanBySeat: {},
    };
  }

  it('useInClaims=true：天然+红中 >= need 组合；缺门/红中目标不借癞子', () => {
    const s0 = hzSession({ rules: useRules(), hands: [[], [RED, RED], [], []] });
    expect(canPeng(s0, 1, t(0, 5))).toBe(true);
    expect(canGangFromDiscard(s0, 1, t(0, 5))).toBe(false);

    const s3 = hzSession({ rules: useRules(), hands: [[], [RED, RED, RED], [], []] });
    expect(canPeng(s3, 1, t(0, 5))).toBe(true);
    expect(canGangFromDiscard(s3, 1, t(0, 5))).toBe(true);
    s3.state = 'claim';
    s3.pendingClaims = pending(t(0, 5));
    expect(claimCandidates(s3)).toContain(1);

    const s2n = hzSession({ rules: useRules(), hands: [[], [RED, t(0, 5), t(0, 5)], [], []] });
    expect(canPeng(s2n, 1, t(0, 5))).toBe(true);
    expect(canGangFromDiscard(s2n, 1, t(0, 5))).toBe(true);

    const s1 = hzSession({ rules: useRules(), hands: [[], [RED, t(0, 5)], [], []] });
    expect(canPeng(s1, 1, t(0, 5))).toBe(true);
    expect(canGangFromDiscard(s1, 1, t(0, 5))).toBe(false);

    const sShort = hzSession({ rules: useRules(), hands: [[], [RED], [], []] });
    expect(canPeng(sShort, 1, t(0, 5))).toBe(false);
    expect(canGangFromDiscard(sShort, 1, t(0, 5))).toBe(false);

    // 缺门牌（条=2）不可用癞子代位响应
    const sLack = hzSession({ rules: useRules(), hands: [[], [RED, RED, RED], [], []] });
    expect(canPeng(sLack, 1, t(2, 5))).toBe(false);
    expect(canGangFromDiscard(sLack, 1, t(2, 5))).toBe(false);

    // 红中弃牌：默认 discardMeldable=false → 不借 useInClaims
    expect(canPeng(sLack, 1, RED)).toBe(false);
    expect(canGangFromDiscard(sLack, 1, RED)).toBe(false);
    // 即使手中有其他牌，目标红中也只按天然红中数
    const sOneRed = hzSession({ rules: useRules(), hands: [[], [RED, t(0, 5)], [], []] });
    expect(canPeng(sOneRed, 1, RED)).toBe(false);
  });

  it('useInClaims=false：红中不计入碰/杠（天然 >= need 才 true）', () => {
    const rules = hzRules();
    const s = hzSession({ rules, hands: [[], [RED, RED, t(0, 5)], [], []] });
    expect(canPeng(s, 1, t(0, 5))).toBe(false);
    expect(canGangFromDiscard(s, 1, t(0, 5))).toBe(false);
    const s2 = hzSession({ rules, hands: [[], [t(0, 5), t(0, 5)], [], []] });
    expect(canPeng(s2, 1, t(0, 5))).toBe(true);
    expect(canGangFromDiscard(s2, 1, t(0, 5))).toBe(false);
    const s3 = hzSession({ rules, hands: [[], [t(0, 5), t(0, 5), t(0, 5)], [], []] });
    expect(canGangFromDiscard(s3, 1, t(0, 5))).toBe(true);
    const sRed = hzSession({ rules, hands: [[], [RED, RED, RED], [], []] });
    expect(canPeng(sRed, 1, RED)).toBe(false);
    const sc = hzSession({ rules, hands: [[], [RED, RED], [], []] });
    sc.state = 'claim';
    sc.pendingClaims = pending(t(0, 5));
    expect(claimCandidates(sc)).toEqual([]);
  });

  it('discardMeldable=true 时红中目标仍按天然红中数（S2 正向回归）', () => {
    const rules = hzRules({ hongzhong: { meldable: true, discardMeldable: true }, wildcard: { useInClaims: true } });
    const s = hzSession({ rules, hands: [[], [RED, RED, RED], [], []] });
    expect(canPeng(s, 1, RED)).toBe(true);
    expect(canGangFromDiscard(s, 1, RED)).toBe(true);
    const s1 = hzSession({ rules, hands: [[], [RED, t(0, 5)], [], []] });
    expect(canPeng(s1, 1, RED)).toBe(false);
  });
});

describe('动作流：claim peng/gang 构造与 useInClaims=false 拒绝', () => {
  it('discard 5m → 1天然+1红 peng：字段/手牌/转播；0天然+2红 peng', () => {
    const s = hzSession({ rules: useRules(), hands: [H('5m9p'), [RED, t(0, 5), t(1, 9)], [], []] });
    const win = applyMahjongAction(s, 0, { type: 'discard', tile: t(0, 5) }, () => 0);
    expect(win.state).toBe('claim');
    expect(win.pendingClaims?.candidates).toEqual([1]);
    const done = applyMahjongAction(win, 1, { type: 'claim', claim: 'peng' }, () => 0);
    expect(done.state).toBe('play');
    expect(done.currentPlayer).toBe(1);
    expect(done.players[1]!.hand).toEqual([t(1, 9)]);
    expect(done.players[1]!.melds[0]).toMatchObject({
      kind: 'peng',
      tiles: [t(0, 5), RED, t(0, 5)],
      fromSeat: 0,
      claimedTile: t(0, 5),
      effectiveType: tileType(t(0, 5)),
      wildcardCount: 1,
    });

    const s2 = hzSession({ rules: useRules(), hands: [H('5m9p'), [RED, RED], [], []] });
    const win2 = applyMahjongAction(s2, 0, { type: 'discard', tile: t(0, 5) }, () => 0);
    const done2 = applyMahjongAction(win2, 1, { type: 'claim', claim: 'peng' }, () => 0);
    expect(done2.players[1]!.hand).toEqual([]);
    expect(done2.players[1]!.melds[0]).toMatchObject({
      kind: 'peng',
      tiles: [RED, RED, t(0, 5)],
      wildcardCount: 2,
      effectiveType: tileType(t(0, 5)),
    });

    const sNat = hzSession({ rules: useRules(), hands: [H('5m9p'), [RED, t(0, 5), t(0, 5)], [], []] });
    const winNat = applyMahjongAction(sNat, 0, { type: 'discard', tile: t(0, 5) }, () => 0);
    const doneNat = applyMahjongAction(winNat, 1, { type: 'claim', claim: 'peng' }, () => 0);
    expect(doneNat.players[1]!.hand).toEqual([RED]);
    expect(doneNat.players[1]!.melds[0]).toEqual({
      kind: 'peng',
      tiles: [t(0, 5), t(0, 5), t(0, 5)],
      fromSeat: 0,
    });
  });

  it('discard 5m → 1天然+2红 / 0天然+3红 claim gang：字段/杠事件/补牌', () => {
    for (const hand of [
      [RED, RED, t(0, 5), t(1, 9)],
      [RED, RED, RED, t(1, 9)],
    ]) {
      const s = hzSession({ rules: useRules(), hands: [H('5m9p'), hand, [], []] });
      const win = applyMahjongAction(s, 0, { type: 'discard', tile: t(0, 5) }, () => 0);
      expect(win.pendingClaims?.candidates).toEqual([1]);
      const done = applyMahjongAction(win, 1, { type: 'claim', claim: 'gang' }, () => 0);
      expect(done.state).toBe('play');
      expect(done.currentPlayer).toBe(1);
      expect(done.lastDraw).toMatchObject({ seat: 1, fromKong: true });
      expect(done.players[1]!.melds[0]).toMatchObject({
        kind: 'gang',
        fromSeat: 0,
        effectiveType: tileType(t(0, 5)),
        claimedTile: t(0, 5),
      });
      expect(done.players[1]!.melds[0]!.tiles).toHaveLength(4);
      const gang = done.scoreEvents.find((e) => e.kind === 'gang');
      expect(gang).toMatchObject({ kind: 'gang', seat: 1, gang: 'melded', tile: t(0, 5) });
      expect(done.players[1]!.hand).toContainEqual(t(1, 9));
      expect(done.players[1]!.hand).toContainEqual(done.lastDraw!.tile);
    }
    const s3red = hzSession({ rules: useRules(), hands: [H('5m9p'), [RED, RED, RED, t(1, 9)], [], []] });
    const win3 = applyMahjongAction(s3red, 0, { type: 'discard', tile: t(0, 5) }, () => 0);
    const done3 = applyMahjongAction(win3, 1, { type: 'claim', claim: 'gang' }, () => 0);
    expect(done3.players[1]!.melds[0]).toMatchObject({
      kind: 'gang',
      tiles: [RED, RED, RED, t(0, 5)],
      wildcardCount: 3,
      effectiveType: tileType(t(0, 5)),
    });
  });

  it('useInClaims=false：伪造 claim peng/gang 报具体错误', () => {
    const s = hzSession({ rules: hzRules(), hands: [[], [RED, t(0, 5), t(1, 9)], [], []] });
    s.state = 'claim';
    s.pendingClaims = {
      kind: 'claim',
      discard: t(0, 5),
      fromSeat: 0,
      candidates: [1],
      responses: [],
      fanBySeat: {},
    };
    expect(() =>
      applyMahjongAction(s, 1, { type: 'claim', claim: 'peng' }, () => 0),
    ).toThrow(/不能碰这张牌/);
    expect(() =>
      applyMahjongAction(s, 1, { type: 'claim', claim: 'gang' }, () => 0),
    ).toThrow(/不能杠这张牌/);
  });
});

describe('癞子碰后补杠/抢杠与暗杠禁用', () => {
  function wildPeng5m(hand: Tile[] = [t(0, 5), t(1, 9)]): { meld: MahjongMeldView; hand: Tile[] } {
    const made = makePeng([RED, RED, t(1, 9)], t(0, 5), 0, wildOpts);
    expect(made.meld).toMatchObject({ wildcardCount: 2, effectiveType: tileType(t(0, 5)) });
    return { meld: made.meld, hand };
  }

  it('addedGang 用天然 X 补杠保留字段/claimedTile；缺天然牌抛「没有可补杠的牌」且不开窗口', () => {
    const { meld } = wildPeng5m();
    const s = hzSession({
      rules: useRules(),
      hands: [[], [t(0, 5), t(1, 9)], [], []],
      melds: [[], [meld], [], []],
      currentPlayer: 1,
    });
    const done = applyMahjongAction(s, 1, { type: 'addedGang', tile: t(0, 5) }, () => 0);
    expect(done.players[1]!.melds[0]).toMatchObject({
      kind: 'gang',
      tiles: [RED, RED, t(0, 5), t(0, 5)],
      effectiveType: tileType(t(0, 5)),
      wildcardCount: 2,
      claimedTile: t(0, 5),
    });
    expect(done.players[1]!.hand).not.toContainEqual(t(0, 5));
    const gang = done.scoreEvents.find((e) => e.kind === 'gang');
    expect(gang).toMatchObject({ kind: 'gang', seat: 1, gang: 'added', tile: t(0, 5) });

    const waiting5m = H('123m456m789p111p5m');
    const sNoNatural = hzSession({
      rules: useRules(),
      hands: [[], [RED, t(1, 9)], waiting5m, []],
      melds: [[], [meld], [], []],
      currentPlayer: 1,
    });
    expect(() =>
      applyMahjongAction(sNoNatural, 1, { type: 'addedGang', tile: t(0, 5) }, () => 0),
    ).toThrow(/没有可补杠的牌/);
    expect(sNoNatural.pendingClaims).toBeNull();
    expect(sNoNatural.players[1]!.melds[0]!.kind).toBe('peng');
  });

  it('癞子碰后 addedGang 天然 X 开抢杠窗口；抢杠胡成功杠不成立', () => {
    const { meld } = wildPeng5m();
    const waiting5m = H('123m456m789p111p5m');
    const s = hzSession({
      rules: useRules(),
      hands: [[], [t(0, 5), t(1, 9)], waiting5m, []],
      melds: [[], [meld], [], []],
      currentPlayer: 1,
    });
    const win = applyMahjongAction(s, 1, { type: 'addedGang', tile: t(0, 5) }, () => 0);
    expect(win.state).toBe('claim');
    expect(win.pendingClaims?.kind).toBe('rob');
    expect(win.pendingClaims?.discard).toEqual(t(0, 5));
    expect(win.pendingClaims?.candidates).toEqual([2]);
    const done = applyMahjongAction(win, 2, { type: 'claim', claim: 'hu' }, () => 0);
    expect(done.scoreEvents.some((e) => e.kind === 'gang')).toBe(false);
    expect(done.players[1]!.melds[0]!.kind).toBe('peng');
    expect(done.players[1]!.hand).toEqual([t(1, 9)]);
    expect(done.players[2]!.isOut).toBe(true);
    expect(done.players[2]!.huHistory[0]!.tile).toEqual(t(0, 5));
  });

  it('癞子碰后 addedGang 开抢杠窗口；无人抢杠（pass）则补杠成立保留字段', () => {
    const { meld } = wildPeng5m();
    const waiting5m = H('123m456m789p111p5m');
    const s = hzSession({
      rules: useRules(),
      hands: [[], [t(0, 5), t(1, 9)], waiting5m, []],
      melds: [[], [meld], [], []],
      currentPlayer: 1,
    });
    const win = applyMahjongAction(s, 1, { type: 'addedGang', tile: t(0, 5) }, () => 0);
    expect(win.pendingClaims?.kind).toBe('rob');
    const done = applyMahjongAction(win, 2, { type: 'claim', claim: 'pass' }, () => 0);
    expect(done.players[1]!.melds[0]).toMatchObject({
      kind: 'gang',
      wildcardCount: 2,
      effectiveType: tileType(t(0, 5)),
      claimedTile: t(0, 5),
    });
    expect(done.scoreEvents.some((e) => e.kind === 'gang' && e.gang === 'added')).toBe(true);
    expect(done.state).toBe('play');
    expect(done.currentPlayer).toBe(1);
  });

  it('concealedGang 不给 3 天然 + 红中 暗杠；4 天然正常', () => {
    const rules = useRules();
    const bad = hzSession({ rules, hands: [H('555m中123m123p789p5p'), [], [], []] });
    expect(() =>
      applyMahjongAction(bad, 0, { type: 'concealedGang', tile: t(0, 5) }, () => 0),
    ).toThrow(ProtocolError);
    const ok = hzSession({ rules, hands: [H('5555m123m123p789m'), [], [], []] });
    const next = applyMahjongAction(ok, 0, { type: 'concealedGang', tile: t(0, 5) }, () => 0);
    expect(next.players[0]!.melds[0]).toEqual({
      kind: 'angang',
      tiles: [t(0, 5), t(0, 5), t(0, 5), t(0, 5)],
    });
  });
});

describe('allowOverFour=false 与 useInClaims 边界：claims 不预拒绝，分解过滤', () => {
  it('canPeng 仍 true；wildPeng 致有效同型 >4 的分解 false 侧无/true 侧有', () => {
    const rulesOff = hzRules({
      wildcard: { useInClaims: true, allowOverFour: false },
    });
    const rulesOn = hzRules({ wildcard: { useInClaims: true, allowOverFour: true } });
    const s = hzSession({ rules: rulesOff, hands: [[], [RED, RED], [], []] });
    expect(canPeng(s, 1, t(0, 5))).toBe(true);

    const wildMeld = makePeng([RED, t(1, 5), t(1, 9)], t(1, 5), 0, wildOpts).meld;
    expect(wildMeld).toMatchObject({
      effectiveType: tileType(t(1, 5)),
      wildcardCount: 1,
    });
    const hand11 = H('55p123m456m789m');
    const optsOff = huWildcardOptionsOf(rulesOff)!;
    const optsOn = huWildcardOptionsOf(rulesOn)!;
    expect(huDecompositions(hand11, [wildMeld], 2, optsOff)).toEqual([]);
    expect(huDecompositions(hand11, [wildMeld], 2, optsOn).length).toBeGreaterThan(0);
  });
});

describe('联动：ting/checkHu/score 与深拷贝', () => {
  it('癞子碰后 tingTiles/checkHu 按有效牌型；score effectivePatterns 双向', () => {
    const wildPeng5m = makePeng([RED, t(0, 5), t(1, 9)], t(0, 5), 0, wildOpts).meld;
    const waitHand = H('123m456m789m5p');
    const rules = hzRules();
    expect(tingTiles(waitHand, [wildPeng5m], 2, rules)).toContainEqual(t(1, 5));
    const s = hzSession({ rules, hands: [[], waitHand, [], []], melds: [[], [wildPeng5m], [], []] });
    expect(checkHu(s, 1, t(1, 5), false).ok).toBe(true);

    const hand14 = H('111m222m333m44m');
    const on = scoreBestHand({
      hand: hand14,
      melds: [wildPeng5m],
      lackSuit: 2,
      winningTile: t(0, 4),
      context: EMPTY_HU_CONTEXT,
      rules,
    });
    expect(on.items.join('|')).toContain('清对');
    const off = scoreBestHand({
      hand: hand14,
      melds: [wildPeng5m],
      lackSuit: 2,
      winningTile: t(0, 4),
      context: EMPTY_HU_CONTEXT,
      rules: hzRules({ fan: { effectivePatterns: false } }),
    });
    expect(off.items.join('|')).not.toContain('清对');
    expect(off.items.join('|')).not.toContain('清一色');
    expect(off.items.join('|')).not.toContain('对对胡');
  });

  it('cloneSession 与 settle.meldsBySeat 深拷贝 claimedTile', () => {
    const wild = makePeng([RED, t(0, 5), t(1, 9)], t(0, 5), 0, wildOpts).meld;
    const s = hzSession({
      rules: useRules(),
      hands: [H('5m9p'), [], [], []],
      melds: [[wild], [], [], []],
    });
    const next = applyMahjongAction(s, 0, { type: 'discard', tile: t(0, 5) }, () => 0);
    const src = s.players[0]!.melds[0]!.claimedTile!;
    const cloned = next.players[0]!.melds[0]!.claimedTile!;
    expect(cloned).toEqual(src);
    expect(cloned).not.toBe(src);
    cloned.r = 9;
    expect(s.players[0]!.melds[0]!.claimedTile!.r).toBe(5);

    const ended = hzSession({ rules: useRules(), hands: [[], [], [], []], melds: [[wild], [], [], []] });
    ended.state = 'ended';
    ended.endReason = 'threeWinners';
    const result = settleMahjong(ended);
    const settled = result.meldsBySeat![0]!.melds[0]!.claimedTile!;
    expect(settled).toEqual(t(0, 5));
    expect(settled).not.toBe(ended.players[0]!.melds[0]!.claimedTile);
    settled.r = 9;
    expect(ended.players[0]!.melds[0]!.claimedTile!.r).toBe(5);
  });
});
