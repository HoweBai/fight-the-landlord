# 红中麻将 S4：`useInClaims` 副露模型/构造/补杠/抢杠/协议校验/记录 schema/客户端展示实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 按总设计 v4 §10 S4 交付 `useInClaims`：天然优先 + 红中补足碰/直杠、`effectiveType/wildcardCount/claimedTile` 副露、按有效牌型补杠/抢杠/视图候选、协议值域校验、记录 schema 校验与保留、客户端副露 key/展示/claimed 隐藏；开闸提示推进到 `S5–S7`。

**Architecture:** `protocol/validate.ts` 导出 `assertMahjongMeldView` 作为副露值域真源（view/settlement/user-service 复用）；`shared/meld.ts` 扩展 `makePeng/makeMeldedGang`（可选 `MeldWildcardOptions`）与 `makeAddedGang`；`shared/claims.ts` 扩展 `canPeng/canGangFromDiscard`；`shared/actions.ts` 接入 claim 构造、`addedGang` 有效牌型查找/手牌校验；`game-service/view.ts` 补杠候选按有效牌型；client `meldKey`/`claimSource` 按有效牌型+副露下标唯一化。

**Tech Stack:** TypeScript monorepo，Vitest，Vue3（client），原生 JS scripts；本机无 pnpm，用 `npm -C <pkg>`。

**Spec:** `docs/superpowers/specs/2026-12-20-hz-useinclaims-s4-design.md`（v2，含设计对抗审查处置）；上游总设计 v4 §4.2.2/§6.5/§6.6/§10；基线 `aece250`。

## Global Constraints

- **S4 边界**：不做 S5（`meldable`/`discardMeldable` 红中字牌副露/暗杠/补杠/杠分/番型/按钮）、S6（`exchangeable`）、S7（客户端完整交互/后台表单/conformance 新 slice）；不改协议动作/规则默认；不改红中种子/默认配置（保持 `enabled=false`），不开启玩法；不提交工作区既有 `AGENTS.md`（全程显式路径 `git add`，不暂存/不覆盖）。
- **普通变体零回归**：`xzdd`/`xlch`/`tdh`/`sx` 普通副露字段缺省、`makePeng/makeMeldedGang/makeAddedGang` 不传 options 行为/形状不变；实际耗时/阈值（oracle、compact、performance）不动。
- **构建纪律**：`protocol`/`shared` 的 `main/types` 指向 `dist`。改 protocol 后 `npm -C packages/protocol run build`；改 shared 后先 `npm -C packages/protocol run build` 再 `npm -C packages/shared run build`；game-service/user-service/room-service/api-gateway 读 dist，测试前必须完成 build。
- **TDD**：每任务先写失败测试 → 跑红（记录实际失败）→ 最小实现 → 跑绿 → 小步提交；commit 末尾带
  `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。
- `noUnusedLocals`/`noUnusedParameters` 开启；各包 lint 必过。
- 已知环境性失败区分记录：client `test/app-endpoint.test.ts` 既有 `.mjs` SyntaxError；user-service 2 auth suite 缺 bcrypt。
- 文档/开闸：`docs/games/mahjong.md` / `doc-sync.test.ts` / `admin/app.js`（17 处）/ `verify-admin-static.mjs` 全部把 `S4–S7` 推进为 `S5–S7`；S4 锚点只用旧文确实不存在的词（`effectiveType`、`wildcardCount`、`claimedTile`、`effectiveMeldType`、`S4 已完成`）。

## Review Focus（实现自检）

- `assertMahjongMeldView(v, path, variant: MahjongVariant | undefined)`：`variant` 用 `isMahjongVariant` 窄化；view `melds[seat]` 每座数组+每项；settlement `meldsBySeat` 每项；hz 约束 `effectiveType 0..31`、`wildcardCount 0..3`、`wildcardCount>0 ⇒ effectiveType 0..26 且 kind∈{peng,gang}`、`effectiveType=31 ⇒ wildcardCount 缺省/0`；非 hz 任一字段出现（含 0/null）拒绝；tileMode 校验 tiles/claimedTile；`fromSeat` 数字。
- `MeldWildcardOptions` 仅 hz+useInClaims 由调用方传入；目标必须为 `s<=2` 非红中，天然同型优先；天然足够输出普通副露（无特殊字段/无 `claimedTile`）；`wildUsed>0` 输出 `tiles=[天然...,红中...,claimed]`、`effectiveType=tileType(tile)`、`wildcardCount=wildUsed`、`claimedTile={...tile}`；`makeAddedGang` 保留字段/`claimedTile`、要求天然有效牌、拒绝红中/错牌型/畸形。
- `canWildcardClaim`：双门控 hz + `useInClaims`、目标非缺门非红中数牌、`天然+红中 >= need`；`useInClaims=false` 行为与 S3 一致；红中目标仍走 `discardMeldable` 门控；`allowOverFour` 不在此处预拒绝（只由分解/ting/oracle 过滤，补组合测试）。
- `actions.addedGang`：按 `effectiveMeldType` 从末尾取最新匹配碰；开抢杠窗口前校验手牌含 `action.tile`（缺则 `没有可补杠的牌`）；`applyAddedGangNow` 仍用 `makeAddedGang`；抢杠/补牌流程不变。
- `view.claimsForMe` 补杠候选：循环对 xzdd/xlch/hz 全部四川系执行（不得整体放进 `if (hz)`，否则普通补杠回归）；仅 `hzRules = isHongzhongVariant(variant) && hzRulesOf(session.rules)` 用于 `et===31 && !meldable` 门控；从末尾向前遍历按 `et` 去重只出最新候选；`et` 仅 0..26 或（hz）31；候选牌 `tileFromType(et)`；手牌含天然该牌；移除未用 `isWildcardTile` import。
- `makeAddedGang` 增强：`wildcardCount` 若存在须整数 0..3；`wc>0` 要求至少 1 张非红中、红中数===wc、其余牌型===et、`tileType(补杠牌)===et`；普通路径须 `tileType(补杠牌)===tileType(meld.tiles[0])` 且显式 `effectiveType` 为整数并与首张一致。
- 客户端：`meldKey(seat, meld, index?)` 用 `effectiveType ?? 首张 type` 并追加可选 index；`parseMeldKey` 兼容 3/4 段（3 段返回旧形状无 index）；`claimSource` 按有效牌型匹配且传 index；Board/useTableSound 所有 `meldKey` 调用传 index；`MahjongMeld`/`Settlement` 仍渲染实际牌面。
- 深拷贝：`actions.cloneSession`、`view.melds`、`settle.meldsBySeat`、`record` 的 `claimedTile` 均为副本；测试引用不等。
- 测试防假绿：消耗优先级用「红中排在天然前」的夹具；`useInClaims=false` 负向配 true 正向；补杠候选用 `wc=2`（`tiles[0]` 为红中）夹具；协议负例用合法基底只改单字段；user-service 用合法 34 位+hz 基底只破坏 meld 字段并断言原因含 `melds` 且事务未调用。

---

### Task 1: 协议副露值域校验 + view/settlement 接入

**Files:**
- Modify: `packages/protocol/src/validate.ts`（导出 `assertMahjongMeldView`；接入 `assertMahjongPlayerView`/`assertMahjongSettlement`）
- Test: 新增 `packages/protocol/src/mahjong/hz-meld-validate.test.ts`

**Interfaces:**
```ts
export function assertMahjongMeldView(
  v: unknown,
  path: string,
  variant: MahjongVariant | undefined,
): asserts v is MahjongMeldView
```
- 基础校验：`isObj`；`kind ∈ {peng,gang,angang,chi}`；`tiles` 非空数组且逐张 `assertTile(..., tileMode)`；`claimedTile` 可选 `assertTile`；`fromSeat` 可选 `assertNum`。
- 特殊字段：hz 时 `effectiveType` 可选整数 0..31、`wildcardCount` 可选整数 0..3；`wildcardCount>0 ⇒ effectiveType∈0..26 && kind∈{peng,gang}`；`effectiveType=31 ⇒ wildcardCount undefined/0`；非 hz 任一字段 !== undefined ⇒ `ProtocolError`。
- view：`v.variant` 用 `isMahjongVariant` 窄化；`melds[seat]` 必为数组并逐项调用；settlement: `meldsBySeat[].melds` 逐项调用。

- [x] Step 1: 写失败测试（`hz-meld-validate.test.ts`；`validate.ts` 需 import `isHongzhongVariant`、`type MahjongMeldView`）：合法 hz 普通碰/`effectiveType=13,wc=1`/`effectiveType=31,wc=0`/31 无 wc/边界 0/26/27/30/31/claimedTile；非法值域/非整数/constraint/`angang`+`wc>0`/`chi`+`wc>0`/空 tiles/非法 kind/非法 tile/风牌；普通变体（xzdd/xlch/tdh/sx/缺省）出现任一字段拒绝、普通副露通过；view 与 settlement 正反；`melds[seat]` 非数组负例；直接调用导出函数正反。
- [x] Step 2: 跑红：`npm -C packages/protocol test -- src/mahjong/hz-meld-validate.test.ts`。
- [x] Step 3: 实现 `validate.ts`。
- [x] Step 4: `npm -C packages/protocol run build && npm -C packages/protocol test && npm -C packages/protocol run lint`（如存在）；回归 `npm -C packages/protocol test` 全绿。
- [x] Step 5: Commit `feat(protocol): 红中副露 effectiveType/wildcardCount 值域校验与出站接入`。

### Task 2: shared `useInClaims` 构造/门控/补杠/抢杠/联动

**Files:**
- Modify: `packages/shared/src/mahjong/meld.ts`（`MeldWildcardOptions`；`makePeng/makeMeldedGang` 可选 options；`makeAddedGang` 癞子碰+保留字段；import `isRedDragon`/`tileType`）
- Modify: `packages/shared/src/mahjong/claims.ts`（`canWildcardClaim`；`canPeng`/`canGangFromDiscard`）
- Modify: `packages/shared/src/mahjong/actions.ts`（`claimMeldOptions`；resolveClaims peng/gang；`addedGang` effectiveType 最新查找 + 手牌校验；cloneSession claimedTile 深拷贝）
- Modify: `packages/shared/src/mahjong/settle.ts`（`meldsBySeat` claimedTile 深拷贝，如需要）
- Test: 新增 `packages/shared/src/mahjong/hz-s4-claims.test.ts`

**Interfaces / 细节：**
```ts
export interface MeldWildcardOptions { wildcard: Tile }
export function makePeng(hand, tile, fromSeat, options?: MeldWildcardOptions)
export function makeMeldedGang(hand, tile, fromSeat, options?: MeldWildcardOptions)
```
- 天然优先消耗（天然同型先取满 `need`，不足用红中补）：peng need 2 / 直杠 need 3；`wildUsed===0` 输出旧形状（普通副露无特殊字段/`claimedTile`）；`wildUsed>0` 输出 `tiles=[...natural,...wild,tile]`、`claimedTile:{...tile}`、`effectiveType:tileType(tile)`、`wildcardCount:wildUsed`；目标非数牌（红中/风）传 options 仍走旧同型路径；不足抛 `ProtocolError`。
- `makeAddedGang`：`wc=meld.wildcardCount??0`；`wc>0` 校验 `effectiveType∈0..26`、`tiles.length===3`、红中数===wc、其余牌型===et、`tileType(tile)===et`；否则旧同型校验且显式 `effectiveType` 与该型一致；`take(hand,tile,1)`；返回 `{ ...meld, kind:'gang', tiles:[...meld.tiles, ...removed] }`。
- `canWildcardClaim(session, player, tile, need)`：双门控 hz + `useInClaims`、`tile.s<=2`、非红中、非缺门；`natural+wild>=need`；`canPeng` 红中门控后尝试 need2 再 fallback；`canGangFromDiscard` 红中门控后尝试 need3 再 fallback `canMeldedGang`。
- `actions.ts`：`sessionHzRules(s) && hz.wildcard.useInClaims` → `{ wildcard: wildcardTileOf(s.rules)! }`；resolveClaims 传 options；`addedGang` 先红中门控，再从末尾找 `m.kind==='peng' && effectiveMeldType(m)===tileType(action.tile)`（无则 `没有可补杠的碰`），校验手牌含 action.tile（无则 `没有可补杠的牌`），然后 robbers/窗口/applyAddedGangNow。

- [x] Step 1: 写失败测试（`hz-s4-claims.test.ts`，建局沿用 S2/S3 模式：DEFAULT_CHENGDU_RULES + 108 张建局后覆写 variant/rules；**只测 shared 可导入模块**，view 断言留给 Task 3；`actions.ts` 需 import `wildcardTileOf`/`effectiveMeldType`/`type MeldWildcardOptions`）：
  - 构造：peng 2天然/1天然+1红/0天然+2红；直杠 3天然/2+1/1+2/0+3；**夹具手牌顺序红中排在天然前**并断言剩余手牌（天然足够时红中必须留手、天然先被移除）；目标红中传 options 仍旧同型；天然足够无特殊字段/无 claimedTile；不足抛错；
  - makeAddedGang：wc=1/wc=2（tiles[0]=红中）天然 X 补杠成功保留字段/claimedTile；红中补杠拒；错牌型拒（普通路径 `tileType(tile)!==tileType(tiles[0])` 与癞子路径分别覆盖）；全红中 `wc=3`/畸形/非法 wc 拒；普通碰输出不变；显式 effectiveType 与首张不一致普通形状拒；
  - canPeng/canGangFromDiscard 矩阵 true/false（useInClaims 双向、缺门、红中目标 discardMeldable false/true、天然数 0/1/2/3、claimCandidates 一致）；
  - 动作流：discard X → claim peng（1天然+1红 与 0天然+2红）字段/手牌/转播；claim gang（1天然+2红/0天然+3红）事件/补牌；useInClaims=false 伪造 claim（手动设 `candidates:[seat]`）抛具体 `不能碰/杠这张牌`；
  - 癞子碰补杠（shared 可测部分）：addedGang X 成功保留字段；手仅红中/缺牌伪造 addedGang 抛 `没有可补杠的牌` 且不打开抢杠窗口；`applyAddedGangNow` 补牌；`makeConcealedGang`/`concealedGang` 暗杠禁癞子；
  - 癞子碰后 addedGang X 开抢杠窗口（等待 X 者），抢杠胡/无人抢杠两种结果；副露仍 peng/升级 gang 字段保留、来源手牌物理移除；
  - 暗杠禁癞子：3 天然 X + 红中 `concealedGang` 抛错、无候选；4 天然 X 正常；
  - `allowOverFour=false + useInClaims`：claims 不预拒绝；构造含超 4 有效同型的副露/手牌后 `huDecompositions`/`tingResult` false 侧无分解、true 侧有（用夹具锁定边界）；
  - 联动：癞子碰后 `tingTiles`/`checkHu` 按有效牌型；`scoreBestHand`（effectivePatterns true/false，清一色/对对胡）由构造字段驱动；天然四张根不计癞子部分；`cloneSession`（apply 动作后新 session 的 meld `claimedTile` 引用不等）与 `settleMahjong().meldsBySeat` `claimedTile` 深拷贝；
- [x] Step 2: 跑红：`npm -C packages/shared test -- src/mahjong/hz-s4-claims.test.ts`。
- [x] Step 3: 实现 `meld.ts`、`claims.ts`、`actions.ts`、`settle.ts`。
- [x] Step 4: `npm -C packages/protocol run build && npm -C packages/shared run build`；跑绿新测试 + `npm -C packages/shared test -- src/mahjong/actions.test.ts src/mahjong/tiles.test.ts src/mahjong/hz-claims-gates.test.ts src/mahjong/hz-s3-discard.test.ts src/mahjong/tdh/tdh.test.ts src/mahjong/sx/sx.test.ts` + `npm -C packages/shared run lint`。
- [x] Step 5: Commit `feat(shared): useInClaims 癞子碰杠构造/补杠有效牌型与抢杠联动`。

### Task 3: game-service 视图补杠候选 + 记录/视图深拷贝与出站

**Files:**
- Modify: `packages/game-service/src/games/mahjong/view.ts`（import shared `effectiveMeldType`、protocol `isHongzhongVariant`；补杠候选按有效牌型最新+去重；`melds` 输出 clone `claimedTile`；移除未用 `isWildcardTile`；循环不得整体包在 hz 分支）
- Test: 新增 `packages/game-service/test/mahjong-hz-s4-view-record.test.ts`

- [x] Step 1: 写测试：
  - claim 窗口 claimCandidates/claimsForMe：useInClaims=true 手 1天然+1红/2红 含 `peng`；3红/2+1天然 含 `gang`；false 不含；缺门目标不含；与共享 canPeng/canGangFromDiscard 一致；
  - play 补杠候选：癞子碰 `wc=2`（`tiles[0]` 为红中）+ 手天然 X → `{claim:'gang', tile:X}`；手仅红中 → 无；`wc=1` 同；同座两组同型癞子碰只出 1 个候选（最新）；红中字牌碰 `effectiveType=31` 在 meldable=false 隐藏、true 显示；普通 `xzdd`/`xlch` 数牌碰候选仍出现；
  - 真实 `applyMahjongAction` 产生癞子碰后 `buildMahjongView.melds` 保留 `effectiveType/wildcardCount/claimedTile` 且 `claimedTile` 为副本（改 view 不污染 session/引用不等），`validateOutbound`（`game.state_update`）通过；普通变体视图无字段；
  - `buildMahjongRecord` 保留字段与 `claimedTile` 深拷贝（修改 record 不影响 session）；结算 `meldsBySeat` 保留并深拷贝；`validateOutbound` hz view/settlement 带字段通过；
  - 视图缓存/听牌不回归（可复用 S2 测试断言）。
- [x] Step 2: 跑红：`npm -C packages/protocol run build && npm -C packages/shared run build && npm -C packages/game-service test -- test/mahjong-hz-s4-view-record.test.ts`。
- [x] Step 3: 实现 `view.ts`（+ 若 `record.ts` 需补 clone）。
- [x] Step 4: 跑绿新测试 + `npm -C packages/game-service test -- test/mahjong-hz-view-cache.test.ts test/mahjong-hz-s3-view.test.ts test/mahjong-xlch-view-record.test.ts` + `npm -C packages/game-service run lint`。
- [x] Step 5: Commit `feat(game-service): 红中癞子副露补杠候选/视图记录字段与出站校验`。

### Task 4: user-service 记录副露 schema 校验

**Files:**
- Modify: `packages/user-service/src/rpc/record.rpc.controller.ts`（import `assertMahjongMeldView`；`invalidMahjongReason` 校验 `seats[].melds`，catch 加中文前缀）
- Test: Modify `packages/user-service/test/record-mahjong-write.test.ts`（复用 FakeMahjongDb/mkMahjongReq 追加 describe/it）

- [x] Step 1: 写测试：
  - hz 合法 `seat.melds`（普通碰、`effectiveType=13,wildcardCount=1,claimedTile`、`effectiveType=31,wildcardCount=0`）接受，落库 JSON 保留字段（断言 `seat params melds` 解析后含字段）；
  - hz 非法字段（值域/组合/angang+wc>0/普通变体带字段）拒绝 `BAD_PARAM`：用合法基底只破坏 meld 字段（hz/tdh/sx 用 34 位 hand+finalHand，xzdd/xlch 用 27 位），断言 message 含 `melds` 且 `db.records/players` 长度 0、`db.queries` 长度 0（事务未调用）；
  - `melds` 缺省/空数组放行旧请求。
- [x] Step 2: 跑红：`npm -C packages/protocol run build && npm -C packages/shared run build && npm -C packages/user-service test -- test/record-mahjong-write.test.ts`。
- [x] Step 3: 实现 `invalidMahjongReason`（import/loop/catch 中文前缀）。
- [x] Step 4: 跑绿该文件 + 相邻 `records.mahjong.test.ts`（若可运行）+ `npm -C packages/user-service run lint`。
- [x] Step 5: Commit `feat(user-service): 麻将记录副露 effectiveType/wildcardCount 校验`。

### Task 5: 客户端副露展示/key/claimSource

**Files:**
- Modify: `apps/client/src/game/mahjong-keys.ts`（可选 index；effectiveType 优先；parse 3/4 段）
- Modify: `apps/client/src/game/mahjong-claims.ts`（rob 按 effectiveType 匹配 + 传 index）
- Modify: `apps/client/src/components/table/mahjong/MahjongBoard.vue`（所有 `meldKey` 调用传副露下标）
- Modify: `apps/client/src/composables/useTableSound.ts`（`mahjongMeldKeys` 传 index）
- Test: `apps/client/test/{mahjong-keys,mahjong-tile-meld,mahjong-claims,mahjong-board}.test.ts`

- [x] Step 1: 写测试：
  - `meldKey`：effectiveType 优先（tiles[0] 红中、effectiveType=13,wc=2 ⇒ `seat:peng:13`）；无字段旧行为；带 index 4 段 key 区分同座同型；`parseMeldKey` 4 段 round-trip 与 3 段旧形状兼容（3 段对象无 `index` 键）；**删除旧 malformed `'0:peng:1:2'` 并补非法 4 段（`0:peng:1:-1`/`0:peng:1:1.5`/`0:peng:0:x`/5 段）**；effectiveType 非法（-1/99/1.5）回退首张；
  - `MahjongMeld` 渲染癞子碰/杠（tiles `[5m,中,5m]` 等）显示 `万5/中/万5` 与赤龙素材，不破坏尺寸/pop 测试；
  - `visibleDiscards`：`wc=2` 癞子碰 `tiles=[中,中,5m]` + `claimedTile=5m` 隐藏来源座 5m 而不隐藏红中；`claimedTile` 优先负例（`tiles=[5m,5m,5m]`、`claimedTile=3m` 隐藏 3m）；无 claimedTile 的旧普通碰行为不变；
  - `claimSource` rob：按 effectiveType 匹配 wc=1/2 癞子碰（`tiles[0]` 红中）返回带 index 的 key；旧普通碰用例 `1:peng:24` 更新为 `1:peng:24:1`；同座两个同型癞子碰时匹配最新并按各自 index 唯一 key；
  - Board（可选最小）：同座两组同型癞子碰渲染两个 MahjongMeld 不合并/不丢 pop；Board key 与 claimSource key 一致（rob 高亮）。
- [x] Step 2: 跑红：`npm -C apps/client test -- test/mahjong-keys.test.ts test/mahjong-claims.test.ts test/mahjong-tile-meld.test.ts`（及 board）。
- [x] Step 3: 实现 `mahjong-keys.ts`、`mahjong-claims.ts`、`MahjongBoard.vue`、`useTableSound.ts`（必要时 `MahjongSettlement` 检查无改动）。
- [x] Step 4: `npm -C packages/protocol run build`；跑绿上述 + `apps/client/test/mahjong-board.test.ts` + `apps/client/test/audio.test.ts` + `npm -C apps/client run lint`；同步更新 `mahjong-keys/claims/useTableSound` 注释。
- [x] Step 5: Commit `feat(client): 红中癞子副露 key/claimSource 与展示同步`。

### Task 6: 文档/doc-sync/开闸文案推进 + 审查 + 全量验证 + 完成记录

**Files:**
- Modify: `docs/games/mahjong.md`（§8 补 S4 语义与 `S4 已完成` 标注；全部 `S4–S7` → `S5–S7`；第 213 行括号删去已完成 `useInClaims` 并改写剩余项）
- Modify: `packages/shared/src/mahjong/doc-sync.test.ts`（两处旧断言改 `S5–S7`/not `S4–S7`；新增 S4 旧文不存在锚点）
- Modify: `admin/app.js`（17 处 `S4–S7` → `S5–S7`，补 S4 已实现说明）
- Modify: `scripts/verify-admin-static.mjs`（注释与断言同步：含 `S5–S7 完成前禁止开启` 且不含 `S4–S7`）
- Modify: `docs/superpowers/plans/deviation-ledger.md`、本 plan 完成记录

- [x] Step 1: 先改 `doc-sync.test.ts` 跑红：`npm -C packages/shared test -- src/mahjong/doc-sync.test.ts`（旧文档仍含 S4–S7/缺 S4 锚点）。
- [x] Step 2: 更新文档/admin/静态闸断言；确认 `grep` 无 `S4–S7` 残留（历史文档与 doc-sync/verify 的 `not.toContain('S4–S7')` 负断言除外）；doc-sync 新锚点用 `effectiveType`/`wildcardCount`/`claimedTile`/`effectiveMeldType`/`S4 已完成`（均先 grep 旧文确认不存在）且两处旧断言改 `S5–S7`；跑绿 doc-sync + `node scripts/verify-admin-static.mjs` + admin probes（config-tabs/mahjong/hz）。
- [x] Step 3: Commit `docs(hz): S4 useInClaims 文档与开闸提示推进到 S5–S7`。
- [x] Step 4: 派独立 subagent 代码审查本片 diff（基线 `aece250..HEAD`），Critical/Important 必修+补测，结论写入 spec §9.2/plan。
- [x] Step 5: 修复审查问题并跑受影响测试。
- [x] Step 6: 全量验证（严格按构建顺序）：
  - `npm -C packages/protocol run build && npm -C packages/protocol test`
  - `npm -C packages/shared run build && npm -C packages/shared test && npm -C packages/shared run lint`
  - `npm -C packages/game-service test && npm -C packages/game-service run lint`
  - `npm -C packages/user-service test -- test/record-mahjong-write.test.ts`（+全量如环境允许，bcrypt 已知失败区分）与 lint
  - `npm -C packages/room-service test -- test/record-mahjong.test.ts`（如可运行）
  - `npm -C packages/api-gateway test -- test/proxy.gateway.test.ts`（如可运行）
  - `npm -C apps/client test && npm -C apps/client run lint`（app-endpoint 既有环境失败区分）
  - `node scripts/verify-admin-static.mjs` + `admin-config-tabs-probe` + `admin-mahjong-rules-form-probe` + `admin-hz-rules-form-probe`
  - 记录测试数/oracle/性能（阈值未改；perf 并发抖动区分）；确认无 `AGENTS.md` 暂存。
- [x] Step 7: 更新 spec §9.2/plan 完成记录、deviation-ledger（提交 SHA、验证证据、已知边界与 S5 建议）；Commit `docs(hz): S4 实现完成记录与台账同步`。
- [x] Step 8: 推送 dev（代理失败用 `git -c http.proxy= -c https.proxy= push origin dev`）；部署测试服 `bash scripts/deploy/deploy-dev.sh`（gh 不在 PATH 时按 handoff §5 临时 token 方式，不打印 token、不改配置）；工作区核查仅保留既有 `AGENTS.md` 修改。

## 计划审查记录


### 计划对抗审查 v1（独立 reviewer，2026-12-20）

结论：可开工（无阻断）；3 高 + 8 低已并入计划：

| 级别 | 编号 | 发现 | 处置 |
|---|---|---|---|
| 高 | H1 | Task 2 共享测试引用 game-service view 越包 | Task 2 只测 shared 可测部分；view 候选/深拷贝断言移到 Task 3 |
| 高 | H2 | `parseMeldKey` 支持 4 段后旧 malformed `'0:peng:1:2'` 变合法；`claimSource` 旧 key 需更新 | Task 5 明确删除旧 malformed、补非法 4 段、`1:peng:24`→`1:peng:24:1`；3 段无 index 键 |
| 高 | H3 | view 补杠循环若整体放进 hz 分支会删掉普通补杠候选 | Review Focus/Task 3/§4.5 明确循环对所有四川系执行，仅 et=31 用 hz 门控；移除未用 import |
| 低 | L1 | `makeAddedGang` 缺 wc 整数校验/全红中真空通过/普通路径错牌型 | 补校验与测试（spec D5/plan Task2） |
| 低 | L2 | 消耗优先级夹具需红中排在天然前并断言剩余手牌 | Task 2 写明夹具顺序与剩余手牌断言 |
| 低 | L3 | `useInClaims=false` 伪造 claim 需具体错误而非任意 throw | 手动设 candidates 并断言 `不能碰/杠这张牌` |
| 低 | L4 | view.melds claimedTile 深拷贝引用不等断言缺失 | Task 3 补引用不等/修改不污染 session |
| 低 | L5 | user-service 负例基底手牌长度可能假绿/事务未调用断言不足 | Task 4 分变体 27/34 位基底，断言 message 含 melds + records/players/queries 为 0 |
| 低 | L6 | 各任务 import 落点未写全 | Task1–4 补 import 清单（`isHongzhongVariant`/`MahjongMeldView`/`wildcardTileOf`/`effectiveMeldType`/`MeldWildcardOptions`/`assertMahjongMeldView`） |
| 低 | L7 | 客户端缺 claimedTile 优先级负例/effectiveType 非法守卫/注释/audio 回归 | Task 5 补测试、守卫、注释更新与 `audio.test.ts` 回归 |
| 低 | L8 | view 同座双同型碰候选重复；actions 取最新 | view 末尾向前遍历按 et 去重出最新；补测试 |
| 低 | L9 | 文档 213 行机械替换留 `useInClaims` 矛盾；verify 注释残留；锚点确认 | Task 6 明确改写 213 行/verify 注释/排除负断言/确认锚点旧文不存在 |

## 代码审查记录

### 代码审查（独立 reviewer，2026-12-20，`aece250..62319ce`，修复 `1d7f631`）

- 结论：无 Critical / Important；7 项 Minor（注释同步、协议癞子副露形状校验、缺 claimedTile 隐藏回退、协议负例隔离 tileMode、测试缺口、客户端展示/高亮断言、占位标题）已在 `1d7f631` 修复/补测。

## 完成记录（2026-12-20）

- 提交：`612a5b6`（spec/plan + 对抗审查处置）→ `82f3cd9`（Task1 协议副露值域校验）→ `24b0678`（Task2 shared useInClaims 构造/门控/补杠/抢杠/深拷贝）→ `d49bbdd`（Task3 game-service 补杠候选/视图记录/出站）→ `7689360`（Task4 user-service 记录副露校验）→ `7747dee`（Task5 客户端 key/claimSource/展示）→ `62319ce`（Task6 文档/开闸推进 S5–S7）→ `1d7f631`（代码审查 Minor 修复）；本完成记录随收口文档提交。
- 实现范围：`assertMahjongMeldView` 协议/hz 值域 + 癞子副露形状校验并接入 view/settlement/user-service；`makePeng/makeMeldedGang` 天然优先+红中补足、`makeAddedGang` 有效牌型/保留字段/天然补杠、`canWildcardClaim` 门控、`addedGang` 有效牌型最新匹配+手牌校验+抢杠；`view.claimsForMe` 补杠按有效牌型最新去重；`record`/`view`/`cloneSession`/`settle` `claimedTile` 深拷贝；客户端 `meldKey`（effectiveType + 可选 index）、`parseMeldKey` 3/4 段、`claimSource` 有效牌型、`hiddenIndices` claimedTile 优先、Board/useTableSound 传 index；文档/admin 开闸文案推进 `S5–S7`。
- 验证证据（本机，2026-12-20）：
  - protocol build + 466 tests；shared build + 786 tests + lint（含 `hz-oracle`/`hz-compact-equivalence` 34、`hz-performance` 单独通过，阈值未改）；game-service 348 tests + lint；user-service `record-mahjong-write`/`records.mahjong` 18 tests + lint；room-service `record-mahjong` 3 tests；api-gateway `proxy.gateway` 63 tests；client 2235 passed / 2 skipped（既有 `test/app-endpoint.test.ts` `.mjs` SyntaxError 环境性失败区分）+ `vue-tsc` lint 通过；
  - admin `verify-admin-static.mjs` 879 checks + `admin-config-tabs-probe` / `admin-mahjong-rules-form-probe` / `admin-hz-rules-form-probe` 全过；`doc-sync` 通过。
- 暗上线状态：红中两变体种子/探针/默认配置保持 `enabled=false`，**S5–S7 完成前禁止开启**；未改协议动作/规则默认/exchange；未提交 `AGENTS.md`。
- 已知边界/下一片：S5 `meldable`/`discardMeldable` 红中字牌副露/暗杠/补杠/杠分/番型/按钮；S6 `exchangeable`；S7 客户端完整交互/后台/conformance 新 slice。既有缺口登记：`passedHu` 不清空、`ting` 红中候选只数手牌（S5 复核）、红中一炮多响物理弃牌 L-2；`allowOverFour=false` 按总设计只在分解/ting/oracle 过滤，claims 不预拒绝（已测试锁定）。
