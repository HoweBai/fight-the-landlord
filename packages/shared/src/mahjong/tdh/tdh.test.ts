import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TUIDAOHU_RULES,
  parseMahjongRules,
  type MahjongMeldView,
  type Tile,
} from '@fight-the-landlord/protocol';
import { createMahjongSession, type MahjongSession } from '../session';
import { createTdhDeck, dealTdh, TDH_WALL_AFTER_DEAL } from './deck';
import { tdhHuDecompositions, isTdhSevenPairs, isTdhThirteenOrphans } from './hu';
import { scoreTdhBestHand, tdhTingTiles } from './score';
import { applyMahjongAction, autoAction, timeoutMahjong } from '../actions';
import { settleMahjong } from '../settle';

const t = (s: 0 | 1 | 2 | 3 | 4, r: number): Tile => ({ s, r });
const E = t(3, 1);
const S = t(3, 2);
const W = t(3, 3);
const N = t(3, 4);
const Z = t(4, 1);
const F = t(4, 2);
const B = t(4, 3);

function rules(tdh: Record<string, unknown> = {}) {
  return parseMahjongRules({ preset: 'tuidaohu', tdh });
}

function ctx(over: Partial<Parameters<typeof scoreTdhBestHand>[0]> = {}) {
  return {
    hand: [] as Tile[],
    melds: [] as MahjongMeldView[],
    context: { selfDraw: false, winAfterKong: false, shootAfterKong: false, robbingKong: false, haiDi: false },
    rules: DEFAULT_TUIDAOHU_RULES.tdh!,
    ...over,
  };
}

describe('tdh 牌堆/会话', () => {
  it('136 张、34 类型各 4；发牌 4×13 + 84；庄家首摸后墙 83', () => {
    const deck = createTdhDeck();
    expect(deck).toHaveLength(136);
    const counts = new Map<string, number>();
    for (const tile of deck) counts.set(`${tile.s}-${tile.r}`, (counts.get(`${tile.s}-${tile.r}`) ?? 0) + 1);
    expect(counts.size).toBe(34);
    expect([...counts.values()].every((n) => n === 4)).toBe(true);
    const deal = dealTdh(() => 0.5, deck);
    expect(deal.hands).toHaveLength(4);
    expect(deal.hands.every((h) => h.length === 13)).toBe(true);
    expect(deal.wall).toHaveLength(TDH_WALL_AFTER_DEAL);
    expect(deal.wall).toHaveLength(84);

    const s = createMahjongSession({
      roomCode: 'T',
      baseScore: 10,
      players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isBot: false })),
      rules: rules(),
      variant: 'tdh',
      random: () => 0,
      testWall: deck,
    });
    expect(s.variant).toBe('tdh');
    expect(s.state).toBe('play');
    expect(s.dealerSeat).toBe(0);
    expect(s.players.map((p) => p.hand.length)).toEqual([14, 13, 13, 13]);
    expect(s.players.every((p) => p.lackSuit === null)).toBe(true);
    expect(s.wall).toHaveLength(83);
    expect(s.lastDraw).toMatchObject({ seat: 0, fromKong: false });
  });
});

describe('tdh 胡牌与倍数', () => {
  it('字牌不能组成顺子', () => {
    const hand = [E, S, W, t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8), t(0, 9), t(1, 1), t(1, 1)];
    expect(tdhHuDecompositions(hand, [])).toHaveLength(0);
  });

  it('标准型/鸡胡 + 门清倍率；碰碰胡、清一色、混碰、字一色、小/大三元、大四喜', () => {
    const ping = scoreTdhBestHand(
      ctx({ hand: [t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8), t(0, 9), t(1, 1), t(1, 1), t(1, 1), t(2, 2), t(2, 2)] }),
    );
    expect(ping.baseKey).toBe('jiHu');
    expect(ping.fan).toBe(1);
    expect(ping.multiplier).toBe(2); // 门清 ×2
    expect(ping.items[0]).toBe('鸡胡×1');
    expect(ping.items).toContain('门清×2');

    const peng = scoreTdhBestHand(
      ctx({ hand: [t(0, 1), t(0, 1), t(0, 1), t(0, 2), t(0, 2), t(0, 2), t(0, 3), t(0, 3), t(0, 3), t(1, 4), t(1, 4), t(1, 4), t(1, 5), t(1, 5)] }),
    );
    expect(peng.baseKey).toBe('pengPengHu');
    expect(peng.fan).toBe(2);

    const qing = scoreTdhBestHand(
      ctx({ hand: [t(0, 1), t(0, 1), t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 7), t(0, 8), t(0, 9), t(0, 9), t(0, 9)] }),
    );
    expect(qing.baseKey).toBe('qingYiSe');
    expect(qing.fan).toBe(4);

    const hunPeng = scoreTdhBestHand(
      ctx({ hand: [t(0, 1), t(0, 1), t(0, 1), t(0, 2), t(0, 2), t(0, 2), t(0, 3), t(0, 3), t(0, 3), E, E, E, t(0, 5), t(0, 5)] }),
    );
    expect(hunPeng.baseKey).toBe('hunPeng');
    expect(hunPeng.fan).toBe(4);

    const zi = scoreTdhBestHand(
      ctx({ hand: [E, E, E, S, S, S, W, W, W, Z, Z, Z, F, F] }),
    );
    expect(zi.baseKey).toBe('ziYiSe');
    expect(zi.fan).toBe(8);

    const xiaoSan = scoreTdhBestHand(
      ctx({ hand: [Z, Z, Z, F, F, F, B, B, t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6)] }),
    );
    expect(xiaoSan.baseKey).toBe('xiaoSanYuan');
    expect(xiaoSan.fan).toBe(6);

    const daSan = scoreTdhBestHand(
      ctx({ hand: [Z, Z, Z, F, F, F, B, B, B, t(0, 1), t(0, 2), t(0, 3), t(0, 9), t(0, 9)] }),
    );
    expect(daSan.baseKey).toBe('daSanYuan');
    expect(daSan.fan).toBe(8);

    const daSi = scoreTdhBestHand(
      ctx({ hand: [E, E, E, S, S, S, W, W, W, N, N, N, t(0, 5), t(0, 5)] }),
    );
    expect(daSi.baseKey).toBe('daSiXi');
    expect(daSi.fan).toBe(10);
  });

  it('七对/豪华七对/清七对/十三幺；并列取最大倍数', () => {
    expect(isTdhSevenPairs([t(0, 1), t(0, 1), t(0, 2), t(0, 2), t(0, 3), t(0, 3), t(1, 4), t(1, 4), t(1, 5), t(1, 5), t(1, 6), t(1, 6), E, E])).toBe(true);
    const qi = scoreTdhBestHand(
      ctx({ hand: [t(0, 1), t(0, 1), t(0, 2), t(0, 2), t(0, 3), t(0, 3), t(1, 4), t(1, 4), t(1, 5), t(1, 5), t(1, 6), t(1, 6), E, E] }),
    );
    expect(qi.baseKey).toBe('qiDui');
    expect(qi.fan).toBe(2);

    const hao = scoreTdhBestHand(
      ctx({ hand: [t(0, 1), t(0, 1), t(0, 1), t(0, 1), t(0, 2), t(0, 2), t(0, 3), t(0, 3), t(1, 4), t(1, 4), t(1, 5), t(1, 5), t(1, 6), t(1, 6)] }),
    );
    expect(hao.baseKey).toBe('haoHuaQiDui');
    expect(hao.fan).toBe(4);

    const qingQi = scoreTdhBestHand(
      ctx({ hand: [t(0, 1), t(0, 1), t(0, 2), t(0, 2), t(0, 3), t(0, 3), t(0, 4), t(0, 4), t(0, 5), t(0, 5), t(0, 6), t(0, 6), t(0, 7), t(0, 7)] }),
    );
    expect(qingQi.baseKey).toBe('qingQiDui');
    expect(qingQi.fan).toBe(6);

    expect(isTdhThirteenOrphans([t(0, 1), t(0, 9), t(1, 1), t(1, 9), t(2, 1), t(2, 9), E, S, W, N, Z, F, B, B])).toBe(true);
    const shiSan = scoreTdhBestHand(
      ctx({ hand: [t(0, 1), t(0, 9), t(1, 1), t(1, 9), t(2, 1), t(2, 9), E, S, W, N, Z, F, B, B] }),
    );
    expect(shiSan.baseKey).toBe('shiSanYao');
    expect(shiSan.fan).toBe(10);
  });

  it('附加倍率乘积与触发矩阵（自摸/杠上开花/抢杠/杠上炮/门清/断幺九/全带幺/海底）', () => {
    const hand = [t(0, 2), t(0, 3), t(0, 4), t(0, 3), t(0, 4), t(0, 5), t(1, 4), t(1, 5), t(1, 6), t(2, 6), t(2, 7), t(2, 8), t(1, 5), t(1, 5)];
    const r = rules({ multipliers: { selfDraw: 2, winAfterKong: 3, robbingKong: 4, shootAfterKong: 5, menQing: 2, duanYaoJiu: 2, allYaoJiu: 2, haiDi: 2 } });
    const score = scoreTdhBestHand({
      hand,
      melds: [],
      context: { selfDraw: true, winAfterKong: true, shootAfterKong: false, robbingKong: false, haiDi: true },
      rules: r.tdh!,
    });
    expect(score.fan).toBe(1);
    expect(score.multiplier).toBe(1 * 2 * 3 * 2 * 2 * 2); // 自摸*杠上花*门清*断幺九*海底
    for (const k of ['自摸×2', '杠上开花×3', '门清×2', '断幺九×2', '海底×2']) {
      expect(score.items).toContain(k);
    }
    const rob = scoreTdhBestHand({
      hand: [t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8), t(0, 9), t(1, 1), t(1, 2), t(1, 3), t(1, 9), t(1, 9)],
      melds: [],
      context: { selfDraw: false, winAfterKong: false, shootAfterKong: false, robbingKong: true, haiDi: false },
      rules: r.tdh!,
    });
    expect(rob.items.some((x) => x.includes('抢杠胡'))).toBe(true);
    expect(rob.multiplier).toBe(1 * 4 * 2); // 抢杠 * 门清
  });

  it('全带幺触发、配置 0 回落 1', () => {
    const hand = [t(0, 1), t(0, 2), t(0, 3), t(0, 7), t(0, 8), t(0, 9), t(1, 1), t(1, 1), t(1, 1), E, E, E, t(2, 9), t(2, 9)];
    const score = scoreTdhBestHand(ctx({ hand, rules: rules({ multipliers: { allYaoJiu: 3, menQing: 1 } }).tdh! }));
    expect(score.features.allYaoJiu).toBe(true);
    expect(score.items).toContain('全带幺×3');
    expect(score.multiplier).toBe(1 * 3);
    const disabled = scoreTdhBestHand(ctx({ hand, rules: rules({ fanTable: { jiHu: 0 }, multipliers: { menQing: 1 }, }).tdh! }));
    expect(disabled.fan).toBe(1);
  });

  it('听牌枚举（含字牌候选）', () => {
    const hand = [t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8), t(0, 9), t(1, 1), t(1, 1), t(1, 1), t(2, 1)];
    const tiles = tdhTingTiles(hand, [], DEFAULT_TUIDAOHU_RULES.tdh!);
    expect(tiles.map((x) => `${x.s}-${x.r}`)).toEqual(['2-1']);
  });
});

describe('tdh 动作/结算/分派', () => {
  function make(overTdh: Record<string, unknown> = {}): MahjongSession {
    const s = createMahjongSession({
      roomCode: 'TDH',
      baseScore: 10,
      players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isBot: false })),
      rules: rules(overTdh),
      variant: 'tdh',
      random: () => 0,
      testWall: createTdhDeck(),
    });
    s.players.forEach((p) => {
      p.hand = [];
      p.melds = [];
      p.discards = [];
      p.huHistory = [];
      p.hu = null;
      p.isOut = false;
    });
    s.wall = Array.from({ length: 20 }, () => t(2, 9));
    s.wallCount = s.wall.length;
    s.state = 'play';
    s.currentPlayer = 0;
    s.lastDraw = { seat: 0, tile: t(2, 8), fromKong: false };
    return s;
  }

  it('出牌无响应 → 下家摸牌；牌墙 <= drawWallLeft 摸牌前流局', () => {
    const s = make();
    s.players[0]!.hand = [t(0, 1), t(0, 2), t(0, 3), t(1, 1), t(1, 2), t(1, 3), t(2, 1), t(2, 2), t(2, 3), E, S, W, N, Z];
    s.lastDraw = { seat: 0, tile: Z, fromKong: false };
    s.players[1]!.hand = [t(0, 4), t(0, 5), t(0, 6), t(1, 4), t(1, 5), t(1, 6), t(2, 4), t(2, 5), t(2, 6), E, S, W, N];
    s.players[2]!.hand = [...s.players[1]!.hand];
    s.players[3]!.hand = [...s.players[1]!.hand];
    const after = applyMahjongAction(s, 0, { type: 'discard', tile: Z }, () => 0);
    expect(after.state).toBe('play');
    expect(after.currentPlayer).toBe(1);
    expect(after.wall).toHaveLength(19);
    expect(after.players[1]!.hand).toHaveLength(14);
    expect(after.players[0]!.discards).toHaveLength(1);

    const nearDraw = make();
    nearDraw.wall = Array.from({ length: 10 }, () => t(2, 9));
    nearDraw.wallCount = 10;
    nearDraw.players[0]!.hand = [t(0, 1), t(0, 2), t(0, 3), t(1, 1), t(1, 2), t(1, 3), t(2, 1), t(2, 2), t(2, 3), E, S, W, N, Z];
    for (const seat of [1, 2, 3]) nearDraw.players[seat]!.hand = [t(0, 4), t(0, 5), t(0, 6), t(1, 4), t(1, 5), t(1, 6), t(2, 4), t(2, 5), t(2, 6), E, S, W, N];
    const drawn = applyMahjongAction(nearDraw, 0, { type: 'discard', tile: Z }, () => 0);
    expect(drawn.state).toBe('ended');
    expect(drawn.endReason).toBe('wallEmpty');
    expect(drawn.liuju).toBe(true);
    expect(settleMahjong(drawn).winnerSeats).toEqual([]);
  });

  it('默认只能自摸/抢杠：点炮胡关闭时不胡；开启后点炮胡支付零和', () => {
    const s = make();
    s.players[0]!.hand = [t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8), t(0, 9), E, S, W, N, Z];
    s.dealerSeat = 0;
    // seat1 听 万1：123筒 456筒 789筒 + 111条 + 万1（单吊）
    const waitM1 = [t(1, 1), t(1, 2), t(1, 3), t(1, 4), t(1, 5), t(1, 6), t(1, 7), t(1, 8), t(1, 9), t(2, 1), t(2, 1), t(2, 1), t(0, 1)];
    s.players[1]!.hand = [...waitM1];
    s.players[2]!.hand = [t(2, 2), t(2, 3), t(2, 4), t(2, 5), t(2, 6), t(2, 7), t(2, 8), t(2, 9), t(3, 1), t(3, 1), t(3, 1), t(4, 1), t(4, 1)];
    s.players[3]!.hand = [...s.players[2]!.hand];
    s.players[0]!.hand = [t(0, 1), t(1, 9), t(1, 9), t(2, 5), t(2, 5), t(2, 6), t(2, 6), t(2, 7), t(2, 7), E, S, W, N, Z];
    s.lastDraw = { seat: 0, tile: Z, fromKong: false };

    const off = applyMahjongAction(s, 0, { type: 'discard', tile: t(0, 1) }, () => 0);
    expect(off.variant).toBe('tdh');
    expect(off.state).toBe('play'); // 没有 claim 窗口
    expect(off.currentPlayer).toBe(1);

    const on = make({ allowDiscardWin: true });
    on.players[0]!.hand = [...s.players[0]!.hand];
    on.lastDraw = { seat: 0, tile: Z, fromKong: false };
    on.players[1]!.hand = [...s.players[1]!.hand];
    on.players[2]!.hand = [...s.players[2]!.hand];
    on.players[3]!.hand = [...s.players[3]!.hand];
    const claimWin = applyMahjongAction(on, 0, { type: 'discard', tile: t(0, 1) }, () => 0);
    expect(claimWin.state).toBe('claim');
    expect(claimWin.pendingClaims?.candidates).toContain(1);
    const ended = applyMahjongAction(claimWin, 1, { type: 'claim', claim: 'hu' }, () => 0);
    expect(ended.state).toBe('ended');
    expect(ended.endReason).toBe('win');
    expect(ended.winnerSeats).toEqual([1]);
    const settled = settleMahjong(ended);
    expect(settled.variant).toBe('tdh');
    expect(settled.scoreChanges).toEqual([
      { seat: 0, delta: -20 },
      { seat: 1, delta: 20 },
      { seat: 2, delta: 0 },
      { seat: 3, delta: 0 },
    ]);
    expect(settled.events.some((e) => e.kind === 'hu')).toBe(true);
    expect(settled.revealedHands?.[0]?.seat).toBe(1);
    expect(settled.rulesPreset).toBe('tuidaohu');
  });

  it('自摸胡：三家各付 底×总倍数；autoAction/超时决策不软锁', () => {
    const s = make();
    s.players[0]!.hand = [t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8), t(0, 9), t(1, 1), t(1, 1), t(1, 1), t(2, 2), t(2, 2)];
    s.lastDraw = { seat: 0, tile: t(2, 2), fromKong: false };
    expect(autoAction(s, 0)).toEqual({ type: 'selfDrawHu' });
    const ended = applyMahjongAction(s, 0, { type: 'selfDrawHu' }, () => 0);
    expect(ended.state).toBe('ended');
    expect(ended.endReason).toBe('win');
    const settled = settleMahjong(ended);
    // 鸡胡1 * 自摸2 * 门清2 = 4 → 每家 40
    expect(settled.scoreChanges).toEqual([
      { seat: 0, delta: 120 },
      { seat: 1, delta: -40 },
      { seat: 2, delta: -40 },
      { seat: 3, delta: -40 },
    ]);
    const huEvent = settled.events.find((e) => e.kind === 'hu');
    expect(huEvent && huEvent.kind === 'hu' ? huEvent.payers.every((p) => p.amount === 40) : false).toBe(true);
    expect(settled.fanDetails[0]).toMatchObject({ seat: 0, fan: 1, multiplier: 4 });

    // 非自摸状态：autoAction 弃牌最小牌；timeout 同路径
    const s2 = make();
    s2.players[0]!.hand = [t(2, 9), t(0, 1), t(0, 2), t(1, 1), t(1, 2), t(1, 3), t(2, 1), t(2, 2), t(2, 3), E, S, W, N, Z];
    s2.lastDraw = { seat: 0, tile: t(2, 9), fromKong: false };
    for (const seat of [1, 2, 3]) s2.players[seat]!.hand = [t(0, 4), t(0, 5), t(0, 6), t(1, 4), t(1, 5), t(1, 6), t(2, 4), t(2, 5), t(2, 6), E, S, W, N];
    expect(autoAction(s2, 0)).toEqual({ type: 'discard', tile: t(0, 1) });
    const timed = timeoutMahjong(s2, () => 0);
    expect(timed.currentPlayer).toBe(1);
  });

  it('暗杠/补杠/抢杠（包三家且不产生补杠分；allowRobKong=false 直接补杠）', () => {
    const s = make();
    s.players[0]!.hand = [E, E, E, E, t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8), t(0, 9), t(1, 1), t(1, 1)];
    s.lastDraw = { seat: 0, tile: E, fromKong: false };
    const after = applyMahjongAction(s, 0, { type: 'concealedGang', tile: E }, () => 0);
    expect(after.players[0]!.melds[0]?.kind).toBe('angang');
    expect(after.wall).toHaveLength(19);
    const gang = after.scoreEvents.find((e) => e.kind === 'gang');
    expect(gang && gang.kind === 'gang' ? gang.gang : null).toBe('concealed');
    expect(gang && gang.kind === 'gang' ? gang.payers.map((p) => p.amount) : []).toEqual([20, 20, 20]);

    // 补杠 + 抢杠：被抢者包三家，不产生补杠分
    const rob = make();
    rob.currentPlayer = 1;
    rob.players[1]!.melds = [{ kind: 'peng', tiles: [t(0, 5), t(0, 5), t(0, 5)], fromSeat: 0 }];
    rob.players[1]!.hand = [t(0, 5), t(0, 6), t(0, 7), t(0, 8), t(0, 9), t(1, 1), t(1, 1), t(1, 1), t(2, 2), t(2, 2), t(2, 3)];
    rob.players[0]!.hand = [t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 6), t(0, 7), t(0, 8), t(1, 1), t(1, 1), t(1, 1), t(2, 2), t(2, 3), t(2, 4)];
    // seat0 听 5万？手牌 123万 + 678万 + 111筒 + 234条 + 万5单吊? 需要凑：123万(3)+678万(3)+111筒(3)+234条(3)=12 + 万5 = 13；胡 5万成将
    rob.players[0]!.hand = [t(0, 1), t(0, 2), t(0, 3), t(0, 6), t(0, 7), t(0, 8), t(1, 1), t(1, 1), t(1, 1), t(2, 2), t(2, 3), t(2, 4), t(0, 5)];
    rob.players[2]!.hand = [t(0, 9), t(1, 9), t(1, 8), t(1, 7), t(2, 9), t(2, 8), t(2, 7), t(3, 1), t(3, 1), t(3, 1), t(4, 1), t(4, 1), t(4, 1)];
    rob.players[3]!.hand = [...rob.players[2]!.hand];
    rob.lastDraw = { seat: 1, tile: t(0, 5), fromKong: false };
    const opened = applyMahjongAction(rob, 1, { type: 'addedGang', tile: t(0, 5) }, () => 0);
    expect(opened.state).toBe('claim');
    expect(opened.pendingClaims?.kind).toBe('rob');
    expect(opened.pendingClaims?.candidates).toEqual([0]);
    const ended = applyMahjongAction(opened, 0, { type: 'claim', claim: 'hu' }, () => 0);
    expect(ended.state).toBe('ended');
    expect(ended.endReason).toBe('win');
    expect(ended.scoreEvents.some((e) => e.kind === 'gang')).toBe(false);
    const settled = settleMahjong(ended);
    // 鸡胡1 * 抢杠2 * 门清2 = 4 → 包三家 3×10×4 = 120
    expect(settled.events.find((e) => e.kind === 'hu')).toMatchObject({
      fromSeat: 1,
      payers: [{ seat: 1, amount: 120 }],
    });
    expect(settled.scoreChanges).toEqual([
      { seat: 0, delta: 120 },
      { seat: 1, delta: -120 },
      { seat: 2, delta: 0 },
      { seat: 3, delta: 0 },
    ]);

    const noRob = make({ allowRobKong: false });
    noRob.currentPlayer = 1;
    noRob.players[1]!.melds = [{ kind: 'peng', tiles: [t(0, 5), t(0, 5), t(0, 5)], fromSeat: 0 }];
    noRob.players[1]!.hand = [t(0, 5), t(0, 6), t(0, 7), t(0, 8), t(0, 9), t(1, 1), t(1, 1), t(1, 1), t(2, 2), t(2, 2), t(2, 3)];
    noRob.players[0]!.hand = [...rob.players[0]!.hand];
    noRob.lastDraw = { seat: 1, tile: t(0, 5), fromKong: false };
    const applied = applyMahjongAction(noRob, 1, { type: 'addedGang', tile: t(0, 5) }, () => 0);
    expect(applied.state).toBe('play');
    expect(applied.players[1]!.melds[0]?.kind).toBe('gang');
    expect(applied.scoreEvents.find((e) => e.kind === 'gang')).toMatchObject({ gang: 'added' });
  });

  it('吃牌：仅下家、allowChi、伪造组合拒收、副露带 claimedTile；碰优先于吃', () => {
    const s = make({ allowChi: true });
    s.players[0]!.hand = [t(0, 3), t(1, 9), t(1, 9), t(2, 5), t(2, 5), t(2, 6), t(2, 6), t(2, 7), t(2, 7), E, S, W, N, Z];
    s.lastDraw = { seat: 0, tile: Z, fromKong: false };
    s.players[1]!.hand = [t(0, 1), t(0, 2), t(0, 5), t(0, 6), t(1, 1), t(1, 2), t(1, 3), t(2, 1), t(2, 2), t(2, 3), E, S, W];
    s.players[2]!.hand = [t(0, 1), t(0, 2), t(0, 5), t(0, 6), t(1, 1), t(1, 2), t(1, 3), t(2, 1), t(2, 2), t(2, 3), E, S, W];
    s.players[3]!.hand = [...s.players[2]!.hand];
    const claim = applyMahjongAction(s, 0, { type: 'discard', tile: t(0, 3) }, () => 0);
    expect(claim.state).toBe('claim');
    expect(claim.pendingClaims?.candidates).toEqual([1]); // 只有下家可吃
    expect(() => applyMahjongAction(claim, 1, { type: 'claim', claim: 'chi', tiles: [t(0, 4), t(0, 5)] }, () => 0)).toThrow();
    const chi = applyMahjongAction(claim, 1, { type: 'claim', claim: 'chi', tiles: [t(0, 1), t(0, 2)] }, () => 0);
    expect(chi.state).toBe('play');
    expect(chi.currentPlayer).toBe(1);
    expect(chi.lastDraw).toBeNull();
    expect(chi.players[1]!.melds).toEqual([
      { kind: 'chi', tiles: [t(0, 1), t(0, 2), t(0, 3)], fromSeat: 0, claimedTile: t(0, 3) },
    ]);
    expect(chi.players[1]!.hand).toHaveLength(11);
    expect(chi.actionLog).toBeDefined();
    // 吃后无摸牌：autoAction 能直接弃牌（不软锁）；无 lastDraw 不能杠
    expect(autoAction(chi, 1).type).toBe('discard');
    expect(() => applyMahjongAction(chi, 1, { type: 'concealedGang', tile: E }, () => 0)).toThrow(/未摸牌不能杠|吃\/碰/);
  });

  it('吃/碰/胡优先级与多响：allowMultiWin=false 只取最近座位；true 全取各自支付', () => {
    // 点炮多响：seat1 与 seat2 都能胡 万1；seat1 是最近
    const baseHand = [t(1, 1), t(1, 2), t(1, 3), t(1, 4), t(1, 5), t(1, 6), t(1, 7), t(1, 8), t(1, 9), t(2, 1), t(2, 1), t(2, 1), t(0, 1)];
    const setup = (multi: boolean) => {
      const s = make({ allowDiscardWin: true, allowMultiWin: multi });
      s.players[0]!.hand = [t(0, 1), t(1, 9), t(1, 9), t(2, 5), t(2, 5), t(2, 6), t(2, 6), t(2, 7), t(2, 7), E, S, W, N, Z];
      s.lastDraw = { seat: 0, tile: Z, fromKong: false };
      s.players[1]!.hand = [...baseHand];
      s.players[2]!.hand = [...baseHand];
      s.players[3]!.hand = [t(0, 2), t(0, 2), t(0, 3), t(0, 3), t(1, 1), t(1, 2), t(1, 3), t(2, 1), t(2, 2), t(2, 3), E, S, W];
      const claim = applyMahjongAction(s, 0, { type: 'discard', tile: t(0, 1) }, () => 0);
      expect(claim.pendingClaims?.candidates).toEqual([1, 2]);
      return claim;
    };
    const single = setup(false);
    const r1 = applyMahjongAction(single, 1, { type: 'claim', claim: 'hu' }, () => 0);
    const r2 = applyMahjongAction(r1, 2, { type: 'claim', claim: 'hu' }, () => 0);
    expect(r2.state).toBe('ended');
    expect(r2.winnerSeats).toEqual([1]);
    expect(settleMahjong(r2).scoreChanges).toEqual([
      { seat: 0, delta: -20 },
      { seat: 1, delta: 20 },
      { seat: 2, delta: 0 },
      { seat: 3, delta: 0 },
    ]);

    const multi = setup(true);
    const m1 = applyMahjongAction(multi, 1, { type: 'claim', claim: 'hu' }, () => 0);
    const m2 = applyMahjongAction(m1, 2, { type: 'claim', claim: 'hu' }, () => 0);
    expect(m2.winnerSeats).toEqual([1, 2]);
    const settled = settleMahjong(m2);
    expect(settled.scoreChanges).toEqual([
      { seat: 0, delta: -40 },
      { seat: 1, delta: 20 },
      { seat: 2, delta: 20 },
      { seat: 3, delta: 0 },
    ]);
  });

  it('流局退杠：refundGangOnDraw 开关与每条 gang 仅退一次；零和', () => {
    const s = make();
    s.players[0]!.hand = [E, E, E, E, t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8), t(0, 9), t(1, 1), t(1, 1)];
    s.lastDraw = { seat: 0, tile: E, fromKong: false };
    const g = applyMahjongAction(s, 0, { type: 'concealedGang', tile: E }, () => 0);
    g.state = 'ended';
    g.endReason = 'wallEmpty';
    g.liuju = true;
    g.winnerSeats = [];
    const noRefund = settleMahjong(g);
    expect(noRefund.events.filter((e) => e.kind === 'refund')).toHaveLength(0);
    expect(noRefund.scoreChanges.find((c) => c.seat === 0)?.delta).toBe(60);

    const g2 = applyMahjongAction({ ...s, rules: rules({ refundGangOnDraw: true }) }, 0, { type: 'concealedGang', tile: E }, () => 0);
    g2.state = 'ended';
    g2.endReason = 'wallEmpty';
    g2.liuju = true;
    g2.winnerSeats = [];
    const refunded = settleMahjong(g2);
    const refunds = refunded.events.filter((e) => e.kind === 'refund');
    expect(refunds).toHaveLength(1);
    expect(refunds[0]).toMatchObject({ reason: 'drawRefund', fromSeat: 0 });
    expect(refunded.scoreChanges).toEqual([
      { seat: 0, delta: 0 },
      { seat: 1, delta: 0 },
      { seat: 2, delta: 0 },
      { seat: 3, delta: 0 },
    ]);
  });

  it('响应超时默认过；claim 窗口无合法胡时 auto 也过', () => {
    const s = make({ allowDiscardWin: true });
    s.players[0]!.hand = [t(0, 1), t(1, 9), t(1, 9), t(2, 5), t(2, 5), t(2, 6), t(2, 6), t(2, 7), t(2, 7), E, S, W, N, Z];
    s.lastDraw = { seat: 0, tile: Z, fromKong: false };
    s.players[1]!.hand = [t(1, 1), t(1, 2), t(1, 3), t(1, 4), t(1, 5), t(1, 6), t(1, 7), t(1, 8), t(1, 9), t(2, 1), t(2, 1), t(2, 1), t(0, 1)];
    s.players[2]!.hand = [t(2, 2), t(2, 3), t(2, 4), t(2, 5), t(2, 6), t(2, 7), t(2, 8), t(2, 9), E, S, W, E, S];
    s.players[3]!.hand = [...s.players[2]!.hand];
    const claim = applyMahjongAction(s, 0, { type: 'discard', tile: t(0, 1) }, () => 0);
    expect(claim.state).toBe('claim');
    expect(autoAction(claim, 1)).toEqual({ type: 'claim', claim: 'hu' });
    const timed = timeoutMahjong(claim, () => 0);
    expect(timed.state).toBe('play');
    expect(timed.currentPlayer).toBe(1);
  });
});
