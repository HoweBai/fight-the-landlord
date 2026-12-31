/**
 * 会话与权限实时失效闭环（第五批 Task 8）：客户端被踢清会话 / 文案 / 不重连。
 *
 * 覆盖：
 *  - `createGameSession`：带 `reason` 的 `system.error` 调 `onSessionKicked` 一次并 return，
 *    不产生普通 notice / onReconnect；无 `reason` 保持旧路径（不调 onSessionKicked）。
 *  - 集成 `useGameSession` + Pinia auth/game store + FakeSocket：被踢后清本地会话、
 *    清 storage、WS destroy、回登录页、按 reason 选文案；被踢后无新增 fetch/connect/reconnect；
 *    销毁后迟到 disconnect/connect/connect_error 无状态变化/无请求。
 *  - 源码闸：`socket.ts#handleSocketDisconnect` 与 `connect`/`connect_error` 回调块首行
 *    destroyed 守卫（用成对花括号限定块，避免同文件其它 destroyed 串造成假判别）。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { ErrCode } from '@fight-the-landlord/protocol';
import { createGameSession, type GameSession, type SessionNotice } from '../src/net/session';
import type { ReconnectReason } from '../src/net/socket';
import type { SocketFactory } from '../src/net/transport';
import { clientConfig } from '../src/config';
import { loadSession, saveSession } from '../src/net/storage';
import { useAuthStore } from '../src/stores/auth';
import { useGameStore } from '../src/stores/game';
import {
  currentSession,
  startGameSession,
  stopGameSession,
} from '../src/composables/useGameSession';
import { FakeSocket, serverMessage } from './helpers/fake-socket';
import { installUniStub } from './helpers/uni-stub';

// ---------------------------------------------------------------- 1. createGameSession

let socket: FakeSocket;
let session: GameSession;
let kicked: Array<{ code: number; reason: 'revoked' | 'banned' | 'logout'; message?: string }>;
let notices: SessionNotice[];
let reasons: ReconnectReason[];

function boot(): void {
  socket = new FakeSocket();
  kicked = [];
  notices = [];
  reasons = [];
  session = createGameSession({
    socketFactory: () => socket,
    currentVersion: () => 0,
    applySnapshot: () => {},
    applyEvent: () => {},
    onRoomMatched: () => {},
    onRoomState: () => {},
    onRefreshSnapshot: () => {},
    onReconnect: (reason) => reasons.push(reason),
    onNotice: (notice) => notices.push(notice),
    onSessionKicked: (payload) => kicked.push(payload),
  });
  socket.emitConnect();
}

describe('createGameSession：system.error 带 reason 触发 onSessionKicked', () => {
  beforeEach(() => boot());
  afterEach(() => session.disconnect());

  it("reason='revoked' + 10004 ⇒ onSessionKicked 调一次，不产生普通 notice/onReconnect", () => {
    socket.push(
      serverMessage(
        'system.error',
        { code: ErrCode.TOKEN_EXPIRED, message: '登录状态已失效，请重新登录', reason: 'revoked' },
        0,
      ),
    );

    expect(kicked).toEqual([
      { code: ErrCode.TOKEN_EXPIRED, reason: 'revoked', message: '登录状态已失效，请重新登录' },
    ]);
    expect(notices).toEqual([]);
    expect(reasons).toEqual([]);
  });

  it("reason='banned' + 11003 ⇒ onSessionKicked 调一次，不产生普通 notice/onReconnect", () => {
    socket.push(
      serverMessage(
        'system.error',
        { code: ErrCode.USER_BANNED, message: '用户已被封禁', reason: 'banned' },
        0,
      ),
    );

    expect(kicked).toEqual([
      { code: ErrCode.USER_BANNED, reason: 'banned', message: '用户已被封禁' },
    ]);
    expect(notices).toEqual([]);
    expect(reasons).toEqual([]);
  });

  it('无 reason 的 10004/11003 不调 onSessionKicked（旧路径保持不变）', () => {
    socket.push(
      serverMessage('system.error', { code: ErrCode.TOKEN_EXPIRED, message: 'expired' }, 0),
    );
    socket.push(
      serverMessage('system.error', { code: ErrCode.USER_BANNED, message: 'banned' }, 0),
    );

    expect(kicked).toEqual([]);
  });

  it("reason='logout' + 10004 ⇒ onSessionKicked 调一次，不产生普通 notice/onReconnect", () => {
    socket.push(
      serverMessage(
        'system.error',
        { code: ErrCode.TOKEN_EXPIRED, message: '已退出登录', reason: 'logout' },
        0,
      ),
    );

    expect(kicked).toEqual([
      { code: ErrCode.TOKEN_EXPIRED, reason: 'logout', message: '已退出登录' },
    ]);
    expect(notices).toEqual([]);
    expect(reasons).toEqual([]);
  });
});

// ---------------------------------------------------------------- 2. useGameSession 集成

const BASE_SESSION = {
  accessToken: 'a1',
  refreshToken: 'r1',
  userId: 'u1',
  phone: '13800000000',
  nickname: '阿豆',
};

interface Integrated {
  socket: FakeSocket;
  auth: ReturnType<typeof useAuthStore>;
  store: ReturnType<typeof useGameStore>;
  client: GameSession['client'];
  fetchMock: ReturnType<typeof vi.fn>;
  fetchBaseline: number;
  connectBaseline: number;
}

function bootIntegrated(): Integrated {
  setActivePinia(createPinia());
  localStorage.clear();
  clientConfig.token = '';
  installUniStub();
  vi.unstubAllGlobals();
  const fetchMock = vi.fn(async () => ({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ code: 0, data: {} }),
  }));
  vi.stubGlobal('fetch', fetchMock);

  saveSession(BASE_SESSION);
  const auth = useAuthStore();
  auth.hydrate();
  expect(auth.loggedIn).toBe(true);
  expect(auth.page).toBe('lobby');

  const sockets: FakeSocket[] = [];
  const factory: SocketFactory = () => {
    const s = new FakeSocket();
    sockets.push(s);
    return s;
  };
  startGameSession(factory);
  const socket = sockets[0]!;
  socket.emitConnect();
  const client = currentSession.value!.client;

  const store = useGameStore();
  store.setRoom('ROOM1', 0);
  store.setMatching(true);

  return {
    socket,
    auth,
    store,
    client,
    fetchMock,
    fetchBaseline: fetchMock.mock.calls.length,
    connectBaseline: socket.connectCalls,
  };
}

describe('useGameSession：被踢后清本地会话回登录页且不重连', () => {
  let ctx: Integrated;

  afterEach(() => {
    stopGameSession();
    vi.unstubAllGlobals();
  });

  it("reason='revoked' + 10004 ⇒ 清本地会话、销毁 WS、回登录页、文案为登录失效、无 refresh/重连", async () => {
    ctx = bootIntegrated();

    ctx.socket.push(
      serverMessage(
        'system.error',
        { code: ErrCode.TOKEN_EXPIRED, message: '登录状态已失效，请重新登录', reason: 'revoked' },
        0,
      ),
    );
    ctx.socket.emitDisconnect('io server disconnect');
    await Promise.resolve();
    await Promise.resolve();

    expect(ctx.auth.loggedIn).toBe(false);
    expect(ctx.auth.page).toBe('login');
    expect(ctx.auth.error).toBe('登录状态已失效，请重新登录');
    expect(loadSession()).toBeNull();
    expect(clientConfig.token).toBe('');
    expect(currentSession.value).toBeNull();
    expect(ctx.socket.disconnectCalls).toBeGreaterThanOrEqual(1);
    expect(ctx.store.roomCode).toBeNull();
    expect(ctx.store.matching).toBe(false);
    expect(ctx.fetchMock.mock.calls.length, '被踢后不得发 refresh 请求').toBe(ctx.fetchBaseline);
    expect(ctx.socket.connectCalls, '被踢后不得自动 reconnect').toBe(ctx.connectBaseline);
    expect(ctx.socket.emittedOf('game.reconnect')).toHaveLength(0);

    // 销毁后迟到事件：不改变连接相位、不发请求/重连
    const stateAfterKick = ctx.client.connectionState;
    ctx.socket.emitDisconnect('io server disconnect');
    ctx.socket.emitConnect();
    ctx.socket.emitConnectError(new Error('late connect_error'));
    await Promise.resolve();
    await Promise.resolve();

    expect(ctx.client.connectionState).toEqual(stateAfterKick);
    expect(ctx.fetchMock.mock.calls.length).toBe(ctx.fetchBaseline);
    expect(ctx.socket.connectCalls).toBe(ctx.connectBaseline);
    expect(ctx.socket.emittedOf('game.reconnect')).toHaveLength(0);
    expect(ctx.auth.loggedIn).toBe(false);
    expect(ctx.auth.page).toBe('login');
  });

  it("reason='banned' + 11003 ⇒ 清本地会话、回登录页、文案为封禁全串、无 refresh/重连", async () => {
    ctx = bootIntegrated();

    ctx.socket.push(
      serverMessage(
        'system.error',
        { code: ErrCode.USER_BANNED, message: '用户已被封禁', reason: 'banned' },
        0,
      ),
    );
    ctx.socket.emitDisconnect('io server disconnect');
    await Promise.resolve();
    await Promise.resolve();

    expect(ctx.auth.loggedIn).toBe(false);
    expect(ctx.auth.page).toBe('login');
    expect(ctx.auth.error).toBe('该账号已被封禁，如有异议请联系客服');
    expect(loadSession()).toBeNull();
    expect(clientConfig.token).toBe('');
    expect(currentSession.value).toBeNull();
    expect(ctx.socket.disconnectCalls).toBeGreaterThanOrEqual(1);
    expect(ctx.fetchMock.mock.calls.length).toBe(ctx.fetchBaseline);
    expect(ctx.socket.connectCalls).toBe(ctx.connectBaseline);
    expect(ctx.socket.emittedOf('game.reconnect')).toHaveLength(0);
  });

  it("reason='logout' ⇒ 静默清本地会话（error=''）、销毁 WS、回登录页，无 refresh/重连", async () => {
    ctx = bootIntegrated();

    ctx.socket.push(
      serverMessage(
        'system.error',
        { code: ErrCode.TOKEN_EXPIRED, message: '已退出登录', reason: 'logout' },
        0,
      ),
    );
    ctx.socket.emitDisconnect('io server disconnect');
    await Promise.resolve();
    await Promise.resolve();

    expect(ctx.auth.loggedIn).toBe(false);
    expect(ctx.auth.page).toBe('login');
    expect(ctx.auth.error).toBe('');
    expect(loadSession()).toBeNull();
    expect(clientConfig.token).toBe('');
    expect(currentSession.value).toBeNull();
    expect(ctx.socket.disconnectCalls).toBeGreaterThanOrEqual(1);
    expect(ctx.store.roomCode).toBeNull();
    expect(ctx.store.matching).toBe(false);
    expect(ctx.fetchMock.mock.calls.length).toBe(ctx.fetchBaseline);
    expect(ctx.socket.connectCalls).toBe(ctx.connectBaseline);
    expect(ctx.socket.emittedOf('game.reconnect')).toHaveLength(0);

    // 销毁后迟到事件无状态变化/请求
    const stateAfterKick = ctx.client.connectionState;
    ctx.socket.emitDisconnect('io server disconnect');
    ctx.socket.emitConnect();
    ctx.socket.emitConnectError(new Error('late connect_error'));
    await Promise.resolve();
    await Promise.resolve();
    expect(ctx.client.connectionState).toEqual(stateAfterKick);
    expect(ctx.fetchMock.mock.calls.length).toBe(ctx.fetchBaseline);
    expect(ctx.socket.connectCalls).toBe(ctx.connectBaseline);
    expect(ctx.auth.page).toBe('login');
    expect(ctx.auth.error).toBe('');
  });

  it('signOut 在途收到 logout 帧（竞态）：resolve 后 error 仍为空，不残留「登录状态已失效」、无 refresh/重连', async () => {
    ctx = bootIntegrated();
    let releaseLogout!: (value: unknown) => void;
    const logoutGate = new Promise((resolve) => {
      releaseLogout = resolve;
    });
    const fetchSpy = vi.fn(async (url: string) => {
      if (String(url).endsWith('/auth/logout')) return logoutGate;
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ code: 0, data: {} }),
      };
    });
    vi.stubGlobal('fetch', fetchSpy);

    const signingOut = ctx.auth.signOut();
    await Promise.resolve();
    ctx.socket.push(
      serverMessage(
        'system.error',
        { code: ErrCode.TOKEN_EXPIRED, message: '已退出登录', reason: 'logout' },
        0,
      ),
    );
    await Promise.resolve();
    await Promise.resolve();
    expect(ctx.auth.loggedIn).toBe(false);
    expect(ctx.auth.error).toBe('');

    releaseLogout({
      status: 200,
      text: async () => JSON.stringify({ code: 0, data: null }),
    });
    await signingOut;

    expect(ctx.auth.loggedIn).toBe(false);
    expect(ctx.auth.page).toBe('login');
    expect(ctx.auth.error).toBe('');
    expect(loadSession()).toBeNull();
    expect(currentSession.value).toBeNull();
    expect(ctx.socket.connectCalls).toBe(ctx.connectBaseline);
    expect(ctx.socket.emittedOf('game.reconnect')).toHaveLength(0);
    const urls = fetchSpy.mock.calls.map(([u]) => String(u));
    expect(urls.filter((u) => u.endsWith('/auth/logout'))).toHaveLength(1);
    expect(urls.some((u) => u.endsWith('/auth/refresh'))).toBe(false);
  });
});

// ---------------------------------------------------------------- 3. 源码闸

function blockAfter(src: string, marker: string): string {
  const start = src.indexOf(marker);
  if (start < 0) return '';
  const open = src.indexOf('{', start);
  if (open < 0) return '';
  let depth = 0;
  for (let i = open; i < src.length; i += 1) {
    const ch = src[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  return '';
}

function firstStatementIsDestroyedGuard(block: string): boolean {
  const open = block.indexOf('{');
  if (open < 0) return false;
  const body = block.slice(open + 1).trimStart();
  return body.startsWith('if (this.destroyed) return;');
}

describe('源码闸（作用于具体函数/回调块，避免同文件既有 destroyed 串假判别）', () => {
  const srcRoot = join(__dirname, '..', 'src');
  const socketSrc = readFileSync(join(srcRoot, 'net', 'socket.ts'), 'utf8');
  const sessionSrc = readFileSync(join(srcRoot, 'net', 'session.ts'), 'utf8');
  const useSrc = readFileSync(join(srcRoot, 'composables', 'useGameSession.ts'), 'utf8');

  it('socket.ts：handleSocketDisconnect / connect / connect_error 回调首行 destroyed 守卫', () => {
    const markers = [
      'private handleSocketDisconnect(',
      "this.socket.on('connect', () => {",
      "this.socket.on('connect_error', () => {",
    ];
    for (const marker of markers) {
      const block = blockAfter(socketSrc, marker);
      expect(block.length, `未找到块: ${marker}`).toBeGreaterThan(0);
      expect(firstStatementIsDestroyedGuard(block), `首行缺 destroyed 守卫: ${marker}`).toBe(true);
      // 负向自证：去掉守卫后判据必须能判红
      const broken = block.replace('if (this.destroyed) return;', '');
      expect(firstStatementIsDestroyedGuard(broken), `判据无判别力: ${marker}`).toBe(false);
    }
  });

  it('session.ts：含 reason 分支（三值）调用 onSessionKicked 后 return', () => {
    expect(sessionSrc).toContain('onSessionKicked?:');
    expect(sessionSrc).toMatch(
      /payload\.reason === 'revoked' \|\| payload\.reason === 'banned' \|\| payload\.reason === 'logout'/,
    );
    const idx = sessionSrc.indexOf('options.onSessionKicked?.(');
    expect(idx).toBeGreaterThanOrEqual(0);
    expect(sessionSrc.slice(idx, idx + 300)).toContain('return;');
  });

  it('useGameSession.ts：logout 静默清场；revoked/banned 仍按 reason 选 playerMessage 并调 auth.sessionEnded', () => {
    const hasLogoutBranch = (src: string) =>
      src.includes("reason === 'logout'") && src.includes("auth.sessionEnded('')");
    expect(hasLogoutBranch(useSrc)).toBe(true);
    expect(useSrc).toContain('reason === \'banned\' ? ErrCode.USER_BANNED : ErrCode.TOKEN_EXPIRED');
    expect(useSrc).toContain('playerMessage(');
    expect(useSrc).toContain('auth.sessionEnded(');
    // 负向自证：去掉 logout 分支后判据必须为假
    expect(hasLogoutBranch(useSrc.replace("reason === 'logout'", "reason === 'other'"))).toBe(false);
    expect(hasLogoutBranch(useSrc.replace("auth.sessionEnded('')", "auth.sessionEnded('x')"))).toBe(false);
  });
});
