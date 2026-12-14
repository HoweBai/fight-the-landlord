import { describe, expect, it } from 'vitest';
import {
  mahjongTableLayoutV21,
  MAHJONG_TABLE_TOKENS_V21,
  type Rect,
  type SeatLoadV21,
  type TableInputV21,
} from '../src/game/mahjong-layout-v21';

const close = (actual: number, expected: number, tol = 0.03): void => {
  expect(Math.abs(actual - expected), `${actual} vs ${expected}`).toBeLessThanOrEqual(tol);
};
const closeRect = (actual: Rect, expected: Rect, tol = 0.03): void => {
  close(actual.left, expected.left, tol);
  close(actual.top, expected.top, tol);
  close(actual.width, expected.width, tol);
  close(actual.height, expected.height, tol);
};
const right = (r: Rect): number => r.left + r.width;
const bottom = (r: Rect): number => r.top + r.height;

const seat = (
  discards = 0,
  meldSizes: number[] = [],
  handCount?: number,
  extra: Partial<SeatLoadV21> = {},
): SeatLoadV21 => ({
  discards,
  meldSizes,
  handCount: handCount ?? Math.max(1, 13 - 3 * meldSizes.length),
  drawnSlot: false,
  revealed: false,
  ...extra,
});

const input = (o: {
  top?: SeatLoadV21;
  left?: SeatLoadV21;
  right?: SeatLoadV21;
  self?: SeatLoadV21;
  tingCount?: number;
}): TableInputV21 => ({
  top: o.top ?? seat(),
  left: o.left ?? seat(),
  right: o.right ?? seat(),
  self: o.self ?? seat(),
  tingCount: o.tingCount ?? 0,
});

const STATES: Record<string, TableInputV21> = {
  normal: input({}),
  early: input({}),
  mid: input({
    top: seat(12, [3], 10),
    left: seat(8, [3], 10),
    right: seat(10, [3], 10),
    self: seat(9, [3], 11, { drawnSlot: true }),
    tingCount: 6,
  }),
  top29: input({
    top: seat(29, [3], 10),
    left: seat(27, [], 13),
    right: seat(0, [], 13),
    self: seat(0, [], 13),
    tingCount: 9,
  }),
  noDrawn: input({
    top: seat(4, [], 13),
    left: seat(4, [], 13),
    right: seat(4, [], 13),
    self: seat(3, [], 13, { drawnSlot: false }),
    tingCount: 0,
  }),
  afterPeng: input({
    top: seat(8, [3], 10),
    left: seat(8, [], 13),
    right: seat(8, [], 13),
    self: seat(9, [3], 10, { drawnSlot: false }),
    tingCount: 4,
  }),
  selfFourGang: input({
    top: seat(8, [], 13),
    left: seat(8, [], 13),
    right: seat(25, [3], 10),
    self: seat(8, [4, 4, 4, 4], 2, { drawnSlot: true }),
    tingCount: 9,
  }),
  fourMeldsNoDrawn: input({
    top: seat(8, [], 13),
    left: seat(8, [], 13),
    right: seat(8, [], 13),
    self: seat(8, [4, 4, 4, 4], 1, { drawnSlot: false }),
    tingCount: 1,
  }),
  gangHeavy: input({
    top: seat(8, [4, 4, 4, 4], 2),
    left: seat(8, [4, 4, 4, 4], 2),
    right: seat(8, [4, 4, 4, 4], 2),
    self: seat(8, [4, 4, 4, 4], 2, { drawnSlot: true }),
    tingCount: 9,
  }),
  overlayWorst: input({
    top: seat(0, [], 13),
    left: seat(29, [3, 3, 3, 3], 2),
    right: seat(29, [4, 4, 4, 4], 2),
    self: seat(29, [], 14, { drawnSlot: true }),
    tingCount: 9,
  }),
  raw20: input({
    top: seat(20, [], 13),
    left: seat(20, [], 13),
    right: seat(20, [], 13),
    self: seat(20, [], 13),
    tingCount: 0,
  }),
  raw21: input({
    top: seat(21, [3], 10),
    left: seat(21, [], 13),
    right: seat(21, [], 13),
    self: seat(21, [3], 10),
    tingCount: 9,
  }),
  revealedSide: input({
    top: seat(10, [], 13, { revealed: true }),
    left: seat(5, [], 13, { revealed: true }),
    right: seat(5, [], 13, { revealed: true }),
    self: seat(8, [3], 10),
    tingCount: 8,
  }),
  oneSideRevealed: input({
    top: seat(0, [], 13),
    left: seat(5, [], 13, { revealed: true }),
    right: seat(0, [], 13),
    self: seat(0, [], 13),
    tingCount: 8,
  }),
  revealedGang: input({
    top: seat(0, [], 13),
    left: seat(5, [4, 4, 4, 4], 1, { revealed: true }),
    right: seat(0, [], 13),
    self: seat(0, [], 13),
    tingCount: 9,
  }),
};

const CANVASES: Array<[number, number]> = [
  [1334, 750],
  [1500, 750],
  [1623, 750],
  [1778, 750],
  [1334, 833],
  [1334, 1000],
  [1334, 1334],
  [2400, 1080],
  [2668, 1500],
];

describe('mahjongTableLayoutV21：9 档 × 15 态 checks 全绿（135 例）', () => {
  it('全部画布/状态 checks 为空数组', () => {
    let total = 0;
    for (const [W, H] of CANVASES) {
      for (const [name, st] of Object.entries(STATES)) {
        const l = mahjongTableLayoutV21(W, H, st);
        expect(l.checks, `${W}x${H} ${name}`).toEqual([]);
        total += 1;
      }
    }
    expect(total).toBe(135);
  });
});

describe('mahjongTableLayoutV21：base 1334×750 锚点', () => {
  it('normal：手牌/中央盘/座位牌/操作区/callout/角标', () => {
    const l = mahjongTableLayoutV21(1334, 750, STATES.normal!);
    expect(l.u).toBe(1);
    expect(l.offsetX).toBe(0);
    expect(l.offsetY).toBe(0);
    close(l.hand.rect.left, 189.07);
    close(right(l.hand.rect), 1144.93);
    expect(l.hand.rect.top).toBe(630);
    expect(l.hand.rect.height).toBe(108);
    expect(l.hand.count).toBe(13);
    expect(l.hand.drawnSlot).toBe(false);
    closeRect(l.hub.rect, { left: 587, top: 273, width: 160, height: 160 });
    expect(l.hub.cx).toBe(667);
    expect(l.hub.cy).toBe(353);
    expect(l.hub.r).toBe(80);
    expect(l.hub.compact).toBe(true);
    closeRect(l.prompt, { left: 387, top: 454, width: 560, height: 122 });
    closeRect(l.discard, { left: 1226, top: 658, width: 96, height: 64 });
    closeRect(l.playSlots.first, { left: 1226, top: 586, width: 96, height: 64 });
    closeRect(l.playSlots.second, { left: 1226, top: 514, width: 96, height: 64 });
    closeRect(l.seatPlates.top, { left: 1198, top: 76, width: 124, height: 48 });
    closeRect(l.seatPlates.left, { left: 12, top: 260, width: 124, height: 48 });
    closeRect(l.seatPlates.right, { left: 1198, top: 260, width: 124, height: 48 });
    closeRect(l.seatPlates.self, { left: 12, top: 568, width: 124, height: 48 });
    closeRect(l.callouts.top, { left: 1162, top: 132, width: 152, height: 88 });
    closeRect(l.callouts.left, { left: 16, top: 160, width: 152, height: 88 });
    closeRect(l.callouts.right, { left: 1162, top: 316, width: 152, height: 88 });
    closeRect(l.callouts.self, { left: 16, top: 468, width: 152, height: 88 });
    expect(l.bannerAnchors.top).toEqual({ x: 1238, y: 176 });
    expect(l.bannerAnchors.left).toEqual({ x: 92, y: 204 });
    expect(l.bannerAnchors.right).toEqual({ x: 1238, y: 360 });
    expect(l.bannerAnchors.self).toEqual({ x: 92, y: 512 });
    // 角标 36×18：缺右上（右溢 8、上溢 6）；状态右下（右溢 8、下溢 4）
    expect(l.cornerBadges.top.lack).toEqual({ left: 1294, top: 70, width: 36, height: 18 });
    expect(l.cornerBadges.top.status).toEqual({ left: 1294, top: 110, width: 36, height: 18 });
    expect(l.cornerBadges.self.lack).toEqual({ left: 108, top: 562, width: 36, height: 18 });
    expect(l.cornerBadges.self.status).toEqual({ left: 108, top: 602, width: 36, height: 18 });
    expect(l.cornerBadges.left.lack).toEqual({ left: 108, top: 254, width: 36, height: 18 });
    expect(l.cornerBadges.right.status).toEqual({ left: 1294, top: 294, width: 36, height: 18 });
    // 牌河固定环
    closeRect(l.rivers.top.rect, { left: 472.16, top: 130, width: 389.68, height: 114 });
    closeRect(l.rivers.own.rect, { left: 472.16, top: 462, width: 389.68, height: 114 });
    closeRect(l.rivers.left.rect, { left: 345, top: 256.08, width: 230, height: 193.84 });
    closeRect(l.rivers.right.rect, { left: 759, top: 256.08, width: 230, height: 193.84 });
    for (const rv of [l.rivers.top, l.rivers.own]) {
      expect(rv.cols).toBe(10);
      expect(rv.rows).toBe(2);
      close(rv.tileW, 37.168);
      expect(rv.tileH).toBe(56);
      expect(rv.gap).toBe(2);
    }
    for (const rv of [l.rivers.left, l.rivers.right]) {
      expect(rv.cols).toBe(4);
      expect(rv.rows).toBe(5);
      expect(rv.tileW).toBe(56);
      close(rv.tileH, 37.168);
    }
  });

  it('手牌/副露/牌背张数与实际张数契约锚点', () => {
    const base = (name: string) => mahjongTableLayoutV21(1334, 750, STATES[name]!);
    const mid = base('mid');
    close(mid.hand.rect.left, 332.44);
    close(right(mid.hand.rect), 1150.92);
    expect(mid.hand.count).toBe(11);
    expect(mid.hand.drawnSlot).toBe(true);
    close(mid.melds.self.rect.left, 183.08);
    expect(mid.melds.self.rect.top).toBe(666);
    close(mid.melds.self.rect.width, 135.36);
    expect(mid.melds.self.rect.height).toBe(72);
    expect(mid.melds.self.axis).toBe('row');
    close(mid.backs.top.rect.left, 455.55);
    close(right(mid.backs.top.rect), 778.86);
    close(mid.melds.top.rect.left, 790.86);
    close(right(mid.melds.top.rect), 878.45);

    const overlay = base('overlayWorst');
    close(overlay.hand.rect.left, 147.24);
    close(right(overlay.hand.rect), 1186.76);
    expect(overlay.hand.count).toBe(14);
    expect(overlay.hand.drawnSlot).toBe(true);

    const afterPeng = base('afterPeng');
    close(afterPeng.hand.rect.left, 374.28);
    close(right(afterPeng.hand.rect), 1109.08);
    expect(afterPeng.hand.count).toBe(10);
    expect(afterPeng.hand.drawnSlot).toBe(false);

    const fourMelds = base('fourMeldsNoDrawn');
    close(fourMelds.hand.rect.left, 1008.46);
    close(right(fourMelds.hand.rect), 1080.14);
    expect(fourMelds.hand.count).toBe(1);
    close(fourMelds.melds.self.rect.width, 740.6);

    const selfGang = base('selfFourGang');
    close(selfGang.hand.rect.left, 966.6);
    close(right(selfGang.hand.rect), 1122);
    close(selfGang.melds.self.rect.left, 212);
    close(selfGang.melds.self.rect.width, 740.6);

    const gangHeavy = base('gangHeavy');
    close(gangHeavy.backs.top.rect.left, 388.22);
    close(right(gangHeavy.backs.top.rect), 451.28);
    close(gangHeavy.melds.top.rect.left, 463.28);
    close(right(gangHeavy.melds.top.rect), 945.78);

    // 左右牌背列：x=180..210.34 / 1123.66..1154；pitch 22；副露 lane 固定 0.65
    const normal = base('normal');
    closeRect(normal.backs.left.rect, { left: 180, top: 128, width: 30.34, height: 45.71 + 12 * 22 });
    close(normal.backs.left.tileW, 30.34);
    close(normal.backs.left.tileH, 45.71);
    expect(normal.backs.left.pitch).toBe(22);
    close(normal.backs.right.rect.left, 1123.66);
    const withLeftMeld = base('mid');
    close(withLeftMeld.melds.left.rect.left, 214.34);
    close(withLeftMeld.melds.left.rect.width, 36.4 + 4);
    close(withLeftMeld.melds.left.tileW, 36.4);
    close(withLeftMeld.melds.left.tileH, 29.7141);
    expect(withLeftMeld.melds.left.axis).toBe('column');
    expect(normal.melds.top.axis).toBe('row');
  });

  it('牌河 19+N：raw20 满格无徽标；raw21 四河 19+2 且 badgeRect 落第 20 格', () => {
    const full = mahjongTableLayoutV21(1334, 750, STATES.raw20!);
    for (const key of ['top', 'own', 'left', 'right'] as const) {
      const rv = full.rivers[key];
      expect(rv.raw, key).toBe(20);
      expect(rv.windowCount, key).toBe(20);
      expect(rv.badgeCount, key).toBe(0);
      expect(rv.windowStart, key).toBe(0);
      expect(rv.latestIndex, key).toBe(19);
      expect(rv.badgeCell, key).toBeNull();
      expect(rv.badgeRect, key).toBeNull();
    }
    const over = mahjongTableLayoutV21(1334, 750, STATES.raw21!);
    for (const key of ['top', 'own', 'left', 'right'] as const) {
      const rv = over.rivers[key];
      expect(rv.raw, key).toBe(21);
      expect(rv.windowCount, key).toBe(19);
      expect(rv.badgeCount, key).toBe(2);
      expect(rv.windowStart, key).toBe(2);
      expect(rv.latestIndex, key).toBe(18);
      expect(rv.badgeCell, key).toBe(19);
      expect(rv.badgeRect, key).not.toBeNull();
    }
    // top/own：badgeCell 19 = row 1 col 9
    closeRect(over.rivers.own.badgeRect!, {
      left: 472.16 + 9 * (37.168 + 2),
      top: 462 + (56 + 2),
      width: 37.168,
      height: 56,
    });
    // left/right：badgeCell 19 = row 4 col 3
    closeRect(over.rivers.left.badgeRect!, {
      left: 345 + 3 * (56 + 2),
      top: 256.08 + 4 * (37.168 + 2),
      width: 56,
      height: 37.168,
    });
  });

  it('听牌带：无听牌也占带（y=580..625），1/6/9/12 张都 1 行钳 9', () => {
    const zero = mahjongTableLayoutV21(1334, 750, STATES.normal!);
    expect(zero.ting.rect).toEqual({ left: 0, top: 0, width: 0, height: 0 });
    expect(zero.ting.bandTop).toBe(580);
    expect(zero.ting.bandBottom).toBe(625);
    expect(zero.ting.cols).toBe(0);
    expect(zero.ting.tileW).toBe(30);
    expect(zero.ting.tileH).toBe(45);
    expect(zero.rects.ownRiver?.top).toBe(462);

    const one = mahjongTableLayoutV21(1334, 750, { ...STATES.normal!, tingCount: 1 });
    closeRect(one.ting.rect, { left: 652, top: 580, width: 30, height: 45 });
    const six = mahjongTableLayoutV21(1334, 750, STATES.mid!);
    closeRect(six.ting.rect, { left: 572, top: 580, width: 190, height: 45 });
    const nine = mahjongTableLayoutV21(1334, 750, STATES.top29!);
    closeRect(nine.ting.rect, { left: 524, top: 580, width: 286, height: 45 });
    const twelve = mahjongTableLayoutV21(1334, 750, { ...STATES.normal!, tingCount: 12 });
    expect(twelve.ting.cols).toBe(9);
    closeRect(twelve.ting.rect, { left: 524, top: 580, width: 286, height: 45 });
    // 河不随听牌跳动
    expect(one.rivers.own.rect.top).toBe(462);
    expect(six.rivers.own.rect.top).toBe(462);
    expect(nine.rivers.own.rect.top).toBe(462);
  });
});

describe('mahjongTableLayoutV21：缩放（全嵌套输出统一变换）', () => {
  const r2 = (v: number): number => Math.round(v * 100) / 100;
  const trRect = (r: Rect, ox: number, oy: number, u: number): Rect => ({
    left: r2(ox + r.left * u),
    top: r2(oy + r.top * u),
    width: r2(r.width * u),
    height: r2(r.height * u),
  });

  it('2400×1080：u=1.44 / offsetX=239.52；全部嵌套 rect 与尺寸按 base 变换', () => {
    const l = mahjongTableLayoutV21(2400, 1080, STATES.mid!);
    expect(l.u).toBe(1.44);
    expect(l.offsetX).toBeCloseTo(239.52, 6);
    expect(l.offsetY).toBe(0);
    const base = mahjongTableLayoutV21(1334, 750, STATES.mid!);
    const u = l.u;
    const ox = l.offsetX;
    const oy = l.offsetY;
    const rectEq = (actual: Rect, expected: Rect, label: string) => {
      const e = trRect(expected, ox, oy, u);
      expect(Math.abs(actual.left - e.left), `${label}.left`).toBeLessThanOrEqual(0.03);
      expect(Math.abs(actual.top - e.top), `${label}.top`).toBeLessThanOrEqual(0.03);
      expect(Math.abs(actual.width - e.width), `${label}.width`).toBeLessThanOrEqual(0.03);
      expect(Math.abs(actual.height - e.height), `${label}.height`).toBeLessThanOrEqual(0.03);
    };
    const numEq = (actual: number, expected: number, label: string) => {
      expect(Math.abs(actual - expected * u), `${label}: ${actual} vs ${expected * u}`).toBeLessThanOrEqual(0.03);
    };

    for (const [key, r] of Object.entries(base.rects)) {
      rectEq(l.rects[key]!, r, `rects.${key}`);
    }
    for (const key of ['top', 'own', 'left', 'right'] as const) {
      const b = base.rivers[key];
      const a = l.rivers[key];
      rectEq(a.rect, b.rect, `rivers.${key}.rect`);
      numEq(a.tileW, b.tileW, `rivers.${key}.tileW`);
      numEq(a.tileH, b.tileH, `rivers.${key}.tileH`);
      numEq(a.gap, b.gap, `rivers.${key}.gap`);
      if (b.badgeRect) {
        expect(a.badgeRect, `rivers.${key}.badgeRect`).not.toBeNull();
        rectEq(a.badgeRect!, b.badgeRect, `rivers.${key}.badgeRect`);
      }
    }
    {
      const b = base.backs.top;
      const a = l.backs.top;
      rectEq(a.rect, b.rect, 'backs.top.rect');
      numEq(a.tileW, b.tileW, 'backs.top.tileW');
      numEq(a.tileH, b.tileH, 'backs.top.tileH');
      numEq(a.gap, b.gap, 'backs.top.gap');
    }
    for (const key of ['left', 'right'] as const) {
      const b = base.backs[key];
      const a = l.backs[key];
      rectEq(a.rect, b.rect, `backs.${key}.rect`);
      numEq(a.tileW, b.tileW, `backs.${key}.tileW`);
      numEq(a.tileH, b.tileH, `backs.${key}.tileH`);
      numEq(a.pitch, b.pitch, `backs.${key}.pitch`);
    }
    for (const key of ['self', 'top', 'left', 'right'] as const) {
      const b = base.melds[key];
      const a = l.melds[key];
      rectEq(a.rect, b.rect, `melds.${key}.rect`);
      numEq(a.tileW, b.tileW, `melds.${key}.tileW`);
      numEq(a.tileH, b.tileH, `melds.${key}.tileH`);
      numEq(a.overlap, b.overlap, `melds.${key}.overlap`);
      numEq(a.groupGap, b.groupGap, `melds.${key}.groupGap`);
    }
    rectEq(l.hand.rect, base.hand.rect, 'hand.rect');
    numEq(l.hand.tileW, base.hand.tileW, 'hand.tileW');
    numEq(l.hand.tileH, base.hand.tileH, 'hand.tileH');
    numEq(l.hand.gap, base.hand.gap, 'hand.gap');
    numEq(l.hand.drawnGap, base.hand.drawnGap, 'hand.drawnGap');
    numEq(l.hand.meldGap, base.hand.meldGap, 'hand.meldGap');
    numEq(l.hand.lift, base.hand.lift, 'hand.lift');
    rectEq(l.ting.rect, base.ting.rect, 'ting.rect');
    rectEq(l.ting.band, base.ting.band, 'ting.band');
    numEq(l.ting.tileW, base.ting.tileW, 'ting.tileW');
    numEq(l.ting.tileH, base.ting.tileH, 'ting.tileH');
    numEq(l.ting.bandTop, base.ting.bandTop, 'ting.bandTop');
    numEq(l.ting.bandBottom, base.ting.bandBottom, 'ting.bandBottom');
    for (const key of ['top', 'left', 'right', 'self'] as const) {
      rectEq(l.seatPlates[key], base.seatPlates[key], `seatPlates.${key}`);
      rectEq(l.cornerBadges[key].lack, base.cornerBadges[key].lack, `cornerBadges.${key}.lack`);
      rectEq(l.cornerBadges[key].status, base.cornerBadges[key].status, `cornerBadges.${key}.status`);
      rectEq(l.callouts[key], base.callouts[key], `callouts.${key}`);
      close(l.bannerAnchors[key].x, ox + base.bannerAnchors[key].x * u);
      close(l.bannerAnchors[key].y, oy + base.bannerAnchors[key].y * u);
    }
    rectEq(l.prompt, base.prompt, 'prompt');
    rectEq(l.discard, base.discard, 'discard');
    rectEq(l.playSlots.first, base.playSlots.first, 'playSlots.first');
    rectEq(l.playSlots.second, base.playSlots.second, 'playSlots.second');
    rectEq(l.hub.rect, base.hub.rect, 'hub.rect');
    close(l.hub.left, ox + base.hub.left * u);
    close(l.hub.top, oy + base.hub.top * u);
    close(l.hub.width, base.hub.width * u);
    close(l.hub.height, base.hub.height * u);
    close(l.hub.cx, ox + base.hub.cx * u);
    close(l.hub.cy, oy + base.hub.cy * u);
    close(l.hub.r, base.hub.r * u);

    // 抽查关键缩放值
    close(l.rivers.own.rect.left, 919.43);
    close(l.backs.left.pitch, 22 * 1.44);
    close(l.prompt.left, 796.8);
    close(l.prompt.top, 653.76);
    close(l.prompt.width, 806.4);
    close(l.prompt.height, 175.68);
    close(l.ting.tileW, 30 * 1.44);
    // prompt 缩放后仍只覆盖自家河（不碰 hub/ting/hand/侧河）
    const hit = (a: Rect, b: Rect) =>
      a.left < right(b) - 0.01 &&
      b.left < right(a) - 0.01 &&
      a.top < bottom(b) - 0.01 &&
      b.top < bottom(a) - 0.01;
    expect(hit(l.prompt, l.hub.rect)).toBe(false);
    expect(hit(l.prompt, l.ting.rect)).toBe(false);
    expect(hit(l.prompt, l.hand.rect)).toBe(false);
    expect(hit(l.prompt, l.rivers.left.rect)).toBe(false);
    expect(hit(l.prompt, l.rivers.right.rect)).toBe(false);
    expect(l.prompt.top).toBeLessThan(l.rivers.own.rect.top);
    close(bottom(l.prompt), bottom(l.rivers.own.rect));
  });

  it('2668×1500：u=2 / offset 0；2668×1500 的嵌套输出全等比', () => {
    const l = mahjongTableLayoutV21(2668, 1500, STATES.normal!);
    expect(l.u).toBe(2);
    expect(l.offsetX).toBe(0);
    expect(l.offsetY).toBe(0);
    close(l.hand.rect.left, 378.14);
    close(l.hand.tileW, 2 * 108 * (75 / 113));
    close(l.backs.left.pitch, 44);
    close(l.rivers.top.rect.left, 944.32);
    close(l.prompt.left, 774);
    close(l.discard.top, 1316);
    close(l.melds.left.tileW, 2 * 56 * 0.65);
  });
});

describe('mahjongTableLayoutV21：防御与输入归一', () => {
  it('非法 W/H 回退 base；不修改入参', () => {
    const st = input({ top: seat(5, [3, 4], 7, { drawnSlot: true }) });
    const snapshot = JSON.stringify(st);
    for (const [W, H] of [
      [NaN, 750],
      [0, 750],
      [-10, 750],
      [1334, NaN],
      [1334, 0],
    ] as Array<[number, number]>) {
      const l = mahjongTableLayoutV21(W, H, st);
      expect(l.u).toBe(1);
      expect(l.offsetX).toBe(0);
      expect(l.offsetY).toBe(0);
      expect(l.checks).toEqual([]);
    }
    expect(JSON.stringify(st)).toBe(snapshot);
  });

  it('handCount 显式有限数归一：0/负数→1、NaN/undefined→fallback、小数 floor', () => {
    const raw = (handCount: unknown, meldSizes: number[] = []) =>
      mahjongTableLayoutV21(1334, 750, {
        top: seat(0, [], 13),
        left: seat(0, [], 13),
        right: seat(0, [], 13),
        self: { discards: 0, meldSizes, handCount: handCount as number, drawnSlot: false },
      });
    expect(raw(0).hand.count).toBe(1);
    expect(raw(-3).hand.count).toBe(1);
    expect(raw(Number.NaN, [3]).hand.count).toBe(10);
    expect(raw(undefined).hand.count).toBe(13);
    expect(raw(3.9).hand.count).toBe(3);
    expect(raw(1).hand.count).toBe(1);
  });

  it('副露组截断 4 组、尺寸 3/4 归一；负弃牌归零', () => {
    const l = mahjongTableLayoutV21(1334, 750, {
      top: { discards: -5, meldSizes: [5, 2, 0, 3, 4], handCount: 13, drawnSlot: false },
      left: seat(),
      right: seat(),
      self: seat(),
    });
    expect(l.melds.top.sizes).toEqual([4, 3, 3, 3]);
    expect(l.rivers.top.raw).toBe(0);
    expect(l.checks).toEqual([]);
  });

  it('tingCount NaN / 非数值 / 负数归一为 0（不产生 NaN cols）', () => {
    for (const tingCount of [Number.NaN, 'abc' as unknown as number, -3, 0]) {
      const l = mahjongTableLayoutV21(1334, 750, {
        ...STATES.normal!,
        tingCount,
      });
      expect(l.ting.cols).toBe(0);
      expect(l.ting.rows).toBe(0);
      expect(l.ting.rect).toEqual({ left: 0, top: 0, width: 0, height: 0 });
      expect(Number.isNaN(l.ting.cols)).toBe(false);
      expect(l.checks).toEqual([]);
    }
  });

  it('主 token 表与原型一致（关键值）', () => {
    expect(MAHJONG_TABLE_TOKENS_V21.seatPlateW).toBe(124);
    expect(MAHJONG_TABLE_TOKENS_V21.seatPlateH).toBe(48);
    expect(MAHJONG_TABLE_TOKENS_V21.handH).toBe(108);
    expect(MAHJONG_TABLE_TOKENS_V21.topRiverCols).toBe(10);
    expect(MAHJONG_TABLE_TOKENS_V21.sideRiverCols).toBe(4);
    expect(MAHJONG_TABLE_TOKENS_V21.hubSize).toBe(160);
    expect(MAHJONG_TABLE_TOKENS_V21.displayCap).toBe(20);
    expect(MAHJONG_TABLE_TOKENS_V21.visibleCap).toBe(19);
    expect(MAHJONG_TABLE_TOKENS_V21.badgeW).toBe(36);
    expect(MAHJONG_TABLE_TOKENS_V21.badgeH).toBe(18);
  });
});
