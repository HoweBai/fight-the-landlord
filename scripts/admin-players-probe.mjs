#!/usr/bin/env node
/**
 * 玩家管理页真 DOM 探针（2026-10-22）。
 * jsdom 加载 admin/index.html + app.js，桩 fetch/sessionStorage；覆盖：
 * 汇总/列表/批量列/筛选/详情/封禁/角色收面/零异常。
 * 运行：node scripts/admin-players-probe.mjs（从仓库根执行）。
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
const $ = (w, id) => w.document.getElementById(id);
const click = (w, id) => $(w, id).dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
const json = (status, body) => ({ status, json: async () => body });
const resetRequests = [];
const clearMarkerRequests = [];
let unbindMarker = { deviceId: 'd-old', remainingTtlMs: 6 * 86400000 };
let riskBinding = { deviceId: 'd1', boundAt: 1760000000000 };
const payRefundRows = [
  { refundNo: 'rf_unknown_test', orderNo: 'pay_1', userId: 'u1', coins: 600, status: 'approved', reason: '测试', reviewedBy: null, reviewedAt: null, refundedAt: null, createdAt: 1761000000000, lastError: 'unknown: fetch failed', channelRefundNo: null },
  { refundNo: 'rf_normal_test', orderNo: 'pay_2', userId: 'u1', coins: 600, status: 'approved', reason: '测试2', reviewedBy: null, reviewedAt: null, refundedAt: null, createdAt: 1761000000000, lastError: null, channelRefundNo: null },
];

const players = [{
  userId: 'u1', phone: '13800000001', nickname: '阿明', status: 'active',
  createdAt: 1760000000000, lastActiveAt: 1761000000000, online: true,
  deviceCount: 2, games: 10, wins: 6, lastGameAt: 1761000000000, riskStatus: 'open',
}];

function makeDom(role, options = {}) {
  const errors = [];
  const logoutRequests = [];
  const refundReviewRequests = [];
  const payRefundRequests = [];
  const orphanRequests = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => errors.push(String(e.message ?? e)));
  const dom = new JSDOM(html, {
    url: 'https://localhost/admin/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc,
  });
  const { window } = dom;
  window.addEventListener('error', (e) => errors.push(String(e.message)));
  window.confirm = () => true;
  window.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (opts.method === 'POST' && /\/api\/admin\/pay\/refunds\/[^/]+\/review$/.test(u)) {
      refundReviewRequests.push({ method: opts.method, url: u, body: opts.body ?? null });
      const refundNo = decodeURIComponent(u.split('/').slice(-2)[0] ?? '');
      return json(200, { code: 0, data: { refundNo, status: 'rejected' } });
    }
    if ((!opts.method || opts.method === 'GET') && u.startsWith('/api/admin/pay/refunds')) {
      payRefundRequests.push(u);
      return json(200, { code: 0, data: { items: payRefundRows } });
    }
    if (u.startsWith('/api/admin/wallet/reconcile/orphans')) {
      orphanRequests.push(u);
      return json(200, {
        code: 0,
        data: {
          freshnessWindowMinutes: 15,
          includeFresh: false,
          orphanBindings: { total: 0, items: [], truncated: false },
          orphanWallets: { total: 0, items: [], truncated: false },
        },
      });
    }
    if (opts.method === 'POST' && u === '/api/admin/logout') {
      logoutRequests.push({
        url: u,
        method: opts.method,
        authorization: opts.headers?.authorization ?? opts.headers?.Authorization ?? null,
        body: opts.body ?? null,
      });
      const resp = options.logoutResponse ?? { status: 200, body: { code: 0, data: null } };
      if (resp === 'network') throw new Error('network down');
      return json(resp.status, resp.body);
    }
    if (opts.method === 'DELETE' && u.includes('/device-unbind-marker')) {
      clearMarkerRequests.push({ url: u, method: opts.method });
      unbindMarker = null;
      return json(200, { code: 0, data: { ok: true } });
    }
    if (opts.method === 'DELETE' && u.includes('/device-binding')) return json(200, { code: 0, data: { ok: true } });
    if (opts.method === 'POST' && /\/api\/admin\/users\/[^/]+\/reset-password$/.test(u)) {
      resetRequests.push(u);
      return json(200, { code: 0, data: { password: 'initPass1234' } });
    }
    if (u.startsWith('/api/admin/config')) return json(200, { code: 0, data: { config: {}, version: 0 } });
    if (u.startsWith('/api/admin/players/') && u.includes('/games')) {
      return json(200, { code: 0, data: { items: [
        { recordId: 9, gameType: 'doudizhu', playerCount: 2, mode: 'gold', baseScore: 15, role: 'landlord', won: true, scoreChange: 30, moneyDelta: 30, endedAt: 1761120000000 },
        { recordId: 8, gameType: 'paodekuai', mode: 'gold', baseScore: 15, role: null, won: true, scoreChange: 30, moneyDelta: 30, endedAt: 1761110000000 },
        { recordId: 7, gameType: 'doudizhu', mode: 'gold', baseScore: 80, role: 'landlord', won: true, scoreChange: 160, moneyDelta: 160, endedAt: 1761000000000 },
        { recordId: 6, gameType: 'mahjong', playerCount: 2, variant: 'ermj', mode: 'gold', baseScore: 15, role: null, won: true, scoreChange: 20, moneyDelta: 20, endedAt: 1760990000000 },
      ] } });
    }
    if (u.startsWith('/api/admin/players')) return json(200, {
      code: 0,
      data: {
        items: $players(), page: 1, pageSize: 20, total: 1,
        summary: { totalPlayers: 1, onlineNow: 1, newToday: 1, new7d: 1, active7d: 1, active30d: 1, inactive14d: 0, inactive30d: 0, neverActive: 0 },
      },
    });
    if (u.startsWith('/api/admin/wallet/accounts/batch')) return json(200, { code: 0, data: { accounts: [{ userId: 'u1', balance: 120, exists: true }] } });
    if (u.startsWith('/api/admin/pay/players/summary')) return json(200, { code: 0, data: { players: [{ userId: 'u1', rechargeCount: 2, rechargeFen: 1200, lastRechargeAt: 1761000000000 }] } });
    if (u.startsWith('/api/admin/users/')) return json(200, { code: 0, data: { userId: 'u1', phone: '13800000001', nickname: '阿明', status: 'active', createdAt: 1760000000000, online: true } });
    if (u.startsWith('/api/admin/risk/users/')) return json(200, { code: 0, data: { accountStatus: 'active', limitSource: null, bannedFlagPresent: false, stats: { games: 10, wins: 6, winRate: 0.6, deviceCount: 2 }, devices: [{ deviceId: 'd1', firstSeenAt: 1760000000000, lastSeenAt: 1761000000000, others: [] }], entries: [], hits: { sameIp: 0, sameDevice: 1 }, binding: riskBinding, unbindMarker } });
    if (u.startsWith('/api/admin/wallet/accounts/')) return json(200, { code: 0, data: { balance: 120, recentFlows: [] } });
    if (u.startsWith('/api/admin/pay/orders')) return json(200, { code: 0, data: { items: [{ orderNo: 'o1', amountFen: 600, status: 'credited', creditedAt: 1761000000000 }], nextCursor: null } });
    if (u.startsWith('/api/admin/risk/actions')) return json(200, { code: 0, data: { ok: true } });
    return json(200, { code: 0, data: {} });
  };
  window.sessionStorage.setItem('ftl-admin-token', 't');
  window.sessionStorage.setItem('ftl-admin-username', 'admin');
  window.sessionStorage.setItem('ftl-admin-role', role);
  window.eval(appJs);
  return { window, errors, logoutRequests, refundReviewRequests, payRefundRequests, orphanRequests };
}

// 列表桩可被筛选测试改写
let playerRows = players;
function $players() {
  return playerRows;
}

const { window, errors, refundReviewRequests, payRefundRequests } = makeDom('super_admin');
await sleep(50);
ok($(window, 'nav-players-btn') !== null, '玩家叶存在');
click(window, 'nav-players-btn');
await sleep(60);
ok($(window, 'players-view').hidden === false, '玩家视图显示');
ok($(window, 'pl-summary').textContent.includes('总玩家'), '汇总卡片渲染');
ok($(window, 'pl-body').children.length === 1, '列表行渲染');
const rowText = $(window, 'pl-body').textContent;
ok(rowText.includes('13800000001') && rowText.includes('120') && rowText.includes('12.00'), '列表含手机号/余额/充值');

// 筛选 → 空结果
playerRows = [];
$(window, 'pl-status').value = 'banned';
click(window, 'pl-search-btn');
await sleep(40);
ok($(window, 'pl-empty').textContent.includes('没有匹配'), '筛选空结果显示空态');
ok(errors.length === 0, `super_admin 零运行时异常（实测 ${errors.length}）`);

// 恢复 → 详情 → 封禁
playerRows = players;
$(window, 'pl-status').value = '';
click(window, 'pl-search-btn');
await sleep(40);
$(window, 'pl-body').querySelector('button').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
await sleep(60);
ok($(window, 'pl-detail').hidden === false, '详情面板打开');
ok($(window, 'pl-detail-body').textContent.includes('余额'), '详情含余额');
ok($(window, 'pl-detail-body').textContent.includes('最近对局'), '详情含最近对局');
const recentTable = [...$(window, 'pl-detail-body').querySelectorAll('table')].find(
  (t) => t.textContent.includes('玩法') && t.textContent.includes('身份'),
);
const pdkRow = recentTable === undefined
  ? undefined
  : [...recentTable.querySelectorAll('tbody tr')].find((tr) => tr.cells[0]?.textContent === '跑得快');
ok(pdkRow !== undefined, '最近对局表含“玩法”列且渲染跑得快行');
const ddz2Row = recentTable === undefined
  ? undefined
  : [...recentTable.querySelectorAll('tbody tr')].find((tr) => tr.cells[0]?.textContent === '斗地主（2 人）');
ok(ddz2Row !== undefined, '最近对局表区分渲染斗地主（2 人）行');
const mjRow = recentTable === undefined
  ? undefined
  : [...recentTable.querySelectorAll('tbody tr')].find((tr) => tr.cells[0]?.textContent === '麻将·二人麻将（2 人）');
ok(mjRow !== undefined, '最近对局表渲染麻将变体/人数标签');
ok($(window, 'pl-detail-body').textContent.includes('全部玩法合计'), '详情合计文案为全部玩法');
ok(pdkRow?.cells[3]?.textContent === '—', `跑得快行身份列显示 —（实测 ${pdkRow?.cells[3]?.textContent}）`);
const unbindBtn = [...$(window, 'pl-detail-body').querySelectorAll('button')].find((b) => b.textContent === '解绑设备');
ok(unbindBtn !== undefined, '已绑定设备时显示解绑按钮');
unbindBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
await sleep(60);
ok($(window, 'status').textContent.includes('已解绑设备'), '解绑成功提示');
// 第十四批：解绑标记展示 + 清除手柄（不依赖 binding；只清标记）
ok(
  $(window, 'pl-detail-body').textContent.includes('旧设备解绑标记') &&
    $(window, 'pl-detail-body').textContent.includes('d-old') &&
    $(window, 'pl-detail-body').textContent.includes('6 天'),
  '玩家详情展示旧设备解绑标记与剩余 TTL',
);
const clearMarkerBtn = [...$(window, 'pl-detail-body').querySelectorAll('button')].find(
  (b) => b.textContent === '清除解绑标记',
);
ok(clearMarkerBtn !== undefined, '有解绑标记时显示清除按钮');
window.confirm = () => false;
clearMarkerBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
await sleep(30);
ok(clearMarkerRequests.length === 0, '取消二次确认不发送清除解绑标记请求');
window.confirm = () => true;
clearMarkerBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
await sleep(60);
ok(
  clearMarkerRequests.length === 1 && clearMarkerRequests[0].url.endsWith('/api/admin/risk/users/u1/device-unbind-marker'),
  `清除解绑标记请求路径正确（实测 ${JSON.stringify(clearMarkerRequests)}）`,
);
ok($(window, 'status').textContent.includes('已提交清除解绑标记'), '清除解绑标记成功提示为已提交（请刷新核实）');
ok(!$(window, 'pl-detail-body').textContent.includes('旧设备解绑标记'), '清除后重拉详情不再显示标记');
ok(
  [...$(window, 'pl-detail-body').querySelectorAll('button')].every((b) => b.textContent !== '清除解绑标记'),
  '清除后重拉详情不再显示清除解绑标记按钮',
);
// binding=null + 有标记 + TTL 未知：仍显示标记与清除按钮（设计阻断 #3 原始场景）
riskBinding = null;
unbindMarker = { deviceId: 'd-old', remainingTtlMs: null };
$(window, 'pl-body').querySelector('button').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
await sleep(60);
ok(
  $(window, 'pl-detail-body').textContent.includes('旧设备解绑标记') &&
    $(window, 'pl-detail-body').textContent.includes('d-old'),
  'binding=null 且有标记时玩家详情仍显示旧设备解绑标记',
);
ok(
  [...$(window, 'pl-detail-body').querySelectorAll('button')].some((b) => b.textContent === '清除解绑标记'),
  'binding=null 且有标记时仍显示清除解绑标记按钮',
);
ok($(window, 'pl-detail-body').textContent.includes('TTL 未知/已过期'), 'remainingTtlMs=null 显示 TTL 未知/已过期');

// 账号安全闭环：重置密码 → 确认 → 一次性初始密码展示 → 返回/重开清空
const resetBtn = [...$(window, 'pl-detail-body').querySelectorAll('button')].find((b) => b.textContent === '重置密码');
ok(resetBtn !== undefined, '玩家详情提供「重置密码」按钮（super_admin/operator）');
window.confirm = () => false;
resetBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
await sleep(30);
ok(resetRequests.length === 0, '取消二次确认不发送重置请求');
window.confirm = () => true;
resetBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
await sleep(60);
ok(resetRequests.length === 1 && resetRequests[0].endsWith('/api/admin/users/u1/reset-password'), `重置请求路径正确（实测 ${JSON.stringify(resetRequests)}）`);
const secret = $(window, 'pl-password-secret');
ok(secret.hidden === false, '重置成功后一次性密码容器显示');
ok(secret.textContent.includes('initPass1234'), '一次性初始密码展示');
ok(secret.textContent.includes('仅显示一次') && secret.textContent.includes('首次登录') && secret.textContent.includes('解绑设备'), '展示一次性/首登改密/换机解绑提示');
click(window, 'pl-back-btn');
await sleep(20);
ok($(window, 'pl-detail').hidden === true, '返回列表隐藏详情');
ok(secret.hidden === true && secret.textContent === '', '返回列表清空一次性密码（仅展示一次）');
$(window, 'pl-body').querySelector('button').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
await sleep(60);
ok(secret.hidden === true && secret.textContent === '', '重新打开详情不残留旧密码');

const actionBtn = [...$(window, 'pl-detail-body').querySelectorAll('button')].find((b) => b.textContent === '封禁');
actionBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
await sleep(20);
ok($(window, 'modal').hidden === false, '封禁确认弹窗打开');
$(window, 'modal-input').value = '测试封禁';
click(window, 'modal-ok');
await sleep(60);
ok($(window, 'status').textContent.includes('已封禁'), '封禁成功提示');

// 第十五批 S1：退款 unknown 驳回强警示 + 确认字段 + note 必填（取消不发请求）
{
  const findRejectBtn = (refundNo) => {
    const tr = [...$(window, 'rf-body').querySelectorAll('tr')].find((r) => r.textContent.includes(refundNo));
    return tr === undefined ? undefined : [...tr.querySelectorAll('button')].find((b) => b.textContent === '驳回');
  };
  click(window, 'nav-pay-refunds-btn');
  await sleep(80);
  ok(payRefundRequests.length === 1, `退款视图加载请求恰 1 次（实测 ${payRefundRequests.length}）`);
  ok($(window, 'rf-body').children.length === 2, '退款列表渲染两行');
  const unknownReject = findRejectBtn('rf_unknown_test');
  ok(unknownReject !== undefined, 'unknown 行提供驳回按钮');
  unknownReject.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await sleep(20);
  ok($(window, 'modal').hidden === false, 'unknown 行驳回打开强警示弹窗');
  ok(
    $(window, 'modal-title').textContent.includes('unknown: 需先核渠道') &&
      $(window, 'modal-desc').textContent.includes('渠道结果未知') &&
      $(window, 'modal-desc').textContent.includes('驳回=回滚冻结=可能双付') &&
      $(window, 'modal-ok').textContent === '已核渠道，确认驳回',
    'unknown 驳回弹窗含强警示与确认按钮文案',
  );
  click(window, 'modal-cancel');
  await sleep(20);
  ok(refundReviewRequests.length === 0, 'unknown 驳回取消 → 零请求');

  findRejectBtn('rf_unknown_test').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await sleep(20);
  $(window, 'modal-input').value = '';
  click(window, 'modal-ok');
  await sleep(30);
  ok(
    refundReviewRequests.length === 0 && $(window, 'status').textContent.includes('请填写核对说明'),
    'unknown 驳回空白 note → 拦截提示且零请求',
  );

  findRejectBtn('rf_unknown_test').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await sleep(20);
  $(window, 'modal-input').value = '已核商户后台未退款';
  click(window, 'modal-ok');
  await sleep(60);
  ok(
    refundReviewRequests.length === 1 &&
      refundReviewRequests[0].url.endsWith('/api/admin/pay/refunds/rf_unknown_test/review') &&
      JSON.stringify(JSON.parse(refundReviewRequests[0].body)) ===
        JSON.stringify({ action: 'reject', note: '已核商户后台未退款', confirmUnknownRisk: true }),
    `unknown 确认驳回请求体逐字（实测 ${JSON.stringify(refundReviewRequests[0])}）`,
  );

  const normalReject = findRejectBtn('rf_normal_test');
  ok(normalReject !== undefined, '普通行提供驳回按钮');
  normalReject.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await sleep(20);
  $(window, 'modal-input').value = '普通驳回';
  click(window, 'modal-ok');
  await sleep(60);
  ok(
    refundReviewRequests.length === 2 &&
      JSON.stringify(JSON.parse(refundReviewRequests[1].body)) ===
        JSON.stringify({ action: 'reject', note: '普通驳回' }),
    `普通行驳回不带 confirmUnknownRisk（实测 ${JSON.stringify(refundReviewRequests[1])}）`,
  );
  ok(errors.length === 0, `退款 unknown 探针零运行时异常（实测 ${errors.length}）`);
}

// operator 可见「重置密码」入口（角色门面）
const oper = makeDom('operator');
await sleep(50);
ok(oper.orphanRequests.length === 0, `operator 默认不落财务视图 → boot 零孤儿请求（实测 ${oper.orphanRequests.length}）`);
click(oper.window, 'nav-players-btn');
await sleep(60);
$(oper.window, 'pl-body').querySelector('button').dispatchEvent(new oper.window.MouseEvent('click', { bubbles: true }));
await sleep(60);
ok(
  [...$(oper.window, 'pl-detail-body').querySelectorAll('button')].some((b) => b.textContent === '重置密码'),
  'operator 玩家详情可见「重置密码」按钮',
);
ok(oper.errors.length === 0, `operator 零运行时异常（实测 ${oper.errors.length}）`);
click(oper.window, 'nav-finance-btn');
await sleep(80);
ok(oper.orphanRequests.length === 1, `operator 显式进财务视图 ⇒ 孤儿请求恰 1 次（实测 ${oper.orphanRequests.length}）`);
ok($(oper.window, 'rec-orphans-btn').hidden === false && $(oper.window, 'rec-orphans-export-btn').hidden === false, 'operator 可见孤儿查询/导出按钮');
ok($(oper.window, 'rec-orphans-fresh').closest('label').hidden === false, 'operator 可见孤儿 fresh 复选框 label');

// finance 收面（默认落财务视图，boot 即拉孤儿只读面板）
const fin = makeDom('finance');
await sleep(80);
ok($(fin.window, 'nav-players-btn').hidden === true, 'finance 无玩家叶');
ok(fin.orphanRequests.length === 1, `finance boot 孤儿请求恰 1 次（实测 ${fin.orphanRequests.length}）`);
ok($(fin.window, 'rec-orphans-btn').hidden === false && $(fin.window, 'rec-orphans-export-btn').hidden === false, 'finance 可见孤儿查询/导出按钮');
ok($(fin.window, 'rec-orphans-fresh').closest('label').hidden === false, 'finance 可见孤儿 fresh 复选框 label');
ok(fin.errors.length === 0, `finance 零运行时异常（实测 ${fin.errors.length}）`);

// viewer：财务视图可见但孤儿区无权限（UI 门面；服务端 policy 403 权威）
const viewer = makeDom('viewer');
await sleep(80);
ok(viewer.orphanRequests.length === 0, `viewer 无权限 → 零孤儿请求（实测 ${viewer.orphanRequests.length}）`);
ok(
  $(viewer.window, 'rec-orphans-btn').hidden === true &&
    $(viewer.window, 'rec-orphans-export-btn').hidden === true &&
    $(viewer.window, 'rec-orphans-fresh').closest('label').hidden === true,
  'viewer 孤儿查询/导出按钮与 fresh label 隐藏',
);
ok($(viewer.window, 'rec-orphans-counts').textContent.includes('无权查看孤儿对账'), 'viewer 孤儿区显示无权限文案');
click(viewer.window, 'logout-btn');
await sleep(60);
ok(
  $(viewer.window, 'rec-orphans-btn').hidden === true &&
    $(viewer.window, 'rec-orphans-export-btn').hidden === true &&
    $(viewer.window, 'rec-orphans-fresh').closest('label').hidden === true &&
    $(viewer.window, 'rec-orphans-counts').textContent.includes('CSV 同查询固定 limit=50（非全量）'),
  'viewer 登出复位（resetFinance）后按钮/label 仍隐藏且提示含 CSV limit 说明',
);
ok(viewer.errors.length === 0, `viewer 零运行时异常（实测 ${viewer.errors.length}）`);

// 第七批：管理端服务端登出（200/401/503/网络失败四态）
const LOGOUT_WARN_FULL = '本地已退出；服务端注销未确认，原令牌将在有效期后失效；如需立即失效请重置口令/停用账号或 hatch';
for (const [label, logoutResponse, expectWarn] of [
  ['200 成功', { status: 200, body: { code: 0, data: null } }, false],
  ['401 令牌已失效', { status: 401, body: { code: 10005, message: 'Invalid or expired admin token', data: null } }, false],
  ['503 服务端故障', { status: 503, body: { code: 10007, message: '服务暂时不可用，请稍后重试', data: null } }, true],
  ['网络失败', 'network', true],
]) {
  const dom = makeDom('super_admin', { logoutResponse });
  await sleep(60); // 等初始加载落定
  click(dom.window, 'logout-btn');
  await sleep(40);
  ok(dom.logoutRequests.length === 1, `登出[${label}] 恰发 1 次请求（实测 ${dom.logoutRequests.length}）`);
  ok(
    dom.logoutRequests[0]?.method === 'POST' &&
      dom.logoutRequests[0]?.url === '/api/admin/logout' &&
      dom.logoutRequests[0]?.authorization === 'Bearer t' &&
      dom.logoutRequests[0]?.body === '{}',
    `登出[${label}] 方法/路径/Authorization/body 正确（实测 ${JSON.stringify(dom.logoutRequests[0])}）`,
  );
  ok(dom.window.sessionStorage.getItem('ftl-admin-token') === null, `登出[${label}] 清 token`);
  ok(
    dom.window.sessionStorage.getItem('ftl-admin-username') === null &&
      dom.window.sessionStorage.getItem('ftl-admin-role') === null,
    `登出[${label}] 清 username/role`,
  );
  ok($(dom.window, 'login-view').hidden === false, `登出[${label}] 回登录视图`);
  ok($(dom.window, 'logout-btn').hidden === true, `登出[${label}] 隐藏退出按钮`);
  const statusEl = $(dom.window, 'status');
  if (expectWarn) {
    ok(statusEl.textContent === LOGOUT_WARN_FULL, `登出[${label}] 完整 warn 文案（实测 ${JSON.stringify(statusEl.textContent)}）`);
    ok(statusEl.dataset.kind === 'warn', `登出[${label}] 提示 kind=warn（实测 ${statusEl.dataset.kind}）`);
  } else {
    ok(statusEl.textContent.includes('已退出'), `登出[${label}] 提示「已退出」（实测 ${JSON.stringify(statusEl.textContent)}）`);
    ok(statusEl.dataset.kind !== 'warn', `登出[${label}] 非 warn 提示（实测 ${statusEl.dataset.kind}）`);
  }
  ok(dom.errors.length === 0, `登出[${label}] 零运行时异常（实测 ${dom.errors.length}）`);
}

ok(unhandled.length === 0, `零 unhandledRejection（实测 ${unhandled.length}）`);

if (failures.length) {
  console.error(`\nadmin players probe: ${failures.length} FAILED`);
  process.exit(1);
}
console.log('\nadmin players probe: all checks passed');
