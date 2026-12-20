# 后台「麻将总览」页优化设计（方案 A）

- 日期：2026-12-20
- 状态：v2（已按独立设计对抗审查修订：1 Critical / 4 Important / 3 Minor 已处置，见 §10）
- 流程依据：`docs/dev-process.md`
- 基线：`dev` @ `1f7b3d7`（不提交工作区既有 `AGENTS.md` 改动）
- 用户已确认：按方案 A 实现（新增「麻将总览」组级入口，变体页不再重复渲染总闸卡，并给出大厅可见性引导）

## 1. 背景与问题

当前 `admin/app.js` 的 `renderCfgDomain` 会把组级 `groupHeaderKeys`（`game.mahjong.enabled`）渲染到每个麻将变体子域页顶部：6 个变体页各出现一次「麻将（总开关）」卡，且与变体开关卡样式接近，容易把「改单个变体」误操作成「关闭全部麻将」。另外运营曾因只开变体开关、未开「场次开关」，大厅不显示红中变体卡；后台应给出可见性状态/引导。

## 2. 范围

### 2.1 做

- `admin/index.html`：麻将组左树保留组标题 `麻将` + 状态 `总闸开/关`；新增「麻将总览」叶 `nav-cfg-mahjong-overview-btn` / `nav-count-mahjong-overview`。
- `admin/app.js`：
  - `CONFIG_IA` 麻将组新增总览域 `mahjong-overview`（无键、无页签、`overview: true`）；保持 `groupHeaderKeys: ['game.mahjong.enabled']` 唯一。
  - 左树计数/显隐：总览叶计数 = 组头总闸键中已下发数（正常为 1）；变体叶计数不再计入组头总闸键；组标题状态不变。
  - `renderCfgDomain`：`overview` 域渲染总览页；普通域不再渲染 `groupHeaderKeys` 编辑卡；麻将变体页只保留本变体「开放」开关卡并追加只读状态/引导。
  - 新增总览页：顶部唯一「麻将总开关（影响全部 6 个变体）」卡；大厅可见条件说明；6 变体只读状态表（变体名、变体开关、免费/金币/好友场次、档位表、规则、大厅可见性、进入配置按钮）。
  - 新增纯函数 `mahjongVariantState` + 变体页只读状态构建；`buildGameHeader` 区分总闸/变体文案（标题、作用、关闭确认明确影响全部 6 个变体；保留既有最后玩法/最后变体提示逻辑）。
  - 搜索态仍命中 `game.mahjong.enabled`，按组头卡渲染且标题为「麻将总开关（影响全部 6 个变体）」；更新 `game.mahjong.enabled` 的 `CONFIG_NOTES` 说明（提及总览页/大厅可见条件）。
- `admin/style.css`：总览条件说明/表格/变体状态条的最小样式（复用 `.data-table`、`.btn.mini`、`.row-state`）。
- `scripts/admin-config-tabs-probe.mjs`、`scripts/verify-admin-static.mjs`：按方案 A 更新并补充行为/静态断言。
- `docs/games/mahjong.md` §8「后台编辑」补充麻将总览说明；`packages/shared/src/mahjong/doc-sync.test.ts` 同步锚点。
- 新增本 spec、实现计划；更新 `docs/superpowers/plans/deviation-ledger.md` 与完成记录。

### 2.2 不做（YAGNI）

- 不改任何配置键、protocol / config-service / 后端契约、默认值或种子（红中两变体仍 `enabled=false`、`exchangeable=false`）。
- 不改玩法逻辑、客户端页面、conformance、部署/CI 配置。
- 不做无关重构（不动 HZ/TDH 规则表单、`MAHJONG_RULES_FORM`、其它视图）。
- 不在变体页新增可编辑总闸开关；不把总览做成通用多玩法框架（仅麻将组）。
- 不提交/不覆盖工作区既有 `AGENTS.md` 修改。

## 3. 方案对比与结论

| 方案 | 内容 | 优点 | 缺点 | 结论 |
|---|---|---|---|---|
| A（用户已确认） | 组内新增「麻将总览」页承载唯一总闸与 6 变体只读状态；变体页只留本变体开关 + 只读引导 | 误操作面最小；可见性一目了然；改动仅在 admin 前端 | 多一个左树叶；需同步静态闸/探针 | **采用** |
| B | 保留每变体页总闸卡，但改为弱化/折叠并加醒目提示 | 改动小 | 总闸仍有 6 个可编辑副本，误操作风险仍在 | 不采用 |
| C | 删除所有域内总闸卡，仅靠搜索修改总闸 | 无重复 | 总闸无显式入口，运营不可发现 | 不采用 |

## 4. 决策表

| # | 决策 | 结论 |
|---|---|---|
| D1 | IA 结构 | `CONFIG_IA` 麻将组 `domains` 首项新增 `{ id: 'mahjong-overview', name: '麻将总览', overview: true }`（无 `headerKeys` / `tabs`），其后仍为六变体域；`groupHeaderKeys: ['game.mahjong.enabled']` 仍只在组上出现一次；`IA_KEY_SET` 仍覆盖 154 键（总览不新增键）。 |
| D2 | 左树与计数 | `CFG_NAV` 在麻将组标题后、变体叶前新增总览叶；`domainSnapshotCount` 对 `overview` 域只计 `groupHeaderKeys`（已下发数，正常 1），对普通域只计 `headerKeys + tabs`（不再计 `groupHeaderKeys`）；叶沿用 `!canCfg || count === 0` 隐藏规则（快照缺总闸键时总览叶隐藏，属异常配置兜底；`normalizeCfgDomain` 因此不会停在无键总览域）；组标题 `麻将` + `总闸开/关` 与组可见性规则不变。**配套防死按钮**：总闸键未下发（`masterLoaded=false`）时变体页的「去麻将总览」按钮不渲染（总览叶本身不可见）；总闸键已下发且为关时总览叶可见，按钮正常跳转。 |
| D3 | 域渲染拆分 | `renderCfgDomain` 对 `domain.overview` 调 `renderMahjongOverview(host, domain)` 并 count 顶部总闸卡；普通域**删除** `groupHeaderKeys` 渲染循环；麻将变体域（`group === '麻将'` 且非 overview）在自身 `headerKeys` 卡之后、页签条之前追加只读状态条 `buildMahjongVariantStatus(domain)`。 |
| D4 | 总览页内容 | 顶部唯一总闸卡（`buildGameHeader` 识别组头键，可编辑）；随后 `p.hint.mj-overview-rule` 写明「大厅可见条件：总闸开 && 变体开关开 && 至少一个场次开 && 档位表非空。」；随后 `h3.settings-section`「变体状态一览」+ `table.data-table.mj-overview-table` 6 行（IA 麻将变体域顺序 `xzdd/xlch/xzdd_hz/xlch_hz/tdh/sx`）。列：变体、变体开关、免费场、金币场、好友房、档位表（有：`有（N 档）`；空表：`无（空表）`；键未下发：`未下发`）、规则（`有` / `无` / `未下发`）、大厅可见性、操作。每行 `data-variant="<v>"`、`data-visible="true|false"`；只读，不含任何可编辑开关；操作列为「进入配置」按钮 `btn mini mj-overview-open`，`data-domain="mahjong-<v>"`，点击 `openCfgDomain('mahjong-<v>')`。 |
| D5 | 总闸唯一可修改入口与文案 | 域视图内仅总览页可修改 `game.mahjong.enabled`；**搜索态总闸卡改为只读卡**（`buildKeyCard` 调 `buildGameHeader(..., { readOnly: true })`）：同总闸标题/状态文案，但不渲染 checkbox/`.switch`，渲染「前往麻将总览」按钮（`btn mini mj-goto-overview` → `openCfgDomain('mahjong-overview')`），不提供 PUT；以满足「总览页是全后台唯一可修改 `game.mahjong.enabled` 的页面」。`buildGameHeader` 通过 `GAME_SWITCH_VARIANTS[key]` 判断总闸：标题 `麻将总开关（影响全部 ${N} 个变体）`（N 由 `GAME_SWITCH_VARIANTS[key].keys.length` 得 6）；作用说明与关闭 `confirm` 明确「影响全部 N 个麻将变体 / 关闭后全部 N 个麻将变体都将关闭（各变体自身开关保持不变）」；变体卡标题/作用/确认文案保持 `开放「<变体名>」` 与原文案；`lastVariantWarning` / `lastEnabledGameWarning` 逻辑与 tail 拼接原样保留。搜索仍命中 `game.mahjong.enabled` 且标题醒目可区分变体卡。 |
| D6 | 可见性纯函数 | 新增 `mahjongVariantState(currentConfig, variant, defaults)`（纯函数、无外部闭包依赖，便于静态闸提取）。条件 = 总闸开 && 变体开关开 && 至少一个场次开 && 档位表非空（严格按用户确认口径；客户端 `resolveMahjongVariantConfig` 对 xzdd 旧回落路径未强制空档位，后台采用更严格条件防止配置不完整时误报）。读值：总闸/变体开关缺键按 `defaults`（`GAME_SWITCH_DEFAULTS`）兜底、存在值严格 `=== true`；场次键缺键/非 true 均 false；档位表仅当 `currentConfig['game.levels.mahjong.<v>'].value` 为非空数组算满足；规则仅当值为非 null 非数组对象算「有」。返回 `{ variant, masterLoaded, masterOn, variantOn, rooms:{free,gold,friend}, anyRoomOn, levelsLoaded, levelsCount, levelsNonEmpty, rulesLoaded, rulesPresent, missing, visible }`；`missing` 顺序固定为 `总闸未开`、`变体开关未开`、`场次全关`、`档位表为空`；`visible === (missing.length === 0)`。总览「大厅可见性」列：可见显示 `已开放到大厅`；否则 `未开放到大厅：<missing 用、连接>`（缺失项直接标注）；档位/规则列按 `levelsLoaded/rulesLoaded` 区分 `未下发`。 |
| D7 | 变体页只读引导 | `buildMahjongVariantStatus(domain)` 生成 `div.mj-variant-status[data-status][data-variant]`，只读无 input/开关。状态优先级：① `master-off`（`!masterOn`）：`麻将总闸已关闭，本变体当前不生效` +（仅 `masterLoaded` 时）按钮 `去麻将总览`（`mj-goto-overview` → `openCfgDomain('mahjong-overview')`）；② `variant-off`（`!variantOn`）：`本变体开关已关闭，大厅不会显示`；③ `rooms-off`（`!anyRoomOn`）：`变体已开，但场次全关，大厅不会显示` +（仅当域含 `rooms` 页签且该页签至少有一个键在快照中下发时）按钮 `去「场次开关」`（`mj-goto-rooms` → `applyCfgTabUI('rooms')` 且 `$('settings-host').scrollTop = 0`）；④ `levels-empty`（`!levelsNonEmpty`）：`档位表为空，大厅不会显示`；⑤ `visible`：`当前已开放到大厅`。优先级保证「变体已开」文案不在变体关闭时误报；`levels-empty` 防止档位表为空时误报「当前已开放到大厅」；按钮条件防死按钮/落入空页签。 |
| D8 | 样式与编码纪律 | 复用 `.data-table`/`.btn.mini`/`.row-state`；仅加 `.mj-overview-rule`、`.mj-overview-table`、`.mj-variant-status`（含 `[data-status="visible"]` 等）最小规则；所有节点 `createElement` + `textContent`，零 `innerHTML`；不新造计时器/动画。 |
| D9 | 搜索与备注 | 搜索仍按快照键名+备注命中 `game.mahjong.enabled`；搜索态总闸卡为只读卡且标题为 `麻将总开关（影响全部 6 个变体）`；搜索态变体开关键是普通布尔行（`CONFIG_CONTROLS` 标签如 `血战到底开关`），不是域头卡，与总闸卡可区分。`CONFIG_NOTES['game.mahjong.enabled']` 保留「六变体」并补充总览页/大厅可见条件提示。`CONFIG_CONTROLS['game.mahjong.enabled']` 不改语义。 |
| D10 | 范围边界 | 仅改 admin 前端、探针/静态闸、文档/测试与流程产物；不动配置键/后端契约/默认值、玩法逻辑、其它玩法域与规则表单；红中变体仍默认关闭。 |
| D11 | 测试与门禁 | 更新 `admin-config-tabs-probe.mjs`：总览入口可见/计数/唯一总闸卡/6 行只读状态/缺失项/「进入配置」跳转/遍历六变体断言无总闸卡/三分支引导+补充状态/搜索标题且总闸卡只读（无 input，按钮跳总览）/有状态 PUT mock（先按 method 分流、`body.value` 写回）+临时覆盖 `confirm` 捕获文案、取消与 PUT 500 回滚、切换总闸成功后验证确认含 6 变体且左树/总览/变体页状态真实刷新/总闸键未下发的隐藏与无死按钮场景/零异常。可见夹具与状态分布放在 tdh/sx/xzdd_hz 等变体，保留 xzdd/xlch 既有默认页签断言（不为其补 levels/rules 键）。更新 `verify-admin-static.mjs`：IA 组域精确含 overview、总览叶登记、`renderCfgDomain` 不再含 `groupHeaderKeys`、`buildKeyCard` 总闸只读、总览/状态文案锚点、`mahjongVariantState` 真值表（缺失/坏值/默认值/`masterLoaded`，红期不中断）。保持其余规则表单探针与 protocol/shared 测试通过。 |
| D12 | 流程产物 | spec/plan 均做独立对抗审查并记录处置；代码审查独立 subagent 审 `BASE..HEAD`；完成后更新 spec/plan 完成记录与 `deviation-ledger.md`；小步提交带指定 `Co-Authored-By`；全量验证后推送 `dev` 并部署测试服。 |

## 5. 实现设计

### 5.1 IA / 左树

```js
{
  group: '麻将',
  groupHeaderKeys: ['game.mahjong.enabled'],
  domains: [
    { id: 'mahjong-overview', name: '麻将总览', overview: true },
    // 原六变体域不变
  ],
}
```

- `IA_DOMAINS` 展平逻辑不变（每个域带 `group` 与 `groupHeaderKeys`）。
- `CFG_NAV` 新增 `{ leaf: 'nav-cfg-mahjong-overview-btn', count: 'nav-count-mahjong-overview', domain: 'mahjong-overview' }`（放在 `nav-cfg-mahjong-xzdd-btn` 前）。
- `domainSnapshotCount(domain)`：

```js
function domainSnapshotCount(domain) {
  if (!domain) return 0;
  const keys = new Set([
    ...(domain.overview ? domain.groupHeaderKeys ?? [] : []),
    ...(domain.headerKeys ?? []),
    ...(domain.tabs ?? []).flatMap((t) => t.keys),
  ]);
  return [...keys].filter((k) => k in currentConfig).length;
}
```

- `index.html` 在 `nav-group-mahjong` 后加总览叶按钮；其余组/叶不变。

### 5.2 纯函数 `mahjongVariantState`

```js
function mahjongVariantState(currentConfig, variant, defaults) {
  const readBool = (key, fallback) => {
    if (!(key in currentConfig)) return fallback === true;
    return currentConfig[key]?.value === true;
  };
  const masterKey = 'game.mahjong.enabled';
  const masterLoaded = masterKey in currentConfig;
  const masterOn = readBool(masterKey, defaults?.[masterKey]);
  const variantKey = `game.mahjong.${variant}.enabled`;
  const variantOn = readBool(variantKey, defaults?.[variantKey]);
  const rooms = {
    free: readBool(`game.mahjong.${variant}.freeRoomEnabled`, false),
    gold: readBool(`game.mahjong.${variant}.goldRoomEnabled`, false),
    friend: readBool(`game.mahjong.${variant}.friendRoomEnabled`, false),
  };
  const anyRoomOn = rooms.free || rooms.gold || rooms.friend;
  const levelsKey = `game.levels.mahjong.${variant}`;
  const levelsLoaded = levelsKey in currentConfig;
  const levelsValue = currentConfig[levelsKey]?.value;
  const levelsCount = Array.isArray(levelsValue) ? levelsValue.length : 0;
  const levelsNonEmpty = levelsCount > 0;
  const rulesKey = `game.mahjong.${variant}.rules`;
  const rulesLoaded = rulesKey in currentConfig;
  const rulesValue = currentConfig[rulesKey]?.value;
  const rulesPresent =
    rulesValue !== null && typeof rulesValue === 'object' && !Array.isArray(rulesValue);
  const missing = [];
  if (!masterOn) missing.push('总闸未开');
  if (!variantOn) missing.push('变体开关未开');
  if (!anyRoomOn) missing.push('场次全关');
  if (!levelsNonEmpty) missing.push('档位表为空');
  return {
    variant,
    masterLoaded,
    masterOn,
    variantOn,
    rooms,
    anyRoomOn,
    levelsLoaded,
    levelsCount,
    levelsNonEmpty,
    rulesLoaded,
    rulesPresent,
    missing,
    visible: missing.length === 0,
  };
}
```

### 5.3 总览页 `renderMahjongOverview(host, domain)`

- 遍历 `domain.groupHeaderKeys` 全部键 → 渲染 `buildGameHeader({ name: domain.group }, key)`（每键计 `rendered`；当前麻将组仅 `game.mahjong.enabled` 一键）；`buildGameHeader` 内 N 由 `GAME_SWITCH_VARIANTS[key]` 派生，不硬编码。
- `p.hint.mj-overview-rule` 固定文案：`大厅可见条件：总闸开 && 变体开关开 && 至少一个场次开 && 档位表非空。`
- `h3.settings-section` `变体状态一览`。
- 变体顺序从 `IA_DOMAINS` 中 `group === '麻将' && id.startsWith('mahjong-') && !overview` 派生（保持六变体与 IA 同序）。
- 每行调用 `mahjongVariantState(currentConfig, variant, GAME_SWITCH_DEFAULTS)`；渲染各列（档位表：`有（N 档）` / `无（空表）` / `未下发`；规则：`有` / `无` / `未下发`）；可见性 cell 用 `span.row-state.ok` / `span.row-state.warn`；操作按钮 `btn('进入配置', 'btn mini mj-overview-open')`，`dataset.domain = 'mahjong-' + variant`，点击 `openCfgDomain('mahjong-' + variant)`。
- 返回 `rendered`（≥1），不触发空态。

### 5.4 变体页只读状态 `buildMahjongVariantStatus(domain)`

```js
function buildMahjongVariantStatus(domain) {
  const variant = domain.id.slice('mahjong-'.length);
  const s = mahjongVariantState(currentConfig, variant, GAME_SWITCH_DEFAULTS);
  // master-off / variant-off / rooms-off / levels-empty / visible 分支（见 D7）
}
```

- 容器 `div.mj-variant-status`，`dataset.status = <code>`、`dataset.variant = variant`；内容 `span.mj-variant-status-text` + 可选引导按钮；不包含 input/checkbox/switch。
- `rooms-off` 按钮仅当 `(domain.tabs ?? []).some(t => t.id === 'rooms' && t.keys.some(k => k in currentConfig))` 时渲染；`applyCfgTabUI('rooms')` 已在同页渲染页签条后可用；滚回顶部。
- `master-off` 按钮仅当 `state.masterLoaded` 时渲染；点击 `openCfgDomain('mahjong-overview')`。
- `renderCfgDomain` 在域 `headerKeys` 循环后调用（仅麻将变体域，`domain.overview` 除外）。

### 5.5 `buildGameHeader` 总闸/变体区分与只读搜索卡

```js
function buildGameHeader(domain, key, { readOnly = false } = {}) {
  const master = GAME_SWITCH_VARIANTS[key]; // 总闸键才有
  const variantCount = master ? master.keys.length : 0;
  const title = master
    ? `${GROUP_HEADER_LABELS[key] ?? master.name}总开关（影响全部 ${variantCount} 个变体）`
    : `开放「${domain.name}」`;
  // readOnly=true：不渲染 checkbox/switch，右栏改「前往麻将总览」按钮 + 只读状态；不绑 PUT/confirm。
  // readOnly=false：沿用现有 switch + PUT + confirm + 失败回滚逻辑。
}
```

- 作用文案：总闸为「影响全部 N 个麻将变体：关闭后新的匹配/建房会被拒绝（12012），进行中的对局与已有房间不受影响。配置通常秒级生效，最坏 ≤60s。」（只读卡可追加「请到『麻将总览』页修改。」）；变体保持原文案。
- 确认文案：总闸 `关闭「<title>」？\n新的匹配/建房将被拒绝（12012），进行中的对局与已有房间不受影响。\n关闭后全部 N 个麻将变体都将关闭（各变体自身开关保持不变）。${tail}`；变体保持原文案。`tail` 计算不变（`lastVariantWarning` / `lastEnabledGameWarning`）。
- `buildKeyCard` 的 `GROUP_HEADER_KEY_SET` 分支：`buildGameHeader({ name: GROUP_HEADER_LABELS[key] }, key, { readOnly: true })`（搜索态只读，标题一致，按钮跳总览）；变体键正常落到 `buildKeyRow`/`buildStructCard`。

### 5.6 探针/静态闸更新点

- `admin-config-tabs-probe.mjs`：
  - SNAPSHOT 扩充：可见夹具放 tdh（enabled+gold+levels+rules）；xzdd_hz=场次全关（enabled+levels/rules、rooms 关）；xlch_hz=档位表空（enabled+freeRoom、无 levels）；sx=多缺失项；xzdd/xlch 不补 levels/rules 以保留既有默认页签=场次开关断言。
  - 新增总览入口/计数/总闸唯一/6 行状态/缺失项/进入配置跳转/遍历六变体页断言无 `game.mahjong.enabled` 卡/状态引导/搜索标题且总闸卡只读无 input 且按钮跳总览/原「组头总闸卡在血战/血流视图顶部」改为反向断言。
  - 有状态 PUT mock：按 method 处理 PUT 并更新内存快照；临时包装 `confirm` 捕获文案；从总览切换总闸关闭后断言确认含 `全部 6 个麻将变体`、组标题变 `总闸关`、总览各行出现 `总闸未开`、变体页出现 `master-off` 文案与按钮；再开回/或另建无总闸键快照 DOM 断言总览叶隐藏且变体页 `master-off` 无「去麻将总览」按钮。
- `verify-admin-static.mjs`：
  - 结构 id 增 `nav-cfg-mahjong-overview-btn`；麻将组域精确列表含 `mahjong-overview` 首位；`CFG_NAV` 含总览叶；`renderCfgDomain` 不再含 `groupHeaderKeys`（负向断言 + 行为探针）；总览渲染/状态文案/纯函数存在。
  - `buildKeyCard` 组头分支传 `readOnly: true`；`buildGameHeader` 识别总闸/只读分支静态锚点。
  - 提取 `mahjongVariantState` 用真值表锁定（缺失键默认值、坏值、场次并集、档位表空/非数组、缺失项顺序、`masterLoaded/levelsLoaded/rulesLoaded`、`visible`）。
  - 保留既有 `lastEnabledGameWarning` / `lastVariantWarning` / defaults / CONFIG_NOTES「六变体」等断言。

## 6. 测试判据（Definition of Done）

1. `node scripts/verify-admin-static.mjs` 通过（含新增总览/纯函数/计数/只读搜索卡断言）。
2. `node scripts/admin-config-tabs-probe.mjs` 通过：总览唯一总闸卡标题精确 `麻将总开关（影响全部 6 个变体）` 且可编辑（唯一）；6 行只读、无表格内 input；各状态缺失项标注正确；「进入配置」正确跳转并高亮对应变体叶；6 个变体页均无 `game.mahjong.enabled` 卡；变体页 5 类引导文案与按钮动作正确；搜索态总闸标题醒目、无 checkbox/input、按钮跳转总览；总闸关闭 `confirm` 含全部 6 变体且切换后左树/总览/变体页状态真实刷新；总闸键缺失时总览叶隐藏且变体页无死按钮；零运行时异常/unhandled rejection。
3. `node scripts/admin-mahjong-rules-form-probe.mjs`、`node scripts/admin-tdh-rules-form-probe.mjs`、`node scripts/admin-hz-rules-form-probe.mjs` 通过。
4. `npm -C packages/protocol test` 通过（含 admin hz rules form gate）。
5. `npm -C packages/shared test` 通过（含 doc-sync；必要时 `npm -C packages/shared run lint`）。
6. 文档 §8 含麻将总览/唯一总闸/大厅可见条件说明且既有 doc-sync 锚点不回归。
7. 工作区仅保留既有 `AGENTS.md` 未提交修改（全程显式路径 `git add`）。

## 7. 错误处理与边界

- 快照缺键/空快照：总览叶按 `count===0` 隐藏（与其它叶一致）；若直接打开总览（如状态残留）由 `normalizeCfgDomain` 回退；变体页 `master-off` 在 `masterLoaded=false` 时不渲染「去麻将总览」按钮（避免跳转后被 normalize 回退的死按钮）；总闸卡按 `GAME_SWITCH_DEFAULTS` 缺省值显示且未加载时禁用（沿用 `buildGameHeader`）。
- 坏值：开关非严格 `true` 视为关；档位表非数组/空数组视为未配置；规则非对象视为无；缺失项照实标注，不误报已开放；档位/规则列用 `未下发` 与 `无（空表）/无` 区分快照缺键与坏/空值。
- 总览叶与变体叶显隐互不吞并：组标题在任一成员可见时可见；计数徽标仅显示已下发键数。
- 变体页无 rooms 页签或 rooms 页签全部键未下发时，不渲染「去『场次开关』」按钮，避免死按钮/落入空页签。
- 可见性口径说明：后台严格按用户确认的四条件（含档位表非空）展示；客户端 `isMahjongVariantPlayable` 仅判 `enabled && 任一场次`，但 `resolveMahjongVariantConfig` 对 xlch/tdh/sx/hz 要求非空档位表；该差异记录于 spec，不改变客户端/后端行为。
- PUT 失败/取消关闭确认：沿用 `buildGameHeader` 现有回滚（checkbox 复位、val 复位、按钮恢复），不新增乐观状态；成功后 `loadAll()` 重渲染总览/状态/左树。
- 搜索态与域视图互不干扰：搜索为空恢复原域/原页签；总览域无页签，清空搜索回到总览页。
- 权限：`openCfgDomain`/页签切换沿用既有角色门面；只读状态无写控件；不改网关/后端权限。

## 8. 风险

- 静态闸存在旧结构断言（`renderCfgDomain` 含 `groupHeaderKeys`/`（总开关）`、麻将组恰六域、旧探针「组头总闸卡在变体视图顶部」），必须同提交更新，避免机械闸假绿/漏改。
- 探针 SNAPSHOT 改动可能改变默认页签（给 xzdd/xlch 增加 levels/rules 时），需按 D6/计划保持或同步断言。
- 其它规则表单探针依赖 `nav-cfg-mahjong-*-btn` 与 `#settings-rows [data-key]`，本片不改其导航/页签行为，但需实跑回归确认。
- 文案/标题若直接硬编码 6 而变体增减会漂移：改为从 `GAME_SWITCH_VARIANTS` 派生并静态锁定。
- 文档改动可能触发 doc-sync 旧锚点/旧键禁令：按 §8 现有契约措辞，避免出现旧共用键与裸 `game.levels.mahjong`。

## 9. 涉及文件

- Modify: `admin/app.js`, `admin/index.html`, `admin/style.css`
- Modify: `scripts/admin-config-tabs-probe.mjs`, `scripts/verify-admin-static.mjs`
- Modify: `docs/games/mahjong.md`, `packages/shared/src/mahjong/doc-sync.test.ts`
- Modify: `docs/superpowers/plans/deviation-ledger.md`
- Create: `docs/superpowers/specs/2026-12-20-admin-mahjong-overview-design.md`, `docs/superpowers/plans/2026-12-20-admin-mahjong-overview.md`

## 10. 审查记录

### 设计对抗审查（v1 → v2）

- reviewer：独立 subagent（2026-12-20，只读审查 spec + 锚点，10 次工具调用内）
- 结论：
  - Critical 1：搜索态总闸卡复用可编辑 `buildGameHeader` 违背「总览页唯一可修改 `game.mahjong.enabled`」。
  - Important 4：① 总闸键缺失时总览叶隐藏但变体页仍出「去麻将总览」死按钮；② 大厅可见口径与客户端 `isMahjongVariantPlayable`/`readLevels` 缺键默认值需对齐并区分展示；③ 探针 SNAPSHOT 若给 xzdd/xlch 补 levels/rules 会改默认页签断言，PUT/confirm 须真 mock 防假绿；④ 静态闸旧断言需更新且需行为探针遍历六变体防子串假绿。
  - Minor 3：① rooms-off 按钮还需判 rooms 页签有已下发键；② §5.3 多组头键表述明确；③ 文档 §8 同步麻将总览避免旧「组头=域总闸」误导。
- 处置（全部采纳并写入 v2）：
  - D5/§5.5：搜索态总闸卡改只读（无 input/switch，按钮「前往麻将总览」），仅总览页可修改；探针断言只读与跳转。
  - D2/D6/D7：状态增 `masterLoaded`，总闸键未下发时不出「去麻将总览」；overview 叶计数/隐藏规则保持并补缺失场景探针。
  - D6/§7：保留用户确认的四条件，增 `levelsLoaded/rulesLoaded` 区分 `未下发` 与空/坏值；记录客户端 xzdd 旧回落较宽松的差异说明（不改客户端/后端）。
  - D11/§5.6：可见夹具放 tdh/sx/xzdd_hz，保留 xzdd/xlch 原页签断言；探针加有状态 PUT mock、confirm 捕获、六变体遍历、无总闸键 DOM 场景。
  - D7：rooms 按钮要求 rooms 页签存在且在快照中有键；§5.3 明确遍历全部组头键且 N 动态派生；文档 §8 纳入更新。
- 设计审查后状态：可进入实现计划。

### 代码审查（2026-12-20）

- reviewer：独立 subagent（只读审查 `1f7b3d7..HEAD` 实现 diff，对照 spec/plan，≤15 次工具调用；实跑 5 个 admin 门禁全绿；未改文件）。
- 结论：**无 Critical / 无 Important**；4 Minor：
  1. 总闸逻辑当前非通用（仅麻将组有组头键；`renderCfgDomain` 不再渲染组头键、搜索只读卡固定跳 `mahjong-overview`）→ 已加职责注释；登记为后续若其它组新增组头键须同步提供总览域。
  2. 静态闸关键文案为子串断言，可能被注释/未用字符串满足 → 已由运行时探针与 `new Function` 纯函数真值表兜底；登记后续关键文案以 DOM 探针为准。
  3. 探针缺口：rooms 页签键全未下发不出 `mj-goto-rooms`、变体关闭 confirm/last tail 的 DOM 层断言 → 已补「无场次键快照不放死按钮」探针；变体 confirm/tail 沿用既有 `lastVariantWarning`/`lastEnabledGameWarning` 真值表测试（`buildGameHeader` tail 逻辑保持未改）。
  4. 流程待办（spec/plan 完成记录与台账）→ 本节与下文、plan、台账已更新。
- 处置提交：`519a6ab`（次要项）。审查后无 Critical/Important 遗留。

### 完成记录（2026-12-20）

- 实现提交：`a36c184`（`mahjongVariantState` 纯函数 + 静态真值表）、`a129ca5`（总览域/左树/总览页/只读搜索总闸/变体页去总闸卡）、`7707afc`（变体页只读状态引导）、`4aaacc1`（文档 §8 + doc-sync）、`519a6ab`（代码审查次要项）。
- 全量验证：`verify-admin-static.mjs` 949 checks；`admin-config-tabs-probe.mjs` 192 checks；`admin-mahjong-rules-form-probe.mjs` 123；`admin-tdh-rules-form-probe.mjs` 70；`admin-hz-rules-form-probe.mjs` 416；`packages/protocol test` 476 passed / 38 files；`packages/shared test` 815 passed / 70 files（含 doc-sync 19）；`packages/shared run lint` 通过。
- 范围核查：仅改 admin 前端、探针/静态闸、文档/测试与流程产物；未改配置键/后端契约/默认值/玩法；红中两变体仍默认暗上线；工作区仅保留既有 `AGENTS.md` 未提交修改。
- 推送/部署：全量验证通过后推送 `dev` 并部署测试服（见交付报告）。
