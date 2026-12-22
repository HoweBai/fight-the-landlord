# 斗地主好友房牌型规则（另立片）

- 日期：2026-12-22
- 状态：已实现（设计与计划对抗审查、独立代码审查与全量验证已处置；见文末）
- 基线：`dev` @ `66d3086`（工作区既有 `AGENTS.md` 修改不触碰）
- 关联：`docs/superpowers/specs/2026-12-22-friend-room-custom-rules-design.md`（上一片：除山西外全玩法规则覆盖）；`docs/superpowers/plans/deviation-ledger.md`

## 1. 背景与目标

上一片（`b7d72e4..66d3086`）已完成好友房规则快照基础设施：`POST /api/rooms` 按玩法接收
`pdkRules` / `mahjongRules` / `ddzRules`（仅 `mode='practice'`），服务端合并全局默认并冻结
房间快照，`rooms.start` 优先使用快照，`RoomInfo`/视图/robot 链路已传递快照。斗地主当前
只覆盖计分规则（`DdzRulesConfig`：`bombMultiplierEnabled` / `springMultiplierEnabled` /
`multiplierCap`），牌型引擎仍是标准固定规则。

本片目标：在好友房创建时允许指定**斗地主牌型规则**，服务端合并默认、校验、冻结房间快照，
开局传递到 3 人斗地主（ddz）与二人斗地主（ddz2）；出牌校验、超时/托管自动动作、
在线/机器人规则引擎、客户端本地合法性与提示、牌型播报全部读取本局快照，而不是写死标准规则。
默认值恒等于标准规则，旧房/旧会话/无快照路径行为逐字不变。

### 产品裁决（2026-12-22）

1. 四带二按 **3 开关**：`fourWithTwoEnabled`（6 张四带二总开关）、
   `fourWithTwoPairKickerAllowed`（四带二的两张带牌可同点成对）、
   `fourWithTwoPairsEnabled`（8 张四带两对）。
2. `straightMinLength` 控制顺子最少张数，允许范围 **3..12**，默认 5；
   `pairStraightMinLength` 控制连对最少对子组数，允许范围 **2..12**，默认 3。
3. 二人斗地主与三人共用同一套 `ddzHandRules`（同一份房间/视图快照），规则表单同样展示；
   二人无机器人，提示/超时/托管共用快照。
4. 默认值全部等于标准规则；未改动表单不写牌型规则快照（沿用现有 `ddzRules` 行为）。

## 2. 范围

### 做

- 新增独立顶层字段 `ddzHandRules`（**不叫 `rules`，也不改现有 `ddzRules` 形状**）贯穿：
  建房请求、房间 meta/`RoomInfo`、`game.start` 内部 RPC、会话、对局视图、`/api/config`
  客户端默认基线、客户端好友房表单。
- 牌型规则 8 个字段：`trioWithSingleEnabled`、`trioWithPairEnabled`、
  `airplaneWithWingsEnabled`、`fourWithTwoEnabled`、`fourWithTwoPairKickerAllowed`、
  `fourWithTwoPairsEnabled`、`straightMinLength`、`pairStraightMinLength`。
- `protocol.parseHand` 增加可选规则参数（缺省标准规则）；shared autoplay/超时/托管、
  game-service 视图/会话校验、robot-service 规则决策与 DouZero 动作合法性兜底、
  config-service `/api/config`、client 规则表单/提示/本地校验/牌型播报全部规则感知。
- 文档、conformance `ROOM_META_FIELDS`、偏差台账同步。

### 不做（YAGNI）

- 不修改已完成的跑得快/麻将/山西好友房规则与快照基础设施；不动 `pdkRules` /
  `mahjongRules` / `sxRules` / `ddzRules`（计分）既有语义与表单。
- 不开放炸弹/王炸/单张/对子/三张/裸飞机的开关与比较规则；不开放 2/王在带牌中的
  「严格派/宽松派」切换；不开放飞机最短组数、顺子/连对最大长度、4 三张特判单独开关。
- 不新增后台配置键、不做数据库迁移、不改 admin 静态面；`/api/config` 只下发布局内默认值。
- 不改 `GameRuleDialog` 规则介绍弹层（仍展示全局标准规则，沿用上一片 D18 边界）。
- 不改匹配/金币场路径；无规则覆盖时行为与现在逐字一致。
- 不新增 HandType 枚举值、不改牌型播报素材/比较函数 `canBeat`。

## 3. 规则集与语义（产品已确认）

| 字段 | 默认 | 合法值 | 含义 |
|---|---|---|---|
| `trioWithSingleEnabled` | `true` | boolean | 是否允许三带一（`HandType.TrioWithSingle`） |
| `trioWithPairEnabled` | `true` | boolean | 是否允许三带二（`HandType.TrioWithPair`） |
| `airplaneWithWingsEnabled` | `true` | boolean | 是否允许飞机带翅膀：同时控制飞机带单（含 4 三张特判）与飞机带对；裸飞机不受影响，飞机最短仍 2 组 |
| `fourWithTwoEnabled` | `true` | boolean | 6 张四带二（`HandType.FourWithTwo`）总开关 |
| `fourWithTwoPairKickerAllowed` | `true` | boolean | 四带二的两张带牌是否可同点成对；**仅在 `fourWithTwoEnabled=true` 时生效**（两开关同时开才允许 4+1 对） |
| `fourWithTwoPairsEnabled` | `true` | boolean | 8 张四带两对（`HandType.FourWithTwoPairs`）开关 |
| `straightMinLength` | `5` | 整数 `3..12` | 顺子最少张数（连续单张，主体仍限 3..A，不含 2/王） |
| `pairStraightMinLength` | `3` | 整数 `2..12` | 连对最少对子组数（连续对子，主体仍限 3..A） |

补充语义：

- **默认即标准**：8 字段默认值组合出的合法牌型集合与当前 14 种牌型判定逐字一致；所有旧测试、
  旧房、旧会话、旧客户端不受影响。
- **四带二依赖**：`fourWithTwoEnabled=false` 时 6 张四带二整体非法（无论
  `fourWithTwoPairKickerAllowed`）；`fourWithTwoPairKickerAllowed=false` 时只禁「4+1 对」，
  仍允许「4+2 张异点单牌」。服务端解析允许 `fourWithTwoPairKickerAllowed=true` +
  `fourWithTwoEnabled=false` 的存储形状（与跑得快先例一致，master 关闭时后者被忽略，不报错）；
  客户端表单做联动：关闭「四带二」时强制关闭并禁用「四带二带对」勾选。
- **飞机带翅膀**：关闭时 `PlaneWithSingles`（含 4 三张特判）与 `PlaneWithPairs` 均非法；裸
  `Plane` 仍合法；带牌结构/2 与王的宽松约束不变；4 三张特判随 `airplaneWithWingsEnabled` 一起开/关。
- **顺子/连对**：`straightMinLength` / `pairStraightMinLength` 只改变最少长度；主体点数仍限
  3..A（`isContinuous` 不变），最大长度由点数自然限制（各 12 个点数，3 人局手牌上限下连对
  实际最多 10 组、二人地主 24 张牌可到 12 组）。`canBeat` 不变：仍要求同牌型、同 `length`
  （及其它既有条件）才能互压，因此缩短后的 4 张顺子只能被 4 张顺子压。
- **解析优先级不变**：`parseHand` 分支顺序保持既有（炸弹 → 四带二/四带两对 → 三带一/三带二 →
  飞机/飞机带单/飞机带对 → 4 三张特判 → 顺子 → 连对 → 单/对/三张）；禁用某牌型只让该分支
  返回不匹配，不回退改判为其它类型（例如 6 张 `3333+44` 在禁用带对后为 `Invalid`）。
- **规则快照形态**：完整 `DdzHandRulesConfig` 冻结；仅用户有改动时写入；`ddzHandRules: {}`
  是显式空覆盖（按默认冻结快照），未提供字段则不落快照且视图不出现该键。

## 4. 决策表

| # | 决策 | 结论 |
|---|---|---|
| D1 | 线上字段与命名 | 新增独立顶层字段 `ddzHandRules`（`POST /api/rooms`、房间 Redis Hash、`RoomInfo`、`StartGameRequest`、`CreateGameInput`、会话、`PlayerView`/`Ddz2PlayerView`、`ClientGameConfig.games.doudizhu`）；**不得**命名为 `rules`（`FORBIDDEN_OUTBOUND_KEYS`）。现有 `ddzRules`（计分）形状与语义不变 |
| D2 | 为什么独立字段 | 现有 `parseDdzRules` 严格拒绝未知键：若把新字段塞进 `ddzRules`，滚动部署/回滚时旧 room-service `readMeta` / 旧 game-service `loadSession`、`DdzRuntime.create` 会把新房间/新会话判成坏数据。独立字段对旧服务是未知字段（旧 room-service `readMeta` 已验证忽略未知 Hash 字段；旧 `writeMeta` 只写自己字段集不清除未知字段；旧 game-service 忽略未知 RPC/会话/视图字段）⇒ 旧服务按标准规则继续工作，而不是坏房/坏会话 |
| D3 | 建房校验与快照 | 仅 `mode='practice'` 且 `gameType='doudizhu'`（3/2 人皆可）；DTO `@IsOptional() @Allow()`（形状错误走服务层 `10001` 信封，同上一片）；controller 显式白名单透传；`RoomsService.create` 解析稀疏覆盖 → 合并 `DEFAULT_DDZ_HAND_RULES` → 冻结快照；未提供不读配置、不写快照；`{}` 冻结默认快照。不在本片读取全局配置，无 `10007` 路径 |
| D4 | 规则契约与 parser | protocol 新增 `DdzHandRulesConfig` / `DEFAULT_DDZ_HAND_RULES`（冻结）/ `parseDdzHandRules` / `isDdzHandRulesConfig` / `resolveDdzHandRules` / 范围常量；`room-rules.ts` 新增 `parseDdzHandRoomOverrides` / `mergeDdzHandRoomRules`。未知键、非对象/数组/null、类型错、越界/非整数 ⇒ `ProtocolError`；覆盖对象显式 `undefined` 视作未提供；`parseDdzHandRules(undefined)` 返回默认副本，`null` 拒绝。`resolveDdzHandRules(rules?)` 以默认值合并**部分对象**（只覆盖已定义键），`parseHand`/autoplay 入口统一经它归一，避免直接构造部分规则对象时未给字段按 falsy 静默关闭牌型 |
| D5 | 房间 meta 与开局 | `RoomMeta`/`RoomInfo` 增加可选 `ddzHandRules`；`META_FIELDS` + `OPTIONAL_META_FIELDS` 增加，`writeMeta` 用 `(source.gameType ?? DEFAULT_GAME_TYPE) === 'doudizhu' && source.ddzHandRules !== undefined` 条件（否则写空串，缺省 gameType 不得写丢快照）；`toRoomInfo` 用同样归一条件（仅 doudizhu 且存在快照时输出）；`readMeta` 错 gameType/坏 JSON/校验失败 ⇒ 坏房 `null` + error，缺字段/空串 ⇒ 缺省（旧 Hash 兼容）；`rooms.start` 读 `room.ddzHandRules` 独立于 `rules` 传给 `game.start`（3/2 人均传），`rules` 计分快照不变；不读实时配置 |
| D6 | 会话/视图/加载 | `GameSession`/`Ddz2Session` 增加可选 `ddzHandRules`；runtime `create` 若输入存在则 `parseDdzHandRules` 写入（完整配置）；视图仅在会话有快照时输出 `ddzHandRules`；`loadSession` 在二人早退分支（已是 doudizhu+2）与 3 人分支各自校验该字段（3 人分支**必须**带 `gameType === 'doudizhu'` 条件，避免误杀带无关残留字段的麻将会话），失败按坏会话 `null`（fail-closed）；旧会话无字段 ⇒ 标准默认。`game.start` 幂等复用时不因快照不同拒绝（沿用既有「首快照即真源」，可对 `ddzHandRules` 差异 WARN，不拒绝） |
| D7 | 牌型引擎 | `parseHand(cards, rules?: Partial<DdzHandRulesConfig>)` 入口经 `resolveDdzHandRules` 补全默认后按 §3 分支闸门化；`canBeat` 不变；`shared/rule/autoplay.ts` 的 `findSmallestBeatingCards(playerHand, opponentHand, rules?: Partial<DdzHandRulesConfig>)` 入口归一后全面规则感知：出牌类型闸门、顺子/连对最短长度、四带二/带对/四带两对开关、飞机翅膀开关、翅膀自检 `parseHand(candidate, rules)`；炸弹/王炸兜底不变；禁用类型不产出候选 |
| D8 | shared 状态机 | `ddz/play.ts`、`ddz2/play.ts` 的 `handlePlayCards` 传 `session.ddzHandRules` 给 `parseHand`；`handlePlayTimeout`、`ddz2/autoplay.ts` 的 `decideDdz2AutoAction` 传规则给 `findSmallestBeatingCards`；首出最小单张路径不受影响；无快照默认标准 |
| D9 | game-service | `CreateGameInput`/`StartGameRequest` 增加可选 `ddzHandRules`；`startGame` 在 `getSession` **之前**（与 `variant` 校验同位置，幂等复用分支之前）校验 `dto.ddzHandRules !== undefined && gameType !== 'doudizhu'` ⇒ `10001`，然后传入 runtime（新房间与已有非斗地主会话重试两条路径都覆盖）；`DdzRuntime`/`Ddz2Runtime` `create` 解析写入会话；`autoAction`/`ruleDecision` 走会话规则；视图输出；`loadSession` 两分支校验。机器人动作仍经 `applyRobotDecision` 权威校验；非法 ⇒ 既有规则引擎回退（此时规则引擎已规则感知） |
| D10 | robot-service | 机器人规则输入按既有 RH5 约定放入 `DdzRobotFeatures.ddzHandRules?: DdzHandRulesConfig`（`buildPublicFeatures` 从 `session.ddzHandRules` 投影，经形状守卫；旧服务缺失时回落 `view.ddzHandRules`/默认标准）；`BotPlayer.ruleDecide` 用该规则调 `findSmallestBeatingCards`；`decidePlay` 对 DouZero 返回的牌在 `isPlausible`（牌在手）之外再做**牌型/压牌合法性自检**（按实际手牌选出 `Card[]` → `parseHand(cards, rules)` → 有跟牌目标时 `canBeat`；目标来自 `features.lastMoveMeta`）。**自检对默认规则同样生效**：现有 `robot.decide.test.ts` 中 DouZero 返回不合当前目标的夹具（`[5]` 对单张 7）需改为合法可压牌或改为断言规则引擎回落；`douzero_invalid_cards` 语义扩展为「不在手 / 牌型非法 / 压不过」，同步更新 `robot.metrics.ts` 注释。**首出（`lastMoveMeta === null`，或缺失 `undefined` 按既有 WARN 视作首出）时 DouZero 返回空数组不是合法 pass**：必须按 `douzero_invalid_cards` 回落规则引擎（最小单张）；有跟牌目标时空数组仍是明确 pass（来源 `douzero`，不降级）。`lastMoveMeta === undefined` 时不得把 `undefined` 当目标传给 `canBeat`。仍允许 DouZero 先决策，保留强度；自定义规则扩大牌型时 DouZero 只是可能不用新牌型，不影响合法性 |
| D11 | 配置下发 | config-service `/api/config` 的 `games.doudizhu` 增加 `ddzHandRules: { ...DEFAULT_DDZ_HAND_RULES }`；**不新增后台配置键**、不读配置行、不改 admin；顶层键集与计数不变。旧服务端缺该键 ⇒ 客户端回落 protocol 默认基线 |
| D12 | 客户端表单 | `rest.ts` 载荷类型增加 `ddzHandRules?`；`game.vue` 斗地主规则表单扩展 8 字段（2 人/3 人共用），基线取 `store.games.doudizhu?.ddzHandRules`（形状守卫失败回落默认）；提交**稀疏 diff**（与现有 `ddzRules` 计分 diff 独立，均无改动则省略对应字段）；本地整数范围/类型校验（范围来自 protocol 常量）失败 `showGameError` 中止；四带二联动；重置恢复基线 |
| D13 | 客户端提示/牌桌/播报 | `DdzBoard` 读 `view.ddzHandRules`（旧视图缺失/坏形状回落默认）传给 `buildBeatTarget` / `suggestPlays` / `hasBeatablePlay` / `parseHand`；`hint.ts` 的顺子/连对/飞机枚举边界改从规则对象 + protocol 范围/上限常量取值，不再写死 5/3/2/10 等规则常量；**`suggestPlays` 仍只枚举单/对/三/炸弹/王炸/顺子**（其规则化仅限顺子最小长度），连对/飞机/三带/四带的跟牌存在性由 `hasBeatablePlay` 与本地合法性校验负责，不扩大候选枚举范围；`hasBeatablePlay` 与 `hint-crosscheck` 参数化规则覆盖长度缩短/加长及禁用类型；所有合法性仍委托 protocol；源码实现避免 `source-boundary` 禁词（`isStraight`/`isPair` 等）；`useTableSound` 的 `cueForPlay` 读取本局快照（store 派生 getter），`cueForPlay(cards, rules?)` 可选参数缺省标准；**不本地实现牌型规则**（M09/哑终端） |
| D14 | 文档/机械闸/台账 | 更新 `docs/games/doudizhu.md`（§4/§11/§12：§11 机器人 `isPlausible` 残留观察改为「已加牌型/压牌自检，game-service 仍为权威裁判」）、`docs/client-protocol.md`、`tools/conformance/src/slices/slice-07.2-hardening.ts` `ROOM_META_FIELDS`（13→14）及注释/文案中的字段计数、`rooms.service.ts` 中仍写「`META_FIELDS` 九个」的陈旧注释；`deviation-ledger.md` 登记本片、发布顺序/滚动窗口与已知边界；不新增 config 键计数/admin 静态计数 |
| D15 | 发布顺序与滚动窗口 | 后端（protocol 构建产物 + room-service/game-service/robot-service/config-service）先于客户端。已知降级登记台账：① 新客户端带 `ddzHandRules` 打到旧 room-service ⇒ DTO whitelist 剥离，房间按标准牌型规则创建（无报错）；② 新 room-service 写快照落到旧 game-service ⇒ 旧服务忽略新 RPC 字段，按标准牌型规则开局（旧视图无 `ddzHandRules`，客户端也按标准提示）；③ 旧客户端打自定义规则房 ⇒ 服务端按快照判合法性（非法出牌返回 `13006`），旧客户端仍按标准规则提示/本地拦截；④ 新 robot-service + 旧 game-service 或反向混合时，特征/视图快照缺失侧按标准规则，game-service 权威校验兜底；⑤ 旧 game-service 创建的无快照会话被新 game-service 幂等复用后仍按标准规则（差异仅 WARN，不拒绝）。回滚：旧 room-service 读新 Hash 忽略 `ddzHandRules`（不判坏房）；旧 `writeMeta` 不删除该 Hash 字段，回滚再升级后快照仍在；旧 game-service 忽略新会话字段，按标准规则跑 |
| D16 | 已知边界 | `GameRuleDialog` 仍展示全局规则（D18 沿用）；旧客户端无自定义牌型提示/本地校验；不做 max 长度/严格翅膀等额外规则；公告/观战/记录不新增展示字段（仍只记玩法事实） |

## 5. 实现设计

### 5.1 protocol

1. 新增 `packages/protocol/src/ddz-hand-rules.ts`（`index.ts` 导出）：
   - `DdzHandRulesConfig`（8 字段，§3 类型）。
   - `DEFAULT_DDZ_HAND_RULES`（`Object.freeze`，标准默认）。
   - `DDZ_HAND_RULE_RANGES` / `DDZ_MAX_STRAIGHT_LENGTH` / `DDZ_MAX_PAIR_STRAIGHT_LENGTH`
     等范围/上限常量（供服务端校验、客户端表单与 `hint.ts` 枚举共用，避免多处写死）。
   - `DDZ_HAND_RULES_KEYS`（8 键白名单）。
   - `parseDdzHandRules(input: unknown): DdzHandRulesConfig`：`undefined` ⇒ 默认副本；
     非对象/数组/null、未知键、类型错、越界/非整数 ⇒ `ProtocolError`；缺键补默认。
   - `resolveDdzHandRules(input?: Partial<DdzHandRulesConfig> | null): DdzHandRulesConfig`：
     以默认值合并已定义键（不抛错、不修改入参），供 `parseHand`/autoplay 等规则函数在入口防御
     部分对象；会话/视图写入前仍必须经 `parseDdzHandRules` 严格校验完整形状。
   - `isDdzHandRulesConfig(value): value is DdzHandRulesConfig`：完整形状守卫（键集精确 + 类型/范围）。
2. `packages/protocol/src/rule.ts`：
   - `parseHand(cards: Card[], rules?: Partial<DdzHandRulesConfig>)`，入口 `resolveDdzHandRules(rules)`；
     按 §3 在 `FourWithTwo`（master + pair kicker）、`FourWithTwoPairs`、`TrioWithSingle`、
     `TrioWithPair`、`PlaneWithSingles`（普通 + 4 三张特判）、`PlaneWithPairs`、`Straight`、
     `PairStraight` 分支加规则闸门；省略/部分规则保证旧调用与默认行为完全兼容。
   - `canBeat` 签名/实现不变（注释说明牌型闸门只发生在 `parseHand`）。
3. `packages/protocol/src/room-rules.ts`：
   - `DdzHandRoomRulesOverrides`（8 字段可选）+ `parseDdzHandRoomOverrides(input)`（稀疏白名单，
     形状/类型/范围错误 `ProtocolError`，显式 `undefined` 忽略）+ `mergeDdzHandRoomRules(base, overrides)`
     （以服务端 base 合并后全量 `parseDdzHandRules`）。
   - 不改现有 `DdzRulesConfig`/`parseDdzRules`/`isDdzRulesConfig`/`DdzRoomRulesOverrides`。
4. 契约字段：
   - `views.ts`：`RoomInfo.ddzHandRules?: DdzHandRulesConfig`；`PlayerView.ddzHandRules?: DdzHandRulesConfig`；
     `Ddz2PlayerView.ddzHandRules?: DdzHandRulesConfig`（注释说明仅好友房带快照时输出）。
   - `config.ts`：`ClientGameConfig.ddzHandRules?: DdzHandRulesConfig`。
   - `rpc.ts`：`StartGameRequest.ddzHandRules?: unknown`（内部 RPC，独立于 `rules`）。
   - `robot.ts`：`DdzRobotFeatures.ddzHandRules?: DdzHandRulesConfig`（RH5 规则输入边界；缺失 =
     旧服务/无快照 ⇒ 标准规则；由 game-service 从会话快照投影）。
   - 不新增 `validateOutbound` 的递归内容校验（与现有 `ddzRules` 一致；服务端入会话前已严格
     `parseDdzHandRules`，客户端再用形状守卫回落默认）。
5. 测试：新增 `packages/protocol/src/ddz-hand-rules.test.ts`，覆盖默认值、逐字段合法/非法、未知键、
   越界/非整数、`undefined` 覆盖语义、`{}`、`merge` 保留未覆盖字段、`resolveDdzHandRules` 部分对象
   不静默关闭、`isDdzHandRulesConfig`；`parseHand` 逐牌型闸门（含四带二 master/pairKicker/四带两对
   组合、三带一/二、飞机带翅膀含 4 三张特判、裸飞机不受影响、顺子/连对最短长度边界、部分规则对象、
   默认行为与既有全量牌型测试不变）。

### 5.2 shared

1. `shared/src/ddz/types.ts`、`shared/src/ddz2/types.ts`：会话增加 `ddzHandRules?: DdzHandRulesConfig`。
2. `shared/src/ddz/play.ts`：
   - `handlePlayCards`：`parseHand(cards, session.ddzHandRules)`。
   - `handlePlayTimeout`：跟牌分支 `findSmallestBeatingCards(engineHand, session.lastPlayedHand, session.ddzHandRules)`；
     首出最小单张保持不变（仍传规则保持一致）。
3. `shared/src/ddz2/play.ts`、`shared/src/ddz2/autoplay.ts`：
   - `handleDdz2PlayCards` 传 `session.ddzHandRules` 给 `parseHand`；
   - `handleDdz2PlayTimeout`、`decideDdz2AutoAction` 传规则给 `findSmallestBeatingCards`。
4. `shared/src/rule/autoplay.ts`：
   - 新增第三参数 `rules?: Partial<DdzHandRulesConfig>`，入口 `resolveDdzHandRules(rules)`；
   - `findSameTypeBeat` 对禁用牌型返回 `null`（TrioWithSingle/TrioWithPair/PlaneWithSingles/
     PlaneWithPairs/FourWithTwo/FourWithTwoPairs）；`takeRun` 的最短长度由 `MIN_RUN_LENGTH`
     改为规则派生（顺子=`rules.straightMinLength`、连对=`rules.pairStraightMinLength`、飞机=2）；
   - `takePlaneWithWings` 需 `airplaneWithWingsEnabled`，自检 `parseHand(candidate, rules)`；
   - `takeFourWithKickers`：6 张需 `fourWithTwoEnabled`，对子带牌分支需
     `fourWithTwoPairKickerAllowed`，8 张需 `fourWithTwoPairsEnabled`；
   - `takeTrioWithKickers` 按 `trioWithSingleEnabled`/`trioWithPairEnabled` 闸门；
   - 炸弹/王炸/最小单张逻辑不变；所有候选仍须满足规则下的合法牌型。
5. `shared/src/rule/rule.ts`：按需重导出 protocol 新增类型/默认值（保持 shared 稳定入口）。
6. 测试：shared 新增 autoplay 规则测试（禁用类型不出候选、顺子/连对最短长度、四带二带对关闭、
   飞机翅膀关闭、部分规则对象、默认行为回归）；ddz/ddz2 play 测试（出牌校验、超时/托管自动动作
   读取会话快照、旧会话无快照默认标准）；**更新 `packages/shared/src/ddz/play.test.ts` 的
   `findSmallestBeatingCards` spy 为转发全部参数**（`(...args)`），否则新规则第三参数被吞噬导致
   超时用例假绿/假红；覆盖自定义最短顺子/禁用牌型。`ddz2` 若存在同类 spy 一并检查。

### 5.3 room-service

1. `rooms.dto.ts`：`CreateRoomDto` 增加 `ddzHandRules?: Record<string, unknown>`（`@IsOptional() @Allow()`）。
2. `rooms.controller.ts`：`input` 白名单条件加入 `ddzHandRules`（`!== undefined`）。
3. `rooms.service.ts`：
   - `RoomMeta` / `RoomInfo` 增加可选 `ddzHandRules?: DdzHandRulesConfig`。
   - `META_FIELDS` 与 `OPTIONAL_META_FIELDS` 增加 `'ddzHandRules'`；`writeMeta` 仅
     `gameType==='doudizhu' && ddzHandRules !== undefined` 写 JSON，否则写 `''`；`readMeta`
     非空时校验 `gameType==='doudizhu'`、`JSON.parse`、`parseDdzHandRules`，失败坏房 `null` + error。
   - `create` 入参增加 `ddzHandRules?: unknown`；在既有规则/玩法/人数/底分闸与 `ddzRules` 校验
     之后（沿用上一片顺序）：仅 `practice` + `doudizhu`，否则 `10001`「仅斗地主好友房支持自定义规则」；
     `parseDdzHandRoomOverrides` + `mergeDdzHandRoomRules({ ...DEFAULT_DDZ_HAND_RULES }, overrides)`
     解析错误 `10001`；写入 `RoomMeta`（无覆盖不写）。
   - `toRoomInfo`：条件输出 `ddzHandRules`（仅存在快照时）。
4. `rooms.start.ts`：
   - `startAndAnnounce` 增加 `ddzHandRules` 参数；`game.start` 载荷独立传
     `...(ddzHandRules === undefined ? {} : { ddzHandRules })`，不塞进 `rules`；
   - `startRoomOutcome` 对 3 人/2 人斗地主均传 `room.ddzHandRules`；pdk/麻将/sx 路径不变，
     无快照旧房省略该键。
5. 测试：`rooms-custom-rules` / `rooms-ddz-hand-rules` 覆盖 create 合法/非法/未知键/越界/
   非 practice/非斗地主/2 人/空对象冻结/无覆盖不落快照；meta 读写字段集（13→14）、旧 Hash
   缺字段兼容、错玩法/坏 JSON 坏房；`toRoomInfo` 条件输出；`rooms.start` 3 人/2 人 `game.start`
   载荷含独立 `ddzHandRules` 且 `rules` 不变；controller ValidationPipe 非对象形状走服务层 `10001`；
   既有 `rooms-meta.test.ts`/`rooms.service.test.ts` 精确字段集更新；旧有 `ddzRules` 用例保持。

### 5.4 game-service

1. `games/runtime.ts`：`CreateGameInput` 增加可选 `ddzHandRules?: unknown`。
2. `game/game.service.ts`：
   - `startGame`：在 `getSession` **之前**（与 `variant` 校验同位置）校验
     `dto.ddzHandRules !== undefined && gameType !== 'doudizhu'` ⇒ `DomainError/GameError 10001`；
     传入 `runtime.create({ ..., ddzHandRules: dto.ddzHandRules })`；幂等复用分支对
     `ddzHandRules` 差异 WARN（不拒绝）——测试需覆盖「新房间」与「已有非斗地主会话 + 带字段重试」
     两条路径，避免把校验写在早退之后产生假绿。
   - `loadSession`：二人早退分支（已限定 `doudizhu`+2）校验 `ddzHandRules`（若存在则
     `parseDdzHandRules`；失败由外层 catch 记 `Corrupt session` 返回 `null`）；3 人通用分支
     **仅当 `gameType === 'doudizhu'` 且字段存在时**校验（避免误杀麻将等其它玩法带无关字段的
     会话）；不影响 `rules` 校验。补「麻将会话带无关 `ddzHandRules` 不被判坏」回归。
3. `games/ddz/runtime.ts`、`games/ddz2/runtime.ts`：
   - `create`：`if (input.ddzHandRules !== undefined) session.ddzHandRules = parseDdzHandRules(input.ddzHandRules)`；
   - `DdzRuntime.autoAction` 调 `findSmallestBeatingCards(hand, target, session.ddzHandRules)`；
     `Ddz2Runtime.autoAction` 已委托 `decideDdz2AutoAction`（其读取会话规则）。
4. `game/view.builder.ts`、`games/ddz2/view.ts`：`if (session.ddzHandRules) view.ddzHandRules = session.ddzHandRules`。
5. 机器人链路：`buildPublicFeatures` 投影 `DdzRobotFeatures.ddzHandRules = session.ddzHandRules`（存在时）；
   视图同时携带 `ddzHandRules` 供客户端提示；`ruleDecision` 走 `runtime.autoAction` 已规则感知；
   `applyRobotDecision` 权威校验失败继续按既有逻辑回退规则引擎（不得直接 pass）。
6. 测试：ddz/ddz2 runtime create/loadSession（含二人早退、3 人非 ddz 残留字段不误杀）坏
   `ddzHandRules` ⇒ null / 合法透传/无字段旧会话默认；视图输出与缺省；`autoAction`/超时/
   `game.play` 在自定义规则下拒绝禁用牌型、合法自定义顺子通过；game.robot 测试「DouZero 返回
   自定义规则下非法牌型 ⇒ 回退规则引擎得到规则感知合法动作」；`game.start` 非斗地主带字段
   `10001`（新房间 + 已有非斗地主会话重试）、幂等漂移 WARN；`buildPublicFeatures` 投影规则测试。

### 5.5 robot-service

1. `robot/bot.player.ts`：
   - 规则来源：`features.ddzHandRules` 优先（`isDdzHandRulesConfig` 通过时），缺失/坏形状回落
     `view.ddzHandRules`（兼容旧过渡），仍缺省用 `DEFAULT_DDZ_HAND_RULES`。形状守卫失败按默认规则。
   - `ruleDecide`：`findSmallestBeatingCards(req.view.hand, target, rules)`。
   - `decidePlay`：
     - 解析 `meta = features.lastMoveMeta`；`hasTarget = meta !== null && meta !== undefined`；
       `meta === undefined` 沿用既有 WARN 策略并按首出处理（不得把 `undefined` 传给 `canBeat`）。
     - **空数组**：`hasTarget` 为真 ⇒ 明确 pass（`source='douzero'`，不降级）；`!hasTarget`（首出/
       缺失 meta 视作首出）⇒ 首出不能 pass，视为非法 `douzero_invalid_cards` 回落 `ruleDecide`
       （返回最小单张），不得返回非法 pass。
     - **非空**：在 `isPlausible`（牌在手）通过后，用 `view.hand` 按点数多重集选出实际 `Card[]`，
       调 `parseHand(cards, rules)`；`hasTarget` 时再 `canBeat(parsed, meta)`；非法/压不过视为
       `douzero_invalid_cards`（既有失败计数/告警理由），回落 `ruleDecide`，不返回非法动作。
       `meta === undefined` 时只做 `parseHand` 合法性检查（按首出）。
2. 测试：robot-service `bot.player`/`robot.decide` 新增规则快照用例：规则引擎跟随自定义最短顺子/
   禁用三带一不产出；DouZero 返回被自定义规则禁用的牌组（如四带二）⇒ 自检拒绝并回落规则引擎
   合法动作（`source='rule'`）；合法 DouZero 动作仍 `source='douzero'`；首出空数组 ⇒ 回落规则引擎
   最小单张（不是 pass）；跟牌空数组 ⇒ 仍 `source='douzero'` pass；`lastMoveMeta` 缺失 ⇒ 不抛错、
   按首出处理；**同步更新既有夹具**（`robot.decide.test.ts` 中 `getMove` 返回 `[5]` 对单张 7 的
   非法响应改为 `[9]` 或断言回落 `source='rule'`，模型选择用例改用合法响应；`robot.metrics.ts`
   的 `douzero_invalid_cards` 注释/文档改为覆盖「不在手 / 牌型非法 / 压不过 / 首出空 pass」）；
   保持 `no-session-boundary` / `no-switch-in-decision` 等既有闸。

### 5.6 config-service

- `client-config.controller.ts`：`games.doudizhu` 增加 `ddzHandRules: { ...DEFAULT_DDZ_HAND_RULES }`；
  顶层键集/计数不变，不新增配置键；`client-config.test.ts` 精确 `toEqual` 更新并补字段断言。

### 5.7 客户端

1. `net/rest.ts`：`createRoom` 载荷类型增加 `ddzHandRules?: DdzHandRoomRulesOverrides`。
2. `pages/game/game.vue`：
   - 引入 `DEFAULT_DDZ_HAND_RULES` / `isDdzHandRulesConfig` / `DdzHandRulesConfig` /
     `DdzHandRoomRulesOverrides` / 范围常量。
   - `DdzFormState` 扩展 8 个牌型字段（与计分字段共存）；`resetDdzForm` 基线取
     `isDdzHandRulesConfig(store.games.doudizhu?.ddzHandRules) ? ... : DEFAULT_DDZ_HAND_RULES`，
     写入表单；watch 四带二 master，关闭时强制 `fourWithTwoPairKickerAllowed=false` 并在模板禁用。
   - 拆分/扩展 payload 构造：计分 `ddzRules` 载荷保持既有稀疏 diff 与返回值约定；新增
     `ddzHandRules` 稀疏 diff（逐字段比较基线，空对象返回忽略）；数值字段范围/整数校验失败
     `showGameError` 并中止建房；无改动时省略整个 `ddzHandRules`。
   - 模板在 `game__ddz-rules` 内加入复选框与数值输入（`data-field` 精确字段名，数值 input 的
     min/max 来自 protocol 范围常量；`fourWithTwoPairKickerAllowed` 随 master 禁用），2 人/3 人共用。
   - `createAndJoin` 同时携带非空 `ddzRules`/`ddzHandRules`。
3. `components/table/ddz/DdzBoard.vue`：
   - 从 `props.view?.ddzHandRules` 取快照（形状守卫失败回落 `DEFAULT_DDZ_HAND_RULES`）；
   - `buildBeatTarget`/`suggestPlays`/`hasBeatablePlay`/`parseHand` 全部传规则；`canBeat` 不变。
4. `game/hint.ts`：
   - `buildBeatTarget(recentActions, mySeat, rules?)`、`suggestPlays(hand, target, rules?)`、
     `hasBeatablePlay(hand, target, rules?)` 增加可选规则参数（默认标准）；
   - 所有 `parseHand` 传规则；`suggestPlays` 仍只枚举单/对/三/炸弹/王炸/顺子，仅把顺子枚举起点
     改为 `rules.straightMinLength`（不新增连对/飞机/三带/四带候选枚举）；`hasBeatablePlay`
     的连对/顺子/飞机最短与最大窗口使用规则字段 + protocol 上限常量；不本地实现牌型规则；
     不使用 `source-boundary` 禁词做本地 helper 命名。
5. `audio/play-cues.ts`：`cueForPlay(cards, rules?)` 传 `parseHand(cards, rules)`；
   `stores/game.ts` 增加 `ddzHandRules` 派生 getter（从 `ddzView` 取/守卫/默认）；
   `composables/useTableSound.ts` 将 `store.ddzHandRules` 传给 `cueForPlay`。
6. 测试：`friend-room-rules.test.ts` 覆盖配置基线、初始值、稀疏 diff 只含改动字段、
   计分+牌型混合提交、本地范围/非整数拦截、四带二联动、重置、2 人共用、无改动省略字段；
   `hint.test.ts`/`DdzBoard` 相关测试覆盖自定义最短顺子/禁用三带一/四带二带对关闭/旧视图缺失回落/
   `hasBeatablePlay` 与提示；**扩展 `hint-crosscheck.test.ts` 为参数化规则交叉验证**（至少覆盖
   `straightMinLength=3/6`、`pairStraightMinLength=2/4`、关三带一/四带二带对/飞机翅膀），保证
   `hasBeatablePlay` 零误杀在自定义规则下仍有真值；`play-cues.test.ts` 规则参数；既有默认断言不改语义。

### 5.8 文档、conformance、台账

- `docs/games/doudizhu.md`：§4 补充好友房牌型规则白名单/默认值/语义/不开放项；§11 更新机器人
  观察（`isPlausible` 已加牌型/压牌自检、game-service 仍为权威裁判、非法仍回退规则引擎）；
  §12.3/§12.5 说明二人斗地主共用 `ddzHandRules`、无机器人；实现现状表同步。
- `docs/client-protocol.md`：建房请求 `ddzHandRules`、`/api/config` `games.doudizhu.ddzHandRules`、
  `RoomInfo`/对局视图 `ddzHandRules` 说明；字段不叫 `rules`。
- `tools/conformance/src/slices/slice-07.2-hardening.ts`：`ROOM_META_FIELDS` 增加
  `'ddzHandRules'`（13→14）并更新注释/文案计数（`length` 驱动；检查所有写死字段数的文案）。
- `packages/room-service/src/rooms/rooms.service.ts`：同步 `CANCEL_IF_WAITING_LUA` 等陈旧
  「九个字段」注释为当前字段集。
- `docs/superpowers/plans/deviation-ledger.md`：新增本片条目（交付、发布顺序/滚动窗口与回滚、
  审查、验证、已知边界）。
- 检查既有 doc-sync/机械闸不受影响。

## 6. 测试判据（关键判别力）

- protocol：8 字段逐个默认/关闭/边界值；`parseHand` 每种牌型在禁用时返回 `Invalid`、开启时与
  标准一致；四带二 3 开关组合真值表（master×pairKicker×pairs）；飞机带翅膀禁用后裸飞机仍合法、
  4 三张特判随开关；`straightMinLength=3/4/6` 与 `pairStraightMinLength=2/4` 的合法/非法边界；
  未知键/错类型/越界/空对象/`undefined` 覆盖语义；`resolveDdzHandRules` 部分对象不静默关闭；
  `parseHand(cards)` 无规则参数与旧行为逐字一致。
- shared：`findSmallestBeatingCards` 在自定义规则下不产出禁用类型（尤其四带二/三带一/飞机带翅膀）、
  顺子/连对最短长度生效、四带二带对关闭时只取 2 单、默认规则全量既有 14 型测试保持；
  `handlePlayCards`/超时/ `decideDdz2AutoAction` 读取会话快照；旧会话无快照默认；**`ddz/play.test.ts`
  spy 转发第三参数**。
- room-service：建房校验/快照/字段集 14/旧 Hash 兼容/坏房/`toRoomInfo` 错玩法不输出/缺省 gameType
  写回不丢/`rooms.start` 3&2 传独立字段且不碰 `ddzRules`；旧有 pdk/mahjong/sx/ddzRules 行为回归。
- game-service：会话创建/加载（3 人 + 二人早退；非 ddz 残留字段不误杀）/视图/自动动作/机器人回退/
  `buildPublicFeatures` 规则投影；非法快照 fail-closed；`game.start` 幂等与错误码（新房间 +
  已有非斗地主会话重试均在 `getSession` 前拒绝）。
- robot-service：特征规则来源（`features.ddzHandRules` 优先、旧视图回落）+ 规则决策 + DouZero
  非法动作兜底（自定义规则下仍产出合法动作，不 pass 首出；首出空数组回退最小单张；跟牌空数组
  仍 pass；缺失 meta 不抛错）；既有夹具与指标注释同步更新。
- config-service：`/api/config` `games.doudizhu.ddzHandRules` 默认副本、顶层键集不变。
- client：表单初值/稀疏 diff/本地校验/联动/2 人；提示与本地合法性与视图快照一致、旧视图缺失回落；
  `hint-crosscheck` 自定义规则参数化验证；客户端无写死规则常量/禁词（源码闸 + 新测试）；
  既有默认提示/表单测试保持。

## 7. 错误处理与边界

- 建房 `ddzHandRules` 非对象/数组/null/未知键/类型错/越界/非整数 ⇒ `10001 BAD_PARAM`，不写
  Redis；仅 `practice` + `doudizhu`，否则 `10001`；controller 既有好友房/玩法闸顺序不变。
- `ddzHandRules: {}` ⇒ 合并默认并冻结快照；未提供 ⇒ 不写快照、`RoomInfo`/视图不出现该键。
- 房间 meta 该字段坏 JSON/错玩法 ⇒ 坏房 `null` + error；旧 Hash 缺字段/空串 ⇒ 缺省。
- 会话 `ddzHandRules` 非法 ⇒ `loadSession` fail-closed 返回 `null`（3 人/二人早退两处）。
- 无快照旧房/旧会话 ⇒ 标准默认；`ddzRules` 计分快照缺失/存在行为不变。
- 机器人：DouZero 非法动作（牌不在手或牌型/压牌不合当前规则）一律回落规则引擎（规则感知）；
  规则引擎首出最小单张永远合法，不得以非法 pass 卡死回合。
- 客户端本地校验失败只提示并中止创建，不发请求；视图/config 字段缺失或形状非法回落 protocol 默认。

## 8. 风险

- **滚动部署/回滚**：见 D15；独立字段是为避免旧严格 parser 把新快照判坏；仍需登记混合版本
  静默降级（旧服务按标准规则、旧客户端提示不匹配自定义规则）。
- **`parseHand` 规则闸门与 autoplay/提示的枚举边界**：4 三张特判、四带二 3 开关、缩短顺子/连对
  时的候选枚举与自检必须一致，否则会出现「提示/机器人给非法动作」或「合法牌被拒」；用
  protocol 单一 `parseHand` 自检 + 共享规则对象避免双真源。
- **客户端 hints 里既有标准常量**：顺子 ≥5、连对 ≥3、飞机 ≥2、窗口上限 10/12 等必须改从
  规则快照/protocol 常量读取；否则 M09/自定义规则下提示错误。
- **旧客户端兼容**：自定义牌型下旧客户端本地合法性与提示按标准规则，可能本地拦截合法自定义
  牌型或放行非法牌型（服务端 13006）；登记为发布窗口边界，不承诺旧客户端支持自定义牌型。
- **测试假绿/精确断言面**：config `/api/config` 精确 `toEqual`、room meta Hash 字段集 13→14、
  protocol `views`/`config` 形状、client 表单既有 payload 断言需同步更新；默认规则下 payload
  不含新字段，避免改变旧行为。
- **文案/错误映射**：`不支持的牌型: …` 文案必须保留（`rule-error.mapping.ts` / 规格闸依赖）；
  禁用牌型仍走既有 `13006 INVALID_CARDS`，不新增错误码。
- **性能**：`straightMinLength=3` / `pairStraightMinLength=2` 时 hint 枚举候选增多但手牌上限小；
  `hasBeatablePlay` 窗口上限保持常量封顶，避免指数枚举。

## 9. 涉及文件（预期）

- protocol：`src/ddz-hand-rules.ts`（新）、`src/rule.ts`、`src/room-rules.ts`、`src/views.ts`、
  `src/config.ts`、`src/rpc.ts`、`src/robot.ts`、`src/index.ts`、测试（新增 `ddz-hand-rules.test.ts`，
  扩展 `room-rules.test.ts` 等；`parseHand` 规则测试放在 protocol 或既有 `shared/src/rule/rule.test.ts`）。
- shared：`src/ddz/types.ts`、`src/ddz/play.ts`、`src/ddz2/types.ts`、`src/ddz2/play.ts`、
  `src/ddz2/autoplay.ts`、`src/rule/autoplay.ts`、`src/rule/rule.ts`、测试。
- room-service：`src/rooms/rooms.dto.ts`、`rooms.controller.ts`、`rooms.service.ts`、
  `rooms.start.ts`、测试（新增 `rooms-ddz-hand-rules.test.ts`，更新 `rooms-meta.test.ts`、
  `rooms.service.test.ts`、`rooms-start-custom-rules.test.ts`、`rooms-custom-rules.test.ts`）。
- game-service：`src/games/runtime.ts`、`src/game/game.service.ts`、`src/games/ddz/runtime.ts`、
  `src/games/ddz2/runtime.ts`、`src/game/view.builder.ts`、`src/games/ddz2/view.ts`、测试
  （`ddz2-runtime.test.ts`、新增 ddz runtime/view/loadSession/robot 用例等）。
- robot-service：`src/robot/bot.player.ts`、测试（`robot.decide.test.ts` / `bot.player.test.ts` 等）。
- config-service：`src/config/client-config.controller.ts`、`test/client-config.test.ts`。
- client：`src/net/rest.ts`、`src/pages/game/game.vue`、`src/components/table/ddz/DdzBoard.vue`、
  `src/game/hint.ts`、`src/audio/play-cues.ts`、`src/stores/game.ts`、
  `src/composables/useTableSound.ts`、测试（`friend-room-rules.test.ts`、`hint.test.ts`、
  `DdzBoard` 相关、`play-cues.test.ts` 等）。
- conformance/docs：`tools/conformance/src/slices/slice-07.2-hardening.ts`、`docs/games/doudizhu.md`、
  `docs/client-protocol.md`、`docs/superpowers/plans/deviation-ledger.md`。

## 10. 审查记录

### 2026-12-22 独立设计对抗审查

审查结论：无阻断项。高优先级 2 项、低优先级 8 项，均已处置如下：

- **高-1（机器人自检对默认规则也生效，打破既有非法夹具/指标语义）**：D10/5.5 明确自检对所有规则
  （含默认）生效；更新 `robot.decide.test.ts` 中 DouZero 返回 `[5]` 对单张 7 的非法夹具为合法
  可压牌或断言回落规则引擎，模型选择用例改用合法响应；`robot.metrics.ts` 的
  `douzero_invalid_cards` 注释/文档扩展为「不在手 / 牌型非法 / 压不过 / 首出空 pass」。
- **高-2（首出空数组非法 pass / `lastMoveMeta === undefined`）**：D10/5.5 明确首出（含缺失 meta
  按既有 WARN 视作首出）空数组按 `douzero_invalid_cards` 回落规则引擎最小单张；跟牌空数组仍是
  明确 pass；`undefined` 不得传给 `canBeat`；补两条用例。
- **低-1（规则输入放 features 符合 RH5）**：新增 `DdzRobotFeatures.ddzHandRules?`，由
  `buildPublicFeatures` 投影；robot-service 优先读 features、旧服务回落 view/默认。
- **低-2（`game.start` 校验位置）**：D9/5.4 明确与 `variant` 同位置——`getSession` 之前校验，
  并测新房间 + 已有非斗地主会话重试两条路径。
- **低-3（`toRoomInfo`/`writeMeta` 条件归一）**：D5/5.3 统一 `(gameType ?? DEFAULT_GAME_TYPE) ===
  'doudizhu'` 条件，补错玩法/缺省 gameType 用例。
- **低-4（3 人 `loadSession` 限定 gameType）**：D6/5.4 明确仅 `gameType==='doudizhu'` 才校验
  `ddzHandRules`，补麻将会话残留字段不误杀回归。
- **低-5（shared 超时 spy 吞第三参数）**：5.2 测试要求 `ddz/play.test.ts` spy 改为转发全部参数，
  新增自定义规则超时断言。
- **低-6（提示测试面与 `suggestPlays` 范围）**：D13/5.7 明确 `suggestPlays` 仍只枚举现有候选类型、
  仅顺子最小长度规则化；`hint-crosscheck` 参数化规则覆盖自定义长度/禁用类型；避免源码闸禁词。
- **低-7（文档/注释计数与 §11 过时观察）**：D14/5.8 增加 `doudizhu.md` §11 机器人观察、conformance
  注释/字段数文案、`rooms.service.ts` 陈旧「九个字段」注释；D15 登记旧无快照会话被新 game-service
  幂等复用的降级/WARN。
- **低-8（部分规则对象 falsy 静默禁用）**：D4/D7 新增 `resolveDdzHandRules`，`parseHand`/
  `findSmallestBeatingCards` 入口归一；补部分对象不静默关闭牌型的测试。

