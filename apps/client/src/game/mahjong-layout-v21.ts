/**
 * 川麻红金牌桌布局 v21（纯函数，零依赖）。
 *
 * 几何逐条移植自已获用户确认的原型
 * `docs/superpowers/specs/2026-12-14-mahjong-table-v21-geometry.mjs`（135 例设计自检）。
 * 固定 1334×750 base 构图；运行时按 `u = min(W/1334, H/750)` 居中缩放，且**全部嵌套
 * 输出**（rivers/backs/melds/hand/ting/prompt/discard/playSlots/callouts/badges/anchors）
 * 都在同一缩放层变换 —— 原型 layout() 只缩放了顶层对象，生产实现补齐这一点。
 *
 * 输入契约为**实际渲染张数**（handCount 由 Board 从 view.hand.length / revealedHands 等给出，
 * drawnSlot 独立布尔），不再用 `14 - 3m` 公式反推；仅在 handCount 非法/缺失时回退
 * `max(1, 13 - 3m)`。
 */

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface SeatLoadV21 {
  discards: number;
  meldSizes: number[];
  handCount: number;
  drawnSlot: boolean;
  revealed?: boolean;
}

export interface TableInputV21 {
  self: SeatLoadV21;
  top: SeatLoadV21;
  left: SeatLoadV21;
  right: SeatLoadV21;
  tingCount?: number;
}

export interface RiverLayoutV21 {
  rect: Rect;
  tileW: number;
  tileH: number;
  cols: number;
  rows: number;
  gap: number;
  raw: number;
  windowStart: number;
  windowCount: number;
  badgeCount: number;
  latestIndex: number | null;
  badgeCell: number | null;
  badgeRect: Rect | null;
}

export interface MeldLayoutV21 {
  rect: Rect;
  tileW: number;
  tileH: number;
  overlap: number;
  groupGap: number;
  axis: 'row' | 'column';
  sizes: number[];
}

export interface BacksTopV21 {
  rect: Rect;
  tileW: number;
  tileH: number;
  gap: number;
  count: number;
}

export interface BacksSideV21 {
  rect: Rect;
  tileW: number;
  tileH: number;
  pitch: number;
  count: number;
}

export interface HandLayoutV21 {
  rect: Rect;
  tileW: number;
  tileH: number;
  gap: number;
  drawnGap: number;
  count: number;
  drawnSlot: boolean;
  meldGap: number;
  lift: number;
  revealed: boolean;
}

export interface TingLayoutV21 {
  rect: Rect;
  tileW: number;
  tileH: number;
  cols: number;
  rows: number;
  gap: number;
  band: Rect;
  bandTop: number;
  bandBottom: number;
  labelSide: 'left';
}

export interface HubLayoutV21 {
  rect: Rect;
  left: number;
  top: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
  r: number;
  compact: boolean;
}

export interface CornerBadgeRectsV21 {
  lack: Rect;
  status: Rect;
}

export interface TableLayoutV21 {
  u: number;
  offsetX: number;
  offsetY: number;
  rects: Record<string, Rect>;
  hub: HubLayoutV21;
  rivers: {
    top: RiverLayoutV21;
    own: RiverLayoutV21;
    left: RiverLayoutV21;
    right: RiverLayoutV21;
  };
  seatPlates: { top: Rect; left: Rect; right: Rect; self: Rect };
  cornerBadges: {
    top: CornerBadgeRectsV21;
    left: CornerBadgeRectsV21;
    right: CornerBadgeRectsV21;
    self: CornerBadgeRectsV21;
  };
  backs: {
    top: BacksTopV21;
    left: BacksSideV21;
    right: BacksSideV21;
  };
  melds: {
    self: MeldLayoutV21;
    top: MeldLayoutV21;
    left: MeldLayoutV21;
    right: MeldLayoutV21;
  };
  hand: HandLayoutV21;
  ting: TingLayoutV21;
  prompt: Rect;
  discard: Rect;
  playSlots: { first: Rect; second: Rect };
  callouts: { top: Rect; left: Rect; right: Rect; self: Rect };
  bannerAnchors: { top: Point; left: Point; right: Point; self: Point };
  checks: string[];
}

/** base 1334×750 构图 token（与设计原型 T 同值）。 */
export const MAHJONG_TABLE_TOKENS_V21 = {
  bar: 64,
  outer: 12,
  gap: 4,
  tileGap: 2,
  handH: 108,
  handRatio: 75 / 113,
  handTileW: 108 * (75 / 113),
  drawnGap: 12,
  handMeldGap: 14,
  handLift: 10,
  seatPlateW: 124,
  seatPlateH: 48,
  topBandTop: 70,
  topPlateTop: 76,
  topBackH: 46,
  topBackW: 46 * (75 / 113),
  topMeldOverlap: 2,
  topMeldGroupGap: 6,
  topMeldGapFromBacks: 12,
  sideBackTop: 128,
  sideBackW: 45.714 * (75 / 113),
  sideBackH: 45.714,
  sideBackPitchMax: 22,
  sideBackPitchMin: 8,
  sidePlateTop: 260,
  sideMeldXLeft: 214.34,
  sideMeldScale: 0.65,
  sideMeldVisualW: 56,
  sideMeldVisualH: 45.714,
  sideMeldOverlap: 4,
  sideMeldGroupGap: 8,
  selfMeldH: 72,
  selfMeldW: 72 * (75 / 113),
  selfMeldOverlap: 4,
  selfMeldGroupGap: 8,
  selfPlateTop: 568,
  topRiverCols: 10,
  topRiverRows: 2,
  sideRiverCols: 4,
  sideRiverRows: 5,
  riverW: 37.168,
  riverH: 56,
  topRiverTop: 130,
  hubSize: 160,
  hubGapSide: 12,
  tingW: 30,
  tingH: 45,
  tingGap: 2,
  tingMax: 9,
  tingPadAbove: 4,
  tingPadBelow: 5,
  promptW: 560,
  promptH: 122,
  promptTop: 454,
  discardW: 96,
  discardH: 64,
  discardTop: 658,
  playSlotGap: 8,
  calloutW: 152,
  calloutH: 88,
  badgeW: 36,
  badgeH: 18,
  badgeOverhangRight: 8,
  badgeOverhangTop: 6,
  badgeOverhangBottom: 4,
  displayCap: 20,
  visibleCap: 19,
} as const;

const T = MAHJONG_TABLE_TOKENS_V21;
const BASE_W = 1334;
const BASE_H = 750;

interface NormalizedSeat {
  discards: number;
  meldSizes: number[];
  handCount: number;
  drawnSlot: boolean;
  revealed: boolean;
}

interface NormalizedInput {
  self: NormalizedSeat;
  top: NormalizedSeat;
  left: NormalizedSeat;
  right: NormalizedSeat;
  tingCount: number;
}

interface BaseRiver {
  rect: Rect;
  tileW: number;
  tileH: number;
  cols: number;
  rows: number;
  gap: number;
  raw: number;
  windowStart: number;
  windowCount: number;
  badgeCount: number;
  latestIndex: number | null;
  badgeCell: number | null;
  badgeRect: Rect | null;
}

interface BaseLayout {
  rects: Record<string, Rect>;
  hub: {
    rect: Rect;
    cx: number;
    cy: number;
    r: number;
    compact: boolean;
  };
  rivers: { top: BaseRiver; own: BaseRiver; left: BaseRiver; right: BaseRiver };
  seatPlates: { top: Rect; left: Rect; right: Rect; self: Rect };
  cornerBadges: {
    top: CornerBadgeRectsV21;
    left: CornerBadgeRectsV21;
    right: CornerBadgeRectsV21;
    self: CornerBadgeRectsV21;
  };
  backs: {
    top: BacksTopV21;
    left: BacksSideV21;
    right: BacksSideV21;
  };
  melds: {
    self: MeldLayoutV21;
    top: MeldLayoutV21;
    left: MeldLayoutV21;
    right: MeldLayoutV21;
  };
  hand: HandLayoutV21;
  ting: TingLayoutV21;
  prompt: Rect;
  discard: Rect;
  playSlots: { first: Rect; second: Rect };
  callouts: { top: Rect; left: Rect; right: Rect; self: Rect };
  bannerAnchors: { top: Point; left: Point; right: Point; self: Point };
  checks: string[];
}

const rect = (left: number, top: number, width: number, height: number): Rect => ({
  left,
  top,
  width,
  height,
});

const right = (r: Rect): number => r.left + r.width;
const bottom = (r: Rect): number => r.top + r.height;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const round2 = (v: number): number => Math.round(v * 100) / 100;
const inside = (r: Rect, W: number, H: number): boolean =>
  r.left >= -0.01 && r.top >= -0.01 && right(r) <= W + 0.01 && bottom(r) <= H + 0.01;
const hit = (a: Rect, b: Rect): boolean =>
  a.width > 0 &&
  b.width > 0 &&
  a.left < right(b) - 0.01 &&
  b.left < right(a) - 0.01 &&
  a.top < bottom(b) - 0.01 &&
  b.top < bottom(a) - 0.01;
const zero = (): Rect => rect(0, 0, 0, 0);

function normalizeSeat(raw: SeatLoadV21 | undefined): NormalizedSeat {
  const discards = Math.max(0, Math.floor(Number(raw?.discards) || 0));
  const meldSizes = (Array.isArray(raw?.meldSizes) ? raw.meldSizes : [])
    .slice(0, 4)
    .map((n) => (Number(n) > 3 ? 4 : 3));
  const fallbackCount = Math.max(1, 13 - 3 * meldSizes.length);
  const rawCount = Number(raw?.handCount);
  const handCount = Number.isFinite(rawCount)
    ? Math.max(1, Math.floor(rawCount))
    : fallbackCount;
  const drawnSlot = raw?.drawnSlot === true;
  const revealed = raw?.revealed === true;
  return { discards, meldSizes, handCount, drawnSlot, revealed };
}

function meldGroupW(n: number, tileW: number, overlap: number): number {
  return n > 0 ? n * tileW - (n - 1) * overlap : 0;
}

function meldContentW(
  sizes: number[],
  tileW: number,
  overlap: number,
  groupGap: number,
): number {
  if (sizes.length === 0) return 0;
  return (
    sizes.reduce((sum, n) => sum + meldGroupW(n, tileW, overlap), 0) +
    (sizes.length - 1) * groupGap
  );
}

function riverBox(args: {
  raw: number;
  cols: number;
  rows: number;
  tileW: number;
  tileH: number;
  gap: number;
  rectLeft: number;
  rectTop: number;
}): BaseRiver {
  const { raw, cols, rows, tileW, tileH, gap, rectLeft, rectTop } = args;
  const cells = cols * rows;
  const windowed = raw > cells;
  const windowCount = windowed
    ? Math.min(T.visibleCap, cells - 1)
    : Math.min(raw, cells);
  const badgeCount = windowed ? raw - windowCount : 0;
  const windowStart = windowed ? raw - windowCount : 0;
  const latestIndex = windowCount > 0 ? windowCount - 1 : null;
  const badgeCell = windowed ? windowCount : null;
  let badgeRect: Rect | null = null;
  if (windowed && badgeCell !== null) {
    const col = badgeCell % cols;
    const row = Math.floor(badgeCell / cols);
    badgeRect = rect(
      rectLeft + col * (tileW + gap),
      rectTop + row * (tileH + gap),
      tileW,
      tileH,
    );
  }
  return {
    rect: rect(
      rectLeft,
      rectTop,
      cols * tileW + (cols - 1) * gap,
      rows * tileH + (rows - 1) * gap,
    ),
    tileW,
    tileH,
    cols,
    rows,
    gap,
    raw,
    windowStart,
    windowCount,
    badgeCount,
    latestIndex,
    badgeCell,
    badgeRect,
  };
}

function layoutBase(input: NormalizedInput): BaseLayout {
  const W = BASE_W;
  const H = BASE_H;
  const gapT = T.tileGap;
  const outer = T.outer;
  const bar = T.bar;
  const seats = {
    self: input.self,
    top: input.top,
    left: input.left,
    right: input.right,
  };
  const tingCount = input.tingCount;
  const checks: string[] = [];

  // —— 底部栈 ——
  const handTop = H - outer - T.handH; // 630
  const handBottom = handTop + T.handH; // 738
  const bandTop = handTop - T.tingPadBelow - T.tingH; // 580
  const bandBottom = bandTop + T.tingH; // 625
  const ownRiverBottom = bandTop - T.tingPadAbove; // 576
  const riverH = T.riverH;
  const topRiverH = T.topRiverRows * riverH + (T.topRiverRows - 1) * gapT; // 114
  const ownRiverTop = ownRiverBottom - topRiverH; // 462
  const topRiverTop = T.topRiverTop; // 130
  const topRiverBottom = topRiverTop + topRiverH; // 244
  const hubSize = T.hubSize;
  const hubCy = (topRiverBottom + ownRiverTop) / 2; // 353
  const hubCx = W / 2; // 667
  const hubRect = rect(hubCx - hubSize / 2, hubCy - hubSize / 2, hubSize, hubSize);
  const hub = {
    rect: hubRect,
    cx: hubCx,
    cy: hubCy,
    r: hubSize / 2,
    compact: hubSize < 180,
  };

  // —— 牌河固定环 ——
  const topRiverW = T.topRiverCols * T.riverW + (T.topRiverCols - 1) * gapT;
  const topRiverLeft = hubCx - topRiverW / 2;
  const topRiver = riverBox({
    raw: seats.top.discards,
    cols: T.topRiverCols,
    rows: T.topRiverRows,
    tileW: T.riverW,
    tileH: riverH,
    gap: gapT,
    rectLeft: topRiverLeft,
    rectTop: topRiverTop,
  });
  const ownRiver = riverBox({
    raw: seats.self.discards,
    cols: T.topRiverCols,
    rows: T.topRiverRows,
    tileW: T.riverW,
    tileH: riverH,
    gap: gapT,
    rectLeft: topRiverLeft,
    rectTop: ownRiverTop,
  });
  const sideRiverTileW = T.riverH;
  const sideRiverTileH = T.riverW;
  const sideRiverW = T.sideRiverCols * sideRiverTileW + (T.sideRiverCols - 1) * gapT;
  const sideRiverH = T.sideRiverRows * sideRiverTileH + (T.sideRiverRows - 1) * gapT;
  const leftRiverLeft = hubRect.left - T.hubGapSide - sideRiverW; // 345
  const rightRiverLeft = hubRect.left + hubSize + T.hubGapSide; // 759
  const sideRiverTop = hubCy - sideRiverH / 2;
  const leftRiver = riverBox({
    raw: seats.left.discards,
    cols: T.sideRiverCols,
    rows: T.sideRiverRows,
    tileW: sideRiverTileW,
    tileH: sideRiverTileH,
    gap: gapT,
    rectLeft: leftRiverLeft,
    rectTop: sideRiverTop,
  });
  const rightRiver = riverBox({
    raw: seats.right.discards,
    cols: T.sideRiverCols,
    rows: T.sideRiverRows,
    tileW: sideRiverTileW,
    tileH: sideRiverTileH,
    gap: gapT,
    rectLeft: rightRiverLeft,
    rectTop: sideRiverTop,
  });

  // —— 座位牌（统一 124×48）——
  const seatW = T.seatPlateW;
  const seatH = T.seatPlateH;
  const topPlate = rect(W - outer - seatW, T.topPlateTop, seatW, seatH);
  const leftPlate = rect(outer, T.sidePlateTop, seatW, seatH);
  const rightPlate = rect(W - outer - seatW, T.sidePlateTop, seatW, seatH);
  const selfPlate = rect(outer, T.selfPlateTop, seatW, seatH);

  // —— 角标浮标（缺右上 / 状态右下）——
  const badgeX = (plate: Rect): number => plate.left + plate.width - T.badgeW + T.badgeOverhangRight;
  const badgeTopY = (plate: Rect): number => plate.top - T.badgeOverhangTop;
  const badgeBottomY = (plate: Rect): number =>
    plate.top + plate.height + T.badgeOverhangBottom - T.badgeH;
  const cornerBadges: BaseLayout['cornerBadges'] = {
    top: {
      lack: rect(badgeX(topPlate), badgeTopY(topPlate), T.badgeW, T.badgeH),
      status: rect(badgeX(topPlate), badgeBottomY(topPlate), T.badgeW, T.badgeH),
    },
    left: {
      lack: rect(badgeX(leftPlate), badgeTopY(leftPlate), T.badgeW, T.badgeH),
      status: rect(badgeX(leftPlate), badgeBottomY(leftPlate), T.badgeW, T.badgeH),
    },
    right: {
      lack: rect(badgeX(rightPlate), badgeTopY(rightPlate), T.badgeW, T.badgeH),
      status: rect(badgeX(rightPlate), badgeBottomY(rightPlate), T.badgeW, T.badgeH),
    },
    self: {
      lack: rect(badgeX(selfPlate), badgeTopY(selfPlate), T.badgeW, T.badgeH),
      status: rect(badgeX(selfPlate), badgeBottomY(selfPlate), T.badgeW, T.badgeH),
    },
  };
  const plateKeyOf = {
    top: 'topPlate',
    left: 'leftPlate',
    right: 'rightPlate',
    self: 'selfPlate',
  } as const;

  // —— 左右家：牌背列（实际张数）+ 副露 lane（固定 0.65）——
  const sideBackW = T.sideBackW;
  const sideBackLeft = outer + 160 + 8; // 180
  const sideBackRight = W - outer - 160 - 8 - sideBackW;
  const sideBackPitch = clamp(
    (handTop - 8 - T.sideBackTop - T.sideBackH) / 13,
    T.sideBackPitchMin,
    T.sideBackPitchMax,
  );
  const sideBackHeight = (count: number): number =>
    (count - 1) * sideBackPitch + T.sideBackH;
  const leftBacks = rect(
    sideBackLeft,
    T.sideBackTop,
    sideBackW,
    sideBackHeight(seats.left.handCount),
  );
  const rightBacks = rect(
    sideBackRight,
    T.sideBackTop,
    sideBackW,
    sideBackHeight(seats.right.handCount),
  );

  const sideMeldTileW = T.sideMeldVisualW * T.sideMeldScale;
  const sideMeldTileH = T.sideMeldVisualH * T.sideMeldScale;
  const sideMeldBox = (sizes: number[], x: number): Rect => {
    if (sizes.length === 0) return zero();
    const groupH = (n: number): number =>
      n > 0 ? n * sideMeldTileH - (n - 1) * T.sideMeldOverlap : 0;
    const h =
      sizes.reduce((sum, n) => sum + groupH(n), 0) +
      (sizes.length - 1) * T.sideMeldGroupGap;
    return rect(x, T.sideBackTop, sideMeldTileW + 4, h);
  };
  const leftMelds = sideMeldBox(seats.left.meldSizes, T.sideMeldXLeft);
  const rightMelds = sideMeldBox(
    seats.right.meldSizes,
    W - T.sideMeldXLeft - (sideMeldTileW + 4),
  );

  // —— 顶部：牌背（实际张数）+ 副露同排居中成组 ——
  const topBacksW =
    seats.top.handCount * T.topBackW + (seats.top.handCount - 1) * gapT;
  const topMeldW = meldContentW(
    seats.top.meldSizes,
    T.topBackW,
    T.topMeldOverlap,
    T.topMeldGroupGap,
  );
  const topGroupW = topBacksW + (topMeldW > 0 ? T.topMeldGapFromBacks + topMeldW : 0);
  const topGroupLeft = hubCx - topGroupW / 2;
  const topBacks = rect(topGroupLeft, T.topBandTop, topBacksW, T.topBackH);
  const topMeld = topMeldW
    ? rect(
        topGroupLeft + topBacksW + T.topMeldGapFromBacks,
        T.topBandTop,
        topMeldW,
        T.topBackH,
      )
    : zero();

  // —— 自家手牌 + 副露（实际张数 + 独立 drawnSlot 成组居中）——
  const selfMeldW = meldContentW(
    seats.self.meldSizes,
    T.selfMeldW,
    T.selfMeldOverlap,
    T.selfMeldGroupGap,
  );
  const handExtra = seats.self.drawnSlot ? T.drawnGap - gapT : 0;
  const handW =
    seats.self.handCount * T.handTileW +
    (seats.self.handCount - 1) * gapT +
    handExtra;
  const selfGroupW = (selfMeldW ? selfMeldW + T.handMeldGap : 0) + handW;
  const selfGroupLeft = hubCx - selfGroupW / 2;
  const selfMeld = selfMeldW
    ? rect(selfGroupLeft, handBottom - T.selfMeldH, selfMeldW, T.selfMeldH)
    : zero();
  const handLeft = selfGroupLeft + (selfMeldW ? selfMeldW + T.handMeldGap : 0);
  const hand = rect(handLeft, handTop, handW, T.handH);

  // —— 听牌带（固定 y 580..625）——
  const tingCols = Math.min(tingCount, T.tingMax);
  const tingW = tingCols > 0 ? tingCols * T.tingW + (tingCols - 1) * T.tingGap : 0;
  const tingRect = tingCols ? rect(hubCx - tingW / 2, bandTop, tingW, T.tingH) : zero();
  const ting: TingLayoutV21 = {
    rect: tingRect,
    tileW: T.tingW,
    tileH: T.tingH,
    cols: tingCols,
    rows: tingCols ? 1 : 0,
    gap: T.tingGap,
    band: rect(hubCx - 160, bandTop, 320, T.tingH),
    bandTop,
    bandBottom,
    labelSide: 'left',
  };

  // —— 决策带 ——
  const prompt = rect(hubCx - T.promptW / 2, T.promptTop, T.promptW, T.promptH);

  // —— 出牌按钮 + 自家回合 胡/杠 竖排槽 ——
  const discard = rect(W - outer - T.discardW, T.discardTop, T.discardW, T.discardH);
  const playSlot1 = rect(
    discard.left,
    discard.top - T.playSlotGap - T.discardH,
    T.discardW,
    T.discardH,
  );
  const playSlot2 = rect(
    discard.left,
    playSlot1.top - T.playSlotGap - T.discardH,
    T.discardW,
    T.discardH,
  );

  // —— 四家事件/胡提示槽 ——
  const calloutW = T.calloutW;
  const calloutH = T.calloutH;
  const callouts = {
    top: rect(W - outer - 8 - calloutW, 132, calloutW, calloutH),
    left: rect(outer + 4, 160, calloutW, calloutH),
    right: rect(W - outer - 8 - calloutW, 316, calloutW, calloutH),
    self: rect(outer + 4, 468, calloutW, calloutH),
  };
  const bannerAnchors = {
    top: {
      x: callouts.top.left + calloutW / 2,
      y: callouts.top.top + calloutH / 2,
    },
    left: {
      x: callouts.left.left + calloutW / 2,
      y: callouts.left.top + calloutH / 2,
    },
    right: {
      x: callouts.right.left + calloutW / 2,
      y: callouts.right.top + calloutH / 2,
    },
    self: {
      x: callouts.self.left + calloutW / 2,
      y: callouts.self.top + calloutH / 2,
    },
  };

  const rects: Record<string, Rect> = {
    bar: rect(0, 0, W, bar),
    topPlate,
    leftPlate,
    rightPlate,
    selfPlate,
    topBacks,
    topMeld,
    leftBacks,
    rightBacks,
    leftMelds,
    rightMelds,
    topRiver: topRiver.rect,
    ownRiver: ownRiver.rect,
    leftRiver: leftRiver.rect,
    rightRiver: rightRiver.rect,
    hub: hubRect,
    hand,
    selfMeld,
    ting: tingRect,
    discard,
    playSlot1,
    playSlot2,
    calloutTop: callouts.top,
    calloutLeft: callouts.left,
    calloutRight: callouts.right,
    calloutSelf: callouts.self,
    prompt,
  };

  // —— 机械检查（与原型 checks 同口径）——
  for (const [name, r] of Object.entries(rects)) {
    if (r.width > 0 && r.height > 0 && !inside(r, W, H)) {
      checks.push(`${name} 画布越界`);
    }
  }
  const solidNames = Object.keys(rects).filter((k) => k !== 'prompt');
  for (let i = 0; i < solidNames.length; i += 1) {
    for (let j = i + 1; j < solidNames.length; j += 1) {
      const a = solidNames[i]!;
      const b = solidNames[j]!;
      if (hit(rects[a]!, rects[b]!)) {
        const x = Math.min(right(rects[a]!), right(rects[b]!)) - Math.max(rects[a]!.left, rects[b]!.left);
        const y = Math.min(bottom(rects[a]!), bottom(rects[b]!)) - Math.max(rects[a]!.top, rects[b]!.top);
        checks.push(`${a}×${b} 相交 ${x.toFixed(1)}×${y.toFixed(1)}`);
      }
    }
  }
  for (const name of [
    'hub',
    'leftRiver',
    'rightRiver',
    'ting',
    'hand',
    'topPlate',
    'leftPlate',
    'rightPlate',
    'selfPlate',
    'topBacks',
    'topMeld',
    'leftBacks',
    'rightBacks',
    'leftMelds',
    'rightMelds',
    'selfMeld',
    'discard',
    'playSlot1',
    'playSlot2',
    'calloutTop',
    'calloutLeft',
    'calloutRight',
    'calloutSelf',
  ]) {
    if (hit(prompt, rects[name]!)) checks.push(`prompt×${name} 相交`);
  }
  if (bottom(prompt) > bottom(ownRiver.rect) + 0.01) checks.push('prompt 下沿越过自家河下沿');
  if (prompt.top < bottom(hubRect) + 4 - 0.01) checks.push('prompt 距中心盘不足 4');
  if (bottom(prompt) > bandTop - 4 + 0.01) checks.push('prompt 距听牌带不足 4');
  if (bottom(prompt) > handTop - T.handLift + 0.01) checks.push('prompt 距选中上浮牌不足');

  const rivers: BaseLayout['rivers'] = {
    top: topRiver,
    own: ownRiver,
    left: leftRiver,
    right: rightRiver,
  };
  for (const [name, rv] of Object.entries(rivers)) {
    const used = rv.windowCount + (rv.badgeCount > 0 ? 1 : 0);
    if (used > rv.cols * rv.rows) checks.push(`${name} 河容量不足 ${used}>${rv.cols * rv.rows}`);
    if (rv.raw > rv.cols * rv.rows && !(rv.windowCount === T.visibleCap && rv.badgeCount >= 1)) {
      checks.push(`${name} 溢出窗口不合 19+N`);
    }
    if (rv.raw <= rv.cols * rv.rows && rv.badgeCount !== 0) {
      checks.push(`${name} 未溢出却有徽标`);
    }
  }
  for (const [side, pair] of Object.entries(cornerBadges)) {
    if (hit(pair.lack, pair.status)) checks.push(`cornerBadge ${side} 缺/状态 互相相交`);
    for (const [slot, badge] of Object.entries(pair)) {
      if (!inside(badge, W, H)) checks.push(`cornerBadge ${side}.${slot} 画布越界`);
      for (const name of solidNames) {
        if (name === plateKeyOf[side as keyof typeof plateKeyOf]) continue;
        if (hit(badge, rects[name]!)) checks.push(`cornerBadge ${side}.${slot}×${name} 相交`);
      }
    }
  }
  if (topPlate.left < topGroupLeft + topGroupW + 4 - 0.01) {
    checks.push('topPlate×topGroup 过近');
  }
  if (discard.left < right(hand) + 8 - 0.01) {
    checks.push('discard 与手牌间隙不足 8');
  }

  return {
    rects,
    hub,
    rivers,
    seatPlates: { top: topPlate, left: leftPlate, right: rightPlate, self: selfPlate },
    cornerBadges,
    backs: {
      top: { rect: topBacks, tileW: T.topBackW, tileH: T.topBackH, gap: gapT, count: seats.top.handCount },
      left: {
        rect: leftBacks,
        tileW: sideBackW,
        tileH: T.sideBackH,
        pitch: sideBackPitch,
        count: seats.left.handCount,
      },
      right: {
        rect: rightBacks,
        tileW: sideBackW,
        tileH: T.sideBackH,
        pitch: sideBackPitch,
        count: seats.right.handCount,
      },
    },
    melds: {
      self: {
        rect: selfMeld,
        tileW: T.selfMeldW,
        tileH: T.selfMeldH,
        overlap: T.selfMeldOverlap,
        groupGap: T.selfMeldGroupGap,
        axis: 'row',
        sizes: seats.self.meldSizes,
      },
      top: {
        rect: topMeld,
        tileW: T.topBackW,
        tileH: T.topBackH,
        overlap: T.topMeldOverlap,
        groupGap: T.topMeldGroupGap,
        axis: 'row',
        sizes: seats.top.meldSizes,
      },
      left: {
        rect: leftMelds,
        tileW: sideMeldTileW,
        tileH: sideMeldTileH,
        overlap: T.sideMeldOverlap,
        groupGap: T.sideMeldGroupGap,
        axis: 'column',
        sizes: seats.left.meldSizes,
      },
      right: {
        rect: rightMelds,
        tileW: sideMeldTileW,
        tileH: sideMeldTileH,
        overlap: T.sideMeldOverlap,
        groupGap: T.sideMeldGroupGap,
        axis: 'column',
        sizes: seats.right.meldSizes,
      },
    },
    hand: {
      rect: hand,
      tileW: T.handTileW,
      tileH: T.handH,
      gap: gapT,
      drawnGap: T.drawnGap,
      count: seats.self.handCount,
      drawnSlot: seats.self.drawnSlot,
      meldGap: T.handMeldGap,
      lift: T.handLift,
      revealed: seats.self.revealed,
    },
    ting,
    prompt,
    discard,
    playSlots: { first: playSlot1, second: playSlot2 },
    callouts,
    bannerAnchors,
    checks,
  };
}

/**
 * 固定 1334×750 base 构图 + 运行时等比缩放居中。
 * 全部嵌套 rect/尺寸/坐标都从 base 统一变换；checks 在 base 算一遍后，再对缩放后 rects 做一次画布越界检查。
 */
export function mahjongTableLayoutV21(
  W: number,
  H: number,
  input?: TableInputV21,
): TableLayoutV21 {
  const w = Number.isFinite(W) && W > 0 ? W : BASE_W;
  const h = Number.isFinite(H) && H > 0 ? H : BASE_H;
  const u = Math.min(w / BASE_W, h / BASE_H);
  const offsetX = (w - BASE_W * u) / 2;
  const offsetY = (h - BASE_H * u) / 2;

  const rawTingCount = Number(input?.tingCount);
  const normalized: NormalizedInput = {
    self: normalizeSeat(input?.self),
    top: normalizeSeat(input?.top),
    left: normalizeSeat(input?.left),
    right: normalizeSeat(input?.right),
    tingCount: Number.isFinite(rawTingCount)
      ? Math.max(0, Math.floor(rawTingCount))
      : 0,
  };
  const base = layoutBase(normalized);

  const tr = (r: Rect): Rect => ({
    left: round2(offsetX + r.left * u),
    top: round2(offsetY + r.top * u),
    width: round2(r.width * u),
    height: round2(r.height * u),
  });
  const len = (v: number): number => round2(v * u);
  const px = (x: number): number => round2(offsetX + x * u);
  const py = (y: number): number => round2(offsetY + y * u);
  const point = (p: Point): Point => ({ x: px(p.x), y: py(p.y) });

  const rects = Object.fromEntries(
    Object.entries(base.rects).map(([key, r]) => [key, tr(r)]),
  ) as Record<string, Rect>;

  const trRiver = (rv: BaseRiver): RiverLayoutV21 => ({
    rect: tr(rv.rect),
    tileW: len(rv.tileW),
    tileH: len(rv.tileH),
    cols: rv.cols,
    rows: rv.rows,
    gap: len(rv.gap),
    raw: rv.raw,
    windowStart: rv.windowStart,
    windowCount: rv.windowCount,
    badgeCount: rv.badgeCount,
    latestIndex: rv.latestIndex,
    badgeCell: rv.badgeCell,
    badgeRect: rv.badgeRect ? tr(rv.badgeRect) : null,
  });

  const trMeld = (m: MeldLayoutV21): MeldLayoutV21 => ({
    rect: tr(m.rect),
    tileW: len(m.tileW),
    tileH: len(m.tileH),
    overlap: len(m.overlap),
    groupGap: len(m.groupGap),
    axis: m.axis,
    sizes: [...m.sizes],
  });

  const hubRect = tr(base.hub.rect);
  const hub: HubLayoutV21 = {
    rect: hubRect,
    left: hubRect.left,
    top: hubRect.top,
    width: hubRect.width,
    height: hubRect.height,
    cx: px(base.hub.cx),
    cy: py(base.hub.cy),
    r: len(base.hub.r),
    compact: base.hub.compact,
  };

  const checks = [...base.checks];
  for (const [name, r] of Object.entries(rects)) {
    if (r.width > 0 && r.height > 0 && !inside(r, w, h)) {
      checks.push(`${name} 画布越界`);
    }
  }

  return {
    u,
    offsetX,
    offsetY,
    rects,
    hub,
    rivers: {
      top: trRiver(base.rivers.top),
      own: trRiver(base.rivers.own),
      left: trRiver(base.rivers.left),
      right: trRiver(base.rivers.right),
    },
    seatPlates: {
      top: tr(base.seatPlates.top),
      left: tr(base.seatPlates.left),
      right: tr(base.seatPlates.right),
      self: tr(base.seatPlates.self),
    },
    cornerBadges: {
      top: { lack: tr(base.cornerBadges.top.lack), status: tr(base.cornerBadges.top.status) },
      left: { lack: tr(base.cornerBadges.left.lack), status: tr(base.cornerBadges.left.status) },
      right: { lack: tr(base.cornerBadges.right.lack), status: tr(base.cornerBadges.right.status) },
      self: { lack: tr(base.cornerBadges.self.lack), status: tr(base.cornerBadges.self.status) },
    },
    backs: {
      top: {
        rect: tr(base.backs.top.rect),
        tileW: len(base.backs.top.tileW),
        tileH: len(base.backs.top.tileH),
        gap: len(base.backs.top.gap),
        count: base.backs.top.count,
      },
      left: {
        rect: tr(base.backs.left.rect),
        tileW: len(base.backs.left.tileW),
        tileH: len(base.backs.left.tileH),
        pitch: len(base.backs.left.pitch),
        count: base.backs.left.count,
      },
      right: {
        rect: tr(base.backs.right.rect),
        tileW: len(base.backs.right.tileW),
        tileH: len(base.backs.right.tileH),
        pitch: len(base.backs.right.pitch),
        count: base.backs.right.count,
      },
    },
    melds: {
      self: trMeld(base.melds.self),
      top: trMeld(base.melds.top),
      left: trMeld(base.melds.left),
      right: trMeld(base.melds.right),
    },
    hand: {
      rect: tr(base.hand.rect),
      tileW: len(base.hand.tileW),
      tileH: len(base.hand.tileH),
      gap: len(base.hand.gap),
      drawnGap: len(base.hand.drawnGap),
      count: base.hand.count,
      drawnSlot: base.hand.drawnSlot,
      meldGap: len(base.hand.meldGap),
      lift: len(base.hand.lift),
      revealed: base.hand.revealed,
    },
    ting: {
      rect: tr(base.ting.rect),
      tileW: len(base.ting.tileW),
      tileH: len(base.ting.tileH),
      cols: base.ting.cols,
      rows: base.ting.rows,
      gap: len(base.ting.gap),
      band: tr(base.ting.band),
      bandTop: py(base.ting.bandTop),
      bandBottom: py(base.ting.bandBottom),
      labelSide: base.ting.labelSide,
    },
    prompt: tr(base.prompt),
    discard: tr(base.discard),
    playSlots: {
      first: tr(base.playSlots.first),
      second: tr(base.playSlots.second),
    },
    callouts: {
      top: tr(base.callouts.top),
      left: tr(base.callouts.left),
      right: tr(base.callouts.right),
      self: tr(base.callouts.self),
    },
    bannerAnchors: {
      top: point(base.bannerAnchors.top),
      left: point(base.bannerAnchors.left),
      right: point(base.bannerAnchors.right),
      self: point(base.bannerAnchors.self),
    },
    checks,
  };
}
