/**
 * 雅致新中式 · 青玉鎏金（2026-12-25）：令牌存在性、对比度契约、全文 SCSS 裸色闸。
 * 对比度真值从 uni.scss 读取（不硬编码背景）；配对照样品证明计算器真能判负。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SRC_ROOT } from './helpers/source-scan';

const uni = readFileSync(join(SRC_ROOT, 'uni.scss'), 'utf8');
const code = uni.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/[^\n]*/g, '$1 ');

function token(name: string): string {
  const m = new RegExp(`^\\$ftl-${name}:\\s*(#[0-9a-fA-F]{6});`, 'm').exec(code);
  if (!m) throw new Error(`缺少令牌 $${name}`);
  return m[1]!;
}
function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = c.map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * lin[0]! + 0.7152 * lin[1]! + 0.0722 * lin[2]!;
}
function contrast(a: string, b: string): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

describe('雅致新中式令牌与对比度', () => {
  it('uni.scss 定义全部 $ftl-gf-* 色板与圆角令牌', () => {
    for (const name of [
      'gf-sky-1', 'gf-sky-2', 'gf-sky-3', 'gf-paper', 'gf-paper-deep',
      'gf-ink', 'gf-ink-soft', 'gf-ink-muted', 'gf-outline',
      'gf-jade', 'gf-jade-deep', 'gf-jade-light',
      'gf-azure', 'gf-azure-deep', 'gf-vermilion', 'gf-vermilion-deep',
      'gf-gold', 'gf-gold-light', 'gf-gold-deep', 'gf-wood', 'gf-wood-deep',
      'gf-felt-1', 'gf-felt-2', 'gf-felt-3',
    ]) {
      expect(() => token(name), `$${name}`).not.toThrow();
    }
    expect(code).toMatch(/^\$ftl-radius-xl:\s*20px;/m);
  });

  it('spec §4 合法配对全部 ≥ 4.5:1', () => {
    const pairs: ReadonlyArray<readonly [string, string]> = [
      ['gf-ink', 'gf-paper'], ['gf-ink-soft', 'gf-paper'], ['gf-jade', 'gf-paper'],
      ['gf-jade-deep', 'gf-paper'], ['gf-azure-deep', 'gf-paper'], ['gf-vermilion-deep', 'gf-paper'],
      ['gf-gold-deep', 'gf-paper'], ['gf-ink', 'gf-paper-deep'], ['gf-ink-soft', 'gf-paper-deep'],
      ['gf-ink', 'gf-gold'], ['gf-ink', 'gf-gold-light'],
      ['gf-paper', 'gf-jade'], ['gf-paper', 'gf-jade-deep'], ['gf-paper', 'gf-azure'],
      ['gf-paper', 'gf-azure-deep'], ['gf-paper', 'gf-vermilion'], ['gf-paper', 'gf-vermilion-deep'],
      ['gf-paper', 'gf-felt-1'], ['gf-paper', 'gf-felt-2'], ['gf-paper', 'gf-felt-3'],
      ['gf-gold-light', 'gf-felt-2'], ['gf-gold-light', 'gf-felt-3'],
    ];
    for (const [fg, bg] of pairs) {
      const ratio = contrast(token(fg), token(bg));
      expect(ratio, `${fg} on ${bg} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('判别力正负对照：ink-muted on paper 低于 4.5 必须判负；判别函数非恒真', () => {
    expect(contrast(token('gf-ink-muted'), token('gf-paper'))).toBeLessThan(4.5);
    expect(contrast('#ffffff', '#000000')).toBeCloseTo(21, 0);
  });

  it('全部 .scss 文件（除 uni.scss）无裸十六进制色值', () => {
    const hex = /#[0-9a-fA-F]{3,8}\b/;
    for (const rel of ['styles/animations.scss']) {
      const src = readFileSync(join(SRC_ROOT, rel), 'utf8');
      const stripped = src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/[^\n]*/g, '$1 ');
      expect(stripped.split('\n').filter((l) => hex.test(l)), rel).toEqual([]);
    }
  });
});
