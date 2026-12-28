import { describe, expect, it } from 'vitest';
import { parseMahjongRules, validateOutbound, type MahjongPlayerView, type Tile } from '@fight-the-landlord/protocol';
import { createTdhDeck } from '@fight-the-landlord/shared';
import { MahjongRuntime } from '../src/games/mahjong/runtime';
import { buildMahjongRecord } from '../src/games/mahjong/record';

const runtime = new MahjongRuntime();

function create2p(over: Parameters<typeof parseMahjongRules>[0] = { preset: 'tuidaohu' }) {
  return runtime.create({
    roomCode: 'TDH2',
    gameType: 'mahjong',
    playerCount: 2,
    baseScore: 10,
    players: [
      { id: 'p0', seat: 0, isRobot: false },
      { id: 'p1', seat: 1, isRobot: false },
    ],
    rules: parseMahjongRules(over),
    variant: 'tdh',
    random: () => 0,
  });
}

describe('game-service tdh 二人场', () => {
  it('runtime 接受 2 人、生效 flowers 默认（140 张牌堆 → 庄摸后墙 113）', () => {
    const s = create2p();
    expect(s.playerCount).toBe(2);
    expect(s.players.map((p) => p.seat)).toEqual([0, 1]);
    expect(s.players.map((p) => p.hand.length).sort()).toEqual([13, 14]);
    expect(s.wall).toHaveLength(113);
    expect(s.ghostTypes).toEqual([34, 35, 36, 37]);
    expect(s.rules.tdh?.ghost.mode).toBe('flowers');
    expect(s.rules.tdh?.maCount).toBe(4);

    const views = runtime.buildAllViews(s) as MahjongPlayerView[];
    expect(views).toHaveLength(2);
    for (const v of views) {
      expect(v.playerCount).toBe(2);
      expect(v.cardCounts).toHaveLength(2);
      expect(v.trustees).toHaveLength(2);
      expect(v.melds).toHaveLength(2);
      expect(v.discards).toHaveLength(2);
      expect(v.isOut).toHaveLength(2);
      expect(v.lackSuits).toHaveLength(2);
      expect(v.ghostTypes).toEqual([34, 35, 36, 37]);
      expect(() =>
        validateOutbound({ type: 'game.state_update', version: v.version, payload: v }),
      ).not.toThrow();
    }
  });

  it('4 人场强制无鬼无马；非 tdh 变体 2 人拒绝', () => {
    const s4 = runtime.create({
      roomCode: 'TDH4',
      gameType: 'mahjong',
      playerCount: 4,
      baseScore: 10,
      players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isRobot: false })),
      rules: parseMahjongRules({ preset: 'tuidaohu' }),
      variant: 'tdh',
      random: () => 0,
    });
    expect(s4.wall).toHaveLength(83);
    expect(s4.ghostTypes).toEqual([]);
    expect(s4.rules.tdh?.maCount).toBe(0);

    expect(() =>
      runtime.create({
        roomCode: 'XZ2',
        gameType: 'mahjong',
        playerCount: 2,
        baseScore: 10,
        players: [
          { id: 'p0', seat: 0, isRobot: false },
          { id: 'p1', seat: 1, isRobot: false },
        ],
        rules: parseMahjongRules(undefined),
        variant: 'xzdd',
        random: () => 0,
      }),
    ).toThrow(/playerCount 2 is only supported for tdh/);
  });

  it('2 人记录：playerCount=2、38 位手牌（flowers）、ghostTypes 写入', () => {
    const s = create2p();
    const rec = buildMahjongRecord(s);
    expect(rec.playerCount).toBe(2);
    expect(rec.seats).toHaveLength(2);
    expect(rec.seats.every((x) => x.hand.length === 38)).toBe(true);
    expect(rec.ghostTypes).toEqual([34, 35, 36, 37]);
  });

  it('flowers 手牌含花牌时 buildAllViews（听牌座位计算）不抛错', () => {
    const deck = createTdhDeck('flowers');
    // 把一张花牌移到牌堆最前，确保落入 seat0 起手牌
    const flowerIdx = deck.findIndex((x) => x.s === 5);
    expect(flowerIdx).toBeGreaterThanOrEqual(0);
    const [flower] = deck.splice(flowerIdx, 1);
    const wall: Tile[] = [flower!, ...deck];
    const s = runtime.create({
      roomCode: 'TDH2F',
      gameType: 'mahjong',
      playerCount: 2,
      baseScore: 10,
      players: [
        { id: 'p0', seat: 0, isRobot: false },
        { id: 'p1', seat: 1, isRobot: false },
      ],
      rules: parseMahjongRules({ preset: 'tuidaohu' }),
      variant: 'tdh',
      random: () => 0,
      testTiles: wall,
    });
    expect(s.players[0]!.hand.some((x) => x.s === 5)).toBe(true);
    expect(() => runtime.buildAllViews(s)).not.toThrow();
    const views = runtime.buildAllViews(s) as MahjongPlayerView[];
    for (const v of views) {
      expect(() =>
        validateOutbound({ type: 'game.state_update', version: v.version, payload: v }),
      ).not.toThrow();
    }
  });
});
