# 第九批（非增长）多页签一致性 / 机器人水位 / 维护闸 break-glass 实现计划（2027-01-01）

> 依据：`docs/superpowers/specs/2027-01-01-batch9-consistency-funding-breakglass-design.md`（已通过设计对抗审查并修订，`f1e93f2`）。
> 流程：每任务 TDD（写红测 → 跑红 → 最小实现 → 跑绿 → 单独 commit）；不夹带无关重构。
> 提交尾行按 CLAUDE.md：`Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。
> 环境：无 pnpm/Docker/Redis；用 `npm -C <pkg> test/lint`、`node scripts/...`；无 Docker 不跑真栈 conformance（slice-38/39 只做 tsc/单测）；测试环境 jsdom 下 `globalThis.BroadcastChannel` 存在但 `window.BroadcastChannel` 不存在。
> ⚠️ 关键测试纪律：`test/setup.ts` 在 T2 起 `afterEach` 调 `stopTabSync()`；T3 起 `beforeEach` 调 `__setTabSyncInvalidRecheckMsForTest(0)`（覆盖值存 globalThis Symbol 槽，抗 `vi.resetModules()`）。fake `window.BroadcastChannel` 必须在 import auth 之前装入 `window`，用后 `try/finally` 删除。

## Global Constraints

- 只改本任务需要的文件；不新增配置键、协议字段/错误码、DB 迁移、新 Redis 键/pub-sub 频道；admin 仅改 `admin/app.js` 两处机器人水位 CONFIG_NOTES 文案；conformance 仅同步 slice-38/39 水位断言/夹具/注释，不改被测实现；部署物料仅加 break-glass env 透传行。
- 不改服务端登出/踢线/`session:revoked` 载荷、`system.error{reason:'logout'}` 客户端分支、`logout` 帧、`loadSession` 空值判定、`clearSession` 的 `deviceId` 保留；不改 `system.error` 既有静默清场行为。
- S1 跨页签通道约定：
  - 新文件 `apps/client/src/net/tab-sync.ts`；依赖仅 `./mp-transport`（`detectPlatform`）；不 import storage/auth/store（`readSession`/回调注入）。
  - `TAB_SYNC_CHANNEL='ftl.session.sync'`、`TAB_SYNC_VERSION=1`；消息 `{channel,v,type:'tokens',userId,accessToken,refreshToken}` / `{channel,v,type:'logout'}`。
  - 能力判定：`platform()`（缺省 `detectPlatform`，try/catch 异常 ⇒ `'none'`）必须返回 `'browser'`；`win` 缺省 `typeof window !== 'undefined' ? window : undefined`（`win: null` 显式禁用）；`win.BroadcastChannel` 为函数 ⇒ 尝试 `new win.BroadcastChannel(TAB_SYNC_CHANNEL)`（抛错回落 storage）；否则 `win.addEventListener/removeEventListener` 为函数 ⇒ storage；否则 none。
  - storage 监听：`key === null || key === undefined || watchedKeys.includes(key)` 才处理；`queueMicrotask` 合并重读（`pending` 标志；无 queueMicrotask 时 `Promise.resolve().then`）；`readSession()` 抛错/null/缺非空 userId 或 accessToken ⇒ `onLogout()`；否则 `onTokens({userId, accessToken, refreshToken: typeof === 'string' ? : ''})`（**refreshToken 原样传，不归空串**）；close 置 disposed、清 pending、`removeEventListener`。
  - broadcast 收到消息 `parseTabSyncMessage` 严格校验后派发；回调异常吞掉；`broadcastTokens` 要求 userId/accessToken 非空字符串；`postMessage` 抛错吞掉；close 幂等。
  - 全局活动控制器槽：`globalThis[Symbol.for('ftl.tab-sync.active')]`；`startTabSync` 先 `stopTabSync()` 再建；`stopTabSync` 关当前并清槽（跨模块实例共享）；`activeTabSyncMode/notifySessionTokens/notifySessionLogout` 读全局槽，未启动/异常 no-op；`notifySessionTokens` 要求非空 userId/accessToken，refreshToken 归一字符串。
- S1 刷新窗口：`TAB_SYNC_INVALID_RECHECK_MS = 150`；`__setTabSyncInvalidRecheckMsForTest(ms)` 写 `globalThis[Symbol.for('ftl.tab-sync.invalidRecheckMs')]`（`ms>0` 取 `ms`，否则 0）；`readInvalidRecheckMs()` 未设/非法回落 150；`doRefresh` 确定拒绝分支：`adopt` 首查 → 若 `unchanged && activeTabSyncMode() !== 'none' && readInvalidRecheckMs() > 0` 才 `await sleep(ms)` 再查；`adopt` 规则：代数变/`loadSession()` null ⇒ `aborted`（不采纳）；`latest.userId !== stored.userId` 或 `!latest.accessToken` 或 `!latest.refreshToken` 或 `latest.refreshToken === submittedRefresh` ⇒ `unchanged`；否则 `clientConfig.token = latest.accessToken` ⇒ `adopted`（返回 `'rotated'`）。成功路径既有逻辑不变（代数变 ⇒ `'invalid'`；写 `clientConfig.token` + `saveSession` ⇒ `'rotated'`）。
- S1 auth store：
  - state 增 `silentEnded: false`；`hydrate`/`applySession`/`enterAsDevUser` 置 false。
  - 模块级 `startTabSync({ readSession: loadSession → {userId,accessToken,refreshToken} | null, onTokens: pinia 守卫 → useAuthStore().applyRemoteTokens, onLogout: pinia 守卫 → useAuthStore().handleRemoteLogout, watchedKeys: [STORAGE_KEYS.access, STORAGE_KEYS.refresh, STORAGE_KEYS.userId] })`。
  - `applyRemoteTokens(t)`：`!loggedIn || userId==='' || userId!==t.userId` ⇒ return；两 token 均同 ⇒ return；更新两 token + `clientConfig.token`。
  - `handleRemoteLogout()`：`ownsSession = loggedIn || (userId!=='' && stored && stored.userId===userId)`；不拥有 ⇒ return；`silentEnded=true; clearLocalSession('', {skipBroadcast:true})`。
  - `clearLocalSession(message?, options?)`：先算 `ownsSession`（同上）与 `silentEnded && message !== undefined && message !== ''` ⇒ 直接 return（不覆盖静默状态）；写 message（若有）；`message === ''` 置 `silentEnded=true`；`stopSessionHook?.()`；`if (ownsSession) clearSession()`；清 store/`clientConfig.token`/loggedIn/page（navigate login）；`if (ownsSession && !options?.skipBroadcast) notifySessionLogout()`。
  - `sessionEnded(message)`：`silentEnded && message !== ''` ⇒ return；否则 `clearLocalSession(message)`。
  - `renewHydratedSession`：await 前记 `const generation = sessionGeneration()`；await 后不等 ⇒ `return false`。
  - `signOut`：开头 `const generation = sessionGeneration(); const accountId = this.userId; this.error='';`；`stored = loadSession()`；`sameUser = stored !== null && accountId !== '' && stored.userId === accountId`；sameUser 时同步 store 两 token + `clientConfig.token = stored.accessToken`；`accessToken/refreshToken` 取 sameUser ? stored : memory；`try { if (accessToken) { let res = await rest.logout(...); if (res.code !== 0 && generation === sessionGeneration()) { const latest = loadSession(); if (latest && accountId !== '' && latest.userId === accountId && latest.accessToken && latest.accessToken !== accessToken) { accessToken=latest.accessToken; refreshToken=latest.refreshToken; res = await rest.logout(...); } } failed = res.code !== 0; } } catch { failed=true; reportError('auth.signOut', error); }`；`if (generation !== sessionGeneration()) return;`；`if (failed && this.loggedIn) this.error='退出登录时网络异常，本地账号已退出';`；`this.silentEnded=true; this.clearLocalSession();`。
- S1 storage：`saveSession` 在 try 内六键写完后 `notifySessionTokens({userId: session.userId, accessToken: session.accessToken, refreshToken: session.refreshToken})`（import 自 `./tab-sync`，无环）。
- S1 socket：`attemptSilentRenewal` 在 `await rotateRefreshToken().catch(...)` 后、`switch` 前加 `if (this.destroyed) return;`。
- S2：`computeTop(gameType = DEFAULT_GAME_TYPE, variant?, baseScore?)`：**始终先** `const levels = await this.configCache.baseScoreLevels(gameType, variant)`；`multiplier = this.configCache.entryMultiplier(gameType, variant)`；`baseScore !== undefined`：`Number.isInteger(baseScore) && baseScore > 0` 否则抛 `robot water top underivable (baseScore=... is invalid; must be a positive integer)`，`topBase = baseScore`；否则 `topBase = max(levels)`；`top = topBase * multiplier`；`Number.isInteger(top) && top >= ROBOT_WATER_MIN_TOP` 否则抛 `... must be an integer ≥ 15`。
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
- `apps/client/test/setup.ts`（`afterEach(() => stopTabSync())`；import 自 `../src/net/tab-sync`）

**Steps（TDD）**
1. 红测 `tab-sync.test.ts`：
   - `parseTabSyncMessage`：合法 tokens（refreshToken `r2` 与 `''`）/logout；非法列表（null、字符串、数组、`{}`、错 channel、错 v=2、未知 type、tokens 缺/空/非串 userId、缺/空/非串 accessToken、非串 refreshToken；logout 额外字段不抛）；返回只含规范化字段。
   - 能力模式（`createTabSync(handlers)` 注入 `platform`/`win`）：browser + fake `win.BroadcastChannel` ⇒ mode `'broadcast'`；browser 无 BC + add/removeEventListener ⇒ `'storage'`；`platform:'mp-weixin'`/`'app'`（即使有 BC）⇒ `'none'`；`win:null` ⇒ `'none'`；`platform` 抛错 ⇒ `'none'`；BC 构造抛错 ⇒ 回落 `'storage'`。
   - broadcast 模式：假 BC 总线（实例集合，postMessage 投递给其他实例的 onmessage；sender 不收自己）创建 A/B 两个控制器；A.broadcastTokens 到达 B.onTokens（逐字段含 refreshToken）；A.broadcastLogout 到达 B.onLogout；非法消息被忽略；B 不回发；`postMessage` 抛错不外泄；`broadcastTokens` 空 userId/accessToken 不发；close 后不投递且 close 幂等。
   - storage 模式：fake win（`addEventListener/removeEventListener` 记录处理器）；派发 `{key:'ftl.accessToken'}` 且 `readSession` 返回 `{userId:'u1',accessToken:'a2',refreshToken:'r2'}` ⇒（等待微任务 `await Promise.resolve()` 两次/`new Promise(setTimeout 0)`）onTokens 收到完整对（refreshToken='r2'，**非空串**）；同 tick 连续派发多个 watched 事件只读一次（合并）；非 watched key 忽略；`{key:null}` 触发读取；`readSession` 返回 null/抛错/缺 userId/缺 accessToken ⇒ onLogout 且不抛；`readSession` 返回值 refreshToken 非字符串 ⇒ 归一 `''`；close 后 removeEventListener 调用、后续事件不触发；broadcastTokens/Logout 在 storage 模式无副作用。
   - 模块级：未启动 `activeTabSyncMode()==='none'`、notify no-op；`startTabSync` 后 mode 正确、notify 转发到 fake BC/onTokens；重复 start 关闭旧控制器（旧 controller.close 被调/旧处理器解绑）；`stopTabSync` 后 none/no-op；**模拟模块重载**：直接再 `startTabSync` 关闭前一个活动控制器（共享 globalThis 槽），最终只有一个 listener。
2. 跑红：`npm -C apps/client test -- --run test/tab-sync.test.ts`。
3. 最小实现 `tab-sync.ts` 按 Global Constraints；`test/setup.ts` 增 `afterEach(() => stopTabSync())`（import 同文件；确保 setup 模块与新测试模块共享 globalThis 槽）。
4. 跑绿：`npm -C apps/client test -- --run test/tab-sync.test.ts test/storage.test.ts test/uni-api-access.test.ts test/source-boundary.test.ts`；`npm -C apps/client run lint`。
5. Commit：`feat(client): 新增跨页签会话同步通道（BC 优先/storage 回退/App 降级）`。

---

## Task 2：client 会话同步接线（auth/storage 广播与静默远端清场）

**Files**
- `apps/client/src/net/storage.ts`（saveSession 末尾 notify；注释）
- `apps/client/src/stores/auth.ts`（state `silentEnded`、模块级 `startTabSync`、`applyRemoteTokens`、`handleRemoteLogout`、`clearLocalSession`/`sessionEnded` 改造）
- `apps/client/test/multi-tab-session.test.ts`（新，本任务先覆盖令牌同步/登出同步/storage 回退/平台降级/归属与静默守卫；后续任务向同文件追加刷新/竞态用例）

**Steps（TDD）**
1. 红测 `multi-tab-session.test.ts`（本任务部分）：
   - 辅助：`installFakeBroadcastChannel()` 在 import auth 前设 `(window as any).BroadcastChannel = FakeBC`（记录实例与 posted，提供 `deliver(data)` 调用实例 onmessage；同总线跨实例投递非 sender），afterEach 删除 + `stopTabSync()` + `vi.resetModules()`；uni stub 用默认 `'web'` 或显式 platform；Pinia `setActivePinia(createPinia())`。
   - **令牌同步接收**：保存 a1/r1 + u1 并存，`hydrate()`；投递 `tokens` 消息 u1/a2/r2 ⇒ `auth.accessToken==='a2'`、`auth.refreshToken==='r2'`、`clientConfig.token==='a2'`；无 fetch；同值消息 no-op；异 userId 忽略；`loggedIn=false` 忽略（不复活）；不改 userId/phone/nickname/mustChangePassword/page。
   - **令牌同步写出**：`signIn` 成功（mock fetch login 响应 `{code:0,data:{accessToken,refreshToken,user:{id,phone,nickname}}}`）⇒ fake BC posted 含 `{channel:'ftl.session.sync',v:1,type:'tokens',userId,accessToken,refreshToken}`；`saveSession` 直写（或 rotateRefreshToken 成功后由 T3 测；本任务可测 saveSession 经登录路径）也触发 broadcast；sender 自身 store 正确（既有断言）。
   - **远端登出清场**：hydrate + `startGameSession(fakeSocketFactory)`（FakeSocket connected，roomCode/matching 设值）+ fetch spy；投递 `logout` 消息 ⇒ `loggedIn=false`、`page='login'`、`error===''`、`loadSession()===null`、`clientConfig.token===''`、`currentSession.value===null`、socket.destroyed、store.roomCode null/matching false；fetch 无新增、socket.connectCalls 不增、无 `game.reconnect`；重复投递幂等；fake BC posted 中无新增 logout（不回播）；未登录且不拥有 storage 会话的页签投递 logout 后不改 store/不清 storage。
   - **本地清场广播/静默标记**：`signOut` 成功/失败后 fake BC posted 恰 1 条 logout；`system.error{reason:'logout'}` 静默清场（经集成或直接 `auth.sessionEnded('')`）后 error `''` 且 broadcast 1 条 logout；重复 clear 不再广播；`auth.sessionEnded('登录状态已失效，请重新登录')` 紧跟静默清场后被忽略（error 仍 `''`）；普通 `auth.clearLocalSession()`（非静默）后 `auth.sessionEnded('x')` 仍能写 error（既有语义）；未登录页签（loggedIn false、storage 有他账号会话）调 `clearLocalSession()` / 登录失败 10005 不清共享 storage、不广播。
   - **storage 回退**：不装 fake BC（`window.BroadcastChannel` 明确 `undefined`）新 import；hydrate u1/a1/r1；用 uni 存储写入 a2/r2（`saveSession`）后派发 `new StorageEvent('storage',{key:STORAGE_KEYS.access})`（或自造事件对象）并等微任务 ⇒ store/clientConfig 更新 a2/r2；`clearSession()`（或移除会话键）后派发 ⇒ 静默清场（WS 销毁、error `''`、无 fetch/connect）；旧格式三键会话（只写 access/refresh/userId）派发 ⇒ tokens 同步成功且 refreshToken 保留；缺 userId/半截存储派发 ⇒ 静默清场不抛；**跨账号**：A(u1) 已登录，写 u2 完整会话并派发 ⇒ A 不采纳（保持 u1 tokens）；先只写 u2 access 再补其余键后派发（合并微任务前完成）⇒ 最终读到的 userId=u2，不采纳。
   - **App/mp 降级**：`installUniStub({platform:'app'})` 与 `'mp-weixin'` 分别新 import（不装 fake BC/或装 fake BC 断言不被 `new`）⇒ `activeTabSyncMode()==='none'`、storage 事件不改 store、`signOut` 本地清干净且不抛错（fetch 可成功/失败，error 语义既有）。
2. 跑红：`npm -C apps/client test -- --run test/multi-tab-session.test.ts`。
3. 最小实现：
   - `net/storage.ts`：import `notifySessionTokens`；`saveSession` try 内末尾调用。
   - `stores/auth.ts`：按 Global Constraints 增 `silentEnded`、模块级 `startTabSync`、actions 与 `sessionEnded`/`clearLocalSession` 改造（本任务**不改** `signOut` 的 storage 优先/重试/代数守卫，留给 T4；`signOut` 现有代码在 `clearLocalSession` 之前仍会走新清场逻辑；T2 的 signOut 广播测试应能在旧 signOut 流程下通过（`clearLocalSession` 广播）；`signOut` 失败文案测试保持既有）。注意 `handleRemoteLogout`/`applyRemoteTokens` 引用 `loadSession` 已有 import；`STORAGE_KEYS`/`sessionGeneration` 加入 import。
4. 跑绿：`npm -C apps/client test -- --run test/multi-tab-session.test.ts test/auth-flow.test.ts test/session-revocation.test.ts test/storage.test.ts test/rest-auth.test.ts test/base-score-selection.test.ts test/history-records.test.ts`；`npm -C apps/client run lint`。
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
1. 红测（追加 `multi-tab-session.test.ts` 新 describe）：
   - **刷新采纳（authedRequest）**：saveSession a1/r1 u1 + `hydrate` + fake BC 总线/fetch mock：`/rooms` 第一次返回 10004、`/auth/refresh` mock 挂起；挂起期间写 storage a2/r2（`saveSession`）后 refresh 返回 `{code:10004}` ⇒ 仅 1 次 `/auth/refresh`、`clientConfig.token==='a2'`、store `accessToken==='a2'`/`refreshToken==='r2'`（tokenRotationHook 回填）、第二次 `/rooms` 带 `Bearer a2` 返回 0、`auth.error===''`、storage 仍 a2/r2。
   - **直接 rotateRefreshToken**：同场景返回 `'rotated'`；不写 storage；**不**断言 store 已同步（分层）；`renewHydratedSession` 同场景（refresh 期间 storage 写 a2/r2→refresh 返回 10004）返回 true 且 store 回填 a2/r2。
   - **单飞**：两并发 `authedGet('/rooms')` 均 401；`/auth/refresh` 挂起期间写 storage a2/r2，挂起 Promise 共享，refresh 返回 10004 ⇒ refresh 恰 1 次、两请求均以 Bearer a2 重放并成功、store 同步。
   - **窗口（真实等待/可调）**：`__setTabSyncInvalidRecheckMsForTest(30)`；refresh 挂起，返回 10004 时 storage 仍是 r1；在返回后立即（或 5ms 后）写 storage a2/r2（同 userId）⇒ `await rotateRefreshToken()` 返回 `'rotated'`（窗口内二次查采纳）、`clientConfig.token==='a2'`；另一例：返回 10004 且 storage 不变（等待超窗）⇒ 返回 `'invalid'`；断言 `TAB_SYNC_INVALID_RECHECK_MS === 150`；断言默认测试环境（未调用 setter 的新模块或 setup 默认 0）下单次 check 后立即 invalid 且不排长定时器（可用 fake timers / 计时上界宽松断言）。
   - **守卫**：refresh 挂起；调用 `clearSession()`（代数 +1）并写 a2/r2；返回 10004 ⇒ 不采纳（`clientConfig.token` 不被设为 a2，返回 `'invalid'`；`hydrate()` 依 storage 内容——可选：因 storage 有 a2/r2 会返回 true？若 `clearSession` 后 saveSession 写 a2/r2，则 storage 确有会话；断言 `clientConfig.token !== 'a2'` 且 `rotateRefreshToken()==='invalid'`；为防歧义可改为 `clearSession()` 后仅写 a2/r2 但 generation 变 → aborted，且**不调用** `clientConfig.token=...`；检查 `loadSession` 状态按设置保留）；异 userId storage 更新 ⇒ 不采纳（invalid）；storage refresh 与提交相同 ⇒ 不采纳（invalid）；无 tab-sync（新文件不 import auth / 未 start，或 `win:null` 构造后 `activeTabSyncMode()==='none'`）⇒ 10004 立即 invalid、无等待。
   - **socket destroyed**：`connection-silent-renew` 风格集成或用 FakeSocket + createGameSession：静默续期 refresh 挂起期间 `session.disconnect()`（destroy）⇒ refresh 返回成功（rotated）/失败 ⇒ 不调用 `socket.connect()`（connectCalls 不增）、连接状态不再变化、`onTokensRenewed` 不增。
   - **renewHydratedSession 代数守卫**：手动设 `clientConfig.token` 过期 JWT + storage r1；fetch refresh 挂起；期间远端登出消息（或 `clearSession()` 经 `auth.clearLocalSession`？用 handleRemoteLogout 更真实：投递 logout 消息）⇒ 清场 error `''`；释放 refresh 返回成功/失败 ⇒ `await renewHydratedSession()` 返回 false，`auth.error===''`（无「登录状态已失效」），store 仍清空。
   - **在途 REST 10004 消费点竞态**：模拟页面上 `authedGet` 401→refresh 挂起→投递远端 logout 清场→refresh 返回 10004→消费点（测试直接）`auth.sessionEnded('登录状态已失效，请重新登录')` ⇒ `auth.error===''`（silentEnded 守卫）。
2. 跑红：`npm -C apps/client test -- --run test/multi-tab-session.test.ts`（及 `test/setup.ts` 已加 recheck=0 后既有 `base-score-selection`/`history-records` 先跑绿基线）。
3. 最小实现：
   - `token-refresh.ts` 按 Global Constraints 增 `TAB_SYNC_INVALID_RECHECK_MS`、global 槽 setter/read、`sleep`、`adoptLatestStoredRotation`、`doRefresh` 确定拒绝分支；import `activeTabSyncMode` from `./tab-sync`；头注更新。
   - `stores/auth.ts#renewHydratedSession` 增 generation 守卫。
   - `net/socket.ts#attemptSilentRenewal` await 后 `if (this.destroyed) return;`（注释说明）。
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
   - **优先 storage 最新**：saveSession a1/r1 u1 + `hydrate`；再 `saveSession(a2,r2,u1)`（不经 store 同步；store 仍 a1/r1——可直接 `saveSession`，`saveSession` 广播但 fake BC 不派回本模块）⇒ `await auth.signOut()`：`/auth/logout` 恰 1 次，`Authorization: Bearer a2`，body `{refreshToken:'r2'}`，返回 0；本地清干净；broadcast 恰 1 条 logout。
   - **R35 闭环 + 重试一次**：store a1/r1；第一次 `/auth/logout` 返回 10004；`/auth/refresh` 返回 10004（模拟 r1 已被他页签消耗），同时在 refresh 响应前/后 storage 已写 a2/r2（同 userId）；signOut 第二次 `/auth/logout` 用 `Bearer a2` + `{refreshToken:'r2'}` 返回 0 ⇒ 总 logout 2 次、refresh 1 次、本地清干净、error `''`；另一例：失败后 storage 无变化 ⇒ 只有原 rest.logout 的 logout+refresh（2 次 fetch），不追加 logout，error 中性文案。
   - **异账号/空账号不采纳**：store u1（或 userId `''`？用 hydrated u1）+ storage 写 u2 的 a2/r2 ⇒ signOut 用 store 旧令牌（a1/r1 或 store 当前值）而非 u2 令牌；清场时因 storage userId mismatch `ownsSession` 判定以 loggedIn true 仍 owns？注意 loggedIn=true 时 ownsSession=true 会清共享 storage（u2）——按 spec D7 `ownsSession = loggedIn || (...)`，这里 loggedIn true 为真；本用例重点断言**不采纳 u2 令牌发 logout**；如需断言 u2 存储是否保留按实现/spec 登记（可不清理差异断言，仅断言请求 Authorization 非 a2/u2）。也可用 userId `''` + loggedIn false + storage u2 调 signOut（无 access 不 fetch，ownsSession false 不清 storage）断言 storage 仍 u2。
   - **H1 竞态**：signOut fetch 挂起；期间投递远端 logout 消息（清场代数+1），再 `saveSession` 写 u2 新会话（同模块/或 uni 存储写 u2）后释放第一次 logout 返回 10004 ⇒ signOut resolve；断言无第二次 logout 请求、未清 u2 存储（`loadSession()?.userId==='u2'` 保持不变）、无新增 logout 广播、error `''`、store 已清（远端清场结果）。
   - **竞态文案**：signOut 挂起；调 `auth.sessionEnded('登录状态已失效，请重新登录')`（或模拟薄）→ signOut 释放返回 0/非 0 ⇒ 最终 error `''`（静默清场后不覆盖）；既有 `session-revocation` signOut 在途 logout 帧用例保持绿。
2. 跑红：`npm -C apps/client test -- --run test/multi-tab-session.test.ts`。
3. 最小实现按 Global Constraints `signOut`。
4. 跑绿：`npm -C apps/client test -- --run test/multi-tab-session.test.ts test/auth-flow.test.ts test/session-revocation.test.ts test/rest-auth.test.ts`；`npm -C apps/client run lint`。
5. Commit：`fix(client): 登出采用存储最新令牌与代数守卫并单次重试`。

---

## Task 5：room-service `robot-funding` 本房水位与开局前回收

**Files**
- `packages/room-service/src/currency/robot-funding.ts`
- `packages/room-service/test/currency/robot-funding.test.ts`

**Steps（TDD）**
1. 红测（更新+新增）：
   - 既有 ensure/afterSettle 调用补 `baseScore`（默认 1200 使 top=12000 保持既有 LEVELS/actionId/entries/指标断言不变；`ensureBots([BOT], undefined, undefined, undefined, 1200)` 或按参数序 `ensureBots([BOT], 'doudizhu', undefined, undefined, 1200)`）；保留「baseScoreLevels 抛 ⇒ ensure 抛 + 指标」「afterSettle baseScoreLevels 抛 ⇒ fail-open + 指标」（`computeTop` 仍读 levels）；T19/B4 用例传本房 baseScore 并断言 `entryMultiplier(gameType, variant)` 被调、target 由 baseScore×倍率算出（可 mock `baseScoreLevels` 返回更高 max 以证明未取 max）。
   - 新增：baseScore 非正整数（0/-1/1.5/NaN）⇒ ensure 抛 `/baseScore=.*invalid/` + 指标、零 get/apply；`baseScore=1, 倍率10` ⇒ 抛 `/must be an integer ≥ 15/`；`ensureBots([BOT])` 缺 baseScore ⇒ 抛 `/ensureBots requires room baseScore/` + 指标 + 零 get/apply；afterSettle 无 baseScore（旧 outbox）走 max levels 路径（levels `[{baseScore:1200}]` 倍率10 ⇒ top12000 target 与既有同；levels 抛 ⇒ fail-open）。
   - 新增低档房：`baseScore=15` 默认倍率10 ⇒ top=150，`LEVELS150=robotWaterLevels(BOT,150)`；exists=false ⇒ `rr:${BOT}:${LEVELS150.target}:0`；观测 `LEVELS150.refillLine-1` ⇒ rr 观测值；`afterSettle` balanceAfter `LEVELS150.refillLine-1` ⇒ rr、`LEVELS150.recallLine+100` ⇒ rc；与 baseScore=1200 目标不同（判别）。
   - 新增 ensure 回收：观测 `LEVELS.recallLine + 5000`（用 baseScore 1200 或 150 均可）⇒ 恰一次 `apply`，`actionId: rc:${BOT}:${LEVELS.target}:${observed}`，entries `[{bot,robot,delta:-(observed-target)},{pool,robot,delta:observed-target}]`，`topupCount('recall')` +1，无 refill；`balance === recallLine`（注意 recallLine > refillLine 所以跳过，零 apply）；`exists=false` 且 balance 字段巨大 ⇒ 仍按 0 观测，走 rr 到 target；混合批次 `[highBot, missingBot, okBot, lowBot]` ⇒ apply 序列按入参（rc / rr / skip / rr）；recall apply 抛 14001 ⇒ ensure 抛 CurrencyServiceError + 指标 + 日志含 14001/pool；recall replayed (`applyOk(true)`) ⇒ apply 仍 1 次、`topup{recall}` 不增；同 bot/target/observed 的 rc actionId 与 afterSettle 同构（可复用确定性锚用例）。
   - 面积：pdk/ddz/mahjong(xlch/xzdd) 传不同 baseScore+变体倍率 ⇒ actionId 不同；`playerCount` 2/3/4 透传到 `currency.apply`（`gameType`/`playerCount` 字段正确；mahjong variant 仍仅非 undefined 时带 `gameVariant`）。
2. 跑红：`npm -C packages/room-service test -- --run test/currency/robot-funding.test.ts`。
3. 最小实现 `robot-funding.ts` 按 Global Constraints（ensure 缺 baseScore 抛；computeTop 始终 levels；ensure 回收；头注更新）。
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
   - `settle-failure.test.ts`：`afterSettle` 断言改 5 参（goldRoom/validInput 房间 baseScore 15；mj 用例 mjRoom baseScore 1）；入箱条目 `toEqual` 增 `baseScore: 15`（同一 `toEqual` 精确，不弱化）；新增 mj 入箱条目含 `baseScore: 1`（若已有 mj 入箱用例断言条目 `variant`，补 `baseScore` 精确断言）。
   - `settle-pdk.test.ts`：2 人 afterSettle 断言 5 参第 5 参 15。
   - `settle-outbox.test.ts`：既有 `settleEntry()` 旧条目（无 baseScore）的 afterSettle 断言改 5 参末位 `undefined`；新增：`seedSettle(h, settleEntry({ baseScore: 80 }))` 正常条目带 baseScore=80 ⇒ afterSettle 第 5 参 80；新增往返：用 `h.svc.settle(validInput())` 失败入箱（reject 10007 重试入箱）拿到 outbox 条目 JSON 含 `baseScore:15`，再 `makeSweeper(h).sweepOnce(NOW)`（apply 成功）⇒ afterSettle 收到 baseScore 15（模拟 in-process 入箱→重放全链；注意 use fake timers/retry）。
2. 跑红：`npm -C packages/room-service test -- --run test/currency/settle-failure.test.ts test/currency/settle-outbox.test.ts test/currency/settle-pdk.test.ts`。
3. 最小实现 `settle.service.ts` 按 Global Constraints（接口签名、outbox 字段、4 处 finalize 传 baseScore、hook 第 5 参）。
4. 跑绿：`npm -C packages/room-service test -- --run test/currency/settle-failure.test.ts test/currency/settle-outbox.test.ts test/currency/settle-pdk.test.ts test/currency/settle-guard.test.ts test/currency/settle.service.test.ts`（实际目录文件按需列）；`npm -C packages/room-service run lint`。
5. Commit：`feat(currency): 结算链与 outbox 透传房间底分至机器人水位钩子`。

---

## Task 7：room-service `rooms.start.fillBots` 传房间底分

**Files**
- `packages/room-service/src/rooms/rooms.start.ts`
- `packages/room-service/test/rooms.start.test.ts`

**Steps（TDD）**
1. 红测：更新 `rooms.start.test.ts` 三处 `toHaveBeenCalledWith` 为 5 参：`['bot-1','bot-2'], 'doudizhu', undefined, 3, <房间 baseScore 实际值>`；xlch/xzdd 两处末尾同类；新增断言 `ensureBots` 第 5 参 === `(await rooms.findOne(code))!.baseScore`（或测试内 roomBaseScore 常量）。
2. 跑红：`npm -C packages/room-service test -- --run test/rooms.start.test.ts`。
3. 最小实现 `rooms.start.ts`：`ensureBots(..., room.maxPlayers, room.baseScore)` + 注释。
4. 跑绿：`npm -C packages/room-service test -- --run test/rooms.start.test.ts test/match.service.test.ts`（或相关 start 测试）；`npm -C packages/room-service run lint`。
5. Commit：`feat(room): 金币场开局注入传本房底分到机器人水位`。

---

## Task 8：conformance slice-38/39 水位断言同步 + admin 文案

**Files**
- `tools/conformance/src/slices/slice-38-mahjong-xlch.ts`
- `tools/conformance/src/slices/slice-39-mahjong-parallel-config.ts`
- `admin/app.js`（两处 CONFIG_NOTES）
- `docs/superpowers/specs/2026-10-04-gold-room-spec.md`（仅第 47 行 admin 文案引用处加注；详细文档 T12）

**Steps**
1. 按 spec §4.2「conformance 断言同步」逐条改（只改断言/常量/注释，不改被测实现）：
   - slice-38：移除 `maxMahjongLevel` 参与 top；`robotWaterTop = BASE_SCORE * XLCH_MULTIPLIER_TEST`（300）；`TargetMin=Math.floor(top*1.15)`、`TargetMax=TargetMin+Math.floor(top*0.2)+97+1`；断言余额 ∈ [min,max]（更新 info/断言文案为「本房 baseScore×倍率」）。
   - slice-39：常量 `TOP_BASE_XZDD=15`、`TOP_BASE_XLCH=15`；`TOP_XZDD=150`、`TOP_XLCH=300`；target 区间按公式重算（xzdd [172,299]、xlch [345,502]）；`goldRobotProbe` 两调用 baseScore 改 `TOP_BASE_XZDD` / `TOP_BASE_XLCH`（保留 `variant:'xlch'` 与 top/expectedMin/Max）；更新 step 标题/注释（含 `drainIdleMahjongBots` ensure 回收说明）；其余 `BASE_GOLD_XZDD/BASE_GOLD_XLCH` 门槛/对局场景不动。
2. admin/app.js 两处（斗地主/跑得快 entryMultiplier CONFIG_NOTES）改为「改动同时影响机器人水位（按**本房底分 × 本值**联动；任一档位底分 × 本值 < 15 时该档金币场补机器人会失败/无法开局）；调高 = 门槛更贵、机器人携带更多钱。」（跑得快对应句）+ `gold-room-spec.md:47` 注记「第九批起 admin 文案已改为本房底分 × 本值」。
3. 验证（无 Docker 不跑真栈）：
   - `npm -C tools/conformance test`；`npm -C tools/conformance run lint`（确认 slice-38/39 类型/纯函数测试未受影响）。
   - `node scripts/verify-admin-static.mjs`、`node scripts/admin-players-probe.mjs`、`node scripts/admin-config-tabs-probe.mjs`。
4. Commit：`test(conformance): 同步 slice-38/39 机器人水位断言并更新 admin 水位文案`。

---

## Task 9：api-gateway `SiteGateService` break-glass env 与测试

**Files**
- `packages/api-gateway/src/auth/site-gate.service.ts`
- `packages/api-gateway/test/site-gate.test.ts`（新）
- `packages/api-gateway/test/maintenance.middleware.test.ts`
- `packages/api-gateway/test/proxy.gateway.maintenance.test.ts`

**Steps（TDD）**
1. 红测：
   - `site-gate.test.ts`：`parseBreakGlassEnv` 表驱动正反例（见 spec §4.3）；`SiteGateService` 用例（env 先设再构造、`afterEach` `delete process.env[BREAK_GLASS_ENV]`、Logger sink 还原）：
     - unset/'' + snap null ⇒ false、无 warn（记录全部 warn 长度 0）；
     - invalid（`'secret-ish'`）+ snap null ⇒ false + 启动 warn 1 条且 JSON 日志不含 `'secret-ish'`；
     - `'1'`/`'true'` + snap null ⇒ true；启动 warn 1 条 + 状态 warn 1 条（`vi.spyOn(Date,'now').mockReturnValue(0)` 首打；连续多次仍 1；advance 到 5000/重新 mock `Date.now` 返回 5000 后再调 ⇒ 2 条）；
     - snap true/false/`{}`/`{'site.maintenanceEnabled':{value:'true'}}` + env 真值 ⇒ true/false/false/false（有快照优先），不产生 break-glass 状态 warn；
     - 同一实例 cache snapshot 可变：true→false→true（env 设/未设均一致）；
     - env 未设 + snap null ⇒ false；env 未设 + snap true ⇒ true。
   - `maintenance.middleware.test.ts` 增 env 用例：`process.env[BREAK_GLASS_ENV]='1'`，`new SiteGateService(makeCache(null))` ⇒ `/api/rooms` 503/10009 信封 + `blocked('http')` +1 + blocked warn；豁免 5 路径放行；`snapWith(false)` + env 真值 ⇒ 放行；`try/finally` 还原 env。
   - `proxy.gateway.maintenance.test.ts` 增真实 `SiteGateService` 用例（可新建 describe/helper；fake cache 快照可变、Logger sink 还原、env 还原）：构造 ProxyGateway 用真实 SiteGateService：
     - env 真值 + snap null ⇒ WS 握手拒 10009、不调 gateAllows/jwt.verify/session、不建下游、`count('ws')` +1；
     - 先 snap false + env 真值 建连进入下游 ⇒ 切 snap null ⇒ 既有连接 `room.match` ack 10009 不转发、`game.play` 转发；
     - snap false + env 真值 ⇒ 握手进入下游（快照优先）；env 未设 + snap null ⇒ 握手进入下游（既有语义）；
     - 多次握手仅 1 条 break-glass 状态 warn/5s（可选断言）。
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
- `docs/superpowers/plans/deviation-ledger.md`（R28 第九批注记）
- `docs/superpowers/specs/2026-12-31-session-sid-family-design.md`（§5/D10⑥ 残余收窄注记）

**Steps**
1. 按 spec §1.1 文档行/S5 更新：
   - design.md §5.1：客户端说明多页签通道（BC 优先/storage 回退/App-mp 降级）、令牌同步、刷新采纳（150ms 窗口测试可调）、signOut 优先 storage 最新+单次重试+代数守卫、登出广播与远端静默清场（silentEnded/ownership）、既有 `system.error{reason:'logout'}` 静默分支不变；残余更新（关闭「B 轮换后 A 误判 invalid」「A 登出不发服务端」等；保留并发极端窗口、同源多账号单槽、无 WS 远端静默无原因文案、App/mp 不支持多页签、payload 只同步令牌）；§11 残余②/后续注记同步并保留历史。
   - ledger R28 追加【第九批（非增长）· 客户端多页签一致性收窄】：实现/关闭/残余清单；保留历史。
   - sid spec §5/D10⑥ 追加第九批注记：客户端多页签（R35 残余）已由客户端通道收窄，遗留并发极端/多账号单槽等残余，保留历史。
2. 验证：grep 旧结论确保标第九批收窄；`node scripts/verify-monitoring.mjs`。
3. Commit：`docs: 同步第九批客户端多页签设计/台账与残余注记`。

---

## Task 12：S2 文档与残余注记

**Files**
- `docs/ops/first-deploy.md`（1046/1058/1448 等）
- `docs/superpowers/specs/2026-10-04-gold-room-design.md`（D6/§5.2）
- `docs/superpowers/specs/2026-10-04-gold-room-spec.md`（§6/§7 + §47 已有注记核对）
- `docs/superpowers/plans/deviation-ledger.md`（§6 机器人低档房行）
- `docs/superpowers/plans/2026-10-26-pdk-risk-b-handoff.md`（已知限制行）

**Steps**
1. 按 spec §1.1 文档行更新：
   - first-deploy：机器人水位要求改为「每一档（至少最低档）baseScore × entryMultiplier ≥ 15，否则该档金币场补机器人 ensure 失败/无法开局」；entryMultiplier 说明改为「影响本房机器人水位（top = 本房底分 × 本值）与门槛」；虚拟池段说明「每场开局前补到目标水位；若机器人余额高于回收线会先回收至目标（防止高档余额带入低档房）」。
   - gold-room-design D6/§5.2 追加第九批注记：新口径 `top = 本房 baseScore × entryMultiplier(gameType, variant)`；ensure 先回收 `> recallLine`；旧 max 口径仅旧 outbox 条目（TTL≤1h）兼容回退；保留历史文字。
   - gold-room-spec §6/§7 追加同类注记；§47 admin 文案引述注记核对。
   - ledger §6「机器人低档房资金水位」标为**已关闭（第九批）**并说明新口径/开局回收/残余（旧 outbox 1h 回退、replayed 锚边界、任一档 <15 无法开局运营红线）；保留历史。
   - pdk handoff 已知限制行追加「第九批已关闭：水位按本房底分 × 倍率 + 开局前回收」。
2. 验证：grep `max(baseScoreLevels)`/`max 底分`/`最高档`/`机器人低档房` 检查仅剩历史注记并已标注；`node scripts/verify-monitoring.mjs`。
3. Commit：`docs: 同步第九批机器人本房水位与开局回收设计/运维/台账`。

---

## Task 13：S3 文档、ops playbook、design 维护闸段与 NEW_ENVS 闸

**Files**
- `docs/ops/emergency-playbook.md`
- `docs/design.md`（§2.3 环境变量表 + §7.1 新增「全站维护闸（紧急止血）」段 + §11 残余注记）
- `docs/ops/first-deploy.md`（环境变量/部署说明简注，若适用）
- `docs/superpowers/specs/2026-12-26-emergency-kill-switch-design.md`（§1.2 第 85 行、§7 边界表、§8 H2、风险总表第 318 行）
- `docs/superpowers/plans/deviation-ledger.md`（紧急止血片「后续 2」）
- `packages/shared/test/design-md-ai-rollout.gate.test.ts`（`NEW_ENVS` 增 `SITE_MAINTENANCE_FAIL_CLOSED`）

**Steps**
1. 更新：
   - playbook：维护 SOP 增「break-glass（冷启快照不可达）」小节：何时设（维护开启且 config-service 可能不可达/需滚动发布或 HPA 扩容）；compose 链（服务器 `.env` 追加 `SITE_MAINTENANCE_FAIL_CLOSED=1` → `docker compose --env-file .env -f docker-compose.yml up -d --no-deps api-gateway` 重建 → `docker compose config`/`docker inspect ftl-api-gateway` 核对 env → 验证新 Pod/容器日志启动 warn 与普通请求 503/10009、健康/管理正常 → 摘除：删除或置空 `.env` 行并重建，或维护结束后尽快摘除）；k3s 链（`kubectl -n ftl patch configmap ftl-config --type merge -p '{"data":{"SITE_MAINTENANCE_FAIL_CLOSED":"1"}}'` → `kubectl -n ftl rollout restart deploy/api-gateway` → 验证 `kubectl -n ftl get cm ftl-config -o yaml`、新 Pod 日志启动 warn、普通请求 503 而 `/api/health` 200、`/api/admin/*` 豁免 → 摘除 patch 空串 + rollout restart；注明 `deploy-k3s.sh` 重放清单会回到 ConfigMap 默认空串）；风险：非维护期误设 + 冷启不可达会拦流量（有启动/状态 warn 可辨识）、只作用 api-gateway、非安全边界、不覆盖边缘直出面/既有在途连接、值仅 `1`/`true`（严格解析，其它值忽略并 warn）；恢复自动（拿到快照即按快照，env 仍建议摘除）。
   - design.md §2.3 表加 `SITE_MAINTENANCE_FAIL_CLOSED` 行（仅 api-gateway；空串=未设/关；非密钥）；§7.1 新增「全站维护闸（紧急止血）」段（HTTP/WS 握手/既有连接入局拦截、豁免、last-good、冷启 break-glass 语义与日志、指标/探针、残余与运维边界）；§11 残余注记更新（第九批）。
   - kill-switch spec §1.2 第 85 行、§7 边界表「config-service 冷启动不可达」行、§8 H2、风险总表 H2 更新为「第九批已由 `SITE_MAINTENANCE_FAIL_CLOSED` 关闭冷启 fail-open；残余：非维护期误设风险/只作用网关/仍需摘除与避免扩缩容建议」保留历史。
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
- 环境边界：无 Docker 不跑真栈 conformance（slice-38/39 断言只做 tsc/纯函数单测 + 代码走查）；无 Redis 不跑 opt-in Redis 契约（本批未改 Redis Lua/契约）；无 pnpm 用 `npm -C`；`git status` 最终干净。

## 计划对抗审查记录

（待独立 reviewer 审查后回填。）
