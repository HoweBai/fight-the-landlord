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
import { deflateSync, inflateSync } from 'node:zlib';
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
    const decoded = decodeRgba(buf);
    if (decoded === null) {
      problems.push('PNG 无法按 8-bit RGBA 解码');
    } else {
      for (const [cx, cy] of [
        [0, 0],
        [decoded.width - 1, 0],
        [0, decoded.height - 1],
        [decoded.width - 1, decoded.height - 1],
      ] as const) {
        const alpha = decoded.data[(cy * decoded.width + cx) * 4 + 3];
        if (alpha !== 0) problems.push(`四角必须透明（(${cx},${cy}) alpha=${alpha}）`);
      }
    }
  }
  return problems;
}

/** 完整 PNG 解码（8-bit RGBA 非隔行，filter 0–4）—— logo.png 由系统字体 PNG 编码器导出，
 *  scanline filter 实测包含 1/2/3/4，不能只处理 filter 0。 */
function decodeRgba(buf: Buffer): { width: number; height: number; data: Buffer } | null {
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  if (buf[24] !== 8 || buf[25] !== 6) return null;
  const raw = inflateSync(idatOf(buf));
  const bpp = 4;
  const stride = w * bpp;
  const out = Buffer.alloc(h * stride);
  const paeth = (a: number, b: number, c: number): number => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };
  for (let y = 0; y < h; y += 1) {
    const filter = raw[y * (stride + 1)]!;
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x += 1) {
      const a = x >= bpp ? out[y * stride + x - bpp]! : 0;
      const b = y > 0 ? out[(y - 1) * stride + x]! : 0;
      const c = x >= bpp && y > 0 ? out[(y - 1) * stride + x - bpp]! : 0;
      let v = row[x]!;
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += Math.floor((a + b) / 2);
      else if (filter === 4) v += paeth(a, b, c);
      out[y * stride + x] = v & 0xff;
    }
  }
  return { width: w, height: h, data: out };
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(b: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i += 1) c = CRC_TABLE[(c ^ b[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
/** 以 filter 0 重新编码 RGBA PNG（仅供负对照构造不透明角样本）。 */
function encodeRgba(w: number, h: number, rgba: Buffer): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const stride = w * 4 + 1;
  const raw = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y += 1) {
    raw[y * stride] = 0;
    rgba.copy(raw, y * stride + 1, y * w * 4, (y + 1) * w * 4);
  }
  return Buffer.concat([
    PNG_MAGIC,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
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

  it('玉牌印徽 emblem-jade/win：360×420 RGBA 四角透明，各 ≤ 30 KiB 且字节互异', () => {
    const jade = readFileSync(join(SRC_ROOT, 'static', 'ui', 'emblem-jade.png'));
    const win = readFileSync(join(SRC_ROOT, 'static', 'ui', 'emblem-win.png'));
    expect(pngProblems(jade, 360, 420, 30)).toEqual([]);
    expect(pngProblems(win, 360, 420, 30)).toEqual([]);
    expect(jade.equals(win), '常规与胜利印徽不得同图').toBe(false);
    expect(pngProblems(jade, 360, 420, 10).join()).toContain('超过上限');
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
    const decoded = decodeRgba(logo)!;
    decoded.data[3] = 255; // 左上角改不透明
    const opaqueCorner = encodeRgba(decoded.width, decoded.height, decoded.data);
    expect(pngProblems(opaqueCorner, 768, 384, 240).join()).toContain('四角必须透明');
  });
});

describe('入口图标：透明底金色线稿（2026-12-27）', () => {
  // 领取救助按钮是金色底（.lobby__relief），礼盒用深墨线稿；其余 4 个在墨玉按钮上用鎏金线稿。
  const ENTRY_ICONS: ReadonlyArray<readonly [string, 'gold' | 'ink']> = [
    ['icon-history.png', 'gold'],
    ['icon-settings.png', 'gold'],
    ['icon-rules.png', 'gold'],
    ['icon-counter.png', 'gold'],
    ['icon-gift.png', 'ink'],
  ];

  it.each(ENTRY_ICONS)('%s 为 56×56 透明底线稿（非实心方章）', (name, tone) => {
    const buf = readFileSync(join(SRC_ROOT, 'static', 'ui', name));
    expect(pngProblems(buf, 56, 56, 4)).toEqual([]);
    const decoded = decodeRgba(buf)!;
    let transparent = 0;
    let visible = 0;
    let toneOk = 0;
    for (let i = 0; i < decoded.data.length; i += 4) {
      const r = decoded.data[i]!;
      const g = decoded.data[i + 1]!;
      const b = decoded.data[i + 2]!;
      const a = decoded.data[i + 3]!;
      if (a === 0) transparent += 1;
      if (a > 128) {
        visible += 1;
        if (tone === 'gold' ? r > g && g > b : g > r && g > b) toneOk += 1;
      }
    }
    const total = decoded.data.length / 4;
    expect(transparent / total, '透明底（线稿，非实心方章）').toBeGreaterThanOrEqual(0.55);
    expect(visible, '可见像素不能为空').toBeGreaterThan(0);
    expect(toneOk / visible, tone === 'gold' ? '可见像素应为金色系 R>G>B' : '可见像素应为深墨色系 G>R,B').toBeGreaterThanOrEqual(0.95);
  });
});
