# App 真全屏 实现计划

对应 spec：`docs/superpowers/specs/2026-12-24-app-true-fullscreen-design.md`

## Global Constraints

- 只改客户端全屏相关文件与 `pack-apk.sh`；不碰其他会话在途文件（`admin/app.js`、`package.json`、`scripts/admin-*` 等）。
- 提交信息末尾 `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。
- 全屏失败不得阻断启动（try/catch / 守卫）；H5 构建 `#ifdef APP-PLUS` 整块剥除。
- 不新增依赖；不写协议/服务端改动。

## Task 1：manifest edgeToEdge + 版本 0.1.17/117（TDD）

- Files：`apps/client/src/manifest.json`、`apps/client/test/landscape-canvas.test.ts`
- 步骤：
  1. 在 `landscape-canvas.test.ts` 的 manifest 用例中补 `distribute.android.immersed === 'edgeToEdge'` 断言；
  2. 跑该用例确认红；
  3. 修改 `manifest.json`：`app-plus.distribute.android.immersed = "edgeToEdge"`，`versionName = "0.1.17"`，`versionCode = "117"`；
  4. 跑绿；提交。

## Task 2：App.vue Android 原生真全屏（TDD）

- Files：`apps/client/src/App.vue`、`apps/client/test/app-fullscreen.test.ts`
- 步骤：
  1. `app-fullscreen.test.ts` 补静态闸：`getInsetsController`、`setDecorFitsSystemWindows`、`setSystemBarsBehavior`、`setSystemUiVisibility`、`runtimeMainActivity`；
  2. 跑红；
  3. `App.vue` 新增 `applyAndroidImmersive()`（spec §2.2），`enterFullscreen()` 内调用；
  4. 跑绿；提交。

## Task 3：全屏态零 inset（TDD）

- Files：`apps/client/src/composables/useLandscapeCanvas.ts`、`apps/client/test/viewport-insets.test.ts`
- 步骤：
  1. `viewport-insets.test.ts` 新增用例：
     - `isFullscreen: () => true` ⇒ `top/bottom=0`，`left/right` 保持；
     - `isFullscreen` 缺失/false/抛错 ⇒ 既有合并结果不变；
  2. 跑红；
  3. `useLandscapeCanvas.ts` 增加 `isAppFullscreen()` 并在 `readViewport()` 读全屏态时把 top/bottom 置 0；
  4. 跑绿；提交。

## Task 4：pack-apk 产物闸 + 全量验证

- Files：`scripts/deploy/pack-apk.sh`
- 步骤：
  1. 追加 `getInsetsController` 产物闸；
  2. 跑 `corepack pnpm -C apps/client test`、`corepack pnpm -C apps/client run lint`；
  3. 独立代码审查（reviewer 审 diff），修 Critical/Important；
  4. 全量验证复跑；提交。

## Task 5：重打 APK + 推测试服

1. 确认 `apps/client` 工作树干净（仅本片提交；其他会话改动不触及客户端构建）；
2. `HX_CLI="D:/softwares/HBuilderX/cli.exe" bash scripts/deploy/pack-apk.sh ssh.yobeeo.com`；
3. 产物校验：端点、版本 `0.1.17/117`、`setFullscreen`/`getInsetsController`；
4. `bash scripts/deploy/preview.sh download` 上传；公网钉 IP 回读 sha256 逐字节一致。

## 审查处置记录（2026-12-24）

- 独立 reviewer：Critical 0 / Important 5 / Minor 5；全部处置（详见 spec §6）。
- 实现落点新增 `apps/client/src/composables/appFullscreen.ts` 与
  `apps/client/test/app-fullscreen-runtime.test.ts`（原生桥分支运行时单测）。
- 验证：`apps/client` 定向 4 文件 70 passed；source-boundary/ui-tokens/animations 73 passed；
  `vue-tsc` exit 0；全量 `test` 仅基线 `app-endpoint.test.ts` + 并发负载下 `mahjong-tile-assets.test.ts`
  超时（单独重跑 3 passed）。

## 落地记录（2026-12-24）

- 提交：`8e53c51`（spec/plan）、`91ce0fa`（实现 + 测试 + pack-apk 闸）。
- 打包：`HX_CLI=D:/softwares/HBuilderX/cli.exe bash scripts/deploy/pack-apk.sh ssh.yobeeo.com` → exit 0；
  `deploy/download/ubigame.apk`，20,503,652 bytes，sha256 `139105555485d3b92ca4dc1d00252617508116c3deb33a14055bd3c45dbbccf0`，
  版本 `0.1.17/117`；产物含 `getInsetsController` / `setDecorFitsSystemWindows` / `setSystemUiVisibility`。
- 测试服：`bash scripts/deploy/preview.sh download` 上传成功；钉 IP 回读 `/download/ubigame.apk` HTTP 200、
  sha256 与本地逐字节一致。
- H5：`corepack pnpm -C apps/client build:h5` → Build complete（在本机验证 H5 构建未受 import 影响；
  未部署 H5）。
- 已知：GitHub Release `apk-latest` 未更新（环境无 `gh`）；测试服为预览通道，正式 `deploy-dev.sh`
  重建镜像会覆盖回旧资产。真机待验：顶部无空白条、底部导航栏隐藏、边缘滑动可临时呼出、广告/后台返回仍全屏。
