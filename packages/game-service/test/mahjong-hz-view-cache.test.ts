import { describe, expect, it, vi } from 'vitest';
import {
  applyMahjongAction,
  createMahjongSession,
  DEFAULT_CHENGDU_HZ_RULES,
  DEFAULT_CHENGDU_RULES,
  isTing,
  tingResult,
  type MahjongSession,
  type MahjongRulesConfig,
} from '@fight-the-landlord/shared';
import type { MahjongRecordEnvelope, MahjongVariant, Tile } from '@fight-the-landlord/protocol';
import { createMahjongDeck } from '@fight-the-landlord/shared';
import { buildMahjongView } from '../src/games/mahjong/view';
import { buildMahjongRecord } from '../src/games/mahjong/record';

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

function withHzRules(patch: {
  other?: Partial<NonNullable<MahjongRulesConfig['hz']>['other']>;
}): MahjongRulesConfig {
  const base = DEFAULT_CHENGDU_HZ_RULES;
  const hz = base.hz!;
  return {
    ...base,
    hz: {
      hongzhong: { ...hz.hongzhong },
      wildcard: { ...hz.wildcard },
      fan: { ...hz.fan },
      other: { ...hz.other, ...(patch.other ?? {}) },
    },
  };
}

function makeHzSession(
  rules: MahjongRulesConfig = DEFAULT_CHENGDU_HZ_RULES,
  hands: Tile[][] = [[], [], [], []],
  over: { variant?: MahjongVariant; state?: MahjongSession['state']; currentPlayer?: number } = {},
): MahjongSession {
  const s = createMahjongSession({
    roomCode: 'HZV',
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
    p.melds = [];
    p.discards = [];
    p.passedHu = [];
    p.isOut = false;
    p.hu = null;
    p.huHistory = [];
  });
  s.state = over.state ?? 'play';
  s.currentPlayer = over.currentPlayer ?? 0;
  s.wall = createMahjongDeck().slice(52);
  s.wallCount = s.wall.length;
  s.lastDraw = null;
  s.lastDiscard = null;
  s.pendingClaims = null;
  return s;
}

const READY = H('123m123m456m789m1p');
const RED_ONLY = H('1111m444m555m666m');

describe('视图听牌缓存（版本 + 座位）', () => {
  it('同版本每座只算一次、isTing 不用于四川系、版本变更失效、返回拷贝', () => {
    const mockedTing = vi.mocked(tingResult);
    const mockedIsTing = vi.mocked(isTing);
    const expectedTiles = tingResult(READY, [], 2, DEFAULT_CHENGDU_HZ_RULES).tiles;
    mockedTing.mockClear();
    mockedIsTing.mockClear();

    const s = makeHzSession(DEFAULT_CHENGDU_HZ_RULES, [READY, READY, [], []]);
    s.players[2]!.lackSuit = null;
    s.players[3]!.lackSuit = null;

    const v0 = buildMahjongView(s, 0);
    expect(mockedTing).toHaveBeenCalledTimes(2);
    expect(mockedIsTing).toHaveBeenCalledTimes(0);
    expect(v0.tingSeats).toEqual([0, 1]);
    expect(v0.tingTiles).toEqual(expectedTiles);
    expect(v0.tingTiles!.length).toBeGreaterThan(0);

    // 同版本重复构建（含不同座位）不重算
    buildMahjongView(s, 0);
    buildMahjongView(s, 1);
    expect(mockedTing).toHaveBeenCalledTimes(2);
    expect(mockedIsTing).toHaveBeenCalledTimes(0);

    // 返回拷贝：改视图数组/牌对象不影响缓存
    const before = v0.tingTiles!.map((tile) => ({ ...tile }));
    (v0.tingTiles![0] as { r: number }).r = 99;
    v0.tingTiles!.push({ s: 1, r: 1 });
    v0.tingSeats!.push(3);
    const v0Again = buildMahjongView(s, 0);
    expect(v0Again.tingTiles).toEqual(before);
    expect(v0Again.tingSeats).toEqual([0, 1]);

    // version bump 失效重算
    mockedTing.mockClear();
    s.version += 1;
    buildMahjongView(s, 0);
    expect(mockedTing).toHaveBeenCalledTimes(2);
  });

  it('真实动作路径：applyMahjongAction bump version 后缓存失效重算', () => {
    const mockedTing = vi.mocked(tingResult);
    const s = makeHzSession(DEFAULT_CHENGDU_HZ_RULES, [READY, [], [], []]);
    s.players[1]!.lackSuit = null;
    s.players[2]!.lackSuit = null;
    s.players[3]!.lackSuit = null;
    buildMahjongView(s, 0);
    mockedTing.mockClear();

    const next = applyMahjongAction(
      s,
      0,
      { type: 'discard', tile: { ...READY[0]! } },
      () => 0,
    );
    expect(next).not.toBe(s);
    expect(next.version).toBe(s.version + 1);
    mockedTing.mockClear();
    const after = buildMahjongView(next, 0);
    expect(mockedTing).toHaveBeenCalledTimes(1);
    expect(after.version).toBe(next.version);
  });

  it('四端口 view.tingSeats 同源：只胡红中手牌受 tingIncludesRedDragon 控制', () => {
    const on = makeHzSession(DEFAULT_CHENGDU_HZ_RULES, [RED_ONLY, [], [], []]);
    const vOn = buildMahjongView(on, 0);
    expect(vOn.tingSeats).toContain(0);
    expect(vOn.tingTiles).toEqual([{ ...RED }]);

    const off = makeHzSession(
      withHzRules({ other: { tingIncludesRedDragon: false } }),
      [RED_ONLY, [], [], []],
    );
    const vOff = buildMahjongView(off, 0);
    expect(vOff.tingSeats).not.toContain(0);
    expect(vOff.tingTiles).toEqual([]);
  });
});

describe('红中视图 claimsForMe / revealedHands / record 同步', () => {
  it('无红中暗杠死按钮；伪造红中弃牌 claim 窗口仅返回过', () => {
    const hand = [RED, RED, RED, RED, ...H('123m456m789m')];
    const s = makeHzSession(DEFAULT_CHENGDU_HZ_RULES, [hand, [], [], []]);
    const view = buildMahjongView(s, 0);
    expect(view.claimsForMe.some((o) => o.claim === 'gang' && o.tile?.s === 4)).toBe(false);

    s.state = 'claim';
    s.pendingClaims = {
      kind: 'claim',
      discard: { ...RED },
      fromSeat: 1,
      candidates: [0],
      responses: [],
      fanBySeat: {},
    };
    const claimed = buildMahjongView(s, 0);
    expect(claimed.claimsForMe).toEqual([{ claim: 'pass' }]);

    // 伪造红中碰副露：默认 meldable=false 不显示红中补杠死按钮
    const forged = makeHzSession(DEFAULT_CHENGDU_HZ_RULES, [[RED, ...H('123456789m')], [], [], []]);
    forged.players[0]!.melds = [
      { kind: 'peng', tiles: [{ ...RED }, { ...RED }, { ...RED }], effectiveType: 31, wildcardCount: 0 },
    ];
    const forgedView = buildMahjongView(forged, 0);
    expect(forgedView.claimsForMe.some((o) => o.claim === 'gang' && o.tile?.s === 4)).toBe(false);
  });

  it('revealedHands 红中排末尾（xlch_hz）', () => {
    const s = makeHzSession(DEFAULT_CHENGDU_HZ_RULES, [[t(0, 1), { ...RED }, t(0, 2)], [], [], []], {
      variant: 'xlch_hz',
    });
    const p0 = s.players[0]!;
    const info = {
      seat: 0,
      fromSeat: null,
      tile: t(0, 1),
      fan: 1,
      multiplier: 1,
      items: ['平胡+1'],
      selfDraw: true,
    };
    p0.huHistory.push(info);
    p0.hu = info;
    const view = buildMahjongView(s, 0);
    expect(view.revealedHands[0]!.tiles.at(-1)!.s).toBe(4);
  });

  it('buildMahjongRecord：hz 34 位编码且保留 meld effectiveType/wildcardCount', () => {
    const s = makeHzSession(
      DEFAULT_CHENGDU_HZ_RULES,
      [[...H('123456789m55p')], [], [], []],
      { variant: 'xlch_hz' },
    );
    s.players[0]!.melds = [
      {
        kind: 'peng',
        tiles: [t(1, 5), t(1, 5), { ...RED }],
        effectiveType: 13,
        wildcardCount: 1,
        fromSeat: 1,
      },
    ];
    const record = buildMahjongRecord(s) as MahjongRecordEnvelope;
    expect(record.variant).toBe('xlch_hz');
    expect(record.seats[0]!.hand).toHaveLength(34);
    expect(record.seats[0]!.melds[0]).toMatchObject({
      kind: 'peng',
      effectiveType: 13,
      wildcardCount: 1,
    });
  });
});
