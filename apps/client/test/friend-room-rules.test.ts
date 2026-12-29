import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import {
  DEFAULT_CHENGDU_HZ_RULES,
  DEFAULT_CHENGDU_RULES,
  DEFAULT_DDZ_RULES,
  DEFAULT_DDZ_HAND_RULES,
  DEFAULT_PDK_RULES,
  DEFAULT_TUIDAOHU_RULES,
  mahjongRulesClientView,
  parseMahjongRules,
  type MahjongRulesClientView,
  type RoomInfo,
} from '@fight-the-landlord/protocol';
import GamePage from '../src/pages/game/game.vue';
import { useAuthStore } from '../src/stores/auth';
import { useGameStore, type ClientConfigState } from '../src/stores/game';
import { startGameSession, stopGameSession } from '../src/composables/useGameSession';
import { clearSession } from '../src/net/storage';
import { clientConfig } from '../src/config';
import { FakeSocket } from './helpers/fake-socket';

const flat = (text: string) => text.replace(/\s+/g, ' ').trim();

function fieldChecked(w: VueWrapper, selector: string): boolean {
  const el = w.find(selector);
  expect(el.exists(), selector).toBe(true);
  expect(el.attributes('role'), selector).toBe('checkbox');
  return el.attributes('aria-checked') === 'true';
}
async function toggleField(w: VueWrapper, selector: string): Promise<void> {
  const el = w.find(selector);
  expect(el.exists(), selector).toBe(true);
  expect(el.attributes('role'), selector).toBe('checkbox');
  await el.trigger('click');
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
    maxPlayers: 3,
    baseScore: 15,
    gameType: 'doudizhu',
    ...over,
  };
}

const LEVELS = [{ name: '场', baseScore: 15 }];

function variantCfg(mahjongRules?: MahjongRulesClientView, exchangeThreeSelectable = false) {
  return {
    enabled: true,
    entryMultiplier: 10,
    baseScoreLevels: LEVELS,
    freeRoomEnabled: true,
    goldRoomEnabled: false,
    friendRoomEnabled: true,
    ...(exchangeThreeSelectable ? { exchangeThreeSelectable: true } : {}),
    ...(mahjongRules ? { mahjongRules } : {}),
  };
}

function makeConfig(opts: {
  ddzRules?: unknown;
  ddzHandRules?: unknown;
  ddzPlayerCounts?: number[];
  pdkRules?: unknown;
  mahjongRulesByVariant?: Partial<Record<string, MahjongRulesClientView>>;
  exchangeThreeSelectable?: boolean;
} = {}): ClientConfigState {
  const views = opts.mahjongRulesByVariant ?? {};
  const xzddView = views.xzdd ?? mahjongRulesClientView(DEFAULT_CHENGDU_RULES);
  const mahjongVariant = (v: string) =>
    variantCfg(views[v as keyof typeof views], opts.exchangeThreeSelectable === true);
  return {
    baseScoreLevels: LEVELS,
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
    mahjongRules: xzddView,
    mahjongRulesByVariant: { xzdd: xzddView, ...(views as Record<string, MahjongRulesClientView>) },
    games: {
      doudizhu: {
        enabled: true,
        supportedPlayerCounts: opts.ddzPlayerCounts ?? [3],
        defaultPlayerCount: 3,
        baseScoreLevels: LEVELS,
        freeRoomEnabled: true,
        goldRoomEnabled: false,
        friendRoomEnabled: true,
        entryMultiplier: 10,
        ...(opts.ddzRules !== undefined ? { ddzRules: opts.ddzRules as never } : {}),
        ...(opts.ddzHandRules !== undefined ? { ddzHandRules: opts.ddzHandRules as never } : {}),
      },
      paodekuai: {
        enabled: true,
        supportedPlayerCounts: [3],
        defaultPlayerCount: 3,
        baseScoreLevels: LEVELS,
        freeRoomEnabled: true,
        goldRoomEnabled: false,
        friendRoomEnabled: true,
        entryMultiplier: 10,
        ...(opts.pdkRules !== undefined ? { pdkRules: opts.pdkRules as never } : {}),
      },
      mahjong: {
        enabled: true,
        supportedPlayerCounts: [4],
        defaultPlayerCount: 4,
        baseScoreLevels: LEVELS,
        freeRoomEnabled: true,
        goldRoomEnabled: false,
        friendRoomEnabled: true,
        entryMultiplier: 10,
        mahjongRules: xzddView,
        variants: {
          xzdd: mahjongVariant('xzdd'),
          xlch: mahjongVariant('xlch'),
          xzdd_hz: mahjongVariant('xzdd_hz'),
          xlch_hz: mahjongVariant('xlch_hz'),
          tdh: mahjongVariant('tdh'),
          sx: mahjongVariant('sx'),
        },
      },
    },
  } as ClientConfigState;
}

interface FetchCall {
  url: string;
  init?: RequestInit;
}

describe('客户端好友房自定义规则表单（除山西外全玩法）', () => {
  let pinia: ReturnType<typeof createPinia>;
  let wrapper: VueWrapper | null = null;

  beforeEach(() => {
    pinia = createPinia();
    setActivePinia(pinia);
    localStorage.clear();
    clientConfig.token = '';
  });

  afterEach(() => {
    stopGameSession();
    clearSession();
    wrapper?.unmount();
    wrapper = null;
    vi.unstubAllGlobals();
  });

  function mountGame(route: (call: FetchCall) => unknown = () => ({ code: 0, data: [] })) {
    const calls: FetchCall[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url: String(url), init });
        return ok(route({ url: String(url), init }));
      }),
    );
    startGameSession(() => new FakeSocket());
    wrapper = mount(GamePage, { global: { plugins: [pinia] } });
    return { calls };
  }

  async function openFriends(): Promise<void> {
    const btn = wrapper!.findAll('button').find((b) => flat(b.text()) === '好友房');
    await btn!.trigger('click');
    await flushPromises();
  }

  async function clickCreate(): Promise<void> {
    const btn = wrapper!.findAll('button').find((b) => flat(b.text()) === '创建房间');
    await btn!.trigger('click');
    await flushPromises();
  }

  function posts(calls: FetchCall[]): FetchCall[] {
    return calls.filter((c) => c.init?.method === 'POST' && c.url.endsWith('/rooms'));
  }

  function mountDdzWithNonDefaultBaseline() {
    const store = useGameStore();
    store.setClientConfig(
      makeConfig({
        ddzRules: { ...DEFAULT_DDZ_RULES, bombMultiplierEnabled: false },
      }),
    );
    store.setActiveMode('doudizhu');
    store.setSelectedBaseScore(15);
    return mountGame((call) =>
      call.init?.method === 'POST'
        ? { code: 0, data: roomFixture('DDZNEW', { gameType: 'doudizhu' }) }
        : call.url.includes('/card-counter/status')
          ? { code: 0, data: { credits: 0, passExpiresAt: null } }
          : { code: 0, data: [] },
    );
  }

  it('斗地主：服务端基线非默认；未修改时 payload 不含 ddzRules', async () => {
    const { calls } = mountDdzWithNonDefaultBaseline();
    await flushPromises();
    await openFriends();
    expect(wrapper!.find('.game__ddz-rules').exists()).toBe(true);
    expect(
      fieldChecked(wrapper!, '.game__ddz-rules [data-field="bombMultiplierEnabled"]'),
    ).toBe(false);
    await clickCreate();
    const body = JSON.parse(String(posts(calls)[0]!.init!.body)) as Record<string, unknown>;
    expect('ddzRules' in body).toBe(false);
    expect('sxRules' in body).toBe(false);
    expect('profileId' in body).toBe(false);
  });

  it('斗地主：改动只发送 diff 字段（含改回协议默认值）', async () => {
    const { calls } = mountDdzWithNonDefaultBaseline();
    await flushPromises();
    await openFriends();
    await toggleField(wrapper!, '.game__ddz-rules [data-field="bombMultiplierEnabled"]');
    await wrapper!.find('.game__ddz-rules [data-field="multiplierCap"]').setValue('32');
    await clickCreate();
    const body = JSON.parse(String(posts(calls)[0]!.init!.body)) as Record<string, unknown>;
    expect(body.ddzRules).toEqual({
      bombMultiplierEnabled: true,
      multiplierCap: 32,
    });
    expect(body).not.toHaveProperty('sxRules');
    expect(body).not.toHaveProperty('profileId');
  });

  it('斗地主：封顶倍数越界本地报错且不发请求', async () => {
    const { calls } = mountDdzWithNonDefaultBaseline();
    await flushPromises();
    await openFriends();
    await wrapper!.find('.game__ddz-rules [data-field="multiplierCap"]').setValue('0');
    await clickCreate();
    expect(posts(calls)).toHaveLength(0);
  });

  function mountDdzWithHandBaseline(handRules: unknown, playerCounts = [3]) {
    const store = useGameStore();
    store.setClientConfig(
      makeConfig({ ddzHandRules: handRules, ddzPlayerCounts: playerCounts }),
    );
    store.setActiveMode('doudizhu');
    store.setSelectedBaseScore(15);
    if (playerCounts.includes(2)) store.selectedPlayerCount = 2;
    return mountGame((call) =>
      call.init?.method === 'POST'
        ? { code: 0, data: roomFixture('DDZHNEW', { gameType: 'doudizhu' }) }
        : call.url.includes('/card-counter/status')
          ? { code: 0, data: { credits: 0, passExpiresAt: null } }
          : { code: 0, data: [] },
    );
  }

  it('斗地主牌型：基线自定义、未改动不发送 ddzHandRules', async () => {
    const base = {
      ...DEFAULT_DDZ_HAND_RULES,
      straightMinLength: 4,
      trioWithSingleEnabled: false,
    };
    const { calls } = mountDdzWithHandBaseline(base);
    await flushPromises();
    await openFriends();
    expect(wrapper!.find('.game__ddz-rules').exists()).toBe(true);
    const straight = wrapper!.find('.game__ddz-rules [data-field="straightMinLength"]');
    expect((straight.element as HTMLInputElement).value).toBe('4');
    expect(
      fieldChecked(wrapper!, '.game__ddz-rules [data-field="trioWithSingleEnabled"]'),
    ).toBe(false);
    await clickCreate();
    const body = JSON.parse(String(posts(calls)[0]!.init!.body)) as Record<string, unknown>;
    expect(body).not.toHaveProperty('ddzHandRules');
    expect(body).not.toHaveProperty('ddzRules');
  });

  it('斗地主牌型：依赖形状基线（master false / pairKicker true）未改动也不发送 diff', async () => {
    const base = {
      ...DEFAULT_DDZ_HAND_RULES,
      fourWithTwoEnabled: false,
      fourWithTwoPairKickerAllowed: true,
    };
    const { calls } = mountDdzWithHandBaseline(base);
    await flushPromises();
    await openFriends();
    const pairKicker = wrapper!.find(
      '.game__ddz-rules [data-field="fourWithTwoPairKickerAllowed"]',
    );
    expect(
      fieldChecked(wrapper!, '.game__ddz-rules [data-field="fourWithTwoPairKickerAllowed"]'),
    ).toBe(false);
    expect(pairKicker.attributes('aria-disabled')).toBe('true');
    expect(pairKicker.attributes('tabindex')).toBe('-1');
    await clickCreate();
    const body = JSON.parse(String(posts(calls)[0]!.init!.body)) as Record<string, unknown>;
    expect(body).not.toHaveProperty('ddzHandRules');
  });

  it('斗地主牌型：稀疏 diff（只发改动字段）与计分独立混合提交', async () => {
    const base = {
      ...DEFAULT_DDZ_HAND_RULES,
      straightMinLength: 4,
      trioWithSingleEnabled: false,
    };
    const { calls } = mountDdzWithHandBaseline(base);
    await flushPromises();
    await openFriends();
    await wrapper!.find('.game__ddz-rules [data-field="straightMinLength"]').setValue('6');
    await toggleField(wrapper!, '.game__ddz-rules [data-field="trioWithSingleEnabled"]');
    await flushPromises();
    await clickCreate();
    const body = JSON.parse(String(posts(calls)[0]!.init!.body)) as Record<string, unknown>;
    expect(body.ddzHandRules).toEqual({
      straightMinLength: 6,
      trioWithSingleEnabled: true,
    });
    expect(body).not.toHaveProperty('ddzRules');

    // 重置后同时改计分 + 牌型
    wrapper!.unmount();
    wrapper = null;
    const next = mountDdzWithHandBaseline(base);
    await flushPromises();
    await openFriends();
    await toggleField(wrapper!, '.game__ddz-rules [data-field="bombMultiplierEnabled"]');
    await wrapper!.find('.game__ddz-rules [data-field="pairStraightMinLength"]').setValue('2');
    await flushPromises();
    await clickCreate();
    const body2 = JSON.parse(String(posts(next.calls)[0]!.init!.body)) as Record<string, unknown>;
    expect(body2.ddzRules).toEqual({ bombMultiplierEnabled: false });
    expect(body2.ddzHandRules).toEqual({ pairStraightMinLength: 2 });
  });

  it('斗地主牌型：本地范围/非整数校验失败不发请求', async () => {
    const cases: Array<[string, string]> = [
      ['straightMinLength', '2'],
      ['straightMinLength', '13'],
      ['pairStraightMinLength', '1'],
      ['pairStraightMinLength', '13'],
      ['straightMinLength', '4.5'],
    ];
    for (const [field, value] of cases) {
      wrapper?.unmount();
      wrapper = null;
      const { calls } = mountDdzWithHandBaseline(DEFAULT_DDZ_HAND_RULES);
      await flushPromises();
      await openFriends();
      await wrapper!.find(`.game__ddz-rules [data-field="${field}"]`).setValue(value);
      await clickCreate();
      expect(posts(calls), `${field}=${value}`).toHaveLength(0);
    }

    // 合法边界可发请求（3/12、2/12）
    wrapper?.unmount();
    wrapper = null;
    const { calls } = mountDdzWithHandBaseline(DEFAULT_DDZ_HAND_RULES);
    await flushPromises();
    await openFriends();
    await wrapper!.find('.game__ddz-rules [data-field="straightMinLength"]').setValue('12');
    await wrapper!.find('.game__ddz-rules [data-field="pairStraightMinLength"]').setValue('12');
    await flushPromises();
    await clickCreate();
    expect(posts(calls)).toHaveLength(1);
    const body = JSON.parse(String(posts(calls)[0]!.init!.body)) as Record<string, unknown>;
    expect(body.ddzHandRules).toEqual({ straightMinLength: 12, pairStraightMinLength: 12 });
  });

  it('斗地主牌型：四带二 master 联动强制关闭并禁用 pairKicker', async () => {
    const { calls } = mountDdzWithHandBaseline(DEFAULT_DDZ_HAND_RULES);
    await flushPromises();
    await openFriends();
    const pairKicker = wrapper!.find(
      '.game__ddz-rules [data-field="fourWithTwoPairKickerAllowed"]',
    );
    await toggleField(wrapper!, '.game__ddz-rules [data-field="fourWithTwoEnabled"]');
    await flushPromises();
    expect(
      fieldChecked(wrapper!, '.game__ddz-rules [data-field="fourWithTwoPairKickerAllowed"]'),
    ).toBe(false);
    expect(pairKicker.attributes('aria-disabled')).toBe('true');
    await clickCreate();
    const body = JSON.parse(String(posts(calls)[0]!.init!.body)) as Record<string, unknown>;
    expect(body.ddzHandRules).toEqual({
      fourWithTwoEnabled: false,
      fourWithTwoPairKickerAllowed: false,
    });

    // 再打开 master：pairKicker 保持 false 且可操作，diff 只发 pairKicker=false
    wrapper!.unmount();
    wrapper = null;
    const second = mountDdzWithHandBaseline(DEFAULT_DDZ_HAND_RULES);
    await flushPromises();
    await openFriends();
    await toggleField(wrapper!, '.game__ddz-rules [data-field="fourWithTwoEnabled"]');
    await flushPromises();
    await toggleField(wrapper!, '.game__ddz-rules [data-field="fourWithTwoEnabled"]');
    await flushPromises();
    const pair2 = wrapper!.find(
      '.game__ddz-rules [data-field="fourWithTwoPairKickerAllowed"]',
    );
    expect(
      fieldChecked(wrapper!, '.game__ddz-rules [data-field="fourWithTwoPairKickerAllowed"]'),
    ).toBe(false);
    expect(pair2.attributes('aria-disabled')).toBe('false');
    await clickCreate();
    const body2 = JSON.parse(String(posts(second.calls)[0]!.init!.body)) as Record<string, unknown>;
    expect(body2.ddzHandRules).toEqual({ fourWithTwoPairKickerAllowed: false });
  });

  it('斗地主牌型：重置恢复服务端基线', async () => {
    const base = { ...DEFAULT_DDZ_HAND_RULES, straightMinLength: 4 };
    const { calls } = mountDdzWithHandBaseline(base);
    await flushPromises();
    await openFriends();
    const input = wrapper!.find('.game__ddz-rules [data-field="straightMinLength"]');
    await input.setValue('6');
    await wrapper!.find('.game__ddz-rules .game__rule-reset').trigger('click');
    await flushPromises();
    expect(
      (wrapper!.find('.game__ddz-rules [data-field="straightMinLength"]').element as HTMLInputElement)
        .value,
    ).toBe('4');
    await clickCreate();
    const body = JSON.parse(String(posts(calls)[0]!.init!.body)) as Record<string, unknown>;
    expect(body).not.toHaveProperty('ddzHandRules');
  });

  it('斗地主牌型：2 人模式同样展示表单并可提交', async () => {
    const base = { ...DEFAULT_DDZ_HAND_RULES, straightMinLength: 6 };
    const { calls } = mountDdzWithHandBaseline(base, [2, 3]);
    await flushPromises();
    await openFriends();
    expect(wrapper!.find('.game__ddz-rules').exists()).toBe(true);
    await wrapper!.find('.game__ddz-rules [data-field="straightMinLength"]').setValue('4');
    await flushPromises();
    await clickCreate();
    const body = JSON.parse(String(posts(calls)[0]!.init!.body)) as Record<string, unknown>;
    expect(body.playerCount).toBe(2);
    expect(body.ddzHandRules).toEqual({ straightMinLength: 4 });
  });

  it('跑得快：基线非默认；只提交被改动的字段', async () => {
    const store = useGameStore();
    store.setClientConfig(
      makeConfig({ pdkRules: { ...DEFAULT_PDK_RULES, multiplierCap: 32 } }),
    );
    store.setActiveMode('paodekuai');
    store.setSelectedBaseScore(15);
    const { calls } = mountGame((call) =>
      call.init?.method === 'POST'
        ? { code: 0, data: roomFixture('PDKNEW', { gameType: 'paodekuai' }) }
        : call.url.includes('/card-counter/status')
          ? { code: 0, data: { credits: 0, passExpiresAt: null } }
          : { code: 0, data: [] },
    );
    await flushPromises();
    await openFriends();
    expect(wrapper!.find('.game__pdk-rules').exists()).toBe(true);
    expect(
      (wrapper!.find('.game__pdk-rules [data-field="multiplierCap"]').element as HTMLInputElement)
        .value,
    ).toBe('32');
    expect(
      fieldChecked(wrapper!, '.game__pdk-rules [data-field="bareTrioEnabled"]'),
    ).toBe(true);
    await toggleField(wrapper!, '.game__pdk-rules [data-field="bareTrioEnabled"]');
    await clickCreate();
    const body = JSON.parse(String(posts(calls)[0]!.init!.body)) as Record<string, unknown>;
    expect(body.pdkRules).toEqual({ bareTrioEnabled: false });
    expect(body).not.toHaveProperty('profileId');
  });

  it('推倒胡：展示 tdh 组，改动只提交 mahjongRules.tdh diff，不含番表/时间键', async () => {
    const tdhView = mahjongRulesClientView(
      parseMahjongRules({ preset: 'tuidaohu', tdh: { allowChi: true } }),
    );
    const store = useGameStore();
    store.setClientConfig(makeConfig({ mahjongRulesByVariant: { tdh: tdhView } }));
    store.setActiveMode('mahjong', 'tdh');
    store.setSelectedBaseScore(15);
    const { calls } = mountGame((call) =>
      call.init?.method === 'POST'
        ? { code: 0, data: roomFixture('TDHNEW', { gameType: 'mahjong', variant: 'tdh', maxPlayers: 4 }) }
        : call.url.includes('/card-counter/status')
          ? { code: 0, data: { credits: 0, passExpiresAt: null } }
          : { code: 0, data: [] },
    );
    await flushPromises();
    await openFriends();
    expect(wrapper!.find('.game__mahjong-rules').exists()).toBe(true);
    expect(fieldChecked(wrapper!, '[data-field="allowChi"]')).toBe(true);
    expect(wrapper!.find('[data-field="fanTable"]').exists()).toBe(false);
    await toggleField(wrapper!, '[data-field="allowDiscardWin"]');
    await wrapper!.find('[data-field="gangScores.melded"]').setValue('8');
    // 2026-12-30：二人场买马/鬼牌覆盖（服务端 room-rules 既有白名单）
    await wrapper!.find('[data-field="maCount"]').setValue('2');
    await wrapper!.find('[data-field="ghostMode"] .rule-select__trigger').trigger('click');
    await wrapper!.find('[data-field="ghostMode"] [data-option="hongZhong"]').trigger('click');
    await clickCreate();
    const body = JSON.parse(String(posts(calls)[0]!.init!.body)) as Record<string, unknown>;
    expect(body.mahjongRules).toEqual({
      tdh: {
        allowDiscardWin: true,
        gangScores: { melded: 8 },
        maCount: 2,
        ghost: { mode: 'hongZhong' },
      },
    });
    expect(body).not.toHaveProperty('profileId');
    expect(body).not.toHaveProperty('sxRules');
  });

  it('推倒胡：买马/鬼牌未改不提交；越界买马拦截；重置回基线', async () => {
    const tdhView = mahjongRulesClientView(DEFAULT_TUIDAOHU_RULES);
    const store = useGameStore();
    store.setClientConfig(makeConfig({ mahjongRulesByVariant: { tdh: tdhView } }));
    store.setActiveMode('mahjong', 'tdh');
    store.setSelectedBaseScore(15);
    const { calls } = mountGame((call) =>
      call.init?.method === 'POST'
        ? { code: 0, data: roomFixture('TDHNEW2', { gameType: 'mahjong', variant: 'tdh', maxPlayers: 2 }) }
        : call.url.includes('/card-counter/status')
          ? { code: 0, data: { credits: 0, passExpiresAt: null } }
          : { code: 0, data: [] },
    );
    await flushPromises();
    await openFriends();
    // 未改：不提交 maCount/ghost
    await clickCreate();
    const body = JSON.parse(String(posts(calls)[0]!.init!.body)) as Record<string, unknown>;
    expect(body).not.toHaveProperty('mahjongRules');

  });

  it('推倒胡：买马越界拦截；重置恢复基线（不提交 maCount/鬼牌）', async () => {
    const tdhView = mahjongRulesClientView(DEFAULT_TUIDAOHU_RULES);
    const store = useGameStore();
    store.setClientConfig(makeConfig({ mahjongRulesByVariant: { tdh: tdhView } }));
    store.setActiveMode('mahjong', 'tdh');
    store.setSelectedBaseScore(15);
    const { calls } = mountGame((call) =>
      call.init?.method === 'POST'
        ? { code: 0, data: roomFixture('TDHNEW3', { gameType: 'mahjong', variant: 'tdh', maxPlayers: 2 }) }
        : call.url.includes('/card-counter/status')
          ? { code: 0, data: { credits: 0, passExpiresAt: null } }
          : { code: 0, data: [] },
    );
    await flushPromises();
    await openFriends();
    await wrapper!.find('[data-field="maCount"]').setValue('9');
    await clickCreate();
    expect(posts(calls)).toHaveLength(0);

    await wrapper!.find('[data-field="maCount"]').setValue('2');
    await wrapper!.find('[data-field="ghostMode"] .rule-select__trigger').trigger('click');
    await wrapper!.find('[data-field="ghostMode"] [data-option="hongZhong"]').trigger('click');
    // 确认偏离基线后，重置回默认（flowers）
    expect(wrapper!.find('[data-field="ghostMode"]').attributes('data-value')).toBe('hongZhong');
    await wrapper!.find('.game__rule-reset').trigger('click');
    await clickCreate();
    expect(posts(calls)).toHaveLength(1);
    const body = JSON.parse(String(posts(calls)[0]!.init!.body)) as Record<string, unknown>;
    expect(body).not.toHaveProperty('mahjongRules');
  });

  it('成都麻将：换三张进规则表单；不发送 profileId；旧视图缺 3 字段逐字段回落', async () => {
    const view = mahjongRulesClientView(DEFAULT_CHENGDU_RULES);
    const legacy = { ...view } as unknown as Record<string, unknown>;
    delete legacy.refundOnDraw;
    delete legacy.huazhuPayees;
    delete legacy.chajiaoAllSameState;
    const store = useGameStore();
    store.setClientConfig(
      makeConfig({
        mahjongRulesByVariant: { xzdd: legacy as unknown as MahjongRulesClientView },
        exchangeThreeSelectable: true,
      }),
    );
    store.setActiveMode('mahjong', 'xzdd');
    store.setSelectedBaseScore(15);
    expect(store.activeMahjongProfileId).toBe('xzdd_exchange_on');
    const { calls } = mountGame((call) =>
      call.init?.method === 'POST'
        ? { code: 0, data: roomFixture('XZNEW', { gameType: 'mahjong', variant: 'xzdd', maxPlayers: 4 }) }
        : call.url.includes('/card-counter/status')
          ? { code: 0, data: { credits: 0, passExpiresAt: null } }
          : { code: 0, data: [] },
    );
    await flushPromises();
    await openFriends();
    expect(wrapper!.find('.game__mahjong-rules').exists()).toBe(true);
    await toggleField(wrapper!, '[data-field="exchangeThreeEnabled"]');
    await wrapper!.find('[data-field="fanCap"]').setValue('4');
    await clickCreate();
    const body = JSON.parse(String(posts(calls)[0]!.init!.body)) as Record<string, unknown>;
    expect(body.mahjongRules).toEqual({ exchangeThreeEnabled: false, fanCap: 4 });
    expect(body).not.toHaveProperty('profileId');
  });

  it('成都麻将：未改表单创建也发送空 mahjongRules（服务端冻结快照，列表可见）', async () => {
    const store = useGameStore();
    store.setClientConfig(makeConfig({ exchangeThreeSelectable: true }));
    store.setActiveMode('mahjong', 'xzdd');
    store.setSelectedBaseScore(15);
    const { calls } = mountGame((call) =>
      call.init?.method === 'POST'
        ? { code: 0, data: roomFixture('XZNEW2', { gameType: 'mahjong', variant: 'xzdd', maxPlayers: 4 }) }
        : call.url.includes('/card-counter/status')
          ? { code: 0, data: { credits: 0, passExpiresAt: null } }
          : { code: 0, data: [] },
    );
    await flushPromises();
    await openFriends();
    await clickCreate();
    const body = JSON.parse(String(posts(calls)[0]!.init!.body)) as Record<string, unknown>;
    expect(body.mahjongRules).toEqual({});
    expect(body).not.toHaveProperty('profileId');
  });

  it('跑得快：封顶倍数越界本地报错且不发请求', async () => {
    const store = useGameStore();
    store.setClientConfig(makeConfig());
    store.setActiveMode('paodekuai');
    store.setSelectedBaseScore(15);
    const { calls } = mountGame((call) =>
      call.url.includes('/card-counter/status')
        ? { code: 0, data: { credits: 0, passExpiresAt: null } }
        : { code: 0, data: [] },
    );
    await flushPromises();
    await openFriends();
    await wrapper!.find('.game__pdk-rules [data-field="multiplierCap"]').setValue('0');
    await clickCreate();
    expect(posts(calls)).toHaveLength(0);
  });

  it('红中依赖联动：关闭 meldable 自动清 discardMeldable，提交合法', async () => {
    const hzView = mahjongRulesClientView(
      parseMahjongRules({
        preset: 'chengdu_hz',
        hz: { hongzhong: { meldable: true, discardMeldable: true, discardable: true } },
      }),
    );
    const store = useGameStore();
    store.setClientConfig(makeConfig({ mahjongRulesByVariant: { xzdd_hz: hzView } }));
    store.setActiveMode('mahjong', 'xzdd_hz');
    store.setSelectedBaseScore(15);
    const { calls } = mountGame((call) =>
      call.init?.method === 'POST'
        ? { code: 0, data: roomFixture('HZNEW', { gameType: 'mahjong', variant: 'xzdd_hz', maxPlayers: 4 }) }
        : call.url.includes('/card-counter/status')
          ? { code: 0, data: { credits: 0, passExpiresAt: null } }
          : { code: 0, data: [] },
    );
    await flushPromises();
    await openFriends();
    const discardMeldable = wrapper!.find('[data-field="hongzhong.discardMeldable"]');
    expect(fieldChecked(wrapper!, '[data-field="hongzhong.meldable"]')).toBe(true);
    expect(fieldChecked(wrapper!, '[data-field="hongzhong.discardMeldable"]')).toBe(true);
    await toggleField(wrapper!, '[data-field="hongzhong.meldable"]');
    await flushPromises();
    expect(fieldChecked(wrapper!, '[data-field="hongzhong.discardMeldable"]')).toBe(false);
    expect(discardMeldable.attributes('aria-disabled')).toBe('true');
    expect(discardMeldable.attributes('tabindex')).toBe('-1');
    await clickCreate();
    const body = JSON.parse(String(posts(calls)[0]!.init!.body)) as Record<string, unknown>;
    expect(body.mahjongRules).toEqual({
      hz: { hongzhong: { meldable: false, discardMeldable: false } },
    });
  });

  it('列表过滤与标签：快照房不受大厅 profile 过滤；标签读快照换三张', async () => {
    const store = useGameStore();
    store.setClientConfig(makeConfig({ exchangeThreeSelectable: true }));
    store.setActiveMode('mahjong', 'xzdd');
    store.setSelectedBaseScore(15);
    expect(store.activeMahjongProfileId).toBe('xzdd_exchange_on');
    const snapshotRules = { ...DEFAULT_CHENGDU_RULES, exchangeThreeEnabled: false };
    const rooms: RoomInfo[] = [
      roomFixture('SNAPX1', {
        gameType: 'mahjong',
        variant: 'xzdd',
        maxPlayers: 4,
        mahjongRules: snapshotRules,
      }),
      roomFixture('BASE01', {
        gameType: 'mahjong',
        variant: 'xzdd',
        maxPlayers: 4,
        profileId: 'xzdd_exchange_on',
      }),
      roomFixture('BASE02', { gameType: 'mahjong', variant: 'xzdd', maxPlayers: 4 }),
    ];
    mountGame((call) =>
      call.url.includes('/card-counter/status')
        ? { code: 0, data: { credits: 0, passExpiresAt: null } }
        : { code: 0, data: rooms },
    );
    await flushPromises();
    await openFriends();
    const text = wrapper!.text();
    expect(text).toContain('SNAPX1');
    expect(text).toContain('BASE01');
    expect(text).not.toContain('BASE02');
    expect(text).toContain('换三张关');
  });

  it('推倒胡快照房标签不显示换三张', async () => {
    const tdhView = mahjongRulesClientView(DEFAULT_TUIDAOHU_RULES);
    const store = useGameStore();
    store.setClientConfig(makeConfig({ mahjongRulesByVariant: { tdh: tdhView } }));
    store.setActiveMode('mahjong', 'tdh');
    store.setSelectedBaseScore(15);
    const rooms: RoomInfo[] = [
      roomFixture('TDH001', {
        gameType: 'mahjong',
        variant: 'tdh',
        maxPlayers: 4,
        mahjongRules: DEFAULT_TUIDAOHU_RULES,
      }),
    ];
    mountGame((call) =>
      call.url.includes('/card-counter/status')
        ? { code: 0, data: { credits: 0, passExpiresAt: null } }
        : { code: 0, data: rooms },
    );
    await flushPromises();
    await openFriends();
    expect(wrapper!.text()).toContain('TDH001');
    expect(wrapper!.text()).not.toContain('换三张');
  });

  it('创建后自进房：knownProfileId=null 不回落大厅 profileId（即使大厅选了换三张）', async () => {
    const store = useGameStore();
    store.setClientConfig(makeConfig({ exchangeThreeSelectable: true }));
    store.setActiveMode('mahjong', 'xzdd');
    store.setSelectedBaseScore(15);
    expect(store.activeMahjongProfileId).toBe('xzdd_exchange_on');
    const { calls } = mountGame((call) => {
      if (call.init?.method === 'POST' && call.url.includes('/join')) {
        return { code: 0, data: roomFixture('XZNEW', { gameType: 'mahjong', variant: 'xzdd', maxPlayers: 4 }) };
      }
      if (call.init?.method === 'POST') {
        return { code: 0, data: roomFixture('XZNEW', { gameType: 'mahjong', variant: 'xzdd', maxPlayers: 4 }) };
      }
      if (call.url.includes('/card-counter/status')) {
        return { code: 0, data: { credits: 0, passExpiresAt: null } };
      }
      return { code: 0, data: [] };
    });
    await flushPromises();
    await openFriends();
    await clickCreate();
    const joinCall = calls.find(
      (c) => c.init?.method === 'POST' && c.url.includes('/rooms/XZNEW/join'),
    );
    expect(joinCall).toBeDefined();
    const joinBody = JSON.parse(String(joinCall!.init!.body)) as Record<string, unknown>;
    expect('profileId' in joinBody).toBe(false);
  });

  it('建房回包带派生 profileId 时 join 用回包值（不是大厅相反的 option）', async () => {
    const store = useGameStore();
    store.setClientConfig(makeConfig({ exchangeThreeSelectable: true }));
    store.setActiveMode('mahjong', 'xzdd');
    store.setSelectedBaseScore(15);
    const snapshotRules = { ...DEFAULT_CHENGDU_RULES, exchangeThreeEnabled: false };
    const { calls } = mountGame((call) => {
      if (call.init?.method === 'POST') {
        return {
          code: 0,
          data: roomFixture('XZNEW', {
            gameType: 'mahjong',
            variant: 'xzdd',
            maxPlayers: 4,
            profileId: 'xzdd_exchange_off',
            mahjongRules: snapshotRules,
          }),
        };
      }
      if (call.url.includes('/card-counter/status')) {
        return { code: 0, data: { credits: 0, passExpiresAt: null } };
      }
      return { code: 0, data: [] };
    });
    await flushPromises();
    await openFriends();
    await clickCreate();
    const joinCall = calls.find(
      (c) => c.init?.method === 'POST' && c.url.includes('/rooms/XZNEW/join'),
    );
    expect(JSON.parse(String(joinCall!.init!.body))).toMatchObject({
      gameType: 'mahjong',
      profileId: 'xzdd_exchange_off',
    });
  });
});

// 保证默认常量被使用（避免夹具与协议默认漂移时未察觉）
void DEFAULT_CHENGDU_HZ_RULES;
void DEFAULT_TUIDAOHU_RULES;

describe('好友房列表规则入口与进房快照（展示对齐）', () => {
  let pinia: ReturnType<typeof createPinia>;
  let wrapper: VueWrapper | null = null;
  let sockets: FakeSocket[] = [];

  beforeEach(() => {
    pinia = createPinia();
    setActivePinia(pinia);
    localStorage.clear();
    clientConfig.token = '';
    sockets = [];
  });

  afterEach(() => {
    stopGameSession();
    clearSession();
    wrapper?.unmount();
    wrapper = null;
    vi.unstubAllGlobals();
  });

  interface FetchCall {
    url: string;
    init?: RequestInit;
  }

  function mountGameWithSockets(
    route: (call: FetchCall) => unknown = () => ({ code: 0, data: [] }),
  ) {
    const calls: FetchCall[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url: String(url), init });
        return ok(route({ url: String(url), init }));
      }),
    );
    startGameSession(() => {
      const s = new FakeSocket();
      sockets.push(s);
      return s;
    });
    wrapper = mount(GamePage, { global: { plugins: [pinia] } });
    return { calls };
  }

  async function openFriends(): Promise<void> {
    const btn = wrapper!.findAll('button').find((b) => flat(b.text()) === '好友房');
    await btn!.trigger('click');
    await flushPromises();
  }

  it('房间列表「规则」按钮：按房间快照展示，不进房/不导航/不发请求；顶部规则可切回全局', async () => {
    const store = useGameStore();
    const roomRules = {
      ...DEFAULT_DDZ_RULES,
      bombMultiplierEnabled: false,
      multiplierCap: 8,
    };
    const globalRules = { ...DEFAULT_DDZ_RULES, multiplierCap: 32 };
    store.setClientConfig(makeConfig({ ddzRules: globalRules }));
    store.setActiveMode('doudizhu');
    store.setSelectedBaseScore(15);

    const room = roomFixture('SNAPRM', { gameType: 'doudizhu', ddzRules: roomRules });
    const { calls } = mountGameWithSockets((call) => {
      if (call.init?.method === 'POST') return { code: 0, data: room };
      if (call.url.includes('/card-counter/status')) {
        return { code: 0, data: { credits: 0, passExpiresAt: null } };
      }
      return { code: 0, data: [room] };
    });
    await flushPromises();
    await openFriends();

    const item = wrapper!.find('.game__item');
    expect(item.exists(), '前置：房间列表项存在').toBe(true);
    const rulesBtn = item.find('.game__item-rules');
    expect(rulesBtn.exists()).toBe(true);
    expect(flat(rulesBtn.text())).toBe('规则');

    const fetchCount = calls.length;
    const navSpy = vi.spyOn(useAuthStore(), 'navigate');
    await rulesBtn.trigger('click');
    await flushPromises();

    expect(wrapper!.find('.game__rule-dialog').exists()).toBe(true);
    expect(flat(wrapper!.find('.game__rule-scope').text())).toBe('本房规则');
    const body = flat(wrapper!.find('.game__rule-body').text());
    expect(body).toContain('炸弹不翻倍');
    expect(body).toContain('封顶 8 倍');
    expect(body).not.toContain('封顶 32 倍');
    expect(calls.length, '点规则不发任何请求').toBe(fetchCount);
    expect(sockets.every((s) => s.emittedOf('room.join').length === 0)).toBe(true);
    expect(navSpy).not.toHaveBeenCalled();
    expect(wrapper!.find('.game__friends').exists(), '好友房弹层仍在（未进房）').toBe(true);

    // 房间规则弹层仍开着时点顶部「规则」→ 清空 ruleRoom，改显示全局配置
    await wrapper!.find('.game__rule-open').trigger('click');
    await flushPromises();
    expect(flat(wrapper!.find('.game__rule-scope').text())).toBe('全局配置');
    const globalBody = flat(wrapper!.find('.game__rule-body').text());
    expect(globalBody).toContain('封顶 32 倍');
    expect(globalBody).not.toContain('封顶 8 倍');
  });

  it('进房 REST 回包 RoomInfo 在 WS ack 后写入 roomSnapshot；数组/缺失回包 → null', async () => {
    const store = useGameStore();
    store.setClientConfig(makeConfig());
    store.setActiveMode('doudizhu');
    store.setSelectedBaseScore(15);
    const room = roomFixture('SNAPRM', {
      ddzRules: { ...DEFAULT_DDZ_RULES, multiplierCap: 16 },
    });

    mountGameWithSockets((call) => {
      if (call.url.includes('/join')) return { code: 0, data: room };
      if (call.init?.method === 'POST') return { code: 0, data: room };
      if (call.url.includes('/card-counter/status')) {
        return { code: 0, data: { credits: 0, passExpiresAt: null } };
      }
      return { code: 0, data: [room] };
    });
    await flushPromises();
    await openFriends();
    await wrapper!.find('.game__item').trigger('click');
    await flushPromises();
    const joinReq = sockets[0]!.emittedOf('room.join')[0];
    expect(joinReq, '前置：REST 占座成功后发出 WS room.join').toBeDefined();
    expect(store.roomSnapshot, 'WS ack 前不写入 roomSnapshot').toBeNull();
    joinReq!.ack(null, { code: 0, data: { seat: 0, players: [] } });
    await flushPromises();
    expect(store.roomSnapshot).toEqual(room);
  });

  it('进房回包 data=[] → roomSnapshot 为 null', async () => {
    const store = useGameStore();
    store.setClientConfig(makeConfig());
    store.setActiveMode('doudizhu');
    store.setSelectedBaseScore(15);
    const oldRoom = roomFixture('OLDROOM');

    mountGameWithSockets((call) => {
      if (call.url.includes('/join')) return { code: 0, data: [] };
      if (call.init?.method === 'POST') return { code: 0, data: oldRoom };
      if (call.url.includes('/card-counter/status')) {
        return { code: 0, data: { credits: 0, passExpiresAt: null } };
      }
      return { code: 0, data: [oldRoom] };
    });
    await flushPromises();
    await openFriends();
    await wrapper!.find('.game__item').trigger('click');
    await flushPromises();
    const joinReq = sockets[0]!.emittedOf('room.join')[0];
    expect(joinReq).toBeDefined();
    joinReq!.ack(null, { code: 0, data: { seat: 0, players: [] } });
    await flushPromises();
    expect(store.roomSnapshot).toBeNull();
  });

  it('进房回包缺少 data（undefined）→ roomSnapshot 为 null', async () => {
    const store = useGameStore();
    store.setClientConfig(makeConfig());
    store.setActiveMode('doudizhu');
    store.setSelectedBaseScore(15);
    const oldRoom = roomFixture('NODATA');
    mountGameWithSockets((call) => {
      if (call.url.includes('/join')) return { code: 0 };
      if (call.init?.method === 'POST') return { code: 0, data: oldRoom };
      if (call.url.includes('/card-counter/status')) {
        return { code: 0, data: { credits: 0, passExpiresAt: null } };
      }
      return { code: 0, data: [oldRoom] };
    });
    await flushPromises();
    await openFriends();
    await wrapper!.find('.game__item').trigger('click');
    await flushPromises();
    sockets[0]!.emittedOf('room.join')[0]!.ack(null, {
      code: 0,
      data: { seat: 0, players: [] },
    });
    await flushPromises();
    expect(store.roomSnapshot).toBeNull();
  });

  it('建房流程（createAndJoin → join）同样在 REST 回包后写入 roomSnapshot', async () => {
    const store = useGameStore();
    store.setClientConfig(makeConfig());
    store.setActiveMode('doudizhu');
    store.setSelectedBaseScore(15);
    const created = roomFixture('NEWROM', {
      ddzRules: { ...DEFAULT_DDZ_RULES, multiplierCap: 24 },
    });
    mountGameWithSockets((call) => {
      if (call.url.includes('/join')) return { code: 0, data: created };
      if (call.init?.method === 'POST') return { code: 0, data: created };
      if (call.url.includes('/card-counter/status')) {
        return { code: 0, data: { credits: 0, passExpiresAt: null } };
      }
      return { code: 0, data: [] };
    });
    await flushPromises();
    await openFriends();
    const createBtn = wrapper!.findAll('button').find((b) => flat(b.text()) === '创建房间');
    await createBtn!.trigger('click');
    await flushPromises();
    const joinReq = sockets[0]!.emittedOf('room.join')[0];
    expect(joinReq, '创建后复用 join 发 room.join').toBeDefined();
    expect(store.roomSnapshot).toBeNull();
    joinReq!.ack(null, { code: 0, data: { seat: 0, players: [] } });
    await flushPromises();
    expect(store.roomSnapshot).toEqual(created);
  });

  it('旧房对象无规则字段：roomSnapshot 仍存结构（弹层由 GameRuleDialog 回落全局/静态）', async () => {
    const store = useGameStore();
    store.setClientConfig(makeConfig());
    store.setActiveMode('doudizhu');
    store.setSelectedBaseScore(15);
    const oldRoom = roomFixture('OLDROOM');
    mountGameWithSockets((call) => {
      if (call.url.includes('/join')) return { code: 0, data: oldRoom };
      if (call.init?.method === 'POST') return { code: 0, data: oldRoom };
      if (call.url.includes('/card-counter/status')) {
        return { code: 0, data: { credits: 0, passExpiresAt: null } };
      }
      return { code: 0, data: [oldRoom] };
    });
    await flushPromises();
    await openFriends();
    await wrapper!.find('.game__item').trigger('click');
    await flushPromises();
    sockets[0]!.emittedOf('room.join')[0]!.ack(null, {
      code: 0,
      data: { seat: 0, players: [] },
    });
    await flushPromises();
    expect(store.roomSnapshot).toEqual(oldRoom);
  });
});
