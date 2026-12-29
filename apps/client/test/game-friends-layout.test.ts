/**
 * Task 6：好友房弹层双栏布局、山西规则分组折叠与重置。
 *
 * 判据：
 *  ① 双栏结构：左「创建房间」/ 右「加入房间」+ 房间列表；创建按钮为主按钮；
 *  ② 山西高级数值默认折叠，toggle 展开/收起且值不丢；
 *  ③ 创建 payload 仍带全部 sxRules 字段（高级区需先展开再编辑）；
 *  ④ 重置恢复**后台全局规则**（夹具值明显不同于 DEFAULT_SX_RULES，防恒真）；
 *  ⑤ 非 sx 不渲染规则表单/重置/折叠；
 *  ⑥ 源码级布局声明 + 正负对照，既有锚点保留。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';
import {
  mahjongRulesClientView,
  parseMahjongRules,
  type RoomInfo,
} from '@fight-the-landlord/protocol';
import GamePage from '../src/pages/game/game.vue';
import { useGameStore, type ClientConfigState } from '../src/stores/game';
import { startGameSession, stopGameSession } from '../src/composables/useGameSession';
import { clearSession } from '../src/net/storage';
import { clientConfig } from '../src/config';
import { collectSourceFiles, stripComments } from './helpers/source-scan';
import { FakeSocket } from './helpers/fake-socket';

let pinia: ReturnType<typeof createPinia>;
let wrappers: VueWrapper[] = [];

function flat(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function ok(body: unknown) {
  return { ok: true, status: 200, text: async () => JSON.stringify(body) };
}

function roomFixture(code: string, over: Partial<RoomInfo> = {}): RoomInfo {
  return {
    code,
    mode: 'practice',
    status: 'waiting',
    playerCount: 1,
    maxPlayers: 4,
    baseScore: 15,
    gameType: 'mahjong',
    variant: 'sx',
    ...over,
  };
}

function sxViewNonDefault() {
  return mahjongRulesClientView(
    parseMahjongRules({
      preset: 'shanxi',
      sx: {
        tingMode: 'required',
        lackMode: 'requireOne',
        drawWallStacks: 5,
        gangScores: { melded: 2, added: 3, concealed: 4 },
      },
    }),
  );
}

function sxConfig(): ClientConfigState {
  const rules = sxViewNonDefault();
  const levels = [{ name: '山西场', baseScore: 15 }];
  const variant = (entryMultiplier: number, enabled: boolean, mahjongRules?: unknown) => ({
    enabled,
    entryMultiplier,
    baseScoreLevels: levels,
    freeRoomEnabled: true,
    goldRoomEnabled: false,
    friendRoomEnabled: true,
    ...(mahjongRules ? { mahjongRules } : {}),
  });
  return {
    baseScoreLevels: [],
    friendRoomEnabled: true,
    freeRoomEnabled: true,
    goldRoomEnabled: false,
    reliefEnabled: false,
    reliefAdpid: '',
    entryMultiplier: 10,
    rechargeEnabled: false,
    withdrawEnabled: false,
    coinPerYuan: null,
    rechargePackages: [],
    withdrawMinCoins: null,
    withdrawMaxCoinsPerOrder: null,
    withdrawDailyMaxCoins: null,
    withdrawReAuthEnabled: false,
    version: 5,
    mahjongRulesByVariant: { sx: rules },
    games: {
      mahjong: {
        enabled: true,
        supportedPlayerCounts: [4],
        defaultPlayerCount: 4,
        baseScoreLevels: levels,
        freeRoomEnabled: true,
        goldRoomEnabled: false,
        friendRoomEnabled: true,
        entryMultiplier: 10,
        variants: {
          xzdd: variant(10, true),
          xlch: variant(10, false),
          tdh: variant(10, false),
          sx: variant(10, true, rules),
        },
      },
    },
  } as ClientConfigState;
}

interface FetchCall {
  url: string;
  init?: RequestInit;
}

function ddzConfig(): ClientConfigState {
  const cfg = sxConfig();
  return {
    ...cfg,
    games: {
      ...cfg.games!,
      doudizhu: {
        enabled: true,
        supportedPlayerCounts: [3],
        defaultPlayerCount: 3,
        baseScoreLevels: [{ name: '场', baseScore: 15 }],
        freeRoomEnabled: true,
        goldRoomEnabled: false,
        friendRoomEnabled: true,
        entryMultiplier: 10,
      },
    },
  } as ClientConfigState;
}

function stubFetch(): FetchCall[] {
  const calls: FetchCall[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.includes('/card-counter/status')) {
        return ok({ code: 0, data: { credits: 0, passExpiresAt: null } });
      }
      if (init?.method === 'POST' && url.includes('/join')) {
        return ok({ code: 0, data: roomFixture('SXNEW1') });
      }
      if (init?.method === 'POST') {
        return ok({ code: 0, data: roomFixture('SXNEW1') });
      }
      return ok({ code: 0, data: [] });
    }),
  );
  return calls;
}

function setupStore(mode: { id: 'mahjong'; variant: 'sx' | 'xzdd' }) {
  const store = useGameStore();
  store.setClientConfig(sxConfig());
  store.setActiveMode('mahjong', mode.variant);
  store.setSelectedBaseScore(15);
  return store;
}

function mountGame(): VueWrapper {
  startGameSession(() => new FakeSocket());
  const wrapper = mount(GamePage, { global: { plugins: [pinia] } });
  wrappers.push(wrapper);
  return wrapper;
}

async function openFriends(wrapper: VueWrapper): Promise<void> {
  const open = wrapper.findAll('button').find((b) => flat(b.text()) === '好友房');
  expect(open, '好友房入口按钮必须存在').toBeDefined();
  await open!.trigger('click');
  await flushPromises();
}

function inputValue(wrapper: VueWrapper, field: string): string {
  const el = wrapper.find(`[data-field="${field}"]`);
  if (el.element.tagName === 'INPUT') return (el.element as HTMLInputElement).value;
  return el.attributes('data-value') ?? '';
}

async function chooseOption(wrapper: VueWrapper, field: string, value: string): Promise<void> {
  const root = wrapper.find(`[data-field="${field}"]`);
  expect(root.exists(), `field ${field}`).toBe(true);
  expect(root.find('[data-option]').exists(), `${field} 闭合态不得渲染选项`).toBe(false);
  await root.find('.rule-select__trigger').trigger('click');
  const option = root.find(`[data-option="${value}"]`);
  expect(option.exists(), `${field} 选项 ${value}`).toBe(true);
  await option.trigger('click');
  await flushPromises();
}

/** 源码布局检查器（正/负对照共用）。剥注释后的 <style> 里按选择器列表精确取规则块（空白归一）。 */
function ruleBlock(style: string, selector: string): string {
  const flatStyle = style.replace(/\s+/g, ' ');
  for (const m of flatStyle.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sels = m[1]!.split(',').map((x) => x.trim());
    if (sels.includes(selector)) return m[2]!;
  }
  return '';
}

function layoutProblems(style: string): string[] {
  const problems: string[] = [];
  const body = ruleBlock(style, '.game__friends-body');
  if (!/grid-template-columns:\s*minmax\(\s*0\s*,\s*1\.45fr\s*\)\s*minmax\(\s*0\s*,\s*1fr\s*\)/.test(body)) {
    problems.push('friends-body grid columns');
  }
  if (!/flex-wrap:\s*wrap/.test(ruleBlock(style, '.game__meta'))) {
    problems.push('rooms meta wrap');
  }
  if (
    !/grid-template-columns:\s*minmax\(\s*0\s*,\s*1fr\s*\)/.test(
      ruleBlock(style, '.game__sx-grid.game__sx-grid--advanced'),
    )
  ) {
    problems.push('advanced single column');
  }
  if (!/width:\s*100%/.test(ruleBlock(style, '.game__create-actions'))) {
    problems.push('create-actions full width');
  }
  const panel = ruleBlock(style, '.game__friends-panel');
  if (!/width:\s*1264px/.test(panel) || !/max-width:\s*100%/.test(panel)) {
    problems.push('friends-panel width');
  }
  const matching = ruleBlock(style, '.game__friends-open--matching');
  if (!/visibility:\s*hidden/.test(matching) || /display:\s*none/.test(matching)) {
    problems.push('friends-open matching visibility anchor');
  }
  return problems;
}

function readabilityProblems(style: string, templateCode: string): string[] {
  const problems: string[] = [];
  const body = (sel: string) => ruleBlock(style, sel);
  if (!/font-size:\s*\$ftl-font-md/.test(body('.game__sx-rules'))) problems.push('rule form font-size');
  if (!/font-size:\s*\$ftl-font-lg/.test(body('.game__sx-title'))) problems.push('rule title font-size');
  const checks = body('.game__sx-checks');
  if (!/display:\s*grid/.test(checks)) problems.push('checks grid');
  if (!/grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/.test(checks)) problems.push('checks columns 2');
  if (/flex-wrap/.test(checks)) problems.push('checks still flex-wrap');
  if (/input\[type=|appearance/.test(checks)) problems.push('checks input styling');
  if (!/repeat\(3,\s*minmax\(0,\s*1fr\)\)/.test(body('.game__sx-checks--three'))) problems.push('checks three columns');
  const fieldInput = body('.game__sx-field input');
  if (!/width:\s*120px/.test(fieldInput) || !/height:\s*44px/.test(fieldInput) || !/font-size:\s*\$ftl-font-sm/.test(fieldInput)) problems.push('field input size');
  const fieldSelect = body('.game__sx-select');
  if (
    !/width:\s*168px/.test(fieldSelect) ||
    !/flex:\s*0 0 168px/.test(fieldSelect) ||
    !/min-width:\s*0/.test(fieldSelect)
  ) {
    problems.push('field select size');
  }
  if (!/width:\s*56px/.test(body('.game__sx-inline input'))) problems.push('inline input width');
  const flatStyle = style.replace(/\s+/g, ' ');
  if (!(flatStyle.indexOf('.game__sx-inline input') > flatStyle.indexOf('.game__sx-field input'))) problems.push('inline input order');
  if (!/grid-column:\s*1 \/ -1/.test(body('.game__sx-field--full'))) problems.push('field full span');
  if (!/width:\s*360px/.test(body('.game__sx-field--full .game__sx-select'))) problems.push('field full select width');
  if (!body('.game__rule-group')) problems.push('rule group');
  const groupTitle = body('.game__rule-group-title');
  if (!/font-size:\s*\$ftl-font-sm/.test(groupTitle) || !/rgba\(\$ftl-color-on-primary,\s*0\.75\)/.test(groupTitle)) problems.push('group title');
  if (!(flatStyle.indexOf('.game__sx-checks {') < flatStyle.indexOf('.game__sx-checks--three'))) problems.push('checks three order');
  if (!(flatStyle.indexOf('.game__sx-select {') < flatStyle.indexOf('.game__sx-field--full .game__sx-select'))) problems.push('field full select order');
  if (/type="checkbox"/.test(templateCode)) problems.push('template checkbox input');
  if (!templateCode.includes('<RuleCheckbox')) problems.push('template RuleCheckbox');
  if ((templateCode.match(/<RuleCheckbox\b/g) ?? []).length < 31) problems.push('RuleCheckbox count');
  if (/appearance\s*:/.test(templateCode)) problems.push('template appearance');
  for (const f of [
    'allowDiscardWin', 'allowMultiWin', 'allowRobKong', 'refundGangOnDraw',
    'bombMultiplierEnabled', 'springMultiplierEnabled', 'trioWithSingleEnabled', 'trioWithPairEnabled',
    'airplaneWithWingsEnabled', 'fourWithTwoEnabled', 'fourWithTwoPairKickerAllowed',
    'fourWithTwoPairsEnabled', 'allowChi',
    'exchangeThreeEnabled', 'lastFourForcedHu', 'chajiaoEnabled',
    'hongzhong.discardable', 'hongzhong.meldable', 'hongzhong.exchangeable',
    'hongzhong.discardMeldable', 'hongzhong.discardHuable',
    'wildcard.substituteLackSuit', 'wildcard.asWinningTile', 'wildcard.useInClaims',
    'fan.sevenPairsWithWildcard', 'other.tingIncludesRedDragon',
  ]) {
    if (!templateCode.includes(`field="${f}"`)) problems.push(`RuleCheckbox field ${f}`);
  }
  if (!templateCode.includes(':field="f.key"')) problems.push('pdk RuleCheckbox field');
  for (const label of ['倍数', '牌型', '数量']) {
    if (!new RegExp(`game__rule-group-title">${label}</text>`).test(templateCode)) problems.push(`group title ${label}`);
  }
  {
    const sameLabel = new RegExp(
      `<label class="game__sx-field game__sx-field--full">(?:(?!</label>)[\\s\\S])*?data-field="multiplierCap"`,
    );
    if (!sameLabel.test(templateCode)) problems.push('field full label multiplierCap');
  }
  for (const field of ['baopaiMode', 'passHuMode', 'fan.goldenWaitMode']) {
    const esc = field.replace('.', '\\.');
    const sameView = new RegExp(
      `<view class="game__sx-field game__sx-field--full[^"]*">(?:(?!</view>)[\\s\\S])*?field="${esc}"`,
    );
    if (!sameView.test(templateCode)) problems.push(`field full label ${field}`);
  }
  if (/<select\b/.test(templateCode)) problems.push('template native select');
  if ((templateCode.match(/<RuleSelect\b/g) ?? []).length !== 15) problems.push('RuleSelect count 15');
  for (const field of [
    'tingMode', 'lackMode', 'jiangMode', 'scoringMode', 'baopaiMode', 'airplaneWings',
    'exchangeDirection', 'passHuMode', 'directGangMode', 'gangTransfer', 'refundOnDraw',
    'huazhuMode', 'huazhuPayees', 'fan.goldenWaitMode', 'ghostMode',
  ]) {
    if (!templateCode.includes(`field="${field}"`)) problems.push(`RuleSelect field ${field}`);
  }
  if (/selectValue\s*\(/.test(templateCode)) problems.push('selectValue leftover');
  return problems;
}

beforeEach(() => {
  pinia = createPinia();
  setActivePinia(pinia);
  localStorage.clear();
  clientConfig.token = '';
  wrappers = [];
});

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()!.unmount();
  stopGameSession();
  clearSession();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Task 6：好友房弹层结构整理', () => {
  it('双栏结构：左创建房间（主按钮）/ 右加入房间与房间列表', async () => {
    setupStore({ id: 'mahjong', variant: 'sx' });
    stubFetch();
    const wrapper = mountGame();
    await flushPromises();
    await openFriends(wrapper);

    expect(wrapper.find('.game__friends-body').exists()).toBe(true);
    const createCol = wrapper.find('.game__create-col');
    const joinCol = wrapper.find('.game__join-col');
    expect(createCol.exists()).toBe(true);
    expect(joinCol.exists()).toBe(true);
    expect(flat(createCol.text())).toContain('创建房间');
    expect(flat(joinCol.text())).toContain('加入房间');
    expect(createCol.find('.game__create').exists()).toBe(true);
    expect(joinCol.find('.game__join').exists()).toBe(true);
    expect(joinCol.find('.game__rooms').exists()).toBe(true);

    const create = createCol.find('.game__create-room');
    expect(create.exists(), '创建按钮在左栏').toBe(true);
    expect(create.element.tagName).toBe('BUTTON');
    expect(create.classes()).toContain('btn');
    expect(create.classes()).toContain('btn--primary');
  });

  it('高级数值默认折叠；toggle 展开/收起且值保留', async () => {
    setupStore({ id: 'mahjong', variant: 'sx' });
    stubFetch();
    const wrapper = mountGame();
    await flushPromises();
    await openFriends(wrapper);

    expect(wrapper.find('[data-field="gangScores.melded"]').exists()).toBe(false);
    const toggle = wrapper.find('.game__sx-advanced-toggle');
    expect(flat(toggle.text())).toBe('展开高级数值');
    expect(toggle.attributes('aria-expanded')).toBe('false');

    await toggle.trigger('click');
    expect(wrapper.find('[data-field="gangScores.melded"]').exists()).toBe(true);
    expect(flat(toggle.text())).toBe('收起高级数值');
    expect(toggle.attributes('aria-expanded')).toBe('true');

    await wrapper.find('[data-field="gangScores.melded"]').setValue('4');
    await toggle.trigger('click');
    expect(wrapper.find('[data-field="gangScores.melded"]').exists()).toBe(false);
    await toggle.trigger('click');
    expect(inputValue(wrapper, 'gangScores.melded')).toBe('4');
  });

  it('创建房间 payload 带基础与高级字段（先展开高级区编辑），不含 fanTable/claimWindowMs', async () => {
    setupStore({ id: 'mahjong', variant: 'sx' });
    const calls = stubFetch();
    const wrapper = mountGame();
    await flushPromises();
    await openFriends(wrapper);

    await wrapper.find('.game__sx-advanced-toggle').trigger('click');
    await chooseOption(wrapper, 'lackMode', 'none');
    await wrapper.find('[data-field="gangScores.melded"]').setValue('4');
    await wrapper.find('[data-field="multipliers.selfDraw"]').setValue('3');

    const create = wrapper.find('.game__create-room');
    await create.trigger('click');
    await flushPromises();

    const post = calls.find((c) => c.init?.method === 'POST' && c.url.endsWith('/rooms'));
    expect(post).toBeDefined();
    const payload = JSON.parse(String(post!.init?.body)) as { sxRules?: Record<string, unknown> };
    expect(payload.sxRules).toMatchObject({
      tingMode: 'required',
      lackMode: 'none',
      drawWallStacks: 5,
      gangScores: { melded: 4, added: 3, concealed: 4 },
      multipliers: { selfDraw: 3 },
    });
    expect(payload.sxRules).not.toHaveProperty('fanTable');
    expect(payload.sxRules).not.toHaveProperty('claimWindowMs');
  });

  it('重置恢复后台全局规则（非 DEFAULT_SX_RULES），含包牌联动与未重置负对照', async () => {
    setupStore({ id: 'mahjong', variant: 'sx' });
    stubFetch();
    const wrapper = mountGame();
    await flushPromises();
    await openFriends(wrapper);

    // 初值来自全局规则夹具
    expect(inputValue(wrapper, 'tingMode')).toBe('required');
    expect(inputValue(wrapper, 'lackMode')).toBe('requireOne');
    expect(inputValue(wrapper, 'drawWallStacks')).toBe('5');

    // 编辑：包牌 → 关报听（清包牌）→ 改缺门/留墩/高级
    await chooseOption(wrapper, 'baopaiMode', 'notReadyPaysAll');
    await chooseOption(wrapper, 'tingMode', 'none');
    await nextTick();
    expect(inputValue(wrapper, 'baopaiMode'), '关报听 ⇒ 包牌清空').toBe('none');
    expect(
      wrapper.find('[data-field="baopaiMode"] .rule-select__trigger').attributes('disabled'),
    ).toBeDefined();
    await chooseOption(wrapper, 'lackMode', 'none');
    await wrapper.find('[data-field="drawWallStacks"]').setValue('9');
    await wrapper.find('.game__sx-advanced-toggle').trigger('click');
    await wrapper.find('[data-field="gangScores.melded"]').setValue('5');

    // 负对照：未重置前保留编辑值
    expect(inputValue(wrapper, 'tingMode')).toBe('none');
    expect(inputValue(wrapper, 'lackMode')).toBe('none');
    expect(inputValue(wrapper, 'drawWallStacks')).toBe('9');
    expect(inputValue(wrapper, 'gangScores.melded')).toBe('5');

    const reset = wrapper.find('.game__sx-reset');
    expect(reset.exists(), '重置按钮存在').toBe(true);
    await reset.trigger('click');
    await flushPromises();
    await nextTick();

    expect(inputValue(wrapper, 'tingMode')).toBe('required');
    expect(inputValue(wrapper, 'lackMode')).toBe('requireOne');
    expect(inputValue(wrapper, 'drawWallStacks')).toBe('5');
    expect(inputValue(wrapper, 'gangScores.melded')).toBe('2');
    expect(inputValue(wrapper, 'baopaiMode')).toBe('none');
  });

  it('非 sx 玩法（xzdd）不渲染山西规则表单 / 重置 / 折叠按钮', async () => {
    setupStore({ id: 'mahjong', variant: 'xzdd' });
    stubFetch();
    const wrapper = mountGame();
    await flushPromises();
    await openFriends(wrapper);

    expect(wrapper.find('.game__sx-rules').exists()).toBe(false);
    expect(wrapper.find('.game__sx-reset').exists()).toBe(false);
    expect(wrapper.find('.game__sx-advanced-toggle').exists()).toBe(false);
  });

  it('源码级布局声明（剥注释 <style>）+ 正负对照', () => {
    const game = collectSourceFiles().find((f) => f.path === 'src/pages/game/game.vue')!;
    const code = stripComments(game.content);
    const style = [...code.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)]
      .map((m) => m[1]!)
      .join('\n');
    expect(layoutProblems(style)).toEqual([]);

    const broken = style.replace(/(\.game__meta\s*\{[^}]*?)flex-wrap:\s*wrap;/, '$1');
    expect(layoutProblems(broken)).toContain('rooms meta wrap');
    const noWidth = style.replace(/width:\s*1264px;/, 'width: 640px;');
    expect(layoutProblems(noWidth)).toContain('friends-panel width');
  });
});

describe('好友房规则表单可读性（字号/控件/分组）', () => {
  it('规则表单可读性：字号/控件/勾选 grid/分组/--full 源码闸 + 负对照', () => {
    const game = collectSourceFiles().find((f) => f.path === 'src/pages/game/game.vue')!;
    const code = stripComments(game.content);
    const style = [...code.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)]
      .map((m) => m[1]!)
      .join('\n');
    expect(readabilityProblems(style, code)).toEqual([]);
    const weakFont = style.replace(/(\.game__sx-rules,[^}]*?font-size:\s*)\$ftl-font-md/, '$1$ftl-font-xs');
    expect(weakFont).not.toBe(style);
    expect(weakFont).toMatch(/\.game__sx-rules,[^}]*font-size:\s*\$ftl-font-xs/);
    expect(readabilityProblems(weakFont, code)).toContain('rule form font-size');
    const smallInput = style.replace(/(\.game__sx-field input\s*\{[^}]*?)height:\s*44px;/, '$1height: 30px;');
    expect(smallInput).not.toBe(style);
    expect(readabilityProblems(smallInput, code)).toContain('field input size');
    const threeFirst = '.game__sx-checks--three { grid-template-columns: repeat(3, minmax(0, 1fr)); }\n' + style;
    expect(readabilityProblems(threeFirst, code)).toContain('checks three order');
    const fullFirst = '.game__sx-field--full .game__sx-select { width: 360px; }\n' + style;
    expect(readabilityProblems(fullFirst, code)).toContain('field full select order');
    const narrowSel = style.replace(/(\.game__sx-select\s*\{[^}]*?)width:\s*168px;/, '$1width: 140px;');
    expect(narrowSel).not.toBe(style);
    expect(readabilityProblems(narrowSel, code)).toContain('field select size');
    const at = code.lastIndexOf('</template>');
    expect(
      readabilityProblems(style, code.slice(0, at) + '<input type="checkbox" />' + code.slice(at)),
    ).toContain('template checkbox input');
    const noPassFull = code.replace(
      /<view class="game__sx-field game__sx-field--full game__sx-field--select">(?:(?!<\/view>)[\s\S])*?field="passHuMode"/,
      (m) => m.replace('game__sx-field game__sx-field--full game__sx-field--select', 'game__sx-field game__sx-field--select'),
    );
    expect(noPassFull).not.toBe(code);
    expect(readabilityProblems(style, noPassFull)).toContain('field full label passHuMode');
    const onlyFull = code.replace(
      /<view class="game__sx-field game__sx-field--full game__sx-field--select">(?:(?!<\/view>)[\s\S])*?field="fan\.goldenWaitMode"/,
      (m) => m.replace('game__sx-field game__sx-field--full game__sx-field--select', 'game__sx-field--full game__sx-field--select'),
    );
    expect(onlyFull).not.toBe(code);
    expect(readabilityProblems(style, onlyFull)).toContain('field full label fan.goldenWaitMode');
    const noField = code.replace('field="exchangeDirection"', '');
    expect(noField).not.toBe(code);
    expect(readabilityProblems(style, noField)).toContain('RuleSelect field exchangeDirection');
    const nativeSel = code.replace('</template>', '<select></select></template>');
    expect(nativeSel).not.toBe(code);
    expect(readabilityProblems(style, nativeSel)).toContain('template native select');
  });

  it('斗地主规则分组：倍数/牌型/数量 + 牌型 3 列 + 11 个 data-field 仍为 RuleCheckbox/input', async () => {
    const store = useGameStore();
    store.setClientConfig(ddzConfig());
    store.setActiveMode('doudizhu');
    store.setSelectedBaseScore(15);
    stubFetch();
    const wrapper = mountGame();
    await flushPromises();
    await openFriends(wrapper);
    expect(wrapper.find('.game__ddz-rules').exists()).toBe(true);
    expect(wrapper.find('.game__ddz-rules input[type="checkbox"]').exists()).toBe(false);
    const groups = wrapper.findAll('.game__ddz-rules .game__rule-group');
    expect(groups).toHaveLength(3);
    expect(
      wrapper.findAll('.game__ddz-rules .game__rule-group-title').map((t) => flat(t.text())),
    ).toEqual(['倍数', '牌型', '数量']);
    const fieldsOf = (i: number) =>
      groups[i]!.findAll('[data-field]').map((el) => el.attributes('data-field'));
    expect(fieldsOf(0)).toEqual([
      'bombMultiplierEnabled',
      'springMultiplierEnabled',
      'multiplierCap',
    ]);
    expect(fieldsOf(1)).toEqual([
      'trioWithSingleEnabled',
      'trioWithPairEnabled',
      'airplaneWithWingsEnabled',
      'fourWithTwoEnabled',
      'fourWithTwoPairKickerAllowed',
      'fourWithTwoPairsEnabled',
    ]);
    expect(groups[1]!.find('.game__sx-checks--three').exists()).toBe(true);
    expect(fieldsOf(2)).toEqual(['straightMinLength', 'pairStraightMinLength']);
    for (const f of [
      'bombMultiplierEnabled', 'springMultiplierEnabled', 'trioWithSingleEnabled', 'trioWithPairEnabled',
      'airplaneWithWingsEnabled', 'fourWithTwoEnabled', 'fourWithTwoPairKickerAllowed',
      'fourWithTwoPairsEnabled',
    ]) {
      const el = wrapper.find(`.game__ddz-rules [data-field="${f}"]`);
      expect(el.exists(), f).toBe(true);
      expect(el.attributes('role'), f).toBe('checkbox');
      expect(['true', 'false'], f).toContain(el.attributes('aria-checked'));
    }
    for (const f of ['multiplierCap', 'straightMinLength', 'pairStraightMinLength']) {
      expect(wrapper.find(`.game__ddz-rules [data-field="${f}"]`).element.tagName, f).toBe('INPUT');
    }
    const cap = wrapper.find('.game__ddz-rules [data-field="multiplierCap"]');
    expect(cap.element.closest('label')?.classList.contains('game__sx-field')).toBe(true);
    expect(cap.element.closest('label')?.classList.contains('game__sx-field--full')).toBe(true);
    const bomb = wrapper.find('.game__ddz-rules [data-field="bombMultiplierEnabled"]');
    const before = bomb.attributes('aria-checked');
    expect(['true', 'false']).toContain(before);
    await bomb.trigger('click');
    expect(bomb.attributes('aria-checked')).toBe(before === 'true' ? 'false' : 'true');
  });
});
