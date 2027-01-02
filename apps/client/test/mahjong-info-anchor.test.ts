import { describe, expect, it } from 'vitest';
import { mahjongSeatInfoAnchor } from '../src/game/mahjong-info-anchor';

const plate = (left: number, top: number) => ({ left, top, width: 64, height: 90 });

describe('mahjongSeatInfoAnchor', () => {
  it('四方向默认锚点（gap 8）：left 右侧展开 / right 左侧展开 / top 下方右对齐 / self 上方', () => {
    const W = 1334, H = 750, cw = 360, ch = 288;
    expect(mahjongSeatInfoAnchor(plate(12, 290), 'left', cw, ch, W, H)).toEqual({ left: 84, top: 290, width: cw, height: ch });
    expect(mahjongSeatInfoAnchor(plate(1258, 290), 'right', cw, ch, W, H)).toEqual({ left: 890, top: 290, width: cw, height: ch });
    expect(mahjongSeatInfoAnchor(plate(1258, 84), 'top', cw, ch, W, H)).toEqual({ left: 962, top: 182, width: cw, height: ch });
    expect(mahjongSeatInfoAnchor(plate(12, 502), 'self', cw, ch, W, H)).toEqual({ left: 12, top: 206, width: cw, height: ch });
  });
  it('越界夹到画布内（margin 8）', () => {
    const W = 1334, H = 750, cw = 360, ch = 288;
    // self 上方越顶 → top 夹到 8
    expect(mahjongSeatInfoAnchor(plate(12, 100), 'self', cw, ch, W, H).top).toBe(8);
    // left 右侧展开越右 → left 夹到 W-8-cw
    expect(mahjongSeatInfoAnchor(plate(1200, 290), 'left', cw, ch, W, H).left).toBe(W - 8 - cw);
    // top 下方右对齐越右 → left 夹到 W-8-cw
    expect(mahjongSeatInfoAnchor(plate(1258, 84), 'top', cw, ch, W, H).left).toBe(962);
    // 画布比卡还小 → 取 margin
    expect(mahjongSeatInfoAnchor(plate(10, 10), 'left', cw, ch, 300, 200).left).toBe(8);
  });
});
