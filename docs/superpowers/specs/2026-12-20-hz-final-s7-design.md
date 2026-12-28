# 红中麻将 S7：客户端/后台/文档/conformance 收口设计

- 日期：2026-12-20
- 状态：v4（实现完成；已按设计/计划/代码审查修订）
- 上游总设计：`docs/superpowers/specs/2026-12-19-chengdu-hongzhong-exchange-design.md`（v4，重点 §4.2、§5.2、§7、§9、§10 S7 行、§11.3、§12、§13）
- 已完成：S1 骨架、S2 引擎、S3 交互、S4 useInClaims、S5 字牌副露、S6 exchangeable（基线 `b0bd12f`，已部署 `dev-b0bd12f`）
- 流程依据：`docs/dev-process.md`

## 1. 背景与目标

S1–S6 已交付红中变体全部引擎/协议/配置/后台表单/客户端核心交互。S7 是总设计最后一片：补齐客户端残余展示、后台文案与门禁、完整规则文档、conformance 新 slice 并全量验证。范围对账（按总设计 §7/§11.3 逐项）：

- 客户端已实现：两张卡/主题、`,按 variant` 规则摘要与静态 hz 摘要、`GameRuleDialog` 传 variant、`useClientConfig` 坏 `hz` 守卫、历史标签（含 hz）、`MahjongBoard` `isXlchFlow`/`hz`/`exchangeable`/`discardable`/`drawOnly`/红中副露/按钮、`MahjongMeld` 红中副露、`MahjongSettlement` 使用 `isXlchFlow`。S7 收口残余：
  1. `MahjongBoard.lackRecommendation` `counts[t.s]++` 对红中（`s=4`）写越界；但仅看推荐结果无外部差异，S7 抽出纯 helper `lackRecommendationOf(hand)`（只统计 `s<=2`）并直接单测锁定，Board 改为调用。
  2. `MahjongSettlement` 对 `rulesPreset='chengdu_hz'` 显示原始串，且 hz 变体无「红中」玩法标识；按 §4.1 修正。
  3. 客户端测试补 hz：规则弹层静态/动态、结算文案、历史标签、定缺推荐 helper。
  - **视觉样式/动画/提示（S3/S4 曾写「归 S7」）**：总设计 §7/§11.3 未定义新的视觉规范，现有 `mj-*` 组件与 S3–S6 最小门控已覆盖全部可交互状态与提示（缺门提示/选牌/claim/结算）；本片**不做**新视觉样式/动画/提示重设计（明确登记为不做，避免 S7 宣称存在未定义 UI 需求）。
- 后台：`HZ_RULES_FORM` 四组 15 字段/依赖/预设重置/门禁测试与 `admin-hz-rules-form-probe` 已完备；残余：分组 note 仍写「当前阶段配置仅落库」过时；`admin/app.js`、`verify-admin-static.mjs` 仍写 `S7 完成前禁止开启`，需逐句改为暗上线+发布顺序口径（种子仍 `enabled=false`）。
- 文档：`docs/games/mahjong.md` 只有 §8 S2–S6 摘要，缺完整红中变体章节；开闸文案需推进。
- conformance：`slice-39` 已覆盖六变体配置/170 键/种子暗上线；`mahjong-driver` 已用 `isXlchFlow`；缺红中真栈 slice。

## 2. 范围

### 2.1 做

- **客户端**
  - 新增 `apps/client/src/game/mahjong-lack-recommend.ts`：导出 `lackRecommendationOf(hand: readonly Tile[]): MahjongSuit | null`（从 Board 原算法迁出，仅统计 `s<=2`；手牌 <10 或三门最小并列/最小为 0 返回 null）；`MahjongBoard.vue` 调用它，不改变普通手牌推荐结果。
  - `MahjongSettlement.vue`：`isHz = isHongzhongVariant(variant ?? 'xzdd')`；hz 文案「红中血流成河」/「红中血战到底」；`rulesPreset='chengdu_hz'` → 「成都红中预设」；xzdd/xlch/tdh/sx 文案逐字不变；注释改 `isXlchFlow`。
  - 测试：新增 `mahjong-lack-recommend.test.ts`（含红中/3 红中/普通手牌/并列/不足 10 张）；`mahjong-board.test.ts` 保留 hz exchange/红中门控等既有覆盖（定缺推荐通过 helper 单测锁定）；`mahjong-settlement-xlch.test.ts` 补 hz 两变体 + 普通 xzdd/xlch/tdh/sx 回归；`history-mahjong.test.ts` 补 hz 两标签；`game-rule-dialog.test.ts` 补 hz 静态（xzdd_hz/xlch_hz 含 112 张/红中/血战或血流）与动态（`store.setMahjongRules('xzdd_hz', mahjongRulesClientView(DEFAULT_CHENGDU_HZ_RULES))`，断言 `【红中规则】`/`带红中：不可参与换三张`/`112 张` 且不含 `带红中：可参与换三张`；深改副本 `hz.hongzhong.exchangeable=true` 后断言 `带红中：可参与换三张` 且不含 `带红中：不可参与换三张`）。
- **后台**
  - `admin/app.js`：逐行整句重写红中文案：`HZ_RULES_FORM.groups[0].note` 改为已完成口径（含「红中/癞子/番型/副露/换三张等红中规则行为均已实现」，不含「当前阶段配置仅落库」）；红中相关帮助中所有 `默认暗上线；S7 完成前禁止开启`→`默认暗上线；开启须按发布顺序（先升级全部服务/网关/后台）`（不得产生重复「默认暗上线」）；971/1037 长句重写去掉「但…避免只开放部分能力」，加入 S7 已实现收口说明；1024/1090「S7 完成前禁止开启该变体」→「默认暗上线；开启须按发布顺序（先升级全部服务/网关/后台）」；966 注释同步；保留 S6 已实现锚点与默认 false。
  - `packages/protocol/src/mahjong/admin-hz-rules-form.gate.test.ts`：note 断言改 `toContain('红中/癞子/番型')` 且 `not.toContain('当前阶段配置仅落库')`；同步 `groups[0].note` 无残留。
  - `scripts/verify-admin-static.mjs`：断言 `app.includes('开启须按发布顺序')`、`app.includes('S7 已实现')`、`!app.includes('S7 完成前禁止开启')`（并加泛化 `!/完成前禁止开启/.test(app)` 兜底）、`!app.includes('当前阶段配置仅落库')`、`!app.includes('默认暗上线；默认暗上线')`（防机械替换重复）；保留 S6–S7/S5–S7/S3–S7 负断言与默认 false 检查（445/446 行）；注释同步。
- **文档**
  - `docs/games/mahjong.md`：
    - 新增 `## 3B. 红中变体（红中血战到底 / 红中血流成河）`（插在 `## 3A.` 之后、`## 4.` 之前）：112 张牌堆（108 数牌 + 4 红中 `{s:4,r:1}`）/发牌后 `60 牌墙`/34 位编码；流程（换三张 `exchangeable`、定缺忽略红中、红中不参与定缺/花猪、xzdd_hz 血战 / xlch_hz 血流）；`hz.hongzhong`/`hz.wildcard`/`hz.fan`/`hz.other` 四组 15 配置真值表、默认值（`discardable=true`、其余红中开关 false、`substituteLackSuit=false`、`allowOverFour=true`、`asWinningTile=true`、`useInClaims=false`、`effectivePatterns=true`、`sevenPairsWithWildcard=true`、`wildcardRoot=false`、`wildcardLongQiDui=false`、`goldenWaitMode='natural'`、`tingIncludesRedDragon=true`）；根/龙七对/金钩钓 `natural`/听牌口径；副露 `effectiveType/wildcardCount/claimedTile` 与 `effectiveType=31,wildcardCount=0`；交互（弃牌兜底/点炮胡/红中碰杠/抢杠/换三张）；后台 `HZ_RULES_FORM` 四组；暗上线/发布顺序/回滚。
    - §8 摘要补 `S7 已完成`；149/220/222/239/249（含 S5 段行 220）整句重写为 `默认暗上线，开启须按发布顺序（先升级全部服务/网关/后台）`（保留 S2–S6 既有锚点）。
  - `packages/shared/src/mahjong/doc-sync.test.ts`：5 处（S2/S3/S4/S5/S6）`toContain('S7 完成前禁止开启')` 改 `toContain('开启须按发布顺序')` + `not.toMatch(/完成前禁止开启/)`；保留既有 not `S6–S7`/`S5–S7`；新增 S7 锚点测试：`extractSection('## 3B.')` 非空且含 `112 张`/`60 牌墙`/四组标题 `红中相关` `癞子相关` `番型相关` `其余规则`/`默认无根`/`无龙七对`/`natural`/`effectiveType`/`wildcardCount`/`exchangeable=false`/`S7 已完成`/`开启须按发布顺序`，且 `not.toMatch(/完成前禁止开启/)`。
- **conformance**
  - 新增 `tools/conformance/src/slices/slice-42-mahjong-hz.ts`：
    - 导出 `hzRulesInput(exchangeable: boolean)`：每次调用深拷贝 `DEFAULT_CHENGDU_HZ_RULES_INPUT` 并设置 `hz.hongzhong.exchangeable`（不修改冻结常量）。
    - 配置快照/还原：`game.mahjong.enabled`、`game.mahjong.{xzdd_hz,xlch_hz}.{enabled,freeRoomEnabled,rules}`、`risk.predicate.sameIp/sameDevice`；try/finally 关闭客户端并还原所有键（规则按 JSON 深比较 GET 自证）。
    - 临时设置：谓词 false；两 rules 显式 PUT（`xzdd_hz` 使用 `hzRulesInput(true)` 验证非默认配置快照；`xlch_hz` 使用 `hzRulesInput(false)` 确保默认 `exchangeable=false`）；两变体 `freeRoomEnabled=true`、`enabled=true`、master true；等待配置广播 5s。
    - 每变体依次：`startMahjongRoom('S42A'/'S42B', { variant })` → matched/deal 断言：`view.variant===variant`、`state==='exchange'`、`hand.length=13`、`wallCount===60`、`cardCounts` 总 52、`mahjongRules.preset==='chengdu_hz'` 且 `hz` 存在、`xzdd_hz` 断言 `hz.hongzhong.exchangeable===true`、`xlch_hz` 断言 `===false`、`assertNoLeak` → `playMahjongToEnd(room, { stepTimeoutMs: ... })`（`xzdd_hz` 420_000、`xlch_hz` 600_000，避免 xlch 必打满整墙超 240s）→ `exchangeResultIsolationViolations`（lackViews 4、exchangePicks 4、违例 0）→ settlement `variant`/`rulesPreset==='chengdu_hz'`/零和/无 `exchangeResult`/`myPick` → 记录查询 `GET /api/records/mine?gameType=mahjong`（15s 轮询）：`gameType='mahjong'`、`variant===variant`、`ownHand.length===34`、seats=4、seats 无 hand/finalHand、无 rngSeed、无 exchangeResult/myPick。
    - 记录用本地 `MahjongRecordWire` 接口（含 `variant`、`ownHand`）。
  - `tools/conformance/src/lib/mahjong-driver.ts`：`playMahjongToEnd(room, options?: { stepTimeoutMs?: number })`（默认 `MAHJONG_STEP_TIMEOUT_MS`，旧调用零变化；用于 deadline 与超时错误文案）；`pickDiscardTile` 在 `isXlchFlow(view.variant) && 已胡 && lastDrawTile 是红中 && view.mahjongRules.hz?.hongzhong.discardable === false` 时，手牌存在非红中则打非红中、否则打红中（需 import `isRedDragon`；缺 `lastDrawTile`/非 hz/`discardable=true` 路径不变）；注释更新支持所有非默认变体。driver 单测需显式构造含 `hz.hongzhong.discardable=false` 的规则视图夹具。
  - `tools/conformance/src/run.ts` 注册 `slice-42-mahjong-hz`；`tools/conformance/package.json` 增加脚本；新增 `tools/conformance/test/slice-42-mahjong-hz.test.ts`（`hzRulesInput` 经 `parseMahjongRules` + `assertMahjongRulesVariant('xzdd_hz', parsed)` 往返、交换 true/false、默认常量不被修改）；`tools/conformance/test/mahjong-driver.test.ts` 补 hz 用例（红中不参与换三张、`xzdd_hz` 定缺/出牌、`xlch_hz` 已胡打摸牌、`discardable=false` 摸红中兜底、`stepTimeoutMs` 选项编译）。
  - `tools/conformance/baselines.json`：本机无 Docker 不跑真栈、不伪造回填；在 spec/台账登记「首次全序权威轮前必须回填 slice-40/41/42」（与 slice-40/41 先例一致）。
- **收口**：独立代码审查、全量验证、文档/spec/plan/台账完成记录、推送 dev、部署测试服；红中种子保持 `enabled=false`/`exchangeable=false`，不开启玩法。

### 2.2 不做

- 不改引擎/协议/规则/配置语义/迁移/队列/服务端业务逻辑；客户端仅做展示性收口（纯 helper + Settlement 文案），不新增视觉样式/动画/提示/计时器/布局；不改普通 `xzdd/xlch/tdh/sx`；不改 S2 oracle/性能/夹具；不做强制客户端版本机制；不提交 `AGENTS.md`；不改历史 spec/plan/台账段落；不开启红中变体。

## 3. 决策表

| # | 决策 | 结论 |
|---|---|---|
| D1 | 定缺推荐纯函数 | 新增 `apps/client/src/game/mahjong-lack-recommend.ts` 的 `lackRecommendationOf`，显式仅按 `0/1/2` 三门计数（红中忽略）；Board 调用；单测用「3 红中 + 10 数牌」夹具（去红中仍 ≥10 张，避免误触 `<10` 分支）锁定推荐输出，`s<=2` 过滤作为实现/审查约定并直接单测红中/普通/并列/最小 0/不足 10 张。 |
| D2 | Settlement hz 文案 | `isHz = isHongzhongVariant(variant ?? 'xzdd')`；`isHz` → `isXlch ? '红中血流成河' : '红中血战到底'`，否则 `isXlch ? '血流成河'`；preset `chengdu_hz`→`成都红中预设`、`chengdu`→`成都预设`、其余原样；endText 继续 `isXlchFlow`；补普通变体回归断言。 |
| D3 | 规则弹层测试 | 无生产改动；动态用 `store.setMahjongRules('xzdd_hz', mahjongRulesClientView(...))`（非 partial `setClientConfig`）；静态分别测 xzdd_hz/xlch_hz。 |
| D4 | 后台文案/门禁 | 逐句重写（禁止机械全局替换）：HZ note 已实现口径；所有 `S7 完成前禁止开启` 变体改成 `默认暗上线；开启须按发布顺序（先升级全部服务/网关/后台）`，长句补 S7 已实现收口；protocol gate/verify-admin-static 同步并加无重复/无旧 note 断言；种子/默认值不动。 |
| D5 | 文档/锚点 | 新增 §3B 完整章节；§8 149/222/239/249 整句重写并补 `S7 已完成`；doc-sync 5 处旧门禁断言改 `开启须按发布顺序` + not 旧门禁，新增 §3B 完整锚点；历史文档不动。 |
| D6 | conformance slice-42 | 两变体各一局免费匹配 4 真人；显式 PUT 两 rules（xzdd_hz true / xlch_hz false）与开关；断言 view 规则快照具体值、60 牌墙、34 位记录、exchange 隔离、结算零和；`playMahjongToEnd` 增可选 stepTimeoutMs（240s 默认零变化；xzdd_hz 420s / xlch_hz 600s）；`finally` 关闭客户端并还原/GET 自证；真栈本机无 Docker 不跑，登记偏差与 baselines 待回填。 |
| D7 | driver hz 兜底 | `pickDiscardTile` 对 hz `discardable=false` + `xlch` 已胡摸红中补非红中/仅红中兜底（M4）；`pickExchangeTiles` 红中不入选（已有）补单测；注释同步非默认变体支持。 |
| D8 | 全量验证 | protocol build/test/lint；shared build/test/lint（含 doc-sync）；game-service test/lint；config-service test/lint；room-service test/lint；user-service test/lint（已知 2 auth bcrypt 环境失败区分）；api-gateway test/lint；client test/lint（已知 app-endpoint `.mjs` 失败区分）；conformance build/test/lint；`verify:admin` + config-tabs/mahjong-rules/tdh-rules/hz-rules 四探针。无 pnpm 用 `npm -C`。 |

## 4. 实现设计

### 4.1 客户端
- `mahjong-lack-recommend.ts`：
```ts
export function lackRecommendationOf(hand: readonly Tile[]): MahjongSuit | null {
  if (hand.length < 10) return null;
  const counts = [0, 0, 0];
  for (const t of hand) if (t.s <= 2) counts[t.s] += 1;
  // 原逻辑：唯一最小且 >0 返回该门，否则 null
}
```
- `MahjongSettlement.vue`：
```ts
import { isHongzhongVariant, isXlchFlow, ... } from '@fight-the-landlord/protocol';
const isHz = computed(() => isHongzhongVariant(props.settlement.variant ?? 'xzdd'));
// rulesSummary:
if (isHz.value) parts.push(isXlch.value ? '红中血流成河' : '红中血战到底');
else if (isXlch.value) parts.push('血流成河');
...
if (r.rulesPreset === 'chengdu') parts.push('成都预设');
else if (r.rulesPreset === 'chengdu_hz') parts.push('成都红中预设');
else if (r.rulesPreset && r.rulesPreset !== 'tuidaohu' && r.rulesPreset !== 'shanxi') parts.push(r.rulesPreset);
```
- 测试见 §2.1。

### 4.2 后台
- admin 文案逐行改写；protocol gate/verify-admin-static 断言见 §2.1；保持 `HZ_RULES_FORM.defaults.hongzhong.exchangeable=false`/`enabled:false`。

### 4.3 文档
- 新 §3B 内容按 §2.1 列项；§8 门禁整句重写；doc-sync 5 处旧断言 + 新 S7 测试。

### 4.4 conformance
- slice-42 结构：`snapshotConfig` → try { set predicates/switches/rules → sleep 5000 → runVariant('xzdd_hz', ...) → runVariant('xlch_hz', ...) } finally { close clients; restore booleans/rules; GET verify }。
- helper `hzRulesInput` 深拷贝默认；`runVariant` 用前面 §2.1 断言；`waitMahjongRecord` 本地实现（15s 轮询）。
- driver 增加可选 timeout 与 hz 兜底；注册 run.ts/package.json；单测见 §2.1。

## 5. 测试判据

- protocol：admin gate 测试更新并通过；全量 protocol tests + lint。
- shared：doc-sync 更新+S7 新锚点通过；全量 shared tests + lint。
- client：新增 helper/Settlement/History/GameRuleDialog hz 测试通过；全量 client tests + vue-tsc lint。
- admin：verify-admin-static 新断言 + 4 探针全通过。
- conformance：build/test/lint 通过（新增 slice-42 注册、helper/driver 单测）；真栈未跑登记。
- 服务端回归：game-service/config-service/room-service/user-service/api-gateway 全量或按已知环境失败区分记录。
- 不回归 S1–S6、普通变体、S2 oracle/性能（若跑 shared 全量通过）。

## 6. 错误处理与边界

| 场景 | 处理 |
|---|---|
| 红中在定缺推荐 | helper 忽略 `s>2`，不污染计数；红中不参与推荐 |
| hz 结算 | `chengdu_hz`→成都红中预设；hz 标识红中血战/血流；普通变体文案逐字不变 |
| 规则弹层旧/缺配置 | 回退静态 hz 摘要（112 张/红中）；动态缺 hz 不抛 |
| 后台旧 note/门禁 | 逐句重写；verify 负断言旧 note/旧门禁/重复默认暗上线；保留默认 false |
| conformance 中断 | finally 关闭客户端、还原布尔/规则/谓词并 GET 逐键自证 |
| conformance 自定义规则 | 显式 PUT 两变体 rules 并断言 view 具体字段；不依赖快照恰好默认 |
| 无 Docker | 不伪造真栈；编译/单测/lint + 登记者偏差/baselines 待回填 |
| 发布门禁 | 种子暗上线；文档/admin 说明先升级全部服务/网关/后台再开启；回滚先关变体 |

## 7. 风险

1. 后台/文档门禁多处替换：逐行整句改写并 grep 确认现行文档无 `S7 完成前禁止开启`/`当前阶段配置仅落库` 残留；历史 docs 不改。
2. doc-sync 5 处旧断言 + 新锚点：锚点选旧文不存在的完整短语，避免宽泛假绿。
3. conformance slice-42 真栈不可本机验证：结构按 slice-36/40/41 既有模式，编译/单测/lint 锁定；真栈与 baselines 回填留 CI 权威轮并登记。
4. 客户端 helper 抽取：保持普通手牌推荐逐字一致（并列 null/0 null/<10 null）；测试同时锁普通回归。
5. 不开启玩法：默认种子/开关保持 false；测试自定义规则仅临时 PUT 并还原。

## 8. 涉及文件

- client：新增 `apps/client/src/game/mahjong-lack-recommend.ts`、`apps/client/test/mahjong-lack-recommend.test.ts`；改 `apps/client/src/components/table/mahjong/MahjongBoard.vue`、`apps/client/src/components/MahjongSettlement.vue`、`apps/client/test/{mahjong-settlement-xlch,history-mahjong,game-rule-dialog}.test.ts`
- admin/docs：`admin/app.js`、`scripts/verify-admin-static.mjs`、`packages/protocol/src/mahjong/admin-hz-rules-form.gate.test.ts`、`docs/games/mahjong.md`、`packages/shared/src/mahjong/doc-sync.test.ts`
- conformance：新增 `tools/conformance/src/slices/slice-42-mahjong-hz.ts`、`tools/conformance/test/slice-42-mahjong-hz.test.ts`；改 `tools/conformance/src/lib/mahjong-driver.ts`、`tools/conformance/src/run.ts`、`tools/conformance/package.json`、`tools/conformance/test/mahjong-driver.test.ts`
- 流程：本 spec、`docs/superpowers/plans/2026-12-20-hz-final-s7.md`、`docs/superpowers/plans/deviation-ledger.md`

## 9. 审查记录

### 9.1 设计对抗审查 v1（独立 reviewer，2026-12-20）

结论：无阻断；6 高 + 5 低已并入 v2：

| 级别 | 编号 | 发现 | 处置 |
|---|---|---|---|
| 高 | H1 | 客户端「完整交互」范围与 S3–S6 遗留未对账 | §1 逐项对账 §7/§11.3，明确 S7 收口项与不做视觉重设计；§2.2 措辞修正为仅展示性收口 |
| 高 | H2 | Board 定缺推荐改前后可观测结果相同，测试假绿 | D1/§4.1 抽纯 helper `lackRecommendationOf`（忽略 `s>2`）并直接单测红中/3 红中等 |
| 高 | H3 | admin 机械替换产生重复默认暗上线/病句；缺 verify 负断言 | D4/§2.1 逐句重写 + verify 加 `!旧门禁`/`!仅落库`/`!重复默认暗上线`/`S7 已实现` 断言 |
| 高 | H4 | doc-sync 实为 5 处非 4 处；锚点需完整短语；勿写死用例数 | D5/§2.1 明列 5 处（S2–S6），§3B 锚点用 `112 张`/`60 牌墙`/四组标题等，不写死测试数 |
| 高 | H5 | 全量验证缩水漏服务端/探针/顺序 | D8/§5 列全量命令顺序（protocol build→shared build→各包 test/lint→client→conformance→admin static+4 探针） |
| 高 | H6 | conformance slice-42 假绿/还原/记录类型/helper 签名/baselines | D6/§2.1 显式 PUT 两 rules 并断言具体 exchangeable 值；关闭客户端后 finally 还原+GET 自证；本地 record 接口加 variant；helper 签名统一 `hzRulesInput(exchangeable:boolean)` 并 parse 单测；登记 baselines 待权威轮回填 |
| 低 | M1 | GameRuleDialog 动态测试注入方式 | D3 用 `store.setMahjongRules` 并断言 `【红中规则】`/exchangeable 文案 |
| 低 | M2 | docs §8 整句重写/保留旧锚点/历史不改 | D5 整句重写并保留 S2–S6 锚点 |
| 低 | M3 | Settlement 普通变体回归未列 | D2/§2.1 补 xzdd/xlch/tdh/sx 逐字回归断言 |
| 低 | M4 | driver hz discardable=false 已胡摸红中可能非法出牌 | D7 补 driver 非红中兜底/仅红中兜底 + 单测 |
| 低 | M5 | hzRulesInput 深拷贝/等待 5s/verify 注释/措辞 | §2.1 D6/D7/§4.4 明确；verify 注释同步 |

### 9.2 计划对抗审查 v1（独立 reviewer，2026-12-20）

结论：无阻断；2 高 + 4 低已并入 plan/spec v3：

| 级别 | 编号 | 发现 | 处置 |
|---|---|---|---|
| 高 | H1 | 文档 §8 漏第 5 处旧门禁（220 行 S5 段） | D5/§2.1 明确 149/220/222/239/249 五行整句重写；doc-sync 用 `not.toMatch(/完成前禁止开启/)` 泛化负断言；Task3 grep 覆盖 |
| 高 | H2 | `toContain('可参与换三张')` 被 `不可参与换三张` 子串假绿 | D3/§2.1 改用完整短语 `带红中：可参与换三张` 且 not `带红中：不可参与换三张` |
| 低 | L1 | 定缺 helper 测试对 `s<=2` 无判别力且去红中后可能 <10 | D1/§2.1 夹具用 3 红中+10 数牌，显式仅按三门计数并锁定输出 |
| 低 | L2 | driver hz 兜底读取路径/夹具未写实 | D7/§2.1 明确 `view.mahjongRules.hz?.hongzhong.discardable === false`、`isRedDragon`、`stepTimeoutMs` 用于错误文案、单测显式 hz 规则夹具 |
| 低 | L3 | 探针依赖 protocol dist；baselines 40/41/42 待回填 | Task2 先 `npm -C packages/protocol run build`（或 root verify 脚本）；§2.1/Task5 登记 40/41/42 待权威轮回填 |
| 低 | L4 | §3B 插入位置/verify 泛化负断言/admin 默认 false 断言保留 | D5/§2.1 明确插在 §3A 后 §4 前；verify 加 `!/完成前禁止开启/` 泛化断言并保留 445/446 默认 false 检查 |

### 9.3 代码审查（独立 reviewer，2026-12-20，`b0bd12f..f19ac91`，修复 `00cd669`）

结论：无 Critical / Important；5 项 Minor（部分修复/登记）：

| 级别 | 编号 | 发现 | 处置 |
|---|---|---|---|
| 次要 | M1 | driver hz `discardable=false` 兜底仅覆盖 xlch 已胡摸红中；非已胡 hand[0] 仍可能出红中非法；注释旧 | 已修复：非已胡/全部 hz 路径均优先非红中、仅红中兜底；注释同步 |
| 次要 | M2 | 缺 xzdd_hz 定缺/出牌动作与 stepTimeoutMs 显式单测 | 已补 driver 单测（xzdd_hz exchange/lack/兜底 + playMahjongToEnd 可选参数类型） |
| 次要 | M3 | slice-42 未断言终局视图无 exchangeResult；restore/客户端失败路径 | 已补 finalViews 无 exchangeResult 断言；客户端关闭/还原由 finally 保证，restore 异常向调用方抛出 |
| 次要 | M4 | plan Spec 版本仍 v2；docs §3B effectivePatterns 细节 | 已同步 plan v3、docs 补 `hasTerminalTile`/七对独立控制说明；baselines 40/41/42 在完成记录/台账登记待权威轮回填 |
| 次要 | M5 | helper 单测对 `counts[t.s]++` 越界写法判别力有限 | 登记：spec D1 已明示测试锁输出 + helper 显式三门过滤；不增加对内部实现的脆弱断言 |

### 9.4 完成记录（2026-12-20）

- 提交/验证/边界见 S7 plan 完成记录；基线 `b0bd12f`（S6）。红中两变体种子/默认配置保持 `enabled=false`、`exchangeable=false`；未开启玩法；未提交 `AGENTS.md`；conformance 真栈因本机无 Docker 未跑（已登记）。
