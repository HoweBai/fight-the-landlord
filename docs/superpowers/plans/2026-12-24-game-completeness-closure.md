# 玩法完整性收口实现计划（2026-12-24）

> 依据：`docs/superpowers/specs/2026-12-24-game-completeness-closure-design.md`。
> 流程：每任务 TDD（红 → 绿 → 提交），不夹带无关重构；不提交工作区原有 `AGENTS.md` 改动。
> 提交尾行：`Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。

## Global Constraints

- 协议/共享改动后先 build（`npm -C packages/protocol run build`、`npm -C packages/shared run build`）再跑依赖 dist 的探针。
- 测试命令：本环境无 `pnpm`，用 `npm -C <pkg> test` / `npm -C <pkg> run lint`；admin 用 `node scripts/verify-admin-static.mjs` 及探针。
- 时间列类型：DDZ2/PDK `ended_at` 是 BIGINT epoch ms，SQL 参数必须绑 number；DDZ/`created_at`/`last_seen_at` 是 DATETIME，绑 Date。
- 不新增 `GameType`/配置键/数据库迁移；DDZ2 复用 `gameType='doudizhu'` + `playerCount=2`。
- 前端不得含规则计算；语音只做 cue 选择。
- 每个任务完成即提交，保持工作区除 `AGENTS.md` 外干净。

---

## Task 1：四川麻将过水锁按文档解除（S1-a）

**Files**
- `packages/shared/src/mahjong/session.ts`（`MahjongSession` 新增可选 `discardCount?: number`）
- `packages/shared/src/mahjong/actions.ts`（`drawFor` 清空 `passedHu`；`discard` 维护 `discardCount`）
- 测试：`packages/shared/src/mahjong/claims.test.ts` 或新增 `packages/shared/src/mahjong/rules-alignment.test.ts`

**TDD**
1. 红测：构造局面——玩家 1 对弃牌过胡（记 `passedHu`）→ 玩家 1 自己摸牌（经 `drawFor`）→ 断言 `passedHu` 清空；同时补反例：未摸牌前仍不可胡（`sameTile`），过水后先碰（不摸牌）仍锁，`sameTileOrHigherFan` 低番仍不可胡、高番可胡。
2. 运行 `npm -C packages/shared test -- src/mahjong/rules-alignment.test.ts` 确认红。
3. 实现：
   - `drawFor`：`player.hand.push(next); player.passedHu = [];`（置于最后四张强胡检查前，注释指向 §5.2）。
   - `discard`：push 弃牌前计算 `const prior = s.discardCount ?? s.players.reduce((n,p)=>n+p.discards.length,0);`，push 后 `s.discardCount = prior + 1;`。
   - `cloneSession` spread 已复制 `discardCount`；`createMahjongSession` 初始化 `discardCount: 0`。
4. 跑绿并跑 `npm -C packages/shared test`；回归 hz 过水测试。

**Commit**：`fix(shared): 过水锁改为自己摸牌后解除`

---

## Task 2：移除查叫“全员同状态”死配置入口（S1-b）

**Files**
- `packages/shared/src/mahjong/settle.ts`（查叫条件只看 `chajiaoEnabled`）
- `admin/app.js`（`MAHJONG_RULES_FORM` 的 `chajiaoAllSameState` 标 `deprecated:true`；通用/HZ 表单渲染跳过、`readValue` 保留快照原值）
- `apps/client/src/pages/game/game.vue`（好友房隐藏该控件；`passHuMode` 文案修正）
- 测试：`packages/shared/src/mahjong/settle.test.ts`、`packages/protocol/src/mahjong/admin-rules-form.gate.test.ts`、`scripts/admin-mahjong-rules-form-probe.mjs`、`scripts/admin-hz-rules-form-probe.mjs`
- 文档：`docs/games/mahjong.md` §6/§8/§290 段

**TDD**
1. 红测（shared）：同一混合状态荒庄局分别以 `'none'`/`'pay'` 结算，断言事件账完全一致；all-ready/all-not-ready 两值均无 `chajiao`；另加源码契约闸（读 `settle.ts` 断言不再读取 `chajiaoAllSameState`——旧实现会红）。
2. 红测（协议/admin 静态）：断言 `MAHJONG_RULES_FORM` 字段仍完整（gate 通过）、探针 DOM 字段数成都 19/HZ 34、页面无“全员同状态”控件且保存保留原值。
3. 实现：
   - `settle.ts`：`if (session.rules.chajiaoEnabled) { ... }`。
   - `admin/app.js`：`buildFieldGroup` 遇到 `field.deprecated` `continue`；`buildMahjongRulesEditor.readValue` 在 `snap.chajiaoAllSameState` 存在时原样写回；`buildHzRulesEditor` 同样跳过 deprecated + 保留；更新 `passHuMode` note/选项（sameTile = 自己摸牌前不可再胡同一张、摸牌后解除）与 `chajiao` note。
   - `game.vue`：移除“查叫 / 全员同状态”`<label>`；`passHuMode` 选项文案改“同张不可再胡（摸牌后解除）”。
   - 更新 probe 字段数（20→19、35→34）及断言。
4. 跑 `npm -C packages/shared test`、`npm -C apps/client test -- test/friend-room-rules.test.ts`、`npm -C packages/protocol test -- src/mahjong/admin-rules-form.gate.test.ts src/mahjong/admin-hz-rules-form.gate.test.ts`、`node scripts/admin-mahjong-rules-form-probe.mjs`、`node scripts/admin-hz-rules-form-probe.mjs`（先 build protocol）。

**Commit**：`fix(mahjong): 废弃并隐藏查叫全员同状态配置`

---

## Task 3：天胡/地胡接线（S1-c）

**Files**
- `packages/shared/src/mahjong/claims.ts`（`huContext` 置位）
- `packages/shared/src/mahjong/actions.ts`（`discardCount` 增量，承接 Task 1）
- `packages/protocol/src/mahjong/fan-info.ts`、`packages/protocol/src/mahjong/rule-summary.ts`
- `admin/app.js`（`MAHJONG_FAN_INFO` 镜像 + 文案）
- 测试：`packages/shared/src/mahjong/fan-behavior.test.ts` / `claims.test.ts` / `doc-sync.test.ts`、`packages/protocol/src/mahjong/fan-info.test.ts`、`rule-summary.test.ts`、`scripts/admin-mahjong-rules-form-probe.mjs`
- 文档：`docs/games/mahjong.md` §4.1/§9

**TDD**
1. 红测（shared）：
   - 天胡：`dealerSeat=0`、零弃牌、无杠、无胡、庄家自摸胡 → `baseName='tianHu'`（`optionalFans.tianHu=6`）；闲家自摸/已有弃牌/庄家点炮/杠后补牌/曾发生杠/已有胡不触发。
   - 地胡：`discardCount=1`、`lastDiscard.seat=dealerSeat`、无杠、闲家点炮胡 → `baseName='diHu'`；闲家自摸/第二张弃牌/抢杠/庄家胡/曾发生杠/杠后弃牌不触发；一炮多响两名闲家均触发（`discardCount` 稳定、`markHu` 删弃牌不回落）。
   - `huContext` 对缺字段 fake 防御返回 false。
2. 红测（protocol）：`fan-info` 所有 `wired=true`；`rule-summary` 配值 >0 时出现正式番行且无“预留未启用”。
3. 实现：
   - `huContext`：
     ```ts
     const discardCount = typeof session.discardCount === 'number'
       ? session.discardCount
       : (session.players ?? []).reduce((n, p) => n + (p.discards?.length ?? 0), 0);
     const anyGang = (session.scoreEvents ?? []).some((e) => e.kind === 'gang');
     const anyHu = (session.players ?? []).some((p) => isHued(p));
     const dealer = session.dealerSeat;
     const tianHu = selfDraw && discardCount === 0 && dealer !== undefined && seat === dealer &&
       !anyGang && !anyHu && session.lastDraw?.fromKong !== true;
     const diHu = !selfDraw && !robbingKong && discardCount === 1 &&
       dealer !== undefined && seat !== dealer && session.lastDiscard?.seat === dealer &&
       !anyGang && !anyHu;
     ```
     填入返回对象。`resolveClaims` 候选阶段缓存 `Map<seat, ScoreResult>`，后续 `markHu` 复用（不重算）。
   - `fan-info.ts` 与 `admin/app.js` 镜像同步：`wired:true`，天胡“庄家开局未出牌即胡”，地胡“闲家胡庄家本局第一张弃牌”，`playerCaveat` 说明默认 0 关闭、开启后只算该主番。
   - `rule-summary.ts` 无需结构改动（`wired` 驱动）；如有静态文案“预留”一并更新。
   - docs：§4.1 改为“可配置（默认 0 关闭）”；§9 移除“天胡/地胡首版不做”，写明定义。
4. 跑 shared/protocol/admin probe 定向测试。

**Commit**：`feat(mahjong): 接入天胡地胡触发并更新番型说明`

---

## Task 4：二人斗地主接入胜率扫描与风控详情（S2-a）

**Files**
- `packages/user-service/src/risk/scan.service.ts`
- `packages/user-service/src/risk/admin-risk.service.ts`
- 测试：`packages/user-service/test/risk-scan.test.ts`、`risk-admin.test.ts`

**TDD**
1. 红测：给 fake DB 增加 DDZ2 行；断言同一用户 3 人 + 2 人 games/wins 相加后触发一次斗地主胜率命中；DDZ2 查询失败使 `doudizhu` 降级；admin 详情 `byGame.doudizhu` 包含 2 人局且总 games/wins 为三表合计。
2. 实现：
   - `RISK_WIN_RATE_SQL` 用 `UNION ALL` 合并 `game_record_players_ddz2p/game_records_ddz2p`（活跃用户、random/gold、is_robot=0），合并循环对 `byGame.doudizhu` 累加而非覆盖。
   - 新增 `RISK_STATS_DDZ2_SQL`（参数 userId；同口径），`admin-risk.service` 并行/顺序查询并累加 `ddzGames/ddzWins` 后再算 total/rate。
   - 更新测试侧独立 SQL 誊写与 fake DB 分发、既有断言。
3. 跑 `npm -C packages/user-service test -- test/risk-scan.test.ts test/risk-admin.test.ts`。

**Commit**：`feat(risk): 二人斗地主纳入胜率扫描与风控详情`

---

## Task 5：二人斗地主接入资金异常扫描（S2-b）

**Files**
- `packages/user-service/src/risk/fund-scan.ts`
- 测试：`packages/user-service/test/fund-scan.test.ts`

**TDD**
1. 红测：新增 5 条 SQL 全文断言（DDZ2 同设备、2 人对子、金币局计数、胜局 ref），fake DB 注入 DDZ2 行：同设备命中、对子胜率/频次命中、高抽水与 3 人计数合并；DDZ2 查询失败使 `doudizhu` 降级。
2. 实现：
   - 常量 `FUND_SAME_DEVICE_DDZ2_SQL`、`FUND_PAIR_DDZ2_SQL`、`FUND_RAKE_COUNTS_DDZ2_SQL`、`FUND_WIN_REFS_DDZ2_SQL`（`MAX_EXECUTION_TIME`、确定性 ORDER BY/LIMIT）。对子胜负用 `a.won`/`b.won`（DDZ2 表无 `winner_seat`），全部查询带 `NOT EXISTS (SELECT 1 FROM game_record_players_ddz2p x WHERE x.record_id = ... AND x.is_robot = 1)`；同设备参数顺序 `[from7dMs:number, nowMs:number, from7d:Date, from7d:Date, min, limit]`（DDZ2 ended_at BIGINT 用 number，user_devices DATETIME 用 Date），其余 DDZ2 查询时间全绑 number。
   - `collect` 增加 4 次 `run`（scope `'doudizhu'`，cap 同现有）；同设备行并入现有循环；对子行按 gameType `'doudizhu'` + `playerCount:2` 生成 pairWinRate/pairFrequency；高抽水按用户合并 DDZ3+DDZ2 counts/refs 后再判定。
   - 保持现有 PDK 行和 3 人行为不变；更新 fake DB 与断言计数。
3. 跑 `npm -C packages/user-service test -- test/fund-scan.test.ts`。

**Commit**：`feat(risk): 二人斗地主纳入资金异常扫描`

---

## Task 6：二人斗地主接入 C2 对账与后台玩家页（S2-c）

**Files**
- `packages/currency-service/src/reconcile/records-reconcile.sql.ts` / `.service.ts`
- `packages/user-service/src/players/admin-players.service.ts`
- `admin/app.js`（近期对局标签 + 合计文案）
- 测试：`packages/currency-service/test/records-reconcile.test.ts`、`packages/currency-service/test/helpers/fake-currency-db.ts`、`packages/user-service/test/admin-players.test.ts`

**TDD**
1. 红测（currency）：新增 `RECORDS_RECONCILE_DDZ2_SQL` 全文断言；fake DB 支持 `table:'ddz2'` 记录，验证 DDZ2 记录无 op → missingOps、op ↔ 记录金额一致不报错、时间参数 number。
2. 红测（user）：`admin-players` 列表 games/wins/lastActive 包含 DDZ2；recentGames 返回 DDZ2 行带 `playerCount:2` 并按 endedAt 合并排序；summary 的 lastActive 包含 DDZ2。
3. 实现：
   - SQL：`SELECT p.id AS player_id, r.id AS record_id, r.room_code, r.game_version, 'doudizhu' AS game_type, r.mode, r.base_score, r.ended_at, p.user_id, p.is_robot, p.robot_id, p.money_delta, p.score_change FROM game_records_ddz2p r JOIN game_record_players_ddz2p p ON p.record_id = r.id WHERE r.ended_at >= ? AND r.ended_at < ? AND p.id > ? ORDER BY p.id ASC LIMIT ?`（参数 number）。
   - service：snapshot 增加 `ddz2` 查询（`[marginFrom, marginTo]` number），classify 并入 `[data.ddz2,'doudizhu']`；内部记录 map 键对 DDZ2 加 `ddz2:` 来源前缀防与 3 人同 `room:version` 合并；op 匹配时若 `recordsByRoomVersion` 命中多个来源（即使 exact 命中）一律记 `ambiguous`，不静默错配；结果仍归 doudizhu。
   - `admin-players`：`LAST_ACTIVE_MS_EXPR` 加 DDZ2；`PLAYERS_FROM_SQL` 加 `dg` 子查询；`enrich` 加 DDZ2 聚合；`recentGames` 加 DDZ2 查询并返回 `playerCount:2`（其它行保持原字段）；更新 fake query。
   - `admin/app.js`：`gameLabelText` 增加 `playerCount` 可选参数或单独 helper（2 → `斗地主（2 人）`）；玩家详情合计文案“全部玩法合计”。
4. 跑 currency/user 定向测试 + `node scripts/verify-admin-static.mjs`。

**Commit**：`feat(platform): 二人斗地主接入资金对账与后台玩家统计`

---

## Task 7：山西麻将后台结构化表单（S3）

**Files**
- `admin/app.js`：`SX_RULES_FORM`、`buildSxRulesEditor`、分派、`CONFIG_NOTES`/`STRUCT_META` 文案
- `packages/protocol/src/mahjong/admin-sx-rules-form.gate.test.ts`（新建）
- `scripts/admin-sx-rules-form-probe.mjs`（新建）、`package.json`（`verify:admin-sx-rules`）
- `scripts/verify-admin-static.mjs`

**TDD**
1. 红测：先写 gate 测试（提取 `SX_RULES_FORM`，校验 6 组、字段集合、enum/int 范围、fanTable 9 键、defaults 经 `parseMahjongRules` 等于 `DEFAULT_SHANXI_RULES`、legacyTop 严格等于默认对象非规范键）；运行确认红。
2. 实现 `SX_RULES_FORM`（defaults 为完整 `{preset:'shanxi', rulesVersion:1, claimWindowMs:5000, sx:{...DEFAULT_SX_RULES}}`；legacyTop 同 TDH 22 键；groups：玩法模式/胡牌与流局开关/节奏与流局/杠分倍数/点数与倍率/牌型倍数表；tables/fanLabels/fanNotes）。
3. 实现 `buildSxRulesEditor`（复制 TDH 结构并支持 enum；默认值取 `SX_RULES_FORM.defaults.sx`）：
   - 固定 `preset='shanxi'`；`rulesVersion` 保留；`claimWindowMs` 顶层；`sx` 其余；
   - 未知顶层/sx/嵌套（gangScores/multipliers/fanTable）保留；移除按钮；
   - `baopaiMode='notReadyPaysAll' && tingMode!=='required'` 本地 `fieldErr`；
   - 重置发送 `{preset:'shanxi', rulesVersion}`。
   - 分派 `buildSxRulesJsonEditor` → `buildSxRulesEditor`，删除旧 JSON 编辑器；更新 `CONFIG_NOTES['game.mahjong.sx.rules']` 为分组表单说明。
4. 写 probe（jsdom：渲染/初值/修改保存/越界/互斥/重置/未知字段/缺字段坏形状），更新 `verify-admin-static` SX 断言。
5. 跑 `npm -C packages/protocol run build && npm -C packages/protocol test -- src/mahjong/admin-sx-rules-form.gate.test.ts`、`node scripts/verify-admin-static.mjs`、`node scripts/admin-sx-rules-form-probe.mjs`、TDH/HZ 探针回归。

**Commit**：`feat(admin): 山西麻将规则改结构化表单`

---

## Task 8：横向缺陷修复（S4）

**Files**
- `packages/robot-service/src/robot/robot.service.ts` + test
- `packages/room-service/src/rooms/rooms.service.ts`、`src/gateway/message.router.ts` + tests
- `packages/room-service/src/gateway/record-outbox.service.ts` + test
- `packages/room-service/src/currency/settle.sweeper.ts` + `test/currency/settle-outbox.test.ts`

**TDD**
1. 红测：
   - robot availability：`mahjong`/`paodekuai` 恒可给，`doudizhu` 仍走健康探测；
   - join：对 ddz/pdk waiting 房，总闸关或人数闸关 ⇒ 12012；`playing` 不拦；ddz2 旧客户端缺 `playerCount` 仍 12012；好友房/麻将变体/换三张既有闸保持；
   - outbox：mahjong 条目出现在 `recordOutboxSize/OldestSeconds{game_type='mahjong'}`；settle outbox 的 `currencySettleOutboxSize/OldestSeconds{game_type='mahjong'}` 同样可见。
2. 实现：
   - `availability`：`if (gameType === 'paodekuai' || gameType === 'mahjong') return { canProvide: true }`。
   - REST/WS join：仅 `waiting` 房按顺序执行通用 `gameEnabled(roomGameType)`（12012）→ `supportsRoomPlayerCount(roomGameType, room.maxPlayers)`（12012，`maxPlayers` 非正整数跳过）；其后再走麻将变体/好友房 12006/status 12008/玩法变体/ddz2 `playerCount=2` 旧客户端检查；`playing` 不拦；更新 practice/旧房/在途局测试矩阵。
   - outbox `setGauges` 与 `settle.sweeper.refreshOutboxGauges`：maps 与循环加入 `mahjong`。
3. 跑 robot/room 定向测试 + `npm -C packages/room-service test`。

**Commit**：`fix(platform): 修复玩法门禁、机器人可用性与麻将 outbox 指标`

---

## Task 9：麻将语音播报（S5）

**Files**
- `apps/client/src/pages/table/static/audio/Mj_voice_{wan,tong,tiao}_{1..9}.mp3`、`Mj_voice_chi.mp3`（自幼麟素材复制）
- `apps/client/src/audio/cues.ts`、`apps/client/src/audio/mahjong-voice.ts`（新建）
- `apps/client/src/composables/useTableSound.ts`
- `apps/client/test/audio.test.ts`、`apps/client/test/mahjong-voice.test.ts`（新建）
- `packages/protocol/src/game.ts` + `game.test.ts`（voiceAnnouncements）
- `THIRD-PARTY-NOTICES.md`、`docs/games/mahjong.md`

**TDD**
1. 红测：`mahjongTileVoiceCue` 映射 27 张（万→wan1..9、筒→tong1..9、条→tiao1..9），字牌/红中 null；CUES 103 条且新增文件存在；出牌视图 diff 广播对应 src（自己/别人）、无语音字牌自己回落 MjSort、别人字牌不响、`chi` 副露播 `MjVoiceChi`、`sfxOn=false` 静默、bootstrap 不补播。
2. 实现：复制 28 个 mp3；CUES 加 28 项；新增纯映射模块；`useTableSound` 用每座弃牌 tileType 序列 key 做前后差分（不依赖长度，覆盖 `markHu` 删除弃牌），取变化座位的最新一张：
   - 有语音 `playCue(voice)`；无语音且本人出牌 `playCue('MjSort')`；本人出牌始终保留轻震（语音替换 `MjSort` 但不取消轻震）；无语音且别人不响；
   - 副露分支 `parsed.kind === 'chi'` → `playCue('MjVoiceChi')`，不再落入杠分支；
   - 保持 bootstrap/结算锁/haptic 行为。
3. 更新 `audio.test.ts` 既有“自己出牌 MjSort”为语音断言，保留字牌回落测试；`game.ts` capability true。
4. 更新 notices 与文档。
5. 跑 `npm -C apps/client test -- test/audio.test.ts test/asset-budget.test.ts test/mahjong-voice.test.ts` 与 `npm -C apps/client run lint`。

**Commit**：`feat(client): 麻将数牌与吃牌语音播报`

---

## 全量验证

- `npm -C packages/protocol test && npm -C packages/shared test`
- `npm -C packages/user-service test`、`npm -C packages/currency-service test`、`npm -C packages/room-service test`、`npm -C packages/robot-service test`
- `npm -C apps/client test && npm -C apps/client run lint`
- `node scripts/verify-admin-static.mjs`、`node scripts/admin-mahjong-rules-form-probe.mjs`、`node scripts/admin-hz-rules-form-probe.mjs`、`node scripts/admin-tdh-rules-form-probe.mjs`、`node scripts/admin-sx-rules-form-probe.mjs`
- build protocol/shared 后跑必要 conformance 单元（若本机无 Docker 则登记真栈未跑）。

## 计划审查记录

### 2026-12-24 独立计划审查

- **阻断**：B1 一炮多响 anyHu 翻转 → 候选阶段缓存 score 复用（Task 3）；B2 C2 exact 命中忽略多候选 → candidates 多来源一律 ambiguous（Task 6）；B3 DDZ2 对子 SQL 无 `winner_seat` → 用 `a.won/b.won` + NOT EXISTS 排除机器人局（Task 5）。均已在计划修订。
- **高**：H1 查叫红测改为混合状态对拍 + 源码契约闸；H2 补 `doc-sync.test.ts` 与 admin probe 断言更新；H3 join 契约更新测试矩阵；H4 语音 diff 改序列 key。
- **低**：L1 旧会话回退近似已注明；L2 用 `isHued`；L3 语音增量按实测约 112 KiB 记录（预算仍 ≤2048）；L4 SX defaults 用完整 4 键对象，静态断言/探针计数同步。
- 结论：无未处置阻断，可开工。

---

## 实施完成记录（2026-12-24）

- 规格/计划：`2fb442b`
- S1 麻将规则对齐：`cb4df2c`
- S2 二人斗地主平台边界：`f745661`（胜率/风控）、`f2a1fbb`（资金异常）、`56e6211`（C2 对账/后台玩家）
- S3 山西结构化表单：`b8470ed`
- S4 横向修复：`f736684`；入房测试适配 `7132d86`
- S5 麻将语音：`045730f`；文档措辞 `fa28739`
- 代码审查处置：`c75d16d`
- 语音花色映射修正：`a064522`（幼麟牌序为筒/条/万：筒=21–29、条=1–9、万=11–19；补 MD5 素材内容回归测试）

### 验证读数

- `packages/protocol`：511 passed；lint 通过
- `packages/shared`：835 passed；lint 通过
- `packages/user-service`：受影响用例全绿；全量本地 471 passed，`auth.controller`/`auth.service` 两个文件因本机缺少 `bcrypt` 原生二进制无法加载（环境问题，未改相关代码）
- `packages/currency-service`：616 passed；lint 通过
- `packages/room-service`：1238 passed（复审修正后定向 + 全量）；lint 通过
- `packages/robot-service`：155 passed；lint 通过
- `apps/client`：2421 passed + 2 skipped；`audio`/`asset-budget`/`mahjong-voice` 定向通过；`vue-tsc` 通过；`app-endpoint.test.ts` 因既有 `scripts/build-app.mjs` 导入在 vitest 报 SyntaxError（未改该文件）
- admin：`verify-admin-static` 964 checks；mahjong/HZ/TDH/SX 四个规则表单 probe 全绿；`admin-players-probe` 全绿
- 跑得快 2/4 人金币场：既有 `tools/conformance/src/slices/slice-33-pdk-risk-gold.ts` 已覆盖真局/截断/记录（`baselines.json` floor 60），本轮未新增切片

## 代码审查记录（独立 reviewer）

- **Important 1（已修）**：WS `room.join` 缺好友房门禁 → `message.router.ts` 补 waiting+practice+`friendRoomEnabled` 12006，补 WS 测试。
- **Important 2（已修）**：地胡一炮多响缺 `applyMahjongAction` 集成回归 → `claims.test.ts` 补两名闲家均 `地胡+6` 用例。
- **Important 3（已修）**：高抽水 refs 跨来源冲突/重复累计 → `fund-scan.ts` 跨 3/2 人同 `room:version` 跳过、同用户同 ref 去重，补测试。
- **Minor 4（已修）**：DDZ2 同设备 SQL 补 `NOT EXISTS` 机器人局。
- **Minor 5（已修）**：对账 DDZ2 内部键前缀统一为 `ddz2:`。
- **Minor 6（已修）**：补语音 `sfxOn=false` 静默测试；同签名极端场景留作低风险边界。
- **Minor 7（已修）**：SX gate 补 `defaults.sx` 键集全等与逐字段默认值存在断言。
- **Minor 8（已修）**：`admin-players` 的 DDZ2 查询补 `NOT EXISTS` 机器人整局排除。
- 结论：无 Critical；Important 全部修复并验证。
