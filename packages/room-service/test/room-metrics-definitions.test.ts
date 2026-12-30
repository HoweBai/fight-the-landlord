import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { incGame, setGame } from '@fight-the-landlord/shared';
import {
  entryFeeConflictTotal,
  gameStartFailuresTotal,
  gamesEndedTotal,
  gamesStartedTotal,
  modeLabels,
  recordOutboxOldestSeconds,
  recordOutboxResendTotal,
  recordOutboxSize,
  recordWriteFailuresTotal,
  recordWriteSkipsTotal,
} from '../src/metrics/room.metrics';
import { exactSeriesValue } from './helpers/metric-readout';

describe('room 指标定义（A1）', () => {
  it('新增失败/跳过计数器带 game_type 且有界 reason/kind', async () => {
    incGame(gameStartFailuresTotal, 'paodekuai', 1, { reason: 'rules' });
    expect(await exactSeriesValue(gameStartFailuresTotal, {
      game_type: 'paodekuai', reason: 'rules',
    })).toBe(1);

    incGame(recordWriteFailuresTotal, 'paodekuai', 1, { kind: 'record_lost' });
    expect(await exactSeriesValue(recordWriteFailuresTotal, {
      game_type: 'paodekuai', kind: 'record_lost',
    })).toBe(1);

    incGame(recordWriteSkipsTotal, 'doudizhu', 1, { reason: 'room_ttl' });
    expect(await exactSeriesValue(recordWriteSkipsTotal, {
      game_type: 'doudizhu', reason: 'room_ttl',
    })).toBe(1);
  });

  it('既有指标已声明 game_type：incGame 后序列带该标签', async () => {
    incGame(gamesStartedTotal, 'paodekuai', 1, { variant: '', player_count: '3' });
    expect(
      await exactSeriesValue(gamesStartedTotal, {
        game_type: 'paodekuai', variant: '', player_count: '3',
      }),
    ).toBeGreaterThan(0);

    incGame(gamesEndedTotal, undefined, 1, { variant: '', player_count: '3' });
    expect(
      await exactSeriesValue(gamesEndedTotal, {
        game_type: 'doudizhu', variant: '', player_count: '3',
      }),
    ).toBeGreaterThan(0);

    incGame(entryFeeConflictTotal, 'paodekuai');
    expect(await exactSeriesValue(entryFeeConflictTotal, { game_type: 'paodekuai' })).toBeGreaterThan(0);
  });

  it('C1 record outbox 指标带 game_type 且 result 有界', async () => {
    setGame(recordOutboxSize, 'paodekuai', 2);
    expect(await exactSeriesValue(recordOutboxSize, { game_type: 'paodekuai' })).toBe(2);

    setGame(recordOutboxOldestSeconds, 'doudizhu', 601);
    expect(await exactSeriesValue(recordOutboxOldestSeconds, { game_type: 'doudizhu' })).toBe(601);

    incGame(recordOutboxResendTotal, 'paodekuai', 1, { result: 'abandoned' });
    expect(
      await exactSeriesValue(recordOutboxResendTotal, {
        game_type: 'paodekuai',
        result: 'abandoned',
      }),
    ).toBe(1);
  });
});

describe('2026-12-30 夜：modeLabels 归一', () => {
  it('非麻将 variant 恒空；麻将缺省 xzdd；人数缺省/非法按玩法默认且不抛', () => {
    expect(modeLabels('doudizhu', undefined, undefined)).toEqual({ variant: '', player_count: '3' });
    expect(modeLabels('doudizhu', 'xzdd', 2)).toEqual({ variant: '', player_count: '2' });
    expect(modeLabels('paodekuai', 'xzdd', 4)).toEqual({ variant: '', player_count: '4' });
    expect(modeLabels('mahjong', undefined, undefined)).toEqual({ variant: 'xzdd', player_count: '4' });
    expect(modeLabels('mahjong', 'ermj', 2)).toEqual({ variant: 'ermj', player_count: '2' });
    expect(modeLabels('mahjong', 'bogus', 4)).toEqual({ variant: 'xzdd', player_count: '4' });
    expect(modeLabels('mahjong', 'xzdd', 3)).toEqual({ variant: 'xzdd', player_count: '4' });
    expect(modeLabels('unknown-game' as never, 'x', 9)).toEqual({ variant: '', player_count: '3' });
  });

  it('麻将/2 人标签可精确写入并读回', async () => {
    incGame(gamesStartedTotal, 'mahjong', 1, modeLabels('mahjong', 'ermj', 2));
    expect(
      await exactSeriesValue(gamesStartedTotal, {
        game_type: 'mahjong', variant: 'ermj', player_count: '2',
      }),
    ).toBeGreaterThan(0);
  });
});
