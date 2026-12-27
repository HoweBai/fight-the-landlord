/**
 * 带文字图标回滚（2026-12-27）：
 *  - 三个结算组件不再内嵌 `emblem-win.png`（b3335eb 加入的「發+胜」玉牌与斗地主/跑得快语境不符）；
 *  - 生成脚本不再把 `session-free` / `level-emblem-*` 重绘成全汉字印章，
 *    避免重跑脚本时把回滚后的礼券 / 彩色宝石旧图再次覆盖。
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_ROOT, SRC_ROOT } from './helpers/source-scan';

const SETTLEMENTS = ['Settlement.vue', 'PdkSettlement.vue', 'MahjongSettlement.vue'];

describe('带文字图标回滚（2026-12-27）', () => {
  it.each(SETTLEMENTS)('%s 不再引用 emblem-win.png / __emblem', (name) => {
    const src = readFileSync(join(SRC_ROOT, 'components', name), 'utf8');
    expect(src).not.toContain('emblem-win.png');
    expect(src).not.toContain('__emblem');
  });

  it('gen-ui-theme-assets.mjs 不再生成 session-free 字印', () => {
    const src = readFileSync(resolve(APP_ROOT, '..', '..', 'scripts', 'gen-ui-theme-assets.mjs'), 'utf8');
    expect(src).not.toContain("'session-free.png'");
    expect(src).not.toContain('seal(');
  });

  it('gen-ui-emblem.mjs 不再生成 level-emblem 单字印章', () => {
    const src = readFileSync(resolve(APP_ROOT, '..', '..', 'scripts', 'gen-ui-emblem.mjs'), 'utf8');
    expect(src).not.toContain('LEVEL_CHARS');
  });
});
