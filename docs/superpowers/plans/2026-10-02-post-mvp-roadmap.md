# 后 MVP 执行路线图

> 版本: v2（2026-10-02）· 状态: **已落盘，待逐项开工**
> 真源：`docs/appendix/platform-roadmap.md`（范围与坑清单）+ `docs/design.md`（唯一权威）。
> v1 → v2 经**依赖审计逐条修订**（问题全在「前置断言」层面；骨架未变）。修订点以「修订：」标注。

**启动方式（每一项）**：按本仓流程立项 —— **设计 → 审设计 → 规格 → 审规格 → 计划 → 审计划 → 实现 → 自测**；
开工前先读附录 §6 中该功能对应的「无法直接实施」条目（见文末映射）。

## 开局前需要用户拍板的两处（原三处：M0.2 项已裁决）

> **已裁决（2026-10-03）**：M0.2「最小日志告警」**不做**；**真监控系统**整体排入后续规划 —— 新增「**监控片**」，位置 = **P1′ 与 P2′ 之间**（见下）。

1. **P1 记录**：记录范围 / 保留期 / 敏感级 —— 对局手牌（actionLog）全量入库吗？存多久？（隐私面：未来 deviceId；现有手机号）
2. **P2 支付**：范围 = **只做充值**（推荐，合规面最小）还是含提现/退款/超时回滚？渠道商户号申请需要用户（实名主体）完成。

## M0′ 轻量增收（四项里只有一项真是「现在就能做」）

- **M0.1 安全扫描进 CI** —— ✅ **已完成（2026-10-03，`feat/security-scan`）**。落地口径（开工前原文）：加进**现有** `ci.yml` 的 **job**（⚠️ 不新建 workflow 文件：
  文件集合被 `slice-07.4-pipeline` 的闸恰好钉死，新建须同提交改闸 + baselines）；用 **`pnpm audit`**（锁文件是 pnpm）；
  Trivy/gitleaks 同类处理；ZAP 渗透后置。
  - **落地形态**：`security-scan` job 三路全阻断——门脚本 `scripts/security/check-audit.mjs`（`pnpm audit --prod` 的 critical/high 清零 + 单条机器可读豁免）· gitleaks v8.30.1 钉版全历史（两条带理由允许项）· trivy v0.75.0 钉版 config（判据 C1–C25）；存量修到 high 全绿（Nest 10→11 全家族 + overrides + sqlite3/vite 版本 + 8 个 Dockerfile 非 root 化与 apt `--no-install-recommends`）。
  - **唯一豁免与复查触发**：vite/1123525（GHSA-fx2h-pf6j-xcff，vite dev server 的 Windows 旁路；机器可读登记在 `scripts/security/audit-exceptions.json`）——**复查触发 = `@dcloudio/vite-plugin-uni` 的 vite peer 放宽到含 6（或 uni 官方声明支持 vite 6）⇒ 重审本豁免并升 6.x**。
  - **下次发布注意（一次性运维）**：门口（edge）已非 root 化 ⇒ **升级前部署过的机器**需做一次 `/data` 卷属主迁移（手册 `docs/ops/first-deploy.md` 详注 ⑨；未迁移窗口内门口起不来、小时备份的 caddy-tar 步会失败，迁移即恢复；全新机器不需要）。
- **M0.2 告警判据** —— 🔶 **已裁决（2026-10-03）：不做**（放弃「最小日志告警」；**真监控系统**整体排入后续规划 —— 见「监控片」，位置 = P1′ 与 P2′ 之间）。本条的观察手段职责（P5 指标型触发、M0.3 的 WS 条款）一并**移交监控片**。
- **M0.3 紧急止血开关族** —— 修订：不是「加键即可」。逐项标消费方与成本：
  - 暂停匹配 / 暂停自动开局：消费方 room-service（已有配置缓存）⇒ **真·加键即可**；
  - 暂停注册 / 暂停登录：消费方 user-service **无配置客户端（连 RPC 都没有）** ⇒ **新消费方接线**（或改网关拦截）；
  - WS 连接数 >8000 暂停登录：**需全局连接计数** ⇒ 依赖**监控片**的采集面（2026-10-03 裁决：M0.2 不做、并入监控片 ⇒ 该条顺延至监控片落地后）。
  - ✅ **2026-12-26 收口（`docs/superpowers/specs/2026-12-26-emergency-kill-switch-design.md`）**：
    暂停匹配/自动开局已有 `game.*.enabled`；暂停注册新增 `auth.registerEnabled`；
    「暂停登录」不设独立键，统一用全站维护闸 `site.maintenanceEnabled`（影响面为全站，原「user-service 无配置客户端」判断已过时——现已有 `ConfigCacheService`）；
    WS>8000 **明确不做自动暂停登录**（保留 4000/8000 告警 + K8s HPA + 人工按 `docs/ops/emergency-playbook.md` 处置）；
    全站维护只拦新/入局动作、不踢在途；边缘 Caddy 直连面不在覆盖范围（见 playbook）。
- **M0.4 管理面变更历史** —— ✅ **已完成（2026-10-05，并入第 ③ 步「财务后台 + RBAC + 审计」；本机 master 已落地、待打 tag 上线）**。开工前口径（原文）：修订：缩为「配置变更历史表（时刻 + 旧值→新值）」；actor（谁）等 P2 多管理员 RBAC；或整体并入 P2 与 RBAC 同片，避免做两遍 —— **按后者执行**。
  - **落地形态**：`config_changes` 表（`key` / `old_value` / `new_value` / `actor` / `created_at`）——配置 `PUT` 同事务写、旧值经 `FOR UPDATE` 锁定读（防并发错位行）；管理页新增「审计 → 配置变更」页签（过滤 + CSV 导出）。「时刻 + 旧值→新值」两半齐；actor（谁）**随 RBAC 一并落地** = 网关注入的登录管理员**用户名**（多账号 + 四角色同片交付，见 P2′ 行）。

## P1′ 运营地基：记录 → 风控

- **记录**（第一步正确）—— ✅ **已完成（2026-10-03，分支 `feat/records`）**。开工前口径（原文）：
  - 先裁「记录范围/保留期/敏感级」（见上文拍板项 2）；
  - 存储 **先落 MySQL**（在备份伞内；Mongo 会逃出备份范围 —— 留 P5 触发）；MySQL 无 TTL 索引 ⇒ 自建清理；
  - schema **定死 `isRobot` 字段**（P3 榜过滤直接复用，别返工）；
  - 采集有设计题：`SettlementResult` **无 userId**（座位维度）⇒ 需与房间座位表联接；机器人身份取 `session.botIds`。
  - **落地形态（三行）**：① **写入链** = `game.ended` 附 `record` 信封（发牌快照）→ room 组装（按座位对齐）→ RPC `record.write`（room → user，**3101 重挂**）→ user **事务**写两表（幂等 `(room_code, game_version)`、昵称快照）；② **读取面** = `GET /api/records/mine`（经网关、**只本人**、keyset、白名单 DTO —— `isRobot`/`deviceId` 永不出站）+ 客户端**第 5 页「历史战绩」**（大厅头像入口）；③ **保留期** = 配置中心**第 10 键** `record.retentionDays`（默认 365 天）+ user-service 自调度清理任务（多实例安全）。
  - **引用（三件套）**：计划 `docs/superpowers/plans/2026-10-03-records.md` · 规格 `docs/superpowers/specs/2026-10-03-records-spec.md`（v1.1）· 设计 `docs/superpowers/specs/2026-10-03-records-design.md`（v1.2）；台账 N49–N52；设计侧登记 = `design.md` §7.6。
- **风控**（修订：真正第一步是「数据/维度链」）—— ✅ **已完成（2026-10-05，本机 master 已落地、待打 tag 上线；谓词默认关，生产开启按手顺）**。开工前口径（原文）：
  - 谓词框架 = 新框架 + **选择形态改造**（现为确定性 `slice(0,3)`；目标是「随机凑→判定→扔回」）
    + **`match:rejected` 写入**（MVP 明确未写）；
  - 同 IP 谓词 ← **IP 透传链**（网关→room-service→meta 新字段；现链路无 IP）；
  - 同设备指纹 ← **deviceId 采集链**（客户端生成持久化 + 协议新字段 + 服务端落 meta；隐私面随拍板项 2）；
  - 异常检测（胜率/局数类）← 硬依赖 P1 记录；频率面（20 次/5 秒等）**已实现**（五维限流）；
  - 申诉流程：含或明说「不做」（需用户裁）；
  - 其余谓词：近期交手（P1 后低成本）；地理 500m（前置 = region 分区 + §8.4①「扩大候选范围」——R475：
    引入第二 region 前必须先补）；
  - 措辞订正：附录的 `throttle` 不可达缺陷在**参考文档未实现代码**里，本仓无对象可修；实现时按 design §5.4 基线。
  - **落地形态（四条链 + 观测）**：① **谓词链** = `MatchPredicate`/`canFormTable` 框架 + 选择形态改造（随机凑 → 判定 → 扔回；到点者先并入正常抽取、兜底 = 合规子集 + 机器人）+ `match:rejected` 真写入（TTL 5s、字典序）；两谓词 `sameDevice`/`sameIp` **默认关**（配置第 18/19 键，D4 暗上线）；② **数据链** = 网关握手注入 `clientIp` + 客户端 deviceId 持久化随 `room.match` 上行 → `match:meta` → 入队成功后 `risk.deviceReport` RPC 落 `user_devices`（IP 只短存、**不留存**）；③ **检测/处置链** = user-service 定时扫描（胜率/设备数 + 自动限流档 + `risk_reviews` 队列 + 设备清理）→ 管理页「风控」视图（队列/详情/五动作）+ 审计第五页签「风控处置」+ 封禁四读点（登录/握手/入队/join）；④ **观测** = 7 指标 + 2 告警（`RiskScanStalled`/`MatchPredicateRejectionHigh`）+ `06-risk` 面板；**无新服务、无新容器**（compose 仅 user-service +2 行测试注入 env，已登记）。
  - **引用（三件套）**：计划 `docs/superpowers/plans/2026-10-05-risk-control.md` · 规格 `docs/superpowers/specs/2026-10-05-risk-control-spec.md`（v1.1.3）· 设计 `docs/superpowers/specs/2026-10-05-risk-control-design.md`（v1.1.6）；台账 **N58–N64**；设计侧登记 = `design.md` §8.3/§8.4（回填）/§10.1/§7.5（T12）+ 手册「风控谓词怎么开启（上线后手顺）」。

## 监控片（原 M0.2 的替代 —— 用户 2026-10-03 裁决：不做最小日志告警，直接上真监控系统）

**位置 = P1′ 之后、P2′ 之前**。理由（四条，缺一不可）：
1. **监控的第一价值 = 事故第一时间可知，而「支付上线」是这件事的分水岭**——钱进出的系统出事故、没人知道 = 真金白银的损失；监控是支付的前置安全垫，不是事后补课；
2. 它正好覆盖 **P1 引入的新事故面**：记录表数据增长 / 自建清理任务失败 / 磁盘水位——排 P1 之后 = 把这些新面一并罩住；
3. 它是 **P5 全部「需指标」触发条件**与 **M0.3 的「WS>8000」条款**的共同前置——排在 P5 之前的任何位置都满足，**但排在 P2 之前才能把支付期的盲区也盖住**；
4. 它**自身零技术前置**（单机直接可上，不等任何别片）。

**范围草案（立项时按惯例细化为设计 → 审 → 规格 → …）**：
- **采集**：Prometheus + 各服务 `/metrics`（Nest **七个**服务走 `prom-client` —— 七个 Nest + douzero = **八个采集目标**，货币片 +`currency-service` 后订正，2026-10-04；douzero 走 `prometheus_client`）+ 主机/容器层指标（node-exporter / cadvisor 类）;
- **展示**：Grafana 面板（服务健康 / 错误率 / 延迟 / 队列与连接数 / 资源水位）；
- **告警**：Alertmanager 或等价最小告警路径（**通道选型在这一片里做**——原 M0.2 的通道拍板顺延至此）+ 规则草案（错误率、磁盘、连接数；备份新鲜度已有独立闸，监控侧只做可视化）；
- **与现有 NDJSON 日志的分工**：日志管「细节追查」，监控管「阈值打铃 + 曲线」——不重造日志面（九字段 NDJSON + traceId 已在跑）；
- **部署形态与资源预算**：与现有栈同机部署 **6 个容器**（<DEV_HOST_IP>；立项时实测资源后定 ⇒ **已定案**：2026-10-03 监控片设计 §2.2 实测 6 个，容器数草案「2–3」的差值已在该处登记）。

**替代关系**：原 M0.2（最小日志告警 + cron 扫 `level=error`）**不再做**；P5 的「需 M0.2 读数」与 M0.3 的 WS 条款引用**一律改指本片**。

## P2′ 变现链（修订：对账与支付同层并列，都只依赖货币）

- **货币**：**自带 actionId 幂等机制**（机制不存在 ——「扩展点」只是文档草案；且货币走 REST 无 baseVersion 可依，
  约束适配本身是设计题）。账本 MySQL + 余额 Redis；14xxx 错误码已留。
- **{ 支付 ∥ 对账 }**（对账只依赖货币）：
  - 支付 —— ✅ **已完成（2026-10-06，本机 master 已落地、待打 tag 上线；两开关默认关 = 暗上线，生产放开按手顺）**。开工前口径（原文）：**需用户完成的事**：① 渠道选型 + 商户号（需实名主体）；② 合规裁决；③ 范围裁决（见拍板项 3）。
    - **落地形态（服务 + 三条链 + 管理面 + 客户端 + 观测）**：① **服务** = 第 8 Nest `payment-service`（HTTP 3007 / metrics 9007、**零被调 RPC 面**、五表 `migrations_payment`）；② **充值链** = 下单（`trade.wap.pay`，金额快照）→ 收银台 → 回调（**唯一信任入口**：验签 + 四项校验）→ 入账锚 `pay:<orderNo>`；补单（5 分钟）/ 过期关闭（含 close「已支付」分支）/ 迟到重开 `late_reopen_at`；③ **提现链** = 申请即冻结（cap = **可离场额度**，`currency.withdrawable.get` 锁内实时取数）→ **人工打款台账**（`voucher`；**未登记 = 未打款**）→ 超时回滚；④ **退款链** = 申请即冻结 → 审 = 纯渠道动作（退避 6 发；未知 ⇒ `unknown:` 标记转扫描低频重放、72h 转人工）→ 驳回回滚；⑤ **管理面** = 三读视图 + 处置流水 + 三写端点（policy **P-p1..7**；写面 `super_admin|finance`）+ 审计**第六页签「支付处置」**；⑥ **客户端** = **第 6 页钱包页**（充值 / 提现 / 记录三区；回跳 `?pay=<orderNo>`）；⑦ **观测** = prometheus 恰 15 job（+`payment-service:9007`）+ 10 指标 + 5 告警 + `07-payment` 面板（六 → 七）+ 日自检（入账勾稽 + 锚勾稽）。
    - **上线交接指向**：密钥六键与五步手顺、提现打款手顺 = `docs/ops/first-deploy.md`「支付怎么上线（五步）」「提现打款手顺」；**沙箱联调 = 打 tag 前置**（唯一本地不可覆盖面；来源交接 `docs/superpowers/plans/2026-10-05-payment-handoff.md`）。
    - **引用（三件套）**：计划 `docs/superpowers/plans/2026-10-05-payment.md` · 规格 `docs/superpowers/specs/2026-10-05-payment-spec.md`（v1.1.6）· 设计 `docs/superpowers/specs/2026-10-05-payment-design.md`（v1.1.2）；台账 **N65–N70**；设计侧登记 = `design.md` §7.7（服务与三链）/ §2.3（env 表）/ §7.5（34 键）/ §11.2（15001–15009）。
  - 附录 §6 #29（`callWithRetry` 重试是否重复扣费）**已给出答案并结案**（支付设计附录 A-4；与 actionId 同源）：`currency.apply` = 同载荷原样重发、锚不变（**重复扣费在机制上不可能**）· 渠道退款带 `out_request_no` 幂等（重复退款不可能）· 出站重试上限后转人工/告警。
- RBAC（`super_admin/finance/operator/viewer`）+ 财务后台 + 审计 actor 与本片同做。
  - 📌 **回填注记（2026-10-04，货币核心片）**：本行与 J1 三步拆分裁决冲突 —— 范围题已拆**三步依次做**：① 货币核心 → ② 金币场 → ③ 财务后台 + RBAC + 审计 actor；**① 已落地**（`currency-service`，2026-10-04 暗上线，玩家可见面为零）；**RBAC / 财务后台 / 审计 actor 归第 ③ 步另立项**，不在货币核心里。

## P3′ 成长体系（修订：补 5 条前置）

- **ELO** ← rating 存储（users 无字段）+ 结算联接（同 P1 的座位→userId 问题）+ **匹配选取改造**
  （现队列 `score=enteredAt` 保 FIFO；ELO 按 rating 检索是另一套）+ **机器人局计分口径裁决**（random 场混机器人）+
  **客户端展示面**（客户端五页、**战绩页已随记录片落地**；仍无**排行榜** UI —— 新页 + REST + 可能新消息）。
- **排行榜** ← 记录（isRobot 过滤随 P1 schema）；「排除虚拟经济」**不是榜的前置** —— 仅当机器人参与经济（P2 金币场）
  才升格为 P2 项。

## P4′ 第二个玩法（修订：gameType 横切排最前）

顺序：**gameType 贯穿**（队列键现为 `match:queue:{mode}:{baseScore}:{region}` **无 gameType** ⇒ 键形状 + 解析器 +
SCAN 穷举面；协议 9+9 条全斗地主语义；game-service 会话 DDZ 专用）→ `GameState` 路径 A/B 裁决 → 每玩法 AI →
协议 + 客户端渲染。

> **状态（2026-10-24）**：P4′ 已完成 S0–S7（斗地主零变化；跑得快引擎 2/3/4 人、服务端、
> 客户端 3 人、记录/管理后台/conformance/真浏览器）。见
> `docs/superpowers/plans/2026-10-23-multi-game-platform-paodekuai.md`。

## P5′ 规模与基建（触发条件驱动）

- **多实例**（compose 层可先做；**K8s 拆行**）：前置 = 本仓三件之③（已可见存在：`game.service.ts` 的 cache/timers Map
  + `robotDriving` Set）+ design §10.2 的 roomCode **分片归属/分布式锁** + **WS 投递归属/粘性**（每实例全量订阅
  `game:events`、`activeConnections/seatOwners` 进程内、网关单一上游）。
- 附注：附录 §5.3 的 `loadActiveGames` 缺陷属**参考文档**（本仓 0 命中）；Redis Cluster 的 `KEYS` 坑本仓不适用（用 SCAN）。
- **触发条件须带「观察手段」**（凡依赖指标的行标注「需监控片读数」——监控片排在 P2 前，到 P5 时早已就位）：
  日志量超限 → 可观察（10m×5 轮转即弃）；事件不可丢失 → pub/sub at-most-once 掉线窗口可观察；
  「容量/延迟不够」→ 需指标（依赖监控片）。
- **灰度发布整类**：显式归 P5 或明裁不做（别静默消失）；紧急止血其余成员归 M0.3 族。

## 贯穿纪律

- 附录 §6 条目映射（开工前先读）：**P2**→#21/#29/#34；**P3**→#15-#17；**P4**→#19/#20/#25；**P5**→#7-#12；**记录**→#39。
- 「明确不做」（防歧义）：好友/聊天等 YAGNI 项 —— 保持不做。
