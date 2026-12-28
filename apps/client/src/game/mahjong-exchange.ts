/**
 * 换三张方向 → 相对方位 / 目标座（v21 纯函数，零依赖）。
 * clockwise→下家 (seat+1)；counterclockwise→上家 (seat+3)；opposite→对家 (seat+2)。
 */
import type { MahjongExchangeResultDirection } from '@fight-the-landlord/protocol';

export function exchangeRecipientSeat(
  mySeat: number,
  direction: MahjongExchangeResultDirection,
): number {
  const seat = ((Math.floor(mySeat) % 4) + 4) % 4;
  if (direction === 'clockwise') return (seat + 1) % 4;
  if (direction === 'counterclockwise') return (seat + 3) % 4;
  return (seat + 2) % 4;
}

export function exchangeRecipientLabel(
  direction: MahjongExchangeResultDirection,
): '下家' | '上家' | '对家' {
  if (direction === 'clockwise') return '下家';
  if (direction === 'counterclockwise') return '上家';
  return '对家';
}
