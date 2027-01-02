import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import {
  DEFAULT_ERMJ_RULES_CONFIG,
  parseMahjongRules,
  type MahjongPlayerView,
} from '@fight-the-landlord/protocol';
import TablePage from '../src/pages/table/table.vue';
import { useAuthStore } from '../src/stores/auth';
import { useGameStore } from '../src/stores/game';
import { startGameSession, stopGameSession } from '../src/composables/useGameSession';
import { clientConfig } from '../src/config';
import { saveSession } from '../src/net/storage';
import { FakeSocket } from './helpers/fake-socket';

/**
 * Task 13：`table.vue` 接线 —— 点击麻将座位牌 → 信息卡拉取玩家麻将战绩。
 *
 * 判据只钉页面接线（props 透传 / emit → store.fetchPlayerStats → REST URL → 卡片文本），
 * 取数细节（缓存、seq、坏形状）在 `player-stats-store.test.ts` / `rest-player-stats.test.ts`。
 */
function ermjView(over: Partial<MahjongPlayerView> = {}): MahjongPlayerView {
  return {
    roomCode: 'ERMJ1',
    gameType: 'mahjong',
    playerCount: 2,
    variant: 'ermj',
    version: 1,
    state: 'play',
    baseScore: 15,
    seat: 0,
    hand: [{ s: 0, r: 1 }],
    cardCounts: [1, 13],
    trustees: [false, false],
    currentPlayer: 0,
    recentActions: [],
    turnDeadlineAt: 1_700_000_030_000,
    activeSeats: [0],
    tingSeats: [],
    dealerSeat: 0,
    wallCount: 37,
    lackSuits: [null, null],
    melds: [[], []],
    discards: [[], []],
    isOut: [false, false],
    huInfos: [],
    claimsForMe: [],
    mahjongRules: parseMahjongRules({
      preset: 'ermj',
      ermj: {
        ...DEFAULT_ERMJ_RULES_CONFIG,
        gangScores: { ...DEFAULT_ERMJ_RULES_CONFIG.gangScores },
      },
    }),
    revealedHands: [],
    windowId: 'turn:1',
    ...over,
  };
}

describe('麻将牌桌：点击座位牌 → 信息卡战绩取数接线', () => {
  let pinia: ReturnType<typeof createPinia>;
  const mounted: VueWrapper[] = [];
  const calls: string[] = [];
  let routeBody: (url: string) => unknown;

  beforeEach(() => {
    pinia = createPinia();
    setActivePinia(pinia);
    localStorage.clear();
    calls.length = 0;
    routeBody = () => ({ code: 0, data: { games: 12, wins: 5, maxFan: 4 } });
    clientConfig.token = 'a1';
    saveSession({
      accessToken: 'a1',
      refreshToken: 'r1',
      userId: 'u1',
      phone: '',
      nickname: '',
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(String(url));
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify(routeBody(String(url))),
        };
      }),
    );
  });

  afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    stopGameSession();
    vi.unstubAllGlobals();
    clientConfig.token = '';
  });

  function setup() {
    const socket = new FakeSocket();
    startGameSession(() => socket);
    const auth = useAuthStore();
    auth.enterAsDevUser();
    auth.navigate('table');
    const store = useGameStore();
    store.setRoom('ERMJ1', 0);
    // 路由渲染断言：applySnapshot 不做协议入站校验（校验由 FakeSocket 入站路径覆盖）。
    store.applySnapshot(ermjView());
    const wrapper = mount(TablePage, { global: { plugins: [pinia] } });
    mounted.push(wrapper);
    return { socket, wrapper, store };
  }

  const statValues = (wrapper: VueWrapper): string[] =>
    wrapper.findAll('.mj-info .mj-info__stat-value').map((n) => n.text());

  it('点 top 座位牌 → GET /players/u-opp/mahjong-stats → 卡片显示 12 / 42% / 4', async () => {
    const { wrapper, store } = setup();
    store.applyRoomState({
      players: [
        { id: 'u-0', seat: 0, nickname: '我' },
        { id: 'u-opp', seat: 1, nickname: '甲', balance: 4200, avatar: '' },
      ],
    });
    await flushPromises();

    const plate = wrapper.find('.mj__plate[data-plate="top"]');
    expect(plate.exists()).toBe(true);
    await plate.trigger('click');

    const statCalls = calls.filter((u) => u.includes('/mahjong-stats'));
    expect(statCalls).toHaveLength(1);
    expect(statCalls[0]).toContain('/players/u-opp/mahjong-stats');

    await flushPromises();
    expect(wrapper.find('.mj-info').exists()).toBe(true);
    expect(statValues(wrapper)).toEqual(['12', '42%', '4']);
    expect(wrapper.find('.mj-info__retry').exists()).toBe(false);
  });

  it('机器人名册 id（现网形如 p_<8位hex>）：p_1a2b3c4d 照样请求（不特判），0 局/无最高番显示 0 / — / — 无重试', async () => {
    routeBody = () => ({ code: 0, data: { games: 0, wins: 0, maxFan: null } });
    const { wrapper, store } = setup();
    // 生产机器人 roster id = displayId `p_<8位hex>`（旧 `bot-` 前缀经 toOutboundPlayerId 掩码成 seat-N）
    store.applyRoomState({
      players: [
        { id: 'u-0', seat: 0, nickname: '我' },
        { id: 'p_1a2b3c4d', seat: 1, nickname: '甲', balance: 4200, avatar: '' },
      ],
    });
    await flushPromises();

    await wrapper.find('.mj__plate[data-plate="top"]').trigger('click');

    const statCalls = calls.filter((u) => u.includes('/mahjong-stats'));
    expect(statCalls).toHaveLength(1);
    expect(statCalls[0]).toContain('/players/p_1a2b3c4d/mahjong-stats');

    await flushPromises();
    expect(statValues(wrapper)).toEqual(['0', '—', '—']);
    expect(wrapper.find('.mj-info__retry').exists()).toBe(false);
  });

  it('名册缺 id：点击不发请求，战绩三格全 — 且无重试', async () => {
    const { wrapper, store } = setup();
    store.applyRoomState({ players: [{ seat: 1, nickname: '甲' }] });
    await flushPromises();

    await wrapper.find('.mj__plate[data-plate="top"]').trigger('click');

    expect(calls.filter((u) => u.includes('/mahjong-stats'))).toHaveLength(0);
    expect(wrapper.find('.mj-info').exists()).toBe(true);
    expect(statValues(wrapper)).toEqual(['—', '—', '—']);
    expect(wrapper.find('.mj-info__retry').exists()).toBe(false);
  });
});
