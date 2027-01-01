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
| S1 测试与文档 | fake Redis 模拟 `ROTATE_SESSION_LUA` 真实语义；扩展现有 `session-store.test.ts`/`session-store.redis-contract.test.ts`（保留既有断言与契约）；补版本失配清理、`revokeAll` 前/后、`logout` 族撤销前/后与接口层交错、双轮换唯一胜者、legacy/`mcp`/`ver`/`sid`、响应异常/响应丢失、严格解析；opt-in 真实 Redis 契约（`REDIS_CONTRACT_URL`）验证真实 Lua；同步 R28/`session-sid-family` 等旧 spec 与 `design.md` 残余注记（关闭 rotate 交错残余，保留历史）。 |
| S2 凭证 Lua 化 | `claim.service.ts`：`conditionalDelIdx` 改 `CONDITIONAL_DEL_CLAIM_INDEX_LUA`（`GET==ARGV[1] ⇒ DEL`，严格解析 0/1）；`markDone` 改为 `readRecord` 预读 + `MARK_CLAIM_DONE_LUA`（Lua 内 `GET` + `cjson` 形状/state/字段匹配校验后 `SET done EX ttl` + `DEL idx`，返回 0/1，严格解析）。移除 `WATCH`/`MULTI` 依赖；键名/值/TTL/返回语义/指标/落序不变；故障仍 `ClaimTransientError`。 |
| S2 测试与文档 | 扩展 `FakeRedis` 支持 `eval`（按脚本常量精确识别、原子同步执行、支持失败注入/交错注入/调用记录；`eval` 的 `injectBefore` 按「任一 KEYS 命中」匹配）；补并发交错负例（旧观察值 vs 新胜者索引、重复 markDone、记录缺失/非 issued/畸形、预读后 eval 前对手改记录命中 Lua 内 cjson 校验各分支、竞败不覆盖 result、同实例并发请求面、TTL/脚本失败、Redis 错误、严格响应解析）；保留既有用例判别力（机制断言由 WATCH/EXEC 改为 eval 脚本；`ad-callback.test.ts` 落序写入失败注入点同步迁移 `exec`→`eval`）；新增 opt-in 真实 Redis 契约；更新 N131 与广告/救助 spec 注记（残余关闭，真实 Redis 验证边界）。 |
| S3 注册闸 fail-closed | 新增 env `AUTH_REGISTER_FAIL_CLOSED`（严格解析同第九批）：user-service `ConfigCacheService` 构造时读取；`snapshot === null` 且真值 ⇒ `registerEnabled()` 返回 `false`（`AuthService.register` 既有 11008/403 路径、零副作用；启动/5s 限频状态 warn 首次必打、不回显值）；拿到快照后以快照为准（`true`/`false`/缺键/坏值按既有口径，完全忽略 env）；有 last-good 快照忽略 env；env 未设/空串/非法 ⇒ 既有行为完全不变；不改其他 getter/其他服务副本。 |
| S3 端闸 fail-closed | **用户裁决（2027-01-01）：按端两个独立 env** `CLIENT_APP_FAIL_CLOSED` / `CLIENT_H5_FAIL_CLOSED`（各自严格解析同第九批，保留「两键独立、不由单一开关塌缩」不变式）：api-gateway `ClientGateService` 构造时分别读取；`snapshotOrNull() === null` 且对应端 env 真值 ⇒ `allows(platform)` 返回 `false`（另一端不受影响；HTTP 中间件既有 403/10008 + 计数 + blocked warn；WS 握手既有拒 10008；未识别桶与豁免不变；按 env/端启动 warn、按端 5s 限频状态 warn 首次必打、不回显值）；拿到快照后以快照为准（每键独立，完全忽略 env）；env 未设/空串/非法 ⇒ 既有行为不变。抽取 api-gateway 内共享 `fail-closed-env.ts`，`SiteGateService` 复用同一解析（`BREAK_GLASS_ENV`/`parseBreakGlassEnv`/`MAINTENANCE_WARN_INTERVAL_MS` 导出与行为不变）。 |
| S3 部署与文档 | `docker-compose.yml` user-service 增 `AUTH_REGISTER_FAIL_CLOSED=${AUTH_REGISTER_FAIL_CLOSED:-}`；api-gateway 增 `CLIENT_APP_FAIL_CLOSED=${CLIENT_APP_FAIL_CLOSED:-}` 与 `CLIENT_H5_FAIL_CLOSED=${CLIENT_H5_FAIL_CLOSED:-}` 空默认透传行；`k8s/base/configmap.yaml` 增三个空默认键；`k8s/base/user-service.yaml`/`api-gateway.yaml` 以 `configMapKeyRef(optional: true)` 注入；`emergency-playbook.md` 补注册闸与端闸 break-glass 的设置/验证/摘除/风险（compose 与 k3s 两链；端闸按端独立）；`design.md` §2.3 表 + §7.1/§7.2/§11（含 §11.2）残余收窄 + §5.1 轮换描述；`design-md-ai-rollout.gate.test.ts` `NEW_ENVS` 增三项；`2026-12-26-emergency-kill-switch-design.md`、`2026-10-15-client-access-gate-design.md`/`-spec.md`、第九批 spec、台账紧急止血片注记收窄；本 spec 与实现计划入库。 |

### 1.2 不做（并登记）

- 不新增配置键、协议错误码/字段、DB 迁移、新 Redis 键/pub-sub 频道、成长类功能、admin 改动、客户端改动、conformance 被测实现改动（本批不改 conformance 源码）。
- 不改 `issuePairAtVersion` 的签发写入方式（仅登录新会话；logout 族撤销按 sid 匹配不会误伤新 sid；其非原子性不属于本批登记残余）【2027-01-01 第十一批注记：该「不改」限第十批范围；第十一批已将 `issuePairAtVersion` 改为 `ISSUE_SESSION_PAIR_LUA` 原子写入并关闭此残余（保留历史）】；不改 `AuthService.logout`/网关踢线/事件载荷/`mcp`/设备绑定/`revokeAll` 版本语义；不改 `token.service.ts`/`session-store.ts` 之外的 user-service 会话生产代码。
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
| **①（采用，用户 2027-01-01 裁决）：`AUTH_REGISTER_FAIL_CLOSED` + 端闸按端两个独立 env `CLIENT_APP_FAIL_CLOSED` / `CLIENT_H5_FAIL_CLOSED`** | 沿用第九批严格解析/快照优先语义；端闸每端一 env，各自仅兜底对应 `client.*Enabled` 键。 | compose/k8s ConfigMap/设计表/NEW_ENVS 各多列两行端闸 env（共 3 个新 env）；运维按端设置（playbook 写「不确定时两端都设」）。 | **采用**：保留仓库「两键独立、不由单一开关塌缩」不变式与既有文档/运维承诺；最小误配面（复用严格 `1|true`）。 |
| ② 统一 `CLIENT_GATE_FAIL_CLOSED` 或单 env 多值 `app|h5|app,h5` | 一个 env 覆盖/编码两端。 | 统一布尔在冷启 `null` 窗口同时拒 app/h5（即使只应急关一端），违背「两键独立」承诺；单 env 多值需自定义语法，偏离 `1|true` 同族且误配（空格/大小写/乱序）会把冷启兜底静默关掉（fail-open）。 | **不采用（用户 2027-01-01 裁决：采用按端两个独立 env）**。 |
| ③ force-on 无条件强制关闭 | env 存在即拦截。 | 快照恢复也不能自动解除，需重启摘 env；与第九批「配置为权威、env 仅冷启兜底」冲突。 | 不采用。 |

### 2.4 决策表

| # | 片 | 决策 | 理由/边界 |
|---|---|---|---|
| **D1** | S1 | **`ROTATE_SESSION_LUA` 与 `rotateSession` 形态**：`session-store.ts` 导出 `ROTATE_SESSION_LUA`、`RotateSessionResult = 'ok' \| 'expired'`、`RotateSessionParams` 与 `rotateSession(redis, params)`（`redis: Pick<Redis,'eval'>`）。调用 `eval(ROTATE_SESSION_LUA, 5, KEYS..., ARGV...)`：KEYS = `[session:{oldRefreshJti}`, `session:{newAccessJti}`, `session:{newRefreshJti}`, `session:user:{userId}`, `session:user:{userId}:ver]`；ARGV = `[oldRefreshJti, expectedVersionArg, newAccessJti, newRefreshJti, sessionValue, accessTtl, refreshTtl, indexTtl]`。`expectedVersionArg` 为安全非负整数十进制串，否则传 `''`（视为版本失配）。脚本返回单元素数组状态：`{'ok'}`/`{'expired'}`/`{'invalid-version'}`/`{'invalid-state'}`；`rotateSession` 严格解析（非数组/长度≠1/非 string/未知值 ⇒ 抛 `Error('invalid rotate session response')`；`invalid-version` ⇒ 抛 `Error('invalid session version')`；`invalid-state` ⇒ 抛 `Error('invalid rotate session state')`；`ok`/`expired` 返回结果）。`eval` 异常原样上抛由 TokenService 映射 503。 | 键全部显式 `KEYS`；与既有 `REVOKE_ALL_SESSIONS_LUA` 同为单实例多键 EVAL（服务不跑 Redis Cluster）。脚本返回字符串状态便于严格解析与 503 映射；不返回计数避免漂移。 |
| **D2** | S1 | **Lua 语义与顺序**：① 读 `GET KEYS[5]`（缺键按 `'0'`）；非 `/^\d+$/` 或 > `9007199254740991` ⇒ 返回 `{'invalid-version'}`（**不写任何键**）。② 预检 `TYPE KEYS[4]` 为 `set` 或 `none`，否则返回 `{'invalid-state'}`（不写任何键；先于失配清理，避免损坏索引+版本失配时删旧 refresh 后抛 WRONGTYPE——与旧 `cleanupClaims` 吞错返回 expired 不同，登记为 fail-closed 行为差异）。③ 若期望版本参数不合法或数值 != 当前版本 ⇒ **失配清理**：`DEL KEYS[1]` + `SREM KEYS[4] ARGV[1]`，返回 `{'expired'}`（不写新键；与旧 `cleanupClaims` 一致）。④ `DEL KEYS[1]`，返回值 ≠ 1 ⇒ 返回 `{'expired'}`（旧 refresh 已被占用/不存在）。⑤ 顺序：`SREM KEYS[4] ARGV[1]` → `SADD KEYS[4] ARGV[3] ARGV[4]` → `EXPIRE KEYS[4] ARGV[8]` → `SET KEYS[2] ARGV[5] EX ARGV[6]` → `SET KEYS[3] ARGV[5] EX ARGV[7]` → 返回 `{'ok'}`。**索引先于会话键写入**：若脚本中途因 OOM/异常中断，最坏为「旧 refresh 已消费、索引含无会话键的 jti、无新令牌可用」（fail-closed 503，客户端重登），不会出现「新会话键已写而未入索引」的可存活新对。不触碰旧 access jti、不触碰版本键（不 INCR）。 | 单段脚本内无让出点：版本在脚本执行期间不会变化，因此版本只需入口校验一次（原 DEL 后/签发后两次复核在原子脚本内恒等，移除），`revokeAll` 在脚本前 ⇒ 版本失配拒绝；在脚本后 ⇒ 新 jti 已入索引被删除且版本递增使新令牌过期。`logout` 族 Lua 在脚本前 ⇒ 旧 refresh 已删、`DEL` 得 0 拒绝；在脚本后 ⇒ 新 jti 已入索引且值=sid 被同族删除。 |
| **D3** | S1 | **`TokenService.rotate` 重写**：`verify(refreshToken,'refresh')`（失败同既有返回 `{ok:false, code}`）→ `expectedVer = claims.ver ?? 0`；`familySid = normalizeSid(claims.sid)`；`user = {id: claims.sub, phone: claims.phone, mustChangePassword: claims.mcp === true}`；`sign` 新 access/refresh（TTL 2h/7d，`ver: expectedVer`，`sid: familySid`，`mcp` 仅 true 写入，jti 由 `sign` 生成）；构造 `sessionValue = familySid ?? '1'` 与参数调 `rotateSession`（异常 ⇒ `DomainError(UPSTREAM_UNAVAILABLE)`）；`expired` ⇒ `{ok:false, code: ErrCode.TOKEN_EXPIRED}`；`ok` ⇒ `{ok:true, userId: claims.sub, pair}`。移除 `safeVersion`/`cleanupClaims`/`cleanupNewPair` 三个私有 helper（新流程不再调用，保留会触发未使用检查；其失败语义由 Lua 与上游异常映射承担）。`issuePair`/`issuePairAtVersion`/`sign`/`revoke`/`revokeAll`/`revokeFamily`/`sessionState`/`isActive`/`currentVersion` 保持；头注同步。 | 新令牌在调用 Redis 前签名：`expired` 时**不返回也不写入新对**（过期形态仅在内存中签名后丢弃，与旧版签发后才可能失配不同；`ok` 返回与写入一致）。`claims.ver` 非法类型时旧实现必然失配并清理；新实现把非安全整数/负数编码为 `''` 由脚本走失配清理分支，行为等价。Redis 故障/非法响应/`invalid-state` 统一 503；**EVAL 响应歧义**：脚本已执行但响应丢失/超时 ⇒ 503，旧 refresh 已消费且新对已写入/入索引但未返回客户端（新对仍可被 `logout` 族/`revokeAll` 撤；客户端重试旧 refresh 得 `TOKEN_EXPIRED`，需重新登录）；若脚本未执行 ⇒ 旧 refresh 保留，重试可成功。 |
| **D4** | S1 | **兼容语义与键面不变**：`session:{jti}` 值 = `sid ?? '1'`（legacy 无 sid refresh 轮换后新对无 sid 且值 `'1'`）；TTL 2h/7d；索引 7d；旧 access 保留；旧 refresh 删除+`SREM`；新 access/refresh 加入索引；`ver`/`mcp`/`sid` 保留；双轮换仅一个 `DEL` 得 1；refresh 重放得 `TOKEN_EXPIRED`；`revokeAll`/`revokeFamily`/`revoke`/`sessionState`/`isActive` 逻辑不改。 | 不新增 Redis 键、不迁移、不改登录签发（issuePair 仍四条写入）；旧令牌/legacy 行为与第八批一致。【2027-01-01 第十一批注记：`issuePairAtVersion` 已改单段 `ISSUE_SESSION_PAIR_LUA` 原子写入，第十批历史「仍四条写入」保留】。 |
| **D5** | S1 | **测试与真实 Redis 边界**：fake Redis 以同步 JS 分支真实模拟 `ROTATE_SESSION_LUA`（版本校验、失配清理、`TYPE` 检查、`DEL` 占用、`SREM`/`SADD`/`EXPIRE`、`SET EX`、索引/键值/TTL 状态、返回状态）；既有测试中绑定多命令实现的断言（`set` 调用次数、`del` 拒绝注入、三连 `get` 版本竞态）按新实现改为等价或更强状态/单次 `eval` 断言并说明（不弱化语义）。**扩展现有** `session-store.test.ts`（保留既有全部用例；追加脚本文本含 `KEYS[5]`/`ARGV[8]`/命令顺序/下标静态断言、参数、严格解析、fake 双序语义）与**扩展现有** `session-store.redis-contract.test.ts`（保留既有 `revokeAllSessions`/`revokeSessionFamily` 真实 Lua 契约；opt-in 追加真实 Lua：成功轮换/失配清理/旧 refresh 重放/legacy/索引与 TTL/`revokeAll` 前后/`logout` 族前后/`invalid-version`/`invalid-state`）；`token.service.test.ts`（唯一胜者、版本失配、legacy、`mcp`/`ver`/`sid`、单次 `eval` 原子性结构断言、Redis 错误/非法响应/响应丢失 503、`revokeAll` 前/后）；`auth.service.test.ts`（logout↔rotate 两串行序与接口层交错：先 rotate 后 logout 同族新对全删；先 logout 后 rotate 旧 refresh `DEL` 得 0 拒绝且无新键；双轮换唯一胜者）。本机无 `REDIS_CONTRACT_URL` 时契约 skip 并登记。 | fake 不执行真实 Lua 文本（仅模拟预期语义）；真实脚本由 opt-in 契约与有 Redis 环境/权威轮验证。 |
| **D6** | S1 | **文档注记**：`deviation-ledger.md` R28 追加第十批注记（**关闭** logout↔rotate 交错窗口残余；保留 legacy/索引丢失/EVAL 响应歧义/多页签/边界输入等残余）；`2026-12-31-session-sid-family-design.md` §5「并发残余」与 D10③ 追加第十批注记（收窄/关闭，保留历史）；`2026-12-31-account-security-design.md` D4/§3 rotate「签发前后各校验一次版本」相关段、`2026-12-31-session-revocation-realtime-design.md` 与 `2026-12-31-logout-session-revocation-design.md` 中「logout/rotate 并发窗口」残余追加第十批注记（保留历史）；`docs/design.md` §5.1 头注/轮换描述（原「原子 `DEL`」「签发前后版本变化」）与 §11 对应残余措辞更新。 | 保留历史、诚实标注真实 Redis 验证边界。 |
| **D7** | S2 | **`conditionalDelIdx` Lua 化**：`src/ads/claim-lua.ts` 新增纯常量模块导出 `CONDITIONAL_DEL_CLAIM_INDEX_LUA` 与 `MARK_CLAIM_DONE_LUA`（`claim.service.ts` 导入并 re-export，测试 helper 也可无装饰器副作用地导入）。`conditionalDelIdx`：`eval(CONDITIONAL_DEL_CLAIM_INDEX_LUA, 1, idxKey(userId), observed)`；脚本 `if GET KEYS[1] == ARGV[1] then return DEL KEYS[1] end return 0`。严格解析 helper：只接受数字 `0/1` 或数字字符串 `'0'/'1'`（安全整数且 ∈ {0,1}；前导零/负数/小数/非数字/其它值/非数组标量 ⇒ 抛 `Error('invalid claim script response')`，由 `findOrCreate` 外层 catch 包成 `ClaimTransientError`）。移除 `WATCH`/`UNWATCH` 及 `conditionalDelIdx` 的 `MULTI/EXEC` 调用；`findOrCreate` 复用续期的 `multi().expire().expire().exec()`（无 WATCH，原子安全）**保留不变**。 | 条件删语义逐字保留；单段脚本在 Redis 内原子；同实例并发不会误删新胜者索引；纯常量模块避免测试 helper 引入 Nest 装饰器副作用。 |
| **D8** | S2 | **`markDone` Lua 化**：先 `readRecord(nonce)`（与既有同实现；`null`/非 `issued`/畸形 ⇒ 直接返回，不调用 `eval`、不建键、不抛错）；构造 `doneJson = JSON.stringify({userId: rec.userId, date: rec.date, state:'done', result})`（字段与顺序同既有）；调用 `eval(MARK_CLAIM_DONE_LUA, 2, recKey(nonce), idxKey(rec.userId), doneJson, rec.userId, rec.date, String(RELIEF_CLAIM_DONE_TTL_SECONDS))`。**Lua 校验口径钉死（复刻 `isClaimRecord` + 预读快照匹配）**：`raw = GET KEYS[1]` 不存在 ⇒ 0；`ok, rec = pcall(cjson.decode, raw)` 失败或 `type(rec) ~= 'table'` ⇒ 0（JSON `null` 解为 `cjson.null`/userdata ⇒ 非 table ⇒ 0；数组虽为 table 但缺 `userId`/`date` string ⇒ 0）；`type(rec.userId) == 'string'` 且 `type(rec.date) == 'string'` 且 `rec.userId == ARGV[2]` 且 `rec.date == ARGV[3]` 且 `rec.state == 'issued'`；`rec.result` 必须为 `nil` 或 string 且 ∈ `{granted,replayed,disabled,balance_ok}`（显式 `"result":null` 解为 `cjson.null`（userdata）⇒ 不合法 ⇒ 0；与 JS `isClaimRecord` 对 `null` 判非法一致）；额外未知字段忽略（与 `isClaimRecord` 一致）；全部通过 ⇒ `SET KEYS[1] ARGV[1] EX ARGV[4]` + `DEL KEYS[2]` + 返回 1，否则返回 0。响应严格解析 0/1（错误消息同 `invalid claim script response`），0 为幂等 no-op；异常/非法响应/Redis 故障 ⇒ `ClaimTransientError`。移除 `markDone` 的 `WATCH`/`UNWATCH`/`MULTI`/`EXEC` 调用。 | 竞争回调在预读后写入 done：Lua 见 `state != 'issued'` 返回 0，不覆盖胜者 `result`、不删索引；预读后记录被改成另一 issued（不同 userId/date）、畸形、非对象、null/数组/标量、非法 result ⇒ 0 不写；畸形/缺失不建键；同段脚本原子完成 done+删索引。不新增键/配置/指标；`read()`/`findOrCreate` 其余逻辑不变。 |
| **D9** | S2 | **测试与真实 Redis 边界**：扩展 `test/helpers/fake-currency-db.ts` 的 `FakeRedis`：新增 `eval(script, numKeys, ...args)`（`FakeRedisOp` 增 `'eval'`；按导入的 `claim-lua.ts` 常量精确识别两段脚本，未识别 ⇒ 当场抛；同步原子执行真实语义（`GET` 比较、`DEL`、TTL 清理、JS 版 JSON 校验（与 D8 Lua 口径逐条一致，含 `result:null`/数组/标量/尾随垃圾拒绝）、`SET EX`、字段匹配）；`failKeys` 命中任一 `KEYS` 抛错；`injectBefore('eval', fn, { key })` 在执行前注入对手操作——`eval` 多 `KEYS`，匹配规则 = `key` 省略或**任一 `KEYS` === `key`**；`calls` 记 `{op:'eval', key: keys.join(','), value: script}`）。既有 `claim.service.test.ts` 用例保持语义并迁移机制断言（`watch/exec` → `eval` 对应脚本；交错二注入点 `exec` → `eval`；并发竞败注入点同步）；补旧观察值 vs 新胜者索引、重复 markDone、缺失/非 issued/畸形、**预读后 eval 前对手改记录驱动 Lua 内校验各分支**（改 done / 非 issued / 畸形 JSON / 数组 / `null` / 标量 / 缺字段 / userId 或 date 不同 / `result:null` / 非法 result ⇒ 返回 0、不覆盖、不删索引、不抛）、竞败不覆盖 result、TTL/EX、脚本失败不落、Redis 错误、严格响应负例（`null`/`''`/`2`/`-1`/`1.5`/`'01'`/对象等）、同实例并发请求面（多 `ClaimService` 共享同一 fake：并发 `findOrCreate` 收敛单 nonce/无双凭证/无孤儿；并发 `markDone` 两 result 仅一个胜出且索引删除）；**`ad-callback.test.ts` 写入失败注入点 `injectBefore('exec')` → `injectBefore('eval')`**（保持 transient/账本先行/重投 replayed/granted 计数时点全部断言）。新增 `test/claim.service.redis-contract.test.ts`（opt-in `REDIS_CONTRACT_URL`：真实 Lua 执行条件删等/不等/缺失、markDone issued→done EX 172800+删索引/非 issued/缺失/畸形/数组/null/result:null/字段不匹配/并发 result 保胜者/二次 no-op）。脚本常量静态断言含 `cjson.decode`/`state == 'issued'`/`ARGV[4]` 等关键片段。 | fake 仅模拟语义；真实 Lua 由 opt-in 契约验证（无 Redis skip 并登记）。`ad-callback.test.ts` 落序用例与全部既有断言不弱化；`relief.test.ts` 只读轮询路径全为 `get` 不受影响（若新增 `eval` 调用影响 `calls` 过滤仅同步口径）。**既有残余登记**：`findOrCreate` 复用分支 `MULTI EXPIRE rec 900 + EXPIRE idx 900`（无 WATCH）与并发 `markDone` 存在既有「done TTL 可能被缩短到 900」窗口，非本批引入、不在本批范围，N131 注记中显式声明不随 Lua 化关闭。 |
| **D10** | S2 | **文档注记**：`deviation-ledger.md` N131 追加第十批注记（**残余关闭**：`conditionalDelIdx`/`markDone` 改为 Lua 等价物，单连接 WATCH 交错退化不再存在；保留历史；真实 Redis 由 opt-in 契约与权威轮验证；登记 L7 既有 findOrCreate 续期 TTL 缩短窗口不在本批范围）；`2026-10-11-ads-relief-spec.md` §2.6 两处「WATCH/MULTI 或 Lua 等价物」与并发双投注记、`2026-10-11-ads-relief-design.md` 相关注记追加第十批说明（保留历史）。 | 文档与实现一致；不新增配置键/协议字段/迁移/Redis 键。 |
| **D11** | S3 | **严格 env 解析共享口径**：`parse(raw)`: `undefined/null/''` ⇒ `{enabled:false, invalid:false}`；`raw.trim().toLowerCase()` ∈ `{'1','true'}` ⇒ `{enabled:true, invalid:false}`；其余非空（含纯空白/`'0'`/`'false'`/`'on'`/`'yes'`/`'2'`/非法串）⇒ `{enabled:false, invalid:true}`。api-gateway 新增 `src/auth/fail-closed-env.ts` 导出 `parseFailClosedEnv` 与 `FAIL_CLOSED_WARN_INTERVAL_MS = 5_000`；`site-gate.service.ts` 改为复用（保留 `BREAK_GLASS_ENV`、`MAINTENANCE_WARN_INTERVAL_MS`、`parseBreakGlassEnv`、`BreakGlassEnvParse` 导出与既有行为/测试）；user-service 本地同式解析（不跨服务 import、不改 `packages/shared`）。 | 与第九批同族；避免跨服务耦合同步；不改变既有维护闸行为与日志文本。 |
| **D12** | S3 | **注册闸 fail-closed**：user-service `config-cache.service.ts` 新增 `REGISTER_FAIL_CLOSED_ENV = 'AUTH_REGISTER_FAIL_CLOSED'`、`REGISTER_FAIL_CLOSED_WARN_INTERVAL_MS = 5_000`、`parseRegisterFailClosedEnv`。`ConfigCacheService` 构造时读取一次 env：`invalid` ⇒ `logger.warn('AUTH_REGISTER_FAIL_CLOSED ignored: value is not one of 1|true (break-glass disabled)')`（不回显值）；`enabled` ⇒ `logger.warn('auth register break-glass enabled: AUTH_REGISTER_FAIL_CLOSED=on (blocks only while config snapshot is unavailable)')`；未设/空串不记。`registerEnabled()`：`this.snapshot === null` 时若 `registerFailClosed` 为真 ⇒ 限频 5s（`lastRegisterBreakGlassWarnAt = -Infinity`，`Date.now()`）状态 warn `auth register break-glass active: config snapshot unavailable — blocking registration (AUTH_REGISTER_FAIL_CLOSED)` 并返回 `false`，否则返回 `true`；`snapshot !== null` 时完全按既有 `typeof value === 'boolean' ? value : true`（忽略 env；`false`/`true`/缺键/坏值均按快照）。`AuthService.register` 不改（`registerEnabled()` 为 false 时既有先于密码策略/手机锁/查重/发币/落库的 11008/403 路径，`userRegistrationFailuresTotal{reason:'register_disabled'}` 计数不变）。其他 getter 与其他服务副本不改。 | 关闭「应急关心注册 × config-service 不可达 × 新 Pod 冷启」fail-open；快照到达自动解除；有 last-good 忽略 env；env 未设零回归。 |
| **D13** | S3 | **端闸 fail-closed（用户裁决：按端两个独立 env）**：api-gateway `client-gate.service.ts` 新增 `CLIENT_APP_FAIL_CLOSED_ENV = 'CLIENT_APP_FAIL_CLOSED'`、`CLIENT_H5_FAIL_CLOSED_ENV = 'CLIENT_H5_FAIL_CLOSED'`，各自复用 `parseFailClosedEnv`。`ClientGateService` 增 `Logger`、`failClosedByPlatform = { app, h5 }`（构造时分别读取对应 env）与按端限频字段（`lastBreakGlassWarnAt = { app: -Infinity, h5: -Infinity }`）：每个 env 独立启动 warn——非法值 `${ENV} ignored: value is not one of 1|true (break-glass disabled)`（不回显值），真值 `client gate break-glass enabled: ${ENV}=on (rejects ${platform} only while config snapshot is unavailable)`，未设/空串不记；`allows(platform)`：`snap = cache.snapshotOrNull()`；`snap === null` 时若对应端 `failClosedByPlatform[platform]` ⇒ 按端 5s 限频状态 warn `client gate break-glass active: config snapshot unavailable — rejecting ${platform} (${ENV})`（每端首次必打）并返回 `false`，否则返回 `true`；对应端未设/非法不受另一端 env 影响；`snap !== null` 时既有 `snap[KEY_BY_PLATFORM[platform]]?.value !== false`（忽略 env，两键独立）。`ClientGateMiddleware` 与 `ProxyGateway` 调用点/豁免/未识别桶/10008 帧/计数/blocked warn 逐字不改。 | 关闭「应急关端 × 冷启快照不可用」fail-open；保留「两键独立、不由单一开关塌缩」；HTTP/WS 同一判定统一生效；快照到达恢复；未识别端/豁免不变。 |
| **D14** | S3 | **部署通道**：`docker-compose.yml` user-service `environment` 增 `- AUTH_REGISTER_FAIL_CLOSED=${AUTH_REGISTER_FAIL_CLOSED:-}`；api-gateway `environment` 增 `- CLIENT_APP_FAIL_CLOSED=${CLIENT_APP_FAIL_CLOSED:-}` 与 `- CLIENT_H5_FAIL_CLOSED=${CLIENT_H5_FAIL_CLOSED:-}`（空默认透传）；`k8s/base/configmap.yaml` 增 `AUTH_REGISTER_FAIL_CLOSED: ""`、`CLIENT_APP_FAIL_CLOSED: ""`、`CLIENT_H5_FAIL_CLOSED: ""`；`k8s/base/user-service.yaml` 增 `AUTH_REGISTER_FAIL_CLOSED`、`k8s/base/api-gateway.yaml` 增 `CLIENT_APP_FAIL_CLOSED`/`CLIENT_H5_FAIL_CLOSED` 的 `configMapKeyRef(optional: true)` 注入；`node scripts/verify-k8s-manifests.mjs` 通过。 | 与第九批 S3 同构；compose 固定枚举必须显式透传；k3s 重放清单回落空默认（playbook 写明）。 |
| **D15** | S3 | **文档与机械闸**：`docs/design.md` §2.3 环境变量表增三行（`AUTH_REGISTER_FAIL_CLOSED` 仅 user-service；`CLIENT_APP_FAIL_CLOSED`/`CLIENT_H5_FAIL_CLOSED` 仅 api-gateway，按端独立），§7.1 增/并「注册闸与端闸冷启 break-glass」说明（api-gateway/config-cache 注释同步），§7.2 注册闸说明，§11.2 残余注记收窄，§5.1 轮换描述同步；`packages/shared/test/design-md-ai-rollout.gate.test.ts` `NEW_ENVS` 增三项；`docs/ops/emergency-playbook.md` 速查表/边界/第 74 行「只作用 api-gateway 维护闸」改写/新增「注册闸 break-glass（AUTH_REGISTER_FAIL_CLOSED）」「端闸 break-glass（CLIENT_APP_FAIL_CLOSED / CLIENT_H5_FAIL_CLOSED）」设置/验证/摘除/风险（compose 与 k3s 两链，含 k3s 重放覆盖；保留两键独立；注明 blocked warn 每请求一条的日志量）；`docs/ops/first-deploy.md` 环境变量/运维注记补三 env 引用（保持两键独立表述）；`2026-12-26-emergency-kill-switch-design.md` §1.2/§7/§8 残余、`2026-10-15-client-access-gate-design.md`/`-spec.md`（C22「从未拉到 ⇒ 默认 true 放行」冷启口径注记）、第九批 spec §5 S3「注册闸仍按快照默认」注记追加第十批收窄（保留历史）；`api-gateway/src/config/config-cache.service.ts` 注释同步；`deviation-ledger.md` 紧急止血片注记追加第十批。 | 文档与实现一致；不新增配置键/协议/错误码；保留历史。 |
| **D16** | S3 | **测试**：api-gateway：严格解析表驱动（`fail-closed-env.test.ts` + `site-gate.test.ts` 保持）；`ClientGateService` 环境矩阵（两 env 各自未设/空串/非法+null、各自真值+null（app 真值只拒 app、h5 真值只拒 h5、两者都设两端皆拒）、非法仅影响本端、last-good 快照 true/false/坏值/键缺按快照 per-key 优先、snapshot 切换、env 真值下快照为 false/true 时按快照；每 env 启动 warn、按端 active warn 首次必打 `Date.now()=0`、按端 5s 限频、不泄值）；`ClientGateMiddleware`（app/h5 各自 env 真值+快照 null ⇒ 对应端 403/10008+blocked 计数+warn、另一端放行、未识别端与豁免放行；快照 false/true 优先；env 未设回归）；WS 握手（真实 `ClientGateService` + 假 cache：对应 env 真值+快照 null ⇒ 对应端拒 10008（`system.error` 帧+`disconnect(true)`、零验签/下游）、另一端放行、未识别端放行、快照 false/true 优先、env 未设+null 放行回归）。user-service：`config-cache.test.ts` 环境矩阵 + warn 判别；`auth.service.test.ts` 集成（真实 `ConfigCacheService`：env 真值+快照 null ⇒ `register` 11008/403 且零手机锁/查库/货币/落库；env 未设+null 既有放行；env 真值+快照显式 true/false 优先）。所有 env 测试先设再构造、`afterEach`/`finally` 还原 `process.env`（含把两个新端闸 env 加入既有相关测试文件 before/after 清理，防宿主环境污染既有日志计数/真链探针）、Logger sink 还原；既有测试在 env 未设时保持绿且日志计数断言不受影响。 | 覆盖严格解析、两键独立、快照优先、last-good、warn 限频/不泄值、HTTP/WS 两路径、真实注册闸集成与测试隔离。 |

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
local idxType = redis.call('TYPE', KEYS[4])
local idxTypeName = idxType.ok or idxType
if idxTypeName ~= 'set' and idxTypeName ~= 'none' then
  return { 'invalid-state' }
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
- 失配分支先 `DEL` 再 `SREM`（顺序不影响原子性；索引类型已在失配分支之前预检，坏类型返回 `invalid-state` 且不改键；与旧 `cleanupClaims` 吞错返回 expired 差异登记为 fail-closed）。
- 响应严格：非数组/长度≠1/非 string/未知值 ⇒ `invalid rotate session response`；`invalid-version`/`invalid-state` 明确 Error，TokenService 统一映射 503。

#### 3.1.2 `src/auth/token.service.ts`

- import `rotateSession`；`rotate` 改为：verify → `expectedVer`/`familySid` → `sign` access/refresh（同 `ver`/`sid`/`mcp`）→ 单次 `rotateSession`（异常 ⇒ `upstreamError()`）→ `expired` ⇒ `{ok:false, code: TOKEN_EXPIRED}` / `ok` ⇒ 返回新对（代码见 D3）。
- 移除 `safeVersion`/`cleanupClaims`/`cleanupNewPair`（不再被引用；确认 `readSessionVersion` 仍由 `currentVersion` 使用）。
- 头注更新：轮换是单段 Lua 原子占用+写入+入索引；版本失配清理/唯一胜者/legacy 保留/响应歧义残余。

#### 3.1.3 测试

见 D5。fake Redis（`token.service.test.ts` / `auth.service.test.ts` / `session-store.test.ts`）新增 `ROTATE_SESSION_LUA` 分支，按脚本真实语义同步执行；既有断言按 D5 迁移并保留/增强判别力；opt-in 契约追加真实 Lua 用例。

### 3.2 S2 currency-service

#### 3.2.1 `src/ads/claim-lua.ts`（新，纯常量）

```ts
/** 条件删索引：仅当索引当前值 === 观察值时删除；返回 1/0。KEYS[1]=relief:claim:u:{userId}；ARGV[1]=observed。 */
export const CONDITIONAL_DEL_CLAIM_INDEX_LUA = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

/**
 * 条件写 done：记录存在、可解析为 table、userId/date 为 string 且匹配预读快照、
 * state == 'issued'、result 为 nil 或四枚举 string ⇒ SET done JSON EX ARGV[4] + DEL 索引，返回 1；
 * 否则返回 0（幂等 no-op，不覆盖胜者 result、不删索引）。
 * KEYS[1]=relief:claim:{nonce}；KEYS[2]=relief:claim:u:{userId}；
 * ARGV[1]=doneJson、ARGV[2]=userId、ARGV[3]=date、ARGV[4]=doneTtl(172800)。
 */
export const MARK_CLAIM_DONE_LUA = `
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
redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[4])
redis.call('DEL', KEYS[2])
return 1
`;
```

- `claim.service.ts` import 并 re-export 两常量；测试 helper 从 `claim-lua.ts` import（纯常量模块，无 Nest 装饰器副作用）。
- `FakeRedis.eval` 必须按上述两段文本的**精确语义**同步模拟（包括 JSON 拒绝规则与 `SET EX`/`DEL` TTL 清理），但脚本本身由真实 Redis 契约验证；本地补静态文本断言防止 fake 与脚本同时漂移（见 §4.2）：条件删含 `GET`/`==`/`DEL`/`return 0`；markDone 含 `pcall(cjson.decode`、`type(rec) ~= 'table'`、`ARGV[2]`/`ARGV[3]`、`rec.state ~= 'issued'`、`ARGV[4]`、四枚举、`SET`+`EX`、`DEL KEYS[2]`、`return 0/1`。

#### 3.2.2 `src/ads/claim.service.ts`

- 导入两段脚本；`parseClaimFlag(raw)` 严格解析 0/1（见 D7/D8）。
- `conditionalDelIdx`：`eval(CONDITIONAL_DEL_CLAIM_INDEX_LUA, 1, idxKey(userId), observed)` + `parseClaimFlag`。
- `markDone`：`readRecord(nonce)`（null/非 issued/畸形 ⇒ 直接 return，不调 eval）→ 构造 doneJson → `eval(MARK_CLAIM_DONE_LUA, 2, recKey(nonce), idxKey(rec.userId), doneJson, rec.userId, rec.date, String(RELIEF_CLAIM_DONE_TTL_SECONDS))` → `parseClaimFlag`；外层 catch 仍包 `ClaimTransientError`（`ClaimTransientError` 原样上抛）。
- 头注更新：Lua 等价物、条件删/条件写语义、N131 关闭、故障分类不变。
- `findOrCreate`/`read`/`readRecord`/`todayShanghai`/常量/类型不变。

#### 3.2.3 测试

见 D9。`FakeRedis.eval` 按脚本常量精确识别；同步原子执行；`calls` 记 `{op:'eval', key: keys.join(','), value: script}`（或等价）；`failKeys` 命中任一 `KEYS` 抛错；`injectBefore('eval', fn, { key })`：`key` 省略或**任一 `KEYS` 命中**即在被执行前注入；fake 的 JSON 形状校验与 D8 Lua 口径逐条一致（`result:null`/数组/标量/尾随垃圾/非法枚举均视为不合法）。`ad-callback.test.ts` 写入失败注入点由 `exec` 迁移为 `eval` 并保留全部落序断言。

### 3.3 S3 user-service + api-gateway

#### 3.3.1 api-gateway

- `src/auth/fail-closed-env.ts`（新）：`FAIL_CLOSED_WARN_INTERVAL_MS = 5_000`、`FailClosedEnvParse`、`parseFailClosedEnv`（严格解析，见 D11）。
- `src/auth/site-gate.service.ts`：改为导入并复用 `parseFailClosedEnv`/`FAIL_CLOSED_WARN_INTERVAL_MS`；保留 `BREAK_GLASS_ENV`、`export const MAINTENANCE_WARN_INTERVAL_MS = FAIL_CLOSED_WARN_INTERVAL_MS;`、`export type BreakGlassEnvParse = FailClosedEnvParse;`、`export function parseBreakGlassEnv(raw) { return parseFailClosedEnv(raw); }`；`SiteGateService` 行为/日志/测试不变。
- `src/auth/client-gate.service.ts`：见 D13（`CLIENT_APP_FAIL_CLOSED_ENV`/`CLIENT_H5_FAIL_CLOSED_ENV`、两 env 各自 `parseFailClosedEnv`、`Logger`、构造按 env 启动 warn、`allows(platform)` 快照 null 分支按端判定 + 按端 5s 限频状态 warn、有快照既有口径完全忽略 env；注释同步「两键独立 + 冷启按端 break-glass」）。

#### 3.3.2 user-service

- `src/config/config-cache.service.ts`：见 D12（`REGISTER_FAIL_CLOSED_ENV`、`REGISTER_FAIL_CLOSED_WARN_INTERVAL_MS`、`parseRegisterFailClosedEnv`、构造启动 warn 字段、`registerEnabled()` 快照 null 分支 + 5s 限频状态 warn；快照存在既有口径）。头注补充 break-glass env 说明（非测试 env）。
- `AuthService.register` 不改。

#### 3.3.3 部署物料与文档

- `docker-compose.yml`：user-service 增 `AUTH_REGISTER_FAIL_CLOSED` 空默认透传行；api-gateway 增 `CLIENT_APP_FAIL_CLOSED` 与 `CLIENT_H5_FAIL_CLOSED` 空默认透传行（带注释）；`k8s/base/configmap.yaml` 增三空默认键；`k8s/base/user-service.yaml` 增 `AUTH_REGISTER_FAIL_CLOSED`、`k8s/base/api-gateway.yaml` 增 `CLIENT_APP_FAIL_CLOSED`/`CLIENT_H5_FAIL_CLOSED` 的 `configMapKeyRef(optional: true)` env。
- 文档：见 D15（`design.md` §2.3 表/§5.1/§7.1/§7.2/§11、`emergency-playbook.md`、`first-deploy.md`、kill-switch spec、client-access-gate design/spec、第九批 spec、`deviation-ledger.md`、`design-md-ai-rollout.gate.test.ts` `NEW_ENVS`、api-gateway config-cache 注释、旧 spec 残余注记）。

---

## 4. 测试判据

### 4.1 S1 user-service

- `session-store.test.ts`（扩展，既有全部用例保留）：
  - `ROTATE_SESSION_LUA` 文本含 `GET`/`TYPE`/`DEL`/`SREM`/`SADD`/`EXPIRE`/`SET`/`'ok'`/`'expired'`/`'invalid-version'`/`'invalid-state'`、`KEYS[5]`/`ARGV[8]`，不含 `INCR`；索引写入命令（`SADD`）位于新会话键 `SET` 之前；`TYPE` 预检在失配分支之前。
  - `rotateSession` 调用参数逐字（5 KEYS、8 ARGV；`expectedVersion` 正常十进制串；非安全整数/负数/字符串 ⇒ `''`）；严格响应：`['ok']`/`['expired']` 正常；`['invalid-version']`/`['invalid-state']` 明确 Error；`null`/`''`/`[]`/`['ok','x']`/`['weird']`/`[1]`/`{}`/`true` ⇒ `invalid rotate session response`；eval 异常上抛。
  - fake 语义：成功轮换状态（旧 refresh 删除、旧 access 保留、新键值/TTL、索引成员/TTL、版本不变）；版本失配（删旧 refresh+SREM、无新键、索引仅旧 access、版本不变）；坏版本值/坏索引类型（不改键、返回对应状态）；`DEL` 得 0（重放/已占用）返回 expired 且不 SREM/不写新键；与 `revokeSessionFamily` 两序（rotate→logout 族全删同族含新对；logout 族→rotate 返回 expired 且无新键）。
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
    - `markDone`：issued→done JSON 精确 `{userId,date,state:'done',result}`、TTL 172800、索引删除；缺失/已 done/畸形 JSON/形状不符/非法 result 在预读即 no-op（不调 eval）；**预读后 eval 前对手改记录驱动 Lua 内校验**：改 done / 非 issued / 畸形 JSON / 数组 / `null` / 标量 / 缺字段 / userId 或 date 不同 / `result:null` / 非法 result / 尾随垃圾 JSON ⇒ 返回 0、不覆盖、不 DEL 索引、不抛；重复 markDone 第二次不调 eval、不覆盖；竞败（预读后对手写 done:replayed，经 `injectBefore('eval')`）⇒ 不覆盖胜者 result、不执行 DEL idx（对方未删则索引仍在）、resolve；TTL/EX 参数精确 172800（`vi.spyOn(redis,'eval')` 或 `calls` 记录 args）。
    - 同实例并发请求面：两个 `ClaimService` 共用同一 FakeRedis 并发 `findOrCreate('u-1')` ⇒ 两者同一 nonce、store 恰两键（记录 issued + 索引指向它）、无孤儿记录；多轮/多用户皆成立；并发 `markDone(granted)`/`markDone(replayed)` ⇒ 最终 done 且 result 为双方之一、索引删除、双方 resolve。
    - 故障：eval reject / 严格响应负例（`null`/`''`/`2`/`-1`/`1.5`/`'01'`/`{}`/`true`/`[]`）⇒ `ClaimTransientError`，记录保持 issued、索引保留；`findOrCreate` 外层同样包 `ClaimTransientError`。
  - FakeRedis eval 语义自证（新组）：脚本精确识别/未知脚本抛错/原子性（`injectBefore('eval')`，多 KEYS 按任一命中）/`failKeys` 抛错/`calls` 记录（只记一条 `{op:'eval', key: keys.join(','), value: script}`，内部直接操作共享存储与 TTL 表，不产生额外 `set`/`del` calls 或触发 set/del 注入）。
  - 脚本静态断言：`CONDITIONAL_DEL_CLAIM_INDEX_LUA` 含 `GET`/`==`/`DEL`/`return 0`；`MARK_CLAIM_DONE_LUA` 含 `pcall(cjson.decode`、`type(rec) ~= 'table'`、`ARGV[2]`/`ARGV[3]`/`ARGV[4]`、`rec.state ~= 'issued'`、四枚举字符串、`'SET'`+`'EX'`、`DEL`（KEYS[2]）与 `return 0`/`return 1`。
- `ad-callback.test.ts`：写入失败落序用例注入点 `injectBefore('exec')` → `injectBefore('eval')`，全部断言（transient、apply 已提交、记录保持 issued、granted 计数、重投账本先行 replayed 不再增金额/流水）保持不弱化；文件头/注释同步。
- `claim.service.redis-contract.test.ts`（opt-in）：真实 Redis 执行两脚本：条件删等/不等/缺失；markDone issued→done（EX 172800 检查 `TTL` 约 172800、索引删除、JSON 精确）、非 issued/缺失/畸形/数组/`null`/`result:null`/字段不匹配 no-op、并发两 result 保留先落胜者、二次 no-op；无 env skip 并登记。
- 其他 currency-service 广告/回调/钱包/relief 测试保持绿（若 `relief.test.ts` 的 `calls` 过滤受同步 `eval` 调用影响，仅调整过滤口径并说明）。

### 4.3 S3 user-service + api-gateway

- api-gateway：
  - `fail-closed-env.test.ts`：`parseFailClosedEnv` 全表（`undefined`/`null`/`''`；`'1'`/`'true'`/`'TRUE'`/`'True'`/`' true '`/`'\ttrue\n'`；`' '`/`'0'`/`'false'`/`'FALSE'`/`'on'`/`'yes'`/`'2'`/`'enabled'`/`'t'`）；`site-gate.test.ts` 既有解析/服务用例保持绿。
  - `client-gate.service.test.ts`（新）：两 env 各自未设/空串+快照 null ⇒ allows(app/h5)=true 无 warn；仅 `CLIENT_APP_FAIL_CLOSED` 非法非空+null ⇒ app true + 启动 ignored warn 1 条（不回显原始值如 `'secret-ish'`）+ 无 active warn，h5 仍 true；仅 `CLIENT_APP_FAIL_CLOSED='1'` + null ⇒ app false、h5 true + app 启动 enabled warn 1 + app active warn 首次必打（`Date.now=0`）+ 5s 限频（app 多次调用 1 条、推进 5s 2 条；h5 不受影响无 active warn）；仅 `CLIENT_H5_FAIL_CLOSED='true'` + null ⇒ h5 false、app true；两 env 皆真值⇒两端皆 false、各启动 warn/各 active warn；快照存在（true/false/键缺/坏值 `'false'`/0）env 真值完全忽略、按快照 per-key、无 active warn；last-good 快照切换 true→false→true 随快照（env 设/未设）；`'true'`/`' TRUE '` 形式生效。
  - `client-gate.middleware.test.ts`：仅 app env 真值+快照 null：app 头 ⇒ 403+`{code:10008,...}`、blocked_total{app}+1、blocked warn；h5 头 ⇒ 放行（不被 app env 影响）；仅 h5 env 真值对称；两 env 真值两端各被拒；无头 ⇒ 放行+unidentified+1；3 豁免路径带头 ⇒ 放行且不计 blocked/unidentified；快照 false + 对应 env 真值 ⇒ 放行（快照优先）；env 未设+null ⇒ 放行回归；既有全部用例保持绿且日志断言不受影响（env 未设无新增 warn）。既有测试文件 before/after 清理两新 env（防宿主环境泄漏）。
  - `client-gate.socket.test.ts`（或新 describe）：真实 `ClientGateService` + 假 cache：app env 真值+快照 null ⇒ app 有效令牌握手被拒（`system.error{10008}` 帧 + `disconnect(true)`、`jwt.verify` 零调用、零下游），h5 正常建连；h5 env 真值对称；未识别平台（缺省/非法）⇒ 正常进入 verify/下游；快照 `{app:false,h5:true}` / true 时按快照（即使 env 未设或真值）；env 未设+null ⇒ 放行回归。env/Logger 还原。
- user-service：
  - `config-cache.test.ts`：`parseRegisterFailClosedEnv` 全表；env 未设/空串+快照 null ⇒ true 无 warn；非法非空+null ⇒ true + 启动 ignored warn 1（不回显值）+ 无 active warn；真值（`'1'`/`'true'`/`' TRUE '`）+null ⇒ false + 启动 enabled warn 1 + active warn 首次必打（`Date.now=0`）+ 5s 限频（多次调用 1 条、推进 5s 2 条）；快照存在（`false`/`true`/缺键/坏值 `'false'`）env 真值下按快照且无 active warn；last-good 快照切换（refresh 更新）随快照；既有 `registerEnabled` 用例保持绿（env 未设）；既有 `ENV_KEYS` 清理纳入 `AUTH_REGISTER_FAIL_CLOSED`（防宿主环境污染精确日志计数）。
  - `auth.service.test.ts`：真实 `ConfigCacheService`（不调 `onModuleInit`/或构造后快照 null）：env `AUTH_REGISTER_FAIL_CLOSED=1` + 快照 null ⇒ `register` 拒绝 `REGISTER_DISABLED`/403，`redis.set`（手机锁）零调用、`repo.findByPhone`/`repo.create` 零调用、`currency.apply`/`agentBind` 零调用；env 未设 + 快照 null ⇒ 注册正常成功（既有行为）；env `'1'` + 快照 `{auth.registerEnabled:true}` ⇒ 注册成功（快照优先）；env `'1'` + 快照 `{auth.registerEnabled:false}` ⇒ 11008（快照优先）。env 先设再构造、finally 还原、Logger sink 还原。
- 部署/机械闸：`node scripts/verify-k8s-manifests.mjs` 通过；compose 三行存在（静态文本核验，无 Docker 时登记边界）；`packages/shared/test/design-md-ai-rollout.gate.test.ts` 通过（`NEW_ENVS` 含三项 + §2.3 表）。
- 全量回归：见 §6。

---

## 5. 错误处理、边界与显式残余

### S1

- **Lua 响应与错误映射**：`rotateSession` 对非法响应/`invalid-version`/`invalid-state`/`eval` 异常均抛错；`TokenService.rotate` 统一 `DomainError(UPSTREAM_UNAVAILABLE)`（503/10007）。`expired`（版本失配/旧 refresh 缺失或已被占用）返回 `TOKEN_EXPIRED`，**不返回也不写入新对**（内存中已签名的过期形态丢弃）、不写键。版本失配时清理旧 refresh（`DEL`+`SREM`，同旧 `cleanupClaims`）；`invalid-version`/`invalid-state` 在写任何键前返回（不删键；损坏索引 + 失配由旧「吞错返回 expired」变为 `invalid-state` 503，登记为 fail-closed 差异）。
- **EVAL 响应歧义**：脚本已执行但响应丢失/超时 ⇒ 503；旧 refresh 已消费、新对已写入并索引但未返回客户端（客户端重试旧 refresh 得 `TOKEN_EXPIRED`，需重登；`logout` 族/`revokeAll` 可撤销新对；TTL 自然过期）；脚本未执行（连接失败/超时前） ⇒ 旧 refresh 仍在，重试可成功。与既有 logout EVAL 歧义同族，登记不新增重试/幂等票据。
- **脚本中途失败（OOM/运行时异常）**：索引更新先于会话键写入 ⇒ 最坏「旧 refresh 已消费、索引含无会话键 jti、无新令牌可用」fail-closed 503；不会出现未入索引的可存活新对；孤儿索引成员由 `logout`/`revokeAll`/7d TTL 清理（与既有缺失键成员残余同族）。
- **并发**：单段 Lua 串行化：`logout` 族 Lua 与 `rotate` 任一先序安全（先 rotate ⇒ 新对已索引且值=sid 被族删；先 logout ⇒ 旧 refresh 已删，rotate `DEL` 得 0 拒绝）；`revokeAll` 先 ⇒ 入口版本失配拒绝；后 ⇒ 新对已索引被删且版本递增拒绝新令牌。**关闭**第八批 `DEL` 后写入窗口残余。`issuePairAtVersion` 登录签发非原子维持（新 sid 与 logout 族不匹配；不属本残余）。【2027-01-01 第十一批注记：上述「登录签发非原子维持」已关闭——改单段 `ISSUE_SESSION_PAIR_LUA` 原子写入，保留快照版本语义/EVAL 响应歧义等残余】。
- **legacy/索引缺失/多页签/边界输入/at-most-once**：维持第八/九批登记残余（legacy 链、旧实例混跑降级、索引丢失无版本兜底、多页签极端并发、直接调用缺 userId/跨用户 refresh、pub/sub at-most-once、`system.error` best-effort、旧客户端拒绝 `logout`）。
- **不做**：不新增键/配置/协议/迁移/客户端；不改 `issuePair` 签发写入；不改 `AuthService.logout`。【2027-01-01 第十一批注记：`issuePairAtVersion` 签发已改单段 `ISSUE_SESSION_PAIR_LUA`，见第十一批 spec；保留历史】。

### S2

- **条件删/条件写语义**：Lua 单段原子；`conditionalDelIdx` 仅 `GET == observed` 才 `DEL`；`markDone` 预读 `readRecord`（缺失/畸形/非 issued ⇒ 直接 no-op 不调 eval），Lua 再次校验当前记录（JSON 可解析、`userId`/`date` string、`state==='issued'`、`result` 合法或缺省、字段与预读快照一致）后 `SET done EX 172800` + `DEL idx`；不一致/竞败/已终态/畸形 ⇒ 0 no-op（不覆盖胜者 `result`、不删索引、不抛错）。
- **故障语义**：`eval` 异常/严格响应非法（非 0/1）/Redis GET 异常 ⇒ `ClaimTransientError`（外层 GET 503 / 回调 5xx 可重投）；记录保持 issued、索引保留；`findOrCreate` 仍至多 2 轮、NX 补偿/条件删/返回语义不变；`markDone` 0 返回为幂等成功。
- **无新增**：键名/值/TTL/指标/落序/配置/迁移/协议/客户端不变；不改 `ad-callback.service.ts`/wallet/relief；不新增错码。失败注入下 `markDone` 的预读 GET 与 eval 之间被对手写 done ⇒ Lua 判 0，无覆盖。**既有残余（不在本批范围）**：`findOrCreate` 复用分支的 `MULTI EXPIRE rec 900 + EXPIRE idx 900`（无 WATCH）与并发 `markDone` 之间仍可能把 done 记录 TTL 从 172800 缩短到 900（索引已删，金钱面由 `actionId` 幂等兜底）；本批不改 `findOrCreate`，在 N131 注记显式声明不随 Lua 化关闭。【2027-01-01 第十一批注记：上述 L7 残余（复用续期 MULTI EXPIRE 缩短 done TTL）已在第十一批关闭——复用续期改 `RENEW_CLAIM_LUA` 条件续期（返回 0 零写入 + 有界重新观察收敛）；保留历史】。
- **真实 Redis 验证边界**：fake 仅模拟脚本语义；真实 Lua 由 `claim.service.redis-contract.test.ts`（opt-in `REDIS_CONTRACT_URL`）与权威轮/有 Redis 环境验证；本机无 Redis/Docker ⇒ skip 并登记。

### S3

- **env 解析**：三个 env（`AUTH_REGISTER_FAIL_CLOSED`、`CLIENT_APP_FAIL_CLOSED`、`CLIENT_H5_FAIL_CLOSED`）各自独立严格解析：未设/空串 = 关（无 warn）；trim+lowercase 后仅 `'1'`/`'true'` = 开（对应 env 启动 enabled warn）；其它非空值 = 关 + 启动 ignored warn（不回显原始值）。env 视为静态（构造时读取；生产修改需重建容器/滚动重启 Pod）。
- **有快照优先**：`snapshot !== null` 时完全忽略 env：注册闸按 `typeof value === 'boolean' ? value : true`；端闸按 `snap[key]?.value !== false`（两键独立）；`snap === null` 且对应 env 真值才拦截（注册 403/11008 零副作用；端闸对应端拒绝 10008，另一端不受影响，未识别桶/豁免不变）；last-good 刷新失败快照保持非 null ⇒ 忽略 env；快照到达自动恢复按快照。
- **日志**：注册闸每实例至多 1 条启动 warn（enabled 或 invalid 二选一）且不回显值；端闸每 env 各至多 1 条启动 warn（两 env 可各 1 条）且不回显值；active 状态 warn 限频 5s（注册闸实例级；端闸按端）且每端首次必打（`Date.now()` 初始 `-Infinity`），仅在快照 null 且对应 env 真值触发；不打印 env 原始值/请求敏感信息。`ClientGateMiddleware` 既有 blocked warn 每请求一条（无限频）在冷启窗口日志量增大，本批不改中间件，playbook 风险段注明。
- **残余/风险**：非维护/非应急期误设 env + config-service 冷启不可达 ⇒ 新 Pod 在快照到达前拦注册/拒对应端（启动/状态 warn 可辨识；文档要求应急后摘除）；端闸按端 env 保留「两键独立」，误设一端只影响该端；只作用对应服务；非安全边界；不覆盖边缘直连面；k3s `deploy-k3s.sh` 重放清单回落空默认（playbook 写明）；env 变更需重建/滚动重启；注册闸 env 不影响其他服务的 `ConfigCacheService` 副本。
- **测试隔离**：env 先设再构造实例；`afterEach`/`finally` 还原 `process.env`（含把三新 env 纳入既有相关测试文件的清理）；Logger sink/override 用后还原；既有 env 未设测试的日志计数断言不受影响。

---

## 6. 风险与验证

- **S1**：fake 与真实 Lua 语义差异 ⇒ opt-in 契约覆盖全部返回分支/清理/索引/TTL/与族撤销两序；`TYPE` 预检返回值形态在真实 Redis 为 `{ok=...}`（契约测试验证）；`cleanupClaims`/`cleanupNewPair` 移除后确认无引用/无 lint 报错；既有测试中绑定 `set` 次数/`del` 注入/三连 `get` 的断言按实现迁移但保留/增强判别力（单次 `eval` + 状态断言）。
- **S2**：Lua `cjson.decode` 对畸形/非对象/数组/`null`/`result:null` JSON 的返回形态（fake 与真实 Redis 契约覆盖，fake 校验口径按 D8 与真实 Lua 对齐）；done JSON 字段顺序由 Node `JSON.stringify` 保持；FakeRedis `eval` 精确脚本识别防止假绿/漂移；`injectBefore('eval')` 多 KEYS 按任一命中；既有 `claim.service.test` 机制断言迁移并保留反例判别力；`ad-callback.test` 注入点迁移 `exec`→`eval` 保持落序断言；`relief.test` 等 `calls` 过滤口径核对。
- **S3**：三 env 读取时机/测试泄漏（先设再构造、还原并纳入既有测试清理）；Logger 全局 override 还原；兼容站点维护闸既有测试/日志；端闸两键独立（app/h5 env 互不影响）；端闸/注册闸在快照非 null 时零行为变化；compose/k8s 透传静态核验（3 env）+ `verify-k8s-manifests.mjs`；`design.md` §2.3 表与 `NEW_ENVS` 增三项同步；旧 spec/dedicated 文档注记保留历史。
- **全量验证**：`npm -C <pkg> test` / `run lint` 覆盖 protocol、user-service、api-gateway、apps/client、config-service、shared、payment-service、room-service、robot-service、currency-service、tools/conformance；`node scripts/verify-admin-static.mjs`、`node scripts/admin-players-probe.mjs`、`node scripts/admin-config-tabs-probe.mjs`、`node scripts/verify-monitoring.mjs`、`node scripts/verify-k8s-manifests.mjs`。无 Redis/Docker 时 opt-in 契约 skip、不跑真栈 conformance（登记边界）；每任务独立 commit（尾行 `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`）；未授权不推送/不部署/不打 tag/不合并 master。

---

## 7. 涉及文件

- **S1 user-service**：`src/auth/session-store.ts`、`src/auth/token.service.ts`；`test/session-store.test.ts`、`test/session-store.redis-contract.test.ts`、`test/token.service.test.ts`、`test/auth.service.test.ts`；文档 `docs/design.md`、`docs/superpowers/plans/deviation-ledger.md`（R28）、`docs/superpowers/specs/2026-12-31-session-sid-family-design.md`、`docs/superpowers/specs/2026-12-31-account-security-design.md`、`docs/superpowers/specs/2026-12-31-session-revocation-realtime-design.md`、`docs/superpowers/specs/2026-12-31-logout-session-revocation-design.md`。
- **S2 currency-service**：`src/ads/claim-lua.ts`（新）、`src/ads/claim.service.ts`；`test/helpers/fake-currency-db.ts`、`test/claim.service.test.ts`、`test/ad-callback.test.ts`、`test/claim.service.redis-contract.test.ts`（新）；文档 `docs/superpowers/plans/deviation-ledger.md`（N131）、`docs/superpowers/specs/2026-10-11-ads-relief-spec.md`、`docs/superpowers/specs/2026-10-11-ads-relief-design.md`。
- **S3 api-gateway**：`src/auth/fail-closed-env.ts`（新）、`src/auth/site-gate.service.ts`、`src/auth/client-gate.service.ts`、`src/config/config-cache.service.ts`（仅注释）；`test/fail-closed-env.test.ts`（新）、`test/client-gate.service.test.ts`（新）、`test/client-gate.middleware.test.ts`、`test/client-gate.socket.test.ts`（或新 break-glass socket 测试）。
- **S3 user-service**：`src/config/config-cache.service.ts`；`test/config-cache.test.ts`、`test/auth.service.test.ts`。
- **S3 部署/文档**：`docker-compose.yml`、`k8s/base/configmap.yaml`、`k8s/base/user-service.yaml`、`k8s/base/api-gateway.yaml`；`docs/design.md`、`docs/ops/emergency-playbook.md`、`docs/ops/first-deploy.md`、`docs/superpowers/specs/2026-12-26-emergency-kill-switch-design.md`、`docs/superpowers/specs/2026-10-15-client-access-gate-design.md`、`docs/superpowers/specs/2026-10-15-client-access-gate-spec.md`、`docs/superpowers/specs/2027-01-01-batch9-consistency-funding-breakglass-design.md`、`packages/shared/test/design-md-ai-rollout.gate.test.ts`、`docs/superpowers/plans/deviation-ledger.md`（紧急止血片/R28）；本 spec、实现计划。

## 8. 审查记录

### 设计对抗审查（2027-01-01，独立 reviewer）

结论：**阻断 0 / 高 1（H1，产品/运维策略决策点）/ 中 6（M1–M6）/ 低 7（L1–L7）**。H1 已交用户拍板；其余全部吸收修订：

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| H1 | 高（决策点） | S3 端闸统一 `CLIENT_GATE_FAIL_CLOSED` 与仓库多处「`client.appEnabled`/`client.h5Enabled` 两键独立、不由单一开关塌缩」承诺冲突；冷启窗口会连带拒绝未关闭的端 | **用户 2027-01-01 裁决：采用按端两个独立 env `CLIENT_APP_FAIL_CLOSED` / `CLIENT_H5_FAIL_CLOSED`**（保留两键独立；统一布尔与单 env 多值均不采用）。已改 §1.1/§2.3/D13/D14/D15/D16/§3.3/§4.3/§5/§6/§7：按端独立拦截/启动 warn/按端限频状态 warn、部署三 env 透传、文档/playbook/机械闸同步。 |
| M1 | 中 | S2 漏改 `ad-callback.test.ts` 写入失败落序用例的 `injectBefore('exec')`（`markDone` 改 eval 后注入永不触发，必红） | 已改 D9/§3.2.3/§4.2/§7：注入点迁移 `injectBefore('eval')`，保留 transient/账本先行/重投 replayed/granted 计数全部断言并同步注释。 |
| M2 | 中 | D5 误称「新增」`session-store.test.ts`/`session-store.redis-contract.test.ts`（均已存在） | 已改 D5/§1.1/§4.1：明确「扩展现有文件，保留既有断言与真实 Lua 契约，追加 rotate 用例」。 |
| M3 | 中 | S2 `markDone` Lua 内 cjson 校验分支缺运行时驱动用例；FakeRedis `injectBefore('eval')` 多 KEYS 匹配语义未定义 | 已改 D9/§3.2.3/§4.2：补「预读后 eval 前对手改记录」各形态（done/非 issued/畸形/数组/null/标量/缺字段/字段不等/`result:null`/非法 result）驱动 Lua 校验分支；`injectBefore('eval', fn, {key})` 定义为「任一 KEYS 命中」并同步既有注入点；真实 Redis 契约补同形态。 |
| M4 | 中 | S1 文档同步/§7 遗漏 `session-sid-family` spec（D6 提到但 §7 无）及 account-security/session-revocation-realtime/logout-session-revocation 旧 spec、`design.md` §5.1 旧措辞 | 已改 D6/§7/§4.1/§5：全部纳入注记清单（保留历史正文）；`design.md` §5.1 头注/轮换/残余措辞同步。 |
| M5 | 中 | S3 文档同步/§7 遗漏 client-access-gate design/spec、playbook 第 74 行矛盾、api-gateway config-cache 注释、`design.md` §5.1 无注册闸内容 | 已改 D15/§3.3/§7/§4.3：纳入 client-access-gate design/spec 注记与 api-gateway config-cache 注释；playbook 第 74 行改写；注册闸残余落点改为 §11.2（§5.1 仅会话/轮换/端闸关联）；playbook 风险注明 blocked warn 每请求一条。 |
| M6 | 中 | S2 `markDone` Lua 校验口径未钉死（`nil` vs `cjson.null`、数组/顶层 null、issued 带 result 等），fake 易与真实 Lua 分叉 | 已改 D8/§3.2.3/§4.2/§5：逐条钉死 `pcall(cjson.decode)`、`type(rec)=='table'`、userId/date string 且匹配 ARGV、`state=='issued'`、`result` 为 nil 或四值 string（`result:null`/数组/null/标量/尾随垃圾均判 0）、额外字段忽略；fake 按同口径实现并加真实契约用例。 |
| L1 | 低 | S1 失配分支 `SREM` 早于 `TYPE` 预检：坏索引 + 版本失配时旧实现吞错返回 expired，新脚本可能删旧 refresh 后抛 WRONGTYPE | 已改 D2/§3.1.1/§5：`TYPE` 预检前移至失配分支之前（坏索引返回 `invalid-state` 且不改键）；差异显式登记 fail-closed；新增坏版本/坏索引用例。 |
| L2 | 低 | D3/§5 写 `expired`「不签新对」但实现先签后 eval | 已改 D3/§5：改为「不返回也不写入新对；过期形态仅在内存中签名后丢弃」。 |
| L3 | 低 | §1.1 写「移除 WATCH/MULTI 依赖」但 `findOrCreate` 续期仍用无 WATCH 的 MULTI EXPIRE | 已改 D7：明确仅移除 WATCH/UNWATCH 与 `conditionalDelIdx`/`markDone` 的 MULTI/EXEC，保留续期 MULTI（原子安全）。 |
| L4 | 低 | 既有测试未清理新 env，宿主环境污染可能致精确日志计数/探针失败 | 已改 D16/§4.3/§5/§6：三新 env 纳入既有相关测试 before/after 清理（config-cache/middleware/site-gate/socket 等）。 |
| L5 | 低 | fake 与真实 Lua 存在盲区（本机无 Redis 契约 skip） | 已改 D5/D9/§4.1/§4.2：脚本文本加 `KEYS[5]`/`ARGV[8]`/`cjson.decode`/`state == 'issued'` 等静态断言；保留 opt-in 契约并在交付报告登记 skip。 |
| L6 | 低 | 端闸 middleware blocked warn 每请求一条无限频，冷启窗口日志量增大 | 不改中间件（沿用既有端闸行为），已在 §5/§4.3/D15 playbook 风险段注明。 |
| L7 | 低 | 范围外既有竞态：`findOrCreate` 复用续期 MULTI EXPIRE 可能把并发落定的 done TTL 缩短到 900 | 不在本批修（遵守 `findOrCreate` 不变）；已在 D9/§5 S2/N131 计划注记显式声明不随 Lua 化关闭，避免误称残余全关。【2027-01-01 第十一批已修关闭：`RENEW_CLAIM_LUA` 条件续期，详见第十一批 spec】。 |

修订后进入实现计划与计划对抗审查。

### 代码审查记录（2027-01-01，独立 reviewer，范围 `a3aa483..d3c5d79`）

结论：**Critical 0 / Important 0 / Minor 8（M1–M8）**，已全部处置：

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| M1 | Minor | S2 `findOrCreate` 的 `eval` reject 与条件删严格响应负例缺直测 | `d3c5d79` 在 `③ findOrCreate` 补 reject/null/''/'01'/2/-1/1.5/{}/true 用例 ⇒ `ClaimTransientError` 且不改索引/不建新记录/无孤儿。 |
| M2 | Minor | `claim.service.test.ts` 与 `fake-currency-db.ts` 头注/两交错用例标题仍描述已移除 WATCH/EXEC 两层 | `d3c5d79` 同步为 Lua eval 观察值比对层说明（保留 fake watch/multi/exec 通用语义与续期 MULTI 说明），用例标题改准。 |
| M3 | Minor | S1 fake 重放断言复用 `a2/r2` 偏弱 | `d3c5d79` 改用未见 `x1/x2` 并断言不存在、索引与 TTL 不变。 |
| M4 | Minor | 端闸测试缺 `CLIENT_H5_FAIL_CLOSED=''` 断言；socket 快照优先用例删除 env 后未重建网关、标题名不副实 | `d3c5d79` 补 h5 空串 + null 无 warn 放行；socket 删 env 后重建网关真正覆盖「env 未设 + 快照 false」；新 describe 还原 `INTERNAL_SERVICE_TOKEN`。 |
| M5 | Minor | `config-cache.test.ts` 新 describe 未还原宿主 `CONFIG_SYNC_*` 原值 | `d3c5d79` 保存/还原两枚宿主 env 原值。 |
| M6 | Minor | playbook 维护小节插入句打断冒号句 | `d3c5d79` 调整顺序。 |
| M7 | Minor | 计划执行状态与 spec 代码审查记录未落盘 | 本提交补全。 |
| M8 | Minor | `session-store.ts` 多余空行；socket 新 describe 亦设 `INTERNAL_SERVICE_TOKEN`（既有写法） | `d3c5d79` 清理空行；新 describe 已还原，既有写法登记。 |

核实通过项（reviewer）：S1 脚本文本/参数/严格解析/错误映射/并发串行序/legacy/ver/mcp/sid/TTL/索引/旧 access 保留与测试；S2 两脚本/预读+Lua 校验/fake 口径一致/竞败不覆盖/并发/静态断言/`ad-callback` 落序迁移；S3 三 env 严格解析/两键独立/快照优先/last-good/启动与按端 5s 限频 warn/HTTP+WS+注册集成/既有维护闸兼容/测试隔离；部署三 env 与文档/机械闸一致；无无关改动。全量验证见实现计划「执行状态」。
