# 红中麻将 S2：癞子分解器 + 番型特征/计分 + 听牌/结算 + 性能基线/独立 oracle 设计

- 日期：2026-12-20
- 状态：v2（已按 v1 设计对抗审查的 B1/H1–H8/L1–L9 修订）
- 上游总设计：`docs/superpowers/specs/2026-12-19-chengdu-hongzhong-exchange-design.md`（v4，重点 §4.2、§6、§8、§10、§11、§12）
- 上游切片：S1 已完成（`docs/superpowers/plans/2026-12-19-mahjong-hz-variant-s1.md`），基线 `e800cf6`
- 流程依据：`docs/dev-process.md`

## 1. 背景与目标

S1 已交付红中两变体（`xzdd_hz`/`xlch_hz`）与 `chengdu_hz` + `hz` 四组规则的协议/配置/牌堆/记录骨架，并以读侧与运行期硬闸禁止开启。S2 的目标是按总设计 §10 交付引擎核心：

1. `packages/shared/src/mahjong/hu.ts` 支持红中万能癞子分解（`huDecompositions` 必填 options 参数，`null` 走原无癞子快路径）。
2. `wildcard.ts` 作为红中规则唯一真源，补齐癞子分解 options、有效副露类型/计数、红中判定 helpers。
3. `features.ts`/`scoring.ts` 按 §4.2.3 实现 `effectivePatterns`、`sevenPairsWithWildcard`、`wildcardRoot`、`wildcardLongQiDui`、`goldenWaitMode`、`dragonCount`/`rootCount`，新增 `scoreDecomps`。
4. `ting.ts`/`settle.ts` 按 §6.4 同口径实现听牌/提示/查叫/花猪/退税（红中候选门控、`tingIncludesRedDragon` 四端口同源；shared 测试锁定 `tingTiles/tingResult/查叫/退税`，`view.tingSeats/claimsForMe` 在 game-service 测试锁定同源）。
5. 默认 hz 规则下补红中交互最小服务端门控（红中弃牌不可碰/直杠、红中不可暗杠/补杠），防止暗上线期间默认规则被错误响应。
6. 视图层补充听牌结果/听牌座位按 `session.version` 缓存，并验证记录/视图最小同步。
7. 独立暴力 oracle 对拍完整分解集合（覆盖总设计 §8 矩阵，含 `allowOverFour=false` 精确 5 张同型断言）。
8. 固定夹具性能基准（预热 + 中位数，相对无红中基线 ≤10× 且单次 ≤50ms），失败时先优化实现。
9. S2 达到 DoD 后按 S1 计划移除读侧/运行期硬闸（**种子仍暗上线 `enabled=false`，不开启玩法**），同步文档/台账/完成记录。

## 2. 范围

### 2.1 做

- `packages/protocol/src/mahjong/types.ts`：`MahjongMeldView` 增加可选 `effectiveType?: number`、`wildcardCount?: number`（仅类型定义；值域校验/动作构造/客户端展示归 S4/S7）。
- `packages/shared/src/mahjong/wildcard.ts`（唯一真源）新增/导出：
  - `HuWildcardOptions` 接口定义（或独立叶子模块）于此，`hu.ts` `import type` 并 re-export（避免 `hu ↔ wildcard` 运行时循环）
  - `huWildcardOptionsOf(rules): HuWildcardOptions | null`
  - `effectiveMeldType(meld): number`（有效整数 `effectiveType` 优先；否则 `tiles[0]` 的 `tileType`；空副露防御 `-1`）
  - `effectiveMeldWildcardCount(meld): number`（`wildcardCount ?? 0`）
  - `effectiveMeldNumberCounts(melds): number[]`（27 型有效数牌计数：有效整数 `effectiveType` 为 0..26 按整副张数计入、`>=27`/字牌忽略；`effectiveType` 缺失或非整数时逐张 `s<=2` 的 `tileType` 计入；异常值不抛错/不越界）
  - `meldHasWildcardSubstitution(meld): boolean`
- `packages/shared/src/mahjong/hu.ts`：
  - `HuWildcardOptions`、`huDecompositions(hand, melds, lackSuit, options)`、`canHuShape(..., options)` 必填 options；`null` 原快路径输出结构与顺序逐字不变（仅附加默认新字段）。
  - `Decomposition` 新增 `wildcardsUsed`、`effectiveHandTiles`、`pairNaturalCount`、`pairWildcards`。
  - 新 `decompositionKey`（规范去重/排序键）与 `decompositionTieKey`（完整决胜键，含有效牌/将牌/七对/面子结构）。
- `packages/shared/src/mahjong/features.ts`：`HandFeatures` 增加 `dragonCount`；`deriveFeatures` 增加 hz 参数（默认 `null` 时逐字走旧逻辑）。
- `packages/shared/src/mahjong/scoring.ts`：按 §4.2.3 计分（龙七对/双龙/三龙用 `dragonCount`，根用 `rootCount`，金钩钓按 `goldenWaitMode`）；新增 `scoreDecomps(decomps, input)`；`scoreBestHand` 包装并接入 options。
- `packages/shared/src/mahjong/ting.ts`：拆分天然/红中；候选 27 数牌 + 受 `asWinningTile && tingIncludesRedDragon && 手牌红中<4` 控制的红中；单次分解 + `scoreDecomps`；`tingTiles`/`tingResult` 共用同一计算结果。
- `packages/shared/src/mahjong/claims.ts`：
  - `checkHu` 迁移到 options + `scoreDecomps`；按 §6.6 补红中胡牌总闸门控（`asWinningTile`/`discardHuable`/抢杠例外），双门控 `isHongzhongVariant(variantOf(session)) && hzRulesOf(rules)!==null`。
  - `canPeng`/`canGangFromDiscard`：hz 默认门控——红中弃牌在 `!hz.hongzhong.discardMeldable` 时返回 false（不打开/展示碰杠候选）。
- `packages/shared/src/mahjong/actions.ts`：`concealedGang`/`addedGang` 对红中在 `!hz.hongzhong.meldable` 时抛 `ProtocolError`（默认 `meldable=false` 下不可暗杠/补杠红中；`meldable=true` 的完整字牌副露语义归 S5，S2 仅保证默认门控与基本路径不崩）。
- `packages/shared/src/mahjong/session.ts`、`packages/game-service/src/games/mahjong/runtime.ts`：S2 DoD 达成后移除运行期 `红中玩法暂未开放` 硬闸（建局可走真实 112 张流程）。
- `packages/game-service/src/games/mahjong/view.ts`：四川系（含 hz）听牌结果/听牌座位按 `session.version` + 座位缓存；`claimsForMe`/`revealedHands` 红中最小同步验证（红中暗杠按钮不出现、亮牌排序红中末尾）。
- 测试：
  - `hz-hu.test.ts`（分解器正反、空路径 golden 深等、稳定排序、字段、精确 5 张同型断言、错误边界）
  - `hz-oracle.test.ts`（独立暴力 oracle + 维度覆盖矩阵）
  - `hz-features-scoring.test.ts`（§4.2.3 全配置 + 精确 fan/items + tie-break）
  - `hz-ting-settle.test.ts`（四端口同源、花猪、退税、burn48、查叫、checkHu 真值表）
  - `hz-claims-gates.test.ts`（默认红中弃牌碰/杠门控、红中暗杠/补杠门控、meldable/discardMeldable 正例）
  - `hz-performance.test.ts`（固定夹具基准）
  - game-service view 缓存 spy、记录 meld 字段/亮牌排序测试
  - config-service/room-service 硬闸移除后的配置驱动测试
- S1 硬闸处置：
  - 运行期闸（shared session + game-service runtime）在 S2 引擎/测试全部完成后、DoD 收口前移除。
  - 读侧闸（config-service `/api/config` 与 room-service `mahjongVariantEnabled` 强制 false）在 S2 全量 DoD 验证通过后的收口任务移除。种子/探针/默认值保持 `enabled=false` 不变。
  - `rooms.service.create` 的 hz 服务层开关检查保留（由配置驱动，不再被读侧硬闸恒 false 锁死）。
- 文档：`docs/games/mahjong.md` S2 引擎与硬闸状态最小同步、`doc-sync.test.ts` 锚点、`deviation-ledger.md`、S2 plan 完成记录；更新 `rooms.controller-variant.test.ts`、`admin.controller.test.ts` 的 S1 硬闸注释/名称。

### 2.2 不做（后续切片）

- S3：`discardable=false` 兜底、`discardHuable`/`discardMeldable` 弃牌窗口开关与 `gangShootSeq`/过水交互、红中弃牌不打开窗口、`xlch_hz` 已胡摸红中打牌兜底、托管/机器人动作。
- S4：`useInClaims` 的碰/杠构造、天然优先消耗、副露补杠匹配、协议值域校验/记录 schema/客户端副露展示。
- S5：`meldable`/`discardMeldable` 完整红中字牌副露/暗杠/补杠/杠分/番型联动与 `claimsForMe` 的 meldable 4 张候选（S2 只保留默认门控与基本路径）。
- S6：`exchangeable=true` 协议形状放宽/引擎校验/出站/客户端选牌/自动选牌。
- S7：客户端完整交互、后台/探针/文档完整红中章节、conformance 新红中 slice。
- 不开启任何红中变体种子开关；不改变普通 `xzdd/xlch/tdh/sx` 默认规则、牌堆、编码、代表分解选择。

## 3. 方案对比与决策表

| # | 决策 | 方案对比 | 结论 |
|---|---|---|---|
| D1 | 分解器枚举算法 | A. 暴力枚举红中代位分配再分解（实现简单但 4 红中 ×27 型组合过大，生产不可用）；**B. 锚定最小天然牌的递归 + 后缀记忆化**；C. 先生成全部有效结构再匹配天然牌可行性（结构空间大） | 采用 B：每一步选剩余天然最小牌型 `f`，枚举包含 `f` 的刻子/顺子（顺子覆盖首/中/尾），红中补位；天然耗尽后枚举全红中面子组合；状态 `(countsKey, wLeft, needSets)` 记忆化缓存后缀面子列表；最终按规范 key 去重排序。 |
| D2 | `huDecompositions` 接口与快路径 | A. options 可选参数；**B. 必填 `options: HuWildcardOptions \| null`**；C. 拆出新函数 | 采用 B：编译期强制所有调用方迁移；`null` 逐字走旧 `splitSets` 快路径（输出顺序/结构深等不变，仅附加新字段默认值：`wildcardsUsed:0`、`effectiveHandTiles` 牌型升序拷贝、`pairNaturalCount:2(标准)/0(七对)`、`pairWildcards:0`）；hz 走新路径。调用方全部经 `wildcard.ts` 的 `huWildcardOptionsOf(rules)` 生成 options。 |
| D3 | Decomposition 新字段语义 | 可选字段 vs 必填字段 | 必填：`wildcardsUsed`（手牌用掉的红中数 = 手牌红中总数）、`effectiveHandTiles`（天然 + 红中代位后的数牌，不含红中本体，按牌型升序）、`pairNaturalCount`/`pairWildcards`（标准型将牌中天然/红中张数；七对无将牌固定 0/0）。`quadTypes` 保持天然四张语义。hz 路径 `sets` 规范排序（`sequence` 在 `triplet` 前，同 kind 按 `start` 升序）；`null` 路径保持旧顺序。 |
| D4 | 有效副露输入模型 | A. 另造 `effectiveMelds`；**B. 读 `MahjongMeldView.effectiveType/wildcardCount` 可选字段 + `wildcard.ts` 唯一 helpers** | 采用 B：S2 仅在协议类型中加可选字段；有效牌型/癞子数/有效数牌计数/是否癞子代位统一由 `wildcard.ts` helpers 计算，`hu.ts`/`features.ts` 共用，oracle 独立实现。`effectiveType=31`/字牌忽略数牌计数；无 `effectiveType` 的普通数牌副露逐张计入。值域校验与构造归 S4。 |
| D5 | 特征派生兼容 | A. 重写 `deriveFeatures` 全部路径；**B. 增加可选 `hz` 参数，`hz=null` 走旧逻辑** | 采用 B：`hz=null` 分支逐字保留旧实现（仅增 `dragonCount`：非七对 0、七对天然四张数，与旧 scoring 门控兼容）；`hz` 非空走 §4.2.3 有效牌规则。`hasTerminalTile`/`terminals` 在 hz 分支要求 `s<=2`（红中/字牌不是幺九）。 |
| D6 | `goldenWaitMode` 判定 | 按 §4.2.3 每个分解判定 | `off` 恒 false；`natural`：`allPungs && 胡牌张为天然牌 && pair===tileType(winningTile) && pairNaturalCount>=1`；`effective`：天然胡牌张同 natural，胡牌张为红中时 `allPungs && pairWildcards>=1`。与 `selfDraw` 无关。红中判断用 protocol `isRedDragon`。 |
| D7 | 根/龙计分口径 | 按 §4.2.3 拆分 `rootCount` 与 `dragonCount` | `rootCount = naturalQuads + (rootIncludesKong ? naturalKongs : 0) + (wildcardRoot ? wildcardQuads : 0)`，其中天然杠只认 `gang/angang` 且 `wildcardCount===0` 且 4 张均为同一数牌；`dragonCount`：非七对 0；七对且 `wildcardLongQiDui=false` 天然四张数；`=true` 有效手牌计数 ≥4 的牌型数（每型 1）。named 的 long/qingLong/shuangLong/sanLong 用 `dragonCount`；`gen` 的 `rootsForFan = max(0, rootCount - (longBase?1:0))` 不改。additive 用同一特征。 |
| D8 | 计分结果复用/tie-break | 新增 `scoreDecomps(decomps, input)` | `ScoreInput = { hand, melds, lackSuit?, winningTile, context, rules }`。`scoreBestHand` 分解一次后委托 `scoreDecomps`；并列比较顺序 `fan → multiplier → items.join('|') 字典序（`<` 小者优先）`；**仅当 `hzRulesOf(rules)!==null` 时**再比较 `decompositionTieKey`（唯一公式：`decompositionKey(d)` = `sevenPairs?'7':'s'`、`pair`、`pairNaturalCount`、`pairWildcards`、`wildcardsUsed`、规范化 sets（`sequence` 先于 `triplet`，同 kind 按 `start`）、有效手牌 27 型计数、`quadTypes` 升序，用 `|`/`,` 连接；`decompositionTieKey` 返回同一规范串），使 hz 代表分解与输入顺序无关；普通局保持旧行为（同分保留首个，零回归）。分解为空抛 `ProtocolError('手牌不是合法胡牌型')`。 |
| D9 | 听牌计算与四端口 | 现有 `tingResults` 对 tingTiles/tingResult 重复分解；**统一内部 `computeTing` 返回 `{tiles, maxFan}` 一次算完** | 采用统一计算：每候选 `huDecompositions` 一次 + `scoreDecomps`；`tingTiles` 返回 `.tiles`，`tingResult` 返回该对象；提示/`tingSeats`/查叫/退税均使用 `tingResult`。红中候选条件 `asWinningTile && tingIncludesRedDragon && 手牌红中<4`，候选牌取 `options.wildcard`（`wildcard.ts` 真源）；数牌候选跳过手牌天然同型计数 ≥4（沿用现有口径）与缺门花色。 |
| D10 | `checkHu` 红中门控 | S3 才做 vs S2 最小必要门控 | S2 必须迁移 `checkHu` 到 options；同时落地 §6.6 的红中胡牌总闸（自摸红中需 `asWinningTile`；点炮红中需 `asWinningTile && discardHuable`；抢杠红中只需 `asWinningTile`），避免默认 `discardHuable=false` 下点炮红中被误胡。双门控 `isHongzhongVariant(variantOf(session)) && hzRulesOf(rules)!==null`。弃牌窗口/杠上炮/过水窗口等交互仍归 S3。 |
| D11 | 默认红中响应/暗杠门控（审查 H1） | 仅在 S3/S5 做 vs S2 最小服务端门控 | 采用 S2 最小门控：`canPeng`/`canGangFromDiscard` 对红中弃牌要求 `hz.hongzhong.discardMeldable`（默认 false ⇒ 无候选/不展示/不可响应）；`actions.concealedGang`/`addedGang` 对红中要求 `hz.hongzhong.meldable`（默认 false ⇒ 抛 `ProtocolError`）；`discardMeldable=true`/`meldable=true` 的完整字牌副露字段/校验/客户端归 S5，S2 只保证配置为 true 时基本路径可运行且不崩。 |
| D12 | 视图听牌缓存 | A. 全局 Map 按 room+version（易泄漏/串局）；**B. WeakMap<session, {version, bySeat, seats}>** | 采用 B：按键为会话对象；`entry.version !== session.version` 时重建；`bySeat` 缓存每座 `TingResult`，`seats` 缓存 `tingSeats` 一轮；**返回给视图的 `tingTiles` 与 `tingSeats` 均做数组/对象拷贝**。仅对四川系（`xzdd/xlch/xzdd_hz/xlch_hz`）缓存，tdh/sx 原路径不变。测试基础设施：现有测试若在同一 session 上先 view 后改字段再 view，必须 bump `version` 或改先改字段后 view（plan 列出审计项）。 |
| D13 | 性能基准 | 固定夹具 + 预热 10 + 100 次中位数；断言相对无红中同形状基线 ≤10× 且单次 ≤50ms，失败信息带实际值；额外断言结果正确性（golden waits/合法分数）防“空返回假快” | 采用；夹具与 golden 值固定在本 spec §5.6；允许独立 `it(..., 60000)` timeout；若实测超阈值，先优化分解器（整数/更紧凑 key、后缀记忆化增强、候选预计算，不改分解集合/代表选择），再复测并记录数值。 |
| D14 | 独立 oracle | 与生产不共享递归/剪枝/规范化/副露计数等实现；只 import protocol 类型与常量，及待测 `huDecompositions` 用于对照 | 采用：枚举红中在允许类型上的全部多重集分配 → 有效牌计数 E → 独立写法枚举全部面子/将/七对（允许独立 memo 提速）→ 按可行 `pairNaturalCount` 区间展开 → 应用 `allowOverFour`（独立手牌+副露计数）→ 独立规范化集合相等。矩阵按维度覆盖（非全笛卡尔），固定 fixture 打维度标签；测试 timeout 30s+。 |
| D15 | S1 硬闸移除时机/顺序 | 一次性早移 vs 最终收口移 | 引擎/视图/基准任务完成后，先跑 S2 全量验证 V1（含 shared/game-service/config/room/conformance/admin 探针）并完成主代码审查与 Critical/Important 修复；**之后**在收口任务一次性移除运行期闸（shared session + game-service runtime）与读侧闸（config-service `/api/config` 与 room-service `mahjongVariantEnabled` 强制 false），同步更新测试/conformance/文档，再跑全量 V2 与收口 diff 复审。种子/探针/默认值保持 `enabled=false`；`rooms.service.create` 服务层 hz 开关检查保留为配置驱动。文档/交付报告显著提示 S3–S7 完成前禁止开启红中开关。 |
| D16 | 记录/视图最小同步 | 改 record/view 还是补测试 | `record.ts` 的 meld spread 已保留新字段、`handTypes` 已对 hz 为 34；S2 仅补类型与测试（保留 `effectiveType/wildcardCount`、34 位编码）；`view.ts` 验证红中暗杠不出现、亮牌红中排末尾（`sortTiles`/settle `s` 升序）。 |

## 4. 实现设计

### 4.1 协议类型（`packages/protocol/src/mahjong/types.ts`）

```ts
export interface MahjongMeldView {
  kind: MahjongMeldKind;
  tiles: Tile[];
  fromSeat?: number;
  claimedTile?: Tile;
  /** 红中变体特殊副露：癞子替牌 = 0..26 有效牌型；天然红中字牌副露 = 31；普通副露缺省。 */
  effectiveType?: number;
  /** 该副露中作为癞子代位的红中张数（0..3）；普通/字牌红中副露缺省。 */
  wildcardCount?: number;
}
```

仅类型放行；无运行时校验改动，普通变体形状不变（不写字段即缺省）。S4 再补值域校验/客户端/记录 schema。

### 4.2 `wildcard.ts` 唯一 helpers

```ts
export interface HuWildcardOptions {
  wildcard: Tile;
  allowOverFour: boolean;
  substituteLackSuit: boolean;
  sevenPairsWithWildcard: boolean;
  wildcardRoot: boolean;
  wildcardLongQiDui: boolean;
}
export function huWildcardOptionsOf(rules: MahjongRulesConfig): HuWildcardOptions | null;
export function effectiveMeldType(meld: MahjongMeldView): number;
export function effectiveMeldWildcardCount(meld: MahjongMeldView): number;
export function effectiveMeldNumberCounts(melds: readonly MahjongMeldView[]): number[];
export function meldHasWildcardSubstitution(meld: MahjongMeldView): boolean;
```

- `HuWildcardOptions` 定义在 `wildcard.ts`（无 `hu.ts` 依赖）；`hu.ts` 使用 `import type { HuWildcardOptions } from './wildcard'` 并 re-export，避免运行时循环。
- `huWildcardOptionsOf`：`hzRulesOf(rules)===null` ⇒ `null`；否则用 `wildcardTileOf(rules)` 与 `hz` 四组字段生成 `HuWildcardOptions`。
- `effectiveMeldType`：`effectiveType` 为有效整数时返回它；否则返回 `meld.tiles[0]` 的 `tileType`；空副露返回 `-1`。
- `effectiveMeldWildcardCount`：`meld.wildcardCount ?? 0`。
- `meldHasWildcardSubstitution`：`effectiveMeldWildcardCount(meld) > 0`。
- `effectiveMeldNumberCounts(melds)`：27 长度计数；对每副露：
  - `effectiveType` 为有效整数（`typeof === 'number' && Number.isInteger`）：若 `0<=effectiveType<27`，该型 += `meld.tiles.length`（碰 3 / 杠 4）；否则（字牌/31）忽略；
  - 否则（缺失/`null`/非整数/越界）：对每张 `tile.s<=2`，`tileType(tile)` += 1（普通数牌副露逐张计入；字牌忽略）；异常值不抛错/不越界。
- `hu.ts`（`allowOverFour` 过滤）、`features.ts`（有效副露）均调用这些 helpers，禁止各自重写；oracle 独立实现同口径。

### 4.3 `hu.ts` 分解器

#### 4.3.1 接口

```ts
// `HuWildcardOptions` 定义在 `./wildcard` 并由本文件 export type re-export。
export interface Decomposition {
  sets: SetDesc[];
  pair: number;
  sevenPairs: boolean;
  quadTypes: number[];
  wildcardsUsed: number;
  effectiveHandTiles: Tile[];
  pairNaturalCount: number;
  pairWildcards: number;
}
export function huDecompositions(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  lackSuit: MahjongSuit,
  options: import('./wildcard').HuWildcardOptions | null,
): Decomposition[];
export function canHuShape(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  lackSuit: MahjongSuit,
  options: import('./wildcard').HuWildcardOptions | null,
): boolean;
export function decompositionKey(d: Decomposition): string;
export function decompositionTieKey(d: Decomposition): string;
```

- `huWildcardOptionsOf` 来自 `wildcard.ts`。
- `null` 路径：原 `huDecompositions`/`standardDecompositions` 逻辑（`splitSets`、pair 升序、七对在前、dedup 顺序与 sets 顺序）逐字保留；仅附加 D2 默认新字段。`standardDecompositions` 同样补新必填字段。
- 新路径（options 非空）：
  1. 拆分天然/红中（以 `options.wildcard` 精确匹配）：若天然牌存在 `s>2` 或天然含缺门 ⇒ `[]`；总张数须 `= (4 - melds.length) * 3 + 2` 且 `melds.length<=4`，否则 `[]`。
  2. 允许代位集合 `S`：`substituteLackSuit=true` 为 0..26；否则排除缺门花色 18 型。
  3. 七对（仅 `melds.length===0 && hand.length===14`）：
     - `W>0 && !sevenPairsWithWildcard` ⇒ 跳过；
     - 否则枚举有效计数 E（天然奇数型各补 1 红中；剩余 `(W-odd)/2` 个红中对分配到 S 中任意型），要求 E 每型偶数且总 14；`allowOverFour=false` 时按手牌有效计数（七对无副露）每型 ≤4 过滤；产出 `sets:[], pair:-1, sevenPairs:true, quadTypes:天然四张, wildcardsUsed:W, safeEffectiveHandTiles(E), pairNaturalCount:0, pairWildcards:0`。
  4. 标准型：
     - 将牌枚举型 `p`：自然分支（`N[p]>=2`，`pairNaturalCount=2`）、1 天然+1 红中（`N[p]>=1 && W>=1 && p∈S`，`pairNaturalCount=1`）、2 红中（`W>=2 && p∈S`，`pairNaturalCount=0`）；扣除消耗后 `enumerateSets(restCounts, wLeft, needSets)`。
     - `enumerateSets` 递归：选取最小计数 >0 的天然型 `f`；枚举包含 `f` 的刻子（消耗 `k=1..min(3,N[f])` 天然 + `3-k` 红中）与顺子（`start ∈ {f-2,f-1,f}` 合法且同花色；三个位置中 `f` 位置必须用天然，其余两个位置逐一分支「用天然（若剩余计数>0）」或「用红中（若 wLeft>0 且目标型 ∈ S）」）；天然耗尽后若 `wLeft===needSets*3`，枚举由 S 中允许型构成的全红中面子多重集（刻子/顺子，非降序组合）。
     - 记忆化键 `counts.join(',')|wLeft|needSets`；缓存该状态全部合法后缀面子列表（去重规范化）。
     - 每个完整候选构造有效计数（面子 + 将）→ `effectiveHandTiles`（牌型升序），计算 `wildcardsUsed:W`、`pairNaturalCount/pairWildcards`。
  5. `allowOverFour=false`：有效手牌计数（由 sets/pair 计算）+ `effectiveMeldNumberCounts(melds)`，任一型 >4 丢弃该分解。
  6. 去重/排序：规范 key = `decompositionKey`，包含 `sevenPairs/pair/pairNaturalCount/pairWildcards/wildcardsUsed/规范化 sets（sequence 先于 triplet，同 kind 按 start）/有效手牌逐型计数`；按 key 字典序稳定排序输出。`quadTypes` 恒为天然手牌计数===4 的型（升序）。
- `decompositionTieKey(d)`：返回与 `decompositionKey(d)` 相同的完整规范串（固定字段顺序 `sevenPairs|pair|pairNaturalCount|pairWildcards|wildcardsUsed|setsKey|effCountsKey|quadTypes`；sets 按 `sequence` 先于 `triplet`、同 kind 按 `start`，`setsKey` 用 `${kind[0]}${start}` 逗号连接；`effCountsKey` 为 27 型计数逗号连接；`quadTypes` 升序点号连接），保证两个不同 `Decomposition` key 不同；仅用于 hz 计分 tie-break，输入顺序无关。
- `isSevenPairs`/`standardDecompositions` 保留导出（仅天然牌/无癞子内部工具，注释注明）。
- `assertHuInput` 保留签名并注明仅校验天然输入（无生产调用方）。

### 4.4 `features.ts`/`scoring.ts`

`deriveFeatures(hand, melds, decomp, winningTile, context, rootIncludesKong, hz: HzRulesConfig | null = null)`：

- `hz===null`：原代码路径（`rootCount`/`goldenWait`/等逐字不变）；新增 `dragonCount` = 七对时天然四张数、非七对 0（旧 scoring 的龙判定均带 `sevenPairs` 门控，与旧 `rootCount` 等价）。
- `hz!==null`：
  - `hasWildcardSubstitution = decomp.wildcardsUsed>0 || melds.some(meldHasWildcardSubstitution)`（来自 `wildcard.ts`）。
  - 天然计数 `naturalCounts`（仅数牌，忽略红中）；有效手牌计数来自 `decomp.effectiveHandTiles`；有效副露类型用 `effectiveMeldType`。
  - `sevenPairs = decomp.sevenPairs`；`allPungs = !sevenPairs && decomp.sets.every(triplet) && melds.every(m => m.kind !== 'chi')`；当 `!effectivePatterns && hasWildcardSubstitution` 时 `fullFlush/terminals/all258/allPungs = false`；否则：
    - `fullFlush`：所有有效手牌同一数牌花色，且所有有效副露类型 `0..26` 且同花色（字牌副露 false）；
    - `terminals`：七对 = 所有有效手牌 `s<=2` 且 rank ∈ {1,9}；标准型 = sets 均含幺九、有效副露类型均 `0..26` 且 rank ∈ {1,9}、将牌 rank ∈ {1,9}；
    - `all258`：所有有效手牌点数 ∈ {2,5,8}，且有效副露类型均 `0..26` 且点数 ∈ {2,5,8}。
  - `hasTerminalTile`：`effectivePatterns=true` 时按有效手牌 + 有效副露类型（仅 `0..26` 且 rank 1/9）；`false` 时按天然数牌（`s<=2` 且 rank 1/9，红中不算）+ 天然数牌副露（`wildcardCount===0` 且有效类型 `0..26` 且 rank 1/9）。
  - `goldenWait` 按 D6（红中判定用 `isRedDragon`）。
  - `rootCount` 按 D7：`naturalQuads` = 天然数牌计数 4 的型数；`naturalKongs` = `rootIncludesKong` 时 `kind∈{gang,angang}`、`wildcardCount===0`、4 张牌均为同一数牌（`s<=2` 且同型）的副露数；`wildcardQuads` = 有效手牌计数 ≥4 且天然计数 <4 的型数；`wildcardRoot=false` 不计。
  - `dragonCount` 按 D7（仅七对可能 >0）。
  - `kongCount` 保持所有 `gang/angang` 副露数；`pairType`/`sets`/`winningTile`/`context` 不变。
- `scoring.ts`：`namedBase` 中 `longQiDui/qingLongQiDui/shuangLong/sanLong` 改判 `features.dragonCount`；`scoreNamed` 的 `rootsForFan` 仍用 `features.rootCount`；`scoreAdditive` 特征不变。`scoreDecomps`：
  ```ts
  export interface ScoreInput {
    hand: readonly Tile[];
    melds: readonly MahjongMeldView[];
    lackSuit?: MahjongSuit;
    winningTile: Tile;
    context: HuContext;
    rules: MahjongRulesConfig;
  }
  export function scoreDecomps(decomps: readonly Decomposition[], input: ScoreInput): ScoreResult;
  export function scoreBestHand(input: ScoreInput & { lackSuit: MahjongSuit }): ScoreResult;
  ```
  比较：`fan` 大者优先；相等 `multiplier` 大者优先；相等 `items.join('|')` 字典序 **小者** 优先（沿用现有 `<`）；若 `hzRulesOf(rules)!==null` 且仍相等，`decompositionTieKey(d)` 字典序小者优先；普通局同分保留先出现者。`scoreBestHand` 调用 `huDecompositions(..., huWildcardOptionsOf(rules))` 后委托 `scoreDecomps`；`deriveFeatures` 传入 `hzRulesOf(rules)`。

### 4.5 `ting.ts`/`claims.ts`/`actions.ts`/`settle.ts`

- `computeTing(hand, melds, lackSuit, rules): TingResult`（hz 规则走紧凑结构收集 + 等价快速 fan 评估 `collectHuCompact` / `scoreCompactHuFan`，与公共 `huDecompositions` + `scoreDecomps` 完整路径结果由等价性测试锁定；非 hz 保持公共路径）：
  - `rules.tdh`/`rules.sx` 保持委托 `tdhTingResult/sxTingResult`。
  - 非 tdh/sx 且 `lackSuit === null` ⇒ `{tiles:[], maxFan:0}`。
  - options = `huWildcardOptionsOf(rules)`；自然计数按数牌计数（忽略红中）。
  - 候选：0..26 数牌（跳过缺门花色、跳过自然计数 ≥4），拼接 `hand + tile` 后 `huDecompositions(..., options)` 一次；空跳过；`scoreDecomps(decomps, {...})`；`fan >= minFanToHu` 收集并更新 `maxFan`。
  - 红中候选：仅 `options!==null && hz.wildcard.asWinningTile && hz.other.tingIncludesRedDragon && 手牌红中数 < 4`；候选牌 `options.wildcard`（拷贝），追加到末尾，同样分解/计分/门槛。
  - `tingTiles` 返回 `computeTing(...).tiles`；`tingResult` 返回 `computeTing(...)`；`isTing` 用 `.tiles.length>0`。
- `claims.ts`：
  - `checkHu`：保留 tdh/sx 分派与 `isOut`/缺门/`minFanToHu`/`passedHu` 逻辑。
    - 红中门控（仅 `isHongzhongVariant(variantOf(session)) && hzRulesOf(session.rules)!==null` 且 `isWildcardTile(tile, session.rules)`）：自摸需 `asWinningTile`；点炮需 `asWinningTile && hongzhong.discardHuable`；抢杠只需 `asWinningTile`；不满足 `{ok:false}`。
    - 分解/计分：`huDecompositions(hand, melds, lackSuit, huWildcardOptionsOf(rules))`；空 `{ok:false}`；`scoreDecomps` 得 score。
  - `canPeng`/`canGangFromDiscard`：在上述 hued/缺门/数量判断前，若 hz 双门控且 `isWildcardTile(tile, rules)` 且 `!hz.hongzhong.discardMeldable` 返回 false（默认 false ⇒ 红中弃牌无碰/杠候选）。
- `actions.ts`：
  - `concealedGang`：hz 双门控且 `isWildcardTile(action.tile, rules)` 且 `!hz.hongzhong.meldable` ⇒ 抛 `ProtocolError`（在牌墙/缺门校验之后、`makeConcealedGang` 之前）。`meldable=true` 时沿用现有 `makeConcealedGang` 基本路径（完整 S5 语义后续片补齐）。
  - `addedGang`：hz 双门控且 `isWildcardTile(action.tile, rules)` 且 `!hz.hongzhong.meldable` ⇒ 抛 `ProtocolError`。**S2 保持 `meld.tiles[0]` 查找口径不变**（`effectiveType ?? tileType(tiles[0])` 匹配与 `useInClaims`/癞子副露补杠归 S4/S5；S2 默认配置不产生癞子副露）。
  - 不实现 S3 的 `discardable` 兜底/红中弃牌窗口开关等。
- `settle.ts`：已有 `tingResult`/`presentSuits`/`hasLackTiles`/`huHistory` 口径满足 §6.4；S2 不改结算分支，新增测试锁定红中花猪忽略、查叫/退税与 `tingIncludesRedDragon` 同源、`burn48` 红中组合、亮牌红中排序。

### 4.6 视图缓存与记录（`game-service`）

- `view.ts` 四川系缓存：
  ```ts
  interface TingCacheEntry { version: number; bySeat: Map<number, TingResult>; seats?: number[] }
  const tingCaches = new WeakMap<MahjongSession, TingCacheEntry>();
  ```
  - `tingForSeat(session, seat)`：取/初始化 entry（version 不匹配则重建）；`bySeat` 未命中时调用一次 `tingResult(player.hand, player.melds, player.lackSuit, session.rules)` 并缓存；返回缓存对象（视图渲染时拷贝 `tiles`）。
  - `tingSeatsOf` 对非 tdh/sx 用缓存：先查 `seats`，未命中遍历 active 且未胡/已定缺座位计算并储存；返回数组拷贝；`buildMahjongView` 对非 tdh/sx 在满足现有条件时从 `bySeat` 取并拷贝 `tiles`；tdh/sx 路径不变。
- `claimsForMe`：现有非 tdh/sx 分支 `countTiles(player.hand, 34)` + 仅 0..26 暗杠候选 ⇒ 红中不出现暗杠按钮且不抛错；保留并测试（`meldable` 4 张按钮归 S5）。
- `revealedHands`：`sortTiles` 按牌型升序（红中 type 31 末尾）；settle 的 `tileSort` 按 `s` 升序（s=4 末尾）；补测试锁定。
- `record.ts`：类型字段扩展后 meld spread 保留 `effectiveType/wildcardCount`；测试断言记录保留字段且 hz 34 位编码。
- 缓存失效边界：仅同一 session 对象 + 同 `version` 命中；`version` 改变重建；跨 session 对象不共享（生产 `loadSession` 每请求新对象时首次视图计算一次）。审计现有 game-service 测试中「先 view 后改 session 字段再 view」的用例，必要时 bump `version` 或先改后看。

### 4.7 S1 硬闸处置

- 引擎/视图/基准任务完成后，先跑全量验证 V1（shared/game-service/config/room/conformance/admin 探针）并通过主代码审查与 Critical/Important 修复；此后在收口阶段移除运行期与读侧硬闸：
  - `session.ts` 删除 `红中玩法暂未开放` 抛错及未用 import；`runtime.ts` 同；更新 `wildcard.test.ts` 与 `mahjong-hz-s1.test.ts`（hz 建局成功 112 张/60 牌墙；错 preset 仍拒绝；真实 view/record 断言）。
  - 读侧闸同步移除：
  - `client-config.controller.ts` 删除 `if (isHongzhongVariant(variant)) return false;`；`client-config.test.ts` 改断言 hz enabled 按自身键（缺键 false、显式 true 输出 true、总闸合成）。
  - `config-cache.service.ts` 删除 `mahjongVariantEnabled` 中 hz 强制 false；`config-cache.test.ts` 改断言配置驱动（缺键 false、true 时 enabled/playable true）；`rooms.service.ts` 注释更新（保持配置驱动开关检查）；`rooms.controller-variant.test.ts` 名称/注释同步。
  - `rooms-start-mahjong.test.ts` 默认 stub 对 hz false ⇒ 仍拒绝 12012（行为不变，验证）。
  - conformance `slice-39` 对应断言文案改为「种子暗上线 `enabled=false`」（初始快照值仍 false）；`admin.controller.test.ts` 注释同步。
  - 文档/`doc-sync.test.ts` 更新：删除「S1 读侧/运行期硬闸」表述，补 S2 引擎语义锚点（默认无根/无龙七对/金钩钓 natural、112/60 等）；文档/交付报告强调 S3–S7 完成前禁止开启红中开关。

## 5. 测试判据与矩阵

> 牌面记号：`m`=万（suit0）、`p`=筒（suit1）、`s`=条（suit2）、`中`=红中 `{s:4,r:1}`；`1m×4` 表示 4 张。

### 5.1 分解器单元（`hz-hu.test.ts`）

- `null` 路径 golden 深等：普通手牌（含多分解/七对）调用 `huDecompositions(hand, melds, lack, null)` 断言整个数组 `toEqual` 固定期望（sets 顺序、输出顺序、旧 dedup、新字段默认值逐项相等）；`standardDecompositions` 新字段断言；`canHuShape(..., null)`。
- 无红中/普通局不进入 hz 分支：同一手牌 `options=null` 与旧行为一致；hz 路径与 `null` 结果集合可对照。
- hz 基础：
  - `中×4 + 1m2m3m4m5m6m7m8m9m + 5p`（14，lack=2）：标准型全红中将/顺子补位、字段 `wildcardsUsed=4`、`effectiveHandTiles` 不含红中且按牌型升序。
  - 天然缺门 ⇒ `[]`（即使 `substituteLackSuit=true`）；`substituteLackSuit=false` 红中不能代缺门，`true` 可代（额外分解出现）。
  - 七对 `sevenPairsWithWildcard` 双向（含红中 7 对 / 天然 7 对不受影响）。
  - 顺子红中补首/中/尾；将牌三种构成（2 天然 / 1 天然+1 红 / 2 红）；相同 sets/pair 不同将牌构成不被合并（`pairNaturalCount/pairWildcards` 两个分解都存在）。
  - `allowOverFour` 双向固定夹具：`1m×4 + 2m3m4m5m6m7m8m9m + 中×2`（14，lack=2）；true 时存在 `effectiveHandTiles` 中 `1m` 计数=5 的分解；false 时**逐条**断言所有分解有效 `1m` 计数 ≤4 且精确断言无该分解，同时仍有其他合法分解；副露有效计数联动（如副露 `effectiveType=1m, wildcardCount=1` 的碰使某分解超 4 被丢弃）。
  - 稳定排序：输出 `decompositionKey` 单调非降且重复调用逐字相等；去重集合大小与预期。
  - 错误边界：张数不符、副露>4、天然非数牌/非红中字牌、天然缺门各自返回 `[]`；`options=null` 对照。
  - 纯红中面子夹具（如 `1m2m3m4m5m6m7m8m99m + 中×4` 产生全红中面子）与 2 红中将夹具（如 `111m222m333m444m + 中×2`）纳入分解断言。
- `hz` 输出 `sets` 规范排序断言。

### 5.2 独立 oracle（`hz-oracle.test.ts`）

- oracle 只 import protocol 类型/常量与待测 `huDecompositions`；**不** import `wildcard.ts` helpers、`decompositionKey`/`decompositionTieKey`、`hu.ts` 内部函数；自行实现：
  1. 拆分天然/红中（按 `options.wildcard`）；
  2. 递归枚举红中在允许型 S 上的全部计数分配（W=0..4）；
  3. 对每个有效计数 E 独立枚举标准型（将 + 独立递归拆面子）与七对；独立 memo 允许用于提速；
  4. 对每个结构按 `pairNaturalCount` 可行区间 `[max(0, N[p]-(E[p]-2)), min(2, N[p])]` 展开将牌构成（七对固定 0/0）；
  5. 独立计算副露有效计数并应用 `allowOverFour`；
  6. 独立规范化（sets 排序、pair、sevenPairs、wildcardsUsed、pairNaturalCount、pairWildcards、有效牌逐型计数、quadTypes）。
- 对拍：生产与 oracle 规范化后**完整分解集合**完全相等（不只 canHuShape）。
- 覆盖矩阵（每 fixture 打标签，断言每个维度取值至少出现一次，**不要求全笛卡尔积**）：
  - `w`: 0,1,2,3,4（含 0 副露 4 红中 13/14 形状）；
  - `melds`: 0,1,2,3,4 与副露类型 普通碰/普通杠/暗杠、癞子替牌碰（`effectiveType<27, wildcardCount>0`）、癞子替牌杠、天然红中字牌副露（`effectiveType=31, wildcardCount=0`）及混合；
  - `lackSuit`: 0,1,2；
  - `allowOverFour`: true/false；
  - `substituteLackSuit`: true/false；
  - `sevenPairsWithWildcard`: true/false；
  - `useInClaims` 副露夹具（含 `wildcardCount>0`）与 2 红中将、全红中面子、`allowOverFour=false` 5 张同型专用夹具。
- `allowOverFour=false` 用例同时断言 oracle 与生产均不含 5 张同型分解、true 侧两侧均存在该分解。
- 运行预算：固定 fixture 清单与维度标签；必要时每个 `it` 设 `30000`（或更宽）timeout，oracle 内部独立 memo；实测记录耗时。

### 5.3 特征/计分（`hz-features-scoring.test.ts`）

- `effectivePatterns` 双向：清一色/带幺九/将对/全 258/对对胡按有效牌 vs 有癞子代位一律 false；天然红中字牌副露在对对胡例外（`hasWildcardSubstitution=false` 时 `allPungs=true` 且不满足清一色/幺九/258）；断幺九 `hasTerminalTile`（红中不算幺九；effectivePatterns false 用天然牌；true 有效牌）。
- `sevenPairsWithWildcard` 双向与龙链路：含红中七对可用/禁用；天然七对不受影响。
- `wildcardRoot` 双向：3 天然+1 红、4 红中同型、4 天然+1 红（允许超 4 时只计 1 根）、天然四张、天然杠、字牌/癞子杠不计；精确断言 `features.rootCount`、`fan`、`items`（`根+1` 次数）。
- `wildcardLongQiDui` 双向：龙七对/清龙七对/双龙/三龙；`dragonCount` 精确值；`gen` 扣除 `rootCount-1`（含 `wildcardRoot=false && wildcardLongQiDui=true` 龙存在根 0）。
- `goldenWaitMode` off/natural/effective 全场景（天然胡牌张在将、天然胡牌张在刻子+红中将、红中全将不成立、自摸红中将、pairWildcards=0 红中胡不成立）；精确 `items` 含/不含 `金钩钓+1`；`selfDraw` true/false 同结果。
- named/additive 精确 `fan/items/baseName`（如 `清一色+3`、`对对胡+2`、`龙七对+5`、`清龙七对+6`、`根+1`、`金钩钓+1`；additive 使用 `additiveFanTable` 特征）；直接 `deriveFeatures` 真值表 + `scoreFeatures`/`scoreBestHand` 端到端。
- `scoreDecomps`：与 `scoreBestHand` 等值；import `decompositionTieKey` 计算期望；固定牌例（至少两个分解同 fan/multiplier/items、不同 `pairType`/有效牌）断言选中代表分解的 `features.pairType`/`features.sets`/`goldenWait` 与 `decompositionTieKey` 最小者一致，且输入顺序反转结果相同；普通局 tie 保持首个分解（回归断言）；空分解抛 `ProtocolError`。

### 5.4 听牌/结算（`hz-ting-settle.test.ts`）

- `tingTiles`/`tingResult`：含红中手牌精确等待集合；候选条件 `asWinningTile`/`tingIncludesRedDragon`/手牌红中<4；`allowOverFour=false` 候选过滤；`minFanToHu` 门槛。
- 四端口同源固定牌例「只胡红中」：手牌 `1m×4 + 4m×3 + 5m×3 + 6m×3`（13 张，lack=2，无红中）；默认 `tingIncludesRedDragon=true` 时 `tingTiles=[中]`、`tingResult={tiles:[中], maxFan>0}`；`tingIncludesRedDragon=false` 时 `tingTiles=[]`、`tingResult.tiles=[]`、查叫按未听赔、荒庄退税按未听退；`asWinningTile=false` 同样未听。**`view.tingSeats` 端口在 game-service 测试（§5.5）用同手牌/同规则断言与上述 `tingResult` 一致（含 `tingIncludesRedDragon` 双向）；shared 不 import game-service。**
- `checkHu` 红中门控真值表：自摸/点炮/抢杠红中 × `asWinningTile` × `discardHuable`；抢杠红中不被 `discardHuable` 阻断；普通牌不受影响；非 hz 变体不进入门控。
- 默认红中响应/暗杠门控（`hz-claims-gates.test.ts`）：默认 hz 规则下，红中弃牌即使他人手牌有 2/3 张红中，`canPeng`/`canGangFromDiscard`=false、`claimCandidates`/`claimsForMe` 无红中碰/杠；`concealedGang`/`addedGang` 红中在 `meldable=false` 抛 `ProtocolError`；`meldable=true` + 4 天然红中 `concealedGang` 不抛（基本路径）；`discardMeldable=true`（同时 meldable/discardable）时 `canPeng`/`canGangFromDiscard` 红中为 true（配置正例；完整 S5 语义后续片）。红中拦胡后不落入碰/杠分支。
- 花猪：红中不参与 `presentSuits`/定缺/花猪（两门数牌+红中不是花猪；缺门牌+红中仍花猪）；`tingIncludesRedDragon=false` 时只胡红中的手牌按未听赔/退。
- 结算：`xzdd_hz`/`xlch_hz` 的 `wallEmpty`/`wallEmptyWithHu` 花猪/查叫/退税事件与零和；`huazhuMode='burn48'` 红中组合产生 burn48 事件/金额 `48*base`；亮牌红中排末尾。
- 结算测试可用 `createMahjongSession` 建普通局后覆写 `variant/rules`（运行期硬闸移除前）；硬闸移除后补真实 hz 建局断言（112 张/60 牌墙、错 preset 拒绝）。

### 5.5 视图/缓存/记录（game-service）

- 缓存 spy：对 `@fight-the-landlord/shared` 使用 partial `vi.mock`（`importOriginal` 包装 `tingResult` 与 `isTing` 为 `vi.fn`）；同一 session 同一 version 多次 `buildMahjongView`（含不同座位）每座 `tingResult` 只计算一次、四川/hz 路径 `isTing` 不被调用（`tingSeatsOf` 走缓存 `tingResult`）；`version` 递增后重新计算；`tingTiles`/`tingSeats` 返回拷贝（修改返回数组不影响后续视图）；断言 `tingTiles/tingSeats` 结果与 golden waits 一致。若跨包 partial mock 实测不稳定，改用同包 `view-ting-cache.ts` 导出工厂（可注入 `tingResult` 计数）+ 视图集成断言，保持同一判据并记录进 plan。
- 四端口 `view.tingSeats` 同源：game-service 用「只胡红中」手牌 `1m×4 + 4m×3 + 5m×3 + 6m×3`（lack=2）构造 hz session，断言 `tingIncludesRedDragon=true` 时该座在 `tingSeats`、`false` 时不在；同手牌在 shared 侧 `tingResult` 结果一致。
- 缓存回归：审计并修正现有 game-service 测试里同 session 改字段后重复 view 的用例（grep `viewOf`/`buildMahjongView` 后改 `hand/state/players` 的用例，bump version 或先改后看；`npm -C packages/game-service test` 全量验证）。
- `claimsForMe` hz：不出现红中暗杠按钮、不抛错；对伪造的「红中弃牌 claim 窗口且候选含该座」情形仅返回 pass（无 hu/peng/gang 红中候选）；`revealedHands` 红中排末尾。
- `buildMahjongRecord`：hz 34 位编码；meld 的 `effectiveType/wildcardCount` 原样保留。

### 5.6 性能基线（`hz-performance.test.ts`）

- 固定夹具（全部 `lackSuit=2`；`中`=红中；规则为 hz 默认或指定 patch）：
  1. `hz13`：0 副露，`中×4 + 1m2m3m4m5m6m7m8m9m`（13），测 `tingResult`，golden waits = 18 张非缺门数牌（万/筒 1–9，不含红中，因手牌红中=4）。基线 `base13`：0 副露，`1m×3 + 2m3m4m5m6m7m8m + 9m×3`（即 `1112345678999m`，13），同用 hz 默认规则且无红中，golden waits = 1m–9m + 红中（10 张）。
  2. `hz14`：0 副露，`中×4 + 1m2m3m4m5m6m7m8m9m + 5p`（14），测 `scoreBestHand`（winningTile=5p），golden `fan=1, baseName='pingHu', items=['平胡+1']`。基线 `base14`：0 副露，`1m×2 2m×2 3m×2 4m×2 5m×2 6m×2 7m×2`（即 `11223344556677m`，14；多分解代表基线），winningTile=1m，断言 `fan>=1`。（性能 spike 后由单分解夹具 `11112345678999m` 调整为多分解代表夹具，见 plan 完成记录与偏差台账。）
  3. `useInClaims` 副露：1 副露碰 `{kind:'peng', tiles:[5p,5p,中], effectiveType:13(5p), wildcardCount:1}`，手牌 10 张 `中×1 + 1m2m3m4m5m6m7m8m9m`，规则 `wildcard.useInClaims=true`，测 `tingResult`，golden waits = 18 张非缺门数牌 + 红中（19 张，手牌红中=1<4）。基线：正常 `{kind:'peng', tiles:[5p,5p,5p]}` 碰 + 手牌 10 张 `1m2m3m4m5m6m7m8m9m + 1p`（同 hz 规则无红中），golden waits = `[1p, 中]`。
  4. `meldable` 副露：1 副露红中字牌碰 `{kind:'peng', tiles:[中,中,中], effectiveType:31, wildcardCount:0}`，手牌 10 张 `中×1 + 1m2m3m4m5m6m7m8m9m`，规则 `hongzhong.meldable=true`，测 `tingResult`，golden waits = 18 张非缺门数牌 + 红中（19 张）。基线同 3 的正常碰 + 10 张手牌。
- 每个用例 warmup 10 次、计时 100 次取中位数（`performance.now()`）；同时打印基线/HZ 中位数、比值；断言 HZ 中位数 ≤50ms 且 ≤基线中位数×10；失败消息带实际数值；先断言 golden waits/score 正确避免空返回假快；`it(..., 60000)` timeout。
- 先做性能 spike（Task 1/2 完成后即可用直接函数测量），若超阈值先优化实现再进入收口，实测数值记录到 S2 plan 完成记录与交付报告。

### 5.7 回归与硬闸

- shared 现有全量测试通过；普通变体 `xzdd/xlch/tdh/sx` 默认规则/牌堆/编码/代表分解零回归。
- config-service/room-service 硬闸移除后的测试更新；admin 探针/静态闸不受影响（不重做后台表单）。
- 验证命令：
  - `npm -C packages/protocol run build && npm -C packages/protocol test`
  - `npm -C packages/shared run build && npm -C packages/shared test && npm -C packages/shared run lint`
  - `npm -C packages/game-service test && npm -C packages/game-service run lint`
  - `npm -C packages/config-service test && npm -C packages/room-service test`（及 lint）
  - `npm -C tools/conformance run build && npm -C tools/conformance test`
  - `npm run verify:admin`、`verify:admin-config-tabs`、`verify:admin-mahjong-rules`、`verify:admin-tdh-rules`、`verify:admin-hz-rules`
  - 已知环境性失败（client app-endpoint、user-service bcrypt）照实记录并区分。

## 6. 错误处理与边界

| 场景 | 处理 |
|---|---|
| 分解输入张数不符/副露 >4/天然非数牌（含非红中字牌）/天然含缺门 | 返回 `[]`，不抛错（`hz-hu` 各断一条） |
| `options=null` 普通局 | 原快路径输出结构/顺序逐字保留；新字段填默认值；golden 深等回归 |
| 含红中但 `sevenPairsWithWildcard=false` | 跳过七对分解，仅标准型 |
| `allowOverFour=false` | 有效手牌计数 + `effectiveMeldNumberCounts` 任一型 >4 丢弃；测试含 5 张同型精确不存在 |
| 红中候选听牌 | `asWinningTile && tingIncludesRedDragon && 手牌红中<4` 才加入；红中排末尾；候选取 `options.wildcard` |
| `tingIncludesRedDragon=false` | 四端口（tingTiles/tingResult/tingSeats/查叫/退税）一致按未听；实际对局红中胡按 checkHu 总闸 |
| `checkHu` 红中张 | 双门控 + 自摸/点炮/抢杠按 D10 门控；普通牌不受影响 |
| 红中弃牌响应/暗杠（默认配置） | `discardMeldable=false` ⇒ `canPeng/canGangFromDiscard` false；`meldable=false` ⇒ `concealedGang/addedGang` 抛 `ProtocolError` |
| `scoreDecomps` 空分解 | 抛 `ProtocolError('手牌不是合法胡牌型')`；tie-break 仅 hz 追加完整 key |
| 视图缓存 | 仅同一 session 对象 + 同 `version` 命中；version 变更重建；返回 `tiles`/`seats` 拷贝；tdh/sx 不缓存 |
| 硬闸移除 | 种子/默认配置仍 `enabled=false`；读侧按配置输出；`rooms.service` 配置驱动检查保留；S3–S7 前禁止开启 |
| tdh/sx/普通四川 | 分解/听牌/结算/视图路径不进入 hz 分支，行为零变化 |

## 7. 风险

1. **性能**：4 红中最坏听牌枚举可能超 10× 基线；通过锚定递归 + 后缀记忆化 + 单次分解复用 `scoreDecomps` 控制；计划内含早期 spike 与预定优化路径（紧凑整数 key、缓存/剪枝增强），不得改变分解集合或代表分解。
2. **oracle 运行时间**：W=4 全分配枚举约 27k；oracle 独立 memo + 维度覆盖（非全笛卡尔）+ 明确 timeout；夹具清单固定并实测耗时。
3. **语义边界**：`effectivePatterns=false` 与红中字牌副露对对胡例外、`hasTerminalTile` s<=2、七对将牌元数据、`goldenWaitMode` 红中将牌构成容易写错；真值表 + oracle 锁定。
4. **回归风险**：`huDecompositions` 必填参数牵动 4 处生产调用方与既有测试；`null` 路径 deep-equal golden；普通计分 tie 不引入新 key。
5. **硬闸移除时机**：运行期闸在引擎/视图/基准完成后、DoD 收口前移；读侧闸在 S2 全量验证后移；任何时刻种子保持 false。历史上脏 `enabled=true` 配置在 S3–S7 前禁止开；文档/交付报告强调。
6. **视图缓存正确性**：缓存必须随 version 失效且不跨会话/座位串值；返回拷贝；现有测试改字段场景需 bump version；spy 测试锁定调用次数。

## 8. 涉及文件

- 协议：`packages/protocol/src/mahjong/types.ts`（+ build）
- 共享引擎：`packages/shared/src/mahjong/{wildcard,hu,features,scoring,ting,claims,actions,session}.ts` 及新增测试 `{hz-hu,hz-oracle,hz-features-scoring,hz-ting-settle,hz-claims-gates,hz-performance}.test.ts`、更新 `hu.test.ts`/`wildcard.test.ts`（含旧 S1 ting 用例改口径）/`claims.test.ts`/`settle.test.ts`/`fan-behavior.test.ts`（如签名/断言）
- 服务端：`packages/game-service/src/games/mahjong/{runtime,view}.ts`、`packages/game-service/test/{mahjong-hz-s1,mahjong-hz-view-cache}.test.ts`
- 配置/房间：`packages/config-service/src/config/client-config.controller.ts` 及测试；`packages/room-service/src/config/config-cache.service.ts`、`rooms.service.ts`（注释）及测试（`config-cache.test.ts`、`rooms-start-mahjong.test.ts`、`rooms.controller-variant.test.ts`）
- 文档/一致性：`docs/games/mahjong.md`、`packages/shared/src/mahjong/doc-sync.test.ts`、`tools/conformance/src/slices/slice-39-mahjong-parallel-config.ts`、`docs/superpowers/plans/deviation-ledger.md`、本 spec、S2 plan

## 9. 审查记录

### 9.1 设计对抗审查 v1（独立 reviewer，2026-12-20）

结论：v1 不可进入实现计划；以下项已在 v2 处置：

| 级别 | 编号 | 发现 | 处置 |
|---|---|---|---|
| 阻断 | B1 | 性能副露夹具张数错误（1 副露听牌手牌应为 10 张，非 11），缺 `lackSuit` 与明确牌表，测试必然空返回 | §5.6 固定 10 张等待手牌/10 张基线、`lackSuit=2`、逐张牌表与 golden waits/score；新增 useInClaims/meldable 精确 19 张 waits |
| 高 | H1 | 默认 hz 规则下红中弃牌可被碰/杠、红中可被伪造暗杠（服务端未门控） | D11/§4.5：`canPeng`/`canGangFromDiscard` 红中需 `discardMeldable`；`concealedGang`/`addedGang` 红中需 `meldable`；补 `hz-claims-gates.test.ts` 正反 |
| 高 | H2 | `null` 快路径缺 deep-equal golden；tie-break 改动可能改变普通局代表分解 | D2/D8/§5.1/§5.3：null 输出顺序/结构 golden 深等；tie key 仅 hz 启用，普通局保留首个；补普通 tie 回归断言 |
| 高 | H3 | `decompositionTieKey` 缺 pair/sevenPairs/sets，不能唯一确定代表分解 | `decompositionTieKey` 纳入 `sevenPairs/pair/pairNaturalCount/pairWildcards/规范化 sets/有效计数`，身份唯一且输入顺序无关；固定牌例断言可观察字段 |
| 高 | H4 | oracle 独立性定义不足、覆盖矩阵误读为全笛卡尔、W=4 运行预算与专用 fixture 缺失 | D14/§5.2：oracle 自写规范化/副露计数/枚举，不 import 生产 helpers；维度覆盖断言非全笛卡尔；固定 fixture 清单（含全红中面子/2 红将/5 张同型）与 timeout/独立 memo |
| 高 | H5 | 副露有效计数口径有歧义、helpers 未落到 `wildcard.ts` 唯一真源 | §4.2：`effectiveMeldNumberCounts` 显式算法（`effectiveType<27` 按整副张数、字牌忽略、无字段逐张按 `tileType`）；hu/features 共用；oracle 独立 |
| 高 | H6 | 性能基线/夹具可执行性与阈值风险 | §5.6 固定牌表与 golden；representative 基线（九莲/多分解）；early spike + 预定优化路径 + 宽松 timeout/数值记录 |
| 高 | H7 | 视图缓存 spy 跨包稳定性、只证 bySeat 不证 seats、现有测试改字段不 bump、返回内部数组 | D12/§4.6/§5.5：partial mock 方案+替代兜底；返回 `tiles/seats` 拷贝；审计并 bump 现有测试；判据以每座 `tingResult` 每 version 一次为主 |
| 高 | H8 | 测试更新清单/验证命令遗漏（wildcard.test S1、room/admin 注释、conformance build、未用 import、standardDecompositions 字段、任务顺序） | §2.1/§4.7/§5.7 与 plan 任务表补齐；各任务强制 lint/无未用导入；conformance build/test 纳入验证；运行期闸先于读侧闸 |
| 低 | L1 | checkHu 红中门控缺 variant 双门控 | D10/§4.5 双门控 |
| 低 | L2 | `scoreDecomps` input 形状/items 比较方向未写清 | D8/§4.4 明确 `ScoreInput` 与 `<` 小者优先 |
| 低 | L3 | hz sets 排序与 null 顺序未区分 | D3/§4.3 明确 hz 排序、null 保留旧顺序 |
| 低 | L4 | 红中候选/金钩钓判断硬编码 | D6/D9：候选取 `options.wildcard`，金钩钓用 `isRedDragon` |
| 低 | L5 | 错误边界测试未映射 | §5.1/§6 增加逐项返回 `[]` 断言 |
| 低 | L6 | 普通局 `dragonCount` 口径表述 | D5/§4.4 明确非七对 0、七对天然四张数 |
| 低 | L7 | 「只胡红中」手牌未冻结 | §5.4 冻结为 `1m×4 + 4m×3 + 5m×3 + 6m×3`（lack=2）并独立脚本验证只红中可胡 |
| 低 | L8 | 文档/台账/完成记录锚点 | §2.1/§4.7/§5.7 + plan 收口任务 |
| 低 | L9 | 读侧硬闸移除后脏 `enabled=true` 风险 | §4.7/§6/§7 文档与交付报告强调 S3–S7 前禁止开启 |

### 9.2 计划对抗审查（独立 reviewer，2026-12-20）

结论：计划 v1 不可直接开工；以下项已在 plan v2 / spec v2 修订：

| 级别 | 编号 | 发现 | 处置 |
|---|---|---|---|
| 阻断 | B1 | Task 3 把 `view.tingSeats`/`claimsForMe`（game-service）放进 shared 测试，无法按命令执行且四端口无落点 | shared 测试锁定 tingTiles/tingResult/查叫/退税；`view.tingSeats`/`claimsForMe` 移入 game-service Task 4 测试（同手牌/同规则/伪造红中窗口）；plan Task 3/4 文件与命令修正 |
| 高 | H1 | 读侧硬闸 Task 6 早于全量验证/代码审查 | plan 顺序改为 Task 1–4 实现 → Task 5 V1 全量验证 + 主代码审查修复 → Task 6 移除运行期+读侧硬闸（含测试/conformance）→ Task 7 文档/V2 全量/收口 diff 复审/部署 |
| 高 | H2 | `HuWildcardOptions` 定义在 hu 造成类型循环风险 | 定义移至 `wildcard.ts`（无 hu 运行时依赖），`hu.ts` `import type` 并 re-export；spec/plan 固化 |
| 高 | H3 | 视图缓存 mock/版本审计不足；seats 路径未证明走缓存 | 明确 partial mock 同时包 `tingResult`+`isTing` 并断言四川/hz 不调 `isTing`；结果与 golden waits 一致；替代同包工厂方案；全量 game-service 测试审计 bump version |
| 高 | H4 | `addedGang` 有效牌型查找与红中弃牌 view 闭环不明确 | spec/plan 明确 S2 补杠查找保持 `tiles[0]`（effectiveType 匹配归 S4/S5）；补伪造红中 claim 窗口 `claimsForMe` 断言与共享层 `claimCandidates` 断言 |
| 高 | H5 | 性能/oracle 夹具与 early spike 执行预算不足 | spec §5.6 已冻结夹具/golden；plan Task 1 记录 oracle 耗时，Task 3 先实现/跑基准记录中位数与 ratio，超阈值先优化不降判据；明确失败路径 |
| 低 | L1 | hu.test 补 null 数量写错；wildcard.test S1 用例因缺门巧合绿 | plan 改为 4 处；Task 3 更新 `wildcard.test.ts` 旧 S1 ting 用例口径 |
| 低 | L2 | tieKey 公式不精确 | spec D8/§4.3 固定完整单公式（同 decompositionKey），测试反转输入顺序 |
| 低 | L3 | 副露异常值防御未写清 | spec §4.2 明确有效整数判断/越界忽略/异常不抛错，并补异常副露测试 |
| 低 | L4 | `standardDecompositions`/`canHuShape` 覆盖不足 | plan Task 1 测试显式断言 standardDecompositions 新字段与 canHuShape options 正反 |
| 低 | L5 | 文档/探针收口跨 Task 空隙 | Task 5 V1 即跑 verify:admin* 探针；Task 7 V2 复跑并清理文档 148/159/202/219/229 全部硬闸表述 |

### 9.3 代码审查（独立 reviewer，2026-12-20，`e800cf6..3ffd522`）

结论：无 Critical；3 项 Important 与 7 项 Minor 已处置/登记：

| 级别 | 编号 | 发现 | 处置 |
|---|---|---|---|
| 重要 | I1 | 紧凑路径与公共路径逻辑重复、等价性测试覆盖缺口（天/地胡、自摸模式、可选番、fanCap 金钩钓 tie、additive 七对、多将牌构成） | 统一 `scoreNamed`/`scoreAdditive` 复用 `fastNamedScore`/`fastAdditiveScore`；`pickNamedBase` 作为唯一主番选择公式（compact 仅读 fan）；`hz-compact-equivalence.test.ts` 扩至 31 用例覆盖上述分支与多将牌构成；离散特征循环由等价测试锁定 |
| 重要 | I2 | 性能基准余量偏小（hz13 ~7.3×） | 枚举改原位回溯 + 数值 allowed mask + Set 直接去重 + 位掩码找首牌；多次实测 hz13 ratio 6.9–8.5×（阈值 10×）、全项 ≤50ms；数值记录于 plan/台账 |
| 重要 | I3 | 视图缓存失效契约仅依赖 version+对象身份 | `view.ts` 增加缓存契约注释；测试补真实 `applyMahjongAction` bump version 后重算；明确所有 session 变更必须 bump、`loadSession` 新对象自然 miss；game-service 全量回归通过 |
| 次要 | M1 | `claimsForMe` 伪造红中碰未按 `meldable` 过滤补杠按钮 | view 对红中 peng 且 `!meldable` 过滤 + 伪造用例 |
| 次要 | M2 | `naturalKongs` 未校验 gang 恰 4 张及 effectiveType 一致 | features 上下文补防御 + 畸形副露用例 |
| 次要 | M3 | 输出 `sets`/`effectiveHandTiles` 同结构共享可变数组 | 文档化只读契约（共享 tile 对象冻结；不原地修改） |
| 次要 | M4 | 测试名声称非 hz 双门控但未构造 | 改名聚焦实际断言 |
| 次要 | M5 | `referenceTing` 镜像候选门控 | 保持作紧凑等价参考；门控独立由 `hz-ting-settle` 锁定 |
| 次要 | M6 | oracle 未断言输出排序 | oracle 新增独立规范 key 升序断言 |
| 次要 | M7 | 新增性能导出/第 5 参数超出 spec 接口 | 注明内部性能路径、不对外稳定；文档同步 |

### 9.4 收口复审（独立 reviewer，2026-12-20，`3ffd522..d3a3598`）

| 级别 | 编号 | 发现 | 处置 |
|---|---|---|---|
| 重要 | I1 | `admin/app.js` 红中帮助文案仍写「S1 阶段运行期硬闸恒关闭/即使写 true 也不会真正开放」，与硬闸移除后事实相反，可能误导运营在 S3–S7 前开启 | 文案改为「默认暗下线；S3–S7 完成前禁止开启」并说明 S2 已完成引擎；`verify-admin-static.mjs` 增加禁止残留 `S1 硬闸`/`S1 阶段`/`硬闸恒关闭` 与含 S3–S7 提示断言 |
| 次要 | M1 | game-service hz 真实建局用例未串 view/record | 真实 112/60 会话补 `buildMahjongView`/`buildMahjongRecord` 断言 |
| 次要 | M2 | plan 完成记录以「本条提交」指代 Task7 | 改为实际 SHA `d3a3598` |
| 次要 | M3 | `rooms.service.create` 用 `mahjongVariantEnabled` 而非 `mahjongVariantPlayable`（行为同为 12012） | 登记；总闸关时后续 `gameEnabled` 仍 12012，不阻断 |
| 次要 | M4 | S1 历史计划保留 S1 硬闸表述 | 作为历史记录保留并加 S2 已移除交叉说明 |
