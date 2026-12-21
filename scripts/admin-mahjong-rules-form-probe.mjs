#!/usr/bin/env node
/**
 * 四川麻将规则表单探针（2026-10-29；2026-12-05 两变体平行化）。
 * jsdom 加载真实 admin/index.html + app.js，桩 fetch/sessionStorage/confirm；
 * fetch 是**有状态**的：PUT 把**原始值**写回内存快照（版本另存），GET 返回最新值——
 * 否则验证不了保存后的重渲染，且双重包裹会让表单塌缩。
 * 两变体（xzdd 血战到底 / xlch 血流成河）每组用例各跑一遍：每次 PUT 断言
 * state.lastPut.key 命中**本变体**规则键，负对照断言从不写另一变体键。
 * 运行：node scripts/admin-mahjong-rules-form-probe.mjs（仓库根）。
 */
import { deepStrictEqual } from 'node:assert';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';

const require = createRequire(new URL('../apps/client/package.json', import.meta.url));
const { JSDOM, VirtualConsole } = require('jsdom');
const ROOT = process.cwd();
const html = readFileSync(`${ROOT}/admin/index.html`, 'utf8');
const appJs = readFileSync(`${ROOT}/admin/app.js`, 'utf8');

const VARIANTS = ['xzdd', 'xlch'];
const rulesKeyOf = (variant) => `game.mahjong.${variant}.rules`;
const sibOf = (variant) => (variant === 'xzdd' ? 'xlch' : 'xzdd');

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

/** 夹具与 protocol DEFAULT_CHENGDU_RULES 同形（探针专用；计数真源 = protocol 门禁）。 */
const RULES = {
  preset: 'chengdu',
  rulesVersion: 1,
  scoringPolicy: 'named',
  fanBase: 1,
  fanCap: 6,
  fanTable: {
    pingHu: 1, duiDuiHu: 2, qingYiSe: 3, daiYaoJiu: 3, qiDui: 3, qingDui: 4,
    jiangDui: 4, longQiDui: 5, qingQiDui: 5, qingYaoJiu: 5, qingLongQiDui: 6,
    gangShangHua: 1, gangShangPao: 1, qiangGangHu: 1, jinGouDiao: 1, gen: 1, ziMo: 1,
  },
  additiveFanTable: {},
  rootIncludesKong: false,
  selfDrawMode: 'addBase',
  minFanToHu: 0,
  exchangeThreeEnabled: true,
  exchangeDirection: 'random',
  lastFourForcedHu: true,
  passHuMode: 'sameTileOrHigherFan',
  directGangMode: 'contract',
  gangTransfer: 'toEachWinner',
  refundOnDraw: 'nonReadyAll',
  huazhuMode: 'payEach',
  huazhuPayees: 'active',
  chajiaoEnabled: true,
  chajiaoAllSameState: 'pay',
  optionalFans: {
    duanYaoJiu: 0, haiDi: 0, perGang: 0, shuangLong: 0,
    sanLong: 0, shiBaLuoHan: 0, tianHu: 0, diHu: 0,
  },
  claimWindowMs: 5000,
  exchangeWindowMs: 15000,
  lackWindowMs: 15000,
};

const SBR_RULES = {
  preset: 'sbr',
  rulesVersion: 1,
  scoringPolicy: 'additive',
  fanBase: 0,
  fanCap: 3,
  fanTable: {},
  additiveFanTable: {
    root: 1, allPungs: 1, goldenWait: 1, fullFlush: 2, sevenPairs: 2,
    winAfterKong: 1, shootAfterKong: 1, robbingKong: 1, underTheSea: 1,
  },
  rootIncludesKong: true,
  selfDrawMode: 'addPoint',
  minFanToHu: 0,
  exchangeThreeEnabled: false,
  exchangeDirection: 'random',
  lastFourForcedHu: true,
  passHuMode: 'sameTile',
  directGangMode: 'contract',
  gangTransfer: 'none',
  refundOnDraw: 'kongDeclarerOnly',
  huazhuMode: 'burn48',
  huazhuPayees: 'active',
  chajiaoEnabled: true,
  chajiaoAllSameState: 'none',
  optionalFans: {
    duanYaoJiu: 0, haiDi: 0, perGang: 0, shuangLong: 0,
    sanLong: 0, shiBaLuoHan: 0, tianHu: 0, diHu: 0,
  },
  claimWindowMs: 5000,
  exchangeWindowMs: 15000,
  lackWindowMs: 15000,
};

function baseSnapshot(xzddRules, xlchRules) {
  return {
    'game.doudizhu.enabled': true,
    'game.paodekuai.enabled': false,
    'game.mahjong.enabled': true,
    'game.levels.mahjong.xzdd': [{ name: '血战休闲', baseScore: 15, entryFeePercent: 0 }],
    'game.levels.mahjong.xlch': [{ name: '血流休闲', baseScore: 15, entryFeePercent: 0 }],
    'game.mahjong.xzdd.rules': xzddRules,
    'game.mahjong.xlch.rules': xlchRules,
    'game.mahjong.xzdd.exchangeThreeSelectable': false,
    'game.mahjong.xlch.exchangeThreeSelectable': false,
  };
}

/** 被测变体持有 rules，另一变体保持 chengdu 基线（互不串写的参照物）。 */
function snapshotFor(variant, rules) {
  return variant === 'xzdd' ? baseSnapshot(rules, RULES) : baseSnapshot(RULES, rules);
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
  const state = {
    snapshot: JSON.parse(JSON.stringify(snapshot)),
    versions: {},
    lastPut: null,
    putLog: [],
    failPutNext: null,
  };
  window.fetch = async (url, opts = {}) => {
    const u = String(url);
    const method = (opts.method ?? 'GET').toUpperCase();
    if (u.startsWith('/api/admin/config/') && method === 'PUT') {
      const key = decodeURIComponent(u.slice('/api/admin/config/'.length));
      const body = JSON.parse(opts.body);
      state.lastPut = { key, body };
      state.putLog.push({ key, value: JSON.parse(JSON.stringify(body.value)) });
      if (Array.isArray(state.failPutNext) && state.failPutNext.length > 0) {
        const next = state.failPutNext[0];
        if (next.key === key || next.key === '*') {
          state.failPutNext.shift();
          return json(next.status, { code: next.status, message: `forced HTTP ${next.status}` });
        }
      }
      state.snapshot[key] = body.value;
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
  // 等 boot 的异步 loadAll 落定再点叶：快照为空时点叶会被 normalizeCfgDomain
  // 回退到第一个有键域（ddz），规则卡就渲染不出来（与表单实现无关的启动竞态）。
  await waitFor(() => q(dom.window, '#settings-rows [data-key]'));
  clickEl(dom.window, $(dom.window, `nav-cfg-mahjong-${variant}-btn`));
  await waitFor(() => q(dom.window, `[data-key="${rulesKeyOf(variant)}"]`));
}
const cardOf = (w, rulesKey) => q(w, `[data-key="${rulesKey}"]`);
const fieldOf = (w, rulesKey, p) => cardOf(w, rulesKey)?.querySelector(`[data-field="${p}"]`);
const saveBtnOf = (w, rulesKey) => cardOf(w, rulesKey)?.querySelector('.struct-foot .btn.primary');
const footStateOf = (w, rulesKey) => cardOf(w, rulesKey)?.querySelector('.row-state');
/** 保存成功的判据：版本徽标变成 v<N>（loadAll 重渲染落定）。 */
const waitVersion = (w, rulesKey, v) =>
  waitFor(() => cardOf(w, rulesKey)?.querySelector('.struct-ver')?.textContent === `v${v}`);
/** 文本/数字控件听 input，select 听 change——两个事件都发。 */
const setInput = (node, value) => {
  node.value = String(value);
  node.dispatchEvent(new node.ownerDocument.defaultView.Event('input', { bubbles: true }));
  node.dispatchEvent(new node.ownerDocument.defaultView.Event('change', { bubbles: true }));
};

/* MAHJONG_RULES_FORM 描述表（天然与变体无关）：番表总行数的真源。 */
const formStart = appJs.indexOf('const MAHJONG_RULES_FORM');
const formBrace = appJs.indexOf('{', formStart);
let formDepth = 0;
let formEnd = -1;
for (let i = formBrace; i < appJs.length; i += 1) {
  if (appJs[i] === '{') formDepth += 1;
  else if (appJs[i] === '}') {
    formDepth -= 1;
    if (formDepth === 0) { formEnd = i; break; }
  }
}
if (formEnd < 0) throw new Error('MAHJONG_RULES_FORM literal not found');
const formTables = runInNewContext(`(${appJs.slice(formBrace, formEnd + 1)})`).tables;
const expectedFanRows = Object.values(formTables).reduce((n, t) => n + t.keys.length, 0);

/* ── 用例 1：渲染 + 保存 + D9 + 越界 + 护栏 + 页内保存不改 preset ───────── */
async function runMainScenario(variant) {
  const tag = `[${variant}]`;
  const rulesKey = rulesKeyOf(variant);
  const sibKey = rulesKeyOf(sibOf(variant));
  const dom = makeDom(snapshotFor(variant, RULES));
  await openVariant(dom, variant);
  const w = dom.window;
  const siblingRulesBefore = JSON.parse(JSON.stringify(dom.state.snapshot[sibKey]));

  ok(
    cardOf(w, sibKey) === null,
    `${tag} 视图中不渲染另一变体规则卡（实测 ${cardOf(w, sibKey) === null ? '无' : '有'}）`,
  );
  ok(qa(w, '#settings-rows .mj-group').length === 8, `${tag} 8 个分组（实测 ${qa(w, '#settings-rows .mj-group').length}）`);
  ok(qa(w, '#settings-rows .mj-field').length === 20, `${tag} 20 个字段控件（实测 ${qa(w, '#settings-rows .mj-field').length}）`);
  const selectableKeyMain = `game.mahjong.${variant}.exchangeThreeSelectable`;
  ok(cardOf(w, selectableKeyMain) === null, `${tag} 换三张可选键不单独渲染简单行`);
  const modeSelectMain = fieldOf(w, rulesKey, 'exchangeThreeEnabled')?.querySelector('select');
  ok(
    modeSelectMain?.tagName === 'SELECT' && modeSelectMain.value === 'fixed_on',
    `${tag} 换三张模式初值 fixed_on（RULES enabled=true / selectable=false）`,
  );
  const fanRows = qa(w, '#settings-rows .mj-fan-row');
  ok(fanRows.length === expectedFanRows, `${tag} 番表行数 = 三表键数（实测 ${fanRows.length}/${expectedFanRows}）`);
  const noteRows = fanRows.filter((row) => row.querySelector('.mj-fan-note'));
  ok(noteRows.length === fanRows.length, `${tag} 每个番行都有说明（实测 ${noteRows.length}/${fanRows.length}）`);
  const descOf = (p) => fieldOf(w, rulesKey, p)?.querySelector('.mj-fan-desc')?.textContent ?? '';
  const caveatOf = (p) => fieldOf(w, rulesKey, p)?.querySelector('.mj-fan-caveat')?.textContent ?? '';
  const adminOf = (p) => fieldOf(w, rulesKey, p)?.querySelector('.mj-fan-admin')?.textContent ?? '';
  ok(descOf('fanTable.pingHu').includes('任意合法胡牌型'), `${tag} 平胡说明渲染`);
  ok(descOf('fanTable.qingYiSe').includes('同一花色'), `${tag} 清一色说明渲染`);
  ok(caveatOf('fanTable.gen').includes('不计'), `${tag} 根边界说明渲染`);
  ok(descOf('optionalFans.perGang').includes('每个副露杠'), `${tag} 每杠说明渲染`);
  ok(adminOf('optionalFans.tianHu').includes('从未置位'), `${tag} 天胡内部说明渲染`);
  ok(fieldOf(w, rulesKey, 'optionalFans.tianHu')?.querySelector('.mj-fan-wired')?.textContent.includes('未接入'),
    `${tag} 天胡 wired 徽标`);
  const descRows = fanRows.filter((row) => row.querySelector('.mj-fan-desc'));
  const uniqueDesc = new Set(descRows.map((row) => row.querySelector('.mj-fan-desc')?.textContent));
  ok(uniqueDesc.size === descRows.length, `${tag} 说明不是同一段复制（实测 ${uniqueDesc.size}/${descRows.length}）`);
  ok(fieldOf(w, rulesKey, 'fanCap')?.querySelector('input')?.value === '6', `${tag} fanCap 初值 6`);
  ok(fieldOf(w, rulesKey, 'huazhuMode')?.querySelector('select')?.value === 'payEach', `${tag} huazhuMode 初值 payEach`);
  ok(fieldOf(w, rulesKey, 'fanTable.pingHu')?.querySelector('input')?.value === '1', `${tag} 番表 pingHu 初值 1`);
  ok(q(w, '#settings-rows .mj-fan-group')?.tagName === 'DETAILS', `${tag} 番表组是折叠 details`);

  // 保存 1：只改三处
  setInput(fieldOf(w, rulesKey, 'fanCap').querySelector('input'), '7');
  setInput(fieldOf(w, rulesKey, 'huazhuMode').querySelector('select'), 'burn48');
  setInput(fieldOf(w, rulesKey, 'fanTable.pingHu').querySelector('input'), '2');
  dom.state.lastPut = null;
  clickEl(w, saveBtnOf(w, rulesKey));
  await waitVersion(w, rulesKey, 2);
  const expected1 = JSON.parse(JSON.stringify(RULES));
  expected1.fanCap = 7;
  expected1.huazhuMode = 'burn48';
  expected1.fanTable.pingHu = 2;
  ok(dom.state.lastPut?.key === rulesKey, `${tag} PUT 命中 ${rulesKey}（实测 ${dom.state.lastPut?.key}）`);
  ok(dom.state.lastPut?.key !== sibKey, `${tag} PUT 不写另一变体键 ${sibKey}`);
  ok(same(dom.state.lastPut?.body.value, expected1), `${tag} 保存 body = 快照 + 三处改动`);
  ok(dom.state.lastPut?.body.value.preset === 'chengdu', `${tag} 保存不改变 preset（D3）`);
  ok(same(dom.state.snapshot[sibKey], siblingRulesBefore), `${tag} 保存不动另一变体规则快照`);

  // D9：存在的番键清空 ⇒ 写 0
  setInput(fieldOf(w, rulesKey, 'fanTable.pingHu').querySelector('input'), '');
  dom.state.lastPut = null;
  clickEl(w, saveBtnOf(w, rulesKey));
  await waitVersion(w, rulesKey, 3);
  ok(dom.state.lastPut?.key === rulesKey, `${tag} D9 清空保存写本变体键`);
  ok(dom.state.lastPut?.body.value.fanTable.pingHu === 0, `${tag} 清空已存在的番键 ⇒ 写 0`);

  // 越界 ⇒ 行内红字、不发请求（v3 已落定，无在途重渲染）
  setInput(fieldOf(w, rulesKey, 'fanCap').querySelector('input'), '9');
  dom.state.lastPut = null;
  clickEl(w, saveBtnOf(w, rulesKey));
  await sleep(50);
  ok(dom.state.lastPut === null, `${tag} 越界不发请求`);
  ok(footStateOf(w, rulesKey)?.textContent.includes('封顶番数'), `${tag} 越界错误写到卡片状态行`);
  ok(fieldOf(w, rulesKey, 'fanCap').querySelector('.mj-field-err')?.textContent.includes('须为'), `${tag} 字段行内红字`);
  setInput(fieldOf(w, rulesKey, 'fanCap').querySelector('input'), '6');

  // 护栏（chengdu 基线）
  setInput(fieldOf(w, rulesKey, 'scoringPolicy').querySelector('select'), 'additive');
  ok(
    qa(w, '#settings-rows .mj-warn').some((n) => n.textContent.includes('0 番')),
    `${tag} 加法番表全 0 时出黄条`,
  );
  setInput(fieldOf(w, rulesKey, 'scoringPolicy').querySelector('select'), 'named');
  setInput(fieldOf(w, rulesKey, 'minFanToHu').querySelector('input'), '6');
  setInput(fieldOf(w, rulesKey, 'fanCap').querySelector('input'), '3');
  ok(
    qa(w, '#settings-rows .mj-warn').some((n) => n.textContent.includes('永远无法胡牌')),
    `${tag} 起胡番高于封顶番时出黄条`,
  );
  setInput(fieldOf(w, rulesKey, 'minFanToHu').querySelector('input'), '0');
  setInput(fieldOf(w, rulesKey, 'fanCap').querySelector('input'), '6');

  // 预设下拉切换不应改变保存的 preset（D3）
  ok(q(w, '#mj-reset-preset') !== null, `${tag} 预设重置下拉存在`);
  ok(cardOf(w, rulesKey)?.textContent.includes('按预设重置全部规则'), `${tag} 重置按钮文案`);
  setInput(q(w, '#mj-reset-preset'), 'sbr');
  dom.state.lastPut = null;
  clickEl(w, saveBtnOf(w, rulesKey));
  await waitVersion(w, rulesKey, 4);
  ok(dom.state.lastPut?.key === rulesKey, `${tag} 页内保存写本变体键`);
  ok(dom.state.lastPut?.body.value.preset === 'chengdu', `${tag} 切下拉不改变保存的 preset（D3）`);
  ok(dom.errors.length === 0, `${tag} 主实例零异常（实测 ${dom.errors.length}）`);
}

/* ── 用例 2：预设重置 + 负对照（绝不写另一变体键） ──────────────────────── */
async function runResetScenario(variant) {
  const tag = `[${variant}]`;
  const rulesKey = rulesKeyOf(variant);
  const sibKey = rulesKeyOf(sibOf(variant));
  const dom = makeDom(snapshotFor(variant, RULES));
  await openVariant(dom, variant);
  const w = dom.window;
  const siblingRulesBefore = JSON.parse(JSON.stringify(dom.state.snapshot[sibKey]));
  setInput(q(w, '#mj-reset-preset'), 'sbr');
  dom.state.lastPut = null;
  clickEl(w, q(w, '#mj-reset-preset').closest('.mj-preset-bar').querySelector('.btn'));
  await waitFor(() => dom.state.lastPut !== null);
  ok(dom.state.lastPut?.key === rulesKey, `${tag} 预设重置写本变体规则键（实测 ${dom.state.lastPut?.key}）`);
  ok(dom.state.lastPut?.key !== sibKey, `${tag} 负对照：预设重置绝不写 ${sibKey}`);
  ok(same(dom.state.snapshot[sibKey], siblingRulesBefore), `${tag} 预设重置不动另一变体快照`);
  ok(
    same(dom.state.lastPut?.body.value, { preset: 'sbr', rulesVersion: 1 }),
    `${tag} 重置 body 恰为 {preset:'sbr', rulesVersion:1}`,
  );
  await waitFor(() => cardOf(w, rulesKey)?.textContent.includes('当前预设：SBR 竞技近似'));
  ok(cardOf(w, rulesKey)?.textContent.includes('当前预设：SBR 竞技近似'), `${tag} 重置后按新预设重渲染`);
  ok(dom.errors.length === 0, `${tag} 重置实例零异常（实测 ${dom.errors.length}）`);
}

/* ── 用例 3：sbr 实例，清空加法番表 ⇒ 实时黄条 + D9 写 0 + 不存在的表省略 ── */
async function runSbrScenario(variant) {
  const tag = `[${variant}]`;
  const rulesKey = rulesKeyOf(variant);
  const dom = makeDom(snapshotFor(variant, SBR_RULES));
  await openVariant(dom, variant);
  const w = dom.window;
  ok(
    qa(w, '#settings-rows .mj-warn').length === 0,
    `${tag} sbr 初始无黄条`,
  );
  for (const fanKey of ['root', 'allPungs', 'goldenWait', 'fullFlush', 'sevenPairs', 'winAfterKong', 'shootAfterKong', 'robbingKong', 'underTheSea']) {
    setInput(fieldOf(w, rulesKey, `additiveFanTable.${fanKey}`).querySelector('input'), '');
  }
  ok(
    qa(w, '#settings-rows .mj-warn').some((n) => n.textContent.includes('0 番')),
    `${tag} 清空加法番表后实时出黄条`,
  );
  dom.state.lastPut = null;
  clickEl(w, saveBtnOf(w, rulesKey));
  await waitVersion(w, rulesKey, 2);
  ok(dom.state.lastPut?.key === rulesKey, `${tag} sbr 保存写本变体键`);
  ok(
    same(dom.state.lastPut?.body.value.additiveFanTable, {
      root: 0, allPungs: 0, goldenWait: 0, fullFlush: 0, sevenPairs: 0,
      winAfterKong: 0, shootAfterKong: 0, robbingKong: 0, underTheSea: 0,
    }),
    `${tag} sbr 清空加法番键 ⇒ 全部写 0`,
  );
  ok(
    same(dom.state.lastPut?.body.value.fanTable, {}),
    `${tag} 不存在的番表键 + 空输入 ⇒ 省略（不写入任何键）`,
  );
  ok(dom.errors.length === 0, `${tag} sbr 实例零异常（实测 ${dom.errors.length}）`);
}

/* ── 用例 4：全 0 命名表 ⇒ 护栏 2 ──────────────────────────────────────── */
async function runZeroNamedScenario(variant) {
  const tag = `[${variant}]`;
  const zeroNamed = JSON.parse(JSON.stringify(RULES));
  for (const k of Object.keys(zeroNamed.fanTable)) zeroNamed.fanTable[k] = 0;
  const dom = makeDom(snapshotFor(variant, zeroNamed));
  await openVariant(dom, variant);
  ok(
    qa(dom.window, '#settings-rows .mj-warn').some((n) => n.textContent.includes('命名番表为空')),
    `${tag} 命名番表全 0 时出黄条`,
  );
  ok(dom.errors.length === 0, `${tag} 全 0 实例零异常（实测 ${dom.errors.length}）`);
}

/* ── 用例 5：未知顶层键：透传 + 移除 ────────────────────────────────────── */
async function runUnknownKeyScenario(variant) {
  const tag = `[${variant}]`;
  const rulesKey = rulesKeyOf(variant);
  const rules = JSON.parse(JSON.stringify(RULES));
  rules.xyzFutureSwitch = true;
  const dom = makeDom(snapshotFor(variant, rules));
  await openVariant(dom, variant);
  const w = dom.window;
  ok(cardOf(w, rulesKey).textContent.includes('未认识的新字段'), `${tag} 未知键信息条出现`);
  ok(cardOf(w, rulesKey).textContent.includes('xyzFutureSwitch'), `${tag} 信息条列出未知键名`);
  dom.state.lastPut = null;
  clickEl(w, saveBtnOf(w, rulesKey));
  await waitVersion(w, rulesKey, 2);
  ok(dom.state.lastPut?.key === rulesKey, `${tag} 未知键保存写本变体键`);
  ok(dom.state.lastPut?.body.value.xyzFutureSwitch === true, `${tag} 未知键原样透传`);
  const dropBtn = [...cardOf(w, rulesKey).querySelectorAll('.mj-banner .btn')].find(
    (b) => b.textContent === '移除这些未知字段并保存',
  );
  dom.state.lastPut = null;
  clickEl(w, dropBtn);
  await waitVersion(w, rulesKey, 3);
  ok(dom.state.lastPut !== null, `${tag} 移除按钮确实发出了 PUT`);
  ok(dom.state.lastPut?.key === rulesKey, `${tag} 移除未知键写本变体键`);
  ok(!('xyzFutureSwitch' in (dom.state.lastPut?.body.value ?? {})), `${tag} 移除后保存 body 不含未知键`);
  ok(dom.errors.length === 0, `${tag} 未知键实例零异常（实测 ${dom.errors.length}）`);
}

/* ── 用例 6：快照缺字段：隐藏 + 补齐 ────────────────────────────────────── */
async function runMissingFieldScenario(variant) {
  const tag = `[${variant}]`;
  const rulesKey = rulesKeyOf(variant);
  const rules = JSON.parse(JSON.stringify(RULES));
  delete rules.claimWindowMs;
  const dom = makeDom(snapshotFor(variant, rules));
  await openVariant(dom, variant);
  const w = dom.window;
  ok(fieldOf(w, rulesKey, 'claimWindowMs') === null, `${tag} 缺失字段不渲染`);
  ok(cardOf(w, rulesKey).textContent.includes('缺少 1 个规则字段'), `${tag} 缺失字段信息条出现`);
  const fillBtn = [...cardOf(w, rulesKey).querySelectorAll('.mj-banner .btn')].find(
    (b) => b.textContent === '按服务端默认补齐',
  );
  dom.state.lastPut = null;
  clickEl(w, fillBtn);
  await waitVersion(w, rulesKey, 2);
  ok(dom.state.lastPut !== null, `${tag} 补齐按钮确实发出了 PUT`);
  ok(dom.state.lastPut?.key === rulesKey, `${tag} 默认补齐写本变体键`);
  ok(dom.state.lastPut?.body.value.claimWindowMs === undefined, `${tag} 补齐 PUT = 原快照（不含缺失字段）`);
  ok(dom.errors.length === 0, `${tag} 缺字段实例零异常（实测 ${dom.errors.length}）`);
}

/* ── 用例 7：换三张模式四态合并（双键/仅可选/校验/搜索/缺字段/坏值） ────── */
async function runModeScenario(variant) {
  const tag = `[${variant}]`;
  const rulesKey = rulesKeyOf(variant);
  const selectableKey = `game.mahjong.${variant}.exchangeThreeSelectable`;
  const dom = makeDom(snapshotFor(variant, RULES));
  await openVariant(dom, variant);
  const w = dom.window;
  ok(cardOf(w, selectableKey) === null, `${tag} 模式场景：selectable 独立卡不渲染`);
  const modeSelect = () => fieldOf(w, rulesKey, 'exchangeThreeEnabled')?.querySelector('select');
  ok(modeSelect()?.value === 'fixed_on', `${tag} 模式场景：初值 fixed_on`);

  // fixed_on -> selectable_off：rules 与 selectable 都变化，顺序 rules → selectable
  dom.state.putLog.length = 0;
  setInput(modeSelect(), 'selectable_off');
  clickEl(w, saveBtnOf(w, rulesKey));
  await waitFor(
    () =>
      dom.state.putLog.length === 2 &&
      !cardOf(w, rulesKey)?.classList.contains('saving') &&
      modeSelect()?.value === 'selectable_off',
  );
  ok(dom.state.putLog.length === 2, `${tag} 双键保存恰 2 条 PUT（实测 ${dom.state.putLog.length}）`);
  ok(dom.state.putLog[0]?.key === rulesKey, `${tag} 第一条 PUT 规则键`);
  ok(dom.state.putLog[0]?.value?.exchangeThreeEnabled === false, `${tag} 双键保存规则 enabled=false`);
  ok(dom.state.putLog[1]?.key === selectableKey, `${tag} 第二条 PUT selectable 键`);
  ok(dom.state.putLog[1]?.value === true, `${tag} 双键保存 selectable=true`);
  ok(modeSelect()?.value === 'selectable_off', `${tag} 双键保存后重渲染 selectable_off`);

  // selectable_off -> fixed_off：enabled 未变、selectable 变 → 仅 1 条 selectable PUT
  dom.state.putLog.length = 0;
  setInput(modeSelect(), 'fixed_off');
  clickEl(w, saveBtnOf(w, rulesKey));
  await waitFor(
    () =>
      dom.state.putLog.length === 1 &&
      !cardOf(w, rulesKey)?.classList.contains('saving') &&
      modeSelect()?.value === 'fixed_off',
  );
  ok(
    dom.state.putLog.length === 1 && dom.state.putLog[0]?.key === selectableKey && dom.state.putLog[0]?.value === false,
    `${tag} 仅 selectable 变化只 PUT selectable(false)（实测 ${dom.state.putLog.map((p) => p.key).join(',')}）`,
  );
  ok(dom.state.snapshot[rulesKey].exchangeThreeEnabled === false, `${tag} 仅 selectable 保存不改规则快照`);

  // 本地校验失败 + 改模式 → 零请求
  setInput(fieldOf(w, rulesKey, 'fanCap').querySelector('input'), '9');
  setInput(modeSelect(), 'selectable_on');
  dom.state.putLog.length = 0;
  clickEl(w, saveBtnOf(w, rulesKey));
  await sleep(40);
  ok(dom.state.putLog.length === 0, `${tag} 本地校验失败时改选不 PUT`);
  ok((footStateOf(w, rulesKey)?.textContent ?? '').includes('封顶番数'), `${tag} 本地校验错误写卡片状态行（实测 ${footStateOf(w, rulesKey)?.textContent ?? ''}）`);
  setInput(fieldOf(w, rulesKey, 'fanCap').querySelector('input'), '6');

  // 搜索隐藏键：映射到规则卡、去重、标题计数 1、卡片文案含隐藏键名
  const search = q(w, '#settings-search');
  search.value = selectableKey;
  search.dispatchEvent(new w.Event('input', { bubbles: true }));
  await sleep(40);
  ok(q(w, `[data-key="${rulesKey}"]`) !== null, `${tag} 搜索隐藏键映射到规则卡`);
  ok(q(w, `[data-key="${selectableKey}"]`) === null, `${tag} 搜索隐藏键不出独立卡`);
  ok(
    qa(w, 'h3.settings-section').some((n) => n.textContent === '搜索结果（1）'),
    `${tag} 搜索映射去重后标题计数 1（实测 ${qa(w, 'h3.settings-section').map((n) => n.textContent).join('|')}）`,
  );
  ok(
    (q(w, `[data-key="${rulesKey}"]`)?.textContent ?? '').includes(selectableKey),
    `${tag} 规则卡文案含隐藏键名以解释命中`,
  );
  search.value = '';
  search.dispatchEvent(new w.Event('input', { bubbles: true }));
  await sleep(40);

  // 仅 selectable 无 rules：不出幽灵卡
  const ghostSnap = snapshotFor(variant, RULES);
  delete ghostSnap[rulesKey];
  const ghostDom = makeDom(ghostSnap);
  await waitFor(() => $(ghostDom.window, `nav-cfg-mahjong-${variant}-btn`));
  await waitFor(() => q(ghostDom.window, '#settings-rows [data-key]'));
  clickEl(ghostDom.window, $(ghostDom.window, `nav-cfg-mahjong-${variant}-btn`));
  await sleep(40);
  const gs = q(ghostDom.window, '#settings-search');
  gs.value = selectableKey;
  gs.dispatchEvent(new ghostDom.window.Event('input', { bubbles: true }));
  await sleep(40);
  ok(
    q(ghostDom.window, `[data-key="${rulesKey}"]`) === null &&
      q(ghostDom.window, `[data-key="${selectableKey}"]`) === null,
    `${tag} rules 缺失时不出幽灵卡`,
  );
  ok(ghostDom.errors.length === 0, `${tag} 幽灵卡实例零异常`);

  // 缺 exchangeThreeEnabled：mode 行不存在，保存 body 不含该键
  const missRules = JSON.parse(JSON.stringify(RULES));
  delete missRules.exchangeThreeEnabled;
  const missDom = makeDom(snapshotFor(variant, missRules));
  await openVariant(missDom, variant);
  const mw = missDom.window;
  ok(fieldOf(mw, rulesKey, 'exchangeThreeEnabled') === null, `${tag} 缺字段不渲染 mode 行`);
  missDom.state.putLog.length = 0;
  clickEl(mw, saveBtnOf(mw, rulesKey));
  await waitFor(() => missDom.state.putLog.length === 1);
  ok(missDom.state.putLog.length === 1, `${tag} 缺字段保存恰 1 条 PUT`);
  ok(missDom.state.putLog[0]?.key === rulesKey, `${tag} 缺字段保存写规则键`);
  ok(!('exchangeThreeEnabled' in (missDom.state.putLog[0]?.value ?? {})), `${tag} 缺字段保存不补写该键`);
  ok(missDom.errors.length === 0, `${tag} 缺字段实例零异常`);

  // 坏值：enabled="true" / selectable="true" 均严格回落 false 初值 fixed_off
  const badSnap = snapshotFor(variant, RULES);
  badSnap[rulesKey] = { ...badSnap[rulesKey], exchangeThreeEnabled: 'true' };
  badSnap[selectableKey] = 'true';
  const badDom = makeDom(badSnap);
  await openVariant(badDom, variant);
  const bw = badDom.window;
  ok(
    fieldOf(bw, rulesKey, 'exchangeThreeEnabled')?.querySelector('select')?.value === 'fixed_off',
    `${tag} enabled/selectable 坏值严格回落固定关初值`,
  );
  badDom.state.putLog.length = 0;
  clickEl(bw, saveBtnOf(bw, rulesKey));
  await waitFor(() => badDom.state.putLog.length >= 1 && !cardOf(bw, rulesKey)?.classList.contains('saving'));
  ok(
    badDom.state.putLog.length === 1 && badDom.state.putLog.every((p) => p.key === rulesKey),
    `${tag} 坏值保存恰 1 条 PUT 且不回写坏 selectable`,
  );
  ok(
    badDom.state.putLog[0]?.key === rulesKey &&
      badDom.state.putLog[0]?.value?.exchangeThreeEnabled === false,
    `${tag} 坏值保存归一 enabled=false`,
  );
  ok(badDom.errors.length === 0, `${tag} 坏值实例零异常`);
  ok(dom.errors.length === 0, `${tag} 模式场景零异常（实测 ${dom.errors.length}）`);
}

/* ── 矩阵：两变体 × 全组用例 ───────────────────────────────────────────── */
for (const variant of VARIANTS) {
  await runMainScenario(variant);
  await runResetScenario(variant);
  await runSbrScenario(variant);
  await runZeroNamedScenario(variant);
  await runUnknownKeyScenario(variant);
  await runMissingFieldScenario(variant);
  await runModeScenario(variant);
}

ok(unhandled.length === 0, `零未处理 rejection（实测 ${unhandled.length}）`);

if (failures.length) {
  console.error(`admin mahjong rules form probe: ${failures.length} FAILED`);
  process.exit(1);
}
console.log('admin mahjong rules form probe: all checks passed');
