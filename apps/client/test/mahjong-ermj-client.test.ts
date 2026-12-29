import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import {
  DEFAULT_ERMJ_RULES_CONFIG,
  parseMahjongRules,
  type MahjongPlayerView,
} from '@fight-the-landlord/protocol';
import { GAME_MODES, modeKeyOf } from '../src/gameModes';
import TablePage from '../src/pages/table/table.vue';
import { useAuthStore } from '../src/stores/auth';
import { useGameStore } from '../src/stores/game';
import { startGameSession, stopGameSession } from '../src/composables/useGameSession';
import { APP_ROOT, collectSourceFiles, stripComments } from './helpers/source-scan';
import { FakeSocket } from './helpers/fake-socket';

describe('二人麻将客户端（ermj）', () => {
  it('大厅卡：variant/key/theme/tagline', () => {
    const card = GAME_MODES.find((m) => modeKeyOf(m) === 'mahjong:ermj');
    expect(card).toBeDefined();
    expect(card!.theme).toBe('ermj');
    expect(card!.icon).toBe('mode-ermj.png');
    expect(card!.name).toBe('二人麻将');
    expect(card!.description).toContain('二人麻将');
    expect(card!.description).toContain('64 张');
  });

  it('源码闸：麻将统一走 MahjongBoard，无 Board2P / 2p 布局残留', () => {
    const files = collectSourceFiles();
    const table = files.find((f) => f.path.endsWith('src/pages/table/table.vue'));
    expect(table, '必须读到 table.vue').toBeDefined();
    const tableCode = stripComments(table!.content);
    expect(tableCode).toContain('<MahjongBoard');
    expect(tableCode).not.toContain('MahjongBoard2P');
    expect(tableCode).not.toContain(':is=');
    for (const f of files) {
      expect(f.path, 'src 不得再引用 Board2P').not.toContain('MahjongBoard2P');
      expect(f.path, 'src 不得再引用 2p 布局').not.toContain('mahjong-layout-2p');
      expect(stripComments(f.content), f.path).not.toMatch(/MahjongBoard2P|mahjong-layout-2p/);
    }
    expect(
      existsSync(join(APP_ROOT, 'src/components/table/mahjong/MahjongBoard2P.vue')),
    ).toBe(false);
    expect(existsSync(join(APP_ROOT, 'src/game/mahjong-layout-2p.ts'))).toBe(false);
  });
});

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

describe('二人麻将 2P 牌桌路由（复用 MahjongBoard）', () => {
  let pinia: ReturnType<typeof createPinia>;
  const mounted: VueWrapper[] = [];

  beforeEach(() => {
    pinia = createPinia();
    setActivePinia(pinia);
    localStorage.clear();
  });
  afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    stopGameSession();
  });

  function setup(view: MahjongPlayerView) {
    const socket = new FakeSocket();
    startGameSession(() => socket);
    const auth = useAuthStore();
    auth.enterAsDevUser();
    auth.navigate('table');
    const store = useGameStore();
    store.setRoom('ERMJ1', 0);
    // 路由渲染断言：applySnapshot 不做协议入站校验（校验由 FakeSocket 入站路径覆盖）。
    store.applySnapshot(view);
    const wrapper = mount(TablePage, { global: { plugins: [pinia] } });
    mounted.push(wrapper);
    return { socket, wrapper, store };
  }

  it('渲染 2P ermj 视图走 MahjongBoard（.mj 存在、无独立 2P 牌桌、2 座位）', async () => {
    const { wrapper, store } = setup(ermjView());
    await flushPromises();
    expect(store.view).not.toBeNull();
    expect(store.mahjongView).not.toBeNull();
    expect(wrapper.find('.mj').exists()).toBe(true);
    expect(wrapper.find('.mj2p').exists()).toBe(false);
    expect(wrapper.findAll('.mj__plate')).toHaveLength(2);
  });

  it('吃候选点击经壳发出 game.play，payload 带 mahjong 动作与 windowId', async () => {
    const chiTiles = [
      { s: 0 as const, r: 1 },
      { s: 0 as const, r: 2 },
    ];
    const { socket, wrapper } = setup(
      ermjView({
        state: 'claim',
        currentPlayer: 1,
        activeSeats: [0],
        windowId: 'claim:1',
        discards: [[], [{ s: 0, r: 3 }]],
        claimsForMe: [
          { claim: 'chi', tile: { s: 0, r: 3 }, tiles: chiTiles },
          { claim: 'pass' },
        ],
      }),
    );
    await flushPromises();
    const chi = wrapper.find('.mj-tray__btn--chi');
    expect(chi.exists()).toBe(true);
    await chi.trigger('click');
    await flushPromises();
    const sent = socket.emittedOf('game.play');
    expect(sent).toHaveLength(1);
    expect(sent[0]!.env.payload).toEqual({
      mahjong: { type: 'claim', claim: 'chi', tiles: chiTiles },
    });
    expect(sent[0]!.env.windowId).toBe('claim:1');
  });
});
