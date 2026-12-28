# 红中麻将后台规则分组表单实现计划（方案 A）

> 日期：2026-12-20 ｜ spec：`docs/superpowers/specs/2026-12-20-admin-hz-rules-form-design.md`（v2，含设计/计划审查记录）
> 基线：dev @ `d665e3a`（不提交工作区既有 `AGENTS.md` 改动）

## Global Constraints

- 只做方案 A（分组表单），不做 JSON 折叠区；不改 `xzdd`/`xlch`/`tdh`/`sx` 表单行为与描述表；不改 `MAHJONG_RULES_FORM`、`MAHJONG_PRESET_LABELS`。
- `HZ_RULES_FORM` / `HZ_PRESET_LABEL` 为纯字面量：`HZ_RULES_FORM` 内字符串与注释内容不含 `{`/`}`、无正则字面量；`defaults` 全部逐值内联（无 spread/外部标识符/简写占位），可被 `extractJsLiteral` 直接求值。
- HZ 渲染器签名 `buildHzRulesEditor(body, ctx, key)`，所有 PUT 用 `putConfigKey(key, ...)`；不触碰 `putConfigKey(rulesKey` 计数（=3）。
- `preset` 固定 `'chengdu_hz'`；合法 `rulesVersion` 保留、否则 1；保存默认保留顶层/番表/`hz` 未知与未展示字段；重置 PUT `{preset:'chengdu_hz', rulesVersion}`；`removeUnknown` 失败必须复位。
- 番表语义统一为 D3：表非 plain object⇒视为空表输出 `{}`；逐键坏类型⇒按缺键省略；缺键⇒空占位省略；已有键清空⇒0；空输入不报错；越界/非整数才拦截。
- 依赖禁用/提示：未勾选且前置不满足⇒disabled（change 处理器加 disabled 防御）；已勾选⇒保持可操作+非法提示；保存前按协议顺序预校验；修复后旧错误/提示清除。
- 构建纪律：改 `packages/protocol` 后先 `npm -C packages/protocol run build` 再跑依赖 dist 的测试/探针；改 shared 前 build protocol，改完 shared 后 build shared。
- TDD：每任务先写失败测试 → 跑红 → 最小实现 → 跑绿 → 提交；commit 末尾
  `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。
- 不触碰工作区已有 `AGENTS.md` 修改。

## Review Focus

- 每个 commit 后 `verify:admin` 均绿（Task 3 同时更新静态闸与渲染器；Task 2 只新增字面量不破坏旧断言）。
- 控件 id 无点号且跨两 HZ 变体唯一；搜索态双卡同屏 label 指向同卡。
- 默认 additiveFanTable 为空表时默认快照可保存；D9 清空/缺键/坏类型/数组行为正确。
- 依赖初始/切换/非法快照/修复四状态正确；disabled 真正阻止交互。
- 未知字段（顶层/番表/hz 未知组/嵌套）默认保留且可显式移除；失败不置 `removeUnknown` 残留。
- 探针 PUT 桩同时做 `parseMahjongRules` + `assertMahjongRulesVariant`；主夹具非默认合法值；主保存完整 deepStrictEqual。
- 顶层 20 字段说明/默认提示齐全；`fanBase` 数值转换；warning try/catch；静态闸末尾字段防截断。

---

### Task 1: 协议依赖真源导出 + 32 组合测试

**Files:**
- Modify: `packages/protocol/src/mahjong/hz-rules.ts`
- Test: `packages/protocol/src/mahjong/hz-rules.test.ts`

**Interfaces:**
```ts
export interface HzRuleDependency {
  readonly path: string;      // hz 相对路径
  readonly requires: readonly string[];
}
export const HZ_RULE_DEPENDENCIES: readonly HzRuleDependency[] = [
  { path: 'hongzhong.discardMeldable', requires: ['hongzhong.meldable', 'hongzhong.discardable'] },
  { path: 'hongzhong.discardHuable', requires: ['hongzhong.discardable', 'wildcard.asWinningTile'] },
];
```
- `parseHzRules` 逻辑与错误文案不变。

**测试：**
1. `HZ_RULE_DEPENDENCIES` 精确内容与 requires 顺序。
2. 32 组合真值表：遍历 `discardable/meldable/discardHuable/discardMeldable/asWinningTile` 全部组合，`parseHzRules` 拒绝 ⇔ 任一依赖被违背（常量判定）。
3. 强制消息断言首错顺序：
   - `discardMeldable=true, meldable=false, discardable=false` + 其它冲突 → 首错 `/discardMeldable=true 要求 meldable=true/`；
   - `discardMeldable=true, meldable=true, discardable=false` + `discardHuable=true, asWinningTile=false` → 首错 `/discardMeldable=true 要求 discardable=true/`；
   - 仅 `discardHuable=true, discardable=false, asWinningTile=false` → 首错 `/discardHuable=true 要求 discardable=true/`。

**TDD 步骤：**
1. 写测试 → `npm -C packages/protocol test -- src/mahjong/hz-rules.test.ts` 红。
2. 实现导出 → 绿；`npm -C packages/protocol run lint`；`npm -C packages/protocol run build`。
3. Commit：`feat(protocol): 导出红中规则依赖真源并用真值表锁定`。

### Task 2: 门禁测试（红）→ `HZ_RULES_FORM` 字面量（绿）

**Files:**
- Create: `packages/protocol/src/mahjong/admin-hz-rules-form.gate.test.ts`
- Modify: `admin/app.js`（仅新增 `HZ_PRESET_LABEL`、`HZ_RULES_FORM` 纯字面量）

**门禁断言（spec §4.4）：**
1. 提取成功；4 组 title/id/顺序 `红中相关/癞子相关/番型相关/其余规则`；path 无重复。
2. 去 `hz.` 前缀后叶路径集合 = `DEFAULT_HZ_RULES` 叶路径；bool 集合 = 布尔叶；enum 仅 `fan.goldenWaitMode`，options 值集 `off/natural/effective`。
3. 字段 label 非空且含中文；note 非空且默认措辞与 defaults 一致（bool 默认开/默认关，enum `默认 <值>`）。
4. defaults：
   - `defaults.preset === 'chengdu_hz'`、`defaults.rulesVersion === 1`；
   - 逐字段 `getPath(defaults, path) !== undefined` 且等于协议默认；
   - `defaults.fanTable` 17 键逐值等于 `DEFAULT_CHENGDU_RULES.fanTable`；`defaults.optionalFans` 8×0；`defaults.additiveFanTable` 恰 `{}`；
   - `defaults.hz` 等于 `DEFAULT_HZ_RULES`；
   - 整对象 `parseMahjongRules` 往返 === `DEFAULT_CHENGDU_HZ_RULES`。
5. 带 `requires` 字段（去 `hz.` 前缀）与 `HZ_RULE_DEPENDENCIES` 逐项相等（按 path 排序比较，requires 内部顺序保持与协议首错顺序一致）；每个 requires 元素带 `hz.` 前缀且目标存在且为 bool 字段；用真 `parseHzRules` 验证依赖正反例。
6. enum 各选项被 `parseHzRules` 接受、非法值被拒。
7. 复用前提：`MAHJONG_RULES_FORM` 顶层标量路径 ⊆ `DEFAULT_CHENGDU_HZ_RULES` 标量键且 defaults 覆盖；顶层 20 字段每个都有说明来源（原 field.note 或 `HZ_RULES_FORM.topNotes[path]` 非空），`topNotes` 键集恰为缺 note 的 6 个顶层字段。

**`HZ_RULES_FORM` 内容（全部逐值内联）：**
- `HZ_PRESET_LABEL = '成都红中麻将'`。
- `defaults`: `{preset:'chengdu_hz', rulesVersion:1, scoringPolicy:'named', fanBase:1, fanCap:6, fanTable:{pingHu:1,…,ziMo:1 共17键}, additiveFanTable:{}, rootIncludesKong:false, selfDrawMode:'addBase', minFanToHu:0, exchangeThreeEnabled:true, exchangeDirection:'random', lastFourForcedHu:true, passHuMode:'sameTileOrHigherFan', directGangMode:'contract', gangTransfer:'toEachWinner', refundOnDraw:'nonReadyAll', huazhuMode:'payEach', huazhuPayees:'active', chajiaoEnabled:true, chajiaoAllSameState:'pay', optionalFans:{duanYaoJiu:0,…,diHu:0 共8键}, claimWindowMs:5000, exchangeWindowMs:15000, lackWindowMs:15000, hz:{hongzhong:{…},wildcard:{…},fan:{…},other:{…}}}`。
- `topNotes`: 覆盖 `exchangeThreeEnabled`、`lastFourForcedHu`、`claimWindowMs`、`exchangeWindowMs`、`lackWindowMs`、`fanBase` 的中文说明（字符串不含花括号；`claimWindowMs`/`exchangeWindowMs`/`lackWindowMs` 说明分别对应出牌响应/换三张/定缺窗口，例如 `'出牌响应窗口时长（毫秒）'` 等）。
- `groups`: 4 组 15 字段，内容按 spec §4.1（labels/notes/defaults/requires；字符串与注释禁花括号；组 1 note 含「当前阶段配置仅落库」）。

**TDD 步骤：**
1. 写 gate 测试 → `npm -C packages/protocol test -- admin-hz-rules-form.gate` 红（未找到 `const HZ_RULES_FORM =`）。
2. 加 `HZ_PRESET_LABEL` + `HZ_RULES_FORM` → 绿；`npm -C packages/protocol run lint`。
3. Commit：`feat(admin): 新增红中麻将规则表单描述表与预设标签`。

### Task 3: 探针/静态闸（红）→ 渲染器 / 样式 / 分派 / NOTES（绿）

**Files:**
- Modify: `admin/app.js`：`CONFIG_NOTES` 两条 hz rules、`buildStructCard` 分派、删除 `buildHzRulesJsonEditor`、新增 `buildHzRulesEditor(body, ctx, key)`。
- Modify: `admin/style.css`：`.mj-dep-hint`、`.mj-field.mj-dep-blocked .switch`、`.mj-field.mj-dep-invalid` 等最小样式。
- Rewrite: `scripts/admin-hz-rules-form-probe.mjs`
- Modify: `package.json`：`verify:admin-hz-rules` 前置 `npm -C packages/protocol run build`。
- Modify: `scripts/verify-admin-static.mjs`：**同一提交**更新 HZ 断言，保证 `verify:admin` 绿。

**静态闸（先改并确认红）：**
- 删除 1379-1384 旧 JSON 编辑器断言，增加 `!app.includes('function buildHzRulesJsonEditor')`；保留 levels 分支断言（1385-1386）。
- 断言 `HZ_RULES_FORM` 块含四组标题、`requires:`、`topNotes:`、末尾字段 `goldenWaitMode` 与 `tingIncludesRedDragon`（防截断）。
- 断言 `buildHzRulesEditor(body, ctx, key)` 存在；`buildStructCard` 分派调用 `buildHzRulesEditor(body, ctx, key)`；`putConfigKey(rulesKey` 计数仍 3。
- 两条 hz rules CONFIG_NOTES 切片含「分组表单」不含「JSON 原值编辑」。
- `HZ_PRESET_LABEL` 存在；`MAHJONG_PRESET_LABELS` 块仅含 `chengdu`/`sbr` 且不含 `chengdu_hz`。

**渲染器要点（spec §4.2）：**
- `isPlainObj/getPath/setPath/fieldErr` 局部辅助；`idPrefix = 'mj-' + key.replace(/[^a-zA-Z0-9_]+/g, '-') + '-'`；控件 id 无点且跨变体唯一。
- 4 hz 组 + 8 四川组（`MAHJONG_RULES_FORM.groups`）；每个 `.mj-field` 都有 label + `.mj-note`：hz 用 HZ note；顶层拼接原 note/topNotes + 自动 `默认：${JSON.stringify(defaultValue)}`。
- 标量严格回落：bool `typeof boolean`；int 范围内整数；enum 选项值严格匹配（`valueType:'number'` 读值转 Number，初始按数字选项匹配）。
- 番表 D3 语义；表/逐键坏值按 spec；已有清空写 0；空输入不报错。
- 预设条固定 `HZ_PRESET_LABEL` + 计算 rulesVersion；重置 PUT `{preset:'chengdu_hz', rulesVersion}`；确认文案提 burn48 需 `sbrGoldKey = key.replace(/\.rules$/, '.sbrGoldEnabled')`。
- 提示条：缺字段、未知字段（含移除按钮）、preset 不符、hz/组坏形状（保存替换完整对象）；`hz` 根不列未知；`removeUnknown` 抛错/非 ok 复位。
- 警告 HZ 专属文案（不提 SBR 预设）；`minFanToHu > fanCap` try/catch；`huazhuMode` 行追加 sbrGold 提示；hz 分组 note 提示配置仅落库。
- 依赖：`requires` 顺序同协议；`refreshDeps()` 未勾选禁用/已勾选可操作+非法提示；checkbox change 首行 disabled 防御（`input.checked=false; return;`）；`readValue()` 按协议顺序预校验并在字段行内报错；任一 change 清依赖错误后重算，修复后错误/非法提示清除。

**探针场景（两变体矩阵，spec §4.5）：**
- 开头 `const protoEntry = new URL('../packages/protocol/dist/index.js', import.meta.url);` 存在性检查后 `import(protoEntry.href)`；`parseMahjongRules`/`assertMahjongRulesVariant` 兼容 `mod.x ?? mod.default?.x`。
- PUT 桩按 key `game.mahjong.<v>.rules` 推导 variant；`parseMahjongRules(body.value)` + `assertMahjongRulesVariant(variant, parsed)` try/catch 任一失败返回 400 且不改快照/版本；成功写归一化结果、version+1。支持 `state.failNextPut = 500` 一次性失败注入。
- 夹具：非默认合法 `HZ_RULES`（`rulesVersion:2`、`fanCap:5`、`claimWindowMs:6000`、`hz.hongzhong.exchangeable:true`、`hz.fan.goldenWaitMode:'effective'`、`hz.other.tingIncludesRedDragon:false`、`fanTable.pingHu:2`、`optionalFans.tianHu:1` 等）经真 `parseMahjongRules` 归一化（或手工同形）；默认夹具 = `parseMahjongRules({preset:'chengdu_hz', rulesVersion:2})`。两变体键都放快照并记录版本，负对照检查 sibling 快照/版本不动。
- 场景 1 渲染+保存：无 textarea.json-box；12/35/34 计数；每个 `.mj-field` 有 label+note；id 无点且卡内唯一；初始值反映非默认夹具；未修改保存 body 与夹具完整 deepStrictEqual；默认夹具未修改保存成功且 additiveFanTable 9 行 placeholder「未设置」；修改 hz bool/goldenWaitMode/顶层标量/番表后保存：PUT 命中本变体键、真解析+变体断言通过、body 完整 deepStrictEqual、preset/rulesVersion/hz 保留、sibling 不动。
- 场景 2 重置：PUT 精确 `{preset:'chengdu_hz', rulesVersion:2}`、真解析通过、confirm 文本含对应变体 sbrGoldKey、waitVersion 重渲染默认值且显示 `rulesVersion 2`、sibling 版本不变；重置后默认快照保存成功。
- 场景 3 依赖：初始 discardMeldable disabled，`input.click()` 后 checked false；手动 dispatch change/click 后 checked 仍 false（防御）；开 meldable 后 disabled false；discardMeldable=true 后关 discardable → 非法提示、保存不发 PUT、行内报错；修复依赖后旧错误/提示消失且保存通过；discardHuable 对照 asWinningTile=false；非法快照（discardHuable=true,discardable=false）渲染/提示/保存拦截。
- 场景 4 越界：逐次单独设 fanCap=9 保存 → 无 PUT + 行内红字；恢复；pingHu=21 单独保存 → 无 PUT + 行内红字；恢复；清空 minFanToHu 不抛错；番表空输入/缺键/坏类型键不报错（已有清空写 0、缺键/坏类型省略）。
- 场景 5 未知：顶层、番表（plain object 内未知键）、hz 未知组/嵌套键提示列出；保存保留未知→真解析 400 断言快照/版本未变；先设非法数值点击移除按钮→`readValue` 抛错复位 removeUnknown，修复后普通保存仍保留未知；再测桩 500 失败复位；成功移除并保存通过，未知清除其余保留，sibling 不动。
- 场景 6 缺字段/坏形状/非法标量：部分 hz/顶层缺失或数组/null/字符串按 D3 默认展示保存；`hz` 非对象/已知组数组可渲染、提示条、无 `hz` 根或 `.0` 未知伪键；非法标量（hz bool 字符串、goldenWaitMode 非法、fanBase=2、claimWindowMs=999、scoringPolicy 非法）显示默认（fanBase=1）且保存 body fanBase===1、真解析接受；fanTable 数组/缺键输出表对象且无伪未知键。
- 场景 7 preset/警告：preset 非法警告并保存写 chengdu_hz；非法 rulesVersion 回落 1 预设条显示 1；scoringPolicy=additive 后 `.mj-warn` 不含「SBR 预设」；huazhuMode 行含对应 sbrGoldKey。
- 场景 8 搜索态双卡：搜索 `chengdu_hz` 渲染两张规则卡；全文档 `[id]` 无重复无点号；两卡同名字段 id 不同；所有 `.mj-label[for]` 在卡内可解析。
- 保留档位表卡结构化渲染回归断言；零运行时异常/零未处理 rejection。

**TDD 步骤：**
1. 先重写探针 + 改 package.json + 静态闸 HZ 断言 → 探针、`node scripts/verify-admin-static.mjs` 分别红。
2. 实现 app.js + style.css → 探针、静态闸绿；回归 `node scripts/admin-mahjong-rules-form-probe.mjs`、`admin-tdh-rules-form-probe.mjs`、`admin-config-tabs-probe.mjs`；`npm -C packages/protocol test`。
3. Commit：`feat(admin): 红中麻将规则配置改为分组表单`（可拆 app+静态闸、探针两 commit，但每个 commit 后 verify:admin 必须绿）。

### Task 4: 文档 / doc-sync / 偏差台账 / 全量相关验证

**Files:**
- Modify: `docs/games/mahjong.md` §8「后台编辑」
- Modify: `packages/shared/src/mahjong/doc-sync.test.ts`
- Modify: `docs/superpowers/plans/deviation-ledger.md`
- Include: 本 spec、本 plan 入库

**文档：**
- 改写 mahjong.md §8 后台编辑段落，明确区分：四川两变体分组表单（保存不改 preset、可选 chengdu/sbr 重置）；推倒胡分组表单（固定 tuidaohu）；红中两变体分组表单（四组 hz + 复用四川顶层字段/番表；字段中文说明+默认值；依赖禁用+前端预校验+服务端 parseHzRules 兜底；保存固定 `preset='chengdu_hz'`；重置固定按 `chengdu_hz` 预设无下拉；缺键/未知字段保留与显式移除）；仅山西仍 JSON 原值。使用 `game.mahjong.<v>.rules` / `game.levels.mahjong.<v>` 形态，不出现具体变体键形。
- `doc-sync.test.ts`：断言 §8 含红中分组表单/固定 chengdu_hz/依赖校验锚点；旧「红中两变体规则以 JSON 原值编辑」不出现；旧笼统「不改变 preset」表述已按四川/红中分开改写（锚定新文案）。
- `deviation-ledger.md` 新增 2026-12-20 条目：登记本片取代 S1 Task10 的红中临时 JSON 原值编辑器（勿写成已存在 S1 条目）。

**验证命令：**
- `npm -C packages/protocol test`
- `npm -C packages/protocol run lint`
- `npm -C packages/protocol run build`
- `npm -C packages/shared test`
- `npm -C packages/shared run lint`
- `npm -C packages/shared run build`
- `npm run verify:admin`
- `npm run verify:admin-config-tabs`
- `npm run verify:admin-mahjong-rules`
- `npm run verify:admin-tdh-rules`
- `npm run verify:admin-hz-rules`

**TDD 步骤：**
1. 先改 doc-sync 测试 → `npm -C packages/shared test -- src/mahjong/doc-sync.test.ts` 红。
2. 更新 mahjong.md + ledger + 纳入 spec/plan → doc-sync 绿；跑上述全部命令。
3. Commit：`docs(admin): 红中规则分组表单文档与台账同步`（或与 Task 3 拆分提交）。

### Task 5: 代码审查、收尾、推送部署

- 独立 reviewer 审 `d665e3a..HEAD` diff，对照 spec/plan；Critical/Important 修复补测；结论写 spec/plan。
- 复跑受影响测试与探针；确认 `git status` 仅剩既有 `AGENTS.md` 修改。
- 推送 `git push origin dev`（代理问题可用 `-c http.proxy= -c https.proxy=`）。
- 部署：本次动了 protocol/shared 文件，`preview.sh auto` 会拒绝静态秒传；按正式流程 `bash scripts/deploy/deploy-dev.sh`（确认 `gh` 登录），或按项目约定确认测试服最新 tag。
- 交付报告：变更、验证证据、commit SHA、部署状态、边界。

## 计划审查记录

### 计划对抗审查（独立 reviewer，2026-12-20）

结论：计划可执行性需修订后开工；以下阻断/高/低全部已采纳并更新到 plan/spec：

| 级别 | 编号 | 发现 | 处置 |
|---|---|---|---|
| 阻断 | P-B1 | 纯字面量约束表述自相矛盾；defaults 写成 spread/占位非字面量 | Global Constraints 改为「字符串/注释不含花括号/正则」；Task 2 明确全部 defaults 逐值内联（含 fanTable 17/optionalFans 8）无 spread/外部标识符。 |
| 高 | P-H2 | Task 3 删 JSON 编辑器后静态闸旧断言导致 `verify:admin` 红到 Task 4 | 静态闸 HZ 断言并入 Task 3 同一提交；保留 levels 分支断言；Task 4 仅文档/台账/最终验证。 |
| 高 | P-H3 | 顶层 20 字段缺说明/默认值且门禁盲区 | 新增 `HZ_RULES_FORM.topNotes`（6 个缺 note 字段）+ 渲染器为所有顶层字段追加「默认：<值>」；门禁覆盖 35 字段说明来源与 defaults；探针断言每个 `.mj-field` 有 label+note。 |
| 高 | P-H4 | 探针缺非默认合法夹具，可能静默重置已有配置 | 主夹具含多组非默认合法值；未修改保存完整 deepStrictEqual；重置回默认且保留 rulesVersion 2。 |
| 高 | P-H5 | jsdom dispatchEvent 可翻转 disabled checkbox | change 处理器加 disabled 防御；探针用 `input.click()` + checked 断言 + 手动 dispatch 防御断言。 |
| 高 | P-H6 | `removeUnknown` 失败复位未进实现/用例 | spec/plan/探针场景 5 明确抛错与非 200 都复位并加负例。 |
| 高 | P-H7 | 搜索态双卡 id/label 唯一未实测 | 新增探针场景 8（搜索 `chengdu_hz` 双卡同屏查全表 id 唯一无点、label 同卡）。 |
| 高 | P-H8 | `fanBase` valueType number 转换与弱断言 | 渲染器明确数字选项读 Number；探针场景 6 断言显示默认 1 且 body `fanBase===1`。 |
| 高 | P-H9 | `refreshWarnings` 缺 try/catch | 比较 `minFanToHu > fanCap` 用 try/catch；探针清空 `minFanToHu` 不抛错。 |
| 高 | P-H10 | 番表逐键坏值/表输出形状/数组伪未知键未明确 | D3/D4 明确表非 plain object⇒空表输出 `{}`；逐键非有限 number⇒按缺键省略；仅 plain object 检测未知；探针数组/坏形状负断言。 |
| 高 | P-H11 | 场景 4 同时两非法值只报首错假红 | 拆成 fanCap 越界、pingHu 越界两次独立保存。 |
| 低 | P-L12 | spec/plan 未纳入提交 | Task 4 显式纳入入库。 |
| 低 | P-L13 | 偏差台账并无 S1 已登记条目 | 改为新登记本片并记录取代 S1 Task10 临时 JSON 编辑器。 |
| 低 | P-L14 | mahjong.md 旧句对 HZ 矛盾 | 文档按四川/推倒胡/红中/山西分别改写；doc-sync 断言新分区文案并锁定旧 JSON 表述消失。 |
| 低 | P-L15 | 探针细节遗漏（warn 作用域/confirm/依赖修复清除/hz 根不列未知/levels 回归） | 并入探针场景 1/2/3/5/6/8 与回归断言；`.mj-warn` 仅校验黄条不含 SBR 预设。 |
| 低 | P-L16 | 门禁/验证细节 | Task 1 首错顺序改强制消息断言；Task 2 校验 `!== undefined`/preset/rulesVersion/requires 前缀与 bool 目标；notes 文案禁不平衡花括号；验证补 protocol/shared lint+build；部署走正式 `deploy-dev.sh`。 |

## 代码审查记录（2026-12-20）

独立 reviewer 审 `d665e3a..HEAD`：Critical 无 / Important 无；Minor 5 项已修并复跑：
- 探针未知字段提示条改精确名单断言（防 `hz` 根误列）与坏形状名单断言；
- 400/500 失败补自身快照/版本未变断言；
- 补还原按钮恢复快照/清错用例、`fanBase=0` 合法非默认用例、搜索态全文档 `[id]` 唯一、分组渲染顺序断言；
- 文档与 doc-sync 补缺字段按默认补齐/未知字段显式移除锚点。
- 复核：协议依赖真源/首错顺序、D3 番表语义、标量回落、preset/rulesVersion/hz/未知保留、removeUnknown 复位、id 唯一、AGENTS.md 未触碰均无问题。
