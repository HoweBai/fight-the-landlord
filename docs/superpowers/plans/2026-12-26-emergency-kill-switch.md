# 紧急止血开关实现计划（2026-12-26，v1.1）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> 依据：`docs/superpowers/specs/2026-12-26-emergency-kill-switch-design.md`（v1.1）。
> 流程：每任务 TDD（红 → 绿 → 提交），不夹带无关重构；提交尾行 `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。

**Goal:** 落地全站维护闸 `site.maintenanceEnabled`、注册闸 `auth.registerEnabled`、客户端/后台/文档/运维手册与 ConfigCache 版本守卫。

**Architecture:** 两严格 boolean 配置键（协议 + 种子迁移 + admin 控件/页签）；api-gateway 新增 `MaintenanceMiddleware`（链上最先）+ WS 握手/既有连接入局拦截；user-service 注册入口最前检查；网关/user-service ConfigCache 版本单调守卫；客户端固定文案 + 连接死态；playbook。

**Tech Stack:** TypeScript、NestJS、Vitest、uni-app/Vue、静态 admin、TypeORM 迁移。

## Global Constraints

- 本环境测试：`npm -C <pkg> test` / `npm -C <pkg> run lint`；依赖 dist 的探针先 build protocol/shared；admin 用 `node scripts/verify-admin-static.mjs`、`node scripts/verify-agent-static.mjs`、admin probe。
- 键：`site.maintenanceEnabled`（严格 boolean，种子 false）、`auth.registerEnabled`（严格 boolean，种子 true）；不进 `CLIENT_CONFIG_KEYS`（23 键）；`LEGACY_CONFIG_KEYS` 16 不变；`CONFIG_KEYS` 174→176。
- 错误码：`SERVICE_MAINTENANCE=10009`（503，TOAST）、`REGISTER_DISABLED=11008`（403，TOAST）。
- 维护闸：只拦新 HTTP（除豁免）+ 新 WS 握手 + 既有 WS 的 `room.match/room.match.extend/room.unmatch/room.join`；不主动断开既有连接；`game.*`/`room.leave` 放行；豁免 `/api/admin/*`、`/api/health`、`/api/health/live`、`/api/config`、`/api/config/boot`（复用 `public-paths.ts`）。
- 失败语义：快照 null/缺键/坏值 ⇒ 默认（维护 false、注册 true）；last-good 继续；版本单调守卫丢弃 `res.version < appliedVersion`（历史 v1.1 全局口径；2026-12-26 代码审查已按 key 版本比较订正，见文末实施记录；2026-12-31 第六批补齐 payment / room / robot / currency 四服务）。
- 迁移文件不导出辅助函数/额外类；时间戳 `1799700000000`。
- 两新码进 `copy.ts` 的 `FIXED_COPY`；`agent/app.js` `ERROR_TEXT` 补 10009，且 `verify-agent-static.mjs` 补断言。
- 兼容 `/api/healthz` `/api/configx` `/api/adminx` `/api/agent/*` 不被豁免；OPTIONS 预检不改写；日志剥 query。
- 不做：独立登录闸、WS>8000 自动暂停、自动踢线、客户端配置下发、管理页独立控制台。
- 每任务一个 commit；阶段完成后更新勾选。

## Review Focus

1. 维护中间件先 `requestPath(req)` 剥 query；近邻路径不豁免；OPTIONS 预检经真 Nest 链 + enableCors 验证不被改写。
2. WS 握手测试带 `clientPlatform:'app'` + 有效 token：维护开 ⇒ 10009 且 `session.isActive`/`clientGate.allows`/`jwt.verify` 未调用；维护关+端闸关 ⇒ 10008 反向对照；维护拒绝不增 `client_gate_blocked_total`。
3. 既有连接：`pendingOutbound` 入队分支**之前**拦截入局四类（含 roomSock 未连接窗口）；ack 回 `{code:10009,message:'系统维护中，请稍后再试',data:null}`；无 ack 尽力发 `system.error{version:0,payload:{code:10009,message}}`；`game.play`/`room.leave` 照常转发；不 disconnect。
4. ConfigCache 乱序 deferred 并发（先发 v1 挂起、v2 完成、再 resolve v1）不得回退；stale 分支不重置 `warnedWhileEmpty`/不排退避定时器；维护开→关→开终态正确。
5. 注册闸关：未调用 Redis `SET`（手机锁）、`findByPhone`、currency/agent/落库；登录/refresh/reauth/logout 照常；`HTTP_STATUS[11008]=403`（在 `auth.controller.test` / `toHttpException` 断言）。
6. `playerMessage(10009,{serverMessage:'site maintenance'})` 返回中文固定文案；10009 丢失 `system.error`（只 disconnect）客户端进 dead、不自动重连、中性文案；admin 新键在真实 DOM 渲染为 bool 开关（非 JSON 输入框）。

---

### Task 1：配置键批次（协议 + 配置服务 + 后台 + 文档闸，同批提交保持全绿）

**Files**
- Modify: `packages/protocol/src/config.ts`、`packages/protocol/src/config.test.ts`（两处 174：:18 与 :877-879）、`packages/protocol/src/mahjong/profile.test.ts`、`packages/protocol/src/mahjong/sx-protocol.test.ts`
- Create: `packages/config-service/src/migrations/1799700000000-EmergencyKillSwitchSeed.ts`
- Modify: `packages/config-service/test/helpers/config-probe.ts`（SEED 增两行；`seedDb` 在此）、`packages/config-service/test/platform-config.service.test.ts`（SEED + 176 行断言/注释）、`packages/config-service/test/admin.controller.test.ts`（补 PUT 两键 → saved + config_changes 审计 + 广播断言）
- Modify: `admin/app.js`（`CONFIG_IA` risk 域**末尾**追加 emergency 页签，`keys` 保持单行数组；`CONFIG_CONTROLS` 两键 bool；`CONFIG_NOTES` 两条各 4 行；不动 `STRUCT_META`/`STRUCT_KEYS`）
- Modify: `scripts/verify-admin-static.mjs`（176/160/160/143/87 与清单两键、`160=143∪17`、risk 域页签断言）、`scripts/admin-config-tabs-probe.mjs`（SNAPSHOT 注入两新键并新增「风控安全 → 紧急止血」真实 DOM 子用例：bool 开关非 JSON 输入、改值保存/还原）
- Modify: `docs/games/mahjong.md`（174→176）、`packages/shared/src/mahjong/doc-sync.test.ts`（两处 174→176）

- [x] 写红测：protocol config.test 完整键清单追加两键（按键序末尾）与 176；parseConfigValue 严格布尔；profile/sx 测试 176；迁移测试 up/down/幂等/version；config-probe/platform SEED 两行与 176；admin PUT 两键审计广播；更新 verify-admin-static 计数与 probe 断言；shared doc-sync 176。
- [x] 跑 `npm -C packages/protocol test`、`npm -C packages/config-service test`、`node scripts/verify-admin-static.mjs` 确认红。
- [x] 实现：两键与解析；迁移（照 1799600000000 骨架、INSERT IGNORE、MAX version、down 删除、无额外导出）；SEED；admin 三处；verify 脚本与 probe；mahjong 文档 + doc-sync。
- [x] 跑 protocol/config-service/shared doc-sync、`verify-admin-static.mjs`、probe 至绿；build protocol/shared。
- [x] Commit：`feat(config): 新增全站维护/注册止血配置键（协议/种子/后台/文档）`

---

### Task 2：错误码批次（协议 + 客户端文案/连接 + 代理门户 + 协议文档，同批提交）

**Files**
- Modify: `packages/protocol/src/errors.ts`、`packages/protocol/src/errors.test.ts`
- Modify: `apps/client/src/net/copy.ts`（`FIXED_COPY` 两码）、`apps/client/src/net/connection-copy.ts`（三处：canRetry、message 分支、connectionKickMessage）、`apps/client/src/stores/auth.ts`（照 10008 固定文案优先）
- Modify: `agent/app.js`（`ERROR_TEXT[10009]`）、`scripts/verify-agent-static.mjs`（补 10009 中文文案断言）
- Modify: `docs/client-protocol.md`（按 `| \`10009\` | ... |` 普通反引号格式加两行）
- Test: `packages/protocol/src/errors.test.ts`、`apps/client/test/copy-coverage.test.ts`（关键码硬编码加 10009/11008 必须在 FIXED）、`auth-error-copy.test.ts`、`connection-copy.test.ts`/`connection-dead.test.ts`/`connection-rejected.test.ts`（补 10009：可重试、固定文案、只 disconnect 无 system.error 时 dead 且不自动重连/中性文案）、`apps/client/test/protocol-doc-sync.test.ts`

- [x] 写红测：errors SPEC_CODES + TOAST；copy-coverage 关键码与 `playerMessage(10009,{serverMessage:'site maintenance'})` 固定中文；11008 文案；connection 死态/踢线 10009 可重试与丢失帧负对照；auth 登录/注册 toast；protocol-doc-sync 两行。
- [x] 跑 protocol/client 定向测试确认红。
- [x] 实现：errors 枚举/CLIENT_ACTION；client copy/connection-copy/auth；agent ERROR_TEXT + verify-agent-static；docs/client-protocol.md。
- [x] 跑 protocol errors、client 定向、`node scripts/verify-agent-static.mjs` 至绿。
- [x] Commit：`feat(errors): 增维护/注册闸错误码与客户端固定文案处置`

---

### Task 3：ConfigCache 版本单调守卫（网关 + user-service）

**Files**
- Modify: `packages/api-gateway/src/config/config-cache.service.ts`、`packages/user-service/src/config/config-cache.service.ts`
- Test: 两包 `test/config-cache.test.ts`

- [x] 写红测：应用 v2 后迟到 v1 丢弃（快照保持 v2、`warnedWhileEmpty` 不重置、不排退避定时器）；deferred 并发：v1 挂起、v2 完成、resolve v1 后仍 v2；同版本刷新允许；维护开→关→开快速切换终态正确。
- [x] 实现两处 `appliedVersion` 守卫（只应用 `appliedVersion === null || res.version >= appliedVersion`；stale 仅 warn 返回）。（历史 v1.1 全局口径：2026-12-26 代码审查已改为按 key 版本比较 `appliedKeyVersions`，见文末实施记录；2026-12-31 第六批补齐四服务。）
- [x] 跑两包 config-cache 测试至绿。
- [x] Commit：`fix(config-cache): 丢弃旧版本快照响应防止闸状态回退`

---

### Task 4：网关维护闸

**Files**
- Create: `packages/api-gateway/src/auth/site-gate.service.ts`、`src/auth/maintenance.middleware.ts`、`src/metrics/maintenance.metrics.ts`（`ReturnType<typeof createCounter>` 显式标注，防 declaration TS2742）
- Modify: `src/app.module.ts`（链序 `MaintenanceMiddleware → ClientGateMiddleware → Jwt → AdminAuth → AgentAuth → HttpRateLimit`）、`src/gateway/proxy.gateway.ts`
- Test: 新 `test/maintenance.middleware.test.ts`、新 `test/proxy.gateway.maintenance.test.ts`（或扩展）；`test/client-gate-order.gate.test.ts`（EXPECTED_ORDER 首枚、good 字面量）；`test/proxy.gateway.test.ts:186`、`test/client-gate.socket.test.ts:144`、`test/ws-allow-request.test.ts:227`（`ProxyGateway` **第 5 参** `SiteGateService` 同步）

**Interfaces**
- `SiteGateService`（注入 `ConfigCacheService`）：`maintenanceEnabled(): boolean`（仅值恰 `true` 为真；null/缺/坏 false）。
- `ProxyGateway` 构造第 5 参 `SiteGateService`（或明确实际参数序，按现有构造在计划实现时核对；保证全部夹具同步）。
- `maintenanceBlockedTotal{transport="http"|"ws"}`。

- [x] 写红测（中间件，真 Nest 链 + enableCors）：维护关放行；开 ⇒ 普通路径 503 + `{code:10009,message:'系统维护中，请稍后再试',data:null}`；豁免 5 路径放行；`/api/healthz` `/api/configx` `/api/adminx` `/api/agent/login` 拦；`?query` 判定与 warn 日志无 query；OPTIONS 不被改写；null/缺键/坏值放行；维护+端闸都关 ⇒ 10009 非 10008；计数 +1；warn 限频（同 transport 5s 内 1 条，实例字段便于重置；计数不丢）；`maintenanceBlockedTotal.reset()`。
- [x] 写红测（WS）：维护开 + 有效 token + `clientPlatform:'app'` ⇒ `system.error{10009}` 并断，spy 断言 `session.isActive`/`clientGate.allows`/`jwt.verify` 未调、`client_gate_blocked_total` 不增；维护关+端闸关 ⇒ 10008；维护关 ⇒ 正常；**既有连接**（真 handleConnection 后翻转快照）：不 disconnect，`game.play` 转发；`room.match`/`room.match.extend`/`room.unmatch`/`room.join` 在 `pendingOutbound` 入队**之前**拦截（覆盖 roomSock 未连接窗口），ack 回错误信封、不转发、计数 +1；无 ack 时 `system.error{version:0,payload:{code:10009,message}}`；`room.leave` 转发。
- [x] 跑 gateway 定向确认红。
- [x] 实现：指标/服务/中间件/AppModule/ProxyGateway；中间件 `requestPath` → 豁免 → 判定 → inc + 限频 warn + 抛 `ServiceUnavailableException({code,message,data:null})`；WS 握手在 disconnect 监听后、端闸前；消息回调在最前检查入局四类。
- [x] 更新 order gate 与全部构造/DI 夹具；跑 gateway 全量 + lint 至绿。
- [x] Commit：`feat(gateway): 全站维护闸（HTTP/WS 握手/既有连接入局拦截）`

---

### Task 5：user-service 注册闸

**Files**
- Modify: `packages/user-service/src/config/config-cache.service.ts`、`auth/auth.service.ts`、`http/errors.ts`、`metrics/player.metrics.ts`
- Test: `test/auth.service.test.ts`、`test/auth.controller.test.ts`（11008→403 映射）、`test/config-cache.test.ts`、`test/registration-metrics.test.ts`

- [x] 写红测：关 ⇒ `DomainError(11008)`、Redis `SET`/`findByPhone`/currency/agent/落库均未调、`user_registration_failures_total{reason="register_disabled"}` +1；开/缺键/坏值照常；登录/refresh/reauth/logout 关态照常；`toHttpException(DomainError(11008))` status 403；config-cache getter 严格 boolean。
- [x] 跑定向确认红（同步更新 configCache 假对象）。
- [x] 实现 getter、`register()` 最前检查（`acquirePhoneLock` 之前）、HTTP_STATUS、指标 help。
- [x] 跑 user-service 全量（bcrypt env 失败如实记录）+ lint 至绿。
- [x] Commit：`feat(user): 注册暂停开关（auth.registerEnabled）`

---

### Task 6：文档、运维手册、roadmap 与 conformance

**Files**
- Create: `docs/ops/emergency-playbook.md`
- Modify: `docs/design.md`（§7.5 两键、§11.2 两码、§7.1/§5.4 维护闸说明）、`docs/superpowers/plans/2026-10-02-post-mvp-roadmap.md`（M0.3 收口）、`docs/ops/first-deploy.md` / `README.md`（playbook 链接）、`deploy/monitoring/prometheus/rules/ftl-alerts.yml`（WS alert runbook 指向 playbook，保留历史措辞）、`docs/superpowers/plans/deviation-ledger.md`（登记其他服务 ConfigCache 竞态、旧端中性文案、边界）
- Conformance:
  - `tools/conformance/src/slices/slice-39-mahjong-parallel-config.ts:887,2246`（及注释 :717/:795/:2243）：改成 `CONFIG_KEYS.length` / down `CONFIG_KEYS.length - 10`（176/166），不再硬编码 160/170；
  - 扩展 `slice-26-client-gate.ts`：维护开 ⇒ 普通 HTTP 503/10009、豁免管理/健康、WS 新连拒、关维护恢复、注册闸关 11008 且登录成功；正常路径 GET 复验 `site.maintenanceEnabled=false`、`auth.registerEnabled=true`，`finally` 兜底还原（照 slice-26 既有硬还原纪律 :11-18/:655-698）；既有对局继续场景若无 game driver 则明示放手工验收（不造弱判据）；baselines `full.slice-26-client-gate` 是下限，**不加断言则不改**；若扩展改变用例数按真栈/纪律记录（本机无 Docker 时如实登记未跑）。

- [x] 写 `emergency-playbook.md`（事故矩阵、管理页路径、预期/不涉及范围、验证、恢复；D15 边缘不覆盖面；既有连接/断线重连边界；5xx 告警预期；维护期避免滚动发布/HPA 并核对新 Pod `config snapshot applied (version=…)`；Redis 故障管理面也被既有 admin 限流 fail-closed 的降级）。
- [x] 更新文档/roadmap/alert/ledger；跑相关 doc-sync（已随 Task 1/2 绿）、`node scripts/verify-monitoring.mjs`（若适用）、`node scripts/ledger-counts.mjs`。
- [x] 更新 conformance slice-39 与 slice-26；`node --check` 或 tsc/测试范围内验证（conformance 本机不可真栈跑则记录）。
- [x] Commit：`docs: 紧急止血运维手册与协议/设计/台账/一致性测试同步`

---

### Task 7：全量验证、代码审查与修复

- [x] 构建 protocol/shared 后全量：`npm -C packages/protocol test`、`shared test`、`config-service test`、`api-gateway test`、`user-service test`（记录 env 失败）、`apps/client test`（仅基线 `app-endpoint` 失败）、`apps/client run lint`、`node scripts/verify-admin-static.mjs`、`node scripts/verify-agent-static.mjs`、`node scripts/verify-monitoring.mjs`（若适用）、`node scripts/admin-config-tabs-probe.mjs` 与其它 admin probe。
- [x] 派独立 reviewer 审 `BASE..HEAD` diff；Critical/Important 必须修并补测试，记录到 spec/plan。
- [x] 修复后复跑受影响测试与全量；工作区干净；Commit。
- [x] `git push origin dev`；`bash scripts/deploy/deploy-dev.sh` 部署测试服；记录 tag 到文档并提交（按仓库惯例）。

---

## 计划审查记录（2026-12-26 独立 reviewer）

- 阻断 1：原 Task 1 单独提交导致 client copy-coverage / protocol-doc-sync / admin verify / config-service 键集多处红 → 重构为「配置键批次」「错误码批次」两个可独立绿提交，并含 admin/doc-sync 同批。
- 高 2：漏 `slice-39` 硬编码 160/170 → Task 6 改 `CONFIG_KEYS.length` 与 `-10`。
- 高 3：conformance 维护/注册闸可执行性 → Task 6 明确 slice-26 扩展、还原纪律、baselines 下限口径、既有对局 driver 限制。
- 高 4：WS 测试判别力与落点 → Review Focus 2/3 + Task 4 明确 `clientPlatform`/有效 token/jwt.verify 未调、双向对照、`pendingOutbound` 之前拦截、`ProxyGateway` 第 5 参、指标 ReturnType、真 Nest 链 + enableCors OPTIONS。
- 高 5：`verify-agent-static` 补 10009 与 Task 7 增跑 `verify-agent-static`/`verify-monitoring`。
- 高 6：admin 备注两条各 4 行；risk 域 emergency 页签末尾且 keys 单行；probe 挂接明确扩展既有 probe 注入两键。
- 中低 7–11：Task 3 deferred 并发/不重置 warnedWhileEmpty；Task 2 补丢帧负对照与 connection-copy 三处；Task 1/2 落点精确化（config-probe SEED、PUT 审计广播、auth.controller 11008→403、两处 174、client-protocol 反引号格式、doc-sync 先红后绿、限频实例字段与 ack/system.error 形状）。均已并入。

## 实施完成与代码审查记录（2026-12-26）

- 实现提交：`022e6eb`（配置键/迁移/后台/文档闸）→ `bda5eba`（错误码/客户端文案/代理门户）→ `e28b4de`（ConfigCache 守卫）→ `b5e7627`（网关维护闸）→ `013528a`（注册闸）→ `8e8457d`（运维手册/文档/conformance/台账）。背包占位移除为独立提交 `cd2952a`。
- 全量验证：protocol 512、shared 836、config-service 520、api-gateway 525、user-service 474（`auth.controller/auth.service` 因本机缺 bcrypt 原生二进制未加载，已静态核对 + lint 通过）、apps/client 2460（仅既有 `app-endpoint.test.ts` 环境失败）、`vue-tsc`、admin static 967、agent static 113、monitoring 303、全部 admin probe、conformance 纯函数 70 + tsc。
- 独立代码审查（reviewer）：**Critical 0**；Important 3 已修：
  1. ConfigCache 版本守卫改为**按 key 版本比较**（同全局 MAX 下两键交替写不互相回退；补同全局 MAX 旧快照晚到用例）；
  2. WS 测试改用 `peer.connected=false` 真验证 roomSock 未连接窗口不入队、补 `client_gate_blocked_total` 不增与 WS warn 限频断言；
  3. slice-26 G 组补维护期新 WS 拒绝、注册闸关时登录成功、基线 GET 复验、`maintenance_blocked_total` 检查，注册轮询改用既有账号手机号（零副作用）。
- Minor 处置：playbook 豁免路径改精确、去掉 X-Admin 示例、补匹配票边界；app.module 顺序注释同步；protocol 新键严格 boolean 用例；admin probe 补草稿还原；计划勾选更新。
- 已知边界（见偏差台账）：其他服务 ConfigCache 同族竞态未改（2026-12-31 第六批已补齐 payment / room / robot / currency 四服务按 key 版本守卫并关闭）；conformance 新断言本机无 Docker 真栈未跑；旧客户端未知码中性文案；维护不覆盖 Caddy 直连面。

## 部署记录（2026-12-26）

- 测试服部署：`dev@0a328c3` → tag `dev-0a328c3`（GitHub images 构建）→ `deploy-dev.sh` 首次 SSH 拉取连接重置失败，重跑成功；冒烟三条第 2/60 次通过；钉 IP 复核 `/api/health` 200、`/admin/app.js` 与 tag 逐字节一致（sha256 `18b2582debd1…`）；旧镜像清理保留 `dev-0a328c3` / `dev-d72b538`（删除 14 个旧引用，失败 0）。
- 说明：本机无 gh CLI，使用 `.superpowers/bin/gh` 公开 GitHub API 等价完成构建等待；conformance 新增断言未在真栈运行（本机无 Docker），已登记台账。
