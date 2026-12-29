/**
 * 玩家预设头像生成脚本（2026-12-29）：64 张 128×128 RGBA PNG（不画任何文字）。
 *
 * 用法（仓库根目录执行）：
 *   node scripts/gen-ui-avatars.mjs                  # 生成全部 64 张 + 清单
 *   node scripts/gen-ui-avatars.mjs --only-group 1   # 只生成色系 1 的 8 张（校准体积用）
 *
 * 产物：
 *  - 主包 `apps/client/src/static/avatars/preset_01.png` … `preset_64.png`
 *  - 清单 `apps/client/src/game/avatar-presets.json`（`{ "presets": ["preset_01", …] }`）
 *
 * 实现：原创扁平矢量 SVG（8 色系 × 8 纹样）→ `@napi-rs/canvas` 栅格化 → 通道量化
 * → 自写 PNG 编码（node:zlib level 9）；同输入两次运行字节一致。
 * 换美术成品时同名覆盖 PNG 即可，代码契约与测试不变。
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

async function render(name, svg, rgbStep = 16, alphaStep = 64) {
  const img = await loadImage(Buffer.from(svg));
  const c = createCanvas(SIZE, SIZE);
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, SIZE, SIZE);
  const px = ctx.getImageData(0, 0, SIZE, SIZE).data;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] === 0) continue;
    for (let k = 0; k < 3; k += 1) {
      px[i + k] = Math.min(255, Math.round(px[i + k] / rgbStep) * rgbStep);
    }
    px[i + 3] = Math.min(255, Math.round(px[i + 3] / alphaStep) * alphaStep);
  }
  writeFileSync(join(OUT, name), encodePng(SIZE, SIZE, px));
}

/** 8 个色系（墨玉鎏金主题色板）。 */
const PALETTES = [
  { bg: '#17584f', ring: '#e7c98a', ink: '#f4e9cc', accent: '#e7c98a' }, // 深青玉鎏金
  { bg: '#7b2b25', ring: '#f2d9a0', ink: '#fdf3df', accent: '#e6b45c' }, // 朱红
  { bg: '#1d3f63', ring: '#d8e6f2', ink: '#eef6ff', accent: '#8fc3eb' }, // 靛蓝
  { bg: '#34522f', ring: '#e2e8b8', ink: '#f4f8e4', accent: '#a9cf86' }, // 竹绿
  { bg: '#4e3220', ring: '#edd5ab', ink: '#fbf1dd', accent: '#d9a45f' }, // 木棕
  { bg: '#2a2b46', ring: '#cfc8f0', ink: '#eeebff', accent: '#a7a0e0' }, // 夜紫
  { bg: '#8a6320', ring: '#fff0c4', ink: '#fffbea', accent: '#ffe08f' }, // 鎏金
  { bg: '#5c2340', ring: '#f3d6e3', ink: '#fff0f5', accent: '#e39bbd' }, // 绛梅
];

/** 8 个纹样（全部纯几何，无文字）。 */
const MOTIFS = [
  // 0 铜钱：圆环 + 方孔
  (p) => `<circle cx="64" cy="64" r="34" fill="none" stroke="${p.accent}" stroke-width="10"/>
    <rect x="48" y="48" width="32" height="32" rx="4" fill="${p.ink}"/>`,
  // 1 竹节：两根竹竿 + 节
  (p) => `<rect x="42" y="26" width="16" height="76" rx="8" fill="${p.ink}"/>
    <rect x="70" y="26" width="16" height="76" rx="8" fill="${p.accent}"/>
    <rect x="40" y="50" width="20" height="8" rx="4" fill="${p.bg}"/>
    <rect x="68" y="70" width="20" height="8" rx="4" fill="${p.bg}"/>`,
  // 2 祥云：三圆叠 + 底条
  (p) => `<circle cx="46" cy="66" r="18" fill="${p.ink}"/>
    <circle cx="72" cy="56" r="22" fill="${p.accent}"/>
    <circle cx="88" cy="72" r="14" fill="${p.ink}"/>
    <rect x="30" y="74" width="70" height="12" rx="6" fill="${p.accent}"/>`,
  // 3 灯笼：上下盖 + 灯身
  (p) => `<rect x="46" y="26" width="36" height="8" rx="4" fill="${p.accent}"/>
    <ellipse cx="64" cy="64" rx="28" ry="30" fill="${p.ink}"/>
    <rect x="58" y="32" width="12" height="64" fill="${p.bg}" opacity="0.35"/>
    <rect x="46" y="92" width="36" height="8" rx="4" fill="${p.accent}"/>
    <rect x="60" y="100" width="8" height="12" rx="4" fill="${p.ink}"/>`,
  // 4 折扇：扇形 + 扇骨
  (p) => `<path d="M64 100 L24 60 A52 52 0 0 1 104 60 Z" fill="${p.ink}"/>
    <g stroke="${p.bg}" stroke-width="5">
      <line x1="64" y1="100" x2="36" y2="54"/>
      <line x1="64" y1="100" x2="64" y2="38"/>
      <line x1="64" y1="100" x2="92" y2="54"/>
    </g>
    <circle cx="64" cy="100" r="7" fill="${p.accent}"/>`,
  // 5 玉佩：环 + 缺口珠
  (p) => `<circle cx="64" cy="62" r="28" fill="none" stroke="${p.accent}" stroke-width="10"/>
    <circle cx="64" cy="100" r="12" fill="${p.ink}"/>
    <circle cx="40" cy="34" r="7" fill="${p.ink}"/>`,
  // 6 骰子：圆角方块 + 三点
  (p) => `<rect x="30" y="30" width="68" height="68" rx="14" fill="${p.ink}"/>
    <circle cx="46" cy="46" r="7" fill="${p.bg}"/>
    <circle cx="64" cy="64" r="7" fill="${p.accent}"/>
    <circle cx="82" cy="82" r="7" fill="${p.bg}"/>`,
  // 7 梅花：五瓣 + 花心
  (p) => `<g fill="${p.accent}">
      <circle cx="64" cy="40" r="14"/>
      <circle cx="86" cy="56" r="14"/>
      <circle cx="78" cy="82" r="14"/>
      <circle cx="50" cy="82" r="14"/>
      <circle cx="42" cy="56" r="14"/>
    </g>
    <circle cx="64" cy="64" r="10" fill="${p.ink}"/>`,
];

function avatarSvg(palette, motif) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">
    <rect width="128" height="128" fill="${palette.bg}"/>
    <circle cx="64" cy="64" r="58" fill="none" stroke="${palette.ring}" stroke-width="6"/>
    <circle cx="64" cy="64" r="50" fill="${palette.ring}" opacity="0.12"/>
    ${motif(palette)}
    <circle cx="64" cy="64" r="62" fill="none" stroke="${palette.ring}" stroke-width="2" opacity="0.55"/>
  </svg>`;
}

const onlyGroupArg = process.argv.indexOf('--only-group');
const onlyGroup = onlyGroupArg >= 0 ? Number(process.argv[onlyGroupArg + 1]) : null;

const presets = [];
for (let group = 0; group < 8; group += 1) {
  for (let motif = 0; motif < 8; motif += 1) {
    const n = group * 8 + motif + 1;
    const id = `preset_${String(n).padStart(2, '0')}`;
    presets.push(id);
    if (onlyGroup !== null && group + 1 !== onlyGroup) continue;
    await render(`${id}.png`, avatarSvg(PALETTES[group], MOTIFS[motif]));
  }
}

if (onlyGroup === null) {
  writeFileSync(MANIFEST, JSON.stringify({ presets }, null, 2) + '\n');
  console.log(`avatars generated: ${presets.length} → ${OUT}`);
} else {
  console.log(`only group ${onlyGroup} generated`);
}
