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
import { FakeSocket } from './helpers/fake-socket';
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
