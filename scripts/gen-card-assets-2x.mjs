#!/usr/bin/env node
/**
 * 牌面 2x 素材生成（2026-12-27）。
 *
 * 用法（仓库根目录执行）：
 *   node scripts/gen-card-assets-2x.mjs          # 生成/覆盖到 2x
 *   node scripts/gen-card-assets-2x.mjs --check  # 只校验不写文件（CI/验证用）
 *
 * 来源：`apps/client/src/pages/table/static/cards/` 的 54 张牌面（80×104）与牌背（66×88）。
 * 目标：54 张牌面 160×208、`CardBack.png` 132×176（同比例 2x），文件名与 manifest 不变。
 *
 * 算法：@napi-rs/canvas 高质量平滑放大 → 4 邻域反锐化（仅 RGB，S=0.6）→
 *       RGB 步长 16 / alpha 步长 32（四舍五入后 clamp，**禁止位掩码/floor**，否则白底变灰、alpha 半透明）
 *       → 自写 RGBA PNG（filter 0 + deflate level 9）。
 *
 * 幂等：按 manifest 55 项驱动；若文件已是 ≥目标尺寸、与目标同比例（容差 1%）、RGBA8，
 *       则跳过不写。因此重复运行不会二次处理，也不会破坏替换进来的 ≥160×208 高清同比例原图；
 *       历史 1x 源可通过 `git restore -- apps/client/src/pages/table/static/cards` 恢复后重跑。
 *
 * 预算：逻辑字节（`statSync().size`，含 manifest）必须满足 400KiB < total ≤ 500KiB
 *       与 `apps/client/test/asset-budget.test.ts` 同口径；**不要用 `du`（磁盘块占用）判断**。
 *
 * 说明：这是基于现有 1x 素材的 2x 重采样（非真重绘）；后续若有真高清原图，同名替换即可。
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { createCanvas, loadImage } from '@napi-rs/canvas';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CARDS_DIR = join(ROOT, 'apps', 'client', 'src', 'pages', 'table', 'static', 'cards');
const MANIFEST_PATH = join(CARDS_DIR, 'manifest.json');
const CHECK_ONLY = process.argv.includes('--check');
const BUDGET_MIN = 400 * 1024;
const BUDGET_MAX = 500 * 1024;
const SHARPEN_AMOUNT = 0.6;

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function encodePngRGBA(w, h, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const stride = w * 4 + 1;
  const raw = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y += 1) {
    raw[y * stride] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * stride + 1);
  }
  return Buffer.concat([
    PNG_MAGIC,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function readIhdr(buf, label) {
  if (buf.length < 33 || !buf.subarray(0, 8).equals(PNG_MAGIC)) {
    throw new Error(`不是合法 PNG：${label}`);
  }
  return {
    w: buf.readUInt32BE(16),
    h: buf.readUInt32BE(20),
    depth: buf[24],
    colorType: buf[25],
  };
}

function isAlready2x(ihdr, targetW, targetH) {
  if (ihdr.w < targetW || ihdr.h < targetH) return false;
  if (ihdr.depth !== 8 || ihdr.colorType !== 6) return false;
  const targetRatio = targetW / targetH;
  return Math.abs(ihdr.w / ihdr.h - targetRatio) / targetRatio <= 0.01;
}

function quantize(rgba) {
  for (let i = 0; i < rgba.length; i += 4) {
    for (let k = 0; k < 3; k += 1) {
      rgba[i + k] = Math.min(255, Math.round(rgba[i + k] / 16) * 16);
    }
    rgba[i + 3] = Math.min(255, Math.round(rgba[i + 3] / 32) * 32);
  }
}

function sharpenRgb(rgba, w, h) {
  if (SHARPEN_AMOUNT <= 0) return;
  const src = new Uint8ClampedArray(rgba);
  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const i = (y * w + x) * 4;
      for (let k = 0; k < 3; k += 1) {
        const avg =
          (src[((y - 1) * w + x) * 4 + k] +
            src[((y + 1) * w + x) * 4 + k] +
            src[(y * w + x - 1) * 4 + k] +
            src[(y * w + x + 1) * 4 + k]) /
          4;
        const o = src[i + k] + (src[i + k] - avg) * SHARPEN_AMOUNT;
        rgba[i + k] = o > 255 ? 255 : o < 0 ? 0 : Math.round(o);
      }
    }
  }
}

async function main() {
  if (!existsSync(MANIFEST_PATH)) {
    console.error(`缺少 manifest：${MANIFEST_PATH}`);
    process.exit(1);
  }
  const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
  const entries = Object.entries(manifest);
  let written = 0;
  let skipped = 0;
  for (const [key, file] of entries) {
    if (typeof file !== 'string' || !file.endsWith('.png')) {
      console.error(`manifest 非法值：${key} -> ${String(file)}`);
      process.exit(1);
    }
    const targetW = key === 'back' ? 132 : 160;
    const targetH = key === 'back' ? 176 : 208;
    const path = join(CARDS_DIR, file);
    if (!existsSync(path)) {
      console.error(`缺少牌面文件：${file}`);
      process.exit(1);
    }
    const buf = readFileSync(path);
    const ihdr = readIhdr(buf, file);
    if (isAlready2x(ihdr, targetW, targetH)) {
      skipped += 1;
      continue;
    }
    if (CHECK_ONLY) {
      console.error(`未达到 2x 目标：${file}（${ihdr.w}×${ihdr.h}，期望 ≥${targetW}×${targetH} RGBA8）`);
      process.exitCode = 1;
      continue;
    }
    const img = await loadImage(buf);
    const canvas = createCanvas(targetW, targetH);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, targetW, targetH);
    const imageData = ctx.getImageData(0, 0, targetW, targetH);
    sharpenRgb(imageData.data, targetW, targetH);
    quantize(imageData.data);
    writeFileSync(path, encodePngRGBA(targetW, targetH, imageData.data));
    written += 1;
  }
  const pngFiles = readdirSync(CARDS_DIR).filter((f) => f.endsWith('.png'));
  let totalBytes = statSync(MANIFEST_PATH).size;
  for (const f of pngFiles) totalBytes += statSync(join(CARDS_DIR, f)).size;
  const totalKiB = totalBytes / 1024;
  console.log(
    `${CHECK_ONLY ? '[check] ' : ''}written=${written} skipped=${skipped} files=${pngFiles.length} ` +
      `logical=${totalBytes}B (${totalKiB.toFixed(2)}KiB)`,
  );
  if (pngFiles.length !== 55 || entries.length !== 55) {
    console.error(`文件数量异常：manifest=${entries.length} png=${pngFiles.length}（期望 55）`);
    process.exit(1);
  }
  if (!(totalBytes > BUDGET_MIN && totalBytes <= BUDGET_MAX)) {
    console.error(
      `素材逻辑体积越界：${totalBytes}B（${totalKiB.toFixed(2)}KiB），需在 (${BUDGET_MIN}, ${BUDGET_MAX}] 内`,
    );
    process.exit(1);
  }
  if (CHECK_ONLY && process.exitCode) process.exit(process.exitCode);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
