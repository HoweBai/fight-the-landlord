#!/usr/bin/env node
/**
 * 山西麻将规则表单探针（2026-12-24）。
 * jsdom 加载真实 admin/index.html + app.js，桩 fetch/sessionStorage/confirm；
 * PUT 桩用真 `parseMahjongRules` 校验载荷并归一化落库。
 * 运行：npm run verify:admin-sx-rules（需先 build packages/protocol）。
 */
import { deepStrictEqual } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../apps/client/package.json', import.meta.url));
const { JSDOM, VirtualConsole } = require('jsdom');

const protoEntry = new URL('../packages/protocol/dist/index.js', import.meta.url);
if (!existsSync(protoEntry)) {
  throw new Error('缺 packages/protocol/dist/index.js：先运行 npm -C packages/protocol run build');
}
const protoMod = await import(protoEntry.href);
const parseMahjongRules = protoMod.parseMahjongRules ?? protoMod.default?.parseMahjongRules;
if (typeof parseMahjongRules !== 'function') {
  throw new Error('packages/protocol/dist 未导出 parseMahjongRules');
}

const ROOT = process.cwd();
const html = readFileSync(`${ROOT}/admin/index.html`, 'utf8');
const appJs = readFileSync(`${ROOT}/admin/app.js`, 'utf8');
const KEY = 'game.mahjong.sx.rules';

const failures = [];
const unhandled = [];
process.on('unhandledRejection', (e) => unhandled.push(String(e)));
const ok = (cond, label) => {
  if (cond) console.log(`✓ ${label}`);
  else {
    failures.push(label);
    console.log(`✗ ${label}`);
  }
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
async function waitFor(fn, ms = 2000, step = 20) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (fn()) return true;
    await sleep(step);
  }
  return false;
}
const $ = (w, id) => w.document.getElementById(id);
const q = (w, sel) => w.document.querySelector(sel);
const json = (status, body) => ({ status, json: async () => body });
const clone = (v) => JSON.parse(JSON.stringify(v));

const CANONICAL_DEFAULTS = {
  preset: 'shanxi',
  rulesVersion: 1,
  claimWindowMs: 5000,
  sx: {
    tingMode: 'none',
    lackMode: 'none',
    jiangMode: 'any',
    allowDiscardWin: true,
    allowMultiWin: false,
    allowRobKong: true,
    scoringMode: 'fan',
    baopaiMode: 'none',
    refundGangOnDraw: false,
    drawWallStacks: 7,
    drawWallStacksPerGang: 1,
    dealerMultiplier: 1,
    gangScores: { melded: 1, added: 1, concealed: 2 },
    multipliers: { selfDraw: 2, winAfterKong: 2, robbingKong: 2, haiDi: 2 },
    pointMinSelfDraw: 3,
    pointMinDiscardWin: 6,
    pointSelfDrawMultiplier: 2,
    fanTable: {
      pingHu: 1,
      pengPengHu: 2,
      qiDui: 2,
      qingYiSe: 4,
      haoHuaQiDui: 4,
      yiTiaoLong: 4,
      qingLong: 8,
      ziYiSe: 8,
      shiSanYao: 8,
    },
  },
};
const NORMALIZED = parseMahjongRules(CANONICAL_DEFAULTS);

function baseSnapshot(rules) {
  return {
    'game.doudizhu.enabled': true,
    'game.mahjong.enabled': true,
    'game.mahjong.sx.enabled': true,
    'game.levels.mahjong.sx': [{ name: '山西休闲', baseScore: 10, entryFeePercent: 0 }],
    [KEY]: rules,
  };
}

function makeDom(snapshot) {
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
  const state = { snapshot: clone(snapshot), versions: {}, lastPut: null };
  window.fetch = async (url, opts = {}) => {
    const u = String(url);
    const method = (opts.method ?? 'GET').toUpperCase();
    if (u.startsWith('/api/admin/config/') && method === 'PUT') {
      const key = decodeURIComponent(u.slice('/api/admin/config/'.length));
      const body = JSON.parse(opts.body);
      const put = { key, body, parsed: null, parseError: null };
      state.lastPut = put;
      try {
        put.parsed = parseMahjongRules(body.value);
      } catch (err) {
        put.parseError = String(err?.message ?? err);
        return json(400, { code: 400, message: put.parseError });
      }
      state.snapshot[key] = put.parsed;
      state.versions[key] = (state.versions[key] ?? 1) + 1;
      return json(200, { code: 0, data: { version: state.versions[key], announced: true } });
    }
    if (u.startsWith('/api/admin/config')) {
      const config = {};
      for (const [k, v] of Object.entries(state.snapshot)) {
        config[k] = { value: v, version: state.versions[k] ?? 1 };
      }
      return json(200, { code: 0, data: { config, version: 1 } });
    }
    return json(200, { code: 0, data: {} });
  };
  window.sessionStorage.setItem('ftl-admin-token', 't');
  window.sessionStorage.setItem('ftl-admin-username', 'admin');
  window.sessionStorage.setItem('ftl-admin-role', 'super_admin');
  window.eval(appJs);
  return { window, state, errors };
}

async function openSx(dom) {
  await waitFor(() => $(dom.window, 'nav-cfg-mahjong-sx-btn'));
  await waitFor(() => q(dom.window, '#settings-rows [data-key]'));
  const btn = $(dom.window, 'nav-cfg-mahjong-sx-btn');
  btn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  await waitFor(() => q(dom.window, `[data-key="${KEY}"]`));
}

const cardOf = (w) => q(w, `[data-key="${KEY}"]`);
const cqa = (card, sel) => [...card.querySelectorAll(sel)];
const fieldOf = (w, p) => cardOf(w)?.querySelector(`[data-field="${p}"]`);
const saveBtnOf = (w) => cardOf(w)?.querySelector('.struct-foot .btn.primary');
const footStateOf = (w) => cardOf(w)?.querySelector('.row-state');
const waitVersion = (w, v) =>
  waitFor(() => cardOf(w)?.querySelector('.struct-ver')?.textContent === `v${v}`);
const setInput = (node, value) => {
  node.value = String(value);
  node.dispatchEvent(new node.ownerDocument.defaultView.Event('input', { bubbles: true }));
  node.dispatchEvent(new node.ownerDocument.defaultView.Event('change', { bubbles: true }));
};
const setCheck = (node, value) => {
  node.checked = Boolean(value);
  node.dispatchEvent(new node.ownerDocument.defaultView.Event('change', { bubbles: true }));
};
const inputOf = (w, p) => fieldOf(w, p)?.querySelector('input, select');

async function runMainScenario() {
  const dom = makeDom(baseSnapshot(clone(NORMALIZED)));
  await openSx(dom);
  const w = dom.window;
  const card = cardOf(w);
  ok(card !== null, '打开山西麻将域后渲染规则卡');
  ok(cqa(card, '.mj-group').length === 6, `6 个分组（实测 ${cqa(card, '.mj-group').length}）`);
  ok(cqa(card, '.mj-field').length === 23, `23 个字段控件（实测 ${cqa(card, '.mj-field').length}）`);
  const fanRows = cqa(card, '.mj-fan-row');
  ok(fanRows.length === 9, `牌型表 9 行（实测 ${fanRows.length}）`);
  ok(card.querySelector('.mj-fan-group')?.tagName === 'DETAILS', '牌型组是可折叠 details');
  ok(fieldOf(w, 'sx.fanTable.pingHu')?.querySelector('.mj-fan-name')?.textContent === '平胡', '牌型中文名渲染');
  ok(inputOf(w, 'claimWindowMs')?.value === '5000', 'claimWindowMs 初值 5000');
  ok(inputOf(w, 'sx.tingMode')?.value === 'none', 'tingMode 初值 none');
  ok(inputOf(w, 'sx.allowDiscardWin')?.checked === true, 'allowDiscardWin 初值 true');
  ok(inputOf(w, 'sx.gangScores.melded')?.value === '1', 'gangScores.melded 初值 1');
  ok(inputOf(w, 'sx.multipliers.selfDraw')?.value === '2', 'multipliers.selfDraw 初值 2');
  ok(inputOf(w, 'sx.pointMinSelfDraw')?.value === '3', 'pointMinSelfDraw 初值 3');
  ok(inputOf(w, 'sx.fanTable.pingHu')?.value === '1', 'fanTable.pingHu 初值 1');
  ok(!cqa(card, 'input').some((i) => i.id.includes('.')), '控件 id 不含点号');

  setInput(inputOf(w, 'sx.tingMode'), 'required');
  setInput(inputOf(w, 'sx.baopaiMode'), 'notReadyPaysAll');
  setInput(inputOf(w, 'claimWindowMs'), '6000');
  setInput(inputOf(w, 'sx.drawWallStacks'), '8');
  setInput(inputOf(w, 'sx.gangScores.melded'), '4');
  setInput(inputOf(w, 'sx.pointSelfDrawMultiplier'), '3');
  setInput(inputOf(w, 'sx.fanTable.pingHu'), '5');
  dom.state.lastPut = null;
  saveBtnOf(w).dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await waitVersion(w, 2);
  const expected = clone(CANONICAL_DEFAULTS);
  expected.sx.tingMode = 'required';
  expected.sx.baopaiMode = 'notReadyPaysAll';
  expected.claimWindowMs = 6000;
  expected.sx.drawWallStacks = 8;
  expected.sx.gangScores.melded = 4;
  expected.sx.pointSelfDrawMultiplier = 3;
  expected.sx.fanTable.pingHu = 5;
  ok(dom.state.lastPut?.key === KEY, `PUT 命中 ${KEY}（实测 ${dom.state.lastPut?.key}）`);
  ok(
    same(Object.keys(dom.state.lastPut?.body.value ?? {}).sort(), ['claimWindowMs', 'preset', 'rulesVersion', 'sx']),
    '载荷恰为 4 键',
  );
  ok(!('scoringPolicy' in (dom.state.lastPut?.body.value ?? {})), '载荷不含四川遗留字段');
  ok(dom.state.lastPut?.parseError === null, '载荷被真 parseMahjongRules 接受');
  ok(same(dom.state.lastPut?.body.value, expected), '载荷 = 规范嵌套 JSON + 七处改动');
  ok(dom.state.lastPut?.body.value.rulesVersion === 1, '保存保留 rulesVersion');
  ok(inputOf(w, 'sx.tingMode')?.value === 'required', '保存后重渲染仍显示新值');

  // 互斥：包牌 notReadyPaysAll 需要 tingMode=required
  setInput(inputOf(w, 'sx.tingMode'), 'none');
  dom.state.lastPut = null;
  saveBtnOf(w).dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(50);
  ok(dom.state.lastPut === null, '互斥冲突不发 PUT');
  ok(fieldOf(w, 'sx.baopaiMode')?.querySelector('.mj-field-err')?.textContent.includes('报听模式'), '互斥错误写到包牌字段行内红字');

  // 越界：行内红字拦截
  setInput(inputOf(w, 'sx.tingMode'), 'required');
  setInput(inputOf(w, 'claimWindowMs'), '999');
  dom.state.lastPut = null;
  saveBtnOf(w).dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(50);
  ok(dom.state.lastPut === null, '越界 claimWindowMs 不发 PUT');
  ok(fieldOf(w, 'claimWindowMs')?.querySelector('.mj-field-err')?.textContent.includes('须为'), '越界字段行内红字');
  setInput(inputOf(w, 'claimWindowMs'), '6000');

  setInput(inputOf(w, 'sx.fanTable.pingHu'), '');
  dom.state.lastPut = null;
  saveBtnOf(w).dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(50);
  ok(dom.state.lastPut === null, '空牌型输入不发 PUT');
  ok(fieldOf(w, 'sx.fanTable.pingHu')?.querySelector('.mj-field-err')?.textContent.includes('不能为空'), '空牌型行内红字');
  ok(dom.errors.length === 0, `主实例零异常（实测 ${dom.errors.length}）`);
}

async function runResetScenario() {
  const dom = makeDom(baseSnapshot(clone(NORMALIZED)));
  await openSx(dom);
  const w = dom.window;
  const card = cardOf(w);
  const resetBtn = cqa(card, 'button').find((b) => b.textContent === '按默认重置全部规则');
  ok(resetBtn !== undefined, '重置按钮存在');
  dom.state.lastPut = null;
  resetBtn.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await waitFor(() => dom.state.lastPut !== null);
  ok(dom.state.lastPut?.key === KEY, '重置 PUT 命中规则键');
  ok(same(dom.state.lastPut?.body.value, { preset: 'shanxi', rulesVersion: 1 }), '重置载荷 = {preset, rulesVersion}');
  ok(dom.state.lastPut?.parseError === null, '重置载荷被真解析器接受');
  await waitVersion(w, 2);
  ok(inputOf(w, 'claimWindowMs')?.value === '5000', '重置后默认 claimWindowMs 重渲染');
  ok(inputOf(w, 'sx.allowRobKong')?.checked === true, '重置后默认 allowRobKong 重渲染');
  ok(inputOf(w, 'sx.fanTable.pingHu')?.value === '1', '重置后默认牌型重渲染');
  ok(dom.errors.length === 0, `重置实例零异常（实测 ${dom.errors.length}）`);
}

async function runUnknownScenario() {
  const rules = clone(NORMALIZED);
  rules.zzzTop = 1;
  rules.sx.foo = 'x';
  rules.sx.gangScores.bar = 9;
  const dom = makeDom(baseSnapshot(rules));
  await openSx(dom);
  const w = dom.window;
  const card = cardOf(w);
  ok(card.textContent.includes('未认识的新字段'), '未知键提示条出现');
  for (const name of ['zzzTop', 'sx.foo', 'sx.gangScores.bar']) {
    ok(card.textContent.includes(name), `提示条列出未知键 ${name}`);
  }
  dom.state.lastPut = null;
  saveBtnOf(w).dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await waitFor(() => dom.state.lastPut !== null);
  ok(dom.state.lastPut?.body.value.zzzTop === 1, '顶层未知键原样透传');
  ok(dom.state.lastPut?.body.value.sx.foo === 'x', 'sx 未知键原样透传');
  ok(dom.state.lastPut?.body.value.sx.gangScores.bar === 9, '嵌套未知键原样透传');
  ok(dom.state.lastPut?.parseError !== null, '透传载荷被真解析器拒绝');
  await sleep(30);
  const dropBtn = cqa(cardOf(w), '.mj-banner .btn').find((b) => b.textContent === '移除这些未知字段并保存');
  ok(dropBtn !== undefined, '未知字段自救按钮存在');
  dom.state.lastPut = null;
  dropBtn.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await waitVersion(w, 2);
  ok(dom.state.lastPut?.parseError === null, '移除后载荷被真解析器接受');
  ok(!('zzzTop' in (dom.state.lastPut?.body.value ?? {})), '移除后无顶层未知键');
  ok(!('foo' in (dom.state.lastPut?.body.value?.sx ?? {})), '移除后无 sx 未知键');
  ok(!('bar' in (dom.state.lastPut?.body.value?.sx?.gangScores ?? {})), '移除后无嵌套未知键');
  ok(same(dom.state.lastPut?.body.value, CANONICAL_DEFAULTS), '移除后载荷 = 规范默认对象');
  ok(dom.errors.length === 0, `未知键实例零异常（实测 ${dom.errors.length}）`);
}

async function runMissingAndBadShapeScenario() {
  const rules = {
    preset: 'shanxi',
    rulesVersion: 2,
    claimWindowMs: 5000,
    sx: {
      allowRobKong: true,
      drawWallStacks: 10,
      gangScores: { melded: 4 },
      multipliers: 'bad',
      fanTable: null,
    },
  };
  const dom = makeDom(baseSnapshot(rules));
  await openSx(dom);
  const w = dom.window;
  const card = cardOf(w);
  ok(card !== null, '缺字段/坏形状快照仍能渲染');
  ok(inputOf(w, 'sx.allowDiscardWin')?.checked === true, '缺 bool 回落默认 true');
  ok(inputOf(w, 'sx.drawWallStacks')?.value === '10', '已有 drawWallStacks 保留 10');
  ok(inputOf(w, 'sx.gangScores.melded')?.value === '4', '已有嵌套数字保留 4');
  ok(inputOf(w, 'sx.gangScores.added')?.value === '1', '缺嵌套数字回落默认 1');
  ok(inputOf(w, 'sx.multipliers.selfDraw')?.value === '2', '坏形状 multipliers 回落默认 2');
  ok(inputOf(w, 'sx.fanTable.pingHu')?.value === '1', '坏形状 fanTable 回落默认 1');
  dom.state.lastPut = null;
  saveBtnOf(w).dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await waitVersion(w, 2);
  ok(dom.state.lastPut?.parseError === null, '补齐载荷被真解析器接受');
  const expected = clone(CANONICAL_DEFAULTS);
  expected.rulesVersion = 2;
  expected.sx.drawWallStacks = 10;
  expected.sx.gangScores.melded = 4;
  ok(same(dom.state.lastPut?.body.value, expected), '缺失字段保存时按默认补齐');
  ok(dom.errors.length === 0, `缺字段实例零异常（实测 ${dom.errors.length}）`);
}

async function runPresetAndVersionScenario() {
  const rules = clone(NORMALIZED);
  rules.preset = 'sbr';
  rules.rulesVersion = 0;
  const dom = makeDom(baseSnapshot(rules));
  await openSx(dom);
  const w = dom.window;
  ok(cardOf(w).textContent.includes('非 shanxi'), 'preset 不符提示条出现');
  dom.state.lastPut = null;
  saveBtnOf(w).dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await waitVersion(w, 2);
  ok(dom.state.lastPut?.body.value.preset === 'shanxi', '保存写规范 preset=shanxi');
  ok(dom.state.lastPut?.body.value.rulesVersion === 1, '非法 rulesVersion 回落默认 1');
  ok(dom.state.lastPut?.parseError === null, '规范后载荷被真解析器接受');
  ok(dom.errors.length === 0, `preset 实例零异常（实测 ${dom.errors.length}）`);
}

await runMainScenario();
await runResetScenario();
await runUnknownScenario();
await runMissingAndBadShapeScenario();
await runPresetAndVersionScenario();
ok(unhandled.length === 0, `零未处理 rejection（实测 ${unhandled.length}）`);

if (failures.length) {
  console.error(`admin sx rules form probe: ${failures.length} FAILED`);
  process.exit(1);
}
console.log('admin sx rules form probe: all checks passed');
