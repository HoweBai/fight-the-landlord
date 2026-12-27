# 后台设置页 IA 重组：玩法页签统一 + 麻将规则子页签 + 通用设置整理 — 设计

- 日期：2026-12-28
- 状态：对抗审查已修订（1 阻断 + 7 高 + 8 低，见 §9），待实现计划
- 范围：`admin/` 静态三件套（`index.html` / `app.js` / `style.css`）+ `scripts/verify-admin-static.mjs` + 探针 + 文档；
  **不动** CONFIG_KEYS / API / 协议 / 服务端 / 数据库 / 权限真闸
- 用户裁决（2026-12-27~28）：
  1. 玩法顶层页签统一命名，允许适当多；麻将规则卡内拆四个子页签（计分 / 番表 / 结算 / 时长）+ 规则与流程；
     子页签可按变体自定义命名；子页签条要更明显。
  2. 通用设置按评估建议整理：货币经济合并、支付提现精简、风控安全归并、新建「运行与清理」叶、
     代理改为「邀请码」。
  3. 运行与清理收纳各域定时/清理键（按建议）；紧急止血放风控安全第一个页签；代理改为「邀请码」。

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
    但 2026-10-26 起左树已无「通用设置 → 代理」叶（实际编辑入口之一在 `运营 → 代理 → 设置` 的三态「注册邀请码」行）。
    用户裁决「改为邀请码」＝提供一个可见的「邀请码」入口并改名。

## 2. 范围

### 做

- `CONFIG_IA` 重组（玩法顶层页签 id/名称/归属；通用设置各域页签与键迁移；`agent` 域改名「邀请码」）。
- 新增左树叶「运行与清理」与「邀请码」（`CFG_NAV` + `index.html` + 计数锚点），取代无入口的 `roomOps` / `records` 域。
- 麻将 4 类规则编辑器（四川、红中、推倒胡、山西）的规则卡内子页签：全部组常驻 DOM、只切 `hidden`；
  页签条明显化；本地校验失败自动跳到出错子页签（含展开折叠番表）并标红点；子页签选择在重绘/保存后保留；
  搜索态保持整卡平铺（无子页签条、不隐藏任何字段）。
- 静态闸、jsdom 探针、运维文档同步更新。

### 不做（YAGNI）

- 不改任何配置键：`CONFIG_KEYS` 176 / `LEGACY` 16 / active 160 保持逐键相等；不增删改键、不改校验与默认值。
- 不改协议、config-service、api-gateway 策略、admin-policy、API 路由与角色矩阵；`agent.*` 写面仍仅 super_admin（P-ag0）。
- 不拆麻将 `*_rules` 单键为多配置键（子页签纯前端视图层分组）。
- 不删除 `运营 → 代理 → 设置` 既有「注册邀请码」三态行；「邀请码」叶与它写同一快照键（保存后均刷新）。
- 不合并「支付渠道 / 通知通道」凭据页，不改「风控」审核视图，不改「风控」/「风控安全」命名。
- 不改搜索匹配语义（仍为跨域扁平结果，不渲染页签条/子页签条）；搜索命中的结构化规则卡平铺展示全部字段。
- 不新增 URL 路由、不引入折叠树。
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
| D5 | 麻将规则卡内子页签（**全部组常驻 DOM，只切 hidden**；整卡仍一个保存/还原）。按变体族映射表（admin 侧独立常量，不改 `*_RULES_FORM` 字面量；pane 内组顺序按 `groups` 数组，未映射组兜底追加首个 pane 末尾）：<br>**`MAHJONG_RULE_SUBTABS`（血战/血流）**：规则与流程 `[flow]` / 计分 `[scoring]` / 番表 `[namedFan, additiveFan, optionalFan]` / 结算 `[gang, settle]` / 时长 `[timing]`<br>**`HZ_RULE_SUBTABS`（红中两变体）**：红中与癞子 `[hzHongzhong, hzWildcard]` / 规则与流程 `[flow]` / 计分 `[scoring]` / 番型与番表 `[hzFan, namedFan, additiveFan, optionalFan]` / 结算 `[gang, settle, hzOther]` / 时长 `[timing]`<br>**`TDH_RULE_SUBTABS`（推倒胡）**：动作与胡牌 `[switches]` / 流局与时长 `[pacing]` / 计分 `[gang, multipliers]` / 牌型倍数表 `[fanTable]`<br>**`SX_RULE_SUBTABS`（山西）**：玩法模式与开关 `[modes, switches]` / 流局与时长 `[pacing]` / 计分 `[gang, scoring]` / 牌型倍数表 `[fanTable]`<br>另：山西 admin 表单分组归属微调——`sx.scoringMode`（计分模式）由 `modes` 组移入 `scoring` 组、`sx.dealerMultiplier`（庄闲倍率）由 `pacing` 组移入 `scoring` 组（只改 `SX_RULES_FORM` 字段所在分组，组 id/标题/字段 path 集合不变；协议门禁按扁平字段校验不受影响）；红中 `HZ_RULES_FORM` 的 `hzOther` 组 note 删除「下方复用…」措辞（子页签化后无「下方」） | 用户裁决：计分/番表/结算/时长各成一页签；子页签名按变体自定义且名实相符（审查高 8/9：红中「癞子」与「番型」归属、山西计分模式/庄闲倍率错位） |
| D6 | 子页签条视觉明显化：新增 `.mj-subtab-nav`（带边框容器条 + 左侧标签「规则分区」）+ `.mj-subtabs[role=tablist]` + `.mj-subtab-btn[role=tab]`（13px、带边框底色、选中蓝色边框/浅蓝底/加粗）+ `.mj-subtab-pane`；挂载在预设栏下方、分组上方；错误红点 `.mj-subtab-err-dot` 用 `dot.hidden` 控制显隐 | 用户反馈「这层页签稍微明显一点，不然设置时候难发现」 |
| D7 | 子页签选择态存 `mjSubtabUI`（Map，key = rulesKey），默认首个页签；切换只 `hidden` 不重绘；`paint()`（还原/保存后 loadAll 重绘）沿用已存选择；登出 `showLoginView` 清空 | 保存/还原后停在原分区；切页签不丢未保存输入 |
| D8 | 本地校验失败自动跳转：共享助手 `withSubtabErrorReveal(getView, readValue)`——读取前清空卡内所有 `.mj-field-err` 文本（消除陈旧错误），`readValue` 抛错后 `view.revealError()`：定位本次唯一非空 `.mj-field-err` → 展开其所有祖先 `<details>` → 切到其所在 `.mj-subtab-pane` → 同步红点。所有读取入口（`ctx.bind`、`saveExchangeModeRules`、横幅「移除/补齐并保存」按钮）都必须走包装后的 read；SX 互斥错误在输入/change 时实时重算，修复后文案与红点自动消失 | 错误藏在 hidden 面板/折叠 details 里看不见；审查高 2/3/4、低 11 |
| D9 | 通用设置：<br>• `currency`（货币经济）：单页签 `{ id:'economy', name:'经济与救助' }` = `currency.signupGrant, currency.reliefEnabled, currency.reliefAmount, currency.reliefThresholdCoins`（4 键，无页签条）<br>• `pay`（支付与提现）：`recharge(充值)` = `pay.rechargeEnabled, pay.coinPerYuan, pay.rechargePackages, pay.orderExpireMinutes`（4）；`withdraw(提现)` = `risk.withdrawReAuthEnabled, pay.withdrawEnabled, pay.withdrawMinCoins, pay.withdrawMaxCoinsPerOrder, pay.withdrawDailyMaxCoins, pay.withdrawTimeoutMinutes`（6）<br>• `risk`（风控安全）：`emergency(紧急止血)` 置第一 = `site.maintenanceEnabled, auth.registerEnabled`；`deviceMatch(设备与匹配风控)` = `risk.deviceLimit, risk.deviceWindowDays, risk.predicate.sameDevice, risk.predicate.sameIp, risk.autoThrottle, risk.deviceBindingEnabled`；`clientGate(客户端接入)` = `client.appEnabled, client.h5Enabled`<br>• 新增 `runtimeOps`（运行与清理，group 通用设置）：`rhythm(运行节奏)` = `room.matchNoBotMaxWaitMs, room.matchScanIntervalMs, room.autostartIntervalMs, room.reapIntervalMs, robot.reclaimIntervalMs, currency.reconcileIntervalMs, pay.scanIntervalMs, pay.reconcileIntervalMs, risk.scanIntervalMs`（9）；`retention(保留与清理)` = `record.retentionDays, record.cleanupIntervalMs, risk.deviceRetentionDays, risk.devicesCleanupIntervalMs`（4）<br>• 删除旧 `roomOps` / `records` 域<br>• `agent` 域：`name: '邀请码'`，唯一页签 `{ id:'switches', name:'注册邀请码' }`（键仍两枚）<br>• `dataAds`（广告）不变 | 用户裁决：1 按建议、2 紧急止血为风控安全第一页签、3 改为邀请码。所有键只迁移不增删；`runtimeOps` 收纳 13 键 |
| D10 | 左树新增两叶：<br>• `#nav-cfg-runtime-btn`（运行与清理，`#nav-count-runtime`），位于「风控安全」与「广告」之间，domain `runtimeOps`<br>• `#nav-cfg-invite-btn`（邀请码，`#nav-count-invite`），位于「广告」与「未分组」之间，domain `agent`；旧 id `nav-cfg-agent-btn` / `nav-count-agent` 保持不存在<br>同步 `CFG_NAV` 与 `index.html` 注释（通用设置叶列表、配置叶计数注「其余 12 叶…」按实现实点算） | 解决隐藏域无入口；让「邀请码」在界面可见可点（审查高 7）；静态闸补「每个非 overview 的 IA 域都有 CFG_NAV 叶」|
| D11 | 静态闸更新：pdk 5 页签断言（2/4 人键在 `rooms`、无 `switches`）；玩法顶层 id/名称/顺序交叉断言；`currency/pay/risk/runtimeOps/agent` 结构断言（含 `runtimeOps` 13 键、旧 `roomOps`/`records` 域消失）；新增 `nav-cfg-runtime-btn`/`nav-cfg-invite-btn` 必需 id 与全部非 overview 域有叶断言；子页签映射表完整覆盖（按表单分别 vm 解析：MAHJONG 8 / HZ 12 / TDH 5 / SX 6 组，每分组恰归属一次，禁止整文件 includes 假绿）；CSS 正则块匹配 `.mj-subtab-nav/.mj-subtab-btn/.mj-subtab-err-dot/.mj-subtab-pane`；针脚 `mjSubtabUI` / `withSubtabErrorReveal` / `revealError` / `role="tablist"`；`CONFIG_IA` 块内注释禁止出现带引号的点分键名（静态闸会收集） | 机械闸跟随结构真源；审查低 14/15 |
| D12 | 探针更新与新增（见 §5.6）：`admin-config-tabs-probe.mjs` 适配 ddz/pdk/麻将顶层 + 通用设置场景；新增 `scripts/admin-mahjong-subtabs-probe.mjs` 覆盖子页签切换 / DOM 保留 / 搜索平铺 / 错误跳转（含折叠番表展开、SX 互斥、红点清除）/ 重绘与登出状态；四个既有麻将表单探针按需修正（红中分组顺序、子页签存在） | 静态闸验不了状态机与可见性；审查高 6、低 12 |
| D13 | 文档/注释同步：`docs/ops/emergency-playbook.md` 更新路径（`货币经济 → 每日救助` → `货币经济 → 经济与救助`；`风控安全 → 谓词与处置` → `风控安全 → 设备与匹配风控`；`玩法 → 对应玩法/变体 → 开关` 改为「玩法顶部开关卡/麻将总览」类实指；`场次/经济开关` → `场次开关 / 金币场经济`）；`admin/index.html` 头注释（「风控安全 → 设备绑定」→「风控安全 → 设备与匹配风控」）；`docs/games/mahjong.md` 补子页签说明并修正过时的「仅山西仍为 JSON」描述；`admin/app.js` CFG_NAV 注释叶数 | 文档路径必须能按图找到；审查低 16 |
| D14 | 「邀请码」两处编辑关系：新增可见叶「邀请码」走 `CONFIG_IA.agent`（super_admin 可写、operator 只读，受 P-ag0 限制）；`运营 → 代理 → 设置` 既有三态行保留（super_admin 可写），两者写同一快照键，保存后各自刷新 | 满足「改为邀请码」+ operator 可见；不删既有探针锚点 `#ag-invite-row` |

## 5. 实现设计

### 5.1 `CONFIG_IA` 目标结构（键归属）

- 全量迁移键（确保 160 键恰好各出现一次）：
  - `currency.reconcileIntervalMs`：currency → runtimeOps.rhythm
  - `pay.scanIntervalMs`、`pay.reconcileIntervalMs`：pay.orders → runtimeOps.rhythm
  - `pay.orderExpireMinutes`：pay.orders → pay.recharge
  - `risk.deviceRetentionDays`、`risk.scanIntervalMs`、`risk.devicesCleanupIntervalMs`：risk.data → runtimeOps（retention / rhythm / retention）
  - `room.*` 4 键（`matchNoBotMaxWaitMs`、`matchScanIntervalMs`、`autostartIntervalMs`、`reapIntervalMs`）+ `robot.reclaimIntervalMs` + `record.retentionDays` + `record.cleanupIntervalMs`：roomOps/records → runtimeOps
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
- `CONFIG_IA` 头注释同步归属说明；**注释中不得出现带引号的点分键名**（静态闸收集引号键名会误计）。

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
    { id: 'hz', name: '红中与癞子', groups: ['hzHongzhong', 'hzWildcard'] },
    { id: 'flow', name: '规则与流程', groups: ['flow'] },
    { id: 'scoring', name: '计分', groups: ['scoring'] },
    { id: 'fanTables', name: '番型与番表', groups: ['hzFan', 'namedFan', 'additiveFan', 'optionalFan'] },
    { id: 'settle', name: '结算', groups: ['gang', 'settle', 'hzOther'] },
    { id: 'timing', name: '时长', groups: ['timing'] },
  ];
  const TDH_RULE_SUBTABS = [
    { id: 'switches', name: '动作与胡牌', groups: ['switches'] },
    { id: 'pacing', name: '流局与时长', groups: ['pacing'] },
    { id: 'scoring', name: '计分', groups: ['gang', 'multipliers'] },
    { id: 'fanTables', name: '牌型倍数表', groups: ['fanTable'] },
  ];
  const SX_RULE_SUBTABS = [
    { id: 'modes', name: '玩法模式与开关', groups: ['modes', 'switches'] },
    { id: 'pacing', name: '流局与时长', groups: ['pacing'] },
    { id: 'scoring', name: '计分', groups: ['gang', 'scoring'] },
    { id: 'fanTables', name: '牌型倍数表', groups: ['fanTable'] },
  ];
  const mjSubtabUI = new Map(); // rulesKey -> subtab id
  ```
- 山西表单字段归组微调：`SX_RULES_FORM.groups` 中把 `{ path:'sx.scoringMode', ... }` 从 `modes.fields` 移到 `scoring.fields` 开头；把 `{ path:'sx.dealerMultiplier', ... }` 从 `pacing.fields` 移到 `scoring.fields`（`pacing` 保留 `claimWindowMs`、`sx.drawWallStacks`、`sx.drawWallStacksPerGang`）。组 id/标题/字段 path 集合不变；协议门禁扁平字段断言不受影响。红中 `HZ_RULES_FORM` 的 `hzOther.note` 改为不含「下方」的措辞（如「听牌/查叫相关的红中行为。」）。
- 共享助手 `buildMjSubtabView(subtabs, groupNodes, stateKey, { flat = false } = {})`：
  - `flat`（搜索态）：不建页签条/面板，返回一个 `div.mj-groups` 按原构造顺序平铺全部组节点；不读写 `mjSubtabUI`；`revealError/syncErrors` 为空操作或仍清错误。
  - 非 flat：构造 `div.mj-subtab-nav > span.mj-subtab-label("规则分区") + div.mj-subtabs[role=tablist] > button.mj-subtab-btn[type=button][role=tab][data-subtab][aria-selected]`（每个含 `span.mj-subtab-err-dot`，初始 `hidden = true`），以及每个子页签一个 `div.mj-subtab-pane[data-subtab]`，非当前面板 `hidden`。
  - pane 内按 `subtab.groups` 数组顺序取 `groupNodes` 节点；未映射的组（防御性）追加到第一个 pane 末尾，保证设置不丢；静态闸保证映射表覆盖全部组。
  - 状态读 `mjSubtabUI.get(stateKey)` 有效则采用，否则首个；点击切换只 `applyMjSubtab(id)`（切 active/aria/hidden、写 Map，不重建 DOM）。
  - `clearErrors()`：清空根内全部 `.mj-field-err` 文本。
  - `revealError()`：取根内首个文本非空 `.mj-field-err` → 循环打开其所有祖先 `<details>`（`open = true`）→ `closest('.mj-subtab-pane')` → `applyMjSubtab(pane.dataset.subtab)` → `syncErrors()`。
  - `syncErrors()`：每个页签按钮红点 `dot.hidden = !该面板内存在非空 .mj-field-err`。
- 共享读取包装（固定在编辑器作用域，`subtabsRef` 可变指向本次 paint 的 view）：
  ```js
  function withSubtabErrorReveal(getView, readValue) {
    return () => {
      const view = getView();
      if (view) view.clearErrors();
      try {
        return readValue();
      } catch (err) {
        if (view) view.revealError();
        throw err;
      }
    };
  }
  ```
  四个编辑器各自 `let subtabsView = null;`，`paint()` 里赋值；`const readWithReveal = withSubtabErrorReveal(() => subtabsView, readValue);` 只创建一次（避免重绘后闭包指向旧 DOM）。所有读取入口均使用 `readWithReveal`：
  - 四川/红中：`ctx.bind(readWithReveal, paint)`、`saveExchangeModeRules(..., readWithReveal, ...)`（含横幅「移除未知字段并保存」「按服务端默认补齐」按钮）。
  - 推倒胡/山西：`ctx.bind(readWithReveal, paint)`、横幅「移除未知字段并保存」按钮也改用 `readWithReveal`（不得直调 `readValue`）。
- 输入/change 监听挂在**本次 paint 新建的 `subtabsRoot`**（随 DOM 销毁，不挂常驻 body/card，防重绘累积监听）：`input`/`change`（冒泡）→ `view.syncErrors()`；山西额外实时重算互斥错误（`sx.baopaiMode==='notReadyPaysAll' && sx.tingMode!=='required'` 时写 `baopaiMode` 行 errEl，否则清空）再 `syncErrors()`。
- 四个编辑器 `paint()` 接入：
  - 四川：构建 8 组节点 Map → `subtabs = buildMjSubtabView(MAHJONG_RULE_SUBTABS, nodes, rulesKey, { flat: ctx.flat })`；`body.append(presetBar, banners, subtabs.root, warnings)`。
  - 红中：4 红中组 + 8 四川组 → `HZ_RULE_SUBTABS`；`body.append(presetBar, banners, subtabs.root, warnings)`。
  - 推倒胡：5 组 → `TDH_RULE_SUBTABS`；`body.append(presetBar, banners, subtabs.root)`。
  - 山西：6 组 → `SX_RULE_SUBTABS`；`body.append(presetBar, banners, subtabs.root)`。
- 搜索平铺：`renderConfigRows` 搜索分支调用 `buildKeyCard(key, { flat: true })` → `buildStructCard(key, { flat: true })` → `ctx.flat = true` → 编辑器 `paint()` 走 flat 分支（无子页签条、所有组/字段可见、保持原组顺序）；非搜索路径 `flat=false`。`buildKeyCard` 仅有搜索与 `renderCfgDomain` 两个调用点。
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

- `admin/index.html` 通用设置组：
  - 在 `nav-cfg-riskcfg-btn` 与 `nav-cfg-dataad-btn` 之间插入
    `<button id="nav-cfg-runtime-btn" type="button" class="nav-leaf">运行与清理<span class="nav-count" id="nav-count-runtime"></span></button>`；
  - 在 `nav-cfg-dataad-btn` 与 `nav-cfg-ungrouped-btn` 之间插入
    `<button id="nav-cfg-invite-btn" type="button" class="nav-leaf">邀请码<span class="nav-count" id="nav-count-invite"></span></button>`；
  - 同步头注释（通用设置叶列表、设备绑定路径描述）。
- `admin/app.js` `CFG_NAV`：在 riskcfg 与 dataad 之间插入
  `{ leaf: 'nav-cfg-runtime-btn', count: 'nav-count-runtime', domain: 'runtimeOps' }`；
  在 dataad 与 ungrouped 之间插入
  `{ leaf: 'nav-cfg-invite-btn', count: 'nav-count-invite', domain: 'agent' }`。
- `updateCfgNav` / `syncCfgLeafActive` / `openCfgDomain` 循环自动覆盖；`nav-cfg-agent-btn`/`nav-count-agent` 保持不出现。

### 5.5 静态闸（`scripts/verify-admin-static.mjs`）

- 必需 HTML id 列表加入 `nav-cfg-runtime-btn`、`nav-cfg-invite-btn`；CFG_NAV↔HTML 双向校验自然覆盖计数 id。
- 新增/更新断言：
  - 玩法顶层：ddz 6 页签 id 顺序 `rules, assist, robots, rooms, goldEconomy, risk`；pdk 5 页签 id 顺序 `rules, scoring, rooms, goldEconomy, risk` 且 `twoPlayerEnabled/nonThreePlayerEnabled` 在 `rooms`，无 `switches`；麻将 6 变体仍 3 页签 id `rules/rooms/goldEconomy`；IA 键总数仍 160、无重复、header/tab 无交集。
  - 通用设置：currency 单页签 `economy/经济与救助` 四键；pay 两页签键集合；risk 三页签顺序 `emergency → deviceMatch → clientGate` 与键集合（保留 clientGate/emergency 断言）；runtimeOps 两页签键集合（13 键）与 `nav-cfg-runtime-btn`；`roomOps`/`records` 旧域 id 不再出现；agent 域 `name: '邀请码'` 与页签 `注册邀请码`、旧 `nav-cfg-agent-btn`/`nav-count-agent` 仍不存在、新 `nav-cfg-invite-btn` 存在；`dataAds` 不变；**所有非 overview/非 ungrouped 的 IA 域 id 都必须在 CFG_NAV domain 列表出现**。
  - 子页签：4 个映射表存在且纯字面量；按表单分别解析组 id（MAHJONG 8 / HZ 12 / TDH 5 / SX 6）与映射表 groups 做「恰归属一次、无多余/遗漏」交叉校验（用 vm 解析，不做整文件 includes）；验证山西表单 `sx.scoringMode`/`sx.dealerMultiplier` 位于 `scoring` 组。
  - `style.css` 用正则块断言 `.mj-subtab-nav\s*{` / `.mj-subtab-btn\s*{` / `.mj-subtab-err-dot\s*{` / `.mj-subtab-pane\s*{`（不用裸 includes）。
  - 针脚：`mjSubtabUI`、`withSubtabErrorReveal`、`revealError`、`role="tablist"`、`ctx.flat` / `flat: true` 搜索传参。
  - 保留既有断言（若文本引用旧结构需同步改）。

### 5.6 探针

- `scripts/admin-config-tabs-probe.mjs`：
  - SNAPSHOT 增补：`game.paodekuai.nonThreePlayerEnabled: true`、`game.paodekuai.risk.autoThrottleScore: 0.8`（保证 pdk 默认仍落 `rooms`，且 `risk` 有键可作跨域配对判别）；通用设置场景夹具增 `site.maintenanceEnabled`、`auth.registerEnabled`、`risk.deviceLimit`、`client.appEnabled`、`pay.rechargeEnabled`、`pay.withdrawEnabled`、`currency.signupGrant`、`currency.reliefEnabled`、`room.matchScanIntervalMs`、`record.retentionDays`、`agent.inviteEnabled` 等（至少让 runtimeOps/invite/pay/currency/risk 各叶可见）。
  - ddz 6 页签，默认第一个有键页签仍「对局辅助」（快照缺 `game.levels.doudizhu`）；`rules` 空态、`rooms` DOM 保留、搜索清空回原页签（「场次开关」）适配。
  - pdk 5 页签，默认「场次开关」；`rooms` 面板含 2/4 人两键；**跨域配对判别**：先在 ddz 选中 `risk`（风控检测），再点 pdk 叶 → 断言落 pdk「场次开关」而非 pdk `risk`（`tabDomainId` 失效必红）。
  - 麻将：顶层 3 页签、「去『场次开关』」引导、`panel('rooms')` 不变。
  - 通用设置场景：点「运行与清理」叶可见且两页签（运行节奏/保留与清理）键在位；点「邀请码」叶显示 `注册邀请码` 两键；「风控安全」默认页签为「紧急止血」（首 tab）、页签 3 个；「支付与提现」2 页签；「货币经济」无页签条且标题「经济与救助」（以快照键存在为前提）。
- 新增 `scripts/admin-mahjong-subtabs-probe.mjs`（jsdom，接线 `package.json` + `scripts/ci.sh`）：
  1. 四川规则卡：`.mj-subtab-nav` 含「规则分区」与 5 按钮（顺序/名称 `规则与流程/计分/番表/结算/时长`）；默认 `规则与流程` 激活且仅该 pane 可见；8 个 `.mj-group` 都在 DOM。
  2. DOM 保留：在「计分」改 `fanCap`，切「番表」再切回，节点引用相同、值保留。
  3. 错误自动跳转 + 红点：停在「规则与流程」，把 `fanCap` 改 99 点保存 → 自动切「计分」，字段 `.mj-field-err` 有文案，`计分` 按钮红点 `hidden === false`，无 PUT 请求（本地校验拦截）。
  4. 陈旧错误不误导：在另一 pane 先制造错误（如 HZ 互斥：`discardMeldable` 勾选但依赖未开 → 保存，落 hz 页签；再改「计分」`fanCap=99` 保存 → 应落「计分」而非 hz）；断言旧错误已清。
  5. 折叠番表展开：四川「番表」里清空某番值保存 → 自动切「番表」，该 `details.mj-fan-group` 的 `open === true`，红点显示；同理推倒胡「牌型倍数表」。
  6. 红点清除：改回合法值 → 红点消失；还原清空错误与 dirty 且子页签保持在当前页签。
  7. 红中血战：6 按钮（`红中与癞子/规则与流程/计分/番型与番表/结算/时长`），12 个分组全在 DOM。
  8. 推倒胡：4 按钮（`动作与胡牌/流局与时长/计分/牌型倍数表`）；山西：4 按钮（`玩法模式与开关/流局与时长/计分/牌型倍数表`），`sx.scoringMode` 位于「计分」面板。
  9. SX 互斥：设 `tingMode=none` + `baopaiMode=notReadyPaysAll` 保存 → 自动切「玩法模式与开关」+ 红点；改 `tingMode=required`（不保存）→ 错误文案与红点即时消失。
  10. 重绘保持：改子页签到「计分」→ 点还原（`paint()` 重绘）仍停「计分」；保存成功（桩 PUT + loadAll）仍停「计分」；登出（`showLoginView`）再登录首次进规则卡回默认首个页签。
  11. 搜索平铺：搜索 `fanCap` /（红中）`exchangeThreeSelectable` 等命中规则卡 → 无 `.mj-subtab-nav`、无 hidden pane、目标字段可见，控制台零异常。
  12. 全程零未处理异常。
- 既有四个麻将表单探针：
  - 四川 `admin-mahjong-rules-form-probe.mjs`：组/字段/番行计数保持；补搜索/子页签相关若受影响。
  - 红中 `admin-hz-rules-form-probe.mjs`：分组全局顺序断言改为新 DOM 顺序（红中相关/癞子相关/番型相关 → 换牌与流程 → 计分 → 命名番表/加法番表/可选番 → 杠与转账/花猪与查叫/其余规则 → 决策时长），组数仍 12；补 `.mj-subtab-nav` 存在。
  - 推倒胡/山西探针：组计数（5/6）、字段数、保存/校验行为保持；补 `.mj-subtab-nav` 存在；SX 字段位置移动不改变 path 查找。
- 回归：`node --check admin/app.js`、`pnpm verify:admin`、`pnpm verify:admin-config-tabs`、新子页签探针、`verify:admin-players`、`verify:admin-agents`、四个麻将表单探针、`pnpm -C packages/protocol test` 的 mahjong gate 测试。

## 6. 测试判据

- 静态闸先红后绿（新增/修改断言）。
- 新子页签探针先红后绿；`admin-config-tabs-probe.mjs` 更新后通过；四个麻将表单探针通过。
- `node --check admin/app.js` 通过；`pnpm verify:admin`、`verify:admin-players`、`verify:admin-agents` 通过；protocol 相关门禁测试通过。
- 页面可见行为：所有玩法顶层页签名称/顺序一致；麻将规则卡子页签显著可见、切换保编辑、搜索平铺全字段可见、校验错自动跳转（含展开折叠番表）与红点、SX 互斥错误修复即消；通用设置各域页签/键与 D9 一致；左树可点进「运行与清理」「邀请码」；`运营 → 代理 → 设置` 注册邀请码行保持可用。

## 7. 边界与风险

- 键迁移易漏/重复：静态闸 160 键相等 + 无重复 + 全部归属校验是硬闸；先改 IA 后跑闸确认红/绿。
- 子页签切 hidden 不重建：所有 `readValue()` 遍历仍覆盖隐藏面板（DOM 常驻）；既有 ID 唯一性探针继续成立（子页签按钮无 id）。
- 搜索分支必须显式 `flat`：风险卡在搜索结果中会走同一编辑器，若漏传会隐藏命中字段（审查阻断 1）；探针覆盖搜索 `fanCap` 与隐藏 selectable 键。
- 校验错误定位：读取前清空 `.mj-field-err` 保证只定位本次错误（审查高 2）；折叠番表自动展开（审查高 3）；SX 互斥错误实时重算（审查高 4）；`withSubtabErrorReveal` 的 `subtabsView` 必须随每次 `paint()` 更新且监听挂在新 `subtabs.root`（审查高 5）。
- `saveExchangeModeRules` 的 `readRules`、`ctx.bind` 的 read、横幅「移除未知字段并保存」直调 readValue 的入口全部必须走 `readWithReveal`（审查低 11）。
- 麻将 `paint()`（还原）重绘：`mjSubtabUI` 保留选择；`showLoginView` 清空防跨会话残留。
- 探针/静态闸大量硬编码旧结构（pdk 六页签、HZ 组顺序、risk 页签等），逐条同步；跨域配对判别要给 pdk non-rooms 页签夹具键（审查高 6）。
- `agent` 域改名为「邀请码」并新增可见叶，与 `运营 → 代理 → 设置` 的注册邀请码行写同一键（审查高 7、D14）；权限维持 P-ag0（operator 只读、finance 不可见配置叶）。
- `CONFIG_IA` 注释写键名会被静态闸误计（审查低 14）。
- `runtimeOps`/`invite` 叶可见性依赖快照键存在；无键时按既有 `updateCfgNav` 规则自动隐藏。
- 文档同步：`emergency-playbook.md`、`index.html` 头注释、`apps` 无关；`docs/games/mahjong.md` 过时描述（审查低 16）。

## 8. 涉及文件

- `admin/app.js`：`CONFIG_IA`（玩法/通用设置/运行与清理/邀请码）、`CFG_NAV`、麻将 4 编辑器子页签助手与映射表、`mjSubtabUI`、`withSubtabErrorReveal`、搜索 `flat` 传参、`SX_RULES_FORM` 字段归组微调、HZ `hzOther` note、`showLoginView` 清空、注释更新。
- `admin/index.html`：新增 `nav-cfg-runtime-btn` / `nav-count-runtime` / `nav-cfg-invite-btn` / `nav-count-invite`、头注释同步。
- `admin/style.css`：`.mj-subtab-*` 样式。
- `scripts/verify-admin-static.mjs`：结构/键归属/子页签映射/CSS/针脚/全域网叶断言更新。
- `scripts/admin-config-tabs-probe.mjs`：ddz/pdk/麻将顶层与通用设置场景断言更新。
- `scripts/admin-mahjong-subtabs-probe.mjs`（新增）+ `package.json` + `scripts/ci.sh`。
- `scripts/admin-hz-rules-form-probe.mjs`（分组顺序/子页签断言更新）；其余三个麻将表单探针按需微调。
- `docs/ops/emergency-playbook.md`、`docs/games/mahjong.md`。

## 9. 审查记录

独立 reviewer 设计对抗审查（1 阻断 / 7 高 / 8 低），处置：

| # | 级别 | 问题 | 处置 |
|---|---|---|---|
| 1 | 阻断 | 搜索态规则卡走同一编辑器会被子页签隐藏命中字段 | D8/§5.2 增 `flat` 搜索平铺（无页签条、全字段可见）；探针用例 11 覆盖 |
| 2 | 高 | `revealError` 取首个非空错误可能命中陈旧错误 | D8/§5.2 读取前清空全部 `.mj-field-err`；探针用例 4 覆盖 |
| 3 | 高 | 番表错误在折叠 `<details>` 内，跳子页签仍看不见 | `revealError` 展开祖先 `<details>`；探针用例 5 覆盖 |
| 4 | 高 | SX 互斥错误修复后红点/文案不消失 | SX 输入/change 实时重算互斥错误再 `syncErrors`；探针用例 9 |
| 5 | 高 | 输入监听挂常驻 body/card 会随 `paint()` 累积 | 监听挂每次新建 `subtabs.root`；`subtabsView` 可变引用，包装函数只创建一次 |
| 6 | 高 | 探针假绿/缺口（pdk 配对、夹具键、HZ 组数、重绘、通用设置场景） | D12/§5.6 全面补齐（pdk 夹具加 `risk.autoThrottleScore`/`nonThreePlayerEnabled`、HZ 12 组、还原/保存/登出保持、通用设置场景） |
| 7 | 高 | 「改为邀请码」无可见效果；D14 描述不成立 | D10/D14 新增可见叶 `nav-cfg-invite-btn`（通用设置组），保留运营代理三态行 |
| 8 | 高 | 红中 `红中与番型` 名称未覆盖癞子、番型相关与番表混淆、`其余规则` note 过时 | D5 改 `红中与癞子 [hzHongzhong,hzWildcard]` + `番型与番表 [hzFan+三番表]`；`hzOther` 留结算并改 note |
| 9 | 高 | 山西「计分」不放计分模式/庄闲倍率；推倒胡/山西缺时长口径 | D5 表单归组微调（`sx.scoringMode`/`sx.dealerMultiplier` → `scoring` 组）；TDH/SX 增 `流局与时长` 子页签并重命名首 tab |
| 10 | 低 | `withSubtabErrorReveal` 与 `readWithReveal` 命名不一 | 统一共享助手 `withSubtabErrorReveal(getView, readValue)`，静态闸针脚同名 |
| 11 | 低 | TDH/SX 横幅移除按钮直调 `readValue` 不走包装 | §5.2 明确所有读取入口走 `readWithReveal` |
| 12 | 低 | pane 内组顺序未定义 | §5.2 明确按 `subtab.groups` 数组顺序；探针按此断言 |
| 13 | 低 | 迁移表「`room.*` 5 键」笔误（实 4 + robot 1） | §5.1 改正 |
| 14 | 低 | `CONFIG_IA` 注释写引号键名被静态闸误计 | §5.1 明确注释禁止带引号点分键名 |
| 15 | 低 | 静态闸细节（CSS 裸 includes、红点显隐、整文件映射扫描假绿、全域网叶） | D11/§5.5 钉死正则块/`dot.hidden`/分表单 vm 解析/全域叶断言/`role=tablist` |
| 16 | 低 | 文档/注释旧结构残留 | D13/§8 列出 emergency-playbook、index.html 头注释、mahjong.md、app.js 叶数注释 |
