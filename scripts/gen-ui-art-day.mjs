/**
 * 雅致新中式底图与 logo 生成（2026-12-25 T3）：bg.jpg（默认底图，2668×1500 JPEG ≤140 KiB）、
 * logo.png（768×384 RGBA 透明底 ≤200 KiB）。原创 SVG/系统字体栅格化，生成物入库。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, loadImage } from '@napi-rs/canvas';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const UI = join(ROOT, 'apps', 'client', 'src', 'static', 'ui');
mkdirSync(UI, { recursive: true });

const bgSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" width="1600" height="900">
<defs>
<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cfdfe0"/><stop offset="0.35" stop-color="#e6f0ee"/><stop offset="0.7" stop-color="#f6f2e6"/><stop offset="1" stop-color="#efe5cf"/></linearGradient>
<radialGradient id="sun" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#fffaf0" stop-opacity="0.95"/><stop offset="0.4" stop-color="#f3e3bd" stop-opacity="0.55"/><stop offset="1" stop-color="#f3e3bd" stop-opacity="0"/></radialGradient>
<linearGradient id="m1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a9c4bc"/><stop offset="1" stop-color="#8eb0a6"/></linearGradient>
<linearGradient id="m2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7fa397"/><stop offset="1" stop-color="#638a7f"/></linearGradient>
<linearGradient id="m3" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5a8176"/><stop offset="1" stop-color="#3f655c"/></linearGradient>
<linearGradient id="water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cfdedb"/><stop offset="1" stop-color="#e9e4d5"/></linearGradient>
<linearGradient id="gold" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#b88f52" stop-opacity="0"/><stop offset="0.5" stop-color="#b88f52" stop-opacity="0.7"/><stop offset="1" stop-color="#b88f52" stop-opacity="0"/></linearGradient>
</defs>
<rect width="1600" height="900" fill="url(#sky)"/>
<circle cx="1290" cy="196" r="230" fill="url(#sun)"/><circle cx="1290" cy="196" r="46" fill="#fbf3df" opacity="0.9"/>
<g fill="#ffffff" opacity="0.55"><ellipse cx="240" cy="168" rx="220" ry="34"/><ellipse cx="420" cy="150" rx="140" ry="38"/><ellipse cx="760" cy="112" rx="230" ry="30"/><ellipse cx="1450" cy="330" rx="160" ry="24"/><ellipse cx="1120" cy="260" rx="150" ry="20"/></g>
<g fill="none" stroke="#b88f52" stroke-width="2" opacity="0.35" stroke-linecap="round"><path d="M120 240 h120 q26 0 26 -18 q0 -18 -24 -18 q-18 0 -18 14"/><path d="M900 190 h150 q30 0 30 -20 q0 -20 -28 -20 q-20 0 -20 16"/><path d="M1340 120 h110 q24 0 24 -16 q0 -16 -22 -16"/></g>
<path d="M0 560 C150 470 280 470 420 540 C540 458 700 440 840 520 C980 430 1140 440 1280 520 C1400 450 1520 462 1600 520 L1600 700 L0 700 Z" fill="url(#m1)" opacity="0.72"/>
<path d="M0 612 C180 524 360 524 520 602 C700 504 880 514 1040 592 C1220 504 1400 524 1600 602 L1600 742 L0 742 Z" fill="url(#m2)" opacity="0.82"/>
<path d="M0 668 C220 594 420 594 620 662 C840 574 1040 584 1260 662 C1400 604 1520 614 1600 652 L1600 782 L0 782 Z" fill="url(#m3)" opacity="0.9"/>
<g fill="#f7f4ea" opacity="0.55"><ellipse cx="260" cy="600" rx="330" ry="26"/><ellipse cx="760" cy="632" rx="420" ry="24"/><ellipse cx="1320" cy="606" rx="320" ry="26"/></g>
<g transform="translate(1230 380)" fill="none" stroke="#5a4734" stroke-width="3" opacity="0.55" stroke-linejoin="round"><path d="M40 148 H236 V318 M64 148 V318 M212 148 V318 M18 148 H258 M58 108 H218 L246 148 H30 Z" fill="#6b513c" fill-opacity="0.55"/><path d="M88 108 C88 64 188 64 188 108" fill="#6b513c" fill-opacity="0.55"/><path d="M138 64 V34 M132 40 H144 M72 86 H204 M96 66 H180"/></g>
<rect x="0" y="742" width="1600" height="158" fill="url(#water)"/>
<g fill="none" stroke="#ffffff" stroke-width="2" opacity="0.65" stroke-linecap="round"><path d="M0 780 C120 768 240 792 360 780 C480 768 600 792 720 780 C840 768 960 792 1080 780 C1200 768 1320 792 1440 780 C1520 772 1570 780 1600 778"/><path d="M0 826 C140 814 280 838 420 826 C560 814 700 838 840 826 C980 814 1120 838 1260 826 C1400 814 1520 834 1600 826"/></g>
<rect x="220" y="126" width="1160" height="2" fill="url(#gold)" opacity="0.5"/>
</svg>`;

const img = await loadImage(Buffer.from(bgSvg));
const bw = 2668;
const bh = 1500;
const bc = createCanvas(bw, bh);
const bctx = bc.getContext('2d');
bctx.drawImage(img, 0, 0, bw, bh);
for (const q of [0.82, 0.78, 0.74, 0.7, 0.66]) {
  const buf = bc.toBuffer('image/jpeg', q);
  if (buf.length <= 140 * 1024 || q === 0.66) {
    writeFileSync(join(UI, 'bg.jpg'), buf);
    console.log(`bg.jpg ${(buf.length / 1024).toFixed(1)} KiB q=${q}`);
    break;
  }
}

// logo：768×384 透明底，鎏金渐变字 + 深棕描边 + 副标
const lc = createCanvas(768, 384);
const lctx = lc.getContext('2d');
lctx.clearRect(0, 0, 768, 384);
const grad = lctx.createLinearGradient(0, 90, 0, 240);
grad.addColorStop(0, '#f0dca8');
grad.addColorStop(0.55, '#d2ac62');
grad.addColorStop(1, '#9a7330');
lctx.textAlign = 'center';
lctx.textBaseline = 'middle';
lctx.font = '700 132px "Microsoft YaHei","SimHei",sans-serif';
lctx.lineJoin = 'round';
lctx.lineWidth = 14;
lctx.strokeStyle = '#5a4218';
lctx.strokeText('优比棋牌', 384, 168);
lctx.fillStyle = grad;
lctx.fillText('优比棋牌', 384, 168);
lctx.font = '700 42px "Microsoft YaHei","SimHei",sans-serif';
lctx.lineWidth = 6;
lctx.strokeStyle = '#5a4218';
lctx.strokeText('UBI POKER', 384, 286);
lctx.fillStyle = '#8f6a26';
lctx.fillText('UBI POKER', 384, 286);
lctx.fillStyle = '#c99a3e';
lctx.fillRect(236, 232, 296, 3);
const lbuf = lc.toBuffer('image/png');
writeFileSync(join(UI, 'logo.png'), lbuf);
console.log(`logo.png ${(lbuf.length / 1024).toFixed(1)} KiB`);

// 牌桌/玩法页底图（稍深/更简版，2668×1500 JPEG ≤190 KiB）
import { mkdirSync as _mkdir } from 'node:fs';
const TABLE_UI = join(ROOT, 'apps', 'client', 'src', 'pages', 'table', 'static', 'ui');
_mkdir(TABLE_UI, { recursive: true });
const tc = createCanvas(bw, bh);
const tctx = tc.getContext('2d');
tctx.drawImage(img, 0, 0, bw, bh);
const veil = tctx.createLinearGradient(0, 0, 0, bh);
veil.addColorStop(0, 'rgba(31,107,88,0.30)');
veil.addColorStop(1, 'rgba(17,61,51,0.48)');
tctx.fillStyle = veil;
tctx.fillRect(0, 0, bw, bh);
const tbuf = tc.toBuffer('image/jpeg', 0.84);
writeFileSync(join(TABLE_UI, 'bg_table.jpg'), tbuf);
console.log(`bg_table.jpg ${(tbuf.length / 1024).toFixed(1)} KiB`);
