/**
 * T28（血流成河 S3）：**玩法页**的匹配 / 建房 / 入座 / 好友房列表 / 再来一局按变体接线。
 *
 * 判据来源：spec §4.8.1（逐读点表）+ D2 / D18 + T27 审查 Important（好友房列表在 game.vue）。
 *
 * 🔴 两条全局纪律（本文件逐条钉住）：
 *  ① **xzdd / 非麻将不得带 `variant` 键** —— 血流的所有差异化行为只由 `variant='xlch'` 门控，
 *    缺键 = xzdd（旧服务端/旧房间行为零变化）。判别力：xlch 用例断「键在场且值 = xlch」，
 *    xzdd 用例用**精确 `toEqual`** 断「键不在场」。
 *  ② 好友房列表**按 `activeVariant` 过滤**且在加载时过滤；列表项的 join 用 **`room.variant`**
 *    （不是 activeVariant）—— 用「加载后切换 activeVariant 但列表不重载」的陈旧列表形态钉住
 *    两者的差别。
 *
 * 覆盖清单（与 task-28-brief 的 TDD 一一对应）：
 *  - 标题按复合键（`findModeByKey(store.activeModeKey)`）；
 *  - `room.match`：xlch 含 variant；xzdd 不含键；非麻将不含键（既有精确载荷断言在
 *    `auth-ui-wiring`，本文件补 xzdd 这条）；
 *  - `createRoom` / REST `joinRoom` / WS `room.join`：xlch 带 variant、xzdd 不带；
 *  - 好友房列表按 activeVariant 过滤 + 变体标签；
 *  - 点列表项 join 用 room.variant；手输房号先查列表、查不到刷新列表、再查不到回落
 *    activeVariant；
 *  - 再来一局（挂载消费 `rematchPending`）带 activeVariant。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import type { RoomInfo } from '@fight-the-landlord/protocol';
import GamePage from '../src/pages/game/game.vue';
import * as rest from '../src/net/rest';
import { clientConfig } from '../src/config';
import { clearSession, getDeviceId } from '../src/net/storage';
import { startGameSession, stopGameSession } from '../src/composables/useGameSession';
import { useGameStore, type ClientConfigState } from '../src/stores/game';
import type { SocketFactory } from '../src/net/transport';
import { FakeSocket } from './helpers/fake-socket';

function flat(text: string): string {
  return text.replace(/\s+/g, ' ');
}

/**
 * 麻将配置夹具：两变体完整平行（2026-12-05）、好友房开、4 人。
 * 两变体的档位/倍率**刻意不同**（血战 15/×10；血流 10/×20）—— 玩法页读错变体时
 * 标题/场次/底分/门槛至少有一项会红。
 * 走**生产 action** `setClientConfig` 写入（写入路径只有一条）。
 */
function mahjongClientConfig(): ClientConfigState {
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
        variants: {
          // 2026-12-05 两变体：完整变体配置（新服务端对称交付）。
          xzdd: {
            enabled: true,
            entryMultiplier: 10,
            baseScoreLevels: [{ name: '休闲场', baseScore: 15 }],
            freeRoomEnabled: true,
            goldRoomEnabled: false,
            friendRoomEnabled: true,
          },
          xlch: {
            enabled: true,
            entryMultiplier: 20,
            baseScoreLevels: [{ name: '血流场', baseScore: 10 }],
            freeRoomEnabled: true,
            goldRoomEnabled: false,
            friendRoomEnabled: true,
          },
        },
      },
    },
  };
}

function roomFixture(code: string, over: Partial<RoomInfo> = {}): RoomInfo {
  return {
    code,
    mode: 'practice',
    status: 'waiting',
    playerCount: 1,
    maxPlayers: 4,
    baseScore: 10,
    gameType: 'mahjong',
    ...over,
  };
}

interface FetchCall {
  url: string;
  init?: RequestInit;
}

/** 记录每次 fetch（`rest.ts` 只用到 `status` 与 `text()`）。 */
function stubFetch(route: (call: FetchCall) => unknown): FetchCall[] {
  const calls: FetchCall[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return { ok: true, status: 200, text: async () => JSON.stringify(route({ url, init })) };
    }),
  );
  return calls;
}

function capturingFactory() {
  const sockets: FakeSocket[] = [];
  const factory: SocketFactory = () => {
    const socket = new FakeSocket();
    sockets.push(socket);
    return socket;
  };
  return { factory, sockets };
}

/** 页面挂载需要的固定路由：记牌器状态 + 房间列表；POST 走调用方给的数据。 */
function pageRoute(opts: {
  rooms?: RoomInfo[] | (() => RoomInfo[]);
  create?: RoomInfo;
  join?: (code: string) => RoomInfo;
} = {}) {
  return (call: FetchCall): unknown => {
    if (call.url.includes('/card-counter/status')) {
      return { code: 0, data: { credits: 0, passExpiresAt: null } };
    }
    if (call.init?.method === 'POST' && call.url.includes('/join')) {
      const code = decodeURIComponent(call.url.split('/rooms/')[1]!.replace('/join', ''));
      return { code: 0, data: (opts.join ?? ((c) => roomFixture(c)))(code) };
    }
    if (call.init?.method === 'POST') {
      return { code: 0, data: opts.create ?? roomFixture('NEW123') };
    }
    const rooms = typeof opts.rooms === 'function' ? opts.rooms() : opts.rooms ?? [];
    return { code: 0, data: rooms };
  };
}

async function openFriends(wrapper: VueWrapper): Promise<void> {
  const open = wrapper.findAll('button').find((b) => flat(b.text()) === '好友房');
  expect(open, '玩法页必须有「好友房」入口').toBeDefined();
  await open!.trigger('click');
  await flushPromises();
}

let pinia: ReturnType<typeof createPinia>;

beforeEach(() => {
  pinia = createPinia();
  setActivePinia(pinia);
  localStorage.clear();
  clientConfig.token = '';
});

afterEach(() => {
  stopGameSession();
  clearSession();
  vi.unstubAllGlobals();
});

/** 建一条假 WS 会话并挂玩法页（玩法 = 麻将；变体由调用方先写 store）。 */
function mountGame(route: (call: FetchCall) => unknown) {
  const calls = stubFetch(route);
  const { factory, sockets } = capturingFactory();
  startGameSession(factory);
  const wrapper = mount(GamePage, { global: { plugins: [pinia] } });
  return { wrapper, socket: sockets[0]!, calls };
}

describe('T28：标题按复合键（findModeByKey(activeModeKey)）', () => {
  it('xlch ⇒ 血流成河；xzdd ⇒ 血战到底（同一个 GameType 两张卡）', async () => {
    const store = useGameStore();
    store.setClientConfig(mahjongClientConfig());
    store.setActiveMode('mahjong', 'xlch');

    const { wrapper } = mountGame(pageRoute());
    await flushPromises();
    expect(wrapper.find('.game__title').text(), 'xlch 卡必须显示血流的标题').toBe(
      '四川麻将·血流成河',
    );
    wrapper.unmount();

    store.setActiveVariant('xzdd');
    const xzdd = mount(GamePage, { global: { plugins: [pinia] } });
    await flushPromises();
    expect(xzdd.find('.game__title').text(), 'xzdd 卡保持血战标题').toBe('四川麻将·血战到底');
  });
});

describe('T28：room.match 的 variant 只由「麻将 + 血流」门控', () => {
  it('xlch ⇒ 载荷带 variant=xlch', async () => {
    const store = useGameStore();
    store.setClientConfig(mahjongClientConfig());
    store.setActiveMode('mahjong', 'xlch');
    store.setSelectedBaseScore(80);

    const { wrapper, socket } = mountGame(pageRoute());
    await flushPromises();
    await wrapper.find('.game__match button').trigger('click');
    await flushPromises();

    expect(socket.emittedOf('room.match')[0]!.env.payload).toEqual({
      mode: 'random',
      baseScore: 80,
      gameType: 'mahjong',
      playerCount: 4,
      deviceId: getDeviceId(),
      variant: 'xlch',
    });
  });

  it('🔴 xzdd ⇒ 精确载荷**不含 variant 键**（旧服务端/旧队列零变化）', async () => {
    const store = useGameStore();
    store.setClientConfig(mahjongClientConfig());
    store.setActiveMode('mahjong', 'xzdd');
    store.setSelectedBaseScore(80);

    const { wrapper, socket } = mountGame(pageRoute());
    await flushPromises();
    await wrapper.find('.game__match button').trigger('click');
    await flushPromises();

    // 精确 toEqual：多出任何键（尤其 variant）都会红。
    expect(socket.emittedOf('room.match')[0]!.env.payload).toEqual({
      mode: 'random',
      baseScore: 80,
      gameType: 'mahjong',
      playerCount: 4,
      deviceId: getDeviceId(),
    });
  });
});

describe('T28：建房 / 入座载荷的 variant（REST + WS 同一条进房链）', () => {
  it('xlch：createRoom / REST joinRoom / WS room.join 都带 variant=xlch', async () => {
    const store = useGameStore();
    store.setClientConfig(mahjongClientConfig());
    store.setActiveMode('mahjong', 'xlch');
    store.setSelectedBaseScore(80);

    const { wrapper, socket, calls } = mountGame(
      pageRoute({ create: roomFixture('NEW123', { variant: 'xlch' }) }),
    );
    await flushPromises();
    await openFriends(wrapper);

    const create = wrapper.findAll('button').find((b) => flat(b.text()) === '创建房间');
    await create!.trigger('click');
    await flushPromises();

    const createPost = calls.find(
      (c) => c.init?.method === 'POST' && c.url.endsWith('/rooms'),
    );
    expect(createPost, '必须真的发 POST /api/rooms').toBeDefined();
    expect(JSON.parse(String(createPost!.init?.body))).toEqual({
      mode: 'practice',
      baseScore: 80,
      gameType: 'mahjong',
      playerCount: 4,
      variant: 'xlch',
      mahjongRules: {},
    });

    const restJoin = calls.find(
      (c) => c.init?.method === 'POST' && c.url.includes('/rooms/NEW123/join'),
    );
    expect(restJoin, '建房成功后必须走唯一的 REST 占座').toBeDefined();
    expect(JSON.parse(String(restJoin!.init?.body))).toEqual({
      gameType: 'mahjong',
      variant: 'xlch',
    });

    const joins = socket.emittedOf('room.join');
    expect(joins).toHaveLength(1);
    expect(joins[0]!.env.payload).toEqual({
      roomCode: 'NEW123',
      gameType: 'mahjong',
      variant: 'xlch',
    });
  });

  it('🔴 xzdd：建房 / 入座载荷都不含 variant 键', async () => {
    const store = useGameStore();
    store.setClientConfig(mahjongClientConfig());
    store.setActiveMode('mahjong', 'xzdd');
    store.setSelectedBaseScore(80);

    const { wrapper, socket, calls } = mountGame(
      pageRoute({ create: roomFixture('NEW123', { variant: 'xzdd' }) }),
    );
    await flushPromises();
    await openFriends(wrapper);

    const create = wrapper.findAll('button').find((b) => flat(b.text()) === '创建房间');
    await create!.trigger('click');
    await flushPromises();

    const createPost = calls.find(
      (c) => c.init?.method === 'POST' && c.url.endsWith('/rooms'),
    );
    expect(JSON.parse(String(createPost!.init?.body))).toEqual({
      mode: 'practice',
      baseScore: 80,
      gameType: 'mahjong',
      playerCount: 4,
      mahjongRules: {},
    });

    const restJoin = calls.find(
      (c) => c.init?.method === 'POST' && c.url.includes('/rooms/NEW123/join'),
    );
    expect(JSON.parse(String(restJoin!.init?.body))).toEqual({ gameType: 'mahjong' });
    expect(socket.emittedOf('room.join')[0]!.env.payload).toEqual({
      roomCode: 'NEW123',
      gameType: 'mahjong',
    });
  });
});

describe('T28：好友房列表按 activeVariant 过滤 + 变体标签', () => {
  /** 混合列表：一条 xlch、一条 xzdd、一条旧服务端形态（缺 variant = xzdd）。 */
  const MIXED = () => [
    roomFixture('ROOMXT', { variant: 'xlch' }),
    roomFixture('ROOMXZ', { variant: 'xzdd' }),
    roomFixture('ROOMLEGACY'),
  ];

  it('activeVariant=xlch ⇒ 只显示 xlch 房，并带「血流成河」标签', async () => {
    const store = useGameStore();
    store.setClientConfig(mahjongClientConfig());
    store.setActiveMode('mahjong', 'xlch');

    const { wrapper } = mountGame(pageRoute({ rooms: MIXED }));
    await flushPromises();
    await openFriends(wrapper);

    const items = wrapper.findAll('.game__item');
    expect(items, '只剩血流房').toHaveLength(1);
    expect(flat(items[0]!.text())).toContain('ROOMXT');
    expect(flat(items[0]!.text()), '列表项必须带变体标签').toContain('血流成河');
    expect(items[0]!.find('.game__variant').exists()).toBe(true);
    expect(flat(wrapper.text())).not.toContain('ROOMXZ');
    expect(flat(wrapper.text())).not.toContain('ROOMLEGACY');
  });

  it('activeVariant=xzdd ⇒ 显示 xzdd 与缺 variant 的旧房（归一 xzdd），标签「血战到底」', async () => {
    const store = useGameStore();
    store.setClientConfig(mahjongClientConfig());
    store.setActiveMode('mahjong', 'xzdd');

    const { wrapper } = mountGame(pageRoute({ rooms: MIXED }));
    await flushPromises();
    await openFriends(wrapper);

    const texts = wrapper.findAll('.game__item').map((w) => flat(w.text()));
    expect(texts, 'xzdd + 缺键旧房 = 两条').toHaveLength(2);
    expect(texts.some((t) => t.includes('ROOMXZ'))).toBe(true);
    expect(texts.some((t) => t.includes('ROOMLEGACY')), '旧房缺 variant 按 xzdd 计').toBe(true);
    expect(texts.every((t) => t.includes('血战到底')), '每条都带变体标签').toBe(true);
    expect(flat(wrapper.text())).not.toContain('ROOMXT');
  });
});

describe('T28：入座变体的解析（room.variant 优先于 activeVariant）', () => {
  it('点列表项 join 用 **room.variant**（加载后切 activeVariant，陈旧列表仍按房本身的变体进）', async () => {
    const store = useGameStore();
    store.setClientConfig(mahjongClientConfig());
    store.setActiveMode('mahjong', 'xlch');

    const { wrapper, socket, calls } = mountGame(
      pageRoute({ rooms: [roomFixture('ROOMXL', { variant: 'xlch' })] }),
    );
    await flushPromises();
    await openFriends(wrapper);
    expect(wrapper.find('.game__item').exists(), '前置：列表加载时有这条房').toBe(true);

    // 列表已按加载时的 activeVariant 过滤；此刻切活跃变体**不重载**列表 ⇒ 触发「按房」而非「按模式」。
    store.setActiveVariant('xzdd');

    await wrapper.find('.game__item').trigger('click');
    await flushPromises();

    const restJoin = calls.find(
      (c) => c.init?.method === 'POST' && c.url.includes('/rooms/ROOMXL/join'),
    );
    expect(JSON.parse(String(restJoin!.init?.body)), 'REST 占座必须按 room.variant').toEqual({
      gameType: 'mahjong',
      variant: 'xlch',
    });
    expect(socket.emittedOf('room.join')[0]!.env.payload, 'WS 挂载同理').toEqual({
      roomCode: 'ROOMXL',
      gameType: 'mahjong',
      variant: 'xlch',
    });
  });

  it('手输房号：已加载列表能查到 ⇒ 用该房的 variant（不是 activeVariant）', async () => {
    const store = useGameStore();
    store.setClientConfig(mahjongClientConfig());
    store.setActiveMode('mahjong', 'xlch');

    const { wrapper, socket, calls } = mountGame(
      pageRoute({ rooms: [roomFixture('ROOMXL', { variant: 'xlch' })] }),
    );
    await flushPromises();
    await openFriends(wrapper);
    store.setActiveVariant('xzdd'); // 陈旧列表形态

    await wrapper.find('.game__join input').setValue('ROOMXL');
    await wrapper.find('.game__join button').trigger('click');
    await flushPromises();

    const restJoin = calls.find(
      (c) => c.init?.method === 'POST' && c.url.includes('/rooms/ROOMXL/join'),
    );
    expect(JSON.parse(String(restJoin!.init?.body))).toEqual({
      gameType: 'mahjong',
      variant: 'xlch',
    });
    expect(socket.emittedOf('room.join')[0]!.env.payload).toEqual({
      roomCode: 'ROOMXL',
      gameType: 'mahjong',
      variant: 'xlch',
    });
  });

  it('手输房号：列表查不到 ⇒ **刷新一次列表**再查（刷新命中即用它的 variant）', async () => {
    const store = useGameStore();
    store.setClientConfig(mahjongClientConfig());
    store.setActiveMode('mahjong', 'xlch');

    let rooms: RoomInfo[] = []; // 挂载时列表为空
    const { wrapper, socket, calls } = mountGame(pageRoute({ rooms: () => rooms }));
    await flushPromises();
    await openFriends(wrapper);

    const roomGets = () =>
      calls.filter((c) => (c.init?.method ?? 'GET') === 'GET' && c.url.includes('/rooms'));
    expect(roomGets()).toHaveLength(1); // 挂载那一次

    rooms = [roomFixture('ROOMXL', { variant: 'xlch' })]; // 手输前服务端列表已更新
    await wrapper.find('.game__join input').setValue('ROOMXL');
    await wrapper.find('.game__join button').trigger('click');
    await flushPromises();

    expect(roomGets(), '查不到必须刷新一次列表再查').toHaveLength(2);
    expect(socket.emittedOf('room.join')[0]!.env.payload).toEqual({
      roomCode: 'ROOMXL',
      gameType: 'mahjong',
      variant: 'xlch',
    });
  });

  it('手输房号：activeVariant=xzdd 查不到 ⇒ **不**刷新列表（xzdd 兜底省略键，刷新 outcome-neutral）', async () => {
    const store = useGameStore();
    store.setClientConfig(mahjongClientConfig());
    store.setActiveMode('mahjong', 'xzdd');

    const { wrapper, socket, calls } = mountGame(pageRoute({ rooms: [] }));
    await flushPromises();
    await openFriends(wrapper);

    await wrapper.find('.game__join input').setValue('ROOMZZ');
    await wrapper.find('.game__join button').trigger('click');
    await flushPromises();

    const roomGets = calls.filter(
      (c) => (c.init?.method ?? 'GET') === 'GET' && c.url.includes('/rooms'),
    );
    expect(roomGets, 'xzdd 刷新无收益 ⇒ 不多发列表请求').toHaveLength(1);
    expect(socket.emittedOf('room.join')[0]!.env.payload).toEqual({
      roomCode: 'ROOMZZ',
      gameType: 'mahjong',
    });
  });

  it('手输房号：刷新后仍查不到 ⇒ 回落 activeVariant（xlch）', async () => {
    const store = useGameStore();
    store.setClientConfig(mahjongClientConfig());
    store.setActiveMode('mahjong', 'xlch');

    const { wrapper, socket } = mountGame(pageRoute({ rooms: [] }));
    await flushPromises();
    await openFriends(wrapper);

    await wrapper.find('.game__join input').setValue('ROOMZZ');
    await wrapper.find('.game__join button').trigger('click');
    await flushPromises();

    expect(socket.emittedOf('room.join')[0]!.env.payload, '查不到 ⇒ 用当前变体（服务端 12012 兜底）').toEqual({
      roomCode: 'ROOMZZ',
      gameType: 'mahjong',
      variant: 'xlch',
    });
  });
});

describe('T28：再来一局保留变体', () => {
  it('挂载消费 rematchPending ⇒ room.match 带 activeVariant=xlch', async () => {
    const store = useGameStore();
    store.setClientConfig(mahjongClientConfig());
    store.setActiveMode('mahjong', 'xlch');
    store.setSelectedBaseScore(80);
    store.requestRematch();

    const { socket } = mountGame(pageRoute());
    await flushPromises();

    const matches = socket.emittedOf('room.match');
    expect(matches, '再来一局必须复用唯一的 match()').toHaveLength(1);
    expect(matches[0]!.env.payload).toEqual({
      mode: 'random',
      baseScore: 80,
      gameType: 'mahjong',
      playerCount: 4,
      deviceId: getDeviceId(),
      variant: 'xlch',
    });
  });
});

describe('T28 负例：非麻将玩法 + 残留 activeVariant=xlch ⇒ 所有载荷不含 variant 键', () => {
  /**
   * `store.setActiveMode` **刻意跨玩法保留** `activeVariant`（T26 裁决：变体只在麻将下
   * 有意义，但状态不随玩法切换清空）⇒ 非麻将路径必须由**玩法**门控，否则残留的
   * `xlch` 会漏进 match/create/join 载荷（非麻将带 variant 会被服务端 10001 拒）。
   */
  function doudizhuWithResidualVariant(): void {
    const store = useGameStore();
    store.setClientConfig(mahjongClientConfig());
    store.setActiveVariant('xlch'); // 残留：切玩法后不清
    store.setActiveMode('doudizhu');
    store.setSelectedBaseScore(80);
  }

  it('room.match：精确载荷不含 variant 键', async () => {
    doudizhuWithResidualVariant();
    const { wrapper, socket } = mountGame(pageRoute());
    await flushPromises();
    await wrapper.find('.game__match button').trigger('click');
    await flushPromises();

    expect(socket.emittedOf('room.match')[0]!.env.payload).toEqual({
      mode: 'random',
      baseScore: 80,
      gameType: 'doudizhu',
      playerCount: 3,
      deviceId: getDeviceId(),
    });
  });

  it('createRoom / REST joinRoom / WS room.join：全链不含 variant 键', async () => {
    doudizhuWithResidualVariant();
    const { wrapper, socket, calls } = mountGame(
      pageRoute({
        create: roomFixture('ROOMDD', { gameType: 'doudizhu', maxPlayers: 3 }),
      }),
    );
    await flushPromises();
    await openFriends(wrapper);

    const create = wrapper.findAll('button').find((b) => flat(b.text()) === '创建房间');
    await create!.trigger('click');
    await flushPromises();

    const createPost = calls.find(
      (c) => c.init?.method === 'POST' && c.url.endsWith('/rooms'),
    );
    expect(JSON.parse(String(createPost!.init?.body))).toEqual({
      mode: 'practice',
      baseScore: 80,
      gameType: 'doudizhu',
      playerCount: 3,
    });

    const restJoin = calls.find(
      (c) => c.init?.method === 'POST' && c.url.includes('/rooms/ROOMDD/join'),
    );
    expect(JSON.parse(String(restJoin!.init?.body))).toEqual({ gameType: 'doudizhu' });
    expect(socket.emittedOf('room.join')[0]!.env.payload).toEqual({
      roomCode: 'ROOMDD',
      gameType: 'doudizhu',
    });
  });

  it('手输房号 joinRoom：非麻将不触发变体解析的列表刷新', async () => {
    doudizhuWithResidualVariant();
    const { wrapper, socket, calls } = mountGame(pageRoute({ rooms: [] }));
    await flushPromises();
    await openFriends(wrapper);

    await wrapper.find('.game__join input').setValue('ROOMDD');
    await wrapper.find('.game__join button').trigger('click');
    await flushPromises();

    const roomGets = calls.filter(
      (c) => (c.init?.method ?? 'GET') === 'GET' && c.url.includes('/rooms'),
    );
    expect(roomGets, '非麻将不得为变体解析多发列表请求').toHaveLength(1);
    const restJoin = calls.find(
      (c) => c.init?.method === 'POST' && c.url.includes('/rooms/ROOMDD/join'),
    );
    expect(JSON.parse(String(restJoin!.init?.body))).toEqual({ gameType: 'doudizhu' });
    expect(socket.emittedOf('room.join')[0]!.env.payload).toEqual({
      roomCode: 'ROOMDD',
      gameType: 'doudizhu',
    });
  });

  it('非麻将列表即使（异常）带 variant 字段，也不渲染麻将变体标签', async () => {
    const store = useGameStore();
    store.setClientConfig(mahjongClientConfig());
    store.setActiveMode('doudizhu');

    const { wrapper } = mountGame(
      pageRoute({
        rooms: [
          roomFixture('ROOMDD', { gameType: 'doudizhu', maxPlayers: 3, variant: 'xlch' }),
        ],
      }),
    );
    await flushPromises();
    await openFriends(wrapper);

    expect(wrapper.find('.game__item').exists(), '列表项本身正常渲染').toBe(true);
    expect(
      wrapper.find('.game__variant').exists(),
      '变体标签的守卫必须先判玩法 —— 非麻将房不得显示麻将变体',
    ).toBe(false);
  });
});

describe('T28：rest.createRoom / rest.joinRoom 的 variant 载荷（传输层契约）', () => {
  it('createRoom 带 variant（只在调用方给的时候透传）', async () => {
    clientConfig.token = 'a1';
    const calls = stubFetch(() => ({ code: 0, data: roomFixture('ABC123') }));

    await rest.createRoom({ mode: 'practice', gameType: 'mahjong', variant: 'xlch' });
    expect(JSON.parse(String(calls[0]!.init?.body))).toEqual({
      mode: 'practice',
      gameType: 'mahjong',
      variant: 'xlch',
    });

    await rest.createRoom({ mode: 'practice', gameType: 'mahjong' });
    expect(JSON.parse(String(calls[1]!.init?.body)), '不给 ⇒ 省略键').toEqual({
      mode: 'practice',
      gameType: 'mahjong',
    });
  });

  it('joinRoom 第三参 variant 透传；缺省省略键（xzdd/非麻将零变化）', async () => {
    clientConfig.token = 'a1';
    const calls = stubFetch(() => ({ code: 0, data: roomFixture('ABC123') }));

    await rest.joinRoom('ABC123', 'mahjong', 'xlch');
    expect(JSON.parse(String(calls[0]!.init?.body))).toEqual({
      gameType: 'mahjong',
      variant: 'xlch',
    });

    await rest.joinRoom('ABC123', 'mahjong');
    expect(JSON.parse(String(calls[1]!.init?.body))).toEqual({ gameType: 'mahjong' });
  });
});

/**
 * C2（2026-12-05 两变体完整平行）：玩法页的标题/场次/底分/门槛/场次门控按 active variant。
 *
 * 判别力来自两变体夹具的刻意差异：血战 = 休闲场 15 / ×10；血流 = 血流场 10 / ×20。
 * 读错变体（例如仍读顶层 `games.mahjong` 镜像）时，场次名/底分/门槛至少一项会红。
 */
describe('C2：玩法页读点按 active variant', () => {
  it('标题/场次名/底分按 active variant：血战 15=休闲场；血流 10=血流场', async () => {
    const store = useGameStore();
    store.setClientConfig(mahjongClientConfig());
    store.setActiveMode('mahjong', 'xzdd');
    store.setSelectedBaseScore(15);

    const xzdd = mountGame(pageRoute());
    await flushPromises();
    expect(flat(xzdd.wrapper.find('.game__title').text())).toBe('四川麻将·血战到底');
    expect(flat(xzdd.wrapper.find('.game__scene-name').text())).toBe('休闲场');
    expect(flat(xzdd.wrapper.find('.game__scene-base').text())).toBe('底分 15');
    xzdd.wrapper.unmount();

    store.setActiveMode('mahjong', 'xlch');
    store.setSelectedBaseScore(10);
    const xlch = mountGame(pageRoute());
    await flushPromises();
    expect(flat(xlch.wrapper.find('.game__title').text())).toBe('四川麻将·血流成河');
    expect(flat(xlch.wrapper.find('.game__scene-name').text())).toBe('血流场');
    expect(flat(xlch.wrapper.find('.game__scene-base').text())).toBe('底分 10');
    xlch.wrapper.unmount();
  });

  it('「开始游戏」/「好友房」按 active variant 的 activeHasSessions / friendRoomEnabled 门控', async () => {
    const cfg = mahjongClientConfig();
    // 血战：enabled 但三入口全关（不可进入）—— 血流保持免费场+好友房开。
    cfg.games!.mahjong!.variants!.xzdd = {
      enabled: true,
      entryMultiplier: 10,
      baseScoreLevels: [{ name: '休闲场', baseScore: 15 }],
      freeRoomEnabled: false,
      goldRoomEnabled: false,
      friendRoomEnabled: false,
    };
    const store = useGameStore();
    store.setClientConfig(cfg);
    store.setActiveMode('mahjong', 'xzdd');
    store.setSelectedBaseScore(15);

    const xzdd = mountGame(pageRoute());
    await flushPromises();
    expect(
      xzdd.wrapper.find('.game__match .btn--primary').exists(),
      '血战无场次 ⇒ 不得渲染开始游戏（死按钮）',
    ).toBe(false);
    expect(xzdd.wrapper.find('.game__friends-open').exists(), '血战好友房关 ⇒ 入口隐藏').toBe(false);
    xzdd.wrapper.unmount();

    store.setActiveMode('mahjong', 'xlch');
    store.setSelectedBaseScore(10);
    const xlch = mountGame(pageRoute());
    await flushPromises();
    expect(
      xlch.wrapper.find('.game__match .btn--primary').exists(),
      '血流免费场开 ⇒ 开始游戏渲染',
    ).toBe(true);
    expect(xlch.wrapper.find('.game__friends-open').exists(), '血流好友房开 ⇒ 入口可见').toBe(true);
    xlch.wrapper.unmount();
  });

  it('🔴 半成品 variants.xlch（enabled+倍率，无档位/场次）⇒ 不渲染开始游戏、不编场次名', async () => {
    const cfg = mahjongClientConfig();
    cfg.games!.mahjong!.variants!.xlch = { enabled: true, entryMultiplier: 20 };
    const store = useGameStore();
    store.setClientConfig(cfg);
    store.setActiveMode('mahjong', 'xlch');
    store.setSelectedBaseScore(10);

    const { wrapper } = mountGame(pageRoute());
    await flushPromises();
    expect(
      wrapper.find('.game__match .btn--primary').exists(),
      '半成品不可玩 ⇒ 没有开始游戏',
    ).toBe(false);
    expect(wrapper.find('.game__scene-name').exists(), '空档位表 ⇒ 不编场次名').toBe(false);
    expect(wrapper.find('.game__friends-open').exists(), '半成品无好友房').toBe(false);
    wrapper.unmount();
  });

  it('门槛（goldThreshold）按 active variant 的倍率：血战 10×15=150；血流 20×10=200', async () => {
    const cfg = mahjongClientConfig();
    cfg.games!.mahjong!.goldRoomEnabled = true;
    cfg.games!.mahjong!.variants!.xzdd = { ...cfg.games!.mahjong!.variants!.xzdd!, goldRoomEnabled: true };
    cfg.games!.mahjong!.variants!.xlch = { ...cfg.games!.mahjong!.variants!.xlch!, goldRoomEnabled: true };
    const store = useGameStore();
    store.setClientConfig(cfg);
    store.setActiveMode('mahjong', 'xzdd');

    const { wrapper } = mountGame(pageRoute());
    await flushPromises();
    expect(store.goldThreshold(15), '血战倍率 10（顶层镜像）').toBe(150);
    store.setActiveMode('mahjong', 'xlch');
    expect(store.goldThreshold(10), '血流倍率 20（变体自带）').toBe(200);
    wrapper.unmount();
  });
});
