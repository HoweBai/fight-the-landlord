# 红中麻将后台规则配置分组表单设计（方案 A）

- 日期：2026-12-20
- 状态：v2（已按独立设计对抗审查修订）；可进入实现计划
- 关联 spec：`docs/superpowers/specs/2026-12-19-chengdu-hongzhong-exchange-design.md`（v4，§4 / §7）
- 关联 S1 计划：`docs/superpowers/plans/2026-12-19-mahjong-hz-variant-s1.md`
- 流程依据：`docs/dev-process.md`
- 取代关系：本片取代 S1 计划 Task 10 的「hz 通用 JSON 原值编辑器」临时实现（本片计划要求登记偏差台账）。

## 1. 背景与目标

S1 已上线红中变体 `xzdd_hz` / `xlch_hz` 与 `chengdu_hz` 规则对象，但后台 `game.mahjong.<hz>.rules` 目前只有临时 JSON 原值编辑器
（`admin/app.js` 的 `buildHzRulesJsonEditor`），运营需要手写完整 JSON，体验差且容易写出非法组合。

**用户已确认只做方案 A：纯分组结构化表单（不做方案 B 的 JSON 折叠区）。** 目标：

1. 红中相关（5 bool）、癞子相关（4 bool）、番型相关（4 bool + `goldenWaitMode` 枚举）、其余规则（`tingIncludesRedDragon` + 复用四川顶层字段/番表）全部结构化。
2. 与现有四川 / 推倒胡表单体验一致：中文 label、说明、默认值、行内错误、预设重置、未知字段保留与显式移除。
3. 依赖关系前端提示/禁用 + 保存前预校验，服务端 `parseHzRules` 严格校验兜底。
4. 固定 `preset='chengdu_hz'`；保存保留 `preset`、`rulesVersion`、`hz` 及未展示/未知字段；重置按 `chengdu_hz` 预设。
5. 同步协议门禁测试、行为探针、静态闸、文档锚点。

## 2. 范围

### 2.1 做

- `admin/app.js`：新增 `HZ_RULES_FORM` 纯字面量描述表（含 `topNotes` 补齐 6 个缺说明顶层字段的描述）+ `HZ_PRESET_LABEL` + `buildHzRulesEditor`；`buildStructCard` 分派到新编辑器；更新两条 `CONFIG_NOTES` 的编辑说明。**不修改** `MAHJONG_PRESET_LABELS`（保持四川重置下拉仅 chengdu/sbr），**不修改** `MAHJONG_RULES_FORM`。
- `admin/style.css`：依赖禁用/非法提示的最小样式。
- `packages/protocol/src/mahjong/hz-rules.ts`：导出 `HZ_RULE_DEPENDENCIES` 作为依赖关系真源（解析逻辑与错误文案不变）；补真值表测试。
- 新增 `packages/protocol/src/mahjong/admin-hz-rules-form.gate.test.ts`：提取 `HZ_RULES_FORM`，用真 `parseHzRules` / `parseMahjongRules` 验证字段集合、默认值、枚举、依赖、往返。
- 重写 `scripts/admin-hz-rules-form-probe.mjs` 为分组表单行为探针；`package.json` 的 `verify:admin-hz-rules` 前置 protocol build（与 tdh 探针一致）。
- 更新 `scripts/verify-admin-static.mjs` 的 HZ 编辑器断言（移除 JSON 编辑器断言，改为表单断言，并锁定四川重置预设标签表未被污染）。
- 更新 `docs/games/mahjong.md` §8 后台编辑说明与 `packages/shared/src/mahjong/doc-sync.test.ts` 锚点。
- 新增本 spec 与对应实现计划文档；在 `docs/superpowers/plans/deviation-ledger.md` 登记取代 S1 临时 JSON 编辑器。

### 2.2 不做（YAGNI）

- 不做 JSON 折叠区、不做双编辑模式切换。
- 不改 `xzdd` / `xlch` / `tdh` / `sx` 现有表单行为与描述表。
- 不改 `parseHzRules` 的语义、默认值、校验范围或错误文案；不做 S2+ 引擎逻辑。
- 不新增配置键、不新增 nav / 页签（`admin/index.html` 不动）。
- 不修改 `admin-config-tabs-probe.mjs` 的结构计数（如运行发现断言受影响再最小同步）。

## 3. 决策表

| # | 决策 | 结论 |
|---|---|---|
| D1 | 描述表与渲染器 | 新增纯字面量 `HZ_RULES_FORM`（四组 hz 字段 + `topNotes` + 完整默认对象，**全部逐值内联，禁止 spread/外部标识符**）与独立 `buildHzRulesEditor(body, ctx, key)`；顶层四川字段与三张番表**复用** `MAHJONG_RULES_FORM` 的 8 组描述（计分、命名番表、加法番表、可选番、换牌与流程、杠与转账、花猪与查叫、决策时长），不改 `MAHJONG_RULES_FORM`；HZ 渲染器为每个顶层字段追加「默认：<值>」说明，并用 `topNotes` 补齐 6 个原本无 note 的顶层字段（`exchangeThreeEnabled`/`lastFourForcedHu`/`claimWindowMs`/`exchangeWindowMs`/`lackWindowMs`/`fanBase`）的语义说明。HZ 渲染器参数名固定 `key`（不得用 `rulesKey`，避免触碰静态闸 `putConfigKey(rulesKey` 计数）。 |
| D2 | 分组与字段数 | 表单 DOM 共 12 个 `.mj-group`：4 个 hz 分组 + 8 个四川分组；hz 字段 15 个（bool 14 + enum 1），四川标量字段 20 个，共 35 个 `.mj-field`；三张番表共 34 个 `.mj-fan-row`。字段 path 统一为 `hz.*` / 顶层 path，`data-field` 直接输出该 path。**每个字段都有中文 label 与非空说明/默认值**（hz 字段来自 `HZ_RULES_FORM` note；顶层字段来自 `MAHJONG_RULES_FORM` note 或 `topNotes` + 自动默认值说明）。控件 id 必须无点号且跨变体唯一：`mj-` + `key` 去非字母数字下划线转 `-` + `-` + path 转 `-`（如 `mj-game-mahjong-xzdd_hz-rules-fanCap`），避免搜索态同时渲染两张 HZ 卡片时重复 id / label 误指向。 |
| D3 | 默认值与缺失字段 | `HZ_RULES_FORM.defaults` 保存与 `DEFAULT_CHENGDU_HZ_RULES` 等价的完整字面量（protocol 门禁逐字段/逐表锁定非 undefined，且 `preset='chengdu_hz'`、`rulesVersion=1`）。**标量字段（顶层 + `hz.*`）**：快照值为严格合法类型（bool 必须 typeof boolean；int 必须是范围内整数；enum 必须按选项值类型严格等于某个选项值，`fanBase` 等 `valueType:'number'` 读值转 Number）则显示快照值，否则回落默认并保存补齐。**番表**沿用四川 D9 语义并明确坏值：快照表非 plain object（null/数组/字符串）⇒ 整表按缺键：显示空输入（placeholder「未设置」）、保存输出该表为空对象 `{}`；表内逐键值为非有限 number（null/string/对象等）⇒ 该键按缺键处理（空占位、保存省略）；值为 number（含浮点/越界）⇒ 显示原值，保存时非整数/越界报错拦截；已有键清空 ⇒ 写 0；空输入**不是错误**。 |
| D4 | 未知/未展示字段 | 保存默认原样保留：顶层未知键、三张番表未知键、`hz` 未知组/未知嵌套键；未知字段列表提示条 + 「移除这些未知字段并保存」自救按钮（与四川/TDH 一致）。移除按钮流程：`removeUnknown=true` 后 `readValue()` 抛错或 PUT 返回非 200 时必须复位 `removeUnknown=false`（防下一次普通保存静默丢未知字段）。`hz` 根不计入顶层未知键；`hz` 本身或某已知组非 plain object（含数组/字符串/null）按缺省处理，显示提示条说明保存将替换为完整对象，不产生 `fanTable.0` 类伪未知键。 |
| D5 | 固定预设与版本 | 保存固定 `preset='chengdu_hz'`（快照 preset 不同则显示警告条，保存写规范值）；`rulesVersion` 合法（1..1e9 整数）则保留快照值，否则回落 1；预设条显示计算后的 `rulesVersion`；重置按钮 PUT `{preset:'chengdu_hz', rulesVersion}` 由服务端补默认。绝不调用写回 `preset='chengdu'` 的四川渲染器。 |
| D6 | 依赖提示/禁用 | `HZ_RULES_FORM` 字段带 `requires`（完整 path，含 `hz.` 前缀，与协议 `HZ_RULE_DEPENDENCIES` 的 hz 相对路径去前缀后一致，顺序同协议）：`discardHuable` 需 `['hz.hongzhong.discardable','hz.wildcard.asWinningTile']`；`discardMeldable` 需 `['hz.hongzhong.meldable','hz.hongzhong.discardable']`。前置未满足时：未勾选项 `disabled=true` 并提示缺失前置；checkbox change 处理器加 `if (input.disabled) { input.checked = false; return; }` 防御（jsdom 手动 dispatch 也不能翻转），探针用 `input.click()` + `checked===false` 验证；已勾选项保持 `disabled=false`（允许取消勾选或打开前置），显示“当前组合非法”提示。任一改动后实时刷新依赖状态，依赖修复后旧错误/非法提示必须清除。 |
| D7 | 前端预校验 | 保存前 `readValue()` 按协议同序校验依赖（`discardMeldable` 先查 `meldable` 再查 `discardable`，`discardHuable` 先查 `discardable` 先于 `asWinningTile`），非法组合在对应字段行内红字 + 卡片状态行报错且不发 PUT；服务端 `parseHzRules` 保持严格拒绝兜底。数值/番表越界、空值同样行内拦截（番表空值按 D3 处理，不报错）。`refreshWarnings()` 读取 `minFanToHu`/`fanCap` 必须 try/catch（数字框清空时不抛错）。 |
| D8 | 协议依赖真源 | `packages/protocol/src/mahjong/hz-rules.ts` 导出唯一名称 `HZ_RULE_DEPENDENCIES`（hz 相对路径 + requires，顺序同解析器检查顺序）；`parseHzRules` 现有校验行为/文案不变，新增由常量生成的真值表测试（涉及 5 个 bool 的 32 组合：`解析器拒绝 ⇔ 任一依赖被违背`）锁定一致性；门禁测试锁定 `HZ_RULES_FORM.requires` 与常量一致且每个 requires 目标存在且为 bool 字段。 |
| D9 | 探针与静态闸 | 重写 `admin-hz-rules-form-probe.mjs`：PUT 桩导入 `parseMahjongRules` + `assertMahjongRulesVariant`（CJS 兜底；按 PUT key 推导 variant；两者任一抛错返回 400）校验并归一化落库，失败断言快照/版本未变；主夹具含**非默认合法值**，初始渲染、未修改保存完整 deepStrictEqual、重置回默认并显示版本。覆盖两变体渲染/保存/重置、依赖禁用与非法拦截、数值/番表越界（逐次单独触发首错）、默认快照可直接保存、番表空/缺键/逐键坏值、未知字段保留与移除（含失败复位）、缺字段/坏形状/非法标量补齐、preset 不符规范化、搜索态双卡 id/label 唯一、跨变体不串写。`verify-admin-static.mjs` 与 Task 3 同步更新（删旧 JSON 断言、新增表单/分派/notes/`HZ_PRESET_LABEL`/`MAHJONG_PRESET_LABELS` 仅 chengdu/sbr 断言）。 |
| D10 | 文档 | `docs/games/mahjong.md` §8 更新后台编辑说明：四川/推倒胡/红中为分组表单，仅 `sx` 仍 JSON 原值；红中保存固定 `preset='chengdu_hz'`、重置固定按 `chengdu_hz` 预设（与四川可选 chengdu/sbr 不同）；依赖校验说明。`doc-sync.test.ts` 用 `game.mahjong.<v>.rules` / `game.levels.mahjong.<v>` 形态写锚点，补断言旧「红中两变体规则以 JSON 原值编辑」表述消失。 |
| D11 | 警告与 SBR 提示 | HZ 使用自己的警告文案（不复用会提示「选择 SBR 预设」的四川文案：加法番表全 0 时引导填写加法番表或改用命名番表）；`huazhuMode` 行追加 HZ 专属说明「金币场启用 burn48 还需对应 `game.mahjong.<v>.sbrGoldEnabled`=开」，重置确认文案同步；HZ 分组提示当前阶段配置仅落库、引擎行为随对应切片生效。 |

## 4. 实现设计

### 4.1 `HZ_RULES_FORM`（admin/app.js 纯字面量）

```js
const HZ_PRESET_LABEL = '成都红中麻将';

const HZ_RULES_FORM = {
  defaults: {
    preset: 'chengdu_hz', rulesVersion: 1,
    // 顶层四川全部标量 + fanTable(17)/additiveFanTable({})/optionalFans(8×0)
    hz: { hongzhong, wildcard, fan, other },
  },
  groups: [
    { id: 'hzHongzhong', title: '红中相关', note: '当前阶段配置仅落库…', fields: [ 5 bool ] },
    { id: 'hzWildcard', title: '癞子相关', fields: [ 4 bool ] },
    { id: 'hzFan', title: '番型相关', fields: [ 4 bool + goldenWaitMode enum ] },
    { id: 'hzOther', title: '其余规则', fields: [ tingIncludesRedDragon ], note: '后方复用四川顶层分组…' },
  ],
};
```

- 每个字段：`path`、中文 `label`、`type`（`bool`/`enum`）、`options`、`note`（含默认值措辞：bool 用「默认开/默认关」，enum 用「默认 <值>」，并含语义）、必要时 `requires`（完整 path 数组，顺序同协议）。
- `topNotes`：键为顶层字段 path，覆盖 `exchangeThreeEnabled`/`lastFourForcedHu`/`claimWindowMs`/`exchangeWindowMs`/`lackWindowMs`/`fanBase` 的语义说明；渲染器拼接原有 `MAHJONG_RULES_FORM` note（如有）并追加自动「默认：<JSON 值>」说明。
- 文案取自 `CONFIG_NOTES`、`hz-rules.ts` 注释与 v4 spec §4.2 真值表；**`HZ_RULES_FORM` 块内字符串与注释内容不出现花括号**（对象字面量本身除外，满足 `balancedBlock` 静态闸），不出现正则字面量（满足 `extractJsLiteral`）；`defaults` 所有值逐项内联（无 spread、无外部标识符）。
- `defaults` 与协议默认等价由新门禁测试逐字段/逐表锁定。

### 4.2 `buildHzRulesEditor(body, ctx, key)`

- **上下文**：`ctx.snap` 非 plain object 按 `{}`；`rulesVersion` 按 D5 计算；`isPlainObj`/`getPath`/`setPath`/控件 id 生成辅助（`idPrefix = 'mj-' + key.replace(/[^a-zA-Z0-9_]+/g, '-') + '-'`）。
- **预设条**：显示 `当前预设：${HZ_PRESET_LABEL}` 与 `rulesVersion ${rulesVersion}`；重置按钮「按预设重置全部规则」确认后 `putConfigKey(key, { preset: 'chengdu_hz', rulesVersion })`，成功 `await loadAll()`。
- **提示条**：缺字段信息条（按默认补齐提示）、未知字段警告条（列名 + 移除并保存按钮）、`preset !== 'chengdu_hz'` 警告条、`hz`/已知组坏形状提示条（保存将替换为完整 `hz` 对象）。
- **字段渲染**：
  - 先生成 4 个 hz 分组（按 `HZ_RULES_FORM.groups`），再生成 `MAHJONG_RULES_FORM.groups` 的 8 个四川分组（标量组与番表 `details` 组）。
  - 标量控件：bool 用现有 `.switch`；enum 用 `.mj-select`（`valueType:'number'` 读取时 `Number(input.value)`，初始值按数字选项严格匹配，非法/类型不符回落默认）；每个字段含 label、`<code>` path、`.mj-note`（顶层字段拼接 `MAHJONG_RULES_FORM` note / `topNotes` / 自动「默认：<值>」，保证每个字段都有说明+默认值）、动态 `.mj-dep-hint`（仅 `requires` 字段）、`.mj-field-err`。`huazhuMode` 行额外追加 sbrGold 提示（`sbrGoldKey = key.replace(/\.rules$/, '.sbrGoldEnabled')`）。
  - 番表沿用四川渲染：`fanLabels` / `fanNotes`（desc/example/playerCaveat/adminOnly/wired 徽标），列数由 `MAHJONG_RULES_FORM.tables` 决定；表级/逐键坏值按 D3；已有键清空写 0；缺键空输入 placeholder「未设置」且保存省略；越界/非整数报错。
- **依赖刷新** `refreshDeps()`：
  - 对带 `requires` 的字段读取前置 bool 值，按 requires 顺序列出缺失前置 label。
  - 未满足且未勾选：`disabled=true`、行加 `mj-dep-blocked`、提示“需同时开启：…（未开启前本项不可选）”。
  - 未满足且已勾选：保持 `disabled=false`、行加 `mj-dep-invalid`、提示“当前组合非法：…未开启；保存会被拦截”。
  - 满足：清空禁用与提示。
  - checkbox change 处理器首行 `if (input.disabled) { input.checked = false; return; }`；任一控件变化：清依赖错误、`ctx.dirty()`、`ctx.state('', '')`、`refreshDeps()`、`refreshWarnings()`。
- **警告** `refreshWarnings()`（HZ 专属文案）：加法计分且加法番表全 0/未设置 → 提示填写加法番表或改用命名番表（不提 SBR 预设）；命名计分且命名番表全 0 → 提示补齐番值；`minFanToHu > fanCap` 比较用 try/catch 包裹（输入未填完时不抛错）→ 提示永远无法胡牌。
- **读取与保存** `readValue()`：
  1. 顶层未知键（`!removeUnknown` 时保留）。
  2. `preset='chengdu_hz'`、`rulesVersion`。
  3. 遍历字段 refs：`hz.*` 写入 `hzOut` 对应组，顶层写 `out[path]`；int 校验失败即 `fieldErr` 抛错。
  4. 番表：未知键保留（仅 plain object 表）；每行空值按 D3 处理；越界/非整数校验；空输入不报错；输出恒为对象（缺键表输出 `{}`）。
  5. `hz` 未知组/未知嵌套键按 `!removeUnknown` 保留；四个已知组始终为对象。
  6. 依赖预校验（D7）：失败在对应字段 `.mj-field-err` 写原因并抛错（saveRow 写卡片状态行，不发 PUT）。
- **移除未知字段按钮**：`removeUnknown=true` → `readValue()`；抛错或 PUT 非 ok 时复位 `removeUnknown=false`；成功 `await loadAll()`。
- **绑定**：`ctx.bind(readValue, paint)`；`paint()` 清空 body/refs，重建预设条/提示条/分组/警告，再 `refreshDeps()`/`refreshWarnings()`。还原按钮调用 `paint()`。

### 4.3 协议补充导出

```ts
export interface HzRuleDependency {
  readonly path: string;      // hz 相对路径，如 'hongzhong.discardHuable'
  readonly requires: readonly string[]; // 顺序同 parseHzRules 检查顺序
}
export const HZ_RULE_DEPENDENCIES: readonly HzRuleDependency[] = [
  { path: 'hongzhong.discardMeldable', requires: ['hongzhong.meldable', 'hongzhong.discardable'] },
  { path: 'hongzhong.discardHuable', requires: ['hongzhong.discardable', 'wildcard.asWinningTile'] },
];
```

- `parseHzRules` 保持现有逐条校验与错误文案不变（行为零变化）。
- 新增协议测试：以常量生成真值表，遍历 `discardable/meldable/discardHuable/discardMeldable/asWinningTile` 全部 32 组合，断言 `parseHzRules` 拒绝当且仅当任一依赖被违背；额外断言 requires 顺序与解析器首错顺序一致（可通过构造双违背场景检查错误消息次序）。

### 4.4 门禁测试 `admin-hz-rules-form.gate.test.ts`

- 从 `admin/app.js` 提取 `HZ_RULES_FORM`（提取失败/为空直接红）。
- 断言：
  1. 四组标题/id/顺序为 红中相关 / 癞子相关 / 番型相关 / 其余规则；字段 path 无重复。
  2. hz 字段 path 集合（去掉 `hz.` 前缀）恰好等于 `DEFAULT_HZ_RULES` 的全部叶路径；bool 字段集合 = 布尔叶；enum 仅 `fan.goldenWaitMode`，options 值集 = `off/natural/effective`。
  3. 每个字段 label 非空且含中文、note 非空且含默认值措辞（bool：默认开/默认关与 `defaults` 一致；enum：`默认 <值>` 与 `defaults` 一致）。
  4. `HZ_RULES_FORM.defaults`：
     - `defaults.preset === 'chengdu_hz'`、`defaults.rulesVersion === 1`；
     - 逐字段 `getPath(defaults, path) !== undefined` 且类型/值与协议默认一致（防解析器合并默认造成漏字段假绿）；
     - `defaults.fanTable` 覆盖 17 键且逐值等于 `DEFAULT_CHENGDU_RULES.fanTable`；`defaults.optionalFans` 覆盖 8 键全 0；`defaults.additiveFanTable` 恰为 `{}`；
     - `defaults.hz` 等于 `DEFAULT_HZ_RULES`；
     - 整对象经真 `parseMahjongRules` 往返等于 `DEFAULT_CHENGDU_HZ_RULES`。
  5. 带 `requires` 的字段与 `HZ_RULE_DEPENDENCIES` 逐项相等（去 `hz.` 前缀、按 path 排序比较；requires 内部顺序保持与协议首错顺序一致）；每个 requires 元素带 `hz.` 前缀且目标存在于 `HZ_RULES_FORM` 的 bool 字段中；用真 `parseHzRules` 验证依赖正反例。
  6. 每个 enum 选项被 `parseHzRules` 接受，非法值被拒。
  7. 复用前提：`MAHJONG_RULES_FORM` 的顶层标量路径集合 ⊆ `DEFAULT_CHENGDU_HZ_RULES` 的顶层标量键（与现有四川门禁互补），且 `HZ_RULES_FORM.defaults` 覆盖这些路径；顶层 20 字段每个都有说明来源（`MAHJONG_RULES_FORM` field.note 或 `HZ_RULES_FORM.topNotes[path]` 非空），`topNotes` 键集恰为缺 note 的顶层字段集合。

### 4.5 行为探针 `scripts/admin-hz-rules-form-probe.mjs`

- 从 `packages/protocol/dist/index.js` 导入真 `parseMahjongRules` / `assertMahjongRulesVariant`（脚本前置 protocol build）；PUT 桩按 key 推导 variant，解析 + variant 断言，失败返回 400 且不改快照/版本；成功归一化写回并版本 +1。
- 两变体（`xzdd_hz` / `xlch_hz`）矩阵，场景：
  1. **渲染 + 保存（含非默认合法夹具）**：夹具含 `rulesVersion:2`、`fanCap:5`、`claimWindowMs:6000`、`hz.hongzhong.exchangeable:true`、`hz.fan.goldenWaitMode:'effective'`、`hz.other.tingIncludesRedDragon:false`、`fanTable.pingHu:2`、`optionalFans.tianHu:1` 等非默认合法值；无 textarea.json-box；12 `.mj-group`、35 `.mj-field`、34 `.mj-fan-row`；每个 `.mj-field` 有非空 label 与 `.mj-note`（含默认/说明）；控件 id 无点号且卡内唯一；初始值反映非默认夹具；未修改直接保存成功且 body 与归一化夹具完整 deepStrictEqual；另用默认夹具验证默认快照可直接保存、additiveFanTable 9 行空占位「未设置」；修改 hz bool、goldenWaitMode、顶层标量、番表后保存：PUT 命中本变体键、真解析+变体断言通过、`preset='chengdu_hz'`、`rulesVersion` 保留、hz 完整、body 完整 deepStrictEqual、另一变体快照/版本不动。
  2. **重置**：按钮 PUT `{preset:'chengdu_hz', rulesVersion:2}`，真解析通过，等待 `.struct-ver` 确认重渲染回默认值（含 `rulesVersion 2`）；confirm 文本按变体包含对应 `game.mahjong.<v>.sbrGoldEnabled`；另一变体快照/版本不动；重置后默认快照保存成功。
  3. **依赖禁用 + 非法组合拦截**：初始 `discardMeldable` 因 `meldable=false` `disabled===true`，`input.click()` 后仍 `checked===false`（含手 dispatch change 防御）；开启 `meldable` 后 `disabled===false`；`discardMeldable=true` 后关 `discardable` → 显示非法提示、保存不发 PUT、行内报错；修复依赖（重新勾选或取消勾选）后旧错误/非法提示消失且保存通过；`discardHuable` 对照 `asWinningTile=false`；非法快照（`discardHuable=true,discardable=false`）能渲染、显示非法、保存被拦截。
  4. **数值/番表非法值拦截**：`fanCap=9` 单独保存 → 不发 PUT + 行内红字；恢复后番表 `pingHu=21` 单独保存 → 不发 PUT + 行内红字（逐次单错）；清空 `minFanToHu` 不抛异常；番表空输入不报错（已有键清空写 0、缺键省略、坏类型键省略）。
  5. **未知字段**：顶层、番表、`hz` 未知组/嵌套键提示条列出；保存 body 原样保留（真解析拒绝返回 400，断言快照/版本未变）；点「移除这些未知字段并保存」在 `readValue` 抛错（先设非法数值）或桩返回 500 时复位 `removeUnknown`，随后修复/正常保存仍保留未知键；成功移除后真解析通过且未知键清除、其余值保留、另一变体不动。
  6. **缺字段/坏形状/非法标量**：部分 `hz`/顶层缺失或坏形状（数组/null/字符串）按 D3 默认展示并补齐保存；`hz` 非对象/已知组数组可渲染、提示条不把 `hz` 根或 `.0` 列作未知键；非法标量（hz bool 字符串、goldenWaitMode 非法、fanBase=2、claimWindowMs=999、scoringPolicy 非法）显示默认（`fanBase` 显示 1，保存 body `fanBase===1`）且保存被真解析接受；番表缺键/数组/坏形状输出表对象（不产生伪未知键）且省略缺键。
  7. **preset/rulesVersion/警告**：快照 `preset!=='chengdu_hz'` 显示警告条、保存写 `chengdu_hz`；非法 `rulesVersion` 回落 1 且预设条显示 1；切换 `scoringPolicy=additive` 后 `.mj-warn` 不含「SBR 预设」（仅检查 `.mj-warn` 范围）；`huazhuMode` 行含 sbrGold 键提示。
  8. **搜索态双卡 id/label 唯一**：搜索 `chengdu_hz` 使 `xzdd_hz` / `xlch_hz` 两张规则卡同屏；全文档 `[id]` 无重复且无点号；两张卡同名字段 id 不同；所有 `.mj-label[for]` 能解析到同卡内控件。
- 断言零运行时异常、零未处理 rejection；保留红中档位表卡按结构化键渲染的回归断言。

### 4.6 静态闸 / 文档 / 包脚本 / 台账

- `scripts/verify-admin-static.mjs`（与 Task 3 渲染器改动同一提交，保证每个 commit 后 `verify:admin` 绿）：
  - 删除旧 `buildHzRulesJsonEditor` 断言，增加 `!app.includes('function buildHzRulesJsonEditor')`；保留 levels 分支断言；
  - 断言 `HZ_RULES_FORM` 块含四组标题、`requires:`、`topNotes:`、末尾字段 `goldenWaitMode` 与 `tingIncludesRedDragon`（防截断假绿）；
  - 断言 `buildHzRulesEditor(body, ctx, key)` 存在（参数名 `key`）且 `buildStructCard` 分派调用它；`putConfigKey(rulesKey` 计数仍为 3；
  - 断言两条 hz rules `CONFIG_NOTES` 切片含“分组表单”且不含“JSON 原值编辑”；
  - 断言 `HZ_PRESET_LABEL` 存在；`MAHJONG_PRESET_LABELS` 块恰含 `chengdu`/`sbr` 且不含 `chengdu_hz`（四川重置下拉不被污染）。
- `package.json`：`verify:admin-hz-rules` 改为 `npm -C packages/protocol run build && node scripts/admin-hz-rules-form-probe.mjs`。
- `docs/games/mahjong.md` §8「后台编辑」更新为：四川/推倒胡/红中为分组表单，仅 `sx` 仍 JSON 原值；红中固定 `preset='chengdu_hz'` 保存与重置（重置无预设下拉）；依赖校验说明。使用 `<v>` 占位形态避免 doc-sync 旧键/具体档位键禁令；`doc-sync.test.ts` 增加锚点并断言旧 JSON 表述消失。
- `docs/superpowers/plans/deviation-ledger.md` 追加本片取代 S1 临时 JSON 编辑器的登记。

## 5. 错误处理与边界

| 场景 | 处理 |
|---|---|
| 快照缺字段/坏形状 | 标量按 `HZ_RULES_FORM.defaults` 严格回落；番表缺键/坏形状按空显示并省略（D3）；不崩溃。 |
| 快照 `preset` 非 `chengdu_hz` | 警告条提示；保存写规范 `preset='chengdu_hz'`（不写回 `chengdu`）。 |
| 非法 `rulesVersion` | 回落默认 1；合法整数原样保留，重置沿用；预设条显示计算值。 |
| 依赖非法（前端） | 未勾选禁用；已勾选/非法快照显示提示；保存行内字段红字 + 状态行，不发 PUT。 |
| 依赖非法（服务端） | `parseHzRules` 严格拒绝（既有行为，测试锁定；32 组合真值表）。 |
| 未知字段 | 默认保存原样保留；服务端拒绝时用户可用显式按钮移除；移除失败（抛错/非 200）复位 `removeUnknown`，不改快照/版本。 |
| 番表空/缺键/坏值/越界 | 空输入不报错；表非 plain object 视为空表并输出 `{}`；逐键坏类型按缺键省略；缺键省略、已有键清空写 0（D9）；越界/非整数行内报错不发 PUT。 |
| 两变体隔离 | 编辑器按 `key` 参数化，所有 PUT 只写当前 `key`；控件 id 含 key 派生前缀不冲突。 |
| 坏 `hz` 根/组 | 按缺省处理并提示；保存输出完整四组对象，不生成伪未知键。 |

## 6. 测试判据

- `npm -C packages/protocol test`：新 `admin-hz-rules-form.gate.test.ts` + `hz-rules.test.ts` 依赖导出/32 组合测试全绿。
- `npm -C packages/protocol run build` + `npm -C packages/shared test`：doc-sync 锚点绿。
- `npm run verify:admin`、`verify:admin-config-tabs`、`verify:admin-mahjong-rules`、`verify:admin-tdh-rules`、`verify:admin-hz-rules` 全绿。
- 静态闸提取 `HZ_RULES_FORM` / `MAHJONG_RULES_FORM` 非空，无假绿。

## 7. 风险

1. **重复默认值漂移**：`HZ_RULES_FORM.defaults` 复制四川默认；由门禁逐字段/逐表断言与真解析往返锁死。
2. **复用四川描述表分叉**：门禁断言四川表单覆盖 `DEFAULT_CHENGDU_HZ_RULES` 顶层标量路径与番表。
3. **静态闸 `balancedBlock` 不感知字符串/注释内花括号**：表单字面量与注释禁止花括号。
4. **依赖禁用导致死操作**：已勾选项不 disabled；未勾选项禁用且有提示；非法快照可取消或改前置。
5. **控件 id 冲突**：key 派生前缀避免搜索态多卡重复 id。
6. **协议构建顺序**：探针与下游读 `protocol/dist`，验证前先 build protocol；`verify:admin-hz-rules` 脚本前置 build。

## 8. 涉及文件

- `admin/app.js`、`admin/style.css`
- `packages/protocol/src/mahjong/hz-rules.ts`、`hz-rules.test.ts`
- `packages/protocol/src/mahjong/admin-hz-rules-form.gate.test.ts`（新）
- `scripts/admin-hz-rules-form-probe.mjs`、`scripts/verify-admin-static.mjs`
- `package.json`
- `docs/games/mahjong.md`、`packages/shared/src/mahjong/doc-sync.test.ts`
- `docs/superpowers/plans/deviation-ledger.md`
- 本 spec、对应 plan

## 9. 审查记录

### 9.1 设计对抗审查（独立 reviewer，2026-12-20）

结论：方案可行，但初版 spec 有 1 阻断 + 8 高 + 6 低频问题，全部按如下处置后进入计划：

| 级别 | 发现 | 处置 |
|---|---|---|
| 阻断 | B1 番表空输入/坏形状语义自相矛盾：D3 说空值省略/已有清空写 0，探针场景 4 又说空输入报错；默认 additiveFanTable={} 会导致默认快照无法保存 | D3 统一：缺键/坏形状⇒空占位、保存省略；已有键清空⇒写 0；空输入不报错；仅越界/非整数报错。探针场景 4 改为越界拦截，并新增默认快照可直接保存、缺键省略/已有清空写 0/坏形状回落空断言。 |
| 高 | H2 `MAHJONG_PRESET_LABELS` 加 `chengdu_hz` 会污染四川重置下拉成死按钮 | 改用独立 `HZ_PRESET_LABEL`；静态闸锁定 `MAHJONG_PRESET_LABELS` 仍仅 chengdu/sbr。 |
| 高 | H3 门禁默认值往返会被解析器合并默认掩盖漏字段 | 门禁逐字段/逐表断言 defaults 非 undefined 且等于协议默认，additiveFanTable 显式 `{}`；note 默认措辞与 defaults 一致性断言。 |
| 高 | H4 标量合法性回落未定义 | D3 明确严格类型/范围匹配，否则回落 defaults；探针场景 6 增加非法标量快照用例。 |
| 高 | H5 依赖常量命名不一致/顺序/非真源 | 统一 `HZ_RULE_DEPENDENCIES`；路径为 hz 相对路径，requires 顺序同解析器检查顺序；新增 32 组合真值表测试锁定；门禁断言 requires 目标存在且为 bool。 |
| 高 | H6 控件 id 冲突与 label 误指向 | id 使用 key 派生无点前缀且跨变体唯一；探针断言 id 无点/唯一。 |
| 高 | H7 复用四川警告文案提示不存在的 SBR 预设；漏 burn48 与 sbrGoldEnabled 关系 | D11：HZ 专属警告文案（不提 SBR 预设）；`huazhuMode` 行追加 sbrGold 键提示；重置确认同步；探针断言。 |
| 高 | H8 文档误称 tdh 仍 JSON；doc-sync 禁用具体键形 | D10 修正为仅 sx JSON；红中固定 preset/重置语义写清；锚点用 `<v>` 形态并断言旧 JSON 表述消失。 |
| 高 | H9 探针 PUT 桩未走 variant 断言、主保存未严格等值、失败未验证未落库 | D9 桩同时调用 `assertMahjongRulesVariant`；失败断言快照/版本未变；主保存 deepStrictEqual；重置/移除未知做 sibling 负对照并等待版本重渲染。 |
| 低 | L10 hz 非 plain object/数组伪未知键 | D4 用 `isPlainObj` 且 `hz` 根不计顶层未知；坏形状提示且保存替换。 |
| 低 | L11 静态闸 balancedBlock 不跳字符串/注释；块截断假绿 | 字面量及注释禁花括号；静态断言末尾字段与旧 JSON 编辑器已删除。 |
| 低 | L12 HZ 参数名若用 rulesKey 会误伤静态计数 | D1 固定参数名 `key`，静态闸保持 `putConfigKey(rulesKey`=3。 |
| 低 | L13 S1 计划/台账仍写 JSON 编辑器 | D10 已登记偏差台账取代关系。 |
| 低 | L14 字段语义涉及未实现引擎切片 | D11 分组提示当前阶段配置仅落库、行为随对应切片生效。 |
| 低 | L15 预设条 rulesVersion/disabled 断言 | D5 显示计算值；探针断言 `disabled` 属性与点击无效。 |

### 9.2 计划对抗审查（独立 reviewer，2026-12-20）

结论：计划可执行性需修订后开工；阻断 1 + 高 9 + 低 5 已全部并入 plan 与 spec：

| 级别 | 发现 | 处置 |
|---|---|---|
| 阻断 | P-B1 纯字面量约束表述错误且 defaults 写了非字面量简写 | §4.1/plan 改为「字符串与注释不含花括号/正则」；Task 2 明确全部 defaults 逐值内联（无 spread/外部标识符）。 |
| 高 | P-H2 Task 3 删除 JSON 编辑器会让 `verify:admin` 在 Task 3 后红 | 静态闸 HZ 断言并入 Task 3 同一提交；保留 levels 断言；Task 4 仅文档/台账/最终验证。 |
| 高 | P-H3 顶层 20 字段缺说明/默认值且门禁盲区 | 新增 `HZ_RULES_FORM.topNotes` 补齐 6 个缺 note 字段 + 渲染器为所有顶层字段追加「默认：<值>」；门禁覆盖 35 字段说明来源与 defaults；探针断言每个 `.mj-field` 有 label/note。 |
| 高 | P-H4 探针缺少非默认夹具，可能静默重置已有配置 | 主夹具含多组非默认合法值；未修改保存完整 deepStrictEqual；重置回默认且保留版本 2。 |
| 高 | P-H5 jsdom dispatchEvent 可翻转 disabled checkbox | change 处理器加 disabled 防御；探针用 `input.click()` + checked 断言 + 手 dispatch 防御断言。 |
| 高 | P-H6 `removeUnknown` 失败复位未进实现/用例 | D4/§4.2/探针场景 5 明确抛错与非 200 都复位并加负例。 |
| 高 | P-H7 搜索态双卡 id/label 唯一未实测 | 新增探针场景 8（搜索 `chengdu_hz` 双卡同屏查全表 id 唯一无点、label 同卡指向）。 |
| 高 | P-H8 `fanBase` 数值转换与弱断言 | D3/§4.2 明确 `valueType:'number'`；探针场景 6 断言显示默认 1 且 body `fanBase===1`。 |
| 高 | P-H9 `refreshWarnings` 缺 try/catch 守卫 | D7/§4.2 明确 try/catch；探针清空 `minFanToHu` 不抛错。 |
| 高 | P-H10 番表逐键坏值/表输出形状/数组伪未知键未明确 | D3/D4/§5 明确逐键坏类型按缺键、输出恒表对象、仅 plain object 检测未知；探针场景 6 数组/坏形状负断言。 |
| 高 | P-H11 场景 4 同时设两个非法值只报首错会假红 | 拆为两次独立保存（fanCap 越界、pingHu 越界各一次）。 |
| 低 | P-L12 spec/plan 未入库 | Task 4 显式纳入 spec/plan。 |
| 低 | P-L13 偏差台账并无 S1 条目前提不实 | 改为新登记本片并记录取代 S1 Task10 临时 JSON 编辑器。 |
| 低 | P-L14 文档旧句子对 HZ 矛盾 | 文档按四川/推倒胡/红中/山西分别改写；doc-sync 断言旧表述已改写而非仅消失一句。 |
| 低 | P-L15 探针细节遗漏（warn 作用域、confirm、依赖修复清除、hz 根不列未知、levels 回归等） | 分别并入探针场景 1/2/3/5/6/8 与回归断言。 |
| 低 | P-L16 门禁/验证细节 | Task 1 首错顺序改强制消息断言；Task 2 校验 `!== undefined`/preset/rulesVersion/requires 前缀与 bool 目标；notes 文案禁不平衡花括号；验证补 protocol/shared lint+build；部署走正式 `deploy-dev.sh`。 |

### 9.3 代码审查（独立 reviewer，2026-12-20）

结论：通过（Critical 无 / Important 无）；Minor 已顺手修复并补测：

| 级别 | 发现 | 处置 |
|---|---|---|
| Minor | 探针未知字段正则无法检出 `hz` 根被列作顶层未知键 | 改为解析提示条名单精确 `deepStrictEqual`（`zzzTop`/`fanTable.futureFan`/`hz.futureGroup`/`hz.hongzhong.futureBool`），坏形状循环补 `!names.includes('hz')` 与 `['hz.futureGroup']`/`[]` 精确断言。 |
| Minor | 未知/500 失败场景未断言自身快照/版本未变 | 补 `ownBefore` 快照/版本断言（400 与 500 两处）。 |
| Minor | 探针覆盖小缺口：还原按钮、`fanBase=0`、搜索态「全文档」id、分组顺序 | 主夹具加 `fanBase:0` 与初值/保存断言；主场景新增依赖非法后「还原」恢复快照/清错/清 dirty 并保存等于快照；搜索态改为全文档 `[id]` 唯一无点；补 HZ 四组顺序与复用四川 8 组顺序断言。 |
| Minor | `docs/games/mahjong.md` 漏写缺字段补齐/未知字段移除语义 | 文档与 `doc-sync.test.ts` 补锚点。 |
| 核对 | 协议依赖真源/解析顺序、D3 番表语义、标量回落、preset/rulesVersion/hz/未知保留、removeUnknown 复位、id 唯一、未触碰 AGENTS.md | 复核无问题。 |
