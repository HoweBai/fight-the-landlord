# 交接：推倒胡后台规则配置结构化表单（方案 A）

> 状态：**待开工**（2026-12-17）。用户裁决：
> - 采用 **方案 A**：给 `game.mahjong.tdh.rules` 做专用分组表单（参考四川麻将规则表单的交互，
>   不是简单行也不是裸 JSON）；
> - 按 `docs/dev-process.md` 既定流程执行（spec → 设计对抗审查 → plan → 计划对抗审查 →
>   TDD → 代码审查 → 全量验证 → 提交/推送/部署测试服）；
> - **注意节省 token**（见 §6）。

## 1. 背景与目标

广东推倒胡（`variant='tdh'`）已实现并部署测试服（`dev-acc03ec`，2026-12-17）。
后台配置页「麻将 → 广东推倒胡 → 玩法规则」当前把 `game.mahjong.tdh.rules` 特判成
`buildJsonRow`（JSON 文本框），对管理员不友好。

目标：改为**结构化分组表单**：
- 分组展示推倒胡轻开关（布尔）、流局/窗口、杠分、附加倍率、牌型倍数表；
- 带中文标签、范围校验、默认值/说明、按默认重置；
- 保存仍是同一个配置键 `game.mahjong.tdh.rules`，载荷保持后端现有嵌套 JSON 形状；
- **后端协议/迁移/服务不改**（解析器已严格校验）。

### 不做
- 不拆成独立配置键（方案 B 否决：新增~20 键/迁移/计数/破坏规则快照原子性）。
- 不做通用 JSON Schema 渲染器（方案 C 否决）。
- 不改推倒胡规则口径/后端解析器（除非发现表单无法表达的必要小缺口）。

## 2. 现有代码锚点（只读这些即可，别整文件读 `admin/app.js`）

- `admin/app.js`（约 5000+ 行；用 `grep -n` + `sed -n` 看局部）
  - `CONFIG_CONTROLS` / `STRUCT_KEYS` / `STRUCT_META`：约 1440–1570 行；`game.mahjong.tdh.rules`
    已在 `STRUCT_KEYS`，`STRUCT_META` 标签当前为 `广东推倒胡规则（JSON）`（需改）。
  - `MAHJONG_RULES_FORM`（四川麻将表单描述表）：约 1579 行起；
    `MAHJONG_PRESET_LABELS` 在其上方。
  - `buildKeyCard(key)`：约 2725 行；当前有特判
    `if (key === 'game.mahjong.tdh.rules') return buildJsonRow(key);`
    需改为走结构化编辑器。
  - `buildMahjongRulesEditor(body, ctx, rulesKey)`：约 2962 行（可参考其结构/样式/校验/重置/未知字段逻辑，
    但**不要改坏**四川两变体表单；推荐新建独立 `TDH_RULES_FORM` + `buildTdhRulesEditor` 并复用 `mj-*` CSS 类）。
  - `buildStructCard(key)`：约 3325 行；inside dispatch 约 3372 行
    `else if (key === 'game.mahjong.xzdd.rules' || key === 'game.mahjong.xlch.rules') buildMahjongRulesEditor(body, ctx, key);`
    附近加 `game.mahjong.tdh.rules → buildTdhRulesEditor(body, ctx, key)`；同时移除 `buildKeyCard` 的 JSON 特判。
  - `game.mahjong.tdh.rules` 的 `CONFIG_NOTES`（约 888 行）文案补「分组表单编辑」提示。
- 协议真源：`packages/protocol/src/mahjong/tdh-rules.ts`
  - 布尔：`allowChi, allowDiscardWin, allowMultiWin, allowRobKong, refundGangOnDraw`
  - 顶层：`claimWindowMs` 1000–60000（在 `rules.claimWindowMs`，不在 `tdh` 内）
  - `tdh.drawWallLeft` 0–32
  - `tdh.gangScores.{melded,added,concealed}` 0–10（默认 3/1/2）
  - `tdh.multipliers.{selfDraw,winAfterKong,robbingKong,shootAfterKong,menQing,duanYaoJiu,allYaoJiu,haiDi}` 1–10（默认全 2；1=关闭该项）
  - `tdh.fanTable.{jiHu,pengPengHu,qiDui,hunYiSe,qingYiSe,haoHuaQiDui,hunPeng,hunYaoJiu,xiaoSanYuan,xiaoSiXi,qingPeng,qingQiDui,ziYiSe,qingYaoJiu,daSanYuan,daSiXi,shiSanYao}` 0–64
    默认 `1,2,2,2,4,4,4,6,6,6,6,6,8,8,8,10,10`
  - 中文牌型名见 `packages/shared/src/mahjong/tdh/score.ts` 的 `TDH_FAN_LABELS`。
  - `packages/protocol/src/mahjong/rules.ts`：`parseMahjongRules` 对 `preset='tuidaohu'` **严格只允许**
    `preset/rulesVersion/claimWindowMs/tdh`（未知键/越界/类型错 ⇒ `ProtocolError`）；
    `DEFAULT_TUIDAOHU_RULES_INPUT` 是规范种子形态（`{preset,rulesVersion,claimWindowMs,tdh}`）；
    `parseMahjongRules` 返回完整对象（含旧字段默认，供客户端守卫）。
- 规则文档：`docs/games/guangdong-tuidaohu.md` §8（轻开关字段/默认/范围/JSON 形状）。
- 既有门禁/探针：
  - `packages/protocol/src/mahjong/admin-rules-form.gate.test.ts`（四川表单 ⇄ `parseMahjongRules`
    行为等价门禁，用 `extractJsLiteral` 从 `admin/app.js` 提取描述表；新会话照它新增 tdh gate 测试）。
  - `scripts/verify-admin-static.mjs`（765+ 静态断言；有 `tdh` 键计数/STRUCT_KEYS/notes/controls 断言；
    新会话在里面加/改断言，确保 `node scripts/verify-admin-static.mjs` 仍全过）。
  - `scripts/admin-mahjong-rules-form-probe.mjs`（jsdom 探针模板：桩 fetch + 快照 + PUT 断言；新会话可复制裁剪为
    `scripts/admin-tdh-rules-form-probe.mjs` 或扩展现有探针；`package.json` 可加 `verify:admin-tdh-rules`）。
  - `scripts/admin-config-tabs-probe.mjs` 是通用页签探针，改 admin 后必须复跑。
- 部署脚本：`scripts/deploy/deploy-dev.sh`（见 §5）。

## 3. 表单设计与载荷形状

### 3.1 表单分组建议
1. **动作与胡牌开关**：吃牌、点炮胡、一炮多响、抢杠胡、流局退杠（bool；附说明「一炮多响仅在点炮/抢杠时生效」）
2. **节奏与流局**：响应窗口 `claimWindowMs`（毫秒）、流局阈值 `drawWallLeft`（张；10=5 墩，0=摸空）
3. **杠分倍数**：明杠/补杠/暗杠（倍底分；0=不计分）
4. **附加倍率**：8 项（1=关闭；其余按乘积生效）
5. **牌型倍数表**（`<details>` 可折叠，参考四川 fan group）：17 项，中文名 + 说明（可基于规则文档简洁说明），0–64

### 3.2 读取与保存
- 读取 `snap = currentConfig['game.mahjong.tdh.rules']?.value`；兼容旧快照可能缺字段：缺字段显示服务端默认值（
  `DEFAULT_TUIDAOHU_RULES_INPUT` 的常量可硬编码在描述表或表单默认里，但推荐从 `TDH_RULES_FORM.defaults` 单一来源取）。
- 表单 `readValue()` 输出：
  ```js
  {
    preset: 'tuidaohu',
    rulesVersion: snap?.rulesVersion ?? 1,
    claimWindowMs: <int 1000..60000>,
    tdh: {
      allowChi: bool, allowDiscardWin: bool, allowMultiWin: bool, allowRobKong: bool,
      refundGangOnDraw: bool,
      drawWallLeft: int 0..32,
      gangScores: { melded, added, concealed }, // int 0..10
      multipliers: { selfDraw, winAfterKong, robbingKong, shootAfterKong, menQing, duanYaoJiu, allYaoJiu, haiDi }, // int 1..10
      fanTable: { ...17 keys int 0..64 },
    }
  }
  ```
- 客户端就地校验范围/整数，错误行内展示并阻止保存（`ctx.bind(readValue, paint)`、saveRow 拦截）；
  服务端仍最终校验。
- **重置按钮**：「按默认重置全部规则」→ 确认后 `putConfigKey(rulesKey, { preset:'tuidaohu', rulesVersion: snap?.rulesVersion ?? 1 })`
  （服务端 `parseMahjongRules` 自动补全默认 `claimWindowMs=5000` 与 `tdh` 默认值；与四川表单重置写法一致）。
- 未知字段：快照若含未知 top/tdh 字段，显示提示条（建议不静默丢弃；服务端会拒绝保存；可提供「移除未知字段并保存」或提示联系运维/手工清理）。
  实现按最省 token 的合理取舍，写进 spec 决策表。
- 样式：复用 `mj-group`/`mj-field`/`mj-num`/`mj-fan-group`/`mj-fan-row`/`mj-banner` 等现有类（`admin/style.css`）；
  `STRUCT_META['game.mahjong.tdh.rules'].label` 改为 `广东推倒胡规则`。

### 3.3 测试判据
- 协议 gate（新增 `packages/protocol/src/mahjong/admin-tdh-rules-form.gate.test.ts` 或类似）：
  从 `admin/app.js` 用 `extractJsLiteral` 提取 `TDH_RULES_FORM`（保持纯字面量：无函数/外部标识符），
  验证：布尔键集、整数 min/max 与 `parseTdhRules` 接受边界/拒绝越界一致、multipliers/fanTable 键集与
  `MAHJONG_TDH_*` 常量一致、中文标签覆盖全部 fan 键；用表单默认值+字段路径组装对象喂真
  `parseMahjongRules({preset:'tuidaohu', ...})` 应成功且等于 `DEFAULT_TUIDAOHU_RULES`（或 tdh 部分相等）。
- 静态闸：`node scripts/verify-admin-static.mjs` 全绿（新增/调整断言：STRUCT_META 非 JSON 标签、
  `buildKeyCard` 不再对 tdh.rules 走 buildJsonRow、`buildTdhRulesEditor` 存在、dispatch 识别
  `game.mahjong.tdh.rules`；不改现有键计数 137/121/110/11/60/48）。
- jsdom 探针（新脚本或扩展现有探针）：打开「广东推倒胡」域 → 规则卡渲染分组/字段/牌型表；
  修改开关/数字并保存 → 断言 PUT 载荷为规范嵌套 JSON（含所有字段、类型正确）；
  越界数字被行内拦截不 PUT；重置按钮 PUT `{preset:'tuidaohu', rulesVersion}`；零未处理 rejection。
- 回归：`node scripts/admin-mahjong-rules-form-probe.mjs`、`node scripts/admin-config-tabs-probe.mjs`、
  `npm -C packages/protocol test`、`npm -C packages/protocol run lint`（admin 是纯 JS，无 lint）。
  客户端/服务端包未改，不需要全量重跑（若改了共享/协议再补跑）。

## 4. 既定开发流程（新会话照做，产物落盘）

1. 读本 handoff + 上表锚点（只 grep/sed 局部，别整读 `admin/app.js`）。
2. 写 spec：`docs/superpowers/specs/2026-12-17-tdh-admin-rules-form-design.md`（短 spec 即可：背景/范围/决策/
   表单字段表/载荷/错误处理/测试判据/风险/涉及文件）。
3. 设计对抗审查：spawn **一个**独立 subagent 审 spec（prompt 限制“只读 spec + 列出的锚点，<=10 工具调用，
   输出 Critical/Important/Minor 精简结论”）；按结论修订 spec 并写入审查记录；commit spec。
4. 写 plan：`docs/superpowers/plans/2026-12-17-tdh-admin-rules-form.md`（TDD 任务：先写 gate/探针失败 → 实现 →
   绿 → 提交；含验证命令）。
5. 计划对抗审查：另一个独立 subagent（<=10 工具调用）；修订后 commit。
6. TDD 实现：先写 protocol gate 测试 + probe（红）→ 改 `admin/app.js`/`verify-admin-static.mjs`/`package.json`
   → 绿；小步 commit（带 `Co-Authored-By: Claude Code <noreply@anthropic.com>`）。
7. 代码审查：独立 subagent 审 `git diff <base>..HEAD`（<=15 工具调用）；Critical/Important 必须修并补测；
   审查记录写进 spec/plan。
8. 全量验证（见 §3.3 命令）+ 工作区干净（**不要**提交原本就改着的 `AGENTS.md`；它是历史遗留改动）。
9. 推送 dev（`git push origin dev`；代理失败时 `git -c http.proxy= -c https.proxy= push origin dev`），
   部署测试服（见 §5）。报告改动/验证/提交/部署结果。

## 5. 推送/部署注意（省 token & 避坑）

- `gh` 不在 PATH：用 `/c/Users/HoweBai/AppData/Local/Temp/gh-cli/bin/gh.exe`；且它未登录。
  部署脚本需要 `gh auth status`，可复用 git 凭据取临时 token（**不要打印 token、不要改配置**）：
  ```bash
  export PATH="/c/Users/HoweBai/AppData/Local/Temp/gh-cli/bin:$PATH"
  TOKEN=$(printf 'protocol=https\nhost=github.com\n\n' | git credential fill 2>/dev/null | sed -n 's/^password=//p')
  GH_TOKEN="$TOKEN" bash scripts/deploy/deploy-dev.sh 2>&1 | tee /tmp/deploy.log | tail -40
  ```
- 部署脚本自动打 `dev-<7位sha>` tag → GitHub Actions `images` 构建 → deploy → 钉 IP 复核；
  构建通常数分钟（`tail` 输出即可，别把大段日志全拉进上下文）。
- 测试服配置种子 `game.mahjong.tdh.rules` 是规范 4 键 JSON（`DEFAULT_TUIDAOHU_RULES_INPUT`），
  admin 页面会从 `/api/admin/config` 拿到解析后的完整规则对象。

## 6. 省 token 守则（用户明确要求）

- 新会话直接贴 §7 提示词开始；不要重读整个 `admin/app.js`（5000+ 行），只 `grep -n`/`sed -n` 看锚点区间。
- 规格/计划/审查记录写短、只写必要决策与判据；审查 subagent 明确限制工具调用次数与输出字数。
- 不要整段 `cat` 测试/日志；用 `grep -E "FAIL|Test Files|Tests "`、`tail -20`。
- 复用现有 `mj-*` CSS 类、`buildStructCard` 保存协议、`admin-rules-form.gate.test.ts` 提取模板；
  不要顺手重构四川麻将表单或其它 admin 模块。
- 只跑相关验证：`node scripts/verify-admin-static.mjs`、三个 admin probe、`npm -C packages/protocol test/lint`；
  不要因“保险”重跑全仓所有包。

## 7. 新会话可直接粘贴的启动提示词

```text
继续仓库 d:\project\fight-the-landlord 的「推倒胡后台规则配置结构化表单（方案 A）」任务。
先读 docs/superpowers/plans/2026-12-17-tdh-admin-rules-form-handoff.md（含目标、代码锚点、字段/范围、
载荷形状、测试判据、流程、部署与省 token 守则），严格按 docs/dev-process.md 流程执行：
spec（短）→ 独立设计对抗审查 → plan → 独立计划对抗审查 → TDD → 独立代码审查 → 相关验证 →
commit（末尾 Co-Authored-By: Claude Code <noreply@anthropic.com>）→ 推送 dev → 部署测试服（注意 handoff §5 的
gh/token 与工作区 AGENTS.md 不要提交）。注意节省 token：不要整读 admin/app.js，只 grep/sed 局部；
审查 subagent 限工具调用与输出长度；不要全仓重跑，只跑 handoff §3.3/§6 列出的验证。
完成后给我简短交付报告（改动、验证证据、commit、部署结果）。
```
