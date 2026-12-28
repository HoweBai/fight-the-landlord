# 实现计划：体验优化批（登录滚动 / 规则介绍 / 最近玩过 / 玩家提示）

设计依据：`docs/superpowers/specs/2026-12-29-ux-polish-rules-recent-prompts-design.md`

## Global Constraints
- 日常开发在 `dev` 分支；每个任务一个 commit，消息末尾 `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。
- 纯展示/本地存储/文案改动：不改规则判定、不改协议字段、不新增定时器/时钟（牌桌区不新造时钟闸）。
- 规则展示：不改 `rule-display.ts` 锚定的 DDZ/PDK `·` 行；新 `- ` 明细行由 `rule-sections.ts` 解析。
- 保留双写锚点：`.rule-detail` + `${prefix}__rule-detail`。
- 客户端验证：`pnpm -C apps/client test`、`pnpm -C apps/client run lint`
- 协议验证：`pnpm -C packages/protocol test`（如 dist 被引用则先 `pnpm -C packages/protocol build`）
- room-service 验证：`pnpm -C packages/room-service test`
- TDD：每任务先写/改失败断言 → 跑红 → 最小实现 → 跑绿 → 提交。

---

## Task 1 登录/注册页：左侧固定、仅右侧面板滚动

**Files**
- `apps/client/src/pages/login/login.vue`
- `apps/client/test/login-layout.test.ts`

**Steps**
1. 在 `login-layout.test.ts` 增加源码级断言（扫描 `src/pages/login/login.vue`）：
   - `.login` 规则含 `overflow:\s*hidden`，且不含 `overflow-y:\s*auto`；
   - `.login__panel` 规则含 `overflow-y:\s*auto` 与 `max-height:\s*calc\(`；
   - 源码定义 `$login-panel-top` 常量，且 `top` 与 `max-height` 两处都引用它（防止魔法数双写漂移）。
2. 跑 `pnpm -C apps/client test -- login-layout.test.ts` 确认红。
3. 改 `login.vue` 样式：
   - `style` 顶部定义 `$login-panel-top: 76px;`；
   - `.login`：`overflow-y: auto;` → `overflow: hidden;`；
   - `.login__panel`：`top: 76px;` → `top: $login-panel-top;`，新增
     `max-height: calc(100% - #{$login-panel-top} - #{$ftl-space-6});`
     `overflow-y: auto;`
     `overscroll-behavior: contain;`
4. 跑 `pnpm -C apps/client test -- login-layout.test.ts login-screen.test.ts` 至绿；提交。

---

## Task 2 规则弹层：结构化明细渲染 + 范围标签简化

**Files**
- 新增 `apps/client/src/game/rule-sections.ts`
- 新增 `apps/client/test/rule-sections.test.ts`
- `apps/client/src/components/GameRuleDialog.vue`
- `apps/client/test/game-rule-dialog.test.ts`（scope 标签断言先更新为新值）

**Interfaces（rule-sections.ts）**
```ts
export interface RuleBullet { readonly type: 'bullet'; readonly content: string; readonly details: readonly string[] }
export interface RuleText { readonly type: 'text'; readonly content: string }
export type RuleBlock = RuleBullet | RuleText;
export interface RuleSection { readonly title: string; readonly lines: readonly RuleBlock[] }
export function parseRuleDescription(description: string): RuleSection[];
```
- 分段 `\n\n+`；段首 `【标题】` 才收；`· ` 行 → bullet（去 `·` 前缀）；紧随其后的 `- ` 行 → 追加到前一个 bullet 的 `details`；无前置 bullet 的 `- ` 行容错为 `text`（去掉 `- ` 前缀）；其他非空行 → `text`。
- 旧无 `- ` 文本解析行为与现实现一致（内容去 `·` 前缀/trim）。

**Steps**
1. 写 `rule-sections.test.ts`（红）：基础段/节、bullet+detail 归组、多明细、前置 `- ` 容错、标题缺失段忽略、旧格式回归。
2. 写 `game-rule-dialog.test.ts` 新增/修改断言（红）：
   - scope 标签：`全局配置`、`本房规则`、`本局规则`、`通用规则说明`；
   - 现有全部旧标签断言同步更新（含 `more-menu.test.ts`、`friend-room-rules.test.ts` 的旧标签；负向断言改为新标签防恒真）；
   - `.rule-detail` 渲染断言放 Task 3（Task 2 时真实描述尚无 `- ` 行，不能在此强行变绿）。
3. 实现 `rule-sections.ts`，`GameRuleDialog.vue` **删除**本地 `RuleLine/RuleSection` 类型与内联解析（`noUnusedLocals` 防未使用符号），改用该解析器，模板按联合类型渲染 bullet + details，新增 `.rule-detail` 样式（左缩进 24px、字号 `$ftl-font-sm`、弱化色、行高 1.6，双写 `${prefix}__rule-detail`）。
4. 更新 `SCOPE_LABEL`：`view: '本局规则'`, `room: '本房规则'`, `global: '全局配置'`, `static: '通用规则说明'`。
5. 跑 `pnpm -C apps/client test -- rule-sections.test.ts game-rule-dialog.test.ts friend-room-rules.test.ts more-menu.test.ts` 至绿；提交（此时 task 3 的文案尚未改，测试用旧文案，需保证 parser 兼容）。

---

## Task 3 规则文案：去机器人 / 去「当前」/ 可读性重排

**Files**
- `packages/protocol/src/mahjong/rule-summary.ts`
- `packages/protocol/src/mahjong/rule-summary.test.ts`
- `packages/protocol/src/mahjong/ermj-protocol.test.ts`
- `apps/client/src/gameModes.ts`
- `apps/client/src/pages/game/game.vue`（`playerCountHint` 文案）
- 客户端受影响测试：`pdk-rules-text.test.ts`、`game-player-count-ui.test.ts`、`mahjong-rules-intro.test.ts`、`lobby-modes.test.ts`、`game-rule-dialog.test.ts`、`friend-room-rules.test.ts`、`game-page-entries.test.ts`

**Steps**
1. 先改测试断言/新增断言（红）：
   - 全量 `GAME_MODES` description + `buildMahjongRuleSummary` 各变体 + 静态摘要不含「机器人」；
   - `MAHJONG_RULE_SUMMARY` 等动态标题用 `流程设置`、`山西麻将设置`、`推倒胡设置`、`二人麻将设置`（不再含 `当前流程设置` / 当前 XX 设置）；
   - `buildScoringSection` 每个番种主行与 `- ` 明细行分行（`平胡 1 番（×1）` 与 `任意合法胡牌型` 不在同一行；明细行以 `- ` 开头；`未启用：` 保持 `·` 行）；
   - 保留既有规则事实子串：`封顶 N 番（×M）`、`清七对 5 番（×16）`、`每杠 +1 番`、`天胡 6 番`、`清一色 表值 8 番 / 封顶后 ×16`、`计分方式：加法番表`、`自摸：番 +2`、`自摸：每家多付 1×底`、`平胡：表值为 0，但引擎仍按兜底 1 番处理`、`最后 4 张：能胡必胡`、`最后 4 张能胡必胡`、`直杠仅点杠者付 2×底`、`默认封顶 6 番`、`报听：必须报听（上架）`、`起胡番：2 番`、`未启用：` 等。
   - `.rule-detail` 渲染断言（桌面弹层，带 `${prefix}__rule-detail` 双写锚点）加入 Task 3 的客户端测试。
   - `game.vue` 2 人提示断言不含「不补机器人」，仍含「二人竞技版」「不支持记牌器」。
2. 跑 protocol 与客户端相关测试确认红。
3. 改 `rule-summary.ts`：
   - 3 处「超时、托管、机器人共用同一套自动决策」→「超时与托管共用同一套自动决策」；
   - 标题去「当前」；`huazhuText` 去「当前配置」；无番型/加法番型提示去「当前」；静态计分首行 `默认口径，实际以房间设置为准` → `默认口径`；
   - `mainLine`/`addonLine`/`noteText` 输出主行 + 续行 `- ` 明细；`buildScoringSection` 顶部拆为 `· 计分方式：…`、`· 底番 …；封顶 … 番（×…）`、`· 自摸：…`；
   - `MAHJONG_DEFAULT_SCORING` 拆条并加 `- ` 明细（保留上述短语）；`MAHJONG_TDH_SCORING_SECTION` 拆分牌型分组；`buildHzSettingsSection`（红中规则）与 `MAHJONG_SX_SCORING_SECTION` 的分号长句同步拆成短行/明细；
   - `buildFlowSection`/SX/TDH/ERMJ 设置段把分号长句拆成独立 `·` 短行。
   - 不改 `rule-display.ts` 锚定的 DDZ/PDK 行；PDK 仅删超时段的机器人分句，DDZ 仅改「二人场不补机器人、不开记牌器」行。
4. 改 `gameModes.ts` 两处机器人措辞、`game.vue` 人数提示。
5. 同步客户端旧断言（`当前流程设置`→`流程设置`，`全局配置（按最近配置）`→`全局配置` 等），跑：
   - `pnpm -C packages/protocol test`
   - `pnpm -C apps/client test -- pdk-rules-text.test.ts game-player-count-ui.test.ts mahjong-rules-intro.test.ts lobby-modes.test.ts game-rule-dialog.test.ts friend-room-rules.test.ts game-page-entries.test.ts rule-display.test.ts`
   至绿；提交。

---

## Task 4 「最近玩过」改为真正进牌桌/开局记录

**Files**
- `apps/client/src/net/storage.ts`
- `apps/client/src/pages/lobby/lobby.vue`
- `apps/client/src/composables/useGameSession.ts`
- `apps/client/src/pages/game/game.vue`
- `apps/client/src/pages/table/table.vue`
- 测试：`apps/client/test/lobby-prefs.test.ts`、`lobby-mode-families.test.ts`、新增/扩展 `useGameSession`/牌桌相关测试（可放 `lobby-prefs.test.ts` 或新 `recent-play.test.ts`）

**Steps**
1. 先改/加测试（红）：
   - `recordLobbyEnter` 不再写 `recentModeKeys`（精确对象断言更新）；
   - `recordRecentPlay` 最新在前/去重/最多 3/非法 key no-op/账号隔离，且**保留**既有 `lastModeKey`/`lastBaseScore`；
   - 大厅点底分卡进入 game 页后 `recentModeKeys` 为空（`lastModeKey`/`lastBaseScore` 仍写入）；
   - `room.matched` 后 join 成功才记录对应玩法（含麻将变体）；join 失败不记录；
   - 手动 `room.join` 成功后记录（等待房也记）；
   - 牌桌收到 `view`（**含挂载前已存在的 view**，`immediate`）记录 view 的 gameType/variant；重复 state_update 不重复写入；
   - `activeModeKey` 与权威来源不一致时（等待房无 view / 多端）不误记。
2. 实现：
   - `recordLobbyEnter` 移除 recent 更新；新增 `recordRecentPlay(userId, modeKey)`：更新 `recentModeKeys` 时从 `loadLobbyPrefs(userId)` 读回并**保留** `lastModeKey`/`lastBaseScore`；
   - `lobby.vue` `enterLevel` 移除本地 recent 更新；
   - `useGameSession.ts`：不在 `onRoomMatched` 记；改为 `joinMatchedRoom` 的 `room.join` ack `code === 0` 之后，用 payload 权威 `gameType`/`variant`（payload 缺 `gameType` 不凭空猜，跳过记录；`variant` 缺省 `xzdd` 仅用于麻将）调 `recordRecentPlay`；
   - `game.vue` `join()` WS ack 后记录：优先 `seated.data`（RoomInfo）的 `gameType`/`variant`，缺省回落本次解析出的 `store.activeGameType` + 麻将 `variant ?? DEFAULT_MAHJONG_VARIANT`；
   - `table.vue`：派生 `computed` modeKey 字符串（仅当 `store.view` 存在，`resolveGameType` + 合法 `variant`，try/catch，解析失败返回空串）并 `watch(..., { immediate: true })` 记录非空 key；用 `lastRecorded` 防每次 `state_update` 重复写 localStorage。
3. 跑 `pnpm -C apps/client test -- lobby-prefs.test.ts lobby-mode-families.test.ts` 及新测试至绿；提交。
   - `lobby-mode-families.test.ts` 中需要最近记录的地方**保留** `recordLobbyEnter`（写 lastModeKey/baseScore）并追加 `recordRecentPlay`；`lobby-prefs.test.ts` 各处播种同理。
   - 测试需安装 uni stub 并清理存储隔离。

---

## Task 5 金币不足与其他玩家提示

**Files**
- `apps/client/src/net/copy.ts`
- `apps/client/src/pages/lobby/lobby.vue`
- `apps/client/src/pages/game/game.vue`
- `apps/client/src/pages/table/table.vue`
- `apps/client/src/stores/auth.ts`
- `apps/client/src/net/connection-copy.ts`
- `packages/room-service/src/gateway/message.router.ts`
- `packages/room-service/src/rooms/rooms.service.ts`
- `docs/client-protocol.md`
- 测试：`lobby-ux`、`auth-ui-wiring`、`source-boundary`、`base-score-selection`、`pdk-board`、`action-feedback`、`table-play-ui`、`auth-error-copy`、`auth-flow`、`connection-copy`、`connection-dead`、`connection-rejected`、`notice-single-presentation`（含 10008 旧夹具）、`game-player-count-ui`、`player-copy`、`copy-coverage`、`card-counter-purchase`、room-service `message.router.test.ts` 等

**Steps**
1. 先改/加断言（红）：
   - 客户端本地与 room-service 14003 文案为 `金币不足：该场次需要金币 ≥ <数值>`（`source-boundary` 正则改为 `/金币不足：该场次需要金币 ≥ \$\{/`）；
   - `copy.ts`：`ILLEGAL_ACTION`、`INVALID_CARDS`、`ACTION_TIMEOUT`、`CLIENT_DISABLED`、`E_ENTRY_THRESHOLD` 新文案；14001/14002/14010 进 `FIXED_COPY`（不随 serverMessage 变化），分区不变量仍成立；
   - lobby：`场次信息加载失败，请稍后重试`、`暂无可选场次`、`场次加载中…`；
   - game：`金币不足，请先补充金币`、`购买未完成，请重新购买`、`创建房间失败，未获取到房间号，请重试`；
   - table：`暂不支持该人数的斗地主/跑得快，已返回大厅`；
   - room-service 12012：`暂不支持 2 人斗地主，请更新版本后再试` / `暂不支持 2 人麻将，请更新版本后再试`；
   - auth：`${label}失败，请稍后重试`、`退出登录时网络异常，本地账号已退出`；
   - connection-copy：`连接已断开，请重新连接`；
   - `docs/client-protocol.md` 范围标签同步。
2. 实现上述文案修改；`copy.ts` 将 E_INSUFFICIENT_FUNDS/E_ACTION_CONFLICT/E_CARD_COUNTER_REQUEST_CONFLICT 从 `FALLBACK_COPY` 挪入 `FIXED_COPY`（`COPY_SETS` 自动派生，检查 `copy-coverage` 与任何硬编码断言）。
3. 跑定向测试：
   - `pnpm -C apps/client test -- action-feedback.test.ts auth-error-copy.test.ts auth-flow.test.ts connection-copy.test.ts connection-dead.test.ts connection-rejected.test.ts notice-single-presentation.test.ts table-play-ui.test.ts pdk-board.test.ts game-player-count-ui.test.ts lobby-ux.test.ts auth-ui-wiring.test.ts base-score-selection.test.ts source-boundary.test.ts card-counter-purchase.test.ts player-copy.test.ts copy-coverage.test.ts`
   - `pnpm -C packages/room-service test -- message.router.test.ts`
   至绿；提交。

---

## Task 6 全量验证与代码审查

1. `pnpm -C packages/protocol build && pnpm -C packages/protocol test`
2. `pnpm -C apps/client test`、`pnpm -C apps/client run lint`
3. `pnpm -C packages/room-service test`
4. 独立 reviewer 审 `dev` 基线..HEAD 全量 diff，对照 spec/plan 逐条核对；Critical/Important 修复并补测试。
5. 确认工作区干净；推 `dev`；`bash scripts/deploy/deploy-dev.sh` 部署测试服；确认后合 `master` 触发权威轮（按用户明确授权）。

## 计划审查记录（2026-12-29）
- 独立 reviewer 审查计划，结论「方向可行，需修订后实施」。
- **阻断 1（Task2 无法独立变绿）**：采纳，`.rule-detail` 渲染断言移到 Task3。
- **阻断 2（漏改旧 scope 标签测试）**：采纳，`more-menu.test.ts`、`friend-room-rules.test.ts` 并入 Task2；负向断言改新标签。
- **高 3（room.matched 未进房就记录 / 缺 gameType 猜测）**：采纳，记录点移到 `joinMatchedRoom` 的 `room.join` ack code 0 之后，缺 `gameType` 跳过。
- **高 4（table watch 非 immediate / 重复写）**：采纳，派生 modeKey + `immediate: true` + 成功记录去重。
- **高 5（lobby 测试播种语义）**：采纳，保留 `recordLobbyEnter` 并追加 `recordRecentPlay`。
- **高 6（GameRuleDialog 旧本地类型/解析未删）**：采纳，删除本地 `RuleLine/RuleSection` 与内联解析。
- **低 7–9**：采纳：`recordRecentPlay` 保留 last 字段；手动 join 优先 `seated.data`；红中/山西长句同步拆分；`notice-single-presentation` 夹具同步；登录断言校验变量定义与两处引用。

## 代码审查记录（2026-12-29）
- 独立 reviewer 审 `d3a7182..e51bbd1`：无 Critical；2 项 Important、6 项 Minor。
- Important 1（牌桌等待文案含「服务端」）：已修，三处改为「已进房，等待发牌…」。
- Important 2（12012 部分服务端原文含「客户端」/内部语义）：已修 `message.router.ts` / `rooms.service.ts` 相关文案为玩家可懂表述并同步 room-service 测试。
- Minor 1（modeKeyFromView 坏形状/非法 variant）：已收紧校验（缺 roomCode/state、非法 variant 返回 null）并补单测。
- Minor 2（ERMJ 未开即时杠分仍输出流局杠分）：已改为随 `gangPayEnabled` 条件输出并补断言。
- Minor 3（去「当前」负向断言不足）：已补 `not.toMatch(/当前[^\n]*设置/)`。
- Minor 4（recent-play 测试补齐）：已补 modeKeyFromView / modeKeyFromRoomInfo 用例。
- Minor 5（注释漂移）：已更新 lobby/storage 注释。
- Minor 6（登录面板子项 flex-shrink）：已加 `.login__panel > view, .login__panel > text { flex-shrink: 0; }`。
- 复验：client 2571 passed（2 skipped）+ vue-tsc；protocol 540；room-service 1246。
