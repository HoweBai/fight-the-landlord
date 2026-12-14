#!/usr/bin/env node
/**
 * 川麻红金 v21 牌桌布局设计原型（2026-12-14，设计审查 + 用户确认角标方案后定稿）。仅设计期；生产不引用。
 * 运行：node docs/superpowers/specs/2026-12-14-mahjong-table-v21-geometry.mjs
 *
 * v21 相对 v20 的空间语法重排（提案）：
 *  - 四家扇区化：左/右座位牌移到侧边中部（贴各自牌背列外侧）、上家座位牌到右上角、
 *    自家座位牌统一 124×48 放在手牌左上方；徽标全部移出牌内、贴角浮动：
 *    缺X 在右上角 / 状态（胡×N>听>托>庄）在右下角（36×18，右溢 8 / 上溢 6 / 下溢 4）；
 *    昵称单行省略号；顶栏不再被座位牌压住；
 *  - 牌河固定环：上/下 10 列×2 行（x 472.16..861.84，y 130..244 / 462..576）、
 *    左右 4 列×5 行（x 345..575 / 759..989，y 围绕中央盘居中）；
 *    四条河统一 20 格、19+N 窗口；不再随副露 / 听牌 / 张数跳动；
 *  - 中央盘固定 160×160 于 (667, 353)；上/下河与它等距 29px、左右河距它 12px；
 *  - 听牌带固定在自家河与手牌之间（y 580..625，无论有无听牌都占带，河不跳）；
 *  - 副露贴手牌同向：自家横排贴手牌左端同基线、上家与牌背同排右侧、左右家竖列贴牌背 lane；
 *  - 张数输入一律是**实际渲染张数**（view.hand.length / cardCounts / revealedHands 长度），
 *    `drawnSlot` 独立表达"有没有独立的摸牌位"，不再用 14-3m 公式反推；
 *  - 决策带（换三张 / 定缺 / 碰杠胡过）固定在 (387..947, 454..576)=560×122：
 *    只覆盖自家河（462..576），不盖中央盘（底 433）/侧河（底 449.92）/听牌带（580 起）/手牌（630 起）；
 *  - 出牌按钮固定右下 (1226..1322, 658..722)；自家回合的 胡/杠 竖排在出牌按钮上方
 *    （playSlot1 586..650 / playSlot2 514..578），不遮挡听牌带；
 *  - 四家事件/胡提示槽 calloutTop/Left/Right/Self（152×88，贴各自座位牌相邻空区，互不遮挡）。
 *
 * 口径：base 1334×750 构图 px；绘制/判据都只在 base 坐标算好，再由 layout() 按
 * u = min(W/1334, H/750) 居中缩放（与 v15 原型同形）。
 */

const T = {
  bar: 64,
  outer: 12,
  gap: 4,
  tileGap: 2,
  handH: 108,
  handRatio: 75 / 113,
  handTileW: 108 * (75 / 113),
  /** 摸牌位与上一张的**有效间距**（tileGap + extra）；width 公式加 extra = 10。 */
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
};

const BW = 1334;
const BH = 750;

const rect = (left, top, width, height) => ({ left, top, width, height });
const right = (r) => r.left + r.width;
const bottom = (r) => r.top + r.height;
const inside = (r, W, H) => r.left >= -0.01 && r.top >= -0.01 && right(r) <= W + 0.01 && bottom(r) <= H + 0.01;
const hit = (a, b) =>
  a.width > 0 &&
  b.width > 0 &&
  a.left < right(b) - 0.01 &&
  b.left < right(a) - 0.01 &&
  a.top < bottom(b) - 0.01 &&
  b.top < bottom(a) - 0.01;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round2 = (v) => Math.round(v * 100) / 100;

function normalizeSeat(raw) {
  const discards = Math.max(0, Math.floor(Number(raw?.discards) || 0));
  const meldSizes = (Array.isArray(raw?.meldSizes) ? raw.meldSizes : [])
    .slice(0, 4)
    .map((n) => (Number(n) > 3 ? 4 : 3));
  const fallbackCount = Math.max(1, 13 - 3 * meldSizes.length);
  const handCount = Math.max(1, Math.floor(Number(raw?.handCount ?? fallbackCount)));
  const drawnSlot = raw?.drawnSlot === true;
  const revealed = raw?.revealed === true;
  return { discards, meldSizes, handCount, drawnSlot, revealed };
}

function meldGroupW(n, tileW, overlap) {
  return n > 0 ? n * tileW - (n - 1) * overlap : 0;
}

function meldContentW(sizes, tileW, overlap, groupGap) {
  if (sizes.length === 0) return 0;
  return sizes.reduce((sum, n) => sum + meldGroupW(n, tileW, overlap), 0) + (sizes.length - 1) * groupGap;
}

function riverBox({ raw, cols, rows, tileW, tileH, gap, rectLeft, rectTop }) {
  const cells = cols * rows;
  const windowed = raw > cells;
  const windowCount = windowed ? Math.min(T.visibleCap, cells - 1) : Math.min(raw, cells);
  const badgeCount = windowed ? raw - windowCount : 0;
  const windowStart = windowed ? raw - windowCount : 0;
  const latestIndex = windowCount > 0 ? windowCount - 1 : null;
  const badgeCell = windowed ? windowCount : null;
  let badgeRect = null;
  if (windowed && rectLeft != null && rectTop != null) {
    const col = badgeCell % cols;
    const row = Math.floor(badgeCell / cols);
    badgeRect = rect(rectLeft + col * (tileW + gap), rectTop + row * (tileH + gap), tileW, tileH);
  }
  return {
    cols,
    rows,
    cells,
    tileW,
    tileH,
    gap,
    raw,
    windowStart,
    windowCount,
    badgeCount,
    latestIndex,
    badgeCell,
    badgeRect,
    width: cols * tileW + (cols - 1) * gap,
    height: rows * tileH + (rows - 1) * gap,
  };
}

function layoutBase(W, H, state) {
  const gap = T.gap;
  const gapT = T.tileGap;
  const outer = T.outer;
  const bar = T.bar;
  const seats = {
    self: normalizeSeat(state?.self),
    top: normalizeSeat(state?.top),
    left: normalizeSeat(state?.left),
    right: normalizeSeat(state?.right),
  };
  const tingCount = Math.max(0, Math.floor(Number(state?.tingCount ?? state?.ting ?? 0)));
  const checks = [];

  // —— 底部栈（先算手牌/听牌/自家河，以便定 hub 中心）——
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
  const hubRect = rect(hubCx - hubSize / 2, hubCy - hubSize / 2, hubSize, hubSize); // 587..747 × 273..433
  const hub = { rect: hubRect, ...hubRect, cx: hubCx, cy: hubCy, r: hubSize / 2, compact: hubSize < 180 };

  // —— 牌河固定环 ——
  const topRiverW = T.topRiverCols * T.riverW + (T.topRiverCols - 1) * gapT; // 389.68
  const topRiverLeft = hubCx - topRiverW / 2; // 472.16
  const topRiverMeta = riverBox({
    raw: seats.top.discards,
    cols: T.topRiverCols,
    rows: T.topRiverRows,
    tileW: T.riverW,
    tileH: riverH,
    gap: gapT,
    rectLeft: topRiverLeft,
    rectTop: topRiverTop,
  });
  const topRiverRect = rect(topRiverLeft, topRiverTop, topRiverMeta.width, topRiverMeta.height);
  const ownRiverMeta = riverBox({
    raw: seats.self.discards,
    cols: T.topRiverCols,
    rows: T.topRiverRows,
    tileW: T.riverW,
    tileH: riverH,
    gap: gapT,
    rectLeft: topRiverLeft,
    rectTop: ownRiverTop,
  });
  const ownRiverRect = rect(topRiverLeft, ownRiverTop, ownRiverMeta.width, ownRiverMeta.height);

  const sideRiverTileW = T.riverH; // 56
  const sideRiverTileH = T.riverW; // 37.168
  const sideRiverW = T.sideRiverCols * sideRiverTileW + (T.sideRiverCols - 1) * gapT; // 230
  const sideRiverH = T.sideRiverRows * sideRiverTileH + (T.sideRiverRows - 1) * gapT; // 193.84
  const leftRiverLeft = hubRect.left - T.hubGapSide - sideRiverW; // 345
  const rightRiverLeft = hubRect.left + hubSize + T.hubGapSide; // 759
  const sideRiverTop = hubCy - sideRiverH / 2; // 256.08
  const leftRiverMeta = riverBox({
    raw: seats.left.discards,
    cols: T.sideRiverCols,
    rows: T.sideRiverRows,
    tileW: sideRiverTileW,
    tileH: sideRiverTileH,
    gap: gapT,
    rectLeft: leftRiverLeft,
    rectTop: sideRiverTop,
  });
  const rightRiverMeta = riverBox({
    raw: seats.right.discards,
    cols: T.sideRiverCols,
    rows: T.sideRiverRows,
    tileW: sideRiverTileW,
    tileH: sideRiverTileH,
    gap: gapT,
    rectLeft: rightRiverLeft,
    rectTop: sideRiverTop,
  });
  const leftRiverRect = rect(leftRiverLeft, sideRiverTop, sideRiverW, sideRiverH);
  const rightRiverRect = rect(rightRiverLeft, sideRiverTop, sideRiverW, sideRiverH);

  // —— 座位牌（统一 160×56；四家扇区化）——
  const seatW = T.seatPlateW;
  const seatH = T.seatPlateH;
  const topPlate = rect(W - outer - seatW, T.topPlateTop, seatW, seatH);
  const leftPlate = rect(outer, T.sidePlateTop, seatW, seatH);
  const rightPlate = rect(W - outer - seatW, T.sidePlateTop, seatW, seatH);
  const selfPlate = rect(outer, T.selfPlateTop, seatW, seatH);

  // —— 角标浮标（预览方案）：缺牌在右上角、状态（庄/听/胡/托）在右下角，全部贴角浮动，不占牌内宽度 ——
  const badgeX = (plate) => plate.left + plate.width - T.badgeW + T.badgeOverhangRight;
  const badgeTopY = (plate) => plate.top - T.badgeOverhangTop;
  const badgeBottomY = (plate) => plate.top + plate.height + T.badgeOverhangBottom - T.badgeH;
  const cornerBadges = Object.fromEntries(
    [
      ['top', topPlate],
      ['left', leftPlate],
      ['right', rightPlate],
      ['self', selfPlate],
    ].map(([side, plate]) => [
      side,
      {
        lack: rect(badgeX(plate), badgeTopY(plate), T.badgeW, T.badgeH),
        status: rect(badgeX(plate), badgeBottomY(plate), T.badgeW, T.badgeH),
      },
    ]),
  );
  const plateKeyOf = { top: 'topPlate', left: 'leftPlate', right: 'rightPlate', self: 'selfPlate' };

  // —— 左右家：牌背列（实际张数）+ 副露 lane（固定 0.65）——
  const sideBackW = T.sideBackW;
  // 原布局锚点固定，不随座位牌变窄移动
  const sideBackLeft = outer + 160 + 8; // 180
  const sideBackRight = W - outer - 160 - 8 - sideBackW; // 1123.66
  const sideBackPitch = clamp(
    (handTop - 8 - T.sideBackTop - T.sideBackH) / 13,
    T.sideBackPitchMin,
    T.sideBackPitchMax,
  ); // 22
  const sideBackHeight = (count) => (count - 1) * sideBackPitch + T.sideBackH;
  const leftBacks = rect(sideBackLeft, T.sideBackTop, sideBackW, sideBackHeight(seats.left.handCount));
  const rightBacks = rect(sideBackRight, T.sideBackTop, sideBackW, sideBackHeight(seats.right.handCount));

  const sideMeldTileW = T.sideMeldVisualW * T.sideMeldScale; // 36.4
  const sideMeldTileH = T.sideMeldVisualH * T.sideMeldScale; // 29.71
  function sideMeldBox(sizes, x) {
    if (sizes.length === 0) return rect(0, 0, 0, 0);
    const groupH = (n) => (n > 0 ? n * sideMeldTileH - (n - 1) * T.sideMeldOverlap : 0);
    const h = sizes.reduce((sum, n) => sum + groupH(n), 0) + (sizes.length - 1) * T.sideMeldGroupGap;
    return rect(x, T.sideBackTop, sideMeldTileW + 4, h);
  }
  const leftMelds = sideMeldBox(seats.left.meldSizes, T.sideMeldXLeft);
  const rightMelds = sideMeldBox(
    seats.right.meldSizes,
    W - T.sideMeldXLeft - (sideMeldTileW + 4),
  );

  // —— 顶部：牌背（实际张数）+ 副露同排居中成组 ——
  const topBacksW = seats.top.handCount * T.topBackW + (seats.top.handCount - 1) * gapT;
  const topMeldW = meldContentW(seats.top.meldSizes, T.topBackW, T.topMeldOverlap, T.topMeldGroupGap);
  const topGroupW = topBacksW + (topMeldW > 0 ? T.topMeldGapFromBacks + topMeldW : 0);
  const topGroupLeft = hubCx - topGroupW / 2;
  const topBacks = rect(topGroupLeft, T.topBandTop, topBacksW, T.topBackH);
  const topMeld = topMeldW
    ? rect(topGroupLeft + topBacksW + T.topMeldGapFromBacks, T.topBandTop, topMeldW, T.topBackH)
    : rect(0, 0, 0, 0);

  // —— 自家手牌 + 副露（实际张数 + 独立 drawnSlot 成组居中；副露横排贴手牌左端、同基线）——
  const selfMeldW = meldContentW(seats.self.meldSizes, T.selfMeldW, T.selfMeldOverlap, T.selfMeldGroupGap);
  const handExtra = seats.self.drawnSlot ? T.drawnGap - gapT : 0;
  const handW = seats.self.handCount * T.handTileW + (seats.self.handCount - 1) * gapT + handExtra;
  const selfGroupW = (selfMeldW ? selfMeldW + T.handMeldGap : 0) + handW;
  const selfGroupLeft = hubCx - selfGroupW / 2;
  const selfMeld = selfMeldW
    ? rect(selfGroupLeft, handBottom - T.selfMeldH, selfMeldW, T.selfMeldH)
    : rect(0, 0, 0, 0);
  const handLeft = selfGroupLeft + (selfMeldW ? selfMeldW + T.handMeldGap : 0);
  const hand = rect(handLeft, handTop, handW, T.handH);

  // —— 听牌带（固定 y 580..625，居中；无听牌 0×0 但带位置固定）——
  const tingCols = Math.min(tingCount, T.tingMax);
  const tingW = tingCols > 0 ? tingCols * T.tingW + (tingCols - 1) * T.tingGap : 0;
  const tingRect = tingCols ? rect(hubCx - tingW / 2, bandTop, tingW, T.tingH) : rect(0, 0, 0, 0);
  const ting = {
    rect: tingRect,
    tileW: T.tingW,
    tileH: T.tingH,
    cols: tingCols,
    rows: tingCols ? 1 : 0,
    band: rect(hubCx - 160, bandTop, 320, T.tingH),
    bandTop,
    bandBottom,
    labelSide: 'left',
  };

  // —— 决策带（overlay）：只允许覆盖自家河（462..576）；不得撞盘/侧河/听牌带/手牌 ——
  const prompt = rect(hubCx - T.promptW / 2, T.promptTop, T.promptW, T.promptH); // 387..947 × 454..576

  // —— 出牌按钮 + 自家回合 胡/杠 竖排槽（右下）——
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

  // —— 四家事件/胡提示槽（152×88，贴各座位牌相邻空区；互不遮挡且不压任何实体）——
  const calloutW = T.calloutW;
  const calloutH = T.calloutH;
  const callouts = {
    top: rect(W - outer - 8 - calloutW, 132, calloutW, calloutH), // 1166..1318 × 132..220
    left: rect(outer + 4, 160, calloutW, calloutH), // 16..168 × 160..248
    right: rect(W - outer - 8 - calloutW, 316, calloutW, calloutH), // 1166..1318 × 316..404
    self: rect(outer + 4, 468, calloutW, calloutH), // 16..168 × 468..556
  };
  const bannerAnchors = {
    top: { x: callouts.top.left + calloutW / 2, y: callouts.top.top + calloutH / 2 },
    left: { x: callouts.left.left + calloutW / 2, y: callouts.left.top + calloutH / 2 },
    right: { x: callouts.right.left + calloutW / 2, y: callouts.right.top + calloutH / 2 },
    self: { x: callouts.self.left + calloutW / 2, y: callouts.self.top + calloutH / 2 },
  };

  const rects = {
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
    topRiver: topRiverRect,
    ownRiver: ownRiverRect,
    leftRiver: leftRiverRect,
    rightRiver: rightRiverRect,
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

  // —— 机械检查 ——
  // 1) 画布内
  for (const [name, r] of Object.entries(rects)) {
    if (r.width > 0 && r.height > 0 && !inside(r, W, H)) checks.push(`${name} 画布越界`);
  }
  // 2) 实体元素两两不相交（prompt 为 overlay，单独检查约束）
  const solidNames = Object.keys(rects).filter((k) => k !== 'prompt');
  for (let i = 0; i < solidNames.length; i += 1) {
    for (let j = i + 1; j < solidNames.length; j += 1) {
      const a = solidNames[i];
      const b = solidNames[j];
      if (hit(rects[a], rects[b])) {
        const x = Math.min(right(rects[a]), right(rects[b])) - Math.max(rects[a].left, rects[b].left);
        const y = Math.min(bottom(rects[a]), bottom(rects[b])) - Math.max(rects[a].top, rects[b].top);
        checks.push(`${a}×${b} 相交 ${x.toFixed(1)}×${y.toFixed(1)}`);
      }
    }
  }
  // 3) 决策带 overlay 约束：与 盘/侧河/听牌带/手牌/座位牌/callout/playSlots/discard 均不相交；
  //    与自家河允许覆盖，但不得越过自家河下沿（bottom 576 = ownRiver.bottom）；
  //    与选中上浮牌（hand.top - lift = 620）保持间隙。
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
    if (hit(prompt, rects[name])) checks.push(`prompt×${name} 相交`);
  }
  if (bottom(prompt) > bottom(ownRiverRect) + 0.01) checks.push('prompt 下沿越过自家河下沿');
  if (prompt.top < bottom(hubRect) + 4 - 0.01) checks.push('prompt 距中心盘不足 4');
  if (bottom(prompt) > bandTop - 4 + 0.01) checks.push('prompt 距听牌带不足 4');
  if (bottom(prompt) > handTop - T.handLift + 0.01) checks.push('prompt 距选中上浮牌不足');
  // 4) 牌河容量
  const rivers = {
    top: { ...topRiverMeta, rect: topRiverRect },
    own: { ...ownRiverMeta, rect: ownRiverRect },
    left: { ...leftRiverMeta, rect: leftRiverRect },
    right: { ...rightRiverMeta, rect: rightRiverRect },
  };
  for (const [name, rv] of Object.entries(rivers)) {
    const used = rv.windowCount + (rv.badgeCount > 0 ? 1 : 0);
    if (used > rv.cells) checks.push(`${name} 河容量不足 ${used}>${rv.cells}`);
    if (rv.raw > rv.cells && !(rv.windowCount === T.visibleCap && rv.badgeCount >= 1)) {
      checks.push(`${name} 溢出窗口不合 19+N`);
    }
    if (rv.raw <= rv.cells && rv.badgeCount !== 0) checks.push(`${name} 未溢出却有徽标`);
  }
  // 4.5) 角标浮标：画布内，除自己的座位牌外不得与任何实体相交（覆盖自己两角为设计）
  for (const [side, pair] of Object.entries(cornerBadges)) {
    if (hit(pair.lack, pair.status)) checks.push(`cornerBadge ${side} 缺/状态 互相相交`);
    for (const [slot, badge] of Object.entries(pair)) {
      if (!inside(badge, W, H)) checks.push(`cornerBadge ${side}.${slot} 画布越界`);
      for (const name of solidNames) {
        if (name === plateKeyOf[side]) continue;
        if (hit(badge, rects[name])) checks.push(`cornerBadge ${side}.${slot}×${name} 相交`);
      }
    }
  }
  // 5) 顶家组不得撞上右上座位牌 / 左右座位牌与牌背/副露 lane 不相交
  if (topPlate.left < topGroupLeft + topGroupW + 4 - 0.01) checks.push('topPlate×topGroup 过近');
  // 6) 出牌按钮/playSlots 只在手牌右下且距手牌 ≥8（已由 all-pairs 覆盖 hand×discard 等）
  if (discard.left < right(hand) + 8 - 0.01) checks.push('discard 与手牌间隙不足 8');

  return {
    s: 1,
    W,
    H,
    rects,
    hub,
    rivers,
    seatPlates: { top: topPlate, left: leftPlate, right: rightPlate, self: selfPlate },
    cornerBadges,
    backs: {
      top: { rect: topBacks, tileW: T.topBackW, tileH: T.topBackH, gap: gapT, count: seats.top.handCount },
      left: { rect: leftBacks, tileW: sideBackW, tileH: T.sideBackH, pitch: sideBackPitch, count: seats.left.handCount },
      right: { rect: rightBacks, tileW: sideBackW, tileH: T.sideBackH, pitch: sideBackPitch, count: seats.right.handCount },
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
    key: {
      hub: `${hubRect.left.toFixed(1)},${hubRect.top.toFixed(1)} ${hubSize}`,
      hand: `${hand.left.toFixed(1)}..${right(hand).toFixed(1)} n=${seats.self.handCount}${seats.self.drawnSlot ? 'd' : ''}`,
      selfMeld: `${selfMeld.left.toFixed(1)},${selfMeld.top.toFixed(1)} ${selfMeld.width.toFixed(1)}×${selfMeld.height.toFixed(1)}`,
      topGroup: `${topGroupLeft.toFixed(1)}..${(topGroupLeft + topGroupW).toFixed(1)}`,
      rivers: `top=${topRiverMeta.windowCount}+${topRiverMeta.badgeCount} own=${ownRiverMeta.windowCount}+${ownRiverMeta.badgeCount} L=${leftRiverMeta.windowCount}+${leftRiverMeta.badgeCount} R=${rightRiverMeta.windowCount}+${rightRiverMeta.badgeCount}`,
      ting: tingCols ? `${tingRect.left.toFixed(1)},${tingRect.top.toFixed(1)} ${tingRect.width.toFixed(1)}×${tingRect.height.toFixed(1)}` : '0',
    },
  };
}

/** 固定 1334×750 构图，居中缩放（与 v15/v20 生产几何同形）。 */
function layout(W, H, state) {
  const u = Math.min(W / BW, H / BH);
  const ox = (W - BW * u) / 2;
  const oy = (H - BH * u) / 2;
  const base = layoutBase(BW, BH, state);
  const tr = (r) => ({
    left: round2(ox + r.left * u),
    top: round2(oy + r.top * u),
    width: round2(r.width * u),
    height: round2(r.height * u),
  });
  const rects = Object.fromEntries(Object.entries(base.rects).map(([k, v]) => [k, tr(v)]));
  const checks = [...base.checks];
  for (const [name, r] of Object.entries(rects)) {
    if (r.width > 0 && r.height > 0 && !inside(r, W, H)) checks.push(`${name} 画布越界`);
  }
  const hub = {
    ...base.hub,
    ...tr(base.hub.rect),
    rect: tr(base.hub.rect),
    cx: round2(ox + base.hub.cx * u),
    cy: round2(oy + base.hub.cy * u),
    r: round2(base.hub.r * u),
  };
  const calloutScaled = Object.fromEntries(
    Object.entries(base.callouts).map(([k, v]) => [k, tr(v)]),
  );
  const playSlotScaled = {
    first: tr(base.playSlots.first),
    second: tr(base.playSlots.second),
  };
  const cornerBadgeScaled = Object.fromEntries(
    Object.entries(base.cornerBadges).map(([k, v]) => [
      k,
      { lack: tr(v.lack), status: tr(v.status) },
    ]),
  );
  return {
    ...base,
    rects,
    hub,
    seatPlates: Object.fromEntries(Object.entries(base.seatPlates).map(([k, v]) => [k, tr(v)])),
    callouts: calloutScaled,
    playSlots: playSlotScaled,
    cornerBadges: cornerBadgeScaled,
    checks,
    s: u,
    offsetX: ox,
    offsetY: oy,
  };
}

const CANVASES = [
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

const exactSeat = (discards, meldSizes = [], handCount, extra = {}) => ({
  discards,
  meldSizes,
  handCount: handCount ?? Math.max(1, 13 - 3 * meldSizes.length),
  drawnSlot: false,
  revealed: false,
  ...extra,
});
const states = {
  normal: {
    top: exactSeat(0, [], 13),
    left: exactSeat(0, [], 13),
    right: exactSeat(0, [], 13),
    self: exactSeat(0, [], 13),
    tingCount: 0,
  },
  /** 换三张 / 定缺阶段：4×13 张、无摸牌位、无副露。 */
  early: {
    top: exactSeat(0, [], 13),
    left: exactSeat(0, [], 13),
    right: exactSeat(0, [], 13),
    self: exactSeat(0, [], 13),
    tingCount: 0,
  },
  mid: {
    top: exactSeat(12, [3], 10),
    left: exactSeat(8, [3], 10),
    right: exactSeat(10, [3], 10),
    self: exactSeat(9, [3], 11, { drawnSlot: true }),
    tingCount: 6,
  },
  top29: {
    top: exactSeat(29, [3], 10),
    left: exactSeat(27, [], 13),
    right: exactSeat(0, [], 13),
    self: exactSeat(0, [], 13),
    tingCount: 9,
  },
  noDrawn: {
    top: exactSeat(4, [], 13),
    left: exactSeat(4, [], 13),
    right: exactSeat(4, [], 13),
    self: exactSeat(3, [], 13, { drawnSlot: false }),
    tingCount: 0,
  },
  /** 碰牌后立即出牌：10 张（13−3）且无摸牌位。 */
  afterPeng: {
    top: exactSeat(8, [3], 10),
    left: exactSeat(8, [], 13),
    right: exactSeat(8, [], 13),
    self: exactSeat(9, [3], 10, { drawnSlot: false }),
    tingCount: 4,
  },
  selfFourGang: {
    top: exactSeat(8, [], 13),
    left: exactSeat(8, [], 13),
    right: exactSeat(25, [3], 10),
    self: exactSeat(8, [4, 4, 4, 4], 2, { drawnSlot: true }),
    tingCount: 9,
  },
  fourMeldsNoDrawn: {
    top: exactSeat(8, [], 13),
    left: exactSeat(8, [], 13),
    right: exactSeat(8, [], 13),
    self: exactSeat(8, [4, 4, 4, 4], 1, { drawnSlot: false }),
    tingCount: 1,
  },
  gangHeavy: {
    top: exactSeat(8, [4, 4, 4, 4], 2),
    left: exactSeat(8, [4, 4, 4, 4], 2),
    right: exactSeat(8, [4, 4, 4, 4], 2),
    self: exactSeat(8, [4, 4, 4, 4], 2, { drawnSlot: true }),
    tingCount: 9,
  },
  overlayWorst: {
    top: exactSeat(0, [], 13),
    left: exactSeat(29, [3, 3, 3, 3], 2),
    right: exactSeat(29, [4, 4, 4, 4], 2),
    self: exactSeat(29, [], 14, { drawnSlot: true }),
    tingCount: 9,
  },
  /** 20 张：满格无徽标（四河同口径）。 */
  raw20: {
    top: exactSeat(20, [], 13),
    left: exactSeat(20, [], 13),
    right: exactSeat(20, [], 13),
    self: exactSeat(20, [], 13),
    tingCount: 0,
  },
  raw21: {
    top: exactSeat(21, [3], 10),
    left: exactSeat(21, [], 13),
    right: exactSeat(21, [], 13),
    self: exactSeat(21, [3], 10),
    tingCount: 9,
  },
  revealedSide: {
    top: exactSeat(10, [], 13, { revealed: true }),
    left: exactSeat(5, [], 13, { revealed: true }),
    right: exactSeat(5, [], 13, { revealed: true }),
    self: exactSeat(8, [3], 10),
    tingCount: 8,
  },
  oneSideRevealed: {
    top: exactSeat(0, [], 13),
    left: exactSeat(5, [], 13, { revealed: true }),
    right: exactSeat(0, [], 13),
    self: exactSeat(0, [], 13),
    tingCount: 8,
  },
  revealedGang: {
    top: exactSeat(0, [], 13),
    left: exactSeat(5, [4, 4, 4, 4], 1, { revealed: true }),
    right: exactSeat(0, [], 13),
    self: exactSeat(0, [], 13),
    tingCount: 9,
  },
};

export { T as TOKENS_V21, layout, layoutBase, states, CANVASES };

if (typeof process !== 'undefined' && !process.env.V21_QUIET && typeof window === 'undefined') {
  let failures = 0;
  let total = 0;
  for (const [W, H] of CANVASES) {
    for (const [name, state] of Object.entries(states)) {
      total += 1;
      const r = layout(W, H, state);
      const ok = r.checks.length === 0;
      if (!ok) failures += 1;
      console.log(
        `${ok ? '✅' : '❌'} ${W}x${H} ${name.padEnd(16)} hub=${r.key.hub} hand=${r.key.hand} meld=${r.key.selfMeld} top=${r.key.topGroup} rivers=${r.key.rivers} ting=${r.key.ting}`,
      );
      for (const c of r.checks) console.log(`    - ${c}`);
    }
  }
  console.log(`\n${failures === 0 ? `ALL GREEN (${total} cases)` : `${failures}/${total} FAILURES`}`);
  process.exit(failures === 0 ? 0 : 1);
}
