import { describe, expect, it } from 'vitest';
import {
  parseMahjongRules,
  tileType,
  type MahjongMeldView,
  type SxRulesConfig,
  type Tile,
} from '@fight-the-landlord/protocol';
import { createMahjongSession, finishMahjong, type MahjongSession } from '../session';
import { applyMahjongAction, autoAction, timeoutMahjong } from '../actions';
import { settleMahjong } from '../settle';
import { checkHu, claimCandidates, isForcedHu } from '../claims';
import { isTing, tingTiles } from '../ting';
import { createSxDeck, SX_WALL_AFTER_DEAL } from './deck';
import { sxHuDecompositions } from './hu';
import { sxScoreBestHand, sxTingTiles } from './score';
import { sxCanGangFromDiscard, sxCanPeng, sxCheckHu, sxGangWallOk } from './claims';

const t = (s: 0 | 1 | 2 | 3 | 4, r: number): Tile => ({ s, r });
const E = t(3, 1);
const S = t(3, 2);
const W = t(3, 3);
const N = t(3, 4);
const Z = t(4, 1);
const F = t(4, 2);
const B = t(4, 3);

function rules(sx: Record<string, unknown> = {}) {
  return parseMahjongRules({ preset: 'shanxi', sx });
}

function sxOf(sx: Record<string, unknown> = {}): SxRulesConfig {
  return rules(sx).sx!;
}

function ctx(over: Partial<Parameters<typeof sxScoreBestHand>[0]> = {}) {
  return {
    hand: [] as Tile[],
    melds: [] as MahjongMeldView[],
    context: {
      selfDraw: false,
      winAfterKong: false,
      robbingKong: false,
      haiDi: false,
      winningTile: t(0, 1),
    },
    rules: sxOf(),
    ...over,
  };
}

function pingHand(): Tile[] {
  // 万123 + 万456 + 筒789 + 条111 + 筒22 → 平胡（非一条龙/清一色）
  return [
    t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6),
    t(1, 7), t(1, 8), t(1, 9),
    t(2, 1), t(2, 1), t(2, 1), t(1, 2), t(1, 2),
  ];
}

function make(overSx: Record<string, unknown> = {}, baseScore = 10): MahjongSession {
  const s = createMahjongSession({
    roomCode: 'SX',
    baseScore,
    players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isBot: false })),
    rules: rules(overSx),
    variant: 'sx',
    random: () => 0,
    testWall: createSxDeck(),
  });
  s.players.forEach((p) => {
    p.hand = [];
    p.melds = [];
    p.discards = [];
    p.huHistory = [];
    p.hu = null;
    p.isOut = false;
    p.declaredTing = false;
  });
  s.wall = Array.from({ length: 20 }, () => t(2, 9));
  s.wallCount = s.wall.length;
  s.state = 'play';
  s.currentPlayer = 0;
  s.lastDraw = { seat: 0, tile: t(2, 8), fromKong: false };
  s.dealerSeat = 0;
  return s;
}

function feed(s: MahjongSession): MahjongSession {
  s.players[1]!.hand = [t(0, 4), t(0, 5), t(0, 6), t(1, 4), t(1, 5), t(1, 6), t(2, 4), t(2, 5), t(2, 6), E, S, W, N];
  s.players[2]!.hand = [...s.players[1]!.hand];
  s.players[3]!.hand = [...s.players[1]!.hand];
  return s;
}

function totalTiles(s: MahjongSession): number {
  let n = s.wall.length;
  for (const p of s.players) {
    n += p.hand.length + p.discards.length;
    for (const m of p.melds) n += m.tiles.length;
  }
  return n;
}

function countsOk(s: MahjongSession): boolean {
  const counts = new Map<number, number>();
  const add = (tile: Tile) => counts.set(tileType(tile), (counts.get(tileType(tile)) ?? 0) + 1);
  for (const tile of s.wall) add(tile);
  for (const p of s.players) {
    for (const tile of p.hand) add(tile);
    for (const tile of p.discards) add(tile);
    for (const m of p.melds) for (const tile of m.tiles) add(tile);
  }
  return [...counts.values()].every((n) => n <= 4);
}

describe('sx 牌堆/会话/分派', () => {
  it('136 张发牌 4×13+84；庄家首摸后墙 83；variant=sx/lackSuit=null', () => {
    const deck = createSxDeck();
    expect(deck).toHaveLength(136);
    const s = createMahjongSession({
      roomCode: 'S',
      baseScore: 10,
      players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isBot: false })),
      rules: rules(),
      variant: 'sx',
      random: () => 0,
      testWall: deck,
    });
    expect(s.variant).toBe('sx');
    expect(s.state).toBe('play');
    expect(s.dealerSeat).toBe(0);
    expect(s.players.map((p) => p.hand.length)).toEqual([14, 13, 13, 13]);
    expect(s.players.every((p) => p.lackSuit === null && p.declaredTing === false)).toBe(true);
    expect(s.wall).toHaveLength(SX_WALL_AFTER_DEAL - 1);
    expect(SX_WALL_AFTER_DEAL).toBe(84);
  });

  it('createMahjongSession 拒绝 variant 与规则 preset 错配', () => {
    const base = {
      roomCode: 'S',
      baseScore: 10,
      players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isBot: false })),
      random: () => 0,
      testWall: createSxDeck(),
    };
    expect(() =>
      createMahjongSession({ ...base, variant: 'sx', rules: parseMahjongRules({ preset: 'chengdu' }) }),
    ).toThrow();
    expect(() =>
      createMahjongSession({ ...base, variant: 'xzdd', rules: rules() }),
    ).toThrow();
  });
});

describe('sx 胡牌/牌型/计分', () => {
  it('标准型含字牌；字牌不能成顺', () => {
    expect(sxHuDecompositions(pingHand(), [], sxOf()).length).toBeGreaterThan(0);
    const bad = [E, S, W, t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8), t(0, 9), t(1, 1), t(1, 1)];
    expect(sxHuDecompositions(bad, [], sxOf())).toHaveLength(0);
  });

  it('twoFiveEight：数牌 2/5/8 作将可胡；1/3/字牌（南/中）作将被拒；七对/十三幺豁免', () => {
    const two = sxOf({ jiangMode: 'twoFiveEight' });
    expect(sxHuDecompositions(pingHand(), [], two).length).toBeGreaterThan(0);
    const pair1 = [t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8), t(0, 9), t(2, 1), t(2, 1), t(2, 1), t(1, 1), t(1, 1)];
    expect(sxHuDecompositions(pair1, [], two)).toHaveLength(0);
    expect(sxHuDecompositions(pair1, [], sxOf())).not.toHaveLength(0);
    const pairNan = [t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8), t(0, 9), t(2, 1), t(2, 1), t(2, 1), S, S];
    expect(sxHuDecompositions(pairNan, [], two)).toHaveLength(0);
    const pairZhong = [t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8), t(0, 9), t(2, 1), t(2, 1), t(2, 1), Z, Z];
    expect(sxHuDecompositions(pairZhong, [], two)).toHaveLength(0);
    const seven = [t(0, 1), t(0, 1), t(0, 2), t(0, 2), t(0, 3), t(0, 3), t(1, 4), t(1, 4), t(1, 5), t(1, 5), t(1, 6), t(1, 6), E, E];
    expect(sxHuDecompositions(seven, [], two).length).toBeGreaterThan(0);
    const orphans = [t(0, 1), t(0, 9), t(1, 1), t(1, 9), t(2, 1), t(2, 9), E, S, W, N, Z, F, B, B];
    expect(sxHuDecompositions(orphans, [], two).length).toBeGreaterThan(0);
  });

  it('fan 模式：平胡/碰碰胡/清一色/字一色/龙套龙/豪华七对/十三幺与优先级', () => {
    expect(sxScoreBestHand(ctx({ hand: pingHand() })).baseKey).toBe('pingHu');
    const peng = [t(0, 1), t(0, 1), t(0, 1), t(0, 2), t(0, 2), t(0, 2), t(0, 3), t(0, 3), t(0, 3), t(1, 4), t(1, 4), t(1, 4), t(1, 5), t(1, 5)];
    expect(sxScoreBestHand(ctx({ hand: peng })).baseKey).toBe('pengPengHu');
    const qing = [t(0, 1), t(0, 1), t(0, 1), t(0, 2), t(0, 2), t(0, 2), t(0, 3), t(0, 3), t(0, 3), t(0, 4), t(0, 4), t(0, 4), t(0, 5), t(0, 5)];
    expect(sxScoreBestHand(ctx({ hand: qing })).baseKey).toBe('qingYiSe');
    const zi = [E, E, E, S, S, S, W, W, W, Z, Z, Z, F, F];
    const ziScore = sxScoreBestHand(ctx({ hand: zi }));
    expect(ziScore.baseKey).toBe('ziYiSe');
    expect(ziScore.fan).toBe(8);
    const long = [t(0, 1), t(0, 1), t(0, 1), t(0, 1), t(0, 2), t(0, 2), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8), t(0, 9)];
    const longScore = sxScoreBestHand(ctx({ hand: long }));
    expect(longScore.baseKey).toBe('qingLong');
    expect(longScore.fan).toBe(8);
    const hao = [t(0, 1), t(0, 1), t(0, 1), t(0, 1), t(0, 2), t(0, 2), t(0, 3), t(0, 3), t(1, 4), t(1, 4), t(1, 5), t(1, 5), t(1, 6), t(1, 6)];
    expect(sxScoreBestHand(ctx({ hand: hao })).baseKey).toBe('haoHuaQiDui');
    const orphans = [t(0, 1), t(0, 9), t(1, 1), t(1, 9), t(2, 1), t(2, 9), E, S, W, N, Z, F, B, B];
    expect(sxScoreBestHand(ctx({ hand: orphans })).baseKey).toBe('shiSanYao');
  });

  it('fan 附加倍率乘积与 items 首项；不合成旧番表', () => {
    const score = sxScoreBestHand(
      ctx({
        hand: pingHand(),
        rules: sxOf({
          multipliers: { selfDraw: 2, winAfterKong: 3, robbingKong: 4, haiDi: 5 },
        }),
        context: {
          selfDraw: true,
          winAfterKong: true,
          robbingKong: true,
          haiDi: true,
          winningTile: t(0, 3),
        },
      }),
    );
    expect(score.items[0]).toBe('平胡×1');
    expect(score.items).toContain('自摸×2');
    expect(score.items).toContain('杠上开花×3');
    expect(score.items).toContain('抢杠胡×4');
    expect(score.items).toContain('海底×5');
    expect(score.multiplier).toBe(1 * 2 * 3 * 4 * 5);
  });

  it('point 模式：牌面点数/字牌 10/自摸倍率/听牌过滤不可达点数', () => {
    const point = sxOf({ scoringMode: 'point', pointMinSelfDraw: 3, pointMinDiscardWin: 6 });
    const score = sxScoreBestHand(
      ctx({
        hand: pingHand(),
        rules: point,
        context: {
          selfDraw: true, winAfterKong: false, robbingKong: false, haiDi: false,
          winningTile: t(0, 3),
        },
      }),
    );
    expect(score.fan).toBe(3);
    expect(score.multiplier).toBe(6);
    expect(score.items).toEqual(['点数×3', '自摸×2']);
    const honorScore = sxScoreBestHand(
      ctx({
        hand: pingHand(),
        rules: point,
        context: {
          selfDraw: false, winAfterKong: false, robbingKong: false, haiDi: false,
          winningTile: E,
        },
      }),
    );
    expect(honorScore.fan).toBe(10);
    expect(honorScore.multiplier).toBe(10);
    // point 模式抢杠须在 items 留下「抢杠胡」标记（客户端结算按此识别）
    const pointRob = sxScoreBestHand(
      ctx({
        hand: pingHand(),
        rules: point,
        context: {
          selfDraw: false, winAfterKong: false, robbingKong: true, haiDi: false,
          winningTile: t(0, 3),
        },
      }),
    );
    expect(pointRob.items).toContain('抢杠胡×1');
    // 副露已占满 4 张同牌 ⇒ 不再算听牌（防死听）
    const meldsDead: MahjongMeldView[] = [
      { kind: 'peng', tiles: [t(1, 5), t(1, 5), t(1, 5)], fromSeat: 1 },
    ];
    const handDead = [
      t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6),
      t(2, 7), t(2, 8), t(2, 9), t(1, 5),
    ];
    expect(sxTingTiles(handDead, meldsDead, sxOf())).toEqual([]);
    // 听 1 筒（1 点）在默认门槛下不可达
    const handWait1 = [t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8), t(0, 9), t(2, 1), t(2, 1), t(2, 1), t(1, 1)];
    expect(sxTingTiles(handWait1, [], point)).toEqual([]);
    expect(sxTingTiles(handWait1, [], sxOf({ scoringMode: 'point', pointMinSelfDraw: 1 }))).toEqual([t(1, 1)]);
  });

  it('缺门：候选胡牌张加入后 14 张全牌判定（补回最后缺门张不算听/胡）', () => {
    const lack = sxOf({ lackMode: 'requireOne' });
    // 万+条+筒三门齐 → 不满足缺门
    const threeSuits = [t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8), t(0, 9), t(2, 1), t(2, 1), t(2, 1), t(1, 1), t(1, 1)];
    expect(sxHuDecompositions(threeSuits, [], lack).length).toBeGreaterThan(0);
    const s = make({ lackMode: 'requireOne' });
    s.players[0]!.hand = [...threeSuits];
    s.lastDraw = { seat: 0, tile: t(1, 1), fromKong: false };
    const res = sxCheckHu(s, 0, t(1, 1), true);
    expect(res.ok).toBe(false);
    // 只有万+条（缺筒）→ 可胡
    const twoSuits = [t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8), t(0, 9), t(2, 1), t(2, 1), t(2, 1), t(2, 2), t(2, 2)];
    s.players[0]!.hand = [...twoSuits];
    s.lastDraw = { seat: 0, tile: t(2, 2), fromKong: false };
    expect(sxCheckHu(s, 0, t(2, 2), true).ok).toBe(true);
    // 13 张缺筒手牌听 1 筒（补回筒会三门齐）→ 不计入听牌
    const handWaitSuit = [t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8), t(0, 9), t(2, 1), t(2, 1), t(2, 1), t(1, 1)];
    expect(sxTingTiles(handWaitSuit, [], lack)).toEqual([]);
    expect(sxTingTiles(handWaitSuit, [], sxOf())).toEqual([t(1, 1)]);
  });
});

describe('sx 报听/动作/结算', () => {
  it('报听 required：未报听不能胡；declareTing 锁定手牌且只能打摸牌；报听后不能碰/杠', () => {
    const s = feed(make({ tingMode: 'required' }));
    s.players[0]!.hand = [t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8), t(0, 9), t(2, 1), t(2, 1), t(2, 1), t(1, 1), t(2, 8)];
    s.lastDraw = { seat: 0, tile: t(2, 8), fromKong: false };
    // 未报听，自摸 1 筒也不能胡
    const before = clone(s);
    before.players[0]!.hand = [t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8), t(0, 9), t(2, 1), t(2, 1), t(2, 1), t(1, 1), t(1, 1)];
    expect(sxCheckHu(before, 0, t(1, 1), true).ok).toBe(false);
    // 用 9 筒报听
    const after = applyMahjongAction(s, 0, { type: 'declareTing', tile: t(2, 8) }, () => 0);
    expect(after.players[0]!.declaredTing).toBe(true);
    expect(after.players[0]!.discards).toEqual([t(2, 8)]);
    expect(after.state).toBe('play');
    expect(after.currentPlayer).toBe(1);
    // 报听后轮到 0 摸牌，只能打刚摸的牌
    const ting = clone(after);
    ting.currentPlayer = 0;
    ting.state = 'play';
    ting.players[0]!.hand.push(t(1, 1));
    ting.lastDraw = { seat: 0, tile: t(1, 1), fromKong: false };
    expect(() => applyMahjongAction(ting, 0, { type: 'discard', tile: t(0, 1) }, () => 0)).toThrow();
    expect(() => applyMahjongAction(ting, 0, { type: 'concealedGang', tile: t(1, 1) }, () => 0)).toThrow();
    const won = applyMahjongAction(ting, 0, { type: 'selfDrawHu' }, () => 0);
    expect(won.state).toBe('ended');
    expect(won.endReason).toBe('win');
    // 非 required 模式 declareTing 被拒
    const normal = feed(make());
    normal.players[0]!.hand = [t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8), t(0, 9), t(2, 1), t(2, 1), t(2, 1), t(1, 1), t(2, 8)];
    expect(() =>
      applyMahjongAction(normal, 0, { type: 'declareTing', tile: t(2, 8) }, () => 0),
    ).toThrow();
  });

  it('自动决策在 required 模式自动报听，不软锁', () => {
    const s = feed(make({ tingMode: 'required' }));
    s.players[0]!.hand = [t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8), t(0, 9), t(2, 1), t(2, 1), t(2, 1), t(1, 1), t(2, 8)];
    s.lastDraw = { seat: 0, tile: t(2, 8), fromKong: false };
    expect(autoAction(s, 0).type).toBe('declareTing');
  });

  it('一炮多响/截胡：allowMultiWin=false 最近者胡；true 多赢家各收一份', () => {
    const run = (allowMultiWin: boolean) => {
      const s = feed(make({ allowMultiWin }));
      s.dealerSeat = 3;
      s.players[0]!.hand = [t(1, 1), t(1, 4), t(1, 5), t(1, 6), t(2, 4), t(2, 5), t(2, 6), E, S, W, N, Z, F, B];
      s.lastDraw = { seat: 0, tile: t(1, 1), fromKong: false };
      s.players[1]!.hand = winnerWait(1);
      s.players[2]!.hand = winnerWait(1);
      s.players[3]!.hand = [t(0, 4), t(0, 5), t(0, 6), t(1, 4), t(1, 5), t(1, 6), t(2, 4), t(2, 5), t(2, 6), E, S, W, N];
      let after = applyMahjongAction(s, 0, { type: 'discard', tile: t(1, 1) }, () => 0);
      after = applyMahjongAction(after, 1, { type: 'claim', claim: 'hu' }, () => 0);
      after = applyMahjongAction(after, 2, { type: 'claim', claim: 'hu' }, () => 0);
      expect(after.state).toBe('ended');
      return Object.fromEntries(settleMahjong(after).scoreChanges.map((c) => [c.seat, c.delta]));
    };
    expect(run(false)).toEqual({ 0: -10, 1: 10, 2: 0, 3: 0 });
    expect(run(true)).toEqual({ 0: -20, 1: 10, 2: 10, 3: 0 });
  });

  it('报听后不能碰/杠', () => {
    const s = feed(make({ tingMode: 'required' }));
    s.players[1]!.hand = [t(1, 5), t(1, 5), t(1, 5), t(0, 4), t(0, 5), t(0, 6), t(2, 4), t(2, 5), t(2, 6), E, S, W, N];
    s.players[1]!.declaredTing = true;
    expect(sxCanPeng(s, 1, t(1, 5))).toBe(false);
    expect(sxCanGangFromDiscard(s, 1, t(1, 5))).toBe(false);
    s.players[1]!.declaredTing = false;
    expect(sxCanPeng(s, 1, t(1, 5))).toBe(true);
    expect(sxCanGangFromDiscard(s, 1, t(1, 5))).toBe(true);
  });

  it('点炮/包牌/庄家倍率支付与零和（未听包三家 vs 已听三家各付）', () => {
    const winnerHand = winnerWait(1);
    const setup = (sx: Record<string, unknown>, discarderTing: boolean, dealerSeat = 0) => {
      const s = feed(make(sx));
      s.dealerSeat = dealerSeat;
      s.players[0]!.hand = [t(1, 1), t(1, 4), t(1, 5), t(1, 6), t(2, 4), t(2, 5), t(2, 6), E, S, W, N, Z, F, B];
      s.players[0]!.declaredTing = discarderTing;
      s.lastDraw = { seat: 0, tile: t(1, 1), fromKong: false };
      s.players[1]!.hand = [...winnerHand];
      s.players[1]!.declaredTing = true;
      s.players[2]!.hand = [t(0, 4), t(0, 5), t(0, 6), t(1, 4), t(1, 5), t(1, 6), t(2, 4), t(2, 5), t(2, 6), E, S, W, N];
      s.players[3]!.hand = [...s.players[2]!.hand];
      return s;
    };
    // 普通点炮：放炮者付一份（底分 10，平胡 1× = 10）
    let s = setup({}, false, 2);
    let after = applyMahjongAction(s, 0, { type: 'discard', tile: t(1, 1) }, () => 0);
    expect(after.state).toBe('claim');
    after = applyMahjongAction(after, 1, { type: 'claim', claim: 'hu' }, () => 0);
    let st = settleMahjong(after);
    const deltas = Object.fromEntries(st.scoreChanges.map((c) => [c.seat, c.delta]));
    expect(deltas).toEqual({ 0: -10, 1: 10, 2: 0, 3: 0 });

    // 未报听包三家（baopai）
    s = setup({ tingMode: 'required', baopaiMode: 'notReadyPaysAll' }, false, 2);
    after = applyMahjongAction(s, 0, { type: 'discard', tile: t(1, 1) }, () => 0);
    after = applyMahjongAction(after, 1, { type: 'claim', claim: 'hu' }, () => 0);
    st = settleMahjong(after);
    expect(Object.fromEntries(st.scoreChanges.map((c) => [c.seat, c.delta]))).toEqual({
      0: -30, 1: 30, 2: 0, 3: 0,
    });

    // 已报听：除赢家外三家各付一份
    s = setup({ tingMode: 'required', baopaiMode: 'notReadyPaysAll' }, true, 2);
    after = applyMahjongAction(s, 0, { type: 'discard', tile: t(1, 1) }, () => 0);
    after = applyMahjongAction(after, 1, { type: 'claim', claim: 'hu' }, () => 0);
    st = settleMahjong(after);
    expect(Object.fromEntries(st.scoreChanges.map((c) => [c.seat, c.delta]))).toEqual({
      0: -10, 1: 30, 2: -10, 3: -10,
    });

    // 庄家倍率：庄家放炮 ×2
    s = setup({ dealerMultiplier: 2 }, false, 0);
    after = applyMahjongAction(s, 0, { type: 'discard', tile: t(1, 1) }, () => 0);
    after = applyMahjongAction(after, 1, { type: 'claim', claim: 'hu' }, () => 0);
    st = settleMahjong(after);
    expect(Object.fromEntries(st.scoreChanges.map((c) => [c.seat, c.delta]))).toEqual({
      0: -20, 1: 20, 2: 0, 3: 0,
    });
  });

  it('抢杠只抢补杠：被抢者包三家且不产生补杠分', () => {
    const s = feed(make({ allowDiscardWin: true }));
    s.dealerSeat = 2;
    // 0 碰了 5筒，手里有第 4 张 5筒并刚摸到其它牌
    s.players[0]!.melds = [{ kind: 'peng', tiles: [t(1, 5), t(1, 5), t(1, 5)], fromSeat: 1 }];
    s.players[0]!.hand = [t(1, 5), t(0, 4), t(0, 5), t(0, 6), t(1, 4), t(1, 6), t(2, 4), t(2, 5), t(2, 6), E, S];
    s.lastDraw = { seat: 0, tile: t(1, 5), fromKong: false };
    // 1 单钓 5筒
    s.players[1]!.hand = [...winnerWait(5)];
    s.players[2]!.hand = [t(0, 4), t(0, 5), t(0, 6), t(1, 4), t(1, 5), t(1, 6), t(2, 4), t(2, 5), t(2, 6), E, S, W, N];
    s.players[3]!.hand = [...s.players[2]!.hand];
    let after = applyMahjongAction(s, 0, { type: 'addedGang', tile: t(1, 5) }, () => 0);
    expect(after.state).toBe('claim');
    expect(after.pendingClaims?.kind).toBe('rob');
    expect(after.currentPlayer).toBe(0);
    expect(after.scoreEvents.some((e) => e.kind === 'gang')).toBe(false);
    after = applyMahjongAction(after, 1, { type: 'claim', claim: 'hu' }, () => 0);
    expect(after.state).toBe('ended');
    expect(after.endReason).toBe('win');
    const st = settleMahjong(after);
    // 抢杠默认倍率 ×2：per = 10 × 2 = 20，包三家 = 60
    expect(Object.fromEntries(st.scoreChanges.map((c) => [c.seat, c.delta]))).toEqual({
      0: -60, 1: 60, 2: 0, 3: 0,
    });
    expect(after.scoreEvents.some((e) => e.kind === 'gang')).toBe(false);
  });

  it('杠/流局：动态阈值 T=2*(stacks+perGang*gangCount)；临界 ±1；流局退杠', () => {
    const s = make();
    const r = s.rules.sx!;
    expect(r.drawWallStacks).toBe(7);
    s.wall = Array.from({ length: 16 }, () => t(2, 9));
    expect(sxGangWallOk(s, r)).toBe(false); // 16 > 16 false
    s.wall = Array.from({ length: 17 }, () => t(2, 9));
    expect(sxGangWallOk(s, r)).toBe(true); // 17 > 16 true
    s.wall = Array.from({ length: 14 }, () => t(2, 9));
    s.wallCount = 14;
    s.players[0]!.hand = [t(0, 1), t(0, 2), t(0, 3), t(1, 1), t(1, 2), t(1, 3), t(2, 1), t(2, 2), t(2, 3), E, S, W, N, Z];
    s.lastDraw = { seat: 0, tile: Z, fromKong: false };
    for (const seat of [1, 2, 3]) s.players[seat]!.hand = [t(0, 4), t(0, 5), t(0, 6), t(1, 4), t(1, 5), t(1, 6), t(2, 4), t(2, 5), t(2, 6), E, S, W];
    const ended = applyMahjongAction(s, 0, { type: 'discard', tile: Z }, () => 0);
    expect(ended.state).toBe('ended');
    expect(ended.endReason).toBe('wallEmpty');
    expect(ended.liuju).toBe(true);
    const st = settleMahjong(ended);
    expect(st.liuju).toBe(true);
    expect(st.variant).toBe('sx');
    expect(st.rulesPreset).toBe('shanxi');
    expect(st.burn).toEqual([]);
    expect(st.lackSuits).toEqual([null, null, null, null]);

    // 流局退杠
    const refund = make({ refundGangOnDraw: true });
    refund.players[0]!.melds = [{ kind: 'angang', tiles: [t(2, 9), t(2, 9), t(2, 9), t(2, 9)] }];
    refund.scoreEvents = [
      { kind: 'gang', seq: 1, seat: 0, gang: 'concealed', tile: t(2, 9), payers: [
        { seat: 1, amount: 20 }, { seat: 2, amount: 20 }, { seat: 3, amount: 20 },
      ] },
    ];
    refund.state = 'ended';
    refund.endReason = 'wallEmpty';
    const sr = settleMahjong(refund);
    expect(sr.events.some((e) => e.kind === 'refund' && e.reason === 'drawRefund')).toBe(true);
    expect(sr.scoreChanges.every((c) => c.delta === 0)).toBe(true);
  });

  it('分派入口：checkHu/tingTiles/isTing/isForcedHu/finishMahjong 对 sx 生效', () => {
    const s = feed(make());
    s.players[0]!.hand = [t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(1, 7), t(1, 8), t(1, 9), t(2, 1), t(2, 1), t(2, 1), t(1, 2), t(1, 2)];
    s.lastDraw = { seat: 0, tile: t(1, 2), fromKong: false };
    expect(checkHu(s, 0, t(1, 2), true).ok).toBe(true);
    const handWait = [t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(1, 7), t(1, 8), t(1, 9), t(2, 1), t(2, 1), t(2, 1), t(1, 2)];
    expect(tingTiles(handWait, [], null, rules())).toEqual([t(1, 2)]);
    expect(isTing(handWait, [], null, rules())).toBe(true);
    s.wall = Array.from({ length: 2 }, () => t(2, 9));
    expect(isForcedHu(s, 0, t(1, 2))).toBe(false);
    s.pendingClaims = {
      kind: 'claim', discard: t(3, 3), fromSeat: 1, candidates: [], responses: [],
    };
    expect(claimCandidates(s)).toEqual([]);
    s.pendingClaims = null;
    s.players[0]!.huHistory = [
      { seat: 0, fromSeat: null, tile: t(1, 2), fan: 1, multiplier: 1, items: ['平胡×1'], selfDraw: true },
    ];
    const ended = finishMahjong(s, 100);
    expect(ended.state).toBe('ended');
    expect(ended.endReason).toBe('win');
    expect(ended.winnerSeats).toEqual([0]);
  });

  it('性质：随机动作序列（默认规则）牌数守恒、零和、自动推进到终局', () => {
    for (let seed = 0; seed < 8; seed += 1) {
      let a = seed + 1;
      const rnd = () => {
        a = (a * 1664525 + 1013904223) >>> 0;
        return a / 4294967296;
      };
      let s = createMahjongSession({
        roomCode: `P${seed}`,
        baseScore: 10,
        players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isBot: false })),
        rules: rules(),
        variant: 'sx',
        random: rnd,
        testWall: createSxDeck(),
      });
      let steps = 0;
      while (s.state !== 'ended' && steps < 400) {
        steps += 1;
        if (s.state === 'play') {
          s = applyMahjongAction(s, s.currentPlayer, autoAction(s, s.currentPlayer), rnd);
        } else if (s.state === 'claim') {
          s = timeoutMahjong(s, rnd);
        } else {
          break;
        }
      }
      expect(s.state, `seed ${seed} ended within steps`).toBe('ended');
      expect(totalTiles(s), `seed ${seed} 136 牌守恒`).toBe(136);
      expect(countsOk(s), `seed ${seed} 各牌≤4`).toBe(true);
      const st = settleMahjong(s);
      expect(st.scoreChanges.reduce((sum, c) => sum + c.delta, 0)).toBe(0);
    }
  });
});

function winnerWait(r: number): Tile[] {
  // 万123 + 万456 + 筒789 + 条111 + 单钓筒 r → 平胡
  return [
    t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6),
    t(1, 7), t(1, 8), t(1, 9),
    t(2, 1), t(2, 1), t(2, 1), t(1, r),
  ];
}

function clone(s: MahjongSession): MahjongSession {
  return JSON.parse(JSON.stringify(s)) as MahjongSession;
}
