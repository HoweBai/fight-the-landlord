/**
 * 大厅玩法选择方案 2：分类页签（扑克/麻将）+ 变体网格 + 最近玩过快捷。
 * 判据：分类浏览不改选中/偏好/底分/场次；恢复/选中麻将时正确展开麻将分类；
 * 配置后分类失效回落不空白；最近 chips 跨分类切页签并展示目标卡；短名/前缀/图标/样式预算。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import LobbyPage from '../src/pages/lobby/lobby.vue';
import { useAuthStore } from '../src/stores/auth';
import { useGameStore } from '../src/stores/game';
import { startGameSession, stopGameSession } from '../src/composables/useGameSession';
import { normalizeClientConfig } from '../src/composables/useClientConfig';
import { clearSession, loadLobbyPrefs, recordLobbyEnter, recordRecentPlay } from '../src/net/storage';
import { clientConfig } from '../src/config';
import { GAME_FAMILIES, GAME_MODES, modeKeyOf } from '../src/gameModes';
import { collectSourceFiles, stripComments } from './helpers/source-scan';
import { installUniStub } from './helpers/uni-stub';
import { FakeSocket } from './helpers/fake-socket';

const flat = (t: string) => t.replace(/\s+/g, ' ').trim();
const ALL = { code: 0, data: allModesData() };

function variant(levelName: string) {
  return {
    enabled: true,
    entryMultiplier: 10,
    baseScoreLevels: [{ name: levelName, baseScore: 15 }],
    freeRoomEnabled: true,
    goldRoomEnabled: false,
    friendRoomEnabled: true,
  };
}

function allModesData() {
  return {
    baseScoreLevels: [{ name: '休闲场', baseScore: 15 }],
    friendRoomEnabled: true,
    freeRoomEnabled: true,
    goldRoomEnabled: false,
    reliefEnabled: false,
    entryMultiplier: 10,
    version: 5,
    games: {
      doudizhu: {
        enabled: true,
        supportedPlayerCounts: [3],
        defaultPlayerCount: 3,
        baseScoreLevels: [{ name: '休闲场', baseScore: 15 }],
        freeRoomEnabled: true,
        goldRoomEnabled: false,
        friendRoomEnabled: true,
        entryMultiplier: 10,
      },
      paodekuai: {
        enabled: true,
        supportedPlayerCounts: [3],
        defaultPlayerCount: 3,
        baseScoreLevels: [{ name: '快跑场', baseScore: 80 }],
        freeRoomEnabled: true,
        goldRoomEnabled: false,
        friendRoomEnabled: true,
        entryMultiplier: 10,
      },
      mahjong: {
        enabled: true,
        supportedPlayerCounts: [4],
        defaultPlayerCount: 4,
        baseScoreLevels: [{ name: '麻将场', baseScore: 10 }],
        freeRoomEnabled: true,
        goldRoomEnabled: false,
        friendRoomEnabled: true,
        entryMultiplier: 10,
        variants: {
          xzdd: variant('血战场'),
          xlch: variant('血流场'),
          xzdd_hz: variant('红中血战场'),
          xlch_hz: variant('红中血流场'),
          tdh: variant('推倒胡场'),
          sx: variant('山西场'),
        },
      },
    },
  };
}

function pokerOnlyData() {
  const data = allModesData();
  delete (data.games as Record<string, unknown>).mahjong;
  return data;
}

function mahjongOnlyData() {
  const data = allModesData();
  delete (data.games as Record<string, unknown>).doudizhu;
  delete (data.games as Record<string, unknown>).paodekuai;
  // 顶层遗留回落：不让缺 games 条目的斗地主/跑得快被顶层开关误判为可玩。
  data.friendRoomEnabled = false;
  data.freeRoomEnabled = false;
  data.goldRoomEnabled = false;
  return data;
}

let pinia: ReturnType<typeof createPinia>;
let uni: ReturnType<typeof installUniStub>;
const wrappers: VueWrapper[] = [];

function loginAs(userId = 'u1') {
  const auth = useAuthStore();
  auth.applySession({
    accessToken: 'a1',
    refreshToken: 'r1',
    user: { id: userId, phone: '13800000000', nickname: '阿豆' },
  });
  uni.resetCalls();
  return auth;
}

interface FetchCall {
  url: string;
  init?: RequestInit;
}

function stubFetch(config: unknown | (() => unknown | Promise<unknown>)): FetchCall[] {
  const calls: FetchCall[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.includes('/config')) {
        const body = typeof config === 'function' ? await config() : config;
        return { ok: true, status: 200, text: async () => JSON.stringify(body) };
      }
      if (url.includes('/wallet/balance')) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ code: 0, data: { balance: 100000 } }),
        };
      }
      return { ok: true, status: 200, text: async () => JSON.stringify({ code: 0, data: [] }) };
    }),
  );
  return calls;
}

function mountLobby(): VueWrapper {
  startGameSession(() => new FakeSocket());
  useAuthStore().navigate('lobby');
  const wrapper = mount(LobbyPage, { global: { plugins: [pinia] } });
  wrappers.push(wrapper);
  return wrapper;
}

function cardOf(wrapper: VueWrapper, key: string) {
  const mode = GAME_MODES.find((m) => modeKeyOf(m) === key)!;
  return wrapper
    .findAll('.lobby__mode')
    .find((c) => flat(c.find('.lobby__mode-name').text()) === mode.name);
}

function wrapOf(wrapper: VueWrapper, key: string): HTMLElement | null {
  const card = cardOf(wrapper, key);
  return card ? (card.element.parentElement as HTMLElement | null) : null;
}

function isShown(wrapper: VueWrapper, key: string): boolean {
  const wrap = wrapOf(wrapper, key);
  return wrap !== null && wrap.style.display !== 'none';
}

function familyTab(wrapper: VueWrapper, name: string) {
  return wrapper
    .findAll('.lobby__family-tab')
    .find((t) => flat(t.find('.lobby__family-name').text()) === name);
}

beforeEach(() => {
  pinia = createPinia();
  setActivePinia(pinia);
  uni = installUniStub();
  localStorage.clear();
  clientConfig.token = '';
  wrappers.length = 0;
});

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()!.unmount();
  stopGameSession();
  clearSession();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('大厅玩法分类数据', () => {
  it('GAME_FAMILIES / family / shortName / iconChar 元数据完整且 name 不变', () => {
    expect(GAME_FAMILIES.map((f) => ({ id: f.id, name: f.name }))).toEqual([
      { id: 'poker', name: '扑克' },
      { id: 'mahjong', name: '麻将' },
    ]);
    expect(GAME_FAMILIES.map((f) => f.icon)).toEqual(['family-poker.png', 'family-mahjong.png']);
    const byKey = Object.fromEntries(GAME_MODES.map((m) => [modeKeyOf(m), m]));
    expect(byKey['doudizhu']).toMatchObject({ family: 'poker', shortName: '斗地主', iconChar: '斗' });
    expect(byKey['paodekuai']).toMatchObject({ family: 'poker', shortName: '跑得快', iconChar: '跑' });
    expect(byKey['mahjong:xzdd']).toMatchObject({
      family: 'mahjong',
      shortName: '血战到底',
      iconChar: '血',
      name: '四川麻将·血战到底',
    });
    expect(byKey['mahjong:xlch']).toMatchObject({ shortName: '血流成河', iconChar: '流' });
    expect(byKey['mahjong:xzdd_hz']).toMatchObject({ shortName: '红中血战', iconChar: '中' });
    expect(byKey['mahjong:xlch_hz']).toMatchObject({ shortName: '红中血流', iconChar: '红' });
    expect(byKey['mahjong:tdh']).toMatchObject({ shortName: '广东推倒胡', iconChar: '推' });
    expect(byKey['mahjong:sx']).toMatchObject({ shortName: '山西麻将', iconChar: '晋' });
  });
});

describe('分类页签 + 变体网格', () => {
  it('页签计数/默认视图；点分类自动选中该分类首个玩法；点卡切换变体', async () => {
    loginAs('u1');
    stubFetch(ALL);
    const wrapper = mountLobby();
    await flushPromises();
    const store = useGameStore();
    expect(store.activeModeKey).toBe('doudizhu');

    const tabs = wrapper.findAll('.lobby__family-tab');
    expect(tabs.map((t) => flat(t.find('.lobby__family-name').text()))).toEqual(['扑克', '麻将']);
    expect(
      tabs.map((t) => t.find('.lobby__family-icon').attributes('src')),
      '分类页签图标按 扑克/麻将 顺序渲染',
    ).toEqual(['/static/ui/family-poker.png', '/static/ui/family-mahjong.png']);
    expect(tabs.map((t) => flat(t.find('.lobby__family-count').text()))).toEqual(['2', '6']);
    expect(tabs[0]!.attributes('aria-selected')).toBe('true');
    expect(tabs[1]!.attributes('aria-selected')).toBe('false');
    expect(isShown(wrapper, 'doudizhu')).toBe(true);
    expect(isShown(wrapper, 'paodekuai')).toBe(true);
    expect(isShown(wrapper, 'mahjong:xzdd')).toBe(false);
    expect(flat(wrapper.find('.lobby__levels-current').text())).toContain('斗地主');

    store.setRoomMode('random');
    await tabs[1]!.trigger('click');
    await flushPromises();
    expect(store.activeModeKey, '切到麻将分类自动选中首个可玩玩法').toBe('mahjong:xzdd');
    expect(store.roomMode, '场次可用时不改变').toBe('random');
    expect(loadLobbyPrefs('u1').lastModeKey).toBe('mahjong:xzdd');
    expect(familyTab(wrapper, '麻将')!.attributes('aria-selected')).toBe('true');
    expect(isShown(wrapper, 'mahjong:xzdd')).toBe(true);
    expect(isShown(wrapper, 'mahjong:xlch')).toBe(true);
    expect(isShown(wrapper, 'doudizhu')).toBe(false);
    expect(
      (wrapOf(wrapper, 'doudizhu')!.querySelector('.lobby__mode-info') as HTMLElement | null) !== null,
      '隐藏卡内 info 仍在 wrap 子树下（随 wrap display:none 隐藏）',
    ).toBe(true);
    expect(flat(wrapper.find('.lobby__levels-current').text())).toContain('血战到底');
    expect(cardOf(wrapper, 'mahjong:xzdd')!.classes()).toContain('lobby__mode--active');

    await cardOf(wrapper, 'mahjong:xlch')!.trigger('click');
    await flushPromises();
    expect(store.activeModeKey).toBe('mahjong:xlch');
    expect(flat(wrapper.find('.lobby__levels-current').text())).toContain('血流成河');
    expect(loadLobbyPrefs('u1').lastModeKey).toBe('mahjong:xlch');
    expect(cardOf(wrapper, 'mahjong:xlch')!.classes()).toContain('lobby__mode--active');
    expect(familyTab(wrapper, '麻将')!.attributes('aria-selected')).toBe('true');

    // 当前选中已在目标分类：再点同页签保持选中不变
    await familyTab(wrapper, '麻将')!.trigger('click');
    await flushPromises();
    expect(store.activeModeKey).toBe('mahjong:xlch');

    await familyTab(wrapper, '扑克')!.trigger('click');
    await flushPromises();
    expect(store.activeModeKey, '切回扑克自动选中首个扑克玩法').toBe('doudizhu');
    expect(isShown(wrapper, 'doudizhu')).toBe(true);
    expect(isShown(wrapper, 'mahjong:xlch')).toBe(false);
    expect(loadLobbyPrefs('u1').lastModeKey).toBe('doudizhu');
    await cardOf(wrapper, 'doudizhu')!.trigger('click');
    await flushPromises();
    expect(store.activeModeKey).toBe('doudizhu');
  });

  it('键盘可达：页签/玩法卡 Enter 激活（uni-button 无原生键盘行为）', async () => {
    loginAs('u1');
    stubFetch(ALL);
    const wrapper = mountLobby();
    await flushPromises();
    const store = useGameStore();
    expect(familyTab(wrapper, '麻将')!.attributes('tabindex')).toBe('0');
    await familyTab(wrapper, '麻将')!.trigger('keydown', { key: 'Enter' });
    await flushPromises();
    expect(familyTab(wrapper, '麻将')!.attributes('aria-selected')).toBe('true');
    expect(store.activeModeKey).toBe('mahjong:xzdd');
    const xlch = cardOf(wrapper, 'mahjong:xlch')!;
    expect(xlch.attributes('tabindex')).toBe('0');
    await xlch.trigger('keydown', { key: ' ' });
    await flushPromises();
    expect(store.activeModeKey).toBe('mahjong:xlch');
  });

  it('初始/恢复选中麻将时自动展开麻将分类（不默认死守扑克）', async () => {
    loginAs('u1');
    const store = useGameStore();
    store.setActiveMode('mahjong', 'xlch');
    stubFetch(ALL);
    const wrapper = mountLobby();
    await flushPromises();
    expect(store.activeModeKey).toBe('mahjong:xlch');
    expect(familyTab(wrapper, '麻将')!.attributes('aria-selected')).toBe('true');
    expect(isShown(wrapper, 'mahjong:xlch')).toBe(true);
    expect(isShown(wrapper, 'doudizhu')).toBe(false);
  });

  it('配置在途点页签：自动选中首个玩法并视为已交互，不被旧偏好覆盖', async () => {
    loginAs('u1');
    useGameStore().setClientConfig(normalizeClientConfig(allModesData() as never));
    recordLobbyEnter('u1', 'mahjong:xlch', 15);
    let resolveConfig!: (v: unknown) => void;
    const pending = new Promise<unknown>((r) => {
      resolveConfig = r;
    });
    stubFetch(() => pending);
    const wrapper = mountLobby();
    await flushPromises();
    await familyTab(wrapper, '麻将')!.trigger('click');
    const store = useGameStore();
    expect(store.activeModeKey).toBe('mahjong:xzdd');
    resolveConfig(ALL);
    await flushPromises();
    expect(store.activeModeKey, '点页签即用户交互，不被旧偏好覆盖').toBe('mahjong:xzdd');
    expect(loadLobbyPrefs('u1').lastModeKey).toBe('mahjong:xzdd');
    expect(familyTab(wrapper, '麻将')!.attributes('aria-selected')).toBe('true');
    expect(isShown(wrapper, 'mahjong:xzdd')).toBe(true);
    expect(isShown(wrapper, 'doudizhu')).toBe(false);
  });

  it('配置在途点「当前已选中分类」页签：仍视为已交互，不被旧偏好覆盖', async () => {
    loginAs('u1');
    const store = useGameStore();
    store.setClientConfig(normalizeClientConfig(allModesData() as never));
    recordLobbyEnter('u1', 'paodekuai', 80);
    let resolveConfig!: (v: unknown) => void;
    const pending = new Promise<unknown>((r) => {
      resolveConfig = r;
    });
    stubFetch(() => pending);
    const wrapper = mountLobby();
    await flushPromises();
    expect(store.activeModeKey).toBe('doudizhu');

    await familyTab(wrapper, '扑克')!.trigger('click'); // 当前已在扑克分类
    resolveConfig(ALL);
    await flushPromises();
    expect(store.activeModeKey, '不被旧偏好 paodekuai 覆盖').toBe('doudizhu');
    expect(familyTab(wrapper, '扑克')!.attributes('aria-selected')).toBe('true');
  });

  it('浏览分类在配置后失效（仅剩扑克）自动回落扑克，不出现全隐藏空白', async () => {
    loginAs('u1');
    useGameStore().setClientConfig(normalizeClientConfig(allModesData() as never));
    let resolveConfig!: (v: unknown) => void;
    const pending = new Promise<unknown>((r) => {
      resolveConfig = r;
    });
    stubFetch(() => pending);
    const wrapper = mountLobby();
    await flushPromises();
    await familyTab(wrapper, '麻将')!.trigger('click');
    resolveConfig({ code: 0, data: pokerOnlyData() });
    await flushPromises();
    expect(
      wrapper.findAll('.lobby__family-tab').length,
      '失效分类回落后只剩单分类 ⇒ 不渲染页签',
    ).toBe(0);
    expect(isShown(wrapper, 'doudizhu')).toBe(true);
    expect(isShown(wrapper, 'paodekuai')).toBe(true);
  });
});

describe('最近玩过快捷 chips 与短名展示', () => {
  it('跨分类最近 chips：点目标 chip 切页签并展示选中卡，仍在大厅', async () => {
    loginAs('u1');
    recordLobbyEnter('u1', 'mahjong:xlch', 15);
    recordLobbyEnter('u1', 'paodekuai', 80);
    recordRecentPlay('u1', 'mahjong:xlch');
    recordRecentPlay('u1', 'paodekuai');
    stubFetch(ALL);
    const wrapper = mountLobby();
    await flushPromises();
    const store = useGameStore();
    expect(store.activeModeKey).toBe('paodekuai');
    const chips = wrapper.findAll('.lobby__recent-chip');
    expect(chips.map((c) => flat(c.text()))).toEqual(['跑得快', '血流成河']);
    expect(familyTab(wrapper, '扑克')!.attributes('aria-selected')).toBe('true');
    expect(isShown(wrapper, 'paodekuai')).toBe(true);

    await chips[1]!.trigger('click');
    await flushPromises();
    expect(store.activeModeKey).toBe('mahjong:xlch');
    expect(useAuthStore().page).toBe('lobby');
    expect(loadLobbyPrefs('u1').lastModeKey).toBe('mahjong:xlch');
    expect(familyTab(wrapper, '麻将')!.attributes('aria-selected')).toBe('true');
    expect(isShown(wrapper, 'mahjong:xlch')).toBe(true);
    expect(isShown(wrapper, 'paodekuai')).toBe(false);
    expect(cardOf(wrapper, 'mahjong:xlch')!.classes()).toContain('lobby__mode--active');
  });

  it('无最近玩过不渲染最近行；单分类不渲染页签；短名/隐藏前缀/aria-label/iconChar', async () => {
    loginAs('u1');
    stubFetch(ALL);
    const wrapper = mountLobby();
    await flushPromises();
    expect(wrapper.find('.lobby__recent').exists()).toBe(false);
    expect(wrapper.findAll('.lobby__mode-recent')).toHaveLength(0);

    const flow = cardOf(wrapper, 'mahjong:xlch')!;
    const nameEl = flow.find('.lobby__mode-name');
    expect(nameEl.element.textContent, '全名文本节点（隐藏前缀+短名零空白）').toBe('四川麻将·血流成河');
    expect(flat(flow.find('.lobby__mode-name-prefix').text())).toBe('四川麻将·');
    expect(flow.attributes('aria-label')).toBe('四川麻将·血流成河，胡后不退场，可多次胡');
    expect(flow.attributes('tabindex')).toBe('0');
    expect(flow.attributes('role')).toBe('button');
    const flowIcon = flow.find('.lobby__mode-icon');
    expect(flowIcon.attributes('src')).toBe('/static/ui/mode-xlch.png');
    expect(flow.find('.lobby__mode-icon-char').exists()).toBe(false);
    const pdk = cardOf(wrapper, 'paodekuai')!;
    expect(pdk.find('.lobby__mode-name-prefix').exists()).toBe(false);
    expect(pdk.find('.lobby__mode-name').element.textContent).toBe('跑得快');
    const pdkIcon = pdk.find('.lobby__mode-icon');
    expect(pdkIcon.attributes('src')).toBe('/static/ui/mode-pdk.png');
    expect(pdk.find('.lobby__mode-icon-char').exists()).toBe(false);
  });

  it('单分类（仅扑克 / 仅麻将）不渲染页签；全关为空态', async () => {
    loginAs('u1');
    stubFetch({ code: 0, data: pokerOnlyData() });
    const poker = mountLobby();
    await flushPromises();
    expect(poker.findAll('.lobby__family-tab')).toHaveLength(0);
    expect(isShown(poker, 'doudizhu')).toBe(true);
    expect(isShown(poker, 'paodekuai')).toBe(true);
    poker.unmount();
    wrappers.pop();
    stopGameSession();
    clearSession();

    loginAs('u1');
    stubFetch({ code: 0, data: mahjongOnlyData() });
    const mj = mountLobby();
    await flushPromises();
    expect(mj.findAll('.lobby__family-tab')).toHaveLength(0);
    expect(isShown(mj, 'mahjong:xzdd')).toBe(true);
    expect(isShown(mj, 'mahjong:sx')).toBe(true);
    mj.unmount();
    wrappers.pop();
    stopGameSession();
    clearSession();

    loginAs('u1');
    stubFetch({
      code: 0,
      data: {
        baseScoreLevels: [],
        friendRoomEnabled: false,
        freeRoomEnabled: false,
        goldRoomEnabled: false,
        reliefEnabled: false,
        entryMultiplier: 10,
        version: 5,
        games: {},
      },
    });
    const none = mountLobby();
    await flushPromises();
    expect(flat(none.find('.lobby__modes-empty').text())).toBe('暂无开放的玩法，请稍后再试');
    expect(none.find('.lobby__modes-empty .lobby__modes-empty-art').attributes('src')).toBe(
      '/static/ui/empty-state.png',
    );
    expect(none.findAll('.lobby__family-tab')).toHaveLength(0);
    expect(none.findAll('.lobby__mode')).toHaveLength(0);
    expect(none.find('.lobby__levels').exists()).toBe(false);
  });

  it('配置失败 fail-safe 时浏览分类失效不空白；不可玩的最近键被过滤', async () => {
    loginAs('u1');
    recordLobbyEnter('u1', 'mahjong:sx', 15); // 扑克夹具下不可玩 ⇒ 最近行不渲染
    recordRecentPlay('u1', 'mahjong:sx');
    useGameStore().setClientConfig(normalizeClientConfig(allModesData() as never));
    let resolveConfig!: (v: unknown) => void;
    const pending = new Promise<unknown>((r) => {
      resolveConfig = r;
    });
    stubFetch(() => pending);
    const wrapper = mountLobby();
    await flushPromises();
    await familyTab(wrapper, '麻将')!.trigger('click');
    resolveConfig({ code: 10007, message: '下游不可用', data: null });
    await flushPromises();
    const visibleCards = wrapper
      .findAll('.lobby__mode')
      .filter((c) => (c.element.parentElement as HTMLElement).style.display !== 'none');
    expect(visibleCards.length, 'fail-safe 后至少有一张可见卡（不出现全隐藏空白）').toBeGreaterThan(0);
    expect(wrapper.find('.lobby__recent').exists()).toBe(false);
    expect(wrapper.findAll('.lobby__mode-recent')).toHaveLength(0);
  });

  it('源码样式锚点：1.42fr 左列 / 网格 / 隐藏前缀 / wrap 定位与等高', () => {
    const lobby = collectSourceFiles().find((f) => f.path === 'src/pages/lobby/lobby.vue')!;
    const style = stripComments(lobby.content);
    expect(style).toMatch(/\.lobby__body\s*\{[^}]*grid-template-columns:\s*1\.42fr\s+1fr/);
    expect(style).toMatch(/\.lobby__mode-list\s*\{[^}]*display:\s*grid/);
    expect(style).toMatch(/\.lobby__mode-list\s*\{[^}]*minmax\(180px,\s*1fr\)/);
    expect(style).toMatch(/\.lobby__mode-name-prefix\s*\{[^}]*display:\s*none/);
    expect(style).toMatch(/\.lobby__mode-wrap\s*\{[^}]*position:\s*relative/);
    expect(style).toMatch(/\.lobby__mode-wrap\s*\{[^}]*display:\s*flex/);
    expect(style).toMatch(/\.lobby__mode\s*\{[^}]*height:\s*100%/);
    const modeNameRule = /\.lobby__mode-name\s*\{([^}]*)\}/.exec(style)?.[1] ?? '';
    expect(modeNameRule).not.toContain('$ftl-font-xl');
    expect(modeNameRule).toContain('text-overflow: ellipsis');
    expect(style).toMatch(/\.lobby__mode-info\s*\{[^}]*position:\s*absolute/);
  });
});
