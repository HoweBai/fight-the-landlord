# 好友房自定义规则（除山西麻将外全玩法）

- 日期：2026-12-22
- 状态：已实现（设计与计划对抗审查、代码审查已处置；见文末实现进度）
- 基线：`dev` @ `b7d72e4`（工作区既有 `AGENTS.md` 修改不触碰）
- 关联：`docs/superpowers/plans/2026-12-22-friend-room-custom-rules.md`

## 1. 背景与目标

当前只有山西麻将（`variant='sx'`）好友房支持创建时自定义规则：`POST /api/rooms` 的
`sxRules` 覆盖 → `RoomsService.create` 合并全局默认并冻结进 `room:{code}.sxRules`
→ `rooms.start` 读房间快照传给 `game.start`。

用户裁决（2026-12-22）：

1. **斗地主本期只做第一期**：只开放计分倍率开关（炸弹翻倍 / 春天反春翻倍 / 封顶倍数），
   不改牌型引擎与机器人。
2. **成都四变体换三张进好友房规则表单**：好友房创建时换三张开/关由规则覆盖字段决定，
   不再由大厅 `profileId` 选项决定（大厅 `profileId` 仍服务匹配/金币场）。
3. **牌型番表不下放**（与山西一致，`fanTable` 跟随后台全局默认）。

目标：跑得快、广东推倒胡、成都四变体（血战/血流/红中血战/红中血流）、斗地主（3 人/2 人）
的好友房创建时都可以提交规则覆盖，服务端合并、校验、冻结为房间快照，开局时使用快照；
对局内视图/机器人/结算读取快照，不受建房后全局配置热更新影响。

### 不做（YAGNI）

- 不开放斗地主牌型规则（四带二/飞机带翅膀/三带一/连对等）——需改牌型引擎、提示、
  DouZero 机器人，另立片。
- 不开放麻将 `fanTable` / `additiveFanTable` / `optionalFans` / 各类超时窗口 / `scoringPolicy`。
- 不新增后台配置键、不做数据库迁移、不改 admin 静态面。
- 不改匹配/金币场路径：无规则覆盖时行为与现在逐字一致（麻将 `profileId` 仍服务匹配/旧房）。
- 不改山西麻将既有 `sxRules` 协议/存储/表单行为（保留独立字段）。

## 2. 规则白名单（用户可见可配）

### 2.1 跑得快（`pdkRules`，全部 `PdkRulesConfig` 11 键）

- 牌型：`bareTrioEnabled`、`trioWithPairEnabled`、`bareAirplaneEnabled`、
  `fourWithTwoEnabled`、`fourWithTwoPairKickerAllowed`、`airplaneWings`（`pairs|singles|both`）
- 计分：`bombMultiplierEnabled`、`guanMultiplierEnabled`、`springMultiplierEnabled`、
  `baobenEnabled`、`multiplierCap`（整数 1..1024）

### 2.2 广东推倒胡（`mahjongRules.tdh`，`TdhRulesConfig` 子集）

- 开关：`allowChi`、`allowDiscardWin`、`allowMultiWin`、`allowRobKong`、`refundGangOnDraw`
- 数值：`drawWallLeft`（0..32）、`gangScores`（`melded/added/concealed` 各 0..10，
  支持子集覆盖）、`multipliers`（8 键各 1..10，支持子集覆盖）
- **不下放** `fanTable`

### 2.3 成都四变体（`mahjongRules` 顶层，`xzdd` / `xlch` / `xzdd_hz` / `xlch_hz`）

- `exchangeThreeEnabled`、`exchangeDirection`（`random|clockwise|counterclockwise|opposite`）
- `lastFourForcedHu`、`passHuMode`（`off|sameTile|sameTileOrHigherFan`）
- `minFanToHu`（0..6）、`fanCap`（1..8）
- `directGangMode`（`contract|everyone`）、`gangTransfer`（`none|toEachWinner|split`）、
  `refundOnDraw`（`nonReadyAll|kongDeclarerOnly`）
- `huazhuMode`（`payEach|burn48|off`）、`huazhuPayees`（`active|nonFlowerPig`）、
  `chajiaoEnabled`、`chajiaoAllSameState`（`none|pay`）
- 红中两变体（`xzdd_hz` / `xlch_hz`）追加 `mahjongRules.hz` 子集：
  - `hongzhong`: `discardable`、`discardHuable`、`discardMeldable`、`meldable`、`exchangeable`
  - `wildcard`: `substituteLackSuit`、`asWinningTile`、`useInClaims`
  - `fan`: `sevenPairsWithWildcard`、`goldenWaitMode`（`off|natural|effective`）
  - `other`: `tingIncludesRedDragon`
  - 依赖冲突（`discardMeldable`/`discardHuable` 等）在合并后由 `parseHzRules` 校验
- 换三张开/关：好友房由 `exchangeThreeEnabled` 覆盖决定，**不受**大厅
  `exchangeThreeSelectable` 门控（该键只控制大厅匹配选项是否可选）；变体开关/玩法开关闸不变。

### 2.4 斗地主（`ddzRules`，3 人 / 2 人共用）

- `bombMultiplierEnabled`（默认 `true`）
- `springMultiplierEnabled`（默认 `true`）
- `multiplierCap`（`null` = 不封顶；或整数 1..1024）
- 默认全开 + 不封顶 ⇒ 既有结算逐字不变。改牌型/叫抢/发牌一律不做。

## 3. 决策表

| # | 决策 | 结论 |
|---|---|---|
| D1 | 线上字段 | `POST /api/rooms` 新增 `pdkRules?` / `mahjongRules?` / `ddzRules?`（仅覆盖对象，独立于既有 `sxRules`）；`CreateRoomDto` 用 `@IsOptional() @Allow()` 声明（**不用 `@IsObject()`**：class-validator 会在 Nest ValidationPipe 层直接返回非信封 400，客户端会误当 `10007`；`@Allow` 只保留白名单字段，形状校验统一落服务层返回 `10001` 信封）；controller 显式白名单透传 |
| D2 | 允许范围 | 仅 `mode='practice'`（好友房）；必须与 `gameType` 匹配：`pdkRules`⇔`paodekuai`，`ddzRules`⇔`doudizhu`，`mahjongRules`⇔`mahjong` 且 variant≠`sx`；同时带 `profileId` + `mahjongRules` ⇒ `10001`；`sx` 仍只走 `sxRules`。错误优先级：controller 既有 12006/12012 闸仍先于服务层 10001（沿用既有语义） |
| D3 | 合并策略 | 服务端读全局默认（pdk: `configCache.pdkRules()`；麻将: `configCache.mahjongRules(variant)`；斗地主: `DEFAULT_DDZ_RULES`）→ 白名单覆盖合并（嵌套对象逐键合并，不给的子键沿用全局默认）→ strict parser 全量校验（含 hz 依赖）。**tdh 特殊**：`parseMahjongRules({preset:'tuidaohu'})` 只接受 4 键，合并必须构造 `{preset:'tuidaohu', rulesVersion, claimWindowMs, tdh: 合并后对象}` 再 parse；`base` 无 `tdh` 时按 `DEFAULT_TDH_RULES` 作为基底。**preset-variant 严格校验**：tdh 必须 `preset='tuidaohu'`；hz 必须 `preset='chengdu_hz'`；xzdd/xlch 必须 `preset ∈ {chengdu, sbr}`（不复用宽松的 `assertMahjongRulesVariant`）。`base` preset/variant 不匹配 ⇒ 配置不可用（`10007`），不得归成用户 `10001` |
| D4 | 房间快照存储 | `RoomMeta` 新增 `pdkRules?` / `mahjongRules?` / `ddzRules?`；Redis Hash 新增三字段（无则写 `''`，读侧空串=缺省）；三字段加入 `OPTIONAL_META_FIELDS`（旧 Hash 缺键不判坏房）；readMeta 严格解析，错 gameType/variant/preset/JSON/与 profileId 冲突 ⇒ 坏房 `null` + error；`sxRules` 保持原样 |
| D5 | 校验时机与错误码 | 请求形状/范围/互斥错误 ⇒ `10001 BAD_PARAM`（不写 Redis）；读全局规则配置时 `configCache` 抛错（配置行存在但非法等）⇒ `10007 UPSTREAM_UNAVAILABLE`（复用 sx 既有语义；仅当该玩法提供了覆盖时读取）。注：`configCache` 在快照为空（`snapshot=null`）或缺行时返回代码默认值而非抛错，该情形不视为失败（与 SX 先例一致）；测试按此语义写 |
| D6 | 开局解析 | `rooms.start` 优先读房间快照：pdk `room.pdkRules ?? configCache.pdkRules()`；麻将非 sx `room.mahjongRules`（命中则不再读 `configCache.mahjongRules`、不再套 `profileId`）；sx 原逻辑；斗地主/二人斗地主 `room.ddzRules` 透传 `game.start({ rules })` |
| D7 | 入房兼容 | 房间带 `mahjongRules` 快照时，REST/WS `join` 只校验 `baseVariant` 相等，忽略客户端 `profileId` 规范值相等与 `exchangeThreeSelectable` 门控（换三张由房间快照决定）；无快照房保持既有 profile 相等逻辑 |
| D8 | 游戏服务 | 麻将/跑得快已把 `dto.rules` 存入会话并下发视图/机器人，无需改核心；斗地主/二人斗地主会话新增可选 `rules?: DdzRulesConfig`，runtime 解析写入，视图按需带 `ddzRules`，`settle` 按规则计算倍率；旧会话无 `rules` ⇒ 默认全开不封顶 |
| D9 | 客户端配置 | `/api/config` 的 `games.paodekuai` 增加 `pdkRules`，`games.doudizhu` 增加 `ddzRules`（均为服务端计算的默认值；麻将已有 `mahjongRules`）；**`MahjongRulesClientView` 增加 `refundOnDraw`/`huazhuPayees`/`chajiaoAllSameState` 3 字段**（表单需要完整服务端初值与白名单一致；同步更新 protocol `client-view.test.ts` 的禁用列表与键集）；旧服务端缺 `pdkRules`/`ddzRules` 或形状非法 ⇒ 客户端用 protocol 默认常量作**基线**（仅 diff 比较，不直接提交，见 D15） |
| D10 | 客户端好友房表单 | `game.vue` 好友房弹层按当前玩法/变体渲染规则表单（SX 原样；新增斗地主/跑得快/推倒胡/成都四变体/红中扩展组）；**提交只含用户改动字段的稀疏覆盖对象**（相对打开表单时的服务端基线逐字段/逐嵌套子键 diff；无改动时成都四变体仍发送空覆盖对象 `mahjongRules: {}` 让服务端按当前全局规则冻结房间快照——保证房间形态/列表过滤/派生 profileId/旧客户端一致；其余玩法无改动则**省略整个覆盖字段**）；数值越界/非整数、红中依赖冲突在本地校验拦截；麻将非 sx 创建**不**发送 `profileId`；创建后自进房传 `knownProfileId=null`（已知无 profile，不再回落大厅 `activeMahjongProfileId`） |
| D11 | 房型信息 | `RoomInfo` 条件输出 `pdkRules`/`mahjongRules`/`ddzRules`（仅对应房间存在快照时）；`sxRules` 不变；非对应玩法不出现新键。**旧客户端兼容**：成都四变体带 `mahjongRules` 快照的房间，`toRoomInfo` **派生输出**（不落盘）与 `exchangeThreeEnabled` 一致的 `profileId`（`optionMahjongProfile(variant, exchange)`，如 `xzdd_exchange_on/off`）；房间 meta 的 `profileId` 仍缺省，join 放宽依据是 `room.mahjongRules !== undefined` |
| D12 | 协议落点 | `parsePdkRules`/`DEFAULT_PDK_RULES` 迁入 protocol（保留 `Object.freeze` 与 `undefined/null ⇒ 副本` 语义；shared 原路径 re-export 保持兼容）；新增 `packages/protocol/src/room-rules.ts` 承载各玩法覆盖类型、partial 解析、合并与快照校验，并导出 `isPdkRulesConfig`/`isDdzRulesConfig` 供客户端校验配置形状；`ClientGameConfig` 增加 `pdkRules?`/`ddzRules?`；同步更新 `rpc.ts` 的 `StartGameRequest.rules` 注释 |
| D13 | 文档/机械闸 | 更新 `tools/conformance/src/slices/slice-07.2-hardening.ts` 的 `ROOM_META_FIELDS`（10→13）；更新 `docs/client-protocol.md` 与 `docs/games/paodekuai.md`、`docs/games/guangdong-tuidaohu.md`、`docs/games/mahjong.md`、`docs/games/shanxi-mahjong.md` 的建房规则说明；不改 config 键计数/admin 静态计数 |
| D14 | 客户端列表过滤 | `filterRoomsByVariant`：带 `mahjongRules` 快照的麻将在同变体内**不受大厅 `activeMahjongProfileId` 过滤**（始终展示）；无快照房维持现有 profile 过滤；房间标签换三张优先读 `room.mahjongRules.exchangeThreeEnabled`（tdh/sx 不显示换三张标签）；既有 `game-mahjong-exchange-ui.test.ts` 的 profile 过滤/进房用例保持，并补快照房用例 |
| D15 | 客户端载荷去向 | `createAndJoin` 去掉 `profileField()`；麻将非 sx 只附带非空 `mahjongRules` diff（成都四变体空 diff 发 `{}`）；创建成功后的 join 以 `knownProfileId=null` 表示「已知该房无 profile」`resolveJoinProfile` 直接返回 `undefined`（不回落大厅选项）；列表点击仍取 `room.profileId`（快照房为服务端派生值）；手输未知房号保留既有回落语义 |
| D16 | 发布顺序 | 后端（protocol 构建产物 + config-service/room-service/game-service）全部先于客户端发布；滚动窗口内旧 room-service 的 DTO whitelist 会静默剥离新字段、旧 game-service 会忽略 ddz rules、旧 `readMeta` 会忽略新字段——不承诺跨版本兼容，登记 `deviation-ledger.md`。客户端表单对坏/缺失配置仅作基线 diff，不主动提交未改动字段，降低静默覆盖面 |
| D17 | 红中表单联动 | 红中表单按 `HZ_RULE_DEPENDENCIES` 做 UI 联动：`discardMeldable` 仅在 `meldable && discardable` 时可勾选，否则强制取消；`discardHuable` 仅在 `discardable && wildcard.asWinningTile` 时可勾选，否则强制取消；build 前再做一次依赖校验，违例本地报错不发请求（同 SX 报听→包牌联动先例） |
| D18 | 已知边界 | 规则介绍弹层 `GameRuleDialog` 仍展示服务端全局规则（好友房自定义规则以牌桌视图快照 `mahjongRules`/`pdkRules`/`ddzRules` 为准），不在本片改弹层；斗地主 HUD/结算仍显示「春天」事实字段，但 `multiplier` 按开关计算（`view.ddzRules` 已下发，展示增强另立片）；斗地主牌型规则另立片 |

## 4. 实现设计

### 4.1 protocol

1. `packages/protocol/src/pdk/rules.ts`：
   - 保留 `PDK_AIRPLANE_WINGS` / `PdkRulesConfig`，迁入 `DEFAULT_PDK_RULES`、`parsePdkRules`
     （引入 `ProtocolError` 自 `../validate`；`validate.ts` 不 import 本文件，无环）。
   - `packages/shared/src/pdk/rules.ts` 改为 re-export protocol（保持 `@fight-the-landlord/shared`
     既有引用不变）。
2. 新增 `packages/protocol/src/room-rules.ts`（`index.ts` 导出）：
   - `DdzRulesConfig` / `DEFAULT_DDZ_RULES` / `parseDdzRules` / `parseDdzRoomOverrides` /
     `mergeDdzRoomRules`。
   - `PdkRoomRulesOverrides` / `parsePdkRoomOverrides` / `mergePdkRoomRules`。
   - `TdhRoomRulesOverrides`、`ChengduRoomRulesOverrides`、`HzRoomRulesOverrides`、
     `MahjongRoomRulesOverrides`、`parseMahjongRoomOverrides(variant, input)`、
     `mergeMahjongRoomRules(variant, base, overrides)`、
     `parseMahjongRoomRulesSnapshot(variant, input)`（按变体族校验 preset：tdh⇒`tuidaohu`，
     hz⇒`chengdu_hz`，xzdd/xlch⇒`chengdu`/`sbr`；均拒绝 `sx`/`shanxi`）。
   - `isPdkRulesConfig` / `isDdzRulesConfig` 形状守卫（客户端读 `/api/config` 基线用）。
   - 解析器统一：未知键/非对象/越界/类型错 ⇒ `ProtocolError`；覆盖对象中显式 `undefined`
     视作未提供（与 `parseSxRoomOverrides` 一致）；`fanTable` 在所有覆盖解析中均为未知键。
   - 合并：以服务端全局 base 为基础逐字段覆盖（嵌套 `gangScores`/`multipliers`/`hz` 分组
     逐键合并），再按 preset 造出完整输入回调现有 strict parser 做全量校验（保留互斥/依赖规则）。
     **tdh**：构造 `{preset:'tuidaohu', rulesVersion, claimWindowMs, tdh: mergedTdh}`（不把
     完整 25 键 `MahjongRulesConfig` 传给 `parseMahjongRules`，否则被 `unknown key` 拒）；
     `base.tdh` 缺失时用 `DEFAULT_TDH_RULES` 作为基底；快照解析复用
     `parseMahjongRulesSnapshot` 提取 4 键的逻辑。
   - 严格 preset 校验函数（内部）：不改变现有宽松 `assertMahjongRulesVariant` 的行为，
     但在房间规则合并/快照读取/配置读取处要求 tdh⇒`tuidaohu`、hz⇒`chengdu_hz`、
     xzdd/xlch⇒`chengdu`/`sbr`。
3. `packages/protocol/src/views.ts`：
   - `RoomInfo` 增加可选 `pdkRules?: PdkRulesConfig`、`mahjongRules?: MahjongRulesConfig`、
     `ddzRules?: DdzRulesConfig`（仅字段声明；sx 仍 `sxRules`）。
   - `PlayerView` / `Ddz2PlayerView` 增加可选 `ddzRules?: DdzRulesConfig`。
4. `packages/protocol/src/config.ts`：`ClientGameConfig` 增加可选 `pdkRules?: PdkRulesConfig`、
   `ddzRules?: DdzRulesConfig`（顶层键集不变，`games` 内部字段）。
5. `packages/protocol/src/mahjong/client-view.ts`：`MahjongRulesClientView` /
   `mahjongRulesClientView` / `MAHJONG_RULES_CLIENT_KEYS` 增加 `refundOnDraw`、
   `huazhuPayees`、`chajiaoAllSameState`；更新 `client-view.test.ts` 的键集/禁用列表。
5. 新增 protocol 单测覆盖：各玩法默认/合法覆盖/未知键/越界/`fanTable` 拒绝/互斥/
   hz 依赖/preset-variant 不匹配/嵌套子集合并保留全局非覆盖子键。

### 4.2 shared

- `shared/src/ddz/types.ts`、`shared/src/ddz2/types.ts`：`rules?: never` 改为
  `rules?: DdzRulesConfig`。
- `shared/src/ddz/settle.ts`：`const rules = session.rules ?? DEFAULT_DDZ_RULES`；
  导出 `computeDdzMultiplier(bidMultiplier, bombCount, springMultiplier, rules)`：
  `bidMultiplier * (bomb ? 2^bombCount : 1) * (spring ? springMult : 1)`，若 `multiplierCap != null`
  取 `Math.min(cap)`。`settleGame` 使用它。
- `shared/src/ddz2/settle.ts`：复用同一 helper 计算倍率（默认行为不变）。

### 4.3 room-service

1. `rooms.dto.ts`：`CreateRoomDto` 增加 `pdkRules?` / `mahjongRules?` / `ddzRules?`，
   均 `@IsOptional() @Allow()`（`@Allow` 保留白名单、不在 ValidationPipe 层抛非信封 400；
   由服务层返回 `10001` 信封）。
2. `rooms.controller.ts`：`input` 白名单构造加入三字段条件展开（`!== undefined`）；
   其余入口闸（好友房 12006、变体 12012）顺序不变。
3. `rooms.service.ts`：
   - `RoomMeta` / `RoomInfo` 新字段与 `META_FIELDS`/`OPTIONAL_META_FIELDS`。
   - `create` 入参新字段；在既有关卡（变体/玩法/人数/底分）后执行规则解析：
     - 互斥/范围校验（D2）；`pdkRules`/`ddzRules`/`mahjongRules` 形状非 object/数组 null ⇒ `10001`。
     - 读取全局默认（pdk/mahjong，抛错 ⇒ `10007`；**preset-variant 不匹配也按配置不可用 `10007`**），
       合并覆盖，协议解析异常 ⇒ `10001`；ddz 直接合并 `DEFAULT_DDZ_RULES`。
     - 写 meta：三快照字段；`mahjongRules` 存在时显式写 `variant`（缺省 `xzdd`）。
   - `writeMeta`：新字段按玩法写 JSON 或 `''`，绝不写 `"undefined"`。
   - `readMeta`：解析/校验三字段（错误玩法/变体/缺 preset/JSON 坏 ⇒ 坏房 `null` + error）；
     `mahjongRules` 与 `profileId`/`sx` 互斥视为坏房。
   - `toRoomInfo`：条件输出三快照字段；成都四变体带 `mahjongRules` 快照时派生输出
     `profileId`（`optionMahjongProfile(variant, exchangeThreeEnabled)`；不写入 meta）。
   - `join`（REST）：D7 放宽逻辑（以 `room.mahjongRules !== undefined` 判据，不以派生的
     RoomInfo.profileId 判据）。
   - `setSxRulesSnapshot` 不变。
4. `gateway/message.router.ts` `handleJoin`：与 REST `join` 同步 D7 放宽逻辑（两处同语义，
   注释交叉引用；仅麻将房且 `room.mahjongRules !== undefined` 时生效）。
5. `rooms.start.ts`：
   - `rules` 变量类型扩展含 `DdzRulesConfig`。
   - pdk：`room.pdkRules ?? configCache.pdkRules()`（快照命中不读配置）。
   - 麻将非 sx：`room.mahjongRules` 命中则用
     `parseMahjongRoomRulesSnapshot(baseVariant, room.mahjongRules)`（不再读全局/不套 profile）；
     否则维持现有 `configCache.mahjongRules` + `profileId` 路径（读取后做严格 preset 校验，
     不匹配按既有 rules 失败路径处理）。
   - 斗地主/二人斗地主：`rules = room.ddzRules`（无快照则为 `undefined`）。
   - 既有 sx 分支、变体/开关闸、失败重试语义不变。

### 4.4 game-service

- `games/ddz/runtime.ts`、`games/ddz2/runtime.ts`：`create` 中若 `input.rules !== undefined`
  则 `parseDdzRules(input.rules)` 并写入 `session.rules`（无则不写键，保持旧会话形状）。
- `game/view.builder.ts`（3 人）与 `games/ddz2/view.ts`：仅当 `session.rules` 存在时
  在视图上附加 `ddzRules`。
- `game/game.service.ts` `loadSession`：斗地主/二人斗地主会话若带 `rules`，用 `parseDdzRules`
  校验，失败按坏会话 `null`（fail-closed）；**二人斗地主早退分支与 3 人末尾分支两处都要校验**。
- 麻将/跑得快 runtime 无需改（已按 `input.rules` 解析并存入 `session.rules`，视图/机器人特征已用快照）。

### 4.5 config-service

- `client-config.controller.ts`：
  - 新增 `readPdkRules(byKey)`：读取现有 `game.paodekuai.*` 11 键组成输入（缺键走
    `DEFAULT_PDK_RULES`），`parsePdkRules` 校验；非法 ⇒ WARN + 不下发（客户端回落默认）。
  - `games.paodekuai` 附 `pdkRules`（合法时）；`games.doudizhu` 附 `ddzRules`
    （`DEFAULT_DDZ_RULES` 副本）。
  - 顶层键集、麻将 `mahjongRules` 既有逻辑不变。

### 4.6 客户端

1. `net/rest.ts`：`createRoom` 载荷类型增加 `pdkRules?`/`mahjongRules?`/`ddzRules?`（引用 protocol 类型）。
2. `pages/game/game.vue`：
   - 引入三套表单状态（当前玩法判定）：
     - 斗地主：`bombMultiplierEnabled`、`springMultiplierEnabled`、`multiplierCap`；
       基线 `isDdzRulesConfig(store.games.doudizhu?.ddzRules) ? ... : DEFAULT_DDZ_RULES`。
     - 跑得快：全 11 键；基线 `isPdkRulesConfig(store.games.paodekuai?.pdkRules) ? ... : DEFAULT_PDK_RULES`。
     - 麻将非 sx：按 `activeVariant` 取 `store.mahjongRulesByVariant[variant]`（缺失/旧视图缺
       3 个新增字段时逐字段回落 protocol 默认 `DEFAULT_TUIDAOHU_RULES` /
       `DEFAULT_CHENGDU_RULES` / `DEFAULT_CHENGDU_HZ_RULES`）；渲染对应字段组（tdh 组 /
       成都组 / 红中组）。打开弹层或切换玩法时重置基线。
   - 模板：SX 表单保持原 class/data-field；新增各玩法表单块（独立 class 便于测试：
     `game__rule-form` + `game__ddz-rules` / `game__pdk-rules` / `game__mahjong-rules`），
     数值输入带范围属性；高级数值可折叠（沿用 SX 折叠交互模式）。
   - **载荷构造为 diff**：每个字段/嵌套子键与基线比较，只输出有变化的键；无任何变化则返回
     `undefined`（createAndJoin 不附该覆盖字段）；SX 仍按既有全量 `sxRules` 提交不变。
     数值越界/非整数、红中依赖冲突在本地报错（`showGameError`）并中止创建；
     ddz `multiplierCap` 留空 ⇒ 仅当基线非 null 时输出 `null`（改动时）。
   - 红中联动见 D17。
   - `createAndJoin`：按玩法附加对应**非空**覆盖字段；麻将非 sx 不附 `profileId`；
     SX 路径不变。创建成功后 `join()` 传 `knownProfileId = res.data?.profileId ?? null`。
   - `resolveJoinProfile`：`knownProfileId === null` ⇒ 直接返回 `undefined`（不回落大厅选项）。
   - `filterRoomsByVariant`：同变体下带 `mahjongRules` 快照的房间始终保留，不按大厅
     `activeMahjongProfileId` 过滤；无快照房维持既有 profile 过滤（D14）。
   - `roomVariantLabel`：成都四变体的换三张标签优先读 `room.mahjongRules?.exchangeThreeEnabled`
     （缺省再回落 `room.profileId` 的 profile 选项）；tdh/sx 不显示换三张标签。
3. `composables/useClientConfig.ts` / `stores/game.ts`：`games` 已整体透传；形状守卫
   `isPdkRulesConfig`/`isDdzRulesConfig` 在表单基线解析处使用；`MahjongRulesClientView`
   归一化保持兼容旧服务端缺 3 字段。

### 4.7 测试、文档与机械闸

- 单测：protocol 新增 `room-rules.test.ts`（含 tdh 合并/preset/snapshot/依赖）；
  shared `ddz/settle` 新用例；game-service ddz/ddz2 runtime/view/loadSession（含 ddz2 早退）；
  room-service create/meta/start/join（REST+WS 两处）/controller dto（含 ValidationPipe 层
  非对象/数组形状走服务层 10001）；config-service client config；
  client 表单（各玩法显示/初值/稀疏 diff 载荷/本地校验/不发送 profileId/knownProfileId null/
  快照房列表过滤与标签/红中联动/旧视图缺字段回落）。
- 既有断言更新：room-service meta Hash 精确字段集（10→13，`rooms-meta.test.ts`、
  `rooms.service.test.ts`）；config-service `/api/config` 精确 `toEqual`（新增 `pdkRules`/
  `ddzRules`）；protocol `client-view.test.ts` 键集与禁用列表（3 字段转正）；
  client `game-mahjong-exchange-ui.test.ts` 过滤/进房用例与 `game-page-variant.test.ts`
  精确载荷断言（无改动时 diff 为空 ⇒ 既有载荷不变，需确认显式 profileId 用例）。
- conformance：`slice-07.2-hardening.ts` `ROOM_META_FIELDS` 加三字段并更新注释/计数文案。
- 文档：`docs/client-protocol.md` 建房规则覆盖说明；`docs/games/paodekuai.md`、
  `docs/games/guangdong-tuidaohu.md`、`docs/games/mahjong.md`、`docs/games/shanxi-mahjong.md`
  补充/同步好友房规则覆盖白名单（注意 `packages/shared/src/mahjong/doc-sync.test.ts` 断言，
  不引入旧键字样）；
  `docs/superpowers/plans/deviation-ledger.md` 记录本片与滚动部署窗口。

## 5. 错误处理与边界

- 覆盖对象非对象/数组/null、未知键、类型错、越界、互斥（如 `baopai` 类依赖、hz 依赖、
  tdh preset 不匹配）⇒ `10001 BAD_PARAM`，不写任何 Redis 键。DTO 用 `@Allow`，形状错误
  经服务层返回信封（不落 ValidationPipe 默认 400）。
- 配置不可用（`configCache.pdkRules()` / `mahjongRules()` 抛错；或 base preset 与变体不匹配）
  ⇒ `10007 UPSTREAM_UNAVAILABLE`，不写房间。缓存为空/缺行返回默认值不算失败（D5）。
- controller 既有 12006（好友房关闭）/12012（变体关闭）先于服务层 10001。
- 覆盖仅 `practice` 生效；匹配/金币场永远不读覆盖字段。
- 旧房 Hash 缺新字段 ⇒ 省略；旧房读侧行为不变。新字段出现于错误玩法/坏 JSON/错 preset ⇒
  坏房 `null`（与 `sxRules` 同纪律）。`mahjongRules` 与 `profileId` 或 `sx` 同时出现 ⇒ 坏房。
- 房间带麻将规则快照时 join 忽略客户端 `profileId` 相等与大厅 `exchangeThreeSelectable`
  门控；`baseVariant` 仍必须一致；客户端未知/非法 `profileId` 仍 `10001`
  （`resolveMahjongProfileRequest` 的 `ok=false`）。
- 斗地主旧会话无 `rules` ⇒ 默认全开不封顶（既有结算不变）；新快照只在房间 meta 有
  `ddzRules` 时进入 `game.start`。
- 滚动部署窗口的静默降级按 D16 登记；`toRoomInfo` 派生 `profileId` 为旧客户端提供兼容
  （不落盘、不作为服务端 join 判据）。

## 6. 风险

- 字段名 `rules` 是禁出站键：房间/视图一律用玩法前缀（`pdkRules`/`mahjongRules`/`ddzRules`）。
- client 配置对象形状测试面较大（config-service/client 夹具），需同步更新精确断言。
- 麻将覆盖字段多（尤其红中 11 项），表单易漏字段；用白名单常量化 + protocol 单测双向覆盖
  （每个白名单键既可被服务端接受，也会被表单提交）。
- 换三张从 `profileId` 迁移到好友房表单后，客户端创建好友房不得再带 `profileId`
  （否则被服务端 `10001` 拒绝）；创建后自进房不再回落大厅 profile（`knownProfileId=null`），
  房间列表过滤对快照房放行；服务端派生 `profileId` 兜底旧客户端。
- 客户端 diff 提交：不改动的字段不发送，因此验证必须覆盖「改了某字段 → payload 只含该字段」
  与「未改 → payload 无覆盖字段」两类。
- `MahjongRulesClientView` 增加 3 字段会改变 protocol/config 视图键集，需同步更新
  `client-view.test.ts` 与依赖精确键集的测试；旧服务端视图缺这 3 字段时表单按默认基线回落。

## 7. 涉及文件（预期）

- protocol：`src/pdk/rules.ts`、`src/room-rules.ts`（新）、`src/index.ts`、`src/views.ts`、
  `src/config.ts`、`src/rpc.ts`、`src/mahjong/client-view.ts`、测试。
- shared：`src/pdk/rules.ts`、`src/ddz/types.ts`、`src/ddz/settle.ts`、`src/ddz2/types.ts`、
  `src/ddz2/settle.ts`、测试。
- room-service：`src/rooms/rooms.dto.ts`、`rooms.controller.ts`、`rooms.service.ts`、
  `rooms.start.ts`、`src/gateway/message.router.ts`、测试 + helpers。
- game-service：`src/games/ddz/runtime.ts`、`src/game/view.builder.ts`、
  `src/games/ddz2/runtime.ts`、`src/games/ddz2/view.ts`、`src/game/game.service.ts`、测试。
- config-service：`src/config/client-config.controller.ts`、测试。
- client：`src/net/rest.ts`、`src/pages/game/game.vue`、`src/composables/useClientConfig.ts`、
  `src/stores/game.ts`、相关测试。
- conformance/docs：`tools/conformance/src/slices/slice-07.2-hardening.ts`、`docs/client-protocol.md`、
  `docs/games/paodekuai.md`、`docs/games/guangdong-tuidaohu.md`、`docs/games/mahjong.md`、
  `docs/games/shanxi-mahjong.md`、`docs/superpowers/plans/deviation-ledger.md`。

## 8. 审查记录

### 2026-12-22 独立设计对抗审查

审查分级问题及处置：

- **阻断-1（列表过滤/旧客户端互操作）**：已补 D11（`toRoomInfo` 派生 `profileId` 兜底旧客户端）、
  D14（`filterRoomsByVariant` 对快照房放行）、D15（创建后自进房 `knownProfileId=null`）。
- **阻断-2（客户端视图缺 3 个成都字段）**：已扩展 `MahjongRulesClientView` 增加
  `refundOnDraw`/`huazhuPayees`/`chajiaoAllSameState`（D9/4.1），并改客户端为基线 diff 提交
  （D10），不再用缺字段的常量整包覆盖全局默认。
- **高-3（DTO 形状校验错码）**：改 DTO 用 `@IsOptional() @Allow()`（D1/4.3），服务层统一
  返回 `10001` 信封；补 ValidationPipe 层契约测试（4.7）。
- **高-4（tdh 合并/严格 preset）**：已明确 tdh 4 键构造、base 缺失 `tdh` 用默认、严格
  preset-variant 校验与配置不可用 `10007`（D3/4.1/4.3）。
- **高-5（滚动部署静默降级）**：已增 D16 发布顺序与 deviation-ledger 登记。
- **高-6（陈旧/缺失配置全量覆盖）**：已改客户端只提交 diff（D10/4.6），无改动省略覆盖字段。
- **高-7（红中依赖联动）**：已增 D17 红中联动与本地依赖校验。
- **低-8（回归测试面）**：已补入 4.7 具体测试清单。
- **低-9（配置形状守卫/规则弹层差异）**：已增 D12 形状守卫；GameRuleDialog 差异登记 D18。
- **低-10（细节）**：已更新文档实际文件名、ddz2 早退分支 loadSession 校验、错误优先级、
  configCache 失败语义、DdzBoard 展示边界、pdk 迁移保留 freeze 语义（D5/D12/4.4/4.7/D18）。

### 2026-12-22 独立代码审查（b7d72e4..c8fe7a6）

- **C1（Critical：成都四变体未改表单建房无快照 → 列表被 profile 过滤隐藏）**：已修复——客户端对成都四变体空 diff 仍发送 `mahjongRules: {}`；服务端按全局冻结快照 → 列表可见/派生 profileId/旧客户端一致。补客户端测试（未改表单创建 payload 含 `{}`）。
- **I1（规则校验早于既有 12012 闸）**：已修复——override 范围/形状校验移到 `gameEnabled`/`supportsRoomPlayerCount`/底分档位闸之后；`profileId + mahjongRules` 互斥提前到 selectable 闸之前；补顺序测试。
- **I2（滚动部署偏差未登记）**：已在 `deviation-ledger.md` 登记发布顺序与三类静默降级。
- **I3（3 人 loadSession 坏 rules 缺测试）**：已补 3 人坏 rules ⇒ null 回归测试。
- **Minor 处置**：protocol `isPdkRulesConfig`/`isDdzRulesConfig` 拒绝未知键；tdh 快照拒绝未知顶层键（允许完整 MahjongRulesConfig 已知键，因房间存完整快照）；config-service `readMahjongRules` 对 tdh 严格 `preset=tuidaohu`；补 tdh `rulesVersion`/`claimWindowMs` 保留 base 断言；补客户端跑得快越界本地拦截测试；`rooms-custom-rules` 覆盖空覆盖对象冻结快照。

## 9. 实现进度（2026-12-22）

- 提交：`1a3cc27` protocol、`1783fdd` shared、`ed57c82` room-service、`c465ab7` game-service、`b8eabb5` config-service、`6a72f97` client、`c8fe7a6` docs/conformance，以及代码审查修复提交（见 git log）。
- 已实现：protocol 覆盖解析/合并/快照校验与客户端视图 3 字段；shared ddz/ddz2 计分规则；room-service 建房校验/快照/readMeta/toRoomInfo 派生/join 放宽/start 快照优先/config-cache tdh 默认；game-service ddz 规则入会话/视图/loadSession 校验；config-service `/api/config` pdkRules/ddzRules；client 全玩法规则表单/稀疏 diff/红中联动/列表过滤与标签/knownProfileId；conformance ROOM_META_FIELDS 13；文档更新。
- 验证与审查修复记录见文末/计划与 deviation-ledger。

## 10. 最终验证（2026-12-22）

- protocol：build + 40 files / 489 passed + lint
- shared：build + 70 files / 818 passed + lint
- room-service：72 files / 1224 passed + lint
- game-service：47 files / 366 passed + lint
- config-service：27 files / 518 passed + lint（并行负载下 `admin-accounts` 单测曾超时，单独复跑 27 passed）
- client：165 passed + 2 skipped files（2294 passed / 2 skipped；仅既有环境失败 `test/app-endpoint.test.ts`：`.mjs` SyntaxError，0 test）+ `vue-tsc --noEmit` 通过
- conformance：lint + 6 files / 70 passed
- 工作区仅余既有 `M AGENTS.md` 未提交修改（未触碰）
