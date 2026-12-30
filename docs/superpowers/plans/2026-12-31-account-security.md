# 玩家账号安全闭环实现计划（2026-12-31）

> 依据：`docs/superpowers/specs/2026-12-31-account-security-design.md`（已通过设计对抗审查并修订）。
> 流程：每任务 TDD（写红测 → 跑红 → 最小实现 → 跑绿 → 单独 commit）；不夹带无关重构。
> 提交尾行按 CLAUDE.md：`Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。
> 环境：无 pnpm/Docker；用 `npm -C <pkg> test/lint`、`node scripts/...`；协议未改无需 protocol build；真栈 conformance 不跑（仅 `tools/conformance` lint/tsc 回归）。

## Global Constraints

- 只改本任务需要的文件；工作区无关改动不提交；不新增配置键、不新增错误码、不改 protocol 包形状。
- `users` 表/实体/原生 SQL 一律使用现有驼峰列名：`passwordHash`、`createdAt`、新列 `mustChangePassword`；禁止出现 `password_hash` / `must_change_password`（文档旧描述同步修正）。
- 迁移时间戳 `1799900000005` 晚于 user-service 现有最新 `1799400000000`；类名 `UserMustChangePassword1799900000005`。
- 会话 Redis 键（两侧各自定义但字符串必须逐字一致）：`session:{jti}`、`session:user:{userId}`（SET，暴露索引）、`session:user:{userId}:ver`（整数版本）。索引 TTL 7 天；版本键无 TTL。
- 任何以用户为键的 Redis/审计/清理必须使用 DB 行规范 `row.id`/`row.phone`（`SELECT ... FOR UPDATE` 返回），不信任路径大小写字符串。
- `TokenService` 的 Redis 故障抛 `DomainError(UPSTREAM_UNAVAILABLE)`（503/10007），不得从 controller 冒泡成 400；限流读写 Redis 故障仍按第三批 fail-open+warn。
- `rotate` 必须按 `claims.ver ?? 0` 显式版本签发并前后复核，禁止重新现读版本签发；旧 refresh 占用仍只用 `DEL` 返回 1。
- 改密/重置：事务内行锁 + 校验 + 更新/审计 + **提交前预撤销**（`revokeAllSessions`，失败回滚）；登录使用 `findByIdForShare`（`FOR SHARE` 与密码事务串行），不做提交后二次撤销；审计 detail 仅 `{mustChangePassword:true}`，不含密码/哈希。网关转发 JSON/CSV 时透传 `Cache-Control`/`Pragma`/`Expires`。
- 客户端 `authedRequest` 改密成功响应不触发重放；错误映射按 `res.code`（10006 而非 HTTP 429）。
- 静态闸检查必须作用域化（玩家页函数/HTML id/`#ar-action` 块），不得使用代理页已有串造成假绿。
- 新测试先红后绿；每次 commit 前跑定向测试 + lint；最终全量验证。

---

## Task 1：会话基础设施 + 迁移/实体 + 密码策略基础

**Files**
- `packages/user-service/src/auth/session-store.ts`（新）
- `packages/user-service/src/auth/auth-rate-limit.ts`（新，纯辅助）
- `packages/user-service/src/users/password-policy.ts`（新）
- `packages/user-service/src/auth/token.service.ts`
- `packages/user-service/src/migrations/1799900000005-UserMustChangePassword.ts`（新）
- `packages/user-service/src/users/users.entity.ts`
- `packages/user-service/src/migrations/1790000000000-RiskControl.ts`（仅注释）
- `packages/user-service/test/session-store.test.ts`（新）
- `packages/user-service/test/password-policy.test.ts`（新）
- `packages/user-service/test/token.service.test.ts`
- `packages/user-service/test/auth.service.test.ts`（fakeRedis 夹具扩展）
- `packages/user-service/test/migration.test.ts`

**Steps（TDD）**
1. 红测：
   - `session-store.test.ts`：键名精确（`session:x` / `session:user:u1` / `session:user:u1:ver`）；`parseSessionVersion` null→0、`'3'`→3、非法（`'abc'`/`'-1'`/`'1.5'`/`'*'`）抛错；fake Redis 按 Lua 语义执行 `revokeAllSessions`（SMEMBERS→DEL 各 session key→DEL 索引→INCR version）并解析返回；`escapeRedisGlob('a*?[]\\')` 结果用于 reauth 扫描（可在后续任务补，但 helper 可先测）。
   - `password-policy.test.ts`：6–64 字符边界（5/6/64/65），UTF-8 72 字节边界（64 ASCII 通过；25 个中文=75 字节拒绝；emoji 4 字节），非字符串/空；返回/抛 `DomainError(BAD_PARAM)` 文案。
   - `token.service.test.ts`：扩展 fakeRedis（get/sadd/srem/expire/eval/incr/del/exists/scan；eval 识别 `REVOKE_ALL_SESSIONS_LUA` 执行删除+版本，其他脚本保留既有语义）；断言 issuePair 两枚 `session:{jti}` + SADD 索引两成员 + EXPIRE 7d + JWT `ver=0`；`mcp:true` 载荷；显式 `expectedVersion`；`rotate` 保留 `mcp`/`ver`、版本不等返回 TOKEN_EXPIRED 不发新对、签发后版本变化清理新对并失败、并发仍恰好一胜；`revokeAll` 删除索引内全部 jti、清索引、版本+1（旧 jti 不可用/rotate 失败）；`revoke(jti,userId)` SREM；旧令牌无 ver 视为 0；Redis 故障（get/set/del/sadd/expire 抛错）抛 `DomainError(UPSTREAM_UNAVAILABLE)`。
   - `migration.test.ts`：导入新迁移；name/类名/13 位时间戳 `1799900000005` 晚于 `1799400000000`；全目录 `export class` 类名与 13 位时间戳唯一；up/down 精确 SQL `ALTER TABLE \`users\` ADD COLUMN \`mustChangePassword\` tinyint(1) NOT NULL DEFAULT 0` / `DROP COLUMN \`mustChangePassword\``；`1790000000000-RiskControl.ts` 动作注释含 `password_reset`（更新该测试断言）。
   - `auth.service.test.ts` 的 fakeRedis 增加 `get/sadd/srem/expire/incr/scan` 与 `REVOKE_ALL_SESSIONS_LUA` 分派（现有用例应保持绿）。
2. 跑红：`npm -C packages/user-service test -- test/session-store.test.ts test/password-policy.test.ts test/token.service.test.ts test/migration.test.ts`。
3. 最小实现：
   - `session-store.ts`：按 spec §3.1（`sessionKey`、`sessionIndexKey`、`sessionVersionKey`、`SESSION_INDEX_TTL_SECONDS=604800`、`REVOKE_ALL_SESSIONS_LUA`、`parseSessionVersion`、`readSessionVersion`、`revokeAllSessions`、`escapeRedisGlob`）。
   - `password-policy.ts`：常量 6/64/72；`validatePasswordPolicy(password, label='密码')`（类型/字符数/UTF-8 字节数；抛 `DomainError(BAD_PARAM, ...)`，文案与 spec D2 一致）。
   - `auth-rate-limit.ts`：从 `auth.service.ts` 抽常量/键函数/Lua/三个 helper；`auth.service.ts` 改为 import 并 `export { ... } from './auth-rate-limit'` 保持现有测试导入路径。
   - `TokenService`：按 spec §3.1；`issuePair(user, expectedVersion?)` 写索引/TTL/ver/mcp；`currentVersion`；`rotate` 版本前后复核/保留 mcp/同一 ver/失败清理；`revoke`/`revokeAll`；所有 Redis 异常包装 `DomainError(UPSTREAM_UNAVAILABLE, '服务暂时不可用，请稍后重试')`；`sessionKey` 从 session-store 再导出。
   - 迁移/实体：`mustChangePassword tinyint(1) NOT NULL DEFAULT 0`；`UserEntity` 增 boolean 列；`RiskControl` 注释列表追加 `|password_reset`；更新 migration 测试注释断言。
4. 跑绿：`npm -C packages/user-service test -- test/session-store.test.ts test/password-policy.test.ts test/token.service.test.ts test/auth.service.test.ts test/migration.test.ts`；`npm -C packages/user-service run lint`。
5. Commit：`feat(auth): 增加按用户会话索引、令牌版本与密码策略基础`。

---

## Task 2：AuthService 强制改密/登录竞态修复/登出索引 + 玩家改密后端

**Files**
- `packages/user-service/src/auth/auth.service.ts`
- `packages/user-service/src/users/users.controller.ts`（logout 透传 `X-User-Id`）
- `packages/user-service/src/users/account-security.service.ts`（新）
- `packages/user-service/src/users/account-security.controller.ts`（新）
- `packages/user-service/src/users/users.module.ts`
- `packages/user-service/src/users/users.dto.ts`（RegisterDto 密码上界中文文案）
- `packages/user-service/test/auth.service.test.ts`
- `packages/user-service/test/auth.controller.test.ts`
- `packages/user-service/test/account-security.service.test.ts`（新）
- `packages/user-service/test/account-security.controller.test.ts`（新）
- `packages/user-service/test/register.dto.test.ts`

**Steps（TDD）**
1. 红测：
   - `auth.service.test.ts`：
     - 登录/注册返回 `user.mustChangePassword`（注册 false；登录行 `true`/1 ⇒ true，令牌含 `mcp:true`）；refresh 保留 `mcp`；`issue` 传显式 `expectedVersion`。
     - 登录竞态：可控 Promise 使“读版本→findByIdForShare”与重置/版本+1 交错；断言最终 `issuePair` 收到快照版本（新行 `mustChangePassword=true` 产生 mcp 令牌）；repository 测试断言 `SELECT ... FOR SHARE`。
     - **夹具迁移**：所有既有登录用例的 `repo.findById` 需与 `findByPhone` 返回一致的用户（或统一 helper 同步两者）；不得为了修绿弱化既有断言。
     - register 调用密码策略（65 字符/超 72 字节 BAD_PARAM，且在邀请码/货币/落库之前）；`logout(accessJti, refreshToken, userId)` 把 userId 传给 tokens.revoke。
     - 既有登录/注册/限流/设备/邀请码用例全绿。
   - `auth.controller.test.ts`：logout 带 `x-user-id` 时透传第三参；无头时 undefined 兼容；logout 在 `tokens.revoke` 抛 Redis/DomainError 时返回 503 + 10007（控制器 try/catch → toHttpException，不裸 500）；登录响应携带 `mustChangePassword`。
   - `register.dto.test.ts`：5 字符 / 65 字符 / 中文超限被 DTO 或策略拒绝，消息均为中文（`MinLength` 与 `MaxLength` 都带 `{message:'密码长度须为 6–64 字符'}`）。
   - `account-security.service.test.ts`（changePassword）：
     - 成功：SQL 全文驼峰（`SELECT id, phone, passwordHash, mustChangePassword FROM users WHERE id = ? FOR UPDATE`、`UPDATE users SET passwordHash = ?, mustChangePassword = 0 WHERE id = ? AND passwordHash = ?`）；bcrypt 新 hash；事务内预撤销；清登录/reauth 桶；reauth SCAN 多游标删除（含 `*` 转义）；返回 relogin；限流检查/失败桶用已验签输入 userId，成功清理输入 userId 与规范 row.id 两套 reauth 键；规范 row.id/phone 用于会话撤销/登录桶/扫描。
     - 旧密码错：11002 '旧密码错误'、失败计数 +1（reauth 桶）、事务回滚无写入/无撤销；5 次后第 6 次（含正确）10006 且不查库/不比较；成功清桶。
     - 策略：长度/UTF-8 字节 BAD_PARAM 不计失败不查库；new===old（旧密码正确时）BAD_PARAM '新密码不能与旧密码相同' 不计失败；旧密码错且 new===old 仍 11002 计失败；连续改密（新密码再改）成功。
     - 失败：用户不存在 404；预撤销 Redis 失败回滚（密码不变/无更新）→ 503；bcrypt 异常包装 503；限流 Redis 故障 fail-open+warn；非 DomainError 包装 UPSTREAM_UNAVAILABLE。
   - `account-security.controller.test.ts`：真 Nest/手搭 HTTP：缺 `X-User-Id` 401+10002；body 带伪造 `userId`/`phone` 时 service 只收到头 userId；字段类型错/缺失 400 文案；成功 200 `{code:0,data:{relogin:true}}` + `Cache-Control: no-store`；DomainError 400/401/404/429/503 映射；路由 `/api/users/me/password` 注册（真容器或 app）。
2. 跑红：`npm -C packages/user-service test -- test/auth.service.test.ts test/auth.controller.test.ts test/register.dto.test.ts test/account-security.service.test.ts test/account-security.controller.test.ts`。
3. 最小实现：
   - `AuthService`：`isMustChangeValue`；`issue(user, expectedVersion?)` 传 `mustChangePassword`；`register` 入口 `validatePasswordPolicy(dto.password)`；`login` 两段读（initial findByPhone → `tokens.currentVersion(initial.id)` → `findByIdForShare`（FOR SHARE）→ 状态/密码/签发 expectedVersion），并迁移既有测试夹具；`logout(accessJti, refreshToken?, userId?)`（仅 refresh 失败忽略，access Redis 故障上抛）；`reauth` 不变。
   - `users.controller.ts` logout 读 `@Headers('x-user-id') userId` 并传 `authService.logout(accessJti, dto?.refreshToken, userId)`；`AuthController.logout` 包 `try/catch → toHttpException`（503/10007）。
   - `users.dto.ts` RegisterDto：`@MinLength(PASSWORD_MIN_LENGTH,{message:'密码长度须为 6–64 字符'})` 与 `@MaxLength(PASSWORD_MAX_LENGTH,{message:'密码长度须为 6–64 字符'})`。
   - `account-security.service.ts` 按 spec §3.2 `changePassword`（bcrypt hash 事务外并包装 503；事务内锁读/比对/新≠旧/CAS 更新/预撤销；外层失败记录/包装；清桶/reauth 扫描）。常量导出便于测试；`escapeRedisGlob` 先转义 `\` 再 `*?[]`；`revokeReauthTickets` 多游标 `scan` + `del`，失败 warn。
   - `account-security.controller.ts` 按 spec §3.2；`@Header('Cache-Control','no-store')`；注册到 `UsersModule.controllers` 与 provider `AccountSecurityService`。
4. 跑绿：上述测试 + `auth.service.test.ts` 全量；`npm -C packages/user-service run lint`。
5. Commit：`feat(auth): 玩家修改密码并吊销全部会话`。

---

## Task 3：网关会话版本校验与强制改密门禁

**Files**
- `packages/api-gateway/src/auth/session.guard.ts`
- `packages/api-gateway/src/auth/public-paths.ts`
- `packages/api-gateway/src/auth/jwt.middleware.ts`
- `packages/api-gateway/src/gateway/proxy.gateway.ts`
- `packages/api-gateway/test/session-guard.test.ts`
- `packages/api-gateway/test/jwt.middleware.test.ts`
- `packages/api-gateway/test/proxy.gateway.test.ts`
- `packages/api-gateway/test/gateway.e2e.test.ts`

**Steps（TDD）**
1. 红测：
   - `session-guard.test.ts`：`sessionVersionKey('u1')==='session:user:u1:ver'`；`isActive(jti,userId,ver)`：版本相等 true、不等 false、缺键按 0、`ver` undefined 按 0、非法版本值（`'abc'`/`'-1'`）抛错、`redis.get` 抛错上抛；单参旧调用不读版本。
   - `public-paths`（可放 `jwt.middleware.test.ts`）：`isMustChangeAllowed('POST','/api/users/me/password')` / `('POST','/api/auth/logout')` true；GET、尾斜杠、编码、**大小写变体（原始 path 大小写敏感）**、query 剥离后按 path 判断、其他路径 false。
   - `jwt.middleware.test.ts`：`isActive` 调用参数改为 `(jti, sub, ver ?? 0)`（更新既有断言）；`mcp:true` 对 `/api/rooms`、`/api/pay/orders`、`/api/auth/reauth`、`/api/config`、`/api/auth/logout` 以外路径 403+10003 不注入/不 next；放行 `POST /api/users/me/password` 与 `POST /api/auth/logout`；非 mcp 不变；版本拒绝仍 10004；Redis 故障仍 503；真 SessionGuard+fake Redis 合同用例（ver 匹配/不匹配）。
   - `proxy.gateway.test.ts`：握手 `isActive` 参数 `(jti, sub, ver ?? 0)`（更新既有两处断言）；`mcp:true` 拒绝握手 FORBIDDEN 且 disconnect、不建下游；普通旧令牌放行；版本不匹配/白名单缺失仍 10004；Redis 故障 10007。
   - `gateway.e2e.test.ts`：更新 `isActive` 精确断言（如 mock 需要）。
2. 跑红：`npm -C packages/api-gateway test -- test/session-guard.test.ts test/jwt.middleware.test.ts test/proxy.gateway.test.ts test/gateway.e2e.test.ts`。
3. 最小实现：
   - `session.guard.ts`：`sessionVersionKey`；`parseVersion` 非法抛错；`isActive(jti,userId?,ver?)`。
   - `public-paths.ts`：`isMustChangeAllowed(method, path)`（`POST` + **原始 path 大小写敏感**精确两路径，与 `isLogoutPath` 同口径；不做 `toLowerCase`）。`jwt.middleware.ts`：payload `ver/mcp`；传参；mcp 拒绝 `CodedForbidden(ErrCode.FORBIDDEN,'首次登录请先修改密码')`。
   - `proxy.gateway.ts`：payload `ver/mcp`；传参；session 后、banned/device 前 mcp 拒绝握手 `rejectHandshake(client, ErrCode.FORBIDDEN, '首次登录请先修改密码')`。
4. 跑绿：`npm -C packages/api-gateway test -- test/session-guard.test.ts test/jwt.middleware.test.ts test/proxy.gateway.test.ts test/gateway.e2e.test.ts`；`npm -C packages/api-gateway run lint`。
5. Commit：`feat(gateway): 会话版本校验与强制改密门禁`。

---

## Task 4：网关玩家改密/客服重置路由 + 管理 policy P14

**Files**
- `packages/api-gateway/src/gateway/gateway.controller.ts`
- `packages/api-gateway/src/auth/admin-policy.ts`
- `packages/api-gateway/test/gateway.controller.test.ts`
- `packages/api-gateway/test/admin-policy.test.ts`
- `packages/api-gateway/test/admin.middleware.test.ts`（如需 policy 执行过真链，可补用例）

**Steps（TDD）**
1. 红测：
   - `gateway.controller.test.ts`：
     - `POST /api/users/me/password` 转发 user-service：body 透传、headersOf 仅 `userId`/traceId（**不带 Authorization**）、方法/路径正确、`@HttpCode(200)`；伪造 body userId 不影响转发。
     - `POST /api/admin/users/:userId/reset-password`：路径参数 `encodeURIComponent`（如 `a/b` → `a%2Fb`）、body 传 `null`、headersOf 转 `admin/adminActor/adminRole/trace`、无 Authorization。
     - 真 app 路由登记：`/api/users/me/password`、`/api/admin/users/u1/reset-password`（方法/路径进下游）；原有 lookup/users/:userId 顺序不回归。
     - 真链路 mcp 放行改密/登出、拒绝业务路由（可复用 JwtMiddleware 真 app；至少一条 HTTP 端到端）。
   - `admin-policy.test.ts`：P14：SA/operator true，finance/viewer false；`u1/reset-password/` 归一后命中；大小写折叠；形状负例（`/api/admin/users/reset-password`、`/api/admin/users/a/b/reset-password`、`/api/admin/users/a/reset-password/extra`、`GET` 同路径仍按 P8/读面、`PATCH`/`DELETE` 同路径落 P9 全拒）；源码钉序（P14 在 P9 之前、P8 之后或明确不落死代码）。
2. 跑红：`npm -C packages/api-gateway test -- test/gateway.controller.test.ts test/admin-policy.test.ts`。
3. 最小实现：
   - `gateway.controller.ts` 新增两个 `@Post` 路由（`users/me/password` 在 auth 路由区/或用户路由区；`admin/users/:userId/reset-password` 在 admin users 详情附近；注意 `:userId/reset-password` 不与 `GET :userId` 冲突）。
   - `admin-policy.ts`：P14 严格正则 `/^\/api\/admin\/users\/[^/]+\/reset-password$/`，放在 P9 之前（建议紧跟 P-r5 写面条目区域）。
4. 跑绿：上述测试；`npm -C packages/api-gateway run lint`。
5. Commit：`feat(gateway): 增加玩家改密与客服重置密码路由及权限`。

---

## Task 5：客服重置密码后端（事务/审计/一次性密码）

**Files**
- `packages/user-service/src/users/account-security.service.ts`（扩展 resetPassword）
- `packages/user-service/src/users/admin-users.controller.ts`
- `packages/user-service/test/account-security.service.test.ts`
- `packages/user-service/test/admin-users.controller.test.ts`

**Steps（TDD）**
1. 红测：
   - `account-security.service.test.ts`（reset）：
     - 生成 12 位密码且两次不同（base64url 域）；bcrypt 验证新 hash；`mustChangePassword=1`；SQL 全文：`SELECT id, phone, passwordHash, mustChangePassword FROM users WHERE id = ? FOR UPDATE`、`UPDATE users SET passwordHash = ?, mustChangePassword = 1 WHERE id = ?`、`INSERT INTO risk_actions (user_id, action, actor, reason, review_id, detail) VALUES (?, 'password_reset', ?, NULL, NULL, ?)`；审计 detail 解析恰 `{mustChangePassword:true}`，不含密码/哈希；actor 透传；reason/review_id NULL。
     - 用户不存在 ⇒ 404 11004、事务回滚零审计/零更新/零撤销；预撤销失败 ⇒ 回滚（无更新/无审计/不返回密码）、503；不存在用户不消耗 bcrypt；成功清登录桶（row.phone）/reauth 桶/reauth SCAN；路径 userId 大小写不同但锁定读返回规范 row.id/phone 用于 Redis/审计/扫描；事务失败不返回密码。
   - `admin-users.controller.test.ts`：真 Nest 管线 `POST /api/admin/users/:userId/reset-password`：缺 `X-Admin`/非1 401；缺/非法 `X-Admin-Actor` 401；userId 0/37 长度 400 零服务调用；成功 200 `{code:0,data:{password}}` + `Cache-Control: no-store`；404/503 映射；构造器/provider 更新；既有 lookup/GET detail 回归。
2. 跑红：`npm -C packages/user-service test -- test/account-security.service.test.ts test/admin-users.controller.test.ts`。
3. 最小实现：
   - `AccountSecurityService.resetPassword(userId, actor)` 按 spec §3.2（事务锁读→规范 id/phone→生成/哈希初始密码→更新→审计→预撤销→commit→清桶/reauth）；常量导出；Redis 错误包装 503。
   - `AdminUsersController` 构造器注入 `AccountSecurityService`；新增 `@Post(':userId/reset-password') @HttpCode(200) @Header('Cache-Control','no-store')`，userId 长度校验、`adminActorOf(req)`、错误映射；`UsersModule` 已提供 service；同步 `http/x-admin.guard.ts` 类注释（AdminUsersController 现含写端点 reset-password，不再“只读”）。
4. 跑绿：上述测试 + `admin-users.controller.test.ts` 全量；`npm -C packages/user-service run lint`。
5. Commit：`feat(admin): 客服重置玩家密码（一次性初始密码/审计/强制改密）`。

---

## Task 6：管理后台玩家详情重置密码 UI + 静态闸/探针

**Files**
- `admin/index.html`
- `admin/app.js`
- `admin/style.css`（如复用 `.agents-secret` 可无改动，但按实际）
- `scripts/verify-admin-static.mjs`
- `scripts/admin-players-probe.mjs`

**Steps（TDD）**
1. 红测（先写探针/静态断言再实现）：
   - `verify-admin-static.mjs`：作用域化断言（从 `function resetPlayerPassword` 起截块含 `/api/admin/users/`、`/reset-password`、`重置密码`；`showPlayerDetail` 块含 `重置密码`/`clearPlayerPasswordSecret`；HTML 含 `id="pl-password-secret"`；`#ar-action` 下拉块含 `password_reset` option；保留零 innerHTML）。先运行应红。
   - `admin-players-probe.mjs`：在通用 `/api/admin/users/` 桩之前加 `POST .../reset-password` 专用桩（返回 `{code:0,data:{password:'initPass1234'}}` 并记录请求）；断言详情有「重置密码」按钮、取消确认不发请求、确认后请求 POST 路径、`pl-password-secret` 显示初始密码与“仅显示一次/首次登录/解绑设备”提示、不调详情重拉清空；**点击 `#pl-back-btn` 返回列表后容器清空**；再次打开详情/切换视图/登出后容器清空；operator 可见按钮、finance 无玩家页；`errors.length===0`。先运行应红。
2. 跑红：`node scripts/verify-admin-static.mjs`（预期红）、`node scripts/admin-players-probe.mjs`（预期红）。
3. 最小实现：
   - `admin/index.html`：`#pl-detail` 内加 `<div id="pl-password-secret" class="agents-secret" hidden></div>`；`#ar-action` 加 `<option value="password_reset">password_reset</option>`。
   - `admin/app.js`：`canPlayerWrite()`；`clearPlayerPasswordSecret()`（textContent=''、hidden=true）；`showPlayerDetail` 开头清理 + actionBar 追加「重置密码」按钮（`if (canPlayerWrite())`）；`resetPlayerPassword(row)` 二次确认→清空旧密码→POST `/api/admin/users/${encodeURIComponent(row.userId)}/reset-password`→200 用 textContent 展示密码与提示、不重拉详情→错误分支（403/404/400/handleAuth/0/其他）；`resetPlayers` 清空；`switchView` 离开 players 时清空；**`#pl-back-btn` handler 调用 `clearPlayerPasswordSecret()`**；`showLoginView` 经 resetPlayers 清理。
   - `admin/style.css` 如需要补 `.player-secret`/复用 `.agents-secret`；零 innerHTML。
4. 跑绿：`node scripts/verify-admin-static.mjs`、`node scripts/admin-players-probe.mjs`、`node scripts/admin-config-tabs-probe.mjs`（保持绿）。
5. Commit：`feat(admin): 玩家详情新增重置密码入口与一次性密码展示`。

---

## Task 7：客户端 API/存储/强制改密状态

**Files**
- `apps/client/src/net/rest.ts`
- `apps/client/src/net/storage.ts`
- `apps/client/src/net/token-refresh.ts`
- `apps/client/src/stores/auth.ts`
- `apps/client/src/composables/useGameSession.ts`
- `apps/client/src/main.ts`
- `apps/client/test/account-security.test.ts`（新，前半）
- `apps/client/test/auth-flow.test.ts`
- `apps/client/test/auth-ui-wiring.test.ts`
- `apps/client/test/storage.test.ts`（或现有存储测试）
- `apps/client/test/connection-silent-renew.test.ts`
- `apps/client/test/session-restart.test.ts`
- `apps/client/test/user-profile.test.ts`
- `apps/client/test/storage.test.ts`
- `apps/client/test/token-refresh.test.ts`（补 refresh 保留 mustChangePassword 断言）
- 其他受 `loadSession` 精确对象影响的客户端测试（按失败清单逐一修正，断言加 `mustChangePassword: false`）

**Steps（TDD）**
1. 红测：
   - `account-security.test.ts`：
     - `rest.changePassword` POST `/users/me/password`、body 仅 `{oldPassword,newPassword}`、Bearer、信封解析。
     - `storage` save/load/clear `mustChangePassword`；旧会话无字段 → false；`token-refresh` 刷新成功保留 true。
     - auth store：`applySession` true 保持 page=login、不调用 navigate('lobby')、持久化 true；false 仍 lobby；`hydrate` true 保持 login；`clearLocalSession` 重置 false；`changePassword` 成功 `clearLocalSession('密码已修改，请重新登录')`、清 storage、调 stopSessionHook、回 login；失败码映射（11002 服务端文案、10006、10001、10004/10002/10005 清会话、10007、未知、网络异常 reporter）；`mustChangePassword` 字段在 `saveSession` 调用中保留。
     - `primeGameSessionFactory` 后 `restartGameSession` 可建连（不抛“会话尚未初始化”）；`main.ts` 强制态不调用 `startGameSession`（源码/行为可测）。
   - 更新既有测试预期（红/编译失败）：`loadSession()` 精确对象加 `mustChangePassword:false`；必要时 `auth-flow` hydrate 断言。
2. 跑红：`npm -C apps/client test -- test/account-security.test.ts test/auth-flow.test.ts test/auth-ui-wiring.test.ts test/connection-silent-renew.test.ts test/session-restart.test.ts test/user-profile.test.ts test/storage.test.ts test/token-refresh.test.ts`。
3. 最小实现：
   - `rest.ts` `AuthUser.mustChangePassword?` + `changePassword`。
   - `storage.ts` 字段/键/save/load/clear。
   - `token-refresh.ts` `doRefresh` saveSession 加 `mustChangePassword: stored.mustChangePassword === true`。
   - `auth.ts` state/actions/错误映射；`applySession` true 时 `this.page='login'`（不 navigate），false 走原路径；`clearLocalSession` 重置标志。
   - `useGameSession.ts` 导出 `primeGameSessionFactory`；`main.ts` hydrate 后按 `mustChangePassword` 选择 prime 或 start。
4. 跑绿：上述测试；`npm -C apps/client test`（先跑受影响再全量）；`npm -C apps/client run lint`。
5. Commit：`feat(client): 会话支持修改密码与强制改密状态`。

---

## Task 8：客户端修改密码/忘记密码/强制改密 UI

**Files**
- `apps/client/src/components/ChangePasswordDialog.vue`（新）
- `apps/client/src/components/SettingsDialog.vue`
- `apps/client/src/pages/login/login.vue`
- `apps/client/src/pages/lobby/lobby.vue`
- `apps/client/src/pages/game/game.vue`
- `apps/client/test/account-security.test.ts`（补 UI 用例）
- `apps/client/test/dialog-components.test.ts`（SettingsDialog 新 emit）
- 其他登录页/大厅/游戏页测试（按回归修正）

**Steps（TDD）**
1. 红测（`account-security.test.ts` 等）：
   - `ChangePasswordDialog`：三字段默认 `password`、显示/隐藏切换（text/password）；预检空/6–64/两次不一致/与旧相同的人话；成功调 `auth.changePassword` 后 emit success；失败显示 `auth.error`；提交中禁用/防双击；`forced` 标题/无关闭按钮/遮罩点击与 ESC 均不 emit close/退出登录调 signOut；非 forced 关闭；包含“修改后需重新登录，当前对局将断开”提示；使用独立按钮 class（如 `chg__btn`）或自带 `@include ftl-btn`，通过全组件按钮样式闸与 `ui-tokens`（无裸 hex/1px/px line-height）。
   - `SettingsDialog`：`.settings__password` 存在，点击 emit `openChangePassword`；既有 switch/step/link emit 不变。
   - 登录页：默认 2 输入/1 主按钮/幽灵按钮位置等既有锚点不变；`.login__forgot` 仅登录态显示，点击显示客服指引（含一次性密码/首登改密/换机解绑），无请求/无输入；强制态渲染 `ChangePasswordDialog forced` 且隐藏登录表单，登录成功后不调用 `restartGameSession`；正常登录仍调用。
   - lobby/game：源码或挂载断言 `@open-change-password` 打开 `ChangePasswordDialog`，关闭/成功后收起。
   - 静态闸：`source-boundary.test.ts`、`animations.test.ts`、`import-meta-guard.gate.test.ts`、`entry-mainjs-rewrite.gate.test.ts`、`table-bid-bottom.test.ts`（全组件按钮自持样式）、`ui-tokens.test.ts` 保持绿；新组件无 `innerHTML`/`v-html`/裸 hex/1px/setTimeout/setInterval。
2. 跑红：`npm -C apps/client test -- test/account-security.test.ts test/dialog-components.test.ts test/login-screen.test.ts test/login-layout.test.ts`。
3. 最小实现：
   - `ChangePasswordDialog.vue` 按 spec §3.5/D7；button 使用独立 class（或 `@include ftl-btn` + 自持 `.btn--primary` 背景）；`forced` 模式遮罩/ESC 不关闭；style token 化、无 1px/px line-height；无时钟。
   - `SettingsDialog.vue` 新增 `.settings__password` 按钮 emit。
   - `lobby.vue`/`game.vue` 引入/接线 `changePasswordOpen` 与 `@open-change-password`。
   - `login.vue`：`.login__forgot`/客服指引；`forcedChange` computed 切换渲染强制弹层；`submit()` 在 `signed && auth.mustChangePassword` 时不调用 `restartGameSession()`。
4. 跑绿：`npm -C apps/client test`；`npm -C apps/client run lint`。
5. Commit：`feat(client): 修改密码与忘记密码客服指引及强制改密界面`。

---

## Task 9：shared 脱敏 + 文档同步

**Files**
- `packages/shared/src/logging/redact.ts`
- `packages/shared/test/redact.test.ts`（或现有日志测试）
- `docs/design.md`
- `docs/ops/first-deploy.md`
- `docs/client-protocol.md`
- `packages/shared/src/mahjong/doc-sync.test.ts`（如无需改则不改，跑回归）

**Steps（TDD）**
1. 红测：`packages/shared/src/logging/redact.test.ts`：**文本与对象**两条路径的 `oldPassword`/`newPassword`/`initialPassword`/`old_password`/`new_password`/`initial_password` 均被脱敏；现有 key/负例不变。
2. 跑红：`npm -C packages/shared test -- <对应测试>`。
3. 实现 redact：同时修改 `SECRET_KEY`（文本正则）与 `SECRET_KEY_NAME`（对象键正则）补 6 个键名；`npm -C packages/shared run build`（供服务侧 dist 使用）。
4. 文档：
   - `docs/design.md` §5.1：新增改密端点、会话索引 `session:user:{userId}` / 版本键、`ver/mcp` 载荷、`mustChangePassword` 强制改密门禁、旧令牌兼容与残余；§7.1 修正网关不暴露 `/api/users/*` 的旧表述（例外：`POST /api/users/me/password`，身份 `X-User-Id`，不转发 Authorization）；§7.2 users 表列名修正 `passwordHash`/`createdAt`/`mustChangePassword` 与密码策略；§10.1 Redis 键表新增两键；§11 端点/错误说明（如相关）。
   - `docs/ops/first-deploy.md`：新增「玩家忘记密码/客服重置密码」操作段（后台玩家详情按钮、一次性密码仅展示一次/转交/首登改密/换机需另行解绑、审计在风控处置页签 `password_reset`、并发重置后提交者生效、迁移自动执行、回滚 down 删列注意、Redis 持久化版本键要求）；更新相关表/说明。
   - `docs/client-protocol.md`：端点表补 `POST /api/users/me/password`；登录响应 `user.mustChangePassword`；密码策略 6–64 字符/72 字节/不得与旧相同；10003/10006/11002 说明；忘记密码仅客服指引；`POST /api/admin/users/:userId/reset-password` 管理说明（可加注）。
   - 不新增配置键 → 不改 protocol/config-service/admin 配置计数/probe/docs mahjong 键数；doc-sync 测试保持绿（若 docs/design 无锚点）。
5. 跑绿：`npm -C packages/shared run build` → `npm -C packages/shared test` → `npm -C packages/shared run lint`；`node scripts/verify-admin-static.mjs`；相关 doc 检查。
6. Commit：`docs: 同步账号安全闭环设计/运维/客户端协议与日志脱敏`。

---

## 回归命令与预期

- `npm -C packages/user-service test`（全绿，含新/既有）
- `npm -C packages/user-service run lint`
- `npm -C packages/api-gateway test`（全绿）
- `npm -C packages/api-gateway run lint`
- `npm -C apps/client test`（全绿）
- `npm -C apps/client run lint`
- `npm -C packages/shared test`
- `npm -C packages/shared run lint`
- `npm -C packages/shared run build`
- `npm -C packages/protocol test`
- `npm -C packages/protocol run lint`
- `node scripts/verify-admin-static.mjs`、`node scripts/admin-players-probe.mjs`、`node scripts/admin-config-tabs-probe.mjs`（保持绿）
- `npm -C tools/conformance test`
- `npm -C tools/conformance run lint`
- `git status` 干净

## 计划对抗审查记录

### 独立对抗审查（2026-12-31，独立 reviewer）

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| 1 | 阻断 | `mcp` 白名单 spec 写 `toLowerCase` 与计划“大小写 false”红测矛盾；且 `isLogoutPath` 大小写敏感 | 已改 spec/plan Task3：原始 path 大小写敏感精确匹配，fail-closed；补正反测试 |
| 2 | 阻断 | shared 脱敏只改对象键规则，文本规则仍漏 `oldPassword` 等；且未 build `dist/` 服务侧仍用旧实现 | 已改 Task9/spec §3.7：同时改 `SECRET_KEY` 与 `SECRET_KEY_NAME`，补文本+对象测试；加重建/检查命令 |
| 3 | 高 | `AuthController.logout` 无 try/catch，`TokenService.revoke` 抛 DomainError 会成 500 而非 503 | 已改 Task2/spec：logout 包 `toHttpException`，补 503/10007 测试；仅 refresh 失败忽略 |
| 4 | 高 | 返回列表 `#pl-back-btn` 未清空一次性密码，与探针断言矛盾 | 已改 Task6/spec §3.6：back handler 调 `clearPlayerPasswordSecret`，探针覆盖 |
| 5 | 高 | 客户端 `loadSession` 精确断言遗漏 `session-restart`/`user-profile`/`storage`/`token-refresh` | 已改 Task7 Files/红测：补齐并加 refresh 保留断言 |
| 6 | 高 | 新弹层若用 `.btn` 会触全组件按钮样式闸；未列 `table-bid-bottom`/`ui-tokens` | 已改 Task8/spec：独立 class 或自持 mixin/background；列出全闸并跑全量 client test |
| 7 | 高 | 登录两段读会打破既有 `auth.service.test` 多个只 mock `findByPhone` 的用例 | 已改 Task2：显式夹具迁移步骤（同步 `findById` 返回），不动既有断言强度 |
| 8 | 中 | 注册 5 字符仍走英文 `@MinLength` 文案 | 已改 Task2/spec：Min/Max 均中文 message，补 5 字符用例 |
| 9 | 中 | 重置锁读 SQL `status` 列 spec D6 与 §3.2/plan 不一致 | 已统一去掉未使用的 `status` 列 |
| 10 | 中 | 限流桶 canonical userId 与读行前检查顺序冲突 | 已明确：限流检查/失败键用已验签输入 userId，成功清理输入与规范 row.id 两套 reauth 键；会话撤销/登录桶/扫描用规范 row.id/phone |
| 11 | 低 | 回归命令缺 shared/protocol lint、shared build、conformance test | 已补齐回归命令与 Task9 步骤 |
| 12 | 低 | forced 弹层遮罩/ESC 关闭语义未定；x-admin.guard 注释仍写“只读” | 已改 Task8：forced 遮罩/ESC 不关闭并测试；Task5 同步 guard 注释 |

结论：阻断与高项全部处置；修订后可开工。

## 执行状态

- [x] Task 1 会话基础设施 + 迁移/实体 + 密码策略基础（commit `8682d27`）
- [x] Task 2 AuthService 强制改密/登录竞态 + 玩家改密后端（commit `d267cdc`）
- [x] Task 3 网关会话版本与强制改密门禁（commit `1c68a4c`）
- [x] Task 4 网关玩家改密/客服重置路由 + P14（commit `233e20b`）
- [x] Task 5 客服重置后端（commit `9d4e008`）
- [x] Task 6 管理后台 UI + 静态闸/探针（commit `133f106`）
- [x] Task 7 客户端 API/存储/强制改密状态（commit `22495a3`）
- [x] Task 8 客户端 UI/忘记密码/强制改密（commit `b8ef7ad`）
- [x] Task 9 shared 脱敏 + 文档（commit `8710703`）
- [x] 代码审查与修复（见下；修复提交见交付报告）
- 已知边界：本机无 Docker/Redis 不跑真栈 conformance 与真实 Redis EVAL（已加 opt-in `REDIS_CONTRACT_URL` 契约测试，未设置时 skip）；已建立 WS 不主动断开（登记）；Redis 版本键持久化要求见 spec §5。

## 代码审查记录

### 独立代码审查（2026-12-31，`95cd799..b8ef7ad`）

结论：无 Critical；3 项 Important（I1 网关未透传 `no-store`、I2 登录“旧行+新版本”竞态残余、I3 Lua 未在真实 Redis 验证）与 9 项 Minor，处置如下：

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| I1 | Important | 网关 JSON 转发丢弃上游 `Cache-Control: no-store`，一次性密码响应头缺失 | 已改 `proxy.gateway.ts` JSON/CSV 分支透传 `Cache-Control`/`Pragma`/`Expires`；补 `proxy.gateway.test` 响应头断言 |
| I2 | Important | 登录普通 `findById` 在改密/重置 `FOR UPDATE` 事务 commit 前可读到旧行但拿到新版本，post-commit 二次撤销失败则绕过 | 已改登录为 `findByIdForShare`（`SELECT ... FOR SHARE`，与密码事务串行）；移除提交后二次撤销（版本只 +1）；补 repository SQL 测试与并发用例；更新 spec/plan |
| I3 | Important | `REVOKE_ALL_SESSIONS_LUA` 只由 fake JS 模拟，无真实 Redis 验证 | 已加 opt-in 真实 Redis 契约测试 `session-store.redis-contract.test.ts`（`REDIS_CONTRACT_URL`，默认 skip）；本机无 Redis 未执行，交付报告登记为已知边界（权威轮/有 Redis 环境执行） |
| M1 | Minor | 忘记密码入口在注册态也显示 | 已加 `v-if="!isRegister"` |
| M2 | Minor | 重置对不存在 userId 也先做 bcrypt | 已改为锁读确认用户存在后再生成/哈希 |
| M3 | Minor | 后台重置仅按 HTTP 200 判定成功 | 已校验 `body.code===0 && typeof body.data.password==='string'` 并补静态闸 |
| M4 | Minor | `bcrypt.hash` 异常裸冒 500 | 已包装为 `DomainError(UPSTREAM_UNAVAILABLE)` |
| M5 | Minor | `revoke` 的 DEL 成功而 SREM 失败会误报 503 | 已拆分：SREM best-effort 忽略，DEL 失败才 503 |
| M6 | Minor | 两次 revokeAll 导致版本 +2 且误踢新会话 | 已随 I2 移除二次撤销（仅事务内预撤销一次） |
| M7 | Minor | 探针缺 operator/取消确认等覆盖 | 已补 operator 可见、取消确认不发请求、返回/重开清空断言 |
| M8 | Minor | 版本非法值边界用例不足 | 已补空串/负数/小数/空白/超安全整数等边界 |
| M9 | Minor | 计划执行状态/审查记录未回填 | 已回填本节 |
