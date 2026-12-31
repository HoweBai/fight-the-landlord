/**
 * 多页签会话一致性（S1 Task 2）：令牌同步 / 登出广播 / 远端静默清场 / storage 回退 /
 * 平台降级 / 归属与静默守卫。
 *
 * ⚠️ 本文件**不得静态 import `src/**`**：fake BroadcastChannel 必须在 import auth 之前
 * 装上（vitest jsdom 下 window===globalThis；setup 已删掉 Node 泄漏的 BC），每次用例
 * `vi.resetModules()` 后动态 import 并复用同一组实例。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { FakeSocket, serverMessage } from './helpers/fake-socket';
import { installUniStub } from './helpers/uni-stub';

interface FakeChannel {
  onmessage: ((ev: { data: unknown }) => void) | null;
  posted: unknown[];
  closed: boolean;
}
function makeFakeBroadcastChannel() {
  const instances: FakeChannel[] = [];
  class FakeBC implements FakeChannel {
    onmessage: ((ev: { data: unknown }) => void) | null = null;
    posted: unknown[] = [];
    closed = false;
    constructor(public name: string) {
      instances.push(this);
    }
    postMessage(msg: unknown): void {
      this.posted.push(msg);
      for (const other of instances) {
        if (other === this || other.closed) continue;
        other.onmessage?.({ data: msg });
      }
    }
    close(): void {
      this.closed = true;
    }
  }
  return { FakeBC, instances };
}

type Bus = ReturnType<typeof makeFakeBroadcastChannel> | null;

interface Ctx {
  bus: Bus;
  auth: ReturnType<typeof import('../src/stores/auth').useAuthStore>;
  config: typeof import('../src/config').clientConfig;
  storage: typeof import('../src/net/storage');
  tabSync: typeof import('../src/net/tab-sync');
}

const BASE_SESSION = {
  accessToken: 'a1',
  refreshToken: 'r1',
  userId: 'u1',
  phone: '13800000000',
  nickname: '阿豆',
};

const flushMicrotasks = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
};

async function boot(options: { bc?: boolean; platform?: string } = {}): Promise<Ctx> {
  vi.resetModules();
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async () => jsonOnce({ code: 0, data: {} })));
  installUniStub(options.platform ? { platform: options.platform } : {});
  let bus: Bus = null;
  if (options.bc !== false) {
    bus = makeFakeBroadcastChannel();
    vi.stubGlobal('BroadcastChannel', bus.FakeBC);
  }
  setActivePinia(createPinia());
  const storage = await import('../src/net/storage');
  const configMod = await import('../src/config');
  configMod.clientConfig.token = '';
  const authMod = await import('../src/stores/auth');
  const tabSync = await import('../src/net/tab-sync');
  storage.saveSession(BASE_SESSION);
  const auth = authMod.useAuthStore();
  expect(auth.hydrate()).toBe(true);
  return { bus, auth, config: configMod.clientConfig, storage, tabSync };
}

function jsonOnce(body: unknown, status = 200) {
  return { ok: status < 400, status, text: async () => JSON.stringify(body) } as Response;
}

function lastChannel(ctx: Ctx): FakeChannel {
  expect(ctx.bus).not.toBeNull();
  const list = ctx.bus!.instances;
  expect(list.length, 'auth 模块加载时应创建 fake BC 通道').toBeGreaterThan(0);
  return list[list.length - 1]!;
}

function deliver(channel: FakeChannel, data: unknown): void {
  channel.onmessage?.({ data });
}

const tokensMsg = (userId: string, accessToken: string, refreshToken: string) => ({
  channel: 'ftl.session.sync',
  v: 1,
  type: 'tokens',
  userId,
  accessToken,
  refreshToken,
});

beforeEach(() => {
  setActivePinia(createPinia());
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  installUniStub();
  localStorage.clear();
});

describe('多页签：令牌同步（接收/写出）', () => {
  it('远端 tokens 消息 ⇒ 更新 store 两 token 与 clientConfig.token；异账号/未登录/同值忽略', async () => {
    const ctx = await boot();
    const ch = lastChannel(ctx);
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    deliver(ch, tokensMsg('u1', 'a2', 'r2'));
    expect(ctx.auth.accessToken).toBe('a2');
    expect(ctx.auth.refreshToken).toBe('r2');
    expect(ctx.config.token).toBe('a2');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(ctx.auth.userId).toBe('u1');
    expect(ctx.auth.phone).toBe('13800000000');
    expect(ctx.auth.nickname).toBe('阿豆');
    expect(ctx.auth.page).toBe('lobby');

    // 同值 no-op
    deliver(ch, tokensMsg('u1', 'a2', 'r2'));
    expect(ctx.auth.accessToken).toBe('a2');

    // 异 userId 忽略
    deliver(ch, tokensMsg('u2', 'a9', 'r9'));
    expect(ctx.auth.accessToken).toBe('a2');
    expect(ctx.auth.refreshToken).toBe('r2');
    expect(ctx.config.token).toBe('a2');

    // 非法消息忽略
    deliver(ch, { channel: 'ftl.session.sync', v: 1, type: 'tokens', userId: 'u1' });
    expect(ctx.auth.accessToken).toBe('a2');
  });

  it('未登录（loggedIn=false）忽略远端 tokens 消息（不复活幽灵会话）', async () => {
    const ctx = await boot();
    const ch = lastChannel(ctx);
    ctx.auth.clearLocalSession();
    expect(ctx.auth.loggedIn).toBe(false);
    deliver(ch, tokensMsg('u1', 'a9', 'r9'));
    expect(ctx.auth.accessToken).toBe('');
    expect(ctx.config.token).toBe('');
  });

  it('signIn 成功 ⇒ 广播 tokens 消息（含完整令牌对）', async () => {
    const ctx = await boot();
    const ch = lastChannel(ctx);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonOnce({
          code: 0,
          data: {
            accessToken: 'login-a',
            refreshToken: 'login-r',
            user: { id: 'u2', phone: '13900000000', nickname: '新号' },
          },
        }),
      ),
    );
    const before = ch.posted.length;
    expect(await ctx.auth.signIn('13900000000', 'pw')).toBe(true);
    const posted = ch.posted.slice(before) as Array<Record<string, unknown>>;
    expect(posted).toContainEqual({
      channel: 'ftl.session.sync',
      v: 1,
      type: 'tokens',
      userId: 'u2',
      accessToken: 'login-a',
      refreshToken: 'login-r',
    });
    expect(ctx.auth.accessToken).toBe('login-a');
    expect(ctx.auth.refreshToken).toBe('login-r');
  });
});

describe('多页签：远端登出与本地清场广播', () => {
  it('远端 logout 消息 ⇒ 静默清本地会话、销毁 WS、回登录页；无 fetch/重连/回播；幂等', async () => {
    const ctx = await boot();
    const ch = lastChannel(ctx);
    const fetchSpy = vi.fn(async () => jsonOnce({ code: 0, data: {} }));
    vi.stubGlobal('fetch', fetchSpy);

    const sockets: FakeSocket[] = [];
    const sessionMod = await import('../src/composables/useGameSession');
    const gameMod = await import('../src/stores/game');
    sessionMod.startGameSession(() => {
      const s = new FakeSocket();
      sockets.push(s);
      return s;
    });
    const socket = sockets[0]!;
    socket.emitConnect();
    const store = gameMod.useGameStore();
    store.setRoom('ROOM1', 0);
    store.setMatching(true);
    const connectBaseline = socket.connectCalls;
    const fetchBaseline = fetchSpy.mock.calls.length;
    const postedBaseline = ch.posted.length;

    deliver(ch, { channel: 'ftl.session.sync', v: 1, type: 'logout' });
    await flushMicrotasks();

    expect(ctx.auth.loggedIn).toBe(false);
    expect(ctx.auth.page).toBe('login');
    expect(ctx.auth.error).toBe('');
    expect(ctx.storage.loadSession()).toBeNull();
    expect(ctx.config.token).toBe('');
    expect(sessionMod.currentSession.value).toBeNull();
    expect(socket.disconnectCalls).toBeGreaterThanOrEqual(1);
    expect(store.roomCode).toBeNull();
    expect(store.matching).toBe(false);
    expect(fetchSpy.mock.calls.length).toBe(fetchBaseline);
    expect(socket.connectCalls).toBe(connectBaseline);
    expect(socket.emitted.filter((e) => e.type === 'game.reconnect')).toHaveLength(0);
    expect(ch.posted.length, '远端消息触发的清场不回播').toBe(postedBaseline);

    // 幂等：重复消息不再产生副作用/广播
    deliver(ch, { channel: 'ftl.session.sync', v: 1, type: 'logout' });
    await flushMicrotasks();
    expect(ch.posted.length).toBe(postedBaseline);
    sessionMod.stopGameSession();
  });

  it('未登录且不拥有本地会话的页签：logout 消息与 clearLocalSession 不清共享存储/不广播', async () => {
    const ctx = await boot();
    const ch = lastChannel(ctx);
    // 模拟新开登录页签：本页签 store 未 hydrate（loggedIn=false, loggedIn userId 默认 devUserId），
    // 但共享存储里有另一页签的 u1 会话。
    ctx.auth.loggedIn = false;
    ctx.auth.userId = 'u_dev';
    const postedBaseline = ch.posted.length;

    deliver(ch, { channel: 'ftl.session.sync', v: 1, type: 'logout' });
    await flushMicrotasks();
    expect(ctx.storage.loadSession()).not.toBeNull();
    expect(ctx.storage.loadSession()?.userId).toBe('u1');

    ctx.auth.clearLocalSession();
    expect(ctx.storage.loadSession()).not.toBeNull();
    expect(ch.posted.length, '未登录页签不得广播他人会话登出').toBe(postedBaseline);
  });

  it('signOut 后广播恰一条 logout；静默清场后迟到 sessionEnded 文案被忽略；普通 clear 后可写文案', async () => {
    const ctx = await boot();
    const ch = lastChannel(ctx);
    vi.stubGlobal('fetch', vi.fn(async () => jsonOnce({ code: 0, data: null })));
    const before = ch.posted.length;

    await ctx.auth.signOut();
    const posted = ch.posted.slice(before) as Array<Record<string, unknown>>;
    expect(posted.filter((m) => m.type === 'logout')).toHaveLength(1);
    expect(ctx.auth.error).toBe('');
    expect(ctx.storage.loadSession()).toBeNull();

    // 静默清场（sessionEnded('')）后迟到消息不覆盖 ''
    ctx.storage.saveSession(BASE_SESSION);
    ctx.auth.hydrate();
    ctx.auth.sessionEnded('');
    ctx.auth.sessionEnded('登录状态已失效，请重新登录');
    expect(ctx.auth.error).toBe('');

    // 普通（非静默）clearLocalSession 后 sessionEnded(message) 仍能写文案
    ctx.storage.saveSession(BASE_SESSION);
    ctx.auth.hydrate();
    ctx.auth.clearLocalSession();
    expect(ctx.auth.error).toBe('');
    ctx.auth.sessionEnded('显式原因');
    expect(ctx.auth.error).toBe('显式原因');
  });

  it("sessionEnded('')（system.error reason=logout 静默分支）广播一条 logout 且 error=''", async () => {
    const ctx = await boot();
    const ch = lastChannel(ctx);
    const before = ch.posted.length;
    ctx.auth.sessionEnded('');
    expect(ctx.auth.error).toBe('');
    const posted = ch.posted.slice(before) as Array<Record<string, unknown>>;
    expect(posted.filter((m) => m.type === 'logout')).toHaveLength(1);
    // 重复清场不再广播
    ctx.auth.sessionEnded('');
    expect(
      (ch.posted.slice(before) as Array<Record<string, unknown>>).filter((m) => m.type === 'logout'),
    ).toHaveLength(1);
  });
});

describe('多页签：storage 回退（无 BroadcastChannel）', () => {
  it('storage 事件 ⇒ 采纳完整令牌对；清会话 ⇒ 静默清场；旧格式/损坏安全处理', async () => {
    const ctx = await boot({ bc: false });
    expect(ctx.tabSync.activeTabSyncMode()).toBe('storage');

    ctx.storage.saveSession({ ...BASE_SESSION, accessToken: 'a2', refreshToken: 'r2' });
    window.dispatchEvent(new StorageEvent('storage', { key: ctx.storage.STORAGE_KEYS.access }));
    await flushMicrotasks();
    expect(ctx.auth.accessToken).toBe('a2');
    expect(ctx.auth.refreshToken).toBe('r2');
    expect(ctx.config.token).toBe('a2');

    // 旧格式三键会话（无 phone/nickname）⇒ 同步成功且 refreshToken 保留
    localStorage.setItem(ctx.storage.STORAGE_KEYS.access, 'old-a');
    localStorage.setItem(ctx.storage.STORAGE_KEYS.refresh, 'old-r');
    localStorage.setItem(ctx.storage.STORAGE_KEYS.userId, 'u1');
    localStorage.removeItem(ctx.storage.STORAGE_KEYS.phone);
    localStorage.removeItem(ctx.storage.STORAGE_KEYS.nickname);
    window.dispatchEvent(new StorageEvent('storage', { key: ctx.storage.STORAGE_KEYS.userId }));
    await flushMicrotasks();
    expect(ctx.auth.accessToken).toBe('old-a');
    expect(ctx.auth.refreshToken).toBe('old-r');

    // 损坏/半截（缺 userId）⇒ 视为会话结束、静默清场不抛
    localStorage.removeItem(ctx.storage.STORAGE_KEYS.userId);
    window.dispatchEvent(new StorageEvent('storage', { key: ctx.storage.STORAGE_KEYS.userId }));
    await flushMicrotasks();
    expect(ctx.auth.loggedIn).toBe(false);
    expect(ctx.storage.loadSession()).toBeNull();
    expect(ctx.auth.error).toBe('');
  });

  it('跨账号：A(u1) 不采纳 storage 中 u2 令牌（完整写入后派发事件）', async () => {
    const ctx = await boot({ bc: false });
    ctx.storage.saveSession({ ...BASE_SESSION, userId: 'u2', accessToken: 'u2-a', refreshToken: 'u2-r' });
    window.dispatchEvent(new StorageEvent('storage', { key: ctx.storage.STORAGE_KEYS.userId }));
    await flushMicrotasks();
    expect(ctx.auth.accessToken).toBe('a1');
    expect(ctx.auth.refreshToken).toBe('r1');
    expect(ctx.config.token).toBe('a1');
  });
});

describe('多页签：App/小程序平台降级', () => {
  for (const platform of ['app', 'mp-weixin'] as const) {
    it(`${platform} ⇒ 不建 BC、storage 事件不生效、signOut 本地清干净不抛错`, async () => {
      const ctx = await boot({ bc: true, platform });
      expect(ctx.bus!.instances).toHaveLength(0);
      expect(ctx.tabSync.activeTabSyncMode()).toBe('none');

      ctx.storage.saveSession({ ...BASE_SESSION, accessToken: 'a2', refreshToken: 'r2' });
      window.dispatchEvent(new StorageEvent('storage', { key: ctx.storage.STORAGE_KEYS.access }));
      await flushMicrotasks();
      expect(ctx.auth.accessToken).toBe('a1');

      await expect(ctx.auth.signOut()).resolves.toBeUndefined();
      expect(ctx.auth.loggedIn).toBe(false);
      expect(ctx.auth.page).toBe('login');
      expect(ctx.storage.loadSession()).toBeNull();
      expect(ctx.config.token).toBe('');
    });
  }
});


describe('多页签：刷新一致性（采纳同源页签轮换结果）与并发守卫', () => {
  it('authedRequest 401 + refresh 返回 10004 但 storage 已轮换 ⇒ 单次 refresh、采纳 a2、以 Bearer a2 重放成功', async () => {
    const ctx = await boot();
    const rest = await import('../src/net/rest');
    const roomAuths: string[] = [];
    let refreshCalls = 0;
    let roomsCalls = 0;
    let markRefreshStarted!: () => void;
    const refreshStarted = new Promise<void>((r) => {
      markRefreshStarted = r;
    });
    let releaseRefresh!: () => void;
    const refreshGate = new Promise<void>((r) => {
      releaseRefresh = r;
    });
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      if (url.endsWith('/rooms')) {
        roomsCalls += 1;
        roomAuths.push((init.headers as Record<string, string>).Authorization ?? '');
        return roomsCalls === 1
          ? jsonOnce({ code: 10004, message: 'expired', data: null }, 401)
          : jsonOnce({ code: 0, data: [] });
      }
      if (url.endsWith('/auth/refresh')) {
        refreshCalls += 1;
        markRefreshStarted();
        await refreshGate;
        return jsonOnce({ code: 10004, message: 'refresh expired', data: null }, 401);
      }
      return jsonOnce({ code: 0, data: null });
    });
    vi.stubGlobal('fetch', fetchMock);

    const pending = rest.authedGet('/rooms');
    await refreshStarted;
    ctx.storage.saveSession({ ...BASE_SESSION, accessToken: 'a2', refreshToken: 'r2' });
    releaseRefresh();
    const res = await pending;

    expect(res.code).toBe(0);
    expect(refreshCalls, '不得二次刷新').toBe(1);
    expect(roomAuths).toEqual(['Bearer a1', 'Bearer a2']);
    expect(ctx.config.token).toBe('a2');
    expect(ctx.auth.accessToken).toBe('a2');
    expect(ctx.auth.refreshToken).toBe('r2');
    expect(ctx.auth.error).toBe('');
    expect(ctx.storage.loadSession()).toMatchObject({ accessToken: 'a2', refreshToken: 'r2' });
  });

  it('直接 rotateRefreshToken 同场景返回 rotated（不回填 store 属分层纪律）；renewHydratedSession 过期 JWT 场景返回 true 并回填', async () => {
    const ctx = await boot();
    const tokenRefresh = await import('../src/net/token-refresh');

    let markStarted!: () => void;
    const started = new Promise<void>((r) => {
      markStarted = r;
    });
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/auth/refresh')) {
          markStarted();
          await gate;
          return jsonOnce({ code: 10004, message: 'refresh expired', data: null }, 401);
        }
        return jsonOnce({ code: 0, data: null });
      }),
    );
    const p1 = tokenRefresh.rotateRefreshToken();
    await started;
    ctx.storage.saveSession({ ...BASE_SESSION, accessToken: 'a2', refreshToken: 'r2' });
    release();
    expect(await p1).toBe('rotated');
    expect(ctx.config.token).toBe('a2');
    expect(ctx.auth.accessToken, '直接 rotateRefreshToken 不回填 store').toBe('a1');

    // renewHydratedSession：必须用已过期 JWT，确保 ensureFreshAccessToken 不短路 fresh
    const exp = Math.floor(Date.now() / 1000) - 10;
    const payload = Buffer.from(JSON.stringify({ exp, sub: 'u1' })).toString('base64url');
    const expiredJwt = `eyJhbGciOiJIUzI1NiJ9.${payload}.sig`;
    ctx.storage.saveSession({ ...BASE_SESSION, accessToken: expiredJwt, refreshToken: 'r1' });
    ctx.config.token = expiredJwt;
    expect(ctx.auth.hydrate()).toBe(true);

    let mark2!: () => void;
    const started2 = new Promise<void>((r) => {
      mark2 = r;
    });
    let release2!: () => void;
    const gate2 = new Promise<void>((r) => {
      release2 = r;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/auth/refresh')) {
          mark2();
          await gate2;
          return jsonOnce({ code: 10004, message: 'refresh expired', data: null }, 401);
        }
        return jsonOnce({ code: 0, data: null });
      }),
    );
    const p2 = ctx.auth.renewHydratedSession();
    await started2;
    ctx.storage.saveSession({ ...BASE_SESSION, accessToken: 'a3', refreshToken: 'r3' });
    release2();
    expect(await p2).toBe(true);
    expect(ctx.auth.accessToken).toBe('a3');
    expect(ctx.auth.refreshToken).toBe('r3');
    expect(ctx.config.token).toBe('a3');
  });

  it('双并发 401 单飞：只刷新一次，采纳后两请求均以新令牌重放成功', async () => {
    const ctx = await boot();
    const rest = await import('../src/net/rest');
    let refreshCalls = 0;
    let markStarted!: () => void;
    const started = new Promise<void>((r) => {
      markStarted = r;
    });
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const authHeaders: string[] = [];
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      if (url.endsWith('/auth/refresh')) {
        refreshCalls += 1;
        markStarted();
        await gate;
        return jsonOnce({ code: 10004, message: 'expired', data: null }, 401);
      }
      const h = (init.headers as Record<string, string>).Authorization;
      authHeaders.push(h);
      return h === 'Bearer a1'
        ? jsonOnce({ code: 10004, message: 'expired', data: null }, 401)
        : jsonOnce({ code: 0, data: [] });
    });
    vi.stubGlobal('fetch', fetchMock);
    const pa = rest.authedGet('/rooms');
    const pb = rest.authedGet('/rooms');
    await started;
    ctx.storage.saveSession({ ...BASE_SESSION, accessToken: 'a2', refreshToken: 'r2' });
    release();
    const [a, b] = await Promise.all([pa, pb]);
    expect(a.code).toBe(0);
    expect(b.code).toBe(0);
    expect(refreshCalls).toBe(1);
    expect(authHeaders.filter((h) => h === 'Bearer a2')).toHaveLength(2);
    expect(ctx.auth.accessToken).toBe('a2');
  });

  it('150ms 窗口：窗口内写入 storage ⇒ 二次查采纳；窗口外 ⇒ invalid（不采纳）', async () => {
    const ctx = await boot();
    const tokenRefresh = await import('../src/net/token-refresh');
    expect(tokenRefresh.TAB_SYNC_INVALID_RECHECK_MS).toBe(150);
    // 删除槽后回落生产默认 150；随后显式设置供窗口用例使用
    delete (globalThis as unknown as Record<symbol, unknown>)[
      Symbol.for('ftl.tab-sync.invalidRecheckMs')
    ];
    expect(tokenRefresh.__getTabSyncInvalidRecheckMsForTest()).toBe(150);
    tokenRefresh.__setTabSyncInvalidRecheckMsForTest(60);

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/auth/refresh')) {
          // 返回 10004 之前安排 5ms 后写入（微任务首查仍 r1、5ms 写、60ms 二次查采纳）
          setTimeout(() => {
            ctx.storage.saveSession({ ...BASE_SESSION, accessToken: 'a2', refreshToken: 'r2' });
          }, 5);
          return jsonOnce({ code: 10004, message: 'refresh expired', data: null }, 401);
        }
        return jsonOnce({ code: 0, data: null });
      }),
    );
    expect(await tokenRefresh.rotateRefreshToken()).toBe('rotated');
    expect(ctx.config.token).toBe('a2');

    // 窗口外：recheck 20ms，写入安排 60ms 后 ⇒ 返回 invalid；随后写入不追溯采纳
    ctx.config.token = 'a1';
    tokenRefresh.__setTabSyncInvalidRecheckMsForTest(20);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/auth/refresh')) {
          setTimeout(() => {
            ctx.storage.saveSession({ ...BASE_SESSION, accessToken: 'late-a', refreshToken: 'late-r' });
          }, 60);
          return jsonOnce({ code: 10004, message: 'refresh expired', data: null }, 401);
        }
        return jsonOnce({ code: 0, data: null });
      }),
    );
    ctx.storage.saveSession({ ...BASE_SESSION, accessToken: 'a1', refreshToken: 'r1' });
    const res = await tokenRefresh.rotateRefreshToken();
    expect(res).toBe('invalid');
    expect(ctx.config.token).toBe('a1');
    await new Promise((r) => setTimeout(r, 80)); // 等迟到定时器落地，避免污染后续用例
    expect(ctx.config.token).toBe('a1');
    tokenRefresh.__setTabSyncInvalidRecheckMsForTest(0);
  });

  it('采纳守卫：代数变/异 userId/同 refresh ⇒ 不采纳；无通道时不等待即 invalid', async () => {
    const ctx = await boot();
    const tokenRefresh = await import('../src/net/token-refresh');

    const runRefresh = async (prepareDuring: () => void): Promise<string> => {
      let mark!: () => void;
      const started = new Promise<void>((r) => {
        mark = r;
      });
      let release!: () => void;
      const gate = new Promise<void>((r) => {
        release = r;
      });
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
          if (url.endsWith('/auth/refresh')) {
            mark();
            await gate;
            return jsonOnce({ code: 10004, message: 'expired', data: null }, 401);
          }
          return jsonOnce({ code: 0, data: null });
        }),
      );
      const p = tokenRefresh.rotateRefreshToken();
      await started;
      prepareDuring();
      release();
      return p;
    };

    // 代数变 + 写别组令牌 ⇒ 不采纳
    ctx.storage.saveSession(BASE_SESSION);
    ctx.config.token = 'a1';
    const r1 = await runRefresh(() => {
      ctx.storage.clearSession();
      ctx.storage.saveSession({ ...BASE_SESSION, accessToken: 'ghost-a', refreshToken: 'ghost-r' });
    });
    expect(r1).toBe('invalid');
    expect(ctx.config.token).toBe('a1');

    // 异 userId ⇒ 不采纳
    ctx.storage.saveSession(BASE_SESSION);
    ctx.config.token = 'a1';
    const r2 = await runRefresh(() => {
      ctx.storage.saveSession({ ...BASE_SESSION, userId: 'u2', accessToken: 'u2-a', refreshToken: 'u2-r' });
    });
    expect(r2).toBe('invalid');
    expect(ctx.config.token).toBe('a1');

    // storage refresh 与提交相同 ⇒ 不采纳
    ctx.storage.saveSession(BASE_SESSION);
    ctx.config.token = 'a1';
    const r3 = await runRefresh(() => {});
    expect(r3).toBe('invalid');
    expect(ctx.config.token).toBe('a1');

    // 无通道（stopTabSync ⇒ none）即便 recheck>0 也不等待
    ctx.storage.saveSession(BASE_SESSION);
    ctx.config.token = 'a1';
    tokenRefresh.__setTabSyncInvalidRecheckMsForTest(200);
    ctx.tabSync.stopTabSync();
    const timerSpy = vi.spyOn(globalThis, 'setTimeout');
    const r4 = await runRefresh(() => {});
    expect(r4).toBe('invalid');
    expect(
      timerSpy.mock.calls.filter((args) => args[1] === 200),
      '无多页签通道时不得排 200ms 重查定时器',
    ).toHaveLength(0);
    tokenRefresh.__setTabSyncInvalidRecheckMsForTest(0);
  });

  it('renewHydratedSession 代数守卫：refresh 挂起期间直接 clearSession（不置 silentEnded）⇒ false 且无「登录状态已失效」文案', async () => {
    const ctx = await boot();
    const exp = Math.floor(Date.now() / 1000) - 10;
    const payload = Buffer.from(JSON.stringify({ exp, sub: 'u1' })).toString('base64url');
    const expiredJwt = `eyJhbGciOiJIUzI1NiJ9.${payload}.sig`;
    ctx.storage.saveSession({ ...BASE_SESSION, accessToken: expiredJwt, refreshToken: 'r1' });
    ctx.config.token = expiredJwt;
    expect(ctx.auth.hydrate()).toBe(true);

    let mark!: () => void;
    const started = new Promise<void>((r) => {
      mark = r;
    });
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/auth/refresh')) {
          mark();
          await gate;
          return jsonOnce({ code: 10004, message: 'expired', data: null }, 401);
        }
        return jsonOnce({ code: 0, data: null });
      }),
    );
    const p = ctx.auth.renewHydratedSession();
    await started;
    ctx.storage.clearSession(); // 代数 +1，但不置 silentEnded
    release();
    expect(await p).toBe(false);
    expect(ctx.auth.error, '无 generation 守卫会写「登录状态已失效」').toBe('');
  });

  it('在途 REST 10004 × 远端 logout：消费点 sessionEnded 文案被 silentEnded 吞掉', async () => {
    const ctx = await boot();
    const ch = lastChannel(ctx);
    const rest = await import('../src/net/rest');
    let mark!: () => void;
    const started = new Promise<void>((r) => {
      mark = r;
    });
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/rooms')) return jsonOnce({ code: 10004, message: 'expired', data: null }, 401);
        if (url.endsWith('/auth/refresh')) {
          mark();
          await gate;
          return jsonOnce({ code: 10004, message: 'expired', data: null }, 401);
        }
        return jsonOnce({ code: 0, data: null });
      }),
    );
    const pending = rest.authedGet('/rooms');
    await started;
    deliver(ch, { channel: 'ftl.session.sync', v: 1, type: 'logout' });
    await flushMicrotasks();
    release();
    const res = await pending;
    expect(res.code).toBe(10004);
    ctx.auth.sessionEnded('登录状态已失效，请重新登录'); // 消费点迟到处置
    expect(ctx.auth.error).toBe('');
  });

  it('socket 静默续期在途销毁（远端/本地清场）后 rotate 返回 ⇒ 不 connect、不改相位、不调 onTokensRenewed', async () => {
    await boot();
    const sessionMod = await import('../src/net/session');
    let mark!: () => void;
    const started = new Promise<void>((r) => {
      mark = r;
    });
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/auth/refresh')) {
          mark();
          await gate;
          return jsonOnce({ code: 0, data: { accessToken: 'a2', refreshToken: 'r2' } });
        }
        return jsonOnce({ code: 0, data: null });
      }),
    );
    const socket = new FakeSocket();
    let renewed = 0;
    const session = sessionMod.createGameSession({
      socketFactory: () => socket,
      currentVersion: () => 0,
      applySnapshot: () => {},
      applyEvent: () => {},
      onRoomMatched: () => {},
      onRoomState: () => {},
      onRefreshSnapshot: () => {},
      onReconnect: () => {},
      onNotice: () => {},
      onTokensRenewed: () => {
        renewed += 1;
      },
    });
    socket.emitConnect();
    socket.push(serverMessage('system.error', { code: 10004, message: 'expired' }, 0));
    socket.emitDisconnect('io server disconnect');
    await started;
    const p = session.client.pendingSilentRenewal;
    const connectBefore = socket.connectCalls;
    session.disconnect();
    const stateAfterDestroy = session.client.connectionState;
    release();
    if (p) await p;
    await flushMicrotasks();
    expect(socket.connectCalls).toBe(connectBefore);
    expect(renewed).toBe(0);
    expect(session.client.connectionState).toEqual(stateAfterDestroy);
  });
});


describe('多页签：signOut 优先 storage 最新令牌、单次重试与代数守卫', () => {
  it('signOut 优先使用 storage 最新 access/refresh；广播恰一条 logout', async () => {
    const ctx = await boot();
    const ch = lastChannel(ctx);
    ctx.storage.saveSession({ ...BASE_SESSION, accessToken: 'a2', refreshToken: 'r2' });
    const calls: Array<{ url: string; auth?: string; body?: string }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({
          url,
          auth: (init.headers as Record<string, string>).Authorization,
          body: init.body as string | undefined,
        });
        return jsonOnce({ code: 0, data: null });
      }),
    );
    const before = ch.posted.length;
    await ctx.auth.signOut();

    const logouts = calls.filter((c) => c.url.endsWith('/auth/logout'));
    expect(logouts).toHaveLength(1);
    expect(logouts[0]!.auth).toBe('Bearer a2');
    expect(JSON.parse(String(logouts[0]!.body))).toEqual({ refreshToken: 'r2' });
    expect(ctx.storage.loadSession()).toBeNull();
    expect(ctx.auth.error).toBe('');
    const posted = ch.posted.slice(before) as Array<Record<string, unknown>>;
    expect(posted.filter((m) => m.type === 'logout')).toHaveLength(1);
  });

  it('R35 闭环 + 失败后 storage 出现同账号新令牌 ⇒ 用最新令牌再登出一次（至多两次）', async () => {
    const ctx = await boot();
    let logoutCalls = 0;
    let refreshCalls = 0;
    const logouts: Array<{ auth?: string; body?: string }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        if (url.endsWith('/auth/logout')) {
          logoutCalls += 1;
          logouts.push({
            auth: (init.headers as Record<string, string>).Authorization,
            body: init.body as string | undefined,
          });
          return logoutCalls === 1
            ? jsonOnce({ code: 10004, message: 'expired', data: null }, 401)
            : jsonOnce({ code: 0, data: null });
        }
        if (url.endsWith('/auth/refresh')) {
          refreshCalls += 1;
          // 模拟另一页签已轮换并写入 storage
          ctx.storage.saveSession({ ...BASE_SESSION, accessToken: 'a2', refreshToken: 'r2' });
          return jsonOnce({ code: 10004, message: 'refresh consumed', data: null }, 401);
        }
        return jsonOnce({ code: 0, data: null });
      }),
    );
    await ctx.auth.signOut();
    expect(logoutCalls).toBe(2);
    expect(refreshCalls).toBe(1);
    expect(logouts[0]!.auth).toBe('Bearer a1');
    expect(logouts[1]!.auth).toBe('Bearer a2');
    expect(JSON.parse(String(logouts[1]!.body))).toEqual({ refreshToken: 'r2' });
    expect(ctx.auth.error).toBe('');
    expect(ctx.storage.loadSession()).toBeNull();
  });

  it('失败且 storage 未变化 ⇒ 不追加 logout、中性文案、本地清干净', async () => {
    const ctx = await boot();
    let logoutCalls = 0;
    let refreshCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/auth/logout')) {
          logoutCalls += 1;
          return jsonOnce({ code: 10004, message: 'expired', data: null }, 401);
        }
        refreshCalls += 1;
        return jsonOnce({ code: 10004, message: 'refresh expired', data: null }, 401);
      }),
    );
    await ctx.auth.signOut();
    expect(logoutCalls).toBe(1);
    expect(refreshCalls).toBe(1);
    expect(ctx.auth.error).toBe('退出登录时网络异常，本地账号已退出');
    expect(ctx.storage.loadSession()).toBeNull();
    expect(ctx.auth.loggedIn).toBe(false);
  });

  it('异账号 storage 不被采纳：hydrated u1 用 store 旧令牌；空账号/未登录不清不广播他人存储', async () => {
    const ctx = await boot();
    ctx.storage.saveSession({ ...BASE_SESSION, userId: 'u2', accessToken: 'u2-a', refreshToken: 'u2-r' });
    const calls: Array<{ auth?: string; body?: string }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        if (url.endsWith('/auth/logout')) {
          calls.push({
            auth: (init.headers as Record<string, string>).Authorization,
            body: init.body as string | undefined,
          });
          return jsonOnce({ code: 0, data: null });
        }
        return jsonOnce({ code: 0, data: null });
      }),
    );
    await ctx.auth.signOut();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.auth).toBe('Bearer a1');
    expect(JSON.parse(String(calls[0]!.body))).toEqual({ refreshToken: 'r1' });
    // loggedIn=true ⇒ ownsSession 成立，清掉共享存储（按 spec 固定）
    expect(ctx.storage.loadSession()).toBeNull();

    // 空账号 + 未登录 + storage 为他人会话：无 access 不发请求、不清存储、不广播
    const ctx2 = await boot();
    const ch2 = lastChannel(ctx2);
    ctx2.auth.accessToken = '';
    ctx2.auth.refreshToken = '';
    ctx2.auth.loggedIn = false;
    ctx2.auth.userId = '';
    ctx2.storage.saveSession({ ...BASE_SESSION, userId: 'u2', accessToken: 'u2-a', refreshToken: 'u2-r' });
    const fetchSpy = vi.fn(async () => jsonOnce({ code: 0, data: null }));
    vi.stubGlobal('fetch', fetchSpy);
    const postedBefore = ch2.posted.length;
    await ctx2.auth.signOut();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(ctx2.storage.loadSession()?.userId).toBe('u2');
    expect(
      (ch2.posted.slice(postedBefore) as Array<Record<string, unknown>>).filter(
        (m) => m.type === 'logout',
      ),
    ).toHaveLength(0);
  });

  it('H1 竞态（判别代数守卫）：在途 signOut 被远端清场后，同账号新会话不被二次登出/清掉/广播', async () => {
    const ctx = await boot();
    const ch = lastChannel(ctx);
    let logoutCalls = 0;
    let refreshCalls = 0;
    const logoutAuths: string[] = [];
    let markLogout!: () => void;
    const logoutStarted = new Promise<void>((r) => {
      markLogout = r;
    });
    let releaseLogout!: (value: unknown) => void;
    const logoutGate = new Promise((r) => {
      releaseLogout = r;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        if (url.endsWith('/auth/logout')) {
          logoutCalls += 1;
          logoutAuths.push((init.headers as Record<string, string>).Authorization ?? '');
          if (logoutCalls === 1) {
            markLogout();
            return logoutGate;
          }
          return jsonOnce({ code: 0, data: null });
        }
        if (url.endsWith('/auth/refresh')) {
          refreshCalls += 1;
          return jsonOnce({ code: 10004, message: 'old refresh', data: null }, 401);
        }
        return jsonOnce({ code: 0, data: null });
      }),
    );
    const signingOut = ctx.auth.signOut();
    await logoutStarted;

    // 远端 logout 清场（代数 +1）后，同账号 u1 新登录写入新会话 a3/r3
    deliver(ch, { channel: 'ftl.session.sync', v: 1, type: 'logout' });
    await flushMicrotasks();
    ctx.storage.saveSession({ ...BASE_SESSION, accessToken: 'a3', refreshToken: 'r3' });
    const logoutPostedBefore = (ch.posted as Array<Record<string, unknown>>).filter(
      (m) => m.type === 'logout',
    ).length;
    releaseLogout(jsonOnce({ code: 10004, message: 'expired', data: null }, 401));
    await signingOut;

    expect(logoutCalls, '代数变后不得重试/二次登出').toBe(1);
    expect(logoutAuths).toEqual(['Bearer a1']);
    expect(refreshCalls, '原 rest.logout 的 R35 轮换至多一次').toBe(1);
    expect(ctx.storage.loadSession()).toMatchObject({ userId: 'u1', accessToken: 'a3', refreshToken: 'r3' });
    expect(ctx.auth.error).toBe('');
    const logoutPostedAfter = (ch.posted as Array<Record<string, unknown>>).filter(
      (m) => m.type === 'logout',
    ).length;
    expect(logoutPostedAfter, '不得广播新 logout/清场').toBe(logoutPostedBefore);
  });

  it('signOut 在途收到消费点 sessionEnded(非空文案)：被开头 silentEnded 忽略，最终无「登录状态已失效」', async () => {
    const ctx = await boot();
    let mark!: () => void;
    const started = new Promise<void>((r) => {
      mark = r;
    });
    let release!: (value: unknown) => void;
    const gate = new Promise((r) => {
      release = r;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/auth/logout')) {
          mark();
          return gate;
        }
        return jsonOnce({ code: 0, data: null });
      }),
    );
    const signingOut = ctx.auth.signOut();
    await started;
    ctx.auth.sessionEnded('登录状态已失效，请重新登录');
    expect(ctx.auth.error).toBe('');
    expect(ctx.auth.loggedIn, '静默期间不被提前清场').toBe(true);
    release(jsonOnce({ code: 0, data: null }));
    await signingOut;
    expect(ctx.auth.error).toBe('');
    expect(ctx.auth.loggedIn).toBe(false);
    expect(ctx.storage.loadSession()).toBeNull();
  });
});


describe('多页签（代码审查补）：刷新/WS 续期成功写出 tokens；未登录页签登录失败不误清', () => {
  it('刷新成功（REST/WS 共用 doRefresh）⇒ 广播 tokens 消息（含完整令牌对）', async () => {
    const ctx = await boot();
    const ch = lastChannel(ctx);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/auth/refresh')) {
          return jsonOnce({ code: 0, data: { accessToken: 'a2', refreshToken: 'r2' } });
        }
        return jsonOnce({ code: 0, data: null });
      }),
    );
    const tokenRefresh = await import('../src/net/token-refresh');
    const before = ch.posted.length;
    expect(await tokenRefresh.rotateRefreshToken()).toBe('rotated');
    const posted = ch.posted.slice(before) as Array<Record<string, unknown>>;
    expect(posted).toContainEqual({
      channel: 'ftl.session.sync',
      v: 1,
      type: 'tokens',
      userId: 'u1',
      accessToken: 'a2',
      refreshToken: 'r2',
    });
    expect(ctx.storage.loadSession()?.refreshToken).toBe('r2');
    expect(ctx.auth.refreshToken, '直接 rotateRefreshToken 不回填 store（分层纪律）').toBe('r1');
  });

  it('WS 10004 静默续期成功 ⇒ onTokensRenewed 调用且广播 tokens 消息', async () => {
    const ctx = await boot();
    const ch = lastChannel(ctx);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/auth/refresh')) {
          return jsonOnce({ code: 0, data: { accessToken: 'ws-a2', refreshToken: 'ws-r2' } });
        }
        return jsonOnce({ code: 0, data: null });
      }),
    );
    const sessionMod = await import('../src/net/session');
    const socket = new FakeSocket();
    let renewed = 0;
    const session = sessionMod.createGameSession({
      socketFactory: () => socket,
      currentVersion: () => 0,
      applySnapshot: () => {},
      applyEvent: () => {},
      onRoomMatched: () => {},
      onRoomState: () => {},
      onRefreshSnapshot: () => {},
      onReconnect: () => {},
      onNotice: () => {},
      onTokensRenewed: () => {
        renewed += 1;
      },
    });
    socket.emitConnect();
    const before = ch.posted.length;
    socket.push(serverMessage('system.error', { code: 10004, message: 'expired' }, 0));
    socket.emitDisconnect('io server disconnect');
    const p = session.client.pendingSilentRenewal;
    if (p) await p;
    await flushMicrotasks();
    expect(renewed).toBe(1);
    const posted = ch.posted.slice(before) as Array<Record<string, unknown>>;
    expect(posted).toContainEqual({
      channel: 'ftl.session.sync',
      v: 1,
      type: 'tokens',
      userId: 'u1',
      accessToken: 'ws-a2',
      refreshToken: 'ws-r2',
    });
    session.disconnect();
  });

  it('未登录页签 signIn 10005 失败 ⇒ 不清共享存储、不广播他页签会话', async () => {
    const ctx = await boot();
    const ch = lastChannel(ctx);
    // 模拟新开登录页签：未 hydrate（loggedIn=false，userId 默认 devUserId）但共享存储有 u1 会话
    ctx.auth.loggedIn = false;
    ctx.auth.userId = 'u_dev';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonOnce({ code: 10005, message: '签名无效', data: null }, 401)),
    );
    const before = ch.posted.length;
    expect(await ctx.auth.signIn('13800000000', 'pw')).toBe(false);
    expect(ctx.storage.loadSession()?.userId).toBe('u1');
    expect(
      (ch.posted.slice(before) as Array<Record<string, unknown>>).filter((m) => m.type === 'logout'),
    ).toHaveLength(0);
  });
});
