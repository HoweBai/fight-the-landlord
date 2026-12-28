# 红中麻将玩法 S1：变体接入与规则配置契约 实现计划

> 注（2026-12-20）：S1 读侧/运行期硬闸已由 S2 收口提交 `10c49e1` 移除；本文件保留为历史计划记录。

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 全平台识别 `xzdd_hz` / `xlch_hz` 两个红中麻将变体及 `chengdu_hz` + `hz` 规则配置（S1 硬闸：默认关闭且强制不可开启），为 S2 癞子引擎提供契约与骨架。

**Architecture:** 协议层新增变体与流程辅助、`hz` 四组规则对象/解析/客户端视图；配置层新增两变体各 11 键与迁移（enabled=false）；服务端/客户端/后台/文档/静态闸/conformance 按变体清单接线。S1 通过读侧/运行期硬闸拒绝开启红中变体（防未完成引擎崩溃），S2 完成后移除闸门。

**Tech Stack:** TypeScript monorepo（pnpm workspace，本机用 `npm -C <pkg>` 运行脚本）、Vitest、NestJS、uni-app Vue3、admin 原生 JS。

**Spec:** `docs/superpowers/specs/2026-12-19-chengdu-hongzhong-exchange-design.md`（v4）

## Global Constraints

- 普通 `xzdd`/`xlch`/`tdh`/`sx` 的默认规则、规则 JSON 形状、牌堆 108 张、编码 27 位、客户端卡片/行为零变化。
- `xzdd_hz`/`xlch_hz` ⇔ `preset='chengdu_hz' && hz` 必须在配置写入、配置读取、客户端视图、房间开局、会话建局全部强制。
- 新变体种子：`enabled=false`、三场次/补位/`sbrGoldEnabled=false`、`entryMultiplier=10`、`rakePercent=0`、`rules=DEFAULT_CHENGDU_HZ_RULES_INPUT`、档位默认四档。
- 配置键全量 148 → 170；变体/卡片/客户端 `/api/config variants`/admin 域顺序统一为 `['xzdd','xlch','xzdd_hz','xlch_hz','tdh','sx']`；`CONFIG_KEYS` 末尾追加两变体各 11 键。
- S1 硬闸（S2 完成后移除）：`config-service` 输出 hz 变体 `enabled=false`；`room-service` `mahjongVariantEnabled(hz)` 强制 false（match/rooms/message.router 全部走该闸 12012）；`game-service` `MahjongRuntime.create` 与 shared `createMahjongSession` 对 hz 变体抛 `Error('红中玩法暂未开放')`（防未实现 view/hu 被开启）。
- 红中 `{s:4,r:1}`；hz 变体记录/协议手牌编码 34 位，普通变体 27 位。
- 每个任务：先写失败测试 → 跑红 → 最小实现 → 跑绿 → 提交（commit 末尾 `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`）。
- **构建纪律**：`protocol`/`shared` 的 `main/types` 指向 `dist`；下游包测试/tsc 读 dist。Task 5 后 `npm -C packages/protocol run build`；Task 6 后 `npm -C packages/protocol run build && npm -C packages/shared run build`；Tasks 7–11 开始前也确保两者已 build。
- 不本任务无关重构；不触碰工作区已有的 `AGENTS.md` 修改。

## Review Focus

- 普通变体的规则 JSON / 客户端视图 / 配置键顺序/断言不能因新字段漂移。
- `parseConfigValue` 必须拒绝跨变体规则（`xzdd.rules` 写 `chengdu_hz`、`xzdd_hz.rules` 写 `chengdu`/`shanxi`/`tdh`）。
- 新变体缺键必须回落 `DEFAULT_CHENGDU_HZ_RULES_INPUT`（112 张默认），不能回落 chengdu（108 张）；`{}`/`hz:null` 在 hz 变体写入端按 `preset` 缺省拒绝（或明确测试固定）。
- 迁移幂等/回滚键集 22；既有迁移测试的种子计数一致。
- 客户端两套新 theme token 唯一，卡片顺序与现有 exact 断言同步；坏 `hz` 守卫明确（建议基础视图保留、删除坏 `hz` 字段）。
- 服务端 `PdkStartFailureReason`/队列正则/标签/metrics/admin 静态闸/conformance slice-39 不能漏新变体；旧客户端/旧网关行为不变。
- S1 硬闸：即使 DB/配置里 hz `enabled=true`，配置输出/房间/匹配/开局仍拒绝，测试锁定。

---

### Task 1: 协议变体、流程辅助与跨包类型同步

**Files:**
- Modify: `packages/protocol/src/mahjong/variant.ts`
- Modify (类型同步): `packages/room-service/src/rooms/rooms.start.ts`（`PdkStartFailureReason` 加 `xzdd_hz_off`/`xlch_hz_off`）、`apps/client/src/pages/history/history.vue`（`MAHJONG_VARIANT_LABEL` 加两值）
- Test: `packages/protocol/src/mahjong/variant.test.ts`、`sx-protocol.test.ts`、`tdh-protocol.test.ts`

**Interfaces:**
- Produces:
```ts
export const MAHJONG_VARIANTS = ['xzdd','xlch','xzdd_hz','xlch_hz','tdh','sx'] as const;
export type MahjongFlow = 'xzdd' | 'xlch' | 'tdh' | 'sx';
export function isSichuanVariant(v: MahjongVariant): boolean; // xzdd/xlch/xzdd_hz/xlch_hz
export function isHongzhongVariant(v: MahjongVariant): boolean; // xzdd_hz/xlch_hz
export function mahjongFlowOf(v: MahjongVariant): MahjongFlow;
export function isXlchFlow(v: MahjongVariant | undefined): boolean;
```
- `MAHJONG_VARIANT_LABELS` 加 `xzdd_hz: '红中血战到底'`, `xlch_hz: '红中血流成河'`。

- [ ] Step 1: 在 `variant.test.ts` 加完整真值表断言：六值顺序、两标签、`isSichuanVariant`（四真 tdh/sx 假）、`isHongzhongVariant`（仅两 hz）、`mahjongFlowOf`（hz 映射基础流程，tdh/sx 自身）、`isXlchFlow`（xlch/xlch_hz true，其余/undefined false）。同步 `sx-protocol.test.ts:36`、`tdh-protocol.test.ts:15` 精确六值顺序；`grep -rn "toEqual(\['xzdd'" packages apps tools` 确认无其它旧数组。
- [ ] Step 2: 运行 `npm -C packages/protocol test -- src/mahjong/variant.test.ts` 确认红。
- [ ] Step 3: 实现 variant.ts；同步 `PdkStartFailureReason` 与 `history.vue` 标签使全仓类型编译通过；`npm -C packages/protocol run build`。
- [ ] Step 4: `npm -C packages/protocol test` 通过；`npm -C packages/room-service run lint`、`npm -C apps/client run lint`（如可先只验证类型）通过。
- [ ] Step 5: Commit `feat(protocol): 新增红中血战/血流变体标识与流程辅助`。

### Task 2: `hz` 规则对象与解析

**Files:**
- Create: `packages/protocol/src/mahjong/hz-rules.ts`
- Modify: `packages/protocol/src/mahjong/index.ts`、`rules.ts`、`sx-rules.ts`（保持 sx 导出）
- Test: `packages/protocol/src/mahjong/hz-rules.test.ts`（新）

**Interfaces:**
- Produces:
```ts
export interface HzRulesConfig { hongzhong; wildcard; fan; other } // 字段/默认见 spec §4.1/4.2
export const DEFAULT_HZ_RULES: Readonly<HzRulesConfig>;
export function parseHzRules(input: unknown): HzRulesConfig;
export const DEFAULT_CHENGDU_HZ_RULES: Readonly<MahjongRulesConfig>;
export const DEFAULT_CHENGDU_HZ_RULES_INPUT: Readonly<MahjongRulesConfig>;
// MahjongPreset 增加 'chengdu_hz'
// mahjongRulesPreset('chengdu_hz') 返回 DEFAULT_CHENGDU_HZ_RULES 克隆
export function assertMahjongRulesVariant(variant: MahjongVariant, rules: { preset?: string; sx?: unknown; hz?: unknown }): void;
```
- `parseMahjongRules` chengdu_hz 分支：`preset:'chengdu_hz'` 允许 `TOP_KEYS`+`hz`，缺省 `hz` 补默认、存在则 `parseHzRules`；普通 chengdu/sbr 拒绝 `hz`/`preset='chengdu_hz'`；tdh/shanxi 严格分支保持；`{}`/`hz:null`：`{}` 缺省 preset=chengdu 对 hz 变体被 `assertMahjongRulesVariant` 拒绝，`hz:null` 在 chengdu_hz 分支抛 `ProtocolError`。
- `assertMahjongRulesVariant` 全变体：`xzdd_hz/xlch_hz ⇔ preset==='chengdu_hz' && hz!==undefined`；其它变体拒绝 chengdu_hz/hz；保留 sx 校验。

- [ ] Step 1: 写 `hz-rules.test.ts`：默认值逐字段、部分 hz 合并默认、未知键/非 bool/非法枚举/hz:null 拒绝、依赖校验（`discardMeldable&&!meldable`、`discardHuable&&(!discardable||!asWinningTile)`、`discardMeldable&&!discardable`）、`parseMahjongRules({preset:'chengdu_hz'})` 等于 `DEFAULT_CHENGDU_HZ_RULES`、完整 JSON 往返、`parseMahjongRulesSnapshot(DEFAULT_CHENGDU_HZ_RULES_INPUT)` 往返、`mahjongRulesPreset('chengdu_hz')` 等于默认、`assertMahjongRulesVariant` 全变体正反（含 `{}` 对 hz 拒绝、xzdd 写 hz 拒绝、hz 写 chengdu/sbr/tdh/shanxi 拒绝）。
- [ ] Step 2: 确认红。
- [ ] Step 3: 实现 hz-rules.ts/导出/解析分支/`mahjongRulesPreset` 分支/assert 扩展；调整既有测试（如 `sx-protocol.test.ts`）。
- [ ] Step 4: `npm -C packages/protocol test` 通过；`npm -C packages/protocol run build`。
- [ ] Step 5: Commit `feat(protocol): 新增 chengdu_hz 预设与 hz 四组可配置规则`。

### Task 3: 规则客户端视图与摘要

**Files:**
- Modify: `packages/protocol/src/mahjong/client-view.ts`、`rule-summary.ts`
- Test: `client-view.test.ts`、`rule-summary.test.ts`

**Interfaces:**
- `MahjongRulesClientView` 加 `hz?: HzRulesConfig`；`mahjongRulesClientView` 对 chengdu_hz 深拷贝输出；普通视图键集不变。
- 新增 `MAHJONG_XZDD_HZ_RULE_SUMMARY`、`MAHJONG_XLCH_HZ_RULE_SUMMARY`；`buildMahjongRuleSummary` 对 hz 变体动态段（112 张、hz 配置状态、顶层规则）；`buildMahjongRuleSummaryCompact` 对 hz 变体输出红中/万能癞子等标签；普通输出不变。

- [ ] Step 1: 写测试：普通 view 精确键集不含 hz；hz view 含 hz 深拷贝；摘要含「112 张」「带红中」及配置项文案；普通摘要快照不变；compact hz 含红中、普通不含。
- [ ] Step 2: 确认红。
- [ ] Step 3: 实现；同步受影响旧断言。
- [ ] Step 4: `npm -C packages/protocol test` 通过；`npm -C packages/protocol run build`。
- [ ] Step 5: Commit `feat(protocol): 客户端规则视图与摘要支持红中变体`。

### Task 4: 配置键 170 与 `parseConfigValue` 变体闭环

**Files:**
- Modify: `packages/protocol/src/config.ts`
- Test: `packages/protocol/src/config.test.ts`、`sx-protocol.test.ts`、`tdh-protocol.test.ts`

**Interfaces:**
- `CONFIG_KEYS` 末尾追加 `xzdd_hz`/`xlch_hz` 各 11 键 → 170；`GAME_BOOLEAN_KEYS` 补 14 bool、`GAME_RAKE_KEYS` 2、`GAME_ENTRY_MULTIPLIER_KEYS` 2。
- `parseConfigValue`：
  - `game.levels.mahjong.{xzdd_hz,xlch_hz}` → `parseBaseScoreLevels`；
  - 所有 `game.mahjong.<v>.rules` 按 key 中变体调用 `assertMahjongRulesVariant(v, parsed)`（先 parse，再 assert；sx 保留原特判文案或统一）；注意 `game.mahjong.xzdd_hz.rules` 写入 `{}` 会 parse 成 chengdu 后被 assert 拒绝。
- `ClientGameConfig.variants` 类型加 `xzdd_hz`/`xlch_hz`。

- [ ] Step 1: 测试：`CONFIG_KEYS` 长度 170、新键取末尾、bool/rake/multiplier/levels 正反、rules 变体交叉拒绝、普通 xzdd/xlch/tdh/sx 原合法值仍通过；更新旧 148 精确断言。
- [ ] Step 2: 确认红。
- [ ] Step 3: 实现。
- [ ] Step 4: `npm -C packages/protocol test` 通过；`npm -C packages/protocol run build`。
- [ ] Step 5: Commit `feat(protocol): 配置键扩展至六变体 170 键并强制规则预设互斥`。

### Task 5: 协议校验模式与记录宽度依据

**Files:**
- Modify: `packages/protocol/src/validate.ts`
- Test: `packages/protocol/src/mahjong/variant.test.ts`/`mahjong.test.ts` 新增

**Interfaces:**
- `assertTile` 三模式：`sichuan`（s<=2）、`sichuan+redDragon`（数牌或精确 `{s:4,r:1}`）、`all`；
  视图/结算按变体：tdh/sx→all；xzdd_hz/xlch_hz→sichuan+redDragon；xzdd/xlch→sichuan；覆盖手牌/`lastDrawTile`/discards/revealedHands/`huTile`/declareTingTiles/huInfos/claimsForMe 中 tile。`exchange` 形状暂保持原状（S6 放宽）。
- `revealedHands[].huTile` 真正 `assertTile`。

- [ ] Step 1: 写正反测试：hz 含红中通过、含风/发/白拒绝；普通四川红中拒绝；tdh/sx 红中通过；`huTile` 非法被拒。
- [ ] Step 2: 确认红。
- [ ] Step 3: 实现。
- [ ] Step 4: `npm -C packages/protocol test` 通过；`npm -C packages/protocol run build`。
- [ ] Step 5: Commit `feat(protocol): 按变体校验红中牌`。

### Task 6: 共享牌规则/牌堆/会话/记录与安全门控

**Files:**
- Create: `packages/shared/src/mahjong/wildcard.ts`
- Modify: `packages/shared/src/index.ts`（barrel 导出 wildcard）、`packages/shared/src/mahjong/{deck,session,exchange,lack,features,ting,actions,settle}.ts`（最小安全/flow helper/红中计数安全）、`packages/shared/src/mahjong/rules.ts`（re-export hz 新符号）
- Modify: `packages/game-service/src/games/mahjong/{record,runtime,view}.ts`、`packages/user-service/src/rpc/record.rpc.controller.ts`
- Test: `packages/shared/src/mahjong/{wildcard,deck,session,exchange,lack,ting}.test.ts`、`packages/game-service/test`、`packages/user-service/test/record-mahjong-write.test.ts`

**Interfaces:**
- `wildcard.ts` 导出 spec §6.1 全部 helpers（`RED_DRAGON_TILE`、`hzRulesOf`、`wildcardTileOf`、`isWildcardTile`、`splitWildcards`、`allowedSubstituteTypes`、`deckTilesForRules`、`wallSizeForRules`）；经 `packages/shared/src/index.ts` 导出。
- `dealMahjong(random, testWall?, rules?)`：hz rules 112 张/60 牌墙；旧调用默认 108；`MAHJONG_WALL_AFTER_DEAL` 保留 56。`createMahjongSession` 调用 `assertMahjongRulesVariant(variant, rules)`；**S1 硬闸**：hz variant 抛 `Error('红中玩法暂未开放')`（S2 移除）。
- `suitCounts` 忽略 s>2；`presentSuits`/`autoLackSuit`/`autoExchangePick` 在含红中手牌安全。
- flow helper 替换（`actions.ts`/`settle.ts`/`session.ts`/`view.ts` 中对 `variant==='xlch'` 的判断改 `isXlchFlow`，保持普通行为不变）。
- `ting.ts` 对含红中手牌不抛错（拆分天然/红中或过滤 s>2；S1 可先返回空 waits）；`view.ts claimsForMe` 用 34 统计但排除红中暗杠候选，不抛错；`record.ts` `handTypes` 对 hz 变体 34；`runtime.ts` 始终 `assertMahjongRulesVariant` 且对 hz variant 抛 S1 硬闸错误（在创建 session 前）。
- `user-service` `handLength` 按 `isHongzhongVariant(handVariant)` 34；错误文案更新为新变体列表并同步 `record-mahjong-write.test.ts:499`。
- 不实现 `huDecompositions` 癞子参数/癞子分解（S2）。

- [ ] Step 1: 写测试：wildcard helpers 合法/默认；deck 112/60 vs 108/56、testWall 长度校验；`createMahjongSession` hz 抛 S1 硬闸错误（且缺 rules/错 preset 也抛）；`dealMahjong` hz 直接测试 112/60；suitCounts/presentSuits/autoExchangePick 4 红中安全；flow helper 回归；ting/view 含红中不抛错且无红中暗杠候选；record 34 位、user-service 接受 hz 34/拒绝 27/文案更新。
- [ ] Step 2: 确认红。
- [ ] Step 3: 实现。
- [ ] Step 4: `npm -C packages/shared test`、`npm -C packages/protocol run build`、`npm -C packages/shared run build`、`npm -C packages/game-service test`、`npm -C packages/user-service test` 通过。
- [ ] Step 5: Commit `feat(shared): 红中牌规则与112张牌堆/34位记录骨架`。

### Task 7: config-service 迁移与 `/api/config` 六变体

**Files:**
- Create: `packages/config-service/src/migrations/1799500000000-MahjongHzConfig.ts`
- Modify: `packages/config-service/src/config/client-config.controller.ts`、迁移索引/测试/`packages/config-service/test/helpers/config-probe.ts`
- Test: config-service `client-config.test.ts`、`admin.controller.test.ts`、`platform-config.service.test.ts`、`migration.test.ts`、probe 等精确断言

**Interfaces:**
- 迁移 up 写 22 键（默认见 Global Constraints），`INSERT IGNORE` 幂等，version=max(全表,1)；down 删 22 键。
- `client-config.controller`：`readMahjongVariant` 遍历 `MAHJONG_VARIANTS`，hz 倍率读自身键缺省/坏值 10，**S1 硬闸**：hz 变体 `enabled` 输出恒 false；`readMahjongRules` 对所有变体 `assertMahjongRulesVariant`，hz 缺键用 `DEFAULT_CHENGDU_HZ_RULES_INPUT`（读 `byKey` 无 key 时返回默认客户端视图？与 sx 一致：缺键不下发视图，但测试按规则；按 spec 缺键默认 hz；实现 `readMahjongRules` 对 hz 缺键可返回默认 hz view 或遵循现有缺键不下发——需与 spec §5.1 一致：hz 缺键使用默认 hz 规则，因此读取侧可返回默认 view）。`variants` 六槽按全局顺序；顶层镜像仍 xzdd。
- 迁移种子测试/probe 148→170。

- [ ] Step 1: 更新/写测试：迁移 key 清单 22/默认值/幂等/down；`/api/config` 六 variants 精确顺序、hz 缺键倍率 10/规则默认 hz、hz enabled=true 配置下输出仍 false（硬闸）、xzdd/xlch 原视图不变；更新种子计数 170 及精确测试。
- [ ] Step 2: 确认红。
- [ ] Step 3: 实现（先前置 `npm -C packages/protocol run build`）。
- [ ] Step 4: `npm -C packages/config-service test` 通过。
- [ ] Step 5: Commit `feat(config-service): 红中变体配置种子与六变体客户端配置`。

### Task 8: room-service 规则缓存/队列/开关/硬闸接线

**Files:**
- Modify: `packages/room-service/src/config/config-cache.service.ts`、`match/match.service.ts`、`rooms/rooms.start.ts`、`rooms/rooms.service.ts`、`gateway/message.router.ts`、`currency/settle.service.ts`、`currency/robot-funding.ts`、`metrics/room.metrics.ts`、`test/helpers/config-cache.stub.ts`、相关测试
- Test: room-service tests

**Interfaces:**
- `mahjongRules(v)`：`sx` 保持特判；`xzdd_hz/xlch_hz` 缺键返回 `parseMahjongRules(DEFAULT_CHENGDU_HZ_RULES_INPUT)`、存在则 parse 并 `assertMahjongRulesVariant(v, parsed)`；**所有变体**解析后统一 `assertMahjongRulesVariant`（普通变体写 chengdu_hz/hz 被拒；hz 写 chengdu/sbr/tdh/shanxi 被拒）；`rooms.start`/`rooms.service.create` 在传给 game.start 前再断言。
- `mahjongSbrGoldEnabled(v)`：四川系（xzdd/xlch/xzdd_hz/xlch_hz）读各自键；tdh/sx false。
- 高度 entryMultiplier/rake/场次/补位/档位按变体键；hz 倍率缺省/坏值 10 不回退 xzdd。
- `VARIANT_QUEUE_KEY_PATTERN` 纳入 `xzdd_hz|xlch_hz`；`matchQueueKey` 非 xzdd 6 段；`PdkStartFailureReason` 已 Task1 补；**S1 硬闸**：`mahjongVariantEnabled(v)` 对 `isHongzhongVariant` 返回 false（即使快照 enabled=true）；`mahjongVariantOffReason` 用新值。
- `settleVariantOf`/robot-funding 倍率/`config-cache.stub.ts` 支持 hz（stub 缺键返回 hz 默认规则；`mahjongVariantEnabled` 默认只开 xzdd，被测可替换）。
- metrics 标签测试更新。

- [ ] Step 1: 写/更新测试：hz 缺键默认 112/错 preset 拒绝/跨变体负例；队列 6 段构造/解析/取消/扫描 hz；关闭开关 reason；即使 snapshot enabled=true 仍被 S1 硬闸禁用（match/room create 12012）；倍率/抽水/补位读自身键；stub 支持 hz。
- [ ] Step 2: 确认红。
- [ ] Step 3: 实现（先前置 protocol/shared build）。
- [ ] Step 4: `npm -C packages/room-service test` 通过。
- [ ] Step 5: Commit `feat(room-service): 接入红中变体规则缓存、队列、开关与S1硬闸`。

### Task 9: 客户端卡片/主题/配置/展示接入

**Files:**
- Modify: `apps/client/src/gameModes.ts`、`uni.scss`、`stores/game.ts`、`composables/useClientConfig.ts`、`pages/history/history.vue`、`pages/lobby/lobby.vue`、相关测试
- Test: `apps/client/test/*`

**Interfaces:**
- `GameModeTheme` 加 `'xzdd_hz' | 'xlch_hz'`，新增唯一主题 token/样式（lobby `mode-theme` 契约）；`GAME_MODES` 在 xlch 后插入 `四川麻将·红中血战`（tagline `红中万能癞子，血战到底`，描述 `MAHJONG_XZDD_HZ_RULE_SUMMARY`）、`四川麻将·红中血流`（tagline `红中万能癞子，胡后不退场`，描述 `MAHJONG_XLCH_HZ_RULE_SUMMARY`）。
- `stores/game.ts`：`gamePlayable` 遍历 `MAHJONG_VARIANTS`；`mahjongRulesByVariant` 遍历所有变体（xzdd 保留顶层回落）。
- `history.vue` 标签已 Task1 补（若需四川系展示同步）。
- `useClientConfig.ts` `isMahjongRulesView`：基础字段合法即通过；若 `hz` 形状非法则忽略该字段（不把整份视图判 null，也不把坏对象传出）；测试坏 hz 时基础视图保留且 `hz` 缺失。
- `MahjongBoard.vue`/`MahjongSettlement.vue` 的 `variant === 'xlch'` 改 `isXlchFlow`（S1 最小，避免后续开启时错分支）。

- [ ] Step 1: 写/更新测试：卡片顺序/名称/描述、theme 唯一 token/数量、gamePlayable 任一 hz 可玩、rulesByVariant 含 hz、历史标签、坏 hz 守卫语义；更新 exact 断言。
- [ ] Step 2: 确认红。
- [ ] Step 3: 实现（先前置 protocol build）。
- [ ] Step 4: `npm -C apps/client test`、`npm -C apps/client run lint` 通过。
- [ ] Step 5: Commit `feat(client): 大厅与配置接入红中血战/红中血流玩法`。

### Task 10: admin/静态闸/探针/文档/conformance 同步

**Files:**
- Modify: `admin/app.js`、`admin/index.html`（nav-cfg 新叶子 id）、`scripts/verify-admin-static.mjs`、`scripts/admin-config-tabs-probe.mjs`、`scripts/admin-mahjong-rules-form-probe.mjs`、`docs/games/mahjong.md`、`packages/shared/src/mahjong/doc-sync.test.ts`、`tools/conformance/src/slices/slice-39-mahjong-parallel-config.ts`（及 slice-38 如必要）、`tools/conformance/src/lib/mahjong-driver.ts`（flow helper）
- Test: `npm run verify:admin`、`verify:admin-config-tabs`、`verify:admin-mahjong-rules`、`verify:admin-tdh-rules`、protocol/shared/doc-sync tests

**Interfaces:**
- admin：快照/SW defaults/CFG_NAV/CONFIG_NOTES/CONFIG_CONTROLS/STRUCT_META/labels/preset labels 补六变体与 22 新键；域名/导航按全局顺序；hz 规则使用**通用 JSON 原值编辑器**（保留全部键、默认/保存不改 `preset`，不套用 chengdu/sx 渲染器），`buildStructCard` levels/rules 分派识别 hz 两变体；新增协议侧/脚本侧门禁 `admin-hz-rules-form.gate.test.ts`（或扩展探针）断言保存保留 `preset='chengdu_hz'`、`hz` 不丢、levels/rules 分派。
- `verify-admin-static.mjs`：`protoSet 170`、`activeProtoSet`/`iaKeySet`/`noteKeys`/`CONFIG_CONTROLS`/`STRUCT_KEYS`/`BOOL_KEYS`/`NUMBER_SUFFIX`/`MAHJONG_NOTE_KEYS`(66)/`mjGroup` 精确 id 等按脚本实际同步；`admin/index.html` nav id 补齐。
- 探针：`admin-config-tabs-probe.mjs` SNAPSHOT 补 hz 键并验证新叶；`admin-mahjong-rules-form-probe.mjs` 保持 xzdd/xlch 语义/夹具同步或新增 hz 专用用例（不能把 hz 套进旧表单保存成 chengdu）。
- `docs/games/mahjong.md` §8 键数 170/六变体/新键说明最小同步；`doc-sync.test.ts` 四列正则/148 断言更新（完整红中规则章节 S7 细化）。
- conformance：`slice-39` `VARIANTS`/`MAHJONG_CONFIG_KEYS`/down 后 138→160/admin 148→170/文案；`mahjong-driver` `xlch` 判断改 `isXlchFlow`；slice-38 如与新键冲突同步；更新后在 S1 无真栈条件下至少保证类型/构建与既有断言口径正确。

- [ ] Step 1: 读脚本精确期望，更新测试/探针断言并确认红。
- [ ] Step 2: 实现 admin/index/scripts/文档/conformance 同步。
- [ ] Step 3: 运行 `npm run verify:admin`、`verify:admin-config-tabs`、`verify:admin-mahjong-rules`、`verify:admin-tdh-rules`、`npm -C packages/protocol test`、`npm -C packages/shared test`、`npm -C tools/conformance run build`（若脚本存在）或 `tsc`。
- [ ] Step 4: Commit `feat(admin): 红中变体后台配置节点与文档/静态闸/conformance同步`。

### Task 11: S1 全量验证与收口

- [ ] 构建：`npm -C packages/protocol run build`、`npm -C packages/shared run build`。
- [ ] 测试：protocol、shared、config-service、game-service、room-service、user-service、api-gateway、apps/client test+lint、tools/conformance（如可）；`npm run verify:admin`、`verify:admin-config-tabs`、`verify:admin-mahjong-rules`、`verify:admin-tdh-rules`。
- [ ] 各包 `run lint`（protocol/shared/config/game/room/user/api-gateway）通过（或明确记录环境限制）。
- [ ] 检查 `git status --short`：工作区干净（除已知 `AGENTS.md` 未改）。
- [ ] 确认 S1 硬闸生效：即使配置 enabled=true，hz 变体仍不可开启；新变体默认 seed false；无任何可开局路径。
- [ ] 在计划末尾记录 S1 完成/验证证据；提交如有收尾修复。

## 计划审查记录

### 计划对抗审查（独立 reviewer，2026-12-19）

| 级别 | 发现 | 处置 |
|---|---|---|
| 阻断 B1 | Task1 漏 `tdh-protocol.test.ts` 精确数组 | Task1 已列并加全仓 grep |
| 阻断 B2 | 下游读旧 dist，缺 build 步骤 | Global Constraints + 各 Task 强制 build |
| 阻断 B3 | 扩 variant 后 `PdkStartFailureReason`/`history.vue` 类型红 | 并入 Task1 |
| 阻断 B4 | 新变体可被后台开启后 view 崩溃，无硬闸 | Global Constraints/Task6/7/8/11 读侧/运行期 S1 硬闸 + 测试 |
| 阻断 B5 | admin/index.html 与 verify-admin-static 精确计数/notes 漏 | Task10 补 index.html 与完整脚本同步清单 |
| 阻断 B6 | conformance slice-39 硬编码未纳入 | Task10 增加 conformance 同步子任务 |
| 高 H1 | shared barrel 写错（无 mahjong/index.ts） | Task6 改 `packages/shared/src/index.ts` |
| 高 H2 | ting/view 红中计数崩溃路径不全 | Task6 明确 ting 安全、claimsForMe 排除红中暗杠、flow helper 替换 |
| 高 H3 | 漏 `mahjongRulesPreset('chengdu_hz')` 分支/测试 | Task2 补分支+断言 |
| 高 H4 | 缓存仅 hz assert；stub 未改 | Task8 全变体 assert、rooms.start 再断言、stub 更新 |
| 高 H5 | user-service 文案/测试未列 | Task6 明确文案与测试行 |
| 高 H6 | admin hz 保存路径会丢 preset/hz；缺门禁 | Task10 通用 JSON 编辑器 + gate 测试 |
| 高 H7 | Task11 验证缺 build/lint/api-gateway/conformance | Task11 补全 |
| 低 | helper 真值表/顺序/`{}`与null/schema守卫/探针夹具/doc-sync 列 | 已分别纳入 Task1/2/4/7/9/10 |

## S1 完成记录（2026-12-19）

- 实现提交：`5c987c1`（变体标识）→ `50da91e`（hz 规则解析）→ `c24dc50`（视图/摘要）→ `f4fb70a`（170 配置键）→
  `6057ad0`（协议校验）→ `655b5fd`（shared 牌堆/记录/硬闸骨架）→ `47e15d9`（config-service 迁移/六变体配置）→
  `1ef7e47`（room-service 缓存/队列/硬闸）→ `610e49c`（客户端卡片/主题/配置）→ `16da0f3`（admin/文档/静态闸/conformance）→
  `13c0461`（stub 导入）及代码审查修复提交。
- 代码审查处置：I1 玩家视图 revealedHands 变体校验；I2 tdh/sx 136 牌堆自洽 + 普通四川拒绝 tuidaohu/shanxi 预设；
  I3 新增 `scripts/admin-hz-rules-form-probe.mjs` 行为探针 + 扩展 config-tabs 探针；I4 RoomsService 服务层 hz 硬闸 +
  create/start 入口测试；I5 conformance slice-39 增加 hz 22 键/API variants/rules 断言。Minor 文档锚点/说明同步。
- 验证：protocol 450、shared 635、config-service 515、game-service 324、room-service（全量 + 新增用例）、
  conformance 62、admin `verify:admin` 860 checks + config-tabs/mahjong/tdh/hz 探针、各包 lint/build 通过；
  `apps/client` 2216 passed（唯一 `app-endpoint.test.ts` 为既有 `.mjs` 导入环境错误，与 S1 无关）；
  `user-service` 2 suite 因本机缺少 bcrypt 原生模块失败（其余 32 suite/459 tests 通过）。
- S1 硬闸确认：config-service 输出 hz enabled 恒 false；room-service cache/controller/service/start 拒绝；
  game-service runtime 与 shared createMahjongSession 抛 `红中玩法暂未开放`；新变体种子 enabled=false。
