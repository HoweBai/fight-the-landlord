import { describe, expect, it, vi } from 'vitest';
import {
  applyMahjongAction,
  canGangFromDiscard,
  canPeng,
  checkHu,
  claimCandidates,
  createMahjongDeck,
  createMahjongSession,
  DEFAULT_CHENGDU_HZ_RULES,
  DEFAULT_CHENGDU_RULES,
  isTing,
  tingResult,
  type MahjongRulesConfig,
  type MahjongSession,
} from '@fight-the-landlord/shared';
import type { MahjongMeldView, MahjongVariant, Tile } from '@fight-the-landlord/protocol';
import { buildMahjongView } from '../src/games/mahjong/view';

vi.mock('@fight-the-landlord/shared', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@fight-the-landlord/shared')>();
  return {
    ...actual,
    tingResult: vi.fn(actual.tingResult),
    isTing: vi.fn(actual.isTing),
  };
});

const RED: Tile = { s: 4, r: 1 };
const t = (s: 0 | 1 | 2, r: number): Tile => ({ s, r });
const RED_WAIT = H('123m456m789m111p5p');
const RED_ONLY = H('1111m444m555m666m');
const READY = H('123m123m456m789m1p');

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
} = {}): MahjongRulesConfig {
  const base = DEFAULT_CHENGDU_HZ_RULES;
  const hz = base.hz!;
  return {
    ...base,
    hz: {
      hongzhong: { ...hz.hongzhong, ...(patch.hongzhong ?? {}) },
      wildcard: { ...hz.wildcard, ...(patch.wildcard ?? {}) },
      fan: { ...hz.fan },
      other: { ...hz.other, ...(patch.other ?? {}) },
    },
  };
}

function makeHzSession(
  rules: MahjongRulesConfig = DEFAULT_CHENGDU_HZ_RULES,
  hands: Tile[][] = [[], [], [], []],
  over: {
    variant?: MahjongVariant;
    currentPlayer?: number;
    melds?: MahjongMeldView[][];
    wall?: Tile[];
    lastDraw?: MahjongSession['lastDraw'];
  } = {},
): MahjongSession {
  const s = createMahjongSession({
    roomCode: 'S3V',
    baseScore: 10,
    players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isBot: false })),
    rules: DEFAULT_CHENGDU_RULES,
    random: () => 0,
    testWall: createMahjongDeck(),
  });
  s.variant = over.variant ?? 'xzdd_hz';
  s.rules = rules;
  s.players.forEach((p, i) => {
    p.hand = [...(hands[i] ?? [])];
    p.lackSuit = 2;
    p.exchangePick = [];
    p.melds = (over.melds?.[i] ?? []).map((m) => ({ ...m, tiles: m.tiles.map((x) => ({ ...x })) }));
    p.discards = [];
    p.passedHu = [];
    p.isOut = false;
    p.hu = null;
    p.huHistory = [];
  });
  s.state = 'play';
  s.currentPlayer = over.currentPlayer ?? 0;
  s.wall = over.wall ? [...over.wall] : createMahjongDeck().slice(52);
  s.wallCount = s.wall.length;
  s.lastDraw = over.lastDraw ?? null;
  s.lastDiscard = null;
  s.pendingClaims = null;
  s.scoreEvents = [];
  return s;
}

function openRedWindow(
  s: MahjongSession,
  candidates: number[],
  fromSeat = 0,
): void {
  s.state = 'claim';
  s.pendingClaims = {
    kind: 'claim',
    discard: { ...RED },
    fromSeat,
    candidates,
    responses: [],
    fanBySeat: {},
  };
}

describe('红中弃牌窗口 view.claimsForMe 与共享门控一致', () => {
  it('默认 discardHuable=false：真实红中弃牌不开窗口/不写 passedHu/视图无红中响应', () => {
    const s = makeHzSession(DEFAULT_CHENGDU_HZ_RULES, [
      H('5m9p中'),
      RED_WAIT,
      H('中中中123m456m789m'),
      [],
    ]);
    expect(checkHu(s, 1, RED, false).ok).toBe(false);
    expect(checkHu(s, 2, RED, false).ok).toBe(false);
    expect(canPeng(s, 2, RED)).toBe(false);
    expect(canGangFromDiscard(s, 2, RED)).toBe(false);

    const next = applyMahjongAction(s, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    expect(next.state).toBe('play');
    expect(next.currentPlayer).toBe(1);
    expect(next.pendingClaims).toBeNull();
    expect(next.players[1]!.passedHu).toEqual([]);
    expect(claimCandidates(next)).toEqual([]);
    expect(next.players[0]!.discards).toEqual([RED]);

    const v0 = buildMahjongView(next, 0);
    expect(v0.claimsForMe).toEqual([]);
    const v1 = buildMahjongView(next, 1);
    expect(v1.claimsForMe.every((o) => o.tile?.s !== 4)).toBe(true);
  });

  it('discardHuable=true：真实红中窗口 claimsForMe 含 hu/pass，无碰杠候选（discardMeldable=false）', () => {
    const rules = hzRules({ hongzhong: { discardHuable: true } });
    const s = makeHzSession(rules, [
      H('5m9p中'),
      RED_WAIT,
      H('中中中123m456m789m'),
      [],
    ]);
    expect(canPeng(s, 2, RED)).toBe(false);
    expect(canGangFromDiscard(s, 2, RED)).toBe(false);
    const win = applyMahjongAction(s, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    expect(win.state).toBe('claim');
    expect(win.pendingClaims?.candidates).toEqual([1]);
    expect(claimCandidates(win)).toEqual([1]);
    expect(checkHu(win, 1, RED, false).ok).toBe(true);

    const v1 = buildMahjongView(win, 1);
    const claims = v1.claimsForMe.map((o) => o.claim);
    expect(claims).toEqual(['hu', 'pass']);
    expect(v1.claimsForMe[0]).toMatchObject({ claim: 'hu', tile: RED });
    expect(typeof v1.claimsForMe[0]!.fan).toBe('number');
    expect(v1.claimsForMe.some((o) => o.claim === 'peng' || o.claim === 'gang')).toBe(false);
  });

  it('伪造默认红中窗口（candidates=[1]）⇒ 仅 pass；伪造 3 红中手牌 ⇒ 无 peng/gang', () => {
    const s = makeHzSession(DEFAULT_CHENGDU_HZ_RULES, [H('5m9p中'), RED_WAIT, [], []]);
    openRedWindow(s, [1]);
    expect(checkHu(s, 1, RED, false).ok).toBe(false);
    const v1 = buildMahjongView(s, 1);
    expect(v1.claimsForMe).toEqual([{ claim: 'pass' }]);

    const rules = hzRules({ hongzhong: { discardHuable: true } });
    const s2 = makeHzSession(rules, [H('5m9p中'), [], H('中中中123m456m789m'), []]);
    openRedWindow(s2, [2]);
    expect(canPeng(s2, 2, RED)).toBe(false);
    expect(canGangFromDiscard(s2, 2, RED)).toBe(false);
    const v2 = buildMahjongView(s2, 2);
    expect(v2.claimsForMe.some((o) => o.claim === 'peng' || o.claim === 'gang')).toBe(false);
    expect(v2.claimsForMe.some((o) => o.claim === 'pass')).toBe(true);
  });
});

describe('视图默认门控与抢红中杠候选', () => {
  it('meldable=true 红中碰 + 手牌红中：play 阶段 claimsForMe 含红中补杠；默认不含', () => {
    const melds: MahjongMeldView[] = [
      { kind: 'peng', tiles: [RED, RED, RED], fromSeat: 1 },
    ];
    const onRules = hzRules({ hongzhong: { meldable: true } });
    const on = makeHzSession(onRules, [H('中123456789m'), [], [], []], { melds: [melds] });
    const vOn = buildMahjongView(on, 0);
    expect(vOn.claimsForMe).toContainEqual({ claim: 'gang', tile: RED });

    const off = makeHzSession(DEFAULT_CHENGDU_HZ_RULES, [H('中123456789m'), [], [], []], {
      melds: [melds],
    });
    const vOff = buildMahjongView(off, 0);
    expect(vOff.claimsForMe.some((o) => o.claim === 'gang' && o.tile?.s === 4)).toBe(false);
  });

  it('真实 addedGang 开抢红中杠窗口：seat1 claimsForMe 含 hu/pass', () => {
    const rules = hzRules({ hongzhong: { meldable: true } });
    const s = makeHzSession(rules, [H('中123456789m'), RED_WAIT, [], []], {
      melds: [[{ kind: 'peng', tiles: [RED, RED, RED], fromSeat: 1 }]],
    });
    const win = applyMahjongAction(s, 0, { type: 'addedGang', tile: { ...RED } }, () => 0);
    expect(win.state).toBe('claim');
    expect(win.pendingClaims?.kind).toBe('rob');
    expect(win.pendingClaims?.candidates).toEqual([1]);
    const v1 = buildMahjongView(win, 1);
    expect(v1.claimsForMe.map((o) => o.claim)).toEqual(['hu', 'pass']);
    expect(v1.claimsForMe[0]).toMatchObject({ claim: 'hu', tile: RED });
  });

  it('普通数牌碰 + 手牌同牌仍显示补杠；红中暗杠按钮不出现', () => {
    const melds: MahjongMeldView[] = [
      { kind: 'peng', tiles: H('555m'), fromSeat: 1 },
    ];
    const s = makeHzSession(DEFAULT_CHENGDU_HZ_RULES, [H('5m123456789m'), [], [], []], {
      melds: [melds],
    });
    const v = buildMahjongView(s, 0);
    expect(v.claimsForMe).toContainEqual({ claim: 'gang', tile: t(0, 5) });

    const redFour = makeHzSession(DEFAULT_CHENGDU_HZ_RULES, [
      H('中中中中123456789m'),
      [],
      [],
      [],
    ]);
    const vRed = buildMahjongView(redFour, 0);
    expect(vRed.claimsForMe.some((o) => o.claim === 'gang' && o.tile?.s === 4)).toBe(false);
  });
});

describe('asWinningTile / tingIncludesRedDragon 视图端口同源', () => {
  it('只胡红中手牌：默认 tingTiles=[红中]/tingSeats 含该座；off 双向为空；外部弃牌红中不影响', () => {
    const on = makeHzSession(DEFAULT_CHENGDU_HZ_RULES, [RED_ONLY, [], [], []]);
    on.players[1]!.discards = [{ ...RED }, { ...RED }];
    const vOn = buildMahjongView(on, 0);
    expect(vOn.tingTiles).toEqual([RED]);
    expect(vOn.tingSeats).toContain(0);

    const noRed = makeHzSession(
      hzRules({ other: { tingIncludesRedDragon: false } }),
      [RED_ONLY, [], [], []],
    );
    const vNoRed = buildMahjongView(noRed, 0);
    expect(vNoRed.tingTiles).toEqual([]);
    expect(vNoRed.tingSeats).not.toContain(0);

    const noWinRed = makeHzSession(
      hzRules({ wildcard: { asWinningTile: false } }),
      [RED_ONLY, [], [], []],
    );
    const vNoWinRed = buildMahjongView(noWinRed, 0);
    expect(vNoWinRed.tingTiles).toEqual([]);
    expect(vNoWinRed.tingSeats).not.toContain(0);
  });

  it('自摸红中：默认 claimsForMe 含 hu；asWinningTile=false 不含', () => {
    const selfHand = H('123m456m789m111p5p中');
    const on = makeHzSession(DEFAULT_CHENGDU_HZ_RULES, [selfHand, [], [], []], {
      lastDraw: { seat: 0, tile: { ...RED }, fromKong: false },
    });
    const vOn = buildMahjongView(on, 0);
    expect(vOn.claimsForMe.some((o) => o.claim === 'hu' && o.tile?.s === 4)).toBe(true);

    const off = makeHzSession(
      hzRules({ wildcard: { asWinningTile: false } }),
      [selfHand, [], [], []],
      { lastDraw: { seat: 0, tile: { ...RED }, fromKong: false } },
    );
    const vOff = buildMahjongView(off, 0);
    expect(vOff.claimsForMe.some((o) => o.claim === 'hu')).toBe(false);
  });

  it('lastDraw.seat !== seat：视图不给出自摸红中胡按钮', () => {
    const selfHand = H('123m456m789m111p5p中');
    const s = makeHzSession(DEFAULT_CHENGDU_HZ_RULES, [selfHand, [], [], []], {
      lastDraw: { seat: 1, tile: { ...RED }, fromKong: false },
    });
    const v = buildMahjongView(s, 0);
    expect(v.claimsForMe.some((o) => o.claim === 'hu')).toBe(false);
  });

  it('手牌 1 红中 + 外部弃牌 2 红中 + 红中副露：红中仍在听牌候选（只数手牌）', () => {
    const oneRed = H('123m456m789m中');
    const s = makeHzSession(DEFAULT_CHENGDU_HZ_RULES, [oneRed, [], [], []], {
      melds: [[{ kind: 'peng', tiles: H('555p'), fromSeat: 1 }]],
    });
    s.players[1]!.discards = [{ ...RED }, { ...RED }];
    const v = buildMahjongView(s, 0);
    expect(v.tingTiles?.some((x) => x.s === 4)).toBe(true);
    expect(v.tingSeats).toContain(0);

    const sMeld = makeHzSession(DEFAULT_CHENGDU_HZ_RULES, [oneRed, [], [], []], {
      melds: [[{ kind: 'peng', tiles: [RED, RED, RED], fromSeat: 1 }]],
    });
    sMeld.players[1]!.discards = [{ ...RED }];
    const vMeld = buildMahjongView(sMeld, 0);
    expect(vMeld.tingTiles?.some((x) => x.s === 4)).toBe(true);
  });
});

describe('视图听牌缓存契约（version 键）与红中兜底弃牌', () => {
  it('同一 session 对象 version += 1 前后 spy tingResult 重算；四川/hz 不调用 isTing', () => {
    const mockedTing = vi.mocked(tingResult);
    const mockedIsTing = vi.mocked(isTing);
    const s = makeHzSession(DEFAULT_CHENGDU_HZ_RULES, [READY, [], [], []]);
    s.players[1]!.lackSuit = null;
    s.players[2]!.lackSuit = null;
    s.players[3]!.lackSuit = null;

    mockedTing.mockClear();
    mockedIsTing.mockClear();
    buildMahjongView(s, 0);
    expect(mockedTing).toHaveBeenCalledTimes(1);
    expect(mockedIsTing).toHaveBeenCalledTimes(0);
    buildMahjongView(s, 0);
    expect(mockedTing).toHaveBeenCalledTimes(1);
    expect(mockedIsTing).toHaveBeenCalledTimes(0);

    s.version += 1;
    mockedTing.mockClear();
    mockedIsTing.mockClear();
    buildMahjongView(s, 0);
    expect(mockedTing).toHaveBeenCalledTimes(1);
    expect(mockedIsTing).toHaveBeenCalledTimes(0);
  });

  it('applyMahjongAction 红中兜底弃牌：新 session version 增 1、视图反映新弃牌/手牌', () => {
    const rules = hzRules({ hongzhong: { discardable: false } });
    const s = makeHzSession(rules, [H('5m9p中'), [], [], []]);
    const before = s.version;
    const next = applyMahjongAction(s, 0, { type: 'discard', tile: t(0, 5) }, () => 0);
    expect(next).not.toBe(s);
    expect(next.version).toBe(before + 1);
    expect(next.players[0]!.discards).toEqual([t(0, 5)]);
    expect(next.players[0]!.hand).toEqual(H('9p中'));
    const v = buildMahjongView(next, 0);
    expect(v.version).toBe(next.version);
    expect(v.hand).toEqual(H('9p中'));
    expect(v.discards[0]).toEqual([t(0, 5)]);
  });
});
