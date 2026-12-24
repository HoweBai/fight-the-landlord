# App 真全屏（Android edge-to-edge + 隐藏系统栏 + 全屏态零 inset）设计

状态：已确认（2026-12-24，用户指令「做真全屏，修改后重新打包并推测试服」）
> 取代 `2026-11-13-mahjong-ting-position-fullscreen-design.md` 中「只隐藏状态栏图标、不承诺导航条」的全屏部分；
> 听牌位置部分不受影响。

## 0. 背景

0.1.16/116 APK 真机截图（2400×1080）：顶部约 104px（≈38dp，状态栏高度）仍是空白条且无状态栏图标，
底部是独立白色系统导航条。根因：

1. `apps/client/src/manifest.json` 的 `app-plus.fullscreen: true` 不是 uni-app 官方键；HBuilderX 只是原样拷到
   产物 `www/manifest.json` 的根级 / `plus.fullscreen`，不驱动 Android 窗口布局。
2. 产物 `www/manifest.json` 只有 HBuilderX 自动生成的
   `plus.statusbar = { background: "#1565c0", immersed: "supportedDevice", style: "dark" }`，
   **没有** `app-plus.distribute.android.immersed: "edgeToEdge"`；Android 15+（targetSdk ≥35）下仍是旧的
   非 edge-to-edge 窗口，系统栏占位由宿主持有。
3. `App.vue` 的 `plus.navigator.setFullscreen(true)` 只隐藏状态栏**内容**（图标消失），不回收状态栏高度
   （DCloud 官方答复）；也不会隐藏 Android 导航栏。
4. `LandscapeStage` 的 `readViewport()` 会把 `safeArea.top` / `plus.navigator.getSafeAreaInsets().top`
   作为 `insets.top` 传给 `.stage` 的 `paddingTop`；即使窗口已全屏，旧读数仍会留出顶部空白。

## 0.1 决策表

| # | 决策 | 说明 |
|---|---|---|
| D1 | manifest `app-plus.distribute.android.immersed: "edgeToEdge"` | HBuilderX 4.87+ 官方 Android 15/16 edge-to-edge 配置；本机 5.39。保留 `app-plus.fullscreen` 兼容现状与既有测试 |
| D2 | `App.vue` 在 `onLaunch`/`onShow` 保留 `setFullscreen(true)`，并追加 Android 原生全屏 | API 30+：`Window.setDecorFitsSystemWindows(false)` + `getInsetsController().hide(3)`（statusBars=1 \| navigationBars=2）+ `setSystemBarsBehavior(2)`（边缘滑动临时呼出）；API <30 回退 `setSystemUiVisibility` 旧 flags（LAYOUT_STABLE/LAYOUT_HIDE_NAVIGATION/LAYOUT_FULLSCREEN/HIDE_NAVIGATION/FULLSCREEN/IMMERSIVE_STICKY）；`plus.android` 守卫 + try/catch，失败不阻断启动 |
| D3 | `readViewport()` 在 `plus.navigator.isFullscreen() === true` 时把 `insets.top` 与 `insets.bottom` 置 0 | 保留 left/right（横屏刘海/挖孔在侧边）；`isFullscreen` 缺失/抛错/返回非 true 时行为逐字不变 |
| D4 | `scripts/deploy/pack-apk.sh` 产物闸追加断言 `app-service.js` 含 `getInsetsController` | 防原生全屏代码没进包 |
| D5 | APK 版本 `0.1.17/117` | versionCode 递增（发新包红线） |
| D6 | 测试：`app-fullscreen.test.ts` 静态闸、`landscape-canvas.test.ts` manifest 断言、`viewport-insets.test.ts` 全屏零 inset 用例 | TDD 先红后绿 |

## 1. 范围

做：客户端 App 全屏（manifest / App.vue / useLandscapeCanvas / 测试 / pack-apk 产物闸 / 版本 bump / 重打 APK 上传测试服）。
不做：H5 行为、服务端/协议/admin、iOS 专项适配、替换系统手势导航（仅隐藏系统栏，边缘滑动可临时呼出）、广告 SDK 内部全屏策略。

## 2. 实现设计

### 2.1 manifest.json

`app-plus.distribute.android` 增加 `"immersed": "edgeToEdge"`；`versionName` → `0.1.17`、`versionCode` → `"117"`。

### 2.2 App.vue

```js
function applyAndroidImmersive() {
  const api = typeof plus !== 'undefined' ? plus : globalThis.plus;
  const android = api?.android;
  if (!android) return;
  const main = android.runtimeMainActivity?.();
  if (!main) return;
  const window = android.invoke(main, 'getWindow');
  if (!window) return;
  let controller = null;
  try {
    android.invoke(window, 'setDecorFitsSystemWindows', false);
    controller = android.invoke(window, 'getInsetsController');
  } catch (err) {
    controller = null;
  }
  if (controller) {
    try {
      android.invoke(controller, 'hide', 3); // statusBars | navigationBars
      android.invoke(controller, 'setSystemBarsBehavior', 2); // transient by swipe
      return;
    } catch (err) {
      // 回退旧 flags
    }
  }
  try {
    const decor = android.invoke(window, 'getDecorView');
    if (decor) {
      android.invoke(decor, 'setSystemUiVisibility',
        0x100 | 0x200 | 0x400 | 0x2 | 0x4 | 0x1000);
    }
  } catch (err) {
    // 全屏失败不得阻断启动
  }
}
```

`enterFullscreen()` 内 `setFullscreen(true)` 后调用 `applyAndroidImmersive()`；仍只在 `#ifdef APP-PLUS` 内。

### 2.3 readViewport

新增 `isAppFullscreen()`：读 `globalThis.plus?.navigator?.isFullscreen?.()`，任何异常/缺失返回 false。
`readViewport()` 正常合并 `base` 与 `plusInsets` 后，若 `isAppFullscreen()` 为 true 则 `top = 0`、`bottom = 0`；
`left/right` 保持合并值。

### 2.4 pack-apk.sh 产物闸

现有 `setFullscreen` 闸之后追加：
```bash
HITS_INSETS="$(unzip -p ... app-service.js | grep -c "getInsetsController" || true)"
if [ "${HITS_INSETS:-0}" -lt 1 ]; then
  printf '❌ [pack-apk] 产物 app-service.js 未包含 getInsetsController —— 原生真全屏没进包，拒绝继续\n' >&2
  exit 1
fi
```

## 3. 测试判据

- `app-fullscreen.test.ts`：App.vue 源码含 `getInsetsController`、`setDecorFitsSystemWindows`、
  `setSystemBarsBehavior`、`setSystemUiVisibility`、`runtimeMainActivity`；既有 `#ifdef APP-PLUS` /
  `setFullscreen?.(true)` / onLaunch/onShow 接线断言保留。
- `landscape-canvas.test.ts`：`app-plus.distribute.android.immersed === 'edgeToEdge'`。
- `viewport-insets.test.ts`：
  - plus 提供 `isFullscreen: () => true` ⇒ `top/bottom` 为 0，`left/right` 保持；
  - `isFullscreen` 返回 false / 缺失 / 抛错 ⇒ 与既有合并结果逐字一致（防回归，含 H5 无 plus）。

## 4. 风险与边界

- HBuilderX 云打包侧是否消费 `distribute.android.immersed` 只能在打包产物/真机验证；`app-service.js` 的
  `getInsetsController` 闸只证明 JS 原生全屏代码进包，不证明系统栏真的隐藏。真机验收：顶部无空白条、
  底部导航条隐藏（边缘滑动临时呼出）、从激励视频/后台返回后仍全屏。
- `plus.android.invoke` 在部分 ROM 可能抛错 ⇒ try/catch 保持旧行为（至少 `setFullscreen` 仍执行）。
- `isFullscreen()` 仅表示 `setFullscreen` 状态；若 ROM 拒绝隐藏导航栏而 `isFullscreen()` 为 true，
  bottom 置 0 可能让内容贴到系统导航条下——真机走查确认；不承诺所有 ROM。
- 既有 manifest 测试对 `app-plus.fullscreen` 的断言保留，避免无关回归。

## 5. 涉及文件

- `apps/client/src/manifest.json`
- `apps/client/src/App.vue`
- `apps/client/src/composables/useLandscapeCanvas.ts`
- `apps/client/test/app-fullscreen.test.ts`
- `apps/client/test/landscape-canvas.test.ts`
- `apps/client/test/viewport-insets.test.ts`
- `scripts/deploy/pack-apk.sh`

## 6. 代码审查记录（独立 reviewer，2026-12-24）

结论：Critical 0 / Important 5 / Minor 5；处置如下：

- Important①：`isAndroidFullscreen()` 加 Android 平台限定（`info.osName` → `plus.os.name`），iOS 不再清零
  top/bottom；`viewport-insets.test.ts` 补 iOS 用例与 right 非零断言。
- Important②：原生全屏逻辑抽到 `apps/client/src/composables/appFullscreen.ts`；`setDecorFitsSystemWindows`
  与 `getInsetsController` 拆分独立 try；先 `setSystemBarsBehavior(2)` 再 `hide(3)`；hide 抛错仍回退旧
  flags（0x1706）；全分支运行时单测 `app-fullscreen-runtime.test.ts`。
- Important③：`pack-apk.sh` 产物闸改为循环断言 `getInsetsController` /
  `setDecorFitsSystemWindows` / `setSystemUiVisibility` 三个符号；提示语不再声称 edgeToEdge 已验
  （真机验收项）。版本号断言留手工打包复核。
- Important④：新增 `app-fullscreen-runtime.test.ts` 运行时覆盖原生桥各分支；`app-fullscreen.test.ts`
  改为断言 `#ifdef APP-PLUS` 块内调用 `enterAppFullscreen()` + 模块内符号。
- Important⑤：`setFullscreen(true)` 在 App onLaunch 同步执行、页面 mount 时 `isAndroidFullscreen()`
  已为 true；`onShow` 已有 `uni.onAppShow(ingest)` 重读；120/600ms 延迟复设只加固原生系统栏。
  真机验收覆盖「从广告/后台返回仍全屏」。
- Minor：① `right` 非零与 iOS 用例已补；② 版本号由打包后产物复核（0.1.17/117）；③ 延迟复设
  `enterAppFullscreen()` 重复调用先清旧定时器；④ 静态正则改为块提取；⑤ 未提交 `AGENTS.md` 行尾差异。
