import { describe, expect, it } from 'vitest';
import type { MahjongRulesConfig, MahjongVariant, Tile } from '@fight-the-landlord/protocol';
import { createMahjongDeck } from './deck';
import { DEFAULT_CHENGDU_HZ_RULES, DEFAULT_CHENGDU_RULES } from './rules';
import { createMahjongSession, type MahjongSession } from './session';
import { canGangFromDiscard, canPeng, claimCandidates } from './claims';
import { applyMahjongAction } from './actions';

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

function setRules(patch: {
  hongzhong?: Partial<NonNullable<MahjongRulesConfig['hz']>['hongzhong']>;
  wildcard?: Partial<NonNullable<MahjongRulesConfig['hz']>['wildcard']>;
}): MahjongRulesConfig {
  const base = DEFAULT_CHENGDU_HZ_RULES;
  const hz = base.hz!;
  return {
    ...base,
    hz: {
      hongzhong: { ...hz.hongzhong, ...(patch.hongzhong ?? {}) },
      wildcard: { ...hz.wildcard, ...(patch.wildcard ?? {}) },
      fan: { ...hz.fan },
      other: { ...hz.other },
    },
  };
}

function hzSession(
  rules: MahjongRulesConfig,
  hands: Tile[][],
  over: { variant?: MahjongVariant; currentPlayer?: number } = {},
): MahjongSession {
  const s = createMahjongSession({
    roomCode: 'HZG',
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
  s.state = 'play';
  s.currentPlayer = over.currentPlayer ?? 0;
  s.wall = createMahjongDeck().slice(52);
  s.wallCount = s.wall.length;
  s.lastDraw = null;
  s.lastDiscard = null;
  s.pendingClaims = null;
  return s;
}

function openRedDiscardWindow(s: MahjongSession): void {
  s.state = 'claim';
  s.pendingClaims = {
    kind: 'claim',
    discard: { ...RED },
    fromSeat: 0,
    candidates: [],
    responses: [],
    fanBySeat: {},
  };
  s.pendingClaims.candidates = claimCandidates(s);
}

describe('默认红中响应门控（discardMeldable=false）', () => {
  it('红中弃牌即使手有 2/3 张红中：canPeng/canGangFromDiscard=false，claimCandidates 为空', () => {
    const s = hzSession(DEFAULT_CHENGDU_HZ_RULES, [[], H('中中中123m456m789m'), [], []]);
    expect(canPeng(s, 1, RED)).toBe(false);
    expect(canGangFromDiscard(s, 1, RED)).toBe(false);
    openRedDiscardWindow(s);
    expect(s.pendingClaims!.candidates).toEqual([]);
  });

  it('普通数牌碰/直杠不受影响', () => {
    const s = hzSession(DEFAULT_CHENGDU_HZ_RULES, [
      [],
      H('555p555m12345m'),
      [],
      [],
    ]);
    expect(canPeng(s, 1, t(1, 5))).toBe(true);
    expect(canGangFromDiscard(s, 1, t(1, 5))).toBe(true);
  });

  it('discardMeldable=true（含 meldable/discardable）时红中弃牌可碰/直杠', () => {
    const rules = setRules({
      hongzhong: { discardable: true, meldable: true, discardMeldable: true },
    });
    const s = hzSession(rules, [[], H('中中中123m456m789m'), [], []]);
    expect(canPeng(s, 1, RED)).toBe(true);
    expect(canGangFromDiscard(s, 1, RED)).toBe(true);
    openRedDiscardWindow(s);
    expect(s.pendingClaims!.candidates).toEqual([1]);
  });
});

describe('红中暗杠/补杠门控（meldable=false）', () => {
  it('默认 meldable=false：concealedGang/addedGang 红中抛 ProtocolError', () => {
    const s = hzSession(DEFAULT_CHENGDU_HZ_RULES, [
      H('中中中中123m456m789m'),
      [],
      [],
      [],
    ]);
    expect(() =>
      applyMahjongAction(s, 0, { type: 'concealedGang', tile: { ...RED } }, () => 0),
    ).toThrow();

    const s2 = hzSession(DEFAULT_CHENGDU_HZ_RULES, [H('中123m456m789m'), [], [], []]);
    s2.players[0]!.melds = [
      { kind: 'peng', tiles: [{ ...RED }, { ...RED }, { ...RED }] },
    ];
    expect(() =>
      applyMahjongAction(s2, 0, { type: 'addedGang', tile: { ...RED } }, () => 0),
    ).toThrow();
  });

  it('meldable=true + 4 天然红中：concealedGang 基本路径不抛且移除 4 红中', () => {
    const rules = setRules({ hongzhong: { meldable: true } });
    const s = hzSession(rules, [H('中中中中123m456m789m'), [], [], []]);
    const next = applyMahjongAction(
      s,
      0,
      { type: 'concealedGang', tile: { ...RED } },
      () => 0,
    );
    const p = next.players[0]!;
    expect(p.hand.filter((x) => x.s === 4 && x.r === 1)).toHaveLength(0);
    expect(p.melds[0]).toMatchObject({ kind: 'angang' });
    expect(p.melds[0]!.tiles).toHaveLength(4);
    expect(next.wall.length).toBe(55); // 56 -1 补牌
  });
});
