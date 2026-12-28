/**
 * Task 5：开始游戏页顶栏「规则 / 战绩」。
 *
 * 判据：
 *  ① 顶栏渲染「规则」「战绩」按钮；
 *  ② 点「规则」打开共享规则弹层（`.game__rule-dialog` / `.game__rule-title` / `.game__rule-body`），
 *     不跳页；遮罩/关闭按钮关闭、面板点击不关闭；
 *  ③ 规则内容按当前模式/变体：斗地主静态文案；麻将两变体各读各的动态规则视图；
 *  ④ 刷新门控：麻将打开规则恰好发一次 /config、关闭不刷新；非麻将（即使残留 activeVariant）
 *     打开规则不刷新；非法 activeModeKey 时按钮仍可用、弹层回落默认玩法；
 *  ⑤ 点「战绩」`uni.navigateTo('/pages/history/history')`（pages.json 含 subPackages 展开；
 *     `auth.page` 仍为 game）；匹配中战绩禁用、规则仍可打开；
 *  ⑥ 源码：game.vue 仍不得出现「斗地主」字面量；`.game__bar .btn { margin: 0; }` 保留。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DEFAULT_CHENGDU_RULES,
  mahjongRulesClientView,
  type GameType,
} from '@fight-the-landlord/protocol';
import GamePage from '../src/pages/game/game.vue';
import { useAuthStore } from '../src/stores/auth';
import { useGameStore, type ClientConfigState } from '../src/stores/game';
import { startGameSession, stopGameSession } from '../src/composables/useGameSession';
import { clearSession } from '../src/net/storage';
import { clientConfig } from '../src/config';
import { SRC_ROOT, collectSourceFiles, stripComments } from './helpers/source-scan';
import { installUniStub, type UniStub } from './helpers/uni-stub';
import { FakeSocket } from './helpers/fake-socket';

let pinia: ReturnType<typeof createPinia>;
let uni: UniStub;
let wrappers: VueWrapper[] = [];
let configFetchCount = 0;

function flat(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function ok(body: unknown) {
  return { ok: true, status: 200, text: async () => JSON.stringify(body) };
}

/** 客户端配置夹具：斗地主 + 麻将三变体（xzdd/xlch 档位不同）。 */
function gameConfig(): ClientConfigState {
  const levels = [{ name: '休闲场', baseScore: 15 }];
  const variant = (entryMultiplier: number, baseScoreLevels: Array<{ name: string; baseScore: number }>) => ({
    enabled: true,
    entryMultiplier,
    baseScoreLevels,
    freeRoomEnabled: true,
    goldRoomEnabled: false,
    friendRoomEnabled: true,
  });
  const game = (id: GameType) => ({
    enabled: true,
    supportedPlayerCounts: id === 'mahjong' ? [4] : [3],
    defaultPlayerCount: id === 'mahjong' ? 4 : 3,
    baseScoreLevels: levels,
    freeRoomEnabled: true,
    goldRoomEnabled: false,
    friendRoomEnabled: true,
    entryMultiplier: 10,
  });
  return {
    baseScoreLevels: levels,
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
      doudizhu: game('doudizhu'),
      paodekuai: game('paodekuai'),
      mahjong: {
        ...game('mahjong'),
        variants: {
          xzdd: variant(10, [{ name: '血战场', baseScore: 15 }]),
          xlch: variant(20, [{ name: '血流场', baseScore: 10 }]),
        },
      },
    },
  } as ClientConfigState;
}

function mahjongRules(fanCap: number) {
  const base = mahjongRulesClientView(DEFAULT_CHENGDU_RULES);
  return {
    ...base,
    fanCap,
    fanTable: { ...base.fanTable, longQiDui: 0 },
    optionalFans: { ...base.optionalFans, perGang: 1 },
  };
}

function setupStore(
  mode: { id: 'doudizhu' } | { id: 'paodekuai' } | { id: 'mahjong'; variant: 'xzdd' | 'xlch' },
) {
  const store = useGameStore();
  store.setClientConfig(gameConfig());
  store.setMahjongRules('xzdd', mahjongRules(6));
  store.setMahjongRules('xlch', mahjongRules(5));
  if (mode.id === 'mahjong') store.setActiveMode('mahjong', mode.variant);
  else store.setActiveMode(mode.id);
  store.setSelectedBaseScore(15);
  return store;
}

function loginAndEnterGame() {
  const auth = useAuthStore();
  auth.applySession({
    accessToken: 'a1',
    refreshToken: 'r1',
    user: { id: 'u1', phone: '', nickname: '阿豆' },
  });
  auth.navigate('game');
  uni.resetCalls();
  return auth;
}

function mountGame(): VueWrapper {
  startGameSession(() => new FakeSocket());
  const wrapper = mount(GamePage, { global: { plugins: [pinia] } });
  wrappers.push(wrapper);
  return wrapper;
}

beforeEach(() => {
  pinia = createPinia();
  setActivePinia(pinia);
  uni = installUniStub();
  localStorage.clear();
  clientConfig.token = '';
  configFetchCount = 0;
  wrappers = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.includes('/config')) {
        configFetchCount += 1;
        return ok({ code: 0, data: null });
      }
      if (url.includes('/card-counter/status')) {
        return ok({ code: 0, data: { credits: 0, passExpiresAt: null } });
      }
      return ok({ code: 0, data: [] });
    }),
  );
});

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()!.unmount();
  stopGameSession();
  clearSession();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Task 5：开始游戏页顶栏规则 / 战绩入口', () => {
  it('顶栏渲染「规则」「战绩」两个按钮', async () => {
    setupStore({ id: 'doudizhu' });
    loginAndEnterGame();
    const wrapper = mountGame();
    await flushPromises();
    expect(flat(wrapper.find('.game__bar .game__rule-open').text())).toBe('规则');
    expect(flat(wrapper.find('.game__bar .game__history-open').text())).toBe('战绩');
  });

  it('玩法横幅使用真实图标素材，场次卡不再重复显示 iconChar 徽章', async () => {
    setupStore({ id: 'paodekuai' });
    loginAndEnterGame();
    const wrapper = mountGame();
    await flushPromises();
    const icon = wrapper.find('.game__hero-icon');
    expect(icon.classes()).toContain('game__hero-icon--image');
    expect(icon.attributes('src')).toBe('/static/ui/mode-pdk.png');
    expect(wrapper.findAll('.game__hero-icon')).toHaveLength(1);
    expect(wrapper.find('.game__hero-icon--fallback').exists()).toBe(false);
    expect(wrapper.find('.game__scene-emblem').exists()).toBe(false);

    const code = stripComments(
      collectSourceFiles().find((f) => f.path === 'src/pages/game/game.vue')!.content,
    );
    expect(code, '缺图兜底分支保留').toContain('game__hero-icon--fallback');
    expect(code).toContain('mode.iconChar');
    const fallbackBlock = /\.game__hero-icon--fallback\s*\{([^}]*)\}/.exec(code)?.[1] ?? '';
    expect(fallbackBlock, '兜底样式只挂 fallback').toMatch(/background:\s*linear-gradient/);
    const imageBlock = /\.game__hero-icon--image\s*\{([^}]*)\}/.exec(code)?.[1] ?? '';
    expect(imageBlock).not.toMatch(/background(?:-image)?\s*:/);
    expect(imageBlock).not.toMatch(/border(?:-color)?\s*:/);
    // 共享基块与小屏收敛块也不得带背景/边框（否则图片分支会继承朱红底/金框）
    const baseBlocks = [...code.matchAll(/\.game__hero-icon\s*\{([^}]*)\}/g)].map((m) => m[1]!);
    expect(baseBlocks.length).toBeGreaterThanOrEqual(2);
    for (const block of baseBlocks) {
      expect(block).not.toMatch(/background(?:-image)?\s*:/);
      expect(block).not.toMatch(/border(?:-color)?\s*:/);
    }
  });

  it('点规则打开弹层且不跳页；关闭按钮与遮罩关闭，面板点击不关闭', async () => {
    setupStore({ id: 'doudizhu' });
    const auth = loginAndEnterGame();
    const navigateSpy = vi.spyOn(auth, 'navigate');
    const wrapper = mountGame();
    await flushPromises();

    await wrapper.find('.game__rule-open').trigger('click');
    await flushPromises();
    expect(wrapper.find('.game__rule-dialog').exists()).toBe(true);
    expect(flat(wrapper.find('.game__rule-title').text())).toContain('斗地主 玩法介绍');
    expect(flat(wrapper.find('.game__rule-body').text())).toContain('王炸');
    expect(navigateSpy).not.toHaveBeenCalled();
    expect(uni.calls.reLaunch).toEqual([]);

    await wrapper.find('.rule-panel').trigger('click');
    expect(wrapper.find('.game__rule-dialog').exists(), '面板内点击不关闭').toBe(true);

    await wrapper.find('.game__rule-close').trigger('click');
    expect(wrapper.find('.game__rule-dialog').exists()).toBe(false);

    await wrapper.find('.game__rule-open').trigger('click');
    await flushPromises();
    await wrapper.find('.game__rule-dialog').trigger('click');
    expect(wrapper.find('.game__rule-dialog').exists(), '点遮罩关闭').toBe(false);
  });

  it('麻将两变体各显示各自的动态规则视图，不串用', async () => {
    setupStore({ id: 'mahjong', variant: 'xzdd' });
    loginAndEnterGame();
    const wrapper = mountGame();
    await flushPromises();

    await wrapper.find('.game__rule-open').trigger('click');
    await flushPromises();
    expect(flat(wrapper.find('.game__rule-title').text())).toContain('四川麻将·血战到底 玩法介绍');
    const xzddBody = flat(wrapper.find('.game__rule-body').text());
    expect(xzddBody).toContain('封顶 6 番（×32）');
    expect(xzddBody).not.toContain('封顶 5 番（×16）');
    await wrapper.find('.game__rule-close').trigger('click');

    useGameStore().setActiveMode('mahjong', 'xlch');
    await nextTick();
    await wrapper.find('.game__rule-open').trigger('click');
    await flushPromises();
    expect(flat(wrapper.find('.game__rule-title').text())).toContain('四川麻将·血流成河 玩法介绍');
    const xlchBody = flat(wrapper.find('.game__rule-body').text());
    expect(xlchBody).toContain('封顶 5 番（×16）');
    expect(xlchBody).not.toContain('封顶 6 番（×32）');
  });

  it('麻将打开规则恰好刷新一次 /config、关闭不刷新；非麻将（残留 xlch）不刷新', async () => {
    setupStore({ id: 'mahjong', variant: 'xzdd' });
    loginAndEnterGame();
    const wrapper = mountGame();
    await flushPromises();
    expect(configFetchCount, '挂载期不发 /config').toBe(0);

    await wrapper.find('.game__rule-open').trigger('click');
    await flushPromises();
    expect(configFetchCount).toBe(1);
    await wrapper.find('.game__rule-close').trigger('click');
    await flushPromises();
    expect(configFetchCount).toBe(1);
    wrapper.unmount();
    wrappers.pop();

    const store = useGameStore();
    store.setActiveMode('doudizhu');
    store.setActiveVariant('xlch'); // 残留变体：非麻将不得触发刷新
    await flushPromises();
    const second = mountGame();
    await flushPromises();
    await second.find('.game__rule-open').trigger('click');
    await flushPromises();
    expect(configFetchCount, '非麻将打开规则不刷新').toBe(1);
    expect(second.find('.game__rule-dialog').exists()).toBe(true);
  });

  it('非法 activeModeKey：规则按钮仍可用，弹层回落默认玩法规则', async () => {
    const store = setupStore({ id: 'doudizhu' });
    store.setActiveMode('nope');
    loginAndEnterGame();
    const wrapper = mountGame();
    await flushPromises();

    await wrapper.find('.game__rule-open').trigger('click');
    await flushPromises();
    expect(flat(wrapper.find('.game__rule-title').text())).toContain('斗地主 玩法介绍');
    expect(flat(wrapper.find('.game__rule-body').text())).toContain('王炸');
  });

  it('点战绩 → navigateTo 历史页（pages.json 含 subPackages 展开），auth.page 不变', async () => {
    setupStore({ id: 'doudizhu' });
    const auth = loginAndEnterGame();
    const wrapper = mountGame();
    await flushPromises();
    const navigateSpy = vi.spyOn(auth, 'navigate');

    await wrapper.find('.game__history-open').trigger('click');
    expect(uni.calls.navigateTo).toEqual(['/pages/history/history']);
    expect(auth.page).toBe('game');
    expect(navigateSpy).not.toHaveBeenCalled();

    const pagesJson = JSON.parse(readFileSync(join(SRC_ROOT, 'pages.json'), 'utf8')) as {
      pages: { path: string }[];
      subPackages?: { root: string; pages: { path: string }[] }[];
    };
    const declared = [
      ...pagesJson.pages.map((p) => `/${p.path}`),
      ...(pagesJson.subPackages ?? []).flatMap((sp) =>
        sp.pages.map((p) => `/${sp.root}/${p.path}`),
      ),
    ];
    expect(declared).toContain(uni.calls.navigateTo[0]);
  });

  it('匹配中「战绩」禁用且不导航；「规则」仍可打开', async () => {
    const store = setupStore({ id: 'doudizhu' });
    loginAndEnterGame();
    const wrapper = mountGame();
    await flushPromises();

    store.setMatching(true);
    await nextTick();
    expect(wrapper.find('.game__history-open').attributes('disabled')).toBeDefined();
    await wrapper.find('.game__history-open').trigger('click');
    expect(uni.calls.navigateTo).toEqual([]);

    await wrapper.find('.game__rule-open').trigger('click');
    await flushPromises();
    expect(wrapper.find('.game__rule-dialog').exists()).toBe(true);
  });

  it('源码级：game.vue 不含「斗地主」字面量，且顶栏按钮 margin:0 规则保留', () => {
    const game = collectSourceFiles().find((f) => f.path === 'src/pages/game/game.vue');
    expect(game).toBeDefined();
    const code = stripComments(game!.content);
    expect(code).not.toContain('斗地主');
    expect(code).toMatch(/\.game__bar\s+\.btn\s*\{[^}]*margin:\s*0\s*;/);
  });
});
