# 第十一批（非增长）：残余原子性收口 + 结算残差告警设计（2027-01-01）

> 批次：第十一批（非增长），三片独立收口：S1 广告救助领取凭证复用续期条件 Lua（currency-service）；S2 登录/注册签发会话对原子化 Lua（user-service）；S3 结算残差异常 Prometheus 告警规则与监控同步（ops/monitoring + docs + 必要机械闸）。
> 基线 `dev` = `dca9d8e`（第十批「rotate 原子化 / 广告凭证 Lua / 注册端闸冷启 fail-closed」已完成；工作区干净；领先 `origin/dev`，未推送/未部署）。
> 流程：`docs/dev-process.md`（需求 → spec → 设计对抗审查 → 修订 → plan → 计划对抗审查 → TDD → 代码审查 → 全量验证 → 交付报告）。
> 本批**不做**：新配置键、协议字段/错误码、DB 迁移、新 Redis 键/pub-sub 频道、成长类功能、admin/客户端/conformance **被测实现**改动（S3 仅同步 conformance 中被规则总数/名单固化的机械断言）；不改登录签发版本语义（不加版本前置拒绝）、不改广告/救助/钱包/结算业务规则、指标定义、阈值、落序。

## 0. 背景与现状核对（以仓库实际代码为准）

### S1 广告救助领取凭证「复用续期」残余（L7，N131 第十批注记）

1. `packages/currency-service/src/ads/claim.service.ts#findOrCreate` 复用分支：
   `observed = GET idx` → `readRecord(observed)` 为合法 `issued` ⇒ 执行
   `redis.multi().expire(recKey(observed), 900).expire(idxKey(userId), 900).exec()`（无 WATCH，MULTI 原子但**无条件**）→ 返回 `{nonce: observed, date: rec.date, reused: true}`。
2. 并发 `markDone`（第十批起为 `MARK_CLAIM_DONE_LUA`：把记录写为 `done EX 172800` 并 `DEL` 索引）若落在 `readRecord` 之后、该 `MULTI` 之前，续期会把 **done 记录 TTL 从 172800 缩短回 900**（索引已删，`EXPIRE idx` 得 0）；金钱面由 `actionId` 幂等兜底，但这是第十批明确登记、尚未关闭的残余 L7（见 `deviation-ledger.md` N131 第十批注记、`2026-10-11-ads-relief-design.md`/`-spec.md` 注记、第十批 spec §5 S2）。
3. 既有语义（必须保持）：键名 `relief:claim:{nonce}` / `relief:claim:u:{userId}`、记录 JSON 形状/字段顺序（`userId,date,state,result?`）、TTL 900 / 172800；`conditionalDelIdx`/`markDone` 已 Lua 化不改；`findOrCreate` 恢复/重试（至多 2 轮）/NX 补偿/返回形态不变；`date` 首次签发固定、复用不重锚；故障统一 `ClaimTransientError`（外层 GET 503 / 回调 5xx）。

### S2 登录/注册签发会话对残余（第十批 spec §5 S1 保留）

1. `packages/user-service/src/auth/token.service.ts#issuePairAtVersion` 当前用
   `Promise.all([SET session:{accessJti} EX 7200, SET session:{refreshJti} EX 604800, SADD session:user:{userId} accessJti refreshJti, EXPIRE session:user:{userId} 604800])` 四条非原子写入。
2. `Promise.all` 部分失败可能留下半写入/未入索引的孤儿会话键（TTL 2h/7d）：例如 `SET` 成功但 `SADD`/`EXPIRE` 失败 ⇒ 两张活跃会话键未入索引（族撤销/`revokeAll` 索引面不可见；`revokeAll` 版本递增仍能让旧版本令牌在网关失效，但未入索引的会话键本身残留至 TTL）。第十批 spec §5 明确保留为「登录签发非原子」残余，本批关闭。
3. 既有语义（必须保持）：`ver`/`mcp`/`sid` 载荷、legacy 值 `'1'`、TTL 2h/7d、索引 7d、键名；登录后签发前 `revokeAll` 递增仍按快照版本签发旧版本死令牌（由网关版本拒绝）——**不新增版本前置校验/拒绝**；`issuePair`/`currentVersion`/`rotate`/`revoke`/`revokeAll`/`revokeFamily`/`sessionState`/`isActive` 与 `AuthService` 行为不变；Redis/脚本/响应异常 ⇒ `DomainError(UPSTREAM_UNAVAILABLE)`（503/10007）。

### S3 结算残差 Prometheus 告警缺口

1. `packages/room-service/src/metrics/room.metrics.ts` 定义 `currency_settle_residue_total`（Counter，标签 `game_type`；正常路径每局 inc 0，作为回归哨兵；2026-10-26 零头改分给赢家后正常路径应恒 0；防御路径「无赢家 / Σraw≤0」时 `residue=P` 仍销毁）。
2. 告警规则唯一真源 `deploy/monitoring/prometheus/rules/ftl-alerts.yml` 当前 **44 条 = 41 类**（3 类按 severity 拆名），**没有** residue 告警；`2026-10-26-settle-remainder-to-winners-design.md` §7 已登记「现有告警规则无 residue」；`deviation-ledger.md`（「结算零头分给赢家片」登记段）另写明「监控告警未加：残差非 0 目前是面板 + ERROR 日志哨兵，无 Prometheus 规则；若要求可报警，另立片加规则并同步 slice-16/18 规则计数」。
3. 机械闸/固化引用：`scripts/verify-monitoring.mjs`（`EXPECTED_ALERTS`/`ALERT_PREDICATES`/`GLOBAL_ALERTS`/头注计数/结构断言）、`tools/conformance/src/slices/slice-16-monitoring.ts`（规则名集合 + promtool rules found 计数）、`slice-18-gold-room.ts` 与 `slice-24-ads-relief.ts`（`/api/v1/rules` 恰 44 条断言与注释）；`docs/ops/first-deploy.md` 监控告警清单；台账结算零头片残余登记。

---

## 1. 目标与范围

### 1.1 做

| 片 | 内容 |
|---|---|
| S1 续期条件 Lua | `packages/currency-service/src/ads/claim-lua.ts` 新增纯常量 `RENEW_CLAIM_LUA`（`claim.service.ts` import/re-export）；`findOrCreate` 复用分支用 `redis.eval(RENEW_CLAIM_LUA, 2, recKey(observed), idxKey(userId), observed, rec.userId, rec.date, String(RELIEF_CLAIM_TTL_SECONDS))` + 严格 0/1 解析替换 `multi().expire().expire().exec()`。Lua 在全部校验通过（记录存在、`pcall(cjson.decode)` 为 table、`userId`/`date` 为 string 且匹配预读快照、`state=='issued'`、`result` 缺省或四枚举 string、索引 `GET == observed`）后才 `EXPIRE rec 900` + `EXPIRE idx 900` 返回 1，否则返回 0（无任何写入：不缩短/不覆盖/不删/不改值）。返回 0 时**不返回过期观察值**，走既有有界循环下一轮重新观察（至多 2 轮；详见 D4）。 |
| S1 测试与文档 | `test/helpers/fake-currency-db.ts` FakeRedis `eval` 增加 `RENEW_CLAIM_LUA` 精确识别与同步语义（TTL/JSON/字段/索引校验与真实 Lua 逐条一致）；`test/claim.service.test.ts` 保留既有全部断言并补静态断言、并发交错（done 先于续期 / 续期先于 done）、不续期各形态、严格响应负例/eval reject、同实例并发 `findOrCreate × markDone`；`test/claim.service.redis-contract.test.ts` opt-in 真实 Lua 契约（正常续期两键回 900、done 不缩短、索引不匹配/缺失不续期、畸形/字段不匹配不续期、二次幂等）；更新 `deviation-ledger.md` N131、`2026-10-11-ads-relief-spec.md`、`-design.md` 注记（关闭 L7，保留历史与真实 Redis 边界；其他残余不受影响）。 |
| S2 签发会话对原子 Lua | `packages/user-service/src/auth/session-store.ts` 新增 `ISSUE_SESSION_PAIR_LUA`、`IssueSessionPairParams`、`issueSessionPair(redis, params)`（严格响应：`['ok']`/`['invalid-state']`/非法响应；异常上抛）；Lua 单段完成 `TYPE` 预检索引（`set`/`none`）→ `SADD` 两个 jti → `EXPIRE` 索引 7d → 两条 `SET session:{jti}`（值 `sid ?? '1'`，EX 2h/7d）→ 返回 `{'ok'}`（见 D1/D2）。`token.service.ts#issuePairAtVersion` 改为调用 `issueSessionPair`，移除 `Promise.all` 多命令写入；异常（含严格响应失败）统一映射 503/10007。不改任何版本语义/其他方法。 |
| S2 测试与文档 | `test/token.service.test.ts` fakeRedis 增 `ISSUE_SESSION_PAIR_LUA` 分支；迁移 `redis.set` 次数断言为「单次 eval（ISSUE_SESSION_PAIR_LUA）+ 终态键值/TTL/索引断言」并保留全部原有判别力；补 issueSessionPair 参数/严格响应/非法响应/Redis 异常 503、legacy `'1'`、ver/mcp/sid 签发、Redis 故障映射；`test/auth.service.test.ts` fakeRedis 增脚本分支（置于手机锁释放 fallback 之前），迁移手机锁释放 eval 计数断言为按脚本过滤（保持判别力），既有登录/注册测试保持绿；`test/session-store.test.ts` 补脚本静态断言与严格解析/fake 语义；`test/session-store.redis-contract.test.ts`（opt-in）补真实 Lua 契约（成功签发两键+索引+TTL、版本键不变、错误脚本响应映射 invalid-state、幂等不重复）；同步 `docs/design.md` §5.1/§11、台账 R28、`2026-12-31-session-sid-family-design.md`、`2026-12-31-account-security-design.md` 注记（收窄/关闭登录签发非原子残余，保留历史与 EVAL 响应歧义等残余）。 |
| S3 残差告警 | `deploy/monitoring/prometheus/rules/ftl-alerts.yml` 新增一条 `CurrencySettleResidueNonZero`（**用户 2027-01-01 裁决 U1/U2**：`severity: warning`、`for: 5m`；`expr: sum by (game_type) (increase(currency_settle_residue_total[10m])) > 0`；含 `game_type` 非全局；任何增量 >0 都触发，summary/runbook 明确「residue 正常路径应恒 0；先区分防御路径（无赢家/Σraw≤0）与算法回归，按 roomCode/version 查 currency_ops 对账」）。同步 `scripts/verify-monitoring.mjs`（EXPECTED_ALERTS/ALERT_PREDICATES/非 global 断言/头注 44→45 条、41→42 类/结构断言含 summary+runbook）、`tools/conformance/src/slices/slice-16-monitoring.ts`（EXPECTED_RULES + 注释/提示 44→45）、`slice-18-gold-room.ts` 与 `slice-24-ads-relief.ts`（规则计数 44→45 与分解注释/断言，仅断言同步）、`docs/ops/first-deploy.md` 告警清单与说明、`2026-10-26-settle-remainder-to-winners-design.md` §7 与 `deviation-ledger.md` 结算零头片残余登记注记（第十一批已补规则，保留历史）。 |
| S3 验证 | `node scripts/verify-monitoring.mjs` 通过并记录新检查数；`npm -C tools/conformance test`/`lint`（纯函数/tsc）；全量验证见 §6；本机无 Docker 不跑真栈 conformance（登记边界）。 |

### 1.2 不做（并登记）

- 不新增配置键、协议错误码/字段、DB 迁移、新 Redis 键/pub-sub 频道、成长类功能；不改 admin/客户端/conformance 被测实现。
- 不改键名/键值/TTL（900/172800、2h/7d/7d）、不改 `conditionalDelIdx`/`markDone`、不改 `findOrCreate` 的 NX/补偿/条件删/日期口径/落序/指标/返回形态/至多 2 轮；不改 `ad-callback`/钱包/救助业务规则。
- 不新增登录签发版本前置校验/拒绝，不改变「快照版本签发、网关版本拒绝」契约与 `issuePair`/`currentVersion`/`rotate`/`revoke*`/`sessionState`/`isActive` 行为；不改 `AuthService`。
- 不改资金结算算法、指标定义/标签、告警阈值既有项、协议、配置；不改 Grafana 面板（如无必要）；不改边缘直连面。
- 不推送、不部署、不打 tag、不合并 `master`。

### 0.1 决策点（产品/安全策略裁决，待用户拍板）

| # | 片 | 决策点 | 推荐与说明 |
|---|---|---|---|
| U1 | S3 | 新增残差告警的 **severity**（`warning` / `critical`）与 **`for`** | **用户 2027-01-01 裁决：`warning` + `for: 5m`**（与 `SettleDroppedByGame` 同风格；residue 正常路径应恒 0，但防御路径理论可触发，先 warning 人工判读）。 |
| U2 | S3 | **防御路径口径**：指标无防御路径标签且不改指标定义，告警无法在 PromQL 层区分「防御路径 residue=P」与「回归 residue>0」 | **用户 2027-01-01 裁决：规则对任何 `increase(...) > 0` 触发，runbook 区分**——summary/runbook 明确先区分防御路径（无赢家/Σraw≤0）与分配算法回归，按 roomCode/version 查 `currency_ops`（`burned_residue`）对账；不在算法/指标层做区分（本批不改指标定义）。 |
| S2 注记 | S2 | 登录签发是否要额外做版本不匹配直接拒绝？ | **不做（保持既有契约）**：现有「登录快照版本签发、旧版本令牌由网关版本拒绝」是既有语义与测试锚点（`auth.service.test.ts` 登录后签发前版本被 `revokeAll` 递增仍按快照版本签发）；改为直接拒绝属行为变更、不在本批范围，默认保持。若用户要求变更另立片。 |

## 2. 方案对比与决策

### 2.1 S1 复用续期原子化方案

| 方案 | 内容 | 代价/风险 | 结论 |
|---|---|---|---|
| **①（采用）：`RENEW_CLAIM_LUA` 条件续期** | Lua 内读记录 + `pcall(cjson.decode)` 形状/字段/state/result 校验（复刻 `isClaimRecord` 口径并匹配预读 `userId`/`date` 快照）+ 索引当前值 === 观察 nonce，全部满足才 `EXPIRE` 两键 900 返回 1；否则 0（零写入）。 | 需与 `MARK_CLAIM_DONE_LUA` 对齐 `cjson` 口径与 fake 语义；真实 Lua 由 opt-in 契约/权威轮验证。 | **采用**：一次性关闭 L7（绝不把 done TTL 从 172800 缩回 900）；不改值/键/TTL/业务语义；与 `markDone`/`conditionalDelIdx` 在 Redis 内串行化。 |
| ② 保留 `MULTI` 仅改为 `WATCH`+条件 | 重新引入 WATCH/MULTI。 | ioredis WATCH 连接级、单连接并发交错会退化（第十批刚关闭的 N131 根因）；复杂化。 | 不采用。 |
| ③ 续期前多读一次记录/索引再 MULTI | Node 侧再校验后仍无条件 MULTI。 | 读写之间仍有让出点，竞态无法消除；只是缩小窗口。 | 不采用。 |

### 2.2 S2 登录签发原子化方案

| 方案 | 内容 | 代价/风险 | 结论 |
|---|---|---|---|
| **①（采用）：单段 `ISSUE_SESSION_PAIR_LUA` + `issueSessionPair`** | 应用层签名后单次 `eval`：`TYPE` 预检索引 → `SADD` 两 jti → `EXPIRE` 索引 7d → 两条 `SET session:{jti} EX 2h/7d`；返回状态严格解析；异常映射 503。 | 需 fake eval 语义与真实 Lua 契约；仅一处调用（`issuePairAtVersion`），改动面小。 | **采用**：关闭半写入/未入索引孤儿窗口；与 `rotate`/logout 族/`revokeAll` 在 Redis 内完全串行化；保持键值/TTL/版本/`sid`/`mcp` 语义不变。 |
| ② 保留 `Promise.all` 仅改顺序/补偿 | 顺序写入或失败回滚补偿。 | 部分失败仍可能留半态；无事务回滚；不能消除交错窗口。 | 不采用。 |
| ③ 新增事务/锁键 | MULTI 或锁。 | 违背不新增 Redis 键；`EXPIRE`/`SADD` 等仍可部分执行；多余。 | 不采用。 |

### 2.3 S3 告警口径方案

| 方案 | 内容 | 代价/风险 | 结论 |
|---|---|---|---|
| **①（采用）：按 `game_type` 的 10m 增量 > 0** | `sum by (game_type) (increase(currency_settle_residue_total[10m])) > 0`，`for: 5m`（severity 按 U1 裁决）。 | 防御路径理论可触发（与算法回归同指标），靠 runbook 区分。 | **采用**：与既有非全局告警（按玩法）要求一致；一局 residue=0 时 `increase=0` 不响；任何非 0 增量都会在 10m 窗口累积 >0。 |
| ② 直接 `currency_settle_residue_total > 0`（瞬时 gauge 式） | 无窗口。 | Counter 值本身是累计增量（正常也会随局数增长为 0？`inc(0)` 不增长，正常恒 0；但瞬时判断对抓取抖动/历史序列敏感，且没有窗口稳态；既有 counter 告警均用 `increase`）。 | 不采用。 |
| ③ 改指标/算法加防御路径标签或只告警较大残差 | 区分防御路径。 | 违背不改指标定义/算法；阈值无依据（防御路径 P 可大）。 | 不采用（U2 记录裁决）。 |

### 2.4 决策表

| # | 片 | 决策 | 理由/边界 |
|---|---|---|---|
| **D1** | S1 | `src/ads/claim-lua.ts` 新增纯常量 `RENEW_CLAIM_LUA`；`claim.service.ts` import 并 re-export（与两既有脚本同处）。`findOrCreate` 复用分支：`const renewed = await this.renewClaim(userId, observed, rec); if (renewed === 1) return {nonce: observed, date: rec.date, reused: true}; continue;`。移除该分支的 `multi().expire().expire().exec()` 调用；`conditionalDelIdx`/`markDone` 不改；**既有 `SET idx NX` 竞败分支（`winner` 读取后直接返回 `reused:true`）原样保留、不调用续期脚本、不重查快照**。 | 观察命中复用分支在**续期成功**时返回 `reused:true`（返回形态/日期不重锚不变）；既有 NX 竞败路径的 `reused:true` 语义不变（本批未引入其非原子问题，也无 EXPIRE 缩短 done TTL 路径）。 |
| **D2** | S1 | `RENEW_CLAIM_LUA` 契约：`KEYS[1]=relief:claim:{observed}`、`KEYS[2]=relief:claim:u:{userId}`；`ARGV[1]=observed nonce`、`ARGV[2]=expected userId`（预读快照 `rec.userId`）、`ARGV[3]=expected date`（预读快照 `rec.date`）、`ARGV[4]=ttl(900)`。Lua 顺序：① `GET KEYS[1]` 不存在 ⇒ 0；② `pcall(cjson.decode, raw)` 失败或 `type(rec) ~= 'table'` ⇒ 0；③ `type(rec.userId) ~= 'string' or type(rec.date) ~= 'string'` ⇒ 0；④ `rec.userId ~= ARGV[2] or rec.date ~= ARGV[3]` ⇒ 0（与预读快照一致）；⑤ `rec.state ~= 'issued'` ⇒ 0；⑥ `rec.result` 非 nil 时须为 string 且 ∈ `{'granted','replayed','disabled','balance_ok'}`（`result:null` 解为 `cjson.null` userdata ⇒ 0；额外字段忽略，与 `isClaimRecord` 一致）；⑦ `GET KEYS[2] ~= ARGV[1]` ⇒ 0（索引缺失/改指他 nonce 均不续期）；⑧ 全部通过才 `EXPIRE KEYS[1] ARGV[4]` + `EXPIRE KEYS[2] ARGV[4]`，**且两次 EXPIRE 均返回 1 才返回 1，否则返回 0**（L6 最小校验，防脚本内极窄过期边界）。**脚本不含 DEL/SET/改写记录或索引的值**；任何校验失败都在写入前 `return 0`。 | 与 `MARK_CLAIM_DONE_LUA` 的 `cjson` 口径逐条一致（含 `null`/数组/标量/尾随垃圾/`result:null`/非法枚举/额外字段忽略）；`userId`/`date` 快照匹配防同 nonce 被替换成另一合法 issued 记录后**同一轮**返回旧 date；跨用户损坏记录（索引属于 A 指向 B 的合法 issued 记录）在本轮沿用 `rec.userId` 快照仍可续期——与旧实现一致（既有行为，未在本批以调用方 `userId` 拒绝；登记边界）；TTL 由应用层 `String(RELIEF_CLAIM_TTL_SECONDS)` 传入（常量 900）。 |
| **D3** | S1 | 新增私有 `renewClaim(userId, observed, rec): Promise<number>`：`eval(RENEW_CLAIM_LUA, 2, recKey(observed), idxKey(userId), observed, rec.userId, rec.date, String(RELIEF_CLAIM_TTL_SECONDS))` → `parseClaimScriptFlag(raw)`（既有严格 0/1 解析：数字 `0/1` 或规范十进制串 `'0'/'1'`；前导零/负数/小数/布尔/对象/数组/其它值 ⇒ 抛 `Error('invalid claim script response')`）。异常/非法响应由 `findOrCreate` 外层 catch 包成 `ClaimTransientError`（不吞错、不重试掩盖）。 | 复用既有 `parseClaimScriptFlag` 避免新口径；严格响应失败不继续、不改键（脚本尚未执行或响应非法均不得视为成功）。 |
| **D4** | S1 | **返回 0 的收敛策略**：脚本零副作用（不缩短 done TTL、不删/重建索引、不改值）；`findOrCreate` 不返回观察到的旧值、不在同轮新建，而是 `continue` 进入既有 `for (attempt < 2)` 的下一轮重新观察（下一轮沿用既有分支：索引指向他 nonce ⇒ 读其记录，issued 则续期复用/非 issued 则条件删悬垂；索引仍指向原 nonce 且记录已非 issued/畸形 ⇒ 既有 `conditionalDelIdx` 悬垂清理后新建；索引缺失/已删 ⇒ 既有新建路径；新建仍受 `SET idx NX` + 补偿约束）。若第 2 轮仍返回 0 ⇒ 循环耗尽 ⇒ `ClaimTransientError('claim find-or-create 重试耗尽')`（可重试 503，不无限循环）。 | 保持既有至多 2 轮/返回形态/不覆盖 done/不重锚：观察命中续期成功时 `reused:true` 且 date 取记录原 date；新签仅在既有新建路径（date=today，属新凭证而非复用重锚）。并发 done 先于续期 ⇒ 下一轮按既有悬空/新建收敛，旧 done 记录 TTL 保持 172800、result 不被覆盖。**字段失配边界（设计审查 H1）**：若并发把记录改成另一条合法 issued（仅 `userId`/`date` 不同），第 1 轮 RENEW 因旧快照不匹配返回 0（TTL 不回升），第 2 轮重新 `readRecord` 得到新字段并以新快照续期成功（返回新 date，不是旧 date）——这是「重新观察并采用新快照」的预期收敛，**不得**对 `findOrCreate` 该形态断言「旧记录 TTL 保持 100」；「字段失配不续期/TTL 不变」只对直接脚本（传旧快照 ARGV）与畸形/非 issued 交错成立。 |
| **D5** | S1 | **FakeRedis `eval` 增 `RENEW_CLAIM_LUA` 语义**：按脚本文本精确识别；同步原子执行与 D2 逐条一致（`GET` 记录存在/JSON 严格解析/table/`userId`/`date` string 且匹配 ARGV/`state==='issued'`/`result` nil 或四枚举 string 且 `null` 拒绝/索引 `shared.get(idxKey) === observed`；通过才把两键 TTL 表置 `Number(ARGV[4])` 返回 1，否则 0；仅记一条 `{op:'eval', key: keys.join(','), value: script}`，不产生额外 calls/不触发 set/del 注入；`failKeys` 命中任一 KEYS 抛错；`injectBefore('eval', {key})` 按任一 KEYS 命中）。 | 与真实 Lua 双防漂移：静态文本断言 + 真实 Redis opt-in 契约（本机无 Redis skip 并登记）。 |
| **D6** | S1 | **测试与边界**：`claim.service.test.ts` 保留既有全部用例并补：脚本静态断言（含 `pcall(cjson.decode`/`rec.state ~= 'issued'`/`ARGV[2]`/`ARGV[3]`/`ARGV[4]`/四枚举/`EXPIRE` 两键/`e1 == 1 and e2 == 1`/`return 0`/`return 1`/不含 `DEL`、不含 `'SET'`）；FakeRedis RENEW 语义自证（成功/畸形/非 issued/字段不匹配/`result:null`/非法 result/数组/null/标量/尾随垃圾/索引改指/索引缺失/记录缺失 ⇒ 0 且 TTL 不变；额外字段允许；failKeys 抛错）；观察命中复用分支恰 1 次 RENEW eval（含参数）且无 `multi`/`expire`（**不把 NX 竞败路径的 `reused:true` 纳入「恰 1 次 RENEW」断言**）；并发交错：done 先于续期（`injectBefore('eval')` 内先 `markDone` 或对手写 done+DEL idx）⇒ done TTL 保持 172800、result 不覆盖、旧 nonce 不复用（收敛新建）；**另直接脚本用例**：markDone 后直接 eval RENEW ⇒ 0、done TTL 172800、索引保持已删；续期先于 done ⇒ 最终 done TTL 172800；记录畸形/非 issued/索引改指他 nonce/索引缺失 ⇒ 不续期（TTL 不回升到 900，按 D4 收敛）；**直接脚本**对字段（userId/date）不匹配/`result:null`/数组/null/尾随垃圾 ⇒ 返回 0 且 TTL 不变；`findOrCreate` 交错「合法 issued 字段失配」按 D4 采用新快照收敛（返回新 date、不返回旧 date）；**两轮 RENEW 均返回 0 ⇒ 恰 2 次 RENEW eval 后抛 `ClaimTransientError`（有界性 L2）**；严格响应负例与 eval reject ⇒ `ClaimTransientError` 且记录/TTL/索引不变；同实例两 `ClaimService` 并发 `findOrCreate × markDone` 不变量（done TTL 172800、result 保留、无 done→900）。`claim.service.redis-contract.test.ts`（opt-in `REDIS_CONTRACT_URL`）追加真实 Lua：正常续期两键回 ~900、done 记录不缩短、索引不匹配/缺失不续期、畸形/非 issued/字段不匹配/`result:null`/数组/null 不续期、二次幂等。同步 `claim.service.test.ts`/`fake-currency-db.ts` 头注（续期 MULTI 已改 RENEW Lua，watch/multi/exec 仅余通用语义测试）与 `claim-lua.ts` 头注（第十一批）。 | 本机无 Redis/Docker ⇒ opt-in 契约 skip 并登记；fake 仅模拟语义，真实 Lua 由有 Redis 环境/权威轮验证。 |
| **D7** | S1 | **文档注记**：`deviation-ledger.md` N131 追加第十一批注记（**L7 残余关闭**：复用续期改 `RENEW_CLAIM_LUA` 条件续期；保留历史与真实 Redis 验证边界；其他残余（legacy/混跑、索引丢失等）不受影响）；`2026-10-11-ads-relief-spec.md`（§2.6/并发双投/落序注记）与 `2026-10-11-ads-relief-design.md`（落序+计数注记）追加第十一批说明（原「不在本批范围」改为第十一批已关闭，保留历史）。 | 文档与实现一致；不新增配置键/协议/迁移/Redis 键。 |
| **D8** | S2 | `session-store.ts` 新增 `ISSUE_SESSION_PAIR_LUA`、`IssueSessionPairParams`（`userId/accessJti/refreshJti/sessionValue/accessTtl/refreshTtl/indexTtl`）、`issueSessionPair(redis: Pick<Redis,'eval'>, params): Promise<'ok'>`。调用 `eval(ISSUE_SESSION_PAIR_LUA, 3, sessionKey(accessJti), sessionKey(refreshJti), sessionIndexKey(userId), sessionValue, String(accessTtl), String(refreshTtl), accessJti, refreshJti, String(indexTtl))`。Lua：① `TYPE KEYS[3]`（`set`/`none` 允许；其他 ⇒ 返回 `{'invalid-state'}` **不写任何键**，fail-closed）；② `SADD KEYS[3] ARGV[4] ARGV[5]`；③ `EXPIRE KEYS[3] ARGV[6]`；④ `SET KEYS[1] ARGV[1] 'EX' ARGV[2]`；⑤ `SET KEYS[2] ARGV[1] 'EX' ARGV[3]`；⑥ 返回 `{'ok'}`。 | 索引先于会话键写入（同 `ROTATE_SESSION_LUA` 失败姿态）：脚本中途异常最坏为索引含无会话键的 jti（inactive，由 logout/revokeAll/TTL 清理），不会留下未入索引的可存活会话键；`TYPE` 预检挡坏类型零写入。与键值/TTL 语义无关（成功路径与旧四条命令等价）。 |
| **D9** | S2 | `issueSessionPair` 严格响应：非数组/长度≠1/非 string/未知值 ⇒ `Error('invalid issue session pair response')`；`invalid-state` ⇒ `Error('invalid issue session pair state')`；`ok` ⇒ 返回 `'ok'`；`eval` 异常原样上抛。`TokenService.issuePairAtVersion`：仍先 `normalizeSid(sid)`、`sign` access/refresh（参数/TTL/ver/sid/mcp 不变）；`try { await issueSessionPair(this.redis, {...}) } catch { throw upstreamError(); }`；移除 `Promise.all` 的 set/sadd/expire 调用；`issuePair`/`currentVersion`/`rotate`/`revoke`/`revokeAll`/`revokeFamily`/`sessionState`/`isActive`/`sign` 不变。 | 不新增版本前置校验：登录/注册仍按调用方快照版本签发（并发 `revokeAll` 后旧版本令牌由网关版本拒绝）；`ver`/`mcp`/`sid`/legacy `'1'`/TTL 2h/7d/索引 7d 全不变；Redis/脚本/响应异常 503/10007。 |
| **D10** | S2 | **测试与真实 Redis 边界**：`token.service.test.ts` fakeRedis 增 `ISSUE_SESSION_PAIR_LUA` 同步语义（TYPE 预检：`store.has(kIdx)` 模拟索引为 string ⇒ `invalid-state`；SADD/EXPIRE/SET EX/keys/TTL/返回 `['ok']`）；原「`redis.set` 调用 2 次」断言迁移为「恰 1 次 `eval(ISSUE_SESSION_PAIR_LUA, 3, ...)`（逐参数）+ `set/sadd/expire` 0 次 + 终态键值/TTL/索引断言」（原有判别力全保留并增强）；**既有用例「轮换：…」在 `issuePair` 后断言 `redis.eval` 恰 1 次且首脚本为 `ROTATE_SESSION_LUA`（`token.service.test.ts:203-235`）——在 rotate 前 `redis.eval.mockClear()`（或按脚本过滤）并保留「rotate 恰 1 次 ROTATE」判别力**；**既有用例「Redis 故障：currentVersion/issuePair/rotate/revokeAll…」的 `redis.set.mockRejectedValueOnce`（`:542`）迁移为 `redis.eval.mockRejectedValueOnce`**；补 `issueSessionPair` 参数/严格响应/非法响应/`invalid-state`、legacy `'1'`、ver/mcp/sid 签发、旧无索引会话版本 +1 行为、Redis 异常与非法响应 503 映射。`auth.service.test.ts` fakeRedis 增脚本分支（置于手机锁释放 fallback 前）；手机锁释放 eval 计数断言改为**按脚本过滤且分成功/失败分支精确计数**：成功注册 = `ISSUE_SESSION_PAIR_LUA` 恰 1 次 + 释放脚本恰 1 次；空码失败（邀请码必填但为空，`issuePair` 未发生）= `ISSUE_SESSION_PAIR_LUA` 0 次 + 释放脚本恰 1 次（保留「释放必发生」判别力）；既有登录/注册/登出/rotate 用例保持绿。`session-store.test.ts` 补脚本静态断言/参数/严格解析/fake 语义（含幂等不重复、索引已有成员保留、坏类型零写入）。`session-store.redis-contract.test.ts`（opt-in）追加真实 Lua：成功签发两键值/TTL/索引成员/TTL/版本键不变、legacy `'1'`、坏类型索引 ⇒ `invalid-state` 且两键未写、二次调用幂等不重复、清理。 | 无 `REDIS_CONTRACT_URL` skip 并登记；fake 不执行真实 Lua 文本，真实脚本由 opt-in 契约与权威轮验证。 |
| **D11** | S2 | **文档注记**：`docs/design.md` §5.1（登录签发写入改为单段 Lua 原子化；残余措辞更新：关闭四条写入非原子，保留 EVAL 响应歧义等）与 §11（在会话残余清单中增补「登录签发已单段 Lua 原子化（第十一批）」说明）；`deviation-ledger.md` R28 追加第十一批注记；`2026-12-31-session-sid-family-design.md` D10/§5 并发残余及第 405 行「set 次数仍为 2」、`2026-12-31-account-security-design.md` D4/§3 及第 251 行「既有断言保持（set 次数=2 等）」追加第十一批注记（收窄/关闭登录签发非原子残余；set 次数断言已迁移 0；保留历史、legacy/索引丢失/EVAL 响应歧义等残余与真实 Redis 边界）；`2027-01-01-batch10-...-design.md`（§1.1/§2.4 D9/§5 S1/§5 S2 L7 相关行）与同名 plan（「不改 issuePair 写入」/L7 不在范围）追加第十一批注记；`docs/ops/first-deploy.md` 第 1172 行残余④「logout 与并发 rotate 窄窗口」标注第十批已关闭（rotate Lua 原子化）。 | 保留历史文本，诚实标注边界；不新增键/配置/协议/迁移。 |
| **D12** | S3 | **告警规则（用户 2027-01-01 裁决 U1/U2）**：规则名 `CurrencySettleResidueNonZero`，`severity: warning`、`for: 5m`；置于 `ftl-alerts.yml` 多玩法/结算区域（`SettleDroppedByGame` 之后或货币区，含 `game_type` 非全局）；`expr: 'sum by (game_type) (increase(currency_settle_residue_total[10m])) > 0'`；`labels.severity: warning`；`annotations.summary: '{{ $labels.game_type }} 结算残差非 0（正常路径应恒 0，非 0 即回归）'`；`annotations.runbook` 明确：residue 正常路径应恒 0；任何增量 >0 都触发，先区分防御路径（无赢家/Σraw≤0 ⇒ residue=P 仍销毁）与分配算法回归；按 roomCode/version 查 `currency_ops`（`burned_residue`/`burned_rake`）与日志对账，必要时回滚结算代码。 | 不改算法/指标/阈值/协议/配置/迁移；规则进镜像，语法由 promtool check rules 闸（真栈权威轮）与 verify-monitoring 静态校验。 |
| **D13** | S3 | **同步机械闸与文档**：`ftl-alerts.yml` 头注 `**45 条**`、`45 条 = 42 类`（3 类按 severity 拆名不变）+ 历史说明行；`scripts/verify-monitoring.mjs`：EXPECTED_ALERTS 增 `CurrencySettleResidueNonZero`（45）、头注断言改 45/42、ALERT_PREDICATES 增该名（断言 `sum by (game_type)`/`increase(currency_settle_residue_total[10m])`/`> 0`/`防御路径`/`currency_ops` 关键谓词）、**不入 `GLOBAL_ALERTS`**（非全局 ⇒ 既有循环断言 expr 含 `game_type`）、结构断言数组增该名（labels.severity + annotations.summary）并追加 runbook 存在/含 `防御路径`/`roomCode`/`currency_ops` 断言（与 D12 runbook 文本共同包含这些字面量）；**字面量逐文件清单**：`slice-16-monitoring.ts:93,119,721,772`（注释/提示 44→45 + EXPECTED_RULES 增名，promtool 计数自动取 `EXPECTED_RULES.length`）、`slice-18-gold-room.ts:25,159,1634`（计数 44→45 + 分解 `+1 结算残差` + 注释；可加规则名在场断言）、`slice-24-ads-relief.ts:26,176,691,728,731`（计数 44→45 + 分解 `+1 结算残差（第十一批）` + 注释与失败诊断文案 731 的「44 条错规则」改 45）；`docs/ops/first-deploy.md` 监控②告警清单增第十一批说明（名称/severity/expr/防御路径 vs 回归区分/currency_ops 对账）；`2026-10-26-settle-remainder-to-winners-design.md` §7「现有告警规则无 residue」行**与** `deviation-ledger.md`「结算零头分给赢家片」登记段（约 736-737 行「监控告警未加…另立片加规则」）各追加第十一批注记（已补规则，保留历史）。 | 全仓引用已审计：仅上述文件固化 44/41 计数或告警清单；`slice-17-currency.ts` ⑧b 与结算 burn 协议测例无关不改。本机无 Docker 不跑真栈 conformance，仅 tsc/纯函数单测。 |

---

## 3. 实现设计

### 3.1 S1 currency-service

#### 3.1.1 `src/ads/claim-lua.ts`（追加常量）

```ts
/**
 * 条件续期（第十一批）：仅当记录存在、可解析为 table、userId/date 为 string 且匹配预读快照、
 * state == 'issued'、result 缺省或四枚举 string，且索引当前值 === 观察 nonce 时，
 * EXPIRE 两键 ARGV[4]（900）并返回 1；否则返回 0（零写入：绝不缩短/覆盖 done 记录、
 * 不删索引、不改值、不抛错）。
 * KEYS[1]=relief:claim:{observed}；KEYS[2]=relief:claim:u:{userId}；
 * ARGV[1]=observed nonce、ARGV[2]=expected userId、ARGV[3]=expected date、ARGV[4]=ttl(900)。
 */
export const RENEW_CLAIM_LUA = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local ok, rec = pcall(cjson.decode, raw)
if not ok or type(rec) ~= 'table' then return 0 end
if type(rec.userId) ~= 'string' or type(rec.date) ~= 'string' then return 0 end
if rec.userId ~= ARGV[2] or rec.date ~= ARGV[3] then return 0 end
if rec.state ~= 'issued' then return 0 end
local r = rec.result
if r ~= nil then
  if type(r) ~= 'string' then return 0 end
  if r ~= 'granted' and r ~= 'replayed' and r ~= 'disabled' and r ~= 'balance_ok' then return 0 end
end
if redis.call('GET', KEYS[2]) ~= ARGV[1] then return 0 end
local e1 = redis.call('EXPIRE', KEYS[1], ARGV[4])
local e2 = redis.call('EXPIRE', KEYS[2], ARGV[4])
if e1 == 1 and e2 == 1 then return 1 end
return 0
`;
```

#### 3.1.2 `src/ads/claim.service.ts`

- import/re-export `RENEW_CLAIM_LUA`（与另两常量同处）；头注更新复用分支为条件 Lua（关闭 L7）。
- 新增私有 `renewClaim`（D3）；`findOrCreate` 复用分支：

```ts
if (rec !== null && rec.state === 'issued') {
  const renewed = await this.renewClaim(userId, observed, rec);
  if (renewed === 1) {
    return { nonce: observed, date: rec.date, reused: true };
  }
  // 续期未生效（并发终态/记录畸形或字段失配/索引改指或缺失）：不返回旧观察值；
  // 进入既有有界循环下一轮重新观察（至多 2 轮；无副作用；不覆盖 done / 不重锚）。
  continue;
}
```

- 其他分支不改（`conditionalDelIdx`、新建 NX 补偿、返回形态、异常包装）。

#### 3.1.3 测试

- `test/helpers/fake-currency-db.ts`：`eval` 增加 `RENEW_CLAIM_LUA` 分支（D5）。
- `test/claim.service.test.ts`：见 D6（既有全部用例保留；新增静态/直接语义/并发交错/严格响应/并发不变量组）。
- `test/claim.service.redis-contract.test.ts`：追加 `itRedis` 用例（D6）。

### 3.2 S2 user-service

#### 3.2.1 `src/auth/session-store.ts`（追加）

```ts
export interface IssueSessionPairParams {
  userId: string;
  accessJti: string;
  refreshJti: string;
  /** session:{jti} 的值：会话族 sid，legacy 为 '1'。 */
  sessionValue: string;
  accessTtl: number;
  refreshTtl: number;
  indexTtl: number;
}

export const ISSUE_SESSION_PAIR_LUA = `
local idxType = redis.call('TYPE', KEYS[3])
local idxTypeName = idxType.ok or idxType
if idxTypeName ~= 'set' and idxTypeName ~= 'none' then
  return { 'invalid-state' }
end
redis.call('SADD', KEYS[3], ARGV[4], ARGV[5])
redis.call('EXPIRE', KEYS[3], ARGV[6])
redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2])
redis.call('SET', KEYS[2], ARGV[1], 'EX', ARGV[3])
return { 'ok' }
`;

export async function issueSessionPair(
  redis: Pick<Redis, 'eval'>,
  params: IssueSessionPairParams,
): Promise<'ok'> {
  const raw = await redis.eval(
    ISSUE_SESSION_PAIR_LUA,
    3,
    sessionKey(params.accessJti),
    sessionKey(params.refreshJti),
    sessionIndexKey(params.userId),
    params.sessionValue,
    String(params.accessTtl),
    String(params.refreshTtl),
    params.accessJti,
    params.refreshJti,
    String(params.indexTtl),
  );
  if (!Array.isArray(raw) || raw.length !== 1 || typeof raw[0] !== 'string') {
    throw new Error('invalid issue session pair response');
  }
  if (raw[0] === 'ok') return 'ok';
  if (raw[0] === 'invalid-state') throw new Error('invalid issue session pair state');
  throw new Error('invalid issue session pair response');
}
```

- 头注更新：签发会话对原子化（第十一批）；索引先于会话键写入；TYPE 预检 fail-closed；响应歧义边界。

#### 3.2.2 `src/auth/token.service.ts`

- import `issueSessionPair`；`issuePairAtVersion`：

```ts
const familySid = normalizeSid(sid);
const access = this.sign(user, 'access', ACCESS_TOKEN_TTL_SECONDS, ver, familySid);
const refresh = this.sign(user, 'refresh', REFRESH_TOKEN_TTL_SECONDS, ver, familySid);
try {
  await issueSessionPair(this.redis, {
    userId: user.id,
    accessJti: access.jti,
    refreshJti: refresh.jti,
    sessionValue: familySid ?? '1',
    accessTtl: ACCESS_TOKEN_TTL_SECONDS,
    refreshTtl: REFRESH_TOKEN_TTL_SECONDS,
    indexTtl: SESSION_INDEX_TTL_SECONDS,
  });
} catch {
  throw upstreamError();
}
return { accessToken: access.token, refreshToken: refresh.token };
```

- 移除 `Promise.all` 四条写入；其余方法不变；头注更新（登录/注册签发与 rotate 均已 Lua 原子化，仅存 EVAL 响应歧义等边界）。

#### 3.2.3 测试

- `test/session-store.test.ts`：新增 `ISSUE_SESSION_PAIR_LUA` 静态断言/`issueSessionPair` 参数/严格解析/fake 语义组（含幂等、多成员保留、坏索引类型零写入、legacy `'1'`）。
- `test/token.service.test.ts`：fakeRedis 增分支；迁移 set 次数断言；新增/迁移用例（D10）。
- `test/auth.service.test.ts`：fakeRedis 增分支；手机锁释放 eval 计数按脚本过滤；其余保持绿。
- `test/session-store.redis-contract.test.ts`：追加 opt-in 契约用例（D10）。

### 3.3 S3 monitoring / ops / docs

- `deploy/monitoring/prometheus/rules/ftl-alerts.yml`：新增规则（D12，severity/for 按 U1 裁决）；头注计数/历史更新。
- `scripts/verify-monitoring.mjs`、`tools/conformance/src/slices/slice-16-monitoring.ts`、`slice-18-gold-room.ts`、`slice-24-ads-relief.ts`：D13。
- `docs/ops/first-deploy.md`、`docs/superpowers/specs/2026-10-26-settle-remainder-to-winners-design.md`：D13。

---

## 4. 测试判据

### 4.1 S1

- 静态：`RENEW_CLAIM_LUA` 含 `GET`/`pcall(cjson.decode`/`type(rec) ~= 'table'`/`rec.state ~= 'issued'`/`ARGV[2]`/`ARGV[3]`/`ARGV[4]`/四枚举/`GET', KEYS[2]`/`~= ARGV[1]`（不是 `== ARGV[1]`）/`EXPIRE', KEYS[1]`/`EXPIRE', KEYS[2]`/`e1 == 1 and e2 == 1`/`return 0`/`return 1`；不含 `DEL`/`SET`。
- FakeRedis RENEW 直接语义（D5）全分支；观察命中复用分支单次 RENEW eval 参数逐字；无 `multi`/`expire` 调用（既有 NX 竞败路径的 `reused:true` 不计入「恰 1 次 RENEW」）。
- done 先于续期：直接脚本 ⇒ 0、done TTL 172800、索引保持已删；`findOrCreate` 交错 ⇒ done TTL 172800、result 不覆盖、旧 nonce 不复用（D4 收敛后返回新凭证/不把 done 缩短）；续期先于 done ⇒ 最终 done TTL 172800。
- 不续期各形态：**直接脚本**对记录畸形/非 issued/字段（userId/date）不匹配/`result` 非法/`result:null`/数组/null/尾随垃圾/索引改指他 nonce/索引缺失 ⇒ 返回 0、TTL 不回升、值不变；`findOrCreate` 交错对记录畸形/非 issued/索引改指他 nonce（合法 issued winner）/索引缺失 ⇒ 按 D4 收敛（悬垂清理新建/胜者复用/索引缺失新建），旧记录不按旧值被续期；**合法 issued 字段失配**的 `findOrCreate` 交错按 D4 第 2 轮新快照续期收敛（返回新 date，不返回旧 date；不对旧 TTL 断言保持 100）。
- 严格响应负例（`null`/`''`/`2`/`-1`/`1.5`/`'01'`/`{}`/`[]`/`true`/`'ok'`）与 eval reject ⇒ `ClaimTransientError`、记录/TTL/索引不变。
- **有界性（L2）**：合法 issued 记录 + 索引稳定但 RENEW 连续返回 0（`vi.spyOn(r,'eval')` mock 仅对 RENEW 返回 0；不用 `injectBefore` 备选）⇒ 恰调用 2 次 RENEW 后抛 `ClaimTransientError`，不无限循环。
- 同实例并发 `findOrCreate × markDone`：不变量（done TTL 172800、result 保胜者、不出现 done→900）。
- opt-in 契约：真实 Lua 正常续期（两键 TTL >100 且 <=900，非 60 种子）/ done 不缩短（>172000 保持）/ 索引不匹配/缺失（TTL <=60 保持）/ 畸形/字段不匹配/`result:null`/数组/null / 二次幂等。

### 4.2 S2

- 静态：`ISSUE_SESSION_PAIR_LUA` 含 `TYPE`/`SADD`/`EXPIRE`/`SET`/`'EX'`/`'ok'`/`'invalid-state'`/`KEYS[3]`/`ARGV[6]`，两次 `SET`，无 `DEL`/`INCR`；`TYPE` 预检先于 `SADD`/`SET`；索引写入先于会话键写入。
- `issueSessionPair` 参数逐字（3 KEYS、6 ARGV）、严格解析（`['ok']`/`['invalid-state']`/各类非法响应）、eval 异常上抛。
- fake 语义：成功两键值/TTL、索引成员/TTL、版本键不变、legacy `'1'`、幂等不重复、索引已有成员保留、坏类型索引返回 `invalid-state` 且零写入。
- `issuePair`：恰 1 次 `eval(ISSUE_SESSION_PAIR_LUA)`、`set/sadd/expire` 0 次、终态键值/TTL/索引/`ver`/`sid`/`mcp` 断言；`issuePair` 显式版本（ver 2）与 `mcp`、`sid`；旧无索引会话版本 +1 后 rotate 拒绝保持；Redis 异常/非法响应/`invalid-state` ⇒ 503/10007。
- 既有用例迁移：`token.service.test.ts`「轮换：…」在 rotate 前清 `eval`（或按脚本过滤）保留「rotate 恰 1 次 ROTATE」；「Redis 故障…」`set` 故障注入迁移为 `eval` 故障注入；`auth.service.test.ts` 手机锁释放按脚本过滤并分成功（ISSUE 1 + release 1）/空码失败（ISSUE 0 + release 1）精确计数；既有注册/登录/登出/rotate 用例保持绿。
- opt-in 契约：真实 Lua 成功签发/legacy/坏类型 `invalid-state` 零写入/幂等不重复/版本键不变。

### 4.3 S3

- `node scripts/verify-monitoring.mjs` 通过（记录检查数；新增断言：头注 45/42、规则数 45、名字集齐、谓词含 `sum by (game_type)`/`increase(currency_settle_residue_total[10m])`/`> 0`/`防御路径`/`currency_ops`、非全局 expr 含 game_type、结构 labels.severity + annotations.summary + runbook）。
- `npm -C tools/conformance run lint`/`test` 通过（规则计数断言同步 45；纯函数单测不碰真栈）。
- `docs/ops/first-deploy.md`、`2026-10-26-settle-remainder-to-winners-design.md` §7 与 `deviation-ledger.md` 结算零头片残余登记更新。

---

## 5. 错误处理、边界与显式残余

### S1

- **脚本零副作用**：任何校验失败都在写入前 `return 0`；不缩短/覆盖 done、不删索引、不改值；`EXPIRE` 仅在全部校验通过后执行。
- **响应/异常**：严格 0/1；非法响应/eval 异常 ⇒ 外层包 `ClaimTransientError`（GET 503 / 回调 5xx）；不吞错。
- **返回 0 收敛**：使用既有有界循环（至多 2 轮）`continue` 重新观察；第 2 轮仍 0 ⇒ `ClaimTransientError('claim find-or-create 重试耗尽')`；不无限循环、不返回过期观察值、不覆盖 done result、不重锚已有凭证 date（新签路径的 today 属新凭证）。
- **索引错类型/连接故障**：Lua 内 `GET KEYS[2]` 或 `GET KEYS[1]` 遇 Redis WRONGTYPE/连接故障 ⇒ eval 抛错 ⇒ `ClaimTransientError`（与既有条件删/`markDone` 同族；不静默成功）。
- **真实 Redis 验证边界**：fake 仅模拟语义；真实 Lua 由 opt-in `REDIS_CONTRACT_URL` 契约与权威轮验证，本机无 Redis skip 并登记。
- **其他残余不受影响**：legacy 无 sid 链、旧实例混跑、索引丢失、EVAL 响应歧义、多页签极端并发、边界输入、at-most-once/best-effort、旧客户端拒绝 logout、登录签发 EVAL 响应歧义等维持登记；本批仅关闭 L7（复用续期缩短 done TTL）。

### S2

- **响应/异常**：`issueSessionPair` 严格响应；任意异常/非法响应 ⇒ `TokenService.issuePairAtVersion` 映射 `DomainError(UPSTREAM_UNAVAILABLE)`（503/10007）；不返回半对令牌（签名已在内存中，失败丢弃）。
- **脚本失败姿态**：`TYPE` 预检索引坏类型 ⇒ `invalid-state` 零写入；索引先于会话键写入（中途异常最坏为索引含无键成员或已写一条会话键，但无未入索引的可存活会话键且令牌未返回）；成功路径与旧四条命令终态等价。
- **EVAL 响应歧义**：脚本已执行但响应丢失/超时 ⇒ 503；两键与索引可能已写入但令牌未返回客户端（孤儿会话键无令牌可用；**logout 族无法定位未知 sid/jti**，由 TTL 自然过期或 `revokeAll`（清整索引）/TTL 清理）。不新增重试/幂等票据；登记。
- **语义保持**：不新增版本前置校验/拒绝；登录快照版本签发旧版本死令牌由网关版本拒绝；`ver`/`mcp`/`sid`/legacy `'1'`/TTL/索引 7d 不变；旧无索引会话版本 +1 行为不变。
- **其他残余不受影响**：legacy/混跑、索引丢失无版本兜底、多页签极端并发、EVAL 响应歧义、at-most-once/best-effort 等维持登记。
- **真实 Redis 验证边界**：fake 仅模拟；opt-in 契约与权威轮验证；本机无 Redis skip 并登记。

### S3

- **口径**：规则按 `game_type` 聚合，`increase(currency_settle_residue_total[10m]) > 0` 才触发；正常路径每局 inc 0 ⇒ 不触发；防御路径（无赢家/Σraw≤0）与算法回归共用指标，由 runbook 引导人工区分（U2）。
- **规则语法/真栈**：本机无 Docker 不跑 promtool/真栈 conformance；`verify-monitoring.mjs` 静态校验 + `tools/conformance` tsc/纯函数单测；规则语法由权威轮 `promtool check rules` 与真栈 slice-16/18/24 验证（仅同步计数/名集断言，登记边界）。
- **不改**：资金算法、指标定义/标签、告警阈值既有项、配置、协议、DB、客户端、admin、被测实现。

---

## 6. 风险与验证

- **S1**：Lua `cjson.decode` 对畸形/数组/`null`/`result:null`/尾随垃圾的返回形态（fake 与真实契约覆盖）；fake 与真实脚本漂移（静态文本断言 + opt-in 契约双防）；`continue` 收敛是否吞掉可复用凭证（only on renewal 0；第 2 轮重新观察，最坏 transient 503）；既有 `relief.ts`/`ad-callback` 路径仅读/回调不改；新 eval 调用可能影响 `calls` 过滤断言（审计：`claim.service.test.ts` 机制断言、`relief.test.ts` 无 eval 计数、`ad-callback.test.ts` 注入点已为 eval）。
- **S2**：fake eval 语义与真实 Lua 差异（TYPE 返回形态 `{ok=...}`）；既有 `token.service.test.ts`「轮换：…」eval 总次数与「Redis 故障」`set` 注入迁移、`auth.service.test.ts` 手机锁释放按脚本分成功/失败计数迁移（均保留判别力）；全量既有注册/登录/登出/rotate 用例绿；`issueSessionPair` 严格响应与 503 映射完整；`set` 次数断言迁移不弱化。
- **S3**：规则名/计数/头注/谓词/结构断言/非 global 断言与头注同步（44 字面量逐文件清单）；`tools/conformance` 仅断言同步不跑真栈；告警规则语法由权威轮验证；first-deploy、settle design §7 与 ledger 结算零头片注记同步。
- **全量验证**：`npm -C <pkg> test` / `npm -C <pkg> run lint` 覆盖 protocol、user-service、api-gateway、apps/client、config-service、shared、payment-service、room-service、robot-service、currency-service、tools/conformance；`node scripts/verify-admin-static.mjs`、`node scripts/admin-players-probe.mjs`、`node scripts/admin-config-tabs-probe.mjs`、`node scripts/verify-monitoring.mjs`、`node scripts/verify-k8s-manifests.mjs`。无 Redis/Docker 时 opt-in 契约 skip、不跑真栈 conformance（登记边界）；每任务独立 commit（尾行 `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`）；未授权不推送/不部署/不打 tag/不合并 master。

---

## 7. 涉及文件

- **S1 currency-service**：`src/ads/claim-lua.ts`、`src/ads/claim.service.ts`；`test/helpers/fake-currency-db.ts`、`test/claim.service.test.ts`、`test/claim.service.redis-contract.test.ts`；文档 `docs/superpowers/plans/deviation-ledger.md`（N131）、`docs/superpowers/specs/2026-10-11-ads-relief-spec.md`、`docs/superpowers/specs/2026-10-11-ads-relief-design.md`。
- **S2 user-service**：`src/auth/session-store.ts`、`src/auth/token.service.ts`；`test/session-store.test.ts`、`test/session-store.redis-contract.test.ts`、`test/token.service.test.ts`、`test/auth.service.test.ts`；文档 `docs/design.md`（§5.1/§11）、`docs/ops/first-deploy.md`（第 1172 行残余④注记）、`docs/superpowers/plans/deviation-ledger.md`（R28）、`docs/superpowers/specs/2026-12-31-session-sid-family-design.md`、`docs/superpowers/specs/2026-12-31-account-security-design.md`、`docs/superpowers/specs/2027-01-01-batch10-session-rotate-claim-lua-failclosed-design.md`、`docs/superpowers/plans/2027-01-01-batch10-session-rotate-claim-lua-failclosed.md`。
- **S3 ops/monitoring/docs/tools**：`deploy/monitoring/prometheus/rules/ftl-alerts.yml`、`scripts/verify-monitoring.mjs`、`tools/conformance/src/slices/slice-16-monitoring.ts`、`tools/conformance/src/slices/slice-18-gold-room.ts`、`tools/conformance/src/slices/slice-24-ads-relief.ts`、`docs/ops/first-deploy.md`、`docs/superpowers/plans/deviation-ledger.md`（结算零头片残余登记）、`docs/superpowers/specs/2026-10-26-settle-remainder-to-winners-design.md`；本 spec、实现计划。

## 8. 审查记录

### 设计对抗审查（2027-01-01，独立 reviewer）

结论：**阻断 0 / 高 1（H1）/ 中 7（M1–M7）/ 低 6（L1–L6）**；无需再向用户追加裁决（U1/U2 已由用户 2027-01-01 裁决：`warning`+`for: 5m`；任何增量 >0 都告警、runbook 区分防御路径/回归）。全部发现已吸收修订：

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| H1 | 高 | S1「字段不匹配 ⇒ 不续期、TTL 不回升」在 `findOrCreate` 交错路径不成立：并发把记录改成另一合法 issued（仅 userId/date 变）时第 1 轮旧快照 RENEW 返回 0，第 2 轮新快照续期成功（TTL 回 900、新 date）；D6/§4.1 原把直接脚本与 findOrCreate 混写。另 ARGV[2] 取 `rec.userId` 而非调用方 userId | 已改 D2/D4/D6/§4.1：明确拆两类断言——直接脚本（旧快照 ARGV）字段失配 ⇒ 0/TTL 不变；`findOrCreate` 交错「合法 issued 字段失配」按 D4 新快照收敛（返回新 date、不得断言旧 TTL 100）；畸形/非 issued/索引改指/缺失仍 0 不续期。跨用户损坏记录沿用 `rec.userId` 快照与旧实现一致，登记边界（不改为调用方 userId、不新增行为变更）。 |
| M1 | 中 | 既有 `token.service.test.ts`「轮换：…」先 issuePair 再 rotate 后断言 `eval` 恰 1 次且首脚本 ROTATE —— 迁移后总调用 2、必红 | 已改 D10/§4.2：该用例 rotate 前 `eval.mockClear()`（或按脚本过滤），保留「rotate 恰 1 次 ROTATE」判别力。 |
| M2 | 中 | 既有 `token.service.test.ts`「Redis 故障」仍 `redis.set.mockRejectedValueOnce` 注入 issuePair —— 迁移后走 eval、必红 | 已改 D10/§4.2：迁移为 `redis.eval.mockRejectedValueOnce` 并保留 503/不返回半对断言。 |
| M3 | 中 | `auth.service.test.ts` 手机锁释放成功/失败分支 eval 组成不同（成功 ISSUE 1 + release 1；空码失败 ISSUE 0 + release 1），原方案统一写 ISSUE 1 会红 | 已改 D10/§4.2：按脚本过滤并分成功/空码失败精确计数，保留释放必发生判别力。 |
| M4 | 中 | §4.1 静态断言写 `== ARGV[1]`，脚本实际是 `~= ARGV[1]`，按字面测试必红 | 已改 §4.1/计划 Task 1：静态断言改为 `~= ARGV[1]`。 |
| M5 | 中 | D1/D2/D6 过强表述「`reused:true` 仅当成功续期」「复用恰 1 次 RENEW」与既有 NX 竞败分支（直接返回 reused 不续期）矛盾 | 已改 D1/D2/D6/§4.1：限定观察命中复用分支续期成功返回 reused；既有 NX 竞败分支原样保留（不续期/不重查快照），不纳入「恰 1 次 RENEW」断言。 |
| M6 | 中 | S3 文档遗漏 `deviation-ledger.md`「监控告警未加…另立片」残余登记；§0 把「另立片」误归 settle design §7 | 已改 §0/D13/§4.3/§6/§7：增列 ledger 结算零头片登记段并新增/计划 Task 9 同步；订正出处。 |
| M7 | 中 | S2 旧文档未纳入注记：session-sid-family `:405`「set 次数仍为 2」、account-security `:251`「set 次数=2 等」、batch10 spec/plan 中 issuePair 非原子/L7 不关闭行 | 已改 D11/§7/计划 Task 7：全部追加第十一批注记（set 次数断言迁移、登录签发/L7 已关闭，保留历史）。 |
| L1 | 低 | S2 残余措辞称孤儿键由 logout 族清理不实（未知 sid/jti）；脚本中途异常也可能已写一条会话键 | 已改 D8/§5：令牌未返回无可用令牌；孤儿键/索引成员由 TTL 或 `revokeAll`（清整索引）/TTL 清理，logout 族无法定位未知 sid/jti；保留不会留下未入索引的可存活会话键。 |
| L2 | 低 | 缺「两轮 RENEW 均 0 ⇒ 重试耗尽」有界性测试 | 已改 D6/§4.1/计划 Task 1：新增连续 2 次 RENEW 0 ⇒ 恰 2 次 RENEW eval 后 `ClaimTransientError`。 |
| L3 | 低 | `claim.service.test.ts`/`fake-currency-db.ts` 头注仍写「续期 MULTI」；`claim-lua.ts` 头注仍写第十批 | 已改 D6/§3.1.3/计划 Task 1：同步头注（watch/multi/exec 仅余通用语义测试；RENEW 归第十一批）。 |
| L4 | 低 | D13 44→45 字面量未逐文件列全；summary 建议带 `{{ $labels.game_type }}` | 已改 D12/D13/计划 Task 8：逐文件列全 `slice-16:93,119,721,772`、`slice-18:25,159,1634`、`slice-24:26,176,691,728,731`；summary 带 `{{ $labels.game_type }}`。 |
| L5 | 低 | design.md §11 实际无「登录签发四条非原子」项；first-deploy `:1172` 残余④「logout 与并发 rotate 窄窗口」为第十批已关闭的旧文 | 已改 D11/§7/计划 Task 7：§11 增补「登录签发已单段 Lua 原子化（第十一批）」说明；first-deploy 残余④标注第十批已关闭。 |
| L6 | 低 | RENEW 未校验 `EXPIRE` 返回值（理论极窄过期边界） | 已改 D2/§3.1.1/§4.1：两键 `EXPIRE` 返回值均须为 1 才返回 1，否则 0；fake/静态断言同步（`e1 == 1 and e2 == 1`）。 |

修订后进入实现计划与计划对抗审查。

### 代码审查记录（2027-01-01，独立 reviewer，范围 `dca9d8e..bc4c76e` + Minor 修复 `863d3b9`）

结论：**Critical 0 / Important 0 / Minor 4（M-1–M-4）**，已全部处置（`863d3b9`）：

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| M-1 | Minor | `2026-12-31-session-sid-family-design.md` D10 行 ③ 仍写「`issuePairAtVersion` 四条写入非原子」，缺第十一批注记（§5/:405 已补） | `863d3b9` 在 D10 ③ 追加「第十一批注记 · 本项已关闭」（单段 `ISSUE_SESSION_PAIR_LUA`；保留快照版本语义/EVAL 响应歧义等残余；真实 Lua 由 opt-in 契约/权威轮验证）。 |
| M-2 | Minor | `2026-10-11-ads-relief-design.md:123` 第十一批注记插在第十批粗体闭合前，形成连续 4 个 `*` 破坏 Markdown 粗体 | `863d3b9` 调整为第十批注记先闭合粗体、第十一批注记以普通括号文本追加，保留原文。 |
| M-3 | Minor | opt-in 真实 Redis 续期契约的 `badRaws` 缺「尾随垃圾」「非法 result 枚举」，且 userId 失配子例未再断言 TTL <=60 | `863d3b9` 补 `result:'weird'` 与尾随垃圾 JSON 样例，并在 userId 失配 eval 后补 TTL 区间断言。 |
| M-4 | Minor | `auth.service.test.ts` ISSUE fake 丢弃 `iTtl`（索引 TTL 由 token/session-store 测试兜底）；手机锁释放迁移后未再约束 eval 总次数 | `863d3b9` 在成功注册/空码失败分支分别补 `redisMock.eval` 总次数断言 2 / 1（保留按脚本精确计数）。 |

核实通过项（reviewer）：S1 `RENEW_CLAIM_LUA` 文本/参数/零点写入/EXPIRE 校验/fake 逐条一致/测试判别力/有界收敛/修复 H1/M1–M7/L1–L6；S2 `ISSUE_SESSION_PAIR_LUA`/`issueSessionPair`/严格解析/503 映射/快照版本语义与键值 TTL 语义/测试迁移保判别力/opt-in 契约；S3 规则 YAML 语法与名集/头注/计数/谓词/结构断言/非 global 断言/文档注记与全仓 44 残留审计；无越界/无弱化既有断言/tsc 通过。全量验证结果见实现计划「执行状态」。
