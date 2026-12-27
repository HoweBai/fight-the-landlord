# 后台设置页 IA 重组：玩法页签统一 + 麻将规则子页签 + 通用设置整理 — 设计

- 日期：2026-12-28
- 状态：待对抗审查
- 范围：`admin/` 静态三件套（`index.html` / `app.js` / `style.css`）+ `scripts/verify-admin-static.mjs` + 探针 + 运维文档；
  **不动** CONFIG_KEYS / API / 协议 / 服务端 / 数据库 / 权限真闸
- 用户裁决（2026-12-27~28）：
  1. 玩法顶层页签统一命名，允许适当多；麻将规则卡内拆四个子页签（计分 / 番表 / 结算 / 时长）+ 规则与流程；
     子页签可按变体自定义命名；子页签条要更明显。
  2. 通用设置按评估建议整理：货币经济合并、支付提现精简、风控安全归并、新建「运行与清理」叶、
     代理锚点改名邀请码。
  3. 运行与清理收纳各域定时/清理键（按建议）；紧急止血放风控安全第一个页签；代理锚点改为「邀请码」。

## 1. 背景与问题

- 玩法域顶层页签命名/粒度不统一：`跑得快 → 开关`（实为 2/4 人闸）与 `场次开关` 割裂；`斗地主` 风控页签 id 为 `ddzRisk`、
  其它玩法为 `risk`；麻将变体顶层 3 页签本身合理，但规则卡把 5~12 个分组的超大表单铺成一页，滚动寻找困难。
- 通用设置域存在名不副实、单键页签与隐藏入口：
  - `货币经济 → 经济参数` 含「注册赠送金币 / 货币对账周期」两个无关项；
  - `支付与提现 → 订单与节奏` 把充值订单有效期与平台扫描周期混在一起；
  - `风控安全` 6 个页签里 `设备绑定` 仅 1 键、`检测规则` 仅设备限制 2 键、`谓词与处置` 为内部术语；
    `紧急止血` 埋在最后；`数据与扫描` 是定时/清理类；
  - `roomOps`（房间与机器人）与 `records`（对局记录）在 `CONFIG_IA` 有域但**左树没有叶子**，只能搜索看到扁平结果，无法点进；
  - `agent` 域（`agent.inviteEnabled` / `agent.inviteRequired`）在 `CONFIG_IA` 仍叫「代理 → 开关」，
    但 2026-10-26 起左树已无「通用设置 → 代理」叶；实际编辑入口已在 `运营 → 代理 → 设置` 的三态「注册邀请码」行。

## 2. 范围

### 做

- `CONFIG_IA` 重组（玩法顶层页签 id/名称/归属；通用设置各域页签与键迁移；`agent` 域改名）。
- 新增左树叶「运行与清理」（`CFG_NAV` + `index.html` + 计数锚点），取代无入口的 `roomOps` / `records` 域。
- 麻将 4 类规则编辑器（四川、红中、推倒胡、山西）的规则卡内子页签：全部组常驻 DOM、只切 `hidden`；
  页签条明显化；本地校验失败自动跳到出错子页签并标红点；子页签选择在重渲染/保存后保留。
- 静态闸、jsdom 探针、运维文档同步更新。

### 不做（YAGNI）

- 不改任何配置键：`CONFIG_KEYS` 176 / `LEGACY` 16 / active 160 保持逐键相等；不增删改键、不改校验与默认值。
- 不改协议、config-service、api-gateway 策略、admin-policy、API 路由与角色矩阵；`agent.*` 写面仍仅 super_admin（P-ag0）。
- 不拆麻将 `*_rules` 单键为多配置键（子页签纯前端视图层分组）。
- 不新增「通用设置 → 邀请码」左树叶（避免与 `运营 → 代理 → 设置` 的注册邀请码控件重复；仅改 `CONFIG_IA` 域/页签显示名）。
- 不合并「支付渠道 / 通知通道」凭据页，不改「风控」审核视图，不改「风控」/「风控安全」命名。
- 不改搜索语义（仍为跨域扁平结果，不渲染页签条/子页签条）、不新增 URL 路由、不引入折叠树。
- 不改广告域页内「广告回调」面板结构。

## 3. 方案对比与取舍

| 方案 | 取舍 | 结论 |
|---|---|---|
| A. 玩法顶层只留 3~4 个大页签（玩法规则 / 场次与经济 / 辅助与机器人 / 风控检测） | 页签少但语义过粗：场次开关、金币场经济、计分混在一起；用户反馈「玩法下面的页签可以适当多一点」 | 否决 |
| B. 玩法顶层统一命名、适当细分；规则卡内子页签按内容自定义命名（**本方案**） | 顶层每个概念一页签、名字跨玩法一致；麻将大表单用子页签消解滚动；改动集中在 `CONFIG_IA` + 规则编辑器 | 采纳 |
| C. 麻将子页签跨变体强制同名（流程与时长 / 计分与番型 / 杠分与荒庄结算…） | 名字严谨但冗长、拗口，用户反馈「还不如之前的规则与流程」；不同变体分组本就不同 | 否决 |
| D. 把麻将规则拆成多个配置键，子页签变真页签 | 需改协议/服务端/迁移/键集合，远超本次范围 | 否决 |

## 4. 决策表

| 编号 | 决策 | 理由 |
|---|---|---|
| D1 | 玩法顶层页签统一命名与顺序：`玩法规则 → 计分 → 对局辅助 → AI 机器人 → 场次开关 → 金币场经济 → 风控检测`；按玩法有键则出现，页签 id 统一为 `rules / scoring / assist / robots / rooms / goldEconomy / risk` | 用户裁决：这层名字全玩法统一，适当多。共享概念同 id 便于静态闸与探针维护 |
| D2 | 斗地主：保留 6 页签，顺序调整为 `rules(玩法规则) / assist(对局辅助) / robots(AI 机器人) / rooms(场次开关) / goldEconomy(金币场经济) / risk(风控检测)`；`ddzRisk` id 改为 `risk` | 与统一顺序对齐；键零变化（18 键） |
| D3 | 跑得快：`switches(开关)` 页签的两键（`twoPlayerEnabled` / `nonThreePlayerEnabled`）并入 `rooms(场次开关)`；删 `switches` 页签。剩 5 页签：`rules / scoring / rooms / goldEconomy / risk` | 「开关」名字不统一且只有 2 键；2/4 人闸本质是场次开放条件。键零变化（31 键） |
| D4 | 麻将 6 变体顶层维持 `rules(玩法规则) / rooms(场次开关) / goldEconomy(金币场经济)`；档位表保持在 `玩法规则` 卡上方不参与子页签 | 保证所有玩法都有同名「玩法规则」页签（斗地主只有档位表）；不改键归属 |
| D5 | 麻将规则卡内子页签（**全部组常驻 DOM，只切 hidden**；整卡仍一个保存/还原）。按变体族映射表（admin 侧独立常量，不改 `*_RULES_FORM` 字面量）：<br>`MAHJONG_RULE_SUBTABS`（血战/血流）：规则与流程 `[flow]` / 计分 `[scoring]` / 番表 `[namedFan, additiveFan, optionalFan]` / 结算 `[gang, settle]` / 时长 `[timing]`<br>`HZ_RULE_SUBTABS`（红中两变体）：红中与番型 `[hzHongzhong, hzWildcard, hzFan]` / 规则与流程 `[flow]` / 计分 `[scoring]` / 番表 `[namedFan, additiveFan, optionalFan]` / 结算 `[gang, settle, hzOther]` / 时长 `[timing]`<br>`TDH_RULE_SUBTABS`（推倒胡）：规则与流程 `[switches, pacing]` / 计分 `[gang, multipliers]` / 牌型倍数表 `[fanTable]`<br>`SX_RULE_SUBTABS`（山西）：规则与流程 `[modes, switches, pacing]` / 计分 `[gang, scoring]` / 牌型倍数表 `[fanTable]` | 用户裁决：计分/番表/结算/时长各成一页签；子页签名按变体自定义；全部 DOM 常驻防切页签丢未保存编辑（同 2026-10-27 顶层页签 D3 纪律） |
| D6 | 子页签条视觉明显化：新增 `.mj-subtab-nav`（带边框容器条 + 左侧标签「规则分区」）+ `.mj-subtabs` + `.mj-subtab-btn`（13px、带边框底色、选中蓝色边框/浅蓝底/加粗）+ `.mj-subtab-pane`；挂载在预设栏下方、分组上方 | 用户反馈「这层页签稍微明显一点，不然设置时候难发现」 |
| D7 | 子页签选择态存 `mjSubtabUI`（Map，key = rulesKey），默认首个页签；切换只 `hidden` 不重绘；`paint()`（还原/保存后 loadAll 重绘）沿用已存选择；登出 `showLoginView` 清空 | 保存/还原后停在原分区；切页签不丢未保存输入 |
| D8 | 本地校验失败自动跳转：读出包装 `withSubtabErrorReveal`，`readValue` 抛错后扫描卡内首个非空 `.mj-field-err` 所在 `.mj-subtab-pane`，切到对应子页签、按钮加红点；输入/还原/重绘时按非空错误重算红点 | 错误藏在 hidden 面板里用户看不见；与探针/错误行内协议一致 |
| D9 | 通用设置：<br>• `currency`（货币经济）：单页签 `{ id:'economy', name:'经济与救助' }` = `currency.signupGrant, currency.reliefEnabled, currency.reliefAmount, currency.reliefThresholdCoins`（4 键，无页签条）<br>• `pay`（支付与提现）：`recharge(充值)` = `pay.rechargeEnabled, pay.coinPerYuan, pay.rechargePackages, pay.orderExpireMinutes`（4）；`withdraw(提现)` = `risk.withdrawReAuthEnabled, pay.withdrawEnabled, pay.withdrawMinCoins, pay.withdrawMaxCoinsPerOrder, pay.withdrawDailyMaxCoins, pay.withdrawTimeoutMinutes`（6）<br>• `risk`（风控安全）：`emergency(紧急止血)` 置第一 = `site.maintenanceEnabled, auth.registerEnabled`；`deviceMatch(设备与匹配风控)` = `risk.deviceLimit, risk.deviceWindowDays, risk.predicate.sameDevice, risk.predicate.sameIp, risk.autoThrottle, risk.deviceBindingEnabled`；`clientGate(客户端接入)` = `client.appEnabled, client.h5Enabled`<br>• 新增 `runtimeOps`（运行与清理，group 通用设置）：`rhythm(运行节奏)` = `room.matchNoBotMaxWaitMs, room.matchScanIntervalMs, room.autostartIntervalMs, room.reapIntervalMs, robot.reclaimIntervalMs, currency.reconcileIntervalMs, pay.scanIntervalMs, pay.reconcileIntervalMs, risk.scanIntervalMs`（9）；`retention(保留与清理)` = `record.retentionDays, record.cleanupIntervalMs, risk.deviceRetentionDays, risk.devicesCleanupIntervalMs`（4）<br>• 删除旧 `roomOps` / `records` 域<br>• `agent` 域：`name: '邀请码'`，唯一页签 `{ id:'switches', name:'注册邀请码' }`（无左树叶，键仍两枚）<br>• `dataAds`（广告）不变 | 用户裁决：1 按建议、2 紧急止血为风控安全第一页签、3 改为邀请码。所有键只迁移不增删；`runtimeOps` 收纳 13 键 |
| D10 | 左树新增「运行与清理」叶：`index.html` 加 `#nav-cfg-runtime-btn`（含 `#nav-count-runtime`），位置在「风控安全」与「广告」之间；`CFG_NAV` 加映射；`agent` 不新增叶 | 解决 `roomOps`/`records` 无入口；静态闸 CFG_NAV↔HTML 双向一致检查同步纳入 |
| D11 | 静态闸更新：pdk 改 5 页签断言（含 2/4 人键在 `rooms`）；新增玩法顶层页签 id/名称/顺序交叉断言；新增 `runtimeOps` 键集合与叶断言；`currency/pay/risk/agent` 结构断言；新增子页签映射表完整覆盖（每分组恰好归属一个子页签、全部映射组存在）与 CSS 规则存在断言；保留 160 键相等、无重复、header/tab 无交集断言 | 机械闸跟随结构真源 |
| D12 | 探针更新：`admin-config-tabs-probe.mjs` 改 ddz 顺序/默认、pdk 5 页签与 `rooms` 跨域、麻将顶层仍 3 页签与「去『场次开关』」；新增 `scripts/admin-mahjong-subtabs-probe.mjs` 覆盖子页签切换/DOM 保留/错误自动跳转/红点/重绘保持/变体映射；四个既有麻将表单探针（四川/红中/推倒胡/山西）按需修正 HZ 分组顺序断言；接入 `package.json` 与 `scripts/ci.sh` | 静态闸验不了状态机；同顶层页签探针先例 |
| D13 | 运维文档：`docs/ops/emergency-playbook.md` 路径更新（`货币经济 → 每日救助` → `货币经济 → 经济与救助`；`风控安全 → 谓词与处置` → `风控安全 → 设备与匹配风控`）；`风控安全 → 紧急止血` / `支付与提现 → 充值/提现` / `风控安全 → 客户端接入` 路径保持不变 | 文档路径必须能按图找到 |
| D14 | 邀请码入口说明：`CONFIG_IA.agent` 改名仅影响内部/搜索归属显示；实际配置入口保持 `运营 → 代理 → 设置` 的「注册邀请码」三态行（`renderAgentInviteRow`），不新增重复叶 | 2026-10-26 起代理叶已删除并断言防回潮；避免同一键两处编辑 |

## 5. 实现设计

### 5.1 `CONFIG_IA` 目标结构（键归属）

- 先列全量迁移键，确保 160 键恰好各出现一次：
  - `currency.reconcileIntervalMs`：currency → runtimeOps.rhythm
  - `pay.scanIntervalMs`、`pay.reconcileIntervalMs`：pay.orders → runtimeOps.rhythm
  - `pay.orderExpireMinutes`：pay.orders → pay.recharge
  - `risk.deviceRetentionDays`、`risk.scanIntervalMs`、`risk.devicesCleanupIntervalMs`：risk.data → runtimeOps（retention / rhythm / retention）
  - `room.*` 5 键（`matchNoBotMaxWaitMs`、`matchScanIntervalMs`、`autostartIntervalMs`、`reapIntervalMs`）、`robot.reclaimIntervalMs`、`record.retentionDays`、`record.cleanupIntervalMs`：roomOps/records → runtimeOps
  - `game.paodekuai.twoPlayerEnabled`、`game.paodekuai.nonThreePlayerEnabled`：pdk.switches → pdk.rooms
- 其余键原地不动；`agent.inviteEnabled/inviteRequired` 原地（仅名称改）。
- 域结构（节选）：
  ```js
  // 通用设置
  { id: 'currency', name: '货币经济', tabs: [
    { id: 'economy', name: '经济与救助', keys: ['currency.signupGrant','currency.reliefEnabled','currency.reliefAmount','currency.reliefThresholdCoins'] },
  ]},
  { id: 'pay', name: '支付与提现', tabs: [
    { id: 'recharge', name: '充值', keys: ['pay.rechargeEnabled','pay.coinPerYuan','pay.rechargePackages','pay.orderExpireMinutes'] },
    { id: 'withdraw', name: '提现', keys: [/* 既有 6 键 */] },
  ]},
  { id: 'risk', name: '风控安全', tabs: [
    { id: 'emergency', name: '紧急止血', keys: ['site.maintenanceEnabled','auth.registerEnabled'] },
    { id: 'deviceMatch', name: '设备与匹配风控', keys: ['risk.deviceLimit','risk.deviceWindowDays','risk.predicate.sameDevice','risk.predicate.sameIp','risk.autoThrottle','risk.deviceBindingEnabled'] },
    { id: 'clientGate', name: '客户端接入', keys: ['client.appEnabled','client.h5Enabled'] },
  ]},
  { id: 'runtimeOps', name: '运行与清理', tabs: [
    { id: 'rhythm', name: '运行节奏', keys: [/* 9 键 */] },
    { id: 'retention', name: '保留与清理', keys: [/* 4 键 */] },
  ]},
  { id: 'agent', name: '邀请码', tabs: [{ id: 'switches', name: '注册邀请码', keys: ['agent.inviteEnabled','agent.inviteRequired'] }]},
  { id: 'dataAds', name: '广告', tabs: [{ id: 'all', name: '广告位', keys: ['ad.reliefAdpid'] }]},
  ```
- 玩法域：ddz 6 页签（id 对齐 `rules/assist/robots/rooms/goldEconomy/risk`，顺序按 D2）；pdk 5 页签（D3）；麻将 6 变体 3 页签不变。
- `CONFIG_IA` 头注释同步计数与归属说明；`index.html` 头注释同步通用设置叶列表（新增运行与清理）。

### 5.2 麻将规则卡子页签

- 新增 admin 侧常量（纯字面量，便于静态闸解析）：
  ```js
  const MAHJONG_RULE_SUBTABS = [
    { id: 'flow', name: '规则与流程', groups: ['flow'] },
    { id: 'scoring', name: '计分', groups: ['scoring'] },
    { id: 'fanTables', name: '番表', groups: ['namedFan', 'additiveFan', 'optionalFan'] },
    { id: 'settle', name: '结算', groups: ['gang', 'settle'] },
    { id: 'timing', name: '时长', groups: ['timing'] },
  ];
  const HZ_RULE_SUBTABS = [
    { id: 'hz', name: '红中与番型', groups: ['hzHongzhong', 'hzWildcard', 'hzFan'] },
    { id: 'flow', name: '规则与流程', groups: ['flow'] },
    { id: 'scoring', name: '计分', groups: ['scoring'] },
    { id: 'fanTables', name: '番表', groups: ['namedFan', 'additiveFan', 'optionalFan'] },
    { id: 'settle', name: '结算', groups: ['gang', 'settle', 'hzOther'] },
    { id: 'timing', name: '时长', groups: ['timing'] },
  ];
  const TDH_RULE_SUBTABS = [
    { id: 'flow', name: '规则与流程', groups: ['switches', 'pacing'] },
    { id: 'scoring', name: '计分', groups: ['gang', 'multipliers'] },
    { id: 'fanTables', name: '牌型倍数表', groups: ['fanTable'] },
  ];
  const SX_RULE_SUBTABS = [
    { id: 'flow', name: '规则与流程', groups: ['modes', 'switches', 'pacing'] },
    { id: 'scoring', name: '计分', groups: ['gang', 'scoring'] },
    { id: 'fanTables', name: '牌型倍数表', groups: ['fanTable'] },
  ];
  const mjSubtabUI = new Map(); // rulesKey -> subtab id
  ```
- 共享助手 `buildMjSubtabView(subtabs, groupNodes, stateKey)`：
  - 输入：子页签映射列表、`Map<groupId, Node>`（由各编辑器现有 buildFieldGroup / buildFanGroup / 内联 section 构造）、`rulesKey`。
  - 产出：`div.mj-subtab-nav > span.mj-subtab-label("规则分区") + div.mj-subtabs > button.mj-subtab-btn[type=button][role=tab][data-subtab][aria-selected]`（每个含 `span.mj-subtab-err-dot`），以及每个子页签一个 `div.mj-subtab-pane[data-subtab]`，非当前面板 `hidden`。
  - 未映射的组（防御性）追加到第一个面板，保证设置不丢；静态闸保证映射表覆盖全部组。
  - 状态读 `mjSubtabUI.get(stateKey)` 且有效则采用，否则首个；点击切换只 `applyMjSubtab(id)`（切 active/aria/hidden，写 Map，不重建 DOM）。
  - `revealError()`：查找根内首个文本非空的 `.mj-field-err` → `closest('.mj-subtab-pane')` → `applyMjSubtab(pane.dataset.subtab)` → 该按钮红点显示。
  - `syncErrors()`：遍历所有 `.mj-subtab-btn` 按对应面板内是否有非空 `.mj-field-err` 设置红点显示/隐藏。
- 四个编辑器接入（`paint()` 构建组节点后交给助手；预设栏/横幅/警告留在子页签条外）：
  - `buildMahjongRulesEditor`（四川两变体）：`MAHJONG_RULE_SUBTABS`；`body.append(presetBar, banners, subtabs.root, warnings)`。
  - `buildHzRulesEditor`（红中两变体）：`HZ_RULE_SUBTABS`；HZ 4 组 + 复用四川 8 组按映射分配；`body.append(presetBar, banners, subtabs.root, warnings)`。
  - `buildTdhRulesEditor`：`TDH_RULE_SUBTABS`；`body.append(presetBar, banners, subtabs.root)`。
  - `buildSxRulesEditor`：`SX_RULE_SUBTABS`；同上。
- 读取包装：各编辑器将 `ctx.bind(readWithReveal, paint)` 与保存回调里的 read 均改为包装函数：
  ```js
  const readWithReveal = () => {
    try { return readValue(); }
    catch (err) { subtabs.revealError(); throw err; }
  };
  ```
  四川/红中 `saveExchangeModeRules(..., readWithReveal, ...)`；推倒胡/山西 `ctx.bind(readWithReveal, paint)`（`saveRow` 用 ctx 绑定的 read）。
- 错误红点同步：在规则卡 `body`/`card` 上监听 `input`/`change`（冒泡）调用 `subtabs.syncErrors()`；`paint()`/还原重建后同步清空。
- `showLoginView` 清空 `mjSubtabUI`。

### 5.3 样式（`admin/style.css`）

```css
.mj-subtab-nav { display:flex; align-items:center; gap:10px; flex-wrap:wrap; margin:6px 0 2px;
  padding:6px 8px; border:1px solid var(--border); border-radius:8px; background:var(--panel-2); }
.mj-subtab-label { font-size:11px; letter-spacing:.06em; color:var(--dim); white-space:nowrap; }
.mj-subtabs { display:flex; flex-wrap:wrap; gap:6px; }
.mj-subtab-btn { font-family:inherit; font-size:13px; padding:5px 14px; border:1px solid var(--border);
  border-radius:6px; background:var(--panel); color:var(--dim); cursor:pointer; }
.mj-subtab-btn:hover { color:var(--text); border-color:var(--dim); }
.mj-subtab-btn.active { color:var(--accent); border-color:var(--accent);
  background:rgba(77,163,255,.16); font-weight:600; }
.mj-subtab-err-dot { display:inline-block; width:6px; height:6px; margin-left:5px;
  border-radius:50%; background:var(--err); vertical-align:1px; }
.mj-subtab-pane { display:flex; flex-direction:column; }
.mj-subtab-pane > .mj-group:first-child { border-top:none; margin-top:8px; padding-top:0; }
```

### 5.4 左树与导航

- `admin/index.html`：在 `nav-cfg-riskcfg-btn` 与 `nav-cfg-dataad-btn` 之间插入
  `<button id="nav-cfg-runtime-btn" type="button" class="nav-leaf">运行与清理<span class="nav-count" id="nav-count-runtime"></span></button>`；
  同步头注释（通用设置叶列表）。
- `admin/app.js` `CFG_NAV`：在 riskcfg 与 dataad 之间插入
  `{ leaf: 'nav-cfg-runtime-btn', count: 'nav-count-runtime', domain: 'runtimeOps' }`。
- 既有 `updateCfgNav` / `syncCfgLeafActive` / `openCfgDomain` 循环自动覆盖，无需改逻辑。

### 5.5 静态闸（`scripts/verify-admin-static.mjs`）

- 新增必需 HTML id：`nav-cfg-runtime-btn`（CFG_NAV↔HTML 双向校验已覆盖 `nav-count-runtime`，并把新叶加入必需 id 列表）。
- 更新/新增断言：
  - 玩法顶层：ddz 6 页签 id 顺序 `rules, assist, robots, rooms, goldEconomy, risk`；pdk 5 页签 id 顺序 `rules, scoring, rooms, goldEconomy, risk` 且 `twoPlayerEnabled/nonThreePlayerEnabled` 在 `rooms`，无 `switches`；麻将 6 变体仍 3 页签 id `rules/rooms/goldEconomy`；IA 键总数仍 160、无重复、header/tab 无交集。
  - 通用设置：currency 单页签 `economy/经济与救助` 四键；pay 两页签键集合；risk 三页签顺序 `emergency → deviceMatch → clientGate` 与键集合（保留 clientGate/emergency 断言）；runtimeOps 两页签键集合（13 键）与 `nav-cfg-runtime-btn`；`roomOps`/`records` 旧域 id 不再出现；agent 域 `name: '邀请码'` 与页签名 `注册邀请码`；`dataAds` 不变。
  - 子页签：4 个映射表存在且纯字面量；对 4 类表单的组 id 集合与映射表 groups 做「每个分组恰归属一次、无多余/遗漏」交叉校验（vm 解析或正则提取，参照现有 `iaDomainsForTabs` 方式）；`style.css` 含 `.mj-subtab-nav` / `.mj-subtab-btn` / `.mj-subtab-pane`；`mjSubtabUI`/`withSubtabErrorReveal`/`revealError` 针脚。
  - 保留既有断言（若断言文本引用旧结构需同步改）。

### 5.6 探针

- `scripts/admin-config-tabs-probe.mjs`：
  - ddz 6 页签；默认第一个有键页签仍为「对局辅助」（快照缺 `game.levels.doudizhu`）；`robots` 默认 hidden；切换/空态/DOM 保留用例适配新顺序与 id（`risk`）。
  - pdk 5 页签；默认「场次开关」（快照含 `game.paodekuai.twoPlayerEnabled` 与 `freeRoomEnabled`，合并后第一个有键页签）；`rooms` 面板含 2/4 人键；跨域 `rooms` 配对判别改为点 ddz「场次开关」后切 pdk，仍落 pdk rooms。
  - 麻将：顶层 3 页签、「去『场次开关』」引导、`panel('rooms')` 不变。
- 新增 `scripts/admin-mahjong-subtabs-probe.mjs`（jsdom，接线 `package.json` 与 `scripts/ci.sh`）：
  1. 血战到底规则卡：`.mj-subtab-nav` 含「规则分区」标签与 5 按钮（名称/顺序 `规则与流程/计分/番表/结算/时长`）；默认 `规则与流程` 激活，仅该面板可见；所有 8 组仍在 DOM。
  2. DOM 保留：在「计分」修改 `fanCap`，切「番表」再切回，节点引用相同且值保留。
  3. 错误自动跳转：停在「规则与流程」，把 `fanCap` 改为 99 后点保存 → 自动切「计分」，字段 `.mj-field-err` 有文案，按钮红点可见，无 PUT 请求发出（本地校验拦截）。
  4. 红点清除：改回合法值后红点消失；还原按钮清空错误与 dirty。
  5. 红中血战：6 个按钮（`红中与番型/规则与流程/计分/番表/结算/时长`）；6 组映射在位。
  6. 推倒胡：3 按钮（规则与流程/计分/牌型倍数表）；山西：3 按钮同名。
  7. 切换顶层「场次开关/金币场经济」再回「玩法规则」：子页签仍保持上次选择、DOM 未重建。
  8. 全程零未处理异常/零 `innerHTML`。
- 既有四个麻将表单探针：
  - 四川 `admin-mahjong-rules-form-probe.mjs`：组/字段/番行计数与错误场景保持；如需可按新 DOM 顺序调整。
  - 红中 `admin-hz-rules-form-probe.mjs`：分组顺序断言改为新子页签顺序（红中相关/癞子相关/番型相关 → 换牌与流程 → 计分 → 番表… → 杠与转账/花猪与查叫/其余规则 → 决策时长），并补子页签存在断言。
  - 推倒胡/山西探针：组计数、字段数与保存/校验行为保持；补子页签条存在断言。
- 回归：`pnpm verify:admin`、`pnpm verify:admin-config-tabs`、新增子页签探针、`verify:admin-players`、`verify:admin-agents`、四个麻将表单探针、`node --check admin/app.js`；protocol 门禁测试（`pnpm -C packages/protocol test` 相关 mahjong gate）确认提取的字面量未受影响。

## 6. 测试判据

- 静态闸先红后绿（新增/修改断言）。
- 新子页签探针先红后绿；`admin-config-tabs-probe.mjs` 更新后通过；四个麻将表单探针通过。
- `node --check admin/app.js` 通过；`pnpm verify:admin`、`verify:admin-players`、`verify:admin-agents` 通过；protocol 勾子相关测试通过。
- 页面可见行为：所有玩法顶层页签名称/顺序一致；麻将规则卡子页签显著可见、切换保编辑、校验错自动跳转、红点提示；通用设置各域页签/键与 D9 一致；左树可点进「运行与清理」；「邀请码」在 `运营 → 代理 → 设置` 的注册邀请码行保持可用。

## 7. 边界与风险

- 键迁移易漏/重复：静态闸 160 键相等 + 无重复 + 全部归属校验是硬闸；先改 IA 后跑闸确认红/绿。
- 子页签切 hidden 不重建：必须保证所有 `readValue()` 遍历仍覆盖隐藏面板（DOM 常驻→天然覆盖）；`document` 级 ID 唯一性探针（既有 HZ 探针有 id 唯一断言）继续成立。
- 校验错误在隐藏面板：仅靠 `.mj-field-err` 非空检测；若未来新增错误展示类名需同步 `revealError/syncErrors`（静态闸/探针可发现）。
- 麻将 `paint()`（还原）重绘：`mjSubtabUI` 保留选择；`showLoginView` 清空防跨会话残留。
- `saveExchangeModeRules` 的 `readRules` 异常路径必须走包装后的 `readWithReveal`，否则红中/四川错误不跳转。
- 探针/静态闸大量硬编码旧结构（pdk 六页签、HZ 四组顺序、risk 页签等），需逐条同步；避免只改实现导致闸红。
- `agent` 域无叶是既有状态（2026-10-26 并入运营代理）；本次只改名，不改权限/入口，避免与 `renderAgentInviteRow` 重复。
- 文档路径：`emergency-playbook.md` 两处路径更新；其它文档如出现旧页签名（`数据与扫描` 等）需 grep 同步。
- 风险提示：`runtimeOps` 新叶可见性依赖快照键存在；无键时按既有 `updateCfgNav` 规则自动隐藏。

## 8. 涉及文件

- `admin/app.js`：`CONFIG_IA`（玩法/通用设置/运行与清理/邀请码）、`CFG_NAV`、麻将 4 编辑器子页签助手与映射表、`mjSubtabUI`、校验跳转包装、`showLoginView` 清空、注释更新。
- `admin/index.html`：新增 `nav-cfg-runtime-btn` / `nav-count-runtime`、头注释同步。
- `admin/style.css`：`.mj-subtab-*` 样式。
- `scripts/verify-admin-static.mjs`：结构/键归属/子页签映射/CSS/针脚断言更新。
- `scripts/admin-config-tabs-probe.mjs`：ddz/pdk/麻将顶层断言更新。
- `scripts/admin-mahjong-subtabs-probe.mjs`（新增）+ `package.json` + `scripts/ci.sh`。
- `scripts/admin-hz-rules-form-probe.mjs`（分组顺序断言更新）；其余三个麻将表单探针按需微调。
- `docs/ops/emergency-playbook.md`（两处路径更新）。

## 9. 审查记录

（待独立 reviewer 设计对抗审查后回填）
