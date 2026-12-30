#!/usr/bin/env node
/**
 * 配置中心分域页签探针（2026-10-27）。
 * jsdom 加载 admin/index.html + app.js，桩 fetch/sessionStorage；覆盖：
 * 多页签域（斗地主/跑得快）、DOM 保留、空页签提示、切域复位、搜索扁平、单页签域。
 * 运行：node scripts/admin-config-tabs-probe.mjs（从仓库根执行）。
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

const SNAPSHOT = {
  'game.doudizhu.enabled': true,
  'game.doudizhu.twoPlayerEnabled': false,
  'game.doudizhu.cardCounterEnabled': false,
  'game.doudizhu.cardCounterPricePerGameCoins': 10,
  'game.doudizhu.cardCounterPricePerHourCoins': 100,
  'game.doudizhu.freeRoomEnabled': true,
  'game.paodekuai.enabled': false,
  'game.paodekuai.twoPlayerEnabled': false,
  'game.paodekuai.nonThreePlayerEnabled': false,
  'game.paodekuai.freeRoomEnabled': true,
  'game.paodekuai.risk.autoThrottleScore': 0.8,
  'game.mahjong.enabled': true,
  'game.mahjong.xzdd.enabled': true,
  'game.mahjong.xzdd.freeRoomEnabled': true,
  'game.mahjong.xzdd.entryMultiplier': 10,
  'game.mahjong.xlch.enabled': false,
  'game.mahjong.xlch.freeRoomEnabled': true,
  'game.mahjong.xlch.entryMultiplier': 10,
  'game.mahjong.xzdd_hz.enabled': true,
  'game.mahjong.xzdd_hz.freeRoomEnabled': false,
  'game.mahjong.xzdd_hz.entryMultiplier': 10,
  'game.levels.mahjong.xzdd_hz': [{ name: '红中血战休闲', baseScore: 15, entryFeePercent: 0 }],
  'game.mahjong.xzdd_hz.rules': { preset: 'chengdu_hz' },
  'game.mahjong.xlch_hz.enabled': true,
  'game.mahjong.xlch_hz.freeRoomEnabled': true,
  'game.mahjong.xlch_hz.entryMultiplier': 10,
  'game.mahjong.tdh.enabled': true,
  'game.mahjong.tdh.goldRoomEnabled': true,
  'game.mahjong.tdh.entryMultiplier': 10,
  'game.levels.mahjong.tdh': [{ name: '推倒胡休闲', baseScore: 15, entryFeePercent: 0 }],
  'game.mahjong.tdh.rules': { preset: 'tuidaohu' },
  'game.mahjong.sx.enabled': false,
  'game.mahjong.sx.freeRoomEnabled': false,
  'game.mahjong.sx.entryMultiplier': 10,
  'game.mahjong.ermj.enabled': false,
  'game.mahjong.ermj.entryMultiplier': 10,
  'game.mahjong.ermj.rules': { preset: 'ermj' },
  'ad.reliefAdpid': 'adunit-1',
  'site.maintenanceEnabled': false,
  'auth.registerEnabled': true,
  'risk.deviceLimit': 3,
  'risk.fund.sameDeviceMinGames': 3,
  'risk.fund.window7dDays': 7,
  'risk.fund.pairMinGames': 5,
  'risk.fund.pairWinRateThreshold': 0.8,
  'risk.fund.pairMinNetWin': 1000,
  'risk.fund.pairFrequencyMinGames': 10,
  'risk.fund.scanWindowHours': 26,
  'risk.fund.rakeMinGames': 20,
  'risk.fund.rakeMinAmount': 5000,
  'risk.fund.opsWindowHours': 27,

  'game.doudizhu.risk.player2.winRateThreshold': 0.8,
  'game.doudizhu.risk.player2.minGames': 100,
  'game.doudizhu.risk.player3.winRateThreshold': 0.8,
  'game.doudizhu.risk.player3.minGames': 100,
  'game.mahjong.risk.winRateThreshold': 0.8,
  'game.mahjong.risk.minGames': 100,
  'game.mahjong.risk.player2.winRateThreshold': 0.8,
  'game.mahjong.risk.player2.minGames': 100,
  'game.mahjong.risk.player4.winRateThreshold': 0.8,
  'game.mahjong.risk.player4.minGames': 100,
  'game.mahjong.risk.xzdd.winRateThreshold': 0.8,
  'game.mahjong.risk.xzdd.minGames': 100,
  'game.mahjong.risk.xlch.winRateThreshold': 0.8,
  'game.mahjong.risk.xlch.minGames': 100,
  'game.mahjong.risk.xzdd_hz.winRateThreshold': 0.8,
  'game.mahjong.risk.xzdd_hz.minGames': 100,
  'game.mahjong.risk.xlch_hz.winRateThreshold': 0.8,
  'game.mahjong.risk.xlch_hz.minGames': 100,
  'game.mahjong.risk.tdh.winRateThreshold': 0.8,
  'game.mahjong.risk.tdh.minGames': 100,
  'game.mahjong.risk.sx.winRateThreshold': 0.8,
  'game.mahjong.risk.sx.minGames': 100,
  'game.mahjong.risk.ermj.winRateThreshold': 0.8,
  'game.mahjong.risk.ermj.minGames': 100,
  'risk.scanIntervalMs': 60000,
  'risk.deviceRetentionDays': 30,
  'client.appEnabled': true,
  'currency.signupGrant': 100,
  'currency.reliefEnabled': true,
  'currency.reconcileIntervalMs': 60000,
  'pay.rechargeEnabled': true,
  'pay.withdrawEnabled': true,
  'pay.scanIntervalMs': 30000,
  'room.matchScanIntervalMs': 1000,
  'record.retentionDays': 30,
  'agent.inviteEnabled': false,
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
  const state = {
    snapshot: JSON.parse(JSON.stringify(initial)),
    versions: {},
    lastPut: null,
    confirms: [],
    confirmResult: true,
    putStatus: 200,
  };
  window.confirm = (msg) => {
    state.confirms.push(String(msg));
    return state.confirmResult;
  };
  window.fetch = async (url, opts = {}) => {
    const u = String(url);
    const method = (opts.method ?? 'GET').toUpperCase();
    if (u.startsWith('/api/admin/config/') && method === 'PUT') {
      const key = decodeURIComponent(u.slice('/api/admin/config/'.length));
      const body = JSON.parse(opts.body);
      state.lastPut = { key, value: body?.value };
      if (state.putStatus !== 200) {
        return json(state.putStatus, { code: 500, message: 'stub fail' });
      }
      state.snapshot[key] = body?.value;
      state.versions[key] = (state.versions[key] ?? 1) + 1;
      return json(200, {
        code: 0,
        data: { saved: true, announced: true, version: state.versions[key] },
      });
    }
    if (u.startsWith('/api/admin/config')) {
      const config = {};
      for (const [k, v] of Object.entries(state.snapshot)) {
        config[k] = { value: v, version: state.versions[k] ?? 1 };
      }
      return json(200, { code: 0, data: { config, version: 1 } });
    }
    if (u.startsWith('/api/admin/ad-channel')) {
      return json(200, { code: 0, data: { keys: [] } });
    }
    return json(200, { code: 0, data: {} });
  };
  window.sessionStorage.setItem('ftl-admin-token', 't');
  window.sessionStorage.setItem('ftl-admin-username', 'admin');
  window.sessionStorage.setItem('ftl-admin-role', 'super_admin');
  window.eval(appJs);
  return { window, state, errors };
}

const { window, state, errors } = makeDom();
const tabs = () => qa(window, '#settings-rows .cfg-tabs .tab-btn');
const tabByText = (text) => tabs().find((b) => b.textContent === text);
const activeTabText = () => tabs().find((b) => b.classList.contains('active'))?.textContent;
const panel = (id) => q(window, `#settings-rows .cfg-tab-panel[data-tab="${id}"]`);
const keyCard = (key) => q(window, `#settings-rows [data-key="${key}"]`);
const keyCards = (key) => qa(window, `#settings-rows [data-key="${key}"]`);
const cardTitle = (card) => card?.querySelector('.row-title')?.textContent ?? '';
const mjStatus = () => q(window, '#settings-rows .mj-variant-status');
const mjStatusText = () =>
  mjStatus()?.querySelector('.mj-variant-status-text')?.textContent ?? '';
const visiblePanels = () => qa(window, '#settings-rows .cfg-tab-panel').filter((p) => !p.hidden);
const onlyVisible = (id) => {
  const v = visiblePanels();
  return v.length === 1 && v[0].dataset.tab === id;
};
const activeBtn = () => tabs().find((b) => b.classList.contains('active'));

ok(await waitFor(() => tabs().length > 0), '首屏渲染出页签条');
ok(tabs().length === 6, `斗地主 6 个页签（实测 ${tabs().length}）`);
ok(activeTabText() === '对局辅助', `默认页签=第一个有键页签（实测 ${activeTabText()}）`);
ok(panel('assist')?.hidden === false, 'assist 面板可见');
ok(panel('rooms')?.hidden === true, 'rooms 面板初始 hidden');
ok(onlyVisible('assist'), '同一时刻仅 assist 面板可见');
ok(keyCard('game.doudizhu.enabled') !== null, '斗地主开关键卡存在');

// DOM 保留：节点引用必须不变（排除 drafts 还原的假绿）
const storedInput = panel('assist')?.querySelector('[data-key="game.doudizhu.cardCounterEnabled"] input');
ok(storedInput != null, 'assist 面板含 cardCounter 复选框');
if (storedInput) {
  storedInput.checked = true;
  storedInput.dispatchEvent(new window.Event('change', { bubbles: true }));
}
ok(clickEl(window, tabByText('场次开关')), '点击场次开关页签');
await sleep(30);
ok(onlyVisible('rooms') && panel('assist')?.hidden === true, '切换后仅 rooms 面板可见');
ok(panel('rooms')?.querySelector('[data-key="game.doudizhu.twoPlayerEnabled"]') !== null, 'rooms 面板含斗地主 2 人开关');
ok(clickEl(window, tabByText('对局辅助')), '点击对局辅助页签');
await sleep(30);
ok(onlyVisible('assist'), '切回后仅 assist 面板可见');
ok(keyCard('game.doudizhu.enabled') !== null, '切页签后开关键卡仍在');
const currentInput = panel('assist')?.querySelector('[data-key="game.doudizhu.cardCounterEnabled"] input');
ok(currentInput != null && currentInput === storedInput && currentInput.checked === true, '切页签保留同一 DOM 节点与未保存值');

// 空页签提示
clickEl(window, tabByText('玩法规则'));
await sleep(30);
ok(panel('rules')?.hidden === false, 'rules 面板可见');
ok(onlyVisible('rules'), '同一时刻仅 rules 面板可见');
ok(tabByText('玩法规则')?.getAttribute('aria-selected') === 'true', 'active 页签 aria-selected=true');
ok(
  panel('rules')?.querySelector('.cfg-tab-empty')?.textContent.includes('本页签暂无可展示的键'),
  '空页签显示提示文案',
);

// 重复点当前域叶不重置页签
clickEl(window, tabByText('场次开关'));
await sleep(30);
ok(activeTabText() === '场次开关', '切到场次开关');
clickIf(window, 'nav-cfg-ddz-btn');
await sleep(30);
ok(activeTabText() === '场次开关', '重复点当前域叶不重置页签');

// 搜索：扁平结果、无页签条、跨域命中
const search = $(window, 'settings-search');
search.value = 'freeRoomEnabled';
search.dispatchEvent(new window.Event('input', { bubbles: true }));
await sleep(40);
ok(tabs().length === 0, '搜索态无页签条');
ok(keyCard('game.doudizhu.freeRoomEnabled') !== null, '搜索结果含斗地主的 freeRoomEnabled');
ok(keyCard('game.paodekuai.freeRoomEnabled') !== null, '搜索结果含跑得快的 freeRoomEnabled（跨域）');
search.value = 'zzz-no-such-key';
search.dispatchEvent(new window.Event('input', { bubbles: true }));
await sleep(40);
ok(tabs().length === 0, '零命中搜索无页签条');
ok(
  q(window, '#settings-rows .settings-empty')?.textContent.includes('没有匹配的配置键'),
  '零命中显示搜索空态',
);
search.value = '';
search.dispatchEvent(new window.Event('input', { bubbles: true }));
await sleep(40);
ok(tabs().length === 6, '清空搜索恢复页签条');
ok(activeTabText() === '场次开关', '清空搜索回到原域+原页签');

// 跨域页签配对：ddz 选中 risk 后切 pdk，pdk 必须落回自己的第一个有键页签（rooms），不得串选 pdk risk
ok(clickEl(window, tabByText('风控检测')), '点击斗地主风控检测页签');
await sleep(20);
ok(activeTabText() === '风控检测', '斗地主 active=风控检测');
clickIf(window, 'nav-cfg-pdk-btn');
await sleep(40);
ok(tabs().length === 5, '跑得快 5 个页签');
ok(activeTabText() === '场次开关', `跑得快默认=场次开关（实测 ${activeTabText()}）`);
ok(panel('rooms')?.hidden === false, 'pdk rooms 面板可见');
ok(onlyVisible('rooms'), '同一时刻仅 rooms 面板可见');
ok(panel('risk')?.hidden === true, 'pdk risk 面板 hidden（未被 ddz 的 risk 串选）');
ok(
  panel('rooms')?.querySelector('[data-key="game.paodekuai.twoPlayerEnabled"]') !== null &&
    panel('rooms')?.querySelector('[data-key="game.paodekuai.nonThreePlayerEnabled"]') !== null,
  'pdk rooms 面板含 2/4 人两闸',
);
ok(keyCard('game.paodekuai.enabled') !== null, '跑得快开关键卡存在');
ok(activeBtn()?.getAttribute('aria-selected') === 'true', '跑得快 active 页签 aria-selected=true');

// 重复点 active 页签：不重建 DOM（面板/条带/按钮节点均不变）
const activePanelBefore = panel('rooms');
const stripBefore = q(window, '#settings-rows .cfg-tabs');
const btnBefore = activeBtn();
clickEl(window, tabByText('场次开关'));
await sleep(20);
ok(
  activePanelBefore != null &&
    panel('rooms') === activePanelBefore &&
    q(window, '#settings-rows .cfg-tabs') === stripBefore &&
    activeBtn() === btnBefore,
  '重复点 active 页签不重建 DOM',
);

// 麻将组（2026-12-05 六变体；2026-12-20 总览叶）：总览叶 + 组标题状态 + 变体页去总闸卡。
ok($(window, 'nav-cfg-mahjong-btn') === null, '旧单麻将域叶 #nav-cfg-mahjong-btn 已移除');
ok($(window, 'nav-cfg-mahjong-overview-btn') !== null, '存在麻将总览叶 #nav-cfg-mahjong-overview-btn');
ok(await waitFor(() => $(window, 'nav-cfg-mahjong-overview-btn')?.hidden === false), '麻将总览叶可见');
ok(
  await waitFor(() => $(window, 'nav-count-mahjong-overview')?.textContent === '1'),
  `总览叶计数=总闸键数 1（实测 ${$(window, 'nav-count-mahjong-overview')?.textContent}）`,
);
ok(
  $(window, 'nav-count-mahjong-xzdd')?.textContent === '3',
  `血战叶计数不含总闸（实测 ${$(window, 'nav-count-mahjong-xzdd')?.textContent}）`,
);
ok($(window, 'nav-cfg-mahjong-xzdd-btn') !== null, '存在血战变体叶 #nav-cfg-mahjong-xzdd-btn');
ok($(window, 'nav-cfg-mahjong-xlch-btn') !== null, '存在血流变体叶 #nav-cfg-mahjong-xlch-btn');
ok($(window, 'nav-cfg-mahjong-xzdd-btn')?.hidden === false, '血战变体叶可见（快照含血战键）');
ok($(window, 'nav-cfg-mahjong-xlch-btn')?.hidden === false, '血流变体叶可见（快照含血流键）');

// 麻将总览页：唯一可编辑总闸卡 + 6 变体只读状态表。
ok(clickIf(window, 'nav-cfg-mahjong-overview-btn'), '点击麻将总览叶');
await sleep(40);
ok(
  $(window, 'nav-cfg-mahjong-overview-btn')?.classList.contains('active'),
  '总览叶高亮（cfgUI.domainId=mahjong-overview）',
);
ok(tabs().length === 0, '总览页无页签条');
ok(keyCards('game.mahjong.enabled').length === 1, '总览页恰一张总闸卡');
const masterCard = keyCard('game.mahjong.enabled');
ok(masterCard?.classList.contains('game-switch-card') === true, '总闸卡使用游戏开关卡样式');
ok(
  cardTitle(masterCard) === '麻将总开关（影响全部 7 个变体）',
  `总闸卡标题醒目（实测 ${cardTitle(masterCard)}）`,
);
ok(masterCard?.querySelector('input[type="checkbox"]') != null, '总览总闸卡可编辑（checkbox）');
ok(
  (q(window, '#settings-rows .mj-overview-rule')?.textContent ?? '').includes(
    '总闸开 && 变体开关开 && 至少一个场次开 && 档位表非空',
  ),
  '总览页展示大厅可见条件',
);
const overviewRows = qa(window, '#settings-rows .mj-overview-table .mj-overview-row');
ok(overviewRows.length === 7, `总览表恰 7 行（实测 ${overviewRows.length}）`);
ok(qa(window, '#settings-rows .mj-overview-table input').length === 0, '总览表只读无 input');
const rowOf = (v) => q(window, `.mj-overview-table .mj-overview-row[data-variant="${v}"]`);
const rowText = (v) => rowOf(v)?.textContent ?? '';
ok(rowOf('tdh')?.dataset.visible === 'true', 'tdh 四条件满足 ⇒ data-visible=true');
ok(rowText('tdh').includes('已开放到大厅'), 'tdh 大厅可见性=已开放到大厅');
ok(rowText('tdh').includes('有（1 档）'), 'tdh 档位表=有（1 档）');
ok(rowOf('xzdd')?.dataset.visible === 'false', 'xzdd 缺档位表 ⇒ 未开放');
ok(rowText('xzdd').includes('未开放到大厅：档位表为空'), 'xzdd 缺失项标注档位表为空');
ok(rowText('xzdd').includes('未下发'), 'xzdd 档位列标注未下发');
ok(
  rowText('xlch').includes('变体开关未开') && rowText('xlch').includes('档位表为空'),
  'xlch 缺失项标注变体开关未开+档位表为空',
);
ok(
  rowOf('xzdd_hz')?.dataset.visible === 'false' &&
    rowText('xzdd_hz').includes('未开放到大厅：场次全关'),
  'xzdd_hz 缺失项标注场次全关',
);
ok(
  rowOf('xlch_hz')?.dataset.visible === 'false' &&
    rowText('xlch_hz').includes('未开放到大厅：档位表为空'),
  'xlch_hz 缺失项标注档位表为空',
);
ok(
  rowOf('sx')?.dataset.visible === 'false' &&
    rowText('sx').includes('变体开关未开') &&
    rowText('sx').includes('场次全关') &&
    rowText('sx').includes('档位表为空'),
  'sx 多缺失项直接标注',
);
ok(rowText('sx').includes('未下发'), 'sx 档位/规则列标注未下发');
ok(clickEl(window, rowOf('tdh')?.querySelector('.mj-overview-open')), '点击 tdh 进入配置');
await sleep(40);
ok(
  $(window, 'nav-cfg-mahjong-tdh-btn')?.classList.contains('active'),
  '进入配置后 tdh 叶高亮',
);
ok(tabs().length === 3, `广东推倒胡 3 个页签（实测 ${tabs().length}）`);
ok(keyCard('game.mahjong.tdh.enabled') !== null, 'tdh 变体开关键卡存在');
ok(keyCard('game.mahjong.enabled') === null, 'tdh 变体页无总闸卡');
ok(
  mjStatus()?.dataset.status === 'visible' && mjStatusText() === '当前已开放到大厅',
  'tdh 变体页只读状态=当前已开放到大厅',
);
ok(clickIf(window, 'nav-cfg-mahjong-overview-btn'), '返回麻将总览');
await sleep(40);
ok(tabs().length === 0 && keyCards('game.mahjong.enabled').length === 1, '返回总览仍唯一总闸卡');

// 变体页（2026-12-20）：不再渲染组头总闸卡，只保留本变体开关与页签。
ok(clickIf(window, 'nav-cfg-mahjong-xzdd-btn'), '点击血战变体叶');
await sleep(40);
ok(tabs().length === 3, `血战到底 3 个页签（实测 ${tabs().length}）`);
ok(activeTabText() === '场次开关', `血战默认=第一个有键页签（实测 ${activeTabText()}）`);
ok(keyCard('game.mahjong.enabled') === null, '变体页不再渲染麻将总闸卡');
ok(keyCard('game.mahjong.xzdd.enabled') !== null, '血战变体开关键卡存在');
ok(keyCard('game.mahjong.xzdd.freeRoomEnabled') !== null, '血战免费场键卡存在');
ok(
  $(window, 'nav-cfg-mahjong-xzdd-btn')?.classList.contains('active'),
  '血战域叶高亮（cfgUI.domainId=mahjong-xzdd）',
);
ok(clickIf(window, 'nav-cfg-mahjong-xlch-btn'), '点击血流变体叶');
await sleep(40);
ok(tabs().length === 3, `血流成河 3 个页签（实测 ${tabs().length}）`);
ok(activeTabText() === '场次开关', `血流默认=第一个有键页签（实测 ${activeTabText()}）`);
ok(keyCard('game.mahjong.enabled') === null, '变体页不再渲染麻将总闸卡');
ok(keyCard('game.mahjong.xlch.enabled') !== null, '血流变体开关键卡存在');
ok(keyCard('game.mahjong.xlch.freeRoomEnabled') !== null, '血流免费场键卡存在');
ok(
  $(window, 'nav-cfg-mahjong-xlch-btn')?.classList.contains('active'),
  '血流域叶高亮（cfgUI.domainId=mahjong-xlch）',
);
// S1 红中玩法两叶（2026-12-19）：可见、3 页签、开关键卡在位
ok($(window, 'nav-cfg-mahjong-xzdd_hz-btn') !== null, '存在红中血战变体叶 #nav-cfg-mahjong-xzdd_hz-btn');
ok($(window, 'nav-cfg-mahjong-xlch_hz-btn') !== null, '存在红中血流变体叶 #nav-cfg-mahjong-xlch_hz-btn');
ok(clickIf(window, 'nav-cfg-mahjong-xzdd_hz-btn'), '点击红中血战变体叶');
await sleep(40);
ok(tabs().length === 3, `红中血战 3 个页签（实测 ${tabs().length}）`);
ok(keyCard('game.mahjong.enabled') === null, '红中血战页无总闸卡');
ok(keyCard('game.mahjong.xzdd_hz.enabled') !== null, '红中血战变体开关键卡存在');
ok(clickIf(window, 'nav-cfg-mahjong-xlch_hz-btn'), '点击红中血流变体叶');
await sleep(40);
ok(tabs().length === 3, `红中血流 3 个页签（实测 ${tabs().length}）`);
ok(keyCard('game.mahjong.enabled') === null, '红中血流页无总闸卡');
ok(keyCard('game.mahjong.xlch_hz.enabled') !== null, '红中血流变体开关键卡存在');
// 遍历六变体：每页均无总闸卡且只读状态正确；最后停在 xlch_hz（供下方搜索清空回归）。
const MJ_STATUS_EXPECT = {
  xzdd: ['levels-empty', '档位表为空，大厅不会显示'],
  xlch: ['variant-off', '本变体开关已关闭，大厅不会显示'],
  xzdd_hz: ['rooms-off', '变体已开，但场次全关，大厅不会显示'],
  tdh: ['visible', '当前已开放到大厅'],
  sx: ['variant-off', '本变体开关已关闭，大厅不会显示'],
  ermj: ["variant-off", '本变体开关已关闭，大厅不会显示'],
  xlch_hz: ['levels-empty', '档位表为空，大厅不会显示'],
};
for (const v of ['xzdd', 'xlch', 'xzdd_hz', 'tdh', 'sx', 'xlch_hz', 'ermj']) {
  ok(clickIf(window, `nav-cfg-mahjong-${v}-btn`), `点击 ${v} 变体叶`);
  await sleep(40);
  ok(keyCard('game.mahjong.enabled') === null, `${v} 变体页无总闸卡`);
  ok(keyCard(`game.mahjong.${v}.enabled`) !== null, `${v} 变体开关键卡存在`);
  ok(tabs().length === 3, `${v} 3 页签（实测 ${tabs().length}）`);
  const [expStatus, expText] = MJ_STATUS_EXPECT[v];
  ok(
    mjStatus()?.dataset.status === expStatus && mjStatusText() === expText,
    `${v} 变体页只读状态=${expStatus}（实测 ${mjStatus()?.dataset.status} / ${mjStatusText()}）`,
  );
  ok(mjStatus()?.querySelector('input, select') == null, `${v} 变体页状态条只读无输入控件`);
}
// xzdd_hz「场次全关」引导到「场次开关」页签。
ok(clickIf(window, 'nav-cfg-mahjong-xzdd_hz-btn'), '点击红中血战检查场次引导');
await sleep(40);
ok(
  clickEl(window, mjStatus()?.querySelector('.mj-goto-rooms')),
  '点击去「场次开关」按钮',
);
await sleep(40);
ok(activeTabText() === '场次开关' && panel('rooms')?.hidden === false, '引导切到场次开关页签');
ok(clickIf(window, 'nav-cfg-mahjong-xlch_hz-btn'), '回到红中血流变体叶');
await sleep(40);
// 左树组标题行显示组头总闸状态（组头键不占叶）。
ok($(window, 'nav-group-mahjong')?.hidden === false, '组标题行可见');
ok($(window, 'nav-state-mahjong-group')?.textContent === '总闸开', '组标题行显示总闸状态');

// 搜索：总闸按只读组头卡渲染（醒目标题、跳总览），变体键为普通布尔行。
search.value = 'mahjong';
search.dispatchEvent(new window.Event('input', { bubbles: true }));
await sleep(40);
const searchedMaster = keyCard('game.mahjong.enabled');
ok(searchedMaster !== null, '搜索结果含组头总闸键');
ok(
  searchedMaster?.classList.contains('game-switch-card') === true,
  '搜索态总闸按组头卡渲染（非普通布尔行）',
);
ok(
  cardTitle(searchedMaster) === '麻将总开关（影响全部 7 个变体）',
  `搜索态总闸标题醒目（实测 ${cardTitle(searchedMaster)}）`,
);
ok(searchedMaster?.querySelector('input') === null, '搜索态总闸卡只读无 input');
ok(
  searchedMaster?.querySelector('.mj-goto-overview')?.textContent === '前往麻将总览',
  '搜索态总闸卡提供前往总览按钮',
);
const searchedXzdd = keyCard('game.mahjong.xzdd.enabled');
ok(searchedXzdd !== null, '搜索结果含血战变体开关');
ok(cardTitle(searchedXzdd) === '血战到底开关', '搜索态变体开关键为普通布尔行（与总闸可区分）');
search.value = '';
search.dispatchEvent(new window.Event('input', { bubbles: true }));
await sleep(40);
ok(tabs().length === 3, '清空搜索回到血流变体 3 页签');

// 搜索态只读总闸卡：点击「前往麻将总览」进入总览页。
search.value = 'mahjong';
search.dispatchEvent(new window.Event('input', { bubbles: true }));
await sleep(40);
ok(
  clickEl(window, keyCard('game.mahjong.enabled')?.querySelector('.mj-goto-overview')),
  '点击搜索态总闸卡前往麻将总览',
);
await sleep(40);
ok(
  $(window, 'nav-cfg-mahjong-overview-btn')?.classList.contains('active'),
  '搜索跳转后总览叶高亮',
);
ok(search.value === '', '搜索跳转后搜索框清空');
ok(
  keyCard('game.mahjong.enabled')?.querySelector('input[type="checkbox"]') != null,
  '跳转后总览总闸卡可编辑',
);

// 总闸切换：取消确认不写；PUT 失败回滚；成功确认文案含全部 6 变体并刷新全页状态。
const masterInput = () =>
  keyCard('game.mahjong.enabled')?.querySelector('input[type="checkbox"]');
state.confirmResult = false;
let mjMasterInput = masterInput();
mjMasterInput.checked = false;
mjMasterInput.dispatchEvent(new window.Event('change', { bubbles: true }));
await sleep(40);
ok(state.lastPut === null, '取消关闭总闸不发 PUT');
ok($(window, 'nav-state-mahjong-group')?.textContent === '总闸开', '取消关闭后组标题仍总闸开');
ok(masterInput()?.checked === true, '取消关闭后 checkbox 复位为开');

state.confirmResult = true;
state.putStatus = 500;
state.lastPut = null;
mjMasterInput = masterInput();
mjMasterInput.checked = false;
mjMasterInput.dispatchEvent(new window.Event('change', { bubbles: true }));
ok(
  await waitFor(
    () => state.lastPut !== null && masterInput()?.checked === true && masterInput()?.disabled === false,
  ),
  'PUT 失败后 checkbox/按钮回滚',
);
ok(
  state.lastPut?.key === 'game.mahjong.enabled' && state.lastPut?.value === false,
  'PUT 失败请求键与值正确',
);
ok($(window, 'nav-state-mahjong-group')?.textContent === '总闸开', 'PUT 失败后组标题仍总闸开');
ok(
  keyCard('game.mahjong.enabled')?.querySelector('.switch-val')?.textContent === '已开放',
  'PUT 失败后开关文案复位已开放',
);

state.putStatus = 200;
state.lastPut = null;
const confirmsBefore = state.confirms.length;
mjMasterInput = masterInput();
mjMasterInput.checked = false;
mjMasterInput.dispatchEvent(new window.Event('change', { bubbles: true }));
ok(
  await waitFor(
    () =>
      q(window, '.mj-overview-table .mj-overview-row[data-variant="tdh"]')?.dataset.visible ===
      'false',
  ),
  '关闭总闸后总览 tdh 行刷新为未开放',
);
ok($(window, 'nav-state-mahjong-group')?.textContent === '总闸关', '关闭总闸后组标题总闸关');
ok(
  state.lastPut?.key === 'game.mahjong.enabled' && state.lastPut?.value === false,
  '关闭总闸 PUT game.mahjong.enabled=false',
);
const offConfirm = state.confirms.slice(confirmsBefore).join('\n');
ok(
  offConfirm.includes('关闭「麻将总开关（影响全部 7 个变体）」？'),
  '关闭总闸确认标题含醒目总闸名',
);
ok(offConfirm.includes('关闭后全部 7 个麻将变体都将关闭'), '关闭总闸确认明确影响全部 7 个变体');
ok(
  qa(window, '.mj-overview-table .mj-overview-row').length === 7 &&
    qa(window, '.mj-overview-table .mj-overview-row').every(
      (r) => r.dataset.visible === 'false' && r.textContent.includes('总闸未开'),
    ),
  '关闭总闸后总览 7 行均标注总闸未开',
);
// 总闸关时变体页只读状态 + 去总览按钮；再回总览重新开启。
ok(clickIf(window, 'nav-cfg-mahjong-xzdd-btn'), '总闸关时点击血战变体叶');
await sleep(40);
ok(mjStatus()?.dataset.status === 'master-off', '总闸关时变体页状态=master-off');
ok(
  mjStatusText() === '麻将总闸已关闭，本变体当前不生效',
  '总闸关时变体页提示本变体当前不生效',
);
ok(clickEl(window, mjStatus()?.querySelector('.mj-goto-overview')), '点击去麻将总览按钮');
await sleep(40);
ok(
  $(window, 'nav-cfg-mahjong-overview-btn')?.classList.contains('active') && tabs().length === 0,
  '去麻将总览按钮返回总览页',
);
mjMasterInput = masterInput();
ok(mjMasterInput != null && mjMasterInput.checked === false, '重新查询重渲染后的总闸 checkbox');
mjMasterInput.checked = true;
mjMasterInput.dispatchEvent(new window.Event('change', { bubbles: true }));
ok(
  await waitFor(
    () =>
      q(window, '.mj-overview-table .mj-overview-row[data-variant="tdh"]')?.dataset.visible ===
      'true',
  ),
  '重新开启总闸后 tdh 行恢复已开放',
);
ok($(window, 'nav-state-mahjong-group')?.textContent === '总闸开', '重新开启总闸后组标题总闸开');

// 紧急止血（2026-12-28 起为 risk 域第一页签）：两键渲染 bool 复选框而非 JSON/文本输入；可保存。
ok(clickIf(window, 'nav-cfg-riskcfg-btn'), '点击风控安全域叶');
await sleep(60);
ok(tabs().some((b) => b.textContent === '紧急止血'), '风控安全域含紧急止血页签');
ok(clickEl(window, tabByText('紧急止血')), '点击紧急止血页签');
await sleep(40);
const mtCard = keyCard('site.maintenanceEnabled');
const regCard = keyCard('auth.registerEnabled');
ok(mtCard?.querySelector('input[type="checkbox"]') != null, '全站维护键渲染为 bool 复选框');
ok(regCard?.querySelector('input[type="checkbox"]') != null, '注册闸键渲染为 bool 复选框');
ok(
  mtCard?.querySelector('textarea') == null && mtCard?.querySelector('.text-input') == null,
  '全站维护键不是 JSON/文本输入',
);
ok(
  mtCard?.querySelector('input[type="checkbox"]')?.checked === false &&
    regCard?.querySelector('input[type="checkbox"]')?.checked === true,
  '两键初值来自快照（false / true）',
);
const mtInput = mtCard?.querySelector('input[type="checkbox"]');
// 草稿「还原」：改值后点还原应回到快照原值（不产生 PUT）
const regInput = regCard?.querySelector('input[type="checkbox"]');
if (regInput) {
  regInput.checked = false;
  regInput.dispatchEvent(new window.Event('change', { bubbles: true }));
  await sleep(20);
  const revertBtn = [...(keyCard('auth.registerEnabled')?.querySelectorAll('.row-actions button') ?? [])].find(
    (b) => b.textContent === '还原',
  );
  ok(clickEl(window, revertBtn), '点击注册闸草稿还原');
  await sleep(20);
  ok(
    keyCard('auth.registerEnabled')?.querySelector('input[type="checkbox"]')?.checked === true,
    '草稿还原回快照原值 true',
  );
}
if (mtInput) {
  mtInput.checked = true;
  mtInput.dispatchEvent(new window.Event('change', { bubbles: true }));
}
await sleep(20);
const mtSave = keyCard('site.maintenanceEnabled')?.querySelector('.row-actions .btn.primary');
ok(clickEl(window, mtSave), '点击全站维护保存');
ok(
  await waitFor(
    () => state.lastPut?.key === 'site.maintenanceEnabled' && state.lastPut?.value === true,
  ),
  'PUT 保存 site.maintenanceEnabled=true',
);

// 通用设置 IA（2026-12-28）：风控安全页签顺序、货币经济单页签、支付两页签、运行与清理、邀请码。
ok(clickIf(window, 'nav-cfg-riskcfg-btn'), '点击风控安全域叶（通用设置场景）');
await sleep(40);
ok(
  tabs().map((b) => b.textContent.trim()).join('/') === '紧急止血/设备与匹配风控/麻将风控检测/资金异常检测/客户端接入',
  `风控安全 5 页签顺序（实测 ${tabs().map((b) => b.textContent.trim()).join('/')}）`,
);
ok(activeTabText() === '紧急止血', `风控安全默认页签=紧急止血（实测 ${activeTabText()}）`);
ok(keyCard('risk.deviceBindingEnabled') === null && panel('deviceMatch')?.querySelector('[data-key="risk.deviceLimit"]') !== null, '设备限制键位于 deviceMatch 面板（非当前页签仍渲染）');
ok(clickEl(window, tabByText('资金异常检测')), '点击资金异常检测页签');
await sleep(40);
ok(
  panel('fundScan')?.querySelector('[data-key="risk.fund.pairWinRateThreshold"]') !== null &&
    panel('fundScan')?.querySelector('[data-key="risk.fund.window7dDays"]') !== null,
  '资金异常检测页签渲染 C3 阈值键（pairWinRateThreshold/window7dDays）',
);
ok(clickIf(window, 'nav-cfg-economy-btn'), '点击货币经济叶');
await sleep(40);
ok(tabs().length === 0 && q(window, '#settings-rows h3.settings-section')?.textContent === '经济与救助', '货币经济单页签标题=经济与救助');
ok(keyCard('currency.signupGrant') !== null, '货币经济键渲染');
ok(clickIf(window, 'nav-cfg-paycfg-btn'), '点击支付与提现叶');
await sleep(40);
ok(tabs().map((b) => b.textContent.trim()).join('/') === '充值/提现', '支付与提现 2 页签 充值/提现');
ok(clickIf(window, 'nav-cfg-runtime-btn'), '点击运行与清理叶');
await sleep(40);
ok(tabs().map((b) => b.textContent.trim()).join('/') === '运行节奏/保留与清理', '运行与清理 2 页签');
ok(keyCard('room.matchScanIntervalMs') !== null && panel('retention')?.querySelector('[data-key="record.retentionDays"]') !== null, '运行与清理键归属正确');
ok(clickIf(window, 'nav-cfg-invite-btn'), '点击邀请码叶');
await sleep(40);
ok(tabs().length === 0 && q(window, '#settings-rows h3.settings-section')?.textContent === '注册邀请码', '邀请码单页签标题=注册邀请码');
ok(keyCard('agent.inviteEnabled') !== null, '邀请码键渲染');

// 单页签域：无页签条
clickIf(window, 'nav-cfg-dataad-btn');
await sleep(60);
ok(tabs().length === 0, '广告域（单页签）无页签条');
ok(keyCard('ad.reliefAdpid') !== null, '广告键行渲染');
ok(
  q(window, '#settings-rows h3.settings-section')?.textContent === '广告位',
  '单页签域保留分区标题（广告位）',
);

// 无总闸键快照：总览叶隐藏，变体页 master-off 不出「去麻将总览」死按钮。
const noMasterSnapshot = { ...SNAPSHOT };
delete noMasterSnapshot['game.mahjong.enabled'];
const noMaster = makeDom(noMasterSnapshot);
const w2 = noMaster.window;
ok(await waitFor(() => q(w2, '#settings-rows [data-key]')), '无总闸快照：首屏渲染落定');
ok($(w2, 'nav-cfg-mahjong-overview-btn')?.hidden === true, '无总闸快照：总览叶隐藏');
ok(
  await waitFor(() => $(w2, 'nav-cfg-mahjong-xzdd-btn')?.hidden === false),
  '无总闸快照：血战叶可见',
);
clickIf(w2, 'nav-cfg-mahjong-xzdd-btn');
ok(
  await waitFor(() => q(w2, '#settings-rows .mj-variant-status') !== null),
  '无总闸快照：血战页渲染状态条',
);
const noMasterStatus = q(w2, '#settings-rows .mj-variant-status');
ok(noMasterStatus?.dataset.status === 'master-off', '无总闸快照：血战页状态=master-off');
ok(
  noMasterStatus?.querySelector('.mj-variant-status-text')?.textContent ===
    '麻将总闸已关闭，本变体当前不生效',
  '无总闸快照：master-off 文案',
);
ok(
  noMasterStatus?.querySelector('.mj-goto-overview') == null,
  '无总闸快照：不出「去麻将总览」死按钮',
);
ok(noMaster.errors.length === 0, `无总闸快照：零异常（实测 ${noMaster.errors.length}）`);

// 场次页签全部键未下发：rooms-off 状态不渲染「去『场次开关』」死按钮。
const noRoomsKeysSnapshot = { ...SNAPSHOT };
delete noRoomsKeysSnapshot['game.mahjong.xzdd_hz.freeRoomEnabled'];
const noRoomsKeys = makeDom(noRoomsKeysSnapshot);
const w3 = noRoomsKeys.window;
ok(await waitFor(() => $(w3, 'nav-cfg-mahjong-xzdd_hz-btn')?.hidden === false), '无场次键快照：红中血战叶可见');
clickIf(w3, 'nav-cfg-mahjong-xzdd_hz-btn');
ok(
  await waitFor(() => q(w3, '#settings-rows .mj-variant-status') !== null),
  '无场次键快照：红中血战页渲染状态条',
);
const noRoomsStatus = q(w3, '#settings-rows .mj-variant-status');
ok(noRoomsStatus?.dataset.status === 'rooms-off', '无场次键快照：状态=rooms-off');
ok(
  noRoomsStatus?.querySelector('.mj-variant-status-text')?.textContent ===
    '变体已开，但场次全关，大厅不会显示',
  '无场次键快照：rooms-off 文案',
);
ok(
  noRoomsStatus?.querySelector('.mj-goto-rooms') == null,
  '无场次键快照：不出「去『场次开关』」死按钮',
);
ok(noRoomsKeys.errors.length === 0, `无场次键快照：零异常（实测 ${noRoomsKeys.errors.length}）`);

ok(errors.length === 0, `零运行时异常（实测 ${errors.length}）`);
ok(unhandled.length === 0, `零未处理 rejection（实测 ${unhandled.length}）`);

if (failures.length) {
  console.error(`admin config tabs probe: ${failures.length} FAILED`);
  process.exit(1);
}
console.log('admin config tabs probe: all checks passed');
