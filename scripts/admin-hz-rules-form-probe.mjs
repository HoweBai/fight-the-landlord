#!/usr/bin/env node
/** 红中麻将 S1 后台规则卡行为探针（jsdom）：保存保留 preset=chengdu_hz 与 hz 对象；非法 JSON 拦截。 */
import { deepStrictEqual } from 'node:assert';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../apps/client/package.json', import.meta.url));
const { JSDOM, VirtualConsole } = require('jsdom');
const ROOT = process.cwd();
const html = readFileSync(`${ROOT}/admin/index.html`, 'utf8');
const appJs = readFileSync(`${ROOT}/admin/app.js`, 'utf8');

const failures = [];
const ok = (cond, label) => {
  console.log(cond ? `✓ ${label}` : `✗ ${label}`);
  if (!cond) failures.push(label);
};
const same = (a, b) => {
  try {
    deepStrictEqual(a, b);
    return true;
  } catch {
    return false;
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms = 2000, step = 20) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (fn()) return true;
    await sleep(step);
  }
  return false;
};
const json = (status, body) => ({ status, json: async () => body });

const HZ_RULES = {
  preset: 'chengdu_hz',
  rulesVersion: 1,
  claimWindowMs: 5000,
  hz: {
    hongzhong: { discardable: true, discardHuable: false, discardMeldable: false, meldable: false, exchangeable: false },
    wildcard: { substituteLackSuit: false, allowOverFour: true, asWinningTile: true, useInClaims: false },
    fan: { effectivePatterns: true, sevenPairsWithWildcard: true, wildcardRoot: false, wildcardLongQiDui: false, goldenWaitMode: 'natural' },
    other: { tingIncludesRedDragon: true },
  },
};
const LEVELS = [{ name: '休闲场', baseScore: 15, entryFeePercent: 0 }];
const snapshot = {
  'game.doudizhu.enabled': true,
  'game.paodekuai.enabled': false,
  'game.mahjong.enabled': true,
  'game.mahjong.xzdd_hz.enabled': false,
  'game.mahjong.xzdd_hz.freeRoomEnabled': false,
  'game.mahjong.xzdd_hz.entryMultiplier': 10,
  'game.mahjong.xzdd_hz.rules': HZ_RULES,
  'game.levels.mahjong.xzdd_hz': LEVELS,
  'game.mahjong.xlch_hz.enabled': false,
  'game.mahjong.xlch_hz.rules': HZ_RULES,
  'game.levels.mahjong.xlch_hz': LEVELS,
};

const errors = [];
const vc = new VirtualConsole();
vc.on('jsdomError', (e) => errors.push(String(e.message ?? e)));
const dom = new JSDOM(html, {
  url: 'https://localhost/admin/',
  runScripts: 'outside-only',
  pretendToBeVisual: true,
  virtualConsole: vc,
});
const { window } = dom;
window.addEventListener('error', (e) => errors.push(String(e.message)));
window.confirm = () => true;
const state = { lastPut: null };
window.fetch = async (url, opts = {}) => {
  const u = String(url);
  const method = (opts.method ?? 'GET').toUpperCase();
  if (u.startsWith('/api/admin/config/') && method === 'PUT') {
    const key = decodeURIComponent(u.slice('/api/admin/config/'.length));
    const body = JSON.parse(opts.body);
    state.lastPut = { key, body };
    snapshot[key] = body.value;
    return json(200, { code: 0, data: { version: 2, announced: true } });
  }
  if (u.startsWith('/api/admin/config')) {
    const config = {};
    for (const [k, v] of Object.entries(snapshot)) config[k] = { value: v, version: 1 };
    return json(200, { code: 0, data: { config, version: 1 } });
  }
  return json(200, { code: 0, data: {} });
};
window.sessionStorage.setItem('ftl-admin-token', 't');
window.sessionStorage.setItem('ftl-admin-username', 'admin');
window.sessionStorage.setItem('ftl-admin-role', 'super_admin');
window.eval(appJs);

ok(await waitFor(() => window.document.querySelector('#settings-rows [data-key]')), '首屏配置渲染完成');
window.document.getElementById('nav-cfg-mahjong-xzdd_hz-btn').dispatchEvent(
  new window.MouseEvent('click', { bubbles: true }),
);
ok(
  await waitFor(() =>
    window.document.querySelector('[data-key="game.mahjong.xzdd_hz.rules"]'),
  ),
  '红中血战规则卡渲染',
);
const card = window.document.querySelector('[data-key="game.mahjong.xzdd_hz.rules"]');
const box = card?.querySelector('textarea.json-box');
ok(box != null, '红中规则卡使用 JSON 原值编辑器');
const initial = JSON.parse(box?.value ?? '{}');
ok(initial.preset === 'chengdu_hz', '初始 JSON 保留 preset=chengdu_hz');
ok(same(initial.hz, HZ_RULES.hz), '初始 JSON 保留完整 hz 规则');

const saveBtn = card?.querySelector('.struct-foot .btn.primary');
box.value = JSON.stringify({ ...initial, claimWindowMs: 6000 }, null, 2);
box.dispatchEvent(new window.Event('input', { bubbles: true }));
state.lastPut = null;
saveBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
ok(await waitFor(() => state.lastPut !== null), '合法修改保存发出 PUT');
ok(state.lastPut?.key === 'game.mahjong.xzdd_hz.rules', 'PUT 命中红中血战规则键');
ok(state.lastPut?.body?.value?.preset === 'chengdu_hz', '保存保留 preset=chengdu_hz');
ok(same(state.lastPut?.body?.value?.hz, HZ_RULES.hz), '保存保留完整 hz 对象');
ok(state.lastPut?.body?.value?.claimWindowMs === 6000, '修改字段写入保存载荷');

await sleep(50);
const card2 = window.document.querySelector('[data-key="game.mahjong.xzdd_hz.rules"]');
const box2 = card2?.querySelector('textarea.json-box');
box2.value = '{bad json';
box2.dispatchEvent(new window.Event('input', { bubbles: true }));
state.lastPut = null;
card2.querySelector('.struct-foot .btn.primary').dispatchEvent(
  new window.MouseEvent('click', { bubbles: true }),
);
await sleep(80);
ok(state.lastPut === null, '非法 JSON 不发出 PUT');
ok(
  (card2.querySelector('.row-state')?.textContent ?? '').includes('JSON'),
  '非法 JSON 行内报错',
);
ok(
  window.document.querySelector('[data-key="game.levels.mahjong.xzdd_hz"] .struct-title') != null,
  '红中血战档位表卡按结构化键渲染',
);
ok(errors.length === 0, `零运行时异常（实测 ${errors.length}）`);
if (failures.length > 0) {
  console.error(`admin hz rules form probe: ${failures.length} failed`);
  process.exit(1);
}
console.log('admin hz rules form probe: all checks passed');
