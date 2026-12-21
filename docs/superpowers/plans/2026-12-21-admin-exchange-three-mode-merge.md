# 后台「换三张模式」四态合并 实现计划

> 日期：2026-12-21 ｜ spec：`docs/superpowers/specs/2026-12-21-admin-exchange-three-mode-merge-design.md`
> 基线：`dev` @ `5162f41`（不提交既有 `AGENTS.md`）

## Global Constraints

- 仅改 `admin/app.js`、admin 探针/静态闸、相关文档与 doc-sync 测试；不改 protocol/config-service/room-service/game-service/client 代码，不改配置键/默认值/迁移/计数（174/158/141）。
- 不删改 `MAHJONG_RULES_FORM` 的 `exchangeThreeEnabled` 字面量（含 label/options/note，protocol 表单门禁依赖）；不改 `HZ_RULES_FORM.topNotes`；mode 文案只放 helper/CONFIG_NOTES。
- 保留 `CONFIG_NOTES` 行首缩进/单引号格式与 `CONFIG_IA` 键集；hz 规则备注保留 `分组表单` 且不含 `JSON 原值`。
- TDD：先红后绿；提交末尾 `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。

---

### Task 1: 后台合并控件 + 双键保存（测试先红→实现→绿）

**Files:** `admin/app.js`、`scripts/admin-mahjong-rules-form-probe.mjs`、`scripts/admin-hz-rules-form-probe.mjs`、`scripts/verify-admin-static.mjs`、`docs/games/mahjong.md`、`packages/shared/src/mahjong/doc-sync.test.ts`。

1. **写失败测试**：
   - 两探针桩：保留 `lastPut` 与 hz `failNextPut` 既有语义；新增 `putLog` 追加 `{key, value}` 与 key 定向 `failPutOnce = {key,status}`；hz 桩接受 `game.mahjong.<v>.exchangeThreeSelectable`（严格 boolean 校验）；两探针 `baseSnapshot` 增加本变体/两变体 selectable 键 `false`。等待判据用 `putLog.length`/select 重渲染/`saving` 清除，不依赖仅 selectable 保存时的 rules 版本。
   - `admin-mahjong-rules-form-probe.mjs`（xzdd/xlch）：
     - 主场景：selectable 独立卡不存在；`[data-field="exchangeThreeEnabled"] select` 初值 `fixed_on`；字段行仍 20；未修改保存仍 PUT rules（deepEqual 键序无关）。
     - 新增 `runModeScenario`：`fixed_on -> selectable_off` 双键（putLog 顺序 rules(exchangeThreeEnabled=false) → selectable(true)）；`selectable_off -> fixed_off` 仅 1 条 selectable(false) PUT；本地校验失败零请求；搜索确切 selectable 键仅出 1 张 rules 卡且无 selectable 卡、出现隐藏键名文案；仅 selectable 无 rules 快照不出幽灵卡；缺 `exchangeThreeEnabled` 时无 mode 行、保存 body 无该键；坏值 `"true"` 初值 `fixed_off`；selectable 坏值 `"true"` 按 false。
   - `admin-hz-rules-form-probe.mjs`（xzdd_hz/xlch_hz）：
     - 现有 `exchangeThreeEnabled` checkbox 断言改 select：NON_DEFAULT（false）初值 `fixed_off`；修改用 `setSelect(...,'fixed_on')`（enabled true / selectable false，仍只 PUT rules）。
     - 新增场景：`fixed_off -> selectable_off` 仅 selectable PUT；`fixed_off -> selectable_on` 双键顺序；双键时 selectable PUT 失败 → 第 3 条 PUT 静默回滚 rules 原值、快照/版本不变、卡片 dirty 且状态提示；回滚 PUT 也失败 → 提示「部分生效，请刷新核对」；次键 401 → 不回滚；防重入 deferred PUT 只发一次；移除未知 + 模式切换走双键且失败后 `removeUnknown` 复位（普通保存仍保留未知键）；缺/坏 enabled 场景初值 `fixed_on`。
     - 搜索/去重标题计数（两键同命中仅一卡且 `搜索结果（1）`）在任一探针覆盖。
   - `verify-admin-static.mjs`：全文件 `putConfigKey(rulesKey` 期望 6（预设/补齐 + 共享保存 4 处含 quiet 回滚；初稿误记 4，实施时按实际修正），用 `functionBody` 断言两编辑器含 `ctx.setSave(` 与 `saveExchangeModeRules(`、共享保存函数含 rules 正常+quiet 回滚、`EXCHANGE_THREE_MODES` 四选项、`MERGED_MODE_KEYS` 过滤/映射、`deepEqual`、`putConfigKey` quiet；既有 IA/计数/表单块断言保持。
   - `docs/games/mahjong.md` §8 增补「换三张模式」四态合并说明并改写旧句；doc-sync 断言含 `换三张模式`。
   - 跑红：`node scripts/admin-mahjong-rules-form-probe.mjs`、`node scripts/admin-hz-rules-form-probe.mjs`、`node scripts/verify-admin-static.mjs`、`npm -C packages/shared test -- doc-sync` 失败。

2. **实现 `admin/app.js`**：
   - `putConfigKey(key, value, { quiet = false } = {})`：quiet 抑制全部 `showMsg`（401 仍 `backToLogin()`）；失败返回 `{ ok:false, status }`。
   - `EXCHANGE_THREE_MODES`、`buildExchangeThreeModeRow`（`div.mj-field`+`data-field="exchangeThreeEnabled"`+label/code/select/note/err；id `mj-mode-<rulesKey sanitized>-exchangeThreeEnabled`；`read()`→`{enabled, selectable}`）；不放入 hz `fieldRefs`，用独立 `modeRef`。
   - `deepEqual` 递归键序无关；`MERGED_MODE_RULES_KEY`/`MERGED_MODE_KEYS`。
   - `buildStructCard`：`ctx.setSave(fn)` 注册自定义保存，内部 `saver` 默认 `saveRow(key, card, read)`，按钮监听调 `saver(key, card, read)`。
   - `saveExchangeModeRules(rulesKey, selectableKey, card, readRules, readMode, { disableEl, onFailure } = {})`：D5 状态机（`saving` 防重入 + `try/finally` 清 `saving`/恢复 `disableEl`；read 抛错写卡片状态+`onFailure`；deepEqual 分派；仅 selectable/仅 rules/双键；二次失败 401 跳过回滚；quiet 回滚 rules；回滚失败/成功提示；所有失败调 `onFailure` 保留脏状态；成功清 drafts 两键+`loadAll`）。
   - `buildMahjongRulesEditor`：flow 组遇 `exchangeThreeEnabled` 且快照含该键渲染 mode row；`readValue` 仅 mode 存在时写 `mode.enabled`；`ctx.setSave` 注册共享保存；移除未知改调用共享保存（传 `onFailure:()=>{removeUnknown=false}`、`disableEl:drop`，去掉原手动 PUT/复位）。
   - `buildHzRulesEditor`：顶部组同位置始终渲染 mode row（初值 `typeof raw === 'boolean' ? raw : DEFAULTS.exchangeThreeEnabled === true`）；`readValue` 显式写 `mode.enabled`；注册共享保存；移除未知同上。
   - 渲染：`renderConfigRows` 搜索过滤 `MERGED_MODE_KEYS`、映射到 rules（目标须在 currentConfig）、保序 Set 去重后计数与渲染；`renderCfgDomain` 两循环过滤；`resolveCfgTab` 的 stored 也要求页签含可见键；`buildKeyCard` 隐藏键返回安全占位或映射已有 rules 卡（不返回 null），保留 STRUCT_KEYS 行。
   - `CONFIG_NOTES`：4 条 selectable 改写（已并入规则卡「换三张模式」+ 隐藏键名 + 四态）；4 条 rules 备注补充玩家可选覆盖/固定生效并含隐藏键名锚点；hz 保留「分组表单」且不含「JSON 原值」。

3. **跑绿并提交**：
   - `node scripts/verify-admin-static.mjs`、`node scripts/admin-mahjong-rules-form-probe.mjs`、`node scripts/admin-hz-rules-form-probe.mjs`、`node scripts/admin-config-tabs-probe.mjs`、`node scripts/admin-tdh-rules-form-probe.mjs`
   - `npm -C packages/shared test -- doc-sync`
   - 提交 `feat(admin): 成都麻将换三张配置合并为四态模式控件`（带 attribution）。

### Task 2: 代码审查/文档/最终验证

1. 独立 subagent 审 `5162f41..HEAD` diff（对照 spec/plan，Critical/Important 必修+补测）。
2. 验证：
   - `node scripts/verify-admin-static.mjs` + 4 个 admin 探针；
   - `npm -C packages/protocol test && npm -C packages/protocol run lint`（表单门禁）；
   - `npm -C packages/shared test && npm -C packages/shared run lint`（doc-sync）；
   - `git status --short` 仅 `M AGENTS.md`。
3. 更新 spec/plan 完成记录与 deviation-ledger；`git add` 显式路径提交文档（带 attribution）；推 `dev`，按 handoff §5 部署测试服并记录结果（测试服部署视需要，沿用临时 token 不打印）；交付报告。

## 计划审查记录

- 独立对抗审查（2026-12-21）：阻断 3（静态闸计数按实际范围 4 处+functionBody；hz 缺/坏 enabled 回落应为 `fixed_on`；`currentConfig[selectableKey]?.value` 可选链与探针补 selectable 键）；高 6（removeUnknown 失败复位；`ctx.setSave` 绑定与 `try/finally`；hz mode 不入 `fieldRefs`；等待判据不依赖 rules 版本与 drop 恢复；D9 补齐 401/回滚失败/防重入/去重标题计数；`deepEqual` 键序无关；桩保留 `lastPut`/`failNextPut`）；低 4（文案含隐藏键名与 doc 旧句；resolveCfgTab stored/buildKeyCard 边界；表单字面量/topNotes/分组表单约束；表述统一）。已全部纳入 spec/plan 修订。

## 完成记录（2026-12-21）

- 提交：`190dc8b`（spec/plan）→ `7b118fd`（admin 合并控件+双键保存+探针/静态闸/文档）→ `a3cfdfa`（代码审查修复）→ 本收尾文档提交。
- 代码审查：无 Critical；Important 1 项（保存进行中点「移除未知」早返回导致 `removeUnknown` 残留）已在 `a3cfdfa` 修复（早返回调用 `onFailure` 复位）并补 hz 探针竞态用例；Minor 2（回滚 PUT 401 不再显示「保存部分生效」）、Minor 4（探针等待/坏值恰 1 条 PUT 断言、仅 selectable 保存重渲染断言）已修；Minor 3（静态闸计数文档改 6 处）在收尾文档修正；其余覆盖缺口登记为可接受。
- 最终验证（2026-12-21）：`verify-admin-static` 962 checks 通过；`admin-config-tabs-probe` 192、`admin-mahjong-rules-form-probe` 183、`admin-tdh-rules-form-probe` 70、`admin-hz-rules-form-probe` 492 全部通过；`protocol` 39 files/481 passed + lint 通过；`shared` 70 files/816 passed + lint 通过（首次并行跑 1 项失败，单独复跑全绿；doc-sync 20 passed）。
- 工作区仅余既有 `M AGENTS.md`（未提交/未覆盖）。
- 已知边界见 spec §6（双键保存非事务回滚、结构化卡无 drafts、左树计数按底层键、xzdd/xlch 缺字段不写、hz 缺/坏回落默认 true、坏 selectable 不自愈）。
