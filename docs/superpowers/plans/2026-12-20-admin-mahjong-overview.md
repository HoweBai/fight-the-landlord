# 后台「麻将总览」页优化实现计划（方案 A）

> 日期：2026-12-20 ｜ spec：`docs/superpowers/specs/2026-12-20-admin-mahjong-overview-design.md`（v2，已含设计对抗审查记录）
> 基线：`dev` @ `1f7b3d7`（设计 spec 提交 `6d6ad7a`）
> 不提交/不覆盖工作区既有 `AGENTS.md` 修改；全程按显式路径 `git add`。

## Global Constraints

- 只改 admin 前端（`admin/app.js`、`admin/index.html`、`admin/style.css`）、探针/静态闸、文档/测试与流程产物。
- 不改任何配置键、protocol/后端契约、默认值或种子；红中两变体仍 `enabled=false`、`exchangeable=false`；不改玩法逻辑。
- 不做无关重构：不动 HZ/TDH 规则表单、`MAHJONG_RULES_FORM`、其它视图/域。
- 总览页是域视图内**唯一**可修改 `game.mahjong.enabled` 的页面；搜索态总闸卡只读（无 checkbox/input，按钮跳总览）；变体页不再渲染组头总闸卡。
- `admin/app.js` 零 `innerHTML`；所有动态文案 `textContent`；总节点数/文案按 spec D4–D8。
- 每任务 TDD：先写失败测试/静态闸 → 跑红 → 最小实现 → 跑绿 → 提交；提交信息末尾：
  `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`
- `verify-admin-static.mjs` 必须与同一任务的 app.js 结构变更同提交更新，保持每 commit 后静态闸绿。
- 不触碰工作区已有 `AGENTS.md` 修改（不得 `git add AGENTS.md` / `git add -A`）。

## Review Focus

- `mahjongVariantState` 真值表：缺键默认值（总闸 false / xzdd true / 其余 false）、坏值严格 false、场次并集、档位表空/非数组/未下发、`masterLoaded/levelsLoaded/rulesLoaded`、缺失项顺序、`visible`。
- 总览页唯一可编辑总闸卡；表格 6 行只读无 input；缺失项标注完整；「进入配置」跳转后变体叶高亮；总览叶计数=总闸键数、变体叶计数不含总闸。
- 变体页遍历 6 个均无 `game.mahjong.enabled` 卡；状态优先级 master-off > variant-off > rooms-off > levels-empty > visible；仅 masterLoaded 出「去麻将总览」；仅 rooms 页签有已下发键才出「去『场次开关』」。
- 搜索仍命中总闸、标题精确 `麻将总开关（影响全部 6 个变体）`、只读无 input、按钮跳总览；变体卡标题仍 `开放「<变体名>」`。
- 总闸关闭 confirm 含全部 6 变体；既有 `lastEnabledGameWarning`/`lastVariantWarning` 纯函数测试不回归；PUT 失败/取消回滚路径保留。
- 无总闸键快照：总览叶隐藏；变体页 master-off 不出死按钮；`normalizeCfgDomain` 不会停在总览。
- 其它 admin 探针（mahjong/tdh/hz rules）依赖的页签/导航/`[data-key]` 行为不回归。
- 文档 §8 通过 doc-sync 旧锚点（旧共用键禁令、170 键、六变体、无裸 `game.levels.mahjong`）。

---

### Task 1: 麻将变体可见性纯函数 + 静态真值表（红 → 绿）

**Files:**
- Modify: `scripts/verify-admin-static.mjs`（新增 helper 提取与真值表断言）
- Modify: `admin/app.js`（在 `lastEnabledGameWarning` 后新增 `mahjongVariantState`）

**Interfaces:**
```js
/**
 * 麻将变体大厅可见状态（纯函数；不依赖外部闭包，便于静态闸 new Function 提取）。
 * 返回 { variant, masterLoaded, masterOn, variantOn, rooms:{free,gold,friend}, anyRoomOn,
 *        levelsLoaded, levelsCount, levelsNonEmpty, rulesLoaded, rulesPresent, missing, visible }
 * missing 顺序：总闸未开、变体开关未开、场次全关、档位表为空。
 */
function mahjongVariantState(currentConfig, variant, defaults) { ... }
```
- 开关读值：`key in currentConfig ? currentConfig[key]?.value === true : defaults?.[key] === true`。
- 场次布尔缺键 false；档位表 `currentConfig['game.levels.mahjong.<v>']?.value` 为非空数组算非空；规则值为非 null 非数组对象算有；`levelsLoaded/rulesLoaded` 按 key 是否在快照。
- 函数体不引用外部常量（内部写 `'game.mahjong.enabled'` 与模板键名）。

**静态真值表（verify-admin-static.mjs）：**
1. 函数块非空且可求值（**红期防中断**：只有 `mjStateBody !== ''` 才 `new Function('return function mahjongVariantState(currentConfig, variant, defaults) ' + mjStateBody)()`，否则 `() => null`；再包一层 `const mjS = (...args) => mjState(...args) ?? {};`，断言只用 `s.visible === true` / `JSON.stringify(s.missing) === ...` 等不抛错形式）。
2. 可见：`currentConfig` 各键按 `{ value }` 形状：master true、xzdd variant true、free true、levels `[{...},{...}]`、rules `{}` ⇒ `visible===true`、`missing` 空、`levelsCount===2`、`rulesPresent===true`、`masterLoaded/levelsLoaded/rulesLoaded===true`。
3. 缺键默认值（拆例，避免自相矛盾）：
   - `{}` + xzdd + defaults `{ 'game.mahjong.enabled': false, 'game.mahjong.xzdd.enabled': true }` ⇒ `masterLoaded===false`、`masterOn===false`、`variantOn===true`，missing 精确 `['总闸未开','场次全关','档位表为空']`。
   - `{}` + xlch + defaults `{ 'game.mahjong.enabled': true }` ⇒ `masterLoaded===false`、`masterOn===true`、`variantOn===false`，missing 精确 `['变体开关未开','场次全关','档位表为空']`（不含 `总闸未开`）。
   - `{}` + xlch + defaults `{ 'game.mahjong.enabled': false }` ⇒ missing 精确 `['总闸未开','变体开关未开','场次全关','档位表为空']`（顺序锁定）。
4. 坏值：master `{value:'true'}` / variant `{value:1}` ⇒ false；levels `{value:{a:1}}` 或 `{value:'x'}` ⇒ `levelsCount===0`；rules `{value:[]}` / `{value:null}` ⇒ `rulesPresent===false`。
5. 场次并集：仅 gold `{value:true}` ⇒ `anyRoomOn===true`；全 false/缺键 ⇒ missing 含 `场次全关`；空档位数组 `{value:[]}` ⇒ missing 恰 `['档位表为空']`；多条件组合缺失项按固定顺序；缺键 `levelsLoaded/rulesLoaded===false`、坏值 loaded===true。
6. 默认值兜底：defaults 传 master true、xzdd true；`currentConfig` 只有 xzdd gold `{value:true}`、levels `{value:[{...}]}`（无开关键）⇒ `masterOn===true`、`variantOn===true`、`visible===true`（验证 defaults 使用）。

**TDD 步骤：**
1. 在 `verify-admin-static.mjs` 末尾附近加上述断言 → `node scripts/verify-admin-static.mjs` 红（找不到 `mahjongVariantState`）。
2. 在 `admin/app.js` 新增函数 → 再跑绿。
3. Commit：`feat(admin): 新增麻将变体大厅可见性纯函数与静态真值表`。

---

### Task 2: 麻将总览域/左树/总览页/只读搜索总闸/变体页去总闸卡（红 → 绿）

**Files:**
- Modify: `admin/index.html`（新增总览叶）
- Modify: `admin/app.js`
- Modify: `admin/style.css`
- Modify: `scripts/admin-config-tabs-probe.mjs`
- Modify: `scripts/verify-admin-static.mjs`

**实现要点（app.js）：**
1. `CONFIG_IA` 麻将组 `domains` 首项新增：
   `{ id: 'mahjong-overview', name: '麻将总览', overview: true },`（其余六变体不动，`groupHeaderKeys` 仍仅在组上出现一次）。
2. 常量（定义在 `IA_DOMAINS` 之后、`CFG_NAV` 之前可用；`CFG_NAV` 用字面量 `'mahjong-overview'` 便于静态读取）：
   ```js
   const MAHJONG_OVERVIEW_DOMAIN_ID = 'mahjong-overview';
   const MAHJONG_GROUP_NAME = '麻将';
   const MAHJONG_VARIANT_DOMAINS = IA_DOMAINS.filter(
     (d) => d.group === MAHJONG_GROUP_NAME && !d.overview && d.id.startsWith('mahjong-'),
   );
   ```
3. `CFG_NAV` 在麻将组标题后、`nav-cfg-mahjong-xzdd-btn` 前加：
   `{ leaf: 'nav-cfg-mahjong-overview-btn', count: 'nav-count-mahjong-overview', domain: 'mahjong-overview' },`
4. `index.html` 在 `nav-group-mahjong` 后加：
   `<button id="nav-cfg-mahjong-overview-btn" type="button" class="nav-leaf">麻将总览<span class="nav-count" id="nav-count-mahjong-overview"></span></button>`
5. `domainSnapshotCount`：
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
   （总览计总闸已下发数；普通域不再把 `groupHeaderKeys` 计入。）
6. `renderCfgDomain`：
   - 开头 `if (domain.overview) return renderMahjongOverview(host, domain);`
   - 删除 `for (const key of domain.groupHeaderKeys ?? []) { ... }` 整段（普通域不再渲染总闸卡）。
   - 其余 `headerKeys`/多页签/单页签逻辑不变。
7. 新增 `renderMahjongOverview(host, domain)`（放在 `renderCfgDomain` 后）：
   - 遍历 `domain.groupHeaderKeys`（全部键）`host.append(buildGameHeader({ name: domain.group }, key)); rendered += 1;`
   - `host.append(el('p', 'hint mj-overview-rule', '大厅可见条件：总闸开 && 变体开关开 && 至少一个场次开 && 档位表非空。'));`
   - `host.append(el('h3', 'settings-section', '变体状态一览'));`
   - 构建 `table.data-table.mj-overview-table`：thead 列 `['变体','变体开关','免费场','金币场','好友房','档位表','规则','大厅可见性','操作']`；tbody 遍历 `MAHJONG_VARIANT_DOMAINS`：
     - `tr.className='mj-overview-row'; tr.dataset.variant=variant; tr.dataset.visible=s.visible?'true':'false';`
     - 单元格：变体名 `vd.name`；开关 `开/关`；场次 `开/关`；档位表 `!levelsLoaded ? '未下发' : levelsNonEmpty ? '有（N 档）' : '无（空表）'`；规则 `!rulesLoaded ? '未下发' : rulesPresent ? '有' : '无'`；可见性 `span.row-state.ok|warn` 文本 `已开放到大厅` 或 `未开放到大厅：${missing.join('、')}`；操作 `btn('进入配置','btn mini mj-overview-open')` `dataset.domain='mahjong-'+variant` 点击 `openCfgDomain('mahjong-'+variant)`。
     - 动态节点不加 id；全部 `textContent`。
   - 返回 `rendered`。
8. `buildGameHeader(domain, key, { readOnly = false } = {})`：
   - `const master = GAME_SWITCH_VARIANTS[key]; const variantCount = master ? master.keys.length : 0;`
   - `const title = master ? `${GROUP_HEADER_LABELS[key] ?? master.name}总开关（影响全部 ${variantCount} 个变体）` : `开放「${domain.name}」`;`
   - 作用文案：master 为 `影响全部 ${variantCount} 个麻将变体：关闭后新的匹配/建房会被拒绝（12012），进行中的对局与已有房间不受影响。配置通常秒级生效，最坏 ≤60s。`，`readOnly` 时追加 `请到「麻将总览」页修改。`；变体保持原句。
   - `readOnly` 分支：card 加类 `mj-master-readonly`；右栏为 `span.mj-readonly-state`（`enabled ? '已开启' : '已关闭'`）+ `btn('前往麻将总览', 'btn mini mj-goto-overview')` 点击 `openCfgDomain(MAHJONG_OVERVIEW_DOMAIN_ID)`；**不创建 checkbox/input、不绑 change/PUT/confirm**；card 保留 `game-switch-card` 类与 `data-key`。
   - 可编辑分支：沿用现有 switch/input/PUT/失败回滚逻辑；标题使用上述 `title`；confirm：
     `关闭「${master ? title : domain.name}」？\n新的匹配/建房将被拒绝（12012），进行中的对局与已有房间不受影响。${master ? `\n关闭后全部 ${variantCount} 个麻将变体都将关闭（各变体自身开关保持不变）。` : ''}${tail}`
     `tail` 计算（`lastVariantWarning`/`lastEnabledGameWarning`）原样保留。
9. `buildKeyCard` 组头分支改为：
   `return buildGameHeader({ name: GROUP_HEADER_LABELS[key] }, key, { readOnly: true });`（搜索态只读，标题一致）。
10. `CONFIG_NOTES['game.mahjong.enabled']` 保留「六变体」，将「注意」更新为提及「总闸仅在「麻将总览」页修改」与大厅可见条件（不引入旧共用键，不改其它 note）。
11. `style.css` 最小新增：`.mj-overview-rule { margin: 0 0 6px; }`、`.mj-overview-table { margin-bottom: 14px; }`、`.mj-readonly-state { font-size: 12px; color: var(--dim); }`（不改既有类规则）。

**探针更新（admin-config-tabs-probe.mjs）：**
- `makeDom(initial = SNAPSHOT)` 返回 `{ window, state, errors }`；内部维护 `state = { snapshot: JSON.parse(JSON.stringify(initial)), versions:{}, lastPut:null, confirms:[], confirmResult:true, putStatus:200 }`；`fetch` **先按 `method === 'PUT'` 分流**（避免被 `/api/admin/config` GET 前缀吞掉）：
  - `PUT /api/admin/config/<key>`：`const body = JSON.parse(opts.body)` 是 `{ value }`（`putConfigKey` 契约）；记录 `state.lastPut = { key, value: body.value }`；若 `state.putStatus !== 200` 返回 `json(state.putStatus, { code: 500, message: 'stub fail' })` 且**不改快照/版本**；否则写回 `state.snapshot[key] = body.value`、`state.versions[key] = (state.versions[key] ?? 1) + 1`，返回 `json(200, { code:0, data:{ saved:true, announced:true, version: state.versions[key] } })`。
  - `GET /api/admin/config`：从 `state.snapshot` 生成 `{ value, version: state.versions[k] ?? 1 }`。
  - `window.confirm = (msg) => { state.confirms.push(msg); return state.confirmResult; }`。
- SNAPSHOT 调整（保留 xzdd/xlch 不带 levels/rules，保持其默认页签=场次开关）：
  - `game.mahjong.xzdd_hz.enabled`: `true`；补 `game.levels.mahjong.xzdd_hz: [{name:'红中休闲',baseScore:15,entryFeePercent:0}]`、`game.mahjong.xzdd_hz.rules: {preset:'chengdu_hz'}`（free/gold/friend 均关 ⇒ 场次全关）。
  - `game.mahjong.xlch_hz.enabled`: `true`；`freeRoomEnabled`: `true`；不补 levels/rules（档位表空）。
  - 新增 tdh：`enabled:true`、`goldRoomEnabled:true`、`entryMultiplier:10`、`levels:[{name:'推倒胡休闲',baseScore:15,entryFeePercent:0}]`、`rules:{preset:'tuidaohu'}`（可见）。
  - 新增 sx：`enabled:false`、`freeRoomEnabled:false`、`entryMultiplier:10`（多缺失：变体开关未开、场次全关、档位表为空）。
- 断言更新/新增（按序）：
  1. 两个旧断言「组头总闸卡在血战/血流视图顶部」改为 `keyCard('game.mahjong.enabled') === null`（变体页不再渲染总闸卡）。
  2. 总览入口：`waitFor` `nav-cfg-mahjong-overview-btn` 可见；`nav-count-mahjong-overview` 文本 `'1'`；`nav-count-mahjong-xzdd` 文本 `'3'`（enabled+freeRoom+entryMultiplier，不含总闸）；组标题可见、`总闸开`。
  3. 点击总览叶：叶 active；`tabs().length===0`；恰一张 `game.mahjong.enabled` 卡（`qa(...).length===1`）；`.row-title` 文本精确 `麻将总开关（影响全部 6 个变体）`；卡内含 checkbox（可编辑）；条件说明文本含 `总闸开 && 变体开关开 && 至少一个场次开 && 档位表非空`；`.mj-overview-table` 6 行、表格内 `input` 数量 0；行校验：
     - tdh：`data-visible="true"`，文本含 `已开放到大厅`，档位 `有（1 档）`，规则 `有`；
     - xzdd：`data-visible="false"`，含 `未开放到大厅：档位表为空`，档位 `未下发`；
     - xlch：含 `变体开关未开` 与 `档位表为空`；
     - xzdd_hz：含 `未开放到大厅：场次全关`；档位 `有（1 档）`；
     - xlch_hz：含 `未开放到大厅：档位表为空`；
     - sx：含 `变体开关未开`、`场次全关`、`档位表为空`，档位/规则 `未下发`。
     - 点击 tdh 行「进入配置」→ tdh 叶 active、3 页签、`keyCard('game.mahjong.tdh.enabled')` 存在、无总闸卡；再点总览叶返回。
  4. 遍历六变体叶 `nav-cfg-mahjong-{xzdd,xlch,xzdd_hz,xlch_hz,tdh,sx}-btn`：均 `keyCard('game.mahjong.enabled') === null`，各自 enabled 卡存在；既有的页签数/默认页签/高亮断言保留（xzdd/xlch 仍场次开关）。
  5. 搜索 `mahjong`：总闸卡存在、类 `game-switch-card`、标题精确 `麻将总开关（影响全部 6 个变体）`、卡内无 `input`、`.game-switch-card .mj-goto-overview` 文本 `前往麻将总览`；`game.mahjong.xzdd.enabled` 卡 `.row-title` 文本 `血战到底开关`（搜索态的普通布尔行标题，与总闸卡可区分）。清空搜索恢复原域 3 页签；再次搜索并点击 `.game-switch-card .mj-goto-overview` → 总览 active、搜索框清空、总闸卡可编辑。
  6. 总闸切换与回滚（在总览页）：
     - **取消**：先 `state.confirmResult=false`；取消 checkbox（checked=false + change）→ 等待异步确认结束；断言 `state.lastPut===null`、组标题仍 `总闸开`、该 checkbox 仍 checked true、无新快照变更。
     - **PUT 失败**：`state.confirmResult=true; state.putStatus=500`；取消 checkbox → `waitFor` 该 checkbox 重新 checked true 且 disabled=false（或状态栏含 `保存失败`）；断言 `state.lastPut.value===false`、组标题仍 `总闸开`、`val` 文本 `已开放`、快照 master 仍 true。
     - **成功**：`state.putStatus=200`；记录 `confirm` 前长度，取消 checkbox → `waitFor` 总览 tdh 行 `data-visible="false"`（不要只等组标题，防读旧表）；组标题 `总闸关`；`state.lastPut.key==='game.mahjong.enabled'` 且 `state.lastPut.value===false`；新捕获 confirm 含 `关闭「麻将总开关（影响全部 6 个变体）」？` 与 `关闭后全部 6 个麻将变体都将关闭`；全部 6 行 `data-visible="false"` 且文本含 `总闸未开`；**重新查询**重渲染后的 checkbox 勾选回 true（不弹 confirm）→ `waitFor` tdh 行回 `data-visible="true"`、组标题回 `总闸开`。
  7. 保持原广告域/单页签与零异常/unhandled 断言。
- `verify-admin-static.mjs` 同步更新：
  - id 列表加 `nav-cfg-mahjong-overview-btn`。
  - `mjGroup.domains` 精确 `mahjong-overview,mahjong-xzdd,mahjong-xlch,mahjong-xzdd_hz,mahjong-xlch_hz,mahjong-tdh,mahjong-sx`；断言 overview 域 `{id:'mahjong-overview',name:'麻将总览',overview:true}` 无 headerKeys/tabs。
  - `renderCfgDomainBlock`：移除旧 `groupHeaderKeys`/`（总开关）` 正向断言；新增 `!renderCfgDomainBlock.includes('groupHeaderKeys')`、`renderCfgDomainBlock.includes('renderMahjongOverview(')`，保留 `buildConfigTabStrip/`tabs.length > 1/cfg-tab-panel/cfg-tab-empty/buildGameHeader(` 检查。
  - 新增 `renderMahjongOverview` 块检查：非空、含 `buildGameHeader(`、`大厅可见条件：总闸开 && 变体开关开 && 至少一个场次开 && 档位表非空`、`进入配置`、`openCfgDomain(`、`mj-overview-table`、`已开放到大厅`、`未开放到大厅`。
  - `domainSnapshotCount` 块含 `domain.overview` 与 `groupHeaderKeys`；`normalizeCfgDomain` 块含 `domainSnapshotCount(`（无总闸键时回退不落空总览的前提）。
  - `CFG_NAV` 含 `leaf: 'nav-cfg-mahjong-overview-btn'` / `domain: 'mahjong-overview'`、`nav-count-mahjong-overview`；`cfgNavDomainIds` 含 overview（保留 `!includes('mahjong')`）。
  - `buildGameHeader` 块含 `GAME_SWITCH_VARIANTS[key]`、`总开关（影响全部`、`关闭后全部`、`readOnly`、`mj-goto-overview`、`前往麻将总览`；`buildKeyCardBlock` 含 `GROUP_HEADER_KEY_SET` 与 `readOnly: true`。
  - `CONFIG_NOTES` 总闸 note 仍含 `六变体`，且含 `麻将总览`。
  - 保留既有 `lastEnabledGameWarning`/`lastVariantWarning`/defaults/IA 键计数/CONTROLS 等全部断言。

**TDD 步骤：**
1. 先改 probe + verify-admin-static 为上述新期望 → 跑 `node scripts/admin-config-tabs-probe.mjs` 与 `node scripts/verify-admin-static.mjs` 红。
2. 实现 `admin/index.html`/`admin/app.js`/`admin/style.css` 上述部分 → 两者绿（注意 Task 2 尚未加变体页状态条，probe 此时不加状态断言）。
3. 跑既有 `admin-mahjong-rules-form-probe.mjs`/`admin-tdh-rules-form-probe.mjs`/`admin-hz-rules-form-probe.mjs` 回归确认绿。
4. Commit：`feat(admin): 新增麻将总览页、唯一总闸与变体页去总闸卡`。

---

### Task 3: 变体页只读状态引导 + 按钮防死 + 探针/静态闸（红 → 绿）

**Files:**
- Modify: `admin/app.js`（`mahjongVariantOfDomain`、`buildMahjongVariantStatus`、`renderCfgDomain` 追加调用）
- Modify: `admin/style.css`（`.mj-variant-status` 最小样式）
- Modify: `scripts/admin-config-tabs-probe.mjs`
- Modify: `scripts/verify-admin-static.mjs`

**实现要点：**
```js
function mahjongVariantOfDomain(domain) {
  if (!domain || domain.group !== '麻将' || domain.overview) return null;
  return domain.id.startsWith('mahjong-') ? domain.id.slice('mahjong-'.length) : null;
}

function buildMahjongVariantStatus(domain) {
  const variant = mahjongVariantOfDomain(domain);
  if (!variant) return null;
  const s = mahjongVariantState(currentConfig, variant, GAME_SWITCH_DEFAULTS);
  // 分支优先级：master-off / variant-off / rooms-off / levels-empty / visible（见 spec D7）
  // 容器 div.mj-variant-status + dataset.status/dataset.variant + span.mj-variant-status-text + 可选引导按钮
  // master-off 按钮仅 s.masterLoaded 时渲染（去麻将总览 -> openCfgDomain('mahjong-overview')）
  // rooms-off 按钮仅 rooms 页签存在且 rooms 页签 keys 至少一个在 currentConfig 时渲染
  //   -> applyCfgTabUI('rooms'); $('settings-host').scrollTop = 0;
}
```
- `renderCfgDomain` 在 `headerKeys` 循环后：
  `if (mahjongVariantOfDomain(domain)) { const status = buildMahjongVariantStatus(domain); if (status) host.append(status); }`
  （放在页签条之前；`rendered` 不变。）
- 文案逐字：`麻将总闸已关闭，本变体当前不生效` / `本变体开关已关闭，大厅不会显示` / `变体已开，但场次全关，大厅不会显示` / `档位表为空，大厅不会显示` / `当前已开放到大厅`。
- CSS：`.mj-variant-status { display:flex; align-items:center; gap:10px; flex-wrap:wrap; margin:0 0 12px; padding:8px 12px; border:1px solid var(--border); border-radius:8px; background:var(--panel-2); font-size:12px; }`；`.mj-variant-status[data-status="visible"] { border-color: var(--ok); color: var(--ok); }`（其余状态 `color: var(--warn)` / 默认）。

**探针新增断言：**
- Task 2 已遍历六变体无总闸卡；补充各变体状态：
  - xzdd（总闸开、变体开、免费开、无档位）：`.mj-variant-status[data-status="levels-empty"]` 文本 `档位表为空，大厅不会显示`。
  - xlch：`data-status="variant-off"` 文本 `本变体开关已关闭，大厅不会显示`。
  - xzdd_hz：`data-status="rooms-off"` 文本 `变体已开，但场次全关，大厅不会显示`；含 `.mj-goto-rooms` 按钮，点击后 active tab `场次开关` 且 rooms 面板可见。
  - xlch_hz：`data-status="levels-empty"` 文本 `档位表为空，大厅不会显示`。
  - tdh：`data-status="visible"` 文本 `当前已开放到大厅`。
  - sx：`data-status="variant-off"`（优先级高于场次/档位）。
  - 所有状态条内无 `input/select`（只读）。
- 总闸关闭后：回到总览/点击 xzdd 叶，状态 `data-status="master-off"` 文本 `麻将总闸已关闭，本变体当前不生效`；`.mj-variant-status .mj-goto-overview` 按钮点击后回总览（tabs 0、总览叶 active）；再勾选总闸开恢复。
- 无总闸键 DOM：`makeDom` 传入删除 `game.mahjong.enabled` 的快照，等待加载后：总览叶 `hidden===true`；点击 xzdd 叶状态 `master-off` 文本存在但无 `.mj-goto-overview` 按钮；零异常（`dom.errors.length===0`）。
- 静态闸：`mahjongVariantOfDomain`/`buildMahjongVariantStatus` 函数块非空、含 5 个状态码与 5 条文案、`.mj-variant-status`、`mj-goto-rooms`、`mj-goto-overview`；`renderCfgDomainBlock` 含 `buildMahjongVariantStatus(`；`format` 无需变；确认 `renderCfgDomainBlock` 仍不含 `groupHeaderKeys`。

**TDD 步骤：**
1. 先加 probe/静态断言 → 红。
2. 实现 app.js/style.css → 绿；重跑三个既有规则表单探针。
3. Commit：`feat(admin): 麻将变体页增加只读大厅可见性状态与引导`。

---

### Task 4: 文档 §8 与 doc-sync 锚点（红 → 绿）

**Files:**
- Modify: `packages/shared/src/mahjong/doc-sync.test.ts`
- Modify: `docs/games/mahjong.md`

**文档改动（§8 后台编辑段）：**
- 明确：配置中心 → 玩法 → 麻将组（组标题显示「总闸开/关」）→「麻将总览」页是域视图内唯一可修改域总闸 `game.mahjong.enabled` 的页面（搜索态命中总闸为只读卡并引导回总览）；总览页只读展示 6 个变体的变体开关/免费·金币·好友场次/档位表/规则与大厅可见性并提供「进入配置」；六个变体子节点各有本变体开放开关与只读状态引导，不再重复渲染域总闸卡。
- 写明：`大厅可见条件：总闸开 && 变体开关开 && 至少一个场次开 && 档位表非空`；缺失项直接标注。
- 保留 §8 既有六变体键表/170 键/旧键缺席/红中暗上线发布顺序等全部现状；不出现旧共用键字符串与裸 `game.levels.mahjong`。

**doc-sync 测试新增：**
```ts
it('§8 后台编辑说明麻将总览唯一总闸与大厅可见条件', () => {
  const section = extractSection('## 8.');
  expect(section).toContain('麻将总览');
  expect(section).toContain('唯一');
  expect(section).toContain('大厅可见条件');
  expect(section).toContain('总闸开 && 变体开关开 && 至少一个场次开 && 档位表非空');
  expect(section).not.toContain('（组头 = 域总闸）');
});
```

**TDD 步骤：**
1. 先加 doc-sync 测试 → `npm -C packages/shared test -- src/mahjong/doc-sync.test.ts` 红。
2. 更新 `docs/games/mahjong.md` §8 → 绿；`npm -C packages/shared run lint`。
3. Commit：`docs(admin): 文档同步麻将总览唯一总闸与大厅可见条件`。

---

### Task 5: 独立代码审查、全量验证、完成记录/台账、推送部署

1. **代码审查**：派独立 subagent 审 `1f7b3d7..HEAD` 的 `admin/`、`scripts/`、`docs/games/mahjong.md`、`packages/shared/src/mahjong/doc-sync.test.ts` diff，对照 spec/plan 核对；输出 Critical/Important/Minor。Critical/Important 必修并补测，审查结论/处置写入 spec §10 与 plan。
2. **全量验证**（Windows/Git Bash；用 `npm -C` / `node`；记录实际数量/结果）：
   - `node scripts/verify-admin-static.mjs`
   - `node scripts/admin-config-tabs-probe.mjs`
   - `node scripts/admin-mahjong-rules-form-probe.mjs`
   - `node scripts/admin-tdh-rules-form-probe.mjs`
   - `node scripts/admin-hz-rules-form-probe.mjs`
   - `npm -C packages/protocol test`（admin hz rules form gate；如需先 `npm -C packages/protocol run build`）
   - `npm -C packages/shared test`（含 doc-sync）+ `npm -C packages/shared run lint`
3. 更新 spec §10 审查/完成记录、plan 勾选与完成记录、`docs/superpowers/plans/deviation-ledger.md` 追加本片记录；提交（显式路径，不提交 `AGENTS.md`）。
4. 确认 `git status --short` 仅剩既有 `M AGENTS.md`。
5. 推送 `dev`：`git push origin dev`（代理失败用 `git -c http.proxy= -c https.proxy= push origin dev`）。
6. 部署测试服：按 handoff §5（`/c/Users/HoweBai/AppData/Local/Temp/gh-cli/bin` 加 PATH；从 `git credential fill` 取临时 token 仅用于 `GH_TOKEN` 运行 `bash scripts/deploy/deploy-dev.sh`；不打印 token、不改 git 配置）。确认 tag/部署/钉 IP 复核成功。
7. 交付报告：变更内容、测试/探针/静态闸证据、commit SHA、推送/部署结果、已知边界。

## 计划审查记录

- reviewer：独立 subagent（2026-12-20，只读审查 plan + spec + 锚点，≤10 次工具调用）
- 结论与处置（全部采纳）：
  - **Critical 1**：PUT mock 把整 body 写回会变成 `{value:{value}}` → 改为 `body.value` 写回、`lastPut={key,value}`、`method==='PUT'` 先分流、失败状态不写快照/版本；已写入 Task 2。
  - **Critical 2**：Task 1 真值表 #3 `master=true 缺键` 实例自相矛盾 → 拆成三例（xzdd 默认表 / xlch + defaults master true / 全 false 顺序），统一 `{value}` 形状；已写入 Task 1。
  - **Important 1**：搜索态变体卡走 `buildSimpleRow`（标题 `血战到底开关`），不是 `开放「血战到底」` → 修正 plan 断言与 spec D9。
  - **Important 2**：静态闸红期空函数体仍可 `new Function` 返回函数导致读 `s.visible` 抛错中断 → 只在非空函数体时构造 + `mjS` 兜底 `?? {}` + 不抛错断言；已写入 Task 1。
  - **Important 3**：缺取消/PUT 失败回滚测试与成功状态等待竞态 → 新增 confirm=false、PUT 500 场景；成功切换后 `waitFor` 表格行刷新、重查 checkbox、限定 `.game-switch-card .mj-goto-overview` 与 `.mj-variant-status .mj-goto-overview` 选择器；已写入 Task 2/3。
  - **Minor**：`makeDom` 明确返回 `state`；无总闸键第二 DOM 校验 `errors.length===0`；nav 计数用 `waitFor`；补 `normalizeCfgDomain` 含 `domainSnapshotCount(` 静态断言；已写入 Task 1/2/3。
- 计划审查后状态：可进入 TDD 实现。

## 执行完成记录（2026-12-20）

- [x] **Task 1**：`a36c184` — `mahjongVariantState` 纯函数 + `verify-admin-static.mjs` 真值表（红 → 绿）。
- [x] **Task 2**：`a129ca5` — 总览域/左树叶/总览页/搜索只读总闸/变体页去总闸卡 + probe/静态闸（红 → 绿）；三规则表单探针回归绿。
- [x] **Task 3**：`7707afc` — 变体页 5 状态只读引导 + 防死按钮 + probe/静态闸（红 → 绿）；三规则表单探针回归绿。
- [x] **Task 4**：`4aaacc1` — `docs/games/mahjong.md` §8 + `doc-sync.test.ts` 锚点（红 → 绿） + shared lint。
- [x] **Task 5 代码审查**：独立 subagent `1f7b3d7..HEAD`，无 Critical/Important；4 Minor 已修复/登记（`519a6ab`）。
- [x] **Task 5 全量验证**：
  - `node scripts/verify-admin-static.mjs` → 949 checks passed
  - `node scripts/admin-config-tabs-probe.mjs` → 192 checks passed
  - `node scripts/admin-mahjong-rules-form-probe.mjs` → 123 checks passed
  - `node scripts/admin-tdh-rules-form-probe.mjs` → 70 checks passed
  - `node scripts/admin-hz-rules-form-probe.mjs` → 416 checks passed
  - `npm -C packages/protocol test` → 38 files / 476 tests passed
  - `npm -C packages/shared test` → 70 files / 815 tests passed（含 doc-sync 19）
  - `npm -C packages/shared run lint` → 通过
- [x] 任务 5 完成记录/台账：spec §10、本 plan、`deviation-ledger.md` 已更新；工作区仅剩既有 `AGENTS.md` 修改。
- 推送 `dev` / 部署测试服：本次交付执行（handoff §5 临时 token 方式，不打印 token/不改配置；结果见交付报告）。
- 交付报告：变更内容/验证证据/commit/推送部署结果/已知边界。
