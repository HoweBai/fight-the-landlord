# 大厅与玩法页体验借鉴 实现计划

> 日期：2026-12-19
> 对应设计：`docs/superpowers/specs/2026-12-19-lobby-ux-borrow-design.md`（已修订版）
> 分支：`dev`
> 状态：已实现并完成代码审查修复（2026-12-19）

## 任务状态

- [x] Task 1：玩法主题令牌与大厅玩法徽章（c3e40cc）
- [x] Task 2：本地偏好持久化（4f30882）
- [x] Task 3：大厅恢复上次选择 + 最近玩过（9bfda92 + 审查修复）
- [x] Task 4：抽出 `GameRuleDialog.vue`（dca9835）
- [x] Task 5：开始游戏页顶栏「规则 / 战绩」（11b10bb）
- [x] Task 6：好友房弹层双栏 / 规则分组折叠 / 重置（dad26cd）
- [x] Task 7：档位卡色调与层级（4ded951）
- [x] Task 8：全量验证与收尾（审查修复提交见 git log）

## Global Constraints（每个任务都必须遵守）

1. **纯客户端**：只改 `apps/client/**` 与 `docs/superpowers/**`。不动 protocol / 服务端 / 配置中心 / admin / DB / prototype。
2. **不得造数据**：不引入默认底分、在线人数、热度、推荐等无服务端数据源的字段；不引入游戏规则标识符/底分字面量（`source-boundary.test.ts`）。
3. **令牌纪律**：`apps/client/src/**` 的 `.vue`/`.scss` 只引用 `$ftl-*` 令牌；不在 `.vue` 写裸十六进制色值；不用 `rpx`；发丝线统一 `$ftl-hairline`（不手写 `1px`；`4px`/`6px` 非发丝线合法）；`line-height` 用无单位数值；不要新增 `$ftl-art-*` 槽位（`ui-tokens.test.ts` / `art-slots.test.ts`）；`uni.scss` 中不得出现 `baseScore|multiplier|底分|倍数` 字样（含注释，`ui-tokens.test.ts`）。
4. **uni API**：`storage.ts` 等所有 `uni.xxx()` 必须写成直接成员调用，不得 `const api = uni`（`uni-api-access.test.ts`）。
5. **`game.vue` 不得出现「斗地主」字面量**（`lobby-modes.test.ts` 的源码闸）；玩法名一律从 store/`GAME_MODES` 读。
6. **不新增/修改动画与定时器**；不动 `src/styles/animations.scss`；不新增图片/音频素材（`asset-budget.test.ts`）。
7. **既有源码级锚点必须保留**：
   - `game.vue`：`.game__friends-open--matching` 含 `visibility: hidden` 且无 `display: none`；`.game__waitprompt-btn` 含 `line-height: 1.2`；`finished-text="暂无房间"`；遮罩裸 click + 面板 `@click.stop`（无 `@click.self`）；`store.setRoom(code,` 调用；`.game__match button` 唯一；`.game__bar .btn { margin: 0; }`。
   - `lobby.vue`：`.lobby__level-list` 必须 `flex-wrap: wrap` 且无 `overflow-x: auto`；`.lobby__rule-*` 锚点保留；玩法卡是 `<button>`；`.lobby__mode-icon-char` 首字兜底。
   - `game.vue` 的 `.game` 保持 `position: static`（不得加 `position/transform`；弹层用 `.canvas` 作为定位上下文）。
8. **组件按钮自持**：`src/components/**` 中渲染 `class="btn"` 的组件，其自身 `<style>` 必须含 `@include ftl-btn`（既有源码闸）；`GameRuleDialog.vue` 关闭按钮样式自持。
9. **注释风格**：沿用仓库习惯，关键决策/陷阱在代码旁写清「为什么」；违规类断言只看剥注释视图，不因注释误报。
10. **提交**：每个任务完成后独立 commit，信息末尾加：
    `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`
    只 `git add` 本任务相关文件；**不要**提交工作区里原本已修改的 `AGENTS.md`。
11. **TDD**：每个任务先写失败测试 → 跑红（记录关键失败输出）→ 最小实现 → 跑绿 → 提交；测试不得写恒真断言，关键判据自带正/负对照。
12. **命令**：环境无全局 `pnpm`，用 `corepack pnpm -C apps/client test <file>` 与 `corepack pnpm -C apps/client run lint`。
13. **测试公共纪律**：测试前后清理 `vi.unstubAllGlobals()`、`vi.restoreAllMocks()`、`stopGameSession()`、`clearSession()`；每个挂载页面的用例结束 `wrapper.unmount()`（避免 matching 的 `setInterval` 泄漏）；预导航（如 `navigate('lobby'|'game')`）之后如需断言页面栈未再变化，先 `uni.resetCalls()` 并在预导航之后安装 spy。

---

## Task 1：玩法主题令牌与大厅玩法徽章

**Files**
- `apps/client/src/uni.scss`
- `apps/client/src/gameModes.ts`
- `apps/client/src/pages/lobby/lobby.vue`
- `apps/client/test/mode-theme.test.ts`（新建）

**Interfaces**
- `export type GameModeTheme = 'ddz' | 'xzdd' | 'xlch' | 'tdh' | 'sx' | 'pdk';`
- `GameMode` 增加 `readonly theme: GameModeTheme;`
- `GAME_MODES` 6 条分别加 `theme: 'ddz' / 'xzdd' / 'xlch' / 'tdh' / 'sx' / 'pdk'`（放在 `icon: undefined` 附近；保持 `as const`，不加类型标注）。
- uni.scss 新增令牌：
  `$ftl-color-mode-ddz` `$ftl-color-mode-xzdd` `$ftl-color-mode-xlch` `$ftl-color-mode-tdh` `$ftl-color-mode-sx` `$ftl-color-mode-pdk`（6 个互不相同的十六进制色值；注释用「玩法主题色」，避免「底分/倍数」字样）。

**测试夹具（6 卡全可见）**
- 顶层 `baseScoreLevels` 给一份；`freeRoomEnabled: true`、`goldRoomEnabled: false`、`friendRoomEnabled: true`；
- `games.doudizhu`: `{ enabled: true, supportedPlayerCounts:[3], defaultPlayerCount:3, baseScoreLevels:[{name:'休闲场',baseScore:15}], freeRoomEnabled:true, goldRoomEnabled:false, friendRoomEnabled:true, entryMultiplier:10 }`；
- `games.paodekuai`: 同形但 `baseScoreLevels:[{name:'快跑场',baseScore:80}]`、`enabled:true`、`freeRoomEnabled:true`；
- `games.mahjong`: `{ enabled:true, supportedPlayerCounts:[4], defaultPlayerCount:4, baseScoreLevels:[{name:'麻将场',baseScore:10}], freeRoomEnabled:true, goldRoomEnabled:false, friendRoomEnabled:true, entryMultiplier:10, variants: { xzdd: {enabled:true, entryMultiplier:10, baseScoreLevels:[{name:'血战场',baseScore:15}], freeRoomEnabled:true, goldRoomEnabled:false, friendRoomEnabled:true}, xlch: {...同形 档位 10}, tdh: {...同形}, sx: {...同形} } }`（**每个非 xzdd 变体必须有 `enabled:true` + 非空 `baseScoreLevels`**，否则 `variantPlayable` 为 false）。
- 卡片顺序 = `doudizhu, mahjong:xzdd, mahjong:xlch, mahjong:tdh, mahjong:sx, paodekuai` ⇒ theme 顺序 `['ddz','xzdd','xlch','tdh','sx','pdk']`。

**Steps（TDD）**
1. 写 `test/mode-theme.test.ts`（红）：
   - 数据：`GAME_MODES.map(m => m.theme)` 精确等于 `['ddz','xzdd','xlch','tdh','sx','pdk']`；6 个 `icon` 都 `toBeUndefined()`。
   - 渲染：用上面夹具挂载 `LobbyPage`；断言 6 张 `.lobby__mode` 顺序与 theme 一致；每张卡恰有一个 `lobby__mode--<theme>` 类（按固定 theme 集合过滤，排除 `--active`/`--recent`）；对应 `.lobby__mode-icon--<theme>` 存在；`.lobby__mode-icon-char` 仍为名称首字。
   - 源码级（`collectSourceFiles` + `stripComments`，只取剥注释 `<style>` 块）：uni.scss 定义 6 个 `$ftl-color-mode-*` 令牌且其色值 6 个互不相同；lobby 样式引用全部 6 个令牌；存在 6 个主题图标规则且选择器为 `.lobby__mode-icon--fallback.lobby__mode-icon--<theme>`（复合选择器，确保位于 fallback 之后且不会被 `.lobby__mode-icon--fallback` 的 `$ftl-color-primary` 背景覆盖）；存在 6 个 `.lobby__mode--<theme>` 卡片主题规则；正/负对照：缺任一映射的合成源码应被判失败。
2. 运行 `corepack pnpm -C apps/client test test/mode-theme.test.ts` 确认红。
3. 实现：
   - `uni.scss` 加 6 个令牌（放在深蓝/金色阶附近，只加不改）。
   - `gameModes.ts`：定义 `GameModeTheme`、接口加 `theme`、6 条数据补 theme。
   - `lobby.vue`：
     - 模板玩法卡 `button` 的 `:class` 改为数组/对象组合：`[`lobby__mode--${m.theme}`, { 'lobby__mode--active': ... }]`；兜底图标 `view` 加 `:class="`lobby__mode-icon--${m.theme}`"`。
     - 样式：6 个 `.lobby__mode--<theme> { box-shadow: inset 6px 0 0 $ftl-color-mode-<theme>; }`；6 个 `.lobby__mode-icon--fallback.lobby__mode-icon--<theme>` 用 `background: linear-gradient(160deg, $ftl-color-mode-<theme>, rgba($ftl-color-mode-<theme>, 0.55));`（写在 `.lobby__mode-icon--fallback` 之后）。
4. 跑绿：`test/mode-theme.test.ts`、`test/lobby-modes.test.ts`、`test/game-modes-variants.test.ts`、`test/ui-tokens.test.ts`、`test/page-stack.test.ts`、`test/history-records.test.ts`、`test/wallet-entry.test.ts`、`test/user-profile.test.ts`、`test/landscape-canvas.test.ts`。
5. 提交：`feat(client): 玩法主题色与大厅玩法徽章`。

---

## Task 2：本地偏好持久化（`ftl.lobbyPrefs`）

**Files**
- `apps/client/src/net/storage.ts`
- `apps/client/test/lobby-prefs.test.ts`（新建，本任务先加 storage 组）

**Interfaces**
```ts
export interface LobbyPrefs {
  userId: string;
  lastModeKey: string;
  lastBaseScore: number | null;
  recentModeKeys: string[];
}
export function loadLobbyPrefs(userId: string): LobbyPrefs;
export function recordLobbyMode(userId: string, modeKey: string): void;
export function recordLobbyEnter(userId: string, modeKey: string, baseScore: number): void;
```
- `KEYS.LOBBY_PREFS = 'ftl.lobbyPrefs'`（加入 `STORAGE_KEYS`）。
- 纯函数辅助（内部）：`emptyPrefs(userId)`、`cleanModeKey(v)`（string 且非空且 `length <= 64`）、`cleanBaseScore(v)`（`Number.isFinite` 才保留）、`cleanRecent(v)`（数组→过滤合法 key→首次出现去重→slice(0,3)）。
- 读取：`hasUni()` 否或 `userId === ''` ⇒ `emptyPrefs(userId)`；`uni.getStorageSync` 取字符串；`JSON.parse` 失败/非普通对象/`raw.userId !== userId` ⇒ `emptyPrefs(userId)`；否则逐字段清洗（`lastModeKey`/`lastBaseScore`/`recentModeKeys` 各自独立清洗）。
- 写入：`userId === ''` 或 `!hasUni()` ⇒ no-op；入参 `modeKey` 先 `cleanModeKey`，非法则 no-op；`baseScore` 用 `cleanBaseScore`；try/catch 吞异常；`setStorageSync(KEYS.LOBBY_PREFS, JSON.stringify(prefs))`（字符串）。
  - `recordLobbyMode`：读现有（按 userId）；`lastModeKey` 变化时 `lastBaseScore = null`；同 key 保留原 `lastBaseScore`；写回。
  - `recordLobbyEnter`：读现有；`lastModeKey = key`、`lastBaseScore = cleanBaseScore(baseScore)`、`recentModeKeys = [key, ...现有.filter(k => k !== key)].slice(0,3)`；写回。
- **不**在 `clearSession` 里删除 `LOBBY_PREFS`（按 userId 隔离；注释说明与 `DEVICE_ID` 同属「不随会话清」的类别）。

**Steps（TDD）**
1. 写 storage 用例（红）：
   - 文件级 `beforeEach(() => { installUniStub(); localStorage.clear(); })`；`afterEach(() => { vi.unstubAllGlobals(); installUniStub(); })`（宿主异常用例禁止污染后续用例）。
   - 往返：`recordLobbyEnter('u1','mahjong:sx',15)` ⇒ 精确对象 `{ userId:'u1', lastModeKey:'mahjong:sx', lastBaseScore:15, recentModeKeys:['mahjong:sx'] }`；
   - 同 key `recordLobbyMode('u1','mahjong:sx')` 保留 15（前置非空）；换 key `recordLobbyMode('u1','paodekuai')` 清为 `null`；
   - 依次进入 A/B/C/D ⇒ recent 长度 3、最新在前、A 被挤出；重复进入 B ⇒ 去重且 B 置顶；
   - 账号隔离：u1 写入后 `loadLobbyPrefs('u2')` 为空偏好；`userId=''` 读写安全（写 no-op、读空）；`clearSession()` 后 u1 仍在、u2 仍空；
   - 写入侧校验：`recordLobbyMode('u1','')` / 超 64 字符 / 非字符串（`as never`）⇒ no-op；`recordLobbyEnter('u1','doudizhu', Number.NaN as never)` ⇒ `lastBaseScore: null`；
   - 逐字段清洗（直接 `localStorage.setItem(STORAGE_KEYS.LOBBY_PREFS, 原始 JSON 字符串)` 构造）：
     - 坏 JSON / `[]` / `"str"` / 缺 userId / userId 不符 ⇒ 空偏好；
     - `{ userId:'u1', lastModeKey: 123, lastBaseScore: 10, recentModeKeys:['doudizhu'] }` ⇒ `lastModeKey:''`、`lastBaseScore:10`、recent 保留（逐字段独立）；
     - `lastBaseScore: "15"` / `1e999`（JSON 里表示 Infinity）/ `null` ⇒ `null`；
     - `recentModeKeys: 'x'` ⇒ `[]`；`[1,'','a'.repeat(65),'doudizhu','doudizhu','mahjong:sx']` ⇒ `['doudizhu','mahjong:sx']`；
     - `lastModeKey: 'a'.repeat(65)` ⇒ `''`；
   - 宿主异常：`vi.stubGlobal('uni', undefined)` 不抛/读空；`vi.stubGlobal('localStorage', undefined)` + `installUniStub()`（setStorageSync 抛）不抛/读空。
2. 运行确认红。
3. 实现 `storage.ts` 以上函数。
4. 运行 `test/lobby-prefs.test.ts`、`test/storage.test.ts` 绿。
5. 提交：`feat(client): 本地持久化大厅玩法偏好（按账号隔离）`。

---

## Task 3：大厅恢复上次选择 + 最近玩过 + 写入时机

**Files**
- `apps/client/src/pages/lobby/lobby.vue`
- `apps/client/test/lobby-prefs.test.ts`（追加大厅组）

**Interfaces**
- `lobby.vue`：
  - import `loadLobbyPrefs, recordLobbyMode, recordLobbyEnter` from `../../net/storage`（不修改 `useClientConfig.ts`）。
  - setup 中：
    ```ts
    const savedPrefs = loadLobbyPrefs(auth.userId);
    const recentModeKeys = ref<string[]>([...savedPrefs.recentModeKeys]);
    let prefsPending = true;
    let selectionTouched = false;
    ```
  - `markSelectionTouched()`：`selectionTouched = true; prefsPending = false;`
  - `applySavedSelectionOnce()` 严格按 spec D2 顺序：
    ```ts
    if (!prefsPending) return;
    prefsPending = false;
    if (selectionTouched) return;
    if (savedPrefs.lastModeKey === '') return;
    const mode = findModeByKey(savedPrefs.lastModeKey);
    if (!mode) return;
    const playable = mode.variant === undefined ? store.gamePlayable(mode.id) : store.variantPlayable(mode.variant);
    if (!playable) return;
    store.setActiveMode(mode.id, mode.variant);
    if (mode.variant === undefined) store.setActiveVariant(DEFAULT_MAHJONG_VARIANT);
    const savedBase = savedPrefs.lastBaseScore;
    const levels = store.activeLevels;
    if (savedBase !== null && levels.some((l) => l.baseScore === savedBase)) {
      store.setSelectedBaseScore(savedBase);
    } else if (levels.length > 0) {
      // 显式回第一档（不调用 repairSelectedBaseScore：旧值恰好命中非第一档会被保留）
      store.setSelectedBaseScore(levels[0]!.baseScore);
    }
    ```
  - `loadClientConfig` 成功分支改为：`const valid = res.data != null; const cfg = valid ? normalizeClientConfig(res.data) : FAILSAFE_CLIENT_CONFIG; store.setClientConfig(cfg); if (!valid) store.markClientConfigFailsafe(); if (valid) applySavedSelectionOnce(); repairActiveMode(); repairActiveVariant(); repairRoomMode(); ...`（失败/`data:null`/catch 分支**不**调用 `applySavedSelectionOnce`，且不改 `prefsPending`）。
  - `selectMode`：解析到有效 mode 后 `markSelectionTouched();`，并在 `repairRoomMode()` 后 `recordLobbyMode(auth.userId, key)`。
  - `selectSession`：开头 `markSelectionTouched();`。
  - `enterLevel`：开头 `markSelectionTouched();`（在 `lockedNeed` 判断之前）；通过校验设置 store 后、`auth.navigate` 前执行：
    ```ts
    const key = store.activeModeKey;
    recordLobbyEnter(auth.userId, key, baseScore);
    recentModeKeys.value = [key, ...recentModeKeys.value.filter((k) => k !== key)].slice(0, 3);
    ```
    **不得写 `modeKeyOf(store)`**（store 无 `id`/`variant` 字段）。
  - `isRecent(key)` 帮助函数；模板玩法卡 `.lobby__mode-text` 内、名称上方渲染 `<text v-if="isRecent(modeKeyOf(m))" class="lobby__mode-recent">最近玩过</text>`；样式新增 `.lobby__mode-recent`（小胶囊：`font-size: $ftl-font-xs; line-height: 1.2; padding: $ftl-space-2 $ftl-space-4; border: $ftl-hairline solid rgba($ftl-color-gold, 0.6); border-radius: $ftl-radius-pill; background: rgba($ftl-color-gold, 0.2); color: $ftl-color-gold-light; align-self: flex-start;`）。

**测试夹具（可判别前置）**
- 文件级 `beforeEach`：`installUniStub(); localStorage.clear();`；`afterEach`：`wrapper?.unmount(); stopGameSession(); clearSession(); vi.restoreAllMocks(); vi.unstubAllGlobals();`（列表记录 wrapper）。
- auth：使用现有测试同款方式建立登录态并确保 `useAuthStore().userId === 'u1'`（核对 `auth.ts` 的 `applySession` 写入 userId；必要时 `saveSession + hydrate`）。
- 配置夹具：顶层 `baseScoreLevels`；`games.doudizhu`（enabled、档位 [15,80]、freeRoom 开）、`games.paodekuai`（enabled、**`baseScoreLevels:[{name:'快跑场',baseScore:80}]`**、freeRoom 开）、`games.mahjong`（enabled、variants xzdd/xlch/tdh/sx 各带非空档位表：xzdd [15,80]、xlch [10,20]、tdh [15]、sx [15]，freeRoom 开；允许按用例关闭 xlch）。
- 预导航 `useAuthStore().navigate('lobby')` 之后 `uni.resetCalls()`；需要断言「未恢复」时 `vi.spyOn(store, 'setActiveMode')` 必须在 mount 后、`await flushPromises()` **之前**安装（异步响应落地前），或提前在 mount 前安装。

**Steps（TDD）**
1. 追加用例（红）：
   - 恢复：预置 `recordLobbyEnter('u1','mahjong:xlch',10)`；挂载 ⇒ `activeModeKey==='mahjong:xlch'`、`selectedBaseScore===10`、血流卡 `.lobby__mode--active` 且 `.lobby__mode-recent` 文本「最近玩过」，其它卡无 `.lobby__mode-recent`。
   - 新手（空存储）：挂载后无任何 `.lobby__mode-recent`，默认选第一个可玩玩法。
   - 非麻将底分对齐：预置 store `setSelectedBaseScore(15)`；预置 `recordLobbyMode('u1','paodekuai')`（lastBaseScore=null）⇒ 恢复后 `activeModeKey==='paodekuai'`、`selectedBaseScore===80`（档位来自 `games.paodekuai.baseScoreLevels`）；另一格 `recordLobbyEnter('u1','paodekuai',15)`（15 不在 pdk 档位表）⇒ 同样落 80，绝不保留旧值 15。
   - 关闭/未知玩法：预置 `recordLobbyEnter('u1','mahjong:xlch',10)` + config 关闭 xlch（`enabled:false` 或档位空）⇒ spy `setActiveMode` 不以 `('mahjong','xlch')` 调用，落到首个可玩玩法；未知键 `'mahjong:unknown'` / `'nope'` ⇒ 不抛、不选中、落到首个可玩玩法；非麻将恢复时 `activeVariant` 归 xzdd（预先 `setActiveVariant('xlch')` 再以 `recordLobbyMode('u1','paodekuai')` 恢复）。
   - 配置在途竞态：deferred fetch stub（`/config` 返回挂起 Promise，`/wallet/balance` 正常立即返回）；store 预置一份 games 配置使 xlch 卡先渲染；预置偏好 `recordLobbyEnter('u1','doudizhu',15)`；挂载并等待渲染出 xlch 卡后点击 xlch 卡；再 resolve 配置（**resolve 的配置里 doudizhu 仍可玩**，否则遗漏 `selectionTouched` 的实现会被 playable 判断掩盖）⇒ `activeModeKey==='mahjong:xlch'`（未被偏好覆盖）、`loadLobbyPrefs('u1').lastModeKey==='mahjong:xlch'`。
   - 失败路径不恢复：`code 0, data:null`，预置偏好 `recordLobbyEnter('u1','doudizhu',15)`，store 起始默认 `activeMode='doudizhu'`；mount 后立刻 spy `setActiveMode` ⇒ 响应落地后 spy 未被调用（恢复代码确实没执行）；非 0 信封（10007）与 fetch reject 同理（fetch reject 用例 spy 在 mount 前安装）。
   - 重试成功两格：首次 `/config` 返回 `{code:10007}`（用户未交互）⇒ 点击 `[data-notice-id="levels"] .notice__action`（同时把路由改回成功）⇒ 恢复偏好生效；另一格预置偏好 `recordLobbyEnter('u1','paodekuai',80)`，首次失败后先点可见的斗地主卡，再把 `/config` 改回成功并点重试 ⇒ 仍为斗地主，不被 `paodekuai` 覆盖。
   - 写入：点另一张玩法卡 ⇒ `loadLobbyPrefs('u1').lastModeKey` 更新为点击的卡键、`recentModeKeys` 不包含它、`auth.page==='lobby'`；点底分卡（余额足够，如 100000）⇒ `lastModeKey`/`lastBaseScore`/`recentModeKeys` 更新、`auth.page==='game'`；余额不足被拦截（金币场 + 余额小）⇒ 偏好不变、不跳页。
2. 运行确认红。
3. 实现（如上）。
4. 跑绿：`test/lobby-prefs.test.ts`、`test/lobby-modes.test.ts`、`test/lobby-ux.test.ts`、`test/base-score-selection.test.ts`、`test/page-stack.test.ts`、`test/history-records.test.ts`、`test/wallet-entry.test.ts`、`test/ads-flow.test.ts`、`test/table-hud.test.ts`、`test/user-profile.test.ts`。
5. 提交：`feat(client): 大厅恢复上次玩法选择并标记最近玩过`。

---

## Task 4：抽出 `GameRuleDialog.vue`（大厅复用）

**Files**
- `apps/client/src/components/GameRuleDialog.vue`（新建）
- `apps/client/src/pages/lobby/lobby.vue`
- `apps/client/test/game-rule-dialog.test.ts`（新建）

**Interfaces**
- `defineProps<{ modeKey: string; prefix: 'lobby' | 'game' }>()`；`defineEmits<{ (e: 'close'): void }>()`。
- 组件 import 清单：
  - `import { computed } from 'vue';`
  - `import { buildMahjongRuleSummary, DEFAULT_MAHJONG_VARIANT, GAME_META } from '@fight-the-landlord/protocol';`
  - `import { useGameStore } from '../stores/game';`
  - `import { findModeByKey } from '../gameModes';`
- 内部接口 `RuleLine` / `RuleSection` 从 lobby 迁移到组件。
- 组件内部：
  - `const props = defineProps<...>(); const emit = defineEmits<...>(); const store = useGameStore();`
  - `const mode = computed(() => findModeByKey(props.modeKey));`
  - `ruleSections` 计算逻辑从 lobby 原样迁移（`mode?.id === GAME_META.mahjong.id ? buildMahjongRuleSummary(store.mahjongRulesByVariant[mode.variant ?? DEFAULT_MAHJONG_VARIANT], mode.variant ?? DEFAULT_MAHJONG_VARIANT) : mode?.description`；`description` 缺失 ⇒ `[]`；`\n\n` 分段、`【】` 标题、`· ` bullet）。
  - 模板：`<view v-if="mode" class="rule-dialog" :class="`${prefix}__rule-dialog`" @click="emit('close')">` → 面板 `class="rule-panel" :class="`${prefix}__rule-panel`" @click.stop`；标题 `class="rule-title" :class="`${prefix}__rule-title`"` 文本 `{{ mode.name }} 玩法介绍`；关闭按钮 `class="btn btn--small rule-close" :class="`${prefix}__rule-close`"` 文本「关闭」；正文 `class="rule-body" :class="`${prefix}__rule-body`"`，内部 section/line/bullet 类同样双类名（`rule-section` + `${prefix}__rule-section` 等，保证既有 `.lobby__rule-*` 选择器成立）。
  - `<style scoped lang="scss">` 完整自持：迁移原 lobby `.lobby__rule-dialog/.lobby__rule-panel/.lobby__rule-head/.lobby__rule-title/.lobby__rule-body/.lobby__rule-section/.lobby__rule-section-title/.lobby__rule-line/.lobby__rule-bullet/.lobby__rule-bullet-dot/.lobby__rule-bullet-text` 的样式到静态 `rule-*` 类（保留 `border-left: 4px solid $ftl-color-gold` 等，符合令牌纪律）；`.rule-close` 必须 `@include ftl-btn;` + `flex: 0 0 auto; margin: 0; min-height: $ftl-control-h-sm; padding: 0 $ftl-space-6; border-color: $ftl-color-night-soft; background: transparent; background-image: none; color: $ftl-color-on-primary; font-size: $ftl-font-sm; line-height: 1.2;`（`&::after` 由 mixin 提供，组件源码无需也不应手写）。
- lobby.vue 改动：
  - import `GameRuleDialog`；删除本地 `RuleLine/RuleSection/ruleSections`、规则弹层模板块、规则弹层样式、不再使用的 `buildMahjongRuleSummary` import（避免 `noUnusedLocals`）。
  - 保留 `ruleOpen`、`ruleModeKey`、`currentRuleMode`、`openRule`（仍调用 `refreshMahjongRules`）、`closeRule`；新增 `const currentRuleKey = computed(() => ruleModeKey.value ?? "");`。
  - 模板改为 `<GameRuleDialog v-if="ruleOpen && currentRuleMode" :mode-key="currentRuleKey" prefix="lobby" @close="closeRule" />`。

**Steps（TDD）**
1. 写 `test/game-rule-dialog.test.ts`（红）：
   - 每个用例 `const pinia = createPinia(); setActivePinia(pinia);` + `mount(GameRuleDialog, { props: {...}, global: { plugins: [pinia] } })`。
   - `modeKey:'doudizhu', prefix:'lobby'`：根 `.lobby__rule-dialog`、标题含「斗地主 玩法介绍」、正文含「王炸」；点遮罩 emit close 一次；点面板不 emit；点 `.lobby__rule-close` emit close 一次。
   - `prefix:'game'` + `modeKey:'mahjong:xlch'`：根 `.game__rule-dialog`、标题含血流成河、正文含「胡牌后不离场」（静态 fallback 即可，动态规则由 Task 5 测）。
   - 无效 modeKey ⇒ 不渲染根节点（`find('.rule-dialog').exists() === false`）。
   - 源码断言（剥注释 `<style>`，兼容 mixin 展开）：组件 `<style>` 含 `@include ftl-btn`；含 `.rule-close` 规则且其中含 `min-height: $ftl-control-h-sm`、`background: transparent`、`background-image: none`、`color: $ftl-color-on-primary`；不要求组件源码出现 `&::after`（它在 `uni.scss` 的 mixin 里）。
2. 运行确认红（组件不存在 / 不满足）。
3. 实现组件 + 迁移 lobby。
4. 跑绿：`test/game-rule-dialog.test.ts`、`test/lobby-modes.test.ts`、`test/mahjong-rules-intro.test.ts`、`test/ui-tokens.test.ts`、`test/page-stack.test.ts`、`test/history-records.test.ts`。
5. 提交：`refactor(client): 抽出共享玩法规则弹层组件`。

---

## Task 5：开始游戏页顶栏「规则 / 战绩」

**Files**
- `apps/client/src/pages/game/game.vue`
- `apps/client/test/game-page-entries.test.ts`（新建）

**Scaffold**
- `installUniStub()`；`setActivePinia(createPinia())`；`localStorage.clear()`；`store.setClientConfig(...)` 写入含 `games`（ddz/pdk/mahjong variants + 规则视图）的配置；`store.setActiveMode/setSelectedBaseScore`；`useAuthStore().navigate('game')`；**随后 `uni.resetCalls()`**；在此之后安装 `vi.spyOn(auth, 'navigate')`（预导航本身会 reLaunch 并写 page，不能算进断言）；stub fetch 按 URL 分流：`/config` 计数、`/card-counter/status`、`/rooms`；`startGameSession(() => new FakeSocket())`；mount `GamePage` 并记录 wrapper；`afterEach`：`wrapper?.unmount(); stopGameSession(); clearSession(); vi.restoreAllMocks(); vi.unstubAllGlobals();`。
- 注意：`/config` 初始计数应断言为 0（页面挂载只发 `/rooms` 与 `/card-counter/status`，不发 `/config`）；每次点击规则后 `await flushPromises()` 让 `refreshMahjongRules` 的模块级单飞 Promise 落定（`finally` 清 Map），避免跨用例复用在途 Promise。

**Steps（TDD）**
1. 写测试（红）：
   - 顶栏：`.game__bar .game__rule-open` 文本「规则」、`.game__bar .game__history-open` 文本「战绩」；`.game__bar .btn { margin: 0; }` 源码仍在。
   - 规则弹层：点规则 ⇒ `.game__rule-dialog` 存在、`.game__rule-title` 含当前玩法名、`.game__rule-body` 含规则关键字（斗地主「王炸」）；spy `auth.navigate` 未调用、`uni.calls.reLaunch` 为空；点 `.game__rule-close` 关闭；再开点遮罩关闭；点面板不关闭。
   - 不同玩法/变体：麻将夹具给 xzdd 与 xlch 两套不同 `mahjongRulesClientView`（不同 `fanCap`/番表）；先设 activeMode mahjong xzdd 打开规则显示血战番表文案，关闭后切 xlch 再开显示血流番表文案，互不串用。
   - 刷新门控：麻将打开规则 `await flushPromises()` ⇒ `/config` 请求恰 +1，关闭不增；非麻将（`setActiveMode('doudizhu')` 且残留 `setActiveVariant('xlch')`）打开规则 ⇒ `/config` 不增（负对照）。
   - 非法 activeModeKey：`store.setActiveMode('nope')` 后挂载/打开规则 ⇒ 标题回落默认玩法「斗地主 玩法介绍」、正文含「王炸」，不出现死按钮。
   - 战绩：点 `.game__history-open` ⇒ `uni.calls.navigateTo` 恰为 `['/pages/history/history']`；`auth.page==='game'`；读 `pages.json` 展开 `pages` + `subPackages`（`'/'+p.path`、`'/'+sp.root+'/'+p.path`）断言包含该路径。
   - 匹配中：`store.setMatching(true)`（重新挂载或 `await nextTick`），`.game__history-open` 有 `disabled` 属性；触发点击后 `navigateTo` 仍为空；`.game__rule-open` 点击仍能打开弹层。
2. 运行确认红。
3. 实现 `game.vue`：
   - import `GameRuleDialog`（`../../components/GameRuleDialog.vue`）、`refreshMahjongRules`（并入现有 `../../composables/useClientConfig` import）；已有 `GAME_META`、`DEFAULT_MAHJONG_VARIANT`、`modeKeyOf`、`findModeByKey` 等确认无重复/未使用。
   - `const ruleOpen = ref(false);` `const ruleModeKey = computed(() => modeKeyOf(mode.value));`
   - `function openRule(): void { if (mode.value.id === GAME_META.mahjong.id) void refreshMahjongRules(mode.value.variant ?? DEFAULT_MAHJONG_VARIANT); ruleOpen.value = true; }`
   - `function openHistory(): void { if (matching.value) return; uni.navigateTo({ url: "/pages/history/history" }); }`（防御与 disabled 双保险）
   - 顶栏 `.game__bar` 加两个按钮：`<button type="button" class="btn btn--small game__rule-open" @click="openRule">规则</button>`、`<button type="button" class="btn btn--small game__history-open" :disabled="matching" @click="openHistory">战绩</button>`（插在返回大厅/记牌器之间或之后均可，`.game__match button` 不受影响）。
   - 模板尾部加 `<GameRuleDialog v-if="ruleOpen" :mode-key="ruleModeKey" prefix="game" @close="ruleOpen = false" />`。
4. 跑绿：`test/game-page-entries.test.ts`、`test/lobby-modes.test.ts`、`test/game-page-variant.test.ts`、`test/friend-room-gate.test.ts`、`test/auth-ui-wiring.test.ts`、`test/connection-dead.test.ts`、`test/card-counter-gate.test.ts`。
5. 提交：`feat(client): 开始游戏页顶栏增加规则与战绩入口`。

---

## Task 6：好友房弹层双栏 / 规则分组折叠 / 重置

**Files**
- `apps/client/src/pages/game/game.vue`
- `apps/client/test/game-friends-layout.test.ts`（新建）

**Scaffold / 夹具**
- `mount(GamePage, { global: { plugins: [pinia] } })`；`store.setClientConfig(...)` 写 sx 变体为默认、可玩；`store.setActiveMode('mahjong','sx')`；`store.setSelectedBaseScore(15)`；stub fetch 返回 `/card-counter/status`、`/rooms`、POST `/rooms` 成功；`startGameSession(() => new FakeSocket())`；记录 wrapper，`afterEach` 清理（见公共纪律）。
- 夹具规则：`const sxView = mahjongRulesClientView(parseMahjongRules({ preset:'shanxi', sx:{ tingMode:'required', lackMode:'requireOne', drawWallStacks:5, gangScores:{ melded:2, added:3, concealed:4 } } }))`（确认合法：`baopaiMode` 缺省 `none` 与 `tingMode:'required'` 共存允许）；`mahjongRulesByVariant: { sx: sxView }`，其余按 `mahjong-sx-client.test.ts` 的 `sxClientConfig` 结构（4 项 import 对齐）。
- 读取 DOM 表单值用 `(el as HTMLInputElement|HTMLSelectElement).value`（字符串）；创建 payload 断言用 JSON body 的数字。

**Steps（TDD）**
1. 写测试（红）：
   - 打开好友房（按钮文本「好友房」）：`.game__friends-body` 存在，含 `.game__create-col` 与 `.game__join-col`；两栏标题文本含「创建房间」「加入房间」；`.game__create-room` 是 `button` 且含 `.btn`、`.btn--primary`，位于 `.game__create-col` 内；`.game__join`/`.game__rooms` 位于 `.game__join-col`。
   - 折叠：打开弹层后 `[data-field="gangScores.melded"]` 不在 DOM；`.game__sx-advanced-toggle` 文本「展开高级数值」；点击后出现、文本「收起高级数值」、`aria-expanded="true"`；改值后收起再展开值保留。
   - 创建 payload：**先点 toggle 展开高级区**，改 `lackMode='none'`、`gangScores.melded='4'`、`multipliers.selfDraw='3'`；点创建 ⇒ POST body `sxRules` 含数字 `4`/`3` 及夹具其余值；不含 `fanTable`/`claimWindowMs`。
   - 重置：打开后先设置 `baopaiMode='notReadyPaysAll'`（需 `tingMode` 为 required），再 `tingMode` → `'none'`（包牌清空）、`lackMode` → `'none'`、`drawWallStacks` → `'9'`、展开高级后 `gangScores.melded` → `'5'`；负对照：未点重置前 DOM 值保持编辑值；点 `.game__sx-reset` 并 `await flushPromises()`（必要时 `await nextTick()`）⇒ DOM 值恢复 `tingMode==='required'`、`lackMode==='requireOne'`、`drawWallStacks==='5'`、`gangScores.melded==='2'`（区分夹具全局规则 vs `DEFAULT_SX_RULES` 的 `none/none/7/1`）。
   - 非 sx：`store.setActiveMode('mahjong','xzdd')` 后打开好友房 ⇒ `.game__sx-rules`/`.game__sx-reset`/`.game__sx-advanced-toggle` 都不存在。
   - 源码布局断言（剥注释 `<style>`，正则容忍空白）：`.game__friends-body` 含 `grid-template-columns:\s*minmax\(\s*0\s*,\s*1\.2fr\s*\)\s*minmax\(\s*0\s*,\s*1fr\s*\)`；`.game__meta` 含 `flex-wrap:\s*wrap`；`.game__sx-grid.game__sx-grid--advanced` 含单列 `grid-template-columns`；`.game__create-actions` 含 `width:\s*100%`；`.game__friends-panel` 含 `width:\s*1120px` 与 `max-width:\s*100%`；既有锚点 `.game__friends-open--matching` 仍 `visibility: hidden` 且无 `display: none`；正/负对照样本。
2. 运行确认红。
3. 实现 `game.vue`：
   - script：`const sxAdvancedOpen = ref(false);`；`watch([friendsOpen, isSxActive], ...)` 打开且 sx 时 `resetSxRulesForm(); sxAdvancedOpen.value = false;`。
   - 模板：按 spec D4 重排好友房弹层（保留全部既有类/`data-field`/文案/列表模板/空态 `finished-text="暂无房间"`）；高级区 `v-if="sxAdvancedOpen"` 的 `.game__sx-grid.game__sx-grid--advanced`；标题行 `.game__sx-title-row`（标题 + `.game__sx-reset` 按钮「重置」）；toggle 按钮 `.game__sx-advanced-toggle` 带 `:aria-expanded="sxAdvancedOpen"`；创建按钮 `class="btn btn--primary game__create-room"` 放进 `.game__create-actions`。
   - 样式：按 spec D4 添加/调整：`.game__friends-panel` `width: 1120px; max-width: 100%;`；`.game__friends-body` 双栏 grid；列容器 `min-width: 0`；`.game__create { flex-direction: column; align-items: stretch; }`；旧 `.game__create .btn { flex: 1 }` 改成 `.game__create-actions .btn { flex: 1 1 auto; margin: 0; line-height: 1.2; }`；`.game__sx-title-row` flex + `.game__sx-title { margin-bottom: 0 }`；`.game__sx-field > text { flex: 1 1 auto; min-width: 0; white-space: normal; }`；`.game__sx-grid.game__sx-grid--advanced { grid-template-columns: minmax(0, 1fr); }`（排在 `.game__sx-grid` 之后）；`.game__meta { flex-wrap: wrap; row-gap: $ftl-space-2; min-width: 0; }`；`.game__count` 允许换行。
4. 跑绿：`test/game-friends-layout.test.ts`、`test/mahjong-sx-client.test.ts`、`test/lobby-ux.test.ts`、`test/auth-ui-wiring.test.ts`、`test/game-page-variant.test.ts`、`test/notice-presentation.test.ts`、`test/card-counter-purchase.test.ts`、`test/ui-tokens.test.ts`、`test/connection-dead.test.ts`。
5. 提交：`feat(client): 好友房弹层双栏布局、山西规则分组折叠与重置`。

---

## Task 7：档位卡色调与层级

**Files**
- `apps/client/src/uni.scss`
- `apps/client/src/pages/lobby/lobby.vue`
- `apps/client/test/lobby-level-tone.test.ts`（新建）

**Scaffold**
- 配置 6 个档位（`baseScoreLevels: [{name:'一档',baseScore:15}, {name:'二档',baseScore:30}, ... 共 6 项]`，`baseScore` 互不相同；`games.doudizhu.baseScoreLevels` 同表，`freeRoomEnabled:true, goldRoomEnabled:true` 供金币场锁定用例）；挂载大厅。
- 测试帮助函数：按花括号深度配平提取「精确选择器且声明块不含逗号合并」的规则体；只分析剥注释后的 `<style>`。

**Steps（TDD）**
1. 写测试（红）：
   - 6 张 `.lobby__level` 的 class 依次含 `lobby__level--tone-1..5, tone-1`；每张卡恰有一个 `lobby__level--tone-*` 类；每张卡内存在 `.lobby__level-tone` 子元素（`aria-hidden="true"`）。
   - 同一卡共存：金币场（`store.setRoomMode('gold')`）、`entryMultiplier:10`、选 80 档、余额 200（`store.setWalletBalance(200)`）、`setSelectedBaseScore(80)` ⇒ 该卡 class 同时含对应 `lobby__level--tone-*`、`lobby__level--active`、`lobby__level--locked`。
   - 文案不变：每张卡仍 `底分 N` 等。
   - 源码断言（精确规则块）：
     - uni.scss 定义 5 个 `$ftl-color-level-tone-*` 且色值两两不同；lobby 样式引用全部 5 个令牌；
     - `.lobby__level` 自身规则块含 `position: relative`、`overflow: hidden`，其 `min-height` 公式含 `$ftl-font-xl` 与 `$ftl-font-sm` 且不含 `$ftl-font-lg`/`$ftl-font-md`；
     - `.lobby__level-tone` 规则块含 `position: absolute`、`height: 6px`；存在 `.lobby__level--tone-1 .lobby__level-tone` … `tone-5` 五条颜色规则，分别引用 5 个令牌；
     - `.lobby__level-name` 为独立规则块（不再与 `.lobby__mode-name` 合并）且含 `$ftl-font-xl`；`.lobby__level-base` 含 `$ftl-font-sm`；
     - 选中态颜色规则存在（`.lobby__level--active .lobby__level-name` / `.lobby__level-base` 使用 `$ftl-color-gold-light`）；
     - `.lobby__level-list` 精确规则块仍含 `flex-wrap: wrap` 且无 `overflow-x: auto`；
     - 正/负对照：删掉某 tone 映射或把 min-height 改回旧字号令牌的合成样本必须被同一检查判红。
2. 运行确认红。
3. 实现：
   - uni.scss 新增 5 个色调令牌（注释用「档位色调」，避免「底分/倍数」）。
   - lobby.vue 模板 `v-for="(lv, index) in store.activeLevels"`，`:class` 加 `` `lobby__level--tone-${(index % 5) + 1}` `` 并在对象里保留 active/locked；卡片内首个子元素 `<view class="lobby__level-tone" aria-hidden="true" />`。
   - CSS：`.lobby__level` 加 `position: relative; overflow: hidden;`；`.lobby__level-tone` 绝对定位顶条；`.lobby__level--tone-N .lobby__level-tone { background: $ftl-color-level-tone-N; }`；拆分 `.lobby__mode-name`（保持原样）与 `.lobby__level-name`（`$ftl-font-xl`、700、白色）；`.lobby__level-base`（`$ftl-font-sm`、白色 85%）；need/fee 白色 75%；选中态覆盖为金色系；min-height 用新 tokens 重算。
4. 跑绿：`test/lobby-level-tone.test.ts`、`test/lobby-modes.test.ts`、`test/lobby-ux.test.ts`、`test/base-score-selection.test.ts`、`test/ui-tokens.test.ts`、`test/page-stack.test.ts`、`test/history-records.test.ts`、`test/wallet-entry.test.ts`、`test/table-hud.test.ts`。
5. 提交：`feat(client): 大厅档位卡色调与视觉层级`。

---

## Task 8：全量验证与收尾

1. `corepack pnpm -C apps/client test`（全量客户端）。
2. `corepack pnpm -C apps/client run lint`（vue-tsc）。
3. 若时间允许：根 `corepack pnpm test` / `corepack pnpm lint`（确认无跨包影响）。
4. 自查 `git status`：只应有本批改动 + 原有 `AGENTS.md`；确认无临时文件。
5. 交付前做一次代码审查（独立 reviewer），Critical/Important 修完后补测试、重跑受影响测试与客户端全量验证，再提交修复。
6. 文档收尾：在本计划勾选任务状态、补「计划审查记录」（已在本文件末尾）；若实现中有偏离，登记偏差；不修改工作区原有 `AGENTS.md`。
7. 观感复核说明：在交付报告中如实说明哪些观感项（1120px 双栏、玩法主题色、档位色条）仅有机械判据、尚需真机/浏览器截图走查（本机可尝试 H5 构建 + 浏览器截图，若环境允许则附证据，否则登记）。

## 验证命令清单

```bash
# 单文件（开发期）
corepack pnpm -C apps/client test test/<file>.test.ts
# 客户端全量
corepack pnpm -C apps/client test
# 类型检查
corepack pnpm -C apps/client run lint
# 关键门禁
corepack pnpm -C apps/client test test/source-boundary.test.ts test/ui-tokens.test.ts test/art-slots.test.ts test/asset-budget.test.ts test/uni-api-access.test.ts test/animations.test.ts test/copy-coverage.test.ts
```

## 计划审查记录

2026-12-19 计划对抗审查（独立 reviewer，结论：修订后可开工）：

| 级别 | 发现 | 处置 |
|---|---|---|
| 阻断 1 | Task 3 `modeKeyOf(store)` 未定义/类型错误 | 已改为 `const key = store.activeModeKey;` 并同步 spec §4.2/§4.3 |
| 阻断 2 | Task 4 组件测试未建立 Pinia | 已在 Task 4 测试步骤明确每例 `createPinia/setActivePinia` + `global.plugins:[pinia]` |
| 阻断 3 | `GameRuleDialog` 缺 import 清单；`&::after` 断言误红；源码断言需剥注释 | 已补组件 import/内部接口清单；删除 `&::after` 字面断言；源码断言改剥注释 `<style>` |
| 阻断 4 | Task 5 预导航污染 `reLaunch` 断言 | 已改为预导航后 `uni.resetCalls()` 且在预导航后安装 spy，断言前后不变 |
| 阻断 5 | `pages.json` 历史页在 `subPackages`，原文不含连续路径 | 已改为展开 `pages` + `subPackages` 后断言 |
| 高 6 | Task 2 stubGlobal 污染后续用例 | 已补 beforeEach/afterEach 还原 globals |
| 高 7 | 存储清洗 NaN/Infinity 不可构造 | 已改为 `"15"` / `1e999` / `null` 等可构造输入及写入侧校验用例 |
| 高 8 | Task 3 竞态/重试夹具可能假绿、spy 时机 | 已明确夹具可玩性、保存偏好与点击不同键、spy 安装时机、deferred stub |
| 高 9 | 非麻将档位表在 `games.pdk` 而非顶层 | 已明确夹具结构与断言 |
| 高 10 | 缺未知玩法键 / 新手用例 | 已补 |
| 高 11 | `prefsPending` 初始化与设计不一致 | 已统一为 setup 恒 `true`，空 `lastModeKey` 在 apply 内 early return |
| 高 12 | 主题样式规则顺序/特更度风险 | 已要求复合选择器写在 fallback 之后，测试断言选择器与色值互异 |
| 高 13 | 6 卡夹具字段不全 | 已写全 `games.*` 与 `variants` 非空档位要求与顺序 |
| 高 14 | 麻将规则刷新单飞影响计数断言 | 已要求每次打开后 `await flushPromises()` 并断言初始 `/config` 计数为 0 |
| 高 15 | matching interval 泄漏 | 已要求用例记录并 `unmount()`；disabled 断言补属性检查 |
| 高 16 | 好友房夹具应包装 `mahjongRulesClientView`；先展开再编辑；DOM 字符串/数字口径 | 已写明 |
| 高 17 | `.game__create .btn` 误伤 / 高级 grid 顺序 / 标签换行 | 已改为 `.game__create-actions .btn`、复合选择器排后、标签 flex/min-width |
| 高 18 | Task 7 源码断言命中合并规则/嵌套截断 | 已要求深度配平精确提取、拆分 `.lobby__level-name` |
| 高 19 | 同卡 active+locked+tone 构造；uni-button 伪元素风险 | 已改真实子元素 `.lobby__level-tone`，补同卡共存用例 |
| 高 20 | 缺正负对照 / 正则空白脆弱 | 已补正负对照与容忍空白正则 |
| 高 21 | 回归清单遗漏挂载两页的测试 | 已扩充各任务跑绿清单 |
| 低 1–9 | token 注释/`content`、面板 max-width、非 sx 分支、写入校验、类型收窄、`openHistory` 防御、文档收尾与观感复核、touched 位置、色值互异 | 已逐条并入约束/步骤与测试说明 |

结论：阻断与高优先项均已处置，可按 Task 1 → Task 7 顺序开工。

## 代码审查记录（2026-12-19，独立 reviewer）

结论：需修复后交付 → 已全部处置（Critical 0；Important 2；Minor 4）。

| 级别 | 发现 | 处置 |
|---|---|---|
| Important I1 | 恢复偏好时 `lastBaseScore` 缺失/失效调用 `repairSelectedBaseScore()`，旧会话残留值若恰好命中新玩法非第一档会被保留（如旧 15 + pdk 档位 [5,15] ⇒ 仍 15） | Task 3 改为 `else if (levels.length > 0) setSelectedBaseScore(levels[0].baseScore)`；撤回 `repairSelectedBaseScore` 导出（最终无 `useClientConfig.ts` 改动）；补「重叠档位」回归用例；同步 spec/plan 表述 |
| Important I2 | 写入侧校验测试恒真（读侧清洗掩盖写入校验被删；NaN 经 JSON 变 null；缺非空前置/负对照） | `lobby-prefs.test.ts` 改为先种合法偏好 + 原始存储快照对比；补 `recordLobbyEnter` 非法键 no-op 与读侧 recent 截断用例 |
| Minor M1 | `.game__sx-advanced-toggle` 的 `margin-top` 被 `.game__friends .btn:not(.btn--primary)` 的 `margin: 0` 覆盖 | 增加 `.game__friends .game__sx-advanced-toggle` 复合选择器覆盖 |
| Minor M2 | `GameRuleDialog` 关闭按钮缺旧 `.btn` 的 hover/active/transition/backdrop-filter 反馈 | `.rule-close` 补齐 `backdrop-filter`、`transition` 与 hover/active 反馈 |
| Minor M3 | 计划状态/审查记录未更新、偏差未登记 | 已更新任务状态、spec/plan 措辞与审查记录 |
| Minor M4 | 测试卫生：缺 selectSession / 被拦截底分点击 touched 用例；关闭/未知玩法前置判别力弱；GameRuleDialog wrapper 未 unmount | 补 2 条配置在途交互竞态用例；关闭/未知用例预置 store 非默认状态证明修复链生效；组件测试 afterEach 统一 unmount |

审查复核：受影响测试 47 passed；客户端全量 2205 passed / 2 skipped；`corepack pnpm -C apps/client run lint` 通过。已知既有环境问题：`test/app-endpoint.test.ts`（0 tests，transform `SyntaxError`，未改动文件；`node --check scripts/build-app.mjs` 与 Node 直接 import 均正常），非本批回归。
