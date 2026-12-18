# 大厅与玩法页体验借鉴（微乐调研落地）设计 spec

> 日期：2026-12-19
> 状态：已修订（对抗审查后）
> 上游调研：2026-12-19 对话内「微乐麻将主界面/玩法选择界面调研」结论
> 适用分支：`dev`

## 1. 背景与问题

现状（`apps/client`，uni-app 横屏画布）：

- 大厅 [lobby.vue](../../../apps/client/src/pages/lobby/lobby.vue)：顶栏（身份/钱包/救助/退出）+ 左栏「选择玩法」竖列表 + 右栏「选择底分」（免费/金币场切换 + 档位卡）。
  - 6 个玩法（斗地主、血战到底、血流成河、广东推倒胡、山西麻将、跑得快）的 `icon` 全是 `undefined`，图标位只显示名称首字的蓝底兜底，辨识度弱。
  - 每次回大厅都回到硬编码缺省（斗地主 / 未选底分），不记得玩家上次选的玩法与底分。
  - 档位卡四行文字层级接近（场次名与底分同级），缺少档位视觉区分。
- 开始游戏页 [game.vue](../../../apps/client/src/pages/game/game.vue)：顶栏只有「返回大厅 / 记牌器 / 玩法名」；规则介绍入口只在**大厅**玩法卡的 info 图标里；战绩入口只在**大厅**头像菜单里。玩家在决定开局的那一屏看不到规则与战绩。
- 好友房弹层（`game__friends`）：建房、山西规则表单（10+ 字段平铺）、房号加入、房间列表全部竖排挤在 640px 面板内；山西规则没有分组/折叠，也没有「重置为默认」；「创建房间」按钮与表单混在一起，不突出。

微乐麻将（家乡麻将/四川麻将官方截图与公开教程）的可借鉴点：玩法主题色/图标、场次卡色阶与主次层级、「最近玩过」标签、玩法页顶部固定「规则/战绩」入口、建房规则分组 + 重置 + 固定主按钮、建房/加入并列入口。不可照搬点：运营/商业化堆叠（活动、签到、月卡、赛事、图鉴、直播等）、无服务端数据源的字段（在线人数等）、省份地图。

## 2. 范围

### 2.1 做（按落地顺序，对应微乐调研建议 1–5）

1. **玩法图标 + 主题色**：为 6 个玩法建立主题视觉标识（`theme` + uni.scss 令牌），大厅玩法卡图标徽章按主题着色。
2. **「最近玩过」与记住上次选择**：客户端本地持久化上次选择（按账号隔离的玩法/变体/底分）与最近进入过的玩法（最多 3 个），大厅挂载配置成功到达后恢复上次选择（受用户已交互与失败/重试语义约束），并在玩法卡上显示「最近玩过」。
3. **开始游戏页顶栏加「规则 / 战绩」**：玩法页可直接查看当前玩法规则（复用大厅同一套规则弹层组件）与历史战绩（复用既有历史页，`navigateTo` 压栈；匹配中禁用「战绩」）。
4. **好友房弹层结构整理**：双栏（左「创建房间」/ 右「加入房间」+ 房间列表）；山西规则表单分「基础」「高级数值」（高级默认折叠）；新增「重置」；创建房间按钮作为左栏主操作（金色主按钮）。
5. **档位卡视觉层级与配色**：档位卡按序分配 5 档色调顶部色条；场次名放大为第一层级，底分/门槛/入场费逐级弱化；保留选中/置灰语义与既有文案。

### 2.2 不做（明确排除）

- **「我的玩法 / 编辑玩法」收藏与地区分组筛选**：当前仅 6 张卡，一屏可容纳；按调研结论「玩法数量增长后再做」，本批不做。
- 任何运营/商业化入口（活动中心、签到、月卡、商城、赛事、段位、图鉴、角色、直播、客服、更多）。
- 任何无服务端数据源的字段（在线人数、热度、推荐等）—— 仓库红线：前端不造后端没有的数据。
- 省份地图选玩法、竖屏布局调整、对局牌桌内 UI 改动。
- 不改协议、不改服务端、不改配置中心、不改管理后台、不改数据库。本批为**纯客户端**改动。

## 3. 方案对比与决策

### D1 玩法视觉标识

| 方案 | 说明 | 取舍 |
|---|---|---|
| **A. CSS 主题徽章（选）** | `GameMode` 增加必填 `theme`（6 个值）；uni.scss 新增 6 个主题色令牌；大厅图标兜底徽章按 `lobby__mode-icon--<theme>` 使用主题渐变 + 首字；卡片加对应主题类 | 零新增素材、不占主包素材预算、跨端一致、可机械测试；后续有真实图标时仍走既有 `icon` 通道 |
| B. 新增 6 张 PNG 图标 | 走 `icon` 字段 | 需设计素材与体积预算；当前无法保证观感质量；还会让既有 `icon: undefined` 断言迁移 |
| C. 保持现状 | 仅首字蓝底 | 不解决辨识度问题 |

约束：保留现有 `icon?: string` 机制（有素材时 `<image>` 优先，无素材走徽章）；现有测试断言的 `.lobby__mode-icon-char` 首字与「斗地主图标兜底 = 斗」不变。主题色只作装饰，不承载规则语义。`theme` 作为 `GameMode` 的必填字段（类型 `GameModeTheme`），6 个条目显式写全（`ddz` / `xzdd` / `xlch` / `tdh` / `sx` / `pdk`），将来新增玩法漏配主题在 `vue-tsc` 阶段即报错。`as const` 条目类型与 `modeKeyOf` 派生不受影响（`game-modes-variants.test.ts` 不锁对象 exact keys）。

### D2 本地偏好持久化（最近玩过 + 上次选择）

| 方案 | 说明 | 取舍 |
|---|---|---|
| **A. `net/storage.ts` 新增 `ftl.lobbyPrefs` 键（选）** | 复用既有 uni 三端存储封装（`hasUni`/try-catch/JSON 校验）；导出 `LobbyPrefs`、`loadLobbyPrefs`、`recordLobbyMode`、`recordLobbyEnter` | 与设备指纹/会话同一存储层；无 uni 宿主自动降级；不新增存储出口 |
| B. 页面里直接 `uni.setStorageSync` | 不经过 storage 层 | 分散存储键与容错，违反单一出口 |
| C. 服务端保存偏好 | 新接口 + 协议 | 超范围（纯客户端约束），无必要 |

数据形状（**按账号隔离**，避免「会话结束/被踢/换号」导致偏好丢失或串号）：

```ts
interface LobbyPrefs {
  userId: string;               // 所属账号；与 auth.userId 不符 ⇒ 视为无偏好
  lastModeKey: string;          // 卡片复合键（如 'mahjong:xlch'），空串 = 无
  lastBaseScore: number | null; // 仅与 lastModeKey 配对；换玩法时清空
  recentModeKeys: string[];     // 最近进入过的玩法键，最新在前，去重，最多 3 个，每个 ≤64 字符
}
```

账号隔离策略：`loadLobbyPrefs(userId)` / `recordLobbyMode(userId, modeKey)` / `recordLobbyEnter(userId, modeKey, baseScore)`；`userId === ''` ⇒ 读返回空偏好、写 no-op。存储里只保留**最新一个账号**的偏好；`clearSession` **不删除**该键（同账号因令牌过期被踢后重新登录仍保留偏好；换账号登录因 `userId` 不匹配读到空偏好，不泄露上一账号）。**不**把该键加入 `clearSession` 删除清单（`DEVICE_ID` 同样保持不删的既有纪律）。

写入时机：

- `selectMode`（点玩法卡）→ `recordLobbyMode(auth.userId, key)`：更新 `lastModeKey`；若 key 变化则清空 `lastBaseScore`（旧底分属于旧玩法）；同 key 不清。
- `enterLevel`（点底分卡，真正进入玩法页之前）→ `recordLobbyEnter(auth.userId, store.activeModeKey, baseScore)`：写 `lastModeKey`、`lastBaseScore`，并把 key 提到 `recentModeKeys` 最前（去重、截断 3 个）。被金币门槛拦截（余额不足）时不写。
- 写入侧校验：`recordLobbyMode` / `recordLobbyEnter` 的 `modeKey` 入参复用 `cleanModeKey`（非字符串/空/超 64 字符 ⇒ 写入 no-op）；`baseScore` 非有限数字 ⇒ 记 `null`。
- 「最近玩过」标记**只**由 `recentModeKeys` 决定（必须真正进入过玩法页，点击模式卡不算）。

**恢复状态机（解决竞态与失败语义）**：

大厅 setup 时初始化两个纯内存标志：

- `prefsPending = true`（本挂载尚未消费偏好）；
- `selectionTouched = false`（用户已在本挂载内主动选择过）。

规则：

1. `selectMode`（解析到有效卡片后）/ `selectSession` / `enterLevel` 任一被调用 ⇒ `selectionTouched = true`、`prefsPending = false`（`enterLevel` 即使被金币门槛拦截也置位）。
2. 只有**成功响应且 `res.code === 0 && res.data != null`** 的 `loadClientConfig` 分支调用 `applySavedSelectionOnce()`：
   - 若 `!prefsPending || selectionTouched` ⇒ 只置 `prefsPending = false` 并 return（绝不覆盖用户选择）；
   - 否则：`lastModeKey` 能解析为 `findModeByKey` 且当前可玩（非麻将 `gamePlayable(id)`；麻将 `variantPlayable(variant)`）⇒ `setActiveMode(id, variant)`（非麻将归一变体 xzdd），并**立即对齐底分**：`lastBaseScore` 在当前 `activeLevels` 中存在则 `setSelectedBaseScore(lastBaseScore)`；否则**回落到当前玩法第一档**（`activeLevels` 非空时写 `activeLevels[0].baseScore`，空表不动）——不得保留旧会话/旧玩法的残留 `selectedBaseScore`，即使该数值恰好也存在于恢复后玩法的档位表中（非第一档）。恢复完成后 `prefsPending = false`。
   - 恢复后照常执行 `repairActiveMode()` / `repairActiveVariant()` / `repairRoomMode()`（若恢复值已不可玩/档位不存在，由既有修复链兜底）。
3. 失败路径（非 0 信封 / `res.code === 0 && res.data == null` 违约 / catch 传输拒绝）**不应用偏好**、**不置 `prefsPending = false`**：若用户未交互，之后手动「重试」或 `dispatchRestFailure` replay 成功时仍可恢复一次；若用户重试前已点选，则 `selectionTouched` 阻止覆盖。首次终态失败本身不改变 `prefsPending`（无副作用）。
4. 每个大厅挂载最多应用一次（恢复完成即 `prefsPending = false`）。

边界与安全（视为不可信输入，**逐字段清洗**）：

- 存储无值/非对象/坏 JSON/`userId` 字段不是字符串或与入参不符 ⇒ 直接返回该 `userId` 的空偏好。
- `lastModeKey` 非字符串或长度 >64 ⇒ `''`；`lastBaseScore` 非有限数字 ⇒ `null`；`recentModeKeys` 非数组 ⇒ `[]`，否则过滤「非空字符串且长度 ≤64」、按首次出现去重、截断 3 个。单个字段非法**只清洗该字段**，其它合法字段保留。
- 未知/下架的 `lastModeKey` 在恢复时被忽略（不白屏、不越权）。
- 无 `uni` 宿主 / 配额异常：读写不抛异常；读返回空偏好、写静默 no-op。

### D3 开始游戏页顶栏「规则 / 战绩」

| 方案 | 说明 | 取舍 |
|---|---|---|
| **A. 抽共享组件 `GameRuleDialog.vue` + 顶栏两个按钮（选）** | 规则弹层逻辑/样式从 lobby 抽成组件，props：`modeKey`、`prefix`（`lobby` / `game`），保留 `.lobby__rule-*` 与新增 `.game__rule-*` 锚点；战绩走 `uni.navigateTo('/pages/history/history')` | 单一实现（规则解析 + 动态麻将规则文案 + 弹层），两页共用；不改页面栈/router |
| B. game.vue 复制一份规则弹层 | 两处维护 | 违反本仓「不写两遍」纪律 |
| C. 新路由规则页 | 新增页面 | 规则是信息弹层，不值得增页；页面栈单一真源在 `auth.page` |

组件细节：

- `GameRuleDialog.vue`：`v-if="mode"` 根节点同时带 `class="rule-dialog"` 与动态 `:class="`${prefix}__rule-dialog`"`（内部同理带 `rule-*` 静态样式类 + `${prefix}__rule-*` 锚点类，保证既有 `.lobby__rule-*` 选择器与测试全部成立）。组件位于 `src/components/**`，按钮样式必须**自持**：关闭按钮（`class="btn btn--small rule-close"` + 动态锚点）在组件自己的 `<style scoped lang="scss">` 中写 `@include ftl-btn;`、`min-height: $ftl-control-h-sm`、`padding: 0 $ftl-space-6`、`font-size: $ftl-font-sm`、`margin: 0`、透明底、`$ftl-color-night-soft` 描边、白字、`background-image: none`、`line-height: 1.2`——不依赖父页 scoped `.btn`/`.btn--small`（父页 scoped 样式进不了子组件内部元素；仓库有「渲染 `class="btn"` 的组件必须自带 `@include ftl-btn`」的源码闸）。
- 打开时清空/切换 `modeKey`；遮罩关闭 = 裸 click + 面板 `@click.stop`（仓库既有防 `.self` 纪律）。
- 规则正文逻辑原样迁移：`buildMahjongRuleSummary(store.mahjongRulesByVariant[variant], variant)` for mahjong，否则 `mode.description`；按 `\n\n` 分 section、`【标题】`、`· ` bullet。**不改变**既有文本/格式。
- 麻将规则轻量刷新仍由**打开方**调用 `refreshMahjongRules(variant)`（lobby 既有 `openRule` 行为保持不变；game 的 `openRule` 同样只对麻将调用，按**已解析的 `mode`** 判断 `mode.id === GAME_META.mahjong.id`，不得按残留的 `activeVariant` 判断）。组件本身无副作用，保证既有 `mahjong-rules-intro` 的「点开只多一次 `/config` 请求」断言。
- `game.vue` 顶栏 `.game__bar`：新增 `<button type="button" class="btn btn--small game__rule-open">规则</button>` 与 `<button type="button" class="btn btn--small game__history-open" :disabled="matching">战绩</button>`；玩法名保持从 store 读（`game.vue` 源码不得出现「斗地主」字面量）。
- 规则弹层 `modeKey` 传 `modeKeyOf(mode)`（`mode` 为既有「store 键查不到回落默认」的 computed），避免非法 `activeModeKey` 时出现看似可点但无内容的死按钮；不改 `mode` 的回落逻辑。
- 战绩点击：`uni.navigateTo({ url: "/pages/history/history" })`，不改变 `auth.page`（子页压栈，与大厅菜单一致），目标路径与 `pages.json` 声明一致。**匹配中禁用**（与好友房一致的匹配守卫，避免压栈期间 `room.matched`/超时提示落在被盖住的页面上）；规则按钮匹配中仍可用（只读信息弹层，不影响匹配）。
- 规则弹层根元素 `position: absolute; inset 0; z-index: 10`（定位上下文沿用 `.canvas`，**不得**给 `.game` 加 `position/transform`，既有注释已钉）。提示浮层（NoticeStack z=15）在其上。

### D4 好友房弹层结构整理

| 方案 | 说明 | 取舍 |
|---|---|---|
| **A. 双栏 + 折叠 + 重置（选）** | 左栏创建房间（规则表单分组、高级默认折叠、重置、主按钮），右栏加入房间 + 房间列表 | 保留弹层打开时全部入口均在 DOM 的既有判据；不用二次点击切标签；横屏空间充裕 |
| B. 页签切换「建房 / 加入」 | 默认只显示一栏 | 既有测试全部先开弹层再直接找 `.game__join input` / `.game__item`，需大量迁移且增加一次点击；信息可达性变差 |
| C. 仅调样式不改结构 | 不解决字段平铺与无重置 | 收益不足 |

细节（宽度账：最小设计画布 1334；`.game` 左右 padding `$ftl-space-5`=12 ⇒ 可用 1310；面板宽 **1120**，左右各余 ~95；面板内 padding 16×2 + 栏间距 16 ⇒ 内容 1072，按 `1.2fr / 1fr` 分 ≈ 585 / 487）：

- `.game__friends-panel` 宽度 `1120px`（`max-width: 100%`，`max-height: 100%`，保持 `overflow-y: auto`）。
- 头部（`.game__friends-head`：标题「好友房」+「关闭」）不变。
- 新增 `.game__friends-body` 双栏 grid：`grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr)`，`align-items: start`，`gap: $ftl-space-6`，`min-height: 0`。
  - 左栏 `.game__create-col`：小标题「创建房间」→ `.game__create`（保留既有类，改 `flex-direction: column; align-items: stretch;`，不再 `flex-wrap`）：
    - 山西规则表单（`isSxActive`，`.game__sx-rules`）：
      - 标题行：`山西规则（仅本房生效）` + 新增 `<button type="button" class="btn btn--small game__sx-reset">重置</button>`，点击 `resetSxRulesForm()`（恢复后台全局规则视图 / `DEFAULT_SX_RULES`）。
      - **基础分组**（始终显示，两列 grid，单列宽 ≈ 285 足以容纳短标签 + 84px 控件）：`报听 / 缺门 / 将牌 / 计分 / 包牌` 5 个 select + 4 个 checkbox（点炮胡/一炮多响/抢杠胡/流局退杠）+ `留墩 / 每杠加墩 / 庄倍率` 3 个基础数值。
      - **高级数值**（默认折叠，**单列** grid `.game__sx-grid--advanced { grid-template-columns: minmax(0, 1fr); }`，长标签“倍率(自摸/杠花/抢杠/海底)”+ 多输入在 585 宽内不溢出）：`明/补/暗杠`、`倍率(自摸/杠花/抢杠/海底)`、`扣点门槛/自摸倍率` 3 组；通过 `<button type="button" class="btn btn--small game__sx-advanced-toggle" :aria-expanded="sxAdvancedOpen">展开高级数值 / 收起高级数值</button>` 切换 `v-if`；字段 `data-field` 与 `v-model` 完全不变（折叠只是隐藏 DOM，reactive 值保留；每次打开弹层/切到 sx 时折叠复位为 `false`）。
      - 表单容器自身保持 `min-width: 0`，标签 `min-width: 0` 允许换行，不横向溢出。
    - 创建按钮 `.game__create-room` 保留原类名与文案「创建房间」，加 `btn--primary` 成为金色主按钮，放在左栏底部 `.game__create-actions`（`display: flex; width: 100%`，按钮 `flex: 1 1 auto; margin: 0; line-height: 1.2`）；不新增第二个「创建房间」按钮（既有测试按按钮文本唯一定位）。
  - 右栏 `.game__join-col`：小标题「加入房间」→ `.game__join`（input + `.btn`「加入」，类名/事件不变）→ `.game__rooms`（标题/刷新/列表/空态不变）。
    - 房间项内容：`.game__meta` 增加 `flex-wrap: wrap; row-gap: $ftl-space-2; min-width: 0;`（右列 ~487 宽下，`wd-cell` 左右两半各 flex:1，`山西规则：…` 长摘要与标签可换行，不挤压溢出）；`.game__count` 允许换行（`white-space: normal` 或默认，不强制 nowrap）。
    - 旧规则 `.game__create .btn { flex: 1 }` 收窄为 `.game__create-actions .btn`（避免拉伸 `.game__sx-reset` / `.game__sx-advanced-toggle`）；`.game__sx-grid.game__sx-grid--advanced` 用复合选择器排在 `.game__sx-grid` 之后；`.game__sx-field > text` 加 `flex: 1 1 auto; min-width: 0; white-space: normal` 允许长标签换行；`.game__sx-title-row` 内覆盖 `.game__sx-title { margin-bottom: 0 }`。
- 非山西玩法不渲染 `.game__sx-rules`（保持现状）。
- 既有锚点全部保留：`.game__friends`、`.game__friends-panel`、`.game__friends-head`、`.game__friends-title`、`.game__friends-close`、`.game__create`、`.game__create-room`、`.game__join input`、`.game__join button`、`.game__rooms`、`.game__item`、`.game__rooms-head .btn`、`[data-field=…]`。
- `room.create` 载荷（含 `sxRules` 的全部字段）与校验逻辑完全不变；重置只影响表单值，不自动发起创建。
- 样式整理时**不得**误删既有源码级锚点：`.game__friends-open--matching` 的 `visibility: hidden` 且无 `display: none`；`.game__waitprompt-btn` 的 `line-height: 1.2`；`finished-text="暂无房间"`；无 `@click.self`（遮罩裸 click + 面板 `.stop`）；`game.vue` 保留 `store.setRoom(code,` 调用。

### D5 档位卡视觉层级与配色

| 方案 | 说明 | 取舍 |
|---|---|---|
| **A. 客户端按序 5 档色调（选）** | `v-for` 取 index，卡片加 `lobby__level--tone-{(index % 5) + 1}`；uni.scss 新增 5 个色调令牌；顶部色条 + 文字层级调整 | 纯视觉、无协议改动、不把颜色绑定到底分数值/规则常量；任意档位数可循环 |
| B. 服务端下发档位颜色 | 需改协议/配置/管理端 | 超范围，本批不动协议 |
| C. 不改 | 层级扁平 | 不解决调研指出的主次不清 |

细节：

- 新增令牌（uni.scss）：`$ftl-color-level-tone-1` … `-5`（五个可区分色调，仅装饰）。
- 模板保持 `lobby__level`、`lobby__level--active`、`lobby__level--locked` 类与所有文本（`{{ lv.name }}` / `底分 {{ lv.baseScore }}` / `需 ≥ N 金币` / `入场费 N 金币`）逐字不变；仅新增 tone 类与伪元素装饰（不增加文本）。
- 样式层级（`.lobby__level` 增加 `position: relative; overflow: hidden;` 作为色条定位上下文并由圆角裁切）：
  - 顶部色条用**真实子元素** `<view class="lobby__level-tone" aria-hidden="true" />`（不依赖 uni-button 宿主上的 `::before` 伪元素——仓内 `NoticeStack.vue` 已记录 uni-button 伪元素渲染位置跑飞的教训）：样式 `position: absolute; top: 0; left: 0; right: 0; height: 6px;`，背景按 `.lobby__level--tone-N .lobby__level-tone` 取对应令牌；
  - `.lobby__mode-name` 与 `.lobby__level-name` 样式拆开（不再共用同一规则块）：`.lobby__level-name` 字号 `$ftl-font-xl`、700；`.lobby__level-base` 次级 `$ftl-font-sm`；`.lobby__level-need` / `.lobby__level-fee` 最小档 `$ftl-font-xs`；
  - 颜色优先级：默认卡片名白色、底分白色 85%、门槛/入场费白色 75%；选中卡（`.lobby__level--active`）名称与底分金色（`$ftl-color-gold-light`）、门槛/入场费金色 85%，保持整体「金描边 + 金字」；锁定位仍只降透明度、不写 `disabled`（既有点击提示语义不变）；
  - **等高公式重算**：`.lobby__level` 的 `min-height` 改用新字号令牌：`$ftl-space-5 * 2 + $ftl-font-xl * 1.2 + $ftl-space-3 * 3 + $ftl-font-sm * 1.2 + $ftl-font-xs * 1.2 * 2`（满行卡与缺行卡继续等高）。
- 不新增/修改动画（不动 `animations.scss`）。

### D6 其他

- 不引入任何新的默认底分、规则常量或在线人数等字段；`source-boundary` 全部照旧。
- 新增 UI 一律引用 `src/uni.scss` 令牌；不在 `.vue` 写裸十六进制色值；不使用 `rpx`；发丝线统一 `$ftl-hairline`；不手写 `1px`。
- 不新增静态图片/音频素材（主包预算不变）；不新增 `$ftl-art-*` 槽位。
- 所有新增文案为中文固定字面量，不涉及错误码，不需要改 `net/copy.ts`。

## 4. 实现设计

### 4.1 文件与改动点

| 文件 | 改动 |
|---|---|
| `apps/client/src/uni.scss` | 新增 6 个玩法主题色令牌（`$ftl-color-mode-*`）与 5 个档位色调令牌（`$ftl-color-level-tone-*`）；**不得**出现底分/倍数等规则字样（ui-tokens 闸扫描令牌文件） |
| `apps/client/src/gameModes.ts` | `GameMode` 增加 `readonly theme: GameModeTheme`；导出 `GameModeTheme`；6 个条目补 `theme`（`ddz`/`xzdd`/`xlch`/`tdh`/`sx`/`pdk`）；`icon` 保持 `undefined` |
| `apps/client/src/net/storage.ts` | 新增 `KEYS.LOBBY_PREFS`、`LobbyPrefs`、`loadLobbyPrefs`、`recordLobbyMode`、`recordLobbyEnter`（含逐字段清洗）；**不**加入 `clearSession` 删除清单 |
| `apps/client/src/pages/lobby/lobby.vue` | 玩法卡加 theme 类 + 「最近玩过」标记；`selectMode`/`selectSession`/`enterLevel` 设交互标志并写偏好；配置成功分支恢复偏好一次（状态机见 D2）；档位卡加 tone 类与层级样式；玩法规则弹层改用共享组件并删本地重复逻辑/样式 |
| `apps/client/src/components/GameRuleDialog.vue` | 新增：规则弹层共享组件（`modeKey` + `prefix` props；样式自持，含 `@include ftl-btn`） |
| `apps/client/src/pages/game/game.vue` | 顶栏新增「规则」「战绩」按钮与规则弹层接线；好友房双栏/折叠/重置/按钮位置调整；对应样式 |
| `apps/client/test/*` | 新增/更新测试（见 §5） |

### 4.2 数据流

```text
selectMode(key)
  → selectionTouched = true / prefsPending = false
  → store.setActiveMode(...) / 变体归一 / 档位回落 / repairRoomMode
  → recordLobbyMode(auth.userId, key)          [storage: ftl.lobbyPrefs]

enterLevel(baseScore, variant)
  → lockedNeed 拦截（不足则 return，不记录、不置交互标志？仍视为用户已交互）
  → selectionTouched = true / prefsPending = false
  → store.setSelectedBaseScore / setActiveMode(mahjong, variant)
  → recordLobbyEnter(auth.userId, store.activeModeKey, baseScore)
  → auth.navigate('game')

lobby setup
  → const savedPrefs = loadLobbyPrefs(auth.userId)
  → prefsPending = true; selectionTouched = false
  → loadClientConfig success && res.data != null:
      store.setClientConfig(cfg)
      applySavedSelectionOnce(savedPrefs)       [见 D2 状态机]
      repairActiveMode() / repairActiveVariant() / repairRoomMode()
  → loadClientConfig failure / data == null / catch: 不应用偏好（prefsPending 保持）

game.vue 顶栏
  → openRule(): ruleOpen = true；若 mode.value.id 是麻将 ⇒ void refreshMahjongRules(mode.value.variant ?? DEFAULT)
  → <GameRuleDialog v-if="ruleOpen" :mode-key="modeKeyOf(mode)" prefix="game" @close="ruleOpen=false" />
  → openHistory(): uni.navigateTo({ url: '/pages/history/history' })
```

### 4.3 关键细节

- `applySavedSelectionOnce(saved)`: 判定顺序 `if (!prefsPending) return; prefsPending = false; if (selectionTouched) return; if (saved.lastModeKey === '') return; ...`。校验 `lastModeKey` 可解析且可玩；麻将变体用 `variantPlayable`，非麻将用 `gamePlayable`。设置模式/变体后先尝试 `lastBaseScore`（在 `store.activeLevels` 中才写），否则**显式写 `activeLevels[0].baseScore`**（空表不动）——不调用 `repairSelectedBaseScore()`（它只在旧值不在表内/为 null 时才改，重叠的旧值会被保留）。最后调用方继续执行既有 repair 链。
- `selectionTouched` 在 `selectMode`、`selectSession`、`enterLevel` 入口即置位（`enterLevel` 即使被余额门槛拦截也算用户已交互，不再自动回滚到旧偏好）。
- `GameRuleDialog.vue` 通过 `computed mode = findModeByKey(props.modeKey)` + `computed sections` 渲染；lobby 中 `openRule(key)` 仍设置 `ruleModeKey`/`ruleOpen`，关闭清空 key；lobby 模板保留 `v-if="ruleOpen && currentRuleMode"` 以保持「无卡不渲染」语义。
- 组件内部样式类使用静态 `rule-*` 选择器；动态 `${prefix}__*` 仅作测试/探针锚点。`btn` 相关排版在组件内自持。
- `selectMode` 记录偏好用 `modeKeyOf(mode)`（传入解析后的卡片，稳定为 `mahjong:variant` 或 id），不依赖 `store.activeModeKey` 时序。
- `game.vue` 规则弹层用 `modeKeyOf(mode)`（`mode` 已含非法键回落），刷新变体取 `mode.value.variant ?? DEFAULT_MAHJONG_VARIANT`。
- 好友房高级区折叠状态 `sxAdvancedOpen = ref(false)`；`watch([friendsOpen, isSxActive])` 打开/切到 sx 时 `resetSxRulesForm()` 且 `sxAdvancedOpen = false`。
- `GameRuleDialog.vue` 的 `<style scoped lang="scss">` 必须满足 ui-tokens 闸：只引用 `$ftl-*` 令牌、无裸 hex、无 `rpx`、无手写 `1px`、`line-height` 无单位。

## 5. 测试判据

### T1 玩法图标 + 主题色（新增 `test/mode-theme.test.ts`）

- 显式映射表：`GAME_MODES` 6 条 `theme` 恰好等于 `['ddz','xzdd','xlch','tdh','sx','pdk']` 且两两不同；每条 `icon` 仍为 `undefined`。
- 大厅渲染 6 张卡时：每张卡恰有一个主题类（按固定 theme 集合 `lobby__mode--<theme>` 计数，**排除** `--active` / `--recent`）；图标徽章含 `lobby__mode-icon--<theme>`；`.lobby__mode-icon-char` 仍显示名称首字（既有断言保留）。
- 源码级（只读**剥注释后的 `<style>` 块**）：uni.scss 定义 6 个 `$ftl-color-mode-*` 令牌；lobby 样式引用全部 6 个令牌；6 个 `--<theme>` 主题类规则存在（正反对照：构造删除主题映射的样本应失败）。

### T2 最近玩过 + 记住上次选择（新增 `test/lobby-prefs.test.ts`；storage 用例可在同文件）

- storage 往返（每格先构造**非空**前置，杜绝空态恒绿）：
  - `recordLobbyEnter('u1','mahjong:sx',15)` ⇒ `loadLobbyPrefs('u1')` 的 `lastModeKey==='mahjong:sx'`、`lastBaseScore===15`、`recentModeKeys===['mahjong:sx']`；
  - 再 `recordLobbyMode('u1','mahjong:sx')` ⇒ `lastBaseScore` 仍 15（同 key 不清）；`recordLobbyMode('u1','paodekuai')` ⇒ `lastModeKey==='paodekuai'` 且 `lastBaseScore===null`（换 key 清）；
  - `recordLobbyEnter` 进入 A/B/C/D 四个不同玩法 ⇒ `recentModeKeys` 长度 3、最新在前、A 被挤出；重复进入 B ⇒ 去重且 B 置顶。
  - 账号隔离：u1 写入后 `loadLobbyPrefs('u2')` 返回空偏好；`userId===''` 读写安全（写 no-op、读空）；`clearSession()` 后 u1 偏好仍在，但 u2 仍读空。
- 逐字段清洗精确输出：坏 JSON / 数组 / 非对象 ⇒ 空偏好；`lastModeKey` 非字符串或 >64 ⇒ `''`；`lastBaseScore` 字符串/NaN/Infinity ⇒ `null`；`recentModeKeys` 非数组 ⇒ `[]`；含非字符串/空串/超长项 ⇒ 被过滤，重复项去重，截断 3；单字段非法时其它合法字段保留。
- 宿主异常：无 `uni` 时 `record*`/`load*` 不抛且读空；`setStorageSync` 抛错（配额/隐私模式）时不抛、读空（复用 storage.test.ts 的 memoryLocalStorage/installUniStub 范式）。
- 大厅恢复：
  - 前置 auth.userId='u1'；预置偏好 `mahjong:xlch` + 底分 10；配置 xlch 可玩且档位含 10 ⇒ 挂载后 `store.activeModeKey==='mahjong:xlch'`、`selectedBaseScore===10`，血流卡高亮且带 `.lobby__mode-recent`；其他卡无该标记。
  - 偏好指向被关闭/未知玩法 ⇒ 不选中该卡（spy `setActiveMode` 无该调用），按既有修复链落到第一个可玩玩法；非麻将残留 `activeVariant` 归一到 xzdd。
  - 非麻将底分对齐：旧 store `selectedBaseScore=15`，偏好 `lastModeKey='paodekuai'`、服务端跑得快档位 `[80]` ⇒ 恢复后 `selectedBaseScore===80`；`lastBaseScore` 缺失/失效（如 15、null）同样落到 80，绝不保留旧玩法值。
  - 配置在途竞态：配置响应挂起时用户点某玩法卡（如 xlch），随后响应到达 ⇒ 不被保存的旧偏好覆盖，仍是用户刚点的卡，且 `recordLobbyMode` 已写新偏好。
  - 失败路径不恢复：`code 0, data:null`（fail-safe）且保存有 `'doudizhu'`、store 初始为默认 doudizhu ⇒ spy `setActiveMode` **未**因恢复被调用（不能只靠 `variantPlayable` 挡，必须抓「错误地执行恢复」）；非 0 信封 / fetch 拒绝同理。
  - 失败后重试两格：首次失败（用户未交互）→ 点「重试」/replay 成功 ⇒ 恢复偏好；首次失败后用户先点了另一张卡 → 重试成功 ⇒ 不覆盖用户选择。
- 交互写入：点另一张玩法卡 ⇒ `loadLobbyPrefs('u1').lastModeKey` 变为该卡键、`recentModeKeys` 不包含它、不跳页；点底分卡（余额足够）⇒ 写入 `lastBaseScore` 与 `recentModeKeys`、跳页 `game`；余额不足被拦截 ⇒ 偏好不变、不跳页。
- 「最近玩过」只在真正进入过的玩法卡上渲染；全新用户无该标记。

### T3 开始游戏页顶栏规则 / 战绩（新增 `test/game-page-entries.test.ts`，并保留既有 lobby 规则测试全绿）

- 挂载前用生产 action `useAuthStore().navigate('game')` 把页面栈对齐到 `game`；断言过程中 `auth.navigate` 不被调用、`uni.calls.reLaunch` 为空（页面身份强断言）。
- 顶栏（`.game__bar`）渲染「规则」「战绩」两个按钮；文案逐字。
- 点「规则」⇒ 打开 `.game__rule-dialog`，标题为「<当前玩法名> 玩法介绍」，正文含该玩法规则关键字；不跳页；关闭按钮与遮罩都能关闭；不同 activeMode/activeVariant（含非法 `activeModeKey` 回落默认）显示对应内容。
- 麻将动态规则：夹具分别配置 xzdd/xlch 两套不同规则视图，打开规则分别显示各自番表，不串用；麻将打开规则恰好触发一次 `/config` 刷新、关闭不刷新；**非麻将且残留 `activeVariant='xlch'`** 打开规则不触发 `/config`（负对照）。
- 点「战绩」⇒ `uni.navigateTo` 恰好收到 `/pages/history/history`，`auth.page` 仍为 `game`；目标在 `pages.json` 声明中存在。
- 匹配中「战绩」按钮 `disabled`（点击不导航）；「规则」仍可打开。
- 组件样式自持源码断言：`GameRuleDialog.vue` 的 `<style>` 含 `@include ftl-btn`、`.rule-close` 小号样式与透明底声明。
- 既有大厅规则弹层测试（`lobby-modes`、`mahjong-rules-intro`、变体规则用例）保持全绿。

### T4 好友房弹层结构（扩展 `test/mahjong-sx-client.test.ts` 或新增 `test/game-friends-layout.test.ts`）

- 弹层内有「创建房间」「加入房间」两个分栏标题；`.game__create` 与 `.game__join`/`.game__rooms` 分别位于左右栏容器；创建按钮为 `.game__create-room.btn--primary`。
- 山西高级字段默认折叠（`[data-field="gangScores.melded"]` 等不在 DOM）；点 `game__sx-advanced-toggle` 后出现，再点收起；收起/展开不改变已填值；填写高级字段后创建 payload 含对应值。
- 重置用例使用**与 `DEFAULT_SX_RULES` 明显不同的全局规则夹具**（至少 `tingMode:'required'`、`lackMode:'requireOne'`、`drawWallStacks:5`、`gangScores.melded:2`）：先改 `tingMode` → `none`（包牌清空）、改 `lackMode`/`drawWallStacks`/高级字段，点 `game__sx-reset` 并 `await flushPromises()`/`nextTick()` ⇒ 字段回到夹具值（`required`/`requireOne`/5/2），而不是 `DEFAULT_SX_RULES`（`none`/`none`/7/1）；另加「未点重置前保持编辑值」负对照。
- 非 sx：不渲染 `.game__sx-rules`、无重置/折叠按钮（既有断言保留）。
- 布局声明源码断言：`.game__friends-body` 为双栏 grid；`.game__meta` 含 `flex-wrap: wrap`；`.game__sx-grid--advanced` 单列；`.game__create-actions` 全宽；面板宽度 1120px。
- 既有锚点与行为用例全绿：弹层关闭时三入口不在 DOM；打开后 `.game__join input`、`.game__item` 可交互；创建房间只发一次 POST 且走唯一 `room.join`；`finished-text="暂无房间"`、遮罩裸 click/面板 `.stop`、`.game__friends-open--matching` 等源码锚点保持。

### T5 档位卡层级与配色（新增 `test/lobby-level-tone.test.ts`）

- 6 个档位按序获得 `lobby__level--tone-1..5, tone-1`；每个 `.lobby__level` 恰有一个 `lobby__level--tone-*` 类；同一张卡可同时具备 tone + active + locked（金币场 + 选中该档 + 余额不足构造）；每张卡含 `.lobby__level-tone` 子元素。
- 源码级（剥注释后的 `<style>`，按花括号深度配平精确提取目标规则块）：uni.scss 定义 `$ftl-color-level-tone-1..5`（5 个值两两不同）；lobby 样式消费全部 5 个令牌；模板含 `.lobby__level-tone` 子元素，样式存在其绝对定位/高度声明与 tone 色条规则；`.lobby__level` 精确规则块有 `position: relative`/`overflow: hidden`；`.lobby__level` 的 `min-height` 公式使用 `$ftl-font-xl` 与 `$ftl-font-sm`（新字号），不再用旧的 `$ftl-font-lg`/`$ftl-font-md`；`.lobby__level-name` 与 `.lobby__mode-name` 拆分为独立规则；选中态颜色规则存在；`lobby__level-list` 仍 `flex-wrap: wrap` 且无 `overflow-x: auto`。
- 既有全部大厅/档位/门槛/入场费用例保持绿（文本与锚点不变）。

### 回归

- `pnpm -C apps/client test`（全部客户端用例）。
- `pnpm -C apps/client run lint`（vue-tsc）。
- 至少复核 `source-boundary` / `ui-tokens` / `art-slots` / `asset-budget` / `uni-api-access` / `animations` / `lobby-modes` / `lobby-ux` / `base-score-selection` / `mahjong-sx-client` / `mahjong-rules-intro` / `game-page-variant` / `history-records` / `auth-ui-wiring` / `friend-room-gate` / `notice-presentation` / `card-counter-purchase`。
- 如全仓可跑，再跑 `pnpm test` / `pnpm lint` 确认无跨包影响（本批纯客户端，预期无）。

## 6. 错误处理与边界

- 存储读失败/坏数据：按 D2 逐字段清洗；不阻塞大厅挂载。
- 存储写失败（配额/隐私模式）：try-catch 吞掉，不阻断选玩法/进页。
- 配置失败/`data:null`/传输拒绝：不应用偏好；fail-safe 仍按既有语义隐藏不可用入口；未交互时重试成功可恢复（D2 状态机）。
- 恢复的玩法/变体被服务端关闭：不选中，交由既有修复链处理（例如麻将整体仍可玩时 xlch 回落 xzdd）。
- 恢复成功但底分缺失/不在当前档位表：一律回落到当前玩法第一档（空表不动）；旧会话残留且恰好命中新玩法非第一档的值也不得保留。
- 规则弹层在 game 页：关闭后 `ruleOpen=false`，不残留；`.game__rule-dialog` 遮罩裸 click + 面板 `@click.stop`；非法 activeModeKey ⇒ 规则弹层按默认回落的 `mode` 展示，不出现死按钮。
- 战绩在匹配中禁用；规则在匹配中可用。
- 好友房高级区折叠：`v-if` 隐藏不丢 reactive 值；重置后联动 watcher（`tingMode !== 'required'` 清空包牌）照常，测试需等待 flush。
- 不引入新的定时器/动画；不改动既有路由与页面栈。

## 7. 风险

- **测试锚点迁移风险**：抽 `GameRuleDialog.vue` 必须保留全部 `.lobby__rule-*` 类与遮罩/关闭行为；组件位于 `src/components/**`，按钮必须自带 `@include ftl-btn` 与小号样式；采用 `prefix` 动态锚点类 + 静态样式类双类名规避。
- **`source-boundary` / `ui-tokens`**：新样式只能引用 uni.scss 令牌；不得在 `.vue` 写裸 hex、`rpx`、手写 `1px`；不得在 `game.vue` 写「斗地主」；不得出现底分字面量/规则标识符；uni.scss 不得出现 `baseScore|multiplier|底分|倍数` 字样（新令牌命名避开这些词）。
- **`uni-api-access`**：`storage.ts` 中必须保持 `uni.xxx()` 直接成员调用；不得把 `uni` 赋给变量。
- **偏好恢复时序**：必须实现 D2 状态机（`prefsPending` / `selectionTouched`），只在 `code===0 && data!=null` 应用；恢复后对齐底分，不残留旧玩法值。
- **`game.vue` 定位**：`.game` 保持 static（既有注释），规则弹层用 `.canvas` 作为绝对定位上下文；z-index 10 与好友房弹层同档（两者由不同按钮触发，弹层打开时互斥；提示浮层 z=15）。
- **信息密度**：好友房 1120px 双栏 + 房间 meta 换行 + 高级区单列；T4 有源码级布局声明断言，仍需真机/模拟器截图复核观感（观感无机械判据）。
- **既有源码锚点**：样式整理不得动 `.game__friends-open--matching`（`visibility: hidden`、无 `display:none`）、`.game__waitprompt-btn` 的 `line-height: 1.2`、`finished-text="暂无房间"`、遮罩裸 click/面板 `.stop`、`store.setRoom(code,`、`.lobby__level-list` 的 `flex-wrap: wrap`。

## 8. 审查记录

2026-12-19 设计对抗审查（独立 reviewer，结论：修订后进入计划）：

| 级别 | 发现 | 处置 |
|---|---|---|
| 阻断 B1 | 偏好恢复缺少状态机：配置在途用户交互会被覆盖；`data:null`/失败路径可能误恢复；重试语义未定；T2 失败路径样例假绿 | 已在 D2 增加 `prefsPending`/`selectionTouched` 状态机与成功分支 `data!=null` 门控；T2 增加竞态/`data:null`/重试/负对照用例 |
| 高 H1 | 抽出 `GameRuleDialog.vue` 后按钮样式无法从父页 scoped 继承，且组件按钮需自带 `@include ftl-btn` | 已在 D3/D4 明确组件样式自持清单；T3 增加源码断言 |
| 高 H2 | 恢复非麻将玩法时底分不在档位表无修复链兜底，可能残留旧玩法底分 | 已导出 `repairSelectedBaseScore()` 并在恢复后统一对齐底分；T2 增加旧值/失效/缺失用例 |
| 高 H3 | 档位卡 `::before` 色条缺定位上下文；字号调整未重算等高公式；选中态颜色未定义 | 已在 D5 增加 `position: relative; overflow: hidden`、重算 min-height、明确颜色优先级；T5 增加源码断言 |
| 高 H4 | 双栏宽度账：房间 meta 不换行、山西高级字段过宽 | 已在 D4 明确 1120px 双栏账、`.game__meta` 换行、高级区单列、`.game__create-actions` 宽度；T4 增加布局声明断言 |
| 高 H5 | 重置用例无法区分全局规则与 `DEFAULT_SX_RULES`，watcher 需异步等待 | 已在 T4 明确非默认夹具、修改 `tingMode`、flush 等待与负对照 |
| 高 H6 | T2 存储/恢复断言有恒真与遗漏（非空格前置、fail-safe 样例、无 uni/配额、竞态） | 已在 T2 逐条补齐前置与用例 |
| 高 H7 | T3 页面身份偏弱、缺非麻将残留变体负对照、缺动态规则变体 | 已在 T3 用 `navigate('game')` 固定身份并补齐负对照/动态规则用例 |
| 低 L1 | T1/T5 主题/源码判据偏宽 | 已改为显式映射表、固定 theme 集合计数、剥注释 `<style>` 断言 |
| 低 L2 | 存储清洗规则自相矛盾、无超长上限 | 已在 D2 明确逐字段清洗规则与 64 字符上限；T2 精确断言 |
| 低 L3 | 非法 activeModeKey 时规则按钮可能无内容 | 已改为传 `modeKeyOf(mode)`（含回落），T3 增加边界用例 |
| 低 L4 | 匹配中点战绩；登出清理范围偏大 | 已禁用匹配中「战绩」；偏好改为按 `userId` 隔离且不随 `clearSession` 删除；T2/T3 补用例 |
| 低 L5 | 重写 CSS 易误删既有源码锚点 | 已在 D4/D7 列为硬约束，计划 Global Constraints 另列 |

结论：阻断与高优先项均已处置，可进入实现计划。

### 代码审查记录（2026-12-19，独立 reviewer，结论：需修复后交付）

| 级别 | 发现 | 处置 |
|---|---|---|
| Important I1 | `applySavedSelectionOnce` 在 `lastBaseScore` 缺失/失效时调用 `repairSelectedBaseScore()`，旧会话残留的 `selectedBaseScore` 若恰好命中新玩法非第一档会被保留 | 已改为显式 `levels.length > 0 ⇒ setSelectedBaseScore(levels[0].baseScore)`；撤回 `repairSelectedBaseScore` 导出；补「旧值 15 命中 pdk 档位 [5,15] ⇒ 必得 5」用例；同步修订 spec/plan |
| Important I2 | 写入侧校验测试恒真假绿（读侧清洗掩盖写入校验被删） | 已改为先种合法偏好 + 原始存储快照断言未改写，并补 `recordLobbyEnter` 非法 modeKey 用例与读侧 recent 截断用例 |
| Minor M1 | `.game__sx-advanced-toggle` 的 `margin-top` 被 `.game__friends .btn:not(.btn--primary)` 覆盖 | 已用 `.game__friends .game__sx-advanced-toggle` 提高特指度 |
| Minor M2 | `GameRuleDialog` 关闭按钮缺少旧 `.btn` 的 hover/active/transition/backdrop-filter 反馈 | 已在 `.rule-close` 补齐 |
| Minor M3 | 计划状态/审查记录未更新 | 已更新计划状态、任务清单与代码审查处置记录 |
| Minor M4 | 测试卫生缺口（selectSession/被拦截底分点击 touched、关闭/未知玩法前置判别力、GameRuleDialog wrapper 未 unmount） | 已补 3 条交互竞态用例、强化关闭/未知用例前置、组件测试统一 afterEach unmount |

验证：受影响测试 47 passed；客户端全量 2205 passed / 2 skipped（唯一失败为未改动的 `app-endpoint.test.ts` 既有环境性 transform 错误）；`vue-tsc --noEmit` 通过。
