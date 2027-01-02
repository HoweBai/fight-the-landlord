# 第十二批（非增长）：注册邀请码跨 RPC 幂等 / 支付退款 CAS 失手对账化 / 设备解绑旧连接收敛设计（2027-01-01）

> 批次：第十二批（非增长），三片独立收口：
> S1 注册邀请码跨 RPC 幂等/补偿（user-service + currency-service）；
> S2 支付退款 CAS 失手/未知结果残余对账化（payment-service + 监控/文档）；
> S3 设备解绑/风控动作后旧连接收敛（user-service + api-gateway + docs）。
> 基线 `dev` = `9e739f5`（第十一批「续期条件 Lua / 签发会话对原子化 / 结算残差告警」已完成；工作区干净；领先 `origin/dev`，未推送/未部署）。
> 流程：`docs/dev-process.md`（需求 → spec → 设计对抗审查 → 修订 → plan → 计划对抗审查 → TDD → 代码审查 → 全量验证 → 交付报告）。
> 默认**不做**：新配置键、协议字段/错误码、DB 迁移、新 RPC、新 Redis 键/pub-sub 频道、成长类功能、admin/客户端/conformance 被测实现改动（除非下方决策点获用户明确裁决；S2 若加告警仅同步规则计数/名集断言）。不改资金算法/渠道协议、不自动重退或回滚外部渠道事实、不弱化既有 unknown/72h 重放/人工面语义；不改既有 ban/unban/logout/改密重置踢线语义与协议。

## 0. 背景与现状核对（以仓库实际代码为准）

### S1 注册邀请码跨 RPC 幂等残余（2026-11-03 代理邀请码 spec §6 H3，高风险）

1. `packages/user-service/src/auth/auth.service.ts#registerLocked`（`:149-237`）顺序：
   `findByPhone` 预检 → `userId = randomUUID()` → 必填空码拒绝（`agentInviteEnabled && agentInviteRequired`）→ 非空 `inviteCode` 调 `currencyClient.agentBind({ ownerId: userId, code, phone, source:'signup' })` → `grant > 0` 调 `currency.apply({ actionId: 'signup:' + userId, source:'signup_grant', entries:[{ownerId:userId,delta:grant}], refId:userId })` → `usersRepo.create({ id: userId, ... })` → 设备绑定闸 → `issue(user)`。
   `agentBind` 失败（业务 11006 原样；其他业务码/传输故障 ⇒ 10007/503，日志 warn）；`apply` 失败 ⇒ 10007/503；`usersRepo.create` 失败 ⇒ 原样抛（db 指标）。
2. `packages/currency-service/src/agent/agent-bindings.service.ts#bindFromSignup`（`:83-181`）单事务：
   开关/快照检查（`settings_disabled` / `config_unavailable` / `invite_disabled` ⇒ `ignored` + reason）→ `invite.resolve(code)`（不存在 ⇒ 11006 `邀请码无效`）→ **按 `ownerId` 幂等预检** `SELECT agent_id FROM agent_bindings WHERE owner_id=?`：同代理 ⇒ `already_bound`（**先于**码状态/代理状态校验，且不消费新码）；异代理 ⇒ 11006 `邀请码无效` → 锁代理行复核 active → 锁码行复核状态（`used` ⇒ 11006 `邀请码已被使用`；非 active ⇒ 11006 `邀请码无效`）→ `UPDATE agent_invite_codes SET status='used', used_by=?, used_at=NOW(3) WHERE code=? AND status='active'` → `INSERT IGNORE agent_bindings` → history → 指标 `agent_invite_consumed_total{result}`（`bound|already_bound|used|invalid`）。
3. **根因**：`agentBind` 已按同一 `ownerId` 幂等，但 user-service **每次注册生成新 `randomUUID`**。因此：
   - bind RPC 已提交但响应丢失/超时 ⇒ 码已 `used`、旧 `ownerId` 已有绑定行；用户重试（同手机号 + 同码）得到新 `ownerId` ⇒ `resolve` 命中 `used` 且新 `ownerId` 无绑定 ⇒ `11006 邀请码已被使用`；
   - bind 成功后 `grant apply` 失败或响应丢失 ⇒ 旧 userId 可能已有孤儿钱包/赠币（`signup:<oldId>` 已入账）且码已烧；重试新 userId ⇒ 再发一次赠币到新孤儿钱包，用户仍可能失败；
   - 重试成功后 `usersRepo.create` 用新 userId ⇒ 旧孤儿绑定与旧孤儿钱包永久无用户行（uuid 永不复用）；管理员可单码撤销/补发/rotate + 绑定解绑，但无自动闭环。
4. 相关测试/契约：`packages/user-service/test/auth.service.test.ts`（注册顺序、11006/10007、`ignored/already_bound`、手机号锁、grant 幂等链路）；`packages/currency-service/test/agent-bindings.test.ts`、`agent-bind.rpc.test.ts`；`tools/conformance/src/slices/slice-32-agent.ts`（同码第二次注册**不同手机号** ⇒ 400/11006「已被使用」；并发同码不同手机号恰一人成功；rotate 旧码 ⇒ 无效；冻结代理码 ⇒ 11006）。现有错误语义 `11006/11004/10007/10006` 与 `agent_invite_consumed_total`/`user_registration_failures_total` 指标口径必须保持。

### S1 孤儿绑定/孤儿钱包处置口径（现状）

- 孤儿绑定：无对应 `users` 行的 `agent_bindings.owner_id`；管理员现有 `POST /api/admin/agents/unbind`（`AgentBindingsService.unbind`）可删行并写 history/audit，但管理面看到的是 `ownerId`/手机号掩码，无自动识别或清理扫描。
- 孤儿钱包：`currency_accounts` 中 ownerId 无 user 行（且可能有 `signup_grant` 流水）。
- 本批默认**登记接受**（不新增清理扫描/告警/自动回滚资金）；通过待完成注册 userId 幂等让「重试」场景收敛为一致数据，管理员既有解绑 + 单码撤销/rotate/补发手柄保持；若用户裁决要求自动对账/清理，另立片。

### S2 支付退款 CAS 失手残余（`packages/payment-service/src/refund/refund.service.ts`）

1. `sendRefund`（`:442-461`）：渠道 `channel.refund` 成功 ⇒ `UPDATE payment_refunds SET status='refunded', channel_refund_no=?, refunded_at=NOW(3) WHERE refund_no=? AND status='approved'`；`affectedRows=0`：
   - `readStatus(no) === 'refunded'` ⇒ 视为幂等成功（不写 `last_error`、不告警）；
   - 否则（他方已处置为 `rejecting`/`rejected` 等）⇒ **不误置状态**，`UPDATE payment_refunds SET last_error=? WHERE refund_no=?` 写入 `渠道退款已成功（channel_refund_no=<no|'null'>）但本地行已被处置为 <current>——需人工对账`（无守卫共用 `REFUND_ROLLBACK_LAST_ERROR_SQL`），`logger.error('🔴 退款 <no> CAS 失手：...')`，返回实际态。
2. **风险形态**：若行已被并发驳回并回滚落账为 `rejected`（`active_slot=NULL`、`refund_rb` 已把金币退回用户），渠道又实际退款成功 ⇒ **玩家既拿回金币又收到退款（双付资损）**，且槽已释放可再次申请退款（渠道侧同单全额已退通常会拒，但本地仍可产生新单）；若行停留 `rejecting`（回滚失败/未知），后续 `rollbackRecovery` 的 `REFUND_ROLLBACK_LAST_ERROR_SQL` 会**覆盖** `last_error` 中的 CAS 线索（若回滚失败），且若回滚锚实际已落账（未知转成功）再切态会双付。
3. **观测/对账入口审计**：
   - 指标 `payment_refund_total{result}` 仅 `applied/approved/rejected/channel_fail` 四值（`metrics/payment.metrics.ts:126-139`），CAS 失手无计数；
   - 告警 `deploy/monitoring/prometheus/rules/ftl-alerts.yml` 当前 **45 条 = 42 类**，支付 5 条（`PaymentFundOpStalled/PaymentNotifyBadSignSpike/WithdrawBacklog/PaymentLateNotifyReopen/PaymentReconcileDiff`），**无 CAS 失手告警**；
   - 管理面退款视图/详情/CSV（`admin-pay.controller.ts:120-126, 383-392`、`protocol AdminPayRefundRow`）**不返回 `last_error`**、`channel_refund_no`；玩家侧 `mine` 亦不返回；
   - `docs/ops/first-deploy.md:1608-1612` 已有「退款审批已知形态」：带 `unknown:` 或 `last_error` 留渠道单号的退款单驳回前先核渠道后台；无 CAS 失手 SQL/检索/告警 runbook；
   - `unknown:` 重放循环 ⑧：`SELECT … WHERE status='approved' AND last_error LIKE 'unknown:%' AND reviewed_at > NOW(3) - INTERVAL 72 HOUR`（`:671-672`），72h 边界为严格 `>`；重放命中 CAS 失手时走 `sendRefund` 同一分支（`:399-401`）。
   - 固化引用：`scripts/verify-monitoring.mjs`（`EXPECTED_ALERTS`/`ALERT_PREDICATES`/`GLOBAL_ALERTS`/头注 45 条 = 42 类/结构断言）、`tools/conformance/src/slices/slice-16-monitoring.ts`（`EXPECTED_RULES` + promtool 计数）、`slice-18-gold-room.ts:25,1634`、`slice-24-ads-relief.ts:26,691,728,731`（均 45）；`docs/superpowers/specs/2026-10-05-payment-spec.md` §2.6（10 指标 / 5 告警）、`-design.md` §? (10 指标 + 5 告警)、`docs/design.md` §7.7；`docs/superpowers/plans/2026-10-05-post-payment-handoff.md:34`。

### S3 设备解绑后旧连接收敛（`packages/user-service/src/risk/device-bindings.service.ts#unbind`，`:116-142`）

1. `unbind` 事务内「锁读绑定行（无行 ⇒ `DomainError(11004)`）→ `DELETE user_device_bindings` → 写 `risk_actions(device_unbind, detail={previousDeviceId})`」；COMMIT 后 `redis.del('risk:binding:{userId}')`（失败只 warn）。**不踢旧 socket**（`admin-risk.controller.ts:333`、`device-bindings.service.ts:114` 注释登记残余）。
2. 既有踢线设施：
   - `packages/user-service/src/auth/session-revocation.ts`：频道 `session:revoked`，`publishSessionRevoked(redis,userId,reason,logger,version?)`（`password_changed/password_reset/banned`）、`publishSessionLogout(redis,userId,jti,logger,sid?)`（`{userId,reason:'logout',jti,sid?}`）；发布失败只 warn 不抛。
   - `packages/api-gateway/src/gateway/session-revocation.subscriber.ts#parseSessionRevocationEvent`：严格解析 4 值 `password_changed/password_reset/banned/logout`；非 logout 拒绝 `jti`/`sid`，允许可选非负整数 `version`；`logout` 要求非空 `jti`、拒绝 `version`、可选非空 `sid`。
   - `packages/api-gateway/src/gateway/proxy.gateway.ts#kickUserForRevocation`（`:864-939`）：`banned` ⇒ `{11003, '用户已被封禁', reason:'banned'}` 全踢；`logout` ⇒ `{10004, '已退出登录', reason:'logout'}` 仅踢 `meta.jti===event.jti` 或 sid 相等的本地连接；其余（`password_changed/password_reset`）⇒ `{10004, '登录状态已失效，请重新登录', reason:'revoked'}`，事件带 version 时只踢 `meta.ver < version`（元数据缺失视为旧连接），**无 version 时全踢该 userId 本地连接**。匹配后 emit `system.error`、`dropPeer`、unindex、25ms 宽限 `disconnect(true)`。
   - 客户端 `apps/client/src/net/session.ts:262` + `useGameSession.ts:415-431`：`system.error.payload.reason` 为 `revoked|banned|logout` 时回调 `onSessionKicked`：`logout` 静默清场；`revoked` ⇒ `TOKEN_EXPIRED` 文案「登录状态已失效，请重新登录」并清本地会话/销毁 WS/回登录页；`banned` ⇒ `USER_BANNED` 文案。protocol `messages.ts:139-145`/`validate.ts:1452-1456` 只允许三值。
3. 其他风险动作审计（不扩大解释，默认维持现状参 §2.4 表）：
   - `ban`：DB status + `risk:banned` 旗 + 发布 `banned` 踢线（既有）；
   - `unban`：DB active + 删旗，不发布（既有）；
   - `throttle`/`unthrottle`：`risk:limit` 限流旗增删（限速而非会话失效，不踢线）；
   - `dismiss`：仅审核条目态，不改变会话；
   - 账号安全改密/重置：已发布 `password_changed`/`password_reset` 带新版本踢旧连接；
   - 设备解绑：唯一未接踢线的会话相关风险动作。

---

## 0.1 决策点（用户 2027-01-01 已裁决）

| # | 片 | 决策点 | 用户裁决（2027-01-01） |
|---|---|---|---|
| **U1** | S1 | 是否允许 user-service **新增一个 Redis 键** `register:pending:{sha256(phone.trim())}`（短 TTL，值 = 待完成注册的 userId）来实现跨 RPC 重试幂等 | **裁决：允许（方案 ①：pending userId）**。不改协议/DB/RPC/客户端；利用 currency 既有 `already_bound` 幂等预检 + `apply actionId=signup:<userId>` 幂等。 |
| **U2** | S1 | 待完成注册 userId 的**保留期限（TTL）**与重试语义 | **裁决：10 分钟**（`PX 600000`，**自首次写入起算，GET 复用不续期**）。覆盖用户立刻重试窗口；超时后新 userId ⇒ 同码仍 11006「已被使用」，保留既有管理员兜底。 |
| **U8** | S1 | 设计审查追加：pending userId 是否扩展到**所有注册路径**（含无邀请码重试；关闭「带码失败→无码重试」双发赠币/孤儿钱包）；孤儿绑定/孤儿钱包是否自动清理/告警 | **裁决：扩展到所有注册 + 孤儿登记接受**。每次注册（有/无邀请码）都在 bind/grant/落库前取/建 pending userId，建用户成功后按值删；带码失败后无码重试复用同 userId（同 `actionId` replay 不重发赠币，且保留前次绑定归属）。孤儿绑定/孤儿钱包不新增自动清理/对账告警，仍由管理员解绑 + 新码（rotate/补发）兜底；保留 TTL 外/改码/配置变更/无自动清理残余。 |
| **U3** | S2 | CAS 失手从「仅 error 日志 + `last_error` 文案」升级为哪种对账化？是否允许新增指标值/告警规则并同步规则计数（`45 条 = 42 类` → `46 条 = 43 类`，`verify-monitoring` + `slice-16/18/24` + 文档） | **裁决：复用 `payment_refund_total` 增 `result="cas_miss"` 计数 + 新告警 `PaymentRefundCasMiss`（critical；`increase(payment_refund_total{result="cas_miss"}[10m]) > 0`，全局无 `game_type`）**；`last_error` 用稳定前缀 `cas_miss:`；同步 §2.6 指标值/告警清单、全部规则计数闸与 first-deploy/design/spec/ledger/runbook；**不做自动补偿/自动重退/自动改本地态**。 |
| **U7** | S2 | 设计审查追加：CAS 失手时行处于 `rejecting`（回滚未落账/未知），循环⑦是否继续自动 `refund_rb`（会金币退回+渠道已退=确定双付） | **裁决：排除 cas_miss 行出自动回滚**。`SELECT_REJECTING_SQL` 过滤 `last_error IS NULL OR last_error NOT LIKE 'cas_miss:%'`：cas_miss 的 rejecting 行不再被循环⑦选为 rb 候选，保持 `rejecting` + 金币冻结 + 槽占用，转人工对账（runbook 禁止手工补 `refund_rb`，先核渠道与 `currency_ops`；不自动改态/不重退）。正常（非 cas_miss）rejecting 行自动回滚语义不变。已 `rejected` 的 cas_miss 行（rb 已回币+渠道已退=双付）人工登记/冻结同订单再申请。 |
| **U10** | S2 | 设计审查追加：是否把 `last_error`/`channel_refund_no` 暴露到管理退款视图/CSV | **裁决：不改管理面**。protocol/admin/静态闸/探针零改动；first-deploy 与告警 runbook 写明管理页不显示 `last_error`，用 payment-service 日志 `CAS 失手` 或 MySQL `WHERE last_error LIKE 'cas_miss:%'` 检索；不新增协议字段。 |
| **U4** | S3 | 设备解绑成功后**是否同时全量撤销该用户会话（`revokeAll`：删会话索引键 + 版本 +1，强制重登）**，还是**只踢 WS（不吊销令牌）** | **裁决：只踢 WS（不撤销令牌/不递增版本）**。旧连接即时断开（客户端按 `revoked` 清本地会话回登录页），不误伤令牌/新设备。 |
| **U5** | S3 | 设备解绑踢线的**原因/文案**：复用现有客户端可见 `system.error.payload.reason:'revoked'` + 文案「登录状态已失效，请重新登录」（protocol/client **零改动**；事件内部原因新增 `device_unbind` 由网关映射到既有 payload），还是新增客户端可见 reason/文案 | **裁决：复用 `revoked` 文案（protocol/client 零改动）**；`session:revoked` 事件新增内部 `reason:'device_unbind'`（user-service 发布、api-gateway 解析；两端各自声明并测试钉住），网关按既有非 banned/logout 分支踢该 user 本地全部连接。 |
| **U9** | S3 | 设计审查追加：解绑后旧设备持有效 refresh（客户端刷新恒带 deviceId）或密码可在下一次 refresh/登录静默首绑回旧设备（新设备反而 11005）——是否接受该既有设备绑定语义残余 | **裁决：接受并如实登记**。不改设备绑定首绑语义；runbook/first-deploy 写清：丢设备/盗号场景须耦合「客服重置密码（`revokeAll`）」或封禁；解绑后尽快让新设备登录/刷新避免旧端抢绑；U4 只踢 WS 不吊销令牌维持。 |
| U6 | S3 | 其他风险动作是否纳入踢线 | **默认维持：仅设备解绑**；`ban` 已有踢线、`unban/throttle/unthrottle/dismiss` 语义不涉及会话失效，保持现状。 |

## 1. 目标与范围

### 1.1 做（按 U1–U10 裁决）

| 片 | 内容 |
|---|---|
| S1 幂等收口 | user-service 新增 `src/auth/registration-pending.ts`（`REGISTER_PENDING_KEY_PREFIX`、`registerPendingKey`、`REGISTER_PENDING_TTL_MS = 600_000`、`acquirePendingUserId`、`clearPendingUserId`、共享 `COMPARE_AND_DELETE_LUA`）与 `AuthService.registerLocked` 接入：**每次注册**（有/无邀请码；在 `findByPhone` 预检与必填空码拒绝之后）都在 `agentBind`/`grant apply`/`usersRepo.create` 之前取「本手机号待完成注册 userId」（Redis `GET` 合法 UUID ⇒ 复用；缺失/非法 ⇒ 新 UUID `SET PX NX` 或脏值覆盖自愈；Redis 异常 fail-open 回退 `randomUUID`），`usersRepo.create` 成功后（设备闸之前）按值比对删除 pending 键（失败 warn；不改变响应/错误码/指标）；currency-service 不改行为（仅 `bindFromSignup` 幂等预检处补注释），补「码已 used/revoked + 同 ownerId 同代理 ⇒ already_bound 不消费码」与冲突/并发/开关契约测试。 |
| S1 测试 | `packages/user-service/test/registration-pending.test.ts`（新，直测助手全分支）+ `packages/user-service/test/auth.service.test.ts`（复用 fakeRedis）：bind 响应丢失重试、bind 后 grant 失败重试、grant 后 DB 落库失败重试均复用同一 ownerId；第二次 `agentBind` 模拟 `already_bound` 后成功；`apply` 同 `actionId=signup:<userId>` 不重复发币；**无码重试复用同一 userId**（含带码失败→无码重试）；pending 键 `PX NX`、sha256(phone) 键名、成功后删除、DB 失败保留、TTL 过期后新 UUID/旧码仍 11006、非 UUID 脏值自愈、Redis 异常 fail-open、必填空码先于 pending、ignored/already_bound 路径、不同手机号不共享、admin rotate/revoke 后 `already_bound` 兼容；既有手机锁/签发 eval 计数按脚本/键迁移（保留判别力）；`packages/currency-service/test/agent-bindings.test.ts` 补已用/已撤销/冻结代理 + 同 ownerId 同代理 ⇒ `already_bound`、异代理冲突、不同 ownerId `已被使用` 等；`tools/conformance` 仅静态/tsc（无 Docker 不跑真栈并登记）。 |
| S1 文档 | `docs/superpowers/specs/2026-11-03-agent-invite-required-single-use-design.md` §1 不做 / §6 风险与残余 / 审查记录 H3 注记（第十二批：重试幂等收口；保留 TTL 外/改码/配置变更/孤儿登记接受残余）；`docs/design.md` §7.2、§10.1（Redis 键表增 `register:pending` 行，注明 `register:phone` 锁同口径散列）；`docs/superpowers/plans/deviation-ledger.md`（追加第十二批 S1 注记）；`docs/ops/first-deploy.md` 无邀请码专节（不强行改）。 |
| S2 对账化 | `refund.service.ts`：`REFUND_CAS_MISS_MARKER = 'cas_miss:'`；CAS 失手非 `refunded` 分支**先** `paymentRefundTotal.labels('cas_miss').inc()` + error 日志（含 refund_no/channel_refund_no/current），**再** try/catch 写 `last_error`（`cas_miss: ` 前缀 + 原渠道单号/现状/人工对账文案，≤255；写失败只 warn 不改变返回实际态）；`refunded` 幂等分支不计不写；`REFUND_ROLLBACK_LAST_ERROR_SQL` 加守卫（不覆盖 `cas_miss:%`）；**`SELECT_REJECTING_SQL` 增过滤排除 `cas_miss:%`（U7：停自动回滚转人工）**；`ftl-alerts.yml` 新增 `PaymentRefundCasMiss`（U3）；同步 `scripts/verify-monitoring.mjs`、`slice-16/18/24` 规则计数/名集（45→46、42→43）与 `07-payment` 面板标题；更新 payment spec/design、`docs/design.md` §7.7、`docs/ops/first-deploy.md` 告警清单（:1350 段）+ 退款对账 SQL/处置手顺、台账。 |
| S2 测试 | `refund-state.test.ts`：CAS 失手（`rejected`/`rejecting`/`refunded` 及幂等）断言 `cas_miss:` 标记/渠道单号/实际态/不误置、`cas_miss` 计数恰 1、`refunded` 幂等不计不写；CAS 失手写 `last_error` 抛错仍计 `cas_miss`/仍 error 日志/仍返回实际态；`rejecting+cas_miss` 行不出现在循环⑦候选、rb 不被自动重放（`apply` 零调用、状态/rejecting/槽/金币不变、标记保留、PaymentFundOpStalled 仍计），正常 rejecting 行仍自动回滚；CAS 标记不被后续 rb 写覆盖（守卫 SQL 与行为）；`unknown:` 72h 严格边界（恰 72h 排除、差 1ms 内包含、超 1ms 排除）与重放 CAS 失手（计 `cas_miss`、不误置、标记落库）；长渠道单号截断 ≤255；日志无敏感信息；既有全部 refund-state 用例保持绿且断言不弱化（同步 pinned SQL 全文）；`verify-monitoring.mjs` 检查数记录；`tools/conformance` test/lint（纯函数/tsc，无真栈登记；45/46 残留人工 grep 自检）。 |
| S3 解绑踢线 | `session-revocation.ts` 新增 `'device_unbind'` 事件原因与 `publishDeviceUnbindKicked(redis, userId, logger)`（载荷 `{userId, reason:'device_unbind'}`，无 version/jti/sid；失败只 warn）；`DeviceBindingsService.unbind` COMMIT 后 DEL `risk:binding:{userId}`（失败仍继续，warn）之后发布踢线事件（不改变 404/审计/事务语义）；api-gateway `session-revocation.subscriber.ts` 解析 `device_unbind`（拒绝 version/jti/sid）→ `proxy.gateway.ts#kickUserForRevocation` 按其既有非 banned/logout 分支以 `{code:10004, message:'登录状态已失效，请重新登录', reason:'revoked'}` 踢该 userId 本实例全部本地连接（版本过滤条件显式排除 `device_unbind`）；protocol/client 零改动；U4 不 revokeAll。 |
| S3 测试 | user-service `session-revocation.test.ts`（事件载荷/顺序/失败 warn）、`device-bindings.service.test.ts`（fakeRedis 补 publish；成功顺序 事务 SQL→DEL→publish、payload、DEL/publish 失败仅 warn、404 不发布、事务失败不 DEL/不发布）、`risk-admin.test.ts`（HTTP 成功/404/回滚/publish 失败 200 的 Redis 调用与日志断言）；api-gateway `session-revocation.subscriber.test.ts`（解析合法/非法 payload、消息分发）、`proxy.gateway.test.ts`（`device_unbind` 踢同用户多 sid/多连接、其他用户不受影响、payload 码/文案/reason、无版本过滤（含直接调用带 version 仍全踢）、25ms 断开、无本地连接返回 0 不报错）；protocol/client 零改动。 |
| S3 文档 | `docs/design.md` §5.1（事件 reason/载荷/残余）、§7.1（网关解析与踢线）、§7.2（设备解绑发布点）、§10.1（`session:revoked` 载荷）；`docs/ops/emergency-playbook.md`（风控误杀/解绑行与说明：解绑后旧 WS 以 `revoked` 文案踢断；不吊销令牌；旧设备 refresh/密码可静默首绑抢回、丢设备需重置密码/封禁；迟到事件可能误踢新会话）；`docs/ops/first-deploy.md`（安全/风控处置说明）；台账与旧 spec 注记（`2026-12-31-account-security-design.md` §5 残余 1、`2026-12-31-session-sid-family-design.md` §5/D10、`2026-12-31-session-revocation-realtime-design.md` §5）；代码注释 `device-bindings.service.ts`/`admin-risk.controller.ts`/`gateway.controller.ts`（如提及「不踢旧 socket」）/`proxy.gateway.ts`。 |

### 1.2 不做

- 不新增配置键、协议错误码/字段、DB 迁移、新 RPC、pub/sub 频道、成长类功能（除 U1/U8 批准的 `register:pending:*` Redis 键、U3 批准的 `payment_refund_total{result="cas_miss"}` 值 + `PaymentRefundCasMiss` 告警及规则计数同步）。
- 不改资金算法/渠道协议/钱包/退款状态机迁移/退款金额计算；不自动重退、不自动回滚外部渠道事实、不自动改本地 `rejected/rejecting` 行状态；不改 `unknown:` 72h 重放语义与 `channel_fail`/人工面既有断言；U7 仅让 cas_miss rejecting 行退出自动回滚候选（正常 rejecting 行语义不变）。
- 不改 `already_bound` 语义、11006/11004/10007/10006 错误码与文案、`agent_invite_consumed_total`/`user_registration_failures_total`/`payment_refund_total` 既有值口径、既有 `ban/unban/logout/改密重置` 踢线事件与协议。
- 不改 `throttle/unthrottle/dismiss/unban` 行为；不改 admin/客户端/conformance 被测实现（S2 仅同步规则计数/名集断言与面板标题，S3 protocol/client 零改动；U10 不改管理面读口）。
- 不推送、不部署、不打 tag、不合并 `master`。

## 2. 方案对比与决策

### 2.1 S1 跨 RPC 幂等/补偿方案

| 方案 | 内容 | 代价/风险 | 结论 |
|---|---|---|---|
| **①（采用，U1/U2/U8）：user-service 手机号维度待完成注册 userId（Redis pending 键）** | **所有注册路径**在 bind/grant/落库前从 `register:pending:{sha256(phone)}` 取同一 userId（缺失 `SET PX NX` 新 UUID；TTL 10 分钟自首次写入起算）；重试复用同一 ownerId ⇒ currency 既有 `already_bound`（同代理、不消费新码）或跳过 bind（无码重试）+ `apply actionId=signup:<userId>` 幂等（不重发赠币）+ `usersRepo.create` 同 id 补齐用户行；create 成功后按值删键。 | 需新增 1 个 Redis 键（U1 已批准）+ TTL（U2）；TTL 外残留同现状；改码重试命中异代理冲突 11006；Redis 故障 fail-open 回退现状；非邀请码注册多 1 读 1 写 NX 1 条件删（可接受）；不改协议/DB/RPC/客户端。 | **采用**：最小改动关闭「同手机号重试 11006 / 双发赠币 / 孤儿钱包」主残余（含带码→无码重试）；与既有幂等锚一致。 |
| ② 客户端/服务端注册请求幂等键（客户端提供 `requestId`） | `RegisterDto`/protocol 增字段，客户端生成并重试同 `requestId`；服务端存 `requestId→userId/结果`（Redis/DB），重试重放结果或续跑。 | 需改 protocol + 客户端 + 存储键/表；重放响应含令牌时的存储/生命周期/安全面（令牌泄露、过期、跨端）复杂；旧客户端无字段仍需兼容 → 仍要服务端兜底方案。 | 不采用（大改+重放令牌风险）；作为未来演进登记。 |
| ③ currency 侧 reserve/confirm 两阶段邀请码 | `agent_invite_codes` 增 `reserved`/`reserved_by`/`reserved_at`/过期释放；新增 reserve/confirm 两个 RPC；user-service reserve → grant → create user → confirm；过期扫描释放 reserve；管理撤销/rotate/列表/指标兼容。 | 需 DB 迁移 + 新 RPC/协议 + 扫描循环 + 全量管理面/代理端/指标/告警/测试迁移；仍需处理 confirm 响应丢失幂等、confirm 前用户已建/绑定的对账、reserve 与 rotate/冻结并发；本批范围过大。 | 不采用（另立片；若要求「放弃亦自动释码」再评估）。 |
| ④ 失败补偿 release/unbind RPC | bind 成功后若 grant/create 失败，user-service 调新 RPC 删绑定并把码 `used→active`（校验 `used_by===ownerId`）；重试场景靠补偿重试。 | 需新 RPC/协议；**bind 响应丢失时调用方不知道已提交，无法发起补偿**（核心 H3 场景仍失效）；补偿自身超时/失败/乱序；误释放已确认码风险（并发/新用户已建）；不能解决双发赠币（仍可新 id 重试）。 | 不采用（不单靠补偿；不解决响应丢失根因）。 |
| ⑤ 其他更小改动 | (a) 确定性 userId = HMAC(secret, phone/phone+code) UUID（无需新键）；(b) 仅改顺序/观测/文档。 | (a) 永久身份映射：首次绑定后改码永久卡死、账号删除后 id 复用、耦合 JWT_SECRET 轮换；仍无法处理改码/多码/隐私边界。(b) 不改善 H3。 | 不采用。 |

### 2.2 S2 退款 CAS 失手对账化方案

| 方案 | 内容 | 代价/风险 | 结论 |
|---|---|---|---|
| **①（采用，U3/U7/U10）：稳定标记 + 既有计数器增 `cas_miss` 值 + 告警规则 + runbook + cas_miss rejecting 退出自动回滚** | `last_error` 以 `cas_miss:` 前缀（含渠道单号/实际态/人工对账，≤255）；`payment_refund_total{result="cas_miss"}` 每次 CAS 失手（非 refunded 幂等）恰 +1（**先计数/日志后写 DB**）；新增 `PaymentRefundCasMiss`（critical，全局 `increase(...[10m]) > 0`）；`SELECT_REJECTING_SQL` 排除 `cas_miss:%`（U7 停自动 rb 转人工，避免确定双付）；`REFUND_ROLLBACK_LAST_ERROR_SQL` 守卫保留 CAS 线索；同步规则计数 45→46/42→43 与 verify-monitoring/slice-16/18/24、手册/规格/设计/设计文档/台账；管理面不改（U10，runbook 走日志/SQL）。不自动重退/改状态。 | 需用户批准新指标值+新告警+规则计数同步（已批准 U3）；`ftl-alerts.yml`/conformance 计数/verify-monitoring/文档多点同步（已审计清单）；真实 promtool 由权威轮；alert 全局无 refund_no 标签（runbook 指到日志/SQL 取单号）；管理页不显示 last_error（U10 登记）。 | **采用**：单次即 critical 可发现的资金事故面；复用既有 counter 最小；保留全部既有 unknown/72h/人工语义；U7 避免自动回滚造成确定双付。 |
| ② 新增独立指标 `payment_refund_cas_miss_total` + 告警 | 与 ① 同告警/计数同步，但新增独立 counter。 | 多一条指标名（payment 指标 10→11）需同步指标清单/看板/文档；与既有退款生命周期计数分离；改动面更大。 | 不采用（U3 选复用 counter）。 |
| ③ 仅加强结构化线索/查询/runbook/测试（不新增指标/告警/规则计数） | `cas_miss:` 标记 + rb 守卫 + first-deploy SQL/手顺 + 日志/测试；不加告警。 | 无自动告警，依赖人工 SQL/日志发现；「对账化」不完整；风险双付可能长期未察觉。 | 不采用（U3 选告警）。 |
| ④ 计入既有 `payment_reconcile_diff` 日自检 | 日自检把 CAS 失手行纳入 diff（复用 `PaymentReconcileDiff` critical 告警）。 | 改既有指标 §2.6 定义与口径（三项和变四项）；日级延迟（最迟 24h）；且日自检失败不擦旧值等语义需重估；评审成本高。 | 不采用。 |
| ⑤ 自动补偿/再收敛 | 渠道成功但本地已 rejected ⇒ 自动把状态改回 refunded/重新扣回金币；或对 rejecting 行自动推进。 | 会与外部渠道事实/本地资金台账冲突：rejected 时 `refund_rb` 已回币，改态不回币 = 双付；重扣可能余额不足；rejecting 时 rb 未知可能已落账；违反「不改资金算法/不自动重退或回滚外部渠道事实」。 | **不做**（人工对账后由财务按既定手段处置；登记）。 |

### 2.3 S3 设备解绑踢线方案

| 方案 | 内容 | 代价/风险 | 结论 |
|---|---|---|---|
| **①（采用，U4/U5/U9）：仅踢 WS + 复用 `revoked` 文案** | 解绑提交后 DEL 缓存 + 发布 `session:revoked {userId, reason:'device_unbind'}`；网关解析后按既有 `revoked` 分支踢该用户本实例全部本地连接（`10004` + 「登录状态已失效，请重新登录」+ `reason:'revoked'`），客户端既有处理清本地回登录；不吊销令牌/不递增版本；protocol/client 零改动。 | **残余（U9 接受）**：旧设备持有效 refresh（客户端刷新恒带 deviceId）或密码可在解绑后的下一次 refresh/登录静默首绑回旧设备（`checkOrBind` 无行即首绑）⇒ 新设备反而 11005；解绑不保证迁移到新设备；迟到/重投事件可能误踢解绑后刚建连的新会话；多设备场景全踢；pub/sub at-most-once/发布失败只 warn；滚动升级旧网关忽略 `device_unbind`；仍只本地踢（每副本各自）。 | **采用**：最小改动关闭「旧连接活到下次重连」；与设备解绑语义（重置绑定）一致；不改 token/协议；丢设备场景须耦合重置密码/封禁（runbook 明确）。 |
| ② 仅踢 WS + 新增客户端可见 reason/新文案 | 同 ① 但 `system.error.payload.reason` 增 `device_unbind` + 新文案。 | 扩 protocol `messages/validate` + 客户端 `session.ts`/`useGameSession.ts` 文案与测试 + 旧客户端协议校验拒绝未知 reason（滚动升级残余）→ 扩面。 | 不采用（U5 选复用 revoked）。 |
| ③ `revokeAll` + 踢 WS（复用 `revoked`） | 解绑时先 `revokeAllSessions`（删索引内全部 `session:{jti}` + 版本 +1）再踢线（或事务内预撤销失败回滚 503）。 | 所有设备/会话强制重登；旧设备仍可用密码重新登录并可能抢绑（绑定闸首登静默首绑）；额外 Redis 失败分支（fail-closed 使解绑在 Redis 故障时不可用，或 post-commit 撤销失败造成断连不一致需文档）；影响面大于「解绑」语义。 | 不采用（U4 裁决只踢 WS）。 |
| ④ 其他风险动作（throttle/unthrottle/dismiss/unban）纳入踢线 | — | 限流/解封/关闭条目不代表会话失效，误踢会打断正常连接；扩大解释违背既有语义。 | 不做（U6 默认维持现状）。 |

### 2.4 决策表

| # | 片 | 决策 | 理由/边界 |
|---|---|---|---|
| **D1** | S1 | （U1/U2/U8）新增 `src/auth/registration-pending.ts`；键 `register:pending:{sha256(phone.trim())}`、值 = userId（UUID 字符串）、TTL `REGISTER_PENDING_TTL_MS = 600_000`（**自首次写入起算，GET 复用不续期**）；**所有注册路径**启用。`acquirePendingUserId`：`GET` 命中且为合法 UUID ⇒ 复用；未命中 ⇒ `SET key fresh PX TTL NX`（OK ⇒ fresh；竞败再 `GET` 合法 UUID ⇒ 用之，否则回退 fresh 不写）；命中非法脏值 ⇒ warn 并 `SET key fresh PX TTL` 覆盖自愈（非 CAS，登记极窄竞态）；任何 Redis 异常 ⇒ warn + 返回 `randomUUID()`（fail-open，不改注册失败语义）。`clearPendingUserId`：复用 `COMPARE_AND_DELETE_LUA`（`GET==userId` 才 DEL），异常只 warn。 | 不新增协议/DB/RPC；手机号只以 sha256 入键（与既有 `register:phone` 锁同口径，无明文）；键值 UUID；TTL 固定；只影响注册路径（成功注册额外 1 次条件删 eval，失败保留至 TTL）。 |
| **D2** | S1 | `AuthService.registerLocked`：`userId` 生成点移到必填空码拒绝之后；`const userId = await acquirePendingUserId(this.redis, dto.phone, this.logger)`（所有注册路径统一）；bind/grant 顺序与错误映射不变（无码则不调 bind）；`usersRepo.create` 成功后（设备闸之前）`await clearPendingUserId(this.redis, dto.phone, userId, this.logger)`；`phone_taken` 早退不触碰 pending（TTL 自然清理）；所有日志不打印完整手机号/邀请码。`acquirePhoneLock` 释放复用 `COMPARE_AND_DELETE_LUA`（文本逐字不变）。既有 `auth.service.test.ts` 手机锁释放 eval 计数断言按脚本+key 过滤迁移（成功无码注册现为 release + pending clear + issue = 3 次 eval；保留「释放必发生」判别力）。 | 重试同手机号：currency `already_bound`（同代理，不消费新码）或跳过 bind（无码重试）+ `apply` 同 `actionId` replay + `create` 同 id；带码失败→无码重试也复用同 userId（不双发赠币且保留前次绑定归属）；不改 11006/10007/11002/10006 语义与既有指标。 |
| **D3** | S1 | currency `bindFromSignup` 行为不改；仅在幂等预检处补注释（同 ownerId 同代理先于码状态/代理行锁返回 `already_bound`，供重试复用）；测试补：码 `used`/`revoked`/代理 `frozen` + 同 ownerId 同代理 ⇒ `already_bound` 且不 claim/不消耗新码；同 ownerId 异代理 ⇒ 11006 `邀请码无效`；同 ownerId 无绑定 + 码 used ⇒ 11006 `已被使用`；不同 ownerId 同码 ⇒ 11006 `已被使用`（既有）；`ignored` 三因不开事务写。**并发残余**：幂等预检为 RR 快照读；若首发 bind 仍在提交中，同 ownerId 并发重试预检可能未见绑定、锁后读到码 `used` ⇒ 瞬时 11006 `已被使用`（第三次重试 `already_bound` 收敛；无双绑/无资金影响）；本批不改 currency 锁后复查（登记残余）。 | 不改既有错误语义与指标口径；真实 DB 行锁/并发仍由既有单测+slice-32 权威轮覆盖（本机无 Docker 登记）。 |
| **D4** | S1 | S1 边界与残余：TTL 外重试新 userId ⇒ 同码 11006 已被使用（须管理员解绑 + 新码 rotate/补发或 TTL 外换新码）；TTL 内改码（异代理）⇒ 11006 邀请码无效（不消费新码；需同码重试或管理员解绑）；同码同代理新码 ⇒ already_bound 不消费；`ignored`（开关/快照）时同 pending userId 落库，若前次绑定已存在则归属一致；**孤儿绑定/孤儿钱包无自动清理/对账告警（U8 接受）**——未重试/弃用/超 TTL 仍留下，管理员 `POST /api/admin/agents/unbind` + rotate/补发兜底（仅解绑不换码时旧码仍 used，重试仍 11006）；重试窗口内 `signupGrant` 配置变更 + 前次 apply 已落账 ⇒ 同 actionId 载荷冲突 14002（登记残余）；Redis 异常退回随机 UUID（残余同现状）；不新增指标/告警。 | 诚实登记未关闭部分；TTL 内不双发赠币/双绑/误释放码（无释放逻辑）；TTL 外既有残余保留。 |
| **D5** | S2 | （U3/U7）`REFUND_CAS_MISS_MARKER = 'cas_miss:'`；`sendRefund` CAS 失败非 `refunded`：先 `paymentRefundTotal.labels('cas_miss').inc()` + `logger.error('🔴 退款 <no> CAS 失手：<note>')`，再 try/catch `await query(REFUND_ROLLBACK_LAST_ERROR_SQL, [note, no])`（写失败只 warn，不改变返回实际态）；`note = truncateTo255('cas_miss: 渠道退款已成功（channel_refund_no=...）但本地行已被处置为 <current>——需人工对账')`；`current==='refunded'` 幂等分支不写 note/不计 `cas_miss`；`REFUND_ROLLBACK_LAST_ERROR_SQL` 改为 `UPDATE payment_refunds SET last_error=? WHERE refund_no=? AND (last_error IS NULL OR last_error NOT LIKE 'cas_miss:%')`；**`SELECT_REJECTING_SQL` 改为 `SELECT refund_no, user_id, coins FROM payment_refunds WHERE status = 'rejecting' AND (last_error IS NULL OR last_error NOT LIKE 'cas_miss:%') ORDER BY created_at ASC, id ASC`**（U7：cas_miss rejecting 行不自动回滚，保留 rejecting/冻结金币/占槽待人工）；其他 SQL/状态机/权重/72h 窗口不变。 | 不误置状态、不重退、不改外部事实；U7 避免「渠道已退 + 自动 refund_rb」确定双付；保存对账线索；`last_error` 单值列 CAS 线索不被 rb 失败覆盖（rb 错误仍日志/状态/滞留告警可见）；正常 rejecting 行回滚语义不变。 |
| **D6** | S2 | （U3/U10）`ftl-alerts.yml` 支付区新增 `PaymentRefundCasMiss`：`severity: critical`、无 `for`（`increase(...[10m]) > 0` 窗口内持续可告警）、`expr: 'increase(payment_refund_total{result="cas_miss"}[10m]) > 0'`、全局（无 `game_type`，入 `GLOBAL_ALERTS`）；summary/runbook 含：CAS 失手/渠道已成/可能双付、`payment-service` 日志 `CAS 失手` 取 refund_no/channel_refund_no、SQL `SELECT refund_no,status,active_slot,last_error,channel_out_request_no FROM payment_refunds WHERE last_error LIKE 'cas_miss:%'`、**管理页退款视图不显示 `last_error`（U10，须日志/MySQL 检索）**、`currency_ops` 的 `refund:<no>`/`refund_rb:<no>` 锚、支付宝商户后台核退、**不自动重退/不自动回滚渠道事实/不手工补 `refund_rb`**、cas_miss `rejecting` 行已退出循环⑦自动回滚转人工。同步头注 `**46 条**`/`46 条 = 43 类`、`verify-monitoring.mjs`（`EXPECTED_ALERTS` 46、`ALERT_PREDICATES`、`GLOBAL_ALERTS`、结构/severity/runbook 断言）、`slice-16-monitoring.ts`（`EXPECTED_RULES` 增名 + 注释 46）、`slice-18-gold-room.ts`（注释 `:25`/`:159`、计数 `:1634` 45→46 + 分解 `+1 退款 CAS 失手（第十二批）` + 名在场断言）、`slice-24-ads-relief.ts`（注释 `:26`/`:176`、step `:691`、计数 `:728` 45→46 + 分解、诊断 `:731`）、`07-payment.json` 面板标题枚举加 `cas_miss`。 | 规则进镜像，promtool/真栈由权威轮；本机 verify-monitoring + conformance tsc/纯函数单测 + 人工 grep 计数残留自证；全部固化点已审计（§0 S2-3 与审查记录 M4）。 |
| **D7** | S2 | 测试判据：`payment_refund_total` 新值 `cas_miss` 断言；`refunded` 幂等/`unknown` 重放 CAS 失手/`rejected`/`rejecting` 各形态；CAS 失手写 `last_error` 抛错仍计 `cas_miss`/仍 error 日志/返回实际态；`rejecting+cas_miss` 不出循环⑦候选（零 `apply`/rb、状态/槽/标记保留）且正常 rejecting 仍回滚；72h 严格边界；守卫 SQL 与行为；长 note ≤255；日志无敏感（仅退款单号/渠道单号/状态；无用户手机号/密钥）且 rb 失败日志仍在；`verify-monitoring.mjs` 通过并记录检查数；conformance 仅 test/lint（无真栈登记）；grep 45/42 残留自检。 | 既有断言不弱化；SQL pinned 文案同步（`REFUND_ROLLBACK_LAST_ERROR_SQL` 与 `SELECT_REJECTING_SQL` 新守卫）。 |
| **D8** | S2 | 文档注记：`docs/superpowers/specs/2026-10-05-payment-spec.md` §2.6（指标 `payment_refund_total` 值增 `cas_miss` / 告警 5→6 第十二批注记，保留历史原文）；`2026-10-05-payment-design.md` 行 37/344-345/375 附近注记（10 指标 + 6 告警；不自动补偿；CAS 对账口径）；`docs/design.md` §7.7（10 指标 + 6 告警 + CAS 失手对账线索/U7 停自动回滚）；`docs/ops/first-deploy.md` 监控告警清单（`:1350-1355` 段补「第十二批」）+ 「退款审批已知形态」(`:1608-1612`) 补 `cas_miss:` 标记、查询 SQL、管理页不显示 `last_error`、U7 已停自动回滚、不自动补偿/不手工补 rb、先核渠道与 `currency_ops`；`2026-10-05-post-payment-handoff.md` 与台账新段/支付残余注记。 | 保留历史，不删旧文；手册与告警 runbook 同口径；不改管理面读口（U10）。 |
| **D9** | S3 | （U4/U5/U9）`session-revocation.ts` 的 `SessionRevocationEventReason` 增 `'device_unbind'`（事件载荷 `{userId, reason:'device_unbind'}`，无 version/jti/sid）与 `publishDeviceUnbindKicked(redis,userId,logger)`（复用 `publishEvent`，失败 warn 不抛）；`DeviceBindingsService.unbind` COMMIT 后：先 `redis.del(risk:binding:{userId})`（失败 warn）**仍**调用 `publishDeviceUnbindKicked`；404/事务失败零 DEL/零 publish；服务方法返回 `{previousDeviceId}` 不变，HTTP 仍 200 `{code:0,data:{ok:true}}`。 | 不改 404/审计/响应；发布失败不阻断已提交解绑；与 ban/改密发布同姿态；只踢 WS 不吊销令牌（U4）；旧设备 refresh/密码可静默重绑残余接受（U9）。 |
| **D10** | S3 | api-gateway：`SessionRevocationReason` 增 `'device_unbind'`；`parseSessionRevocationEvent` 接受 `{userId, reason:'device_unbind'}`（拒绝 `version`/`jti`/`sid` 任一出现，非法 ⇒ null）；`kickUserForRevocation` 对 `device_unbind`：payload 走既有 `revoked` 分支 `{code:10004, message:'登录状态已失效，请重新登录', reason:'revoked'}`；版本过滤条件显式排除 `device_unbind`（`event.reason !== 'banned' && event.reason !== 'device_unbind' && typeof event.version === 'number'` ⇒ 即使直接调用带 version 也不按版本过滤）⇒ 踢该 userId 本实例全部本地连接（多 sid/多页签/旧 rotation 连接全踢）——**含解绑后已建立的新会话（迟到/重投事件小概率误踢，登记）**；其他用户不受影响；`system.error` 仍经 `validateOutbound`（既有三值不变）。protocol/client 零改动。 | 仅内部事件契约扩一值（两端各自常量/类型/测试钉住）；不新增频道/协议字段/客户端文案；滚动升级旧网关忽略 `device_unbind` 登记。 |
| **D11** | S3 | （U4 裁决：不采用 `revokeAll`）设备解绑只踢 WS、不删除会话键/不递增版本/不改变登录令牌有效性；备选 `revokeAllSessions` 在事务内预撤销（失败 503 回滚）仅作为被否决方案记录于 §2.3，本批不实现。 | 用户 2027-01-01 裁决 U4；保留被否决方案说明以便后续另立片。 |
| **D12** | S3 | 文档：`docs/design.md` §5.1（事件原因增 `device_unbind` 与语义/残余）、§7.1（网关解析/踢线分支）、§7.2（设备解绑发布点）、§10.1（`session:revoked` 载荷）（残余并入 §5.1/§7.1 同段；不写 §11.2 错误码表；其他风险动作维持）；`docs/ops/emergency-playbook.md`（风控误杀/解绑行 + 已知边界：解绑踢线不吊销令牌、旧设备 refresh/密码静默首绑抢回（U9）与丢设备须重置密码/封禁、迟到事件误踢新会话、仅本实例/at-most-once）；`docs/ops/first-deploy.md`（安全/风控处置段）；台账与旧 spec 注记（account-security §5 残余 1、session-sid-family §5/D10、session-revocation-realtime §5）；代码注释 `device-bindings.service.ts`/`admin-risk.controller.ts`/`gateway.controller.ts`（如提及不踢旧 socket）/`proxy.gateway.ts` 同步。 | 保留历史，诚实标注边界；不再引用未涉及 device_unbind 的 batch3-risk-hardening 文档。 |

---

## 3. 实现设计

### 3.1 S1（按 U1/U2/U8 裁决：所有注册路径 pending userId + TTL 10 分钟）

#### 3.1.1 `packages/user-service/src/auth/registration-pending.ts`（新增）

```ts
import { createHash, randomUUID } from 'node:crypto';
import type { Logger } from '@nestjs/common';
import type { Redis } from 'ioredis';

export const REGISTER_PENDING_KEY_PREFIX = 'register:pending:';
/** 待完成注册 userId 保留期（U2：10 分钟；**自首次写入起算，GET 复用不续期**）。 */
export const REGISTER_PENDING_TTL_MS = 10 * 60 * 1000;
/** 与 acquirePhoneLock 释放同一脚本文本（先例口径；fakeRedis/测试按此前缀识别）。 */
export const COMPARE_AND_DELETE_LUA =
  "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function registerPendingKey(phone: string): string {
  return `${REGISTER_PENDING_KEY_PREFIX}${createHash('sha256').update(phone.trim()).digest('hex')}`;
}

/** 读取/建立本手机号待完成注册 userId；Redis 异常 fail-open（返回新 UUID，不阻断注册）。 */
export async function acquirePendingUserId(
  redis: Pick<Redis, 'get' | 'set'>,
  phone: string,
  logger: Pick<Logger, 'warn'>,
): Promise<string> {
  const key = registerPendingKey(phone);
  try {
    const existing = await redis.get(key);
    if (typeof existing === 'string' && UUID_RE.test(existing)) return existing;
    const fresh = randomUUID();
    if (typeof existing === 'string') {
      // 键存在但值非合法 UUID（含空串）：无 NX 覆盖自愈（TTL 自此刻起算；非 CAS，登记极窄并发覆盖残余）。
      await redis.set(key, fresh, 'PX', REGISTER_PENDING_TTL_MS);
      logger.warn('registration pending userId invalid; replaced with fresh uuid');
      return fresh;
    }
    const ok = await redis.set(key, fresh, 'PX', REGISTER_PENDING_TTL_MS, 'NX');
    if (ok === 'OK') return fresh;
    const again = await redis.get(key);
    if (typeof again === 'string' && UUID_RE.test(again)) return again;
    return fresh; // 极窄竞态：不写回，回退新 UUID（行为同现状）。
  } catch (err) {
    logger.warn(`registration pending userId unavailable: ${err instanceof Error ? err.message : String(err)}`);
    return randomUUID();
  }
}

/** create 成功后按值删除 pending 键（GET==userId 才 DEL；失败只 warn，TTL 兜底）。 */
export async function clearPendingUserId(
  redis: Pick<Redis, 'eval'>,
  phone: string,
  userId: string,
  logger: Pick<Logger, 'warn'>,
): Promise<void> {
  try {
    await redis.eval(COMPARE_AND_DELETE_LUA, 1, registerPendingKey(phone), userId);
  } catch (err) {
    logger.warn(`registration pending userId clear failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}
```

- `acquirePhoneLock` 的释放脚本改为复用 `COMPARE_AND_DELETE_LUA`（文本逐字一致，不改变既有 fakeRedis/测试匹配）。
- 说明：未使用 Lua 做 GET+SET NX 合并；同手机号由 `register:phone:*` 锁串行化（锁 fail-open 时与 Redis 故障同一窗口，退回现状），`SET NX` 兜底并发首写；读取/写入均失败 fail-open 不阻断注册；键名用无盐 `sha256(phone.trim())`（与既有 `register:phone:*` 同口径，无明文手机号；可枚举性沿用既有锁口径）；**空串值视为存在但非法 ⇒ 无 NX 覆盖自愈**（真实 Redis `SET NX` 对已存在空串键返回 null，不能走 NX）。

#### 3.1.2 `packages/user-service/src/auth/auth.service.ts`

- import `{ COMPARE_AND_DELETE_LUA, acquirePendingUserId, clearPendingUserId } from './registration-pending'`。
- `registerLocked`：
  - `const existing = await this.usersRepo.findByPhone(dto.phone); if (existing) { ...11002 }`（不变）。
  - `inviteCode` 计算与 `inviteRequired` 空码拒绝（不变）。
  - `const userId = await acquirePendingUserId(this.redis, dto.phone, this.logger);`（**所有注册路径统一**；`userId` 生成点移到必填空码拒绝之后）。
  - `agentBind`（仅 `inviteCode.length > 0`）、`apply`、`usersRepo.create` 顺序与错误处理逐字不变（`ownerId: userId`、`actionId: signup:<userId>`、`id: userId`）。
  - `usersRepo.create` 成功后（`enforceDeviceBinding` 之前）：
    ```ts
    await clearPendingUserId(this.redis, dto.phone, userId, this.logger);
    ```
    用户行已落库 ⇒ 重试将走 `phone_taken`，不再需要 pending。
  - 头注更新：H3 残余收口说明（所有注册路径重试幂等；TTL 外/改码/配置变更/孤儿登记接受残余）。
- 不改 `register` 门控/密码策略/设备闸/签发/登出等任何其它路径。

#### 3.1.3 `packages/currency-service/src/agent/agent-bindings.service.ts`

- 行为零改动；仅在幂等预检注释中明确「同 ownerId 且同代理 ⇒ 先于码状态/代理锁返回 `already_bound`，供同手机号重试（user-service pending userId）在码 used/revoked/代理冻结时复用」，并注明并发快照预检竞态残余（D3）。

#### 3.1.4 S1 测试

- 新建 `packages/user-service/test/registration-pending.test.ts`（纯助手/直接 mock Redis，覆盖 auth 流程难以确定性触发的分支）：
  - `registerPendingKey`：sha256(phone.trim()) 稳定、trim 归一、含 `register:pending:`、不含明文手机号、与 `register:phone:{sha256}` 键不相等；`REGISTER_PENDING_TTL_MS === 600_000`；`COMPARE_AND_DELETE_LUA` 与手机锁释放文本逐字一致。
  - `acquirePendingUserId` 分支（scripted mock `get/set`）：① GET 命中合法 UUID ⇒ 直接返回、不 `set`；② GET null + `set NX` 返回 `'OK'` ⇒ 返回 fresh、`set` 参数 `(key, uuid, 'PX', 600000, 'NX')`；③ GET null + `set NX` 返回 null + 再次 GET 合法 UUID ⇒ 返回再次 GET 的 UUID（不写回）；④ GET null + `set NX` null + 再次 GET null ⇒ 返回 fresh（不写回）；⑤ GET 脏值非 UUID ⇒ `set(key, fresh, 'PX', 600000)` 无 NX 覆盖 + warn；⑥ GET 抛错 ⇒ warn + 返回合法 UUID（不抛）；⑦ `set NX` 抛错 ⇒ warn + 返回合法 UUID；⑧ 空串 GET 视为缺失（走 SET NX）。
  - `clearPendingUserId`：`eval(COMPARE_AND_DELETE_LUA, 1, key, userId)` 参数逐字；eval 抛错 ⇒ warn `registration pending userId clear failed` + resolve。
- `packages/user-service/test/auth.service.test.ts` 新增 describe「注册重试幂等（第十二批）」；复用现有 fakeRedis（`get/set/del/eval` 与 compare-and-del fallback 已支持；pending 的 `set PX NX` 由 fake `set` 的 NX/PX 分支支持）：
  1. **bind 响应丢失重试**：第一次 `currency.agentBind.mockRejectedValueOnce(new CurrencyServiceError(UPSTREAM_UNAVAILABLE,...))`（模拟超时）register 抛 10007，此时 **`apply` 0 次**（bind 失败即 fail-closed，不进入 grant）；第二次 `currency.agentBind.mockResolvedValueOnce({ status:'already_bound' })` register 成功；两次 `agentBind` 的 `ownerId` 相同且等于最终 `user.id`；`repo.create` 被调 1 次且 `id === ownerId`；pending 键 `registerPendingKey(phone)` 首次后仍在（复用）、成功后删除（`peek` 为 null）；第二次 `apply`（若 grant>0）恰 1 次且 `actionId === 'signup:' + ownerId`。**「两次 apply 同 actionId」只在 bind 成功后的失败重试用例（第 2/4/5 项）断言**。
  2. **bind 成功 + grant 失败重试**：第一次 `agentBind` bound、`apply.mockRejectedValueOnce(UPSTREAM_UNAVAILABLE)` 抛 10007；第二次 `agentBind` already_bound、`apply.mockResolvedValueOnce({...APPLY_DATA, replayed:true})` 成功；`ownerId`/`actionId` 两次相同；pending 键首次保留成功后清。
  3. **bind+grant 成功 + create 失败重试**：第一次 `repo.create.mockRejectedValueOnce(new Error('db down'))`；pending 键仍在；第二次 create 成功、两次 create `id` 相同（=ownerId）、pending 删除。
  4. **带码失败 → 无码重试（U8）**：第一次带码：`agentBind` bound、`apply` 成功、`repo.create` 失败 ⇒ 抛；pending 键保留。第二次**不带码**：`agentBind` **不再调用**；`apply` 以相同 `actionId=signup:<同一 ownerId>` 调用（`mockResolvedValueOnce({...replayed:true})`）；create 成功 `id === ownerId`；pending 键清（不双发赠币/不产生新孤儿钱包；前次绑定归属保留）。
  5. **无码注册重试（U8）**：不带码第一次 `apply` 失败（如 grant>0）；第二次同手机号不带码：`agentBind` 不调；`apply` 同 `actionId=signup:<同 userId>`；create 成功同 id；pending 键清。
  6. **首次预置 pending userId**：直接写入 fake store 一个合法 UUID 到 `registerPendingKey(phone)`；register（无码/带码皆可）成功 ⇒ 使用该 userId（带码时 `agentBind` 收到该 ownerId）；成功后键删。
  7. **键形状/TTL/明文**：首次注册 pending `SET` 参数为 `(registerPendingKey(phone), <uuid>, 'PX', REGISTER_PENDING_TTL_MS, 'NX')`；键字符串含 `sha256(phone.trim())` 且不含明文手机号；`REGISTER_PENDING_TTL_MS === 600000`；`registerPendingKey(phone) !== register:phone:{sha256}`。
  8. **TTL 过期重试**：第一次失败后 `redisMock.advance(REGISTER_PENDING_TTL_MS + 1)`；第二次重试得到**不同** ownerId（新 pending 键）；若带同码 mock `agentBind` 返回 11006 已被使用（真实 currency 语义由 currency 测试覆盖，本用例断言新 ownerId/旧键已过期）。
  9. **脏值自愈（含空串）**：预置 `'not-a-uuid'` 或 `''` ⇒ 新 UUID 覆盖（`set(key, uuid, 'PX', ttl)` 无 NX）、agentBind 用新 UUID、返回成功。
  10. **Redis pending 异常 fail-open**：`redisMock.get.mockRejectedValueOnce(new Error('redis down'))` ⇒ register 成功（新 UUID；`apply` 正常）；warn 日志包含 `registration pending userId unavailable`（捕获 sink 或 spy logger.warn；注意 `Logger` override 用法同既有用例）。
  11. **必填空码先于 pending**：`agentInviteEnabled/Required=true`、无码 ⇒ 11006 请填写邀请码；`redisMock.get/set` 无 `register:pending:` 键操作（手机锁 `register:phone:` 允许）。
  12. **ignored 路径**：带码 + `agentBind` 返回 `{status:'ignored', reason:'settings_disabled'}`（及 `config_unavailable`）⇒ 注册成功、ownerId=user.id、pending 键清理。
  13. **already_bound 兼容**：`agentBind` 返回 `{status:'already_bound'}` ⇒ 注册成功且 pending 清理。
  14. **不同手机号不共享**：手机 A 首次失败留下 pending；手机 B 注册得到不同 ownerId；手机 A 重试仍用 A 的原 ownerId。
  15. **clear 失败只 warn**：`redisMock.eval` 仅对 pending clear 调用抛错（`mockImplementation` 按 `rest[0]` 是否 `register:pending:` 分流，其它走原实现）⇒ 注册仍成功、pending 键残留（TTL 兜底）、warn 含 `registration pending userId clear failed`。
  16. **手机号锁命中不触碰 pending**：`redisMock.set.mockResolvedValueOnce(null)`（锁 SET NX 失败）⇒ 429/10006；无 `register:pending:` 键/无 pending `get`。
  17. **既有用例迁移**：`auth.service.test.ts` 的「同手机号锁：成功/失败都释放」原 `redisMock.eval` 总数断言迁移：成功无码注册 = 手机锁释放（`register:phone:`）+ pending clear（`register:pending:`）+ `ISSUE_SESSION_PAIR_LUA` = 3 次；空码失败（必填空码，pending 未取）= 释放 1 次 + ISSUE 0 次；计数按脚本+args key 前缀分别断言（保留「释放必发生」判别力）；`releasePrefix` 过滤改按 key 前缀/脚本+key 过滤，避免 clear 混入。其余既有 register 用例保持绿。
- `packages/currency-service/test/agent-bindings.test.ts` 增补：
  - 已有同代理绑定 + `codeStatus:'used'` ⇒ `already_bound`，`claimParams` 空、码仍 used；`codeStatus:'revoked'` 同；`agentStatus:'frozen'` + 同绑定 ⇒ `already_bound`（先于 agent 锁）。
  - 已有异代理绑定 + `codeStatus:'used'` ⇒ 11006 `邀请码无效`（不消费）；同 ownerId 无绑定 + code used ⇒ 11006 `邀请码已被使用`；不同 ownerId 同码 used ⇒ `已被使用`（既有）。
  - 同 ownerId 同代理 + 新 active 码（同代理）⇒ `already_bound` 且新码保持 active（不消费）。
  - 既有 `ignored` 三因用例保持；`agent-bind.rpc.test.ts` 不改。
- 并发/真库边界：currency 事务与行锁并发同码由既有 `agent-bindings.test.ts` + slice-32 权威轮覆盖；**并发快照预检竞态**（首发 bind 提交中，同 ownerId 重试可能瞬时 11006 已被使用，第三次收敛 already_bound）已登记残余（D3），本机无 Docker 不跑真栈（登记）。

### 3.2 S2（按 U3/U7/U10 裁决）

#### 3.2.1 `packages/payment-service/src/refund/refund.service.ts`

- 新增常量（导出，供测试/文档引用）：
  ```ts
  /** CAS 失手对账线索前缀（第十二批；`last_error LIKE 'cas_miss:%'` 可检索；不覆盖 unknown: 语义）。 */
  export const REFUND_CAS_MISS_MARKER = 'cas_miss:';
  ```
- `sendRefund`：
  - `current === 'refunded'` 分支不变（返回 `{done:true,status:'refunded'}`；不写 note/不计 `cas_miss`）。
  - 其他 current（**先计数+error 日志，后 try/catch 写 DB**，确保 DB 写失败仍触发告警）：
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
  - 注意 `REFUND_ROLLBACK_LAST_ERROR_SQL` 守卫（见下）；若行 `last_error` 已有 `unknown:%`，守卫允许写（非 cas_miss）→ 覆盖为 cas_miss（更严重需人工，合理）；若已有 `cas_miss:%`，守卫跳过 DB 写但计数/日志仍发生（单行成功 CAS 理论只发生一次；登记）。
- `REFUND_ROLLBACK_LAST_ERROR_SQL`：
  ```ts
  export const REFUND_ROLLBACK_LAST_ERROR_SQL =
    "UPDATE `payment_refunds` SET `last_error`=? WHERE `refund_no`=? AND (`last_error` IS NULL OR `last_error` NOT LIKE 'cas_miss:%')";
  ```
  说明：回滚非成功写 `last_error` 时不再覆盖 CAS 失手线索（保留渠道单号/实际态；rb 失败仍由 `replayAnchor` error 日志 + 下轮重试 + 状态 rejecting 可见）；CAS 失手写 note 时若行已有 cas_miss 则不覆盖（幂等）。其它 `unknown:`/`channel_fail` 写点不变。
- **`SELECT_REJECTING_SQL`（U7 资金安全，修改常量）**：
  ```ts
  export const SELECT_REJECTING_SQL =
    "SELECT `refund_no`, `user_id`, `coins` FROM `payment_refunds` WHERE `status` = 'rejecting' AND (`last_error` IS NULL OR `last_error` NOT LIKE 'cas_miss:%') ORDER BY `created_at` ASC, `id` ASC";
  ```
  说明：CAS 失手（渠道已退）的 `rejecting` 行**退出循环⑦自动回滚候选**——保持 `rejecting` + 金币冻结（`refund_hold` 已扣）+ `active_slot=1` 占槽，转人工对账；避免自动 `refund_rb` 成功造成「金币退回 + 渠道已退」确定双付。`rollbackRecovery()`/`applyRollback` 逻辑不变（只消费新候选集）；非 cas_miss rejecting 行仍自动回滚；`PaymentFundOpStalled` 仍按 rejecting 行计数/年龄暴露。
- `replayUnknown`：CAS 失手分支注释/日志保持（`sendRefund` 已写 note/计 `cas_miss`/error 日志；外层 warn 保留）。不改变 72h 谓词/候选查询。
- 保持 `classifyChannelFailure`、`REFUND_UNKNOWN_MARKER`、退避表、`REFUND_TO_REFUNDED_SQL`、`REFUND_CHANNEL_LAST_ERROR_SQL` 不变。
- 类头「CAS 失手」段更新：`cas_miss:` 标记 + 指标 + 先计数日志后写 DB + `refunded` 幂等不计 + `SELECT_REJECTING_SQL` 排除 cas_miss（人工对账；禁手工补 rb）+ 不自动补偿。

#### 3.2.2 指标定义（`packages/payment-service/src/metrics/payment.metrics.ts`）

- 仅更新 `payment_refund_total` 注释/help：`result` ∈ `applied/approved/rejected/channel_fail/cas_miss`（cas_miss = 渠道退款已成功但本地 CAS `approved→refunded` 失手且实际态非 refunded ⇒ 需人工对账；`refunded` 幂等重放不计）。构造参数不变（仍 `['result']`；指标数仍 10 条）。

#### 3.2.3 告警规则与机械闸（U3/U7/U10）

- `deploy/monitoring/prometheus/rules/ftl-alerts.yml`：
  - 支付区（`PaymentReconcileDiff` 后）新增：
    ```yaml
      - alert: PaymentRefundCasMiss
        expr: 'increase(payment_refund_total{result="cas_miss"}[10m]) > 0'
        labels:
          severity: critical
        annotations:
          summary: 退款 CAS 失手：渠道退款已成功但本地行已被他方处置（可能双付，需人工对账）
          runbook: 先看 payment-service 日志的 `CAS 失手` error 行取 refund_no / channel_refund_no 与当前状态（管理页退款视图不显示 last_error，需日志或 MySQL 检索）；再查 `SELECT refund_no,status,active_slot,last_error,channel_out_request_no FROM payment_refunds WHERE last_error LIKE 'cas_miss:%'`，并核对 currency_ops 的 `refund:<no>`/`refund_rb:<no>` 锚与支付宝商户后台该笔是否已退——**不自动重退、不自动回滚渠道事实、不自动改本地状态**；cas_miss 的 rejecting 行已退出循环⑦自动回滚（保留金币冻结/占槽），**禁止手工补 refund_rb**（该行滞留会同时触发 PaymentFundOpStalled，属设计使然）；若本地已 rejected 且渠道已退（可能双付）先冻结同订单后续退款申请并人工登记处置，由财务按对账结论处理
    ```
  - 头注：`**46 条**`、`46 条 = 43 类`（3 类按 severity 拆名不变）；首行来源列表补 `+ 第十二批支付退款 CAS 失手`。
- `scripts/verify-monitoring.mjs`：
  - `EXPECTED_ALERTS` 增 `'PaymentRefundCasMiss'`（注释 45→46/42→43；基线 318 checks，计划新增 22 项 ⇒ 预期 340，以实测为准）；
  - 头注断言改 `**46 条**` / `46 条 = 43 类`；
  - `ALERT_PREDICATES` 增 `PaymentRefundCasMiss: ['payment_refund_total{result="cas_miss"}', 'increase(', '[10m]', '> 0', 'channel_refund_no', 'refund_no', 'currency_ops', '不自动重退', 'cas_miss', 'PaymentFundOpStalled']`（全部字面量与 YAML 共同包含）；
  - `GLOBAL_ALERTS` 增 `'PaymentRefundCasMiss'`（非 game_type 全局）；
  - 结构断言数组增该名（labels.severity + annotations.summary）；追加 `severity: critical`、`runbook` 含 `refund_no`/`currency_ops`/`不自动重退`/`cas_miss` 断言；
  - 运行并记录 checks 数量。
- `tools/conformance/src/slices/slice-16-monitoring.ts`：`EXPECTED_RULES` 支付区加 `'PaymentRefundCasMiss'` + 注释（数量 45→46；46 条 = 43 类）；注释 93/723/774 同步 46。
- `tools/conformance/src/slices/slice-18-gold-room.ts`：注释 `:25`/`:159` 的 45→46；`:1634` 计数 45→46 + 分解 `+1 退款 CAS 失手（第十二批）`；仿 `:1635` 加 `ruleNames.includes('PaymentRefundCasMiss')` 名在场断言。
- `tools/conformance/src/slices/slice-24-ads-relief.ts`：注释 `:26`/`:176` 的 45→46；`:691` step 文案 45→46；`:728` 计数 45→46 + 分解 `+1 退款 CAS 失手（第十二批）`；`:731` 诊断文案 45→46。
- `deploy/monitoring/grafana/dashboards/07-payment.json`：面板标题「恢复机器运转量…+ 退款生命周期事件（applied/approved/rejected/channel_fail）」补 `cas_miss`（expr `sum by (result)` 自动渲染新序列；verify-monitoring 无该面板断言）。
- 全仓 grep 核对 45/42 残留（仅历史文档保留处除外；本地 conformance 单测不 import slice-16/18/24，须留 grep 自证证据）。

#### 3.2.4 S2 测试（`packages/payment-service/test/refund-state.test.ts`）

- Fake DB 更新：
  - `REFUND_ROLLBACK_LAST_ERROR_SQL` 分支实现守卫：若 `row.last_error` 以 `cas_miss:` 开头则返回 `{affectedRows:0}` 不覆盖；否则写并返回 1。
  - `SELECT_REJECTING_SQL` 分支过滤 `r.status==='rejecting'` 且 `!(typeof r.last_error==='string' && r.last_error.startsWith('cas_miss:'))`（与真 SQL 同向）。
  - 新增故障注入（如 `failLastErrorWrite: Error | null`）：仅在 `REFUND_ROLLBACK_LAST_ERROR_SQL` 抛出，用于 M3 用例。
- SQL 常量测试（迁移/增强 pinned 断言）：`REFUND_CAS_MISS_MARKER === 'cas_miss:'`；新 `REFUND_ROLLBACK_LAST_ERROR_SQL` 全文（含 `last_error IS NULL` / `NOT LIKE 'cas_miss:%'`）；新 `SELECT_REJECTING_SQL` 全文（含同过滤 + `ORDER BY`）；`REFUND_UNKNOWN_MARKER`/72h 谓词不变。
- CAS 失手行为：
  - `pending→rejected`（既有用例更新）：`last_error` 以 `cas_miss: ` 开头并含 `2026100622001799999` 与 `rejected`、含 `人工`；`channel_refund_no` 仍 null；`status` 仍 rejected；返回 rejected；`refundTotal('cas_miss') === 1`；error 日志（spy）含 `CAS 失手`。
  - `approved→rejecting`（channel 返回成功时并发把行改为 `rejecting`）：CAS 失手写标记、计 1、返回 rejecting、`active_slot` 仍 1、`channel_refund_no` null；随后 `rollbackRecovery()` ⇒ 返回 0、`apply` **零调用**（cas_miss 行退出候选）、行仍 rejecting、`last_error` 仍 `cas_miss:` 开头含渠道单号、`active_slot` 仍 1；`fundopPending('refund_rb') === 1`/`fundopOldest('refund_rb') > 0`（滞留告警面仍在）；**另 seed 一个非 cas_miss rejecting 行** ⇒ 同一轮 `rollbackRecovery()` 仍能自动回滚该正常行（过滤不误伤）；rb 失败日志断言（捕获 `replayAnchor`/logger 或验证 apply 未调用——本用例 apply 不调用，正常行用既有用例覆盖 rb 失败日志）。
  - `current==='refunded'`（他方已落同一事实）：不写 `last_error`（保持原值/nil）、不增 `cas_miss`、返回 refunded（幂等）；若原 `last_error` 有 `unknown:...` 保持不变。
  - **M3 写 last_error 抛错**：`failLastErrorWrite` 注入后 CAS 失手 ⇒ 返回 `{done:true,status:'rejected'}`（不抛）；`refundTotal('cas_miss') === 1`；error 日志 `CAS 失手` 已打；warn 日志含 `CAS 失手对账摘要写入失败`；`row.last_error` 未被改写。
  - **H2 守卫行为**：seed `approved` 行且 `last_error='cas_miss: 既有对账线索'` → `review(ADMIN, no, {action:'reject'})` claim `rejecting` 后 `applyRollback` rb 失败（`client.apply` 抛 10007）⇒ `REFUND_ROLLBACK_LAST_ERROR_SQL` 因守卫返回 0，`row.last_error` **仍**以 `cas_miss:` 开头且**不含** rb 失败摘要（`服务暂时不可用，请稍后重试`），`row.status==='rejecting'`、`active_slot===1`；**负向对照**：seed `approved` 行 `last_error=null`（或普通摘要）同流程 ⇒ `applyRollback` 写入 rb 失败摘要（返回 1、`row.last_error` 为失败摘要），证明守卫只挡 cas_miss。
  - 渠道失败不涉及 `cas_miss`（现有 channel_fail/unknown 用例不受影响）。
  - 重放循环⑧ CAS 失手（既有用例更新）：候选 `approved+unknown:` 重放渠道成功但行此时已被处置 `rejected` ⇒ `last_error` 变 `cas_miss: ...`（含渠道单号）、`status` rejected、`channel_refund_no` null、`refundTotal('cas_miss') === 1`、`replayUnknown()` 返回 0；外层 warn 保留。
  - 72h 边界：`reviewed_at = now - 72h` 恰等 ⇒ 不入候选/零渠道调用；`now - 72h + 1ms` ⇒ 入候选重放成功；`now - 72h - 1ms` ⇒ 不重放且标记保留。
  - note 截断（两档）：常规 `tradeNo` ⇒ 含 `人工`/渠道单号/实际态；超长 `tradeNo`（如 300 字符）⇒ `row.last_error.length === 255`、`startsWith('cas_miss: ')` 为真、含渠道单号前段，**不断言 `人工`**（截尾在 tradeNo 中段）。
  - 日志无敏感：捕获 logger，CAS 失手日志仅含 refund_no/channel_refund_no/state/对账文案；不含 `password`/`token`/`secret`/手机号（数据面无这些字段）。
  - 既有全部 `refund-state.test.ts` 用例保持绿；迁移 pinned SQL 断言（判别力不弱化：增加两条守卫语义断言）；`rejecting` 既有回滚用例仍走正常行（无 cas_miss 标记）。
- 指标/告警：`node scripts/verify-monitoring.mjs` 通过（记录 checks）；`npm -C tools/conformance test`/`run lint` 通过（无 Docker 不跑真栈 conformance，登记）；定向 `npm -C packages/payment-service test -- test/refund-state.test.ts`。

### 3.3 S3（按 U4/U5/U9 裁决：只踢 WS、复用 revoked 文案）

#### 3.3.1 user-service `src/auth/session-revocation.ts`

```ts
export type SessionRevocationEventReason =
  | 'password_changed'
  | 'password_reset'
  | 'banned'
  | 'logout'
  | 'device_unbind';

/**
 * 设备解绑踢线事件（第十二批）：载荷 `{ userId, reason:'device_unbind' }`（无 version/jti/sid）。
 * 网关按其既有非 banned/logout 分支发 `system.error {code:10004, message:'登录状态已失效，请重新登录',
 * reason:'revoked'}` 并踢该 userId 本实例全部本地连接；发布失败只 warn（已提交的解绑不受影响）。
 */
export async function publishDeviceUnbindKicked(
  redis: Pick<Redis, 'publish'>,
  userId: string,
  logger: Pick<Logger, 'warn'>,
): Promise<void> {
  await publishEvent(redis, { userId, reason: 'device_unbind' }, logger);
}
```

- 头注更新：频道/载荷列表增 `device_unbind`；at-most-once/发布失败残余照旧。

#### 3.3.2 user-service `src/risk/device-bindings.service.ts#unbind`

- 事务体不变（锁读 → 无行 11004 → DELETE → audit insert）。
- COMMIT 后：
  ```ts
  try {
    await this.redis.del(riskBindingKey(userId));
  } catch (err) { ...warn... }
  await publishDeviceUnbindKicked(this.redis, userId, this.logger);
  ```
- import `publishDeviceUnbindKicked`；头注/方法注释更新（关闭「不踢旧 socket」残余；说明只踢 WS 不吊销令牌/不递增版本、旧设备 refresh/密码仍可静默首绑残余（U9）、post-commit best-effort、失败 warn 不阻断、at-most-once/滚动升级残余）。服务返回 `{previousDeviceId}` 不变，HTTP 仍 200 `{code:0,data:{ok:true}}`。
- U4 裁决不实现 `revokeAll`；不修改任何会话键/版本键。

#### 3.3.3 api-gateway

- `session-revocation.subscriber.ts`：
  - `SessionRevocationReason` 增 `'device_unbind'`；
  - `parseSessionRevocationEvent`：`device_unbind` 合法仅当 `userId` 非空 string 且 `version`/`jti`/`sid` 均 `undefined`；否则 null。返回 `{ userId, reason: 'device_unbind' }`。
  - 头注更新 payload 列表。
- `proxy.gateway.ts`：
  - `kickUserForRevocation`：`device_unbind` 走既有非 banned/logout 分支 ⇒ payload `{code:10004, message:'登录状态已失效，请重新登录', reason:'revoked'}`；**版本过滤条件显式排除 `device_unbind`**：`else if (event.reason !== 'banned' && event.reason !== 'device_unbind' && typeof event.version === 'number')`（即使直接调用带 version 也全踢，不按版本过滤）；补注释明确「`device_unbind`（第十二批）按 revoked 文案踢该 user 本地全部连接（含解绑后新会话/迟到事件误踢残余登记）」。
  - `UserSocketMeta`/`verifyClient` 不变。
- protocol/client：零改动（U5 裁决）；不修改 `messages.ts`/`validate.ts`/客户端。

#### 3.3.4 S3 测试

- `user-service/test/session-revocation.test.ts`：`publishDeviceUnbindKicked` ⇒ channel `session:revoked`、payload 逐字 `{"userId":"u1","reason":"device_unbind"}`（无 version/jti/sid 键）；发布失败 warn 不抛。
- `packages/user-service/test/device-bindings.service.test.ts`：
  - fakeRedis 增 `publish: vi.fn(async () => 1)`；unbind 成功顺序：事务 SQL（lock/select→delete→audit，既有断言保留）→ `redis.del(riskBindingKey('u1'))` → `redis.publish('session:revoked', JSON.stringify({userId:'u1',reason:'device_unbind'}))`；断言 `del.mock.invocationCallOrder[0] < publish.mock.invocationCallOrder[0]`、publish 恰 1 次、payload 逐字；
  - DEL 抛错：仍 publish、warn 含 `binding cache DEL failed`、resolve 返回 `{previousDeviceId}`；
  - publish 抛错：resolve 成功、warn 含 `session revocation publish failed` 与 `device_unbind`；
  - 无绑定行 404：不 DEL、不 publish、`queries` 仅 `DEVICE_BINDING_LOCK_SELECT_SQL`。
- `packages/user-service/test/risk-admin.test.ts`：DELETE 成功 ⇒ redis calls 含 `del risk:binding:u-A` 与 `publish session:revoked`（payload `{userId:'u-A',reason:'device_unbind'}`）；404 零 publish；审计 INSERT 失败回滚后零 DEL/零 publish；`redis.failPublish=true` 时 DELETE 仍 200 `{code:0,data:{ok:true}}`、绑行删除、审计一行、日志 warn（`session revocation publish failed`）；既有断言保留（核对该 FakeRedis 无总调用长度断言冲突）。
- `packages/api-gateway/test/session-revocation.subscriber.test.ts`：
  - parse `{userId:'u1',reason:'device_unbind'}` ⇒ `{userId:'u1',reason:'device_unbind'}`；
  - 非法：带 `version:0`/`version:1.5`/`version:'1'`/`jti:'x'`/`sid:'s'`/空 userId/缺 userId ⇒ null；
  - dispatch 消息 ⇒ `proxy.kickUserForRevocation` 收到该事件。
- `packages/api-gateway/test/proxy.gateway.test.ts`：构造该用户多连接（默认 `jti-1` ver0；`accessPayload({jti:'jti-2',sid:'sid-2',ver:5})`；`accessPayload({jti:'jti-3',sid:'sid-3',ver:0})`）+ 另一用户连接；`kickUserForRevocation({userId:'user-1', reason:'device_unbind'})` ⇒ 返回 3；每个匹配连接收到 `system.error` payload `{code:10004, message:'登录状态已失效，请重新登录', reason:'revoked'}`（validateOutbound 可过）；user-2 未收帧/未 disconnect/仍在索引；`userSockets.has('user-1')` false；被踢 3 连接的 peer 被清（`gateway['peerSockets'].has(client-1..3)` false；user-2 的 `client-4` 保留、size===1）；**等待 ≥35ms** 后 `disconnect(true)`；无本地连接 `kickUserForRevocation({userId:'ghost',reason:'device_unbind'})` 返回 0 且日志 `no local sockets`/不抛；**直接调用带 `version:99` 的 `{userId:'user-1',reason:'device_unbind',version:99}` 仍全踢**（重建连接后断言，证明版本过滤排除 device_unbind）；与 `banned`/`logout`/密码类既有用例保持绿。
- protocol/client：零改动（无需同步测试）。

---

## 4. 测试判据

### 4.1 S1

- 静态/契约：`REGISTER_PENDING_KEY_PREFIX='register:pending:'`、`registerPendingKey` 用 `sha256(phone.trim())`（不含明文、与 `register:phone` 键不相等）；`REGISTER_PENDING_TTL_MS === 600000`；`COMPARE_AND_DELETE_LUA` 与手机锁释放逐字一致；`acquirePendingUserId` 全分支（GET 命中 UUID / 缺失 SET NX OK / NX 竞败 GET 命中 / 竞败无值回退 / 脏值覆盖 / GET 抛错 / SET 抛错 / 空串视为缺失）；`clearPendingUserId` 按值删除 + 失败 warn（独立 `registration-pending.test.ts`）。
- auth.service：bind 超时/响应丢失、bind 后 grant 失败、grant 后 create 失败三条重试链均复用同一 `ownerId`/`actionId=signup:<userId>`/最终 `user.id`；带码失败→无码重试与无码重试复用同 userId（同 actionId replay、不双发）；第二次 `agentBind` 返回 `already_bound` 亦成功；pending 键在成功前保留、成功后删除；TTL 过期后新 userId；必填空码在 pending 前拒绝且零 pending 键操作；phone lock 命中零 pending；ignored/already_bound/不同手机号/脏值/Redis 异常/clear 失败用例；既有 register 全部用例绿（手机锁释放/clear/ISSUE 计数按脚本+key 过滤精确断言，保留判别力）。
- currency：used/revoked/frozen + 同 ownerId 同代理 ⇒ `already_bound` 不 claim/码不二次消费；异代理冲突 11006 邀请码无效；无绑定 used ⇒ 11006 已被使用；既有 `ignored`/concurrency/switch 用例绿；并发快照预检竞态登记（D3）。
- conformance：`npm -C tools/conformance test`、`run lint`（tsc）绿；无 Docker 真栈 slice-32 不跑（登记）。

### 4.2 S2

- 指标/告警（U3/U7/U10）：`PaymentRefundCasMiss` 规则在场唯一、`expr` 精确、全局无 game_type、severity critical、无 `for`、runbook 关键谓词（`refund_no`/`channel_refund_no`/`currency_ops`/`不自动重退`/`cas_miss`/`不显示 last_error`/`refund_rb`/`PaymentFundOpStalled`）；头注 46/43；`verify-monitoring.mjs` 通过并记录检查数（基线 318，预期 340）；`slice-16/18/24` 计数 46 与名集同步 + slice-18 名在场断言；`07-payment.json` 标题含 `cas_miss`；grep 无 44/45/41/42 过期计数残留（历史注记除外）。
- refund.service：`REFUND_CAS_MISS_MARKER`/两条守卫 SQL 全文（`REFUND_ROLLBACK_LAST_ERROR_SQL`、`SELECT_REJECTING_SQL`）；CAS 失手 `rejected`/`rejecting`/`refunded` 形态；`cas_miss` 计数恰 1（`refunded` 幂等不计）；先计数/日志后写 DB（写失败仍计/仍日志/仍返回实际态 + warn）；`last_error` 前缀/渠道单号/实际态/人工/VARCHAR 截断≤255；CAS 标记不被后续 rb 写覆盖；**cas_miss rejecting 行退出循环⑦（apply 零调用、状态/槽/标记保留、滞留 gauge 仍计），非 cas_miss rejecting 行仍自动回滚**；72h 严格边界（恰 72h 排除、±1ms）；`unknown:` 重放 CAS 失手计数/标记；日志无敏感且 rb 失败日志仍在；既有全部 `refund-state.test.ts` 用例绿且断言不弱化。
- conformance/静态：`tools/conformance` test/lint；无 Docker 真栈（slice-16/18/24 promtool/rules 由权威轮）登记。

### 4.3 S3

- session-revocation：`publishDeviceUnbindKicked` 载荷逐字/频道/失败 warn；既有三类发布用例不变。
- device-bindings/risk-admin：解绑成功顺序（事务 SQL → DEL → publish）与 payload；DEL 失败仍 publish；publish 失败仍 200/审计/删除+warn；404 零 DEL/publish；事务回滚零 DEL/publish；服务返回 `{previousDeviceId}`、HTTP `{code:0,data:{ok:true}}` 不变。
- api-gateway：`parseSessionRevocationEvent` `device_unbind` 正/负例（带 version/jti/sid 拒绝）；`kickUserForRevocation` 踢同用户全部本地连接（多 sid/ver/jti，无版本过滤含直接带 version），payload `10004`/「登录状态已失效，请重新登录」/`reason:'revoked'`、其他用户零影响、25ms 断开、无连接返回 0；既有 banned/logout/password 用例保持绿。
- protocol/client：零改动。
- 文档：design §5.1/§7.1/§7.2/§10.1、emergency-playbook、first-deploy、台账与旧 spec 注记更新且保留历史；U9 残余与 runbook 手顺一致。

---

## 5. 错误处理、边界与显式残余

### S1

- **错误语义保持**：11006 三档文案（请填写邀请码/邀请码无效/邀请码已被使用）、11002 phone_taken、10007/503（bind/grant/传输）、10006 rate limited、11004 不变；`agent_invite_consumed_total`/`agent_bind_ignored_total`/`user_registration_failures_total` 口径不变（无新增 reason/result）。
- **重试幂等窗口（所有注册路径，U8）**：同手机号在 TTL（10 分钟，自首次写入起算，复用不续期）内重试复用同一 userId：带码 + 同码 + 同代理 ⇒ `already_bound`（不消费新码）+ `apply` 同 `actionId=signup:<userId>` replay（不双发赠币）+ `create` 同 id；带码 + 无码重试/无码 + 无码重试 ⇒ 跳过 bind（或忽略）+ 同 `actionId` replay + `create` 同 id（保留前次绑定归属，不产生新孤儿钱包）；`codeStatus` 为 `used`/`revoked` 或代理冻结仍先命中同 ownerId 同代理预检 ⇒ `already_bound`。
- **改码重试**：同手机号在 TTL 内改用异代理新码 ⇒ currency 命中同 ownerId 异代理 ⇒ 11006 `邀请码无效`（新码不消费）；用户应以原码重试；管理员解绑孤儿绑定后仍需新码（rotate/补发/新码）或 TTL 过期后新 userId 换码；仅解绑不改码时旧码仍 `used`，同码重试仍 11006 `已被使用`。
- **重试窗口内配置变更（低频残余）**：若首次 `bind` + `grant apply` 均已实际落账但响应丢失，且用户在 TTL 内重试前管理员改了 `signupGrant`（同一 `actionId=signup:<userId>` 但 delta 不同）⇒ currency `apply` 可能返回 14002 actionId 冲突 ⇒ 注册 10007；pending 键保留至 TTL，过期后新 id 重试仍因码 used 得 11006 已被使用。处置：管理员解绑该 userId 绑定并 rotate/补发新码；不存储 grant 快照、不改变 actionId 规则（登记边界）。
- **TTL 外**：新 userId ⇒ 码 used ⇒ 11006 已被使用（原残余）；管理员单码撤销/rotate/补发 + 解绑兜底。**孤儿绑定/孤儿钱包（U8 接受）**：无自动清理/对账告警；未重试/弃用/超 TTL 仍留下；管理员 `POST /api/admin/agents/unbind` 可删绑定行（钱包/赠币无自动回收；既有 R1 口径）。
- **并发**：同手机号由既有 `register:phone:*` 锁串行化（后到 429/10006）；锁 fail-open 叠加 Redis 故障时退回随机 UUID 现状；同码并发不同手机号由 currency 事务/行锁（既有）；**currency 幂等预检 RR 快照竞态**：首发 bind 仍在提交中时同 ownerId 并发重试可能预检未见绑定、锁后读到码 used ⇒ 瞬时 11006 已被使用（第三次重试收敛 already_bound；无双绑/无资金影响；本批不改 currency 锁后复查）；无释放逻辑 ⇒ 不会误释放已确认码、不会双绑（INSERT IGNORE + PK/ownerId 预检）。**【2027-01-02 第十三批注记 · 残余收口】**currency `bindFromSignup` 码行 `used` 分支新增当前读复查（`SELECT agent_id ... FOR UPDATE`）：同代理 ⇒ `already_bound`（计 `already_bound`/不 claim/history）、异代理 ⇒ 邀请码无效、无绑定 ⇒ 仍 `已被使用`；`INSERT IGNORE` 落败同代理分支补计 `already_bound`。pending 值改 JSON `{userId, grant}`，grant 在首次即将 apply 前冻结（`FREEZE_PENDING_GRANT_LUA` 保剩余 TTL；bind 失败/grant=0 不冻结），关闭重试窗口配置变更 14002 主路径；legacy UUID 兼容；滚动升级旧 pod 覆盖 JSON/重置 TTL、冻结失败退化、TTL 外/改码/孤儿登记接受（补只读 SQL）仍为边界。详见 `2027-01-02-batch13-registration-retry-local-fail-unbind-reclaim-design.md`。
- **Redis 故障**：pending GET/SET/clear 异常只 warn 不阻断；回退随机 UUID 的残余同现状；键为随机 UUID + 无盐 `sha256(phone.trim())`（与手机锁同口径，无明文；可枚举性沿用既有锁口径）；TTL 固定自首次写入、复用不续期；脏值覆盖非 CAS（锁 fail-open 并发窗口可能覆盖刚写入合法值，后续 clear 按值不命中留至 TTL）。
- **开关/配置**：`settings_disabled`/`invite_disabled`/`config_unavailable` ⇒ `ignored`（无绑定/不消费码），pending userId 仍复用，用户行与旧绑定（若前次已绑）ownerId 一致；必填关/入口关缺码照常注册（pending 仍启用）；必填开+空码在 pending 前拒绝。
- **admin 撤销/补发/rotate**：不改变 currency 行为与码状态机；同 ownerId 已绑后重试即使码已被 rotate/revoked 也可 `already_bound` 收尾（绑定已成立）；新码/撤销/补发语义不变。
- **真实环境边界**：无 Docker/Redis；真实 MySQL 行锁/并发与 slice-32 真栈未跑（登记）；单测用假 DB/fakeRedis 钉 SQL 形状/调用/状态。

### S2

- **不自动补偿/不改外部事实（U3/U7/U10）**：CAS 失手不修改行状态、不重退、不回滚渠道事实、不改 `active_slot`/`channel_refund_no`/coins；`last_error` 写 `cas_miss:` 线索；`cas_miss` 指标/告警只观测；`refunded` 幂等重放不误计/不误写；`unknown:` 72h 重放/明确失败/去前缀/人工面语义不变。**U7**：cas_miss rejecting 行退出循环⑦自动回滚候选——保持 `rejecting` + 金币冻结 + `active_slot=1` 占槽，避免自动 `refund_rb` 造成确定双付；正常 rejecting 行仍自动回滚；`PaymentFundOpStalled` 仍暴露滞留（runbook 注明与 `PaymentRefundCasMiss` 共响属设计使然，非误报）。已 `rejected` 的 cas_miss 行（rb 已回币 + 渠道已退 = 双付）人工登记并冻结同订单后续退款申请（runbook）。
- **写路径顺序**：先 `cas_miss` 计数 + error 日志，后 try/catch 写 `last_error`（写失败只 warn，不阻断返回实际态；`replayUnknown` 不会因摘要写失败中断整轮扫描）。`readStatus` 异常仍按既有上抛（未误置）。
- **marker 覆盖边界**：后续 `REFUND_ROLLBACK_LAST_ERROR_SQL` 守卫不覆盖 `cas_miss:%`（代价：若该行后续 rb 又失败，`last_error` 不再记录最新 rb 错误摘要，停留在 cas_miss 线索；rb 失败仍由 `replayAnchor` error 日志、状态 `rejecting` 与 `PaymentFundOpStalled` 最老滞留暴露）；若 CAS 失手时行内已有 `unknown:` 则被 `cas_miss:` 覆盖（升级为人工对账）；若已有 `cas_miss:` 的重复写不入库（计数/日志仍发生——单行成功 CAS 只发生一次，理论上幂等 out_request_no 不重复成功写；登记）。
- **告警口径**：全局无 game_type（事件非玩法维度）；`increase(...[10m]) > 0` 对单次事件在 10m 窗内持续 firing（critical，无 `for`）；多副本不重复计数（同一事件仅在处理请求/扫描的副本计数一次）；无 refund_no 标签（高基数禁令；runbook 指日志/SQL 取单号）。
- **管理面边界（U10）**：不改 admin/协议/CSV；`last_error`/`channel_refund_no` 不在管理读口 —— runbook 明确管理页看不到，用 payment-service 日志 `CAS 失手` 与 MySQL `WHERE last_error LIKE 'cas_miss:%'` 定位；人工处置：先核支付宝商户后台与 `currency_ops` 锚；不自动改账；不手工补 `refund_rb`；双付/资损登记按财务流程。
- **MySQL `LIKE` 下划线通配容忍（代码审查 Minor 1 登记）**：`last_error NOT LIKE 'cas_miss:%'` / `LIKE 'cas_miss:%'` 中 `_` 为单字符通配，理论上 `casXmiss:%` 也被匹配/排除；代码只写 `cas_miss:` 字面量前缀，且偏差方向保守（行退出自动回滚、rb 摘要不被覆盖）；不改 pinned SQL/测例，真库语义由权威轮验证。
- **真实环境边界**：无 Docker；promtool/真栈 slice-16/18/24 告警规则未跑（静态 verify-monitoring + conformance tsc/纯函数单测 + grep 自证；登记）；伪 DB 不证明真 MySQL `LIKE`/时间边界，真库由权威轮。

### S3

- **事件与踢线**：`device_unbind` 仅内部 pub/sub 原因（无 version/jti/sid），网关映射既有 outbound `reason:'revoked'`/`10004`/「登录状态已失效，请重新登录」；客户端零改动，行为按既有 revoked 清本地会话/销毁 WS/回登录页；不吊销令牌/不递增版本（U4 裁决）；多副本各自踢本地匹配 socket；at-most-once 丢事件/网关重启不补投（旧连接留至客户端断开/重连或空闲回收）；`system.error` best-effort 帧。**滚动升级窗口**：旧 api-gateway 实例的 `parseSessionRevocationEvent` 只认既有 4 个 reason，收到 `device_unbind` 会按 malformed 忽略（warn 不踢）——混合版本期间仅新网关副本踢本实例连接；旧 user-service 不发布该事件；同批滚动，窗口内残余登记。
- **解绑语义与旧设备抢绑（U9 接受）**：解绑只删绑定行/缓存并踢当前 WS，**不是凭据撤销**；旧设备持有效 refresh（客户端刷新恒带 deviceId）或密码可在解绑后的下一次 refresh/登录静默首绑回旧设备（`checkOrBind` 无行即首绑并写透），新设备反而 11005；解绑不保证迁移到新设备。runbook/first-deploy 明确：丢设备/盗号场景须耦合「客服重置密码（`revokeAll`）」或封禁；解绑后尽快让新设备登录/刷新以免旧端抢绑。旧设备 WS 重连握手在绑定键缺失期间 fail-open（既有语义）。
- **迟到/重投事件与多设备（M5 登记）**：`device_unbind` 无 version/sid 过滤，按 userId 踢全部本地连接 —— 若解绑事件延迟/重投到达时新设备已登录建连，新会话可能被踢断（客户端按 revoked 清本地回登录页；重登即可，无数据/状态损失）；多设备/多 sid 场景解绑会全踢；不新增过滤字段（避免扩协议/事件面）；runbook 提示解绑后立即重登顺序。**【2027-01-02 第十三批注记 · 残余收口】**C10：`banned`/`device_unbind` 内部事件增可选 `at`（发布前捕获），网关 meta 记 JWT `iat` 并跳过 `iat*1000 > at` 的新会话（缺失全踢；同秒/时钟残余）；C8：新增 `risk:unbind:{userId}`（旧设备，TTL 7d；开关开时写；REST+WS 同口径 11005；新设备首绑清标记；无 admin 清除；不 revokeAll）；旧设备无声抢回主路径关闭，TTL 后/标记写失败/滚动窗口残余保留。详见 `2027-01-02-batch13-registration-retry-local-fail-unbind-reclaim-design.md`。
- **失败姿态**：DB 事务（锁读/删行/审计）为真相，失败回滚零副作用；提交后 DEL 缓存与 publish 均 best-effort（各自失败只 warn，不翻错、不回滚已提交解绑）；404 无行在事务内拒绝，零 DEL/零 publish。
- **多连接/多 sid**：踢该 userId 全部本地连接（含同 sid 多页签、旧轮换 access 连接、不同 sid 其他登录、解绑后新会话）—— 重新登录/握手即可；其他用户零影响；无本地连接返回 0 记 log。
- **既有语义**：ban/unban/logout/改密重置踢线、`system.error` 协议三值、封禁/会话/限流/风控其他动作不改；未新增频道/配置/迁移/协议字段（U5 复用文案）；无 Redis 分布式锁/队列。
- **真实环境边界**：无 Docker/Redis pub/sub 真栈；单测 fakeRedis/网关 socket stub 钉调用与 payload；真栈由权威轮/部署后验证（登记）。

---

## 6. 风险与验证

- **S1**：新 Redis 键按 U1/U8 裁决（所有注册路径）；fakeRedis 与真实 Redis `SET PX NX` 语义差异（单测用 fake 的 NX/PX 既有支持；真实 `SET ... PX ms NX` 返回 `'OK'`/null）；`auth.service.test.ts` 既有手机锁 evals 计数/脚本前缀断言需迁移为按脚本+key 过滤（成功注册现含 pending clear eval；保留判别力，跑绿）；同手机号锁 fail-open/Redis 故障路径不引入新的 500；`userId` 生成点后移对既有日志/调用顺序断言的影响（测试仍按 `user.id` 断言）——逐条核对；`registration-pending.test.ts` 直测助手分支（含 SET NX 竞败，auth fakeRedis 难以确定性触发）；真实行锁/slice-32/并发快照竞态未跑登记。
- **S2**：告警规则计数同步清单（`ftl-alerts.yml` 头注、`verify-monitoring.mjs`、`slice-16/18/24` 注释+计数+名集、`07-payment.json` 标题、payment spec/design、design.md §7.7、first-deploy `:1350`+`:1608`、台账、post-payment handoff）逐处核对；`REFUND_ROLLBACK_LAST_ERROR_SQL` 与 `SELECT_REJECTING_SQL` 两处 SQL 改动波及 pinned SQL 用例与 fake DB 分支（同步并保留判别力，新增守卫正/负例与正常 rejecting 仍回滚对照）；`payment_refund_total` 新值不破坏既有四值断言（仅新增）；先计数/日志后写 DB 需测试注入写失败；`verify-monitoring.mjs` checks 增加记录；`tools/conformance` 仅 test/lint + 人工 grep 45/46 残留自证；promtool 真栈登记。
- **S3**：网关解析严格性（device_unbind 带 version/jti/sid 必须拒绝）；`kickUserForRevocation` 对 device_unbind 的 payload/全踢行为用多 socket 用例钉死（含直接带 version 仍全踢）；user-service 发布失败不影响 200/审计（既有 FakeRedis.failPublish 取证）；`device-bindings.service.test.ts` fakeRedis 补 publish 避免假绿；risk-admin 现有测试的 `redis.calls`/`sharedLog` 断言可能受新增 publish 影响——按「保留既有断言 + 新增 publish 断言」迁移；`docs/design.md` 多处载荷列表（§5.1/§7.1/§7.2/§10.1/§11.2）与 `first-deploy`/`emergency-playbook`/旧 spec 同步；U9 旧设备抢绑残余、迟到事件误踢、滚动升级窗口在文档与 runbook 一致。
- **全量验证**：`npm -C <pkg> test` / `npm -C <pkg> run lint` 覆盖 protocol、user-service、api-gateway、apps/client、config-service、shared、payment-service、room-service、robot-service、currency-service、tools/conformance；`node scripts/verify-admin-static.mjs`、`node scripts/admin-players-probe.mjs`、`node scripts/admin-config-tabs-probe.mjs`、`node scripts/verify-monitoring.mjs`、`node scripts/verify-k8s-manifests.mjs`。无 Redis/Docker 边界：`REDIS_CONTRACT_URL` opt-in 契约 skip、不跑真栈 conformance、不跑 promtool/浏览器；每任务独立 commit（尾行 `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`）；未授权不推送/不部署/不打 tag/不合并 master。

---

## 7. 涉及文件

- **S1**：`packages/user-service/src/auth/registration-pending.ts`（新）、`packages/user-service/src/auth/auth.service.ts`、`packages/currency-service/src/agent/agent-bindings.service.ts`（注释）；`packages/user-service/test/registration-pending.test.ts`（新）、`packages/user-service/test/auth.service.test.ts`、`packages/currency-service/test/agent-bindings.test.ts`；文档 `docs/superpowers/specs/2026-11-03-agent-invite-required-single-use-design.md`、`docs/design.md`（§7.2/§10.1 Redis 键表/§11.2 如涉及）、`docs/superpowers/plans/deviation-ledger.md`、本 spec/plan。
- **S2**：`packages/payment-service/src/refund/refund.service.ts`、`packages/payment-service/src/metrics/payment.metrics.ts`（注释）、`packages/payment-service/test/refund-state.test.ts`；`deploy/monitoring/prometheus/rules/ftl-alerts.yml`、`deploy/monitoring/grafana/dashboards/07-payment.json`（面板标题）、`scripts/verify-monitoring.mjs`、`tools/conformance/src/slices/slice-16-monitoring.ts`、`slice-18-gold-room.ts`、`slice-24-ads-relief.ts`；文档 `docs/superpowers/specs/2026-10-05-payment-spec.md`、`2026-10-05-payment-design.md`、`docs/design.md`（§7.7）、`docs/ops/first-deploy.md`、`docs/superpowers/plans/2026-10-05-post-payment-handoff.md`、`docs/superpowers/plans/deviation-ledger.md`、本 spec/plan。
- **S3**：`packages/user-service/src/auth/session-revocation.ts`、`packages/user-service/src/risk/device-bindings.service.ts`、`packages/user-service/src/risk/admin-risk.controller.ts`（注释）、`packages/api-gateway/src/gateway/session-revocation.subscriber.ts`、`packages/api-gateway/src/gateway/proxy.gateway.ts`、`packages/api-gateway/src/gateway/gateway.controller.ts`（注释，如提及不踢旧 socket）；`packages/user-service/test/session-revocation.test.ts`、`device-bindings.service.test.ts`、`risk-admin.test.ts`、`packages/api-gateway/test/session-revocation.subscriber.test.ts`、`proxy.gateway.test.ts`；文档 `docs/design.md`（§5.1/§7.1/§7.2/§10.1）、`docs/ops/emergency-playbook.md`、`docs/ops/first-deploy.md`、`docs/superpowers/plans/deviation-ledger.md`、`docs/superpowers/specs/2026-12-31-account-security-design.md`、`2026-12-31-session-sid-family-design.md`、`2026-12-31-session-revocation-realtime-design.md`、本 spec/plan。

## 8. 审查记录

### 设计对抗审查（2027-01-01，独立 reviewer）

结论：**阻断 0 / 高 3（H1–H3）/ 中 7（M1–M7）/ 低 5（L1–L5）**；追加用户裁决 U7（S2 cas_miss rejecting 退出自动回滚）、U8（S1 pending 扩展到所有注册 + 孤儿登记接受）、U9（S3 接受旧设备静默首绑残余）、U10（S2 不改管理面，runbook 走日志/SQL）。全部发现已吸收修订：

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| H1 | 高 | S2：`rejecting + cas_miss` 行仍会被循环⑦自动 `refund_rb`，若成功 = 金币退回+渠道已退 = 确定双付；原 spec 还断言「rb 成功落 rejected」 | 用户裁决 U7：`SELECT_REJECTING_SQL` 过滤 `last_error IS NULL OR last_error NOT LIKE 'cas_miss:%'`，cas_miss rejecting 行退出自动回滚，保留 rejecting/冻结金币/占槽转人工；正常 rejecting 行仍回滚；runbook 禁止手工补 rb；补测 apply 零调用/滞留 gauge/正常行仍回滚；已 rejected 双付形态人工登记/冻结同订单。 |
| H2 | 高 | S3：U4「只踢 WS」理由与残余不准确——旧设备持有效 refresh（客户端恒带 deviceId）或密码可在下一次 refresh/登录静默首绑回旧设备，新设备反 11005；解绑不保证迁移 | 用户裁决 U9：接受并如实登记；改写 U4/§2.3/§5/§6 与 runbook/first-deploy：解绑不是凭据撤销、旧设备可静默首绑抢回、丢设备/盗号须耦合客服重置密码（revokeAll）或封禁、解绑后尽快让新设备登录/刷新。 |
| H3 | 高 | S1：pending 仅带码路径；带码失败（已 bind+赠币）后无码重试生成新 userId 再发一次赠币/孤儿钱包 | 用户裁决 U8：pending userId 扩展到所有注册路径（有/无码均取/建/清）；带码失败→无码重试复用同 userId（同 actionId replay、保留前次绑定归属）；补 auth 用例（带码失败→无码重试、无码重试同 id）；孤儿绑定/钱包登记接受（无自动清理/告警）。 |
| M1 | 中 | S1：currency 幂等预检 RR 快照读；在途首发未提交时同 ownerId 并发重试可能瞬时 11006 已被使用（第三次收敛），与「TTL 内重试⇒already_bound」表述不符 | 已在 D3/§5 S1 并发登记残余（无双绑/无资金影响）；不改 currency 锁后复查（避免行为/指标路径变更）；顺序重试 already_bound 由 Task 1 契约测试钉住。 |
| M2 | 中 | S1：测试缺口（NX 竞败两分支、TTL 过期、手机锁命中/pending 键不等）与一处错误断言（bind 失败场景 create 只 1 次） | 已加 `registration-pending.test.ts` 直测助手全分支；auth 测试补 TTL 过期、手机锁命中、键不等、修正 create 次数断言（计划 Task 2 已列）。 |
| M3 | 中 | S2：计数/日志写在 DB 写之后，DB 写失败会丢告警/日志且异常上抛中断扫描 | 已改 D5/§3.2.1：先 `inc('cas_miss')` + error 日志，再 try/catch 写 `last_error`（失败 warn、不改变返回实际态）；补写失败用例（仍计/仍日志/仍返回/无 row 改写）。 |
| M4 | 中 | S2：固化点遗漏（`07-payment.json` 面板标题、payment-design 行 37/344-345/375、first-deploy `:1350` 段、slice-18`:159`/slice-24`:176` 注释、slice-18 名在场断言、conformance 单测不 import slice 需 grep 自证） | 已改 D6/D8/§3.2.3/§4.2/§6/§7 与计划补全；verify-monitoring 基线 318 checks 记录；grep 自检列入验证证据。 |
| M5 | 中 | S3：迟到/重投 device_unbind 事件可能误踢解绑后刚建连的新会话；多设备全踢未登记 | 已在 §5 S3/D10/§2.3 登记（新会话小概率被踢、重登即可无损失；多设备全踢；不新增过滤字段）；runbook 补解绑后尽快重登顺序。 |
| M6 | 中 | S3：gateway 类型允许任意 reason 带 version，过滤条件未排除 device_unbind；若直调带 version 会按版本过滤 | 已改 D10/§3.3.3：过滤条件显式 `event.reason !== 'banned' && event.reason !== 'device_unbind' && typeof event.version === 'number'`；proxy 测试加直接带 version 仍全踢用例。 |
| M7 | 中 | S3：`device-bindings.service.test.ts` fakeRedis 无 publish，实现后旧用例仍「静默绿」（publish 异常被 publishEvent 吞掉） | 已在计划/§3.3.4 强制 fakeRedis 加 publish mock，并断言顺位/payload/404 零 publish/DEL 失败仍 publish/publish 失败仅 warn；risk-admin 已有 failPublish 取证。 |
| L1 | 低 | S1/S3 文案与文档映射失准（sha256 无盐可枚举表述、仅解绑不改码仍 11006、design.md §11 实为错误码节且无残余节、batch3-risk-hardening 未涉及 device_unbind、服务返回 vs HTTP 响应） | 已统一改：无明文、与手机锁同口径散列；仅解绑需配新码/rotate 才可重试；design 残余写 §5.1/§7.7/§11.2；删 batch3-risk-hardening 引用；服务返回 `{previousDeviceId}`/HTTP `{code:0,data:{ok:true}}` 分述。 |
| L2 | 低 | S1 脏值覆盖非 CAS 并发覆盖窗口；TTL 是否续期未写明 | 已在 D1/§5/§3.1.1 明示「TTL 自首次写入起算、GET 复用不续期」；脏值覆盖非 CAS 极窄并发窗口登记。 |
| L3 | 低 | S2 告警无单号标签且管理面不返回 last_error/channel_refund_no，runbook 依赖日志/SQL | 用户裁决 U10 不改管理面；D6/D8/§3.2.3/runbook 明写「管理页不显示 last_error，需日志/MySQL 检索」；告警无 refund_no 高基数标签。 |
| L4 | 低 | S2 `REFUND_ROLLBACK_LAST_ERROR_SQL` 守卫后 cas_miss 行 rb 失败不再更新 last_error，仅日志可查 | 已在 §5 S2/D5 明示「last_error 停留 cas_miss 线索；rb 错误仍 replayAnchor error 日志/状态 rejecting/滞留告警可见」；测试捕获 logger 断言 rb 失败日志仍在（正常 rejecting 行既有用例保留）。 |
| L5 | 低 | S3「旧连接留至下次握手/HTTP」措辞不准；admin-risk.controller/gateway.controller 注释需同步 | 已改 §5 S3 措辞为「留至客户端断开/重连或空闲回收」；文件清单补 `gateway.controller.ts` 注释；计划 Task 7/9 同步注释。 |

修订后进入实现计划与计划对抗审查（计划已同步吸收 U7/U8/U9/U10 与上述修订）。

### 代码审查记录（2027-01-02，独立 reviewer，范围 `9e739f5..67cba21` + Minor 修复）

结论：**Critical 0 / Important 0 / Minor 7（M-1–M-7）**，全部 Minor 已于修复提交处置：

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| M-1 | Minor | S2 MySQL `LIKE 'cas_miss:%'` 的 `_` 通配与测试 fake `startsWith` 不完全等价（`casXmiss:` 也匹配；保守方向） | 已在 §5 S2 登记为 `_` 通配容忍（代码只写 `cas_miss:` 字面量；不改 pinned SQL/测例；真库权威轮验证）；`refund.service.ts` 常量旁注释注明。 |
| M-2 | Minor | risk-admin `publish 失败只 warn` 用例未断言 warn 日志（标题/计划要求） | 已补 `captured.records` warn 断言含 `session revocation publish failed`。 |
| M-3 | Minor | `device-bindings.service.test.ts` publish 失败用例未断言 warn 含 `device_unbind` | 已补 `warn2` 含 `device_unbind` 断言。 |
| M-4 | Minor | S2 `refunded` 幂等用例只 seed `last_error=null` 未覆盖既有 `unknown:...` 保持不变；CAS 日志断言未含 refund_no/`channel_refund_no=`/`token` | 已扩展为遍历 `last_error ∈ [null,'unknown: 旧摘要']` 并断言保持原值/不计 `cas_miss`；日志断言补 `row.refund_no`、`channel_refund_no=2026100622001799999`、`not /token/i`。 |
| M-5 | Minor | S1 缺「create 成功后设备闸抛 11005 仍清理 pending」保护测试 | 已加用例：`deviceBindings.checkOrBind` 抛 `DEVICE_MISMATCH`，断言 11005、`repo.create` 1 次、pending 键已删（clear 在设备闸之前）。 |
| M-6 | Minor | 计划执行状态 9 个完成任务未勾选 | 已在本修复提交更新计划执行状态（Task 1–10 勾选；Task 11 待全量验证后勾选）。 |
| M-7 | Minor | `refund-state.test.ts` 用例标题「refund_total 四值」与新增 `cas_miss` 第五值不符 | 已改为「既有四值写点（cas_miss 另测）」，文件头 ⑬ 说明同步。 |

核实通过项摘要：S1 `registration-pending` 分支/幂等/测试判别力；S2 CAS 失手计数/日志先于 DB 写/两条守卫 SQL/double-pay 防护（U7）/72h 边界/告警 340 checks/slice 计数/文档口径；S3 事件发布/解析严格性/全踢与版本过滤/多连接测试/文档；无越界（协议/配置/迁移/RPC/客户端/admin/conformance 被测实现零改动）；10 个提交均带 attribution；工作区干净。

> **【2027-01-02 第十四批注记 · 解绑标记管理手柄】**新增管理详情只读 `unbindMarker`（旧设备+剩余 TTL）与 `DELETE /api/admin/risk/users/:userId/device-unbind-marker`（policy P-r6 严格单段 super_admin|operator；只 DEL `risk:unbind:{userId}`、不删绑行/不动 `risk:binding`/不动令牌/不 revokeAll；无标记幂等 200 no-op 不审计，有标记先写 `risk_actions(unbind_clear,{previousDeviceId,readFailed})` 审计后 DEL，DEL 失败 warn 仍 200；审计动作全集/下拉/文档同步）；原「无 admin 清除手柄」残余关闭，滚动升级旧网关/旧 user-service 窗口与审计/DEL 非原子残余登记；详见 `2027-01-02-batch14-refund-reconcile-unbind-marker-orphan-pending-design.md`。

> **【2027-01-02 第十四批注记 · pending 侧车键 + 孤儿只读对账】**第十四批将 pending 主键回归纯 UUID 并把 grant 快照迁到侧车 `register:pending:grant:{hash}`（2-key Lua；兼容 legacy JSON；旧 pod 兼容主窗口关闭，旧 pod 不读侧车/只删主键残留残余登记）；孤儿绑定/钱包新增管理面只读 `GET /api/admin/wallet/reconcile/orphans[.csv]`（15 分钟在途时窗、`owner_type='user'`、limit≤200、只读不清理/不改资金）。详见 `2027-01-02-batch14-refund-reconcile-unbind-marker-orphan-pending-design.md`。

**【2027-01-03 第十五批注记】**（1）退款：`unknown:` 行驳回须显式确认（`confirmUnknownRisk:true` + 非空 `note`，否则 409/15009 或 400，行保持原态；确认后 confirmed claim 仍排除 cas_miss + inline rb；rb 失败覆盖 unknown 标记并进循环⑦）；`refreshRefundGauges` 调用点安全包容错（已提交结果/扫描后续循环不受影响，下轮纠正；告警可能假阴性）；`payment_refund_unreconciled` 增 `rejected_cas_miss`/`rejected_unknown`/`approved_unknown_stale`（规则仍 47 条 = 44 类）；不新增人工终态手柄/不自动重退/不自动回滚渠道事实/不自动改本地态。（2）设备解绑标记：单段 Lua 原子读（`READ_UNBIND_MARKER_LUA`；空串/失败语义保持）；清除审计 detail 增 `outcome`（attempted/cleared/del_failed；INSERT→DEL→UPDATE by insertId；失败 warn 保留 attempted；响应仍 200 `{ok:true}`）。（3）孤儿只读对账端点 `GET /api/admin/wallet/reconcile/orphans[.csv]` 权限收窄 `super_admin|operator|finance`（policy P-w1；viewer 403；UI 门面；旧网关滚动窗口残余登记）；面板/导出维持只读，CSV 同 query limit=50 非全量。（4）pending：`freezePendingGrant` 异常有限重试（[100,300]ms≤3 次/不阻断/失败 warn）；legacy JSON 主键经 `NORMALIZE_LEGACY_PENDING_LUA` 归一回纯 UUID（先侧车后主键、保留 TTL、grant:null 保留既有侧车、0/异常重读当前值、旧 pod 兼容矩阵）；旧 pod 滚动按实际 maxUnavailable:0/maxSurge:1 重叠窗口文档化。详见 `2027-01-03-batch15-refund-unknown-reconcile-unbind-audit-orphan-pending-design.md`。
