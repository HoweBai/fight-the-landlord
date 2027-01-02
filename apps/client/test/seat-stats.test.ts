import { describe, expect, it } from 'vitest';
import { formatMaxFan, formatStatsGames, formatWinRate } from '../src/game/seat-stats';

describe('seat-stats 展示格式化', () => {
  it('formatWinRate', () => {
    expect(formatWinRate(0, 0)).toBe('—');
    expect(formatWinRate(3, 0)).toBe('0%');
    expect(formatWinRate(3, 1)).toBe('33%');
    expect(formatWinRate(3, 2)).toBe('67%');
    expect(formatWinRate(4, 3)).toBe('75%');
    expect(formatWinRate(Number.NaN, 1)).toBe('—');
  });

  it('formatStatsGames', () => {
    expect(formatStatsGames(0)).toBe('0');
    expect(formatStatsGames(1234)).toBe('1,234');
    expect(formatStatsGames(-1)).toBe('—');
    expect(formatStatsGames(Number.NaN)).toBe('—');
  });

  it('formatMaxFan', () => {
    expect(formatMaxFan(null)).toBe('—');
    expect(formatMaxFan(0)).toBe('0');
    expect(formatMaxFan(6)).toBe('6');
    expect(formatMaxFan(Number.NaN)).toBe('—');
  });
});
