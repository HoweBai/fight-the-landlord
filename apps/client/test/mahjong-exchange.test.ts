import { describe, expect, it } from 'vitest';
import {
  exchangeRecipientLabel,
  exchangeRecipientSeat,
} from '../src/game/mahjong-exchange';

describe('mahjong-exchange：方向 → 相对方位 / 目标座（4 座 × 3 方向）', () => {
  const directions = ['clockwise', 'counterclockwise', 'opposite'] as const;

  it('clockwise → 下家 (seat+1)；counterclockwise → 上家 (seat+3)；opposite → 对家 (seat+2)', () => {
    for (let seat = 0; seat < 4; seat += 1) {
      expect(exchangeRecipientSeat(seat, 'clockwise')).toBe((seat + 1) % 4);
      expect(exchangeRecipientSeat(seat, 'counterclockwise')).toBe((seat + 3) % 4);
      expect(exchangeRecipientSeat(seat, 'opposite')).toBe((seat + 2) % 4);
      expect(exchangeRecipientSeat(seat, 'clockwise')).not.toBe(seat);
      for (const dir of directions) {
        expect(exchangeRecipientSeat(seat, dir)).toBeGreaterThanOrEqual(0);
        expect(exchangeRecipientSeat(seat, dir)).toBeLessThan(4);
      }
    }
  });

  it('label 三值；与 seat 无关', () => {
    expect(exchangeRecipientLabel('clockwise')).toBe('下家');
    expect(exchangeRecipientLabel('counterclockwise')).toBe('上家');
    expect(exchangeRecipientLabel('opposite')).toBe('对家');
  });
});
