/**
 * 微信小程序主包体积闸（2026-12-25 T2）：统计 dist/build/mp-weixin 中非分包文件的体积，
 * 超过 2048 KiB 退出非 0。用法：先 `corepack pnpm -C apps/client run build:mp-weixin`，
 * 再 `node scripts/verify-mp-main-size.mjs`。
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const DIST = join(process.cwd(), 'apps', 'client', 'dist', 'build', 'mp-weixin');
const SUBPACKAGE_ROOTS = ['pages/table/', 'pages/history/', 'pages/wallet/'];
const LIMIT_KIB = 2048;

if (!existsSync(DIST)) {
  console.error(`❌ 找不到 ${DIST}，请先运行 build:mp-weixin`);
  process.exit(2);
}

function walk(dir, files = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, e.name);
    if (e.isDirectory()) walk(full, files);
    else files.push(full);
  }
  return files;
}

let bytes = 0;
let skipped = 0;
for (const file of walk(DIST)) {
  const rel = file.slice(DIST.length + 1).replace(/\\/g, '/');
  if (SUBPACKAGE_ROOTS.some((root) => rel.startsWith(root))) {
    skipped += 1;
    continue;
  }
  bytes += statSync(file).size;
}
const kib = bytes / 1024;
console.log(`mp-weixin 主包：${kib.toFixed(1)} KiB（上限 ${LIMIT_KIB} KiB，已排除 ${skipped} 个分包文件）`);
if (kib > LIMIT_KIB) {
  console.error(`❌ 主包超过上限：${(kib - LIMIT_KIB).toFixed(1)} KiB`);
  process.exit(1);
}
console.log('✅ 主包体积合规');
