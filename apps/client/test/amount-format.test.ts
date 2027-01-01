import { describe, expect, it } from 'vitest';
import { formatCompactAmount } from '../src/game/amount-format';

describe('formatCompactAmount', () => {
  it.each([
    [0, '0'],
    [-0, '0'],
    [999, '999'],
    [9999, '9,999'],
    [10000, '1.00万'],
    [12345, '1.23万'],
    [999499, '99.95万'],
    [999999, '100万'],
    [1234567, '123万'],
    [9999500, '1000万'],
    [123456789, '1.23亿'],
    [99995000, '1.00亿'],
    [99999999, '1.00亿'],
    [-12345, '-1.23万'],
  ])('%s → %s', (input, expected) => {
    expect(formatCompactAmount(input)).toBe(expected);
  });
  it('非有限数 → 「—」', () => {
    expect(formatCompactAmount(Number.NaN)).toBe('—');
    expect(formatCompactAmount(Number.POSITIVE_INFINITY)).toBe('—');
  });
});
