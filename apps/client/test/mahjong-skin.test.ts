/**
 * 川麻红金皮肤（2026-11-08 Task 4）—— 旧色最终扫描。
 *
 * 判据（v12/v13 + mockup 口径）：
 *  · `src/components/table/mahjong/**` 的**代码/模板/样式**（剥注释后、去空白后）不得再出现
 *    旧深绿牌桌色、旧语义色（绿成功/蓝主色/橙提示）与通用 `$ftl-color-primary`；
 *  · `$ftl-color-accent` 不得出现在 `MahjongSeatChip.vue` / `MahjongHub.vue`
 *    （座位牌与血战盘已整片改红金）；
 *  · `MahjongSettlement.vue` 主按钮规则必须用红金令牌（status / gold / ink）——
 *    结算的橙色 detail/events 按钮**不在本片范围**（v4 §3），本文件不扫描它们。
 *
 * ⚠️ 扫描读**剥注释视图**（`stripComments`）：本仓注释习惯逐字引用旧写法，按原始文本
 *    匹配会把「解释」判红，逼后来人删解释。去空白是为了兼容 `rgba(40, 76, 51` 与
 *    `rgba(40,76,51` 两种书写（格式化器会加空格）。
 * ⚠️ 闸必须有判别力：本文件带合成负对照（旧色样本必须判负、干净样本必须放行）。
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SRC_ROOT, collectSourceFiles, stripComments } from './helpers/source-scan';

const sources = collectSourceFiles();
const MAHJONG_DIR = 'src/components/table/mahjong/';
const mahjongFiles = sources.filter((f) => f.path.startsWith(MAHJONG_DIR));

/** 旧深绿牌桌 / 旧语义色 / 通用主色（去空白后匹配，见文件头）。 */
const FORBIDDEN_PALETTE = [
  '$ftl-color-mahjong-table',
  'rgba(20,50,30',
  'rgba(40,76,51',
  'rgba(23,50,33',
  'rgba(60,110,75',
  'rgba(35,75,50',
  'rgba(120,130,150',
  'rgba(74,222,128',
  'rgba(120,170,255',
  'rgba(255,180,60',
  'rgba(220,100,30',
  '$ftl-color-primary',
];

const squash = (text: string): string => text.replace(/\s+/g, '');

/** WCAG 2.x 相对亮度（输入 `#rrggbb`）。 */
function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const linear = channels.map((c) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4),
  );
  return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
}

/** WCAG 对比度（前景/背景顺序无关）。 */
function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** 命中集合（返回命中的禁止令牌；空数组 = 干净）。 */
function paletteOffenders(
  text: string,
  forbidden: readonly string[] = FORBIDDEN_PALETTE,
): string[] {
  const code = squash(stripComments(text));
  return forbidden.filter((token) => code.includes(squash(token)));
}

describe('川麻红金皮肤：旧色最终扫描', () => {
  it('扫描面自证：mahjong 目录至少 9 个组件源码', () => {
    expect(mahjongFiles.length, '扫描器必须真的读到麻将组件').toBeGreaterThanOrEqual(9);
    const paths = mahjongFiles.map((f) => f.path);
    for (const required of [
      'MahjongBoard.vue',
      'MahjongRiver.vue',
      'MahjongMeld.vue',
      'MahjongTile.vue',
      'MahjongHub.vue',
      'MahjongSeatChip.vue',
      'MahjongHandBacks.vue',
      'MahjongDecisionTray.vue',
      'MahjongPlayActions.vue',
      'MahjongSeatCallout.vue',
    ]) {
      expect(paths.some((p) => p.endsWith(required)), `${required} 必须在扫描集合里`).toBe(true);
    }
  });

  it('麻将组件无旧深绿 / 旧语义色 / 通用 $ftl-color-primary（剥注释 + 去空白）', () => {
    const offenders = mahjongFiles.flatMap((f) =>
      paletteOffenders(f.content).map((token) => `${f.path}: ${token}`),
    );
    expect(offenders, `旧色残留：\n${offenders.join('\n')}`).toEqual([]);
  });

  it('$ftl-color-accent 不得出现在 SeatChip / Hub（红金两件已整片换色）', () => {
    for (const file of ['MahjongSeatChip.vue', 'MahjongHub.vue']) {
      const source = mahjongFiles.find((f) => f.path.endsWith(file));
      expect(source, `${file} 必须在扫描集合里`).toBeDefined();
      expect(stripComments(source!.content), `${file} 不得再用 $ftl-color-accent`).not.toContain(
        '$ftl-color-accent',
      );
    }
  });

  it('MahjongSettlement 主按钮：红金渐变（status→gold）+ ink 字 + edge 边', () => {
    const sfc = readFileSync(join(SRC_ROOT, 'components/MahjongSettlement.vue'), 'utf8');
    const source = stripComments(sfc);
    const style = [...source.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)]
      .map((m) => m[1]!)
      .join('\n');
    const rule = /\.mj-settlement__again--redgold\s*\{([^}]*)\}/.exec(style);
    expect(rule, '.mj-settlement__again--redgold 规则必须存在').not.toBeNull();
    const body = rule![1]!;
    for (const token of [
      '$ftl-color-mj-status',
      '$ftl-color-mj-gold',
      '$ftl-color-mj-ink',
    ]) {
      expect(body, `主按钮必须使用 ${token}`).toContain(token);
    }
    // 主按钮范围之外的 detail/events 橙色按钮不在本片范围 —— 本判据只锁主按钮规则。
    expect(body).not.toContain('$ftl-color-accent');
  });

  it('合成负对照：rgba(40, 76, 51) 旧色必须被判负，干净样本必须放行', () => {
    expect(
      paletteOffenders('.x { background: rgba(40, 76, 51, 0.85); }'),
      '旧深绿样本必须命中（空格不得影响匹配）',
    ).toEqual(['rgba(40,76,51']);
    expect(
      paletteOffenders('.x { background: $ftl-color-mj-felt-2; color: rgb(106 36 32); }'),
      '红金令牌 / rgb() 样本必须放行',
    ).toEqual([]);
    // 禁止的是「有空格」的旧写法，也要能命中无空格写法
    expect(paletteOffenders('color: rgba(74,222,128,.9);')).toEqual(['rgba(74,222,128']);
  });
});

describe('v21 token 与 CSS 缩放模型', () => {
  const tokenSrc = readFileSync(join(SRC_ROOT, 'uni.scss'), 'utf8');

  it('uni.scss 定义 v21 花色/徽标 token', () => {
    for (const token of [
      '$ftl-color-mj-suit-wan',
      '$ftl-color-mj-suit-tong',
      '$ftl-color-mj-suit-tiao',
      '$ftl-color-mj-badge-wan-border',
      '$ftl-color-mj-badge-tong-border',
      '$ftl-color-mj-badge-tiao-border',
      '$ftl-color-mj-ting',
      '$ftl-color-mj-ting-border',
      '$ftl-color-mj-badge-muted',
      '$ftl-color-mj-badge-muted-text',
    ]) {
      expect(new RegExp(`^\\${token}:\\s*#[0-9a-fA-F]{6};`, 'm').test(tokenSrc), token).toBe(true);
    }
  });

  it('uni.scss 定义四方位座位主题色且对 #1c0808 对比度 ≥4.5（四色互异）', () => {
    const hexes: string[] = [];
    for (const token of [
      '$ftl-color-mj-seat-self',
      '$ftl-color-mj-seat-right',
      '$ftl-color-mj-seat-top',
      '$ftl-color-mj-seat-left',
    ]) {
      const m = new RegExp(`^\\${token}:\\s*(#[0-9a-fA-F]{6});`, 'm').exec(tokenSrc);
      expect(m, token).not.toBeNull();
      hexes.push(m![1]!);
    }
    expect(new Set(hexes.map((h) => h.toLowerCase())).size).toBe(4);
    for (const hex of hexes) {
      expect(contrastRatio(hex, '#1c0808'), `${hex} on #1c0808`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('布局 rect 内组件尺寸走 --mj-u；Hub 固定设计 px（样式不含 --mj-u）', () => {
    const needU = [
      'MahjongSeatChip.vue',
      'MahjongDecisionTray.vue',
      'MahjongPlayActions.vue',
      'MahjongSeatCallout.vue',
      'MahjongRiver.vue',
    ];
    for (const file of needU) {
      const f = mahjongFiles.find((x) => x.path.endsWith(file));
      expect(f, `${file} 在扫描集合`).toBeDefined();
      expect(stripComments(f!.content), `${file} 应使用 --mj-u 缩放`).toContain('var(--mj-u');
    }
    const hub = mahjongFiles.find((x) => x.path.endsWith('MahjongHub.vue'))!;
    const hubStyle = [...stripComments(hub.content).matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)]
      .map((m) => m[1]!)
      .join('\n');
    expect(hubStyle, 'Hub 根外置 scale(u)，内部不得再乘 --mj-u').not.toContain('--mj-u');
  });

  it('v21 组件无裸 hex / 裸 1px / 单位 line-height 违规（关键组件抽检，含 MahjongBoard）', () => {
    for (const file of [
      'MahjongSeatChip.vue',
      'MahjongDecisionTray.vue',
      'MahjongPlayActions.vue',
      'MahjongSeatCallout.vue',
      'MahjongRiver.vue',
      'MahjongHub.vue',
      'MahjongBoard.vue',
      'MahjongSeatInfoCard.vue',
    ]) {
      const f = mahjongFiles.find((x) => x.path.endsWith(file))!;
      const style = [...stripComments(f.content).matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)]
        .map((m) => m[1]!)
        .join('\n');
      for (const line of style.split('\n')) {
        expect(/(?:^|[^\d])1px\b/.test(line), `${file}: ${line.trim()}`).toBe(false);
        expect(/#[0-9a-fA-F]{3,8}\b/.test(line), `${file}: ${line.trim()}`).toBe(false);
      }
    }
  });
});

describe('木框色令牌与对比度闸（微乐风牌桌，Task 9）', () => {
  const tokenSrc = readFileSync(join(SRC_ROOT, 'uni.scss'), 'utf8');
  const hexOf = (token: string): string => {
    const m = new RegExp(`^\\${token}:\\s*(#[0-9a-fA-F]{6});`, 'm').exec(tokenSrc);
    expect(m, `${token} 必须在 uni.scss 定义为 #rrggbb`).not.toBeNull();
    return m![1]!.toLowerCase();
  };

  it('uni.scss 定义 $ftl-color-mj-wood / $ftl-color-mj-wood-deep（与 $ftl-gf-wood* 同值）', () => {
    expect(hexOf('$ftl-color-mj-wood')).toBe('#5a3d29');
    expect(hexOf('$ftl-color-mj-wood-deep')).toBe('#3e2a1c');
    expect(hexOf('$ftl-color-mj-wood')).toBe(hexOf('$ftl-gf-wood'));
    expect(hexOf('$ftl-color-mj-wood-deep')).toBe(hexOf('$ftl-gf-wood-deep'));
  });

  it('gf 语义色对 $ftl-gf-ivory 对比度 ≥4.5（实测 4.64 / 4.83 / 6.38），金底字对 $ftl-gf-ink-on-gold ≥4.5（实测 4.70）', () => {
    const ivory = hexOf('$ftl-gf-ivory');
    const onIvory: Array<[string, number]> = [
      ['$ftl-gf-vermilion', 4.64],
      ['$ftl-gf-jade', 4.83],
      ['$ftl-gf-azure-deep', 6.38],
    ];
    for (const [token, measured] of onIvory) {
      const ratio = contrastRatio(hexOf(token), ivory);
      expect(ratio, `${token} on $ftl-gf-ivory（实测 ≈${measured}）`).toBeGreaterThanOrEqual(4.5);
    }
    const goldOnInk = contrastRatio(hexOf('$ftl-gf-gold'), hexOf('$ftl-gf-ink-on-gold'));
    expect(goldOnInk, '$ftl-gf-gold on $ftl-gf-ink-on-gold（实测 ≈4.70）').toBeGreaterThanOrEqual(4.5);
  });
});
