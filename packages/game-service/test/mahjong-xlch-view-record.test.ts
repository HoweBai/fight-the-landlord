/**
 * T8（血流成河 S1）：game-service 麻将视图与记录信封。
 *
 * 覆盖 view 四个面 + record + robot features：
 * - `CreateGameInput.variant` 透传、视图 `variant`；
 * - `lastDrawTile` 只进 play 当前行动者本人视图（信息边界 D21）；
 * - `huInfos` = 每座 `huHistory` 全量（by-seat 分块）；旧会话缺字段回落 `hu`；
 * - `revealedHands`：xlch 已胡即亮；xzdd 保持 `isOut && isHued`；
 * - xlch 已胡者：`tingSeats`/本人 `ting` 跳过；claim 只胡/过；play 分支过滤暗杠、保留弯杠；
 * - 记录信封 `variant`、座位 `huHistory`（副本）/`hu`/`fan`/`multiplier` 最后一条；
 * - `resultSummary.endReason`/`liuju`/`huazhuSeats` 取 `settleMahjong` 结果；
 * - 机器人特征带 `variant`。
 */
import { describe, expect, it } from 'vitest';
import {
  createMahjongDeck,
  createMahjongSession,
  DEFAULT_CHENGDU_RULES,
  finishMahjong,
  settleMahjong,
  type MahjongSession,
} from '@fight-the-landlord/shared';
import {
  sortTiles,
  validateOutbound,
  type MahjongHuInfo,
  type MahjongMeldView,
  type MahjongPlayerView,
  type MahjongRecordEnvelope,
  type MahjongRobotFeatures,
  type Tile,
} from '@fight-the-landlord/protocol';
import { MahjongRuntime } from '../src/games/mahjong/runtime';

const runtime = new MahjongRuntime();
const ctx = (seat: number) => ({
  now: Date.now(),
  random: () => 0,
  governance: { normal: 1500, accel: 1000, trustee: 400, after: 3 },
  actorSeat: seat,
});

const t = (s: 0 | 1 | 2, r: number): Tile => ({ s, r });
const ranks = (s: 0 | 1 | 2, rs: number[]): Tile[] => rs.map((r) => t(s, r));
/** 听牌：万 123123 456789 + 筒 1（单吊筒 1）。 */
const READY: Tile[] = [...ranks(0, [1, 2, 3, 1, 2, 3, 4, 5, 6, 7, 8, 9]), t(1, 1)];
/** 未听非花猪：万 111/444/777 + 筒 1/4/7/9。 */
const NOT_READY: Tile[] = [
  ...ranks(0, [1, 1, 1, 4, 4, 4, 7, 7, 7]),
  t(1, 1),
  t(1, 4),
  t(1, 7),
  t(1, 9),
];
const LACK = 2 as const;

function huInfo(seat: number, fan = 1): MahjongHuInfo {
  return {
    seat,
    fromSeat: null,
    tile: t(0, 1),
    fan,
    multiplier: 2 ** Math.max(0, fan - 1),
    items: [`番${fan}`],
    selfDraw: true,
  };
}

function create(variant?: 'xzdd' | 'xlch'): MahjongSession {
  return runtime.create({
    roomCode: 'MJX',
    gameType: 'mahjong',
    playerCount: 4,
    baseScore: 10,
    players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isRobot: false })),
    rules: DEFAULT_CHENGDU_RULES,
    random: () => 0,
    testTiles: createMahjongDeck(),
    ...(variant === undefined ? {} : { variant }),
  });
}

function advanceToPlay(variant?: 'xzdd' | 'xlch'): MahjongSession {
  let s = create(variant);
  for (const seat of [0, 1, 2, 3]) {
    s = runtime.applyAction(s, runtime.autoAction(s, seat), ctx(seat)).session;
  }
  for (const seat of [0, 1, 2, 3]) {
    s = runtime.applyAction(s, runtime.autoAction(s, seat), ctx(seat)).session;
  }
  return s;
}

interface EndedFixture {
  variant: 'xzdd' | 'xlch';
  hands: [Tile[], Tile[], Tile[], Tile[]];
  /** 每座写 huHistory + hu 镜像（同一座位可多次 ⇒ 多次胡）。 */
  hued?: Array<{ seat: number; fan: number }>;
  melds?: MahjongMeldView[][];
  endReason: 'threeWinners' | 'wallEmpty' | 'wallEmptyWithHu';
}

function ended(fx: EndedFixture): MahjongSession {
  const s = createMahjongSession({
    roomCode: 'MJREC',
    baseScore: 10,
    players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isBot: false })),
    rules: DEFAULT_CHENGDU_RULES,
    random: () => 0,
    testWall: createMahjongDeck(),
    variant: fx.variant,
  });
  s.players.forEach((p, i) => {
    p.hand = [...fx.hands[i]!];
    p.lackSuit = LACK;
    p.exchangePick = [];
    p.discards = [];
    p.melds = fx.melds?.[i]?.map((m) => ({ ...m, tiles: [...m.tiles] })) ?? [];
  });
  for (const h of fx.hued ?? []) {
    const info = huInfo(h.seat, h.fan);
    const p = s.players[h.seat]!;
    p.huHistory.push(info);
    p.hu = info;
    // xzdd：胡即退场（xlch 胡后仍 `isOut=false`）。与 settle.test.ts 夹具同口径。
    if (fx.variant === 'xzdd') p.isOut = true;
  }
  s.wall = [];
  s.wallCount = 0;
  s.state = 'ended';
  s.endReason = fx.endReason;
  return finishMahjong(s, Date.now());
}

const viewOf = (s: MahjongSession, seat: number) => runtime.buildView(s, seat) as MahjongPlayerView;

describe('T8 variant 透传与视图字段', () => {
  it('CreateGameInput.variant 透传：缺省 xzdd；xlch 进会话与视图', () => {
    const def = create();
    expect(def.variant).toBe('xzdd');
    expect(viewOf(def, 0).variant).toBe('xzdd');
    const xl = create('xlch');
    expect(xl.variant).toBe('xlch');
    expect(viewOf(xl, 0).variant).toBe('xlch');
  });

  it('lastDrawTile：仅 play 阶段当前行动者本人视图', () => {
    const s = advanceToPlay('xlch');
    const cur = s.currentPlayer;
    expect(s.lastDraw?.seat).toBe(cur);
    const own = viewOf(s, cur);
    expect(own.lastDrawTile).toEqual(s.lastDraw!.tile);
    // gateway 会整帧丢弃不一致视图
    expect(() =>
      validateOutbound({ type: 'game.state_update', version: own.version, payload: own }),
    ).not.toThrow();
    for (const seat of [0, 1, 2, 3].filter((x) => x !== cur)) {
      expect(viewOf(s, seat).lastDrawTile, `seat ${seat}`).toBeUndefined();
    }
    // 非 play 阶段不填
    s.state = 'claim';
    expect(viewOf(s, cur).lastDrawTile).toBeUndefined();
    // currentPlayer 换人（lastDraw 仍指向原座位）⇒ 原座位视图不填
    s.state = 'play';
    s.currentPlayer = (cur + 1) % 4;
    expect(viewOf(s, cur).lastDrawTile).toBeUndefined();
    expect(viewOf(s, s.currentPlayer).lastDrawTile).toBeUndefined();
  });
});

describe('T8 huInfos / revealedHands', () => {
  it('huInfos = 每座 huHistory 全量（xlch 多胡；按座位分块）', () => {
    const s = create('xlch');
    const p1 = s.players[1]!;
    const first = huInfo(1, 1);
    const second = huInfo(1, 3);
    p1.huHistory.push(first, second);
    p1.hu = second;
    const p2 = s.players[2]!;
    const other = huInfo(2, 2);
    p2.huHistory.push(other);
    p2.hu = other;
    expect(viewOf(s, 0).huInfos).toEqual([first, second, other]);
  });

  it('旧会话缺 huHistory 字段 ⇒ huInfos/revealedHands 回落 hu 单条', () => {
    const s = create();
    const p1 = s.players[1]!;
    const info = huInfo(1);
    p1.hu = info;
    delete (p1 as { huHistory?: MahjongHuInfo[] }).huHistory;
    p1.isOut = true;
    const view = viewOf(s, 0);
    expect(view.huInfos).toEqual([info]);
    expect(view.revealedHands.map((x) => x.seat)).toEqual([1]);
  });

  it('revealedHands：xzdd 需 isOut+已胡；xlch 已胡即亮（huTile = 最后一条）', () => {
    const xz = create();
    const px = xz.players[2]!;
    const hx = huInfo(2);
    px.huHistory.push(hx);
    px.hu = hx;
    px.isOut = false;
    expect(viewOf(xz, 0).revealedHands).toEqual([]);
    px.isOut = true;
    expect(viewOf(xz, 0).revealedHands).toEqual([
      { seat: 2, tiles: sortTiles([...px.hand]), huTile: hx.tile },
    ]);

    const xl = create('xlch');
    const pl = xl.players[2]!;
    const h1 = huInfo(2, 1);
    const h2 = { ...huInfo(2, 2), tile: t(1, 5) };
    pl.huHistory.push(h1, h2);
    pl.hu = h2;
    pl.isOut = false;
    expect(viewOf(xl, 0).revealedHands).toEqual([
      { seat: 2, tiles: sortTiles([...pl.hand]), huTile: t(1, 5) },
    ]);
  });
});

describe('T8 已胡者（xlch）听牌与候选', () => {
  it('tingSeats 与本人 ting 跳过已胡者（xzdd 现有行为不变）', () => {
    const s = create('xlch');
    s.players.forEach((p) => {
      p.exchangePick = [];
      p.lackSuit = LACK;
    });
    const p0 = s.players[0]!;
    const info = huInfo(0);
    p0.huHistory.push(info);
    p0.hu = info;
    p0.hand = [...READY];
    s.players[1]!.hand = [...READY];
    s.players[2]!.hand = [...NOT_READY];
    s.players[3]!.hand = [...NOT_READY];
    s.state = 'play';
    s.currentPlayer = 1;

    expect(viewOf(s, 0).tingSeats).toEqual([1]);
    expect(viewOf(s, 0).tingTiles).toBeUndefined();
    expect(viewOf(s, 1).tingTiles!.length).toBeGreaterThan(0);

    // xzdd：isOut+已胡 者在 tingSeats 仍被 isOut 跳过；本人 ting 行为保持现状（仍计算）
    const xz = create();
    xz.players.forEach((p) => {
      p.exchangePick = [];
      p.lackSuit = LACK;
    });
    const x0 = xz.players[0]!;
    const xi = huInfo(0);
    x0.huHistory.push(xi);
    x0.hu = xi;
    x0.isOut = true;
    x0.hand = [...READY];
    xz.players[1]!.hand = [...READY];
    xz.players[2]!.hand = [...NOT_READY];
    xz.players[3]!.hand = [...NOT_READY];
    xz.state = 'play';
    xz.currentPlayer = 1;
    expect(viewOf(xz, 0).tingSeats).toEqual([1]);
    expect(viewOf(xz, 0).tingTiles).toBeDefined();
  });

  it('claim 窗口：hued 只出胡/过；碰被过滤（非 hued 对照有碰）', () => {
    const make = (hued: boolean) => {
      const s = create('xlch');
      s.players.forEach((p) => {
        p.exchangePick = [];
        p.lackSuit = LACK;
      });
      const p0 = s.players[0]!;
      if (hued) {
        const info = huInfo(0);
        p0.huHistory.push(info);
        p0.hu = info;
      }
      p0.hand = [
        ...ranks(0, [1, 1, 1, 4, 4, 4, 7, 7, 7]),
        t(0, 5),
        t(0, 5),
        t(1, 1),
        t(1, 4),
      ];
      s.state = 'claim';
      s.currentPlayer = 1;
      s.pendingClaims = {
        kind: 'claim',
        discard: t(0, 5),
        fromSeat: 1,
        candidates: [0],
        responses: [],
      };
      return s;
    };
    expect(viewOf(make(true), 0).claimsForMe).toEqual([{ claim: 'pass' }]);
    expect(viewOf(make(false), 0).claimsForMe.some((c) => c.claim === 'peng')).toBe(true);

    // 胡 + 碰并存：hued 只出胡/过。
    // 手牌真正可「胡且可碰」：1筒×2（可碰）+ 万 123/456/789 + 5筒×2；
    // 点炮 1筒 ⇒ 111筒 + 123/456/789万 + 55筒 成胡。
    const HEPENG: Tile[] = [
      ...ranks(0, [1, 2, 3, 4, 5, 6, 7, 8, 9]),
      t(1, 1),
      t(1, 1),
      t(1, 5),
      t(1, 5),
    ];
    const makeHuPeng = (hued: boolean) => {
      const s = create('xlch');
      s.players.forEach((p) => {
        p.exchangePick = [];
        p.lackSuit = LACK;
      });
      const p0 = s.players[0]!;
      if (hued) {
        const info = huInfo(0);
        p0.huHistory.push(info);
        p0.hu = info;
      }
      p0.hand = [...HEPENG];
      s.state = 'claim';
      s.currentPlayer = 1;
      s.pendingClaims = {
        kind: 'claim',
        discard: t(1, 1),
        fromSeat: 1,
        candidates: [0],
        responses: [],
      };
      return s;
    };
    const claims = viewOf(makeHuPeng(true), 0).claimsForMe;
    expect(claims.map((c) => c.claim)).toEqual(['hu', 'pass']);
    expect(claims[0]!.fan).toBeGreaterThan(0);
    // 对照：非 hued 同手牌 ⇒ 胡/碰/过都在（证明夹具确实既可胡也可碰，过滤断言有判别力）
    expect(viewOf(makeHuPeng(false), 0).claimsForMe.map((c) => c.claim)).toEqual([
      'hu',
      'peng',
      'pass',
    ]);
  });

  it('play 分支：hued 过滤暗杠、保留弯杠（非 hued 暗杠照旧）', () => {
    const make = (hued: boolean) => {
      const s = create('xlch');
      s.players.forEach((p) => {
        p.exchangePick = [];
        p.lackSuit = LACK;
      });
      const p0 = s.players[0]!;
      if (hued) {
        const info = huInfo(0);
        p0.huHistory.push(info);
        p0.hu = info;
      }
      p0.hand = [
        t(0, 5),
        t(0, 5),
        t(0, 5),
        t(0, 5),
        ...ranks(0, [1, 2, 3, 7, 8, 9]),
        t(1, 2),
        t(1, 3),
        t(1, 1),
        t(0, 4),
        t(1, 5),
      ];
      p0.melds = [{ kind: 'peng', tiles: [t(1, 5), t(1, 5), t(1, 5)] }];
      s.state = 'play';
      s.currentPlayer = 0;
      s.lastDraw = { seat: 0, tile: t(1, 5), fromKong: false };
      return s;
    };
    const isGang = (c: { claim: string; tile?: Tile }, s: number, r: number) =>
      c.claim === 'gang' && c.tile?.s === s && c.tile.r === r;

    const huedClaims = viewOf(make(true), 0).claimsForMe;
    expect(huedClaims.some((c) => isGang(c, 0, 5))).toBe(false); // 暗杠被过滤
    expect(huedClaims.some((c) => isGang(c, 1, 5))).toBe(true); // 弯杠保留

    const normalClaims = viewOf(make(false), 0).claimsForMe;
    expect(normalClaims.some((c) => isGang(c, 0, 5))).toBe(true); // 非 hued 暗杠照旧
    expect(normalClaims.some((c) => isGang(c, 1, 5))).toBe(true);
  });
});

describe('T8 记录信封', () => {
  it('variant + 座位 huHistory（副本）/ hu·fan·multiplier 取最后一条', () => {
    const s = ended({
      variant: 'xlch',
      hands: [READY, READY, NOT_READY, NOT_READY],
      hued: [
        { seat: 0, fan: 1 },
        { seat: 0, fan: 3 },
      ],
      endReason: 'wallEmptyWithHu',
    });
    const rec = runtime.buildRecord(s) as MahjongRecordEnvelope;
    expect(rec.variant).toBe('xlch');
    const seat0 = rec.seats[0]!;
    expect(seat0.huHistory).toHaveLength(2);
    expect(seat0.huHistory!.map((h) => h.fan)).toEqual([1, 3]);
    // 副本：不与会话共享引用（含 items 数组）
    expect(seat0.huHistory).not.toBe(s.players[0]!.huHistory);
    expect(seat0.huHistory![0]).not.toBe(s.players[0]!.huHistory[0]);
    expect(seat0.huHistory![0]!.items).not.toBe(s.players[0]!.huHistory[0]!.items);
    expect(seat0.hu).toEqual(seat0.huHistory![1]);
    expect(seat0.hu).not.toBe(s.players[0]!.hu);
    expect(seat0.fan).toBe(3);
    expect(seat0.multiplier).toBe(seat0.huHistory![1]!.multiplier);

    const emptySeat = rec.seats[2]!;
    expect(emptySeat.huHistory).toEqual([]);
    expect(emptySeat.hu).toBeUndefined();
    expect(emptySeat.fan).toBeUndefined();
    expect(emptySeat.multiplier).toBeUndefined();

    // 默认变体兜底
    const xz = ended({
      variant: 'xzdd',
      hands: [NOT_READY, NOT_READY, NOT_READY, NOT_READY],
      endReason: 'wallEmpty',
    });
    expect((runtime.buildRecord(xz) as MahjongRecordEnvelope).variant).toBe('xzdd');
  });

  it('resultSummary：endReason/liuju/huazhuSeats 取 settle 结果（副露花猪算数）', () => {
    const meld: MahjongMeldView = { kind: 'peng', tiles: [t(2, 5), t(2, 5), t(2, 5)] };
    const s = ended({
      variant: 'xlch',
      hands: [READY, NOT_READY, NOT_READY, NOT_READY],
      hued: [{ seat: 0, fan: 1 }],
      melds: [[], [meld], [], []],
      endReason: 'wallEmptyWithHu',
    });
    const expected = settleMahjong(s);
    // 记录侧旧公式只看手牌 ⇒ 会漏掉「缺门副露」花猪；新口径必须与 settle 一致。
    expect(expected.huazhuSeats).toEqual([1]);
    const rec = runtime.buildRecord(s) as MahjongRecordEnvelope;
    expect(rec.resultSummary.endReason).toBe('wallEmptyWithHu');
    expect(rec.resultSummary.endReason).toBe(expected.endReason);
    expect(rec.resultSummary.liuju).toBe(false);
    expect(rec.resultSummary.liuju).toBe(expected.liuju);
    expect(rec.resultSummary.huazhuSeats).toEqual(expected.huazhuSeats);
    expect(rec.resultSummary.events).toEqual(expected.events);

    // 荒庄（无赢家）⇒ liuju=true
    const draw = ended({
      variant: 'xlch',
      hands: [NOT_READY, NOT_READY, NOT_READY, NOT_READY],
      endReason: 'wallEmpty',
    });
    const drawRec = runtime.buildRecord(draw) as MahjongRecordEnvelope;
    expect(drawRec.resultSummary.liuju).toBe(true);
    expect(drawRec.resultSummary.endReason).toBe('wallEmpty');
  });

  it('xzdd threeWinners：huazhuSeats 取 settle 真值（不列仅持缺门牌的未退场者）', () => {
    // 旧公式 =「lackSuit 非空且手牌含缺门牌」的启发式；三家已胡的 xzdd 局不跑荒庄结算，
    // 剩下那家的缺门牌从未被判花猪 ⇒ 记录必须为空（钉死 T8 新口径，防回摆）。
    const lackHolder: Tile[] = [
      t(2, 1),
      ...ranks(0, [1, 2, 3, 4, 5, 6]),
      ...ranks(1, [1, 2, 3, 4, 5, 6]),
    ];
    const s = ended({
      variant: 'xzdd',
      hands: [READY, READY, READY, lackHolder],
      hued: [
        { seat: 0, fan: 1 },
        { seat: 1, fan: 1 },
        { seat: 2, fan: 1 },
      ],
      endReason: 'threeWinners',
    });
    // 夹具自证：未退场 seat 3 手里确有缺门牌（旧公式会误报 [3]）；三家已胡者按 xzdd 退场。
    expect(s.players[3]!.hand.some((x) => x.s === s.players[3]!.lackSuit)).toBe(true);
    expect(s.players.slice(0, 3).map((p) => p.isOut)).toEqual([true, true, true]);
    const rec = runtime.buildRecord(s) as MahjongRecordEnvelope;
    expect(rec.resultSummary.huazhuSeats).toEqual([]);
    expect(rec.resultSummary.liuju).toBe(false);
    expect(rec.resultSummary.endReason).toBe('threeWinners');
  });
});

describe('T8 机器人特征', () => {
  it('buildRobotInput features 带 variant', () => {
    const featuresOf = (variant?: 'xzdd' | 'xlch') =>
      runtime.buildRobotInput(create(variant), 0).features as MahjongRobotFeatures;
    expect(featuresOf().variant).toBe('xzdd');
    expect(featuresOf('xlch').variant).toBe('xlch');
    // 旧形状键仍在（不弱化既有机器人输入）
    const f = runtime.buildRobotInput(create('xlch'), 2).features as MahjongRobotFeatures;
    expect(f.gameType).toBe('mahjong');
    expect(f.seat).toBe(2);
    expect(Array.isArray(f.claimsForMe)).toBe(true);
  });
});
