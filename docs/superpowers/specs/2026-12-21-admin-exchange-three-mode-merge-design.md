# 后台「换三张模式」四态合并（方案 B）

- 日期：2026-12-21
- 状态：已完成（设计审查、计划审查、代码审查均完成；验证通过）
- 关联：`docs/superpowers/specs/2026-12-21-mahjong-profile-exchange-design.md`
- 基线：`dev` @ `5162f41`（工作区既有 `AGENTS.md` 修改不触碰）
- 计划：`docs/superpowers/plans/2026-12-21-admin-exchange-three-mode-merge.md`

## 1. 背景与问题

成都四变体（`xzdd` / `xlch` / `xzdd_hz` / `xlch_hz`）的「玩法规则」页签当前有两个换三张控件：
规则 JSON 表单里的 `exchangeThreeEnabled`（布尔）与独立简单行 `game.mahjong.<v>.exchangeThreeSelectable`（布尔）。
两者语义不同（基础/默认值 vs 是否允许大厅选择），但管理员容易误以为冲突或不知道怎么配。

方案 B：**只合并后台 UI 为单个四态控件**，底层两个配置键、协议、服务端、客户端、配置迁移全部不变。

## 2. 范围

### 做
- `admin/app.js`：成都四变体规则卡内把 `exchangeThreeEnabled` 替换为单个「换三张模式」四态下拉；隐藏 selectable 独立简单行（搜索命中映射到规则卡）；规则卡按需双键保存；更新相关 `CONFIG_NOTES`。
- 探针/静态闸/文档测试同步（`admin-mahjong-rules-form-probe`、`admin-hz-rules-form-probe`、`verify-admin-static`、`admin-config-tabs-probe` 如需要、`docs/games/mahjong.md` §8、doc-sync）。

### 不做
- 不改配置键名、默认值、迁移、protocol/config-service/room-service/game-service/client 代码；
- 不改配置键计数（174/158/141）；
- 不做切片 C（单入口聚合/强制 profileId/结构化 profile 策略）；
- 不提交既有 `AGENTS.md`。

## 3. 决策表

| # | 决策 | 结论 |
|---|---|---|
| D1 | 控件形态 | 成都四变体规则卡内替换 `exchangeThreeEnabled` 为一行 `div.mj-field[data-field="exchangeThreeEnabled"]`（保留 `.mj-label`/`.mj-key`/`.mj-note`/`.mj-field-err`，字段行计数不变），行内为 `select.mj-select`。标签「换三张模式」，选项：`fixed_off` 固定关（不换三张）/ `fixed_on` 固定开（始终换三张）/ `selectable_off` 玩家可选（默认关）/ `selectable_on` 玩家可选（默认开）。控件 id 按规则键派生且无点号，避免搜索双卡重 id。 |
| D2 | 四态映射 | `fixed_off=(false,false)`；`fixed_on=(true,false)`；`selectable_off=(false,true)`；`selectable_on=(true,true)`（依次为 enabled, selectable）。admin 仅展示四态。 |
| D3 | 初值与坏值 | selectable 取 `(currentConfig[selectableKey]?.value) === true` 严格判断（缺键/坏值安全为 false，不主动自愈）。xzdd/xlch：仅当规则快照 `Object.hasOwn(snap,'exchangeThreeEnabled')` 时渲染 mode 行，初值严格 `=== true`（坏值按 false）；缺字段不渲染、`readValue` 不写该键（既有行为）。hz：始终渲染，初值 `typeof raw === 'boolean' ? raw : DEFAULTS.exchangeThreeEnabled === true`（DEFAULTS 为 true，故缺/坏值初值为 `fixed_on`）。 |
| D4 | 单控件展示与搜索 | selectable 不单独渲染（`resolveCfgTab` 含 stored 页签与 `renderConfigDomain` 均过滤 `MERGED_MODE_KEYS`，页签须仍有可见键）；搜索命中该键或其备注映射到对应 rules 键，**仅当目标 rules key 在 currentConfig 中**，否则丢弃；保序 Set 去重后再算标题数量与渲染。`buildKeyCard` 对隐藏键返回安全占位（不返回 null），并保留 `if (STRUCT_KEYS.has(key)) return buildStructCard(key);` 原串。`CONFIG_IA`/`CONFIG_CONTROLS` 键集与计数不变；左树叶计数仍按底层键数（接受并记录）。 |
| D5 | 保存状态机 | 规则卡「保存」（含「移除未知字段并保存」）：① `readValue()` 本地校验，抛错零请求、写卡片状态行并触发 `onFailure`；② `saving` 中忽略重复触发；`try/finally` 清 `saving` 并恢复禁用按钮（`disableEl`）；③ `rulesChanged = !deepEqual(rulesValue, currentConfig[rulesKey]?.value)`（递归深比较、键序无关，不用 JSON 字符串）与 `selectableChanged = mode 行存在 && mode.selectable !== (currentConfig[selectableKey]?.value === true)`；④ 分派：都未变→仅 PUT 规则键（保留既有行为）；仅 selectable 变→**只 PUT selectable 键**；仅 rules 变→仅 PUT rules；都变→先 PUT rules 成功再 PUT selectable；⑤ 第二次失败：401 不回滚（会话失效）；否则 `putConfigKey(rulesKey, prevRules, { quiet: true })` 尽力回滚，成功提示「换三张模式未生效，规则已恢复原值，请重试」，失败提示「部分生效，请刷新核对」；全部成功清 `drafts`（规则+selectable）并 `loadAll()`；⑥ 失败路径（read 抛错/401/首键失败/次键失败含回滚结果）调用 `onFailure` 供「移除未知」复位 `removeUnknown=false`，保留脏状态。 |
| D6 | 预设重置/默认补齐/移除未知 | 预设重置与默认补齐仍只写规则键固定载荷；**移除未知字段并保存**消费 `readValue()`，走 D5 共享双键保存（含顺序、回滚、失败复位、按钮禁用/恢复）。 |
| D7 | 文案 | selectable 4 键 `CONFIG_NOTES` 说明已并入规则卡「换三张模式」、列出隐藏键名 `game.mahjong.<v>.exchangeThreeSelectable` 与四态含义；规则键备注补充「玩家可选时玩家选择覆盖 exchangeThreeEnabled，未开启时按此固定生效」并包含隐藏键名锚点；mode 行内 note 说明四态与「固定关时不再进入换三张流程」。`docs/games/mahjong.md` §8 过时句同步改写；保留 `分组表单` 描述且规则备注不含 `JSON 原值`。 |
| D8 | `putConfigKey` | `putConfigKey(key, value, { quiet = false } = {})`：quiet 抑制全部 `showMsg`，401 仍 `backToLogin()`；所有失败分支返回 `{ ok:false, status }`。 |
| D9 | 测试 | 四变体探针：初值/坏值（selectable 缺/坏严格 false；hz 缺/坏 enabled→`fixed_on`；xzdd/xlch 坏 enabled→false）、独立行消失、未修改保存仍 PUT rules（deepEqual 键序无关）、仅 selectable/仅 rules/双键保存的条数与顺序与值、本地校验零请求、第二键失败回滚、回滚失败提示、401 不回滚、防重入（deferred PUT）、移除未知双键与失败复位、搜索映射（两键命中仅一卡且标题计数 1/仅 selectable 映射/缺 rules 不幽灵/卡片含隐藏键名）、xzdd/xlch 缺字段省略；桩保留 `lastPut`/`failNextPut`，追加 `putLog` 与 key 定向 `failPutOnce`；等待判据不依赖 rules 版本徽标。静态闸用 `functionBody` 限定函数体更新/新增断言；全文件 `putConfigKey(rulesKey` 按实际 6 处（预设/补齐 + 共享保存 4 处含 quiet 回滚），不使用参数别名规避；不改 `MAHJONG_RULES_FORM`/`HZ_RULES_FORM.topNotes` 字面量字段（含 note/label）。 |

## 4. 实现设计

- `admin/app.js`：
  - `EXCHANGE_THREE_MODES` 四态表；共享 `buildExchangeThreeModeRow({ id, enabled, selectable, onChange })` 返回 `{ row, read }`，`read()` → `{ enabled, selectable }`；mode 行不进入 hz `fieldRefs`（用独立 `modeRef`，避免 `ref.field.requires` 崩或把对象写入布尔字段）。
  - `deepEqual` 递归深比较；`MERGED_MODE_RULES_KEY` / `MERGED_MODE_KEYS`。
  - `buildStructCard`：`ctx.setSave(fn)` 注册自定义保存（内部 `saver` 默认 `saveRow(key, card, read)`，按钮监听调用 `saver(key, card, read)`）。
  - `saveExchangeModeRules(rulesKey, selectableKey, card, readRules, readMode, { disableEl, onFailure } = {})` 实现 D5；`putConfigKey` 支持 quiet 与 status，覆盖回滚/401/失败提示。
  - `buildMahjongRulesEditor` / `buildHzRulesEditor`：`buildFieldGroup` 替换 `exchangeThreeEnabled` 为 mode row（按 D3 是否渲染）；`readValue` 在该行存在时写 `mode.enabled`；`ctx.setSave` 注册共享保存；移除未知改调共享保存并传 `onFailure` 复位 `removeUnknown`、`disableEl` 禁用/恢复按钮。
  - 搜索/域渲染过滤与映射、`resolveCfgTab`、`buildKeyCard` 按 D4；更新 8 条 `CONFIG_NOTES`（4 selectable + 4 rules）。
- 文档：`docs/games/mahjong.md` §8 四态控件与旧句改写；doc-sync 断言含 `换三张模式`。

## 5. 测试判据 / DoD

1. `node scripts/verify-admin-static.mjs` 通过（更新计数断言并新增合并控件/保存路径/过滤断言）。
2. `node scripts/admin-config-tabs-probe.mjs`、`admin-mahjong-rules-form-probe.mjs`、`admin-hz-rules-form-probe.mjs`、`admin-tdh-rules-form-probe.mjs` 全通过；四变体覆盖 D9。
3. `npm -C packages/protocol test && npm -C packages/protocol run lint`（表单门禁）；`npm -C packages/shared test && npm -C packages/shared run lint`（doc-sync）。
4. 工作区仅余 `M AGENTS.md`；提交带 attribution；更新 spec/plan 完成记录与 deviation-ledger。

## 6. 边界与已知取舍

- 双键保存非事务：按 D5 顺序与回滚处理部分失败；回滚也失败时提示刷新核对（四态底层均合法）。
- 模式控件在结构化规则卡内，无旧简单行的 `drafts` 跨卡片重渲染保留（与所有结构化卡一致）。
- 左树叶计数仍按底层键数（含隐藏 selectable 键）；`buildKeyCard` 隐藏键保护不影响现有调用路径。
- xzdd/xlch 缺 `exchangeThreeEnabled` 保持不渲染/不写入；hz 缺/坏值回落默认（true）；坏 selectable 值不自愈。
- 不改后端/协议/客户端/键数/默认值。

## 7. 审查记录

- 设计对抗审查（2026-12-21）：阻断 1（移除未知绕过双键→D6 共享保存）、高 6（缺字段/坏值契约→D3/D5；搜索幽灵卡/去重→D4；控件结构与 id→D1；仅 selectable 变多余写规则→D5 分派；错误/回滚/401/防重入→D5/D8；静态闸/探针约束→D9）。全部处置。
- 计划对抗审查（2026-12-21）：阻断 3（静态闸计数按实际范围→全文件 4 处 + functionBody 断言；hz 坏/缺 enabled 回落应为 `fixed_on`→D3/D9；`currentConfig[selectableKey]?.value` 可选链 + 探针补齐 selectable 键→D3/D5/D9）；高 6（removeUnknown 失败复位→D5/D6；setSave 绑定/`try-finally`→D5/§4；hz mode 不入 fieldRefs→§4；等待判据不依赖 rules 版本与 drop 按钮恢复→D5/D9；D9 覆盖补齐含 401/回滚失败/防重入/去重标题计数；deepEqual 键序无关→D5；桩保留 lastPut/failNextPut→D9）；低 4（文案隐藏键名/doc 旧句→D7；resolveCfgTab stored/buildKeyCard 安全→D4；表单字面量/topNotes/分组表单约束→D9；表述统一→§4）。全部已纳入。
