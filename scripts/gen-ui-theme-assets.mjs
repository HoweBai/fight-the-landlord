/**
 * 方案 A「墨玉鎏金」既有素材重绘（2026-12-26）：
 * 重绘 static/ui 与 pages/table/static/ui 下的旧彩色/旧红金素材（同名覆盖、尺寸不变）：
 * mode/family/coin/session/icon/wallet/empty-state、panel/jujsidai、countdown/close_btn/
 * bid-badge/landlord-badge/count-tile/avatar-ring/btn1/btn2、more/settle/icon-check/warn。
 * 原创 SVG → canvas → 通道量化 → 自写 PNG（同 gen-ui-emblem.mjs）。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { createCanvas, loadImage } from '@napi-rs/canvas';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MAIN = join(ROOT, 'apps', 'client', 'src', 'static', 'ui');
const TABLE_ICONS = join(ROOT, 'apps', 'client', 'src', 'pages', 'table', 'static', 'ui', 'icons');
mkdirSync(MAIN, { recursive: true });
mkdirSync(TABLE_ICONS, { recursive: true });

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
  gold: ['#e7c98a', '#b88f46'],
  vermilion: ['#b85a48', '#8a3427'],
  azure: ['#4a7fa8', '#2c5573'],
  violet: ['#6e5a8c', '#4a3a62'],
  wood: ['#a97a4a', '#5a3d29'],
  ink: ['#2a3a36', '#14211e'],
};

function seal(size, ch, color = 'jade', glyphColor) {
  const [c1, c2] = COLORS[color];
  const fg = glyphColor ?? (color === 'gold' ? '#113d33' : '#f0e6cf');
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

const MODES = [
  ['mode-ddz.png', '斗', 'gold'], ['mode-xzdd.png', '血', 'vermilion'], ['mode-xlch.png', '流', 'violet'],
  ['mode-xzdd-hz.png', '中', 'vermilion'], ['mode-xlch-hz.png', '红', 'violet'], ['mode-tdh.png', '推', 'jade'],
  ['mode-sx.png', '晋', 'gold'], ['mode-pdk.png', '跑', 'azure'],
];
for (const [name, ch, color] of MODES) await render(MAIN, name, seal(80, ch, color));
await render(MAIN, 'family-poker.png', seal(64, '扑', 'jade'));
await render(MAIN, 'family-mahjong.png', seal(64, '麻', 'jade'));
await render(MAIN, 'session-free.png', seal(56, '免', 'jade'));
await render(MAIN, 'wallet-recharge.png', seal(64, '充', 'jade'));
await render(MAIN, 'wallet-withdraw.png', seal(64, '提', 'gold', '#113d33'));
const buttonSvg = (w, h, label) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a8a70"/><stop offset="1" stop-color="#0f5f49"/></linearGradient></defs><rect x="3" y="3" width="${w - 6}" height="${h - 6}" rx="${Math.round(h * 0.22)}" fill="url(#b)" stroke="#c9a96a" stroke-width="3"/>${label ? `<text x="${w / 2}" y="${h * 0.65}" text-anchor="middle" font-family="${FONT}" font-weight="700" font-size="34" fill="#f0e6cf">${label}</text>` : ''}</svg>`;
await render(MAIN, 'btn1.png', buttonSvg(245, 82, ''), 16, 16);
await render(MAIN, 'btn2.png', buttonSvg(241, 79, ''), 16, 16);

// 主包图标（尺寸沿用 ui-icons.test 尺寸表）
await render(MAIN, 'icon-hourglass.png', seal(56, '时', 'gold', '#113d33'));
await render(MAIN, 'icon-sparkle.png', seal(56, '闪', 'jade'));
await render(MAIN, 'icon-info.png', seal(40, 'i', 'azure'));
await render(MAIN, 'icon-close.png', seal(56, '×', 'ink'));
await render(MAIN, 'icon-lock.png', seal(48, '锁', 'gold', '#113d33'));
await render(MAIN, 'icon-offline.png', seal(96, '断', 'ink'));

// 金币
const coinSvg = circleBadge(64, '#f0dca8', '#b88f46', '#6f5320',
  `<text x="32" y="43" text-anchor="middle" font-family="${FONT}" font-weight="700" font-size="32" fill="#5a4218">宝</text>`);
await render(MAIN, 'coin.png', coinSvg, 8, 16);

// empty-state 192：玉牌印徽风格
await render(MAIN, 'empty-state.png', `<svg xmlns="http://www.w3.org/2000/svg" width="192" height="192" viewBox="0 0 192 192">
  <defs><linearGradient id="j" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a8a70"/><stop offset="1" stop-color="#0f5f49"/></linearGradient></defs>
  <circle cx="96" cy="96" r="86" fill="none" stroke="#c9a96a" stroke-width="4" opacity="0.7"/>
  <rect x="52" y="34" width="88" height="124" rx="14" fill="url(#j)" stroke="#c9a96a" stroke-width="4"/>
  <text x="96" y="124" text-anchor="middle" font-family="${FONT}" font-weight="700" font-size="62" fill="#f0dca8">發</text>
</svg>`);

// avatar-ring 256：透明中心金环
await render(MAIN, 'avatar-ring.png', `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f0dca8"/><stop offset="1" stop-color="#b88f46"/></linearGradient></defs>
  <circle cx="128" cy="128" r="116" fill="none" stroke="url(#g)" stroke-width="10"/>
  <circle cx="128" cy="128" r="102" fill="none" stroke="#e7c98a" stroke-width="2" opacity="0.55"/>
</svg>`, 8, 16);

// countdown 200：青玉钟面
await render(MAIN, 'countdown.png', `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200">
  <defs><radialGradient id="f" cx="0.45" cy="0.38" r="0.7"><stop offset="0" stop-color="#2f8a72"/><stop offset="1" stop-color="#0f3a30"/></radialGradient></defs>
  <circle cx="100" cy="100" r="92" fill="url(#f)" stroke="#c9a96a" stroke-width="7"/>
  <circle cx="100" cy="100" r="78" fill="none" stroke="#e7c98a" stroke-width="2" opacity="0.45"/>
  ${Array.from({ length: 12 }, (_, i) => {
    const a = (i * Math.PI) / 6;
    const x1 = 100 + Math.sin(a) * 68, y1 = 100 - Math.cos(a) * 68;
    const x2 = 100 + Math.sin(a) * 76, y2 = 100 - Math.cos(a) * 76;
    return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#e7c98a" stroke-width="3" opacity="0.7"/>`;
  }).join('')}
</svg>`);

// close_btn 72：金圆 ×
await render(MAIN, 'close_btn.png', circleBadge(72, '#e7c98a', '#b88f46', '#6f5320',
  `<text x="36" y="49" text-anchor="middle" font-family="${FONT}" font-weight="700" font-size="42" fill="#2b2620">×</text>`), 8, 16);

// bid-badge 200×110：深青玉横牌
await render(MAIN, 'bid-badge.png', `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="110" viewBox="0 0 200 110">
  <defs><linearGradient id="j" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2f8a72"/><stop offset="1" stop-color="#14523f"/></linearGradient></defs>
  <rect x="4" y="4" width="192" height="102" rx="20" fill="url(#j)" stroke="#c9a96a" stroke-width="5"/>
  <rect x="14" y="14" width="172" height="82" rx="12" fill="none" stroke="#e7c98a" stroke-opacity="0.6" stroke-width="2"/>
</svg>`);

// landlord-badge 112×197：竖牌 地主
await render(MAIN, 'landlord-badge.png', `<svg xmlns="http://www.w3.org/2000/svg" width="112" height="197" viewBox="0 0 112 197">
  <defs><linearGradient id="j" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c96450"/><stop offset="1" stop-color="#8a3427"/></linearGradient></defs>
  <rect x="12" y="20" width="88" height="168" rx="16" fill="url(#j)" stroke="#e7c98a" stroke-width="5"/>
  <circle cx="56" cy="16" r="12" fill="none" stroke="#c9a96a" stroke-width="4"/>
  <text x="56" y="104" text-anchor="middle" font-family="${FONT}" font-weight="700" font-size="36" fill="#f0dca8">地</text>
  <text x="56" y="150" text-anchor="middle" font-family="${FONT}" font-weight="700" font-size="36" fill="#f0dca8">主</text>
</svg>`);

// count-tile 96×134 / warn 96×138
const tileSvg = (h, warn) => `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="${h}" viewBox="0 0 96 ${h}">
  <defs><linearGradient id="t" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${warn ? '#3f6f92' : '#2f8a72'}"/><stop offset="1" stop-color="${warn ? '#22445e' : '#0f5f49'}"/></linearGradient></defs>
  <rect x="4" y="4" width="88" height="${h - 8}" rx="16" fill="url(#t)" stroke="${warn ? '#e07a66' : '#c9a96a'}" stroke-width="5"/>
  <rect x="12" y="12" width="72" height="${h - 24}" rx="10" fill="none" stroke="#e7c98a" stroke-opacity="0.5" stroke-width="2"/>
</svg>`;
await render(MAIN, 'count-tile.png', tileSvg(134, false));
await render(MAIN, 'count-tile-warn.png', tileSvg(138, true));

// panel 9-slice 126×126
const panelSvg = (c1, c2) => `<svg xmlns="http://www.w3.org/2000/svg" width="126" height="126" viewBox="0 0 126 126">
  <defs><linearGradient id="p" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs>
  <rect x="2" y="2" width="122" height="122" rx="24" fill="url(#p)" stroke="#c9a96a" stroke-width="4"/>
  <rect x="9" y="9" width="108" height="108" rx="18" fill="none" stroke="#e7c98a" stroke-opacity="0.5" stroke-width="2"/>
</svg>`;
await render(MAIN, 'panel-blue.png', panelSvg('#2a7f66', '#0f3a30'), 8, 16);
await render(MAIN, 'panel-orange.png', panelSvg('#a84838', '#6b271d'), 8, 16);

// jujsidai 666×115：绶带
await render(MAIN, 'jujsidai.png', `<svg xmlns="http://www.w3.org/2000/svg" width="666" height="115" viewBox="0 0 666 115">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f0dca8"/><stop offset="0.55" stop-color="#d2ac62"/><stop offset="1" stop-color="#b88f46"/></linearGradient></defs>
  <path d="M34 18 H632 L666 57 L632 97 H34 L2 57 Z" fill="url(#g)" stroke="#6f5320" stroke-width="5" stroke-linejoin="round"/>
  <path d="M48 30 H620 L642 57 L620 85 H48 L26 57 Z" fill="none" stroke="#6f5320" stroke-opacity="0.45" stroke-width="2"/>
</svg>`, 16, 16);

// 牌桌图标：more-* / settle-* / icon-check/warn
await render(TABLE_ICONS, 'more-rules.png', seal(56, '规', 'jade'));
await render(TABLE_ICONS, 'more-settings.png', seal(56, '设', 'jade'));
await render(TABLE_ICONS, 'icon-check.png', seal(48, '✓', 'jade'));
await render(TABLE_ICONS, 'icon-warn.png', seal(48, '!', 'vermilion'));
const SETTLE = [
  ['settle-qingyise.png', '清', 'jade'], ['settle-qidui.png', '七', 'violet'], ['settle-gen.png', '根', 'wood'],
  ['settle-gangshangkaihua.png', '花', 'vermilion'], ['settle-haidilaoyue.png', '月', 'azure'],
  ['settle-shisanyao.png', '幺', 'gold'], ['settle-duiduihu.png', '对', 'jade'], ['settle-pinghu.png', '平', 'ink'],
  ['settle-qiangganghu.png', '抢', 'vermilion'], ['settle-zimo.png', '自', 'jade'], ['settle-dianpao.png', '点', 'azure'],
  ['settle-daiyaojiu.png', '带', 'wood'], ['settle-qingdui.png', '双', 'jade'], ['settle-jiangdui.png', '将', 'violet'],
  ['settle-jingoudiao.png', '钩', 'gold'], ['settle-gangshangpao.png', '炮', 'vermilion'],
  ['settle-duanyaojiu.png', '断', 'azure'], ['settle-meigang.png', '每', 'wood'],
  ['settle-shibaluohan.png', '罗', 'gold'], ['settle-tianhu.png', '天', 'vermilion'], ['settle-dihu.png', '地', 'jade'],
];
for (const [name, ch, color] of SETTLE) await render(TABLE_ICONS, name, seal(56, ch, color));
console.log('theme assets generated');
