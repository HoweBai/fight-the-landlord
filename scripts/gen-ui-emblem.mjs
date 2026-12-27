/**
 * 雅致新中式新素材生成（2026-12-25 T2）：
 *  - apps/client/src/static/ui/emblem-jade.png / emblem-win.png  360×420 RGBA
 *  - apps/client/src/static/ui/texture-paper.png                 128×128 RGBA（整幅不透明）
 *  - apps/client/src/static/ui/icon-{rules,history,counter,gift,settings}.png 56×56 RGBA
 *    （2026-12-27 起为透明底金色线稿图形：奖杯/齿轮/书卷/双牌/礼盒，不烘焙汉字；
 *     其中 `icon-gift` 用于金色底的「领取救助」按钮，改用深墨线稿）
 * 2026-12-27：档位水印（level-emblem-1..5）已回滚为 `scripts/gen-ui-icons.mjs` 生成的
 * 无字彩色宝石，本脚本**不再生成**它们，避免重跑时把回滚结果再次覆盖成单字印章。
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

// gradientUnits=userSpaceOnUse：直线路径（竖线）bbox 宽/高为 0，objectBoundingBox 渐变会渲染成黑色。
const ENTRY_GOLD_DEFS =
  '<defs><linearGradient id="entryGold" gradientUnits="userSpaceOnUse" x1="0" y1="8" x2="0" y2="48"><stop offset="0" stop-color="#f7e3a8"/><stop offset="0.55" stop-color="#e7c98a"/><stop offset="1" stop-color="#b88f46"/></linearGradient></defs>';
const ENTRY_INK_DEFS =
  '<defs><linearGradient id="entryInk" gradientUnits="userSpaceOnUse" x1="0" y1="8" x2="0" y2="48"><stop offset="0" stop-color="#1f6b58"/><stop offset="1" stop-color="#113d33"/></linearGradient></defs>';
const entryStroke = (width = 4, paint = 'url(#entryGold)') =>
  `fill="none" stroke="${paint}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"`;

function entryIconSvg(kind) {
  const gearTeeth = Array.from(
    { length: 8 },
    (_, i) => `<path d="M28 8.5 V15.5" transform="rotate(${i * 45} 28 28)"/>`,
  ).join('');
  const shapes = {
    // 战绩：奖杯
    history: `<g ${entryStroke()}>
      <path d="M17 10 H39 V20 C39 28.5 33 33 28 33 C23 33 17 28.5 17 20 Z"/>
      <path d="M17 13 H11.5 V18 C11.5 23 14.8 26 19 26"/>
      <path d="M39 13 H44.5 V18 C44.5 23 41.2 26 37 26"/>
      <path d="M28 33 V41"/>
      <path d="M23 41 H33"/>
      <path d="M20 46 H36"/>
    </g>`,
    // 设置：齿轮
    settings: `<g ${entryStroke()}>
      <circle cx="28" cy="28" r="12.5"/>
      <circle cx="28" cy="28" r="4.5"/>
      ${gearTeeth}
    </g>`,
    // 规则：摊开的书卷
    rules: `<g ${entryStroke()}>
      <path d="M28 14 C23.5 10.5 17 10 11 12 V41 C17 39 23.5 39.5 28 43"/>
      <path d="M28 14 C32.5 10.5 39 10 45 12 V41 C39 39 32.5 39.5 28 43"/>
      <path d="M28 14 V43"/>
      <g stroke-width="3">
        <path d="M15.5 19.5 C18.5 18.8 21.5 19.1 24 20.5"/>
        <path d="M15.5 26.5 C18.5 25.8 21.5 26.1 24 27.5"/>
        <path d="M32 20.5 C34.5 19.1 37.5 18.8 40.5 19.5"/>
        <path d="M32 27.5 C34.5 26.1 37.5 25.8 40.5 26.5"/>
      </g>
    </g>`,
    // 记牌器：扇形双牌 + 牌面菱形
    counter: `<g ${entryStroke()}>
      <g transform="rotate(-9 18 28)">
        <rect x="8" y="14" width="20" height="28" rx="3.5"/>
      </g>
      <g transform="rotate(9 38 28)">
        <rect x="28" y="14" width="20" height="28" rx="3.5"/>
        <path d="M38 23.5 L42 28 L38 32.5 L34 28 Z" stroke-width="3"/>
      </g>
    </g>`,
    // 领取救助：礼盒（大厅 .lobby__relief 是金色底 ⇒ 深墨线稿，与按钮文字同色）
    gift: `<g ${entryStroke(4, 'url(#entryInk)')}>
      <rect x="9.5" y="17" width="37" height="7.5" rx="2.5"/>
      <path d="M12.5 24.5 V42.5 C12.5 44.5 14 46 16 46 H40 C42 46 43.5 44.5 43.5 42.5 V24.5"/>
      <path d="M28 17 V46"/>
      <path d="M28 17 C24 9.5 14 9.5 15.5 14.5 C16.5 18 22.5 18.5 28 17 Z"/>
      <path d="M28 17 C32 9.5 42 9.5 40.5 14.5 C39.5 18 33.5 18.5 28 17 Z"/>
    </g>`,
  };
  const defs = kind === 'gift' ? ENTRY_INK_DEFS : ENTRY_GOLD_DEFS;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="56" height="56" viewBox="0 0 56 56">${defs}${shapes[kind]}</svg>`;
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
  ['icon-rules.png', entryIconSvg('rules'), 8, 16],
  ['icon-history.png', entryIconSvg('history'), 8, 16],
  ['icon-counter.png', entryIconSvg('counter'), 8, 16],
  ['icon-gift.png', entryIconSvg('gift'), 8, 16],
  ['icon-settings.png', entryIconSvg('settings'), 8, 16],
];
for (const [name, svgStr, rgb, a] of ASSETS) await render(name, svgStr, rgb, a);
