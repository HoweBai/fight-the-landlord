import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TDH_RULES,
  parseMahjongRules,
  resolveTdhRulesForPlayerCount,
  tileType,
  type MahjongRulesConfig,
  type Tile,
} from '@fight-the-landlord/protocol';
import { createMahjongSession } from '../session';
import { applyMahjongAction } from '../actions';
import { settleMahjong } from '../settle';
import { createTdhDeck, dealTdh } from './deck';
import { ghostTypesOfMode, nextTileType } from './ghosts';
import { maGroupOfTile } from './ma';
import { tdhHuDecompositions } from './hu';
import { scoreTdhBestHand, tdhTingTiles } from './score';

const t = (s: 0 | 1 | 2 | 3 | 4 | 5, r: number): Tile => ({ s, r });

function rules2(twoPlayer: Record<string, unknown>): MahjongRulesConfig {
  const parsed = parseMahjongRules({ preset: 'tuidaohu', tdh: { twoPlayer } });
  const effective = resolveTdhRulesForPlayerCount(parsed.tdh!, 2);
  return { ...parsed, tdh: effective };
}

const ctx = (selfDraw = false) => ({
  selfDraw,
  winAfterKong: false,
  shootAfterKong: false,
  robbingKong: false,
  haiDi: false,
});

function twoPlayers() {
  return [
    { id: 'p0', seat: 0, isBot: false },
    { id: 'p1', seat: 1, isBot: false },
  ];
}

describe('tdh ghost modes', () => {
  it('循环下一牌型：9→1、白→东、双鬼', () => {
    expect(nextTileType(8, 1)).toBe(0);
    expect(nextTileType(33, 1)).toBe(27);
    expect(nextTileType(27, 6)).toBe(33);
    expect(ghostTypesOfMode({ ...DEFAULT_TDH_RULES.ghost, mode: 'baiBan' })).toEqual([33]);
    expect(ghostTypesOfMode({ ...DEFAULT_TDH_RULES.ghost, mode: 'hongZhong' })).toEqual([31]);
    expect(ghostTypesOfMode({ ...DEFAULT_TDH_RULES.ghost, mode: 'flowers' })).toEqual([34, 35, 36, 37]);
    expect(ghostTypesOfMode({ ...DEFAULT_TDH_RULES.ghost, mode: 'fan' }, t(0, 9))).toEqual([0]);
    expect(ghostTypesOfMode({ ...DEFAULT_TDH_RULES.ghost, mode: 'fanDouble' }, t(4, 3))).toEqual([27, 28]);
  });

  it('fan 指示牌从牌墙移出；2 人 fan 发牌墙 109，庄摸后 108', () => {
    const deck = createTdhDeck();
    const deal = dealTdh(() => 0.5, deck, 2, 'fan');
    expect(deal.indicator).toBeDefined();
    expect(deal.wall).toHaveLength(109);
    const s = createMahjongSession({
      roomCode: 'G',
      baseScore: 10,
      playerCount: 2,
      players: twoPlayers(),
      variant: 'tdh',
      rules: rules2({ ghost: { mode: 'fan' } }),
      random: () => 0,
      testWall: deck,
    });
    expect(s.ghostIndicator).toBeDefined();
    const ind = s.ghostIndicator!;
    const tt = tileType(ind);
    expect(s.ghostTypes).toEqual([nextTileType(tt, 1)]);
    expect(s.wall).toHaveLength(108);
  });

  it('flowers 牌堆 140，2 人发牌墙 114', () => {
    const deck = createTdhDeck('flowers');
    expect(deck).toHaveLength(140);
    const deal = dealTdh(() => 0.5, deck, 2, 'flowers');
    expect(deal.hands).toHaveLength(2);
    expect(deal.wall).toHaveLength(114);
    expect(deal.hands.flat().length).toBe(26);
  });

  it('红中做鬼：万能补顺子；无鬼与有鬼倍率差异；七对/十三幺带鬼', () => {
    const ghostTypes = [31];
    const hand = [
      t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8),
      t(0, 9), t(1, 1), t(1, 1), t(1, 1), t(4, 1), t(1, 2),
    ];
    expect(tdhHuDecompositions(hand, [], { ghostTypes }).length).toBeGreaterThan(0);
    const r = rules2({ ghost: { mode: 'hongZhong' } }).tdh!;
    const scored = scoreTdhBestHand({ hand, melds: [], context: ctx(true), rules: r, ghostTypes });
    expect(scored.items.some((x) => x.includes('无鬼'))).toBe(false);

    const natural = [
      t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8),
      t(0, 9), t(1, 1), t(1, 1), t(1, 1), t(1, 2), t(1, 2),
    ];
    const noGhost = scoreTdhBestHand({ hand: natural, melds: [], context: ctx(true), rules: r, ghostTypes });
    expect(noGhost.items.some((x) => x === '无鬼×2')).toBe(true);

    const seven = [
      t(0, 1), t(0, 1), t(0, 2), t(0, 2), t(0, 3), t(0, 3), t(0, 4), t(0, 4),
      t(0, 5), t(0, 5), t(0, 6), t(0, 6), t(1, 1), t(4, 1),
    ];
    expect(tdhHuDecompositions(seven, [], { ghostTypes }).some((d) => d.sevenPairs)).toBe(true);

    const orphan = [
      t(0, 1), t(0, 9), t(1, 1), t(1, 9), t(2, 1), t(2, 9),
      t(3, 1), t(3, 2), t(3, 3), t(3, 4), t(4, 2), t(0, 1), t(4, 1), t(4, 1),
    ];
    expect(tdhHuDecompositions(orphan, [], { ghostTypes }).some((d) => d.thirteenOrphans)).toBe(true);
  });

  it('满鬼直接胡：4 张鬼牌 + 任意 10 张可胡', () => {
    const r = rules2({ ghost: { mode: 'hongZhong', fullGhostsHu: true } }).tdh!;
    const hand = [
      t(4, 1), t(4, 1), t(4, 1), t(4, 1),
      t(0, 1), t(0, 2), t(0, 4), t(0, 5), t(0, 7), t(0, 8),
      t(1, 1), t(1, 2), t(1, 4), t(1, 5),
    ];
    const score = scoreTdhBestHand({ hand, melds: [], context: ctx(true), rules: r, ghostTypes: [31] });
    expect(score.items[0]).toContain('满鬼×6');
    expect(score.multiplier).toBe(6 * 2);
  });

  it('89 + 鬼牌补 7 组成 789 万；副露+鬼有效牌不得超过 4；双鬼作中间张将', () => {
    const ghostTypes = [31];
    const seq89 = [
      t(0, 8), t(0, 9), t(4, 1), t(1, 1), t(1, 1), t(1, 1), t(1, 2), t(1, 2),
      t(1, 2), t(1, 3), t(1, 3), t(1, 3), t(4, 2), t(4, 2),
    ];
    expect(tdhHuDecompositions(seq89, [], { ghostTypes }).length).toBeGreaterThan(0);

    // 副露碰 1万（3 张）+ 手牌 1万 + 鬼作 1万 => 有效 1万 5 张，应拒绝
    const withPeng = [
      t(0, 1), t(4, 1), t(1, 2), t(1, 2), t(1, 2), t(1, 3), t(1, 3), t(1, 3),
      t(1, 4), t(1, 4), t(1, 4),
    ];
    const melds = [{ kind: 'peng' as const, tiles: [t(0, 1), t(0, 1), t(0, 1)] }];
    expect(tdhHuDecompositions(withPeng, melds, { ghostTypes })).toHaveLength(0);

    // 双鬼作 5 筒将：碰碰胡 + 断幺九
    const r = rules2({ ghost: { mode: 'hongZhong' } }).tdh!;
    const goldenPair = [
      t(0, 2), t(0, 2), t(0, 2), t(0, 5), t(0, 5), t(0, 5), t(0, 8), t(0, 8),
      t(0, 8), t(1, 2), t(1, 2), t(1, 2), t(4, 1), t(4, 1),
    ];
    const score = scoreTdhBestHand({ hand: goldenPair, melds: [], context: ctx(true), rules: r, ghostTypes });
    expect(score.features.allPungs).toBe(true);
    expect(score.features.duanYaoJiu).toBe(true);
  });

  it('手持 4 张鬼牌后听牌不再列出第 5 张鬼牌', () => {
    const ghostTypes = [31];
    const hand = [
      t(4, 1), t(4, 1), t(4, 1), t(4, 1),
      t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8), t(0, 9),
    ];
    const tiles = tdhTingTiles(hand, [], rules2({ ghost: { mode: 'hongZhong' } }).tdh!, ghostTypes);
    expect(tiles.some((x) => x.s === 4 && x.r === 1)).toBe(false);
  });

  it('鬼牌不可打出；手牌全鬼时允许打出推进', () => {
    const r = rules2({ ghost: { mode: 'hongZhong' } });
    const s = createMahjongSession({
      roomCode: 'G2',
      baseScore: 10,
      playerCount: 2,
      players: twoPlayers(),
      variant: 'tdh',
      rules: r,
      random: () => 0,
      testWall: createTdhDeck(),
    });
    s.players[0]!.hand = [t(4, 1), t(4, 1), t(0, 1)];
    s.state = 'play';
    s.currentPlayer = 0;
    s.lastDraw = { seat: 0, tile: t(0, 1), fromKong: false };
    expect(() => applyMahjongAction(s, 0, { type: 'discard', tile: t(4, 1) }, () => 0)).toThrow(
      /鬼牌不可打出/,
    );
    s.players[0]!.hand = [t(4, 1), t(4, 1)];
    s.lastDraw = { seat: 0, tile: t(4, 1), fromKong: false };
    const next = applyMahjongAction(s, 0, { type: 'discard', tile: t(4, 1) }, () => 0);
    expect(next.currentPlayer).toBe(1);
  });
});

describe('tdh buy-ma', () => {
  it('方位分组表（含花牌无组）', () => {
    expect(maGroupOfTile(t(0, 1))).toBe(0);
    expect(maGroupOfTile(t(2, 9))).toBe(0);
    expect(maGroupOfTile(t(1, 2))).toBe(1);
    expect(maGroupOfTile(t(3, 1))).toBe(0);
    expect(maGroupOfTile(t(3, 2))).toBe(1);
    expect(maGroupOfTile(t(4, 1))).toBe(1);
    expect(maGroupOfTile(t(4, 2))).toBe(2);
    expect(maGroupOfTile(t(4, 3))).toBe(3);
    expect(maGroupOfTile(t(3, 4))).toBe(3);
    expect(maGroupOfTile(t(5, 1))).toBe(null);
  });

  it('2 人自摸：庄位马牌中 2 张，一马一分由对手支付，结算零和', () => {
    const r = rules2({ maCount: 4, ghost: { mode: 'none' } });
    const winning = [
      t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8),
      t(0, 9), t(1, 1), t(1, 1), t(1, 1), t(1, 2),
    ];
    const other = [
      t(0, 2), t(0, 2), t(0, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7), t(0, 8),
      t(0, 9), t(1, 2), t(1, 3), t(1, 4), t(1, 5),
    ];
    const draw = t(1, 2);
    const deck = createTdhDeck();
    const counts = new Map<string, number>();
    for (const x of [...winning, ...other, draw]) {
      counts.set(`${x.s}-${x.r}`, (counts.get(`${x.s}-${x.r}`) ?? 0) + 1);
    }
    const pool = [...deck];
    for (const [k, n] of counts) {
      for (let i = 0; i < n; i += 1) {
        const idx = pool.findIndex((x) => `${x.s}-${x.r}` === k);
        if (idx >= 0) pool.splice(idx, 1);
      }
    }
    const ma = [t(0, 1), t(0, 5), t(0, 2), t(0, 3)];
    for (const m of ma) {
      const idx = pool.findIndex((x) => x.s === m.s && x.r === m.r);
      if (idx < 0) throw new Error('ma tile unavailable');
      pool.splice(idx, 1);
    }
    const s = createMahjongSession({
      roomCode: 'M',
      baseScore: 10,
      playerCount: 2,
      players: twoPlayers(),
      variant: 'tdh',
      rules: r,
      random: () => 0,
      testWall: [...winning, ...other, draw, ...ma, ...pool],
    });
    const ended = applyMahjongAction(s, 0, { type: 'selfDrawHu' }, () => 0);
    expect(ended.state).toBe('ended');
    expect(ended.maResult?.tiles).toEqual(ma);
    const settled = settleMahjong(ended);
    expect(settled.maResult?.tiles).toEqual(ma);
    const hit = settled.maResult?.hitsBySeat.find((h) => h.seat === 0)?.hitCount;
    // 庄家组 0：1万 + 5万 + (1万? 不) -> ma 中 1万、5万 属组0；2万属组1；3万属组2
    expect(hit).toBe(2);
    const maEvent = settled.events.find((e) => e.kind === 'ma');
    expect(maEvent?.payers).toEqual([{ seat: 1, amount: 20 }]);
    expect(settled.scoreChanges.reduce((a, b) => a + b.delta, 0)).toBe(0);
    expect(settled.scoreChanges[0]!.delta).toBeGreaterThan(0);
  });
});
