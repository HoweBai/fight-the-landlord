/**
 * 项7 面板轻量纹理：四个主面板接入 `$ftl-art-panel-texture`。
 *
 * 判据：① 目标选择器在对应模板/DOM 中存在（防死 CSS 假绿）；② 规则块中有
 * `background-image: $ftl-art-panel-texture` 且位于 `background` 简写之后（防被简写重置）；
 * ③ `background-size: 128px 128px`（tile 原尺寸）；④ 正/负对照（错误顺序/缺块必须报错）。
 */
import { describe, expect, it } from 'vitest';
import { collectSourceFiles, stripComments } from './helpers/source-scan';

const sources = collectSourceFiles();
const code = (path: string): string =>
  stripComments(sources.find((f) => f.path === path)!.content);

interface Target {
  path: string;
  selector: string;
  ruleRe: RegExp;
  templateNeedle: string;
  token?: string;
}

const TARGETS: Target[] = [
  {
    path: 'src/pages/lobby/lobby.vue',
    selector: '.lobby__modes, .lobby__levels',
    ruleRe: /\.lobby__modes,\s*\.lobby__levels\s*\{([^}]*)\}/,
    templateNeedle: 'class="lobby__modes"',
    token: 'paper-texture',
  },
  {
    path: 'src/pages/login/login.vue',
    selector: '.login__panel',
    ruleRe: /\.login__panel\s*\{([^}]*)\}/,
    templateNeedle: 'class="login__panel"',
    token: 'paper-texture',
  },
  {
    path: 'src/pages/wallet/wallet.vue',
    selector: '.wallet__panel',
    ruleRe: /\.wallet__panel\s*\{([^}]*)\}/,
    templateNeedle: 'class="wallet__panel',
    token: 'paper-texture',
  },
  {
    path: 'src/pages/history/history.vue',
    selector: '.history__body',
    ruleRe: /\.history__body\s*\{([^}]*)\}/,
    templateNeedle: 'class="history__body"',
    token: 'paper-texture',
  },
];

function textureProblems(src: string, ruleRe: RegExp, tokenName = 'panel-texture'): string[] {
  const problems: string[] = [];
  const m = ruleRe.exec(src);
  if (!m) return ['规则块缺失'];
  const body = m[1]!;
  const token = `$ftl-art-${tokenName}`;
  const bgAt = body.indexOf('background:');
  const imgAt = body.indexOf(`background-image: ${token}`);
  if (imgAt < 0) problems.push(`缺 background-image: ${token}`);
  if (bgAt < 0) problems.push('缺 background 简写');
  if (bgAt >= 0 && imgAt >= 0 && imgAt < bgAt) problems.push('background-image 在 background 之前（会被简写重置）');
  if (!/background-size:\s*128px\s+128px/.test(body)) problems.push('缺 background-size: 128px 128px');
  if (!/background-repeat:\s*repeat/.test(body)) problems.push('缺 background-repeat: repeat');
  return problems;
}

describe('项7 面板轻量纹理', () => {
  for (const t of TARGETS) {
    it(`${t.path} 的 ${t.selector} 接入纹理且顺序正确`, () => {
      const src = code(t.path);
      expect(src.includes(t.templateNeedle), `${t.selector} 必须真的出现在模板里`).toBe(true);
      expect(textureProblems(src, t.ruleRe, t.token)).toEqual([]);
    });
  }

  it('正/负对照：缺块 / 顺序反了 / 缺尺寸都必须被检查器报出', () => {
    expect(textureProblems('.x { background: red; }', /\.x\s*\{([^}]*)\}/)).toContain('缺 background-image: $ftl-art-panel-texture');
    expect(
      textureProblems(
        '.x { background-image: $ftl-art-panel-texture; background: red; background-repeat: repeat; background-size: 128px 128px; }',
        /\.x\s*\{([^}]*)\}/,
      ),
    ).toContain('background-image 在 background 之前（会被简写重置）');
    expect(
      textureProblems('.x { background: red; background-image: $ftl-art-panel-texture; background-repeat: repeat; }', /\.x\s*\{([^}]*)\}/),
    ).toContain('缺 background-size: 128px 128px');
  });
});
