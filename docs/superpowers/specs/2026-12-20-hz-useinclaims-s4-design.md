# 红中麻将 S4：`useInClaims` 副露模型/构造/补杠/抢杠/协议校验/记录 schema/客户端展示设计

- 日期：2026-12-20
- 状态：v2（已按 v1 设计对抗审查的 B1–B2/H1–H5/L1–L4 修订）
- 上游总设计：`docs/superpowers/specs/2026-12-19-chengdu-hongzhong-exchange-design.md`（v4，重点 §4.2.2、§6.5、§6.6、§10 S4 行、§11.2、§11.3、§12）
- 上游已完成：S1（变体/配置骨架）、S2（引擎/听牌/结算/视图缓存/oracle/性能）、S3（`docs/superpowers/specs/2026-12-20-hz-interaction-s3-design.md`，弃牌兜底/弃牌响应/抢杠/听牌门控/客户端 drawOnly）；基线 `aece250`
- 流程依据：`docs/dev-process.md`

## 1. 背景与目标

S2 已定义 `MahjongMeldView.effectiveType/wildcardCount` 可选类型及 `wildcard.ts` 唯一 helpers；S3 已交付弃牌/响应交互。S4 按总设计 §10 交付 `hz.wildcard.useInClaims` 与副露全链路：

1. **`useInClaims` 碰/直杠响应**：红中可替任意非缺门数牌参与碰/直杠响应，需求手牌数 2/3 按「天然同型牌优先、红中补足」确定性消耗；`useInClaims=false` 不生效。
2. **副露模型与字段**：产出 `effectiveType=被响应牌型(0..26)`、`wildcardCount=用掉的红中数(1..3)`；`tiles` 规范顺序 `[天然同型..., 红中..., 被响应牌]`；附 `claimedTile` 供牌河隐藏；天然足够时产出与旧版完全一致的普通副露（无特殊字段/无 `claimedTile`）。
3. **补杠/抢杠**：`addedGang` 查找、`makeAddedGang`、`view.claimsForMe` 补杠候选按 `effectiveMeldType` 匹配；含癞子碰用天然同型牌补第 4 张，保留 `effectiveType/wildcardCount/claimedTile`；抢杠按天然有效牌走现有抢杠流程；暗杠永不使用癞子。
4. **协议值域校验**：`MahjongMeldView` 的 `effectiveType`/`wildcardCount` 校验（普通变体不得出现），覆盖玩家视图与结算 `meldsBySeat` 出站。
5. **记录 schema**：`record.ts` 保留新字段与 `claimedTile`；`user-service` 记录接收侧按变体校验 `seat.melds`（普通变体拒绝特殊字段，hz 值域合法放行）。
6. **客户端副露展示**：`meldKey` 按有效牌型生成（避免 `wildcardCount=2` 时 `tiles[0]` 为红中导致 key 冲突）；现有 `MahjongMeld`/`MahjongTile` 渲染实际牌面（含红中）与 `claimedTile` 河流隐藏；补展示测试。
7. **不越界**：`meldable`/`discardMeldable` 红中字牌副露/暗杠/补杠/杠分/番型及按钮归 S5；`exchangeable` 归 S6；完整客户端交互/后台/conformance 归 S7。

## 2. 范围

### 2.1 做

- `packages/protocol/src/validate.ts`：新增并导出 `assertMahjongMeldView(meld, path, variant)`（校验 `kind`/`tiles`（按变体牌模式）/`claimedTile` 可选牌 + 新字段值域与变体约束）；在 `assertMahjongPlayerView.melds` 与 `assertMahjongSettlement.meldsBySeat` 逐副露校验。
- `packages/shared/src/mahjong/meld.ts`：`MeldWildcardOptions`；`makePeng`/`makeMeldedGang` 可选第 4 参数实现天然优先 + 红中补足；`makeAddedGang` 支持含癞子碰（校验形状/有效牌型/保留字段/用天然牌补杠）；普通/tdh/sx 调用零变化。
- `packages/shared/src/mahjong/claims.ts`：`canPeng`/`canGangFromDiscard` 在 hz 双门控 + `useInClaims` 下按 `天然同型 + 红中 >= need` 判定（目标须为非红中数牌且非缺门）；红中弃牌仍走既有 `discardMeldable` 门控（S5 完整语义不在本片）。
- `packages/shared/src/mahjong/actions.ts`：
  - `resolveClaims` 的 `makePeng`/`makeMeldedGang` 传入 hz+useInClaims 选项；
  - `addedGang` 按 `effectiveMeldType(m) === tileType(action.tile)` 查找碰；开抢杠窗口前校验手牌确有该牌（修复 S3 登记既有缺口）；`makeAddedGang` 处理癞子碰；
  - `concealedGang` 保持仅天然同型（不引入癞子暗杠）。
- `packages/game-service/src/games/mahjong/view.ts`：`claimsForMe` 补杠候选按 `effectiveMeldType` 生成候选牌（`tileFromType(et)`）、要求手牌有天然同型牌；红中字牌碰 `et===31 && !meldable` 门控；`peng`/`gang` 候选继承共享门控（无需另写）。
- `packages/game-service/src/games/mahjong/record.ts`：保留字段/`claimedTile`（当前 spread 已保留，补断言测试；如 `claimedTile` clone 已有）。
- `packages/user-service/src/rpc/record.rpc.controller.ts`：`invalidMahjongReason` 校验 `seats[].melds`（可选；非数组/非法副露拒绝）。
- `apps/client/src/game/mahjong-keys.ts`：`meldKey` 使用 `meld.effectiveType ?? tileType(tiles[0])`；注释/解析不变（0..33 已支持）。
- 测试：
  - `packages/protocol/src/mahjong/hz-meld-validate.test.ts`（字段值域/变体约束/视图与结算/普通变体零变化）。
  - `packages/shared/src/mahjong/hz-s4-claims.test.ts`（构造消耗优先级/字段/`claimedTile`；canPeng/canGang 矩阵；action 碰/直杠/补杠/抢杠；`useInClaims=false` 拒绝；暗杠不含癞子；ting/score 联动；`addedGang` 手牌校验）。
  - `packages/game-service/test/mahjong-hz-s4-view-record.test.ts`（`claimsForMe` 癞子碰/杠/补杠候选、出站视图校验、记录字段/`claimedTile` 保留）。
  - `packages/user-service/test/record-mahjong-write.test.ts` 追加（复用 FakeMahjongDb）：hz 合法字段落库、普通变体/tdh/sx 拒绝特殊字段、坏值拒绝（合法 34 位+hz 基底只破坏字段，断言原因含 `melds` 且事务未调用）。
  - `apps/client/test/mahjong-tile-meld.test.ts` / `mahjong-keys.test.ts` / `mahjong-claims.test.ts`（红中癞子副露展示、key 有效牌型、claimed 隐藏）。
- 文档：`docs/games/mahjong.md` §8 红中段补 S4 完成语义与开闸提示推进到 `S5–S7`（第 213 行括号删去已完成的 `useInClaims` 并改写为 `S4 已完成` + 剩余项）；`doc-sync.test.ts` 两处旧断言改 `S5–S7`/not `S4–S7` 并新增 S4 旧文不存在锚点；`admin/app.js`（17 处）与 `scripts/verify-admin-static.mjs`（含注释）同步 `S5–S7`；`deviation-ledger.md`、本 spec/S4 plan 完成记录。

### 2.2 不做（严格边界）

- S5：`meldable`/`discardMeldable=true` 的红中字牌碰/直杠/暗杠/补杠构造与完整字牌副露语义、杠分/番型/`claimsForMe` meldable 4 张暗杠按钮（S4 只保证现有 S2 门控与协议值域兼容 `effectiveType=31`，不新增字牌副露响应/暗杠）。
- S6：`exchangeable=true` 协议形状/引擎/客户端/自动选牌。
- S7：完整客户端交互（新增视觉标记/动画/提示）、后台表单/探针完整红中章节、conformance 新 slice、全量收口。
- 不改协议动作形状/规则默认；不开启红中种子开关；不改普通 `xzdd/xlch/tdh/sx` 默认行为；不提交工作区既有 `AGENTS.md`。

## 3. 决策表

| # | 决策 | 方案对比 | 结论 |
|---|---|---|---|
| D1 | 协议校验入口 | A. 仅在 view 内联字段判断；**B. 导出 `assertMahjongMeldView(v, path, variant)`，view/settlement/user-service 复用** | 采用 B：`validate.ts` 导出，签名 `variant: MahjongVariant | undefined`（view/settlement 用 `isMahjongVariant(v.variant) ? v.variant : undefined` 窄化后传入，避免 `unknown` 类型错误）；`assertMahjongPlayerView` 先校验 `melds[seat]` 是数组，再逐副露调用；`assertMahjongSettlement.meldsBySeat` 逐副露校验；`user-service` 复用同一函数保持单一真源（catch 后加中文前缀）。校验 `kind`(peng/gang/angang/chi)、`tiles` 非空数组且逐张按变体 `tileMode`、可选 `claimedTile` 按 `tileMode`、可选 `fromSeat` 数字；`effectiveType` 可选整数 0..31；`wildcardCount` 可选整数 0..3；`wildcardCount>0 ⇒ effectiveType ∈ 0..26 且 kind ∈ {peng,gang}`（暗杠/吃不得含癞子代位）；`effectiveType=31 ⇒ wildcardCount 缺省或 0`；非 hz 变体（`variant ?? 'xzdd'` 非 `xzdd_hz/xlch_hz`）出现任一字段即拒绝（`undefined` 才算缺省；`null` 等拒绝）。 |
| D2 | 消耗优先级与副露形状 | A. 随机/按手牌顺序混用；**B. 天然同型优先、红中补足；`tiles=[天然...,红中...,claimed]`，仅消耗红中时写特殊字段 + `claimedTile`** | 采用 B：`MeldWildcardOptions { wildcard: Tile }` 仅在 hz+useInClaims 由调用方传入；目标为红中/字牌/非数牌时不走癞子路径（保持旧 `take`）；天然足够时产出的副露与旧版逐字段一致（无 `effectiveType/wildcardCount/claimedTile`）；`wildUsed>0` 时 `effectiveType=tileType(tile)`（0..26）、`wildcardCount=wildUsed`、`claimedTile={...tile}`，手牌移除天然优先再红中；不足抛 `ProtocolError`。 |
| D3 | `canPeng`/`canGangFromDiscard` 门控 | — | 在现有红中弃牌 `discardMeldable` 门控之后：仅当双门控 hz 且 `hz.wildcard.useInClaims`、目标 `tile.s<=2` 且不是红中、且 `tile.s !== player.lackSuit` 时，判定 `天然同型数 + 手牌红中数 >= need(2/3)`；否则回退原精确同型计数/`canMeldedGang`。红中弃牌目标不受 `useInClaims` 影响（仍只受 `discardMeldable`，完整字牌副露归 S5）。`useInClaims=false` 行为与 S3 完全一致。**`allowOverFour` 不在 claims 阶段预拒绝**：按总设计 §4.2.2 仅由分解器/ting/oracle 过滤（有效牌计数 >4 的分解丢弃）；补 `allowOverFour=false + useInClaims` 组合测试锁定「可碰/杠但随后不可胡/听该超 4 分解」口径，不在 S4 新造 claim 门控。 |
| D4 | 动作层接入 | — | `actions.ts` helper `claimMeldOptions(s)`：`sessionHzRules(s) && hz.wildcard.useInClaims` 时返回 `{ wildcard: wildcardTileOf(s.rules)! }`；`resolveClaims` 的 `makeMeldedGang`/`makePeng` 传入；`addedGang` 查找改为 `m.kind==='peng' && effectiveMeldType(m) === tileType(action.tile)`，并在开抢杠窗口前校验 `player.hand` 含 `action.tile`（缺则抛 `没有可补杠的牌`，修复 S3 登记缺口）；`applyAddedGangNow` 仍调用 `makeAddedGang`。无 `meldable`/`discardMeldable` 新分支。 |
| D5 | `makeAddedGang` 含癞子碰 | — | `wildcardCount>0` 时校验 `effectiveType` 0..26、`tiles.length===3`、红中张数===`wildcardCount`、其余牌型===effectiveType、`tileType(补杠牌)===effectiveType`（禁止用红中补杠）；`wildcardCount` 若存在须为整数 0..3；`wildcardCount>0` 时还要求至少 1 张非红中牌（全红中 `wc=3` 拒绝）、红中数===`wildcardCount`、其余牌型===effectiveType、`tileType(补杠牌)===effectiveType`（禁止用红中补杠）；`take(hand, tile, 1)` 取天然牌；输出 `{ ...meld, kind:'gang', tiles:[...meld.tiles, ...removed] }` 保留 `effectiveType/wildcardCount/claimedTile/fromSeat`。`wildcardCount=0/缺省` 保持旧同型校验与形状，且必须 `tileType(tile)===tileType(meld.tiles[0])`（错牌型补杠拒绝）；若显式 `effectiveType` 需为整数且与首张牌型一致。 |
| D6 | 视图补杠候选 | — | `claimsForMe` play 阶段遍历 `meld.kind==='peng'`（对 xzdd/xlch/hz 普通补杠生效，不把整个循环放进 `if (hz)`）：从末尾向前遍历（最新优先），`et=effectiveMeldType(meld)`；`et` 仅接受 0..26 或（hz 双门控 `isHongzhongVariant(variant) && hzRulesOf(rules)` 且 `meldable`）31，其余跳过；按 `et` 去重只出最新一组候选；候选牌 `tileFromType(et)`；仅当 `player.hand` 含该天然牌时 push `{claim:'gang', tile}`。暗杠候选仍仅 0..26 且 4 天然同型；红中暗杠不出现。 |
| D7 | 记录 schema/客户端 | — | `record.ts` 保留 `effectiveType/wildcardCount/claimedTile`（已有 spread；补深拷贝/断言）；`actions.cloneSession`/`view.melds`/`settle.meldsBySeat` 统一深拷贝 `claimedTile`（引用不等测试）；user-service `invalidMahjongReason` 对 `seat.melds`（定义时）数组+逐项 `assertMahjongMeldView(..., handVariant)` 校验，失败返回 `seats[i].melds[j] 不合法：...`（中文前缀）→ `BAD_PARAM`，校验先于事务；`MahjongRecordView` 历史读取原样透出。客户端 `meldKey(seat, meld, index?)` = `${seat}:${kind}:${effectiveType ?? 首张 type}` + 可选 `:${index}`（调用方传副露数组下标，保证同座双同有效牌型唯一且追加稳定）；`parseMeldKey` 兼容 3/4 段（4 段返回可选 `index`）；`claimSource` 按 `effectiveType ?? 首张 type` 匹配并按数组下标生成 key；`MahjongMeld`/`MahjongSettlement` 继续渲染 `tiles` 实际牌面（红中素材已有），不新增视觉/计时器；`mahjong-claims` 通过 `claimedTile` 正确隐藏被碰/杠的弃牌（含 `wildcardCount=2` 时 `tiles[0]` 为红中）。 |
| D8 | 文档与开闸提示 | — | S4 完成后 `docs/games/mahjong.md`（含 §8 全部 4 处及非 §8 引用）、`doc-sync.test.ts`（S2 与 S3 两处 `S4–S7` 断言均改）、`admin/app.js`（17 处）与 `verify-admin-static.mjs` 中 `S4–S7` 推进为 `S5–S7 完成前禁止开启`（明确 S4 已完成；种子仍 `enabled=false`）；S4 锚点只选旧文确实不存在的词（`effectiveType`/`wildcardCount`/`claimedTile`/`effectiveMeldType`/`S4 已完成`；`useInClaims` 旧文已存在不得单独作锚点）。`verify-admin-static` 断言含 `S5–S7` 且不含 `S4–S7`。不改后台表单结构。 |
| D9 | 兼容与异常边界 | — | 普通/tdh/sx 调 `makePeng/makeMeldedGang/makeAddedGang` 不传 options 零变化；`makeAddedGang` 普通形状输出与旧测试一致；历史记录（无副露字段）读取不校验；user-service 旧请求 `melds` 缺省放行；协议 view/settlement 旧形状普通副露通过；hz 非法字段拒绝出站（gateway 整帧拒绝暴露 bug）。**构建纪律**：改 protocol 后先 `protocol build`；改 shared 后先 `protocol build` 再 `shared build`；game-service/user-service/room-service 读 dist，测试前必须 build。 |

## 4. 实现设计

### 4.1 协议校验（`packages/protocol/src/validate.ts`）

```ts
export function assertMahjongMeldView(
  v: unknown,
  path: string,
  variant: MahjongVariant | undefined,
): asserts v is MahjongMeldView
```
- 基础：`isObj`；`kind ∈ {peng,gang,angang,chi}`；`tiles` 非空数组且逐张 `assertTile(..., tileMode)`（tileMode 由 `tileModeOfVariant(variant)`）；`claimedTile` 可选时 `assertTile(..., tileMode)`；`fromSeat` 可选时 `assertNum`。`variant` 参数签名 `MahjongVariant | undefined`；调用方先 `isMahjongVariant(v.variant) ? v.variant : undefined` 窄化。`assertMahjongPlayerView` 先逐个断言 `melds[seat]` 是数组。
- 特殊字段（仅当 `isHongzhongVariant(variant ?? 'xzdd')`）：
  - `effectiveType !== undefined` ⇒ `assertInt(v.effectiveType, path+'.effectiveType', 0, 31)`；
  - `wildcardCount !== undefined` ⇒ `assertInt(v.wildcardCount, path+'.wildcardCount', 0, 3)`；
  - `wildcardCount > 0` ⇒ `effectiveType` 必须存在且为整数 0..26，且 `kind === 'peng' || kind === 'gang'`（暗杠/吃不得含癞子代位），否则 `ProtocolError`；
  - `effectiveType === 31` 且 `wildcardCount !== undefined && wildcardCount !== 0` ⇒ `ProtocolError`；
  - 非 hz 时任一字段 `!== undefined` ⇒ `ProtocolError`（字段仅红中变体允许）。
- `assertMahjongPlayerView` 在 `melds` 长度校验后逐座校验数组并逐项调用；`assertMahjongSettlement` 在 `meldsBySeat` 中逐 `m.melds[i]` 调用（变体取 `v.variant`）。

### 4.2 `meld.ts`

```ts
export interface MeldWildcardOptions {
  /** 癞子牌；仅在 hz 变体 + useInClaims 时由调用方传入。 */
  wildcard: Tile;
}
```
- 内部 `buildClaimMeld(kind:'peng'|'gang', hand, tile, fromSeat, need, options?)`：
  - `useWildcard = options !== undefined && tile.s <= 2 && !(tile.s===options.wildcard.s && tile.r===options.wildcard.r)`；
  - 非癞子路径：保持旧 `take(hand, tile, need)` 与 `{ kind, tiles:[...removed, tile], fromSeat }`；
  - 癞子路径：`naturalNeed = min(need, countSame(hand,tile))`，`wildNeed = need - naturalNeed`；从副本依次移除天然同型、癞子；若 `wildNeed===0` 返回普通副露（无特殊字段/无 `claimedTile`）；否则返回 `{ kind, tiles:[...naturalRemoved, ...wildRemoved, tile], fromSeat, claimedTile:{...tile}, effectiveType: tileType(tile), wildcardCount: wildNeed }`；不足抛 `ProtocolError('手牌中没有足够的天然同型牌或红中补足...')`。
- `makePeng`/`makeMeldedGang` 签名追加可选 `options?: MeldWildcardOptions`。
- `makeAddedGang`：若 `wildcardCount>0` 校验形状（见 D5）并用 `take(hand, tile, 1)`；否则保持旧同型校验（显式 `effectiveType` 存在时校验与首张牌型一致）；返回 `{ ...meld, kind:'gang', tiles:[...meld.tiles, ...removed] }`。

### 4.3 `claims.ts`

```ts
function canWildcardClaim(
  session: MahjongSession,
  player: MahjongPlayer,
  tile: Tile,
  need: number,
): boolean {
  const hz = sessionHzRules(session);
  if (!hz || !hz.wildcard.useInClaims) return false;
  if (tile.s > 2 || isWildcardTile(tile, session.rules)) return false;
  if (tile.s === player.lackSuit) return false;
  const natural = player.hand.filter((t) => t.s === tile.s && t.r === tile.r).length;
  const wild = player.hand.filter((t) => isWildcardTile(t, session.rules)).length;
  return natural + wild >= need;
}
```
- `canPeng`：在红中 `discardMeldable` 门控后 `if (canWildcardClaim(session, player, tile, 2)) return true;` 再 fallback 原同型 >=2。
- `canGangFromDiscard`：在红中门控后 `if (canWildcardClaim(session, player, tile, 3)) return true;` 再 fallback `canMeldedGang`（注意 `canWildcardClaim` 内部已守缺门）。
- `claimCandidates`/`view.claimsForMe` 经这两个函数自动生效；红中目标不受影响。

### 4.4 `actions.ts`

```ts
function claimMeldOptions(s: MahjongSession): MeldWildcardOptions | undefined {
  const hz = sessionHzRules(s);
  if (!hz || !hz.wildcard.useInClaims) return undefined;
  const wildcard = wildcardTileOf(s.rules);
  return wildcard ? { wildcard } : undefined;
}
```
- `resolveClaims` gang/peng 分支传 `claimMeldOptions(s)` 给 `makeMeldedGang`/`makePeng`。
- `addedGang`：
  - 红中 `meldable` 门控保留；
  - `meldIndex` 从末尾查找第一组 `m.kind==='peng' && effectiveMeldType(m) === tileType(action.tile)`（多组同有效牌型时取最新，与客户端 `claimSource` 最新碰高亮口径一致；引入 shared `effectiveMeldType`，与 wildcard.ts 同源）；不存在抛 `没有可补杠的碰`；
  - 新增 `if (!player.hand.some(t => t.s===action.tile.s && t.r===action.tile.r)) throw new ProtocolError('没有可补杠的牌');`（在 `robbers` 计算/开窗口之前）；
  - 其余抢杠/补杠流程不变；`applyAddedGangNow` 仍用 `makeAddedGang`。
- `concealedGang` 不改（`meldable` 门控保留；癞子不能暗杠由 `makeConcealedGang` 同型 `take` 天然拒绝）。

### 4.5 视图（`game-service/view.ts`）

- `claimsForMe` play 分支补杠候选（循环对 xzdd/xlch/hz 全部四川系执行；仅 `hzRules = isHongzhongVariant(variant) && hzRulesOf(session.rules)` 用于 `et===31` 门控）：
  ```ts
  const seenGangTypes = new Set<number>();
  for (let i = player.melds.length - 1; i >= 0; i -= 1) {
    const meld = player.melds[i]!;
    if (meld.kind !== 'peng') continue;
    const et = effectiveMeldType(meld);
    if (!((et >= 0 && et <= 26) || (et === 31 && hzRules !== null))) continue;
    if (et === 31 && !hzRules!.hongzhong.meldable) continue;
    if (seenGangTypes.has(et)) continue;
    seenGangTypes.add(et);
    const tile = tileFromType(et);
    if (player.hand.some((t) => t.s === tile.s && t.r === tile.r)) {
      out.push({ claim: 'gang', tile });
    }
  }
  ```
- 其余 claims 候选沿用 `canGangFromDiscard`/`canPeng`（自动含 `useInClaims`）；`view.melds`/`buildRecord` 已 spread 新字段。
- 移除不再使用的 `isWildcardTile` import，引入 `effectiveMeldType`。

### 4.6 记录与客户端

- `user-service/record.rpc.controller.ts`：`invalidMahjongReason` 遍历 `r.seats.entries()`，对 `seat.melds !== undefined` 校验数组 + `assertMahjongMeldView(meld, ..., handVariant)`（catch ProtocolError 返回中文原因）；旧请求/空数组不变。
- `apps/client/src/game/mahjong-keys.ts`：`meldKey(seat, meld, index?)` 使用 `effectiveType ?? (first ? tileType(first) : -1)`（有效值 0..33 取，否则回退首张），第 3 段；`index !== undefined` 追加 `:${index}`；`parseMeldKey` 接受 3/4 段（4 段校验非负整数 `index` 并返回 `{seat,kind,tileType,index}`；3 段返回旧形状无 `index` 键）；注释更新。
- `apps/client/src/game/mahjong-claims.ts`：rob 匹配改为 `const et = meld.effectiveType ?? (first ? tileType(first) : -1); if (et !== tileType(tile)) continue; claimSourceMeldKey = meldKey(view.currentPlayer, meld, i);`（与 `meldKey` 同口径）；`MahjongBoard`/`useTableSound` 所有 `meldKey`/`seenMeldKeys` 调用传入副露数组下标；`rowMelds` 渲染 key 唯一。
- `MahjongMeld.vue`/`MahjongSettlement.vue` 继续渲染 `meld.tiles`（天然 + 红中 + claimed 实际牌面）；不新增样式/计时器。`mahjong-claims` 通过 `claimedTile` 正确隐藏来源弃牌；补测试。

### 4.7 文档

- `docs/games/mahjong.md` §8 红中段：补 S4 完成语义（`useInClaims` 天然优先/红中补足、`effectiveType/wildcardCount` 值域、`addedGang` effectiveType、记录/协议校验、客户端 `meldKey`）；所有 `S4–S7` 改 `S5–S7`（S4 已完成标注）。
- `doc-sync.test.ts`：S2 与 S3 两处旧断言（S3 测试的 `toContain('S4–S7')`/`not.toContain('S3–S7')`、S2 测试的 `toContain('S4–S7')`）改为 `toContain('S5–S7')`/`not.toContain('S4–S7')`；新增 S4 锚点只用旧文确实不存在的词（`effectiveType`、`wildcardCount`、`claimedTile`、`effectiveMeldType`、`S4 已完成`；`useInClaims` 旧文已有不得单独作锚点）。
- `admin/app.js`：红中文案 `S4–S7 完成前禁止开启` → `S5–S7 完成前禁止开启`，并补 S4 已实现交互/副露；`verify-admin-static.mjs` 断言含 `S5–S7` 且 not `S4–S7`。

## 5. 测试判据与矩阵

### 5.1 协议（`hz-meld-validate.test.ts`）

- hz 合法副露：普通碰（无字段）通过；`effectiveType=13,wildcardCount=1` 通过；`effectiveType=31,wildcardCount=0` 通过；`effectiveType=31` 缺 `wildcardCount` 通过；`claimedTile` 合法通过；`effectiveType=0/26/27/30/31` 边界通过（按约束）。
- hz 非法：`effectiveType` 非整数/-1/32/`"13"`/null；`wildcardCount` 非整数/-1/4/`"1"`/null；`wildcardCount>0` 缺 `effectiveType`/`effectiveType=27..31`；`effectiveType=31` + `wildcardCount=1..3`；`tiles` 空/非法牌/含风牌；`kind` 非法；`claimedTile` 非法牌。
- 普通变体（`xzdd`/`xlch`/`tdh`/`sx`/缺省）：带 `effectiveType` 或 `wildcardCount`（含 0）任意值 ⇒ 拒绝；普通副露/空数组通过；hz 视图 `melds` 中红中/数牌通过，普通变体红中牌在 melds 被拒（tileMode）。
- 结算 `meldsBySeat`：同规则正反；旧形状缺少字段通过。
- 导出 `assertMahjongMeldView` 直接调用正反（单测）；`melds[seat]` 非数组负例；`angang`/`chi` + `wildcardCount>0` 拒绝。
- 构建后 `validateOutbound` 用真实 hz view/settlement 带字段 fixture 通过、普通变体拒绝；api-gateway 现有出站校验测试不回归。

### 5.2 shared 构造/门控/动作（`hz-s4-claims.test.ts`）

- `makePeng` 天然优先矩阵（`useInClaims` 选项）：
  - 2 天然 + 红中在手 → 消耗 2 天然、红中留手、无特殊字段/无 `claimedTile`、tiles `[X,X,X]`；
  - 1 天然 + 1 红中 → 消耗 1 天然 + 1 红中、tiles `[X,中,X]`、`effectiveType=tileType(X)`、`wildcardCount=1`、`claimedTile=X`；
  - 0 天然 + 2 红中 → tiles `[中,中,X]`、`wildcardCount=2`、`effectiveType=X`、`claimedTile=X`；
  - 不足（天然+红中<2）抛错；未传 options（`useInClaims=false` 路径）1 天然+1 红中抛错、2 天然正常。
- `makeMeldedGang` 同理 need=3：3天然（红中留手无字段）/2天然+1红(`wc=1`)/1天然+2红(`wc=2`)/0天然+3红(`wc=3`, tiles `[中,中,中,X]`)；目标红中传 options 时仍走旧同型（不消耗其他红中作代位）；不足抛错。
- `makeAddedGang`：癞子碰（含 `wc=1`/`wc=2`、`tiles[0]` 为红中）用天然 X 补杠成功，tiles 追加 X、保留 `effectiveType/wildcardCount/claimedTile/fromSeat`；用红中补杠抛错；用错牌型抛错；畸形癞子碰抛错；普通碰行为/输出字段不变。
- `canPeng`/`canGangFromDiscard` 矩阵（hz 双门控、`useInClaims` true/false）：
  - 目标非缺门数牌 X：0天然+2红碰 true/false 对照；0天然+3红直杠 true；2天然+1红直杠 true；1天然+1红碰 true、直杠 false；`useInClaims=false` 时均 false（仅天然 >=need true）；
  - 目标缺门牌：即使有红中 false；
  - 目标红中：`discardMeldable=false` false（`useInClaims=true` 也不生效）；`discardMeldable=true` 仍按天然红中数（S2 正向回归）；
  - `claimCandidates` 包含/排除一致。
- 动作流（用 S2/S3 建局模式：默认 rules 建普通局后覆写 variant/rules）：
  - `discard` X → `claim peng`（1天然+1红）→ player hand/melds 字段/claimedTile/next state；`claimCandidates` 与 view 同源；
  - 0天然+2红 peng；direct `claim gang`（1天然+2红/0天然+3红）→ meld 4 张字段、gang 事件、补牌；
  - `useInClaims=false`：伪造 `claim peng/gang` 抛错、无候选；
  - 癞子碰后补杠：`view.claimsForMe` 含候选牌为天然 X；`applyMahjongAction addedGang X` 成功保留字段并补牌；手牌无天然 X（仅红中）时 `claimsForMe` 不提供补杠、伪造 `addedGang` 抛 `没有可补杠的牌`（在开抢杠窗口前）；
  - 癞子碰后补杠开抢杠：等待 X 的座位进入 `rob` 窗口（discard=X、候选正确），抢杠胡成立后副露仍 peng、来源天然 X 移除、无 gang 事件；无人抢杠则补杠保留字段；
  - 暗杠拒绝癞子：3 天然 X + 红中 `concealedGang` 抛错且无候选；4 天然 X 正常；`useInClaims=true` 不改变；
  - `allowOverFour=false + useInClaims`：claims 阶段仍可碰/杠（不预拒绝）；构造后 `huDecompositions`/`tingResult` 对有效同型 >4 的分解全部过滤（用 3 天然 X + 红中癞子碰 或 2 天然 5p 剩余 + 红中碰 5p 夹具断言 false 侧无分解/true 侧存在），锁定边界；
  - 联动：癞子碰后 `tingTiles`/`checkHu` 按有效牌型生效；`scoreBestHand` 清一色/对对胡在 `effectivePatterns=true/false` 下按 `wildcardCount>0` 开关（构造副露字段驱动）；`rootCount` 不计癞子部分（天然四张不受影响）；副露碰后 `record` 字段保留（shared 侧可断言 meld 对象）。

### 5.3 game-service（`mahjong-hz-s4-view-record.test.ts`）

- `claimsForMe` claim 窗口：`useInClaims=true` 手 1 天然+1红/2红 → 含 `peng`；3红/2+1天然 → 含 `gang`；`useInClaims=false` 不含；缺门目标不含。
- play 补杠候选：癞子碰 `tiles[0]` 为红中（`wc=2`）且手含天然 X → 候选 `{claim:'gang', tile:X}`；手仅红中 → 无候选；`wc=1` 同；红中字牌碰 `effectiveType=31` 在 `meldable=false` 隐藏、`meldable=true` 显示（S2/S5 边界，不新增构造）。
- 视图/记录：
  - `applyMahjongAction` 产生癞子碰后 `buildMahjongView` 的 `melds` 保留 `effectiveType/wildcardCount/claimedTile` 且 `validateOutbound` 通过；普通变体视图字段缺省；
  - `buildMahjongRecord` 保留字段与 `claimedTile`，34 位编码不变；用 `validateOutbound` 校验 view/settlement 含 hz 字段通过。
- 缓存/监听契约不回归（现有 S2/S3 测试保持绿）。

### 5.4 user-service（`record-mahjong-melds.test.ts`）

- hz（`xzdd_hz/xlch_hz`）合法 `seat.melds`（普通碰、`effectiveType=13,wildcardCount=1,claimedTile`、`effectiveType=31,wildcardCount=0`）接受并 JSON 落库保留字段。
- hz 非法字段（值域/组合）→ `BAD_PARAM`，不写库（校验先于事务）。
- 普通变体（`xzdd`/`xlch`/`tdh`/`sx`）melds 带 `effectiveType` 或 `wildcardCount` → 拒绝；普通副露字段缺省通过；`melds` 缺省/空数组放行旧请求。

### 5.5 客户端

- `mahjong-keys.test.ts`：`meldKey` 对 `effectiveType` 优先（`tiles[0]` 为红中、`effectiveType=13,wildcardCount=2` ⇒ `seat:peng:13`）；无 `effectiveType` 保持旧行为（含"只看首张"用例）。
- `mahjong-tile-meld.test.ts`：`MahjongMeld` 渲染癞子碰/杠（tiles `[5m,中,5m]`）3 张牌面（`万5`/`中`/`万5`）与赤龙素材；不破坏 pop/尺寸测试。
- `mahjong-claims.test.ts`：`visibleDiscards` 对 `wildcardCount=2` 癞子碰（`tiles[0]` 为红中、`claimedTile=5m`）隐藏来源座 5m 而不隐藏红中；`claimSource` rob 窗口按 `effectiveType` 匹配癞子碰（wc=1/2，`tiles[0]` 为红中）并生成带 index 的唯一 key，旧普通碰用例更新为带 index key；补 `claimedTile` 优先于 `tiles[0]` 的负例。
- `mahjong-board.test.ts`（可选最小）：Board 渲染含癞子碰的 `view.melds` 并正确显示红中牌面/claimed 隐藏；同座双同型癞子碰渲染两个 key 不冲突（可断言 MahjongMeld 数量/labels）；不新增交互。
- 记录/视图深拷贝：`cloneSession`/`view.melds`/`settle.meldsBySeat` 的 `claimedTile` 为副本（修改返回对象不污染 session/record）；`buildMahjongRecord` 保留并 clone。

### 5.6 回归与构建顺序

- **构建顺序**：改 protocol 后 `npm -C packages/protocol run build`；改 shared 后先 protocol build 再 `npm -C packages/shared run build`；game-service/user-service/room-service/api-gateway 读 dist，测试前必须 build。
- protocol test/lint/build；shared full test（含 oracle/compact/performance/features/scoring/ting/settle/S3 测试）；game-service full test/lint；`user-service` targeted record tests（`record-mahjong-write.test.ts` + 全量如可跑，auth bcrypt 已知环境失败区分）+ lint；`room-service` record-mahjong tests；`api-gateway` 出站测试（如时间允许）；client full test/lint（已知 app-endpoint 环境失败区分）；admin static+probes；`doc-sync`。
- 普通 `xzdd/xlch/tdh/sx` 回归（meld/meldView 字段缺省、行为零变化）；不修改 S2 性能/oracle 阈值。

## 6. 错误处理与边界

| 场景 | 处理 |
|---|---|
| 非 hz 变体副露出站带 `effectiveType/wildcardCount` | 协议 `ProtocolError`（含 0/null）；user-service 拒收 `BAD_PARAM` |
| hz 非法字段值/组合 | 协议拒绝；user-service 拒收；客户端不渲染坏数据（出站已挡） |
| `useInClaims=false` 以红中补碰/杠 | `canPeng/canGangFromDiscard` false；无候选；伪造 claim 抛 ProtocolError |
| 天然同型足够 | 先消耗天然，红中留在手中；产出普通副露（无特殊字段/无 `claimedTile`） |
| 目标为缺门牌/红中 | useInClaims 不参与缺门响应；红中目标只走 `discardMeldable`（S5 完整字牌副露未实现） |
| 补杠用红中/错牌型/手牌无天然 X | `makeAddedGang` 拒绝；`addedGang` 在开抢杠窗口前校验手牌缺牌抛 `没有可补杠的牌` |
| 癞子副露 `tiles[0]` 为红中 | `meldKey` 用 `effectiveType`；牌河隐藏用 `claimedTile` |
| 暗杠癞子 | 禁止；`concealedGang` 仍要求 4 天然同型 |
| 旧记录/旧客户端 | 无新字段照常读取/出站；`claimedTile` 可选 |
| S5/S6/S7 能力 | 不实现：字牌副露构造/暗杠/补杠/杠分/番型/按钮、exchangeable、完整客户端交互/后台/conformance |

## 7. 风险

1. **协议校验收紧**：view/settlement 新增 meld 形状/牌面校验可能暴露既有测试夹具不合法；先跑全部相关包，合法夹具保留，确有旧合法形状（如 `claimedTile`）放行；不新增 `tiles.length` 严格约束以避免 tdh/sx 既有夹具回归。
2. **字段兼容**：普通副露不写新字段/`claimedTile`，确保旧视图/记录/客户端精确断言零变化；wildcard 副露显式 `claimedTile` 与 `effectiveType/wildcardCount`。
3. **`addedGang` 新校验/最新匹配**：新增手牌校验在开抢杠窗口前抛错，可能影响既有测试（均合法手牌应通过）；多组同有效牌型取最新与客户端 `claimSource` 最新碰一致；补跑 tdh/sx/actions 测试。
4. **客户端 key 变更**：`meldKey` 新增可选 index（调用方传副露数组下标）；3 段旧解析兼容，4 段唯一 key 防同座双同型冲突；`claimSource` 按有效牌型匹配并与 Board 同 index；音频/claim 高亮/Board key 测试回归。
5. **记录校验**：user-service 只在 `seat.melds !== undefined` 时校验，旧请求兼容；错误返回带 `seats[i].melds[j]` 中文前缀原因，测试用合法 34 位手牌+hz variant 基底只破坏 meld 字段并断言 `message` 含 `melds` 且事务未调用；现有拒绝测试保持 `BAD_PARAM`。
6. **测试假绿**：消耗优先级测试用自然排序前/红中在首的夹具；`useInClaims=false` 负向需配 true 正向；补杠候选用 `tiles[0]` 为红中夹具（`wc=2`）；协议负例用合法基底只改单字段；保留视图/结算/记录 assert；不修改 S2 性能/oracle 阈值。

## 8. 涉及文件

- protocol：`packages/protocol/src/validate.ts`；新增 `packages/protocol/src/mahjong/hz-meld-validate.test.ts`
- shared：`packages/shared/src/mahjong/{meld,claims,actions}.ts`；新增 `packages/shared/src/mahjong/hz-s4-claims.test.ts`
- game-service：`packages/game-service/src/games/mahjong/view.ts`；新增 `packages/game-service/test/mahjong-hz-s4-view-record.test.ts`（`record.ts` 可能仅补测试）
- user-service：`packages/user-service/src/rpc/record.rpc.controller.ts`；修改 `packages/user-service/test/record-mahjong-write.test.ts`（复用 FakeMahjongDb 追加 melds 校验用例）
- client：`apps/client/src/game/{mahjong-keys,mahjong-claims}.ts`、`apps/client/src/components/table/mahjong/MahjongBoard.vue`（key 传 index）、`apps/client/src/composables/useTableSound.ts`（key 索引）；测试 `apps/client/test/{mahjong-keys,mahjong-tile-meld,mahjong-claims,mahjong-board}.test.ts`
- 文档/一致性：`docs/games/mahjong.md`、`packages/shared/src/mahjong/doc-sync.test.ts`、`admin/app.js`、`scripts/verify-admin-static.mjs`、`docs/superpowers/plans/deviation-ledger.md`、本 spec、S4 plan

## 9. 审查记录


### 9.1 设计对抗审查 v1（独立 reviewer，2026-12-20）

结论：v1 不可进入计划（2 阻断 / 5 高 / 4 低）；以下处置已并入 v2：

| 级别 | 编号 | 发现 | 处置 |
|---|---|---|---|
| 阻断 | B1 | 客户端 `claimSource` 仍按 `tiles[0]` 匹配，`wildcardCount=2` 癞子碰在 rob 窗口无法高亮 | D7/§4.6：改为 `effectiveType ?? 首张 type` 匹配并经 `meldKey(..., index)`；§5.5 补 wc=1/2 `claimSource` 正反测试 |
| 阻断 | B2 | `meldKey` 只修首张冲突，同座可有两组同有效牌型副露（普通碰+癞子碰/两组癞子碰）导致 key 冲突、pop/音效/claimSource 丢失 | D7/§4.6：`meldKey(seat, meld, index?)` 追加副露数组下标（稳定追加）；`parseMeldKey` 兼容 3/4 段；Board/useTableSound/claimSource 全部传 index；`addedGang` 取最新匹配与 claimSource 一致；补同座双同型测试 |
| 高 | H1 | `assertMahjongMeldView` 参数 `MahjongVariant` 与 `validate.ts` 中 `v.variant: unknown` 不兼容；`melds[seat]` 数组未断言 | D1/§4.1：view/settlement 用 `isMahjongVariant` 窄化后传 `MahjongVariant | undefined`；逐座断言数组并补负例 |
| 高 | H2 | 文档锚点 `useInClaims` 旧文已存在；doc-sync 两处 S4–S7 断言只提单处；admin 17 处与 verify 需同步 | D8/§4.7/§5.5：锚点改用 `effectiveType/wildcardCount/claimedTile/effectiveMeldType/S4 已完成`；两处 doc-sync 同改；admin 全部替换；verify 断言 `S5–S7`/不含 `S4–S7` |
| 高 | H3 | 验证缺构建顺序（protocol/shared dist 被 game/user/room 读取） | D9/§5.6：明确 protocol build → shared build → 下游包测试；plan 每跨包任务加 build 前置 |
| 高 | H4 | `allowOverFour=false` 与 useInClaims 关系未定义 | D3/§5.2：明确只由分解/ting/oracle 过滤，claims 不预拒绝；补组合用例锁定边界 |
| 高 | H5 | 协议未拒绝 `angang/chi + wildcardCount>0`；user-service 负例可能因手牌长度假绿且英文消息 | D1：`wildcardCount>0` 限 `kind∈{peng,gang}`；§5.4 用合法 34 位+hz 基底只破坏 meld 字段，断言 `message` 含 `melds` 且事务未调用；catch 加中文前缀 |
| 低 | L1 | view 补杠筛选未双门控且 et 允许 27..33 | D6/§4.5：`isHongzhongVariant && hzRulesOf` 双门控；et 仅 0..26/31 |
| 低 | L2 | `claimedTile` 深拷贝在 cloneSession/view/settle 不完整 | D7/§5.5：统一深拷贝并补引用不等断言 |
| 低 | L3 | 测试矩阵缺普通 `effectiveType` 不一致负例/红中目标传 options/record claimedTile clone/room & api-gateway | §5.2/5.3/5.5/5.6 补入；验证加 room-service record-mahjong、api-gateway 出站测试（可跑时） |
| 低 | L4 | 未写 attribution、工作区 AGENTS.md 保留、审查记录回填 | §2.2 已有声明；plan Global Constraints 写 attribution 与显式 `git add`；本节已回填 |

### 9.2 代码审查（独立 reviewer，2026-12-20，`aece250..62319ce`，修复 `1d7f631`）

结论：无 Critical / Important；7 项 Minor 已修复/补测：

| 级别 | 编号 | 发现 | 处置 |
|---|---|---|---|
| 次要 | M1 | 客户端 `mahjong-keys`/`mahjong-claims` 注释仍写首张 type/三段/未提 claimedTile 优先 | 同步注释（effectiveType 优先、可选 index、claimedTile 优先） |
| 次要 | M2 | 协议未校验癞子副露 tiles 形状（全红/数量/非红类型），畸形数据可先开 rob 窗口再在 makeAddedGang 失败 | `assertMahjongMeldView` 对 wc>0 校验 peng=3/gang=4、红中数===wc、至少 1 张非红中、非红中牌型===effectiveType；补正反测试 |
| 次要 | M3 | 缺 `claimedTile` 的癞子副露 `hiddenIndices` 回退 `tiles[0]` 会误隐藏红中 | `mahjong-claims` 优先 `claimedTile`，缺省用 `meldKeyType`（effectiveType 优先）；补测试 |
| 次要 | M4 | 协议 view/settlement 普通变体负例夹具含红中，可被 tileMode 提前拦截 | 改用纯数牌 + 字段的副露，隔离非 hz 字段拒绝 |
| 次要 | M5 | 测试缺口：`makeMeldedGang` 红中目标、useInClaims=false claimCandidates、view 3天然+红中暗杠、user-service xlch_hz/空 melds | 逐项补测 |
| 次要 | M6 | 客户端测试缺癞子杠/赤龙素材/Board rob 高亮唯一 key 断言 | 补 `MahjongMeld` 杠+`jian-1.png` 与 Board rob 高亮最新组用例 |
| 次要 | M7 | spec/plan 残留“待执行”空标题 | 删除占位标题 |

### 9.3 完成记录（2026-12-20）

- 提交/验证/边界见 S4 plan 完成记录；实现基线 `aece250`。
