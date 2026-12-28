/**
 * UI 大素材生成脚本（2026-12-24，项 6）：默认底图 / 牌桌底图 / 品牌 logo。
 *
 * 用法（仓库根目录）：`node scripts/gen-ui-art.mjs`
 * 产物（项目原创，生成物入库；logo 用本机系统字体栅格化，不保证跨机字节一致）：
 *  - apps/client/src/static/ui/bg.jpg          2668×1500 JPEG q85（深蓝夜空 + 月光 + 云层）
 *  - apps/client/src/pages/table/static/ui/bg_table.jpg  2668×1500 JPEG q88（更深牌桌夜空 + 暗纹）
 *  - apps/client/src/static/ui/logo.png        768×384 RGBA 透明底品牌字标（「优比棋牌 / UBI POKER」）
 *
 * 视觉预览写到 .superpowers/ui-polish/preview/（gitignored，仅供目视）。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, loadImage, Path2D } from '@napi-rs/canvas';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = join(SCRIPT_DIR, '..');
const MAIN_UI = join(ROOT, 'apps', 'client', 'src', 'static', 'ui');
const TABLE_UI = join(ROOT, 'apps', 'client', 'src', 'pages', 'table', 'static', 'ui');
const PREVIEW = join(ROOT, '.superpowers', 'ui-polish', 'preview');
mkdirSync(MAIN_UI, { recursive: true });
mkdirSync(TABLE_UI, { recursive: true });
mkdirSync(PREVIEW, { recursive: true });

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function star4(cx, cy, r) {
  return `M ${cx} ${cy - r} Q ${cx + r * 0.16} ${cy - r * 0.16} ${cx + r} ${cy} Q ${cx + r * 0.16} ${cy + r * 0.16} ${cx} ${cy + r} Q ${cx - r * 0.16} ${cy + r * 0.16} ${cx - r} ${cy} Q ${cx - r * 0.16} ${cy - r * 0.16} ${cx} ${cy - r} Z`;
}

/** 2668×1500 = 1334×750 设计画布的 2×。 */
function backdropSvg(variant) {
  const W = 2668;
  const H = 1500;
  const r = rng(variant === 'table' ? 4242 : 1337);
  const stars = [];
  for (let i = 0; i < 150; i += 1) {
    const x = r() * W;
    const y = r() * H * 0.8;
    const rad = 1 + r() * 3.2;
    const op = 0.18 + r() * 0.65;
    stars.push(
      `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${rad.toFixed(1)}" fill="#eaf4ff" fill-opacity="${op.toFixed(2)}"/>`,
    );
  }
  const gold = [];
  for (let i = 0; i < 46; i += 1) {
    const x = r() * W;
    const y = H * 0.35 + r() * H * 0.62;
    const rad = 1.5 + r() * 3;
    gold.push(
      `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${rad.toFixed(1)}" fill="#ffd766" fill-opacity="${(0.08 + r() * 0.25).toFixed(2)}"/>`,
    );
  }
  const clouds =
    variant === 'table'
      ? ''
      : `
    <path d="M0 1280 C260 1200 480 1290 760 1230 C1050 1165 1280 1285 1580 1220 C1880 1155 2140 1280 2420 1215 C2540 1188 2610 1210 2668 1230 V1500 H0 Z" fill="#143a68" fill-opacity="0.9"/>
    <path d="M0 1350 C300 1270 560 1360 860 1300 C1160 1240 1430 1355 1720 1300 C2020 1240 2280 1350 2540 1300 C2600 1288 2640 1300 2668 1310 V1500 H0 Z" fill="#0b2545" fill-opacity="0.95"/>
    <path d="M0 1420 C360 1350 660 1440 1020 1380 C1380 1320 1700 1430 2060 1375 C2360 1330 2540 1400 2668 1385 V1500 H0 Z" fill="#071a33"/>
    <path d="M0 1280 C260 1200 480 1290 760 1230 C1050 1165 1280 1285 1580 1220 C1880 1155 2140 1280 2420 1215 C2540 1188 2610 1210 2668 1230" fill="none" stroke="#7fb6ff" stroke-opacity="0.28" stroke-width="6"/>
    <path d="M0 1350 C300 1270 560 1360 860 1300 C1160 1240 1430 1355 1720 1300 C2020 1240 2280 1350 2540 1300 C2600 1288 2640 1300 2668 1310" fill="none" stroke="#d4a24c" stroke-opacity="0.35" stroke-width="4"/>`;
  const tablePattern =
    variant === 'table'
      ? `
    <g stroke="#9bc4ff" stroke-opacity="0.06" stroke-width="3">
      ${Array.from({ length: 17 }, (_, i) => `<path d="M ${i * 170} 0 L ${i * 170 + H * 0.6} ${H}"/>`).join('')}
      ${Array.from({ length: 17 }, (_, i) => `<path d="M ${i * 170} 0 L ${i * 170 - H * 0.6} ${H}"/>`).join('')}
    </g>
    <g fill="none" stroke="#ffd766" stroke-opacity="0.1" stroke-width="4">
      <circle cx="1334" cy="750" r="520"/><circle cx="1334" cy="750" r="360"/>
    </g>
    <g fill="#ffd766" fill-opacity="0.08">
      ${[[700, 520], [1968, 520], [700, 1040], [1968, 1040]]
        .map(([x, y]) => `<path d="M ${x} ${y - 120} L ${x + 95} ${y} L ${x} ${y + 120} L ${x - 95} ${y} Z"/>`)
        .join('')}
    </g>`
      : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${variant === 'table' ? '#051426' : '#071a33'}"/>
      <stop offset="0.45" stop-color="${variant === 'table' ? '#0b2545' : '#0d2d55'}"/>
      <stop offset="1" stop-color="${variant === 'table' ? '#143a68' : '#1d4f8c'}"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.48" r="0.7">
      <stop offset="0" stop-color="#3f8fe0" stop-opacity="${variant === 'table' ? '0.28' : '0.34'}"/>
      <stop offset="0.55" stop-color="#1d4f8c" stop-opacity="0.12"/>
      <stop offset="1" stop-color="#071a33" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="moonGlow" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#eaf4ff" stop-opacity="0.9"/>
      <stop offset="0.35" stop-color="#cfe4ff" stop-opacity="0.28"/>
      <stop offset="1" stop-color="#cfe4ff" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="moon" cx="0.38" cy="0.35" r="0.75">
      <stop offset="0" stop-color="#ffffff"/><stop offset="0.6" stop-color="#e6f0ff"/><stop offset="1" stop-color="#bcd6f5"/>
    </radialGradient>
    <radialGradient id="vig" cx="0.5" cy="0.5" r="0.72">
      <stop offset="0.55" stop-color="#000000" stop-opacity="0"/>
      <stop offset="1" stop-color="#000000" stop-opacity="${variant === 'table' ? '0.5' : '0.22'}"/>
    </radialGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#sky)"/>
  <rect width="${W}" height="${H}" fill="url(#glow)"/>
  ${tablePattern}
  ${stars.join('')}
  ${gold.join('')}
  <circle cx="2090" cy="330" r="430" fill="url(#moonGlow)"/>
  <circle cx="2090" cy="330" r="135" fill="url(#moon)"/>
  <circle cx="2090" cy="330" r="150" fill="none" stroke="#ffffff" stroke-opacity="0.25" stroke-width="4"/>
  <path d="M1760 220 L2668 860 L2668 1080 L1520 280 Z" fill="#bfe0ff" fill-opacity="0.05"/>
  ${clouds}
  <rect width="${W}" height="${H}" fill="url(#vig)"/>
  </svg>`;
}

async function renderBackdrop(file, variant, quality) {
  const img = await loadImage(Buffer.from(backdropSvg(variant)));
  const c = createCanvas(2668, 1500);
  c.getContext('2d').drawImage(img, 0, 0, 2668, 1500);
  const buf = c.toBuffer('image/jpeg', quality);
  writeFileSync(file, buf);
  console.log(file.split(/[\\/]/).pop(), `${(buf.length / 1024).toFixed(1)} KiB`);
  const preview = createCanvas(960, 540);
  preview.getContext('2d').drawImage(c, 0, 0, 960, 540);
  writeFileSync(join(PREVIEW, `${file.split(/[\\/]/).pop()}.png`), preview.toBuffer('image/png'));
}

function renderLogo() {
  const W = 768;
  const H = 384;
  const c = createCanvas(W, H);
  const ctx = c.getContext('2d');
  const glow = ctx.createRadialGradient(384, 150, 40, 384, 150, 360);
  glow.addColorStop(0, 'rgba(255,215,102,0.16)');
  glow.addColorStop(1, 'rgba(255,215,102,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.font = '900 156px "Microsoft YaHei"';
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 8;
  ctx.lineWidth = 20;
  ctx.strokeStyle = '#4a1c0c';
  ctx.strokeText('优比棋牌', 384, 148);
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.lineWidth = 8;
  ctx.strokeStyle = '#8a3c12';
  ctx.strokeText('优比棋牌', 384, 148);
  const grad = ctx.createLinearGradient(0, 60, 0, 235);
  grad.addColorStop(0, '#fff6c2');
  grad.addColorStop(0.42, '#ffd766');
  grad.addColorStop(0.78, '#f0a52a');
  grad.addColorStop(1, '#c77a12');
  ctx.fillStyle = grad;
  ctx.fillText('优比棋牌', 384, 148);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const gloss = ctx.createLinearGradient(0, 75, 0, 145);
  gloss.addColorStop(0, 'rgba(255,255,255,0.35)');
  gloss.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gloss;
  ctx.fillText('优比棋牌', 384, 144);
  ctx.restore();
  ctx.font = 'bold 50px "Arial Black"';
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 4;
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#4a1c0c';
  ctx.strokeText('UBI POKER', 384, 292);
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#8a3c12';
  ctx.strokeText('UBI POKER', 384, 292);
  const sub = ctx.createLinearGradient(0, 265, 0, 322);
  sub.addColorStop(0, '#fff0b0');
  sub.addColorStop(1, '#e6a52a');
  ctx.fillStyle = sub;
  ctx.fillText('UBI POKER', 384, 292);
  const drawPath = (d, fill) => {
    ctx.fillStyle = fill;
    ctx.fill(new Path2D(d));
  };
  drawPath(star4(56, 140, 22), '#ffd766');
  drawPath(star4(712, 128, 18), '#ffd766');
  drawPath(star4(84, 250, 10), '#fff3b0');
  drawPath(star4(688, 248, 11), '#fff3b0');
  for (const x of [150, 618]) {
    ctx.save();
    ctx.translate(x, 292);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#d64545';
    ctx.strokeStyle = '#4a1c0c';
    ctx.lineWidth = 4;
    ctx.fillRect(-9, -9, 18, 18);
    ctx.strokeRect(-9, -9, 18, 18);
    ctx.restore();
  }
  const buf = c.toBuffer('image/png');
  writeFileSync(join(MAIN_UI, 'logo.png'), buf);
  console.log('logo.png', `${(buf.length / 1024).toFixed(1)} KiB`);
  const preview = createCanvas(W, H);
  const pc = preview.getContext('2d');
  pc.fillStyle = '#143a68';
  pc.fillRect(0, 0, W, H);
  pc.drawImage(c, 0, 0);
  writeFileSync(join(PREVIEW, 'logo-preview.png'), preview.toBuffer('image/png'));
}

await renderBackdrop(join(MAIN_UI, 'bg.jpg'), 'default', 85);
await renderBackdrop(join(TABLE_UI, 'bg_table.jpg'), 'table', 88);
renderLogo();
