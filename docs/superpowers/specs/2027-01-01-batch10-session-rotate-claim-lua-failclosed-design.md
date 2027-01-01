# 第十批（非增长）：会话轮换原子化 + 广告凭证 Lua 化 + 注册/端闸冷启 fail-closed 设计（2027-01-01）

> 批次：第十批（非增长），三片独立收口：S1 会话轮换（rotate）与登出族撤销并发原子化（user-service）；S2 广告救助领取凭证条件删/条件写改用 Lua（currency-service）；S3 注册闸与端闸冷启 fail-closed（user-service + api-gateway + deploy/docs）。
> 基线 `dev` = `a3aa483`（第九批「多页签一致性/机器人水位/维护闸 break-glass」已完成；工作区干净；领先 `origin/dev`，未推送/未部署）。
> 流程：`docs/dev-process.md`（需求 → spec → 设计对抗审查 → 修订 → plan → 计划对抗审查 → TDD → 代码审查 → 全量验证 → 交付报告）。
> 本批**不做**：增长类功能、新配置键、新协议字段/错误码、DB 迁移、新 Redis 键/pub-sub 频道、admin 改动、客户端改动、conformance 被测实现改动；不改会话/登出/踢线/`mcp`/设备绑定/refresh 重放防重/`revokeAll` 版本语义、广告/救助/钱包业务规则与落序、既有维护闸语义与实现。

## 0. 背景与现状核对（以仓库实际代码为准）

### S1 会话轮换（rotate）并发残余

1. `packages/user-service/src/auth/token.service.ts#rotate` 当前顺序：verify refresh → `safeVersion` 读版本 → `DEL session:{oldRefreshJti}` 原子占用 → best-effort `SREM` 旧 refresh 索引成员 → 再读版本 → `issuePairAtVersion`（两次 `SET session:{newJti}` + `SADD session:user:{userId}` + `EXPIRE`，四条非原子）→ 再读版本复核。
2. 第八批残余（`docs/superpowers/specs/2026-12-31-session-sid-family-design.md` §5/D10③、`deviation-ledger.md` R28 第八批注记、`docs/design.md` §5.1/§11）：在 `DEL` 旧 refresh 之后、两条 `SET`/`SADD`/`EXPIRE` 完成之前的任意交错点，`logout` 的 `REVOKE_SESSION_FAMILY_LUA` 可能扫描索引漏掉尚未入索引的新 jti（或先删已写键后 rotate 再 `SADD` 成功），导致同 sid 新对在登出后存活。
3. 既有语义（必须保持）：旧 refresh 只能被一个请求占用（轮换唯一胜者）；旧 access jti 留白名单与索引至 TTL；`ver`/`mcp`/`sid`（含无 sid legacy 链）保留；`session:{jti}` 值 = `sid ?? '1'`；TTL 2h/7d 与索引 7d；Redis 故障/非法响应 ⇒ `DomainError(UPSTREAM_UNAVAILABLE)`（503/10007）；`issuePair`、`revoke`、`revokeAll`、`revokeFamily`、`sessionState`、`isActive` 与 `AuthService.logout` 不改。

### S2 广告救助凭证条件删/条件写残余（N131）

1. `packages/currency-service/src/ads/claim.service.ts`：
   - `conditionalDelIdx(userId, observed)`：`WATCH idx → GET → 当前值 === 观察值 ⇒ MULTI DEL EXEC；否则 UNWATCH`；
   - `markDone(nonce, result)`：`WATCH rec → GET（readRecord）→ 仅 issued ⇒ MULTI [SET rec done EX 172800, DEL idx] EXEC；否则 UNWATCH`。
2. `deviation-ledger.md` N131（规格 v1.2 已允许 Lua 等价物）：ioredis `WATCH` 为连接级而 `redis.module` 单连接 ⇒ 同实例并发请求交错时事务可能基于他方已改的键提交，条件删退化为非条件删（同用户瞬时双凭证 + 记录 A 失索引；金钱面由 `actionId` 台账幂等兜底，仍登记为残余）。
3. 既有语义（必须保持）：键名 `relief:claim:{nonce}` / `relief:claim:u:{userId}`、记录 JSON 形状/字段顺序（`userId,date,state,result?`）、TTL 900/172800；仅当索引当前值 === 观察值才删；仅当记录存在且合法且 `state==='issued'` 才写 done（EX 172800）并同段删索引；不存在/已终态/竞败/畸形记录 ⇒ 幂等 no-op、不覆盖胜者 `result`、不抛错；`findOrCreate` 恢复/重试/NX 补偿/返回语义不变；落序（账本先行、`granted` 计数时点）、指标不变；故障统一 `ClaimTransientError`（外层 GET 503 / 回调 5xx）。

### S3 注册闸/端闸冷启 fail-open

1. `packages/user-service/src/config/config-cache.service.ts#registerEnabled()`：`snapshot?.['auth.registerEnabled']?.value` 是 boolean 用之，否则 `true`。快照 `null`（冷启 config-service 不可达）时即使应急 `auth.registerEnabled=false` 也返回 `true`（注册被放行）。第九批已登记「注册闸/其他服务仍按各自快照默认」残余。
2. `packages/api-gateway/src/auth/client-gate.service.ts#allows(platform)`：`snapshotOrNull() === null` ⇒ `true`；否则 `snap[key]?.value !== false`。冷启快照不可达时应急 `client.appEnabled`/`client.h5Enabled=false` 被绕过；HTTP `ClientGateMiddleware` 与 WS 握手共用该服务。
3. 第九批已为维护闸提供同族模式：`SITE_MAINTENANCE_FAIL_CLOSED`（严格解析、仅快照 `null` 且真值时按维护拦截、有快照以快照为准、last-good 忽略 env、启动/5s 限频状态 warn、compose/k8s 空默认透传 + `configMapKeyRef(optional: true)`、playbook、`design.md` §2.3 表与 `design-md-ai-rollout.gate.test.ts` `NEW_ENVS`）。

---

## 1. 目标与范围

### 1.1 做

| 片 | 内容 |
|---|---|
| S1 rotate 原子化 | `session-store.ts` 新增 `ROTATE_SESSION_LUA` + `rotateSession(redis, params)`（严格响应解析）；脚本内原子完成「版本校验/失配清理 → `DEL` 占用旧 refresh → `SREM` 旧 refresh → `SADD` 新 access/refresh → `EXPIRE` 索引 → 两条 `SET session:{newJti}`（值=sid 或 `'1'`，TTL 2h/7d）」。`TokenService.rotate` 应用层 verify → 生成/签名新对（保留 `ver`/`mcp`/`sid`，legacy 仍无 sid 写 `'1'`）→ 单次 `rotateSession`；`expired` ⇒ `TOKEN_EXPIRED`；`ok` ⇒ 返回新对；任何 Redis/脚本/响应异常 ⇒ 503。`issuePair`/`revoke`/`revokeAll`/`revokeFamily`/`sessionState`/`isActive`/`AuthService.logout` 与键面/TTL 不变；移除因原子化而不可达的私有 helper（`safeVersion`/`cleanupClaims`/`cleanupNewPair`，失败语义保留在 Lua/应用层）。 |
| S1 测试与文档 | fake Redis 模拟 `ROTATE_SESSION_LUA` 真实语义；补版本失配清理、`revokeAll` 前/后、`logout` 族撤销前/后与接口层交错、双轮换唯一胜者、legacy/`mcp`/`ver`/`sid`、响应异常/响应丢失、严格解析；opt-in 真实 Redis 契约（`REDIS_CONTRACT_URL`）验证真实 Lua；同步 R28/`session-sid-family` spec 残余注记（关闭 rotate 交错残余，保留历史）。 |
| S2 凭证 Lua 化 | `claim.service.ts`：`conditionalDelIdx` 改 `CONDITIONAL_DEL_CLAIM_INDEX_LUA`（`GET==ARGV[1] ⇒ DEL`，严格解析 0/1）；`markDone` 改为 `readRecord` 预读 + `MARK_CLAIM_DONE_LUA`（Lua 内 `GET` + `cjson` 形状/state/字段匹配校验后 `SET done EX ttl` + `DEL idx`，返回 0/1，严格解析）。移除 `WATCH`/`MULTI` 依赖；键名/值/TTL/返回语义/指标/落序不变；故障仍 `ClaimTransientError`。 |
| S2 测试与文档 | 扩展 `FakeRedis` 支持 `eval`（按脚本常量精确识别、原子同步执行、支持失败注入/交错注入/调用记录）；补并发交错负例（旧观察值 vs 新胜者索引、重复 markDone、记录缺失/非 issued/畸形、竞败不覆盖 result、同实例并发请求面、TTL/脚本失败、Redis 错误、严格响应解析）；保留既有用例判别力（机制断言由 WATCH/EXEC 改为 eval 脚本）；新增 opt-in 真实 Redis 契约；更新 N131 与广告/救助 spec 注记（残余关闭，真实 Redis 验证边界）。 |
| S3 注册闸 fail-closed | 新增 env `AUTH_REGISTER_FAIL_CLOSED`（严格解析同第九批）：user-service `ConfigCacheService` 构造时读取；`snapshot === null` 且真值 ⇒ `registerEnabled()` 返回 `false`（`AuthService.register` 既有 11008/403 路径、零副作用；启动/5s 限频状态 warn 首次必打、不回显值）；拿到快照后以快照为准（`true`/`false`/缺键/坏值按既有口径，完全忽略 env）；有 last-good 快照忽略 env；env 未设/空串/非法 ⇒ 既有行为完全不变；不改其他 getter/其他服务副本。 |
| S3 端闸 fail-closed | 新增 env `CLIENT_GATE_FAIL_CLOSED`（统一覆盖 app/h5 两键；同一严格解析）：api-gateway `ClientGateService` 构造时读取；`snapshotOrNull() === null` 且真值 ⇒ `allows(app|h5)` 返回 `false`（HTTP 中间件既有 403/10008 + 计数 + blocked warn；WS 握手既有拒 10008；未识别桶与豁免不变；启动/5s 限频状态 warn 首次必打、不回显值）；拿到快照后以快照为准；env 未设/空串/非法 ⇒ 既有行为不变。抽取 api-gateway 内共享 `fail-closed-env.ts`，`SiteGateService` 复用同一解析（`BREAK_GLASS_ENV`/`parseBreakGlassEnv`/`MAINTENANCE_WARN_INTERVAL_MS` 导出与行为不变）。 |
| S3 部署与文档 | `docker-compose.yml` user-service 与 api-gateway 各增空默认透传行；`k8s/base/configmap.yaml` 增空默认键；`k8s/base/user-service.yaml`/`api-gateway.yaml` 以 `configMapKeyRef(optional: true)` 注入；`emergency-playbook.md` 补两闸 break-glass 的设置/验证/摘除/风险（compose 与 k3s 两链）；`design.md` §2.3 表 + §5.1/§7.1/§7.2/§11 残余收窄；`design-md-ai-rollout.gate.test.ts` `NEW_ENVS` 增两项；`2026-12-26-emergency-kill-switch-design.md`、第九批 spec、台账紧急止血片注记收窄；本 spec 与实现计划入库。 |

### 1.2 不做（并登记）

- 不新增配置键、协议错误码/字段、DB 迁移、新 Redis 键/pub-sub 频道、成长类功能、admin 改动、客户端改动、conformance 被测实现改动（本批不改 conformance 源码）。
- 不改 `issuePairAtVersion` 的签发写入方式（仅登录新会话；logout 族撤销按 sid 匹配不会误伤新 sid；其非原子性不属于本批登记残余）；不改 `AuthService.logout`/网关踢线/事件载荷/`mcp`/设备绑定/`revokeAll` 版本语义；不改 `token.service.ts`/`session-store.ts` 之外的 user-service 会话生产代码。
- 不改 `ad-callback.service.ts`/钱包/救助裁决/账本/指标/`actionId` 幂等/客户端；不改广告/救助业务规则；`claim.service.ts` 及纯脚本常量模块之外的 currency-service 生产代码不改。
- 不把两个新 env 当安全边界；不改既有维护闸语义；不覆盖边缘直连面；不改非快照 `null` 时的既有 fail-open 语义；不改 `ConfigCacheService` 其他 getter 或其他服务副本（payment/currency）。
- 不推送、不部署、不打 tag、不合并 `master`。

---

## 2. 方案对比与决策

### 2.1 S1 rotate 原子化方案

| 方案 | 内容 | 代价/风险 | 结论 |
|---|---|---|---|
| **①（采用）：单段 Lua `ROTATE_SESSION_LUA`** | 应用层先生成/签名新对；脚本内原子执行版本校验/失配清理、`DEL` 占用旧 refresh、`SREM` 旧 refresh、`SADD`/`EXPIRE` 索引、两条 `SET` 新会话键；返回 `{'ok'}` / `{'expired'}` / `{'invalid-version'}` / `{'invalid-state'}`（严格解析）。 | 需要严格响应解析与脚本内失败顺序设计；真实 Lua 由 opt-in 契约与权威轮验证（本机无 Redis skip）。 | **采用**：一次性关闭「`DEL` 后至 `SET`+`SADD`/`EXPIRE` 完成前」交错窗口；与 `logout` 族 Lua/`revokeAll` Lua 在 Redis 内完全串行化；不新增键/锁/版本语义。 |
| ② 保留多步仅重排（先写新对再占用旧 refresh / 先 SADD 再 SET 等） | 调整命令顺序缩小窗口。 | 旧 refresh 占用仍是唯一胜者判据，必须先 `DEL`；`SET`/`SADD`/`EXPIRE` 之间仍有让出点，无法消除与 `logout` 族扫描的竞态；只能登记残余。 | 不采用。 |
| ③ 新增锁/事务键或 per-session 版本 | 分布式锁或新 Redis 键。 | 违背不新增 Redis 键；锁故障与 TTL 复杂化；多余。 | 不采用。 |

### 2.2 S2 凭证条件操作方案

| 方案 | 内容 | 代价/风险 | 结论 |
|---|---|---|---|
| **①（采用）：两处各一段 Lua（规格允许的 Lua 等价物）** | `conditionalDelIdx`：`GET==observed ⇒ DEL`；`markDone`：Node 预读校验/构造 done JSON，Lua 内 `GET` + `cjson` 形状/state/字段匹配 + `SET done EX ttl` + `DEL idx`（原子）。 | 需在 Lua 中复刻 `isClaimRecord` 形状校验；两段脚本需严格响应解析与 opt-in 真实 Redis 验证。 | **采用**：单段脚本在 Redis 内原子、不受连接级 WATCH 干扰；严格保持既有键值/TTL/语义；关闭 N131 残余。 |
| ② 保留 WATCH/MULTI（仅文档登记） | 不改实现。 | N131 残余持续：单连接交错下条件删退化；本批目标即关闭该残余。 | 不采用。 |
| ③ `markDone` 单脚本内 `cjson.encode` 组装 done JSON | 省去预读一次。 | `cjson` 编码字段顺序/转义/数字格式与 `JSON.stringify` 可能不同，记录值形态漂移；预读 + 字段匹配守卫已足够原子（Lua 内仍校验当前状态）。 | 不采用。 |

### 2.3 S3 命名与粒度

| 方案 | 内容 | 代价/风险 | 结论 |
|---|---|---|---|
| **①（采用）：`AUTH_REGISTER_FAIL_CLOSED` + `CLIENT_GATE_FAIL_CLOSED`（统一覆盖 app/h5）** | 沿用第九批 `*_FAIL_CLOSED` 同族命名与严格解析/快照优先语义；端闸一个 env 同时兜底 `client.appEnabled`/`client.h5Enabled` 两键。 | 冷启快照 `null` 窗口内若设置端闸 env，则 app 与 h5 同时被拒（即使应急只关了其中一端），窗口仅到快照到达；文档/playbook 写明。 | **采用**：与第九批最小变更一致、零新增配置键；端闸两键同为「应急关端」场景，冷启保护窗口短。 |
| ② 端闸 per-platform 拆两 env（`CLIENT_APP_FAIL_CLOSED`/`CLIENT_H5_FAIL_CLOSED`） | 按端分别兜底。 | 多两个 env、部署/文档/表/闸增项；冷启窗口短暂，收益有限。 | 不采用（若设计对抗审查认为属产品/安全策略裁决，则列为决策点交用户拍板）。 |
| ③ force-on 无条件强制关闭 | env 存在即拦截。 | 快照恢复也不能自动解除，需重启摘 env；与第九批「配置为权威、env 仅冷启兜底」冲突。 | 不采用。 |

### 2.4 决策表

| # | 片 | 决策 | 理由/边界 |
|---|---|---|---|
| **D1** | S1 | **`ROTATE_SESSION_LUA` 与 `rotateSession` 形态**：`session-store.ts` 导出 `ROTATE_SESSION_LUA`、`RotateSessionResult = 'ok' \| 'expired'`、`RotateSessionParams` 与 `rotateSession(redis, params)`（`redis: Pick<Redis,'eval'>`）。调用 `eval(ROTATE_SESSION_LUA, 5, KEYS..., ARGV...)`：KEYS = `[session:{oldRefreshJti}`, `session:{newAccessJti}`, `session:{newRefreshJti}`, `session:user:{userId}`, `session:user:{userId}:ver]`；ARGV = `[oldRefreshJti, expectedVersionArg, newAccessJti, newRefreshJti, sessionValue, accessTtl, refreshTtl, indexTtl]`。`expectedVersionArg` 为安全非负整数十进制串，否则传 `''`（视为版本失配）。脚本返回单元素数组状态：`{'ok'}`/`{'expired'}`/`{'invalid-version'}`/`{'invalid-state'}`；`rotateSession` 严格解析（非数组/长度≠1/非 string/未知值 ⇒ 抛 `Error('invalid rotate session response')`；`invalid-version` ⇒ 抛 `Error('invalid session version')`；`invalid-state` ⇒ 抛 `Error('invalid rotate session state')`；`ok`/`expired` 返回结果）。`eval` 异常原样上抛由 TokenService 映射 503。 | 键全部显式 `KEYS`；与既有 `REVOKE_ALL_SESSIONS_LUA` 同为单实例多键 EVAL（服务不跑 Redis Cluster）。脚本返回字符串状态便于严格解析与 503 映射；不返回计数避免漂移。 |
| **D2** | S1 | **Lua 语义与顺序**：① 读 `GET KEYS[5]`（缺键按 `'0'`）；非 `/^\d+$/` 或 > `9007199254740991` ⇒ 返回 `{'invalid-version'}`（**不写任何键**）。② 若期望版本参数不合法或数值 != 当前版本 ⇒ **失配清理**：`DEL KEYS[1]` + `SREM KEYS[4] ARGV[1]`，返回 `{'expired'}`（不写新键；与旧 `cleanupClaims` 一致）。③ 预检 `TYPE KEYS[4]` 为 `set` 或 `none`，否则返回 `{'invalid-state'}`（不写任何键）。④ `DEL KEYS[1]`，返回值 ≠ 1 ⇒ 返回 `{'expired'}`（旧 refresh 已被占用/不存在）。⑤ 顺序：`SREM KEYS[4] ARGV[1]` → `SADD KEYS[4] ARGV[3] ARGV[4]` → `EXPIRE KEYS[4] ARGV[8]` → `SET KEYS[2] ARGV[5] EX ARGV[6]` → `SET KEYS[3] ARGV[5] EX ARGV[7]` → 返回 `{'ok'}`。**索引先于会话键写入**：若脚本中途因 OOM/异常中断，最坏为「旧 refresh 已消费、索引含无会话键的 jti、无新令牌可用」（fail-closed 503，客户端重登），不会出现「新会话键已写而未入索引」的可存活新对。不触碰旧 access jti、不触碰版本键（不 INCR）。 | 单段脚本内无让出点：版本在脚本执行期间不会变化，因此版本只需入口校验一次（原 DEL 后/签发后两次复核在原子脚本内恒等，移除），`revokeAll` 在脚本前 ⇒ 版本失配拒绝；在脚本后 ⇒ 新 jti 已入索引被删除且版本递增使新令牌过期。`logout` 族 Lua 在脚本前 ⇒ 旧 refresh 已删、`DEL` 得 0 拒绝；在脚本后 ⇒ 新 jti 已入索引且值=sid 被同族删除。 |
| **D3** | S1 | **`TokenService.rotate` 重写**：`verify(refreshToken,'refresh')`（失败同既有返回 `{ok:false, code}`）→ `expectedVer = claims.ver ?? 0`；`familySid = normalizeSid(claims.sid)`；`user = {id: claims.sub, phone: claims.phone, mustChangePassword: claims.mcp === true}`；`sign` 新 access/refresh（TTL 2h/7d，`ver: expectedVer`，`sid: familySid`，`mcp` 仅 true 写入，jti 由 `sign` 生成）；构造 `sessionValue = familySid ?? '1'` 与参数调 `rotateSession`（异常 ⇒ `DomainError(UPSTREAM_UNAVAILABLE)`）；`expired` ⇒ `{ok:false, code: ErrCode.TOKEN_EXPIRED}`；`ok` ⇒ `{ok:true, userId: claims.sub, pair}`。移除 `safeVersion`/`cleanupClaims`/`cleanupNewPair` 三个私有 helper（新流程不再调用，保留会触发未使用检查；其失败语义由 Lua 与上游异常映射承担）。`issuePair`/`issuePairAtVersion`/`sign`/`revoke`/`revokeAll`/`revokeFamily`/`sessionState`/`isActive`/`currentVersion` 保持；头注同步。 | 新令牌在调用 Redis 前签名：`expired` 时仅丢弃内存令牌，不写任何键（与旧版签发后才可能失配不同；`ok` 返回与写入一致）。`claims.ver` 非法类型时旧实现必然失配并清理；新实现把非安全整数/负数编码为 `''` 由脚本走失配清理分支，行为等价。Redis 故障/非法响应/`invalid-state` 统一 503；**EVAL 响应歧义**：脚本已执行但响应丢失/超时 ⇒ 503，旧 refresh 已消费且新对已写入/入索引但未返回客户端（新对仍可被 `logout` 族/`revokeAll` 撤；客户端重试旧 refresh 得 `TOKEN_EXPIRED`，需重新登录）；若脚本未执行 ⇒ 旧 refresh 保留，重试可成功。 |
| **D4** | S1 | **兼容语义与键面不变**：`session:{jti}` 值 = `sid ?? '1'`（legacy 无 sid refresh 轮换后新对无 sid 且值 `'1'`）；TTL 2h/7d；索引 7d；旧 access 保留；旧 refresh 删除+`SREM`；新 access/refresh 加入索引；`ver`/`mcp`/`sid` 保留；双轮换仅一个 `DEL` 得 1；refresh 重放得 `TOKEN_EXPIRED`；`revokeAll`/`revokeFamily`/`revoke`/`sessionState`/`isActive` 逻辑不改。 | 不新增 Redis 键、不迁移、不改登录签发（issuePair 仍四条写入）；旧令牌/legacy 行为与第八批一致。 |
| **D5** | S1 | **测试与真实 Redis 边界**：fake Redis 以同步 JS 分支真实模拟 `ROTATE_SESSION_LUA`（版本校验、失配清理、`TYPE` 检查、`DEL` 占用、`SREM`/`SADD`/`EXPIRE`、`SET EX`、索引/键值/TTL 状态、返回状态）；既有测试中绑定多命令实现的断言（`set` 调用次数、`del` 拒绝注入、三连 `get` 版本竞态）按新实现改为等价或更强状态/单次 `eval` 断言并说明（不弱化语义）。新增 `session-store.test.ts`（脚本文本、参数、严格解析、fake 双序语义）与 `session-store.redis-contract.test.ts`（opt-in 真实 Lua：成功轮换/失配清理/旧 refresh 重放/legacy/索引与 TTL/`revokeAll` 前后/`logout` 族前后/`invalid-version`/`invalid-state`）；`token.service.test.ts`（唯一胜者、版本失配、legacy、`mcp`/`ver`/`sid`、单次 `eval` 原子性结构断言、Redis 错误/非法响应/响应丢失 503、`revokeAll` 前/后）；`auth.service.test.ts`（logout↔rotate 两串行序与接口层交错：先 rotate 后 logout 同族新对全删；先 logout 后 rotate 旧 refresh `DEL` 得 0 拒绝且无新键；双轮换唯一胜者）。本机无 `REDIS_CONTRACT_URL` 时契约 skip 并登记。 | fake 不执行真实 Lua 文本（仅模拟预期语义）；真实脚本由 opt-in 契约与有 Redis 环境/权威轮验证。 |
| **D6** | S1 | **文档注记**：`deviation-ledger.md` R28 追加第十批注记（**关闭** logout↔rotate 交错窗口残余；保留 legacy/索引丢失/EVAL 响应歧义/多页签/边界输入等残余）；`2026-12-31-session-sid-family-design.md` §5「并发残余」与 D10③ 追加第十批注记（收窄/关闭，保留历史）；`docs/design.md` §5.1/§11 对应残余措辞更新。 | 保留历史、诚实标注真实 Redis 验证边界。 |
| **D7** | S2 | **`conditionalDelIdx` Lua 化**：`src/ads/claim-lua.ts` 新增纯常量模块导出 `CONDITIONAL_DEL_CLAIM_INDEX_LUA` 与 `MARK_CLAIM_DONE_LUA`（`claim.service.ts` 导入并 re-export，测试 helper 也可无装饰器副作用地导入）。`conditionalDelIdx`：`eval(CONDITIONAL_DEL_CLAIM_INDEX_LUA, 1, idxKey(userId), observed)`；脚本 `if GET KEYS[1] == ARGV[1] then return DEL KEYS[1] end return 0`。严格解析 helper：只接受数字 `0/1` 或数字字符串 `'0'/'1'`（安全整数且 ∈ {0,1}；前导零/负数/小数/非数字/其它值/非数组标量 ⇒ 抛 `Error('invalid claim script response')`，由 `findOrCreate` 外层 catch 包成 `ClaimTransientError`）。移除 `watch`/`unwatch` 调用。 | 条件删语义逐字保留；单段脚本在 Redis 内原子；同实例并发不会误删新胜者索引；纯常量模块避免测试 helper 引入 Nest 装饰器副作用。 |
| **D8** | S2 | **`markDone` Lua 化**：先 `readRecord(nonce)`（与既有同实现；`null`/非 `issued`/畸形 ⇒ 直接返回，不调用 `eval`、不建键、不抛错）；构造 `doneJson = JSON.stringify({userId: rec.userId, date: rec.date, state:'done', result})`（字段与顺序同既有）；调用 `eval(MARK_CLAIM_DONE_LUA, 2, recKey(nonce), idxKey(rec.userId), doneJson, rec.userId, rec.date, String(RELIEF_CLAIM_DONE_TTL_SECONDS))`。Lua：`raw = GET KEYS[1]`；不存在 ⇒ 0；`pcall(cjson.decode, raw)` 失败或非 table ⇒ 0；校验 `userId`/`date` 为 string、`state == 'issued'`、`result` 为空或 `granted|replayed|disabled|balance_ok`、且与 `ARGV[2]`/`ARGV[3]` 相等（复刻 `isClaimRecord` + 预读快照匹配；不等 ⇒ 0）；否则 `SET KEYS[1] ARGV[1] EX ARGV[4]` + `DEL KEYS[2]` + 返回 1。响应严格解析 0/1（错误消息同 `invalid claim script response`），0 为幂等 no-op；异常/非法响应/Redis 故障 ⇒ `ClaimTransientError`。移除 `watch`/`unwatch`/`multi`/`exec` 调用。 | 竞争回调在预读后写入 done：Lua 见 `state != 'issued'` 返回 0，不覆盖胜者 `result`、不删索引；记录被改成另一 issued（不同 userId/date）返回 0；畸形/缺失不建键；同段脚本原子完成 done+删索引。不新增键/配置/指标；`read()`/`findOrCreate` 其余逻辑不变。 |
| **D9** | S2 | **测试与真实 Redis 边界**：扩展 `test/helpers/fake-currency-db.ts` 的 `FakeRedis`：新增 `eval(script, numKeys, ...args)`（`FakeRedisOp` 增 `'eval'`；按导入的 `claim-lua.ts` 常量精确识别两段脚本，未识别 ⇒ 当场抛；同步原子执行真实语义（`GET` 比较、`DEL`、TTL 清理、JSON 校验、`SET EX`、字段匹配）；`failKeys` 命中 `KEYS` 抛错；`injectBefore('eval', fn)` 在执行前注入对手操作）。既有 `claim.service.test.ts` 用例保持语义并迁移机制断言（`watch/exec` → `eval` 对应脚本；交错二注入点 `exec` → `eval`；并发竞败注入点同步）；补旧观察值 vs 新胜者索引、重复 markDone、缺失/非 issued/畸形、竞败不覆盖 result、TTL/EX、脚本失败不落、Redis 错误、严格响应负例（`null`/`''`/`2`/`-1`/`1.5`/`'01'`/对象等）、同实例并发请求面（多 `ClaimService` 共享同一 fake：并发 `findOrCreate` 收敛单 nonce/无双凭证/无孤儿；并发 `markDone` 两 result 仅一个胜出且索引删除）。新增 `test/claim.service.redis-contract.test.ts`（opt-in `REDIS_CONTRACT_URL`：真实 Lua 执行条件删等/不等/缺失、markDone issued→done EX 172800+删索引/非 issued/缺失/畸形/并发 result 保胜者/二次 no-op）。 | fake 仅模拟语义；真实 Lua 由 opt-in 契约验证（无 Redis skip 并登记）。不改 `ad-callback.test.ts` 等既有断言判别力；若新增 `eval` 调用影响 `relief.test.ts` 对 `calls` 的过滤断言，仅同步过滤口径不弱化。 |
| **D10** | S2 | **文档注记**：`deviation-ledger.md` N131 追加第十批注记（**残余关闭**：`conditionalDelIdx`/`markDone` 改为 Lua 等价物，单连接 WATCH 交错退化不再存在；保留历史；真实 Redis 由 opt-in 契约与权威轮验证）；`2026-10-11-ads-relief-spec.md` §2.6 两处「WATCH/MULTI 或 Lua 等价物」与并发双投注记、`2026-10-11-ads-relief-design.md` 相关注记追加第十批说明（保留历史）。 | 文档与实现一致；不新增配置键/协议字段/迁移/Redis 键。 |
| **D11** | S3 | **严格 env 解析共享口径**：`parse(raw)`: `undefined/null/''` ⇒ `{enabled:false, invalid:false}`；`raw.trim().toLowerCase()` ∈ `{'1','true'}` ⇒ `{enabled:true, invalid:false}`；其余非空（含纯空白/`'0'`/`'false'`/`'on'`/`'yes'`/`'2'`/非法串）⇒ `{enabled:false, invalid:true}`。api-gateway 新增 `src/auth/fail-closed-env.ts` 导出 `parseFailClosedEnv` 与 `FAIL_CLOSED_WARN_INTERVAL_MS = 5_000`；`site-gate.service.ts` 改为复用（保留 `BREAK_GLASS_ENV`、`MAINTENANCE_WARN_INTERVAL_MS`、`parseBreakGlassEnv`、`BreakGlassEnvParse` 导出与既有行为/测试）；user-service 本地同式解析（不跨服务 import、不改 `packages/shared`）。 | 与第九批同族；避免跨服务耦合同步；不改变既有维护闸行为与日志文本。 |
| **D12** | S3 | **注册闸 fail-closed**：user-service `config-cache.service.ts` 新增 `REGISTER_FAIL_CLOSED_ENV = 'AUTH_REGISTER_FAIL_CLOSED'`、`REGISTER_FAIL_CLOSED_WARN_INTERVAL_MS = 5_000`、`parseRegisterFailClosedEnv`。`ConfigCacheService` 构造时读取一次 env：`invalid` ⇒ `logger.warn('AUTH_REGISTER_FAIL_CLOSED ignored: value is not one of 1|true (break-glass disabled)')`（不回显值）；`enabled` ⇒ `logger.warn('auth register break-glass enabled: AUTH_REGISTER_FAIL_CLOSED=on (blocks only while config snapshot is unavailable)')`；未设/空串不记。`registerEnabled()`：`this.snapshot === null` 时若 `registerFailClosed` 为真 ⇒ 限频 5s（`lastRegisterBreakGlassWarnAt = -Infinity`，`Date.now()`）状态 warn `auth register break-glass active: config snapshot unavailable — blocking registration (AUTH_REGISTER_FAIL_CLOSED)` 并返回 `false`，否则返回 `true`；`snapshot !== null` 时完全按既有 `typeof value === 'boolean' ? value : true`（忽略 env；`false`/`true`/缺键/坏值均按快照）。`AuthService.register` 不改（`registerEnabled()` 为 false 时既有先于密码策略/手机锁/查重/发币/落库的 11008/403 路径，`userRegistrationFailuresTotal{reason:'register_disabled'}` 计数不变）。其他 getter 与其他服务副本不改。 | 关闭「应急关心注册 × config-service 不可达 × 新 Pod 冷启」fail-open；快照到达自动解除；有 last-good 忽略 env；env 未设零回归。 |
| **D13** | S3 | **端闸 fail-closed**：api-gateway `client-gate.service.ts` 新增 `CLIENT_GATE_FAIL_CLOSED_ENV = 'CLIENT_GATE_FAIL_CLOSED'` 与 `parseClientGateFailClosedEnv`（复用 `parseFailClosedEnv`）。`ClientGateService` 增 `Logger` 与 `failClosed`/`lastBreakGlassWarnAt = -Infinity`：构造 warn 文案 `CLIENT_GATE_FAIL_CLOSED ignored: value is not one of 1|true (break-glass disabled)` / `client gate break-glass enabled: CLIENT_GATE_FAIL_CLOSED=on (rejects app/h5 only while config snapshot is unavailable)`；`allows(platform)`：`snap = cache.snapshotOrNull()`；`snap === null` 时若 `failClosed` ⇒ 限频 5s 状态 warn `client gate break-glass active: config snapshot unavailable — rejecting app/h5 (CLIENT_GATE_FAIL_CLOSED)` 并返回 `false`，否则返回 `true`；`snap !== null` 时既有 `snap[KEY_BY_PLATFORM[platform]]?.value !== false`（忽略 env）。`ClientGateMiddleware` 与 `ProxyGateway` 调用点/豁免/未识别桶/10008 帧/计数/blocked warn 逐字不改。 | 关闭「应急关端 × 冷启快照不可用」fail-open；HTTP/WS 同一判定统一生效；快照到达恢复；未识别端/豁免不变。 |
| **D14** | S3 | **部署通道**：`docker-compose.yml` user-service `environment` 增 `- AUTH_REGISTER_FAIL_CLOSED=${AUTH_REGISTER_FAIL_CLOSED:-}`；api-gateway `environment` 增 `- CLIENT_GATE_FAIL_CLOSED=${CLIENT_GATE_FAIL_CLOSED:-}`（空默认透传）；`k8s/base/configmap.yaml` 增 `AUTH_REGISTER_FAIL_CLOSED: ""`、`CLIENT_GATE_FAIL_CLOSED: ""`；`k8s/base/user-service.yaml`、`k8s/base/api-gateway.yaml` 各增对应 `configMapKeyRef(optional: true)` 注入；`node scripts/verify-k8s-manifests.mjs` 通过。 | 与第九批 S3 同构；compose 固定枚举必须显式透传；k3s 重放清单回落空默认（playbook 写明）。 |
| **D15** | S3 | **文档与机械闸**：`docs/design.md` §2.3 环境变量表增两行（`AUTH_REGISTER_FAIL_CLOSED` 仅 user-service；`CLIENT_GATE_FAIL_CLOSED` 仅 api-gateway），§5.1 客户端/端闸与注册残余收窄，§7.1 增/并「注册闸与端闸冷启 break-glass」说明，§7.2 注册闸说明，§11 残余注记收窄；`packages/shared/test/design-md-ai-rollout.gate.test.ts` `NEW_ENVS` 增两项；`docs/ops/emergency-playbook.md` 速查表/边界/新增「注册闸 break-glass（AUTH_REGISTER_FAIL_CLOSED）」「端闸 break-glass（CLIENT_GATE_FAIL_CLOSED）」设置/验证/摘除/风险（compose 与 k3s 两链，含 k3s 重放覆盖）；`docs/ops/first-deploy.md` 环境变量/运维注记补引用；`2026-12-26-emergency-kill-switch-design.md` §1.2/§7/§8 残余与第九批 spec §5 S3「注册闸仍按快照默认」注记追加第十批收窄（保留历史）；`deviation-ledger.md` 紧急止血片注记追加第十批。 | 文档与实现一致；不新增配置键/协议/错误码；保留历史。 |
| **D16** | S3 | **测试**：api-gateway：严格解析表驱动（`fail-closed-env.test.ts` + `site-gate.test.ts` 保持）；`ClientGateService` 环境矩阵（未设/空串/非法+null、真值+null、last-good 快照 true/false/坏值/键缺优先、snapshot 切换、env 真值下快照为 false/true 时按快照；启动/active warn 首次必打 `Date.now()=0`、5s 限频、不泄值）；`ClientGateMiddleware`（env 真值+快照 null ⇒ app/h5 403/10008+blocked 计数+warn、未识别端与豁免放行；快照 false/true 优先；env 未设回归）；WS 握手（真实 `ClientGateService` + 假 cache：env 真值+快照 null ⇒ app/h5 拒 10008（`system.error` 帧+`disconnect(true)`、零验签/下游）、未识别端放行、快照 false/true 优先、env 未设+null 放行回归）。user-service：`config-cache.test.ts` 环境矩阵 + warn 判别；`auth.service.test.ts` 集成（真实 `ConfigCacheService`：env 真值+快照 null ⇒ `register` 11008/403 且零手机锁/查库/货币/落库；env 未设+null 既有放行；env 真值+快照显式 true/false 优先）。所有 env 测试先设再构造、`afterEach`/`finally` 还原 `process.env`、Logger sink 还原；既有测试在 env 未设时保持绿且日志计数断言不受影响。 | 覆盖严格解析、快照优先、last-good、warn 限频/不泄值、HTTP/WS 两路径、真实注册闸集成与测试隔离。 |

---

## 3. 实现设计

### 3.1 S1 user-service

#### 3.1.1 `src/auth/session-store.ts`

新增：

```ts
export type RotateSessionResult = 'ok' | 'expired';

export interface RotateSessionParams {
  userId: string;
  oldRefreshJti: string;
  /** 旧 refresh 令牌 claims.ver ?? 0；非安全非负整数按版本失配处理。 */
  expectedVersion: number;
  newAccessJti: string;
  newRefreshJti: string;
  /** session:{jti} 的值：会话族 sid，legacy 为 '1'。 */
  sessionValue: string;
  accessTtl: number;
  refreshTtl: number;
  indexTtl: number;
}

export const ROTATE_SESSION_LUA = `
local rawVer = redis.call('GET', KEYS[5])
if not rawVer then rawVer = '0' end
if type(rawVer) ~= 'string' or not string.match(rawVer, '^%d+$') then
  return { 'invalid-version' }
end
local curVer = tonumber(rawVer)
if not curVer or curVer > 9007199254740991 then
  return { 'invalid-version' }
end
local expArg = ARGV[2]
local expOk = expArg ~= '' and string.match(expArg, '^%d+$') ~= nil
local expVer = nil
if expOk then
  expVer = tonumber(expArg)
  if not expVer or expVer > 9007199254740991 then
    expOk = false
  end
end
if not expOk or curVer ~= expVer then
  redis.call('DEL', KEYS[1])
  redis.call('SREM', KEYS[4], ARGV[1])
  return { 'expired' }
end
local idxType = redis.call('TYPE', KEYS[4])
local idxTypeName = idxType.ok or idxType
if idxTypeName ~= 'set' and idxTypeName ~= 'none' then
  return { 'invalid-state' }
end
if redis.call('DEL', KEYS[1]) ~= 1 then
  return { 'expired' }
end
redis.call('SREM', KEYS[4], ARGV[1])
redis.call('SADD', KEYS[4], ARGV[3], ARGV[4])
redis.call('EXPIRE', KEYS[4], ARGV[8])
redis.call('SET', KEYS[2], ARGV[5], 'EX', ARGV[6])
redis.call('SET', KEYS[3], ARGV[5], 'EX', ARGV[7])
return { 'ok' }
`;

export async function rotateSession(
  redis: Pick<Redis, 'eval'>,
  params: RotateSessionParams,
): Promise<RotateSessionResult> {
  const expectedArg =
    typeof params.expectedVersion === 'number' &&
    Number.isSafeInteger(params.expectedVersion) &&
    params.expectedVersion >= 0
      ? String(params.expectedVersion)
      : '';
  const raw = await redis.eval(
    ROTATE_SESSION_LUA,
    5,
    sessionKey(params.oldRefreshJti),
    sessionKey(params.newAccessJti),
    sessionKey(params.newRefreshJti),
    sessionIndexKey(params.userId),
    sessionVersionKey(params.userId),
    params.oldRefreshJti,
    expectedArg,
    params.newAccessJti,
    params.newRefreshJti,
    params.sessionValue,
    String(params.accessTtl),
    String(params.refreshTtl),
    String(params.indexTtl),
  );
  if (!Array.isArray(raw) || raw.length !== 1 || typeof raw[0] !== 'string') {
    throw new Error('invalid rotate session response');
  }
  const status = raw[0];
  if (status === 'ok') return 'ok';
  if (status === 'expired') return 'expired';
  if (status === 'invalid-version') throw new Error('invalid session version');
  if (status === 'invalid-state') throw new Error('invalid rotate session state');
  throw new Error('invalid rotate session response');
}
```

- `redis.call('TYPE', key)` 在 Redis Lua 返回 `{ok='set'}`；`idxType.ok or idxType` 兼容；`none` 允许（后续 `SADD` 创建）。
- 失配分支先 `DEL` 再 `SREM`（顺序不影响原子性；索引错误类型会在 `DEL` 后抛错，最坏旧 refresh 已删、无新键，fail-closed）。
- 响应严格：非数组/长度≠1/非 string/未知值 ⇒ `invalid rotate session response`；`invalid-version`/`invalid-state` 明确 Error，TokenService 统一映射 503。

#### 3.1.2 `src/auth/token.service.ts`

- import `rotateSession`；`rotate` 改为：verify → `expectedVer`/`familySid` → `sign` access/refresh（同 `ver`/`sid`/`mcp`）→ 单次 `rotateSession`（异常 ⇒ `upstreamError()`）→ `expired` ⇒ `{ok:false, code: TOKEN_EXPIRED}` / `ok` ⇒ 返回新对（代码见 D3）。
- 移除 `safeVersion`/`cleanupClaims`/`cleanupNewPair`（不再被引用；确认 `readSessionVersion` 仍由 `currentVersion` 使用）。
- 头注更新：轮换是单段 Lua 原子占用+写入+入索引；版本失配清理/唯一胜者/legacy 保留/响应歧义残余。

#### 3.1.3 测试

见 D5。fake Redis（`token.service.test.ts` / `auth.service.test.ts` / `session-store.test.ts`）新增 `ROTATE_SESSION_LUA` 分支，按脚本真实语义同步执行；既有断言按 D5 迁移并保留/增强判别力；opt-in 契约追加真实 Lua 用例。

### 3.2 S2 currency-service

#### 3.2.1 `src/ads/claim-lua.ts`（新，纯常量）

`CONDITIONAL_DEL_CLAIM_INDEX_LUA` 与 `MARK_CLAIM_DONE_LUA` 文本见 D7/D8；`claim.service.ts` import 并 re-export；测试 helper 从 `claim-lua.ts` import。

#### 3.2.2 `src/ads/claim.service.ts`

- 导入两段脚本；`parseClaimFlag(raw)` 严格解析 0/1（见 D7/D8）。
- `conditionalDelIdx`：`eval(CONDITIONAL_DEL_CLAIM_INDEX_LUA, 1, idxKey(userId), observed)` + `parseClaimFlag`。
- `markDone`：`readRecord(nonce)`（null/非 issued/畸形 ⇒ 直接 return，不调 eval）→ 构造 doneJson → `eval(MARK_CLAIM_DONE_LUA, 2, recKey(nonce), idxKey(rec.userId), doneJson, rec.userId, rec.date, String(RELIEF_CLAIM_DONE_TTL_SECONDS))` → `parseClaimFlag`；外层 catch 仍包 `ClaimTransientError`（`ClaimTransientError` 原样上抛）。
- 头注更新：Lua 等价物、条件删/条件写语义、N131 关闭、故障分类不变。
- `findOrCreate`/`read`/`readRecord`/`todayShanghai`/常量/类型不变。

#### 3.2.3 测试

见 D9。`FakeRedis.eval` 按脚本常量精确识别；同步原子执行；`calls` 记 `{op:'eval', key: keys.join(','), value: script}`（或等价）；`failKeys` 命中任一 `KEYS` 抛错；`injectBefore('eval', fn)` 在执行前注入。

### 3.3 S3 user-service + api-gateway

#### 3.3.1 api-gateway

- `src/auth/fail-closed-env.ts`（新）：`FAIL_CLOSED_WARN_INTERVAL_MS = 5_000`、`FailClosedEnvParse`、`parseFailClosedEnv`（严格解析，见 D11）。
- `src/auth/site-gate.service.ts`：改为导入并复用 `parseFailClosedEnv`/`FAIL_CLOSED_WARN_INTERVAL_MS`；保留 `BREAK_GLASS_ENV`、`export const MAINTENANCE_WARN_INTERVAL_MS = FAIL_CLOSED_WARN_INTERVAL_MS;`、`export type BreakGlassEnvParse = FailClosedEnvParse;`、`export function parseBreakGlassEnv(raw) { return parseFailClosedEnv(raw); }`；`SiteGateService` 行为/日志/测试不变。
- `src/auth/client-gate.service.ts`：见 D13（`CLIENT_GATE_FAIL_CLOSED_ENV`、`parseClientGateFailClosedEnv`、`Logger`、构造启动 warn、`allows` 快照 null 分支 + 5s 限频状态 warn、有快照既有口径完全忽略 env；注释同步）。

#### 3.3.2 user-service

- `src/config/config-cache.service.ts`：见 D12（`REGISTER_FAIL_CLOSED_ENV`、`REGISTER_FAIL_CLOSED_WARN_INTERVAL_MS`、`parseRegisterFailClosedEnv`、构造启动 warn 字段、`registerEnabled()` 快照 null 分支 + 5s 限频状态 warn；快照存在既有口径）。头注补充 break-glass env 说明（非测试 env）。
- `AuthService.register` 不改。

#### 3.3.3 部署物料与文档

- `docker-compose.yml`：user-service / api-gateway 各增空默认透传行（带注释）；`k8s/base/configmap.yaml` 增两空默认键；`k8s/base/user-service.yaml` / `k8s/base/api-gateway.yaml` 各增 `configMapKeyRef(optional: true)` env。
- 文档：见 D15（`design.md` §2.3 表/§5.1/§7.1/§7.2/§11、`emergency-playbook.md`、`first-deploy.md`、kill-switch spec、第九批 spec、`deviation-ledger.md`、`design-md-ai-rollout.gate.test.ts` `NEW_ENVS`、旧 spec 残余注记）。

---

## 4. 测试判据

### 4.1 S1 user-service

- `session-store.test.ts`：
  - `ROTATE_SESSION_LUA` 文本含 `GET`/`TYPE`/`DEL`/`SREM`/`SADD`/`EXPIRE`/`SET`/`'ok'`/`'expired'`/`'invalid-version'`/`'invalid-state'`，不含 `INCR`；索引写入命令（`SADD`）位于新会话键 `SET` 之前。
  - `rotateSession` 调用参数逐字（5 KEYS、8 ARGV；`expectedVersion` 正常十进制串；非安全整数/负数/字符串 ⇒ `''`）；严格响应：`['ok']`/`['expired']` 正常；`['invalid-version']`/`['invalid-state']` 明确 Error；`null`/`''`/`[]`/`['ok','x']`/`['weird']`/`[1]`/`{}`/`true` ⇒ `invalid rotate session response`；eval 异常上抛。
  - fake 语义：成功轮换状态（旧 refresh 删除、旧 access 保留、新键值/TTL、索引成员/TTL、版本不变）；版本失配（删旧 refresh+SREM、无新键、索引仅旧 access、版本不变）；`DEL` 得 0（重放/已占用）返回 expired 且不 SREM/不写新键；与 `revokeSessionFamily` 两序（rotate→logout 族全删同族含新对；logout 族→rotate 返回 expired 且无新键）。
- `token.service.test.ts`：
  - 既有 issuePair/revoke/revokeAll/sessionState/revokeFamily 用例保持绿；rotate 成功断言新对共享 sid、旧 refresh 删除+SREM、旧 access 保留、新键值/TTL/索引、`mcp`/`ver`/`sid` 保留；rotate 仅调用 1 次 `eval`（`set`/`del`/`sadd`/`srem`/`expire` 调用数不增）。
  - 版本失配：`ver` 不匹配 ⇒ `TOKEN_EXPIRED`、旧 refresh 清理、无新键（set 调用 0）；`revokeAll` 前 ⇒ rotate 拒绝、无新键；rotate 后 `revokeAll` ⇒ 新对键被删、版本 +1、新对不再活跃、旧 refresh 重放拒绝。
  - 双轮换唯一的 `eval` 同步语义 ⇒ 恰一个 ok、 loser `TOKEN_EXPIRED`、新键恰一对、旧 refresh 不在索引；legacy（无 sid/空串/`'1'`）轮换后新对无 sid、值 `'1'`；`ver:2`+`mcp:true` 自签 refresh 轮换保留 `ver=2`/`mcp`/`sid`。
  - 异常：`eval` reject ⇒ 503；`invalid-version`/`invalid-state`/非法响应 ⇒ 503；响应丢失（执行后抛错）⇒ 503 且旧 refresh 已消费、新对已写/入索引（新 jti 可观测）但未返回；`rotate` 失败不返回旧/半新对。
- `auth.service.test.ts`：
  - 新登录 → rotate（或多次）→ `logout`（新 access/refresh）：族内全部 access（含旧轮换 access）与 refresh 全失效、索引清族、版本不变、事件含 sid；`logout`（仅 access 无 refresh）→ 同族全部删除。
  - 先 `logout`（含或不含 refresh）后 `tokens.rotate(oldRefresh)` ⇒ `TOKEN_EXPIRED`、无新键写入；接口层交错（rotate 已验签/签名但 `eval` 被暂停；logout 先完成；释放 eval）⇒ 同上，同 sid 新对不存在；反向先 rotate 完成再 logout ⇒ 新对全删。
  - 双轮换并发恰一胜（可复用 token 层或此处）。
- `session-store.redis-contract.test.ts`（opt-in）：真实 `ROTATE_SESSION_LUA` 成功/重放/版本失配清理/legacy `'1'`/TTL 值/索引成员/版本键不变/`invalid-version`（坏版本值不改键）/`invalid-state`（索引错类型不改键）/`revokeAll` 前（失配拒绝）与后（新对删除+版本递增）/`logout` 族前（旧 refresh 已删→expired 无新键）与后（同族新对删除）；finally 清理。无 `REDIS_CONTRACT_URL` skip 并登记。

### 4.2 S2 currency-service

- `claim.service.test.ts`：
  - 既有全部用例保持绿；机制断言迁移：交错/竞败注入点改 `eval`；断言调用 `eval` 携带 `CONDITIONAL_DEL_CLAIM_INDEX_LUA`/`MARK_CLAIM_DONE_LUA` 及参数（不再出现 WATCH/EXEC 依赖）。
  - 新/加强：
    - 条件删：旧观察值 vs 新胜者索引（对手在观察后写新索引）⇒ 不删新索引、按胜者复用、无孤儿；索引当前值==观察值 ⇒ 删除并新签（悬垂恢复）；索引缺失 ⇒ no-op 正常创建。
    - `markDone`：issued→done JSON 精确 `{userId,date,state:'done',result}`、TTL 172800、索引删除；缺失/已 done/畸形 JSON/形状不符/非法 result/字段不匹配（预读后被改）⇒ no-op 不写不删不抛；重复 markDone 第二次不调 eval、不覆盖；竞败（预读后对手写 done:replayed）⇒ 不覆盖胜者 result、不执行 DEL idx（对方未删则索引仍在）、resolve；TTL/EX 参数精确 172800。
    - 同实例并发请求面：两个 `ClaimService` 共用同一 FakeRedis 并发 `findOrCreate('u-1')` ⇒ 两者同一 nonce、store 恰两键（记录 issued + 索引指向它）、无孤儿记录；多轮/多用户皆成立；并发 `markDone(granted)`/`markDone(replayed)` ⇒ 最终 done 且 result 为双方之一、索引删除、双方 resolve。
    - 故障：eval reject / 严格响应负例（`null`/`''`/`2`/`-1`/`1.5`/`'01'`/`{}`/`true`/`[]`）⇒ `ClaimTransientError`，记录保持 issued、索引保留；`findOrCreate` 外层同样包 `ClaimTransientError`。
  - FakeRedis eval 语义自证（新组）：脚本精确识别/未知脚本抛错/原子性（`injectBefore('eval')`）/`failKeys` 抛错/`calls` 记录。
- `claim.service.redis-contract.test.ts`（opt-in）：真实 Redis 执行两脚本：条件删等/不等/缺失；markDone issued→done（EX 172800 检查 `TTL` 约 172800、索引删除、JSON 精确）、非 issued/缺失/畸形/字段不匹配 no-op、并发两 result 保留先落胜者、二次 no-op；无 env skip 并登记。
- 其他 currency-service 广告/回调/钱包/relief 测试保持绿（若 `relief.test.ts` 的 `calls` 过滤受同步 `eval` 调用影响，仅调整过滤口径并说明）。

### 4.3 S3 user-service + api-gateway

- api-gateway：
  - `fail-closed-env.test.ts`：`parseFailClosedEnv` 全表（`undefined`/`null`/`''`；`'1'`/`'true'`/`'TRUE'`/`'True'`/`' true '`/`'\ttrue\n'`；`' '`/`'0'`/`'false'`/`'FALSE'`/`'on'`/`'yes'`/`'2'`/`'enabled'`/`'t'`）；`parseClientGateFailClosedEnv` 委托同表；`site-gate.test.ts` 既有解析/服务用例保持绿。
  - `client-gate.service.test.ts`（新）：env 未设/空串+快照 null ⇒ allows(app/h5)=true 无 warn；非法非空+null ⇒ true + 启动 ignored warn 1 条（不回显原始值如 `'secret-ish'`）+ 无 active warn；真值+null ⇒ false（app 与 h5 皆 false）+ 启动 enabled warn 1 + active warn 首次必打（`Date.now=0`）+ 5s 限频（多调用/跨 platform 共 1 条；推进 5s 第 2 条）；快照存在（true/false/键缺/坏值 `'false'`/0）env 优先完全忽略、按快照 per-key、无 active warn；last-good 快照切换 true→false→true 随快照（env 设/未设）；`'true'` 形式生效。
  - `client-gate.middleware.test.ts`：env 真值+快照 null：app/h5 头 ⇒ 403+`{code:10008,...}`、blocked_total{platform}+1、blocked warn；无头 ⇒ 放行+unidentified+1；3 豁免路径带头 ⇒ 放行且不计 blocked/unidentified；快照 false+env 真值 ⇒ 放行（快照优先）；env 未设+null ⇒ 放行回归；既有全部用例保持绿且日志断言不受影响（env 未设无新增 warn）。
  - `client-gate.socket.test.ts`（或新 describe）：真实 `ClientGateService` + 假 cache：env 真值+快照 null ⇒ app/h5 有效令牌握手被拒（`system.error{10008}` 帧 + `disconnect(true)`、`jwt.verify` 零调用、零下游）；未识别平台（缺省/非法）⇒ 正常进入 verify/下游；快照 false 或 `{app:false,h5:true}` 时按快照（app 拒/h5 通）；env 未设+null ⇒ 放行回归；env 真值+快照 true ⇒ 放行。env/Logger 还原。
- user-service：
  - `config-cache.test.ts`：`parseRegisterFailClosedEnv` 全表；env 未设/空串+快照 null ⇒ true 无 warn；非法非空+null ⇒ true + 启动 ignored warn 1（不回显值）+ 无 active warn；真值（`'1'`/`'true'`/`' TRUE '`）+null ⇒ false + 启动 enabled warn 1 + active warn 首次必打（`Date.now=0`）+ 5s 限频（多次调用 1 条、推进 5s 2 条）；快照存在（`false`/`true`/缺键/坏值 `'false'`）env 真值下按快照且无 active warn；last-good 快照切换（refresh 更新）随快照；既有 `registerEnabled` 用例保持绿（env 未设）。
  - `auth.service.test.ts`：真实 `ConfigCacheService`（不调 `onModuleInit`/或构造后快照 null）：env `AUTH_REGISTER_FAIL_CLOSED=1` + 快照 null ⇒ `register` 拒绝 `REGISTER_DISABLED`/403，`redis.set`（手机锁）零调用、`repo.findByPhone`/`repo.create` 零调用、`currency.apply`/`agentBind` 零调用；env 未设 + 快照 null ⇒ 注册正常成功（既有行为）；env `'1'` + 快照 `{auth.registerEnabled:true}` ⇒ 注册成功（快照优先）；env `'1'` + 快照 `{auth.registerEnabled:false}` ⇒ 11008（快照优先）。env 先设再构造、finally 还原、Logger sink 还原。
- 部署/机械闸：`node scripts/verify-k8s-manifests.mjs` 通过；compose 两行存在（静态文本核验，无 Docker 时登记边界）；`packages/shared/test/design-md-ai-rollout.gate.test.ts` 通过（`NEW_ENVS` + §2.3 表）。
- 全量回归：见 §6。

---

## 5. 错误处理、边界与显式残余

### S1

- **Lua 响应与错误映射**：`rotateSession` 对非法响应/`invalid-version`/`invalid-state`/`eval` 异常均抛错；`TokenService.rotate` 统一 `DomainError(UPSTREAM_UNAVAILABLE)`（503/10007）。`expired`（版本失配/旧 refresh 缺失或已被占用）返回 `TOKEN_EXPIRED`，不签新对、不写键。版本失配时清理旧 refresh（`DEL`+`SREM`，同旧 `cleanupClaims`）；`invalid-version`/`invalid-state` 在写任何键前返回（不删键）。
- **EVAL 响应歧义**：脚本已执行但响应丢失/超时 ⇒ 503；旧 refresh 已消费、新对已写入并索引但未返回客户端（客户端重试旧 refresh 得 `TOKEN_EXPIRED`，需重登；`logout` 族/`revokeAll` 可撤销新对；TTL 自然过期）；脚本未执行（连接失败/超时前） ⇒ 旧 refresh 仍在，重试可成功。与既有 logout EVAL 歧义同族，登记不新增重试/幂等票据。
- **脚本中途失败（OOM/运行时异常）**：索引更新先于会话键写入 ⇒ 最坏「旧 refresh 已消费、索引含无会话键 jti、无新令牌可用」fail-closed 503；不会出现未入索引的可存活新对；孤儿索引成员由 `logout`/`revokeAll`/7d TTL 清理（与既有缺失键成员残余同族）。
- **并发**：单段 Lua 串行化：`logout` 族 Lua 与 `rotate` 任一先序安全（先 rotate ⇒ 新对已索引且值=sid 被族删；先 logout ⇒ 旧 refresh 已删，rotate `DEL` 得 0 拒绝）；`revokeAll` 先 ⇒ 入口版本失配拒绝；后 ⇒ 新对已索引被删且版本递增拒绝新令牌。**关闭**第八批 `DEL` 后写入窗口残余。`issuePairAtVersion` 登录签发非原子维持（新 sid 与 logout 族不匹配；不属本残余）。
- **legacy/索引缺失/多页签/边界输入/at-most-once**：维持第八/九批登记残余（legacy 链、旧实例混跑降级、索引丢失无版本兜底、多页签极端并发、直接调用缺 userId/跨用户 refresh、pub/sub at-most-once、`system.error` best-effort、旧客户端拒绝 `logout`）。
- **不做**：不新增键/配置/协议/迁移/客户端；不改 `issuePair` 签发写入；不改 `AuthService.logout`。

### S2

- **条件删/条件写语义**：Lua 单段原子；`conditionalDelIdx` 仅 `GET == observed` 才 `DEL`；`markDone` 预读 `readRecord`（缺失/畸形/非 issued ⇒ 直接 no-op 不调 eval），Lua 再次校验当前记录（JSON 可解析、`userId`/`date` string、`state==='issued'`、`result` 合法或缺省、字段与预读快照一致）后 `SET done EX 172800` + `DEL idx`；不一致/竞败/已终态/畸形 ⇒ 0 no-op（不覆盖胜者 `result`、不删索引、不抛错）。
- **故障语义**：`eval` 异常/严格响应非法（非 0/1）/Redis GET 异常 ⇒ `ClaimTransientError`（外层 GET 503 / 回调 5xx 可重投）；记录保持 issued、索引保留；`findOrCreate` 仍至多 2 轮、NX 补偿/条件删/返回语义不变；`markDone` 0 返回为幂等成功。
- **无新增**：键名/值/TTL/指标/落序/配置/迁移/协议/客户端不变；不改 `ad-callback.service.ts`/wallet/relief；不新增错码。失败注入下 `markDone` 的预读 GET 与 eval 之间被对手写 done ⇒ Lua 判 0，无覆盖。
- **真实 Redis 验证边界**：fake 仅模拟脚本语义；真实 Lua 由 `claim.service.redis-contract.test.ts`（opt-in `REDIS_CONTRACT_URL`）与权威轮/有 Redis 环境验证；本机无 Redis/Docker ⇒ skip 并登记。

### S3

- **env 解析**：未设/空串 = 关（无 warn）；trim+lowercase 后仅 `'1'`/`'true'` = 开（启动 enabled warn）；其它非空值 = 关 + 启动 ignored warn（不回显原始值）。env 视为静态（构造时读取；生产修改需重建容器/滚动重启 Pod）。
- **有快照优先**：`snapshot !== null` 时完全忽略 env：注册闸按 `typeof value === 'boolean' ? value : true`；端闸按 `snap[key]?.value !== false`；`snap === null` 且真值才拦截（注册 403/11008 零副作用；端闸 app/h5 拒绝 10008，未识别桶/豁免不变）；last-good 刷新失败快照保持非 null ⇒ 忽略 env；快照到达自动恢复按快照。
- **日志**：每实例启动至少 1 条（enabled 或 invalid 二选一，互斥）且不回显值；active 状态 warn 5s 至多 1 条/实例且首次必打（`Date.now()` 初始 `-Infinity`），仅在快照 null 且真值触发；不打印 env 原始值/请求敏感信息。
- **残余/风险**：非维护/非应急期误设 env + config-service 冷启不可达 ⇒ 新 Pod 在快照到达前拦注册/拒端（启动/状态 warn 可辨识；文档要求应急后摘除）；端闸统一 env 在冷启窗口同时拒 app/h5（文档写明）；只作用对应服务；非安全边界；不覆盖边缘直连面；k3s `deploy-k3s.sh` 重放清单回落空默认（playbook 写明）；env 变更需重建/滚动重启；注册闸 env 不影响其他服务的 `ConfigCacheService` 副本。
- **测试隔离**：env 先设再构造实例；`afterEach`/`finally` 还原 `process.env`；Logger sink/override 用后还原；既有 env 未设测试的日志计数断言不受影响。

---

## 6. 风险与验证

- **S1**：fake 与真实 Lua 语义差异 ⇒ opt-in 契约覆盖全部返回分支/清理/索引/TTL/与族撤销两序；`TYPE` 预检返回值形态在真实 Redis 为 `{ok=...}`（契约测试验证）；`cleanupClaims`/`cleanupNewPair` 移除后确认无引用/无 lint 报错；既有测试中绑定 `set` 次数/`del` 注入/三连 `get` 的断言按实现迁移但保留/增强判别力（单次 `eval` + 状态断言）。
- **S2**：Lua `cjson.decode` 对畸形/非对象/数组 JSON 的返回形态（契约测试覆盖）；done JSON 字段顺序由 Node `JSON.stringify` 保持；FakeRedis `eval` 精确脚本识别防止假绿/漂移；既有 `claim.service.test` 机制断言迁移并保留反例判别力；`relief.test` 等 `calls` 过滤口径核对。
- **S3**：env 读取时机/测试泄漏（先设再构造、还原）；Logger 全局 override 还原；兼容站点维护闸既有测试/日志；端闸/注册闸在快照非 null 时零行为变化；compose/k8s 透传静态核验 + `verify-k8s-manifests.mjs`；`design.md` §2.3 表与 `NEW_ENVS` 同步。
- **全量验证**：`npm -C <pkg> test` / `run lint` 覆盖 protocol、user-service、api-gateway、apps/client、config-service、shared、payment-service、room-service、robot-service、currency-service、tools/conformance；`node scripts/verify-admin-static.mjs`、`node scripts/admin-players-probe.mjs`、`node scripts/admin-config-tabs-probe.mjs`、`node scripts/verify-monitoring.mjs`、`node scripts/verify-k8s-manifests.mjs`。无 Redis/Docker 时 opt-in 契约 skip、不跑真栈 conformance（登记边界）；每任务独立 commit（尾行 `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`）；未授权不推送/不部署/不打 tag/不合并 master。

---

## 7. 涉及文件

- **S1 user-service**：`src/auth/session-store.ts`、`src/auth/token.service.ts`；`test/session-store.test.ts`、`test/session-store.redis-contract.test.ts`、`test/token.service.test.ts`、`test/auth.service.test.ts`。
- **S2 currency-service**：`src/ads/claim-lua.ts`（新）、`src/ads/claim.service.ts`；`test/helpers/fake-currency-db.ts`、`test/claim.service.test.ts`、`test/claim.service.redis-contract.test.ts`（新）；文档 `docs/superpowers/plans/deviation-ledger.md`（N131）、`docs/superpowers/specs/2026-10-11-ads-relief-spec.md`、`docs/superpowers/specs/2026-10-11-ads-relief-design.md`。
- **S3 api-gateway**：`src/auth/fail-closed-env.ts`（新）、`src/auth/site-gate.service.ts`、`src/auth/client-gate.service.ts`；`test/fail-closed-env.test.ts`（新）、`test/client-gate.service.test.ts`（新）、`test/client-gate.middleware.test.ts`、`test/client-gate.socket.test.ts`（或新 break-glass socket 测试）。
- **S3 user-service**：`src/config/config-cache.service.ts`；`test/config-cache.test.ts`、`test/auth.service.test.ts`。
- **S3 部署/文档**：`docker-compose.yml`、`k8s/base/configmap.yaml`、`k8s/base/user-service.yaml`、`k8s/base/api-gateway.yaml`；`docs/design.md`、`docs/ops/emergency-playbook.md`、`docs/ops/first-deploy.md`、`docs/superpowers/specs/2026-12-26-emergency-kill-switch-design.md`、`docs/superpowers/specs/2027-01-01-batch9-consistency-funding-breakglass-design.md`、`packages/shared/test/design-md-ai-rollout.gate.test.ts`、`docs/superpowers/plans/deviation-ledger.md`（紧急止血片/R28）；本 spec、实现计划。

## 8. 审查记录

### 设计对抗审查（待独立 reviewer 填写）

（待补）
