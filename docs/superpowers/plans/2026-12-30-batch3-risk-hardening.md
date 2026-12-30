# 全玩法完备性第三批（跳过增长）：风控基础加固与阈值补齐实现计划（2026-12-30）

> 依据：`docs/superpowers/specs/2026-12-30-batch3-risk-hardening-design.md`（已完成设计对抗审查并修订）。
> 流程：每任务 TDD（写红测 → 跑红 → 最小实现 → 跑绿 → 单独 commit）；不夹带无关重构。
> 提交尾行按 CLAUDE.md：`Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。
> 本环境无 pnpm/Docker：用 `npm -C <pkg> test/lint`、`node scripts/...`；协议改动先 `npm -C packages/protocol run build`；真栈 conformance 不跑（仅 `tsc`/静态）。

## Global Constraints

- 每任务只改本任务需要的文件；工作区无关改动不提交；不新增 `GameType`；不改告警 PromQL 表达式。
- 协议键顺序固定：T3 4 键 → T4 14 键 → T5 10 键；最终 `CONFIG_KEYS` 222、active 206、CONFIG_IA 206、CONFIG_CONTROLS 187、numberKeys 90、CONFIG_NOTES 206（verify-admin-static 六项计数：proto/active/iaKeySet/notes/controls/numberKeys 全部同步；`STRUCT_KEYS=19`、`BOOL_KEYS=95`、`TEXT_KEYS` 不变；`entries.size` 与 `178=159∪19` 联动更新）。
- 配置键同步清单：`packages/protocol/src/config.ts`、`config.test.ts`、`mahjong/{ermj-rules,profile,sx-protocol}.test.ts`、`packages/config-service/src/migrations/*`、`test/migration.test.ts`、`test/helpers/config-probe.ts`、`test/platform-config.service.test.ts`、`admin/app.js`（IA/NOTES/CONTROLS）、`scripts/verify-admin-static.mjs`（六项计数/NUMBER_SUFFIX/页签与键集/新键 NOTES 条目正则）、`scripts/admin-config-tabs-probe.mjs`（SNAPSHOT；T5 起 5 页签顺序）、`docs/games/mahjong.md`、`packages/shared/src/mahjong/doc-sync.test.ts`、`docs/ops/first-deploy.md`、`tools/conformance/src/slices/slice-20-risk-control.ts`。
- 探针同步节奏：T3 只补 SNAPSHOT 4 键（不新增页签）；T4 只补 SNAPSHOT 14 键（仍 4 页签）；T5 补 SNAPSHOT 10 键 + 改 5 页签顺序 + 点击 `资金异常检测` 渲染断言；T7 只复核，不重复改页签/键集。
- 迁移类名必须末 13 位数字；不要在 migrations 目录导出非迁移函数（TypeORM 发现判据）。
- 扫描/风控测试中的 SQL 文本全文誊写必须同步；fake DB 条件谓词精确匹配。
- 新测试先红后绿；每次 commit 前跑定向测试 + lint；最终全量验证。

---

## Task 1（T1）：玩家登录/再认证失败限流

**Files**
- `packages/user-service/src/auth/auth.service.ts`
- `packages/user-service/test/auth.service.test.ts`

**Steps（TDD）**
1. 写红测（auth.service.test.ts）：
   - 改造 `fakeRedis`：支持 `get`、`set` 的 `PX/EX/NX`、`del` 多键、`eval` 识别 `RECORD_AUTH_FAILURE_LUA`（INCR/PEXPIRE/锁 PX 语义）并支持注入时钟/到期；其他脚本仍返回 1（register 手机锁 release 计数不破）。
   - 新增常量/键导出导入：`AUTH_FAIL_WINDOW_MS=900000`、`AUTH_FAIL_THRESHOLD=5`、`AUTH_LOCK_BASE_MS=60000`、`AUTH_LOCK_MAX_MS=900000`、`AUTH_RATE_LIMIT_MESSAGE`、`authLoginKey/authLoginLockKey/authReauthKey/authReauthLockKey`、`RECORD_AUTH_FAILURE_LUA`。
   - 登录：5 次错密 → 第 6 次（即使密码正确）抛 `DomainError(RATE_LIMITED, '尝试次数过多，请稍后再试')`（10006/429）且第 6 次不调用 `findByPhone`（断言调用次数不增）；4 次错密后正确登录成功并清零（随后 4 次错密仍不被锁、第 5 次才锁）；不同手机号互不影响；退避 TTL：第 5 次 60s / 第 6 次 120s / 第 7 次 240s / 第 8 次 480s / 第 9+ 次 900s（推进假时钟验证锁到期与重锁）；`USER_NOT_FOUND`/`USER_BANNED` 不计数；密码正确但设备绑定失败仍清零；Redis `get`/`eval`/`del` 抛错时 warn 且 fail-open（登录/出错路径不被吞成限流）；键名不包含明文手机号；带空格 phone 的键与 trim 后一致，查库参数保持原值（兼容历史注册形状）。
   - 再认证：5 次错密后第 6 次（含正确）返回 10006 且不查询用户（`findById` 调用次数不增）；正确密码清零；登录失败桶与 reauth 桶互不影响；Redis 异常 fail-open。
   - 备注：conformance `slice-07.3-edge.ts` 固定未知手机号错密不计次（仅现有账号密码错误计数），因此不受影响；若后续切片对已注册账号重复错密需注意 5 次锁窗。
2. 跑红：`npm -C packages/user-service test -- test/auth.service.test.ts`（预期新用例红）。
3. 最小实现（auth.service.ts）：常量/键/Lua/三个私有 helper（`assertNotRateLimited(lockKey,label)`、`recordAuthFailure(failKey,lockKey,label)`、`clearAuthFailures(failKey,lockKey,label)`），Lua 中锁时长 `math.floor(... + 0.5)` 取整；`login` 键用 `dto.phone.trim()` 归一、查库仍用 `dto.phone`，锁检查在 `findByPhone` 前；仅密码 mismatch 计次，正确密码在设备绑定前清零；`reauth` 同理在 `findById` 前检查、找回后仅密码错计次、正确清零后写 ticket；所有 Redis 异常 warn 后放行（保留原错误语义）。
4. 跑绿：`npm -C packages/user-service test -- test/auth.service.test.ts`；`npm -C packages/user-service run lint`。
5. Commit：`fix(auth): 玩家登录与再认证增加账号维度失败计数与指数退避`。

---

## Task 2（T2）：WS 普通消息限流按 userId 跨连接共享

**Files**
- `packages/room-service/src/gateway/message.router.ts`
- `packages/room-service/test/message.router.test.ts`

**Steps（TDD）**
1. 红测：修改既有「旗无 ⇒ 键仍是 ratelimit:ws:{socketId}」为 `ratelimit:ws:alice`；新增两 socket **不同 socket.id**（`makeSocket('alice')` 默认 `sock-1`，第二连接显式 `id='sock-2'`，照既有风险档测试写法）同 userId 共享普通档 20/5s（第一条 socket 发 20 条后，第二条 socket 首条 ack 10006；若沿用旧 socketId 键红测不判别）；不同 userId（不同 socket.id）不受影响；风控档仍 3/1s 按 userId 跨连接共享（既有用例保持）；断言正常档 `zadd` 键全为 `ratelimit:ws:alice` 且不再出现 `ratelimit:ws:sock-1`。
2. 跑红：`npm -C packages/room-service test -- test/message.router.test.ts`。
3. 最小实现：`routeClientMessageInner` 普通档键改 `` `ratelimit:ws:${userId}` ``；同步类注/`isRateLimited` 注释（正常档按 userId 跨连接 20/5s；风控档 3/1s；单 IP 连接上限在网关不改）；不改 `WS_RATE_LIMIT_LUA`/阈值/风控档键。
4. 跑绿：`npm -C packages/room-service test -- test/message.router.test.ts`；`npm -C packages/room-service run lint`。
5. Commit：`fix(room): WS 普通消息限流改为按 userId 跨连接共享`。

---

## Task 3（T3）：斗地主 2/3 人独立风控阈值、扫描分桶与详情分人数

**Files**
- 协议：`packages/protocol/src/config.ts`、`config.test.ts`、`src/mahjong/{ermj-rules,profile,sx-protocol}.test.ts`
- config-service：`src/migrations/1799900000002-DoudizhuRiskPlayerCountConfig.ts`、`src/migration-support/risk-thresholds.ts`（新）、`test/migration.test.ts`、`test/helpers/config-probe.ts`、`test/platform-config.service.test.ts`
- user-service：`src/config/config-cache.service.ts`、`src/risk/scan.service.ts`、`src/risk/admin-risk.service.ts`、`test/{config-cache,risk-scan,risk-admin}.test.ts`
- admin/文档：`admin/app.js`、`scripts/verify-admin-static.mjs`、`scripts/admin-config-tabs-probe.mjs`、`docs/games/mahjong.md`、`docs/ops/first-deploy.md`、`packages/shared/src/mahjong/doc-sync.test.ts`
- conformance：`tools/conformance/src/slices/{slice-20-risk-control,slice-33-pdk-risk-gold,slice-37-fund-anomaly}.ts`

**Steps（TDD）**
1. 红测（protocol）：`config.test.ts` 有序清单/尾部追加 4 键、长度 194→198、解析校验（合法/0.785/0.49/0/字符串/错误键名）；同步 `ermj-rules/profile/sx-protocol.test.ts` 长度→198。
2. 跑红：`npm -C packages/protocol test -- src/config.test.ts src/mahjong/ermj-rules.test.ts src/mahjong/profile.test.ts src/mahjong/sx-protocol.test.ts`。
3. 实现 protocol：`CONFIG_KEYS` 末尾追加 D3 4 键；`GAME_RISK_WIN_RATE_KEYS`/`MIN_GAMES_KEYS` 纳入；`npm -C packages/protocol run build`。
4. config-service 红测→实现：
   - `migration-support/risk-thresholds.ts`：解析 platform_config 行（照 `1799000000000` 的 normalizeDbJson 兼容「JSON 列返字符串 / 已解析值 / JSON 字符串包裹」三形态）、`resolveDoudizhuRiskSeed(rows)` 回退链（`game.doudizhu.risk.*` → `risk.*` → 默认；非法当前层→默认）；迁移 `DoudizhuRiskPlayerCountConfig1799900000002` 查询 4 个父键、`INSERT IGNORE` 4 行（player2/player3 同值）、down 删 4。
   - `migration.test.ts`：导入并测默认库（无父键→0.8/100）、新键自定义、仅 legacy 自定义、非法父键回落默认、三种存储形态、down params；`config-probe.ts`/`platform-config.service.test.ts` SEED 追加 4 键与 198 计数/文案；`config.test` 等。
   - 跑：`npm -C packages/config-service test -- test/migration.test.ts test/platform-config.service.test.ts`。
5. user-service config-cache 红测→实现：新增 `riskDoudizhuPlayerWinRateThreshold(2|3)`/`riskDoudizhuPlayerMinGames(2|3)`（key map + `hasSnapshotKey`；非法→默认不回退；缺失→`riskWinRateThreshold()`/`riskMinGames()`）；`config-cache.test.ts` 覆盖合法/非法/缺失/新键 legacy/快照 null/2 与 3 独立。
6. user-service scan 红测→实现：
   - `RISK_WIN_RATE_SQL` 加 `3 AS player_count`/`2 AS player_count`（其余 SQL 原样）；SPEC 誊写更新。
   - `DdzWinRow` 加 `player_count`；FakeScanDb `winRows` 类型与所有测试数据补 `player_count: 3`（或 2 用于 DDZ2 用例）；`makeScanConfig` 新增 `riskDoudizhuPlayerMinGames/WinRateThreshold`（旧 over `minGames/winRateThreshold` 映射默认，并支持 2/3 per-count 覆盖）。
   - 扫描合并 `byGame.doudizhu` 为按 playerCount 的桶；未知 player_count 跳过 + WARN；`ddzHits` 按各自阈值过滤+升序；`ddzHit`/`hit1`/指标不变；reasons 每桶含 `playerCount`。
   - 改写 13 处 ddz reason 期望；把「二人斗地主并入 doudizhu 桶」改为 2/3 分桶独立/分别阈值命中用例；`risk-scan.test.ts:1426-1444` 原先直接 `mockReturnValue` 旧 `cache.riskMinGames` 的「阈值每轮现读」用例改为 mock `riskDoudizhuPlayerMinGames`（并断言 2/3 getter 现读）；排查其余直接 mock 旧 `riskMinGames/riskWinRateThreshold` 的 ScanService 用例；新增 DDZ2=2 人桶、未知 player_count 跳过、非法/缺失回退；确保原「跨玩法不聚合」等边界仍绿。
   - 跑：`npm -C packages/user-service test -- test/config-cache.test.ts test/risk-scan.test.ts`。
7. user-service admin-risk 红测→实现：`RISK_STATS_SQL`/`RISK_STATS_DDZ2_SQL` 加字面量 player_count；service 按统计查询/DDZ2 查询分别置 `'3'`/`'2'` 桶；`byGame.doudizhu` 增 `byPlayerCount: {'2','3'}`（聚合=两桶和）；`risk-admin.test.ts` 更新 SPEC 誊写/整对象期望并新增分桶用例（2 人/3 人分别值、合计、空表 0）。
   - 跑：`npm -C packages/user-service test -- test/risk-admin.test.ts`。
8. admin/文档/联调同步：
   - `admin/app.js`：ddz risk 页签加 4 键（顺序 player2 win/min、player3 win/min、现有 global 两键）；CONFIG_NOTES 4 条；CONFIG_CONTROLS 4 条（win step 0.01，min number）；`renderRiskDetail` 加「斗地主分人数」行（**正确路径 `d.stats?.byGame?.doudizhu?.byPlayerCount?.['2']/['3']` 可选链**，文案显式「2 人/3 人」而非 `gameLabelText` 返回混合标签）。
   - `verify-admin-static.mjs`：六项计数 proto/active/iaKeySet/notes/controls/numberKeys → 198/182/182/182/163/66；`NUMBER_SUFFIX` 加 4 键；NOTES 4 键条目正则；`iaDom('ddz').tabs.find(id==='risk').keys` 与 6 键集合 `sameSet` 断言（新 4 + 全局 2）；`renderRiskDetail` 块内断言 `stats?.byGame?.doudizhu?.byPlayerCount`（与 PDK 断言区分，防假绿）。
   - `admin-config-tabs-probe.mjs`：仅 SNAPSHOT 补 4 键（不加页签、不改页签顺序）。
   - `docs/games/mahjong.md` 194→198（含麻将域说明保持准确）；`doc-sync.test.ts` 194→198；`docs/ops/first-deploy.md` 键表补 4 行。
   - conformance 切片：slice-20 **三处**（963-964 降阈、1063-1064 成功路径还原、1423-1424 finally 兜底）均改 `game.doudizhu.risk.player3.*`（不同时设 player2，避免额外还原）；slice-20 注释/文案「23 风控键」同步（本任务 27，最终 51）；slice-33 `DDZ_WIN/DDZ_MIN` 改 `player3` 键并纳入 remember/restore；slice-37 护栏改 player3 两键；slice-20 `RISK_SEED_VALUES` 追加 4 键。
   - 验证：`node scripts/verify-admin-static.mjs`、`node scripts/admin-config-tabs-probe.mjs`、`npm -C packages/shared test -- src/mahjong/doc-sync.test.ts`、`npm -C tools/conformance run lint`。
9. Run lint：protocol/config-service/user-service。
10. Commit：`feat(risk): 斗地主按 2/3 人分桶风控阈值并同步详情与配置面`。

---

## Task 4（T4）：麻将按变体独立风控阈值

**Files**
- 协议：同上 + 14 键
- config-service：`src/migrations/1799900000003-MahjongVariantRiskConfig.ts`、`src/migration-support/risk-thresholds.ts`（扩）、测试/SEED
- user-service：`src/config/config-cache.service.ts`、`src/risk/scan.service.ts`、`test/config-cache.test.ts`、`test/risk-scan.test.ts`
- admin/文档/conformance：`admin/app.js`、`scripts/verify-admin-static.mjs`、`scripts/admin-config-tabs-probe.mjs`、`docs/games/mahjong.md`、`docs/ops/first-deploy.md`、`packages/shared/src/mahjong/doc-sync.test.ts`、`tools/conformance/src/slices/slice-20-risk-control.ts`

**Steps（TDD）**
1. 红测（protocol）：`config.test.ts` 有序尾部 14 键（按 `MAHJONG_VARIANTS` 每变体 win/min）、长度 198→212、14 键 parse 正反例（错误文案带键名，含 `0.785`/`0`）；三处 mahjong 测试长度→212。
2. 实现 protocol：追加 14 键、纳入 `GAME_RISK_*_KEYS`、build；跑 protocol 定向测试转绿。
3. config-service：`migration-support` 增加 `resolveMahjongVariantRiskSeeds(rows)`（回退链对每 playerCount：playerN 存在→校验（非法→默认不回退）→全局麻将→斗地主 new→legacy→默认；xzdd/xlch/xzdd_hz/xlch_hz/sx 用 player4 链，ermj 用 player2 链，tdh 用 player4 链）；迁移 `MahjongVariantRiskConfig1799900000003` 查询相关父键、填 14 键、down 删 14；迁移测试覆盖默认库、自定义 player4/player2/全局/斗地主、非法父键、**tdh 取 player4 链与 ermj 取 player2 链的对照（含仅 player2 自定义时 tdh 仍取 player4/默认）**；SEED 212；跑 config-service 测试。
4. user-service config-cache 红测→实现：
   - `config-cache.service.ts` 增加**值导入** `import { isMahjongVariant } from '@fight-the-landlord/protocol'`（当前仅 type import，照抄片段会未定义）。
   - `MAHJONG_VARIANT_WIN_RATE_KEYS`/`MIN_GAMES_KEYS`（7 变体 × 2，显式 `Record` 键，getter 先 `isMahjongVariant(variant)`/`Object.hasOwn`）；`riskMahjongVariantWinRateThreshold(variant, playerCount)`/`riskMahjongVariantMinGames`（variant 键存在→校验（非法→默认不回退）；否则 `riskMahjongPlayer*` 链）；测试：variant 优先、非法→默认、缺失→playerN、playerN→全局、全局→斗地主/legacy、未知 variant/原型键→playerN、null 快照→默认。
5. user-service scan 红测→实现：`makeScanConfig` 增加两 getter（默认映射旧 `mahjongMinGamesN/mahjongWinRateN`/global over，并支持新变体 map over 字段）；判定按 (variant,playerCount) 阈值缓存 Map 解析 variant getter；新增变体独立阈值命中/不命中、变体缺失回落人数阈值、非法变体回落测试；reasons 不变（已含 variant/playerCount）；跑 `config-cache.test.ts`/`risk-scan.test.ts`。
6. admin/文档/conformance：
   - `mahjongRisk` 页签 keys 追加 14 键；CONFIG_NOTES 14 条 + 修正旧全局/人数备注「七变体合并样本」（写明 tdh 2/4 共用变体键、升级后复核）；CONFIG_CONTROLS 14 条（win step 0.01、min number）。
   - `verify-admin-static.mjs`：六项计数 → 212/196/196/196/177/80、mahjongRisk 键集（20 键 `sameSet`）、`NUMBER_SUFFIX` 14 键、NOTES 条目正则；`admin-config-tabs-probe.mjs` 仅 SNAPSHOT 增量 14 键（仍 4 页签）。
   - `docs/games/mahjong.md` 198→212 键、麻将域 89→103 键、写明变体阈值回退链与默认（含 tdh 共用提示）；`doc-sync.test.ts` 两处 198→212 并加变体阈值锚点；`docs/ops/first-deploy.md` 表补 14 行；slice-20 `RISK_SEED_VALUES` 追加 14 键（41）。
   - 跑静态/probe/doc-sync/conformance lint。
7. lint：protocol/config-service/user-service。
8. Commit：`feat(risk): 麻将风控按变体新增独立阈值并同步配置与文档`。

---

## Task 5（T5）：C3 资金异常阈值配置化

**Files**
- 协议：`packages/protocol/src/config.ts`、`config.test.ts`、三处 mahjong 长度测试
- config-service：`src/migrations/1799900000004-FundScanThresholdConfig.ts`、测试/SEED
- user-service：`src/risk/fund-defaults.ts`（新）、`src/risk/fund-scan.ts`、`src/config/config-cache.service.ts`、`src/risk/scan.service.ts`、`test/{config-cache,fund-scan,risk-scan}.test.ts`
- admin/文档/conformance：`admin/app.js`、`scripts/verify-admin-static.mjs`、`scripts/admin-config-tabs-probe.mjs`、`docs/games/mahjong.md`、`docs/ops/first-deploy.md`、`packages/shared/src/mahjong/doc-sync.test.ts`、`tools/conformance/src/slices/slice-20-risk-control.ts`

**Steps（TDD）**
1. 红测（protocol）：追加 10 键有序尾部、长度 212→222；`parseConfigValue` 对 10 键边界/非法（0、负数、越界、小数、字符串、三位小数、错误键名含键）；三处 mahjong 测试→222；实现 protocol 并 build。
2. config-service：迁移 `FundScanThresholdConfig1799900000004` 种子 10 键默认值（3/7/5/0.8/1000/10/26/20/5000/27），down 删 10；迁移测试；SEED 222；跑测试。
3. user-service：
   - 新建 `fund-defaults.ts`（`FUND_DEFAULTS` 10 数值 + 派生 ms 默认）；`fund-scan.ts` 现有 `FUND_*` 常量由它派生（数值不变，旧测试断言通过）。
   - `config-cache.service.ts` 新增 10 getter（导入 `FUND_DEFAULTS`，按 D6 范围校验，非法/缺失回落默认）；`config-cache.test.ts` 逐键正反/缺失/null 快照测试。
   - `fund-scan.ts`：定义最小 `FundThresholdReader` 接口；`FundScanCollector(dataSource, config?)`，缺省用默认常量；`collect()` 现读配置解析 window7dMs/scanWindow24hMs/opsWindowMs 与 7 个阈值，覆盖 `FundScanOptions` 未显式传入项；SQL params、HAVING 复核、JS 比较、reason `windowHours` 全用解析值。
   - `scan.service.ts`：`new FundScanCollector(dataSource, configCache)`；`risk-scan.test.ts` `makeScanConfig` 补 10 getter（默认=默认值）并断言扫描轮调用/参数默认不变；`fund-scan.test.ts` 既有默认测试全绿 + 新增注入配置 fake 测试（窗口/同设备/对子胜率/净赢/频次/高抽水阈值与 SQL params、reason windowHours）；`risk-scan.test.ts` 新增自定义 C3 配置生效断言（如 pairWinRate 0.9 不命中/命中边界）。
   - 跑 `config-cache.test.ts`、`fund-scan.test.ts`、`risk-scan.test.ts`。
4. admin/文档/conformance：
   - 风险域新增 `fundScan` 页签（name「资金异常检测」，置于 `mahjongRisk` 后 `clientGate` 前，keys 10）；CONFIG_NOTES 10 条（含默认=旧行为、非法回落、窗口约束提示）；CONFIG_CONTROLS 10 条（10 个 number；suffix：window7dDays=天、pairMinNetWin/rakeMinAmount=金币、scanWindowHours/opsWindowHours=小时，其余空）。
   - `verify-admin-static.mjs`：六项计数 proto/active/iaKeySet/notes/controls/numberKeys → 222/206/206/206/187/90；risk 5 页签顺序/键集（emergency/deviceMatch/mahjongRisk/fundScan/clientGate）；NUMBER_SUFFIX 10 键；NOTES 条目正则。
   - `admin-config-tabs-probe.mjs`：SNAPSHOT 增量 10 键；5 页签顺序断言；点击 `资金异常检测` 渲染断言。
   - `docs/games/mahjong.md` 212→222 键；**麻将域仍为 103 键**（`risk.fund.*` 不属麻将域）；`doc-sync.test.ts` 212→222；`docs/ops/first-deploy.md` 表补 10 行并同步头部键数文案；slice-20 `RISK_SEED_VALUES` 追加 10 键（51）并更新「23 风控键」注释/断言文案为 51。
   - 跑静态/probe/doc-sync/conformance lint。
5. lint：protocol/config-service/user-service。
6. Commit：`feat(risk): C3 资金异常阈值与窗口配置化并接入后台`。

---

## Task 6（T6）：修复 PDK C3-only 自动限流口径

**Files**
- `packages/user-service/src/risk/reviews.service.ts`
- `packages/user-service/test/risk-scan.test.ts`
- `admin/app.js`（autoThrottleScore 备注）、`docs/games/paodekuai.md`、`docs/ops/first-deploy.md`、`docs/design.md`（autoThrottle 键说明）

**Steps（TDD）**
1. 红测：将既有 `autoThrottleScore=25 + C3-only pdk（25 分）⇒ 不武装` 改为正测（已有 open 25 分行 + C3-only PDK reason ⇒ 第二轮武装 throttled/set 旗/auto_throttle 审计）；补负测：pdkScore=26/49/50 时 C3-only PDK 不武装；pdkScore=25 时 DDZ-only C3 / mahjong-only C3 / devices-only 25 分不武装；mixed（PDK C3 + DDZ）武装；throttled(auto) 续旗与回落解除；首轮新建行仍不武装（⚙️20）。覆盖四种 PDK C3 check（至少 sameDevice/pairWinRate/pairFrequency/highRake 参数化）。
2. 跑红：`npm -C packages/user-service test -- test/risk-scan.test.ts`。
3. 最小实现：`autoThrottleLine` 改为 `GAME_SCOPED_CHECKS.has(reason.check) && reasonGameType(reason)==='paodekuai'` 判定；注释说明覆盖旧 C3 spec D9 决定；不改变状态机其他分支/首轮不武装/autoThrottle=false 行为。
4. 文档/备注：`admin/app.js` autoThrottleScore NOTE 改「PDK 游戏域命中（胜率或资金异常 C3 四信号）」；`docs/games/paodekuai.md`、`docs/ops/first-deploy.md`、`docs/design.md` 同步；如 verify-admin-static 对备注有断言则同步。
5. 跑绿：`npm -C packages/user-service test -- test/risk-scan.test.ts`；lint；`node scripts/verify-admin-static.mjs`、`node scripts/admin-config-tabs-probe.mjs`。
6. Commit：`fix(risk): PDK 资金异常单命中纳入自动限流评分线`。

---

## Task 7（T7）：后台风控队列/详情按变体与人数筛选/展示

**Files**
- `packages/user-service/src/risk/admin-risk.controller.ts`、`admin-risk.service.ts`、`test/risk-admin.test.ts`
- `packages/api-gateway/src/gateway/gateway.controller.ts`、`test/gateway.controller.test.ts`
- `admin/app.js`、`admin/index.html`、`scripts/verify-admin-static.mjs`、`scripts/admin-config-tabs-probe.mjs`
- 文档：`docs/ops/first-deploy.md` 或 `docs/games/mahjong.md`（筛选口径说明）

**Steps（TDD）**
1. 红测（user-service）：
   - `REVIEWS_QUERY_KEYS` 加 `variant`、`playerCount`；**独立解析**（不复用 `parseBoundedString` 的泛化文案）：`variant` 非串/超长/非七变体统一 400 `variant 非法：必须是 xzdd|xlch|xzdd_hz|xlch_hz|tdh|sx|ermj`；`playerCount` 必须 `typeof v === 'string' && /^[234]$/.test(v)`，其余（数组/超长/`02`/`2.0`/5/空）统一 400 `playerCount 非法：必须是 2|3|4`。
   - service `RiskReviewListFilter` 加字段；`listReviews` 追加 `JSON_CONTAINS(reasons, JSON_OBJECT('detail', JSON_OBJECT('variant', ?)))` 与 `JSON_CONTAINS(reasons, JSON_OBJECT('detail', JSON_OBJECT('playerCount', CAST(? AS UNSIGNED))))`（与 gameType/status/cursor 以 AND 组合；params 类型 string/number；顺序断言）。
   - Fake DB `REVIEW_PREDICATES` 加两条精确条件谓词（解析 reasons 数组或字符串；variant 相等/playerCount Number 相等）；新增用例：variant=xzdd 命中、playerCount=4 命中、gameType+variant+playerCount 组合、旧行（无 detail.variant/playerCount）不命中、麻将 C3 无 variant reason 不命中、非法 400 且零查询。
2. 跑红：`npm -C packages/user-service test -- test/risk-admin.test.ts`。
3. 实现 user-service controller/service；跑绿 + lint。
4. api-gateway 红测→实现：`RISK_REVIEWS_QUERY_KEYS` 加 `variant`、`playerCount`（顺序 status,cursor,limit,gameType,variant,playerCount）；gateway.controller.test 增加带两键的白名单/顺序/编码用例（保留旧用例）；未知键仍 400；跑 `npm -C packages/api-gateway test -- test/gateway.controller.test.ts` + lint。
5. admin UI/静态：
   - `index.html`：筛选栏新增 `rk-variant`（全部 + 7 变体中文）与 `rk-player-count`（全部/2/3/4 人）；保持 10 列表头。
   - `app.js`：`riskState.filter` 默认含 variant/playerCount；`riskQuery` 追加；search/reset 读取/清空；400 提示条件覆盖新过滤；新增 `riskModeSummary/reasons` 解析（数组或 JSON 字符串容错，提取 detail.variant/playerCount 去重组标签）；`buildRiskRow` 玩法单元格渲染主标签 + 模式摘要（不增列）；`renderRiskDetail` 增「命中模式」行（`row.reasons`）；**斗地主分人数行复用 T3 已实现，不重复添加**；`resetRisk` 重置新控件。
   - `verify-admin-static.mjs`：更新计数/页签/键集；新增断言 riskQuery 含 variant/playerCount、html 含 `rk-variant`/`rk-player-count`、search/reset 读取新控件、buildRiskRow/renderRiskDetail 含模式摘要、loadRiskQueue 400 条件覆盖新过滤、风险表头仍 10 列；保留原 `filter.gameType`/`请先升级 user-service`/PDK `byPlayerCount` 判别断言（斗地主分人数断言已在 T3）。
   - 文档：在 `docs/ops/first-deploy.md`（或 `docs/games/mahjong.md`）注明队列变体/人数筛选仅命中 reasons detail 含该字段的元素（旧行与无字段 C3 不命中）。
   - `admin-config-tabs-probe.mjs`：复核最终 28 新键/5 页签顺序（前任务已改，不重复改坏）。
   - 跑：`node scripts/verify-admin-static.mjs`、`node scripts/admin-config-tabs-probe.mjs`。
6. Commit：`feat(admin): 风控队列与详情支持按变体与人数筛选展示`。

---

## 回归命令与预期

- `npm -C packages/protocol run build && npm -C packages/protocol test`
- `npm -C packages/config-service test`
- `npm -C packages/user-service test`
- `npm -C packages/room-service test`
- `npm -C packages/api-gateway test`
- `npm -C packages/shared test -- src/mahjong/doc-sync.test.ts`
- lint：`npm -C packages/protocol run lint`、`config-service`、`user-service`、`room-service`、`api-gateway`
- `node scripts/verify-admin-static.mjs`、`node scripts/admin-config-tabs-probe.mjs`、`node scripts/verify-monitoring.mjs`（保持绿）
- `npm -C tools/conformance run lint`（及 `build`）
- `git status` 干净（除本计划/审查文档外）

## 计划对抗审查记录

### 独立对抗审查（2026-12-30，计划 reviewer）

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| 1 | 阻断 | T2 两 socket 同 userId 若默认同 `sock-1`，旧按 socketId 实现也会绿（红测不红） | 已改 T2：第二连接显式 `id='sock-2'`，不同用户用不同 id，并断言旧键 `ratelimit:ws:sock-1` 不再出现 |
| 2 | 阻断 | T3 `renderRiskDetail` 写 `d.byPlayerCount` 路径错误，实际为 `d.stats.byGame.doudizhu.byPlayerCount` | 已改 T3 为可选链正确路径 + 静态切片断言，显式「2 人/3 人」文案 |
| 3 | 阻断 | T3 `risk-scan.test.ts:1426-1444` 直接 mock 旧 `cache.riskMinGames`，改扫描后用例必红 | 已改 T3 步骤：改为 mock `riskDoudizhuPlayerMinGames` 并断言 2/3 getter 现读，排查其余旧 getter mock |
| 4 | 高 | verify-admin-static 漏列 `iaKeySet` 计数（实际 6 项） | 已改 Global Constraints 与各任务：六项计数（proto/active/iaKeySet/notes/controls/numberKeys）+ notes 条目正则 + ddz risk 键集 `sameSet` |
| 5 | 高 | slice-20 成功路径还原（1063-1064）也要改，计划只写 ④ 与 finally | 已改 T3：明确三处（963-964/1063-1064/1423-1424）全改 player3，不同时设 player2 |
| 6 | 高 | T7 缺筛选口径文档同步，与 spec D8 不一致 | 已改 T7 Files/步骤：文档注明仅命中 detail 含字段的 reason |
| 7 | 高 | T4 tdh 按 player4 链回填会遮蔽曾单独调 player2 的 2 人部署；缺对照测试与备注 | 已改 T4：迁移测试补 tdh/ermj 对照，admin 备注/文档写明 tdh 2/4 共用需复核 |
| 8 | 高 | T4 config-cache 片段用 `isMahjongVariant` 未写值导入 | 已改 T4：明确 `import { isMahjongVariant } from '@fight-the-landlord/protocol'` |
| 9 | 高 | T7 variant/playerCount 复用 parseBoundedString 文案不符，数组/超长未定义 | 已改 T7：独立解析，统一 D8 文案；严格 `/^[234]$/` |
| 10 | 低 | doc-sync 进度写错（T4 应 198→212）；notes/ia 计数混淆 | 已修正各任务进度与六项计数表述 |
| 11 | 低 | 斗地主分人数 `gameLabelText` 3 人返回「斗地主」文案怪异 | 已改 T3 显式「2 人/3 人」 |
| 12 | 低 | T7 与 T3 重复添加斗地主分人数行 | 已改 T7：复用 T3，不重复添加/断言 |
| 13 | 低 | T1 conformance slice-07.3 固定手机号错密；register 未 trim phone | 已改 T1：键 trim 归一、查库保持原值；spec 登记边界（未知手机号不计次） |
| 14 | 低 | 迁移 helper 未覆盖三种 JSON 存储形态 | 已改 T3/T4：照 1799000000000 normalizeDbJson，测试覆盖三形态 |
| 15 | 低 | T6 漏 `docs/design.md` autoThrottle 文案 | 已加入 T6 Files/步骤 |
| 16 | 低 | T3 需写死 ddz risk 6 键 `sameSet` 判别断言 | 已改 T3 verify-admin-static 步骤 |
| 17 | 低 | T5 混淆麻将域 103 键与总键 222；slice-20 isRiskKey 自动纳入 risk.fund | 已改 T5 明确麻将域仍 103、总 222，slice-20 靠谓词自动纳入 |
| 18 | 低 | 探针每任务同步节奏不清 | 已加 Global Constraints：T3 SNAPSHOT 4、T4 SNAPSHOT 14、T5 5 页签+SNAPSHOT 10、T7 复核 |

结论：3 阻断与 6 高项均处置；修订后开工。

## 执行状态

- [x] Task 1 T1 登录/再认证失败限流（commit `08037c9`）
- [x] Task 2 T2 WS 消息限流 userId 聚合（commit `a2f91a1`）
- [x] Task 3 T3 斗地主 2/3 人阈值/详情/conformance 适配（commit `f19a8f3`）
- [x] Task 4 T4 麻将变体阈值（commit `28f8df8`）
- [x] Task 5 T5 C3 阈值配置化（commit `f3d38e3`）
- [x] Task 6 T6 PDK C3-only 自动限流（commit `83f31ee`）
- [x] Task 7 T7 风控队列/详情筛选展示（commit `4191473`）
- [x] 全量验证与代码审查（审查修复 commit 见交付报告）
- 已知边界：真栈 conformance / MySQL JSON_CONTAINS 嵌套语义与 CAST 绑定本机无 Docker 未跑，待权威轮；T1 账号退避存在最长 15 分钟锁定 DoS 残余（spec §6 已登记）。

## 代码审查记录

### 独立代码审查（2026-12-30，`24ac7ca..4191473`）

结论：**无 Critical**；1 项 Important、5 项 Minor，处置如下：

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| 1 | Important | 斗地主全局风控两键（`game.doudizhu.risk.winRateThreshold/minGames`）在后台备注/label/first-deploy 仍表述为生效键，迁移后实为回退键（player2/3 优先） | 已改 `admin/app.js` 两键作用/注意与 CONFIG_CONTROLS label 为「（回退）」，`docs/ops/first-deploy.md` 两行标明回退；`verify-admin-static` 新增备注含「回退键」断言 |
| 2 | Minor | doc-sync 缺 T4 变体阈值锚点断言 | 已补 §8 变体键/回退链/麻将域 103 键/222 断言（doc-sync 23 项） |
| 3 | Minor | `docs/design.md` 仍写「单连接 WS 业务消息」，`first-deploy` 真库验证措辞易误读 | 已改 design.md 为按 userId 跨连接聚合；first-deploy 改为待权威轮真栈验证 |
| 4 | Minor | T1 测试缺 reauth fail-open、warn 断言、未锁路径查库原值断言 | 已补（auth 34 项）；真实 Lua 语义由实现与测试模拟核对，真 Redis 行为由既有集成/部署覆盖 |
| 5 | Minor | 迁移测试缺空表 MAX(null) 与 null 值行用例 | 已补 1799900000002/3/4 边界用例（migration 120 项） |
| 6 | Minor | admin `riskModeSummary` 查变体标签未防原型键 | 已改 `Object.hasOwn` 查表 |
| 7 | 已知边界 | MySQL JSON_CONTAINS 嵌套/CAST 真库语义与 slice-20/33/37 实跑未验证；T1 退避锁定 DoS 残余 | 已登记 spec §6/§7 与交付报告，待权威轮真栈补验 |

