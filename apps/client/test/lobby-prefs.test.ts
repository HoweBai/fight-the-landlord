/**
 * Task 2：大厅玩法偏好本地持久化（`ftl.lobbyPrefs`，按 userId 隔离）。
 *
 * 判据：
 *  ① 往返：recordLobbyEnter → loadLobbyPrefs 精确对象；recordLobbyMode 同 key 保留 baseScore、
 *     换 key 清空；recentModeKeys 最新在前、去重、最多 3 个；
 *  ② 账号隔离：u1 写入后 u2 读空；`userId === ''` 读写安全；clearSession 不删除该键；
 *  ③ 不可信输入逐字段清洗：坏 JSON/非对象/字段类型错各自独立处置；超长 key 被拒绝；
 *  ④ 宿主异常（无 uni / 存储后端不可用）不抛异常，读空、写 no-op。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import LobbyPage from '../src/pages/lobby/lobby.vue';
import { useAuthStore } from '../src/stores/auth';
import { useGameStore } from '../src/stores/game';
import { startGameSession, stopGameSession } from '../src/composables/useGameSession';
import { normalizeClientConfig } from '../src/composables/useClientConfig';
import { clearSession, loadLobbyPrefs, recordLobbyEnter, recordLobbyMode, recordRecentPlay } from '../src/net/storage';
import { clientConfig } from '../src/config';
import { installUniStub, type UniStub } from './helpers/uni-stub';
import { FakeSocket } from './helpers/fake-socket';

const KEY = 'ftl.lobbyPrefs';

let pinia: ReturnType<typeof createPinia>;
let uni: UniStub;
const wrappers: VueWrapper[] = [];

beforeEach(() => {
  pinia = createPinia();
  setActivePinia(pinia);
  uni = installUniStub();
  localStorage.clear();
  clientConfig.token = '';
});

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()!.unmount();
  stopGameSession();
  clearSession();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Task 2：大厅玩法偏好存储', () => {
  it('recordLobbyEnter 只写 lastModeKey / lastBaseScore，不写 recentModeKeys（精确对象）', async () => {
    const { loadLobbyPrefs, recordLobbyEnter } = await import('../src/net/storage');
    recordLobbyEnter('u1', 'mahjong:sx', 15);
    expect(loadLobbyPrefs('u1')).toEqual({
      userId: 'u1',
      lastModeKey: 'mahjong:sx',
      lastBaseScore: 15,
      recentModeKeys: [],
    });
  });

  it('recordLobbyMode：同 key 保留 lastBaseScore；换 key 清空', async () => {
    const { loadLobbyPrefs, recordLobbyEnter, recordLobbyMode } = await import('../src/net/storage');
    recordLobbyEnter('u1', 'mahjong:sx', 15);
    expect(loadLobbyPrefs('u1').lastBaseScore, '前置：非空').toBe(15);

    recordLobbyMode('u1', 'mahjong:sx');
    expect(loadLobbyPrefs('u1').lastBaseScore, '同 key 不清').toBe(15);

    recordLobbyMode('u1', 'paodekuai');
    expect(loadLobbyPrefs('u1')).toEqual({
      userId: 'u1',
      lastModeKey: 'paodekuai',
      lastBaseScore: null,
      recentModeKeys: [],
    });
  });

  it('recordRecentPlay：最新在前、去重、最多 3 个，且保留 lastModeKey / lastBaseScore', async () => {
    const { loadLobbyPrefs, recordRecentPlay } = await import('../src/net/storage');
    recordLobbyMode('u1', 'doudizhu');
    recordLobbyEnter('u1', 'doudizhu', 15);
    recordRecentPlay('u1', 'a');
    recordRecentPlay('u1', 'b');
    recordRecentPlay('u1', 'c');
    recordRecentPlay('u1', 'd');
    expect(loadLobbyPrefs('u1')).toEqual({
      userId: 'u1',
      lastModeKey: 'doudizhu',
      lastBaseScore: 15,
      recentModeKeys: ['d', 'c', 'b'],
    });
    recordRecentPlay('u1', 'b');
    expect(loadLobbyPrefs('u1').recentModeKeys).toEqual(['b', 'd', 'c']);
    expect(loadLobbyPrefs('u1').lastModeKey).toBe('doudizhu');
    expect(loadLobbyPrefs('u1').lastBaseScore).toBe(15);
  });

  it('账号隔离：u2 读空、空 userId 读写安全、clearSession 不删除该键', async () => {
    const { loadLobbyPrefs, recordLobbyEnter, recordLobbyMode, clearSession } = await import(
      '../src/net/storage'
    );
    recordLobbyEnter('u1', 'mahjong:sx', 15);
    recordRecentPlay('u1', 'mahjong:sx');
    expect(loadLobbyPrefs('u2')).toEqual({
      userId: 'u2',
      lastModeKey: '',
      lastBaseScore: null,
      recentModeKeys: [],
    });

    recordLobbyMode('', 'doudizhu');
    recordLobbyEnter('', 'doudizhu', 15);
    recordRecentPlay('', 'doudizhu');
    expect(loadLobbyPrefs('')).toEqual({
      userId: '',
      lastModeKey: '',
      lastBaseScore: null,
      recentModeKeys: [],
    });

    clearSession();
    expect(loadLobbyPrefs('u1'), '同账号在会话结束后仍保留').toEqual({
      userId: 'u1',
      lastModeKey: 'mahjong:sx',
      lastBaseScore: 15,
      recentModeKeys: ['mahjong:sx'],
    });
    expect(loadLobbyPrefs('u2').lastModeKey).toBe('');
  });

  it('写入侧校验：非法 modeKey 写入 no-op（存储原样不变）；非有限 baseScore 记 null', async () => {
    const { loadLobbyPrefs, recordLobbyMode, recordLobbyEnter } = await import('../src/net/storage');
    // 先种一条合法偏好（非空前置），再用原始存储快照做「未被改写」对照 ——
    // 只断言 loadLobbyPrefs 为空会假绿：读侧本来就会把非法值清洗掉。
    recordLobbyEnter('u1', 'doudizhu', 15);
    const before = localStorage.getItem(KEY);
    recordLobbyMode('u1', '');
    recordLobbyMode('u1', 'a'.repeat(65));
    recordLobbyMode('u1', 123 as never);
    recordLobbyEnter('u1', '', 15);
    recordLobbyEnter('u1', 'a'.repeat(65), 15);
    recordLobbyEnter('u1', 123 as never, 15);
    recordRecentPlay('u1', '');
    recordRecentPlay('u1', 'a'.repeat(65));
    recordRecentPlay('u1', 123 as never);
    expect(localStorage.getItem(KEY), '非法写入不得改写存储').toBe(before);
    expect(loadLobbyPrefs('u1')).toEqual({
      userId: 'u1',
      lastModeKey: 'doudizhu',
      lastBaseScore: 15,
      recentModeKeys: [],
    });

    recordLobbyEnter('u1', 'doudizhu', Number.NaN as never);
    expect(loadLobbyPrefs('u1').lastBaseScore).toBeNull();
  });

  it('逐字段清洗：坏 JSON / 非对象 / userId 不符 ⇒ 空偏好', async () => {
    const { loadLobbyPrefs } = await import('../src/net/storage');
    const empty = {
      userId: 'u1',
      lastModeKey: '',
      lastBaseScore: null,
      recentModeKeys: [],
    };
    for (const raw of ['not-json', '[]', '"str"', 'null', '{"lastModeKey":"doudizhu"}', '{"userId":"u2","lastModeKey":"doudizhu"}']) {
      localStorage.setItem(KEY, raw);
      expect(loadLobbyPrefs('u1'), raw).toEqual(empty);
    }
  });

  it('逐字段清洗：单字段非法只清洗该字段，其它合法字段保留', async () => {
    const { loadLobbyPrefs } = await import('../src/net/storage');
    localStorage.setItem(
      KEY,
      JSON.stringify({ userId: 'u1', lastModeKey: 123, lastBaseScore: 10, recentModeKeys: ['doudizhu'] }),
    );
    expect(loadLobbyPrefs('u1')).toEqual({
      userId: 'u1',
      lastModeKey: '',
      lastBaseScore: 10,
      recentModeKeys: ['doudizhu'],
    });
  });

  it('逐字段清洗：lastBaseScore / recentModeKeys / 超长 lastModeKey', async () => {
    const { loadLobbyPrefs } = await import('../src/net/storage');
    for (const bad of ['"15"', '1e999', 'null']) {
      localStorage.setItem(
        KEY,
        `{"userId":"u1","lastModeKey":"doudizhu","lastBaseScore":${bad},"recentModeKeys":[]}`,
      );
      expect(loadLobbyPrefs('u1').lastBaseScore, bad).toBeNull();
    }

    localStorage.setItem(
      KEY,
      JSON.stringify({ userId: 'u1', lastModeKey: 'x', lastBaseScore: 15, recentModeKeys: 'nope' }),
    );
    expect(loadLobbyPrefs('u1').recentModeKeys).toEqual([]);

    localStorage.setItem(
      KEY,
      JSON.stringify({
        userId: 'u1',
        lastModeKey: 'a'.repeat(65),
        lastBaseScore: 15,
        recentModeKeys: [1, '', 'a'.repeat(65), 'doudizhu', 'doudizhu', 'mahjong:sx'],
      }),
    );
    expect(loadLobbyPrefs('u1')).toEqual({
      userId: 'u1',
      lastModeKey: '',
      lastBaseScore: 15,
      recentModeKeys: ['doudizhu', 'mahjong:sx'],
    });

    // 读侧截断：4 个合法 recent 项只保留前 3 个（最新在前）。
    localStorage.setItem(
      KEY,
      JSON.stringify({
        userId: 'u1',
        lastModeKey: 'doudizhu',
        lastBaseScore: 15,
        recentModeKeys: ['a', 'b', 'c', 'd'],
      }),
    );
    expect(loadLobbyPrefs('u1').recentModeKeys).toEqual(['a', 'b', 'c']);
  });

  it('宿主异常：无 uni 不抛且读空；存储后端不可用（setStorageSync 抛）不抛', async () => {
    const { loadLobbyPrefs, recordLobbyEnter } = await import('../src/net/storage');
    vi.stubGlobal('uni', undefined);
    expect(() => recordLobbyEnter('u1', 'doudizhu', 15)).not.toThrow();
    expect(loadLobbyPrefs('u1').lastModeKey).toBe('');

    vi.stubGlobal('localStorage', undefined);
    installUniStub();
    expect(() => recordLobbyEnter('u1', 'doudizhu', 15)).not.toThrow();
    expect(loadLobbyPrefs('u1').lastModeKey).toBe('');
  });
});

/* ------------------------------------------------------------------ *
 * Task 3：大厅恢复上次选择 + 最近玩过 + 写入时机
 * ------------------------------------------------------------------ */

/** 配置夹具：所有玩法可玩；pdk 档位仅 [80]（用于底分对齐）；可开关金币场 / xlch。 */
function makeConfig(
  opts: {
    gold?: boolean;
    xlchEnabled?: boolean;
    pdkLevels?: Array<{ name: string; baseScore: number }>;
  } = {},
) {
  const gold = opts.gold === true;
  const variant = (levels: Array<{ name: string; baseScore: number }>, enabled = true) => ({
    enabled,
    entryMultiplier: 10,
    baseScoreLevels: levels,
    freeRoomEnabled: true,
    goldRoomEnabled: gold,
    friendRoomEnabled: true,
  });
  return {
    code: 0,
    data: {
      baseScoreLevels: [
        { name: '休闲场', baseScore: 15 },
        { name: '标准场', baseScore: 80 },
      ],
      friendRoomEnabled: true,
      freeRoomEnabled: true,
      goldRoomEnabled: gold,
      reliefEnabled: false,
      entryMultiplier: 10,
      version: 5,
      games: {
        doudizhu: {
          enabled: true,
          supportedPlayerCounts: [3],
          defaultPlayerCount: 3,
          baseScoreLevels: [
            { name: '休闲场', baseScore: 15 },
            { name: '标准场', baseScore: 80 },
          ],
          freeRoomEnabled: true,
          goldRoomEnabled: gold,
          friendRoomEnabled: true,
          entryMultiplier: 10,
        },
        paodekuai: {
          enabled: true,
          supportedPlayerCounts: [3],
          defaultPlayerCount: 3,
          baseScoreLevels: opts.pdkLevels ?? [{ name: '快跑场', baseScore: 80 }],
          freeRoomEnabled: true,
          goldRoomEnabled: gold,
          friendRoomEnabled: true,
          entryMultiplier: 10,
        },
        mahjong: {
          enabled: true,
          supportedPlayerCounts: [4],
          defaultPlayerCount: 4,
          baseScoreLevels: [{ name: '麻将场', baseScore: 10 }],
          freeRoomEnabled: true,
          goldRoomEnabled: gold,
          friendRoomEnabled: true,
          entryMultiplier: 10,
          variants: {
            xzdd: variant([
              { name: '血战场', baseScore: 15 },
              { name: '血战高场', baseScore: 80 },
            ]),
            xlch: variant(
              [
                { name: '血流场', baseScore: 10 },
                { name: '血流高场', baseScore: 20 },
              ],
              opts.xlchEnabled ?? true,
            ),
            tdh: variant([{ name: '推倒胡场', baseScore: 15 }]),
            sx: variant([{ name: '山西场', baseScore: 15 }]),
          },
        },
      },
    },
  };
}

interface FetchCall {
  url: string;
  init?: RequestInit;
}

function stubFetch(
  opts: { config?: () => unknown | Promise<unknown>; balance?: number } = {},
): FetchCall[] {
  const calls: FetchCall[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.includes('/config')) {
        const result = opts.config ? await opts.config() : makeConfig();
        return { ok: true, status: 200, text: async () => JSON.stringify(result) };
      }
      if (url.includes('/wallet/balance')) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ code: 0, data: { balance: opts.balance ?? 100000 } }),
        };
      }
      return { ok: true, status: 200, text: async () => JSON.stringify({ code: 0, data: [] }) };
    }),
  );
  return calls;
}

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

function mountLobby(): VueWrapper {
  startGameSession(() => new FakeSocket());
  const wrapper = mount(LobbyPage, { global: { plugins: [pinia] } });
  wrappers.push(wrapper);
  return wrapper;
}

function flat(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

describe('Task 3：大厅恢复上次选择与最近玩过', () => {
  it('恢复上次进入的麻将变体与底分，且只在该卡显示「最近玩过」', async () => {
    loginAs();
    recordLobbyEnter('u1', 'mahjong:xlch', 10);
    recordRecentPlay('u1', 'mahjong:xlch');
    stubFetch();
    const wrapper = mountLobby();
    await flushPromises();

    const store = useGameStore();
    expect(store.activeModeKey).toBe('mahjong:xlch');
    expect(store.selectedBaseScore).toBe(10);
    const mjTab = wrapper
      .findAll('.lobby__family-tab')
      .find((t) => flat(t.text()).includes('麻将'));
    expect(mjTab?.attributes('aria-selected'), '恢复麻将变体 ⇒ 麻将分类页签激活').toBe('true');
    const active = wrapper.findAll('.lobby__mode--active');
    expect(active).toHaveLength(1);
    expect(flat(active[0]!.text())).toContain('血流成河');
    expect(
      (active[0]!.element.parentElement as HTMLElement).style.display,
      '当前选中卡所在分类可见',
    ).not.toBe('none');
    const recent = wrapper.findAll('.lobby__mode-recent');
    expect(recent).toHaveLength(1);
    expect(flat(recent[0]!.text())).toBe('最近玩过');
    expect(flat(active[0]!.text())).toContain('最近玩过');
  });

  it('全新用户：无「最近玩过」标记，默认首个可玩玩法', async () => {
    loginAs();
    stubFetch();
    const wrapper = mountLobby();
    await flushPromises();
    expect(wrapper.findAll('.lobby__mode-recent')).toHaveLength(0);
    expect(useGameStore().activeModeKey).toBe('doudizhu');
  });

  it('非麻将恢复：lastBaseScore 缺失 ⇒ 对齐到当前玩法第一档，不残留旧玩法值', async () => {
    loginAs();
    useGameStore().setSelectedBaseScore(15);
    recordLobbyMode('u1', 'paodekuai');
    stubFetch();
    mountLobby();
    await flushPromises();
    expect(useGameStore().activeModeKey).toBe('paodekuai');
    expect(useGameStore().selectedBaseScore).toBe(80);
  });

  it('非麻将恢复：lastBaseScore 不在当前档位表 ⇒ 落第一档', async () => {
    loginAs();
    useGameStore().setSelectedBaseScore(15);
    recordLobbyEnter('u1', 'paodekuai', 15);
    stubFetch();
    mountLobby();
    await flushPromises();
    expect(useGameStore().activeModeKey).toBe('paodekuai');
    expect(useGameStore().selectedBaseScore).toBe(80);
  });

  it('非麻将恢复：旧底分恰在新档位表但非第一档 ⇒ lastBaseScore 缺失时仍回第一档', async () => {
    loginAs();
    useGameStore().setSelectedBaseScore(15); // 上一会话残留值，恰好也存在于新玩法档位表
    recordLobbyMode('u1', 'paodekuai'); // lastBaseScore = null
    stubFetch({
      config: () =>
        makeConfig({
          pdkLevels: [
            { name: '低场', baseScore: 5 },
            { name: '高场', baseScore: 15 },
          ],
        }),
    });
    mountLobby();
    await flushPromises();
    expect(useGameStore().activeModeKey).toBe('paodekuai');
    expect(useGameStore().selectedBaseScore, '必须回第一档 5，不得保留旧值 15').toBe(5);
  });

  it('已关闭的麻将变体：不恢复，按修复链回落', async () => {
    loginAs();
    recordLobbyEnter('u1', 'mahjong:xlch', 10);
    const store = useGameStore();
    store.setActiveMode('mahjong', 'xlch');
    const spy = vi.spyOn(store, 'setActiveMode');
    stubFetch({ config: () => makeConfig({ xlchEnabled: false }) });
    mountLobby();
    await flushPromises();
    expect(spy).not.toHaveBeenCalledWith('mahjong', 'xlch');
    expect(store.activeModeKey, '修复链把不可玩的 xlch 切到可玩的 xzdd').toBe('mahjong:xzdd');
  });

  it.each(['mahjong:unknown', 'nope'])('未知偏好键 %s：忽略且不抛错，修复链正常回落', async (key) => {
    loginAs();
    recordLobbyEnter('u1', key, 10);
    const store = useGameStore();
    store.setActiveMode('nope');
    stubFetch();
    mountLobby();
    await flushPromises();
    expect(store.activeModeKey).toBe('doudizhu');
  });

  it('恢复非麻将玩法时把残留麻将变体归一为 xzdd', async () => {
    loginAs();
    useGameStore().setActiveVariant('xlch');
    recordLobbyMode('u1', 'paodekuai');
    stubFetch();
    mountLobby();
    await flushPromises();
    expect(useGameStore().activeModeKey).toBe('paodekuai');
    expect(useGameStore().activeVariant).toBe('xzdd');
  });

  it('配置在途时用户已点选玩法：响应到达后不被旧偏好覆盖', async () => {
    loginAs();
    const store = useGameStore();
    store.setClientConfig(normalizeClientConfig(makeConfig().data as never));
    recordLobbyEnter('u1', 'doudizhu', 15);
    let resolveConfig!: (v: unknown) => void;
    const pending = new Promise<unknown>((res) => {
      resolveConfig = res;
    });
    stubFetch({ config: () => pending });
    const wrapper = mountLobby();
    await flushPromises();

    const mjTab = wrapper
      .findAll('.lobby__family-tab')
      .find((t) => flat(t.text()).includes('麻将'));
    expect(mjTab, '前置：双分类页签存在').toBeDefined();
    await mjTab!.trigger('click');
    const xlchCard = wrapper.findAll('.lobby__mode').find((c) => c.text().includes('血流成河'));
    expect(xlchCard, '前置：预置配置使 xlch 卡已渲染').toBeDefined();
    expect(
      (xlchCard!.element.parentElement as HTMLElement).style.display,
      '切到麻将分类后 xlch 卡可见',
    ).not.toBe('none');
    await xlchCard!.trigger('click');
    expect(store.activeModeKey).toBe('mahjong:xlch');

    resolveConfig(makeConfig());
    await flushPromises();
    expect(store.activeModeKey, '不被旧偏好 doudizhu 覆盖').toBe('mahjong:xlch');
    expect(loadLobbyPrefs('u1').lastModeKey).toBe('mahjong:xlch');
  });

  it('配置在途时用户已切换场次：响应到达后不被旧偏好覆盖', async () => {
    loginAs();
    const store = useGameStore();
    store.setClientConfig(normalizeClientConfig(makeConfig({ gold: true }).data as never));
    recordLobbyEnter('u1', 'paodekuai', 80);
    let resolveConfig!: (v: unknown) => void;
    const pending = new Promise<unknown>((res) => {
      resolveConfig = res;
    });
    stubFetch({ config: () => pending });
    const wrapper = mountLobby();
    await flushPromises();

    const goldBtn = wrapper.findAll('.lobby__session').find((s) => s.text().includes('金币场'));
    expect(goldBtn, '前置：预置配置使场次切换可见').toBeDefined();
    await goldBtn!.trigger('click');

    resolveConfig(makeConfig({ gold: true }));
    await flushPromises();
    expect(store.activeModeKey, '点过场次即视为已交互，不恢复旧偏好').toBe('doudizhu');
    expect(store.roomMode).toBe('gold');
  });

  it('配置在途时用户点了被拦截的底分卡：同样视为已交互，不恢复旧偏好', async () => {
    loginAs();
    const store = useGameStore();
    store.setClientConfig(normalizeClientConfig(makeConfig({ gold: true }).data as never));
    store.setWalletBalance(10); // 金币场门槛 150 ⇒ 点击被拦截
    store.setRoomMode('gold');
    recordLobbyEnter('u1', 'paodekuai', 80);
    let resolveConfig!: (v: unknown) => void;
    const pending = new Promise<unknown>((res) => {
      resolveConfig = res;
    });
    stubFetch({ config: () => pending, balance: 10 });
    const wrapper = mountLobby();
    await flushPromises();

    await wrapper.findAll('.lobby__level')[0]!.trigger('click');
    expect(useAuthStore().page, '被拦截不跳页').toBe('lobby');

    resolveConfig(makeConfig({ gold: true }));
    await flushPromises();
    expect(store.activeModeKey, '被拦截的底分点击也算用户交互').toBe('doudizhu');
  });

  it('配置契约违约（code 0 data:null）不应用偏好', async () => {
    loginAs();
    recordLobbyEnter('u1', 'doudizhu', 15);
    const store = useGameStore();
    const spy = vi.spyOn(store, 'setActiveMode');
    stubFetch({ config: () => ({ code: 0, data: null }) });
    mountLobby();
    await flushPromises();
    expect(spy, '失败路径不得执行恢复').not.toHaveBeenCalled();
  });

  it('配置失败（10007）不应用偏好，并出现可重试的 levels 提示', async () => {
    loginAs();
    recordLobbyEnter('u1', 'doudizhu', 15);
    const store = useGameStore();
    const spy = vi.spyOn(store, 'setActiveMode');
    stubFetch({ config: () => ({ code: 10007, message: '下游不可用', data: null }) });
    const wrapper = mountLobby();
    await flushPromises();
    expect(spy).not.toHaveBeenCalled();
    expect(wrapper.find('[data-notice-id="levels"]').exists()).toBe(true);
  });

  it('传输拒绝（fetch 抛错）不应用偏好', async () => {
    loginAs();
    recordLobbyEnter('u1', 'doudizhu', 15);
    const store = useGameStore();
    const spy = vi.spyOn(store, 'setActiveMode');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    mountLobby();
    await flushPromises();
    expect(spy).not.toHaveBeenCalled();
  });

  it('首次失败后用户未交互，重试成功仍恢复偏好', async () => {
    loginAs();
    recordLobbyEnter('u1', 'paodekuai', 80);
    let response: unknown = { code: 10007, message: '下游不可用', data: null };
    stubFetch({ config: () => response });
    const wrapper = mountLobby();
    await flushPromises();
    expect(useGameStore().activeModeKey).toBe('doudizhu');

    const action = wrapper.find('[data-notice-id="levels"] .notice__action');
    expect(action.exists()).toBe(true);
    response = makeConfig();
    await action.trigger('click');
    await flushPromises();
    expect(useGameStore().activeModeKey).toBe('paodekuai');
    expect(useGameStore().selectedBaseScore).toBe(80);
  });

  it('首次失败后用户已点选，重试成功不覆盖用户选择', async () => {
    loginAs();
    recordLobbyEnter('u1', 'paodekuai', 80);
    let response: unknown = { code: 10007, message: '下游不可用', data: null };
    stubFetch({ config: () => response });
    const wrapper = mountLobby();
    await flushPromises();

    await wrapper.find('.lobby__mode').trigger('click'); // 失败态下唯一可见的斗地主
    response = makeConfig();
    await wrapper.find('[data-notice-id="levels"] .notice__action').trigger('click');
    await flushPromises();
    expect(useGameStore().activeModeKey).toBe('doudizhu');
    expect(useGameStore().selectedBaseScore).not.toBe(80);
  });

  it('点玩法卡写入 lastModeKey，但不进入最近玩过、不跳页', async () => {
    loginAs();
    recordLobbyEnter('u1', 'doudizhu', 15);
    recordRecentPlay('u1', 'doudizhu');
    stubFetch();
    const wrapper = mountLobby();
    await flushPromises();

    const pdk = wrapper.findAll('.lobby__mode').find((c) => c.text().includes('跑得快'))!;
    await pdk.trigger('click');
    expect(useAuthStore().page).toBe('lobby');
    const prefs = loadLobbyPrefs('u1');
    expect(prefs.lastModeKey).toBe('paodekuai');
    expect(prefs.lastBaseScore).toBeNull();
    expect(prefs.recentModeKeys).toEqual(['doudizhu']);
  });

  it('点底分卡进入玩法页只记录 lastModeKey / lastBaseScore，不记录最近玩过', async () => {
    loginAs();
    stubFetch();
    const wrapper = mountLobby();
    await flushPromises();

    await wrapper.findAll('.lobby__level')[0]!.trigger('click');
    expect(useAuthStore().page).toBe('game');
    expect(loadLobbyPrefs('u1')).toMatchObject({
      lastModeKey: 'doudizhu',
      lastBaseScore: 15,
      recentModeKeys: [],
    });
  });

  it('金币不足被拦截：不跳页且不写偏好', async () => {
    loginAs();
    stubFetch({ config: () => makeConfig({ gold: true }), balance: 10 });
    const wrapper = mountLobby();
    await flushPromises();

    const goldBtn = wrapper.findAll('.lobby__session').find((s) => s.text().includes('金币场'))!;
    await goldBtn.trigger('click');
    expect(useGameStore().roomMode).toBe('gold');
    await wrapper.findAll('.lobby__level')[0]!.trigger('click');
    expect(useAuthStore().page).toBe('lobby');
    expect(loadLobbyPrefs('u1').lastModeKey).toBe('');
    expect(loadLobbyPrefs('u1').recentModeKeys).toEqual([]);
  });
});
