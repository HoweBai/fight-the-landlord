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
import { createHash } from 'node:crypto';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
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

/**
 * 上游原始 PNG 的 SHA-256（固定 seed/参数下内容指纹）：DiceBear HTTP API 只支持 `9.x`
 * 主版本别名，靠本表检测上游内容漂移，保证重新生成与入库素材一致。
 */
const UPSTREAM_SHA256 = {
  "preset_01": "ec8b0476d06787ed078c7186f7aa00d9338bb457373909185c0fdfdcdecc7945",
  "preset_02": "d9585b7dd9ba0ce2edd6308b42005321fd2d38356ce215338aca3b778ae79670",
  "preset_03": "a8daaf3b0fe936b87ddaa720650924ec3318322a58f3ef5b1ff9dcda08aa989b",
  "preset_04": "ab2872fc0f48bcf23e7ef21dcbcd04bacfaeb1adb96e705cecc8b921688e0ca9",
  "preset_05": "083bc13b42a12acf51b3b2cbda71d3be580fb513700577b443176d4be5d0b006",
  "preset_06": "c8c27634fca3a8da5cbd65d2c81562409ad75aa1002a75949aec2cc3cfd7febe",
  "preset_07": "5251382b16e8118638ceb1e44dd04798cbd9d4cad7d7449255ab46a945e6b107",
  "preset_08": "db44604ae30518664cc3d2ed6578d8d362be0b5ef5281bde246ec960da570eb9",
  "preset_09": "40fca69c6a9549b011cf823aae015af8ac5d8e10fd44ed6c1b42488b47db2dd1",
  "preset_10": "ddc7490e303669d7370660ad510f28e7bb295450782046c1546db7ab1d6e839b",
  "preset_11": "86cfc50b6ea588594afacd1bddd29716b932b3a06399e2daa036aae57314ade6",
  "preset_12": "d975198d22834904e392585fd5d6e821adab530e69f5251538d6fe5ab905031d",
  "preset_13": "2a16d06fc872e13b4979c1a6ee846d7c37c4f0733fac19412d3e4e9a8595e66d",
  "preset_14": "bad348296bc5ede0ca69210fd0b0311aa6b4318696267c0d1c1f8aabd2d813f1",
  "preset_15": "642cb2d32a6d3cafb13be5725485a1de55ec27eb6542350a8c5ff8946c054202",
  "preset_16": "8a55d2d7801e24897808fde366d023caeb4f5359424ae34ca42794245f99200f",
  "preset_17": "3adee9774c6b5aedd584b1e2a3a031fcdb17809b11265d79768006f01cd568e2",
  "preset_18": "07ef893aed08ca0abab9bde2f1336bddb4c83a7876c07b5d36cdfe05ed9f6b7c",
  "preset_19": "32df7741e789f0e79d04ac929b2e22253631337f9ae2bcb32be49bbe5b211f4e",
  "preset_20": "886d4340aaed2c7b0cd8eec840b06fcd57c6ac2c4c05be99782120bfe812c83a",
  "preset_21": "eddf597fe85c35cebbcd17101d0844ff088c8f53365597223291bb4eb764e742",
  "preset_22": "fe20d73d777cd0c90939cb4b9a6594a9c8fddd9143e212379a6766d658ad53e4",
  "preset_23": "67056d2481d2ba9f7740e07af034e70dafaba6d663bde9e215b05133442f87d6",
  "preset_24": "852e48a9280497c41bda315e2cd0f9692306cddb2be1378e6b5c5496c38ad95b",
  "preset_25": "54841390f79d9ff4083ba7bc04e8ea59e58187d2d9296f90c565b11af0ef941e",
  "preset_26": "5f9c121256e3fe28b6e642ee032b14d71e3692672f72902f264ab886bdd292a8",
  "preset_27": "a60d3e3d5d28f9196bcbc8621a7c63154a1468dc18f5bfed9cd0a550469552a2",
  "preset_28": "2e5e71385ad890ed62ecc3ad3a31632a3cb1e9e00741431f3ec74b27e763a4f4",
  "preset_29": "62e5825c26ba4f048826d75d70f62b79f5239fb4f85fa894721c23ae127506a3",
  "preset_30": "563cc8ea88f2115a0d6cc0cda16a6bc06819c6e0b651f5b735872f20c751af9c",
  "preset_31": "ec8d353ab467982eec70d99ea026310abbb0fccb43c40e50d11cfc6f5abac592",
  "preset_32": "345741ae52edef1bb838b0fc0a499b9025cb30f868c58ff9eefb0ba7cc872414",
  "preset_33": "19a01840fb7045573b894a3da6c4731a99d25f4802caed6c17430bc704b2bd48",
  "preset_34": "6ef21d680d1d342f05981e02b27d78d7d292a5986fe85876d6c0332f10e1c273",
  "preset_35": "ff27650bf80611c178c6ea7382eb377cccba8a1b70342bf8854d5206f1d28d9c",
  "preset_36": "c9caffae73b4f1cc4f3e69d929f19875d54db8bdfae5750744ee8405d3324690",
  "preset_37": "61811f30ba32e6dc0d0cca7963521cf1edddb19f377dcbd39757a883b4aa93e3",
  "preset_38": "7a41efaff54dc3505fe7f1ecc43e45541f4d6f38985384b1b0358b8b0035fd7b",
  "preset_39": "693da4eb127bacfdb9480da9c11240710c1644b09506b97e2f9db2d2bfdbaaee",
  "preset_40": "439c05035c18d08b5a655e8db2cf0384de3ab9a68c7c3863acefba48e242e52e",
  "preset_41": "2fec5e73177f110d45d6b4e0a5bad41c4b60b295fa31d4157785452bd3dbbbd0",
  "preset_42": "47d5be40bdd4004b0bf374884ef5a0ed6593f0695822006ba7de0a3ec286ed9c",
  "preset_43": "c52e35168e8d18d2133cd00d3c7d488d26c12b0cb2b0d721fbcf983687e6aca7",
  "preset_44": "a55fc275bcb62d6568b6b61728f1b2e9460c5dc1861cd34f203d3c3c160d71c3",
  "preset_45": "2b9476d965b72e7df939fa254854f36f060314fe3a14ca91a4d7bfec73a8d645",
  "preset_46": "e91076310e9fecbcb4970266f0a87df52b6561e14e04bc06819cadb1b55697a6",
  "preset_47": "58396ee37e72797c028e39f31ca81379e99b05762cea05ab0ba53e9407d9fa77",
  "preset_48": "b23fb8e240685b3214d5a90e4d167098e08c9825f171744483aa562271c25381",
  "preset_49": "d122e03a2928feab2b93a6276f16c092b95ca837b350af045781f9bf0543a5db",
  "preset_50": "efe954bbab12cb910b174c3a6cd2d2e9c257dc734b9c67648ae4b2521d0c72ca",
  "preset_51": "aa72dfd618a91ce2af3b0a6409f668cd02feb0fdd015292dd952b8263590f2fe",
  "preset_52": "e641745f946517fd3d7939b5e9fe4e757a6d453dcf9394d94d9377e9ff0607c4",
  "preset_53": "e32bf7b405ffe8541f3758273cf2c3d5783d7b8374c71acbbfc7bf4956c0dbad",
  "preset_54": "7cd4372eb2b3e731b9cc70c4646638c0aad940d7d9a49341bbf855492e7945e7",
  "preset_55": "0f3fef76ffbd60c2307c2e1094ed6b1963bfe610e367585e88b6b04e7bb44147",
  "preset_56": "870dbae4d479c8838dda3f29a5277740a10fd10bac33fd764a4d751b413eb7d9",
  "preset_57": "6f330961d8cc525176c74ea3593976118b6c83b7b2fa67bccdb94f304a17871d",
  "preset_58": "2a781741cb5cd21f4af45bcafaebde1429e239d62b6dddb129d18806a7feaf7f",
  "preset_59": "dcf050dc772596759a4703ae66e3c8a795751ee948a1302550759c7c1b50f288",
  "preset_60": "969b6fa21b5f008ffeb9d8a80b1b06b4a7fa4049051a490e1ff0455c8f329b7b",
  "preset_61": "2d1990c278a2cb53bd775b875bd26e6fdf658128cd98f3d5394b81a57a44ecc4",
  "preset_62": "723b3bab9e6c2ab291267c8237a06d535d77b34db563b1c50988ece0daa24252",
  "preset_63": "a14acbb69dc31d269a3ebd13e71cf345fec1e939e0d2ba91a99cb2d7cc080760",
  "preset_64": "ba277ab3b2ea3350ffb48e01fd1f634295de13750d2aa50d5507aeb62d68b752"
};
const ALLOW_UPSTREAM_CHANGE = process.argv.includes('--allow-upstream-change');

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

function assertPngHeader(buf, url) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (buf.length < 33 || sig.some((b, i) => buf[i] !== b)) {
    throw new Error(`非 PNG 响应 (${url})`);
  }
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  if (w !== SIZE || h !== SIZE || buf[24] !== 8 || buf[25] !== 6) {
    throw new Error(`上游 PNG 规格不符 ${w}x${h} depth=${buf[24]} colorType=${buf[25]} (${url})`);
  }
}

async function fetchPng(url, expectedSha256, id, tries = 5) {
  let lastErr;
  for (let t = 1; t <= tries; t += 1) {
    let waitMs = 1500 * t;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        assertPngHeader(buf, url);
        const actual = createHash('sha256').update(buf).digest('hex');
        if (actual !== expectedSha256 && !ALLOW_UPSTREAM_CHANGE) {
          throw new Error(
            `上游头像内容变化 (${id})：期望 ${expectedSha256}，实际 ${actual}。` +
              '核对 DiceBear 上游后更新 UPSTREAM_SHA256，或加 --allow-upstream-change 强制继续。',
          );
        }
        return buf;
      }
      lastErr = new Error(`DiceBear HTTP ${res.status} (${url})`);
      if (res.status === 429) {
        const retryAfter = Number(res.headers.get('retry-after'));
        if (Number.isFinite(retryAfter) && retryAfter > 0) waitMs = Math.min(30_000, retryAfter * 1000);
      }
    } catch (err) {
      lastErr = err;
    }
    if (t === tries) throw lastErr;
    await new Promise((r) => setTimeout(r, waitMs));
  }
  throw lastErr;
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
const rendered = [];
for (let n = 1; n <= 64; n += 1) {
  const id = `preset_${String(n).padStart(2, '0')}`;
  presets.push(id);
  const raw = await fetchPng(urlFor(n), UPSTREAM_SHA256[id], id);
  rendered.push({ id, png: await quantizedPng(raw) });
}
// 全部抓取+量化成功后才落盘（先写临时文件再原子改名，避免中途失败留下新旧混装素材）。
for (const { id, png } of rendered) {
  const finalPath = join(OUT, `${id}.png`);
  const tmpPath = join(OUT, `.${id}.png.tmp`);
  writeFileSync(tmpPath, png);
  renameSync(tmpPath, finalPath);
}
writeFileSync(MANIFEST, JSON.stringify({ presets }, null, 2) + '\n');
console.log(`avatars generated: ${presets.length} → ${OUT}`);
