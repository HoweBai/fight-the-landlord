# 服务端登出与会话注销闭环实现计划（2026-12-31）

> 依据：`docs/superpowers/specs/2026-12-31-logout-session-revocation-design.md`（已通过设计对抗审查并修订，提交 `b3ffdbe`）。
> 流程：每任务 TDD（写红测 → 跑红 → 最小实现 → 跑绿 → 单独 commit）；不夹带无关重构。
> 提交尾行按 CLAUDE.md：`Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。
> 环境：无 pnpm/Docker/Redis；用 `npm -C <pkg> test/lint`、`node scripts/...`；protocol 改后**先 `npm -C packages/protocol build`**；真栈 conformance 不跑（只 `tools/conformance test/lint`），真实 Redis opt-in 契约默认 skip。

## Global Constraints

- 只改本任务需要的文件；不新增配置键、错误码、DB 迁移、Redis 键；不改 protocol 错误码表/配置键计数/admin 配置页签/探针 SNAPSHOT/conformance 种子；不引入跨服务 import；不改无关文件/既有测试判别力；不弱化既有断言。
- 不改变第五批已完成的改密/重置/封禁踢线、管理会话签发/撤销/1213 重试、`game.*` 封禁兜底语义；不改 growth。
- 管理 logout 契约（两侧各自定义常量，字符串逐字一致，测试钉死）：
  - 路径 `POST /api/admin/logout`（网关转发 config-service；成功 200 `{code:0,data:null}`；`XAdminGuard` 非豁免）。
  - 头：`x-admin-token-jti`（`ADMIN_TOKEN_JTI_HEADER`）、`x-admin-id`（`ADMIN_ID_HEADER`）。网关 `AdminAuthMiddleware` 步骤 1 剥六枚（既有四枚 + 这两枚，所有路径、任何判断前）；步骤 7 仅 `req.method === 'POST' && isAdminLogoutPath(normPath)` 时注入已验证 claims 的 `jti`/`sub`；`headersOf()` 仅 `req.method === 'POST' && isAdminLogoutPath(path)` 产出 `adminTokenJti`/`adminId`；`forward()` 写 `X-Admin-Token-Jti` / `X-Admin-Id`。
  - policy P15（P9 前）：`method === 'POST' && isAdminLogoutPath(p)` ⇒ true（四角色）；`ADMIN_LOGOUT_PATH='/api/admin/logout'`，`isAdminLogoutPath(path)` **内部先 `normalizeAdminPath(path)` 再 `toLowerCase()`** 精确比较（三处调用均直接传路径；变体统一由 helper 承担）。
  - 单会话撤销：`ADMIN_REVOKE_SESSION_LUA = local removed = redis.call('DEL', KEYS[1]); local srem = redis.call('SREM', KEYS[2], ARGV[1]); return { removed, srem }`，`KEYS[1]=admin:session:{jti}`、`KEYS[2]=admin:sessions:{adminId}`、`ARGV[1]=jti`；**不读写版本键**；`revokeAdminSession` 严格解析：仅 `Array.isArray(raw) && raw.length===2`，每项 number 或 `/^\d+$/` string、非负安全整数，否则抛 `invalid revoke session response`。
  - `AdminAuthService.revokeSession(jti, adminId)`：无 redis/异常 ⇒ 503 `{code:10007,message:'服务暂时不可用，请稍后重试',data:null}`。
  - config-service handler 缺 `x-admin-token-jti`/`x-admin-id` ⇒ **503** `{code:10007,message:'admin session identity required',data:null}`；Redis 失败 503/10007 `服务暂时不可用，请稍后重试`；成功 200 `{code:0,data:null}`；幂等；不写 DB/审计/登录事件/`last_login_at`；不递增版本。
  - 限流：`HttpRateLimitMiddleware` 对 `POST /api/admin/logout`（`isAdminLogoutPath(path)`）豁免管理写桶并 `handledSpecial = true`，不创建/不消耗 `ratelimit:admin-write:*`；其它写路径不变。
  - 管理页失败文案逐字：`本地已退出；服务端注销未确认，原令牌将在有效期后失效；如需立即失效请重置口令/停用账号或 hatch`；成功/401 文案 `已退出`。
- 玩家登出事件：复用频道 `session:revoked`；logout 载荷 `{"userId":"<id>","reason":"logout","jti":"<access jti>"}`（无 version）；`publishSessionLogout(redis,userId,jti,logger)` 失败只 warn；`AuthService.logout` 先吊销 access（失败仍 503 不发布）→ refresh best-effort（捕获 `claims.sub` 后备 userId）→ `eventUserId = userId || refreshSub` → publish（无 userId 跳过）。`publishSessionRevoked` 既有签名/载荷/文案不变。
- 网关订阅/踢线：`parseSessionRevocationEvent` 放行 `reason:'logout'` 仅当 `jti` 非空 string 且无 `version`；非 logout 带 `jti` ⇒ null；既有三 reason 解析不变（parse 的 `p` cast 必须含 `jti?: unknown`）。`kickUserForRevocation` **函数最前**（查 `userSockets`/构造帧前）对 logout 缺/空 jti warn + return 0；logout 帧 `{code:10004,message:'已退出登录',reason:'logout'}`；只匹配 `userId` 下 `socketUsers.get(id)?.jti === event.jti` 的连接（不按版本；元数据缺失/不匹配零影响）；`validateOutbound`/emit/dropPeer/unindex/25ms 宽限/`kickTimers`/停机清 timer 同既有；banned/密码类分支与帧逐字不变。
- 协议：`system.error.payload.reason?: 'revoked' | 'banned' | 'logout'`；validate 三值；错误文案 `"$.payload.reason must be 'revoked' | 'banned' | 'logout'"`；改后先 `npm -C packages/protocol build`。
- 客户端：`session.ts` 对 `reason` 三值均调 `onSessionKicked` 并 return；`useGameSession.ts` `reason==='logout'` ⇒ `if (auth.loggedIn) auth.sessionEnded(''); return;`，`revoked`/`banned` 既有 `playerMessage(...)` + `sessionEnded(text)` 不变；无新定时器/轮询；destroyed 守卫不变。
- 测试：先红后绿；每次 commit 前跑定向测试 + lint；真实 Redis 契约用 `REDIS_CONTRACT_URL` opt-in 未设 skip；无 Docker 不跑真栈 conformance。

---

## Task 1：protocol `system.error` reason 扩展 `'logout'`

**Files**
- `packages/protocol/src/messages.ts`
- `packages/protocol/src/validate.ts`
- `packages/protocol/src/messages.test.ts`

**Steps（TDD）**
1. 红测（`messages.test.ts`）：
   - 合法循环扩为 `['revoked', 'banned', 'logout']`（带 `reason` 通过 `validateOutbound`/`validateInbound`）；
   - 非法仍 `['other', '', 1, null]` 抛 `ProtocolError`；
   - 无 `reason`、`system.warning` 既有断言保持。
2. 跑红：`npm -C packages/protocol test -- --run src/messages.test.ts`（`logout` 应 fail）。
3. 最小实现：
   - `messages.ts`：payload `reason?: 'revoked' | 'banned' | 'logout'`；注释补 logout（主动登出按 jti 踢当前会话）。
   - `validate.ts`：条件增 `&& p.reason !== 'logout'`；抛错文案改 `"$.payload.reason must be 'revoked' | 'banned' | 'logout'"`。
4. 跑绿：`npm -C packages/protocol build` → `npm -C packages/protocol test` → `npm -C packages/protocol run lint`。
5. Commit：`feat(protocol): system.error 支持 logout 踢线原因`。

---

## Task 2：config-service 单会话撤销（store + service + 夹具 + 契约）

**Files**
- `packages/config-service/src/admin/admin-session-store.ts`
- `packages/config-service/src/config/admin-auth.service.ts`
- `packages/config-service/test/helpers/admin-session-redis.ts`
- `packages/config-service/test/admin-session-store.test.ts`
- `packages/config-service/test/admin-auth.test.ts`
- `packages/config-service/test/admin-session-store.redis-contract.test.ts`

**Steps（TDD）**
1. 红测：
   - `admin-session-store.test.ts` 新 describe：
     - `ADMIN_REVOKE_SESSION_LUA` 含 `DEL`/`SREM`、不含 `INCR`；
     - 建 `j1`/`j2`（admin 7）与 `o1`（admin 8）→ `revokeAdminSession(redis,'j1','7')` 返回 `{removed:1,srem:1}`；`admin:session:j1` 删除、索引为 `j2`、`admin:user:7:ver` 仍缺失（或原值）、`o1` 与 admin 8 索引不变；重复调用 `{removed:0,srem:0}` 且版本不变；
     - 会话键缺失但索引有成员 ⇒ 返回 `{removed:0,srem:1}`；索引缺失但会话键在 ⇒ `{removed:1,srem:0}`；
     - 非法响应：`null`、`''`、`true`、`{}`、`[1]`、`[1,2,3]`、`[-1,0]`、`[1.5,0]`、`['abc',0]`、`[9007199254740992,0]` ⇒ reject `invalid revoke session response`；Redis eval 抛错上抛。
   - `helpers/admin-session-redis.ts` 补 `ADMIN_REVOKE_SESSION_LUA` 执行（DEL string/ttl + SREM set，空集删 key/ttl；返回 `[removed,srem]`）。
   - `admin-auth.test.ts` 新 describe：
     - `probe`/fake redis 预置 `createAdminSession`；`auth.revokeSession('j1','7')` 删除当前会话/移索引、不递增版本、保留 `j2`；
     - `new AdminAuthService(ds)`（无 redis）⇒ 503 `{code:10007,message:'服务暂时不可用，请稍后重试',data:null}`；fake eval 抛错同样 503；
     - 非法响应同样 503。
   - `admin-session-store.redis-contract.test.ts`（opt-in）：增 `revokeAdminSession` 真实 Redis 断言（删指定会话、SREM 索引留其它 jti、版本不变、二次 `{removed:0,srem:0}`、其他管理员不受影响；finally 清理）。
2. 跑红：`npm -C packages/config-service test -- --run test/admin-session-store.test.ts test/admin-auth.test.ts`。
3. 最小实现：
   - `admin-session-store.ts`：新增 `ADMIN_REVOKE_SESSION_LUA`、`RevokeAdminSessionResult`、`revokeAdminSession`（严格解析见 Global Constraints）；头注补单会话撤销说明（`admin-session-store.ts` 顶部键注释/函数注释）。
   - `admin-auth.service.ts`：import `revokeAdminSession`；新增 `revokeSession(jti, adminId)`（缺失 redis/异常/非法响应 → `upstreamUnavailable()`；`HttpException` 原样抛）。
4. 跑绿：`npm -C packages/config-service test -- --run test/admin-session-store.test.ts test/admin-auth.test.ts`；`npm -C packages/config-service run lint`。
5. Commit：`feat(admin): 新增管理单会话撤销存储与服务方法`。

---

## Task 3：config-service `POST /api/admin/logout` 端点

**Files**
- `packages/config-service/src/config/admin.controller.ts`
- `packages/config-service/test/admin.controller.test.ts`

**Steps（TDD）**
1. 红测（`admin.controller.test.ts` 新 describe，使用 `startHttpProbe` + `FakeAdminDb` 账号 + `probe.redis`）：
   - `ADMIN_TOKEN_JTI_HEADER==='x-admin-token-jti'`、`ADMIN_ID_HEADER==='x-admin-id'`；`isAdminExemptRoute('POST','/api/admin/logout')===false`；
   - 无 `X-Admin` ⇒ 401 10002（`admin header required`）；
   - 有 `X-Admin:1` 缺 `x-admin-token-jti` 或 `x-admin-id`（含空串）⇒ 503 `{code:10007,message:'admin session identity required',data:null}`，不触 Redis；
   - `createAdminSession` 预置 admin 7 `j1`/`j2` 与 admin 8 `o1`；POST `/api/admin/logout` 带 `X-Admin:1`、`x-admin-token-jti:j1`、`x-admin-id:7` ⇒ 200 `{code:0,data:null}`；`admin:session:j1` 不存在、索引为 `j2`、`admin:user:7:ver` 不存在/未变、`o1`/admin 8 不受影响；再次调用 ⇒ 200 幂等；`probe.adminDb.queries` 无 DB 写/无 login event/无 last_login（确认零 DB 访问）；
   - fake redis `eval` 抛错 ⇒ 503 `{code:10007,message:'服务暂时不可用，请稍后重试',data:null}`；
   - 类注释更新为四条路由（不额外测试注释）。
2. 跑红：`npm -C packages/config-service test -- --run test/admin.controller.test.ts`。
3. 最小实现（`admin.controller.ts`）：
   - 导出 `ADMIN_TOKEN_JTI_HEADER`、`ADMIN_ID_HEADER`；
   - `AdminController` 增 `@Post('logout') @HttpCode(200) logout(...)`（缺头 throw `new HttpException({code: ErrCode.UPSTREAM_UNAVAILABLE, message:'admin session identity required', data:null}, 503)`；调 `this.auth.revokeSession(jti, adminId)`；返回 `{code: ErrCode.OK, data:null}`）；import `HttpException` 已有；
   - 更新类头注释（四条路由）。
4. 跑绿：`npm -C packages/config-service test -- --run test/admin.controller.test.ts`；`npm -C packages/config-service run lint`。
5. Commit：`feat(admin): 新增 POST /api/admin/logout 服务端登出端点`。

---

## Task 4：api-gateway 管理 logout policy / 路径限定头 / 中间件

**Files**
- `packages/api-gateway/src/auth/admin-policy.ts`
- `packages/api-gateway/src/auth/identity-headers.ts`
- `packages/api-gateway/src/auth/admin.middleware.ts`
- `packages/api-gateway/test/admin-policy.test.ts`
- `packages/api-gateway/test/admin.middleware.test.ts`

**Steps（TDD）**
1. 红测：
   - `admin-policy.test.ts`：新增 P15 describe（角色矩阵四角色 true；`/api/admin/logout/`、`/API/ADMIN/LOGOUT` true；近邻 `logout/x`、`logoutfoo`、`logout//x`、PUT/PATCH/DELETE 全 false；GET 落 P8 true；`ADMIN_LOGOUT_PATH==='/api/admin/logout'`，`isAdminLogoutPath` 对 `/api/admin/logout`、`/api/admin/logout/`、`/api/admin/logout///`、`/API/ADMIN/LOGOUT/` 均 true、对 `logoutx`/`logout/x`/空串 false（helper 内部归一，测原值变体应 true）；源码钉序 P15 在 P9 前）。
   - `admin.middleware.test.ts`：
     - 将 FORGED 扩为六枚（加 `'x-admin-token-jti'`、`'x-admin-id'`），既有「无令牌/非 admin/403」用例名与断言覆盖六枚全部被剥；
     - 新增成功 `POST /api/admin/logout`（四角色各一，claims `{sub:'7',username:'ops1',role,jti:'jti-7',ver:0}`）⇒ 注入 `x-admin=1`、`x-admin-actor='ops1'`、`x-admin-roles=role`、`x-admin-token-jti='jti-7'`、`x-admin-id='7'`，覆盖伪造值；
     - `POST /API/admin/logout/` 变体同样注入（与 policy 一致）；
     - 非 logout 路径（`GET /api/admin/config`、`POST /api/admin/config`、`POST /api/admin/logout/x`、`GET /api/admin/logout`、`/api/rooms`）不注入两枚（伪造已剥）；claims 缺 jti/ver、guard false/throw、policy 拒绝（如 DELETE logout）不注入；
     - 注释/用例名「四枚」→「六枚」。
2. 跑红：`npm -C packages/api-gateway test -- --run test/admin-policy.test.ts test/admin.middleware.test.ts`。
3. 最小实现：
   - `admin-policy.ts`：导出 `ADMIN_LOGOUT_PATH`、`isAdminLogoutPath(path)`（内部 `normalizeAdminPath(path).toLowerCase() === ADMIN_LOGOUT_PATH`）；P9 前加 P15 `if (method === 'POST' && isAdminLogoutPath(p)) return true;`（注释说明精确/归一/角色）；同步头注规则清单。
   - `identity-headers.ts`：导出 `ADMIN_TOKEN_JTI_HEADER='x-admin-token-jti'`、`ADMIN_ID_HEADER='x-admin-id'`（注释路径限定/验签 claims/先剥）；`DownstreamHeaders` 增 `adminTokenJti?: string; adminId?: string;`。
   - `admin.middleware.ts`：import 两常量与 `isAdminLogoutPath`；步骤 1 `delete req.headers[...]` 两枚；步骤 7 注入三枚后按 `req.method === 'POST' && isAdminLogoutPath(normPath)` 注入 `jti`/`sub`；更新类头注释与步骤 1 行内注释（原「四种字段名…」→ 六种字段名）、「剥六枚」「路径限定注入两枚」。
4. 跑绿：`npm -C packages/api-gateway test -- --run test/admin-policy.test.ts test/admin.middleware.test.ts`；`npm -C packages/api-gateway run lint`。
5. Commit：`feat(gateway): 管理登出 policy P15 与路径限定身份头注入`。

---

## Task 5：api-gateway 管理登出豁免管理写桶

**Files**
- `packages/api-gateway/src/http/http-rate-limit.middleware.ts`
- `packages/api-gateway/test/http-rate-limit.test.ts`

**Steps（TDD）**
1. 红测（`http-rate-limit.test.ts` admin 两桶 describe）：
   - 用 `makeZsetRedis` + `mount`，构造 `POST /api/admin/logout`（`originalUrl/url`、`headers:{'x-admin':'1'}`、`adminTokenFp:'fp-abc'`、`ip`）；先把 `fp-abc` 写桶写满 `ADMIN_WRITE.max` 次（用 `POST /api/admin/accounts` 或直接 `hitAdminWrite` 循环），再打 logout（含 `/API/admin/logout/` 变体）⇒ `next()` 被调、无 429、`redis.zsets` 未新增/未变；`redis.eval` 无 IP/用户桶调用；
   - 正对照：同 fp 再打 `POST /api/admin/accounts` ⇒ 429 + 10006；登录失败桶用例无回归。
2. 跑红：`npm -C packages/api-gateway test -- --run test/http-rate-limit.test.ts`。
3. 最小实现：`http-rate-limit.middleware.ts` import `isAdminLogoutPath`；admin 写分支内对 `req.method === 'POST' && isAdminLogoutPath(path)` 置 `handledSpecial = true` 跳过 `hitAdminWrite`（其余逻辑不变）；更新文件头 admin 分支注释。
4. 跑绿：`npm -C packages/api-gateway test -- --run test/http-rate-limit.test.ts`；`npm -C packages/api-gateway run lint`。
5. Commit：`fix(gateway): 管理登出豁免管理写限流桶`。

---

## Task 6：api-gateway `POST /api/admin/logout` 路由 / headersOf / forward

**Files**
- `packages/api-gateway/src/gateway/gateway.controller.ts`
- `packages/api-gateway/src/gateway/proxy.gateway.ts`
- `packages/api-gateway/test/gateway.controller.test.ts`
- `packages/api-gateway/test/proxy.gateway.test.ts`

**Steps（TDD）**
1. 红测：
   - `gateway.controller.test.ts`：
     - 直接控制器：`adminLogout` 转发 `forwardToConfigSvc('POST','/api/admin/logout',null,res, headers)`；req `{originalUrl:'/api/admin/logout', method:'POST', headers:{'x-admin':'1','x-admin-actor':'admin','x-admin-roles':'viewer','x-admin-token-jti':'jti-7','x-admin-id':'7','x-trace-id':'t1'}}` ⇒ headers `{admin:true, adminActor:'admin', adminRole:'viewer', adminTokenJti:'jti-7', adminId:'7', traceId:'t1'}`（env internal token 未设时精确）；
     - `POST /API/admin/logout/` 归一后同样产出；
     - 负例：`getAdminConfig` 携带 `x-admin-token-jti`/`x-admin-id` 不产出；`GET /api/admin/logout` 不产出（method 非 POST）；`POST /api/admin/logout/x` 不产出；
     - 真 Nest auth chain（在现有 `authApp` 描述内）：`beforeAll` 在 `Test.createTestingModule(...).compile()`/`authApp.init()` **之前**保存并设置 `process.env.ADMIN_JWT_SECRET = 'test-admin-logout-secret'`（`afterAll` 恢复原值/删除；`AdminAuthMiddleware` 构造期读 env），`authProxy` 增 `forwardToConfigSvc` spy 并记录 `authConfigCalls`（beforeEach 清空）；测试用 `new JwtService({ secret: 'test-admin-logout-secret' }).sign({ sub:'7', username:'ops1', role:'viewer', jti:'jti-admin', ver:0 }, { audience:'ftl-admin', expiresIn:7200 })`；发 `POST /api/admin/logout` 带 `Authorization: Bearer <token>` 与伪造 `x-admin-token-jti: evil` / `x-admin-id: evil2`，mock `AdminSessionGuard.isActive` true ⇒ 200，`authConfigCalls` 记录 `['POST','/api/admin/logout',null, ...headers]`，headers 含 `{admin:true, adminActor:'ops1', adminRole:'viewer', adminTokenJti:'jti-admin', adminId:'7'}`（伪造值被覆盖）；匿名 `POST /api/admin/logout` ⇒ 401 且 `authConfigCalls` 为空（负例）。现有 auth chain 其它用例（玩家令牌）不受 env 设置影响（非 admin 路径 AdminAuthMiddleware 在 isAdminPath 处 next）。
   - `proxy.gateway.test.ts`：forward 测试补 headers `adminTokenJti`/`adminId` ⇒ outbound `X-Admin-Token-Jti`/`X-Admin-Id`；未提供时不写（与管理员三枚同测）；更新 `proxy.gateway.ts` 中「`/api/admin/*`（管理面四条中的三条）」等陈旧注释（按实际路由描述，不写死旧条数）与 `gateway.controller.test.ts` 头部「管理面三条/四条路由」陈旧注释（若涉及）。
2. 跑红：`npm -C packages/api-gateway test -- --run test/gateway.controller.test.ts test/proxy.gateway.test.ts`。
3. 最小实现：
   - `gateway.controller.ts`：import 两常量与 `isAdminLogoutPath`；新增 `@Post('admin/logout') @HttpCode(200) adminLogout(...)`（转发 `POST /api/admin/logout`, body `null`）；`headersOf` 在 tokenJti 段后按 `req?.method === 'POST' && isAdminLogoutPath(path)` 产出 `adminTokenJti`/`adminId`（非空 string）。
   - `proxy.gateway.ts#forward`：按 `headers?.adminTokenJti`/`headers?.adminId` 写出 `X-Admin-Token-Jti`/`X-Admin-Id`（注释路径限定）；同步 `forwardToConfigSvc` 头注陈旧「四条中的三条」描述。
4. 跑绿：上述两个测试文件 + `npm -C packages/api-gateway run lint`。
5. Commit：`feat(gateway): 新增 POST /api/admin/logout 路由与路径限定头转发`。

---

## Task 7：user-service 玩家登出事件发布

**Files**
- `packages/user-service/src/auth/session-revocation.ts`
- `packages/user-service/src/auth/auth.service.ts`
- `packages/user-service/test/session-revocation.test.ts`
- `packages/user-service/test/auth.service.test.ts`

**Steps（TDD）**
1. 红测：
   - `session-revocation.test.ts`：`publishSessionLogout` 调 `publish('session:revoked', JSON.stringify({userId:'u1', reason:'logout', jti:'jti-1'}))`（无 version 键）；publish reject ⇒ 只 warn 不抛；既有 `publishSessionRevoked` 用例保持。
   - `auth.service.test.ts`：`fakeRedis` 增 `publish: vi.fn(async () => 1)`；
     - 注册登录（或直接构造）得到 access/refresh；`service.logout(access.jti, refreshToken, userId)` ⇒ access/refresh 不活跃 + publish 一次 `{userId, reason:'logout', jti: access.jti}`；
     - `service.logout(access.jti, refreshToken)`（无 userId）⇒ fallback refresh claims.sub 发布；
     - `service.logout(access.jti)`（无 userId 无 refresh）⇒ 不发布、不抛；
     - publish reject ⇒ logout resolve、token 已吊销、warn 文案含 `session revocation publish failed`；
     - access `redis.del` 抛错（或 mock tokens.revoke reject）⇒ logout rejects `UPSTREAM_UNAVAILABLE` 且 publish 未调用；
     - 既有「logout 删掉两个 jti」「索引清理」等保持绿（fakeRedis 有 publish 不噪声）。
2. 跑红：`npm -C packages/user-service test -- --run test/session-revocation.test.ts test/auth.service.test.ts`。
3. 最小实现：
   - `session-revocation.ts`：抽出内部 `publishEvent`；`SessionRevocationReason` 保持三值，新增 `SessionRevocationEventReason = SessionRevocationReason | 'logout'`；`SessionRevocationEvent` reason 用四值、增 `jti?: string`；`publishSessionRevoked` 逻辑/文案不变（委托 `publishEvent`）；新增 `publishSessionLogout(redis,userId,jti,logger)`（payload `{userId, reason:'logout', jti}` 无 version；失败 warn 不抛）。
   - `auth.service.ts`：import `publishSessionLogout`；`logout` 按 Global Constraints（吊销 access→refresh best-effort 捕获 `claims.sub`→`eventUserId = userId || refreshSub`→存在则 publish）。
4. 跑绿：上述两测试 + `npm -C packages/user-service test -- --run test/auth.controller.test.ts test/account-security.service.test.ts test/risk-admin.test.ts`；`npm -C packages/user-service run lint`。
5. Commit：`feat(auth): 玩家登出成功发布会话注销事件（按 jti）`。

---

## Task 8：api-gateway 订阅解析 logout + ProxyGateway 按 jti 踢线

**Files**
- `packages/api-gateway/src/gateway/session-revocation.subscriber.ts`
- `packages/api-gateway/src/gateway/proxy.gateway.ts`
- `packages/api-gateway/test/session-revocation.subscriber.test.ts`
- `packages/api-gateway/test/proxy.gateway.test.ts`
- `packages/api-gateway/test/session-revocation.redis-contract.test.ts`（opt-in 可加 logout 用例）

**Steps（TDD）**
1. 红测：
   - `session-revocation.subscriber.test.ts`：
     - parse 合法 logout `{userId:'u1',reason:'logout',jti:'jti-1'}`；非法新增：缺 jti、`jti:''`、`jti:1`、logout 带 `version:1`、旧三 reason 带 `jti:'j'`、未知 reason `'other'`；既有 `{userId:'u1',reason:'logout'}`（无 jti）继续 null；既有三 reason 正反例保持；
     - 合法 logout 消息 ⇒ proxy.kickUserForRevocation 收到事件；多副本两 subscriber 同 logout 事件各自调用本实例 proxy；既有源码闸/关停/失败用例保持。
   - `proxy.gateway.test.ts` S2 describe：
     - 同用户不同 jti 两 socket（默认 jti-1 的 c1；`jwt.verify.mockReturnValueOnce(accessPayload({sub:'user-1',jti:'jti-2',ver:0}))` 的 c2）：`kickUserForRevocation({userId:'user-1',reason:'logout',jti:'jti-1'})` 返回 1；c1 收到 `{version:0,payload:{code:10004,message:'已退出登录',reason:'logout'}}`、peer disconnect、索引清理、25ms 后 disconnect(true)；c2 无 emit/未 disconnect/仍在 userSockets；随后 logout jti-2 只踢 c2；
     - 同 jti 两 socket 全踢；元数据 jti 不匹配/缺失不踢；ver 不影响 logout 匹配；emit 抛错仍清理；
     - 直调 `{userId:'user-1',reason:'logout'}`（缺 jti）返回 0 + warn 日志，覆盖「该用户无本地 socket」与「有本地 socket」两态（均 0 emit/0 disconnect）；
     - 既有密码/封禁踢线/停机 timer 用例保持绿。
   - `session-revocation.redis-contract.test.ts`（opt-in）：可增第二条 `itRedis` 发布 logout 载荷并断言 kick 收到（无 env skip）。
2. 跑红：`npm -C packages/api-gateway test -- --run test/session-revocation.subscriber.test.ts test/proxy.gateway.test.ts`。
3. 最小实现：
   - `session-revocation.subscriber.ts`：`SessionRevocationReason` 四值；`SessionRevocationEvent` 增 `jti?: string`；`const p = parsed as { userId?: unknown; reason?: unknown; version?: unknown; jti?: unknown };`；parse 严格规则（logout 要求非空 string jti 且无 version；非 logout 带 jti 返回 null；version 校验既有）；注释更新载荷说明。
   - `proxy.gateway.ts`：`kickUserForRevocation` **函数最前**（`userSockets` 查询与帧构造之前）加 logout 缺/空 jti 防御（`this.logger.warn(...); return 0;`）；payload 映射增 logout（`{code: ErrCode.TOKEN_EXPIRED, message:'已退出登录', reason:'logout'}`）；循环内 logout 只匹配 `meta?.jti === event.jti`，密码类版本过滤/封禁全踢逐字保留；其余 emit/dropPeer/unindex/timer 不变。
4. 跑绿：上述测试 + `npm -C packages/api-gateway test -- --run test/proxy-shutdown.test.ts test/session-revocation.subscriber.test.ts test/proxy.gateway.test.ts`；`npm -C packages/api-gateway run lint`。
5. Commit：`feat(gateway): 按 jti 精准踢出登出会话的本地连接`。

---

## Task 9：客户端处理 `reason:'logout'` 静默清场

**Files**
- `apps/client/src/net/session.ts`
- `apps/client/src/composables/useGameSession.ts`
- `apps/client/src/stores/auth.ts`
- `apps/client/test/session-revocation.test.ts`

**Steps（TDD）**
1. 红测（`session-revocation.test.ts`）：
   - 类型 `kicked` reason 联合增 `'logout'`；
   - `createGameSession`：推 `system.error {code:10004,message:'已退出登录',reason:'logout'}` ⇒ `onSessionKicked` 调一次 `{code:10004,reason:'logout',message:'已退出登录'}`，无 notice/onReconnect；既有 revoked/banned/无 reason 保持；
   - `useGameSession` 集成：推 logout 帧 + `emitDisconnect('io server disconnect')` ⇒ `auth.loggedIn=false`、`page='login'`、`auth.error===''`、`loadSession()===null`、`clientConfig.token===''`、`currentSession.value===null`、socket destroy、store 复位、fetch/connect/game.reconnect 增量为 0；销毁后迟到事件无状态变化；
   - signOut 竞态（deferred fetch）：覆写 fetch 使 `/auth/logout` 返回挂起 Promise；调用 `auth.signOut()`；推 logout 帧并 `emitDisconnect`；resolve `/auth/logout` 200 `{code:0,data:null}`；await signOut ⇒ `auth.error===''`、`loggedIn=false`、`page='login'`、`loadSession()===null`、无 refresh/connect/`game.reconnect`（相对基线）；
   - 源码闸更新：`session.ts` 正则**要求三值同时出现**（`revoked`、`banned`、`logout`，例如 `/payload\.reason === 'revoked' \|\| payload\.reason === 'banned' \|\| payload\.reason === 'logout'/`；只追加 logout 仍命中旧正则的写法不足）；`useGameSession.ts` 断言含 `reason === 'logout'` 分支与静默清场（`auth.sessionEnded('')` 或等价分支），保留 `reason === 'banned' ? ErrCode.USER_BANNED : ErrCode.TOKEN_EXPIRED`、`playerMessage(`、`auth.sessionEnded(` 断言，并做负向自证（把 logout 分支删掉后判据为 false）；
   - 既有 destroyed 守卫/connection-* 用例保持。
2. 跑红：`npm -C apps/client test -- --run test/session-revocation.test.ts`（先确保 Task 1 protocol dist 已 build）。
3. 最小实现：
   - `session.ts`：`onSessionKicked` 类型 reason 三值 + 注释补 logout；system.error 条件 `payload.reason === 'revoked' || payload.reason === 'banned' || payload.reason === 'logout'`；
   - `useGameSession.ts`：`onSessionKicked` 加 logout 前置分支：`if (reason === 'logout') { if (auth.loggedIn) auth.sessionEnded(''); return; }`，其余文案/调用不变；
   - `stores/auth.ts`：更新 `signOut` 注释（服务端按当前 access jti 踢本会话 WS；本地 clearLocalSession 仍销毁本地 WS；不再写「不会断开已建立的 WS 连接」旧断言——改为残余说明）。
4. 跑绿：`npm -C apps/client test -- --run test/session-revocation.test.ts test/connection-rejected.test.ts test/connection-dead.test.ts test/connection-silent-renew.test.ts test/auth-flow.test.ts test/auth-ui-wiring.test.ts test/account-security.test.ts`；`npm -C apps/client run lint`。
5. Commit：`feat(client): 收到 logout 踢线时静默清本地会话`。

---

## Task 10：管理页登出调用端点 + 静态闸与探针

**Files**
- `admin/app.js`
- `scripts/verify-admin-static.mjs`
- `scripts/admin-players-probe.mjs`

**Steps（TDD）**
1. 红测：
   - `scripts/verify-admin-static.mjs`：`APP_NEEDLES` 增 `'/api/admin/logout'`；新增 `balancedBlock(app, "$('logout-btn').addEventListener", '{', '}')` 作用域断言（块非空、含 `/api/admin/logout`、`method: 'POST'`、`backToLogin()`、`showMsg('已退出')`、完整失败文案 `本地已退出；服务端注销未确认，原令牌将在有效期后失效；如需立即失效请重置口令/停用账号或 hatch`、不含 `请稍后重试或重置口令`；把「含 `backToLogin()`」抽成谓词/布尔表达式并对真实块与 `replace('backToLogin()', '')` 后块分别断言 true/false 作为负向自证）。
   - `scripts/admin-players-probe.mjs`：`makeDom` 增可选配置 `{ logoutResponse }`（默认 200；可为 `{status:401/503,...}` 或 `'network'` ⇒ 仅 `/api/admin/logout` 的 fetch 抛错；**绝不能**让初始 `/api/admin/config` 等也抛错）；**每个 `makeDom` 实例内闭包**维护 `logoutRequests` 并随返回值暴露（不要模块级共享数组；避免多窗口累计）；fetch 桩在通用前缀匹配前拦截 `POST /api/admin/logout` 并记录 `{url, method, authorization, body}`；新增独立窗口用例：先 `await sleep(50)` 等初始加载落定再点击 `logout-btn`；覆盖 200 成功、401、503、网络抛错（status 0）四态：每态断言 `logoutRequests` 恰 1、`method==='POST'`、URL `/api/admin/logout`、`authorization==='Bearer t'`、`sessionStorage` 三键清空（应用只用 `sessionStorage`，无 localStorage 断言）、`login-view.hidden===false`、`logout-btn.hidden===true`、提示文字与 `status.dataset.kind`（200/401 非 warn 且含「已退出」；503/网络失败 `warn` 且含完整失败文案）、`errors.length===0`。
2. 跑红：`node scripts/verify-admin-static.mjs`（缺 `/api/admin/logout` 断言应红）；`node scripts/admin-players-probe.mjs`（登出探针应红/缺失）。
3. 最小实现：
   - `admin/app.js`：
     ```js
     $('logout-btn').addEventListener('click', async () => {
       const btn = $('logout-btn');
       if (btn.disabled) return;
       btn.disabled = true;
       let status = 0;
       try {
         const res = await api('/api/admin/logout', { method: 'POST', body: JSON.stringify({}) });
         status = res.status;
       } finally {
         btn.disabled = false;
       }
       backToLogin();
       if (status === 200 || status === 401) showMsg('已退出');
       else showMsg('本地已退出；服务端注销未确认，原令牌将在有效期后失效；如需立即失效请重置口令/停用账号或 hatch', 'warn');
     });
     ```
     （保持 `backToLogin()` 单一本地清场、`showMsg` 文案 textContent 零 innerHTML）
   - 静态闸/探针按上。
4. 跑绿：`node scripts/verify-admin-static.mjs`、`node scripts/admin-players-probe.mjs`、`node scripts/admin-config-tabs-probe.mjs`、`node scripts/verify-monitoring.mjs`、`node scripts/admin-agents-probe.mjs`、`node scripts/admin-mahjong-subtabs-probe.mjs`。
5. Commit：`feat(admin): 管理页登出调用服务端端点并保持本地清场`。

---

## Task 11：文档、台账与残余注记

**Files**
- `docs/design.md`
- `docs/ops/first-deploy.md`
- `docs/client-protocol.md`
- `docs/superpowers/plans/deviation-ledger.md`
- `docs/superpowers/specs/2026-12-31-session-revocation-realtime-design.md`
- `docs/superpowers/specs/2026-12-31-account-security-design.md`

**Steps**
1. 按 spec §3.7 逐项更新（准确描述已落地行为/残余）：
   - `docs/design.md`：§5.1 登出事件/踢线/残余；§6.3 reason 三值 **并修正「旧客户端忽略未知字段」为「旧客户端协议校验拒绝 `reason:'logout'`、可能抛协议错误后被断开」**；§7.1 WS 管理头六枚/路径限定两枚/路由/限流；§7.2 登出发布；§7.5 **两处**（约 L1339 剥六枚注入两枚；约 L1344 无服务端 logout 改写为已实现 + 残余 + 撤销触发点补 logout）；§10.1 键备注/logout 载荷；§11（约 L1839）残余更新。
   - `docs/ops/first-deploy.md`：管理令牌撤销与失效节（服务端登出语义、失败文案/不承诺重试、残余）；玩家实时踢线段（logout 按 jti 踢线、残余收窄）。
   - `docs/client-protocol.md`：S→C 表 system.error 三 reason + logout 语义 + 旧客户端协议拒绝准确表述；10004 行补 logout。
   - `deviation-ledger.md`：N53 行与 R28 注记追加第七批（保留历史；残余含无审计行、轮换 jti 不一致、旧客户端协议拒绝；不要破坏表格 `|`）。
   - 第五批 `session-revocation` spec：§0 背景 L32、处置表 R28 行 L57、§1.2、D5、§5、D13 加第七批注记；`account-security` spec §5 残余 1 加第七批注记。
2. 验证：`grep -rn` 使用可穿透粗体/斜杠的形态核对旧断言仅剩历史注记/已改写：`登出.{0,8}(不发|不踢|不发布|/丢事件)`、`剥四枚`、`注入三枚头`（§7.5 语境）、`无服务端 logout`、`忽略未知字段`；明确核对 `docs/design.md:769`（`**登出**不发布事件`）、`:1009`（§6.3 旧客户端）、`:1839`（`登出/丢事件不踢线`）、`docs/ops/first-deploy.md:1168`（`**登出**不发事件`）、`deviation-ledger.md:296`（`登出/丢事件不踢线`）、旧 session-revocation spec `:57`（`**登出**不踢线`）`:117`（`登出/丢事件`）`:383`（`登出不发布事件`）。同时同步陈旧注释清单：`admin.controller.ts`「管理面三条路由」、`admin-session-store.ts` 头注、`admin.middleware.ts` 步骤 1「四种字段名」、`admin.middleware.test.ts`「四枚」、`proxy.gateway.ts` 约 L950「管理面四条中的三条」、`gateway.controller.test.ts` 头部「管理面三条/四条路由」、`session.ts` `onSessionKicked` 注释。`node scripts/verify-admin-static.mjs`、`node scripts/verify-monitoring.mjs`。
3. Commit：`docs: 同步服务端登出与会话注销闭环设计/运维/协议与台账`。

---

## 回归命令与预期

- （protocol 改动后先）`npm -C packages/protocol build`
- `npm -C packages/protocol test`、`npm -C packages/protocol run lint`
- `npm -C packages/user-service test`、`npm -C packages/user-service run lint`
- `npm -C packages/api-gateway test`、`npm -C packages/api-gateway run lint`
- `npm -C packages/config-service test`、`npm -C packages/config-service run lint`
- `npm -C packages/shared test`、`npm -C packages/shared run lint`
- `npm -C packages/payment-service test`、`npm -C packages/payment-service run lint`
- `npm -C packages/room-service test`、`npm -C packages/room-service run lint`
- `npm -C packages/robot-service test`、`npm -C packages/robot-service run lint`
- `npm -C packages/currency-service test`、`npm -C packages/currency-service run lint`
- `npm -C apps/client test`、`npm -C apps/client run lint`
- `npm -C tools/conformance test`、`npm -C tools/conformance run lint`
- `node scripts/verify-admin-static.mjs`
- `node scripts/admin-players-probe.mjs`
- `node scripts/admin-config-tabs-probe.mjs`
- `node scripts/verify-monitoring.mjs`
- `node scripts/admin-agents-probe.mjs`
- `node scripts/admin-mahjong-subtabs-probe.mjs`
- 有 Redis：`REDIS_CONTRACT_URL=redis://127.0.0.1:6379 npm -C packages/config-service test -- --run test/admin-session-store.redis-contract.test.ts`、`npm -C packages/api-gateway test -- --run test/session-revocation.redis-contract.test.ts`、`npm -C packages/user-service test -- --run test/session-store.redis-contract.test.ts`
- 无 Docker 不跑真栈 conformance（登记边界）；`git status` 干净。

## 计划对抗审查记录

### 独立对抗审查（2026-12-31，独立 reviewer）

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| F-01 | 高 | Task 8 缺 jti 防御落点与 spec 冲突：若放循环内，无本地 socket 时不 warn；多 socket 时重复检查/只到首连接才 return | 已改 spec D9/§3.4 与 Global Constraints/Task 8：缺/空 jti 检查上提到 `kickUserForRevocation` 最前（`userSockets` 查询与帧构造前），一次 warn + return 0；判据覆盖无 socket/有 socket 两态。 |
| F-02 | 高 | Task 6 真 Nest auth chain 的 `AdminAuthMiddleware` 构造期读 env；测试体内设 `ADMIN_JWT_SECRET` 太晚会验签失败；缺少完整 claims/aud 说明与 `forwardToConfigSvc` spy | 已改 Task 6：在 `beforeAll` 的 `Test.createTestingModule`/`authApp.init()` 之前设 `ADMIN_JWT_SECRET`（`afterAll` 恢复），`authProxy` 增 `forwardToConfigSvc` 记录数组，用完整 claims `{sub,username,role,jti,ver}` + `audience:'ftl-admin'` 签发；正判据用有效管理令牌 200+注入头，匿名 401 仅负例。 |
| F-03 | 高 | `isAdminLogoutPath` 尾斜杠契约与 Task 4 测试冲突 | 已改 spec D3/§3.2 与 Global Constraints/Task 4/5/6：`isAdminLogoutPath(path)` 内部先 `normalizeAdminPath` 再小写，三处调用直接传路径；测试断言原值 `/api/admin/logout/`、`/API/ADMIN/LOGOUT/`、多尾斜杠均 true，近邻 false。 |
| F-04 | 高 | Task 11 grep 对粗体/斜杠间隔旧文案失效；漏 `docs/design.md` §6.3 旧客户端错误表述 | 已改 Task 11 与 spec §3.7：grep 改穿透粗体/斜杠形态并逐一点名 6+ 处行号；design §6.3 明确修正旧客户端协议拒绝；补陈旧注释清单。 |
| F-05 | 低 | `admin-players-probe` 若模块级 `logoutRequests` 会跨窗口累计；初始加载与网络失败态易竞态；应用只用 sessionStorage | 已改 Task 10：`makeDom` 实例闭包暴露 `logoutRequests`；点击前 sleep 等初始加载；网络失败仅 logout 抛错；只断言 sessionStorage 三键。 |
| F-06 | 低 | subscriber parse cast 漏 `jti?: unknown` 会 lint 报错 | 已改 Global Constraints/Task 8：cast 显式含 `jti?: unknown`。 |
| F-07 | 低 | 客户端源码闸旧正则只需 `revoked|banned`，追加 logout 后旧正则仍命中，判别力不足 | 已改 Task 9：正则要求三值同时出现；useGameSession 断言 logout 分支+`auth.sessionEnded('')`，并做删除 logout 分支的负向自证。 |
| F-08 | 低 | 陈旧注释清单不完整（proxy.gateway L950、admin.middleware L81、gateway.controller.test 头部） | 已改 Task 4/6/11：补入注释同步清单。 |
| F-09 | 低 | 静态闸负向自证只验证 `replace` 局部、失败文案断言不完整 | 已改 Task 10：抽谓词对真实块/删块断言 true/false；断言完整 warn 文案。 |
| F-10 | 低 | 新导出导入导致红阶段为整文件模块错误而非单断言红 | 接受（与仓库既有 TDD 惯例一致），计划不改。 |

结论：F-01–F-04 已处置（spec + plan 同步）；F-05–F-09 已吸收到对应任务；F-10 接受；修订后可按 Task 1–11 开工。

## 代码审查记录

### 独立对抗代码审查（2026-12-31，独立 reviewer，范围 `0d723d8..HEAD`）

结论：**Critical 0 / Important 0**；Minor 4 项（M1–M4），均已在交付前顺手修正（纯注释/文档措辞，不改行为）：

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| M1 | Minor | `session-revocation.subscriber.ts` 模块头注载荷说明仍只列三 reason，未补 `logout`/`jti` | 已补四 reason 与登出载荷说明（纯注释）。 |
| M2 | Minor | 第五批 spec D4 第七批注记误写「仅登录登出路径注入」 | 已改为「仅 `POST /api/admin/logout` 路径额外注入」。 |
| M3 | Minor | 新 spec §5「路径/头安全」写「直接请求下游缺头 401」，与 D5/§3.1/§4.1 缺登出内部头 503/10007 冲突 | 已改为「缺 `X-Admin` ⇒ 401/10002；缺登出内部身份头 ⇒ 503/10007 `admin session identity required`」。 |
| M4 | Minor | `admin-policy.ts` 文件头规则清单未提 P15（及既有 P14） | 已补 P14/P15（纯注释）。 |

审查核实通过项：管理 logout 先剥后注/路径限定/policy P15 精确与 P9 fail-closed/限流写桶豁免/缺头 503/单会话 Lua 严格解析/幂等/不递增版本/无 DB 写入；玩家登出发布时机/失败 warn/access 失败 503 不发布/解析严格/按 userId+jti 精准踢线/既有三 reason 与帧语义不变/客户端静默清场与 signOut 竞态；文档/台账同步且无新配置键/错误码/迁移/Redis 键/跨服务 import；既有断言未弱化。审查实跑定向测试与静态闸/探针全绿（config-service 60、api-gateway 390、user-service 58、protocol messages 56、client 11、verify-admin-static 1231、verify-monitoring 303、各 admin 探针通过）；全量命令与 lint 由实现方全量验证补齐。详见交付报告与 spec §8。

## 执行状态

- [x] Task 1–11 按 TDD 红→绿→独立 commit 完成（提交：`4533616` protocol、`5cbe63b`/`9c2b385` config-service、`ddaab7b`/`c7c4861`/`c91a639` gateway、`9354e8a` user-service、`7799b84` gateway 订阅/踢线、`1e484c9` client、`229f0ea` admin UI/闸/探针、`169160b` 文档台账）。
- [x] 独立代码审查（`0d723d8..HEAD`）：Critical 0 / Important 0；Minor M1–M4 已修并提交 `5342353`。
- [x] 全量验证（2026-12-31）：
  - `packages/protocol`：46 文件 / 564 测试通过；lint 通过（改动后已 `build`）。
  - `packages/shared`：74 文件 / 886 测试 + hz-performance 1 测试通过；lint 通过。
  - `packages/config-service`：28 passed / 1 skipped 文件，567 passed / 3 skipped 测试（Redis 契约 opt-in skip）；lint 通过。
  - `packages/user-service`：40 passed / 1 skipped 文件，620 passed / 1 skipped 测试（Redis 契约 opt-in skip）；lint 通过。
  - `packages/api-gateway`：30 passed / 1 skipped 文件，586 passed / 1 skipped 测试（Redis 契约 opt-in skip）；lint 通过。
  - `apps/client`：189 passed / 2 skipped 文件，2621 passed / 2 skipped 测试；lint 通过。
  - `packages/payment-service`：19 文件 / 470 测试通过；lint 通过。
  - `packages/room-service`：75 文件 / 1259 测试通过；lint 通过。
  - `packages/robot-service`：19 文件 / 160 测试通过；lint 通过。
  - `packages/currency-service`：56 文件 / 633 测试通过；lint 通过。
  - `tools/conformance`：8 文件 / 85 测试通过；lint 通过（未改 conformance 源码，无 Docker 不跑真栈）。
  - 静态闸/探针：`verify-admin-static.mjs` 1231 checks、`admin-players-probe.mjs`（含登出四态）、`admin-config-tabs-probe.mjs`、`verify-monitoring.mjs` 303 checks、`admin-agents-probe.mjs`、`admin-mahjong-subtabs-probe.mjs` 全部通过。
  - 环境边界：无 `REDIS_CONTRACT_URL`（Redis 契约测试 skip 未执行）；无 Docker 未跑真栈 conformance；Windows 偶发超时（protocol `robot-availability-wiring.gate.test.ts`、并行跑 payment/room 时）已单独重跑/串行重跑确认通过，最终全量串行通过。
- [x] 工作区干净；未推送、未部署、未打 tag、未合并 master。
