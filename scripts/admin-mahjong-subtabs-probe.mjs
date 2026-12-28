#!/usr/bin/env node
/**
 * 麻将「玩法规则」规则卡子页签探针（2026-12-28）。
 * jsdom 加载 admin/index.html + app.js，桩 fetch/sessionStorage；覆盖：
 * 子页签条与命名、DOM 保留、校验错误自动跳转（含折叠番表/陈旧错误/SX 互斥）、
 * 还原/保存重绘保持、搜索平铺、顶层页签切换保持、登出清空。
 * 运行：node scripts/admin-mahjong-subtabs-probe.mjs（从仓库根执行）。
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../apps/client/package.json', import.meta.url));
const { JSDOM, VirtualConsole } = require('jsdom');
const ROOT = process.cwd();
const html = readFileSync(`${ROOT}/admin/index.html`, 'utf8');
const appJs = readFileSync(`${ROOT}/admin/app.js`, 'utf8');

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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms = 1500, step = 20) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (fn()) return true;
    await sleep(step);
  }
  return false;
}
const $ = (w, id) => w.document.getElementById(id);
const q = (w, sel) => w.document.querySelector(sel);
const qa = (w, sel) => [...w.document.querySelectorAll(sel)];
const clickEl = (w, node) => {
  if (!node) return false;
  node.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  return true;
};
const clickIf = (w, id) => clickEl(w, $(w, id));
const json = (status, body) => ({ status, json: async () => body });

const CARDS = {
  ddz: 'game.doudizhu.enabled',
  mahjong: 'game.mahjong.enabled',
};
const XZ = 'game.mahjong.xzdd.rules';
const HZ = 'game.mahjong.xzdd_hz.rules';
const TDH = 'game.mahjong.tdh.rules';
const SX = 'game.mahjong.sx.rules';

const TOP_RULES = {
  preset: 'chengdu',
  rulesVersion: 12,
  exchangeThreeEnabled: false,
  exchangeDirection: 'random',
  lastFourForcedHu: false,
  passHuMode: 'off',
  directGangMode: 'contract',
  gangTransfer: 'none',
  refundOnDraw: 'nonReadyAll',
  scoringPolicy: 'named',
  fanBase: 1,
  fanCap: 4,
  minFanToHu: 0,
  selfDrawMode: 'addBase',
  rootIncludesKong: true,
  huazhuMode: 'payEach',
  huazhuPayees: 'active',
  chajiaoEnabled: true,
  claimWindowMs: 15000,
  exchangeWindowMs: 15000,
  lackWindowMs: 10000,
  fanTable: { pingHu: 1 },
  additiveFanTable: { root: 1 },
  optionalFans: { duanYaoJiu: 1 },
};
const HZ_RULES = {
  ...TOP_RULES,
  preset: 'chengdu_hz',
  hz: {
    hongzhong: { discardable: true, discardHuable: false, discardMeldable: false, meldable: true, exchangeable: false },
    wildcard: { substituteLackSuit: false, allowOverFour: true, asWinningTile: true, useInClaims: false },
    fan: { effectivePatterns: true, sevenPairsWithWildcard: true, wildcardRoot: false, wildcardLongQiDui: false, goldenWaitMode: 'natural' },
    other: { tingIncludesRedDragon: true },
  },
};
const TDH_RULES = {
  preset: 'tuidaohu',
  rulesVersion: 2,
  claimWindowMs: 5000,
  tdh: {
    allowChi: false,
    allowDiscardWin: false,
    allowMultiWin: false,
    allowRobKong: true,
    refundGangOnDraw: false,
    drawWallLeft: 10,
    gangScores: { melded: 3, added: 1, concealed: 2 },
    multipliers: { selfDraw: 2, winAfterKong: 2, robbingKong: 2, shootAfterKong: 2, menQing: 2, duanYaoJiu: 2, allYaoJiu: 2, haiDi: 2 },
    fanTable: { jiHu: 1, pengPengHu: 2, qiDui: 2, hunYiSe: 2, qingYiSe: 4, haoHuaQiDui: 4, hunPeng: 4, hunYaoJiu: 6, xiaoSanYuan: 6, xiaoSiXi: 6, qingPeng: 6, qingQiDui: 6, ziYiSe: 8, qingYaoJiu: 8, daSanYuan: 8, daSiXi: 10, shiSanYao: 10 },
  },
};
const SX_RULES = {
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
    fanTable: { pingHu: 1, pengPengHu: 2, qiDui: 2, qingYiSe: 4, haoHuaQiDui: 4, yiTiaoLong: 4, qingLong: 8, ziYiSe: 8, shiSanYao: 8 },
  },
};

const SNAPSHOT = {
  [CARDS.ddz]: true,
  [CARDS.mahjong]: true,
  'game.mahjong.xzdd.enabled': true,
  'game.mahjong.xzdd.freeRoomEnabled': true,
  'game.levels.mahjong.xzdd': [{ name: '血战休闲', baseScore: 15, entryFeePercent: 0 }],
  [XZ]: TOP_RULES,
  'game.mahjong.xzdd.exchangeThreeSelectable': false,
  'game.mahjong.xzdd_hz.enabled': true,
  'game.mahjong.xzdd_hz.freeRoomEnabled': true,
  'game.levels.mahjong.xzdd_hz': [{ name: '红中血战休闲', baseScore: 15, entryFeePercent: 0 }],
  [HZ]: HZ_RULES,
  'game.mahjong.xzdd_hz.exchangeThreeSelectable': false,
  'game.mahjong.tdh.enabled': true,
  'game.mahjong.tdh.goldRoomEnabled': true,
  'game.levels.mahjong.tdh': [{ name: '推倒胡休闲', baseScore: 15, entryFeePercent: 0 }],
  [TDH]: TDH_RULES,
  'game.mahjong.sx.enabled': true,
  'game.mahjong.sx.freeRoomEnabled': true,
  'game.levels.mahjong.sx': [{ name: '山西休闲', baseScore: 15, entryFeePercent: 0 }],
  [SX]: SX_RULES,
  'site.maintenanceEnabled': false,
  'auth.registerEnabled': true,
  'ad.reliefAdpid': 'adunit-1',
};

function makeDom(initial = SNAPSHOT) {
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
  const state = { snapshot: JSON.parse(JSON.stringify(initial)), versions: {}, lastPut: null };
  window.confirm = () => true;
  window.fetch = async (url, opts = {}) => {
    const u = String(url);
    const method = (opts.method ?? 'GET').toUpperCase();
    if (u.startsWith('/api/admin/login')) {
      return json(200, { code: 0, data: { token: 't', username: 'admin', role: 'super_admin' } });
    }
    if (u.startsWith('/api/admin/config/') && method === 'PUT') {
      const key = decodeURIComponent(u.slice('/api/admin/config/'.length));
      const body = JSON.parse(opts.body);
      state.lastPut = { key, value: body?.value };
      state.snapshot[key] = body?.value;
      state.versions[key] = (state.versions[key] ?? 1) + 1;
      return json(200, { code: 0, data: { saved: true, announced: true, version: state.versions[key] } });
    }
    if (u.startsWith('/api/admin/config')) {
      const config = {};
      for (const [k, v] of Object.entries(state.snapshot)) {
        config[k] = { value: v, version: state.versions[k] ?? 1 };
      }
      return json(200, { code: 0, data: { config, version: 1 } });
    }
    if (u.startsWith('/api/admin/ad-channel')) return json(200, { code: 0, data: { keys: [] } });
    return json(200, { code: 0, data: {} });
  };
  window.sessionStorage.setItem('ftl-admin-token', 't');
  window.sessionStorage.setItem('ftl-admin-username', 'admin');
  window.sessionStorage.setItem('ftl-admin-role', 'super_admin');
  window.eval(appJs);
  return { window, state, errors };
}

const { window, state, errors } = makeDom();
const cardOf = (key) => q(window, `[data-key="${key}"]`);
const subBtns = (key) => qa(window, `[data-key="${key}"] .mj-subtab-btn`);
const subNames = (key) => subBtns(key).map((b) => [...b.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim());
const subBtn = (key, text) => subBtns(key).find((b) => b.textContent.includes(text));
const activeSub = (key) => subBtns(key).find((b) => b.classList.contains('active'))?.dataset.subtab ?? '';
const dotOf = (key, text) => subBtn(key, text)?.querySelector('.mj-subtab-err-dot');
const paneOf = (key, id) => q(window, `[data-key="${key}"] .mj-subtab-pane[data-subtab="${id}"]`);
const fieldOf = (key, path) => q(window, `[data-key="${key}"] .mj-field[data-field="${path}"]`);
const saveBtnOf = (key) => cardOf(key)?.querySelector('.struct-foot .btn.primary');
const revertBtnOf = (key) => [...(cardOf(key)?.querySelectorAll('.struct-foot .btn') ?? [])].find((b) => b.textContent === '还原');
const setInput = (node, value) => {
  node.value = value;
  node.dispatchEvent(new window.Event('input', { bubbles: true }));
};
const setSelect = (node, value) => {
  node.value = value;
  node.dispatchEvent(new window.Event('change', { bubbles: true }));
};
const setCheck = (node, value) => {
  node.checked = value;
  node.dispatchEvent(new window.Event('change', { bubbles: true }));
};
const topTab = (text) => qa(window, '#settings-rows .cfg-tabs .tab-btn').find((b) => b.textContent.trim() === text);

ok(await waitFor(() => $(window, 'nav-cfg-mahjong-xzdd-btn')?.hidden === false), '首屏渲染落定');

// ── 1. 四川：5 个子页签 + DOM 保留 ──
ok(clickIf(window, 'nav-cfg-mahjong-xzdd-btn'), '打开血战到底');
ok(await waitFor(() => cardOf(XZ) !== null), '渲染血战到底规则卡');
ok(cardOf(XZ)?.querySelector('.mj-subtab-label')?.textContent === '规则分区', '含「规则分区」标签');
ok(subNames(XZ).join('/') === '规则与流程/计分/番表/结算/时长', `四川 5 子页签命名顺序（实测 ${subNames(XZ).join('/')}）`);
ok(activeSub(XZ) === 'flow', '默认激活 规则与流程');
ok(qa(window, `[data-key="${XZ}"] .mj-subtab-pane`).length === 5 && qa(window, `[data-key="${XZ}"] .mj-group`).length === 8, '5 面板 / 8 分组常驻 DOM');
ok(
  qa(window, `[data-key="${XZ}"] .mj-subtab-pane`).filter((p) => !p.hidden).length === 1 &&
    paneOf(XZ, 'flow')?.hidden === false,
  '仅当前面板可见',
);
clickEl(window, subBtn(XZ, '计分'));
await sleep(20);
const fanCapInput = fieldOf(XZ, 'fanCap')?.querySelector('input');
ok(fanCapInput != null, '计分页含 封顶番数');
setInput(fanCapInput, '3');
clickEl(window, subBtn(XZ, '结算'));
await sleep(10);
clickEl(window, subBtn(XZ, '计分'));
await sleep(10);
ok(fieldOf(XZ, 'fanCap')?.querySelector('input') === fanCapInput && fanCapInput.value === '3', '切子页签保留 DOM 与未保存值');

// ── 2. 校验错误自动跳转 + 红点 ──
clickEl(window, subBtn(XZ, '规则与流程'));
await sleep(10);
setInput(fanCapInput, '99');
state.lastPut = null;
clickEl(window, saveBtnOf(XZ));
await sleep(40);
ok(activeSub(XZ) === 'scoring', `越界自动跳「计分」（实测 ${activeSub(XZ)}）`);
ok((fieldOf(XZ, 'fanCap')?.querySelector('.mj-field-err')?.textContent ?? '').includes('须为'), '字段行内红字');
ok(dotOf(XZ, '计分')?.hidden === false && dotOf(XZ, '结算')?.hidden === true, '出错页签红点显示、其它隐藏');
ok(state.lastPut === null, '本地校验拦截不发 PUT');
setInput(fanCapInput, '4');
await sleep(10);
ok(dotOf(XZ, '计分')?.hidden === true, '改正后红点消失');

// ── 3. 折叠番表自动展开 ──
clickEl(window, subBtn(XZ, '番表'));
await sleep(10);
const fanRow = q(window, `[data-key="${XZ}"] .mj-fan-row[data-field="fanTable.pingHu"]`);
const fanInput = fanRow?.querySelector('input');
ok(fanInput != null, '番表页含 平胡 行');
setInput(fanInput, '99');
state.lastPut = null;
clickEl(window, saveBtnOf(XZ));
await sleep(40);
ok(activeSub(XZ) === 'fanTables', `番表越界自动跳「番表」（实测 ${activeSub(XZ)}）`);
ok(cardOf(XZ)?.querySelector('.mj-fan-group[data-group="namedFan"]')?.open === true, '番表 details 自动展开');
ok((fanRow?.querySelector('.mj-field-err')?.textContent ?? '').includes('须为'), '番表行内红字');
ok(state.lastPut === null, '番表校验拦截不发 PUT');
setInput(fanInput, '1');
await sleep(10);

// ── 4. 还原 / 保存重绘保持子页签 ──
clickEl(window, subBtn(XZ, '计分'));
await sleep(10);
setInput(fieldOf(XZ, 'fanCap')?.querySelector('input'), '5');
const beforeRevertNode = fieldOf(XZ, 'fanCap')?.querySelector('input');
clickEl(window, revertBtnOf(XZ));
await sleep(30);
const afterRevertNode = fieldOf(XZ, 'fanCap')?.querySelector('input');
ok(
  activeSub(XZ) === 'scoring' && afterRevertNode !== beforeRevertNode && !cardOf(XZ)?.classList.contains('dirty'),
  '还原重绘后保持「计分」子页签且确实重绘/清 dirty',
);
ok(
  qa(window, `[data-key="${XZ}"] .mj-field-err`).every((p) => p.textContent === ''),
  '还原后无残留错误',
);
setInput(afterRevertNode, '3');
state.lastPut = null;
clickEl(window, saveBtnOf(XZ));
ok(await waitFor(() => state.lastPut?.key === XZ), '保存 PUT 规则键');
await sleep(80);
const afterSaveNode = fieldOf(XZ, 'fanCap')?.querySelector('input');
ok(
  activeSub(XZ) === 'scoring' && afterSaveNode !== afterRevertNode && afterSaveNode != null,
  '保存重绘后保持「计分」子页签且确实重绘',
);

// ── 5. 顶层页签切换保持子页签与 DOM ──
const fc3 = fieldOf(XZ, 'fanCap')?.querySelector('input');
clickEl(window, topTab('场次开关'));
await sleep(10);
clickEl(window, topTab('玩法规则'));
await sleep(10);
ok(activeSub(XZ) === 'scoring' && fieldOf(XZ, 'fanCap')?.querySelector('input') === fc3, '切顶层页签后子页签与 DOM 保持');

// ── 6. 搜索态规则卡平铺（无子页签条、命中字段可见） ──
const search = $(window, 'settings-search');
search.value = '封顶';
search.dispatchEvent(new window.Event('input', { bubbles: true }));
await sleep(60);
ok(cardOf(XZ) !== null, '搜索结果渲染血战到底规则卡');
ok(q(window, '#settings-rows .mj-subtab-nav') === null, '搜索态无子页签条');
ok(qa(window, `[data-key="${XZ}"] .mj-subtab-pane`).length === 0, '搜索态无子页签面板');
ok(qa(window, `[data-key="${XZ}"] .mj-group`).length === 8, '搜索态 8 分组平铺');
ok(fieldOf(XZ, 'fanCap')?.querySelector('input') != null, '搜索命中字段（封顶番数）平铺可见');
search.value = '';
search.dispatchEvent(new window.Event('input', { bubbles: true }));
await sleep(60);

// ── 7. 红中：6 子页签 / 12 分组 / 陈旧错误不误导 ──
ok(clickIf(window, 'nav-cfg-mahjong-xzdd_hz-btn'), '打开红中血战到底');
ok(await waitFor(() => cardOf(HZ) !== null), '渲染红中血战规则卡');
ok(subNames(HZ).join('/') === '红中与癞子/规则与流程/计分/番型与番表/结算/时长', `红中 6 子页签（实测 ${subNames(HZ).join('/')}）`);
ok(qa(window, `[data-key="${HZ}"] .mj-group`).length === 12, '红中 12 分组常驻 DOM');
setCheck(fieldOf(HZ, 'hz.hongzhong.meldable').querySelector('input'), true);
setCheck(fieldOf(HZ, 'hz.hongzhong.discardable').querySelector('input'), true);
setCheck(fieldOf(HZ, 'hz.hongzhong.discardMeldable').querySelector('input'), true);
setCheck(fieldOf(HZ, 'hz.hongzhong.discardable').querySelector('input'), false);
state.lastPut = null;
clickEl(window, saveBtnOf(HZ));
await sleep(40);
ok(
  state.lastPut === null &&
    (fieldOf(HZ, 'hz.hongzhong.discardMeldable')?.querySelector('.mj-field-err')?.textContent ?? '').includes('红中可打出'),
  '红中依赖错误拦截且写行内红字',
);
clickEl(window, subBtn(HZ, '计分'));
await sleep(10);
const hzFanCap = fieldOf(HZ, 'fanCap')?.querySelector('input');
setInput(hzFanCap, '99');
state.lastPut = null;
clickEl(window, saveBtnOf(HZ));
await sleep(40);
ok(activeSub(HZ) === 'scoring', `陈旧错误不误导：落本次抛错的计分页签（实测 ${activeSub(HZ)}）`);
ok(
  (fieldOf(HZ, 'hz.hongzhong.discardMeldable')?.querySelector('.mj-field-err')?.textContent ?? '') === '',
  '读前清空陈旧错误',
);
ok(state.lastPut === null, '拦截不发 PUT');

// ── 8. 推倒胡：4 子页签 / 错误跳转 ──
ok(clickIf(window, 'nav-cfg-mahjong-tdh-btn'), '打开广东推倒胡');
ok(await waitFor(() => cardOf(TDH) !== null), '渲染推倒胡规则卡');
ok(subNames(TDH).join('/') === '动作与胡牌/流局与时长/计分/鬼牌与买马/二人场覆盖/牌型倍数表', `推倒胡 6 子页签（实测 ${subNames(TDH).join('/')}）`);
const tdhClaim = fieldOf(TDH, 'claimWindowMs')?.querySelector('input');
setInput(tdhClaim, '');
state.lastPut = null;
clickEl(window, saveBtnOf(TDH));
await sleep(40);
ok(activeSub(TDH) === 'pacing', `推倒胡错误自动跳「流局与时长」（实测 ${activeSub(TDH)}）`);
ok(dotOf(TDH, '流局与时长')?.hidden === false, '推倒胡出错页签红点');
ok(state.lastPut === null, '推倒胡本地校验拦截');
setInput(tdhClaim, '5000');
clickEl(window, subBtn(TDH, '牌型倍数表'));
await sleep(10);
const tdhFanInput = cardOf(TDH)?.querySelector('.mj-fan-row[data-field="tdh.fanTable.jiHu"] input');
setInput(tdhFanInput, '');
state.lastPut = null;
clickEl(window, saveBtnOf(TDH));
await sleep(40);
ok(activeSub(TDH) === 'fanTables', `推倒胡番表错误跳「牌型倍数表」（实测 ${activeSub(TDH)}）`);
ok(cardOf(TDH)?.querySelector('.mj-fan-group[data-group="fanTable"]')?.open === true, '推倒胡降级番表 details 自动展开');
ok((tdhFanInput?.closest('.mj-fan-row')?.querySelector('.mj-field-err')?.textContent ?? '').includes('不能为空'), '推倒胡番表行内红字');
ok(state.lastPut === null, '推倒胡番表校验拦截不发 PUT');

// ── 9. 山西：4 子页签 / 计分字段归属 / 互斥错误实时清除 ──
ok(clickIf(window, 'nav-cfg-mahjong-sx-btn'), '打开山西麻将');
ok(await waitFor(() => cardOf(SX) !== null), '渲染山西规则卡');
ok(subNames(SX).join('/') === '玩法模式与开关/流局与时长/计分/牌型倍数表', `山西 4 子页签（实测 ${subNames(SX).join('/')}）`);
clickEl(window, subBtn(SX, '计分'));
await sleep(10);
const sxScoringPane = paneOf(SX, 'scoring');
ok(
  sxScoringPane?.querySelector('.mj-field[data-field="sx.scoringMode"]') != null &&
    sxScoringPane?.querySelector('.mj-field[data-field="sx.dealerMultiplier"]') != null,
  '计分模式/庄闲倍率位于计分页签',
);
const bpSelect = fieldOf(SX, 'sx.baopaiMode')?.querySelector('select');
setSelect(bpSelect, 'notReadyPaysAll');
state.lastPut = null;
clickEl(window, saveBtnOf(SX));
await sleep(40);
ok(activeSub(SX) === 'modes', `SX 互斥错误自动跳「玩法模式与开关」（实测 ${activeSub(SX)}）`);
ok(dotOf(SX, '玩法模式与开关')?.hidden === false, 'SX 出错页签红点');
ok(state.lastPut === null, 'SX 互斥拦截不发 PUT');
const tingSelect = fieldOf(SX, 'sx.tingMode')?.querySelector('select');
setSelect(tingSelect, 'required');
await sleep(20);
ok((fieldOf(SX, 'sx.baopaiMode')?.querySelector('.mj-field-err')?.textContent ?? '') === '', 'SX 修复互斥后错误文案清除');
ok(dotOf(SX, '玩法模式与开关')?.hidden === true, 'SX 修复互斥后红点消失');

// ── 10. 登出清空子页签状态（重登后首次进入规则卡回默认首个页签） ──
ok(clickIf(window, 'logout-btn'), '登出按钮可点');
await sleep(40);
$(window, 'login-username').value = 'admin';
$(window, 'password').value = 'pw';
$(window, 'login-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
await sleep(100);
ok(await waitFor(() => $(window, 'nav-cfg-mahjong-xzdd-btn')?.hidden === false), '重登后左树可见');
clickIf(window, 'nav-cfg-mahjong-xzdd-btn');
ok(await waitFor(() => cardOf(XZ) !== null), '重登后渲染血战规则卡');
ok(activeSub(XZ) === 'flow', `登出清空子页签状态：重登回默认页签（实测 ${activeSub(XZ)}）`);

ok(errors.length === 0, `零运行时异常（实测 ${errors.length}${errors[0] ? ` / ${errors[0]}` : ''}）`);
ok(unhandled.length === 0, `零未处理 rejection（实测 ${unhandled.length}）`);

if (failures.length) {
  console.log(`\nadmin mahjong subtabs probe: ${failures.length} FAILED`);
  process.exit(1);
}
console.log('\nadmin mahjong subtabs probe: all checks passed');
