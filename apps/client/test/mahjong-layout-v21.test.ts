import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  mahjongHudScale,
  mahjongTableLayoutV21,
  MAHJONG_TABLE_TOKENS_V21,
  type Rect,
  type SeatLoadV21,
  type TableInputV21,
} from '../src/game/mahjong-layout-v21';
import { layoutMetrics } from '../src/composables/useLandscapeCanvas';

const close = (actual: number, expected: number, tol = 0.03): void => {
  expect(Math.abs(actual - expected), `${actual} vs ${expected}`).toBeLessThanOrEqual(tol);
};
const r2 = (v: number): number => Math.round(v * 100) / 100;
const closeRect = (actual: Rect, expected: Rect, tol = 0.03): void => {
  close(actual.left, expected.left, tol);
  close(actual.top, expected.top, tol);
  close(actual.width, expected.width, tol);
  close(actual.height, expected.height, tol);
};
const right = (r: Rect): number => r.left + r.width;
const bottom = (r: Rect): number => r.top + r.height;
const hit = (a: Rect, b: Rect): boolean =>
  a.width > 0 &&
  b.width > 0 &&
  a.left < right(b) - 0.01 &&
  b.left < right(a) - 0.01 &&
  a.top < bottom(b) - 0.01 &&
  b.top < bottom(a) - 0.01;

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
  fourteenBacks: input({
    top: seat(0, [], 14),
    left: seat(0, [], 14),
    right: seat(0, [], 14),
    self: seat(0, [], 13),
    tingCount: 0,
  }),
};

const CANVASES: Array<[number, number]> = [
  // 16:9 基准/缩放/物理
  [1334, 750],
  [2668, 1500],
  [1280, 720],
  [1334, 750.375],
  [2400, 1350],
  // 宽屏手机（设计/物理）
  [1500, 750],
  [1623.076923, 750],
  [1666.666667, 750],
  [1750, 750],
  [1778, 750],
  [844, 390],
  [2400, 1080],
  [1280, 590],
  // 高屏/平板
  [1334, 833],
  [1334, 889.33],
  [1334, 1000],
  [1334, 1000.5],
  [1024, 768],
  [1500, 1000],
  // 边界/极限/超限（cap 1800×1100）
  [1800, 750],
  [1334, 1100],
  [1334, 1334],
  [3000, 750],
  [1334, 1600],
  [4000, 1500],
];

describe('mahjongTableLayoutV21：25 档 × 16 态 checks 全绿（400 例）', () => {
  it('全部画布/状态 checks 为空数组', () => {
    let total = 0;
    for (const [W, H] of CANVASES) {
      for (const [name, st] of Object.entries(STATES)) {
        const l = mahjongTableLayoutV21(W, H, st);
        expect(l.checks, `${W}x${H} ${name}`).toEqual([]);
        total += 1;
      }
    }
    expect(total).toBe(400);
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
    closeRect(l.seatPlates.top, { left: 1166, top: 76, width: 156, height: 48 });
    closeRect(l.seatPlates.left, { left: 12, top: 260, width: 156, height: 48 });
    closeRect(l.seatPlates.right, { left: 1166, top: 260, width: 156, height: 48 });
    closeRect(l.seatPlates.self, { left: 12, top: 568, width: 156, height: 48 });
    closeRect(l.callouts.top, { left: 1162, top: 132, width: 152, height: 96 });
    closeRect(l.callouts.left, { left: 16, top: 154, width: 152, height: 96 });
    closeRect(l.callouts.right, { left: 1162, top: 316, width: 152, height: 96 });
    closeRect(l.callouts.self, { left: 427, top: 580, width: 480, height: 44 });
    expect(l.bannerAnchors.top).toEqual({ x: 1238, y: 180 });
    expect(l.bannerAnchors.left).toEqual({ x: 92, y: 202 });
    expect(l.bannerAnchors.right).toEqual({ x: 1238, y: 364 });
    expect(l.bannerAnchors.self).toEqual({ x: 667, y: 602 });
    // 角标：缺/状态 36×18；庄/托 20×18；缺右上、状态右下、庄左上、托左下
    expect(l.cornerBadges.top.lack).toEqual({ left: 1294, top: 70, width: 36, height: 18 });
    expect(l.cornerBadges.top.status).toEqual({ left: 1294, top: 110, width: 36, height: 18 });
    expect(l.cornerBadges.top.dealer).toEqual({ left: 1162, top: 70, width: 20, height: 18 });
    expect(l.cornerBadges.top.trustee).toEqual({ left: 1162, top: 110, width: 20, height: 18 });
    expect(l.cornerBadges.self.lack).toEqual({ left: 140, top: 562, width: 36, height: 18 });
    expect(l.cornerBadges.self.status).toEqual({ left: 140, top: 602, width: 36, height: 18 });
    expect(l.cornerBadges.self.dealer).toEqual({ left: 8, top: 562, width: 20, height: 18 });
    expect(l.cornerBadges.self.trustee).toEqual({ left: 8, top: 602, width: 20, height: 18 });
    expect(l.cornerBadges.left.lack).toEqual({ left: 140, top: 254, width: 36, height: 18 });
    expect(l.cornerBadges.left.dealer).toEqual({ left: 8, top: 254, width: 20, height: 18 });
    expect(l.cornerBadges.right.status).toEqual({ left: 1294, top: 294, width: 36, height: 18 });
    expect(l.cornerBadges.right.trustee).toEqual({ left: 1162, top: 294, width: 20, height: 18 });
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

    // 左右牌背列：x=212..242.34 / 1091.66..1122；pitch 22；副露 lane 固定 0.65
    const normal = base('normal');
    closeRect(normal.backs.left.rect, { left: 212, top: 128, width: 30.34, height: 45.71 + 12 * 22 });
    close(normal.backs.left.tileW, 30.34);
    close(normal.backs.left.tileH, 45.71);
    expect(normal.backs.left.pitch).toBe(22);
    close(normal.backs.right.rect.left, 1091.66);
    const withLeftMeld = base('mid');
    close(withLeftMeld.melds.left.rect.left, 246.34);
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

describe('mahjongTableLayoutV21：缩放与嵌套输出（设计画布 × u）', () => {
  const trRect = (r: Rect, ox: number, oy: number, u: number): Rect => ({
    left: r2(ox + r.left * u),
    top: r2(oy + r.top * u),
    width: r2(r.width * u),
    height: r2(r.height * u),
  });

  it('2400×1080：u=1.44 / 设计画布 1666.6667×750；嵌套输出与 bar 特例', () => {
    const u = 1.44;
    const designW = 2400 / u;
    const designH = 750;
    for (const name of ['mid', 'raw21', 'overlayWorst'] as const) {
      const st = STATES[name]!;
      const l = mahjongTableLayoutV21(2400, 1080, st);
      expect(l.u).toBeCloseTo(1.44, 9);
      expect(l.offsetX).toBeCloseTo(0, 9);
      expect(l.offsetY).toBeCloseTo(0, 9);
      expect(l.designW).toBeCloseTo(designW, 6);
      expect(l.designH).toBeCloseTo(designH, 6);
      expect(l.frameW).toBeCloseTo(designW, 6);
      expect(l.frameH).toBeCloseTo(designH, 6);
      const base = mahjongTableLayoutV21(designW, designH, st);
      expect(base.u).toBeCloseTo(1, 9);
      const tol = 0.05;
      const rectEq = (actual: Rect, expected: Rect, label: string) => {
        const e = trRect(expected, 0, 0, u);
        expect(Math.abs(actual.left - e.left), `${name} ${label}.left`).toBeLessThanOrEqual(tol);
        expect(Math.abs(actual.top - e.top), `${name} ${label}.top`).toBeLessThanOrEqual(tol);
        expect(Math.abs(actual.width - e.width), `${name} ${label}.width`).toBeLessThanOrEqual(tol);
        expect(Math.abs(actual.height - e.height), `${name} ${label}.height`).toBeLessThanOrEqual(tol);
      };
      const numEq = (actual: number, expected: number, label: string) => {
        expect(
          Math.abs(actual - expected * u),
          `${name} ${label}: ${actual} vs ${expected * u}`,
        ).toBeLessThanOrEqual(tol);
      };

      for (const [key, r] of Object.entries(base.rects)) {
        if (key === 'bar') continue;
        rectEq(l.rects[key]!, r, `rects.${key}`);
      }
      expect(l.rects.bar).toEqual({ left: 0, top: 0, width: 2400, height: r2(64 * u) });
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
        for (const slot of ['lack', 'status', 'dealer', 'trustee'] as const) {
          rectEq(l.cornerBadges[key][slot], base.cornerBadges[key][slot], `cornerBadges.${key}.${slot}`);
        }
        rectEq(l.callouts[key], base.callouts[key], `callouts.${key}`);
        close(l.bannerAnchors[key].x, base.bannerAnchors[key].x * u, tol);
        close(l.bannerAnchors[key].y, base.bannerAnchors[key].y * u, tol);
      }
      rectEq(l.prompt, base.prompt, 'prompt');
      rectEq(l.discard, base.discard, 'discard');
      rectEq(l.playSlots.first, base.playSlots.first, 'playSlots.first');
      rectEq(l.playSlots.second, base.playSlots.second, 'playSlots.second');
      rectEq(l.hub.rect, base.hub.rect, 'hub.rect');
      expect(l.hub.left).toBe(l.hub.rect.left);
      expect(l.hub.top).toBe(l.hub.rect.top);
      numEq(l.hub.cx, base.hub.cx, 'hub.cx');
      numEq(l.hub.cy, base.hub.cy, 'hub.cy');
      numEq(l.hub.r, base.hub.r, 'hub.r');
      // prompt 缩放后仍只覆盖自家河
      expect(hit(l.prompt, l.hub.rect)).toBe(false);
      expect(hit(l.prompt, l.ting.rect)).toBe(false);
      expect(hit(l.prompt, l.hand.rect)).toBe(false);
      expect(hit(l.prompt, l.rivers.left.rect)).toBe(false);
      expect(hit(l.prompt, l.rivers.right.rect)).toBe(false);
      expect(l.prompt.top).toBeLessThan(l.rivers.own.rect.top);
      close(bottom(l.prompt), bottom(l.rivers.own.rect), tol);
    }

    const l = mahjongTableLayoutV21(2400, 1080, STATES.raw21!);
    expect(l.rivers.own.badgeRect).not.toBeNull();
    close(l.rects.leftPlate!.left, 12 * u, 0.05);
    close(right(l.rects.rightPlate!), 2400 - 12 * u, 0.05);
    close(l.seatPlates.self.left, 12 * u, 0.05);
    close(l.backs.left.rect.left, 212 * u, 0.05);
    close(right(l.backs.right.rect), 2400 - 212 * u, 0.05);
    close(l.hub.cx, 1200, 0.05);
    close(right(l.discard), 2400 - 12 * u, 0.05);
    close(l.rects.rightPlate!.left, (designW - 168) * u, 0.05);
    close(l.backs.left.pitch, 22 * u, 0.05);
    close(l.rivers.own.rect.left, 919.43, 0.05);
    close(l.melds.left.tileW, 56 * 0.65 * u, 0.05);
    const withMeld = mahjongTableLayoutV21(2400, 1080, STATES.mid!);
    close(withMeld.melds.left.rect.left, 246.34 * u, 0.05);
  });

  it('2668×1500：u=2 / offset 0 / v21 逐值×2 + raw 字段', () => {
    const l = mahjongTableLayoutV21(2668, 1500, STATES.normal!);
    expect(l.u).toBe(2);
    expect(l.designW).toBeCloseTo(1334, 6);
    expect(l.designH).toBeCloseTo(750, 6);
    expect(l.frameW).toBeCloseTo(1334, 6);
    expect(l.frameH).toBeCloseTo(750, 6);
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

describe('mahjongTableLayoutV21：自家浮条只豁免听牌带', () => {
  it('只豁免 calloutSelf×ting 一对，仍避开河/手牌/按钮/副露/座位牌', () => {
    const l = mahjongTableLayoutV21(1334, 750, STATES.mid!);
    expect(l.ting.rect.width).toBeGreaterThan(0);
    expect(l.melds.self.rect.width).toBeGreaterThan(0);
    expect(hit(l.callouts.self, l.ting.rect)).toBe(true);
    expect(l.checks).toEqual([]);
    expect(hit(l.callouts.self, l.rivers.own.rect)).toBe(false);
    expect(hit(l.callouts.self, l.hand.rect)).toBe(false);
    expect(hit(l.callouts.self, l.playSlots.first)).toBe(false);
    expect(hit(l.callouts.self, l.playSlots.second)).toBe(false);
    expect(hit(l.callouts.self, l.melds.self.rect)).toBe(false);
    expect(hit(l.callouts.self, l.seatPlates.self)).toBe(false);
  });
});

describe('mahjongTableLayoutV21：响应式锚点（宽屏 / 高屏 / 物理 16:9 / cap / 安全区）', () => {
  it('宽屏：左右扇区贴安全边、居中组居中、尺寸 token 不变', () => {
    const m = layoutMetrics(844, 390);
    const cases: Array<[number, number]> = [
      [m.width, m.height],
      [1666.6666667, 750],
      [1750, 750],
    ];
    for (const [W, H] of cases) {
      const l = mahjongTableLayoutV21(W, H, STATES.mid!);
      const tol = 0.01;
      expect(l.u).toBeCloseTo(1, 9);
      expect(l.designW).toBeCloseTo(W, 6);
      expect(l.designH).toBeCloseTo(H, 6);
      expect(l.frameW).toBeCloseTo(W, 6);
      expect(l.frameH).toBeCloseTo(H, 6);
      expect(l.offsetX).toBeCloseTo(0, 9);
      expect(l.offsetY).toBeCloseTo(0, 9);
      // 尺寸 token 不变
      expect(l.hand.tileW).toBeCloseTo(108 * (75 / 113), 2);
      expect(l.hand.tileH).toBe(108);
      expect(l.seatPlates.left.width).toBeCloseTo(156, 2);
      expect(l.seatPlates.left.height).toBeCloseTo(48, 2);
      expect(l.hub.width).toBeCloseTo(160, 2);
      expect(l.hub.height).toBeCloseTo(160, 2);
      expect(l.rivers.own.tileW).toBeCloseTo(37.168, 2);
      expect(l.rivers.left.tileW).toBeCloseTo(56, 2);
      expect(l.backs.left.tileW).toBeCloseTo(45.714 * (75 / 113), 2);
      expect(l.melds.left.tileW).toBeCloseTo(56 * 0.65, 2);
      // 左贴边
      close(l.seatPlates.left.left, 12, tol);
      close(l.seatPlates.self.left, 12, tol);
      close(l.callouts.left.left, 16, tol);
      close(l.callouts.self.left + l.callouts.self.width / 2, W / 2, tol);
      close(l.callouts.self.width, 480, tol);
      close(l.callouts.self.height, 44, tol);
      close(l.backs.left.rect.left, 212, tol);
      close(l.melds.left.rect.left, 246.34, tol);
      // 右贴边
      close(right(l.seatPlates.right), W - 12, tol);
      close(right(l.callouts.right), W - 20, tol);
      close(right(l.callouts.top), W - 20, tol);
      close(right(l.seatPlates.top), W - 12, tol);
      close(l.seatPlates.top.left, W - 168, tol);
      close(right(l.backs.right.rect), W - 212, tol);
      close(right(l.melds.right.rect), W - 246.34, tol);
      expect(l.callouts.left.height).toBeCloseTo(96, 2);
      close(l.discard.left, W - 108, tol);
      close(right(l.discard), W - 12, tol);
      close(l.playSlots.first.left, W - 108, tol);
      close(l.playSlots.second.left, W - 108, tol);
      // 居中组
      close(l.hub.cx, W / 2, tol);
      close(l.hub.rect.left + l.hub.width / 2, W / 2, tol);
      close(l.rivers.top.rect.left + l.rivers.top.rect.width / 2, W / 2, tol);
      close(l.rivers.own.rect.left + l.rivers.own.rect.width / 2, W / 2, tol);
      close(l.prompt.left + l.prompt.width / 2, W / 2, tol);
      close(l.ting.rect.left + l.ting.rect.width / 2, W / 2, tol);
      const selfGroupLeft = Math.min(l.melds.self.rect.left, l.hand.rect.left);
      const selfGroupRight = Math.max(right(l.melds.self.rect), right(l.hand.rect));
      close((selfGroupLeft + selfGroupRight) / 2, W / 2, tol);
      const topLeft = Math.min(
        l.backs.top.rect.left,
        l.melds.top.rect.width > 0 ? l.melds.top.rect.left : l.backs.top.rect.left,
      );
      const topRight = Math.max(
        right(l.backs.top.rect),
        l.melds.top.rect.width > 0 ? right(l.melds.top.rect) : right(l.backs.top.rect),
      );
      close((topLeft + topRight) / 2, W / 2, tol);
      // 环尺寸/相互间距不变
      close(l.rivers.own.rect.top - l.rivers.top.rect.top, 332, tol);
      close(l.hub.rect.top - bottom(l.rivers.top.rect), 29, tol);
      close(l.rivers.own.rect.top - bottom(l.hub.rect), 29, tol);
      close(l.hub.rect.left - right(l.rivers.left.rect), 12, tol);
      close(l.rivers.right.rect.left - right(l.hub.rect), 12, tol);
      // 垂直仍为 16:9 基线（H=750）
      close(l.hand.rect.top, 630, tol);
      close(l.seatPlates.left.top, 260, tol);
      close(l.hub.cy, 353, tol);
    }
  });

  it('高屏：顶部贴顶、底部贴底、侧区随 dy、环居中、牌河不跳动', () => {
    for (const H of [1000.5, 889.33, 1000]) {
      const W = 1334;
      const dy = (H - 750) / 2;
      const cy = 353 + dy;
      const tol = 0.01;
      const l = mahjongTableLayoutV21(W, H, STATES.mid!);
      expect(l.u).toBeCloseTo(1, 9);
      close(l.designW, 1334, tol);
      close(l.designH, H, tol);
      close(l.offsetX, 0, tol);
      close(l.offsetY, 0, tol);
      // 顶部
      close(l.backs.top.rect.top, 70, tol);
      close(l.melds.top.rect.top, 70, tol);
      close(l.seatPlates.top.top, 76, tol);
      close(l.callouts.top.top, 132, tol);
      // 底部
      close(l.hand.rect.top, H - 120, tol);
      close(bottom(l.hand.rect), H - 12, tol);
      close(bottom(l.melds.self.rect), bottom(l.hand.rect), tol);
      close(l.ting.bandTop, H - 170, tol);
      close(l.ting.bandBottom, H - 125, tol);
      close(l.ting.band.top, H - 170, tol);
      close(l.ting.band.left, W / 2 - 160, tol);
      close(l.ting.band.width, 320, tol);
      close(l.ting.band.height, 45, tol);
      close(l.seatPlates.self.top, H - 182, tol);
      close(l.callouts.self.top, H - 170, tol);
      close(l.callouts.left.top, 154 + dy, tol);
      close(l.callouts.right.top, 316 + dy, tol);
      close(l.callouts.self.left + l.callouts.self.width / 2, W / 2, tol);
      close(l.callouts.self.height, 44, tol);
      close(l.discard.top, H - 92, tol);
      close(l.playSlots.first.top, H - 164, tol);
      close(l.playSlots.second.top, H - 236, tol);
      close(right(l.discard), W - 12, tol);
      // 中央环
      close(l.hub.cy, cy, tol);
      close(l.hub.rect.top + l.hub.height / 2, cy, tol);
      close(l.rivers.top.rect.top, cy - 223, tol);
      close(l.rivers.own.rect.top, cy + 109, tol);
      close(l.rivers.left.rect.top, cy - 96.92, tol);
      close(l.rivers.right.rect.top, cy - 96.92, tol);
      close(l.rivers.own.rect.top - l.rivers.top.rect.top, 332, tol);
      close(l.prompt.top, cy + 101, tol);
      close(bottom(l.prompt), cy + 223, tol);
      close(l.prompt.left, W / 2 - 280, tol);
      close(l.hub.rect.left + l.hub.width / 2, W / 2, tol);
      // 左右扇区随中线
      close(l.seatPlates.left.top, 260 + dy, tol);
      close(l.seatPlates.right.top, 260 + dy, tol);
      close(l.backs.left.rect.top, 128 + dy, tol);
      close(l.backs.right.rect.top, 128 + dy, tol);
      close(l.melds.left.rect.top, 128 + dy, tol);
      close(l.melds.right.rect.top, 128 + dy, tol);
      close(l.callouts.left.top, 154 + dy, tol);
      close(l.backs.left.pitch, 22, tol);
      close(l.backs.right.pitch, 22, tol);
      // group 居中（含副露）
      const selfGroupLeft = Math.min(l.melds.self.rect.left, l.hand.rect.left);
      const selfGroupRight = Math.max(right(l.melds.self.rect), right(l.hand.rect));
      close((selfGroupLeft + selfGroupRight) / 2, W / 2, tol);
      // 牌河不随听牌/副露/张数抖动
      const plain = mahjongTableLayoutV21(W, H, STATES.normal!);
      close(l.rivers.own.rect.top, plain.rivers.own.rect.top, tol);
      close(l.rivers.top.rect.top, plain.rivers.top.rect.top, tol);
      expect(hit(l.prompt, l.hub.rect)).toBe(false);
      expect(hit(l.prompt, l.ting.rect)).toBe(false);
      expect(hit(l.prompt, l.hand.rect)).toBe(false);
    }
  });

  it('物理 16:9：layoutMetrics(1280,720) 设计画布 1334×750.375 专项', () => {
    const m = layoutMetrics(1280, 720);
    expect(m.width).toBeCloseTo(1334, 6);
    expect(m.height).toBeCloseTo(750.375, 6);
    const dl = mahjongTableLayoutV21(m.width, m.height, STATES.normal!);
    expect(dl.u).toBe(1);
    expect(dl.designW).toBeCloseTo(1334, 6);
    expect(dl.designH).toBeCloseTo(750.375, 6);
    expect(dl.checks).toEqual([]);
    close(dl.hub.cy, 353.1875, 0.01);
    close(dl.hand.rect.top, 630.375, 0.01);
    close(dl.rects.topBacks!.top, 70, 0.01);
    close(dl.rects.topPlate!.top, 76, 0.01);
    close(dl.discard.top, 658.375, 0.01);
    // 合成物理分辨率与设计画布×scale 在容差内一致
    const phys = mahjongTableLayoutV21(1280, 720, STATES.normal!);
    const s = m.scale;
    expect(phys.u).toBeCloseTo(s, 9);
    expect(phys.designW).toBeCloseTo(1334, 6);
    expect(phys.designH).toBeCloseTo(750.375, 6);
    expect(phys.checks).toEqual([]);
    for (const [label, a, b] of [
      ['topBacks.top', phys.rects.topBacks!.top, dl.rects.topBacks!.top * s],
      ['topPlate.top', phys.rects.topPlate!.top, dl.rects.topPlate!.top * s],
      ['hand.top', phys.hand.rect.top, dl.hand.rect.top * s],
      ['hand.left', phys.hand.rect.left, dl.hand.rect.left * s],
      ['hub.cy', phys.hub.cy, dl.hub.cy * s],
      ['discard.top', phys.discard.top, dl.discard.top * s],
      ['ownRiver.top', phys.rivers.own.rect.top, dl.rivers.own.rect.top * s],
    ] as Array<[string, number, number]>) {
      expect(Math.abs(a - b), `${label}: ${a} vs ${b}`).toBeLessThanOrEqual(0.05);
    }
    // 与旧 v21 居中模型相比，顶/底锚点偏差 ≤0.5 物理 px
    const oldOffsetY = (720 - 750 * s) / 2;
    const oldTop = oldOffsetY + 70 * s;
    const oldHandTop = oldOffsetY + 630 * s;
    expect(Math.abs(phys.rects.topBacks!.top - oldTop)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(phys.hand.rect.top - oldHandTop)).toBeLessThanOrEqual(0.5);
  });

  it('cap：1800×1100 上限、对称居中、bar 全宽、2D 陷阱', () => {
    {
      const l = mahjongTableLayoutV21(3000, 750, STATES.mid!);
      expect(l.u).toBe(1);
      expect(l.designW).toBeCloseTo(3000, 6);
      expect(l.designH).toBeCloseTo(750, 6);
      expect(l.frameW).toBeCloseTo(1800, 6);
      expect(l.frameH).toBeCloseTo(750, 6);
      expect(l.offsetX).toBeCloseTo(600, 6);
      expect(l.offsetY).toBeCloseTo(0, 6);
      close(l.seatPlates.left.left, 612, 0.01);
      close(right(l.seatPlates.right), 2388, 0.01);
      close(l.hub.cx, 1500, 0.01);
      close(l.prompt.left + l.prompt.width / 2, 1500, 0.01);
      expect(l.rects.bar).toEqual({ left: 0, top: 0, width: 3000, height: 64 });
    }
    {
      const l = mahjongTableLayoutV21(1334, 1334, STATES.mid!);
      expect(l.u).toBe(1);
      expect(l.designW).toBeCloseTo(1334, 6);
      expect(l.designH).toBeCloseTo(1334, 6);
      expect(l.frameW).toBeCloseTo(1334, 6);
      expect(l.frameH).toBeCloseTo(1100, 6);
      expect(l.offsetX).toBeCloseTo(0, 6);
      expect(l.offsetY).toBeCloseTo(117, 6);
      close(l.rects.topBacks!.top, 187, 0.01);
      close(bottom(l.hand.rect), 1205, 0.01);
      close(l.hub.cy, 645, 0.01);
      close(l.hub.rect.top, 565, 0.01);
      expect(l.rects.bar).toEqual({ left: 0, top: 0, width: 1334, height: 64 });
    }
    {
      const l = mahjongTableLayoutV21(1334, 1600, STATES.normal!);
      expect(l.offsetY).toBeCloseTo(250, 6);
      close(l.rects.topBacks!.top, 320, 0.01);
      close(l.hand.rect.top, 1230, 0.01);
      close(bottom(l.hand.rect), 1338, 0.01);
    }
    {
      const l = mahjongTableLayoutV21(4000, 1500, STATES.normal!);
      expect(l.u).toBe(2);
      expect(l.designW).toBeCloseTo(2000, 6);
      expect(l.designH).toBeCloseTo(750, 6);
      expect(l.frameW).toBeCloseTo(1800, 6);
      expect(l.frameH).toBeCloseTo(750, 6);
      expect(l.offsetX).toBeCloseTo(200, 6);
      expect(l.offsetY).toBeCloseTo(0, 6);
      close(l.seatPlates.left.left, 224, 0.01);
      close(right(l.seatPlates.right), 3776, 0.01);
      close(l.hub.cx, 2000, 0.01);
      expect(l.rects.bar).toEqual({ left: 0, top: 0, width: 4000, height: 128 });
    }
    for (const [W, H] of [[1800, 750], [1334, 1100]] as Array<[number, number]>) {
      const l = mahjongTableLayoutV21(W, H, STATES.normal!);
      expect(l.u).toBe(1);
      expect(l.frameW).toBeCloseTo(Math.min(W, 1800), 6);
      expect(l.frameH).toBeCloseTo(Math.min(H, 1100), 6);
      expect(l.offsetX).toBeCloseTo(0, 6);
      expect(l.offsetY).toBeCloseTo(0, 6);
      expect(l.checks).toEqual([]);
    }
    {
      const l = mahjongTableLayoutV21(1800, 1100, STATES.normal!);
      expect(l.u).toBeCloseTo(1800 / 1334, 6);
      expect(l.designW).toBeCloseTo(1334, 6);
      expect(l.designH).toBeCloseTo(815.222222, 4);
      expect(l.frameW).toBeCloseTo(1334, 6);
      expect(l.frameH).toBeCloseTo(815.222222, 4);
      expect(l.checks).toEqual([]);
    }
  });

  it('安全区：layoutMetrics(844,390,{left:47}) 设计画布口径（不重复吃 inset）', () => {
    const m = layoutMetrics(844, 390, { left: 47 });
    expect(m.width).toBeCloseTo(1532.692308, 4);
    expect(m.height).toBeCloseTo(750, 6);
    const l = mahjongTableLayoutV21(m.width, m.height, STATES.mid!);
    expect(l.u).toBeCloseTo(1, 9);
    expect(l.designW).toBeCloseTo(m.width, 4);
    expect(l.designH).toBeCloseTo(m.height, 6);
    expect(l.offsetX).toBeCloseTo(0, 6);
    expect(l.offsetY).toBeCloseTo(0, 6);
    expect(l.checks).toEqual([]);
    close(l.seatPlates.left.left, 12, 0.01);
    close(right(l.seatPlates.right), r2(m.width - 12), 0.01);
    close(l.hub.cx, m.width / 2, 0.01);
    close(l.backs.left.rect.left, 212, 0.01);
    close(right(l.backs.right.rect), r2(m.width - 212), 0.01);
  });
});

describe('mahjongTableLayoutV21：HUD 物理下限（stage scale / 窄帧宽度封顶）', () => {
  const HUD_VIEWPORTS: Array<[number, number]> = [
    [844, 390],
    [1280, 590],
    [1024, 768],
    [1334, 750],
    [1280, 720],
    [960, 540],
    [800, 450],
    [640, 360],
    [900, 420],
    [800, 480],
    [800, 600],
    [960, 720],
    [1000, 1000],
    [1500, 1000],
    [1920, 1080],
    [2400, 1080],
  ];
  const hudFor = (w: number, h: number): number => {
    const k = Math.min(w / 1334, h / 750);
    return Math.min(1.4, Math.max(1, 1 / k));
  };

  it('mahjongHudScale：分支与非法输入守卫（NaN/±Infinity/0/负/字符串→1）', () => {
    expect(mahjongHudScale(1)).toBe(1);
    expect(mahjongHudScale(1.5)).toBe(1);
    expect(mahjongHudScale(0.52)).toBeCloseTo(1.4, 6);
    expect(mahjongHudScale(0.7866667)).toBeCloseTo(1.27119, 4);
    expect(mahjongHudScale(0.7676162)).toBeCloseTo(1.30274, 4);
    for (const bad of [
      Number.NaN,
      Infinity,
      -Infinity,
      0,
      -1,
      '0.5' as unknown as number,
      'abc' as unknown as number,
      undefined as unknown as number,
    ]) {
      expect(mahjongHudScale(bad)).toBe(1);
    }
  });

  it('layout options.hudScale：守卫/夹取/有效 hud 输出；hud=1.4 需用宽帧（844×390）', () => {
    for (const bad of [Number.NaN, Infinity, -Infinity, 0, -2, '1.2' as unknown as number]) {
      const l = mahjongTableLayoutV21(844, 390, STATES.normal!, { hudScale: bad as number });
      expect(l.hud).toBe(1);
      expect(l.seatPlates.left.width).toBeCloseTo(156 * 0.52, 2);
      expect(l.checks).toEqual([]);
    }
    // 1334×750 被 widthCap 钳在 ≈1.32531，而非 1.4
    const clamped = mahjongTableLayoutV21(1334, 750, STATES.normal!, { hudScale: 1.4 });
    expect(clamped.hud).toBeCloseTo(1.32531, 4);
    // 844×390 允许 1.4；物理尺寸（输出坐标）达 spec §3 目标
    const l = mahjongTableLayoutV21(844, 390, STATES.normal!, { hudScale: 1.4 });
    expect(l.hud).toBeCloseTo(1.4, 6);
    expect(l.u).toBeCloseTo(0.52, 6);
    close(l.seatPlates.left.width, 113.57, 0.05);
    close(l.seatPlates.left.height, 34.94, 0.05);
    close(l.cornerBadges.left.lack.width, 26.21, 0.05);
    close(l.cornerBadges.left.lack.height, 13.1, 0.05);
    close(l.discard.width, 69.89, 0.05);
    close(l.discard.height, 46.59, 0.05);
    expect(l.checks).toEqual([]);
  });

  it('窄帧 widthCap：FW=1334 视口 hud≈1.32531 且 14 张摸牌位不撞 discard', () => {
    for (const [W, H] of [
      [800, 450],
      [640, 360],
      [960, 720],
      [1000, 1000],
    ] as Array<[number, number]>) {
      const hud = hudFor(W, H);
      const l = mahjongTableLayoutV21(W, H, STATES.overlayWorst!, { hudScale: hud });
      expect(l.hud, `${W}x${H}`).toBeCloseTo(1.32531, 4);
      expect(l.checks, `${W}x${H}`).toEqual([]);
      expect(l.discard.left, `${W}x${H}`).toBeGreaterThanOrEqual(
        right(l.hand.rect) + 8 * l.u - 0.01,
      );
    }
  });

  it('16:9 物理 1280×720：hud≈1.042（设计画布 1334×750.375 口径）', () => {
    const m = layoutMetrics(1280, 720);
    const hud = mahjongHudScale(m.scale);
    expect(hud).toBeCloseTo(1.04218, 4);
    const l = mahjongTableLayoutV21(m.width, m.height, STATES.normal!, { hudScale: hud });
    expect(l.hud).toBeCloseTo(1.04218, 4);
    expect(l.designW).toBeCloseTo(m.width, 4);
    close(l.seatPlates.left.width, 156 * hud, 0.02);
    close(l.seatPlates.left.height, 48 * hud, 0.02);
    expect(l.checks).toEqual([]);
  });

  it('HUD 几何锚点（1623.08×750 hud1.4）：座位牌/侧列/角标/按钮/callout 公式', () => {
    const W = 1623.076923;
    const H = 750;
    const h = 1.4;
    const l = mahjongTableLayoutV21(W, H, STATES.mid!, { hudScale: h });
    expect(l.u).toBeCloseTo(1, 6);
    expect(l.hud).toBeCloseTo(1.4, 6);
    const seatW = 156 * h;
    const seatH = 48 * h;
    close(l.seatPlates.left.width, seatW, 0.05);
    close(l.seatPlates.left.height, seatH, 0.05);
    close(l.seatPlates.left.top, 260, 0.01);
    close(l.seatPlates.right.left, W - 12 - seatW, 0.05);
    close(l.seatPlates.top.left, W - 12 - seatW, 0.05);
    close(l.seatPlates.self.left, 12, 0.01);
    close(l.seatPlates.self.top, 630 - 14 - seatH, 0.05);
    // 侧列随牌宽右移
    const backsX = 12 + seatW + 44;
    close(l.backs.left.rect.left, backsX, 0.05);
    close(right(l.backs.right.rect), W - backsX, 0.05);
    close(l.melds.left.rect.left, backsX + 45.714 * (75 / 113) + 4, 0.05);
    close(right(l.melds.right.rect), W - (backsX + 45.714 * (75 / 113) + 4), 0.05);
    // 四槽角标
    const bw = 36 * h;
    const bh = 18 * h;
    close(l.cornerBadges.left.lack.width, bw, 0.05);
    close(l.cornerBadges.left.lack.height, bh, 0.05);
    close(l.cornerBadges.left.dealer.width, 20 * h, 0.05);
    close(l.cornerBadges.left.dealer.left, 8, 0.01);
    close(l.cornerBadges.left.dealer.top, 260 - 6, 0.01);
    close(l.cornerBadges.left.trustee.left, 8, 0.01);
    close(l.cornerBadges.left.trustee.top, 260 + seatH + 4 - bh, 0.05);
    // 操作按钮 96h×64h 与步进
    close(l.discard.width, 96 * h, 0.05);
    close(l.discard.height, 64 * h, 0.05);
    close(right(l.discard), W - 12, 0.01);
    close(l.playSlots.first.top, l.discard.top - 8 - 64 * h, 0.05);
    close(l.playSlots.second.top, l.discard.top - 2 * (8 + 64 * h), 0.05);
    // callout 高度 96 与新 y
    close(l.callouts.top.top, 76 + seatH + 8, 0.05);
    close(l.callouts.left.top, 260 - 10 - 96, 0.05);
    close(l.callouts.right.top, 260 + seatH + 8, 0.05);
    close(l.callouts.self.top, 630 - 6 - 44, 0.01);
    close(l.callouts.self.left, W / 2 - 240, 0.05);
    close(l.callouts.self.width, 480, 0.01);
    close(l.callouts.self.height, 44, 0.01);
    close(l.callouts.top.height, 96, 0.01);
    // 不变部分
    close(l.prompt.left, W / 2 - 280, 0.01);
    close(l.prompt.top, 454, 0.01);
    close(l.hub.width, 160, 0.01);
    close(l.hand.tileW, 108 * (75 / 113), 0.02);
    expect(l.checks).toEqual([]);
  });

  it('HUD 矩阵：16 档视口 × 16 态 = 256 例 checks 全空', () => {
    let total = 0;
    for (const [W, H] of HUD_VIEWPORTS) {
      const hud = hudFor(W, H);
      for (const [name, st] of Object.entries(STATES)) {
        const l = mahjongTableLayoutV21(W, H, st, { hudScale: hud });
        expect(l.checks, `${W}x${H} ${name}`).toEqual([]);
        total += 1;
      }
    }
    expect(total).toBe(256);
  });

  it('四槽角标契约：字段齐全、尺寸/贴角、hud1.4 仍通过 checks', () => {
    const l = mahjongTableLayoutV21(1334, 750, STATES.normal!);
    for (const side of ['top', 'left', 'right', 'self'] as const) {
      const pair = l.cornerBadges[side];
      expect(pair.lack.width).toBe(36);
      expect(pair.status.width).toBe(36);
      expect(pair.dealer.width).toBe(20);
      expect(pair.trustee.width).toBe(20);
      expect(pair.lack.height).toBe(18);
      expect(pair.dealer.height).toBe(18);
    }
    const hi = mahjongTableLayoutV21(1623.076923, 750, STATES.mid!, { hudScale: 1.4 });
    expect(hi.hud).toBeCloseTo(1.4, 6);
    expect(hi.checks).toEqual([]);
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
      [Infinity, 750],
      [1334, NaN],
      [1334, 0],
      [1334, Infinity],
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

  it('宽/高画布上的 NaN 归一与 1×1/浮点护栏/bar 分数高度/字段形状', () => {
    for (const [W, H] of [
      [1666.6666667, 750],
      [1334, 1000.5],
    ] as Array<[number, number]>) {
      const nanSeat = mahjongTableLayoutV21(W, H, {
        top: { discards: 0, meldSizes: [3], handCount: Number.NaN, drawnSlot: false },
        left: seat(0, [], 13),
        right: seat(0, [], 13),
        self: { discards: 0, meldSizes: [4, 4], handCount: Number.NaN, drawnSlot: false },
        tingCount: Number.NaN,
      });
      expect(nanSeat.backs.top.count).toBe(10);
      expect(nanSeat.hand.count).toBe(7);
      expect(nanSeat.ting.cols).toBe(0);
      expect(nanSeat.checks).toEqual([]);
    }
    const tiny = mahjongTableLayoutV21(1, 1, STATES.normal!);
    expect(tiny.checks).toEqual([]);
    for (const v of [
      tiny.u,
      tiny.designW,
      tiny.designH,
      tiny.rects.hand!.left,
      tiny.hand.rect.width,
      tiny.hub.cx,
    ]) {
      expect(Number.isFinite(v)).toBe(true);
    }
    const eps = mahjongTableLayoutV21(1334.0000000000002, 750.0000000000001, STATES.normal!);
    expect(eps.u).toBe(1);
    expect(eps.designW).toBeGreaterThanOrEqual(1334);
    expect(eps.designH).toBeGreaterThanOrEqual(750);
    expect(eps.checks).toEqual([]);
    expect(mahjongTableLayoutV21(844, 390, STATES.normal!).rects.bar!.height).toBe(33.28);
    expect(mahjongTableLayoutV21(1280, 720, STATES.normal!).rects.bar!.height).toBe(61.41);
    for (const [W, H] of [
      [1666.6667, 750],
      [1334, 1000.5],
    ] as Array<[number, number]>) {
      for (const badDiscard of [Number.NaN, Infinity, -Infinity]) {
        const l = mahjongTableLayoutV21(W, H, {
          top: { discards: badDiscard, meldSizes: [], handCount: 13, drawnSlot: false },
          left: { discards: badDiscard, meldSizes: [], handCount: 13, drawnSlot: false },
          right: { discards: badDiscard, meldSizes: [], handCount: 13, drawnSlot: false },
          self: { discards: badDiscard, meldSizes: [], handCount: 13, drawnSlot: false },
          tingCount: 0,
        });
        for (const key of ['top', 'own', 'left', 'right'] as const) {
          const rv = l.rivers[key];
          expect(rv.raw, `${W}x${H} ${badDiscard} ${key}`).toBe(0);
          expect(rv.windowStart).toBe(0);
          expect(rv.badgeCount).toBe(0);
          expect(Number.isFinite(rv.windowCount)).toBe(true);
        }
        expect(l.checks).toEqual([]);
      }
    }
    const l = mahjongTableLayoutV21(1334, 750, STATES.normal!);
    for (const forbidden of ['key', 's', 'W', 'H']) {
      expect(Object.keys(l)).not.toContain(forbidden);
    }
    expect(l.designW).toBeCloseTo(1334, 6);
    expect(l.designH).toBeCloseTo(750, 6);
    expect(l.frameW).toBeCloseTo(1334, 6);
    expect(l.frameH).toBeCloseTo(750, 6);
  });

  it('源码包含响应式锚点 check 文案（防止只保留旧 checks）', () => {
    const code = readFileSync('src/game/mahjong-layout-v21.ts', 'utf8');
    for (const needle of [
      'leftPlate 未贴左',
      'rightPlate 未随中线弹性',
      'leftMelds 未随中线弹性',
      'hubCy 未随中线弹性',
      '左河未随中线垂直居中',
      'leftBacks 未随中线弹性',
      'playSlots 未随 discard 上移',
      'bannerAnchors.${side} 非 callout 中心',
      'ting.band 位置/尺寸异常',
      'bar 输出非全宽/64u',
      'calloutSelf 未水平居中',
      'calloutSelf 未贴手牌上',
      'calloutSelf 尺寸异常',
      'calloutSelf 距自家河不足 4',
      'calloutSelf 距手牌不足 4',
      'calloutSelf×ownRiver 相交',
      'calloutSelf×hand 相交',
      'calloutSelf×hub 相交',
    ]) {
      expect(code, needle).toContain(needle);
    }
    expect(code).not.toContain('calloutSelf 未贴左');
    expect(code).not.toContain('calloutSelf 未贴底组');
    expect(code).toContain("filter((k) => k !== 'prompt')");
    expect(code).not.toMatch(/filter\([^)]*calloutSelf/);
    expect(code).toMatch(/a === 'calloutSelf' && b === 'ting'/);
    expect(code).toMatch(/a === 'ting' && b === 'calloutSelf'/);
    expect(code).not.toMatch(/a === 'calloutSelf' \|\| b === 'calloutSelf'/);
  });

  it('主 token 表与原型一致（关键值 + 响应式上限）', () => {
    expect(MAHJONG_TABLE_TOKENS_V21.seatPlateW).toBe(156);
    expect(MAHJONG_TABLE_TOKENS_V21.calloutH).toBe(96);
    expect(MAHJONG_TABLE_TOKENS_V21.selfCalloutW).toBe(480);
    expect(MAHJONG_TABLE_TOKENS_V21.selfCalloutH).toBe(44);
    expect(MAHJONG_TABLE_TOKENS_V21.sideBadgeW).toBe(20);
    expect(MAHJONG_TABLE_TOKENS_V21.hudMax).toBe(1.4);
    expect(MAHJONG_TABLE_TOKENS_V21.seatPlateH).toBe(48);
    expect(MAHJONG_TABLE_TOKENS_V21.handH).toBe(108);
    expect(MAHJONG_TABLE_TOKENS_V21.topRiverCols).toBe(10);
    expect(MAHJONG_TABLE_TOKENS_V21.sideRiverCols).toBe(4);
    expect(MAHJONG_TABLE_TOKENS_V21.hubSize).toBe(160);
    expect(MAHJONG_TABLE_TOKENS_V21.displayCap).toBe(20);
    expect(MAHJONG_TABLE_TOKENS_V21.visibleCap).toBe(19);
    expect(MAHJONG_TABLE_TOKENS_V21.badgeW).toBe(36);
    expect(MAHJONG_TABLE_TOKENS_V21.badgeH).toBe(18);
    expect(MAHJONG_TABLE_TOKENS_V21.maxDesignW).toBe(1800);
    expect(MAHJONG_TABLE_TOKENS_V21.maxDesignH).toBe(1100);
  });
});

describe('座位牌信息区安全边 vs 四槽角标几何（长名/7位分/四槽同显）', () => {
  it('信息区（avatar38+gap6+左右 padding）与 lack/status/dealer/trustee 均保留 ≥2h 间隙', () => {
    for (const h of [1, 1.15, 1.4]) {
      const l = mahjongTableLayoutV21(1334, 750, STATES.normal!, { hudScale: h });
      const scale = l.hud;
      const gapUnit = scale; // 设计 px 下的安全间隙单位 h
      for (const side of ['top', 'left', 'right', 'self'] as const) {
        const plate = l.seatPlates[side];
        const badges = l.cornerBadges[side];
        // MahjongSeatChip：padding-left 4h + avatar 38h + gap 6h（nameline 起始）
        const infoLeft = plate.left + 48 * gapUnit;
        // padding-right 38h（角标安全区）
        const infoRight = plate.left + plate.width - 38 * gapUnit;
        expect(infoRight, `${side} infoRight`).toBeLessThanOrEqual(
          badges.lack.left - 2 * gapUnit + 0.02,
        );
        expect(infoRight, `${side} infoRight`).toBeLessThanOrEqual(
          badges.status.left - 2 * gapUnit + 0.02,
        );
        expect(infoLeft, `${side} infoLeft`).toBeGreaterThanOrEqual(
          badges.dealer.left + badges.dealer.width + 2 * gapUnit - 0.02,
        );
        expect(infoLeft, `${side} infoLeft`).toBeGreaterThanOrEqual(
          badges.trustee.left + badges.trustee.width + 2 * gapUnit - 0.02,
        );
      }
    }
  });
});
