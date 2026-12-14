#!/usr/bin/env node
/**
 * 川麻红金 v21 响应式布局设计原型（2026-12-15）。仅设计期；生产不引用。
 * 运行：node docs/superpowers/specs/2026-12-15-mahjong-table-responsive-geometry.mjs
 *
 * 目标：在 v21 四家扇区/固定牌河环基础之上，把固定 1334×750 构图改为
 * 「四区锚定 + 中央居中」响应式布局：
 *  - 输入画布 W×H（生产为 LandscapeStage 注入的设计画布 Wd×Hd ≥1334×750）；
 *    统一派生 u = min(W/1334, H/750)、设计画布 Wd=W/u、Hd=H/u（min 比例恒为 1）；
 *  - 设计画布超过最大拉伸上限（1800×1100，用户 2026-12-14 确认）后按上限居中，
 *    多出的空间成为对称绒面缓冲；
 *  - 牌面/字号/头像视觉尺寸不变（沿用 v21 token，只重排空间）；
 *  - 左右扇区贴左右安全边（左座位牌/左副露/左牌背列/左 callout/自家座位牌贴左；右镜像 +
 *    出牌/胡杠槽贴右）；顶部组贴顶；底部组（手牌/副露/听牌/自家座位牌/calloutSelf）贴底；
 *  - 中央盘 160×160 与四河固定环保持尺寸与相互间距，在可用区居中；
 *  - 左右扇区纵向跟随中央环中心（dy=(H_frame-750)/2），避免只移中央盘造成脱节；
 *  - 16:9（1334×750）逐值保持 v21 现状；
 *  - 所有 v21 checks 保留 + 新增贴边/居中锚点检查；矩阵覆盖 16:9 / 19.5:9 / 20:9 / 21:9 /
 *    4:3 / 3:2 / 方形 / 超宽 / 超高 / 2400×1080 等。
 */

const T = {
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
  seatPlateW: 156,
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
  calloutH: 96,
  badgeW: 36,
  badgeH: 18,
  badgeOverhangRight: 8,
  badgeOverhangTop: 6,
  badgeOverhangBottom: 4,
  displayCap: 20,
  visibleCap: 19,
  // 响应式最大拉伸上限（设计画布 px；用户 2026-12-14 确认 1800×1100）
  maxDesignW: 1800,
  maxDesignH: 1100,
  // UI 修复片：HUD 物理下限（stage scale 小于 1 时按 hud 放大关键 HUD/控件）
  sideBadgeW: 20,
  hudMax: 1.4,
};

const BW = 1334;
const BH = 750;
const CAP_W = T.maxDesignW;
const CAP_H = T.maxDesignH;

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
const near = (a, b, eps = 0.02) => Math.abs(a - b) <= eps;

function normalizeSeat(raw) {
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

/**
 * 在固定设计画布（frame）FW×FH 上排版；FW∈[1334,1800]、FH∈[750,1100]。
 * 所有形状/尺寸 token 不变，仅锚点随 FW/FH 弹性分配。
 */
function layoutFrame(FW, FH, state, hud = 1) {
  const rawHud = clamp(Number(hud) || 1, 1, T.hudMax);
  // 窄帧二次封顶：保证 14 张含摸牌位时 discard.left ≥ hand.right + 8。
  const maxHandHalf =
    (14 * T.handTileW + 13 * T.tileGap + (T.drawnGap - T.tileGap)) / 2;
  const hudByWidth = clamp(
    (FW / 2 - maxHandHalf - 8 - T.outer) / T.discardW,
    1,
    T.hudMax,
  );
  const hudScale = Math.min(rawHud, hudByWidth);
  const gapT = T.tileGap;
  const outer = T.outer;
  const bar = T.bar;
  const seats = {
    self: normalizeSeat(state?.self),
    top: normalizeSeat(state?.top),
    left: normalizeSeat(state?.left),
    right: normalizeSeat(state?.right),
  };
  const rawTing = Number(state?.tingCount ?? state?.ting ?? 0);
  const tingCount = Number.isFinite(rawTing) ? Math.max(0, Math.floor(rawTing)) : 0;
  const checks = [];

  // —— 垂直弹性参数 ——
  // 底线栈贴底（手牌/副露/听牌带/自家座位牌/出牌槽）；顶部组贴顶；中央环在剩余区居中；
  // 左右扇区纵向跟随中央环中心（+dy）。
  const dy = (FH - BH) / 2; // 0..175
  const handTop = FH - outer - T.handH; // 630+δ
  const handBottom = handTop + T.handH; // 738+δ = FH-12
  const bandTop = handTop - T.tingPadBelow - T.tingH; // 580+δ = FH-170
  const bandBottom = bandTop + T.tingH; // 625+δ = FH-125
  const riverH = T.riverH;
  const topRiverH = T.topRiverRows * riverH + (T.topRiverRows - 1) * gapT; // 114
  const hubSize = T.hubSize;
  // 中央环绕点：基点 353（16:9）+ 上下弹性余量的一半；等价于可用 cy 区间 [353, H-397] 的中点。
  const hubCy = 353 + dy; // 353..528
  const hubCx = FW / 2;
  const topRiverTop = hubCy - 223; // 130+δ/2（hubCy - 80 - 29 - 114）
  const topRiverBottom = topRiverTop + topRiverH;
  const ownRiverTop = hubCy + 109; // 462+δ/2（hubCy + 80 + 29）
  const ownRiverBottom = ownRiverTop + topRiverH; // 576+δ/2
  const hubRect = rect(hubCx - hubSize / 2, hubCy - hubSize / 2, hubSize, hubSize);
  const hub = { rect: hubRect, ...hubRect, cx: hubCx, cy: hubCy, r: hubSize / 2, compact: hubSize < 180 };

  // —— 牌河固定环（尺寸/间距恒定，整体平移 + 水平/垂直居中）——
  const topRiverW = T.topRiverCols * T.riverW + (T.topRiverCols - 1) * gapT; // 389.68
  const topRiverLeft = hubCx - topRiverW / 2;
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

  const sideRiverTileW = T.riverH;
  const sideRiverTileH = T.riverW;
  const sideRiverW = T.sideRiverCols * sideRiverTileW + (T.sideRiverCols - 1) * gapT; // 230
  const sideRiverH = T.sideRiverRows * sideRiverTileH + (T.sideRiverRows - 1) * gapT; // 193.84
  const leftRiverLeft = hubRect.left - T.hubGapSide - sideRiverW; // cx-322
  const rightRiverLeft = hubRect.left + hubSize + T.hubGapSide; // cx+92
  const sideRiverTop = hubCy - sideRiverH / 2; // 256.08+δ/2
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

  // —— 座位牌（统一 124×48 × hudScale）：左右贴安全边；上家贴顶+右；自家贴底/左 ——
  const seatW = T.seatPlateW * hudScale;
  const seatH = T.seatPlateH * hudScale;
  const topPlate = rect(FW - outer - seatW, T.topPlateTop, seatW, seatH); // 76 固定贴顶
  const leftPlate = rect(outer, T.sidePlateTop + dy, seatW, seatH); // 260+dy
  const rightPlate = rect(FW - outer - seatW, T.sidePlateTop + dy, seatW, seatH);
  const selfPlateTop = handTop - 14 - seatH; // FH-182-14*(hud-1)
  const selfPlate = rect(outer, selfPlateTop, seatW, seatH);

  // —— 角标浮标（相对自己座位牌贴角；随座位牌移动）：缺右上 / 状态右下 / 庄左上 / 托左下 ——
  const badgeW = T.badgeW * hudScale;
  const badgeH = T.badgeH * hudScale;
  const sideBadgeW = T.sideBadgeW * hudScale;
  const badgeX = (plate) => plate.left + plate.width - badgeW + T.badgeOverhangRight;
  const badgeTopY = (plate) => plate.top - T.badgeOverhangTop;
  const badgeBottomY = (plate) => plate.top + plate.height + T.badgeOverhangBottom - badgeH;
  const cornerBadges = Object.fromEntries(
    [
      ['top', topPlate],
      ['left', leftPlate],
      ['right', rightPlate],
      ['self', selfPlate],
    ].map(([side, plate]) => [
      side,
      {
        lack: rect(badgeX(plate), badgeTopY(plate), badgeW, badgeH),
        status: rect(badgeX(plate), badgeBottomY(plate), badgeW, badgeH),
        dealer: rect(
          plate.left - 4,
          plate.top - T.badgeOverhangTop,
          sideBadgeW,
          badgeH,
        ),
        trustee: rect(
          plate.left - 4,
          plate.top + plate.height + T.badgeOverhangBottom - badgeH,
          sideBadgeW,
          badgeH,
        ),
      },
    ]),
  );
  const plateKeyOf = { top: 'topPlate', left: 'leftPlate', right: 'rightPlate', self: 'selfPlate' };

  // —— 左右家：牌背列（实际张数）+ 副露 lane（固定 0.65）；纵向跟随中央环（+dy） ——
  const sideBackW = T.sideBackW;
  const sideBackTop = T.sideBackTop + dy; // 128+dy
  const sideBackLeft = outer + seatW + 44; // 180（hud=1 基准；随座位牌宽度右移）
  const sideBackRight = FW - outer - seatW - 44 - sideBackW; // FW-210.34
  const sideBackPitch = clamp(
    (handTop - 8 - sideBackTop - T.sideBackH) / 13,
    T.sideBackPitchMin,
    T.sideBackPitchMax,
  ); // 恒 22（H≥750 时分子只会更大）
  const sideBackHeight = (count) => (count - 1) * sideBackPitch + T.sideBackH;
  const leftBacks = rect(sideBackLeft, sideBackTop, sideBackW, sideBackHeight(seats.left.handCount));
  const rightBacks = rect(sideBackRight, sideBackTop, sideBackW, sideBackHeight(seats.right.handCount));

  const sideMeldTileW = T.sideMeldVisualW * T.sideMeldScale; // 36.4
  const sideMeldTileH = T.sideMeldVisualH * T.sideMeldScale; // 29.71
  function sideMeldBox(sizes, x) {
    if (sizes.length === 0) return rect(0, 0, 0, 0);
    const groupH = (n) => (n > 0 ? n * sideMeldTileH - (n - 1) * T.sideMeldOverlap : 0);
    const h = sizes.reduce((sum, n) => sum + groupH(n), 0) + (sizes.length - 1) * T.sideMeldGroupGap;
    return rect(x, sideBackTop, sideMeldTileW + 4, h);
  }
  const leftMeldX = sideBackLeft + sideBackW + 4; // hud=1 基准 214.34
  const leftMelds = sideMeldBox(seats.left.meldSizes, leftMeldX);
  const rightMelds = sideMeldBox(
    seats.right.meldSizes,
    FW - leftMeldX - (sideMeldTileW + 4),
  );

  // —— 顶部：牌背（实际张数）+ 副露同排居中成组；贴顶 ——
  const topBacksW = seats.top.handCount * T.topBackW + (seats.top.handCount - 1) * gapT;
  const topMeldW = meldContentW(seats.top.meldSizes, T.topBackW, T.topMeldOverlap, T.topMeldGroupGap);
  const topGroupW = topBacksW + (topMeldW > 0 ? T.topMeldGapFromBacks + topMeldW : 0);
  const topGroupLeft = hubCx - topGroupW / 2;
  const topBacks = rect(topGroupLeft, T.topBandTop, topBacksW, T.topBackH);
  const topMeld = topMeldW
    ? rect(topGroupLeft + topBacksW + T.topMeldGapFromBacks, T.topBandTop, topMeldW, T.topBackH)
    : rect(0, 0, 0, 0);
  const topGroupRight = topGroupLeft + topGroupW;

  // —— 自家手牌 + 副露（实际张数 + 独立 drawnSlot 成组居中）；贴底 ——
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
  const selfGroupRight = selfGroupLeft + selfGroupW;

  // —— 听牌带（贴底，手牌上方；固定带高 45）——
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

  // —— 决策带：水平居中；下沿贴自家河下沿（随中央环）——
  const prompt = rect(hubCx - T.promptW / 2, ownRiverBottom - T.promptH, T.promptW, T.promptH);

  // —— 出牌按钮 + 自家回合 胡/杠 竖排槽；贴底 + 贴右安全边（随 hudScale 放大）——
  const actionW = T.discardW * hudScale;
  const actionH = T.discardH * hudScale;
  const actionStep = T.playSlotGap + actionH;
  const discard = rect(FW - outer - actionW, handBottom - 16 - actionH, actionW, actionH);
  const playSlot1 = rect(discard.left, discard.top - actionStep, actionW, actionH);
  const playSlot2 = rect(discard.left, playSlot1.top - actionStep, actionW, actionH);

  // —— 四家事件/胡提示槽（槽尺寸固定 152×88；内容由 CSS 软提升）——
  const calloutW = T.calloutW;
  const calloutH = T.calloutH;
  const callouts = {
    top: rect(FW - outer - 8 - calloutW, T.topPlateTop + seatH + 8, calloutW, calloutH),
    left: rect(
      outer + 4,
      T.sidePlateTop + dy - 10 - calloutH, // 底=牌顶-10：给左上角标（上溢6）留 4 间隙
      calloutW,
      calloutH,
    ),
    right: rect(FW - outer - 8 - calloutW, T.sidePlateTop + dy + seatH + 8, calloutW, calloutH),
    self: rect(outer + 4, selfPlateTop - 12 - calloutH, calloutW, calloutH),
  };
  const bannerAnchors = {
    top: { x: callouts.top.left + calloutW / 2, y: callouts.top.top + calloutH / 2 },
    left: { x: callouts.left.left + calloutW / 2, y: callouts.left.top + calloutH / 2 },
    right: { x: callouts.right.left + calloutW / 2, y: callouts.right.top + calloutH / 2 },
    self: { x: callouts.self.left + calloutW / 2, y: callouts.self.top + calloutH / 2 },
  };

  const rects = {
    bar: rect(0, 0, FW, bar),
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

  // —— 机械检查（v21 同口径 + 响应式锚点检查）——
  for (const [name, r] of Object.entries(rects)) {
    if (r.width > 0 && r.height > 0 && !inside(r, FW, FH)) checks.push(`${name} 画布越界`);
  }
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
  for (const [side, pair] of Object.entries(cornerBadges)) {
    const slots = Object.keys(pair);
    for (let i = 0; i < slots.length; i += 1) {
      for (let j = i + 1; j < slots.length; j += 1) {
        if (hit(pair[slots[i]], pair[slots[j]])) {
          checks.push(`cornerBadge ${side} ${slots[i]}/${slots[j]} 互相相交`);
        }
      }
    }
    for (const [slot, badge] of Object.entries(pair)) {
      if (!inside(badge, FW, FH)) checks.push(`cornerBadge ${side}.${slot} 画布越界`);
      for (const name of solidNames) {
        if (name === plateKeyOf[side]) continue;
        if (hit(badge, rects[name])) checks.push(`cornerBadge ${side}.${slot}×${name} 相交`);
      }
    }
  }
  if (topPlate.left < topGroupRight + 4 - 0.01) checks.push('topPlate×topGroup 过近');
  if (discard.left < right(hand) + 8 - 0.01) checks.push('discard 与手牌间隙不足 8');

  // —— 响应式锚点检查（防回归：贴边 / 居中 / 限位）——
  if (!near(leftPlate.left, outer)) checks.push('leftPlate 未贴左');
  if (!near(right(rightPlate), FW - outer)) checks.push('rightPlate 未贴右');
  if (!near(selfPlate.left, outer)) checks.push('selfPlate 未贴左');
  if (!near(right(topPlate), FW - outer)) checks.push('topPlate 未贴右');
  if (!near(right(callouts.top), FW - outer - 8)) checks.push('calloutTop 未贴右');
  if (!near(callouts.left.left, outer + 4)) checks.push('calloutLeft 未贴左');
  if (!near(right(callouts.right), FW - outer - 8)) checks.push('calloutRight 未贴右');
  if (!near(callouts.self.left, outer + 4)) checks.push('calloutSelf 未贴左');
  if (leftMelds.width > 0 && !near(leftMelds.left, leftMeldX)) checks.push('leftMelds 未贴左列');
  if (rightMelds.width > 0 && !near(right(rightMelds), FW - leftMeldX)) {
    checks.push('rightMelds 未贴右列');
  }
  if (!near(leftBacks.left, outer + seatW + 44)) checks.push('leftBacks 未贴左列');
  if (!near(right(rightBacks), FW - (outer + seatW + 44))) checks.push('rightBacks 未贴右列');
  if (!near(right(discard), FW - outer)) checks.push('discard 未贴右');
  if (!near(right(playSlot1), FW - outer) || !near(right(playSlot2), FW - outer)) {
    checks.push('playSlots 未贴右');
  }
  if (!near(topBacks.top, T.topBandTop)) checks.push('topBacks 未贴顶');
  if (!near(topPlate.top, T.topPlateTop)) checks.push('topPlate 未贴顶');
  if (!near(callouts.top.top, T.topPlateTop + seatH + 8)) checks.push('calloutTop 未贴顶');
  if (!near(bottom(hand), FH - outer)) checks.push('hand 未贴底');
  if (!near(bottom(selfPlate), handTop - 14)) checks.push('selfPlate 未贴底组');
  if (!near(bottom(callouts.self), selfPlateTop - 12)) checks.push('calloutSelf 未贴底组');
  if (!near(bottom(discard), handBottom - 16)) checks.push('discard 未贴底组');
  if (!near(ting.bandTop, handTop - T.tingPadBelow - T.tingH)) checks.push('听牌带未贴手牌上');
  if (selfMeld.width > 0 && !near(bottom(selfMeld), bottom(hand))) checks.push('selfMeld 未与手牌同底');

  // 居中检查
  if (!near(hubRect.left + hubSize / 2, FW / 2)) checks.push('hub 未水平居中');
  if (!near(topRiverRect.left + topRiverRect.width / 2, FW / 2)) checks.push('topRiver 未水平居中');
  if (!near(ownRiverRect.left + ownRiverRect.width / 2, FW / 2)) checks.push('ownRiver 未水平居中');
  if (!near(prompt.left + T.promptW / 2, FW / 2)) checks.push('prompt 未水平居中');
  if (!near((selfGroupLeft + selfGroupRight) / 2, FW / 2)) checks.push('selfGroup 未水平居中');
  if (!near((topGroupLeft + topGroupRight) / 2, FW / 2)) checks.push('topGroup 未水平居中');
  if (!near(hubCy, (bottom(topRiverRect) + ownRiverTop) / 2)) checks.push('hub 未在上下河之间居中');
  if (!near(hubRect.left - right(leftRiverRect), T.hubGapSide)) checks.push('左河距中心盘非固定 12');
  if (!near(leftRiverRect.width, sideRiverW)) checks.push('左河宽异常');
  if (!near(rightRiverRect.left - right(hubRect), T.hubGapSide)) checks.push('右河距中心盘非固定 12');
  if (!near(bottom(topRiverRect) + 29, hubRect.top)) checks.push('上河距中心盘非固定 29');
  if (!near(ownRiverRect.top - bottom(hubRect), 29)) checks.push('下河距中心盘非固定 29');
  if (!near(leftPlate.top, T.sidePlateTop + dy)) checks.push('leftPlate 未随中线弹性');
  if (!near(rightPlate.top, T.sidePlateTop + dy)) checks.push('rightPlate 未随中线弹性');
  if (!near(sideBackTop, T.sideBackTop + dy)) checks.push('sideBackTop 未随中线弹性');
  if (!near(rightBacks.top, T.sideBackTop + dy)) checks.push('rightBacks 未随中线弹性');
  if (leftMelds.width > 0 && !near(leftMelds.top, T.sideBackTop + dy)) {
    checks.push('leftMelds 未随中线弹性');
  }
  if (rightMelds.width > 0 && !near(rightMelds.top, T.sideBackTop + dy)) {
    checks.push('rightMelds 未随中线弹性');
  }
  if (!near(callouts.left.top, T.sidePlateTop + dy - 10 - calloutH)) checks.push('calloutLeft 未随中线弹性');
  if (!near(callouts.right.top, T.sidePlateTop + dy + seatH + 8)) checks.push('calloutRight 未随中线弹性');
  if (!near(sideBackPitch, 22)) checks.push('sideBackPitch 非 22');
  if (!near(playSlot1.left, discard.left) || !near(playSlot2.left, discard.left)) checks.push('playSlots x 未对齐 discard');
  if (!near(playSlot1.top, discard.top - actionStep) || !near(playSlot2.top, discard.top - 2 * actionStep)) {
    checks.push('playSlots 未随 discard 上移');
  }
  if (topMeld.width > 0 && !near(topMeld.top, T.topBandTop)) checks.push('topMeld 未贴顶');
  if (!near(ting.band.left, FW / 2 - 160) || !near(ting.band.top, bandTop) || !near(ting.band.width, 320) || !near(ting.band.height, T.tingH)) {
    checks.push('ting.band 位置/尺寸异常');
  }
  for (const [side, anchor] of Object.entries(bannerAnchors)) {
    const c = callouts[side];
    if (!near(anchor.x, c.left + c.width / 2) || !near(anchor.y, c.top + c.height / 2)) {
      checks.push(`bannerAnchors.${side} 非 callout 中心`);
    }
  }
  if (!near(leftRiverRect.left + rightRiverRect.left + sideRiverW, FW)) {
    checks.push('左右河未关于 cx 对称');
  }
  if (!near(rects.bar.left, 0) || !near(rects.bar.top, 0) || !near(rects.bar.width, FW) || !near(rects.bar.height, T.bar)) {
    checks.push('frame bar 非全宽/高 64');
  }
  if (ownRiverRect.left !== topRiverRect.left || !near(ownRiverRect.width, topRiverRect.width)) {
    checks.push('上下河未同列对齐');
  }
  // 牌河与听牌带/副露解耦：河 y 不随听牌/副露/张数变化（由同一公式保证；这里校验常量距）
  if (!near(ownRiverRect.top - topRiverRect.top, 332)) checks.push('上下河间距非常量');

  return {
    hud: hudScale,
    frameW: FW,
    frameH: FH,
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
      topGroup: `${topGroupLeft.toFixed(1)}..${topGroupRight.toFixed(1)}`,
      rivers: `top=${topRiverMeta.windowCount}+${topRiverMeta.badgeCount} own=${ownRiverMeta.windowCount}+${ownRiverMeta.badgeCount} L=${leftRiverMeta.windowCount}+${leftRiverMeta.badgeCount} R=${rightRiverMeta.windowCount}+${rightRiverMeta.badgeCount}`,
      ting: tingCols ? `${tingRect.left.toFixed(1)},${tingRect.top.toFixed(1)} ${tingRect.width.toFixed(1)}×${tingRect.height.toFixed(1)}` : '0',
    },
  };
}

/**
 * 统一入口：W×H 为舞台画布（可为无安全区的物理视口或生产设计画布）。
 * 不变量：u = min(W/1334, H/750) 后 Wd=W/u、Hd=H/u 必有 Wd=1334 或 Hd=750 至少一边成立
 * （公共入口不会同时得到 Wd>1334 且 Hd>750）；因此 frame 只落在
 * {FW=1334, FH∈[750,1100]} ∪ {FW∈[1334,1800], FH=750}。
 *  - 设计画布超过 cap 后按 1800×1100 中对应维度封顶并居中（ox/oy 绒面缓冲）；
 *  - 除 rects.bar（页面层全宽，输出恒 (0,0,W,64u)）外，全部输出 = (offset + design) * u；
 *  - 输出阶段对 rects 及嵌套输出（cornerBadges/badgeRect/bannerAnchors/ting.band）做越界检查。
 */
function layout(W, H, state, hud = 1) {
  const w = Number.isFinite(W) && W > 0 ? W : BW;
  const h = Number.isFinite(H) && H > 0 ? H : BH;
  let u = Math.min(w / BW, h / BH);
  // 浮点护栏：layoutMetrics 的分数视口可能给出 1334.0000000000002 级误差，u≈1 时钳回 1。
  if (Math.abs(u - 1) <= 1e-9) u = 1;
  const hudScale = clamp(Number(hud) || 1, 1, T.hudMax);
  const dw = w / u;
  const dh = h / u;
  const frameW = Math.min(dw, CAP_W);
  const frameH = Math.min(dh, CAP_H);
  const ox = (dw - frameW) / 2;
  const oy = (dh - frameH) / 2;
  const frame = layoutFrame(frameW, frameH, state, hudScale);

  const tr = (r) => ({
    left: round2((ox + r.left) * u),
    top: round2((oy + r.top) * u),
    width: round2(r.width * u),
    height: round2(r.height * u),
  });
  const len = (v) => round2(v * u);
  const px = (x) => round2((ox + x) * u);
  const py = (y) => round2((oy + y) * u);
  const point = (p) => ({ x: px(p.x), y: py(p.y) });

  const rects = Object.fromEntries(Object.entries(frame.rects).map(([k, v]) => [k, tr(v)]));
  // 顶栏是页面层全宽：唯一不走 (ox+x)*u 的字段，始终铺满输入画布且贴顶。
  rects.bar = { left: 0, top: 0, width: round2(w), height: round2(T.bar * u) };

  const trRiver = (rv) => ({
    ...rv,
    rect: tr(rv.rect),
    tileW: len(rv.tileW),
    tileH: len(rv.tileH),
    gap: len(rv.gap),
    badgeRect: rv.badgeRect ? tr(rv.badgeRect) : null,
  });
  const trMeld = (m) => ({
    ...m,
    rect: tr(m.rect),
    tileW: len(m.tileW),
    tileH: len(m.tileH),
    overlap: len(m.overlap),
    groupGap: len(m.groupGap),
  });

  const hubRect = tr(frame.hub.rect);
  const hub = {
    rect: hubRect,
    ...hubRect,
    cx: px(frame.hub.cx),
    cy: py(frame.hub.cy),
    r: len(frame.hub.r),
    compact: frame.hub.compact,
  };

  const trRectMap = (m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, tr(v)]));
  const cornerBadges = Object.fromEntries(
    Object.entries(frame.cornerBadges).map(([k, v]) => [
      k,
      Object.fromEntries(Object.entries(v).map(([slot, r]) => [slot, tr(r)])),
    ]),
  );
  const rivers = Object.fromEntries(Object.entries(frame.rivers).map(([k, v]) => [k, trRiver(v)]));
  const seatPlates = trRectMap(frame.seatPlates);
  const callouts = trRectMap(frame.callouts);
  const bannerAnchors = Object.fromEntries(
    Object.entries(frame.bannerAnchors).map(([k, v]) => [k, point(v)]),
  );
  const ting = {
    ...frame.ting,
    rect: tr(frame.ting.rect),
    tileW: len(frame.ting.tileW),
    tileH: len(frame.ting.tileH),
    gap: len(frame.ting.gap),
    band: tr(frame.ting.band),
    bandTop: py(frame.ting.bandTop),
    bandBottom: py(frame.ting.bandBottom),
  };
  const backs = {
    top: { ...frame.backs.top, rect: tr(frame.backs.top.rect), tileW: len(frame.backs.top.tileW), tileH: len(frame.backs.top.tileH), gap: len(frame.backs.top.gap) },
    left: { ...frame.backs.left, rect: tr(frame.backs.left.rect), tileW: len(frame.backs.left.tileW), tileH: len(frame.backs.left.tileH), pitch: len(frame.backs.left.pitch) },
    right: { ...frame.backs.right, rect: tr(frame.backs.right.rect), tileW: len(frame.backs.right.tileW), tileH: len(frame.backs.right.tileH), pitch: len(frame.backs.right.pitch) },
  };
  const melds = Object.fromEntries(Object.entries(frame.melds).map(([k, v]) => [k, trMeld(v)]));
  const hand = {
    ...frame.hand,
    rect: tr(frame.hand.rect),
    tileW: len(frame.hand.tileW),
    tileH: len(frame.hand.tileH),
    gap: len(frame.hand.gap),
    drawnGap: len(frame.hand.drawnGap),
    meldGap: len(frame.hand.meldGap),
    lift: len(frame.hand.lift),
  };
  const prompt = tr(frame.prompt);
  const discard = tr(frame.discard);
  const playSlots = { first: tr(frame.playSlots.first), second: tr(frame.playSlots.second) };

  const checks = [...frame.checks];
  for (const [name, r] of Object.entries(rects)) {
    if (r.width > 0 && r.height > 0 && !inside(r, w, h)) checks.push(`${name} 画布越界`);
  }
  for (const [side, pair] of Object.entries(cornerBadges)) {
    for (const [slot, badge] of Object.entries(pair)) {
      if (!inside(badge, w, h)) checks.push(`cornerBadge ${side}.${slot} 画布越界`);
    }
  }
  for (const [name, rv] of Object.entries(rivers)) {
    if (rv.badgeRect && !inside(rv.badgeRect, w, h)) checks.push(`${name}.badgeRect 画布越界`);
  }
  for (const [side, a] of Object.entries(bannerAnchors)) {
    if (a.x < -0.01 || a.y < -0.01 || a.x > w + 0.01 || a.y > h + 0.01) {
      checks.push(`bannerAnchors.${side} 画布越界`);
    }
  }
  if (!inside(ting.band, w, h)) checks.push('ting.band 画布越界');
  if (!near(rects.bar.left, 0) || !near(rects.bar.top, 0) || !near(rects.bar.width, round2(w)) || !near(rects.bar.height, round2(T.bar * u))) {
    checks.push('bar 输出非全宽/64u');
  }

  return {
    u,
    hud: frame.hud,
    offsetX: ox * u,
    offsetY: oy * u,
    designW: dw,
    designH: dh,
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
    discard,
    playSlots,
    callouts,
    bannerAnchors,
    checks,
  };
}

const CANVASES = [
  // 16:9 基准 / 缩放（精确冻结仅 1334:750 比例；物理 16:9 经 layoutMetrics 为 1334×750.375）
  [1334, 750, '16:9 base (1334:750)'],
  [2668, 1500, '16:9 base ×2'],
  [1280, 720, '16:9 physical 720p'],
  [1334, 750.375, '16:9 layoutMetrics design'],
  [2400, 1350, '16:9 physical 2400×1350'],
  // 宽屏手机（设计画布 / 物理视口）
  [1500, 750, '18:9 design'],
  [1623.076923, 750, '19.5:9 design (layoutMetrics)'],
  [1666.666667, 750, '20:9 design'],
  [1750, 750, '21:9 design'],
  [1778, 750, '18.7:9 design'],
  [844, 390, '19.5:9 physical'],
  [2400, 1080, '20:9 physical 2400×1080'],
  [1280, 590, '2.17:1 physical'],
  // 高屏 / 平板
  [1334, 833, '16:10 design'],
  [1334, 889.33, '3:2 design'],
  [1334, 1000, '4:3-ish design'],
  [1334, 1000.5, '4:3 exact design'],
  [1024, 768, '4:3 physical'],
  [1500, 1000, '3:2 physical'],
  // 边界 / 极限 / 超限（cap 1800×1100；公共入口一端恒为 1334/750）
  [1800, 750, 'W cap boundary design'],
  [1334, 1100, 'H cap boundary design'],
  [1334, 1334, '1:1 square (H cap)'],
  [3000, 750, '32:9 ultra-wide (W cap)'],
  [1334, 1600, 'ultra-tall (H cap)'],
  [4000, 1500, 'ultra-wide physical (cap)'],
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
  /** 对手 14 张牌背（实际张数上界）覆盖。 */
  fourteenBacks: {
    top: exactSeat(0, [], 14),
    left: exactSeat(0, [], 14),
    right: exactSeat(0, [], 14),
    self: exactSeat(0, [], 13),
    tingCount: 0,
  },
};

const HUD_VIEWPORTS = [
  [844, 390, '19.5:9 physical 844×390'],
  [1280, 590, '2.17:1 physical 1280×590'],
  [1024, 768, '4:3 physical 1024×768'],
  [1334, 750, '16:9 base 1334×750'],
  [1280, 720, '16:9 physical 1280×720'],
  [960, 540, '16:9 physical 960×540'],
  [800, 450, '16:9 small 800×450'],
  [640, 360, '16:9 tiny 640×360'],
  [900, 420, 'wide-ish 900×420'],
  [800, 480, '5:3 800×480'],
  [800, 600, '4:3 800×600'],
  [960, 720, '4:3 960×720'],
  [1000, 1000, '1:1 1000×1000'],
  [1500, 1000, '3:2 1500×1000'],
  [1920, 1080, '16:9 1920×1080'],
  [2400, 1080, '20:9 2400×1080'],
];

function hudForViewport(w, h) {
  const k = Math.min(w / BW, h / BH);
  if (!Number.isFinite(k) || k <= 0) return 1;
  return Math.min(T.hudMax, Math.max(1, 1 / k));
}

export { T as TOKENS_V21, layout, layoutFrame, states, CANVASES, HUD_VIEWPORTS, hudForViewport };

if (typeof process !== 'undefined' && !process.env.MJ_UI_FIXES_QUIET && typeof window === 'undefined') {
  let failures = 0;
  let baseTotal = 0;
  let hudTotal = 0;
  for (const [W, H, label] of CANVASES) {
    for (const [name, state] of Object.entries(states)) {
      baseTotal += 1;
      const r = layout(W, H, state, 1);
      const ok = r.checks.length === 0;
      if (!ok) failures += 1;
      if (!ok || name === 'normal' || name === 'overlayWorst') {
        const hubKey = `${r.hub.rect.left.toFixed(1)},${r.hub.rect.top.toFixed(1)} ${r.hub.width.toFixed(0)}`;
        const handKey = `${r.hand.rect.left.toFixed(1)}..${(r.hand.rect.left + r.hand.rect.width).toFixed(1)} n=${r.hand.count}${r.hand.drawnSlot ? 'd' : ''}`;
        console.log(
          `${ok ? '✅' : '❌'} ${label.padEnd(30)} ${String(W).padStart(9)}x${String(H).padEnd(6)} ${name.padEnd(16)} u=${r.u.toFixed(3)} hud=${r.hud.toFixed(2)} frame=${r.frameW.toFixed(1)}x${r.frameH.toFixed(1)} off=${r.offsetX.toFixed(1)},${r.offsetY.toFixed(1)} hub=${hubKey} hand=${handKey}`,
        );
      }
      for (const c of r.checks) console.log(`    - ${c}`);
    }
  }
  for (const [W, H, label] of HUD_VIEWPORTS) {
    const requestedHud = hudForViewport(W, H);
    for (const [name, state] of Object.entries(states)) {
      hudTotal += 1;
      const r = layout(W, H, state, requestedHud);
      const ok = r.checks.length === 0;
      if (!ok) failures += 1;
      if (!ok || name === 'normal' || name === 'overlayWorst' || name === 'mid') {
        console.log(
          `${ok ? '✅' : '❌'} ${label.padEnd(30)} ${String(W).padStart(9)}x${String(H).padEnd(6)} ${name.padEnd(16)} u=${r.u.toFixed(3)} hud=${r.hud.toFixed(3)} frame=${r.frameW.toFixed(1)}x${r.frameH.toFixed(1)} plate=${r.seatPlates.left.width.toFixed(1)}x${r.seatPlates.left.height.toFixed(1)} discard=${r.discard.width.toFixed(1)}x${r.discard.height.toFixed(1)}`,
        );
      }
      for (const c of r.checks) console.log(`    - ${c}`);
    }
  }
  console.log(
    `\n${failures === 0 ? `ALL GREEN (${baseTotal} base + ${hudTotal} hud = ${baseTotal + hudTotal} cases)` : `${failures}/${baseTotal + hudTotal} FAILURES`}`,
  );
  process.exit(failures === 0 ? 0 : 1);
}
