import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CHENGDU_HZ_RULES,
  DEFAULT_CHENGDU_RULES,
  createMahjongDeck,
  deckTilesForRules,
  type MahjongSession,
} from '@fight-the-landlord/shared';
import type { MahjongRecordEnvelope, Tile } from '@fight-the-landlord/protocol';
import { MahjongRuntime } from '../src/games/mahjong/runtime';
import { buildMahjongView } from '../src/games/mahjong/view';
import { buildMahjongRecord } from '../src/games/mahjong/record';

const rd: Tile = { s: 4, r: 1 };
const t = (s: 0 | 1 | 2, r: number): Tile => ({ s, r });
const players = [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isRobot: false }));

function normalSession(): MahjongSession {
  const runtime = new MahjongRuntime();
  return runtime.create({
    roomCode: 'HZ1',
    gameType: 'mahjong',
    playerCount: 4,
    baseScore: 10,
    players,
    rules: DEFAULT_CHENGDU_RULES,
    random: () => 0,
    testTiles: createMahjongDeck(),
  });
}

describe('红中玩法 S1 骨架与运行期建局', () => {
  it('MahjongRuntime.create hz 真实建局成功（112 张/60 牌墙）；错 preset 拒绝', () => {
    const runtime = new MahjongRuntime();
    for (const variant of ['xzdd_hz', 'xlch_hz'] as const) {
      const session = runtime.create({
        roomCode: `H-${variant}`,
        gameType: 'mahjong',
        playerCount: 4,
        baseScore: 10,
        players,
        variant,
        rules: DEFAULT_CHENGDU_HZ_RULES,
        random: () => 0,
        testTiles: deckTilesForRules(DEFAULT_CHENGDU_HZ_RULES),
      });
      expect(session.variant).toBe(variant);
      expect(session.wall.length).toBe(60);
      expect(session.players.map((p) => p.hand.length)).toEqual([13, 13, 13, 13]);
      const view = buildMahjongView(session, 0);
      expect(view.variant).toBe(variant);
      expect(view.wallCount).toBe(60);
      const record = buildMahjongRecord(session) as MahjongRecordEnvelope;
      expect(record.variant).toBe(variant);
      expect(record.seats[0]!.hand).toHaveLength(34);
      expect(() =>
        runtime.create({
          roomCode: `H2-${variant}`,
          gameType: 'mahjong',
          playerCount: 4,
          baseScore: 10,
          players,
          variant,
          rules: DEFAULT_CHENGDU_RULES,
          random: () => 0,
        }),
      ).toThrow();
    }
  });

  it('buildMahjongView 对含红中手牌不抛错且无红中暗杠候选', () => {
    const base = normalSession();
    const session: MahjongSession = {
      ...base,
      variant: 'xzdd_hz',
      rules: DEFAULT_CHENGDU_HZ_RULES,
      state: 'play',
      pendingClaims: null,
      lastDraw: null,
      players: base.players.map((p, seat) => ({
        ...p,
        lackSuit: seat === 0 ? 2 : null,
        melds: [],
        hand:
          seat === 0
            ? [rd, rd, rd, rd, t(0, 1), t(0, 2), t(0, 3), t(1, 1), t(1, 2), t(1, 3), t(0, 4), t(0, 5), t(0, 6), t(0, 7)]
            : p.hand,
      })),
      currentPlayer: 0,
    };
    expect(() => buildMahjongView(session, 0)).not.toThrow();
    const view = buildMahjongView(session, 0);
    expect(view.variant).toBe('xzdd_hz');
    expect(view.mahjongRules.hz).toEqual(DEFAULT_CHENGDU_HZ_RULES.hz);
    expect(view.claimsForMe.some((o) => o.claim === 'gang' && o.tile?.s === 4)).toBe(false);
    expect(view.tingTiles ?? []).toEqual([]);
  });

  it('buildMahjongRecord 对 hz 变体按 34 位编码手牌', () => {
    const base = normalSession();
    const session: MahjongSession = {
      ...base,
      variant: 'xlch_hz',
      rules: DEFAULT_CHENGDU_HZ_RULES,
      players: base.players.map((p, seat) => ({
        ...p,
        hand: seat === 0 ? [rd, ...p.hand.slice(1)] : p.hand,
      })),
      initialHands: (base.initialHands ?? base.players.map((p) => p.hand)).map((h, seat) =>
        seat === 0 ? [rd, ...h.slice(1)] : h,
      ),
    };
    const record = buildMahjongRecord(session) as MahjongRecordEnvelope;
    expect(record.variant).toBe('xlch_hz');
    expect(record.seats[0]!.hand).toHaveLength(34);
    expect(record.seats[0]!.hand[31]).toBe('1');
    expect(record.seats[1]!.hand).toHaveLength(34);
  });
});
