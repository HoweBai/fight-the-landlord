# 大厅玩法选择方案 2 实现计划

> 日期：2026-12-21 ｜ spec：`docs/superpowers/specs/2026-12-21-lobby-mode-families-design.md`
> 基线：`dev` @ `715670e`（不提交既有 `AGENTS.md`）

## Global Constraints

- 仅改 `apps/client/src/gameModes.ts`、`apps/client/src/pages/lobby/lobby.vue`、client 测试、`scripts/browser-e2e.mjs`/`perf-waterfall.mjs`、流程文档；不改 protocol/服务端/store 语义/配置键/偏好存储格式。
- 不改 `GAME_MODES` 顺序/id/variant/name/theme/description/tagline；保留既有 DOM 锚点类与全名 `.lobby__mode-name` 文本（隐藏前缀），保留全部可玩卡片 DOM（`v-show` 落 `.lobby__mode-wrap`）。
- 页签只切本地 `viewFamily`，不写 store/prefs/底分/场次；样式只用 `$ftl-*` 令牌、无 1px/裸色/rpx；提交带 `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。

### Task 1: 数据元数据 + 大厅方案2 UI（先红→实现→绿）

**Files:** `apps/client/src/gameModes.ts`、`apps/client/src/pages/lobby/lobby.vue`、`apps/client/test/lobby-mode-families.test.ts`（新）、`apps/client/test/mode-theme.test.ts`、`scripts/browser-e2e.mjs`、`scripts/perf-waterfall.mjs`。

1. **写失败测试**：
   - `mode-theme.test.ts`：图标徽章期望改为 `iconChar`（THEMES 对应 斗/血/流/中/红/推/晋/跑），并断言 GAME_MODES 每条含 family/shortName/iconChar。
   - 新 `lobby-mode-families.test.ts`（脚手架：pinia/stubFetch/mountLobby + 登录用户 `loginAs('u1')`（applySession 写 userId，prefs 才生效）；ALL_MODES 配置启用 ddz/pdk/mahjong 6 变体含 6 张卡）：
     - 数据层：`GAME_FAMILIES=['poker','mahjong']` 名称 扑克/麻将；各条目 family/shortName/iconChar 正确，name 保持全名。
     - 双分类页签：`[扑克 (2), 麻将 (6)]`，`aria-selected`；初始视图随选中 ddz=poker；麻将卡 wrap `style.display==='none'` 且其中 button/info 不可见（父级隐藏；断言 wrap style none）。预置 `activeMode='mahjong'/'xlch'` 挂载 ⇒ 麻将 tab 选中、xlch wrap 可见、扑克 wrap none；配置在途 + prefs `mahjong:xlch/10` resolve 后同样激活麻将并选 xlch。
     - viewFamily 失效回落：点麻将 tab 后 resolve 仅扑克配置（和失败 fail-safe）⇒ 回落扑克 tab、扑克卡可见，不出现全隐藏空白。
     - 点麻将页签：视图切换（扑克 wrap hidden、麻将 6 卡可见），但 `store.activeModeKey/selectedBaseScore/roomMode/loadLobbyPrefs.lastModeKey/recentModeKeys` 均不变，不调用 `recordLobbyMode`（可 spy storage? 断言 prefs 原始对象不变），右栏 `.lobby__levels-current` 仍显示当前选中「斗地主」；点血流成河卡后选中/右栏底分/指示/偏好更新（lastModeKey='mahjong:xlch'），视图保持麻将。
     - 点扑克页签切回：视图恢复扑克、选中仍是血流（不自动改选中）；再点斗地主卡切换选中。
     - 配置在途点页签：先预置 store 配置+prefs lastModeKey=paodekuai/baseScore=80，挂载 pending config，点麻将/扑克页签，resolve 配置后仍恢复 paodekuai/80（页签不 markSelectionTouched）。
     - 最近玩过：recordLobbyEnter('u1','mahjong:xlch',10) 与 ('u1','paodekuai',80) 后挂载，chips 顺序为 跑得快、血流成河（latest first），文案短名；点跨分类 chip「血流成河」⇒ 切到麻将 tab、xlch wrap 可见且 active、仍在 lobby、prefs lastModeKey='mahjong:xlch'；无最近不渲染 `.lobby__recent` 行；`.lobby__mode-recent` 仍只在当前可玩卡上。
     - 单分类（仅麻将/仅扑克）不渲染 `.lobby__family-tabs`；全部关闭空态文案不变；短名/前缀：血流卡 `.lobby__mode-name` text 为 `四川麻将·血流成河`、内部 `.lobby__mode-name-prefix` text `四川麻将·`（零空白拼接）、`:aria-label` 全名、`.lobby__mode-icon-char` 为 `流`；无前缀卡（跑得快/广东推倒胡/山西麻将）不渲染 prefix 节点。
     - 源码样式锚点：`.lobby__body` 520px；`.lobby__mode-list` grid + minmax(180px,1fr)；`.lobby__mode-name-prefix` display:none；`.lobby__mode-wrap` position:relative + display:flex/min-width:0；`.lobby__mode` height:100%；`.lobby__mode-name` 非 xl 且 ellipsis；`.lobby__mode-info` 存在定位；不得含 1px/裸 hex/rpx（由 ui-tokens 兜底）。
     - 既有跨分类测试适配：`lobby-prefs` 恢复 xlch 断言麻将 tab 激活且 xlch wrap 可见；`mahjong-rules-intro` 先点麻将 tab 再找可见卡打开规则（避免对隐藏 info 派发事件）。
   - `browser-e2e.mjs` / `perf-waterfall.mjs`：把 `.lobby__mode` 点击/计数改为可见元素过滤（`offsetParent !== null`），S6.4 若扑克 tab 未选中先点它，等待可见跑得快≥1 并按可见 `.lobby__mode-name` 找；保持回程/保证进玩法页逻辑；改后 `node --check` 两个脚本。
   - 跑红：新测试 + `mode-theme` 失败。

2. **实现**：
   - `gameModes.ts`：`GameModeFamily`、`GameMode.family/shortName/iconChar`、`GAME_FAMILIES`；8 条目补字段（顺序/name/theme/description 不动；iconChar 斗/血/流/中/红/推/晋/跑）。
   - `lobby.vue`：
     - import 新常量/类型；helper `displayNameOf`/`namePrefixOf`；
     - `viewFamily` ref；computed `visibleFamilies`、`recentModes`、`selectedVisibleMode`、`activeFamily`、`activeFamilyCount`、`selectedModeLabel`；`selectFamily` 仅写 `viewFamily`；
     - 模板：`.lobby__modes-head`（标题+当前分类数）；`.lobby__recent`（有最近时）；`.lobby__family-tabs`（>1 分类，button role=tab aria-selected）；`.lobby__mode-list` 内 `v-for visibleModes` 保持顺序，`.lobby__mode-wrap` 上 `v-show="m.family === activeFamily"`；卡片 `:aria-label="m.name"`、iconChar、短名+隐藏前缀（单行模板零空白）；保留 info/wrap/recent 锚点；右栏标题包 `.lobby__levels-head` + `.lobby__levels-current`（`当前玩法：{{ selectedModeLabel }}`）。
     - 样式：左列 520px；`.lobby__mode-list` grid auto-fit minmax(180px,1fr) gap space4；卡片 padding/图标40/gap8/name font-sm/tagline xs 两行/ellipsis；wrap `position:relative; display:flex; min-width:0`、button width/height100% min-width0；info 32px（$ftl-space-9）右上 space2；新增 recent/family/levels-head 样式（全用令牌）；`.lobby__modes-title`/`.lobby__levels-title` 文本严格不变。
   - 跑绿并提交 `feat(client): 大厅玩法选择改为分类页签与变体网格`（带 attribution）。

### Task 2: 代码审查/全量验证/收尾

1. 独立 subagent 代码审查 `715670e..HEAD`（Critical/Important 必修+补测）。
2. 验证：定向 client（新测试+全部 lobby/rule/mode 相关+ui-tokens+source-boundary+lobby-level-tone+ui-flow）；全量 `npm -C apps/client test`（区分既有 app-endpoint 环境失败）；`npm -C apps/client run lint`；`git status --short` 仅 `M AGENTS.md`。
3. 更新 spec/plan 完成记录与 deviation-ledger；显式路径提交文档；推 `dev`（部署待用户确认；如用户后续要求按 handoff §5）；`node scripts/ledger-counts.mjs` 如涉及计数。

## 计划审查记录

- 独立对抗审查（2026-12-21）：阻断 0；高 4（恢复/初始麻将选中分类回落测试→§1 测试+现有跨分类测试适配；viewFamily 失效回落实现与仅扑克/fail-safe 测试→§1；最近 chips 跨分类切页签展示目标卡→§1/D4；新测试缺 loginAs userId→§1 脚手架）；低 3（标题严格文本只放主标题→§1.2；宽度预算扣边框/wrap position:relative→§1.1/§1.2；e2e 可见过滤与 S6.4 页签/可见 count/`node --check`→§1.1）。已全部纳入。

## 完成记录（2026-12-21）

- 提交：`8f99c2f`（spec/plan）、`de61032`（方案 2 实现+测试+e2e 适配）、`5772c0a`（代码审查修复）、本收尾文档提交。
- 代码审查：无 Critical/Important 遗留（Important 键盘可达已修复并补键盘测试；aria/测试缺口/注释已处置）。
- 验证：定向 12 文件 203 passed + 1 skipped；全量 client 164 passed + 2 skipped（2281 passed / 2 skipped）+ 既有 `app-endpoint` 环境失败；`vue-tsc` 通过；`node --check` e2e/perf 通过。
- 工作区仅余 `M AGENTS.md`；未推送/部署（待用户确认）。
