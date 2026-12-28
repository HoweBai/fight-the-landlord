# 设计：推倒胡后台规则配置结构化表单（方案 A）

> 日期：2026-12-17 ｜ 状态：待对抗审查 ｜ 关联 handoff：`docs/superpowers/plans/2026-12-17-tdh-admin-rules-form-handoff.md`

## 1. 背景与范围

- 目标：把后台 `game.mahjong.tdh.rules` 从 `buildJsonRow`（裸 JSON 文本框）改为分组结构化表单
  （参考四川麻将 `buildMahjongRulesEditor` 交互），带中文标签/范围校验/默认值/说明/重置。
- 保持同一配置键与嵌套 JSON 载荷；不改协议、迁移、服务端解析器、规则口径。

**做**：`TDH_RULES_FORM` 纯字面量描述表 + `buildTdhRulesEditor`；`buildKeyCard`/`buildStructCard`/
`STRUCT_META`/`CONFIG_NOTES` 接线；协议 gate 测试；静态闸断言；jsdom 探针；`package.json` 脚本。

**不做**：独立配置键（方案 B 否决：~20 键/迁移/快照原子性破坏）；通用 JSON Schema 渲染器（方案 C 否决）；
改四川两变体表单；改后端/协议校验。方案对比：A（专用分组表单）可复用 `mj-*` 样式与保存协议、改动局部、
与四川体验一致；B/C 改动面大且非本次目标。

## 2. 关键事实（已核对代码）

- `parseMahjongRules`（`packages/protocol/src/mahjong/rules.ts`）对 `preset='tuidaohu'` 严格只允许
  `preset/rulesVersion/claimWindowMs/tdh`；`parseTdhRules` 严格校验 `tdh` 全部键与范围。
- config-service 落库值为 `parseConfigValue` 归一化结果（`parseMahjongRules` 完整对象），因此后台快照
  **可能含完整对象的四川旧字段**（`scoringPolicy/fanBase/fanCap/fanTable/...`）。这些不是「未知字段」，
  保存时必须**忽略且不写回**（否则严格 tuidaohu schema 会 400）。
- 静态闸现有断言 `(app.match(/putConfigKey\(rulesKey/g) ?? []).length === 3`（四川三处 PUT）；
  新 TDH 编辑器改用参数名 `key`，`putConfigKey(key, ...)`，不破坏该计数。

## 3. 决策表

| # | 决策 | 理由 |
|---|---|---|
| D1 | 独立 `TDH_RULES_FORM`（纯字面量，可 `extractJsLiteral` 提取）+ `buildTdhRulesEditor(body, ctx, key)`，复用 `mj-*` CSS 类，不改四川表单 | 局部改动、可被协议 gate 行为验证 |
| D2 | 默认值单一来源 `TDH_RULES_FORM.defaults`（`rulesVersion:1, claimWindowMs:5000, tdh:{...}`，与 `DEFAULT_TUIDAOHU_RULES_INPUT` 一致）；快照缺字段按路径回落 defaults 显示 | 旧快照兼容、gate 可直接组装默认对象 |
| D3 | 读取：`snap` 兜底 `{}`；每字段先按嵌套路径取 `snap` 原值，`undefined`（或对象类型不符，见 D11）时回落 defaults，再做 bool `=== true` / number 显示 | 缺字段不崩、默认口径一致 |
| D4 | 保存输出**严格 4 键**：`{ preset:'tuidaohu', rulesVersion, claimWindowMs, tdh:{5 bool, drawWallLeft, gangScores{3}, multipliers{8}, fanTable{17}} }`；`rulesVersion` 取快照 1..1e9 整数否则回落 defaults.rulesVersion(1)；不输出四川旧字段 | 对齐 `parseMahjongRules` 严格 schema、坏版本可自愈 |
| D5 | 顶层键分三类：① 标准 4 键（`preset/rulesVersion/claimWindowMs/tdh`）；② 已知四川旧字段白名单（`scoringPolicy/fanBase/fanCap/fanTable/additiveFanTable/rootIncludesKong/selfDrawMode/minFanToHu/exchangeThreeEnabled/exchangeDirection/lastFourForcedHu/passHuMode/directGangMode/gangTransfer/refundOnDraw/huazhuMode/huazhuPayees/chajiaoEnabled/chajiaoAllSameState/optionalFans/exchangeWindowMs/lackWindowMs`）静默忽略、不写回；③ 其余顶层未知键与 `tdh` 及子对象内未知键一律按 D6 提示；`snap.preset !== 'tuidaohu'`（含缺失/其它值）时显示黄色提示条说明「保存将写为 tuidaohu」，保存/重置仍写规范 `preset:'tuidaohu'` | 归一化快照含四川旧字段；不静默丢弃真未知键；非法 preset 可自愈 |
| D6 | 未知键（顶层非白名单 + `tdh` 顶层 + `gangScores/multipliers/fanTable` 内）：黄色提示条列出键名；默认保存**原样透传**（服务端严格解析拒绝，不静默丢弃）；提供「移除这些未知字段并保存」按钮（确认后丢弃并 PUT）。嵌套未知键名如 `tdh.gangScores.xxx` | 与四川表单一致、不静默丢数据 |
| D11 | `snap.tdh` 或 `gangScores/multipliers/fanTable` 非普通对象（null/数组/原始值）时按缺失处理回落 defaults，不崩 | 防御坏快照 |
| D7 | 客户端校验：数字输入空/非整数/越界 ⇒ 行内 `mj-field-err` 红字并抛错阻止保存（复用 `fieldErr`）；checkbox 无校验 | 即时反馈、服务端仍最终校验 |
| D8 | 重置按钮「按默认重置全部规则」→ confirm → `putConfigKey(key, { preset:'tuidaohu', rulesVersion: snap?.rulesVersion ?? 1 })` → 成功后 `loadAll()` | 服务端自动补默认；与四川重置写法一致 |
| D9 | `TDH_RULES_FORM` 字段 `path` 用点路径：顶层 `claimWindowMs`、`tdh.allowChi`、`tdh.gangScores.melded`、`tdh.multipliers.selfDraw`；牌型表 `tables['tdh.fanTable']`（`keys` 17 项、min0 max64） | 与快照/载荷嵌套一致，gate 可按路径组装 |
| D10 | `STRUCT_META['game.mahjong.tdh.rules'].label = '广东推倒胡规则'`；`CONFIG_NOTES` 取值行改为分组表单说明；`buildKeyCard` 删除 tdh JSON 特判；`buildStructCard` dispatch 增加 tdh 分支 | 标题/入口去 JSON 化 |

## 4. 表单分组与字段表

1. **动作与胡牌开关**（5 bool，`tdh.*`）：`allowChi` 允许吃牌；`allowDiscardWin` 允许点炮胡；
   `allowMultiWin` 一炮多响（说明：仅在点炮/抢杠时生效）；`allowRobKong` 允许抢杠胡；
   `refundGangOnDraw` 流局退杠分。说明参考 `docs/games/guangdong-tuidaohu.md` §8。
2. **节奏与流局**：`claimWindowMs` int 1000–60000（毫秒，响应窗口）；
   `tdh.drawWallLeft` int 0–32（张，牌墙剩余 ≤ 本值即流局；10=5 墩，0=摸空）。
3. **杠分倍数**（`tdh.gangScores.*` int 0–10）：`melded` 明杠（直杠，默认 3）、`added` 补杠（弯杠，默认 1）、
   `concealed` 暗杠（下雨，默认 2）；注：倍底分，0=不计分。
4. **附加倍率**（`tdh.multipliers.*` int 1–10，默认全 2；1=关闭，其余按乘积生效）：
   `selfDraw` 自摸、`winAfterKong` 杠上开花、`robbingKong` 抢杠胡、`shootAfterKong` 杠上炮、
   `menQing` 门清、`duanYaoJiu` 断幺九、`allYaoJiu` 全带幺、`haiDi` 海底。
5. **牌型倍数表**（`<details class="mj-group mj-fan-group">`，`tdh.fanTable` 17 项 int 0–64，中文名+一句话说明，
   默认 `jiHu:1, pengPengHu:2, qiDui:2, hunYiSe:2, qingYiSe:4, haoHuaQiDui:4, hunPeng:4, hunYaoJiu:6,
   xiaoSanYuan:6, xiaoSiXi:6, qingPeng:6, qingQiDui:6, ziYiSe:8, qingYaoJiu:8, daSanYuan:8, daSiXi:10, shiSanYao:10`；
   中文名对齐 `packages/shared/src/mahjong/tdh/score.ts` `TDH_FAN_LABELS`）。

## 5. 读取/保存/错误处理

- 读取（D3）：`snap = currentConfig[key]?.value ?? {}`；字段值 `getPath(snap,path) ?? defaults 路径值`；
  牌型表行 `snap?.tdh?.fanTable?.[fanKey] ?? defaults.tdh.fanTable[fanKey]`。
- 保存（D4/D6/D7）：`readValue()` 组装 4 键对象；数值空/非整数/越界时写行内错误并 `throw Error` ⇒
  `saveRow` 拦截、卡片状态行显示原因、不发 PUT；未知字段按 D6 透传/丢弃。
- 缺字段：不弹「缺字段」专条（handoff 允许按默认显示）；缺失即按 defaults 展示并在保存时补齐。
- 重置（D8）失败时 `putConfigKey` 已有全局 `showMsg`；按钮恢复可用。

## 6. 测试判据

- 协议 gate `packages/protocol/src/mahjong/admin-tdh-rules-form.gate.test.ts`（**不新增协议依赖**；中文名期望值
  以字面量映射写进测试，注释注明真源 = shared `TDH_FAN_LABELS`）：
  `extractJsLiteral(app.js,'TDH_RULES_FORM')` 非空；bool 路径集合 = 协议 tdh 默认布尔键；int 路径集合 =
  协议 `drawWallLeft/gangScores/multipliers` 键，且每个 min/max 被真 `parseMahjongRules` 接受、`min-1`/`max+1` 被拒
  （`claimWindowMs` 走顶层同验）；`tdh.multipliers` 键集 = `MAHJONG_TDH_MULTIPLIER_KEYS`；
  `tdh.fanTable` 键集 = `MAHJONG_TDH_FAN_KEYS`，min0/max64 边界接受、65/`-1`/非整数拒绝；
  `fanLabels` 键集 = fan 键且逐键等于期望中文名映射；`fanNotes` 覆盖全部 fan 键且 `desc` 非空不重复；
  `defaults` 按字段路径+表组装成 `{preset:'tuidaohu',rulesVersion,...}` 喂真 `parseMahjongRules` 成功且
  `tdh` 等于 `DEFAULT_TUIDAOHU_RULES.tdh`、`claimWindowMs` 等于默认。
- 静态闸 `node scripts/verify-admin-static.mjs` 全绿：新增断言限定在目标块内（`balancedBlock` 提取
  `TDH_RULES_FORM`、`STRUCT_META`、`CONFIG_NOTES`、`buildKeyCard`、`buildStructCard`）避免自匹配别处；
  断言：TDH 描述表可提取、`buildTdhRulesEditor` 存在、dispatch 识别 tdh、`STRUCT_META` 标签 = `'广东推倒胡规则'`、
  `buildKeyCard` 不再对 tdh 走 `buildJsonRow`、CONFIG_NOTES 该键条目含「分组表单」；现有键计数
  137/121/110/11/60/48 与四川三处 `putConfigKey(rulesKey` 断言不变。
- jsdom 探针 `scripts/admin-tdh-rules-form-probe.mjs`：打开「广东推倒胡」域；规则卡渲染 5 分组（含 `<details>`
  牌型组 17 行中文名）、字段控件（id 用连字符，不含点）；修改 bool/数字并保存 → 断言 PUT
  key=`game.mahjong.tdh.rules` 且载荷恰为规范 4 键嵌套 JSON（含全部字段、类型正确、不含四川旧字段），
  并用真 `parseMahjongRules`（动态 import `packages/protocol/dist/index.js`，验证前先
  `npm -C packages/protocol run build` 刷新）断言载荷被接受；越界/空数字行内拦截不 PUT；
  重置按钮 PUT `{preset:'tuidaohu', rulesVersion:<夹具值>}`（夹具 rulesVersion=2 验证保留）；
  未知 tdh 键提示条 + 透传体被真解析器拒绝 + 「移除并保存」体被接受；
  缺字段/`tdh` 缺失/嵌套对象坏形状回落默认显示且保存补齐；`preset` 非 tuidaohu 提示并写规范值；
  零未处理 rejection。
- 回归：`node scripts/admin-mahjong-rules-form-probe.mjs`、`node scripts/admin-config-tabs-probe.mjs`、
  `npm -C packages/protocol test`、`npm -C packages/protocol run lint`。

## 7. 风险与边界

- 归一化快照含四川旧字段 → 必须严格 4 键输出（D4/D5）；探针夹具按归一化完整对象构造以覆盖。
- 静态闸 `putConfigKey(rulesKey` 计数 → 新编辑器用 `key` 参数名（D1）。
- `extractJsLiteral` 不感知正则，描述表保持纯字面量（无函数/标识符/正则）。
- 未知 tdh 键透传后服务端 400 属预期；「移除并保存」提供自救路径。
- 不动后端/协议/四川表单；无迁移、无配置键计数变化。

## 8. 涉及文件

- 改：`admin/app.js`（`CONFIG_NOTES`、`STRUCT_META`、新增 `TDH_RULES_FORM`、`buildKeyCard`、
  `buildStructCard`、新增 `buildTdhRulesEditor`）、`scripts/verify-admin-static.mjs`、`package.json`。
- 增：`packages/protocol/src/mahjong/admin-tdh-rules-form.gate.test.ts`、
  `scripts/admin-tdh-rules-form-probe.mjs`、本 spec、plan。

## 9. 设计对抗审查记录

独立 reviewer（2026-12-17）结论与处置：

- **Critical**
  1. gate 不应依赖 shared `TDH_FAN_LABELS`（协议无 shared 依赖）→ 已采纳：期望中文名映射以字面量写在测试内，不改协议依赖。
  2. D5 顶层未知键静默丢弃与 D6 矛盾、非 tuidaohu preset 未定义 → 已采纳：D5 改为三类顶层键（标准/四川遗留白名单/真未知提示透传）+ preset 不符黄色提示并可自愈写规范值。
  3. 探针桩 PUT 恒 200，未知键透传未经真解析器 → 已采纳：探针动态 import 协议 dist 用真 `parseMahjongRules` 验证透传被拒、移除后通过（前置 build）。
- **Important**
  4. 缺字段默认回落缺测试、bool 先回落再判 → 已采纳：D3 明确顺序，探针补缺字段/缺 `tdh` 用例。
  5. 静态闸「分组表单」易自匹配 → 已采纳：断言限定块内提取。
  6. `tdh`/嵌套非对象会崩 → 已采纳：新增 D11 普通对象守卫回落 defaults。
- **Minor**
  7. 重置断言应随夹具 rulesVersion → 已采纳：夹具 rulesVersion=2。
  8. 控件 id 含点不利选择器 → 已采纳：id 用连字符替换点。
- 已确认成立：D4 严格 4 键、D8 重置、`putConfigKey(key` 参数名避静态计数。

## 10. 代码审查记录（2026-12-17）

独立 reviewer 审 `ab0a07c..16cb39f`：**无 Critical / Important**。结论：严格 4 键输出、`legacyTop`
忽略、缺字段/坏形状回落、`rulesVersion` 范围校验、重置/失败恢复、未知键提示与移除路径均正确；
DOM 全走 `textContent` 无注入面；静态闸与探针用真解析器 + 载荷全等，判别力足够。

登记 Minor（不阻塞，后续可顺手处理）：
1. 未知键映射用普通对象 {}；若快照含 `__proto__` 等特殊键，保留/移除行为不完整（只影响异常手工数据）。
2. 探针未覆盖「移除并保存」失败/`readValue` 抛错后的 `removeUnknown` 复位与按钮恢复；未知嵌套仅测 gangScores。
3. 快照整体缺失时 preset 提示文案为「preset 为 null」，行为符合 D5，仅文案可更细。
