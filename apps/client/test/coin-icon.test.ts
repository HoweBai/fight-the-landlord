import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stripComments } from './helpers/source-scan';

const coin = readFileSync('src/static/ui/coin.png');
const gen = readFileSync('../../scripts/gen-ui-icons.mjs', 'utf8');

describe('金币图标（圆金币 + 美元符号）', () => {
  it('coin.png：64×64 8-bit RGBA PNG', () => {
    expect([...coin.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(coin.readUInt32BE(16)).toBe(64);
    expect(coin.readUInt32BE(20)).toBe(64);
    expect(coin[24]).toBe(8);
    expect(coin[25]).toBe(6);
    expect(coin.length).toBeGreaterThan(128);
  });

  it('生成器：圆心已改为美元符号（含 $ 笔画路径），不再使用旧星纹路径', () => {
    const start = gen.indexOf('const COIN_ICONS');
    expect(start, 'COIN_ICONS 块存在').toBeGreaterThanOrEqual(0);
    const block = gen.slice(start, gen.indexOf('const EXTRA_MAIN_ICONS'));
    expect(gen).toContain('美元符号');
    expect(block).toContain('M38.5 23.2');
    expect(block).toContain('M32 15.6 V46.8');
    expect(block).not.toContain('M32 20 L35.6 27.4');
    expect(block).not.toContain('M32 24 L33.8 29.2');
  });

  it('底分面板金币场使用同一 coin.png（自动同步；免费场用宝石水印）', () => {
    const lobby = stripComments(readFileSync('src/pages/lobby/lobby.vue', 'utf8'));
    expect(lobby).toContain("store.roomMode === 'gold' ? coinIconSrc() : levelEmblemSrc(index)");
  });
});
