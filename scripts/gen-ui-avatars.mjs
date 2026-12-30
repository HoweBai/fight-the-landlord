/**
 * 玩家预设头像生成脚本（2026-12-30 改：DiceBear Avataaars 人物头像）。
 *
 * 素材来源：DiceBear 9.x `avataaars`（Design: Avataaars by Pablo Stanley，
 * 免费个人+商用；DiceBear 代码 MIT；署名著录见 THIRD-PARTY-NOTICES.md）。
 * 64 个固定 seed `candc_01`…`candc_64`（用户从 8×8 候选联系表选定，男女 4:1）
 * 映射到 `preset_01`…`preset_64`。
 *
 * 用法（仓库根目录执行，需联网；仅人工再生素材时运行，不进构建/测试路径）：
 *   node scripts/gen-ui-avatars.mjs
 *
 * 产物：
 *  - 主包 `apps/client/src/static/avatars/preset_01.png` … `preset_64.png`
 *    （128×128 RGBA8；通道量化 RGB 步长 8 / alpha 步长 16 后自写 PNG，实测约 142 KiB）
 *  - 清单 `apps/client/src/game/avatar-presets.json`（`{ "presets": ["preset_01", …] }`）
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { createCanvas, loadImage } from '@napi-rs/canvas';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = join(SCRIPT_DIR, '..');
const OUT = join(ROOT, 'apps', 'client', 'src', 'static', 'avatars');
const MANIFEST = join(ROOT, 'apps', 'client', 'src', 'game', 'avatar-presets.json');
mkdirSync(OUT, { recursive: true });

const SIZE = 128;
const API_VERSION = '9.x';

/** 联系表（sheet-c）固定参数：男女 4:1、黑/深棕发、浅/自然肤色、无配饰/胡子/衣服图案。 */
const BASE_PARAMS = {
  size: String(SIZE),
  backgroundColor: 'efe4cc,d8e6df,f3d9c9,d4e2f0,e7dcc8,e9d5e0,dde7c9,f0e0b8',
  skinColor: 'ffdbb4,edb98a',
  hairColor: '2c1b18,4a312c,724133',
  eyes: 'default',
  eyebrows: 'defaultNatural,flatNatural',
  mouth: 'default,smile,serious',
  facialHairProbability: '0',
  accessoriesProbability: '0',
  clothing:
    'blazerAndShirt,blazerAndSweater,collarAndSweater,hoodie,shirtCrewNeck,shirtScoopNeck,shirtVNeck',
  clothingColor: '2b6e5c,8a3b34,3b5b8a,6b5a3e,4a4a6a,b08030',
};
const MALE_TOPS = 'shortFlat,shortWaved,theCaesarAndSidePart,shaggy,shaggyMullet,straightAndStrand';
const FEMALE_TOPS = 'bob,bun,longButNotTooLong,bigHair,straight01,straight02';
/** 女性位置（1-based）：每 5 个 1 位共 13 女 / 51 男。 */
const FEMALE_POSITIONS = new Set([5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 64]);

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
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePng(w, h, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const stride = w * 4 + 1;
  const raw = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y += 1) {
    raw[y * stride] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * stride + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function urlFor(n) {
  const seed = `candc_${String(n).padStart(2, '0')}`;
  const top = FEMALE_POSITIONS.has(n) ? FEMALE_TOPS : MALE_TOPS;
  const q = new URLSearchParams({ seed, ...BASE_PARAMS, top });
  return `https://api.dicebear.com/${API_VERSION}/avataaars/png?${q.toString()}`;
}

async function fetchPng(url, tries = 4) {
  for (let t = 1; t <= tries; t += 1) {
    const res = await fetch(url);
    if (res.ok) return Buffer.from(await res.arrayBuffer());
    if (t === tries) throw new Error(`DiceBear HTTP ${res.status} (${url})`);
    await new Promise((r) => setTimeout(r, 1500 * t));
  }
}

async function quantizedPng(rawPng) {
  const img = await loadImage(rawPng);
  const c = createCanvas(SIZE, SIZE);
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, SIZE, SIZE);
  const px = ctx.getImageData(0, 0, SIZE, SIZE).data;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] === 0) continue;
    for (let k = 0; k < 3; k += 1) px[i + k] = Math.min(255, Math.round(px[i + k] / 8) * 8);
    px[i + 3] = Math.min(255, Math.round(px[i + 3] / 16) * 16);
  }
  return encodePng(SIZE, SIZE, px);
}

const presets = [];
for (let n = 1; n <= 64; n += 1) {
  const id = `preset_${String(n).padStart(2, '0')}`;
  presets.push(id);
  const raw = await fetchPng(urlFor(n));
  writeFileSync(join(OUT, `${id}.png`), await quantizedPng(raw));
}
writeFileSync(MANIFEST, JSON.stringify({ presets }, null, 2) + '\n');
console.log(`avatars generated: ${presets.length} → ${OUT}`);
