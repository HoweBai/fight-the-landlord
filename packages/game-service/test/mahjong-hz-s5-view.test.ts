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
  settleMahjong,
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

function rules(patch: {
  meldable?: boolean;
  discardMeldable?: boolean;
  discardHuable?: boolean;
  useInClaims?: boolean;
} = {}): MahjongRulesConfig {
  const base = DEFAULT_CHENGDU_HZ_RULES;
  const hz = base.hz!;
  return {
    ...base,
    hz: {
      hongzhong: {
        ...hz.hongzhong,
        ...(patch.meldable === undefined ? {} : { meldable: patch.meldable }),
        ...(patch.discardMeldable === undefined ? {} : { discardMeldable: patch.discardMeldable }),
        ...(patch.discardHuable === undefined ? {} : { discardHuable: patch.discardHuable }),
      },
      wildcard: {
        ...hz.wildcard,
        ...(patch.useInClaims === undefined ? {} : { useInClaims: patch.useInClaims }),
      },
      fan: { ...hz.fan },
      other: { ...hz.other },
    },
  };
}

const redWordRules = (useInClaims = false) =>
  rules({ meldable: true, discardMeldable: true, useInClaims });

interface SessionOpts {
  rules?: MahjongRulesConfig;
  variant?: MahjongVariant;
  hands?: Tile[][];
  melds?: MahjongMeldView[][];
  currentPlayer?: number;
}

function makeSession(opts: SessionOpts = {}): MahjongSession {
  const s = createMahjongSession({
    roomCode: 'S5V',
    baseScore: 10,
    players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isBot: false })),
    rules: DEFAULT_CHENGDU_RULES,
    random: () => 0,
    testWall: createMahjongDeck(),
  });
  s.variant = opts.variant ?? 'xzdd_hz';
  s.rules = opts.rules ?? redWordRules();
  s.players.forEach((p, i) => {
    p.hand = [...(opts.hands?.[i] ?? [])];
    p.lackSuit = 2;
    p.exchangePick = [];
    p.melds = (opts.melds?.[i] ?? []).map((m) => ({
      ...m,
      tiles: m.tiles.map((x) => ({ ...x })),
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

describe('S5 视图 claim 窗口：红中弃牌碰/直杠候选', () => {
  it('2 红 → peng；3 红 → gang+peng；与共享门控一致', () => {
    const s2 = makeSession({
      rules: redWordRules(),
      hands: [H('5m9p中'), [RED, RED, t(1, 9)], [], []],
    });
    expect(canPeng(s2, 1, RED)).toBe(true);
    expect(canGangFromDiscard(s2, 1, RED)).toBe(false);
    const win2 = applyMahjongAction(s2, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    expect(win2.pendingClaims?.candidates).toEqual([1]);
    expect(claimCandidates(win2)).toEqual([1]);
    const v2 = buildMahjongView(win2, 1);
    expect(v2.claimsForMe.map((o) => o.claim)).toEqual(['peng', 'pass']);
    expect(v2.claimsForMe[0]).toMatchObject({ claim: 'peng', tile: RED });

    const s3 = makeSession({
      rules: redWordRules(),
      hands: [H('5m9p中'), [RED, RED, RED, t(1, 9)], [], []],
    });
    expect(canPeng(s3, 1, RED)).toBe(true);
    expect(canGangFromDiscard(s3, 1, RED)).toBe(true);
    const win3 = applyMahjongAction(s3, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    const v3 = buildMahjongView(win3, 1);
    expect(v3.claimsForMe.map((o) => o.claim)).toEqual(['gang', 'peng', 'pass']);
    expect(v3.claimsForMe.every((o) => o.tile == null || (o.tile.s === 4 && o.tile.r === 1))).toBe(
      true,
    );
  });

  it('discardMeldable=false / 合成 meldable=false：红中弃牌无窗口/无候选', () => {
    for (const r of [
      rules({ meldable: true, discardMeldable: false }),
      rules({ meldable: false, discardMeldable: true }),
    ]) {
      const s = makeSession({ rules: r, hands: [H('5m9p中'), [RED, RED, RED], [], []] });
      const next = applyMahjongAction(s, 0, { type: 'discard', tile: { ...RED } }, () => 0);
      expect(next.pendingClaims).toBeNull();
      expect(next.state).toBe('play');
    }
  });

  it('discardHuable=true 组合：胡候选与红中碰/杠候选并存，视图选项正确', () => {
    const r = rules({ meldable: true, discardMeldable: true, discardHuable: true });
    const waitingRed = H('123m456m789m111p5p');
    const s = makeSession({
      rules: r,
      hands: [H('5m9p中'), waitingRed, [RED, RED, t(1, 9)], []],
    });
    const win = applyMahjongAction(s, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    expect(win.pendingClaims?.candidates).toEqual([1, 2]);
    const v1 = buildMahjongView(win, 1);
    expect(v1.claimsForMe.map((o) => o.claim)).toEqual(['hu', 'pass']);
    const v2 = buildMahjongView(win, 2);
    expect(v2.claimsForMe.map((o) => o.claim)).toEqual(['peng', 'pass']);
  });

  it('useInClaims=false 组合：数字牌手 [5m,中,中] 伪造窗口无碰/杠（精确）', () => {
    const s = makeSession({
      rules: redWordRules(false),
      hands: [[], [t(0, 5), RED, RED], [], []],
    });
    s.state = 'claim';
    s.pendingClaims = {
      kind: 'claim',
      discard: t(0, 5),
      fromSeat: 0,
      candidates: [1],
      responses: [],
      fanBySeat: {},
    };
    expect(canPeng(s, 1, t(0, 5))).toBe(false);
    expect(canGangFromDiscard(s, 1, t(0, 5))).toBe(false);
    const v = buildMahjongView(s, 1);
    expect(v.claimsForMe.some((o) => o.claim === 'peng' || o.claim === 'gang')).toBe(false);
  });
});

describe('S5 视图 play 按钮：红中暗杠/补杠候选', () => {
  it('meldable=true + 4 红手牌含红中暗杠；默认/3红不含', () => {
    const on = makeSession({
      rules: rules({ meldable: true }),
      hands: [H('中中中中123456789m'), [], [], []],
    });
    expect(buildMahjongView(on, 0).claimsForMe).toContainEqual({ claim: 'gang', tile: RED });

    const off = makeSession({
      rules: rules({ meldable: false }),
      hands: [H('中中中中123456789m'), [], [], []],
    });
    expect(
      buildMahjongView(off, 0).claimsForMe.some(
        (o) => o.claim === 'gang' && o.tile?.s === 4,
      ),
    ).toBe(false);

    const three = makeSession({
      rules: rules({ meldable: true }),
      hands: [H('中中中123456789m5m'), [], [], []],
    });
    expect(
      buildMahjongView(three, 0).claimsForMe.some(
        (o) => o.claim === 'gang' && o.tile?.s === 4,
      ),
    ).toBe(false);
  });

  it('红中字牌碰（et31,wc0）+ 手红中：meldable=true 含补杠候选；默认隐藏', () => {
    const redPeng: MahjongMeldView = {
      kind: 'peng',
      tiles: [RED, RED, RED],
      fromSeat: 1,
      effectiveType: 31,
      wildcardCount: 0,
    };
    const on = makeSession({
      rules: rules({ meldable: true }),
      hands: [H('中123456789m'), [], [], []],
      melds: [[redPeng], [], [], []],
    });
    expect(buildMahjongView(on, 0).claimsForMe).toContainEqual({ claim: 'gang', tile: RED });
    const off = makeSession({
      rules: rules({ meldable: false }),
      hands: [H('中123456789m'), [], [], []],
      melds: [[redPeng], [], [], []],
    });
    expect(
      buildMahjongView(off, 0).claimsForMe.some(
        (o) => o.claim === 'gang' && o.tile?.s === 4,
      ),
    ).toBe(false);
  });
});

describe('S5 视图/记录/出站与听牌口径', () => {
  it('红中字牌碰/暗杠动作 → view/record 字段保留、validateOutbound 通过', () => {
    const s = makeSession({
      rules: redWordRules(),
      hands: [H('5m9p中'), [RED, RED, t(1, 9)], [], []],
    });
    const win = applyMahjongAction(s, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    const done = applyMahjongAction(win, 1, { type: 'claim', claim: 'peng' }, () => 0);
    const v = buildMahjongView(done, 1);
    expect(v.melds[1]![0]).toEqual({
      kind: 'peng',
      tiles: [RED, RED, RED],
      fromSeat: 0,
      effectiveType: 31,
      wildcardCount: 0,
    });
    expect(() =>
      validateOutbound({ type: 'game.state_update', version: v.version, payload: v }),
    ).not.toThrow();

    const record = buildMahjongRecord(done) as MahjongRecordEnvelope;
    expect(record.seats[1]!.melds[0]).toEqual({
      kind: 'peng',
      tiles: [RED, RED, RED],
      fromSeat: 0,
      effectiveType: 31,
      wildcardCount: 0,
    });
    expect(record.seats[1]!.hand).toHaveLength(34);

    // 直杠（红中弃牌 claim gang）
    const sGangClaim = makeSession({
      rules: redWordRules(),
      hands: [H('5m9p中'), [RED, RED, RED, t(1, 9)], [], []],
    });
    const winClaim = applyMahjongAction(
      sGangClaim,
      0,
      { type: 'discard', tile: { ...RED } },
      () => 0,
    );
    const doneClaim = applyMahjongAction(winClaim, 1, { type: 'claim', claim: 'gang' }, () => 0);
    const vClaim = buildMahjongView(doneClaim, 1);
    expect(vClaim.melds[1]![0]).toEqual({
      kind: 'gang',
      tiles: [RED, RED, RED, RED],
      fromSeat: 0,
      effectiveType: 31,
      wildcardCount: 0,
    });
    expect(() =>
      validateOutbound({ type: 'game.state_update', version: vClaim.version, payload: vClaim }),
    ).not.toThrow();
    const recClaim = buildMahjongRecord(doneClaim) as MahjongRecordEnvelope;
    expect(recClaim.seats[1]!.melds[0]).toEqual({
      kind: 'gang',
      tiles: [RED, RED, RED, RED],
      fromSeat: 0,
      effectiveType: 31,
      wildcardCount: 0,
    });
    expect(recClaim.seats[1]!.hand).toHaveLength(34);

    // 补杠（红中字牌碰 + 手红中）
    const sAdded = makeSession({
      rules: rules({ meldable: true }),
      hands: [[], [RED, t(1, 9)], [], []],
      melds: [
        [],
        [{ kind: 'peng', tiles: [RED, RED, RED], fromSeat: 0, effectiveType: 31, wildcardCount: 0 }],
        [],
        [],
      ],
      currentPlayer: 1,
    });
    const doneAdded = applyMahjongAction(sAdded, 1, { type: 'addedGang', tile: { ...RED } }, () => 0);
    const vAdded = buildMahjongView(doneAdded, 1);
    expect(vAdded.melds[1]![0]).toEqual({
      kind: 'gang',
      tiles: [RED, RED, RED, RED],
      fromSeat: 0,
      effectiveType: 31,
      wildcardCount: 0,
    });
    expect(() =>
      validateOutbound({ type: 'game.state_update', version: vAdded.version, payload: vAdded }),
    ).not.toThrow();
    const recAdded = buildMahjongRecord(doneAdded) as MahjongRecordEnvelope;
    expect(recAdded.seats[1]!.melds[0]).toEqual({
      kind: 'gang',
      tiles: [RED, RED, RED, RED],
      fromSeat: 0,
      effectiveType: 31,
      wildcardCount: 0,
    });
    expect(recAdded.seats[1]!.hand).toHaveLength(34);

    const sGang = makeSession({
      rules: rules({ meldable: true }),
      hands: [H('中中中中5m9p'), [], [], []],
    });
    const afterGang = applyMahjongAction(sGang, 0, { type: 'concealedGang', tile: { ...RED } }, () => 0);
    const vGang = buildMahjongView(afterGang, 0);
    expect(vGang.melds[0]![0]).toEqual({
      kind: 'angang',
      tiles: [RED, RED, RED, RED],
      effectiveType: 31,
      wildcardCount: 0,
    });
    afterGang.state = 'ended';
    afterGang.endReason = 'threeWinners';
    const settlement = settleMahjong(afterGang);
    expect(settlement.meldsBySeat![0]!.melds[0]).toMatchObject({
      kind: 'angang',
      effectiveType: 31,
      wildcardCount: 0,
    });
    expect(() =>
      validateOutbound({ type: 'game.settlement', version: 1, payload: settlement }),
    ).not.toThrow();
  });

  it('D10 听牌红中候选只数手牌：己方红中碰 3 + 手牌 1 红仍列红中', () => {
    const redPeng: MahjongMeldView = {
      kind: 'peng',
      tiles: [RED, RED, RED],
      fromSeat: 1,
      effectiveType: 31,
      wildcardCount: 0,
    };
    const s = makeSession({
      rules: rules({ meldable: true }),
      hands: [H('123m456m789m中'), [], [], []],
      melds: [[redPeng], [], [], []],
    });
    const v = buildMahjongView(s, 0);
    expect(v.tingTiles?.some((x) => x.s === 4 && x.r === 1)).toBe(true);
    expect(v.tingSeats).toContain(0);
  });

  it('普通 xzdd 副露视图字段缺省回归', () => {
    const normal = makeSession({
      variant: 'xzdd',
      rules: DEFAULT_CHENGDU_RULES,
      hands: [[], [], [], []],
      melds: [[{ kind: 'peng', tiles: [t(0, 5), t(0, 5), t(0, 5)], fromSeat: 1 }], [], [], []],
    });
    const v = buildMahjongView(normal, 0);
    expect('effectiveType' in v.melds[0]![0]!).toBe(false);
    expect('wildcardCount' in v.melds[0]![0]!).toBe(false);
  });
});
