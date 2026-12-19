# 成都麻将：换三张 × 带红中（万能癞子）正交组合设计

- 日期：2026-12-19
- 状态：已按设计对抗审查修订（v2）；待用户确认后进入实现计划
- 适用变体：`xzdd`（血战到底）、`xlch`（血流成河）
- 流程依据：`docs/dev-process.md`

## 1. 背景与问题

当前成都麻将（`xzdd` / `xlch` 共用四川引擎）已经支持换三张运行期开关
`exchangeThreeEnabled`，但没有「带红中」能力：

- 四川牌堆、发牌、定缺、换三张选牌、胡牌分解、番型特征、听牌、查叫与自动决策都按
  「108 张 / 27 种数牌 / 3 花色」编写；
- 34 张牌模型里已有红中 `{s:4, r:1}`（`tileType=31`），但四川链路会拒绝字牌；
- 规则配置在 `game.mahjong.<v>.rules`，每个变体一份；`xzdd`/`xlch` 不支持房间级覆盖；
- 记录链路、协议校验、后台表单探针、客户端入站校验都各自有按变体/27 牌的硬假设。

目标：让「换三张」与「带红中（万能癞子）」成为**两个独立布尔规则位**，在后台按变体
自由组合出 4 种玩法，并且不产生两套流程或双真源。

## 2. 范围

### 2.1 做

- `rules` 新增 `hongzhongEnabled: boolean`（默认 `false`），与 `exchangeThreeEnabled` 正交。
- `hongzhongEnabled=true`：牌堆加入 4 张红中（112 张），红中为万能癞子，可代任意非缺门数牌
  参与胡牌分解与计分。
- 红中与现有换三张、定缺、碰杠、胡牌、计分、听牌、查叫、花猪、血流多次胡、托管/机器人
  的全部交互口径。
- 协议视图 / 动作 / 结算 / 记录（含 user-service 记录写入校验）对红中牌的校验与编码。
- 后台规则表单、客户端规则展示与选牌交互、规则文档更新、admin 表单探针更新、conformance
  组合矩阵覆盖、发布顺序与旧客户端门禁。

### 2.2 不做（YAGNI）

- 不新增 `MahjongVariant`、不新增配置键、不拆匹配队列、不做玩家/房主可选组合
  （用户已裁决为「后台按变体配置」）。
- 不做其他字牌（风牌、发财、白板）；红中之外四川链路仍只允许 3 花色数牌。
- 不做红中杠、红中番、癞子翻倍、癞子替代字牌/缺门牌、自定义癞子牌。
- 不做「红中可被碰/杠/胡（点炮）」的响应路径。
- 不改变现有 `chengdu`/`sbr` 默认玩法行为（默认 `hongzhongEnabled=false`）。
- 不改 `xzdd`/`xlch` 流程差异（血战退场、血流冻结摸一打一、多次胡等）。
- 不全局改变推倒胡/山西麻将中「红中是普通箭牌」的语义。
- 不重新设计牌桌 UI；仅补充红中牌面展示与选牌门控。
- 不支持旧客户端进入带红中的局（发布门禁见 §4.10）。

## 3. 方案对比与决策表

### 3.1 组合层级方案对比

| 方案 | 做法 | 取舍 | 结论 |
|---|---|---|---|
| **A. 后台正交规则位** | `exchangeThreeEnabled` + `hongzhongEnabled` 都在 `game.mahjong.<v>.rules`，不改 variant/配置键/队列 | 改动最小；同一时间一个变体只能跑一种组合，玩家/房主不可选 | **采用（用户选定）** |
| B. 玩家/房主可选组合 | 组合成为房间/匹配队列维度（4 个组合 id），大厅/好友房可选 | 需扩协议、房间 meta、匹配队列、档位/门槛与客户端入口 | 不做（用户选 A） |
| C. 每种组合拆新变体 | `xzdd_hz` 等新 `MahjongVariant` | 配置键、队列、迁移、后台、conformance 全面翻倍 | 不做 |

### 3.2 癞子胡牌算法方案对比

| 方案 | 做法 | 取舍 | 结论 |
|---|---|---|---|
| **甲. 分解器原生支持癞子** | `hu.ts` 递归拆牌时携带红中数，缺位用红中补；输出全部分解及有效牌/将牌红中数 | 单入口、性能可控；需仔细处理七对/全癞子面子/去重/并列 | **采用** |
| 乙. 枚举癞子代位 + 旧分解器 | 先枚举红中代成具体数牌的所有组合，再调用现有分解 | 最坏 `C(18+4-1,4)=5985` 代位，听牌/机器人高频路径放大 27 倍；仍需记录癞子来源 | 否决 |
| 丙. 外层特判 + 另写计分 | `checkHu` 外层补癞子判断，计分另写 | 双真源，听牌/查叫/托管/客户端提示会漂移 | 否决 |

### 3.3 用户裁决与决策表

| # | 决策 | 结论 | 理由 |
|---|---|---|---|
| D1 | 组合层级 | 后台规则开关：`exchangeThreeEnabled` + 新增 `hongzhongEnabled`，同属 `game.mahjong.<v>.rules`；不改 variant/配置键/队列 | 用户选 A；最小改动，避免配置键/队列/迁移翻倍 |
| D2 | 默认值 | 所有预设 `hongzhongEnabled=false`；旧配置缺键按预设默认 `false` 补齐 | 存量对局/配置零变化；`parseMahjongRules` 已按 preset 补缺省 |
| D3 | 牌堆 | `hongzhongEnabled=true` 时 108 + 4 张红中 = 112 张；发牌 4×13，牌墙 60；长度全部由牌堆推导，不写死 56 | 癞子必须是实体牌；换三张不改变张数 |
| D4 | 红中牌标识 | 复用 `{s:4, r:1}`（`tileType=31`），不新造编码 | 34 张牌模型、`tileLabel`、客户端素材 `jian-1.png` 均已支持 |
| D5 | 定缺 | 红中不属于任何花色：不计入 `presentSuits`/`suitCounts`、不参与定缺校验/花猪判定；定缺仍只在 0/1/2 中选 | 红中是癞子不是第四门；避免花猪 `presentSuits.length===3` 误判 |
| D6 | 换三张 | 红中不可选为换出牌、不参与同花色校验/自动选牌；UI 禁选红中；超时自动仍从数牌选 | 换三张要求 3 张同花色数牌；13 张含最多 4 红中，剩余 ≥9 数牌必有一门 ≥3（最小分布 3/3/3，旧注释「≥5」需更正） |
| D7 | 红中打出与响应 | **红中可打出**（受缺门优先约束：手里还有缺门牌时不可打）；打出红中时**不打开 claim/rob 窗口**（不可被碰/杠/胡/抢杠），直接进下一家摸牌；弃牌区保留；不写 `passedHu`、不产生 `gangShootSeq` 转移 | 血流已胡者「只能打刚摸的牌」若摸到红中，禁止打出会死锁；允许打出且不可响应最简洁 |
| D8 | 红中副露 | 仅在**四川 + `hongzhongEnabled`** 路径：红中不可碰/直杠/暗杠/补杠，也不可用红中当癞子去碰/杠别家弃牌；不改 shared `meld.ts` 全局语义（tdh/sx 红中仍是普通箭牌，可正常碰/杠/胡） | 副露是公开定形；同时避免破坏推倒胡/山西功能 |
| D9 | 癞子代位范围 | 只能代**非缺门**的数牌 1–9 万/筒/条；所有红中都必须参与组成的胡牌型；手牌含天然缺门牌仍不能胡 | 与定缺口径一致；避免用癞子逻辑绕开定缺 |
| D10 | 胡牌分解 | `huDecompositions` 原生支持癞子（标准型 + 七对），枚举全部代位分解，取番最大；`w=0` 走原快路径；接口/记忆化定型见 §4.5 | 避免枚举代位性能爆炸与双真源 |
| D11 | 计分番型 | 清一色/带幺九/将对/七对等按代位后的有效牌型判定；**根、龙七对/清龙七对/双龙/三龙的定义四张只认天然四张**；红中不计根、不计杠 | 癞子补第四张不应升级根/龙七对；天然四张仍按原口径 |
| D12 | 金钩钓（胡牌张在将牌） | 按**每个分解**判定，不由 `selfDraw` 门控：`allPungs && 胡牌张可在将牌中`。胡牌张为数牌 W：`pair === tileType(W) && pairNaturalCount >= 1`（天然 W 可归入将牌；1 天然 W + 1 红中亦成立）；胡牌张为红中：`pairWildcards >= 1`（自摸红中实际对局、以及听牌/查叫假想摸红中均按此判）。不要求胡牌张「只」在将牌、不要求 `selfDraw` | 听牌/查叫用 `EMPTY_HU_CONTEXT(selfDraw=false)`，若门控 selfDraw 会漏算；按分解判定避免「先选最优分解再判金钩钓」的循环依赖 |
| D13 | 听牌/查叫/花猪/托管 | 全部复用癞子版胡牌/计分入口；`tingTiles` 在红中张数 <4 时把「摸到红中」列为可能胡张；`autoAction` 排序：缺门优先 → 数牌优先于红中 → r → s；血流已胡者摸一打一允许打摸到的红中；`autoExchangePick` 只选数牌 | 与现有服务器唯一决策入口一致，不新增客户端规则 |
| D14 | 协议校验 | 视图：四川从 `mahjongRules.hongzhongEnabled === true` 派生允许红中；`tdh`/`sx` 维持 allowHonors；其余四川场景拒绝风牌/发财/白板。结算：新增可选 `hongzhongEnabled?: boolean`，由 `settle.ts` 仅在开启时写 `true`；校验按该字段允许红中亮牌。动作：现有动作校验对 `discard/concealedGang/addedGang` 已接受 34 牌，非法牌由四川规则引擎拒绝（不声称协议已拒风牌）；`exchange` 动作仍只接受 3 张同花色数牌 | 现有视图/结算没有规则字段来源，必须补结算字段；避免放宽校验又拒绝红中自相矛盾 |
| D15 | 有效牌张数上限 | **允许癞子代位后同一牌型有效张数超过 4 张**（例如 4 天然 5 万 + 1 红中可组成将 55 + 刻子 555）；根/四张仍只认天然四张；暴力对拍 oracle 必须同样不设人为 4 张上限 | 红中是独立牌种，避免无规则依据地拒绝玩家直觉上的合法组合；口径写入文档与测试 |
| D16 | 记录编码与写入校验 | `buildMahjongRecord`：`hongzhongEnabled=true` 手牌（`hand`/`finalHand`）用 34 位计数串（红中在 index 31），否则维持 27 位；`MahjongSettlementResult` 携带 `hongzhongEnabled?: true`；`user-service` `invalidMahjongReason` 按 `variant tdh/sx || result.hongzhongEnabled === true` 选 34，其余 27；旧记录/旧请求不变。`MahjongRecordView` 目前不解码手牌；未来若解码需同步暴露位宽字段（本次不改视图尺寸） | 解决 user-service 固定 27 位拒收新记录的问题；不新增 `RecordWriteRequest` 顶层字段（`result` 原样透传） |
| D17 | 后台/客户端/探针 | 后台四川表单「换牌与流程」加 `hongzhongEnabled` 布尔项；`TDH_RULES_FORM.legacyTop` 补 `'hongzhongEnabled'`；`scripts/admin-mahjong-rules-form-probe.mjs` 夹具与字段计数 20→21 同步并测切换保存；客户端规则白名单/规则摘要/换三张禁选红中/`counts[t.s]` 越界防护同步 | CI 必跑 admin 探针与协议表单门禁会红灯，必须纳入同一实现 |
| D18 | 发布顺序与旧客户端 | 按 §4.10 分阶段发布；**全部服务升级且客户端达到最低版本/强制更新后**才允许后台开启 `hongzhongEnabled=true`；旧客户端/旧网关校验器在校验阶段拒绝四川局的红中牌，不能靠“素材已有”假设兼容 | 旧严格解析器会拒绝新规则字段，旧客户端入站校验会拒绝 `s=4` |

## 4. 实现设计

### 4.1 配置与协议层

文件：`packages/protocol/src/mahjong/rules.ts`、`client-view.ts`、`rule-summary.ts`、`tile.ts`、`types.ts`、`validate.ts`、`rpc.ts`（注释）。

1. `MahjongRulesConfig` 增加 `hongzhongEnabled: boolean`。
   - `TOP_KEYS`、`BOOLEAN_KEYS` 加入该键；`parseMahjongRules` 走通用 boolean 校验，缺省沿用预设默认。
   - `DEFAULT_CHENGDU_RULES` / `DEFAULT_SBR_RULES` 默认 `false`；`DEFAULT_TUIDAOHU_RULES` /
     `DEFAULT_SHANXI_RULES` 显式 `false`（它们 spread 成都默认，需防语义泄漏）。
   - `tdh`/`shanxi` 严格分支仍只接受各自的轻量键（不新增顶层键）。
2. `MahjongRulesClientView` 与 `MAHJONG_RULES_CLIENT_KEYS` 增加 `hongzhongEnabled`，由
   `mahjongRulesClientView` 透传（旧客户端守卫只认必需键，新增字段不破坏）。
3. `rule-summary.ts`：
   - 新增/动态化基本规则段：`hongzhongEnabled=true` 时牌数写「112 张（108 张数牌 + 4 张红中，红中为万能癞子）」，
     不拼接静态 `MAHJONG_BASIC_SECTION` 的「108 张」；默认关闭保持原文案/快照不变；
   - `buildFlowSection` 在换三张行后加 `· 带红中：开（万能癞子）/关`；
   - `buildMahjongRuleSummaryCompact` 仅在开启时追加 `带红中` 标签（关闭时保持原文案不变）；
   - 静态默认摘要保持「108 张」等默认口径（默认关）。
4. `tile.ts` 增加导出：
   ```ts
   export const MAHJONG_RED_DRAGON_TILE: Readonly<Tile> = Object.freeze({ s: 4, r: 1 });
   export const MAHJONG_RED_DRAGON_COUNT = 4;
   export function isRedDragon(t: Tile): boolean; // s === 4 && r === 1（精确红中，不是所有箭牌）
   export function isSichuanOrRedDragonTile(v: unknown): v is Tile; // s<=2 或精确红中
   export function mahjongWallSize(hongzhongEnabled: boolean): 108 | 112;
   ```
   `isSichuanTile` 保持原语义（s<=2），避免影响旧调用。
5. `types.ts`：
   - `MahjongSettlementResult` 增加 `hongzhongEnabled?: boolean`（doc：仅开启带红中时输出 `true`；
     默认省略保持旧形状/旧测试）。
   - `MahjongRecordSeat.hand/finalHand` 注释更新为「27/34 位计数串，按规则选」。
6. `validate.ts`：
   - 新增 tile 校验模式 `'sichuan' | 'sichuan+redDragon' | 'all'`（`sichuan+redDragon` 接受
     `s<=2` 或精确 `{s:4,r:1}`，拒绝风牌/发财/白板）；
   - 视图：在 `assertMahjongPlayerView` 开头读取 `const hz = variant xzdd/xlch && isObj(v.mahjongRules) && v.mahjongRules.hongzhongEnabled === true`；
     `hand`、`lastDrawTile`、`discards`、`revealedHands`、`declareTingTiles`、`exchangeResult`（后者仍只允许数牌）
     使用对应模式；`tdh`/`sx` 仍 `all`；xzdd/xlch 且 `hz=false` 仍拒绝红中与风牌；`huInfos`/`claimsForMe` 内的
     tile 同样按模式校验（实现时逐一梳理 `validate.ts` 中 Mahjong 分支的 `assertTile*` 调用点）；
   - 结算：`hongzhongEnabled` 若出现必须为 boolean；`allowHonors` 对 tdh/sx 为 true，对 xzdd/xlch 当
     `v.hongzhongEnabled === true` 时允许红中；`revealedHands[].tiles` 与 `huTile` 一并校验；
   - 动作：保留现状（`discard/concealedGang/addedGang` 的 `allowHonors=true` 不收紧），在文档/注释中写明
     「四川非法牌/红中限制由 shared 规则引擎权威拒绝」；`exchange` 校验保持只接受同花色 3 张数牌；
   - 配置中心无需新增 `ConfigKey`（`rules` 仍是单个 JSON 键，全平台键数 148 不变）；
     `parseConfigValue` 对 `game.mahjong.<v>.rules` 由 `parseMahjongRules` 自动补齐缺省。
7. `rpc.ts`：`RecordWriteRequest` 的 `result` 即 `SettlementResult`（含新字段透传），更新注释说明手牌位宽依据。

### 4.2 新增牌规则/癞子模块（唯一真源）

新文件：`packages/shared/src/mahjong/wildcard.ts`（由 `packages/shared/src/mahjong/index.ts` 导出）。

```ts
export const RED_DRAGON_TILE: Readonly<Tile>; // {s:4,r:1}
export function wildcardTileOf(rules: MahjongRulesConfig): Tile | null;
// hongzhongEnabled ? RED_DRAGON_TILE : null
export function isWildcardTile(t: Tile, wildcard: Tile | null): boolean;
export function splitWildcards(
  tiles: readonly Tile[],
  wildcard: Tile | null,
): { natural: Tile[]; wildcardCount: number };
export function allowedSubstituteTypes(lackSuit: MahjongSuit): number[];
// 27 种牌型中排除 lackSuit 的 18 个
export function deckTilesForRules(rules: MahjongRulesConfig): Tile[];
export function wallSizeForRules(rules: MahjongRulesConfig): number;
```

要求：

- `suitCounts`（`exchange.ts`）只统计 `s <= 2` 的牌（`if (t.s <= 2) counts[t.s] += 1`），不能让 `s=4` 造成越界/NaN。
- `presentSuits`（`lack.ts`）基于修正后的 `suitCounts`，天然忽略红中；`autoLackSuit` 同理。
- `hasLackTiles` 只看 `t.s === lackSuit`，红中不影响。
- `autoExchangePick` 只从 0/1/2 数牌里挑；若某花色数牌不足 3 跳过；更新注释「13 张含 ≤4 红中 ⇒ 剩余 ≥9 数牌 ⇒ 至少一门 ≥3」。
- 红中判定必须是精确 `{s:4,r:1}`，不能用 `s===4`（避免把未来/非法箭牌当红中）。

### 4.3 发牌、建局与阶段

文件：`deck.ts`、`session.ts`、`actions.ts`、`game-service/src/games/mahjong/record.ts`。

- `createMahjongDeck(rules)` / `dealMahjong(random, testWall, rules)`：
  - `hongzhongEnabled` 时向 108 张末尾追加 4 张 `{s:4,r:1}`，总 112；
  - `testWall` 给定时按当前规则的牌堆长度校验（108 或 112）；
  - 注释与常量 `MAHJONG_WALL_AFTER_DEAL` 保留默认 56 的旧导出，动态牌墙用实际 `wall.length`。
- `createMahjongSession`：
  - 阶段仍由 `exchangeThreeEnabled` 决定 `state = exchange ? 'exchange' : 'lack'`；
  - `hongzhongEnabled` 只影响牌堆；两者互不读取对方开关；
  - 初始手牌/牌墙/`wallCount` 自然继承 112 张口径。
- 记录（`record.ts`）：
  - `handTypes = variant === 'tdh' || variant === 'sx' || session.rules.hongzhongEnabled ? 34 : 27`；
  - 其余记录形状不变；结算结果带 `hongzhongEnabled`（见 D14/§4.6）。

### 4.4 换三张 / 定缺 / 响应与副露规则

- 换三张（`exchange.ts`、`actions.ts`、客户端 `MahjongBoard.vue`）：
  - `validateExchangePick` 已要求 `MAHJONG_SUITS.includes(suit)`，红中 `s=4` 会拒绝；补充明确错误文案；
  - 客户端在 `exchange` 阶段点击红中不进入选中态，`exchangeReady` 额外要求 3 张均为 `s<=2`；
  - `exchangeResult` 的 `myPick` 校验仍只允许数牌同花色。
- 定缺（`lack.ts`）：`validateLackSuit`/`autoLackSuit` 的 `presentSuits` 忽略红中；玩家手牌可能只有 1 门数牌 + 红中，按现有「1 门只能选另两门」处理。
- 弃牌（`lack.ts` `canDiscard`、`actions.ts`）：
  - 手里有缺门牌 ⇒ 仍只能打缺门牌，红中不可打；
  - 无缺门牌 ⇒ 允许打红中（`tile.s===4 && r===1` 匹配手牌）；弃牌区记录；
  - 血流已胡者摸一打一：摸到红中可直接打出该红中（与 D7 一致；此时手牌已无缺门牌）。
- 响应与 claim 窗口（`actions.ts`、`claims.ts`）——**仅四川（`variantOf(s)!=='tdh' && !=='sx'`）且 `rules.hongzhongEnabled` 时生效**：
  - 打出红中：`actions.ts` 主动跳过 claim 窗口（`claimCandidates` 也短路返回空，双重防御）；直接 `advanceAfterDiscard`；不写 `passedHu`，不挂 `gangShootSeq`（红中弃牌不会触发杠上炮转移）；
  - `checkHu`：非自摸且 `tile` 是红中 ⇒ 返回 `{ok:false}`（双保险）；
  - `canPeng`/`canGangFromDiscard`/`canMeldedGang`/`canConcealedGang`：`tile` 是红中 ⇒ false；用红中当癞子去碰/杠其他牌：`canPeng`/`canGangFromDiscard` 已按同型天然牌计数（红中不会计入），无需改其计数逻辑；
  - `actions.ts` `concealedGang` / `addedGang`：`action.tile` 是红中 ⇒ 抛 `ProtocolError('红中不能杠')`；补杠只匹配 `peng` 副露，红中天然不会成为补杠牌；
  - 不改 `meld.ts` 的 `make*Meld` 全局语义（tdh/sx 仍可正常碰/杠红中）；四川路径由上述入口拒绝，
    四川 `makePeng` 等调用点在入口已 blocking；
  - `claimCandidates`/`checkHu`/`canPeng` 等共享函数必须按 `variantOf(session)` + `rules.hongzhongEnabled` 分支，
    保证 tdh/sx 红中响应回归零变化。
- `view.ts` `claimsForMe`（四川 play 分支）：
  - 当前 `countTiles(player.hand)`（默认 27）遇红中直接抛错；改为 `countTiles(player.hand, 34)` 并只遍历 `type < 27`
    的类型（或 `splitWildcards` 后统计天然牌），**不把红中枚举为暗杠候选**；
  - 碰后补杠分支只看已有 `peng` 副露（红中不在副露），天然安全；
  - 补测试：带红中/4 红中 play 视图构建不抛错、无红中杠候选、正常牌暗杠候选不变。
- `autoAction`（`actions.ts`）：
  - 出牌排序比较器：`(a.s===lack?0:1)-(b.s===lack?0:1) || (isRedDragon(a)?1:0)-(isRedDragon(b)?1:0) || a.r-b.r || a.s-b.s`，
    保证缺门数牌优先、红中排在所有数牌之后（不能只加 `a.s>2` 到末尾）；
  - 血流已胡者摸一打一分支保持「打刚摸的牌」，摸到红中合法；
  - 换/缺超时自动沿用 `autoExchangePick`/`autoLackSuit`（已忽略红中）。

### 4.5 胡牌分解（癞子核心，接口定型）

文件：`packages/shared/src/mahjong/hu.ts`。

数据形状（无红中/无癞子时不填可选字段，旧行为逐字不变）：

```ts
export interface Decomposition {
  sets: SetDesc[];          // 有效牌型（代位后的 start）
  pair: number;             // 有效牌型；七对为 -1
  sevenPairs: boolean;
  quadTypes: number[];      // 天然四张的牌型（不含红中、不含杠副露）
  /** 以下仅癞子路径填写 */
  wildcardsUsed?: number;
  effectiveHandTiles?: Tile[]; // 代位后的手牌牌（不含副露、不含红中本体）
  pairNaturalCount?: number;   // 将牌中天然牌张数（0..2）；七对为 0
  pairWildcards?: number;      // 将牌中红中张数（0..2）；七对为 0
}
```

接口定型（必填参数，编译期迫使全部调用方迁移，禁止默认参数漏改）：

```ts
export function huDecompositions(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  lackSuit: MahjongSuit,
  wildcard: Tile | null,
): Decomposition[];

export function canHuShape(
  hand: readonly Tile[],
  melds: readonly MahjongMeldView[],
  lackSuit: MahjongSuit,
  wildcard: Tile | null,
): boolean;
```

- 迁移全部调用方：`scoring.ts`、`claims.ts`、`ting.ts`、`hu.test.ts` 等；全部传 `wildcardTileOf(rules)` 或在无癞子测试传 `null`。
- `isSevenPairs` / `standardDecompositions` 保留为天然牌内部工具并加注释「仅供无癞子/内部使用」，不再作为对外带规则入口；
  `assertHuInput`（当前无调用方）同步补 `wildcard` 参数或注明仅用于天然牌校验。

算法：

1. 输入拆分：`splitWildcards(hand, wildcard)` 得天然牌 `natural` 与 `wildcardCount = w`（0..4）。
   - 若 `hand` 中天然牌含 `lackSuit` ⇒ 直接返回 `[]`；
   - 张数校验：`hand.length === (4 - melds.length) * 3 + 2`（含红中）；
   - `w === 0` ⇒ 走现有纯天然分解路径，输出与当前完全一致（零回归/快路径）。
2. 代位类型集合：`S = 27 种数牌中排除 lackSuit 的 18 种`（红中不能代缺门花色）。
3. 七对（仅 `melds.length === 0`）：
   - 天然计数 `counts[27]`（不含红中）；
   - 每个奇数次数的牌型需要 1 张红中补对子；剩余偶数张红中两两成对；
   - 剩余红中对可代任意 `S` 中牌型（**允许重复，不设每型 4 张上限**，见 D15）；枚举这些对子的有效牌型组合
     （至多 2 对，最多 `C(18+2-1,2)=171` 种），生成有效 7 对分解；奇数补齐的红中固定代同名牌型；
   - 输出 `effectiveHandTiles`（14 张有效牌）、`wildcardsUsed=w`、`pairWildcards=0`/`pairNaturalCount=0`；
     按规范 key 排序去重。
4. 标准型（`needSets = 4 - melds.length`）：
   - 枚举将牌：对每个 `p ∈ S`：
     - 天然 `counts[p]>=2` ⇒ 取 2 天然，`pairNaturalCount=2, pairWildcards=0`；
     - 天然 `counts[p]===1` ⇒ 取 1 天然 + 1 红中，`pairNaturalCount=1, pairWildcards=1`；
     - 天然 `counts[p]===0` ⇒ 取 2 红中，`pairNaturalCount=0, pairWildcards=2`；
   - 递归拆面子 `splitSetsWithWild(counts, wLeft, needSets)`：
     - 找第一个 `counts[t] > 0` 的天然牌型 `t`；
     - **刻子**：`n = min(counts[t],3)`，缺的 `3-n` 用红中补（需 `wLeft >= 3-n`）；
     - **顺子**：`t` 所在花色内所有包含 `t` 的合法顺子起始 `s`（`s∈[suitStart, suitStart+6]` 且
       `s <= t <= s+2`，覆盖 `t` 位于顺子首/中/尾，故癞子可补在 `t` 前面，如天然 2 + 2 红中可成 123 或 234）；
       对 `s..s+2` 每个位置优先取天然牌，缺位用红中补，红中不足跳过；
     - 若所有天然牌已用完：
       - `needSets===0` 且 `wLeft===0` ⇒ 合法完成；
       - 仍有 `wLeft` 张红中：需 `wLeft === needSets * 3`（因为全部红中必须用完），枚举 `S` 内所有刻子/顺子组合
         （至多 1 副 3 张）作为剩余面子；不设每型 4 张上限；
     - **记忆化语义**：状态键 `(countsKey, wLeft, needSets)` 缓存的是**全部合法后缀面子列表 `SetDesc[][]`**
       （不是布尔/单个最优），保证不丢失不同代位番型（清一色/带幺九/将对/金钩钓）；状态空间小（w≤4，天然牌≤14）。
   - 输出每个分解的 `sets`、`pair`、`effectiveHandTiles`（天然牌 + 红中代位牌，长度 14 - 3*melds）、
     `wildcardsUsed=w`、`pairNaturalCount`、`pairWildcards`。
5. 去重与确定性：
   - 去重键包含有效结构：`sevenPairs ? '7:' + effectiveCountsKey : 's:' + pair + ':' + setsKey`，并带
     `effectiveHandTiles` 规范排序键（避免七对因 `sets=[]/pair=-1` 误去重不同花色/幺九代位）；
   - 输出顺序按规范 key 字典序排序（稳定且可断言）；
   - 计分并列 tie-break 见 §4.6。
6. 暴力对拍：
   - oracle 枚举红中代位为 `S` 中数牌的所有组合（允许重复、**不做每型 4 张上限**），把代位结果代入无癞子
     分解器，与癞子分解器的合法性集合/最优番对拍；
   - 覆盖 `w=0..4` 全部取值、副露 0..4 副、缺门/多缺边界；固定种子/穷举小牌例；放在测试中独立 oracle 实现。

### 4.6 番型与计分（features/scoring）

文件：`features.ts`、`scoring.ts`。

- `deriveFeatures(hand, melds, decomp, winningTile, context, rootIncludesKong)`：
  - **逐行替换清单**（不能直接沿用旧 `allTiles`/`counts` 逻辑）：
    1. `const effectiveHand = decomp.effectiveHandTiles ?? hand;`
    2. `fullFlush`/`all258`/`hasTerminalTile` 用 `effectiveHand + 副露牌` 计算；
    3. `terminals`：标准型维持 `setContainsTerminal`/`meldContainsTerminal`/`isTerminalRank(pair)`（`sets/pair` 已是有效牌型）；
       七对改为 `effectiveHand.every(t => t.r===1||t.r===9)`（原实现用原始 `hand`，红中 `r=1` 会误判）；
    4. `rootCount`：只统计**天然手牌**（`splitWildcards` 或过滤红中）中计数 ===4 的牌型 +
       （`rootIncludesKong` 时的杠副露数）；**红中不计根/不计杠**；癞子补成的四张不算根；
    5. 七对 + `rootCount>=1` 组合龙七对/清龙七对/双龙/三龙因 `rootCount` 只认天然四张，3 天然+1 癞子不升级；
    6. `goldenWait`（按每个分解独立判定）：
       - 胡牌张为数牌 W：`allPungs && decomp.pair === tileType(W) && (decomp.pairNaturalCount ?? 0) >= 1`；
       - 胡牌张为红中：`allPungs && (decomp.pairWildcards ?? 0) >= 1`；
       - 不依赖 `context.selfDraw`（保证真实自摸、听牌、查叫同一口径；听牌/查叫对红中候选为假想胡）；
       - 无红中时 `pairNaturalCount` 未填，此时沿用 `allPungs && decomp.pair === tileType(winningTile)` 保持旧行为。
  - 其余 `winningTile`/`context` 字段不变。
- `scoreBestHand` / 新增 `scoreDecomps`：
  - `scoreDecomps(decomps, { hand, melds, winningTile, context, rules, lackSuit })` 对已算出的分解逐个
    `deriveFeatures` + `scoreFeatures`，避免 `tingTiles` 重复分解；
  - tie-break：`fan` 最大 → `multiplier` 最大 → `items.join('|')` 字典序 → 有效牌规范键字典序
    （`sevenPairs` 有效计数、`pair`、排序后 `sets`）；固定牌例断言选中的代表（不能只测同输入稳定性）；
  - `scoreBestHand` = `huDecompositions(..., wildcardTileOf(rules))` + `scoreDecomps` 包装；
  - `sbr`（additive）路径同样按特征计算，不额外定义红中专属番；文档/后台/摘要注明「SBR + 红中为通用引擎结果，非官方竞赛口径」。
- 红中参与的 `scoringPolicy='additive'` 与 `named` 都补测试（含 `fanTable` 空表/`minFanToHu`/封顶行为）。

### 4.7 听牌、结算、机器人与观察

- `ting.ts`：
  - 不再对整手牌直接 `countTiles(hand)`（默认 27 会因红中越界）；用 `splitWildcards` 得天然牌与红中数；
  - 候选胡张枚举 27 种非缺门数牌（天然同型 4 张跳过），并在 `hongzhongEnabled` 且手中红中数 <4 时追加候选红中；
  - 每个候选：先算一次 `huDecompositions(candidate, melds, lackSuit, wildcard)`；为空跳过；再用 `scoreDecomps`
    算最大番（**一次枚举，不重复分解**）；`maxFan` 复用同一结果；
  - `TingResult.tiles` 可包含红中；`isTing` 继承；`tingResult` 对候选循环复用分解/分数，不重复 `huDecompositions`。
  - 性能预算见 §4.9。
- `settle.ts`：
  - 结算结果增加 `...(session.rules.hongzhongEnabled ? { hongzhongEnabled: true } : {})`（`xzdd`/`xlch`）；
    tdh/sx 结算构造器保持原形状（不输出该字段或恒 false 省略）；
  - 花猪用 `presentSuits`（已忽略红中）与 `hasLackTiles`；查大叫用 `tingResult`；退税/杠分不变；
  - 血流已胡者摸红中弃牌不产生杠上炮/转移事件。
- `claims.ts`：
  - `checkHu` 用癞子版分解与计分；`selfDraw` 红中合法，非自摸红中返回 false（四川+红中，见 §4.4）；
  - `isForcedHu`、最后四张、过水自动继承；红中弃牌不写 `passedHu`、不进入 claim 候选；
  - tdh/sx 分支（函数开头的 variant 分派）完全不动，回归测试覆盖 tdh/sx 红中碰/杠/胡。
- `actions.ts`：`selfDrawHu` 可自摸红中（`lastDraw.tile` 为红中，`checkHu` 支持）；`discard`/`gang` 红中限制见 §4.4；
  `timeoutMahjong`/`autoAction` 见 §4.4。
- `game-service/src/games/mahjong/view.ts`：
  - `claimsForMe` 修复（见 §4.4），避免 `buildMahjongView` 因红中抛错/红中杠死按钮；
  - `tingTiles/maxFanForMe` 自动带癞子结果；`revealedHands` 排序 `sortTiles` 红中末尾；视图校验放行红中（见 §4.1）。
- 客户端：
  - `MahjongTile.vue` 已支持 `s=4` 素材与 `tileLabel`（「中」）；`my/top/left/right/jian-1.png` 已核对存在；
  - `MahjongBoard.vue`：
    - 换三张阶段禁选红中；`exchangeReady` 要求 3 张均 `s<=2`；
    - 出牌阶段无缺门牌时允许选红中打出（`mustDiscardSuit` 门控保持；确认现有 `lackBlockedHint` 覆盖红中）；
    - `counts[t.s]++` 处（约 1118 行）加 `if (t.s > 2) continue`，避免 `counts[4]=NaN`；
  - 规则弹层/摘要由 protocol `rule-summary.ts` 输出（动态 108/112 张 + 带红中行/标签）；
  - `useClientConfig.ts` `isMahjongRulesView` 保持兼容旧服务端（不新增必需校验；业务按 `=== true` 读取）。
- 客户端版本门禁见 §4.10。

### 4.8 后台、文档与一致性

- `admin/app.js`：
  - `MAHJONG_RULES_FORM` 的 `flow` 分组在 `exchangeThreeEnabled` 后新增：
    `{ path: 'hongzhongEnabled', label: '带红中（万能癞子）', type: 'bool', note: '开 = 牌堆加入 4 张红中（112 张），红中可代替任意非缺门数牌；红中可打出但不可被碰/杠/胡。' }`；
  - `TDH_RULES_FORM.legacyTop` 增加 `'hongzhongEnabled'`（`DEFAULT_TUIDAOHU_RULES` 携带该遗留字段，表单门禁核对）。
- `scripts/admin-mahjong-rules-form-probe.mjs`：
  - `RULES`/`SBR_RULES` 夹具补 `hongzhongEnabled: false`；
  - `.mj-field` 计数 20→21；补切换 `hongzhongEnabled` 保存 body 断言、缺字段场景断言；
  - 验证清单加入 `pnpm run verify:admin-mahjong-rules` 与 `verify:admin-tdh-rules`。
- `packages/protocol/src/mahjong/admin-rules-form.gate.test.ts` 自动覆盖新增字段；确认 groups 仍为 8。
- `docs/games/mahjong.md` 更新（含 doc-sync 锚点）：
  - §1 用牌补充开启红中时 112 张（108 数牌 + 4 红中），4 人；
  - §2 时序补充红中与换三张/定缺关系（红中不参与换三张/定缺；牌墙 60）；
  - §3 补充「红中可打出，但带红中时红中弃牌不打开响应窗口/不可被碰杠胡」；
  - §4.1 番型补充癞子口径：有效牌取番最大、清一色/带幺九/将对/七对按有效牌、根/龙七对等只认天然四张、
    金钩钓判定、允许有效牌型 >4 张、SBR+红中非官方口径；
  - §8 规则字段表增加 `hongzhongEnabled` 行（chengdu/sbr 默认 `false`）与后台说明；
  - §8/§9 写明与 `exchangeThreeEnabled` 正交、4 种组合；`doc-sync.test.ts` 增加具体锚点断言
    （「112 张」「红中不计根」「天然四张」等）。
- 协议/配置/一致性闸：
  - 配置键数仍为 148（`rules` 单键）；
  - `tools/conformance/src/slices/slice-39-mahjong-parallel-config.ts` 中对 `mahjongRules` 键形状/规则视图断言同步；
  - 新增 conformance slice（如 `slice-42-mahjong-hz-combo.ts`）：通过 admin 配置开/关 `hongzhongEnabled` 与
    `exchangeThreeEnabled`，覆盖 xzdd/xlch 组合、112/60、换三张、红中结算/记录写入查询，并在 `finally` 还原配置，
    避免污染既有 slice-36/38 的 56/27 硬编码断言。

### 4.9 性能预算与基准

- 消除重复计算：`tingTiles` 每候选只分解一次并复用 `scoreDecomps`；`tingResult` 复用 `tingTiles` 的分解结果；
  `view.ts` 中多座位构建视图的 `isTing`/`tingResult` 允许按 `session.version` 缓存（同版本不重复算），至少在
  实现计划中列为任务。
- 基准用例（测试/基准脚本）：含 4 红中的最坏手牌 + 4 副露/0 副露两种，`tingResult` 单次耗时目标 ≤ 20ms（本机基线），
  且相对无红中同形状手牌不超过 10×；若超出则在计划中调整剪枝/缓存。CI 用宽松上界或记录基准，不做易抖动的严格毫秒断言。

### 4.10 发布顺序、旧客户端门禁与回滚

1. **服务端发布顺序**：先发 `game-service`（新解析器能解析旧规则缺键，也能解析新键）→ `room-service` →
   `user-service`（新记录宽度校验）→ `api-gateway`/`config-service` → `admin`。
   - 在全部服务升级前，后台不得保存/发布带 `hongzhongEnabled` 的规则；新 `room-service` 不得向旧 `game-service`
     发送归一化后的新规则对象（旧严格解析器会因未知键失败，即使值为 `false`）。
2. **客户端门禁**：旧客户端内置旧 protocol 校验器，会在处理 xzdd/xlch 视图/结算的红中牌（`s=4`）时拒收；
   旧 api-gateway 的 `validateOutbound` 同样会拦截。因此必须在客户端最低版本/强制更新机制生效后，才允许后台把
   `hongzhongEnabled` 置 `true`；未达最低版本的客户端不得进入/创建带红中房（由现有版本门禁/开关控制，具体接入点
   在实现计划中核对）。`hongzhongEnabled=false` 的局对旧客户端保持现状。
3. **回滚**：先将配置 `hongzhongEnabled` 置 `false` 并确认存量红中局按快照打完/结束；保留 `game-service` 新解析器，
   依次回滚 admin/config/room/user 等；不得让旧解析器读取含新键的已保存配置，回滚前需确认配置 JSON 已恢复旧形态或
   兼容层仍在。

## 5. 测试判据（TDD）

### 5.1 协议 / 配置

- `parseMahjongRules({})` / 缺键快照：`hongzhongEnabled === false`；显式 `true/false` 接受；非 boolean 拒绝（`ProtocolError`）。
- `DEFAULT_CHENGDU_RULES` / `DEFAULT_SBR_RULES` / `DEFAULT_TUIDAOHU_RULES` / `DEFAULT_SHANXI_RULES` 的 `hongzhongEnabled === false`；
  tdh/shanxi 严格分支不接受顶层该键（既有回退）。
- `mahjongRulesClientView` 输出 `hongzhongEnabled`；`MAHJONG_RULES_CLIENT_KEYS` 含该键；`client-view.test.ts` 精确键集合同步。
- `buildMahjongRuleSummary`：开启态含「112 张」「带红中：开（万能癞子）」，且不出现矛盾的「108 张」；关闭态含
  「108 张」「带红中：关」；`buildMahjongRuleSummaryCompact` 关闭时与原快照一致、开启时含「带红中」。
- 后台 `MAHJONG_RULES_FORM` 门禁通过（fields 集合 = 协议默认键、bool 集合一致）；TDH legacyTop 门禁通过；
  `pnpm run verify:admin-mahjong-rules` 与 `verify:admin-tdh-rules` 通过。

### 5.2 牌堆 / 组合矩阵（核心）

- 4 种组合的建局矩阵（`exchangeThreeEnabled` × `hongzhongEnabled`，`xzdd`/`xlch` 各跑）：
  - 初始状态：换三张开 ⇒ `exchange`，关 ⇒ `lack`；
  - 牌堆长度 112/108；发牌后牌墙 60/56；四家各 13 张含红中时张数守恒；
  - 换三张完成/超时后仍 13 张；定缺后可进入 play。
- 换三张：`validateExchangePick` 拒绝含红中的 3 张；`autoExchangePick` 永远返回 3 张同花色数牌，含 4 张红中的手牌
  （含 9 数牌分布 3/3/3、9/0/0 等精确用例）也能自动换；`exchangeResult.picks` 不含红中、交换后各手红中仍归原主。
- 定缺：`presentSuits` 忽略红中；仅一门数牌 + 红中时 `validateLackSuit` 只能选另两门；`autoLackSuit` 不把红中算花色；
  花猪判定不因红中误触发（构造 3 花色数牌 + 红中/含缺门等牌例）。
- `buildMahjongRecord`：`hongzhongEnabled=true` 的 `hand`/`finalHand` 34 位（含 index 31），`false` 仍 27 位；
  `decodeMahjongHand(encode, n, 34)` 往返一致；`user-service` 接受 27/34 对应记录、拒绝错误宽度；tdh/sx 不受影响。

### 5.3 癞子胡牌与计分

- 无红中回归：现有 `hu.test.ts`、`scoring` 相关用例全部逐字保持通过；所有旧调用方显式传 `null` 后零行为变化。
- 标准型：`w=1/2/3/4` 的顺子补位（含天然 `2` + 2 红中组成 `1-2-3` 与 `2-3-4` 两种分解、天然 `8`/`1` 边界）、
  刻子、将牌（1 天然 + 1 红中 / 2 红中）、全部红中剩余组成面子、副露占位后的 hand 张数。
- 有效牌 >4 张（D15）：4 天然 5 万 + 1 红中组成 将 55 + 刻子 555 合法；七对中超过 4 张有效同型可成立；
  oracle 对同样牌例给出一致结果。
- 七对：`w=1` 补单张、`w=2` 补单张 + 红中对、`w=4` 等；不同代位产生不同番型（清一色/带幺九）时取最大番。
- 限制：天然缺门牌存在时即使红中能补也不可胡；红中不能代缺门花色（构造仅缺门代位才能成型 → 不胡）。
- 番型特征：
  - 清一色/带幺九/将对/全 258 按有效代位牌判定；
  - 根：天然 4 张计根；3 天然 + 1 红中不计根；龙七对/清龙七对仅天然四张触发；**4 张红中不计根、不计杠**；
  - 金钩钓（D12）：全刻子 + 天然胡牌张在将牌（含 1 天然 + 1 红中将）成立；胡牌张在刻子而红中作将不成立；
    自摸/听牌/查叫假想红中作将成立；无红中旧口径回归；
  - 多分解/多代位取最大番；构造「番/倍率/items 完全相同但有效牌结构不同」的固定牌例，断言选中分解的
    `effectiveHandTiles/sets/pair`（tie-break 假绿防护）；断言 `huDecompositions` 输出稳定排序。
- 暴力对拍：`w=0..4` × 副露 0..4 × 缺门边界，独立 oracle（允许重复代位、不设 4 张上限）对拍合法性集合与最优番；
  覆盖全红中剩余、七对红中对枚举（含重复型组合）。
- 听牌/结算：带红中手牌 `tingTiles` 正确、包含红中候选（手牌红中<4）、不包含缺门牌；构造「只胡红中」牌例；
  `tingResult.maxFan` 与 `scoreBestHand` 在相同 `EMPTY_HU_CONTEXT` 下一致（注意与 selfDraw 上下文区别）；
  查大叫/花猪/荒庄退税在癞子局正确；`minFanToHu`/SBR additive/封顶在红中组合下断言。
- 血流交互：已胡者摸到红中，`autoAction` 与手动 `discard` 均可打出红中并直接进入下家摸牌；无 claim 窗口/无死锁；
  `timeoutMahjong` 不卡住；红中弃牌不触发 `gangShoot`/杠上炮/过水。
- 红中响应/副露（仅四川+红中）：打出红中时 `claimCandidates=[]`、`checkHu(...false)` 返回 false；
  `canPeng/canGangFromDiscard/canMeldedGang` 对红中弃牌返回 false、不把红中当任意牌；`concealedGang`/`addedGang`
  红中被拒；**tdh/sx 红中作为普通箭牌可碰/杠/胡的回归测试**；`view.claimsForMe` 带红中/4 红中不抛错且无红中杠候选。
- 托管/机器人：`autoAction` 在有多张数牌时不主动打红中（含 `r=1` 红中不能排在数牌 2 之前）；有缺门牌时仍打缺门数牌；
  超时换/缺正常；`passedHu` 在过水后同张/加番与旧口径一致（红中弃牌不写记录）。

### 5.4 视图 / 校验 / 记录 / 客户端

- 协议校验：xzdd/xlch + `hongzhongEnabled=true` 视图含红中通过；`false` 时含红中被拒；两种都拒绝风牌/发财/白板；
  结算 `hongzhongEnabled:true` 时亮牌红中通过、无该字段时红中被拒；`exchange` 动作含红中仍被拒；
  动作层非法牌（如四川风牌）由引擎拒绝的测试；`revealedHands`/`huTile` 覆盖。
- user-service：xzdd/xlch 且 `result.hongzhongEnabled===true` 接受 34 位，否则 27 位；错误宽度拒绝；旧请求无字段按 27 位；
  tdh/sx 仍 34 位；`RecordWriteRequest`/`MahjongRecordEnvelope` 注释与字段同步；room-service 记录组装透传 `result`。
- 客户端：规则弹层显示「带红中」口径与 112 张；换三张阶段点击红中不选中、3 张红中 `exchangeReady=false`；
  手牌/弃牌/亮牌显示红中牌面（`jian-1.png`/「中」）；不含红中的旧视图渲染零变化；`counts[t.s]` 不产生 NaN；
  xlch 已胡者摸红中可点出/自动打出。
- `doc-sync.test.ts` 锚定新文档口径（112/60、红中不可响应、根/龙七对只认天然四张等）；`verify:admin` 全通过。

### 5.5 回归与验证命令

- `pnpm -C packages/protocol test`
- `pnpm -C packages/shared test`
- `pnpm -C packages/config-service test`
- `pnpm -C packages/game-service test`
- `pnpm -C packages/room-service test`
- `pnpm -C packages/user-service test`
- `pnpm -C apps/client test`、`pnpm -C apps/client run lint`
- `pnpm verify:admin`、`pnpm run verify:admin-mahjong-rules`、`pnpm run verify:admin-tdh-rules`
- `pnpm test`、`pnpm lint`
- conformance：新增 combo slice（合 master/权威轮真栈；dev 可按现有工具运行）。

## 6. 错误处理与边界

| 场景 | 处理 |
|---|---|
| `hongzhongEnabled=false`（默认/旧配置） | 所有新旧代码走原路径，不读取癞子分支；牌堆 108/编码 27 位/规则摘要旧文案零变化 |
| 红中参与换三张 | 服务端 `validateExchangePick` 拒绝；客户端禁选；超时自动选牌天然排除 |
| 手里有缺门牌时试图打红中 | `canDiscard` 拒绝（仍必须先打缺门牌）；客户端缺门门控保持 |
| 打出红中 | 不生成 claim 窗口；直接下家摸牌；不记录过水/不移交杠分；弃牌区保留 |
| 碰/杠红中或用红中补碰/杠 | 四川+红中路径的 `checkHu`/`claimsForMe`/`canPeng`/`canGang*`/动作入口拒绝（`ProtocolError`）；tdh/sx 不受影响 |
| 血流已胡者摸红中 | 允许打出刚摸红中（D7），不会死锁 |
| 红中自摸/听红中 | 允许自摸胡；`tingTiles` 在红中<4 时包含红中；金钩钓按 D12 判定（与 selfDraw 无关） |
| 红中数量 0–4 全耗尽 | 分解器有足够剪枝；全部红中可组面子/对子；无红中走原路径 |
| 有效牌同型 >4 张 | 允许（D15）；根/四张只认天然四张；oracle 同步 |
| 花猪误判 | `presentSuits` 忽略红中，只有 3 花色数牌参与 |
| 记录/回放 | 按 `result.hongzhongEnabled` 选 27/34 位写入校验；旧记录/旧请求不变；记录视图当前不解码，未来解码需带位宽 |
| SBR 预设 + 红中 | 允许规则位，按通用引擎/计分执行；非官方竞赛口径，文档/摘要/后台注明 |
| 旧客户端/旧网关 | 旧校验器拒绝四川局红中牌；发布门禁要求客户端最低版本/强制更新后才可开启；开启前旧客户端打 `false` 局不受影响 |
| 滚动部署窗口 | 按 §4.10 顺序发服务；旧 `game-service` 不接收含新键规则；后台全部服务升级前不得保存新键 |
| 旧数据/旧配置 | `parseMahjongRules` 按 preset 补 `hongzhongEnabled:false`；旧结算/旧记录无新字段默认旧行为 |

## 7. 风险

1. **癞子分解正确性/性能**：递归与七对代位枚举易漏解/重复；需暴力对拍 + 稳定排序 + 性能基准；`scoreDecomps`
   消除重复分解，必要时按版本缓存 `tingResult`。
2. **番型口径细节**：根/龙七对/金钩钓/有效牌 >4 张按 D11/D12/D15 默认；若产品另有口径只改 `features.ts` 与测试，
   不动分解器；需在文档写死并 doc-sync 锚定。
3. **隐藏的 27 牌假设**：`countTiles`（含 `view.ts claimsForMe`）、`suitCounts`、`presentSuits`、`allTiles`、
   校验器、record 编码、客户端计数、admin 探针均按旧假设；用 4 组合矩阵 + 视图测试 + 真栈 conformance 覆盖。
4. **血流摸一打一与红中**：D7 允许打出红中是关键解；若改成「红中不可打出」，必须为已胡者摸红中另定处理，否则死锁。
5. **跨服务记录契约**：`MahjongSettlementResult.hongzhongEnabled` 需贯穿 settle → view/ws → user-service 校验与测试；
   漏传会导致记录写入失败。
6. **发布/旧客户端**：旧严格解析器与旧入站校验器对新增字段/红中牌不兼容；必须按 §4.10 分阶段发布并设置客户端最低版本/
   强制更新门禁；回滚前先关开关并确认存量局/配置形态。
7. **配置/后台门禁**：`MAHJONG_RULES_FORM`、TDH legacyTop、admin 探针、client view 守卫与 conformance 规则形状断言
   联动，需同步更新并跑 `verify:admin-mahjong-rules`/全量测试。
8. **红中弃牌信息面**：允许打出红中会在弃牌区公开红中，可能影响对手策略/信息；符合 D7 简化决策，如有疑虑可改
   「红中不可打出 + 血流摸红中例外」（需另立设计）。

## 8. 涉及文件（预估）

- 协议：`packages/protocol/src/mahjong/rules.ts`、`client-view.ts`、`rule-summary.ts`、`tile.ts`、`types.ts`、`validate.ts`、`rpc.ts`、相关测试；`packages/protocol/src/settlement.ts`（如需 guard 字段）。
- 规则引擎：`packages/shared/src/mahjong/deck.ts`、`exchange.ts`、`lack.ts`、`hu.ts`、`features.ts`、`scoring.ts`、`ting.ts`、`claims.ts`、`actions.ts`、`session.ts`、`settle.ts`、新增 `wildcard.ts`、`doc-sync.test.ts` 及对应测试。
- 服务端：`packages/game-service/src/games/mahjong/record.ts`、`view.ts` 及测试；`packages/room-service/src/gateway/ws.gateway.ts` 及相关测试；`packages/user-service/src/rpc/record.rpc.controller.ts` 及测试（宽度校验/23 位旧兼容）；`packages/config-service`/`api-gateway` 相关测试。
- 后台/脚本：`admin/app.js`、`scripts/admin-mahjong-rules-form-probe.mjs`；表单门禁测试沿用协议侧。
- 客户端：`apps/client/src/components/table/mahjong/MahjongBoard.vue`（换三张禁选红中/`counts` 防护/展示）、`useClientConfig.ts`（兼容确认）、相关测试；`MahjongTile.vue` 无需改素材。
- 文档：`docs/games/mahjong.md`、本 spec。
- 一致性：`tools/conformance/src/slices/slice-39-mahjong-parallel-config.ts` 按需同步；新增组合矩阵 slice（如 `slice-42-mahjong-hz-combo.ts`）。

## 9. 审查记录

### 9.1 设计对抗审查（独立 reviewer，2026-12-19）

审查结论：初版不可进入实现计划；以下阻断/高优先级项均已在本 v2 修订中处置：

| 级别 | 编号 | 发现 | 处置 |
|---|---|---|---|
| 阻断 | B1 | user-service 按 variant 固定 27/34 位拒收带红中记录；结算/写请求无宽度依据；历史视图未存规则 | D16/§4.1/§4.7：`MahjongSettlementResult.hongzhongEnabled` 透传，user-service 按 `variant tdh/sx || result.hongzhongEnabled===true` 选 34；补 user-service/room-service 测试与文件清单 |
| 阻断 | B2 | `view.ts claimsForMe` `countTiles(hand)` 遇红中抛错；简单改 34 会生成红中暗杠死按钮 | §4.4/§4.7：显式按 34 统计但只遍历 0..26/排除红中，补视图测试 |
| 阻断 | B3 | 视图/结算校验无规则来源；动作校验现状已允许 34 牌与 spec 描述相反 | D14/§4.1：视图按 `mahjongRules.hongzhongEnabled`、结算按新增字段、动作由引擎拒绝非法牌；补正反测试 |
| 阻断 | B4 | shared `meld.ts`/`claims.ts` 被 tdh/sx 共用，全局拒绝红中会破坏推倒胡/山西；`canPeng`/`canGangFromDiscard` 对红中弃牌返回 true | D8/§4.4：仅四川+红中分支规则感知，不改 `meld.ts` 全局语义；`checkHu`/候选/`canPeng` 等显式门控；补 tdh/sx 回归与四川红中弃牌测试 |
| 阻断 | B5 | 滚动部署：旧严格解析器拒绝新规则键（即使 false），旧客户端/旧网关校验器拒绝四川红中牌 | D18/§4.10：发布顺序、客户端最低版本门禁、开启前禁止保存/开启；风险更新 |
| 阻断 | B6 | `huDecompositions` 接口/记忆化语义未定型；有效牌 >4 张未定义；旧导出易漏改 | D10/D15/§4.5：必填 `wildcard` 参数、`canHuShape` 同步、迁移所有调用方；记忆化返回全部后缀分解；明确允许 >4 张并同步 oracle |
| 阻断 | B7 | CI 必跑 `scripts/admin-mahjong-rules-form-probe.mjs` 硬编码 20 字段/夹具，新增字段必红 | D17/§4.8/§5：更新探针夹具、字段计数、切换保存断言与验证命令 |
| 高 | H1 | 规则摘要/文档开启红中仍写「108 张」，与 112 矛盾 | §4.1/§4.8：摘要基本段动态化 112 张/4 红中；文档同步并 doc-sync 锚定 |
| 高 | H2 | 金钩钓/听牌上下文（selfDraw）定义歧义；`features.ts` 红中计数/根风险 | D12/§4.6：按分解 `pairNaturalCount/pairWildcards` 判定、不门控 selfDraw；逐行列出 features 替换点；4 红中不计根直接断言 |
| 高 | H3 | `autoAction` 排序仅加 `a.s>2` 不够；客户端 `counts[t.s]` 产生 NaN | §4.4/§4.7：比较器改为缺门→数牌优先于红中→r→s；客户端加 `s>2` 跳过 |
| 高 | H4 | 测试判据假绿/缺组合；缺 SBR/最后四张/抢杠/过水/花猪/查叫/杠上炮/视图/client 用例与 conformance | §5：补固定 tie-break 代表断言、w=0..4×副露覆盖、完整交互用例、客户端/视图测试、新增 conformance slice 与全服务验证命令 |
| 高 | H5 | 性能无预算、`tingTiles`/`tingResult` 重复分解 | §4.9：`scoreDecomps` 复用、按版本缓存任务、最坏牌例基准与上限目标 |
| 高 | H6 | 缺方案对比；核心接口/模块名未定型；doc-sync 锚点不足 | §3.1/§3.2 补方案对比；§4.2/§4.5 定型 `wildcard.ts` 与必填参数；§4.8 具体文档锚点 |
| 低 | L1 | `autoExchangePick` 注释「≥5」不准确；多处 27 位注释；`isSevenPairs`/`standardDecompositions` 旧导出说明；tdh legacyTop 验证；SBR+红中描述；无红中旧测试夹具同步 | 已分别纳入 D6/§4.3/§4.5/§4.8/§5.5/§7 |

### 9.2 Builder check（独立子代理，2026-12-19）

提出的两个未决问题已转为决策：

1. **癞子代位后同牌型有效张数是否允许超过 4 张** → D15：**允许**（红中是独立牌种；根/四张只认天然四张；oracle 同步不设上限）。
2. **金钩钓在癞子下的判定（含听牌/查叫的 `selfDraw` 口径）** → D12：按每个分解的 `pairNaturalCount/pairWildcards` 判定，
   不门控 `selfDraw`，保证真实自摸与听牌/查叫 maxFan 同口径。

### 9.3 待用户确认

- D7（红中可打出但不可被响应）、D11（根/龙七对只认天然四张）、D12（金钩钓判定）、D15（允许有效牌 >4 张）为本设计的产品口径默认；
  如无异议，批准本 spec 后进入实现计划。
