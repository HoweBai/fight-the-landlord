/**
 * 麻将牌面素材机械闸（2026-12-18 推倒胡字牌补齐）。
 *
 * 推倒胡 34 种牌 × 4 方向 + 4 张牌背都必须有真实非空 PNG 素材。
 * 目录含 left/ 历史 `*z.png` 文件，字牌计数按正则过滤，不做整目录精确枚举。
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SRC_ROOT } from './helpers/source-scan';

const MAHJONG_ROOT = join(SRC_ROOT, 'pages', 'table', 'static', 'mahjong');
const DIRS = ['my', 'top', 'left', 'right'] as const;

const NUMBER_TILES: string[] = [];
for (const suit of ['wan', 'tong', 'tiao']) {
  for (let r = 1; r <= 9; r += 1) NUMBER_TILES.push(`${suit}-${r}`);
}
const HONOR_TILES = [
  'feng-1',
  'feng-2',
  'feng-3',
  'feng-4',
  'jian-1',
  'jian-2',
  'jian-3',
];
const FACE_TILES = [...NUMBER_TILES, ...HONOR_TILES];
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

describe('麻将牌面素材（四方向）', () => {
  it('四方向 34 种牌面 + 牌背齐全且非空', () => {
    expect(FACE_TILES).toHaveLength(34);
    for (const dir of DIRS) {
      for (const name of [...FACE_TILES, 'back']) {
        const path = join(MAHJONG_ROOT, dir, `${name}.png`);
        let st;
        try {
          st = statSync(path);
        } catch {
          throw new Error(`缺牌面素材：${dir}/${name}.png`);
        }
        expect(st.isFile(), `${dir}/${name}.png 不是文件`).toBe(true);
        expect(st.size, `${dir}/${name}.png 体积异常`).toBeGreaterThan(1024);
        const head = readFileSync(path).subarray(0, 8);
        expect(head.equals(PNG_MAGIC), `${dir}/${name}.png 不是 PNG`).toBe(true);
      }
    }
  });

  it('每个方向的字牌文件恰为 7 张（忽略 left 历史 *z 文件）', () => {
    const expected = HONOR_TILES.map((n) => `${n}.png`).sort();
    for (const dir of DIRS) {
      const found = readdirSync(join(MAHJONG_ROOT, dir))
        .filter((f) => /^(feng|jian)-\d+\.png$/.test(f))
        .sort();
      expect(found, `${dir} 字牌文件集合`).toEqual(expected);
    }
  });

  it('28 张字牌 PNG 内容互异（SHA-256 去重后仍 28 张）', () => {
    const seen = new Map<string, string>();
    for (const dir of DIRS) {
      for (const name of HONOR_TILES) {
        const buf = readFileSync(join(MAHJONG_ROOT, dir, `${name}.png`));
        const hash = createHash('sha256').update(buf).digest('hex');
        const key = `${dir}/${name}.png`;
        expect(seen.has(hash), `${key} 与 ${seen.get(hash)} 内容重复`).toBe(false);
        seen.set(hash, key);
      }
    }
    expect(seen.size).toBe(28);
  });
});
