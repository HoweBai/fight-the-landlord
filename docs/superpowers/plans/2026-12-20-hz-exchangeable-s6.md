# 红中麻将 S6：`exchangeable` 换三张红中实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 按总设计 v4 §4.3 / D11 / §10 S6 交付 `hz.hongzhong.exchangeable=true` 换三张红中：协议动作 shape 放宽（3 张四川数牌/红中、不校验同花色）、protocol 纯函数 `isValidMahjongExchangePick` 被引擎/出站/客户端共用、引擎 `validateExchangePick(hand,tiles,rules)` 权威校验与 `exchangeHands`/动作流 rules 传递、`autoExchangePick` 不选红中、出站 `exchangeResult` 按 `exchangeable` 校验、客户端 `MahjongBoard`/`MahjongDecisionTray` 最小同步、文档/admin 开闸推进到 `S7 完成前禁止开启`（种子保持 `enabled=false`）。

**Architecture:** 新增 `packages/protocol/src/mahjong/exchange.ts` 纯形状函数（长度 3 + 合法牌 + 非红中同花色 + allowRedDragon 控制红中），`validate.ts` 的 exchange 动作只校验形状（不校验同花色），出站 `exchangeResult` 用同一函数并按 hz variant + `mahjongRules.hz.hongzhong.exchangeable === true` 决定 allow；shared `exchange.ts` 用协议函数 + 手牌计数接管权威校验，`actions.ts` 传 `s.rules`；客户端 Board 读取现有 `hzHongzhong` 门控派生 `exchangeAllowRedDragon`，点击拦截与 `exchangeReady` 复用协议函数；S6 预计仅改 protocol/shared/client 生产代码，game-service 只补测试。

**Tech Stack:** TypeScript monorepo（protocol/shared/game-service）、Vitest、Vue3（client）、原生 JS scripts；无 pnpm，用 `npm -C <pkg>`。

**Spec:** `docs/superpowers/specs/2026-12-20-hz-exchangeable-s6-design.md`（v3，含设计/计划/代码审查处置）；上游总设计 `docs/superpowers/specs/2026-12-19-chengdu-hongzhong-exchange-design.md` v4 §4.2.1/§4.3/§6.1/§6.6/§10 S6/§11/§12；基线 `c015ed2`（S5 已完成）。

## Global Constraints

- **S6 边界**：不做 S7（客户端完整交互重做/后台表单/探针完整红中章节/conformance 新 slice）；不改普通 `xzdd/xlch/tdh/sx` 默认规则/牌堆/编码/换三张行为；不改红中种子/默认配置（`enabled=false`、`exchangeable=false`）；不开启玩法；不提交/不覆盖既有 `AGENTS.md`（全程显式路径 `git add`）。
- **协议边界**：协议动作 `exchange` 仅形状校验（3 张，每张合法四川数牌或精确红中 `{s:4,r:1}`；风/发/白/非法结构/非 3 张拒绝；不校验同花色）；同花色/红中允许性/配置/手牌归属由引擎权威校验；protocol 纯函数 `isValidMahjongExchangePick(tiles: unknown, allowRedDragon: boolean): boolean` 不校验手牌归属。
- **出站边界**：`exchangeResult.myPick` 仅 hz variant 且 `v.mahjongRules.preset === 'chengdu_hz'` 且 `v.mahjongRules?.hz?.hongzhong?.exchangeable === true` 时 allowRedDragon=true；其余（含 xzdd/xlch/tdh/sx 与 hz false/错配 preset）沿用旧「3 张同花色四川数牌、拒绝红中/字牌」限制（旧 `validate.ts:690` `assertTile` 默认 `'sichuan'` 行为）；缺字段/坏形状按 false 不抛非 `ProtocolError`。
- **构建纪律**：改 protocol/shared 后先 `npm -C packages/protocol run build` 再 `npm -C packages/shared run build`；game-service/user-service 读 dist；`noUnusedLocals`/`noUnusedParameters`；各包 lint 必过。
- **TDD**：每任务先写失败测试 → 跑红（记录实际失败）→ 最小实现 → 跑绿 → 小步提交；commit 末尾必须带
  `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。
- **不修改**：S2 oracle/性能阈值与夹具；S1 parser 依赖/默认值；历史文档（`deviation-ledger.md:907`、S5 spec/plan 中历史 `S6–S7` 记录）；`AGENTS.md`。
- **已知环境性失败区分**：client `test/app-endpoint.test.ts` `.mjs` SyntaxError；user-service 2 auth suite 缺 bcrypt。

## Review Focus

- 协议动作 `exchange` 混合花色（数牌或红中+不同花色数牌）必须协议层通过、由引擎抛 `ProtocolError`；风/发/白/非 3 张/非法结构必须协议层拒绝（防止只改了一侧造成检查真空）。
- 出站 `exchangeResult.myPick` 对未知/坏 `mahjongRules`、非 hz 变体伪造 hz 字段、hz exchangeable=false 的 3 红、tdh/sx 同花字牌必须拒绝；hz exchangeable=true 的 3 红/红中+同花数牌必须通过；确认旧 `validate.ts:690` 行为与测试一致。
- 引擎：`exchangeable=true` 3 红/红中+同花数牌在动作流成功并保留快照；混合花色、`exchangeable=false` 红中、红中不在手牌/张数不足、普通/tdh/sx 红中均抛错且 state/exchangePick 不变；`exchangeResult` 深拷贝不改玩家手牌；红中总数与 52 张守恒；`variant↔rules` 错配不可建局。
- 客户端：`exchangeable=true` 3 红/混合红+同花数牌可确认 emit；混合花色不可确认；`exchangeable=false` 红中不选中不 emit select；缺 hz/旧视图不抛；`discardable=false + exchangeable=true` exchange 可选、play 拦截；普通 xzdd/xlch 原行为。
- 回归：`autoExchangePick` 含 4 红不选红中；`tiles.test.ts` 4 处旧调用更新；既有协议 `mahjong.test.ts` 混合花色断言更新；S3 Board 旧测试夹具按新契约更新；doc-sync/admin 闸门全部同步且历史文档不改。

---

### Task 1: protocol 纯形状函数 + 动作/出站校验

**Files:**
- Create: `packages/protocol/src/mahjong/exchange.ts`
- Modify: `packages/protocol/src/mahjong/index.ts`（`export * from './exchange';`）
- Modify: `packages/protocol/src/validate.ts`（import `isValidMahjongExchangePick`；exchange action 形状；`hzExchangeableFlag` helper；`viewVariant` 提前复用；exchangeResult 校验）
- Test: Create `packages/protocol/src/mahjong/exchange-pick.test.ts`
- Modify: `packages/protocol/src/mahjong/mahjong.test.ts`（106–108 行旧 mixed-suit `/same suit/` 断言改为协议通过；新增形状拒绝/通过）
- Modify: `packages/protocol/src/mahjong/hz-rules.test.ts`（默认 false + `parseHzRules({hongzhong:{exchangeable:true}})` 单项合并）
- Modify: `packages/protocol/src/mahjong/rule-summary.test.ts`（hz summary 可参与/不可参与换三张）

**Interfaces:**
```ts
// packages/protocol/src/mahjong/exchange.ts
export function isValidMahjongExchangePick(tiles: unknown, allowRedDragon: boolean): boolean;
// 语义：length===3；每张为合法四川数牌或 allowRedDragon 时精确红中；非红中牌同花色；3 红合法；非法/风/发/白返回 false；不校验手牌归属。
```
- `validate.ts`：
  - `case 'exchange'`：`assertTileArray(v.tiles, \`${path}.tiles\`, 'sichuan+redDragon'); if (v.tiles.length !== 3) throw new ProtocolError(\`${path}.tiles must have exactly 3 tiles\`);`，不校验同花色；更新 671 行注释说明规则由引擎权威校验。
  - `assertMahjongPlayerView`：在 `if (!isObj(v))`、`assertOptionalMahjongVariant(v.variant, ...)` 之后计算 `const viewVariant = isMahjongVariant(v.variant) ? v.variant : undefined;`（勿放在 isObj 之前）；`melds` 用同一 `viewVariant`。
  - 模块内 `hzExchangeableFlag(rules: unknown): boolean` 逐层 `isObj` 取 `rules.preset === 'chengdu_hz' && rules.hz.hongzhong.exchangeable === true`。
  - `exchangeResult`：保留 direction 与 `myPick` 长度检查；`const allow = isHongzhongVariant(viewVariant ?? 'xzdd') && hzExchangeableFlag(v.mahjongRules); if (!isValidMahjongExchangePick(er.myPick, allow)) throw new ProtocolError(allow ? ...same suit or red dragons : ...3 Sichuan tiles of the same suit);`
- `exchange.ts` 不要 import 未使用的 `type Tile`。

- [x] **Step 1: 写失败测试**：
  - `exchange-pick.test.ts`：直接导入 `isValidMahjongExchangePick` 与 `validateClientMessage`/`validateOutbound`/`ProtocolError`；用与 `mahjong.test.ts` 同形的最小 `baseView`（含 `mahjongRules` 可覆写、`variant`、`state:'lack'`、`exchangeResult`）。覆盖：
    - 双参数矩阵：allow=false：同花数牌 true；混合花色/红中/红中+数牌/3 红/风/发/白/非法结构/null/非数组/长度 2/4 false。allow=true：同花数牌、红中+同花数牌（1红+2数、2红+1数）、3 红 true；混合花色数牌、红中+不同花色数牌、风/发/白/非法牌/长度≠3 false。
    - 协议动作 `game.play` exchange：通过 3 同花数牌、3 红、红中+同花数牌、混合花色数牌、红中+混合花色；拒绝风/发/白/非法结构/0/2/4 张/`tiles` 非数组（ProtocolError）。
    - 出站 `exchangeResult.myPick`：先构造同一份已知合法 base view（`state:'lack'`、hand/cardCounts/state 合法）并断言合法对照通过；所有负例仅替换 `myPick`/`mahjongRules`/`variant` 并断言 `toThrow(ProtocolError)` 且错误消息匹配 `/exchangeResult\.myPick/`（防夹具错误假绿）。覆盖：xzdd/xlch/tdh/sx/无 variant 同花数牌通过；tdh/sx 同花风/发/白拒绝；xzdd/tdh/sx 伪造 `{preset:'chengdu_hz',hz:{hongzhong:{exchangeable:true}}}` 仍拒绝红中；hz（`variant:'xzdd_hz'`）`mahjongRules={preset:'chengdu_hz',hz:{hongzhong:{exchangeable:true}}}` 3 红、红中+同花数牌、同花数牌通过；hz exchangeable=false 同花数牌通过、红中/3红/红中+数牌/混合花色拒绝；hz true 混合花色/红中+不同花色/风拒绝；hz 变体 + `preset:'chengdu'` + 伪造 hz exchangeable=true 拒绝红中；`myPick` 长度 2/非数组拒绝；非 lack 拒绝；hz 视图 `mahjongRules` 为 null/非对象/缺 `hz`/缺 `hongzhong`/exchangeable 非 bool 时按 false（同花数牌通过、红中被拒，不抛非 ProtocolError）。
  - `mahjong.test.ts`：把混合花色 exchange 旧断言改为 `not.toThrow()`，另加风牌/非 3 张拒绝示例。
  - `hz-rules.test.ts`：`expect(DEFAULT_HZ_RULES.hongzhong.exchangeable).toBe(false)`；`parseHzRules({hongzhong:{exchangeable:true}})` 仅该项 true 其他按默认；`parseMahjongRules({preset:'chengdu_hz',hz:{hongzhong:{exchangeable:true}}})` 通过且 `exchangeThreeEnabled` 保持默认。
  - `rule-summary.test.ts`：hz summary（`mahjongRulesClientView` 拷贝修改 `hz.hongzhong.exchangeable` true/false）分别含 `可参与换三张` / `不可参与换三张`。
- [x] **Step 2: 跑红**：`npm -C packages/protocol test -- src/mahjong/exchange-pick.test.ts src/mahjong/mahjong.test.ts src/mahjong/hz-rules.test.ts src/mahjong/rule-summary.test.ts`（预期 exchange-pick 模块/函数缺失或旧契约失败）。
- [x] **Step 3: 实现** `exchange.ts`、`index.ts`、`validate.ts`、旧测试契约更新；确保 exchange.ts 无未使用 import。
- [x] **Step 4: 验证**：`npm -C packages/protocol run build && npm -C packages/protocol test && npm -C packages/protocol run lint`（全绿）。
- [x] **Step 5: Commit** `feat(protocol): 换三张红中纯形状校验与协议形状放宽/出站配置校验`

### Task 2: shared 引擎权威校验/动作流/自动选牌

**Files:**
- Modify: `packages/shared/src/mahjong/exchange.ts`
- Modify: `packages/shared/src/mahjong/actions.ts`（`startExchange` 调 `exchangeHands(..., s.rules)`；`case 'exchange'` 调 `validateExchangePick(player.hand, action.tiles, s.rules)`）
- Modify: `packages/shared/src/mahjong/tiles.test.ts`（第 46/47/48 行 3 处 validate + 第 58 行 exchangeHands 补 `DEFAULT_CHENGDU_RULES` import/传参）
- Test: Create `packages/shared/src/mahjong/hz-s6-exchange.test.ts`

**Interfaces:**
```ts
// packages/shared/src/mahjong/exchange.ts
export function validateExchangePick(
  hand: readonly Tile[],
  pick: readonly Tile[],
  rules: MahjongRulesConfig,
): void; // 先长度检查，再 isValidMahjongExchangePick(pick, hzRulesOf(rules)?.hongzhong?.exchangeable === true)，失败文案见 spec D4（均含「同花色」），再按 tileType 计数校验手牌归属（原文案）
export function exchangeHands(
  hands: readonly Tile[][],
  picks: readonly Tile[][],
  direction: ExchangeDirection,
  rules: MahjongRulesConfig,
): Tile[][];
// autoExchangePick(hand) 签名/算法不变
```
- 依赖：`hzRulesOf` 从 `./wildcard` import；`isValidMahjongExchangePick`/`ProtocolError`/`tileType` 等从 `@fight-the-landlord/protocol` import。

- [x] **Step 1: 写失败测试**（复用 S3/S5 的 `H`/`hzRules`/`hzSession` 构造模式，但建局/动作流用真实 `createMahjongSession` 或覆写 exchange 阶段）：
  - `validateExchangePick`：普通 `DEFAULT_CHENGDU_RULES` 同花通过、混合抛 `ProtocolError`(/同花色/)、红中/3红/红中+数牌拒（/同花色/）、不在手牌(不在手牌)、长度≠3、风牌拒；tdh/sx 规则（`DEFAULT_TUIDAOHU_RULES`/`DEFAULT_SHANXI_RULES`）红中拒绝；hz `exchangeable=true` 同花数牌、红中+同花数牌（1红+2数、2红+1数）、3 红通过；混合花色数牌、红中+不同花色数牌、风/发/白拒；红中不在手牌/张数不足拒（/不在手牌/）；hz 默认/false 红中/3红/红中+数牌拒、同花通过；普通规则 `preset:'chengdu'` 伪造 `hz` 仍拒红中；`createMahjongSession` variant/rules 错配拒。
  - `exchangeHands`：普通规则既有行为；hz true picks 含红中/3红成功、输出 4×13、红中总数守恒、入参不变、收到红中来自上游座位；hz true 混合花色/ hz false 红中抛错。
  - 动作流：先写测试内 `hzTestWall()` helper（`pool = createMahjongDeck()` 108 数牌 + 4 `RED`；用 `take(s,r)` 从 pool 按型取出构造 4 家各 13 手牌：seat0=3红+10数牌、seat1=3同花数牌+10数牌、seat2=3同花数牌+10数牌、seat3=1红+2同花数牌+10数牌；`return [...hands.flat(), ...pool]` 长度 112，前 52 张即手牌、余 60 数牌入墙；断言长度 112/红中数 4）。`createMahjongSession({variant:'xzdd_hz', rules: hzRules({hongzhong:{exchangeable:true}}), testWall: hzTestWall(), random:()=>0})` → state exchange；seat0 提交 3 红、seat1/2 同花数牌、seat3 红+同花数牌 → 最后一家后 state=lack；`exchangeResult.picks[0]` 3 红、`picks[3]` 含红中；seat1 手牌含来自 seat0 的 3 红；四家各 13、总 52、红中守恒；`session.initialHands` 第 31 型计数 3/1 等；快照深拷贝（改 snapshot 不影响手牌）；随后定缺→play 流程正常；`timeoutMahjong` hz true 自动选数牌、不选红中；hz false 伪造 3 红/红中+数牌抛 `ProtocolError` 且 state/exchangePick 不变；hz true 伪造混合花色抛错且状态不变；普通 xzdd/xlch 原有 exchange→lack→play 及伪造红中/混合花色拒绝。
  - `autoExchangePick`：含 4 红手牌（4 红 + 3/3/3 数牌等）选纯数牌同花 3 张、无红中；对 hz false/true `validateExchangePick` 均通过；`autoAction`/`timeoutMahjong` 产出合法。
- [x] **Step 2: 跑红**：先确认 protocol build 已含 Task1；`npm -C packages/shared test -- src/mahjong/hz-s6-exchange.test.ts src/mahjong/tiles.test.ts`（预期新用例与旧调用红/编译失败）。
- [x] **Step 3: 实现** `exchange.ts`/`actions.ts` 并更新 `tiles.test.ts` 全部 4 处调用。
- [x] **Step 4: 验证**：`npm -C packages/protocol run build && npm -C packages/shared run build`；`npm -C packages/shared test -- src/mahjong/hz-s6-exchange.test.ts src/mahjong/tiles.test.ts src/mahjong/actions.test.ts src/mahjong/session.test.ts src/mahjong/wildcard.test.ts src/mahjong/hz-claims-gates.test.ts src/mahjong/hz-s3-discard.test.ts src/mahjong/hz-s3-settle.test.ts src/mahjong/hz-s4-claims.test.ts src/mahjong/hz-s5-word.test.ts src/mahjong/hz-oracle.test.ts src/mahjong/hz-compact-equivalence.test.ts` + `npm -C packages/shared run lint`；`hz-performance.test.ts` 在 Task5 全量/单独跑（阈值不改）。
- [x] **Step 5: Commit** `feat(shared): exchangeable 规则感知换三张校验/动作流与自动选牌锁定`

### Task 3: game-service 视图/记录/出站契约测试

**Files:**
- Test: Create `packages/game-service/test/mahjong-hz-s6-view.test.ts`（预计无生产代码改动）

**Interfaces:**
- Consumes：shared `createMahjongSession`/`applyMahjongAction`/`createMahjongDeck` 或 `MahjongRuntime`；protocol `validateOutbound`/`ProtocolError`；`buildMahjongView`/`buildMahjongRecord`。
- 测试覆盖：
  - hz exchangeable=true 真实动作流完成含 3 红/混红 picks 的交换进入 lack：各座 `view.exchangeResult.myPick` 等于本人 picks（红中保留、深拷贝非引用）；`view.hand`/cardCounts 一致；hz view `validateOutbound` 通过；
  - `buildMahjongRecord(session)`：`variant:'xzdd_hz'`、34 位 `hand`/`finalHand`（红中编码位 31 反映红中）、JSON 不含 `exchangeResult`/`myPick`；
  - hz exchangeable=false 含红 `exchangeResult` 视图出站抛 `ProtocolError`；普通 `xzdd`/`tdh` 含红 myPick 抛错；hz true 混合花色/风 myPick 抛错；
  - 普通 xzdd 完整 exchange 视图/记录回归；`runtime.buildRobotInput` 不含 `exchangeResult`。

- [x] **Step 1: 写测试**（参考 `mahjong-exchange-result.test.ts` / `mahjong-hz-s5-view.test.ts` 夹具；hz `testTiles` 用测试内 `hzTestWall()` helper 构造 112 张确定性牌墙：前 52 张为含 4 红的手牌分布（seat0=3红+10数牌、seat1/2=同花3数牌+10、seat3=1红+2同花+10），余 60 数牌入墙；`runtime.create({..., variant:'xzdd_hz', rules: hzRules({hongzhong:{exchangeable:true}}), testTiles: hzTestWall(), random:()=>0})`；**禁止直接传 `createMahjongDeck(rules)`**——其 4 红在索引 108–111，发牌后手牌无红中，且会让 `initialHands`/记录口径失真）。
- [x] **Step 2: 跑**：`npm -C packages/protocol run build && npm -C packages/shared run build && npm -C packages/game-service test -- test/mahjong-hz-s6-view.test.ts`（无生产改动，预期在 Task1/2 后绿；如暴露缺陷转红并记录）。
- [x] **Step 3: 回归**：`npm -C packages/game-service test -- test/mahjong-exchange-result.test.ts test/mahjong-hz-s1.test.ts test/mahjong-hz-s3-view.test.ts test/mahjong-hz-s4-view-record.test.ts test/mahjong-hz-s5-view.test.ts test/mahjong-hz-view-cache.test.ts` + `npm -C packages/game-service run lint`。
- [x] **Step 4: Commit** `test(game-service): 红中换三张视图/记录/出站契约覆盖`

### Task 4: 客户端选牌门控最小同步

**Files:**
- Modify: `apps/client/src/components/table/mahjong/MahjongBoard.vue`
- Modify: `apps/client/src/components/table/mahjong/MahjongDecisionTray.vue`
- Modify: `apps/client/test/mahjong-board.test.ts`
- Modify: `apps/client/test/mahjong-decision-tray.test.ts`

**Interfaces:**
- Board：import `isValidMahjongExchangePick`；`const exchangeAllowRedDragon = computed(() => hzHongzhong.value?.exchangeable === true);`；`onTileClick` exchange 阶段 `!exchangeAllowRedDragon && isRedDragonTile(entry.tile)` 直接 return（不 emit select/haptic，不触碰 play `isHzRedBlocked`）；`exchangeReady = phase==='exchange' && isValidMahjongExchangePick(selectedTiles.value, exchangeAllowRedDragon.value)`；`statusText` exchange 分支按门控切换；模板向 `MahjongDecisionTray` 传 `:exchange-allow-red-dragon="exchangeAllowRedDragon"`。
- DecisionTray：props 增加 `exchangeAllowRedDragon?: boolean` 默认 false；exchange 副标题条件 `选 3 张同花色牌（红中可补花色）` / 原 `选 3 张同花色的牌`。

- [x] **Step 1: 写失败测试**：
  - `mahjong-board.test.ts`：扩展 `hzDiscardRules(discardable, exchangeable = false)`；把既有「换三张阶段不被红中兜底拦截（门控仅 play）」改为 `exchangeable=true` 并在同用例/相邻用例断言 `discardable=false + exchangeable=false` 红中不选中；新增：
    - hz true exchange 手牌含 3 红：用 `handAll(w).filter((x) => x.attributes('aria-label') === '中')` 分别点击 3 张不同红中（不可用 `labelOf` 反复取首张），confirm 启用、emit `{type:'exchange',tiles:[红,红,红]}`；状态文案 `选3张（红中可补花）`；Tray prop 为 true/副标题新文案；
    - hz true 手牌 2 万+2 筒+红：选万1/万2/中 confirm 可用并 emit；
    - hz true 选混合花色数牌 3 张：已选 3/3 但 confirm disabled、点击不 emit；
    - hz true 选中 3 张合法后 `setProps` 规则切到 exchangeable=false：confirm 变 disabled、点击不 emit（轻量防御断言）；
    - hz false 手牌含红中：点击红中不选中、不 emit select；同花数牌 3 张可确认；红中+2 同花不可确认；状态文案 `选同花3张`；
    - hz 旧视图缺 hz/hongzhong 或 preset 非 chengdu_hz：exchange 不抛错、按同花行为；
    - 普通 xzdd/xlch：既有同花确认测试保持，混合花色不可确认；
  - `mahjong-decision-tray.test.ts`：默认/false 旧副标题保持；true 显示红中可补花色文案。
- [x] **Step 2: 跑红**：`npm -C packages/protocol run build && npm -C apps/client test -- test/mahjong-board.test.ts test/mahjong-decision-tray.test.ts`（预期新用例失败：红中可选/允许确认/文案不变）。
- [x] **Step 3: 实现** Board + DecisionTray 最小改动。
- [x] **Step 4: 验证**：跑绿上述两文件 + `npm -C apps/client test -- test/mahjong-exchange.test.ts test/mahjong-hz-s1.test.ts test/mahjong-claims.test.ts test/mahjong-tile-meld.test.ts` + `npm -C apps/client run lint`。
- [x] **Step 5: Commit** `feat(client): exchangeable 换三张红中选牌门控与确认最小同步`

### Task 5: 文档/开闸推进 + 代码审查 + 全量验证 + 完成记录

**Files:**
- Modify: `docs/games/mahjong.md`（148 摘要补 S6 已完成；18 行换三张说明补 `exchangeable=true` 例外一句；219 删已完成 `exchangeable` 剩余项改 `S7 ... 完成前禁止开启` 并新增 S6 完成段落含 `S6 已完成`/`isValidMahjongExchangePick`/`validateExchangePick`/`exchangeHands`/`协议层不再校验同花色`；236 行整句改写 `S2 引擎、S3 交互、S4/S5 副露与 S6 换三张口径见上；S7 完成前禁止开启红中变体开关。`（避免机械替换产生重复「前禁止开启」）；246 与其余 `S6–S7`→`S7 完成前禁止开启`）
- Modify: `packages/shared/src/mahjong/doc-sync.test.ts`（217/230/241/250 旧断言改 `S7 完成前禁止开启` 且 `not.toContain('S6–S7')`；新增 S6 锚点测试 + 旧文负断言）
- Modify: `admin/app.js`（966/969/983/989/995/1001/1019/1035/1049/1055/1061/1067/1085 等 `S6–S7`→`S7`；971/1024/1037/1090 长文案补 S6 红中换三张已实现；保留 `exchangeable:false` 默认与种子 `enabled=false`）
- Modify: `scripts/verify-admin-static.mjs`（1469 注释、1473–1475 断言同步 `S7 完成前禁止开启` + `!app.includes('S6–S7')`）
- Modify: `docs/superpowers/plans/deviation-ledger.md`、本 plan 完成记录

- [x] **Step 1: 先改 doc-sync 测试跑红**：`npm -C packages/shared test -- src/mahjong/doc-sync.test.ts`（旧文未更新失败）。
- [x] **Step 2: 更新 docs/admin/静态闸断言**；负检查范围仅 `docs/games/**`、`admin/**`、`scripts/verify-*`、业务代码（排除 `docs/superpowers/**` 历史文档、负断言、台账历史段）。跑绿 doc-sync + `node scripts/verify-admin-static.mjs` + `node scripts/admin-config-tabs-probe.mjs` + `node scripts/admin-mahjong-rules-form-probe.mjs` + `node scripts/admin-hz-rules-form-probe.mjs`。
- [x] **Step 3: Commit** `docs(hz): S6 换三张红中文档与开闸提示推进到 S7`
- [x] **Step 4: 派独立 subagent 代码审查本片 diff（`c015ed2..HEAD`）**，Critical/Important 必修+补测，结论写入 spec §9.2/plan。
- [x] **Step 5: 修复审查问题并跑受影响测试。**
- [x] **Step 6: 全量验证（严格构建顺序）**：
  - `npm -C packages/protocol run build && npm -C packages/protocol test`
  - `npm -C packages/shared run build && npm -C packages/shared test && npm -C packages/shared run lint`
  - `npm -C packages/game-service test && npm -C packages/game-service run lint`
  - `npm -C packages/user-service test -- test/record-mahjong-write.test.ts test/records.mahjong.test.ts` + lint
  - `npm -C packages/room-service test -- test/record-mahjong.test.ts`
  - `npm -C packages/api-gateway test -- test/proxy.gateway.test.ts`
  - `npm -C apps/client test && npm -C apps/client run lint`（app-endpoint 既有环境失败区分）
  - `node scripts/verify-admin-static.mjs` + 三个 admin probe
  - 记录测试数/oracle/性能（阈值未改；可单独跑 `npm -C packages/shared test -- src/mahjong/hz-performance.test.ts` 记录基线）；本次未改配置键/迁移/conformance 新 slice，按用户验证清单范围执行；确认 `AGENTS.md` 未暂存、红中种子 enabled=false/exchangeable=false。
- [x] **Step 7: 更新 spec §9.2/plan 完成记录、deviation-ledger（提交 SHA、验证证据、已知边界与 S7 建议；记录 autoExchangePick 理论上不凑不出且异常抛错不回退红中；协议旧契约更新）**；Commit `docs(hz): S6 实现完成记录与台账同步`。
- [x] **Step 8: 推送 dev；部署测试服 `bash scripts/deploy/deploy-dev.sh`（gh 不在 PATH 按 handoff §5 临时 token，不打印 token/不改配置）；工作区仅保留既有 `AGENTS.md`。**

## 计划审查记录

### 计划对抗审查 v1（独立 reviewer，2026-12-20）

结论：无阻断；2 高 + 4 低已并入本计划：

| 级别 | 编号 | 发现 | 处置 |
|---|---|---|---|
| 高 | H1 | `createMahjongDeck(rules)` 4 红在索引 108–111，发牌后手牌无红中，Task3 夹具无法完成 3 红/混红动作流或 `initialHands` 口径失真 | Task2/3 与 spec 改为测试内 `hzTestWall()` 112 张确定性牌墙（前 52 张含 4 红手牌排布，余 60 数牌入墙），禁止裸用 `createMahjongDeck(rules)` |
| 高 | H2 | 出站负例仅断言 `ProtocolError` 可能因夹具错误假绿，且缺普通/tdh/sx 伪造 hz 字段与坏规则形状用例 | Task1 明确同合法 base view 对照、负例断言 `/exchangeResult\.myPick/`；补伪造 hz 规则、错配 preset、nil/坏 mahjongRules 负例 |
| 低 | L1 | `viewVariant` 放在 `isObj(v)` 前会 TS 编译失败/TypeError | Task1 明确在 `isObj(v)` 与 `assertOptionalMahjongVariant` 之后计算 |
| 低 | L2 | 缺 tdh/sx 规则红中拒测；脚本缺 performance 说明；236 行机械替换重复；过时注释 | Task2 补 tdh/sx 规则拒测；Task2/5 注明 performance 单独跑/范围说明；Task5 整句改写 236 行；Task1/2/5 更新 `validate.ts:671`/`exchange.ts:1`/`session.ts:37`/`mahjong.md:18` 注释 |
| 低 | L3 | 出站 helper 未要求 preset='chengdu_hz'，与引擎/客户端双门控不一致 | Task1/spec `hzExchangeableFlag` 增加 `rules.preset === 'chengdu_hz'` 并补错配 preset 负例 |
| 低 | L4 | 客户端 3 张红中同名，`labelOf` 只取首张会反复 toggle | Task4 明确按 `handAll(w).filter(aria-label==='中')[i]` 分别点击；补选中后规则切到 exchangeable=false 时 confirm 失效断言 |

## 代码审查记录

### 代码审查（独立 reviewer，2026-12-20，`c015ed2..e6cde7a`，修复 `c79577b`）

- 结论：无 Critical / Important；4 项 Minor：
  1. M1 已修复：Board exchange 阶段红中早退允许点击已选中红中取消（条件加 `!selected.value.includes(index)`）；客户端测试补取消后重新组同花确认。
  2. M2 已修复：shared `validateExchangePick` 改 `hzRulesOf(rules)?.hongzhong?.exchangeable === true`；shared 测试补缺 `hongzhong` 坏规则容错。
  3. M3 登记：shared 动作流未单列 xlch/xlch_hz（交换路径与变体无关，协议出站/客户端已覆盖两 hz 变体，全量回归覆盖 xlch/xlch_hz）。
  4. M4 已同步：plan Spec 版本、spec §4.3 错误文案与完成记录。

## 完成记录（2026-12-20）

- 提交：`e514287`（spec/plan + 对抗审查处置）→ `459f53a`（Task1 protocol 纯形状校验/动作形状放宽/出站配置校验）→ `ef26b82`（Task2 shared 规则感知校验/动作流/自动选牌锁定）→ `4459f0a`（Task3 game-service 视图/记录/出站测试）→ `3eb9ba1`（Task4 client Board/DecisionTray 选牌门控最小同步）→ `e6cde7a`（Task5 文档与开闸推进 S7）→ `c79577b`（代码审查 Minor 修复）；本完成记录随收口文档提交。
- 实现范围：protocol 新增 `isValidMahjongExchangePick(tiles, allowRedDragon)`（长度 3+合法四川数牌/精确红中+非红中同花色，allow 控制红中，不校验手牌归属），动作 `exchange` 仅形状校验不校验同花色，出站 `exchangeResult.myPick` 按 hz variant + `preset='chengdu_hz'` + `exchangeable===true` 放行红中（缺字段/坏规则/普通/tdh/sx/错配 preset 按 false）；shared `validateExchangePick(hand,tiles,rules)` 接管形状+手牌归属权威校验、`exchangeHands(...,rules)` 与 `actions.ts` 传 `s.rules`、`autoExchangePick` 保持仅选数牌同花色；客户端 `MahjongBoard` 红中点击/`exchangeReady` 复用协议函数与 `exchangeable` 门控，`MahjongDecisionTray` 可选副标题；游戏视图/34 位记录保留红中；文档 §8 补 S6 完成语义、doc-sync/admin/verify 开闸推进到 `S7 完成前禁止开启`。
- 验证证据：protocol build+476 tests+lint；shared build+813 tests（含 oracle+compact；`hz-performance` 单独 1 pass 且全量重跑通过，阈值未改）+lint；game-service 362 tests+lint；user-service record 18 tests+lint；room-service record-mahjong 3 tests；api-gateway proxy 63 tests；client 2249 passed/2 skipped（既有 app-endpoint `.mjs` SyntaxError 环境失败区分）+vue-tsc lint；admin static 881 checks + config-tabs/mahjong-rules/hz-rules 探针；doc-sync 17。
- 首次 shared 全量运行出现 `hz-performance` base 中位数抖动 ratio 11.38x（同 S5 记录环境性波动）；单独运行与全量重跑均通过，未修改阈值。
- 暗上线状态：红中两变体种子/探针/默认配置保持 `enabled=false`、`exchangeable=false`，**S7 完成前禁止开启**；未实现 S7 客户端完整交互/后台完整章节/conformance 新 slice；未提交 `AGENTS.md`。
- 已知边界/下一片：S7 客户端完整交互、后台表单/探针完整红中章节、conformance 新 slice、全量收口；`autoExchangePick` 合法 13 张牌必有一门数牌 ≥3，异常手牌维持抛错不回退红中；既有缺口（`passedHu` 不清空、红中一炮多响物理弃牌 L-2）沿用登记。
