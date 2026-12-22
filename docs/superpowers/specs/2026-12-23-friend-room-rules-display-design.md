# 好友房规则展示对齐（仅展示层）

- 日期：2026-12-23
- 状态：已实现（设计/计划对抗审查、独立代码审查与全量验证已处置；见文末）
- 基线：`dev` @ `8e9d15d`（工作区既有 `M AGENTS.md` 不触碰；另不触碰任何
  `docs/*test-server-deploy-cleanup*`、`scripts/deploy/*cleanup*` 等非本片文件）
- 关联：`docs/superpowers/specs/2026-12-22-friend-room-custom-rules-design.md`（D18 已知边界）、
  `docs/superpowers/specs/2026-12-22-friend-room-ddz-hand-rules-design.md`、
  `docs/superpowers/plans/deviation-ledger.md`

## 1. 背景与问题

上一片（2026-12-22）及斗地主牌型规则片已经把「好友房自定义规则」的服务端快照链路打通：

- 房间：`RoomInfo` 条件输出 `sxRules` / `pdkRules` / `mahjongRules` / `ddzRules` / `ddzHandRules`。
- 对局：`PdkPlayerView.pdkRules`、`MahjongPlayerView.mahjongRules` 必带本局快照；
  `PlayerView` / `Ddz2PlayerView` 在房间带快照时输出 `ddzRules` / `ddzHandRules`。
- 全局默认：`/api/config` 下发麻将各变体规则视图、`games.paodekuai.pdkRules`、
  `games.doudizhu.ddzRules` / `ddzHandRules`。

但展示层仍存在三类未对齐：

1. **`GameRuleDialog`**：大厅/玩法页共用弹层只展示全局/静态规则；好友房创建时改过的
   跑得快、麻将（含推倒胡/成都四变体/红中/山西）、斗地主计分与牌型规则在规则介绍处看不到。
2. **斗地主牌桌/结算**：`DdzBoard` 与 `Settlement.vue` 仍只按标准语义展示「春天」等事实字段；
   `view.ddzRules` 关闭炸弹/春天翻倍或设置封顶时，界面没有「炸弹不翻倍 / 春天不翻倍 /
   封顶 N 倍」等说明。二人斗地主（`ddz2`）与三人共用规则快照，同样适用。
3. **跑得快/其他入口核对**：`MahjongBoard` 已按 `view.mahjongRules` 展示规则摘要与弹层；
   跑得快没有牌桌内规则入口；好友房列表只显示山西规则摘要。

本片只对齐**展示层**，不改结算、规则引擎、服务端协议或任何已有出牌提示/本地合法性逻辑。

### 不做（YAGNI）

- 不改 `packages/protocol` / 服务端 / robot / config / admin / conformance 线上字段与行为。
- 不新增房间/对局/配置字段；不改变 `rules` 禁出站键纪律。
- 不在客户端计算分数、倍数、胜负、牌型合法性；不复制规则判定。
- 不修改 `Settlement.vue` 的既有数字渲染语义（仍逐字渲染服务端 `settlement`）。
- 不修改 `MahjongBoard` 既有规则摘要/弹层（已使用 `view.mahjongRules`）。
- 不改 `PdkSettlement.vue` / `MahjongSettlement.vue` 的数值展示；跑得快规则介绍通过
  `GameRuleDialog` 对齐。
- 不新增游戏规则常量；展示文案只插值服务端快照字段，斗地主默认值比较只用 protocol 导出的
  `DEFAULT_DDZ_RULES` / `DEFAULT_DDZ_HAND_RULES` / `DEFAULT_PDK_RULES`。
- 不修改大厅/玩法页既有全局规则请求门控（点规则仍只对麻将触发一次 `/config` 刷新）。
- 不改 `Settlement.vue` 已有稳定 class 名；新增锚点另起名。
- 不做真实浏览器 e2e（纯客户端展示片，以组件/页面测试、文档测试与 `vue-tsc` 验证；如需可另补）。

## 2. 展示入口盘点与数据流

| 入口 | 当前数据来源 | 能否拿到房间/本局快照 | 本片结论 |
|---|---|---|---|
| 大厅玩法卡 info → `GameRuleDialog`（lobby） | 麻将全局 `store.mahjongRulesByVariant` + 大厅换三张选项；ddz/pdk 静态 `description` | 无房间/对局上下文 | 保留全局：麻将沿用现有逻辑；ddz/pdk 若 `/api/config` 提供（形状合法的）默认快照且非默认则按全局配置展示，否则回落静态文案 |
| 玩法页顶部「规则」→ `GameRuleDialog`（game） | 同上（按当前选中模式） | 无房间/对局上下文 | 同上，保留全局 |
| 好友房列表项（game.vue `rooms`） | `GET /api/rooms` 返回 `RoomInfo`，含各玩法快照字段 | ✅ `room.pdkRules` / `room.mahjongRules` / `room.sxRules` / `room.ddzRules` / `room.ddzHandRules` | 每项新增「规则」按钮，打开 `GameRuleDialog` 传 `room`；`@click.stop` 不触发进房、不发请求 |
| 建房后（`createAndJoin` → `res.data`） | `POST /api/rooms` 回包 `RoomInfo` 快照；随后 `join()` 的 REST 占座回包 `RoomInfo` | ✅ 回包含快照 | 无独立等待页；`join()` 成功占座后把 `seated.data` 经形状守卫存入 store `roomSnapshot`，供进桌等待发牌期间规则弹层使用；`view` 到达后只以 `view` 为准 |
| 牌桌内（table.vue） | `store.view`（`GameView`）携带本局快照；等待发牌时 `view === null` | ✅ 有 view 时取 view；等待时取 `store.roomSnapshot` | 牌桌「更多」弹层新增「规则」入口，打开 `GameRuleDialog`：`view` 存在只传 `view`；`view === null` 才传 `roomSnapshot` |
| 麻将牌桌内 `MahjongBoard` | `props.view.mahjongRules` + `variant` | ✅ 已有 | 不改（已对齐，继续走 protocol `buildMahjongRuleSummary*`） |
| `DdzBoard` HUD | `props.view.ddzRules` / `ddzHandRules` | ✅ 有则用；旧视图无则无说明 | HUD 下新增规则提示行：仅展示非默认偏差（炸弹不翻倍/春天不翻倍/封顶 N 倍/牌型偏差），无快照或全默认不显示 |
| `Settlement.vue`（斗地主，含 `ddz2`） | `table.vue` 从 `ddzView` 取 `ddzRules` / `ddzHandRules` 传入 | ✅ 有则展示；无则不变 | 公式行下新增「本局规则」说明行，只列非默认偏差；仍不本地算分 |
| 跑得快结算 `PdkSettlement` | 只渲染服务端结算事实字段 | 可经父级拿 `view.pdkRules`，但本片不改其数值/文案结构 | 不在本片范围；规则说明由牌桌「规则」弹层承担 |

**严格来源优先级（修复阻断-1）**：

- **只要 `props.view` 存在**，玩法/变体与规则快照**只从 `view` 读取**；若视图没有有效快照字段，
  直接回落全局配置/静态文案，**绝不读取 `props.room`**（滚动升级时旧 game-service 可能未应用
  房间快照；把房间规则当成“本局生效规则”展示会误导）。`room` 只在 `props.view` 为空时参与解析。
- `room` 存在但无快照字段（旧房）时，回落全局配置/静态文案；麻将旧房若带合法 `profileId`
  按 profile 的 `exchangeThree` 覆盖全局视图（仅此场景，详见 D4）。
- 都无（大厅/玩法页顶部）时使用全局配置；无全局配置则静态文案。

**旧房/旧客户端兼容**：`RoomInfo`/视图缺快照字段（旧房、匹配房、旧服务端）时，
`GameRuleDialog`/HUD/结算回落到全局默认或标准文案；坏形状字段忽略并回落，不抛错、不渲染
`undefined`。

## 3. 决策表

| # | 决策 | 结论 |
|---|---|---|
| D1 | `GameRuleDialog` 新增 props | 新增可选 `room?: RoomInfo`、`view?: GameView`；`modeKey` 改为可选（保留既有调用）；有效卡片按「`view` 的玩法/变体 → `room` 的玩法/变体 → `modeKey`」解析；`prefix` 联合扩展 `'lobby' \| 'game' \| 'table'`。**`hasViewProp = view !== undefined && view !== null`**：只要提供了 `view`（即使非对象/`resolveGameType` 抛错），都视为 view 上下文已占用——解析失败时只回落 `modeKey`/全局/静态，**不回退读取 `room`**；仅 `view` 为空才允许 `room` 参与。`room` 上下文要求 `isRoomInfoLike`（对象非数组且 `code` 为字符串），否则忽略；玩法解析失败不抛错；非法 variant 用 `MAHJONG_VARIANTS` 白名单回落 `xzdd`；快照派生 key 找不到卡片时回落 `modeKey`，两者都无效才不渲染 |
| D2 | 快照来源优先级 | 弹层内：**有 `view` 只读 `view`**（无有效快照则直接回落全局/静态，不读 `room`）；`view` 为空时读 `room`；再回落全局配置（`/api/config` 归一后的 store）> 静态 `gameMode.description`。范围标签：`本局规则（对局快照）` / `本房规则（房间快照）` / `全局配置（按最近配置）` / `通用规则说明`。旧房无快照（含按 profileId 覆盖的麻将旧房）用 `全局配置（按最近配置）`；有合法全局字段（即使值为默认、经默认等值短路输出静态文本）也标记 `全局配置（按最近配置）`，仅字段全缺/坏形状走静态文案时标 `通用规则说明`。全局标签不宣称一定是“当前服务器默认”，只代表客户端最近一次配置。弹层不做任何网络请求 |
| D3 | 快照形状守卫与麻将解析 | 斗地主/跑得快用 protocol `isDdzRulesConfig` / `isDdzHandRulesConfig` / `isPdkRulesConfig`。麻将解析 helper **先做原始对象守卫**（`isObject(raw)`）：非 sx（room/view）必须 `isObject(raw)` 且 `typeof raw.preset === 'string'`，再走 `parseMahjongRoomRulesSnapshot(variant, raw)`（严格 preset/variant 校验）+ `mahjongRulesClientView`；sx（room `sxRules` / view `mahjongRules`）必须 `isObject(raw) && raw.preset === 'shanxi' && isObject(raw.sx)`，再 `parseMahjongRulesSnapshot(raw)` 并校验 `preset === 'shanxi' && sx`，否则视为无效；**禁止把 `undefined`/`null`/`{}` 直接交给 parser**（parser 会补默认值而误判为快照）。全部 try/catch，坏形状/缺字段忽略并继续回落 |
| D4 | 麻将文案与旧房 profile | 房间/对局快照只用 protocol `buildMahjongRuleSummary(clientView, variant)`，**有快照时不套用大厅换三张选项覆盖**。三个互斥分支：① 无 `room` 且无 `view`：全局视图 + 大厅换三张选择覆盖（现有行为）；② 有旧 `room`（无快照）：全局视图 + 若 `room.profileId` 经 `mahjongProfileById` 校验 `baseVariant === variant` 则按 `options.exchangeThree` 覆盖 `exchangeThreeEnabled`，**不套大厅选择**（该分支范围标签仍为 `全局配置（按最近配置）`）；③ 有 room/view 快照：快照为准、不套大厅选择。旧房缓存全局配置可能与服务端后续配置变更不一致，登记 D15 |
| D5 | 斗地主/跑得快规则文案 | 新增纯展示 helper `apps/client/src/game/rule-display.ts`：以 `gameModes.ts` 的 `description` 分段文本为基底。**若提供的快照与 protocol 默认常量全等（或未提供/坏形状影响该段），返回原文**（避免 `/api/config` 默认值改变大厅/玩法页既有文案）；仅非默认时改写对应可配置段（跑得快：牌型与比较、计分；斗地主：可出牌型、胜负与结算、二人段倍数行），其余静态段逐字保留（包括 `【叫抢地主】` 的「×2，上限 8」——那是叫抢倍数规则，不是综合倍数封顶）。改写采用精确锚点匹配；任一所请求改写的段落/锚点缺失时**整个函数返回原文**（fail-closed，不产生半改写矛盾文本）。不复制规则判定、不写死配置数值，数值/开关只插值快照或 protocol 默认常量。**文案分层**：弹层段内用 `三带一：关闭` / `顺子：N 张及以上` / `综合倍数 = …` 等；`禁用三带一` / `顺子至少 N 张` / `炸弹不翻倍` 等 notes 文案仅用于 HUD/结算 |
| D6 | 全局配置回落 | 无 `room`/`view` 快照时，ddz/pdk 若 `store.games.doudizhu` / `store.games.paodekuai` 中有形状合法的 `ddzRules`/`ddzHandRules`/`pdkRules`（即使等于默认值）则作为 `global` 来源（标签 `全局配置（按最近配置）`；内容经默认等值短路保持静态 `description`；非默认则动态展示）；字段缺失/坏形状回落静态 `description`（标签 `通用规则说明`）。麻将继续用 `mahjongRulesByVariant`（有视图为 global 标签；坏/缺回落 `buildMahjongRuleSummary(undefined, variant)` 静态文案/static 标签） |
| D7 | 好友房列表入口 | `game.vue` 房间列表每项新增「规则」按钮（`.game__item-rules`，`@click.stop`），打开共用 `GameRuleDialog` 并传当前 `room`；不触发进房（无 REST/WS join、无导航）、不额外请求 `/config`。既有 `sxRoomSummary` 与变体标签保留 |
| D8 | 进房快照携带 | store 新增 `roomSnapshot: RoomInfo \| null`、action `setRoomSnapshot`（校验对象且非数组且 `code` 为字符串，否则置 `null`；数组/空值/`undefined` 置 `null`），`reset()` 清空。`game.vue` `join()` 在 REST 占座成功、**WS `room.join` ack code=0**、`store.setRoom(...)` **之后**写入 `store.setRoomSnapshot(seated.data ?? null)`（`seated.data` 本身就是 `RoomInfo`；建房经 `createAndJoin` → `join()` 同样覆盖；顺序保证换房 `reset()` 不会清掉本次快照）。仅用于 `view === null`（等待发牌）时的规则弹层；`view` 到达后只以 `view` 为准，避免滚动升级时旧 game-service 未应用房间快照却展示错误规则。匹配进房/换房由 `reset()`/`setRoom` 清空旧快照 |
| D9 | 牌桌「规则」入口 | `MoreMenu` 新增第三个活按钮「规则」并 emit `rules`（网格改 3 列避免空位）；`table.vue` 接收后关闭更多弹层、打开 `GameRuleDialog`（`prefix="table"`，放在 `LandscapeStage #overlay` 的 `.stage__overlay`），`view` 存在只传 `view`，`view === null` 才传 `roomSnapshot`；结算揭示/换房时关闭。`GameRuleDialog` 的 `.rule-dialog` 增加 `pointer-events: auto`；**仅 `.table__rule-dialog` 覆盖 `z-index: 16`**（高于同槽 `NoticeStack` 的 `15`，关闭按钮不被通知遮挡；lobby/game 保持原 `z-index: 10`，不改变既有通知可见性）；不改变既有锚点 |
| D10 | 斗地主 HUD 规则说明 | `DdzBoard` 从 `view.ddzRules` / `view.ddzHandRules` 形状守卫后计算偏差说明（与结算共用 helper），非空时在 HUD 下渲染 `.table__rules-note`；默认/缺快照不渲染。三人/二人共用（`DdzBoard` 两套视图同 props）；不显示任何 `×N` 或计算；`.table__hud-wrap` 显式 `flex: 0 0 auto; align-items: flex-end; min-width: 0`，提示行限宽换行/截断避免挤压 1334 画布布局 |
| D11 | 结算规则说明 | `Settlement.vue` 新增可选 props `ddzRules` / `ddzHandRules`；`table.vue` 从 `ddzView` 守卫后传入（3 人/2 人同源）。只有非默认偏差时在公式行下渲染 `.settlement__rules`（`本局规则：...`）；`settlement` 的分数/倍数/分差渲染与既有锚点完全不变；不本地算分。结算说明只来自当前 `ddzView`，`view === null` 时不回退 `roomSnapshot`（避免旧服务错标） |
| D12 | 文案口径 | 计分偏差：`炸弹不翻倍`、`春天/反春不翻倍`、`封顶 N 倍`；牌型偏差：`禁用三带一`/`禁用三带二`/`禁用飞机带翅膀`/`禁用四带二`/`四带二带对关闭`/`禁用四带两对`、`顺子至少 N 张`、`连对至少 N 对`。弹层快照段落使用中文名/开\|关；所有数字/枚举来自快照或 protocol 默认常量。`springMultiplierEnabled` 同时控制春天与反春，故文案写「春天/反春」。`Settlement` 已有「春天 春天」事实行保留，规则说明与之并存但不做乘法 |
| D13 | 无规则计算/无禁词 | `rule-display.ts` 只做字段→文案映射与段落替换；helper 入口再次执行形状守卫（`isDdzRulesConfig`/`isDdzHandRulesConfig`/`isPdkRulesConfig` 或等值判断），部分/坏对象视为无快照（不输出 `undefined`/`null 倍`）。源码不含 `source-boundary` 禁用规则标识符、不写 `×N` 倍数、不声明底分/倍数常量；`DdzBoard` 仍过 R659 扫描（新形态），`Settlement` 保持既有零计算约束；不触碰 `rules` 出站键。新增源码级测试扫描 `rule-display.ts` 与 `GameRuleDialog.vue`（`×\s*\d`、`Math\.pow`、底分字面量、`localScoringTraces` 正负对照） |
| D14 | 协议/文档边界 | 不新增 wire 字段/响应；`docs/client-protocol.md` 只补充客户端展示契约（快照优先/回落/不本地计算；新增内容为散文，不写会被 `protocol-doc-sync` 识别的 `\| 消息 \|` 表格行）；`docs/games/doudizhu.md`、`docs/games/paodekuai.md`、`docs/games/mahjong.md`（避开 `doc-sync` 断言的 §9/表格区间，仅补展示说明）补充说明；`deviation-ledger.md` 登记本片与已知边界 |
| D15 | 已知边界 | 大厅/玩法页顶部规则无房间上下文，始终展示全局配置/静态；等待发牌期间若用户刷新/重连且无 `roomSnapshot`，回落到全局/静态（`view` 到达后恢复本局快照）；旧 game-service 视图缺 ddz 快照时以视图为准展示标准规则（绝不读 `room` 补齐）；无快照旧房显示客户端最近一次全局配置，可能与服务端后续配置变更不一致（弹层不刷新 `/config`）；`PdkSettlement`/`MahjongSettlement` 数值展示不改；滚动升级窗口：旧客户端忽略 `roomSnapshot`/新 props，新客户端遇旧 `/api/config` 缺 ddz/pdk 默认字段回落静态 |

## 4. 实现设计

### 4.1 纯展示 helper（新增 `apps/client/src/game/rule-display.ts`）

导出（均无 Vue 依赖、无副作用、纯函数）：

```ts
/** 结算/HUD 的斗地主规则偏差说明（默认/缺省/坏形状返回 []）。 */
export function ddzRuleNotes(
  rules?: DdzRulesConfig | null,
  handRules?: DdzHandRulesConfig | null,
): string[];

/** 以静态 description 为基底，按斗地主规则快照改写可配置段落（默认或无匹配时返回原文）。 */
export function applyDdzRuleSnapshot(
  baseDescription: string,
  rules?: DdzRulesConfig | null,
  handRules?: DdzHandRulesConfig | null,
): string;

/** 以静态 description 为基底，按跑得快规则快照改写「牌型与比较」「计分」段（默认/无匹配返回原文）。 */
export function applyPdkRuleSnapshot(
  baseDescription: string,
  rules?: PdkRulesConfig | null,
): string;
```

实现要点：

- 分段解析沿用现有 `GameRuleDialog` 的 `【标题】/· 列表/正文` 约定（helper 内部解析并按原格式拼回，
  标题与未触碰的行逐字保留）。
- `ddzRuleNotes`：
  - 入口用 `isDdzRulesConfig(rules)` / `isDdzHandRulesConfig(handRules)` 再次守卫；非完整合法对象按
    缺省处理（不读部分字段）；非法/缺省返回 `[]`。
  - 计分：`bombMultiplierEnabled === false` ⇒ `炸弹不翻倍`；
    `springMultiplierEnabled === false` ⇒ `春天/反春不翻倍`；
    `multiplierCap !== null` ⇒ `封顶 ${multiplierCap} 倍`（不会出现 `封顶 undefined/null 倍`）。
  - 牌型：与 `DEFAULT_DDZ_HAND_RULES` 逐字段比较，仅输出偏差：
    `禁用三带一`/`禁用三带二`/`禁用飞机带翅膀`/`禁用四带二`/`四带二带对关闭`（仅在
    `fourWithTwoEnabled=true && fourWithTwoPairKickerAllowed=false` 时）/`禁用四带两对`；
    `straightMinLength` 变化 ⇒ `顺子至少 N 张`；`pairStraightMinLength` 变化 ⇒ `连对至少 N 对`。
  - 顺序固定：计分三项 → 牌型开关/长度；缺省、全默认或坏形状返回 `[]`。
- 等值判断：`isDefaultDdzRules(rules)`、`isDefaultDdzHandRules(handRules)`、`isDefaultPdkRules(rules)`
  逐字段对比 protocol 默认常量（不引入本地数字常量）。
- `applyDdzRuleSnapshot`：
  - 仅当 `rules` 为合法非默认时改写计分段（`【二人斗地主 · 竞技版】` 的倍数行 +
    `【胜负与结算】` 的综合倍数/春天行）；仅当 `handRules` 为合法非默认时改写 `【可出牌型】` 段；
    两者都未触发返回原文。
  - 任一需要改写的段落标题缺失、或段内必需锚点行缺失 ⇒ **返回原文**（fail-closed）。
  - 改写后 `【可出牌型】` 行（保留原结构，仅插值快照值）：
    - `· 三带一：允许/关闭；三带二：允许/关闭（三张 + 一张单 / 三张 + 一对）`
    - `· 顺子：${handRules.straightMinLength} 张及以上连续点数的单张（3→A，不含 2 和王）`
    - `· 连对：${handRules.pairStraightMinLength} 对及以上连续点数的对子`
    - `· 飞机带单 / 飞机带对：允许/关闭（含 4 三张特判；裸飞机不受影响）`
    - `· 四带二：允许/关闭（两张带牌可同点成对 / 须不同点数 / 关闭时为“两张带牌随四带二关闭”）；四带两对：允许/关闭`
  - 二人段倍数行（保留「1+抢次数」细节，不丢失）：
    `· 牌型与三人斗地主一致；倍数 = 抢地主倍数（1+抢次数）× 炸弹/春天因子（按本局计分规则，见【胜负与结算】）`
  - `【胜负与结算】` 改写行：
    - `· 综合倍数 = 叫抢倍数，${炸弹翻倍|炸弹不翻倍}，${春天/反春翻倍|春天/反春不翻倍}，${封顶 N 倍|不封顶}`
    - `· 春天：地主胜且两农民一手未出；反春：农民胜且地主恰好出过一手（${按标准翻倍|本局不翻倍}）`
  - 未改写行（单张/对子/三张/飞机/炸弹/王炸、unitScore 等）逐字保留原文。
- `applyPdkRuleSnapshot`：
  - `rules` 缺失/非法或等于 `DEFAULT_PDK_RULES` ⇒ 返回原文。
  - `【牌型与比较】` 改写行（锚点必须全部命中，否则返回原文）：
    - `· 单张 / 对子 / 三带一：始终允许`
    - `· 裸三张：开启/关闭；三带二：开启/关闭`
    - `· 四带二：开启/关闭；两张带牌：可同点成对 / 须不同点数 / 随四带二关闭`
    - `· 裸飞机：开启/关闭；飞机带翅膀：仅对子 / 仅单张 / 对子或单张`
    - 顺子/连对/炸弹/比较/首出等静态行逐字保留。
  - `【计分】` 改写行：
    - `· 倍数构成：${炸弹翻倍|炸弹不翻倍}；${关牌翻倍|关牌不翻倍}；${春天翻倍|春天不翻倍}；封顶 ${multiplierCap} 倍`
    - `· 保本：${开启（输家只剩 1 张时本局支付 0）|关闭（输家剩 1 张照常支付）}`
    - 支付公式/关牌定义/赢家所得等静态行逐字保留。
  - 飞机翅膀映射：`pairs→仅对子`、`singles→仅单张`、`both→对子或单张`（仅展示枚举）。

### 4.2 `GameRuleDialog.vue`

- props：
  ```ts
  const props = defineProps<{
    modeKey?: string;
    prefix: 'lobby' | 'game' | 'table';
    room?: RoomInfo;
    view?: GameView;
  }>();
  ```
- 解析顺序（严格，不允许 `view` 存在时读 `room`）：
  1. 先判定来源上下文：
     - `const hasViewProp = props.view !== undefined && props.view !== null;`
     - 若 `hasViewProp`：尝试解析 view 上下文（`isObject(view)` 且 `resolveGameType(view)` 用
       try/catch 包裹；麻将从 `view.variant` 取 `MAHJONG_VARIANTS` 白名单值，非法/缺失 ⇒ `xzdd`）。
       解析成功则 `context = { kind: 'view', ... }`；**解析失败（非对象、未知 gameType、缺
       gameType 的 pdk/mahjong 视图等）时 `context = null` 但 view 已占用来源——只回落
       `modeKey`/全局/静态，绝不读取 `props.room`**。注意 `resolveGameType({})` 按旧服务端
       视为 `doudizhu`（合法 view 上下文、无快照字段 ⇒ 回落全局/静态）。
     - 若 `!hasViewProp`：`room` 必须通过 `isRoomInfoLike`（`isObject(room)` 且
       `typeof room.code === 'string'`）才构成 room 上下文；`room.gameType` 仅合法 `GameType` 才用，
       否则按 `doudizhu` 归一；麻将从 `room.variant` 取白名单值（非法/缺失 ⇒ `xzdd`）。
     - 否则用 `modeKey`。派生 key 找不到卡片时回落 `props.modeKey`（必须 `typeof === 'string'`）；
       仍找不到 ⇒ `mode` 为 `undefined` 不渲染。
  2. 规则来源：
     - 有效 view 上下文：
       - 斗地主：按判别后的 `view`（`PlayerView | Ddz2PlayerView`）取 `view.ddzRules` /
         `view.ddzHandRules`（形状守卫）；任一合法即标记 view 快照。
       - 跑得快：取 `view.pdkRules`（形状守卫）。
       - 麻将：`view.mahjongRules` 必须经原始对象守卫 + 严格解析（sx: `isObject(raw) &&
         raw.preset==='shanxi' && isObject(raw.sx)` → `parseMahjongRulesSnapshot` + 校验；
         非 sx: `isObject(raw) && typeof raw.preset==='string'` → `parseMahjongRoomRulesSnapshot(variant, raw)`）
         再 `mahjongRulesClientView`；缺/坏 ⇒ 无快照。
       - 无合法快照字段 ⇒ 继续到全局/静态（绝不回读 `room`）。
     - 无 view 且有效 room 上下文：
       - 斗地主/跑得快：对应 `room.*` 快照守卫，合法即 room 快照。
       - 麻将：sx 取 `room.sxRules`（原始对象 + `preset==='shanxi'` + `isObject(sx)` 后再
         `parseMahjongRulesSnapshot` + 校验）；非 sx 取 `room.mahjongRules`（`isObject(raw) &&
         typeof raw.preset==='string'` 后 `parseMahjongRoomRulesSnapshot(variant, raw)`）。
         缺/坏 ⇒ 无快照。
       - 无合法快照 ⇒ 全局/静态；麻将旧房有合法 `profileId`（`baseVariant === variant`）时按 D4 ②。
     - 全局：斗地主 `store.games.doudizhu?.{ddzRules,ddzHandRules}`（合法字段存在即 global 来源）；
       跑得快 `store.games.paodekuai?.pdkRules`；麻将 `store.mahjongRulesByVariant[variant]`
       （仅无 view 且无 room 上文的麻将路径套大厅换三张选择；有旧 room 的路径按 D4 ②）。
       全局合法字段存在但均为默认时，内容经 helper 默认等值短路保持静态原文，范围标签仍为
       `全局配置（按最近配置）`。
     - 静态：`mode.description ?? ''`（无有效全局字段/视图时）。
  3. 生成规则文本（注意 `mode.description` 可选，须 `mode.description ?? ''`）：
     - 麻将：`buildMahjongRuleSummary(rulesView, variant)`（有视图时）；无视图时
       `buildMahjongRuleSummary(undefined, variant)`。
     - 斗地主：有合法快照/全局字段时 `applyDdzRuleSnapshot(mode.description ?? '', ddzRules, ddzHandRules)`
       （helper 内部处理默认等值返回原文）；否则 `mode.description ?? ''`。
     - 跑得快：有合法 pdk 规则时 `applyPdkRuleSnapshot(mode.description ?? '', pdkRules)`；否则
       `mode.description ?? ''`。
  4. 范围标签 `scopeLabel`：
     - view 快照（含默认值快照，只要字段合法）→ `本局规则（对局快照）`
     - room 快照 → `本房规则（房间快照）`
     - 全局配置（含旧房无快照/麻将旧房 profile 覆盖、全局默认字段等值短路）→ `全局配置（按最近配置）`
     - 静态（无有效全局字段/视图）→ `通用规则说明`
- 模板：在 `.rule-body` 顶部新增 `<text class="rule-scope" :class="\`${prefix}__rule-scope\`">{{ scopeLabel }}</text>`；
  其余结构/锚点/关闭行为不变。
- 样式：`.rule-dialog { pointer-events: auto; }`；仅 `.table__rule-dialog { z-index: 16; }`（lobby/game 保持
  原 `z-index: 10`，不改变既有通知可见性）；`.rule-scope` 使用既有令牌，不新增设计令牌。
- 不新增任何网络请求；麻将 `/config` 刷新仍由 lobby/game 的 `openRule` 负责。
- `vue-tsc` 约束：不要对 `GameView` 联合直接读 `view.ddzRules`/`pdkRules`/`mahjongRules`/`variant`；
  按解析出的玩法窄化到 `PlayerView | Ddz2PlayerView` / `PdkPlayerView` / `MahjongPlayerView` 后再读，
  或使用 `in` 守卫；`DdzRulesConfig`/`DdzHandRulesConfig`/`PdkRulesConfig` 类型从 protocol 导入；
  不得留下未使用 import。

### 4.3 `game.vue`（好友房列表 + 进房快照）

- 房间列表项 `.game__meta` 内新增：
  ```html
  <button
    type="button"
    class="btn btn--small game__item-rules"
    @click.stop="openRoomRule(room)"
  >规则</button>
  ```
  `openRoomRule(room)`：设 `ruleRoom = room`、`ruleOpen = true`；不调用 `refreshMahjongRules`。
  注意 `game.vue` 源码级测试禁止出现「斗地主」字面量，本处不得添加该字面量。
- `ruleRoom = ref<RoomInfo | null>(null)`；顶部 `openRule()` 先清 `ruleRoom = null`；关闭弹层统一清空。
- 弹层接线：
  ```html
  <GameRuleDialog
    v-if="ruleOpen"
    :mode-key="ruleModeKey"
    :room="ruleRoom ?? undefined"
    prefix="game"
    @close="closeRule"
  />
  ```
  （`ruleModeKey` 仍按当前页面模式；弹层内部优先用 `room` 的玩法/变体。）
- `join()` 成功占座后（**顺序固定**）：
  `store.setRoom(code, seat); store.applyRoomState(...); store.setRoomSnapshot(seated.data ?? null);`
  `auth.navigate('table')`。`seated.data` 可能是非对象（旧测试夹具 `data: []`）/缺失 ⇒ store action
  守卫置 `null`。`createAndJoin` 无需额外写：复用 `join()`。
- 建房规则表单、payload 构造、过滤逻辑不动；`sxRoomSummary` 不动。

### 4.4 `stores/game.ts`

- state 新增：
  ```ts
  /** REST 占座/建房回包中的 RoomInfo 快照（等待发牌期间规则弹层用；view 到达后以 view 为准）。 */
  roomSnapshot: null as RoomInfo | null,
  ```
- action：
  ```ts
  setRoomSnapshot(room: RoomInfo | null) {
    // 运行期形状守卫：仅接受普通对象且 code 为字符串（测试夹具/旧回包可能给数组/缺字段）
    this.roomSnapshot =
      room !== null && typeof room === 'object' && !Array.isArray(room) &&
      typeof (room as { code?: unknown }).code === 'string'
        ? room
        : null;
  }
  ```
- `reset()`：`this.roomSnapshot = null;`（换房/退出/销毁会话都清）。
- `setRoom` 不动（换房调用 `reset()`；`game.vue` 的 `join()` 在 `setRoom` **之后**写快照）。
- 不改其他状态/索引；现有 store 测试的精确状态形状若断言全量键需同步。

### 4.5 `MoreMenu.vue` + `table.vue`（牌桌入口 / 结算 props）

- `MoreMenu.vue`：
  - emit 增加 `(e: 'rules'): void`。
  - `.table__more-grid` 改为 3 列（`grid-template-columns: repeat(3, 1fr)`），按钮顺序
    `['背包', '规则', '设置']`；「规则」为活按钮（`table__art-btn table__art-btn--live
    table__art-btn--rules`），样式沿用 `.table__art-btn--live`。
  - 更新组件注释与测试中「两个入口」断言为三个；同步 `DdzBoard.vue` 中陈旧「两个
    `table__art-btn`」注释。
- `table.vue`：
  - 新增 `ruleOpen = ref(false)`；`openRules()` 关闭 `moreOpen` 并打开；`settlementRevealed` 变为
    true 或 `store.roomCode` 变化时关闭。`onUnmounted` 不需额外处理（组件卸载）。
  - 三个 board 分支的 `<MoreMenu>` 均加 `@rules="openRules"`。
  - `LandscapeStage #overlay`（`.stage__overlay`，z-index 15，`pointer-events:none`）中渲染
    `<GameRuleDialog v-if="ruleOpen" ... />`：`prefix="table"`，`:mode-key="store.activeModeKey"`，
    `:view="store.view ?? undefined"`，`:room="store.view === null ? (store.roomSnapshot ?? undefined) : undefined"`；
    组件 `.rule-dialog` 自身 `pointer-events:auto`，`.table__rule-dialog` 覆盖 `z-index:16`（高于同槽
    NoticeStack `15`；lobby/game 规则弹层仍为 `z-index:10`）。放在 `NoticeStack` 前/后均可，
    由 z-index 保证牌桌规则弹层在最上层。
  - 斗地主结算 props：新增 computed `ddzRules` / `ddzHandRules`（从 `ddzView` 取并用
    protocol 守卫，非法/缺失为 `undefined`），只传给 ddz 分支 `<Settlement>`；PdkBoard 分支的
    `<Settlement>`（若有）不依赖 ddz 规则，不传。清理位置：`store.view === null` 时
    `ddzRules`/`ddzHandRules` 为 `undefined`，结算说明不回退 `roomSnapshot`。

### 4.6 `DdzBoard.vue`（HUD 规则说明）

- import `isDdzRulesConfig`、`isDdzHandRulesConfig`（若尚未导入）与 `ddzRuleNotes`。
- 新增 computed：
  - `rawDdzRules`：`props.view?.ddzRules` 经 `isDdzRulesConfig` 守卫；
  - `rawDdzHandRules`：`props.view?.ddzHandRules` 经 `isDdzHandRulesConfig` 守卫；
  - `ruleNotes = ddzRuleNotes(rawDdzRules, rawDdzHandRules)`；`ruleNoteText = ruleNotes.join(' · ')`；
  - 既有 `ddzHandRules` computed 复用 `rawDdzHandRules ?? DEFAULT_DDZ_HAND_RULES`。
- 模板：HUD 外包 `<view class="table__hud-wrap">`，内含原 `<TableHud>` 与
  `<text v-if="ruleNoteText" class="table__rules-note">{{ ruleNoteText }}</text>`。
- 样式：`.table__hud-wrap` 显式 `flex: 0 0 auto; display:flex; flex-direction:column;
  align-items:flex-end; gap:...; min-width:0`；`.table__rules-note` 使用既有 `$ftl-font-xs` /
  浅色令牌，`max-width` 限制并在窄宽下换行/截断（不溢出）。不添加计时器/规则运算；不出现 `×N` 或
  `baseScore`。

### 4.7 `Settlement.vue`（规则说明行）

- props 增加（可选）：
  ```ts
  ddzRules?: DdzRulesConfig;
  ddzHandRules?: DdzHandRulesConfig;
  ```
- import `ddzRuleNotes`；`const ruleNotes = computed(() => ddzRuleNotes(props.ddzRules, props.ddzHandRules));`
  （helper 自身再守卫坏 props，不输出 `undefined`）。
- 模板在 `.settlement__formula` 之后新增：
  ```html
  <text v-if="ruleNotes.length > 0" class="settlement__rules">
    本局规则：{{ ruleNotes.join(' · ') }}
  </text>
  ```
- 样式：`.settlement__rules` 与 `.settlement__formula` 同族（次级底色、`$ftl-font-sm`、圆角），
  不影响既有锚点与布局。
- 组件头注释补充：规则说明只来自服务端快照字段；不参与任何数字计算；`spring` 事实行与
  `春天/反春不翻倍` 说明可并存。

### 4.8 文档

- `docs/client-protocol.md`：补充「规则展示契约」散文段落（客户端规则弹层/牌桌 HUD/结算按
  `RoomInfo`/对局视图快照优先展示；无快照回落全局/静态；不本地计算；无新增线上字段）。不要新增会被
  `protocol-doc-sync` 解析的 `| 消息 |` 表格行。
- `docs/games/doudizhu.md`：§4.4 或展示章节补充规则弹层/HUD/结算显示口径（含 `ddz2`），不破坏既有锚点。
- `docs/games/paodekuai.md`：补充好友房规则展示入口（列表/牌桌规则弹层使用快照）。
- `docs/games/mahjong.md`：在 §8.1 客户端玩法介绍补一句房间/对局快照优先与不套大厅换三张选项；
  **不要改动 §9「首版不做」**（`doc-sync` 断言其不含「血流成河」），避开 §8 配置键计数段。
- `docs/superpowers/plans/deviation-ledger.md`：新增本片条目（交付、行为、验证、已知边界）。

## 5. 测试判据

### 5.1 新增/扩展客户端测试

- `test/rule-display.test.ts`（新）：
  - `ddzRuleNotes`：默认/缺省/部分对象/坏对象 → `[]`；炸弹关、春天关、封顶 8、组合；
    六个牌型开关与长度偏差；`fourWithTwoEnabled=false` 时不重复提示带对；全默认 → `[]`；
    仅 rules 非默认、仅 handRules 非默认分别生效；不得出现 `undefined`/`null 倍`。
  - `applyDdzRuleSnapshot`：无规则/默认规则返回原文（逐字相等）；仅计分改写胜负/二人倍数行且保留
    「1+抢次数」与其余段（注意静态 `【叫抢地主】` 的 `×2` 行保留，不断言全文无 `×2`；断言被改写行
    不含 `2^`/旧公式）；仅牌型改写可出牌型段且保留顺子/连对/炸弹等静态行；规则默认 + 牌型非默认
    只改写可出牌型；两者组合；数值来自快照；篡改 base description 缺段落/缺锚点 ⇒ 返回原文。
  - `applyPdkRuleSnapshot`：默认规则返回原文；非默认牌型开关/飞机翅膀三枚举/四带二带对联动/计分开关与
    封顶/保本；静态段逐字保留；删 `【牌型与比较】`/`【计分】` 任一锚点返回原文。
  - 源码级扫描：`src/game/rule-display.ts` 与 `src/components/GameRuleDialog.vue` 不含 `×\s*\d`、
    `Math\.pow`、底分字面量、`localScoringTraces` 违规（含正/负对照样本）。
- `test/game-rule-dialog.test.ts`（扩展）：
  - 夹具：麻将快照必须使用完整 `MahjongRulesConfig`（从 `DEFAULT_CHENGDU_RULES` /
    `DEFAULT_TUIDAOHU_RULES` / `DEFAULT_CHENGDU_HZ_RULES` 克隆改值，带 `preset`）；`room.sxRules`
    必须是完整 `SxRulesInput`（`DEFAULT_SHANXI_RULES_INPUT` 克隆）；`roomFixture` 显式覆盖
    `gameType`/`variant`/`maxPlayers`；全局配置使用与快照**相反**的非默认值以证明来源。
  - 全局 ddz/pdk：无 `/api/config` 默认 → 静态文案 + `通用规则说明`；有默认快照 → 文案与静态一致
    （等值短路）+ `全局配置（按最近配置）`；有非默认快照 → 动态规则 + `全局配置（按最近配置）`。
  - 好友房 `room` 快照：ddz 计分+牌型（3 人/2 人）、pdk、麻将 tdh/成都/红中、sx（`room.sxRules`）
    各显示快照内容（弹层文案 `三带一：关闭` 等，不是 notes 的 `禁用三带一`）；有快照时麻将不套大厅
    换三张选项（如大厅开、快照关 → 显示换三张关）；旧房无快照且带 profileId（与大厅相反）→ 按
    profile 显示、不套大厅选择、标签 `全局配置（按最近配置）`；无 profileId 旧房走全局且不套大厅选择；
    错 variant 的 profileId 被忽略。
  - `room.mahjongRules` 为 `null`/`undefined`/`{}`、旧房无快照：不得被 parser 补默认误判为 `本房规则`，
    应回落全局/静态且不出现 `本房规则` 标签；sx 缺 `sx` 不标为快照；跨玩法快照字段（如 pdk 房带
    `ddzRules`）被忽略。
  - `view` 快照优先：ddz/pdk/mahjong 均用**与 room/global 不同的区分性值**断言显示 view 且不含
    其他来源自定义文案；`view` 存在但无有效 ddz 字段 + 同时传 `room` 含非默认规则 ⇒ 回落
    全局/静态，**不出现 room 自定义文案或「本房规则」**（阻断-1 回归）；`view` 有快照时麻将同样不套
    大厅换三张（含 store 选择反向）；`view` 合法默认快照仍标 `本局规则（对局快照）`。
  - 旧房缺快照回落全局/静态；坏形状快照不崩；错 preset/缺 `sx` 不标为快照；
    `room.gameType` 缺省=doudizhu、`room.variant` 缺省=xzdd；`room` 为 `[]`/`{data:[]}`/`{code:123}`
    被忽略；非法 variant/未知 gameType/缺 gameType 的 pdk view（含同时传 room）不抛错，回落
    `modeKey`/全局/静态且不读 room；`{}` view 按旧 ddz 上下文处理（无快照回落全局/静态）。
  - scope 标签切换（四种标签各锁定）；`GameRuleDialog` 不新增网络请求。
  - 源码级：既有样式自持断言保持；新增源码扫描断言（若未并入 `rule-display.test.ts`）。
- `test/friend-room-rules.test.ts`（扩展）：
  - 好友房列表每项渲染「规则」按钮；点击打开 `GameRuleDialog` 并显示该房快照规则（区分于大厅全局规则）；
    点击不触发 REST `POST /rooms/:code/join`、不触发 WS `room.join`、不导航、不请求 `/config`。
  - 房间规则弹层仍开着时触发页面顶部「规则」按钮 → 弹层改显示全局/静态（证明 `openRule` 清空
    `ruleRoom`，不是先关闭再重开的假绿）。
  - 创建/进房流程：REST 占座回包 `seated.data` 为合法 `RoomInfo` 且手动 ack WS `room.join`
    `{code:0,data:{seat:0,players:[]}}` 后写入 `store.roomSnapshot`（等于 `seated.data`）；
    `data` 缺失/数组（`[]`）→ `null`；旧 `RoomInfo` 无规则字段但结构合法 → 存入对象，弹层回落全局/静态；
    `mountGame` route 需区分 GET `/rooms`、POST `/rooms`、POST `/rooms/:code/join`。
- `test/game-store-session-reset.test.ts`（扩展）：
  - `reset()` 清空 `roomSnapshot`；换房 `setRoom` 触发 reset 后写入新快照可保留（锁定 setRoom→setRoomSnapshot
    顺序）；同房再次写入覆盖；`undefined`/非对象/数组/`{code:123}` → `null`；好友房后换房/匹配清空旧快照。
- `test/ddz-hand-rules-board.test.ts` 或新 `test/ddz-rules-display.test.ts`：
  - `DdzBoard` 有 `ddzRules`/`ddzHandRules` 偏差时 `.table__hud-wrap > .table__rules-note` 显示对应说明，
    且 `.table__hud` 文本不含规则说明（证明在 HUD 之外）；默认/缺字段/坏对象（`{ multiplierCap:8 }`/
    `{ nope:true }`）不渲染；仅 rules 或仅 ddzHandRules 单边生效；三人视图与 `ddz2` 视图均覆盖；
    CSS 源码断言 `table__hud-wrap` 含 flex/min-width 与提示行限宽/换行；无 `×N`/无计算断言。
- `test/table-settlement-ui.test.ts`（扩展）：
  - `Settlement` 传 `ddzRules`/`ddzHandRules`：显示「本局规则：…」；仅 rules 非默认/仅 handRules 非默认
    分别生效；默认/缺省/部分坏对象不显示；数字仍逐字等于载荷（既有 777 夹具不变）；含 `spring`
    且关闭翻倍时公式仍显示事实 + 规则说明；`wrapper.text()` 不含 `undefined`；`ddz2`
    （`playerCount: 2`，使用现有 `FIXTURE_TWO` 形状且零和）同样显示。
  - `table.vue` 端到端：三人视图带 `ddzRules`/`ddzHandRules` → DdzBoard 提示与结算面板均展示；
    不带则无说明；`view === null`（先证明结算面板已渲染）时 `.settlement__rules` 不存在且不回退
    `roomSnapshot`；二人端到端使用合法 `Ddz2PlayerView`（playing 时 3 张 bottomCards、非空
    landlordSeat、deadCards:null、hand.length===cardCounts[seat]）与零和 `DdzSettlementResult`
    （playerCount:2、farmerSeats 长度 1）；PdkBoard 分支的 `<Settlement>` 不传 ddz props（源码断言）。
- `test/more-menu.test.ts` + table 相关测试：
  - `MoreMenu` 三个入口 `['背包','规则','设置']`，点「规则」emit `rules`；网格 3 列；
  - `table.vue` 点「更多 → 规则」打开 `.table__rule-dialog`，显示 `view` 快照规则；
    等待发牌（view=null）时显示 `store.roomSnapshot` 快照；同时存在 view 时不传 room；
    使用相同 `roomCode` 推送 view 时弹层实时切到 view 文案；换房（`view.roomCode` 变化）或结算揭示关闭；
    源码断言三处 `<MoreMenu>` 都有 `@rules="openRules"` 且 Pdk/Mahjong 分支亦接线；
    先触发 `.notice-stack` 存在再断言 `.table__rule-dialog` 的 CSS 规则块含 `z-index: 16` 与
    `pointer-events: auto`（限定规则块，不做全文正则）；不破坏现有锚点与顶栏三段断言。

### 5.2 既有断言更新

- `more-menu.test.ts`：`ART_LABELS` 2→3；所有 `.table__art-btn` 计数 2→3（约 L84/99/127-147/165-188/230-250）；
  用例名/注释「两个入口」同步；`MoreMenu.vue` 头注释、`DdzBoard.vue` L455 注释同步。
- `game-rule-dialog.test.ts` 既有用例保持通过（新增 scope 文本不破坏子串断言；如断言整段文本需更新）。
- `game.vue` 列表项测试若对 `.game__item` 文本/按钮集合有精确断言，补「规则」按钮后同步。
- `store` 全量状态快照类断言（若有）同步 `roomSnapshot` 键。
- `Settlement` 既有测试（默认无 props）应保持无 `.settlement__rules`。
- `source-boundary` / `table-bid-ui` R659 / `table-hud` 单根闸等全量回归。

### 5.3 验证命令与预期

- `pnpm -C apps/client test`（全量客户端测试通过，含 `protocol-doc-sync.test.ts` 与 `source-boundary`；
  既有环境失败 `app-endpoint.test.ts` 按既有登记处理）
- `pnpm -C apps/client run lint`（`vue-tsc --noEmit` 通过）
- `pnpm -C packages/shared test`（文档 `doc-sync` 等回归，因改动 `docs/games/*.md`）
- 如改动触及 protocol/shared 代码（本片不改）：无须跑全包，但交付前至少确认上述命令通过。
- 文档改动后检查 `git status` 仅包含本片文件与既有未提交改动（不触碰 `AGENTS.md` 与
  `scripts/deploy/*cleanup*`、`docs/superpowers/*test-server-deploy-cleanup*`）。

## 6. 错误处理与边界

- `room`/`view` 传入但快照缺失/坏形状：逐层回落，不抛错、不空白、不显示 `undefined`；
  `resolveGameType`/非法 variant 等异常在解析层捕获；快照派生 key 找不到卡片时回落 `modeKey`，
  两者都无效才不渲染。
- **`view` 有效时永不读取 `room` 规则快照**（即使 view 无 ddz 字段）。
- `roomSnapshot` 仅 `view === null` 时使用；`view` 到达后不因等待期快照覆盖本局事实；
  `reset()` 清空 `roomSnapshot`，防止换房/退出后旧规则泄露；非对象/数组入参写入 `null`。
- 结算/HUD 仅做字符串说明；不改 `settlement`/`view` 字段渲染；无数字算术；坏 props 不输出文案。
- 文案不使用 `×N`（避免 R659 误判及暗示本地倍率计算）；不出现 `底分` 于 HUD 组件（DdzBoard
  走新形态允许，但本片说明行不涉及）；`rule-display.ts` 不定义被 `source-boundary` 禁止的标识符。
  注意 `GAME_MODES` 静态 `【叫抢地主】` 的「×2，上限 8」行按原文保留，不被改写也不被测试误伤。
- 旧客户端/旧服务端：新增 props/state 均为客户端内部；旧服务端缺 `/api/config` 默认字段或
  `RoomInfo`/视图快照时回落静态/全局；不改变任何 wire 字段。
- 弹层提示层叠：`GameRuleDialog` 在 table 的 `#overlay` 槽（`.stage__overlay` z 15）内时
  `.rule-dialog` 提升到 z 16 且 `pointer-events: auto`，高于 `NoticeStack`（z 15）且可点击关闭。

## 7. 风险

- **段落文本耦合**：`applyDdzRuleSnapshot`/`applyPdkRuleSnapshot` 依赖 `gameModes.ts` 的段落标题/行前缀。
  用精确标题和锚点匹配，若未来文案改动导致未匹配则整函数返回原文；新增单测钉住标题、关键行与
  篡改回退。
- **滚动升级窗口**：新客户端在旧 game-service 上不会收到 ddz 快照，按标准规则展示；等待期
  `roomSnapshot` 仅在 `view === null` 使用，且 view 存在时绝不读 room，避免把未应用规则说成已生效。
  登记台账。
- **MoreMenu 第三按钮布局**：2 列网格变 3 列需确认窄宽下按钮可读；同步更新测试与注释。
- **`GameRuleDialog` 状态依赖**：保留对 store 全局配置的依赖，但仅作为无快照回落；旧房有
  `profileId` 时按 profile 覆盖、不套大厅选择，避免“打开顺序改变规则显示”。
- **测试假绿**：使用区分性数值（自定义 cap/N/关开关）、断言 `not.toContain` 其他来源文案、
  默认/缺省不显示说明；断言源码闸与 owner 组件行为。

## 8. 涉及文件（预期）

- 新增：`apps/client/src/game/rule-display.ts`、`apps/client/test/rule-display.test.ts`、
  本 spec、实现计划 `docs/superpowers/plans/2026-12-23-friend-room-rules-display.md`。
- 修改：`apps/client/src/components/GameRuleDialog.vue`、`apps/client/src/pages/game/game.vue`、
  `apps/client/src/pages/table/table.vue`、`apps/client/src/components/MoreMenu.vue`、
  `apps/client/src/components/table/ddz/DdzBoard.vue`、`apps/client/src/components/Settlement.vue`、
  `apps/client/src/stores/game.ts`；
  测试：`apps/client/test/game-rule-dialog.test.ts`、`friend-room-rules.test.ts`、
  `game-store-session-reset.test.ts`、`ddz-hand-rules-board.test.ts`（或新文件）、
  `table-settlement-ui.test.ts`、`more-menu.test.ts`、相关 table/game 测试；
  文档：`docs/client-protocol.md`、`docs/games/doudizhu.md`、`docs/games/paodekuai.md`、
  `docs/games/mahjong.md`、`docs/superpowers/plans/deviation-ledger.md`。

## 9. 审查记录

### 2026-12-23 独立设计对抗审查

结论：**阻断 1 / 高 7 / 低 8**，全部处置后进入实现计划：

- **阻断-1（`view` 存在但缺有效快照时是否回落 `room` 自相矛盾）**：已改 D2/§2/§4.2/§6，明确
  「只要 `view` 有效，玩法/变体与快照只读 `view`；无有效快照直接回落全局/静态，绝不读 `room`；
  `room` 仅在 `view` 为空时参与」，并加入对抗测试（同时传 view 无 ddz 字段 + room 非默认规则 ⇒
  不出现 room 自定义文案/「本房规则」）。
- **高-1（坏 view/room 抛错/错玩法）**：D1/§4.2/§6 增加 `isObject` 守卫、`resolveGameType` try/catch、
  variant 白名单（非法回落 xzdd）、派生 key 找不到卡片回落 `modeKey`、两者无效才不渲染；补测试。
- **高-2（helper 部分/坏形状与段落失配）**：D5/D13/§4.1 增加 helper 入口形状守卫、默认等值短路、
  锚点缺失整函数返回原文（fail-closed）；补部分对象/`cap: undefined`/篡改文本测试。
- **高-3（麻将预设/变体解析不严格）**：D3/§4.2 明确非 sx 用 `parseMahjongRoomRulesSnapshot`，sx
  要求 `preset='shanxi'` 且有 `sx`；profileId 需 `baseVariant` 匹配；补错 preset/缺 sx/错变体测试。
- **高-4（旧房 profileId 与大厅选项覆盖混用）**：D4 明确三个互斥分支（无上下文走大厅选择；旧房按
  profile 覆盖不套大厅选择；快照优先不套大厅选择）；补相反值测试；缓存陈旧登记 D15。
- **高-5（默认全局快照改写既有文案/二人段细节丢失）**：D5/§4.1 明确与 protocol 默认全等则返回原文；
  二人段保留「1+抢次数」并只替换可配置因子；给出确定输出表与默认/非默认测试（无 `undefined`/`null 倍`）。
- **高-6（roomSnapshot 生命周期/形状/顺序）**：D8/§4.4 增加形状守卫（非对象/数组→null）、`setRoom` 之后
  写入顺序、`reset()` 清空；补 reset/换房/同房覆盖/匹配清空/数组回包测试；修正旧回包无快照描述。
- **高-7（源码闸/文档闸/验证遗漏）**：D13 增源码扫描测试；D14/§4.8/§5.3 增加 `packages/shared test`
  与 `protocol-doc-sync` 回归，避开 `mahjong.md` §9/表格与 `client-protocol` 表格行。
- **低-1（MoreMenu 布局/陈旧注释/测试清单）**：D9/§4.5 改 3 列并逐项更新注释与测试计数。
- **低-2（table 叠层命名/层级）**：D9/§4.5/§6 改为 `.stage__overlay`，`.rule-dialog` z=16 + 点击穿透修复。
- **低-3（Settlement 来源/Pdk 分支）**：D11/§4.5/D15 明确仅 ddz 分支传 props、仅来自 ddzView。
- **低-4（测试判别力）**：§5.1 补 view 对 pdk/mahjong 区分性测试、ddz2 端到端、room 缺省、四带二联动、
  列表点击无 REST/WS/导航/config 断言。
- **低-5（全局标签语义）**：D2/D15 标签改「全局配置（按最近配置）」并登记缓存陈旧边界。
- **低-6（默认态二人段信息损失）**：已随高-5 处理（默认返回原文；非默认保留「1+抢次数」）。
- **低-7（HUD 提示行布局）**：D10/§4.6 增加 wrap 宽度/对齐/限宽约束与测试。
- **低-8（基线/工作区/春天歧义）**：更新基线 `8e9d15d` 与不触碰清单；D12/§4.7 明确春天事实行与
  规则说明并存。

### 2026-12-23 独立计划对抗审查（spec 同步修订）

结论：**阻断 3 / 高 7 / 低 8**，已同步修订 spec 与本片实现计划（审查记录见 plan）：

- **阻断-1（麻将 parser 默认值陷阱）**：D3/§4.2 明确规定先做原始对象/`preset`/`sx` 守卫再调用
  `parseMahjongRoomRulesSnapshot`/`parseMahjongRulesSnapshot`，禁止把 `undefined`/`null`/`{}` 交给 parser；
  补旧房无快照、`{}`、sx 缺 `sx`、view 缺麻将快照测试。
- **阻断-2（类型导入与二人民兵夹具）**：`DdzRulesConfig`/`DdzHandRulesConfig`/`PdkRulesConfig`
  一律从 protocol 导入；不存在 `Ddz2SettlementResult`，二人端到端用 protocol `DdzSettlementResult`
  + `playerCount:2` + 零和夹具（参考 `settlement-reveal.test.ts` 的 `FIXTURE_TWO`）。
- **阻断-3（弹层文案与 notes 文案混用；全文 `×2` 断言冲突）**：D5 明确弹层用 `三带一：关闭` 等，
  notes 用 `禁用三带一` 等；静态 `【叫抢地主】` 的 `×2` 行按原文保留，断言限定被改写行。
- **高-1（`vue-tsc` 类型风险）**：§4.2 写明 `modeKey` 字符串守卫、`mode.description ?? ''`、
  `GameView` 联合按玩法窄化后再读快照字段、类型从 protocol 导入。
- **高-2（非法 view 是否回退 room / room 形状）**：D1/D2/§4.2 统一为 `hasViewProp` 即占用来源，
  解析失败只回落 `modeKey`/全局/静态；`room` 必须 `isRoomInfoLike`（`code` 字符串）；锁定旧房 profile
  标签为 `全局配置（按最近配置）`。
- **高-3（麻将夹具与区分性值）**：测试夹具使用完整 `MahjongRulesConfig`/`SxRulesInput` 与相反全局值；
  补跨玩法快照忽略/默认快照优先级测试。
- **高-4（REST join 回包语义与 WS ack）**：D8/计划明确 `seated.data` 本身是 `RoomInfo`，测试必须
  手动 ack WS `room.join`；顶部规则清空测试在房间规则弹层仍开着时触发。
- **高-5（牌桌等待/切换 view 与分支接线）**：计划补相同 `roomCode` 实时切换、换房关闭、Pdk/Mahjong
  分支 `@rules` 接线源码断言、`.notice-stack` 存在证明与限定规则块 CSS 断言。
- **高-6（结算前置条件/HUD 结构）**：计划补 `.table__settlement` 渲染前置、合法 Ddz2 视图、HUD 提示
  位于 `.table__hud` 之外的精确选择器与单边字段用例。
- **高-7（独立代码审查任务与 spec/plan 提交顺序）**：计划新增 Task 6.5 独立代码审查（BASE..HEAD，
  修复 Critical/Important 并提交）；在实现前先提交 spec/plan（含本审查记录）。
- **低优先级**：补充 helper 边界、pdk/mahjong 反向换三张、`game-page-variant`/`lobby-ux` 等回归命令、
  `.table__rule-dialog` 局部 z-index、PdkBoard Settlement 不传 props、HUD CSS 源码断言、文档
  doc-sync 规避与 `git diff --check`。

### 2026-12-23 独立代码审查（8e9d15d..24005d8）

结论：**无 Critical；Important 5 / Minor 5**，全部处置：

- **Important-1（手拼麻将复合 modeKey 违反 `modeKeyOf` 单源）**：已改为
  `findModeByKey(modeKeyOf({ id: ctx.gameType, variant: ctx.variant }))`，见 `24005d8`。
- **Important-2（非法 view 下仍套大厅换三张选择）**：条件收紧为 `!ctx && !hasViewProp`；
  补「非法 view（`gameType:'nope'`）+ 大厅换三张开 → 显示全局关」回归测试。
- **Important-3（DDZ 四带二关闭文案自指）**：改为 `关闭（两张带牌随四带二关闭）`，补
  `fourWithTwoEnabled=false && fourWithTwoPairsEnabled=true` 单测并同步本 spec §4.1。
- **Important-4（Task 7 文档/完成记录/全量验证）**：已补 `docs/client-protocol.md`、
  `docs/games/doudizhu.md`、`docs/games/paodekuai.md`、`docs/games/mahjong.md`、台账、spec/plan
  完成记录并执行全量验证（见 §10）。
- **Important-5（测试判别力缺口）**：补 WS ack 前不写 `roomSnapshot`、`data` 缺失、
  `createAndJoin` 写快照、view 麻将/sx 快照不套大厅选择、非法 view 不套大厅选择、
  table 同场景 view 覆盖 roomSnapshot 相反值、DDZ 四带二关闭文案测试。
- **Minor-1（只有 preset 的稀疏麻将快照被 parser 补默认）**：新增完整快照必需键守卫
  `isMahjongSnapshotShape`（sx 按 `SxRulesInput`/完整配置分别校验），补
  `{preset:'chengdu'}`、`{preset:'shanxi', sx:{}}` 回落测试。
- **Minor-2（陈旧注释）**：同步 MoreMenu/DdzBoard/GameRuleDialog/more-menu.test 的入口清单与
  lobby/game/table 前缀说明。
- **Minor-3（HUD 多偏差提示行长度风险）**：保留 `max-width` + 自动换行与组件/CSS 源码断言；
  本片未做真浏览器视觉走查，登记为已知边界（完整规则见规则弹层）。
- **Minor-4（helper 含静态子句）**：输出子句与 `GAME_MODES` 关键锚点由单测锁定；登记为维护锚点。
- **Minor-5（审查区间混入非本片提交）**：`08ac95e` 为并行测试服清理片文档提交，未触碰、未回滚、
  不计入本片交付。

## 10. 最终验证（2026-12-23）

- client 全量：`167 passed | 2 skipped files`（`2371 passed | 2 skipped`），仅既有环境失败
  `test/app-endpoint.test.ts`（`.mjs` SyntaxError，0 test，基线既有）；`vue-tsc --noEmit` 通过。
- shared 全量：`70 files / 828 passed`（含 `mahjong/doc-sync.test.ts`）。
- `git diff --check` 无输出；`node scripts/ledger-counts.mjs` 输出「§0 与 §1.x 逐区一致」。
- 工作区仅余既有 `M AGENTS.md`（未触碰）。
