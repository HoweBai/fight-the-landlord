import type { Rect } from './mahjong-layout-v21';

export const SEAT_INFO_CARD_W = 360;
export const SEAT_INFO_CARD_H = 288;
export type SeatInfoSide = 'top' | 'left' | 'right' | 'self';

const GAP = 8;
const MARGIN = 8;
const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), Math.max(lo, hi));

/** 信息卡贴座位牌外侧展开并夹在画布内（坐标空间 = layout 输出 px）。 */
export function mahjongSeatInfoAnchor(
  plate: Rect, side: SeatInfoSide, cardW: number, cardH: number, canvasW: number, canvasH: number,
): Rect {
  let left: number;
  let top: number;
  if (side === 'left') { left = plate.left + plate.width + GAP; top = plate.top; }
  else if (side === 'right') { left = plate.left - GAP - cardW; top = plate.top; }
  else if (side === 'top') { left = plate.left + plate.width - cardW; top = plate.top + plate.height + GAP; }
  else { left = plate.left; top = plate.top - GAP - cardH; }
  return {
    left: clamp(left, MARGIN, canvasW - MARGIN - cardW),
    top: clamp(top, MARGIN, canvasH - MARGIN - cardH),
    width: cardW,
    height: cardH,
  };
}
