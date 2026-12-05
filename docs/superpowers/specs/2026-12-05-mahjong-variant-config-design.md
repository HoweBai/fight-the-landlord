# 四川麻将：两变体完整平行配置设计 spec

> 状态：**v0.1**（2026-12-05）。用户裁决：血战到底需要**完整平行配置**；旧共用键迁移后删除；
> 后台「四川麻将」组头放总闸、下挂两个变体子节点；`/api/config` 用对称 `variants`；
> 旧客户端由顶层 `games.mahjong` 镜像血战；当前未正式部署，可不做生产回滚兼容（down 迁移仍保留）。
>
> 规则真源：`docs/games/mahjong.md`。开发流程：`docs/dev-process.md`。
> 本 spec 已过独立对抗审查（3 阻断 / 12 高 / 8 低），处置见 §13。

## 0. 背景

平台现有四川麻将两变体：**血战到底（xzdd，默认）** 与 **血流成河（xlch，暗上线默认关）**。
两变体共享同一套麻将配置（场次/补位/倍率/抽水/SBR/规则番表/档位），只有 xlch 两个 override 键
（`game.mahjong.xlchEnabled` / `game.mahjong.xlchEntryMultiplier`）。用户要求血战到底也拥有
自己的完整配置，两变体可独立开关、独立场次/补位、独立倍率/抽水/SBR、独立规则番表、独立档位。

当前 `CONFIG_KEYS` 共 **115** 键；config-service 最新迁移时间戳 `1798800000000`，
user-service 已占用 `1798900000000`。

## 1. 范围

### 1.1 做

| 层 | 内容 |
|---|---|
| 键面 | 每变体 11 键 ×2 + 保留域总闸；删除 12 个旧共用键；总数 115→125 |
| 迁移 | 新迁移把旧共用值复制到两变体（xlch 暗上线），删除旧键；down 反向恢复 |
| 服务端 | 所有麻将配置读取按 variant；变体开关六个执法点；匹配/建房/入座/开局/结算/机器人全链 |
| 客户端 | `/api/config` 对称 `variants.xzdd`/`variants.xlch`；顶层旧字段镜像血战；变体级 playable/档位/场次/门槛/规则 |
| 后台 | 「四川麻将」组头总闸 + 两个变体子节点（各三页签）；规则表单 ×2；机械闸/探针 |
| 测试 | 真库迁移 up/down；各层单测；conformance slice-39；slice-36/38 键迁移；全序权威轮 |

### 1.2 不做（YAGNI）

- 不做按变体的救助、风控、记录结构拆分（`currency.relief*`、风控 SQL、记录表不变）。
- 不新增 `GameType`；`variant` 仍不进 `MahjongRulesConfig`。
- 不做旧键隐藏镜像 / 生产回滚兼容（用户裁决当前未正式部署；down 迁移仍保留）。
- 不做多副本/滚动升级的双读过渡（发布时重启/排空配置缓存，见 §14）。
- 不改血流/血战的引擎流程差异（流程仍由 variant 代码分支决定；本片只让规则**数据**按变体取）。

## 2. 用户裁决（2026-12-05）

1. 血战到底**完整平行配置**（开关/场次/补位/倍率/抽水/SBR/规则番表/档位）。
2. 旧共用键**迁移后删除**，保留 `game.mahjong.enabled` 域总闸。
3. 后台：「四川麻将」组头放总闸，下挂「血战到底」「血流成河」两个子节点。
4. `/api/config` 用**对称 variants**（xzdd + xlch），顶层旧字段镜像血战供旧客户端。
5. 当前未正式部署，可不考虑回滚兼容；down 迁移按仓库惯例保留。

## 3. 决策表

| # | 决策 | 结论 | 依据 |
|---|---|---|---|
| **D1** | 键布局 | 扁平变体前缀：`game.mahjong.<v>.<field>`、`game.levels.mahjong.<v>`；`v ∈ {xzdd,xlch}` | 沿用现有扁平键/单键保存/审计/精确键集；比嵌套/单 JSON 更可管 |
| **D2** | 域总闸 | `game.mahjong.enabled` 保留；变体开关 `game.mahjong.<v>.enabled` 独立 | 用户裁决 2；总闸关 = 两变体一起关 |
| **D3** | 变体 enabled 交付 | 服务端在 `/api/config` 的 `variants.<v>.enabled` 中**与总闸合成**（`master && variant.enabled`） | 审查阻断-3：新客户端不能靠可能被压扁的顶层布尔区分 |
| **D4** | 迁移 | 新时间戳 `1799000000000`；旧值复制两套；xlch.enabled 强制 false；删旧键；down 反向 | 审查阻断-1/高-1/低-3 |
| **D5** | 变体开关执法 | 变体键 `mahjongVariantEnabled(v)` 六点执法；`mahjongVariantPlayable(v)=总闸&&变体` 只用于客户端交付；**总闸关：新入口 12012、存量票暂停/保留**；麻将队列归一 `variant ?? 'xzdd'`；变体关：12012 / 存量 12007 / 开局 fatal | 审查阻断-2/高-4 |
| **D6** | 规则真源 | 每变体 `game.mahjong.<v>.rules`；`rooms.start` 读房间 variant 的 rules 并快照进 `game.start`；`session.rules` 仍是唯一运行时真源 | 用户裁决 1；审查高-3/6 |
| **D7** | 客户端交付 | `variants` 对称完整字段；顶层 `games.mahjong.*` 镜像血战；新客户端变体级读点 | 用户裁决 4；审查阻断-3/高-5 |
| **D8** | 后台 IA | 「四川麻将」组头总闸 + 两个变体 domain（各 3 页签）；规则表单 key 参数化 | 用户裁决 3；审查高-7/8 |
| **D9** | 机械闸/测试 | 键集 125、迁移真库、slice-36/38 键迁移、新 slice-39、baselines 回填 | 审查高-9/10/12 |
| **D10** | 发布 | 服务端+迁移 → 重启/排空配置缓存 → 新 H5 → 新 APK；xlch 保持 false | 用户裁决 5；审查高-11 |

## 4. 键面

### 4.1 新增 22 键

每个变体 `v ∈ {xzdd, xlch}`：

| 键 | 类型 | 说明 |
|---|---|---|
| `game.mahjong.<v>.enabled` | boolean | 变体开关（xzdd 默认 true、xlch 默认 false） |
| `game.mahjong.<v>.freeRoomEnabled` | boolean | 免费场 |
| `game.mahjong.<v>.goldRoomEnabled` | boolean | 金币场 |
| `game.mahjong.<v>.friendRoomEnabled` | boolean | 好友房 |
| `game.mahjong.<v>.freeBotFillEnabled` | boolean | 免费场机器人补位 |
| `game.mahjong.<v>.goldBotFillEnabled` | boolean | 金币场机器人补位 |
| `game.mahjong.<v>.entryMultiplier` | integer | 入场门槛倍率 |
| `game.mahjong.<v>.rakePercent` | integer | 抽水百分比 |
| `game.mahjong.<v>.sbrGoldEnabled` | boolean | 金币场 SBR |
| `game.mahjong.<v>.rules` | JSON | 17 字段规则 + 番表 |
| `game.levels.mahjong.<v>` | JSON | 该变体档位表 |

### 4.2 保留 / 删除

- 保留：`game.mahjong.enabled`（域总闸）。
- 删除 12 键：
  `game.mahjong.freeRoomEnabled`、`.goldRoomEnabled`、`.friendRoomEnabled`、
  `.freeBotFillEnabled`、`.goldBotFillEnabled`、`.entryMultiplier`、`.rakePercent`、
  `.sbrGoldEnabled`、`.rules`、`.xlchEnabled`、`.xlchEntryMultiplier`、`game.levels.mahjong`。

### 4.3 计数

`115 - 12 + 22 = 125`。protocol 的 admin 精确键集/计数/seed 清单以 **125** 为准，旧 12 键必须缺席；
`/api/config` 顶层仍是 **23 键**（两变体 `variants` + 顶层镜像），不得把 22 个内部键塞进玩家面。

## 5. 迁移

### 5.1 文件与写法

新文件 `packages/config-service/src/migrations/1799000000000-MahjongVariantConfigSplit.ts`。
照 `1796600000000-SplitGameConfig.ts` 的写法：

- `normalizeDbJson()`：mysql2 的 json 列可能是字符串，先 `JSON.parse` 再 stringify；
- 新键 `version = max(globalMax, sourceVersion)`（至少 1，照 SplitGameConfig）。
  **迁移不保证全局 `version` 前进**：发布流程重启/排空配置缓存；测试断言新键 version =
  迁移前 globalMax 且全局 version 不下降。若未来要求前进，才改用 `globalMax+1` 并同步测试。
- `INSERT IGNORE`（幂等，不覆盖运营已写入的新键）；
- 逐键 fallback：旧键缺失时写代码默认值；
- down 删除全部 22 个新键。

### 5.2 up

1. 读旧 **12** 键（§4.2 的删除清单，含 `game.levels.mahjong` 与两个 xlch 键）与全表 `MAX(version)`。
2. 写 `xzdd` 11 键：场次/补位/倍率/抽水/SBR/规则/档位复制旧共用值；
   `enabled = true`；缺旧键按默认（free/gold/friend/bot=false，entry=10，rake=0，sbr=false，
   rules=成都默认，levels=默认档位）。
3. 写 `xlch` 11 键：场次/补位/抽水/SBR/规则/档位复制旧共用值；
   `enabled = false`（**强制暗上线，不继承旧 `xlchEnabled`**）；
   `entryMultiplier = 旧 xlchEntryMultiplier ?? xzdd.entryMultiplier`。
4. 删除 §4.2 的 12 个旧键（保留 `game.mahjong.enabled`）。
5. 不依赖 `config:changed` 广播：迁移在 config-service 启动时跑；发布流程重启/排空所有配置缓存（§14）。

### 5.3 down

1. 旧共用键从 `xzdd.*` 回填（档位/规则/场次/补位/倍率/抽水/SBR；版本取新键版本或 globalMax+1）。
2. `game.mahjong.xlchEnabled` 从 `xlch.enabled`、`xlchEntryMultiplier` 从 `xlch.entryMultiplier` 回填。
3. 删除 22 个新键。
4. down 不保证两变体已分叉后的历史值可恢复（用户裁决不考虑生产回滚）。

### 5.4 测试

- 假 QueryRunner 单测：SQL 形状、幂等、旧键删除、down 删新键；
  并加**全仓迁移时间戳唯一**断言（同 `config-service/test/migration.test.ts` 的扫描形态）。
- **真栈升级夹具（slice-39 独立步骤，不是 vitest 假 runner）**：
  预置旧共用键与 xlch 两键的**非默认值**（如 `entryMultiplier=25`、`xlchEntryMultiplier=40`、
  rules 改 SBR、levels 非默认）→ 删 22 个新键与 `migrations_config` 对应迁移行 →
  重启 config-service 触发迁移 → 断言两套新键逐值正确、旧键消失、新键 version =
  迁移前 globalMax 且全局 version 不下降；再执行 down 的反向 SQL/hatch → 断言旧键恢复、
  22 个新键消失。必须覆盖 `normalizeDbJson` 的字符串形态（`JSON.stringify` 后再存 JSON 列）。
  该步骤与假 runner 单测并存：单测管 SQL 形状，真栈管取值/编码/version。

## 6. 服务端

### 6.1 config-cache API（variant 必填/显式）

`packages/room-service/src/config/config-cache.service.ts`：

| 方法 | 读取 | 默认/回退 |
|---|---|---|
| `gameEnabled(gameType)` | 域总闸；非麻将旧键不变 | 现有 |
| `mahjongVariantEnabled(v)` | 变体键 `game.mahjong.<v>.enabled` | **缺键 xzdd true / xlch false；存在非法 false**（kill-switch 纪律） |
| `mahjongVariantPlayable(v)` | `gameEnabled('mahjong') && mahjongVariantEnabled(v)` | 客户端交付/可玩性 |
| `friendRoomEnabled(gameType, v?)` | 麻将读 `game.mahjong.<v>.friendRoomEnabled`；非麻将旧键 | 现有 |
| `freeRoomEnabled(gameType, v?)` / `goldRoomEnabled` | 同上 | 现有 |
| `freeBotFillEnabled(gameType, v?)` / `goldBotFillEnabled` | 同上 | 现有 |
| `botFillEnabled(mode, gameType, v?)` | 同上 | 现有 |
| `entryMultiplier(gameType, v?)` | `game.mahjong.<v>.entryMultiplier` | 缺键回落 xzdd 倍率 → 10 |
| `rakePercent(gameType, v?)` | `game.mahjong.<v>.rakePercent` | 0 |
| `mahjongSbrGoldEnabled(v)` | `game.mahjong.<v>.sbrGoldEnabled` | false |
| `entryFeePercents(gameType, v?)` | `game.levels.mahjong.<v>` 的 entryFeePercent | 现有 |
| `mahjongRules(v)` | `game.mahjong.<v>.rules` | 成都默认 |
| `baseScoreLevels(gameType, v?)` / `levels` | `game.levels.mahjong.<v>` | null/[] fail-safe |

麻将场景把 variant 做成**必填**（类型层面防漏）；非麻将调用传 `undefined` 走旧键。
`mahjongRules` 的返回仍是 `MahjongRulesConfig`；`variant` 不进 rules。

### 6.2 变体开关执法（六点）

**总闸 vs 变体闸（顺序写死）**：

- **总闸关**（`game.mahjong.enabled=false`）：新匹配/建房/入座仍由现有 `gameEnabled` 检查
  ⇒ 12012；`processQueue` 入口早退（存量票保留、暂停、不逐 tick 12012）；不新增 fatal；
  `rooms.start` 的既有 autostart 行为不变。
- **变体关**（`game.mahjong.<v>.enabled=false`）：新匹配/建房/入座 12012；`processQueue` 在总闸
  早退**之后**先跑 `failExpired`（30s）再跳过该变体桶（存量票 12007）；`rooms.start` fatal 取消。
- `mahjongVariantEnabled(v)` = **只读变体键**；`mahjongVariantPlayable(v)` = 总闸 && 变体，
  只用于客户端交付/可玩性。

新增 `mahjongVariantEnabled(v)`，在以下位置执法（与现有 xlch 执法点同形）：

1. `gateway/message.router.ts` `handleMatch`：解析/归一 variant；xlch 旧 getter 改新；
   已在队同维度先 12009，之后变体关闸 12012。
2. `match/match.service.ts` `processQueue`：**总闸早退之后**先跑 `failExpired`，再跳过
   `!mahjongVariantEnabled(v)` 的麻将桶；xzdd 5 段队列归一 `variant ?? 'xzdd'`。
3. REST 建房 `rooms/rooms.controller.ts` / `rooms/rooms.service.ts`：变体开关关 ⇒ 12012。
4. WS `room.join`：变体开关关/不匹配 ⇒ 12012（在登记座位之前）。
5. REST `room.join`：同上。
6. `rooms/rooms.start.ts`：开局最后防线，**变体**开关关 ⇒ **fatal 取消** + `system_warning(10007)` +
   归池机器人，不进 5 次重试；总闸关不新增 fatal。

变体关闸语义（xzdd 与 xlch 同一套）：
- 新匹配/建房/入座：12012，不入队/不建/不占座；
- 存量票：先走 30s `failExpired` 窗口 ⇒ 12007；不主动踢在途局；
- 在途局：按已快照规则打完（关闸不打断）；
- 客户端：关闭变体的卡不渲染。

### 6.3 匹配 / 房间 / 开局

- `match.service.ts`：`assertKnownBaseScore(gameType, baseScore, variant)`、档位表、
  `createGameRoom` 透传 variant、`botFillEnabled(mode, gameType, variant)`、
  `match_queue_length` 标签不变（已有 variant）。
- `message.router.ts`：好友房 `friendRoomEnabled(gameType, matchVariant)`；场次
  `free/goldRoomEnabled(gameType, matchVariant)`；门槛 `entryMultiplier(gameType, matchVariant)`。
- **`rooms.service.ts create()`**：`baseScoreLevels(gameType, variant)` 是 REST 建房与匹配
  `createGameRoom` 的**共同校验点**（非法底分拒绝、缺省档 = `Math.min(...levels)`、坏表 10007）；
  必须按 `dto.variant ?? 'xzdd'` 取表，否则 xlch 专属底分会在 `create()` 被 xzdd 表拒成 10001。
- `rooms.controller.ts` 房间列表：按 `room.variant ?? 'xzdd'` **逐房过滤**——只返回
  “该房变体的 `friendRoomEnabled=true`” 的房间；非麻将保持现状；不要入口一刀切。
- `rooms.service.ts join`：用 `room.variant ?? 'xzdd'` 判好友房开关；REST 建房/入座用
  `dto.variant ?? 'xzdd'`。
- `rooms.start.ts`：`mahjongRules(variant)`、`mahjongSbrGoldEnabled(variant)`、
  `entryFeePercents(gameType, variant)`、`levelNameFor(gameType, variant)`、补位/倍率同 variant；
  收费链 `chargeEntryFees`（`:441/:732`）→ `recordEntryFeeSkip`（`:952`）→ `levelNameFor`
  （`:962/:989`）全部透传 variant；`game.start({ variant, rules })`。
- 非麻将路径：variant 忽略，读取旧键，行为逐字不变。

### 6.4 结算 / 机器人

- `currency/settle.service.ts`：`rakePercent(gameType, variant)`（variant 已在 finalize 算出；
  麻将缺省 xzdd）；`afterSettle(..., variant)` 已存在，保持。
- `currency/robot-funding.ts`：`computeTop/ensureBots` 用 `baseScoreLevels(gameType, variant)` 与
  `entryMultiplier(gameType, variant)`；xdzz/xlch 各自档位与倍率。
- `currency-service` 的救助门槛是独立的 `currency.reliefThresholdCoins`，不随变体改；无改动。

### 6.5 记录 / 规则

- `rooms.start` 的 rules 快照按 variant；`game-service` 的 `session.rules` 仍是唯一运行时真源。
- 记录信封/座位 huHistory/variant 不变；历史/回放/风控不按变体改。
- `game-service` 的 `mahjongRules` 视图取 `session.rules`（已是会话快照），无需读配置。

## 7. 客户端

### 7.1 `/api/config` 形状

```ts
interface ClientGameVariantConfig {
  enabled?: boolean;         // 服务端已与总闸合成
  entryMultiplier?: number;
  baseScoreLevels?: BaseScoreLevel[];
  freeRoomEnabled?: boolean;
  goldRoomEnabled?: boolean;
  friendRoomEnabled?: boolean;
  mahjongRules?: MahjongRulesClientView;
}
interface ClientGameConfig {
  // 旧字段保留：顶层镜像血战，供旧客户端
  enabled: boolean;          // = 总闸 && xzdd.enabled
  baseScoreLevels: BaseScoreLevel[];
  freeRoomEnabled?: boolean;
  goldRoomEnabled?: boolean;
  friendRoomEnabled?: boolean;
  entryMultiplier?: number;
  mahjongRules?: MahjongRulesClientView;
  variants?: { xzdd?: ClientGameVariantConfig; xlch?: ClientGameVariantConfig };
}
```

- `variants.xzdd` / `variants.xlch` 对称完整字段；`enabled = 总闸 && 变体开关`。
- 顶层旧字段镜像 xzdd（`enabled` 为 `总闸 && xzdd.enabled`）——旧客户端继续按血战工作；
  旧客户端不会误入血流。
- `/api/config` 顶层键集不变；新键不进顶层。
- 服务端缺新键/坏值：xzdd fail-safe 按旧顶层字段/默认；xlch 缺失 ⇒ 卡不渲染。
- **半成品 variants 兼容**：现网旧服务端的 `variants.xlch` 只有 `{enabled, entryMultiplier}`。
  变体 wire 字段因此全部可选；新客户端对 **xlch 缺任一必需字段 ⇒ 卡不渲染**，对 **xzdd 缺字段
  ⇒ 逐字段回落顶层 `games.mahjong`**。不得把半成品当完整配置渲染。

### 7.2 store / composable 读点（必须逐个改）

`apps/client/src/stores/game.ts`、`composables/useClientConfig.ts`：

- `variantEnabled(v)`：读 `variants[v].enabled`；旧服务端缺 `variants.xzdd` ⇒ 回落
  `games.mahjong.enabled`；缺 `variants.xlch` ⇒ false。
- `activeVariantConfig` **分派**：麻将 → `variants[activeVariant]`（xzdd 缺字段逐项回落顶层
  `games.mahjong`；xlch 缺任一必需字段 ⇒ 不可玩）；非麻将 → `games[activeMode]`，保留现有
  顶层回退。**不得**让 ddz/pdk 走 `variants`（否则档位/场次变空）。
- `activeLevels`、`activeFreeRoomEnabled`、`activeGoldRoomEnabled`、`activeFriendRoomEnabled`、
  `activeEntryMultiplier`、`selectedLevelName`、`viewLevelName`、`goldThreshold` 全部从
  `activeVariantConfig` 派生（不再只读 `games.mahjong.*` 或只特判 xlch）；非麻将逐字不变。
- `variantPlayable(v)` = `variants[v].enabled && (freeRoomEnabled || goldRoomEnabled || friendRoomEnabled)`
  ——“有至少一个入口”；卡片可见性用它，避免“enabled 真但全无场次”的空卡。
- `activeHasSessions` = `activeFreeRoomEnabled || activeGoldRoomEnabled`；玩法页“开始游戏”
  按钮的唯一门控（`game.vue`），必须按 activeVariantConfig 派生。
- `gamePlayable(id)`：麻将 = 任一 `variantPlayable`；非麻将保持现有 `enabled && 场次` 语义；
  **不得**把 `modeEnabled`（当前无 UI 使用）改造成新卡片门控。
- `repairActiveVariant()`：输入可用变体集合；当前不可用 ⇒ 优先另一可用变体，其次 xzdd。
- `repairRoomMode()`：按 active variant 的档位/场次表修复；切换变体后若 baseScore 不在新表 ⇒ 回第一档。
- 规则：`mahjongRulesByVariant`（xzdd 缺省回落顶层 `mahjongRules`）；`refreshMahjongRules(variant)`
  刷新对应项，**in-flight 以 variant 为键**（现模块级单飞会让 xzdd/xlch 互相复用 promise）；
  规则弹层按卡片的 variant 取。

### 7.3 大厅 / 玩法页

- `pages/lobby/lobby.vue`：`visibleModes` 对麻将按变体 enabled 过滤；`:key`/选中态用复合键；
  `sessionOptions`/档位卡/门槛提示按 active variant；规则弹层按 variant；`enterLevel` 带 variant。
- `pages/game/game.vue`：标题/场次/底分/门槛按 active variant；手输房号从房间列表取
  `room.variant`；再来一局带 activeVariant；好友房列表按 variant 过滤/标注。
- `composables/useGameSession.ts`：`joinMatchedRoom`/`onRoomMatched`/`applySnapshot` 回写
  activeVariant（已有 xlch 接线，保留并补 xzdd 门控）。
- 历史页：不按变体筛选（仍按 gameType），记录标签读 `record.variant`，不变。

### 7.4 旧客户端 / 旧服务端

- 旧客户端（只认识顶层 `games.mahjong`）：看到的是血战镜像；`enabled = 总闸 && xzdd.enabled`。
  若 xzdd 关闭，旧客户端看不到麻将卡（正确，因为旧客户端也进不了 xlch）。
- 新客户端连旧服务端：无 `variants.xzdd` ⇒ 回落顶层（血战）；无 `variants.xlch` ⇒ 血流卡隐藏。
- **xlch 保持 false 直到新 H5/APK 全量**；旧 H5 的 xlch 卡在暗上线期间不可见，不构成档位错配。
- 配置拉取失败：现有 fail-safe（不猜、不渲染）不变。

## 8. 后台

### 8.1 IA

`admin/app.js` 的 `CONFIG_IA` 新增组级 `groupHeaderKeys` 支持：

```
group: '四川麻将', groupHeaderKeys: ['game.mahjong.enabled'],
domains: [
  { id: 'mahjong-xzdd', name: '血战到底',
    headerKeys: ['game.mahjong.xzdd.enabled'],
    tabs: [玩法规则(2), 场次开关(5), 金币场经济(3)] },
  { id: 'mahjong-xlch', name: '血流成河',
    headerKeys: ['game.mahjong.xlch.enabled'],
    tabs: [玩法规则(2), 场次开关(5), 金币场经济(3)] },
]
```

需要同步（**可执行契约**）：
- `CONFIG_IA` 组对象新增 `groupHeaderKeys`；`IA_DOMAINS` 保留 group 引用/组头键（不能像现在只
  `flatMap` 丢掉组级字段）；`IA_KEY_SET` 收录 `groupHeaderKeys`（不再落入“未分组”）。
- `renderCfgDomain`：选中任一子域时，在域头/页签条**之前**渲染组头卡（`buildGameHeader` 用组名
  “四川麻将（总开关）”）；同一共享键在两个子域视图各出现一次，保存后统一刷新。
- 计数/导航：`domainSnapshotCount` 的**组级计数**把组头键计入组一次；各变体叶的徽标
  按其视图**可见卡片**计数（组头卡在每个子域视图均渲染 ⇒ 可含该共享键，不是第二真源）；
  `updateCfgNav` 组标题行显示组头键状态；`CFG_NAV` 改为两个变体叶
  `nav-cfg-mahjong-xzdd-btn` / `nav-cfg-mahjong-xlch-btn`（删除旧 `nav-cfg-mahjong-btn`）；
  `admin/index.html` 同步两片叶；组头键**不需要**独立叶。
- `verify-admin-static.mjs`：headerKeys/nav 叶断言支持 groupHeaderKeys（组头键不要求叶，但必须在
  `IA_KEY_SET` 且不在未分组）；`admin-config-tabs-probe` 按两变体叶。
- `GAME_SWITCH_KEYS` / `GAME_SWITCH_DEFAULTS` / `lastEnabledGameWarning` 拆成“总闸”和“变体开关”
  两个判据：关闭总闸时按“没有可玩变体”提示；关一个变体时只在另一变体也关才提示；组头/两变体
  默认值显式登记。
- 搜索/未分组兜底：`game.mahjong.enabled` 走组头渲染（或从搜索卡片排除），不当作普通布尔行；
  `buildKeyCard` 识别 groupHeaderKeys。
- `CONFIG_NOTES`：22 个新键的说明；删除/改写 12 个旧键的文案（SBR、xlch 两键、预设重置文案等）。

### 8.2 页签与规则表单

- 场次开关（每变体 5 键）：free/gold/friend/freeBot/goldBot。
- 金币场经济（每变体 3 键）：entryMultiplier/rakePercent/sbrGoldEnabled。
- 玩法规则（每变体 2 键）：`game.levels.mahjong.<v>`、`game.mahjong.<v>.rules`。
- 规则表单 `buildMahjongRulesEditor(body, ctx, rulesKey)`：预设重置、按默认补齐、移除未知字段、
  dispatch 全部使用显式 `rulesKey`；不得再硬编码 `game.mahjong.rules`。
- 变体开关在域头（`headerKeys`），不放进页签。

### 8.3 机械闸/探针

- `scripts/verify-admin-static.mjs`：protocol 键数 **125**、CONFIG_NOTES 条数、CONFIG_CONTROLS 条数、
  组头/变体 header 键集合、规则标题文案（两套）逐项更新；active/IA/NOTES/controls 的旧数
  （115/99/92 等）必须按新键面现算写死，不得保留。
- `scripts/admin-config-tabs-probe.mjs`：麻将由“一个域三页签”改为“组头 + 两个变体域各三页签”；
  SNAPSHOT/旧叶/3 页签断言改为两个变体叶；DM 断言两个变体域的 3 页签与键在位。
- `scripts/admin-mahjong-rules-form-probe.mjs`：两套规则表单 ×2（组/字段/番输入数）；
  打开规则弹层用新变体叶（旧 `nav-cfg-mahjong-btn` 删除）；分别断言 lastPut.key 为
  `game.mahjong.xzdd.rules` / `game.mahjong.xlch.rules`。
- `admin/app.js` 预设重置确认文案里的旧键（如 `game.mahjong.sbrGoldEnabled`）随 CONFIG_NOTES
  改为新键；不得留旧键字面量。
- `scripts/admin-mahjong-rules-form-probe.mjs`：两套规则表单 ×2（组/字段/番输入数），
  分别断言 lastPut.key 为 `game.mahjong.xzdd.rules` / `game.mahjong.xlch.rules`。
- `packages/config-service/test/helpers/config-probe.ts` 的 seed 列表、`admin.controller.test.ts`
  的 115 键断言、`config.rpc.test.ts` 的 xlch 两键、`platform-config.service.test.ts` 的旧键清单、
  `client-config.test.ts` 的 `variants` 精确夹具全部更新到 125/两变体。

## 9. 测试判据

| 层 | 判据 |
|---|---|
| protocol | `CONFIG_KEYS` 恰 125、旧 12 键缺席；新键解析（bool/int/json）；`ClientGameVariantConfig` 形状；`/api/config` 顶层键集不变 |
| config-service | 迁移 up/down（假 runner + slice-39 真栈升级夹具）；旧值→两套逐值；xlch 强制 false；新键 version = 迁移前 globalMax 且全局 version 不下降；down 删新键；client-config 两变体 + 顶层镜像；精确夹具 |
| room-service | config-cache 每个 variant getter；六点开关执法；xzdd 5 段归一；总闸早退在 failExpired 之前、变体闸在之后；`RoomsService.create()` 按变体档位（非法底分/缺省档/坏表）；rooms.start rules/SBR/台费/档位名；settle rake；robot top；好友房/场次逐 variant；房间列表逐房谓词 |
| game-service | variant rules 快照进 session/view/record；两变体不同番值可分别结算；流程差异不变；记录/风控回归 |
| client | 两卡门控；activeLevels/门槛/场次/规则按 variant；`variantPlayable`/`activeHasSessions`；`gamePlayable` 任一可玩；`repairActiveVariant` 可用集合；非麻将 ddz/pdk 回归；半成品 variants 兼容；旧服务端回落；旧客户端镜像（服务端夹具）；配置失败 fail-safe |
| admin | 组头总闸 + 两变体域；两套规则表单；计数/探针；最后玩法提示；搜索/未分组 |
| conformance | slice-36/38 键常量迁移并重测，**保持 ≥68/175**（用独立变体断言补足，不得下调 floor）；新 slice-39 覆盖独立开关/档位/门槛/补位/规则番表/抽水/SBR、队列隔离、好友房、旧客户端镜像、admin 计数、真栈迁移升级；`run.ts` 注册；`baselines.full` 回填；`check-baselines` 全绿 |
| 全量 | `turbo run test lint --force --concurrency=1`、`verify:admin`、`verify:admin-mahjong-rules`、H5 build、`node scripts/check-baselines.mjs --self-test`、全序权威轮 |

### 9.1 slice-39 场景（草案）

1. 配置快照整份保存/还原（新键面）。
2. 独立开关：xzdd 关 ⇒ xlch 仍可匹配/开局；xlch 关 ⇒ xzdd 正常；总闸关 ⇒ 两卡隐藏、
   新入口 12012、存量票暂停/保留。
3. 独立档位/门槛：两变体不同 baseScoreLevels/entryMultiplier；金币门槛=底分×各自倍率；
   机器人 top 各自档位。
4. 独立场次/补位/好友房：xzdd 免费关、xlch 免费开；好友房列表/建房/入座按变体。
5. 独立规则番表：改 xzdd 番值/封顶，xlch 不动；同一牌型两局结算不同；客户端规则视图各自。
6. 独立抽水/SBR：xlch 抽水与 xzdd 不同；结算与 burn/账本一致。
7. 队列隔离：xzdd 5 段、xlch 6 段；同底分互不串；关闸存量票 12007。
8. 旧客户端镜像：`/api/config` 顶层字段 = xzdd；`variants` 两套。
9. admin：125 键、两套规则表单、组头总开关、计数探针。
10. 迁移真栈升级夹具：seed 旧键（非默认）→ 删新键与迁移行 → 重启 config-service → 断言两套
    新键逐值、旧键消失、新键 version = 迁移前 globalMax；down 用反向 SQL/hatch 验证。
11. 半成品 variants：模拟旧服务端只给 `variants.xlch={enabled,entryMultiplier}`，新客户端不得
    以空档位渲染 xlch。

## 10. 错误处理与边界

- **新键缺失**：xzdd 缺键默认开（**存在非法 ⇒ false**，沿用 kill-switch 纪律）；xlch 缺键/非法均 false；
  场次/补位默认 false；倍率回落 xzdd→10；rules 成都默认；levels 缺失 fail-safe（不猜）。
  client-config 与服务端 getter 用同一口径。
- **坏值**：沿用现有 parse/fail-safe；不因拆键新增静默默认。
- **总闸 vs 变体**：总闸关 ⇒ `variants.<v>.enabled` 均 false（客户端交付合成）；顶层镜像也 false；
  服务端新匹配/建房/入座仍 12012（现有 `gameEnabled` 检查），存量票暂停/保留；变体关才
  12012/12007/fatal（不等同于总闸）。
- **旧客户端**：顶层镜像血战；旧 H5 看不到 xlch（暗上线）；新客户端连旧服务端回落顶层。
- **配置传播**：迁移不广播；发布时重启/排空 config-service、room-service、gateway、currency 的缓存
  （room-service 有 60s 安全网）；迁移后做一次 `/api/config` + 开局冒烟。
- **规则差异**：会话快照为真源；记录/回放/风控不依赖“两变体规则相同”。
- **多实例**：variant 全在 Redis/配置快照；无进程内状态；本片不新增多副本逻辑。

## 11. 风险与对策

| 风险 | 对策 |
|---|---|
| 迁移值复制错/二次编码 | `normalizeDbJson` + slice-39 真栈升级夹具 + 非默认旧值夹具 |
| 迁移时间戳撞车 | 使用 1799000000000（全仓已核 0 命中） |
| 变体开关漏执法 | `mahjongVariantEnabled` 六点清单 + 类型必填 + slice-39 |
| 客户端 gameType 级 gate 隐藏两卡 | 变体级 playable + store/组件测试 + slice-39 旧客户端镜像 |
| 档位/倍率/台费/抽水错配 | variant 必填 + 两变体判别值 conformance + 结算账本核对 |
| 规则番表串用 | `mahjongRules(variant)`/`mahjongRulesByVariant` + 两套规则表单 + 单测 |
| 后台规则表单写错键 | `rulesKey` 显式参数 + lastPut.key 探针 |
| 旧夹具/计数红 | 逐文件清单 + 让 seed/断言从 `CONFIG_KEYS` 生成 |
| 迁移后缓存旧快照 | 发布重启/排空 + 60s 安全网 + 冒烟 |
| slice 基线缺席 | 注册 slice-39 + 回填 baselines.full + 全序实测 |

## 12. 涉及文件

**规则/文档**：`docs/games/mahjong.md`（§8 新键表）、`packages/shared/src/mahjong/doc-sync.test.ts`、
`docs/design.md`（配置键表/§5.4 无关）、本 spec/plan/handoff。

**protocol**：`packages/protocol/src/config.ts`（CONFIG_KEYS/布尔/数字/倍率/关卡）、
`packages/protocol/src/config.test.ts`、`ClientGameConfig/ClientGameVariantConfig` 相关测试。

**config-service**：新迁移 `1799000000000-MahjongVariantConfigSplit.ts`、
`config/client-config.controller.ts`、`config/platform-config.service.ts`（如需）、
`test/migration.test.ts`、`test/client-config.test.ts`、`test/admin.controller.test.ts`、
`test/config.rpc.test.ts`、`test/platform-config.service.test.ts`、`test/helpers/config-probe.ts`。

**room-service**：`config/config-cache.service.ts`、`match/match.service.ts`、
`gateway/message.router.ts`、`rooms/rooms.controller.ts`、`rooms/rooms.service.ts`、
`rooms/rooms.start.ts`、`currency/settle.service.ts`、`currency/robot-funding.ts`；
测试替身 `test/helpers/config-cache.stub.ts`（现暴露 `mahjongXlchEnabled`/`mahjongXlchEntryMultiplier`，
要换成两变体 getter）与 `match-xlch-gate`/`room-join-variant`/`rooms-start-mahjong`/
`config-cache`/`robot-funding` 等变体测试（可用 `grep mahjongXlch` 作清理闸）。

**game-service**：`games/mahjong/{runtime,view,record}.ts`（rules 快照/视图/记录）、
`game/game.service.ts`（rules 入参）及相关测试（预计改动小，主要验证）。

**客户端**：`gameModes.ts`、`stores/game.ts`、`composables/useClientConfig.ts`、
`composables/useGameSession.ts`、`pages/lobby/lobby.vue`、`pages/game/game.vue`、
`components/MahjongSettlement.vue`（仅回归）、相关测试。

**admin/脚本**：`admin/app.js`、`admin/index.html`、`scripts/verify-admin-static.mjs`、
`scripts/admin-config-tabs-probe.mjs`、`scripts/admin-mahjong-rules-form-probe.mjs`。

**conformance**：`tools/conformance/src/run.ts`、`slices/slice-36-mahjong.ts`、
`slices/slice-38-mahjong-xlch.ts`、新 `slices/slice-39-mahjong-parallel-config.ts`、
`baselines.json`。

## 13. 审查记录（2026-12-05，独立 reviewer）

**结论**：3 阻断 / 12 高 / 8 低；已全部处置或登记。阻断项复核属实。

| 级别 | 发现 | 处置 |
|---|---|---|
| 阻断-1 | 迁移时间戳 `1798900000000` 已被 user-service 占用 | 改用 `1799000000000`（全仓 0 命中） |
| 阻断-2 | 变体 enabled 无执法面；xzdd 开关是装饰；xlch 旧键删除后 7 点读空 | D5/§6.2：`mahjongVariantEnabled` 六点执法 + 队列归一 + 关闸语义 |
| 阻断-3 | `/api/config` 顶层布尔压扁总闸与 xzdd，新客户端无法区分 | D3/D7：`variants.<v>.enabled` 服务端合成；新客户端变体级 playable |
| 高-1 | 迁移 JSON 归一/version/缺键默认/down 删新键 | §5 逐条照 SplitGameConfig；down 删 22 新键 |
| 高-2 | 假 runner 只测 SQL 文本 | §5.4/§9：slice-39 真栈升级夹具（seed 旧键/删新键与迁移行/重启） |
| 高-3 | 金币/结算/机器人档位倍率漏 variant | §6.3/6.4：variant 必填 + 判别值 conformance |
| 高-4 | 场次/好友房/补位/门槛调用点漏 variant | §6.3：逐点清单 |
| 高-5 | 客户端 store 读点远不止 enabled/倍率 | §7.2 统一 activeVariant 作用域 getter |
| 高-6 | 规则介绍单值 `mahjongRules` | §7.2 `mahjongRulesByVariant` + 按变体刷新 |
| 高-7 | admin 规则表单硬编码 `game.mahjong.rules` | §8.2 `rulesKey` 显式参数 + lastPut.key 探针 |
| 高-8 | 后台 IA 结构/探针不兼容 | §8.1 组头开关 + CFG_NAV/verify/tabs 探针更新 |
| 高-9 | slice-36/38 写死旧键，迁后必红 | §9 键常量整体迁移 + 重测基线 |
| 高-10 | slice-39 基线未回填 | §9 注册 run.ts + baselines.full + 全序实测 |
| 高-11 | 迁移不广播 `config:changed`，滚动窗口旧快照 | §14 发布重启/排空缓存 + 60s 安全网 + 冒烟 |
| 高-12 | 精确夹具/seed/计数是第二真源 | §8.3/§9 逐文件清单；尽量从 CONFIG_KEYS 生成 |
| 低-1 | `lastEnabledGameWarning` 混总闸与变体 | §8.1 拆两判据 |
| 低-2 | 文档/doc-sync 未同步 | §12 列入 mahjong.md §8 + doc-sync |
| 低-3 | xlch enabled 继承旧 true 会破坏暗上线 | §5.2 强制 false |
| 低-4 | `repairActiveVariant` 不迁到 xlch | §7.2 可用变体集合重选 |
| 低-5 | 旧 H5 的 xlch 用 xzdd 档位 | §7.4 xlch 保持 false 直到新 H5/APK |
| 低-6 | xlch 新倍率缺键回落未定义 | §6.1 回落 xzdd 倍率 → 10 |
| 低-7 | CONFIG_NOTES 旧键文案 | §8.1 随 22 新键/12 旧键清理 |
| 低-8 | 组头键被搜索/未分组当普通行 | §8.1 组头识别/排除 |

### 13.2 spec 第二轮审查（2026-12-05，独立 reviewer）

**结论**：0 阻断 / 8 高 / 9 低；已全部修订进正文。

| 级别 | 发现 | 处置 |
|---|---|---|
| 高-1 | §14 把 `/api/config` 写成 125 键；实际顶层 23 键 | §4.3/§14 改为 admin 125、`/api/config` 23 顶层键 + variants |
| 高-2 | `version=globalMax` 不让全局 version 前进，测试断言自相矛盾 | §5.1/§5.4 改为“不要求前进；新键 version=迁移前 globalMax、全局不下降” |
| 高-3 | 组头总闸没有可执行渲染/导航契约 | §8.1 写死 groupHeaderKeys/IA_DOMAINS/计数/CFG_NAV/index/搜索/组头卡 |
| 高-4 | `mahjongVariantEnabled` 合成总闸与现有“总闸暂停”语义冲突 | §6.2/§10 拆 `mahjongVariantEnabled`（只变体）与 `mahjongVariantPlayable`；总闸早退在前、变体闸在后 |
| 高-5 | 漏 `RoomsService.create()` 的档位读取（xlch 专属底分会被 xzdd 表拒） | §6.1 加 `entryFeePercents`；§6.3 点名 create/default/304/319 与收费链 |
| 高-6 | 漏客户端 `activeHasSessions`（玩法页开始按钮） | §7.2 增加 `activeHasSessions` 派生 |
| 高-7 | `gamePlayable` 丢“至少一个场次入口”闸 | §7.2 增 `variantPlayable`（enabled ∧ 场次），卡片用它；`gamePlayable` 任一可玩 |
| 高-8 | `activeVariantConfig` 未写非麻将分支，ddz/pdk 会读 variants 变空 | §7.2 明确麻将→variants、非麻将→games 的派发与回归 |
| 低-1 | 旧服务端半成品 `variants.xlch` | §7.1 wire 字段可选；xlch 缺必需字段隐藏、xzdd 逐字段回落 |
| 低-2 | xzdd.enabled 缺键与非法未区分 | §6.1/§10：缺键 true、非法 false；xlch 均 false |
| 低-3 | `refreshMahjongRules` 单飞未按变体分键 | §7.2 in-flight 以 variant 为键 |
| 低-4 | admin 探针字面量/计数未列全 | §8.3 列 tabs/rules probe、旧叶、CONFIG_NOTES/CONTROLS/active 现算 |
| 低-5 | room-service 测试替身/变体测试未列 | §12 列 `config-cache.stub.ts` 与 `grep mahjongXlch` 清理闸 |
| 低-6 | slice-36/38 重测未考虑 baselines 只上调 | §9 保持 ≥68/175、独立变体断言补足、不得下调 floor |
| 低-7 | “真 MySQL”与现有测试设施不匹配 | §5.4/§9 定载体：slice-39 真栈升级夹具（seed 旧键/删新键与迁移行/重启） |
| 低-8 | 一个计划难承载 | §15 拆 A–E 五个计划 |
| 低-9 | 房间列表逐房过滤谓词未定 | §6.3 写死“该房变体 friendRoomEnabled=true”谓词 |

## 14. 发布顺序

1. 服务端镜像（config-service/room-service/game-service/currency/gateway）+ 迁移 `1799000000000`。
2. **重启/排空配置缓存**（config-service 启动跑迁移；room-service 60s 安全网；建议全量重启）。
3. 冒烟：`GET /api/admin/config` 125 键；`GET /api/config` **23 顶层键** + 两变体 `variants` +
   顶层镜像血战（无内部键泄漏）；xzdd 开局；xlch 卡隐藏/12012。
4. 新 H5 全量（旧 H5 走血战镜像）。
5. 新 APK（支持两变体配置与 `won`）全量。
6. `xlch.enabled` 保持 false；开闸另按既有流程等用户「开」。
7. 回滚：当前未正式部署，用户裁决不考虑生产回滚；down 迁移保留供本机/测试服使用。

## 15. 实现切片建议（供 writing-plans）

一个计划承载七层约 30 文件过大，按以下 5 个可独立验收的片执行（顺序 A → B/C/D 可并行 → E）：

| 片 | 内容 | 独立验收 |
|---|---|---|
| **A** | 键面 + protocol 键集 + config-service 迁移/种子/client-config 形状 + 精确夹具 | 125 键、旧键缺席、迁移假 runner + 真栈升级夹具、`/api/config` 23 顶层键 |
| **B** | room-service config-cache variant getter + 六点执法 + 匹配/房间/开局/结算/机器人 | room-service 全测 + slice-20/26/36/38 定向回归 |
| **C** | 客户端 store/composable/lobby/game 变体读点与规则按变体 | client 全测 + 旧服务端/半成品 variants 夹具 + H5 build |
| **D** | admin IA 组头 + 两变体域 + 两套规则表单 + 探针/计数 | verify:admin、tabs probe、rules probe |
| **E** | slice-36/38 键迁移、slice-39、baselines、文档/doc-sync、全序权威轮 | baselines full 全绿、全序权威轮、本机 turbo |

每片完成即按 dev-process 提交/推送；E 片前不得把 xlch 打开。

## 16. 实现与验证记录（2026-12-05）

- **实现完成**：A1–A3 / B1–B5 / C1–C2 / D1–D2 / E1–E3（代码提交范围 `864c6b2f..76747847`，
  E3 为文档提交；交接见 `docs/superpowers/plans/2026-12-05-mahjong-variant-config-handoff.md`）。
- **定向轮（真栈 CI）**：run **`47498414767`**（ref `dev`，
  `only=slice-39-mahjong-parallel-config,slice-36-mahjong,slice-38-mahjong-xlch`）：
  slice-39 = **218** 断言（261.4s）、slice-36 = **78**、slice-38 = **190**；三片 exit 0、零跳过。
  基线回填 `full`：slice-39 = 218、slice-36 = 78、slice-38 = 181（实测 190）；
  `check-baselines --self-test` 4/4。
- **本机门禁**：各包最后一次改动提交点的全量 test / lint / build 全绿（数字见交接 §7）；
  `verify:admin` 741 checks、`verify:admin-mahjong-rules` 123 ✓、tabs probe 全绿。
- **最终全序权威轮（E4）**：run **`47501364681`**（`workflow_dispatch`，ref `dev`，head `14cdf454`，
  **`only` 留空**）**44/44 切片 exit 0 且 ≥ 基线**，`check-baselines full` 判定
  `=== [baseline] full 全部 ≥ 下限（44 个切片）===`；三片最终读数 slice-36 = **78**、
  slice-38 = **199**、slice-39 = **218**（floor 78/181/218，未下调）。总时长约 51 分钟
  （build ≈ 3m46s / 44 片 ≈ 46m23s，job 60 分钟上限内）；其余 41 片在新迁移（旧 12 键删除）下
  零回归。
- **本机全量（E4）**：`turbo run test lint --force --concurrency=1` **45/45 tasks（0 cached）
  全绿** = 15 包 **7481 tests passed + 2 skipped**（client 2138 + 2 skipped / room-service 1177 /
  currency-service 613 / api-gateway 510 / config-service 505 / user-service 481 /
  payment-service 465 / protocol 382 / game-service 302 / alert-relay 124 / shared 563 /
  robot-service 146 / conformance 54 / test-utils 11 / mock-server 10）；
  `verify:admin` 741 checks、`verify:admin-mahjong-rules` 123 ✓、`build:h5` exit 0、
  `check-baselines --self-test` 4/4。
- **剩余项**：真机验收（xzdd 两场次 + 新 APK/新 H5 下 xlch 卡隐藏；xlch 真机开局）待用户；
  `xlch.enabled` 保持 false，开闸等用户明确「开」；`sbr_gold_off` 产品缺陷见下方指针。
- **已知缺陷指针**：`sbr_gold_off` retryable 导致的无限重试提示 / 孤儿 waiting 房是既有产品缺陷，
  slice-39 按真实契约断言并主动清票；修法（`fatal:true` 或按票累计尝试次数）待产品裁决。
  见 `docs/superpowers/plans/deviation-ledger.md` 的「麻将两变体完整平行配置片（2026-12-05）」。
- **后续裁决与修复（2026-12-06，用户选项 A）**：`rooms.start.ts` 对 `sbr_gold_off` 传
  `fatal:true`（与变体关闸同形）：一次终局取消 + 10007「已取消」+ 清票 + 归池；
  `rooms-start-mahjong` 新契约用例与 slice-39 ⑥（文案已取消 / 金币队列与 `match:meta`
  归零 / 无 `room.matched`）已更新。本地 room-service **1177/1177**、conformance **54/54**、
  两侧 lint/build 全绿；真栈定向轮 run **`47544569879`**（head `81faf342`）：
  slice-36 = **78**、slice-38 = **181**、slice-39 = **220**（floor 218 → **220**，只上调），
  三片 exit 0。
