# 红中麻将 S5：`meldable`/`discardMeldable` 红中字牌副露实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 按总设计 v4 §10 S5 交付红中字牌副露：`discardMeldable&&meldable` 红中弃牌碰/直杠（`effectiveType=31,wildcardCount=0`）、`meldable` 4 天然红中暗杠/红中碰补杠（含抢杠/杠分）、`claimsForMe` 按钮、番型/根/kongCount 语义与结算零和、协议 `et31` 形状校验、记录/客户端展示；开闸推进 `S6–S7`。

**Architecture:** `MeldWildcardOptions` 扩展 `useInClaims?`/`redDragonMeld?`，`makeConcealedGang` 加 `{wordDragon}`；`claims.ts` 红中目标门控要求 `discardMeldable && meldable`；`actions.ts` `claimMeldOptions` 显式传 `useInClaims` 与 `redDragonMeld`，`concealedGang` 传 `wordDragon`；`protocol/validate.ts` 补 `et=31` 形状校验；`game-service/view.ts` 补 4 红中暗杠候选；S2 特征/计分/结算 helpers 复用并补端到端测试。

**Tech Stack:** TypeScript monorepo，Vitest，Vue3（client），原生 JS scripts；无 pnpm，用 `npm -C <pkg>`。

**Spec:** `docs/superpowers/specs/2026-12-20-hz-word-meld-s5-design.md`（v2，含设计对抗审查处置）；总设计 v4 §4.2.1/§4.2.3/§6.4/§6.5/§6.6/§10；基线 `2072a2a`。

## Global Constraints

- **S5 边界**：不做 S6（`exchangeable` 协议/引擎/客户端/自动选牌）、S7（客户端完整交互/后台表单/conformance 新 slice）；不改协议动作/规则默认；红中种子/默认配置保持 `enabled=false`；不提交既有 `AGENTS.md`（显式路径 `git add`）。
- **普通变体零回归**：`xzdd`/`xlch`/`tdh`/`sx` meld 构造/特征/行为不变；`meldable`/`discardMeldable` 默认 false 时 S2/S3/S4 门控/测试保持；不修改 S2 oracle/性能夹具与阈值。
- **构建纪律**：本片改 protocol（et31 形状校验）与 shared → 先 `npm -C packages/protocol run build` 再 `npm -C packages/shared run build`；game-service/user-service 读 dist，测试前必须 build。
- **TDD**：每任务先写失败测试 → 跑红（记录实际失败）→ 最小实现 → 跑绿 → 小步提交；commit 末尾带
  `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。
- `noUnusedLocals`/`noUnusedParameters`；各包 lint 必过。
- 已知环境性失败区分：client `test/app-endpoint.test.ts` `.mjs` SyntaxError；user-service 2 auth suite 缺 bcrypt。
- 文档/开闸：`docs/games/mahjong.md`、`doc-sync.test.ts` 三处旧断言、`admin/app.js`、`verify-admin-static.mjs` 全部 `S5–S7` → `S6–S7`；§8 218 行删去已完成 `meldable` 并补 S5 完成语义；S5 锚点先 grep 旧文确认不存在（`S5 已完成`/`红中字牌暗杠`/`红中字牌碰`）。

## Review Focus（实现自检）

- `MeldWildcardOptions { wildcard; useInClaims?: boolean; redDragonMeld?: boolean }`：缺省 `useInClaims !== false` 兼容 S4 直接调用；动作层 `claimMeldOptions` 显式传 `useInClaims: hz.wildcard.useInClaims`，确保 `useInClaims=false + discardMeldable=true` 数字牌不耗红中。
- `buildClaimMeld`：目标为红中且 `redDragonMeld` → 天然 `take(need)` + `{kind, tiles:[...removed,tile], fromSeat, effectiveType:31, wildcardCount:0}`（无 claimedTile）；否则 `wildcardApplicable`（要求 `useInClaims !== false`）走 S4 天然优先/红中补足；目标红中无 `redDragonMeld` 保持旧形状（S4 redTarget 用例）。
- `makeConcealedGang(hand,tile,options?)`：`wordDragon=true` 要求 `tileType(tile)===31`，产 `{kind:'angang',tiles:removed,effectiveType:31,wildcardCount:0}`；否则旧 `{kind:'angang',tiles:removed}`；tdh/sx 两参调用零变化。
- `makeAddedGang` 红中字牌碰：wc=0 分支校验同型/显式 et 与首张一致/补杠牌同牌型，保留 `...meld` 字段；对 et31 红中碰要求 `tiles.length===3`；红中字牌碰缺红中/错牌型抛错。
- `canPeng`/`canGangFromDiscard` 红中目标：`hz && redTile && !(discardMeldable && meldable)` ⇒ false；否则天然红中 >=2/3；`useInClaims` 不作用于红中目标；`discardMeldable=true` 但合成 `meldable=false` 仍拒；缺门/已胡/`huedInXlch` 早退保留。
- `actions.claimMeldOptions` 返回 `{wildcard,useInClaims,redDragonMeld}`（hz 且任一启用）；`resolveClaims` 传；`concealedGang` 既有 meldable 门控后对红中传 `{wordDragon:true}`；`addedGang` 既有红中 meldable 门控/有效牌型最新查找/手牌校验/rob 流程不变（抢杠成功无 gang 事件；杠上炮按 S3 `gangShootSeq`/`gangTransfer`）。
- `view.claimsForMe`：hz 双门控 `isHongzhongVariant(variantOf(session)) && hzRulesOf(session.rules)`；play 阶段在 `!huedXlch` 块 counts[31]===4 且 meldable 时 push `{claim:'gang', tile: tileFromType(31)}`；复用同一 `hzRules` 给 et31 补杠候选；普通数牌候选/普通 xzdd/xlch 不变。
- 协议 `assertMahjongMeldView`：`et=31` 且 wc 缺省/0 时要求 kind∈{peng,gang,angang}、tiles 全红中且长度 peng=3/gang/angang=4、**`claimedTile` 必须缺省**；同时保留 wc>0 形状约束；`makeAddedGang` 对 et31 同样校验长度 3/无 claimedTile；更新 protocol 测试旧 `peng({effectiveType:31})` fixture 为红中牌。
- 听牌口径（D10）：保持 `ting.ts` 只数手牌红中 <4；补测试锁定 S5 红中副露后仍按旧口径，不改 S3/S4 测试。
- 客户端：暗杠既有 `MahjongMeld` 渲染牌背（不破坏普通暗杠）；红中碰/杠渲染红中牌面；Board 红中 gang/peng 按钮经现有组件显示/emit；`mahjong-claims` et31 无 claimedTile 隐藏红中与 rob 高亮测试。
- 测试防假绿：`useInClaims=false + discardMeldable=true` 数字牌负例；红中暗杠/补杠默认 false 负向配 true 正向；结算先 `finishMahjong`/显式 endReason 构造 ended；抢杠与杠上炮分开断言；客户端暗杠断言牌背而非红中牌面。

---

### Task 1: 协议 `effectiveType=31` 形状校验

**Files:**
- Modify: `packages/protocol/src/validate.ts`（`assertMahjongMeldView` et31 形状；import 保持）
- Test: Modify `packages/protocol/src/mahjong/hz-meld-validate.test.ts`

- [x] Step 1: 写失败测试：
  - 更新有效 fixture：`et=31`（wc 缺省/0）使用全红中 tiles（peng 3、gang 4、angang 4）；
  - 新增负例：`et=31` + `chi`；peng 1/2 张或含非红；gang/angang 3 张或含非红；`et=31` 携带 `claimedTile`；`et=31,wc=1` 已存在；
  - view/settlement 正例使用真实红中 et31 形状；保持非 hz 拒绝字段隔离用例（纯数牌 et4/wc0）。
- [x] Step 2: 跑红：`npm -C packages/protocol test -- src/mahjong/hz-meld-validate.test.ts`。
- [x] Step 3: 实现 `validate.ts` `et31` 形状校验（`et === 31 && (wc===undefined||wc===0)` → kind 限 peng/gang/angang、tiles 全 `isRedDragon`、长度 3/4/4）。
- [x] Step 4: `npm -C packages/protocol run build && npm -C packages/protocol test && npm -C packages/protocol run lint`。
- [x] Step 5: Commit `feat(protocol): 红中字牌副露 effectiveType=31 形状校验`。

### Task 2: shared 构造/门控/动作/杠分/番型/结算

**Files:**
- Modify: `packages/shared/src/mahjong/meld.ts`（`MeldWildcardOptions.useInClaims?`/`redDragonMeld?`；红中目标分支；`wildcardApplicable` require `useInClaims !== false`；`makeConcealedGang` wordDragon；`makeAddedGang` et31 碰长度校验）
- Modify: `packages/shared/src/mahjong/claims.ts`（红中目标门控 `discardMeldable && meldable`）
- Modify: `packages/shared/src/mahjong/actions.ts`（`claimMeldOptions` 显式 `useInClaims`/`redDragonMeld`；`concealedGang` wordDragon）
- Test: 新增 `packages/shared/src/mahjong/hz-s5-word.test.ts`

**Interfaces:**
```ts
export interface MeldWildcardOptions {
  wildcard: Tile;
  useInClaims?: boolean;
  redDragonMeld?: boolean;
}
export function makeConcealedGang(hand, tile, options?: { wordDragon?: boolean })
```
- `claimMeldOptions(s)`：`hz && wildcardTileOf(s.rules)` 且 `(useInClaims || (discardMeldable && meldable))` 时返回 `{ wildcard, useInClaims: hz.wildcard.useInClaims, redDragonMeld: discardMeldable && meldable }`。
- `actions.concealedGang`：既有红中 meldable 门控后 `wordDragon = hz && meldable && isWildcardTile(action.tile, rules)`；传 `{ wordDragon: true } | undefined`。

- [x] Step 1: 写失败测试（沿用覆写 variant/rules 建局模式；`hzRules` patch 支持 `meldable`/`discardMeldable`/`useInClaims`）：
  - 构造：makePeng/makeMeldedGang 红中目标 `{wildcard,redDragonMeld:true}`（2/3 红、字段 et31/wc0、无 claimedTile、不足抛错）；不传 redDragonMeld 保持旧形状；`useInClaims=false + redDragonMeld:true` 非红中目标 1天然+2红抛错（不耗红）；`useInClaims=true` 非红中目标保持 S4 天然优先/补足；makeConcealedGang wordDragon 4 红成功/非红抛错/3 红抛错/旧形状不变；makeAddedGang 红中字牌碰（et31,wc0，长度3无 claimedTile）补杠成功保留字段/缺红/错牌型拒/et31 带 claimedTile 或非3张拒；
  - 门控：`meldable=true,discardMeldable=false` 红中弃牌 canPeng/canGang false + claimCandidates 空；合成 `discardMeldable=true,meldable=false` false；`discardMeldable=true,meldable=true` 2红 peng/直杠 false、3红 peng+gang true、1红 false、`useInClaims=true/false` 不影响红中计数、缺门目标 false、目标红中不借其他牌；
  - **独立组合用例（H2）**：规则 `{meldable:true,discardMeldable:true,useInClaims:false}`：2/3 红中弃牌可 peng/gang 且动作产出 et31/wc0；数牌弃牌下手牌 `[5m,中,中]` 无 peng/gang 候选、伪造 claim 抛 `不能碰/杠这张牌`；直接 `makePeng/makeMeldedGang` 传 `{wildcard:RED,useInClaims:false,redDragonMeld:true}` 非红中目标抛不足牌错；
  - 动作流：红中弃牌 → claim peng（2红）meld 字段/手牌/转播；claim gang（3红）meld 4红字段/杠事件/补牌；`discardMeldable=false` 无窗口/候选空；`meldable=true` 4红 concealedGang → angang 字段 et31/wc0/杠事件（payers 2×）/补牌；3红+其他抛错；`meldable=false` 抛 `红中不能暗杠`；红中字牌碰后 addedGang 红中 → gang 字段保留/added 杠事件（1×）/补牌；有等待红中者开 rob 窗口（asWinningTile=false 无抢杠直接补杠；true 抢杠胡成立副露仍 peng/无 gang 事件）；手无红中伪造 addedGang 抛 `没有可补杠的牌`；
  - 杠分/结算：`directGangMode='contract'|'everyone'` 直杠支付事件；红中字牌暗杠/补杠/直杠 `addGangEvent` 支付；杠上炮拆两组：(a) `et31` 红中字牌杠（如 4 红暗杠，墙顶放**非红中**牌）杠后补牌打出被胡，断言 `transfer`/`refund` `ref` 指向红中字牌 `gang.seq`、`gang.tile` 为红中、`gangTransfer` 三档、零和；(b) S3 数牌暗杠+红中弃牌 `discardHuable=true` 组合回归单列；结算先 `finishMahjong`/显式 `endReason` 构造 ended 再 `settleMahjong`；
  - 番型/根/听牌：构造/动作产物红中字牌碰/杠 `effectivePatterns=false` 对对胡计入、清一色等 false、`meldHasWildcardSubstitution(meld)===false` 与 `createHzFeatureContext(...).hasWildcardMeldSubstitution===false`；`kongCount` 计入红中字牌杠；`rootIncludesKong=true` 时 `naturalKongs/rootCount` 不计红中字牌杠；`perGang` 配置影响（若适用）；`tingTiles`/`checkHu` 含红中字牌副露正常；己方红中碰/杠后手牌红中<4 仍列红中（D10 旧口径锁定）。
- [x] Step 2: 跑红：`npm -C packages/shared test -- src/mahjong/hz-s5-word.test.ts`。
- [x] Step 3: 实现 `meld.ts`/`claims.ts`/`actions.ts`。
- [x] Step 4: `npm -C packages/protocol run build && npm -C packages/shared run build`；跑绿新测试 + `npm -C packages/shared test -- src/mahjong/hz-s4-claims.test.ts src/mahjong/hz-claims-gates.test.ts src/mahjong/hz-s3-discard.test.ts src/mahjong/actions.test.ts src/mahjong/tiles.test.ts src/mahjong/tdh/tdh.test.ts src/mahjong/sx/sx.test.ts` + lint。
- [x] Step 5: Commit `feat(shared): meldable/discardMeldable 红中字牌副露/暗杠/补杠`。

### Task 3: game-service 视图按钮/记录/出站

**Files:**
- Modify: `packages/game-service/src/games/mahjong/view.ts`（hzRules 提前；4 红暗杠候选）
- Test: 新增 `packages/game-service/test/mahjong-hz-s5-view.test.ts`

- [x] Step 1: 写测试：
  - 真实红中弃牌 `discardMeldable=true,meldable=true`：seat 2 红 → `claimsForMe` 含 `peng`、不含 `gang`；3 红 → `gang`+`peng`；`claimCandidates` 一致；与 `discardHuable=true` 组合胡/碰杠选项顺序（hu 优先）不回归；默认 `discardMeldable=false` / `meldable=true,discardMeldable=false` 无窗口/无候选/伪造窗口仅 pass；**`useInClaims=false` 组合下数字牌手 `[5m,中,中]` 伪造窗口无 peng/gang（精确断言）**；
  - play 4 红手牌：`meldable=true` `claimsForMe` 含 `{claim:'gang', tile:RED}`；`meldable=false` 不含；3红+其他精确断言 `!claimsForMe.some(o => o.claim==='gang' && o.tile?.s===4)`（手牌可含其他 4 张数牌时仍成立）；红中字牌碰（et31,wc0）+ 手红中 `meldable=true` 含补杠候选、默认隐藏；普通数牌暗杠/补杠不回归；
  - 动作流产生红中字牌碰/直杠/暗杠/补杠后 view.melds 保留 `effectiveType:31,wildcardCount:0`，`validateOutbound`（hz view/settlement）通过；`buildMahjongRecord` 保留字段、34 位；普通变体无字段；`claimsForMe` 与共享 `canPeng/canGangFromDiscard` 交叉断言；
  - 缓存契约不回归。
- [x] Step 2: 跑红：`npm -C packages/protocol run build && npm -C packages/shared run build && npm -C packages/game-service test -- test/mahjong-hz-s5-view.test.ts`。
- [x] Step 3: 实现 `view.ts`。
- [x] Step 4: 跑绿新测试 + `npm -C packages/game-service test -- test/mahjong-hz-s4-view-record.test.ts test/mahjong-hz-s3-view.test.ts test/mahjong-hz-view-cache.test.ts` + lint。
- [x] Step 5: Commit `feat(game-service): 红中字牌副露/暗杠/补杠视图候选与记录出站`。

### Task 4: 客户端按钮/展示最小测试

**Files:**
- Test: Modify `apps/client/test/mahjong-board.test.ts`、`apps/client/test/mahjong-tile-meld.test.ts`、`apps/client/test/mahjong-claims.test.ts`（预计无生产代码改动；如测试暴露问题最小修复）

- [x] Step 1: 写测试：
  - Board play 当前玩家 `claimsForMe` 含 `{claim:'gang', tile:RED}`：按钮显示/点击 emit `concealedGang`（手 4 红）或 `addedGang`（手 1 红+红中碰）；claim 窗口含红中 `peng`/`gang` 选项点击 emit `{type:'claim',claim:'peng'|'gang'}`；`meldable=false` 视图无选项不显示（服务端控制）。
  - `MahjongMeld` 红中字牌碰/杠渲染红中牌面；红中暗杠渲染 4 张牌背（保持既有暗杠视觉约定）。
  - `mahjong-claims`：`et31,wc0` 无 `claimedTile` 红中字牌副露隐藏来源座红中；rob 窗口 `claimSource` 高亮 `et31` 红中碰（key 含 index）；`meldKey` 对 et31 红中副露（无 claimedTile）有效。
- [x] Step 2: 跑红（如预期绿则确认行为并记录）。
- [x] Step 3: 必要最小修复（不得改普通暗杠牌背/新增视觉/计时器）。
- [x] Step 4: `npm -C packages/protocol run build`；跑绿 `mahjong-board/mahjong-tile-meld/mahjong-claims/mahjong-keys/audio` + `npm -C apps/client run lint`。
- [x] Step 5: Commit `test(client): 红中字牌副露/按钮与牌河隐藏最小覆盖`（如有修复用 fix）。

### Task 5: 文档/开闸推进 + 代码审查 + 全量验证 + 完成记录

**Files:**
- Modify: `docs/games/mahjong.md`（§8 补 S5 完成语义；218 行剩余项删 `meldable`；148/235 摘要补 S5 已完成；全部 `S5–S7`→`S6–S7`）
- Modify: `packages/shared/src/mahjong/doc-sync.test.ts`（三处 `toContain('S5–S7')`→`S6–S7` 且 `not.toContain('S5–S7')`；新增 S5 旧文不存在锚点）
- Modify: `admin/app.js`（全部 `S5–S7`→`S6–S7`，补 S5 已实现文案）
- Modify: `scripts/verify-admin-static.mjs`（注释/断言 `S6–S7`，增加 `!app.includes('S5–S7')`）
- Modify: `docs/superpowers/plans/deviation-ledger.md`、本 plan 完成记录

- [x] Step 1: 先改 doc-sync 测试跑红（旧文档含 S5–S7/缺 S5 锚点）：`npm -C packages/shared test -- src/mahjong/doc-sync.test.ts`。
- [x] Step 2: 更新 docs/admin/静态闸断言；负检查范围仅 `docs/games/**`、`admin/**`、`scripts/verify-*`、业务代码（排除 `docs/superpowers/**`、doc-sync/verify 的负断言、台账历史段）；跑绿 doc-sync + `node scripts/verify-admin-static.mjs` + admin 三个探针（config-tabs/mahjong/hz）。
- [x] Step 3: Commit `docs(hz): S5 红中字牌副露文档与开闸提示推进到 S6–S7`。
- [x] Step 4: 派独立 subagent 代码审查本片 diff（`2072a2a..HEAD`），Critical/Important 必修+补测，结论写入 spec §9.2/plan。
- [x] Step 5: 修复审查问题并跑受影响测试。
- [x] Step 6: 全量验证（严格构建顺序）：
  - `npm -C packages/protocol run build && npm -C packages/protocol test`
  - `npm -C packages/shared run build && npm -C packages/shared test && npm -C packages/shared run lint`
  - `npm -C packages/game-service test && npm -C packages/game-service run lint`
  - `npm -C packages/user-service test -- test/record-mahjong-write.test.ts test/records.mahjong.test.ts` + lint
  - `npm -C packages/room-service test -- test/record-mahjong.test.ts`
  - `npm -C packages/api-gateway test -- test/proxy.gateway.test.ts`
  - `npm -C apps/client test && npm -C apps/client run lint`（app-endpoint 既有环境失败区分）
  - `node scripts/verify-admin-static.mjs` + admin-config-tabs/mahjong-rules/hz-rules probes
  - 记录测试数/oracle/性能（阈值未改）；确认 `AGENTS.md` 未暂存。
- [x] Step 7: 更新 spec §9.2/plan 完成记录、deviation-ledger（提交 SHA、验证证据、已知边界与 S6 建议；明确 D10：维持 `ting.ts` 仅数手牌红中<4、己方 et31 碰/杠后仍列红中、S3/S4 测试未改，关闭 S3 遗留复核项）；Commit `docs(hz): S5 实现完成记录与台账同步`。
- [x] Step 8: 推送 dev；部署测试服 `bash scripts/deploy/deploy-dev.sh`（gh 不在 PATH 按 handoff §5 临时 token，不打印 token/不改配置）；工作区仅保留既有 `AGENTS.md`。

## 计划审查记录

### 计划对抗审查 v1（独立 reviewer，2026-12-20）

结论：可开工（无阻断）；2 高 + 7 低已并入：

| 级别 | 编号 | 发现 | 处置 |
|---|---|---|---|
| 高 | H1 | 红中字牌杠耗尽 4 红，补牌不可能红中；杠上炮夹具误用 S3 场景假绿 | Task2/3 拆两组夹具（et31 杠+非红中补牌被胡 ref 指向红中字牌 gang；S3 组合回归单列）；settlement 注明 ended |
| 高 | H2 | 未独立锁 `useInClaims=false + discardMeldable&&meldable=true` | Task2 新增独立组合用例；Task3 视图交叉精确断言 |
| 低 | L1 | spec 协议不改表述与 D7 冲突/D4 缺 useInClaims | spec §2.1/§8/D4/§4.1 已同步 |
| 低 | L2 | et31 未拒 claimedTile | D1/D7/§4.1/Task1/Task2：协议与 makeAddedGang 拒绝 et31+claimedTile |
| 低 | L3 | hasWildcardSubstitution 非 HandFeatures 字段 | 改用 `meldHasWildcardSubstitution`/`createHzFeatureContext` |
| 低 | L4 | 文档摘要漏 S5 已完成 | Task5 补 148/235 |
| 低 | L5 | grep 残留排除集未定 | Task5 限定负检查范围 |
| 低 | L6 | 台账 S3 ting 复核项未关闭 | Task5 完成记录明确 D10 关闭 |
| 低 | L7 | Task3 断言过宽 | 改精确 `!claimsForMe.some(...tile.s===4)` |


## 代码审查记录

### 代码审查（独立 reviewer，2026-12-20，`2072a2a..7616767`，修复 `d150118`）

- 结论：无 Critical / Important；5 项 Minor（H1 独立组合伪造 claim 精确错误、rob 无 transfer/refund+缺红夹具、直杠/补杠视图记录出站、perGang 红中字牌杠计分、JSDoc/占位标题）已在 `d150118` 修复/补测。

## 完成记录（2026-12-20）

- 提交：`4d2c9b9`（spec/plan + 对抗审查处置）→ `9fcfe91`（Task1 协议 et31 形状校验）→ `7cdb67e`（Task2 shared 字牌副露/暗杠/补杠/杠分/番型/结算与测试）→ `f743ffc`（Task3 game-service 暗杠候选/视图记录出站）→ `953ce2e`（Task4 客户端按钮/展示最小测试）→ `7616767`（Task5 文档/开闸推进 S6–S7）→ `d150118`（代码审查 Minor 修复）；本完成记录随收口文档提交。
- 实现范围：协议 `assertMahjongMeldView` 对 `et=31,wc=0` 校验 kind∈{peng,gang,angang}、全红中、碰3/杠4、禁 claimedTile；`MeldWildcardOptions` 增加 `useInClaims?`/`redDragonMeld?` 与红中阶段构造 `et31,wc0`；`makeConcealedGang` `{wordDragon}`；`makeAddedGang` 红中碰补杠保留字段并校验形状；`canPeng/canGangFromDiscard` 红中目标要求 `discardMeldable && meldable`；`actions.claimMeldOptions` 显式 `useInClaims`/`redDragonMeld`，`concealedGang` 传 `wordDragon`；`view.claimsForMe` 增加 4 天然红中暗杠候选；行为测试覆盖碰/直杠/暗杠/补杠/抢杠、directGang/杠上炮三策略、结算零和、番型根/perGang；客户端红中按钮/副露/暗杠牌背/牌河隐藏测试。
- 验证证据：protocol build+466 tests；shared build+800 tests（含 oracle+compact 50、performance 单独通过阈值未改）+lint；game-service 357 tests+lint；user-service record 18 tests+lint；room-service record-mahjong 3 tests；api-gateway proxy 63 tests；client 2240 passed/2 skipped（既有 app-endpoint 环境失败区分）+vue-tsc lint；admin static 879 checks + config-tabs/mahjong-rules/hz-rules 探针；doc-sync 通过。
- 听牌红中候选口径（D10）：按总设计 §4.2.4 维持 `ting.ts` 仅数手牌红中<4；己方红中碰/杠后仍列红中（S3/S4 测试未改），关闭 S3 台账遗留复核项；若产品改为全可见计数需另立片。
- 暗上线状态：红中两变体种子/探针/默认配置保持 `enabled=false`，**S6–S7 完成前禁止开启**；未实现 S6 `exchangeable` / S7 客户端完整交互/后台/conformance；未提交 `AGENTS.md`。
- 已知边界/下一片：S6 `exchangeable=true`（协议形状放宽/引擎校验/出站/客户端选牌/自动选牌）；S7 客户端完整交互/后台/探针/完整红中章节/conformance 新 slice 收口。既有缺口：`passedHu` 不清空；红中一炮多响物理弃牌 L-2。
