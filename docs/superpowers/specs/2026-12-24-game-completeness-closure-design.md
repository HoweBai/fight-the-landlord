# 玩法完整性收口设计（2026-12-24）

> 范围：四川麻将规则偏差修正、二人斗地主平台边界、山西麻将后台结构化表单、横向缺陷与麻将语音播报。
> 权威流程：`docs/dev-process.md`（需求 → spec → 对抗审查 → plan → 计划审查 → TDD → 代码审查 → 全量验证）。

## 1. 背景与问题

上一轮玩法完整性调研结论：

1. 四川麻将有三处文档/代码不一致：
   - `passedHu` 整局不清除，实际是“本局不能再胡”，文档要求“自己摸牌前不能再胡”；
   - `chajiaoAllSameState` 两档当前无可观测差异；
   - 天胡/地胡计分分支存在但 `huContext()` 从未置位。
   后台虽有字段，但前两项无法靠配置消除偏差，天胡/地胡配了也不触发。
2. 二人斗地主（`doudizhu` + `playerCount=2`）独立记录表未接入胜率/资金风控、C2 记录↔资金对账、后台玩家统计与近期对局。用户裁决**只补平台边界**，不做机器人/记牌器/新语音/明牌等扩展。
3. 山西麻将后台规则仍为 JSON 原值编辑，管理员不友好；需做成与推倒胡/四川同类的结构化表单。
4. 横向缺陷：麻将机器人补位门禁误依赖 DouZero 健康；关闭玩法后斗地主/跑得快旧 waiting 房仍可 join、跑得快 2/4 人关闸后 join 未复检；麻将记录 outbox 指标缺臂；跑得快 2/4 人金币场已有 `slice-33` 真栈覆盖（无需新增）。
5. 麻将缺牌面语音（万/筒/条点数和“吃”）；用户提供幼麟棋牌素材目录 `D:\Code\babykylin_scmj`。

## 2. 范围

### 2.1 做

| 片 | 内容 |
|---|---|
| S1 四川规则修正 | 过水改为自摸后清除；天胡/地胡接线并可在后台 optionalFans 配分启用；移除查叫“全员同状态”死配置的后台/好友房入口；同步文档/客户端番型说明/后台备注 |
| S2 二人斗地主平台边界 | 胜率扫描、资金异常扫描（同设备/对子/高抽水）、C2 记录↔资金对账、后台玩家列表/汇总/近期对局/风控分玩法统计 |
| S3 山西后台表单 | `SX_RULES_FORM` 结构化表单（含 enum/int/fanTable/互斥校验/未知字段保留与清理/重置） |
| S4 横向缺陷 | 麻将机器人可用性不再依赖 DouZero；waiting 房 join 统一复检玩法总闸与人数闸（REST + WS）；记录 outbox 指标补 `mahjong` |
| S5 麻将语音 | 引入 27 张数牌语音 + “吃”语音；出牌/吃牌视图 diff 触发；沿用音效通道开关；更新素材台账与 notices |

### 2.2 不做

- 不把规则偏差改成后台可切换双口径；按文档统一修正。
- 不为 `chajiaoAllSameState` 发明新规则语义（数学上“所有未胡者同状态”时不存在付款/收款对，任何语义都无可观测差异）。
- 二人斗地主不做机器人、记牌器、新语音、明牌/加倍/让先/认输；不新增 `GameType`、配置键、档位表。
- 山西麻将不做地区预设模板；不改服务端 schema/白名单。
- 不新增独立“语音开关”，语音走现有 `sfxOn`（音效）通道；不听牌/杠/胡语音替换现有 `Mj_*` 素材（已有）。
- 不新增麻将保皇/字牌语音（参考素材仅含 27 张数牌 + 吃/碰/杠/胡；碰杠胡沿用现有素材）。

## 3. 决策表

| # | 决策 | 理由/边界 |
|---|---|---|
| D1 | 过水锁改为在 `drawFor()` 成功摸牌后清空该玩家 `passedHu`（含杠后补牌、血流已胡者摸牌） | 对齐 `docs/games/mahjong.md` §3/§5.2 “自己下次摸牌后清除”。清空发生在自摸强胡检查之前；`sameTile`/`sameTileOrHigherFan` 比较逻辑不变 |
| D2 | 天胡/地胡触发定义对齐幼麟参考实现：天胡=庄家第一手自摸（全场弃牌数 0、无杠、无胡、非杠后补牌）；地胡=闲家胡庄家本局第一张弃牌（全场恰 1 张弃牌且来自庄家、无杠、非抢杠）。 | 解决“地胡定义未裁决”；`huContext()` 置位 `tianHu/diHu`；`optionalFans` 默认仍为 0（关闭），后台配 >0 即启用；计分仍按既有分支“只算该主番”。新增会话单调计数 `discardCount`（仅增不减，`markHu` 删弃牌不回落），并由 `scoreEvents` 判是否发生过杠、`isHued` 判是否已有胡（兼容旧会话 `hu` 单条），避免一炮多响/血流/杠后补牌误判；`resolveClaims` 缓存候选阶段 `check.score` 供后续 `markHu` 复用，避免首个赢家改动状态后第二个赢家重算翻转。旧会话缺字段回落按 `discards` 求和 |
| D3 | `chajiaoAllSameState` 标记废弃：服务端解析兼容、引擎不再依赖该值；后台规则表单和好友房表单移除该控件，协议/房间快照字段保留 | 该配置不可能产生可观测差异，隐藏入口避免运营误以为可控；旧配置/旧客户端不报错 |
| D4 | 二人斗地主记录维持 `gameType='doudizhu'` + `playerCount=2`，平台统计归入“斗地主”桶，不新建 GameType | 复用现有经济/风控键与档位；独立表已存在；风控/对账以 `doudizhu` 聚合覆盖 3 人+2 人 |
| D5 | 二人斗地主接入点：`RISK_WIN_RATE_SQL` 合并 2 人行；`RISK_STATS_SQL` 合并；`fund-scan` 增加 2 人同设备、2 人对子胜率/频次、2 人高抽水；`RECORDS_RECONCILE_*` 增加 2 人查询；`admin-players` 列表/汇总/最近对局/详情统计并入 2 人；后台近期对局显示 `playerCount` 便于区分 | 对子/同设备/高抽水信号对二人局同样适用；聚合后个人胜率阈值仍用 `game.doudizhu.risk.*` |
| D6 | 山西麻将后台用结构化 `SX_RULES_FORM` + `buildSxRulesEditor` 替换 `buildSxRulesJsonEditor`：固定 `preset='shanxi'`，覆盖 `sx` 全部 18 字段与 `fanTable`（9 项）、`claimWindowMs`；保留未知字段并可显式移除；本地校验范围与 `baopaiMode='notReadyPaysAll' ⇒ tingMode='required'`，服务端 `parseMahjongRules` 仍权威 | 与 TDH 表单同款交互；`fanTable` 在全局后台可编辑（建房白名单仍不下放）；`rulesVersion` 原样保留 |
| D7 | `robot.availability('mahjong')` 与 `paodekuai` 一样恒可给（麻将机器人实例由 robot-service 提供，决策由 game-service 自动决策，不需 DouZero）；`join` 对任意 `waiting` 房统一执行 `gameEnabled(roomGameType)` 与 `supportsRoomPlayerCount(roomGameType, room.maxPlayers)`，`ddz2` 仍额外要求客户端带 `playerCount=2`；`playing` 在途局不拦 | 修复关闸后旧房仍可进；不打断在途局；保持旧客户端入 2 人房 12012 |
| D8 | 记录 outbox 指标补 `mahjong` 桶（size/oldest），坏条目仍按 doudizhu 计数 | 与 `GameType` 全集对齐 |
| D9 | 麻将语音使用 28 个新素材（27 张数牌 + 吃），扁平命名 `Mj_voice_{wan,tong,tiao}_{1..9}.mp3` / `Mj_voice_chi.mp3`；出牌按 `discards[seat]` 增长 diff 播报（有语音用语音；无语音且本人出牌回落 `MjSort`；本人出牌始终保留轻震）；`chi` 副露播 `MjVoiceChi`；碰/杠/胡/刮风/下雨沿用现有 `Mj_*` | 数牌映射沿用幼麟 `getAudioURLByMJID`：筒 21–29、条 1–9、万 11–19（幼麟牌序为筒/条/万）；字牌/红中无语音素材，不硬造；`sfxOn` 关闭时全部静默；`chi` 只在 tdh/sx 出现，`useTableSound` 显式分派；bootstrap/结算锁不补播 |
| D10 | 跑得快 2/4 人金币场已有 `slice-33-pdk-risk-gold` 真栈切片（含 2/4 人 gold 真局、截断、记录），本轮只登记确认，不重复造切片 | 以现有测试与基线为准 |

## 4. 实现设计

### 4.1 S1 四川麻将规则

- `packages/shared/src/mahjong/actions.ts`：`drawFor()` 在 `player.hand.push(next)` 后 `player.passedHu = []`（新数组避免共享引用；`cloneSession` 已深拷）。`MahjongSession` 新增可选 `discardCount`（创建时 0，成功 `discard` 后 +1；`cloneSession` 随 spread 复制；`game-service` 会话校验不要求旧会话有该字段）。
- `packages/shared/src/mahjong/claims.ts`：`huContext()` 使用稳定弃牌计数（`session.discardCount`，旧会话缺字段时 `players.reduce(sum discards.length)`）+ `lastDiscard` + 是否有杠/胡：
  - `anyGang = scoreEvents.some(e => e.kind === 'gang')`（缺字段时 false）；
  - `anyHu = players.some(p => (huHistory?.length ?? 0) > 0)`（缺字段时 false）；
  - `tianHu = selfDraw && discardCount === 0 && seat === dealerSeat && !anyGang && !anyHu && lastDraw?.fromKong !== true`；
  - `diHu = !selfDraw && !robbingKong && discardCount === 1 && lastDiscard?.seat === dealerSeat && seat !== dealerSeat && !anyGang && !anyHu`。
- `packages/shared/src/mahjong/settle.ts`：查叫条件简化为 `chajiaoEnabled`（忽略 `chajiaoAllSameState`）。
- `packages/protocol/src/mahjong/fan-info.ts`：`tianHu/diHu` `wired: true`，`playerCaveat` 改为默认关闭/可配；`adminOnly` 写清触发定义。
- `packages/protocol/src/mahjong/rule-summary.ts`：不再出现“预留未启用”；`passHuText` 文案保持简明（“同张不可再胡（自己摸牌后解除）”）。
- `docs/games/mahjong.md`：更新 §3/§4.1/§5.2/§6/§8/§9，删除三项偏差说明与“天胡地胡首版不做”，写明定义与默认关闭；`chajiaoAllSameState` 标废弃。
- `admin/app.js`：`passHuMode` note/选项文案修正（自己摸牌前、摸牌后解禁）；`chajiaoAllSameState` 字段保留在 `MAHJONG_RULES_FORM` 中并标 `deprecated: true`（渲染跳过、`knownPaths` 仍识别、保存保留快照原值，避免误报未知字段或静默改值）；天胡/地胡说明更新为已接线、默认 0 关闭。成都/HZ 表单共用该字段隐藏。
- `apps/client/src/pages/game/game.vue`：隐藏好友房查叫“全员同状态”控件（字段保留用于基线 diff，不主动修改）；修正过水下拉选项文案（`sameTile` = 同张不可再胡）。
- `packages/shared/src/mahjong/actions.ts`：`resolveClaims` 在候选阶段缓存 `Map<seat, ScoreResult>`，后续 `markHu` 复用，避免一炮多响时第二个赢家重算看到已变化的胡历史/弃牌。
- 测试：共享引擎新增/调整过水摸牌解除、天胡/地胡触发与未触发（含一炮多响）、查叫两值对拍及源码不再读取该字段的契约闸；协议 fan-info/rule-summary/doc-sync 测试；admin 静态测试/probe 更新。

### 4.2 S2 二人斗地主平台边界

- `packages/user-service/src/risk/scan.service.ts`：`RISK_WIN_RATE_SQL` 追加 `UNION ALL` 的 `game_record_players_ddz2p/game_records_ddz2p` 查询（过滤 `mode IN ('random','gold')`、`is_robot=0`、活跃用户），合并时对同一用户累加 games/wins；失败降级仍为 `doudizhu`。
- `packages/user-service/src/risk/admin-risk.service.ts`：新增 `RISK_STATS_DDZ2_SQL`，详情聚合把 2 人数据累加到 `byGame.doudizhu`（总 games/wins/rate 也随之为 3+2 合计）。
- `packages/user-service/src/risk/fund-scan.ts`：
  - `FUND_SAME_DEVICE_DDZ2_SQL`（**混合参数**：前两参 `game_records_ddz2p.ended_at` BIGINT 绑 number，后两参 `user_devices.last_seen_at` DATETIME 绑 Date，顺序 `[from7dMs:number, nowMs:number, from7d:Date, from7d:Date, min, limit]`）；
  - `FUND_PAIR_DDZ2_SQL`（2 人固定对子 7d 胜率/净赢、26h 频次，时间全绑 number；**胜负用 `a.won`/`b.won`**，表无 `winner_seat`；`NOT EXISTS` 排除含机器人整局）；
  - `FUND_RAKE_COUNTS_DDZ2_SQL` / `FUND_WIN_REFS_DDZ2_SQL`（时间全绑 number；`NOT EXISTS` 排除机器人局），与 3 人计数/ref 合并后判高抽水；
  - 全部归入 `doudizhu` scope；失败令 `doudizhu` 降级。
- `packages/currency-service/src/reconcile/records-reconcile.sql.ts` / `.service.ts`：新增 `RECORDS_RECONCILE_DDZ2_SQL`（`ended_at` BIGINT 绑 number，选 `'doudizhu' AS game_type`），在快照与 classify 中并入 doudizhu 桶。内部记录 map 键加来源判别（`ddz2:` 前缀）避免与 3 人同 `room:version` 合并；op↔记录匹配时，若 `candidates` 含多个来源（即使 exact 命中）一律按既有 `ambiguous` 处理，不静默错配。
- `packages/user-service/src/players/admin-players.service.ts`：`PLAYERS_FROM_SQL`/`LAST_ACTIVE_MS_EXPR` 纳入 ddz2p `ended_at`；列表与汇总 games/wins 相加；详情 stats 相加；最近对局并入 ddz2p（返回 `playerCount: 2`；3 人/跑得快缺省不改变旧字段），排序合并。
- `admin/app.js`：玩家详情“最近对局”按 `playerCount===2` 显示“斗地主（2 人）”，合计文案改“全部玩法合计”；风控详情“斗地主”统计自然包含 2 人（无需新字段）。
- 测试：user-service 的 `risk-scan`、`risk-admin`、`fund-scan`、`admin-players`；currency-service `records-reconcile`；必要时 conformance/手写 SQL 断言同步。
- 明确不涉及：robot、cardCounter、config 键、admin 新统计桶。

### 4.3 S3 山西麻将后台结构化表单

- `admin/app.js`：新增纯字面量 `SX_RULES_FORM`（defaults 为完整 `{preset:'shanxi', rulesVersion:1, claimWindowMs:5000, sx:{...DEFAULT_SX_RULES}}`；legacyTop/groups/tables/fanLabels/fanNotes），实现 `buildSxRulesEditor(body, ctx, key)`：
  - 支持字段类型 `bool` / `enum` / `int`；`claimWindowMs` 顶层，其余 `sx.*`；
  - 保存固定 `preset='shanxi'`，保留 `rulesVersion`、忽略 `legacyTop`（22 个归一化旧四川字段：读入忽略、保存不写回、不报未知）；
  - **未知键策略与 TDH 一致**：未知顶层键 / 未知 `sx` 键 / `sx.{gangScores,multipliers,fanTable}` 未知子键默认原样随载荷提交（服务端严格解析会拒绝并在卡片状态行显示错误），同时展示警告条与“移除这些未知字段并保存”显式自救按钮；不修改服务端 schema；
  - 本地范围校验（与 `sx-rules.ts` 一致）：`drawWallStacks 1..13`、`drawWallStacksPerGang 0..4`、`dealerMultiplier 1..10`、`pointMinSelfDraw 1..10`、`pointMinDiscardWin 1..10`、`pointSelfDrawMultiplier 1..10`、`gangScores 0..10`、`multipliers 1..10`、`fanTable 0..64`、`claimWindowMs 1000..60000`；
  - `baopaiMode='notReadyPaysAll'` 且 `tingMode!=='required'` 时保存前报错（并提示先改报听模式）；
  - “按默认重置全部规则”发送 `{ preset:'shanxi', rulesVersion }`，服务端补全默认。
- `admin/app.js` 分派 `buildSxRulesJsonEditor` → `buildSxRulesEditor`；`CONFIG_NOTES['game.mahjong.sx.rules']` 改“分组表单”说明。
- 新增 `packages/protocol/src/mahjong/admin-sx-rules-form.gate.test.ts`（从 admin 提取 `SX_RULES_FORM` 对照 `DEFAULT_SX_RULES`/`parseMahjongRules`）与 `scripts/admin-sx-rules-form-probe.mjs`（仿 TDH probe），`package.json` 加 `verify:admin-sx-rules`。
- `scripts/verify-admin-static.mjs`：更新 SX 编辑器断言（结构化函数在、分派在、标题/备注非 JSON）。
- 不新增服务端字段；`parseMahjongRules`/`parseSxRules` 保持权威。

### 4.4 S4 横向缺陷

- `packages/robot-service/src/robot/robot.service.ts`：`availability()` 对 `paodekuai` 与 `mahjong` 均返回 `{ canProvide: true }`；更新测试。
- `packages/room-service/src/rooms/rooms.service.ts` 与 `src/gateway/message.router.ts`：waiting 房 join 统一（按以下顺序）：
  1. 仅 `status==='waiting'`：`!gameEnabled(roomGameType)` ⇒ `12012`（先于好友房门禁，与麻将现状一致；在途 `playing` 不拦）；
  2. 仅 `status==='waiting'`：`!supportsRoomPlayerCount(roomGameType, room.maxPlayers)` ⇒ `12012`（`room.maxPlayers` 非正整数时跳过防御，不以缺字段误杀旧房；替代仅 ddz2 检查；保留 ddz2 客户端必须带 `playerCount=2` 的额外检查）；
  3. 好友房 12006、status 12008、玩法/变体/换三张既有闸保持其后；WS 与 REST 同矩阵；`practice` 等待房在总闸关时返回 12012（行为变更写入测试）。
- 测试：`rooms.service`/`message.router` 覆盖关闭总闸/人数闸后 waiting 房被拒、在途 `playing` 不拦、旧客户端 2 人斗地主仍 12012。
- `packages/room-service/src/gateway/record-outbox.service.ts`：`setGauges` 的 sizes/oldest 初始化和写点循环补 `mahjong`；测试补 mahjong 条目。
- `packages/room-service/src/currency/settle.sweeper.ts`：`refreshOutboxGauges` 的 sizes/oldest 初始化与写点循环补 `mahjong`（同类硬编码列表）；测试补 `game_type=mahjong` gauge。
- 文档确认 PDK 2/4 金币场已由 `slice-33-pdk-risk-gold` 覆盖。

### 4.5 S5 麻将语音

- 素材：从 `D:\Code\babykylin_scmj\client\assets\resources\sounds\nv\` 复制：
  - `21..29` → `Mj_voice_wan_1..9.mp3`
  - `1..9` → `Mj_voice_tong_1..9.mp3`
  - `11..19` → `Mj_voice_tiao_1..9.mp3`
  - `chi.mp3` → `Mj_voice_chi.mp3`
  到 `apps/client/src/pages/table/static/audio/`（扁平，28 条）。
- `apps/client/src/audio/cues.ts`：新增 28 个 cue；`audio.test.ts` 计数 75→103、URL 规则不变。
- 新模块 `apps/client/src/audio/mahjong-voice.ts`：`mahjongTileVoiceCue(tile)`（s=0 万/s=1 筒/s=2 条；r=1..9；字牌返回 null）与 `mahjongMeldVoiceCue('chi')`。
- `apps/client/src/composables/useTableSound.ts`：
  - 麻将视图 diff 中，按座位比较弃牌序列（用 tileType 序列 key，而非长度——点炮胡时 `markHu` 会删除来源弃牌导致长度回落）；有变化时取该座位最新一张弃牌播语音；无语音（字牌/红中）且本人出牌时仍播 `MjSort` + 轻震；别人出牌无语音时不响；
  - 副露：`chi` 播 `MjVoiceChi`（修复当前 `else` 把 `chi` 当杠的隐患）；`peng/gang/angang` 沿用现有 `MjPeng/MjGang/MjGuafeng/MjRain`；
  - 首版/重连 bootstrap 不补播；结算锁仍生效。
- `apps/client/test/audio.test.ts` 增补：万/筒/条各点数映射、红中/字牌无语音、自己/别人出牌、无语音回落、吃副露、sfx 关闭静默。
- `THIRD-PARTY-NOTICES.md` 更新音频路径与新增语音条目；`docs/games/mahjong.md` §9 移除“语音素材不做”，说明音效开关；`GAME_META.mahjong.capabilities.voiceAnnouncements` 改 `true` 并更新 `game.test.ts`。

## 5. 测试判据（摘要）

- 共享：过水摸牌解除、天胡/地胡正反例、查叫两值一致、既有全量回归。
- 协议：`fan-info`/`rule-summary` 不再出现“预留未启用”，天胡/地胡可按配置展示；SX gate 测试通过。
- user-service：risk scan/admin/fund scan/admin players 覆盖 DDZ2 行并保持 3 人/PDK 口径；机器人局/非 active/错误时间类型不混入。
- currency-service：records reconcile 查询与分类覆盖 DDZ2，时间参数为 number，零写不变。
- room-service：join 门禁矩阵、outbox mahjong gauge、`record-outbox` 既有回归。
- robot-service：availability 对 mahjong/paodekuai 恒可给，doudizhu 仍走健康探测。
- 客户端：语音映射/触发计数、CUES↔盘上文件双向一致、asset budget、既有音效回归、`vue-tsc`。
- admin：`verify:admin`、`verify:admin-tdh-rules`（回归）、新 SX probe、gate 测试。

## 6. 错误处理与边界

- 所有新库查询沿用现有参数化与时间类型（DDZ2/PDK 的 `ended_at` 是 BIGINT，必须绑 number，不能绑 Date）。
- 风控单查询失败按既有“该玩法降级冻结”处理；DDZ2 归 `doudizhu` scope。
- `huContext` 对缺少 `players/lastDiscard/dealerSeat` 的旧会话/测试 fake 防御性返回 false，不抛。
- `join` 错误文案沿用“该玩法暂未开放”/“该玩法暂不支持该人数”；旧客户端 2 人斗地主保留原提示。
- 语音资产缺失/解码失败沿用 `playCue` 静默降级；不新增异常抛出。
- 后台 SX 表单校验失败行内红字，零请求；服务端拒绝时保留未保存状态。

## 7. 风险与缓解

| 风险 | 缓解 |
|---|---|
| 过水清除时点错误导致刚过水就能胡 | 只在 `drawFor` 清；claims 窗口（draw 前）保持锁；专门测试“过水→别人打→仍不可胡→自己摸→可胡” |
| 天胡/地胡误触发（庄家首打被胡、闲家首摸） | 按参考定义写正反例：天胡仅庄家自摸零弃牌；地胡仅庄家第一张弃牌被闲家胡；抢杠/闲家自摸不触发 |
| DDZ2 并入 doudizhu 桶导致 3 人指标被污染 | 只累加 games/wins；机器人/模式过滤一致；对子信号记录 playerCount=2 便于解释；单测按用户构造 |
| 后台 SX 表单漏字段/范围漂移 | 协议 gate 测试从 admin 字面量提取并与 `parseSxRules` 对拍；probe 真 jsdom 保存/重置/未知字段 |
| join 统一门禁误伤旧流程 | 只拦 `waiting`；`playing` 不拦；既有好友房/变体/换三张闸顺序保留；全量 room-service 回归 |
| 音频预算超限/孤儿文件 | 审计新增 28 条均被 CUES 引用；asset-budget 双向检查；总增量约 80 KiB，预算 2048 KiB 内 |
| 参考素材版权 | 沿用现有 THIRD-PARTY-NOTICES 声明并更新来源；不声称已获授权 |

## 8. 涉及文件（主要）

- 共享/协议：`packages/shared/src/mahjong/{actions,claims,settle}.ts`、`packages/protocol/src/mahjong/{fan-info,rule-summary}.ts`、`packages/protocol/src/game.ts`、相关测试。
- user-service：`src/risk/{scan.service,admin-risk.service,fund-scan}.ts`、`src/players/admin-players.service.ts`、相关测试。
- currency-service：`src/reconcile/records-reconcile.{sql,service}.ts`、测试。
- room-service：`src/rooms/rooms.service.ts`、`src/gateway/message.router.ts`、`src/gateway/record-outbox.service.ts`、测试。
- robot-service：`src/robot/robot.service.ts`、测试。
- admin/scripts：`admin/app.js`、`scripts/verify-admin-static.mjs`、`scripts/admin-sx-rules-form-probe.mjs`、`package.json`。
- client：`audio/cues.ts`、`audio/mahjong-voice.ts`、`composables/useTableSound.ts`、`pages/game/game.vue`、`pages/table/static/audio/Mj_voice_*.mp3`、相关测试。
- 文档：`docs/games/mahjong.md`、`THIRD-PARTY-NOTICES.md`。

## 9. 审查记录

### 2026-12-24 设计对抗审查（独立 reviewer）

**阻断**

- **B1 天胡/地胡判定竞态/误判**（`actions.ts:313-325` `markHu` 会删来源弃牌；杠后补牌/杠后弃牌）。处置：采用单调 `discardCount`（不随 `markHu` 回落）+ `scoreEvents` 判是否有杠 + `huHistory` 判是否已有胡 + 排除 `lastDraw.fromKong`；补充血流、杠、抢杠、一炮多响用例（D2/4.1）。
- **B2 SX 未知键保留与服务端严格解析冲突**（`rules.ts:364-368`、`sx-rules.ts:253-256`）。处置：与 TDH 同策略——未知键默认随载荷提交（服务端拒绝并显示错误）+ 警告条 + 一键移除并保存；不修改服务端 schema；`legacyTop` 22 键只忽略不写回（4.3/D6）。
- **B3 DDZ2 同设备 SQL 混合参数**。处置：明确参数表 `[from7dMs:number, nowMs:number, from7d:Date, from7d:Date, min, limit]`，避免把 DATETIME 参数也绑成 number（4.2）。

**高**

- **H1 `chajiaoAllSameState` 调用点**：保留在 `MAHJONG_RULES_FORM`（`deprecated:true`）、快照原值写回、`MahjongRulesClientView` 字段兼容、好友房表单仅隐藏控件；同步 probe/静态断言。处置：已纳入 Task 2。
- **H2 语音与现有音效测试/台账/命名**：明确本人出牌保留轻震，语音可用时以语音替换 `MjSort`；更新 `audio.test.ts`、`asset-budget.test.ts` 预算与 `THIRD-PARTY-NOTICES.md` 路径，统一 `MjVoice*` 命名。处置：已纳入 Task 9/D9。
- **H3 join 门禁顺序/优先级**：采用 waiting 房先总闸 12012 → 人数闸 12012 → 好友房 12006 → status 12008 → 玩法/变体；`maxPlayers` 非法时跳过人数闸；REST/WS 同矩阵；补 practice/旧房/在途局测试。处置：已更新 4.4。
- **H4 固定 SQL/替身/探针清单未列全**：已在 Tasks 4–7 列入 `risk-scan/fund-scan/risk-admin/records-reconcile/fake-currency-db/admin-players/admin probes`。
- **H5 C2 合并键冲突**：内部记录 map 键加 `ddz2:` 来源前缀，op↔记录仍用 `room:version` 候选；多候选走既有 `ambiguous`。处置：已写入 4.2。
- **H6 风控口径/累加/标签**：`RISK_WIN_RATE_SQL` 3 人查询保持不变（人类行本就 `user_id IS NOT NULL`，机器人行无 user_id）；合并 DDZ2 行必须累加而非覆盖；admin 合计与 UI 标签同步。处置：Task 4/6。
- **H7 SX 表单自相矛盾/说明**：已明确未知键策略、`legacyTop`、范围逐项与 `CONFIG_NOTES` 改分组表单（4.3）。
- **H8 语音触发范围**：`chi` 仅 tdh/sx，`useTableSound` 显式 `kind==='chi'` 分支；bootstrap/结算锁不补播。处置：Task 9。

**低**

- L1 outbox 硬编码列表补 `mahjong`，并顺查 `settle.sweeper.ts` 同类枚举；L2 确认麻将机器人不调用 `robot.decide`（`bot.player.ts` 显式拒绝，game-service 自动决策）；L3 fan-info/fan-behavior 断言同步；L4 补“过水→碰→未摸牌仍锁”用例；L5 PDK 2/4 金币场引用 `slice-33-pdk-risk-gold`（`tools/conformance/baselines.json` floor 60）核实。均纳入对应任务。

**结论**：阻断 3 项已全部纳入修订；高/低项已落任务或测试清单，可进入实现计划。

### 2026-12-24 计划对抗审查（独立 reviewer）

**阻断**
- **PB1 一炮多响时 `anyHu` 翻转**：`resolveClaims` 首赢家 `markHu` 后重算第二赢家。处置：候选阶段缓存 `check.score` 复用（不重算），见 4.1/D2。
- **PB2 C2 exact 命中忽略多候选**：`records-reconcile.service.ts` exact 优先于 candidates 检查。处置：candidates 含多个来源时无论 exact 是否存在均 `ambiguous`（4.2）。
- **PB3 DDZ2 对子 SQL 无 `winner_seat` 列**：DDZ2 表用 `p.won`。处置：SQL 改用 `a.won/b.won`，并 `NOT EXISTS` 排除含机器人整局（4.2/D5）。

**高/低**
- H1 查叫行为测试在原实现下写绿 ⇒ 改为混合状态两档对拍 + 源码不读取字段的契约闸 + admin/好友房无控件；Task 2 更新。
- H2 补齐 `doc-sync.test.ts` 与 admin probe 的“预留未启用/从未置位/未接入”断言更新。
- H3 join 总闸先于好友房对全玩法生效，更新 `rooms.service.test.ts`/`rooms-join-xlch-gate`/WS 测试矩阵与契约说明。
- H4 语音弃牌 diff 改序列 key（不依赖长度），适配 `markHu` 删弃牌；Task 9 更新。
- L1 旧会话 `discardCount` 回退近似已注明；L2 `anyHu` 统一用 `isHued`（已改）；L3 语音增量实测约 112 KiB，预算仍 ≤2048；L4 `SX_RULES_FORM.defaults` 用完整 4 键对象（已改）。
