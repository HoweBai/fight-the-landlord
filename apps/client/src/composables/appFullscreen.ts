/**
 * App 真全屏（2026-12-24）。
 *
 * `plus.navigator.setFullscreen(true)` 只隐藏状态栏内容，不回收状态栏/导航栏高度
 * （Android 15+ edge-to-edge 下仍留顶部空白条）。本模块：
 *  - `enterAppFullscreen()`：onLaunch/onShow 入口，setFullscreen + Android 原生加固 + 延迟复设；
 *  - `applyAndroidImmersive()`：API 30+ 用 WindowInsetsController 隐藏状态栏与导航栏
 *    （边缘滑动临时呼出）；API <30 回退旧 immersive flags；
 *  - `isAndroidFullscreen()`：供 `readViewport` 判断「Android + 全屏态」⇒ top/bottom inset 置 0。
 *
 * 所有原生调用失败都吞掉 —— 全屏失败不得阻断启动；非 App / iOS 平台返回无副作用。
 * H5 打包不会调用 `enterAppFullscreen()`（App.vue 用 `#ifdef APP-PLUS` 包裹调用），
 * 模块本身只读 `plus` 全局且全守卫，保留在包里也不影响 H5。
 */
export interface FullscreenPlatformInfo {
  /** uni.getSystemInfoSync().osName（'android' / 'ios'）。 */
  osName?: string;
}

interface PlusNavigatorLike {
  setFullscreen?: (fullscreen: boolean) => void;
  isFullscreen?: () => boolean;
}

interface PlusAndroidLike {
  runtimeMainActivity?: () => unknown;
  invoke?: (obj: unknown, name: string, arg?: unknown) => unknown;
}

interface PlusLike {
  navigator?: PlusNavigatorLike;
  android?: PlusAndroidLike;
  os?: { name?: string };
}

declare const plus: PlusLike | undefined;

function getPlus(): PlusLike | undefined {
  if (typeof plus !== 'undefined') return plus;
  return (globalThis as { plus?: PlusLike }).plus;
}

/** 启动后延迟复设档位（部分 ROM 在窗口焦点变化后会重置系统栏）。 */
const REAPPLY_DELAYS_MS = [120, 600] as const;
let reapplyTimers: ReturnType<typeof setTimeout>[] = [];

function clearReapplyTimers(): void {
  for (const timer of reapplyTimers) clearTimeout(timer);
  reapplyTimers = [];
}

/** Android 平台判定：优先宿主 info.osName，其次 plus.os.name。 */
export function isAndroidPlatform(osName?: string): boolean {
  const raw = osName ?? getPlus()?.os?.name;
  return String(raw ?? '').toLowerCase() === 'android';
}

/**
 * 当前是否处于 Android 全屏态（setFullscreen(true) 且平台为 Android）。
 *
 * ⚠️ 仅限 Android：iOS 的 setFullscreen(true) 也会让 isFullscreen() 为 true，但 iOS 的
 * 底部 home indicator / 顶部安全区仍需保留 ⇒ 非 Android 一律返回 false（行为不变）。
 * 无 plus / 缺失 / 抛错同样返回 false。
 */
export function isAndroidFullscreen(info?: FullscreenPlatformInfo): boolean {
  try {
    const api = getPlus();
    if (api?.navigator?.isFullscreen?.() !== true) return false;
    return isAndroidPlatform(info?.osName);
  } catch {
    return false;
  }
}

/**
 * Android 原生全屏加固。任何一步失败都吞掉（不得阻断启动）；
 * API 30+ 路径失败（getInsetsController 缺失 / 抛错 / hide 抛错）回退旧 flags。
 */
export function applyAndroidImmersive(api: PlusLike | undefined = getPlus()): void {
  try {
    const android = api?.android;
    if (!android) return;
    const main = android.runtimeMainActivity?.();
    if (!main) return;
    const invoke = android.invoke;
    if (typeof invoke !== 'function') return;
    const window = invoke(main, 'getWindow');
    if (!window) return;

    // API 30+：decor 不再为系统栏留位 + WindowInsetsController 隐藏状态栏/导航栏。
    try {
      invoke(window, 'setDecorFitsSystemWindows', false);
    } catch {
      // API < 30 无此方法 —— 继续尝试 getInsetsController（同样会失败并回退旧 flags）
    }
    let controller: unknown = null;
    try {
      controller = invoke(window, 'getInsetsController');
    } catch {
      controller = null;
    }
    if (controller) {
      try {
        // 先设行为再隐藏：避免部分 ROM 在 hide 后立即重置行为。
        // WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE = 2
        invoke(controller, 'setSystemBarsBehavior', 2);
        // WindowInsets.Type.statusBars()=1 | navigationBars()=2
        invoke(controller, 'hide', 3);
        return;
      } catch {
        // 回退旧 flags
      }
    }

    const decor = invoke(window, 'getDecorView');
    if (decor) {
      // LAYOUT_STABLE|LAYOUT_HIDE_NAVIGATION|LAYOUT_FULLSCREEN|
      // HIDE_NAVIGATION|FULLSCREEN|IMMERSIVE_STICKY = 0x1706
      invoke(decor, 'setSystemUiVisibility', 0x1706);
    }
  } catch {
    // 全屏失败不得阻断启动
  }
}

/** onLaunch/onShow 入口：setFullscreen + 原生加固 + 延迟复设（重复调用先清旧定时器）。 */
export function enterAppFullscreen(): void {
  try {
    getPlus()?.navigator?.setFullscreen?.(true);
  } catch {
    // 全屏失败不得阻断启动
  }
  applyAndroidImmersive();
  clearReapplyTimers();
  for (const delay of REAPPLY_DELAYS_MS) {
    try {
      reapplyTimers.push(setTimeout(() => applyAndroidImmersive(), delay));
    } catch {
      // 定时器不可用时不重试
    }
  }
}
