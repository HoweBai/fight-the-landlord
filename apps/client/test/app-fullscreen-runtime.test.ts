/**
 * App 真全屏（composables/appFullscreen.ts）运行时行为单测：
 * 原生桥 `plus.android.invoke` 是 mock 的 —— 证明的是「调用序列/回退分支/容错」，
 * 系统栏是否真的隐藏由真机验收（本机无 Android 设备）。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  applyAndroidImmersive,
  enterAppFullscreen,
  isAndroidFullscreen,
} from '../src/composables/appFullscreen';

interface InvokeCall {
  obj: unknown;
  name: string;
  arg: unknown;
}

function installAndroid(
  handler: (call: InvokeCall) => unknown,
  options: { isFullscreen?: boolean; osName?: string } = {},
): InvokeCall[] {
  const calls: InvokeCall[] = [];
  const invoke = vi.fn((obj: unknown, name: string, arg?: unknown) => {
    const call = { obj, name, arg };
    calls.push(call);
    return handler(call);
  });
  (globalThis as { plus?: unknown }).plus = {
    navigator: {
      setFullscreen: vi.fn(),
      isFullscreen: () => options.isFullscreen ?? true,
    },
    os: { name: options.osName ?? 'Android' },
    android: {
      runtimeMainActivity: () => MAIN,
      invoke,
    },
  };
  return calls;
}

const MAIN = { id: 'main' };
const WINDOW = { id: 'window' };
const CONTROLLER = { id: 'controller' };
const DECOR = { id: 'decor' };

afterEach(() => {
  delete (globalThis as { plus?: unknown }).plus;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('isAndroidFullscreen', () => {
  it('Android + isFullscreen()===true ⇒ true（info.osName 或 plus.os.name 均可）', () => {
    installAndroid(() => null, { osName: 'Android' });
    expect(isAndroidFullscreen({ osName: 'android' })).toBe(true);
    expect(isAndroidFullscreen()).toBe(true);
  });

  it('iOS / 非 Android ⇒ false；false / 缺失 / 抛错 ⇒ false', () => {
    installAndroid(() => null, { osName: 'iOS' });
    expect(isAndroidFullscreen({ osName: 'ios' })).toBe(false);
    installAndroid(() => null, { osName: 'Android', isFullscreen: false });
    expect(isAndroidFullscreen({ osName: 'android' })).toBe(false);
    (globalThis as { plus?: unknown }).plus = { navigator: {} };
    expect(isAndroidFullscreen({ osName: 'android' })).toBe(false);
    (globalThis as { plus?: unknown }).plus = {
      navigator: {
        isFullscreen: () => {
          throw new Error('boom');
        },
      },
      os: { name: 'Android' },
    };
    expect(isAndroidFullscreen({ osName: 'android' })).toBe(false);
  });
});

describe('applyAndroidImmersive', () => {
  it('API 30+：setDecorFitsSystemWindows(false) + 先 behavior(2) 后 hide(3)，不走旧 flags', () => {
    const calls = installAndroid(({ name }) => {
      if (name === 'getWindow') return WINDOW;
      if (name === 'getInsetsController') return CONTROLLER;
      return null;
    });
    applyAndroidImmersive();
    expect(calls.map((c) => callLabel(c))).toEqual([
      `main.getWindow`,
      `window.setDecorFitsSystemWindows(false)`,
      `window.getInsetsController`,
      `controller.setSystemBarsBehavior(2)`,
      `controller.hide(3)`,
    ]);
  });

  it('API < 30：getInsetsController 抛错 ⇒ 回退 getDecorView + setSystemUiVisibility(0x1706)', () => {
    const calls = installAndroid(({ name }) => {
      if (name === 'getWindow') return WINDOW;
      if (name === 'setDecorFitsSystemWindows') throw new Error('no method');
      if (name === 'getInsetsController') throw new Error('no method');
      if (name === 'getDecorView') return DECOR;
      return null;
    });
    expect(() => applyAndroidImmersive()).not.toThrow();
    expect(calls.some((c) => c.name === 'setSystemUiVisibility' && c.arg === 0x1706)).toBe(true);
  });

  it('hide 抛错 ⇒ 仍回退旧 flags', () => {
    const calls = installAndroid(({ name }) => {
      if (name === 'getWindow') return WINDOW;
      if (name === 'getInsetsController') return CONTROLLER;
      if (name === 'hide') throw new Error('hide failed');
      if (name === 'getDecorView') return DECOR;
      return null;
    });
    expect(() => applyAndroidImmersive()).not.toThrow();
    expect(calls.some((c) => c.name === 'setSystemUiVisibility' && c.arg === 0x1706)).toBe(true);
  });

  it('缺 plus / android / main / window / invoke 或 invoke 抛错 ⇒ 不抛错', () => {
    expect(() => applyAndroidImmersive()).not.toThrow();
    (globalThis as { plus?: unknown }).plus = {};
    expect(() => applyAndroidImmersive()).not.toThrow();
    (globalThis as { plus?: unknown }).plus = { android: {} };
    expect(() => applyAndroidImmersive()).not.toThrow();
    (globalThis as { plus?: unknown }).plus = {
      android: { runtimeMainActivity: () => MAIN, invoke: () => null },
    };
    expect(() => applyAndroidImmersive()).not.toThrow();
    (globalThis as { plus?: unknown }).plus = {
      android: {
        runtimeMainActivity: () => MAIN,
        invoke: () => {
          throw new Error('bridge down');
        },
      },
    };
    expect(() => applyAndroidImmersive()).not.toThrow();
  });
});

describe('enterAppFullscreen', () => {
  it('立即 setFullscreen(true) + 原生加固；120/600ms 复设；重复调用先清旧定时器', () => {
    vi.useFakeTimers();
    let immersiveCalls = 0;
    const plusStub = {
      navigator: { setFullscreen: vi.fn() },
      os: { name: 'Android' },
      android: {
        runtimeMainActivity: () => MAIN,
        invoke: (_obj: unknown, name: string) => {
          if (name === 'getWindow') {
            immersiveCalls += 1;
            return WINDOW;
          }
          if (name === 'getInsetsController') return CONTROLLER;
          return null;
        },
      },
    };
    (globalThis as { plus?: unknown }).plus = plusStub;

    enterAppFullscreen();
    expect(plusStub.navigator.setFullscreen).toHaveBeenCalledWith(true);
    expect(immersiveCalls).toBe(1);

    vi.advanceTimersByTime(119);
    expect(immersiveCalls).toBe(1);
    vi.advanceTimersByTime(1);
    expect(immersiveCalls).toBe(2);
    vi.advanceTimersByTime(480);
    expect(immersiveCalls).toBe(3);

    // 再调一次：旧定时器被清掉，不会叠加
    enterAppFullscreen();
    expect(immersiveCalls).toBe(4);
    vi.advanceTimersByTime(600);
    expect(immersiveCalls).toBe(6);
  });

  it('无 plus（H5）⇒ 不抛错', () => {
    expect(() => enterAppFullscreen()).not.toThrow();
    vi.useFakeTimers();
    vi.advanceTimersByTime(600);
    expect(true).toBe(true);
  });
});

function callLabel(c: InvokeCall): string {
  const owner =
    c.obj === MAIN ? 'main' : c.obj === WINDOW ? 'window' : c.obj === CONTROLLER ? 'controller' : 'other';
  return c.arg === undefined ? `${owner}.${c.name}` : `${owner}.${c.name}(${String(c.arg)})`;
}
