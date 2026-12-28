/**
 * 二人麻将（variant='ermj'）二座牌桌纯布局（仅自己 + 对手；无左右槽）。
 * 设计画布 1334×750；返回设计 px 矩形（与 v21 同一坐标体系）。
 */
export interface TableInput2P {
  self: { handCount: number };
  top: { handCount: number };
  tingCount?: number;
}

export interface Rect2P {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TableLayout2P {
  mode: '2p';
  hands: { self: Rect2P; top: Rect2P };
  rivers: { self: Rect2P; top: Rect2P };
  plates: { self: Rect2P; top: Rect2P };
  melds: { self: Rect2P; top: Rect2P };
  bannerAnchors: { self: Rect2P; top: Rect2P };
  backs: { top: Rect2P };
  prompt: Rect2P;
  playBar: Rect2P;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function mahjongTableLayout2P(
  width: number,
  height: number,
  input: TableInput2P,
): TableLayout2P {
  const W = Number.isFinite(width) && width > 0 ? width : 1334;
  const H = Number.isFinite(height) && height > 0 ? height : 750;
  const cx = W / 2;
  const handW = Math.min(760, W * 0.62);
  const handH = 96;
  const topHandW = clamp(input.top.handCount * 24, 120, 360);
  return {
    mode: '2p',
    hands: {
      self: { x: cx - handW / 2, y: H - handH - 18, w: handW, h: handH },
      top: { x: cx - topHandW / 2, y: 64, w: topHandW, h: 48 },
    },
    rivers: {
      self: { x: cx - 230, y: H - handH - 18 - 150, w: 460, h: 140 },
      top: { x: cx - 230, y: 132, w: 460, h: 140 },
    },
    plates: {
      self: { x: 24, y: H - 108, w: 150, h: 64 },
      top: { x: 24, y: 24, w: 150, h: 64 },
    },
    melds: {
      self: { x: 190, y: H - 108, w: 360, h: 64 },
      top: { x: 190, y: 24, w: 360, h: 64 },
    },
    bannerAnchors: {
      self: { x: cx - 100, y: H - handH - 18 - 190, w: 200, h: 32 },
      top: { x: cx - 100, y: 100, w: 200, h: 28 },
    },
    backs: { top: { x: cx - topHandW / 2, y: 64, w: topHandW, h: 48 } },
    prompt: { x: cx - 200, y: H - handH - 18 - 40, w: 400, h: 36 },
    playBar: { x: cx - 240, y: H - handH - 18 - 60, w: 480, h: 56 },
  };
}
