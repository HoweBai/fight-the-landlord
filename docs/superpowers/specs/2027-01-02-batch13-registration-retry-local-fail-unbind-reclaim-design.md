# 第十三批（非增长）：注册邀请码重试幂等残余 / 退款渠道成功后本地收口失败对账化 / 设备解绑旧设备抢回与迟到事件收敛设计（2027-01-02）

> 批次：第十三批（非增长），三片独立收口：
> S1 注册邀请码/重试幂等残余（currency-service + user-service）；
> S2 支付退款「渠道成功后本地收口失败」对账化 + 异常出口/循环单行隔离（payment-service + 监控/文档）；
> S3 设备解绑旧设备「静默首绑抢回」+ 迟到撤销事件误踢收敛（user-service + api-gateway + docs）。
> 基线 `dev` = `73ae7ec`（第十二批已完成；工作区干净；领先 `origin/dev`，未推送/未部署）。
> 流程：`docs/dev-process.md`（需求 → spec → 设计对抗审查 → 修订 → plan → 计划对抗审查 → TDD → 代码审查 → 全量验证 → 交付报告）。
> **用户 2027-01-02 裁决（两批，全部选推荐项）**：
> - S1：C1 允许 currency 锁码行 `used` 分支当前读复查并补齐 `INSERT IGNORE` 落败分支 `already_bound` 计数；C2 pending 改 JSON `{userId, grant}`，`grant` 仅在首次即将调用 `apply` 前冻结（KEEPTTL/剩余 TTL 保留，不固化冷启 0），兼容旧纯 UUID；接受滚动升级窗口（旧 pod 视 JSON 脏值覆盖新 UUID/重置 TTL）并登记；C3 孤儿绑定/钱包维持登记接受 + 写入只读排查 SQL/手顺（不改代码/管理面/指标/告警/自动清理）。
> - S2：C4 本地 CAS 写/`readStatus`/摘要写各最多 3 次尝试、退避 `[100,300]ms`（最坏叠加约 +1.2s，不新增配置键/不延长渠道退避表）；C5 复用 `cas_miss` 值 + 扩写 `PaymentRefundCasMiss` 告警/runbook（不新增指标值/告警/规则计数，保持 46 条=43 类；管理面不暴露 `last_error` 维持 U10）；C6 持久化标记+重试+人工 runbook（SQL 阈值 20 分钟，避开最长 ~12.6min 在途审批），不自动重放无标记 `approved`；C7 三循环 per-row try/catch + error 日志继续其余行，不新增指标/告警。
> - S3：C8 新增 `risk:unbind:{userId}`（值=previousDeviceId，TTL 7d；仅设备绑定开关开时写；提交后 SET→DEL `risk:binding`→publish；REST `checkOrBind` 与网关 WS 握手同口径；新设备首绑成功清标记；旧设备无 deviceId/Redis 故障 fail-open；无 admin 清除手柄；维持 U4 不 revokeAll）；C10 内部事件 `banned`/`device_unbind` 增可选 `at`（epoch ms，发布前捕获、解析校验合理毫秒范围）+ 网关 meta 记 JWT `iat`、跳过 `iat*1000 > at` 的新会话；缺 at/iat 回退全踢；不改 protocol/client/三值；`password/logout` 出现 `at` 拒绝。
> 默认**不做**：新配置键、协议字段/错误码、DB 迁移、新 RPC、新 Redis 键/pub-sub 频道、成长类功能、admin/客户端/conformance 被测实现改动（除上述已裁决项：`risk:unbind:*` 新 Redis 键、pending JSON 值形态、内部事件可选 `at`、`cas_miss` 语义扩写）。不改资金算法/渠道协议/钱包/退款状态机迁移；不自动重退、不自动回滚外部渠道事实、不自动改本地终态（除既有正常路径与 C6 人工 runbook）；不扩大循环⑧候选；不改既有 ban/unban/logout/改密重置踢线语义与 `system.error.payload.reason` 三值（除 C10 对 `banned`/`device_unbind` 的时间过滤）；不改 `throttle/unthrottle/dismiss/unban`；不弱化既有断言。

## 0. 背景与现状核对（以仓库实际代码为准）

### S1 注册邀请码/重试幂等残余

1. **currency 并发快照竞态**（`packages/currency-service/src/agent/agent-bindings.service.ts#bindFromSignup` `:91-186`）：
   - 顺序：开关/快照 → `invite.resolve` → 幂等预检 `BIND_SELECT_BY_OWNER_SQL`（RR 快照读）→ `AGENT_STATUS_LOCK_SQL`（`FOR UPDATE`）→ `CODE_STATUS_LOCK_SQL`（`FOR UPDATE`）→ `status==='used'` ⇒ 11006 `邀请码已被使用`（`:146-148`）→ claim → `INSERT IGNORE`（落败分支已有当前读复查 `:166-175`，但**未计 `already_bound`**）→ history → `bound` 计数。
   - RR 快照预检在首发 bind 提交中看不到绑定；锁代理/码行等到提交后读到 used ⇒ 同 ownerId 并发重试瞬时 11006 已被使用（无资金影响/无双绑）。锁序契约：agent → code → binding（`:129`）；`rebind` 先锁 agent 后 binding，`unbind` 仅 binding，无反向环。
2. **pending 值仅 userId**（`packages/user-service/src/auth/registration-pending.ts`、`auth.service.ts#registerLocked` `:176-216`）：
   - 键 `register:pending:{sha256(phone.trim())}` 值纯 UUID（TTL 600s 自首次写入、GET 不续期）；重试同 userId/同 `actionId=signup:<userId>`，但 grant 每次读当前 `configCache.signupGrant()`（`:201`）。
   - 首次 bind+apply 已落账但响应丢失，TTL 内改 `signupGrant`（100→200）⇒ 同 actionId 异 delta ⇒ currency 14002（`apply.service.ts:607-610`）⇒ 注册 10007；TTL 过期后新 userId ⇒ 码 used ⇒ 11006 已被使用。冷启快照 null 时 `signupGrant()` 返回 0（`config-cache.service.ts:320-328`），`registerEnabled()` 允许注册。
3. **孤儿绑定/孤儿钱包**：无 `users` 行的 `agent_bindings.owner_id` / `currency_accounts`（currency 与 user **同库** `fight_the_landlord`，见 `currency-service/src/database.config.ts:30-36`；`currency_accounts` 含 `owner_type='robot'` 账户需过滤）。管理员既有 `unbind` 删绑定（不改码）；U8 登记接受。
4. **既定边界（不得回归）**：TTL 内改码异代理 11006 邀请码无效（不消费新码）；TTL 自首次写入起算复用不续期；脏值覆盖非 CAS；Redis 异常 fail-open；11006 三档/11004/10007/10006 语义；`agent_invite_consumed_total` 既有 result 值。

### S2 退款「渠道成功后本地收口失败」残余（`packages/payment-service/src/refund/refund.service.ts`）

第十二批已有：CAS affected=0 且现状非 refunded ⇒ 先 `payment_refund_total{result="cas_miss"}.inc()` + error 日志，再 try/catch 写 `cas_miss:` 摘要（`REFUND_ROLLBACK_LAST_ERROR_SQL` 守卫不覆盖 `cas_miss:%`）；`SELECT_REJECTING_SQL` 排除 `cas_miss:%`；告警 `PaymentRefundCasMiss`（46 条=43 类）。本批残余窗口：

1. **`sendRefund` CAS 写抛错**（`:450-479`）：`channel.refund` 成功后 `REFUND_TO_REFUNDED_SQL` 抛错直接冒泡：行仍 `approved`、`approved` 已计；无 `last_error`/`cas_miss`/日志/渠道单号落库；循环⑧只扫 `approved + last_error LIKE 'unknown:%'` ⇒ 不自动重试；再 approve 15009；管理员驳回 ⇒ inline `applyRollback` 自动 `refund_rb` 回币而渠道已退 = 双付。
2. **`sendRefund` CAS affected=0 后 `readStatus` 抛错**（`:461`）：`readStatus` 先于 `cas_miss` 计数/日志/标记 ⇒ 全丢且异常冒泡。
3. **`refundAtChannel` 退避穷尽写 `REFUND_CHANNEL_LAST_ERROR_SQL` 抛错**（`:566-572`）：`channel_fail` 计数/error 日志/`unknown:` 标记都在写后 ⇒ 全丢；行留 approved 无标记；随后 `readStatus` 也可能抛。
4. **`refundAtChannel` 退避间隙复核 `readStatus` 抛错**（`:547`）：此前渠道结果可能 unknown，异常直接冒泡 ⇒ approved 无标记、无 `channel_fail`/日志。
5. **`channel.refund` 可抛错**：`AlipayClient.execute` 的 `buildSigned` 在 try 外（`channel/alipay/client.ts:420-428,445-459`），签名材质异常从 `refund` 抛出；`sendRefund`/`refundAtChannel` 未捕获 ⇒ 同上无标记 approved。
6. **循环无单行隔离**：`replayUnknown`（`:396-430`）、`resolveHolding`（`:300-328`）、`rollbackRecovery`（`:339-347` → `applyRollback` `:352-372`）单行异常中断整轮。
7. **`review('reject')` inline 回滚无 `cas_miss` 守卫**（`:517-526`）：claim `pending|approved→rejecting` 后无条件 `applyRollback`；若 `approved` 行带 `cas_miss:`（新窗口或 `cas_write`+readStatus=approved 落库后），驳回会 rb 回币而渠道已退 = 确定双付。`SELECT_REJECTING_SQL` 只护循环⑦。
8. **`cross-check` 既有语义保持**：`unknown:` 72h 严格边界、退避表 `[1s,5s,30s,2m,10m]`、`REFUND_TO_REFUNDED_SQL`、`REFUND_CHANNEL_LAST_ERROR_SQL`、`REFUND_ROLLBACK_LAST_ERROR_SQL`、`SELECT_REJECTING_SQL`、`classifyChannelFailure`、支付指标 10 条 / 告警 6 条 / 46 条=43 类、管理面不显示 `last_error`（U10）。
9. **固化点（C5-A 需同步扩写，不新增规则计数）**：`ftl-alerts.yml`（`PaymentRefundCasMiss` summary/runbook；保留既有 `verify-monitoring` needles：`increase(payment_refund_total{result="cas_miss"}[10m])`、`> 0`、`cas_miss`、`refund_no`、`channel_refund_no`、`currency_ops`、`不自动重退`、`不自动回滚渠道事实`、`refund_rb`、`PaymentFundOpStalled`、`不显示 last_error`）、`scripts/verify-monitoring.mjs`（`ALERT_PREDICATES`/结构断言；基线 340 checks）、`docs/superpowers/specs/2026-10-05-payment-spec.md` §2.6、`2026-10-05-payment-design.md`、`docs/design.md` §7.7、`docs/ops/first-deploy.md`（告警清单 + 退款审批已知形态）、`2026-10-05-post-payment-handoff.md`、`deviation-ledger.md`、`payment.metrics.ts` help/注释。

### S3 设备解绑旧设备抢回 / 迟到事件误踢

1. **旧设备静默首绑抢回**（`device-bindings.service.ts#unbind` `:122-150`、`checkOrBind` `:75-98`）：解绑事务锁读→DELETE→审计；COMMIT 后 DEL `risk:binding:{userId}` + publish `device_unbind`。`checkOrBind`：无 deviceId 放行不绑；无绑定行 ⇒ 静默首绑 INSERT IGNORE+重读+写透；不一致 11005。解绑后旧设备（有效 refresh/密码）⇒ 静默首绑回旧设备，新设备 11005。
2. **网关 WS 握手**（`proxy.gateway.ts#isBoundToOtherDevice` `:726-737`、`verifyClient` `:823-829`）：读 `risk:binding:{userId}`；键缺/无或不合形 deviceId/Redis 故障 fail-open；键在≠本机 ⇒ reject 11005。旧设备持未吊销 access 在解绑后新开 WS 被放行。
3. **迟到/重投事件误踢**：`device_unbind`/`banned` 事件无 version/jti/sid/时间；`kickUserForRevocation`（`:867-947`）对 `device_unbind` 按非 banned/logout 分支、对 `banned` 按全踢分支均踢该 userId 本实例全部本地连接；延迟/重投到新会话建立后会误踢（重登即可）。`UserSocketMeta`（`:98-104`）仅 `{userId,jti,ver,sid?}`；JWT `iat` 实际存在（`TokenService.sign` `token.service.ts:265-285` 默认加 `iat`）。
4. **既有约束**：U4 只踢 WS 不吊销令牌/不递增版本；U5 复用 `revoked` 文案；错误码优先 11005/既有文案；不新增配置键/协议字段/错误码/DB 迁移/pub-sub 频道（新 Redis 键 `risk:unbind:*` 已由 C8 批准）；其他风控动作维持。
5. **既有测试精确断言影响（审查核实）**：`session-revocation.test.ts:43,114`、`device-bindings.service.test.ts:171-174,201-204`、`risk-admin.test.ts:1070,1083,2035` 精确 payload（新增 `at` 需 fake timers/Date.now 固定或解析断言保留无 version/jti/sid 校验）；`proxy.gateway.test.ts:1566,1582,1884,1902` `socketUsers` `toEqual` 精确断言（`iat` 缺省不写键）；`device-bindings.service.test.ts:61-73` fakeRedis 需补 `get`/`set` 标记断言；`device-bindings.module.ts` 注入 `ConfigCacheService`（`ConfigCacheModule` 已在 AuthModule import，需在本模块 imports）。

---

## 1. 目标与范围

### 1.1 做

| 片 | 内容 |
|---|---|
| S1 currency | 复用/新增 `BIND_AGENT_SELECT_FOR_UPDATE_SQL = 'SELECT `agent_id` FROM `agent_bindings` WHERE `owner_id` = ? FOR UPDATE'`（`INSERT IGNORE` 落败分支改用它，保持全文一致）；锁码行 `used` 分支当前读：同代理 ⇒ 计 `already_bound` 返回 `{status:'already_bound'}`（不 claim/history/不消费）；异代理 ⇒ 计 `invalid` 抛 11006 `邀请码无效`；无绑定 ⇒ 计 `used` 抛 11006 `邀请码已被使用`；`INSERT IGNORE` 落败分支同代理补计 `already_bound` 再返回。其余顺序/文案/计数不变。 |
| S1 pending | `registration-pending.ts`：值 JSON `{"userId":"<uuid>","grant":null|number}`（`encodePendingValue`/`parsePendingValue`）；`acquirePendingRegistration(redis, phone, logger): Promise<{userId, grant: number|null, storedValue}>`（新写 `grant:null`；兼容旧纯 UUID 字符串 `grant:null`；非法脏值覆盖新 JSON+warn；fail-open 返回同 fresh UUID 的 storedValue；TTL 不自增）；`freezePendingGrant(redis, phone, expectedValue, grant, logger): Promise<{frozen: boolean; storedValue: string}>`（单段 Lua `FREEZE_PENDING_GRANT_LUA`：当前值===expected 且 pttl>0 时 `SET newValue PX pttl`，保留剩余 TTL；失败/异常 warn 不阻断）；`clearPendingUserId(redis, phone, expectedValue, logger)` 按存储原值比较删除；移除 `acquirePendingUserId`（迁移调用/测试）。 |
| S1 auth | `registerLocked`：`findByPhone`/必填空码拒绝之后 `acquirePendingRegistration`；bind 成功（或无码）后 `const grant = pending.grant ?? this.configCache.signupGrant()`（保持「bind 成功后才读 signupGrant」既有顺序；已冻结则不再依赖当前配置）；`grant > 0 && pending.grant === null` ⇒ 调 `freezePendingGrant`（冻结当前 grant，更新 `expectedValue` 以便清理），再 `apply`（`actionId=signup:<userId>`、`delta=grant`）；create 成功后 `clearPendingUserId(..., expectedValue)`；其余流程/错误映射/指标不变；头注/注释更新。 |
| S1 docs | 2026-11-03 spec（§1/§6/审查记录注记）、batch12 spec §5/plan 注记、`docs/design.md` §7.2/§10.1（`register:pending` 值 JSON + 新脚本说明；`signupGrant` 时机措辞更新）、`docs/ops/first-deploy.md`（孤儿只读排查 SQL + 手顺；滚动升级/冷启语义）、deviation-ledger；保留历史。 |
| S2 refund | `refund.service.ts`：`REFUND_LOCAL_WRITE_RETRY_BACKOFF_MS=[100,300]` + `retryLocalWrite`；`sendRefund` 全窗口（channel 抛错捕获为 failure；CAS 写 3 次重试；写抛错后尝试 `readStatusWithRetry`：refunded ⇒ 幂等成功不计，其他/读失败 ⇒ 观测+标记（`cas_miss:` 含 phase/state）并按设计返回实际态或原错上抛；affected=0 + readStatus 抛错也先观测/标记再上抛；affected=0 非 refunded 既有分支接入统一 `recordChannelSuccessLocalFail`）；`readStatusWithRetry`；`refundAtChannel`：退避间隙复核读失败观测+写标记后上抛、渠道抛错转 failure、退避穷尽先 `channel_fail` 计数+error 日志（固定模板）再 retry 写 `REFUND_CHANNEL_LAST_ERROR_SQL`（失败 warn）；`review('reject')`：`SELECT_REFUND_TARGET_SQL` 投影 `last_error`，claim 后若 `last_error LIKE 'cas_miss:%'` ⇒ 跳过 `applyRollback`、error/warn 日志、返回 rejecting（正常行照旧，读目标失败天然不 rb；残留登记）；`replayUnknown`/`resolveHolding`/`rollbackRecovery` per-row try/catch + error 日志（`refund_no`/`phase`/摘要）+ 继续 + 轮末仍刷 gauge；类头/指标 help/SQL 注释更新（两条既有 SQL 守卫不变）。 |
| S2 monitoring | `ftl-alerts.yml` 仅扩写 `PaymentRefundCasMiss` summary/runbook（保留全部既有关键词；新增 phase=cas_write/read_status、20 分钟人工 SQL、inline 驳回守卫说明、`不自动重放无标记 approved` 等）；`verify-monitoring.mjs` 补谓词并可增检查；不改规则条数/头注（46 条=43 类）。同步支付 spec/design、`docs/design.md` §7.7、first-deploy（告警清单 + 退款审批已知形态 + SQL/20 分钟 + 不自动重试说明）、handoff、台账。 |
| S2 tests | `refund-state.test.ts` 新故障注入/新用例/既有 62 用例迁移保判别力（见 §4.2）；`verify-monitoring.mjs` 记录 checks；conformance test/lint（无 Docker 真栈登记）。 |
| S3 unbind | `device-bindings.service.ts`：`RISK_UNBIND_KEY_PREFIX='risk:unbind:'`、`RISK_UNBIND_TTL_MS=7*24*60*60*1000`、`riskUnbindKey`；注入 `ConfigCacheService`（`DeviceBindingsModule` import `ConfigCacheModule`）；`unbind` COMMIT 后：开关开时 best-effort `SET riskUnbindKey previousDeviceId PX TTL`（失败 warn）→ 既有 DEL `risk:binding`（失败 warn）→ publish（失败 warn）；`checkOrBind` 无绑定行分支先读标记（异常 warn fail-open）：标记===deviceId ⇒ 11005 既有文案；否则首绑 INSERT → 重读确认 → writeThrough → 成功首绑 best-effort DEL 标记（失败 warn）；无 deviceId/已绑热路径不读标记。 |
| S3 gateway | `proxy.gateway.ts`：`RISK_UNBIND_KEY_PREFIX='risk:unbind:'`；`isBoundToOtherDevice`：先读 `risk:binding`，非 null ⇒ 既判 `bound!==deviceId`；null ⇒ 读 `risk:unbind`，`blocked===deviceId` ⇒ true（拒 11005）；错误日志按实际失败 key 打印；fail-open。 |
| S3 late event | `session-revocation.ts`：`SessionRevocationEvent.at?: number`；`publishSessionRevoked(..., version?, at?)`：`banned` 带 `at = at ?? Date.now()`（其他 reason 不带）；`publishDeviceUnbindKicked(..., at = Date.now())` 带 `at`；`reviews.service.ts` ban 提交后序列前捕获 `kickedAt=Date.now()` 并传；`device-bindings.service.ts` unbind 在 post-commit Redis 操作前捕获 `kickedAt` 并传。api-gateway subscriber：parser 允许 `banned`/`device_unbind` 可选 `at`（校验 `Number.isSafeInteger(at) && at >= 1_000_000_000_000`；其他 reason 出现 at ⇒ null；device_unbind 仍拒 version/jti/sid），返回透传；gateway `UserSocketMeta.iat?`、`verifyClient` 读合法 `iat`（有限非负数，缺省不写键）、`indexUserSocket` 复制；`kickUserForRevocation`：`banned`/`device_unbind` 当事件 `at` 合法（≥1e12 ms）且 meta.iat 存在且 `meta.iat*1000 > event.at` 时跳过；缺省仍全踢；`device_unbind` 直调带 version 仍不按版本过滤；payload/三值/protocol/client 零改动。 |
| S3 tests/docs | 见 §4.3；文档 design.md §5.1/§7.1/§7.2/§10.1、emergency-playbook、first-deploy、台账、旧 session/account/risk spec 与 batch12 spec/plan 注记；保留历史。 |

### 1.2 不做

- 不新增配置键、协议错误码/字段、DB 迁移、新 RPC、pub/sub 频道、成长类功能；除已裁决项（`risk:unbind:{userId}` 键、pending JSON 值/freeze 脚本、内部事件可选 `at`、`cas_miss` 语义扩写）。
- 不改资金算法/渠道协议/退款状态机/钱包；不自动重退（含无标记 approved 自动重放——C6 裁决不做）、不自动回滚外部渠道事实、不自动改本地 `rejected/rejecting/approved` 行；不改 `unknown:` 72h、退避表、既有计数口径、管理面读口；不改正常 rejecting 行自动回滚。
- 不改 `already_bound` 语义/11006 三档文案/11004/10007/10006；不改 phone lock/TTL/Redis fail-open 语义（C2 仅值形态+apply 前冻结）；不改 `agent_invite_consumed_total` result 值集合（C1 并发路径计入 `already_bound`）。
- 不改既有 ban/unban/logout/改密重置踢线语义与 `system.error.payload.reason` 三值（C10 仅内部事件 `at` + 网关匹配过滤）；不改 `banned` 撤销会话语义；不改 `throttle/unthrottle/dismiss/unban`；不新增客户端文案。
- 不改 admin/客户端/conformance 被测实现（S2 仅扩写现有告警文案/谓词；S3 protocol/client 零改动）。
- 不推送、不部署、不打 tag、不合并 `master`。

---

## 2. 方案对比与决策表

### 2.1 方案对比（摘要）

- **S1 并发竞态**：① 锁码行 used 分支当前读（采用，C1）；② 预检改 `FOR UPDATE` 提前锁 binding（改锁序/热点，否）；③ used 分支统一返 invalid（破坏 11006 三档，否）；④ 仅登记（否）。冻结代理在 agent 锁检查先于码锁仍返 invalid（C1 不覆盖，登记）；并发 active 新码仍可能被消费（既有，登记）。
- **S1 grant 一致性**：① JSON `{userId,grant}` + apply 前冻结 + legacy 兼容（采用，C2）；② 纯 UUID + signup `apply` 14002 放行（备选；掩盖冲突）；③ 独立 grant 侧键（备选；旧 pod 兼容但第 2 个新键）；④ 仅登记（否）。冷启 grant=0 不冻结（未 apply，后续配置就绪可拿赠币）；apply 前失败不冻结；滚动升级旧 pod 覆盖 JSON/重置 TTL（窗口登记）；legacy UUID 无快照/滚动窗口仍可能 14002（登记）。
- **S1 孤儿**：① 登记接受 + 同库只读排查 SQL（采用，C3）；② 只读对账清单/管理面（另立片）；③ 指标/告警/扫描清理/自动回滚（否）；④ 仅登记不写 SQL（否）。
- **S2 重试**：① 3 次尝试/步 + `[100,300]ms`（采用，C4；最坏叠加约 +1.2s）；② 2 次/步（备选）；③ 仅摘要写（备选）；④ 不重试（否）。
- **S2 观测**：① 复用 `cas_miss` + 扩写现有告警（采用，C5；46/43 不变；管理面不改）；② 新增 `local_fail` + 新告警（47/44 全量同步，备选）；③ 仅日志（否）；④ 管面暴露 last_error（推翻 U10，否）。
- **S2 恢复**：① 标记+重试+人工 runbook（采用，C6；20 分钟阈值，不自动重放无标记 approved）；② 有界自动恢复无标记（触及不得自动重退/驳回并发双付，否）；③ 只自动恢复有成功标记（备选，未批）；④ 仅人工 SQL（否）。
- **S2 单行隔离**：① per-row try/catch + error 日志（采用，C7）；② 新指标/告警（否）。
- **S3 解绑**：① 新 Redis 键 `risk:unbind:*` TTL 7d + 开关门控 + 提交后 SET→DEL→publish + REST/WS 同口径（采用，C8）；② TTL 24h（短于 refresh 7d，备选）；③ + revokeAll（否，维持 U4）；④ DB 审计查询 REST-only（网关无 DB，WS 残留，备选）。`risk_actions` DB 方案优点：审计与删行同事务、无新键/写失败面；缺点：网关无 DB 连接、WS 残留、查询需按 `(user_id, action)` 过滤（索引 `idx_user_created(user_id,id)`/`idx_created`）。
- **S3 迟到事件**：① 内部 `at` + 网关 `iat` 过滤（采用，C10）；② 仅 device_unbind（备选）；③ 叠加 banned 重查封禁旗（备选；多一次 Redis 读/故障分支）；④ 仅文档（否）。

### 2.2 决策表（D1–D12）

| # | 片 | 决策 | 理由/边界 |
|---|---|---|---|
| **D1** | S1 | （C1）`BIND_AGENT_SELECT_FOR_UPDATE_SQL` 复用于 INSERT IGNORE 落败分支；`used` 分支当前读：同代理 `already_bound`（计 `already_bound`，不 claim/history）；异代理 `invite invalid`（计 `invalid`）；无绑定 `used`（计 `used`）；落败分支同代理补计 `already_bound`。 | 锁序 agent→code→binding 不变；冻结代理/并发 active 码边界登记。 |
| **D2** | S1 | （C2）pending 值 JSON `{"userId","grant":null\|number}`；`acquirePendingRegistration` 取/建/复用（legacy UUID 兼容 `grant:null`；脏值/非法 JSON/非法 grant 覆盖自愈；fail-open 同 fresh UUID）；`FREEZE_PENDING_GRANT_LUA` 在首次即将 apply 前冻结 `grant`（当前值匹配且 pttl>0 时 `SET PX pttl` 保 TTL；失败/异常 warn 不阻断）；`grant>0` 才冻结/apply；`grant=0` 不冻结；`clearPendingUserId(expectedValue)` 按当前期望值条件删；移除 `acquirePendingUserId`；TTL 仍 10min 自首次写入、GET 不续期；脏值覆盖/旧 pod 覆盖会重置 TTL（登记）。 | 关闭新路径 14002；冷启 0 不固化；滚动升级窗口（2 副本旧 pod 视 JSON 脏值覆盖新 UUID/重置 TTL → 重试可能 11006）文档登记；legacy 无快照仍可能 14002；不改 actionId/双发语义。 |
| **D3** | S1 | （C3）孤儿绑定/钱包维持登记接受；first-deploy/台账补同库只读 SQL（`agent_bindings b LEFT JOIN users u ON u.id=b.owner_id WHERE u.id IS NULL`；`currency_accounts a LEFT JOIN users u ON u.id=a.owner_id WHERE a.owner_type='user' AND u.id IS NULL`）与既有管理员 `unbind` + rotate/补发手顺；不改代码/管理面/指标/告警/自动清理。 | 零新面；不自动回滚资金。 |
| **D4** | S2 | （C4）`REFUND_LOCAL_WRITE_RETRY_BACKOFF_MS=[100,300]`（总 3 次/步）作用于：`sendRefund` CAS 写、sendRefund 的 readStatus、`recordChannelSuccessLocalFail` 摘要写、`refundAtChannel` 退避间隙 readStatus 与穷尽摘要写、`replayUnknown` 摘要写；不新增配置键/不延长渠道退避表；总最坏额外约 +1.2s 登记。 | fake timers 可测；重试任意抛错。 |
| **D5** | S2 | （C5-A）渠道成功后本地收口失败（CAS 写抛错、readStatus 抛错、CAS affected=0 非 refunded）统一 `recordChannelSuccessLocalFail`：先 `payment_refund_total{result="cas_miss"}.inc()` + error 日志（含 `refund_no`、`channel_refund_no=`、`phase=cas_write\|read_status\|cas_miss`、`state=`、`CAS 失手` 子串），再 retry 写 `REFUND_ROLLBACK_LAST_ERROR_SQL`（`cas_miss:` note 含 phase/state/单号/人工≤255；失败 warn）；`refunded` 幂等不计不写；`channel_fail` 观测先于写库；告警 `PaymentRefundCasMiss` 扩写覆盖；规则 46/43 不变；管理面不改（U10）。 | 语义扩写如实写进 help/runbook/文档；既有 needles 保留；`SELECT_REJECTING_SQL`/守卫 SQL 不变（单一 `cas_miss:%`）。 |
| **D6** | S2 | （C6）标记+重试+人工 runbook；`SELECT_APPROVED_UNKNOWN_SQL`/72h/退避表不变；不自动重放无标记 approved；runbook SQL 阈值 `reviewed_at < NOW(3) - INTERVAL 20 MINUTE`（最长在途 ~13.1min 之后）；无标记 approved 无新告警（依赖日志/指标 + 运维 SQL）。 | 不触碰不得自动重退/自动改终态；标记写失败持续 DB 故障残余人工发现。 |
| **D7** | S2 | `sendRefund` 细节：`channel.refund` 抛错转 `{ok:false, code:PAY_CHANNEL_ERROR, lastError: msg≤255, channelCode:null, channelSubCode:null}`（按未知失败进入退避/unknown 语义）；CAS 写抛错耗尽后尝试 `readStatusWithRetry`：`refunded` ⇒ 返回 refunded（warn，不误计）；可读非 refunded ⇒ `recordChannelSuccessLocalFail(phase=cas_write,state=current)` 并返回 `{done:true,status:current}`；读也失败 ⇒ `recordChannelSuccessLocalFail(phase=cas_write,state=unknown)` 后抛原 CAS 错；CAS affected=0 + readStatus 抛错 ⇒ `recordChannelSuccessLocalFail(phase=read_status,state=unknown)` 后抛该错；CAS affected=0 非 refunded ⇒ `recordChannelSuccessLocalFail(phase=cas_miss,state=current)` 返回 current；`refunded` 幂等不计。 | 既返回契约/异常语义保留；`replayUnknown` 对 `done:true,status` 的判读兼容（非 refunded 时 warn 措辞不误称行被处置：改为「本地收口失败/行非 refunded」）。 |
| **D8** | S2 | `refundAtChannel`：退避间隙 readStatus 抛错 ⇒ error 日志（`phase=recheck_read`、state=unknown、lastClass、channel_out_request_no、channel_refund_no=null）+ 尽力写标记（按 lastClass：unknown 前缀 `unknown:`/明确原文，retry；失败 warn）后抛该错；退避穷尽：先 `channel_fail.inc()` + error 日志固定模板（含既有 `退款 <no> 渠道退避表穷尽（6 发）`、`finalClass=`、`phase=channel_exhausted`、`channel_out_request_no=`、`channel_refund_no=null`、`state=approved(claimed)`）再 retry 写 `REFUND_CHANNEL_LAST_ERROR_SQL`（失败 warn）再 `readStatus(no)`。 | 日志保留既有断言子串；state 注明为最后确认值。 |
| **D9** | S2 | `review('reject')` 守卫：`SELECT_REFUND_TARGET_SQL` 增投影 `last_error`（pinned SQL 同步、fake DB 返回）；claim 后 `loadRefundTarget` 若 `last_error` 以 `cas_miss:` 开头 ⇒ 不调 `applyRollback`，error 日志，返回 `rejecting`（实际态）；正常 pending/approved（无标记）照旧；guard 读失败 ⇒ 不 rb（load 抛错即无 rb），残留风险登记；`SELECT_REJECTING_SQL`/`REFUND_ROLLBACK_LAST_ERROR_SQL` 守卫保持。 | claim→rb 与 marker 写入竞态/marker 写失败/DB 恢复后无标记 rejecting 仍可能被循环⑦回滚（best-effort 降低确定双付），§5 登记。 |
| **D10** | S2 | 三循环 per-row try/catch：`replayUnknown`（包每行解析+`sendRefund`+摘要写+日志）、`resolveHolding`、`rollbackRecovery`（包 `applyRollback`）；catch 内 `logger.error` 含 `refund_no`、`phase=replay_unknown\|resolve_holding\|rollback_recovery`、错误摘要；不中断余行、失败行不计收敛、轮末仍 `refreshRefundGauges`；不新增指标/告警；`scan.service.ts` 注释同步。 | 系统级错误（锚形状/编程不变量）也按单行隔离并日志，多轮持续失败靠日志发现（无新告警，登记）；`replayUnknown` 摘要写持续失败会重复渠道重放（幂等，登记）。 |
| **D11** | S3 | （C8）`risk:unbind:{userId}`/TTL 7d；`DeviceBindingsModule` import `ConfigCacheModule`，`DeviceBindingsService` 注入 `ConfigCacheService`；`unbind` COMMIT 后：开关开 ⇒ try SET marker（失败 warn），随后 DEL `risk:binding`（失败 warn）→ publish（失败 warn）；`checkOrBind` 无行分支读 marker（异常 warn fail-open）：===deviceId ⇒ 11005；否则首绑；成功首绑后 best-effort DEL marker（失败 warn）；开关关不写 marker（关闭开关不清既有 `risk:binding`/`risk:unbind`，网关侧残余登记）；网关 `isBoundToOtherDevice` binding 优先、键缺读 marker `===deviceId` ⇒ 拒；错误日志按实际 key；无 admin 清除；不 revokeAll；TTL 7d 覆盖 refresh；原设备（含唯一设备）解绑后 7d 11005。 | 提交→SET 窗口、DEL 失败残留、开关关闭残留、滚动升级旧实例不读写标记（窗口残余）、无清除手柄均登记；多副本共享 Redis。 |
| **D12** | S3 | （C10）内部事件 `banned`/`device_unbind` 可选 `at`（ms，≥1e12 安全整数）；发布前捕获 `Date.now()`（ban 在 post-commit 旗写前；unbind 在 post-commit SET/DEL 前）；parser 严格（仅这两 reason 允许；非法/其他 reason 带 at ⇒ null）；网关 meta 记 JWT `iat`（缺省不写键）；`kickUserForRevocation` 对 banned/device_unbind 跳过 `meta.iat*1000 > event.at`；缺 at/iat 仍全踢；`device_unbind` 不按 version 过滤；password/logout 语义不变；protocol/client/三值不变。 | 同秒边界/时钟依赖 NTP/旧网关忽略字段/旧 user-service 无 at 兼容登记；banned 不重查封禁旗。 |

---

## 3. 实现设计

### 3.1 S1

#### 3.1.1 currency `bindFromSignup`（D1）

```ts
export const BIND_AGENT_SELECT_FOR_UPDATE_SQL =
  'SELECT `agent_id` FROM `agent_bindings` WHERE `owner_id` = ? FOR UPDATE';
```
- `codeStatus === 'used'` 分支（`CODE_STATUS_LOCK_SQL` 之后）：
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
- `INSERT IGNORE` 落败分支内联 SQL 替换为 `BIND_AGENT_SELECT_FOR_UPDATE_SQL`，同代理分支补 `agentInviteConsumedTotal.inc({ result: 'already_bound' })` 后 return；异常文案不变。
- 锁序/预检快照/`revoked`/异代理预检/`ignored`/`bound` 计数不变；注释更新（竞态关闭、冻结代理/active 码边界登记）。

#### 3.1.2 user-service `registration-pending.ts`（D2）

```ts
export const REGISTER_PENDING_KEY_PREFIX = 'register:pending:';
export const REGISTER_PENDING_TTL_MS = 10 * 60 * 1000;
export const COMPARE_AND_DELETE_LUA =
  "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";
/** 冻结 grant 快照：当前值仍为 expected 且键有剩余 TTL 时，写入新值并保留剩余 TTL（不自增）。 */
export const FREEZE_PENDING_GRANT_LUA =
  "local cur = redis.call('get', KEYS[1]); if cur ~= ARGV[1] then return 0 end; local ttl = redis.call('pttl', KEYS[1]); if ttl <= 0 then return 0 end; redis.call('set', KEYS[1], ARGV[2], 'PX', ttl); return 1";
export interface PendingRegistration { userId: string; grant: number | null; storedValue: string; }
export function encodePendingValue(userId: string, grant: number | null): string {
  return JSON.stringify({ userId, grant });
}
export function parsePendingValue(raw: string): { userId: string; grant: number | null } | null {
  if (UUID_RE.test(raw)) return { userId: raw, grant: null }; // 第十二批 legacy
  try {
    const obj = JSON.parse(raw) as unknown;
    if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) return null;
    const userId = (obj as { userId?: unknown }).userId;
    const grantRaw = (obj as { grant?: unknown }).grant;
    if (typeof userId !== 'string' || !UUID_RE.test(userId)) return null;
    if (grantRaw === undefined || grantRaw === null) return { userId, grant: null };
    if (typeof grantRaw !== 'number' || !Number.isSafeInteger(grantRaw) || grantRaw < 0 || grantRaw > 1_000_000) return null;
    return { userId, grant: grantRaw };
  } catch { return null; }
}
```
- `acquirePendingRegistration(redis: Pick<Redis,'get'|'set'>, phone, logger): Promise<PendingRegistration>`：
  - try：GET `existing`。
    - `typeof existing === 'string'`：`parsed = parsePendingValue(existing)`；合法 ⇒ 返回 `{...parsed, storedValue: existing}`（不续期）；非法（含空串/坏 JSON/非法字段）⇒ `fresh = randomUUID()`；`value = encodePendingValue(fresh, null)`；`SET key value PX TTL`（无 NX 覆盖自愈）；`warn('registration pending userId invalid; replaced with fresh uuid')`；返回 `{userId: fresh, grant: null, storedValue: value}`。
    - null/undefined：`fresh`；`value`；`SET key value PX TTL NX`；OK ⇒ 返回；竞败 ⇒ 再 GET：合法 ⇒ 返回其解析与 storedValue=again；否则返回 `{fresh, null, value}`（不写回）。
  - catch：warn `registration pending userId unavailable: ...`；`fresh`；返回 `{userId: fresh, grant: null, storedValue: encodePendingValue(fresh, null)}`。
- `freezePendingGrant(redis: Pick<Redis,'eval'>, phone, expectedValue, grant, logger): Promise<{frozen: boolean; storedValue: string}>`：
  - `const frozenValue = encodePendingValue(parsedUserId?, grant)` — 需要 userId；签名改为 `freezePendingGrant(redis, phone, userId, expectedValue, grant, logger)` 或接收 `{userId, storedValue}`。取 `freezePendingGrant(redis, phone, userId, expectedValue, grant, logger)`：newValue = `encodePendingValue(userId, grant)`；try `res = await redis.eval(FREEZE_PENDING_GRANT_LUA, 1, registerPendingKey(phone), expectedValue, newValue)`；若 `Number(res) === 1` ⇒ `{frozen: true, storedValue: newValue}`；否则 `{frozen: false, storedValue: expectedValue}`；catch warn `registration pending grant freeze failed: ...` ⇒ `{frozen: false, storedValue: expectedValue}`。
- `clearPendingUserId(redis: Pick<Redis,'eval'>, phone, expectedValue, logger)`：`eval(COMPARE_AND_DELETE_LUA, 1, registerPendingKey(phone), expectedValue)`；失败 warn 文案不变。
- 移除 `acquirePendingUserId`（同步迁移 import/测试）。

#### 3.1.3 `AuthService.registerLocked`（D2）

- import `{ COMPARE_AND_DELETE_LUA, acquirePendingRegistration, clearPendingUserId, freezePendingGrant }`。
- 顺序：`findByPhone` → 必填空码拒绝 → `const pending = await acquirePendingRegistration(this.redis, dto.phone, this.logger); const userId = pending.userId;` → 带码 bind（失败 11006/10007 不变；此时未冻结 grant）→ `const grant = pending.grant ?? this.configCache.signupGrant();` → `let expectedPendingValue = pending.storedValue;` → 若 `grant > 0 && pending.grant === null`：
  ```ts
  const frozen = await freezePendingGrant(this.redis, dto.phone, userId, expectedPendingValue, grant, this.logger);
  expectedPendingValue = frozen.storedValue;
  ```
  → `if (grant > 0) { try { await this.currencyClient.apply({ actionId: `signup:${userId}`, source: 'signup_grant', entries: [{ ownerId: userId, delta: grant }], refId: userId }); } catch ... }`（错误映射不变）→ `usersRepo.create` → `await clearPendingUserId(this.redis, dto.phone, expectedPendingValue, this.logger);` → 设备闸 → issue。
- 注意：`signupGrant` 仍在 bind 成功之后读取（保持既有顺序/测试）；已冻结快照不读当前配置（`pending.grant ??` 短路）；冻结失败仍继续（用当前 grant apply；若之后配置再变可能 14002 残余 warn 登记）；`grant=0` 不冻结（后续配置>0 重试可取新值）。
- 头注更新：JSON 值/apply 前冻结/legacy/滚动升级窗口/冷启语义/残余。

#### 3.1.4 S1 测试（详见 §4.1）

### 3.2 S2

#### 3.2.1 常量/助手（D4）

```ts
export const REFUND_LOCAL_WRITE_RETRY_BACKOFF_MS: readonly number[] = [100, 300];
```
- 私有 `retryLocalWrite<T>(op: () => Promise<T>): Promise<T>`：最多 `1 + REFUND_LOCAL_WRITE_RETRY_BACKOFF_MS.length` 次；catch 存 lastErr；每次失败后若还有尝试 `await sleep(backoff[i])`；最终 throw lastErr。
- 私有 `readStatusWithRetry(no)`：内部 `retryLocalWrite(() => this.readStatus(no))`。

#### 3.2.2 `sendRefund`（D7）

```ts
const res = await (async () => {
  try { return await this.channel.refund(request); }
  catch (err) {
    const message = truncateTo255(err instanceof Error ? err.message : String(err));
    this.logger.warn(`退款 ${no} 渠道退款调用抛错（按未知失败收口）：${message}`);
    return { ok: false as const, code: ErrCode.PAY_CHANNEL_ERROR, lastError: message, channelCode: null, channelSubCode: null };
  }
})();
if (!res.ok) return { done: false, failure: res };
const tradeNo = res.data.tradeNo;
let casError: unknown = null;
let affected: number | null = null;
try {
  const updated = await retryLocalWrite(() => this.dataSource.query(REFUND_TO_REFUNDED_SQL, [tradeNo, no]));
  affected = affectedRowsOf(updated, `退款 ${no} approved→refunded`);
} catch (err) { casError = err; }
if (casError === null && affected === 1) return { done: true, status: 'refunded' };
if (casError !== null) {
  let current: PayRefundStatus | null = null;
  try { current = await this.readStatusWithRetry(no); } catch { /* 读失败 */ }
  if (current === 'refunded') {
    this.logger.warn(`退款 ${no} 本地回写曾抛错但现状已为 refunded（按幂等成功处理）`);
    return { done: true, status: 'refunded' };
  }
  const state = current ?? 'unknown';
  const note = truncateTo255(`${REFUND_CAS_MISS_MARKER} 渠道退款已成功（channel_refund_no=${tradeNo ?? 'null'}）但本地 approved→refunded 写入失败（phase=cas_write, state=${state}）——需人工对账`);
  await this.recordChannelSuccessLocalFail(no, tradeNo, 'cas_write', state, note);
  if (current !== null) return { done: true, status: current };
  throw casError;
}
let current: PayRefundStatus;
try { current = await this.readStatusWithRetry(no); }
catch (err) {
  const note = truncateTo255(`${REFUND_CAS_MISS_MARKER} 渠道退款已成功（channel_refund_no=${tradeNo ?? 'null'}）但本地状态读取失败（phase=read_status, state=unknown）——需人工对账`);
  await this.recordChannelSuccessLocalFail(no, tradeNo, 'read_status', 'unknown', note);
  throw err;
}
if (current === 'refunded') return { done: true, status: 'refunded' };
const note = truncateTo255(`${REFUND_CAS_MISS_MARKER} 渠道退款已成功（channel_refund_no=${tradeNo ?? 'null'}）但本地行已被处置为 ${current}（phase=cas_miss, state=${current}）——需人工对账`);
await this.recordChannelSuccessLocalFail(no, tradeNo, 'cas_miss', current, note);
return { done: true, status: current };
```
- `recordChannelSuccessLocalFail(no, phase, state, note)`（**无 `tradeNo` 参数**；`note` 已含单号）：
  ```ts
  paymentRefundTotal.labels('cas_miss').inc();
  this.logger.error(`🔴 退款 ${no} CAS 失手/本地收口失败（phase=${phase}, state=${state}）：${note}`);
  try {
    await retryLocalWrite(() => this.dataSource.query(REFUND_ROLLBACK_LAST_ERROR_SQL, [note, no]));
  } catch (err) {
    this.logger.warn(`退款 ${no} CAS 失手对账摘要写入失败（不阻断返回实际态）: ${err instanceof Error ? err.message : String(err)}`);
  }
  ```
  - 日志保留 `CAS 失手`、`refund_no`、`channel_refund_no=` 子串；note 保留 `cas_miss: ` 前缀/单号/当前态（或 phase/state）/`人工`；超长截断≤255（长单号时 phase 可能被截，日志含 phase，runbook 说明）。
  - 既有 M3 注入（持久失败）⇒ retry 全失败 ⇒ warn/row 未改/计数/error 日志保持；新测试覆盖瞬时失败后恢复。

#### 3.2.3 `refundAtChannel`（D8）

- 退避间隙复核：
  ```ts
  let current: PayRefundStatus;
  try { current = await this.readStatusWithRetry(no); }
  catch (err) {
    const marked = lastClass === 'unknown' ? `${REFUND_UNKNOWN_MARKER} ${lastError}` : lastError;
    this.logger.error(`退款 ${no} 退避间隙状态复核失败（phase=recheck_read, state=unknown, finalClass=${lastClass}, channel_refund_no=null, channel_out_request_no=${request.outRequestNo}）：${err instanceof Error ? err.message : String(err)}`);
    try {
      await retryLocalWrite(() => this.dataSource.query(REFUND_CHANNEL_LAST_ERROR_SQL, [truncateTo255(marked), no]));
    } catch (writeErr) {
      this.logger.warn(`退款 ${no} 退避间隙失败摘要写入失败（不阻断抛错）: ${writeErr instanceof Error ? writeErr.message : String(writeErr)}`);
    }
    throw err;
  }
  ```
- 退避穷尽（固定模板）：
  ```ts
  const marked = lastClass === 'unknown' ? `${REFUND_UNKNOWN_MARKER} ${lastError}` : lastError;
  paymentRefundTotal.labels('channel_fail').inc();
  this.logger.error(
    `退款 ${no} 渠道退避表穷尽（${REFUND_RETRY_BACKOFF_MS.length + 1} 发）仍无成功回执（phase=channel_exhausted, finalClass=${lastClass}, state=approved(claimed), channel_refund_no=null, channel_out_request_no=${request.outRequestNo}）⇒ 留 approved ${
      lastClass === 'unknown' ? '（unknown: 标记，转扫描低频重放）' : '（转人工，不重放）'
    }：${lastError}`,
  );
  try {
    await retryLocalWrite(() => this.dataSource.query(REFUND_CHANNEL_LAST_ERROR_SQL, [truncateTo255(marked), no]));
  } catch (err) {
    this.logger.warn(`退款 ${no} 渠道失败摘要写入失败（不阻断返回实际态）: ${err instanceof Error ? err.message : String(err)}`);
  }
  return this.readStatus(no);
  ```
  - 注：`readStatus(no)` 末尾维持既有（若抛错则上抛，观测/摘要已尽力）。

#### 3.2.4 `review('reject')` 守卫（D9）

- `SELECT_REFUND_TARGET_SQL` 增列 `last_error`（全文 pinned 更新）：
  ```ts
  'SELECT `refund_no`, `order_no`, `user_id`, `coins`, `amount_fen`, `reason`, `channel_out_request_no`, `last_error` FROM `payment_refunds` WHERE `refund_no` = ?'
  ```
  `RefundTargetRow` 增 `last_error?: unknown`；fake DB 返回 `last_error: row.last_error`。
- `review` reject：
  ```ts
  const claimed = ...REFUND_REJECT_CLAIM_SQL...
  if (affected !== 1) throw await this.stateConflict(...);
  paymentRefundTotal.labels('rejected').inc();
  const target = await this.loadRefundTarget(refundNo);
  const lastError = typeof target.last_error === 'string' ? target.last_error : null;
  if (lastError !== null && lastError.startsWith(REFUND_CAS_MISS_MARKER)) {
    this.logger.error(`退款 ${refundNo} 命中 cas_miss 对账线索 ⇒ 跳过自动 refund_rb（留 rejecting 转人工）`);
  } else {
    await this.applyRollback(target, { countRetry: false });
  }
  const status = await this.readStatus(refundNo);
  await this.refreshRefundGauges();
  return { refundNo, status };
  ```
- Guard 读失败：`loadRefundTarget` 抛错发生在 `applyRollback` 前（inline 零 rb），异常上抛；残留：行已 rejecting 无标记，循环⑦可能选为自动回滚候选（仅当渠道已成功且同时 DB 读失败——极端，登记 §5）。
- `SELECT_REJECTING_SQL` / `REFUND_ROLLBACK_LAST_ERROR_SQL` 不变。

#### 3.2.5 循环单行隔离（D10）

- `replayUnknown`：
  ```ts
  for (const row of rows) {
    const no = String(row.refund_no);
    try {
      const shot = await this.sendRefund(no, this.refundRequestOf(row));
      if (shot.done) {
        if (shot.status === 'refunded') { converged += 1; this.logger.log(...); }
        else { this.logger.warn(`退款 ${no} 扫描重放本地收口未成（实际态 ${shot.status}）——按 CAS 失手/本地失败处置`); }
        continue;
      }
      if (classifyChannelFailure(shot.failure) === 'definite') {
        await retryLocalWrite(() => this.dataSource.query(REFUND_CHANNEL_LAST_ERROR_SQL, [truncateTo255(shot.failure.lastError), no]));
        this.logger.warn(...);
      } else {
        await retryLocalWrite(() => this.dataSource.query(REFUND_CHANNEL_LAST_ERROR_SQL, [truncateTo255(`${REFUND_UNKNOWN_MARKER} [${new Date().toISOString()}] ${shot.failure.lastError}`), no]));
        this.logger.log(...);
      }
    } catch (err) {
      this.logger.error(`退款 ${no} 扫描重放单行失败（phase=replay_unknown，不中断本轮）：${err instanceof Error ? err.message : String(err)}`);
    }
  }
  ```
- `resolveHolding` / `rollbackRecovery` 同样每行 try/catch，catch 日志含 `phase=resolve_holding|rollback_recovery`；轮末 `await this.refreshRefundGauges(); return ...`。
- `scan.service.ts` 注释（如写「任一步抛错 fail-fast」）同步为「单行隔离/继续」。

#### 3.2.6 监控/文档（D5/D6）

- `ftl-alerts.yml` `PaymentRefundCasMiss`：
  - summary 扩写：`退款 CAS 失手/本地收口失败：渠道退款已成功但本地回写失手、写入失败或状态读取失败（可能双付，需人工对账）`。
  - runbook 保留全部既有字面量并增：`phase=cas_write`、`phase=read_status`、`phase=cas_miss`；管理页不显示 `last_error`；MySQL `SELECT refund_no,status,active_slot,last_error,channel_out_request_no,channel_refund_no,reviewed_at FROM payment_refunds WHERE last_error LIKE 'cas_miss:%'`；无标记滞留 `SELECT ... WHERE status='approved' AND last_error IS NULL AND reviewed_at < NOW(3) - INTERVAL 20 MINUTE`（避开最长 ~13min 在途审批）；inline 驳回对 cas_miss 行已跳过自动 `refund_rb`；**不自动重放无标记 approved**；其余既有「不自动重退/不自动回滚渠道事实/不自动改本地状态/禁止手工补 refund_rb/PaymentFundOpStalled 共响/冻结同订单」保留。
  - 头注/规则数不变（46 条=43 类）。
- `scripts/verify-monitoring.mjs`：`PaymentRefundCasMiss` needles 增 `phase=`/`cas_write`/`read_status`/`20 MINUTE`/`不自动重放` 等与 YAML 共含字面量（保留既有 needles）；结构断言保留；记录 checks 新值（基线 340）。
- 文档同步：payment-spec §2.6 追加「【2027-01-02 第十三批注记】」；payment-design 告警注记；`docs/design.md` §7.7 追加；first-deploy 告警清单追加第十三批段 + 「退款审批已知形态」补本地收口失败/phase/20 分钟 SQL/inline 守卫/不自动重放无标记；`post-payment-handoff.md` 告警 runbook 注记；ledger 追加第十三批段。

#### 3.2.7 S2 测试（详见 §4.2）

### 3.3 S3

#### 3.3.1 旧设备标记（D11）

- `device-bindings.service.ts`：
  ```ts
  import { ConfigCacheService } from '../config/config-cache.service';
  export const RISK_UNBIND_KEY_PREFIX = 'risk:unbind:';
  /** 解绑后旧设备首绑拒绝窗口（C8：7d = refresh 生命周期）。 */
  export const RISK_UNBIND_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  export function riskUnbindKey(userId: string): string { return `${RISK_UNBIND_KEY_PREFIX}${userId}`; }
  constructor(
    @Inject(DataSource) private readonly dataSource: DataSource,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(ConfigCacheService) private readonly configCache: ConfigCacheService,
  ) {}
  ```
- `DeviceBindingsModule`：`imports: [ConfigCacheModule]`（`ConfigCacheModule` exports `ConfigCacheService`）；更新模块/服务类头注释（本服务 read config 仅 unbind 写 marker 门控）。
- `checkOrBind`：
  ```ts
  const rows = await query(SELECT, [userId]);
  const bound = rows[0] ? String(rows[0].device_id) : null;
  if (bound !== null) { if (bound !== deviceId) throw 11005; return; }
  const blockedByUnbind = await this.isUnbindBlocked(userId, deviceId);
  if (blockedByUnbind) throw new DomainError(ErrCode.DEVICE_MISMATCH, DEVICE_MISMATCH_MESSAGE);
  await query(INSERT_IGNORE, [userId, deviceId]);
  const after = await query(SELECT, [userId]);
  const winner = ...;
  if (winner !== deviceId) throw 11005;
  await this.writeThrough(userId, deviceId);
  await this.clearUnbindMarker(userId);
  ```
  - `isUnbindBlocked`：`try { const raw = await this.redis.get(riskUnbindKey(userId)); return raw === deviceId; } catch (err) { this.logger.warn(`unbind marker read failed for userId=${userId} (fail-open): ...`); return false; }`。
  - `clearUnbindMarker`：`try { await this.redis.del(riskUnbindKey(userId)); } catch { warn ... }`。
- `unbind`：
  - 事务体不变；返回 `previousDeviceId`。
  - COMMIT 后：
    ```ts
    const kickedAt = Date.now(); // D12：发布前捕获，先于 post-commit Redis 操作
    if (this.configCache.deviceBindingEnabled()) {
      try {
        await this.redis.set(riskUnbindKey(userId), previousDeviceId, 'PX', RISK_UNBIND_TTL_MS);
      } catch (err) {
        this.logger.warn(`unbind marker SET failed for userId=${userId} (旧设备可能重新首绑): ${reason}`);
      }
    }
    // 既有 DEL + publish（顺序 set → del → publish）
    ```
  - 开关关：不写 marker；DEL/publish 保持既有。
- api-gateway `proxy.gateway.ts`：
  ```ts
  const RISK_UNBIND_KEY_PREFIX = 'risk:unbind:';
  private async isBoundToOtherDevice(userId: string, deviceId: unknown): Promise<boolean> {
    if (typeof deviceId !== 'string' || !DEVICE_ID_PATTERN.test(deviceId)) return false;
    const bindingKey = `${RISK_BINDING_KEY_PREFIX}${userId}`;
    const unbindKey = `${RISK_UNBIND_KEY_PREFIX}${userId}`;
    let currentKey = bindingKey;
    try {
      const bound = await this.redis.get(bindingKey);
      if (bound !== null) return bound !== deviceId;
      currentKey = unbindKey;
      const blocked = await this.redis.get(unbindKey);
      return blocked !== null && blocked === deviceId;
    } catch (err) {
      this.logger.error(`Device binding read failed for ${userId} (${currentKey}): ${String(err)} — fail-open (按无绑定)`);
      return false;
    }
  }
  ```
  - 更新注释/残余（绑定键优先；COMMIT→DEL 窗口；DEL 失败残留；开关关闭不清键；marker TTL/无清除）。

#### 3.3.2 迟到事件 `at` + `iat`（D12）

- `session-revocation.ts`：
  ```ts
  export interface SessionRevocationEvent { userId: string; reason: SessionRevocationEventReason; version?: number; jti?: string; sid?: string; at?: number; }
  export const REVOCATION_AT_MIN_MS = 1_000_000_000_000;
  export async function publishSessionRevoked(redis, userId, reason, logger, version?, at?: number) {
    const payload: SessionRevocationEvent = {
      userId, reason,
      ...(typeof version === 'number' ? { version } : {}),
      ...(reason === 'banned' ? { at: typeof at === 'number' ? at : Date.now() } : {}),
    };
    await publishEvent(redis, payload, logger);
  }
  export async function publishDeviceUnbindKicked(redis, userId, logger, at: number = Date.now()) {
    await publishEvent(redis, { userId, reason: 'device_unbind', at }, logger);
  }
  ```
  - 头注更新（at 字段、兼容、捕获时点、同秒边界/时钟残余）。
- `reviews.service.ts`：在 `if (postCommitFlag === 'set-banned')` 前 `const kickedAt = Date.now();`；publish 调用 `publishSessionRevoked(this.redis, input.userId, 'banned', this.logger, undefined, kickedAt)`。
- `device-bindings.service.ts`：capture `kickedAt` before marker SET/DEL; `publishDeviceUnbindKicked(this.redis, userId, this.logger, kickedAt)`。
- api-gateway subscriber：
  ```ts
  export interface SessionRevocationEvent { ...; at?: number; }
  // parser: validate at if present:
  if (p.at !== undefined && (typeof p.at !== 'number' || !Number.isSafeInteger(p.at) || p.at < 1_000_000_000_000)) return null;
  // device_unbind: allow at, reject version/jti/sid; return {userId, reason, ...(p.at !== undefined ? {at:p.at} : {})}
  // logout: reject at (in addition to version)
  // other (password/banned): if reason !== 'banned' && p.at !== undefined return null;
  // return {userId, reason, ...(version), ...(reason==='banned' && p.at!==undefined ? {at:p.at}: {})}
  ```
  - 旧事件无 at 解析结果键集不变。
- api-gateway `proxy.gateway.ts`：
  - `UserSocketMeta` 增 `iat?: number`。
  - `verifyClient` payload 类型增 `iat?: unknown`；`const iat = typeof payload.iat === 'number' && Number.isFinite(payload.iat) && payload.iat >= 0 ? payload.iat : undefined;` 返回 `{userId,jti,ver, ...(sid), ...(iat!==undefined?{iat}:{})}`；handleConnection 解构 `iat`，`indexUserSocket` meta 传 `iat`；`indexUserSocket` 仅当 `meta.iat !== undefined` 写键（既有 `toEqual` 无 iat 保持）。
  - `kickUserForRevocation` 匹配：
    ```ts
    const eventAt = typeof event.at === 'number' && Number.isSafeInteger(event.at) && event.at >= 1_000_000_000_000 ? event.at : null;
    ...
    if (event.reason === 'logout') { ... existing ... }
    else if (event.reason === 'banned' || event.reason === 'device_unbind') {
      if (eventAt !== null && meta && typeof meta.iat === 'number' && meta.iat * 1000 > eventAt) continue;
    } else if (typeof event.version === 'number') {
      if (meta && typeof meta.ver === 'number' && meta.ver >= event.version) continue;
    }
    ```
    - device_unbind 直调带 version 仍全踢（不走版本分支）；banned 既有 version 不按版本过滤（维持）；缺 at/iat ⇒ 全踢。
  - 注释/残余更新（同秒边界/时钟/旧兼容/不重查封禁旗）。

#### 3.3.3 S3 测试（详见 §4.3）

---

## 4. 测试判据

### 4.1 S1

- **currency**（`agent-bindings.test.ts`）：
  - `BIND_AGENT_SELECT_FOR_UPDATE_SQL` 全文钉；`makeDb` 支持快照盲（`snapshotBlindOwner`/选项使 `BIND_SELECT_BY_OWNER_SQL` 对指定 owner 返回空、`BIND_AGENT_SELECT_FOR_UPDATE_SQL` 返回实际绑定）+ 识别新 SQL；metric delta helper 用 `metricsRegistry().metrics()` 逐用例差值（避免全局 counter 污染）。
  - 新用例：预检盲 + used + 当前读同代理 ⇒ `already_bound`、码仍 used、无 claim/history、`already_bound` 计数 +1、`used` 不增；当前读异代理 ⇒ 11006 `邀请码无效` + `invalid` +1；当前读无绑定 ⇒ 11006 `邀请码已被使用` + `used` +1；`INSERT IGNORE` 落败同代理 ⇒ `already_bound` + 计数 +1（补计数判别）；正常 used/revoked/frozen/ignored/并发既有用例绿（含 `agent-bind.rpc.test.ts` 不改）。
  - `npm -C packages/currency-service test -- test/agent-bindings.test.ts` + lint。
- **registration-pending**（`registration-pending.test.ts` 迁移+扩展）：
  - 常量：前缀/TTL/`COMPARE_AND_DELETE_LUA` 逐字/`FREEZE_PENDING_GRANT_LUA` 含 `pttl`/`PX`/比较语义；键形状 sha256 trim/无明文/≠手机锁键。
  - `encode/parsePendingValue`：JSON 新值（grant null/number/0/1_000_000 合法）；legacy UUID ⇒ grant null；非法（非对象/数组/坏 userId/负/浮点/超界/非数字/缺 grant 容忍 null/坏 JSON/空串）⇒ null；`acquirePendingRegistration` 全分支（GET 合法 legacy/JSON 复用不写不续期；GET 脏值覆盖新 JSON 无 NX+既有 warn；GET null SET NX OK 参数 `(key, JSON, 'PX', 600000, 'NX')`；NX 竞败再次 GET 合法/非法；GET 抛错/SET 抛错 fail-open `{uuid, grant:null, storedValue:JSON 同 uuid}`）；`freezePendingGrant`：脚本参数逐字 `(FREEZE_PENDING_GRANT_LUA,1,key,expected,newValue)`，返回 1 ⇒ `{frozen:true,storedValue:newValue}`、返回 0/异常 ⇒ `{frozen:false,storedValue:expected}` + warn（文案）；`clearPendingUserId` 按 legacy UUID/JSON 原值 eval 参数逐字 + 异常 warn。
- **auth.service**（既有「注册重试幂等（第十二批）」与 64+ register 用例迁移保判别力）：
  - fakeRedis eval 增 `FREEZE_PENDING_GRANT_LUA` 分支（检查 `live(key).value === expected`、保留 `expiresAt` 更新 value、ttl<=0 返回 0），支持 pttl/过期保持。
  - 既有新用例迁移：pending `peek(key)?.value` 改解析 JSON 取 userId/grant；首次 SET 参数值 JSON；绑定/重试链/带码→无码/无码重试/ignored/already_bound/不同手机号/必填空码/手机锁/clear 失败/设备闸后清理/TTL 过期/脏值自愈/Redis fail-open 全部保持绿且断言不弱化。
  - 新增：**grant 冻结**（首次 `signupGrant=100` 且 bind+apply 成功 create 失败 ⇒ pending `{userId, grant:100}`，TTL 不被 freezee 续期/缩短仅剩值；改配置 200 后重试 ⇒ 第二次 apply `delta=100`、同 actionId、replayed、user.id 同、pending 清）；**bind 失败不冻结**（首次 bind 抛 10007 ⇒ pending grant:null；改配置 100 后重试 apply=100）；**冷启 0 不冻结**（首次 signupGrant=0 且 create 失败 ⇒ pending grant:null 且 apply 0 次；改配置 100 重试 ⇒ apply delta=100；成功后清）；**apply 前冻结失败 warn**（freeze eval 抛错/返回 0 ⇒ 注册仍按当前 grant apply、warn、pending 仍 null；成功后 clear 用原 expected 不命中留 TTL 登记）；**legacy UUID 兼容**（预置纯 UUID ⇒ 复用 userId，bind 后 grant=当前配置；apply 前 freeze eval 将 UUID 更新为 JSON（expected=uuid）并保留 TTL；成功后 clear 用 JSON 值删除）；**storedValue 清理**：freeze 返回 1 ⇒ clear eval 参数为 frozen JSON；未 freeze ⇒ clear 参数为初始 storedValue（legacy uuid 或 JSON）。
  - `npm -C packages/user-service test -- test/registration-pending.test.ts test/auth.service.test.ts` + lint。
- conformance：仅 `npm -C tools/conformance test` / `run lint`（无 Docker 不跑真栈 slice-32 登记）。

### 4.2 S2

- **Fake DB 扩展**（`refund-state.test.ts`）：
  - `sqlFailures` 队列助手 `injectSqlFailure(sql, error, times = 1, match?: (params: unknown[]) => boolean)`（`times=Infinity` 持续；`core` 先 `queries.push` 再匹配（`match` 满足且 remaining>0/Infinity 才 throw，有限则 decrement），在 switch 前处理）；既有 `failLastErrorWrite` 改为持久（retry 下仍失败；M3 用例保留）；新用例用队列注入 `REFUND_TO_REFUNDED_SQL`/`SELECT_REFUND_STATUS_SQL`/`REFUND_CHANNEL_LAST_ERROR_SQL`/`SELECT_REFUND_TARGET_SQL`/`REFUND_HOLD_TO_PENDING_SQL`/`REFUND_ROLLBACK_TO_REJECTED_SQL` 等；涉及重试/退避用例统一 fake timers + finally `useRealTimers`。
  - `SELECT_REFUND_TARGET_SQL` 返回 `last_error`；pinned SQL 更新。
  - `SELECT_REJECTING_SQL`/`REFUND_ROLLBACK_LAST_ERROR_SQL` 守卫保持（SQL 不变）；新守护测试。
- **用例**：
  1. `REFUND_LOCAL_WRITE_RETRY_BACKOFF_MS === [100, 300]`；CAS 写失败 1 次恢复：fake timers 断言退避 100ms、第 2 次成功、refunded、无 cas_miss/last_error、`REFUND_TO_REFUNDED_SQL` 2 次。
  2. CAS 写持续失败 + readStatus 可读 `rejected`：3 次 CAS + **1 次 readStatus** → cas_miss 计数 1、error 日志含 `CAS 失手`/refund_no/`channel_refund_no=<tradeNo>`/`phase=cas_write`/`state=rejected`、`last_error` `cas_miss: ` 含 tradeNo/`write`/rejected/人工、返回实际态 rejected、不误置 refunded；另测 readStatus 瞬时失败 2 次（退避 100/300ms）后第 3 次读到 rejected（3 次读取）。
  3. CAS 写持续失败 + readStatus 持续失败：cas_miss 1、error 日志 `phase=cas_write`/`state=unknown`、尝试写标记（成功落库或 `injectSqlFailure(REFUND_ROLLBACK_LAST_ERROR_SQL)` 持续则 warn）、原 CAS 错上抛、无假成功。
  4. CAS 写抛错后 readStatus=`refunded`：返回 refunded、无 cas_miss、不写 last_error、warn 幂等日志。
  5. CAS affected=0 + readStatus 抛错：先 cas_miss 计数/error 日志（`phase=read_status`/`state=unknown`）+ 摘要写尝试，再抛 readStatus 错；不丢告警。
  6. 既有 CAS 失手 rejected/rejecting/refunded 幂等/长截断/重放 CAS 失手 保持绿（标记/计数/note 断言保留）；M3 持久写失败 ⇒ 仍计 1/error 日志/返回实际态/warn/row 未改；新增：标记写失败 1 次重试恢复（第 2 次成功落库，无失败 warn；断言调用次数 2）。
  7. `channel.refund` 抛错：按 unknown 失败进入退避（fake timers 6 发）/穷尽写 `unknown:` 标记 + `channel_fail` 计数 + error 日志，行 approved，不抛出 review；`replayUnknown` 路径同。
  8. 退避间隙 `readStatus` 抛错（第 2 发前）：error 日志含 `phase=recheck_read`/`state=unknown`/`channel_refund_no=null`/`channel_out_request_no`，按 lastClass 写标记（unknown 前缀），抛该错，无 channel_fail 计数（未穷尽）。
  9. 退避穷尽 `REFUND_CHANNEL_LAST_ERROR_SQL` 持续抛错：`channel_fail` 计数 1、error 日志含新增断言 `渠道退避表穷尽（6 发）`/refund_no 值/`phase=channel_exhausted`/`channel_out_request_no`/`channel_refund_no=null`/`finalClass=`/`state=approved(claimed)`、warn 摘要写失败、返回实际态（readStatus 可读则 approved）；写恢复 1 次重试成功（行 last_error 落库）。
  10. `review('reject')` 守卫：approved + `cas_miss:` ⇒ claim rejecting、`apply` 零调用、状态 rejecting/active_slot=1/last_error 原值、返回 rejecting、日志含「跳过自动 refund_rb」；普通 pending/approved（无标记）仍 rejected + rb 调用（对照）；既有「守卫行为」用例迁移（casRow 零 rb/rejecting；plainRow 在 `apply` 抛错模拟下仍 rejecting + last_error 写入成功 + apply 1 次；另加成功路径对照 rejected）；另加 CAS 失手二次写不覆盖既有 cas_miss 守卫行为；`rollbackRecovery` 对 reject 后 cas_miss rejecting 行零 rb。
  11. 单行隔离：`replayUnknown` 3 行（unknown approved）；fake channel 按 `outRequestNo`：第 1/3 行成功（收敛 refunded），中间行返回明确业务失败（走摘要写分支），`injectSqlFailure(REFUND_CHANNEL_LAST_ERROR_SQL, err, Infinity, (params) => params[1] === middleNo)` 使中间行摘要写抛错被 per-row catch ⇒ 第 1/3 行 `refunded`、返回收敛数=2、中间行仍 approved + 旧 `unknown:` last_error、错误日志含 `phase=replay_unknown` 与 middle refund_no、gauge 刷新；`resolveHolding` 3 行中间行 `REFUND_HOLD_TO_PENDING_SQL` 抛错（`match` 按 params[0] 命中 middle）⇒ 其余行 pending/failed 收敛，日志 `phase=resolve_holding`；`rollbackRecovery` 中间行 `REFUND_ROLLBACK_TO_REJECTED_SQL` 抛错（match params[0]）⇒ 其余行 rejected，日志 `phase=rollback_recovery`；正常路径既有用例保持。
  12. 既有全部 62 用例（迁移后）绿；pinned SQL（`SELECT_REFUND_TARGET_SQL` 新全文、其它不变）；`payment_refund_total` help 含 phase 语义注释；日志无敏感（无 password/token/secret/手机号）。
- 监控/静态：`node scripts/verify-monitoring.mjs` 通过并记录 checks（基线 340 → 新值）；grep `46 条 = 43 类` 与规则名一致；`npm -C tools/conformance test`/`run lint`；无 Docker promtool/真栈登记。

### 4.3 S3

- **user-service session-revocation**：`publishSessionRevoked` banned 载荷含 `at`（固定 `Date.now`/传入 at；无 version/jti/sid；at 为合理 ms）；其他 reason 不含 at；`publishDeviceUnbindKicked` 载荷 `{userId,reason:'device_unbind',at}`（固定 at/默认 Date.now），失败 warn 不变；既有 password/logout 载荷断言保持。
- **device-bindings.service**：
  - 构造需 3 参（fake config `{deviceBindingEnabled: vi.fn(() => true)}`）；fakeRedis 增 `get` 默认 null/`set` 已有（暂存 store 或 mock）+ `del`/`publish`。
  - `checkOrBind`：无行 + marker===本机 ⇒ 11005（零 INSERT/写透/清标记）；无行 + marker=异机 ⇒ 首绑成功、写透、DEL marker；无行 + 无 marker（既有行为）；已绑同/异设备热路径 `redis.get` 不调用（零标记读）；无 deviceId 零 Redis；marker 读异常 ⇒ 放行 + warn fail-open；清 marker 失败只 warn。
  - `unbind`：成功顺序 `set(marker, prev, 'PX', 7d)` → `del(risk:binding)` → `publish`（payload 含 at，固定 Date.now），返回/审计不变；开关关 ⇒ 不 set marker，仍 del+publish（既有断言迁移）；set 失败 warn 仍 del+publish；del 失败 warn 仍 publish；publish 失败 warn；404 零 set/del/publish；事务 SQL 失败零 set/del/publish（post-commit）；TTL 常量 = 604_800_000。
  - 既有 `risk-admin.test.ts`：DELETE 成功含 `set risk:unbind:u-A`（prev、PX 7d）+ del + publish（payload 含 at）；FakeRedis 增/保留 set 记录；404 零 set；publish 失败仍 200；审计失败回滚零 set/del/publish（post-commit）。`RiskProbeModule` 注入 config fake。
- **api-gateway subscriber**：parse banned/device_unbind 带合法 at（透传）；at 非法（0/秒级/负/小数/字符串/非安全整/timestamp < 1e12）⇒ null；password_changed/password_reset/logout 带 at ⇒ null；无 at 旧形态保持；device_unbind 仍拒 version/jti/sid；dispatch 保留 at。
- **api-gateway proxy**：
  - 设备闸：binding key null + unbind key===本机 ⇒ 11005；unbind key=异机或 null ⇒ 放行；binding key 存在时不读 unbind key（`redis.get` 调用次数/key 断言）；unbind key 读抛错 ⇒ fail-open + error 日志含 `risk:unbind:user-1`；既有 device 测试（无 deviceId/不合形不读、键缺读 key 调用断言可能变为两次? 注意现有测试 `expect(redis.get).toHaveBeenCalledWith('risk:binding:user-1')` 仍通过，但键缺用例会再读 unbind key；如有 `toHaveBeenCalledTimes` 需迁移）。
  - 迟到事件：建多连接带不同 `iat`（accessPayload 增 `iat` 可控；meta 断言无 iat 时不写键）；`kickUserForRevocation({userId, reason:'device_unbind', at})` 跳过 `iat*1000 > at` 连接、踢旧连接；`banned` 同；事件无 at ⇒ 全踢（既有用例）；meta 缺 iat ⇒ 仍踢；at=0/秒级直调 ⇒ 全踢（校验范围）；device_unbind 直调带 version 仍全踢；其他用户不受影响；payload 文案不变；既有 banned/logout/password/device_unbind 用例绿。
- protocol/client 零改动；文档一致性；`npm -C packages/user-service test -- ...`、`npm -C packages/api-gateway test -- ...`、lint。

---

## 5. 错误处理、边界与显式残余

### S1

- 错误语义/码/文案保持；C1 仅并发重试路径同代理计 `already_bound`、落败分支补计；冻结代理（agent 锁先于码锁）仍 `邀请码无效`；并发 active 新码仍可能被消费（既有兜底/登记）；`BIND_AGENT_SELECT_FOR_UPDATE_SQL` 当前读锁等待超时抛 DB 错（如既有）。
- pending：TTL 10min 自首次写入、GET 复用不续期；**冻结 grant 用 PTTL+SET PX pttl 保留剩余 TTL（误差极小；ttl<=0 不冻结）**；脏值覆盖/旧 pod 覆盖新 JSON 会重置 TTL（既有/滚动窗口）；`grant=0` 不冻结（后续配置>0 可发放）；bind/apply 前失败不冻结；apply 失败（含可能已提交）已冻结 ⇒ 重试同 grant/同 payload replay；冻结失败 warn ⇒ 用当前 grant，可能后续 14002（残余）；legacy UUID 无快照/滚动窗口旧 pod 覆盖 JSON（视脏值重置 TTL/新 UUID → 重试可能 11006 已被使用）登记；滚动升级部署建议避开 pending 窗口/接受残余；Redis fail-open 同现状；孤儿绑定/钱包登记接受 + 只读 SQL（`owner_type='user'`）；仅解绑不改码旧码仍 used；TTL 外 11006 已被使用；TTL 内改码异代理 11006 邀请码无效；真库行锁/slice-32 无 Docker 登记。

### S2

- **不伪造成功/不误置 refunded/不双付**：CAS 写可能已提交但 readStatus 可读 refunded ⇒ 幂等成功；写/读双失败 ⇒ 标 `cas_miss:`（phase=cas_write/state=unknown）后抛原错（极端可能给已 refunded 行写 cas_miss 的假阳性——方向保守，runbook 先看 status，登记）；标记写失败 warn；`review('reject')` 对 `cas_miss:` 行跳过 inline rb（返回 rejecting）；**残余（H5）**：marker 写与 reject claim 非原子（claim 后、guard 读后、rb 执行前落库/写入失败）、DB 恢复后无标记 rejecting 行仍可能被循环⑦自动回滚、guard 读失败后行已 rejecting 无标记可能被循环⑦选为候选 ⇒ 为 **best-effort 降低确定双付**，runbook 禁止手工补 rb/人工先核渠道；`SELECT_REJECTING_SQL`/守卫 SQL 不变。
- **重试预算（C4）**：每步最多 3 次/退避 100+300ms；最坏叠加约 +1.2s（CAS 写 + readStatus + 摘要写）；不延长渠道退避表；不新增配置键。
- **观测（C5-A）**：`cas_miss` 语义扩写为「渠道已成功但本地未落 refunded（失手、写失败或状态读失败）」；先计数/error 日志再写库；日志含 refund_no/channel_refund_no/phase/state；无敏感；`refunded` 幂等不计不写；`channel_fail` 观测先于写库；告警 `PaymentRefundCasMiss` 规则名/数量/表达式不变，runbook 覆盖 phase 与新 SQL。
- **异常出口（D8）**：退避间隙读失败 → 观测+按 lastClass 写标记（`unknown:`/明确）后抛；`channel.refund` 抛错 ⇒ 未知失败进退避（重试/`unknown:` 标记/72h 重放）；退避穷尽写摘要失败 → 观测不丢，行 approved 无标记 ⇒ 人工 runbook（20min 阈值 SQL）；不自动重放无标记 approved（C6）；`replayUnknown` 摘要写持续失败 ⇒ 下轮重复渠道重放（幂等，登记）。
- **单行隔离（C7）**：per-row catch 所有异常（含锚形状/编程不变量/DB），记 error 含 refund_no/phase，继续余行；失败行不计收敛；轮末刷 gauge；系统性错误多轮以日志发现（无新告警，登记）；`refreshRefundGauges` 自身抛错维持现状。
- **72h/退避/unknown/既有 cas_miss/channel_fail/人工面**不变；`LIKE` `_` 通配容忍保留；真库/promtool 权威轮；无 Docker 登记。

### S3

- **旧设备标记**：TTL 7d（覆盖 refresh）；仅开关开时写；post-commit 顺序 SET→DEL→publish（失败各自 warn）；**残余**：COMMIT→SET 窗口旧设备可首绑；SET 失败；DEL 失败（binding 键残留旧设备优先于 marker，新设备 `writeThrough` 失败时网关持续拒新/放旧）；开关关闭不清既有 `risk:binding`/`risk:unbind`（开关关后 REST 不调用 checkOrBind，网关仍读键/标记，旧设备 11005；登记）；marker 过期后旧设备可再首绑（7d 后 refresh 已过期，仍可密码登录重绑——残余）；无 admin 清除手柄（等待 TTL/新设备/重置密码）；原设备含唯一设备解绑后 7d 11005；重复解绑覆盖 marker 为最近 previousDeviceId；滚动升级旧网关不读 marker/旧 user-service 不写（窗口残余）；旧设备无 deviceId/Redis 故障 fail-open；多副本共享 Redis；不 revokeAll（U4）；其他风险动作现状。
- **迟到事件**：`at` 仅内部 banned/device_unbind；发布前捕获（缩小 post-commit Redis 慢导致延迟）；parser 严格（at≥1e12 安全整；其他 reason 带 at 拒绝；旧事件无 at 兼容；旧网关忽略未知 at 仍全踢）；网关 meta 记 JWT `iat`（缺省不写键）；跳过 `iat*1000 > at`（严格大于：事件同秒内新登录仍可能被踢，安全侧优先；旧 token 同秒仍踢）；缺 at/iat 全踢；跨节点时钟依赖 NTP；banned 不重查封禁旗（unban 后 iat 早于 at 的旧连接仍踢；新登录豁免）；password/logout 语义/at 拒绝；`system.error.reason` 三值/protocol/client 零改动；真栈未跑登记。

---

## 6. 风险与验证

- S1：currency 新 SQL/锁序/计数增量测试；fake DB 快照盲；pending JSON 迁移 64+ auth 用例保持判别力（ownerId/actionId/重放/clear/手机锁/设备闸/TTL/脏值/fail-open/冻结 eval 计数）；`FREEZE_PENDING_GRANT_LUA` 在 auth fake 与直测 mock 同步（真实 Redis 脚本语义由 opt-in/权威轮）；`signupGrant` 读取顺序保持在 bind 之后；移除 `acquirePendingUserId` 全部引用清理（lint noUnusedLocals）。
- S2：fake DB 注入队列正确递减/持久；retry 与 fake timers 兼容；既有 62 用例迁移（`SELECT_REFUND_TARGET_SQL` 全文、M3 持久失败、守卫行为用例）不弱化；`recordChannelSuccessLocalFail` 日志/note 保留既有断言子串（`CAS 失手`/`channel_refund_no=`/`人工`/rejected/截断 255）；reject guard 改变既有 `apply` 次数断言（迁移为 casRow 0/plainRow 1 并保留正常语义对照）；单行隔离不吞既有正常路径；告警跑 verify-monitoring 记录 checks（基线 340）；grep 46/43；无真栈 promtool/Docker 登记。
- S3：DeviceBindingsService 新 DI（ConfigCacheModule import/模块装配、单测直构三参、risk-admin RiskProbeModule）；fakeRedis 补 get/set 及调用顺序；既有 `socketUsers` `toEqual`/payload 精确断言迁移保留判别力；网关 `redis.get` 两次调用对既有断言影响；`iat` 缺省不写键；`at` 校验范围；滚动兼容；文档一致性与历史保留。
- 全量验证：`npm -C <pkg> test` / `npm -C <pkg> run lint` 覆盖 protocol、user-service、api-gateway、apps/client、config-service、shared、payment-service、room-service、robot-service、currency-service、tools/conformance；`node scripts/verify-admin-static.mjs`、`node scripts/admin-players-probe.mjs`、`node scripts/admin-config-tabs-probe.mjs`、`node scripts/verify-monitoring.mjs`、`node scripts/verify-k8s-manifests.mjs`、`node scripts/ledger-counts.mjs`；无 Redis/Docker 边界登记；每任务单独 commit（尾行 `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`）；未授权不推送/不部署/不打 tag/不合并 master。

---

## 7. 涉及文件

- **S1**：`packages/currency-service/src/agent/agent-bindings.service.ts`、`packages/currency-service/test/agent-bindings.test.ts`；`packages/user-service/src/auth/registration-pending.ts`、`auth.service.ts`、`test/registration-pending.test.ts`、`test/auth.service.test.ts`；文档 `docs/superpowers/specs/2026-11-03-agent-invite-required-single-use-design.md`、`2027-01-01-batch12-...-design.md`/plan、`docs/design.md` §7.2/§10.1、`docs/ops/first-deploy.md`（孤儿 SQL/手顺）、`deviation-ledger.md`、本 spec/plan。
- **S2**：`packages/payment-service/src/refund/refund.service.ts`、`src/metrics/payment.metrics.ts`、`test/refund-state.test.ts`、`src/scan/scan.service.ts`（如涉注释）；`deploy/monitoring/prometheus/rules/ftl-alerts.yml`（扩写现有告警）、`scripts/verify-monitoring.mjs`；文档 `2026-10-05-payment-spec.md`、`2026-10-05-payment-design.md`、`docs/design.md` §7.7、`docs/ops/first-deploy.md`、`2026-10-05-post-payment-handoff.md`、`deviation-ledger.md`、本 spec/plan。
- **S3**：`packages/user-service/src/risk/device-bindings.service.ts`、`device-bindings.module.ts`、`src/risk/reviews.service.ts`、`src/auth/session-revocation.ts`、`src/risk/admin-risk.controller.ts`（注释）、`test/device-bindings.service.test.ts`、`test/risk-admin.test.ts`、`test/session-revocation.test.ts`；`packages/api-gateway/src/gateway/session-revocation.subscriber.ts`、`proxy.gateway.ts`、`test/session-revocation.subscriber.test.ts`、`proxy.gateway.test.ts`；文档 `docs/design.md` §5.1/§7.1/§7.2/§10.1、`docs/ops/emergency-playbook.md`、`docs/ops/first-deploy.md`、`deviation-ledger.md`、旧 session/account/risk spec 与 batch12 spec/plan 注记、本 spec/plan。

## 8. 审查记录

### 设计对抗审查（2027-01-02，独立 reviewer）

结论：**阻断 1（B1）/ 高 7（H1–H7）/ 中 16（M1–M16）/ 低 8（L1–L8）**。全部发现已吸收修订（用户 2027-01-02 两批裁决对应 C1–C10，全部选推荐项）：

| # | 级别 | 片 | 发现 | 处置 |
|---|---|---|---|---|
| B1 | 阻断 | S2 | C6 推荐「不自动重放无标记 approved」与任务「避免无标记 approved 永不重放」冲突 | 用户裁决 C6：标记+重试+runbook 人工闭环（不自动重重放/不改红线），runbook 提供 20 分钟阈值无标记 SQL 与渠道核对手顺；§5 如实写明该目标以「可发现+人工」满足。 |
| H1 | 高 | S2 | `refundAtChannel` 退避间隙 `readStatus` 抛错、`channel.refund` 抛错两处未观测出口 | D7/D8/§3.2.2–3.2.3 覆盖：channel 抛错转 failure（未知）；recheck 读失败记 `phase=recheck_read` + 按 lastClass 写标记 + 抛错；补测试。 |
| H2 | 高 | S2 | runbook 10 分钟阈值 < 最长 ~12.6min/13.1min 在途审批 | 改 `INTERVAL 20 MINUTE`（§0.1 C6/D6/§3.2.6/§4.2）。 |
| H3 | 高 | S1 | JSON pending 在 2 副本滚动升级被旧 pod 视为脏值覆盖/重置 TTL → 可能 11006 身份丢失 | C2 决策/§5/§3.1.2 写明该窗口与部署建议；比较独立侧键（旧 pod 兼容但第 2 新键）；用户裁决接受 JSON + 文档登记；测试模拟旧解析器覆盖语义。 |
| H4 | 高 | S2 | C5-B 若启用 `local_fail:` 未同步两处 SQL 守卫/候选过滤会双付 | 用户选 C5-A（统一 `cas_miss` 前缀），两处 SQL 不变；方案 B 标注需同步（未采用）。 |
| H5 | 高 | S2 | inline 守卫/循环过滤不是硬保证（marker 写与 claim 非原子、marker 写失败、恢复后无标记 rejecting） | §5/D9 改为「best-effort 降低确定双付」并逐项登记残余；guard 读失败不 rb 说明；`SELECT_REJECTING_SQL`/守卫不变。 |
| H6 | 高 | S3 | C8 TTL 24h < refresh 7d 旧设备过期后可抢回 | 用户裁决 C8 TTL 7d（= refresh 生命周期）；§5 写明过期后密码/refresh 窗口残余与无清除手柄。 |
| H7 | 高 | S1 | 首次快照可能固化冷启/未 apply 的 grant=0 | 用户裁决 C2「apply 前冻结」：`grant=0` 或 bind/apply 前失败不冻结，重试取当前配置；仅首次即将 apply 前冻结（KEEPTTL/PTTL 保留 TTL）；测试覆盖冷启 0→配置就绪、bind 失败后配置变更。 |
| M1 | 中 | S1 | C1 常量重复/落败分支未计 already_bound/冻结代理边界表述 | 复用 `BIND_AGENT_SELECT_FOR_UPDATE_SQL` 并补计 `already_bound`；§2.1/D1/§5 写明冻结代理/并发 active 码边界。 |
| M2 | 中 | S1 | spec 草稿伪代码冲突（未定义变量/旧导出去留/失败返回） | 已定稿 D2/§3.1.2：移除 `acquirePendingUserId`、`acquirePendingRegistration` 返回 `{userId,grant,storedValue}`、fail-open 同一 fresh UUID、明确冻结脚本与 TTL 语义。 |
| M3 | 中 | S1 | 孤儿方案误称 user/currency 分库；SQL 未具体化/未过滤 robot | 更正同库；D3/§1.1 写具体 LEFT JOIN SQL 并加 `owner_type='user'`；写入手顺。 |
| M4 | 中 | S2 | C4 最坏延迟应为 ~1.2s 非 400ms | §0.1/§2.1/D4/§6 修正为约 +1.2s 并纳入测试预算。 |
| M5 | 中 | S2 | reject 守卫应扩展 `SELECT_REFUND_TARGET_SQL` 而非新增查询；既有守卫用例必红；guard 读失败语义 | 采用扩展既有 SQL 投影 `last_error`（pinned 迁移）；§3.2.4 写明 guard 读失败不 rb 与竞态残余；§4.2 迁移守卫用例并补 cas_miss 二次写守卫测试。 |
| M6 | 中 | S2 | per-row 隔离吞系统错/缺轮级摘要；`replayUnknown` 摘要写失败重复重放；scan 注释 | D10/§3.2.5：catch 全行 + error 日志带 phase/refund_no，轮末刷新；§5 登记系统性错误日志发现与重复幂等重放；同步 scan.service 注释。 |
| M7 | 中 | S2 | CAS 写超时但已提交且 readStatus 失败可能给 refunded 行写 cas_miss 假阳性；`approved+cas_miss` 无持续 gauge；replayUnknown 日志措辞 | §5 登记假阳性（runbook 先看 status）；runbook 覆盖 approved+cas_miss 仅靠一次告警+SQL；§3.2.5 修日志措辞。 |
| M8 | 中 | S2 | C5-A 扩写告警需保留既有 verify-monitoring needles 并增 phase 谓词 | §0/§2/D5/§3.2.6/§4.2 列出保留 needles 与新增 phase/20 MINUTE/不自动重放 谓词；记录 checks。 |
| M9 | 中 | S3 | 标记写位置（事务内 vs 提交后）未定稿 | 用户裁决 C8 + 采纳审查建议：提交后 SET→DEL→publish；失败各自 warn；§5 登记提交失败/提交后窗口。 |
| M10 | 中 | S3 | 网关 binding 键优先的 COMMIT→DEL / DEL 失败窗口、错误日志 key 不准 | §3.3.1 gateway 错误日志按实际 key；§5 登记两窗口与 DEL+writeThrough 双失败残余。 |
| M11 | 中 | S3 | 开关关闭时 unbind 仍写 marker 导致 REST 放行/WS 拒连不一致 | D11：`DeviceBindingsService` 注入 `ConfigCacheService`，仅开关开时写 marker；§5 登记关闭开关不清既有键的残余。 |
| M12 | 中 | S3 | 原设备/唯一设备解绑后 7d 11005、无 admin 清除、重复解绑只拦最近设备 | §3.3.1/§5/D11 写明行为与 runbook（等待 TTL/新设备/重置密码）；补测试。 |
| M13 | 中 | S3 | 既有测试精确 payload/`socketUsers` 断言与 fakeRedis 缺 get 漏列 | §0 S3-5/§4.3 逐条列出（session-revocation、device-bindings、risk-admin、proxy）；`iat` 缺省不写键；fakeRedis 补 get。 |
| M14 | 中 | S3 | `at` 校验需防秒/0；捕获时点应提前 | D12/§3.3.2：`at >= 1e12` 安全整数校验；发布前（post-commit Redis 操作前）捕获 `Date.now()`；测试 at=0/秒级。 |
| M15 | 中 | S3 | `risk_actions` 备选比较不公 | §2.1 补优点（同事务原子、无新键）与索引查询成本；保留为备选。 |
| M16 | 中 | 跨片 | 「不做」条款与已裁决语义变更冲突 | 头部/§1.2 加「除已裁决项」，并在决策表明确范围。 |
| L1 | 低 | S1 | metric 断言需 delta；fake DB 需区分快照/当前读 | §4.1 明确 metric delta helper 与 `snapshotBlindOwner`。 |
| L2 | 低 | S1 | 「彻底消除 14002」表述过满 | 改为关闭新路径/正常重试 14002；保留 legacy/滚动/冻结失败边界。 |
| L3 | 低 | S1 | 文档措辞漂移点（design 键值类型/signupGrant 时机/头注/旧 spec/ledger） | D3/§1.1/§7 列入更新清单。 |
| L4 | 低 | S2 | 穷尽日志模板未定稿 | D8/§3.2.3 固定模板子串与 `state=approved(claimed)`。 |
| L5 | 低 | S2 | 长单号截断可能截掉 phase/state | §3.2.2/§5/runbook：短单号 note 含 phase/state，超长以日志 `phase=` 为准；截断≤255 断言保留。 |
| L6 | 低 | S3 | parser 对其他 reason 带 at 丢弃的前向兼容、banned 不重查旗、旧网关忽略 | §5 登记三点；保留严格拒绝。 |
| L7 | 低 | 流程 | spec 缺决策表/审查记录 | 本文 §2.2 D1–D12 + §8；plan 另附计划审查记录。 |
| L8 | 低 | 验证 | 命令/静态闸清单收敛 | §6 统一 `npm -C <pkg>`（无 pnpm 环境），列全量静态闸含 ledger-counts/verify-monitoring。 |

### 代码审查记录（2027-01-02，独立 reviewer，范围 `73ae7ec..884c676` + Task 11 Minor 修复）

结论：**Critical 0 / Important 0 / Minor 7（M1–M7）**；全部 Minor 已于 Task 11 处置并补测：

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| M1 | Minor | `auth.service.test.ts`「冻结不续期」用例首次 bind 抛错（未 freeze），名实不符 | 改写为「冻结后 TTL 自首次写入起算」：首次 bind+apply 成功+create 失败（已冻结 JSON grant:100，断言 expiresAt 为首写+TTL），推进 TTL+1 后新 ownerId/新键并成功清键。 |
| M2 | Minor | `risk-admin.test.ts` 三处 `Date.now` spy 未 restore 泄漏固定时间且缩进丢失 | 文件顶层新增 `afterEach(() => vi.restoreAllMocks())`；修正插入行缩进。 |
| M3 | Minor | 审计 INSERT 失败回滚用例未断言零 `risk:unbind` SET | 补 `set risk:unbind:u-A` 未发生断言。 |
| M4 | Minor | 注释与新语义矛盾（DeviceBindingsService「不读配置」/unbind JSDoc、proxy 握手闸三态、gateway.controller 解绑注释） | 同步为开关门控写标记、7d 拒绝/残余、binding 优先+unbind key 四态与残余。 |
| M5 | Minor | 注释与新时序矛盾（auth.service 注册 JSDoc / config-cache signupGrant 快照说明） | 更新为 bind 成功后读、已冻结沿用快照、首次即将 apply 前冻结。 |
| M6 | Minor | replayUnknown 渠道结论日志在摘要写之后（写失败时结论缺失）；缺 replayUnknown 抛错/CAS 失败、guard 读失败补测；M3 用例未用 fake timers | 日志提前到摘要写前；补 3 条测试（channel 抛错刷新 unknown、CAS 写失败落 cas_miss、reject guard 读失败零 rb 留 rejecting）；M3 用例改 fake timers。 |
| M7 | Minor | proxy 测试「无 at 全踢」未直测带 iat 连接 + 无 at | 补两连接（含新 iat）`kickUserForRevocation` 无 at 全踢断言。 |

核实通过项：S1 当前读三态/计数/锁序、pending JSON/冻结/legacy/冷启/TTL/clear、无 14002/双发/双绑回归；S2 sendRefund 全分支/重试/观测/守卫、refundAtChannel 两异常出口/日志模板、三循环隔离、pinned SQL/既有断言判别力、告警 46/43 与 345 checks；S3 DI 装配/标记开关门控与顺序/闸门 fail-open、事件 at 捕获与 parser 严格性/iat 缺省不写键过滤边界、protocol/client 零改动；无越界/无弱化断言/提交 attribution 齐全。

### 计划/执行记录

实现计划与计划审查记录见 `docs/superpowers/plans/2027-01-02-batch13-registration-retry-local-fail-unbind-reclaim.md`；Task 1–10 独立提交，Task 11 修复审查发现，Task 12 全量验证结果记录于该计划执行状态。

> **【2027-01-02 第十四批注记 · 解绑标记管理手柄】**新增管理详情只读 `unbindMarker`（旧设备+剩余 TTL）与 `DELETE /api/admin/risk/users/:userId/device-unbind-marker`（policy P-r6 严格单段 super_admin|operator；只 DEL `risk:unbind:{userId}`、不删绑行/不动 `risk:binding`/不动令牌/不 revokeAll；无标记幂等 200 no-op 不审计，有标记先写 `risk_actions(unbind_clear,{previousDeviceId,readFailed})` 审计后 DEL，DEL 失败 warn 仍 200；审计动作全集/下拉/文档同步）；原「无 admin 清除手柄」残余关闭，滚动升级旧网关/旧 user-service 窗口与审计/DEL 非原子残余登记；详见 `2027-01-02-batch14-refund-reconcile-unbind-marker-orphan-pending-design.md`。

> **【2027-01-02 第十四批注记 · pending 侧车键 + 孤儿只读对账】**第十四批将 pending 主键回归纯 UUID 并把 grant 快照迁到侧车 `register:pending:grant:{hash}`（2-key Lua；兼容 legacy JSON；旧 pod 兼容主窗口关闭，旧 pod 不读侧车/只删主键残留残余登记）；孤儿绑定/钱包新增管理面只读 `GET /api/admin/wallet/reconcile/orphans[.csv]`（15 分钟在途时窗、`owner_type='user'`、limit≤200、只读不清理/不改资金）。详见 `2027-01-02-batch14-refund-reconcile-unbind-marker-orphan-pending-design.md`。

**【2027-01-03 第十五批注记】**（1）退款：`unknown:` 行驳回须显式确认（`confirmUnknownRisk:true` + 非空 `note`，否则 409/15009 或 400，行保持原态；确认后 confirmed claim 仍排除 cas_miss + inline rb；rb 失败覆盖 unknown 标记并进循环⑦）；`refreshRefundGauges` 调用点安全包容错（已提交结果/扫描后续循环不受影响，下轮纠正；告警可能假阴性）；`payment_refund_unreconciled` 增 `rejected_cas_miss`/`rejected_unknown`/`approved_unknown_stale`（规则仍 47 条 = 44 类）；不新增人工终态手柄/不自动重退/不自动回滚渠道事实/不自动改本地态。（2）设备解绑标记：单段 Lua 原子读（`READ_UNBIND_MARKER_LUA`；空串/失败语义保持）；清除审计 detail 增 `outcome`（attempted/cleared/del_failed；INSERT→DEL→UPDATE by insertId；失败 warn 保留 attempted；响应仍 200 `{ok:true}`）。（3）孤儿只读对账端点 `GET /api/admin/wallet/reconcile/orphans[.csv]` 权限收窄 `super_admin|operator|finance`（policy P-w1；viewer 403；UI 门面；旧网关滚动窗口残余登记）；面板/导出维持只读，CSV 同 query limit=50 非全量。（4）pending：`freezePendingGrant` 异常有限重试（[100,300]ms≤3 次/不阻断/失败 warn）；legacy JSON 主键经 `NORMALIZE_LEGACY_PENDING_LUA` 归一回纯 UUID（先侧车后主键、保留 TTL、grant:null 保留既有侧车、0/异常重读当前值、旧 pod 兼容矩阵）；旧 pod 滚动按实际 maxUnavailable:0/maxSurge:1 重叠窗口文档化。详见 `2027-01-03-batch15-refund-unknown-reconcile-unbind-audit-orphan-pending-design.md`。
