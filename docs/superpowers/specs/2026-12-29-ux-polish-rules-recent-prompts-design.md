# 体验优化批：登录页滚动 / 规则介绍 / 最近玩过 / 玩家提示（2026-12-29）

## 1. 背景与问题

- **登录/注册页**：`.login` 是 `height:100%; overflow-y:auto` 的滚动容器，左侧 `.login__brand` / `.login__hero` 是它的绝对定位子元素。注册态字段变多撑高页面后，整个 `.login` 一起滚动，左侧 logo 与主视觉跟着下移。
- **玩法规则介绍**：
  - 玩家可见规则文案中出现「机器人」（跑得快 2 处、麻将超时段 3 处、开始游戏页人数提示 1 处），暴露了机器补位机制；
  - 麻将动态「番型与倍率」是一行一个番种、说明与例子挤在同一长行，其他动态设置段也有多条分号长句，可读性差；
  - 规则弹层与麻将摘要强调「当前流程设置」「当前 XX 设置」「全局配置（按最近配置）」「本局规则（对局快照）」，配置可后台调整时这些措辞对玩家是噪音。
- **玩法大厅「最近玩过」**：目前只在**大厅点击底分卡进入开始游戏页**时本地记录（`enterLevel` → `recordLobbyEnter`），点卡后立刻返回也算「玩过」；从好友房/房间列表等真正进牌桌的路径不记录。名实不符。
- **金币不足与其他提示**：大厅本地提示与服务端 14003 都是「金币不足：该场次需要 ≥ X」，缺少「金币」名词、口语生硬；`copy.ts` 与页面还有「服务端判定」「档位表加载失败」「请求号冲突」等内部术语。

## 2. 目标与非目标

### 目标
1. 注册态页面变高时，左侧 logo/主视觉不动，仅右侧登录/注册面板内部滚动。
2. 规则介绍：去掉机器人相关措辞；长段（尤其麻将番型与倍率）结构化分层展示；去掉「当前 / 按最近配置 / 对局快照 / 房间快照」等冗余措辞。
3. 「最近玩过」= **真正进入牌桌（开局/进房）的玩法**；在大厅点击底分卡只记「上次选择」，不再记「最近玩过」。
4. 金币不足提示改为「金币不足：该场次需要金币 ≥ X」（客户端本地与大堂/服务端 14003 同形），并统一梳理玩家可见提示，去掉内部术语、改成易于理解的动作导向文案。

### 非目标
- 不改动任何规则判定、计分、匹配、金币门槛计算逻辑（仍为服务端权威 / 共用纯函数）。
- 不改动机器人补位功能本身（只改玩家可见文案）。
- 不改 admin / 服务端协议字段；只同步 14003 的 `message` 文案（协议契约只要求包含所需金额）。
- 不新增服务端「最近玩过」接口，不做跨设备同步（本次选本地记录口径 A）。
- 不重写钱包/历史页的业务流程，只梳理其中玩家可见提示文案。

## 3. 方案对比与决策

| 编号 | 问题 | 方案 | 选择与理由 |
|---|---|---|---|
| D1 | 登录页滚动 | A. 保持整页滚动，把 brand/hero 改 `position: fixed`；B. `.login` `overflow:hidden`，左侧固定，仅 `.login__panel` `max-height + overflow-y:auto` | **B**。页面在 `LandscapeStage` 固定画布内，面板自滚动范围清晰、不依赖 fixed 被 transform 捕获的边界；不改 DOM 结构，保住既有锚点。 |
| D2 | 规则长段可读性 | A. 只调 CSS 行距字距；B. 扩展 description 小型纯文本约定（`- ` 行为缩进明细），动态番表每番一行主标题 + 明细行，UI 增加 detail 样式 | **B**。仅样式无法解决「一行塞说明+例子」的扫描困难；`- ` 约定纯展示层，不改规则语义，协议/客户端解析同步。 |
| D3 | 机器人措辞 | A. 保留但弱化；B. 规则/提示中完全删除「机器人」字样，只描述「超时与托管自动决策」 | **B**（用户要求不要让玩家觉得有机器人存在）。 |
| D4 | 配置来源标签 | A. 保留「当前/快照」；B. 简化为「流程设置」「XX 麻将设置」「全局配置」「本局规则」「本房规则」 | **B**（用户要求）。 |
| D5 | 「最近玩过」口径 | A. 真正进入牌桌/开局记录；B. 保留点底分卡记录但改标签；C. 服务端历史记录 | **A**（用户选择 A）。在牌桌页挂载/拿到视图时记录；存储拆成「上次选择」与「最近玩过」两个写入函数。 |
| D6 | 金币不足文案 | 大厅本地与服务端 14003 统一为「金币不足：该场次需要金币 ≥ X」 | 用户指定文案；两边同形，测试锚点同步更新。 |
| D7 | 其他提示 | 只改金币不足；还是全量梳理玩家可见提示 | **全量梳理玩家可见提示**（用户要求「其他提示都收一遍看看」），优先清理内部术语与生硬表达，业务码/流程不变。 |

## 4. 实现设计

### 4.1 登录/注册页滚动（`apps/client/src/pages/login/login.vue`）
- `.login`：`overflow-y: auto` → `overflow: hidden`。
- `.login__panel`：增加 `max-height: calc(100% - 76px - $ftl-space-6); overflow-y: auto; overscroll-behavior: contain;`（top 76px 与底部留白按现有 `$ftl-space-6`；面板不溢出时无滚动条）。
- 左侧 `.login__brand` / `.login__hero` 保持绝对定位但父级不再滚动 ⇒ 固定不动。
- 表单字段、按钮、协议勾选仍在面板内，可完整滚动到达。
- 测试：`login-layout.test.ts` 增加源码级断言（`overflow: hidden`、面板 `max-height`/`overflow-y: auto`）；既有 DOM 锚点测试不变。

### 4.2 规则介绍
#### 4.2.1 去机器人措辞
- `apps/client/src/gameModes.ts`
  - 斗地主二人段：`· 二人场不补机器人、不开记牌器` → `· 二人场为专属双人对局，不开记牌器`
  - 跑得快超时段：`· 超时与托管使用同一套自动出牌逻辑；机器人只能看到自己的手牌和公开信息` → `· 超时与托管使用同一套自动出牌逻辑`
- `packages/protocol/src/mahjong/rule-summary.ts`
  - 3 处 `超时、托管、机器人共用同一套自动决策` → `超时与托管共用同一套自动决策`（山西段保留 `；不自动碰/杠`）。
- `apps/client/src/pages/game/game.vue` 人数提示：`二人竞技版：专属二人规则，不补机器人、不支持记牌器` → `二人竞技版：专属二人规则，不支持记牌器`。

#### 4.2.2 去掉「当前/最近配置/快照」措辞
- `GameRuleDialog.vue` `SCOPE_LABEL`：
  - `view: '本局规则'`（原「本局规则（对局快照）」）
  - `room: '本房规则'`（原「本房规则（房间快照）」）
  - `global: '全局配置'`（原「全局配置（按最近配置）」）
  - `static: '通用规则说明'` 不变
- `rule-summary.ts` 段标题：
  - `【当前流程设置】` → `【流程设置】`
  - `【当前山西麻将设置】` → `【山西麻将设置】`
  - `【当前推倒胡设置】` → `【推倒胡设置】`
  - `【当前二人麻将设置】` → `【二人麻将设置】`
- 顺带清理动态文案中的「当前」噪音（不改变判断）：
  - `huazhuText`：`按当前配置赔给未胡玩家（封顶分）` → `按配置赔给未胡玩家（封顶分）`
  - `当前未配置任何番型` → `未配置任何番型`；`当前未配置任何加法番型` → `未配置任何加法番型`；`当前版本不会触发` 保留（描述版本事实，不是配置来源）；警告 `当前配置无法胡牌` 保留（明确指向配置错误）；静态计分首行 `默认口径，实际以房间设置为准` → `默认口径`。

#### 4.2.3 长段结构化（`- ` 明细行约定）
- 解析器抽为纯函数模块 `apps/client/src/game/rule-sections.ts`（`parseRuleDescription(desc)`，独立单测）：
  - `【标题】` 段头不变；
  - `· xxx` → bullet 块；
  - `- xxx` → 挂到**前一条 bullet** 的 `details[]`（同一块内渲染，不因 `.rule-section` 的 flex gap 变成独立条目）；
  - 开头无前置 bullet 的 `- ` 行 → 容错为普通 text（不丢内容、不抛错）；旧无 `- ` 格式解析结果与现行为一致。
  - 数据结构：`{ title, lines: ({ type:'text', content } | { type:'bullet', content, details: string[] })[] }`；`GameRuleDialog.vue` 移除内联解析改用它。
- 模板：bullet 内渲染主文案 + 逐条 `.rule-detail`（双写 `${prefix}__rule-detail`）；样式左缩进（与 bullet 正文对齐，约 24px），字号 `$ftl-font-sm`，颜色较正文弱化，行高 1.6；不改动面板布局与章节导航。
- `rule-display.ts` 的 DDZ/PDK 逐行替换锚定 `·` 主行：**不得修改这些被锚定的行**；新明细行原样保留。需回归 `rule-display.test` / `pdk-rules-text.test` / `game-rule-dialog` / `friend-room-rules`，并保留非默认快照改写测试防锚点静默失配。
- 文案改写（移动静态文案与动态生成保持一致）：
  - 麻将动态 `buildScoringSection`：
    - 顶部改为独立行：`· 计分方式：…`、`· 底番 …；封顶 … 番（×…）`、`· 自摸：…`（保留测试断言的 `计分方式：加法番表`、`封顶 N 番（×M）`、`自摸：番 +2`、`自摸：每家多付 1×底` 子串）。
    - 每个番种：主行 `· 平胡 1 番（×1）` / `· 每杠 +1 番` / `· 清一色 表值 8 番 / 封顶后 ×16`；说明、例、⚠ 拆成 `- ` 明细行（保留 `平胡 1 番（×1）`、`清七对 5 番（×16）`、`每杠 +1 番`、`天胡 6 番`、`清一色 表值 8 番 / 封顶后 ×16` 等子串）。
    - `未启用：`、`预留未启用：`、`平胡：表值为 0…`、全 0 提示保持独立 `·` 行。
  - 麻将静态 `MAHJONG_DEFAULT_SCORING`：拆为「默认口径 / 主番 / 另加 / 默认流程（`- ` 明细）」；保留 `默认口径`、`默认封顶 6 番`、`最后 4 张能胡必胡`、`直杠仅点杠者付 2×底`。
  - 麻将静态 `MAHJONG_TDH_SCORING_SECTION`：牌型倍数拆为分组明细；附加倍率保留一条短句。
  - 动态 `buildFlowSection` 与 SX / TDH / ERMJ 设置段：把分号长句拆成一条一条 `·` 短行（如 `· 报听：…` / `· 缺门：…` / `· 将牌：…`），保留既有测试断言子串（`报听：必须报听（上架）`、`起胡番：2 番` 等）。
  - 静态「计分」等段落说明保持原意，只做分条与明细化，不删减规则事实。

### 4.3 「最近玩过」= 真正进入牌桌
- `apps/client/src/net/storage.ts`
  - `recordLobbyEnter(userId, modeKey, baseScore)`：语义收窄为只写 `lastModeKey` + `lastBaseScore`，**不再**改 `recentModeKeys`。
  - 新增 `recordRecentPlay(userId, modeKey)`：只更新 `recentModeKeys`（最新在前、去重、最多 3 个，沿用清洗与账号隔离）。
- `apps/client/src/pages/lobby/lobby.vue`
  - `enterLevel` 去掉本地 `recentModeKeys.value = …` 逻辑（仍调 `recordLobbyEnter` 保存上次选择/底分后跳转开始游戏页）。
- 记录点（**只用服务端权威玩法字段，绝不用 `activeModeKey` 猜测**，避免等待房/多端重连错记）：
  1. `apps/client/src/composables/useGameSession.ts` 的 `onRoomMatched(payload)`：用 payload 的 `gameType` + `variant`（缺省 `xzdd`）经 `modeKeyOf` 记 `recordRecentPlay(auth.userId, key)`（匹配成功即进入牌局）。
  2. `apps/client/src/pages/game/game.vue` 手动/建房 `join()`：WS `room.join` ack 成功后，用本次解析出的 `store.activeGameType` + `variant ?? DEFAULT_MAHJONG_VARIANT`（麻将）记一次（等待房也计入，因为已真正入房）。
  3. `apps/client/src/pages/table/table.vue`：`watch` `store.view` 的 `gameType`/`variant`（仅 view 存在时；`resolveGameType` 失败不写），覆盖**断线重连 / 冷启动恢复已有对局**；同一 key 由 storage 去重。
  - 仅进入开始游戏页、未匹配/未入房不写入；从牌桌返回大厅后重新挂载读取最新偏好显示「最近玩过」。
- 兼容：旧数据 `recentModeKeys` 读取/清洗逻辑不变；已有本地记录继续展示。

### 4.4 金币不足与其他提示
#### 4.4.1 金币不足（本地 + 服务端）
- `apps/client/src/pages/lobby/lobby.vue`：`金币不足：该场次需要 ≥ ${need}` → `金币不足：该场次需要金币 ≥ ${need}`。
- `packages/room-service/src/gateway/message.router.ts`：14003 message 同步为 `金币不足：该场次需要金币 ≥ ${needed}`。
- `apps/client/src/net/copy.ts` `E_ENTRY_THRESHOLD` 兜底：`金币不足，请先补充金币后再进入该场次`。
- 同步更新受影响的断言（`lobby-ux`、`auth-ui-wiring`、`source-boundary` 插值正则、room-service `message.router.test`）。
- **防内部串外泄**：`E_INSUFFICIENT_FUNDS`（14001）、`E_ACTION_CONFLICT`（14002）、`E_CARD_COUNTER_REQUEST_CONFLICT`（14010）从 `FALLBACK_COPY`（message-first）迁到 `FIXED_COPY`（固定玩家文案），不再透传服务端内部消息（如 `ownerId=... 余额不足：整批回滚（delta=...）`、`actionId=... 已被不同载荷使用`、`请求号冲突：请换一个新的请求号重试`）。服务端内部 message 保留（含日志/排障用的 ownerId/actionId），只改客户端展示边界；同步 `copy-coverage` / `player-copy` 相关断言。

#### 4.4.2 其他提示梳理（仅文案，行为不变）
- `apps/client/src/net/copy.ts`
  - `ILLEGAL_ACTION`：`服务端判定这手牌不合法，换一手再试` → `这手牌不符合规则，换一手再试`
  - `INVALID_CARDS`：`选中的牌无法组成合法牌型（服务端判定）` → `选中的牌不能组成合法牌型，请重新选择`
  - `ACTION_TIMEOUT`：`这一步超时了，已由服务端处理` → `这一步超时了，已自动处理`
  - `CLIENT_DISABLED`：`当前客户端已暂停服务，请稍后再试或更换客户端` → `当前版本已暂停服务，请稍后再试或升级版本`
  - `E_INSUFFICIENT_FUNDS`：`操作未成功，请稍后重试` → `金币不足，请先补充金币`
  - `E_ACTION_CONFLICT`：`操作未成功，请稍后重试` → `操作状态已变化，请稍后重试`
  - `E_CARD_COUNTER_REQUEST_CONFLICT`：`请求号冲突，请重新购买` → `购买未完成，请重新购买`
- `apps/client/src/pages/lobby/lobby.vue`
  - 浮层 `levels` 与静态失败位：`档位表加载失败，请稍后重试` → `场次信息加载失败，请稍后重试`
  - 空态：`档位表为空，暂无可用档位` → `暂无可选场次`
  - loading：`底分档位表加载中…` → `场次加载中…`
- `apps/client/src/pages/game/game.vue`
  - `金币不足` → `金币不足，请先补充金币`（记牌器购买两处）
  - `请求号冲突，请重新购买` → `购买未完成，请重新购买`
  - `创建房间失败：服务端未返回房号` → `创建房间失败，未获取到房间号，请重试`
- `apps/client/src/pages/table/table.vue`
  - `当前客户端暂不支持该人数的斗地主，已返回大厅` → `暂不支持该人数的斗地主，已返回大厅`
  - `当前客户端暂不支持该人数的跑得快，已返回大厅` → `暂不支持该人数的跑得快，已返回大厅`
- 服务端玩家可见 message 同步（12012 为 message-first，服务端原文会直达玩家）：
  - `packages/room-service/src/gateway/message.router.ts` 与 `packages/room-service/src/rooms/rooms.service.ts`：`当前客户端暂不支持 2 人斗地主，请更新客户端` → `暂不支持 2 人斗地主，请更新版本后再试`；`当前客户端暂不支持 2 人麻将，请更新客户端` → `暂不支持 2 人麻将，请更新版本后再试`。
- `apps/client/src/stores/auth.ts`
  - `${label}失败：服务端未返回会话数据` → `${label}失败，请稍后重试`
  - `服务端登出未成功，本地会话已清除` / `服务端登出失败，本地会话已清除` → `退出登录时网络异常，本地账号已退出`（两处统一）
- `apps/client/src/net/connection-copy.ts`
  - `服务端主动断开了连接。` → `连接已断开，请重新连接`
  - `连接已被服务端断开。` → `连接已断开，请重新连接`
- `docs/client-protocol.md` §规则展示契约的范围标签说明同步为 `本局规则` / `本房规则` / `全局配置` / `通用规则说明`。
- 同步更新对应单测断言（含 `auth-flow`、`connection-copy`、`connection-dead`、`connection-rejected`、`notice-single-presentation`、`table-play-ui`、`action-feedback`、`auth-error-copy` 等）。

## 5. 测试判据
- 客户端：`pnpm -C apps/client test`、`pnpm -C apps/client run lint`
- protocol：`pnpm -C packages/protocol test`（必要时先 build）
- room-service：`pnpm -C packages/room-service test`（聚焦 `message.router.test.ts`）
- 新增/更新断言：
  1. 登录页源码断言：`.login` 不滚动；`.login__panel` 自滚动且 max-height 限制。
  2. 规则文案：所有 `GAME_MODES` description 与麻将摘要/超时段不含「机器人」；弹层 scope 标签为简化文案；解析器渲染 `- ` 明细行（`.rule-detail`）；麻将动态摘要仍包含既有规则事实断言。
  3. 最近玩过：`recordLobbyEnter` 不再写 `recentModeKeys`；`recordRecentPlay` 去重/上限/最新在前；大厅点底分卡不记最近；牌桌挂载后记录当前玩法；大厅返回后展示。
  4. 提示文案：金币不足新文案在客户端本地与服务端 14003 同形；其他替换文案的既有断言更新并通过。

## 6. 错误处理与边界
- 规则描述锚点失配沿用 `rule-display.ts` fail-closed 回原文（不因新 detail 行报错；`- ` 行原样透传）。
- 「最近玩过」只用服务端权威玩法字段（`room.matched` / 手动 `room.join` 解析结果 / `store.view`），解析失败或不合法则**不写入**，绝不回落 `activeModeKey`／上次大厅选择；`userId` 为空 no-op；同一 key 去重（不会因多端重连/重复挂载产生重复条目）。
- 登录页面板在极矮画布下 max-height 自滚动，不出现按钮永远不可达；jsdom 无布局，源码断言 + 真浏览器/截图验证；`calc(100% - 76px - $ftl-space-6)` 中 SCSS 变量为 px 字面量，无单位歧义（top 76px 可抽为 `$login-panel-top` 常量避免魔法数双写）。
- 不修改 `CLIENT_ACTION` 分类；`copy.ts` 仅替换文案与将 14001/14002/14010 归入 `FIXED_COPY`，仍满足 `copy-coverage` 分区不变量。

## 7. 风险
- 修改协议包 `rule-summary.ts` 文案会影响多个客户端测试及协议测试，需逐一同步，防止漏改造成红。
- 修改 `copy.ts` 文案/分区影响单测断言，必须全仓搜索替换；旧 scope 标签的**负向断言**改后不得恒真（如 `not.toBe('本房规则（房间快照）')` 需同步成新标签）。
- 「最近玩过」改为权威记录点后，旧测试中「点底分卡即最近」需改成「点底分卡只写 lastModeKey；匹配/进房/进牌桌才写 recent」，并补等待房、变体、重连、多端、无 userId 用例，避免语义回归与假绿。
- 明细行新增样式需遵循双写锚点约定（`rule-*` + `${prefix}__rule-*`），避免 table 前缀测试漏掉。
- 服务端 12012 文案改动影响 room-service 测试与客户端 message-first 断言，需同步。

## 8. 涉及文件
- `apps/client/src/pages/login/login.vue`
- `apps/client/src/pages/lobby/lobby.vue`
- `apps/client/src/pages/game/game.vue`
- `apps/client/src/pages/table/table.vue`
- `apps/client/src/components/GameRuleDialog.vue`
- `apps/client/src/game/rule-sections.ts`（新增纯解析器）
- `apps/client/src/composables/useGameSession.ts`
- `apps/client/src/gameModes.ts`
- `apps/client/src/net/storage.ts`
- `apps/client/src/net/copy.ts`
- `apps/client/src/stores/auth.ts`
- `apps/client/src/net/connection-copy.ts`
- `packages/protocol/src/mahjong/rule-summary.ts`
- `packages/room-service/src/gateway/message.router.ts`
- `packages/room-service/src/rooms/rooms.service.ts`
- `docs/client-protocol.md`
- 对应测试：`apps/client/test/*`（含 `login-layout`、`rule-display`、`pdk-rules-text`、`game-rule-dialog`、`friend-room-rules`、`lobby-prefs`、`lobby-mode-families`、`lobby-ux`、`auth-ui-wiring`、`action-feedback`、`table-play-ui`、`auth-error-copy`、`connection-*`、`notice-single-presentation`、`base-score-selection`、`source-boundary`、`pdk-board`、`game-player-count-ui` 等）、`packages/protocol/src/mahjong/rule-summary.test.ts`、`packages/protocol/src/mahjong/ermj-protocol.test.ts`、`packages/room-service/test/message.router.test.ts`

## 9. 审查记录（设计与计划对抗审查）

- 2026-12-29 独立 reviewer 审查设计 spec，结论「方向可行，需修正后实现」。
- **阻断 1（最近玩过口径冲突）**：采纳。删除「牌桌回落 activeModeKey」方案；改为只使用服务端权威字段的三处记录点（`room.matched`、手动 `room.join` 成功、牌桌 `view`），并去重；补等待房/重连/多端/无 userId 测试。
- **阻断 2（规则 detail 无法归组）**：采纳。解析器改为 bullet 携带 `details[]` 的纯函数 `rule-sections.ts`，明细同块渲染；补前置 `- ` 行、旧格式回归测试。
- **高 3（服务端内部 message-first 文案外泄）**：采纳。14001/14002/14010 客户端迁 `FIXED_COPY`（不透传内部串）；12012 服务端 2 人玩法文案去掉「客户端」并同步测试；auth/connection 文案去「服务端」。
- **高 4（rule-display 锚点失配）**：采纳。不修改被 DDZ/PDK 逐行替换锚定的 `·` 行；保留 `rule-display` / `pdk-rules-text` / 非默认快照回归。
- **低（旧断言恒真、漏改「当前未配置任何加法番型」、docs 契约、登录真机验证）**：采纳并入 §4.2/§4.4/§5/§6；所有受影响测试同步更新。
