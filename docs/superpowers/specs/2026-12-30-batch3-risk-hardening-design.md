# 全玩法完备性第三批（跳过增长）：风控基础加固与阈值补齐（2026-12-30）

> 上游：`docs/superpowers/specs/2026-12-30-platform-completeness-closure-design.md`、
> `docs/superpowers/specs/2026-12-30-completeness-batch2-design.md`。
> 流程：`docs/dev-process.md`（需求 → spec → 对抗审查 → plan → 计划对抗审查 → TDD → 代码审查 → 全量验证）。
> 本批**不做增长体系**；只做风控基础加固、阈值配置化/分桶与后台可观测面补齐。

## 0. 方案对比与推荐

| 方案 | 内容 | 代价/风险 | 结论 |
|---|---|---|---|
| A（推荐）：按任务最小闭合，沿用现有 risk 命名与 f 分桶/回退范式 | 登录/再认证在 user-service 加账号维度失败计数与退避；WS 正常档改 userId 聚合；斗地主按 2/3 人、麻将按变体加阈值键；C3 阈值 10 键配置化；PDK C3-only 自动限流口径修正；后台队列/详情按变体/人数筛选展示 | 新增 28 个配置键，触发 protocol/config-service/admin/probe/static/doc-sync/slice-20 计数闸一次性同步；真栈 conformance 本机无 Docker | **采用**：全部缺口可工程闭合，默认值严格保持当前行为，配置面与既有 PDK/麻将范式同构 |
| B：把登录限流、C3 阈值全部塞进配置中心（新增 15+ 键） | 鉴权策略/资金阈值均可热改 | 鉴权限流涉及安全基线，运营误改可放大爆破面；配置键计数与后台页继续膨胀；任务未要求 | 不采用：鉴权阈值先固定代码常量，C3 阈值才需运营可调 |
| C：仅补配置键不做行为修正（不为 C3-only 自动限流、不做账号维度限流） | 减少改动 | 审计缺口仍在：PDK C3 命中 25 分不自动限流与胜率命中口径不一致；登录只有 IP 维度可被肉鸡轮换 IP 绕过 | 不采用：基础加固未闭合 |

## 1. 背景与问题

1. **玩家登录/再认证只有 IP 维度限流**：网关 `HttpRateLimitMiddleware` 的单 IP 120/60s 只能挡住单源爆破；密码失败没有按账号的失败计数/退避，被撞库时同一账号可被无限尝试（跨 IP / 分布式）。admin/agent 登录已有失败桶，玩家登录/reauth 没有。
2. **WS 普通消息限流按 socketId**：`ratelimit:ws:{socketId}` 20 条/5s，同一 userId 开多条连接可线性放大消息速率（只保留每 IP 连接数上限 5 条，仍可被多账号/多 IP 放大）。
3. **斗地主 2/3 人阈值共享**：`RISK_WIN_RATE_SQL` 把 3 人斗地主与二人斗地主（DDZ2）合并且扫描只有一个 `byGame.doudizhu` 聚合，2 人/3 人基准胜率差异大却用同一组 `game.doudizhu.risk.*` 阈值；后台详情也只合并显示。
4. **麻将阈值只有全局/人数两维**：7 个变体（xzdd/xlch/xzdd_hz/xlch_hz/tdh/sx/ermj）与 2/4 人混用 `game.mahjong.risk.*`/`playerN.*`，缺按变体阈值；扫描按 (variant, playerCount) 分桶后无法给各变体独立阈值。
5. **C3 资金异常阈值硬编码**：`fund-scan.ts` 的 `FUND_*` 常量（同设备 3 局/7d、对子 5 局/80%/1000 金币/24h≥10 局、高抽水 20 局/5000、26h/27h 窗）不可运营调整，调参需发版。
6. **PDK C3-only 自动限流口径缺陷**：`autoThrottleLine` 只识别 `check='winRate'` 的 PDK 命中；`game.paodekuai.risk.autoThrottleScore=25` 时 PDK 资金异常单命中（25 分）不自动限流，与 PDK 胜率命中同一评分线不一致。
7. **后台风控队列/详情不支持变体与人数筛选/展示**：队列只按 `gameType` 筛选，`reasons` 中的 `variant`/`playerCount` 无法检索；详情斗地主只显示合并桶，队列行也无模式摘要。

## 2. 范围

### 2.1 做

| 任务 | 内容 |
|---|---|
| T1 登录/再认证失败限流 | user-service `AuthService.login`/`reauth` 新增按账号维度失败计数与指数退避（成功后清零）；保留网关 IP 限流；正常玩家不受影响（Redis 故障 fail-open、独立账号键、成功清桶） |
| T2 WS 消息限流 userId 聚合 | room-service `message.router` 普通档键 `ratelimit:ws:{socketId}` → `ratelimit:ws:{userId}`（同一 userId 跨连接共享 20/5s）；保留风控限流档（3/1s `ratelimit:ws-risk:{userId}`）与每 IP 连接数上限（网关） |
| T3 斗地主 2/3 人阈值 | 新增 4 键 `game.doudizhu.risk.player2/player3.{winRateThreshold,minGames}`；`RISK_WIN_RATE_SQL` 带 `player_count`（3p=3、DDZ2=2）；扫描按人数桶判定，reasons 带 `playerCount`；后台配置页/详情分人数展示；**既有 conformance slice-20/33/37 的斗地主阈值注入同步改 player3（保留 player2 兜底）** |
| T4 麻将变体阈值 | 新增 14 键 `game.mahjong.risk.<variant>.{winRateThreshold,minGames}`（7 变体）；扫描按 (variant, playerCount) 桶使用对应阈值，回退链：variant 键（存在非法→代码默认）→ playerN 键（存在非法→代码默认）→ 全局麻将键 → 斗地主键 → 默认；后台配置页/probe/docs/doc-sync 同步 |
| T5 C3 阈值配置化 | 10 个 `risk.fund.*` 键替换 `fund-scan.ts` 硬编码阈值/窗口（默认值=当前常量，非法/缺失回落默认）；`FundScanCollector` 每轮现读配置；迁移种子、后台配置页、计数闸、slice-20 种子同步 |
| T6 PDK C3-only 自动限流 | `autoThrottleLine` 将 PDK 游戏域 reason（winRate 与 C3 四信号）统一纳入 PDK 评分线（`min(50, autoThrottleScore)`）；其他玩法/设备仍走账号级 50 分线；补正反测试，更新后台备注/文档 |
| T7 风控队列/详情按变体/人数 | `GET /api/admin/risk/reviews` 支持 `variant`（7 麻将变体）与 `playerCount`（2\|3\|4）筛选，`JSON_CONTAINS(reasons, ...)`；api-gateway 白名单与 user-service 白名单同步；后台队列筛选控件 + 行内模式摘要 + 详情命中模式/斗地主分人数；verify-admin-static 与 admin-config-tabs-probe 同步；**筛选口径文档同步**（`docs/ops/first-deploy.md` 或 `docs/games/mahjong.md` 注明仅命中 reasons detail 含该字段的元素，旧行/无字段 C3 不命中） |

### 2.2 不做

- 增长体系（签到/任务/排行/ELO/推送/公告/首充）：产品决策，单独立项。
- 支付渠道/营销活动、新外部服务。
- IP 历史留存（隐私决策未定）。
- 好友房开放设备上报 / 匹配谓词变更（需单独决策）。
- 鉴权限流阈值配置化（本轮固定安全常量，避免运营误配；后续需要时单独立项）。
- 风控指标增加 variant/playerCount 标签维度（影响 Prometheus 序列基数，另立项）。
- 真栈 conformance 新切片/真栈运行（本机无 Docker；仅同步 slice-20 种子与 tsc/纯函数单测，已知边界登记）。
- 旧 `risk_reviews.reasons` 缺 `variant`/`playerCount` 的历史行在筛选中的兼容映射（无原始信息可补；文档注明不命中）。

## 3. 决策表

| # | 决策 | 理由/边界 |
|---|---|---|
| D1 | **账号失败限流（T1）**：在 `AuthService.login/reauth` 内实现；Redis 键 `ratelimit:player-login-fail:{sha256(phone.trim())}` / `ratelimit:player-login-lock:{sha256(phone.trim())}` 与 `ratelimit:player-reauth-fail:{userId}` / `ratelimit:player-reauth-lock:{userId}`（不存明文手机号；登录/再认证独立桶）。策略常量：窗口 15 分钟（每次失败刷新 TTL）、阈值 5 次、基础退避 60s、指数 ×2、封顶 15 分钟（第 5 次失败起锁 60s，6→120s，7→240s，8→480s，9+→900s）。锁命中在查库/比对密码之前返回 `DomainError(RATE_LIMITED, '尝试次数过多，请稍后再试')`（10006/429）。仅密码比对失败（现有账号/再认证用户）计失败；`USER_NOT_FOUND`/`USER_BANNED` 不计；密码正确立即清零两键（在设备绑定/ticket 之前）。计数+设锁用单段 Lua 原子执行；锁读用 GET；任何 Redis 错误 `warn` 后 fail-open（不阻断登录/再认证）。网关 IP 维度（120/60s）与用户 HTTP 维度不改 | 账号维度挡跨 IP 撞库；独立键避免跨账号/跨接口投毒；成功清桶保证正常玩家不受累计历史影响；Redis 故障 fail-open 防止限流组件拖垮登录；固定常量不扩配置面。**残余**：攻击者持续错误尝试可使已知手机号在退避窗口内被拒（登录 DoS），以短窗口+封顶 15 分钟+成功清除压低影响；spec §6 登记 |
| D2 | **WS 限流（T2）**：普通档键改 `ratelimit:ws:{userId}`（同一 userId 所有连接共享 `WS_RATE_LIMIT` 20/5s）；风控档保持 `ratelimit:ws-risk:{userId}` × `THROTTLED_RATE_LIMIT` 3/1s；网关侧每 IP 并发 WS 连接上限 `WS_CONN_LIMIT`（5 条）不改；`isRateLimited` 与原子 Lua 不改 | 防多 socket 放大消息速率；user 身份来自 `socket.data.userId`（已先于限流校验）；限流档与普通档分键，互不污染；单连接行为与旧实现一致（同一 userId 单连接 20/5s） |
| D3 | **斗地主人数阈值键（T3）**：`CONFIG_KEYS` 末尾追加 4 键（顺序：player2.winRateThreshold、player2.minGames、player3.winRateThreshold、player3.minGames）；校验复用 `parseWinRateThreshold`/`parseMinGames`；user-service getter `riskDoudizhuPlayerWinRateThreshold(2\|3)` / `riskDoudizhuPlayerMinGames(2\|3)`：playerN 键存在→校验（非法→代码默认 0.8/100，**不回退**）；缺失→`riskWinRateThreshold()`/`riskMinGames()`（`game.doudizhu.risk.*` → legacy `risk.*` → 默认）。新迁移 `1799900000002-DoudizhuRiskPlayerCountConfig`（类名带 13 位时间戳）**先读取现有父键现值回填**（`game.doudizhu.risk.*` 存在则用其值，否则 legacy `risk.*`，否则代码默认；非法值回落代码默认），再 `INSERT IGNORE` 种子 player2/player3 四键（新库/默认库结果 = 0.8/100），down 删 4 键 | 与 PDK playerN 范式同构；迁移回填保证**已自定义全局斗地主阈值**的部署升级后行为不漂移（否则子键默认值会永久遮蔽旧配置）；缺失回退链仍供运维显式删除子键时使用；非法值不落到错误层 |
| D3b | **conformance 既有切片适配（T3）**：slice-20 ④ 的降阈/还原、finally 兜底改对 `game.doudizhu.risk.player3.*`（同时可设 player2 以覆盖 DDZ2 不影响断言）；slice-33 ⓪/还原集合补 `game.doudizhu.risk.player3.*`（其 mixed DDZ 证据为 3 人）；slice-37 ⓪ 护栏补 `game.doudizhu.risk.player3.*`（200/0.9）；slice-20 `RISK_SEED_VALUES` 补 28 键并更新「23 风控键」文案为最终 51（真实键集数由 `CONFIG_KEYS` 自动派生） | 迁移种满 player3 后，只 PUT 全局键不再影响扫描，不改切片会真栈必红（slice-37 还会因 20 局<minGames 侥幸假绿）；本机无 Docker，切片仅静态/tsc 校验，权威轮验证 |
| D4 | **斗地主扫描/详情分桶（T3）**：`RISK_WIN_RATE_SQL` 两段分别 `SELECT ..., 3 AS player_count, ...`（3 人表）与 `2 AS player_count`（DDZ2 表），其余 SQL 口径/过滤保持；扫描合并 `byGame.doudizhu` 为 `Array<{playerCount:2\|3,games,wins}>`，按桶读取阈值判定，未知 player_count 跳过并轮汇总 WARN；任一桶命中即 `ddzHit`（`hit1` 仍只算一次 25 分），reasons 每个命中桶一条且 detail 含 `gameType:'doudizhu', playerCount`，按 playerCount 升序。详情 `RISK_STATS_SQL` 加 `3 AS player_count`、`RISK_STATS_DDZ2_SQL` 加 `2 AS player_count`；`byGame.doudizhu` 增 `byPlayerCount: Record<'2'\|'3', {games,wins,winRate}>`（聚合 `games/wins/winRate` 为两桶之和，顶层合计不变）；admin 详情新增「斗地主分人数」行；配置页 ddz 风控页签加 4 键 | 2 人/3 人基准胜率差异大需独立阈值；指标 `risk_scan_hits_total{game_type=doudizhu}` 仍按玩法单值不膨胀；DDZ2 归 2 人桶 |
| D5 | **麻将变体阈值键（T4）**：`CONFIG_KEYS` 末尾追加 14 键，按 `MAHJONG_VARIANTS` 顺序（xzdd/xlch/xzdd_hz/xlch_hz/tdh/sx/ermj）每变体先 `winRateThreshold` 再 `minGames`；写入校验复用 winRate/minGames parser（错误文案带键名）。user-service getter `riskMahjongVariantWinRateThreshold(variant: string, playerCount: 2\|4)` / `riskMahjongVariantMinGames(...)`：**先用 `isMahjongVariant(variant)` / `Object.hasOwn` 防原型键**；合法变体且该键存在→校验（非法→代码默认 0.8/100，**不回退**）；否则（键缺失/未知变体串）→ `riskMahjongPlayerWinRateThreshold(playerCount)` / `riskMahjongPlayerMinGames(playerCount)`（playerN 存在非法→默认；缺失→全局麻将键；全局非法→默认；全局缺失→斗地主 new→legacy→默认）。扫描按 (variant, playerCount) 桶读取 variant getter 判定，阈值缓存 per bucket 每轮解析一次；reasons 保持含 variant/playerCount。迁移 `1799900000003-MahjongVariantRiskConfig` **按迁移时有效回退链回填**：4 人变体（xzdd/xlch/xzdd_hz/xlch_hz/sx）取 player4 链、ermj 取 player2 链、tdh（支持 2/4）取 player4 链（注释写明；若运营曾单独调过 player2 需升级后复核 tdh 键），无旧值/非法时用 0.8/100；`INSERT IGNORE` 14 键，down 删 14 键。admin `mahjongRisk` 页签追加 14 键 + CONFIG_NOTES/CONFIG_CONTROLS；probe SNAPSHOT、verify-admin-static、docs/games/mahjong.md（含麻将域 89→103 键）与 doc-sync 同步；同时修正 admin 旧备注「七变体合并样本」为按 (variant,playerCount) 分桶 | 变体间规则/基准差异显著；迁移回填避免遮蔽既有自定义人数/全局/斗地主阈值；回退链保证旧键继续生效且不猜错层；非法值回落代码默认而非回退其他层 |
| D6 | **C3 阈值配置化（T5）**：新增 10 键（`CONFIG_KEYS` 末尾追加，顺序如下）：`risk.fund.sameDeviceMinGames`(int 1..100000, 默认 3)、`risk.fund.window7dDays`(int 1..365, 默认 7)、`risk.fund.pairMinGames`(int 1..100000, 默认 5)、`risk.fund.pairWinRateThreshold`(number 0.5..1.0 两位小数, 默认 0.8)、`risk.fund.pairMinNetWin`(int 1..100000000, 默认 1000)、`risk.fund.pairFrequencyMinGames`(int 1..100000, 默认 10)、`risk.fund.scanWindowHours`(int 1..168, 默认 26)、`risk.fund.rakeMinGames`(int 1..100000, 默认 20)、`risk.fund.rakeMinAmount`(int 1..100000000, 默认 5000)、`risk.fund.opsWindowHours`(int 1..168, 默认 27)。**默认值单一来源**：新建无依赖模块 `packages/user-service/src/risk/fund-defaults.ts` 导出 `FUND_DEFAULTS`（10 个数值）与派生 ms 常量；`fund-scan.ts` 现有 `FUND_*` 导出常量由其派生（测试锚点保持），`ConfigCacheService` 导入 `FUND_DEFAULTS`（无环：fund-defaults 零 import）。`ConfigCacheService` 新增 10 个 getter（确切名：`riskFundSameDeviceMinGames`/`riskFundWindow7dDays`/`riskFundPairMinGames`/`riskFundPairWinRateThreshold`/`riskFundPairMinNetWin`/`riskFundPairFrequencyMinGames`/`riskFundScanWindowHours`/`riskFundRakeMinGames`/`riskFundRakeMinAmount`/`riskFundOpsWindowHours`），缺失/类型漂移/越界一律回落对应 `FUND_DEFAULTS`；getter 是唯一校验点，collector 信任其返回值。`FundScanCollector` 构造器增可选最小 reader 接口（10 个 getter；生产 `ScanService` 注入同一 `ConfigCacheService`；单测缺省走 `FUND_DEFAULTS` 保持既有断言），每次 `collect()` 现读 getter 并解析为 ms/小时/阈值，覆盖 `FundScanOptions` 未显式传入的项；SQL 参数、JS 复核、reasons 的 `windowHours`（由解析窗换算）全部改用解析值。迁移 `1799900000004-FundScanThresholdConfig` 种子 10 键默认值，down 删 10 键；admin 风险域新增页签 `fundScan`（name「资金异常检测」，置于 `mahjongRisk` 之后、`clientGate` 之前）；CONFIG_NOTES/CONTROLS（备注写明建议 `opsWindowHours ≥ scanWindowHours`，不做跨键校验）、verify-admin-static、admin-config-tabs-probe、doc-sync 与 slice-20 种子同步；`risk-scan.test.ts` 的 `makeScanConfig` 补齐 10 getter（默认=旧值，旧用例不破） | 运维无需发版调参；默认=当前行为保证上线零漂移；单一来源避免双份常量漂移/模块环；窗口用天/小时键更可读；`FundScanOptions` 仅测试注入窗口/cap，不改变生产语义 |
| D7 | **PDK C3-only 自动限流（T6）**：`autoThrottleLine(reasons, pdkAutoThrottleScore)` 的 PDK 命中判定改为：存在任一 `GAME_SCOPED_CHECKS` reason（winRate / sameDevice / pairWinRate / pairFrequency / highRake）且 `reasonGameType(reason)==='paodekuai'`；命中则线 = `min(50, pdkAutoThrottleScore)`，否则 50。其他玩法（doudizhu/mahjong）C3/胜率行与纯 devices 行仍走 50；mixed 行因含 PDK 游戏域 reason 沿用 PDK 线（与既有胜率命中口径一致）。首轮新建行仍只 INSERT open（⚙️20 不变），下一轮 open 才武装；throttled(auto) 续期/解除使用同一 `throttleLine`。既有负测（C3-only pdk 不武装）改为正测，并补 `autoThrottleScore=26/50` 不武装、`ddz/mahjong C3-only` 不武装、`devices-only` 不武装、`mixed` 武装用例；更新 admin autoThrottleScore 备注与 docs/games/paodekuai.md、docs/ops/first-deploy.md 文案 | 修复 PDK C3-only 25 分不自动限流的口径缺口，使 C3 信号与胜率信号在同一评分线；此决策**有意覆盖** `2026-10-28-pdk-trust-c3-fund-anomaly-design.md` D9「C3 单独 25 分不自动限流」的旧裁决，按本批需求口径更新 |
| D8 | **队列过滤（T7）**：`RiskReviewListFilter` 增 `variant?: string`、`playerCount?: number`；`REVIEWS_QUERY_KEYS` 与网关 `RISK_REVIEWS_QUERY_KEYS` 同步增 `variant`、`playerCount`（顺序：status, cursor, limit, gameType, variant, playerCount）。controller 校验：`variant` 必须恰为 7 麻将变体之一（长度≤16；错误文案 `variant 非法：必须是 xzdd\|xlch\|xzdd_hz\|xlch_hz\|tdh\|sx\|ermj`，非法 400）；`playerCount` 必须严格匹配 `/^[234]$/`（拒绝 `02`/`2.0`；错误文案 `playerCount 非法：必须是 2\|3\|4`，非法 400）。service 对 `variant` 追加 `JSON_CONTAINS(reasons, JSON_OBJECT('detail', JSON_OBJECT('variant', ?)))`，对 `playerCount` 追加 `JSON_CONTAINS(reasons, JSON_OBJECT('detail', JSON_OBJECT('playerCount', CAST(? AS UNSIGNED))))`（params 中 variant 为 string、playerCount 为 number；CAST 保证 JSON 数值类型，不依赖驱动绑定形态）；条件与 `gameType/status/cursor` 以 AND 组合，keyset 不变。**筛选口径显式限定**：只有 `reasons` 中某元素 `detail` 含对应字段才命中——`variant` 覆盖麻将 `winRate`（以及带 variant 的未来 reason），不含 variant 的麻将 C3 四信号（sameDevice/pairWinRate/pairFrequency/highRake）与无 playerCount 的 C3 reason 不命中；本批不扩 C3 SQL 数据面。MySQL JSON_CONTAINS 对数组目标+嵌套对象候选的递归部分包含语义与 CAST 数值绑定须由权威轮真栈验证（本机无 Docker 登记风险；fake DB 谓词测试不证明 MySQL 语义） | 不改 schema/不扩 C3 范围；JSON_CONTAINS 递归包含在 MySQL 8 语义成立但仓库此前只对扁平数组用过，登记真库验证；AND 组合支持「麻将+某变体+某人数」；网关严格白名单双层校验防查询走私 |
| D9 | **后台展示（T7）**：`admin/index.html` 风控筛选栏新增 `rk-variant`（全部 + 7 变体中文标签）与 `rk-player-count`（全部/2 人/3 人/4 人）；`riskState.filter` 增两字段，`riskQuery` 追加、查询/重置同步、400 升级提示条件覆盖 `variant/playerCount`。队列行保持 10 列，在「玩法」单元格内追加模式摘要（由 `row.reasons` 提取去重后的变体中文名与「N 人」，无则空，不新增列）；`renderRiskDetail` 增「命中模式」行 + 斗地主分人数字段（T3 的 `byGame.doudizhu.byPlayerCount`）；`verify-admin-static` 更新 222/206/187/90/206 计数、风险域 5 页签与键集、队列筛选/展示断言；`admin-config-tabs-probe` SNAPSHOT 补新键并更新 5 页签顺序 | 筛选与展示同口径；不改变响应行形状/列数避免外围解析漂移；文本一律 `textContent`/安全构造（零 innerHTML 纪律） |

## 4. 实现设计

### 4.1 T1 登录/再认证失败限流（user-service）

- 文件：`packages/user-service/src/auth/auth.service.ts`、`packages/user-service/test/auth.service.test.ts`。
- 导出常量（测试锚点）：
  ```ts
  export const AUTH_FAIL_WINDOW_MS = 15 * 60_000;
  export const AUTH_FAIL_THRESHOLD = 5;
  export const AUTH_LOCK_BASE_MS = 60_000;
  export const AUTH_LOCK_MAX_MS = 15 * 60_000;
  export const AUTH_RATE_LIMIT_MESSAGE = '尝试次数过多，请稍后再试';
  export function authLoginKey(phone: string): string; // ratelimit:player-login-fail:{sha256}
  export function authLoginLockKey(phone: string): string;
  export function authReauthKey(userId: string): string;
  export function authReauthLockKey(userId: string): string;
  export const RECORD_AUTH_FAILURE_LUA = `...`; // INCR fail -> PEXPIRE window -> count>=threshold: SET lock PX min(base*2^(count-threshold), max)
  ```
- 私有方法：
  - `assertNotRateLimited(lockKey, label)`：`try { const locked = await this.redis.get(lockKey); if (locked !== null) throw new DomainError(RATE_LIMITED, message); } catch (err) { if (err instanceof DomainError) throw err; warn(label); /* fail-open */ }`
  - `recordAuthFailure(failKey, lockKey, label)`：`try { await this.redis.eval(RECORD_AUTH_FAILURE_LUA, 2, failKey, lockKey, String(windowMs), String(threshold), String(baseMs), String(maxMs)); } catch { warn(label); }`
  - `clearAuthFailures(failKey, lockKey, label)`：`try { await this.redis.del(failKey, lockKey); } catch { warn(label); }`
  - Lua shape（PX 参数取整，避免浮点）：
    ```lua
    local count = redis.call('INCR', KEYS[1])
    redis.call('PEXPIRE', KEYS[1], ARGV[1])
    local threshold = tonumber(ARGV[2])
    if count >= threshold then
      local excess = count - threshold
      if excess > 4 then excess = 4 end
      local lockMs = math.floor(tonumber(ARGV[3]) * (2 ^ excess) + 0.5)
      local cap = tonumber(ARGV[4])
      if lockMs > cap then lockMs = cap end
      redis.call('SET', KEYS[2], '1', 'PX', lockMs)
    end
    return count
    ```
  - `login(dto)`: 键用 `phone.trim()` 归一（避免空白变体绕过），**查库仍用 `dto.phone` 原值**（保持历史注册形状兼容）；compute key；`await this.assertNotRateLimited(...)` BEFORE `findByPhone`；if no user -> USER_NOT_FOUND (no count)；banned -> USER_BANNED (no count)；wrong password -> `await this.recordAuthFailure(...)` then throw BAD_CREDENTIALS；correct password -> `await this.clearAuthFailures(...)` then device binding then issue。
  - `reauth(userId,password)`: assertNotRateLimited BEFORE findById；no user -> USER_NOT_FOUND；wrong -> record then BAD_CREDENTIALS；correct -> clear then ticket set.
- 测试夹具：**必须改造现有 `fakeRedis`**（当前仅 set/del/exists/eval 且 eval 恒返回 1）：补 `get`、支持 `set` 的 `PX/EX/NX` 与可注入时钟/到期、按 `RECORD_AUTH_FAILURE_LUA` 语义执行 INCR/PEXPIRE/锁 PX（其余脚本保持返回 1 以不破 register 手机锁释放计数）；新增测试验证第 6 次不查库（`findByPhone` 调用次数不增）、成功清两键、退避 TTL 值、失败/成功/Redis 故障三路径；不得只断言 mock 入参。
- Boundary: `DomainError` rethrown from assert catch; Redis errors only warn (use `this.logger.warn`). No raw phone in logs/keys. No change to gateway middleware or IP limits.

### 4.2 T2 WS 消息限流（room-service）

- 文件：`packages/room-service/src/gateway/message.router.ts`、`packages/room-service/test/message.router.test.ts`。
- 修改 `routeClientMessageInner`：
  `throttled ? \`ratelimit:ws-risk:${userId}\` : \`ratelimit:ws:${userId}\``
  注释/`isRateLimited` 文档同步：正常档「按 userId 跨连接聚合 20/5s」；风险档 3/1s；单 IP 连接上限在 gateway 不改。
- 测试：修改既有「旗无 ⇒ 键仍是 ratelimit:ws:sock-1」为 `ratelimit:ws:alice`；新增两 socket 同用户共享 20/5s（第 1 个发 20 条，第 2 个第 1 条 10006）、不同用户独立、风控档仍 3/1s 跨连接。检查 conformance slice-38/39 单连接行为不受影响（仅关注退避逻辑）。

### 4.3 T3 斗地主 2/3 人阈值与详情

- 协议：`packages/protocol/src/config.ts` `CONFIG_KEYS` 末尾追加 4 键（D3）；`GAME_RISK_WIN_RATE_KEYS`/`GAME_RISK_MIN_GAMES_KEYS` 纳入；`config.test.ts` 有序清单/`slice(-...)`/长度 194→198、解析校验用例；**同步 `mahjong/ermj-rules.test.ts`、`mahjong/profile.test.ts`、`mahjong/sx-protocol.test.ts` 中的 `toHaveLength(194)`→198 及文案**。
- config-service：`1799900000002-DoudizhuRiskPlayerCountConfig.ts`（读取父键现值回填 4 键；新库 0.8/100），`migration.test.ts` 引入与 up/down 用例（默认库、父键新键自定义、父键 legacy、非法回落）；SEED 副本（`helpers/config-probe.ts`、`platform-config.service.test.ts`）194→198；迁移时间戳/类名唯一。
- user-service config-cache：新增 `riskDoudizhuPlayerWinRateThreshold(playerCount: 2 | 3)`、`riskDoudizhuPlayerMinGames`；常量 key map；测试回退链（playerN 合法/非法不回退/缺失→game.doudizhu.risk→legacy→默认；两人数独立；快照 null 回落默认）。
- user-service scan：
  - `RISK_WIN_RATE_SQL` 改 `SELECT p.user_id, 3 AS player_count, COUNT(*) AS games, SUM(p.won) AS wins ...` 与 `SELECT p.user_id, 2 AS player_count, ...`（其余过滤/UNION 原样）。
  - 类型 `DdzWinStat { playerCount: 2|3; games; wins }`；`byGame.doudizhu?: DdzWinStat[]`。
  - 每轮读 `ddzMinGamesByCount`/`ddzWinRateByCount`（2/3）；合并行按 userId+playerCount 聚合；未知 player_count 跳过 + WARN；`ddzHits` 过滤+按 playerCount 升序；`ddzHit = ddzHits.length>0`；`hit1` 不变；`riskScanHitsTotal` 命中一次；reasons 每桶 `{check:'winRate', detail:{gameType:'doudizhu', playerCount, games, wins, winRate}}`；`applyScanResult` 不变。
  - `risk-scan.test.ts`：SPEC SQL 更新、FakeScanDb `winRows` 加 player_count（测试数据全部显式 3/2）、查询/原因期望更新（13 处 ddz reason 期望 + 原「二人斗地主并入桶」用例改写为 2/3 桶独立/分别阈值命中）；`makeScanConfig` 的 `riskDoudizhuPlayerMinGames/WinRateThreshold` 映射旧 over（`over.minGames ?? over.winRateThreshold ?? 默认`）并支持 per-count 覆盖；新增 2/3 人分别阈值命中、DDZ2 进 2 人桶、未知 player_count 跳过、非法/缺失回退。
- admin-risk detail：`RISK_STATS_SQL` 加 `3 AS player_count`、`RISK_STATS_DDZ2_SQL` 加 `2 AS player_count`；service 直接按两条查询分别置 `'3'`/`'2'` 桶（不依赖 fake 行字段）；`RiskUserDetail.stats.byGame.doudizhu` 增 `byPlayerCount: Record<'2'|'3',{games,wins,winRate}>`；聚合仍为两桶和；测试更新 SQL 誊写（risk-admin.test.ts 87-96/1679-1702）与整对象期望 + 新增分桶用例。
- admin UI：`CONFIG_IA` ddz risk 页签加 4 键；`CONFIG_NOTES`/`CONFIG_CONTROLS`；`renderRiskDetail` 加「斗地主分人数」行（可选链防御）；`verify-admin-static` 计数 198/182/163/66/182、ddz risk 键检查、`NUMBER_SUFFIX` 加 4 键、CONFIG_NOTES 新键条目正则；`admin-config-tabs-probe` SNAPSHOT 补 4 键（如需要）；`docs/games/mahjong.md` 198 键（同步 doc-sync 198）；`docs/ops/first-deploy.md` 键表同步；slice-20 种子加 4 键。
- conformance 既有切片适配（D3b）：`slice-20-risk-control.ts`（④ 降阈/还原/finally 改 player3 两键；注释与 seed 计数）、`slice-33-pdk-risk-gold.ts`（⓪ 与 remember/restore 集合加 player3 两键）、`slice-37-fund-anomaly.ts`（⓪ 配置键集合与 PUT 护栏改 player3 两键），仅静态/tsc 验证。

### 4.4 T4 麻将变体阈值

- 协议：`CONFIG_KEYS` 末尾追加 14 键（顺序按 `MAHJONG_VARIANTS`，每变体 win 后 min）；纳入 `GAME_RISK_*_KEYS`；`config.test.ts` 长度 198→212、有序尾部断言、14 键 parse 用例（含错误文案带键名）；同步 `ermj-rules/profile/sx-protocol.test.ts` 的 `toHaveLength(198)`→212。
- config-service：`1799900000003-MahjongVariantRiskConfig.ts` 按迁移时有效回退链回填 14 键（见 D5；4 人变体取 player4 链、ermj 取 player2 链、tdh 取 player4 链；无值/非法 → 0.8/100），down 删 14；新增 `migration-support/risk-thresholds.ts`（纯函数解析父键值与回退链，避免在 migrations 目录导出非迁移函数触发 TypeORM 发现判据）；迁移测试覆盖默认库/自定义父键/非法回落；SEED 副本 198→212。
- user-service config-cache：常量 `MAHJONG_VARIANT_WIN_RATE_KEYS`/`MIN_GAMES_KEYS`（使用协议 `MAHJONG_VARIANTS` 或本地映射，**先 `isMahjongVariant`/`Object.hasOwn` 防原型键**）；新增两 getter：
  ```ts
  riskMahjongVariantWinRateThreshold(variant: string, playerCount: 2 | 4): number {
    if (isMahjongVariant(variant)) {
      const key = MAHJONG_VARIANT_WIN_RATE_KEYS[variant];
      if (key !== undefined && this.hasSnapshotKey(key)) {
        return this.normalizeWinRate(this.snapshot![key]?.value);
      }
    }
    return this.riskMahjongPlayerWinRateThreshold(playerCount);
  }
  ```
  min 同理。测试：variant 键优先；variant 非法→0.8/100（不回退 playerN/全局）；variant 缺失→playerN；playerN 缺失→全局；全局缺失→斗地主→legacy→默认；未知 variant（含 `toString`/`__proto__`）→playerN；快照 null→默认。
- user-service scan：每轮使用 per (variant, playerCount) 阈值缓存 Map；过滤判定 `stat.games > min && stat.wins/stat.games > win`；getter 调用不改变既有 `MahjongWinStat` 分桶与 reasons（variant/playerCount 已存在）；`makeScanConfig` 补两 getter（默认映射到旧 mahjong player/global over）；新增变体阈值命中测试（如 xzdd 4p 阈值 0.9 不命中而 xlch 4p 用 0.5 阈值命中；ermj 2p 用 ermj 键等）、无效变体回落测试。
- admin：`mahjongRisk` 页签 keys 追加 14 键；CONFIG_NOTES 14 条（含回退链与默认）+ 修正旧麻将备注「七变体合并样本」；CONFIG_CONTROLS 14 条（win step 0.01，min number）；verify-admin-static 计数 212/196/177/80/196 与页签键集更新、`NUMBER_SUFFIX` 加 14 键、CONFIG_NOTES 新键条目正则；probe SNAPSHOT 补 14 键；`docs/games/mahjong.md` §8 212 键、麻将域 103 键并写明 7 变体阈值回退链；`doc-sync.test.ts` 两处 194→212 并增加变体阈值锚点断言；slice-20 种子加 14 键。

### 4.5 T5 C3 阈值配置化

- 协议：`CONFIG_KEYS` 末尾追加 10 键（D6）；`parseConfigValue` 分派；`risk.fund.pairWinRateThreshold` 走 `parseWinRateThreshold(value, key)`；其余 int 键用统一 helper（按 key 取 [min,max]），错误文案含键名；`config.test.ts` 长度 212→222、有序尾部断言、10 键合法/越界/非整/小数/错误键名用例；同步 `ermj-rules/profile/sx-protocol.test.ts` 的 `toHaveLength(212)`→222。
- config-service：`1799900000004-FundScanThresholdConfig.ts` 种子 10 键默认值（同 D6），down 删 10；迁移测试；SEED 副本 212→222。
- user-service 默认值单一来源：新建 `packages/user-service/src/risk/fund-defaults.ts`（零 import）导出 `FUND_DEFAULTS`（10 数值）及派生 ms；`fund-scan.ts` 的 `FUND_*` 常量由它派生；`config-cache.service.ts` 导入 `FUND_DEFAULTS` 用同一默认值（无环）。
- user-service config-cache：新增 D6 列出的 10 个 getter，按 D6 范围校验，缺失/非法回落默认；测试覆盖 10 键默认/合法/非法/缺失/null 快照。
- user-service fund-scan：`FundScanCollector` 构造器 `(dataSource, config?: FundThresholdReader)`；`FundThresholdReader` 接口最小化（10 个 getter，与 ConfigCacheService 结构兼容）；缺省使用 `FUND_DEFAULTS`（单测旧用例不破）。`collect(now, opts)` 解析：
  - `window7dMs = opts.window7dMs ?? cfg.window7dDays * DAY_MS`
  - `scanWindow24hMs = opts.scanWindow24hMs ?? cfg.scanWindowHours * HOUR_MS`
  - `opsWindowMs = opts.opsWindowMs ?? cfg.opsWindowHours * HOUR_MS`
  - `sameDeviceMinGames/pairMinGames/pairWinRate/pairMinNetWin/pairFreqMinGames/rakeMinGames/rakeMinAmount` from cfg（无 opts 覆盖；保留 opts 仅窗口/cap）。
  - 所有 SQL 参数、HAVING 复核、JS 阈值与 reason `windowHours` 改用解析值；`windowHours7d = Math.round(window7dMs/HOUR_MS)`、`windowHours24h = Math.round(scanWindow24hMs/HOUR_MS)`。
- user-service scan：`new FundScanCollector(dataSource, configCache)`；`makeScanConfig` 补 10 getter（默认值）；新增风险扫描配置生效测试（如自定义 pairWinRateThreshold / window 参数断言）或由 fund-scan 单测覆盖，scan 至少断言 getter 被调用且默认参数不变。
- 后台：`CONFIG_IA` 风险域新增 `fundScan` 页签（name 资金异常检测，置于 mahjongRisk 后 clientGate 前，keys 10 个按 D6 顺序）；CONFIG_NOTES 10 条（作用/取值/生效/注意，说明默认=旧行为与非法回落；提醒 `opsWindowHours ≥ scanWindowHours`）；CONFIG_CONTROLS 10 条（数字键；suffix: 天/小时/金币/空）；verify-admin-static 计数 222/206/187/90/206、新增页签顺序/键集断言、number suffix 表加 10 项、CONFIG_NOTES 新键条目正则；`admin-config-tabs-probe` SNAPSHOT 补 10 键并更新 5 页签断言；slice-20 种子加 10 键；docs 键数 222（mahjong.md + doc-sync）、docs/ops/first-deploy.md 键表同步。
- 测试：`fund-scan.test.ts` 现有默认断言保持（缺省构造器/默认配置）；新增注入配置 fake：各阈值/窗口作用于 SQL params、JS 命中边界与 reason windowHours；非法 getter 返回值由 config-cache 单测覆盖；`config-cache.test.ts` 10 个 getter 默认/合法/非法/缺失/null 快照测试。

### 4.6 T6 PDK C3-only 自动限流

- 文件：`packages/user-service/src/risk/reviews.service.ts`、`packages/user-service/test/risk-scan.test.ts`、`admin/app.js`（autoThrottleScore 备注）、`docs/games/paodekuai.md`、`docs/ops/first-deploy.md`。
- 修改 `autoThrottleLine` 为 D7 谓词；注释说明 C3 四信号与 winRate 同为 PDK 游戏域命中；补充解释旧 spec D9 已被本批覆盖。
- 测试（ReviewsService）：
  - 正：`pdkScore=25` + C3-only PDK reason（如 `pairWinRate`/`sameDevice`/`pairFrequency`/`highRake` 任一）且已有 open 25 分行 ⇒ 武装 throttled + set 旗 + auto_throttle 审计；`throttled(auto)` 续旗。
  - 负：`pdkScore=26/49/50` 时 C3-only PDK 不武装；`autoThrottleScore=25` 时 DDZ-only C3 / 麻将-only C3 / devices-only 25 分不武装；mixed（PDK C3 + DDZ）按 PDK 线武装（记录口径）。
  - 既有 `autoThrottleScore=25 + C3-only pdk（25 分）⇒ 不武装` 改为正测（或替换）；scan 集成用例确认首轮不武装、次轮武装（与原胜率行为一致）。
- 文档/备注：admin autoThrottleScore 备注把「PDK 胜率命中」改为「PDK 游戏域命中（胜率或 C3 四信号）」；docs 同步。

### 4.7 T7 队列/详情按变体与人数

- user-service controller/service + tests：
  - `REVIEWS_QUERY_KEYS` 加 `variant`、`playerCount`；解析校验（`isMahjongVariant` / `/^[234]$/`）与中文 400 文案（见 D8）；`RiskReviewListFilter` 扩字段。
  - `listReviews` 追加 JSON_CONTAINS 条件（D8，含 CAST 数值）；`REVIEWS_SELECT_BASE` 不改；`RiskReviewItem` 形状不变（reasons 原样返回）。
  - `risk-admin.test.ts`：`REVIEW_PREDICATES` 加两个 JSON 条件谓词（精确匹配带 CAST/不带 CAST 的条件文本；解析 row.reasons 数组/字符串，匹配 detail.variant / Number(detail.playerCount)）；新增 GET reviews?variant / playerCount / 组合筛选 / 非法值（`02`/未知变体/数组）400 / 旧行与无该字段 C3 行不命中用例；断言 SQL 与 params 顺序（variant string、playerCount number）。
- api-gateway：`RISK_REVIEWS_QUERY_KEYS` 加两键；`gateway.controller.test.ts` 更新白名单/顺序/编码测试（含 variant/playerCount 组合）；未知键仍 400。
- admin UI/static：
  - index.html 筛选栏新增两个 select；app.js `riskState.filter` 默认增 `variant:'', playerCount:''`；`riskQuery`/search/reset/400 提示更新；`riskModeSummary`/`riskModeLabel` 从 reasons 提取变体中文与人数（用 `MAHJONG_VARIANT_LABELS`/`gameLabelText` 或等价映射），队列玩法单元格渲染摘要（仍 10 列），`renderRiskDetail` 增「命中模式」行（`row.reasons`）与斗地主分人数行；`toggleRiskDetail` colSpan 保持 10。
  - verify-admin-static：更新计数/页签/键集；新增断言 `riskQuery` 含 variant/playerCount、`rk-variant`/`rk-player-count` 在 html、reset/search 读取新控件、`buildRiskRow`/`renderRiskDetail` 含模式展示、loadRiskQueue 400 提示条件覆盖新过滤、风险表头仍 10 列；保留原有 `filter.gameType`/`请先升级 user-service`/`byPlayerCount` 等判别性断言（不要改成宽泛 includes 而假绿）。
  - `admin-config-tabs-probe.mjs`：SNAPSHOT 补 28 新键（按 T3/T4/T5 键面）；更新风险域页签顺序断言为 5 页签；必要时点击 `麻将风控检测`/`资金异常检测` 页签渲染新键断言。
- 文档/探针：同步 `docs/ops/first-deploy.md` 相关风控键/自动限流说明（若表内列出），`docs/games/paodekuai.md` autoThrottle 语义；conformance slice-20 种子 28 键；不运行真栈。

## 5. 测试判据

- T1：auth.service.test 覆盖：**改造 fakeRedis（get/set PX/EX/NX/del/脚本语义+可控时钟）** 后验证 5 次错密后第 6 次（含正确密码）返回 10006/429 且 `findByPhone` 调用次数不增（不查库）；第 4 次后正确密码成功并清零（再次累计需满 5 次）；不同手机号/登录 vs reauth 互不影响；退避时长按 5/6/7/8/9+ 次递增并封顶 15 分钟（用可控假时钟 TTL 与脚本参数断言）；仅密码错误计次（不存在/封禁/设备不匹配不计）；Redis get/eval/del 抛错 fail-open 且 warn；reauth 同样正反与清零；手机号哈希键不含明文、键用 trim 归一而查库保持原值。既有 auth 测试全绿。
- T2：message.router.test 覆盖：普通档键 `ratelimit:ws:{userId}`；两 socket 同 userId 合计 20/5s 超限、不同 userId 独立；风控档仍 `ratelimit:ws-risk:{userId}` 3/1s；共享桶生效后既有单连接 21 条 10006 仍绿；网关 WS 连接上限测试不改且绿。
- T3：protocol config 键数 198（本任务后）/解析 + 三处 mahjong 测试长度 198；config-service 迁移回填（默认/新键/legacy/非法）+ up/down + SEED 198；user-service config getter 回退链测试；risk-scan SQL 全文/2-3 人分桶阈值/DDZ2=2 人/未知跳过/原因含 playerCount/原合并桶用例改写/makeScanConfig 回退兼容；risk-admin detail SQL/分桶整对象；admin static/probe 198 计数与 ddz risk 键集/notes/suffix；doc-sync 198；slice-20/33/37 静态适配（tsc 通过）。
- T4：protocol 键数 212/14 键解析 + 三处 mahjong 测试长度 212；迁移回填（4 人/ermj/tdh/默认/非法）+ up/down + SEED 212；config getter 回退链（variant→playerN→全局→ddz→默认，非法不回退，原型键安全）；scan 各变体阈值独立命中/回落 + makeScanConfig 映射；admin 212/196/177/80/196 与 mahjongRisk 键集/probe/notes/suffix；docs 212 + 麻将域 103 + doc-sync 锚点。
- T5：protocol 键数 222/10 键解析（边界+错误键名）+ 三处 mahjong 测试长度 222；迁移 up/down + SEED 222；`fund-defaults.ts` 单源（`FUND_*` 与 config getter 默认一致）；config getter 10 键默认/合法/非法/缺失；fund-scan 默认行为不变 + 配置覆盖窗口/阈值/命中边界与 SQL params；risk-scan makeScanConfig 10 getter + getter 被调用；admin 222/206/187/90/206、fundScan 页签/suffix/notes；probe 5 页签与键；slice-20 种子 51 键；docs 222 + doc-sync。
- T6：risk-scan ReviewsService 正反用例（D7）全绿：C3-only PDK 在 pdkScore=25 时武装；pdkScore=26/49/50 不武装；DDZ/麻将 C3-only、devices-only 25 分不武装；mixed 武装；首轮不武装/次轮武装；既有 PDK 胜率阈值线、autoThrottle=false、冻结等用例不回归；admin 备注/docs 文案断言（如有）。
- T7：risk-admin HTTP 用例（variant/playerCount/组合/非法 400（含 `02`/非法变体/数组）/参数类型与顺序/旧行与无字段 C3 行不命中）；api-gateway 白名单顺序/编码/未知键 400；verify-admin-static 新断言（保留原判别力）；admin-config-tabs-probe 全绿。
- 全量：protocol、config-service、user-service、room-service、api-gateway、shared doc-sync 定向/全量；`node scripts/verify-admin-static.mjs`、`node scripts/admin-config-tabs-probe.mjs`、`node scripts/verify-monitoring.mjs`（若相关）；`npm -C tools/conformance run lint`（及 build）；lint 各改动包。

## 6. 错误处理与边界

- T1：Redis 不可用 ⇒ 只 warn，不阻断登录/再认证（与限流中间件 fail-closed 形成刻意分层：业务账号退避是附加防线，主 IP 限流仍在网关 fail-closed）。锁命中不查库不比对密码；`USER_NOT_FOUND`/`USER_BANNED` 语义不变。手机号哈希避免 PII 落 Redis。
- T2：限流键按 userId，`socket.data.userId` 缺失先返回 UNAUTHENTICATED，不会落到 anonymous 桶；Redis EVAL 失败仍按既有路径抛/由外层处理（不变）。
- T3/T4：未知 `player_count` 行跳过并 WARN（不计入任何桶），已有麻将/PDK 同口径；配置键存在但非法一律回落代码默认（0.8/100）不落到下一层；新键缺失逐层回退，旧部署未写种子时行为=当前。
- T5：`FundScanOptions` 测试覆盖仍仅用于单测窗口/cap；生产配置非法/缺失回落默认；窗口键与旧常量默认值严格相等（7d=7 天、26h、27h）。`packages/user-service` 内不引入循环依赖（fund-scan 只依赖最小 reader 接口，不 import config-cache 运行期值）。
- T6：首轮新建行不武装（⚙️20）；只有 open/throttled 分支使用 `throttleLine`；`dismissed` 同分不复活；`riskAutoThrottle=false` 只阻止新武装不阻止续旗（既有语义不变）。
- T7：JSON_CONTAINS 不命中 NULL/旧行（不报错）；非法 query 参数 400 且零查库；网关未知键 400 且不转发；控制台/详情文本均走安全 DOM API；筛选语义按 D8 限定并在 CONFIG_NOTES/文档注明 C3 无字段不命中。
- 契约/计数闸：每任务同步 protocol CONFIG_KEYS 有序清单 + `config.test.ts`/`ermj-rules.test.ts`/`profile.test.ts`/`sx-protocol.test.ts` 计数、config-service SEED 副本、admin IA/NOTES/CONTROLS（含 NUMBER_SUFFIX 与新增键备注条目正则）、verify-admin-static 计数、admin-config-tabs-probe SNAPSHOT、docs mahjong 键数与 doc-sync、docs/ops/first-deploy.md 表、slice-20 RISK_SEED_VALUES；全部新键在最终为 222（active 206、simple 187、number 90、notes 206）。

## 7. 风险

- 新增 28 个键跨 7+ 处计数闸，遗漏即红；需逐任务同步并跑 verify-admin-static/probe/config-service 测试。
- `RISK_WIN_RATE_SQL`/`RISK_STATS_SQL` 被测试全文钉死，且 risk-scan 大量行夹具缺 `player_count` ⇒ 需系统性更新 fixture 与 expected reasons（避免假绿：新增分桶独立断言）。
- 迁移回填若父键读取/JSON 解析有误会把错误值种进子键：新增纯函数 helper 并用四类迁移测试钉住；`tdh` 变体键取 player4 链，曾单独调 player2 的部署升级后需复核。
- `FundScanCollector` 改配置读取易引入默认值漂移：默认值单一来源 `fund-defaults.ts`，测试断言默认参数不变与配置覆盖两条路径；跨键窗口误配（opsWindow < scanWindow）只在备注提示，不做运行时校验。
- T1 账号锁定 DoS 残余（攻击者可锁已知手机号）：短窗口/封顶/成功清桶/独立键；如需更强（验证码/延迟）另立项。conformance 中固定未知手机号错密不会计次（仅现有账号密码错误计数），若未来切片对同一已注册账号重复错密需注意 15 分钟窗口内累计 5 次锁。
- T4 `tdh` 变体键由 2/4 人共用，迁移按 player4 链回填；曾单独调过 player2 的部署升级后需在后台复核 tdh 变体键（admin 备注/文档注明）。
- T7 MySQL `JSON_CONTAINS` 嵌套对象部分包含与 `CAST(? AS UNSIGNED)` 在仓库内属首次使用（此前仅扁平 `burn` 数组），fake DB 单测不证明真库语义；另 `variant/playerCount` 筛选只覆盖 detail 含该字段的 reason（麻将/其他玩法 winRate、C3 对子），无字段的 C3 reason 不命中；真库验证与 C3 数据面扩展登记后续/权威轮。
- 本机无 Docker：真栈 conformance 不跑；slice-20/33/37 适配与种子更新后仅 `tsc`/静态检查验证，真栈结果记入已知边界。

## 8. 涉及文件

- 协议/配置：`packages/protocol/src/config.ts`、`config.test.ts`、`src/mahjong/ermj-rules.test.ts`、`src/mahjong/profile.test.ts`、`src/mahjong/sx-protocol.test.ts`
- config-service：`src/migrations/1799900000002-DoudizhuRiskPlayerCountConfig.ts`、`1799900000003-MahjongVariantRiskConfig.ts`、`1799900000004-FundScanThresholdConfig.ts`、`src/migration-support/risk-thresholds.ts`、`test/migration.test.ts`、`test/helpers/config-probe.ts`、`test/platform-config.service.test.ts`
- user-service：`src/auth/auth.service.ts`、`src/config/config-cache.service.ts`、`src/risk/fund-defaults.ts`、`src/risk/scan.service.ts`、`src/risk/fund-scan.ts`、`src/risk/reviews.service.ts`、`src/risk/admin-risk.service.ts`、`src/risk/admin-risk.controller.ts`、对应测试 `test/auth.service.test.ts`、`test/config-cache.test.ts`、`test/risk-scan.test.ts`、`test/fund-scan.test.ts`、`test/risk-admin.test.ts`
- room-service：`src/gateway/message.router.ts`、`test/message.router.test.ts`
- api-gateway：`src/gateway/gateway.controller.ts`、`test/gateway.controller.test.ts`
- admin/探针：`admin/app.js`、`admin/index.html`、`scripts/verify-admin-static.mjs`、`scripts/admin-config-tabs-probe.mjs`
- 文档/联调：`docs/games/mahjong.md`、`docs/games/paodekuai.md`、`docs/ops/first-deploy.md`、`docs/design.md`（autoThrottle 语义）、`packages/shared/src/mahjong/doc-sync.test.ts`、`tools/conformance/src/slices/slice-20-risk-control.ts`、`slice-33-pdk-risk-gold.ts`、`slice-37-fund-anomaly.ts`

## 9. 审查记录

### 设计对抗审查（2026-12-30，独立 reviewer）

分级发现与处置：

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| 1 | 阻断 | T3 子键种子后既有 conformance slice-20/33/37 只 PUT 全局 ddz 阈值会失效（slice-37 还会假绿） | 已加 D3b 与 §4.3/§8：三切片改 player3 键并纳入还原/兜底，本批静态/tsc 验证 |
| 2 | 阻断 | T3/T4 迁移静态种子 0.8/100 会遮蔽既有自定义父级阈值，与回退链矛盾 | 已改 D3/D5/§4.3/§4.4：迁移先读父键现值回填（缺省/非法才 0.8/100）；新增 migration-support 纯函数与四类迁移测试 |
| 3 | 高 | 协议测试多处 `toHaveLength(194)` 遗漏（ermj-rules/profile/sx-protocol） | 已列 §4.3/§4.4/§4.5/§5/§8 逐任务 198/212/222 同步 |
| 4 | 高 | T7 MySQL `JSON_CONTAINS` 嵌套语义/数值绑定未验证，且 variant/playerCount 筛不到无字段 C3 reason | 已改 D8：`CAST(? AS UNSIGNED)`、显式限定筛选口径、登记真库验证与 C3 数据面限制 |
| 5 | 高 | T5 默认值单一来源未定，存在双份常量/环风险；getter 名与 makeScanConfig 未列 | 已改 D6/§4.5：新增 `fund-defaults.ts` 单源、列出 10 getter 名、makeScanConfig 补齐 |
| 6 | 高 | T1 现有 fakeRedis 缺 get/eval 恒 1 ⇒ 新代码走 fail-open 假绿；Lua PX 取整与 kind 未定义 | 已改 §4.1：夹具改造要求、Lua `math.floor`、去掉未用 kind、登录 trim 规范化、测试判据补不查库/清桶/TTL |
| 7 | 高 | T3/T4 扫描夹具、合并桶用例、makeScanConfig 映射、admin SQL 誊写需系统性改写 | 已改 §4.3/§4.4/§5：显式列出改写范围与 per-count/变体映射 |
| 8 | 低 | verify-admin-static NUMBER_SUFFIX 漏 T3/T4，NOTES 仅校总数 | 已改 §4.3/§4.4/§4.5/§5：28 键 suffix 与 NOTES 条目正则 |
| 9 | 低 | 静态队列断言需保留判别力 | 已加 §4.7 保留原断言要求 |
| 10 | 低 | 变体 map 原型键风险 | 已改 D5/§4.4：`isMahjongVariant` + `Object.hasOwn` 并测 `__proto__/toString` |
| 11 | 低 | 旧备注/文档文案与键数漂移（麻将 89→103、first-deploy 表） | 已列 §4.4/§4.5/§8 同步 |
| 12 | 低 | T5 跨键窗口约束、slice-20「23 键」注释、SEED 文案 | 已改 D6/§4.5/§5：备注提示不校验、注释与文案同步 |
| 13 | 低 | T7 `playerCount` 校验接受 `02`；风险模式摘要需容错字符串 reasons | 已改 D8（`/^[234]$/` 严格校验）与 §4.7（解析数组/字符串容错） |
| 14 | 低 | T1 手机号 trim 与查询不一致 | 已改 §4.1/§5：键用 trim 归一、查库保持原值（兼容历史注册形状） |

结论：阻断项与非低项全部处置，修订后进入实现计划。
