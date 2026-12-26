/**
 * 雅致新中式新素材生成（2026-12-25 T2）：
 *  - apps/client/src/static/ui/emblem-jade.png / emblem-win.png  360×420 RGBA
 *  - apps/client/src/static/ui/texture-paper.png                 128×128 RGBA（整幅不透明）
 *  - apps/client/src/static/ui/icon-{rules,history,counter,gift,settings}.png 56×56 RGBA
 * 原创 SVG → @napi-rs/canvas 栅格化 → 通道量化 → 自写 PNG 编码；同输入两次字节一致。
 * 不依赖第三方素材与字体文件（系统字体栅格化）；预览写 .superpowers/ui-polish/preview/new-art/。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { createCanvas, loadImage } from '@napi-rs/canvas';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = join(SCRIPT_DIR, '..');
const MAIN_OUT = join(ROOT, 'apps', 'client', 'src', 'static', 'ui');
const PREVIEW = join(ROOT, '.superpowers', 'ui-polish', 'preview', 'new-art');
mkdirSync(MAIN_OUT, { recursive: true });
mkdirSync(PREVIEW, { recursive: true });

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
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
  ihdr[9] = 6;
  const stride = w * 4 + 1;
  const raw = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y += 1) {
    raw[y * stride] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * stride + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const FONT = "'Microsoft YaHei','SimHei',sans-serif";

function emblemSvg(win) {
  const W = 360;
  const H = 420;
  const goldA = win ? '#f7e3a8' : '#f0dca8';
  const goldB = win ? '#d8ae4f' : '#d2ac62';
  const seal = win ? '胜' : '优';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="jade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a7f69"/><stop offset="0.6" stop-color="#1c6e5a"/><stop offset="1" stop-color="#14523f"/></linearGradient>
    <linearGradient id="gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${goldA}"/><stop offset="0.55" stop-color="${goldB}"/><stop offset="1" stop-color="#9a7330"/></linearGradient>
    <radialGradient id="halo" cx="0.5" cy="0.44" r="0.5"><stop offset="0" stop-color="${goldA}" stop-opacity="0.22"/><stop offset="1" stop-color="${goldA}" stop-opacity="0"/></radialGradient>
  </defs>
  <circle cx="180" cy="205" r="196" fill="url(#halo)"/>
  <circle cx="180" cy="200" r="166" fill="none" stroke="url(#gold)" stroke-width="6" opacity="0.9"/>
  <circle cx="180" cy="200" r="146" fill="none" stroke="#b88f52" stroke-width="2" opacity="0.45" stroke-dasharray="4 8"/>
  <rect x="86" y="68" width="188" height="266" rx="26" fill="url(#jade)" stroke="url(#gold)" stroke-width="7"/>
  <rect x="102" y="84" width="156" height="234" rx="16" fill="none" stroke="#e7c98a" stroke-width="2" opacity="0.65"/>
  <rect x="112" y="94" width="136" height="214" rx="10" fill="#fff8e6" opacity="0.07"/>
  <text x="180" y="276" text-anchor="middle" font-family="${FONT}" font-weight="700" font-size="142" fill="${goldA}" stroke="#0f3d30" stroke-width="3" paint-order="stroke">發</text>
  <rect x="210" y="286" width="34" height="34" rx="5" fill="#a84838" stroke="${goldA}" stroke-width="2"/>
  <text x="227" y="311" text-anchor="middle" font-family="${FONT}" font-size="21" fill="#f7edd6">${seal}</text>
  <path d="M180 68 V42" stroke="url(#gold)" stroke-width="5" stroke-linecap="round"/>
  <circle cx="180" cy="35" r="9" fill="url(#gold)" stroke="#8f6a26" stroke-width="2.5"/>
  <path d="M132 110 q48 -26 96 0" fill="none" stroke="#e7c98a" stroke-width="3" stroke-linecap="round" opacity="0.6"/>
  ${win ? `<path d="M108 54 Q180 26 252 54" fill="none" stroke="#e7c98a" stroke-width="3" stroke-linecap="round" opacity="0.8"/><circle cx="180" cy="20" r="7" fill="#f0dca8"/>` : ''}
</svg>`;
}

function textureSvg() {
  const parts = [];
  for (let i = 0; i < 128; i += 16) {
    parts.push(`<path d="M${i} 0 L128 ${128 - i}" stroke="#e7c98a" stroke-opacity="0.08" stroke-width="1.5"/>`);
    parts.push(`<path d="M0 ${i} L${128 - i} 128" stroke="#e7c98a" stroke-opacity="0.06" stroke-width="1.5"/>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
    <rect width="128" height="128" fill="#173f34"/>
    ${parts.join('')}
    <g fill="#e7c98a" fill-opacity="0.09">
      <circle cx="20" cy="20" r="2"/><circle cx="84" cy="36" r="2"/><circle cx="44" cy="92" r="2"/><circle cx="108" cy="104" r="2"/>
    </g>
  </svg>`;
}

function sealIconSvg(ch, gold) {
  const bg = gold
    ? '<linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e7c98a"/><stop offset="1" stop-color="#b88f46"/></linearGradient>'
    : '<linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a7f69"/><stop offset="1" stop-color="#14523f"/></linearGradient>';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="56" height="56" viewBox="0 0 56 56">
    <defs>${bg}</defs>
    <rect x="4" y="4" width="48" height="48" rx="13" fill="url(#b)" stroke="#c9a96a" stroke-width="2.5"/>
    <rect x="8.5" y="8.5" width="39" height="39" rx="9" fill="none" stroke="#e7c98a" stroke-opacity="0.45" stroke-width="1.5"/>
    <text x="28" y="38" text-anchor="middle" font-family="${FONT}" font-weight="700" font-size="27" fill="${gold ? '#2b2620' : '#f0dca8'}">${ch}</text>
  </svg>`;
}

async function render(name, svgStr, rgbStep, aStep) {
  const w = Number(/width="(\d+)"/.exec(svgStr)[1]);
  const h = Number(/height="(\d+)"/.exec(svgStr)[1]);
  const img = await loadImage(Buffer.from(svgStr));
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h);
  const px = d.data;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] === 0) continue;
    px[i] = Math.min(255, Math.round(px[i] / rgbStep) * rgbStep);
    px[i + 1] = Math.min(255, Math.round(px[i + 1] / rgbStep) * rgbStep);
    px[i + 2] = Math.min(255, Math.round(px[i + 2] / rgbStep) * rgbStep);
    px[i + 3] = Math.min(255, Math.round(px[i + 3] / aStep) * aStep);
  }
  const buf = encodePngRGBA(w, h, px);
  writeFileSync(join(MAIN_OUT, name), buf);
  writeFileSync(join(PREVIEW, name), buf);
  console.log(`${name}: ${w}×${h} ${(buf.length / 1024).toFixed(1)} KiB`);
  return buf;
}

const ASSETS = [
  ['emblem-jade.png', emblemSvg(false), 20, 16],
  ['emblem-win.png', emblemSvg(true), 20, 16],
  ['texture-paper.png', textureSvg(), 16, 16],
  ['icon-rules.png', sealIconSvg('规', false), 8, 16],
  ['icon-history.png', sealIconSvg('绩', false), 8, 16],
  ['icon-counter.png', sealIconSvg('记', false), 8, 16],
  ['icon-gift.png', sealIconSvg('助', true), 8, 16],
  ['icon-settings.png', sealIconSvg('设', false), 8, 16],
];
for (const [name, svgStr, rgb, a] of ASSETS) await render(name, svgStr, rgb, a);


// 档位水印（方案 A）：金色印章式单字「闲/准/高/豪/尊」，80×80 透明底，覆盖旧宝石图。
const LEVEL_CHARS = ['闲', '准', '高', '豪', '尊'];
for (let i = 0; i < LEVEL_CHARS.length; i += 1) {
  const ch = LEVEL_CHARS[i];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="0 0 80 80">
    <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f0dca8"/><stop offset="1" stop-color="#c99a3e"/></linearGradient></defs>
    <circle cx="40" cy="40" r="34" fill="none" stroke="url(#g)" stroke-width="3" opacity="0.85"/>
    <circle cx="40" cy="40" r="28" fill="none" stroke="#e7c98a" stroke-width="1.5" opacity="0.5"/>
    <text x="40" y="53" text-anchor="middle" font-family="${FONT}" font-weight="700" font-size="42" fill="url(#g)">${ch}</text>
  </svg>`;
  await render(`level-emblem-${i + 1}.png`, svg, 8, 16);
}
