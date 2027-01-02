/**
 * 川麻红金牌桌布局 v21（纯函数，零依赖）—— 响应式牌桌演进。
 *
 * 几何设计真源：
 *  - v21 基准：`docs/superpowers/specs/2026-12-14-mahjong-table-v21-design.md`（四区扇区/固定河环）
 *  - 响应式：`docs/superpowers/specs/2026-12-15-mahjong-table-responsive-design.md`
 *    （四区锚定 + 中央居中；设计画布上限 1800×1100；原型 400 例自检）
 *
 * 输入画布 W×H：`u = min(W/1334, H/750)`；设计画布 Wd=W/u、Hd=H/u（至少一边为基准）；
 * 超过上限的维度按 1800/1100 封顶并在设计画布内对称居中（rects.bar 例外：页面层全宽恒
 * `(0,0,W,64u)`）。除 bar 外全部嵌套输出按 `(offset + design) * u` 变换；恰 1334:750
 * 比例 16:9 逐值保持 v21 现状。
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
  /** 1 = 普通牌背列；2 = 已胡亮牌 2 列网格。 */
  cols: number;
  /** 网格列/行间距（普通牌背为 0）。 */
  gap: number;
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
  dealer: Rect;
  trustee: Rect;
}

export interface TableLayoutOptionsV21 {
  hudScale?: number;
}

export interface TableLayoutV21 {
  u: number;
  hud: number;
  offsetX: number;
  offsetY: number;
  designW: number;
  designH: number;
  frameW: number;
  frameH: number;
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
  playBar: Rect;
  callouts: { top: Rect; left: Rect; right: Rect; self: Rect };
  bannerAnchors: { top: Point; left: Point; right: Point; self: Point };
  checks: string[];
}

/**
 * base 1334×750 构图 token（与设计原型 T 同值；2027-01-01 微乐风修订：
 * 手牌 108→120、座位牌 116×48→64×90（头像盒 64 + 金币条 26）、四角标内嵌头像盒、
 * sideBackGap 100 保持侧列横坐标不变、sidePlateTop 330、hubCy 基准 340）。
 */
export const MAHJONG_TABLE_TOKENS_V21 = {
  bar: 64,
  outer: 12,
  gap: 4,
  tileGap: 2,
  handH: 120,
  handRatio: 75 / 113,
  handTileW: 120 * (75 / 113),
  drawnGap: 12,
  handMeldGap: 14,
  handLift: 10,
  seatPlateW: 64,
  seatPlateH: 90,
  seatAvatarH: 64,
  seatCoinH: 26,
  topBandTop: 70,
  topPlateTop: 84,
  topBackH: 46,
  topBackW: 46 * (75 / 113),
  topMeldOverlap: 2,
  topMeldGroupGap: 6,
  topMeldGapFromBacks: 12,
  sideBackTop: 120,
  sideBackW: 45.714 * (75 / 113),
  sideBackH: 45.714,
  sideBackPitchMax: 22,
  sideBackPitchMin: 8,
  sideRevealCols: 2,
  sideRevealTileW: 56,
  sideRevealTileH: 45.714,
  sideRevealMeldOverlap: 6,
  sidePlateTop: 330,
  sideBackGap: 100,
  sideMeldScale: 0.65,
  sideMeldVisualW: 56,
  sideMeldVisualH: 45.714,
  sideMeldOverlap: 4,
  sideMeldGroupGap: 8,
  selfMeldH: 72,
  selfMeldW: 72 * (75 / 113),
  selfMeldOverlap: 4,
  selfMeldGroupGap: 8,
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
  playBtnW: 88,
  playBtnH: 56,
  playBtnGap: 8,
  calloutW: 152,
  calloutH: 96,
  /// 自家胡牌浮条（2026-12-27）：自家底组正上方居中单行带，事件 + 最多 3 张胡牌张 + +N。
  selfCalloutW: 480,
  selfCalloutH: 44,
  badgeW: 22,
  badgeH: 22,
  statusBadgeW: 42,
  sideBadgeW: 22,
  badgeOutY: 12,
  displayCap: 20,
  visibleCap: 19,
  maxDesignW: 1800,
  maxDesignH: 1100,
  hudMax: 1.4,
} as const;

const T = MAHJONG_TABLE_TOKENS_V21;
const BASE_W = 1334;
const BASE_H = 750;

/** HUD 物理下限倍率：stage k<1 时按 1/k 放大（上限 hudMax）；非法输入回退 1。 */
export function mahjongHudScale(stageScale: number): number {
  const k = typeof stageScale === 'number' ? stageScale : Number.NaN;
  if (!Number.isFinite(k) || k <= 0) return 1;
  return Math.min(T.hudMax, Math.max(1, 1 / k));
}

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
  hud: number;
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
  playBar: Rect;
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
const near = (a: number, b: number, eps = 0.02): boolean => Math.abs(a - b) <= eps;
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
  const rawDiscards = Number(raw?.discards);
  const discards = Number.isFinite(rawDiscards)
    ? Math.max(0, Math.floor(rawDiscards))
    : 0;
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

function layoutFrame(
  FW: number,
  FH: number,
  input: NormalizedInput,
  hud = 1,
): BaseLayout {
  const W = FW;
  const H = FH;
  const rawHud = Number.isFinite(hud) ? clamp(hud, 1, T.hudMax) : 1;
  const hudScale = rawHud;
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

  // —— 纵向弹性参数（frame 坐标）——
  const dy = (FH - BASE_H) / 2;
  const handTop = FH - outer - T.handH; // FH-132（16:9=618）
  const handBottom = handTop + T.handH; // FH-12（16:9=738）
  const bandTop = handTop - T.tingPadBelow - T.tingH; // FH-182（16:9=568）
  const bandBottom = bandTop + T.tingH; // FH-137（16:9=613）
  const riverH = T.riverH;
  const topRiverH = T.topRiverRows * riverH + (T.topRiverRows - 1) * gapT; // 114
  const hubSize = T.hubSize;
  const hubCy = 340 + dy; // 340..515（16:9 基准 340；FH=1100 时 515）
  const topRiverTop = hubCy - 223; // 117+dy
  const ownRiverTop = hubCy + 109; // 449+dy
  const hubCx = W / 2;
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

  // —— 座位牌（64×90 × hudScale：头像盒 64 + 金币条 26）——
  const seatW = T.seatPlateW * hudScale;
  const seatH = T.seatPlateH * hudScale;
  const topPlate = rect(W - outer - seatW, T.topPlateTop, seatW, seatH);
  const leftPlate = rect(outer, T.sidePlateTop + dy, seatW, seatH);
  const rightPlate = rect(W - outer - seatW, T.sidePlateTop + dy, seatW, seatH);
  const selfPlateTop = handTop - T.handLift - 4 - T.badgeOutY * hudScale - seatH;
  const selfPlate = rect(outer, selfPlateTop, seatW, seatH);

  // —— 角标：四槽均落在头像盒（64h 高、与座位牌同宽）内 ——
  // 缺右上 / 状态右下（42 宽）/ 庄左上 / 托左下；左列 22h 与状态左缘恰相切。
  const avatarH = T.seatAvatarH * hudScale;
  const badgeW = T.badgeW * hudScale;
  const badgeH = T.badgeH * hudScale;
  const statusBadgeW = T.statusBadgeW * hudScale;
  const sideBadgeW = T.sideBadgeW * hudScale;
  const outY = T.badgeOutY * hudScale;
  const makeBadges = (plate: Rect): CornerBadgeRectsV21 => ({
    lack: rect(plate.left + plate.width - badgeW, plate.top, badgeW, badgeH),
    status: rect(
      plate.left + plate.width - statusBadgeW,
      plate.top + avatarH - badgeH,
      statusBadgeW,
      badgeH,
    ),
    dealer: rect(plate.left, plate.top, sideBadgeW, badgeH),
    trustee: rect(plate.left, plate.top + avatarH - badgeH, sideBadgeW, badgeH),
  });
  const cornerBadges: BaseLayout['cornerBadges'] = {
    top: makeBadges(topPlate),
    left: makeBadges(leftPlate),
    right: makeBadges(rightPlate),
    self: makeBadges(selfPlate),
  };
  const plateKeyOf = {
    top: 'topPlate',
    left: 'leftPlate',
    right: 'rightPlate',
    self: 'selfPlate',
  } as const;

  // —— 左右家：牌背列（实际张数）+ 副露 lane（固定 0.65）；纵向跟随中线（+dy）——
  const sideBackW = T.sideBackW;
  const sideBackTop = T.sideBackTop + dy;
  const sideBackLeft = outer + seatW + T.sideBackGap; // base h=1 时 176
  const sideBackRight = W - outer - seatW - T.sideBackGap - sideBackW;
  const sideBackPitch = clamp(
    (handTop - 8 - sideBackTop - T.sideBackH) / 13,
    T.sideBackPitchMin,
    T.sideBackPitchMax,
  );
  const sideBackHeight = (count: number): number =>
    (count - 1) * sideBackPitch + T.sideBackH;
  // 已胡亮牌：左右家改用 2 列网格（56×45.714、gap 4），纵向从 sideBackTop 起。
  const revealCols = T.sideRevealCols;
  const revealGridW = revealCols * T.sideRevealTileW + (revealCols - 1) * T.gap;
  const revealGridH = (count: number): number => {
    const rows = Math.max(1, Math.ceil(count / revealCols));
    return rows * T.sideRevealTileH + (rows - 1) * T.gap;
  };
  const leftRevealed = seats.left.revealed;
  const rightRevealed = seats.right.revealed;
  const leftBacks = leftRevealed
    ? rect(sideBackLeft, sideBackTop, revealGridW, revealGridH(seats.left.handCount))
    : rect(sideBackLeft, sideBackTop, sideBackW, sideBackHeight(seats.left.handCount));
  const rightBacks = rightRevealed
    ? rect(
        W - sideBackLeft - revealGridW,
        sideBackTop,
        revealGridW,
        revealGridH(seats.right.handCount),
      )
    : rect(sideBackRight, sideBackTop, sideBackW, sideBackHeight(seats.right.handCount));

  const sideMeldTileW = T.sideMeldVisualW * T.sideMeldScale;
  const sideMeldTileH = T.sideMeldVisualH * T.sideMeldScale;
  const sideMeldBox = (
    sizes: number[],
    x: number,
    top: number,
    overlap: number = T.sideMeldOverlap,
  ): Rect => {
    if (sizes.length === 0) return zero();
    const groupH = (n: number): number =>
      n > 0 ? n * sideMeldTileH - (n - 1) * overlap : 0;
    const h =
      sizes.reduce((sum, n) => sum + groupH(n), 0) +
      (sizes.length - 1) * T.sideMeldGroupGap;
    return rect(x, top, sideMeldTileW + 4, h);
  };
  const leftMeldX = sideBackLeft + sideBackW + 4; // base h=1 时 210.34
  const leftMelds = sideMeldBox(
    seats.left.meldSizes,
    leftRevealed ? sideBackLeft : leftMeldX,
    leftRevealed ? bottom(leftBacks) + T.gap : sideBackTop,
    leftRevealed ? T.sideRevealMeldOverlap : T.sideMeldOverlap,
  );
  const rightMelds = sideMeldBox(
    seats.right.meldSizes,
    rightRevealed ? W - sideBackLeft - (sideMeldTileW + 4) : W - leftMeldX - (sideMeldTileW + 4),
    rightRevealed ? bottom(rightBacks) + T.gap : sideBackTop,
    rightRevealed ? T.sideRevealMeldOverlap : T.sideMeldOverlap,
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
  const topGroupRight = topGroupLeft + topGroupW;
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
  const selfGroupRight = selfGroupLeft + selfGroupW;
  const selfMeld = selfMeldW
    ? rect(selfGroupLeft, handBottom - T.selfMeldH, selfMeldW, T.selfMeldH)
    : zero();
  const handLeft = selfGroupLeft + (selfMeldW ? selfMeldW + T.handMeldGap : 0);
  const hand = rect(handLeft, handTop, handW, T.handH);

  // —— 听牌带（贴手牌上：bandTop=FH-182，随底部组；16:9 为 568..613）——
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

  // —— 决策带（下沿贴自家河下沿，随中央环）——
  const prompt = rect(
    hubCx - T.promptW / 2,
    ownRiverTop + topRiverH - T.promptH,
    T.promptW,
    T.promptH,
  );

  // —— 居中操作条：复用决策带 560×122 槽位（与决策带按相位互斥）——
  const playBar = prompt;

  // —— 事件/胡提示槽：对手三家 152×96（左槽给左上角标留 4 间隙）+ 自家浮条 480×44 ——
  const calloutW = T.calloutW;
  const calloutH = T.calloutH;
  const callouts = {
    top: rect(W - outer - 8 - calloutW, T.topPlateTop + seatH + outY + 4, calloutW, calloutH),
    left: rect(outer + 4, T.sidePlateTop + dy - outY - 4 - calloutH, calloutW, calloutH),
    right: rect(
      W - outer - 8 - calloutW,
      T.sidePlateTop + dy + seatH + outY + 4,
      calloutW,
      calloutH,
    ),
    self: rect(
      hubCx - T.selfCalloutW / 2,
      handTop - 6 - T.selfCalloutH,
      T.selfCalloutW,
      T.selfCalloutH,
    ),
  };
  const center = (r: Rect): Point => ({
    x: r.left + r.width / 2,
    y: r.top + r.height / 2,
  });
  const bannerAnchors = {
    top: center(callouts.top),
    left: center(callouts.left),
    right: center(callouts.right),
    self: center(callouts.self),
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
      if (
        (a === 'calloutSelf' && b === 'ting') ||
        (a === 'ting' && b === 'calloutSelf')
      ) {
        continue;
      }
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
  if (hit(callouts.self, ownRiver.rect)) checks.push('calloutSelf×ownRiver 相交');
  if (hit(callouts.self, hand)) checks.push('calloutSelf×hand 相交');
  if (hit(callouts.self, hubRect)) checks.push('calloutSelf×hub 相交');
  if (callouts.self.top < bottom(ownRiver.rect) + 4 - 0.01) {
    checks.push('calloutSelf 距自家河不足 4');
  }
  if (bottom(callouts.self) > handTop - 4 + 0.01) {
    checks.push('calloutSelf 距手牌不足 4');
  }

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
  const liftedHand = rect(hand.left, hand.top - T.handLift, hand.width, hand.height);
  for (const [side, pair] of Object.entries(cornerBadges)) {
    const slots = Object.keys(pair) as Array<keyof CornerBadgeRectsV21>;
    for (let i = 0; i < slots.length; i += 1) {
      for (let j = i + 1; j < slots.length; j += 1) {
        if (hit(pair[slots[i]!], pair[slots[j]!])) {
          checks.push(`cornerBadge ${side} ${slots[i]}/${slots[j]} 互相相交`);
        }
      }
    }
    for (const [slot, badge] of Object.entries(pair)) {
      if (!inside(badge, W, H)) checks.push(`cornerBadge ${side}.${slot} 画布越界`);
      if (hit(badge, liftedHand)) checks.push(`cornerBadge ${side}.${slot}×上浮手牌 相交`);
      for (const name of solidNames) {
        if (name === plateKeyOf[side as keyof typeof plateKeyOf]) continue;
        if (hit(badge, rects[name]!)) checks.push(`cornerBadge ${side}.${slot}×${name} 相交`);
      }
    }
  }
  if (topPlate.left < topGroupLeft + topGroupW + 4 - 0.01) {
    checks.push('topPlate×topGroup 过近');
  }
  // —— 居中操作条（playBar = prompt 槽位）——
  if (
    !near(playBar.left, prompt.left) ||
    !near(playBar.top, prompt.top) ||
    !near(playBar.width, prompt.width) ||
    !near(playBar.height, prompt.height)
  ) {
    checks.push('playBar 未对齐 prompt');
  }
  if (!near(playBar.left + playBar.width / 2, FW / 2)) checks.push('playBar 未水平居中');
  if (!near(playBar.width, T.promptW) || !near(playBar.height, T.promptH)) {
    checks.push('playBar 尺寸异常');
  }
  if (3 * T.playBtnW * hudScale + 2 * T.playBtnGap > T.promptW - 28) {
    checks.push('操作条按钮行超出面板');
  }
  if (T.playBtnH * hudScale > T.promptH - 8) {
    checks.push('操作条按钮高度超出面板');
  }
  if (right(rightBacks) > callouts.right.left - 4 + 0.01) {
    checks.push('rightBacks 距 calloutRight 不足 4');
  }
  if (leftBacks.left < right(callouts.left) + 4 - 0.01) {
    checks.push('leftBacks 距 calloutLeft 不足 4');
  }

  // —— 响应式锚点检查（逐条对齐设计原型）——
  if (!near(leftPlate.left, outer)) checks.push('leftPlate 未贴左');
  if (!near(right(rightPlate), FW - outer)) checks.push('rightPlate 未贴右');
  if (!near(selfPlate.left, outer)) checks.push('selfPlate 未贴左');
  if (!near(right(topPlate), FW - outer)) checks.push('topPlate 未贴右');
  if (!near(right(callouts.top), FW - outer - 8)) checks.push('calloutTop 未贴右');
  if (!near(callouts.left.left, outer + 4)) checks.push('calloutLeft 未贴左');
  if (!near(right(callouts.right), FW - outer - 8)) checks.push('calloutRight 未贴右');
  if (leftMelds.width > 0 && !near(leftMelds.left, leftRevealed ? sideBackLeft : leftMeldX)) {
    checks.push('leftMelds 未贴左列');
  }
  if (
    rightMelds.width > 0 &&
    !near(right(rightMelds), rightRevealed ? FW - sideBackLeft : FW - leftMeldX)
  ) {
    checks.push('rightMelds 未贴右列');
  }
  if (!near(leftBacks.left, outer + seatW + T.sideBackGap)) checks.push('leftBacks 未贴左列');
  if (!near(right(rightBacks), FW - (outer + seatW + T.sideBackGap))) checks.push('rightBacks 未贴右列');
  if (!near(topBacks.top, T.topBandTop)) checks.push('topBacks 未贴顶');
  if (!near(topPlate.top, T.topPlateTop)) checks.push('topPlate 未贴顶');
  if (!near(callouts.top.top, T.topPlateTop + seatH + outY + 4)) checks.push('calloutTop 未贴顶');
  if (!near(bottom(hand), FH - outer)) checks.push('hand 未贴底');
  if (!near(bottom(selfPlate), handTop - T.handLift - 4 - outY)) checks.push('selfPlate 未贴底组');
  if (!near(callouts.self.left + callouts.self.width / 2, FW / 2)) {
    checks.push('calloutSelf 未水平居中');
  }
  if (!near(callouts.self.top, handTop - 6 - T.selfCalloutH)) {
    checks.push('calloutSelf 未贴手牌上');
  }
  if (
    !near(callouts.self.width, T.selfCalloutW) ||
    !near(callouts.self.height, T.selfCalloutH)
  ) {
    checks.push('calloutSelf 尺寸异常');
  }
  if (!near(ting.bandTop, handTop - T.tingPadBelow - T.tingH)) checks.push('听牌带未贴手牌上');
  if (selfMeld.width > 0 && !near(bottom(selfMeld), bottom(hand))) checks.push('selfMeld 未与手牌同底');

  if (!near(hubRect.left + hubSize / 2, FW / 2)) checks.push('hub 未水平居中');
  if (!near(topRiver.rect.left + topRiver.rect.width / 2, FW / 2)) checks.push('topRiver 未水平居中');
  if (!near(ownRiver.rect.left + ownRiver.rect.width / 2, FW / 2)) checks.push('ownRiver 未水平居中');
  if (!near(prompt.left + T.promptW / 2, FW / 2)) checks.push('prompt 未水平居中');
  if (!near((selfGroupLeft + selfGroupRight) / 2, FW / 2)) checks.push('selfGroup 未水平居中');
  if (!near((topGroupLeft + topGroupRight) / 2, FW / 2)) checks.push('topGroup 未水平居中');
  if (!near(hubCy, (bottom(topRiver.rect) + ownRiverTop) / 2)) checks.push('hub 未在上下河之间居中');
  if (!near(hubRect.left - right(leftRiver.rect), T.hubGapSide)) checks.push('左河距中心盘非固定 12');
  if (!near(leftRiver.rect.width, sideRiverW)) checks.push('左河宽异常');
  if (!near(rightRiver.rect.left - right(hubRect), T.hubGapSide)) checks.push('右河距中心盘非固定 12');
  if (!near(bottom(topRiver.rect) + 29, hubRect.top)) checks.push('上河距中心盘非固定 29');
  if (!near(ownRiver.rect.top - bottom(hubRect), 29)) checks.push('下河距中心盘非固定 29');
  if (!near(hubCy, 340 + dy)) checks.push('hubCy 未随中线弹性');
  if (!near(leftRiver.rect.top, hubCy - sideRiverH / 2)) checks.push('左河未随中线垂直居中');
  if (!near(rightRiver.rect.top, hubCy - sideRiverH / 2)) checks.push('右河未随中线垂直居中');
  if (!near(leftPlate.top, T.sidePlateTop + dy)) checks.push('leftPlate 未随中线弹性');
  if (!near(rightPlate.top, T.sidePlateTop + dy)) checks.push('rightPlate 未随中线弹性');
  if (!near(sideBackTop, T.sideBackTop + dy)) checks.push('sideBackTop 未随中线弹性');
  if (!near(leftBacks.top, T.sideBackTop + dy)) checks.push('leftBacks 未随中线弹性');
  if (!near(rightBacks.top, T.sideBackTop + dy)) checks.push('rightBacks 未随中线弹性');
  if (leftMelds.width > 0 && !near(leftMelds.top, leftRevealed ? bottom(leftBacks) + T.gap : T.sideBackTop + dy)) {
    checks.push('leftMelds 未随中线弹性');
  }
  if (rightMelds.width > 0 && !near(rightMelds.top, rightRevealed ? bottom(rightBacks) + T.gap : T.sideBackTop + dy)) {
    checks.push('rightMelds 未随中线弹性');
  }
  if (
    leftRevealed &&
    (!near(leftBacks.width, revealGridW) ||
      !near(leftBacks.height, revealGridH(seats.left.handCount)))
  ) {
    checks.push('leftBacks 亮牌网格尺寸异常');
  }
  if (
    rightRevealed &&
    (!near(rightBacks.width, revealGridW) ||
      !near(rightBacks.height, revealGridH(seats.right.handCount)))
  ) {
    checks.push('rightBacks 亮牌网格尺寸异常');
  }
  if (leftRevealed && leftMelds.width > 0 && !near(leftMelds.top, bottom(leftBacks) + T.gap)) {
    checks.push('leftMelds 未排在亮牌下方');
  }
  if (rightRevealed && rightMelds.width > 0 && !near(rightMelds.top, bottom(rightBacks) + T.gap)) {
    checks.push('rightMelds 未排在亮牌下方');
  }
  if (leftMelds.width > 0 && bottom(leftMelds) > handTop - T.handLift - 4 + 0.01) {
    checks.push('leftMelds 距上浮手牌不足 4');
  }
  if (rightMelds.width > 0 && bottom(rightMelds) > handTop - T.handLift - 4 + 0.01) {
    checks.push('rightMelds 距上浮手牌不足 4');
  }
  if (!near(callouts.left.top, T.sidePlateTop + dy - outY - 4 - calloutH)) {
    checks.push('calloutLeft 未随中线弹性');
  }
  if (!near(callouts.right.top, T.sidePlateTop + dy + seatH + outY + 4)) {
    checks.push('calloutRight 未随中线弹性');
  }
  if (!near(sideBackPitch, 22)) checks.push('sideBackPitch 非 22');
  if (topMeld.width > 0 && !near(topMeld.top, T.topBandTop)) checks.push('topMeld 未贴顶');
  if (
    !near(ting.band.left, FW / 2 - 160) ||
    !near(ting.band.top, bandTop) ||
    !near(ting.band.width, 320) ||
    !near(ting.band.height, T.tingH)
  ) {
    checks.push('ting.band 位置/尺寸异常');
  }
  for (const [side, anchor] of Object.entries(bannerAnchors)) {
    const c = callouts[side as keyof typeof callouts];
    if (!near(anchor.x, c.left + c.width / 2) || !near(anchor.y, c.top + c.height / 2)) {
      checks.push(`bannerAnchors.${side} 非 callout 中心`);
    }
  }
  if (!near(leftRiver.rect.left + rightRiver.rect.left + sideRiverW, FW)) {
    checks.push('左右河未关于 cx 对称');
  }
  if (
    !near(rects.bar!.left, 0) ||
    !near(rects.bar!.top, 0) ||
    !near(rects.bar!.width, FW) ||
    !near(rects.bar!.height, T.bar)
  ) {
    checks.push('frame bar 非全宽/高 64');
  }
  if (ownRiver.rect.left !== topRiver.rect.left || !near(ownRiver.rect.width, topRiver.rect.width)) {
    checks.push('上下河未同列对齐');
  }
  if (!near(ownRiver.rect.top - topRiver.rect.top, 332)) checks.push('上下河间距非常量');

  return {
    hud: hudScale,
    rects,
    hub,
    rivers,
    seatPlates: { top: topPlate, left: leftPlate, right: rightPlate, self: selfPlate },
    cornerBadges,
    backs: {
      top: { rect: topBacks, tileW: T.topBackW, tileH: T.topBackH, gap: gapT, count: seats.top.handCount },
      left: {
        rect: leftBacks,
        tileW: leftRevealed ? T.sideRevealTileW : sideBackW,
        tileH: leftRevealed ? T.sideRevealTileH : T.sideBackH,
        pitch: sideBackPitch,
        count: seats.left.handCount,
        cols: leftRevealed ? revealCols : 1,
        gap: leftRevealed ? T.gap : 0,
      },
      right: {
        rect: rightBacks,
        tileW: rightRevealed ? T.sideRevealTileW : sideBackW,
        tileH: rightRevealed ? T.sideRevealTileH : T.sideBackH,
        pitch: sideBackPitch,
        count: seats.right.handCount,
        cols: rightRevealed ? revealCols : 1,
        gap: rightRevealed ? T.gap : 0,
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
        overlap: leftRevealed ? T.sideRevealMeldOverlap : T.sideMeldOverlap,
        groupGap: T.sideMeldGroupGap,
        axis: 'column',
        sizes: seats.left.meldSizes,
      },
      right: {
        rect: rightMelds,
        tileW: sideMeldTileW,
        tileH: sideMeldTileH,
        overlap: rightRevealed ? T.sideRevealMeldOverlap : T.sideMeldOverlap,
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
    playBar,
    callouts,
    bannerAnchors,
    checks,
  };
}

/**
 * 四区锚定 + 中央居中的响应式几何（设计画布 Wd×Hd ≥ 1334×750，cap 1800×1100）。
 *
 * 输入 W×H 为舞台画布：u=min(W/1334,H/750)；设计画布 Wd=W/u、Hd=H/u（至少一边为基准）；
 * 超出上限的维度按 1800/1100 封顶并在设计画布内对称居中（offset = ox*u/oy*u）。
 * 除 rects.bar（页面层全宽，输出恒 (0,0,W,64u)）外，全部嵌套输出按 (offset + design)*u 变换；
 * checks 在 frame 算一遍后，再对输出 rects 与嵌套输出做画布越界/bar 检查。
 */
export function mahjongTableLayoutV21(
  W: number,
  H: number,
  input?: TableInputV21,
  options?: TableLayoutOptionsV21,
): TableLayoutV21 {
  const w = Number.isFinite(W) && W > 0 ? W : BASE_W;
  const h = Number.isFinite(H) && H > 0 ? H : BASE_H;
  let u = Math.min(w / BASE_W, h / BASE_H);
  if (Math.abs(u - 1) <= 1e-9) u = 1;
  const rawHud = options?.hudScale;
  const requestedHud = Number.isFinite(rawHud)
    ? clamp(rawHud as number, 1, T.hudMax)
    : 1;
  const designW = w / u;
  const designH = h / u;
  const frameW = Math.min(designW, T.maxDesignW);
  const frameH = Math.min(designH, T.maxDesignH);
  const ox = (designW - frameW) / 2;
  const oy = (designH - frameH) / 2;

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
  const base = layoutFrame(frameW, frameH, normalized, requestedHud);

  const tr = (r: Rect): Rect => ({
    left: round2((ox + r.left) * u),
    top: round2((oy + r.top) * u),
    width: round2(r.width * u),
    height: round2(r.height * u),
  });
  const len = (v: number): number => round2(v * u);
  const px = (x: number): number => round2((ox + x) * u);
  const py = (y: number): number => round2((oy + y) * u);
  const point = (p: Point): Point => ({ x: px(p.x), y: py(p.y) });

  const rects = Object.fromEntries(
    Object.entries(base.rects).map(([key, r]) => [key, tr(r)]),
  ) as Record<string, Rect>;
  // 顶栏是页面层全宽：唯一不走 (ox+x)*u 的字段。
  rects.bar = { left: 0, top: 0, width: round2(w), height: round2(T.bar * u) };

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

  const rivers = {
    top: trRiver(base.rivers.top),
    own: trRiver(base.rivers.own),
    left: trRiver(base.rivers.left),
    right: trRiver(base.rivers.right),
  };
  const seatPlates = {
    top: tr(base.seatPlates.top),
    left: tr(base.seatPlates.left),
    right: tr(base.seatPlates.right),
    self: tr(base.seatPlates.self),
  };
  const trBadges = (pair: CornerBadgeRectsV21): CornerBadgeRectsV21 => ({
    lack: tr(pair.lack),
    status: tr(pair.status),
    dealer: tr(pair.dealer),
    trustee: tr(pair.trustee),
  });
  const cornerBadges = {
    top: trBadges(base.cornerBadges.top),
    left: trBadges(base.cornerBadges.left),
    right: trBadges(base.cornerBadges.right),
    self: trBadges(base.cornerBadges.self),
  };
  const backs = {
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
      cols: base.backs.left.cols,
      gap: len(base.backs.left.gap),
    },
    right: {
      rect: tr(base.backs.right.rect),
      tileW: len(base.backs.right.tileW),
      tileH: len(base.backs.right.tileH),
      pitch: len(base.backs.right.pitch),
      count: base.backs.right.count,
      cols: base.backs.right.cols,
      gap: len(base.backs.right.gap),
    },
  };
  const melds = {
    self: trMeld(base.melds.self),
    top: trMeld(base.melds.top),
    left: trMeld(base.melds.left),
    right: trMeld(base.melds.right),
  };
  const hand: HandLayoutV21 = {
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
  };
  const ting: TingLayoutV21 = {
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
  };
  const prompt = tr(base.prompt);
  const playBar = tr(base.playBar);
  const callouts = {
    top: tr(base.callouts.top),
    left: tr(base.callouts.left),
    right: tr(base.callouts.right),
    self: tr(base.callouts.self),
  };
  const bannerAnchors = {
    top: point(base.bannerAnchors.top),
    left: point(base.bannerAnchors.left),
    right: point(base.bannerAnchors.right),
    self: point(base.bannerAnchors.self),
  };

  const checks = [...base.checks];
  for (const [name, r] of Object.entries(rects)) {
    if (r.width > 0 && r.height > 0 && !inside(r, w, h)) {
      checks.push(`${name} 画布越界`);
    }
  }
  for (const [side, pair] of Object.entries(cornerBadges)) {
    for (const [slot, badge] of Object.entries(pair)) {
      if (!inside(badge, w, h)) checks.push(`cornerBadge ${side}.${slot} 画布越界`);
    }
  }
  for (const [name, rv] of Object.entries(rivers)) {
    if (rv.badgeRect && !inside(rv.badgeRect, w, h)) {
      checks.push(`${name}.badgeRect 画布越界`);
    }
  }
  for (const [side, a] of Object.entries(bannerAnchors)) {
    if (a.x < -0.01 || a.y < -0.01 || a.x > w + 0.01 || a.y > h + 0.01) {
      checks.push(`bannerAnchors.${side} 画布越界`);
    }
  }
  if (!inside(ting.band, w, h)) checks.push('ting.band 画布越界');
  if (
    !near(rects.bar.left, 0) ||
    !near(rects.bar.top, 0) ||
    !near(rects.bar.width, round2(w)) ||
    !near(rects.bar.height, round2(T.bar * u))
  ) {
    checks.push('bar 输出非全宽/64u');
  }

  return {
    u,
    hud: base.hud,
    offsetX: ox * u,
    offsetY: oy * u,
    designW,
    designH,
    frameW,
    frameH,
    rects,
    hub,
    rivers,
    seatPlates,
    cornerBadges,
    backs,
    melds,
    hand,
    ting,
    prompt,
    playBar,
    callouts,
    bannerAnchors,
    checks,
  };
}
