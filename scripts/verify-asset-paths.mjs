#!/usr/bin/env node
/**
 * 产物级素材路径闸：**产物里发出去的素材路径，都必须在产物里真的存在**。
 *
 * ## 它补的是哪条缝
 *
 * 牌面接入有三层验证，本仓各有落点：
 *  ① **src 算对了** ⇒ `apps/client/test/card-hand-interaction.test.ts`（jsdom）；
 *  ② **产物的路径⇔文件对得上** ⇒ 本脚本；
 *  ③ **浏览器里真的画出来了** ⇒ 真浏览器探针 / App 走查。
 *
 * ②**不能**由 ① 顶替：jsdom **不加载图片**、也不跑构建 —— 一个拼错的路径、
 * 一个被 Vite 哈希过的名字、一个漏拷的文件，在 ① 里**全都是绿的**。
 * 这正是本仓第①份总结的「三种 `tsc` 看不见的逃逸口」在本片的形态。
 *
 * ⚠️ **本脚本仍不能证明图看得见**（那需要真浏览器/真机）。差别要如实说，别当走查用。
 *
 * ## ⚠️ 一条实测教训（本脚本第一版栽在这里）
 *
 * 牌面 URL 是**运行期拼出来的**：`Card.vue` 发的是 `` tableAsset(`cards/${file}`) ``
 * （= `/pages/table/static/cards/` + 文件名；2026-10-12 项 6 分包后随牌桌分包走），
 * `file` 来自 `manifest.json`（当模块 import 进包）。所以产物里只有**基址**、
 * **没有** `/pages/table/static/cards/SpadeThree.png` 这种**完整字面量**
 * —— 按字面量扫，一张牌面都扫不到，而闸会「零违规」地**全绿**（正是本仓最怕的那种假绿）。
 *
 * ⇒ 本脚本因此分两条腿：
 *  · **字面量腿**：扫产物里出现的完整静态 URL（**两族**：主包 `/static/...` 与
 *    牌桌分包 `/pages/table/static/...`；CSS 的 `url()`、静态字符串就是这种）；
 *  · **清单腿**：**把 manifest 的每个值逐个绑回产物文件** —— 牌面走的是这条腿。
 * 两条腿都要跑，且各自有自证判据（见下）。
 *
 * ## 用法
 *
 * ```bash
 * pnpm --filter @fight-the-landlord/client build:h5
 * node scripts/verify-asset-paths.mjs            # 默认校验 dist/build/h5
 * node scripts/verify-asset-paths.mjs --dir <产物根>
 * ```
 *
 * ⚠️ **产物不存在时非零退出**（不是跳过）—— 一条「因为没跑过所以恒绿」的判据，
 * 正是本仓反复付代价的那种假绿。
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = process.cwd();
const dirFlag = process.argv.indexOf('--dir');
const DIST =
  dirFlag >= 0 ? process.argv[dirFlag + 1] : join(ROOT, 'apps', 'client', 'dist', 'build', 'h5');

if (!existsSync(DIST)) {
  console.error(`!!! 产物目录不存在：${DIST}`);
  console.error('    先跑 `pnpm --filter @fight-the-landlord/client build:h5`。');
  console.error('    （不跳过、不当通过 —— 否则这条闸会因为「没跑过」而恒绿。）');
  process.exit(1);
}

/** 递归收集产物里的全部文件。 */
function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

const allFiles = walk(DIST);
const textFiles = allFiles.filter((f) => /\.(js|css|html)$/.test(f));
const rel = (f) => relative(DIST, f).split('\\').join('/');

// ─── 判据 0：扫描器自证（否则后面的「零违规」可能只是「什么都没扫到」）────
// 牌面随牌桌分包（项 6）：产物落点 `dist/<platform>/pages/table/static/cards/`。
const CARD_DIR_IN_DIST = join('pages', 'table', 'static', 'cards');
const manifestPath = join(DIST, CARD_DIR_IN_DIST, 'manifest.json');
if (textFiles.length === 0) {
  console.error('!!! 产物里一个 .js/.css/.html 都没有 —— 扫描器失效或产物为空。');
  process.exit(1);
}
if (!existsSync(manifestPath)) {
  console.error(`!!! 产物里没有 ${rel(manifestPath)} —— 素材没被拷进产物。`);
  process.exit(1);
}
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const manifestEntries = Object.entries(manifest);
if (manifestEntries.length === 0) {
  console.error('!!! manifest 是空的 —— 清单腿会「零违规」地恒绿。');
  process.exit(1);
}
console.log(`[asset-paths] 产物 ${DIST}`);
console.log(`[asset-paths] 文本文件 ${textFiles.length} 个，manifest 条目 ${manifestEntries.length} 个`);

let failed = 0;

// ─── 判据 1（字面量腿）：产物里出现的完整静态 URL 都有对应文件 ───────
// 两族基址都认：主包 `/static/...` 与牌桌分包 `/pages/table/static/...`（项 6 后）。
// ⚠️ 前缀正则必须一并吞掉 `pages/table/`：若只匹配 `/static/...`，分包字面量会被
//    截出 `/static/cards/...` 去主包落点找文件 —— 必然找不到，成假红。
const referenced = new Map(); // url -> Set<引用它的产物文件>
const URL_RE = /\/(?:pages\/table\/)?static\/[A-Za-z0-9_./ -]+?\.(?:png|jpg|jpeg|mp3|ogg|json)\b/g;
for (const file of textFiles) {
  for (const m of readFileSync(file, 'utf8').matchAll(URL_RE)) {
    if (!referenced.has(m[0])) referenced.set(m[0], new Set());
    referenced.get(m[0]).add(rel(file));
  }
}
for (const [url, sources] of [...referenced].sort()) {
  if (!existsSync(join(DIST, url.slice(1)))) {
    failed += 1;
    console.error(`  ❌ 字面量 ${url} —— 产物里没有这个文件（引用自 ${[...sources].join(', ')}）`);
  }
}
console.log(
  referenced.size > 0
    ? `  ✅ 字面量腿：${referenced.size} 个 URL 全部有对应文件`
    : '  ·  字面量腿：产物里暂无完整 /static/ URL（CSS 背景类素材接入后会出现；不是失败）',
);

// ─── 判据 2（清单腿）：manifest 的每个值都真的被拷进了产物 ────────────────
// 这条才是牌面真正走的腿（URL 是运行期拼的，见文件头）。
const missingFaces = [];
for (const [key, file] of manifestEntries) {
  if (!existsSync(join(DIST, CARD_DIR_IN_DIST, String(file)))) missingFaces.push(`${key} → ${file}`);
}
if (missingFaces.length > 0) {
  failed += 1;
  console.error(
    `  ❌ 清单腿：${missingFaces.length} 个值在产物里找不到：${missingFaces.slice(0, 5).join(', ')}`,
  );
} else {
  console.log(`  ✅ 清单腿：manifest 的 ${manifestEntries.length} 个值在产物里都存在`);
}

// ─── 判据 2b（图标清单腿，2026-12-23 P0–P2）：ui-icons.json 里的图标都真的被拷进产物 ──
// 图标 URL 与牌面一样是运行期拼出来的（assetUrl('/static/ui/' + icon) / tableAsset('ui/icons/...')），
// 字面量腿抓不到 ⇒ 用显式清单逐张绑回产物文件。清单路径相对本脚本定位（不依赖 cwd）。
const ICON_MANIFEST_PATH = fileURLToPath(
  new URL('../apps/client/src/game/ui-icons.json', import.meta.url),
);
if (!existsSync(ICON_MANIFEST_PATH)) {
  failed += 1;
  console.error(`  ❌ 图标清单不存在：${ICON_MANIFEST_PATH}`);
} else {
  const iconManifest = JSON.parse(readFileSync(ICON_MANIFEST_PATH, 'utf8'));
  const shapeProblems = [];
  for (const key of ['main', 'tableIcons']) {
    const list = iconManifest[key];
    if (!Array.isArray(list) || list.length === 0) {
      shapeProblems.push(`${key} 必须是非空数组`);
      continue;
    }
    if (new Set(list).size !== list.length) shapeProblems.push(`${key} 含重复项`);
    for (const f of list) {
      if (typeof f !== 'string' || !/^[a-z0-9-]+\.png$/.test(f)) {
        shapeProblems.push(`${key} 含非法文件名：${String(f)}`);
      }
    }
  }
  if (shapeProblems.length > 0) {
    failed += 1;
    console.error(`  ❌ 图标清单形状非法：${shapeProblems.join('；')}`);
  } else {
    const iconTargets = [
      ...iconManifest.main.map((f) => ['static/ui', f]),
      ...iconManifest.tableIcons.map((f) => ['pages/table/static/ui/icons', f]),
    ];
    const missingIcons = iconTargets.filter(
      ([dir, f]) => !existsSync(join(DIST, dir, f)),
    );
    if (missingIcons.length > 0) {
      failed += 1;
      console.error(
        `  ❌ 图标清单腿：${missingIcons.length} 个图标在产物里找不到：${missingIcons
          .slice(0, 5)
          .map(([dir, f]) => `${dir}/${f}`)
          .join(', ')}`,
      );
    } else {
      console.log(
        `  ✅ 图标清单腿：${iconTargets.length} 个图标（主包 ${iconManifest.main.length} + 牌桌 ${iconManifest.tableIcons.length}）在产物里都存在`,
      );
    }
  }
}

// ─── 判据 2b2（头像清单腿，2026-12-29）：avatar-presets.json 的 64 个 ID 都真的被拷进产物 ──
const AVATAR_MANIFEST_PATH = fileURLToPath(
  new URL('../apps/client/src/game/avatar-presets.json', import.meta.url),
);
const AVATAR_ID_RE = /^preset_(0[1-9]|[1-5][0-9]|6[0-4])$/;
if (!existsSync(AVATAR_MANIFEST_PATH)) {
  failed += 1;
  console.error(`  ❌ 头像清单不存在：${AVATAR_MANIFEST_PATH}`);
} else {
  const avatarManifest = JSON.parse(readFileSync(AVATAR_MANIFEST_PATH, 'utf8'));
  const presets = Array.isArray(avatarManifest?.presets) ? avatarManifest.presets : [];
  if (
    presets.length !== 64 ||
    new Set(presets).size !== 64 ||
    presets.some((id) => typeof id !== 'string' || !AVATAR_ID_RE.test(id))
  ) {
    failed += 1;
    console.error('  ❌ 头像清单形状非法：presets 必须恰 64 项、唯一且匹配 preset_01..preset_64');
  } else {
    const missingAvatars = presets.filter(
      (id) => !existsSync(join(DIST, 'static/avatars', `${id}.png`)),
    );
    if (missingAvatars.length > 0) {
      failed += 1;
      console.error(
        `  ❌ 头像清单腿：${missingAvatars.length} 个头像在产物里找不到：${missingAvatars.slice(0, 5).join(', ')}`,
      );
    } else {
      console.log(`  ✅ 头像清单腿：${presets.length} 个头像在产物里都存在`);
    }
  }
}

// ─── 判据 2c（核心 UI 素材，2026-12-24）：底图与 logo 必须在产物里 ──────────
// 底图在 LandscapeStage 以 assetUrl/tableAsset 运行期拼接；logo 走 <image src> 字面量。
const CORE_UI_ASSETS = [
  'static/ui/bg.jpg',
  'static/ui/logo.png',
  'static/ui/emblem-jade.png',
  'static/ui/emblem-win.png',
  'static/ui/texture-paper.png',
  'pages/table/static/ui/bg_table.jpg',
];
const missingCore = CORE_UI_ASSETS.filter((rel) => !existsSync(join(DIST, rel)));
if (missingCore.length > 0) {
  failed += 1;
  console.error(`  ❌ 核心 UI 素材在产物里找不到：${missingCore.join(', ')}`);
} else {
  console.log(`  ✅ 核心 UI 素材：${CORE_UI_ASSETS.length} 项在产物里都存在`);
}

// ─── 判据 3：牌桌素材的运行期基址必须真的在包里（运行期拼装） ─────────────
// ⚠️ 这条防的是「基址被改坏」而清单腿发现不了的情形：清单腿只证明**文件在**，
//    不证明**代码找得到它们**。两条合起来才是「URL ⇔ 文件」。
//
// 基址 = `/pages/table/static/`（`asset.ts#tableAsset` / `cues.ts#TABLE_AUDIO` 的字面量）。
// ⚠️ **不能**判 `/pages/table/static/cards/` 整段（2026-10-13 实测教训）：`cards/` 段是
//    `Card.vue` 在**调用处**拼进来的（`` tableAsset(`cards/${file}`) ``），压缩产物里
//    基址与段**不连续**（实测形如 `/pages/table/static/${t}`）⇒ 判整段必假红。
//    `cards/` 段的正确性由 jsdom 层逐字钉死（`card-hand-interaction.test.ts`：`src ===
//    /pages/table/static/cards/<manifest 值>`），本闸只负责「基址在产物里」。
//
// 旧主包前缀 `/static/cards/` 属**残留错误**（线上必 404）：见下配对相减。
const tableBase = '/pages/table/static/';
const cardNewPrefix = '/pages/table/static/cards/';
const countOf = (hay, needle) => hay.split(needle).length - 1;
let hasTableBase = false;
let bareOldPrefix = 0;
for (const f of textFiles) {
  const content = readFileSync(f, 'utf8');
  if (content.includes(tableBase)) hasTableBase = true;
  // ⚠️ 新前缀**内含**旧前缀（`/pages/table` + `/static/cards/`）⇒ 不能写成
  //    「产物里不含 `/static/cards/`」（那恒红）。配对相减：每一处新前缀恰好
  //    贡献一处旧前缀出现，其余的出现就是真残留。
  bareOldPrefix += countOf(content, '/static/cards/') - countOf(content, cardNewPrefix);
}
if (!hasTableBase) {
  failed += 1;
  console.error(`  ❌ 产物里没有 ${tableBase} 这个基址 —— 牌桌素材 URL 运行期拼不出来`);
} else {
  console.log(`  ✅ 牌桌素材基址 ${tableBase} 在包里`);
}
if (bareOldPrefix > 0) {
  failed += 1;
  console.error(
    `  ❌ 出现 ${bareOldPrefix} 处旧主包前缀 /static/cards/（不在 /pages/table/static/cards/ 之内）` +
      ' —— 代码仍在拼旧基址，线上 404',
  );
} else {
  console.log('  ✅ 旧主包前缀 /static/cards/ 零残留（全部归于分包前缀）');
}

// ─── 判据 4：static 素材不许被哈希（不走 Vite asset 管线） ────────────────
// ⚠️ 2026-12-24：`wallet-recharge.png` / `wallet-withdraw.png` 这类「连字符 + 8 位英文单词」
// 会被哈希启发式误报 —— 源盘存在同名文件即可证明它是原样静态路径、不是 Vite 哈希产物。
const isSourceStatic = (u) =>
  existsSync(join(ROOT, 'apps', 'client', 'src', u.split('?')[0].slice(1)));
const hashed = [...referenced.keys()].filter(
  (u) => /-[A-Za-z0-9_]{8}\./.test(u) && !isSourceStatic(u),
);
if (hashed.length > 0) {
  failed += 1;
  console.error(`  ❌ 这些 URL 看起来被哈希了（static/ 应当原样复制）：${hashed.slice(0, 3).join(', ')}`);
} else {
  console.log('  ✅ 没有被哈希的 static URL');
}

if (failed > 0) {
  console.error(`\n!!! [asset-paths] ${failed} 条判据失败`);
  process.exit(1);
}
console.log('\n=== [asset-paths] 全部通过 ===');
