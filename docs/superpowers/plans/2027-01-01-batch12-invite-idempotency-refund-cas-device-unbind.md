# 第十二批（非增长）实现计划：S1 注册邀请码重试幂等 / S2 退款 CAS 失手对账化 / S3 设备解绑踢线

> 对应 spec：`docs/superpowers/specs/2027-01-01-batch12-invite-idempotency-refund-cas-device-unbind-design.md`（设计对抗审查与用户裁决 U1–U10 见该 spec §0.1/§8）。
> 基线：`dev` = `9e739f5`。流程：`docs/dev-process.md`（TDD：红 → 绿 → 独立 commit）。
> 用户 2027-01-01 裁决：
> - S1：允许新增 user-service Redis 键 `register:pending:{sha256(phone.trim())}`、TTL 10 分钟（自首次写入起算、复用不续期），并**扩展到所有注册路径**（含无码重试）；孤儿绑定/孤儿钱包登记接受（无自动清理/告警）。
> - S2：复用 `payment_refund_total` 增 `result="cas_miss"` + 新告警 `PaymentRefundCasMiss`（critical），同步规则计数 45→46 / 42→43；**`rejecting` 且 `last_error` 为 `cas_miss:` 的行退出循环⑦自动回滚（转人工对账，防确定双付）**；管理面读口不改（runbook 走日志/SQL）。
> - S3：设备解绑**只踢 WS 不吊销令牌**、客户端文案**复用 `revoked`**（事件内部新增 `device_unbind`；protocol/client 零改动）；接受「旧设备凭有效 refresh/密码可在解绑后静默首绑抢回」既有语义残余并如实登记；其他风控动作维持现状。
> 无 pnpm/Docker/Redis：使用 `npm -C <pkg> test` / `npm -C <pkg> run lint`；opt-in Redis 契约 skip；不跑真栈 conformance / promtool / 浏览器。
> 每 commit 尾行：`Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。不推送/不部署/不打 tag/不合并 master。

## Global Constraints

- 不新增配置键、协议字段/错误码、DB 迁移、新 RPC、pub/sub 频道、成长类功能；仅允许 S1 的 `register:pending:{sha256(phone.trim())}` Redis 键与 S2 的 `payment_refund_total{result="cas_miss"}` 值 + `PaymentRefundCasMiss` 告警（规则计数 46/43 同步）与 `SELECT_REJECTING_SQL` 过滤（U7）。
- 不改资金算法/渠道协议/退款状态机/钱包规则；不自动重退、不自动回滚外部渠道事实、不自动改本地 `rejected/rejecting` 行；不改 `unknown:` 72h 重放/退避表/人工面既有语义；正常（非 cas_miss）`rejecting` 行仍自动回滚。
- 不改 `already_bound` 语义、11006/11004/10007/10006 错误码与文案、既有指标值口径（`agent_invite_consumed_total` 等）、登录/注册/设备闸/签发/登出既有路径；不改 ban/unban/logout/改密重置踢线语义与 `system.error.payload.reason` 三值；不改 `throttle/unthrottle/dismiss/unban`。
- 不改 admin/客户端/conformance 被测实现；S2 仅同步 conformance 规则计数/名集断言（`slice-16/18/24`）与 Grafana 面板标题；S3 protocol/client 零改动；不改管理退款读口字段（U10）。
- 不弱化既有测试断言；机制耦合断言随实现迁移（pinned `REFUND_ROLLBACK_LAST_ERROR_SQL`/`SELECT_REJECTING_SQL` 全文、手机锁释放 eval 计数）须保留或增强判别力并在 commit/计划中说明。
- 全量验证覆盖：protocol、user-service、api-gateway、apps/client、config-service、shared、payment-service、room-service、robot-service、currency-service、tools/conformance 的 test/lint；`node scripts/verify-admin-static.mjs`、`node scripts/admin-players-probe.mjs`、`node scripts/admin-config-tabs-probe.mjs`、`node scripts/verify-monitoring.mjs`、`node scripts/verify-k8s-manifests.mjs`。
- 每个任务完成更新本计划勾选/执行状态并单独 commit。

---

## S1：注册邀请码跨 RPC 重试幂等（user-service + currency-service）

### Task 1（S1a）：currency 侧 `already_bound` 重试契约测试 + 注释（行为零改动）

- **Files**：`packages/currency-service/src/agent/agent-bindings.service.ts`（注释）、`packages/currency-service/test/agent-bindings.test.ts`。
- **Interfaces**：无新接口/无行为变化。`bindFromSignup` 既有顺序：`resolve` → 按 `ownerId` 幂等预检（同代理 ⇒ `already_bound`，**先于**代理行锁/码行锁/码状态判断，且不写 `CODE_CLAIM_SQL`）→ 异代理 ⇒ 11006 `邀请码无效`。
- **说明**：此任务是**契约钉住**（行为已存在）——新增测试在旧实现上应直接绿，不伪造红；S1 新行为红测在 Task 2。注释写清「同 ownerId 同代理先于码状态/代理锁返回 already_bound，供 user-service 手机号 pending userId 重试在码 used/revoked/代理冻结时复用」，并注明 RR 快照预检并发窗口残余（首发提交中同 ownerId 并发重试可能瞬时 11006，第三次收敛；本批不改）。
- **步骤**：
  1. 在 `test/agent-bindings.test.ts` 的「注册绑定」describe 追加用例：
     - `已有同代理绑定 + codeStatus='used' ⇒ already_bound，不消费新码/不 claim`（`makeDb({u1:...}, 'active', { codeStatus:'used' })`；断言 `{status:'already_bound'}`、`db.codeStatus.value==='used'`、`db.claimParams.length===0`、`db.history.length===0`）。
     - `已有同代理绑定 + codeStatus='revoked' ⇒ already_bound`（同上，码仍 revoked、无 claim）。
     - `已有同代理绑定 + 代理 frozen ⇒ already_bound`（证明预检先于代理行锁；无 claim）。
     - `已有异代理绑定 + codeStatus='used' ⇒ 11006 邀请码无效`（不消费/不改码）。
     - `同 ownerId 无绑定 + codeStatus='used' ⇒ 11006 邀请码已被使用`；`不同 ownerId 同码 used ⇒ 已被使用`（后者既有用例有，可再加显式断言）。
     - `已有同代理绑定 + 新 active 码（同代理） ⇒ already_bound 且新码保持 active`（不消费新码）。
  2. 运行 `npm -C packages/currency-service test -- test/agent-bindings.test.ts` 确认新增用例绿（若红说明假设错，先查代码）。
  3. 在 `agent-bindings.service.ts` 幂等预检上方补注释（不改变代码逻辑/SQL/指标）。
  4. 复跑测试绿；`npm -C packages/currency-service run lint` 绿。
  5. 提交：`test(currency): 钉住邀请码重试 already_bound 幂等契约（S1）`。

### Task 2（S1b）：user-service 手机号待完成注册 userId 幂等（`register:pending:*`，TTL 10 分钟，所有注册路径）

- **Files**：新建 `packages/user-service/src/auth/registration-pending.ts`；修改 `packages/user-service/src/auth/auth.service.ts`；测试新建 `packages/user-service/test/registration-pending.test.ts`、修改 `packages/user-service/test/auth.service.test.ts`。
- **Interfaces**（按 spec §3.1.1）：
  - `REGISTER_PENDING_KEY_PREFIX = 'register:pending:'`
  - `REGISTER_PENDING_TTL_MS = 600_000`
  - `COMPARE_AND_DELETE_LUA = "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end"`（提取后 `acquirePhoneLock` 释放脚本复用同一常量，文本逐字不变）
  - `registerPendingKey(phone: string): string`（`sha256(phone.trim())`）
  - `acquirePendingUserId(redis: Pick<Redis, 'get' | 'set'>, phone: string, logger: Pick<Logger, 'warn'>): Promise<string>`
  - `clearPendingUserId(redis: Pick<Redis, 'eval'>, phone: string, userId: string, logger: Pick<Logger, 'warn'>): Promise<void>`
  - 内部 `UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i`。
- **实现要点**：
  - `acquirePendingUserId`：
    1. `key = registerPendingKey(phone)`；
    2. try：`existing = await redis.get(key)`；
       - 合法 UUID ⇒ 返回 `existing`（不续期）；
       - `typeof existing === 'string'` 但非合法 UUID（**含空串**）⇒ `fresh = randomUUID()`；`await redis.set(key, fresh, 'PX', REGISTER_PENDING_TTL_MS)`（覆盖自愈，无 NX）；`logger.warn('registration pending userId invalid; replaced with fresh uuid')`；返回 `fresh`；
       - null/undefined（键不存在）⇒ `fresh = randomUUID()`；`ok = await redis.set(key, fresh, 'PX', REGISTER_PENDING_TTL_MS, 'NX')`；`ok === 'OK'` ⇒ 返回 `fresh`；否则 `again = await redis.get(key)`；合法 UUID ⇒ 返回 `again`；否则返回 `fresh`（极窄竞态回退，不写回）；
    3. catch：`logger.warn('registration pending userId unavailable: <msg>')`；返回 `randomUUID()`（fail-open；不阻断注册）。
  - `clearPendingUserId`：try `await redis.eval(COMPARE_AND_DELETE_LUA, 1, registerPendingKey(phone), userId)`；catch warn `registration pending userId clear failed: <msg>`（不抛）。
  - `AuthService.registerLocked`：
    - `findByPhone` 预检与 `inviteRequired` 空码拒绝保持原顺序；
    - `const userId = await acquirePendingUserId(this.redis, dto.phone, this.logger);`（**所有注册路径统一**；生成点移到必填空码拒绝之后）；
    - `agentBind`（仅 `inviteCode.length > 0`）/ `apply` / `usersRepo.create` 入参与顺序逐字不变；
    - `usersRepo.create` 成功后（`enforceDeviceBinding` 之前）：`await clearPendingUserId(this.redis, dto.phone, userId, this.logger);`
    - `acquirePhoneLock` 释放 `redis.eval(COMPARE_AND_DELETE_LUA, 1, key, token)`；import 常量和助手。
    - 头注更新：H3 残余收口（全部注册路径重试幂等；TTL 外/改码/配置变更/孤儿登记接受残余）。
- **TDD 步骤**：
  1. 先写失败测试：
     - 新建 `test/registration-pending.test.ts`（scripted mock 直测助手）：
       - `registerPendingKey`：sha256(phone.trim()) 稳定、trim 归一、含 `register:pending:`、不含明文手机号、与 `register:phone:{sha256}` 不相等；`REGISTER_PENDING_TTL_MS === 600000`；`COMPARE_AND_DELETE_LUA` 逐字（含 phone lock release 同文本）。
       - `acquirePendingUserId` 全分支：① GET 命中合法 UUID ⇒ 返回、不 `set`；② GET null + SET NX `'OK'` ⇒ 返回 fresh、`set` 参数 `(key, uuid, 'PX', 600000, 'NX')`；③ GET null + SET NX null + 再次 GET 合法 UUID ⇒ 返回后者（无额外写）；④ GET null + SET NX null + 再次 GET null ⇒ 返回 fresh；⑤ GET 脏值（`'not-a-uuid'` 与 `''` 空串，**均视为键存在 ⇒ 无 NX 覆盖**）⇒ `set(key, fresh, 'PX', 600000)`（无 NX）+ warn；⑥ GET 抛错 ⇒ warn + 返回合法 UUID；⑦ SET NX 抛错 ⇒ warn + 返回合法 UUID。
       - `clearPendingUserId`：`eval(COMPARE_AND_DELETE_LUA, 1, key, userId)` 参数逐字；eval 抛错 ⇒ warn `registration pending userId clear failed` + resolve。
     - 修改 `auth.service.test.ts`：新增 describe「注册重试幂等（第十二批）」；import `registerPendingKey, REGISTER_PENDING_KEY_PREFIX, REGISTER_PENDING_TTL_MS`；复用 fakeRedis：
       - **bind 响应丢失重试**：第一次 `currency.agentBind.mockRejectedValueOnce(new CurrencyServiceError(UPSTREAM_UNAVAILABLE, TRANSPORT_FAILURE_MESSAGE))` → register 抛 10007；此时 **`apply` 0 次**（bind 失败即 fail-closed，不进入 grant）；第二次 `mockResolvedValueOnce({status:'already_bound'})` → register 成功；两次 `agentBind` 的 `ownerId` 相同且等于 `res.user.id`；`repo.create` 调 **1 次**且 `id === ownerId`；pending 键首次后仍在（`redisMock.peek(registerPendingKey(phone))` 非空）、成功后为 null；第二次 `apply`（若 `signupGrant=100`）恰 1 次且 `actionId === 'signup:' + ownerId`。**「两次 apply 同 actionId」只在 bind 成功后的失败重试用例（本条之外的后 3 条重试链）断言**。
       - **bind 成功 + grant 失败重试**：第一次 bound + `apply.mockRejectedValueOnce(UPSTREAM_UNAVAILABLE)` → 10007；第二次 `already_bound` + `apply.mockResolvedValueOnce({...APPLY_DATA, replayed:true})` → 成功；`ownerId`/`actionId` 两次相同；pending 首次保留成功后清。
       - **bind+grant 成功 + create 失败重试**：第一次 `repo.create.mockRejectedValueOnce(new Error('db down'))` → 抛；pending 仍在；第二次 create 成功、两次 create `id` 相同（=ownerId）、pending 清。
       - **带码失败 → 无码重试（U8）**：第一次带码 bound + apply 成功 + create 失败 → 抛；pending 保留；第二次**不带码**：`agentBind` **不再调用**；`apply` 以相同 `actionId=signup:<同 ownerId>` 调用（replayed）；create 成功 `id === ownerId`；pending 清（不双发赠币/不产生新孤儿钱包/前次绑定归属保留）。
       - **无码注册重试（U8）**：不带码第一次 `apply` 失败（grant>0）→ 抛；第二次同手机号不带码：`agentBind` 不调；`apply` 同 `actionId`；create 成功同 id；pending 清。
       - **首次预置 pending userId**：写入 fake store 合法 UUID 到 `registerPendingKey(phone)`；无码/带码 register 成功并使用该 userId（带码时 `agentBind` 收到该 ownerId）；成功后键删。
       - **键形状/TTL/明文**：首次注册 pending `SET` 参数 `(registerPendingKey(phone), <uuid>, 'PX', REGISTER_PENDING_TTL_MS, 'NX')`；键含 `sha256(phone.trim())` 且不含明文；`registerPendingKey(phone) !== register:phone:{sha256}`。
       - **TTL 过期重试**：第一次失败后 `redisMock.advance(REGISTER_PENDING_TTL_MS + 1)`；第二次重试得到不同 ownerId（新 pending 键）；若带同码 mock `agentBind` 抛 11006 已被使用。
       - **脏值自愈（含空串）**：预置 `'not-a-uuid'` 或 `''` ⇒ 新 UUID 覆盖（无 NX）、agentBind 用新 UUID、成功。
       - **Redis pending 异常 fail-open**：`redisMock.get.mockRejectedValueOnce(new Error('redis down'))` → register 成功（新 UUID；apply 正常）；warn 含 `registration pending userId unavailable`（Logger override 捕获 sink 或 spy）。
       - **必填空码先于 pending**：`agentInviteEnabled/Required=true`、无码 → 11006 `请填写邀请码`；`redisMock.get/set` 无 `register:pending:` 操作（手机锁 `register:phone:` 允许）。
       - **ignored 路径**：带码 + `agentBind` 返回 `{status:'ignored', reason:'settings_disabled'}`（及 `config_unavailable`）→ 注册成功、ownerId=user.id、pending 清。
       - **already_bound 兼容**：`agentBind` 返回 `already_bound` → 成功、pending 清。
       - **不同手机号不共享**：手机 A 首次失败留 pending；手机 B 注册得不同 ownerId；手机 A 重试仍用 A 原 ownerId。
       - **clear 失败只 warn**：`redisMock.eval` 仅对 pending clear 调用抛错（按 `rest[0]` 是否 `register:pending:` 分流，其它走原实现）→ register 成功、pending 残留、warn 含 `registration pending userId clear failed`。
       - **手机号锁命中不触碰 pending**：`redisMock.set.mockResolvedValueOnce(null)`（锁 SET NX 失败）→ 429/10006；无 `register:pending:` 键/无 pending get。
       - **既有用例迁移（不弱化）**：「同手机号锁：成功/失败都释放」原 eval 总次数断言迁移为按脚本+key 前缀精确断言：成功无码注册 = 手机锁释放（`register:phone:`）+ pending clear（`register:pending:`）+ `ISSUE_SESSION_PAIR_LUA` = 3 次；空码失败（必填空码，pending 未取）= 释放 1 次 + ISSUE 0 次；删除「无邀请码零触碰 pending」旧预期（U8 改为所有注册均用 pending，新增对应断言）；其余既有 register 用例（64）保持绿。
       - 写测试后先跑 `npm -C packages/user-service test -- test/auth.service.test.ts test/registration-pending.test.ts` 确认红（旧实现未生成 pending 键/两次 ownerId 不同；既有迁移断言在旧实现也红）。
  2. 实现 `registration-pending.ts` 与 `auth.service.ts` 接入（D1/D2）；头注更新。
  3. 跑绿（auth.service 全部 + registration-pending）；`npm -C packages/user-service run lint` 绿。
  4. 提交：`feat(user): 注册重试按手机号复用待完成 userId（S1）`。

### Task 3（S1c）：S1 文档注记

- **Files**：`docs/superpowers/specs/2026-11-03-agent-invite-required-single-use-design.md`（§1 不做 / §6 风险与残余 H3 行 / 审查记录 H3 附近追加第十二批注记，保留历史）、`docs/design.md`（§7.2 user-service 注册段、§10.1 Redis 键表增 `register:pending:{sha256(phone.trim())}` 行并注明与既有 `register:phone:*` 锁同口径散列；不改 §11.2 错误码表）、`docs/superpowers/plans/deviation-ledger.md`（追加第十二批 S1 注记；不改 §0/§1.x 计数）。
- **步骤**：保留历史正文追加「【2027-01-01 第十二批注记】」；写明：**所有注册路径**在 TTL 10 分钟内复用 `register:pending:{sha256(phone.trim())}` 同一 userId（currency `already_bound` 同 ownerId 同代理 + `apply` 同 `actionId` 幂等 + 建用户同 id；带码失败→无码重试/无码重试复用同 id）；关闭「bind 响应丢失/后续 grant 或落库失败后同手机号重试撞 11006、双发赠币、旧 id 孤儿绑定/孤儿钱包」主路径；**仍残余**：TTL 外重试 11006 已被使用、TTL 内改码重试命中异代理 11006 邀请码无效（不消费新码；仅解绑不改码仍旧码 used）、孤儿绑定/钱包无自动清理/告警（管理员 `unbind` + 新码 rotate/补发兜底；U8 接受）、重试窗口内 `signupGrant` 配置变更 actionId 冲突 14002、currency 并发快照预检瞬时 11006、Redis 故障 fail-open 回退随机 UUID、TTL 固定不续期/脏值覆盖非 CAS；真实 DB 行锁/并发由既有单测 + slice-32 权威轮。
- 提交：`docs: 同步第十二批注册重试幂等残余注记（S1）`。

---

## S2：支付退款 CAS 失手对账化（payment-service + 监控/文档）

### Task 4（S2a）：`cas_miss` 标记/计数 + 两条 SQL 守卫 + 单测

- **Files**：`packages/payment-service/src/refund/refund.service.ts`、`packages/payment-service/src/metrics/payment.metrics.ts`（注释/说明，构造不变）、`packages/payment-service/test/refund-state.test.ts`。
- **Interfaces**：
  - `export const REFUND_CAS_MISS_MARKER = 'cas_miss:';`
  - `REFUND_ROLLBACK_LAST_ERROR_SQL = "UPDATE `payment_refunds` SET `last_error`=? WHERE `refund_no`=? AND (`last_error` IS NULL OR `last_error` NOT LIKE 'cas_miss:%')"`（导出常量全文变化）。
  - `SELECT_REJECTING_SQL = "SELECT `refund_no`, `user_id`, `coins` FROM `payment_refunds` WHERE `status` = 'rejecting' AND (`last_error` IS NULL OR `last_error` NOT LIKE 'cas_miss:%') ORDER BY `created_at` ASC, `id` ASC"`（U7：cas_miss rejecting 行退出循环⑦自动回滚）。
  - `sendRefund` CAS 失手且 `current !== 'refunded'`：
    ```ts
    const note = truncateTo255(
      `${REFUND_CAS_MISS_MARKER} 渠道退款已成功（channel_refund_no=${res.data.tradeNo ?? 'null'}）但本地行已被处置为 ${current}——需人工对账`,
    );
    paymentRefundTotal.labels('cas_miss').inc();
    this.logger.error(`🔴 退款 ${no} CAS 失手：${note}`);
    try {
      await this.dataSource.query(REFUND_ROLLBACK_LAST_ERROR_SQL, [note, no]);
    } catch (err) {
      this.logger.warn(
        `退款 ${no} CAS 失手对账摘要写入失败（不阻断返回实际态）: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    return { done: true, status: current };
    ```
  - `current === 'refunded'` 幂等分支不变（不写 note、不计 `cas_miss`）。
  - `payment_refund_total` 头注/help 文案更新 `result` 含 `cas_miss`（构造仍 `['result']`；指标数仍 10 条）。
  - 类头「CAS 失手」段与 `SELECT_REJECTING_SQL` 注释更新（cas_miss 行人工对账；禁手工补 rb；不自动补偿）。
- **TDD 步骤**：
  1. 先写/迁移测试（`refund-state.test.ts`）：
     - FakeRefundDb `case REFUND_ROLLBACK_LAST_ERROR_SQL` 守卫：若 `row.last_error` 以 `cas_miss:` 开头 ⇒ 返回 `{affectedRows:0}` 不覆盖；否则写并返回 1。
     - FakeRefundDb `case SELECT_REJECTING_SQL` 过滤：`r.status==='rejecting' && !(typeof r.last_error==='string' && r.last_error.startsWith(REFUND_CAS_MISS_MARKER))`（与真 SQL 同向）。
     - FakeRefundDb 新增故障注入（如 `failLastErrorWrite: Error | null`）：仅在 `REFUND_ROLLBACK_LAST_ERROR_SQL` 抛错，用于 M3 用例。
     - SQL 常量测试：`REFUND_CAS_MISS_MARKER === 'cas_miss:'`；新 `REFUND_ROLLBACK_LAST_ERROR_SQL` 全文（含 `IS NULL` 与 `NOT LIKE 'cas_miss:%'`；同步改该用例标题「回滚/冲突两用 + 不覆盖 cas_miss 线索」）；新 `SELECT_REJECTING_SQL` 全文（含同过滤 + `ORDER BY created_at ASC, id ASC`）；`REFUND_UNKNOWN_MARKER`/72h 谓词不变。
     - ⑫ CAS 失手（既有用例迁移增强）：`row.status='rejected'` 并发处置；断言 `res.status==='rejected'`、`row.status==='rejected'`、`channel_refund_no===null`、`row.last_error` 以 `` `cas_miss: ` `` 开头且含渠道单号 `2026100622001799999` 与 `rejected` 与 `人工`、`await refundTotal('cas_miss')===1`；error 日志消息含 `CAS 失手`。
     - 新增：`current='rejecting'` CAS 失手（渠道成功时行被并发置 `rejecting`、`active_slot=1`）：不误置；`last_error` 以 `cas_miss: ` 开头含 `rejecting` 与渠道单号；`cas_miss` 计 1；返回 rejecting；`row.status==='rejecting'`；`active_slot===1`；`channel_refund_no===null`。随后 `rollbackRecovery()` ⇒ 返回 0、`apply` **零调用**（cas_miss 被 `SELECT_REJECTING_SQL` 排除）、行仍 rejecting、`last_error` 原样、`active_slot===1`；`fundopPending('refund_rb')===1`、`fundopOldest('refund_rb')` > 0（滞留告警面仍在）。**对照**：同一 db seed 一个非 cas_miss `rejecting` 行（如 `last_error:'服务暂时不可用，请稍后重试'`）⇒ `rollbackRecovery()` 仍自动回滚该正常行（apply 调 1 次、status rejected、slot null、cas_miss 行不受扰），证明过滤不误伤。
     - 新增（M3）：`failLastErrorWrite = new Error('db write failed')` 后 CAS 失手（`rejected` 并发处置）⇒ 返回 `{done:true,status:'rejected'}`（不抛）；`refundTotal('cas_miss')===1`；error 日志已含 `CAS 失手`；warn 日志含 `CAS 失手对账摘要写入失败`；`row.last_error` 保持原值（未写）。
     - 新增（H2 守卫行为）：seed `approved` 行且 `last_error='cas_miss: 既有对账线索'` → `review(ADMIN, no, {action:'reject'})` claim `rejecting` 后 `applyRollback` 的 `currency.apply` mock 抛 10007 ⇒ `REFUND_ROLLBACK_LAST_ERROR_SQL` 因守卫返回 0，`row.last_error` **仍**以 `cas_miss:` 开头且不含 `服务暂时不可用，请稍后重试`，`row.status==='rejecting'`、`active_slot===1`；**负向对照**：seed `approved` 行 `last_error=null`/普通摘要同流程 ⇒ `row.last_error` 写入 rb 失败摘要（返回 1），守卫只挡 cas_miss。
     - 新增：`current==='refunded'`（行已被他方置 refunded；`last_error` 为 null 或既有 `unknown:`）：`sendRefund` 返回 refunded；`last_error` 保持原值不变；`refundTotal('cas_miss')` undefined；不写 note。
     - 渠道失败不涉及 `cas_miss`（既有 channel_fail/unknown 用例不受影响）。
     - 新增：重放循环⑧ CAS 失手（既有用例增强）：候选 `approved+unknown:` 重放渠道成功但行此时已被处置 `rejected` ⇒ `last_error` 变 `cas_miss: ...`（含渠道单号）、`status` rejected、`channel_refund_no` null、`refundTotal('cas_miss')===1`、`replayUnknown()` 返回 0；外层 warn 保留。
     - 新增 72h 严格边界（在既有候选谓词用例补）：`reviewed_at = now - 72h` 恰等 ⇒ 不入候选/零渠道调用；`now - 72h + 1ms` ⇒ 入候选重放成功；`now - 72h - 1ms`（既有 `-1`）⇒ 不重放且标记保留。
     - 新增 note 截断（两档）：常规 `tradeNo` CAS 失手 ⇒ 含 `人工`/渠道单号/实际态；超长 `tradeNo`（300 字符）⇒ `row.last_error.length === 255`、`startsWith('cas_miss: ')` 为真、含渠道单号前段，**不断言 `人工`**（截尾在 tradeNo 中段）。
     - 新增日志无敏感/形态：`vi.spyOn(service['logger'],'error')`（或捕获 sink）断言 CAS 失手 error 行含退款单号、`CAS 失手`、`channel_refund_no=` 与状态；不含 `password`/`token`/`secret`/手机号短语（数据面无这些字段）。rb 失败日志（正常 rejecting 行既有用例可加捕获断言）仍在。
     - 既有全部 56 用例保持绿；仅 pinned SQL 全文断言与 CAS 失手断言按上迁移/增强，其他断言不删弱。
  2. 运行 `npm -C packages/payment-service test -- test/refund-state.test.ts` 确认红（旧实现无 `cas_miss:` 前缀/无 cas_miss 计数/旧 SQL 文本/SELECT_REJECTING 未过滤/写失败抛错）。
  3. 实现 `refund.service.ts`/`payment.metrics.ts`（D5）；更新类头/注释。
  4. 跑绿（refund-state 全部）；`npm -C packages/payment-service run lint` 绿。
  5. 提交：`feat(payment): 退款 CAS 失手落 cas_miss 标记/计数并排除自动回滚（S2）`。

### Task 5（S2b）：告警规则 `PaymentRefundCasMiss` + 机械闸/规则计数同步（45→46、42→43）

- **Files**：`deploy/monitoring/prometheus/rules/ftl-alerts.yml`、`deploy/monitoring/grafana/dashboards/07-payment.json`（面板标题）、`scripts/verify-monitoring.mjs`、`tools/conformance/src/slices/slice-16-monitoring.ts`、`slice-18-gold-room.ts`、`slice-24-ads-relief.ts`。
- **步骤（TDD：先改 verify-monitoring 期望 → 红；再改 YAML/头注 → 绿）**：
  1. 修改 `scripts/verify-monitoring.mjs`（基线 318 checks）：
     - `EXPECTED_ALERTS` 在支付区后增 `'PaymentRefundCasMiss'`（注释 45→46；46 条 = 43 类）；
     - 头注断言 `alertRaw.includes('**46 条**') && alertRaw.includes('46 条 = 43 类')`，描述改为 46 条 / 43 类；
     - `ALERT_PREDICATES` 增：
       ```js
       // 2027-01-01（第十二批）：退款 CAS 失手对账告警（全局指标，无 game_type；critical）。
       PaymentRefundCasMiss: [
         'increase(payment_refund_total{result="cas_miss"}[10m])',
         '> 0',
         'cas_miss',
         'refund_no',
         'channel_refund_no',
         'currency_ops',
         '不自动重退',
         '不自动回滚渠道事实',
         'refund_rb',
         'PaymentFundOpStalled',
       ],
       ```
     - `GLOBAL_ALERTS` 增 `'PaymentRefundCasMiss'`；
     - 结构断言数组（`labels.severity`/`annotations.summary` 循环处）增 `'PaymentRefundCasMiss'`；
     - 追加字段断言：
       ```js
       const casMissBlock = /- alert: PaymentRefundCasMiss[\s\S]*?(?=\n\s*- alert:|$)/.exec(alertText)?.[0] ?? '';
       ok(casMissBlock !== '', '存在告警 PaymentRefundCasMiss');
       ok(/^\s+severity:\s*critical\s*$/m.test(casMissBlock), 'PaymentRefundCasMiss severity=critical');
       ok(!/^\s*for:\s/m.test(casMissBlock), 'PaymentRefundCasMiss 无 for（立即告警）');
       ok(/^\s*annotations:\s*\n\s+summary:/m.test(casMissBlock), 'PaymentRefundCasMiss 用 annotations.summary');
       ok(/^\s*runbook:/m.test(casMissBlock), 'PaymentRefundCasMiss 用 annotations.runbook');
       ok(casMissBlock.includes('cas_miss'), 'PaymentRefundCasMiss 含 cas_miss');
       ok(casMissBlock.includes('不显示 last_error'), 'PaymentRefundCasMiss runbook 明示管理页不显示 last_error');
       ```
       （合计新增 22 项断言：ALERT_PREDICATES 10 needles + 存在/非 global/唯一 3 + 结构 2 + 自定义 7 ⇒ 预期 checks 340。）
       （谓词/关键字的字面量必须与 YAML 文本共同包含；避免断言 YAML 不存在的字面量。）
     - 运行 `node scripts/verify-monitoring.mjs` 确认红（缺规则/头注 45）。
  2. 修改 `deploy/monitoring/prometheus/rules/ftl-alerts.yml`：
     - 头注第 1 行来源补 `+ 第十二批支付退款 CAS 失手`，`**45 条**`→`**46 条**`；第 2 行 `45 条 = 42 类`→`46 条 = 43 类`（3 类按 severity 拆名不变）；
     - 在 `PaymentReconcileDiff` 之后（支付区）新增：
       ```yaml
             - alert: PaymentRefundCasMiss
               expr: 'increase(payment_refund_total{result="cas_miss"}[10m]) > 0'
               labels:
                 severity: critical
               annotations:
                 summary: 退款 CAS 失手：渠道退款已成功但本地行已被他方处置（可能双付，需人工对账）
                 runbook: 先看 payment-service 日志的 `CAS 失手` error 行取 refund_no / channel_refund_no 与当前状态（管理页退款视图不显示 last_error，需日志或 MySQL 检索）；再查 `SELECT refund_no,status,active_slot,last_error,channel_out_request_no FROM payment_refunds WHERE last_error LIKE 'cas_miss:%'`，并核对 currency_ops 的 `refund:<no>`/`refund_rb:<no>` 锚与支付宝商户后台该笔是否已退——**不自动重退、不自动回滚渠道事实、不自动改本地状态**；cas_miss 的 rejecting 行已退出循环⑦自动回滚（保留金币冻结/占槽），**禁止手工补 refund_rb**（该行滞留会同时触发 PaymentFundOpStalled，属设计使然）；若本地已 rejected 且渠道已退（可能双付）先冻结同订单后续退款申请并人工登记处置，由财务按对账结论处理
       ```
     - 运行 `node scripts/verify-monitoring.mjs` 确认绿并记录 checks 数（基线 318；预期 **340**（+22），以实测为准）。
  3. Python 同步 `deploy/monitoring/grafana/dashboards/07-payment.json` 面板标题（`恢复机器运转量（同锚重放 / 5m）+ 退款生命周期事件（applied/approved/rejected/channel_fail）` → 补 `cas_miss`；保持 JSON 合法）。
  4. 同步 conformance 断言（**仅计数/名集，不改被测实现**）：
     - `slice-16-monitoring.ts`：`EXPECTED_RULES` 支付区加 `'PaymentRefundCasMiss'` + 注释（数量 46；46 条 = 43 类）；注释 `:93`/`:723`/`:774` 的 45→46。
     - `slice-18-gold-room.ts`：`:25` 与 `:159` 注释 45→46；`:1634` 计数 45→46 + 分解加 `+1 退款 CAS 失手（第十二批）`；仿 `:1635` 加 `ruleNames.includes('PaymentRefundCasMiss')` 名在场断言。
     - `slice-24-ads-relief.ts`：`:26` 与 `:176` 注释 45→46；`:691` step 文案 45→46；`:728` 计数 45→46 + 分解加 `+1 退款 CAS 失手（第十二批）`；`:731` 诊断文案 45→46。
     - 本步仅核对 `grep -rn "45 条\|42 类\|恰 45\|=== 45\|length === 45\|, 45," tools/conformance/src scripts deploy` 无过期固化点并记录输出；含 `docs/` 的全仓残留 grep 放到 Task 6 文档同步完成后执行（仅历史 spec/台账/旧 plan 允许命中）。
  5. 运行 `node scripts/verify-monitoring.mjs` 绿；`npm -C tools/conformance test`、`npm -C tools/conformance run lint` 绿；记录输出。
  6. 提交：`feat(monitoring): 新增退款 CAS 失手告警并同步规则计数闸（S2）`。

### Task 6（S2c）：S2 文档同步

- **Files**：`docs/superpowers/specs/2026-10-05-payment-spec.md`（§2.6 指标/告警清单追加第十二批注记：`payment_refund_total` result 增 `cas_miss`、告警第 6 条 `PaymentRefundCasMiss` critical/expr；保留 v1.1 原文与数字历史）、`docs/superpowers/specs/2026-10-05-payment-design.md`（行 37/344-345/375 附近注记：10 指标 + 6 告警；CAS 失手对账化口径/不自动补偿/U7 停自动回滚）、`docs/design.md`（§7.7 支付段：观测「10 指标 + 6 告警（第十二批 +PaymentRefundCasMiss）」、退款链补 `cas_miss:` 对账线索/U7 停自动回滚/不自动补偿）、`docs/ops/first-deploy.md`（监控告警清单 `:1350-1355` 段追加「第十二批」`PaymentRefundCasMiss` 名称/severity/expr/runbook 摘要；「退款审批的几个已知形态」`:1608-1612` 补 `cas_miss:` 标记、查询 SQL、管理页不显示 `last_error`、U7 已停自动回滚/禁止手工补 `refund_rb`、已 rejected 双付形态先冻结同订单再申请/人工登记、不自动补偿先核渠道与 `currency_ops`）、`docs/superpowers/plans/2026-10-05-post-payment-handoff.md`（`:34` 退款审批已知形态补 `cas_miss:`/U7/管理页不显示；`:35`「告警 runbook 5 条」改 6 条）、`docs/superpowers/plans/deviation-ledger.md`（追加第十二批 S2 注记；不改 §0/§1.x 计数）。
- **步骤**：保留历史，追加第十二批注记；确保手册与告警 runbook 字面一致（`cas_miss:`、`refund_no`、`channel_refund_no`、`currency_ops`、`不自动重退`、`不自动回滚渠道事实`、`不显示 last_error`、`refund_rb`、`PaymentFundOpStalled`）；完成后执行全仓残留 grep：`grep -rn "45 条\|42 类\|恰 45\|=== 45\|length === 45" tools/conformance/src scripts deploy docs --include=...`，仅允许历史 spec/台账/旧 plan 命中并记录输出。
- 提交：`docs: 同步第十二批退款 CAS 失手对账化告警与手册（S2）`。

---

## S3：设备解绑后旧连接收敛（user-service + api-gateway + docs）

### Task 7（S3a）：user-service 设备解绑发布 `device_unbind` 踢线事件 + 测试

- **Files**：`packages/user-service/src/auth/session-revocation.ts`、`packages/user-service/src/risk/device-bindings.service.ts`、`packages/user-service/src/risk/admin-risk.controller.ts`（注释）、`packages/api-gateway/src/gateway/gateway.controller.ts`（注释，如提及「不踢旧 socket」）、测试 `packages/user-service/test/session-revocation.test.ts`、`device-bindings.service.test.ts`、`risk-admin.test.ts`。
- **Interfaces**：
  - `SessionRevocationEventReason` 加入 `'device_unbind'`；
  - `publishDeviceUnbindKicked(redis: Pick<Redis, 'publish'>, userId: string, logger: Pick<Logger, 'warn'>): Promise<void>` → `publishEvent(redis, { userId, reason: 'device_unbind' }, logger)`（无 version/jti/sid；失败只 warn 不抛）。
  - `DeviceBindingsService.unbind` 事务体逐字不变（锁读无行 11004 → DELETE → `DEVICE_UNBIND_AUDIT_INSERT_SQL`）；COMMIT 后先 `redis.del(riskBindingKey(userId))`（失败 warn），**无论 DEL 成功/失败**均 `await publishDeviceUnbindKicked(this.redis, userId, this.logger)`；服务返回 `{ previousDeviceId }` 不变，HTTP 仍 200 `{code:0,data:{ok:true}}`；不 revokeAll（U4）。
- **TDD 步骤**：
  1. 先写失败测试：
     - `session-revocation.test.ts`：`publishDeviceUnbindKicked(redis,'u1',logger)` ⇒ `redis.publish` 恰 1 次，channel `session:revoked`，`raw === JSON.stringify({userId:'u1',reason:'device_unbind'})`（键序 userId,reason；无 version/jti/sid 键）；发布 reject ⇒ resolves undefined + `logger.warn` 含 `session revocation publish failed` 与 `(device_unbind)`。
     - `device-bindings.service.test.ts`：fakeRedis 增 `publish: vi.fn(async () => 1)`；成功解绑断言：`redis.del` 参数 `riskBindingKey('u1')`；`redis.publish` 参数 `('session:revoked', JSON.stringify({userId:'u1',reason:'device_unbind'}))`；publish 恰 1 次；`redis.del.mock.invocationCallOrder[0] < redis.publish.mock.invocationCallOrder[0]`；既有事务 SQL 顺序断言保留；DEL 抛错 ⇒ unbind 仍 resolve `{previousDeviceId}`、publish 已调、warn 含 `binding cache DEL failed`；publish 抛错 ⇒ resolve 成功、warn 含 `session revocation publish failed`；404（无行）⇒ 不 del、不 publish、`queries` 仅 `DEVICE_BINDING_LOCK_SELECT_SQL`。
     - `risk-admin.test.ts`（HTTP 真管线）：成功 DELETE 断言 `redis.calls` 含 `del risk:binding:u-A` 与 `publish session:revoked`，解析 publish payload `{userId:'u-A',reason:'device_unbind'}`；404 断言无 publish；审计 INSERT 失败（回滚）断言无 del、无 publish；新增 `redis.failPublish=true` ⇒ DELETE 仍 200 `{code:0,data:{ok:true}}`、绑行已删、审计一行、日志 warn（`session revocation publish failed`）且不影响响应（测试后恢复 `failPublish=false`）。
  2. 运行 `npm -C packages/user-service test -- test/session-revocation.test.ts test/device-bindings.service.test.ts test/risk-admin.test.ts` 确认红（无 publish 调用/无导出函数/类型缺 reason）。
  3. 实现 `session-revocation.ts` 新 reason/发布函数、`device-bindings.service.ts` 调用与头注/注释更新（关闭「不踢旧 socket」残余，写明只踢 WS 不吊销令牌/不递增版本、旧设备 refresh/密码仍可静默首绑残余（U9）、post-commit best-effort、at-most-once/滚动升级残余）；`admin-risk.controller.ts`/`gateway.controller.ts` 注释同步（成功发布 `device_unbind` 踢线（revoked 文案），去掉「不踢旧 socket」）。
  4. 跑绿（上述三文件全部既有+新增）；`npm -C packages/user-service run lint` 绿。
  5. 提交：`feat(user): 设备解绑后发布会话踢线事件（S3）`。

### Task 8（S3b）：api-gateway 解析 `device_unbind` 并踢本地连接 + 测试

- **Files**：`packages/api-gateway/src/gateway/session-revocation.subscriber.ts`、`packages/api-gateway/src/gateway/proxy.gateway.ts`（类型/过滤条件/注释）、测试 `packages/api-gateway/test/session-revocation.subscriber.test.ts`、`proxy.gateway.test.ts`。
- **Interfaces**：
  - `SessionRevocationReason` 增 `'device_unbind'`；
  - `parseSessionRevocationEvent`：`reason === 'device_unbind'` 合法仅当 `p.userId` 非空 string 且 `p.version === undefined && p.jti === undefined && p.sid === undefined`；返回 `{ userId, reason: 'device_unbind' }`；带 `version`/`jti`/`sid` 或空 userId ⇒ null。
  - `kickUserForRevocation`：`device_unbind` 走既有非 banned/logout 分支 ⇒ payload `{ code: ErrCode.TOKEN_EXPIRED, message: '登录状态已失效，请重新登录', reason: 'revoked' as const }`；版本过滤条件改为 `event.reason !== 'banned' && event.reason !== 'device_unbind' && typeof event.version === 'number'`（`device_unbind` 即使直接调用带 version 也不按版本过滤）⇒ 踢该 `userId` 本实例所有本地连接（各 jti/sid/ver 全部）；其他用户零影响；无本地连接 `log` + 返回 0；emit 后 `dropPeer`/unindex/25ms `disconnect(true)` 走既有路径。
- **TDD 步骤**：
  1. 先写失败测试：
     - `session-revocation.subscriber.test.ts`：`parseSessionRevocationEvent(JSON.stringify({userId:'u1',reason:'device_unbind'}))` ⇒ 等值 `{userId:'u1',reason:'device_unbind'}`；非法数组增：`{userId:'u1',reason:'device_unbind',version:0}`、`...version:1.5`、`...version:'1'`、`...jti:'jti-1'`、`...sid:'sid-1'`、`{userId:'',reason:'device_unbind'}`、`{reason:'device_unbind'}` ⇒ null；`conn.emitEvent('message','session:revoked', JSON.stringify({userId:'u1',reason:'device_unbind'}))` ⇒ `proxy.kickUserForRevocation` 收到 `{userId:'u1',reason:'device_unbind'}`。
     - `proxy.gateway.test.ts` 新增用例「第十二批 device_unbind：踢该 userId 全部本地连接（多 sid/jti/ver），revoked 文案，不按版本过滤，其他用户不受影响」：
       - 建立 3 个 user-1 连接（默认 jti-1 ver0；第二连接 `accessPayload({jti:'jti-2', sid:'sid-2', ver:5})`；第三 `accessPayload({jti:'jti-3', sid:'sid-3', ver:0})`，按既有 `accessPayload`/`makeSecondClient` 用法）与 1 个 user-2 连接；
       - 清空 `emitted`/disconnect mock；`kickUserForRevocation({userId:'user-1',reason:'device_unbind'})` ⇒ 返回 3；三个 user-1 连接均收到 `system.error` payload `{code:10004,message:'登录状态已失效，请重新登录',reason:'revoked'}`；user-2 未收帧、未 disconnect、仍在 `userSockets.get('user-2')`；`userSockets.has('user-1')` false（全部 unindex）；**等待 ≥35ms** 后三连接 `disconnect(true)` 被调；被踢 3 连接的 peer 被清（`gateway['peerSockets'].has('client-1'..'client-3')` false；user-2 的 `client-4` 保留、size===1）；无本地连接 `kickUserForRevocation({userId:'ghost',reason:'device_unbind'})` 返回 0 且 warn/不抛；**另重新建立连接后直接调用带 `version: 99` 的 `{userId:'user-1',reason:'device_unbind',version:99}`（模拟直调绕过 parser）仍全踢不按版本过滤**。
  2. 运行 `npm -C packages/api-gateway test -- test/session-revocation.subscriber.test.ts test/proxy.gateway.test.ts` 确认红（parser 返回 null/类型不接受）。
  3. 实现 subscriber 类型/解析分支、注释更新（payload 列表/类头）；`proxy.gateway.ts` 类型/过滤条件（显式排除 device_unbind）与头注/注释补充 `device_unbind` 映射/无版本过滤/迟到事件误踢残余。
  4. 跑绿（两测试文件全部既有+新增）；`npm -C packages/api-gateway run lint` 绿。
  5. 提交：`feat(gateway): 支持设备解绑踢线事件（S3）`。

### Task 9（S3c）：S3 文档/台账/注释同步

- **Files**：`docs/design.md`（§5.1 事件载荷/语义/残余增 `device_unbind` 及只踢 WS 不吊销令牌/旧设备 refresh/密码静默首绑抢回（U9）/迟到事件误踢新会话/at-most-once/滚动升级窗口残余；§7.1 网关解析/踢线分支；§7.2 user-service 实时撤销发布点增 `DeviceBindingsService.unbind`；§10.1 `session:revoked` 载荷列表；不改 §11.2 错误码表；其他风险动作维持）、`docs/ops/emergency-playbook.md`（「风控误杀」行/已知边界小节：解绑成功踢旧 WS 按 revoked 文案、不吊销令牌、旧设备 refresh/密码可静默首绑抢回（丢设备/盗号须耦合客服重置密码或封禁）、解绑后尽快让新设备登录/刷新、迟到事件可能误踢新会话、失败仅 warn）、`docs/ops/first-deploy.md`（安全/风控处置段 `:1170-1172` 附近追加第十二批注记，含 U9 手顺）、`docs/superpowers/plans/deviation-ledger.md`（追加第十二批 S2/S3 注记/新段，保留历史；不改 §0/§1.x 计数）、`docs/superpowers/specs/2026-12-31-account-security-design.md` §5 残余 1 追加第十二批注记（设备解绑踢线；其他残余保留）、`2026-12-31-session-sid-family-design.md` §5/D10 注记（事件 reason 扩 `device_unbind` 内部值；协议/客户端不变；既有残余不变）、`2026-12-31-session-revocation-realtime-design.md` §5 注记（事件 payload 增内部 `device_unbind`；`system.error` 三值不变）、`packages/user-service/src/risk/device-bindings.service.ts` 类头/注释如 Task 7 未更新则补齐。
- **步骤**：保留历史正文追加「【2027-01-01 第十二批注记】」；写明 U4/U5/U9 裁决、只踢 WS 不吊销令牌、旧设备 refresh/密码静默首绑抢回、丢设备/盗号须重置密码/封禁、迟到事件误踢新会话、滚动升级旧网关忽略 `device_unbind`、publish/DEL 失败只 warn、多副本各自本地、其他风险动作维持现状；不引用未涉及 device_unbind 的 `2026-12-30-batch3-risk-hardening-design.md`。
- 提交：`docs: 同步第十二批设备解绑踢线残余注记（S3）`。

---

## 代码审查与全量验证

### Task 10：独立代码审查 + 修复 + 补测

- **范围**：`9e739f5..HEAD`（全部实现/文档提交）；独立 reviewer（子代理）对照 spec/plan 逐条核对：
  - S1 所有注册路径 pending userId 实现/测试（红绿、脏值、fail-open、clear、TTL 过期、带码→无码 U8、既有测试兼容与 eval 计数迁移、无明文手机号、currency 契约测试、并发快照竞态残余登记）；
  - S2 `cas_miss` 标记/计数（先计数日志后写 DB）/两条 SQL 守卫（U7 `SELECT_REJECTING_SQL`）/`rejecting+cas_miss` 零 rb 对照正常行仍回滚/72h 边界/告警规则/计数闸（含 07-payment 标题/slice-18 名断言）/文档/grep 残留/U10 管理面不改；
  - S3 事件发布/网关解析/全踢 payload/版本过滤排除 device_unbind/失败语义/滚动升级/U9 旧设备抢绑残余/迟到事件误踢登记/旧测试迁移/文档；
  - 无越界（协议/配置/迁移/RPC/客户端/admin/conformance 被测实现）、无弱化既有断言、类型检查、attribution。
- **处置**：Critical/Important 必须修并补测试（新 commit `fix(review): 第十二批代码审查修正与补测`）；Minor 可登记/顺手修；审查记录写进 spec §8 与本计划「执行状态」。

### Task 11：全量验证 + 收尾

- **命令与预期**（无 Docker/Redis 已登记的环境边界：opt-in 契约 skip、不跑真栈 conformance/promtool/浏览器）：
  - `npm -C packages/protocol test`、`npm -C packages/protocol run lint`
  - `npm -C packages/user-service test`、`npm -C packages/user-service run lint`
  - `npm -C packages/api-gateway test`、`npm -C packages/api-gateway run lint`
  - `npm -C apps/client test`、`npm -C apps/client run lint`（vue-tsc）
  - `npm -C packages/config-service test`、`npm -C packages/config-service run lint`
  - `npm -C packages/shared test`、`npm -C packages/shared run lint`
  - `npm -C packages/payment-service test`、`npm -C packages/payment-service run lint`
  - `npm -C packages/room-service test`、`npm -C packages/room-service run lint`
  - `npm -C packages/robot-service test`、`npm -C packages/robot-service run lint`
  - `npm -C packages/currency-service test`、`npm -C packages/currency-service run lint`
  - `npm -C tools/conformance test`、`npm -C tools/conformance run lint`
  - `node scripts/verify-admin-static.mjs`
  - `node scripts/admin-players-probe.mjs`
  - `node scripts/admin-config-tabs-probe.mjs`
  - `node scripts/verify-monitoring.mjs`
  - `node scripts/verify-k8s-manifests.mjs`
- 记录每个包测试文件数/用例数/结果与 lint 结果；`verify-monitoring` 检查数（基线 318 → 记录新值）；grep 45/42 残留自证输出；若遇既有环境失败/超时，单独复跑并如实登记。最后 `git status` 干净；计划「执行状态」与最终结果 commit `docs(plan): 记录第十二批代码审查处置、执行状态与全量验证结果`。

---

## 计划审查记录

### 计划对抗审查（2027-01-01，独立 reviewer）

结论：**阻断 0 / 高 2（H1–H2）/ 低 8（L1–L8）**；均已吸收修订：

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| H1 | 高 | S1 测试项 1（bind 响应丢失）误写「apply 两次同 actionId」；bind 抛错即 10007，apply 只在第二次成功时调 1 次 | 已改 Task 2/spec §3.1.4 项 1：第一次 apply 0 次，第二次恰 1 次且 actionId=signup:<ownerId>；两次同 actionId 只断言在 bind 成功后的失败重试链（项 2/4/5）。 |
| H2 | 高 | S2 守卫 `REFUND_ROLLBACK_LAST_ERROR_SQL` 缺行为层测试（仅 pinned SQL/Fake 分支） | 已加确定性用例：`approved` 行已有 `last_error='cas_miss: ...'` → review reject claim rejecting 后 rb 失败 ⇒ 守卫返回 0、last_error 保持 cas_miss 不含 rb 摘要；负向对照 `last_error=null` 正常写入 rb 摘要。 |
| L1 | 低 | S1 空串 pending 值走 NX 与真实 Redis 语义矛盾（键存在时 SET NX 返回 null，不会自愈） | 已改实现思路/测试：`typeof existing === 'string'` 且非 UUID（含空串）一律无 NX 覆盖自愈；`registration-pending.test.ts` 断言空串走无 NX 覆盖。 |
| L2 | 低 | S2 长渠道单号截断用例若断言含「人工」必红（255 截尾切在 tradeNo 中段，人工对账被截掉） | 已分两档断言：常规 tradeNo 含人工/单号/状态；超长 tradeNo 仅断言 `length===255`、`startsWith('cas_miss: ')`、含单号前段，不断言人工。 |
| L3 | 低 | verify-monitoring 新增 checks 估计错误（318→339/+21，非 +11） | 已改预期 340（+22，含 runbook PaymentFundOpStalled 额外断言；以实测为准），并同步 spec §3.2.3/§4.2 与计划。 |
| L4 | 低 | Task 5 的 grep 残留自检早于 Task 6 文档同步，时点必命中 | 已改：Task 5 只 grep `tools/conformance/src`/`scripts`/`deploy`；含 `docs/` 的全仓 grep 移到 Task 6 文档同步完成后。 |
| L5 | 低 | design.md §11.2 实为错误码表非残余节；旧邀请码 spec 不做清单在 §1、残余在 §6、H3 审查记录在 §8 | 已改 spec §1.1/§7 与计划 Task 3/9：S1 文档指向旧 spec §1/§6/审查记录；design.md 残余写 §5.1/§7.1/§7.2/§7.7，不再写 §11.2；S3 残余并入 §5.1/§7.1 同段。 |
| L6 | 低 | post-payment-handoff `:35`「告警 runbook 5 条」漏改 | 已加 Task 6：`:35` 改 6 条；`:34` 退款审批已知形态补 cas_miss/U7/管理页不显示。 |
| L7 | 低 | proxy.gateway 测试等待 25ms 与 KICK_DISCONNECT_GRACE_MS 竞态易 flaky；`peerSockets` 历史数组不会被清空 | 已改 Task 8：等待 ≥35ms（沿用既有约定）；断言被踢三连接的 peer 被清、user-2 的 `client-4` 保留（`size===1`）。 |
| L8 | 低 | spec D9 写不存在的 `SESSION_REVOCATION_REASON` 符号；runbook 未提示 cas_miss rejecting 与 PaymentFundOpStalled 共响 | 已改 spec D9 为 `SessionRevocationEventReason`；YAML runbook/first-deploy/计划补「cas_miss rejecting 滞留同时触发 PaymentFundOpStalled 属设计使然」，verify-monitoring needle 增 `PaymentFundOpStalled`。 |

另 reviewer 核实既有测试影响：S1 仅 `auth.service.test.ts:991-1014` 需迁移（按 `register:phone:` / `register:pending:` 完整键前缀区分脚本计数，注意两者共同前缀 `register:p`）；S2 仅 pinned SQL `:153` 与 `:160-162` 必红（Fake 分支需同步守卫/过滤）；S3 既有测试无额外红项但 `device-bindings.service.test.ts` fakeRedis 必须补 `publish` 防假绿；新 import 需全被使用（`noUnusedLocals`）避免 lint 红。以上均已纳入 Task 2/4/7 步骤。

### 代码审查记录（2027-01-02，独立 reviewer，范围 `9e739f5..67cba21` + Minor 修复）

结论：**Critical 0 / Important 0 / Minor 7**，全部 Minor 已修（见 `fix(review)` 提交与 spec §8 代码审查记录）：
- M-1 S2 `LIKE 'cas_miss:%'` 的 `_` 通配容忍已登记 spec §5 S2 + 代码注释（保守方向，不改 pinned SQL/测例）；
- M-2 risk-admin publish 失败用例补 warn 断言含 `session revocation publish failed`；
- M-3 device-bindings publish 失败用例补 warn 含 `device_unbind`；
- M-4 refunded 幂等用例覆盖既有 `unknown:` 保持且日志断言含 refund_no/`channel_refund_no=`/无 token；
- M-5 S1 补「create 成功后设备闸抛 11005 仍清理 pending」用例；
- M-6 本计划执行状态更新；
- M-7 refund-state 用例标题「四值」改为「既有四值写点（cas_miss 另测）」。
reviewer 核实：改动全在 spec §7 清单内；无协议/配置/迁移/RPC/客户端/admin/conformance 被测实现改动；提交 attribution 齐全；工作区干净。

## 执行状态

- [x] Task 1（S1a）currency 契约测试 — `de71fd2`
- [x] Task 2（S1b）pending userId 幂等（所有注册路径）+ 测试 — `fa00016`
- [x] Task 3（S1c）S1 文档注记 — `71a33de`
- [x] Task 4（S2a）cas_miss 标记/计数/两条 SQL 守卫 + 测试 — `248f08f`
- [x] Task 5（S2b）告警规则 + 机械闸/计数同步 — `7cf436f`
- [x] Task 6（S2c）S2 文档同步 — `f7c7c3e`
- [x] Task 7（S3a）user-service 解绑踢线事件 + 测试 — `8742fca`
- [x] Task 8（S3b）api-gateway 解析/踢线 + 测试 — `8d16de6`
- [x] Task 9（S3c）S3 文档/台账同步 — `67cba21`
- [x] Task 10 独立代码审查 + 修复 — `49a1307`（Critical 0 / Important 0 / Minor 7 全修）
- [x] Task 11 全量验证 + 收尾 — 本提交

### 全量验证结果（最终实现 HEAD `49a1307` 后执行；工作区干净）

- 测试/lint（全部 EXIT 0）：
  - protocol：46 文件 / 564 passed；lint（tsc）通过
  - user-service：41 passed + 1 skipped 文件（42）/ 694 passed + 4 skipped；lint 通过
  - api-gateway：33 passed + 1 skipped 文件（34）/ 626 passed + 1 skipped；lint 通过
  - apps/client：191 passed + 2 skipped 文件（193）/ 2664 passed + 2 skipped；`vue-tsc --noEmit` 通过
  - config-service：28 passed + 1 skipped 文件（29）/ 567 passed + 3 skipped；lint 通过
  - shared：74 文件 / 886 passed + 1 文件 / 1 passed（hz-performance）= 887 passed；lint 通过
  - payment-service：19 文件 / 476 passed；lint 通过
  - room-service：75 文件 / 1277 passed；lint 通过
  - robot-service：19 文件 / 160 passed；lint 通过
  - currency-service：56 passed + 1 skipped 文件（57）/ 658 passed + 3 skipped；lint 通过
  - tools/conformance：8 文件 / 85 passed；lint（tsc）通过
- 静态闸/探针（全部通过）：`node scripts/verify-monitoring.mjs` = **340 checks passed**（基线 318，+22）；`node scripts/verify-admin-static.mjs` = 1231 checks passed；`node scripts/admin-players-probe.mjs` = all checks passed；`node scripts/admin-config-tabs-probe.mjs` = all checks passed；`node scripts/verify-k8s-manifests.mjs` = 99 文档通过；`node scripts/ledger-counts.mjs` = §0 与 §1.x 逐区一致。
- 残留计数 grep 自证：`tools/conformance/src`、`scripts/`、`deploy/` 仅余第十一批历史注释命中 45/42；无过期规则计数固化点。
- 环境边界（本机无 Docker/Redis/真栈）：`REDIS_CONTRACT_URL` opt-in 契约（user-service / api-gateway / config-service / currency-service 跳过项）skip；未跑真栈 conformance（slice-16/18/24 规则计数与 slice-32 并发由权威轮）、未跑 promtool、未跑真浏览器/未做真库 `LIKE`/时间边界验证；slice-32 既有契约未改动（S1 未改协议/接口）；均已在 spec §5/§6 登记。静态探测/Gate 全通过。

---

## 第十三批注记（2027-01-02）

第十二批登记的三项残余已在第十三批收口：S1 pending 值改 JSON `{userId, grant}`（首次即将 apply 前经 `FREEZE_PENDING_GRANT_LUA` 冻结并保留剩余 TTL；bind 失败/grant=0 不冻结；legacy 兼容；滚动升级旧 pod 覆盖 JSON/重置 TTL 残余登记）关闭配置变更 14002 主路径；currency `used` 分支当前读复查 + `INSERT IGNORE` 落败分支补计 `already_bound` 关闭并发快照瞬时 11006；孤儿绑定/钱包维持登记接受并补 first-deploy 同库只读 SQL（`owner_type='user'`）。详见 `docs/superpowers/specs/2027-01-02-batch13-registration-retry-local-fail-unbind-reclaim-design.md` 与本批计划。


### 第十三批 S3 注记（2027-01-02）

第十二批 U9/M5 残余已在第十三批收口：C8 解绑时（开关开）写 `risk:unbind:{userId}`=旧设备（TTL 7d），REST `checkOrBind` 与网关 WS 握手同口径拒绝旧设备 11005、新设备首绑清标记（无 deviceId/Redis 故障 fail-open；无 admin 清除；维持 U4 不 revokeAll；TTL 后/滚动窗口残余登记）；C10 `banned`/`device_unbind` 内部事件带可选 `at` 且网关按 JWT `iat` 跳过事件后新会话（降级迟到/重投误踢；同秒/时钟残余登记）。详见 `docs/superpowers/specs/2027-01-02-batch13-registration-retry-local-fail-unbind-reclaim-design.md` 与本批计划。

> **【2027-01-02 第十四批注记 · pending 侧车键 + 孤儿只读对账】**第十四批将 pending 主键回归纯 UUID 并把 grant 快照迁到侧车 `register:pending:grant:{hash}`（2-key Lua；兼容 legacy JSON；旧 pod 兼容主窗口关闭，旧 pod 不读侧车/只删主键残留残余登记）；孤儿绑定/钱包新增管理面只读 `GET /api/admin/wallet/reconcile/orphans[.csv]`（15 分钟在途时窗、`owner_type='user'`、limit≤200、只读不清理/不改资金）。详见 `2027-01-02-batch14-refund-reconcile-unbind-marker-orphan-pending-design.md`。

**【2027-01-03 第十五批注记】**（1）退款：`unknown:` 行驳回须显式确认（`confirmUnknownRisk:true` + 非空 `note`，否则 409/15009 或 400，行保持原态；确认后 confirmed claim 仍排除 cas_miss + inline rb；rb 失败覆盖 unknown 标记并进循环⑦）；`refreshRefundGauges` 调用点安全包容错（已提交结果/扫描后续循环不受影响，下轮纠正；告警可能假阴性）；`payment_refund_unreconciled` 增 `rejected_cas_miss`/`rejected_unknown`/`approved_unknown_stale`（规则仍 47 条 = 44 类）；不新增人工终态手柄/不自动重退/不自动回滚渠道事实/不自动改本地态。（2）设备解绑标记：单段 Lua 原子读（`READ_UNBIND_MARKER_LUA`；空串/失败语义保持）；清除审计 detail 增 `outcome`（attempted/cleared/del_failed；INSERT→DEL→UPDATE by insertId；失败 warn 保留 attempted；响应仍 200 `{ok:true}`）。（3）孤儿只读对账端点 `GET /api/admin/wallet/reconcile/orphans[.csv]` 权限收窄 `super_admin|operator|finance`（policy P-w1；viewer 403；UI 门面；旧网关滚动窗口残余登记）；面板/导出维持只读，CSV 同 query limit=50 非全量。（4）pending：`freezePendingGrant` 异常有限重试（[100,300]ms≤3 次/不阻断/失败 warn）；legacy JSON 主键经 `NORMALIZE_LEGACY_PENDING_LUA` 归一回纯 UUID（先侧车后主键、保留 TTL、grant:null 保留既有侧车、0/异常重读当前值、旧 pod 兼容矩阵）；旧 pod 滚动按实际 maxUnavailable:0/maxSurge:1 重叠窗口文档化。详见 `2027-01-03-batch15-refund-unknown-reconcile-unbind-audit-orphan-pending-design.md`。
