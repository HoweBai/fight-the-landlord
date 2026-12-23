/**
 * 麻将“换三张”选择已从大厅玩法列表迁移到玩法页开始游戏前：
 * 复用跑得快人数分段控件结构，绑定现有 store 选择；非麻将/未开放不渲染；
 * 匹配/在途忙时隐藏；切换后刷新好友房列表；规则弹层同步。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';
import {
  DEFAULT_CHENGDU_RULES,
  mahjongRulesClientView,
  type MahjongVariant,
  type RoomInfo,
} from '@fight-the-landlord/protocol';
import GamePage from '../src/pages/game/game.vue';
import { useGameStore, type ClientConfigState } from '../src/stores/game';
import { startGameSession, stopGameSession } from '../src/composables/useGameSession';
import { clearSession } from '../src/net/storage';
import { clientConfig } from '../src/config';
import type { SocketFactory } from '../src/net/transport';
import { installUniStub } from './helpers/uni-stub';
import { FakeSocket } from './helpers/fake-socket';

const flat = (t: string) => t.replace(/\s+/g, ' ').trim();
const RULES_ON = mahjongRulesClientView(DEFAULT_CHENGDU_RULES);

function variantCfg(over: Record<string, unknown> = {}) {
  return {
    enabled: true,
    entryMultiplier: 10,
    baseScoreLevels: [{ name: '休闲场', baseScore: 15 }],
    freeRoomEnabled: true,
    goldRoomEnabled: false,
    friendRoomEnabled: true,
    mahjongRules: RULES_ON,
    ...over,
  };
}

function makeConfig(opts: { variants?: Record<string, unknown>; games?: Record<string, unknown> } = {}) {
  const variants = opts.variants ?? { xzdd: variantCfg({ exchangeThreeSelectable: true }) };
  return {
    baseScoreLevels: [{ name: '休闲场', baseScore: 15 }],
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
    games: {
      mahjong: {
        enabled: true,
        supportedPlayerCounts: [4],
        defaultPlayerCount: 4,
        baseScoreLevels: [{ name: '休闲场', baseScore: 15 }],
        freeRoomEnabled: true,
        goldRoomEnabled: false,
        friendRoomEnabled: true,
        entryMultiplier: 10,
        mahjongRules: RULES_ON,
        variants,
      },
      ...(opts.games ?? {}),
    },
    mahjongRules: RULES_ON,
    mahjongRulesByVariant: {
      xzdd: RULES_ON,
      xlch: RULES_ON,
      xzdd_hz: RULES_ON,
      xlch_hz: RULES_ON,
    },
  } as unknown as ClientConfigState;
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
    variant: 'xzdd',
    ...over,
  };
}

interface FetchCall {
  url: string;
  init?: RequestInit;
}

function stubFetch(route: (call: FetchCall) => unknown): FetchCall[] {
  const calls: FetchCall[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify(route({ url: String(url), init })),
      };
    }),
  );
  return calls;
}

function pageRoute(
  opts: { config?: ClientConfigState; rooms?: RoomInfo[] } = {},
): (call: FetchCall) => unknown {
  const config = opts.config ?? makeConfig();
  return (call) => {
    const method = (call.init?.method ?? 'GET').toUpperCase();
    if (call.url.includes('/card-counter/status')) {
      return { code: 0, data: { credits: 0, passExpiresAt: null } };
    }
    if (call.url.includes('/config')) return { code: 0, data: config };
    if (method === 'POST' && call.url.includes('/join')) {
      const code = decodeURIComponent(call.url.split('/rooms/')[1]!.replace('/join', ''));
      return { code: 0, data: roomFixture(code, { baseScore: 15 }) };
    }
    if (method === 'POST') return { code: 0, data: roomFixture('NEW123') };
    if (call.url.includes('/rooms')) return { code: 0, data: opts.rooms ?? [] };
    return { code: 0, data: {} };
  };
}

let pinia: ReturnType<typeof createPinia>;
const wrappers: VueWrapper[] = [];

function setupMahjong(
  variant: MahjongVariant = 'xzdd',
  config: ClientConfigState = makeConfig(),
): ReturnType<typeof useGameStore> {
  const store = useGameStore();
  store.setClientConfig(config);
  store.setActiveMode('mahjong', variant);
  store.setSelectedBaseScore(15);
  return store;
}

function mountGame(route: (call: FetchCall) => unknown) {
  const calls = stubFetch(route);
  const sockets: FakeSocket[] = [];
  const factory: SocketFactory = () => {
    const socket = new FakeSocket();
    sockets.push(socket);
    return socket;
  };
  stopGameSession();
  startGameSession(factory);
  const wrapper = mount(GamePage, { global: { plugins: [pinia] } });
  wrappers.push(wrapper);
  return { wrapper, socket: sockets[0]!, calls };
}

async function openFriends(wrapper: VueWrapper): Promise<void> {
  const open = wrapper.findAll('button').find((b) => flat(b.text()) === '好友房');
  expect(open, '玩法页必须有好友房入口').toBeDefined();
  await open!.trigger('click');
  await flushPromises();
}

beforeEach(() => {
  pinia = createPinia();
  setActivePinia(pinia);
  installUniStub();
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

describe('玩法页换三张分段控件', () => {
  it('xzdd 开放：复用人数分段 UI，初始开；点击关写 store/profileId 并更新提示', async () => {
    const store = setupMahjong('xzdd');
    const { wrapper } = mountGame(pageRoute());
    await flushPromises();

    const group = wrapper.find('.game__exchange');
    expect(group.exists()).toBe(true);
    expect(group.classes()).toContain('game__players');
    expect(group.attributes('role')).toBe('group');
    expect(group.attributes('aria-label')).toBe('换三张');
    expect(flat(group.find('.game__players-label').text())).toBe('换三张');

    const options = group.findAll('.game__player-option');
    expect(options.map((o) => flat(o.text()))).toEqual(['开', '关']);
    expect(options[0]!.attributes('aria-pressed')).toBe('true');
    expect(options[1]!.attributes('aria-pressed')).toBe('false');
    expect(flat(group.find('.game__players-hint').text())).toBe('开启：开局交换三张牌');
    expect(wrapper.find('.game__match .game__player-option').exists()).toBe(false);

    await options[1]!.trigger('click');
    await flushPromises();
    expect(store.mahjongExchangeThreeSelected('xzdd')).toBe(false);
    expect(store.activeMahjongProfileId).toBe('xzdd_exchange_off');
    const after = wrapper.find('.game__exchange');
    expect(flat(after.find('.game__player-option--active').text())).toBe('关');
    expect(after.findAll('.game__player-option')[1]!.attributes('aria-pressed')).toBe('true');
    expect(flat(after.find('.game__players-hint').text())).toBe('关闭：开局不换三张');
  });

  it('未开放 selectable=false 不渲染', async () => {
    const config = makeConfig({ variants: { xzdd: variantCfg({ exchangeThreeSelectable: false }) } });
    const store = setupMahjong('xzdd', config);
    expect(store.mahjongExchangeThreeSelectable('xzdd')).toBe(false);
    const { wrapper } = mountGame(pageRoute({ config }));
    await flushPromises();
    expect(wrapper.find('.game__exchange').exists()).toBe(false);
  });

  it('非麻将不渲染（即使 xzdd selectable=true 残留）', async () => {
    const config = makeConfig({
      variants: { xzdd: variantCfg({ exchangeThreeSelectable: true }) },
      games: {
        paodekuai: {
          enabled: true,
          supportedPlayerCounts: [3],
          defaultPlayerCount: 3,
          baseScoreLevels: [{ name: '快跑场', baseScore: 15 }],
          freeRoomEnabled: true,
          goldRoomEnabled: false,
          friendRoomEnabled: true,
          entryMultiplier: 10,
        },
      },
    });
    const store = useGameStore();
    store.setClientConfig(config);
    store.setActiveMode('paodekuai');
    store.setSelectedBaseScore(15);
    expect(store.mahjongExchangeThreeSelectable('xzdd'), '正对照：store getter 为 true').toBe(true);
    const { wrapper } = mountGame(pageRoute({ config }));
    await flushPromises();
    expect(wrapper.find('.game__exchange').exists()).toBe(false);
  });

  it('sx/tdh 异常配置 selectable=true 也不渲染', async () => {
    for (const variant of ['sx', 'tdh'] as const) {
      const config = makeConfig({
        variants: {
          xzdd: variantCfg({ exchangeThreeSelectable: true }),
          [variant]: variantCfg({ exchangeThreeSelectable: true }),
        },
      });
      const store = setupMahjong(variant, config);
      expect(store.mahjongExchangeThreeSelectable(variant), '正对照：store getter 为 true').toBe(true);
      const { wrapper } = mountGame(pageRoute({ config }));
      await flushPromises();
      expect(wrapper.find('.game__exchange').exists(), `${variant} 不得渲染换三张`).toBe(false);
      wrapper.unmount();
      wrappers.pop();
    }
  });

  it('xlch / xzdd_hz 按变体独立渲染与写 profileId', async () => {
    const config = makeConfig({
      variants: {
        xzdd: variantCfg({ exchangeThreeSelectable: false }),
        xlch: variantCfg({ exchangeThreeSelectable: true }),
        xzdd_hz: variantCfg({ exchangeThreeSelectable: true }),
      },
    });
    const store = setupMahjong('xlch', config);
    const { wrapper } = mountGame(pageRoute({ config }));
    await flushPromises();
    expect(wrapper.find('.game__exchange').exists()).toBe(true);
    await wrapper.findAll('.game__exchange .game__player-option')[1]!.trigger('click');
    await flushPromises();
    expect(store.activeMahjongProfileId).toBe('xlch_exchange_off');
    wrapper.unmount();
    wrappers.pop();

    store.setActiveMode('mahjong', 'xzdd_hz');
    const hz = mountGame(pageRoute({ config }));
    await flushPromises();
    expect(hz.wrapper.find('.game__exchange').exists(), '红中血战同样展示').toBe(true);
    await hz.wrapper.findAll('.game__exchange .game__player-option')[1]!.trigger('click');
    await flushPromises();
    expect(store.activeMahjongProfileId).toBe('xzdd_hz_exchange_off');
  });

  it('匹配中/在途 busy 隐藏；ack 失败后恢复且请求已带当前 profileId', async () => {
    const store = setupMahjong('xzdd');
    const { wrapper, socket } = mountGame(pageRoute());
    await flushPromises();
    await wrapper.findAll('.game__exchange .game__player-option')[1]!.trigger('click');
    await flushPromises();
    expect(store.activeMahjongProfileId).toBe('xzdd_exchange_off');

    const matchBtn = wrapper.find('.game__match button');
    await matchBtn.trigger('click');
    await nextTick();
    expect(wrapper.find('.game__exchange').exists(), '请求在途 busy 隐藏').toBe(false);
    const req = socket.emittedOf('room.match')[0];
    expect(req, '开始游戏已发 room.match').toBeDefined();
    expect(
      (req!.env.payload as { profileId?: string }).profileId,
      '请求 payload 带当前选择 profileId',
    ).toBe('xzdd_exchange_off');
    req!.ack(null, { code: 10001 });
    await flushPromises();
    expect(wrapper.find('.game__exchange').exists(), 'ack 非 0 后恢复可见').toBe(true);
    expect(store.mahjongExchangeThreeSelected('xzdd')).toBe(false);

    store.setMatching(true);
    await nextTick();
    expect(wrapper.find('.game__exchange').exists(), '匹配中隐藏').toBe(false);
    store.setMatching(false);
    await nextTick();
    expect(wrapper.find('.game__exchange').exists(), '取消匹配恢复').toBe(true);
  });

  it('规则弹层随选择同步（先开→切关后为关）', async () => {
    const store = setupMahjong('xzdd');
    const { wrapper } = mountGame(pageRoute());
    await flushPromises();
    await wrapper.find('.game__rule-open').trigger('click');
    await flushPromises();
    expect(wrapper.find('.game__rule-body').text()).toContain('换三张：开');
    await wrapper.find('.game__rule-close').trigger('click');
    await flushPromises();

    await wrapper.findAll('.game__exchange .game__player-option')[1]!.trigger('click');
    await flushPromises();
    expect(store.mahjongExchangeThreeSelected('xzdd')).toBe(false);
    await wrapper.find('.game__rule-open').trigger('click');
    await flushPromises();
    const text = wrapper.find('.game__rule-body').text();
    expect(text).toContain('换三张：关');
    expect(text).not.toContain('换三张：开');
  });

  it('切换换三张后重拉好友房列表，只保留新 profile 房且进房带该房 profileId', async () => {
    const config = makeConfig();
    const store = setupMahjong('xzdd', config);
    const rooms: RoomInfo[] = [
      roomFixture('ROOMON', { profileId: 'xzdd_exchange_on' }),
      roomFixture('ROOMOFF', { profileId: 'xzdd_exchange_off' }),
      roomFixture('ROOMBASE'),
      roomFixture('ROOMXL', { variant: 'xlch', profileId: 'xlch_exchange_on' }),
    ];
    const { wrapper, socket, calls } = mountGame(pageRoute({ config, rooms }));
    await flushPromises();
    await openFriends(wrapper);
    let items = wrapper.findAll('.game__item');
    expect(items.map((i) => flat(i.text()))).toEqual([expect.stringContaining('ROOMON')]);
    expect(wrapper.text()).not.toContain('ROOMOFF');
    expect(wrapper.text()).not.toContain('ROOMBASE');
    expect(wrapper.text()).not.toContain('ROOMXL');
    expect(
      wrapper.find('.game__friends-close .game__friends-close-icon').attributes('src'),
      '好友房关闭按钮带 icon-close 图标',
    ).toBe('/static/ui/icon-close.png');
    expect(wrapper.find('.game__friends-close').text().trim()).toBe('关闭');
    await wrapper.find('.game__friends-close').trigger('click');
    await flushPromises();

    const roomGetsBefore = calls.filter(
      (c) => (c.init?.method ?? 'GET') === 'GET' && c.url.includes('/rooms'),
    ).length;
    // 点当前已选项（开）短路：不重复拉列表
    await wrapper.findAll('.game__exchange .game__player-option')[0]!.trigger('click');
    await flushPromises();
    expect(
      calls.filter((c) => (c.init?.method ?? 'GET') === 'GET' && c.url.includes('/rooms')).length,
      '点当前已选项不重拉房间列表',
    ).toBe(roomGetsBefore);
    await wrapper.findAll('.game__exchange .game__player-option')[1]!.trigger('click');
    await flushPromises();
    expect(store.activeMahjongProfileId).toBe('xzdd_exchange_off');
    const roomGetsAfter = calls.filter(
      (c) => (c.init?.method ?? 'GET') === 'GET' && c.url.includes('/rooms'),
    ).length;
    expect(roomGetsAfter, '切换后重拉房间列表').toBe(roomGetsBefore + 1);

    await openFriends(wrapper);
    items = wrapper.findAll('.game__item');
    expect(items.map((i) => flat(i.text()))).toEqual([expect.stringContaining('ROOMOFF')]);
    expect(wrapper.text()).not.toContain('ROOMON');
    await items[0]!.trigger('click');
    await flushPromises();
    const restJoin = calls.find(
      (c) => c.init?.method === 'POST' && c.url.includes('/rooms/ROOMOFF/join'),
    );
    expect(JSON.parse(String(restJoin!.init?.body))).toEqual({
      gameType: 'mahjong',
      profileId: 'xzdd_exchange_off',
    });
    expect(socket.emittedOf('room.join')[0]!.env.payload).toEqual({
      roomCode: 'ROOMOFF',
      gameType: 'mahjong',
      profileId: 'xzdd_exchange_off',
    });
  });
});
