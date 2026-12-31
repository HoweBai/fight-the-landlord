# 第九批（非增长）多页签一致性 / 机器人水位 / 维护闸 break-glass 实现计划（2027-01-01）

> 依据：`docs/superpowers/specs/2027-01-01-batch9-consistency-funding-breakglass-design.md`（已通过设计对抗审查并修订，`f1e93f2`）。
> 流程：每任务 TDD（写红测 → 跑红 → 最小实现 → 跑绿 → 单独 commit）；不夹带无关重构。
> 提交尾行按 CLAUDE.md：`Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。
> 环境：无 pnpm/Docker/Redis；用 `npm -C <pkg> test/lint`、`node scripts/...`；无 Docker 不跑真栈 conformance（slice-18/38/39 只做 tsc/单测）。⚠️ 测试环境（计划审查订正）：vitest jsdom 下 `global.window = global` 且 Node 全局 `BroadcastChannel` 存在（不 close 会阻止进程退出）；`test/setup.ts` 必须在加载时 `delete (globalThis as { BroadcastChannel?: unknown }).BroadcastChannel`，使既有测试落 `storage` 默认模式；多页签集成测试不得静态 import `src/**`，须 `vi.resetModules()` 后动态 import 并用 `vi.stubGlobal('BroadcastChannel', FakeBC)` 安装假通道。
> ⚠️ 关键测试纪律：`test/setup.ts` 在 T1 起加载时删除 Node 全局 `BroadcastChannel` 并在 `afterEach` 调 `stopTabSync()`；T3 起 `beforeEach` 调 `__setTabSyncInvalidRecheckMsForTest(0)`（覆盖值存 globalThis Symbol 槽，抗 `vi.resetModules()`）。多页签集成测试的 fake BC 必须在 import auth 之前 `vi.stubGlobal('BroadcastChannel', FakeBC)` 装入，用后 `vi.unstubAllGlobals()` + `stopTabSync()` + `vi.resetModules()` 清理；`installUniStub({platform:'app'|'mp-weixin'})` 后须 `installUniStub()` 恢复默认 `'web'`。

## Global Constraints

- 只改本任务需要的文件；不新增配置键、协议字段/错误码、DB 迁移、新 Redis 键/pub-sub 频道；admin 仅改 `admin/app.js` 两处机器人水位 CONFIG_NOTES 文案；conformance 仅同步 slice-18/38/39 水位断言/夹具/注释，不改被测实现；部署物料仅加 break-glass env 透传行。
- 不改服务端登出/踢线/`session:revoked` 载荷、`system.error{reason:'logout'}` 客户端分支、`logout` 帧、`loadSession` 空值判定、`clearSession` 的 `deviceId` 保留；不改 `system.error` 既有静默清场行为。
- S1 跨页签通道约定：
  - 新文件 `apps/client/src/net/tab-sync.ts`；依赖仅 `./mp-transport`（`detectPlatform`）；不 import storage/auth/store（`readSession`/回调注入）。
  - `TAB_SYNC_CHANNEL='ftl.session.sync'`、`TAB_SYNC_VERSION=1`；消息 `{channel,v,type:'tokens',userId,accessToken,refreshToken}` / `{channel,v,type:'logout'}`。
  - 能力判定：`platform()`（缺省 `detectPlatform`，try/catch 异常 ⇒ `'none'`）必须返回 `'browser'`；`win` 类型 `TabSyncWindow | null`，缺省 `typeof window !== 'undefined' ? window : undefined`（`win: null` 显式禁用）；`win.BroadcastChannel` 为函数 ⇒ 尝试 `new win.BroadcastChannel(TAB_SYNC_CHANNEL)`（抛错回落 storage）；否则 `win.addEventListener/removeEventListener` 为函数 ⇒ storage；否则 none。
  - storage 监听：`key === null || key === undefined || watchedKeys.includes(key)` 才处理；`queueMicrotask` 合并重读（`pending` 标志；无 queueMicrotask 时 `Promise.resolve().then`）；`readSession()` 抛错/null/缺非空 userId 或 accessToken ⇒ `onLogout()`；否则 `onTokens({userId, accessToken, refreshToken: typeof === 'string' ? : ''})`（**refreshToken 原样传，不归空串**）；close 置 disposed、清 pending、`removeEventListener`。
  - broadcast 收到消息 `parseTabSyncMessage` 严格校验后派发；回调异常吞掉；`broadcastTokens` 要求 userId/accessToken 非空字符串；`postMessage` 抛错吞掉；close 幂等。`parseTabSyncMessage` 的 tokens 要求 userId/accessToken 非空 string、refreshToken 为 string（**非串/缺失即返回 null，不归一**）。
  - 全局活动控制器槽：`globalThis[Symbol.for('ftl.tab-sync.active')]`；`startTabSync` 先 `stopTabSync()` 再建；`stopTabSync` 关当前并清槽（跨模块实例共享）；`activeTabSyncMode/notifySessionTokens/notifySessionLogout` 读全局槽，未启动/异常 no-op；`notifySessionTokens` 要求非空 userId/accessToken，refreshToken 归一字符串。
- S1 刷新窗口：`TAB_SYNC_INVALID_RECHECK_MS = 150`；`__setTabSyncInvalidRecheckMsForTest(ms)` 写 `globalThis[Symbol.for('ftl.tab-sync.invalidRecheckMs')]`（`ms>0` 取 `ms`，否则 0）；新增 `__getTabSyncInvalidRecheckMsForTest(): number` 返回 `readInvalidRecheckMs()`（未设槽回落 150）；`doRefresh` 确定拒绝分支：`adopt` 首查 → 若 `unchanged && activeTabSyncMode() !== 'none' && readInvalidRecheckMs() > 0` 才 `await sleep(ms)` 再查；`adopt` 规则：代数变/`loadSession()` null ⇒ `aborted`（不采纳）；`latest.userId !== stored.userId` 或 `!latest.accessToken` 或 `!latest.refreshToken` 或 `latest.refreshToken === submittedRefresh` ⇒ `unchanged`；否则 `clientConfig.token = latest.accessToken` ⇒ `adopted`（返回 `'rotated'`）。成功路径既有逻辑不变（代数变 ⇒ `'invalid'`；写 `clientConfig.token` + `saveSession` ⇒ `'rotated'`）。
- S1 auth store：
  - state 增 `silentEnded: false`；`hydrate`/`applySession`/`enterAsDevUser` 置 false。
  - 模块级 `startTabSync({ readSession: loadSession → {userId,accessToken,refreshToken} | null, onTokens: pinia 守卫 → useAuthStore().applyRemoteTokens, onLogout: pinia 守卫 → useAuthStore().handleRemoteLogout, watchedKeys: [STORAGE_KEYS.access, STORAGE_KEYS.refresh, STORAGE_KEYS.userId] })`。
  - `applyRemoteTokens(t)`：`!loggedIn || userId==='' || userId!==t.userId` ⇒ return；两 token 均同 ⇒ return；更新两 token + `clientConfig.token`。
  - `handleRemoteLogout()`：`ownsSession = loggedIn || (userId!=='' && stored && stored.userId===userId)`；不拥有 ⇒ return；`silentEnded=true; clearLocalSession('', {skipBroadcast:true})`。
  - `clearLocalSession(message?, options?)`：先算 `ownsSession`（同上）与 `silentEnded && message !== undefined && message !== ''` ⇒ 直接 return（不覆盖静默状态）；写 message（若有）；`message === ''` 置 `silentEnded=true`；`stopSessionHook?.()`；`if (ownsSession) clearSession()`；清 store/`clientConfig.token`/loggedIn/page（navigate login）；`if (ownsSession && !options?.skipBroadcast) notifySessionLogout()`。
  - `sessionEnded(message)`：`silentEnded && message !== ''` ⇒ return；否则 `clearLocalSession(message)`。
  - `renewHydratedSession`：await 前记 `const generation = sessionGeneration()`；await 后不等 ⇒ `return false`。
  - `signOut`：开头 `const generation = sessionGeneration(); const accountId = this.userId; this.silentEnded = true; this.error='';`（**开头即静默**：在途 `sessionEnded('登录状态已失效…')` 被忽略；失败时直接写 `this.error = '退出登录时网络异常，本地账号已退出'`，不走 clearLocalSession message）；`stored = loadSession()`；`sameUser = stored !== null && accountId !== '' && stored.userId === accountId`；sameUser 时同步 store 两 token + `clientConfig.token = stored.accessToken`；`accessToken/refreshToken` 取 sameUser ? stored : memory；`try { if (accessToken) { let res = await rest.logout(...); if (res.code !== 0 && generation === sessionGeneration()) { const latest = loadSession(); if (latest && accountId !== '' && latest.userId === accountId && latest.accessToken && latest.accessToken !== accessToken) { accessToken=latest.accessToken; refreshToken=latest.refreshToken; res = await rest.logout(...); } } failed = res.code !== 0; } } catch { failed=true; reportError('auth.signOut', error); }`；`if (generation !== sessionGeneration()) return;`；`if (failed && this.loggedIn) this.error='退出登录时网络异常，本地账号已退出';`；`this.clearLocalSession();`（`silentEnded` 已在开头置位）。
- S1 storage：`saveSession` 在 try 内六键写完后 `notifySessionTokens({userId: session.userId, accessToken: session.accessToken, refreshToken: session.refreshToken})`（import 自 `./tab-sync`，无环）。
- S1 socket：`attemptSilentRenewal` 在 `await rotateRefreshToken().catch(...)` 后、`switch` 前加 `if (this.destroyed) return;`。
- S2：`computeTop(gameType = DEFAULT_GAME_TYPE, variant?, baseScore?)`：**始终先** `const levels = await this.configCache.baseScoreLevels(gameType, variant)`；再 `multiplier = this.configCache.entryMultiplier(gameType, variant)`（顺序与 spec §3.2.1 统一）；`baseScore !== undefined`：`Number.isInteger(baseScore) && baseScore > 0` 否则抛 `robot water top underivable (baseScore=... is invalid; must be a positive integer)`，`topBase = baseScore`；否则 `topBase = max(levels)`；`top = topBase * multiplier`；`Number.isInteger(top) && top >= ROBOT_WATER_MIN_TOP` 否则抛 `... must be an integer ≥ 15`。
- S2 `ensureBots(botIds, gameType = DEFAULT_GAME_TYPE, variant?, playerCount?, baseScore?)`：空列表零调用；try 内先 `if (baseScore === undefined) throw new Error('robot water top underivable (ensureBots requires room baseScore)');` 再 `computeTop`；循环：`exists && balance > recallLine` ⇒ recall apply + `continue`；`exists && balance >= refillLine` ⇒ continue；否则 refill。catch 指标/ERROR/上抛不变。
- S2 `afterSettle(balances, gameType = DEFAULT_GAME_TYPE, variant?, playerCount?, baseScore?)`：`computeTop(gameType, variant, baseScore)`；其余不变。
- S2 `SettleRobotHook.afterSettle(balances, gameType, variant?, playerCount?, baseScore?)`；`SettleOutboxEntry` 增 `baseScore?: number`；`settleInner` 取 `const baseScore = room.baseScore;`，3 处 in-process `finalize` 传 `baseScore`，outbox 条目 JSON 写 `baseScore`；`finalize(args)` args 增 `baseScore?: number`，调 `robotHook.afterSettle(robotBalances, gameType, variant, playerCount, baseScore)`；`resendSettleOutboxEntry` 的 `finalize` 传 `baseScore: typeof entry.baseScore === 'number' ? entry.baseScore : undefined`。
- S2 `rooms.start.fillBots` 金币场 `ensureBots(botIds, gameType, variant, room.maxPlayers, room.baseScore)`。
- S3 `site-gate.service.ts`：保留 `MAINTENANCE_WARN_INTERVAL_MS = 5_000`；新增 `BREAK_GLASS_ENV='SITE_MAINTENANCE_FAIL_CLOSED'`、`parseBreakGlassEnv(raw): {enabled,invalid}`；`SiteGateService` 构造读 env 并 warn（invalid/enabled 二选一）；`lastBreakGlassWarnAt = -Infinity`；`maintenanceEnabled()`：snap null ⇒ `failClosed ? (限频 warn + true) : false`；snap 非 null ⇒ `snap['site.maintenanceEnabled']?.value === true`。
- 测试：先红后绿；不弱化既有断言；每个 commit 前跑定向测试 + 对应 lint；类型错误用 `as never` 等最小手段。

---

## Task 1：client 跨页签同步通道 `tab-sync.ts`

**Files**
- `apps/client/src/net/tab-sync.ts`（新）
- `apps/client/test/tab-sync.test.ts`（新）
- `apps/client/test/setup.ts`（加载时 `delete (globalThis as { BroadcastChannel?: unknown }).BroadcastChannel`；`afterEach(() => stopTabSync())`；import 自 `../src/net/tab-sync`）

**Steps（TDD）**
1. 红测 `tab-sync.test.ts`（新文件；jsdom 下 `window === globalThis`，setup 已删 Node BC，因此默认能力落 `storage`；需要 broadcast 时显式注入 fake `win`/`platform`）：
   - `parseTabSyncMessage`：合法 tokens（refreshToken `r2` 与 `''`）/logout；非法列表（null、字符串、数组、`{}`、错 channel、错 v=2、未知 type、tokens 缺/空/非串 userId、缺/空/非串 accessToken、**非串 refreshToken**、logout 额外字段不抛）；返回只含规范化字段（非串 refreshToken ⇒ **null**，不归一）。
   - 能力模式（`createTabSync(handlers)` 注入 `platform`/`win`）：browser + fake `win.BroadcastChannel` ⇒ `'broadcast'`；browser 无 BC + add/removeEventListener ⇒ `'storage'`；`platform:'mp-weixin'`/`'app'`（即使有 BC）⇒ `'none'`；`win: null` ⇒ `'none'`；`platform` 抛错 ⇒ `'none'`；BC 构造抛错 ⇒ 回落 `'storage'`。
   - broadcast 模式：假 BC 总线（实例集合，postMessage 投递给其他实例的 onmessage；sender 不收自己）创建 A/B 两个控制器；A.broadcastTokens 到达 B.onTokens（逐字段含 refreshToken）；A.broadcastLogout 到达 B.onLogout；非法消息被忽略；B 不回发；`postMessage` 抛错不外泄；`broadcastTokens` 空 userId/accessToken 不发；close 后不投递且 close 幂等。
   - storage 模式：fake win（`addEventListener/removeEventListener` 记录处理器）；派发 `{key:'ftl.accessToken'}` 且 `readSession` 返回 `{userId:'u1',accessToken:'a2',refreshToken:'r2'}` ⇒（等待微任务 `await Promise.resolve()` 两次 / `await new Promise((r) => setTimeout(r, 0))`）onTokens 收到完整对（refreshToken='r2'，**非空串**）；同 tick 连续派发多个 watched 事件只读一次（合并）；非 watched key 忽略；`{key:null}` 触发读取；`readSession` 返回 null/抛错/缺 userId/缺 accessToken ⇒ onLogout 且不抛；`readSession` 返回值 refreshToken 非字符串 ⇒ 归一 `''`；close 后 removeEventListener 调用、后续事件/微任务不触发；broadcastTokens/Logout 在 storage 模式无副作用。
   - 模块级：未启动 `activeTabSyncMode()==='none'`、notify no-op；用注入 fake win/platform 的 handlers `startTabSync` 后 mode 正确、notify 转发；重复 start 关闭旧控制器（旧 close 被调/旧处理器解绑）；`stopTabSync` 后 none/no-op；**模拟模块重载**：再次 start 关闭前一个活动控制器（共享 globalThis 槽），最终只剩一个 listener；可注入 `win:null` 的 `startTabSync` 验证 none 且 notify no-op。
2. 跑红：`npm -C apps/client test -- --run test/tab-sync.test.ts`。
3. 最小实现 `tab-sync.ts` 按 Global Constraints；`test/setup.ts` 增：加载时 `delete (globalThis as { BroadcastChannel?: unknown }).BroadcastChannel`（避免 Node BC 泄漏/阻止退出/既有测试落 broadcast）、`afterEach(() => stopTabSync())`（import 同文件；全局槽跨 resetModules 共享）。
4. 跑绿：`npm -C apps/client test -- --run test/tab-sync.test.ts test/storage.test.ts test/uni-api-access.test.ts test/source-boundary.test.ts`；`npm -C apps/client run lint`。
5. Commit：`feat(client): 新增跨页签会话同步通道（BC 优先/storage 回退/App 降级）`。

---

## Task 2：client 会话同步接线（auth/storage 广播与静默远端清场）

**Files**
- `apps/client/src/net/storage.ts`（saveSession 末尾 notify；注释）
- `apps/client/src/stores/auth.ts`（state `silentEnded`、模块级 `startTabSync`、`applyRemoteTokens`、`handleRemoteLogout`、`clearLocalSession`/`sessionEnded` 改造）
- `apps/client/test/multi-tab-session.test.ts`（新，本任务先覆盖令牌同步/登出同步/storage 回退/平台降级/归属与静默守卫；T3/T4 向同文件追加）
- `apps/client/test/rest-auth.test.ts`（幽灵会话用例 `saveSession` 后补 `const auth = useAuthStore(); auth.hydrate();`，其余断言不变；`/auth/logout` 兜底 mock 已返回 code 0）

**Steps（TDD）**
1. 红测 `multi-tab-session.test.ts`（**不得静态 import `src/**`**；每用例 `vi.resetModules()` 后动态 import 所需模块并复用同一组实例；假 BC 用 `vi.stubGlobal('BroadcastChannel', FakeBC)` 在 import 前装入，`FakeBC` 记录实例/posted 并提供 `deliver(data)` 调 onmessage；afterEach 需 `stopTabSync()` + `vi.unstubAllGlobals()` + `installUniStub()` 恢复默认 web + `localStorage.clear()`；Pinia `setActivePinia(createPinia())`）：
   - **令牌同步接收**：动态 import storage/auth/config；saveSession a1/r1 u1 + `hydrate()`；取 auth 的 tab-sync 实例（FakeBC 最新实例）`deliver({channel:'ftl.session.sync',v:1,type:'tokens',userId:'u1',accessToken:'a2',refreshToken:'r2'})` ⇒ `auth.accessToken==='a2'`、`auth.refreshToken==='r2'`、`clientConfig.token==='a2'`；无 fetch；同值消息 no-op；异 userId 忽略；`loggedIn=false` 忽略（不复活）；不改 userId/phone/nickname/mustChangePassword/page。
   - **令牌同步写出**：`signIn` 成功（stubGlobal fetch 返回 login 响应 `{code:0,data:{accessToken,refreshToken,user:{id,phone,nickname}}}`）⇒ FakeBC posted 含 `{channel:'ftl.session.sync',v:1,type:'tokens',userId,accessToken,refreshToken}`；sender 自身 store 正确（既有断言）。
   - **远端登出清场**：hydrate + `startGameSession(fakeSocketFactory)`（FakeSocket connected，roomCode/matching 设值）+ fetch spy；投递 `logout` 消息 ⇒ `loggedIn=false`、`page='login'`、`error===''`、`loadSession()===null`、`clientConfig.token===''`、`currentSession.value===null`、socket.destroyed、store.roomCode null/matching false；fetch 无新增、socket.connectCalls 不增、无 `game.reconnect`；重复投递幂等；FakeBC posted 中无新增 logout（不回播）；未登录且不拥有 storage 会话的页签投递 logout 后不改 store/不清 storage。
   - **本地清场广播/静默标记**：`signOut` 成功/失败后 FakeBC posted 恰 1 条 logout；`system.error{reason:'logout'}`/直接 `auth.sessionEnded('')` 静默清场后 error `''` 且 broadcast 1 条 logout；重复 clear 不再广播；静默清场后 `auth.sessionEnded('登录状态已失效，请重新登录')` 被忽略（error 仍 `''`）；普通 `auth.clearLocalSession()`（非静默）后 `auth.sessionEnded('x')` 仍能写 error；未登录页签（loggedIn false、storage 有他账号会话）调 `clearLocalSession()` / signIn 10005 失败不清共享 storage、不广播。
   - **storage 回退**：不 stub BC（setup 已删、默认 storage）；动态 import；hydrate u1/a1/r1；用 uni 存储 `saveSession(a2,r2,u1)` 后派发 `new StorageEvent('storage',{key:STORAGE_KEYS.access})`（`window.dispatchEvent`；jsdom 25 支持）并等微任务 ⇒ store/clientConfig 更新 a2/r2（refreshToken 不丢）；`clearSession()` 后派发 ⇒ 静默清场（WS 销毁、error `''`、无 fetch/connect）；旧格式三键会话（只写 access/refresh/userId）派发 ⇒ tokens 同步成功且 refreshToken 保留；缺 userId/半截存储派发 ⇒ 静默清场不抛；**跨账号**：A(u1) 已登录，写 u2 完整会话并派发 ⇒ A 不采纳（保持 u1 tokens）；半截写入（先只写 u2 access，补全其余键后派发）⇒ 合并重读最终 userId=u2，不采纳。
   - **App/mp 降级**：`installUniStub({platform:'app'})` 与 `'mp-weixin'` 分别 `resetModules` + 动态 import（不 stub BC 或 stub FakeBC 断言未被构造）⇒ `activeTabSyncMode()==='none'`；storage 事件不改 store；`signOut` 本地清干净且不抛错（按 uni-stub `requestResponder` 提供/不提供响应两态均可，断言不依赖 fetch；`stub.requestResponder = ...` 或让请求失败走 catch/10007，最终 `loadSession()===null`、`loggedIn===false`、`page==='login'`）。
2. 跑红：`npm -C apps/client test -- --run test/multi-tab-session.test.ts`。
3. 最小实现：
   - `net/storage.ts`：import `notifySessionTokens`；`saveSession` try 内末尾调用。
   - `stores/auth.ts`：按 Global Constraints 增 `silentEnded`、模块级 `startTabSync`、actions 与 `sessionEnded`/`clearLocalSession` 改造（本任务**不改** `signOut`；`clearLocalSession` 的 `silentEnded` 初始 false，只在 `message===''`/`handleRemoteLogout` 置 true；`STORAGE_KEYS` 加入 import）。`rest-auth.test.ts` 补 hydrate（见 Files）。
4. 跑绿：`npm -C apps/client test -- --run test/multi-tab-session.test.ts test/auth-flow.test.ts test/session-revocation.test.ts test/storage.test.ts test/rest-auth.test.ts test/account-security.test.ts test/auth-ui-wiring.test.ts test/base-score-selection.test.ts test/history-records.test.ts test/game-store-session-reset.test.ts test/page-stack.test.ts test/user-profile.test.ts`；`npm -C apps/client run lint`。
5. Commit：`feat(client): 多页签令牌/登出同步与静默远端清场`。

---

## Task 3：client 刷新一致性（采纳同源页签轮换结果）与并发守卫

**Files**
- `apps/client/src/net/token-refresh.ts`（adopt 逻辑、窗口常量/测试槽/`sleep`、import `activeTabSyncMode`）
- `apps/client/src/stores/auth.ts`（`renewHydratedSession` 代数守卫）
- `apps/client/src/net/socket.ts`（`attemptSilentRenewal` await 后 `if (this.destroyed) return;`）
- `apps/client/test/setup.ts`（`beforeEach(() => __setTabSyncInvalidRecheckMsForTest(0))`）
- `apps/client/test/multi-tab-session.test.ts`（追加刷新采纳/窗口/守卫/竞态用例）

**Steps（TDD）**
1. 红测（追加 `multi-tab-session.test.ts` 新 describe；沿用动态 import + fake BC + setup 清理纪律；需要过期 JWT 时复用 auth-flow 的 `Buffer.from(JSON.stringify({exp: now-10, sub:'u1'})).toString('base64url')` 构造）：
   - **刷新采纳（authedRequest）**：saveSession a1/r1 u1 + `hydrate` + fake BC/fetch mock：`/rooms` 第一次 10004、`/auth/refresh` 挂起；挂起期间写 storage a2/r2（`saveSession`）后 refresh 返回 `{code:10004}` ⇒ 仅 1 次 `/auth/refresh`、`clientConfig.token==='a2'`、store `accessToken==='a2'`/`refreshToken==='r2'`（tokenRotationHook 回填）、第二次 `/rooms` 带 `Bearer a2` 返回 0、`auth.error===''`、storage 仍 a2/r2。
   - **直接 rotateRefreshToken**：同场景返回 `'rotated'`；不写 storage；**不**断言 store 已同步（分层）；`renewHydratedSession` 采纳：**必须用已过期 JWT**（`clientConfig.token = expiredJwt` + `saveSession({accessToken: expiredJwt, refreshToken:'r1',...})` + `hydrate()`，确保 `ensureFreshAccessToken` 不短路 `fresh`）；refresh 挂起期间写 storage a2/r2 → refresh 返回 10004 ⇒ 返回 true 且 store 回填 a2/r2。
   - **单飞**：两并发 `authedGet('/rooms')` 均 401；`/auth/refresh` 挂起期间写 storage a2/r2，共享 Promise 返回 10004 ⇒ refresh 恰 1 次、两请求均以 Bearer a2 重放成功、store 同步。
   - **窗口（真实计时，确定性顺序）**：`__setTabSyncInvalidRecheckMsForTest(60)`；refresh mock 在返回 10004 前安排 `setTimeout(() => saveSession({accessToken:'a2',refreshToken:'r2',userId:'u1',phone:'',nickname:''}), 5)` ⇒ 微任务首查仍 r1、5ms 写 storage、60ms 二次查采纳 ⇒ 返回 `'rotated'`、`clientConfig.token==='a2'`；窗口外：recheck=20ms、写 storage 安排 60ms 后 ⇒ 返回 `'invalid'`；断言 `TAB_SYNC_INVALID_RECHECK_MS === 150`；`delete (globalThis as Record<symbol, unknown>)[Symbol.for('ftl.tab-sync.invalidRecheckMs')]` 后 `__getTabSyncInvalidRecheckMsForTest()===150`（随后 setup beforeEach 会重置 0）；默认 0 时真失效即时返回、不排长定时器（既有 `flushPromises` 用例回归）。
   - **守卫**：refresh 挂起；调用 `clearSession()`（代数 +1）并写 a2/r2；返回 10004 ⇒ 不采纳（`clientConfig.token` 不被设为 a2，返回 `'invalid'`）；异 userId storage 更新 ⇒ 不采纳（invalid）；storage refresh 与提交相同 ⇒ 不采纳（invalid）；无 tab-sync（`none` 模式/未 start）且 10004 ⇒ 立即 invalid（不 `setTimeout`）。
   - **socket destroyed**：`connection-silent-renew` 风格集成或用 FakeSocket + createGameSession：静默续期 refresh 挂起期间 `session.disconnect()`（destroy）⇒ refresh 返回成功（rotated）/失败 ⇒ 不调用 `socket.connect()`（connectCalls 不增）、连接状态不再变化、`onTokensRenewed` 不增。
   - **renewHydratedSession 代数守卫**：① 远端 logout 版：过期 JWT + refresh 挂起 → 投递远端 logout（清场 error `''`）→ refresh 返回成功/10004 ⇒ `renewHydratedSession()` 返回 false、`error===''`；② **独立判别版（不置 silentEnded）**：过期 JWT + refresh 挂起 → 直接调 `clearSession()`（代数学变、无 silentEnded）→ refresh 返回 10004/成功 ⇒ `renewHydratedSession()` 返回 false 且 `auth.error===''`（无 generation 守卫会写「登录状态已失效」⇒ 红）。
   - **在途 REST 10004 消费点竞态**：`authedGet` 401→refresh 挂起→投递远端 logout 清场→refresh 返回 10004→测试直接 `auth.sessionEnded('登录状态已失效，请重新登录')` ⇒ `auth.error===''`（silentEnded 守卫）。
2. 跑红：`npm -C apps/client test -- --run test/multi-tab-session.test.ts`。
3. 最小实现：
   - `token-refresh.ts` 按 Global Constraints 增常量/`RECHECK_SLOT`/`__set`/`__get`/`sleep`/`adoptLatestStoredRotation`/`doRefresh` 确定拒绝分支；import `activeTabSyncMode` from `./tab-sync`；头注更新。
   - `stores/auth.ts#renewHydratedSession` 增 generation 守卫。
   - `net/socket.ts#attemptSilentRenewal` await 后 `if (this.destroyed) return;`。
   - `test/setup.ts` 增 `beforeEach(() => __setTabSyncInvalidRecheckMsForTest(0))`（import 自 `../src/net/token-refresh`）。
4. 跑绿：`npm -C apps/client test -- --run test/multi-tab-session.test.ts test/connection-silent-renew.test.ts test/auth-flow.test.ts test/rest-auth.test.ts test/base-score-selection.test.ts test/history-records.test.ts test/session-revocation.test.ts`；`npm -C apps/client run lint`。
5. Commit：`feat(client): 刷新确定性拒绝时采纳同源页签轮换结果并补并发守卫`。

---

## Task 4：client `signOut` 优先 storage 最新令牌、单次重试与代数守卫

**Files**
- `apps/client/src/stores/auth.ts`（`signOut`）
- `apps/client/test/multi-tab-session.test.ts`（追加 signOut 用例）

**Steps（TDD）**
1. 红测（追加）：
   - **优先 storage 最新**：saveSession a1/r1 u1 + `hydrate`；再 `saveSession(a2,r2,u1)`（store 仍 a1/r1）⇒ `await auth.signOut()`：`/auth/logout` 恰 1 次，`Authorization: Bearer a2`，body `{refreshToken:'r2'}` 返回 0；本地清干净；FakeBC posted 恰 1 条 logout。
   - **R35 闭环 + 重试一次**：store a1/r1；第一次 `/auth/logout` 返回 10004；`/auth/refresh` 返回 10004（r1 已被他页签消耗），同时 storage 已写 a2/r2（同用户）⇒ signOut 第二次 `/auth/logout` 用 `Bearer a2` + `{refreshToken:'r2'}` 返回 0 ⇒ 总 logout 2 次、refresh 1 次、本地清干净、error `''`；另一例：失败后 storage 无变化 ⇒ 只有原 rest.logout 的 logout+refresh（2 次 fetch），不追加 logout，error 中性文案。
   - **异账号/空账号**：hydrated u1 + storage 写 u2 a2/r2 ⇒ signOut 用 store 旧令牌（a1/r1）而非 u2 令牌发 logout；因 loggedIn true 的 `ownsSession=true` 会清共享 storage（按 spec 固定断言最终清掉），但不以 u2 令牌请求；另 `auth.userId=''`、`loggedIn=false`（显式赋值，默认 devUserId 非空）+ storage u2 ⇒ signOut 无 access 不发 logout、`ownsSession=false` 不清 u2 storage、不广播。
   - **H1 竞态（判别代数守卫）**：signOut fetch 挂起；期间投递远端 logout 消息（清场代数+1），再 `saveSession` 写**同账号 u1** 新会话 a3/r3 后释放第一次 logout 返回 10004 ⇒ signOut resolve；断言**无第二次 logout 请求**（requests 总数不增）、未重新清场/未新增 logout 广播、storage 仍为 u1 a3/r3（`loadSession()?.accessToken==='a3'`）、error `''`、store 已清（远端清场结果）；再单独用 u2 新会话用例断言不清他账号。
   - **竞态文案**：signOut 挂起；消费点调 `auth.sessionEnded('登录状态已失效，请重新登录')` ⇒ 被开头 `silentEnded` 忽略（error 仍 `''`、不清场/不广播）；释放 signOut 返回 0 ⇒ 正常清场 error `''`（非 0 则中性文案且非「登录状态已失效」）；既有 `session-revocation` signOut 在途 logout 帧用例保持绿。
2. 跑红：`npm -C apps/client test -- --run test/multi-tab-session.test.ts`。
3. 最小实现按 Global Constraints `signOut`（开头 `silentEnded = true`；失败直接写中性 error；代数学变 return；结尾 `clearLocalSession()`）。
4. 跑绿：`npm -C apps/client test -- --run test/multi-tab-session.test.ts test/auth-flow.test.ts test/session-revocation.test.ts test/rest-auth.test.ts test/account-security.test.ts`；`npm -C apps/client run lint`。
5. Commit：`fix(client): 登出采用存储最新令牌与代数守卫并单次重试`。

---

## Task 5：room-service `robot-funding` 本房水位与开局前回收

**Files**
- `packages/room-service/src/currency/robot-funding.ts`
- `packages/room-service/test/currency/robot-funding.test.ts`

**Steps（TDD）**
1. 红测（更新+新增；**逐用例 baseScore 矩阵**，不得统一填 1200）：
   - 默认档（max=1200、倍率 10、期望 top=12000）的既有 `ensureBots`/`afterSettle` 用例（缺失/观测/达线/高水位/幂等/失败/14001/确定性锚等）：补第 5 参 `1200`（保持 LEVELS/actionId/entries/指标断言逐字不变）；
   - `top < 15` 用例（现 `baseScoreLevels` mock `[{baseScore:1}]`）：改写为 `ensureBots([BOT], 'doudizhu', undefined, undefined, 1)`（倍率 10 ⇒ top=10），断言 `/must be an integer ≥ 15/`；
   - 「paodekuai 与 doudizhu 各自算 top」用例：pdk 传 `baseScore=15`（期望 top=15×20=300）、ddz 传 `baseScore=1200`（top=12000）；
   - B4「变体档位×倍率」用例：xlch 传 `baseScore=80`（期望 80×10=800）、xzdd 传 `baseScore=10`（期望 10×25=250）；`baseScoreLevels` 仍被调用（断言调用 `(gameType, variant)` 或至少保留其抛错用例）；
   - **T19/B4 判别力补强（必做）**：T19（xlch 倍率 30）与 B4（xlch/xzdd）用例把 `configCache.baseScoreLevels` mock 为返回**更高 max**（如 `[{name:'x',baseScore:1200}]`/`480`）而传入低 baseScore（如 15/80），断言 target 按传入 baseScore×变体倍率（旧 max 实现得不同 top ⇒ 红）；同步标题/注释中的「max(baseScoreLevels)」措辞；
   - 新增：baseScore 非正整数（0/-1/1.5/NaN）⇒ ensure 抛 `/baseScore=.*invalid/` + 指标、零 get/apply；`baseScore=1, 倍率10` ⇒ 抛 `/must be an integer ≥ 15/`；`ensureBots([BOT])` 缺 baseScore（不传/undefined）⇒ 抛 `/ensureBots requires room baseScore/` + 指标 + 零 get/apply；afterSettle 无 baseScore（旧 outbox）走 max levels 路径（levels `[{baseScore:1200}]` 倍率10 ⇒ top12000，target 与既有同；levels 抛 ⇒ fail-open）；`computeTop` 两条路径都保留 levels 抛 ⇒ ensure 抛 + 指标 / afterSettle fail-open + 指标；
   - 新增低档房：`baseScore=15` 默认倍率10 ⇒ top=150，`LEVELS150=robotWaterLevels(BOT,150)`；exists=false ⇒ `rr:${BOT}:${LEVELS150.target}:0`；观测 `LEVELS150.refillLine-1` ⇒ rr 观测值；`afterSettle` balanceAfter `LEVELS150.refillLine-1` ⇒ rr、`LEVELS150.recallLine+100` ⇒ rc；与 baseScore=1200 目标不同（判别）；
   - 新增 ensure 回收：观测 `LEVELS.recallLine + 5000` ⇒ 恰一次 apply，`actionId: rc:${BOT}:${LEVELS.target}:${observed}`，entries `[{bot,robot,delta:-(observed-target)},{pool,robot,delta:observed-target}]`，`topupCount('recall')` +1，无 refill；`balance === recallLine` ⇒ 不回收（≥ refillLine ⇒ 跳过，零 apply）；`exists=false` 且 balance 字段巨大 ⇒ 仍按 0 观测走 rr 到 target；混合批次 `[highBot, missingBot, okBot, lowBot]` ⇒ apply 序列按入参（rc / rr / skip / rr）；recall apply 抛 14001 ⇒ ensure 抛 CurrencyServiceError + 指标 + 日志含 14001/pool；recall replayed（`applyOk(true)`）⇒ apply 仍 1 次、`topup{recall}` 不增；同 bot/target/observed 的 rc actionId 与 afterSettle 同构；
   - 面积：pdk/ddz/mahjong(xlch/xzdd) 传不同 baseScore+变体倍率 ⇒ actionId 不同；`playerCount` 2/3/4 透传到 `currency.apply`（`gameType`/`playerCount` 字段正确；mahjong variant 仅非 undefined 时带 `gameVariant`）。
2. 跑红：`npm -C packages/room-service test -- --run test/currency/robot-funding.test.ts`。
3. 最小实现 `robot-funding.ts` 按 Global Constraints（ensure 缺 baseScore 抛；computeTop 先 levels 再倍率、新路径不取 max；ensure 回收；头注更新）。
4. 跑绿：`npm -C packages/room-service test -- --run test/currency/robot-funding.test.ts test/currency/robot-water.test.ts`；`npm -C packages/room-service run lint`。
5. Commit：`feat(currency): 机器人水位按本房底分派生并开局前回收超额`。

---

## Task 6：room-service `settle.service` 与 `SettleRobotHook` 透传 baseScore

**Files**
- `packages/room-service/src/currency/settle.service.ts`
- `packages/room-service/test/currency/settle-failure.test.ts`
- `packages/room-service/test/currency/settle-outbox.test.ts`
- `packages/room-service/test/currency/settle-pdk.test.ts`

**Steps（TDD）**
1. 红测（更新+新增）：
   - `settle-failure.test.ts`：`afterSettle` 断言改 5 参（goldRoom/validInput 房间 baseScore 15；mj 用例 mjRoom baseScore 1）；入箱条目 `toEqual` 增 `baseScore: 15`（同一 `toEqual` 精确，不弱化）；mj 入箱用例条目的精确断言补 `baseScore: 1`。
   - `settle-pdk.test.ts`：2 人 afterSettle 断言 5 参末位 15。
   - `settle-outbox.test.ts`：既有 `settleEntry()` 手工旧条目（无 baseScore）的 afterSettle 断言改 5 参末位 `undefined`；新增：
     ① `seedSettle(h, settleEntry({ baseScore: 80 }))` 重放（apply 成功）⇒ afterSettle 第 5 参 80；
     ② **入箱→重放往返**：`h.currency.get.mockResolvedValue(balancesFor())`；`h.currency.apply.mockRejectedValue(new CurrencyServiceError(ErrCode.UPSTREAM_UNAVAILABLE, 'transport down'))`；`vi.useFakeTimers()` → `const p = h.svc.settle(validInput()); await vi.advanceTimersByTimeAsync(2_000); await p; vi.useRealTimers();`（**try/finally 还原 real timers**）；读 `settle:outbox` JSON 断言 `baseScore: 15`；随后 `h.currency.apply.mockImplementation(async (req) => applyOk(req.actionId, req.entries, { alice:1030, 'bot-int-1':985, carol:985 }))`、`await makeSweeper(h).sweepOnce(Date.now())` ⇒ afterSettle 收到第 5 参 15。
2. 跑红：`npm -C packages/room-service test -- --run test/currency/settle-failure.test.ts test/currency/settle-outbox.test.ts test/currency/settle-pdk.test.ts`。
3. 最小实现 `settle.service.ts` 按 Global Constraints（接口签名、outbox 字段、4 处 finalize 传 baseScore、hook 第 5 参）。
4. 跑绿：`npm -C packages/room-service test -- --run test/currency`（覆盖 settle-failure/outbox/pdk/mahjong/outbox-player-count/guard/algorithm 等实际文件）；`npm -C packages/room-service run lint`。
5. Commit：`feat(currency): 结算链与 outbox 透传房间底分至机器人水位钩子`。

---

## Task 7：room-service `rooms.start.fillBots` 传房间底分

**Files**
- `packages/room-service/src/rooms/rooms.start.ts`
- `packages/room-service/test/rooms.start.test.ts`

**Steps（TDD）**
1. 红测：更新 `rooms.start.test.ts` 三处 `toHaveBeenCalledWith` 为 5 参：`['bot-1','bot-2'], 'doudizhu', undefined, 3, <房间 baseScore 实际值>`（`rooms.create` 省略底分取档位表最低档 = 15；xlch/xzdd 两处同类）;新增断言第 5 参 === `(await rooms.findOne(code))!.baseScore`。
2. 跑红：`npm -C packages/room-service test -- --run test/rooms.start.test.ts`。
3. 最小实现 `rooms.start.ts`：`ensureBots(..., room.maxPlayers, room.baseScore)` + 注释。
4. 跑绿：`npm -C packages/room-service test -- --run test/rooms.start.test.ts test/match.service.test.ts`；`npm -C packages/room-service run lint`。
5. Commit：`feat(room): 金币场开局注入传本房底分到机器人水位`。

---

## Task 8：conformance slice-18/38/39 水位断言同步 + admin 文案

**Files**
- `tools/conformance/src/slices/slice-18-gold-room.ts`
- `tools/conformance/src/slices/slice-38-mahjong-xlch.ts`
- `tools/conformance/src/slices/slice-39-mahjong-parallel-config.ts`
- `admin/app.js`（两处 CONFIG_NOTES）
- `docs/superpowers/specs/2026-10-04-gold-room-spec.md`（第 47 行 admin 文案引用处加注）

**Steps**
1. 按 spec §4.2「conformance 断言同步」逐条改（只改断言/常量/注释，不改被测实现）：
   - `slice-18-gold-room.ts`：`MATCH_BASE_SCORE=15`、倍率 10 ⇒ `top=150`；常量 `ROBOT_TARGET_MIN=Math.floor(150*1.15)=172`、`ROBOT_TARGET_MAX=172+Math.floor(150*0.2)+97=299`；把约 1301-1306 `preBalances >= 12_000` 改为 `>= 172 && <= 299`（区间判别；旧 max 口径 12000+ 必红）；同步 1238 注释与 1676 gauge 文案（`≥ 12000` → 新口径说明）。
   - `slice-38-mahjong-xlch.ts`：移除 `maxMahjongLevel` 解析/top 块（循环里的档位键/倍率快照检查保留）；`robotWaterTop = BASE_SCORE * XLCH_MULTIPLIER_TEST`（300）；`TargetMin=Math.floor(robotWaterTop*1.15)=345`、`TargetMax=TargetMin+Math.floor(robotWaterTop*0.2)+97=502`；断言余额 ∈ `[TargetMin, TargetMax]`（旧 max 口径 27600+ 必红）；更新 info/断言文案与约 1459 行注资注释（3 × 27600 ≈ 83k → 新水位量级；注资 100k 可留）。
   - `slice-39-mahjong-parallel-config.ts`：新增 `TOP_BASE_XZDD=15`、`TOP_BASE_XLCH=15`；`TOP_XZDD=15×10=150`、`TOP_XLCH=15×20=300`（target 区间 xzdd [172,299]、xlch [345,502]）；`goldRobotProbe` 两调用 `baseScore: TOP_BASE_XZDD` / `TOP_BASE_XLCH`（保留 variant:'xlch'、top/expectedMin/expectedMax）；更新文件头/常量/step 标题注释与 `drainIdleMahjongBots` 注释（555-556，ensure 回收/补线语义）；其余 `BASE_GOLD_XZDD=80`/`BASE_GOLD_XLCH=15` 门槛/对局场景不动。
2. `admin/app.js` 两处 entryMultiplier CONFIG_NOTES（约 295/656）改为「改动同时影响机器人水位（按**本房底分 × 本值**联动；任一档位底分 × 本值 < 15 时该档金币场补机器人会失败/无法开局）；调高 = 门槛更贵、机器人携带更多钱。」（跑得快对应句）；`gold-room-spec.md:47` 加注「第九批起 admin 文案已改为本房底分 × 本值」。
3. 验证（无 Docker 不跑真栈）：`npm -C tools/conformance test`；`npm -C tools/conformance run lint`；`node scripts/verify-admin-static.mjs`；`node scripts/admin-players-probe.mjs`；`node scripts/admin-config-tabs-probe.mjs`。
4. Commit：`test(conformance): 同步 slice-18/38/39 机器人水位断言并更新 admin 水位文案`。

---

## Task 9：api-gateway `SiteGateService` break-glass env 与测试

**Files**
- `packages/api-gateway/src/auth/site-gate.service.ts`
- `packages/api-gateway/test/site-gate.test.ts`（新）
- `packages/api-gateway/test/maintenance.middleware.test.ts`
- `packages/api-gateway/test/proxy.gateway.maintenance.test.ts`

**Steps（TDD）**
1. 红测（**先设 env 再构造实例**；`try/finally` 或 `afterEach` 还原 `process.env[BREAK_GLASS_ENV]`；Logger sink 用后 `Logger.overrideLogger(new Logger())`；`vi.spyOn(Date,'now')` 用后 `restoreAllMocks`/`mockRestore`；按消息子串分别计数：启动 `enabled` / 启动 `ignored` / 状态 `break-glass active` / blocked `site maintenance blocked`——**不得用总 warn 数=1 断言 env 用例**）：
   - `site-gate.test.ts`：`parseBreakGlassEnv` 表驱动（unset/`''` ⇒ 未启用非非法；`'1'`/`'true'`/`'TRUE'`/`' true '`/`'True'` ⇒ enabled；`' '`/`'0'`/`'false'`/`'FALSE'`/`'on'`/`'yes'`/`'2'` ⇒ disabled+invalid）；`SiteGateService`：
     - env 未设/`''` + snap null ⇒ false、warn 总数 0；
     - invalid（`'secret-ish'`）+ snap null ⇒ false + 启动 ignored warn 恰 1 条且日志文本不含 `'secret-ish'`、无状态 warn；
     - `'1'`/`'true'` + snap null ⇒ true；启动 enabled warn 1 条 + 状态 active warn 1 条（`vi.spyOn(Date,'now').mockReturnValue(0)` 首打；连续多次仍 1；改为返回 5000 后再调 ⇒ 状态 warn 2 条）；
     - snap true/false/`{}`/`{'site.maintenanceEnabled':{value:'true'}}` + env 真值 ⇒ true/false/false/false（有快照优先），无状态 active warn；
     - 同一实例 cache snapshot 可变：true→false→true（env 设/未设均一致）；
     - env 未设 + snap null ⇒ false；env 未设 + snap true ⇒ true。
   - `maintenance.middleware.test.ts` 增 env 用例（`try/finally` 还原 env）：`process.env[BREAK_GLASS_ENV]='1'`，`new SiteGateService(makeCache(null))` ⇒ `/api/rooms` 503/10009 信封 + `blocked('http')` +1 + blocked warn（允许同时有 break-glass 状态 warn，按子串断言 blocked 标题即可）；豁免 5 路径放行；`snapWith(false)` + env 真值 ⇒ 放行（无状态 active warn）；既有 env 未设用例保持绿。
   - `proxy.gateway.maintenance.test.ts` 新增 describe（自设 `process.env.INTERNAL_SERVICE_TOKEN='internal-secret'` + env 还原 + Logger sink 还原；用真实 `SiteGateService` + 可变 fake cache + 既有 jwt/session/redis/gateAllows mock 结构）：
     - env 真值 + snap null ⇒ WS 握手拒 10009、不调 gateAllows/jwt.verify/session、不建下游、`count('ws')` +1（允许启动+状态+blocked 多条 warn，按子串断言）；
     - 先 snap false + env 真值建连进入下游 ⇒ 切 snap null ⇒ 既有连接 `room.match` ack 10009 不转发、`game.play` 转发；
     - snap false + env 真值 ⇒ 握手进入下游（快照优先）；env 未设 + snap null ⇒ 握手进入下游（既有语义）；
     - 多次握手仅 1 条状态 active warn/5s（Date.now 固定），计数每次增。
2. 跑红：`npm -C packages/api-gateway test -- --run test/site-gate.test.ts test/maintenance.middleware.test.ts test/proxy.gateway.maintenance.test.ts`。
3. 最小实现 `site-gate.service.ts` 按 Global Constraints。
4. 跑绿：同命令 + `test/client-gate.socket.test.ts test/ws-allow-request.test.ts`；`npm -C packages/api-gateway run lint`。
5. Commit：`feat(gateway): 维护闸新增 SITE_MAINTENANCE_FAIL_CLOSED break-glass`。

---

## Task 10：部署物料 break-glass env 透传通道

**Files**
- `docker-compose.yml`（api-gateway environment 增 `- SITE_MAINTENANCE_FAIL_CLOSED=${SITE_MAINTENANCE_FAIL_CLOSED:-}` + 注释）
- `k8s/base/configmap.yaml`（`SITE_MAINTENANCE_FAIL_CLOSED: ""` + 注释）
- `k8s/base/api-gateway.yaml`（env 增 `configMapKeyRef` `optional: true`）

**Steps**
1. 编辑三处（空默认透传；不改其他 env/编排语义）。
2. 验证：`node scripts/verify-k8s-manifests.mjs`；grep 核对三处键名逐字一致；`npm -C tools/conformance test`（确认无源码闸/清单断言被破坏；无 Docker 不跑真栈）；`git diff` 仅上述文件。
3. Commit：`chore(deploy): 为 api-gateway 透传 SITE_MAINTENANCE_FAIL_CLOSED 环境变量`。

---

## Task 11：S1 文档与残余注记

**Files**
- `docs/design.md`（§5.1 客户端多页签/登出残余、§11 会话残余注记）
- `docs/ops/first-deploy.md`（第 1168 行残余⑤「多页签 access 已过期且 refresh 被轮换消耗」收窄注记）
- `docs/superpowers/plans/deviation-ledger.md`（R28 第九批注记）
- `docs/superpowers/specs/2026-12-31-session-sid-family-design.md`（§5/D10⑥ 与 §5「多副本/多连接」多页签 R35 残余收窄注记）

**Steps**
1. 按 spec §1.1 文档行/S5 更新：
   - design.md §5.1：客户端说明多页签通道（BC 优先/storage 回退/App-mp 降级）、令牌同步、刷新采纳（150ms 窗口测试可调）、signOut 优先 storage 最新+单次重试+代数守卫、登出广播与远端静默清场（silentEnded/ownership）、既有 `system.error{reason:'logout'}` 静默分支不变；残余更新（关闭「B 轮换后 A 误判 invalid」「A 登出不发服务端」等；保留并发极端窗口、同源多账号单槽、无 WS 远端静默无原因文案、App/mp 不支持多页签、payload 只同步令牌）；§11 残余②/后续注记同步并保留历史。
   - ledger R28 追加【第九批（非增长）· 客户端多页签一致性收窄】：实现/关闭/残余清单；保留历史。
   - first-deploy 第 1168 行残余⑤追加第九批收窄注记（客户端多页签通道已关闭顺序轮换下的误判/登出失效；遗留并发极端窗口/多账号单槽/无多页签平台等）。
   - sid spec §5 两处（D10⑥ 约 :83 与「多副本/多连接」约 :395）追加第九批注记：客户端多页签（R35 残余）已由客户端通道收窄，遗留并发极端/多账号单槽等残余，保留历史。
2. 验证：grep 旧结论确保标第九批收窄；`node scripts/verify-monitoring.mjs`。
3. Commit：`docs: 同步第九批客户端多页签设计/台账与残余注记`。

---

## Task 12：S2 文档与残余注记

**Files**
- `docs/ops/first-deploy.md`（1046/1058/1448 等）
- `docs/superpowers/specs/2026-10-04-gold-room-design.md`（D6/§5.2，含 D6 内约 :144「补线 > 最高档门槛」订正为本房底分×倍率水位/任一档位安全线说明）
- `docs/superpowers/specs/2026-10-04-gold-room-spec.md`（§6/§7 + §47 已有注记核对）
- `docs/superpowers/plans/deviation-ledger.md`（§6 机器人低档房行）
- `docs/superpowers/plans/2026-10-26-pdk-risk-b-handoff.md`（已知限制行）

**Steps**
1. 按 spec §1.1 文档行更新：
   - first-deploy：机器人水位要求改为「每一档（至少最低档）baseScore × entryMultiplier ≥ 15，否则该档金币场补机器人 ensure 失败/无法开局」；entryMultiplier 说明改为「影响本房机器人水位（top = 本房底分 × 本值）与门槛」；虚拟池段说明「每场开局前补到目标水位；若机器人余额高于回收线会先回收至目标（防止高档余额带入低档房）」。
   - gold-room-design D6/§5.2 追加第九批注记：新口径 `top = 本房 baseScore × entryMultiplier(gameType, variant)`；ensure 先回收 `> recallLine`；旧 max 口径仅旧 outbox 条目（TTL≤1h）兼容回退；订正 D6 内「补线 > 最高档门槛」/「由补线 > 最高档门槛保证够格」为「本房 top=底分×倍率、ensure 补到 target（> 门槛=底分×倍率）」；保留历史文字。
   - gold-room-spec §6/§7 追加同类注记；§47 admin 文案引述注记核对。
   - ledger §6「机器人低档房资金水位」标为**已关闭（第九批）**并说明新口径/开局回收/残余（旧 outbox 1h 回退、replayed 锚边界、任一档 <15 无法开局运营红线）；保留历史。
   - pdk handoff 已知限制行追加「第九批已关闭：水位按本房底分 × 倍率 + 开局前回收」。
2. 验证：grep `max(baseScoreLevels)`/`max 底分`/`最高档`/`机器人低档房` 检查仅剩历史注记并已标注；`node scripts/verify-monitoring.mjs`。
3. Commit：`docs: 同步第九批机器人本房水位与开局回收设计/运维/台账`。

---

## Task 13：S3 文档、ops playbook、design 维护闸段与 NEW_ENVS 闸

**Files**
- `docs/ops/emergency-playbook.md`
- `docs/design.md`（§2.3 环境变量表 + §7.1 新增「全站维护闸（紧急止血）」段 + §11.2 注记块**新增**维护闸残余条目）
- `docs/ops/first-deploy.md`（环境变量/部署说明简注，若适用）
- `docs/superpowers/specs/2026-12-26-emergency-kill-switch-design.md`（§1.2 第 85 行、§7 边界表「config-service 冷启动不可达」行、§8 H2 第 287 行；§10 历史审查记录不改）
- `docs/superpowers/plans/deviation-ledger.md`（紧急止血片「后续 2」）
- `packages/shared/test/design-md-ai-rollout.gate.test.ts`（`NEW_ENVS` 增 `SITE_MAINTENANCE_FAIL_CLOSED`）

**Steps**
1. 更新：
   - playbook：**先改写既有「配置中心不可达」条（第 57-60 行旧结论「新 Pod fail-open/维护开启期间避免滚动发布」）**为 break-glass 指引，再在维护 SOP 增「break-glass（冷启快照不可达）」小节：何时设（维护开启且 config-service 可能不可达/需滚动发布或 HPA 扩容）；compose 链（服务器 `.env` 追加 `SITE_MAINTENANCE_FAIL_CLOSED=1` → `docker compose --env-file .env -f docker-compose.yml up -d --no-deps api-gateway` 重建 → `docker compose config`/`docker inspect ftl-api-gateway` 核对 env → 验证新 Pod/容器日志启动 warn 与普通请求 503/10009、健康/管理正常 → 摘除：删除或置空 `.env` 行并重建，或维护结束后尽快摘除）；k3s 链（`kubectl -n ftl patch configmap ftl-config --type merge -p '{"data":{"SITE_MAINTENANCE_FAIL_CLOSED":"1"}}'` → `kubectl -n ftl rollout restart deploy/api-gateway` → 验证 `kubectl -n ftl get cm ftl-config -o yaml`、新 Pod 日志启动 warn、普通请求 503 而 `/api/health` 200、`/api/admin/*` 豁免 → 摘除 patch 空串 + rollout restart；注明 `deploy-k3s.sh` 重放清单会回到 ConfigMap 默认空串）；风险：非维护期误设 + 冷启不可达会拦流量（有启动/状态 warn 可辨识）、只作用 api-gateway、非安全边界、不覆盖边缘直出面/既有在途连接、值仅 `1`/`true`（严格解析，其它值忽略并 warn）；恢复自动（拿到快照即按快照，env 仍建议摘除）。
   - design.md §2.3 表加 `SITE_MAINTENANCE_FAIL_CLOSED` 行（仅 api-gateway；空串=未设/关；非密钥）；§7.1 新增「全站维护闸（紧急止血）」段（HTTP/WS 握手/既有连接入局拦截、豁免、last-good、冷启 break-glass 语义与日志、指标/探针、残余与运维边界）；§11.2 注记块**新增**维护闸残余条目（第九批：break-glass 语义/部署通道/非维护期误设风险/只作用网关/非安全边界；保留既有会话残余条目）。
   - kill-switch spec §1.2 第 85 行、§7 边界表「config-service 冷启动不可达」行、§8 H2 更新为「第九批已由 `SITE_MAINTENANCE_FAIL_CLOSED` 关闭冷启 fail-open；残余：非维护期误设风险/只作用网关/仍需摘除与避免扩缩容建议」保留历史；§10 历史审查记录不改。
   - ledger 紧急止血片「后续 2」更新为第九批已关闭/收窄并记 env 名与部署通道。
   - first-deploy 环境变量/部署文档补简注指向 playbook（若 env 表存在）。
   - `design-md-ai-rollout.gate.test.ts` `NEW_ENVS` 增 `'SITE_MAINTENANCE_FAIL_CLOSED'`。
2. 验证：`npm -C packages/shared test -- --run test/design-md-ai-rollout.gate.test.ts`；`node scripts/verify-monitoring.mjs`；`node scripts/verify-k8s-manifests.mjs`；grep 旧结论标注第九批。
3. Commit：`docs: 同步第九批维护闸 break-glass 设计/运维/台账与 env 表`。

---

## 回归命令与预期

- `npm -C packages/protocol test`、`npm -C packages/protocol run lint`
- `npm -C packages/user-service test`、`npm -C packages/user-service run lint`
- `npm -C packages/api-gateway test`、`npm -C packages/api-gateway run lint`
- `npm -C packages/config-service test`、`npm -C packages/config-service run lint`
- `npm -C packages/shared test`、`npm -C packages/shared run lint`
- `npm -C packages/payment-service test`、`npm -C packages/payment-service run lint`
- `npm -C packages/room-service test`、`npm -C packages/room-service run lint`
- `npm -C packages/robot-service test`、`npm -C packages/robot-service run lint`
- `npm -C packages/currency-service test`、`npm -C packages/currency-service run lint`
- `npm -C apps/client test`、`npm -C apps/client run lint`
- `npm -C tools/conformance test`、`npm -C tools/conformance run lint`
- `node scripts/verify-admin-static.mjs`
- `node scripts/admin-players-probe.mjs`
- `node scripts/admin-config-tabs-probe.mjs`
- `node scripts/verify-monitoring.mjs`
- `node scripts/verify-k8s-manifests.mjs`
- 环境边界：无 Docker 不跑真栈 conformance（slice-18/38/39 断言只做 tsc/纯函数单测 + 代码走查）；无 Redis 不跑 opt-in Redis 契约（本批未改 Redis Lua/契约）；无 pnpm 用 `npm -C`；`git status` 最终干净。

## 计划对抗审查记录

### 独立对抗审查（2027-01-01，独立 reviewer）

结论：**阻断 4（B1–B4）、高 5（H1–H5）、低 11（L1–L11）**，已全部吸收修订：

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| B1 | 阻断 | Task 2 `ownsSession` 使 `rest-auth.test.ts` 幽灵会话用例（未 hydrate、userId 默认 `u_dev`≠`u1`）不调 `clearSession` 必红 | Task 2 Files/Steps 增列 `rest-auth.test.ts`：`saveSession` 后补 `auth.hydrate()`（`/auth/logout` 兜底 mock 已 code 0，断言不变）；不放宽 `ownsSession`。 |
| B2 | 阻断 | conformance `slice-18-gold-room.ts`（`>= 12_000`、约 1238/1301-1306/1676）漏改，真栈必红 | spec §0.2/§1.1/§1.2/§4.2/§5/§6/§7 与 Task 8 增列 slice-18：改为区间判别 `preBalance ∈ [172,299]`（top=15×10=150），同步注释/gauge 文案；仅改断言/夹具。 |
| B3 | 阻断 | Task 4「竞态文案」红测与实现矛盾：signOut 只在 await 后置 silentEnded，在途 `sessionEnded(非空)` 会写文案 | 修订 spec D6/§3.1.4 与 Global Constraints/Task 4：`signOut` **开头**置 `silentEnded=true`（在途非空文案被忽略、不提前清场），失败直接写中性 `error`；红测断言在途 `sessionEnded('登录状态已失效…')` 被忽略。 |
| B4 | 阻断 | Task 5 既有 `robot-funding.test.ts` 调用点统一补 1200 会打红 3 处特例（top<15 / pdk vs ddz / B4） | Task 5 写死逐用例 baseScore 矩阵：默认 1200；`top<15` 传 baseScore=1；pdk/ddz 传 15/1200；B4 xlch/xzdd 传 80/10；T19/B4 另 mock 更高 max levels 证明取传入 baseScore（判别必做）。 |
| H1 | 高 | jsdom 下 `window===global`，`window.BroadcastChannel` 实为 Node BC（阻止退出/既有测试落 broadcast）；计划环境前提错误 | spec §0.1 与计划头部订正；`test/setup.ts` 加载时 `delete globalThis.BroadcastChannel`；多页签测试禁止静态 import `src/**`、动态 import + `vi.stubGlobal('BroadcastChannel', FakeBC)` + `vi.unstubAllGlobals`；Task1/2/3/4 全部按此改写。 |
| H2 | 高 | 两处代数守卫负测被账号隔离/silentEnded 掩盖 → 不实现守卫也假绿 | Task 4 H1 改为 remote logout 后写**同账号 u1** 新会话 a3/r3 断言无第二次 logout/不清/不广播（另留 u2 隔离用例）；Task 3 增「refresh 挂起期间直接 `clearSession()`（不置 silentEnded）→ renew 返回 false 且 error ''」独立判别用例。 |
| H3 | 高 | Task 6 入箱→重放往返用例缺 `currency.get` 余额 mock、fake timers 与 apply 切成功步骤，不可执行 | Task 6 写明 `balancesFor()`、apply 3 次 reject 10007、fake timers 推进 2s 并 finally 还原、读 outbox JSON、切 apply 成功 + `sweepOnce(Date.now())`、断言第 5 参 15。 |
| H4 | 高 | Task 3 renew 采纳用例若用非 JWT 会走 `fresh` 零请求 | Task 3 明确复用 auth-flow 过期 JWT 夹具（`clientConfig.token` 与 storage access 均过期 JWT）再 mock refresh 10004。 |
| H5 | 高 | Task 9 env 用例 warn 计数/还原细节不足（break-glass 状态 warn + blocked warn 共 2 条；无 restoreMocks；proxy 新 describe 缺 INTERNAL_SERVICE_TOKEN） | Task 9 改为按消息子串分类计数（enabled/ignored/active/blocked），middleware/proxy 允许 2 条 warn 并分别断言；新 describe 自设/还原 `INTERNAL_SERVICE_TOKEN`、env、Logger、Date.now spy（try/finally）。 |
| L1 | 低 | 150ms 窗口用例「返回后立即写 storage」被首查吸收，测不到二次重查 | Task 3 改确定性计时：refresh mock 内 `setTimeout(saveSession,5)` + recheck=60ms；窗口外用 recheck=20ms + 写入 60ms。 |
| L2 | 低 | 无法验证未设槽回落 150 | 新增 `__getTabSyncInvalidRecheckMsForTest()`；Task 3 删除 global 槽后断言 150（setup beforeEach 随后重置 0）。 |
| L3 | 低 | fake BC/平台 stub 清理与 App/mp signOut fetch 差异 | Task 1/2 明确 `vi.stubGlobal/vi.unstubAllGlobals`、`installUniStub()` 恢复 web、App/mp signOut 不依赖 fetch（uni.request responder/失败路径均可，断言本地清干净）。 |
| L4 | 低 | 文档漏点：first-deploy:1168 残余⑤、sid spec §5 第二处、playbook:57-60 旧结论、design §11 无维护闸残余、kill-switch §10 是历史审查记录 | Task 11/12/13 与 spec 文档行补齐：first-deploy:1168、sid spec §5 两处、playbook 先改写 57-60 再增小节、design §11.2 注记块新增条目、kill-switch 只改 §1.2:85/§7 表/§8:287 不改 §10；gold-room-design D6:144「补线 > 最高档门槛」一并订正。 |
| L5 | 低 | slice-38 上界 `+97+1` 不一致/旧注释；slice-39 多处旧注释 | Task 8 统一 target 上界 `+97`（345..502/172..299），移除 max 块但保留键检查；同步 1459 注资注释、slice-39 头/常量/drain 注释。 |
| L6 | 低 | Task 6 回归列不存在文件/漏文件；Task 2 回归偏窄 | Task 6 回归改 `test/currency` 目录/实际文件（含 settle-mahjong/outbox-player-count/guard/algorithm）；Task 2 回归补 account-security/auth-ui-wiring/lobby-ux/game-store-session-reset/page-stack/user-profile。 |
| L7 | 低 | Task 4 异账号用例含糊；`userId=''` 前提不成立（默认 `u_dev`） | Task 4 明确 hydrated u1 下清共享 storage 行为按 spec 固定断言且不以 u2 令牌请求；`userId=''` 分支显式赋值且 `loggedIn=false`。 |
| L8 | 低 | `parseTabSyncMessage` 对非串 refreshToken「非法 vs 归一」自相矛盾 | 统一严格拒绝：非串/缺失 refreshToken ⇒ null（spec §3.1.1/§4.1、Global、Task 1）；storage `readSession` 的非串归一是另一路径保留。 |
| L9 | 低 | computeTop 先 levels/先 multiplier 计划与 spec 代码顺序不一致 | 统一为「先 `await baseScoreLevels`（fail-closed）再读 `entryMultiplier`」（spec §3.2.1/Global 同步）。 |
| L10 | 低 | T19/B4 传与 max 同位值不构成新口径判别 | Task 5/§4.2 将「mock 更高 max levels 而传低 baseScore」列为必做判别项。 |
| L11 | 低 | `TabSyncHandlers.win` 类型不收 `null`；模块级测试默认命中 Node BC | spec/Global 类型改 `TabSyncWindow \| null`；模块级测试注入 fake `win`/`platform`（或 `win:null`），setup 删 Node BC。 |

核实通过项（reviewer）：client import 图无环、`source-boundary`/`uni-api-access`/`animations` 不冲突、jsdom 25 有 `StorageEvent`、setup 引入 token-refresh 无模块级副作用、既有 client 测试除 `rest-auth` 幽灵用例（已修）外经推演兼容、socket destroyed 红测有判别力；S2 文件/夹具事实（`rooms.create` 默认 baseScore=15、mjRoom=1、pdkRoom=15、`finalize` 4 处、`robot-water.test` 存在、免费房/房满早退不触 ensure）核实；conformance slice-18/38/39 精确常量与行号核实、conformance 单测不读水位常量/注释、admin 静态闸/探针不断言这两条文案文本；api-gateway 三处唯一判定、env 未设既有测试不受影响、k8s 闸与 deploy 脚本兼容；文档锚点与 `NEW_ENVS` 增项、`verify-monitoring` 不扫文档均核实。修订后可按 Task 1–13 开工。

## 代码审查记录

### 独立对抗代码审查（2027-01-01，独立 reviewer，范围 `182e1c3..361f1db`）

结论：**Critical 0 / Important 1（I-1）/ Minor 10（M1–M10）**；I-1 与全部 Minor 已在 `361f1db` 处置并补测（详见 spec §8 代码审查记录）。要点：
- I-1：`settle-outbox.test.ts` 往返用例 `expect(...).resolves` 补 `await`；M10 空行清理。
- M1–M5：注释/标题/Markdown 粗体/文档交叉注（robot-funding、slice-38 头注、storage 接口换行、gold-room-design、kill-switch spec D7/§8、first-deploy `.env` 注）。
- M6：补测 afterSettle 非法底分/legacy 空表 fail-open、刷新/WS 续期成功 tokens 广播、未登录页签 signIn 10005 失败不误清。
- M7：无通道不等待断言由真实计时改为 `setTimeout` spy；并行全量下客户端 4 个无关 PNG/渲染用例 5s 超时，单文件重跑与限并发全量结果见「执行状态」。
- M8：`tab-sync.ts` storage `addEventListener` 防御性 try/catch 降级 `none`。
- M9：slice-38 探针显式传 `baseScore: BASE_SCORE`；slice-18 常量注释说明种子倍率 10（A 组断言）。
- 核实通过：三片实现与 spec/plan 一致、无新配置键/协议错误码/DB 迁移/Redis 键、协议/服务端/`system.error{reason:'logout'}` 零改动、conformance 区间判别与旧口径必红、S3 三处统一判定/部署通道/文档一致、既有断言未弱化。

## 执行状态

- [x] Task 1–13 按 TDD 红→绿→独立 commit 完成（含设计/计划对抗审查与修订）：
  - 设计 spec `6535e9e`；设计审查修订 `f1e93f2`；实现计划 `f4c6d57`；计划审查修订（含 spec 同步）`055b1ea`。
  - Task 1 `918c2be` client `tab-sync.ts`（BC 优先/storage 回退/App 降级/全局槽）。
  - Task 2 `c0955ca` client 令牌/登出同步与静默远端清场（storage 广播、auth 接线、归属/静默守卫）。
  - Task 3 `4873ee9` client 刷新采纳同源页签轮换结果 + 150ms 可调窗口 + 代数/destroyed 守卫。
  - Task 4 `a839b82` client `signOut` storage 最新令牌/单次重试/开头静默/代数守卫。
  - Task 5 `ebf78a7` room-service `robot-funding` 本房底分水位 + ensure 开局前回收 + 校验/legacy 回退。
  - Task 6 `2ec712d` room-service `settle.service`/outbox/hook 透传 baseScore。
  - Task 7 `e7c5fad` room-service `rooms.start` 传 `room.baseScore`。
  - Task 8 `1fa0525` conformance slice-18/38/39 水位断言同步 + admin 两处文案 + gold-room-spec 注记。
  - Task 9 `1535aed` api-gateway `SiteGateService` break-glass + 单测/中间件/网关真实服务集成测试。
  - Task 10 `9262b18` deploy（compose/k8s env 空默认透传通道）。
  - Task 11 `6838ed4` S1 文档/台账/旧 spec 残余注记。
  - Task 12 `148e62d` S2 文档/运维/台账/handoff 同步。
  - Task 13 `f82539d` S3 文档/playbook/design/旧 spec/台账/NEW_ENVS 闸。
- [x] 独立代码审查（`182e1c3..361f1db`）：Critical 0 / Important 1（I-1）/ Minor 10；I-1 与全部 Minor 已在 `361f1db` 修复并补测（详见 spec §8 与上节）。
- [x] 全量验证（2027-01-01）：
  - `packages/protocol`：46 文件 / 564 测试通过；lint 通过。
  - `packages/user-service`：40 passed / 1 skipped 文件，643 passed / 2 skipped（Redis opt-in 契约 skip）；lint 通过。
  - `packages/api-gateway`：31 passed / 1 skipped 文件，603 passed / 1 skipped（Redis opt-in 契约 skip）；lint 通过。
  - `packages/config-service`：28 passed / 1 skipped 文件，567 passed / 3 skipped；lint 通过。
  - `packages/shared`：74 文件 / 886 测试 + hz-performance 1 测试通过；lint 通过；`design-md-ai-rollout.gate`（含 `NEW_ENVS` 增项）通过。
  - `packages/payment-service`：19 文件 / 470 测试通过；lint 通过。
  - `packages/room-service`：75 文件 / 1277 测试通过；lint 通过。
  - `packages/robot-service`：19 文件 / 160 测试通过；lint 通过。
  - `packages/currency-service`：56 文件 / 633 测试通过；lint 通过。
  - `tools/conformance`：8 文件 / 85 测试通过；lint（tsc ×2）通过。
  - `apps/client`：lint（vue-tsc）通过；全量并行首跑 4 个无关 PNG/渲染用例 5s 超时（环境争用），单文件重跑 43/43 通过；限并发 `vitest run --run --maxWorkers=2` 全量通过（191 passed / 2 skipped 文件，2664 passed / 2 skipped 测试）。
  - 静态闸/探针：`verify-admin-static.mjs` 1231 checks、`admin-players-probe.mjs`、`admin-config-tabs-probe.mjs`、`verify-monitoring.mjs` 303 checks、`verify-k8s-manifests.mjs`（99 docs）全部通过。
  - 环境边界：无 Docker/Redis/pnpm —— 未跑真栈 conformance（slice-18/38/39 仅代码走查 + tsc/单测；含探针房水位区间与旧口径判别），Redis opt-in 契约维持 skip（user-service 2 + api-gateway 1 + config-service 3）；无 `docker compose config`/k8s 真集群验证（仅静态闸 + 文本核对），须权威轮/有 env 环境复验。
- [x] 工作区干净；未推送、未部署、未打 tag、未合并 master。
