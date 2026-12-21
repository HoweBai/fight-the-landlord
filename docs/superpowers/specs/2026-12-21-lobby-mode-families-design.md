# 大厅玩法选择：分类页签 + 变体网格 + 最近快捷（方案 2）

- 日期：2026-12-21
- 状态：设计已修订（经设计对抗审查，阻断/高/低项已处置）
- 关联：`docs/superpowers/demos/2026-12-21-lobby-modes-demo.html`、`docs/superpowers/specs/2026-12-21-mahjong-exchange-ui-game-page-design.md`
- 基线：`dev` @ `715670e`（工作区既有 `AGENTS.md` 修改不触碰）

## 1. 背景与目标

`GAME_MODES` 已有 8 个可玩条目（斗地主、跑得快、6 个麻将变体），当前大厅左栏 420px 竖排大卡
所有玩法混在一起，「四川麻将·」前缀重复、卡片高、需滚动。按用户确认的 demo 方案 2 实现：
一级分类页签（扑克 / 麻将）+ 二级两列紧凑变体网格 + 最近玩过快捷 chips；仍保持「点玩法卡只切换选中、
点底分卡进入玩法页」的既有交互模型。

## 2. 范围

### 做
- `apps/client/src/gameModes.ts`：展示元数据 `family`（`poker`/`mahjong`）、`shortName`、`iconChar`；导出 `GAME_FAMILIES`（顺序：扑克、麻将）与 `GameModeFamily`。
- `apps/client/src/pages/lobby/lobby.vue`：
  - 左栏：标题行（含当前分类玩法数）、最近玩过 chips（复用 `recentModeKeys`、仅列当前可玩玩法、无则不渲染）、分类页签（仅 >1 个可见分类时渲染，含可见玩法计数）、`lobby__mode-list` 改为两列自适应网格；
  - **分类浏览与玩法选中解耦**：页签只切 `viewFamily` 本地状态，不写 store/不写偏好/不触发 `markSelectionTouched`/不修场次；右栏顶部新增当前选中玩法指示（如「当前玩法：血战到底」），明确底分仍属于当前选中玩法；
  - 卡片：短名显示、显式 `iconChar` 徽章、`aria-label` 全名、`.lobby__mode-name` 内嵌视觉隐藏前缀保留全名文本；保留既有锚点类；
  - 左栏宽 420px→520px，卡片紧凑尺寸（精确预算见 D5/D6）。
- 测试：新增 `lobby-mode-families.test.ts`；更新 `mode-theme.test.ts` 图标徽章断言；回归全量 client 与源码闸（ui-tokens/source-boundary/lobby-level-tone/lobby-modes/lobby-prefs/lobby-ux/mahjong-rules-intro/game-modes-variants 等）；`scripts/browser-e2e.mjs` 的玩法卡点击/计数按可见元素过滤。
- 文档：spec/plan/deviation-ledger；demo 已存在不删。

### 不做
- 不改 protocol/config-service/room-service/game-service/game store 语义/接口/载荷/偏好存储格式；
- 不改 GAME_MODES 条目顺序、id、variant、name、theme、description、tagline；不改规则弹层内容；
- 不做收藏/搜索/主推抽屉（后续可选）；不改 `loadLobbyPrefs`/`recordLobbyEnter` 逻辑；
- 不提交既有 `AGENTS.md`。

## 3. 决策表

| # | 决策 | 结论 |
|---|---|---|
| D1 | 数据元数据 | `GameModeFamily = 'poker' \| 'mahjong'`；`GAME_FAMILIES` 固定顺序 `[poker:扑克, mahjong:麻将]`；每条 `GAME_MODES` 显式加 `family`、`shortName`（血战到底/血流成河/红中血战/红中血流/其余=全名）、`iconChar`（按已确认 demo：斗/血/流/中/红/推/晋/跑）。`name` 保持全名不变。 |
| D2 | 可见性/当前浏览分类 | `visibleModes` 仍按 `variantPlayable`/`gamePlayable` 生成全部可玩玩法；`visibleFamilies` 只含 count>0 的分类；`viewFamily: ref<GameModeFamily\|null>` 表示用户浏览的分类，未设置或分类已无可见玩法时回落当前选中可玩玩法的分类，再回落第一个可见分类。`v-show` 必须落在外层 `.lobby__mode-wrap`（整棵子树含 info 隐藏）；保留全部可玩卡片 DOM 与 GAME_MODES 顺序。 |
| D3 | 分类页签交互 | 点击分类页签只设置 `viewFamily`，**不调用 selectMode/不写 store/不 recordLobbyMode/不 markSelectionTouched/不 repairRoomMode**；不丢 `lastBaseScore`、不清 `selectionTouched`，配置在途点页签不影响后续上次选择恢复。真实按钮 `role="tab"`/`aria-selected`，键盘可达；仅 >1 个可见分类时渲染。 |
| D4 | 最近玩过 | 复用 `recentModeKeys`（挂载时加载），映射为当前可玩玩法、去重保序；无最近则不渲染整行；chips 文案用 `shortName`，点击调用 `selectRecent(key)`：先把 `viewFamily` 设为该玩法所属分类，再 `selectMode(key)`（选中该玩法并展示其卡片，与点卡同语义写 lastModeKey）；卡片 `.lobby__mode-recent` 标记保留不变。 |
| D5 | 卡片展示与尺寸预算 | 左列 520px（面板内容宽 484），网格 `repeat(auto-fit, minmax(180px, 1fr))` + gap 8 ⇒ 双列每列 238px；卡片 border-box 扣边框 4 + padding 上下 12/左 16/右 12 ⇒ 内容宽 206，图标 40 + gap 8 ⇒ 文本宽 158：短名 5 字 × `$ftl-font-sm`(26) = 130，文本起点 x=66 → 终点 196，info 图标 32 置右上（right/top 4，起点 x=202）留 6px 间距；tagline `$ftl-font-xs`(22) 两行截断；`.lobby__mode-wrap { position: relative; display:flex; min-width:0 }`（保留 info 定位基准）、`.lobby__mode { width:100%; height:100%; min-width:0 }` 保证同行等高、单卡铺满；`.lobby__mode-text { min-width:0; flex:1 1 auto }`、name ellipsis。短名显示；全名 `:aria-label`；`.lobby__mode-name` 内 `.lobby__mode-name-prefix`（`display:none`、模板内与短名**零空白**拼接）保留完整文本节点；图标首字用 `iconChar`。保留 `.lobby__mode--<theme>`/active/info/recent/tagline/wrap 锚点。 |
| D6 | 布局/样式 | `.lobby__body` 左列 520px（右列内容宽约 730 ⇒ 底分卡 2 张/行；`.lobby__modes-title` 仍严格只含「选择玩法」、`.lobby__levels-title` 仍只含「选择底分」，计数/当前玩法分别放同级 `.lobby__modes-sub`/`.lobby__levels-current`）；新增 `.lobby__modes-head`/`.lobby__modes-sub`/`.lobby__recent*`/`.lobby__family-*`/`.lobby__mode-name-prefix`/`.lobby__levels-head`/`.lobby__levels-current`；卡片紧凑化只用 `$ftl-*` 令牌；不改底分卡样式与 flex-wrap 锚点；不引入硬编码颜色/规则常量/1px/rpx。 |
| D7 | 兼容与探针 | 既有测试依赖全名 `.lobby__mode-name` 文本、DOM 顺序与 `.lobby__mode` 全部可见节点：通过 v-show + 隐藏前缀保持兼容；跨分类旧测试继续绿。`browser-e2e`/探针中取 `.lobby__mode` 点击与计数需按可见性过滤（`offsetParent !== null`/`getComputedStyle`）并验证进入玩法页；新增测试显式断言隐藏 wrap/button/info 的 display、分类页签不改变选中/偏好/底分/场次、配置在途点页签不阻止偏好恢复（含恢复 mahjong:xlch 后麻将 tab 激活/xlch 可见、配置仅扑克或失败时 viewFamily 失效回落扑克不空白）。既有跨分类单测改为先切页签并断言可见；S6.4 若扑克 tab 未选中先点它再找可见跑得快（≥1 而非隐藏计数），改后 `node --check` 校验 e2e/perf 脚本。 |
| D8 | 测试 | `lobby-mode-families.test.ts` 覆盖：数据 family/shortName/iconChar/GAME_FAMILIES；双分类页签名称/计数/aria-selected/默认分类；点麻将页签仅切视图（visible style、store/prefs/baseScore/roomMode 均不变、当前玩法指示仍为原选中）；点卡选中并联动右栏、更新指示；最近 chips 顺序/点击/不跳页；单分类不渲染页签；无玩法空态；短名/隐藏前缀/aria-label/iconChar/等高样式源码锚点（grid/display:none/520px/同名文本零空白）。更新 `mode-theme` 图标徽章期望。 |

## 4. 实现设计

- `gameModes.ts`：`GameModeFamily`、`GameMode.family/shortName/iconChar`、`GAME_FAMILIES`；8 条目补字段（顺序不变）。
- `lobby.vue`：
  - import `GAME_FAMILIES`、类型；helper `displayNameOf(m)`/`namePrefixOf(m)`；
  - `viewFamily` ref；computed `visibleFamilies`/`recentModes`/`selectedVisibleMode`/`activeFamily`（D2）/`activeFamilyCount`/`selectedModeLabel`；
  - `selectFamily(familyId)` 仅写 `viewFamily.value`；
  - 模板：标题行、最近行、分类页签（aria）、`v-for="m in visibleModes"` + `.lobby__mode-wrap` 上 `v-show="m.family === activeFamily"`；卡片短名/隐藏前缀 `aria-label`/`iconChar`；右栏标题加 `.lobby__levels-head` + `.lobby__levels-current`；
  - 样式：左列 520px；grid；卡片尺寸/字体调整；wrap 保留 position:relative；新增样式只用令牌。
- 测试与 e2e 适配：新增 `lobby-mode-families.test.ts`；更新 `mode-theme.test.ts`；更新 `scripts/browser-e2e.mjs`/`perf-waterfall.mjs` 可见元素选择；回归全量 client。

## 5. 测试判据 / DoD

1. 定向 client：新 `lobby-mode-families.test.ts` + `lobby-modes` + `lobby-prefs` + `lobby-ux` + `mode-theme` + `mahjong-rules-intro` + `game-modes-variants` + `ui-tokens` + `source-boundary` + `lobby-level-tone` + `base-score-selection` + `ui-flow` 通过；全量 client（区分既有 app-endpoint 环境失败）。
2. `npm -C apps/client run lint`（vue-tsc）通过。
3. `scripts/browser-e2e.mjs`/`perf-waterfall.mjs` 的玩法卡选择已改为可见元素（不本地跑真栈，提供源码级更新）；工作区仅余 `M AGENTS.md`；提交带 attribution；更新 spec/plan 完成记录与 deviation-ledger；推 `dev`（部署待用户确认）。

## 6. 边界与风险

- 隐藏卡片仅 `v-show`（display:none 子树不可聚焦/不可读）；测试工具仍查到全部可玩卡，兼容既有契约。隐藏前缀 `display:none` 不占宽；可见文本为短名，`textContent` 为全名；后续探针若需匹配短名用可见文本/`aria-label`。
- 页签只浏览不改选中：右栏当前玩法指示保证用户知道底分属于哪个玩法；点玩法卡才改变选中并写 `lastModeKey`/底分对齐/场次修复（既有语义）。
- 左列加宽到 520px 使右列内容宽约 730（底分卡由 3 张/行变为 2 张/行，贴近 demo 2×2；4 张同排阈值右移约 1528 设计宽），接受并记录。
- 多玩法继续增长时页签/网格可扩展；分类切换不新增持久化字段；不改后端/协议/规则。

## 7. 审查记录

- 设计对抗审查（2026-12-21）：阻断 1（页签调 selectMode 丢偏好/清底分/配置竞态→D2/D3 本地 `viewFamily` 只浏览+右栏当前玩法指示+测试）；高 4（两列宽度预算→D5 520px/234px 列宽精确算账+等高/ellipsis；v-show 隐藏整棵 wrap 与 e2e/测试契约→D2/D5/D7 e2e 可见过滤+隐藏 info 测试；v-show 落点→D2/D5 外层 wrap；图标重复→D1 iconChar 按 demo 六字）；低 4（隐藏前缀零空白+display:none→D5；页签 aria/等高/最近胶囊预算→D3/D5；右列折行阈值变化→D6/§6；回归面 DoD 扩展全量 client+源码闸/e2e 源码更新→D7/D8/§5）。全部已处置。

- 计划对抗审查（2026-12-21）：阻断 0；高 4（恢复/初始麻将选中分类回落测试→D7/D8；viewFamily 失效回落实现与仅扑克/fail-safe 测试→D2/D7；最近 chips 跨分类切页签展示目标卡→D4/D8；新测试缺 loginAs userId→D8 实施）；低 3（标题严格文本只放主标题→D6；宽度预算扣边框/wrap position relative→D5/D7；e2e 可见过滤与 S6.4 页签/可见 count/语法校验→D7）。全部已纳入。

## 8. 完成记录（2026-12-21）

- 提交：`8f99c2f`（spec/plan）→ `de61032`（客户端方案 2 + 测试/e2e 适配）→ `5772c0a`（代码审查修复）→ 本收尾文档提交。
- 代码审查：无 Critical；Important 1（uni-app H5 `<button>` 编译为 `uni-button` 无原生键盘行为）已修复：新页签/最近 chips/玩法卡/info 入口补 `tabindex="0"` + Enter/Space 激活、玩法卡 `role="button"`、aria-label 改含完整名+最近+tagline、info 增 `aria-label`；全仓既有 button 同类框架限制记为已知边界。Minor：测试补空态/fail-safe 回落/不可玩最近键过滤/键盘激活；过期注释同步。
- 验证：定向 client 12 文件/203 passed + 1 skipped；全量 client 164 passed + 2 skipped（2281 passed / 2 skipped），仅既有环境失败 `test/app-endpoint.test.ts`（0 test，`.mjs` SyntaxError）；`vue-tsc --noEmit` 通过；`node --check scripts/browser-e2e.mjs scripts/perf-waterfall.mjs` 通过。
- 已知边界/残留：左列 520 使右栏底分卡 2 张/行；6 张麻将 3 行网格在 ≥2 张卡带「最近玩过」徽章并叠加 chips/页签时可能触发列内滚动（可滚不破版）；全仓既有 `<button>` H5 键盘问题不在本片范围；工作区仅余 `M AGENTS.md`。
