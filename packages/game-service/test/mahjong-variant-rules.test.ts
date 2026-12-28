/**
 * B5（麻将两变体完整平行配置）：game-service 变体规则快照回归锁。
 *
 * 目的：证明 `game.start({ variant, rules })` 的规则快照进入会话后，
 * 公开读取点 —— `loadSession`（会话 `variant`/`rules`）、视图 `mahjongRules`、
 * 记录 `rules` —— 都取**该变体**的快照，两个变体（xzdd / xlch）互不串。
 *
 * 判别规则：仅以 `fanCap` 区分（xzdd 6 / xlch 5，其余沿用成都默认）；
 * 若 rules 未透传或视图/记录读错来源，断言必红。
 *
 * 这是回归锁：预期无生产改动即可通过；红了才补最小 rules 透传。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Redis } from 'ioredis';
import {
  DEFAULT_CHENGDU_RULES,
  type MahjongRulesConfig,
  type MahjongSession,
} from '@fight-the-landlord/shared';
import type {
  MahjongPlayerView,
  MahjongRecordEnvelope,
} from '@fight-the-landlord/protocol';
import { GameService } from '../src/game/game.service';
import { GameRegistry } from '../src/games/registry';
import { DdzRuntime } from '../src/games/ddz/runtime';
import { MahjongRuntime } from '../src/games/mahjong/runtime';
import { buildMahjongView } from '../src/games/mahjong/view';
import { buildMahjongRecord } from '../src/games/mahjong/record';
import { redisDouble, resetRedisDouble } from './helpers-ioredis';

vi.mock('ioredis', async () => {
  const { ioredisMockModule } = await import('./helpers-ioredis');
  return ioredisMockModule();
});

/** 两变体可区分的规则快照：仅以 fanCap 区分（其余沿用成都默认）。 */
const xzddRules: MahjongRulesConfig = { ...DEFAULT_CHENGDU_RULES, fanCap: 6 };
const xlchRules: MahjongRulesConfig = { ...DEFAULT_CHENGDU_RULES, fanCap: 5 };

const PLAYERS = [0, 1, 2, 3].map((seat) => ({ id: `u${seat}`, seat, isRobot: false }));

/** 装配 ddz + mahjong registry 的 GameService（单测直连构造，不走容器）。 */
function makeService(): GameService {
  const service = new GameService(redisDouble as unknown as Redis);
  const registry = new GameRegistry();
  registry.register(new DdzRuntime(), { playerCounts: [3] });
  registry.register(new MahjongRuntime());
  service.registry = registry;
  service.random = () => 0;
  return service;
}

/** `game.start` 夹具（与 mahjong-session-compat.test.ts 同形状）。 */
function startDto(roomCode: string, variant: 'xzdd' | 'xlch', rules: MahjongRulesConfig) {
  return {
    roomCode,
    gameType: 'mahjong' as const,
    playerCount: 4 as const,
    baseScore: 10,
    players: PLAYERS,
    variant,
    rules,
  };
}

describe('B5 变体规则快照回归锁', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRedisDouble();
  });

  it('xlch 会话持有自己的 rules 快照，视图/记录不串 xzdd', async () => {
    const service = makeService();
    await service.startGame(startDto('R-XLCH', 'xlch', xlchRules));

    // 公开读取点：loadSession（不是内存缓存），模拟从 Redis 重载后的会话。
    const session = (await service.loadSession<MahjongSession>('R-XLCH'))!;
    expect(session).not.toBeNull();
    expect(session.variant).toBe('xlch');
    expect(session.rules.fanCap).toBe(5);

    const view = buildMahjongView(session, 0);
    expect(view.variant).toBe('xlch');
    expect(view.mahjongRules?.fanCap).toBe(5);

    const record = buildMahjongRecord(session) as MahjongRecordEnvelope;
    expect(record.variant).toBe('xlch');
    expect(record.rules.fanCap).toBe(5);
  });

  it('同实例两变体并行：各自会话/视图/记录都只见自己的快照（双向不串）', async () => {
    const service = makeService();
    await service.startGame(startDto('R-XZDD', 'xzdd', xzddRules));
    await service.startGame(startDto('R-XLCH', 'xlch', xlchRules));

    for (const [roomCode, variant, fanCap, rules] of [
      ['R-XZDD', 'xzdd', 6, xzddRules],
      ['R-XLCH', 'xlch', 5, xlchRules],
    ] as const) {
      const session = (await service.loadSession<MahjongSession>(roomCode))!;
      expect(session.variant, roomCode).toBe(variant);
      expect(session.rules.fanCap, roomCode).toBe(fanCap);
      // 整份快照深等：不串的不只是 fanCap（默认值合并/半份 rules 也会红）。
      expect(session.rules, roomCode).toEqual(rules);

      for (const seat of [0, 1, 2, 3]) {
        const view = buildMahjongView(session, seat) as MahjongPlayerView;
        expect(view.variant, `${roomCode} seat ${seat}`).toBe(variant);
        expect(view.mahjongRules?.fanCap, `${roomCode} seat ${seat}`).toBe(fanCap);
      }

      const record = buildMahjongRecord(session) as MahjongRecordEnvelope;
      expect(record.variant, roomCode).toBe(variant);
      expect(record.rules.fanCap, roomCode).toBe(fanCap);
    }
  });
});
