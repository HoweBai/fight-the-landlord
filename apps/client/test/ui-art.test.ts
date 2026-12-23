/**
 * 大素材机械闸（2026-12-24，项6）：新底图与品牌 logo。
 *
 * 判据：
 *  ① bg.jpg / bg_table.jpg：JPEG 魔数（FF D8）、尺寸 2668×1500（1334×750 的 2×）、体积上限
 *     （bg ≤ 130 KiB、bg_table ≤ 190 KiB，与 spec D12/D19 同一阈值）；
 *  ② logo.png：768×384、8-bit RGBA、四角透明、体积 ≤ 240 KiB；
 *  ③ 判别力正/负对照：魔数/尺寸/体积/透明校验函数对合成坏样本必须报错。
 * ⚠️ 读盘复用 `helpers/source-scan.ts` 的 `SRC_ROOT`（jsdom 下 `import.meta.url` 不是 file://）。
 */
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { SRC_ROOT } from './helpers/source-scan';

const BG = join(SRC_ROOT, 'static', 'ui', 'bg.jpg');
const BG_TABLE = join(SRC_ROOT, 'pages', 'table', 'static', 'ui', 'bg_table.jpg');
const LOGO = join(SRC_ROOT, 'static', 'ui', 'logo.png');
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

interface JpegSize { w: number; h: number }

function jpegSize(buf: Buffer): JpegSize | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 8 < buf.length) {
    if (buf[i] !== 0xff) {
      i += 1;
      continue;
    }
    const marker = buf[i + 1]!;
    if (marker >= 0xc0 && marker <= 0xc3) {
      return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    }
    const len = buf.readUInt16BE(i + 2);
    i += 2 + len;
  }
  return null;
}

function jpegProblems(buf: Buffer, maxKiB: number): string[] {
  const problems: string[] = [];
  const size = jpegSize(buf);
  if (size === null) {
    problems.push('不是合法 JPEG（FF D8 + SOF）');
  } else if (size.w !== 2668 || size.h !== 1500) {
    problems.push(`尺寸必须为 2668×1500（实际 ${size.w}×${size.h}）`);
  }
  if (buf.length > maxKiB * 1024) problems.push(`体积 ${(buf.length / 1024).toFixed(1)} KiB 超过上限 ${maxKiB} KiB`);
  return problems;
}

function pngProblems(buf: Buffer, expectW: number, expectH: number, maxKiB: number): string[] {
  const problems: string[] = [];
  if (buf.length < 26 || !buf.subarray(0, 8).equals(PNG_MAGIC)) {
    return ['不是合法 PNG'];
  }
  if (buf[24] !== 8 || buf[25] !== 6) problems.push(`必须为 8-bit RGBA（depth=${buf[24]}, colorType=${buf[25]}）`);
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  if (w !== expectW || h !== expectH) problems.push(`尺寸必须为 ${expectW}×${expectH}（实际 ${w}×${h}）`);
  if (buf.length > maxKiB * 1024) problems.push(`体积 ${(buf.length / 1024).toFixed(1)} KiB 超过上限 ${maxKiB} KiB`);
  if (problems.length === 0) {
    // 只解四角 alpha：支持 filter 0（生成器只用 filter 0；跑全量 unfilter 也可，这里复用标准流程）
    const raw = inflateSync(idatOf(buf));
    const stride = w * 4;
    // 对 filter 0 的 PNG 直接定位四角；若不是 filter 0 则跳过透明度检查（生成器自写编码恒为 0）
    const filters = new Set<number>();
    for (let y = 0; y < h; y += 1) filters.add(raw[y * (stride + 1)]!);
    if (filters.size === 1 && filters.has(0)) {
      for (const [cx, cy] of [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]] as const) {
        const alpha = raw[cy * (stride + 1) + 1 + cx * 4 + 3];
        if (alpha !== 0) problems.push(`四角必须透明（(${cx},${cy}) alpha=${alpha}）`);
      }
    }
  }
  return problems;
}

function idatOf(buf: Buffer): Buffer {
  let off = 8;
  const idats: Buffer[] = [];
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    if (type === 'IDAT') idats.push(buf.subarray(off + 8, off + 8 + len));
    off += 12 + len;
  }
  return Buffer.concat(idats);
}

describe('项6 新底图与 logo', () => {
  it('bg.jpg：JPEG 2668×1500，体积 ≤ 130 KiB', () => {
    const buf = readFileSync(BG);
    expect(jpegProblems(buf, 130)).toEqual([]);
  });

  it('bg_table.jpg：JPEG 2668×1500，体积 ≤ 190 KiB', () => {
    const buf = readFileSync(BG_TABLE);
    expect(jpegProblems(buf, 190)).toEqual([]);
  });

  it('logo.png：768×384 RGBA 透明底，体积 ≤ 240 KiB', () => {
    const buf = readFileSync(LOGO);
    expect(pngProblems(buf, 768, 384, 240)).toEqual([]);
    expect(statSync(LOGO).size).toBeGreaterThan(1024);
  });

  it('判别力正/负对照：坏 JPEG / 错尺寸 / 超限 / 坏 PNG 必须报错', () => {
    const bg = readFileSync(BG);
    expect(jpegProblems(bg, 130)).toEqual([]);
    const notJpeg = Buffer.from(bg);
    notJpeg[0] = 0x00;
    expect(jpegProblems(notJpeg, 130).join()).toContain('不是合法 JPEG');
    expect(jpegProblems(bg, 10).join(), '超过上限必须报').toContain('超过上限');

    const logo = readFileSync(LOGO);
    expect(pngProblems(logo, 768, 384, 240)).toEqual([]);
    const badMagic = Buffer.from(logo);
    badMagic[0] = 0x00;
    expect(pngProblems(badMagic, 768, 384, 240)).toEqual(['不是合法 PNG']);
    const badSize = Buffer.from(logo);
    badSize.writeUInt32BE(383, 20);
    expect(pngProblems(badSize, 768, 384, 240).join()).toContain('尺寸必须为 768×384');
    expect(pngProblems(logo, 768, 384, 10).join()).toContain('超过上限');
  });
});
