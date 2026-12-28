# 后台设置页 IA 重组与麻将规则子页签 — 实现计划

- 日期：2026-12-28
- 设计：[2026-12-28-admin-settings-ia-and-mahjong-subtabs-design.md](../specs/2026-12-28-admin-settings-ia-and-mahjong-subtabs-design.md)（`2f7f59c`）
- 范围：`admin/` 静态三件套 + 静态闸/探针 + 文档；不动协议/服务端/配置键集合

## Global Constraints

- 不改 CONFIG_KEYS / LEGACY / 协议 / API / 权限；active 160 键逐键相等、无重复、header 与 tab 无交集。
- 零 `innerHTML`；`node --check admin/app.js`；提交 attribution：`Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。
- `*_RULES_FORM` 字面量保持纯字面量；子页签映射表是 admin 侧独立常量；`CONFIG_IA` 注释禁写带引号点分键名。
- 每个任务：改/补测试 → 验证 → 单独 commit。

## Task 1：CONFIG_IA 重组 + 左树叶

Files：`admin/app.js`（CONFIG_IA、CFG_NAV、注释）、`admin/index.html`（nav 两叶+注释）。
- 玩法：ddz 顺序 `rules/assist/robots/rooms/goldEconomy/risk`（`ddzRisk`→`risk`）；pdk 删 `switches`，两键并入 `rooms`，5 页签 `rules/scoring/rooms/goldEconomy/risk`；麻将不变。
- 通用：currency 单页签 `{id:'economy',name:'经济与救助'}`（4 键）；pay 两页签 `recharge`（+`pay.orderExpireMinutes`）/`withdraw`（6 键）；risk 三页签 `emergency`（首）→`deviceMatch`→`clientGate`；新增 `runtimeOps`（`rhythm` 9 键 / `retention` 4 键）；删 `roomOps`/`records`；agent `name:'邀请码'` + 页签 `注册邀请码`；dataAds 不变。
- index.html：`nav-cfg-runtime-btn`/`nav-count-runtime`（风控安全与广告间）；`nav-cfg-invite-btn`/`nav-count-invite`（广告与未分组间）。
- CFG_NAV 加两映射；`nav-cfg-agent-btn`/`nav-count-agent` 保持消失。
- 先改 `scripts/verify-admin-static.mjs` 旧结构断言使其失败，再改 IA 跑绿。
- **同 commit 适配** `scripts/admin-config-tabs-probe.mjs` 的 ddz/pdk/通用设置场景（见 Task 4），本任务验证跑 `npm run verify:admin && npm run verify:admin-config-tabs`（审查高 1）。

## Task 2：麻将规则卡子页签

Files：`admin/app.js`、`admin/style.css`。
- 常量：`MAHJONG_RULE_SUBTABS` / `HZ_RULE_SUBTABS` / `TDH_RULE_SUBTABS` / `SX_RULE_SUBTABS`（spec §5.2 原文）+ `mjSubtabUI`。
- 助手 `buildMjSubtabView(subtabs, groupNodes, stateKey, { flat })`：flat=全组平铺无页签条；非 flat 建 `.mj-subtab-nav`（label 规则分区 + `.mj-subtabs[role=tablist]` + 按钮 `.mj-subtab-btn[role=tab]` + `.mj-subtab-err-dot`）+ `.mj-subtab-pane[hidden]`；pane 按 `groups` 数组顺序；`clearErrors/revealError`（展开祖先 details）/`syncErrors`；`applyMjSubtab` 只切 hidden，写 `mjSubtabUI`。
- `withSubtabErrorReveal(getView, readValue)`；四编辑器 `let subtabsView=null`，`readWithReveal` 只建一次；ctx.bind / saveExchangeModeRules / 横幅按钮全部用 `readWithReveal`。
- 监听挂每次 paint 新建的 `subtabs.root`（input/change → syncErrors；SX 实时重算互斥错误）。
- 4 编辑器 paint 接入映射；搜索 `flat`：`buildKeyCard(key,{flat})`→`buildStructCard(key,{flat})`→`ctx.flat`；`showLoginView` 清 `mjSubtabUI`。
- SX_RULES_FORM：`sx.scoringMode`→`scoring` 组、`sx.dealerMultiplier`→`scoring` 组；HZ `hzOther` note 去掉「下方」。
- style.css 加 `.mj-subtab-*` 规则。
- 同步改静态闸精确串 `'if (STRUCT_KEYS.has(key)) return buildStructCard(key);'` → 匹配 `{ flat }` 新调用（审查高 2）。
- 同步改 `scripts/admin-hz-rules-form-probe.mjs` 分组顺序断言为 pane 顺序唯一真源：`hzHongzhong,hzWildcard,flow,scoring,hzFan,namedFan,additiveFan,optionalFan,gang,settle,hzOther,timing`（审查低 8）；更新 SX `modes.note` 文案（去掉计分方式）（审查低 9）。
- 验证：`node --check admin/app.js`；`npm run verify:admin`；四个既有麻将表单探针（用 `npm run verify:admin-{mahjong-rules,hz,tdh,sx}-rules`）。

## Task 3：静态闸补全新断言

Files：`scripts/verify-admin-static.mjs`。
- 必需 id + CFG_NAV↔HTML；全部非 overview 域有叶；玩法顶层 id/顺序；pdk 5 页签键归属；通用设置各域键集合/顺序；runtimeOps 13 键；agent 邀请码；旧 roomOps/records/switches/ddzRisk 消失。
- 子页签：4 映射表 vm 解析 + 按表单分块（MAHJONG 8 / HZ 12 / TDH 5 / SX 6）恰覆盖面；SX 两字段在 `scoring` 组；CSS 正则块；针脚 `mjSubtabUI`/`withSubtabErrorReveal`/`revealError`/`setAttribute('role', 'tablist')`/`setAttribute('role', 'tab')`/`flat: true`。
- 旧结构消失用 vm 解析 CONFIG_IA 后按域断言（pdk.tabs 无 switches、无 roomOps/records 域、ddz 无 ddzRisk），禁整文件 includes（审查高 3）。

## Task 4：探针更新与新增

Files：`scripts/admin-config-tabs-probe.mjs`、`scripts/admin-mahjong-subtabs-probe.mjs`（新）、`package.json`、`scripts/ci.sh`、`scripts/admin-hz-rules-form-probe.mjs`。
- tabs probe：SNAPSHOT 补 `game.paodekuai.nonThreePlayerEnabled:true`、`game.paodekuai.risk.autoThrottleScore:0.8` 及通用设置夹具键；ddz 6 页签/默认对局辅助；pdk 5 页签/默认场次开关/rooms 含 2/4 人/跨域先选 ddz `risk` 再切 pdk 落 `rooms`；通用设置场景（runtimeOps 叶、邀请码叶、risk 默认紧急止血、pay 2 页签、currency 单页签标题）。
- 新 `admin-mahjong-subtabs-probe.mjs`：按 spec §5.6 用例 1–12（5/6/4/4 按钮与名称、12 组 HZ、DOM 保留、错误跳转+红点、陈旧错误、折叠番表 open、红点清除、SX 互斥实时清除、还原/保存/登出保持、搜索 flat）。jsdom 结构参照现有探针，接入 `ci.sh` 与 package.json `verify:admin-mahjong-subtabs`。
- HZ 探针：分组全局顺序断言改为新子页签顺序（仍 12 组）。

## Task 5：文档同步

Files：`docs/ops/emergency-playbook.md`（每日救助→经济与救助；谓词与处置→设备与匹配风控；开关路径实指；场次/经济开关→场次开关 / 金币场经济）、`docs/games/mahjong.md`（子页签说明、修正过时 JSON 描述）、`admin/index.html`/`admin/app.js` 注释（设备与匹配风控、叶数）。

## 验证与提交

- 每任务单独 commit；最终：
  `node --check admin/app.js`
  `npm run verify:admin`
  `npm run verify:admin-config-tabs`
  `npm run verify:admin-mahjong-subtabs`
  `npm run verify:admin-players`
  `npm run verify:admin-agents`
  `npm run verify:admin-mahjong-rules`、`npm run verify:admin-hz-rules`、`npm run verify:admin-tdh-rules`、`npm run verify:admin-sx-rules`（依赖 protocol build，用 npm 脚本；审查低 7）
  `pnpm -C packages/protocol test`（mahjong gate 相关）
- 代码审查（独立 reviewer）→ 修复 Critical/Important → 全量验证 → 推 dev → `bash scripts/deploy/deploy-dev.sh` 部署测试服。

## 计划审查记录

独立 reviewer 计划对抗审查（3 高? 实为 6 高 5 低）处置：
- 高 1：Task 1 同 commit 适配 tabs probe 并跑 verify:admin-config-tabs。
- 高 2：Task 2 同改静态闸精确串 buildStructCard(key) → 带 flat。
- 高 3：静态闸旧结构断言改 vm 解析按域断言，禁整文件 includes。
- 高 4：四川/HZ 番表错误用越界/非整数（空值写 0 不抛错）。
- 高 5：HZ 互斥探针配方改为 先开 meldable+discardable → 勾 discardMeldable → 关 meldable → 保存。
- 高 6：静态闸针脚改 setAttribute('role','tablist'/'tab')。
- 低 7：麻将表单探针用 npm run verify:admin-*-rules（先 build）。
- 低 8：HZ 期望顺序以 pane 顺序唯一真源（hzHongzhong,hzWildcard,flow,scoring,hzFan,namedFan,additiveFan,optionalFan,gang,settle,hzOther,timing），Task 2 同步改 HZ 探针。
- 低 9：SX modes.note 文案同步去掉计分方式。
- 低 10：revealError 只取 pane 内错误并判空；clearErrors 清卡内全部错误。
- 低 11：SX 互斥用例先停「计分」再保存。

## 代码审查记录

独立 reviewer 审 `de64101..HEAD`：0 Critical / 0 Important / 3 Minor，均已修（提交 `b4e74c6`）：
- 探针补强：还原/保存重绘断言节点换新 + dirty/错误清除；推倒胡番表越界展开 details 断言。
- 静态闸补 `flat: ctx.flat` / `revealError` / `dot.hidden` 针脚。
- 更新静态闸 §13 注释（邀请码叶 2026-12-28 重新加入，旧 nav-cfg-agent-btn 仍不存在）。
