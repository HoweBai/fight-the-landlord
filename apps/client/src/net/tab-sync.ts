/**
 * 跨页签会话同步通道（S1：多页签令牌轮换 / 登出 / 会话状态一致性）。
 *
 * 只承载客户端**内部**消息（不进服务端协议）：
 *  - `tokens`：登录 / 刷新 / WS 静默续期写 storage 成功后广播完整 `(accessToken, refreshToken)`；
 *  - `logout`：本页签会话结束（登出 / 被踢 / 本地清场）后通知同源其他页签静默清场。
 *
 * 平台能力（按调用时判定，App / 小程序无多页签语义 ⇒ `none` 降级、不抛错）：
 *  - H5 且 `window.BroadcastChannel` 可用 ⇒ `broadcast` 模式（结构化消息 + 即时通知；
 *    构造抛错回落 storage）；
 *  - 否则 `window` 有 `storage` 事件监听 ⇒ `storage` 模式（写 localStorage 触发其他页签
 *    `storage` 事件；事件经 `queueMicrotask` 合并重读一次完整快照，避免非原子多键写入期间
 *    读到半截快照）；
 *  - 否则 `none`（广播 / 监听全 no-op）。
 *
 * 测试环境注意：vitest jsdom 下 `window === globalThis` 且 Node 全局 `BroadcastChannel`
 * 存在，`test/setup.ts` 加载时会删除该全局使既有测试落 `storage` 默认模式；多页签集成测试
 * 在 import 前用 `vi.stubGlobal('BroadcastChannel', FakeBC)` 安装假通道。
 *
 * 全局活动控制器挂 `globalThis[Symbol.for('ftl.tab-sync.active')]`：模块重新加载（测试
 * `vi.resetModules()`）后仍只有一份活动监听器（`startTabSync` 先关旧的；`stopTabSync`
 * 任何实例调用都作用于同一活动控制器）。
 *
 * 依赖纪律：本模块只 import `./mp-transport`（`detectPlatform`）；不 import storage / auth /
 * store（快照读取与接收回调由调用方注入，避免环依赖与 net→store 分层破坏）。
 */
import { detectPlatform, type PlatformKind } from './mp-transport';

export const TAB_SYNC_CHANNEL = 'ftl.session.sync';
export const TAB_SYNC_VERSION = 1;

export type TabSyncMode = 'broadcast' | 'storage' | 'none';

export interface TabSessionSnapshot {
  userId: string;
  accessToken: string;
  refreshToken: string;
}

export type TabSyncMessage =
  | { type: 'tokens'; userId: string; accessToken: string; refreshToken: string }
  | { type: 'logout' };

export interface TabSyncWindow {
  BroadcastChannel?: typeof BroadcastChannel;
  addEventListener?: Window['addEventListener'];
  removeEventListener?: Window['removeEventListener'];
}

export interface TabSyncHandlers {
  readSession: () => TabSessionSnapshot | null;
  onTokens: (session: TabSessionSnapshot) => void;
  onLogout: () => void;
  watchedKeys: readonly string[];
  /** 测试可注入平台判定（缺省 `detectPlatform`；抛错 ⇒ `none`）。 */
  platform?: () => string;
  /** 测试可注入 window 能力（缺省全局 `window`；显式 `null` ⇒ 无 window ⇒ `none`）。 */
  win?: TabSyncWindow | null;
}

export interface TabSyncController {
  readonly mode: TabSyncMode;
  broadcastTokens(session: TabSessionSnapshot): void;
  broadcastLogout(): void;
  close(): void;
}

/** 严格解析跨页签内部消息（非对象/错 channel/v/type/字段类型错误一律 null）。 */
export function parseTabSyncMessage(data: unknown): TabSyncMessage | null {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
  const m = data as Record<string, unknown>;
  if (m.channel !== TAB_SYNC_CHANNEL || m.v !== TAB_SYNC_VERSION) return null;
  if (m.type === 'logout') return { type: 'logout' };
  if (m.type === 'tokens') {
    if (typeof m.userId !== 'string' || m.userId === '') return null;
    if (typeof m.accessToken !== 'string' || m.accessToken === '') return null;
    if (typeof m.refreshToken !== 'string') return null;
    return {
      type: 'tokens',
      userId: m.userId,
      accessToken: m.accessToken,
      refreshToken: m.refreshToken,
    };
  }
  return null;
}

function defaultPlatform(): string {
  try {
    return detectPlatform();
  } catch {
    return 'unknown';
  }
}

function resolveWindow(handlers: TabSyncHandlers): TabSyncWindow | undefined {
  if (handlers.win === null) return undefined;
  if (handlers.win !== undefined) return handlers.win;
  return typeof window !== 'undefined' ? (window as unknown as TabSyncWindow) : undefined;
}

function enqueueMicrotask(fn: () => void): void {
  if (typeof queueMicrotask === 'function') {
    queueMicrotask(fn);
    return;
  }
  void Promise.resolve().then(fn);
}

function normalizeSnapshot(raw: TabSessionSnapshot | null | undefined): TabSessionSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.userId !== 'string' || raw.userId === '') return null;
  if (typeof raw.accessToken !== 'string' || raw.accessToken === '') return null;
  return {
    userId: raw.userId,
    accessToken: raw.accessToken,
    refreshToken: typeof raw.refreshToken === 'string' ? raw.refreshToken : '',
  };
}

export function createTabSync(handlers: TabSyncHandlers): TabSyncController {
  let closed = false;
  const platform = (handlers.platform ?? defaultPlatform) as () => string | PlatformKind;
  let platformKind: string;
  try {
    platformKind = platform();
  } catch {
    platformKind = 'unknown';
  }
  const win = platformKind === 'browser' ? resolveWindow(handlers) : undefined;

  if (!win) {
    return {
      mode: 'none',
      broadcastTokens: () => {},
      broadcastLogout: () => {},
      close: () => {},
    };
  }

  // ① BroadcastChannel 优先
  if (typeof win.BroadcastChannel === 'function') {
    try {
      const channel = new win.BroadcastChannel(TAB_SYNC_CHANNEL);
      const dispatch = (data: unknown): void => {
        if (closed) return;
        const msg = parseTabSyncMessage(data);
        if (!msg) return;
        try {
          if (msg.type === 'tokens') {
            handlers.onTokens({
              userId: msg.userId,
              accessToken: msg.accessToken,
              refreshToken: msg.refreshToken,
            });
          } else {
            handlers.onLogout();
          }
        } catch {
          // 接收回调异常不得打断通道
        }
      };
      channel.onmessage = (ev: { data?: unknown }) => dispatch(ev?.data);
      return {
        mode: 'broadcast',
        broadcastTokens(session) {
          if (closed) return;
          const snap = normalizeSnapshot(session);
          if (!snap) return;
          try {
            channel.postMessage({
              channel: TAB_SYNC_CHANNEL,
              v: TAB_SYNC_VERSION,
              type: 'tokens',
              userId: snap.userId,
              accessToken: snap.accessToken,
              refreshToken: snap.refreshToken,
            });
          } catch {
            // 通道不可用不外泄
          }
        },
        broadcastLogout() {
          if (closed) return;
          try {
            channel.postMessage({ channel: TAB_SYNC_CHANNEL, v: TAB_SYNC_VERSION, type: 'logout' });
          } catch {
            // 同上
          }
        },
        close() {
          if (closed) return;
          closed = true;
          try {
            channel.onmessage = null;
            channel.close();
          } catch {
            // 忽略关闭异常
          }
        },
      };
    } catch {
      // 构造失败 ⇒ 回落 storage 回退
    }
  }

  // ② storage 事件回退（H5 旧浏览器 / 无 BC）
  if (
    typeof win.addEventListener === 'function' &&
    typeof win.removeEventListener === 'function'
  ) {
    const watched = new Set(handlers.watchedKeys);
    let pending = false;
    const run = (): void => {
      pending = false;
      if (closed) return;
      let snapshot: TabSessionSnapshot | null = null;
      try {
        snapshot = normalizeSnapshot(handlers.readSession());
      } catch {
        snapshot = null;
      }
      try {
        if (snapshot) handlers.onTokens(snapshot);
        else handlers.onLogout();
      } catch {
        // 回调异常不得打断监听
      }
    };
    const listener = (ev: { key?: string | null }): void => {
      if (closed) return;
      const key = ev?.key;
      if (key !== null && key !== undefined && !watched.has(key)) return;
      if (pending) return;
      pending = true;
      enqueueMicrotask(run);
    };
    try {
      win.addEventListener('storage', listener as never);
    } catch {
      // 宿主 addEventListener 存在但抛错：降级为 none，不阻断登录/启动
      closed = true;
      return {
        mode: 'none',
        broadcastTokens: () => {},
        broadcastLogout: () => {},
        close: () => {},
      };
    }
    return {
      mode: 'storage',
      broadcastTokens: () => {},
      broadcastLogout: () => {},
      close() {
        if (closed) return;
        closed = true;
        pending = false;
        try {
          win.removeEventListener?.('storage', listener as never);
        } catch {
          // 忽略
        }
      },
    };
  }

  return {
    mode: 'none',
    broadcastTokens: () => {},
    broadcastLogout: () => {},
    close: () => {},
  };
}

// ---------------------------------------------------------------------------
// 全局活动控制器（跨模块实例共享槽位）
// ---------------------------------------------------------------------------

const ACTIVE_SLOT = Symbol.for('ftl.tab-sync.active');
type SlotGlobal = Record<symbol, TabSyncController | null | undefined>;

function readActive(): TabSyncController | null {
  const slot = (globalThis as unknown as SlotGlobal)[ACTIVE_SLOT];
  return slot ?? null;
}

function writeActive(controller: TabSyncController | null): void {
  (globalThis as unknown as SlotGlobal)[ACTIVE_SLOT] = controller;
}

export function startTabSync(handlers: TabSyncHandlers): TabSyncController {
  stopTabSync();
  const controller = createTabSync(handlers);
  writeActive(controller);
  return controller;
}

export function stopTabSync(): void {
  const current = readActive();
  writeActive(null);
  if (!current) return;
  try {
    current.close();
  } catch {
    // 关闭异常不影响清理槽位
  }
}

export function activeTabSyncMode(): TabSyncMode {
  try {
    return readActive()?.mode ?? 'none';
  } catch {
    return 'none';
  }
}

export function notifySessionTokens(session: TabSessionSnapshot): void {
  const controller = readActive();
  if (!controller) return;
  const snap = normalizeSnapshot(session);
  if (!snap) return;
  try {
    controller.broadcastTokens(snap);
  } catch {
    // 广播失败不影响登录/刷新主流程
  }
}

export function notifySessionLogout(): void {
  const controller = readActive();
  if (!controller) return;
  try {
    controller.broadcastLogout();
  } catch {
    // 同上
  }
}
