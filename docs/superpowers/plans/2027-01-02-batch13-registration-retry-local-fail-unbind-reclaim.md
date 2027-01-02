# 第十三批（非增长）实现计划：S1 注册重试幂等残余 / S2 退款本地收口失败对账化 / S3 设备解绑抢回与迟到事件收敛

> 对应 spec：`docs/superpowers/specs/2027-01-02-batch13-registration-retry-local-fail-unbind-reclaim-design.md`（设计对抗审查与用户裁决 C1–C10/D1–D12 见该 spec §0/§2.2/§8）。
> 基线：`dev` = `73ae7ec`。流程：`docs/dev-process.md`（TDD：红 → 绿 → 独立 commit）。
> 用户 2027-01-02 裁决（全部推荐项）：
> - S1：C1 允许 current read + 补齐 INSERT IGNORE 落败分支计数；C2 JSON `{userId,grant}` + apply 前冻结（PTTL/保留 TTL）+ legacy 兼容，接受滚动升级窗口；C3 登记接受 + 只读 SQL。
> - S2：C4 各步最多 3 次尝试/退避 `[100,300]ms`；C5 复用 `cas_miss` + 扩写 `PaymentRefundCasMiss`（46/43 不变，管理面不改）；C6 标记+重试+人工 runbook（20 分钟阈值，不自动重放无标记 approved）；C7 per-row try/catch + error 日志。
> - S3：C8 `risk:unbind:{userId}` TTL 7d + 开关门控 + 提交后 SET→DEL→publish + REST/WS 同口径，不 revokeAll；C10 内部事件 `at` + 网关 `iat` 过滤（banned/device_unbind）。
> 无 pnpm/Docker/Redis：用 `npm -C <pkg> test` / `npm -C <pkg> run lint`；opt-in Redis 契约 skip；不跑真栈 conformance/promtool/浏览器。
> 每 commit 尾行：`Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。不推送/不部署/不打 tag/不合并 master。

## Global Constraints

- 不新增配置键、协议字段/错误码、DB 迁移、新 RPC、pub/sub 频道；仅允许已裁决项：`risk:unbind:{userId}` 新 Redis 键、pending JSON 值形态/`FREEZE_PENDING_GRANT_LUA`、内部 `session:revoked` 事件可选 `at`、`cas_miss` 语义扩写/告警文案。
- 不改资金算法/渠道协议/退款状态机/钱包；不自动重退、不自动回滚外部渠道事实、不自动改本地终态；不改 `unknown:` 72h/退避表/`REFUND_CHANNEL_LAST_ERROR_SQL`/`REFUND_ROLLBACK_LAST_ERROR_SQL`/`SELECT_REJECTING_SQL` 全文（仅 `SELECT_REFUND_TARGET_SQL` 增投影 `last_error`）。
- 不改 11006 三档/11004/10007/10006/11005 文案；不改 phone lock/pending TTL/fail-open 语义；不改 ban/unban/logout/改密重置踢线语义与 `system.error.payload.reason` 三值；不改 `throttle/unthrottle/dismiss/unban`；protocol/client 零改动。
- 不改 admin/客户端/conformance 被测实现；S2 仅扩写现有告警/谓词与文档（规则数 46/43 不变）。
- 不弱化既有断言；精确 payload/`socketUsers`/SQL 断言随实现迁移并保留判别力；每任务完成勾选本计划并单独 commit。

---

## S1：注册邀请码/重试幂等残余

### Task 1（S1a）：currency 并发当前读 + 计数补齐

- **Files**：`packages/currency-service/src/agent/agent-bindings.service.ts`、`packages/currency-service/test/agent-bindings.test.ts`。
- **Interfaces**：
  - export `BIND_AGENT_SELECT_FOR_UPDATE_SQL = 'SELECT `agent_id` FROM `agent_bindings` WHERE `owner_id` = ? FOR UPDATE'`。
  - `bindFromSignup`：`codeStatus === 'used'` 分支在 `CODE_STATUS_LOCK_SQL` 之后：
    ```ts
    if (codeStatus === 'used') {
      const cur = (await manager.query(BIND_AGENT_SELECT_FOR_UPDATE_SQL, [input.ownerId])) as Array<Record<string, unknown>>;
      if (cur.length > 0) {
        if (String(cur[0]!.agent_id) === resolved.agentId) {
          agentInviteConsumedTotal.inc({ result: 'already_bound' });
          return { status: 'already_bound' as const };
        }
        this.invalid('邀请码无效', 'invalid');
      }
      this.invalid('邀请码已被使用', 'used');
    }
    ```
  - `INSERT IGNORE` affected 0 分支：内联 SQL 替换为 `BIND_AGENT_SELECT_FOR_UPDATE_SQL`；同代理分支先 `agentInviteConsumedTotal.inc({ result: 'already_bound' })` 再 return。
  - 注释更新（竞态关闭；冻结代理/并发 active 码边界登记）。
- **TDD 步骤**：
  1. 写失败测试：
     - `makeDb` 增选项 `snapshotBlindOwners?: string[]`（对 `BIND_SELECT_BY_OWNER_SQL` 精确 SQL 且 owner 在列返回 []；`BIND_AGENT_SELECT_FOR_UPDATE_SQL` 用 **`sql === BIND_AGENT_SELECT_FOR_UPDATE_SQL` 精确识别**（不要用包含子串，既有 `BIND_SELECT_FOR_UPDATE_SQL` 也含 `WHERE \`owner_id\` = ? FOR UPDATE`）返回绑定行（与既有内联 SQL 同回值）。
     - pinned 常量：`expect(BIND_AGENT_SELECT_FOR_UPDATE_SQL).toBe('SELECT \`agent_id\` FROM \`agent_bindings\` WHERE \`owner_id\` = ? FOR UPDATE')`。
     - metric delta helper：
       ```ts
       const consumedCount = async (result: string): Promise<number> => {
         const text = await metricsRegistry().metrics();
         const m = new RegExp(`^agent_invite_consumed_total\\{result="${result}"\\} (\\d+(?:\\.\\d+)?)$`, 'm').exec(text);
         return m ? Number(m[1]) : 0;
       };
       ```
       （参考 `agent-invite-metrics.test.ts` 的实际 metric 名/标签顺序；如 registry 名称不同按实际调整；逐用例前后差值断言）。
     - 新用例（`makeDb` 初始 `{ u1: { agent_id:'a', ... } }`, `codeStatus:'used'`, `snapshotBlindOwners:['u1']`）：
       - 快照盲同代理 used ⇒ `{status:'already_bound'}`；`codeStatus.value==='used'`；`claimParams.length===0`；`history.length===0`；`already_bound` +1，`used` +0。
       - 快照盲异代理（初始绑定 agent 'b'，resolved agentId 'a'）⇒ 抛 11006 `邀请码无效`；`invalid` +1；无 claim。
       - 快照盲无绑定（bindings 空，仅 snapshotBlind 无意义）used ⇒ 抛 11006 `邀请码已被使用`；`used` +1。
       - `INSERT IGNORE` 落败同代理（既有 `failBindingInsert`/并发预置？构造：预检返回空（snapshotBlindOwners）而 bindings 已含 u1 同代理同时 codeStatus active ⇒ claim 发生后 INSERT IGNORE 返回 0（bindings.has）⇒ 当前读同代理）⇒ `already_bound` 且 `already_bound` +1（补计数判别）。
  2. 跑 `npm -C packages/currency-service test -- test/agent-bindings.test.ts` 确认红（新 SQL 未识别/行为不符）。
  3. 实现 D1；更新注释。
  4. 跑绿（17+新用例全部）；`npm -C packages/currency-service run lint`。
  5. 提交：`feat(currency): 邀请码并发重试当前读复查并补齐 already_bound 计数（S1）`。

### Task 2（S1b）：user-service pending JSON + apply 前 grant 冻结

- **Files**：`packages/user-service/src/auth/registration-pending.ts`、`src/auth/auth.service.ts`、`test/registration-pending.test.ts`、`test/auth.service.test.ts`。
- **Interfaces**（spec §3.1.2/§3.1.3 逐字）：
  - `REGISTER_PENDING_KEY_PREFIX`、`REGISTER_PENDING_TTL_MS=600_000`、`COMPARE_AND_DELETE_LUA`（不变）。
  - `FREEZE_PENDING_GRANT_LUA = "local cur = redis.call('get', KEYS[1]); if cur ~= ARGV[1] then return 0 end; local ttl = redis.call('pttl', KEYS[1]); if ttl <= 0 then return 0 end; redis.call('set', KEYS[1], ARGV[2], 'PX', ttl); return 1"`。
  - `PendingRegistration { userId: string; grant: number | null; storedValue: string }`。
  - `encodePendingValue(userId, grant): string` → `JSON.stringify({ userId, grant })`。
  - `parsePendingValue(raw): { userId; grant } | null`（legacy UUID ⇒ grant null；JSON 校验 plain object/合法 UUID/grant null|undefined|安全整 0..1_000_000；否则 null）。
  - `acquirePendingRegistration(redis: Pick<Redis,'get'|'set'>, phone, logger): Promise<PendingRegistration>`（GET 合法复用不写；脏值覆盖 `SET key JSON PX TTL` 无 NX + warn `registration pending userId invalid; replaced with fresh uuid`；缺失 `SET key JSON PX TTL NX`，OK 返回；竞败再 GET 合法/非法；catch warn `registration pending userId unavailable:` + 返回 `{fresh, null, JSON(fresh,null)}`）。
  - `freezePendingGrant(redis: Pick<Redis,'eval'>, phone, userId, expectedValue, grant, logger): Promise<{frozen: boolean; storedValue: string}>`（newValue=`encodePendingValue(userId,grant)`；`eval(FREEZE_PENDING_GRANT_LUA, 1, registerPendingKey(phone), expectedValue, newValue)`；`Number(res)===1` ⇒ `{true,newValue}`；否则 warn `registration pending grant freeze skipped (value changed or missing TTL)` 并返回 `{false,expectedValue}`；catch warn `registration pending grant freeze failed: ...` ⇒ `{false,expectedValue}`）。
  - `clearPendingUserId(redis: Pick<Redis,'eval'>, phone, expectedValue, logger): Promise<void>`（按 expectedValue 比较删；失败 warn 既有文案）。
  - 移除 `acquirePendingUserId`。
  - `AuthService.registerLocked`（spec §3.1.3）：pending 获取在必填空码拒绝后；bind 保持；`const grant = pending.grant ?? this.configCache.signupGrant();`；`let expectedPendingValue = pending.storedValue;`；`if (grant > 0 && pending.grant === null) { const frozen = await freezePendingGrant(...); expectedPendingValue = frozen.storedValue; }`；apply（grant>0）/create 不变；clear 传 `expectedPendingValue`；更新头注/注释。
- **TDD 步骤**：
  1. 写失败测试：
     - 重写 `registration-pending.test.ts`（见 spec §4.1 全分支；原 `acquirePendingUserId` 用例迁移到 `acquirePendingRegistration`，断言 `storedValue` 为 JSON/legacy 原值；新增 `freezePendingGrant` 成功/返回 0/抛错 warn；`parse/encode` 合法/非法矩阵；`clearPendingUserId` JSON/legacy 原值）。
     - 更新 `auth.service.test.ts`：
       - fakeRedis eval 增 `FREEZE_PENDING_GRANT_LUA` 分支：
         ```ts
         if (script === FREEZE_PENDING_GRANT_LUA) {
           const [keyRaw, expectedRaw, newRaw] = rest.map(String) as string[];
           const entry = live(keyRaw);
           if (!entry || entry.value !== expectedRaw) return 0;
           const ttl = entry.expiresAt === null ? -1 : entry.expiresAt - now;
           if (ttl <= 0) return 0;
           entry.value = newRaw;
           return 1;
         }
         ```
       - 「注册重试幂等（第十二批）」describe 迁移：pending value 解析 helper（`pendingOf(redisMock, phone)` 解析 `peek(key)?.value` JSON/legacy 取 `userId/grant`）；所有 `toMatch(UUID_LIKE)`/`SET 参数值` 迁移；每用例断言不弱化（ownerId/actionId/replayed/同 id/键删/legacy/脏值/fail-open/TTL 过期/手机锁/clear 失败/设备闸后清理等）。
       - 新增用例（spec §4.1）：grant 冻结后改配置仍同 delta/同 actionId replay；bind 失败不冻结（**断言 `peek(key).value` 为 JSON 且 `grant:null`**，旧实现必红）；冷启 0 不冻结→配置 100 后 apply 100（**断言首次创建值 JSON grant:null，旧实现必红**）；freeze 返回 0 ⇒ 仍按当前 grant apply + warn `freeze skipped` + 注册成功 + 键删除（因值仍为初始 JSON，clear 命中）；**freeze 已生效但响应丢失/抛错**（定制 eval：先改 store 为 frozen JSON 再抛错）⇒ 仍按当前 grant apply + warn `freeze failed` + 注册成功，clear 用旧 expected 不命中 ⇒ 键残留为 frozen JSON（含 grant）且剩余 TTL 未被重置；freeze evals 抛错但未生效（直接抛错）⇒ apply/warn/clear 命中删除；legacy UUID 预置 → 冻结转 JSON（eval 参数 expected=uuid）→ clear 用 frozen JSON；首次 SET 值为 `JSON.stringify({userId, grant:null})`；freeze 不续期（`redisMock.now()` 推进后 expiresAt 不变/剩余 TTL 保持）。
     - `auth.service.test.ts` 待迁移必改行（审查核实）：`1698/1729/1757/1781/1806`（`peek().value`）、`1840/1885/1887`（SET 参数 UUID 断言）、`1969`（`peek().value`）；逐处改为解析 JSON/legacy 并保持原判别力。既有 `eval` 总次数断言（`1011` 行 3 次、`1022` 行 1 次）因默认 grant=0 不触发 freeze，保持；有 grant>0 的新用例按脚本类型分别断言（含 `FREEZE_PENDING_GRANT_LUA`），不写死总 eval。
     - 新增 opt-in Redis 契约测试 `packages/user-service/test/registration-pending.redis-contract.test.ts`（`process.env.REDIS_CONTRACT_URL` 缺失则 `describe.skip`）：用真实 Redis 验证 `FREEZE_PENDING_GRANT_LUA`（值匹配且 TTL>0 ⇒ 返回 1、值变 frozen JSON、PTTL 剩余不增；值不匹配 ⇒ 0 不改；无 TTL 键 ⇒ 0；legacy UUID→JSON）与 `COMPARE_AND_DELETE_LUA` 按值删；无 Redis 环境 skip 在 Task 12 记录。
  2. 跑 `npm -C packages/user-service test -- test/registration-pending.test.ts test/auth.service.test.ts` 确认红（新接口缺失/值形态不符）。
  3. 实现 `registration-pending.ts` 与 `auth.service.ts`（D2）；清理旧引用。
  4. 跑绿（两文件全部 + 相关）；`npm -C packages/user-service run lint`。
  5. 提交：`feat(user): 注册重试 pending 值快照 grant 并在首次 apply 前冻结（S1）`。

### Task 3（S1c）：S1 文档同步

- **Files**：`docs/superpowers/specs/2026-11-03-agent-invite-required-single-use-design.md`（§1/§6/审查记录注记）、`docs/superpowers/specs/2027-01-01-batch12-invite-idempotency-refund-cas-device-unbind-design.md` §5 S1 注记、`docs/superpowers/plans/2027-01-01-batch12-...md` 注记、`docs/design.md`（§7.2 注册重试幂等段：JSON 值/apply 前冻结/KEEPTTL/脚本/残余；§10.1 `register:pending` 行类型 JSON 与脚本说明）、`docs/ops/first-deploy.md`（孤儿只读 SQL + 手顺 + 滚动/冷启语义）、`docs/superpowers/plans/deviation-ledger.md`（追加第十三批 S1 注记；不改 §0/§1.x 计数）。
- **步骤**：保留历史追加「【2027-01-02 第十三批注记】」；写明 C1/C2/C3 裁决与残余（TTL 外/改码/孤儿只读 SQL/冷启 0 不冻结/apply 前失败不冻结/冻结失败退化/legacy 14002/滚动升级旧 pod 覆盖 JSON/冻结异常/真库未跑）；不删旧文。
- 提交：`docs: 同步第十三批注册重试幂等残余注记（S1）`。

---

## S2：支付退款本地收口失败对账化 + 单行隔离

### Task 4（S2a）：`sendRefund` 全窗口 + 观测/标记 + reject 守卫

- **Files**：`packages/payment-service/src/refund/refund.service.ts`、`src/metrics/payment.metrics.ts`（help/注释）、`test/refund-state.test.ts`。
- **Interfaces**（spec §3.2.1–3.2.4 逐字）：
  - `export const REFUND_LOCAL_WRITE_RETRY_BACKOFF_MS: readonly number[] = [100, 300];`
  - `retryLocalWrite<T>(op): Promise<T>`（3 次/退避 100/300）；`readStatusWithRetry(no)`。
  - `sendRefund`：channel 抛错转 failure（未知）；CAS 写 retry；CAS 写抛错后 `readStatusWithRetry`：refunded ⇒ 返回 refunded + warn；可读非 refunded ⇒ `recordChannelSuccessLocalFail(no, 'cas_write', state, note)` + 返回 `{done:true,status:current}`；读也失败 ⇒ `recordChannelSuccessLocalFail(no, 'cas_write', 'unknown', note)` 后抛原 CAS 错；affected=0 + readStatus 抛错 ⇒ `recordChannelSuccessLocalFail(no, 'read_status', 'unknown', note)` 后抛原错；affected=0 非 refunded ⇒ `recordChannelSuccessLocalFail(no, 'cas_miss', current, note)` 返回 current；`refunded` 幂等不计。
  - `recordChannelSuccessLocalFail(no, phase, state, note)`（**不含未使用的 tradeNo 参数**；先 `cas_miss.inc()` + error 日志 `🔴 退款 ${no} CAS 失手/本地收口失败（phase=${phase}, state=${state}）：${note}`，再 retry 写 `REFUND_ROLLBACK_LAST_ERROR_SQL`，失败 warn 既有文案；`sendRefund` 调用处传 `(no, phase, state, note)`）。
  - `SELECT_REFUND_TARGET_SQL` 增投影 `last_error`（新全文 `'SELECT \`refund_no\`, \`order_no\`, \`user_id\`, \`coins\`, \`amount_fen\`, \`reason\`, \`channel_out_request_no\`, \`last_error\` FROM \`payment_refunds\` WHERE \`refund_no\` = ?'`）；`RefundTargetRow.last_error?: unknown`。
  - `review('reject')`：claim 后 `target = await loadRefundTarget`；`lastError` startsWith `cas_miss:` ⇒ error 日志 `跳过自动 refund_rb`，不调用 `applyRollback`；否则照旧；读 `status` 返回。
  - `payment.metrics.ts` help/注释：`cas_miss` 语义含本地写/读失败。
- **TDD 步骤**：
  1. Fake DB 扩展（`refund-state.test.ts`）：
     - 添加 `failures: Array<{ sql: string; error: Error; remaining: number; match?: (params: unknown[]) => boolean }>` + `injectSqlFailure(sql, error, times = 1, match?: (params: unknown[]) => boolean)`；`core` **先** `this.queries.push({sql, params})`，**再**匹配 failures：仅当 `(match === undefined || match(params))` 且（remaining===Infinity 或 >0）时 throw（有限则 `remaining -= 1`）；放在 lock SQL 检查之后、switch 之前。
     - `failLastErrorWrite` 改为持久（存在时 `REFUND_ROLLBACK_LAST_ERROR_SQL` 抛错，不自动清空）；另 `SELECT_REFUND_TARGET_SQL` 返回加 `last_error: row.last_error`。
     - 更新 pinned SQL `SELECT_REFUND_TARGET_SQL` 全文；新增 `REFUND_LOCAL_WRITE_RETRY_BACKOFF_MS` 断言。
     - 迁移既有用例：「守卫行为：已有 cas_miss ...（1540-1558）」→ 改为两类：
       - casRow approved + `cas_miss:` 驳回 ⇒ 返回 rejecting、row rejecting、active_slot=1、last_error 原值、`apply` 仍 0 调用（对 casRow），日志含跳过；
       - plainRow approved + null 驳回（`apply` 仍抛模拟 rb 失败）⇒ row **rejecting**、`last_error` 写入 `'服务暂时不可用，请稍后重试'`（普通摘要仍写入）、`apply` 1 次（仅 plainRow，casRow 不调）；另新增成功路径对照（`apply` 成功）⇒ plainRow rejected、`apply` 1 次。
       - 新增「CAS 失手重复写不覆盖既有 cas_miss 守卫」：seed pending + last_error `cas_miss: 既有`，channel success 同时行被置 rejected ⇒ CAS miss ⇒ guard SQL 返回 0（与 fake 同向）⇒ last_error 仍 `'cas_miss: 既有'`、cas_miss 计数 1、仍返回 rejected。
     - 既有 M3（`failLastErrorWrite`）保持预期：retry 3 次均抛（持久注入）⇒ 仍计 cas_miss、error 日志 CAS 失手、warn `CAS 失手对账摘要写入失败`、返回实际态、row 未改。
     - **统一 fake timers 纪律**：所有经过 `retryLocalWrite`/退避等待的新用例（含 M3 迁移）均 `vi.useFakeTimers()` 并在 `finally` 恢复 `vi.useRealTimers()`（避免 0.4~1.2s 真时钟等待与既有退避测试互扰）。
     - 新增用例：CAS 写失败 1 次恢复（`injectSqlFailure(REFUND_TO_REFUNDED_SQL, new Error('db'), 1)`，fake timers 断言 100ms 退避、最终 refunded、无 cas_miss、last_error null、写入调用 2 次——因 push 在失败判断前，两次均入 queries）；CAS 写持续失败 + readStatus 可读 rejected（3 次 CAS、readStatus **1 次**、phase=cas_write/state=rejected、cas_miss 1、日志含 refund_no 值/`channel_refund_no=`/`phase=cas_write`/`state=rejected`/`CAS 失手`、note 含 `cas_miss: `/tradeNo/人工/`state=rejected`、返回 rejected、不误置 refunded）；另单测 readStatus 瞬时失败 2 次后成功（`injectSqlFailure(SELECT_REFUND_STATUS_SQL, err, 2)`）⇒ 3 次读取、退避 100/300ms、最终读得 rejected；CAS 写持续失败 + readStatus 持续失败（phase=cas_write/state=unknown、尝试写标记/失败 warn、抛原 CAS 错；另一变体 readStatus 持续失败但标记写成功落库）；CAS 写失败后 readStatus=refunded（返回 refunded、无 cas_miss、无 last_error、warn 日志）；CAS affected=0 + readStatus 抛错（`injectSqlFailure(SELECT_REFUND_STATUS_SQL, err, Infinity)`；cas_miss 1、phase=read_status/state=unknown、日志/摘要写尝试、抛错）；标记写失败 1 次重试恢复（`injectSqlFailure(REFUND_ROLLBACK_LAST_ERROR_SQL, err, 1)` ⇒ 第 2 次成功 row.last_error 落库、无失败 warn；断言调用次数 2）。
  2. 跑 `npm -C packages/payment-service test -- test/refund-state.test.ts` 确认红。
  3. 实现 D4/D5/D7/D9（`sendRefund`/helper/`SELECT_REFUND_TARGET_SQL`/reject 守卫/help 注释）。
  4. 跑绿；`npm -C packages/payment-service run lint`。
  5. 提交：`feat(payment): 退款渠道成功后本地收口失败重试观测与驳回回滚守卫（S2）`。

### Task 5（S2b）：`refundAtChannel` 异常出口 + 三循环单行隔离

- **Files**：`packages/payment-service/src/refund/refund.service.ts`、`test/refund-state.test.ts`、`src/scan/scan.service.ts`（注释，如提及 fail-fast）。
- **Interfaces**（spec §3.2.3/§3.2.5）：
  - `refundAtChannel`：退避间隙复核用 `readStatusWithRetry` + try/catch（error 日志固定模板 `phase=recheck_read, state=unknown, finalClass=..., channel_refund_no=null, channel_out_request_no=...`；按 lastClass 写 `REFUND_CHANNEL_LAST_ERROR_SQL`（retry；失败 warn）后抛原错）；退避穷尽先 `channel_fail.inc()` + error 日志固定模板（含既有子串 `退款 ${no} 渠道退避表穷尽（${REFUND_RETRY_BACKOFF_MS.length + 1} 发）`、`phase=channel_exhausted`、`finalClass=`、`state=approved(claimed)`、`channel_refund_no=null`、`channel_out_request_no=`、既有「留 approved（unknown: 标记，转扫描低频重放）/（转人工，不重放）」）再 retry 写 `REFUND_CHANNEL_LAST_ERROR_SQL`（失败 warn）再 `readStatus(no)`。
  - `replayUnknown`：per-row try/catch，内部摘要写改 `retryLocalWrite`；成功非 refunded 日志改为 `扫描重放本地收口未成（实际态 ${shot.status}）——按 CAS 失手/本地失败处置`；catch `logger.error('退款 ${no} 扫描重放单行失败（phase=replay_unknown，不中断本轮）：...')`。
  - `resolveHolding`/`rollbackRecovery`：per-row try/catch，catch error 日志含 `phase=resolve_holding`/`phase=rollback_recovery` + `退款 ${no}`；循环结束仍 `await this.refreshRefundGauges()`。
- **TDD 步骤**：
  1. 新增失败测试：
     - `channel.refund` 抛错（fake channel `refund: async () => { throw new Error('buildSigned boom'); }`）：6 发退避后 `channel_fail` 1、`unknown:` 标记含消息、error 日志含 `渠道退避表穷尽（6 发）`/`phase=channel_exhausted`/`channel_refund_no=null`/`channel_out_request_no`、行 approved；replayUnknown 候选行 channel 抛错 ⇒ 刷新 unknown 标记/日志、不中断。
     - 退避间隙 `readStatus` 持续抛错（`injectSqlFailure(SELECT_REFUND_STATUS_SQL, err, Infinity)`；`channel.refund` 持续未知失败；fake timers 推进第 1 发后退避 1000ms + readStatus 重试退避 100/300ms）：`review` 抛错（rejects）、error 日志含 `phase=recheck_read`/`state=unknown`/`finalClass=unknown`/`channel_refund_no=null`/`channel_out_request_no`、行 `last_error` 以 `unknown:` 开头（retry 写成功）、无 `channel_fail` 计数、渠道调用 1 次。
     - 退避穷尽摘要写持续失败（`injectSqlFailure(REFUND_CHANNEL_LAST_ERROR_SQL, err, Infinity)`；fake timers）：`channel_fail` 1、error 日志含全部固定子串（新增断言：既有 `渠道退避表穷尽（6 发）` 子串 + `phase=channel_exhausted`/`channel_refund_no=null`/`channel_out_request_no`/`finalClass=`/`state=approved(claimed)`）、warn `渠道失败摘要写入失败`、`review` 仍返回 `approved`、row.last_error null；对照：失败 1 次（`times:1`）⇒ retry 第 2 次成功，row.last_error 为 `unknown:`/明确摘要、无失败 warn。
     - 单行隔离：`replayUnknown` seed 3 个 unknown approved 行；fake channel 按 `outRequestNo`：row1/row3 返回成功（⇒ refunded 收敛），middle（row2）返回明确业务失败（`channelCode:'40004'`）以走摘要写分支；`injectSqlFailure(REFUND_CHANNEL_LAST_ERROR_SQL, err, Infinity, (params) => params[1] === middleNo)` 使 middle 摘要写抛错被 per-row catch；断言 row1/row3 `refunded`、返回值 `converged === 2`、middle 仍 approved + 旧 `unknown:` last_error、error 日志含 `phase=replay_unknown` 与 middleNo、gauge 刷新。
     - `resolveHolding` 3 行，中间行 `REFUND_HOLD_TO_PENDING_SQL` 抛（`match` params[0]===middleNo）；其余 2 行 pending/failed 收敛，返回 2，日志 `phase=resolve_holding` + middle no。
     - `rollbackRecovery` 3 个正常 rejecting 行，中间行 `REFUND_ROLLBACK_TO_REJECTED_SQL` 抛（match params[0]===middleNo）；其余 2 行 rejected，返回 2，日志 `phase=rollback_recovery` + middle no。
     - 既有 62 用例保持绿（含退避序列/穷尽日志 etc.；必要时迁移断言到新模板但保留所有既有子串判别）。
  2. 跑定向测试红。
  3. 实现 D8/D10；更新 `scan.service.ts` 注释。
  4. 跑绿；lint。
  5. 提交：`fix(payment): 退款退避/扫描异常出口观测与循环单行隔离（S2）`。

### Task 6（S2c）：告警扩写 + 监控闸 + 文档

- **Files**：`deploy/monitoring/prometheus/rules/ftl-alerts.yml`（仅 `PaymentRefundCasMiss` summary/runbook 文案；头注/条数/表达式不变）、`scripts/verify-monitoring.mjs`（`PaymentRefundCasMiss` needles 增 `phase=`、`cas_write`、`read_status`、`20 MINUTE`、`不自动重放` 等与 YAML 共含字面量；既有 needles 保留；结构断言保留）、`docs/superpowers/specs/2026-10-05-payment-spec.md` §2.6 注记、`2026-10-05-payment-design.md` 告警注记、`docs/design.md` §7.7 追加、`docs/ops/first-deploy.md`（告警清单追加第十三批段 + 退款审批已知形态扩写 phase/20 分钟 SQL/inline 守卫/不自动重放无标记/无标记 approved 人工核对）、`docs/superpowers/plans/2026-10-05-post-payment-handoff.md`、`docs/superpowers/plans/deviation-ledger.md`（追加第十三批 S2 注记）。
- **步骤**：修改 YAML 文案保留全部既有字面量（`increase(payment_refund_total{result="cas_miss"}[10m])`、`> 0`、`cas_miss`、`refund_no`、`channel_refund_no`、`currency_ops`、`不自动重退`、`不自动回滚渠道事实`、`refund_rb`、`PaymentFundOpStalled`、`不显示 last_error`）；运行 `node scripts/verify-monitoring.mjs` 记录 checks（预期 340+新增谓词数，实测为准）并全绿；`grep -rn "46 条\|43 类"` 自证无漂移。
- 提交：`docs(payment): 扩写退款本地收口失败告警 runbook 与监控闸（S2）`。

---

## S3：设备解绑旧设备抢回 + 迟到事件收敛

### Task 7（S3a）：user-service 解绑标记 `risk:unbind` + 闸门

- **Files**：`packages/user-service/src/risk/device-bindings.service.ts`、`device-bindings.module.ts`、`src/risk/admin-risk.controller.ts`（注释）、`test/device-bindings.service.test.ts`、`test/risk-admin.test.ts`。
- **Interfaces**（spec §3.3.1）：
  - `RISK_UNBIND_KEY_PREFIX='risk:unbind:'`、`RISK_UNBIND_TTL_MS=7*24*60*60*1000`、`riskUnbindKey(userId)`。
  - 构造函数第三参 `@Inject(ConfigCacheService) private readonly configCache: ConfigCacheService`；`DeviceBindingsModule` `imports: [ConfigCacheModule]`。
  - `checkOrBind` 无行分支 `isUnbindBlocked`（get marker，异常 warn fail-open；===deviceId ⇒ 11005 既有文案）→ INSERT/重读/writeThrough → `clearUnbindMarker`（best-effort del，失败 warn）；热路径/无 deviceId 不读 marker。
  - `unbind` COMMIT 后（**Task 7 不写 `kickedAt`，避免 noUnusedLocals 红**）：开关开 ⇒ try `set(riskUnbindKey(userId), previousDeviceId, 'PX', RISK_UNBIND_TTL_MS)`（失败 warn）→ DEL `risk:binding`（既有 warn）→ publish（既有调用；Task 8 再捕获 `kickedAt` 并传 at）。
- **TDD 步骤**：
  1. 测试：
     - `device-bindings.service.test.ts`：**新增本地 `makeConfig(enabled = true)` helper（返回 `{ deviceBindingEnabled: vi.fn(() => enabled) }`）并更新全部 10 处 `new DeviceBindingsService(...)`（行 79/89/108/118/131/143/153/183/196/210）传第三参**；fakeRedis 新增 `get`（可编程 marker 返回值，默认 null）、`set` 捕获参数（按调用记录 `(key, value, ...opts)`，写透与 marker 区分断言）；既有 checkOrBind 用例绿（热路径断言 `redis.get` 未调用；无行首绑会读 marker 返回 null、成功后 del marker；写透 set 参数两参不变）；新增：标记===本机 ⇒ 11005 零 INSERT/写透/清标记；标记=异机 ⇒ 首绑成功 + set 写透 + del marker；marker 读异常 ⇒ 放行 + warn fail-open；清 marker 失败 warn；无行无 marker 既有；unbind 测试：断言 `set('risk:unbind:u1','dev-device-1234','PX',604800000)`、顺序 set<del<publish、开关关不 set（仍 del+publish）、set 失败 warn 仍 del+publish；404 零 set/del/publish；事务 SQL 失败零 post-commit 调用；TTL 常量断言。
     - `risk-admin.test.ts`：`makeConfig`（665-669）增 `deviceBindingEnabled: vi.fn(() => true)`；`RiskProbeModule` DeviceBindingsService 第三参传 `makeConfig()`；FakeRedis.set 既有签名（记录 `args:[value, ...args]`）断言 `redis.calls` 含 `op:'set', key:'risk:unbind:u-A', args:['dev-bound-0001','PX',604800000]`；DELETE 成功顺序 set<del<publish、404 零 set、publish 失败仍 200、审计失败回滚零 set/del/publish；既有断言保留/按新增 set 调用迁移（不弱化）。
     - `risk-admin.test.ts`：`RiskProbeModule` DeviceBindingsService 第三参 config fake（makeConfig 加 `deviceBindingEnabled: vi.fn(() => true)` 或传入独立对象）；DELETE 成功断言 `set risk:unbind:u-A dev-bound-0001 PX 604800000` 且顺序 set<del<publish；404 零 set；publish 失败仍 200；审计失败回滚后零 set/del/publish；FakeRedis `set` 方法已存在（`set` push calls），检查 args 约定（现有 FakeRedis.set 接收 args）。既有断言保留/按新增 set 调用迁移（不弱化）。
  2. 跑定向测试红；实现 D11（at 部分除外）；跑绿；lint；提交：`feat(user): 解绑后记录旧设备标记并拒绝旧设备首绑（S3）`。

### Task 8（S3b）：user-service 事件 `at` + 捕获时点

- **Files**：`packages/user-service/src/auth/session-revocation.ts`、`src/risk/reviews.service.ts`、`src/risk/device-bindings.service.ts`、`test/session-revocation.test.ts`、`test/device-bindings.service.test.ts`、`test/risk-admin.test.ts`。
- **Interfaces**（spec §3.3.2）：
  - `SessionRevocationEvent.at?: number`；`REVOCATION_AT_MIN_MS = 1_000_000_000_000`。
  - `publishSessionRevoked(redis, userId, reason, logger, version?, at?)`：`banned` 带 `at: typeof at === 'number' ? at : Date.now()`；其他 reason 不带 at（即使传了也忽略）。
  - `publishDeviceUnbindKicked(redis, userId, logger, at = Date.now())`：载荷 `{userId, reason:'device_unbind', at}`。
  - `reviews.service.ts`：`postCommitFlag === 'set-banned'` 前 `const kickedAt = Date.now();` 并 `publishSessionRevoked(..., 'banned', this.logger, undefined, kickedAt)`。
  - `device-bindings.service.ts`：unbind post-commit 捕获 `kickedAt` 并传给 `publishDeviceUnbindKicked(..., kickedAt)`（Task 7 的 `const kickedAt = Date.now()` 已是该点）。
- **TDD 步骤**：
  1. 测试（统一 `const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(FIXED_MS)` 并在 `finally nowSpy.mockRestore()`；`reviews.service` 的 `input.now` 是业务时钟，不用于事件 at——`D12` 要求发布前 `Date.now()`）：
     - `session-revocation.test.ts:39-44` banned 载荷 `{userId,reason:'banned',at:FIXED}`（无 version/jti/sid）；`110-114` device_unbind 载荷 `{userId:'u1',reason:'device_unbind',at:FIXED}`；password_changed/reset/logout 无 at（即使调用传 at 参数也不写）；失败 warn 既有。
     - `device-bindings.service.test.ts:171-174,201-204` unbind publish payload 含 at=FIXED（无 version/jti/sid），失败 warn 含 device_unbind。
     - `risk-admin.test.ts:1069-1070,1083-1085` ban publish payload `{userId:'u-A',reason:'banned',at:FIXED}`（现有 `toEqual` 迁移；保留无 version/jti/sid 校验）；call-order 日志 `1051-1071` 仍 tx:end 先于 redis:set/publish（at 捕获不产生 redis 调用）；`2035` 处 device_unbind publish payload 含 at；publish 失败 warn 保留；unban 不发布。
     - 既有 password/logout/session-revocation 断言绿。
  2. 红 → 实现 D12 发布端 → 绿 → lint → 提交：`feat(user): 会话撤销事件携带 time at 收敛迟到误踢（S3）`。

### Task 9（S3c）：api-gateway 解析/设备标记/iat 过滤

- **Files**：`packages/api-gateway/src/gateway/session-revocation.subscriber.ts`、`src/gateway/proxy.gateway.ts`、`test/session-revocation.subscriber.test.ts`、`test/proxy.gateway.test.ts`。
- **Interfaces**（spec §3.3.1/§3.3.2）：
  - subscriber：`SessionRevocationEvent.at?: number`；parser `at` 校验 `typeof number && Number.isSafeInteger && >= 1_000_000_000_000`；允许 `banned`/`device_unbind` 带 `at` 并透传；`password_changed`/`password_reset`/`logout` 带 `at` ⇒ null；`device_unbind` 仍拒 `version`/`jti`/`sid`；无 `at` 旧形态结果不变。
  - proxy：`RISK_UNBIND_KEY_PREFIX='risk:unbind:'`；`isBoundToOtherDevice` binding 优先/键缺读 unbind（`===deviceId` ⇒ true），错误日志按当前 key，fail-open；`UserSocketMeta.iat?: number`；`verifyClient` 读 `payload.iat`（typeof number && finite && >=0）并在存在时透传/写 meta（缺省不写键）；`kickUserForRevocation`：`eventAt` 合法（≥1e12 安全整）且 meta.iat 存在且 `meta.iat*1000 > eventAt` ⇒ 跳过（仅 banned/device_unbind）；缺省全踢；device_unbind 不按 version 过滤。
- **TDD 步骤**：
  1. `session-revocation.subscriber.test.ts`：新增解析正例（banned+at、device_unbind+at）；负例（at 0/负数/秒级 1.7e9/小数/字符串/超安全整；password_changed/password_reset/logout 带 at；device_unbind 带 version/jti/sid+at 等）；旧无 at 保持；dispatch 透传 at。
  2. `proxy.gateway.test.ts`：
     - 设备闸：默认 `redis.get` 单函数 mock 恒 null；键缺用例会调用两次（`risk:binding:user-1`、`risk:unbind:user-1`）；更新既有「键缺」断言保留 `toHaveBeenCalledWith('risk:binding:user-1')` 并增 unbind 调用断言；**按 key mock 才可区分两键**：`redis.get.mockImplementation(async (k: string) => k === 'risk:unbind:user-1' ? DEVICE_A : null)` 等；新增 marker===本机 ⇒ 11005、marker=异机/ null ⇒ 放行、binding 键存在时不读 unbind key（`get` 只调用一次）、unbind 读抛错 ⇒ fail-open + error 日志含 `risk:unbind:user-1`；既有键在≠本机 ⇒ 11005 保留。
     - 迟到事件：`accessPayload` 支持 `iat`；无 `iat` 时既有 `socketUsers` `toEqual({userId,jti,ver})` 保持（不写键）；测试用真实量级 `iat: 1_700_000_000`（旧）与 `1_700_000_100`（新）、`at: 1_700_000_050_000`；`kickUserForRevocation({userId,reason:'device_unbind', at})` ⇒ 踢旧 A（`1_700_000_000_000 ≤ at`）、跳过新 B（`1_700_000_100_000 > at`）；**补相等边界**：`at: 1_700_000_100_000` 时 `meta.iat*1000 === at` 仍踢（严格 `>`）；banned 同；无 at 全踢（既有用例）；meta 无 iat 仍踢；直调 `at: 0`/`at: 1_700_000_050`（秒级）⇒ 全踢（校验范围）；device_unbind 直调带 version 仍全踢；其他用户不受影响；payload 文案不变；既有 banned/logout/password 用例绿。
     - `verifyClient` iat 记录断言（meta 含 iat 当 payload 有；无 iat 键不写）。
  3. 红 → 实现 → 绿 → lint → 提交：`feat(gateway): 解析撤销事件时间并收敛设备解绑旧 token 握手（S3）`。

### Task 10（S3d）：S3 文档/台账同步

- **Files**：`docs/design.md`（§5.1 事件 `at`/iat 过滤/残余、设备标记与 7d 拒绝/残余；§7.1 网关解析/踢线/设备闸两键；§7.2 `DeviceBindingsService.unbind` 标记+发布与 `reviews.service` banned 捕获 at；§10.1 新增 `risk:unbind:{userId}` 键行与 `session:revoked` 载荷 `at?`）、`docs/ops/emergency-playbook.md`（设备解绑后连接/会话语义：7d 旧设备 11005、原设备影响/无清除手柄、开关关闭/滚动/失败残余、迟到事件过滤与同秒边界）、`docs/ops/first-deploy.md`（设备解绑段+实时踢线段注记）、`docs/superpowers/plans/deviation-ledger.md`（第十三批 S3 注记）、旧 spec 注记（`2026-12-31-account-security-design.md` §5 残余 1、`2026-12-31-session-sid-family-design.md` §5/D10、`2026-12-31-session-revocation-realtime-design.md` §5、`2027-01-01-batch12-...-design.md` §5 S3 与 plan）。
- 保留历史正文追加「【2027-01-02 第十三批注记】」；写明 C8/C10 裁决、残余（TTL 7d/无清除/开关关闭残留/DEL 失败/滚动窗口/标记写失败/过期后回抢/同秒边界/时钟 NTP/旧事件兼容/不重查封禁旗）；不改 §0/§1.x 台账计数。
- 提交：`docs: 同步第十三批设备解绑标记与迟到事件收敛注记（S3）`。

---

## 代码审查与全量验证

### Task 11：独立代码审查 + 修复 + 补测

- 范围：基线 `73ae7ec..HEAD`（全部实现/文档提交）；独立 reviewer（子代理）对照 spec/plan 逐条核对：
  - S1：currency 当前读/计数/锁序/边界；pending JSON/解析/冻结脚本/PTTL/legacy/脏值/fail-open/clear 原值/移除旧导出；auth 顺序/grant 快照/冷启 0/apply 前冻结失败/失败重试链；测试判别力（64+ 迁移、metric delta、snapshotBlind）。
  - S2：sendRefund 全分支/重试/观测/标记/不误置/不双付；reject 守卫与既有用例迁移；refundAtChannel 两异常出口/穷尽模板；三循环隔离；Fake DB 注入；既有 62 用例与 pinned SQL 不弱化；告警文案/verify-monitoring checks；文档/grep 46/43。
  - S3：unbind 标记（开关门控/顺序/TTL/失败口径）/checkOrBind 闸/网关两键优先与日志；publish at 捕获/parser 严格/iat meta 缺省不写/过滤边界；既有精确断言迁移保判别力；protocol/client 零改动；文档。
  - 无越界；无弱化；attribution；类型检查。
- 处置：Critical/Important 必修复+补测（新 commit `fix(review): 第十三批代码审查修正与补测`）；Minor 登记/顺手修；审查记录写入 spec §8/plan。

### Task 12：全量验证 + 收尾

- 执行（无 Docker/Redis 边界登记：opt-in 契约 skip、不跑真栈 conformance/promtool/浏览器）：
  - `npm -C packages/protocol test` / `npm -C packages/protocol run lint`
  - `npm -C packages/user-service test` / `npm -C packages/user-service run lint`
  - `npm -C packages/api-gateway test` / `npm -C packages/api-gateway run lint`
  - `npm -C apps/client test` / `npm -C apps/client run lint`
  - `npm -C packages/config-service test` / `npm -C packages/config-service run lint`
  - `npm -C packages/shared test` / `npm -C packages/shared run lint`
  - `npm -C packages/payment-service test` / `npm -C packages/payment-service run lint`
  - `npm -C packages/room-service test` / `npm -C packages/room-service run lint`
  - `npm -C packages/robot-service test` / `npm -C packages/robot-service run lint`
  - `npm -C packages/game-service test` / `npm -C packages/game-service run lint`
  - `npm -C packages/alert-relay test` / `npm -C packages/alert-relay run lint`
  - `npm -C packages/test-utils test` / `npm -C packages/test-utils run lint`
  - `npm -C packages/currency-service test` / `npm -C packages/currency-service run lint`
  - `npm -C tools/conformance test` / `npm -C tools/conformance run lint`
  - `node scripts/verify-admin-static.mjs`、`node scripts/admin-players-probe.mjs`、`node scripts/admin-config-tabs-probe.mjs`、`node scripts/verify-monitoring.mjs`（记录 checks）、`node scripts/verify-k8s-manifests.mjs`、`node scripts/ledger-counts.mjs`
- 记录各包测试文件/用例数/结果、lint 结果、verify-monitoring checks、grep 自证；工作区干净；更新本计划执行状态并 commit `docs(plan): 记录第十三批代码审查处置、执行状态与全量验证结果`。

---

## 计划审查记录

### 计划对抗审查（2027-01-02，独立 reviewer）

结论：**阻断 0 / 高 7（H1–H7）/ 低 14（L1–L14）**；全部发现已吸收修订：

| # | 级别 | Task | 发现 | 处置 |
|---|---|---|---|---|
| H1 | 高 | Task 7 | `kickedAt` 在 Task 7 定义未用 ⇒ noUnusedLocals lint 红 | Task 7 不定义；Task 8 连同 `publishDeviceUnbindKicked(..., kickedAt)` 一起加。 |
| H2 | 高 | Task 4 | `recordChannelSuccessLocalFail` 的 `tradeNo` 参数未用 ⇒ noUnusedParameters lint 红 | 去掉 `tradeNo` 参数（`no, phase, state, note`），同步 spec §3.2.2。 |
| H3 | 高 | Task 5 | recheck 注入 `times:1` 会被 `readStatusWithRetry` 重试成功 ⇒ 用例假红/不符 | 改 `times: Infinity` + fake timers 推进；断言抛错、无 `channel_fail`、渠道 1 次、unknown 标记写成功。 |
| H4 | 高 | Task 4/spec | “3 次 readStatus”与可读路径矛盾（首次成功只 1 次） | 主用例改为 3 CAS + 1 readStatus；另加 `times:2` 单测 3 次读取/退避/最终 rejected；同步 spec §4.2 #2。 |
| H5 | 高 | Task 5/spec | replayUnknown 隔离用例自相矛盾（converged 2 vs spec 1；middle match 未定义） | `injectSqlFailure` 接口含 `match?`（Task 4 定义）；用例改为两端成功（converged=2）/中间 definite failure 摘要写抛被 catch；同步 spec §4.2 #11 为 2。 |
| H6 | 高 | Task 2 | freeze 返回 0/抛错即“键残留”断言假红（未生效时 clear 命中删除） | 拆场景：返回 0 ⇒ apply/warn/成功/键删；已生效但响应丢失（定制 eval 先改 store 再抛）⇒ 键残留 frozen JSON/预留 TTL；未生效抛错 ⇒ 删。 |
| H7 | 高 | Task 4 | failures 匹配若在 push 前会漏计失败尝试 ⇒ “2 次调用”断言假红 | 明确 `core` 先 `queries.push` 再判 failures 抛出。 |
| L1 | 低 | Task 2 | 冷启 0/bind 失败不冻结用例在旧实现也可能绿 | 两条均断言 `peek(key).value` 为 JSON 且 `grant:null`（旧实现必红）。 |
| L2 | 低 | Task 2 | freeze 返回 0 是否 warn 不一致 | 定稿：返回 0 warn `freeze skipped (value changed or missing TTL)`；抛错 warn `freeze failed:`；同步 Interfaces/测试/spec。 |
| L3 | 低 | Task 4 | 守卫迁移 plainRow 实际仍 rejecting（apply 抛） | 迁移为 plainRow rejecting + last_error 写入 + apply 1 次；另加成功路径 rejected 对照。 |
| L4 | 低 | Task 7 | 未列 device-bindings.service.test 无 makeConfig / 10 处构造 / risk-admin makeConfig 缺键 | Task 7 步骤显式列 helper、10 处构造行号与 makeConfig 补 `deviceBindingEnabled`。 |
| L5 | 低 | Task 1 | 包含子串识别会撞既有 `BIND_SELECT_FOR_UPDATE_SQL` | 改 `sql === BIND_AGENT_SELECT_FOR_UPDATE_SQL` 精确识别。 |
| L6 | 低 | Task 9 | 默认单函数 `redis.get` 无法区分两键；缺 `iat*1000 === at` 边界 | 明确按 key `mockImplementation`；补相等边界仍踢用例。 |
| L7 | 低 | Task 8 | 迁移行号未列全；Date.now 与 input.now 时钟 | 列出 6 处断言行号；统一 `vi.spyOn(Date,'now')` + finally restore；说明不用 input.now。 |
| L8 | 低 | Task 2 | auth 迁移行号未枚举 | 列出 1698/1729/1757/1781/1806/1840/1885/1887/1969。 |
| L9 | 低 | Task 2/12 | 新 Lua 无 opt-in 契约测试 | 新增 `registration-pending.redis-contract.test.ts`（REDIS_CONTRACT_URL 缺失 skip），Task 12 记录 skip。 |
| L10 | 低 | Task 12 | 全量清单漏 game-service/alert-relay/test-utils | 补齐三包 test/lint。 |
| L11 | 低 | Task 4/5 | 新用例未统一 fake timers | 统一 `vi.useFakeTimers()` + finally `vi.useRealTimers()`。 |
| L12 | 低 | Task 6 | YAML plain scalar 新增 `: `/`#` 会破结构 | 只用全角冒号/`=`/反引号；保证逐字 `INTERVAL 20 MINUTE`；先改 needles 验证。 |
| L13 | 低 | Task 4/5/spec | 穷尽日志/refund_no 子串非既有断言 | 订正为“新增断言”；保留真正既有断言子串（`CAS 失手`/`channel_refund_no=`/`人工` 等）。 |

## 执行状态

- [x] Task 1（S1a）currency 当前读+计数
- [x] Task 2（S1b）pending JSON+apply 前冻结
- [x] Task 3（S1c）S1 文档
- [x] Task 4（S2a）sendRefund/观测/守卫
- [x] Task 5（S2b）refundAtChannel/三循环隔离
- [x] Task 6（S2c）告警/监控/文档
- [x] Task 7（S3a）unbind 标记/闸门
- [x] Task 8（S3b）user 事件 at
- [x] Task 9（S3c）gateway 解析/标记/iat
- [x] Task 10（S3d）S3 文档
- [x] Task 11 独立代码审查+修复
- [x] Task 12 全量验证+收尾

### 全量验证结果（最终实现 HEAD `1226f27` 后执行；工作区干净）

- 测试/lint（全部 EXIT 0，除登记的环境性 alert-relay 夹具差异）：
  - protocol：46 文件 / 564 passed；lint（tsc）通过
  - user-service：41 passed + 2 skipped 文件（43）/ 711 passed + 5 skipped；lint 通过
  - api-gateway：33 passed + 1 skipped 文件（34）/ 633 passed + 1 skipped；lint 通过
  - apps/client：191 passed + 2 skipped 文件（193）/ 2664 passed + 2 skipped；`vue-tsc --noEmit` 通过
  - config-service：28 passed + 1 skipped 文件（29）/ 567 passed + 3 skipped；lint 通过
  - shared：74 文件 / 886 passed + 1 文件 / 1 passed（hz-performance）= 887 passed；lint 通过
  - payment-service：19 文件 / 494 passed；lint 通过
  - room-service：75 文件 / 1277 passed；lint 通过
  - robot-service：19 文件 / 160 passed；lint 通过
  - currency-service：56 passed + 1 skipped 文件（57）/ 660 passed + 3 skipped；lint 通过
  - tools/conformance：8 文件 / 85 passed；lint（tsc）通过
  - game-service：50 文件 / 386 passed；lint 通过
  - test-utils：2 文件 / 11 passed；lint 通过
  - alert-relay：8 passed + 1 failed 文件（9）/ 112 passed + 12 failed；lint 通过。**环境性已知失败**：`test/am-renderer.test.ts` golden 比对为 CRLF（fixture，Windows checkout）vs LF（renderer）差异（`expected '...\r\n...'`）；本批未改 `packages/alert-relay`（`git diff 73ae7ec..HEAD -- packages/alert-relay` 为空），属本机行尾环境问题，非本批回归（登记）。
- 静态闸/探针（全部通过）：`node scripts/verify-monitoring.mjs` = **345 checks passed**（基线 340，+5 新 predicate）；`node scripts/verify-admin-static.mjs` = 1231 checks passed；`node scripts/admin-players-probe.mjs` = all checks passed（零未处理 rejection）；`node scripts/admin-config-tabs-probe.mjs` = all checks passed；`node scripts/verify-k8s-manifests.mjs` = 99 文档通过；`node scripts/ledger-counts.mjs` = §0 与 §1.x 逐区一致（184 条 / 183 关闭 / 1 部分关闭）。
- 规则计数残留 grep 自证：`scripts/` 与 `tools/conformance/src/slices` 仅余第十一批历史注释命中 `45 条/42 类`（`verify-monitoring.mjs:108`、`slice-16-monitoring.ts:121`）；规则计数固化点均为 46 条 = 43 类；`ftl-alerts.yml` 经 verify-monitoring/js-yaml 校验合法 46 规则。
- 环境边界（本机无 Docker/Redis/真栈）：`REDIS_CONTRACT_URL` opt-in 契约 skip（user-service 新增 `registration-pending.redis-contract.test.ts` 与既有契约一并 skip；api-gateway/config/currency 契约 skip）；未跑真栈 conformance（slice-16/18/24 promtool 规则计数与 slice-32 并发由权威轮）、未跑 promtool/真浏览器/真库 `LIKE`/时间边界验证；均已在 spec §5/§6 登记。静态探测/Gate 全通过。工作区干净。

> **【2027-01-02 第十四批注记 · pending 侧车键 + 孤儿只读对账】**第十四批将 pending 主键回归纯 UUID 并把 grant 快照迁到侧车 `register:pending:grant:{hash}`（2-key Lua；兼容 legacy JSON；旧 pod 兼容主窗口关闭，旧 pod 不读侧车/只删主键残留残余登记）；孤儿绑定/钱包新增管理面只读 `GET /api/admin/wallet/reconcile/orphans[.csv]`（15 分钟在途时窗、`owner_type='user'`、limit≤200、只读不清理/不改资金）。详见 `2027-01-02-batch14-refund-reconcile-unbind-marker-orphan-pending-design.md`。

**【2027-01-03 第十五批注记】**（1）退款：`unknown:` 行驳回须显式确认（`confirmUnknownRisk:true` + 非空 `note`，否则 409/15009 或 400，行保持原态；确认后 confirmed claim 仍排除 cas_miss + inline rb；rb 失败覆盖 unknown 标记并进循环⑦）；`refreshRefundGauges` 调用点安全包容错（已提交结果/扫描后续循环不受影响，下轮纠正；告警可能假阴性）；`payment_refund_unreconciled` 增 `rejected_cas_miss`/`rejected_unknown`/`approved_unknown_stale`（规则仍 47 条 = 44 类）；不新增人工终态手柄/不自动重退/不自动回滚渠道事实/不自动改本地态。（2）设备解绑标记：单段 Lua 原子读（`READ_UNBIND_MARKER_LUA`；空串/失败语义保持）；清除审计 detail 增 `outcome`（attempted/cleared/del_failed；INSERT→DEL→UPDATE by insertId；失败 warn 保留 attempted；响应仍 200 `{ok:true}`）。（3）孤儿只读对账端点 `GET /api/admin/wallet/reconcile/orphans[.csv]` 权限收窄 `super_admin|operator|finance`（policy P-w1；viewer 403；UI 门面；旧网关滚动窗口残余登记）；面板/导出维持只读，CSV 同 query limit=50 非全量。（4）pending：`freezePendingGrant` 异常有限重试（[100,300]ms≤3 次/不阻断/失败 warn）；legacy JSON 主键经 `NORMALIZE_LEGACY_PENDING_LUA` 归一回纯 UUID（先侧车后主键、保留 TTL、grant:null 保留既有侧车、0/异常重读当前值、旧 pod 兼容矩阵）；旧 pod 滚动按实际 maxUnavailable:0/maxSurge:1 重叠窗口文档化。详见 `2027-01-03-batch15-refund-unknown-reconcile-unbind-audit-orphan-pending-design.md`。
