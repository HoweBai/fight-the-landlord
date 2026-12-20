import { describe, expect, it } from 'vitest';
import {
  applyMahjongAction,
  canGangFromDiscard,
  canPeng,
  claimCandidates,
  createMahjongDeck,
  createMahjongSession,
  DEFAULT_CHENGDU_HZ_RULES,
  DEFAULT_CHENGDU_RULES,
  makePeng,
  type MahjongRulesConfig,
  type MahjongSession,
} from '@fight-the-landlord/shared';
import {
  validateOutbound,
  type MahjongMeldView,
  type MahjongRecordEnvelope,
  type MahjongVariant,
  type Tile,
} from '@fight-the-landlord/protocol';
import { buildMahjongView } from '../src/games/mahjong/view';
import { buildMahjongRecord } from '../src/games/mahjong/record';

const RED: Tile = { s: 4, r: 1 };
const t = (s: 0 | 1 | 2, r: number): Tile => ({ s, r });
const useRules = (patch: { meldable?: boolean } = {}): MahjongRulesConfig => {
  const base = DEFAULT_CHENGDU_HZ_RULES;
  const hz = base.hz!;
  return {
    ...base,
    hz: {
      hongzhong: { ...hz.hongzhong, ...(patch.meldable === undefined ? {} : { meldable: patch.meldable }) },
      wildcard: { ...hz.wildcard, useInClaims: true },
      fan: { ...hz.fan },
      other: { ...hz.other },
    },
  };
};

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

function makeSession(opts: {
  rules?: MahjongRulesConfig;
  variant?: MahjongVariant;
  hands?: Tile[][];
  melds?: MahjongMeldView[][];
  currentPlayer?: number;
} = {}): MahjongSession {
  const s = createMahjongSession({
    roomCode: 'S4V',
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
    p.lackSuit = 2;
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
  s.wall = createMahjongDeck().slice(52);
  s.wallCount = s.wall.length;
  s.lastDraw = null;
  s.lastDiscard = null;
  s.pendingClaims = null;
  s.scoreEvents = [];
  return s;
}

const wildOpts = { wildcard: { ...RED } };

describe('S4 视图 claimsForMe：useInClaims 碰/直杠候选', () => {
  it('真实红中弃牌窗口：1天然+2红 含 gang+peng；0天然+2红 仅 peng；与共享门控一致', () => {
    const s1 = makeSession({
      rules: useRules(),
      hands: [H('5m9p'), [RED, RED, t(0, 5)], [], []],
    });
    expect(canPeng(s1, 1, t(0, 5))).toBe(true);
    expect(canGangFromDiscard(s1, 1, t(0, 5))).toBe(true);
    const win1 = applyMahjongAction(s1, 0, { type: 'discard', tile: t(0, 5) }, () => 0);
    expect(win1.pendingClaims?.candidates).toEqual([1]);
    expect(claimCandidates(win1)).toEqual([1]);
    const v1 = buildMahjongView(win1, 1);
    expect(v1.claimsForMe.map((o) => o.claim)).toEqual(['gang', 'peng', 'pass']);
    expect(v1.claimsForMe.find((o) => o.claim === 'peng')?.tile).toEqual(t(0, 5));
    expect(v1.claimsForMe.find((o) => o.claim === 'gang')?.tile).toEqual(t(0, 5));

    const s2 = makeSession({
      rules: useRules(),
      hands: [H('5m9p'), [RED, RED, t(1, 9)], [], []],
    });
    expect(canPeng(s2, 1, t(0, 5))).toBe(true);
    expect(canGangFromDiscard(s2, 1, t(0, 5))).toBe(false);
    const win2 = applyMahjongAction(s2, 0, { type: 'discard', tile: t(0, 5) }, () => 0);
    const v2 = buildMahjongView(win2, 1);
    expect(v2.claimsForMe.map((o) => o.claim)).toEqual(['peng', 'pass']);
  });

  it('useInClaims=false / 缺门目标：视图无碰/杠候选', () => {
    const s = makeSession({
      rules: { ...useRules(), hz: { ...DEFAULT_CHENGDU_HZ_RULES.hz!, wildcard: { ...DEFAULT_CHENGDU_HZ_RULES.hz!.wildcard, useInClaims: false } } },
      hands: [H('5m9p'), [RED, RED], [], []],
    });
    const win = applyMahjongAction(s, 0, { type: 'discard', tile: t(0, 5) }, () => 0);
    expect(win.pendingClaims).toBeNull();

    const forged = makeSession({
      rules: { ...useRules(), hz: { ...DEFAULT_CHENGDU_HZ_RULES.hz!, wildcard: { ...DEFAULT_CHENGDU_HZ_RULES.hz!.wildcard, useInClaims: false } } },
      hands: [[], [RED, RED], [], []],
    });
    forged.state = 'claim';
    forged.pendingClaims = {
      kind: 'claim',
      discard: t(0, 5),
      fromSeat: 0,
      candidates: [1],
      responses: [],
      fanBySeat: {},
    };
    const v = buildMahjongView(forged, 1);
    expect(v.claimsForMe.some((o) => o.claim === 'peng' || o.claim === 'gang')).toBe(false);

    const lack = makeSession({
      rules: useRules(),
      hands: [[], [RED, RED, RED], [], []],
    });
    lack.state = 'claim';
    lack.pendingClaims = {
      kind: 'claim',
      discard: t(2, 5),
      fromSeat: 0,
      candidates: [1],
      responses: [],
      fanBySeat: {},
    };
    const vLack = buildMahjongView(lack, 1);
    expect(vLack.claimsForMe.some((o) => o.claim === 'peng' || o.claim === 'gang')).toBe(false);
  });
});

describe('S4 视图 play 补杠候选：按有效牌型最新且去重', () => {
  it('wc=2 癞子碰（tiles[0]=红中）候选天然 X；手仅红中无候选；wc=1 同', () => {
    const meld2: MahjongMeldView = {
      kind: 'peng',
      tiles: [RED, RED, t(0, 5)],
      fromSeat: 1,
      claimedTile: t(0, 5),
      effectiveType: 4,
      wildcardCount: 2,
    };
    const s = makeSession({
      rules: useRules(),
      hands: [H('5m123456789m'), [], [], []],
      melds: [[meld2], [], [], []],
    });
    const v = buildMahjongView(s, 0);
    expect(v.claimsForMe).toContainEqual({ claim: 'gang', tile: t(0, 5) });
    expect(v.claimsForMe.some((o) => o.claim === 'gang' && o.tile?.s === 4)).toBe(false);

    const noNatural = makeSession({
      rules: useRules(),
      hands: [H('中1234m6789m123p'), [], [], []],
      melds: [[meld2], [], [], []],
    });
    const vNo = buildMahjongView(noNatural, 0);
    expect(vNo.claimsForMe.some((o) => o.claim === 'gang' && o.tile?.r === 5 && o.tile?.s === 0)).toBe(false);

    const meld1 = makePeng([RED, t(0, 5), t(1, 9)], t(0, 5), 1, wildOpts).meld;
    const s1 = makeSession({
      rules: useRules(),
      hands: [H('5m123456789m'), [], [], []],
      melds: [[meld1], [], [], []],
    });
    expect(buildMahjongView(s1, 0).claimsForMe).toContainEqual({ claim: 'gang', tile: t(0, 5) });
  });

  it('同座两组同型癞子碰只出 1 个候选；红中字牌碰受 meldable 门控；普通 xzdd 仍出补杠', () => {
    const meldA: MahjongMeldView = {
      kind: 'peng',
      tiles: [RED, RED, t(0, 5)],
      fromSeat: 1,
      claimedTile: t(0, 5),
      effectiveType: 4,
      wildcardCount: 2,
    };
    const meldB: MahjongMeldView = { ...meldA, fromSeat: 2, claimedTile: t(0, 5) };
    const dup = makeSession({
      rules: useRules(),
      hands: [H('5m123456789m'), [], [], []],
      melds: [[meldA, meldB], [], [], []],
    });
    const vDup = buildMahjongView(dup, 0);
    const gang5m = vDup.claimsForMe.filter((o) => o.claim === 'gang' && o.tile?.s === 0 && o.tile?.r === 5);
    expect(gang5m).toHaveLength(1);

    const redPeng: MahjongMeldView = {
      kind: 'peng',
      tiles: [RED, RED, RED],
      fromSeat: 1,
      effectiveType: 31,
      wildcardCount: 0,
    };
    const off = makeSession({
      rules: useRules({ meldable: false }),
      hands: [H('中123456789m'), [], [], []],
      melds: [[redPeng], [], [], []],
    });
    expect(buildMahjongView(off, 0).claimsForMe.some((o) => o.claim === 'gang' && o.tile?.s === 4)).toBe(false);
    const on = makeSession({
      rules: useRules({ meldable: true }),
      hands: [H('中123456789m'), [], [], []],
      melds: [[redPeng], [], [], []],
    });
    expect(buildMahjongView(on, 0).claimsForMe).toContainEqual({ claim: 'gang', tile: RED });

    const normal = makeSession({
      variant: 'xzdd',
      rules: DEFAULT_CHENGDU_RULES,
      hands: [H('5m123456789m'), [], [], []],
      melds: [[{ kind: 'peng', tiles: [t(0, 5), t(0, 5), t(0, 5)], fromSeat: 1 }], [], [], []],
    });
    expect(buildMahjongView(normal, 0).claimsForMe).toContainEqual({ claim: 'gang', tile: t(0, 5) });

    // 3 天然 + 红中：不出现 5m 暗杠候选（癞子不能暗杠）
    const noAngang = makeSession({
      rules: useRules(),
      hands: [H('555m中123m123p789p5p'), [], [], []],
    });
    expect(
      buildMahjongView(noAngang, 0).claimsForMe.some(
        (o) => o.claim === 'gang' && o.tile?.s === 0 && o.tile?.r === 5,
      ),
    ).toBe(false);
  });
});

describe('S4 视图/记录字段与出站校验、claimedTile 深拷贝', () => {
  it('真实癞子碰：view.melds 保留字段且 claimedTile 为副本；hz 视图通过 validateOutbound；普通变体无字段', () => {
    const s = makeSession({
      rules: useRules(),
      hands: [H('5m9p'), [RED, t(0, 5), t(1, 9)], [], []],
    });
    const win = applyMahjongAction(s, 0, { type: 'discard', tile: t(0, 5) }, () => 0);
    const done = applyMahjongAction(win, 1, { type: 'claim', claim: 'peng' }, () => 0);
    const v = buildMahjongView(done, 1);
    expect(v.melds[1]![0]).toMatchObject({
      kind: 'peng',
      tiles: [t(0, 5), RED, t(0, 5)],
      claimedTile: t(0, 5),
      effectiveType: 4,
      wildcardCount: 1,
    });
    const viewClaimed = v.melds[1]![0]!.claimedTile!;
    const sessionClaimed = done.players[1]!.melds[0]!.claimedTile!;
    expect(viewClaimed).toEqual(sessionClaimed);
    expect(viewClaimed).not.toBe(sessionClaimed);
    viewClaimed.r = 9;
    expect(done.players[1]!.melds[0]!.claimedTile!.r).toBe(5);

    expect(() =>
      validateOutbound({ type: 'game.state_update', version: v.version, payload: v }),
    ).not.toThrow();

    const normal = makeSession({
      variant: 'xzdd',
      rules: DEFAULT_CHENGDU_RULES,
      hands: [[], [], [], []],
      melds: [[{ kind: 'peng', tiles: [t(0, 5), t(0, 5), t(0, 5)], fromSeat: 1 }], [], [], []],
    });
    const vn = buildMahjongView(normal, 0);
    expect('effectiveType' in vn.melds[0]![0]!).toBe(false);
    expect('wildcardCount' in vn.melds[0]![0]!).toBe(false);
  });

  it('buildMahjongRecord 保留字段与 claimedTile 深拷贝、34 位编码', () => {
    const meld = makePeng([RED, t(0, 5), t(1, 9)], t(0, 5), 1, wildOpts).meld;
    const s = makeSession({
      rules: useRules(),
      hands: [H('123m456m789m55p'), [], [], []],
      melds: [[meld], [], [], []],
    });
    // 初始手牌补足 13 张以走记录编码
    s.initialHands = s.initialHands ?? s.players.map((p) => [...p.hand]);
    const record = buildMahjongRecord(s) as MahjongRecordEnvelope;
    expect(record.variant).toBe('xzdd_hz');
    expect(record.seats[0]!.hand).toHaveLength(34);
    expect(record.seats[0]!.melds[0]).toMatchObject({
      kind: 'peng',
      tiles: [t(0, 5), RED, t(0, 5)],
      claimedTile: t(0, 5),
      effectiveType: 4,
      wildcardCount: 1,
    });
    const recClaimed = record.seats[0]!.melds[0]!.claimedTile!;
    expect(recClaimed).not.toBe(s.players[0]!.melds[0]!.claimedTile);
    recClaimed.r = 9;
    expect(s.players[0]!.melds[0]!.claimedTile!.r).toBe(5);
  });
});
