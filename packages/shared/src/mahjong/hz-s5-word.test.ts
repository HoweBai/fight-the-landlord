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
import { createMahjongSession, finishMahjong, type MahjongSession } from './session';
import {
  makeAddedGang,
  makeConcealedGang,
  makeMeldedGang,
  makePeng,
} from './meld';
import { canGangFromDiscard, canPeng, checkHu, claimCandidates } from './claims';
import { applyMahjongAction } from './actions';
import { settleMahjong } from './settle';
import { meldHasWildcardSubstitution } from './wildcard';
import { createHzFeatureContext, deriveFeatures, EMPTY_HU_CONTEXT } from './features';
import { huDecompositions } from './hu';
import { huWildcardOptionsOf } from './wildcard';
import { tingTiles } from './ting';
import { scoreBestHand } from './scoring';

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

const redWordRules = (useInClaims = false) =>
  hzRules({
    hongzhong: { meldable: true, discardMeldable: true },
    wildcard: { useInClaims },
  });

const redWordOpts = { wildcard: { ...RED }, redDragonMeld: true };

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
    roomCode: 'S5',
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

describe('S5 红中字牌副露构造', () => {
  it('makePeng/makeMeldedGang 红中目标产出 effectiveType=31,wildcardCount=0、无 claimedTile', () => {
    const peng = makePeng([RED, RED, t(0, 5)], RED, 1, redWordOpts);
    expect(peng.hand).toEqual([t(0, 5)]);
    expect(peng.meld).toEqual({
      kind: 'peng',
      tiles: [RED, RED, RED],
      fromSeat: 1,
      effectiveType: 31,
      wildcardCount: 0,
    });
    expect('claimedTile' in peng.meld).toBe(false);
    expect(meldHasWildcardSubstitution(peng.meld)).toBe(false);

    const gang = makeMeldedGang([RED, RED, RED, t(1, 9)], RED, 2, redWordOpts);
    expect(gang.hand).toEqual([t(1, 9)]);
    expect(gang.meld).toEqual({
      kind: 'gang',
      tiles: [RED, RED, RED, RED],
      fromSeat: 2,
      effectiveType: 31,
      wildcardCount: 0,
    });

    expect(() => makePeng([RED, t(0, 5)], RED, 1, redWordOpts)).toThrow(ProtocolError);
    expect(() => makeMeldedGang([RED, RED, t(0, 5)], RED, 1, redWordOpts)).toThrow(ProtocolError);
    // 无 redDragonMeld 保持旧形状（S4 redTarget 回归）
    const legacy = makePeng([RED, RED, t(0, 5)], RED, 1, { wildcard: { ...RED } });
    expect(legacy.meld).toEqual({ kind: 'peng', tiles: [RED, RED, RED], fromSeat: 1 });
  });

  it('useInClaims=false + redDragonMeld=true：非红中目标不耗红中；useInClaims=true 保持天然优先补足', () => {
    const optsOff = { wildcard: { ...RED }, useInClaims: false, redDragonMeld: true };
    expect(() => makePeng([t(0, 5), RED, RED], t(0, 5), 1, optsOff)).toThrow(ProtocolError);
    expect(() => makeMeldedGang([t(0, 5), RED, RED], t(0, 5), 1, optsOff)).toThrow(ProtocolError);
    // 红中目标仍可产出字牌副露
    expect(makePeng([RED, RED, t(0, 5)], RED, 1, optsOff).meld).toMatchObject({
      effectiveType: 31,
      wildcardCount: 0,
    });

    const nativeOnly = makePeng([t(0, 5), t(0, 5), RED], t(0, 5), 1, optsOff);
    expect(nativeOnly.meld).toEqual({ kind: 'peng', tiles: [t(0, 5), t(0, 5), t(0, 5)], fromSeat: 1 });
    expect(nativeOnly.hand).toEqual([RED]);

    const optsOn = { wildcard: { ...RED }, useInClaims: true, redDragonMeld: true };
    const wild = makePeng([t(0, 5), RED, RED], t(0, 5), 1, optsOn);
    expect(wild.meld).toMatchObject({
      kind: 'peng',
      tiles: [t(0, 5), RED, t(0, 5)],
      effectiveType: tileType(t(0, 5)),
      wildcardCount: 1,
      claimedTile: t(0, 5),
    });
  });

  it('makeConcealedGang wordDragon：4 天然红中产字段；非红/不足/旧路径', () => {
    const word = makeConcealedGang([RED, RED, RED, RED, t(0, 5)], RED, { wordDragon: true });
    expect(word.hand).toEqual([t(0, 5)]);
    expect(word.meld).toEqual({
      kind: 'angang',
      tiles: [RED, RED, RED, RED],
      effectiveType: 31,
      wildcardCount: 0,
    });
    expect(() => makeConcealedGang([t(0, 5), t(0, 5), t(0, 5), t(0, 5)], t(0, 5), { wordDragon: true })).toThrow(
      ProtocolError,
    );
    expect(() => makeConcealedGang([RED, RED, RED, t(0, 5)], RED, { wordDragon: true })).toThrow(
      ProtocolError,
    );
    const old = makeConcealedGang([t(0, 5), t(0, 5), t(0, 5), t(0, 5)], t(0, 5));
    expect(old.meld).toEqual({ kind: 'angang', tiles: [t(0, 5), t(0, 5), t(0, 5), t(0, 5)] });
  });

  it('makeAddedGang 红中字牌碰补杠保留 et31/wc0；错牌型/缺红/畸形拒', () => {
    const peng = makePeng([RED, RED, t(0, 5)], RED, 1, redWordOpts).meld;
    const gang = makeAddedGang([RED, t(1, 9)], peng, RED);
    expect(gang.hand).toEqual([t(1, 9)]);
    expect(gang.meld).toEqual({
      kind: 'gang',
      tiles: [RED, RED, RED, RED],
      fromSeat: 1,
      effectiveType: 31,
      wildcardCount: 0,
    });
    expect(() => makeAddedGang([t(0, 5)], peng, t(0, 5))).toThrow(ProtocolError);
    expect(() => makeAddedGang([], peng, RED)).toThrow(ProtocolError);
    const withClaimed = { ...peng, claimedTile: { ...RED } } as MahjongMeldView;
    expect(() => makeAddedGang([RED], withClaimed, RED)).toThrow(ProtocolError);
    const short = { ...peng, tiles: [RED, RED] } as MahjongMeldView;
    expect(() => makeAddedGang([RED], short, RED)).toThrow(ProtocolError);
  });
});

describe('S5 红中字牌响应门控', () => {
  function pending(discard: Tile) {
    return {
      kind: 'claim' as const,
      discard,
      fromSeat: 0,
      candidates: [],
      responses: [],
      fanBySeat: {},
    };
  }

  it('discardMeldable=false（含 meldable=true）/合成 meldable=false：红中弃牌不可碰/直杠', () => {
    for (const rules of [
      hzRules({ hongzhong: { meldable: true, discardMeldable: false } }),
      hzRules({ hongzhong: { meldable: false, discardMeldable: true } }),
    ]) {
      const s = hzSession({ rules, hands: [[], [RED, RED, RED], [], []] });
      expect(canPeng(s, 1, RED)).toBe(false);
      expect(canGangFromDiscard(s, 1, RED)).toBe(false);
      s.state = 'claim';
      s.pendingClaims = pending(RED);
      expect(claimCandidates(s)).toEqual([]);
    }
  });

  it('discardMeldable+meldable：2/3 天然红中计数；useInClaims 不影响红中目标；缺门/不借他牌', () => {
    for (const useInClaims of [false, true]) {
      const rules = redWordRules(useInClaims);
      const s2 = hzSession({ rules, hands: [[], [RED, RED], [], []] });
      expect(canPeng(s2, 1, RED)).toBe(true);
      expect(canGangFromDiscard(s2, 1, RED)).toBe(false);
      s2.state = 'claim';
      s2.pendingClaims = pending(RED);
      expect(claimCandidates(s2)).toEqual([1]);

      const s3 = hzSession({ rules, hands: [[], [RED, RED, RED], [], []] });
      expect(canPeng(s3, 1, RED)).toBe(true);
      expect(canGangFromDiscard(s3, 1, RED)).toBe(true);

      const s1 = hzSession({ rules, hands: [[], [RED, t(0, 5)], [], []] });
      expect(canPeng(s1, 1, RED)).toBe(false);
      expect(canGangFromDiscard(s1, 1, RED)).toBe(false);
    }
    const rules = redWordRules(true);
    const lack = hzSession({ rules, hands: [[], [RED, RED, RED], [], []] });
    expect(canPeng(lack, 1, t(2, 5))).toBe(false);
    expect(canGangFromDiscard(lack, 1, t(2, 5))).toBe(false);
  });

  it('useInClaims=false + discardMeldable/meldable=true：数字牌不借红中，红中目标仍可', () => {
    const rules = redWordRules(false);
    const num = hzSession({ rules, hands: [[], [t(0, 5), RED, RED], [], []] });
    expect(canPeng(num, 1, t(0, 5))).toBe(false);
    expect(canGangFromDiscard(num, 1, t(0, 5))).toBe(false);
    num.state = 'claim';
    num.pendingClaims = pending(t(0, 5));
    expect(claimCandidates(num)).toEqual([]);
    num.pendingClaims = { ...pending(t(0, 5)), candidates: [1] };
    expect(() =>
      applyMahjongAction(num, 1, { type: 'claim', claim: 'peng' }, () => 0),
    ).toThrow(/不能碰这张牌/);
    expect(() =>
      applyMahjongAction(num, 1, { type: 'claim', claim: 'gang' }, () => 0),
    ).toThrow(/不能杠这张牌/);

    const red = hzSession({ rules, hands: [[], [RED, RED, RED], [], []] });
    expect(canPeng(red, 1, RED)).toBe(true);
    expect(canGangFromDiscard(red, 1, RED)).toBe(true);
  });
});

describe('S5 动作流：红中字牌碰/直杠/暗杠/补杠/抢杠', () => {
  it('红中弃牌 → 2 红 peng；3 红 direct gang（contract/all 支付）；默认门控无窗口', () => {
    const s = hzSession({ rules: redWordRules(), hands: [H('5m9p中'), [RED, RED, t(1, 9)], [], []] });
    const win = applyMahjongAction(s, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    expect(win.state).toBe('claim');
    expect(win.pendingClaims?.candidates).toEqual([1]);
    const peng = applyMahjongAction(win, 1, { type: 'claim', claim: 'peng' }, () => 0);
    expect(peng.players[1]!.hand).toEqual([t(1, 9)]);
    expect(peng.players[1]!.melds[0]).toEqual({
      kind: 'peng',
      tiles: [RED, RED, RED],
      fromSeat: 0,
      effectiveType: 31,
      wildcardCount: 0,
    });

    const sGang = hzSession({
      rules: redWordRules(),
      hands: [H('5m9p中'), [RED, RED, RED, t(1, 9)], [], []],
    });
    const winG = applyMahjongAction(sGang, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    expect(winG.pendingClaims?.candidates).toEqual([1]);
    const gang = applyMahjongAction(winG, 1, { type: 'claim', claim: 'gang' }, () => 0);
    expect(gang.players[1]!.melds[0]).toEqual({
      kind: 'gang',
      tiles: [RED, RED, RED, RED],
      fromSeat: 0,
      effectiveType: 31,
      wildcardCount: 0,
    });
    const ev = gang.scoreEvents.find((e) => e.kind === 'gang');
    expect(ev).toMatchObject({
      kind: 'gang',
      seat: 1,
      gang: 'melded',
      tile: RED,
      payers: [{ seat: 0, amount: 20 }],
    });

    const allRules = hzRules({
      hongzhong: { meldable: true, discardMeldable: true },
      top: { directGangMode: 'everyone' },
    });
    const sAll = hzSession({
      rules: allRules,
      hands: [H('5m9p中'), [RED, RED, RED, t(1, 9)], [], []],
    });
    const winAll = applyMahjongAction(sAll, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    const gangAll = applyMahjongAction(winAll, 1, { type: 'claim', claim: 'gang' }, () => 0);
    const evAll = gangAll.scoreEvents.find((e) => e.kind === 'gang');
    expect(evAll?.kind === 'gang' ? evAll.payers.map((p) => [p.seat, p.amount]) : []).toEqual([
      [0, 20],
      [2, 10],
      [3, 10],
    ]);

    const sDefault = hzSession({
      rules: hzRules({ hongzhong: { meldable: true, discardMeldable: false } }),
      hands: [H('5m9p中'), [RED, RED, RED], [], []],
    });
    const next = applyMahjongAction(sDefault, 0, { type: 'discard', tile: { ...RED } }, () => 0);
    expect(next.pendingClaims).toBeNull();
    expect(next.state).toBe('play');
  });

  it('meldable=true 4 红暗杠 → angang et31/wc0 + 2× 支付 + 补牌；3 红+其他抛错', () => {
    const s = hzSession({
      rules: hzRules({ hongzhong: { meldable: true } }),
      hands: [H('中中中中5m9p'), [], [], []],
      wall: [t(0, 1), ...createMahjongDeck().slice(52)],
    });
    const next = applyMahjongAction(s, 0, { type: 'concealedGang', tile: { ...RED } }, () => 0);
    expect(next.players[0]!.melds[0]).toEqual({
      kind: 'angang',
      tiles: [RED, RED, RED, RED],
      effectiveType: 31,
      wildcardCount: 0,
    });
    expect(next.lastDraw).toMatchObject({ seat: 0, fromKong: true });
    expect(next.players[0]!.hand).toEqual([t(0, 5), t(1, 9), t(0, 1)]);
    const ev = next.scoreEvents.find((e) => e.kind === 'gang');
    expect(ev).toMatchObject({
      kind: 'gang',
      seat: 0,
      gang: 'concealed',
      tile: RED,
      payers: [
        { seat: 1, amount: 20 },
        { seat: 2, amount: 20 },
        { seat: 3, amount: 20 },
      ],
    });

    const bad = hzSession({
      rules: hzRules({ hongzhong: { meldable: true } }),
      hands: [H('中中中123456789m'), [], [], []],
    });
    expect(() =>
      applyMahjongAction(bad, 0, { type: 'concealedGang', tile: { ...RED } }, () => 0),
    ).toThrow(ProtocolError);
  });

  it('红中字牌碰后补杠：et31/wc0 + 1× 支付 + 补牌；rob 窗口/asWinningTile 门控；缺红拒', () => {
    const peng = makePeng([RED, RED, t(0, 5)], RED, 0, redWordOpts).meld;
    const s = hzSession({
      rules: hzRules({ hongzhong: { meldable: true } }),
      hands: [[], [RED, t(1, 9)], [], []],
      melds: [[], [peng], [], []],
      currentPlayer: 1,
    });
    const done = applyMahjongAction(s, 1, { type: 'addedGang', tile: { ...RED } }, () => 0);
    expect(done.players[1]!.melds[0]).toEqual({
      kind: 'gang',
      tiles: [RED, RED, RED, RED],
      fromSeat: 0,
      effectiveType: 31,
      wildcardCount: 0,
    });
    const ev = done.scoreEvents.find((e) => e.kind === 'gang');
    expect(ev).toMatchObject({ kind: 'gang', seat: 1, gang: 'added', tile: RED });
    expect(ev?.kind === 'gang' ? ev.payers.map((p) => [p.seat, p.amount]) : []).toEqual([
      [0, 10],
      [2, 10],
      [3, 10],
    ]);

    const waitingRed = H('123m456m789m111p5p');
    const sRob = hzSession({
      rules: hzRules({ hongzhong: { meldable: true } }),
      hands: [[], [RED, t(1, 9)], waitingRed, []],
      melds: [[], [peng], [], []],
      currentPlayer: 1,
    });
    const win = applyMahjongAction(sRob, 1, { type: 'addedGang', tile: { ...RED } }, () => 0);
    expect(win.state).toBe('claim');
    expect(win.pendingClaims?.kind).toBe('rob');
    expect(win.pendingClaims?.candidates).toEqual([2]);
    expect(win.pendingClaims?.discard).toEqual(RED);
    const robbed = applyMahjongAction(win, 2, { type: 'claim', claim: 'hu' }, () => 0);
    expect(robbed.scoreEvents.some((e) => e.kind === 'gang')).toBe(false);
    expect(
      robbed.scoreEvents.some((e) => e.kind === 'transfer' || e.kind === 'refund'),
    ).toBe(false);
    expect(robbed.players[1]!.melds[0]!.kind).toBe('peng');
    expect(robbed.players[1]!.hand).toEqual([t(1, 9)]);
    expect(robbed.players[2]!.isOut).toBe(true);
    expect(robbed.players[2]!.huHistory[0]!.tile).toEqual(RED);

    const noWinRules = hzRules({
      hongzhong: { meldable: true },
      wildcard: { asWinningTile: false },
    });
    const sNoWin = hzSession({
      rules: noWinRules,
      hands: [[], [RED, t(1, 9)], waitingRed, []],
      melds: [[], [peng], [], []],
      currentPlayer: 1,
    });
    const doneNoWin = applyMahjongAction(sNoWin, 1, { type: 'addedGang', tile: { ...RED } }, () => 0);
    expect(doneNoWin.pendingClaims).toBeNull();
    expect(doneNoWin.players[1]!.melds[0]!.kind).toBe('gang');
    expect(doneNoWin.scoreEvents.some((e) => e.kind === 'gang' && e.gang === 'added')).toBe(true);

    const sNoRed = hzSession({
      rules: hzRules({ hongzhong: { meldable: true } }),
      hands: [[], [t(1, 9)], waitingRed, []],
      melds: [[], [peng], [], []],
      currentPlayer: 1,
    });
    expect(() =>
      applyMahjongAction(sNoRed, 1, { type: 'addedGang', tile: { ...RED } }, () => 0),
    ).toThrow(/没有可补杠的牌/);
    expect(sNoRed.pendingClaims).toBeNull();
    expect(sNoRed.players[1]!.melds[0]!.kind).toBe('peng');
  });
});

describe('S5 红中字牌杠分/杠上炮/结算与番型根', () => {
  function redGangShootSession(rules: MahjongRulesConfig, extraWaiters = 0): MahjongSession {
    const waiting5m = H('123m456m789p111p5m');
    return hzSession({
      rules,
      hands: [[...H('中中中中9p')], waiting5m, extraWaiters > 0 ? waiting5m : [], []],
      wall: [t(0, 5), ...createMahjongDeck().slice(52)],
    });
  }

  it('红中字牌暗杠后补非红中打出被胡：transfer/refund ref 指向红中字牌 gang 且零和', () => {
    const rules = hzRules({
      hongzhong: { meldable: true },
      top: { gangTransfer: 'toEachWinner' },
    });
    const s = redGangShootSession(rules);
    let cur = applyMahjongAction(s, 0, { type: 'concealedGang', tile: { ...RED } }, () => 0);
    expect(cur.lastDraw).toMatchObject({ seat: 0, tile: t(0, 5), fromKong: true });
    cur = applyMahjongAction(cur, 0, { type: 'discard', tile: t(0, 5) }, () => 0);
    expect(cur.pendingClaims?.gangShootSeq).toBe(1);
    cur = applyMahjongAction(cur, 1, { type: 'claim', claim: 'hu' }, () => 0);
    const gang = cur.scoreEvents.find((e) => e.kind === 'gang')!;
    expect(gang).toMatchObject({ kind: 'gang', tile: RED, gang: 'concealed' });
    const transfer = cur.scoreEvents.find((e) => e.kind === 'transfer' && e.ref === gang.seq);
    expect(transfer).toMatchObject({
      kind: 'transfer',
      fromSeat: 0,
      toSeat: 1,
      amount: 60,
      reason: 'gangShoot',
    });
    const hu = cur.scoreEvents.find((e) => e.kind === 'hu');
    expect(hu?.kind === 'hu' ? hu.items.join('|') : '').toContain('杠上炮');
    cur.endReason = 'threeWinners';
    const result = settleMahjong(finishMahjong(cur, Date.now()));
    expect(result.scoreChanges.reduce((a, b) => a + b.delta, 0)).toBe(0);
  });

  it('gangTransfer=none：退回原付款人(ref 指向红中字牌 gang)；split 双赢家均分', () => {
    const noneRules = hzRules({
      hongzhong: { meldable: true },
      top: { gangTransfer: 'none' },
    });
    const sNone = redGangShootSession(noneRules);
    let cur = applyMahjongAction(sNone, 0, { type: 'concealedGang', tile: { ...RED } }, () => 0);
    cur = applyMahjongAction(cur, 0, { type: 'discard', tile: t(0, 5) }, () => 0);
    cur = applyMahjongAction(cur, 1, { type: 'claim', claim: 'hu' }, () => 0);
    const gangNone = cur.scoreEvents.find((e) => e.kind === 'gang')!;
    expect(gangNone).toMatchObject({ kind: 'gang', tile: RED });
    const refund = cur.scoreEvents.find((e) => e.kind === 'refund' && e.ref === gangNone.seq);
    expect(refund).toMatchObject({ kind: 'refund', reason: 'shootAfterGang', fromSeat: 0 });
    if (refund?.kind === 'refund') {
      expect(refund.toSeats.map((p) => p.amount)).toEqual([20, 20, 20]);
    }
    cur.endReason = 'threeWinners';
    expect(
      settleMahjong(finishMahjong(cur, Date.now())).scoreChanges.reduce((a, b) => a + b.delta, 0),
    ).toBe(0);

    const splitRules = hzRules({
      hongzhong: { meldable: true },
      top: { gangTransfer: 'split' },
    });
    const sSplit = redGangShootSession(splitRules, 1);
    let curS = applyMahjongAction(sSplit, 0, { type: 'concealedGang', tile: { ...RED } }, () => 0);
    curS = applyMahjongAction(curS, 0, { type: 'discard', tile: t(0, 5) }, () => 0);
    expect(curS.pendingClaims?.candidates).toEqual([1, 2]);
    curS = applyMahjongAction(curS, 1, { type: 'claim', claim: 'hu' }, () => 0);
    curS = applyMahjongAction(curS, 2, { type: 'claim', claim: 'hu' }, () => 0);
    const gangSplit = curS.scoreEvents.find((e) => e.kind === 'gang')!;
    const transfers = curS.scoreEvents
      .filter((e) => e.kind === 'transfer' && e.ref === gangSplit.seq)
      .map((e) => (e.kind === 'transfer' ? [e.toSeat, e.amount] : null));
    expect(transfers).toEqual([
      [1, 30],
      [2, 30],
    ]);
    curS.endReason = 'threeWinners';
    expect(
      settleMahjong(finishMahjong(curS, Date.now())).scoreChanges.reduce((a, b) => a + b.delta, 0),
    ).toBe(0);
  });

  it('番型/根/听牌：红中字牌副露不计癞子代位/不计根、计 kongCount/对对胡，听红中口径仍只数手牌', () => {
    const redPeng = makePeng([RED, RED, t(0, 5)], RED, 0, redWordOpts).meld;
    expect(meldHasWildcardSubstitution(redPeng)).toBe(false);

    const ctx = createHzFeatureContext(H('123m456m789m55p'), [
      makeConcealedGang([RED, RED, RED, RED], RED, { wordDragon: true }).meld,
    ], true);
    expect(ctx.hasWildcardMeldSubstitution).toBe(false);
    expect(ctx.kongCount).toBe(1);
    expect(ctx.naturalKongs).toBe(0);

    const rulesRootOn = hzRules({
      hongzhong: { meldable: true },
      top: { rootIncludesKong: true },
    });
    const redGang = makeConcealedGang([RED, RED, RED, RED], RED, { wordDragon: true }).meld;
    const hand = H('123m456m789m55p');
    const decomps = huDecompositions(hand, [redGang], 2, huWildcardOptionsOf(rulesRootOn));
    expect(decomps.length).toBeGreaterThan(0);
    const features = deriveFeatures(
      hand,
      [redGang],
      decomps[0]!,
      t(1, 5),
      EMPTY_HU_CONTEXT,
      rulesRootOn.rootIncludesKong,
      rulesRootOn.hz ?? null,
    );
    expect(features.kongCount).toBe(1);
    expect(features.rootCount).toBe(0);
    const perGangRules = hzRules({
      hongzhong: { meldable: true },
      top: {
        rootIncludesKong: true,
        optionalFans: { ...DEFAULT_CHENGDU_HZ_RULES.optionalFans, perGang: 1 },
      },
    });
    const perGangScore = scoreBestHand({
      hand,
      melds: [redGang],
      lackSuit: 2,
      winningTile: t(1, 5),
      context: EMPTY_HU_CONTEXT,
      rules: perGangRules,
    });
    expect(perGangScore.items.join('|')).toContain('每杠+1');
    expect(perGangScore.items.join('|')).not.toContain('根');

    const pungsHand = H('111m222m333m44m');
    const offRules = hzRules({
      hongzhong: { meldable: true },
      fan: { effectivePatterns: false },
    });
    const scored = scoreBestHand({
      hand: pungsHand,
      melds: [redPeng],
      lackSuit: 2,
      winningTile: t(0, 4),
      context: EMPTY_HU_CONTEXT,
      rules: offRules,
    });
    expect(scored.items.join('|')).toContain('对对胡');
    expect(scored.items.join('|')).not.toContain('清一色');

    const waitHand = H('123m456m789m5p');
    expect(
      tingTiles(waitHand, [redPeng], 2, hzRules({ hongzhong: { meldable: true } })),
    ).toContainEqual(t(1, 5));
    const s = hzSession({
      rules: hzRules({ hongzhong: { meldable: true } }),
      hands: [[], waitHand, [], []],
      melds: [[], [redPeng], [], []],
    });
    expect(checkHu(s, 1, t(1, 5), false).ok).toBe(true);

    // D10：听牌红中候选仍只数手牌红中 <4（己方红中碰 3 + 手牌 1 红 ⇒ 仍列红中）
    const oneRedHand = H('123m456m789m中');
    expect(
      tingTiles(oneRedHand, [redPeng], 2, hzRules({ hongzhong: { meldable: true } })),
    ).toContainEqual(RED);
  });
});
