#!/usr/bin/env node
/**
 * admin/ 静态三件套机械闸（零依赖；v2.1 VSCode 设置页形态）。
 *
 * 三组断言：
 *  1. G12 同口径静态串（真源 tools/conformance/src/slices/slice-19-admin-rbac-audit.ts
 *     :1409-1493）—— 真栈 conformance 跑 Docker 成本高，本地先用同一份针脚清单秒级拦回归。
 *     注意 G12 的「逐字一致」比对的是「服务出字节 === 仓库文件」，这里只做针脚包含检查；
 *     字节一致由重建镜像天然满足。
 *     ⚠️ 本清单**另含非 G12 的片内针脚**（不在 slice-19 真源里；如销毁上账片的
 *     `fin-burn-line` / `销毁：残差 `）——「真源 = slice-19」仅覆盖 G12 那批。
 *  2. v2.1 结构断言：两栏壳/树/设置页新 id 就位；1a 三栏旧 id 与 #view-nav 已消失；
 *     nav-config-btn 以 hidden 锚点保留；CONFIG_IA 与 CONFIG_CONTROLS 覆盖 119 个简单 + 13 个结构化键。
 *  3. 控件定稿表：100 简单键的 type/后缀/step 与方案 v2.1 逐键定论表一致（防单位臆造回潮）。
 *
 * 退出码：0 全过；1 有失败（逐条打印）。
 */

import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(resolve(REPO_ROOT, p), 'utf8');

const failures = [];
let checks = 0;
const ok = (cond, label) => {
  checks += 1;
  if (!cond) failures.push(label);
};

/* ── 0. 文件存在 ─────────────────────────────────────────────── */
const FILES = ['admin/index.html', 'admin/app.js', 'admin/style.css'];
for (const f of FILES) ok(existsSync(resolve(REPO_ROOT, f)), `文件存在：${f}`);
const html = read('admin/index.html');
const app = read('admin/app.js');
const css = read('admin/style.css');

/* ── 1. app.js 针脚（逐字照 slice-19:1409-1444 + 六页签 + 片内自有针脚） ───── */
const APP_NEEDLES = [
  '/api/admin/login',
  '/api/admin/logout',
  '/api/admin/wallet/ops',
  '/api/admin/wallet/summary',
  '/api/admin/wallet/reverse',
  '/api/admin/wallet/reconcile/run',
  '/api/admin/wallet/reconcile/orphans',
  '/api/admin/config/changes',
  '/api/admin/login-events',
  '/api/admin/accounts/changes',
  '/api/admin/accounts',
  '/api/admin/risk/reviews',
  '/api/admin/risk/users/',
  '/device-binding',
  '/device-unbind-marker',
  '/api/admin/risk/actions',
  '/api/admin/pay/orders',
  '/api/admin/pay/refunds',
  '/api/admin/pay/withdrawals',
  '/api/admin/pay/actions',
  '/api/admin/pay-channel/',
  'pay-channel-view',
  'nav-pay-channel-btn',
  'pay-channel-row-',
  '/api/admin/ad-channel/',
  'ad-channel-view',
  'nav-ad-channel-btn',
  'ad-channel-row-',
  '管理面未启用（未创建任何管理员账号）',
  '账号已停用，请联系超级管理员',
  'ftl-admin-username',
  'ftl-admin-role',
  '六页签',
  'fin-burn-line',
  '销毁：残差 ',
  'fin-entryfee-skip-line',
  '台费漏收：笔数 ',
  'fin-game-type',
  'gameLabelText',
];
for (const needle of APP_NEEDLES) {
  ok(app.includes(needle), `app.js 含 G12 针脚 ${JSON.stringify(needle)}`);
}
ok(!app.includes('innerHTML'), 'app.js 零 innerHTML（textContent 输出编码纪律）');

/* ── 2. index.html 针脚 ──────────────────────────────────────── */
for (const needle of [
  'login-username',
  'FTL 管理面',
  'pay-orders-view',
  'pay-refunds-view',
  'pay-withdrawals-view',
  'audit-tab-pay',
  'nav-pay-orders-btn',
  'pay-channel-view',
  'nav-pay-channel-btn',
  '支付渠道',
  'notify-channel-view',
  'nav-notify-channel-btn',
  '通知通道',
  'ad-channel-view',
  'nav-ad-channel-btn',
  '广告回调',
  'fin-burn-line',
  'fin-entryfee-skip-line',
  'fin-cardcounter-purchases-line',
  'fin-cardcounter-consumptions-line',
  'fin-game-type',
  '玩法',
]) {
  ok(html.includes(needle), `index.html 含 G12 针脚 ${JSON.stringify(needle)}`);
}
const finSelect = /<select id="fin-source">([\s\S]*?)<\/select>/.exec(html)?.[1] ?? '';
const optCount = (finSelect.match(/<option /g) ?? []).length;
ok(optCount === 14, `财务「来源」下拉恰 14 项（实测 ${optCount}）`);
for (const source of ['recharge', 'refund_hold', 'refund_rollback', 'withdraw_hold', 'withdraw_rollback']) {
  ok(finSelect.includes(`value="${source}"`), `来源下拉含 value="${source}"`);
}
ok(finSelect.includes('value="entry_fee"'), '来源下拉含 value="entry_fee"');
ok(finSelect.includes('value="card_counter"'), '来源下拉含 value="card_counter"');

/* ── 3. v2.1 结构 id：新壳就位 ───────────────────────────────── */
for (const id of [
  'side-nav',
  'content-host',
  'settings-host',
  'settings-search',
  'settings-rows',
  'nav-cfg-ddz-btn',
  'nav-cfg-pdk-btn',
  'nav-cfg-mahjong-overview-btn',
  'nav-cfg-mahjong-xzdd-btn',
  'nav-cfg-mahjong-xlch-btn',
  'nav-cfg-mahjong-xzdd_hz-btn',
  'nav-cfg-mahjong-xlch_hz-btn',
  'nav-cfg-mahjong-tdh-btn',
  'nav-cfg-mahjong-sx-btn',
  'nav-group-mahjong',
  'nav-cfg-economy-btn',
  'nav-cfg-paycfg-btn',
  'nav-cfg-riskcfg-btn',
  'nav-cfg-runtime-btn',
  'nav-cfg-dataad-btn',
  'nav-cfg-invite-btn',
  'nav-cfg-ungrouped-btn',
]) {
  ok(html.includes(`id="${id}"`), `index.html 含 v2.1 新 id #${id}`);
}
// nav-config-btn 无叶子但 VIEWS 运行时引用：以 hidden 锚点保留（同标签内含 id 与 hidden）。
const anchorTag = /<button\b[^>]*\bid="nav-config-btn"[^>]*>/.exec(html)?.[0]
  ?? /<button\b[^>]*id="nav-config-btn"[^>]*>/.exec(html)?.[0] ?? '';
ok(anchorTag !== '' && /\bhidden\b/.test(anchorTag), '#nav-config-btn 以 hidden 锚点按钮保留');

/* ── 3b. v2.1 旧 id / 旧顶栏必须已从三件套消失 ──────────────── */
const REMOVED_IDS = [
  'view-nav',
  'cfg-nav',
  'cfg-search',
  'cfg-tabs',
  'key-pane-title',
  'key-list',
  'editor-key',
  'editor-version',
  'editor-body',
  'save-btn',
  'bool-input',
  'json-input',
];
for (const id of REMOVED_IDS) {
  ok(!html.includes(`id="${id}"`), `index.html 已移除旧 id #${id}`);
  ok(!new RegExp(`\\$\\(['"]${id}['"]\\)`).test(app), `app.js 已无 ${JSON.stringify(`$('${id}')`)} 引用`);
}

// 2026-10-21 IA 合并：客户端接入叶并入「风控安全」域（页内页签），旧叶/计数锚点必须消失。
ok(!html.includes('nav-cfg-client-btn'), 'index.html 已移除 nav-cfg-client-btn');
ok(!html.includes('nav-count-client'), 'index.html 已移除 nav-count-client');
ok(!app.includes('nav-cfg-client-btn'), 'app.js 已无 nav-cfg-client-btn 引用');

// 2026-12-05 四川麻将两变体：旧单麻将叶/计数锚点必须消失（组头键不占叶，两变体各一叶）。
ok(!html.includes('id="nav-cfg-mahjong-btn"'), 'index.html 已移除旧麻将叶 nav-cfg-mahjong-btn');
ok(!app.includes('nav-cfg-mahjong-btn'), 'app.js 已无旧麻将叶引用');
ok(!html.includes('id="nav-count-mahjong"'), 'index.html 已移除旧麻将计数锚点');

/* ── 3c. app.js v2.1 关键机制在 ──────────────────────────────── */
for (const needle of ['const CONFIG_CONTROLS', 'function renderSettings', 'function putConfigKey', 'function openCfgDomain']) {
  ok(app.includes(needle), `app.js 含 ${needle}`);
}

/* ── 4. 键集合完整性：CONFIG_IA 与 protocol CONFIG_KEYS 相等 ─── */
/** 取「起点字面量之后到括号配平结束」之间的源码块。 */
function balancedBlock(src, startLiteral, openCh = '[', closeCh = ']') {
  const start = src.indexOf(startLiteral);
  if (start === -1) return '';
  const open = src.indexOf(openCh, start);
  let depth = 0;
  for (let i = open; i < src.length; i += 1) {
    const ch = src[i];
    if (ch === openCh) depth += 1;
    else if (ch === closeCh) {
      depth -= 1;
      if (depth === 0) return src.slice(open, i + 1);
    }
  }
  return '';
}
const protocolBlock = balancedBlock(read('packages/protocol/src/config.ts'), 'CONFIG_KEYS = [');
const iaBlock = balancedBlock(app, 'const CONFIG_IA');
/** 键形态：'ns.key...' 引号串。客户端接入片：段内允许数字（首字符仍须字母）——既有键无数字段，
 *  该形态此前不可达；收集面只增不减（放宽收集而非弱化断言，旧模式 [a-z]+(?:\.[a-zA-Z]+)+ 对
 *  'client.h5Enabled' 零命中）。 */
const QUOTED_DOTTED = /['"]([a-z][a-z0-9]*(?:\.[a-zA-Z][a-zA-Z0-9_]*)+)['"]/g;
const collect = (block) => {
  const out = [];
  let m;
  QUOTED_DOTTED.lastIndex = 0;
  while ((m = QUOTED_DOTTED.exec(block))) out.push(m[1]);
  return out;
};
const protoSet = new Set(collect(protocolBlock));
const legacyProtoBlock = balancedBlock(read('packages/protocol/src/config.ts'), 'LEGACY_CONFIG_KEYS = [');
const legacyAdminBlock = balancedBlock(app, 'const LEGACY_CONFIG_KEYS = [');
const legacyProtoSet = new Set(collect(legacyProtoBlock));
const legacyAdminSet = new Set(collect(legacyAdminBlock));
const activeProtoSet = new Set([...protoSet].filter((k) => !legacyProtoSet.has(k)));
const iaKeySet = new Set(collect(iaBlock));
ok(legacyProtoSet.size === 16, `protocol LEGACY_CONFIG_KEYS 恰 16 键（实测 ${legacyProtoSet.size}）`);
ok(
  [...legacyProtoSet].every((k) => legacyAdminSet.has(k)) &&
    [...legacyAdminSet].every((k) => legacyProtoSet.has(k)),
  'admin LEGACY_CONFIG_KEYS 与 protocol 逐键相等',
);
ok(protoSet.size === 222, `protocol CONFIG_KEYS 恰 222 键（实测 ${protoSet.size}）`);
ok(activeProtoSet.size === 206, `active = CONFIG_KEYS − LEGACY 恰 206 键（实测 ${activeProtoSet.size}）`);
ok(iaKeySet.size === 206, `CONFIG_IA 覆盖 206 键（实测 ${iaKeySet.size}）`);
ok([...activeProtoSet].every((k) => iaKeySet.has(k)), 'CONFIG_IA 未漏 active 键');
ok([...iaKeySet].every((k) => activeProtoSet.has(k)), 'CONFIG_IA 无表外/旧键');

/* 2026-12-05 四川麻将两变体（D1）：组头总闸 + 两变体域；旧单麻将域必须已移除。 */
ok(app.includes("groupHeaderKeys: ['game.mahjong.enabled']"), '四川麻将组头总闸');
ok(app.includes("id: 'mahjong-xzdd'"), '血战变体域');
ok(app.includes("id: 'mahjong-xlch'"), '血流变体域');
ok(app.includes("id: 'mahjong-xzdd_hz'"), '红中血战变体域');
ok(app.includes("id: 'mahjong-xlch_hz'"), '红中血流变体域');
ok(app.includes("id: 'mahjong-tdh'"), '广东推倒胡变体域');
ok(app.includes("id: 'mahjong-sx'"), '山西麻将变体域');
ok(!app.includes("name: '四川麻将',"), '旧单麻将域已移除');
ok(!iaBlock.includes("id: 'mahjong',"), 'CONFIG_IA 无旧 mahjong 域');

/* 2026-10-21 IA 合并：客户端接入两键归入 risk 域末尾页签（不新增独立域）。 */
ok(!/id:\s*'client'/.test(iaBlock), 'CONFIG_IA 无独立 client 域');
const riskDomainBlock =
  /id: 'risk',\s*\r?\n\s*name: '风控安全',\s*\r?\n\s*tabs: \[([\s\S]*?)\r?\n {8}\],\r?\n {6}\},/.exec(iaBlock)?.[1] ?? '';
ok(riskDomainBlock !== '', '找到 risk 域块');
ok(riskDomainBlock.includes("id: 'clientGate'"), 'risk 域含 clientGate 页签');
ok(
  riskDomainBlock.includes("'client.appEnabled'") && riskDomainBlock.includes("'client.h5Enabled'"),
  '客户端接入两键位于 risk 域内',
);
ok(
  riskDomainBlock.includes("id: 'emergency'") &&
    riskDomainBlock.includes("name: '紧急止血'") &&
    riskDomainBlock.includes("'site.maintenanceEnabled'") &&
    riskDomainBlock.includes("'auth.registerEnabled'"),
  '紧急止血页签与两键位于 risk 域内',
);
const pdkStart = iaBlock.indexOf("id: 'pdk'");
const pdkEnd = pdkStart >= 0 ? iaBlock.indexOf("group: '麻将'", pdkStart) : -1;
const pdkDomainBlock =
  pdkStart >= 0 ? iaBlock.slice(pdkStart, pdkEnd >= 0 ? pdkEnd : undefined) : '';
ok(pdkDomainBlock !== '', '找到 pdk 域块');
const pdkTabsBlock =
  /id: 'pdk',\s*name: '跑得快',\s*headerKeys: \[[^\]]*\],\s*tabs: \[([\s\S]*?)\r?\n {8}\],/.exec(pdkDomainBlock)?.[1] ?? '';
ok(
  [...pdkTabsBlock.matchAll(/id: '([^']+)'/g)].map((m) => m[1]).join(',') ===
    'rules,scoring,rooms,goldEconomy,risk',
  'pdk 域恰 5 页签且顺序 rules/scoring/rooms/goldEconomy/risk',
);
ok(
  pdkDomainBlock.includes("'game.paodekuai.risk.winRateThreshold'") &&
    pdkDomainBlock.includes("'game.paodekuai.risk.minGames'") &&
    pdkDomainBlock.includes("'game.paodekuai.risk.player2.winRateThreshold'") &&
    pdkDomainBlock.includes("'game.paodekuai.risk.player2.minGames'") &&
    pdkDomainBlock.includes("'game.paodekuai.risk.player3.winRateThreshold'") &&
    pdkDomainBlock.includes("'game.paodekuai.risk.player3.minGames'") &&
    pdkDomainBlock.includes("'game.paodekuai.risk.player4.winRateThreshold'") &&
    pdkDomainBlock.includes("'game.paodekuai.risk.player4.minGames'") &&
    pdkDomainBlock.includes("'game.paodekuai.risk.autoThrottleScore'"),
  'pdk 风控 9 键位于 pdk 域内',
);
ok(pdkDomainBlock.includes("'game.levels.paodekuai'"), 'pdk 档位表在 pdk 域');
ok(
  pdkDomainBlock.includes("'game.paodekuai.twoPlayerEnabled'") &&
    pdkDomainBlock.includes("'game.paodekuai.nonThreePlayerEnabled'"),
  'pdk 2/4 人两闸位于 pdk 域内',
);
const pdkRoomsBlock =
  /id: 'rooms',\s*\r?\n\s*name: '场次开关',\s*\r?\n\s*keys: \[([\s\S]*?)\]/.exec(pdkDomainBlock)?.[1] ?? '';
ok(
  pdkRoomsBlock.includes("'game.paodekuai.twoPlayerEnabled'") &&
    pdkRoomsBlock.includes("'game.paodekuai.nonThreePlayerEnabled'"),
  'pdk 2/4 人两闸并入「场次开关」页签',
);
ok(!/id: 'switches'/.test(pdkDomainBlock), 'pdk 域无 switches 页签');
ok(iaBlock.includes("'game.levels.doudizhu'"), 'ddz 档位表用新键 game.levels.doudizhu');

/* 玩法顶部开关（2026-10-24）：headerKeys 运行时键集/无重复/备注/默认值/渲染接线/纯函数行为。 */
const iaKeys = collect(iaBlock);
ok(iaKeys.length === iaKeySet.size, `CONFIG_IA 键无重复（${iaKeys.length} 条 / ${iaKeySet.size} 唯一）`);
ok(/const IA_KEY_SET = new Set\([\s\S]*?groupHeaderKeys[\s\S]*?headerKeys/.test(app), 'IA_KEY_SET 纳入组头键与 headerKeys');
ok((pdkDomainBlock.match(/'game\.paodekuai\.enabled'/g) ?? []).length === 1, 'pdk enabled 只出现一次（headerKeys）');
const notesBlock = balancedBlock(app, 'const CONFIG_NOTES = {', '{', '}');
ok(notesBlock.includes("'game.doudizhu.enabled'"), 'CONFIG_NOTES 含斗地主总开关');
const ddzRiskFallbackBlock =
  /'game\.doudizhu\.risk\.winRateThreshold':\s*\[([\s\S]*?)\n  \],/.exec(notesBlock)?.[1] ?? '';
const ddzRiskFallbackMinBlock =
  /'game\.doudizhu\.risk\.minGames':\s*\[([\s\S]*?)\n  \],/.exec(notesBlock)?.[1] ?? '';
ok(
  ddzRiskFallbackBlock.includes('回退键') && ddzRiskFallbackMinBlock.includes('回退键'),
  '斗地主全局风控两键备注写明“回退键”（player2/3 优先）',
);

ok(/['"]game\.doudizhu\.twoPlayerEnabled['"]:\s*\[/.test(notesBlock), 'CONFIG_NOTES 含斗地主 2 人开关');
ok(notesBlock.includes("'game.paodekuai.enabled'"), 'CONFIG_NOTES 含跑得快总开关');
ok(
  /'game\.paodekuai\.risk\.winRateThreshold':\s*\[/.test(notesBlock) &&
    /'game\.paodekuai\.risk\.minGames':\s*\[/.test(notesBlock) &&
    /'game\.paodekuai\.risk\.player2\.winRateThreshold':\s*\[/.test(notesBlock) &&
    /'game\.paodekuai\.risk\.player2\.minGames':\s*\[/.test(notesBlock) &&
    /'game\.paodekuai\.risk\.player3\.winRateThreshold':\s*\[/.test(notesBlock) &&
    /'game\.paodekuai\.risk\.player3\.minGames':\s*\[/.test(notesBlock) &&
    /'game\.paodekuai\.risk\.player4\.winRateThreshold':\s*\[/.test(notesBlock) &&
    /'game\.paodekuai\.risk\.player4\.minGames':\s*\[/.test(notesBlock) &&
    /'game\.paodekuai\.risk\.autoThrottleScore':\s*\[/.test(notesBlock),
  'CONFIG_NOTES 以条目形态含跑得快风控 9 键（防注释假绿）',
);
const oldPdkRiskNoteBlock =
  /'game\.paodekuai\.risk\.winRateThreshold':\s*\[([\s\S]*?)\n  \],/.exec(notesBlock)?.[1] ?? '';
ok(oldPdkRiskNoteBlock.includes('回退'), '跑得快旧胜率阈值备注写明“回退键”');
ok(
  /'game\.paodekuai\.twoPlayerEnabled':\s*\[/.test(notesBlock) &&
    /'game\.paodekuai\.nonThreePlayerEnabled':\s*\[/.test(notesBlock),
  'CONFIG_NOTES 以条目形态含跑得快 2/4 两闸（防注释假绿）',
);
const noteKeys = [...notesBlock.matchAll(/^  '([^']+)': \[/gm)].map((m) => m[1]);
ok(noteKeys.length === 206, `CONFIG_NOTES 恰 206 条（实测 ${noteKeys.length}）`);
/* 2026-10-25：跑得快规则/计分/开关 + 2/4 人闸备注齐全（此前落进「通用说明」兜底文案）。 */
const PDK_NOTE_KEYS = [
  'game.levels.paodekuai',
  'game.paodekuai.bareTrioEnabled',
  'game.paodekuai.trioWithPairEnabled',
  'game.paodekuai.bareAirplaneEnabled',
  'game.paodekuai.fourWithTwoEnabled',
  'game.paodekuai.fourWithTwoPairKickerAllowed',
  'game.paodekuai.airplaneWings',
  'game.paodekuai.bombMultiplierEnabled',
  'game.paodekuai.guanMultiplierEnabled',
  'game.paodekuai.springMultiplierEnabled',
  'game.paodekuai.multiplierCap',
  'game.paodekuai.baobenEnabled',
  'game.paodekuai.twoPlayerEnabled',
  'game.paodekuai.nonThreePlayerEnabled',
  'game.paodekuai.risk.winRateThreshold',
  'game.paodekuai.risk.minGames',
  'game.paodekuai.risk.player2.winRateThreshold',
  'game.paodekuai.risk.player2.minGames',
  'game.paodekuai.risk.player3.winRateThreshold',
  'game.paodekuai.risk.player3.minGames',
  'game.paodekuai.risk.player4.winRateThreshold',
  'game.paodekuai.risk.player4.minGames',
  'game.paodekuai.risk.autoThrottleScore',
];
const missingPdkNotes = PDK_NOTE_KEYS.filter((k) => !noteKeys.includes(k));
ok(
  missingPdkNotes.length === 0,
  `CONFIG_NOTES 覆盖跑得快规则/计分/开关/人数闸 ${PDK_NOTE_KEYS.length} 键（缺：${missingPdkNotes.join(', ') || '无'}）`,
);
/* 2026-12-05：四川麻将两变体 22 新键备注齐全 + 旧 12 键备注已删 + 总闸备注改写。 */
const MAHJONG_NOTE_KEYS = [
  'game.mahjong.xzdd.enabled',
  'game.mahjong.xzdd.freeRoomEnabled',
  'game.mahjong.xzdd.goldRoomEnabled',
  'game.mahjong.xzdd.friendRoomEnabled',
  'game.mahjong.xzdd.freeBotFillEnabled',
  'game.mahjong.xzdd.goldBotFillEnabled',
  'game.mahjong.xzdd.entryMultiplier',
  'game.mahjong.xzdd.rakePercent',
  'game.mahjong.xzdd.sbrGoldEnabled',
  'game.mahjong.xzdd.rules',
  'game.levels.mahjong.xzdd',
  'game.mahjong.xlch.enabled',
  'game.mahjong.xlch.freeRoomEnabled',
  'game.mahjong.xlch.goldRoomEnabled',
  'game.mahjong.xlch.friendRoomEnabled',
  'game.mahjong.xlch.freeBotFillEnabled',
  'game.mahjong.xlch.goldBotFillEnabled',
  'game.mahjong.xlch.entryMultiplier',
  'game.mahjong.xlch.rakePercent',
  'game.mahjong.xlch.sbrGoldEnabled',
  'game.mahjong.xlch.rules',
  'game.levels.mahjong.xlch',
  'game.mahjong.tdh.enabled',
  'game.mahjong.tdh.twoPlayerEnabled',
  'game.mahjong.tdh.freeRoomEnabled',
  'game.mahjong.tdh.goldRoomEnabled',
  'game.mahjong.tdh.friendRoomEnabled',
  'game.mahjong.tdh.freeBotFillEnabled',
  'game.mahjong.tdh.goldBotFillEnabled',
  'game.mahjong.tdh.entryMultiplier',
  'game.mahjong.tdh.rakePercent',
  'game.mahjong.tdh.sbrGoldEnabled',
  'game.mahjong.tdh.rules',
  'game.levels.mahjong.tdh',
  'game.mahjong.sx.enabled',
  'game.mahjong.sx.freeRoomEnabled',
  'game.mahjong.sx.goldRoomEnabled',
  'game.mahjong.sx.friendRoomEnabled',
  'game.mahjong.sx.freeBotFillEnabled',
  'game.mahjong.sx.goldBotFillEnabled',
  'game.mahjong.sx.entryMultiplier',
  'game.mahjong.sx.rakePercent',
  'game.mahjong.sx.sbrGoldEnabled',
  'game.mahjong.sx.rules',
  'game.mahjong.ermj.rules',
  'game.levels.mahjong.sx',
  'game.levels.mahjong.ermj',
  'game.mahjong.ermj.enabled',
  'game.mahjong.ermj.freeRoomEnabled',
  'game.mahjong.ermj.goldRoomEnabled',
  'game.mahjong.ermj.friendRoomEnabled',
  'game.mahjong.ermj.freeBotFillEnabled',
  'game.mahjong.ermj.goldBotFillEnabled',
  'game.mahjong.ermj.sbrGoldEnabled',
  ...['xzdd_hz', 'xlch_hz'].flatMap((v) => [
    `game.mahjong.${v}.enabled`,
    `game.mahjong.${v}.freeRoomEnabled`,
    `game.mahjong.${v}.goldRoomEnabled`,
    `game.mahjong.${v}.friendRoomEnabled`,
    `game.mahjong.${v}.freeBotFillEnabled`,
    `game.mahjong.${v}.goldBotFillEnabled`,
    `game.mahjong.${v}.entryMultiplier`,
    `game.mahjong.${v}.rakePercent`,
    `game.mahjong.${v}.sbrGoldEnabled`,
    `game.mahjong.${v}.rules`,
    `game.levels.mahjong.${v}`,
  ]),
  'game.mahjong.xzdd.exchangeThreeSelectable',
  'game.mahjong.xlch.exchangeThreeSelectable',
  'game.mahjong.xzdd_hz.exchangeThreeSelectable',
  'game.mahjong.xlch_hz.exchangeThreeSelectable',
];
const missingMahjongNotes = MAHJONG_NOTE_KEYS.filter((k) => !noteKeys.includes(k));
ok(
  missingMahjongNotes.length === 0,
  `CONFIG_NOTES 覆盖麻将两变体 ${MAHJONG_NOTE_KEYS.length} 键（缺：${missingMahjongNotes.join(', ') || '无'}）`,
);
for (const gone of [
  'game.mahjong.freeRoomEnabled',
  'game.mahjong.goldRoomEnabled',
  'game.mahjong.friendRoomEnabled',
  'game.mahjong.freeBotFillEnabled',
  'game.mahjong.goldBotFillEnabled',
  'game.mahjong.entryMultiplier',
  'game.mahjong.rakePercent',
  'game.mahjong.sbrGoldEnabled',
  'game.mahjong.rules',
  'game.mahjong.xlchEnabled',
  'game.mahjong.xlchEntryMultiplier',
  'game.levels.mahjong',
]) {
  ok(!noteKeys.includes(gone), `CONFIG_NOTES 已删旧键备注 ${gone}`);
}
const mjMasterNote =
  /'game\.mahjong\.enabled': \[([\s\S]*?)\n  \],/.exec(notesBlock)?.[1] ?? '';
ok(mjMasterNote.includes('七变体'), '麻将总闸备注改写为七变体共用总闸（防旧文案回潮）');
ok(mjMasterNote.includes('麻将总览'), '麻将总闸备注提及「麻将总览」页');
const defaultsBlock = balancedBlock(app, 'const GAME_SWITCH_DEFAULTS = {', '{', '}');
ok(/['"]game\.doudizhu\.enabled['"]\s*:\s*true/.test(defaultsBlock), '默认值：斗地主 true');
ok(/['"]game\.paodekuai\.enabled['"]\s*:\s*false/.test(defaultsBlock), '默认值：跑得快 false');
ok(/['"]game\.mahjong\.enabled['"]\s*:\s*false/.test(defaultsBlock), '默认值：麻将总闸 false');
ok(/['"]game\.mahjong\.xzdd\.enabled['"]\s*:\s*true/.test(defaultsBlock), '默认值：血战到底 true');
ok(/['"]game\.mahjong\.xlch\.enabled['"]\s*:\s*false/.test(defaultsBlock), '默认值：血流成河 false');
ok(/['"]game\.mahjong\.xzdd_hz\.enabled['"]\s*:\s*false/.test(defaultsBlock), '默认值：红中血战 false');
ok(/['"]game\.mahjong\.xlch_hz\.enabled['"]\s*:\s*false/.test(defaultsBlock), '默认值：红中血流 false');
ok(/['"]game\.mahjong\.tdh\.enabled['"]\s*:\s*false/.test(defaultsBlock), '默认值：广东推倒胡 false');
ok(/['"]game\.mahjong\.sx\.enabled['"]\s*:\s*false/.test(defaultsBlock), '默认值：山西麻将 false');
const renderRowsBlock = /function renderConfigRows\([\s\S]*?\n\}/.exec(app)?.[0] ?? '';
ok(renderRowsBlock.includes('renderCfgDomain('), 'renderConfigRows 调用 renderCfgDomain');
const fnBody = balancedBlock(app, 'function lastEnabledGameWarning', '{', '}');
ok(fnBody !== '', '找到 lastEnabledGameWarning');
const variantFnBody = balancedBlock(app, 'function lastVariantWarning', '{', '}');
ok(variantFnBody !== '', '找到 lastVariantWarning');
const lastWarn = new Function(
  `return function lastEnabledGameWarning(currentConfig, targetKey, defaults, switchKeys, variantGroups) ${fnBody}`,
)();
const lastVariantWarn = new Function(
  `return function lastVariantWarning(currentConfig, targetKey, defaults, variantGroups) ${variantFnBody}`,
)();
const swDefaults = {
  'game.doudizhu.enabled': true,
  'game.paodekuai.enabled': false,
  'game.mahjong.enabled': false,
  'game.mahjong.xzdd.enabled': true,
  'game.mahjong.xlch.enabled': false,
};
const swKeys = ['game.doudizhu.enabled', 'game.paodekuai.enabled', 'game.mahjong.enabled'];
const mjVariants = {
  'game.mahjong.enabled': {
    name: '四川麻将',
    keys: ['game.mahjong.xzdd.enabled', 'game.mahjong.xlch.enabled'],
  },
};
ok(
  lastWarn(
    { 'game.doudizhu.enabled': { value: true } },
    'game.doudizhu.enabled',
    swDefaults,
    swKeys,
    mjVariants,
  ) === true,
  'lastEnabledGameWarning：关最后一个玩法 ⇒ 提示（跑得快/麻将默认关）',
);
ok(
  lastWarn(
    {
      'game.doudizhu.enabled': { value: true },
      'game.mahjong.enabled': { value: true },
      'game.mahjong.xzdd.enabled': { value: true },
    },
    'game.doudizhu.enabled',
    swDefaults,
    swKeys,
    mjVariants,
  ) === false,
  'lastEnabledGameWarning：麻将总闸+血战开 ⇒ 不提示（按“可玩变体”判定）',
);
ok(
  lastWarn(
    {
      'game.doudizhu.enabled': { value: true },
      'game.mahjong.enabled': { value: true },
      'game.mahjong.xzdd.enabled': { value: false },
      'game.mahjong.xlch.enabled': { value: false },
    },
    'game.doudizhu.enabled',
    swDefaults,
    swKeys,
    mjVariants,
  ) === true,
  'lastEnabledGameWarning：总闸开但两变体都关 ⇒ 没有可玩变体仍提示',
);
ok(
  lastWarn({}, 'game.doudizhu.enabled', swDefaults, swKeys, mjVariants) === true,
  'lastEnabledGameWarning：缺键按默认值判定',
);
ok(
  lastVariantWarn(
    {
      'game.mahjong.xzdd.enabled': { value: true },
      'game.mahjong.xlch.enabled': { value: false },
    },
    'game.mahjong.xlch.enabled',
    swDefaults,
    mjVariants,
  ) === false,
  'lastVariantWarning：同组另一变体开 ⇒ 不提示',
);
ok(
  lastVariantWarn(
    {
      'game.mahjong.xzdd.enabled': { value: false },
      'game.mahjong.xlch.enabled': { value: false },
    },
    'game.mahjong.xlch.enabled',
    swDefaults,
    mjVariants,
  ) === true,
  'lastVariantWarning：同组另一变体也关 ⇒ 提示',
);
ok(
  lastVariantWarn({}, 'game.doudizhu.enabled', swDefaults, mjVariants) === false,
  'lastVariantWarning：非变体键不适用',
);

/* ── 4b. 麻将变体大厅可见性纯函数（2026-12-20 麻将总览片）真值表 ── */
const mjVariantStateBody = functionBody(app, 'function mahjongVariantState');
ok(mjVariantStateBody !== '', '找到 mahjongVariantState 函数体');
let mjVariantStateFn = () => null;
if (mjVariantStateBody !== '') {
  try {
    mjVariantStateFn = new Function(
      `return function mahjongVariantState(currentConfig, variant, defaults) ${mjVariantStateBody}`,
    )();
  } catch {
    mjVariantStateFn = () => null;
  }
}
const mjVariantState = (...args) => mjVariantStateFn(...args) ?? {};
const mjDefaults = {
  'game.mahjong.enabled': false,
  'game.mahjong.xzdd.enabled': true,
  'game.mahjong.xlch.enabled': false,
};
const mjVisibleState = mjVariantState(
  {
    'game.mahjong.enabled': { value: true },
    'game.mahjong.xzdd.enabled': { value: true },
    'game.mahjong.xzdd.freeRoomEnabled': { value: true },
    'game.levels.mahjong.xzdd': { value: [{ baseScore: 15 }, { baseScore: 80 }] },
    'game.mahjong.xzdd.rules': { value: { preset: 'chengdu' } },
  },
  'xzdd',
  mjDefaults,
);
ok(mjVisibleState.visible === true, 'mahjongVariantState：四条件满足 ⇒ visible=true');
ok(
  JSON.stringify(mjVisibleState.missing) === '[]',
  'mahjongVariantState：四条件满足 ⇒ missing 为空',
);
ok(
  mjVisibleState.levelsCount === 2 && mjVisibleState.rulesPresent === true,
  'mahjongVariantState：档位表计数与规则存在识别',
);
ok(
  mjVisibleState.masterLoaded === true &&
    mjVisibleState.levelsLoaded === true &&
    mjVisibleState.rulesLoaded === true,
  'mahjongVariantState：三个 loaded 标志',
);
const mjMissingDefaults = mjVariantState({}, 'xzdd', mjDefaults);
ok(
  mjMissingDefaults.masterLoaded === false &&
    mjMissingDefaults.masterOn === false &&
    mjMissingDefaults.variantOn === true,
  'mahjongVariantState：{} + xzdd 缺键按 defaults（总闸关/血战开）',
);
ok(
  JSON.stringify(mjMissingDefaults.missing) ===
    JSON.stringify(['总闸未开', '场次全关', '档位表为空']),
  'mahjongVariantState：{} + xzdd 缺失项顺序',
);
const mjXlchMasterOn = mjVariantState({}, 'xlch', { 'game.mahjong.enabled': true });
ok(
  mjXlchMasterOn.masterLoaded === false &&
    mjXlchMasterOn.masterOn === true &&
    mjXlchMasterOn.variantOn === false,
  'mahjongVariantState：{} + xlch + defaults 总闸开 ⇒ masterLoaded=false/masterOn=true/variantOn=false',
);
ok(
  JSON.stringify(mjXlchMasterOn.missing) ===
    JSON.stringify(['变体开关未开', '场次全关', '档位表为空']),
  'mahjongVariantState：masterOn=true 时 missing 不含总闸未开',
);
const mjAllMissing = mjVariantState({}, 'xlch', { 'game.mahjong.enabled': false });
ok(
  JSON.stringify(mjAllMissing.missing) ===
    JSON.stringify(['总闸未开', '变体开关未开', '场次全关', '档位表为空']),
  'mahjongVariantState：缺键缺失项顺序固定',
);
const mjBad = mjVariantState(
  {
    'game.mahjong.enabled': { value: 'true' },
    'game.mahjong.xzdd.enabled': { value: 1 },
    'game.levels.mahjong.xzdd': { value: { a: 1 } },
    'game.mahjong.xzdd.rules': { value: [] },
  },
  'xzdd',
  mjDefaults,
);
ok(
  mjBad.masterOn === false && mjBad.variantOn === false,
  'mahjongVariantState：开关坏值严格按 false',
);
ok(
  mjBad.levelsLoaded === true &&
    mjBad.levelsCount === 0 &&
    mjBad.rulesLoaded === true &&
    mjBad.rulesPresent === false,
  'mahjongVariantState：档位/规则坏值识别且 loaded 区分',
);
const mjBad2 = mjVariantState(
  {
    'game.mahjong.enabled': { value: true },
    'game.mahjong.xzdd.enabled': { value: true },
    'game.levels.mahjong.xzdd': { value: 'x' },
    'game.mahjong.xzdd.rules': { value: null },
  },
  'xzdd',
  mjDefaults,
);
ok(
  mjBad2.levelsCount === 0 && mjBad2.rulesPresent === false,
  'mahjongVariantState：档位表字符串 / 规则 null 视为无效',
);
const mjGold = mjVariantState(
  {
    'game.mahjong.enabled': { value: true },
    'game.mahjong.xzdd.enabled': { value: true },
    'game.mahjong.xzdd.goldRoomEnabled': { value: true },
    'game.levels.mahjong.xzdd': { value: [] },
  },
  'xzdd',
  mjDefaults,
);
ok(
  mjGold.anyRoomOn === true && mjGold.rooms.gold === true && mjGold.rooms.free === false,
  'mahjongVariantState：场次并集（仅金币场开）',
);
ok(
  JSON.stringify(mjGold.missing) === JSON.stringify(['档位表为空']),
  'mahjongVariantState：空档位表缺失项',
);
const mjDefaultsVisible = mjVariantState(
  {
    'game.mahjong.xzdd.goldRoomEnabled': { value: true },
    'game.levels.mahjong.xzdd': { value: [{ baseScore: 15 }] },
  },
  'xzdd',
  { 'game.mahjong.enabled': true, 'game.mahjong.xzdd.enabled': true },
);
ok(
  mjDefaultsVisible.masterOn === true &&
    mjDefaultsVisible.variantOn === true &&
    mjDefaultsVisible.visible === true,
  'mahjongVariantState：defaults 兜底参与可见性',
);

/* ── 5. CONFIG_CONTROLS：119 简单键 + 13 结构化键 = 132；定稿表 ─── */
const STRUCT_KEYS = [
  'game.levels.doudizhu',
  'game.levels.paodekuai',
  'game.levels.mahjong.xzdd',
  'game.levels.mahjong.xlch',
  'game.levels.mahjong.tdh',
  'game.levels.mahjong.sx',
  'game.levels.mahjong.ermj',
  'game.levels.mahjong.xzdd_hz',
  'game.levels.mahjong.xlch_hz',
  'game.mahjong.xzdd.rules',
  'game.mahjong.xlch.rules',
  'game.mahjong.xzdd_hz.rules',
  'game.mahjong.xlch_hz.rules',
  'game.mahjong.tdh.rules',
  'game.mahjong.sx.rules',
  'game.mahjong.ermj.rules',
  'pay.rechargePackages',
  'game.doudizhu.robot.skillDistribution',
  'game.doudizhu.robot.modelBySkill',
];
const BOOL_KEYS = [
  'game.doudizhu.robot.ruleFallback',
  'game.doudizhu.twoPlayerEnabled',
  'game.doudizhu.freeRoomEnabled',
  'game.doudizhu.goldRoomEnabled',
  'game.doudizhu.friendRoomEnabled',
  'game.doudizhu.freeBotFillEnabled',
  'game.doudizhu.goldBotFillEnabled',
  'currency.reliefEnabled',
  'risk.predicate.sameDevice',
  'risk.predicate.sameIp',
  'risk.autoThrottle',
  'risk.deviceBindingEnabled',
  'pay.rechargeEnabled',
  'pay.withdrawEnabled',
  'client.appEnabled',
  'client.h5Enabled',
  'site.maintenanceEnabled',
  'auth.registerEnabled',
  'agent.inviteEnabled',
  'agent.inviteRequired',
  'risk.withdrawReAuthEnabled',
  'game.doudizhu.cardCounterEnabled',
  // 跑得快 5 个场次/好友房/补位开关
  'game.paodekuai.freeRoomEnabled',
  'game.paodekuai.goldRoomEnabled',
  'game.paodekuai.friendRoomEnabled',
  'game.paodekuai.freeBotFillEnabled',
  'game.paodekuai.goldBotFillEnabled',
  // 多玩法（S7.1）：跑得快 12 个布尔键（2026-10-25 起 2/4 分键）
  'game.paodekuai.enabled',
  'game.paodekuai.twoPlayerEnabled',
  'game.paodekuai.nonThreePlayerEnabled',
  'game.paodekuai.bareTrioEnabled',
  'game.paodekuai.trioWithPairEnabled',
  'game.paodekuai.bareAirplaneEnabled',
  'game.paodekuai.fourWithTwoEnabled',
  'game.paodekuai.fourWithTwoPairKickerAllowed',
  'game.paodekuai.bombMultiplierEnabled',
  'game.paodekuai.guanMultiplierEnabled',
  'game.paodekuai.springMultiplierEnabled',
  'game.paodekuai.baobenEnabled',
  'game.doudizhu.enabled',
  // 四川麻将：域总闸 + 每变体 7 布尔键（enabled/free/gold/friend/freeBot/goldBot/sbr）
  'game.mahjong.enabled',
  'game.mahjong.xzdd.enabled',
  'game.mahjong.xzdd.freeRoomEnabled',
  'game.mahjong.xzdd.goldRoomEnabled',
  'game.mahjong.xzdd.friendRoomEnabled',
  'game.mahjong.xzdd.freeBotFillEnabled',
  'game.mahjong.xzdd.goldBotFillEnabled',
  'game.mahjong.xzdd.sbrGoldEnabled',
  'game.mahjong.xlch.enabled',
  'game.mahjong.xlch.freeRoomEnabled',
  'game.mahjong.xlch.goldRoomEnabled',
  'game.mahjong.xlch.friendRoomEnabled',
  'game.mahjong.xlch.freeBotFillEnabled',
  'game.mahjong.xlch.goldBotFillEnabled',
  'game.mahjong.xlch.sbrGoldEnabled',
  'game.mahjong.tdh.enabled',
  'game.mahjong.tdh.twoPlayerEnabled',
  'game.mahjong.tdh.freeRoomEnabled',
  'game.mahjong.tdh.goldRoomEnabled',
  'game.mahjong.tdh.friendRoomEnabled',
  'game.mahjong.tdh.freeBotFillEnabled',
  'game.mahjong.tdh.goldBotFillEnabled',
  'game.mahjong.tdh.sbrGoldEnabled',
  'game.mahjong.sx.enabled',
  'game.mahjong.sx.freeRoomEnabled',
  'game.mahjong.sx.goldRoomEnabled',
  'game.mahjong.sx.friendRoomEnabled',
  'game.mahjong.sx.freeBotFillEnabled',
  'game.mahjong.sx.goldBotFillEnabled',
  'game.mahjong.sx.sbrGoldEnabled',
  'game.mahjong.ermj.enabled',
  'game.mahjong.ermj.freeRoomEnabled',
  'game.mahjong.ermj.goldRoomEnabled',
  'game.mahjong.ermj.friendRoomEnabled',
  'game.mahjong.ermj.freeBotFillEnabled',
  'game.mahjong.ermj.goldBotFillEnabled',
  'game.mahjong.ermj.sbrGoldEnabled',
  ...['xzdd_hz', 'xlch_hz'].flatMap((v) => [
    `game.mahjong.${v}.enabled`,
    `game.mahjong.${v}.freeRoomEnabled`,
    `game.mahjong.${v}.goldRoomEnabled`,
    `game.mahjong.${v}.friendRoomEnabled`,
    `game.mahjong.${v}.freeBotFillEnabled`,
    `game.mahjong.${v}.goldBotFillEnabled`,
    `game.mahjong.${v}.sbrGoldEnabled`,
  ]),
  'game.mahjong.xzdd.exchangeThreeSelectable',
  'game.mahjong.xlch.exchangeThreeSelectable',
  'game.mahjong.xzdd_hz.exchangeThreeSelectable',
  'game.mahjong.xlch_hz.exchangeThreeSelectable',
];
const TEXT_KEYS = ['ad.reliefAdpid', 'game.paodekuai.airplaneWings'];
/** 45 数字键逐键后缀定论（'' = 无后缀；值 = 控件右侧后缀原文）。 */
const NUMBER_SUFFIX = {
  'robot.reclaimIntervalMs': '毫秒',
  'room.matchScanIntervalMs': '毫秒',
  'room.autostartIntervalMs': '毫秒',
  'room.reapIntervalMs': '毫秒',
  'room.matchNoBotMaxWaitMs': '毫秒',
  'pay.scanIntervalMs': '毫秒',
  'pay.reconcileIntervalMs': '毫秒',
  'currency.reconcileIntervalMs': '毫秒',
  'risk.scanIntervalMs': '毫秒',
  'risk.devicesCleanupIntervalMs': '毫秒',
  'record.cleanupIntervalMs': '毫秒',
  'pay.orderExpireMinutes': '分钟',
  'pay.withdrawTimeoutMinutes': '分钟',
  'record.retentionDays': '天',
  'risk.deviceWindowDays': '天',
  'risk.deviceRetentionDays': '天',
  'game.doudizhu.rakePercent': '%',
  'game.doudizhu.entryMultiplier': '倍',
  'game.paodekuai.rakePercent': '%',
  'game.paodekuai.entryMultiplier': '倍',
  'game.mahjong.xzdd.rakePercent': '%',
  'game.mahjong.xzdd.entryMultiplier': '倍',
  'game.mahjong.xlch.rakePercent': '%',
  'game.mahjong.xlch.entryMultiplier': '倍',
  'game.mahjong.tdh.rakePercent': '%',
  'game.mahjong.tdh.entryMultiplier': '倍',
  'game.mahjong.sx.rakePercent': '%',
  'game.mahjong.ermj.rakePercent': '%',
  'game.mahjong.sx.entryMultiplier': '倍',
  'game.mahjong.ermj.entryMultiplier': '倍',
  'game.mahjong.xzdd_hz.rakePercent': '%',
  'game.mahjong.xzdd_hz.entryMultiplier': '倍',
  'game.mahjong.xlch_hz.rakePercent': '%',
  'game.mahjong.xlch_hz.entryMultiplier': '倍',
  'currency.reliefThresholdCoins': '金币',
  'currency.signupGrant': '金币',
  'currency.reliefAmount': '金币',
  'pay.withdrawMinCoins': '金币',
  'pay.withdrawMaxCoinsPerOrder': '金币',
  'pay.withdrawDailyMaxCoins': '金币',
  'pay.coinPerYuan': '金币/元',
  'game.doudizhu.risk.winRateThreshold': '',
  'game.doudizhu.risk.minGames': '',
  'game.doudizhu.risk.player2.winRateThreshold': '',
  'game.doudizhu.risk.player2.minGames': '',
  'game.doudizhu.risk.player3.winRateThreshold': '',
  'game.doudizhu.risk.player3.minGames': '',
  'game.paodekuai.risk.winRateThreshold': '',
  'game.paodekuai.risk.minGames': '',
  'game.paodekuai.risk.player2.winRateThreshold': '',
  'game.paodekuai.risk.player2.minGames': '',
  'game.paodekuai.risk.player3.winRateThreshold': '',
  'game.paodekuai.risk.player3.minGames': '',
  'game.paodekuai.risk.player4.winRateThreshold': '',
  'game.paodekuai.risk.player4.minGames': '',
  'game.paodekuai.risk.autoThrottleScore': '分',
  'game.mahjong.risk.winRateThreshold': '',
  'game.mahjong.risk.minGames': '',
  'game.mahjong.risk.player2.winRateThreshold': '',
  'game.mahjong.risk.player2.minGames': '',
  'game.mahjong.risk.player4.winRateThreshold': '',
  'game.mahjong.risk.player4.minGames': '',
  'game.mahjong.risk.xzdd.winRateThreshold': '',
  'game.mahjong.risk.xzdd.minGames': '',
  'game.mahjong.risk.xlch.winRateThreshold': '',
  'game.mahjong.risk.xlch.minGames': '',
  'game.mahjong.risk.xzdd_hz.winRateThreshold': '',
  'game.mahjong.risk.xzdd_hz.minGames': '',
  'game.mahjong.risk.xlch_hz.winRateThreshold': '',
  'game.mahjong.risk.xlch_hz.minGames': '',
  'game.mahjong.risk.tdh.winRateThreshold': '',
  'game.mahjong.risk.tdh.minGames': '',
  'game.mahjong.risk.sx.winRateThreshold': '',
  'game.mahjong.risk.sx.minGames': '',
  'game.mahjong.risk.ermj.winRateThreshold': '',
  'game.mahjong.risk.ermj.minGames': '',
  'risk.fund.sameDeviceMinGames': '',
  'risk.fund.window7dDays': '天',
  'risk.fund.pairMinGames': '',
  'risk.fund.pairWinRateThreshold': '',
  'risk.fund.pairMinNetWin': '金币',
  'risk.fund.pairFrequencyMinGames': '',
  'risk.fund.scanWindowHours': '小时',
  'risk.fund.rakeMinGames': '',
  'risk.fund.rakeMinAmount': '金币',
  'risk.fund.opsWindowHours': '小时',
  'risk.deviceLimit': '',
  'game.doudizhu.cardCounterPricePerGameCoins': '金币/局',
  'game.doudizhu.cardCounterPricePerHourCoins': '金币/小时',
  'game.paodekuai.multiplierCap': '倍',
};

const controlsBlock = balancedBlock(app, 'const CONFIG_CONTROLS', '{', '}');
ok(controlsBlock !== '', '找到 const CONFIG_CONTROLS 对象块');
/** 每个条目形如  'ns.key': { label: '中文', type: 'number', suffix: '毫秒' }（条目内无嵌套括号；
 *  键段模式同 QUOTED_DOTTED —— 客户端接入片：段内允许数字）。 */
const ENTRY_RE = /['"]([a-z][a-z0-9]*(?:\.[a-zA-Z][a-zA-Z0-9_]*)+)['"]:\s*\{([^{}]*)\}/g;
const entries = new Map();
let em;
while ((em = ENTRY_RE.exec(controlsBlock))) entries.set(em[1], em[2]);

const structSet = new Set(STRUCT_KEYS);
ok(entries.size === 187, `CONFIG_CONTROLS 恰 187 个简单键条目（实测 ${entries.size}）`);
ok([...entries.keys()].every((k) => protoSet.has(k)), 'CONFIG_CONTROLS 条目均为 protocol 键');
ok(STRUCT_KEYS.every((k) => !entries.has(k)), '19 个结构化键不在简单控件表');
ok([...activeProtoSet].every((k) => entries.has(k) || structSet.has(k)), '206 键 = 187 简单 ∪ 19 结构化（无遗漏）');
ok(BOOL_KEYS.every((k) => entries.has(k)), '布尔键清单全部入表');
ok(BOOL_KEYS.length === 95 && BOOL_KEYS.every((k) => /type:\s*'bool'/.test(entries.get(k) ?? '')), '95 布尔键 type=bool');
ok(TEXT_KEYS.every((k) => /type:\s*'text'/.test(entries.get(k) ?? '')), '两个文本键 type=text');
const numberKeys = Object.keys(NUMBER_SUFFIX);
ok(numberKeys.length === 90, `数字键定论表 90 个（实测 ${numberKeys.length}）`);
for (const k of numberKeys) {
  const body = entries.get(k);
  ok(body != null && /type:\s*'number'/.test(body), `${k} type=number`);
  if (body == null) continue;
  const suffixM = /suffix:\s*'([^']*)'/.exec(body);
  const suffix = suffixM ? suffixM[1] : '';
  ok(suffix === NUMBER_SUFFIX[k], `${k} 后缀=${JSON.stringify(NUMBER_SUFFIX[k])}（实测 ${JSON.stringify(suffix)}）`);
}
ok(!/suffix/.test(entries.get('game.doudizhu.risk.winRateThreshold') ?? ''), '胜率阈值不带后缀（0.50–1.00 比率）');
ok(/step:\s*0\.01/.test(entries.get('game.doudizhu.risk.winRateThreshold') ?? ''), '胜率阈值 step=0.01');
ok(!/suffix/.test(entries.get('game.paodekuai.risk.winRateThreshold') ?? ''), '跑得快胜率阈值不带后缀');
ok(/step:\s*0\.01/.test(entries.get('game.paodekuai.risk.winRateThreshold') ?? ''), '跑得快胜率阈值 step=0.01');
ok(!/suffix/.test(entries.get('game.paodekuai.risk.minGames') ?? ''), '跑得快最少局数不带后缀');
for (const n of [2, 3, 4]) {
  const win = `game.paodekuai.risk.player${n}.winRateThreshold`;
  const min = `game.paodekuai.risk.player${n}.minGames`;
  ok(/step:\s*0\.01/.test(entries.get(win) ?? ''), `${win} step=0.01`);
  ok(!/suffix/.test(entries.get(win) ?? ''), `${win} 不带后缀`);
  ok(!/suffix/.test(entries.get(min) ?? ''), `${min} 不带后缀`);
}
ok(/suffix:\s*'分'/.test(entries.get('game.paodekuai.risk.autoThrottleScore') ?? ''), 'PDK 自动限流阈值后缀=分');
for (const key of [
  'game.doudizhu.risk.player2.winRateThreshold',
  'game.doudizhu.risk.player2.minGames',
  'game.doudizhu.risk.player3.winRateThreshold',
  'game.doudizhu.risk.player3.minGames',
]) {
  const escaped = key.replace(/\./g, '\\.');
  ok(
    new RegExp(`'${escaped}':\\s*\\[`).test(notesBlock),
    `CONFIG_NOTES 以条目形态含 ${key}`,
  );
}
// 每条目必须有非空中文 label。
for (const [k, body] of entries) {
  const labelM = /label:\s*'([^']+)'/.exec(body);
  ok(!!labelM && labelM[1].trim() !== '', `${k} 有非空 label`);
}
// 简单/布尔/文本/数字分类合计 = 80（防清单漂移）。
ok(
  BOOL_KEYS.length + TEXT_KEYS.length + numberKeys.length === entries.size,
  `控件分类合计 = entries.size（实测 ${BOOL_KEYS.length + TEXT_KEYS.length + numberKeys.length} / ${entries.size}）`,
);

/* ── 5b. 风控详情：总战绩 + 分玩法（块内断言，防备注假绿）────────── */
const renderRiskDetailBlock = functionBody(app, 'function renderRiskDetail');
ok(renderRiskDetailBlock !== '', '找到 renderRiskDetail 函数体');
ok(
  renderRiskDetailBlock.includes('byGame.textContent =') &&
    renderRiskDetailBlock.includes('分玩法：斗地主'),
  '风控详情渲染分玩法战绩（赋值与文案，防注释假绿）',
);
ok(
  renderRiskDetailBlock.includes('d.stats?.byGame?.doudizhu?.byPlayerCount') &&
    renderRiskDetailBlock.includes('斗地主分人数'),
  '风控详情渲染斗地主分人数（stats.byGame.doudizhu.byPlayerCount）',
);
ok(
  renderRiskDetailBlock.includes('riskModeSummary') && renderRiskDetailBlock.includes('命中模式'),
  '风控详情渲染命中模式（riskModeSummary）',
);
ok(
  /d\.stats\?\.byGame\?\.doudizhu\?\.games\s*\?\?/.test(renderRiskDetailBlock) &&
    /d\.stats\?\.byGame\?\.paodekuai\?\.games\s*\?\?/.test(renderRiskDetailBlock),
  '风控详情 byGame 用可选链（新 admin + 旧 user-service 窗口不崩）',
);

/* ── 5d. B 组：风控队列玩法筛选/10 列/分人数/400 升级提示 ───────── */
ok(
  renderRiskDetailBlock.includes('byPlayerCount') && renderRiskDetailBlock.includes('分人数'),
  '风控详情渲染跑得快分人数（byPlayerCount/分人数）',
);
const riskQueryBody = functionBody(app, 'function riskQuery');
ok(
  riskQueryBody !== '' &&
    riskQueryBody.includes('gameType') &&
    riskQueryBody.includes('variant') &&
    riskQueryBody.includes('playerCount'),
  'riskQuery 带 gameType/variant/playerCount',
);
const buildRiskRowBody = functionBody(app, 'function buildRiskRow');
ok(
  buildRiskRowBody !== '' &&
    buildRiskRowBody.includes('row.gameType') &&
    buildRiskRowBody.includes('riskGameTypeLabel') &&
    buildRiskRowBody.includes('riskModeSummary'),
  'buildRiskRow 渲染玩法标签与模式摘要',
);
const toggleRiskDetailBody = functionBody(app, 'function toggleRiskDetail');
ok(
  toggleRiskDetailBody !== '' && toggleRiskDetailBody.includes('td.colSpan = 10'),
  'toggleRiskDetail 详情行 colSpan=10（不是 buildRiskRow）',
);
const resetRiskBody = functionBody(app, 'function resetRisk');
ok(
  resetRiskBody !== '' &&
    resetRiskBody.includes('gameType') &&
    resetRiskBody.includes('variant') &&
    resetRiskBody.includes('playerCount'),
  'resetRisk 不丢 gameType/variant/playerCount 筛选',
);
ok(app.includes("$('rk-game-type')"), '搜索/重置读取 rk-game-type');
ok(app.includes("$('rk-variant')"), '搜索/重置读取 rk-variant');
ok(app.includes("$('rk-player-count')"), '搜索/重置读取 rk-player-count');
const loadRiskQueueBody = functionBody(app, 'function loadRiskQueue');
ok(
  loadRiskQueueBody !== '' &&
    loadRiskQueueBody.includes('status === 400') &&
    loadRiskQueueBody.includes('filter.gameType') &&
    loadRiskQueueBody.includes('filter.variant') &&
    loadRiskQueueBody.includes('filter.playerCount') &&
    loadRiskQueueBody.includes('请先升级 user-service'),
  'loadRiskQueue 对旧服务 gameType/variant/playerCount 400 显示升级提示',
);
const riskStart = html.indexOf('id="risk-view"');
const riskEnd = riskStart >= 0 ? html.indexOf('</main>', riskStart) : -1;
const riskViewHtml =
  riskStart >= 0 && riskEnd > riskStart ? html.slice(riskStart, riskEnd) : '';
ok(riskViewHtml !== '', '找到 #risk-view 区块');
ok((riskViewHtml.match(/<th>/g) ?? []).length === 10, `#risk-view 表头恰 10 个 <th>（实测 ${(riskViewHtml.match(/<th>/g) ?? []).length}）`);
ok(riskViewHtml.includes('<th>玩法</th>'), '#risk-view 表头含「玩法」列');
ok(html.includes('id="rk-game-type"'), 'index.html 含玩法筛选 #rk-game-type');
ok(html.includes('id="rk-variant"'), 'index.html 含变体筛选 #rk-variant');
ok(html.includes('id="rk-player-count"'), 'index.html 含人数筛选 #rk-player-count');
// 判别力自证：全文件还有财务表的「玩法」表头；上面的断言必须按风险区块切片，不能用全局 includes。
ok((html.match(/<th>玩法<\/th>/g) ?? []).length >= 2, '全文件存在多个「玩法」表头（证明风险区块切片是必要的）');

/* ── 5c. 旧键只读：未分组/搜索都必须排除 LEGACY_KEY_SET ─────────── */
const ungroupedFn = balancedBlock(app, 'function ungroupedKeys', '{', '}');
ok(ungroupedFn !== '' && ungroupedFn.includes('LEGACY_KEY_SET'), '未分组差集排除 LEGACY_KEY_SET');
ok(app.includes('!LEGACY_KEY_SET.has(k) &&'), '搜索遍历排除 LEGACY_KEY_SET');

/* ── 6. 零外链 ───────────────────────────────────────────────── */
ok(!/(?:src|href)\s*=\s*["']https?:\/\//.test(html), 'index.html 无外部 src/href');
ok(!/@import/.test(css), 'style.css 无 @import');
ok(!/url\(\s*["']?https?:/.test(css), 'style.css 无外部 url()');

/* ── 7. 缺省底分去冻结（2026-10-21）──────────────────────────────
 * 缺省改为「档位表最低档」后，后台不得再在行为或文案上强制 15：
 *  - 旧删除拦截 / 保存校验 / 帮助文本三条串都必须消失（改一半也会被这条闸抓住）。 */
for (const stale of ['必须包含缺省底分 15', '缺省底分 15 档不可删除', '缺省建房固定用 15']) {
  ok(!app.includes(stale), `app.js 不含旧串「${stale}」`);
}

/* ── 8. 台费并入档位表（2026-10-21）──────────────────────────────
 * 块级断言：`balancedBlock` 默认括号是 []，函数块必须显式传 {}（否则会截到函数内第一个数组）。 */
const levelsFn = balancedBlock(app, 'function buildLevelsEditor', '{', '}');
ok(levelsFn !== '', '找到 buildLevelsEditor 函数块');
const THREE_ARG_ADDROW = 'addRow(item?.name, item?.baseScore, item?.entryFeePercent)';
const threeArgCount = levelsFn.split(THREE_ARG_ADDROW).length - 1;
ok(
  threeArgCount === 2,
  `buildLevelsEditor 的第三列 addRow 恰出现 2 次（初始渲染 + reset；实测 ${threeArgCount}）`,
);
ok(
  levelsFn.includes('struct-row--head') &&
    levelsFn.includes("'场次名'") &&
    levelsFn.includes("'台费 %'"),
  '档位表编辑器有表头（场次名 / 底分 / 台费 % / 操作）',
);
ok(levelsFn.includes("pctEl.max = '100'"), '档位表第三列上限 = 100（0–100%）');
ok(levelsFn.includes('percent > 100)'), '档位表 getter 上限 = 100');
ok(levelsFn.includes('percent < 0'), '档位表 getter 下界 = 0');
ok(!levelsFn.includes('percent > 50'), '档位表 getter 不再使用 50 上限');
ok(levelsFn.includes('0–100'), '档位表台费文案为 0–100');
ok(!levelsFn.includes('0–50'), '档位表不再出现 0–50');
ok(!app.includes('0–50'), 'app.js 不再出现 0–50（旧键/抽水用语是 0 ≤ n ≤ 50）');
const buildStructCardBlock = functionBody(app, 'function buildStructCard');
ok(
  buildStructCardBlock !== '' &&
    [
      'game.levels.doudizhu',
      'game.levels.paodekuai',
      'game.levels.mahjong.xzdd',
      'game.levels.mahjong.xlch',
    ].every((k) => buildStructCardBlock.includes(`'${k}'`)) &&
    buildStructCardBlock.includes('buildLevelsEditor('),
  'buildStructCard 的 levels 编辑器分派覆盖四张档位表',
);
ok(
  app.includes("key === 'game.doudizhu.robot.skillDistribution'") &&
    app.includes("key === 'game.doudizhu.robot.modelBySkill'"),
  'buildStructCard 的机器人编辑器分派用新键',
);
const notesStart = app.indexOf("'game.levels.doudizhu': [");
const notesEnd = app.indexOf("'game.doudizhu.cardCounterEnabled': [");
ok(
  notesStart !== -1 && notesEnd > notesStart,
  'CONFIG_NOTES 档位表切片锚点存在（起/止）',
);
const notesSrc = app.slice(notesStart, notesEnd);
ok(notesSrc.includes('0–100'), 'CONFIG_NOTES 档位表条目为 0–100');

/* ── 9. 设置项说明完整换行展示（不作单行省略号截断）──────────────
 * 2026-10-21：入场门槛倍率等长说明曾被 nowrap + ellipsis 截断；规则改回正常换行后，
 * 断言 .row-effect 规则体内不得再出现截断三件套。 */
const rowEffectBlock = /^\.row-effect\s*\{([^}]*)\}/m.exec(css)?.[1] ?? '';
ok(rowEffectBlock !== '', 'style.css 含 .row-effect 规则');
ok(!/text-overflow\s*:\s*ellipsis/.test(rowEffectBlock), '.row-effect 不用省略号截断');
ok(!/white-space\s*:\s*nowrap/.test(rowEffectBlock), '.row-effect 不强制单行');
ok(!/overflow\s*:\s*hidden/.test(rowEffectBlock), '.row-effect 不隐藏溢出内容');
ok(/overflow-wrap\s*:\s*anywhere/.test(rowEffectBlock), '.row-effect 允许长串换行（overflow-wrap: anywhere）');

/* ── 10. 2026-10-21 IA 合并：广告 + 广告回调同页 ───────────────────
 * 左树只留「广告」叶；广告回调面板挂在 #settings-host 内、与设置行同一滚动流；
 * 独立 adChannel 视图必须成套删除（VIEWS/VIEW_ORDER/SETTINGS_VIEWS/switchView/renderSettings）。 */
const adNavHits = html.match(/id="nav-ad-channel-btn"/g) ?? [];
ok(adNavHits.length === 1, `index.html 中 nav-ad-channel-btn 恰一处（实测 ${adNavHits.length}）`);
const adNavTag = /<button\b[^>]*\bid="nav-ad-channel-btn"[^>]*>/.exec(html)?.[0] ?? '';
ok(adNavTag !== '' && /\bhidden\b/.test(adNavTag), 'nav-ad-channel-btn 为 hidden 锚点');
ok(app.includes('nav-ad-channel-btn'), 'app.js 保留 nav-ad-channel-btn 字面量（G12 针脚）');

const adSectionTag = /<section\b[^>]*\bid="ad-channel-view"[^>]*>/.exec(html)?.[0] ?? '';
ok(adSectionTag !== '', 'index.html 含 #ad-channel-view');
ok(/\bsettings-inline-view\b/.test(adSectionTag), '#ad-channel-view 使用 settings-inline-view');
ok(!/\bpage-view\b/.test(adSectionTag), '#ad-channel-view 不再是 page-view');
ok(/\bhidden\b/.test(adSectionTag), '#ad-channel-view 初始 hidden');
ok(
  html.indexOf('id="settings-rows"') < html.indexOf('id="ad-channel-view"') &&
    html.indexOf('id="ad-channel-view"') < html.indexOf('<!-- /settings-host -->'),
  '#ad-channel-view 位于 settings-rows 之后、settings-host 之内',
);
ok(/\.settings-inline-view\s*\{/.test(css), 'style.css 含 .settings-inline-view 规则');
ok(/\.ad-channel-rows\s*\{/.test(css), 'style.css 含 .ad-channel-rows 规则');

const viewsBlock = balancedBlock(app, 'const VIEWS =', '{', '}');
ok(viewsBlock !== '' && !/\badChannel\s*:/.test(viewsBlock), 'VIEWS 无 adChannel 条目');
const viewOrderBlock = balancedBlock(app, 'const VIEW_ORDER = [');
ok(viewOrderBlock !== '' && !viewOrderBlock.includes("'adChannel'"), 'VIEW_ORDER 不含 adChannel');
ok(!/SETTINGS_VIEWS\s*=\s*new Set\(\[[^\]]*adChannel/.test(app), 'SETTINGS_VIEWS 不含 adChannel');
const switchViewBlock = balancedBlock(app, 'function switchView', '{', '}');
ok(switchViewBlock !== '' && !switchViewBlock.includes('adChannel'), 'switchView 无 adChannel 分支');
const renderSettingsBlock = balancedBlock(app, 'function renderSettings', '{', '}');
ok(renderSettingsBlock !== '' && !renderSettingsBlock.includes('adChannel'), 'renderSettings 无 adChannel 分支');
ok(!app.includes("switchView('adChannel')"), "app.js 无 switchView('adChannel') 调用");

/** 跳过参数表再配平函数体：renderConfigRows 的参数是解构 `{ preserve = false }`，
 *  直接 balancedBlock 会命中参数而非函数体。 */
function functionBody(src, signature) {
  const start = src.indexOf(signature);
  if (start === -1) return '';
  let i = src.indexOf('(', start);
  let depth = 0;
  for (; i < src.length; i += 1) {
    if (src[i] === '(') depth += 1;
    else if (src[i] === ')' && --depth === 0) {
      i += 1;
      break;
    }
  }
  return balancedBlock(src.slice(i), '', '{', '}');
}
const renderConfigRowsBlock = functionBody(app, 'function renderConfigRows');
ok(renderConfigRowsBlock !== '', '找到 renderConfigRows 函数体');
ok(/(^|\n)\s*syncAdSection\(q\);/.test(renderConfigRowsBlock), 'renderConfigRows 调用 syncAdSection(q)');
ok(/\bfunction\s+syncAdSection\s*\(/.test(app), 'app.js 定义 syncAdSection');
ok(/adChannelState\s*=\s*\{[^}]*attempted:\s*false/.test(app), 'adChannelState 含 attempted 标志');

// 面板显隐 / attempted 生命周期 / hidden 锚点必须是真实赋值（防注释或字面量假绿）。
const loadAdChannelBlock = functionBody(app, 'async function loadAdChannel');
ok(loadAdChannelBlock !== '' && loadAdChannelBlock.includes('attempted = true'), 'loadAdChannel 置 attempted=true');
const openCfgDomainBlock = functionBody(app, 'function openCfgDomain');
ok(openCfgDomainBlock !== '' && openCfgDomainBlock.includes('attempted = false'), 'openCfgDomain 重置 attempted');
const resetAdChannelBlock = functionBody(app, 'function resetAdChannel');
ok(resetAdChannelBlock !== '' && resetAdChannelBlock.includes('attempted = false'), 'resetAdChannel 重置 attempted');
ok(renderSettingsBlock.includes("ad-channel-view').hidden = true"), 'renderSettings 隐藏广告回调面板');
ok(
  /\$\(\s*'nav-ad-channel-btn'\s*\)\.hidden\s*=\s*true/.test(app),
  'applyRoleNav 实际隐藏 nav-ad-channel-btn',
);

// 块截断自检：balancedBlock 不跳过字符串/注释，取块尾部关键语句兜底。
ok(switchViewBlock.includes('loadAccounts()'), 'switchView 块完整（含尾部 loadAccounts）');
ok(renderSettingsBlock.includes('renderConfigRows()'), 'renderSettings 块完整');
ok(viewsBlock.includes('accounts:'), 'VIEWS 块完整（含 accounts）');
ok(renderConfigRowsBlock.includes('scrollEl.scrollTop = scrollTop'), 'renderConfigRows 块完整（含滚动恢复）');

/* ── 12b. 2026-10-27 配置中心重内容域页内页签 ─────────────────────
 * 页签面板全部渲染、只切 hidden（保 struct/JSON 未保存编辑）；tabId 与 tabDomainId
 * 成对校验（ddz/pdk 有同名页签 rules/rooms/risk）。 */
const cfgUiBlock = balancedBlock(app, 'const DEFAULT_CFG_UI', '{', '}');
ok(cfgUiBlock !== '', '找到 DEFAULT_CFG_UI 字面量');
ok(cfgUiBlock.includes('tabId') && cfgUiBlock.includes('tabDomainId'), 'DEFAULT_CFG_UI 含 tabId/tabDomainId');
for (const fn of ['function buildConfigTabStrip', 'function applyCfgTabUI', 'function renderCfgDomain']) {
  ok(app.includes(fn), `app.js 含页签针脚 ${JSON.stringify(fn)}`);
}
const renderCfgDomainBlock = functionBody(app, 'function renderCfgDomain');
ok(renderCfgDomainBlock !== '', '找到 renderCfgDomain 函数体');
for (const needle of [
  'buildConfigTabStrip(',
  'tabs.length > 1',
  'cfg-tab-panel',
  'cfg-tab-empty',
  'renderMahjongOverview(',
  'buildGameHeader(',
]) {
  ok(renderCfgDomainBlock.includes(needle), `renderCfgDomain 含 ${JSON.stringify(needle)}`);
}
ok(
  !renderCfgDomainBlock.includes('groupHeaderKeys'),
  'renderCfgDomain 不再渲染组头总闸（变体页无总闸卡）',
);
const renderMahjongOverviewBlock = functionBody(app, 'function renderMahjongOverview');
ok(renderMahjongOverviewBlock !== '', '找到 renderMahjongOverview 函数体');
for (const needle of [
  'buildGameHeader(',
  '大厅可见条件：总闸开 && 变体开关开 && 至少一个场次开 && 档位表非空。',
  '变体状态一览',
  'mj-overview-table',
  '已开放到大厅',
  '未开放到大厅',
  '进入配置',
  'mj-overview-open',
  'openCfgDomain(',
  '未下发',
  '无（空表）',
]) {
  ok(
    renderMahjongOverviewBlock.includes(needle),
    `renderMahjongOverview 含 ${JSON.stringify(needle)}`,
  );
}
const resolveCfgTabBlock = functionBody(app, 'function resolveCfgTab');
ok(
  resolveCfgTabBlock !== '' && resolveCfgTabBlock.includes('tabDomainId === domain.id'),
  'resolveCfgTab 按域配对 tabDomainId',
);
ok(renderConfigRowsBlock.includes('renderCfgDomain('), 'renderConfigRows 调用 renderCfgDomain');
ok(openCfgDomainBlock.includes('tabDomainId = null'), 'openCfgDomain 复位 tabDomainId');
const normalizeCfgDomainBlock = functionBody(app, 'function normalizeCfgDomain');
ok(
  normalizeCfgDomainBlock !== '' && normalizeCfgDomainBlock.includes('tabDomainId = null'),
  'normalizeCfgDomain 复位 tabDomainId',
);
ok(
  normalizeCfgDomainBlock.includes('domainSnapshotCount('),
  'normalizeCfgDomain 按快照键数回退（无总闸键不落空总览）',
);
let iaDomainsForTabs = [];
if (iaBlock !== '') {
  try {
    iaDomainsForTabs = vm.runInNewContext(`(${iaBlock})`);
  } catch {
    iaDomainsForTabs = [];
  }
}
let headerTabOverlap = 0;
let dupTabKeys = 0;
for (const g of iaDomainsForTabs) {
  for (const d of g.domains ?? []) {
    const tabKeys = new Set((d.tabs ?? []).flatMap((t) => t.keys));
    for (const hk of [...(g.groupHeaderKeys ?? []), ...(d.headerKeys ?? [])]) {
      if (tabKeys.has(hk)) headerTabOverlap += 1;
    }
    const seen = new Set();
    for (const t of d.tabs ?? []) {
      for (const k of t.keys ?? []) {
        if (seen.has(k)) dupTabKeys += 1;
        else seen.add(k);
      }
    }
  }
}
ok(iaDomainsForTabs.length > 0, 'CONFIG_IA 可被 vm 解析（页签交叉断言）');
ok(headerTabOverlap === 0, `CONFIG_IA 的组头键/headerKeys 与页签键无交集（实测 ${headerTabOverlap}）`);
ok(dupTabKeys === 0, `CONFIG_IA 同域页签键无重复（实测 ${dupTabKeys}）`);
ok(
  /\.cfg-tabs\s*\{/.test(css) && /\.cfg-tab-panel\s*\{/.test(css),
  'style.css 含 .cfg-tabs / .cfg-tab-panel 规则',
);

/* 2026-12-05 四川麻将两变体（D1）：组头总闸 + 两变体域（各 3 页签）可执行契约。 */
const mjGroup = iaDomainsForTabs.find((g) => g.group === '麻将');
ok(mjGroup !== undefined, 'CONFIG_IA 含「麻将」组');
ok(
  JSON.stringify(mjGroup?.groupHeaderKeys) === JSON.stringify(['game.mahjong.enabled']),
  '麻将组 groupHeaderKeys 精确',
);
ok(
  (mjGroup?.domains ?? []).map((d) => d.id).join(',') ===
    'mahjong-overview,mahjong-xzdd,mahjong-xlch,mahjong-xzdd_hz,mahjong-xlch_hz,mahjong-tdh,mahjong-sx,mahjong-ermj',
  '麻将组 = 总览域 + 恰七变体域（overview/xzdd/xlch/xzdd_hz/xlch_hz/tdh/sx/ermj）',
);
const mjOverviewDomain = (mjGroup?.domains ?? [])[0];
ok(
  mjOverviewDomain?.id === 'mahjong-overview' &&
    mjOverviewDomain?.name === '麻将总览' &&
    mjOverviewDomain?.overview === true &&
    (mjOverviewDomain?.headerKeys ?? []).length === 0 &&
    (mjOverviewDomain?.tabs ?? []).length === 0,
  '麻将总览域：无键/无页签/overview=true',
);
for (const v of ['xzdd', 'xlch', 'xzdd_hz', 'xlch_hz', 'tdh', 'sx', 'ermj']) {
  const d = (mjGroup?.domains ?? []).find((x) => x.id === `mahjong-${v}`);
  ok(d !== undefined, `变体域 mahjong-${v} 存在`);
  ok(
    JSON.stringify(d?.headerKeys) === JSON.stringify([`game.mahjong.${v}.enabled`]),
    `mahjong-${v} 的 headerKeys = 变体开关`,
  );
  ok((d?.tabs ?? []).length === 3, `mahjong-${v} 恰 3 页签（实测 ${(d?.tabs ?? []).length}）`);
  ok(
    (d?.tabs ?? []).some((t) => t.id === 'rooms') &&
      (d?.tabs ?? []).some((t) => t.id === 'goldEconomy') &&
      ((d?.tabs ?? []).find((t) => t.id === 'rules')?.keys ?? []).join(',') ===
        (['xzdd', 'xlch', 'xzdd_hz', 'xlch_hz'].includes(v)
          ? `game.levels.mahjong.${v},game.mahjong.${v}.rules,game.mahjong.${v}.exchangeThreeSelectable`
          : `game.levels.mahjong.${v},game.mahjong.${v}.rules`),
    `mahjong-${v} 页签键指向自身 levels/rules`,
  );
}
ok((iaBlock.match(/'game\.mahjong\.enabled'/g) ?? []).length === 1, '组头键在 CONFIG_IA 只出现一次（不重复计两子域）');
ok(iaKeySet.has('game.mahjong.enabled'), '组头键在 IA_KEY_SET（不落未分组）');
const domainCountBlock = functionBody(app, 'function domainSnapshotCount');
ok(domainCountBlock.includes('domain.overview'), 'domainSnapshotCount 按 overview 区分组头键归属');
ok(domainCountBlock.includes('groupHeaderKeys'), 'domainSnapshotCount 识别组头键');
const updateCfgNavBlockStatic = functionBody(app, 'function updateCfgNav');
ok(updateCfgNavBlockStatic.includes('CFG_GROUP_NAV'), 'updateCfgNav 组标题行显示组头键状态');
const cfgGroupNavBlock = balancedBlock(app, 'const CFG_GROUP_NAV');
ok(cfgGroupNavBlock.includes("masterKey: 'game.mahjong.enabled'"), '组标题行登记组头总闸键');
const buildKeyCardBlock = functionBody(app, 'function buildKeyCard');
ok(buildKeyCardBlock.includes('GROUP_HEADER_KEY_SET'), 'buildKeyCard 识别组头键（搜索不落普通布尔行）');
ok(buildKeyCardBlock.includes('readOnly: true'), 'buildKeyCard 组头键走只读总闸卡');
const buildGameHeaderBlock = functionBody(app, 'function buildGameHeader');
ok(buildGameHeaderBlock !== '', '找到 buildGameHeader 函数体');
for (const needle of [
  'GAME_SWITCH_VARIANTS[key]',
  '总开关（影响全部',
  '关闭后全部',
  'readOnly',
  '前往麻将总览',
  'mj-goto-overview',
]) {
  ok(buildGameHeaderBlock.includes(needle), `buildGameHeader 含 ${JSON.stringify(needle)}`);
}
const mjVariantOfDomainBlock = functionBody(app, 'function mahjongVariantOfDomain');
ok(mjVariantOfDomainBlock !== '', '找到 mahjongVariantOfDomain 函数体');
const mjVariantStatusBlock = functionBody(app, 'function buildMahjongVariantStatus');
ok(mjVariantStatusBlock !== '', '找到 buildMahjongVariantStatus 函数体');
for (const needle of [
  'master-off',
  'variant-off',
  'rooms-off',
  'levels-empty',
  'visible',
  '麻将总闸已关闭，本变体当前不生效',
  '本变体开关已关闭，大厅不会显示',
  '变体已开，但场次全关，大厅不会显示',
  '档位表为空，大厅不会显示',
  '当前已开放到大厅',
  'mj-goto-overview',
  'mj-goto-rooms',
  "applyCfgTabUI('rooms')",
  'masterLoaded',
  'settings-host',
]) {
  ok(
    mjVariantStatusBlock.includes(needle),
    `buildMahjongVariantStatus 含 ${JSON.stringify(needle)}`,
  );
}
ok(
  renderCfgDomainBlock.includes('buildMahjongVariantStatus('),
  'renderCfgDomain 渲染麻将变体只读状态',
);


/* ── 11. 2026-10-22 玩家管理页 ────────────────────────────────────── */
for (const id of ['nav-players-btn', 'players-view', 'pl-summary', 'pl-body', 'pl-detail', 'pl-back-btn', 'pl-page-size']) {
  ok(html.includes(`id="${id}"`), `index.html 含玩家页 id #${id}`);
}
ok(app.includes("players: { el: 'players-view', nav: 'nav-players-btn', roles: ['super_admin', 'operator'] }"), 'VIEWS.players 角色精确');
const viewOrderPlayers = /const VIEW_ORDER = \[([^\]]*)\]/.exec(app)?.[1] ?? '';
ok(viewOrderPlayers.includes("'players'"), 'VIEW_ORDER 含 players');
ok(viewOrderPlayers.indexOf("'players'") < viewOrderPlayers.indexOf("'wallet'"), 'players 在 wallet 之前');
for (const needle of [
  '/api/admin/players',
  '/api/admin/wallet/accounts/batch',
  '/api/admin/pay/players/summary',
  'function loadPlayers',
  'function showPlayerDetail',
  'function wirePlayers',
]) {
  ok(app.includes(needle), `app.js 含玩家页针脚 ${JSON.stringify(needle)}`);
}
ok(/\.players-summary\s*\{/.test(css) && /\.players-card\s*\{/.test(css), 'style.css 含玩家页样式');
ok(!app.includes('innerHTML'), 'app.js 零 innerHTML（玩家页同纪律）');

// 账号安全闭环：玩家详情重置密码（作用域化断言，避免代理页既有 reset/password_reset 假绿）
const fnBlockAt = (src, name) => {
  const marker = `function ${name}(`;
  const start = src.indexOf(marker);
  if (start < 0) return '';
  const after = src.slice(start + marker.length);
  const next = after.search(/\n(?:async )?function /);
  return next < 0 ? src.slice(start) : src.slice(start, start + marker.length + next);
};
const showPlayerDetailBlock = fnBlockAt(app, 'showPlayerDetail');
ok(showPlayerDetailBlock.includes('重置密码'), 'showPlayerDetail 含玩家「重置密码」按钮文案');
ok(showPlayerDetailBlock.includes('clearPlayerPasswordSecret'), 'showPlayerDetail 开头清理一次性密码容器');
const resetPlayerPasswordBlock = fnBlockAt(app, 'resetPlayerPassword');
ok(resetPlayerPasswordBlock.includes('/api/admin/users/'), 'resetPlayerPassword 调用玩家重置端点前缀');
ok(resetPlayerPasswordBlock.includes('/reset-password'), 'resetPlayerPassword 调用 reset-password 端点');
ok(resetPlayerPasswordBlock.includes('初始密码（仅显示一次）'), 'resetPlayerPassword 展示一次性初始密码文案');
ok(resetPlayerPasswordBlock.includes('首次登录'), 'resetPlayerPassword 提示玩家首次登录改密');
ok(resetPlayerPasswordBlock.includes('解绑设备'), 'resetPlayerPassword 提示换机需另行解绑设备');
ok(resetPlayerPasswordBlock.includes('body?.code === 0') && resetPlayerPasswordBlock.includes("typeof body?.data?.password === 'string'"), 'resetPlayerPassword 成功条件校验信封 code 与一次性密码字段');
ok(html.includes('id="pl-password-secret"'), 'index.html 含玩家一次性密码容器 #pl-password-secret');
const arActionSelect = /<select id="ar-action">([\s\S]*?)<\/select>/.exec(html)?.[1] ?? '';
ok(arActionSelect.includes('value="password_reset"'), '#ar-action 下拉含 password_reset（作用域化，不被账号审计同名 option 满足）');
ok(arActionSelect.includes('value="device_unbind"'), '#ar-action 下拉含 device_unbind（作用域化）');
// 第七批：管理端服务端登出（作用域化到 logout listener 配平块，杜绝固定切片/其它 showMsg 假绿）
const logoutBlock = balancedBlock(app, "$('logout-btn').addEventListener", '{', '}');
ok(logoutBlock !== '', '找到管理登出 listener 配平块');
ok(logoutBlock.includes('/api/admin/logout'), '管理登出 listener 调用 /api/admin/logout');
ok(logoutBlock.includes("method: 'POST'"), '管理登出请求方法为 POST');
const hasLogoutBackToLogin = (block) => block.includes('backToLogin()');
ok(hasLogoutBackToLogin(logoutBlock), '管理登出仍调用 backToLogin() 清本地');
ok(!hasLogoutBackToLogin(logoutBlock.replace('backToLogin()', '')), '管理登出 backToLogin 判据具判别力（负向自证）');
ok(logoutBlock.includes("showMsg('已退出')"), '管理登出成功/401 提示「已退出」');
ok(
  logoutBlock.includes(
    '本地已退出；服务端注销未确认，原令牌将在有效期后失效；如需立即失效请重置口令/停用账号或 hatch',
  ),
  '管理登出服务端失败提示完整警告文案',
);
ok(!logoutBlock.includes('请稍后重试或重置口令'), '管理登出失败文案不承诺可重试');
const backIdx = app.indexOf("$('pl-back-btn').addEventListener");
const backBlock = backIdx >= 0 ? app.slice(backIdx, backIdx + 400) : '';
ok(backBlock.includes('clearPlayerPasswordSecret'), '玩家详情「返回列表」清空一次性密码容器');
ok(app.includes('function clearPlayerPasswordSecret'), 'app.js 定义 clearPlayerPasswordSecret');

/* ── 12. 2026-10-26 代理分润：管理后台「代理」页 ─────────────────────
 * 读面 super_admin|finance（网关 P-ag1）；写面 super_admin（P-ag2..P-ag4）；
 * 结算打款/驳回 finance 也可。UI 只做门面，真闸在网关 policy。 */
for (const id of [
  'nav-agents-btn',
  'agents-view',
  'ag-settings-form',
  'ag-settings-enabled',
  'ag-settings-default-rate',
  'ag-settings-min-yuan',
  'ag-settings-coin-per-yuan',
  'ag-settings-hold-days',
  'ag-settings-admin-limit',
  'ag-settings-adjust-op',
  'ag-settings-adjust-day',
  'ag-settings-save-btn',
  'ag-q',
  'ag-status',
  'ag-search-btn',
  'ag-reset-btn',
  'ag-create-btn',
  'ag-create-form',
  'ag-create-result',
  'ag-body',
  'ag-empty',
  'ag-page-info',
  'ag-prev-btn',
  'ag-next-btn',
  'ag-page-size',
  'ag-detail',
  'ag-detail-body',
  'ag-detail-close-btn',
  'ag-settle-status',
  'ag-settle-refresh-btn',
  'ag-settle-body',
  'ag-settle-empty',
  'ag-settle-prev-btn',
  'ag-settle-next-btn',
  'ag-settle-page-info',
  'ag-settle-detail',
  'ag-settle-detail-body',
  'ag-adjust-form',
  'ag-adjust-agent',
  'ag-adjust-delta',
  'ag-adjust-reason',
  'ag-adjust-create-btn',
  'ag-adjust-status',
  'ag-adjust-refresh-btn',
  'ag-adjust-prev-btn',
  'ag-adjust-next-btn',
  'ag-adjust-page-info',
  'ag-adjust-body',
  'ag-adjust-empty',
  'ag-recon-from',
  'ag-recon-to',
  'ag-recon-run-btn',
  'ag-recon-body',
  'ag-audit-refresh-btn',
  'ag-audit-body',
  'ag-audit-empty',
  'ag-audit-prev-btn',
  'ag-audit-next-btn',
  'ag-audit-page-info',
]) {
  ok(html.includes(`id="${id}"`), `index.html 含代理页 id #${id}`);
}
ok(
  app.includes("agents: { el: 'agents-view', nav: 'nav-agents-btn', roles: ['super_admin', 'finance'] }"),
  'VIEWS.agents 角色精确（super_admin|finance）',
);
const viewOrderAgents = /const VIEW_ORDER = \[([^\]]*)\]/.exec(app)?.[1] ?? '';
ok(viewOrderAgents.includes("'agents'"), 'VIEW_ORDER 含 agents');
ok(viewOrderAgents.trim().endsWith("'agents'"), 'VIEW_ORDER 末尾为 agents（后加视图）');
for (const needle of [
  '/api/admin/agents',
  '/api/admin/agents/tree',
  '/api/admin/agents/settings',
  '/api/admin/agent-settlements',
  '/api/admin/agent-adjustments',
  '/api/admin/agent-audit',
  '/api/admin/agent-reconciliation',
  'function loadAgents',
  'function renderAgents',
  'function wireAgents',
  'function resetAgents',
  'function loadAgentSettlements',
  'function loadAgentAdjustments',
  'function loadAgentReconciliation',
  'function loadAgentAudit',
  'const canAgentWrite',
  'const canAgentSettle',
  'function applyAgentRole',
]) {
  ok(app.includes(needle), `app.js 含代理页针脚 ${JSON.stringify(needle)}`);
}
ok(
  /const canAgentWrite = \(\) => roleOf\(\) === 'super_admin';/.test(app),
  'canAgentWrite 仅 super_admin（写面门面）',
);
ok(
  /const canAgentSettle = \(\) => roleOf\(\) === 'super_admin' \|\| roleOf\(\) === 'finance';/.test(app),
  'canAgentSettle = super_admin|finance（打款/驳回）',
);
const switchViewAgents = balancedBlock(app, 'function switchView', '{', '}');
ok(
  switchViewAgents.includes("view === 'agents'") && switchViewAgents.includes('loadAgents()'),
  'switchView 首次激活懒加载代理页',
);
const loginViewAgents = balancedBlock(app, 'function showLoginView', '{', '}');
ok(loginViewAgents.includes('resetAgents()'), 'showLoginView 清零代理页状态');
const wireAgentsBlock = balancedBlock(app, 'function wire()', '{', '}');
ok(wireAgentsBlock.includes('wireAgents()'), 'wire() 调用 wireAgents()');
ok(
  /\$\('nav-agents-btn'\)\.addEventListener\('click'/.test(wireAgentsBlock),
  'wire() 绑定 nav-agents-btn',
);
const saveAgentBlock = functionBody(app, 'async function saveAgentDetail');
ok(saveAgentBlock !== '', '找到 saveAgentDetail 函数体');
ok(
  ['payoutName', 'payoutAccount', 'payoutBank'].every((k) => saveAgentBlock.includes(k)),
  'saveAgentDetail 三收款字段同笔提交（updatePayout 省略即置 NULL）',
);
ok(saveAgentBlock.includes('/payout'), 'saveAgentDetail 调用 payout PATCH');
const setStatusBlock = functionBody(app, 'async function setAgentStatus');
ok(setStatusBlock !== '' && setStatusBlock.includes('/status'), 'setAgentStatus 调 status 端点');
ok(!app.includes('innerHTML'), 'app.js 零 innerHTML（代理页同纪律）');
ok(/\.agents-secret\s*\{/.test(css), 'style.css 含 .agents-secret 规则');
ok(/\.agents-actions\s*\{/.test(css), 'style.css 含 .agents-actions 规则');

/* ── 13. 2026-10-26 代理工作台：单入口 + 页内页签 ───────────────────
 * 「通用设置 → 代理」叶并入「运营 → 代理」；CONFIG_IA 的 agent 域保留（键锚点）。
 * 2026-12-28：agent 域改名「邀请码」并新增可见叶 nav-cfg-invite-btn（旧 nav-cfg-agent-btn 仍不存在）。
 * 防回潮：旧叶/计数三件套零引用 + CFG_NAV↔HTML 双向一致。 */
for (const gone of ['nav-cfg-agent-btn', 'nav-count-agent']) {
  ok(!html.includes(gone), `index.html 已移除 ${gone}`);
  ok(!app.includes(gone), `app.js 已无 ${gone} 引用`);
}
const cfgNavBlock = balancedBlock(app, 'const CFG_NAV');
ok(cfgNavBlock !== '', '找到 CFG_NAV 字面量');
const cfgNavLeaves = [...cfgNavBlock.matchAll(/leaf:\s*'([^']+)'/g)].map((m) => m[1]);
const cfgNavCounts = [...cfgNavBlock.matchAll(/count:\s*'([^']+)'/g)].map((m) => m[1]);
for (const id of [...cfgNavLeaves, ...cfgNavCounts]) {
  ok(html.includes(`id="${id}"`), `CFG_NAV 的 #${id} 在 index.html 存在`);
}
const htmlCfgLeaves = [...html.matchAll(/id="(nav-cfg-[a-z-]+-btn)"/g)].map((m) => m[1]);
for (const id of htmlCfgLeaves) {
  ok(cfgNavLeaves.includes(id), `index.html 的 #${id} 已登记进 CFG_NAV（无孤儿叶）`);
}

/* 2026-10-28 麻将片回归：麻将域进了 CONFIG_IA（含备注/控件/JSON 编辑器），却漏了左树叶。
 * 键在 IA_KEY_SET 里 ⇒ 也不落「未分组」兜底桶 ⇒ 刷新后配置页除搜索框外无任何入口。
 * 防回潮：每个玩法域（headerKeys 非空）都必须有同名域的 CFG_NAV 叶。 */
const cfgNavDomainIds = [...cfgNavBlock.matchAll(/domain:\s*'([^']+)'/g)].map((m) => m[1]);
const iaGameDomainIds = iaDomainsForTabs
  .flatMap((g) => g.domains ?? [])
  .filter((d) => (d.headerKeys ?? []).length > 0)
  .map((d) => d.id);
ok(iaGameDomainIds.length > 0, 'CONFIG_IA 含玩法域（headerKeys 非空）');
for (const id of iaGameDomainIds) {
  ok(cfgNavDomainIds.includes(id), `玩法域 '${id}' 已登记左树叶（CFG_NAV.domain）`);
}
/* 2026-12-05 四川麻将两变体；2026-12-20 麻将总览叶 + 六变体叶；组头键不占键叶。 */
ok(
  cfgNavDomainIds.includes('mahjong-overview') &&
    cfgNavLeaves.includes('nav-cfg-mahjong-overview-btn') &&
    cfgNavCounts.includes('nav-count-mahjong-overview'),
  '左树登记麻将总览叶与计数锚点',
);
ok(
  cfgNavDomainIds.includes('mahjong-xzdd') &&
    cfgNavDomainIds.includes('mahjong-xlch') &&
    cfgNavDomainIds.includes('mahjong-xzdd_hz') &&
    cfgNavDomainIds.includes('mahjong-xlch_hz') &&
    cfgNavDomainIds.includes('mahjong-tdh') &&
    cfgNavDomainIds.includes('mahjong-sx'),
  '六变体域已登记左树叶',
);
ok(!cfgNavDomainIds.includes('mahjong'), '左树无旧单麻将域叶');
ok(!cfgNavBlock.includes("'game.mahjong.enabled'"), '组头键不占独立叶');

const AGENT_TAB_IDS = ['list', 'settlements', 'adjustments', 'recon', 'audit', 'settings'];
for (const id of AGENT_TAB_IDS) {
  ok(html.includes(`id="agent-tab-${id}"`), `index.html 含页签按钮 #agent-tab-${id}`);
}
const agentPanelTag = (id) =>
  new RegExp(`<div\\b[^>]*\\bid="${id}"[^>]*>`).exec(html)?.[0] ?? '';
for (const id of AGENT_TAB_IDS) {
  const tag = agentPanelTag(`agent-panel-${id}`);
  ok(tag !== '', `index.html 含页签面板 #agent-panel-${id}`);
  if (id === 'list') ok(tag !== '' && !/\bhidden\b/.test(tag), '列表面板初始可见');
  else ok(tag !== '' && /\bhidden\b/.test(tag), `#agent-panel-${id} 初始 hidden`);
}
ok(html.includes('id="ag-invite-row"'), 'index.html 含邀请码行容器 #ag-invite-row');

const agentTabsBlock = balancedBlock(app, 'const AGENT_TABS');
ok(agentTabsBlock !== '', '找到 AGENT_TABS 字面量');
let agentTabs = [];
if (agentTabsBlock !== '') {
  try {
    agentTabs = vm.runInNewContext(`(${agentTabsBlock})`);
  } catch {
    agentTabs = [];
  }
}
ok(Array.isArray(agentTabs) && agentTabs.length === 6, `AGENT_TABS 恰 6 项（实测 ${agentTabs.length}）`);
ok(
  Array.isArray(agentTabs) &&
    [...agentTabs.map((t) => t.id)].sort().join(',') === [...AGENT_TAB_IDS].sort().join(','),
  'AGENT_TABS id 集合精确',
);
for (const t of agentTabs) {
  ok(html.includes(`id="${t.btn}"`), `AGENT_TABS 的 #${t.btn} 在 HTML 存在`);
  ok(html.includes(`id="${t.panel}"`), `AGENT_TABS 的 #${t.panel} 在 HTML 存在`);
}
for (const needle of [
  'function applyAgentTabUI',
  'function switchAgentTab',
  'function renderAgentInviteRow',
  'function ensureConfigSnapshot',
  'const canWriteConfigKey',
]) {
  ok(app.includes(needle), `app.js 含页签针脚 ${JSON.stringify(needle)}`);
}
const wireAgentsTabsBlock = functionBody(app, 'function wireAgents');
ok(wireAgentsTabsBlock.includes('AGENT_TABS'), 'wireAgents 按 AGENT_TABS 绑定页签');
const resetAgentsBlock = functionBody(app, 'function resetAgents');
ok(/tab\s*=\s*'list'/.test(resetAgentsBlock), "resetAgents 复位 tab = 'list'");
ok(/epoch\s*\+=\s*1|epoch\+\+/.test(resetAgentsBlock), 'resetAgents 递增 epoch');
ok(/roleApplied\s*=\s*false/.test(resetAgentsBlock), 'resetAgents 复位 roleApplied');
ok(/armed:\s*false/.test(resetAgentsBlock), 'resetAgents 复位 recon.armed');
ok(/list\s*=\s*\{\s*loaded:\s*false/.test(resetAgentsBlock), 'resetAgents 复位 list.loaded');
ok(/treeReq\s*=\s*\{\s*loaded:\s*false/.test(resetAgentsBlock), 'resetAgents 复位 treeReq.loaded');
ok(
  /settingsReq\s*=\s*\{\s*loaded:\s*false/.test(resetAgentsBlock),
  'resetAgents 复位 settingsReq.loaded',
);
const listTabTag = /<button\b[^>]*\bid="agent-tab-list"[^>]*>/.exec(html)?.[0] ?? "";
ok(/\bactive\b/.test(listTabTag), "agent-tab-list 初始 active");
const settingsFormEnd = html.indexOf('</form>', html.indexOf('id="ag-settings-form"'));
ok(
  settingsFormEnd >= 0 && html.indexOf('id="ag-invite-row"') > settingsFormEnd,
  '#ag-invite-row 位于设置表单之外（避免 Enter 误提交）',
);
const applyAgentRoleBlock = functionBody(app, 'function applyAgentRole');
ok(applyAgentRoleBlock.includes('roleApplied'), 'applyAgentRole 有 roleApplied 守卫');
const loadAllBlock = functionBody(app, 'async function loadAll');
ok(loadAllBlock.includes('renderAgentInviteRow()'), 'loadAll 保存后重建邀请码行');
ok(loadAllBlock.includes('sessionStorage.getItem(TOKEN_KEY)'), 'loadAll 赋值前校验 token');
const buildSimpleRowBlock = functionBody(app, 'function buildSimpleRow');
ok(buildSimpleRowBlock.includes('canWriteConfigKey'), 'buildSimpleRow 按角色收权');
ok(buildSimpleRowBlock.includes('actions.hidden = true'), 'buildSimpleRow 只读隐藏行内动作');
ok(buildSimpleRowBlock.includes('input.disabled = !writable'), 'buildSimpleRow 只读禁用输入');

/* ── 12. 四川麻将规则表单（2026-10-29）────────────────────────── */
const mjFormBlock = balancedBlock(app, 'const MAHJONG_RULES_FORM', '{', '}');
ok(mjFormBlock.length > 500, `麻将规则描述表块可提取且非空（实测 ${mjFormBlock.length} 字符）`);
ok(mjFormBlock.includes('fanNotes:'), '麻将描述表含 fanNotes');
ok(app.includes('mj-fan-note'), '麻将行内说明渲染器存在');
for (const title of ['计分', '命名番表', '加法番表', '可选番', '换牌与流程', '杠与转账', '花猪与查叫', '决策时长']) {
  ok(mjFormBlock.includes(`title: '${title}'`), `麻将表单分组：${title}`);
}
ok(app.includes('function buildMahjongRulesEditor'), '麻将规则表单渲染器存在');
ok(!app.includes('function buildRulesJsonEditor'), 'raw JSON 编辑器已移除');
ok(app.includes("'game.mahjong.xzdd.rules': { label: '血战到底规则' }"), '血战规则标题已表单化');
ok(app.includes("'game.mahjong.xlch.rules': { label: '血流成河规则' }"), '血流规则标题已表单化');
ok(
  app.includes("key === 'game.mahjong.xzdd.rules' || key === 'game.mahjong.xlch.rules'"),
  '规则编辑器 dispatch 同时识别两变体规则键',
);
ok(!app.includes("'game.mahjong.rules': { label:"), '旧麻将规则标题已移除');
ok(!app.includes('game.mahjong.sbrGoldEnabled'), '预设重置文案不再引用旧共用 SBR 键');
// D2：规则表单按显式 rulesKey 参数化（保存/重置/补齐/移除未知都不得硬编码旧共用键）。
ok(
  app.includes('function buildMahjongRulesEditor(body, ctx, rulesKey)'),
  '规则编辑器按 rulesKey 参数化',
);
ok(
  app.includes('buildMahjongRulesEditor(body, ctx, key)'),
  '规则编辑器 dispatch 传入当前卡片的显式键',
);
ok(!app.includes("putConfigKey('game.mahjong.rules'"), '规则表单 PUT 不再硬编码旧共用键');
ok(
  (app.match(/putConfigKey\(rulesKey/g) ?? []).length === 6,
  '规则 PUT 共 6 处（预设重置/默认补齐 + 共享保存 4 处含 quiet 回滚）',
);
const saveExchangeBlock = functionBody(app, 'async function saveExchangeModeRules');
ok(
  saveExchangeBlock !== '' &&
    saveExchangeBlock.includes('putConfigKey(rulesKey, rulesValue)') &&
    saveExchangeBlock.includes('putConfigKey(rulesKey, prevRules, { quiet: true })') &&
    saveExchangeBlock.includes('putConfigKey(selectableKey, mode.selectable)') &&
    saveExchangeBlock.includes('deepEqual(rulesValue, prevRules)'),
  'saveExchangeModeRules 含规则/可选双键写与 quiet 回滚',
);
const mjEditorBlockForSave = functionBody(app, 'function buildMahjongRulesEditor');
ok(
  (mjEditorBlockForSave.match(/putConfigKey\(rulesKey/g) ?? []).length === 2 &&
    mjEditorBlockForSave.includes('ctx.setSave(') &&
    mjEditorBlockForSave.includes('saveExchangeModeRules(') &&
    mjEditorBlockForSave.includes('buildExchangeThreeModeRow('),
  '血战/血流规则编辑器只保留预设/补齐直接 PUT，保存与移除未知走共享双键保存',
);
const hzEditorBlockForSave = functionBody(app, 'function buildHzRulesEditor');
ok(
  hzEditorBlockForSave.includes('ctx.setSave(') &&
    hzEditorBlockForSave.includes('saveExchangeModeRules(') &&
    hzEditorBlockForSave.includes('buildExchangeThreeModeRow('),
  '红中规则编辑器接入换三张模式与共享双键保存',
);
ok(
  (app.match(/id: 'fixed_off'/g) ?? []).length === 1 &&
    app.includes("id: 'fixed_on'") &&
    app.includes("id: 'selectable_off'") &&
    app.includes("id: 'selectable_on'") &&
    app.includes("'固定关（不换三张）'") &&
    app.includes("'玩家可选（默认关）'"),
  'EXCHANGE_THREE_MODES 四态选项完整',
);
const modeRowBlock = functionBody(app, 'function buildExchangeThreeModeRow');
ok(
  modeRowBlock.includes("el('div', 'mj-field mj-exchange-mode')") &&
    modeRowBlock.includes("row.dataset.field = 'exchangeThreeEnabled'") &&
    modeRowBlock.includes("select.className = 'mj-select'") &&
    modeRowBlock.includes('mj-note'),
  'mode 行保持 div.mj-field 结构 + select.mj-select + note',
);
ok(
  app.includes("MERGED_MODE_KEYS.has(k)") &&
    app.includes('MERGED_MODE_RULES_KEY[k] ?? k') &&
    app.includes('new Set('),
  '隐藏 selectable 键渲染过滤与搜索映射去重存在',
);
ok(
  functionBody(app, 'function buildKeyCard').includes('MERGED_MODE_KEYS.has(key)'),
  'buildKeyCard 对隐藏键有安全处理',
);
ok(
  functionBody(app, 'function resolveCfgTab').includes('MERGED_MODE_KEYS.has(k)'),
  'resolveCfgTab 以可见键过滤',
);
const putConfigBlock = functionBody(app, 'async function putConfigKey');
ok(
  app.includes('putConfigKey(key, value, { quiet = false } = {})') &&
    putConfigBlock.includes('if (!quiet) showMsg(') &&
    putConfigBlock.includes('return { ok: false, status };'),
  'putConfigKey 支持 quiet 与返回 status',
);
ok(
  app.includes("rulesKey.replace(/\\.rules$/, '.sbrGoldEnabled')"),
  '预设重置文案按本变体规则键派生 SBR 键',
);
ok(!app.includes('game.mahjong.<变体>.sbrGoldEnabled'), '预设重置文案不再使用变体占位名');
ok(app.includes('按预设重置全部规则'), '预设重置按钮文案');
ok(app.includes('移除这些未知字段并保存'), '未知字段自救按钮文案');
ok(app.includes('按服务端默认补齐'), '缺字段补齐按钮文案');

/* 红中麻将规则分组表单（2026-12-20 方案 A） */
const hzRulesFormBlock = balancedBlock(app, 'const HZ_RULES_FORM', '{', '}');
ok(hzRulesFormBlock.length > 500, `红中规则描述表可提取且非空（实测 ${hzRulesFormBlock.length} 字符）`);
for (const title of ['红中相关', '癞子相关', '番型相关', '其余规则']) {
  ok(hzRulesFormBlock.includes(`title: '${title}'`), `红中规则表单分组：${title}`);
}
ok(hzRulesFormBlock.includes('requires:'), '红中规则描述表含依赖声明 requires');
ok(hzRulesFormBlock.includes('topNotes:'), '红中规则描述表含顶层字段补充说明 topNotes');
ok(
  hzRulesFormBlock.includes('goldenWaitMode') &&
    hzRulesFormBlock.includes('tingIncludesRedDragon'),
  '红中规则描述表块完整（含末尾字段 goldenWaitMode/tingIncludesRedDragon）',
);
ok(app.includes('function buildHzRulesEditor(body, ctx, key)'), '红中规则分组表单渲染器存在');
ok(!app.includes('function buildHzRulesJsonEditor'), '红中规则 JSON 原值编辑器已移除');
const hzBuildStructCardBlock = functionBody(app, 'function buildStructCard');
ok(
  hzBuildStructCardBlock.includes("key === 'game.mahjong.xzdd_hz.rules' || key === 'game.mahjong.xlch_hz.rules'") &&
    hzBuildStructCardBlock.includes('buildHzRulesEditor(body, ctx, key)'),
  'buildStructCard 识别红中规则键并走分组表单渲染器（key 参数）',
);
ok(hzBuildStructCardBlock.includes("key === 'game.levels.mahjong.xzdd_hz'"), 'buildStructCard levels 分支含红中血战档位');
ok(hzBuildStructCardBlock.includes("key === 'game.levels.mahjong.xlch_hz'"), 'buildStructCard levels 分支含红中血流档位');
for (const key of ['game.mahjong.xzdd_hz.rules', 'game.mahjong.xlch_hz.rules']) {
  const escaped = key.replace(/\./g, '\\.');
  const entry = app.match(new RegExp(`'${escaped}': \\[[\\s\\S]*?\\n  \\],`));
  ok(
    entry !== null && entry[0].includes('分组表单') && !entry[0].includes('JSON 原值'),
    `${key} CONFIG_NOTES 提示分组表单编辑（非 JSON 原值）`,
  );
}
ok(app.includes("const HZ_PRESET_LABEL = '成都红中麻将'"), '红中预设标签常量存在');
const mahjongPresetLabelsBlock = balancedBlock(app, 'const MAHJONG_PRESET_LABELS', '{', '}');
ok(
  mahjongPresetLabelsBlock.includes('chengdu:') &&
    mahjongPresetLabelsBlock.includes('sbr:') &&
    !mahjongPresetLabelsBlock.includes('chengdu_hz'),
  'MAHJONG_PRESET_LABELS 仍仅 chengdu/sbr（四川重置下拉不被红中预设污染）',
);

/* ── 13. 推倒胡规则表单（2026-12-17 方案 A）────────────────────── */
const tdhFormBlock = balancedBlock(app, 'const TDH_RULES_FORM', '{', '}');
ok(tdhFormBlock.length > 500, `推倒胡规则描述表块可提取且非空（实测 ${tdhFormBlock.length} 字符）`);
ok(tdhFormBlock.includes('fanNotes:'), '推倒胡描述表含 fanNotes');
ok(tdhFormBlock.includes('legacyTop:'), '推倒胡描述表含 legacyTop');
for (const title of ['动作与胡牌开关', '节奏与流局', '杠分倍数', '附加倍率', '牌型倍数表']) {
  ok(tdhFormBlock.includes(`title: '${title}'`), `推倒胡表单分组：${title}`);
}
ok(app.includes('function buildTdhRulesEditor(body, ctx, key)'), '推倒胡规则表单渲染器存在');
const tdhBuildStructCardBlock = functionBody(app, 'function buildStructCard');
ok(
  tdhBuildStructCardBlock.includes("key === 'game.mahjong.tdh.rules'") &&
    tdhBuildStructCardBlock.includes('buildTdhRulesEditor(body, ctx, key)'),
  'buildStructCard dispatch 识别推倒胡规则键',
);
const tdhBuildKeyCardBlock = functionBody(app, 'function buildKeyCard');
ok(!tdhBuildKeyCardBlock.includes('game.mahjong.tdh.rules'), 'buildKeyCard 不再对推倒胡规则键特判');
ok(
  tdhBuildKeyCardBlock.includes('if (STRUCT_KEYS.has(key)) return buildStructCard(key, { flat });'),
  'buildKeyCard 仍走 STRUCT_KEYS → buildStructCard',
);
const tdhStructMetaBlock = balancedBlock(app, 'const STRUCT_META', '{', '}');
ok(
  /'game\.mahjong\.tdh\.rules':\s*\{\s*label:\s*'广东推倒胡规则'\s*\}/.test(tdhStructMetaBlock),
  '推倒胡规则标题为结构化表单标题',
);
ok(
  !/'game\.mahjong\.tdh\.rules':\s*\{[^}]*（JSON）/.test(tdhStructMetaBlock),
  '推倒胡规则标题不再标注 JSON',
);
const tdhNotesEntry = app.match(/'game\.mahjong\.tdh\.rules': \[[\s\S]*?\n  \],/);
ok(
  tdhNotesEntry !== null && tdhNotesEntry[0].includes('分组表单'),
  '推倒胡规则 CONFIG_NOTES 提示分组表单编辑',
);

/* 山西麻将规则结构化编辑器 + 分派（2026-12-24）。 */
ok(app.includes('function buildSxRulesEditor(body, ctx, key)'), '山西麻将规则结构化编辑器存在');
ok(!app.includes('function buildSxRulesJsonEditor'), '山西麻将规则 JSON 原值编辑器已移除');
ok(
  tdhBuildStructCardBlock.includes("key === 'game.mahjong.sx.rules'") &&
    tdhBuildStructCardBlock.includes('buildSxRulesEditor(body, ctx, key)'),
  'buildStructCard dispatch 识别山西麻将规则键',
);
ok(
  tdhBuildStructCardBlock.includes("key === 'game.levels.mahjong.sx'"),
  'buildStructCard levels 分支含山西麻将档位表',
);
ok(
  /'game\.mahjong\.sx\.rules':\s*\{\s*label:\s*'山西麻将规则'\s*\}/.test(tdhStructMetaBlock),
  '山西麻将规则标题为结构化键标题',
);
const sxNotesEntry = app.match(/'game\.mahjong\.sx\.rules': \[[\s\S]*?\n  \],/);
ok(
  sxNotesEntry !== null && sxNotesEntry[0].includes('分组表单') && !sxNotesEntry[0].includes('JSON 原值'),
  '山西麻将规则 CONFIG_NOTES 提示分组表单编辑（非 JSON 原值）',
);

/* 红中变体运营文案（2026-12-20 S7 收口）：默认暗上线，开启须按发布顺序；不得宣称完成前禁止开启或配置仅落库。 */
ok(!app.includes('S1 硬闸'), 'admin 文案不再残留 S1 硬闸表述');
ok(!app.includes('S1 阶段'), 'admin 文案不再残留 S1 阶段表述');
ok(!app.includes('硬闸恒关闭'), 'admin 文案不再宣称硬闸恒关闭');
ok(app.includes('开启须按发布顺序'), 'admin 红中文案提示开启须按发布顺序');
ok(app.includes('S7 已实现'), 'admin 红中文案注明 S7 收口已实现');
ok(!app.includes('S7 完成前禁止开启'), 'admin 文案不再残留 S7 完成前禁止开启');
ok(!/完成前禁止开启/.test(app), 'admin 文案不再残留任何完成前禁止开启表述');
ok(!app.includes('当前阶段配置仅落库'), 'admin 红中表单分组说明不再写仅落库');
ok(!app.includes('默认暗上线；默认暗上线'), 'admin 文案无重复默认暗上线');
ok(app.includes('S6 已实现红中换三张'), 'admin 红中文案注明 S6 红中换三张已实现');
ok(!app.includes('S6–S7'), 'admin 文案不再残留 S6–S7 未完成表述');
ok(!app.includes('S5–S7'), 'admin 文案不再残留 S5–S7 未完成表述');
ok(!app.includes('S3–S7'), 'admin 文案不再残留 S3–S7 未完成表述');


/* ── 14. 2026-12-28 设置页 IA 重组 + 麻将子页签 ───────────────────── */
const iaDomainsFlat = iaDomainsForTabs.flatMap((g) => g.domains ?? []);
const iaDom = (id) => iaDomainsFlat.find((d) => d.id === id);
const sameSet = (arr, exp) => JSON.stringify([...(arr ?? [])].sort()) === JSON.stringify([...exp].sort());
const GAME_TAB_NAMES = {
  rules: '玩法规则',
  scoring: '计分',
  assist: '对局辅助',
  robots: 'AI 机器人',
  rooms: '场次开关',
  goldEconomy: '金币场经济',
  risk: '风控检测',
};
const GAME_DOMAINS = ['ddz', 'pdk'];
for (const id of GAME_DOMAINS) {
  const d = iaDom(id);
  ok(
    d !== undefined && (d.tabs ?? []).every((t) => GAME_TAB_NAMES[t.id] === t.name),
    `${id} 顶层页签名统一`,
  );
}
ok(
  iaDom('ddz')?.tabs.map((t) => t.id).join(',') === 'rules,assist,robots,rooms,goldEconomy,risk',
  'ddz 6 页签顺序 rules/assist/robots/rooms/goldEconomy/risk',
);
ok(
  sameSet(iaDom('ddz')?.tabs.find((t) => t.id === 'risk')?.keys, [
    'game.doudizhu.risk.player2.winRateThreshold',
    'game.doudizhu.risk.player2.minGames',
    'game.doudizhu.risk.player3.winRateThreshold',
    'game.doudizhu.risk.player3.minGames',
    'game.doudizhu.risk.winRateThreshold',
    'game.doudizhu.risk.minGames',
  ]),
  'ddz 风控检测页签恰 6 键（player2/3 四键 + 全局两键）',
);
ok(iaDom('pdk')?.tabs.map((t) => t.id).join(',') === 'rules,scoring,rooms,goldEconomy,risk', 'pdk 5 页签顺序');
ok(!iaBlock.includes('ddzRisk'), 'CONFIG_IA 无 ddzRisk 旧 id');
ok(!iaDom('roomOps') && !iaDom('records'), '旧 roomOps / records 域已删除');
const mjDomains = iaDomainsFlat.filter((d) => d.id.startsWith('mahjong-') && d.id !== 'mahjong-overview');
ok(mjDomains.length === 7, '麻将 7 变体域');
for (const d of mjDomains) {
  ok(d.tabs.map((t) => t.id).join(',') === 'rules,rooms,goldEconomy', `${d.id} 3 页签 id 不变`);
}
// 通用设置
ok(
  iaDom('currency')?.tabs.length === 1 &&
    iaDom('currency').tabs[0].name === '经济与救助' &&
    sameSet(iaDom('currency').tabs[0].keys, [
      'currency.signupGrant',
      'currency.reliefEnabled',
      'currency.reliefAmount',
      'currency.reliefThresholdCoins',
    ]),
  'currency 单页签「经济与救助」四键',
);
ok(
  iaDom('pay')?.tabs.map((t) => t.id).join(',') === 'recharge,withdraw' &&
    sameSet(iaDom('pay').tabs[0].keys, [
      'pay.rechargeEnabled',
      'pay.coinPerYuan',
      'pay.rechargePackages',
      'pay.orderExpireMinutes',
    ]) &&
    sameSet(iaDom('pay').tabs[1].keys, [
      'risk.withdrawReAuthEnabled',
      'pay.withdrawEnabled',
      'pay.withdrawMinCoins',
      'pay.withdrawMaxCoinsPerOrder',
      'pay.withdrawDailyMaxCoins',
      'pay.withdrawTimeoutMinutes',
    ]),
  'pay 两页签「充值/提现」键集合',
);
ok(
  iaDom('risk')?.tabs.map((t) => t.id).join(',') === 'emergency,deviceMatch,mahjongRisk,fundScan,clientGate' &&
    iaDom('risk').tabs[0].name === '紧急止血' &&
    iaDom('risk').tabs[1].name === '设备与匹配风控' &&
    iaDom('risk').tabs[2].name === '麻将风控检测' &&
    iaDom('risk').tabs[3].name === '资金异常检测' &&
    iaDom('risk').tabs[4].name === '客户端接入' &&
    sameSet(iaDom('risk').tabs[0].keys, ['site.maintenanceEnabled', 'auth.registerEnabled']) &&
    sameSet(iaDom('risk').tabs[1].keys, [
      'risk.deviceLimit',
      'risk.deviceWindowDays',
      'risk.predicate.sameDevice',
      'risk.predicate.sameIp',
      'risk.autoThrottle',
      'risk.deviceBindingEnabled',
    ]) &&
    sameSet(iaDom('risk').tabs[2].keys, [
      'game.mahjong.risk.player2.winRateThreshold',
      'game.mahjong.risk.player2.minGames',
      'game.mahjong.risk.player4.winRateThreshold',
      'game.mahjong.risk.player4.minGames',
      'game.mahjong.risk.winRateThreshold',
      'game.mahjong.risk.minGames',
      ...['xzdd', 'xlch', 'xzdd_hz', 'xlch_hz', 'tdh', 'sx', 'ermj'].flatMap((v) => [
        `game.mahjong.risk.${v}.winRateThreshold`,
        `game.mahjong.risk.${v}.minGames`,
      ]),
    ]) &&
    sameSet(iaDom('risk').tabs[3].keys, [
      'risk.fund.sameDeviceMinGames',
      'risk.fund.window7dDays',
      'risk.fund.pairMinGames',
      'risk.fund.pairWinRateThreshold',
      'risk.fund.pairMinNetWin',
      'risk.fund.pairFrequencyMinGames',
      'risk.fund.scanWindowHours',
      'risk.fund.rakeMinGames',
      'risk.fund.rakeMinAmount',
      'risk.fund.opsWindowHours',
    ]) &&
    sameSet(iaDom('risk').tabs[4].keys, ['client.appEnabled', 'client.h5Enabled']),
  'risk 五页签 紧急止血(首)/设备与匹配风控/麻将风控检测/资金异常检测/客户端接入 键集合',
);
for (const key of [
  'risk.fund.sameDeviceMinGames',
  'risk.fund.window7dDays',
  'risk.fund.pairMinGames',
  'risk.fund.pairWinRateThreshold',
  'risk.fund.pairMinNetWin',
  'risk.fund.pairFrequencyMinGames',
  'risk.fund.scanWindowHours',
  'risk.fund.rakeMinGames',
  'risk.fund.rakeMinAmount',
  'risk.fund.opsWindowHours',
]) {
  const escaped = key.replace(/\./g, '\\.');
  ok(new RegExp(`'${escaped}':\\s*\\[`).test(notesBlock), `CONFIG_NOTES 以条目形态含 ${key}`);
}
ok(/step:\s*0\.01/.test(entries.get('risk.fund.pairWinRateThreshold') ?? ''), '资金对子胜率阈值 step=0.01');
for (const variant of ['xzdd', 'xlch', 'xzdd_hz', 'xlch_hz', 'tdh', 'sx', 'ermj']) {
  for (const suffix of ['winRateThreshold', 'minGames']) {
    const key = `game.mahjong.risk.${variant}.${suffix}`;
    const escaped = key.replace(/\./g, '\\.');
    ok(new RegExp(`'${escaped}':\\s*\\[`).test(notesBlock), `CONFIG_NOTES 以条目形态含 ${key}`);
    ok(/step:\s*0\.01/.test(entries.get(key) ?? '') === (suffix === 'winRateThreshold'), `${key} step 断言`);
  }
}
ok(/step:\s*0\.01/.test(entries.get('game.mahjong.risk.winRateThreshold') ?? ''), '麻将胜率阈值 step=0.01');
ok(!/suffix/.test(entries.get('game.mahjong.risk.winRateThreshold') ?? ''), '麻将胜率阈值不带后缀');
ok(!/suffix/.test(entries.get('game.mahjong.risk.minGames') ?? ''), '麻将最少局数不带后缀');
for (const n of [2, 4]) {
  const win = `game.mahjong.risk.player${n}.winRateThreshold`;
  const min = `game.mahjong.risk.player${n}.minGames`;
  ok(/step:\s*0\.01/.test(entries.get(win) ?? ''), `${win} step=0.01`);
  ok(!/suffix/.test(entries.get(win) ?? ''), `${win} 不带后缀`);
  ok(!/suffix/.test(entries.get(min) ?? ''), `${min} 不带后缀`);
}
ok(
  iaDom('runtimeOps')?.name === '运行与清理' &&
    iaDom('runtimeOps')?.tabs.map((t) => t.id).join(',') === 'rhythm,retention' &&
    sameSet(iaDom('runtimeOps').tabs[0].keys, [
      'room.matchNoBotMaxWaitMs',
      'room.matchScanIntervalMs',
      'room.autostartIntervalMs',
      'room.reapIntervalMs',
      'robot.reclaimIntervalMs',
      'currency.reconcileIntervalMs',
      'pay.scanIntervalMs',
      'pay.reconcileIntervalMs',
      'risk.scanIntervalMs',
    ]) &&
    sameSet(iaDom('runtimeOps').tabs[1].keys, [
      'record.retentionDays',
      'record.cleanupIntervalMs',
      'risk.deviceRetentionDays',
      'risk.devicesCleanupIntervalMs',
    ]),
  'runtimeOps 运行与清理 两页签 13 键',
);
ok(
  iaDom('agent')?.name === '邀请码' &&
    iaDom('agent')?.tabs.map((t) => t.id).join(',') === 'switches' &&
    iaDom('agent')?.tabs[0].name === '注册邀请码' &&
    sameSet(iaDom('agent').tabs[0].keys, ['agent.inviteEnabled', 'agent.inviteRequired']),
  'agent 域改名邀请码 + 注册邀请码页签',
);
ok(iaDom('dataAds')?.name === '广告' && sameSet(iaDom('dataAds').tabs[0].keys, ['ad.reliefAdpid']), 'dataAds 不变');
// 左树
ok(
  cfgNavDomainIds.includes('runtimeOps') && cfgNavDomainIds.includes('agent'),
  'CFG_NAV 含 runtimeOps 与 agent 域',
);
ok(
  cfgNavLeaves.includes('nav-cfg-runtime-btn') &&
    cfgNavCounts.includes('nav-count-runtime') &&
    cfgNavLeaves.includes('nav-cfg-invite-btn') &&
    cfgNavCounts.includes('nav-count-invite'),
  'CFG_NAV 含运行与清理/邀请码叶与计数',
);
ok(
  iaDomainsFlat.filter((d) => !d.overview).every((d) => cfgNavDomainIds.includes(d.id)),
  '全部非 overview 域都有 CFG_NAV 叶',
);
// 子页签映射表（vm 解析，分表单交叉校验）
const parseLit = (name, openCh = '[', closeCh = ']') => {
  const block = balancedBlock(app, `const ${name}`, openCh, closeCh);
  ok(block !== '', `找到 ${name} 字面量`);
  try {
    return vm.runInNewContext(`(${block})`);
  } catch {
    return null;
  }
};
const MAHJONG_FORM_OBJ = parseLit('MAHJONG_RULES_FORM', '{', '}');
const HZ_FORM_OBJ = parseLit('HZ_RULES_FORM', '{', '}');
const TDH_FORM_OBJ = parseLit('TDH_RULES_FORM', '{', '}');
const SX_FORM_OBJ = parseLit('SX_RULES_FORM', '{', '}');
const MAHJONG_SUBTABS_OBJ = parseLit('MAHJONG_RULE_SUBTABS');
const HZ_SUBTABS_OBJ = parseLit('HZ_RULE_SUBTABS');
const TDH_SUBTABS_OBJ = parseLit('TDH_RULE_SUBTABS');
const SX_SUBTABS_OBJ = parseLit('SX_RULE_SUBTABS');
const subtabCheck = (label, formGroups, subtabs) => {
  const formIds = (formGroups ?? []).map((g) => g.id);
  const mapped = (subtabs ?? []).flatMap((t) => t.groups ?? []);
  const uniq = new Set(mapped);
  ok(
    mapped.length === uniq.size && sameSet(mapped, formIds) && !mapped.includes(undefined),
    `${label} 子页签映射恰覆盖全部分组（无重复/遗漏）`,
  );
  ok(
    (subtabs ?? []).every((t) => typeof t.id === 'string' && (t.name ?? '').length > 0 && (t.groups ?? []).length > 0),
    `${label} 子页签均有 id/name/非空 groups`,
  );
};
subtabCheck('MAHJONG', MAHJONG_FORM_OBJ?.groups, MAHJONG_SUBTABS_OBJ);
subtabCheck('HZ', [...(HZ_FORM_OBJ?.groups ?? []), ...(MAHJONG_FORM_OBJ?.groups ?? [])], HZ_SUBTABS_OBJ);
subtabCheck('TDH', TDH_FORM_OBJ?.groups, TDH_SUBTABS_OBJ);
subtabCheck('SX', SX_FORM_OBJ?.groups, SX_SUBTABS_OBJ);
ok(MAHJONG_FORM_OBJ?.groups?.length === 8 && HZ_FORM_OBJ?.groups?.length === 4, '四川 8 组 / 红中 4 组');
ok(TDH_FORM_OBJ?.groups?.length === 8 && SX_FORM_OBJ?.groups?.length === 6, '推倒胡 8 组 / 山西 6 组');
const sxScoringGroup = (SX_FORM_OBJ?.groups ?? []).find((g) => g.id === 'scoring');
const sxScoringPaths = (sxScoringGroup?.fields ?? []).map((f) => f.path);
ok(
  sxScoringPaths.includes('sx.scoringMode') && sxScoringPaths.includes('sx.dealerMultiplier'),
  '山西 scoringMode/dealerMultiplier 位于 scoring 组（计分子页签）',
);
ok(
  (MAHJONG_SUBTABS_OBJ ?? []).map((t) => t.name).join(',') === '规则与流程,计分,番表,结算,时长',
  '四川子页签名称顺序 规则与流程/计分/番表/结算/时长',
);
ok(
  (HZ_SUBTABS_OBJ ?? []).map((t) => t.name).join(',') ===
    '红中与癞子,规则与流程,计分,番型与番表,结算,时长',
  '红中子页签名称顺序',
);
ok(
  (TDH_SUBTABS_OBJ ?? []).map((t) => t.name).join(',') === '动作与胡牌,流局与时长,计分,鬼牌与买马,二人场覆盖,牌型倍数表' &&
    (SX_SUBTABS_OBJ ?? []).map((t) => t.name).join(',') === '玩法模式与开关,流局与时长,计分,牌型倍数表',
  '推倒胡/山西子页签名称顺序',
);
ok(
  /\.mj-subtab-nav\s*\{/.test(css) &&
    /\.mj-subtab-btn\s*\{/.test(css) &&
    /\.mj-subtab-btn\.active\s*\{/.test(css) &&
    /\.mj-subtab-err-dot\s*\{/.test(css) &&
    /\.mj-subtab-pane\s*\{/.test(css),
  'style.css 含 .mj-subtab-* 规则',
);
ok(
  app.includes('const mjSubtabUI = new Map();') &&
    app.includes('function withSubtabErrorReveal(') &&
    app.includes('function buildMjSubtabView(') &&
    app.includes('setAttribute(\'role\', \'tablist\')') &&
    app.includes('setAttribute(\'role\', \'tab\')') &&
    app.includes('buildKeyCard(key, { flat: true })') &&
    app.includes('buildStructCard(key, { flat });') &&
    app.includes('flat: ctx.flat') &&
    app.includes('function revealError()') &&
    app.includes('dot.hidden = !('),
  '麻将子页签机制与搜索 flat 针脚齐全',
);
const showLoginBlock2 = functionBody(app, 'function showLoginView');
ok(showLoginBlock2.includes('mjSubtabUI.clear()'), 'showLoginView 清空 mjSubtabUI');
ok(!app.includes('innerHTML'), 'app.js 仍零 innerHTML');

/* ── 第十四批 S1：退款读口字段/对账筛选/列（2027-01-02）────────────────── */
{
  const start = html.indexOf('id="pay-refunds-view"');
  const end = start >= 0 ? html.indexOf('</main>', start) : -1;
  const rfView = start >= 0 && end > start ? html.slice(start, end) : '';
  ok(
    rfView.includes('id="rf-reconcile"') &&
      rfView.includes('value="cas_miss"') &&
      rfView.includes('value="unknown"') &&
      rfView.includes('value="stalled_approved"'),
    '退款视图含 reconcile 筛选下拉三值（cas_miss/unknown/stalled_approved）',
  );
  ok(rfView.includes('<th>错误摘要</th>') && rfView.includes('<th>渠道退款单号</th>'), '退款表头含错误摘要/渠道退款单号两列');
  const payListQueryBody = functionBody(app, 'function payListQuery');
  ok(
    payListQueryBody.includes("if (filter.reconcile) p.set('reconcile', filter.reconcile)"),
    'payListQuery 传递 reconcile 筛选（JSON 与 CSV 同源）',
  );
  const buildPayRefundRowBody = functionBody(app, 'function buildPayRefundRow');
  ok(
    buildPayRefundRowBody.includes("textCell(row.lastError ?? '—')") &&
      buildPayRefundRowBody.includes("textCell(row.channelRefundNo ?? '—')"),
    '退款行渲染 lastError/channelRefundNo 两列（空值 —）',
  );
  const resetReconcileHits = (app.match(/\$\('rf-reconcile'\)\.value = ''/g) ?? []).length;
  ok(resetReconcileHits >= 2, `rf-reconcile 在重置监听与 resetPayViews 均清空（实测 ${resetReconcileHits} 处）`);
  ok(buildPayRefundRowBody.includes('row.lastError') && !buildPayRefundRowBody.includes('innerHTML'), '退款行不触 innerHTML');
}

/* ── 第十五批 S1：unknown 驳回显式确认 + note 必填 + 强警示（2027-01-03）──── */
{
  const buildPayRefundRowBody2 = functionBody(app, 'function buildPayRefundRow');
  ok(
    buildPayRefundRowBody2.includes("reviewPayRefund(row.refundNo, 'reject', row)"),
    '退款行驳回按钮传 row（unknown 判定需要 lastError）',
  );
  const reviewBody = functionBody(app, 'function reviewPayRefund');
  ok(
    reviewBody.includes('confirmUnknownRisk: true') &&
      reviewBody.includes('confirmUnknownRisk'),
    'reviewPayRefund：unknown 驳回携带 confirmUnknownRisk: true',
  );
  ok(
    reviewBody.includes("toLowerCase().startsWith('unknown:')") &&
      reviewBody.includes('unknown: 需先核渠道') &&
      reviewBody.includes('驳回=回滚冻结=可能双付') &&
      reviewBody.includes("confirmLabel: '已核渠道，确认驳回'"),
    'reviewPayRefund：unknown 行强警示弹窗（标题/双付风险/确认按钮）',
  );
  ok(
    reviewBody.includes("if (note === null) return;") &&
      reviewBody.includes("if (isUnknownReject && trimmed === '')") &&
      reviewBody.includes('请填写核对说明'),
    'reviewPayRefund：取消不发请求；unknown 空白核对说明拦截并提示',
  );
  const rfView2 = (() => {
    const start = html.indexOf('id="pay-refunds-view"');
    const end = start >= 0 ? html.indexOf('</main>', start) : -1;
    return start >= 0 && end > start ? html.slice(start, end) : '';
  })();
  ok(
    rfView2.includes('unknown:') && rfView2.includes('核对说明'),
    '退款视图提示 unknown 驳回需先核渠道并填写核对说明',
  );
}

/* ── 第十四批 S2：设备解绑标记展示/清除（2027-01-02）────────────────── */
{
  ok(app.includes('/device-unbind-marker'), 'app.js 含解绑标记清除端点 /device-unbind-marker');
  const cardBody = functionBody(app, 'function buildRiskBindingCard');
  ok(cardBody.includes('unbindMarker'), 'buildRiskBindingCard 接收/渲染 unbindMarker');
  const markerIdx = cardBody.indexOf('旧设备解绑标记');
  const validIdx = cardBody.indexOf('const valid =');
  ok(
    markerIdx >= 0 && validIdx > markerIdx,
    '解绑标记展示先于 binding 早退（binding=null 仍可见）',
  );
  ok(
    cardBody.includes('canPlayerWrite()') && cardBody.includes("clearBtn.textContent = '清除解绑标记'"),
    '风控详情卡清除按钮在 canPlayerWrite() 门面内',
  );
  const clearBody = functionBody(app, 'function clearRiskUnbindMarker');
  ok(
    clearBody.includes("method: 'DELETE'") &&
      clearBody.includes('/device-unbind-marker') &&
      clearBody.includes('已提交清除解绑标记') &&
      clearBody.includes('await refresh()'),
    'clearRiskUnbindMarker：DELETE + 提示已提交 + 刷新上下文',
  );
  ok(clearBody.includes('不删除当前绑定') && clearBody.includes('不改令牌'), '清除确认文案说明只清标记语义');
  const playerBody = functionBody(app, 'function showPlayerDetail');
  ok(
    playerBody.includes('riskUnbindMarkerOf(d)') &&
      playerBody.includes('旧设备解绑标记') &&
      playerBody.includes("btn('清除解绑标记', 'btn')") &&
      playerBody.includes('clearRiskUnbindMarker(row, () => showPlayerDetail(row))'),
    '玩家详情独立渲染解绑标记/清除按钮（不依赖 binding）',
  );
  const arActionSelect2 = /<select id="ar-action">([\s\S]*?)<\/select>/.exec(html)?.[1] ?? '';
  ok(arActionSelect2.includes('value="unbind_clear"'), '#ar-action 下拉含 unbind_clear（作用域化）');
  ok(app.includes("unbind_clear: '清除解绑标记'"), 'RISK_ACTION_LABELS 含 unbind_clear 标签');
}

/* ── 第十四批 S3：孤儿只读对账面板（2027-01-02）──────────────────────── */
{
  ok(
    html.includes('id="rec-orphans-fresh"') &&
      html.includes('id="rec-orphans-btn"') &&
      html.includes('id="rec-orphans-export-btn"') &&
      html.includes('id="rec-orphans-counts"') &&
      html.includes('id="rec-orphans-box"'),
    'index.html 对账面板含孤儿只读控件/容器（fresh/btn/export/counts/box）',
  );
  const loadFinanceBody = functionBody(app, 'function loadFinance');
  ok(
    loadFinanceBody.includes('canOrphanRead()') &&
      loadFinanceBody.includes("$('rec-orphans-btn').hidden = !canOrphanRead()") &&
      loadFinanceBody.includes("$('rec-orphans-export-btn').hidden = !canOrphanRead()") &&
      loadFinanceBody.includes('closest(\'label\')') &&
      loadFinanceBody.includes('loadFinOrphans();'),
    '财务视图加载触发孤儿只读对账（按钮与含 fresh 的 label 按 canOrphanRead 门面显隐）',
  );
  const orphanFn = functionBody(app, 'function loadFinOrphans');
  ok(
    orphanFn.includes('/api/admin/wallet/reconcile/orphans') &&
      orphanFn.includes('orphanBindings') &&
      orphanFn.includes('orphanWallets') &&
      orphanFn.includes('不自动清理/不改资金'),
    'loadFinOrphans：调用只读端点/渲染两组孤儿/标注只读口径',
  );
  ok(
    orphanFn.includes('if (!canOrphanRead())') &&
      orphanFn.includes('当前角色无权查看孤儿对账') &&
      orphanFn.includes('status === 403'),
    'loadFinOrphans：无权限角色不发请求并提示；403 同提示（防旧网关）',
  );
  ok(
    orphanFn.includes('typeof body.data === \'object\'') || orphanFn.includes("body?.data"),
    'loadFinOrphans 容忍旧服务/空响应不抛错',
  );
  ok(
    app.includes("const canOrphanRead = () => ['super_admin', 'operator', 'finance'].includes(roleOf());"),
    'canOrphanRead 门面 = super_admin|operator|finance（UI 门面；policy 为权威）',
  );
  const orphansQueryBody = functionBody(app, 'function orphansQuery');
  ok(
    orphansQueryBody.includes("p.set") === false &&
      orphansQueryBody.includes('limit=50') &&
      orphansQueryBody.includes("includeFresh="),
    'orphansQuery 固定 limit=50 并携带 includeFresh',
  );
  ok(
    app.includes("downloadCsv(`/api/admin/wallet/reconcile/orphans.csv${orphansQuery()}`)"),
    '孤儿 CSV 导出走只读端点同 query',
  );
  ok(
    html.includes('CSV 同查询固定 limit=50（非全量）'),
    'index.html 孤儿面板提示 CSV 同 query limit=50 非全量',
  );
  const resetFinanceBody = functionBody(app, 'function resetFinance');
  ok(
    resetFinanceBody.includes("$('rec-orphans-fresh').checked = false") &&
      resetFinanceBody.includes("$('rec-orphans-box').textContent = ''") &&
      resetFinanceBody.includes("$('rec-orphans-btn').hidden = !canOrphanRead()") &&
      resetFinanceBody.includes("$('rec-orphans-export-btn').hidden = !canOrphanRead()") &&
      resetFinanceBody.includes('closest(\'label\')') &&
      resetFinanceBody.includes('CSV 同查询固定 limit=50（非全量）'),
    'resetFinance 清空孤儿只读面板/复选框并复位按钮门面与只读提示',
  );
}

/* ── 汇总 ────────────────────────────────────────────────────── */
if (failures.length) {
  console.error(`admin static verify: ${failures.length} FAILED / ${checks} checks`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}
console.log(`admin static verify: ${checks} checks passed`);
