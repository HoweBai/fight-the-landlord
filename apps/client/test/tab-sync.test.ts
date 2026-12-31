/**
 * 跨页签会话同步通道（`net/tab-sync.ts`）单测。
 *
 * 覆盖：消息严格解析、能力判定（broadcast/storage/none 与降级）、broadcast 双端投递、
 * storage 事件回退（微任务合并重读、完整令牌对、损坏/清空 ⇒ onLogout、清理）、
 * 模块级全局活动控制器（start/stop/notify/重载单例）。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  TAB_SYNC_CHANNEL,
  TAB_SYNC_VERSION,
  activeTabSyncMode,
  createTabSync,
  notifySessionLogout,
  notifySessionTokens,
  parseTabSyncMessage,
  startTabSync,
  stopTabSync,
  type TabSyncHandlers,
  type TabSyncWindow,
} from '../src/net/tab-sync';

afterEach(() => {
  stopTabSync();
  vi.restoreAllMocks();
});

interface FakeChannel {
  name: string;
  onmessage: ((ev: { data: unknown }) => void) | null;
  posted: unknown[];
  closed: boolean;
  postMessage(msg: unknown): void;
  close(): void;
}

function makeFakeBroadcastChannel() {
  const instances: FakeChannel[] = [];
  class FakeBC implements FakeChannel {
    name: string;
    onmessage: ((ev: { data: unknown }) => void) | null = null;
    posted: unknown[] = [];
    closed = false;
    constructor(name: string) {
      this.name = name;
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
  return { FakeBC: FakeBC as unknown as typeof BroadcastChannel, instances };
}

interface FakeWindow {
  win: TabSyncWindow;
  listeners: Set<(ev: { key?: string | null }) => void>;
  added: number;
  removed: number;
  dispatch(key: string | null): void;
}

function makeFakeWindow(options: { BC?: typeof BroadcastChannel } = {}): FakeWindow {
  const listeners = new Set<(ev: { key?: string | null }) => void>();
  const fake: FakeWindow = {
    win: {
      BroadcastChannel: options.BC,
      addEventListener: ((type: string, cb: (ev: { key?: string | null }) => void) => {
        if (type !== 'storage') return;
        listeners.add(cb);
        fake.added += 1;
      }) as unknown as Window['addEventListener'],
      removeEventListener: ((type: string, cb: (ev: { key?: string | null }) => void) => {
        if (type !== 'storage') return;
        if (listeners.delete(cb)) fake.removed += 1;
      }) as unknown as Window['removeEventListener'],
    },
    listeners,
    added: 0,
    removed: 0,
    dispatch(key: string | null): void {
      for (const cb of [...listeners]) cb({ key });
    },
  };
  return fake;
}

const baseHandlers = (over: Partial<TabSyncHandlers> = {}): TabSyncHandlers => ({
  readSession: () => null,
  onTokens: () => {},
  onLogout: () => {},
  watchedKeys: ['ftl.accessToken', 'ftl.refreshToken', 'ftl.userId'],
  ...over,
});

const flushMicrotasks = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
};

describe('parseTabSyncMessage：严格消息校验', () => {
  it('合法 tokens（含 refreshToken 为空串）与 logout', () => {
    expect(
      parseTabSyncMessage({
        channel: TAB_SYNC_CHANNEL,
        v: TAB_SYNC_VERSION,
        type: 'tokens',
        userId: 'u1',
        accessToken: 'a2',
        refreshToken: 'r2',
      }),
    ).toEqual({ type: 'tokens', userId: 'u1', accessToken: 'a2', refreshToken: 'r2' });
    expect(
      parseTabSyncMessage({
        channel: TAB_SYNC_CHANNEL,
        v: TAB_SYNC_VERSION,
        type: 'tokens',
        userId: 'u1',
        accessToken: 'a2',
        refreshToken: '',
      }),
    ).toEqual({ type: 'tokens', userId: 'u1', accessToken: 'a2', refreshToken: '' });
    expect(
      parseTabSyncMessage({ channel: TAB_SYNC_CHANNEL, v: TAB_SYNC_VERSION, type: 'logout' }),
    ).toEqual({ type: 'logout' });
  });

  it('非法消息一律返回 null（未知字段/缺字段/类型错误均不抛）', () => {
    const bad: unknown[] = [
      null,
      undefined,
      'x',
      1,
      [],
      {},
      { channel: 'other', v: 1, type: 'logout' },
      { channel: TAB_SYNC_CHANNEL, v: 2, type: 'logout' },
      { channel: TAB_SYNC_CHANNEL, v: 1, type: 'unknown' },
      { channel: TAB_SYNC_CHANNEL, v: 1, type: 'tokens' },
      { channel: TAB_SYNC_CHANNEL, v: 1, type: 'tokens', userId: '', accessToken: 'a', refreshToken: 'r' },
      { channel: TAB_SYNC_CHANNEL, v: 1, type: 'tokens', userId: 1, accessToken: 'a', refreshToken: 'r' },
      { channel: TAB_SYNC_CHANNEL, v: 1, type: 'tokens', userId: 'u', accessToken: '', refreshToken: 'r' },
      { channel: TAB_SYNC_CHANNEL, v: 1, type: 'tokens', userId: 'u', accessToken: 'a' },
      { channel: TAB_SYNC_CHANNEL, v: 1, type: 'tokens', userId: 'u', accessToken: 'a', refreshToken: 3 },
      { channel: TAB_SYNC_CHANNEL, v: 1, type: 'tokens', userId: 'u', accessToken: 'a', refreshToken: null },
    ];
    for (const raw of bad) expect(parseTabSyncMessage(raw), JSON.stringify(raw)).toBeNull();
  });

  it('logout 携带额外字段不抛（返回规范化 logout）', () => {
    expect(
      parseTabSyncMessage({
        channel: TAB_SYNC_CHANNEL,
        v: TAB_SYNC_VERSION,
        type: 'logout',
        extra: 'ignored',
      }),
    ).toEqual({ type: 'logout' });
  });
});

describe('createTabSync：能力判定与降级', () => {
  it('browser + BroadcastChannel ⇒ broadcast', () => {
    const { FakeBC } = makeFakeBroadcastChannel();
    const fakeWin = makeFakeWindow({ BC: FakeBC });
    const c = createTabSync(
      baseHandlers({ platform: () => 'browser', win: fakeWin.win }),
    );
    expect(c.mode).toBe('broadcast');
    c.close();
  });

  it('browser 无 BC + add/removeEventListener ⇒ storage', () => {
    const fakeWin = makeFakeWindow();
    const c = createTabSync(baseHandlers({ platform: () => 'browser', win: fakeWin.win }));
    expect(c.mode).toBe('storage');
    expect(fakeWin.added).toBe(1);
    c.close();
    expect(fakeWin.removed).toBe(1);
  });

  it('mp-weixin / app（即使有 BC）⇒ none；win:null ⇒ none；platform 抛错 ⇒ none', () => {
    const { FakeBC, instances } = makeFakeBroadcastChannel();
    for (const platform of ['mp-weixin', 'app']) {
      const fakeWin = makeFakeWindow({ BC: FakeBC });
      const c = createTabSync(baseHandlers({ platform: () => platform, win: fakeWin.win }));
      expect(c.mode, platform).toBe('none');
      expect(fakeWin.added).toBe(0);
      c.close();
    }
    expect(instances).toHaveLength(0);
    const noneWin = createTabSync(baseHandlers({ platform: () => 'browser', win: null }));
    expect(noneWin.mode).toBe('none');
    noneWin.close();
    const throwing = createTabSync(
      baseHandlers({
        platform: () => {
          throw new Error('unknown platform');
        },
        win: makeFakeWindow().win,
      }),
    );
    expect(throwing.mode).toBe('none');
    throwing.close();
  });

  it('BC 构造抛错 ⇒ 回落 storage', () => {
    const BadBC = function BadBC() {
      throw new Error('no bc');
    } as unknown as typeof BroadcastChannel;
    const fakeWin = makeFakeWindow({ BC: BadBC });
    const c = createTabSync(baseHandlers({ platform: () => 'browser', win: fakeWin.win }));
    expect(c.mode).toBe('storage');
    c.close();
  });
});

describe('broadcast 模式：双端投递与鲁棒性', () => {
  it('A.broadcastTokens 到达 B.onTokens（完整令牌对）；A.broadcastLogout 到达 B.onLogout；B 不回发', () => {
    const { FakeBC, instances } = makeFakeBroadcastChannel();
    const winA = makeFakeWindow({ BC: FakeBC });
    const tokenEvents: Array<{ userId: string; accessToken: string; refreshToken: string }> = [];
    const logoutEvents: number[] = [];
    const a = createTabSync(baseHandlers({ platform: () => 'browser', win: winA.win }));
    const b = createTabSync(
      baseHandlers({
        platform: () => 'browser',
        win: winA.win,
        onTokens: (s) => tokenEvents.push(s),
        onLogout: () => logoutEvents.push(1),
      }),
    );
    const channelA = instances[0]!;
    const channelB = instances[1]!;

    a.broadcastTokens({ userId: 'u1', accessToken: 'a2', refreshToken: 'r2' });
    expect(tokenEvents).toEqual([{ userId: 'u1', accessToken: 'a2', refreshToken: 'r2' }]);
    expect(channelB.posted).toHaveLength(0); // 接收端不回发

    a.broadcastLogout();
    expect(logoutEvents).toHaveLength(1);
    expect(channelB.posted).toHaveLength(0);

    // 非法消息被忽略
    tokenEvents.length = 0;
    logoutEvents.length = 0;
    channelA.onmessage?.({ data: { channel: TAB_SYNC_CHANNEL, v: 1, type: 'tokens', userId: 'u1' } });
    channelA.onmessage?.({ data: 'bad' });
    expect(tokenEvents).toEqual([]);
    expect(logoutEvents).toEqual([]);

    // 空 userId/accessToken 不发送
    channelA.posted.length = 0;
    a.broadcastTokens({ userId: '', accessToken: 'a', refreshToken: 'r' });
    a.broadcastTokens({ userId: 'u', accessToken: '', refreshToken: 'r' });
    expect(channelA.posted).toHaveLength(0);

    a.close();
    a.close(); // 幂等
    expect(channelA.closed).toBe(true);
    b.close();
  });

  it('postMessage 抛错不外泄；回调抛错不外泄；close 后不投递', () => {
    const { FakeBC, instances } = makeFakeBroadcastChannel();
    const win = makeFakeWindow({ BC: FakeBC });
    const received: unknown[] = [];
    const a = createTabSync(baseHandlers({ platform: () => 'browser', win: win.win }));
    const b = createTabSync(
      baseHandlers({
        platform: () => 'browser',
        win: win.win,
        onTokens: (s) => {
          received.push(s);
          throw new Error('handler boom');
        },
      }),
    );
    const chA = instances[0]!;
    const chB = instances[1]!;
    // 回调抛错不影响 postMessage 调用方
    expect(() =>
      a.broadcastTokens({ userId: 'u1', accessToken: 'a2', refreshToken: 'r2' }),
    ).not.toThrow();
    expect(received).toHaveLength(1);

    chA.postMessage = () => {
      throw new Error('channel boom');
    };
    expect(() => a.broadcastTokens({ userId: 'u1', accessToken: 'a3', refreshToken: 'r3' })).not.toThrow();
    expect(() => a.broadcastLogout()).not.toThrow();

    a.close();
    const before = received.length;
    chB.postMessage({ channel: TAB_SYNC_CHANNEL, v: 1, type: 'logout' });
    expect(received.length).toBe(before);
    b.close();
  });
});

describe('storage 模式：回退监听', () => {
  it('派发 storage 事件 ⇒ 微任务合并重读并 onTokens 完整令牌对（含 refreshToken）', async () => {
    const fakeWin = makeFakeWindow();
    let reads = 0;
    let current: { userId: string; accessToken: string; refreshToken: string } | null = {
      userId: 'u1',
      accessToken: 'a2',
      refreshToken: 'r2',
    };
    const tokens: Array<{ userId: string; accessToken: string; refreshToken: string }> = [];
    const c = createTabSync(
      baseHandlers({
        platform: () => 'browser',
        win: fakeWin.win,
        readSession: () => {
          reads += 1;
          return current;
        },
        onTokens: (s) => tokens.push(s),
      }),
    );
    expect(c.mode).toBe('storage');

    // 同一轮多个事件只触发一次重读
    fakeWin.dispatch('ftl.accessToken');
    fakeWin.dispatch('ftl.refreshToken');
    expect(reads).toBe(0);
    await flushMicrotasks();
    expect(reads).toBe(1);
    expect(tokens).toEqual([{ userId: 'u1', accessToken: 'a2', refreshToken: 'r2' }]);

    // 非 watched key 忽略；key=null 触发读取
    fakeWin.dispatch('ftl.phone');
    await flushMicrotasks();
    expect(reads).toBe(1);
    fakeWin.dispatch(null);
    await flushMicrotasks();
    expect(reads).toBe(2);

    // refreshToken 非字符串 ⇒ 归一空串
    current = { userId: 'u1', accessToken: 'a3', refreshToken: 9 as unknown as string };
    fakeWin.dispatch('ftl.accessToken');
    await flushMicrotasks();
    expect(tokens.at(-1)).toEqual({ userId: 'u1', accessToken: 'a3', refreshToken: '' });
    c.close();
  });

  it('readSession 为 null/抛错/半截 ⇒ onLogout 且不抛；close 后不再触发', async () => {
    const fakeWin = makeFakeWindow();
    let mode: 'null' | 'throw' | 'half' | 'ok' = 'null';
    let logouts = 0;
    let reads = 0;
    const c = createTabSync(
      baseHandlers({
        platform: () => 'browser',
        win: fakeWin.win,
        readSession: () => {
          reads += 1;
          if (mode === 'throw') throw new Error('parse failed');
          if (mode === 'half') return { userId: '', accessToken: 'a', refreshToken: 'r' };
          if (mode === 'ok') return { userId: 'u1', accessToken: 'a', refreshToken: 'r' };
          return null;
        },
        onLogout: () => {
          logouts += 1;
        },
      }),
    );

    for (const m of ['null', 'throw', 'half'] as const) {
      mode = m;
      fakeWin.dispatch('ftl.accessToken');
      await flushMicrotasks();
    }
    expect(logouts).toBe(3);

    c.close();
    expect(fakeWin.removed).toBe(1);
    const readsBefore = reads;
    mode = 'ok';
    fakeWin.dispatch('ftl.accessToken');
    await flushMicrotasks();
    expect(reads).toBe(readsBefore);
    c.close();
  });

  it('storage 模式下 broadcastTokens/broadcastLogout 无副作用', () => {
    const fakeWin = makeFakeWindow();
    const c = createTabSync(baseHandlers({ platform: () => 'browser', win: fakeWin.win }));
    expect(() => c.broadcastTokens({ userId: 'u1', accessToken: 'a', refreshToken: 'r' })).not.toThrow();
    expect(() => c.broadcastLogout()).not.toThrow();
    c.close();
  });
});

describe('模块级活动控制器：start/stop/notify/全局槽', () => {
  it('未启动时 mode=none 且 notify no-op', () => {
    expect(activeTabSyncMode()).toBe('none');
    expect(() => notifySessionTokens({ userId: 'u1', accessToken: 'a', refreshToken: 'r' })).not.toThrow();
    expect(() => notifySessionLogout()).not.toThrow();
  });

  it('start 后 notify 转发；重复 start 关闭旧控制器；stop 后恢复 none/no-op', () => {
    const { FakeBC, instances } = makeFakeBroadcastChannel();
    const win = makeFakeWindow({ BC: FakeBC });
    startTabSync(baseHandlers({ platform: () => 'browser', win: win.win }));
    expect(activeTabSyncMode()).toBe('broadcast');
    const first = instances[0]!;
    notifySessionTokens({ userId: 'u1', accessToken: 'a2', refreshToken: 'r2' });
    expect(first.posted).toEqual([
      {
        channel: TAB_SYNC_CHANNEL,
        v: TAB_SYNC_VERSION,
        type: 'tokens',
        userId: 'u1',
        accessToken: 'a2',
        refreshToken: 'r2',
      },
    ]);
    notifySessionTokens({ userId: '', accessToken: 'a', refreshToken: 'r' });
    expect(first.posted).toHaveLength(1);
    notifySessionLogout();
    expect(first.posted.at(-1)).toEqual({
      channel: TAB_SYNC_CHANNEL,
      v: TAB_SYNC_VERSION,
      type: 'logout',
    });

    // 重复 start（模拟模块重载）关闭旧控制器
    startTabSync(baseHandlers({ platform: () => 'browser', win: win.win }));
    expect(first.closed).toBe(true);
    expect(instances).toHaveLength(2);
    expect(instances[1]!.closed).toBe(false);

    stopTabSync();
    expect(instances[1]!.closed).toBe(true);
    expect(activeTabSyncMode()).toBe('none');
    stopTabSync(); // 幂等
  });

  it('start 注入 win:null ⇒ none 且 notify no-op', () => {
    startTabSync(baseHandlers({ platform: () => 'browser', win: null }));
    expect(activeTabSyncMode()).toBe('none');
    expect(() => notifySessionTokens({ userId: 'u1', accessToken: 'a', refreshToken: 'r' })).not.toThrow();
    expect(() => notifySessionLogout()).not.toThrow();
  });
});
