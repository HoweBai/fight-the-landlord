/**
 * 方案 A「墨玉鎏金」既有素材重绘（2026-12-26）：
 * 仅保留经审查判定为"合理"的 7 张主题化素材：
 * session-free、close_btn、btn1/btn2、panel-blue/panel-orange、avatar-ring。
 *
 * 2026-12-26 复核：其余 b3335eb 批量重绘的 51 张素材（coin / countdown / jujsidai /
 * mode×8 / family×2 / wallet×2 / icon-* / more-* / settle×21 / count-tile×2 /
 * bid-badge / landlord-badge / icon-check / icon-warn）已全部回滚为 b3335eb 之前的版本，
 * 本脚本**不再生成**它们，避免重跑时把回滚结果再次覆盖。
 *
 * 原创 SVG → canvas → 通道量化 → 自写 PNG（同 gen-ui-emblem.mjs）。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { createCanvas, loadImage } from '@napi-rs/canvas';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MAIN = join(ROOT, 'apps', 'client', 'src', 'static', 'ui');
mkdirSync(MAIN, { recursive: true });

const FONT = "'Microsoft YaHei','SimHei','Microsoft YaHei UI',sans-serif";
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
const crc32 = (b) => {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i += 1) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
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

async function render(dir, name, svg, rgb = 12, a = 16) {
  const w = Number(/width="(\d+)"/.exec(svg)[1]);
  const h = Number(/height="(\d+)"/.exec(svg)[1]);
  const img = await loadImage(Buffer.from(svg));
  const c = createCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] === 0) continue;
    for (let k = 0; k < 3; k += 1) px[i + k] = Math.min(255, Math.round(px[i + k] / rgb) * rgb);
    px[i + 3] = Math.min(255, Math.round(px[i + 3] / a) * a);
  }
  writeFileSync(join(dir, name), encodePng(w, h, px));
}

const COLORS = {
  jade: ['#2a8a70', '#0f5f49'],
};

function seal(size, ch, color = 'jade', glyphColor) {
  const [c1, c2] = COLORS[color];
  const fg = glyphColor ?? '#f0e6cf';
  const r = Math.round(size * 0.22);
  const font = Math.round(size * (ch.length > 1 ? 0.42 : 0.58));
  const sw = Math.max(2, Math.round(size / 28));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <defs><linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs>
  <rect x="${sw}" y="${sw}" width="${size - sw * 2}" height="${size - sw * 2}" rx="${r}" fill="url(#b)" stroke="#c9a96a" stroke-width="${sw}"/>
  <rect x="${sw * 2.2}" y="${sw * 2.2}" width="${size - sw * 4.4}" height="${size - sw * 4.4}" rx="${Math.max(2, r - sw * 1.5)}" fill="none" stroke="#e7c98a" stroke-opacity="0.4" stroke-width="${Math.max(1, sw / 2)}"/>
  <text x="${size / 2}" y="${size * 0.66}" text-anchor="middle" font-family="${FONT}" font-weight="700" font-size="${font}" fill="${fg}">${ch}</text>
  </svg>`;
}

function circleBadge(size, fill1, fill2, stroke, inner) {
  const c = size / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <defs><radialGradient id="g" cx="0.35" cy="0.3" r="0.8"><stop offset="0" stop-color="${fill1}"/><stop offset="1" stop-color="${fill2}"/></radialGradient></defs>
  <circle cx="${c}" cy="${c}" r="${c - 2}" fill="url(#g)" stroke="${stroke}" stroke-width="${Math.max(2, size / 28)}"/>
  <circle cx="${c}" cy="${c}" r="${c * 0.8}" fill="none" stroke="${stroke}" stroke-opacity="0.45" stroke-width="${Math.max(1, size / 48)}"/>
  ${inner}
  </svg>`;
}

// 场次入口
await render(MAIN, 'session-free.png', seal(56, '免', 'jade'));

// 按钮底图（尺寸必须与 uni.scss 注释一致：245×82 / 241×79，不烘焙文字）
const buttonSvg = (w, h, label) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a8a70"/><stop offset="1" stop-color="#0f5f49"/></linearGradient></defs><rect x="3" y="3" width="${w - 6}" height="${h - 6}" rx="${Math.round(h * 0.22)}" fill="url(#b)" stroke="#c9a96a" stroke-width="3"/>${label ? `<text x="${w / 2}" y="${h * 0.65}" text-anchor="middle" font-family="${FONT}" font-weight="700" font-size="34" fill="#f0e6cf">${label}</text>` : ''}</svg>`;
await render(MAIN, 'btn1.png', buttonSvg(245, 82, ''), 16, 16);
await render(MAIN, 'btn2.png', buttonSvg(241, 79, ''), 16, 16);

// avatar-ring 256：透明中心金环
await render(MAIN, 'avatar-ring.png', `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f0dca8"/><stop offset="1" stop-color="#b88f46"/></linearGradient></defs>
  <circle cx="128" cy="128" r="116" fill="none" stroke="url(#g)" stroke-width="10"/>
  <circle cx="128" cy="128" r="102" fill="none" stroke="#e7c98a" stroke-width="2" opacity="0.55"/>
</svg>`, 8, 16);

// close_btn 72：金圆 ×
await render(MAIN, 'close_btn.png', circleBadge(72, '#e7c98a', '#b88f46', '#6f5320',
  `<text x="36" y="49" text-anchor="middle" font-family="${FONT}" font-weight="700" font-size="42" fill="#2b2620">×</text>`), 8, 16);

// panel 9-slice 126×126
const panelSvg = (c1, c2) => `<svg xmlns="http://www.w3.org/2000/svg" width="126" height="126" viewBox="0 0 126 126">
  <defs><linearGradient id="p" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs>
  <rect x="2" y="2" width="122" height="122" rx="24" fill="url(#p)" stroke="#c9a96a" stroke-width="4"/>
  <rect x="9" y="9" width="108" height="108" rx="18" fill="none" stroke="#e7c98a" stroke-opacity="0.5" stroke-width="2"/>
</svg>`;
await render(MAIN, 'panel-blue.png', panelSvg('#2a7f66', '#0f3a30'), 8, 16);
await render(MAIN, 'panel-orange.png', panelSvg('#a84838', '#6b271d'), 8, 16);

console.log('theme assets generated');
