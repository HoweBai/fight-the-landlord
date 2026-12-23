/**
 * UI 图标生成脚本（2026-12-23，P0–P2）。
 *
 * 用法（仓库根目录执行）：`node scripts/gen-ui-icons.mjs`
 *
 * 产物（共 30 张，均为 2× 设计像素 RGBA 透明底 PNG，不画任何文字）：
 *  - 主包 `apps/client/src/static/ui/`：mode-*.png ×8（80×80）、family-*.png ×2（64×64）、
 *    coin.png ×1（64×64；2026-12-24 货币图标）、level-emblem-{1..5}.png ×5（80×80）
 *  - 牌桌分包 `apps/client/src/pages/table/static/ui/icons/`：more-*.png ×3（56×56）、
 *    settle-*.png ×11（56×56）
 *
 * 实现：原创 SVG 模板 → @napi-rs/canvas 栅格化 → 通道量化（RGB 步长 8 / alpha 步长 16）
 *      → 自写 PNG 编码（node:zlib level 9，不引入新依赖）。同输入两次运行字节一致。
 * 视觉：徽章/图形全部脚本内定义；不依赖第三方素材或字体。换 AI/美术成品时同名覆盖即可。
 * 预览：联系表写到 .superpowers/ui-icons/preview/（gitignored，仅供目视走查）。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { createCanvas, loadImage } from '@napi-rs/canvas';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = join(SCRIPT_DIR, '..');
const MAIN_OUT = join(ROOT, 'apps', 'client', 'src', 'static', 'ui');
const TABLE_OUT = join(ROOT, 'apps', 'client', 'src', 'pages', 'table', 'static', 'ui', 'icons');
const PREVIEW_OUT = join(ROOT, '.superpowers', 'ui-icons', 'preview');
mkdirSync(MAIN_OUT, { recursive: true });
mkdirSync(TABLE_OUT, { recursive: true });
mkdirSync(PREVIEW_OUT, { recursive: true });

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function toHex([r, g, b]) {
  return '#' + [r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
}
function mix(hex, target, t) {
  const a = hexToRgb(hex);
  const b = hexToRgb(target);
  return toHex(a.map((v, i) => v + (b[i] - v) * t));
}
const lighten = (hex, t) => mix(hex, '#ffffff', t);
const darken = (hex, t) => mix(hex, '#000000', t);

const SHARED_DEFS = `
<linearGradient id="gold" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0" stop-color="#ffe9a3"/><stop offset="1" stop-color="#e6a52a"/>
</linearGradient>
<linearGradient id="cream" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0" stop-color="#fffdf5"/><stop offset="1" stop-color="#eddcb8"/>
</linearGradient>
<linearGradient id="flame" x1="0" y1="1" x2="0" y2="0">
  <stop offset="0" stop-color="#ff8a2a"/><stop offset="1" stop-color="#ffe98a"/>
</linearGradient>
<linearGradient id="bamboo" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0" stop-color="#9bf0a8"/><stop offset="1" stop-color="#2f9e63"/>
</linearGradient>
<linearGradient id="med" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0" stop-color="#4a1c1a"/><stop offset="1" stop-color="#1c0808"/>
</linearGradient>
<radialGradient id="glow" cx="0.3" cy="0.16" r="0.8">
  <stop offset="0" stop-color="#ffffff" stop-opacity="0.4"/>
  <stop offset="0.5" stop-color="#ffffff" stop-opacity="0.07"/>
  <stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
</radialGradient>
`;

function svg(size, body, defs = '', viewBox = size) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${viewBox} ${viewBox}"><defs>${SHARED_DEFS}${defs}</defs>${body}</svg>`;
}

// --- PNG encoder with channel quantization (keeps files small enough for budget) ---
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
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function star4(cx, cy, r) {
  return `M ${cx} ${cy - r} Q ${cx + r * 0.16} ${cy - r * 0.16} ${cx + r} ${cy} Q ${cx + r * 0.16} ${cy + r * 0.16} ${cx} ${cy + r} Q ${cx - r * 0.16} ${cy + r * 0.16} ${cx - r} ${cy} Q ${cx - r * 0.16} ${cy - r * 0.16} ${cx} ${cy - r} Z`;
}

function badge(color, motif) {
  const cTop = lighten(color, 0.36);
  const cBot = darken(color, 0.3);
  const defs = `<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="${cTop}"/><stop offset="0.52" stop-color="${color}"/><stop offset="1" stop-color="${cBot}"/>
  </linearGradient>`;
  const body = `
    <rect x="0" y="0" width="80" height="80" rx="20" fill="url(#bg)"/>
    <rect x="0" y="0" width="80" height="80" rx="20" fill="url(#glow)"/>
    <rect x="2.5" y="2.5" width="75" height="75" rx="17.5" fill="none" stroke="#ffffff" stroke-opacity="0.38" stroke-width="2"/>
    <path d="M14 8 C26 4 46 4 58 8" stroke="#ffffff" stroke-opacity="0.28" stroke-width="2.5" fill="none" stroke-linecap="round"/>
    <g transform="translate(0,1.6)" opacity="0.22">${motif.replace(/url\(#(cream|gold|flame|bamboo)\)/g, '#1a0b00').replace(/#fffdf5|#fff8e8/g, '#1a0b00')}</g>
    ${motif}
  `;
  return svg(80, body, defs);
}

function tile(cx, cy, w, h, rot = 0) {
  return `<g transform="rotate(${rot} ${cx} ${cy})">
    <rect x="${cx - w / 2 + 1}" y="${cy - h / 2 + 2}" width="${w}" height="${h}" rx="5" fill="#1a0b00" fill-opacity="0.22"/>
    <rect x="${cx - w / 2}" y="${cy - h / 2}" width="${w}" height="${h}" rx="5" fill="#f6e8cc"/>
    <rect x="${cx - w / 2 + 3.5}" y="${cy - h / 2 + 3.5}" width="${w - 7}" height="${h - 7}" rx="3" fill="#fffaf0"/>
  </g>`;
}

const flame = `<path d="M51 38 C45 33 47 24 52 17 C52 23 57 23 55.5 14 C65 22 65 34 58 39 C55.5 40.5 52.5 40.5 51 38 Z" fill="url(#flame)"/><path d="M53 36 C50 33 51 28 54 24 C54 28 57 28 56.5 24 C60.5 29 60 35 56.5 37 C55.5 37.5 54 37.5 53 36 Z" fill="#fff3c4" fill-opacity="0.85"/>`;
const waves = `<path d="M20 54 Q27 49 34 54 T48 54 T60 54" fill="none" stroke="#9be8ff" stroke-width="3.6" stroke-linecap="round"/><path d="M24 60 Q30 56 36 60 T48 60 T58 60" fill="none" stroke="#d6f5ff" stroke-width="2.6" stroke-linecap="round" stroke-opacity="0.9"/>`;
const redGem = `<rect x="29" y="35" width="18" height="18" rx="4" fill="#d63030"/><rect x="32" y="38" width="11" height="4" rx="2" fill="#ffffff" fill-opacity="0.4"/><rect x="29" y="35" width="18" height="18" rx="4" fill="none" stroke="#ff8a80" stroke-opacity="0.55" stroke-width="1.5"/>`;
const cardSuitFront = `<rect x="47" y="38" width="8" height="8" rx="1.5" transform="rotate(45 51 42)" fill="#d64545"/><circle cx="42" cy="30" r="2" fill="#d64545"/><circle cx="56" cy="54" r="2" fill="#d64545"/>`;

const MODE_ICONS = {
  'mode-ddz.png': badge(
    '#e08a2e',
    `<g transform="rotate(-15 30 47)"><rect x="18" y="29" width="24" height="36" rx="4" fill="#dfe9f7" stroke="#ffffff" stroke-opacity="0.6" stroke-width="1.5"/></g>
     <g transform="rotate(10 50 47)"><rect x="37" y="27" width="26" height="38" rx="4" fill="url(#cream)" stroke="#ffffff" stroke-opacity="0.65" stroke-width="1.5"/>${cardSuitFront}</g>
     <path d="M25 28 L27 14 L33.5 21 L40 10 L46.5 21 L53 14 L55 28 Z" fill="url(#gold)" stroke="#a86a12" stroke-width="1.2" stroke-linejoin="round"/>
     <rect x="24.5" y="26.5" width="31" height="6.5" rx="2.5" fill="#e8a92a" stroke="#a86a12" stroke-width="1"/>
     <circle cx="27.5" cy="16" r="2.1" fill="#fff8e8"/><circle cx="40" cy="12" r="2.1" fill="#fff8e8"/><circle cx="52.5" cy="16" r="2.1" fill="#fff8e8"/>`,
  ),
  'mode-pdk.png': badge(
    '#3f7fd6',
    `<g stroke="#ffd766" stroke-width="4.6" stroke-linecap="round"><path d="M10 28 H28"/><path d="M7 40 H25"/><path d="M12 52 H27"/></g>
     <g transform="rotate(-8 48 42)"><rect x="36" y="23" width="26" height="38" rx="4" fill="url(#cream)" stroke="#ffffff" stroke-opacity="0.65" stroke-width="1.5"/>${cardSuitFront}</g>`,
  ),
  'mode-xzdd.png': badge(
    '#c94d3a',
    `${tile(40, 44, 28, 42, -4)}<circle cx="40" cy="45" r="6.2" fill="#d64545"/><circle cx="38.2" cy="43.2" r="1.6" fill="#ffd0c8" fill-opacity="0.75"/>${flame}`,
  ),
  'mode-xlch.png': badge(
    '#a4467d',
    `${tile(40, 42, 28, 42, -4)}<circle cx="40" cy="43" r="6.2" fill="#2f86c9"/><circle cx="38.2" cy="41.2" r="1.6" fill="#cfeaff" fill-opacity="0.8"/>${waves}`,
  ),
  'mode-xzdd-hz.png': badge(
    '#c0392b',
    `${tile(38, 44, 28, 42, -4)}${redGem}${flame}`,
  ),
  'mode-xlch-hz.png': badge(
    '#7d3c98',
    `${tile(38, 42, 28, 42, -4)}<g transform="translate(0,4)">${redGem}</g>${waves}`,
  ),
  'mode-tdh.png': badge(
    '#2f9e7a',
    `<g transform="rotate(22 38 42)"><rect x="24" y="20" width="28" height="42" rx="5" fill="#f6e8cc"/><rect x="27.5" y="23.5" width="21" height="35" rx="3" fill="#fffaf0"/><circle cx="38" cy="41" r="5.6" fill="#2f9e7a"/><circle cx="36.2" cy="39.2" r="1.5" fill="#d6fff1" fill-opacity="0.8"/></g>
     <path d="${star4(58, 22, 11)}" fill="url(#gold)"/><path d="${star4(17, 58, 6)}" fill="#fff8e8" fill-opacity="0.95"/>`,
  ),
  'mode-sx.png': badge(
    '#c79a2e',
    `${tile(40, 42, 30, 44, 0)}<path d="M27 54 L35 38 L40 45 L45 34 L53 54 Z" fill="#2f8a5e"/><path d="M42.5 38.5 L45 34 L47.5 38.5 L45 41 Z" fill="#ffffff" fill-opacity="0.95"/><circle cx="33" cy="32" r="3.2" fill="#e6a52a"/>`,
  ),
};

const FAMILY_ICONS = {
  'family-poker.png': svg(
    64,
    `<g transform="translate(32 32) scale(1.16) translate(-32 -32)"><g transform="translate(0,2)" opacity="0.28">
       <g transform="rotate(-15 24 36)"><rect x="10" y="18" width="23" height="34" rx="3.5" fill="#0b2545"/></g>
       <g transform="rotate(10 41 36)"><rect x="28" y="14" width="25" height="36" rx="3.5" fill="#0b2545"/></g>
     </g>
     <g transform="rotate(-15 24 36)"><rect x="9" y="16" width="23" height="34" rx="3.5" fill="#d7e6f8" stroke="#8fb0d9" stroke-width="1.5"/></g>
     <g transform="rotate(10 41 34)"><rect x="27" y="13" width="25" height="36" rx="3.5" fill="url(#cream)" stroke="#ffffff" stroke-opacity="0.7" stroke-width="1.5"/>
       <rect x="36" y="27" width="8" height="8" rx="1.5" transform="rotate(45 40 31)" fill="#d64545"/>
       <circle cx="32.5" cy="20" r="2" fill="#d64545"/><circle cx="47" cy="43" r="2" fill="#d64545"/>
     </g></g>`,
  ),
  'family-mahjong.png': svg(
    64,
    `<g transform="translate(32 32) scale(1.14) translate(-32 -32)"><rect x="17" y="11" width="30" height="42" rx="5" fill="#1a0b00" fill-opacity="0.25"/>
     <rect x="16" y="9" width="30" height="42" rx="5" fill="#e9d7b0" stroke="#c9ae7a" stroke-width="1.5"/>
     <rect x="19.5" y="12.5" width="23" height="35" rx="3" fill="#fffaf0"/>
     <circle cx="31" cy="21" r="5" fill="#3fa36b"/><circle cx="24.5" cy="36" r="5" fill="#d64545"/><circle cx="37.5" cy="36" r="5" fill="#3f7fd6"/>
     <circle cx="29.5" cy="19.5" r="1.4" fill="#ffffff" fill-opacity="0.6"/><circle cx="23" cy="34.5" r="1.4" fill="#ffffff" fill-opacity="0.6"/><circle cx="36" cy="34.5" r="1.4" fill="#ffffff" fill-opacity="0.6"/></g>`,
  ),
};

function gearPath(cx, cy, teeth, rOuter, rRoot) {
  const pts = [];
  for (let i = 0; i < teeth; i += 1) {
    const step = (Math.PI * 2) / teeth;
    const a = i * step;
    const mk = (ang, r) => `${(cx + r * Math.cos(ang)).toFixed(2)} ${(cy + r * Math.sin(ang)).toFixed(2)}`;
    pts.push(mk(a - step * 0.28, rRoot));
    pts.push(mk(a - step * 0.16, rOuter));
    pts.push(mk(a + step * 0.16, rOuter));
    pts.push(mk(a + step * 0.28, rRoot));
  }
  return `M ${pts.join(' L ')} Z`;
}

const MORE_ICONS = {
  'more-bag.png': svg(
    56,
    `<g transform="translate(0,2)" opacity="0.25">
       <path d="M20 19 C20 8 36 8 36 19" stroke="#0b2545" stroke-width="4.5" stroke-linecap="round" fill="none"/>
       <rect x="11" y="18" width="34" height="30" rx="9" fill="#0b2545"/>
     </g>
     <path d="M20 19 C20 8 36 8 36 19" stroke="#fff8e8" stroke-width="4.5" stroke-linecap="round" fill="none"/>
     <rect x="11" y="16" width="34" height="32" rx="9" fill="url(#cream)" stroke="#fff3d6" stroke-opacity="0.5" stroke-width="1.5"/>
     <path d="M11 25 C19 21 37 21 45 25" stroke="#e6a52a" stroke-width="2.5" fill="none" stroke-opacity="0.8"/>
     <rect x="17" y="31" width="22" height="12" rx="4" fill="#ffd766" stroke="#c98f1c" stroke-width="1.2"/>
     <path d="M17 36 H39" stroke="#c98f1c" stroke-width="1.5" stroke-opacity="0.7"/>
     <circle cx="19" cy="27" r="2.2" fill="#e6a52a"/><circle cx="37" cy="27" r="2.2" fill="#e6a52a"/>`,
  ),
  'more-rules.png': svg(
    56,
    `<g transform="translate(0,2)" opacity="0.25">
       <path d="M8 16 C16 12 23 12 28 16 V44 C23 40 16 40 8 44 Z" fill="#0b2545"/>
       <path d="M48 16 C40 12 33 12 28 16 V44 C33 40 40 40 48 44 Z" fill="#0b2545"/>
     </g>
     <path d="M8 14 C16 10 23 10 28 14 V42 C23 38 16 38 8 42 Z" fill="url(#cream)" stroke="#fff3d6" stroke-opacity="0.5" stroke-width="1.5"/>
     <path d="M48 14 C40 10 33 10 28 14 V42 C33 38 40 38 48 42 Z" fill="#f3e4c4" stroke="#fff3d6" stroke-opacity="0.5" stroke-width="1.5"/>
     <path d="M28 14 V42" stroke="#e6a52a" stroke-width="2.5" stroke-linecap="round"/>
     <g stroke="#c9a45c" stroke-width="2" stroke-linecap="round" stroke-opacity="0.85">
       <path d="M13 21 C17 19.5 20 19.5 24 21"/><path d="M13 27 C17 25.5 20 25.5 24 27"/><path d="M13 33 C17 31.5 20 31.5 24 33"/>
       <path d="M32 21 C36 19.5 39 19.5 43 21"/><path d="M32 27 C36 25.5 39 25.5 43 27"/>
     </g>
     <path d="M41 11 V22 L44 19.5 L47 22 V11 Z" fill="#e6a52a" stroke="#b87814" stroke-width="1"/>`,
  ),
  'more-settings.png': svg(
    56,
    `<g transform="translate(0,2)" opacity="0.25">
       <path d="${gearPath(28, 28, 8, 22, 17)} M21 28 a7 7 0 1 0 14 0 a7 7 0 1 0 -14 0 Z" fill-rule="evenodd" fill="#0b2545"/>
     </g>
     <path d="${gearPath(28, 28, 8, 22, 17)} M21 28 a7 7 0 1 0 14 0 a7 7 0 1 0 -14 0 Z" fill-rule="evenodd" fill="url(#cream)" stroke="#fff3d6" stroke-opacity="0.5" stroke-width="1.2" stroke-linejoin="round"/>
     <circle cx="28" cy="28" r="10" fill="none" stroke="#ffd766" stroke-width="2.2"/>`,
  ),
};

function medallion(glyph) {
  return svg(
    56,
    `<circle cx="24" cy="24" r="22" fill="url(#med)"/>
     <circle cx="24" cy="24" r="21" fill="none" stroke="#d4a24c" stroke-width="2"/>
     <circle cx="24" cy="24" r="17.5" fill="none" stroke="#f5d98a" stroke-opacity="0.35" stroke-width="1"/>
     ${glyph}`,
    '',
    48,
  );
}

function burst(cx, cy, rOuter, rInner, points) {
  const pts = [];
  for (let i = 0; i < points * 2; i += 1) {
    const ang = (Math.PI * i) / points - Math.PI / 2;
    const r = i % 2 === 0 ? rOuter : rInner;
    pts.push(`${(cx + r * Math.cos(ang)).toFixed(2)} ${(cy + r * Math.sin(ang)).toFixed(2)}`);
  }
  return `M ${pts.join(' L ')} Z`;
}

const SETTLE_ICONS = {
  'settle-qingyise.png': medallion(
    `<rect x="11.5" y="12" width="6" height="24" rx="3" fill="url(#bamboo)"/>
     <rect x="21" y="12" width="6" height="24" rx="3" fill="url(#bamboo)"/>
     <rect x="30.5" y="12" width="6" height="24" rx="3" fill="url(#bamboo)"/>
     <g stroke="#f5e6c8" stroke-width="1.6" stroke-opacity="0.75">
       <path d="M12.5 20 H16.5"/><path d="M12.5 28 H16.5"/>
       <path d="M22 20 H26"/><path d="M22 28 H26"/>
       <path d="M31.5 20 H35.5"/><path d="M31.5 28 H35.5"/>
     </g>`,
  ),
  'settle-qidui.png': medallion(
    `<g fill="url(#cream)">
       <rect x="12" y="12.5" width="10" height="11" rx="2"/><rect x="26" y="12.5" width="10" height="11" rx="2"/>
       <rect x="12" y="25.5" width="10" height="11" rx="2"/><rect x="26" y="25.5" width="10" height="11" rx="2"/>
     </g>
     <g fill="#e6a52a">
       <circle cx="15" cy="18" r="1.4"/><circle cx="19" cy="18" r="1.4"/>
       <circle cx="29" cy="18" r="1.4"/><circle cx="33" cy="18" r="1.4"/>
       <circle cx="15" cy="31" r="1.4"/><circle cx="19" cy="31" r="1.4"/>
       <circle cx="29" cy="31" r="1.4"/><circle cx="33" cy="31" r="1.4"/>
     </g>`,
  ),
  'settle-gen.png': medallion(
    `<path d="M24 15 V31 M24 31 C20 34 17 36 14 41 M24 31 C28 34 31 36 34 41 M24 31 V42" stroke="#f5e6c8" stroke-width="3" stroke-linecap="round" fill="none"/>
     <path d="M24 16 C18 15 14 11 14 7 C19 7 23 10 24 16 Z" fill="#ffd873"/>
     <path d="M24 16 C30 15 34 11 34 7 C29 7 25 10 24 16 Z" fill="#ffd873"/>
     <circle cx="14" cy="41" r="2" fill="#f5e6c8"/><circle cx="34" cy="41" r="2" fill="#f5e6c8"/><circle cx="24" cy="42" r="2" fill="#f5e6c8"/>`,
  ),
  'settle-gangshangkaihua.png': medallion(
    `${[0, 72, 144, 216, 288]
      .map((a) => `<ellipse cx="24" cy="12" rx="4.2" ry="6.6" transform="rotate(${a} 24 21)" fill="url(#cream)"/>`)
      .join('')}
     <circle cx="24" cy="21" r="4" fill="#ffd873"/>
     <path d="M24 27 C24 33 27 35 26 41" stroke="#f5e6c8" stroke-width="2.6" stroke-linecap="round" fill="none"/>
     <ellipse cx="17.5" cy="36" rx="5.5" ry="3" transform="rotate(-35 17.5 36)" fill="#ffd873"/>`,
  ),
  'settle-haidilaoyue.png': medallion(
    `<path d="M30 10 A 10 10 0 1 0 37 26 A 8.2 8.2 0 1 1 30 10 Z" fill="#ffd873"/>
     <path d="M8 32 Q13 28 18 32 T28 32 T38 32" fill="none" stroke="#9be8ff" stroke-width="2.6" stroke-linecap="round"/>
     <path d="M12 38 Q17 34 22 38 T32 38" fill="none" stroke="#d6f5ff" stroke-width="2.2" stroke-linecap="round" stroke-opacity="0.9"/>`,
  ),
  'settle-shisanyao.png': medallion(
    `${Array.from({ length: 12 }, (_, i) => {
      const ang = (Math.PI * 2 * i) / 12 - Math.PI / 2;
      return `<circle cx="${(24 + 12.5 * Math.cos(ang)).toFixed(2)}" cy="${(24 + 12.5 * Math.sin(ang)).toFixed(2)}" r="1.8" fill="#f5e6c8"/>`;
    }).join('')}
     <path d="${star4(24, 24, 6.5)}" fill="#ffd873"/>`,
  ),
  'settle-duiduihu.png': medallion(
    `<g fill="url(#cream)" stroke="#d4a24c" stroke-width="1">
       <rect x="8" y="17" width="8.5" height="14" rx="2"/><rect x="19.75" y="17" width="8.5" height="14" rx="2"/><rect x="31.5" y="17" width="8.5" height="14" rx="2"/>
     </g>
     <g fill="#d64545">
       <circle cx="12.25" cy="24" r="1.9"/><circle cx="24" cy="24" r="1.9"/><circle cx="35.75" cy="24" r="1.9"/>
     </g>`,
  ),
  'settle-pinghu.png': medallion(
    `<path d="${star4(24, 24, 13)}" fill="#ffd873"/>
     <path d="${star4(35, 13, 4.5)}" fill="#f5e6c8"/>
     <path d="${star4(13, 36, 3.5)}" fill="#f5e6c8"/>`,
  ),
  'settle-qiangganghu.png': medallion(
    `<path d="M28 8 L14 27 H22 L18 40 L34 20 H26 L31 8 Z" fill="#ffd873" stroke="#b87814" stroke-width="1.2" stroke-linejoin="round"/>
     <path d="M25.5 13 L19 23" stroke="#fff6d8" stroke-width="1.5" stroke-linecap="round" stroke-opacity="0.8"/>`,
  ),
  'settle-zimo.png': medallion(
    `${(() => {
      const pts = [];
      for (let i = 0; i <= 140; i += 1) {
        const t = i / 140;
        const ang = t * Math.PI * 2 * 2.3;
        const r = 1.6 + t * 12.2;
        pts.push(`${(24 + r * Math.cos(ang)).toFixed(2)} ${(24 + r * Math.sin(ang)).toFixed(2)}`);
      }
      return `<path d="M ${pts.join(' L ')}" fill="none" stroke="#f5e6c8" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>`;
    })()}
     <circle cx="24" cy="24" r="2.6" fill="#ffd873"/>`,
  ),
  'settle-dianpao.png': medallion(
    `<path d="${burst(24, 24, 16.5, 9.5, 8)}" fill="#ffd873" stroke="#c98f1c" stroke-width="1" stroke-linejoin="round"/>
     <circle cx="24" cy="24" r="5.4" fill="#f5e6c8"/>
     <circle cx="24" cy="24" r="2.4" fill="#e6a52a"/>`,
  ),
  'settle-daiyaojiu.png': medallion(
    `<g fill="url(#cream)" stroke="#d4a24c" stroke-width="1">
       <rect x="8" y="13" width="13" height="22" rx="2.5"/><rect x="27" y="13" width="13" height="22" rx="2.5"/>
     </g>
     <circle cx="14.5" cy="24" r="4" fill="#d64545"/>
     <g fill="#d64545">
       <circle cx="30.2" cy="20" r="1.3"/><circle cx="33.5" cy="20" r="1.3"/><circle cx="36.8" cy="20" r="1.3"/>
       <circle cx="30.2" cy="24" r="1.3"/><circle cx="33.5" cy="24" r="1.3"/><circle cx="36.8" cy="24" r="1.3"/>
       <circle cx="30.2" cy="28" r="1.3"/><circle cx="33.5" cy="28" r="1.3"/><circle cx="36.8" cy="28" r="1.3"/>
     </g>`,
  ),
  'settle-qingdui.png': medallion(
    `<g fill="#2f9e63" stroke="#d6ffe0" stroke-width="1">
       <rect x="8" y="15" width="8.5" height="18" rx="2"/><rect x="19.75" y="15" width="8.5" height="18" rx="2"/><rect x="31.5" y="15" width="8.5" height="18" rx="2"/>
     </g>
     <g fill="#ffd873">
       <circle cx="12.25" cy="24" r="1.7"/><circle cx="24" cy="24" r="1.7"/><circle cx="35.75" cy="24" r="1.7"/>
     </g>`,
  ),
  'settle-jiangdui.png': medallion(
    `<g transform="rotate(-8 17 26)"><rect x="9" y="15" width="13" height="21" rx="2.5" fill="url(#cream)" stroke="#ffd873" stroke-width="1.6"/></g>
     <g transform="rotate(8 31 26)"><rect x="26" y="15" width="13" height="21" rx="2.5" fill="url(#cream)" stroke="#ffd873" stroke-width="1.6"/></g>
     <path d="${star4(24, 25, 7)}" fill="#ffd873" stroke="#b87814" stroke-width="0.8"/>`,
  ),
  'settle-jingoudiao.png': medallion(
    `<path d="M24 8 V24 C24 32 18 37 13 33 C10 30 11 25 16 24" fill="none" stroke="#ffd873" stroke-width="3" stroke-linecap="round"/>
     <circle cx="16" cy="24" r="2.2" fill="#f5e6c8"/>
     <path d="${star4(33, 20, 8)}" fill="url(#cream)"/>
     <path d="M29 28 C33 26 38 29 39 34 C35 34 31 33 29 30 Z" fill="#ffd873" fill-opacity="0.9"/>`,
  ),
  'settle-gangshangpao.png': medallion(
    `<g transform="rotate(-28 24 30)">
       <rect x="17" y="17" width="14" height="27" rx="4" fill="#d64545" stroke="#f5e6c8" stroke-width="1.5"/>
       <path d="M24 17 V9" stroke="#f5e6c8" stroke-width="2" stroke-linecap="round"/>
     </g>
     <path d="${burst(37, 15, 9, 4.5, 6)}" fill="#ffd873"/>
     <circle cx="37" cy="15" r="2.6" fill="#fff3b0"/>`,
  ),
  'settle-duanyaojiu.png': medallion(
    `<g fill="url(#cream)" stroke="#d4a24c" stroke-width="1" fill-opacity="0.75">
       <rect x="8" y="13" width="12" height="22" rx="2.5"/><rect x="28" y="13" width="12" height="22" rx="2.5"/>
     </g>
     <circle cx="14" cy="24" r="3.4" fill="#d64545" fill-opacity="0.8"/>
     <g fill="#d64545" fill-opacity="0.8">
       <circle cx="31" cy="20" r="1.1"/><circle cx="34" cy="20" r="1.1"/><circle cx="37" cy="20" r="1.1"/>
       <circle cx="31" cy="24" r="1.1"/><circle cx="34" cy="24" r="1.1"/><circle cx="37" cy="24" r="1.1"/>
       <circle cx="31" cy="28" r="1.1"/><circle cx="34" cy="28" r="1.1"/><circle cx="37" cy="28" r="1.1"/>
     </g>
     <path d="M9 39 L39 9" stroke="#ff8a80" stroke-width="4.2" stroke-linecap="round"/>`,
  ),
  'settle-meigang.png': medallion(
    `<rect x="10" y="22" width="28" height="4" rx="2" fill="#f5e6c8"/>
     <g fill="url(#cream)" stroke="#d4a24c" stroke-width="1">
       <rect x="9" y="14" width="5.5" height="20" rx="2"/><rect x="16" y="17" width="4.5" height="14" rx="2"/>
       <rect x="27.5" y="17" width="4.5" height="14" rx="2"/><rect x="33.5" y="14" width="5.5" height="20" rx="2"/>
     </g>
     <circle cx="24" cy="24" r="2.2" fill="#ffd873"/>`,
  ),
  'settle-shibaluohan.png': medallion(
    `<path d="M24 7 L35 18 H13 Z" fill="#ffd873"/>
     <rect x="18" y="17" width="12" height="5" rx="1.5" fill="#f5e6c8"/>
     <path d="M24 20 L39 29 H9 Z" fill="#ffd873"/>
     <rect x="19.5" y="28" width="9" height="5" rx="1.5" fill="#f5e6c8"/>
     <rect x="13" y="33" width="22" height="5" rx="2" fill="#ffd873" stroke="#c98f1c" stroke-width="0.8"/>`,
  ),
  'settle-tianhu.png': medallion(
    `<g stroke="#ffd873" stroke-width="2" stroke-linecap="round">
       <path d="M24 8 V12"/><path d="M12 12 L15 15"/><path d="M36 12 L33 15"/>
     </g>
     <circle cx="24" cy="22" r="8.5" fill="#ffd873" stroke="#fff3b0" stroke-width="1.5"/>
     <path d="M9 35 C12 31 16 31 18 34 C20 31 25 31 27 34 C30 31 35 32 37 36 H9 Z" fill="url(#cream)"/>`,
  ),
  'settle-dihu.png': medallion(
    `<path d="${star4(24, 12, 6)}" fill="#ffd873"/>
     <path d="M6 37 L17 23 L24 30 L32 20 L42 37 Z" fill="url(#cream)" stroke="#d4a24c" stroke-width="1"/>
     <path d="M6 39 H42" stroke="#ffd873" stroke-width="2.4" stroke-linecap="round"/>`,
  ),
};

const LEVEL_TONES = ['#3fa36b', '#3f7fd6', '#8a5bd6', '#e08a2e', '#d25555'];
const LEVEL_ICONS = {};
LEVEL_TONES.forEach((color, i) => {
  const ll = lighten(color, 0.55);
  const l = lighten(color, 0.32);
  const d = darken(color, 0.26);
  const dd = darken(color, 0.42);
  LEVEL_ICONS[`level-emblem-${i + 1}.png`] = svg(
    80,
    `<g stroke-linejoin="round">
       <path d="M18 30 L30 14 H50 L62 30 L40 68 Z" fill="${color}"/>
       <path d="M18 30 L30 14 L35 30 Z" fill="${ll}"/>
       <path d="M30 14 H50 L46 30 H35 Z" fill="${l}"/>
       <path d="M50 14 L62 30 L46 30 Z" fill="${d}"/>
       <path d="M18 30 H35 L40 68 Z" fill="${color}"/>
       <path d="M46 30 H62 L40 68 Z" fill="${dd}"/>
       <path d="M35 30 H46 L40 68 Z" fill="${l}"/>
       <path d="M18 30 L30 14 H50 L62 30 L40 68 Z" fill="none" stroke="#ffffff" stroke-opacity="0.5" stroke-width="2"/>
       <path d="M35 30 H46" stroke="#ffffff" stroke-opacity="0.4" stroke-width="1.6"/>
       <path d="${star4(59, 15, 5.5)}" fill="#ffffff" fill-opacity="0.9"/>
     </g>`,
  );
});

/** 货币图标（2026-12-24 替换旧金豆 dou.png）：圆金币 + 内圈 + 星纹 + 高光，2× 设计尺寸 64×64（显示 32px）。 */
const COIN_DEFS = `
<radialGradient id="coinGold" cx="0.34" cy="0.28" r="0.85">
  <stop offset="0" stop-color="#fff8d0"/><stop offset="0.42" stop-color="#ffd766"/>
  <stop offset="0.82" stop-color="#e6a52a"/><stop offset="1" stop-color="#b87814"/>
</radialGradient>
<linearGradient id="coinInner" x1="0" y1="0" x2="0.6" y2="1">
  <stop offset="0" stop-color="#ffe28a"/><stop offset="1" stop-color="#d9941f"/>
</linearGradient>`;
const COIN_ICONS = {
  'coin.png': svg(
    64,
    `<circle cx="32" cy="34" r="27" fill="#0b2545" fill-opacity="0.28"/>
     <circle cx="32" cy="31" r="27" fill="url(#coinGold)"/>
     <circle cx="32" cy="31" r="24.2" fill="none" stroke="#a86a12" stroke-width="2.2" stroke-opacity="0.85"/>
     <circle cx="32" cy="31" r="21.6" fill="url(#coinInner)" stroke="#fff3b0" stroke-opacity="0.75" stroke-width="1.6"/>
     <path d="M32 20 L35.6 27.4 L43 31 L35.6 34.6 L32 42 L28.4 34.6 L21 31 L28.4 27.4 Z" fill="#fff4bc" stroke="#b87814" stroke-width="1.2" stroke-linejoin="round"/>
     <path d="M32 24 L33.8 29.2 L39 31 L33.8 32.8 L32 38 L30.2 32.8 L25 31 L30.2 29.2 Z" fill="#ffd766" fill-opacity="0.9"/>
     <path d="M12.5 22.5 A 22 22 0 0 1 33 9.8" fill="none" stroke="#ffffff" stroke-opacity="0.65" stroke-width="3.2" stroke-linecap="round"/>
     <path d="${star4(51.5, 12.5, 4.2)}" fill="#fffbe8" fill-opacity="0.9"/>`,
    COIN_DEFS,
  ),
};

/** 2026-12-24 UI 细节片：主包新增小素材（场次/字符图标/钱包/空态）。 */
const EXTRA_MAIN_ICONS = {
  'session-free.png': svg(
    56,
    `<g transform="rotate(-8 28 28)">
       <rect x="7" y="16" width="42" height="24" rx="5" fill="url(#cream)" stroke="#ffd766" stroke-width="2.5"/>
       <path d="M19 17 V39" stroke="#c9a45c" stroke-width="2" stroke-dasharray="3 3"/>
       <path d="${star4(34, 28, 8)}" fill="url(#gold)" stroke="#b87814" stroke-width="1"/>
     </g>`,
  ),
  'icon-hourglass.png': svg(
    56,
    `<rect x="14" y="8" width="28" height="5.5" rx="2.7" fill="url(#gold)" stroke="#b87814" stroke-width="1"/>
     <rect x="14" y="42.5" width="28" height="5.5" rx="2.7" fill="url(#gold)" stroke="#b87814" stroke-width="1"/>
     <path d="M17 14 C17 24 26 26 28 28 C26 30 17 32 17 42 H39 C39 32 30 30 28 28 C30 26 39 24 39 14 Z" fill="url(#cream)" stroke="#ffd766" stroke-width="2"/>
     <path d="M20.5 37 C23 33 26 31.5 28 28.5 C30 31.5 33 33 35.5 37 Z" fill="#ffd766"/>
     <path d="M22.5 18.5 H33.5 C32.5 22.5 29.5 24.5 28 25.5 C26.5 24.5 23.5 22.5 22.5 18.5 Z" fill="#ffd766" fill-opacity="0.95"/>`,
  ),
  'icon-sparkle.png': svg(
    56,
    `<path d="${star4(23, 27, 15)}" fill="url(#gold)" stroke="#b87814" stroke-width="1"/>
     <path d="${star4(42, 15, 8)}" fill="url(#cream)"/>
     <path d="${star4(41, 41, 6)}" fill="url(#cream)" fill-opacity="0.9"/>
     <circle cx="12" cy="44" r="2.2" fill="#fff8e8" fill-opacity="0.9"/>`,
  ),
  'icon-info.png': svg(
    40,
    `<g transform="translate(0,1.4)" opacity="0.3" fill="#0b2545">
       <circle cx="20" cy="11" r="3.1"/>
       <rect x="17.4" y="16.5" width="5.2" height="13.5" rx="2.6"/>
     </g>
     <circle cx="20" cy="20" r="16" fill="none" stroke="#bfe0ff" stroke-opacity="0.55" stroke-width="2"/>
     <circle cx="20" cy="11" r="3.1" fill="#fff8e8"/>
     <rect x="17.4" y="16.5" width="5.2" height="13.5" rx="2.6" fill="#fff8e8"/>`,
  ),
  'icon-close.png': svg(
    56,
    `<circle cx="28" cy="28" r="21" fill="none" stroke="#bfe0ff" stroke-opacity="0.35" stroke-width="1.6"/>
     <g transform="translate(0,1.6)" opacity="0.25" stroke-linecap="round"><path d="M17 17 L39 39" stroke="#0b2545" stroke-width="7"/><path d="M39 17 L17 39" stroke="#0b2545" stroke-width="7"/></g>
     <g stroke-linecap="round"><path d="M17 17 L39 39" stroke="#fff8e8" stroke-width="6"/><path d="M39 17 L17 39" stroke="#fff8e8" stroke-width="6"/></g>`,
  ),
  'icon-lock.png': svg(
    48,
    `<path d="M15 22 V16 C15 9 19 6 24 6 C29 6 33 9 33 16 V22" fill="none" stroke="url(#gold)" stroke-width="4.6" stroke-linecap="round"/>
     <rect x="10" y="21" width="28" height="20" rx="5" fill="url(#gold)" stroke="#b87814" stroke-width="1.5"/>
     <circle cx="24" cy="29" r="3" fill="#5a2a08"/>
     <rect x="22.4" y="30" width="3.2" height="6" rx="1.6" fill="#5a2a08"/>`,
  ),
  'icon-offline.png': svg(
    96,
    `<g fill="none" stroke="#bfe0ff" stroke-width="6" stroke-linecap="round">
       <path d="M30 48 Q48 34 66 48"/>
       <path d="M21 39 Q48 18 75 39" stroke-opacity="0.9"/>
       <path d="M12 30 Q48 6 84 30" stroke-opacity="0.75"/>
     </g>
     <circle cx="48" cy="61" r="5" fill="#eaf4ff"/>
     <path d="M20 20 L76 76" stroke="#ff8a80" stroke-width="7" stroke-linecap="round"/>
     <path d="M20 20 L76 76" stroke="#fff8e8" stroke-width="2" stroke-linecap="round" stroke-opacity="0.5"/>`,
  ),
  'empty-state.png': svg(
    192,
    `<circle cx="96" cy="96" r="74" fill="#143a68" fill-opacity="0.35" stroke="#7fb6ff" stroke-opacity="0.22" stroke-width="2" stroke-dasharray="8 10"/>
     <g transform="rotate(-12 84 100)">
       <rect x="60" y="64" width="46" height="66" rx="7" fill="#1d4f8c" stroke="#7fb6ff" stroke-opacity="0.45" stroke-width="2.5"/>
       <rect x="68" y="76" width="30" height="42" rx="4" fill="#143a68" fill-opacity="0.7"/>
     </g>
     <g transform="rotate(10 112 98)">
       <rect x="90" y="62" width="48" height="68" rx="7" fill="#0b2545" stroke="#ffd766" stroke-opacity="0.55" stroke-width="2.5"/>
       <path d="M114 82 L122 96 L114 110 L106 96 Z" fill="#ffd766" fill-opacity="0.65"/>
     </g>
     <path d="${star4(150, 56, 9)}" fill="#ffd766" fill-opacity="0.8"/>
     <path d="${star4(42, 132, 6)}" fill="#bfe0ff" fill-opacity="0.6"/>`,
  ),
  'wallet-recharge.png': svg(
    64,
    `<circle cx="27" cy="32" r="20" fill="url(#coinGold)" stroke="#b87814" stroke-width="2"/>
     <circle cx="27" cy="32" r="15.5" fill="none" stroke="#fff3b0" stroke-opacity="0.7" stroke-width="1.8"/>
     <path d="${star4(27, 32, 8)}" fill="#fff4bc" stroke="#b87814" stroke-width="1"/>
     <circle cx="48" cy="47" r="12" fill="#2f9e63" stroke="#fff8e8" stroke-width="2.2"/>
     <path d="M48 41 V53 M42 47 H54" stroke="#fff8e8" stroke-width="3.4" stroke-linecap="round"/>`,
    COIN_DEFS,
  ),
  'wallet-withdraw.png': svg(
    64,
    `<circle cx="27" cy="32" r="20" fill="url(#coinGold)" stroke="#b87814" stroke-width="2"/>
     <circle cx="27" cy="32" r="15.5" fill="none" stroke="#fff3b0" stroke-opacity="0.7" stroke-width="1.8"/>
     <path d="${star4(27, 32, 8)}" fill="#fff4bc" stroke="#b87814" stroke-width="1"/>
     <circle cx="48" cy="47" r="12" fill="#3f7fd6" stroke="#fff8e8" stroke-width="2.2"/>
     <path d="M48 53 V42 M43 47 L48 41.5 L53 47" fill="none" stroke="#fff8e8" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>`,
    COIN_DEFS,
  ),

  'texture-panel.png': svg(
    128,
    `<g fill="none" stroke="#ffffff" stroke-opacity="0.055" stroke-width="1.5">
       ${[0, 32, 64, 96, 128].map((o) => `<path d="M ${o} 0 L ${o + 128} 128"/><path d="M ${o} 0 L ${o - 128} 128"/>`).join('')}
     </g>
     <g fill="none" stroke="#ffd766" stroke-opacity="0.075" stroke-width="1.2">
       <path d="M0 64 H128 M64 0 V128"/>
     </g>
     ${[[0, 0], [64, 0], [0, 64], [64, 64]].map(([x, y]) => `<path d="${star4(x, y, 3.4)}" fill="#ffd766" fill-opacity="0.1"/>`).join('')}
     ${[[32, 32], [96, 32], [32, 96], [96, 96]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.4" fill="#9bc4ff" fill-opacity="0.07"/>`).join('')}`,
  ),
};

/** 2026-12-24：牌桌听牌提示图标（走 tableAsset('ui/icons/...')）。 */
const TABLE_HINT_ICONS = {
  'icon-check.png': svg(
    48,
    `<circle cx="24" cy="24" r="20" fill="#2f9e63" stroke="#d6ffe0" stroke-width="2.5"/>
     <path d="M14 24 L21 31 L34 17" fill="none" stroke="#ffffff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`,
  ),
  'icon-warn.png': svg(
    48,
    `<path d="M24 6 L45 41 H3 Z" fill="#e08a2e" stroke="#ffe9a3" stroke-width="2.5" stroke-linejoin="round"/>
     <rect x="21.5" y="18" width="5" height="13" rx="2.5" fill="#fff8e8"/>
     <circle cx="24" cy="35.5" r="2.8" fill="#fff8e8"/>`,
  ),
};

const GROUPS = [
  { dir: MAIN_OUT, icons: { ...MODE_ICONS, ...FAMILY_ICONS, ...COIN_ICONS, ...LEVEL_ICONS, ...EXTRA_MAIN_ICONS } },
  { dir: TABLE_OUT, icons: { ...TABLE_HINT_ICONS, ...MORE_ICONS, ...SETTLE_ICONS } },
];
const ALL = { ...MODE_ICONS, ...FAMILY_ICONS, ...COIN_ICONS, ...EXTRA_MAIN_ICONS, ...TABLE_HINT_ICONS, ...MORE_ICONS, ...SETTLE_ICONS, ...LEVEL_ICONS };

const QUANT_RGB = 8;
const QUANT_A = 16;
/** 个别大面积插画用更粗的通道量化以控体积（其余默认 8）。 */
const QUANT_RGB_BY_FILE = { 'empty-state.png': 24, 'wallet-recharge.png': 16, 'wallet-withdraw.png': 16, 'icon-offline.png': 16 };
async function render(name, svgStr, outDir) {
  const m = /width="(\d+)"/.exec(svgStr);
  const size = Number(m[1]);
  const img = await loadImage(Buffer.from(svgStr));
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, size, size);
  const d = ctx.getImageData(0, 0, size, size);
  const px = d.data;
  const q = QUANT_RGB_BY_FILE[name] ?? QUANT_RGB;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] === 0) continue;
    px[i] = Math.min(255, Math.round(px[i] / q) * q);
    px[i + 1] = Math.min(255, Math.round(px[i + 1] / q) * q);
    px[i + 2] = Math.min(255, Math.round(px[i + 2] / q) * q);
    px[i + 3] = Math.min(255, Math.round(px[i + 3] / QUANT_A) * QUANT_A);
  }
  const buf = encodePngRGBA(size, size, px);
  writeFileSync(join(outDir, name), buf);
  return buf;
}

const rendered = {};
let totalMain = 0;
let totalTable = 0;
for (const group of GROUPS) {
  const label = group.dir === MAIN_OUT ? 'main' : 'table';
  let groupTotal = 0;
  for (const [name, s] of Object.entries(group.icons)) {
    const buf = await render(name, s, group.dir);
    rendered[name] = buf;
    groupTotal += buf.length;
  }
  if (label === 'main') totalMain = groupTotal;
  else totalTable = groupTotal;
  console.log(`[${label}] ${Object.keys(group.icons).length} files, ${(groupTotal / 1024).toFixed(1)} KiB`);
}
const total = totalMain + totalTable;
console.log('TOTAL', Object.keys(ALL).length, 'files,', total, 'bytes', (total / 1024).toFixed(1), 'KiB');

// Contact sheets: 2x native + 1x (closest to real display)
async function sheet(scale, outName) {
  const rows = [
    Object.keys(MODE_ICONS),
    [...Object.keys(FAMILY_ICONS), ...Object.keys(COIN_ICONS)],
    Object.keys(EXTRA_MAIN_ICONS),
    Object.keys(MORE_ICONS),
    Object.keys(TABLE_HINT_ICONS),
    [...Object.keys(LEVEL_ICONS), ...Object.keys(SETTLE_ICONS).slice(0, 5)],
    Object.keys(SETTLE_ICONS).slice(5),
  ];
  const cell = Math.ceil(80 * scale) + 16;
  const cols = 16;
  const w = cols * cell + 16;
  const h = rows.length * cell + 16;
  const c = createCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#143a68';
  ctx.fillRect(0, 0, w, h);
  for (let r = 0; r < rows.length; r += 1) {
    for (let i = 0; i < rows[r].length; i += 1) {
      const name = rows[r][i];
      const img = await loadImage(rendered[name]);
      const size = img.width * scale;
      const x = 16 + i * cell + (cell - 16 - size) / 2;
      const y = 16 + r * cell + (cell - 16 - size) / 2;
      ctx.drawImage(img, x, y, size, size);
    }
  }
  writeFileSync(join(PREVIEW_OUT, outName), c.toBuffer('image/png'));
}
await sheet(1, 'sheet-2x.png');
await sheet(0.5, 'sheet-1x.png');
console.log('sheets written');

