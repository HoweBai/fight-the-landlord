import { describe, expect, it } from 'vitest';
import { collectSourceFiles, stripComments } from './helpers/source-scan';

function rootBlocks(content: string, selector: string): string[] {
  const code = stripComments(content);
  const out: string[] = [];
  const re = new RegExp(`\\.${selector}\\s*\\{`, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(code))) {
    let depth = 1;
    let i = m.index + m[0].length;
    const start = i;
    while (i < code.length && depth > 0) {
      if (code[i] === '{') depth += 1;
      else if (code[i] === '}') depth -= 1;
      i += 1;
    }
    if (depth === 0) out.push(code.slice(start, i - 1));
  }
  return out;
}

describe('牌桌根节点铺满', () => {
  const files = collectSourceFiles();
  for (const [path, selector] of [
    ['src/components/table/pdk/PdkBoard.vue', 'pdk'],
    ['src/components/table/ddz/DdzBoard.vue', 'table'],
  ] as const) {
    it(`${path} 根 .${selector} 使用 8px inset 撑满画布，不得 width/height:auto`, () => {
      const blocks = rootBlocks(files.find((f) => f.path === path)!.content, selector);
      expect(blocks.length).toBeGreaterThanOrEqual(2);
      const all = blocks.join('\n');
      expect(all).not.toMatch(/(^|[;{\s])width:\s*auto\s*;/);
      expect(all).not.toMatch(/(^|[;{\s])height:\s*auto\s*;/);
      const last = blocks.at(-1)!;
      expect(last).toMatch(/margin:\s*\$ftl-space-4\s*;/);
      expect(last).toMatch(/width:\s*calc\(100%\s*-\s*#\{\$ftl-space-4\s*\*\s*2\}\)\s*;/);
      expect(last).toMatch(/height:\s*calc\(100%\s*-\s*#\{\$ftl-space-4\s*\*\s*2\}\)\s*;/);
    });
  }

  it('提取器能处理 #{...} SCSS 插值（正反对照，防 [^}]* 截断导致假红/假绿）', () => {
    const ok = `.pdk { width: calc(100% - #{$ftl-space-4 * 2}); height: calc(100% - #{$ftl-space-4 * 2}); }`;
    const blocks = rootBlocks(ok, 'pdk');
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toContain('#{$ftl-space-4 * 2}');
    expect(rootBlocks('.pdk { width: auto; }', 'pdk')[0]).toMatch(/width:\s*auto/);
  });
});
