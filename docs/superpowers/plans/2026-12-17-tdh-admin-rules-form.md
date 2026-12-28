# 实现计划：推倒胡后台规则配置结构化表单（方案 A）

> 日期：2026-12-17 ｜ spec：`docs/superpowers/specs/2026-12-17-tdh-admin-rules-form-design.md`
> 基线：dev @ `cb50480`（不提交工作区既有 `AGENTS.md` 改动）

## Global Constraints

- 不改协议/后端/迁移/四川两变体表单；`game.mahjong.tdh.rules` 键名与载荷形状不变（严格 4 键输出）。
- `TDH_RULES_FORM` 为纯字面量（无函数/外部标识符/正则），可被 `extractJsLiteral` 提取。
- 新编辑器参数名 `key`，PUT 用 `putConfigKey(key, ...)`，不触碰静态闸 `putConfigKey(rulesKey` 计数（=3）。
- 提交信息末尾：`Co-Authored-By: Claude Code <noreply@anthropic.com>`。
- 验证只跑相关面：`npm -C packages/protocol test`、`npm -C packages/protocol run lint`、
  `npm -C packages/protocol run build`（探针用 fresh dist）、`node scripts/verify-admin-static.mjs`、三个 admin 探针。
- `buildTdhRulesEditor` 内部自包含 `isPlainObj/getPath/setPath/fieldErr` 局部辅助函数（不依赖四川编辑器内嵌
  `fieldErr`，app.js 无全局 `isObj`）；`TDH_RULES_FORM` 内含纯字面量 `legacyTop: [...]`（spec D5 22 键），
  编辑器用 `new Set(TDH_RULES_FORM.legacyTop)`。

## Task 1：协议 gate 测试（红）→ 表单描述表/编辑器/接线（绿）

**Files**：
- 新增 `packages/protocol/src/mahjong/admin-tdh-rules-form.gate.test.ts`
- 改 `admin/app.js`：
  - `CONFIG_NOTES['game.mahjong.tdh.rules']` 取值/作用文案改为分组表单编辑说明
  - `STRUCT_META['game.mahjong.tdh.rules'].label` → `'广东推倒胡规则'`
  - 新增 `const TDH_RULES_FORM = { legacyTop, defaults, groups, tables, fanLabels, fanNotes }`（纯字面量，置于四川
    `MAHJONG_RULES_FORM` 之后；字符串内不放 `{}` 以免静态闸 `balancedBlock` 误判）；结构：
    - `legacyTop`: spec D5 的 22 个四川旧字段键
    - `defaults`: `{ rulesVersion:1, claimWindowMs:5000, tdh:{5 bool, drawWallLeft:10,
      gangScores:{melded:3,added:1,concealed:2}, multipliers:{8 项全 2}, fanTable:{17 项默认}} }`
    - `groups`: 5 组（switches 5 bool、pacing claimWindowMs/drawWallLeft、gang 3 int 0–10、
      multipliers 8 int 1–10、fanTable `table:'tdh.fanTable'`）
    - `tables`: `{ 'tdh.fanTable': { min:0, max:64, keys:[17] } }`
    - `fanLabels`: 17 中文名（对齐 `TDH_FAN_LABELS`）
    - `fanNotes`: 17 一句话说明（基于 `docs/games/guangdong-tuidaohu.md` §4；每条含 `desc`）
  - 新增 `function buildTdhRulesEditor(body, ctx, key)`：
    - 读取：`snap = isObj(ctx.snap) ? ctx.snap : {}`；`tdh` 及 `gangScores/multipliers/fanTable` 非普通对象按
      `{}` 处理（D11）；按点路径取值，`undefined` 回落 `TDH_RULES_FORM.defaults`；bool 回落后再判 `=== true`。
    - 未知键（D5/D6）：顶层白名单 `new Set(TDH_RULES_FORM.legacyTop)`（四川旧字段，静默忽略不写回）；顶层其余未知 +
      `tdh` 顶层未知 + `gangScores/multipliers/fanTable` 内未知 → 黄色提示条列出（嵌套写 `tdh.gangScores.xxx`），
      `readValue()` 默认**原样透传**（顶层未知直接平铺、嵌套放回对应对象）；「移除这些未知字段并保存」按钮置
      `removeUnknown=true` 后 PUT，成功 `loadAll()`；失败或 `readValue` 抛错时复位 `removeUnknown=false`；
      `snap.preset !== 'tuidaohu'` 另出黄色提示条，保存/重置仍写 `preset:'tuidaohu'`。
    - `rulesVersion` 取值：`snap.rulesVersion` 为 1..1e9 整数时保留，否则回落 `defaults.rulesVersion`（保存与重置共用）。
    - 渲染：复用 `mj-groups/mj-group/mj-group-title/mj-group-note/mj-field/mj-label/mj-key/switch/mj-num/
      mj-unit/mj-note/mj-field-err/mj-fan-group/mj-fan-row/mj-fan-name/mj-fan-note/mj-fan-desc/mj-banner*`；
      控件 id = `mj-tdh-` + `path.replace(/\./g,'-')`（含牌型行 `tdh.fanTable.<key>`，无点）；牌型组
      `<details class="mj-group mj-fan-group">`；bool 用 checkbox+switch，int 用 number min/max step=1。
    - 校验：空/非整数/越界 ⇒ 局部 `fieldErr(errEl, ...)`（写行内并 throw）⇒ `saveRow` 拦截不 PUT。
    - `readValue()` 输出严格 4 键 `{preset:'tuidaohu', rulesVersion, claimWindowMs,
      tdh:{...}}`（`!removeUnknown` 时并入未知键；四川旧字段永不输出）。
    - 重置按钮「按默认重置全部规则」→ confirm → `putConfigKey(key, { preset:'tuidaohu',
      rulesVersion })` → 成功 `loadAll()`。
    - `ctx.bind(readValue, paint)` + 初始 `paint()`。
  - `buildKeyCard`：删除 `if (key === 'game.mahjong.tdh.rules') return buildJsonRow(key);`
  - `buildStructCard` dispatch：增加 `else if (key === 'game.mahjong.tdh.rules') buildTdhRulesEditor(body, ctx, key);`

**gate 测试断言**（从 `admin/app.js` extract `TDH_RULES_FORM`，用真 `parseMahjongRules`；**不改协议依赖**：
中文名期望映射以字面量写在测试内，注释注明真源 = shared `TDH_FAN_LABELS`）：
1. 提取成功、groups=5 且标题覆盖开关/节奏流局/杠分/附加倍率/牌型、tables 仅 `tdh.fanTable`。
2. 字段 path 无重复；bool 路径集（去 `tdh.` 前缀）**等于** `DEFAULT_TDH_RULES` 布尔键（5）；int 路径集
   **等于** `claimWindowMs` + `tdh.drawWallLeft` + `tdh.gangScores.{melded,added,concealed}` +
   `tdh.multipliers.*`（防删字段假绿）。
3. int 字段：每个 min/max 被 `parseMahjongRules({preset:'tuidaohu', ...按路径组装})` 接受，min-1/max+1 被拒。
4. `tdh.gangScores` 字段键 = 协议 gangScores 默认键；`tdh.multipliers` 键集 = `MAHJONG_TDH_MULTIPLIER_KEYS`；
   `tdh.fanTable` 键集 = `MAHJONG_TDH_FAN_KEYS`；牌型 0/64 接受、65/`-1`/非整数拒绝；表格 min/max 与字段一致。
5. `fanLabels` 键集 = fan 键；逐键等于期望中文名映射。
6. `fanNotes` 覆盖全部 fan 键且 `desc` 非空不重复。
7. `legacyTop` 键集 = `Object.keys(DEFAULT_TUIDAOHU_RULES) − {preset,rulesVersion,claimWindowMs,tdh}`。
8. 用 `TDH_RULES_FORM.defaults` 按字段路径+表组装 `{preset:'tuidaohu', rulesVersion, claimWindowMs, tdh}`，
   真解析成功且 `tdh` 相等 `DEFAULT_TUIDAOHU_RULES.tdh`、`claimWindowMs === DEFAULT_TUIDAOHU_RULES.claimWindowMs`。

**TDD 步骤**：
1. 写 gate 测试文件；跑 `npm -C packages/protocol test -- admin-tdh-rules-form.gate` 确认红（未找到 `const TDH_RULES_FORM =`）。
2. 实现 `admin/app.js` 改动；跑 gate 测试 → 绿；跑 `npm -C packages/protocol run lint`。
3. commit：`feat(admin): 推倒胡规则配置结构化分组表单（方案 A）`。

## Task 2：静态闸断言 + jsdom 探针 + 验证脚本（红→绿）

**Files**：
- 改 `scripts/verify-admin-static.mjs`：新增小节断言（用 `balancedBlock`/块提取，避免全文件自匹配）
  - `TDH_RULES_FORM` 块可提取非空、含 5 组、`fanNotes`、`legacyTop`
  - `function buildTdhRulesEditor` 存在
  - `buildStructCard` 块含 `game.mahjong.tdh.rules` → `buildTdhRulesEditor(body, ctx, key)`
  - `buildKeyCard` 块不含 TDH/JSON 特判：`!keyCardBlock.includes("key === 'game.mahjong.tdh.rules'")`；
    且含 `if (STRUCT_KEYS.has(key)) return buildStructCard(key);`（默认兜底 `return buildJsonRow` 保留）
  - `STRUCT_META` 块含该键精确单行映射（正则/字符串含 `label: '广东推倒胡规则'`）
  - `CONFIG_NOTES` 块中**该键条目切片**含「分组表单」
  - 不新增/不删除任何键；现有计数断言保持
- 新增 `scripts/admin-tdh-rules-form-probe.mjs`（复制裁剪自四川探针，jsdom + 状态化 fetch，单变体 tdh）
  - 开头 `await import(new URL('../packages/protocol/dist/index.js', import.meta.url).href)`
    （兼容 CJS 默认/命名导出 `parseMahjongRules`；不存在/非函数即抛错）；`verify:admin-tdh-rules` 先
    `npm -C packages/protocol run build` 刷新 dist。
  - 夹具快照用**归一化完整对象**（含 `preset:'tuidaohu', rulesVersion:2, claimWindowMs, tdh` 及四川旧字段
    `scoringPolicy/fanBase/...` 以验证忽略旧字段），页面键含 tdh 相关最小键。
  - 用例：渲染（5 分组、5 bool + 2 节奏 + 3 杠分 + 8 倍率 = 18 `.mj-field`、`<details>` 牌型组 17 行
    中文名+说明、初值、控件 id 无点、牌型输入 id 无点）；修改 bool/数字/牌型后保存 → PUT key 正确、体恰为规范 4 键且
    `parseMahjongRules(body.value)` 成功、无四川旧字段、类型正确；越界/空数字行内拦截不发 PUT；
    重置 PUT `{preset:'tuidaohu', rulesVersion:2}` 且成功后重渲染回落默认值；
    未知 `tdh.foo`/`tdh.gangScores.bar` 与顶层非遗留未知键 `zzzTop` 提示条 + 透传体被
    真解析器拒绝 + 移除并保存体被接受；缺字段（bool/数字/嵌套对象缺失或坏形状）回落默认显示且保存补齐；
    `preset` 非 tuidaohu 提示并写规范值；非规范 `rulesVersion` 回落默认；零未处理 rejection。
- 改 `package.json`：`"verify:admin-tdh-rules": "npm -C packages/protocol run build && node scripts/admin-tdh-rules-form-probe.mjs"`。

**TDD 步骤**：
1. 实现前先写齐失败测试：协议 gate 测试、静态闸新断言、探针脚本、package.json 脚本；分别跑
   `npm -C packages/protocol test -- admin-tdh-rules-form.gate`、`node scripts/verify-admin-static.mjs`、
   `node scripts/admin-tdh-rules-form-probe.mjs`，记录红（提取失败/断言红/无分组）。
2. 实现 `admin/app.js`；跑 gate、静态闸、探针 → 绿；跑 `npm -C packages/protocol run lint`、
   `npm -C packages/protocol run build`（供探针）。
3. 回归：`node scripts/admin-mahjong-rules-form-probe.mjs`、`node scripts/admin-config-tabs-probe.mjs`、
   `npm -C packages/protocol test`。
4. 分两 commit（均带 attribution）：
   - `feat(admin): 推倒胡规则配置结构化分组表单（方案 A）`：`admin/app.js` + 协议 gate 测试
   - `test(admin): 推倒胡规则表单静态闸与 jsdom 探针`：`scripts/verify-admin-static.mjs` + 探针 + `package.json`

## 审查与收尾

- 代码审查：独立 subagent 审 `cb50480..HEAD` diff（<=15 工具调用）；Critical/Important 修复并补测；记录写入 spec。
- 全量相关验证通过、`git status` 仅剩既有 `AGENTS.md` 改动（不提交）。
- 推送 `git push origin dev`（代理失败用 `-c http.proxy= -c https.proxy=`）。
- 部署：按 handoff §5 取临时 token 运行 `scripts/deploy/deploy-dev.sh`，tail 日志确认成功。

## 计划审查记录

独立 reviewer（2026-12-17）结论与处置：

- **Critical**
  1. 未定义标识符：app.js 无全局 `isObj`；`fieldErr`/`TDH_LEGACY_TOP` 作用域越界 → 已采纳：编辑器内自建
     `isPlainObj/getPath/setPath/fieldErr`；`legacyTop` 入 `TDH_RULES_FORM` 字面量，`new Set(...)` 使用。
  2. 静态闸断言 `buildKeyCard` 块不含 `return buildJsonRow` 必假红（默认分支本就返回） → 已采纳：只断言不含 tdh 特判行且保留 STRUCT_KEYS 分支。
  3. gate 仅验存在 int 字段边界，删字段会假绿 → 已采纳：增加 int 路径集全等断言（含 claimWindowMs/gangScores/multipliers），并新增 group 标题、legacyTop 集合断言。
- **Important**
  4. 探针 import dist 用 Windows 相对路径会炸、dist 需刷新 → 已采纳：`new URL('../packages/protocol/dist/index.js', import.meta.url)`；`verify:admin-tdh-rules` 前置 protocol build，Global Constraints 列明。
  5. 探针补顶层非遗留未知键用例；CONFIG_NOTES 切片断言；STRUCT_META 精确匹配；notes 字符串不含 `{}` → 已采纳。
  6. TDD 红绿顺序自相矛盾 → 已采纳：实现前一次写齐 gate/静态闸/探针并记录红；明确两 commit 暂存范围。
  7. 未知透传保存失败残留 `removeUnknown=true`；`rulesVersion` 未校验整数/范围会 400 → 已采纳：失败/抛错复位；1..1e9 整数校验否则回落 defaults。
- **Minor**
  8. 牌型输入 id、重置后默认渲染回落、gate 组标题判别 → 已采纳：id 统一 `mj-tdh-`+路径连字符；探针断言重置后字段回默认；gate 检 5 组标题语义。
- 已确认成立：`putConfigKey(key` 避静态计数、严格 4 键载荷、jsdom 探针选择器方向。
