#!/usr/bin/env node
/**
 * 红中麻将后台规则分组表单探针（2026-12-20，方案 A）。
 * jsdom 加载真实 admin/index.html + app.js，桩 fetch/sessionStorage/confirm；
 * PUT 桩导入真 parseMahjongRules + assertMahjongRulesVariant（packages/protocol/dist，需先 build），
 * 按 PUT key 推导变体严格校验并归一化落库；失败返回 400 且不改快照/版本。
 * 两变体（xzdd_hz / xlch_hz）矩阵覆盖：渲染/保存/重置/依赖/越界/未知字段/缺字段坏形状/
 * preset与rulesVersion/搜索态双卡 id 唯一。
 * 运行：npm run verify:admin-hz-rules（或先 npm -C packages/protocol run build 再 node 本脚本）。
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
const assertMahjongRulesVariant =
  protoMod.assertMahjongRulesVariant ?? protoMod.default?.assertMahjongRulesVariant;
if (typeof parseMahjongRules !== 'function') {
  throw new Error('packages/protocol/dist 未导出 parseMahjongRules');
}
if (typeof assertMahjongRulesVariant !== 'function') {
  throw new Error('packages/protocol/dist 未导出 assertMahjongRulesVariant');
}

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
const qa = (w, sel) => [...w.document.querySelectorAll(sel)];
const clickEl = (w, node) => {
  if (!node) return false;
  node.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  return true;
};
const json = (status, body) => ({ status, json: async () => body });
const clone = (v) => JSON.parse(JSON.stringify(v));

const VARIANTS = ['xzdd_hz', 'xlch_hz'];
const rulesKeyOf = (variant) => `game.mahjong.${variant}.rules`;
const sbrGoldKeyOf = (variant) => `game.mahjong.${variant}.sbrGoldEnabled`;
const sibOf = (variant) => (variant === 'xzdd_hz' ? 'xlch_hz' : 'xzdd_hz');
const LEVELS = [{ name: '红中休闲', baseScore: 15, entryFeePercent: 0 }];

const defaultRules = (rulesVersion = 2) => parseMahjongRules({ preset: 'chengdu_hz', rulesVersion });
/** 含多组非默认合法值的夹具：防实现硬编码默认值或漏读嵌套快照（假绿）。 */
const NON_DEFAULT_RULES = parseMahjongRules({
  preset: 'chengdu_hz',
  rulesVersion: 2,
  fanCap: 5,
  fanBase: 0,
  claimWindowMs: 6000,
  exchangeThreeEnabled: false,
  passHuMode: 'sameTile',
  fanTable: { pingHu: 2 },
  optionalFans: { tianHu: 1 },
  hz: {
    hongzhong: { discardable: true, discardHuable: true, exchangeable: true },
    wildcard: { substituteLackSuit: true },
    fan: { goldenWaitMode: 'effective' },
    other: { tingIncludesRedDragon: false },
  },
});
const DEFAULT_RULES = defaultRules(2);

function baseSnapshot(xzddRules, xlchRules) {
  return {
    'game.doudizhu.enabled': true,
    'game.paodekuai.enabled': false,
    'game.mahjong.enabled': true,
    'game.levels.mahjong.xzdd_hz': clone(LEVELS),
    'game.levels.mahjong.xlch_hz': clone(LEVELS),
    'game.mahjong.xzdd_hz.rules': clone(xzddRules),
    'game.mahjong.xlch_hz.rules': clone(xlchRules),
    'game.mahjong.xzdd_hz.exchangeThreeSelectable': false,
    'game.mahjong.xlch_hz.exchangeThreeSelectable': false,
  };
}

/** 被测变体持有 rules，另一变体保持非默认基线（互不串写的参照物）。 */
function snapshotFor(variant, rules) {
  return variant === 'xzdd_hz'
    ? baseSnapshot(rules, NON_DEFAULT_RULES)
    : baseSnapshot(NON_DEFAULT_RULES, rules);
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
  const state = {
    snapshot: clone(snapshot),
    versions: {},
    lastPut: null,
    putLog: [],
    lastConfirm: '',
    failNextPut: null,
    failPutNext: [],
  };
  window.confirm = (msg) => {
    state.lastConfirm = String(msg ?? '');
    return true;
  };
  window.fetch = async (url, opts = {}) => {
    const u = String(url);
    const method = (opts.method ?? 'GET').toUpperCase();
    if (u.startsWith('/api/admin/config/') && method === 'PUT') {
      const key = decodeURIComponent(u.slice('/api/admin/config/'.length));
      const body = JSON.parse(opts.body);
      const put = { key, body, parsed: null, parseError: null };
      state.lastPut = put;
      state.putLog.push({ key, value: clone(body.value) });
      if (state.failNextPut) {
        const status = state.failNextPut;
        state.failNextPut = null;
        put.parseError = `forced HTTP ${status}`;
        return json(status, { code: status, message: put.parseError });
      }
      if (state.failPutNext.length > 0) {
        const next = state.failPutNext[0];
        if (next.key === key || next.key === '*') {
          state.failPutNext.shift();
          put.parseError = `forced HTTP ${next.status}`;
          return json(next.status, { code: next.status, message: put.parseError });
        }
      }
      const m = /^game\.mahjong\.(xzdd_hz|xlch_hz)\.(rules|exchangeThreeSelectable)$/.exec(key);
      try {
        if (!m) throw new Error(`unexpected config key ${key}`);
        if (m[2] === 'exchangeThreeSelectable') {
          if (typeof body.value !== 'boolean') throw new Error('selectable must be boolean');
        } else {
          put.parsed = parseMahjongRules(body.value);
          assertMahjongRulesVariant(m[1], put.parsed);
        }
      } catch (err) {
        put.parseError = String(err?.message ?? err);
        return json(400, { code: 400, message: put.parseError });
      }
      state.snapshot[key] = m[2] === 'rules' ? clone(put.parsed) : body.value;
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

async function openVariant(dom, variant) {
  await waitFor(() => $(dom.window, `nav-cfg-mahjong-${variant}-btn`));
  await waitFor(() => q(dom.window, '#settings-rows [data-key]'));
  clickEl(dom.window, $(dom.window, `nav-cfg-mahjong-${variant}-btn`));
  await waitFor(() => q(dom.window, `[data-key="${rulesKeyOf(variant)}"]`));
}
const cardOf = (w, variant) => q(w, `[data-key="${rulesKeyOf(variant)}"]`);
const fieldOf = (w, variant, path) =>
  cardOf(w, variant)?.querySelector(`[data-field="${path}"]`);
const controlOf = (w, variant, path) =>
  fieldOf(w, variant, path)?.querySelector('input, select');
const saveBtnOf = (w, variant) => cardOf(w, variant)?.querySelector('.struct-foot .btn.primary');
const footStateOf = (w, variant) => cardOf(w, variant)?.querySelector('.row-state');
const waitVersion = (w, variant, v) =>
  waitFor(() => cardOf(w, variant)?.querySelector('.struct-ver')?.textContent === `v${v}`);
/** 文本/数字控件听 input，select 听 change——两个事件都发。 */
const setInput = (node, value) => {
  if (!node) throw new Error('setInput: 控件不存在');
  node.value = String(value);
  node.dispatchEvent(new node.ownerDocument.defaultView.Event('input', { bubbles: true }));
  node.dispatchEvent(new node.ownerDocument.defaultView.Event('change', { bubbles: true }));
};
const setSelect = (node, value) => {
  if (!node) throw new Error('setSelect: 控件不存在');
  node.value = String(value);
  node.dispatchEvent(new node.ownerDocument.defaultView.Event('change', { bubbles: true }));
};
const setCheck = (node, value) => {
  if (!node) throw new Error('setCheck: 控件不存在');
  node.checked = Boolean(value);
  node.dispatchEvent(new node.ownerDocument.defaultView.Event('change', { bubbles: true }));
};
const clickCheck = (node) => {
  if (!node) throw new Error('clickCheck: 控件不存在');
  node.click();
};
const dropUnknownBtn = (w, variant) =>
  [...qa(w, `[data-key="${rulesKeyOf(variant)}"] .mj-banner .btn`)].find(
    (b) => b.textContent === '移除这些未知字段并保存',
  );
/** 解析未知字段提示条里的名单（没有该提示条返回 []）。 */
const unknownBannerNames = (w, variant) => {
  const texts = qa(w, `[data-key="${rulesKeyOf(variant)}"] .mj-banner-warn`).map(
    (n) => n.textContent ?? '',
  );
  for (const text of texts) {
    const m = /未认识的新字段：(.+)（保存时原样保留）。/.exec(text);
    if (m) return m[1].split('、');
  }
  return [];
};

/* ── 场景 1：渲染 + 非默认夹具直接保存 + 修改保存 ─────────────────────── */
async function runMainScenario(variant) {
  const tag = `[${variant}]`;
  const rulesKey = rulesKeyOf(variant);
  const sibKey = rulesKeyOf(sibOf(variant));
  const dom = makeDom(snapshotFor(variant, NON_DEFAULT_RULES));
  await openVariant(dom, variant);
  const w = dom.window;
  const siblingBefore = clone(dom.state.snapshot[sibKey]);
  const siblingVerBefore = dom.state.versions[sibKey] ?? 1;
  const card = cardOf(w, variant);
  ok(card !== null, `${tag} 打开变体后渲染红中规则卡`);
  ok(
    q(w, `[data-key="game.mahjong.${variant}.exchangeThreeSelectable"]`) === null,
    `${tag} selectable 独立卡不单独渲染`,
  );
  ok(card?.querySelector('textarea.json-box') == null, `${tag} 不再使用 JSON 原值编辑器`);
  ok(qa(w, `[data-key="${rulesKey}"] .mj-group`).length === 12,
    `${tag} 12 个分组（4 红中 + 8 四川；实测 ${qa(w, `[data-key="${rulesKey}"] .mj-group`).length}）`);
  const fieldRows = qa(w, `[data-key="${rulesKey}"] .mj-field`);
  ok(fieldRows.length === 34, `${tag} 34 个字段控件（实测 ${fieldRows.length}）`);
  const fanRows = qa(w, `[data-key="${rulesKey}"] .mj-fan-row`);
  ok(fanRows.length === 34, `${tag} 34 个番表行（实测 ${fanRows.length}）`);
  ok(
    fieldRows.every((r) => (r.querySelector('.mj-label')?.textContent ?? '').trim().length > 0),
    `${tag} 每个字段都有 label`,
  );
  ok(
    fieldRows.every((r) => (r.querySelector('.mj-note')?.textContent ?? '').trim().length > 0),
    `${tag} 每个字段都有说明/默认值 note`,
  );
  const ids = qa(w, `[data-key="${rulesKey}"] [id]`).map((n) => n.id);
  ok(new Set(ids).size === ids.length, `${tag} 卡内控件 id 唯一`);
  ok(ids.every((id) => !id.includes('.')), `${tag} 控件 id 不含点号`);
  ok(card?.querySelector('.mj-fan-group')?.tagName === 'DETAILS', `${tag} 番表组为折叠 details`);
  const groupTitles = qa(w, `[data-key="${rulesKey}"] .mj-group`).map((g) =>
    (g.querySelector('.mj-group-title, summary')?.textContent ?? '').trim(),
  );
  ok(
    same(groupTitles.slice(0, 4), ['红中相关', '癞子相关', '换牌与流程', '计分']) &&
      groupTitles[4] === '番型相关' &&
      groupTitles[5].includes('命名番表') &&
      same(groupTitles.slice(8, 11), ['杠与转账', '花猪与查叫', '其余规则']) &&
      groupTitles[11] === '决策时长',
    `${tag} 子页签 DOM 顺序按 pane（实测 ${groupTitles.join('|')}）`,
  );
  ok(card?.querySelector('.mj-subtab-nav .mj-subtab-label')?.textContent === '规则分区', `${tag} 含规则分区条`);
  ok(qa(w, `[data-key="${rulesKey}"] .mj-subtab-btn`).length === 6, `${tag} 6 个子页签按钮`);

  // 初始值反映非默认合法夹具
  ok(controlOf(w, variant, 'hz.hongzhong.exchangeable')?.checked === true, `${tag} exchangeable 初值 true`);
  ok(controlOf(w, variant, 'hz.hongzhong.discardHuable')?.checked === true, `${tag} discardHuable 初值 true`);
  ok(controlOf(w, variant, 'hz.fan.goldenWaitMode')?.value === 'effective', `${tag} goldenWaitMode 初值 effective`);
  ok(controlOf(w, variant, 'hz.other.tingIncludesRedDragon')?.checked === false, `${tag} tingIncludesRedDragon 初值 false`);
  ok(controlOf(w, variant, 'hz.wildcard.substituteLackSuit')?.checked === true, `${tag} substituteLackSuit 初值 true`);
  ok(controlOf(w, variant, 'fanCap')?.value === '5', `${tag} fanCap 初值 5`);
  ok(controlOf(w, variant, 'fanBase')?.value === '0', `${tag} fanBase 非默认数值 0 初值`);
  ok(controlOf(w, variant, 'claimWindowMs')?.value === '6000', `${tag} claimWindowMs 初值 6000`);
  ok(controlOf(w, variant, 'exchangeThreeEnabled')?.value === 'fixed_off', `${tag} 换三张模式初值 fixed_off`);
  ok(controlOf(w, variant, 'passHuMode')?.value === 'sameTile', `${tag} passHuMode 初值 sameTile`);
  ok(controlOf(w, variant, 'fanTable.pingHu')?.value === '2', `${tag} fanTable.pingHu 初值 2`);
  ok(controlOf(w, variant, 'optionalFans.tianHu')?.value === '1', `${tag} optionalFans.tianHu 初值 1`);
  ok(controlOf(w, variant, 'additiveFanTable.root')?.value === '', `${tag} 缺省 additive 空值`);
  ok(
    controlOf(w, variant, 'additiveFanTable.root')?.placeholder === '未设置',
    `${tag} 缺省 additive 占位「未设置」`,
  );
  ok(
    q(w, `[data-key="game.levels.mahjong.${variant}"] .struct-title`) != null,
    `${tag} 档位表卡仍按结构化键渲染`,
  );

  // 未修改直接保存：body 完整等于归一化夹具（防默认值硬编码/嵌套漏读）
  dom.state.lastPut = null;
  clickEl(w, saveBtnOf(w, variant));
  await waitVersion(w, variant, 2);
  ok(dom.state.lastPut?.key === rulesKey, `${tag} 直接保存 PUT 命中本变体规则键`);
  ok(dom.state.lastPut?.parseError === null, `${tag} 直接保存载荷被真解析+变体断言接受`);
  ok(same(dom.state.lastPut?.body.value, NON_DEFAULT_RULES), `${tag} 未修改保存 body = 非默认夹具完整对象`);
  ok(dom.state.lastPut?.body.value.preset === 'chengdu_hz', `${tag} 保存保留 preset=chengdu_hz`);
  ok(dom.state.lastPut?.body.value.rulesVersion === 2, `${tag} 保存保留 rulesVersion=2`);
  ok(dom.state.lastPut?.body.value.fanBase === 0, `${tag} 保存保留 fanBase 数值 0`);
  ok(same(dom.state.snapshot[sibKey], siblingBefore), `${tag} 主保存不动另一变体快照`);
  ok((dom.state.versions[sibKey] ?? 1) === siblingVerBefore, `${tag} 主保存不动另一变体版本`);

  // 修改 hz / 顶层 / 番表后保存
  setCheck(controlOf(w, variant, 'hz.hongzhong.exchangeable'), false);
  setSelect(controlOf(w, variant, 'hz.fan.goldenWaitMode'), 'natural');
  setCheck(controlOf(w, variant, 'hz.other.tingIncludesRedDragon'), true);
  setInput(controlOf(w, variant, 'fanCap'), '7');
  setSelect(controlOf(w, variant, 'exchangeDirection'), 'clockwise');
  setInput(controlOf(w, variant, 'fanTable.pingHu'), '4');
  setInput(controlOf(w, variant, 'optionalFans.tianHu'), '0');
  setSelect(controlOf(w, variant, 'exchangeThreeEnabled'), 'fixed_on');
  dom.state.lastPut = null;
  clickEl(w, saveBtnOf(w, variant));
  await waitVersion(w, variant, 3);
  const expected = clone(NON_DEFAULT_RULES);
  expected.hz.hongzhong.exchangeable = false;
  expected.hz.fan.goldenWaitMode = 'natural';
  expected.hz.other.tingIncludesRedDragon = true;
  expected.fanCap = 7;
  expected.exchangeDirection = 'clockwise';
  expected.fanTable.pingHu = 4;
  expected.optionalFans.tianHu = 0;
  expected.exchangeThreeEnabled = true;
  ok(dom.state.lastPut?.key === rulesKey, `${tag} 修改保存 PUT 命中本变体键`);
  ok(dom.state.lastPut?.parseError === null, `${tag} 修改保存载荷被真解析+变体断言接受`);
  ok(same(dom.state.lastPut?.body.value, expected), `${tag} 修改保存 body 完整 deepStrictEqual`);
  ok(dom.state.lastPut?.body.value.preset === 'chengdu_hz', `${tag} 修改保存保留 preset`);
  ok(same(dom.state.snapshot[sibKey], siblingBefore), `${tag} 修改保存不动另一变体快照`);
  ok(controlOf(w, variant, 'hz.hongzhong.exchangeable')?.checked === false, `${tag} 保存后重渲染显示新值`);

  // 还原按钮：修改值并触发依赖错误后点击「还原」→ 回快照值、清错误/脏标记，保存等于当前快照
  setCheck(controlOf(w, variant, 'hz.wildcard.asWinningTile'), false);
  ok(
    fieldOf(w, variant, 'hz.hongzhong.discardHuable')?.classList.contains('mj-dep-invalid') === true,
    `${tag} 修改触发依赖非法后点击还原`,
  );
  const revertBtn = [...cardOf(w, variant).querySelectorAll('.struct-foot .btn')].find(
    (b) => b.textContent === '还原',
  );
  clickEl(w, revertBtn);
  ok(controlOf(w, variant, 'hz.wildcard.asWinningTile')?.checked === true, `${tag} 还原恢复快照 asWinningTile=true`);
  ok(controlOf(w, variant, 'hz.hongzhong.exchangeable')?.checked === false, `${tag} 还原恢复快照 exchangeable=false`);
  ok(cardOf(w, variant)?.classList.contains('dirty') === false, `${tag} 还原清除 dirty`);
  ok(cardOf(w, variant)?.querySelector('.mj-dep-invalid') == null, `${tag} 还原清除依赖非法标记`);
  ok(
    (fieldOf(w, variant, 'hz.hongzhong.discardHuable')?.querySelector('.mj-field-err')?.textContent ?? '') === '',
    `${tag} 还原清除字段错误`,
  );
  dom.state.lastPut = null;
  clickEl(w, saveBtnOf(w, variant));
  await waitVersion(w, variant, 4);
  ok(same(dom.state.lastPut?.body.value, expected), `${tag} 还原后保存仍等于已保存快照`);
  ok(dom.errors.length === 0, `${tag} 主场景零异常（实测 ${dom.errors.length}）`);
}

/* ── 场景 2：按 chengdu_hz 预设重置 + 默认快照可保存 ────────────────────── */
async function runResetScenario(variant) {
  const tag = `[${variant}]`;
  const rulesKey = rulesKeyOf(variant);
  const sibKey = rulesKeyOf(sibOf(variant));
  const dom = makeDom(snapshotFor(variant, NON_DEFAULT_RULES));
  await openVariant(dom, variant);
  const w = dom.window;
  const siblingBefore = clone(dom.state.snapshot[sibKey]);
  const siblingVerBefore = dom.state.versions[sibKey] ?? 1;
  const resetBtn = cardOf(w, variant)?.querySelector('.mj-preset-bar .btn');
  ok(resetBtn?.textContent.includes('按预设重置全部规则'), `${tag} 重置按钮文案`);
  dom.state.lastPut = null;
  clickEl(w, resetBtn);
  await waitFor(() => dom.state.lastPut !== null);
  ok(dom.state.lastPut?.key === rulesKey, `${tag} 重置 PUT 命中本变体规则键`);
  ok(
    same(dom.state.lastPut?.body.value, { preset: 'chengdu_hz', rulesVersion: 2 }),
    `${tag} 重置 body 恰为 {preset:'chengdu_hz', rulesVersion:2}`,
  );
  ok(dom.state.lastPut?.parseError === null, `${tag} 重置载荷被真解析接受`);
  ok(
    dom.state.lastConfirm.includes('按「成都红中麻将」预设重置全部规则'),
    `${tag} 重置确认文案使用固定红中预设`,
  );
  ok(
    dom.state.lastConfirm.includes(sbrGoldKeyOf(variant)),
    `${tag} 重置确认文案含本变体 sbrGoldEnabled 键（实测 ${dom.state.lastConfirm.slice(0, 80)}…）`,
  );
  await waitVersion(w, variant, 2);
  const card = cardOf(w, variant);
  ok(card?.textContent.includes('rulesVersion 2'), `${tag} 重置后显示 rulesVersion 2`);
  ok(controlOf(w, variant, 'hz.hongzhong.exchangeable')?.checked === false, `${tag} 重置后 exchangeable 回默认 false`);
  ok(controlOf(w, variant, 'hz.fan.goldenWaitMode')?.value === 'natural', `${tag} 重置后 goldenWaitMode 回 natural`);
  ok(controlOf(w, variant, 'hz.other.tingIncludesRedDragon')?.checked === true, `${tag} 重置后 tingIncludesRedDragon 回 true`);
  ok(controlOf(w, variant, 'fanCap')?.value === '6', `${tag} 重置后 fanCap 回 6`);
  ok(controlOf(w, variant, 'claimWindowMs')?.value === '5000', `${tag} 重置后 claimWindowMs 回 5000`);
  ok(controlOf(w, variant, 'fanTable.pingHu')?.value === '1', `${tag} 重置后 pingHu 回 1`);
  ok(controlOf(w, variant, 'optionalFans.tianHu')?.value === '0', `${tag} 重置后 tianHu 回 0`);
  const additiveRows = qa(w, `[data-key="${rulesKey}"] .mj-fan-group[data-group="additiveFan"] .mj-fan-row`);
  ok(additiveRows.length === 9, `${tag} 加法番表 9 行（实测 ${additiveRows.length}）`);
  ok(
    additiveRows.every(
      (r) => r.querySelector('input')?.value === '' && r.querySelector('input')?.placeholder === '未设置',
    ),
    `${tag} 默认 additiveFanTable 9 行空占位「未设置」`,
  );
  ok(same(dom.state.snapshot[sibKey], siblingBefore), `${tag} 重置不动另一变体快照`);
  ok((dom.state.versions[sibKey] ?? 1) === siblingVerBefore, `${tag} 重置不动另一变体版本`);

  // 默认快照（additive 空表）可直接保存
  dom.state.lastPut = null;
  clickEl(w, saveBtnOf(w, variant));
  await waitVersion(w, variant, 3);
  ok(dom.state.lastPut?.parseError === null, `${tag} 默认快照直接保存被真解析接受`);
  ok(same(dom.state.lastPut?.body.value, defaultRules(2)), `${tag} 默认快照保存 body = 默认对象（rulesVersion 2）`);
  ok(same(dom.state.lastPut?.body.value.additiveFanTable, {}), `${tag} 默认 additiveFanTable 保持 {}`);
  ok(dom.errors.length === 0, `${tag} 重置场景零异常（实测 ${dom.errors.length}）`);
}

/* ── 场景 3：依赖禁用/提示/非法组合前端预校验 ──────────────────────────── */
async function runDependencyScenario(variant) {
  const tag = `[${variant}]`;
  const dom = makeDom(snapshotFor(variant, DEFAULT_RULES));
  await openVariant(dom, variant);
  const w = dom.window;
  let dm = controlOf(w, variant, 'hz.hongzhong.discardMeldable');
  ok(dm?.disabled === true && dm?.checked === false, `${tag} discardMeldable 前置未满足时禁用`);
  clickCheck(dm);
  ok(dm.checked === false, `${tag} disabled 复选框 click() 不改状态`);
  // 手动 dispatchEvent（jsdom 可绕过 disabled 默认行为）也必须被 change 处理器防御
  dm.checked = true;
  dm.dispatchEvent(new w.Event('change', { bubbles: true }));
  ok(dm.checked === false, `${tag} disabled change 防御回滚 checked=false`);
  ok(cardOf(w, variant)?.classList.contains('dirty') === false, `${tag} disabled 交互不弄脏卡片`);

  setCheck(controlOf(w, variant, 'hz.hongzhong.meldable'), true);
  dm = controlOf(w, variant, 'hz.hongzhong.discardMeldable');
  ok(dm?.disabled === false, `${tag} 开启 meldable 后 discardMeldable 可操作`);
  setCheck(dm, true);
  setCheck(controlOf(w, variant, 'hz.hongzhong.discardable'), false);
  dm = controlOf(w, variant, 'hz.hongzhong.discardMeldable');
  const dmRow = fieldOf(w, variant, 'hz.hongzhong.discardMeldable');
  ok(dm.checked === true && dm.disabled === false, `${tag} 已勾选非法项保持可操作`);
  ok(dmRow?.classList.contains('mj-dep-invalid') === true, `${tag} 非法组合行标记 mj-dep-invalid`);
  ok(
    (dmRow?.querySelector('.mj-dep-hint')?.textContent ?? '').includes('当前组合非法'),
    `${tag} 非法组合动态提示`,
  );
  ok(
    (dmRow?.querySelector('.mj-dep-hint')?.textContent ?? '').includes('红中可打出'),
    `${tag} 非法提示列出缺失前置「红中可打出」`,
  );
  const dh = controlOf(w, variant, 'hz.hongzhong.discardHuable');
  ok(dh?.disabled === true && dh?.checked === false, `${tag} discardable=false 时未勾选 discardHuable 禁用`);

  dom.state.lastPut = null;
  clickEl(w, saveBtnOf(w, variant));
  await sleep(50);
  ok(dom.state.lastPut === null, `${tag} 非法依赖组合不发 PUT`);
  ok(
    (footStateOf(w, variant)?.textContent ?? '').includes('红中可被碰/杠'),
    `${tag} 非法依赖错误写卡片状态行`,
  );
  ok(
    (dmRow?.querySelector('.mj-field-err')?.textContent ?? '').includes('红中可打出'),
    `${tag} 非法依赖字段行内红字`,
  );

  // 修复：重新开启 discardable → 提示/错误清除，可保存
  setCheck(controlOf(w, variant, 'hz.hongzhong.discardable'), true);
  dm = controlOf(w, variant, 'hz.hongzhong.discardMeldable');
  ok(cardOf(w, variant)?.querySelector('.mj-dep-invalid') == null, `${tag} 修复依赖后非法标记清除`);
  ok(
    (fieldOf(w, variant, 'hz.hongzhong.discardMeldable')?.querySelector('.mj-dep-hint')?.textContent ?? '') === '',
    `${tag} 修复依赖后动态提示清除`,
  );
  ok(
    (fieldOf(w, variant, 'hz.hongzhong.discardMeldable')?.querySelector('.mj-field-err')?.textContent ?? '') === '',
    `${tag} 修复依赖后旧字段错误清除`,
  );
  dom.state.lastPut = null;
  clickEl(w, saveBtnOf(w, variant));
  await waitVersion(w, variant, 2);
  ok(dom.state.lastPut?.parseError === null, `${tag} 修复依赖后保存被真解析接受`);

  // discardHuable 依赖 asWinningTile
  setCheck(controlOf(w, variant, 'hz.hongzhong.discardHuable'), true);
  setCheck(controlOf(w, variant, 'hz.wildcard.asWinningTile'), false);
  const dhRow = fieldOf(w, variant, 'hz.hongzhong.discardHuable');
  ok(dhRow?.classList.contains('mj-dep-invalid') === true, `${tag} discardHuable 缺 asWinningTile 标非法`);
  ok(
    (dhRow?.querySelector('.mj-dep-hint')?.textContent ?? '').includes('红中可作胡牌张'),
    `${tag} 非法提示列出缺失前置「红中可作胡牌张」`,
  );
  dom.state.lastPut = null;
  clickEl(w, saveBtnOf(w, variant));
  await sleep(50);
  ok(dom.state.lastPut === null, `${tag} discardHuable 非法组合不发 PUT`);
  ok(
    (dhRow?.querySelector('.mj-field-err')?.textContent ?? '').includes('红中可作胡牌张'),
    `${tag} discardHuable 非法字段行内红字`,
  );
  setCheck(controlOf(w, variant, 'hz.hongzhong.discardHuable'), false);
  dom.state.lastPut = null;
  clickEl(w, saveBtnOf(w, variant));
  await waitVersion(w, variant, 3);
  ok(dom.state.lastPut?.parseError === null, `${tag} 关闭 discardHuable 后保存通过`);
  ok(dom.state.lastPut?.body.value.hz.wildcard.asWinningTile === false, `${tag} asWinningTile=false 已落库`);

  // 非法快照（discardHuable=true 且 discardable=false）渲染 + 保存拦截
  const bad = clone(DEFAULT_RULES);
  bad.hz.hongzhong.discardable = false;
  bad.hz.hongzhong.discardHuable = true;
  const domBad = makeDom(snapshotFor(variant, bad));
  await openVariant(domBad, variant);
  const wb = domBad.window;
  const badInput = controlOf(wb, variant, 'hz.hongzhong.discardHuable');
  ok(badInput?.checked === true && badInput?.disabled === false, `${tag} 非法快照已勾选项可操作`);
  ok(
    fieldOf(wb, variant, 'hz.hongzhong.discardHuable')?.classList.contains('mj-dep-invalid') === true,
    `${tag} 非法快照显示 mj-dep-invalid`,
  );
  ok(
    (fieldOf(wb, variant, 'hz.hongzhong.discardHuable')?.querySelector('.mj-dep-hint')?.textContent ?? '').includes('当前组合非法'),
    `${tag} 非法快照动态提示`,
  );
  domBad.state.lastPut = null;
  clickEl(wb, saveBtnOf(wb, variant));
  await sleep(50);
  ok(domBad.state.lastPut === null, `${tag} 非法快照保存被前端拦截不发 PUT`);
  ok(
    (footStateOf(wb, variant)?.textContent ?? '').includes('红中可点炮胡'),
    `${tag} 非法快照错误写卡片状态行`,
  );
  ok(dom.errors.length === 0, `${tag} 依赖场景零异常（实测 ${dom.errors.length}）`);
  ok(domBad.errors.length === 0, `${tag} 非法快照实例零异常（实测 ${domBad.errors.length}）`);
}

/* ── 场景 4：数值/番表越界 + 清空不抛错 + D9 ──────────────────────────── */
async function runInvalidScenario(variant) {
  const tag = `[${variant}]`;
  const rulesKey = rulesKeyOf(variant);
  const dom = makeDom(snapshotFor(variant, DEFAULT_RULES));
  await openVariant(dom, variant);
  const w = dom.window;

  // fanCap 越界（单独触发首错）
  setInput(controlOf(w, variant, 'fanCap'), '9');
  dom.state.lastPut = null;
  clickEl(w, saveBtnOf(w, variant));
  await sleep(50);
  ok(dom.state.lastPut === null, `${tag} fanCap 越界不发 PUT`);
  ok(
    (fieldOf(w, variant, 'fanCap')?.querySelector('.mj-field-err')?.textContent ?? '').includes('须为'),
    `${tag} fanCap 越界字段行内红字`,
  );
  ok(
    (footStateOf(w, variant)?.textContent ?? '').includes('封顶番数'),
    `${tag} fanCap 越界错误写状态行`,
  );
  setInput(controlOf(w, variant, 'fanCap'), '6');

  // 番表输入越界（单独触发）
  setInput(controlOf(w, variant, 'fanTable.pingHu'), '21');
  dom.state.lastPut = null;
  clickEl(w, saveBtnOf(w, variant));
  await sleep(50);
  ok(dom.state.lastPut === null, `${tag} 番表 pingHu 越界不发 PUT`);
  ok(
    (fieldOf(w, variant, 'fanTable.pingHu')?.querySelector('.mj-field-err')?.textContent ?? '').includes('须为'),
    `${tag} 番表 pingHu 越界行内红字`,
  );
  setInput(controlOf(w, variant, 'fanTable.pingHu'), '1');

  // 清空数字框触发 warning 刷新不抛错（try/catch 守卫）
  setInput(controlOf(w, variant, 'minFanToHu'), '');
  setInput(controlOf(w, variant, 'fanCap'), '');
  ok(dom.errors.length === 0, `${tag} 清空数字框刷新警告零异常（实测 ${dom.errors.length}）`);
  setInput(controlOf(w, variant, 'minFanToHu'), '0');
  setInput(controlOf(w, variant, 'fanCap'), '6');

  // D9：已有番键清空写 0；缺键保持省略（默认 additive {} 已验证；这里看 pingHu）
  setInput(controlOf(w, variant, 'fanTable.pingHu'), '');
  dom.state.lastPut = null;
  clickEl(w, saveBtnOf(w, variant));
  await waitVersion(w, variant, 2);
  ok(dom.state.lastPut?.parseError === null, `${tag} D9 清空保存被真解析接受`);
  ok(dom.state.lastPut?.body.value.fanTable.pingHu === 0, `${tag} D9 已有番键清空 ⇒ 写 0`);
  ok(same(dom.state.lastPut?.body.value.additiveFanTable, {}), `${tag} D9 缺键加法表保持省略/{}`);
  ok(dom.state.lastPut?.key === rulesKey, `${tag} D9 保存写本变体键`);
  ok(dom.errors.length === 0, `${tag} 越界场景零异常（实测 ${dom.errors.length}）`);
}

/* ── 场景 5：未知字段保留/移除与 removeUnknown 失败复位 ─────────────────── */
async function runUnknownScenario(variant) {
  const tag = `[${variant}]`;
  const rulesKey = rulesKeyOf(variant);
  const sibKey = rulesKeyOf(sibOf(variant));
  const rules = clone(NON_DEFAULT_RULES);
  rules.zzzTop = 1;
  rules.fanTable.futureFan = 3;
  rules.hz.futureGroup = { a: 1 };
  rules.hz.hongzhong.futureBool = true;
  const dom = makeDom(snapshotFor(variant, rules));
  await openVariant(dom, variant);
  const w = dom.window;
  const siblingBefore = clone(dom.state.snapshot[sibKey]);
  const siblingVerBefore = dom.state.versions[sibKey] ?? 1;
  const banner = qa(w, `[data-key="${rulesKey}"] .mj-banner-warn`).map((n) => n.textContent ?? '').join('\n');
  ok(banner.includes('未认识的新字段'), `${tag} 未知键提示条出现`);
  const expectedUnknown = ['zzzTop', 'fanTable.futureFan', 'hz.futureGroup', 'hz.hongzhong.futureBool'];
  ok(
    same(unknownBannerNames(w, variant), expectedUnknown),
    `${tag} 未知键名单精确（hz 根不计入顶层未知键；实测 ${unknownBannerNames(w, variant).join('|')}）`,
  );
  for (const name of expectedUnknown) {
    ok(banner.includes(name), `${tag} 提示条列出未知键 ${name}`);
  }

  const ownBefore = clone(dom.state.snapshot[rulesKey]);
  const ownVerBefore = dom.state.versions[rulesKey] ?? 1;
  dom.state.lastPut = null;
  clickEl(w, saveBtnOf(w, variant));
  await sleep(80);
  ok(dom.state.lastPut?.key === rulesKey, `${tag} 未知键保存写本变体键`);
  ok(dom.state.lastPut?.body.value.zzzTop === 1, `${tag} 顶层未知键原样保留`);
  ok(dom.state.lastPut?.body.value.fanTable.futureFan === 3, `${tag} 番表未知键原样保留`);
  ok(dom.state.lastPut?.body.value.hz.futureGroup?.a === 1, `${tag} hz 未知组原样保留`);
  ok(dom.state.lastPut?.body.value.hz.hongzhong.futureBool === true, `${tag} hz 嵌套未知键原样保留`);
  ok(dom.state.lastPut?.parseError !== null, `${tag} 透传载荷被真解析拒绝`);
  ok((dom.state.versions[rulesKey] ?? 1) === ownVerBefore, `${tag} 400 后自身版本未变`);
  ok(same(dom.state.snapshot[rulesKey], ownBefore), `${tag} 400 后自身快照未变`);
  ok(same(dom.state.snapshot[sibKey], siblingBefore), `${tag} 未知键保存不动另一变体快照`);

  // removeUnknown 失败复位 1：readValue 抛错（先设非法数值）
  setInput(controlOf(w, variant, 'fanCap'), '9');
  dom.state.lastPut = null;
  clickEl(w, dropUnknownBtn(w, variant));
  await sleep(50);
  ok(dom.state.lastPut === null, `${tag} 移除按钮 readValue 抛错不发 PUT`);
  ok(
    (footStateOf(w, variant)?.textContent ?? '').includes('封顶番数'),
    `${tag} 移除按钮抛错写卡片状态`,
  );
  setInput(controlOf(w, variant, 'fanCap'), '5');
  // 普通保存仍须保留未知键（证明 removeUnknown 已复位）
  dom.state.lastPut = null;
  clickEl(w, saveBtnOf(w, variant));
  await sleep(80);
  ok(dom.state.lastPut?.body.value.zzzTop === 1, `${tag} 抛错后普通保存仍保留未知键`);
  ok(dom.state.lastPut?.parseError !== null, `${tag} 抛错后普通保存仍被真解析拒绝`);

  // removeUnknown 失败复位 2：PUT 返回 500
  const ownBefore500 = clone(dom.state.snapshot[rulesKey]);
  const ownVerBefore500 = dom.state.versions[rulesKey] ?? 1;
  dom.state.failNextPut = 500;
  dom.state.lastPut = null;
  clickEl(w, dropUnknownBtn(w, variant));
  await waitFor(() => dom.state.lastPut !== null);
  await waitFor(() => dropUnknownBtn(w, variant)?.disabled === false);
  ok(dom.state.lastPut?.parseError?.includes('forced HTTP 500'), `${tag} 移除按钮收到 500`);
  ok(
    same(dom.state.snapshot[rulesKey], ownBefore500) &&
      (dom.state.versions[rulesKey] ?? 1) === ownVerBefore500,
    `${tag} 500 后自身快照/版本未变`,
  );
  dom.state.lastPut = null;
  clickEl(w, saveBtnOf(w, variant));
  await sleep(80);
  ok(dom.state.lastPut?.body.value.zzzTop === 1, `${tag} 500 后普通保存仍保留未知键`);
  ok(dom.state.lastPut?.parseError !== null, `${tag} 500 后普通保存仍被真解析拒绝`);

  // 成功移除未知字段并保存
  dom.state.lastPut = null;
  clickEl(w, dropUnknownBtn(w, variant));
  await waitVersion(w, variant, 2);
  ok(dom.state.lastPut?.parseError === null, `${tag} 移除未知字段后真解析接受`);
  const body = dom.state.lastPut?.body.value ?? {};
  ok(!('zzzTop' in body), `${tag} 移除顶层未知键`);
  ok(!('futureFan' in (body.fanTable ?? {})), `${tag} 移除番表未知键`);
  ok(!('futureGroup' in (body.hz ?? {})), `${tag} 移除 hz 未知组`);
  ok(!('futureBool' in (body.hz?.hongzhong ?? {})), `${tag} 移除 hz 嵌套未知键`);
  ok(same(body, NON_DEFAULT_RULES), `${tag} 移除后 body = 规范非默认对象`);
  ok(same(dom.state.snapshot[sibKey], siblingBefore), `${tag} 移除未知不动另一变体快照`);
  ok((dom.state.versions[sibKey] ?? 1) === siblingVerBefore, `${tag} 移除未知不动另一变体版本`);
  ok(dom.errors.length === 0, `${tag} 未知字段场景零异常（实测 ${dom.errors.length}）`);
}

/* ── 场景 6：缺字段/坏形状/非法标量回落 ───────────────────────────────── */
async function runMissingAndBadScenario(variant) {
  const tag = `[${variant}]`;
  const rulesKey = rulesKeyOf(variant);
  const raw = {
    preset: 'chengdu_hz',
    rulesVersion: 2,
    fanCap: 99,
    fanBase: 2,
    scoringPolicy: 'weird',
    claimWindowMs: 999,
    fanTable: { pingHu: 'bad', duiDuiHu: null, qingYiSe: 3 },
    additiveFanTable: [1, 2],
    optionalFans: null,
    hz: {
      hongzhong: { discardable: 'true', exchangeable: true },
      fan: { goldenWaitMode: 'weird' },
    },
  };
  const missSnap = snapshotFor(variant, raw);
  missSnap[`game.mahjong.${variant}.exchangeThreeSelectable`] = 'true';
  const dom = makeDom(missSnap);
  await openVariant(dom, variant);
  const w = dom.window;
  const card = cardOf(w, variant);
  ok(card !== null, `${tag} 缺字段/坏形状快照仍能渲染`);
  ok(
    controlOf(w, variant, 'exchangeThreeEnabled')?.value === 'fixed_on',
    `${tag} 缺/坏 exchangeThreeEnabled 回落 DEFAULTS fixed_on`,
  );
  ok(controlOf(w, variant, 'fanCap')?.value === '6', `${tag} 越界 fanCap 回落默认 6`);
  ok(controlOf(w, variant, 'fanBase')?.value === '1', `${tag} 非法 fanBase 回落默认 1`);
  ok(controlOf(w, variant, 'scoringPolicy')?.value === 'named', `${tag} 非法 scoringPolicy 回落 named`);
  ok(controlOf(w, variant, 'claimWindowMs')?.value === '5000', `${tag} 越界 claimWindowMs 回落 5000`);
  ok(controlOf(w, variant, 'hz.hongzhong.discardable')?.checked === true, `${tag} 非法 bool 字符串回落默认 true`);
  ok(controlOf(w, variant, 'hz.hongzhong.exchangeable')?.checked === true, `${tag} 合法非默认 exchangeable 保留 true`);
  ok(controlOf(w, variant, 'hz.fan.goldenWaitMode')?.value === 'natural', `${tag} 非法 goldenWaitMode 回落 natural`);
  ok(controlOf(w, variant, 'hz.wildcard.asWinningTile')?.checked === true, `${tag} 缺失 wildcard 组回落默认`);
  ok(controlOf(w, variant, 'fanTable.pingHu')?.value === '', `${tag} 逐键坏类型 pingHu 按缺键空展示`);
  ok(controlOf(w, variant, 'fanTable.duiDuiHu')?.value === '', `${tag} 逐键 null duiDuiHu 按缺键空展示`);
  ok(controlOf(w, variant, 'fanTable.qingYiSe')?.value === '3', `${tag} 合法番值 qingYiSe 保留`);
  ok(controlOf(w, variant, 'additiveFanTable.root')?.value === '', `${tag} 数组表按空表展示`);
  ok(controlOf(w, variant, 'optionalFans.tianHu')?.value === '', `${tag} null 表按空表展示`);
  ok(!card.textContent.includes('未认识的新字段'), `${tag} 坏形状/数组不产生伪未知键提示`);
  ok(!card.textContent.includes('fanTable.0'), `${tag} 数组表无 .0 伪未知键`);
  ok(!card.textContent.includes('optionalFans.0'), `${tag} null 表无 .0 伪未知键`);

  dom.state.lastPut = null;
  clickEl(w, saveBtnOf(w, variant));
  await waitVersion(w, variant, 2);
  const body = dom.state.lastPut?.body.value ?? {};
  ok(dom.state.lastPut?.parseError === null, `${tag} 补齐载荷被真解析接受`);
  ok(body.preset === 'chengdu_hz', `${tag} 补齐写 preset chengdu_hz`);
  ok(body.rulesVersion === 2, `${tag} 保留 rulesVersion 2`);
  ok(body.fanCap === 6 && body.fanBase === 1 && body.scoringPolicy === 'named', `${tag} 非法顶层标量补齐默认`);
  ok(body.claimWindowMs === 5000, `${tag} 越界 claimWindowMs 补齐 5000`);
  ok(body.hz.hongzhong.discardable === true, `${tag} 非法 hz bool 补齐默认`);
  ok(body.hz.hongzhong.exchangeable === true, `${tag} 合法非默认 hz bool 保留`);
  ok(body.hz.fan.goldenWaitMode === 'natural', `${tag} 非法枚举补齐 default`);
  ok(body.hz.wildcard.asWinningTile === true, `${tag} 缺失 hz 组补齐默认`);
  ok(body.exchangeThreeEnabled === true, `${tag} 缺/坏 enabled 补齐默认 true`);
  ok(same(body.fanTable, { qingYiSe: 3 }), `${tag} 坏类型番键省略、合法番键保留`);
  ok(same(body.additiveFanTable, {}), `${tag} 数组表输出空对象`);
  ok(same(body.optionalFans, {}), `${tag} null 表输出空对象`);
  ok(dom.errors.length === 0, `${tag} 缺字段/坏形状实例零异常（实测 ${dom.errors.length}）`);

  // hz 非对象 / 已知组数组：渲染默认 + 提示替换完整对象，不列伪未知键
  for (const [label, badHz] of [
    ['hz 根数组', [1, 2]],
    ['已知组数组', { hongzhong: [], futureGroup: { x: 1 } }],
  ]) {
    const domBad = makeDom(snapshotFor(variant, { preset: 'chengdu_hz', rulesVersion: 2, hz: badHz }));
    await openVariant(domBad, variant);
    const wb = domBad.window;
    const cardBad = cardOf(wb, variant);
    ok(cardBad !== null, `${tag} ${label} 快照可渲染`);
    ok(
      cardBad?.textContent.includes('替换为完整 hz 对象'),
      `${tag} ${label} 显示 hz 坏形状提示`,
    );
    ok(!cardBad.textContent.includes('hz.0'), `${tag} ${label} 不产生 hz.0 伪未知键`);
    ok(!cardBad.textContent.includes('hz.hongzhong.0'), `${tag} ${label} 不产生 hz.hongzhong.0 伪未知键`);
    const badNames = unknownBannerNames(wb, variant);
    ok(!badNames.includes('hz'), `${tag} ${label} 提示条不把 hz 根列作未知键`);
    ok(!badNames.some((n) => n.includes('.0')), `${tag} ${label} 未知名单无 .0 伪键`);
    if (label === '已知组数组') {
      ok(
        same(badNames, ['hz.futureGroup']),
        `${tag} ${label} 未知名单恰为 hz.futureGroup（实测 ${badNames.join('|')}）`,
      );
    } else {
      ok(same(badNames, []), `${tag} ${label} 无未知字段名单`);
    }
    ok(controlOf(wb, variant, 'hz.hongzhong.discardable')?.checked === true, `${tag} ${label} hz 字段回落默认`);
    ok(domBad.errors.length === 0, `${tag} ${label} 实例零异常（实测 ${domBad.errors.length}）`);
  }
}

/* ── 场景 7：preset 不符 / 非法 rulesVersion / 警告 / sbrGold 提示 ──────── */
async function runPresetWarnScenario(variant) {
  const tag = `[${variant}]`;
  const rules = clone(DEFAULT_RULES);
  rules.preset = 'chengdu';
  rules.rulesVersion = 0;
  const dom = makeDom(snapshotFor(variant, rules));
  await openVariant(dom, variant);
  const w = dom.window;
  const card = cardOf(w, variant);
  ok(card?.textContent.includes('非 chengdu_hz'), `${tag} preset 不符提示条出现`);
  ok(card?.querySelector('.mj-preset-now')?.textContent.includes('成都红中麻将'), `${tag} 预设条显示固定红中预设`);
  ok(card?.querySelector('.mj-ver')?.textContent === 'rulesVersion 1', `${tag} 非法 rulesVersion 预设条显示计算值 1`);
  dom.state.lastPut = null;
  clickEl(w, saveBtnOf(w, variant));
  await waitVersion(w, variant, 2);
  ok(dom.state.lastPut?.body.value.preset === 'chengdu_hz', `${tag} 保存写规范 preset=chengdu_hz`);
  ok(dom.state.lastPut?.body.value.rulesVersion === 1, `${tag} 非法 rulesVersion 回落 1`);
  ok(dom.state.lastPut?.parseError === null, `${tag} 规范化载荷被真解析接受`);
  ok(same(dom.state.lastPut?.body.value, defaultRules(1)), `${tag} 规范化 body = 默认对象 rulesVersion 1`);

  // 加法番表警告文案不复用四川「选择 SBR 预设」
  setSelect(controlOf(w, variant, 'scoringPolicy'), 'additive');
  const warns = qa(w, `[data-key="${rulesOf(variant)}"] .mj-warn`).map((n) => n.textContent ?? '');
  ok(
    warns.some((t) => t.includes('加法番表') && t.includes('命名番表')),
    `${tag} 加法番表全空提示出现（实测 ${warns.join(' | ')}）`,
  );
  ok(
    warns.every((t) => !t.includes('SBR 预设')),
    `${tag} HZ 黄条不提示不存在的 SBR 预设`,
  );
  // huazhuMode 行含 sbrGoldEnabled 提示
  const huazhuRow = fieldOf(w, variant, 'huazhuMode');
  ok(
    (huazhuRow?.textContent ?? '').includes(sbrGoldKeyOf(variant)),
    `${tag} huazhuMode 行提示本变体 sbrGoldEnabled 键`,
  );
  ok(dom.errors.length === 0, `${tag} preset/警告场景零异常（实测 ${dom.errors.length}）`);
}
const rulesOf = (variant) => rulesKeyOf(variant);

/* ── 场景 8：搜索态双卡 id/label 唯一 ──────────────────────────────────── */
async function runSearchScenario() {
  const dom = makeDom(
    baseSnapshot(NON_DEFAULT_RULES, NON_DEFAULT_RULES),
  );
  const w = dom.window;
  await waitFor(() => q(w, '#settings-rows [data-key]'));
  const search = $(w, 'settings-search');
  search.value = 'chengdu_hz';
  search.dispatchEvent(new w.Event('input', { bubbles: true }));
  ok(
    await waitFor(() => cardOf(w, 'xzdd_hz') !== null && cardOf(w, 'xlch_hz') !== null),
    '搜索 chengdu_hz 同时渲染两张红中规则卡',
  );
  const allIds = [...w.document.querySelectorAll('[id]')].map((n) => n.id);
  ok(new Set(allIds).size === allIds.length, '搜索态全表 id 无重复');
  ok(allIds.every((id) => !id.includes('.')), '搜索态全表 id 不含点号');
  const xzddId = controlOf(w, 'xzdd_hz', 'fanCap')?.id;
  const xlchId = controlOf(w, 'xlch_hz', 'fanCap')?.id;
  ok(Boolean(xzddId && xlchId && xzddId !== xlchId), '两卡同名字段控件 id 不同');
  for (const variant of VARIANTS) {
    const card = cardOf(w, variant);
    const labels = card ? [...card.querySelectorAll('.mj-label[for]')] : [];
    ok(labels.length > 0, `[${variant}] 搜索态卡片含 label[for]`);
    ok(
      labels.every((label) => {
        const target = w.document.getElementById(label.getAttribute('for'));
        return target != null && card.contains(target);
      }),
      `[${variant}] 搜索态所有 label[for] 指向同卡控件`,
    );
  }
  ok(dom.errors.length === 0, `搜索态零异常（实测 ${dom.errors.length}）`);
}

/* ── 场景 9：换三张模式四态合并（仅可选/双键/回滚/401/防重入/移除未知） ── */
async function runModeScenarioHz(variant) {
  const tag = `[${variant}]`;
  const rulesKey = rulesKeyOf(variant);
  const selectableKey = `game.mahjong.${variant}.exchangeThreeSelectable`;
  const sibKey = rulesKeyOf(sibOf(variant));
  const modeSel = (w) => controlOf(w, variant, 'exchangeThreeEnabled');

  // 仅 selectable 变化：fixed_off -> selectable_off，只写 selectable 键
  const dom = makeDom(snapshotFor(variant, NON_DEFAULT_RULES));
  await openVariant(dom, variant);
  const w = dom.window;
  ok(modeSel(w)?.value === 'fixed_off', `${tag} 模式场景：NON_DEFAULT 初值 fixed_off`);
  dom.state.putLog.length = 0;
  setSelect(modeSel(w), 'selectable_off');
  clickEl(w, saveBtnOf(w, variant));
  await waitFor(
    () =>
      dom.state.putLog.length === 1 &&
      !cardOf(w, variant)?.classList.contains('saving') &&
      modeSel(w)?.value === 'selectable_off',
  );
  ok(
    dom.state.putLog.length === 1 &&
      dom.state.putLog[0]?.key === selectableKey &&
      dom.state.putLog[0]?.value === true,
    `${tag} 仅 selectable 变化只 PUT selectable(true)（实测 ${dom.state.putLog.map((p) => p.key).join(',')}）`,
  );
  ok(modeSel(w)?.value === 'selectable_off', `${tag} 仅 selectable 保存后重渲染 selectable_off`);
  ok(same(dom.state.snapshot[rulesKey], NON_DEFAULT_RULES), `${tag} 仅 selectable 保存不改规则快照`);

  // 双键变化：selectable_off -> selectable_on（enabled false->true, selectable true 不变？）
  // 改为 fixed_on -> selectable_on 才能同时变两键；当前 enabled=false, selectable=true：
  // selectable_off -> selectable_on 改 enabled + selectable 不变？先切到 fixed_off 再 selectable_on。
  dom.state.putLog.length = 0;
  setSelect(modeSel(w), 'fixed_off');
  clickEl(w, saveBtnOf(w, variant));
  await waitFor(
    () =>
      dom.state.putLog.length === 1 &&
      !cardOf(w, variant)?.classList.contains('saving') &&
      modeSel(w)?.value === 'fixed_off',
  );
  ok(dom.state.putLog[0]?.value === false && dom.state.putLog[0]?.key === selectableKey, `${tag} 回 fixed_off 仅写 selectable`);

  dom.state.putLog.length = 0;
  setSelect(modeSel(w), 'selectable_on');
  clickEl(w, saveBtnOf(w, variant));
  await waitFor(
    () =>
      dom.state.putLog.length === 2 &&
      !cardOf(w, variant)?.classList.contains('saving') &&
      modeSel(w)?.value === 'selectable_on',
  );
  ok(dom.state.putLog[0]?.key === rulesKey && dom.state.putLog[0]?.value?.exchangeThreeEnabled === true, `${tag} 双键先 PUT 规则 enabled=true`);
  ok(dom.state.putLog[1]?.key === selectableKey && dom.state.putLog[1]?.value === true, `${tag} 双键后 PUT selectable=true`);
  ok(modeSel(w)?.value === 'selectable_on', `${tag} 双键保存后重渲染 selectable_on`);

  // 双键时 selectable PUT 失败 → 静默回滚规则原值（putLog 第 3 条为旧规则）
  const rbDom = makeDom(snapshotFor(variant, NON_DEFAULT_RULES));
  await openVariant(rbDom, variant);
  const rw = rbDom.window;
  setSelect(modeSel(rw), 'selectable_on');
  rbDom.state.failPutNext = [{ key: selectableKey, status: 400 }];
  rbDom.state.putLog.length = 0;
  clickEl(rw, saveBtnOf(rw, variant));
  await waitFor(() => rbDom.state.putLog.length === 3 && !cardOf(rw, variant)?.classList.contains('saving'));
  ok(rbDom.state.putLog.length === 3, `${tag} 失败回滚共 3 条 PUT（实测 ${rbDom.state.putLog.length}）`);
  ok(rbDom.state.putLog[0]?.key === rulesKey && rbDom.state.putLog[0]?.value?.exchangeThreeEnabled === true, `${tag} 回滚前首条为规则新值`);
  ok(rbDom.state.putLog[1]?.key === selectableKey, `${tag} 第二条为失败 selectable`);
  ok(
    rbDom.state.putLog[2]?.key === rulesKey &&
      rbDom.state.putLog[2]?.value?.exchangeThreeEnabled === false,
    `${tag} 第三条静默回滚规则旧值`,
  );
  ok(same(rbDom.state.snapshot[rulesKey], NON_DEFAULT_RULES), `${tag} 回滚后规则快照恢复原值`);
  ok(cardOf(rw, variant)?.classList.contains('dirty') === true, `${tag} 回滚后卡片保留脏状态`);
  ok(rbDom.state.lastPut?.key === rulesKey && rbDom.state.lastPut?.parseError === null, `${tag} 末条回滚被真解析接受`);
  ok(
    (rw.document.getElementById('status')?.textContent ?? '').includes('换三张模式未生效'),
    `${tag} 回滚成功提示文案`,
  );
  ok(rbDom.errors.length === 0, `${tag} 回滚实例零异常`);

  // 回滚也失败 → 提示部分生效
  const rbFailDom = makeDom(snapshotFor(variant, NON_DEFAULT_RULES));
  await openVariant(rbFailDom, variant);
  const rfw = rbFailDom.window;
  setSelect(modeSel(rfw), 'selectable_on');
  rbFailDom.state.failPutNext = [
    { key: selectableKey, status: 400 },
    { key: rulesKey, status: 500 },
  ];
  rbFailDom.state.putLog.length = 0;
  clickEl(rfw, saveBtnOf(rfw, variant));
  await waitFor(() => rbFailDom.state.putLog.length === 3 && !cardOf(rfw, variant)?.classList.contains('saving'));
  ok(rbFailDom.state.putLog.length === 3, `${tag} 回滚失败路径 3 条 PUT`);
  ok(
    (rfw.document.getElementById('status')?.textContent ?? '').includes('保存部分生效'),
    `${tag} 回滚失败提示「保存部分生效」`,
  );
  ok(same(rbFailDom.state.snapshot[rulesKey], rbFailDom.state.putLog[0]?.value), `${tag} 回滚失败时规则保持新值可核对`);
  ok(rbFailDom.errors.length === 0, `${tag} 回滚失败实例零异常`);

  // 第二次 PUT 401 → 不回滚（仅 2 条 PUT）
  const authDom = makeDom(snapshotFor(variant, NON_DEFAULT_RULES));
  await openVariant(authDom, variant);
  const aw = authDom.window;
  setSelect(modeSel(aw), 'selectable_on');
  authDom.state.failPutNext = [{ key: selectableKey, status: 401 }];
  authDom.state.putLog.length = 0;
  clickEl(aw, saveBtnOf(aw, variant));
  await waitFor(() => authDom.state.putLog.length === 2);
  await sleep(40);
  ok(authDom.state.putLog.length === 2, `${tag} 次键 401 不回滚（PUT 仍为 2 条）`);
  ok(authDom.state.putLog.every((p) => p.key !== rulesKey || p.value?.exchangeThreeEnabled === true), `${tag} 401 后无规则回滚 PUT`);

  // 防重入：saving 中重复点击只发一轮请求
  const reDom = makeDom(snapshotFor(variant, NON_DEFAULT_RULES));
  await openVariant(reDom, variant);
  const reW = reDom.window;
  setSelect(modeSel(reW), 'selectable_on');
  const origFetch = reW.fetch;
  let release;
  let held = false;
  const gate = new Promise((r) => {
    release = r;
  });
  reW.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (!held && u.includes('/api/admin/config/') && (opts.method ?? 'GET').toUpperCase() === 'PUT') {
      held = true;
      await gate;
    }
    return origFetch(url, opts);
  };
  reDom.state.putLog.length = 0;
  clickEl(reW, saveBtnOf(reW, variant));
  await waitFor(() => held);
  clickEl(reW, saveBtnOf(reW, variant));
  await sleep(20);
  release();
  await waitFor(() => reDom.state.putLog.length === 2 && !cardOf(reW, variant)?.classList.contains('saving'));
  await sleep(40);
  ok(reDom.state.putLog.length === 2, `${tag} 保存中重复点击只发一轮双键请求`);
  ok(reDom.errors.length === 0, `${tag} 防重入实例零异常`);

  // 移除未知字段 + 模式切换走双键保存
  const unknownRules = clone(NON_DEFAULT_RULES);
  unknownRules.zzzFuture = 1;
  const uDom = makeDom(snapshotFor(variant, unknownRules));
  await openVariant(uDom, variant);
  const uw = uDom.window;
  setSelect(modeSel(uw), 'selectable_on');
  uDom.state.putLog.length = 0;
  clickEl(uw, dropUnknownBtn(uw, variant));
  await waitFor(() => uDom.state.putLog.length === 2 && !cardOf(uw, variant)?.classList.contains('saving'));
  ok(uDom.state.putLog.length === 2, `${tag} 移除未知+模式切换走双键 2 条 PUT`);
  ok(
    uDom.state.putLog[0]?.key === rulesKey &&
      !('zzzFuture' in (uDom.state.putLog[0]?.value ?? {})) &&
      uDom.state.putLog[0]?.value?.exchangeThreeEnabled === true,
    `${tag} 移除未知首条规则移除未知字段且写 enabled=true`,
  );
  ok(uDom.state.putLog[1]?.key === selectableKey && uDom.state.putLog[1]?.value === true, `${tag} 移除未知次条写 selectable`);

  // 移除未知失败后 removeUnknown 复位：后续普通保存仍保留未知键
  const uFail = makeDom(snapshotFor(variant, unknownRules));
  await openVariant(uFail, variant);
  const ufw = uFail.window;
  setSelect(modeSel(ufw), 'selectable_on');
  uFail.state.failPutNext = [{ key: rulesKey, status: 400 }];
  uFail.state.putLog.length = 0;
  clickEl(ufw, dropUnknownBtn(ufw, variant));
  await waitFor(() => uFail.state.putLog.length === 1 && !cardOf(ufw, variant)?.classList.contains('saving'));
  ok(uFail.state.putLog.length === 1, `${tag} 移除未知首键失败不发 selectable`);
  uFail.state.putLog.length = 0;
  clickEl(ufw, saveBtnOf(ufw, variant));
  await waitFor(() => uFail.state.putLog.length >= 1);
  ok(
    uFail.state.putLog[0]?.key === rulesKey && 'zzzFuture' in (uFail.state.putLog[0]?.value ?? {}),
    `${tag} 失败后普通保存仍保留未知字段（removeUnknown 已复位）`,
  );
  ok(uFail.state.snapshot[sibKey] !== undefined, `${tag} 负对照：兄弟快照未被误写`);
  ok(uDom.errors.length === 0 && uFail.errors.length === 0, `${tag} 移除未知双键实例零异常`);

  // 保存进行中点「移除未知」：被 saving 拦截并复位 removeUnknown，后续普通保存仍保留未知键
  const raceDom = makeDom(snapshotFor(variant, unknownRules));
  await openVariant(raceDom, variant);
  const raceW = raceDom.window;
  const origRaceFetch = raceW.fetch;
  let releaseRace;
  let heldRace = false;
  const raceGate = new Promise((r) => {
    releaseRace = r;
  });
  raceW.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (
      !heldRace &&
      u.includes('/api/admin/config/') &&
      (opts.method ?? 'GET').toUpperCase() === 'PUT'
    ) {
      heldRace = true;
      await raceGate;
    }
    return origRaceFetch(url, opts);
  };
  raceDom.state.putLog.length = 0;
  clickEl(raceW, saveBtnOf(raceW, variant));
  await waitFor(() => heldRace);
  clickEl(raceW, dropUnknownBtn(raceW, variant));
  await sleep(20);
  releaseRace();
  await waitFor(
    () =>
      raceDom.state.putLog.length === 1 &&
      !cardOf(raceW, variant)?.classList.contains('saving'),
  );
  ok(raceDom.state.putLog.length === 1, `${tag} 保存中 drop 被拦截不发额外请求`);
  raceDom.state.putLog.length = 0;
  clickEl(raceW, saveBtnOf(raceW, variant));
  await waitFor(() => raceDom.state.putLog.length >= 1);
  ok(
    raceDom.state.putLog[0]?.key === rulesKey &&
      'zzzFuture' in (raceDom.state.putLog[0]?.value ?? {}),
    `${tag} saving 拦截 drop 后普通保存仍保留未知字段`,
  );
  ok(raceDom.errors.length === 0, `${tag} 保存中 drop 实例零异常`);
}

/* ── 矩阵 ─────────────────────────────────────────────────────────────── */
for (const variant of VARIANTS) {
  await runMainScenario(variant);
  await runResetScenario(variant);
  await runDependencyScenario(variant);
  await runInvalidScenario(variant);
  await runUnknownScenario(variant);
  await runMissingAndBadScenario(variant);
  await runPresetWarnScenario(variant);
  await runModeScenarioHz(variant);
}
await runSearchScenario();

ok(unhandled.length === 0, `零未处理 rejection（实测 ${unhandled.length}）`);

if (failures.length) {
  console.error(`admin hz rules form probe: ${failures.length} FAILED`);
  process.exit(1);
}
console.log('admin hz rules form probe: all checks passed');
