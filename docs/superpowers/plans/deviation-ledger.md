# A.2 偏差对账表（切片 7 之后）

> **本表是什么**：`docs/design.md` 附录 A.2 的**进度视图**。A.2 是权威规格（「以本文为准修实现」），
> 本表只回答三个问题：**这条还开着吗？谁关的？接下来该谁做？**
>
> **怎么用**：① 每个切片开工前，先看「§2 按切片的待办清单」里属于它的条目；
> ② 关掉一条就在本表把判定改成「已关闭」并写清**关闭者 commit**；③ 审计发现 A.2 里没有的项，
> 追加为 **N 系列**（见 §1.5），不要私自塞进 A.2 —— A.2 的修改要走文档变更流程（§A.3）。
>
> **审计基准**：HEAD `fafb36a`（**提交日 2026-09-13**；4 个只读审计的判定**执行**于 **2026-09-14**）。方法：4 个只读审计按类别逐条以**该版本的代码**核对。
> ⚠️ **A.2 的散文/行号不是这一版的**（P24/R614 实测）：本表 §1.x 判的是 `fafb36a`，
> 而 `design.md` 附录 A.2 的**主体 37 行写于 `3da457f`（同日 10:07，与基准相隔 99 个 commit）**，
> 其余 16 行（`S8` / `C15–C28` / `E9` / `E10`）是 v4.1/v4.2 追加的、并沿用了**更早**审计稿的行号。
> ⇒ 「A.2 的行号是历史快照」成立，但**不能反推「A.2 描述的是审计基准那一版的代码」** ——
> 这两件事常被混读，并会产生「这条在基准上就已修好」的**假结论**（真相是**表写得更早**）。
> 逐条实测与三-commit 对照表见 `design.md` 附录 A.2 头部。
> 原始明细：`.superpowers/sdd/2026-09-13-parallel-dev/audit-{security-architecture,correctness-1,correctness-2,engineering}.md`（`.superpowers/` 已 gitignore，不入库）。

---

## 0. 总览

| 区 | 条数 | 已关闭 | 部分关闭 | 仍开放 | 文档过期 |
|---|---|---|---|---|---|
| 安全类 S1–S8 | 8 | **8** | 0 | **0** | 0 |
| 正确性类 C1–C28（C21 已撤销，不计） | **27** | **27** | **0** | **0** | 0 |
| 架构类 A1–A8 | 8 | **8** | **0** | **0** | 0 |
| 工程类 E1–E10 | 10 | **10** | 0 | **0** | 0 |
| **新增 N 系列**（A.2 里没有的，N1–**N131**） | **131** | **130** | **1** | **0** | 0 |
| **合计** | **184** | **183** | **1** | **0** | **0** |

> **切片 P9（真浏览器门禁 + N32/N30② 跨局复位）门禁实测（master，全部 `--force`、0 cached）** ——
> 计划 `2026-09-17-slice-p9-browser-e2e-and-session-reset.md`（裁决 **R415–R430**）：
> `turbo run test lint --force` ✅ **29/29 / 0 cached**（`client` **169 passed**(+2 skipped)）· `build --force` ✅ **10/10** ·
> `pnpm run ci` ✅ **六阶段全绿**（第 6 阶段 8/8/5/6/3/**21** passed）· `apps/client` **vue-tsc 干净** ·
> **conformance 13/13**（`slice-11` 50 · `slice-07.2-rpc` 65 · `slice-07.2-deploy` 104 · `slice-07.2-hardening` 103 ·
> `slice-07.2-boundary` 82 · `slice-07.2-security` 40 · `slice-07.1` 28 · `slice-07` 39 · `slice-10` 185 · `slice-09` 160 ·
> `slice-08` 55 · `slice-06` 通过 · `slice-05` 29）·
> **真浏览器探针（本片新增的接缝判据）`node scripts/browser-e2e.mjs` ✅ 16/16**（最小路径 + N32 受控复现）·
> `--scenario full`（**真打完一局**再开第二局）✅ **20/20**。
> ⇒ **关闭：N32**（附修前 RED 与修后 GREEN 的逐帧原文）；**N30 转「部分关闭」**（只关了 ②，①③ 仍开放）；
> **N31 完成定位取证**（根因 `updateStatus(code,'playing')` **从未被调用** ⇒ `status` 恒 `waiting`；
> `playerCount` 那半**经实测不成立**），**仍开放、本片未修**。
> ⚠️ **本片的核心**是补上「**前端 ↔ 真后端**」这条**长期无人覆盖的接缝**（`agent-briefs` 逐字：
> 「CI 里没有的东西，就等于没有验证」）：判据取「用户能看见的那一步」——
> `game.deal` 被客户端 store 接受**且 DOM 真的渲染出 17 张牌**。

> **独立小片 P5（上线准备收口）门禁实测（master `e48a252`，全部 `--force`、0 cached）**：
> `turbo run test lint --force` ✅ **29/29** · `build --force` ✅ **10/10** · **`pnpm run ci` ✅ 六阶段全绿（§13.4，本片核心 DoD）** ·
> 前端三条（`apps/client`：163 passed(+2 skipped) · vue-tsc 干净 · build OK；**`apps/` diff 为空**）·
> `packages/shared` 行覆盖率 ✅ **97.58%**（门槛已入配置，抬到 99 会红）· **8/8 容器 healthy** ·
> conformance **13/13**（`slice-07.2-deploy` ✅ **104**（55 → +49：§2.4）· `slice-07.2-hardening` ✅ **103**（73 → +30：§12.4 闸判别力 + §13.3 门槛变异）·
> `slice-11` 46 · `slice-07.2-rpc` 61 · `slice-07.2-boundary` 82 · `slice-07.2-security` 40 · `slice-07.1` 28 ·
> `slice-07` 39 · `slice-10` 185 · `slice-09` 160 · `slice-08` 55 · `slice-06` 199 · `slice-05` 29）·
> 网关 `Blocked outbound` **0** · game/robot 传输错误 **0**。
> ⇒ **关闭：N23（死代码）/ N24（§13.3 门槛 + §13.4 CI）/ N25（§2.4 健康检查 `checks` + 存活就绪）**；
> 另按 **R268** 裁决 §12.4 落地形态（以既有 vitest 源码闸为准，不照搬 ESLint 插件）。
> ⚠️ **门禁期抓到 5 个真问题**（详见计划文件的「门禁实测」块与 agent-briefs 的「切片 P5 新增的通用教训」）：
> 容器验收的 3 个装配缺陷（`live` 未被豁免 / robot 双模块注册 / 网关同路径重复注册**遮蔽 §2.4**）、
> `coverage.exclude` 的整体覆盖语义、CI 第 6 阶段裸调用会恒绿；外加一次**调度冲突**（session 中断后重复派工，
> 两个 conformance agent 并发写同一批文件 —— 由其中一个 agent 用 mtime 识别并停手上报）。

> **独立小片 P3（工程收口）门禁实测（master，全部 `--force`、0 cached）**：`turbo run test lint --force` ✅ **29/29** ·
> `build --force` ✅ **10/10** · 前端三条（`apps/client`：163 passed(+2 skipped) · vue-tsc 干净 · build OK；**`apps/` diff 为空**）·
> conformance **13/13**（`slice-11` ✅ **46**（+2）· `slice-07.2-hardening` ✅ **73**（+13：N9 第 10 步 + N15 换形态）·
> `slice-07.2-deploy` ✅ **55**（+27：N12/N14）· `slice-07.2-rpc` 61 · `slice-07.2-boundary` 82 · `slice-07.2-security` 40 ·
> `slice-07.1` 28 · `slice-07` 39 · `slice-10` 185 · `slice-09` 160 · `slice-08` 55 · `slice-06` 通过 · `slice-05` 29）·
> 网关 `Blocked outbound` **0** · game/robot 传输错误 **0**。
> ⇒ **关闭：E2 / E6 / E7 / N9 / N12 / N14 / N15（后端半边）/ N21**，并关闭 **R243**（`slice-11` 池闭环判据重写）。
> **剩余仍开放只有 1 条：N13**（登录/注册/刷新无 IP 维度限流 —— 登记时就写明属 §16 风控 roadmap，不是本 MVP 的安全边界）。
> ⚠️ **门禁期抓到 5 个真问题**（详见计划文件与 agent-briefs）：两处**我自己的裁决写错**
> （R247 的 `boundAt` 析取与 §9.6 的合取冲突；R243 关于「池非空即红」的机制解释被实测证伪），
> 以及三处**判据自身**的缺陷（conformance 的 `allFilesStillHttp` 恒绿、`NOT_YET_MIGRATED` 未清、以及**探针判别力用「连不存在的端口」= 空测**）。

> **切片 11（机器人系统）门禁实测（master `8380e6d`，全部 `--force`、0 cached）**：
> `turbo run test lint --force` ✅ **29/29** · `turbo run build --force` ✅ **10/10** ·
> 前端三条（`apps/client`：163 passed(+2 skipped) · vue-tsc 干净 · build OK）·
> conformance **12/12**（`slice-11` ✅ **44**（新增）· `slice-07` ✅ 39 · `slice-10` ✅ 185 · `slice-09` ✅ 160 ·
> `slice-08` 55 · `slice-07.2-hardening` ✅ **54**（+1：判据 A′）· `slice-07.2-deploy` 22 · `slice-07.2-boundary` 70 ·
> `slice-07.2-security` 40 · `slice-07.1` 28 · `slice-06` 299 · `slice-05` 29）· 网关 `Blocked outbound` **0**。
> 单测分项：`shared` **171**（135 → +36）· `room-service` **173**（159 → +14）· `game-service` **83**（75 → +8）·
> `robot-service` **37**（15 → +22）· `api-gateway` **107**（+1）· `protocol` 43 · `user-service` 29 · `client` 163 · `mock-server` 2。
> ⇒ **关闭：C7 / C8 / C9 / E4 / E9 / A7④⑤ + C5、C6 的剩余半边 + §9.4**；**新增 N20（TCP RPC 迁移 → P4）与 N21（§9.6 回收扫不到丢失 release 的绑定机器人）**。
> ⚠️ **门禁期抓到三处「单测全绿但容器/闸红」的真问题**（详见 §2 切片 11 与计划文件）：
> ① `GameClient` 的 `useClass` 解析带默认值的 `options` 参数 ⇒ room-service crash-loop（改 `useFactory`）；
> ② `RobotPool` 缺 `@Injectable()` ⇒ `this.redis === undefined` ⇒ `/api/robots/acquire` 500（补装饰器 + Redis 值导入 + `@Optional()`）；
> ③ A7④ 换传输形态后**两张源码级闸的指名正对照必然失效** ⇒ 各自换成「仍走 fetch 的两处」+ 新增判据 A′（钉「有超时」而非钉 fetch）。
> **切片 10（结算）门禁实测（master `d32a6cc` 合并两条分支后，全部 `--force`、0 cached）**：
> `turbo run test lint --force` ✅ **29/29** · `turbo run build --force` ✅ **10/10** ·
> 前端三条（`apps/client`：`pnpm test` ✅ 163(+2 skipped) · `pnpm lint` vue-tsc 干净 · `pnpm build` OK）·
> conformance **11/11**（`slice-10` ✅ **185**（新增）· `slice-09` ✅ **160**（155 → +5：恢复的 `game.settlement` 断言）·
> `slice-08` 55 · `slice-07.2-hardening` 53 · `slice-07.2-deploy` 22 · `slice-07.2-boundary` 70 ·
> `slice-07.2-security` 40 · `slice-07.1` 28 · `slice-07` 39 · `slice-06` 374 · `slice-05` 29）。
> 单测分项：`protocol` 39 · `shared` **135**（127 → +8）· `game-service` **74**（73 → +1）· `robot-service` 15 ·
> `room-service` **159**（157 → +2）· `api-gateway` 106 · `user-service` 29 · `client` **163**(+2 skipped)（154 → +9）·
> `mock-server` **2**（0 → +2）。
> ⇒ **关闭：C1 / C2 / C3 / C26 / N1 / N17**；**新增 N19 并同片关闭**。详见 §2 的「切片 10」小节。
> ⚠️ **N1 的回头验收**：重建容器后（`DOCKER_BUILDKIT=0 docker compose build && docker compose up -d`）整轮 11 条切片
> 跑完，网关日志 `Blocked outbound game.settlement` = **0 条**（修前每结束一局 3 条；切片 9 门禁期实测 21 条/近 15 分钟）。

> **切片 9（出牌轮转）门禁实测（master `cb2b208`，全部 `--force`、0 cached）**：`turbo run test lint --force` ✅ **29/29** · `turbo run build --force` ✅ **10/10** · conformance **10/10**（`slice-09` ✅ 155 · `slice-08` 55 · `slice-07.2-hardening` 53 · `slice-07.2-deploy` 22 · `slice-07.2-boundary` 70 · `slice-07.2-security` 40 · `slice-07.1` 28 · `slice-07` 39 · `slice-06` 249 · `slice-05` 29）。详见 §2 的「切片 9」小节。

> **切片 7.1（room 原子入座 + E10 单测去网络）门禁实测（master `9eb410c` 合并后 + `8496ab8`，全部 `--force`、0 cached）**：
> 计划 `2026-09-15-slice-07.1-room-atomic-seating.md`（裁决 **R124–R134**）。
> `turbo run test lint --force` ✅ **29/29**；`turbo run build --force` ✅ **10/10**；
> `protocol` 39 · `shared` 100 · **`room-service` 134 → 156** · `game-service` 67 · `api-gateway` 81 ·
> `user-service` 29 · `robot-service` 12 · `client` 142(+2 skipped)。
> conformance（先 `turbo run build --force`，再 `DOCKER_BUILDKIT=0 docker compose build room-service`）：
> **`slice-07.1` ✅ 28 项 / 2.4s（新增）** · `slice-07` ✅ 39 · `slice-06` ✅ 169 ·
> `slice-08` ✅ 55 · `slice-07.2-security` ✅ 39 · `slice-07.2-boundary` ✅ 70 · `slice-05` ✅ 29（回归全绿）。
> ⇒ **C11 / E10 / N8 关闭**；新增一条编号 **N9**（§10.1 的「房间元数据应是 Hash」此前**无编号**）。
> **负对照（未修镜像，8 容器 healthy）**：`slice-07.1` ❌ 确定性红在第 ① 组
> （`重复 join 后 playerCount：期望 1，实际 2`，连续 4 次重跑一致；容器内取证 `players.push` ×2、`hsetnx` ×0）。
> ⚠️ **R132（执行期发现，重要）**：旧实现的丢更新窗口需要**连接已预热**才打得开 —— 用 `fetch` 冷连接发
> 20 路并发时 TCP accept 会把请求**串行化**，旧实现「意外正确」（`ok=3 / playerCount=3`，用例**假绿**）。
> 用例已改为显式 `node:http` keep-alive 池（预热 `BURST+4` 条），修正后在同一未修镜像上第 ③ 组复现 RED
> （`并发成功路数：期望 3，实际 20`）。**教训：任何「并发复现竞态」的结论都必须写明连接预热条件。**
> ⚠️ 另一条独立结论：**「不丢人」与「不超员」是两个不变量** —— `playerCount` 只能证不超员
> （旧实现实测 `ok=4 / playerCount=3`：4 人被告知入座成功、房间只有 3 席）；**`并发成功路数 === 3`
> 才是「不丢人」的唯一判据**。

> **切片 8（叫抢地主）门禁实测（master `ef7c89c`，全部 `--force`、0 cached）**：
> `turbo run test lint --force` ✅ **29/29**；`turbo run build --force` ✅ **10/10**；
> `client` **142**(+2 skipped) · `shared` **100** · `game-service` **67** · `robot-service` **12** ·
> `api-gateway` 81 · `room-service` 134 · `user-service` 29 · `protocol` 39。
> conformance：`slice-08` ✅ **55 项 / 10.4s** · `slice-07` ✅ 39 · `slice-06` ✅ 124 ·
> `slice-07.2-security` ✅ 39 · `slice-07.2-boundary` ✅ 70 · `slice-05` ✅ 29。
> ⇒ **C4 / C15 / C22 / C23 / C24 全部关闭**（C15 还多修了一处执行期才发现的连带补偿：R116）。
> ⚠️ **C15 的「三处同改」在门禁里原本只有本片新增用例在守**：旧补偿在 `hand.push` 之后重算
> `cardCounts`，使 `protocol/src/validate.ts:100` 的不变式被**人为**满足（23 === 23），
> 而协议校验**不检查牌堆守恒** ⇒ 既有 61 条 game-service 用例一条也抓不到 23 张（R118 已补守恒断言）。
> ⚠️ **R119 登记的隐患（未修）**：`GameService.timers` **从不自我清理**（计时器触发后旧句柄仍留在 map 里）
> ⇒ 任何把 `timers.has(roomCode)` 当「有活动计时器」用的判据都不可靠（本片已改为结构性判据）。
> 记忆增长有界（每房间一条），不构成泄漏，但**判据不可靠**，建议单独立条跟进。

> **切片 7.2-P0（`?seat=` 通道）+ P1（下游身份边界）门禁实测（master `8454191` 之后）**：
> `slice-07.2-boundary` ✅ **70 项** · `slice-07.2-security` ✅ 39 项 · `slice-07` ✅ 39 项（**补机器人现在真的经过了
> robot-service 的 token 校验** —— 见 R100）· `slice-06` ✅ 94 · `slice-05` ✅ 29；
> `turbo run test lint --force` ✅ **29/29，0 cached**（protocol 39 · shared 91 · robot 7 · api-gateway 81 ·
> game-service 61 · room-service 134 · user-service 29 · client 137+2 skipped）。
> ⇒ **S2/S8 关闭**（读他人手牌的两条路径都已堵死），**N3/N4/N7 关闭**。

> ✅ **§A.3 的部署闸门：切片 7.2 收口后已解除**（`S1–S8` 全部 **8/8 已关闭**，§1.3 逐条有据）。
> R98 的两条落地证据由 `slice-07.2-deploy`（**22 项断言**）机械判定，**同时**成立才算数：
> ① **结构**：`docker compose --env-file /dev/null -f docker-compose.yml config --format json` ⇒ **只有 `api-gateway` 发布宿主端口（3000）**，
>    五个服务的 `INTERNAL_SERVICE_TOKEN` 渲染为 `""`（**公开常量已从仓库消失**）—— 即「不发布 3001–3005 + redis/mysql/douzero 也不发布」（N10）+「未配置即 fail-closed」；
> ② **运行期**：用生产形态起一次性容器并显式给空 token ⇒ 进程**自己**以退出码 1 结束且打出 `INTERNAL_SERVICE_TOKEN is required`；
>    给一个值 ⇒ 8 秒内仍在 listen（退出码 124）。
> ⇒ 「用默认值 + 发布端口即可冒充」这条路径**在仓库层面不再存在**；开发/联调形态仍由 `docker-compose.override.yml` 自动合并提供。
> 仍然登记的后续项是 **N12–N15**（未知路由信封、登录无限流、`/api` 之外绕过验签、WS 上限在握手后执行），它们**不在 §A.3 的 S1–S7 范围内**。

---

## 1. 逐条判定

### 1.1 正确性类 C1–C28

| # | 判定 | 证据（当前代码） | 关闭者 | 归属 |
|---|---|---|---|---|
| C1 | **已关闭** | 【已修，切片 10】`settle.ts` 的倍数改为 §8.2 的**乘法**：`multiplier = bidMultiplier × 2^bombCount × 春天倍数`（旧实现 `bombCount + bidMultiplier`）。判据：`settle.test.ts` 的 `C1` 用例 `1 炸 + 叫抢 2 ⇒ 4`（旧实现 **3**，RED 原文 `expected 3 to be 4`；夹具显式 `farmerPlays: 2` 使春天不成立，否则 `4 × 2 = 8` 会污染判据 —— R183）+ conformance `slice-10`/`slice-09` 在线断言 `multiplier === bidMultiplier × 春天 2`（两场景均 4 = 2×2；旧加法给 2） | 切片 10（`e773637`，R183） | — |
| C2 | **已关闭** | 【已修，切片 10】`settle.ts` 返回契约字段 `landlordSeat: landlord.seat`（**座位号**），内部 `landlordSeats: number[]` 随内部类型一起删除；`farmerSeats` 也取 `p.seat`（§8.5 末注）。判据：`settle.test.ts` 的 `C2` 用例用 `playerOrder: [2, 0, 1]` 让 **座位与数组下标不一致**（地主 seat 1、下标 2）。**变异探针实测（协调者）**：把 `landlord.seat` 改回 `session.players.indexOf(landlord)` ⇒ `expected 2 to be 1`（用例确实抓得住「误用下标」）；conformance `slice-10` 另断言 `landlordSeat === 视图里的座位` | 切片 10（`e773637`，R184） | — |
| C3 | **已关闭** | 【已修，切片 10】`settle.ts` 新增 `resolveSpring()`，§8.3 两条逐字：**地主胜且 `farmerPlays === 0` ⇒ `'spring'`；农民胜且 `landlordPlays === 1` ⇒ `'anti-spring'`**，否则 `'none'`；春天倍数为 2、参与 §8.2 的乘法。判据：`settle.test.ts` 三条（spring / anti-spring / none 的反例）+ **conformance 两条在线路径**：场景 A 两农民全程过牌 ⇒ `spring === 'spring'`；场景 B 地主恰好首出一手 ⇒ `anti-spring` | 切片 10（`e773637`，R185） | — |
| C4 | **已关闭** | `bid.ts:resetBidding()` 已改为调用 `dealCards()`（唯一发牌实现）⇒ 流局重新洗牌发牌；用例断言「三家手牌与底牌全部改变 + 54 张按值分布守恒」 | 切片 8（`57ad8ca`） | — |
| C5 | **已关闭** | 【已修两半，切片 11 收口（`32b1347`）】① 切片 9 的可执行半边保持：过牌合法（`lastPlayedHand !== null && lastPlayerIdx !== 当前行动者`）⇒ 过牌；首出 ⇒ **手牌中点数最小的单张**（永远合法）。② **本片补上 §9.1 的 ①②③**：跟牌超时改为**逐字实现玩法 §9.1 的四步** —— ① 同型同 `length` 的**最小**可压（含最小合法带牌）→ ② last 非王炸时试**最小炸弹** → ③ last 非王炸时试**王炸** → ④ 全无解才**过牌**；①②③ 的唯一实现是 `rule/autoplay.ts` 的 `findSmallestBeatingCards`（E4），入参放宽为 `ParsedHand | BeatTarget`（超时路径只有 `session.lastPlayedHand`）。⚠️ **计划初稿曾把这一半写成「能过牌就过牌」并把 ①②③ 推给 robot-service —— 那是错的**（§9.1 讲的就是出牌超时），已在计划文件 R204 记「修正说明」。**判据**：`play.test.ts`（跟单张/跟顺子/面对王炸/首出四条）+ `game.timer.test.ts`（「跟单张超时 ⇒ 打最小可压单张，而不是过牌」与「无可压 ⇒ 才过牌（正对照是上一条）」）+ **协调者仓外探针 5/5**（跟单张⇒9 / 无同型可压但有炸弹⇒炸弹 / 无解⇒过牌 / 面对王炸⇒过牌 / 首出⇒最小单张；且探针夹具写错轮转时被 `assertPlayInvariants` 当场拦下 —— R160 生效） | 切片 9（`9e7c85b`）+ **切片 11（`32b1347`，R204）** | — |
| C6 | **已关闭** | 【两半合拢（切片 11，`11c42b6`）】① 切片 9 已让**错误映射可枚举**（`RULE_ERROR_MAPPINGS` + `classifyRuleError`）并配覆盖闸/规格闸（N2/N16）。② **本片启用 `HandType.Invalid`**：`parseHand` 对无法识别的组合**返回类型化的 `Invalid`**（不再 `throw`），拒绝动作上移到 `handlePlayCards` 且**文案逐字保持** `不支持的牌型: …`（N2 的覆盖闸与 `SPEC_ROWS` 规格闸靠它）；`rule/beat.ts` 的 `opponentHand.type === Invalid ⇒ true` 与 `autoplay.ts` 的首出分支**由此成为活代码**（不再死代码）。**判据**：`rule.test.ts` 断言 `parseHand(无法识别) ⇒ HandType.Invalid`（旧形态是抛错）+ `play.test.ts` 断言拒绝文案不变；协调者复核确认两张闸都不再依赖「`parseHand` 会抛」 | 切片 9（`1b0548a`，N2/N16）+ **切片 11（`11c42b6`，R203）** | — |
| C7 | **已关闭** | 【已修（切片 11，`a0ebda6`）】旧 `robot-service/src/robot/bot.player.ts` 的 `getAllCards()` 硬编码牌堆（3..14 ×4 + `17`×4 + `20` + `30`）**已删除**，机器人侧牌值往返一律走 `shared` 的 `intToCard`/`cardToInt`（映射唯一实现在 `protocol/codec.ts`）；`bot.player.ts` 现在只吃 `RobotDecideRequest`（`view` + `features`），源码里 `GameSession` **只剩注释**。**判据**：`no-session-boundary.test.ts` 新增机械断言「三个伪造/硬编码函数不得复活」（`computePlayedCards`/`computeActionSeq`/`getAllCards`），并诚实换掉了随本片必然失效的旧正对照（旧的「仍 import `GameSession`」）+ 记下 `[\s\S]*?` 跨语句误报的正则坑 | 切片 11（`a0ebda6`，R205/R213） | — |
| C8 | **已关闭** | 【已修（切片 11，`0b33f2d`）】`GameSession.actionLog`（§3.2 形状）成为**唯一**的已出牌真源：`handlePlayCards`/`handlePass` 写入、`finalizeBidding`/`resetBidding` 清空；`shared/ddz/features.ts` 的 `buildPublicFeatures()` 是它的**唯一投影**（`playedCards` 只来自 `kind === "play"` 的记录，`pass` 以空数组进 `actionSeq`）；**旧 `computePlayedCards()` 的「总牌堆 − 当前手牌 → 按 `lastPlayerIdx` 倒序硬分配」整段删除**（连同 `computeActionSeq`）。**判据**：`features.test.ts` + `view.builder.test.ts`（`actionLog` 不出站）+ **协调者仓外探针 7/7** —— 其中最关键的一条是**反向**判据「`playedCards` 与任何玩家当前手牌的交集为空」（旧实现正是不满足它）。⚠️ 重写时**不得**把切片 8 删掉的那次「再减一次底牌」加回来（R116） | 切片 11（`0b33f2d`，R205） | — |
| C9 | **已关闭** | 【已修（切片 11，`a0ebda6`）】`RobotService.decide` 的降级链按 §9.3 落地：**DouZero 抛错 / 超时 / 返回「不在手里」的牌 ⇒ 回退规则引擎**（旧实现 `bot.player.ts:54-58` 直接 `pass`，白送回合；RED 原文 `expected 'pass' to be 'play'`）；**DouZero 返回空数组 ⇒ 显式 `pass`**（协议约定，不降级）；规则引擎**也无解**才 `pass`；`source` 如实标注 `'rule'|'douzero'`。**判据**：`robot.decide.test.ts` 五条（① DouZero 合法 ⇒ `douzero` / ② 抛错 ⇒ `rule` 且是 **play** / ②′ 不在手里 ⇒ 同样回退 / ③ 空数组 ⇒ pass / ④ 规则引擎无解 ⇒ pass）+ 「DouZero 收到的特征**只来自请求**」（C7/C8 的连带）+ 内部凭证边界（无 token ⇒ 401+`10002`，带 token 放行作正对照） | 切片 11（`a0ebda6`，R206） | — |
| C10 | **已关闭** | `applyAction(..., baseVersion, ...)` → `game.service.ts:232-238` 比较版本、冲突 `13004`，链路逐层验通 | `b68c468` | — |
| C11 | **已关闭** | `join` / `addBot` / `createGameRoom` 三处入口都走 `rooms.seats.ts` 的 `claimSeat`（逐座位 `HSETNX`，禁 `HSET`、禁读改写）；`room:{code}:seats` Hash（field = 座位号，TTL 3600s）是座位**唯一真源**，`room:{code}` 只存元数据；`Room.players: Seat[]` 读时投影（按 `seat` 升序）。重复入座幂等（R126）、检查顺序 `12001→12008→12002`（R127）。conformance `slice-07.1` 28 项（含 20 路预热并发）+ 单测 20 条（状态化假 Redis，反向断言「座位写入不得用 `HSET`」） | 切片 7.1（`77de3d0`/`52708c6`/`e167949`/`58aa73f`，R124–R129） | — |
| C12 | **已关闭** | 独立键 `reconnect:active:{playerId}` 真实存在且 `SET … EX 35`；`recordConnection()` 已从源码消失 | `1db4c64` | — |
| C13 | **已关闭** | 30 秒现为**补机器人窗口**；60s/`attempts≥10` 才 `12007` | `abe96e3`（切片 7） | — |
| C14 | **已关闭** | `match.service.ts` 已无 `startsWith('bot-')`；仅剩 `message.router.ts:408` 的 §9.8 **出站掩码**（正确用途） | `abe96e3`（切片 7） | — |
| C15 | **已关闭** | **三处同片同改 + 第四处连带**：① `bid.ts:finalizeBidding()` 把 `bottomCards` 并入地主 `hand`（排序，20 张）并落定 `landlordCandidate`；② 删除 `bot.player.ts` 的 `+3` 补偿；③ 删除 `view.builder.ts:75-79` 的临时并入（该补偿在 `hand.push` 后又重算 `cardCounts`，**人为**满足 `validate.ts:100`，故既有 61 条用例一条也抓不到 23 张 —— 见 R118）；**④ `computePlayedCards()` 的「再减一次底牌」也是同一根因的连带补偿**（R116）。conformance `slice-08` 断言地主 20 张且 `bottomCards ⊆ hand`、两农民 17、三家 `cardCounts` 一致 | 切片 8（`57ad8ca` + `c68a5d8` + `dbd5a10` + `ef7c89c`） | — |
| C16 | **已关闭** | 【已修】**两处同改 + 去重**：① `play.ts` 的 `checkWinCondition` 改 `farmers.some(...)`；② **删掉 `settle.ts` 的本地重复实现**改为 `import { checkWinCondition } from './play'`（这份重复正是它此前必须被修两次的原因，R161）。判据：`play.test.ts` 把原来那条**恒真**用例（两名农民都为空 ⇒ `every`/`some` 同真、无判别力）改成「**只有一名**农民手牌为空 ⇒ `farmer`」，并在 `settle.test.ts` 加一条只经 `settleGame()` 的农民胜用例。**在线唯一判据是 conformance 场景 B**：农民打完 17 张 ⇒ 旧实现 `every` 下对局**不结束**，实测 `B1 等 game.finished 超时（8000ms）` | 切片 9（`2cff749`，R161） | — |
| C17 | **已关闭** | `game.service.ts:259-260` 置 `GameState.Ended` + `finishedAt` | `b68c468` | — |
| C18 | **已关闭** | 【已修】`handlePass` 补上 §6.2-2 的 `lastPlayedHand !== null` 前置（错误文本 `Cannot pass on the opening lead`，**顺序固定**在第 3 条「最后出牌者不能过牌」之前，R159）；并新增 `assertPlayInvariants()` 在每次转移返回前校验 §6.3 不变式 1–3（R160）。**缺陷的完整形态（协调者实测）**：首出过牌被接受 → 两家过牌后 `currentPlayer = lastPlayerIdx = -1` ⇒ 此后任何出牌/过牌都抛 `Not your turn`（**永久死锁**，探针一路跑到该错误才停）。判据：`play.test.ts` 三条（首出抛错 / 顺序命中「首出」而非「最后出牌者」/ 不变式 1 拦住坏状态 + 正常形态不误报）；conformance 场景 C 的负对照原文 `首出过牌 ⇒ 13001（玩法 §6.2-2）：期望 13001，实际 0` | 切片 9（`bab2c26`，R159/R160） | — |
| C19 | **已关闭** | 【已修】**单一口径**：判定路径一律 `parseHand(cards.map(douzeroIntToCard))`（`int as Rank` 残留 **0 处**），跟牌只读持久化字段（`BeatTarget{type,keyRank,length}`，R157/R158）。**缺陷的完整形态（协调者实测）**：旧实现待出牌用 DouZero 编码当 Rank（`2` → `17`）、待跟牌经 `douzeroIntToCard` 还原（`2` → `15`）⇒ **同点数的 `2` 能压过 `2`**（`17 > 15`）。判据：`play.test.ts`「同点数的 `2` 不能压过上一手的 `2`」+ 正对照「`A` 压不过 `2`、`2` 压得过 `A`」；conformance 的口径检查是**机会性**的（只有真的打出 DouZero `17` 才分歧，实测一跑 `v11: keyRank 应为内部 Rank 15，实际 17` 覆盖到、另一跑未覆盖） | 切片 9（`4b8974b`，R157/R158） | — |
| C20 | **已关闭** | 【已修】**形状与单位一起收口**：`GameSession.lastPlayedHand` 直接复用契约类型 `LastPlayedHand`（shared 里的第二形状已删），`length` 由 `parseHand` 按 §4.1 的**单位**写入（顺子=张数 / 连对·飞机=组数 / 其余=0），`view.builder` **原样透传**（`length: cards.length` 那行已删）。**缺陷的完整形态（协调者实测，pre-fix dist）**：6 张连对的出站 `lastPlayedHand.length = 6`（应为「对子组数 `3`」）。判据：`view.builder.test.ts` 的连对 `length = 3` 判别用例；conformance 的口径检查**确定性红** —— `单张的 length 应为 0，实际 1`（19 条） <br>⚠️ **订正（2026-09-28 · 片③）**：本行有两处**已被协议 ④ 作废**（同 `:590` 的手法：不删原记录，只标「不再反映现状」）—— ①「`view.builder` **原样透传**」作为**现状**描述已假：自协议 ④ 起该字段**退役**，`view.builder.ts:88-91` 改为投影 `recentActions`，**根本不再下发** `lastPlayedHand`；② 它指的判据「`view.builder.test.ts` 的连对 `length = 3` 判别用例」**已随协议 ④ 按设计成对迁移**（该文件 `:338-342` 的注释逐字记着这次迁移），**等价判据现在在 `play.test.ts:109`**（同标题、真跑规则引擎）。**原结论（C20 已修）不变**；改的只是「这两个指针指向的现状」。 | 切片 9（`4b8974b`，R157/R158） | — |
| C22 | **已关闭** | ① `createGame` 已调 `startTurnTimer`；② 成功路径已重挂；③ **`catch` 路径已按 R106 修复**：记 `logger.error`（房间/座位/原文）+ 用当前会话重挂 30s + **不落盘不改 `version`**；`!playerId` 守卫分支同样记 error + 重挂。`game.timer.test.ts` 用**结构性判据**（句柄被换掉、再过一回合会二次触发）钉住 —— 见 R119。⚠️ 仅「超时**该替玩家做什么**」的语义（§9.1 出牌超时四步/首出打最小单张）不在本条内，那属 **C5 / 切片 9** | 切片 8（`877d780`） | — |
| C23 | **已关闭** | `bid.ts` 导出 `BID_MULTIPLIER_CAP = 8`，`handleBid` 用 `Math.min(... * 2, BID_MULTIPLIER_CAP)`。⚠️ **判别力说明**：「三人全抢 = 8」这条数值断言在**旧实现下也是 8**（一轮只有 3 次决策）⇒ 它只作防回归；真正的判别力在**常量是否导出/上限是否显式**（旧实现下 `expected 8 to be undefined`） | 切片 8（`57ad8ca`） | — |
| C24 | **已关闭** | `resetBidding()` 改为**无条件把 `currentBidder` 置 0**，删掉原第 72 行的第二次推进 ⇒ 推进点只剩 `handleBid` 一处；用例断言单次流局与**连续两次流局**后都回座位 0（旧实现实测 1）<br>🔴 **2026-09-30 片① 重新裁决**：R104（`resetBidding` 无条件置 0）**作废** —— 起始座位改为随机（规格 `2026-09-30-bidding-rules-design.md` §5.1）。下一个读到这里的人：**随机座位是规格要求的，不是 bug，不要「修」回去。** | 切片 8（`57ad8ca`） | — |
| C25 | **已关闭** | `processQueue` 已按 `raw.length === 0` 早退、按 `alive.length` 判 3 人 | `abe96e3`（切片 7） | — |
| C26 | **已关闭** | 【已修，切片 10，两半合拢】① **字段与写入**（切片 2 部分）：`GameSession.baseScore` 现为 `packages/shared` 接口**必填**字段，`createSession()` 写 `DEFAULT_BASE_SCORE = 100`（唯一 shared 侧默认值，`view.builder` 只 re-export），game-service 模块增强里的那一条已删；② **`settle.ts` 不再硬编码 `100`**：`baseScore: session.baseScore`，且分数字段用 `unitScore = session.baseScore × multiplier` 计算。判据：`settle.test.ts` 的 `baseScore: 200` 用例（`landlordScoreChange === 200 × 2 × 2`）+ conformance `slice-10` 断言载荷 `baseScore === 100` 且分数字段由**载荷里的** `baseScore` 推出 | 切片 10（`9f4d69f` + `e773637`，R186） | — |
| C27 | **已关闭** | `turnDeadlineAt` 已在 `GameSession` + `PlayerView`，重连快照带它 | `b68c468` | — |
| C28 | **已关闭** | 超时行动者已按 `bidPhase.currentBidder` 取 | `b68c468` | — |

> **C21 已撤销**（v1.1，玩法规格改为宽松派），不在计数内。

### 1.2 工程类 E1–E10

| # | 判定 | 证据（当前代码） | 关闭者 | 归属 |
|---|---|---|---|---|
| E1 | **已关闭** | `api-gateway` 实测 **151 passed / 15 files**（`cd packages/api-gateway && pnpm exec vitest run` ⇒ `Test Files 15 passed (15)` / `Tests 151 passed (151)`，P24/R615 复跑）；e2e 四个 `forwardTo*` 均有定义，历史缺口 `GatewayController.health()` 已补。⚠️ 本条原先写「实测 **69/69 通过**（**5 files**）」—— 那是**早期**读数，用例已随各切片增长。⇒ **「实测计数」这种断言会随测试增长而被动过期**，它不是状态判据（状态判据是「有没有失败」：`Test Files 15 passed` / `Tests 151 passed`）。 | `f53c030` 等（计数 P24/R615 订正） | — |
| E2 | **已关闭** | 【已修，独立小片 P3（`e22bea8`）】`user-service/src/main.ts` 改 `parseInt(process.env.PORT ?? '3001')`，日志报**实际**端口。判据（`test/port.test.ts`，三条）：反向「源码不得再有 `listen(3001)` 字面量」+ 正向「必须读 `process.env.PORT` 且默认 `'3001'`」+ **探针判别力自证**（把硬编码写回去，第一条必须红）。**运行期实证**：`PORT=3999` 启动 ⇒ `GET :3999/api/health → 200` + 日志 `User Service running on port 3999`。修前 RED 原文：`main.ts 仍在硬编码 listen(3001)` | 独立小片 P3（`e22bea8`） | — |
| E3 | **已关闭** | 两端都是 30000/90000，且无应用层 `ping`/`pong` | 切片 2 | — |
| E4 | **已关闭** | 【已修（切片 11，`11c42b6` + `32b1347`）】① `rule/autoplay.ts` 覆盖**全部 14 种牌型**（顺子/连对/飞机/飞机带单/飞机带对/四带二/四带两对全部可跟）；② `Invalid` 分支返回**最小**单张（旧实现返回最大）；③ 面对**王炸**返回 `null`（旧实现甩炸弹 ⇒ 非法动作）、面对炸弹只返回更大的炸弹或王炸、**炸弹不得被拆**（四条只在当炸弹时取用，不当单张/对子/kicker）；④ **接上调用方**：`handlePlayTimeout`（§9.1 四步）与 `robot-service` 的规则引擎回退链（C9）都以它为唯一实现。**判据**：`autoplay.test.ts` 的 14 型用例表 + **通用自洽性断言**（逐行断言 `parseHand(结果)` 合法 **且** `canBeat(结果, 目标)`）+ 三条边界（王炸/炸弹/`Invalid`）；**协调者发现并已修的形态缺陷**：飞机带单曾把主体点数的第 4 张当翅膀 ⇒ 同点数 4 张 ⇒ `parseHand` 判 `Invalid`（非法动作），已加回归用例；协调者另用随机化属性测试独立复核（14 型 × 800 手牌 = 2937 样本，非法 0 / 压不过 0） | 切片 11（`11c42b6`/`32b1347`，R202） | — |
| E5 | **已关闭** | 生产代码 **0 处**字符串错误码；§11.2 的码全在 `ErrCode` | 切片 2 | — |
| E6 | **已关闭** | 【已修，独立小片 P3（`0ea1171` + `88498bb`）】`Room.timeoutAt`（§3.1：`waiting` 状态的超时时刻）落地：唯一实现模块 `rooms/rooms.timeout.ts`（`WAITING_TIMEOUT_MS` / `waitingTimeoutAt` / `isWaitingExpired`）；`create()` 用**同一个 `now`** 写 `createdAt`/`timeoutAt`；`updateStatus()` 离开 `waiting` 时归零（窗口关闭，不留过期时刻误导读侧）；随 N9 一起落进 `room:{code}` 的 Hash。判据：`rooms.timeout.test.ts`（`now + WAITING_TIMEOUT_MS`；**只有 `waiting` 且越过 `timeoutAt` 才算过期**，`playing`/`finished`/`cancelled` 一律不算）。修前 RED 原文：`Failed to load url ../src/rooms/rooms.timeout` | 独立小片 P3（`0ea1171`） | — |
| E7 | **已关闭** | 【已修，独立小片 P3（`055673b`）】§10.3 收口：`synchronize: false` + `migrations` + **`migrationsRun: true`**（用户裁决 R248：启动时自动跑）；连接选项集中到 `database.config.ts`（运行期与 TypeORM CLI **共用同一份**，杜绝两处漂移）；`data-source.ts` 供 CLI 用（本仓无 ts-node ⇒ 指向 `dist/data-source.js`，R261）；initial migration 逐字对齐既有 `users` 表（`SHOW CREATE TABLE` 级：含 `IF NOT EXISTS`、唯一索引名、collation）。**判据不钉实现形态**（R264）：① 反向「不得再有 `synchronize: true`」；② 正向「必须 `synchronize:false` + `migrations` + `migrationsRun:true`」；③ migration 的列集合覆盖 `users` 的 7 列。**容器级验收（R248 的核心）**：`restart user-service` ⇒ **healthy**；`SHOW COLUMNS FROM users` = **7**；`SELECT * FROM migrations` = `1 | 1789000000000 | InitialUsers1789000000000`（真跑了、重启不重复）。**最强的一条**：`DB_NAME=ftl_migtest` 起新库 ⇒ `migrationsRun` 自动建表、7 列、`SHOW CREATE TABLE` 与现有表**逐字一致**。修前 RED 原文：`Failed to load url ../src/database.config` + `这些文件仍开着 synchronize:` ⚠️ **不需要**新 devDependency（**未动 `pnpm-lock.yaml`**） | 独立小片 P3（`055673b`） | — |
| E8 | **已关闭** | 真源已是 Redis + 进程内缓存；旧注释不存在 | `b68c468` | — |
| E9 | **已关闭** | 【已修（切片 11，`ff27af0` + `0b0380c`）】① **§9.2 的 `displayId`**：`bot-service` 生成 `displayId = p_<8位>`（与人类 id 同构、**不以 `bot` 开头**）与内部 `botId = bot-<uuid8>` **分离**；`room:{code}:seats` 的 `Seat.userId` 与 `Room.players[].id` 都用 `displayId`；② **§9.6 第 4 条**：`StartGameRequest.players[]` 为该座位带 `isRobot` + **`botId`** + `skillLevel`（此前只带了 `isRobot`，正是 §9.4 无法启动的原因之一）；③ §9.6 的**池闭环**：`bot:pool:ddz`（**ZSET**，§10.1 键表）/`bot:{botId}`/`bot:room:{roomCode}`（幂等索引）+ `acquire` 幂等 + `release` + `idleSince` 10 分钟兜底回收（`RobotReclaimTask`）。**判据**：`robot.pool.test.ts`（假 Redis 按真实语义）+ `match.service.test.ts`（acquire 载荷/幂等/透传）+ **协调者直连实测**（`acquire` 返回 `p_81a84490`；同 `{roomCode,seat}` 第二次返回**同一** `botId`；`release` ⇒ `ZCARD 0→2` 且 `bot:{botId}` 的 `roomCode/seat` 清空、带 `idleSince`）+ conformance `slice-11` 的 `leak`/`pool`/`idem` 三组 | 切片 11（`ff27af0`/`0b0380c`，R201/R207） | — |
| E10 | **已关闭** | `startGame()` 改走注入的 `HttpService`（`firstValueFrom` + per-request `timeout: 3000`，§4.3/R130），生产代码已无裸 `fetch`；`match.service.test.ts` 在 `beforeEach` 装「全局 `fetch` 抛错」探针 + 一条源码机械闸（`match.service.ts` 不得出现裸 `fetch`）。判据：`fetch` **零调用** + `/api/games` 恰好一次（完整 URL/body/headers/timeout）。**RED 证据**：改前 `expect(fetchGuard).not.toHaveBeenCalled()` 失败（`Number of calls: 1`，旧实现真的出网打 3003）。⚠️ **P24/R613 复核（载体此后又换了一次，判据未变）**：**N20/P4（Task 3）** 把 room-service → game-service 的传输从「内部 HTTP」整体换成 §4.2 的 **TCP RPC `ClientProxy.send()`** ⇒ `HttpService` 在 room-service **已不存在**（`grep -rn HttpService packages/room-service/src` 只剩 **3 处注释**，内容都是「不再是 `HttpService`」），今天的载体是 `gateway/game.client.ts:2` 的 `ClientProxy`（+ `gateway/robot.client.ts`），`/api/games` 那条 URL 路径由 `test/no-internal-http.gate.test.ts` **正向**钉住（R225）。**E10 的判据本体一字未变**（「生产代码无裸 `fetch`」+「全局 `fetch` 零调用」）—— 变的只是载体：`fetch` → `HttpService` → `ClientProxy`。 | 切片 7.1（`0f98391`，R130）；载体迁移见 **N20/P4**（P24/R613 订正） | —（⚠️ `game.client.ts` 的手写 `AbortController` 已随 A7④ 删除） |

### 1.3 安全类 S1–S8

| # | 判定 | 证据（当前代码） | 关闭者 | 归属 |
|---|---|---|---|---|
| S1 | **已关闭** | 白名单不再含 `'/'`；匿名 `POST /api/rooms` 已返回 401（切片 6 conformance 断言） | 切片 2/6 | — |
| S2 | **已关闭** | `?seat=` 已删除（座位只由 `findSeatByUserId(session, X-User-Id)` 推导）+ 网关路径参数形状闸与编码（N3）+ 下游内部 token 校验（N4/N7）。conformance `slice-07.2-security` **43 项**与 `slice-07.2-boundary` 82 项钉住。⚠️ **P14 补上了原 §4 逐字要求、而此前缺失的那一条**（「非本房 token + `%3F` 走私」的**组合**）：`slice-07.2-security.ts` 第 6b 步实测 `HTTP 400 / code=10001`（网关形状闸就地拒，未发起下游请求）且不含 A/B 手牌 ⇒ **该条从 §4 搬出**（R511） | 切片 7.2-P0（`ff44a4d`）+ P1（`9084bf9`）+ **P14（`R511`）** | —（⚠️ 依赖 R98 的部署前提） |
| S3 | **已关闭** | 身份只从 `X-User-Id` / 握手 `auth.userId` 取；`rooms.controller.ts` 的 `dto.userId` 已删 | 切片 2/6 | — |
| S4 | **已关闭** | 客户端可达面与「吃整份 `session`」的形态**一起删除**：网关不再暴露 `POST /robots/move`（§7.1 的路由表里本来就没有它）、robot-service 的 `@Post('move')` 与 `RobotService.getBotMove()`（全仓唯一把完整 `GameSession` 交给 AI 的入口）从源码消失；`RobotModule` 保留 `BotPlayer`（AI 本体与单测不动）。判据：`robot-service/test/no-session-boundary.test.ts`（源码机械闸 + 正对照）、conformance `slice-07.2-hardening` 第 2 步（经网关与直连 3005 都 404）。切片 11 按 §4.2 的 `robot.decide`（`view` + `features`）重接时**不得**再引入接收 `session` 的路由 | 切片 7.2（`5be7522`，R135） | — |
| S5 | **已关闭** | `bot-` 前缀的两条出站通道都堵死：① `web/index.html` 连同它的 `bot-1`/`bot-2` 一起删除（A6）；② 网关**不再暴露** `POST /api/robots/create`（§9.6 规定它只由 room-service 调），且网关**不再代理 robot-service**（§4.1 没有这条边）⇒ `ProxyGateway.forwardToRobotSvc` 与网关的 `ROBOT_SERVICE_URL` 一并删除。robot-service 的 `/api/robots/create` 本体保留为**服务间**入口（P1 的 token 边界守着），房间侧出站仍走 R48 的 `seat-${seat}` 掩码。判据：conformance `slice-07.2-hardening` 第 3 步（经网关 404）与第 4 步（§9.8 机械扫描：一局里每条 S→C 消息 + `GET /api/rooms` 的 data + `room.join` ack 都不得含 `bot-`/`isRobot`/`botId`/`skillLevel`，并带探针正/负对照） | 切片 7.2（`5be7522`，R136） | — |
| S6 | **已关闭** | §5.4 剩下两半都落地（`api-gateway/src/http/rate-limit.ts` 是**唯一**的窗口实现）：① **HTTP 按已认证 `userId`** 20 次/5 秒（键 `ratelimit:http:{userId}`）→ 429 + `10006`；**公开路径完全不计数**（§5.4 没有「单 IP HTTP」这一维，凭空加会打伤 conformance 的造数步骤）；② **单 IP 并发 WS 连接 5**（键 `ratelimit:ws-conn:{ip}`，验签成功后 `ZADD`、`disconnect` `ZREM`、engine.io `heartbeat` 续期 TTL 兜底）；③ 两处 Redis 故障都 **fail closed**（HTTP 503+`10007`、WS 拒绝握手 `10007`）。判据：单测（窗口语义/两维度/fail-closed）+ 4 次变异自证 + conformance `slice-07.2-hardening` 第 7/8 步 | 切片 7.2（`bd2c69d`，R141） | — |
| S7 | **已关闭** | 脱敏规则有了**唯一实现** `packages/shared/src/logging/redact.ts`（纯函数、零依赖）：手机号保留前 3 后 4、JWT 全文与 `Bearer <x>`、`password(_hash)`/`refreshToken`/`accessToken` 键、`x-internal-token`/`x-token-jti` 头的值、**手牌类键**（`hand`/`cards`/`bottomCards`/`actionLog`/`playedCards`/`deck`）整体换成只留张数的占位（替换保留引号风格，JSON 日志仍合法）；`X-User-Id` **有意不脱敏**（§5.5 允许记录）。Nest 适配层 `createRedactingLogger(sink)` 也放在 shared（**不 import `@nestjs/common`**，靠结构化类型；因此**必须**实现 `setLogLevels`/`fatal`，否则 `NestFactory.create({logger:[...]})` 会让 api-gateway 启动即崩 —— R148）；五个服务 `main.ts` 各 `Logger.overrideLogger(...)`。判据：`redact.test.ts`（逐规则 + 负对照）、`redacting-logger.test.ts`（含 R148 两条）、机械闸 `no-raw-console.test.ts`（先去注释再判定，`console.*` 只许出现在五个 `main.ts`）+ 4 次变异自证 | 切片 7.2（`5c8398e`，R142/R148） | — |
| S8 | **已关闭** | 与 S2 同一个 `view()`：`?seat=` 已删；直连该路由现在需要内部 token（`slice-07.2-boundary` 断言直连无 token → 401+10002，直连带 token → 200） | 切片 7.2-P0 + P1 | —（⚠️ 依赖 R98 的部署前提） |

### 1.4 架构类 A1–A8

| # | 判定 | 证据（当前代码） | 关闭者 | 归属 |
|---|---|---|---|---|
| A1 | **已关闭** | 对局真源已是 Redis（+ 进程内缓存），`loadSession` 不再是死代码 | `b68c468` | — |
| A2 | **已关闭** | `ProxyGateway` 已成为真实 WS 代理（切片 5/6 的 ack 中转依赖它） | 切片 2 | — |
| A3 | **已关闭** | `@WebSocketServer()` 注入（非 `new Server()`）；每条契约消息都有 `@SubscribeMessage` 入口 | 切片 2 | — |
| A4 | **已关闭** | `onModuleInit()` 调 `startMatchingLoop()` | 切片 2 | — |
| A5 | **已关闭** | `onModuleInit()` 订阅 `game:events` | 切片 2 | — |
| A6 | **已关闭** | `web/index.html`（含 F01/F05/F07 的浏览器端规则引擎与回合驱动）已删除，连**四处**连带一起：① `Dockerfile.api-gateway` 的 `COPY web ./web`；② `main.ts` 的静态页服务（**包括启动期那句 `readFileSync(indexPath)`** —— 只删文件不删代码会让网关**启动即崩**）；③ `JwtMiddleware.isPublicPath()` 的 `'/'`/`'/index.html'` 分支 ⇒ 公开白名单**恰好四条**（§7.1 逐字）；④ R146：公开路径上也**无条件剥掉**客户端自带的 `X-User-Id`/`X-Token-Jti`。**副作用（R149 实测修正）**：`GET /` 与 `/index.html` 恒为 **404**（`forRoutes('*')` 被 `setGlobalPrefix('api')` 收窄为 `/api/*`，见 N14），关键是**不再返回任何 HTML** | 切片 7.2（`5be7522`/`55bf9f6`，R138/R146/R149） | — |
| A7 | **已关闭** | **四半全部落地**：①②③ 切片 7.2 已完成（网关 `AbortSignal.timeout(5000)` → 503+`10007`；`acquireBot` 3s；源码级超时闸）；④ **本片完成**（`cb3a1da`）：`room-service/src/gateway/game.client.ts` 统一到**注入的 `HttpService`**（删手写 `AbortController`），超时改由 `timeout:` 承担 —— 语义（超时分流/错误码/内部头/`/api` 前缀）逐字保留；⑤ **本片完成**（`cb3a1da`）：`game.start`/`game.snapshot`/`robot.acquire` **失败重试 1 次**（`maxAttempts = 2`），前提是 R201 的**幂等 `acquire`**（否则重试会重复建 bot 造孤儿）。⚠️ **P24/R613 复核（④ 的载体此后又换了一次）**：**N20/P4（Task 3）** 把传输换成 §4.2 的 **TCP RPC `ClientProxy.send()`** ⇒ 今天 `HttpService` 与「内部头 / `/api` 前缀」都**不在 room-service**（`game.client.ts:2` 是 `ClientProxy`）；§4.3 的超时/重试/错误码语义**逐字保留**（`GAME_CLIENT_TIMEOUT_MS = {start:3000,view:2000,snapshot:2000}`、`RPC_MAX_ATTEMPTS = 2`）。⚠️ **两次连带修复（门禁期实测）**：① `GAME_CLIENT` 的 `useClass` 让 Nest 去解析 `GameClient` 构造函数里那个**带默认值的 `options` 参数** ⇒ 容器 crash-loop（改 `useFactory` 显式构造，R216）；② A7 的**两张源码级闸**都把实现形态（`fetch`）钉进了正对照，而 A7④ 正是要改掉这个形态 ⇒ 判据改为「**有超时**」这一性质：`api-gateway/test/outbound-timeout.gate.test.ts` 与 conformance `slice-07.2-hardening` 第 9 步各**新增判据 A′**（注入式客户端必须带 `timeout:`），正对照只列仍走 fetch 的文件；**N20/P4 再换一次载体后，这条「不钉形态」的裁决被证明是对的**（`no-internal-http.gate.test.ts` 的头部注释逐字记着这次第二次失效） | 切片 2/5/7.1 部分 + 切片 7.2（`f17468d`）+ **切片 11（`cb3a1da`，R209/R210）**；载体迁移见 **N20/P4**（P24/R613 订正） | — |
| A8 | **已关闭** | `findAll()` 已改游标式 `SCAN`（禁止 `KEYS`），并排除 `room:*:*` 派生键 | 切片 6 | — |

### 1.5 新增 N 系列（A.2 里没有的偏差）

| # | 判定 | 证据 | 归属 |
|---|---|---|---|
| N1 | **已关闭** | 【已修，切片 10】根因**一处对齐**：`shared/src/ddz/types.ts` 删掉同名不同形的内部 `SettlementResult`，改为 `export type { SettlementResult } from '@fight-the-landlord/protocol'`；`settleGame()` 的返回类型因此**就是**契约类型（9 字段：`roomCode`/`baseScore`/`winner`/`landlordSeat`/`farmerSeats`/`multiplier`/`spring`/`landlordScoreChange`/`farmerScoreChange`），`game-service.publishEnded()` 不再拼 `roomCode`。**判据（三层）**：① `settle.test.ts` 直接把返回值喂 `validateOutbound({type:'game.settlement',…})` 必须不抛（旧实现实测：单测直喂先抛 `$.payload.roomCode must be a string, got undefined`；把旧 `{...result, roomCode}` 拼回去后**逐字**复现网关那条 `ProtocolError: $.payload.baseScore must be a finite number, got undefined`）；② conformance `slice-10` **185 项**在线断言三家都收到 `game.settlement`（字段集恰好 9 个 + 三家载荷逐字节相同）——未修栈上的原文是 `S10A0 等 game.settlement 超时（8000ms）`（**事件不存在**，不是字段不对）；③ `slice-09` 恢复的 5 条断言（155 → 160 项）在未修栈上同样红（`A0/B1 等 game.settlement 超时`），证明这条恢复不是装饰。**回头验收**：重跑全部 11 条切片后网关 `Blocked outbound game.settlement` = **0**（修前每结束一局 3 条） | 切片 10（`e773637`，R182）；`slice-09` 的断言恢复：`4ad2715`（R190③） |
| N2 | **已关闭** | 【已修】映射**可枚举**：`packages/game-service/src/game/rule-error.mapping.ts` 的 `RULE_ERROR_MAPPINGS`（顺序即优先级，每行带 `basis` 规格依据）+ `classifyRuleError()` 查表 + 兜底 `13001`。机械闸 `rule-error-mapping.test.ts` 三条：① **覆盖闸** —— `packages/shared/src/{ddz,rule}` 的**每一处** `throw new Error` 都必须被某条 pattern 命中（**必须支持模板字面量**，否则 `play.ts` 最关键的三条会被静默漏扫）；② **规格闸** —— `SPEC_ROWS` 逐行对账 `doudizhu.md` §11.1；③ **探针判别力** —— 注入 `zzz-unmapped-probe` ⇒ 覆盖闸红（原文：`ddz/play.ts 的 throw「zzz-unmapped-probe」没有任何映射（新增 throw 必须同步加映射）: expected undefined to be defined`），移除后 3 条绿。另含 R179 的「必须扫到**本检出**新增文案」硬断言（防「闸扫错树 ⇒ 恒真」）。C6 的「完整交付：类型化结果」见 C6 的剩余一半 | 切片 9（`1b0548a`，R164/R178/R179） |
| N4 | **已关闭** | **【已修】** 原状：§5.2 规则 3 未落地：**只有 game 的 `snapshot` 校验 `X-Internal-Token`**，`view`/`action` 与 `rooms` 路由都不校验。**conformance 实测把它量化了**：直连 3003（compose **已发布**该端口）+ 任意 `x-user-id: <受害者 id>` ⇒ 返回该玩家的 `seat` 与**完整手牌**，且可代其出牌 —— 这是**完全冒充**，比 N3 更直接。⚠️ **P0（切片 7.2 最小补丁）不关这条**：删掉 `?seat=` 只是让直连者不能再**选**座位，`x-user-id` 仍可任填 | 切片 7.2-P1（`9084bf9`）：四个下游服务的本地中间件（`/api/health` 豁免）+ `slice-07.2-boundary` 70 项 |
| N3 | **已关闭** | **【已修】** 原状：网关未对路径参数做 `encodeURIComponent` → `%3F` 查询走私（`GET /api/games/ABC%3Fseat=1` ⇒ 下游收到 `?seat=1`）。这是 **S2/S8 可达性的根源**（对照：`game.client.ts:84` 已编码，网关漏了）。**conformance 实测补正**：网关**只插值 `req.params.roomCode`、不转发客户端的 query** ⇒ 经网关的**唯一**利用路径就是 `%3F` 走私（同源 `?seat=1` 到不了下游），因此「同源 `?seat=`」那条断言在有漏洞的镜像上也是绿的、**不能单独作为判据** | 切片 7.2-P0（`ff44a4d`）：网关形状闸 + 编码，5 处插值全覆盖 |
| N5 | **已关闭** | **【已修】原证据行已过期，须按此更正**：原写「`POST /api/games` 无任何鉴权/内部 token 校验 → 直连 3003 可任意开局」——那半条**已由 P1 关闭**（game-service 的全局中间件要求 `X-Internal-Token`）。N5 的剩余实质是「**网关把开局入口暴露给已认证客户端** + 两处假注释说它没暴露（R95②）」。本片删掉网关的 `@Post('games')`（§7.1 的路由表里没有它）、把注释改成事实；game-service 的同名路由保留为**服务间**入口。判据：conformance `slice-07.2-hardening` 第 5 步（经网关 404，而直连带内部 token → 201、不带 → 401+`10002` 作正对照） | 切片 7.2（`5be7522`，R137/R95②） | — |
| N6 | **已关闭** | **【已修】**`GET /api/games/:roomCode` 与 `/:roomCode/state` 改为 §11.1 信封 `{ code: 0, data: PlayerView }`（与本控制器 `create()`/`action()` 同形），错误路径仍 `{code,message,data:null}`。**归属更正**：本条原先记为「切片 9」，而 `agent-briefs.md` 与派工都要求 7.2 收口 ⇒ **本片关闭**，切片 9 不再重复改这两条路由。判据：game-service 视图用例改读 `body.data`；conformance `slice-07.2-hardening` 第 6 步 + 既有 `slice-07.2-security`/`slice-07.2-boundary` 的 `isOkView` 改判 `body.code === 0`（修前恒为 false ⇒ 负对照） | 切片 7.2（`12afb5e`，R139） | — |
| N7 | **已关闭** | **【已修】** 原状：§5.2 规则 3 的**缺失的另一半** —— 网关没有向下游注入 `X-Internal-Token`（`headersOf()` 只转发 `userId`/`traceId`），下游无法区分「来自网关」与「直连伪造」。现由 `headersOf()` + `proxy.gateway.ts` 每跳注入，配合 N4 的中间件收口。⚠️ **N5/S4 仍未关闭**（它们需要额外的路由处置） | 切片 7.2-P1（`9084bf9`） |
| N8 | **已关闭** | **【已修】** 原状：`generateCode()` 在 `Math.random()` 的 base36 表示短于 6 位时（恰为 `0` ⇒ `'0'.substring(2,8)` = **空串**）返回空/短房间号，会被网关形状闸判 `10001`。现为 `.substring(2, 8).toUpperCase().padEnd(6, '0')`；用例用 spy 构造两个边界（`0` ⇒ 恒等 `'000000'`；`0.5` ⇒ 旧实现是 1 个字符）+ 形状契约 `/^[0-9A-Z]{6}$/`。**RED**：`expected '' to be '000000'` | 切片 7.1（`58aa73f`，R133） | — |
| N9 | **已关闭** | 【已修，独立小片 P3（`88498bb`）】`room:{code}` 从 **String(JSON)** 改为 **Hash**（§10.1 逐字）：字段**恰好** 7 个 （`code`/`mode`/`baseScore`/`status`/`maxPlayers`/`createdAt`/`timeoutAt`），读写集中到 `readMeta`/`writeMeta`，字段表由 `META_FIELDS` **单一驱动**（写侧机械枚举 ⇒ 不可能多写 `players`；读侧校验字段集 ⇒ 坏数据当 `null` 并记 error）；**一次 `HSET` 全字段** + **显式 `EXPIRE 3600`**（Hash 不继承 TTL —— 本次最容易丢的东西）；`RoomMeta.maxPlayers` 收窄为 §3.1 的字面量 `3`。**爆炸半径比原登记小得多但也比计划估的大**（R263）：生产代码只有 `rooms.service.ts`；`robot-service` 只做 `EXISTS`（不必改）；测试里是 **4** 条 `strings.get` 而非 1 条。判据（单测 + 在线各一套）：Hash 形状 / 字段恰好 7 个且全字符串 / `TTL ∈ (0,3600]` / 读回类型还原 / 反向 `GET` 报 WRONGTYPE；**在线**（`slice-07.2-hardening` 第 10 步，房号取自真实 `POST /api/rooms`）实测原文：`TYPE room:XKSY2A = hash`、`HKEYS` = 7 字段、`TTL = 3600`、`GET` → `WRONGTYPE`。修前 RED 原文：`AssertionError: room:{code} 仍是 String —— §10.1 要求 Hash: expected true to be false`；在线 `TYPE room:X1WEE3 … 期望 "hash"，实际 "string"` | 独立小片 P3（`88498bb`） | — |
| N10 | **已关闭** | **【已修】**原状：`docker-compose.yml` 除了 3001–3005 还发布了 `redis:6379`（**无认证**，里面就是 `GameSession` 与三家手牌）、`mysql:3306`（root/root）、`douzero:2021`。R98 只点名下游端口，但同一条理由对这三者更强。处置：宿主映射一并移入 `docker-compose.override.yml`（开发/联调形态），生产形态只留 `api-gateway:3000` | 切片 7.2（R145） |
| N11 | **已关闭** | **【已修】**原状：`JwtMiddleware` 在**公开路径**上直接 `next()`，**不剥**客户端自带的 `X-User-Id`/`X-Token-Jti` ⇒ `headersOf()` 会把它当身份转发给下游（今天不可利用 —— 下游公开路由都不读它；但会**投毒** R141 的限流桶）。处置：在 `hasInternalToken` 之后、`isPublicPath` 之前**无条件** `delete` 这两个头（`X-Trace-Id` 保留，它是链路追踪不是身份） | 切片 7.2（`5be7522`，R146） |
| N12 | **已关闭** | 【已修，独立小片 P3（`eb8523b`）】网关**未知路由**改返回 §11.1 信封：新增全局过滤器 `http/not-found.filter.ts`（`@Catch(NotFoundException)`），`{ code: 10001, message, data: null }`。**错误码由 R244 裁决为 `10001`**（§11.2 无「路由不存在」专用码；新增码违反 GC7 与 `errors.test.ts` 的 `SPEC_CODES` 封闭性）。⚠️ **只拦 404**：六条判据钉住「不得改别人的信封」—— 代理写出的 `12001` 404 不改、抛出的带信封 404 不改、401/403/429/503 **一字不改**、`headersSent` 不二次写、`@Catch` 元数据恰好只含 `NotFoundException`。修前 RED 原文：`expected { statusCode: 404, message: 'Cannot GET /definitely-not-a-route', error: 'Not Found' } to deeply equal { code: 10001, …(2) }` | 独立小片 P3（`eb8523b`） | — |
| N13 | **已关闭** | 【切片 P11 关闭（`325ba0d`，R453/R456）】原状：§5.4 只定义四个维度，HTTP 维度是「**单用户**」，**没有**「单 IP HTTP」⇒ 登录/注册/刷新这条**未认证**通道完全不计数（暴力破解面）。**修法**：`api-gateway/src/http/rate-limit.ts` 新增 `HTTP_IP_RATE_LIMIT = { max: 120, windowMs: 60_000 }` + `isIpRateLimited()`（与既有维度**同形**的 ZSET 滑动窗口），接线在 `http-rate-limit.middleware.ts`。**§5.4 已补第五维**（规格表 + 「为什么比单用户宽」的理由段）—— R453 逐字要求「否则就是实现里的魔法数」。<br>⚠️ **执行期裁决 R456（计划措辞被 agent 顶回）**：计划 Step 3 写「插在**既有单用户判定之后**」，而该判定**之前**有一条早退 `if (没有已认证 x-user-id) { next(); return; }` ⇒ 按字面插会**对登录/注册/刷新完全不可达**，等于「N13 名义关闭、实质没关」。**实测后改为放在早退之前**（覆盖全部 HTTP 请求）；连带 ① 两条既有用例判据收窄（守的东西不变：不碰用户桶 / R146 的投毒面）② 公开路径从此也 fail-closed（Redis 故障 ⇒ 503，新增判据钉住）③ 既有「用户 20/5s」用例换**状态化** ZSet 替身（旧替身共享计数器 ⇒ 第 11 次就 429 的**假红**）。<br>**判据**：`http-rate-limit.test.ts` **+7**（原 138 → **145**）；含**正对照**「同一 IP 20 连发注册全部放行」（那正是原登记的阻塞理由）、「不同 IP 互不影响」、「阈值字面量 `{120,60_000}`」、「窗口滑出后放行」、「未认证路径第 121 次 `429+10006`」、「公开路径 Redis 故障 fail-closed」。 | 切片 P11（`325ba0d` + `9d1a7bd`，R453/R456） |
| N14 | **已关闭** | 【已修，独立小片 P3（`3608bc8`）】§7.1「`/api` 之外一律 404」有了**两条并列**判据（R245）：① **行为闸**（真 HTTP）：`/`・`/index.html`・`/games`・`/apix`・`//api/rooms` ⇒ **404 + §11.1 信封**，且**验签中间件 `mwCalls === 0`**（证明它们是**绕过**中间件的路径，正是 N14 的实质）；正对照 `/api/rooms` 匿名 ⇒ **401 + `10002`** 且 `mwCalls === 1`。② **源码机械闸**：`ILLEGAL = 显式以 `/` 开头且不以 `/api` 开头` 的注册；正对照**点名** `gateway.controller.ts`/`health.controller.ts`（R179：防相对路径写错层静默扫到主检出 ⇒ 恒绿）。**闸在当前源码上本就绿**（今天没有非法注册）⇒ 判别力靠**注入** `src/tmp-illegal.controller.ts`（`@Get('/foo')`）实测红、删除后恢复（已留档）。⚠️ R260/R280：**裸 `/api` 不入「必须 404」集合** —— 它就是前缀本身，Nest 为它注册了 `prefix+'$'` 那条中间件路径 ⇒ 匿名实测 **401**（`['api$','api/*']`）。**两个 agent 独立地、以不同方式发现了同一件事**并各自从清单里剔掉它。修前 RED 原文：`匿名 GET / 的 §11.1 信封 code … 期望 10001，实际 undefined` | 独立小片 P3（`3608bc8`） | — |
| N15 | **已关闭** | 【两半合拢：前端半边切片 9（`32e7e09`）+ **后端半边独立小片 P3（`0896e51`）**】后端把 WS 连接限额从「握手后 `rejectHandshake`」挪到 **engine.io `allowRequest`**（R246）⇒ 超限客户端拿 **`connect_error`**（**传输层**拒绝），不再「连上即被踢」。**删掉** `handleConnection` 里的旧检查，限额判定**只有 `checkAllowRequest` 一处**（并加结构判据钉住「只有一处、且不再发 `system.error{10006}`」—— WS 维度的该形态**已彻底消失**，HTTP 维度的 429+`10006` 不变）。⚠️ **判据形态随实现变化**（R282，不是放宽）：旧的合成布尔 `kicked || error` 拆成**两个独立观测通道** —— ① 第 6 条 `sawConnectError === true`；② 它**从未**出现 `connect`；③ 前 5 条**仍 connected**（含「前 5 条都观测到 `connect`」的正对照，证明第 6 条的「没连上」不是空测）。**约 6 条既有断言**改成以 `checkAllowRequest` 为入口（R265）。**实现细节**（我 R246 的注释写错了，R254 第 3 条）：`@WebSocketGateway` 的 `allowRequest` **只能给模块级闭包**（装饰器求值期没有实例，`this` 是模块作用域）⇒ 落地为「实例构造时登记进模块级槽位、闭包转发，未登记即 fail-closed」；名额挂**请求对象**（传输层无 `socket.id`），释放侧取回同一份而**不重新推导 IP**（R266）。修前 RED 原文：`第 6 条不得进入 connected —— 否则还是「连上即被踢」: expected true to be false`；旧形态 `静置后 connected=false，sawConnect=true，sawConnectError=false，kicked=true` | 前端半边：切片 9（`32e7e09`）；**后端半边：独立小片 P3（`0896e51`）** | — |
| N16 | **已关闭** | **【已修】**原状：`classifyRuleError` 的逐因映射与 `docs/games/doudizhu.md` §6.1/§11.1 **方向相反** —— 「压不过上一手」映成 `13001`（应为 `13006`）、「牌不在手中」映成 `13006`（应为 `13001`）。`design.md` §11.2 只定义码义，**逐因映射的唯一出处是玩法 §11.1**。处置：按 §11.1 收敛，并把这张表变成**规格闸**（`SPEC_ROWS` 逐行断言），连带改 `game.service.test.ts` 的两行期望值。**该闸就是它的防复发装置** | 切片 9（`1b0548a`，R164） |
| N17 | **已关闭** | 【已修，切片 10】**两侧同改**：① `game-service.finishTransition()` 的 winner 分支在 `saveSession` 之后**先** `publishSeatViews('game.state_updated', session)`、**再** `publishEnded()`（§6.7：同一次转移内快照先到并被应用，客户端渲染结算时才有最终 `cardCounts`）；② `room-service.ws.gateway.onGameEvent()` 对 `view.state === 'ended'` **只发** `game.state_update`，**不发** `game.current_turn`（终局没有下一回合；否则 `currentTurnPayload()` 会读不再推进的 `turnDeadlineAt` 算出一个假 30s）。**判据（三层，全部结构性、不依赖墙钟）**：① 单测 —— `game.service.test.ts` 断言 `endedViewIdx >= 0 && endedViewIdx < endedIdx`、三家 `state === 'ended'`、版本等于最终版、胜者 `cardCounts[seat] === 0`、载荷 9 字段（RED 原文 `终局必须发一版 state==="ended" 的 game.state_updated: expected -1 to be greater than or equal to 0`）；`ws.gateway.test.ts` 断言 version 7 只发 `['game.state_update']`（RED 原文实际 `['game.state_update','game.current_turn']`），并带**正对照**（同形状 `playing` 视图确实发两条）；② conformance `slice-10` 三家都收到同版本的 `ended` 视图 + ended 下标 < settlement 下标 + 终局版 **0 条** `current_turn`（**先**证明 `v(ended−1)` 确有 `current_turn`）；③ **逐手覆盖度硬断言**：`observedA === 20` / `observedB === 16`（旧实现 19/15 —— 「最后一手的视图整体缺失」的量化形态，`slice-09` 未修栈的 `info` 实测就是 `在线可观测 19 手`） | 切片 10（`5a3a1e0` + `4ad2715`，R187/R189） |
| N18 | **已关闭** | **【已修】**原状：前端选中态按**牌值**记录（`toggleCard` 用 `indexOf(value)`、`Hand.vue` 用 `selected.includes(value)`）⇒ ① 同一点数**最多只能选一张**（点第二张同点数的牌会把第一张取消）⇒ **对子/三张/炸弹/四带二/连对从 UI 永远送不出去**（这局从界面上打不完）；② 点一张同点数的牌会**整组高亮**（UI 说谎）。契约与后端都**允许**重复值（`validate.ts` 的 `game.play` 只校验每张是合法 DouZero 值 + 非空；`handlePlayCards` 按点数逐个核销），所以缺陷纯粹在前端。处置：选中态改按 `store.hand` 的**下标**、`Hand.vue` 的 `@toggle` 改 emit 下标、`play()` 按点击顺序 `map`（不排序不去重，F01）、新增手牌内容指纹 watcher 兜「下标过期」。判据：`table-play-ui.test.ts` 三条（含 `expected +0 to be 2` 的 RED 原文与「点一张即置位」的正对照） | 切片 9（`db8b698`，R173） |
| N19 | **已关闭** | 【新登记 + 同片关闭（切片 10）】`room-service/src/match/match.service.ts:394` 的 `startGame` 把 `baseScore` **硬编码 `100`**，不读房间元数据 ⇒ 即使 `settleGame()` 改读 `session.baseScore`（C26），**§3.1 `Room.baseScore` → §4.2 `GameStartRequest.baseScore` 这一跳仍然是断的**（房间底分永远到不了会话；今天不可见只因为 `rooms.service.create()` 恒写默认 100）。处置：`startGame(roomCode, room.baseScore, seats)`。判据：`match.service.test.ts` 新增「房间底分 200 ⇒ 出站 `baseScore` 必须是 200」的**判别性**用例（旧实现恒 100，RED 原文 `expected 100 to be 200`；原有 `baseScore: 100` 断言保留为默认路的锚点） | 切片 10（`9f4d69f`，R186） | — |
| N20 | **已关闭** | 【已修，独立小片 P4】§4.2 的 TCP RPC **整条落地**（一次全切，无并存通道）：① `game-service`(3103) / `robot-service`(3105) 各自 `connectMicroservice({transport: Transport.TCP, options: {host:'0.0.0.0', port: RPC_PORT}})` + `startAllMicroservices()`；② 七个 `@MessagePattern` 用 `packages/protocol/src/rpc.ts` 的 `RPC_PATTERNS` 常量（**不写字面量**，`messages.test.ts` 钉住逐字）：`game.start`/`game.view`/`game.snapshot`/`game.action`（R219 补）/`robot.acquire`/`robot.release`/`robot.decide`；③ **全部**调用点从内部 HTTP 换成 `ClientProxy.send()`，超时/重试**逐字**照 §4.3（3s/2s/3s 各重试 1 次、`robot.decide` 5s **不重试**），错误码走 R220 的 `RpcResult` 信封（5 位码原样过界）；④ 内部 HTTP 路由**整条删除**（`POST /api/games`、`GET /api/games/:code/snapshot`、`POST /api/robots/{acquire,release,decide}`）⇒ 404；⑤ compose：基文件只 `expose` 3103/3105（生产形态 `ports` 为空），宿主映射只在 `docker-compose.override.yml`。**判据**：`slice-07.2-rpc` **61 项**（新增，含探针判别力自证与「生产形态不发布 RPC 端口」）+ `slice-11` 44 项（机器人局全程经 RPC 驱动到收束）+ 单测 `game.rpc`/`robot.rpc`/`rpc-listen-bind`/`game.client`/`robot.client`/`no-internal-http.gate`。⚠️ **门禁期抓到 4 个真缺陷**（都「单测全绿、容器/门禁红」）：R239 `connectMicroservice` 的 `options` 多嵌一层 ⇒ 端口静默回落 3000、RPC 端口**从未绑上**；R240 三条 robot HTTP 路由**漏删**；R241/R242 两条 conformance 判据自身缺陷（假红 / 恒绿）—— 详见计划文件「门禁期裁决」。⚠️ **`design.md` §2.3 的 `ROBOT_SERVICE_URL` 行、§4.2 的 `[偏差]` 注记**已按 §A.3 流程改写（本片收口） | **独立小片 P4**（`b5d02ce` 及之前 8 个 commit） | — |
| N21 | **已关闭** | 【已修，独立小片 P3（`f65f936`）】**§9.6 的兜底回收现在扫得到「`release` 丢失」的绑定机器人**：新增 **`bot:bound:{botId}`**（String(JSON) `{roomCode,seat,boundAt}`，TTL 3600s）作为**绑定中的反向索引** —— 池是**空闲**集合 ⇒ 绑定中的机器人 `ZREM` 出池、`ZRANGEBYSCORE` **扫不到**，因此该情形在**结构上**无法被发现（这正是本条登记的张力）。`acquire` 的 `ZREM`+`SET` 与 `release` 的 `ZADD`+`DEL` **各自成对写在同一段代码**；`reclaimIdle()` 追加第二轮 `SCAN bot:bound:*`，与**权威** `bot:{botId}` 交叉核对（悬挂视图只清视图、不一致按权威走、坏视图清掉不崩）。⚠️ **回收判据只有「`room:{roomCode}` 不存在」**（执行期裁决 **R262**：§9.6 逐字是「`idleSince` 超过 10 分钟 **_且_** 房间已不存在」的**合取** + 「**对局中机器人不得被回收**」；我在 R247 里写的「`boundAt` 超 10 分钟**或**…」是**析取**，会把正在打的一局里的机器人回收掉 —— 一局超过 10 分钟完全正常。**我写错了，已就地标注取代**）。**判据**：单测三条正向（acquire 写索引 / release 删索引 / 回收扫得到房间已消失的绑定机器人）+ **一条正对照**（房间**还在** ⇒ 不得回收）；修前 RED 原文（核心）：`回收没扫到绑定的孤儿机器人 bot-f25fd849 —— 实际 []: expected [] to include 'bot-f25fd849'`。**在线实证（协调者，真实栈）**：`[RobotPool] Reclaimed bound bot bot-6ffc78dbc (the room S11IDEM referenced by the view is gone; boundAt age=58998ms)` ⇒ `bot:bound:*` 与 `bot:{botId}` 双双清空。`design.md` §10.1 键表已补该键并写明「权威是 `bot:{botId}`，`bot:room:*`/`bot:bound:*` 都是它的视图」 | 独立小片 P3（`f65f936`） | — |
| N22 | **已关闭** | 【新登记 + 同片关闭（独立小片 P4 门禁期发现）】**`robot.pool.takeIdle()` 的「幽灵成员」静默吃掉机器人容量**：`takeIdle()` **先 `zrem` 再 `get`**，记录不存在时直接 `return null` ⇒ ① 该成员已被 `zrem`、函数却报「池空」⇒ 调用方 `createBot()` 新建 ⇒ **容量净减**；② 与 `reclaimIdle()`（会清悬挂）**口径不一致**；③ `poolSize()` 直接用 `ZCARD`，把幽灵算进「空闲数」，与 `listIdle()`（按记录过滤）**分叉**。**现场证据**（conformance agent 受控复现 + 协调者独立复核）：`ZCARD bot:pool:ddz`=**2** 而两个成员 `bot-79659432`/`bot-41887b4c` 的 `EXISTS bot:<id>` **都是 0**。**为什么既有判据抓不到**：`slice-11` 第 5 组只断言「按机器人数**净增**」、第 6 组只断言「两次 acquire 之间 `ZCARD` **不变**」—— 两者都是**相对量**，对绝对容量退化为 0/1 完全免疫（R115 同族）。**修法**（键表不动，仍是 §10.1 的 ZSET）：`takeIdle()` 循环到「取到**记录存在**的成员为止」（空记录 ⇒ `zrem` + `continue`，带 `MAX_TAKE_IDLE_SCAN=64` 上界）；`poolSize()` 改为**只读**按记录过滤。**判据**：`robot.pool.test.ts` 三重正向（悬挂被清 / 两次 acquire 都拿得到 / `poolSize` 与 `listIdle` 口径一致）+ 旧实现 RED 原文 `expected 1 to be +0` 与 `expected 'bot-6bdda61d' to be 'bot-58777366'`；conformance 侧 `slice-07.2-rpc` 第 2 组的**绝对**性质判据（池里**每一个**成员都必须有 `bot:{id}` 记录），纯 `redis-cli`、不经 RPC ⇒ 修前确定性红（两次运行悬挂清单逐字相同） | 独立小片 P4（`5baa093` + `f7838a9`，R231/R238） | — |

> **S2/S8 的剩余面已被穷举收敛（后端在修前镜像上逐一核查 + 实测）**：
> 经网关**只剩**「直连 3001–3005 + 伪造 `X-User-Id`」这一条（= N4/N7）；其余路径都已排除 ——
> `/games/:code`、`/:code/state`（本片收口）、`/bid|play|pass`（`actAndView` → `findSeatByUserId`）、
> `/snapshot`（需内部 token，且**网关未暴露**该路由）、WS `game.view|resync|reconnect`（只传 `userId`）、
> Redis `game:events` 的 `seatViews`（按 `roomCode:seat → userId` 逐座投递，未整体广播）。
> 因此「继续找第四条读手牌的路」这个方向可以停了，**火力应集中在 N4/N7**。

| N23 | **已关闭** | 【新登记 + 同片关闭（独立小片 P5）】**`shared/src/rule/beat.ts` 的 `canBeatWithHand` 是死代码**，同时是「同一事实的第二实现」（真正的比较走 `rule.ts` 的 `canBeat`）。**实证无调用点**（不是凭覆盖率 0% 就删 —— R271 逐字要求 grep 原文）：`grep -rn "canBeatWithHand" packages/*/src packages/*/test apps/*/src apps/*/test tools/` 只命中**定义本身**（`packages/shared/src/rule/beat.ts:4`），零调用；`grep -rn "rule/beat\|beat\.ts"` 另得 `src/index.ts:4` 的 re-export + 三处**注释**（`rule/rule.ts:143`、`ddz/play.ts:60`、`rule/rule.test.ts:61`）。处置：删文件 + 删 `index.ts` 的 re-export + 三处注释改成不再指向不存在的文件（只改注释，不改行为）；删后源/测试/工具**零命中**。**判据**：`pnpm --filter @fight-the-landlord/shared test:coverage` 行覆盖率**上升** 95.38% → **97.58%**（少了一个 0% 文件 —— ⚠️ 那是**预期**，不得读成「测试变多了」）+ `turbo run test lint --force` 29/29 | 独立小片 P5（`e0642ca`） | — |
| N24 | **已关闭** | 【新登记 + 同片关闭（独立小片 P5）】**§13.3 的覆盖率门槛此前从未落地、§13.4 的 CI 六阶段此前整条不存在**（仓库里没有任何 CI 配置，`scripts/ci.sh` 也没有）—— 两者都**不在 A.2 偏差表里、也从未编号** ⇒ 对账表的「已关闭」不等于 design.md 全部落地。**① §13.3**：`packages/shared/vitest.config.ts` 配 `provider:'v8'` + `include:['src/**']` + `exclude:[...coverageConfigDefaults.exclude, 'src/index.ts', 'src/protocol/message.ts']`（各自注释理由）+ `reporter:['text']` + **`thresholds.lines = 80`**；`packages/shared/package.json` 加 `test:coverage`。**「会失败」已自证**：临时抬到 99 ⇒ 产品脚本非零退出（`ERROR: Coverage for lines (95.38%) does not meet global threshold (99%)` + `ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL` + `Exit status 1`），改回 80 ⇒ 零退出且配置与改前 `diff` **IDENTICAL**。**② §13.4**：`scripts/ci.sh` 六阶段逐字照规格（阶段名+耗时、`set -euo pipefail`、`ERR` trap 点名失败阶段）+ `.github/workflows/ci.yml` 薄调用 + 根 `package.json` 的 `"ci"`。**六阶段全绿**原文（`1/6 install` 3s · `2/6 lint` 9s 12/12 0 cached · `3/6 build` 10s · `4/6 test` 26s · `5/6 coverage` 2s · `6/6 eslint-forbidden` 5s，五条闸分别 8/8/5/6/3 passed）。⚠️ **三处执行期发现**（详见计划文件 R289/R291/R292）：`coverage.exclude` 在 vitest 里是**整体覆盖**（自写数组会静默取消 `**/*.test.ts` 排除 ⇒ 测试文件进分母，**这是最容易把门槛做假的地方**）；第 6 阶段必须断言 `Tests N passed ≥ 1`（裸调用在「过滤名失效 + 退出码 0」时会**恒绿**，已用探针 A 自证：脚本退出 1 并点名）；`--frozen-lockfile` 保留、`--store-dir` 按环境条件附加（本机 `ERR_PNPM_EACCES`，真 CI 上参数不出现）。**§12.4 的落地形态同时按 R268 裁决**：以既有五条 vitest 源码闸为准，**不照搬 ESLint 插件**（`design.md` §12.4 已改写） | 独立小片 P5（`f082cf6` + `c563fd8`，R270/R269/R268/R289/R291/R292） | — |
| N25 | **已关闭** | 【新登记 + 同片关闭（独立小片 P5）】**§2.4 的 `checks` 此前不存在、且从未区分存活/就绪**（端点存在、被 compose 用，但响应体只有 `{status,service}`）。落地：五个服务各一份 `src/health/health.service.ts` + `health.controller.ts`（形状与文案逐字一致，**只有 `checks` 的键集合不同**）；`GET /api/health` = **就绪**（真查**已有**依赖，任一 down ⇒ `degraded` + **503**）、`GET /api/health/live` = **存活**（不查依赖、恒 200、**不含 `checks`**，R285）；`user-service` = `{redis,mysql}`，其余四个 = `{redis}`（**只报真的依赖的**）。**不新建连接**（R267 逐字）：`game-service` 的 Redis 从 `GameService` 构造函数里的 `new Redis()` 提成 `src/redis.provider.module.ts` 的 provider，业务与健康检查共用**同一个实例**（R284，门禁断言 `mod.get(GameService).redis === mod.get(Redis)`）。**容器验收实测抓到 3 个真缺陷**（`turbo test lint` 当时 29/29 全绿 —— 又一次「单测全绿、容器红」）：① `/api/health/live` 恒 **401**（网关 `publicPaths` 与四个下游 `DEFAULT_EXEMPT_PATHS` 都只列 `/api/health` 且是精确匹配）；② `ftl-robot-service` **crash-loop**（`HealthController` 同时被 `AppModule` 与 `RobotModule` 注册，加构造依赖后 `RobotModule` 上下文解析不到 provider）；③ `:3000/api/health` **没有 `checks`**（`GatewayController.@Get('health')` 与 `HealthController.@Get()` 同路径重复注册，Express 取先注册者 ⇒ §2.4 在网关**静默失效**）。三者已修，并新增 `packages/api-gateway/test/container-assembly.gate.test.ts`（8 条用例、三条装配不变式、每条自证判别力，R295）。**503 的真容器证据**（一次性隔离容器 + `REDIS_URL=redis://127.0.0.1:6399`，跑完即删、不碰常驻 8 个）：`READY /api/health 3999 => 503 {"status":"degraded",...,"checks":{"redis":"down"}}` + `LIVE /api/health/live 3999 => 200 {"status":"ok",...}`。最终验收：8 容器 **healthy** + 五服务 `checks` 字段集恰好 + `live` 不含 `checks` + 近邻 `/api/healthz`·`/api/health/livex` 仍 **401** | 独立小片 P5（`f039981` + `2c49221` + `94edc10`，R267/R284–R296） | — |

| N26 | **已关闭** | 【新登记（独立小片 P6，裁决 **R309**）/ **实证结论：无影响 —— 本条不是缺陷，是一条约束**】⚠️ **判定值只能是那四个**（`scripts/ledger-counts.mjs` 的 `VERDICTS` 口径漂移闸），所以这里写「已关闭」；**它的含义是「已实证、无需改代码」**，**不是**「修好了一个缺陷」。<br>**对象**：`GameService.timers` 在计时器触发后**不自我清理** —— `startTurnTimer()` 把 `TimerHandle` 放进 `this.timers`（`game.service.ts:427`），而 `createBidTimer`/`createPlayTimer` 的回调**不删表项**（`shared/src/ddz/timer.ts` 只 `clearTimeout`）⇒ 触发后的旧句柄仍留在 map 里。**R119 登记了它、但从未立条。**<br>**为什么无害（三条实测/既有证据）**：① 唯一读取点是 `clearTimer(roomCode)`（`:432`）与 `startTurnTimer()` 开头的 `this.clearTimer(roomCode)`（`:417`）⇒ **每房至多一条**表项，记忆有界，**不是泄漏**；② `grep -rn "timers\.\(has\|size\|get\|keys\)" packages apps tools` 只命中 `game.service.ts:432`（`clearTimer` 自己）与一条**测试注释** ⇒ **没有任何生产/测试判据依赖它表达「有活动计时器」**；③ 既有测试自己就记着这件事 —— `game-service/test/game.timer.test.ts` 的注释逐字：「⚠️ 计划 Task 4 Step 1 这里写的是 `timers.has('ROOM-T3') === false`，但**两条实现都做不到** … 真正的判据是『没有安装新计时器』」（实测形态 `expect(service['timers'].get('ROOM-T3')).toBe(fired)`）。<br>**处置：不改生产代码**（YAGNI —— 改它要动被 8 个测试文件覆盖的计时器路径，收益只是「表项更干净」）。⚠️ **本条的用途是一条约束**：**任何判据都不得用 `timers.has(roomCode)` / `timers.size` 表达「该房有活动计时器」** —— 若要依赖，必须先让回调自删表项（那是另一条独立改动，需重跑计时器全套）。 | **新登记**（独立小片 P6，R309；原 R119 只登记未立条） | — |
| N27 | **已关闭** | 【新登记（独立小片 P8，裁决 R400）+ 同片收口】**`GameState.deck` 是死字段，规格要求删除而实现未删**。**实证**（收口前）：`grep -rn '\bdeck\b'` 的命中里 `GameSession.deck` 只有 **1 处声明 + 2 处赋空值**（`game.ts:29,97` 的 `deck: []`）、**零读取方**；`card.ts` 与 `tools/mock-server` 的 `deck` 是各自发牌函数的**局部变量**（与 `GameSession` 无关）；`redact.ts` 的注释逐字记着「`PlayerView` 现在不含它」⇒ 也从未出站。**改法（TDD，先让 tsc 暴露引用面）**：先删 `shared/src/ddz/types.ts` 的字段声明 ⇒ `tsc --noEmit` 精确报出 **5 处**（`game.ts:29,97` 的赋值 + `types.test.ts:41` + `features.test.ts:29` + `game.test.ts:35` 的 `dealt.deck` 断言），逐个删除；`tools/conformance` 的 `LEAK_KEYS` 与 `slice-05` 文案同步（它是「出站禁止键」清单，而 `PlayerView` 自始不含 `deck` ⇒ 移除前那条是**空转**的）。**判据比原来更强**：`game.test.ts` 原断言 `dealt.deck` **长度为 0**（恰好允许字段以空数组存在）⇒ 改为 `expect('deck' in dealt).toBe(false)`，断言**字段不存在**。**验证**：`shared` 187 passed · 全量 `test lint --force` **29/29, 0 cached** · `grep -rn '\.deck\b' packages/*/src apps/*/src` **零读取** · conformance `slice-05` 29 / `slice-11` 50 / `slice-07.2-boundary` 82 全绿 · 8 容器 healthy | 独立小片 P8→N27 收口（`2b228c0` + `dc8c093`） | — |
| N28 | **已关闭** | 【新登记 + 同片关闭（真浏览器验证发现，`a5a0cb6`）】**S→C 推送的线格式两端漂移：真后端的每一条推送都被客户端拒收**。网关转发时 `client.emit(type, message)` —— body 只有 `{ version, payload }`，`type` 由 socket.io 的**事件名**承载；而 `validateInbound(msg)` 原为 `return validateOutbound(msg)`，后者**要求 `msg.type` 是字符串** ⇒ 对真网关必抛 `ProtocolError: $.type must be a string, got undefined`，客户端**一条推送都不处理**（服务端已 `room.matched`→`game.deal`→叫抢→出牌，界面永远停在「正在匹配…」）。**为什么长期不可见**：`tools/mock-server` 发的是 `socket.emit(checked.type, checked)`（**body 带 `type`**），而客户端端到端测试与 conformance 用的 `.type` 是**客户端记账字段**、不是线格式字段 ⇒ **对着 mock 能过、对着真网关必挂**；且 **CI 里没有浏览器** ⇒ 整条浏览器路径无人覆盖。**改法**：`validateInbound(type, msg)` 由**事件名**传入 `type`（**必填** —— 可选会退化成旧形态），函数内合成 `{ ...body, type }` 再校验（**以事件名为准**，容忍 body 多带 `type`）；客户端 `handleServerMessage(type, raw)` 同步。**未**给 `ServerMessage` 去掉 `type`（它被 47 条 protocol 测试 + mock + conformance 消费）⇒ 取**加性**改法、零连锁修改。**判据**：protocol 新增「accepts the REAL wire shape（body 无 type）」+「仍拒绝『事件名合法但 body 不符』」；client 新增 B2 回归（真实线格式）+「body 多带 type 的 mock 形态单列一条兼容判据」。**验证**：真浏览器走到**牌桌**（截图留证：房间 v10、出牌中、地主 16 张、我 13 张、上一手 `A A`、底牌 `J 6 3`、出牌/过牌按钮可用）。 | 真浏览器验证（`a5a0cb6`） | — |
| N29 | **已关闭** | 【新登记 + 同片关闭（同上）】**客户端默认把 socket.io 指向 mock（3400），真后端反而要人工改配置**。`apps/client/.env.development` 硬设 `VITE_WS_ENDPOINT=http://localhost:3400`，`config.ts` 的 **fallback 默认值也是 `3400`** ⇒ `dist/` 里也打进了它（**生产构建同样连不上真网关**）。⇒ 默认开发路径下「浏览器连不上真后端」是**默认发生**的，而 CI 无浏览器 ⇒ 长期未暴露。**改法**：`.env.development` 去掉该变量（回退**同源**，由 `vite.config.ts` 的 `/socket.io` 代理转 3000）；`config.ts` 默认值改 `''`；mock 配置移到显式可选的 **`apps/client/.env.mock`**（`cp .env.mock .env.development.local`，`.local` 已 gitignore）。 | 真浏览器验证（`a5a0cb6`） | — |
| N30 | **已关闭** | 【新登记（真浏览器验证发现）+ 切片 P9 关掉 ②】**三处浏览器体验缺陷**：① **socket 连不上时 UI 不呈现连接状态** —— 只有一句内部的 `匹配失败（code=-1）`，不告诉用户「连接不可用」（会话层有 `SessionNotice` 机制但 `notice.value` 恒 `null`、`hasConnected:false` 未被呈现）；② **退出登录后 `game.matching` 残留** —— `matching=true` 时点「退出」回登录页，再登录任意账号，大厅直接是「正在匹配…」+「取消匹配」而**没有「随机匹配」**可点（须先点「取消匹配」）；③ **大厅没有「创建房间」入口** —— 只有「随机匹配」+ 输入房号「加入」，房间列表项**不可点击**。<br>**② 已关闭（切片 P9，R419）**：根因是**会话销毁不复位 store** —— `stopGameSession()` 只 `disconnect()`，没有复位 `game.matching`。修法：`stopGameSession()` 里 `useGameStore().reset()`（一处覆盖 `signOut()` / REST `BACK_TO_LOBBY` / `restartGameSession()` 三条路径）。判据：单测两条（`stopGameSession()` 与 `auth.clearLocalSession()` 后 `matching === false`），修前 RED 原文 `expected true to be false`。<br>⚠️ ~~仍未关闭的是 ① 与 ③~~ ⇒ **①③ 已由切片 P11 关闭**（`cfd1a83` + `ea5618a`，R454/R455/R459）：**③** 新增 `rest.createRoom()`（走既有 `authedRequest`，未另造封装）+ 大厅「创建房间」按钮 + 房间列表项可点（含 Enter）；⚠️ **R61 纪律**：`lobby.vue` 里 `send('room.join'` 仍**只有 1 个调用点**（有源码级断言钉住），三条入口（输入房号 / 列表项 / 建房后）全走 `join(entered?)`，ack 的 `players` 由它消费。**①** 修法是「把**已有**信号呈现出来」而非新建状态机：`net/socket.ts` 的 `connect_error` 发出链路事实信号（`onConnectUnavailable/onConnectAvailable`，**每断线周期只回调一次**，复用 `hasConnected` 周期语义、**无新定时器**），`net/session.ts` 经**既有唯一**的 notice 通道写出 error「连接不可用，请检查网络后重试」/ info「连接已恢复」。<br>⚠️ **执行期裁决 R459**：① 计划骨架里的 `this.options.onNotice` 在 `socket.ts` **不存在**（实测 `grep -n onNotice` **0 命中**）⇒ agent 取「socket 发信号 → 会话层写 notice」（与 R166 `server_rejected` 同形），**未**在 net 层另加 notice 通路（追认）；② 计划里的 info 级「连接已恢复」是**计划没写**但必要的一半（用于撤下红条）—— **接受**；③ `connect_error` **不得**复用 `emitReconnect`（那会把「连不上」混进重连信号通道，触发 `navigate('table')`，且会被 `RECONNECT_DEBOUNCE_MS` 的 pending 补发重写）；④ **R455 的「不被后续 notice 覆盖」落地口径**：同周期只写一次 + 恢复即撤下 + 后到的**确定答复**仍可覆盖（既有「后写覆盖」口径，R16/N1 的 13010 用例证明它不被 `snapshot_unavailable` 盖掉）。**不做**「链路不可用期间一律不许覆盖」的粘性版本：那要把 `useGameSession.ts` 的 4 处直写 `notice.value` 收口成单一写入函数，而链路不可用时**不会有** inbound/ack 信号 ⇒ 该守卫**当前不可达**，会变成测不到的死代码。**判据**：`apps/client/test/lobby-ux.test.ts` **16 条**（3 REST + 5 大厅 UX 含源码级单点断言 + 8 连接状态含正对照），客户端单测 **169 → 185 passed**（+2 skipped 不变）、`vue-tsc` 干净、**真浏览器探针 gate 仍 16/16**。 | **新登记**（真浏览器验证）；②：切片 P9（R419） |
| N31 | **已关闭** | 【**P15 关闭剩余两半（`4288442`，R523）**】① **终局清理**：新增 `RoomsReaperTask`（周期任务，`OnModuleInit` 起循环 / 关停即清，周期 env 可覆盖）回收 `finished`/`cancelled` 房间；② **`isWaitingExpired()` 由此得到首个（也是唯一）消费者** —— `waiting` 且越过 `timeoutAt`（§3.1）即回收。删除动作是 `RoomsService.deleteRoom()`：删 `room:{code}` **及两个派生键** `:seats` / `:cardcount`（只删主键会留下**看不见也回收不到**的孤儿 —— `findAll()` 刻意排除带 `:` 的键）。判据 7 条**全为绝对性质**（「三个键都为 0」，不用相对量）。⚠️ **执行期发现 R530**：`findAll()` **刻意排除 `cancelled`**（终态房间不进对外列表）⇒ 回收**不能建在它上面**（`cancelled` 会**隐形**堆积一小时）；故抽出唯一底层 `scanAllRooms()`，`findAll()` 在其上做 API 侧过滤、新增 `listForReap()` 给维护类代码。⚠️ 顺带修正假 Redis 的 `scan`（原为恒返回 `[]` 的桩 ⇒ 任何真去扫键的代码在单测里看不到房间）。】· 原记录：【新登记（真浏览器验证）· P9 定位取证（R421）· **P11 关闭主症状（`785019f`，R452）**】**本行只剩两半**：① **终局无房间清理**（全仓无删除点，`EXPIRE 3600` 是唯一回收）⇒ 打完的房间仍以 `finished · 3/3` 留在列表里 1 小时；② `rooms.timeout.ts` 的 `isWaitingExpired()` 仍**零消费者**。**已关闭的主症状**（原判定「仍开放」的理由）：`room.status` 恒 `waiting` ⇒ **状态机两个缺失的写入点已补齐**（`match.service.ts` 的 `startGame` 之后写 `playing`；`ws.gateway.ts` 的 `game.onEvent` 的 `game.ended` 分支写 `finished`），且两条判据都走**真实 `RoomsService` + 状态化 Redis 替身读回落盘值**（不是「替身方法被调过」），另加**顺序判据**（`invocationCallOrder`：`game.start` 发送必须早于写 `playing`）与**正对照**（事件前必须是 `waiting`）；修前 RED 原文 `expected 'waiting' to be 'playing'` / `expected 'waiting' to be 'finished'`；room-service **202 → 204**。<br>⚠️ **执行期裁决 R457：R451（我写的）的事实断言被 agent 用 `grep` 证伪 ⇒ 更正并登记 N35**。R451 原话「修好状态机后 `message.router.ts` 的 `if (room.status === 'playing')` 自动生效，`room.state_update` 会多一个字段」——**错**：实测 `grep -rn "cardcount" packages/*/src` **只有读点**（`message.router.ts:427`）+ 两条注释，`hset` 全集里**没有任何 writer** 写 `room:{code}:cardcount` ⇒ 该分支从「不可达」变成「可达但恒空」，`cardCount` **仍然不会出现** ⇒ **本片对 conformance 零影响**（也已核对：无断言把匹配后的房间状态钉成 `waiting`——`slice-06:85` 只校验枚举、`slice-07.2-hardening:1078` 是 `info()` 叙述）。**R451 的 grep 复核仍然做了且结论是「0 处需要改」**：`slice-07-match-join.ts:77` 本就同时接受 `id,seat` 与 `cardCount,id,seat`；`message.router.test.ts:319-320` 是该分支的**正向**用例；其余命中全是 `PlayerView.cardCounts`（无关）。<br>**归属**：剩余两半归后端（room-service），**本片未修**。 | 空间 P9 定位；**P11 关闭主症状**（`785019f`，R452/R457） |**`GET /api/rooms` 的 `status` 与真实对局状态不一致 + 房间堆积**。<br>**P9 的逐条实测（只读取证，真实栈）**：① 直连 Redis 对照 —— `game:session:*` 里有 **35** 个会话，其中 `state=playing` 的 5 个（`DWJU4A`/`L7M4IA`/`UPHRDZ`/`HGC1JS`/`IR9L1E`）与 `state=ended`（`finishedAt` 已置）的 30 个，**它们的 `room:{code}` 的 `status` 字段全部是 `waiting`**（实测原文：`DWJU4A session=playing v20 room.status=waiting`、`06GXT2 session=ended v56 finishedAt-set room.status=waiting`）。② 经网关 `GET /api/rooms`（带真 token）实测：**23 个房间，`status` 分布 `{waiting: 23}`，`playerCount` 分布 `{3: 23}`**；上面那 5 个 `playing` 的房间在列表里**同样显示 `waiting · 3/3`**（这正是 N31 登记时的观察，已复现）。<br>**根因（已定位，代码级）**：`RoomStatus` 有四个值，但全仓 `updateStatus()` 的调用点**只有一处** —— `match.service.ts:296` 的 `updateStatus(room.code, 'cancelled')`；**`'playing'` 与 `'finished'` 从未被写入**（`grep -rn "updateStatus(" packages/*/src apps/*/src tools/` 只回 3 行：定义 + 那一处调用 + 一条注释）。⇒ 房间状态机**只有一个出口**，`waiting` 是事实上的终态。<br>⚠️ **登记时的两处描述经实测要订正**：<br>　**(a) `playerCount` 那半不成立** —— `playerCount = readSeats().length`，而匹配成功后 3 个座位**真的**都占着（机器人也占座）⇒ `3/3` 是**真值**，不是投影错误；错的是 `status`。<br>　**(b) 房间堆积的机制**：没有任何「终局清理」—— 全仓**没有**房间删除点（`rooms.service.ts:186`/`rooms.seats.ts:58`/`rooms.bots.ts:27` 只有 `EXPIRE 3600`），`findAll()` 只排除 `cancelled`。⇒ 一局打完后房间以 `waiting · 3/3` 继续出现在列表里，直到 1 小时后 TTL 到期。<br>**同源的第二个后果（更硬，且是新发现）**：`message.router.ts:426` 的 `if (room.status === 'playing')` 是 `RoomPlayer.cardCount` 的**唯一**填充点 —— 而该条件**恒为 false** ⇒ §6.4 规则 3 允许的 `cardCount` **从不出现**在 `room.state_update` 载荷里（**死分支**）。<br>**第三个发现**：`rooms.timeout.ts` 的 `isWaitingExpired()` 在全仓**零消费者**（`grep -rn "isWaitingExpired" packages` 只命中定义与它自己的注释）⇒ 「等待窗口超时」这条语义**没有任何执行者**（与「房间不回收」是同一件事的两面）。<br>**归属**：后端（room-service）。**本片只取证、不改代码**（R421：本片的范围是浏览器门禁 + 前端会话复位）。 | **新登记**（真浏览器验证）；**定位取证：切片 P9（R421）** |
| N32 | **已关闭** | 【新登记（真浏览器验证发现）+ 切片 P9 关闭】**同一页面会话里第二局永久进不去**。**根因（逐字核实 + 真浏览器逐帧取证）**：`version` 是**每局**的版本号（`design.md` §0.3 术语表），而 pinia store **跨局存活**；进新房间时**不复位** `currentVersion` ⇒ 上一局的终值把新局的 `v1` 快照按 M08（§6.2 快照类 `version < currentVersion`）判成**回退**丢弃。<br>**修前 RED 原文（本片新探针，两条路径各跑一次，机制完全一致）**：<br>```\nS→C room.matched {roomCode:"HGC1JS"}          （真打完一局后的第二局）\nS→C game.deal    {version:1, hand:[17 张]}\nC→S game.reconnect {lastVersion:56}\nnotice「reconnect_ack 快照 version 1 回退于已应用的 56；按 M08 主动重连，不做本地修复」\n⇒ game.reconnect 连发 7 条 → S→C {code:13010,"Reconnect record has expired"} → 被踢回大厅，第二局永远进不去\n```\n（受控复现路径的原文同形，只有版本号是注入的 50：`game.reconnect` 连发 **9** 条、回退事件 1 次。）<br>**修法（R417/R418）**：复位点写在 `stores/game.ts` 的 **`setRoom()` 单点** —— 进房有两条路径（`room.matched` 自动进房 / 大厅输入房号手动加入），两条都写这个 setter，写在入口必然漏掉一条。守卫：**只有 `roomCode` 真的变了才复位**（重复 `room.matched` 不得清掉进行中的对局）。<br>⚠️ **「新局开始时清 store」不违反 M08（R417，逐字依据）**：M08 的比较集是**同一局内**的 version 序列（§0.3「**每局**状态版本号」+ §6.5「首个动作的 `baseVersion` 初值从 `game.deal` 取得」+ §12.3 M02/M08 的措辞都是「**已应用的** version」）；上一局的 50 与新局的 1 **不在同一个比较集里**，跨局比较不是「回退」而是**换了命名空间**。在换局边界复位**恢复的正是 M08 的前提**。<br>**判据（三层）**：① 单测 `game-store-session-reset.test.ts`（换房后 `currentVersion === -1`、新局 v1 快照 `applied` 且 `reconnect` 零调用；**正对照**：同房重复 `setRoom` 不复位 + 同局内更低 version 仍是 `rollback`；**源码级**：两条进房路径共用 `setRoom`），修前 RED 原文 `expected 50 to be -1`；② 真浏览器 `--scenario gate`（受控复现）；③ 真浏览器 `--scenario full`（**真打完一局**再开第二局）。修后 16/16 与 20/20 全绿，`rollbackEvents` 与 `game.reconnect` 帧数均为 **0**。<br>**N30② 同片关闭**（同族：生命周期边界没复位 store，见 N30 行）。 | **新登记**（真浏览器验证）；**切片 P9（`30bc636`，R418）** |
| N33 | **已关闭** | 【新登记（切片 P9 收口的追问核查，**实测**）】**前端不是 uni-app 工程，而 `design.md` §1.4 的「现状」逐字说它是**。计划 `2026-09-13-parallel-dev.md` 的 **Task 3** 要求「新建 **uni-app** 工程」（`:537-540` 与 `:86` 的目录树），`design.md` §1.4「目标态：uni-app」，而 §1.4「现状」写的是「`apps/client`（**uni-app 工程**）是唯一前端」。<br>**实测（逐条命令）**：① `apps/client/package.json` 的依赖只有 `vue` / `pinia` / `socket.io-client` / `@fight-the-landlord/protocol`，**没有任何 `@dcloudio/*`**（uni-app 的实际发行包名）；② 全仓 `pages.json` / `manifest.json`（uni-app 的两个必备文件）**不存在**；③ 全仓 `uni.` API 调用 **0 处**（`grep -rn "uni-app\|dcloudio\|uni\.\|pages\.json" packages apps tools scripts` 的命中**全部是注释**）；④ `vite.config.ts` 用的是 `@vitejs/plugin-vue`，不是 `@dcloudio/vite-plugin-uni`。<br>**实际形态**：**Vite 6 + Vue 3.5 SPA**（Pinia 状态、socket.io-client 传输、`vue-tsc` 类型检查、Vitest + @vue/test-utils + jsdom 测试），入 `index.html` → `src/main.ts`（`createApp` + pinia + `hydrate()` + `startGameSession`）→ `App.vue` 按 `auth.page` 切换 `src/pages/{login,lobby,table}.vue`；**跨端形状**是刻意保留的：`src/router.ts` 是 `pages.json` 的等价物（`navigate()` 将来换 `uni.reLaunch`）、`src/net/storage.ts` 注释写明换 `uni.getStorageSync`。<br>**偏离的唯一落盘出处是一句代码注释**：`apps/client/vite.config.ts:8-11` 逐字「⚠️ 与计划的偏离：Task 3 要求的 uni-app 工程未落地（**脚手架依赖离线不可用**，见交付汇报「阻塞/未完成」）」。⚠️ **核查发现两件事**：<br>　**(a)「见交付汇报」指向的文本在仓库里不存在** —— `grep -rn "uni-app 工程未落地\|脚手架依赖离线" docs/` **零命中** ⇒ 只看规格的人**必然**以为它已经是 uni-app；只看代码注释的人才知道不是。这与 P8 教训 5（「刻意不做必须有落盘出处」）同族，但更严重：这里不是「以为欠账」而是「以为已完成」。<br>　**(b) 原阻塞（离线）经实测已不成立**：`curl -sI https://registry.npmjs.org/@dcloudio%2Fvite-plugin-uni` ⇒ **200**（4.87s）；`npm --cache ./.npm-probe view @dcloudio/vite-plugin-uni version` ⇒ 返回版本号（查询后已删临时 cache，**未安装任何依赖、未动 `pnpm-lock.yaml`**）。⇒ 现在这是一个**范围决策**（是否要 uni-app 的多端打包能力），**不再是环境限制**。<br>**处置**：`design.md` §1.4 的「现状」**已按事实改写**（切片 P9 收口，本行同批）—— 这是**状态断言**的订正，不是改需求；「目标态：uni-app」**原样保留**（A.1 第 11 项的选型裁决不变）。**迁移本身未做** ⇒ 本行判定「仍开放」，⚠️ **它到底是「代码缺口」还是「文档过期」取决于一次裁决**：若裁决 uni-app 仍是目标态 ⇒ 是欠账（需排期）；若裁决放弃多端打包 ⇒ 改成「文档过期」（把 §1.4 的目标态一并改写）。 | **新登记**（切片 P9 收口核查）；**已裁决**：<br>**⚠️ 裁决（R428，2026-09-17，用户裁决）：要做多端打包 ⇒ uni-app 仍是目标态 ⇒ 本行确认为**真欠账**（需排期），**不**转「文档过期**」。**迁移的范围与顺序见计划 `2026-09-17-slice-p10-uniapp-migration.md`（裁决区间 **R428–R450**）。开工前实测到的两条**硬约束**（都写进计划文件的「绑定数值」）：<br>　**(c) uni-app 的 Vue 3 线发布在 `vue3` / `alpha` dist-tag 上，`latest` 是 Vue 2 线** —— 实测 `npm view @dcloudio/uni-app version` ⇒ `2.0.2-5020420260813001`（**Vue2**），`dist-tags.vue3` ⇒ `3.0.0-alpha-5020620260914001`。⇒ `pnpm add @dcloudio/uni-app` 会**装错线**（本项目是 Vue 3.5），必须**按显式版本**装那一串 `@dcloudio/*@3.0.0-alpha-…`。⚠️ 且该线仍标 `alpha`。<br>　**(d) `@dcloudio/vite-plugin-uni` 的 peerDependencies 是**精确** `vite: "5.2.8"`**（实测 `npm view … peerDependencies`），而 `apps/client` 现在是 **Vite 6.0.3** ⇒ 迁移**必然**伴随一次 **Vite 降级（6 → 5.2.8）**，而 P9 刚建立的**真浏览器探针**与 dev server/代理都长在这份 Vite 配置上；插件还自带 `@vitejs/plugin-vue 5.2.4` 与 `@vue/compiler-sfc 3.4.21`（运行时是 vue 3.5.13）。<br>⇒ 迁移的**爆炸半径已量**（7 个 `.vue`、约 **92** 个 HTML 标签需改写为 uni-app 组件；6 个 `@vue/test-utils` 的 `mount()` 测试；探针的 **12** 个 DOM 选择器里有 5 个依赖标签名）。**是否接受 Vite 降级 / 目标端清单**是计划文件里两个待你确认的前置。 | **新登记**（切片 P9 收口核查）；**裁决：要做（R428）**；**已关闭（切片 P10，2026-09-17）**：`apps/client` **已是 uni-app 工程**（Vue 3 线 `@dcloudio/*@3.0.0-alpha-5020620260914001`、Vite 钉 5.2.8、`pages.json`/`manifest.json` 就位、`uni.*` 端能力落地、`wot-design-uni` easycom 零 import）。**门禁**：`turbo run build --force` 10/10 · `test lint --force` 29/29、0 cached · 单测 client **251 passed + 2 skipped** · **三端构建 DONE**（`dist/build/{h5,mp-weixin,app}`）· 真浏览器探针 dev `gate` **16/16**（3 次冷启动）+ `full` **20/20** · **发行产物** `minimal` **8/8** + `gate` **16/16** · conformance 13/13。⚠️ **未验证的两端另立 N39**（R440：不得写成「已支持」）。计划 `2026-09-17-slice-p10-uniapp-migration.md`（R428–R450 + 执行期 R448–R450/R441 补/R449 补）。 |
| N34 | **已关闭** | 【**P15（`4cb3b00`，R524）**】修法：`handleJoin` 的**成功路径**上 `match.cancelQueue(userId)` + `del(match:pending:{userId})` —— R418 同族（复位点写在**唯一共同写入处**），前端**不需要**先 `room.unmatch`（否则两条入口必漏一条）。⚠️ 顺序不可反：座位号在上面已从 `match:pending.seat` 读出，**先清票再读**会丢座位。**判据 2 条**：成功 ⇒ `cancelQueue` 被调用（实参）+ **真实 Redis** 上票据被删（不经替身）；**负对照** ⇒ `room.join` **失败**时**不得**清票（否则把「输错房号、其实还在排队」的人踢出队列）。**修前 RED 原文**：`expected "spy" to be called with arguments: [ 'alice' ] / Number of calls: 0`。】· 原记录：【新登记（切片 P11 前端 agent 发现，**本片未修**）】**`room.join` 不会退出匹配队列**：`message.router.ts` 的 `room.join` 既不取消队列也不清 `match:pending`（只有 `room.leave` 清，见该文件 `:235` 的注释与 `:244` 的 `del`）。⇒ 用户在「正在匹配…」时点「创建房间」（或既有的「加入」），服务端仍持有他的队列/票据，之后可能给他推 `room.matched {另一个房间}` —— 而他正坐在练习房里。既有「加入」按钮**同形**（非 P11 引入），但新增的建房入口让这条路径成为**一等公民**。**归属与修法待裁**：选项 ① 前端在建房/加入前先 `room.unmatch`；② 服务端 `room.join` 兜底清票（**更稳**：与 R418 的「复位点写在唯一共同写入处」同族，两条入口都不会漏）。 | **新登记**（切片 P11） |
| N35 | **已关闭** | 【**P15（`7d59138`，R521）**】用户裁决＝**补写入点**。⚠️ **执行期发现更干净的形态**：room-service 的 `ws.gateway.onGameEvent()` **本来就收到** `event.seatViews: PlayerView[]`（含权威 `cardCounts`）⇒ **由 room-service 自己写**，**不需要**新增「game-service 写别人的键」这条跨服务路径（键的属主不变、无新架构边）。键名提成**单一真源** `rooms.seats.ts` 的 `cardCountKey()`（读写共用 —— 旧实现两侧各自内联拼串，所以「有读无写」谁也发现不了）。`game.ended` ⇒ 删键（§6.4 规则 3 只在对局中下发）。**判据 2 条**：field 必须是**真实 `userId`**（读侧用的就是它；写成出站掩码会让读侧永远查不到）+ Hash **显式 TTL**；`game.ended` ⇒ 键被删。**修前 RED 原文**：`expected null to be '2'` / `expected 1 to be +0`。⚠️ **R529（偏离计划的 Step 5）**：**不做**前端渲染 —— `table.vue:157` **已经**显示对手张数（走 `store.cardCounts ← PlayerView.cardCounts`），而 `store.roomPlayers` **零模板消费者**、`seatedOthers` **零消费** ⇒ 再渲染一遍就是**同一事实的第二真源**（另见 **N38**）。】· 原记录：【新登记（切片 P11，`785019f` 的连带核查；裁决 **R457**）】**`room:{code}:cardcount` 没有任何写入点** ⇒ `RoomPlayer.cardCount`（§6.4 规则 3 允许的字段）**恒不出现**。**实测**：`grep -rn "cardcount" packages/*/src --include=*.ts` 只有 `message.router.ts:427` 的 `hget`（**读点**）+ `rooms.service.ts:67,77` 两条注释；`grep -rn "hset|hmset|hincrby" packages/*/src | grep -i cardcount` **零命中**。⇒ 修好房间状态机后该分支只是从「**不可达**」变成「**可达但恒空**」。⚠️ 这条同时**更正了 R451 的一段事实断言**（我原以为修好状态机会让字段出现）—— 证据先于结论的又一次实例。**待裁**：谁维护这个计数？（`game-service` 持有会话与手牌 ⇒ 最可能是它按座位投影后回写，但那要跨服务写 room-service 的键，需一次架构裁决）或**删掉这个字段**（§3.2 的先例：N27 的 `deck` 就是「规格要求删、实现未删」）。 | **新登记**（切片 P11，R457） |
| N36 | **已关闭** | 【**P15（`e2e4061`，R522）—— 判定「已关闭」的含义是「已裁决 + 已落盘 + 现状被钉住」，不是「修好了一个缺陷」**（沿用 **N26** 的先例）】用户裁决：**不改语义** ⇒ ① **文档**：`design.md` §4.3 表下新增一段，把 `game.start` 那一行的失败降级裁为「**本仓不实现**」+ 理由（落地它必须让 `startGame()` **返回成败**＝改内部语义）；② **用例诚实化**：标题声称「§4.3：失败 ⇒ 房间 `cancelled` + 通知玩家」那条**改名**为它真正断言的东西（不抛 + 恰好重试 1 次），并**新增**一条把现状钉成判据 —— `playing` **照样**被写入 **且** 从未 `cancelled`（断言**两半**；只写后者是**空测**）。】· 原记录：【新登记（切片 P11 后端 agent 发现，**本片未修**）】**`startGame` 吞掉 RPC 失败 ⇒ §4.3 对 `game.start` 的降级在实现里不存在**：`match.service.ts` 的 `startGame` 的 `catch` **只 `logger.error` 不重抛**（R210 有单测钉住「两次都失败也不抛」）⇒ ① `game.start` 两次都失败时，`playing` **照样**被写入（房间进 playing 但服务端没有会话）；② 既有用例标题声称「§4.3：失败 ⇒ 房间 `cancelled` + 通知玩家」（`match.service.test.ts:694`）**却只断言重试次数** ⇒ `cancelled` 与通知**从未被断言过**。⚠️ 这也**更正了 R452 里我写的理由**（「不得放到 `startGame` 之前，否则失败时停在 playing」——放前放后**都一样**，因为失败被吞了）。**归属**：后端（room-service）。**收掉它要让 `startGame` 返回成败**（改语义，需裁决）。 | **新登记**（切片 P11） |
| N37 | **已关闭** | 【**P15（`f229222`，R525）**】修法：在 `applyAction` 的 `catch` 里按 `onTurnTimeout` 的 catch **同形**重挂 —— 用**当前会话**、**不落盘、不改 `version`**（拒绝 ≠ 一次状态转移）。日志级别用 **`warn`**（R528 修正 R525 的措辞：动作被拒是**正常客户端行为**，不是服务端异常）。**判据（结构化）**：`game.timer.test.ts` 新增一条 —— ① `timers.get()` 必须 `toBeDefined()` **且**是**新句柄**；② 拒绝**不编造转移**（`version`/`currentPlayer`/`state` 不动）；③ 再过 30s **这一局真的被推进**（证明换上的是**活**计时器）。**修前 RED 原文**：`AssertionError: expected undefined to be defined`。⚠️ 两条**防假绿**值得记住：只写 `not.toBe(fired)` 是**恒真**的（`clearTimer` 会把表项**删掉** ⇒ `undefined !== fired` 照样成立）；只写 ① 也**不够**（换个空句柄同样满足）⇒ 必须有 ③。】· 原记录：【新登记（切片 P13 的只读审计发现，**本片未修** —— P13 是零代码的文档复审）】**动作被规则拒绝时，`applyAction()` 已先 `clearTimer()` 再抛错，且没有任何路径重挂 ⇒ 该回合从此失去 30s 时限**（违反 `docs/games/doudizhu.md` §9 前言「各阶段回合时限均为 30 000 ms，由服务端计时」）。**实测**：`game.service.ts:333` 的 `this.clearTimer(roomCode);` 在动作执行**之前**；`:335-340` 的 `try { updated = action(session, userId); } catch (err) { throw new GameError(code, …); }` **不重挂**；`startTurnTimer` 的**全部**调用点是 `:185`（开局）· `:368`（成功路径经 `finishTransition`）· `:620` · `:636`（超时路径）—— **无一覆盖这条错误路径**。**可达性**：任何非当前回合的动作、非法牌型、首出过牌都会走到该 catch（**一次误点即让当前回合玩家的计时器消失**）⇒ 该玩家若掉线/不操作，对局**永久停摆**（与 C22① 同族，只是换了触发路径）。**判据现状**：`game.timer.test.ts:159` 只覆盖「超时动作抛错后重挂」；`game.service.test.ts:103` 的 CAS 拒绝在 `clearTimer` **之前**判定 ⇒ 不触及本条。**规格依据与裁决（协调者）**：§9 前言被违反；§9.2-2 字面只要求「每次**状态转移**后重挂」而拒绝不产生状态转移 ⇒ 字面上不违反该条，但「清了旧句柄却不补新的」使该回合**零计时器**，与 §9.2-3「至多一个活动计时器」及 §9 前言隐含的「**恰好**一个」冲突 ⇒ **裁为真缺口**（非设计注记）。⚠️ **代码自己的注释已把这个后果写成必须避免**：`game.service.ts:453-455` 逐字「否则这个房间从此再也没有活动计时器，之后所有回合都不再超时，对局**永久停摆**（`applyAction` 一开头就 clearTimer，而 `finishTransition` 只在成功路径重挂）」—— 即实现者论证过该失败模式，只是**人类动作被拒**这条路径漏接。**归属**：后端（game-service）。**修法方向**：在 `:337-340` 的 catch 里按 `:636` 同形重挂（用**当前会话**、不落盘、不改 `version`）。 | **新登记**（切片 P13 只读审计；协调者独立复核 + 裁决 R500） |
| N38 | **已关闭** | 【新登记（切片 P15 的实现期发现，**本片不修**）】**前端有一簇「零消费者」的死状态**：`apps/client/src/stores/game.ts` 的 `roomPlayers`（由 `applyRoomState()` 写入）**没有任何模板消费者**；而**专为**对手座位列表设计的 `seatedOthers` 选择器（同文件 `:128`）**同样零消费**。**实测**：`grep -rn "roomPlayers" apps/client/src --include=*.vue` = **0 命中**；`grep -rn "seatedOthers" apps/client/src apps/client/test` 只命中**它自己的定义**。⚠️ 它不只是「没用」：`PlayerView.cardCounts` 才是「他人张数」的**在用**来源（`table.vue:157` 的 `store.cardCounts[seat]`）⇒ 若再让它承担第二条展示路径，就是**同一事实的第二个真源**（这正是 N35 收口时**不做**前端渲染的理由，R529）。**归属**：前端。**修法方向**（择一，需一次小裁决）：① 与 N23（`canBeatWithHand` 死代码）同手法删掉 `roomPlayers`/`seatedOthers`/`RoomPlayerView.cardCount`；② 或让它承担一个**唯一**职责（如大厅房间列表显示对局中张数 —— 但那要求 `RoomInfo` 带张数 ⇒ 动 `packages/protocol`）。**已关闭（切片 P23，2026-09-17；R591 = 删除）**：四个符号（`RoomPlayerView` / `roomPlayers` / `seatedOthers` / `reset()` 里的清空）全删；`applyRoomState()` **保留**（删掉那行后仍有两条实职责：R61 的 status 条件写入 ＋ 用 `payload.players` 校正 `mySeat`），三个调用点一行未动；载荷类型**去重**到 protocol 的 `RoomPlayer`。**终态自证**：`grep -rn "roomPlayers\|seatedOthers\|RoomPlayerView" apps/client/src apps/client/test` = **0 命中**。**测试**：删掉的 5 条全是寄生在有真实判据的用例里的**纯死状态 `expect` 行**，**一个用例都没删**（`it()` 数量前后全等 10/13/16/1）。**门禁**：client **281 passed + 2 skipped**（未减少）· 三端 build DONE · dev 探针 16/16 · **发行产物级** 16/16 · `turbo run test lint --force` **29/29、0 cached** · `pnpm run ci` 六阶段全绿。**不加「防复活」名字闸**（R592：名字闸会禁止将来合法使用，且背后无不变量）——计划 `2026-09-17-slice-p23-n38-dead-state.md`（裁决 R591/R592）。 | **新登记**（切片 P15，R529）；**已关闭（切片 P23）** |
| N39 | **部分关闭** | 【新登记（切片 P10 收口，**未验证的端**）】**微信小程序 / App 的运行期未验证** —— 这是 R440 要求的**如实登记**，不是缺陷：**已实测的部分**：`uni build -p mp-weixin` 与 `-p app` 产物存在且结构判据通过（`app.json#pages` = 三个页面、`usingComponents` **15/15 解析成功**、`wd-*` 组件 `.js/.wxml/.json` 四件套 0 缺失）；小程序传输适配层 `src/net/mp-transport.ts` 在**假 `wx`** 上有 **31 条结构单测**（建连 URL/协议头/engine.io 包格式/收到 `2` 回 `3`/收 `4` 透传/`close()` 调 `SocketTask.close`/H5 负对照/平台逐分支）。**未验证的部分（缺什么工具）**：本机**没有微信开发者工具**（官方无 Linux 版）⇒ 小程序**编译/真机最小路径/socket.io 是否连得上**全未验；App 侧本机 `java`/`gradle`/`adb` **全缺**、`ANDROID_HOME`/`JAVA_HOME` 未设，**iOS 需 macOS + Xcode** ⇒ **运行调试与云打包**（更不用说真实 APK/IPA 需要 DCloud 凭据）未验。**两处已知差异**（实现者报告 §⑦）：pong 去重、同步 `drain`；且 mp 产物 `common/vendor.js` 里仍留有 socket.io 的浏览器传输代码（mp 实例化时不会走到，但摇不掉）。**待回填（用户机器：Windows/macOS + 微信开发者工具 / macOS 可覆盖 iOS）**：① 打开 CLI 工程的 `dist/dev/mp-weixin`（或 `dist/build/mp-weixin`）能否编译通过；② 最小路径（注册 → 随机匹配 → 到牌桌 17 张牌）是否走通；③ 控制台/网络面板的报错原文；④ **socket.io 在小程序端是否连得上**（硬约束 (e) 的唯一答案）。⇒ 回填后把本行改成「已关闭」并附原文；**在此之前**任何文档/汇报都不得写成「已支持小程序 / 已支持 App」。**✅ 小程序端已关闭（2026-09-17，用户实测）**：用户在 **Windows + 微信开发者工具 3.17.2** 上跑通完整流程——**注册 → 大厅 → 随机匹配 → 牌桌 17 张牌 → 完成对局，无阻塞**（连续三局）。**协同旁证（协调者在网关/rooms 本机日志里取到，非用户口述）**：`09:51:55Z [ProxyGateway] Client connected: LcX8h0fXE9iloGI0AAGf (user: 9912c3d1-…)`（长连接，未在窗口内断开）；`09:54:17Z / 09:54:55Z / 09:55:26Z [WsGateway] Released 2/2 bot(s) for QZTYNX / 8VRZJU / RT6XSR`（机器人释放只发生在**对局收束**时 ⇒ 至少三局真的打完）；`09:55:04Z [RoomsReaperTask] Reaped 2 room(s)`（P15 的回收任务同样在真栈里工作）。⇒ **硬约束 (e) 有答案了**：`socket.io` 经我们的 `mp-transport` 适配层在小程序端**确实连得上**，且 REST（P17 的 `uni.request`）与传输（P20/P21 修掉的契约与时序）都在真机上被端到端走通。**过程中修掉四处阻断级缺陷**：P19（`typeof import.meta` ⇒ 产物 `require("url")` 求值期崩）· P20（传输缺 engine.io 契约面 `query`）· P21（同步 `drain` 栈溢出 + pong 归属）· P17（REST 用裸 `fetch`）。⚠️ **App 端仍未验证**（HBuilderX 运行调试 + 云打包未做；真实 APK/IPA 需 DCloud 凭据，iOS 需 macOS）⇒ 本行保持「部分关闭」，App 半边的清单仍在 `2026-09-17-n39-miniprogram-app-backfill.md` 的 B1–B4。| **新登记**（切片 P10 收口，R440/R447）；**小程序端已关闭（P22 收口，用户实测+本机日志旁证）** |
| N40 | **已关闭** | 【新登记 + 同片关闭（切片 P16，R481 的收口）】**每个包的 `test/**` 都曾不受任何类型闸管辖**：9 个包的 `tsconfig.json` **全部**只 `include: ["src/**/*"]`，全仓 **没有任何** `tsconfig.test.json`，而 vitest 走 esbuild **不做类型检查** ⇒ **夹具的形状漂移长期不可见**（P12 实测：`view.builder.test.ts` 的 `makeSession()` 缺 `baseScore`/`turnDeadlineAt`、多一个已删的 `deck`、`createdAt` 还是 `Date`；当时只补了夹具、**未立条**，见 R481）。**本片开闸后一次性暴露 69 处**。**处置**：7 个包（api-gateway/game-service/room-service/robot-service/user-service/shared/tools/mock-server）各加 `tsconfig.test.json`（`module: ESNext` + `moduleResolution: Bundler` —— **vitest 的真实解析语义**，R541），各包 `lint` 改为 `tsc --noEmit && tsc --noEmit -p tsconfig.test.json`（R542，**不动 §13.4 的六阶段脚本**）；69 处全部修掉（**改夹具 12 / 替身 cast 4 / 其它 42 / 补依赖 11**），`src/**` **一行未动**（R546），无 `as any`/`@ts-ignore`、无删用例（577 → 577 逐包一致）。**判别力自证**（R544）：夹具字段类型写错 ⇒ `test/view.builder.test.ts(34,5): error TS2322`；src 种错 ⇒ `src/main.ts(42,7): error TS2322`；**修完之后又复证一次**（防止顺手把尺子改松）。**门禁**：`turbo run lint --force --continue` **12/12** · `turbo run test lint --force` **29/29、0 cached** · `pnpm run ci` 六阶段全绿（阶段 6 一条未放宽）。计划 `2026-09-17-slice-p16-test-type-gate.md`（裁决 R541–R550）。 | **新登记 + 同片关闭**（切片 P16） |
| N41 | **已关闭** | 【新登记（切片 P16 的实现期发现 + 协调者复现）】**DI 装配类的回归在单测里结构上抓不到**：`Reflect.getMetadata('design:paramtypes', X)` 在本仓测试环境**恒为 `undefined`** —— Vitest/esbuild **不发出** `emitDecoratorMetadata`（协调者亲自复现：临时探针实测 `[P16 探针] design:paramtypes = undefined`）。而全仓有 **7 个测试文件**用 `Reflect.defineMetadata('design:paramtypes', [...])` **手工补回**（`api-gateway/test/gateway.controller.test.ts` · `health.test.ts` · `ws-allow-request.test.ts` · `game-service/test/game.controller.test.ts` 等）。⚠️ **风险形态**：垫片把「期望的依赖清单」写死在测试里 ⇒ 产品侧一旦漏了 `@Inject`/装饰器、或构造参数顺序变了，**测试仍然绿**（它测的是自己刚写进去的那份 metadata，不是产品代码真实发出的那份）。**修法方向（择一，需一次裁决）**：① 给测试链路接上 `emitDecoratorMetadata`（vitest 的 swc/ts 转换或 `unplugin-swc`），让测试看到**产品真实发出**的 metadata；② 或加一条源码级机械闸：每个 `@Injectable`/`@Controller` 的构造参数都必须被某个测试**显式覆盖**，让「垫片清单」与「产品类清单」互相自证（缺一即红）。**已关闭（切片 P18，2026-09-17）**：新建**全仓唯一一份**插件 `scripts/vitest-plugins/emit-decorator-metadata.ts`（`typescript` 的 `transpileModule` + `experimentalDecorators` + `emitDecoratorMetadata`，**零新依赖**：`typescript` 已在每个包）+ 5 个包的 `vitest.config.ts` 挂它并 `setupFiles: ['reflect-metadata']`（顺序要求：`reflect-metadata` 必须先于被装饰的类求值，否则 `__metadata` 助手静默 no-op）；**7 处 `Reflect.defineMetadata` 垫片全部删除**，并删掉了「手工补 metadata」这个绕坑动作。**正对照（R565）**：`game-service/test/di-metadata.positive-control.test.ts` 直接断言产品侧真实元数据（`GameController`/`GameRpcController` → `[GameService]`、`HealthController` → `[HealthService]`、`GameService` → `[Redis]`；同文件无 `defineMetadata`）。**机械闸（R564）**：`api-gateway/test/no-di-metadata-shim.gate.test.ts`（剥注释扫 `packages/*/test` 与 `tools/*/test`，带合成样本 + 活体探针 + 零自我豁免三重判别力自证）。⚠️ **拆垫片确实抓到了东西**：`api-gateway/test/gateway.controller.test.ts` 报 `Nest can't resolve dependencies … ProxyGateway at index [0]` —— 定性为「测试自己的期望写错」（产品构造签名就是 `ProxyGateway`，插件元数据与它逐字一致；错在测试把替身挂在**自造的 `ProxyGatewayToken`** 上）⇒ 挂到真实 token，**17 条判据一字未改**。**这正说明垫片旧写法掩盖了「测试绑的 token 与产品真实依赖不是同一个」**。**修复轮 1（R567）**：11 处过期注释改写 + `room-service/test/ws.module.wiring.test.ts:149-152` 的断言**升级为更强形态**（实测：`design:paramtypes` 长度 6、下标 4/5 是 `GameClient`/`RobotClient` **真实类引用**，原注释声称「只会是 `Object`」**已不成立**；升级 = 原地新增 3 条断言、不删不弱化）。**门禁**：用例数 **577 → 582**（只增不减；耗时每包 +0.2~0.6s 已量化）· `turbo run test lint --force` **29/29、0 cached** · `pnpm run ci` **六阶段全绿** · `src/**` **0 行** · 无新依赖、lockfile/根配置 0 改动。计划 `2026-09-17-slice-p18-test-di-metadata.md`（裁决 R561–R575）。 | **新登记**（切片 P16，R547）；**已关闭（切片 P18）** |
| N42 | **已关闭** | 【新登记 + 同片关闭（切片 P17）】**小程序端 REST 层用裸 `fetch`** —— P10 的 Task 3 只适配了**传输层**（socket.io → `wx.connectSocket`），**REST 层被漏掉**（计划里的硬约束 (e) 只写了 socket）。**产物实证**（不是推测）：`dist/build/mp-weixin/net/rest.js` 里是裸 `fetch(`（计数 **2**），而整个小程序产物**没有** fetch 的 polyfill（`common/vendor.js` 的 polyfill 计数 **0**）⇒ 微信小程序运行时只有 `wx.request`/`uni.request` ⇒ **注册/登录/房间列表第一步就 `fetch is not defined`**。另两处同族问题：`apiBase` 默认 `/api`（小程序**没有「同源」概念**）、`resolveEndpoint('')` 回退到硬编码 `http://localhost:3000`（开发者工具同机能凑合、**真机必挂**）。**处置**：`src/net/rest.ts` 经新的 `src/net/http.ts`（`requestJson`）——**一个适配器、按平台两条传输**（`mp-weixin` ⇒ `uni.request`；其余 ⇒ `fetch`，H5 行为一字不改）；mp 端端点**配错就响亮报错**（`VITE_API_BASE` 相对 / `VITE_WS_ENDPOINT` 空或相对 ⇒ 抛错并点名变量与构建命令）；新增跨平台入口 `scripts/build-mp-weixin.mjs <host:port> [--dev]` + client 的 `dev:h5/dev:mp-weixin/dev:app`。**门禁**：`turbo run test lint --force` **29/29、0 cached** · `pnpm run ci` 六阶段全绿 · client 单测 **273 passed + 2 skipped**（251+2 ⇒ +22）· 三端 build **DONE** · **mp 产物 `net/rest.js` 裸 `fetch(` 2 → 0** · 真浏览器探针 dev `gate` **16/16** + **发行产物级 `gate` 16/16**（H5 的 REST 也经 `http.ts`，必须压）。⚠️ **运行期结论仍归 N39**（本片只保证「结构上能跑 + 配错会响亮报错」）。计划 `2026-09-17-slice-p17-miniprogram-rest-and-endpoint.md`（裁决 R549–R560）。 | **新登记 + 同片关闭**（切片 P17） |
| N43 | **已关闭** | 【新登记 + 同片关闭（切片 P19，**用户 N39 回填抓到**）】**微信小程序端在求值期就崩**：开发者工具（WeChatLib 3.17.2）里**编译通过**，控制台报 `Error: module 'url.js' is not defined, require args is 'url'`（栈：`app.js → useGameSession.js → session.js → socket.js → http.js`）＋ `Page "pages/login/login" has not been registered yet.`。**根因（本地静态定位）**：产物里 `config.js` 与 `net/transport.js` 各含一处 `require("url")` —— 那是**打包器为 `import.meta` 生成的 helper**（`{ url: typeof document === 'undefined' ? require(<Node url>).pathToFileURL(__filename).href : … }`）；触发它的是源码里的 **`typeof import.meta !== 'undefined'` 守卫**（`src/config.ts:23` 与 `src/net/transport.ts:76-78`），该守卫逼打包器把 `import.meta` **实体化**。小程序 service 上下文**没有 `document`** ⇒ 必走 `require("url")` 分支 ⇒ 小程序模块系统里没有 Node 的 `url` ⇒ 抛错；抛错在 **`app.js` 模块求值期** ⇒ 整条模块图中断 ⇒ 页面注册从未执行（**一条根因、两个症状**）。⚠️ **P10 的三端「结构判据」抓不到它**（产物存在/`usingComponents` 15/15/四件套齐全都满足）—— 只有真跑开发者工具才会暴露。**处置（R569–R571）**：两处守卫改成**直接的属性访问**（`import.meta.env.VITE_X` / `import.meta.env?.[key]`，构建期替换成字面量）；**源码级闸** `apps/client/test/import-meta-guard.gate.test.ts`（`src/**` 不得出现 `typeof import.meta` / `import.meta.url`，剥注释 + 合成样本自证）；**产物级断言**装进 `scripts/build-mp-weixin.mjs`（构建成功后扫 `dist/{build,dev}/mp-weixin`，发现 `require("url")`/`pathToFileURL` ⇒ 非零退出）。**门禁**：client **276 passed + 2 skipped**（273+2 ⇒ +3）· 三端 build **DONE** · mp 产物 `require("url")` = **0** · dev 探针 `gate` **16/16** · 发行产物级 `gate` **16/16** · `turbo run test lint --force` **29/29、0 cached** · `pnpm run ci` 六阶段全绿。⚠️ **小程序端运行期结论仍待用户复跑**（重新构建 + 开发者工具重载）——归 **N39**。计划 `2026-09-17-slice-p19-miniprogram-url-crash.md`（裁决 R569–R573）。 | **新登记 + 同片关闭**（切片 P19） |
| N44 | **已关闭** | 【新登记 + 同片关闭（切片 P20，**用户 N39 回填第二轮抓到**）】**小程序端握手最后一步崩**：微信开发者工具（WeChatLib 3.17.2）报 `TypeError: Cannot set properties of undefined (setting 'sid')`，栈为 `engine.io-client 的 Socket.onHandshake` ← `onData` ← `<socketTask.onmessage>`。**含义**：连接**已经建到服务端**、服务端也回了 handshake 包，是**对象契约**缺了一块。**根因（读 engine.io-client@6.6.6 源码逐条对齐）**：基类 `Transport` 构造时公开 `this.opts` / `this.query = opts.query` / `this.socket` / `this.supportsBinary`，而 `Socket.onHandshake` 会**写** `this.transport.query.sid = data.sid`（`socket.js:276`）；我们的 `MpWebSocketTransport` 当初是**独立类**（没继承基类），只实现了收发与事件面 ⇒ **漏了 `query`**（以及基类空实现的 `pause`）⇒ `undefined.sid = …` 抛错。**处置（R574–R576）**：显式公开 `opts`/`query`/`socket`/`supportsBinary` + 补 `pause()`（与基类同形空实现）；`uri()` 改读 `this.query`（与 engine **共享同一对象引用**，重连才会带 `sid`）。⚠️ **没有**改成 `extends Transport`：那需要把 `engine.io-client` 引进 `src/**` 的裸依赖，会动 §12.4 的白名单（R435 不许放宽）⇒ 改为补字段，并用**真消费者判据**兜住。**判据**：新增 `apps/client/test/mp-transport-engine-contract.test.ts` —— 用 **真 engine.io-client `Socket`** + 假 `wx` 跑真实握手（构造即 `_open()` → `fireOpen()` → 灌 `0{"sid":…}` ⇒ 不抛错、`engine.id`/`transport.query.sid`/`readyState` 到位），外加契约面逐条存在与「`query` 共享引用」两条；**负对照已取证**（把 `query` 打回 `undefined` ⇒ 三条全红，含用户那条崩溃）。`engine.io-client@6.6.6` 只作 **devDependency**（测试用，不进 `src/**` 依赖面）。**门禁**：client **279 passed + 2 skipped**（276+2 ⇒ +3）· 三端 build DONE · dev 探针 16/16 · `turbo run test lint --force` **29/29、0 cached** · `pnpm run ci` 六阶段全绿。⚠️ **小程序端运行期仍待用户复跑**（重建 + 重载）——归 N39。计划 `2026-09-17-slice-p20-miniprogram-engine-transport-contract.md`（裁决 R574–R585）。 | **新登记 + 同片关闭**（切片 P20） |
| N45 | **已关闭** | 【新登记 + 同片关闭（切片 P21，**用户 N39 回填第三轮抓到**）】**小程序端一发送就栈溢出**：`RangeError: Maximum call stack size exceeded`，栈为 `Socket._onDrain ← 我们传输的 emit ← write ← send ← Socket.flush ← _onDrain ← …`。**根因**：engine.io 的 `Socket.flush()` **先 `transport.send()`、后 `_prevBufferLen = packets.length`**；传输层**同步** `emit("drain")` ⇒ `_onDrain()` 用**过期的 0** 去 `writeBuffer.splice(0, 0)`（清不掉）⇒ `flush()` ⇒ `send()` ⇒ 递归。浏览器传输的源码注释即答案（`transports/websocket.js`：`// fake drain` / `// defer to next tick to allow Socket to clear writeBuffer`）。**同片第二处（互相掩护的双 bug）**：我们把 pong 当传输层职责（收到 `2` 回 `3`），而 engine.io v4 的 pong 由 **engine 的 `Socket`** 回（`case "ping": _sendPacket("pong")`）⇒ 服务端每个 ping 收到**两个** pong；且旧实现又在 `write()` 里 `continue` 掉 `{type:'pong', data:undefined}` ⇒ **engine 的 pong 根本没上线**（`pingInterval + pingTimeout` 后服务端会踢线）。**处置（R577–R580）**：drain 延到下一个 tick（写期间 `writable=false`，与浏览器传输同形）；传输层只透传、pong 归 engine，并删掉那个过滤；**反转 3 条编码了错误行为的旧用例**（心跳组），新增 2 条真消费者判据（发送不递归 / 每个 ping 恰好一帧 pong）。**两条负对照均已取证**：打回同步 drain ⇒ `RangeError: Maximum call stack size exceeded`（用户原文）；打回传输层回 pong ⇒ `expected [ '3', '3' ] to have a length of 1 but got 2`。**门禁**：client **281 passed + 2 skipped**（279+2 ⇒ +2）· 三端 build DONE · dev 探针 16/16 · 发行产物级 16/16 · `turbo run test lint --force` **29/29、0 cached** · `pnpm run ci` 六阶段全绿。⚠️ **小程序端运行期仍待用户复跑**（重建 + 重载）——归 N39。计划 `2026-09-17-slice-p21-miniprogram-drain-and-pong.md`（裁决 R577–R590）。 | **新登记 + 同片关闭**（切片 P21） |
| N46 | **已关闭** | 【**2026-10-02 债务清理批关闭**（提交 `chore(debt): 注释剥离 8 份副本收敛为唯一真源 packages/test-utils（N46）`）】收敛 = 新建 dev-only 工作区包 **`packages/test-utils`**（`workspace:*` 只进 devDependencies、src 不被任何生产代码引用）；权威实现取 **api-gateway 那份（带 `:` 守卫）** —— 反向收敛（以无守卫为准）= 把 api-gateway 三份闸**放宽**（违反 R435），守卫版对其余五份只**加严**：两处登记在案的假阴性**修掉且判别力上升**（room-service `no-internal-http.gate.test.ts` 与 user-service `migration.test.ts` 的探针各新增那条 URL 同行情形的**正对照**）。**8 份副本 → 0**（api-gateway×3 / protocol / robot-service / room-service×2 / user-service 全部改为 import；真正源本体另有 7 条行为钉）。**闸**：`packages/shared/test/comment-stripping-single-source.gate.test.ts` —— 名字族（A+B₂）+ 结构族（C）两层、扫 `packages/`+`tools/`；`stripDockerComments` 按语义排除（Dockerfile `#` 注释是另一种语法）；手写状态机式剥离器仍是登记在案的残余（靠人评审）。**镜像侧连坐改动（本批发现）**：`--no-frozen-lockfile` 的容器内 install 要解析每个在盘包的 `workspace:*` ⇒ 7 个 Dockerfile 全部补 `COPY packages/test-utils`、构建链前置 test-utils 构建（protocol 的 src 测试文件 import 它）——并新增 `packages/shared/test/dockerfile-workspace-copy.gate.test.ts` 把「COPY 到的包的 workspace 依赖必须也被 COPY（且在 install 之前）」钉成闸（与 `dockerfile-patches-copy` 同族）。**受影响包与测试计数（本批实跑）**：test-utils 7 · shared 246 · api-gateway 214 · room-service 376 · robot-service 111 · protocol 73 · user-service 51（game-service 125 / config-service 68 顺带复跑）全绿；7 包 lint 全绿；**变异探针实测**：虚构第 9 份副本 ⇒ 本闸红、注释掉一行 `COPY` ⇒ 镜像对账闸红（各报出文件名/原因），撤除后复原绿。**边界不变**：客户端侧仍是另一层契约（`apps/client/test/helpers/source-scan.ts`，P25 收敛），不在本闸扫描面。以下为原登记（保留，供追溯）：【新登记（切片 P25，R617）—— 本片**只登记、不修**】**跨包仍有 5 份注释剥离实现**（本片收敛完客户端后，用结构性判据又实测出第 5 份 —— 它此前对**判据 A**（`function` 形式的名字族）不可见，`grep -rn "stripComments" packages/user-service/test` 本有 2 处命中、却都不是 `function`）。⚠️ **取数口径必须写清；不许再说「名字无关」**（R625/R7 的教训：当年 `grep -rn "function stripComments" apps/client/test` 漏掉换名的 `stripSfcComments`；而**按名字**的取数还会漏掉**箭头函数**形式；⚠️ 这条反例也**必须带路径** —— `grep` 无文件参数会去读 stdin、在复制粘贴场景里直接卡住/吃掉后续输入）—— 三层判据射程不同，必须一起报（下面三条命令**都不含竖线字符、且都带路径参数**，可原样从本文件复制并复现下面的读数；⚠️ **漏掉路径就不成立** —— 不带路径会连 `node_modules`・`.worktrees`・`.superpowers` 里的副本一起数，**读数每轮漂移**（`.superpowers/` 的文档会逐字引用被匹配的那些行）⇒ **必须带路径参数**；此处**不 freeze 具体数字**，要留下的是这条判据本身）：**A 命名族**（`grep -rnE "function strip[A-Za-z]*Comments?\(" apps/client/test packages/*/test`）只容忍 `strip*Comments` 这一族，**漏箭头函数与族外改名** ⇒ `packages/*/test` **4**、加 `apps/client/test` **6**；**B₂ 第二种函数形式**（`grep -rnE "const strip[A-Za-z]*Comments?\s*=" apps/client/test packages/*/test`，A 的补充：`const f = ` / 箭头函数形态；⚠️ **它仍是「按名字」的判据**，只比 A 多了「两种声明形式」这一维）⇒ 跨包 **+1 = 5**、加客户端 **+1 = 7**；**C 结构性兜底**（`grep -rnF 'replace(/\/\*[\s\S]*?\*\//g' apps/client/test packages/*/test`，与名字、写法都无关）⇒ **8 处** = **7 个实现 + 1 处 oracle**（`apps/client/test/helpers/comment-stripping.test.ts:12` 的 `stripCommentsNaive`，其 `replace(/\/\*…` 在 `:15`；该文件头自述它是「改动前的旧规则」、**只作 R618 不变量①的参照**，不是漏删的副本 —— 实测 A 与 B₂ 都匹配不到它）。⚠️ **谁抓到谁**（别弄反）：**A 抓不到、B₂ 抓到**的是 `packages/user-service/test/migration.test.ts:43-44` 的 `const stripComments = (text: string): string => …`（没有 `function` 关键字 ⇒ A 看不见，本片此前正是这样把它漏掉的）；**只有 C 抓到**的是上面那处 oracle。⚠️ **连 C 的命令本身也是坑**：`grep -rn 'replace(/\/\*\[\\s\\S\]\*?\\\*\\//g' …` 这种转义写法在本机实测 **0 命中**（`\/`・`\[` 被当正则元字符吃掉了）—— **假绿**，必须用上面那条 `-F`。⚠️ **残余**：C 依赖的仍是那个**字面正则** —— 一个手写状态机式的剥离器（不出现 `replace(/\/\*[\s\S]*?\*\//g`）会**三层全逃**，那一层只能靠**人评审**。**读数（同一批改动，按判据分开报 —— 不许合并成一个数）**：本片把 `apps/client/test` 的 **5** 份收敛到 **2** 份 —— 切片前（`6ebad8d`）的 5 份（函数声明处）= `http.test.ts:252` · `import-meta-guard.gate.test.ts:43` · `ui-tokens.test.ts:33` 的 `stripSfcComments` · `ui-tokens.test.ts:56` 的 `(scss: string)` 变体 · `uni-api-access.test.ts:25`（当时**还没有** canonical export）；切片后 2 份 = 新建的 canonical export `helpers/source-scan.ts:104` + R619 **故意保留**的 `ui-tokens.test.ts:46`（`(scss: string)`，2 规则 SCSS 变体）⇒ **A 判据 9 → 6**（客户端 5→2 + 跨包 4），**B₂/C 判据 10 → 7**（客户端 5→2 + 跨包 **5**；C 的命中处另有 1 处 oracle ⇒ 今天 8 处）。⚠️ 计划与本节早前写的「全仓 9 → 6」是 **A 判据**下的读数，**不是实现总数** —— 别再当实现总数引用。⚠️ 中间态会读到 **6**（`05be575` 新建 canonical 之后、`673d413` 删掉 4 份之前），终态才是 2 —— 别拿中间态当基线。**跨包这 5 份**：① api-gateway 的 **3 份逐字相同**（去掉 `export ` 前缀后函数体 md5 三者同为 `9250d7a4547e70a692c68d0b13fcb3ce`）—— `container-assembly.gate.test.ts:86` · `no-raw-console.test.ts:37` · `no-di-metadata-shim.gate.test.ts:46`，都是 `src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^\|[^:])\/\/.*$/gm, '$1')`（**带 `[^:]` 守卫**）；② room-service 的**逐行变体** `no-internal-http.gate.test.ts:103`：先剥 `/* */`、再 `.split('\n').map((line) => line.replace(/\/\/.*$/, ''))` —— **没有 `:` 守卫**；③ user-service 的**箭头 const 变体** `migration.test.ts:43-44`：`const stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')` —— **同样没有 `:` 守卫**。⇒ 语义仍是**两套**（带 `:` 守卫 / 不带），但**不带守卫的那一套有两份实现**（写法各异：逐行 `map` vs 单次 `[^\n]*`）。⚠️ **两处无守卫的假阴性都是实测可复现的**：room-service —— 对同一行 `const url = "http://evil/api/games";`，api-gateway 那份剥完仍含 `/api/games` ⇒ room-service 自己的内部 HTTP 判据（`https?://…/api/(games…` 那条）**本会命中**；room-service 那份却把这一行截成 `const url = "http:` ⇒ 该判据**不命中**。user-service —— 对 `const u = "http://x"; synchronize: true`，剥完是 `const u = "http:` ⇒ 它自己的 E7 判据 `hasSynchronizeTrue` 返回 **false**（同一行去掉 URL 后返回 true）⇒ **真违规被自己的剥离器吃掉**。room-service 的假阴性面已经由该文件头（`:99-100`）**自己文档化**，**逐字**（**原文的引号照抄**，含句末 `；`；原文跨两行，此处折为一行）：【字符串里的 `//`（如 `'http://x'`）理论上会误剥，但本仓没有「字符串里带 `//` 且该行后半段才是真违规」的形态；】**修法**：把这 5 份抽到**跨包共享的测试工具** —— 但本仓**没有** `packages/test-utils` 之类的包（实测 `ls packages` = api-gateway / game-service / protocol / robot-service / room-service / shared / user-service），且**两套语义必须先裁决以哪一套为准**：以无守卫那两份为准 = **放宽那条闸**（违反 R435「不得放宽 §12 的任何一条闸」）；以 api-gateway 那份为准 = 要改掉 room-service 与 user-service 判据的形态并**各自重跑该包门禁**、证明判别力不降（R618 的不变量同族：剥离结果不得更短、违规集合不得回缩）。**本片不修的理由（R617 + R435）**：这 5 份在**另外三个包**里（api-gateway / room-service / user-service）、写法三种而语义两套，收敛 = 新建跨包共享测试基建 + 一次独立裁决 + 逐包重跑门禁 ⇒ 超出本片「收口 `source-boundary.test.ts` 注释盲」这一件事的范围，故**只登记**。⚠️ **同一层的客户端侧余量（固定轮补记）**：`apps/client/test/helpers/source-scan.ts` 的剥注释器**对引号盲** —— 字面量里的 `//`・`/*`・`<!--` 会被当成注释起点（该文件 JSDoc 逐条写明），`comment-stripping.test.ts` 的「C1 守卫」用一个**引号感知**的独立扫描器逐文件比对、**只要删到引号里就红**。**建模字面量**是一次**契约变更**（与上面 5 份同属「剥注释契约」这一层），需**单独裁决** —— 本固定轮只**文档化 + 上闸**，**不改行为**。 | **归属**：测试基建 |
| N47 | **已关闭** | 【**2026-10-02 债务清理批关闭**（提交 `chore(debt): 删除遗留表 base_score_levels（新迁移 + 测试 + §10.3 同步）`）】修法 = **新迁移 `1789300000000-DropBaseScoreLevels.ts`**：`up()` 恰好一条 `DROP TABLE IF EXISTS base_score_levels`（测试用 `toEqual` 钉住「不得顺手删别的表」）；`down()` 照原建表迁移**重建空表结构**（逐列完整定义断言 + 显式断言**不回填**四档种子 —— 缺省四档的真源已是 `platform_config`）；另有顺序判据「类名匹配 /^DropBaseScoreLevels\d+$/ **且时间戳晚于建表迁移**」（顺序反了 ⇒ 新库终态 = 表还在）。`design.md` §10.3 已同步为「已在迁移中删除」。**「部署即执行」**：`migrationsRun: true`（R248）⇒ 上线/重启服务即自动执行；本机实测（2026-10-02）：重建镜像 + `up -d` 后容器 healthy、`migrations` 表多一行 `DropBaseScoreLevels1789300000000`、`SHOW TABLES LIKE 'base_score_levels'` **空**（证据：`.superpowers/sdd/2026-10-02-mvp-polish/evidence/A-{before,after}.txt`）。⚠️ 历史建表迁移文件与其测试**刻意保留、只字未改**（历史可重放：建表 → 删表 → 终态无表；回滚即逆）。**判定「已关闭」的含义 = 「已删除 + 已实证」**（不再是「待确认后清理」）。以下为原登记（保留，供追溯）：【新登记（片⑦ 配置中心，T17）】**遗留表 `base_score_levels` 保留、无读者**（设计 §5.2-8 / D8-4）：底分档位已收编进 `platform_config` 的 `game.baseScoreLevels` 键 ⇒ 旧表**没有任何读取方**（代码侧 entity / service / controller / RPC controller 已全删，T13 `0da4448`），但**表 + 迁移文件 `1789100000000-BaseScoreLevels.ts` + 其测试 `test/migration.test.ts` 三者刻意全保留** —— 删迁移文件后 TypeORM 对「迁移表里有记录、代码里没这个类」的行为未证实（r1 无法核验项）⇒ 保留即完全绕开，且回滚时天然一致（判据不减）。⚠️ **判定「仍开放」的含义 = 「待确认后清理」**（`design.md` §10.3 逐字）：不是缺陷、不是现在要删；**清理前不得把该表当数据源**。 | 后端（user-service） |
| N48 | **已关闭** | 【新登记（片⑦ 配置中心，T17）—— 判定「已关闭」的含义 = 「已实证 + 已落盘（设计如实改写 + 本行登记）」，**不是修好了一个缺陷**（沿用 N26/N36 的先例）】**`room:{code}:fillat` 的现状：WS 路径对「所有」waiting 房的入座/退座都写 fillat** ⇒ 反推失效。写入方（实测）：① 手动建房路径 `rooms.controller.ts:77`；② **`resetWaitingWindow`（`rooms.service.ts:319`，写死线在 `:326`）** —— 由 `message.router.ts:369`（join 成功）/ `:432`（leave）调用，其内部判据只有 `status === 'waiting'`（**不区分手动/匹配**）⇒ 匹配房同样被写（**先于片⑦**的既有现状）。⇒ ① `room.mode === 'practice'` **不是**好友房判据（`protocol/src/validate.ts:332-333` 只校验取值）；② 「`fillAt === null` ⇒ 非手动房」这条**反推被污染、不成立**（现存依赖实例：`rooms.autostart.ts:133-134` 的 `shouldStart`；设计 §2.2 引用的是它更早树的行号 `:105`）。**约束（给后来人）：任何新判断不得依赖 `fillAt`/`room.mode`**（设计 §2.2 / §5.2-6 已如实改写）。 | 后端（room-service） |
| N49 | **已关闭** | 【新登记（**记录片 T10a**，2026-10-03，分支 `feat/records`）—— 判定「已关闭」的含义 = 「**已裁决接受 + 已落盘**（设计 D2 明文 + 实现 + 本行登记）」，**不是修好了一个缺陷**（沿用 N26/N36/N48 先例）】**记录写入的「单次尝试失败即丢该局记录」窗口**：`record.write`（room → user，3101）超时 **3s、不重试**（设计 D2 写死；`packages/room-service/src/gateway/record.client.ts` 类注逐字「失败即单次尝试失败（丢该局记录、error 日志、台账登记）」）；失败 = room 侧 **error 级**日志 + 丢该局 + **绝不阻断结算广播**（记录写入与广播**各自独立 try** —— 设计 D2「解耦」）。**与 pub/sub at-most-once 同族**（**无重试 = 无投递保证**；后果可测 —— 丢一局**记录**，广播与对局本身不受影响，且失败必留 error 行）。**接受理由**：接收侧幂等键 `(room_code, game_version)` 已就位 ⇒ 将来若加重试**无需改接收侧**（设计 D2「幂等键已就位、未来可加重试」）。判据载体：conformance `slice-15-records` 的 **C9**（停 user-service ⇒ 打一局 ⇒ 结算广播照常 + room 出 error 行 + 恢复后可写）。**2026-10-26 C1 更新**：该接受窗口由 `record:outbox`（durable、24h 重投、CAS）收敛，N49 关闭；形状不符/房键 TTL 跳过仍按 N50。 | 后端（room-service） |
| N50 | **已关闭** | 【新登记（**记录片 T10a**，2026-10-03，分支 `feat/records`）—— 同上，含义 = 「已裁决接受 + 已落盘」，**不是修好了一个缺陷**】**「房间数据缺失 / 形状不符 ⇒ 跳过 + WARN」**（**房键 TTL 窗口**，与 N49 同族）：`game.ended` 迟到于房键 TTL（3600s）之后 ⇒ `roomsService.findOne()` 为 null ⇒ room 侧 WARN 且**不调** `RecordClient`（跳过判据二）；信封/房间座位非 0/1/2 恰三条、或 `result` 缺失（形状不符）⇒ 同族**跳过 + WARN**（跳过判据三）—— 实现在 `packages/room-service/src/gateway/ws.gateway.ts` 的 `writeGameRecord`。同为 fire-and-forget 内务链 ⇒ **结算广播不受影响**。判据载体：`ws.gateway` 组装路径单测（跳过判据三态）+ conformance C9。 | 后端（room-service） |
| N51 | **已关闭** | 【新登记（**记录片 T10a**，2026-10-03，分支 `feat/records`）—— 同上】**码复用下 duplicate `ended_at` 比对语义**：`(roomCode, gameVersion)` 撞车概率极低（36⁶ 空间 × version 同值）但**存在** ⇒ user 侧幂等命中既有行（`FOR UPDATE` 读）时**比对 `ended_at`**：\|差\| > `ENDED_AT_MISMATCH_THRESHOLD_MS`（**60s**；`packages/user-service/src/rpc/record.rpc.controller.ts`）⇒ **error 级日志**（响亮不静默 —— 码复用静默吞的保险）；否则 `written:false`（幂等命中、**非错误** —— `RecordClient.write` 将其作为正常路径返回）。**硬闸 = 库唯一键 `uk_room_version`**，本比对是语义层。判据载体：conformance **C4**（`rpcCall` 直投 3101 ×2 ⇒ 恰一组行 + 第二次 `data.written=false`；负对照改 `gameVersion` ⇒ 新行）。 | 后端（user-service） |
| N52 | **已关闭** | 【新登记（**记录片 T10a**，2026-10-03，分支 `feat/records`）—— 同上】**清理任务多实例登记**：`RecordsCleanupService`（user-service 自调度 `setTimeout` 自重排；默认 1h 间隔 + 启动 30s 首轮）—— ① **DELETE 幂等**（`WHERE ended_at < cutoff LIMIT 1000` 批删；极端下两实例同轮删同一区间 ⇒ 后到者 affected 变少，**无副作用**）；② **per-实例读缓存**（每轮现读 `retentionDays()`；实例间互不干扰）；③ **无需锁/选举**（无共享游标、无「先读后写」竞态）。先例形态 = `rooms.start.ts` 的 `startRoom` 头注（片⑥ 多实例三件的同款登记）。⇒ 多实例部署**无需**为清理任务增加任何额外交互。 | 后端（user-service） |
| N53 | **已关闭** | 【新登记（**③ 财务后台 + RBAC + 审计片 T12**，2026-10-05）—— 判定「已关闭」的含义 = 「已裁决接受 + 已落盘」，**不是修好了一个缺陷**（沿用 N26/N36/N48/N49 先例）】**停用/改角色后，旧管理令牌在 TTL（≤2h）内仍有效**：管理令牌是无状态 JWT——网关只验签 + 校 claims（第 5 步），**不**按库回查账号当前 status/role ⇒ 停用或降级一个账号后，它**已发出的**令牌在过期前仍按**签发时**的 `role` 行权。**处置 = 显式登记接受**（设计 §11 R1）：管理账号都是自己人、规模小；令牌吊销名单 / 会话管理 **不做**（设计 §1.2 明确不做）；预埋已在位（claims 已带 `sub`，将来要上吊销不必改令牌形状）。落盘：设计 §11 R1 + 规格 §3 C7（claims 四要素）+ 本行。 | 设计/规格登记（本片） |
| N54 | **已关闭** | 【新登记（**③ 片 T12**，2026-10-05）—— 同上，含义 = 「已裁决接受 + 已落盘」】**从早于本版的备份恢复 ⇒ 引导号自动重建**：老备份里没有 `admin_accounts`（表随迁移在恢复后重建、为空）⇒ config-service 下一次启动 bootstrap 触发：**空表 + `.env` 的 `ADMIN_PASSWORD` 非空 ⇒ 自动 `INSERT` 引导号 `admin`（super_admin）**并打印响亮日志 `admin bootstrap: created super_admin 'admin' from ADMIN_PASSWORD`。设计裁为**预期行为**（防「恢复后管理面永久锁死」，**不**加「恢复期禁建号」的额外闸）⇒ 运维面已写明（`first-deploy.md`「怎么改配置」一节：升级与老备份恢复同一条口径 + 响亮日志原文）。⚠️ 边界：备份**晚于本版**（账号表已在备份内）⇒ 按备份原样恢复，bootstrap 因表非空不动（幂等）。 | 设计 §11 R6 登记（本片） |
| N55 | **已关闭** | 【新登记（**③ 片 T12**，2026-10-05）—— 同上】**scrypt N=2^17 的并发内存压力**：管理口令哈希每次尝试瞬态 ≈128 MiB（`maxmem` 以 160 MiB 封顶——**不显式传 maxmem 必抛**是既有坑），且 `crypto.scrypt` 走 libuv 线程池（默认 4）⇒ 并发登录尝试最坏 ≈4×128 MiB 瞬态块 + 池排队（波及其它 crypto/IO）。**处置 = 登记接受**（设计 §11 R9，评审可推翻参数——本片按 OWASP 最低推荐档落地）：数量由**登录失败桶（5 次/5 分钟/IP）**罩住；运维排障注记已落 `admin-password.ts` 头注（「登录变慢/请求卡」的第一怀疑对象）。 | 设计 §11 R9 登记（本片） |
| N56 | **已关闭** | 【新登记（**③ 片 T12**，2026-10-05）—— 同上】**`admin/app.js` 无自动化 UI 测试**（沿用现状，设计 §11 R11）：本仓没有管理页的浏览器级自动化。**处置 = 登记**：当前验证面 = `slice-19` G12 静态串断言（端点串齐备 + **无 `innerHTML`**）+ 终验浏览器走查（A1/A5）+ 改版后的 `browser-e2e.mjs` 先跑（玩家面无回归 C27）；**不新增** UI 测试框架（与 P25 结论同族：不为单页引入新测试基建）。 | 设计 §11 R11 登记（本片） |
| N57 | **已关闭** | 【新登记（**③ 片 T12**，2026-10-05）—— 同上】**actor 口径偏离（G11）：货币设计 §12 冻结文本写「`ops.actor` 扩为**角色名**」，实交付 = **用户名**（角色随行）**。理由（设计裁）：审计要回答「**谁**」而不是「哪类人」——同角色多人时用户名才分得清责任；`currency_ops.actor` 列 `varchar(64)` 对两者都放得下（用户名按规则 ≤32）⇒ 零迁移代价。**已显式登记**：货币设计 §12（回填注记 + 偏离登记）+ §1.3 预埋行 📌 互指；含防假绿判据（`slice-19` G6 尾：**第二账号**发 adjust ⇒ `ops.actor` = 其用户名，防「读了固定值」）。 | 设计 G11 / 货币设计 §12（本片） |
| N58 | **已关闭** | 【新登记（**风控片 T12**，2026-10-05）—— 判定「已关闭」的含义 = 「已裁决接受 + 已落盘」，**不是修好了一个缺陷**（沿用 N26/N36/N48/N49/N53 先例）】**IP 不留存（对参考 evidence 的有意偏离）**：参考设计的证据对象含 `ipAddress`（`platform-roadmap.md` §3.4「证据留存 `{userId, deviceId, ipAddress, …}`」）；本片**不做长期 IP 留存** —— IP 只用于两处：① 匹配期 `match:meta` **短存**（`ip` 字段，供 `sameIp` 谓词判定，随 meta 300s TTL 过期）；② 谓词命中的 Redis 计数（`risk:hit:{userId}:{predicate}`，**只记次数、无 IP 值**）。⇒ 无 IP 落库、无 IP 进证据面（隐私最小化；设计 §D8/§7 明文登记）。 | 设计 §D8 / 规格（本片） |
| N59 | **已关闭** | 【新登记（**风控片 T12**，2026-10-05）—— 同上】**申诉不做（K1 用户裁决）**：参考设计的 `POST /api/appeal/create` + 「24h 响应」**无落点** —— 不做玩家端表单 / 状态机 / SLA；封禁解除 = 管理端 `unban` **人工动作**（reason 必填 + 审计留痕，审计第五页签可查）。玩家侧唯一指引 = 封禁文案「如有异议请联系客服」（`apps/client/src/net/copy.ts` 的 `USER_BANNED`，登录失败时展示）。申诉产品化**挂后续片**（建议触发点 = 支付片前复盘；交接文档 TODO）。 | K1 / 设计 §D10（本片） |
| N60 | **已关闭** | 【新登记（**风控片 T12**，2026-10-05）—— 同上】**practice 模式排除出检测口径（设计裁量，非用户裁决）**：扫描统计口径 = `r.mode IN ('random','gold')` —— practice（好友房）对局**不计入**胜率/局数统计（§2.5-2 的 SQL1）。同源一条：**匹配谓词只作用于匹配路径** —— 好友房/手动房为「自选同局」，不做谓词判定（§9.3「明确不动的面」）。⇒ 好友房既不进检测、也不吃谓词。登记**可翻**（设计 §D5；残余风险 R13）。 | 设计 §D5（本片） |
| N61 | **已关闭** | 【新登记（**风控片 T12**，2026-10-05）—— 同上】**自动封禁不做（对参考 `score >= 75 → ban` 的有意偏离）**：本仓封禁**恒人工**（管理动作 `ban`，reason 必填）；自动动作上限 = **限流档**（评分 ≥50 且 `risk.autoThrottle` ⇒ 置 `risk:limit` auto 旗〔7d、每轮续期〕+ `risk_actions(auto_throttle,'system')` 审计行）。参考的 75 档在本语义下**自然不存在** —— 检测项恰两项 ⇒ `score ∈ {25, 50}`（将来增项自动扩展）。 | 设计 §D6（本片） |
| N62 | **已关闭** | 【新登记（**风控片 T12**，2026-10-05）—— 同上】**命中口径 = 严格大于（边界值不命中；「修正」成 `>=` 是语义变更）**：`hit1 = games > risk.minGames && winRate > risk.winRateThreshold` · `hit2 = devices > risk.deviceLimit` —— **逐字对齐附录**（`platform-roadmap.md` §3.4：`winRate > 0.8 && gamesPlayed > 100`、`> 3 个设备`）。⇒ **恰** `minGames` 局（默认恰 100 局）或胜率**恰等于**阈值（恰 0.8）**不进队列**；设备数恰 `deviceLimit` 同理。单测 C16 命中矩阵含边界负例。**登记目的**：防后来人把 `>` 当 off-by-one「修正」为 `>=`。 | 设计 §5.2 / 规格 C16（本片） |
| N63 | **已关闭** | 【新登记（**风控片 T12**，2026-10-05）—— 同上】**compose 两行测试注入 env（设计 §6「compose/Dockerfile 零改动」的唯一例外）**：`docker-compose.yml` 的 user-service 块 +2 行 `RISK_SCAN_INTERVAL_MS=${RISK_SCAN_INTERVAL_MS:-}` / `RISK_DEVICES_CLEANUP_INTERVAL_MS=${RISK_DEVICES_CLEANUP_INTERVAL_MS:-}`（风险扫描 / 设备清理的**间隔**；「空串 = 未设 ⇒ 走代码默认：启动 30s 首轮 + 间隔 1h 级」——消费侧用 `||` 不用 `??`）。**生产不设**（先例 = `RECORDS_CLEANUP_INTERVAL_MS` / room 的 `CONFIG_SYNC_*`）；compose 内注释已写明「设计『零改动』的唯一例外」+ 规格出处。除此之外 compose/Dockerfile 零改动、无新 env、无新容器。 | 设计 §6 / 规格 §1.2（本片；计划 r1-F12） |
| N64 | **已关闭** | 【新登记（**风控片 T12**，2026-10-05）—— 同上】**自动解除回迁 `open` 档也写 `handled_by='system'` / `handled_at`（规格只对 `dismissed` 档写了该列）**：`throttled(auto)` 回落分支（score<50）删旗 + `risk_actions(unthrottle,'system')` 审计后按分回迁 —— score∈[25,50) ⇒ **`open`**、score<25 ⇒ `dismissed`（reason「指标回落，自动解除」）——**两档统一置 `handled_by='system'` + `handled_at=now`**。语义 = 「最近处置者」可追溯（自动解除也是一次处置）；**协调者 2026-10-05 裁决 = 准**（T5 遗留 d；本行为该裁决的落盘）。 | 设计 §5.2 / 协调者裁决（本片） |
| N65 | **已关闭** | 【新登记（**支付片 T16b**，2026-10-06）—— 判定「已关闭」的含义 = 「已裁决接受 + 已落盘」，**不是修好了一个缺陷**（沿用 N26/N36/N48/N49/N53/N58 先例）】**stub 容器的宿主绑挂（对「部署原则：容器不依赖宿主产物」的显式豁免登记）**：`ftl-alipay-stub`（conformance 专用、**不入 compose、不进生产**）以 `-v "$PWD/tools/conformance/stub:/app:ro"` 运行 —— 代码来自宿主目录；**口径 = 宿主绑挂仅限测试容器**（生产「零宿主产物绑挂」口径不破：`slice-07.2-deploy` 的判据面只扫 compose 服务）。实现期**追加第二只读挂载** `-v "$PWD/tools/conformance/fixtures/alipay-test:/keys:ro"`（双向金标需 stub 持两侧密钥——全在仓内测试夹具目录）；两挂载皆 `:ro`。证据 = `conformance-stack.sh` 起法行（MSYS 纪律 `export MSYS_NO_PATHCONV=1` + 宿主原生路径）+ `t16a-stack-up2.log`。 | 规格 ⚙️14（本片；起法行逐字） |
| N66 | **已关闭** | 【新登记（**支付片 T16b**，2026-10-06）—— 同上】**compose 测试注入 env 实际 8 行（规格 ⚙️18 冻结文本为 6 行）**：`docker-compose.yml` payment 段透传行 = `PAY_SCAN_INTERVAL_MS` / `PAY_RECONCILE_INTERVAL_MS` / `ALIPAY_GATEWAY_URL` / `ALIPAY_APP_ID` / `ALIPAY_PRIVATE_KEY` / `ALIPAY_PUBLIC_KEY`（⚙️18 六行）+ `PAY_PUBLIC_BASE_URL`（T7 卡外新增，N68）+ `ALIPAY_SELLER_ID`（T8 卡外新增，N69）= **8 行 `- VAR=${VAR:-}`**（照 `docker-compose.yml:177/:182` 先例；空串 = 未设〔消费侧 `||` 不用 `??`〕、**生产不设**转测试值由 `conformance-stack.sh` export 注入）。⚠️ 后两键在生产是**功能键**（填服务器 `.env`），透传形态让两形态同构。 | 规格 ⚙️18 / §13.3（本片；行数偏离已登记） |
| N67 | **已关闭** | 【新登记（**支付片 T16b**，2026-10-06）—— 同上】**锚名形状偏离（设计附录 A-6 的台账化）**：货币设计 §5.1 冻结表预留写 `refund:<orderId>` —— 支付片细化为 **`refund:<refundNo>`**（per-申请锚）。理由：驳回/失败后重报必须换锚，否则同锚重放会命中上一次冻结（同 id 同载荷 ⇒ 返回原结果、冻结不生效）；冻结表原行是**形状指针**而非冻结语义。`pay:<orderNo>` 与原表一致。真栈证据 = T11 驳回 ⇒ `refund_rb:<no>` 回滚 + 重报新 `rf_` 新锚（`t11-chain.log`）。 | 设计附录 A-6（本片） |
| N68 | **已关闭** | 【新登记（**支付片 T16b**，2026-10-06）—— 同上】**`PAY_PUBLIC_BASE_URL` = 规格 §2.7 env 清单的卡外新增（T7）**：`createPayUrl` 的 notify/return URL 素材，原 env 面无处可取（`SITE_ADDRESS` 只在 edge/Caddy）；语义 = **每次调用读**、缺失/空 ⇒ 下单 **15001**、**不阻塞启动**、插行前解析（不产孤儿行）。落全链四处（T7 同提交）= compose 第 7 透传行 + override dev 值（`https://localhost:8443`，8443 为 TLS-only——波 3 评审 🟢-3 订正）+ `design.md` §2.3 表 + design-md NEW_ENVS 闸。生产 = 域名（如 `https://<DEV_HOST>`，填服务器 `.env`）。 | 规格 §2.7 表（卡外；本片） |
| N69 | **已关闭** | 【新登记（**支付片 T16b**，2026-10-06）—— 同上】**`ALIPAY_SELLER_ID` = 规格 ⚙️3 env 清单的卡外新增（T8）**：回调「唯一信任入口」四项校验里「seller_id 等于本方」的真源；**明文**（同 `ALIPAY_APP_ID` 通道）；每次调用读；缺失 ⇒ 验签通过但校验不过 ⇒ 应答 `failure` + 响亮日志**不崩**。落全链三处（T8 同提交）= compose 第 8 透传行 + `design.md` §2.3 表 + design-md NEW_ENVS 闸。生产填服务器 `.env`（**不填 ⇒ 回调全部 `failure`**——玩家付了钱单不推进；手册「支付上线（五步）」第 1 步列明）。 | 规格 ⚙️3（卡外；本片） |
| N70 | **已关闭** | 【新登记（**支付片 T16b**，2026-10-06）—— 同上】**锁序死锁处置（规格 §3.6 v1.1.2 补记的台账化）**：稳态并发同用户资金申请命中 MySQL **1213**（锁行 S→X 升级死锁；原始双会话 demo 确定性复现 + 探针 8 轮里 7 轮现形）⇒ `withUserLock` 对**获取阶段**死锁（fn 未执行 ⇒ 事务整体已回滚、无副作用）做**有界重试**（`LOCK_MAX_ATTEMPTS=3`、每次新事务）；**fn 执行中死锁不重试**（副作用未知 ⇒ 交上层按锚幂等处置）。规格原稿未预见（真库发现）⇒ 规格 v1.1.2 §3.6 补记；钉法 = 单测 3 条边界 + 真栈 WARN 三层（`t9-lock-demo.log` / `t9-probe-lock.cjs`）。 | 规格 §3.6（v1.1.2 补记；本片） |
| N71 | **已关闭** | 【新登记（**支付配置管理化片 · T17 文档面**，2026-10-06）—— 本组 N71–N85 沿用 **N65 口径**：「已关闭」= **已裁决接受 + 已落盘**，不是修好了一个缺陷】**环境变量六项整体退役 + design-md 闸两侧极化**：`ALIPAY_GATEWAY_URL` / `ALIPAY_APP_ID` / `ALIPAY_PRIVATE_KEY` / `ALIPAY_PUBLIC_KEY` / `ALIPAY_SELLER_ID` / `PAY_PUBLIC_BASE_URL` 从 env 面**整体退役**（值搬 `pay_channel_config` + 管理页「支付渠道」；文档面照 T17 同步）。闸的处置 = **极性翻转而非删断言**（评审 Y5）：`design-md-ai-rollout.gate.test.ts` 的 `RETIRED_ENVS +2`（`PAY_PUBLIC_BASE_URL` / `ALIPAY_SELLER_ID` —— 支付片时代的**正向**断言翻成「不得在 §2.3」）+ `NEW_ENVS +2`（`PAY_CONFIG_ENC_KEY` / `PAY_CHANNEL_PULL_TOKEN`）——「退役的守卫也机械化」。 | 规格 §2.6/§2.7/§5.3 #10；T11（`f668b39`）+ T17 文档面 |
| N72 | **已关闭** | 【新登记（同上）】**slice-21 ⓪ 机制面替换 + ⑬ 透传收窄**：⓪ 组「容器 env **实读** ALIPAY_\*」整组替换为「容器 env **无** ALIPAY_\*（`containerEnv` 负断言 ×6；`PAY_CHANNEL_PULL_TOKEN` 在场是正常态、不扫入负例）+ 管理面种子生效（GET 状态 `configured`）」；`PAY_SCAN_*` / `PAY_RECONCILE_*` 断言保留（Q1 裁决两键本片不搬）。⑬ `recreatePaymentServiceWithScanInterval` 删 5 个 ALIPAY_\* pick（重建后的令牌由 runner `??=` 供给兜住）；`:622` 族 notify_url 断言**值来源改种子、断言串不变**；`APP_ID`/`SELLER_ID` 旧断言**搬入种子读口**（消 unused 且判据不消减）。 | 规格 §5.3 #1/#2/#4；T15（`4f92408`）；真栈双跑 321 断言 |
| N73 | **已关闭** | 【新登记（同上）】**slice-07.5 判据 d 改造（派生期望）+ 负对照改基**：判据 d 原断言「`--restore-env` 产物与源 `.env` 逐字一致」——主钥剥离后**必不相等** ⇒ 期望改**派生值**（源逐行过滤 `^PAY_CONFIG_ENC_KEY=` 后的逐字内容；派生规则来自 ⚙️15 文本**而非产物**，保判别力）；播种源加 `PAY_CONFIG_ENC_KEY=probe` 行；**负对照第一条**（原 `dNegContent !== 源`）在新基底下对全部可达状态**恒真**（产物因剥离天然 ≠ 源，评审 r2-R2-1）⇒ 改对**派生期望**比对（保留 probeX 自证一条）+ 显式负向（未剥合成输入 ⇒ 必红）。 | 规格 ⚙️15/§5.3 #5/#6；T12（`fe4c572`）；单跑 184 断言 |
| N74 | **已关闭** | 【新登记（同上）】**备份剥离主钥（已裁 Q3）+ 剥离锚定假设登记**：`backup.sh` ⓒ 段 = `awk '!/^PAY_CONFIG_ENC_KEY=/'` … \| `gzip`（**不得**裸 `grep -v`：`backup.sh:5` 的 `set -euo pipefail` 下输入只剩该行/全空时 grep 退出码 1 ⇒ 备份走失败分支；awk 恒 exit 0——本机双钻练实证）。**锚定假设如实登记**：只剥**行首裸 `KEY=`** 形态（带前导空白 / `export ` 前缀的行**不剥** —— 现状用户 `.env` 为裸行；恢复手册行文带同一假设 = T17 交应）。恢复需操作者**另持主钥副本**（入 first-deploy 恢复节）；主钥丢失 ⇒ 渠道六值重填（**应用私钥**需支付宝后台换钥）。 | 规格 ⚙️14 + 设计 D6/Q3；T12（`fe4c572`）+ T17 手册恢复节 |
| N75 | **已关闭** | 【新登记（同上）】**J21 已知窗口（T1 开 → T6 闭合）**：T1 加 `RPC_PATTERNS.configPayChannelGet` 后、T6 落接收侧前，`robot-availability-wiring.gate.test.ts` **恰 2 例必红** —— 「加 pattern 忘注册」承载闸的**预期窗口**（片⑦ `8dabe11` 同口径：提交登记 + 实测数字 `2 failed \| 166 passed`，评审 W1-2 独立复跑逐字一致）；**窗口期任何实现者不得触碰该闸**；T6 在 `config.rpc.controller.ts` 加第二 `@MessagePattern` + 注册即闭合（独立复核 protocol `168/168` + stash 往返判别力自证）。 | 规格 §5.3 #20；T1（`6503451`）/T6（`4806017`）；wave1 W1-2 · wave2 §1 |
| N76 | **已关闭** | 【新登记（同上）】**runner-side 两行 `??=` 中心化供给（评审阻断 T-1 的修法）**：两枚新 env 参与 compose 插值而 runner 进程 env 无它们 ⇒ 一切经 run.ts 的 compose-up 重建点（slice-14 C6/C16 · slice-21 ⑬ · slice-22 ⑨）会全程无主钥（必红链）。修法 = **`run.ts` 启动两行 `??=`**（**单一** runner 供给点；**不**另开 `conformance.yml` 副本防三处同源漂移；`??=` 尊重显式覆盖 ⇒ ⑨ 的 `''` 空构造不受影响——r3 穷举 21 处 compose-up 实证盖全）。 | 规格 §5.4；评审 r2 T-1/r3；T14（`25de369`）；三态实测 |
| N77 | **已关闭** | 【新登记（同上）】**conformance-stack 种子化（管理面 PUT 取代六 export）+ override 记法级偏差**：六条 export 删五条（**保留** `ALIPAY_TEST_FIXTURES`）⇒ 栈起后 admin 登录 + PUT 六键（`publicBaseUrl` **字面 8443** —— 与 slice-21 三处字面断言一致，评审 S-2；失败响亮 exit 1）+ export 两枚 dev 键（⚙️13 值，与 run.ts 逐字同值、仅此两处）。**记法级偏差**：`docker-compose.override.yml` payment 段未加 §2.7 字面行 —— **去重解**（合并渲染下基文件同款行同源插值、容器内实测值就位、T14 判据全过）；override `:127` 删行照办。 | 规格 §2.7/§5.4 + §5.3 #3；T14（`25de369`）；登记（实现期·续） |
| N78 | **已关闭** | 【新登记（同上）】**notify.test.ts:605 文案耦合点（计划评审 F3）**：`notify.service.ts` 三处 warn 文案改口径（§2.9：`ALIPAY_PUBLIC_KEY` → `渠道公钥（管理页 → 支付渠道）`、商户 PID 同理）时，`notify.test.ts:605` 的**观察串随文案同步更字** —— 测试与运维文案的**显式耦合点**（改文案必须同提交同步此串）；**断言语义零改**（三文件 `it(` 计数 46/38/47 前后不变，wave3 §1 深核）。 | 规格 §2.9；计划评审 r1-F3；T9（`0eb983e`）；wave3 §1 |
| N79 | **已关闭** | 【新登记（同上）】**管理页角色门「以读验代测」（W3-1）**：`canWrite = roleOf()==='super_admin'`（**仅渲染**「保存/清空」控件、非 disable —— 符合规格 §2.8「仅 super_admin 渲染」）目前只有**读验**（无 DOM 测试面；G12 追针未含角色门字面量）。**真门 = 网关 policy**（T7 已测 390/390：变体矩阵逐格 + 未登记写 fail-closed）——UI 门面为 UX，跑偏不越权；如实登记而非补假测试。 | 规格 §2.8；wave3 🟢 W3-1；T10（`8047f82`） |
| N80 | **已关闭** | 【新登记（同上）】**stub `/_control/set-app-public` 控制端点（评审 G5）+ fuzz 有界（W3-2）**：原 stub 无运行期换钥控制面 ⇒ 轮换判据②不可构造；加 `?pem=<urlencoded PEM 原文>`（`const appPublicPem → let`，~15–25 行）。fuzz 实测：合法 PEM 往返指纹逐字命中（`665891b90097` 独立复算 ==）；`%00%00x` 垃圾串**被接受**但进程不崩（health 200、后续验签响亮 `badSignature`/40004，**有界**）；缺/空参 400；`-----BEGIN` 形状拒为**可选未做**（测试件、接受面有界）。 | 规格 §5.2②/§5.3 #14；T13（`d5b043b`）；wave3 W3-2 |
| N81 | **已关闭** | 【新登记（同上）】**六项统一加密（不做「只加密私钥类」最小面）**：渠道六值一律 AES-256-GCM 落库（**不区分机密与否**）—— 写/读单一代码路径，消灭「哪些列是明文」的判断面；机密标记只决定 **UI/审计/日志**语义（私钥 `value` 恒 null、审计 redacted 对象）。 | 设计 D2；规格 §2.3/§2.4/§3.1 |
| N82 | **已关闭** | 【新登记（同上）】**校验器落点偏离（住 config-service，非 protocol）**：片⑦ 先例「写入校验住 protocol」的前提是**双端消费者**；渠道键**唯一写入者 = config-service**，且 protocol 必须保持客户端可 import 的纯净（无 `node:crypto`）⇒ 六键校验/规范化落 `config-service/src/pay-channel/pay-channel.validators.ts`（`validateAndNormalize`；理由文案**不含输入值**）。 | 设计 D4（偏离登记）；规格 §2.1/§2.3/§2.4 表 |
| N83 | **已关闭** | 【新登记（同上）】**主钥轮换 YAGNI（v1 形态冻结）**：v1 = env 单钥 + 备份剥离；**不做**轮换机制/多主钥/keystore（轮换 = 停机手工重加密 —— 已裁）。⚠️ 与「**应用私钥**轮换」区分：后者是**业务轮换**（支付宝后台生成 → 上传公钥 → 管理页覆盖（指纹变化可见）→ 旧钥即废），四步手顺已入 first-deploy「密钥轮换」节（T17）+ alipay-onboarding §5。 | 设计 D2/D6 · §5（YAGNI）；规格 §7；T17 手册 |
| N84 | **已关闭** | 【新登记（同上）】**G1 redact 键名扩容**：`shared/src/logging/redact.ts` 的 `SECRET_KEY_NAME` 加 `privateKey\|pullToken` 规则（**段界正则**：`pay.channel.privateKey` / `PAY_CHANNEL_PULL_TOKEN` / `pullToken` 命中；`alipayPrivateKey` / `publicKey` **不**命中——保住 PEM 文本走既有路径）；与 slice-22 ⑦ 判据（base64 形态 + 两容器 + 判别力自证）互为纵深。 | 规格 §1.2（G1）/§5.3 #13；T11（`f668b39`） |
| N85 | **已关闭** | 【新登记（同上）】**管理页视图 `el` 裸 id 记法级偏差（实现期登记 T10-A）**：规格 §2.8 示例写 `el:'#pay-channel-view'`（带 `#`），实现落**裸 id** —— 本页机制 = `getElementById`，照字面带 `#` 会登录即 TypeError；其余 9 个 VIEWS 条目均为裸 id（照形态扩为正确解）。id 字面量本身逐字未变；G12 追针 7 条 + served 等价验证照跑。 | 规格 §2.8（示例）；实现期登记 T10-A；T10（`8047f82`） |
| N86 | **已关闭** | 【新登记（**通知通道管理化片 T17**，2026-10-07）】**半配「拒起」双向退役（设计 D7 两行显式偏离）**：旧形态两处 —— ① **AM**：邮件五键半配 ⇒ entrypoint 拼装时 `exit 1` 拒启动；② **relay**：钉钉 URL/SECRET 半配 ⇒ `RelayConfigError` 拒启动（旧 `config.ts:96-101`）。本片起 ⇒ ①邮件段整段省略 + renderer WARN（`通知邮件配置不完整（已配 N/5），邮件段已省略`）；②该槽停用 + relay WARN（`钉钉 URL 与加签密钥须成对（当前半配）——该槽位已停用`）；响亮性改由 **gauge + 规则**承接（`notify_config_group_complete{group}=0` + `NotifyEmailIncomplete`/`NotifyDingtalkIncomplete`，10m，route 照默认 `all` ⇒ IM 腿照达）。理由（设计 D7）：拒起与「运行期动态配置」不相容；relay 必须常驻投递其它通道。证据：`entrypoint.sh`（T15 重写、拼装退役）· `config.ts` 头注/`sinksFromValues`（T12）· `config.test.ts` 三态「拒起」→「槽停用+WARN」改写（规格 §5.3#1/#2）。 | 设计 D7 / 规格 §3.7（本片；T12/T15） |
| N87 | **已关闭** | 【新登记（同上）】**AM yml 拼装从 entrypoint.sh 迁至 am-renderer（TS）**：旧形态 = entrypoint 启动时 heredoc + 三态分支拼 `/alertmanager/alertmanager.yml`（每启动一次重生成）；本片 ⇒ 静态段唯一真源 = `packages/alert-relay/src/am-renderer.ts` 的 `STATIC_SEGMENT`（逐字 = 原 `alertmanager.yml.tmpl:14-29`），`alertmanager.yml.tmpl` **删除**；entrypoint 只剩四件事（等文件 90s / 写 token 600 / amtool 预检 / exec）。证据：T13 `f4ba6ad`（renderer）+ T15 `cc33dbe`（entrypoint 重写、tmpl 删）；两形态逐字对照 = `test/fixtures/am-config-{baseline,full}.yml`（静态固化，评审 G8 纪律）。 | 设计 D4′ / 规格 §3.4/§3.5（本片；T13/T15） |
| N88 | **已关闭** | 【新登记（同上）】**「启动时拼装、运行期从不重载」→ 共享卷生成物 + 原地 `POST /-/reload`**：旧形态改值 = 改 `.env` + 重建容器；本片 ⇒ renderer 渲染 → tmp(600) → amtool 预检 → 原子 rename → 内容变化时 `POST http://alertmanager:9093/-/reload`（3000ms；仅 200 计成功）；AM 以 `alertmanager-live:/alertmanager-live:ro` **只读挂载**（结构上改不了自己的配置）。先决事实（设计 §2.5 探针 1–3，2026-10-07 本机实测）：`/-/reload` 默认可用返回 200（该版本**无** `--web.enable-lifecycle` flag）；坏配置 reload ⇒ 500 且**旧配置继续在内存运行**（「坏配置不打断既有投递」）；`kill -HUP 1` 同效（备选）。证据：`am-renderer.ts`（T13）· compose 卷 ro（T15）· 单测（reload 非 200 ⇒ 下轮重走 4–6 重试）。 | 设计 D4′ / 规格 §3.4（本片；T13/T15） |
| N89 | **已关闭** | 【新登记（同上）】**relay last-good 持久化 +「从未拉到 ⇒ 500」（评审 Y8 的台账化）**：新增 `/data/notify-config.json`（命名卷 `relay-data`；裁剪后四键 JSON、600、tmp+rename 原子写；读失败 = 不存在静默 / 损坏 WARN，均按 `null` 处理）⇒ **config-service 故障期间重启 relay 不丢通道**（支付片「进程内回落」语义在此不适用——告警丢投递的代价不对称）。语义边界**只有一个**：`lastGood===null`（从未成功拉到）⇒ `/webhook` **500**（body `notify config unavailable`）——未知 ≠ 成功（回 200 会被 AM 记成投递成功 ⇒ 假成功静默丢告警）；`{}` 成功空图 ⇒ 200 no-op。⚠️ renderer 侧**不做**额外持久化：共享卷上的 yml 本身就是它的 last-good（拉取失败 ⇒ 不动文件）。证据：`notify-config.ts`（readLastGood/writeLastGood）· `server.ts:217-218`（500 分支）· 规格 §5.2 ⑧b/⑧e。 | 设计 D3/D4 / 规格 §3.3（本片；T12） |
| N90 | **已关闭** | 【新登记（同上）】**拉取图按消费方裁剪（评审 Y6 的台账化）**：relay `trimForRelay` 只保留 IM 四键（`RELAY_IM_KEYS`）—— **SMTP 五键在 relay 进程内即弃、不落盘**（收窄凭据持有面）；落盘**总是**先裁剪（文件不变量「只含四键」不依赖调用方纪律；读侧对「被外力塞入其它键」的文件同样裁剪归一）。renderer 只消费邮件五键（`EMAIL_CONFIG_KEYS`），两处消费面**不相交**（⚙️1 分组）。证据：`config.ts:69-74`、`notify-config.ts`（trimForRelay）· 单测裁剪用例 + 规格 §5.2 ⑧d「`/data` 内容断言（含四键、无 SMTP 子串）」。 | 设计 D3 / 规格 ⚙️9（本片；T12） |
| N91 | **已关闭** | 【新登记（同上）；W2 评审偏离候选①裁决「可留」，条件 = T17 台账登记】**crypto 从 pay 专属提为共享**（新 `sensitive-config/crypto-core.ts`，纯原语零 env）：算法/格式/AAD/前缀/指纹逐字不变；pay 侧 `pay-channel.crypto.ts` 改薄绑定（导出面与行为**零变化**——pay 全量单测回归钉住）；notify 侧同构薄绑定。**导出面 +2 判别类**（`CryptoFormatError`/`CryptoDecryptError`——绑定层据此分流各自逐字文案；core 自身抛错文案只用于排障）。W2 裁决理由：可留。**技术债候选**（出现第三键空间时合并处置）：`createCryptoBinding` 工厂化。证据：T3 `e936a21`；`crypto-core.ts` 头注。 | 设计 D2 / 规格 ⚙️6（本片；T3） |
| N92 | **已关闭** | 【新登记（同上）】**主钥复用 `PAY_CONFIG_ENC_KEY`（Q2-A 裁决的名字债）**：通知键空间**不新增主钥 env** —— 同服务/同 `.env`/同备份伞 ⇒ 域分离实际收益 ≈ 0，而用户少保管一枚密钥（丢钥才是真事故）；代价 = 名字不再空间中性，**登记为债**：未来触发 rename 时改空间中性名（连带备份剥离/恢复手册/判据 d 的同步面在那一轮统一处理）。**等价面**：主钥未设/解密失败 ⇒ 渠道块与通知块**各自独立 fail-closed**、同钥下同时开同时关。证据：裁决在案（开工日 Q2；设计 §1.1/§7）· 备份剥离保持逐字（`backup.sh` 的 `awk '!/^PAY_CONFIG_ENC_KEY=/'` 零改动 —— slice-07.5 判据 d 零改动、验证不红）。 | 设计 D2（Q2-A）/ 规格 ⚙️5（本片） |
| N93 | **已关闭** | 【新登记（同上）；评审 G8 的台账化】**邮件「完整但坏」（值错 / 连不上）不在判据面**：五键全配但值错 ⇒ 无断言面（**今天亦零断言**）—— 本片 conformance 只断言「配置到达 AM」（卷 yml 逐字 + `/api/v2/status` 回显 + amtool 绿），**不做 SMTP 会话级 E2E**（探针 5 已实证 require_tls 语义与今天逐字一致：对无 STARTTLS 端 EHLO→QUIT）。实时信号 = AM 日志 / `alertmanager_notifications_failed_total`（可加规则）；**真人验收覆盖**（触发测试告警收真邮件）。 | 设计 D9⑦ / 规格 §5.2⑧注（本片） |
| N94 | **已关闭** | 【新登记（同上）】**拉取不带 `meta`**（⚙️8 明文登记）：relay/renderer 非 Nest 服务、无 trace 基建 ⇒ 请求帧 `{pattern, data:{pullToken}, id}` 不带 meta（全仓带 meta 的机械闸**扫描面不含 alert-relay** —— 规格 §5.3#8「预期不红；实施期确认」）。判别法：闸扫的是各 Nest 服务的 RPC 发送点；alert-relay 是裸 net 客户端、结构上不在扫描面。证据：`notify-config.ts`（connect 帧）+ 闸单跑绿（T17 复核）。 | 规格 ⚙️8 / §5.3#8（本片；T12） |
| N95 | **已关闭** | 【新登记（同上）】**导入窗口（部署至导入完成数分钟无投递）**：与支付片最大差异 = **有现役值要搬**（服务器 `.env` 九行现有真值）⇒ 新镜像上线到管理页填完之间的数分钟里通道处于「未配置」= **无投递**（窗口内真出告警 = 丢一条，已登记接受）。手顺钉死「**部署后立即导入**」（手册「通知怎么上线（三步）」第 1/2 步）；回滚窗 = 九行 `.env` 保留至验收通过后再删，回滚必须经 `deploy.sh`/`rollback.sh`（评审 G1：手工 `IMAGE_TAG=… up -d` 会拿新 compose（九行已删）**静默裸奔**）。 | 设计 D8/§6-1 / 规格 §7（本片） |
| N96 | **已关闭** | 【新登记（同上）】**命名卷跨 run 残留面（判据收尾已自证 + 登记）**：`alertmanager-live` 是**命名卷**、跨 conformance run 延续 ⇒「崩在 slice-23 ⑦–收尾之间」的轮次可能留下含 `smtp.invalid` 的卷 yml；**下一轮首拉 ≤30s 收敛**（renderer 成功拉到后重渲染覆盖），AM 以其启动**无害**（`smtp.invalid` 只在真发信时失败）。判据收尾按此自证（slice-23 收尾组：九键全 DELETE ⇒ ≤90s 卷 yml 回 baseline 且 reload 成功；T16）。登记口径 = 残留可容忍、自愈有界；**不引入** run 前强制清卷（避免掩盖真实持久化行为）。 | 规格 §5.2 收尾注（本片） |
| N97 | **已关闭** | 【新登记（同上）；W2 偏离候选②裁决「可留」】**`ensureGauge` 注册幂等守卫**：`vi.resetModules()` + 动态 import 的 fresh-module 用例（主钥缺用例）会在**同一** registry 上二次求值 metrics 模块 ⇒ 直呼 `createGauge` 必撞 prom-client「already been registered」硬抛；守卫 =「已注册 ⇒ 复用实例」（同名/同 help/同标签，值仍由 `refreshNotifyGauges` 覆盖）。注册本身仍**只经** shared `createGauge`（registry 同一性纪律不变）；生产路径模块只求值一次、复用分支不可达。W2 裁决理由：可留（纯测试生命周期面，语义等价）。 | 规格 ⚙️17（本片；T5） |
| N98 | **已关闭** | 【新登记（同上）；W2 偏离候选③裁决「可留」，对已上线 pay 文件接触项】**常数时间令牌比对提为 `pullTokenMatches` 两通道共用**：`config.rpc.controller.ts` 的 `payChannelGet` 改为调用共用实现（`sha256` 两侧定长 + `timingSafeEqual`；环境变量名参数化 `'PAY_CHANNEL_PULL_TOKEN' \| 'NOTIFY_CHANNEL_PULL_TOKEN'`；未设 ⇒ 一律拒）；pay 侧行为逐字保持（pay RPC 单测全量回归）。W2 裁决理由：可留（逐字同构第二副本的显式抽取）。 | 规格 §2.5（本片；T7） |
| N99 | **已关闭** | 【新登记（同上）；W2 偏离候选④裁决「条件保留」，条件 = 本行登记】**全键 trim 后空串统一 reason `值不得为空`**：九键预检统一（`EMPTY_REASON` 常量）、host 行第三理由上提为全键预检 —— 与 pay 片「全键先 trim；空串 ⇒ 拒」同形；reason 为常量、**不含输入值**（§2.9 纪律）。 | 规格 §2.4（本片；T4） |
| N100 | **已关闭** | 【新登记（同上）；W2 偏离候选⑤裁决「成立」】**`smtp.port` 前导零不改写 + URL `hint` 读路径现算**：① `^\d{1,5}$` 且数值 1–65535，canonical = **trim 原文数字串**（`0465` 合法且逐字存储 ——「唯一变换 = trim」的推论，不做数值归一）；② `hint` 非存储列：读路径解密后现算（`new URL(value).host` **全等**匹配三平台 allowlist ⇒ `origin`，否则「外部地址」；WHATWG 已小写归一、默认端口被删 ⇒ `:443`/`:80` 形态仍全等命中；显式非默认端口 ⇒ 外部地址）。证据：`notify-channel.validators.ts:87-93,176-184` + 单测（`0465 → 0465`、仿冒五例、端口形态矩阵）。 | 规格 §2.4（本片；T4） |
| N101 | **已关闭** | 【新登记（同上）】**`smtp.host` 正则收紧（规格微审 v1.7）**：旧式 `^[A-Za-z0-9.-]+$` 放行 `...` / `..` / 纯符号 ⇒ **邮件静默死且完整性规则不响**（W3 深扫实证）；收紧为逐标签正则（每标签首尾字母数字、≥1 字母数字、点仅作标签分隔）。证据：`notify-channel.validators.ts:60`（逐字 = §2.4 微审 v1.7 行）+ 单测正反；规格修订记录 v1.7①。 | 规格 §2.4 v1.7（本片；T4） |
| N102 | **已关闭** | 【新登记（同上）】**管理页 503 文案改为显示服务端 message（规格微审 v1.5）**：服务端本就区分两种 503 ——「通知通道密钥存储未启用（缺主钥）」与「密文解密失败（主钥不符或数据损坏）」（§2.9 两文案）—— 页面固定字面会把「密文损坏」误报成「缺主钥」（排障误导）；改「显示服务端 message + 无 message 时回落固定字面」（与 400 同口径）。⚠️ **pay 管理页三处同缺陷仍未修**（见 N114）。证据：`admin/app.js:2171,2311,2332`；规格修订记录 v1.5。 | 规格 §2.8 v1.5（本片；T9） |
| N103 | **已关闭** | 【新登记（同上）；评审 M2 的收口口径】**钉钉组尾完整性提示按缺项数现算（规格微审 v1.7；与设计 D5 冻结文不一致的登记）**：设计 D5（v1.3 冻结）该处文字为固定「缺 1 项」（其「2/2 同理」句的现算意图后由规格 v1.7 正名）；**实现与规格 v1.7 一致**（未就绪（缺 N 项）—— 双缺时显示「缺 2 项」，不误导操作者只补一键）。**不改冻结设计文**（设计层冻结纪律；偏差由此行登记闭合）。证据：`admin/app.js:2210-2213`；规格修订记录 v1.7②。 | 设计 D5 × 规格 §2.8 v1.7（M2；本片 T9） |
| N104 | **已关闭** | 【新登记（同上）；W3 勘误（规格微审 v1.5 同批）】**redact ↔ protocol 密键「同步机械闸」**：`SECRET_KEY_NAME` 的枚举式密键与 protocol 的 `NOTIFY_CHANNEL_SECRET_KEYS`/`PAY_CHANNEL_SECRET_KEYS` 是**双源** —— 未来新增密键只改一源 ⇒ 静默漏脱敏；闸方向 = protocol ⇒ redact（protocol 全量密键逐键必须被 `redactValue` 整值替换为 `[REDACTED]`）；判别力自证 = 探针值「形状规则认不出」+ 先证裸走 `redactText` 不变；空集守卫（防逐键断言静默退化成空转）。反向不可机械枚举（redact 另有段界/通配支，非全来自 protocol 名单）。证据：`redact.test.ts:165-187`。 | 规格 v1.5 / §5.3#11（本片；T10） |
| N105 | **已关闭** | 【新登记（同上）；W3 深扫「登记不改」】**redact 的文本路径对 notify 覆盖面有意不扩（规格微审 v1.7 明文）**：五密键的脱敏走**对象路径**（键名枚举、段界钉死）+ 纪律兜底；自由文本（`redactText`）只认形状 / 通用名键值对，**不为 notify 扩面** —— 与支付片 G1 同姿态（凭据 URL 在纯文本里无上下文可判，扩面只会新增假面）。证据：`redact.ts:94-104` 头注 + 规格修订记录 v1.7 末段。 | 规格 v1.7 / §5.3#11（本片；T10） |
| N106 | **已关闭** | 【新登记（同上）；T13 三条登记之一（均取规格字面）】**两形态 golden = 旧 entrypoint 输出「减机制注释头」**：golden fixture（`am-config-{baseline,full}.yml`）逐字对照旧 entrypoint 拼装的**正文**；`alertmanager.yml.tmpl:1-13` 的机制注释头**不计入**（静态段口径 = `tmpl:14-29`；注释随 T15 删 tmpl 一并退场 —— 注释不是渲染产物）。 | 规格 §3.4（本片；T13） |
| N107 | **已关闭** | 【新登记（同上）；T13 登记之二】**reload 失败重试取「写同名内容幂等」字面**：reload 非 200/异常 ⇒ 文件已新、AM 内存旧 ⇒ `lastReloadOk=false`；下轮以 `h===lastWrittenHash && !lastReloadOk` **重走 4–6 步**（**重写同字节 + 再 reload**；不引入「只重 reload 不重写」的优化分支——重写幂等、无额外面）。证据：`am-renderer.ts`（applyRendered）+ 单测「reload 非 200 ⇒ ERROR + 下轮重走 4–6 重试（写同名内容幂等；文件保持新内容）」。 | 规格 §3.4（本片；T13） |
| N108 | **已关闭** | 【新登记（同上）；T13 登记之三】**重启后首轮重写一次**：状态初值 `lastWrittenHash=null` ⇒ 启动后首个成功 tick **必重走 4–6**（即使内容与卷上已有文件相同）—— 副产品 = **旧形态存量文件自愈迁移**（旧 entrypoint 生成的 yml 在首轮被新 renderer 逐字重写为现行形态）；「文件在场 ⇒ 不落 baseline、绝不降级」的 B1 语义不受影响。证据：`am-renderer.ts`（状态初值段）+ 单测（content-unchanged 不重载发生在**次轮**起）。 | 规格 §3.4（本片；T13） |
| N109 | **已关闭** | 【新登记（同上）；W4 评审 Minor · 规格微审 v1.8①】**⚙️15「exec 三 flag」系陈旧表述 ⇒ 勘误为两 flag**：以 §3.5 代码块逐字为准 —— `exec /bin/alertmanager --config.file=… --storage.path=…`（**两 flag**；不转发 `$@`，O3 照旧）；**实现本就正确**（T15 落地即两 flag），勘误的只是规格里的总量词。证据：`entrypoint.sh`（exec 行）；规格修订记录 v1.8①。 | 规格 ⚙️15 v1.8（本片） |
| N110 | **已关闭** | 【新登记（同上）；W4 评审 Minor + T14 实证】**slice-18 I 组「状态依赖（确定性）」精确化 + 长寿栈 flake 登记**：断言 `runs >= runsBefore + 2`（`slice-18-gold-room.ts:1309`）读的是**进程计数器** —— `runsBefore` 取自重起**前**的旧进程读数、重起后计数归零 ⇒ 在**长寿 dev 栈**上（旧进程已积 31 轮 vs 注入 3s 间隔的 90s 上限 ≈ 28–30 轮）**数学不可满足**；**CI 新栈免疫**（读数小）。判别法 = **先看 runs 累计读数**即知（`runsBefore` 显著大于 ~28 ⇒ 必红，非产品缺陷）；`finally` 兜底重置后**单跑即绿**（T14 实证）。表述从「确定性等待」精确化为「状态依赖（进程计数器）」并注明长寿栈不适用面（规格 v1.8 注记）。 | 规格 v1.8（本片；T14 实证） |
| N111 | **已关闭** | 【新登记（同上）；W4 评审 Minor「留目」】**`conformance-stack.sh` down-rm 名单 +`am-renderer` 无机械判据**：`down` 分支的 `rm -sf` 名单加 `am-renderer`（T15；漏删 ⇒ 下一轮「无残留」判据测到**旧镜像** = 空测——R1209 同族）但**无断言钉住名单完整性**（漏删不红）。留目：若要机械化，方向 = compose 服务全集与 down-rm 名单的集合比对；本片登记不改。证据：`conformance-stack.sh:222`。 | 规格 §5.3#17（本片；T15） |
| N112 | **已关闭** | 【新登记（同上）；缺陷边界登记】**换钥后非密键不可修复（跨片同构缺陷；口径 = 原钥副本）**：`auditOldValue` 对**非密键**解密旧值入审计 ⇒ 主钥**换新**后旧值解密失败 ⇒ 该键的 **set/clear 都被门住 503**（写入 = 修复路径被坏数据门住）；密键不受影响（审计只存指纹、不碰旧值解密面）。⇒ **主钥必须保有原钥匙副本**（备份剥离 ⇒ 副本用户自持）；确需换钥 ⇒ **先手工清行（SQL DELETE）再重填全部值**。**等价面**：pay 侧逐字同构（`pay-channel.service.ts` 同函数形态）；修法（旧值不可解密 ⇒ 降级审计放行）属**未来片「共享通道服务」**，本行登记边界。证据：`notify-channel.service.ts`（auditOldValue 邻域）+ 恢复手册「数据没了怎么办」恢复节（T17 订正）。 | 未来片（共享通道服务）；口径与手册 = 本片 T17 |
| N113 | **已关闭** | 【新登记（同上）；「登记不改」】**存储健康观测缺口**：主钥缺/坏时 ⇒ gauge 仍**数行**（写路径现算只数行不解密 ⇒ 值不随主钥健康变化）、两条完整性规则**不触发**、admin 503，而 relay/renderer 保持 last-good **继续投递**（**配置冻结 ≠ 管道停** —— 这是对的行为，但**没有任何告警**说「凭据存储已坏、配置不再更新」，操作者可能数周不知）。未来片补**存储健康告警**（信号面候选：admin 503 / RPC 10007 频率或启动自检）；**与支付片同缺口**（本片一并登记）。 | 未来片；本片登记（T17） |
| N114 | **已关闭** | 【新登记（同上）】**pay 管理页三处 503 文案同缺陷（未修）**：`admin/app.js:1999,2112,2133`（支付渠道 load / 保存 / 清空）对 503 固定显示「渠道密钥存储未启用（缺主钥）」—— 服务端本就区分「缺主钥」与「密文解密失败」，页面固定字面会把「密文损坏」误报成「缺主钥」（与通知页 **v1.5 修前**同缺陷）。**本片不修 pay**（对已上线 pay 文件的接触面纪律；与「通道视图参数化」重构池合并处置 —— 通知页修复形态可照搬）。 | 未来片（通道视图参数化重构池）；本片登记（T17） |
| N115 | **已关闭** | 【新登记（**节奏/清理旋钮管理化片 · T17 文档面**，2026-10-10）—— 本组 N115–N121 沿用 **N65 口径**：「已关闭」= **已裁决接受 + 已落盘**，不是修好了一个缺陷】**六 env 整体退役（值搬 `CONFIG_KEYS` 第 35–40 键）**：`PAY_SCAN_INTERVAL_MS` / `PAY_RECONCILE_INTERVAL_MS` / `CURRENCY_RECONCILE_INTERVAL_MS` / `RISK_SCAN_INTERVAL_MS` / `RECORDS_CLEANUP_INTERVAL_MS` / `RISK_DEVICES_CLEANUP_INTERVAL_MS` 从 env 面**整体退役** —— 种子 = 各自旧默认（60000 / 86400000 / 3600000×4）⇒ 第 0 天行为零变化；六循环改**排期处现读配置缓存**（下一轮排期即生效，Q3 裁决）。**生产/本机服务器 `.env` 零动作**（六键从未设过）；回滚 = 旧 tag 读 env 恒空 ⇒ 代码默认，与种子逐字同值。 | 规格 ⚙️1/⚙️8 + 设计 D1/D4/D5；T1（`baf6b92`）/T2（`23931ac`） |
| N116 | **已关闭** | 【新登记（同上）】**compose 六行 env 透传删 + 注释改写**：payment 两行（`:366-367`）+ 原注释块改写 · user 三行（`:178`/`:183-184`）+ 注释段重写 · currency 一行（`:321`）—— 即 N63（风控片两行）与 N66（支付片两行）登记过的透传行的最终处置 = **删行退役**（「生产不设 ⇒ 零差异」编排面回归）；保留的「已退役」注释 = 退役登记点（W4 白名单第 4 类）。证据：`docker compose config -q` 绿。 | 规格 ⚙️8.1 + 设计 D5；T10（`f50c0f8`） |
| N117 | **已关闭** | 【新登记（同上）】**conformance 注入链换源（四片 + slice-21 同批）**：slice-15/17/18/20 的 env 注入/空串还原退役 → 管理面 `PUT /api/admin/config/<key>` 注入 + 还原**写知基线值**（pay 两键=2000 / 四键=3600000——**不写现值**，防残留写回，r1 🟠3）+ GET 确认（标准形态组成部分，r2 🔴1(b)）；slice-21 ⓪ 保留归一动作（PUT 两键=2000 + 重建 + 启动行自证）、⑬ env 实读断言 → 启动行 `first round in 2000ms`；slice-20 ④/还原侧启动行断言**逐字不变**（只换通道，字节级自证）。 | 规格 ⚙️9 + 附录 A#2–#5；T12（`4d79424`/`52876f5`/`225ac71`）/T13（`8c8213c`）/T14（`87a839a`）；W5 波审 ✅ |
| N118 | **已关闭** | 【新登记（同上）】**`RETIRED_ENVS` +6（退役的守卫也机械化——N71 先例）**：design-md 机械闸 `RETIRED_ENVS` 追加六条（旧 env 正向断言**翻极性**为「不得在 §2.3」，不直接删旧断言）+ 闸注释更新；J18② it 标题历史枚举补本片名（T17 F6）。 | 规格 ⚙️8.3；T11（`b6c2397`）+ T17（闸标题一行） |
| N119 | **已关闭** | 【新登记（同上）】**slice-22 透传面替换**：⑨ 的 env `pickEnv` 保存两键 + 每次重建随行透传 +「保真断言」退役 → 重建后**启动行自证** `first round in 2000ms`（判据对象「观测路径不被重建破坏」不变；净条数实测回填——删 3 加 3、243 不变）；`ADMIN_PASSWORD` 链逐字保留。 | 规格 ⚙️9 slice-22 行 + 附录 A#6；T15（`6e30fff`） |
| N120 | **已关闭** | 【新登记（同上）】**六循环「首排动作」语义新增（有界等首快照）**：`hasSnapshot()` 快路径**真同步**（同帧解析+打印+排期）／晚到/超时两路 once 闸（先到先赢、后到 no-op、**败方定时器显式清除**——防双排期双链）／`onModuleInit` 同步返回（浮动续体）。⚠️ **残留登记**：等待超时窗口内启动行落缺省值 ⇒ 还原侧判据在该窗内**理论假绿**（缺省=基线值）——判别力前提 = 全序环境 config-service 健康；还原侧 GET 值复核为补偿（r2 🔴1(b)）。 | 规格 ⚙️5 + 设计 D2；T5–T9（`434d455`/`15d22d4`/`33ecae5`/`fe12f19`/`17fb9bf`） |
| N121 | **已关闭** | 【新登记（同上）】**W1-I1 原型链修复**：`parseConfigValue` 新族派发 ✕ `key in INTERVAL_KEYS` ⇒ ✓ `Object.hasOwn(INTERVAL_KEYS, key)` —— `in` 沿原型链命中 `toString` 等继承键名 ⇒ 未知键会误走 `parseIntervalMs`（错误文案漂移）而非「未知配置键」拒绝；W1 评审实测原型链后修复，规格 v1.3 微审同步（`b4fff42`）。 | 规格 v1.3 修订记录 + ⚙️2；T1 修（`d696183`）；W1 评审 I1 |
| N122 | **已关闭** | 【新登记（**广告小片 · T24 文档面**，2026-10-12）—— **本组 N122–N131 沿用 N65 口径**：「已关闭」= **已裁决接受 + 已落盘**，不是修好了一个缺陷（先例 N26/N36/N48/N49/N53）】**旧 `POST /api/wallet/relief`（② 金币场「每日救助」）整体退役 ⇒ `GET /api/wallet/relief`（五步裁决 + 携 claim 五态）**：旧链 = 「看一眼就发」无凭证绑定（可造号滚动铸币，广告设计 r1 阻断②）；新链 = 领取凭证（claim 双键 nonce、TTL 900s 续窗、账本先行/落序钉死）+ **发放唯一入口 = 广告回调**（服务端只问「这凭证是谁的、该发了吗」）。网关旧 `@Post('wallet/relief')` 删除 ⇒ 404（统一信封）、新 `@Get` 携 `whitelistedQueryOf` 白名单（恰 `claim`）；客户端 `rest.claimRelief` 删除、新 `getRelief(claim?)`（`lobby-ux.test.ts` 源码闸盯旧面零命中，含判别力自证）。slice-18 G 组救助四态以此为新驱动原生改写（见 N125）。 | 规格 §2.5/§2.9；T15（`bfd7ffe`）+ T19（`597d585`）+ T22（`95154cd`） |
| N123 | **已关闭** | 【新登记（同上）】**广告回调密钥 = 新增第四键空间 `ad-channel`（照支付第二/通知第三键空间同构四件套）**：表 `ad_channel_config`（迁移 `1795000000000`，DDL 逐字照通知表仅表名；无种子）· 键恰 1 枚（工作名 `ad.callbackSecret`，T0-2 回填可改名）· 专用拉取 RPC `config.adChannel.get`（3106；载荷携令牌 `AD_CHANNEL_PULL_TOKEN`，**双持有** = config-service + currency-service、常数时间比对）· 网关 P-a1/P-a2 仅 `super_admin`（置 P9 前，钉序断言）· 管理页第 12 视图「广告回调」（掩码写：secret 行 `value` 恒 null、只回指纹）· 审计落 `config_changes`（密键 redacted 对象）。**消费侧 = 现拉 + lastGood、无 lastGood ⇒ 回调 5xx（瞬态可重投）**——与支付「从未成功 ⇒ 视同未配置」的一处**规格点名差异**（密钥缺失不得伪装成「没有配置」）。主钥**复用** `PAY_CONFIG_ENC_KEY`（无新主钥键）；**不加**键空间 gauge/metric（运维信号由 `relief_callback_total` 承担——登记）。结构上不进广播快照（`platform_config` 41 键面零改动）。 | 规格 §2.3/§7（本片）；T4（`ee7f35c`）/T5（`4e46b79`）/T6（`430e0db`）/T7（`bf664fa`）/T8（`a73d586`）/T9（`6d56ee0`） |
| N124 | **已关闭** | 【新登记（同上）】**Caddyfile 新增 `handle /ad/notify/*` → `currency-service:3004`（本仓第二条回调公开面）**：插入位在 catch-all `handle {` **之前**、`/pay/notify/*` 块之后（与 `/pay`、`/grafana`、`/admin` 同规矩）；广告回调**不经网关**（唯一信任入口 = 验签，照支付先例）。真栈自证：重建前旧 edge ⇒ **404**；重建后 `POST https://localhost:8443/ad/notify/uniad` ⇒ **415**（= 已达 currency-service 内容类型闸、非 404；响应带 Express/X-Trace-Id）、`/pay/notify/alipay` 对照仍 415、静态站 200；镜像内 Caddyfile 与仓库文件 diff 空（烤入实证）。⚠️ **Caddyfile 烤进边缘镜像（`Dockerfile.edge`）⇒ 每次改动必 rebuild**（`docker compose build edge` + `EDGE_HTTP_PORT=8080 EDGE_HTTPS_PORT=8443 docker compose --profile edge up -d --no-deps --wait edge`；裸 `up -d` 掉回 80/443——环境纪律第 18 条）；手顺已入手册「广告怎么开通」节。 | 规格 §2.8；T17（`f6a32e4`）+ T24 手册节（本行同批） |
| N125 | **已关闭** | 【新登记（同上）】**slice-18 G 组救助四态原位改写（H 组逐字不动、数据源原位承接）**：驱动由旧 POST 换为新链（GET 裁决 + 本地签名回调样本，夹具与 slice-24 同源）；四态确定性构造 `granted`=正路 / `replayed`=先 GET 签发、RPC 预置同锚流水（`relief:<userId>:<D>`）、再投回调（**账本先行**判重放） / `rejected×2`=中途切开关·中途充值后回调；追加覆盖「GET 已领优先于余额闸」。⚠️ 旧注释「扣回后再领 ⇒ replayed」在新链**不可达**（今日已发闸挡第二张凭证，r4 🟠-1 删正）。断言 11 → **28**（floor 132 → **149** 静态回填、只升不降；T0-2 相位红点实测 = 前段 **93 断言全过**、红点恰在 G 首个签名依赖步——判据面实证）。 | 规格 §5.2 改写契约；T22（`95154cd`）；baselines 校正归 T25/CI 权威轮 |
| N126 | **已关闭** | 【新登记（同上）】**客户端激励层「`error` 与 `unavailable` 同文案同语义」= 规格冻结后补充登记**：`playRewardedAd` 结果四分支 —— `closed` ⇒「完整观看才能领取」；`unavailable` / `error` ⇒ **同文案**「暂时没有可播放的广告，稍后再试」、**都零轮询、不发放**（无独立错误文案 / 独立处置路径）。理由：用户视角二者同为「现在播不出来」，细分只会把 SDK 内部差异暴露给玩家。头注已标记「规格冻结后补充登记」；本行即该登记的落盘。 | T19 报告 §1/§3（实现 `lobby.vue` / `net/ads.ts`，`597d585`）；规格冻结后补充登记 |
| N127 | **已关闭** | 【新登记（同上）】**T14 订正①：`processCallback({headers, rawBody})` 入参形态（简报 Interfaces 速记面订正）**：简报写 `{ extra, transId }`，但冻结验签契约是 `verify({headers, rawBody})`（形状解析唯一实现点 = `extractCallbackFields`），`extra`/`transId` 是**验签产物**、无法驱动验签；同任务「Consumes: T13 verifier」亦明确验签在链内 ⇒ 实现取**原始请求**入参、`extra`/`transId` 由验签产出。四值域（`granted`/`replayed`/`rejected`→200、`transient`→5xx）与计数六路径**逐字未动**；「claim 无效」按线上编码折入 `success-terminal`（监控桶在链内单计 `claim_invalid`——未发明第五形态）。**方案 / 计数 / 词面零变化**。 | T14（`b7b9c72`；审查已背书） |
| N128 | **已关闭** | 【新登记（同上）】**T14 订正②：`AdChannelConfigService` 传输面自选（专用 RPC 代理 + 1000ms 桥）**：照支付「同文件 `ConfigClient` 第二方法」的忠实克隆需改 `config/config.client.ts` + `config.module.ts`，而 T14 提交面显式不含这两文件 ⇒ 取 `AppModule` 注册的专用代理 `AD_CHANNEL_RPC_PROXY` **自带传输桥**（照 `payment-service/config/config.client.ts:205-229` 手工订阅桥：timer 先武装后 subscribe / 首个 next 即结果 / 超时退订不重试 / 载荷 `{pullToken, ...metaFromTrace()}`；1000ms 照 `PAY_CHANNEL_CLIENT_TIMEOUT_MS` 先例）。代价 = currency 侧多一条 config-service TCP 边（与快照边 3s 语义本就不同——各自一条边是有意形态）。**后续统一时消重**（adChannel 并入共享传输并处置桥的第三份拷贝）。 | T14（`b7b9c72`；审查裁定「不越改动面的唯一形态，可接受」）；消重入池 |
| N129 | **已关闭** | 【新登记（同上）】**规格「实现期勘误 ①」—— `setGlobalPrefix` exclude 的参数化形态订正（RouteInfo 形态）**：规格 §2.4 挂载三件套第二件原写 literal `exclude: [AD_NOTIFY_PATH]` 与参数化路由 `@All('ad/notify/:provider')` 组合 —— **真 Nest 管线实测不可工作**（exclude 拿整条路由模式串做 regex exec，literal 排除不掉 `:provider` 模式 ⇒ 公开路径 404；且简报探针「不得 401」会被 404 **假通过**）。T11 停手实跑发现 → 控制者裁 **B**（保渠道段预留 intent）⇒ 落 `exclude: [{ path: AD_NOTIFY_ROUTE, method: RequestMethod.ALL }]`（新增常量 `AD_NOTIFY_ROUTE = 'ad/notify/:provider'`）；**第三件豁免不变**（`[...DEFAULT_EXEMPT_PATHS, AD_NOTIFY_PATH]` 单常量 literal 对钉）。契约面零变更（仅 exclude 语法）；判据面增补「公开路径不得 404」反例钉。 | 规格修订记录「实现期勘误 ①（2026-10-12，T11 停手实跑发现）」；T11（`8efc3f8`）+ 勘误规格（`c6f9bb5`） |
| N130 | **已关闭** | 【新登记（同上）】**安全扫描规格 v3.6 补登记（T17 两条顺入 + 计数 6→8 订正）**：T17 两条（#6 `notify-channel` 族、#7 `(pay|ad)-channel` 族扩面——广告侧依据 = `tools/conformance/fixtures/ad-callback/` 的 `callback-private.pem` 为 `private-key` 命中源，**测试密钥对**、**不建 stub 容器**【ads 无出站调用】；且 `ad-channel.{controller,crypto,service}.test.ts` 复现 ⚙️13 dev 主钥字面量）在 T17 时未入 v3.6 序列（基数 5→7 的 +2 缺失）——T20 审查 I1 抓出 ⇒ `e3a4089` 以**补登记句**（v3.6 表后 `>` 行）承载 + 计数链订正（标题行/表行 1/C6 行「恰好 6→8」「计数 7→8」逐字对齐；`slice-07.4-pipeline.ts:633` 计数 pin 6→8 + 第 8 条 path 字面量逐字 pin 补齐）。 | 广告规格 §5.4；T20（`76e700d` + `e3a4089`）；规格 `2026-10-02-security-scan-spec.md` §0 v3.6 补登记句 |
| N131 | **已关闭** | 【新登记（同上）】**单连接 WATCH 交错退化 —— 接纳 + 注册（控制者裁定）**：claim 条件删 / 条件写（`conditionalDelIdx` / `markDone`）用 `WATCH → GET → MULTI…EXEC`；而 **ioredis 的 WATCH 是连接级**、`redis.module` 为单连接 ⇒ 同实例并发交错时事务可能基于**他方已改**的键提交 ⇒ 条件删退化为**非条件删**（后果：同用户瞬时双凭证 + 记录 A 失索引；窗口 = 记录/索引两 SET 非同瞬的亚毫秒~毫秒级错位，负载下可达）。**金钱面安全**：发放由 `actionId` 台账幂等独占（双凭证首投照发、再投 `replayed`），且有界（新签路径 NX/补偿自愈）⇒ **裁「接纳 + 注册」**：T21 slice-24 ⑨/⑩ 增设「同实例并发请求面」判定项 + 本行登记。后续若替换为 Lua 等价物（规格允许），改动点集中 `conditionalDelIdx` / `markDone` 两处。 | 规格 v1.2 裁决面；T12（`29fd97a`）；T21 判定项（`c047d70`）；控制者裁定 |

---

## 2. 按切片的待办清单（**下一个开工的人看这节**）

> **编号说明**：7.1 / 7.2 是**切片 7 的补片**（切片 7 已合并，但它们发现得太晚）。
> 本节按**建议执行顺序**排列，不按编号大小。目前建议：
> **7.2（安全收口，P0/P1 已完成）→ 切片 8（叫抢，已完成）→ 7.1（room-service 收尾，已完成）
> → 7.2 完整片（已完成）→ 切片 9（已完成）→ 切片 10（结算，已完成）→ 切片 11（§9 机器人系统，**进行中**）**。
> ⇒ 切片 11 收口后，剩余工作只有 **独立小片 P3（工程）** 与 **P4（N20：§4.2 的 TCP RPC 迁移）**。

### 切片 8（叫抢地主）— 后端 + 前端 + conformance

**状态：✅ 已完成并门禁通过（master `ef7c89c`）。** 计划：`2026-09-15-slice-08-bidding.md`（裁决 R101–R123）。

| 项 | 内容 | 结果 |
|---|---|---|
| C4 | 流局**重新发牌** | ✅ `resetBidding()` 复用 `dealCards()`（`57ad8ca`） |
| **C15** | **底牌并入地主手牌 + 删补偿（三处同片同改）** | ✅ `57ad8ca` + `c68a5d8` + `dbd5a10`；**另修第四处连带** `computePlayedCards()` 的双重扣减（R116，`ef7c89c`） |
| C23 | `bidMultiplier` 上限 `24` → **8** | ✅ 导出 `BID_MULTIPLIER_CAP = 8`（`57ad8ca`） |
| C24 | `resetBidding` **双重推进** `currentBidder` | ✅ 改为覆盖为 0，推进点只剩 `handleBid`（`57ad8ca`）<br>🔴 **2026-09-30 片① 重新裁决**：R104（`resetBidding` 无条件置 0）**作废** —— 起始座位改为随机（规格 `2026-09-30-bidding-rules-design.md` §5.1）。下一个读到这里的人：**随机座位是规格要求的，不是 bug，不要「修」回去。** |
| C22① | 超时动作抛错后**重挂计时器 + 不吞错** | ✅ `877d780`（§9.1 的「首出超时打最小单张」仍留切片 9） |
| 前端 | 叫抢 UI 读 `bidPhase.currentBidder` | ✅ `f529274`：四个稳定 class（`.table__bid-grab` 等）+ 5 条用例（含变异 A/B 自证判别力） |
| conformance | 1 抢 + 2 不抢 → 地主正确、倍数正确 | ✅ `slice-08` **55 项**（`f1a5d10`） |

> **执行期为计划补的三条硬知识**（细节见计划文件的「执行期裁决」）：
> ① **C15 的漏改抓不住**：旧补偿在 `hand.push` 后重算 `cardCounts` ⇒ `validate.ts:100` 被**人为**满足，
> 既有用例一条也抓不到 23 张；「三处同改」在门禁里**只由新增用例守着**（R118）。
> ② **no-op 变异实例**：为 R116 写的前两条断言对双重扣减**恒等**（底牌值的计数已被扣到 0），
> 真正有分歧的输入是「某个底牌值在地主手里只剩底牌自身的份数」（R117）。
> ③ **`GameService.timers` 从不自我清理** ⇒ `timers.has()` 不能当「有活动计时器」用（R119，**未修**，建议立条）。

### 独立小片 7.2 —— 安全收口

**状态：✅ 完整片已完成并门禁通过（切片 7.2，master `0617152`）** —— P0（`?seat=` 通道）+ P1（下游身份边界）+ **本片（S4/S5/S6/S7/A6 + N5/N6 + R98 + N10/N11）**。计划 `2026-09-15-slice-07.2-security-hardening.md`（裁决 **R135–R156**）。
>
> **关闭**：**S4 / S5 / S6 / S7 / A6 / N5 / N6 / N10 / N11**（§1.3/§1.4/§1.5 逐条有据）；**A7 收窄为「部分关闭」**（网关侧超时 + `10007`/503 + `acquireBot` 的 3s 已完成；剩 `game.client.ts`→`HttpService` 与全链路重试，归切片 11）。**新增编号 N12–N15**（仍开放，均不在 §A.3 范围）。
>
> **新增的机械闸（本片的核心交付，不只是「改了」）**：`outbound-timeout.gate.test.ts`（`packages/*/src` 每处出站调用必须带超时，探测正则同时匹配裸 `fetch(` 与注入式 `fetchImpl(`）、`no-raw-console.test.ts`（`console.*` 只许出现在五个 `main.ts`，**先剥注释再判定**）、`no-session-boundary.test.ts`（robot-service 不得再接收整份 `GameSession`，带正对照）、`scripts/ledger-counts.mjs`（§0 与 §1.x 逐区对账）。
>
> 下表保留为「本片在范围上的记录」；逐条判定与证据见 §1.3/§1.4/§1.5。

> **开工前必读**：`agent-briefs.md` 的「交接现状 / 切片 7.1 门禁实测 / 已知环境事实 / 通用教训」
> + `2026-09-13-parallel-dev.md` 的进度块。**R98 是本片的核心闸门**，不是可选项。
> ⚠️ 本片会动 `docker-compose.yml`（R98：不发布 3001–3005，或去掉 `INTERNAL_SERVICE_TOKEN` 的默认值）
> —— 这会与 conformance 的**直连**断言冲突（`slice-07.2-boundary`／`slice-07.1` 都要直连 3002 造并发），
> 落地时必须同步改断言口径（N4/N7 修好后可改成「直连无内部 token → 401」）。

| 项 | 内容 | 依据 |
|---|---|---|
| **S2 + S8 + N3** | ① 网关对**路径参数**做 `encodeURIComponent`（堵 `%3F` 查询走私）；② `GET /api/games/:roomCode`（对外 `game.view`）的座位**只从 `X-User-Id` 映射**，不接受 query/param 指定座位；③ §5.3 的越权防护落到 `view` 上 | §6.4 / §5.3 |
| **N4 + N5** | 下游的 `view` / `action` / `rooms` / `POST /api/games` 全部校验 `X-Internal-Token`（§5.2 规则 3；当前**只有 game 的 `snapshot` 校验**） | §5.2 / §4.1 |
| **S4** | `POST /api/robots/move` 不再接受客户端传来的整份 `session`：改为内部调用 + 内部 token 校验（与切片 11 的 `robot.decide` 一起定形，避免改两遍） | §9.5 / §4.2 |
| **S5** | 出站 `bot-` 前缀清零：删掉 A6 的 web 页；`POST /api/robots/create` 的响应不得含 `bot-` id（或该路由不对客户端开放） | §9.1 / §9.8 |
| **S6** | §5.4 剩下两半：HTTP 侧限流（`ratelimit:http:*`）+ 单 IP 的 WS **连接**维度（已有：WS 消息 20/5s） | §5.4 |
| **S7** | §5.5 日志脱敏：至少覆盖手牌 / 令牌 / 手机号 | §5.5 |
| **A6** | 删除 `web/index.html`（连同 `Dockerfile.api-gateway` 的 `COPY web` 与 `/` 路由）—— §1.4 明说它违反 §12 的部分**必须删除** | §12.5 / §1.4 |
| **A7（gateway 侧）** | gateway → 四个服务加超时与 `10007` 映射 | §4.3 |
| conformance | ① 用**非本房** token 请求 `GET /api/games/<code>%3Fseat=1` → 403 或仅本方手牌；② 直连 3003 的 `POST /api/games` 无内部 token → 拒绝；③ `POST /api/robots/move` 带客户端 `session` → 拒绝 | — |

> **「7.2 是否插在切片 8 之前」已结案**：当时只插了 P0/P1（因为 S2/S8 是一条**今天就能用**的他人手牌泄漏），
> 剩余部分推迟到切片 8 之后 —— 本表在切片 8 的计划里**显式记过这条敞口**，没有默认遗忘。
> 现在它是**下一片**（见上方状态行）。

> ⚠️ **P0+P1 之后仍不可部署（R98，conformance 实测）**：N4/N7 的关闭**只对**
> 「**不发布下游端口**（3001–3005）+ **显式配置 `INTERNAL_SERVICE_TOKEN`**」的部署成立。
> 当前 `docker-compose.yml` 两者都不满足：端口全发布、默认 token 是**仓库里公开的常量**
> ⇒ 用默认值部署的环境里，`curl -H 'x-internal-token: dev-internal-token-change-in-production'
> -H 'x-user-id: <victim>' localhost:3003/api/games/<code>` 仍可完全冒充
> （`slice-07.2-boundary` 第 4 步恰好**证明**它返回 200 —— 该步是「内部路径仍可用」的正对照）。
> 7.2 完整片必须落地其一：① 生产编排不发布 3001–3005；② 去掉默认值、未配置即 fail-closed。
> **在此之前 §A.3 未过。**
>
> 另一处已核查不必担心的点：`app.use()` 的内部 token 中间件**不会**打断 WS 握手 ——
> engine.io 6.6.10 的 `attach()` 会 `removeAllListeners("request")` 后按路径自行分发，
> `/socket.io/` 由它接管、**不经过 Express 中间件**（R97）。

> ⚠️ **P0 是必要但不充分的（conformance 实测结论，务必转达下一个开工的人）**：
> P0 关掉的是**公开路径**（经网关的 `%3F` 走私 + `?seat=` 覆盖）。但 **N4/N7 仍开着**：
> 直连 3001–3005（compose **发布了这些端口**）+ 任意 `x-user-id` ⇒ 不但能读任意玩家手牌，
> 还能**代其出牌**（完全冒充）。所以：
> ① **P0 之后仍不可对外部署**（§A.3）；
> ② 过渡期内若要在共享/公网环境跑，**至少**不要再发布 3001–3005（只留 3000）——
>   但这与 conformance 的 S8 直连断言冲突（`slice-07.2-security` 的第 5 步需要宿主机能访问 3003），
>   届时该断言要改成「无内部 token 直连 → 401」（N4/N7 修好后即可这样断言，且**不必**再暴露端口）。
> ③ N4+N7 才是真正的边界，**建议在 7.2 完整片里作为第一个任务**。

### 独立小片 7.1（room-service 收尾）— 后端 + conformance，无前端

**状态：✅ 已完成并门禁通过（master `9eb410c` + `8496ab8`）。** 计划：`2026-09-15-slice-07.1-room-atomic-seating.md`（裁决 **R124–R134**）。

| 项 | 内容 | 结果 |
|---|---|---|
| **C11** | 原子入座：`room:{code}:seats` Hash（§10.1）+ `HSETNX` 占座（§10.2）+ `Room.players: Seat[]`（§3.1）。**注意 §9.6 第 3 条**：该 Hash 的 `Seat.userId` 对机器人应当是 `displayId`（Task 11 提供），7.1 只负责形状与原子性，不要在这里生成机器人 ID | ✅ `rooms.seats.ts`（`claimSeat`/`readSeats`）+ `rooms.service.ts` 三处入口全走它；`room:{code}` JSON 只存元数据；**R125**：字段名就是座位号 ⇒ `HLEN ≤ maxPlayers` 结构性成立，不需要「先读人数再写」 |
| **E10** | `MatchService.startGame` 改用注入的 `HttpService`（或注入 `fetchImpl`），并在测试里全局 stub `fetch` —— 目前 5 条用例真实发网络请求 | ✅ `0f98391`：`HttpService` + `timeout: 3000`；测试装「`fetch` 抛错」探针 + 源码机械闸；RED = `Number of calls: 1`（旧实现真的出网） |
| **N8** | `generateCode()` 空串兜底（`padEnd(6,'0')`） | ✅ `58aa73f`：计划初稿**漏抄**了这条，执行期由后端 agent 对照本表查出（R133） |
| conformance | 并发 `join` 不丢人/不超员（第 4 人 `12002`）；`seats` 形状用状态化替身做单测 | ✅ `slice-07.1` **28 项**（六组：幂等/满座/**20 路预热并发**/落败者 12004/WS 座位 {0,1,2}/不超员对照）+ `rooms.service.test.ts` 27 条（状态化假 Redis） |

> **执行期为计划补的三条硬知识**（细节见计划文件的「执行期裁决」）：
> ① **R132 —— 并发复现竞态必须先预热连接**：旧实现的丢更新窗口只在「N 条连接已就绪、N 个请求同 tick 写出」
> 时打开；用 `fetch` 冷连接发 20 路会被 TCP accept **串行化**，旧实现**意外正确**（`ok=3/playerCount=3`）
> ⇒ 用例假绿。已改为显式 `node:http` keep-alive 池（预热 `BURST+4` 条，且**预热与 burst 必须同一 agent**），
> 修正后在同一未修镜像上第 ③ 组复现 RED（`期望 3，实际 20`）。
> ② **「不丢人」与「不超员」是两个不变量**：`playerCount` 只能证不超员（旧实现实测 `ok=4/playerCount=3`），
> **`并发成功路数 === 3` 才是「不丢人」的唯一判据**。
> ③ **假 Redis 比真 Redis 宽容 = 静默假绿**：`fake-redis.ts` 的 `del` 只删 String 键（`exists`/`ttl` 不认 ZSet）
> ⇒ 已按真实语义补齐（`58aa73f` + 合并后 `8496ab8`），并各补「旧实现会红」的用例。

### 切片 9（出牌轮转）— 后端 + 前端 + conformance

**状态：✅ 已完成并门禁通过**（后端 `4b8974b`/`bab2c26`/`2cff749`/`9e7c85b`/`1b0548a` + 合并 `0487543`；前端 `00f00c5`/`32e7e09`/`db8b698` + 合并 `c0469e7`；conformance `e81c84f`/`eee42d4`/`6f70ab0`/`cb2b208`）。
计划：`2026-09-15-slice-09-play-rotation.md`（裁决 **R157–R171** + 执行期 **R172–R181**）。

| 项 | 内容 | 结果 |
|---|---|---|
| C5 | 最后出牌者超时**不能** `handlePass`，应打最小单张（§9.1）；抛错必须重挂计时器 | **部分关闭**（`9e7c85b`）：可执行半边已落；§9.1 ①②③ 归切片 11 |
| C16 | 农民胜利条件 `every` → `some` | ✅ 关闭（`2cff749`）：并**删掉 `settle.ts` 的重复实现**（唯一真源） |
| C18 | 过牌前置 `lastPlayedHand !== null` | ✅ 关闭（`bab2c26`）：+ `assertPlayInvariants`（§6.3 不变式 1–3） |
| C19 | 牌值单一口径（进判定前一律还原为内部 Rank） | ✅ 关闭（`4b8974b`）：判据「同点数的 2 不能压过 2」 |
| C20 | `lastPlayedHand.length` 的**单位** | ✅ 关闭（`4b8974b`）：形状直接复用契约类型；`length` 按 §4.1 单位 |
| C6 + N2 | 规则引擎错误映射可枚举 + 「所有 throw 都有映射」的机械测试 | **N2 ✅ 关闭 / C6 部分关闭**（`1b0548a`）：映射表 + 覆盖闸/规格闸 + 探针判别力；`HandType.Invalid` 启用归切片 11 |
| 前端 | 选牌/出牌/过牌 + 倒计时（`turnDeadlineAt`） | ✅（`00f00c5`/`32e7e09`/`db8b698`）：含 **N18**（选中态按牌实例）与 **N15 前端半边** |
| conformance | 一局打到分出胜负、无卡死 | ✅ `slice-09` **155 项 / 26.1s**（场景 A 地主 20 墩胜 · 场景 B 农民胜=C16 判据 · 场景 C 首出过牌 13001+C19 口径） |

> **切片 9 的测试连带要求**（原写「必须同步修改锁定了错误行为的三个既有用例」）：实际改到 6 个文件
> —— `play.test.ts`（`handlePass` 夹具 + 把恒真的 farmer 用例改成「只有一名农民为空」）、`settle.test.ts`（纯新增一条）、
> `view.builder.test.ts`（契约形状 + 连对 `length=3`）、`game.service.test.ts`（N16 两行互换）、`game.timer.test.ts`（重写 3 条）、
> `bot.player.test.ts`（夹具形状）。⚠️ **`settle.test.ts:35` 的加法倍数一行都没动**（那是 C1 / 切片 10）—— 但它里面那条
> 「两名农民都为空」的旧用例**恒真无判别力**，切片 10 复核。

> **门禁实测（master `cb2b208`，全部 `--force`、0 cached）**：
> `turbo run test lint --force` ✅ **29/29**（`protocol` 39 · `shared` **127** · `game-service` **73** · `robot-service` 15 ·
> `room-service` 157 · `api-gateway` 106 · `user-service` 29 · `client` **154**(+2 skipped)）；
> `turbo run build --force` ✅ **10/10**；
> 镜像重建 `DOCKER_BUILDKIT=0 docker compose build && up -d`（8 容器 healthy）后：
> `slice-09` ✅ **155/26.1s** · `slice-08` ✅ 55/6.9s · `slice-07.2-hardening` ✅ 53/15.5s · `slice-07.2-deploy` ✅ 22/9.6s ·
> `slice-07.2-boundary` ✅ 70/5.2s · `slice-07.2-security` ✅ 40/4.9s · `slice-07.1` ✅ 28/2.0s · `slice-07` ✅ 39/33.4s ·
> `slice-06` ✅ 249/0.4s · `slice-05` ✅ 29/56.0s（**10/10 全绿**）。
> ⇒ **关闭：C16 / C18 / C19 / C20 / N2 / N16 / N18**；**部分关闭：C5（→切片 11）/ C6（→切片 11）/ N15（→独立小片 P3）**；
> 新增 **N17**（→切片 10）；**N1 的后果被实测校正为「`game.settlement` 整条被网关拦掉」**（→切片 10，本片刻意不修）。

### 切片 10（结算）— 后端 + 前端 + conformance

**状态：✅ 已完成并门禁通过**（后端 `9f4d69f`/`e773637`/`5a3a1e0` + 合并 `e37ee24`；前端 `e9f1017`/`220d416` + 合并 `1395b71`；conformance `c78f14f`/`4ad2715`；协调者 `a2dde40`（mock 第二真源）/ `d32a6cc`（纯格式））。
计划：`2026-09-15-slice-10-settlement.md`（裁决 **R182–R193**）。

| 项 | 内容 | 结果 |
|---|---|---|
| C1 | 倍数加法 → **乘法**（§8.2） | ✅ 关闭（`e773637`）：`bidMultiplier × 2^bombCount × 春天倍数`；单测 `expected 3 to be 4` 是修前 RED |
| C2 | 座位语义：`landlordSeat` 单数用**座位号**；删 `landlordSeats` | ✅ 关闭（`e773637`）：内部同名不同形接口整段删除；变异探针实测 `indexOf` 版本 `expected 2 to be 1` |
| C3 | 春天 / 反春（§8.3） | ✅ 关闭（`e773637`）：`resolveSpring()` 两条；conformance 两条在线路径（A 春天 / B 反春） |
| C26 | `settle.ts` 硬编码 `100` → `session.baseScore` | ✅ 关闭（`9f4d69f`+`e773637`）：字段上移到 `shared` 并必填；`match.service` 传 `room.baseScore` |
| **N1** | 结算载荷**逐字段**等于契约 `SettlementResult`；根因一处对齐 | ✅ 关闭（`e773637`）：内部类型直接 re-export 契约类型；`slice-09` 的 5 条断言已恢复（`4ad2715`，155 → 160 项）；网关 `Blocked outbound game.settlement` **0 条** |
| 前端 | 结算页（`winner`/`spring`/`multiplier`/`baseScore`/座位/分差） | ✅（`e9f1017`/`220d416`）：`Settlement.vue` 纯展示**零计算**（F02/M09），9 个稳定 class；`spring` 三态文案；M07 双向判据 |
| **N17** | 局终下发 `state='ended'` 视图 | ✅ 关闭（`5a3a1e0`）：`finishTransition` 先发 ended 视图再发 `game.ended`；room-service 终局不发 `current_turn`；覆盖度硬断言 20/16（旧 19/15） |
| conformance | 分数守恒 + 载荷字段集**恰好 9** | ✅ `slice-10` **185 项 / 21.0s**（新增）：三家都收到结算、字段集多/少一个都红、守恒、两条春天路径、N17 三项、覆盖度 20/16 |

> **本片的四条执行期裁决（编号接 R193，细节见计划文件）**：
> ① **`rule-error.mapping.ts` 被 N2 的覆盖闸拦下后同步登记** —— `settle.ts` 新增的 `throw new Error('No landlord in session')`
> 让覆盖闸红（`ddz/settle.ts 的 throw「No landlord in session」没有任何映射`），处置是补一行 `/no landlord in session/i → ILLEGAL_ACTION`
> （basis：内部前置、不可达，与既有 `Game not finished` 同族），**未新增任何错误码**。这是那张闸按设计工作，不是缺陷。
> ② **`observedB` 的口径 = 16 = B4 的 16 个首出墩**（不含「压过那一手」跟牌），与 `slice-09` 的 `farmerTricks = 16` 同口径。
> ③ **前端 `source-boundary.test.ts` +5 行**（把新组件纳入「扫描器确实读到了文件」的自证）**批准**，且 agent 用变异探针自证判别力
> （临时塞 `computeMultiplier` ⇒ 闸红）。
> ④ **mock-server 是结算的第二真源**：它的倍数也是加法（`bombCount + 1`）且丢掉叫抢倍数 ⇒ 协调者同片改为
> `bidMultiplier × 2^bombCount`，并用「两炸 ⇒ 8（旧 3）」这条**判别性**用例钉住（R192）。
> ⑤ **`packages/shared/src/ddz/settle.test.ts` 那条「两名农民手牌都为空」的恒真用例复核结论**：它**已由切片 9 改写**（现为
> 「只有一名农民为空」），本片重写该文件时保留了判别形态 —— 若实现退回 `farmers.every(...)`，`settleGame` 会抛
> `Game not finished` ⇒ 该用例必红（R191 的复核要求已闭环）。


### 切片 11 / Task 11（§9 机器人系统）

**状态：✅ 已完成并门禁通过**（后端 `11c42b6`/`32b1347`/`0b33f2d`/`a0ebda6`/`ff27af0`/`0b0380c`/`eafaff0`/`cb3a1da`/`d511fda` + 合并 `ed33156`；conformance `9865efa`/`e056c6d`；协调者 `8d35ad2`/`76f47be`/`aa07291`/`f1ae35f`/`d444d66` + 门禁期修复 `ed33156` 后的 `ws.module`/`robot.pool`/`robot.controller`/两张源码闸）。计划：`2026-09-15-slice-11-robot-system.md`（裁决 **R200–R217**）。

| 项 | 内容 | 结果 |
|---|---|---|
| C7 残留 | `getAllCards()` 硬编码 17/20/30 → 走 `codec.ts` | ✅ 关闭（`a0ebda6`）：三个伪造/硬编码函数删除，并加「不得复活」机械断言 |
| C8 | `computePlayedCards()` 特征伪造 → 真实特征 | ✅ 关闭（`0b33f2d`）：`actionLog` + `buildPublicFeatures()` 唯一投影；协调者探针 7/7（含反向判据） |
| C9 | DouZero 失败 → 回退规则引擎 | ✅ 关闭（`a0ebda6`）：抛错/超时/非法 ⇒ 规则引擎；空数组 = 显式 pass |
| **E4** | `autoplay` 补满 14 型 + `Invalid` 返回最小单张 + 面对王炸不返回炸弹 + 接上调用方 | ✅ 关闭（`11c42b6`+`32b1347`）：属性测试 14 型 × 800 手牌 = 2937 样本 0 违例；**协调者找出并修掉飞机带单的形态缺陷** |
| E9 | §9.2 `displayId` + §9.6 第 4 条 `botId` 透传 + 池闭环 | ✅ 关闭（`ff27af0`/`0b0380c`）：直连实测 `p_<8位>` / 幂等 / `ZCARD 0→2` / `roomCode` 清空 |
| §9.4 | 回合驱动（服务端）+ 思考延迟 | ✅（`eafaff0`）：可注入延迟 + 同房间串行 + 非法⇒回退规则引擎；conformance `drive/play/finish` 三组在线判据 |
| C5/C6 剩余半边 | §9.1 ①②③ / `HandType.Invalid` 启用 | ✅ 关闭（`32b1347` / `11c42b6`，见 §1.1） |
| A7④⑤ | `game.client` → `HttpService`；全链路重试 1 次 | ✅ 关闭（`cb3a1da`，见 §1.4） |
| conformance | `slice-11` 六组（驱动/出牌/收束/§9.8/池/幂等） | ✅ **44 项 / 93.4s**（新增）；`slice-07` 39（补位回归）· `slice-07.2-hardening` **54**（+1 判据 A′） |

> **本片的执行期裁决（R200–R217，细节见计划文件）**：**R200**（用户裁决）TCP RPC 迁移不在本片 → 新登记 **N20** → P4；
> **R201**（用户裁决）池闭环在本片，且键形状**逐字照 §10.1**（**ZSET**，`member=botId`、`score=idleSince` —— 协调者初稿写成 Set，自查后修正）；
> **R204 修正**：C5 的收口是**逐字实现玩法 §9.1 四步**（协调者初稿写「能过牌就过牌」，等于 C5 永远关不掉）；
> **R214**：conformance 第 1/3 组的判据按真实座位（单人补位必坐 seat 0）与「首出不能过牌」收窄；
> **R215**：`RobotDecideResponse.kind` 在**叫抢阶段**约定 `play=抢 / pass=不抢`（写进契约注释，不新增字段）；
> **R216/R217**：门禁期两处**只有容器能抓到**的 DI 缺陷 —— ① `GAME_CLIENT` 的 `useClass` 会去解析带默认值的 `options` 参数 ⇒ 改 `useFactory`；
> ② `RobotPool` **缺 `@Injectable()`**（Nest 无参构造 ⇒ `this.redis === undefined` ⇒ `/api/robots/acquire` 500）⇒ 补装饰器 + Redis 值导入 + `clock` 标 `@Optional()`。
> **两次「判据钉住实现形态」的修复**：A7④ 把 `game.client.ts` 从 `fetch` 改成注入式 `HttpService` 后，`api-gateway/test/outbound-timeout.gate.test.ts`
> 与 conformance `slice-07.2-hardening` 第 9 步的**指名正对照必然失效** ⇒ 各自换正对照 + **新增判据 A′**（钉「有超时」这个性质）。
> 另：`robot.controller` 的 `acquire/release/decide` 显式 `@HttpCode(200)`（POST 默认 201 是「创建资源」语义，conformance 期望 200）。
> **新增 N21**（§9.6 兜底回收扫不到「release 丢失」的绑定机器人 —— 规格文字与池结构的张力，未擅自扩键）。

### 独立小片（P3 / 工程）

**状态：✅ 已完成并门禁通过**（`e22bea8`/`0ea1171`/`88498bb`/`055673b`/`eb8523b`/`3608bc8`/`0896e51`/`f65f936` + 合并 `e53c047`；计划 `2026-09-16-slice-p3-engineering-closeout.md`，裁决 **R244–R266**）。

⚠️ **本表原先只列了 3 项，而实际范围是 8 项 + 1 条判据重写**（这是切片 11 收口时把 N9/N12/N14/N15/N21 写进**别处**造成的漂移；本条已就地补全，避免下一个人再按 3 项理解 P3）。

| 项 | 内容 | 结果 |
|---|---|---|
| E2 | `user-service` 读 `PORT` | ✅ `e22bea8` |
| E6 | `Room.timeoutAt`（§3.1） | ✅ `0ea1171` |
| E7 | 关 `synchronize` + 显式迁移（§10.3，用户裁决 R248：`migrationsRun: true`） | ✅ `055673b` |
| N9 | `room:{code}` 改 **Hash**（§10.1） | ✅ `88498bb` |
| N12 | 未知路由 ⇒ §11.1 信封（R244：`10001`，**只拦 404**） | ✅ `eb8523b` |
| N14 | 非 `/api` 一律 404 的机械闸（R245：行为闸 + 源码闸） | ✅ `3608bc8` |
| N15 | WS 连接限额挪到 engine.io `allowRequest`（后端半边，R246） | ✅ `0896e51` |
| N21 | `bot:bound:{botId}` + 兜底回收扫得到「`release` 丢失」（R247/R262） | ✅ `f65f936` |
| **R243** | `slice-11` 池闭环判据重写为与前置状态无关（R250/R251） | ✅ `cd37c49` |

> **两条留给下一片的登记**（都不在本片范围）：
> ① **R253**：`slice-11` 第 6 组仍有「两次 acquire 之间 `ZCARD` 不净增」的**相对量**断言，与 R243/R281 同族
> （窗口内有第三方 `release` 即假红）；**根治办法是消灭相对量池判据**，不是逐个修。
> ② **后端 agent 报告的 `api-gateway` 缺 `reflect-metadata` 直接依赖**（今天能跑只因为 `@nestjs/common/index.js`
> 内部 `require` 了它）—— 补它会动 `pnpm-lock.yaml`，且今天无实际故障，登记为环境事实（已写进 `agent-briefs.md`）。

### 独立小片（P4 / 基础设施）

**状态：✅ 已完成并门禁通过**（`aca891b`/`24188cd`/`b5d02ce` 及之前 8 个 commit；计划 `2026-09-16-slice-p4-tcp-rpc-migration.md`，裁决 **R218–R242**）。

| 项 | 内容 | 结果 |
|---|---|---|
| **N20** | **§4.2 的 TCP RPC 迁移**：两个服务起 `connectMicroservice`（3103/3105）+ 七个 `@MessagePattern`；**全部**调用点切到 `ClientProxy`；内部 HTTP 路由整条删除；compose 只 `expose`、宿主映射只在 override | ✅ 关闭（§1.5 N20 逐条有据）：`slice-07.2-rpc` **61 项**（新增）+ **13/13** conformance 全绿 |
| **R243** | **`slice-11` 第 5 组的池闭环判据与池的前置状态耦合** —— 已在本片重写（R250/R251） | ✅ 关闭（`cd37c49`）：删掉那条**相对量**等式，只留三条**绝对**性质（两个机器人都回池 / 池里无成员缺记录 / `roomCode`·`seat` 已清空）。**顺序无关性已实证**：池空 ⇒ ✅ 46；池**非空**（种子 2 个成员）⇒ ✅ 46 |
| **N22** | **新登记 + 同片关闭**：`robot.pool.takeIdle()` 的幽灵成员静默吃掉机器人容量（conformance 取 RED 时撞出的既有缺陷） | ✅ 关闭（`5baa093` + `f7838a9`，§1.5 N22） |

> **门禁期抓到 4 个真缺陷（都「单测全绿、容器/门禁红」）**，细节见计划文件「门禁期裁决」：
> **R239** `connectMicroservice({transport, options})` 的 `options` 多嵌一层 ⇒ port 取不到 ⇒
> **静默回落 `TCP_DEFAULT_PORT`(3000)** ⇒ `EADDRINUSE` 被 `server-tcp.js` 的分支吞掉 ⇒
> **日志照打「Nest microservice successfully started」而 RPC 端口从未绑上**（宿主 `nc` 因 Docker 用户态代理
> 反而报 OPEN，必须进容器才看到 `ECONNREFUSED`）；
> **R240** 三条 robot 内部 HTTP 路由**漏删**（`slice-07.2-rpc` 第 5 组先抓住）；
> **R241/R242** 两条 conformance 判据自身缺陷（一条假红、一条恒绿）。
> **教训（本片最贵的一条）**：**「DI 通了」与「端口真的在听」是两条不同的命题** ——
> R216/R217/R227/R239 同族第四次发作，单测必须**真的绑端口并连一次**才覆盖得到。

---

## 3. 文档待更新（协调者拥有 `docs/**`）

| 位置 | 问题 |
|---|---|
| `design.md` §6.5 / §6.1 / §11.4 / §7.1（4 处）/ §9.5（2 处）/ §3.4 / §9.1 / §1.4 / §12.5 / §2.3 的 `WEB_DIR` | ✅ **已清（独立小片 P6，`e133a78` 之后）**：13 处**删除/改写**为 `[已实现]` + 一行**代码证据**（逐条反证原文见计划 `2026-09-16-slice-p6-engineering-debt.md` 的「取证表」节）。⚠️ 三条要点：① **§1.4 与 §12.5 从来不是内联 `[偏差]`**（`grep -c 偏差` = 0）⇒ 只能**改写**，且 §12.5 有 **2 处入站引用**（`:1451` §14.2 清单 / A.2 的 A6 行）⇒ **不删标题锚点**（R321）；② §6.5 的注记是**混合态** —— 「幂等零实现」被 CAS 推翻，但 `lastActionSeq` 确实不存在（§6.5 自己规定「不提供消息级游标」）⇒ 删除整条注记而不是保留半句；③ 四处标题标记（§4.2/§5.5/§6.5/§9.5）改 `[已实现]`，依据是**代码 + 裁决号**（只有 §4.2 的正文自带 `[已实现]` 段）—— 见 R322 |
| ⚠️ **上一条登记不准确，P8 已更正** | P6/P7 当时把一批注记记成「已整条删除」，但**实测仍在**（`design.md` 的 §6.5 `幂等零实现`、§6.1 两条、§11.4 `一个错误码都没落地`、§7.1 四条中的 §7.1 部分、§9.5 两条等 —— 我只清掉了其中一部分）。**P8 的复核查出 22 处内联 `[偏差]` 里仍有 14 处、并另有 14 处行内 `[待实现]`/`[部分实现]`**（同源遗漏面，形态不同因而被历次计数漏掉）。⇒ 教训：**「已处置」这种登记必须附当时的 `grep` 计数**，否则无法自证（P7 教训 7「计数口径」的同族）。⇒ ✅ **P24 处置**：本条登记的**残量已实测归零** —— `grep -n '幂等零实现\|一个错误码都没落地' docs/design.md` 只命中 **A.2 自己的 C10 行**（§6.5 / §11.4 两处的内联注记确已删除）；`grep -c '\[偏差\]' docs/design.md` = **3**，逐行核对**全是非注记提及**（§0.2 约定表图例行 · §14.1 的跨文档引用行 · §A.3 文末规则）⇒ **0 处真注记**。⇒ 内容已被本表下方那行（P8 的复核行）**完整覆盖**，本条无需再动。 |
| ✅ **§3.1:203 / §5.5 / §2.3 `ROBOT_SERVICE_URL` / §10.1 键表 / §4.2 TCP RPC —— 这 5 行的前提早已作废，本片销掉** | 逐条实测：**§3.1** 的注记早在 **P3（`182c660`）** 就被删成 `[已实现]` 段；**§5.5** 那一行**从来就指错位置** —— `design.md` 的 §5.5 任何版本都**只有标题标记**、没有内联 `[偏差]`（「脱敏机制完全不存在」出自 `audit-security-architecture.md`，不是 design.md）；**§2.3** 已由 **P4（`e271f56`）** 改写成 `~~ROBOT_SERVICE_URL~~ … **已废弃**`；**§10.1** 两个键已由 **P3（`182c660`）** 补进表里且写了「权威是 `bot:{botId}`」的从属关系段；**§4.2** 的注记已由 **P4** 删除并留 `[已实现]` 段。⇒ ⚠️ **本表自己会过期**：登记「待更新」之前必须**先看现状**，否则下一个人会照着旧登记重复劳动（这是本片最便宜的一条教训） |
| A.2 表内多处 | ⚠️ **仍成立、未处理**（P6 未动 A.2 本体）：`checkAndSettle()` 已不存在（现为 `finishTransition`，`game.service.ts:345`）；`ws.gateway.ts:176,180` 的行号已过期（真正的连接交接在 `:194-203`）；`game.bid_result`/`game.play_turn` 已无生产者（但名字还活在 `shared/src/protocol/message.ts` 的遗留类型里 —— 见下）；E9 那行的框架写错；C13/C25/E10 的描述与当前代码不符。⇒ ✅ **P24 处置**（**5 个子项逐一实测、结论各不相同，故不能整行一勾了事**）：<br>① **`checkAndSettle()` 已不存在** ⇒ **成立**（代码 0 命中；现为 `finishTransition` —— 定义在 **`game.service.ts:364`**、调用点 `:359`/`:594`/`:646`，登记写的 `:345` 也已漂）。A.2 的 **C17 行**已由 P8 就地标注。<br>② **`ws.gateway.ts:176,180` 行号过期** ⇒ **成立**（那两行现为 R94 的**鉴权 fail-closed 判定**；真正的连接交接在 `:195-203`，登记写的 `:194-203` 准确）。**已就地订正 A.2 的 C28 行**（补 `room-service/` 模块前缀 + 写明现落点 `:88-90` 的 `currentTurnPayload()`），并在 A.2 头部立 **R610**（位置列同为快照）。<br>③ **`game.bid_result`/`game.play_turn`「名字还活在 `shared/src/protocol/message.ts`」** ⇒ **本括号已失效**：该文件已由 **P7（`78c0f15`）整条删除**，两个名字全仓 **0 命中** —— 只剩 `design.md` §6.3 的**废弃映射表**与 `shared/test/no-legacy-message-names.gate.test.ts` 的**防复活清单**里作为**被禁字面量**出现（那是正确用途）。<br>④ **「E9 那行的框架写错」** ⇒ **不成立 / 无法证实**（P24 实测：E9 的路径 `robot-service/src/robot/robot.service.ts:25`、行号、形状 `bot-{uuid8}`、以及「生成在 robot-service、`match.service.ts` 只编排」这条职责划分**在审计基准上逐字准确**；审计自己的判定就是「**文档过期、非缺陷**」。生成点随后被切片 11 搬到 `robot.pool.ts:441`，属**随后过期**。⚠️「框架写错」四个字**全仓只此一处自述**、无落盘定义 ⇒ **无法确认 P8 原意**；唯一可机械证实的相邻编号错误是**表头**的 `S1`…`E9`（应为 `E10`）**off-by-one**，**不是 E9 那一行**）。<br>⑤ **C13/C25/E10 的描述与当前代码不符** ⇒ **成立**（三项都已被后续切片修掉：C13 现为 `BOT_FILL_WAIT_MS=30_000` 补机器人窗口 / `MATCH_MAX_WAIT_MS=60_000` / `MATCH_MAX_ATTEMPTS=10` ⇒ `12007`；C25 现按 `i += 2` 成对解码 + `alive.length < 3`；E10 现为抛错探针 + 源码闸、实测 28/28。**R614 进一步定性**：C13/C25 的 `:75`/`:66` 连**审计基准**的行号都不是，对应的是更早的 `895f5d8`）。E10 另在台账 §1.2 就地订正了「载体 = `HttpService`」的过期表述（**R613**）。<br>**⇒ 本片对 A.2 本体的净处置**：① **头部**活指针订正 + **三-commit 基准对照表**（R604/R609/**R614**）；② **C28 行**位置列订正（R610）；③ 逐行散文**一律保留为快照**（R402 未变）。 |
| ⚠️ **上一条已部分处置（P8）** | P8 已在 A.2 表内关闭 **C17 行**（`checkAndSettle` 引用）与 **A2 行**（`ProxyGateway` 无装饰器）与 **E4 行**（规则引擎 5/14 型）；并更新 **A3 行** 的过期计数（10 → 1 次）。⇒ 该登记**其余部分仍成立**（A.2 表还有多行描述与当前代码不符，**未核实、未处置**），留给下一片。⇒ ✅ **P24 处置**：**本行点名的「下一片」就是 P24**。前半（P8 关 `A2`/`C17`/`E4` + 订正 `A3` 计数 10 → 1 次）经 P24 逐条复核 **为真**（`grep -n '@WebSocketGateway' packages/api-gateway/src/gateway/proxy.gateway.ts` · `grep -c checkAndSettle …` = 0 · `ws.gateway.test.ts` 那 1 次调用）；后半的「其余部分」已由 **P24** 收口 —— 分界见 **R603**：**活指针**（头部 4 处）**已订正**，**逐行散文**按 **R402** 保留为快照，并新增 **R610**（位置列同为快照）与 **R614**（表写于 `3da457f`、审计基准是 `fafb36a`，两者相隔 99 commit）两条读法规则。⇒ 本行**不再是待办**。 |
| `docs/games/doudizhu.md` §3.5（约 335/337 行） | ⚠️ **新发现、未处理**：`335`（C16 农民胜条件）与 `337`（C17 从未置 `ended`，且逐字引用 `checkAndSettle()`）**两条内联 `[偏差]` 都已过期**（`shared/src/ddz/play.ts` 已改成 `farmers.some(p => p.hand.length === 0)`；`finishTransition` 会置 `Ended`）。**§3 原表从未登记过它们**。⇒ ✅ **P24 处置**：本条已被**下一行**（`✅ 上一条已随 P8 处置`）取代 —— P24 实测 `grep -n 'checkAndSettle\|farmers.every\|C16\|C17' docs/games/doudizhu.md` = **0 命中**，且该文件 `[偏差]` 计数已是 **0**（P13 把余量全部复审过）。 |
| ✅ **上一条已随 P8 处置** | `docs/games/doudizhu.md` 的 C16（农民胜条件 `every`）与 C17（从未置 `ended`，逐字引用 `checkAndSettle()`）两条内联 `[偏差]` **已整条删除**（P8；依据：`shared/src/ddz/play.ts` 已是 `farmers.some(...)`，`finishTransition` 置 `Ended`/`finishedAt`）。同批还删掉了两条之间的分隔用 `>` 行。 |
| `packages/shared/src/protocol/message.ts` | ✅ **已处置（独立小片 P7，裁决 R361）**：**整条删除**（不是「标 deprecated 保留」—— 它违反的是本仓反复付过代价的「同一事实不得有两个真源」，而它的类型名与真契约**重名易误 import**）。落地 **4 处**：删 `message.ts` + `message.test.ts` + `shared/src/index.ts` 的 re-export + `shared/vitest.config.ts` 的覆盖率排除项（R290 当时为它加的，连带注释里的「两个文件」表述）。**新增** `packages/shared/test/no-legacy-message-names.gate.test.ts`（**21** 条：13 个已废除消息名 + 5 个重名类型名，**逐个**注入自证 + 1 条负对照 + 2 条真判据，R377），并注册进 `ci.sh` 第 6 阶段（R394）。**零消费者的两条独立证据**：五个类型名 grep 除它自己与其测试外**全部**命中真契约包（`packages/protocol`）；`@fight-the-landlord/shared` 在 `apps/` 只出现在 `source-boundary.test.ts` 的**禁止引用闸**里 ⇒ 前端结构性不可达。`shared` 用例 171 → **187**、行覆盖率 **97.58% 持平**（该文件本就在 `coverage.exclude` 里、从不在分母，R370） | 独立小片 P7（`78c0f15`，R361/R370–R378） | — |
| `tools/conformance/src/slices/slice-07.2-rpc.ts` 第 6 组 | ✅ **已处置（独立小片 P7，裁决 R360）**：那条**与 R253 逐字同形**的相对量等式（`poolAfterSecond.length === poolAfterFirst.length`）已换成**绝对性质**（纯谓词 `idempotentAcquireViolations`：① 窗口内无新增池成员 ② 被占用的 bot 不得回池 ③ 每个成员必须有 `bot:{id}` 记录）+ 保留同一 `botId`/`displayId`。**谓词抽到 `tools/conformance/src/lib/pool-idempotency.ts` 作唯一实现**，`slice-11` 与 `slice-07.2-rpc` 两处引用（R390；Redis 探针外壳**不**共用 —— 两处签名/错误路径语义不同，拉平会改掉 `slice-11` 第 5 组的语义）。**窗口紧贴第 2 次 acquire**（R340 的实测结论：用「第 1 次之后」那次读当左端会**继承旧等式的同一个假红**）。**成对证据**：同一受控构造（注入 2 个真实第三方成员）下**旧等式红 / 新判据绿**，且实测「新判据若误用宽窗口 ⇒ 红 1 条」。`slice-07.2-rpc` 61 → **65** 项（+4 判别力自证）；`slice-11` **50 项不回归** | 独立小片 P7（`b3c77fc`，R360/R390–R393） | — |
| `design.md` 的内联 `[偏差]` | ✅ **已核实完（P8，裁决 R396/R399）**：P6 之后实测剩 **22 处**真注记（按形态计：`grep -c '\[偏差\]' docs/design.md` = **25** 全部提及 − **3** 处非注记提及 = 22），另有 **14 处行内 `[待实现]`/`[部分实现]`**（**同源遗漏面** —— 形态不同，因而被历次「按 `[偏差]` 形态计数」的口径整个漏掉，P6/历次计数都没看见它们）。<br>**P8 的处置**（可机械复核）：① **28 处过期标记**在 `design.md` 被删除或改写（14 处内联 `[偏差]` 删除 + 1 处改写为 `[说明]` + 14 处行内 `[待实现]`/`[部分实现]`）；② **18 处小节标记**按逐条取证调整（**12 处**上调 `[已实现]` 并各补「依据 = 文件:行/裁决号」，**6 处**保持 `[部分实现]` 并在节内写明**缺哪一条**）；③ 附录 A.2 关闭 **A2/C17/E4** 三行、订正 **A3** 一行的过期计数；④ `docs/games/doudizhu.md` 删除 C16/C17 两条内联 `[偏差]`。<br>**收口状态**：`grep -c '\[偏差\]' docs/design.md` = **3**，且经逐行核对 **0 处真注记**（余下 3 处全是**非注记提及**：`:40` 约定表图例行 / `:1441` 指向 `doudizhu.md` §11 的引用行 / `:1657` 文末收尾规则）。⚠️ **数它的口径必须按形态、不得按行号**（P7 教训 7：按行号排除曾给出 21/24/22 三个数；P8 又实测「按 `[偏差]` 单一形态计数」会漏掉 14 处行内标记 —— **同一族的第二次发作**）。 |
| `design.md` §1.4 的「现状」 | ✅ **已随 P9 收口核查处置**：原文逐字「`apps/client`（**uni-app 工程**）是唯一前端」**与代码不符**（实际是 Vite 6 + Vue 3.5 SPA，实测见 §1.5 的 **N33**）⇒ 已按事实改写（**状态断言的订正**，「目标态：uni-app」原样保留）。⚠️ 偏离的**实质**（uni-app 未落地）**仍开放**，判定与裁决请求在 **N33** 行 |
| ✅ **A.2 表余量已按「历史快照」策略收口（P8 复审 / R402）** | 原先登记「A.2 表内仍有多行修前描述」。**处置改为机械方案而非逐行追改**：A.2 的「偏差」列散文此前已被逐行更新过三次（P4 关 A2、P8 关 C17/E4、订正 A3），而**每次都会在下一次代码改动后重新过期** —— 根因是它是**同一事实的第二份叙述**。⇒ P8 把它**明确钉成「审计基准 `fafb36a` 的历史快照」**（`design.md` A.2 头部加显著说明），并立一条**单向规则**写进 **A.3**：**任何「某条现在关了没有」的问题一律查本台账 §1.x**，不要读 A.2 的散文；A.2 的 `#` 列（`S1`…`E10`）**保留**为编号锚点。⚠️ 本行**不再宣称**「A.2 已逐行核对」—— 声明的是「A.2 **不是**状态真源」。 |
| `agent-briefs.md` | ✅ **已修（切片 7.1）**：原「容器必须在跑，否则 `match.service.test.ts` 有 2 个用例挂死 5 秒」已换成「该文件的 5 条用例**过去**真实发网络请求；E10 之后生产代码无裸 `fetch`，测试装了抛错探针」 |
| `scripts/verify-dod.sh` | 「外部携带 `X-Internal-Token` → 期望 **401**」**实测是 403 + `10003`**（`jwt.middleware.ts` 的 `CodedForbidden`，与 `jwt.middleware.test.ts:309` 的断言一致）⇒ **切片 7.2 已修**（脚本里的期望值改成 `403 + code 10003`）。⇒ ✅ **P24 处置**：本条已闭环（**这是全表唯一一条「已修但没打勾」的登记**）—— `grep -n '10003' scripts/verify-dod.sh` ⇒ 第 18 行逐字 `期望 403 + code 10003`。 |
| ✅ **已随 P6 销掉（内容见本表上方 P6 行）**：`design.md` §1.4 / §7.1 / §12.5 的 `web/` 簇 · §7.1 限流行 · §5.5 · §9.5 · §2.3 `ROBOT_SERVICE_URL` · §4.2 TCP RPC · §10.1 键表 | 这 7 行原先各自登记「待更新」，**P6 已逐条处置**（其中 §2.3/§10.1/§4.2 三行的前提早在 P3/P4 就已作废、§5.5 那一行从登记起就指错位置）。⚠️ 保留这一行是**为了让「§3 表曾经列过什么」可追溯**，不是还有活 |
| `agent-briefs.md` | ✅ **已修（切片 7.2）**：新增「编排现在有两种形态（生产/开发 override）」「`docker compose config` 的两处隔离」「`${VAR:?}` vs `${VAR:-}`」三条环境事实，以及「切片 7.2 新增的通用教训」四条（R148/R149/R150/R152） |
| `deviation-ledger.md` §0 | **统计漂移**：C 区实际 27 行（`C1–C28` 去掉已撤销的 `C21`），§0 曾写 26 ⇒ 合计 61/仍开放 21 全错（真实 62/22）。**切片 7.2 已用 `node scripts/ledger-counts.mjs` 重算并校正**，该脚本与账本 §5 第 6 条是防复发的机械闸。**P5 再次用它复核（78/77/0/1/0 逐区一致）**。⇒ ✅ **P24 处置**：漂移已被机械闸守住（`node scripts/ledger-counts.mjs` ⇒ **98：97/1/0** + `✅ §0 与 §1.x 逐区一致`），§5 第 6 条在位。⚠️ 本条内嵌的 `78/77/0/1/0` 是 **P5 当时**的读数（历史），**不是现状** —— 这类「复述数字」的写法正是 P24/R604 要撤掉的形态。 |
| 「覆盖率在本机无法测量」 | ✅ **已过期并已修（独立小片 P5）**：该表述曾出现在 `agent-briefs.md` 的「已知环境事实」与 §2 的 P3 小节（「`@vitest/coverage-v8` 不是本仓依赖 ⇒ Global Constraint 2 至今没有任何切片有实测数据」）。**Task 0 落盘依赖后已不成立** ⇒ P5 已把 `agent-briefs.md` 那条改成「已可测量 + 命令 + 97.58% + 口径注意」。⚠️ 留这条是为了记住：**「做不到」类环境事实必须随依赖变更一起复核**，否则下一个人会照着旧事实跳过整条 DoD |
| `docs/games/doudizhu.md` §11.1 | 与实现**现已对齐**（N16 在切片 9 收敛：压不过 → `13006`、牌不在手中 → `13001`），本表 §1.5 N16 已记。⚠️ 但要留一条给后来人：**逐因映射的唯一出处是玩法 §6.1/§11.1**，`design.md` §11.2 只定义码义 ⇒ 以后改映射必须先改玩法文档，否则规格闸（`SPEC_ROWS`）会红在**实现**上，而真正的错在文档。⇒ ✅ **P24 处置**：本条已闭环 —— **N16 已关闭**（切片 9 `1b0548a`）；该文件随后由 **P13** 全量复审（`[偏差]` 32 → 0），§11.1 现为 `[已实现]` 状态表（该文件 `grep -c '\[已实现\]'` = **15**）。⚠️ 那句「给后来人」的**指引仍然有效**（逐因映射的唯一出处是玩法 §6.1/§11.1，P24 实测两侧仍逐条对齐：`rule-error.mapping.ts` ↔ `errors.ts` 的 `13001`/`13006`）。 |
| `agent-briefs.md` | ✅ **已修（切片 9）**：① **N15 的机制表述校正** —— socket.io 客户端对被服务端踢线（`io server disconnect`）**本身不会**自动重连，要堵的是「后续 `connect` 触发**我们自己的** `game.reconnect` 恢复流程」（原表述「socket.io 的自动重连会让它进入 connect/kick 循环」不准确）；② 补一条**环境事实**：§5.4 的 WS 限额除了「连接名额 5」，还有 **per-socket 消息 20 条 / 5 秒**（`room-service/src/gateway/message.router.ts:32`）—— 任何「一局打出 >20 手」的 conformance 都必须节流，否则第 18 墩拿 `10006`（conformance 方实测原文） |
| `design.md` §2.4 / §7.1 / §12.4 / §13.3 / §13.4 / §13.5 / §14.4 | ✅ **已修（独立小片 P5）**：§2.4 的 `[部分实现]` → `[已实现]`（两端点 + `checks` 依赖清单 + 不新建连接）；§7.1 白名单补**第 5 条** `/api/health/live`（R267 的直接推论，精确条目不得改前缀）；§12.4 按 **R268** 从「ESLint 插件」改写为**实际形态**（五条 vitest 源码闸 + §13.4 第 6 阶段）并写明不照搬的理由；§13.3 补「门槛已配置 + 会失败的自证 + 实测 97.58%」；§13.4 补「`scripts/ci.sh` 六阶段 + Actions 薄调用 + 第 6 阶段真实内容」；§13.5 的 `[偏差]` → `[已修复]`（该偏差 P0 已关，留档防复发）；§14.4 的 DoD 补 P5 逐条落地表 |
| ⚠️ **原登记「§6.5 / §3.1:203 / §6.1:573 / §11.4:1217 / §1.4 / §7.1 / §12.5 / §5.5 / §9.5 / §2.3 / §10.1 / §4.2 的其余过期内联 `[偏差]`」→ 已由 P6 处置** | **P5 当时写这行是错的**（`git blame` = 协调者自己的 `e133a78`）：它把 **P4 已改的 §2.3/§4.2** 与 **P3 已补的 §10.1** 也列为「未处理」。真正的余量只有 12 处（§6.5/§6.1/§11.4/§7.1×4/§9.5×2/§3.4/§9.1/§1.4/§12.5/§2.3 的 `WEB_DIR`），**P6 已全部清掉**。⇒ **教训：写「待办清单」时必须逐条看现状**（同本表 §3 表自己过期的毛病）。⇒ ✅ **P24 处置**：本条已被 P6 处置完毕（本表另有专门的「✅ 已随 P6 销掉」行）；P24 复核 `grep -c '\[偏差\]' docs/design.md` = **3**，**0 处真注记**。 |
| **`design.md` 的 `[部分实现]` 余量 —— 切片 P12 收口（R471–R476，2026-09-17）** | ✅ **已处置（P12）**：形态口径 `grep -c '^### .*\[部分实现\]' docs/design.md` **6 → 3**（**不承诺降到 0**；每一条的处置都在节内写明理由 + 文件:行证据）。<br>**3 处上调 `[已实现]`** —— **§3.2**（R472：`turnDeadlineAt` 改**必填**并上移到 `shared`；`createdAt`/`finishedAt` 改 `number`；承载它们的 module 增强 `packages/game-service/src/game/game.types.ts` **整体删除**，`winner`/`botIds`/`botSkillLevels` 一并上移。证据：`types.ts:62-67,98-112` · `ls … game.types.ts` ⇒ No such file · `grep -rn "declare module '@fight-the-landlord/shared'" packages/*/src` = **0 命中**）· **§5.3**（R471：`playerId` 不符 ⇒ ack `12003`。证据：`message.router.ts:113-114`；修前 RED `expected +0 to be 12003`；room-service 单测 204 → **207**）· **§9.8**（R476 沿用 R399#6：性质由**阶段 4** 的 `robot-service/test/no-internal-id-outbound.test.ts` + `protocol` 的 `validateOutbound`/`FORBIDDEN_OUTBOUND_KEYS` 覆盖；**刻意不**补阶段 6 第 7 条闸，已在 §9.8 与 §12.4 写明交叉引用）。<br>**3 处保留 `[部分实现]`**（**不为凑 0 改标题**，理由是「相对规格确实缺」）—— **§7.1**（R473：六条职责里的「TLS 终止」归**部署层**，本仓 compose 无终结者）· **§8.3**（**R474：刻意不做** —— R53 裁过「本片不实现 §8.3 谓词框架」，建框架只会产生无调用方的死代码；**这是「已裁决不做」，不是欠账**，只因 §0.2 的标记语义才保留本文档标记）· **§8.4①**（R475：`packages/room-service/src/match/match.service.ts:21,28` 的当前值逐字是 `DEFAULT_REGION = 'global'` / `MATCH_REGIONS = [DEFAULT_REGION]` ⇒ **单个 region 下「放宽 region」无对象**；引入第二个 region 时**必须先补**这一条，否则三级回退链第一跳就是空的）。<br>**本片零台账条目变动**：`node scripts/ledger-counts.mjs` ✅ §0 与 §1.x 逐区一致（**89：84 已关闭 / 1 部分关闭 / 4 仍开放 / 0 文档过期**）；`[待实现]` = **0 处真注记**（⚠️ P24/R615 口径订正：`grep -c '\[待实现\]' docs/design.md` 实为 **3**，**全部是**非注记提及 —— §0.2 的两条约定行 + §14.1 的跨文档引用行；直接读 `grep -c` 会与「0」冲突，这正是本表反复记录的**计数口径**病，P7/P8 教训 7） · `[偏差]` = **3**（逐行核对后仍是 3 处**非注记提及**：`§0.2` 约定表图例行 / `§14.1` 指向 `doudizhu.md` §11 的引用行 / 附录 A.3 文末规则 ⇒ **0 处真注记**，口径按**形态**不按行号 —— P7/P8 教训 7 的三次发作）。 |
| **`docs/games/doudizhu.md` 的注记全量复审 —— 切片 P13 收口（R491–R505，2026-09-17）** | ✅ **已处置（P13，零代码** —— Global Constraint 1）。**形态口径**（不按行号）：`grep -c '\[偏差\]' docs/games/doudizhu.md` **32 → 0** · `[待实现]` **2 → 0** · `[部分实现]` **2 → 0** · `[已实现]` **15**。<br>**32 条的构成（R496，逐条枚举）**：**9** 条行内（§1–§7）+ **5** 条行内（§8–§9）+ **18** 行 §11 表；**非注记提及 = 0**；本文件**没有**大纲级 `[偏差]`（与 `design.md` 的形态不同）。<br>**处置分布（R493 四类，必须相加等于核实条数）**：**删除 31 / 改写 1 / 保留 0 / 无法确认 0 = 32**。<br>· **删除 31** = **14** 条行内 `[偏差]` + **17** 行 §11 表。判据一律是「**当前代码证伪了它**」（R396），每条附 `文件:行` 原文与可复现复核命令（如 A2 底牌并入 ⇒ `bid.ts:70-75`、A9 首出过牌 ⇒ `play.ts:140-142`、B2 倍数 ⇒ `settle.ts:31`、T9 ⇒ `game.service.ts:349-353`）。⚠️ 该文件把同一处偏差**描述两遍**（行内注记 + §11 表行）⇒ 已**成对/成组**处置：`B1↔T11`(baseScore) · `B2↔T10`(倍数乘法) · `B3↔510`(春天) · `B4↔T12`(座位号) · `B5↔T13+T14+T15`(计时器三行) · `T1↔§3.4` · `T2↔§1.4` · `T3↔§5` · `T4↔§6.2` · `T5↔§3.1` · `T6↔§3.2` · `T7↔§3.3` · `T16↔§4.3`。<br>· **改写 1** = §11 末行「机器人服务产出的动作合法性」：前半（DouZero 侧仍可产出规则判非法的动作、机器人侧 `isPlausible()` 只查手牌不查牌型）**仍成立 ⇒ 保留**；后半（「拒绝后机器人回合白送、降级链只在 DouZero 报错时触发」）**已被 `game.service.ts:546-556` 证伪**（§9.4 逐字「动作被规则拒绝 ⇒ 必须回退规则引擎重决策，不得直接 pass」）⇒ 删掉后半、状态改 `[已实现]`。<br>**同源遗漏面一并处置（R498 = P8 教训 2 的第三次发作；分开计数、不混入 32）**：另 **4 处别的形态**标记**实测全部过期**（§10 行内 `[部分实现]` + §11 表 `[待实现]`×2 + `[部分实现]`×1）⇒ 3 处 flip `[已实现]`、1 处删除；**1 行无标记但叙述过期**（§11「`redealCount` 达 3…」行，前提「从未发过牌」已随 C4 消失）⇒ 按代码 `bid.ts:47-52` 重写；**2 处非注记的过期实现断言**（§9.1 两个 `⚠️` 段）⇒ 删除（其中仍准确的**规格指导**保留）；**1 处非注记的建议段**（§8.4「建议改名为 `unitScore`」）⇒ 前提已完成、改写为落地形态（`settle.ts:35`）；**2 处纯坐标漂移**⇒ 校订（§3.1 `bid.ts:17→27`、§5 `rule.ts:144→171`）。<br>**新登记 N37（仍开放）**：动作被规则拒绝时 `applyAction()` 已 `clearTimer()` 却**无任何路径重挂** ⇒ 该回合**零时限**（§9 前言被违反；⚠️ 代码自己的注释 `game.service.ts:453-455` 已把该后果写成必须避免，只是**人类动作被拒**这条路径漏接）。**归属**：后端（game-service）。**本片只登记不修**（P13 是零代码复审）。<br>⚠️ **计划 Goal 的第四个前提不成立（R499）**：台账 §3 **原先并没有**「doudizhu 32 处待复审」这条登记（所以「销掉」无从谈起）—— 这 32 处从审计基准 `fafb36a` 起**既没回核、也没立条**，故此处是**新增**登记。⚠️ 两条只读审计 agent 均**顶回**了派工单的事实错误（`rule/beat.ts` 已在 `e0642ca` 随 N23 删除；DouZero 在仓库根 `douzero/` 而非 `tools/douzero/`）——「计划里的事实断言要被 agent 复核」的又一次实证。 | **切片 P13**（`docs/games/doudizhu.md` 的 92 行净删除） |
| **台账 §4「无法确认的项」逐条了结 —— 切片 P14 收口（R506–R520，2026-09-17）** | ✅ **已处置（P14）**：**§4 由 8 条 → 1 条**。**7 条已搬出**（终态 + 命令 + **原文输出**全部落盘进 §4 的「已搬出」表）：<br>· **S2/S8** ⇒ 本片**新增** `tools/conformance/src/slices/slice-07.2-security.ts` 第 6b 步 —— **正是 §4 逐字要求的那条**「非本房 token + `%3F` 走私」**组合**（此前只有「A 自己的 token + `%3F`」与「非成员普通路径」两半，组合从未被直接断言）⇒ 实测 `HTTP 400` · `code=10001` · 不含 A/B 手牌 ⇒ `slice-07.2-security` **40 → 43 项**；<br>· **S7 运行态泄敏** ⇒ 跑完一局真局后**运行态采样**：10 类危险模式（`"hand":[`/`bottomCards":[`/`actionLog`/JWT/`Bearer`/`password`/`refreshToken`/`accessToken`/手机号）**全 0**，非零读数逐条归因（`handshake` 子串 / **拒绝原因文案**里的 `token` / 机器人**内部 id** 的运维日志）；<br>· **C22/C28 计时器** ⇒ 真 Redis + 多进程下**不投任何客户端动作**：playing 会话 `v60→61→62→63`（行动者 `0→1→2→0` + `turnDeadlineAt` **每次重挂**）、bidding 会话 `v1→2→3`（**`currentPlayer` 恒 0** 而 `currentBidder` `0→1→2`）⇒ 同时证 C22②③ 与 **C28**；<br>· **C15 DouZero** ⇒ **原前提已证伪**（`ftl-douzero Up 16 hours (healthy)`）：真局里 `source=douzero` 决策 + **46** 条 §9.4 降级 + 牌堆守恒 **54 = 32 + 22** ⇒ **无「+3 补偿」异常**；<br>· **A7 下游超时 → `10007`** ⇒ **一次性隔离容器**（R508、不碰常驻栈）：黑洞下游（accept 但永不响应）+ 一次性网关 ⇒ `HTTP=503` · `code=10007` · **5.03s**（= `GATEWAY_UPSTREAM_TIMEOUT_MS`）；**正对照**同一网关指向真实下游 ⇒ `HTTP=404 code=11004` · **0.039s**；跑完残留 **0**、常驻栈 **8/8 healthy**；<br>· **socket.io「拒绝握手」语义** ⇒ **结案**（R510：依据 R152 的既有实测 + N15 的关闭，**非本片实测**）；<br>· **C20 的 `length`** ⇒ **全量枚举**（前端消费者**只有 1 处**：`apps/client/src/pages/table.vue:165`，**只读 `.cards`**）。<br>**仍留 1 条 = 生产网络隔离** ⇒ 按 **R509** 从「未验证的偏差」改写为「**部署前提**」（需**部署环境**的网络策略才能判定，仓库里读不出来；仓库层事实（P14 当时）：生产形态只发布 3000 + `INTERNAL_SERVICE_TOKEN` 无默认值 = `slice-07.2-deploy` **104 项**（2026-09-24 门口片 R1203 后：只发布门口 `80`/`443`、**131 项**））。<br>⚠️ **两处「计划事实断言」被实测推翻**（已按实测执行并记录）：① docker 网络名是 **`pokergame_ftl-platform`**（计划猜 `pokergame_default`）；② C15 的判据 `grep -c "DouZero"` 实测 **0**（日志里是小写 `source=douzero`）——**判据形态写错会让「已验证」变成空测**。 | **切片 P14** |
| **台账 §3「文档待更新」收口 + A.2 本体活指针订正 —— 切片 P24 收口（R601–R616，2026-09-17）** | ✅ **已处置（P24，零代码** —— Global Constraint 1）。**作业面 = §3 里所有没有 ✅ 的行**（机械底数：§3 表格的 **27** 条以竖线开头的行 = **25** 条数据行 + 表头 + 分隔行；**不含 ✅ 的数据行 8 条**：`534`/`536`/`537`/`538`/`546`/`549`/`551`/`554`）。<br>**处置分布（R607 三类，逐条可点）**：**补 ✅ 5 条** —— `538`（已被下一行取代）· `546`（**全表唯一一条「已修但没打勾」**）· `549`（内嵌数字订正为 `98/97/1/0`）· `551`（N16 已关 + P13 已复审）· `554`（P6 已清）；**补 ✅ 并注明被取代 2 条** —— `534`（被 P8 复核行 + P12 行覆盖）· `537`（被 R402 那行取代）；**仍成立并已实际处置 1 条** —— `536`（5 个子项**结论各异**：①②⑤ 成立 · ③ 失效 · ④ 不成立，逐项见该行）。⇒ **本片后 §3 不再有「未核实、未处置」的行**（**R611**：**不承诺**把行数降到某个数 —— §3 是变更日志，保留「曾登记过什么」有独立价值）。<br>**对 A.2 本体的净处置 = 头部 4 处活指针全部订正**：① 撤掉复述台账数字的「§0：**80 / 79 / 0 / 1**；唯一仍开放的是 **N13**」句（**R604** ⇒ 改为**只留单向指针**；那句写下时（P8 `a2e16f4`）**是准确的**，只是每关一条就过期一次，现为 **98：97/1/0**、`N13` 早于 P11 关闭、唯一「部分关闭」是 **N39**）；② `#` 列锚点范围 `S1`…`E9` → `S1`…**`E10`**（off-by-one）；③ 撤掉「本表是审计当时的 **39 行**、缺 `C15–C28`/`E10`/`C16`/`C17`」**整句**（实测 **53** 条数据行 / 含表头 **61**，且那 14 行**自审计基准起就在表里**；历史序列是 **37 → 50 → 49 → 52 → 53**，`39` 与任何一个都不符）；④ **新增三-commit 基准对照表**（**R614**，本片最重要的发现）。<br>**R614 的内容（协调者逐条实测）**：A.2 的**位置/散文没有任何单一快照基准** —— 主体 **37 行写于 `3da457f`**（v4.0 文档合并，2026-09-13 **10:07**），其余 16 行（`S8`/`C15–C28`/`E9`/`E10`）是 v4.1/v4.2 追加的、并沿用**更早**审计稿的行号（`C13` 的 `:75`、`C25` 的 `:66` 对应 **`895f5d8`**，比任何基准都早约 25 小时）；而**审计基准**才是 **`fafb36a`**（同日 **19:26**，4 个只读审计的判定执行于 09-14），**两者相隔 99 个 commit**。<br>⚠️ **本片派出的两个只读 agent 中有一个把基准搞错**：它按 `fafb36a` 判「13 行**从来就不准确**」—— **该判据本身用错了基准**（真相是「表写得更早」）。协调者逐条回测 `3da457f`：`A1:22` = `private readonly sessions = new Map<…>` · `A3:13` = `private readonly io = new Server()` · `A4:53` = `startMatchingLoop(): void {` · `A5:293` = `async subscribeToGameEvents()` · `A8:25` = `await this.redis.keys('room:*')` · `E3:10` = `pingInterval: 10000, pingTimeout: 20000` · `E6`（`cancelled`/`baseScore`/`timeoutAt` 三字段当时**全缺**）· `E8:51-52` = 「Check if session already exists in Redis」+ `this.sessions.get(…)` · `S1:13` = `publicPaths = […, '/']` · `S2:25`/`S8:34` = `@Get(':roomCode')`/`@Get(':roomCode/state')` —— **全部精确命中**。<br>**同源遗漏面一并处置（R606 成对，分开计数、不混进上面 8 条）**：<br>· **R612**：`design.md` §14.1 的「玩法规则偏差修正（`doudizhu.md` §11 的 **18 条 `[偏差]` + 1 条 `[部分实现]` + 2 条 `[待实现]`**）」是 **P13 清 `doudizhu.md` 时漏掉的跨文档引用**（实测三者现全为 **0**、`[已实现]` = **15**）⇒ 加 ✅ 完成注记 + 现状计数；<br>· **R613**：台账 §1.2 `E10` / §1.4 `A7④` 的「载体 = 注入的 `HttpService`」已被 **N20/P4** **再换一次**（现为 §4.2 的 **TCP RPC `ClientProxy.send()`**；`HttpService` 在 room-service 只剩 **3 处注释**）⇒ 两处就地补「载体又换了一次、**判据一字未变**」；<br>· **R615**：台账 §1.2 `E1` 的「实测 **69/69 通过（5 files）**」实测已是 **151 passed / 15 files**（本片复跑）⇒ 就地订正，并写明「**实测计数会随测试增长被动过期**，不是状态判据」；同批订正 P12 行的 `[待实现] = 0` 口径（`grep -c` 实为 **3**，**全部非注记**）。<br>**A.2 逐行散文一律保留为快照**（**R402 未变**，**R603** 的分界）：53 行在当前代码上**全部已修**（协调者复核 §1.1–§1.4 = **53 已关闭 / 0 其他**，§0 的 `S/C/A/E` 四区亦为 8/8 · 27/27 · 8/8 · 10/10）⇒ 逐行追改只会制造**第三份会过期的叙述**。 | **切片 P24** |
| **R572（§12 源码闸「对注释盲」）—— 切片 P25 收口（R617–R634，2026-09-17）** | ✅ **已处置（P25，零代码** —— Global Constraint 1）。⚠️ **本行是新增**：`grep` 确认 §3 **原先没有**这条登记（R572 只活在 `agent-briefs` 的「下一步」行与 P19 的环境事实里）—— 按 **R499** 的先例，**新增**而不是「销掉」。<br>**形态口径（实测，不写行号）**：`apps/client/test` 的 `strip*Comments` 实现 **5 → 2**（只剩 `helpers/source-scan.ts` 的 canonical export + `ui-tokens.test.ts` 的 `(scss: string)` 两规则变体，R619 故意保留）；`source-boundary.test.ts` 的 `it(` **8 → 23**；全仓注释剥离实现（A+B₂ 判据）**10 → 7**；C 判据（结构性兜底）**8** 处 = 7 实现 + 1 处刻意保留的 oracle。<br>**处置分布**：① **注释盲断言 7 条全部改读剥注释视图**（①`shared` 原文扫描 · ②命名空间集合 · ③`import`/`require` 目标 · ④规则标识符 · ⑤底分字面量 · ⑥`大王`/`小王` 行内猜注释 · ⑦应用层 `emit('ping'|'pong')`），另加 **15** 条对照（23 − 8 条原有 = 7 正 + 7 负 + 1 条生产视图守卫；⑥ 的行内补丁删除）；② **客户端 4 份全 3 规则副本收敛**（含**换名**的 `stripSfcComments` —— 见 **R625**）；③ **跨包 5 处只登记不修**（**N46**）。= **7 + 4 + 5 = 16 处**（逐条可点）。<br>**新增的两条判据（本片的可复用产出）**：**R618 的两条不变量**（逐文件长度单调 + 违规集合包含；固定轮起跑**语料 + 合成样本**、前件覆盖 11 个谓词）证明「**相对被替换掉的旧副本**只更严、不可能更松」（R435）——⚠️ 它**证明不了**「相对**原始文本**没变松」：剥注释器**对引号盲**（字面量里的 `//`・`/*`・`<!--` 会被当注释起点 ⇒ 其后的文本从闸的视图里消失）是切视图时引进的**一处已知变松**，固定轮已给它上闸（`comment-stripping.test.ts` 的「C1 守卫」：引号感知扫描器逐文件比对，删到引号里就红），**建模字面量**（契约变更）归 **N46** 待裁决；**R614/R610** 把 `design.md` 附录 A.2 的**位置列**也钉成历史快照（表写于 `3da457f`、审计基准是 `fafb36a`，相隔 99 commit —— 那是 P24 的发现，本片沿用）。<br>**本片零台账条目变动之外的改动**：`design.md` 无改动（P25 只碰 `apps/client/test/**` + 文档）。计划 `2026-09-17-slice-p25-r572-comment-blind-gate-fix.md`（裁决 **R617–R634**，含执行期 R625–R634）。 | **切片 P25** |
| **新旧两条规则相冲突：`lib/assert.ts` 的 `skip()` vs 2026-09-18 conformance 规格 §4「绝不跳过」** | **本行是登记一条「有名字、有边界的豁免」**（不是「老规则被推翻」）。**老规则**：`docs/superpowers/specs/2026-09-18-conformance-windows-neutral-design.md:225` 逐字「**任何『本环境提供不了该条件』的情况，一律响亮失败并打印诊断，绝不跳过**」（依据 R115）。**新机制**：`tools/conformance/src/lib/assert.ts` 的 `Checks.skip(message, reason)`（片③-B 的 `slice-07.5-backup` 引入）—— 环境**缺工具**（本机没有 `flock` / `script(1)`）时把断言登记进 `skipped`（**绝不**写 `ok()`），逐条打印原因、并计入 `run.ts` 收尾汇总的「跳过 N 项」。**豁免的边界三条**（超出任一条就不是豁免）：① 只许用于「**本环境**缺条件、CI/Linux 上恒会真跑」这一类（本仓当前全部用例：锁 11 条 + pty 3 条）；② 每段的跳过必须与一份**逐条清单**（`LOCK_SKIPPED` / `EMPTY_PTY_SKIPPED`）一一对应，且有**机械守卫**（段内 `passed` 增量 == 清单长度 ⇒ 增删断言不同步清单时 CI 当场红）；③ 跳过**不计入**「通过」（带跳过的绿必须读成「绿 + N 项未验」，`run.ts` 的汇总是唯一读数口）。⇒ 后来人读到两条规则时**以本条为准**：老规则约束的是「**断言**」（该红时必须响），`skip()` 管的是「**本环境构造不出**的那一类」（既不许伪装成通过，也不许拿它当「跳过」的通用后门）。 | **片③-B（`slice-07.5-backup`；复核 Minor 2 收口）** |

> **原则**：A.2 本体是规格，**不逐条改**；过期只在本表登记 + 在 `design.md` 里删掉确实会误导人的内联注记（走 §A.3 的文档变更流程）。

---

## 4. 无法确认的项（审计受限，**不要**当成已排除）

> **2026-09-17 逐条了结（切片 P14，R506–R520）：本表原有 8 条，现 1 条。**
> 口径（R506）：每条**只有两种终态** —— **已验证**（搬出本表，证据落盘）或 **仍无法验证**
> （留下 + 逐字写明**缺什么、要用什么工具/环境才能验**）。**不允许第三种**（如「大概率没问题」）。
> ⚠️ **本表自己会过期**（P6 教训 3）：原有 8 条里**至少 1 条的前提实测已不成立**
> （C15 的「DouZero 未起」—— 实测 `ftl-douzero Up 16 hours (healthy)`）。

**已搬出（7 条，证据可复跑）**：

| 原条目 | 终态 | 证据（命令 + 原文） |
|---|---|---|
| S2/S8 的端到端利用 | **已验证** | 本片**新增** `slice-07.2-security.ts` 第 6b 步，**正是本行逐字要求的那条**（非本房 token + `%3F` 走私的**组合**）：实测 `HTTP 400` · `{"code":10001,"message":"Invalid room code"}`（网关房间号形状闸就地拒，**未发起下游请求**），且响应**不含 A/B 的手牌** ⇒ `slice-07.2-security` **40 → 43 项** |
| S7 的运行态泄敏 | **已验证** | 跑完一局真局（`--scenario full`，v20 到终局）+ 拒绝握手记录后**运行态采样**四个服务：10 类**危险模式**（`"hand":[` · `bottomCards":[` · `actionLog` · JWT `eyJ…` · `Bearer …` · `password` · `refreshToken` · `accessToken` · 手机号）**全部为 0**；非零读数（api-gateway 11 / game-service 46 / robot-service 381）**逐条归因**到 `handshake` 子串、**拒绝原因文案**里的 `token`、机器人**内部 id** 的运维日志 ⇒ **不含牌面 / 令牌 / 口令 / 手机号** |
| C22/C28 计时器行为 | **已验证** | 真 Redis + 多进程下**不投任何客户端动作**观察两个会话：① playing 会话 `v60→61→62→63`，行动者 `0→1→2→0`，`turnDeadlineAt` **每次重挂**到 ~30s（实测 remain 27635/27261/26892）；② bidding 会话 `v1→2→3`，**`currentPlayer` 恒 0** 而 `bidPhase.currentBidder` `0→1→2`、`bidPasses`/`grabActions` 同步递增 ⇒ 同时验证 C22②③ 与 **C28**（若用 `currentPlayer` 定位会抛 `Not your turn to bid` 并停摆） |
| C15 补偿对 DouZero 的实际影响 | **已验证**（**原前提已证伪**） | `ftl-douzero Up 16 hours (healthy)`；真局里 `robot-service` 打出 `[RobotService] Bot … decided play (source=douzero, …)`（**真 DouZero 决策**）；`game-service` 打出 **46** 条 `Robot action rejected … Invalid move` ⇒ §9.4 降级链**真被触发**；结束会话牌堆守恒 **54 = 32（手牌）+ 22（已出）**、`bottomCards=3` ⇒ **无「+3 补偿」异常**。⚠️ 本行原命令 `grep -c "DouZero"` 实测 **0**（日志里是小写 `source=douzero`）|
| **A7 的「下游超时 → `10007`」端到端** | **已验证** | **一次性隔离容器**（R508，**不碰常驻栈**）：`node:20-slim` 起一个 **accept 但永不响应** 的 TCP 服务 + 一次性网关指向它 ⇒ `HTTP=503` · `{"code":10007,"message":"Upstream service unavailable"}` · **耗时 5.03s**（= `GATEWAY_UPSTREAM_TIMEOUT_MS` ⇒ 走的是**超时**路径，不是连接被拒）；**正对照**：同一一次性网关指向**真实** user-service ⇒ `HTTP=404` `{"code":11004,…}`、**0.039s**。跑完 `docker ps -a --filter name=ftl-p14-` = **0** 残留、常驻栈仍 **8/8 healthy** |
| **socket.io 的「拒绝握手」语义** | **结案**（R510） | 依据 **R152 的既有实测** + **N15 的关闭**（已改 engine.io `allowRequest` ⇒ 超限客户端拿**传输层** `connect_error`，不再「连上即被踢」），**非本片实测**；原文见 `agent-briefs.md`「切片 7.2 新增的通用教训」第 3 条与「切片 P3 门禁实测」的 N15 行 |
| C20 的 `length` 错值 | **已验证** | **全量枚举**（不是抽样）：前端 `lastPlayedHand` 的消费者**只有 1 处** —— `apps/client/src/pages/table.vue:165` 的 `store.lastPlayedHand?.cards ?? []`，**只读 `.cards`**；另有 `stores/game.ts:102`（纯透传选择器）· `protocol/src/validate.ts:110-114`（**形状校验**：cards/keyRank/length 都是数字）· `protocol/src/views.ts:63`（类型声明）⇒ **无任何消费者使用 `length`** <br>⚠️ **订正（2026-09-28 · 片③）**：本行的**枚举已被协议 ④ 作废** —— `PlayerView.lastPlayedHand` / `lastPlayerIdx` 退役（换窗口 2 的 `recentActions`），上面列的客户端读点（`table.vue` 的 `store.lastPlayedHand?.cards`、`stores/game.ts` 的同名 getter）**均已迁移**（实测：`git grep "store\.lastPlayedHand" -- apps/client/src/` ⇒ 0 命中）。**原结论（「无消费者使用 `length`」）在写时成立、C20 也早已修复**；本注记只说明「这份枚举**不再反映现状**」，免得后来人拿它当依据。 |

**仍留下（1 条）**：

| 项 | 缺什么证据 |
|---|---|
| **生产网络隔离** | **仍无法验证 —— 需要部署环境的网络策略**（谁放行 3001–3005 / redis / mysql / douzero）才能判定；**仓库里读不出来**。⚠️ **本片的仓库层事实**（可复跑）：生产形态 compose **只发布门口 `80`/`443`**（`3000` **不发布**；2026-09-24 门口片 R1203 收口 —— 此前是「只发布 3000」）、`INTERNAL_SERVICE_TOKEN` **无默认值**（`docker compose --env-file /dev/null -f docker-compose.yml config` + 一次性生产形态容器的 fail-closed 实测，共 **104 项**（2026-09-24 门口片后 **131 项**）= `slice-07.2-deploy`）⇒ **编排层已收口**；**网络层未知**。⇒ 按 **R509** 从「未验证的偏差」改写为「**部署前提**」：**上线前必须确认「宿主机/集群只放行 `80`/`443`」—— `3000` 不发布**。 |

> **纪律（§5 第 4 条）**：本表**不是**「已排除」清单，而是「**还没验、但已写明怎么才能验**」的清单。
> 现在只剩 1 条，且它的验证条件**不在本仓**（在生产部署环境）。

## 5. 本表的维护约定

1. **关掉一条**：把判定改成「已关闭」并写**关闭者 commit**（`git log -S'<符号>' --oneline` 可查）。
2. **发现 A.2 没有的偏差**：追加为 **N 系列**，写清证据与归属；不要直接改 A.2。
3. **归属是「描述性」词汇，不是封闭清单**（R631 订正）。旧版本在这里写死了一批桶（`切片 8 / 切片 9 / 切片 10 / 切片 11 / 独立小片 7.1 / 独立小片（P3）/ 文档`，初版 `ab8f465` 立的），**那本身就是一处腐坏**：此后 §1.x 一直用出清单之外的写法，而清单没跟着改（与 §3「本表自己会过期」同一类病）。今天**实际在用**的桶（2026-09-17 从本文件逐行核出，不是照抄上句）：
   - **按切片**：`切片 8` / `切片 9` / `切片 10` / `切片 11` / `切片 7.2`（含 `切片 7.2-P0` / `切片 7.2-P1`）/ `独立小片 7.1` / `独立小片 7.2` / `独立小片（P3）`，以及此后同形态的 **`切片 P<n>`**（已在用 `切片 P9` / `切片 P10` / `切片 P11` / `切片 P12` / `切片 P13` / `切片 P14` / `切片 P15` … `切片 P25`）与 **`独立小片 P<n>`**（`独立小片 P3` … `独立小片 P8`）。
   - **按领域**：`后端（<service>）`（已在用 `后端（game-service）` / `后端（room-service）`）/ `前端` / **`测试基建`**（跨包测试基建，N46 起）。
   - **`文档`**；**无主**（已关闭且无人认领）写 `—`。
   - **写在哪**：§1.5 优先写**归属列**。既有行里把 `**归属**：X` 写在**证据列末尾**的只有 **N31 / N36 / N37 / N38** 四行 —— ⚠️ 取数时注意范围：`grep -nE '\*\*归属\*\*：'` 在**全文件是 7 处**（§1.5 的这 4 处 + N46 本身（写在归属列）+ §3 的一行 + **本条规则自己这一行**），**后两处不属于 §1.5**，别把它们算成证据；**N34** 写的是 `**归属与修法待裁**：`、**N6** 写的是 `**归属更正**：` —— 两个都是**无桶**的变体；**N39 完全没有归属标记**（它正文里的「归属」出自「pong 归属」）。两种写法都在用，新行**优先写进归属列**。
   - **怎么加桶**：出现新领域时，**在首次使用它的那一个 commit 里同时把桶补进这一条** —— 否则规则会再次悄悄腐坏（腐坏它的那次 commit 必须看得见）。
   - ⚠️ **它是约定，不是闸**：机械校验只管**判定**值集（`scripts/ledger-counts.mjs` 的 `VERDICTS`，见第 4 条）；**归属措辞不被脚本校验** —— 写错不会有任何东西变红。
4. **判定只用这四个值**：已关闭 / 部分关闭 / 仍开放 / 文档过期。
5. 「部分关闭」**必须**写清剩下的是哪一半 —— 这是本表最容易退化成「大概修过了」的地方。
6. **§0 的总览统计必须用 `node scripts/ledger-counts.mjs` 校验**（§1.x 是真源，§0 是手抄）：
   切片 7.2 收口时实测过一次漂移 —— C 区实际 27 行（C1–C28 去掉已撤销的 C21），§0 却写 26，
   连带「合计 61 / 仍开放 21」全错（真实 62 / 22）。脚本不一致就退出码 1，`--write` 打印可粘贴的建议行。

## 6. B 组（2026-10-26）

- **slice-33 / 全量真栈**：**已关闭**（2026-10-26 GitHub Actions run
  `40264759914` 成功，51m5s，38/38 切片 exit 0，baseline 全部 ≥ 下限；
  B 相关实测 slice-16 91 / 18 151 / 20 181 / 24 225 / 29 117 / 31 59 /
  32-agent 137 / 33 60）。合并 `origin/dev@ccc4efd6`（代理分润 39 提交）后，
  dev 已占 `slice-32` ⇒ B 片顺延 `slice-33-pdk-risk-gold`；config 种子迁移因
  `1796900000000` 撞号改号 `1797000000006-PdkRiskPlayerCountSeed`。本机 Docker
  不可用，按用户裁决改在 GitHub Actions 跑真栈：首轮 `40259979512` 在起栈阶段
  发现 slice-33 管理写桶（`ADMIN_WRITE` 30/5min 按令牌指纹）可预见红，主动取消
  并修复 `b23f7a95`（写段重登换令牌 + 起手 61s 清 IP 桶）；次轮 `40260432256`
  唯一红点 = dev 的 `slice-32-agent` 硬编码 94 键（合并后 101），修复 `69d9c74b`
  （代理片改 `CONFIG_KEYS.length`；slice-16 基线 87→91）后重跑全绿。
  真 MySQL 迁移 up/down 由临时 workflow（MySQL 8 service）run `40260576734` **成功**：
  config `1797000000006` 与 user `1797000000005` 均 up/down/up/down 通过；
  临时 workflow/脚本已删除（`59dc9490`）。
  合并后计数并集：protocol 101 键、active/IA 85、CONFIG_NOTES 85、简单控件 80。
  **2026-10-26 用户裁决先合 dev：`origin/dev` 已 ff 到 `f242b98b`；master 未合、未部署。**
- **机器人低档房资金水位**：**仍开放** —— 规划期已核对：bot 按全局最高档
  `max(baseScoreLevels) × entryMultiplier` 充值，低档房人类可从 bot 提取其全部余额；
  与 DDZ 同构，B 组按 D29 不改，经济面/反洗钱另立片。
- **旧 `risk_reviews` 行 `game_type` 默认 ddz**：**文档过期/已知限制** —— U5 显式选择；
  旧行的 `paodekuai`/`mixed`/`platform` 筛选可能漏，冻结保护用 reasons 兜底。
- **冻结②续旗覆盖范围**：**仍开放（观察项）** —— 冻结②只在用户进入本轮扫描并集
  （`applyScanResult` 被调用）时续 `risk:limit`；长期无对局的 throttled(auto) 用户
  若对侧玩法 SQL 持续失败 >7d，旗会自然过期（DB 行仍 throttled）。按 D21“无近期对局=
  非活跃风险”接受；若要求“DB throttled 永不失效”，需全量扫 DB throttled 行，另立片。

## 结算零头分给赢家片（2026-10-26，`dev` `a4ff7dbf`）

- **真栈 conformance 未跑**：slice-18 的 E/F 复算已同步，但需 Docker 真栈；留到合 `master` 权威轮。
- **覆盖率登记**：真栈 E/F 不保证命中 `R>0`（机器人截断是随机局面）；判别力由单测合成矩阵
  （C1/C3/C4/C4b/C5/C6/C6b）承担。
- **C8 只钉旧 double 实现**：「LRM + double」在协议可达输入下不可观测（P≤S、DDZ 双农民等 raw /
  PDK 单赢家）；BigInt 属硬化项（spec §1.3/§7）。
- **监控告警未加**：残差非 0 目前是面板 + ERROR 日志哨兵，无 Prometheus 规则（spec D3 口径）；
  若要求可报警，另立片加规则并同步 slice-16/18 规则计数。

## 血流成河平行玩法片（2026-12-01）

- **xzdd 多响重复删来源弃牌**：现行为是点炮多响时**每个**赢家都会从来源弃牌堆删除一张同型牌
  （可能删到更早的同型弃牌）。本片按 spec §4.3.2 **保留**该行为（血流 xlch 用显式
  first-winner，仅第一个赢家移除），登记为已知偏差，不在本片修；T4 报告有全文与回归锁。
- **截断明细不入历史**：实时 `game.balances.writtenOff` 是唯一权威展示；
  `game_records_mahjong` 不持久化截断明细，历史页不显示；若需历史，另立片加列。
- **`nonFlowerPig` 修正**：`huazhuPayees='nonFlowerPig'` 从 `[0..3]` 改为 eligible
  （排除已退场/已胡），属有意修正；默认 `active` 路径不变。
- **补位开关共用**：xlch 复用 `freeBotFillEnabled`/`goldBotFillEnabled`，两变体同时生效；
  上线前置需打开（否则 xlch 匹配可能凑不齐）。
- **荒庄退税收款侧 eligible 过滤（xzdd 合成边）**：spec §4.3.4 无条件用 eligible；
  真实引擎可达的 xzdd `wallEmpty` 下所有付款人都在 eligible（`isOut=0`），过滤是行为空操作。
  仅合成会话可构造「先付杠后胡」的 isOut 付款人（旧代码退款、新代码不退）；按 spec 保留
  无条件过滤，不按变体加门。T7 审查裁定。
- **xzdd 记录 `resultSummary.huazhuSeats` 口径变化（T8）**：改为取 `settleMahjong` 真值后，
  xzdd `threeWinners`/`wallEmptyWithHu` 的记录信封不再用「手里有缺门牌」启发式列花猪。
  可达变化仅限内部冗余字段：玩家侧 `game.finished.huazhuSeats` 与 DB `huazhu_seats`
  一直取结算真值，无 UI/资金影响。按 spec §4.4 单一真源保留，不加 variant 门；
  补 xzdd `threeWinners` 回归钉住新语义。
- **xzdd 结算页输赢音效改按净分（T31）**：标题早已按净分，音效原按 winnerSeats；统一后
  xzdd 窄边（非赢家净正，如杠分/查叫收入）从 Lose 音变 Win 音，属 D15「文案/音效按净分」
  的一致性修复（不按变体加门）。花猪座的 `!huazhuSeats` 排除为附带的不可达边。
- **截断明细展示对 xzdd 金币房同样生效**：`game.balances.writtenOff` 是服务端真实事实的
  增量展示，不改变结算语义。

## 麻将两变体完整平行配置片（2026-12-05）

- **`sbr_gold_off` 已裁决并修复（2026-12-06，用户裁决 A）**：原缺陷 = `failPdkStart` 默认
  **retryable**，而匹配扫描器在每个 claim TTL 后把票据重新成组 ⇒ 配置长期不可开局时玩家每
  30s 收一条 10007「正在重试」提示，且不断产生孤儿 waiting 房（可无限循环）。修复 =
  `rooms.start.ts` 对 `sbr_gold_off` 传 `fatal:true`（与变体关闸同形）：**一次终局**取消 +
  10007「已取消」+ 清票 + 归池；`rooms-start-mahjong` 用新契约钉住，slice-39 ⑥ 改为断言
  「文案已取消 / 金币队列与 `match:meta` 归零 / 无 `room.matched`」。
- **旧客户端顶层 `games.mahjong` 是 xzdd 镜像**：`enabled = 总闸 && xzdd.enabled`，旧客户端只能
  进血战；**xlch 必须保持暗（`game.mahjong.xlch.enabled=false`）直到新 H5/APK 全量**，否则旧 H5
  会拿血战档位/场次误入血流。
- **xlch 缺 `rakePercent` 默认 0**（`gameInt` 的固定 fallback，**不回退 xzdd**；与
  `entryMultiplier` 的 xlch→xzdd 回退口径不同）。迁移 `1799000000000` 会把旧共用抽水复制到
  两变体，开闸前 `game.mahjong.xzdd.rakePercent` / `game.mahjong.xlch.rakePercent` 两键都在位。
- **`game_start_failures_total{reason="xzdd_off"}` 是新增有界标签**（B4：xzdd 变体关闸 fatal；
  `xlch_off` 序列不变）。外部 Grafana/告警面板若按 reason 枚举展示，需要加一档。
- **迁移升级夹具的 finally 兜底只恢复 `platform_config`**（整表 `mysqldump`），不恢复
  `migrations_config`。当前安全：up 是 `INSERT IGNORE` 幂等，恢复后的键面就是新键面，
  缺失的迁移行被重启重跑时是空操作；若未来 up 改为非幂等写，兜底需同时恢复迁移行。

## 麻将 v20 碰杠左竖排 + 听牌居中片（2026-12-06）

- **听牌由 v19「贴手牌左缘 2×5」改为「1 行×9 居中」**：v19 基线（128.76/10.76）被 v20
  supersede；新基线 = 与自家河纵向 4.0px、与左家牌河块横向最紧 16.67px（8 列）/95.01（12 列）。
- **自家碰杠不再居中**：全部贴手牌左缘竖排（column-reverse，底对齐 614），`contentW` 语义
  变为纵向总高（与侧家 lane 同轴）；v2/v15 的「自己 contentW 为横向宽度」不再成立。
- **自家河只随听牌带上移**（+45 带 ⇒ ownRiver.top 500→451）；碰杠不再推高牌河（与 v15/v19 不同）。
- **已知边界登记**：u<≈0.377 极小画布「听 N 张」标签（固定 12px）可蹭自家河角 ≤2px；现实机型不触发。


## 麻将牌桌 v21 布局重构片（2026-12-14）

- **callout 槽 x 以原型代码为准 1162..1314**：spec §2 D11 / §3.1 原写 1166..1318 与原型代码
  差 4px；已同步修正 spec 与原型注释（不改变布局 checks/截图）。
- **D9 等待态决策带例外**：exchange/lack 已提交等待渲染只读等待带（D12/D13/§3.4/handoff 要求）；
  play 等待他人 / claim 非我 active / 托管不渲染；spec §8 已加补充裁决。
- **exchangeResult 防泄漏**：不加入 conformance 全局 `LEAK_KEYS`（本人 lack 视图合法携带），
  改为 `exchangeResultIsolationViolations` 四座隔离纯函数 + driver 捕获 lack 视图/提交牌 +
  slice-36 断言；robot view 由 `buildRobotInput` 剥离；record/settlement 断言无该字段。
- **lack 决策带紧凑布局**：带 exchangeResult 时摘要缩略图 16×24 与定缺标题同处 28px header 行，
  满足 560×122（真浏览器 trayOverflow=0）；SeatCallout 收紧 main 26px/chip 牌面 14×21 以容 88px 槽。
- **drawnSlot 来源**：优先使用 play 当前行动者本人视图 `lastDrawTile`（覆盖杠后补牌手牌数减少），
  回退到 13→14 长度+1 启发式；直接挂载 14 张快照无标记保持 drawnSlot=false。
- **真栈 conformance 未跑**：本机无 `docker`（command not found），`slice-36-mahjong` 真栈未执行；
  conformance 纯函数单测 58 与 lint 绿；已登记。

## 麻将牌桌响应式布局片（2026-12-15）

- **最大拉伸上限 1800×1100（设计画布 px）**：用户 2026-12-15 确认；公共入口设计画布
  `Wd=W/u`、`Hd=H/u` 必有 `Wd=1334` 或 `Hd=750` 至少一边成立（frame 只落在
  `{FW=1334,FH∈[750,1100]} ∪ {FW∈[1334,1800],FH=750}`）；超限后按上限居中，多出空间为对称绒面缓冲。
- **16:9 物理口径偏差**：精确逐值冻结仅针对比例恰为 1334:750 的画布（1334×750、2668×1500）；
  物理 16:9（如 1280×720、1920×1080）经 `layoutMetrics` 得设计画布 1334×750.375（基准比例
  1334/750≠16/9），`dy=0.1875` 设计 px，顶/底锚点视觉偏差 ≤0.5 物理 px，自动化以 0.5px 容差
  核验；环中心代数抵消不变。
- **`rects.bar` 唯一特例**：不走 `(ox+x)*u`，输出恒 `(0,0,W,64u)` 贴顶全宽；其余全部嵌套输出按
  offset+design 变换（含 `designW/designH/frameW/frameH` raw 必返字段）。
- **数字容差**：frame checks 0.01/0.02；输出 inside 0.01；物理 vs 设计画布×u 等价 0.05
  （u≥3 `0.005*(1+u)+0.01+eps`）；分数宽度 close(0.01)。
- **输入归一**：`discards` 补 `Number.isFinite` 守卫（Infinity/NaN→0）；`handCount`/`tingCount`
  沿用 v21 守卫；原型同步。
- **已知边界**：conformance 真栈本机无 Docker 未跑（纯函数 58 + lint 绿）；真浏览器 9 张截图
  覆盖 16:9/19.5:9/2.17:1/20:9/4:3/claim/lack，全部 broken=0、控制台 0 错误、无溢出、DOM rect
  与 layout 对齐；截图拍摄于 `2429bf6b`，后续 `37c4f5ed` 仅注释/非有限 discards 守卫/额外 checks/
  测试（不改变合法输入渲染），修复后已复跑全量验证与 H5 真构建。

## 麻将牌桌 UI 修复片（2026-12-15）

- **PlayActions 多杠 picker item min-height 48→40（u×hs）**：独立审查 + 真浏览器基座
  1334×750 实测 4 项 2 行 picker 外高 118（2×48+gap6+padding12+$ftl-hairline border 4），
  `slot2.top=514` ⇒ 底部 632，压手牌（top 630）2px、压抬升选中摸牌（top 620）12px；
  改项高 40 ⇒ 外高 102、底部 616（距选中摸牌顶余 4），1280×720 hud1.042 底部 612.4
  （余 8），窄帧/高屏不撞 calloutRight；真浏览器 44 景复验 picker 重叠 0。
- **真浏览器子元素 rect 门禁用组件根元素作原子叶节点**：uni-app H5 的 `<image>`/`<text>`
  渲染为 `uni-image`/`uni-text` 组件，内部 inline `<span>` 的字体度量盒（约 1.34×font-size）
  不代表可见盒，逐内部节点会误报 callout 文本越界 0.5–0.95px；改用 `.mj-tile`/`UNI-TEXT`
  为叶节点，其余文本/牌面/按钮/槽位仍逐叶查包含与两两不重叠。
- **验收证据**：656 几何原型 ALL GREEN；client 2092 tests + lint；protocol 388 / shared 569 /
  game-service 306 / conformance 58 + lint；build:h5 DONE；真浏览器 44/44（DOM 最大偏差
  0.01 物理 px、tray/callout overrun/overlap 0、Hub 最小余量 5.05px、picker gap ≥14px）。
- **部署**：2026-12-15 推 dev `96bb5860` → tag `dev-96bb586` 部署测试服成功；回滚点 `dev-024f566`。

## 红中麻将后台规则分组表单片（2026-12-20）

- **取代 S1 Task10 红中临时 JSON 原值编辑器**：S1 交付的 `buildHzRulesJsonEditor` 改为方案 A 纯分组结构化表单
  `buildHzRulesEditor`（`HZ_RULES_FORM` 四组 + 复用 `MAHJONG_RULES_FORM` 顶层 8 组；固定 `preset='chengdu_hz'`，
  保存保留 `rulesVersion`/`hz`/未知字段，依赖禁用/提示 + 前端预校验 + 服务端 `parseHzRules` 兜底）。
  原 S1 计划 `docs/superpowers/plans/2026-12-19-mahjong-hz-variant-s1.md` Task10 的 JSON 编辑器表述以本片为准。
- **协议导出 `HZ_RULE_DEPENDENCIES` 作为依赖真源**：`parseHzRules` 语义/错误文案不变，32 组合真值表 + 首错顺序测试锁定；
  门禁 `admin-hz-rules-form.gate.test.ts` 锁定 `HZ_RULES_FORM` 字段/默认值/枚举/依赖与协议一致。
- **范围**：不改协议引擎/后端/客户端；仅 admin 表单、静态闸、探针、文档与协议依赖导出。

## 红中麻将 S2 引擎实现片（2026-12-20）

- **交付**：癞子分解器（必填 options + null 快路径）、`wildcard.ts` 唯一 helpers、`features`/`scoring` 按 §4.2.3 特征化、
  `ting` 统一计算与红中候选门控、`checkHu` 红中总闸、默认红中弃牌/暗杠门控、结算口径测试、视图听牌缓存、
  独立暴力 oracle、固定夹具性能基准；S1 运行期与读侧硬闸在 V1 全量验证 + 主代码审查后移除（`10c49e1`）。
- **偏差/裁决**：
  - hz 性能路径使用内部紧凑结构 `collectHuCompact` + 等价快速 fan/最佳分解选择（`scoreCompactHuFan`/`scoreBestHandCompact`），
    不改变公共 `huDecompositions` 完整契约与代表分解；等价性由 `hz-compact-equivalence.test.ts` 31 例锁定；
    `scoreNamed`/`scoreAdditive` 统一复用 fast 评分公式，`namedBase` 选主番公式收敛到 `pickNamedBase`。
  - 性能基准夹具：同用 hz 默认规则且无红中作基线；base13 为九莲（含红中候选 10 waits），base14 在 spike 后由单分解
    `11112345678999m` 改为多分解代表 `11223344556677m`；hz13 ratio 实测 6.9–8.5×、单次远低于 50ms。
  - 协议仅新增 `MahjongMeldView` 可选 `effectiveType/wildcardCount` 类型；值域校验/构造/客户端归 S4/S5。
  - 视图缓存契约 = session 对象 + `version`（返回 tiles/seats 拷贝）；所有变更路径须 bump version（生产 actions 已 bump，
    `loadSession` 新对象自然 miss）；`claimsForMe` 红中补杠在 `!meldable` 时过滤。
  - 输出分解的 `sets`/`effectiveHandTiles` 在同结构将牌构成变体间共享（只读约定，共享 tile 对象冻结）；外部不得原地修改。
  - 红中两变体种子/探针/默认配置仍 `enabled=false`；S3–S7 完成前禁止开启（S3 已完成，后续门禁见下条 S3 记录：S4–S7 前禁止开启）；`rooms.service.create` 保留配置驱动 hz 开关检查。
- **验证**：V2 全量 protocol 460 / shared 713 / game-service 330 / config 515 / room 1198 / conformance 62 /
  admin 877 + 4 探针 / client 2216（app-endpoint 既有环境错误）/ user-service 459（2 auth suite 既有 bcrypt 环境错误）；
  lint 通过；性能与 oracle 数值见 S2 plan 完成记录。
- **已知边界**：S3（已完成，见下条 S3 记录）；S4 useInClaims；S5 meldable/discardMeldable 完整字牌副露；
  S6 exchangeable；S7 客户端/后台完整规则章节/conformance 新 slice。

## 红中麻将 S3 红中/癞子交互实现片（2026-12-20）

- **交付**：`canDiscardWithRules` 弃牌合法性唯一真源（`discardable=false` 兜底/缺门优先/`xlch_hz` 已胡摸红中放宽）；`discard`/`autoAction` 共用谓词与错误、`selfDrawHu`/`autoAction`/`view.claimsForMe` 校验 `lastDraw.seat`；`discardHuable` 红中弃牌响应/过水 `tileType=31`/杠后补红中 `gangShootSeq` 转移与退回/抢红中杠 `asWinningTile` 真值表/`asWinningTile=false` 无死锁/`tingIncludesRedDragon` 四端口与结算组合零和锁定；客户端 `MahjongBoard` drawOnly/红中兜底最小同步；文档、doc-sync 锚点、admin 开闸提示与静态闸推进到 `S4–S7`。
- **偏差/裁决**：
  - 服务端弃牌规则集中在 shared `lack.ts` 的 `canDiscardWithRules`（hz 双门控由调用方 `sessionHzRules` 传入）；客户端仅做展示性镜像谓词（`isHongzhongVariant` + `preset==='chengdu_hz'` + `hz`），服务端权威。
  - 既有行为缺口登记（不属 S3 修复）：`passedHu` 不在摸牌时清空；`addedGang` 开抢杠窗口前不校验手牌确有第 4 张；`ting` 红中候选只按手牌计数（S5 红中字牌副露后复核）；红中一炮多响物理弃牌 L-2。`lastDraw.seat` 校验为 S3 审计补强（与既有状态不变量一致，异常态不产出被拒动作）。
  - 范围边界：未实现 S4 `useInClaims`/协议字段值域/记录 schema/客户端副露；未实现 S5 `meldable`/`discardMeldable` 完整字牌副露/暗杠/补杠/杠分/番型与按钮（仅沿用 S2 门控与 `meldable=true` 现有 `addedGang` 抢杠基本路径验证）；未实现 S6 `exchangeable`；未实现 S7 完整交互/后台/conformance 新 slice。
  - 红中两变体种子/探针/默认配置仍 `enabled=false`；**S4–S7 完成前禁止开启**（S4 已完成，后续门禁见下条 S4 记录：S5–S7 前禁止开启）；`admin/app.js` 帮助文案与 `verify-admin-static.mjs` 仅同步开闸提示，不改后台表单结构/字段。
- **验证**：protocol 460 / shared 767 / game-service 342 / client 2226（既有 app-endpoint `.mjs` 环境失败区分，2 skipped）/ admin static 878 + config-tabs/mahjong-rules/hz-rules 探针 / shared·game·client lint 通过；`hz-oracle`/`hz-compact-equivalence`/`hz-performance`（阈值未放宽，单独运行连续通过；全量并发下曾出现 base 中位数抖动导致 ratio 偶发超阈值的环境性波动，重跑全量通过）。
- **代码审查**：独立 reviewer 无 Critical，3 Important（非放宽 `xlch_hz` 边界、`xlch_hz` 响应/结算覆盖、台账/完成记录）+ 5 Minor 已修复/补测（`4f8f536`）。
- **已知边界/下一片**：S4 `useInClaims` 副露模型 `effectiveType/wildcardCount` 值域校验、天然优先消耗、补杠 effectiveType 匹配、记录 schema、客户端副露展示；随后 S5/S6/S7。

## 红中麻将 S4 useInClaims 副露实现片（2026-12-20）

- **交付**：协议 `assertMahjongMeldView`（hz `effectiveType 0..31`/`wildcardCount 0..3`/组合与癞子副露形状校验；普通变体禁止字段；view/settlement/user-service 复用）；shared `makePeng/makeMeldedGang` 天然优先+红中补足、`makeAddedGang` 按有效牌型保留字段/天然补杠、`canPeng/canGangFromDiscard` `useInClaims` 门控、`addedGang` 最新有效牌型匹配+手牌校验+抢杠联动、`allowOverFour` 边界锁定、`claimedTile` 深拷贝；game-service `claimsForMe` 补杠按有效牌型最新去重；user-service 记录副露 schema 校验；客户端 `meldKey`（effectiveType+可选 index）、`parseMeldKey` 3/4 段、`claimSource`/`hiddenIndices` 有效牌型与 claimedTile、Board/useTableSound 索引；文档/admin 开闸提示推进到 `S5–S7`。
- **偏差/裁决**：
  - `allowOverFour=false` 依总设计 §4.2.2 仅在分解器/ting/oracle 过滤，claims 阶段不预拒绝；补测试锁定超 4 有效同型的分解被过滤。
  - 客户端副露展示继续渲染实际牌面（天然+红中+claimed），不新增视觉/计时器；`meldKey` 第 4 段 index 仅调用方传参时追加（3 段旧格式/parse 兼容）；`claimSource` 按有效牌型与最新碰匹配，`addedGang` 同步取最新。
  - 协议校验新增癞子副露形状约束（wc>0：peng 3/gang 4、红中数=wc、至少 1 天然有效牌且牌型=effectiveType），拒绝畸形出站/记录数据；`claimedTile` 缺省时客户端按有效牌型隐藏。
  - 未实现 S5（`meldable`/`discardMeldable` 完整红中字牌副露/暗杠/补杠/杠分/番型/按钮）、S6（`exchangeable`）、S7（完整交互/后台/conformance）；红中种子/默认配置保持 `enabled=false`。
- **验证**：protocol 466 / shared 786（oracle+compact 34、performance 单独通过阈值未改）/ game-service 348 / user-service record 18 / room-service record-mahjong 3 / api-gateway proxy 63 / client 2235（app-endpoint 既有环境失败，2 skipped）/ admin static 879 + 3 探针 / lint 通过。
- **代码审查**：独立 reviewer 无 Critical/Important；7 Minor（注释、协议癞子形状校验、claimedTile 回退、负例隔离、测试缺口、客户端展示断言、占位标题）已修复/补测（`1d7f631`）。
- **已知边界/下一片**：S5 `meldable`/`discardMeldable` 红中字牌副露/暗杠/补杠/杠分/番型及 `claimsForMe` 按钮；随后 S6 `exchangeable`、S7 收口。

## 红中麻将 S5 meldable/discardMeldable 红中字牌副露实现片（2026-12-20）

- **交付**：`assertMahjongMeldView` 补 `et=31,wc=0` 形状（kind/全红/碰3杠4/禁 claimedTile）；shared `MeldWildcardOptions.useInClaims?/redDragonMeld?`、红中字牌碰/直杠 `et31,wc0`、`makeConcealedGang wordDragon`、`makeAddedGang` 红中碰补杠、`canPeng/canGangFromDiscard` 红中目标 `discardMeldable&&meldable` 双门控、`claimMeldOptions` 显式 `useInClaims/redDragonMeld`；view 4 天然红中暗杠候选；杠分/杠上炮三策略/结算零和/番型根/perGang 测试；客户端红中按钮/暗杠牌背/牌河隐藏测试；文档/admin 闸门推进 `S6–S7`。
- **偏差/裁决**：
  - 红中字牌副露统一 `effectiveType=31, wildcardCount=0`、无 `claimedTile`；暗杠客户端保留既有 4 张牌背约定（不破坏普通暗杠视觉）。
  - 听牌红中候选按总设计 §4.2.4 维持仅数手牌红中<4（D10），己方红中碰/杠后仍列红中；关闭 S3 台账遗留复核项，S3/S4 测试未改；若改为全可见计数需另立片同步。
  - 杠上炮测试拆分：红中字牌杠耗尽 4 红、补牌不可能红中，用「红中字牌暗杠 + 杠后补非红中被胡」验证 `ref` 指向红中字牌 gang 与 gangTransfer 三档；S3 数牌杠+红中弃牌组合仅作回归。
  - 未实现 S6（`exchangeable`）、S7（客户端完整交互/后台/conformance）；红中种子/默认配置仍 `enabled=false`。
- **验证**：protocol 466 / shared 800（oracle+compact 50、performance 单独通过阈值未改）/ game-service 357 / user-service record 18 / room-service record-mahjong 3 / api-gateway proxy 63 / client 2240（app-endpoint 既有环境失败，2 skipped）/ admin static 879 + 3 探针 / 各包 lint 通过。
- **代码审查**：独立 reviewer 无 Critical/Important；5 Minor（伪造 claim 精确错误、rob 无 transfer/refund、直杠/补杠视图记录出站、perGang 计分、JSDoc/占位标题）已修复/补测（`d150118`）。
- **已知边界/下一片**：S6 `exchangeable=true` 协议形状放宽/引擎校验/出站/客户端选牌/自动选牌；随后 S7 完整客户端交互/后台/conformance 收口。

## 红中麻将 S6 exchangeable 换三张红中实现片（2026-12-20）

- **交付**：protocol 新增 `isValidMahjongExchangePick(tiles, allowRedDragon)`（长度 3 + 合法四川数牌/精确红中 + 非红中同花色，不校验手牌归属），动作 `game.play` `exchange` 仅形状校验不校验同花色（混合花色协议层通过、引擎权威拒绝），出站 `exchangeResult.myPick` 按 hz variant + `preset='chengdu_hz'` + `exchangeable===true` 允许红中（缺字段/坏规则/普通/tdh/sx/错配 preset 按 false）；shared `validateExchangePick(hand, tiles, rules)` 接管形状/手牌归属校验、`exchangeHands(..., rules)` 与 `actions.ts` 传 `s.rules`、`autoExchangePick` 仍只选数牌同花色；客户端 `MahjongBoard` 红中点击/`exchangeReady` 复用协议函数与 `exchangeable` 门控、`MahjongDecisionTray` 可选副标题；视图/34 位记录保留红中；文档 §8 补 S6 完成语义、doc-sync/admin/verify 开闸推进到 `S7 完成前禁止开启`。
- **偏差/裁决**：
  - 协议旧测试契约更新：`mahjong.test.ts` 混合花色 exchange 由协议拒绝改为协议通过（引擎测试断言 `ProtocolError`）；客户端 S3「换三张阶段不被红中兜底拦截」夹具改为 `discardable=false + exchangeable=true` 以匹配 S6 新契约（`exchangeable=false` 红中不可选）。
  - 出站旧行为核对：旧 `validate.ts:690` `assertTile` 默认 `'sichuan'`，全变体均同花四川数牌限制；新 `allowRedDragon=false` 与旧一致，仅 hz `exchangeable=true` 放行红中；`hzExchangeableFlag` 同时要求 `preset='chengdu_hz'` 对齐引擎/客户端双门控。
  - `autoExchangePick` 合法 13 张手牌至多 4 红中 ⇒ ≥9 张数牌必有 ≥3 同花，异常手牌维持抛错不回退红中（总设计 §4.2.1「理论上不会」）；`validateExchangePick` 只信任 rules，会话入口强制 `assertMahjongRulesVariant` 不变式并补错配负测。
  - 未实现 S7（客户端完整交互/后台完整章节/conformance 新 slice）；红中种子/默认配置保持 `enabled=false`、`exchangeable=false`；未提交 `AGENTS.md`。
- **验证**：protocol 476 / shared 813（oracle+compact；performance 单独 1 pass 且全量重跑通过，阈值未改；首次全量出现 base 中位数抖动 ratio 11.38x 环境性波动，同 S5 记录）/ game-service 362 / user-service record 18 / room-service record-mahjong 3 / api-gateway proxy 63 / client 2249 passed + 2 skipped（既有 app-endpoint `.mjs` SyntaxError 环境失败区分）/ admin static 881 + 3 探针 / 各包 lint 通过 / doc-sync 17。
- **代码审查**：独立 reviewer 无 Critical/Important；4 Minor：M1 已修复（Board 已选红中可点击取消）、M2 已修复（shared hz 缺 hongzhong 容错）、M3 登记（shared 未单列 xlch/xlch_hz 动作流，路径无关且出站/客户端/全量回归覆盖）、M4 已同步文档；修复提交 `c79577b`。
- **已知边界/下一片**：S7 客户端完整交互、后台表单/探针完整红中章节、conformance 新 slice、全量收口；既有缺口（`passedHu` 不清空、红中一炮多响物理弃牌 L-2）沿用登记。

## 红中麻将 S7 客户端/后台/文档/conformance 收口片（2026-12-20）

- **交付**：客户端 `lackRecommendationOf` 纯 helper（只统计万/筒/条，红中忽略）、Settlement hz 文案（红中血战到底/红中血流成河/成都红中预设）、GameRuleDialog/History/Board hz 测试；后台 `HZ_RULES_FORM` 分组 note 已完成口径、`admin/app.js`/`verify-admin-static`/protocol gate 发布顺序+暗上线文案（种子与默认 `enabled=false`/`exchangeable=false` 不变）；`docs/games/mahjong.md` 新增 §3B 红中变体完整章节、§8 门禁整句重写与 doc-sync 5 处旧断言更新+S7 锚点；conformance `slice-42-mahjong-hz`（两变体免费匹配/112 牌 60 墙/换三张/整局结算/34 位记录/显式 PUT 两变体 rules 与 finally 还原 GET 自证）+ `mahjong-driver` 可选 `stepTimeoutMs` 与 hz `discardable=false` 红中兜底 + run.ts/package.json 注册与单测。
- **偏差/裁决**：
  - 客户端视觉样式/动画/提示按总设计 §7/§11.3 未定义新规范，S7 不做重设计（仅展示性收口与测试）；红中种子保持暗上线。
  - conformance 本机无 Docker CLI（`which docker` 不存在），slice-42 按 slice-40/41 先例仅做实现/注册/build/test/lint，真栈未跑；`baselines.json` 的 slice-40/41/42 条目待合 master 权威全序轮回填并校验 `check-baselines full`（不在本片伪造回填）。
  - code review M5：定缺 helper 测试锁定推荐输出，`counts[t.s]++` 越界写法过滤作为实现/审查约定；不增加内部实现断言。
- **验证**：protocol 476 / shared 814（含 doc-sync 18、oracle/compact/性能）/ game-service 362 / config-service 515 / room-service 1198 / user-service 463 passed（2 auth bcrypt 既有环境失败）/ api-gateway 511 / client 2255 passed + 2 skipped（既有 app-endpoint `.mjs` 环境失败）/ conformance build+70+lint / admin static 886 + 4 探针 / 各包 lint 通过。并发执行两包全量曾 1 项环境性失败，串行复跑全绿。
- **代码审查**：独立 reviewer 无 Critical/Important；5 Minor：M1 driver 非已胡红中兜底推广+注释、M2 driver xzdd_hz/stepTimeoutMs 单测、M3 slice-42 终局视图断言、M4 plan/docs 同步与 baselines 待回填登记、M5 helper 单测约定；修复提交 `00cd669`。
- **已知边界/后续**：S7 为最后一片；新视觉动画/提示或强制客户端版本机制如需另立项；既有缺口（`passedHu` 不清空、红中一炮多响物理弃牌 L-2）沿用登记；红中两变体仍默认暗上线，开启须按发布顺序（先升级全部服务/网关/后台）并经确认。

## 后台麻将总览页优化（方案 A，2026-12-20）

- **交付**：麻将组新增「麻将总览」域/左树叶（`mahjong-overview` / `nav-cfg-mahjong-overview-btn`）；总览页顶部唯一可编辑「麻将总开关（影响全部 6 个变体）」卡 + 大厅可见条件说明 + 6 变体只读状态表（变体开关/三场次/档位表/规则/大厅可见性与缺失项/进入配置跳转）；搜索态总闸改只读卡片并引导回总览；变体页去组头总闸卡、保留本变体开关键卡与 5 状态只读引导；`mahjongVariantState` 纯函数；计数规则（总览计数=总闸键数，变体计数不含总闸）；探针/静态闸/文档/doc-sync/台账同步。提交 `a36c184`、`a129ca5`、`7707afc`、`4aaacc1`、`519a6ab`。
- **偏差/裁决**：
  - 按用户要求总览页是域视图唯一可修改 `game.mahjong.enabled` 的页面；搜索态命中总闸时改为只读卡（无 input，按钮跳总览），不再搜索态直接 PUT。
  - 总闸键未下发时总览叶隐藏且变体页不出「去麻将总览」死按钮；rooms 页签无已下发键时不出「去『场次开关』」按钮。
  - 可见条件严格按用户确认的四条件（含档位表非空）；客户端 `isMahjongVariantPlayable` 对 xzdd 旧回落较宽松的差异记录于 spec，不改客户端/后端；档位/规则列用 `未下发` 区分快照缺键与空/坏值。
  - 变体页状态优先级 `master-off > variant-off > rooms-off > levels-empty > visible`，避免变体关闭时误报「变体已开」；档位表为空不误报「当前已开放到大厅」。
  - 范围边界：仅改 admin 前端、探针/静态闸、文档/测试与流程产物；未改配置键/后端契约/默认值/玩法；红中两变体仍默认暗上线（`enabled=false`、`exchangeable=false`）；未提交既有 `AGENTS.md`。
- **验证**：admin static 949 checks / config-tabs probe 192 / mahjong-rules 123 / tdh-rules 70 / hz-rules 416 / protocol 476（38 files）/ shared 815（70 files，doc-sync 19）/ shared lint 通过。
- **代码审查**：独立 reviewer 无 Critical/Important；4 Minor（总览职责注释、静态闸关键文案以运行时探针兜底、探针补无场次键防死按钮且变体 confirm/tail 沿用既有纯函数测试、流程记录）已修复/登记（`519a6ab`）。
- **已知边界/后续**：总览机制当前仅麻将组服务，其它组新增 `groupHeaderKeys` 须同步提供总览域；静态闸关键文案子串断言以运行时探针为准；既有红中/麻将缺口（`passedHu` 不清空、红中一炮多响物理弃牌 L-2）沿用既有登记。

## 麻将通用 profile 选项层与换三张大厅选项（2026-12-21，已完成）

- **交付（已提交）**：protocol 不可变 profile 注册表（base profile + 成都四变体换三张 on/off option profiles）、`room.match/join/matched/state_update/RoomInfo` 可选 `profileId` 与校验、4 个 `game.mahjong.<v>.exchangeThreeSelectable` 配置键（默认 false、严格 boolean）；config-service 迁移 `1799600000000` 与客户端变体下发、admin 配置行/备注/静态闸（174/158/141）；room-service option profile 队列键/解析/取消、房间入房 profile 相等校验、`rooms.start` 规则覆盖与 selectable 门禁、match/join router 校验、`room.matched/state_update` 透传 profileId；客户端 profile 选择 store、大厅成都四卡内换三张开关、规则弹层覆盖、match/create/join/rematch profileId 透传与房间过滤/标签；文档 §8 174 键与换三张大厅选项说明；doc-sync 20。
- **实现偏差/裁决（相对 v3）**：
  - 采用 4 个 per-variant 简单布尔配置键（而非单一结构化 `game.mahjong.profiles` 键），沿用现有 admin 简单行/严格解析；profile 注册表仍为通用底座。
  - wire 保留 `variant` 作为 base profile 标识，option profile 显式携带 `profileId`（base 省略）；完整强制 profileId/删除 variant 与单入口聚合留后续切片 C。
  - 房间冻结 `profileId`（option 不漂移）；其它规则仍按现有开局读取语义；未持久化完整 rules JSON。
- **最终全量验证（2026-12-21，HEAD 基于 `72e193b`）**：protocol build + 39 files/481 passed + lint；shared build + 70 files/816 passed + lint（comment-stripping gate 本次未超时）；config-service 27 files/517 passed + lint；room-service 70 files/1206 passed + lint；game-service 47 files/362 passed + lint；client 162 passed + 2 skipped files（2261 passed / 2 skipped），仅既有环境失败 `test/app-endpoint.test.ts`（0 test，`.mjs` SyntaxError，基线既有）+ `vue-tsc --noEmit` 通过；admin static 953 checks；探针 config-tabs 192 / mahjong-rules 123 / tdh-rules 70 / hz-rules 416 全部通过。无回归，无需修复提交。
- **代码审查**：独立 reviewer 无 Critical；2 Important（room.matched/state_update 透传 profileId + 补路由/组件测试；现已修复 `770588a`）、6 Minor（注释错挂/实现细节/matching 门禁/备注文案/台账/WS 非麻将 profileId 校验）已修复或登记。
- **收尾状态**：工作区仅剩既有 `M AGENTS.md`（未提交/未覆盖）；spec §7 / plan 完成记录已更新并提交（`4257a77`）；`dev` 已推送 origin；测试服部署 `dev-4257a77` 成功（images 构建 run `50738074450`，冒烟三条第 2/60 次通过，钉 IP `ssh.yobeeo.com → 119.28.232.11` 复核 `/api/health` 200 与 `/admin/app.js` 逐字节一致 sha256 `26721eb1cb71…`）；部署后本台账收尾提交仅文档变更。

## 后台「换三张模式」四态合并（方案 B，2026-12-21）

- **交付**：成都四变体规则卡内把 `rules.exchangeThreeEnabled` 与 `game.mahjong.<v>.exchangeThreeSelectable` 合并为单个「换三张模式」四态控件（固定关/固定开/玩家可选默认关/玩家可选默认开）；隐藏 selectable 独立简单行（域渲染/页签/搜索过滤，搜索命中映射到规则卡并去重）；规则卡按需双键保存（仅 selectable 变只写 selectable，双键先 rules 后 selectable，失败静默回滚 rules/回滚失败提示，401 不回滚，saving 防重入，移除未知走共享保存并失败复位 removeUnknown）；`putConfigKey` 支持 quiet；更新 8 条 CONFIG_NOTES、`docs/games/mahjong.md` §8 与 doc-sync；探针/静态闸同步（静态闸 962 checks；探针 192/183/70/492）。不改配置键/默认值/迁移/协议/服务端/客户端/键数。
- **审查**：设计对抗（阻断 1/高 6/低 5）、计划对抗（阻断 3/高 6/低 4）均已处置；代码审查无 Critical，Important 1（saving 早返回致 removeUnknown 残留）于 `a3cfdfa` 修复并补测；Minor 回滚 401 提示、探针等待/断言、文档静态闸计数（6 处）已处置。
- **提交**：`190dc8b`（spec/plan）、`7b118fd`（实现+探针/静态闸/文档）、`a3cfdfa`（代码审查修复）、收尾文档提交。
- **验证**：admin static 962；config-tabs 192；mahjong-rules 183；tdh-rules 70；hz-rules 492；protocol 481 + lint；shared 816 + lint（并行首次 1 项失败，单独复跑全绿；doc-sync 20）；工作区仅余既有 `M AGENTS.md`。
- **已知边界**：双键保存非事务（回滚 best-effort）；模式控件在结构化卡内无旧简单行 drafts；左树叶计数仍按底层键数；xzdd/xlch 缺 exchangeThreeEnabled 不渲染不写入；hz 缺/坏回落 DEFAULTS（true）；坏 selectable 不自愈。单入口/强制 profileId 留切片 C。
- **部署**：`dev-8ed9100` 部署测试服成功（GitHub images 构建 run `50804174470`；冒烟三条第 2/60 次通过；钉 IP `ssh.yobeeo.com → 119.28.232.11` 复核 `/api/health` 200、`/admin/app.js` 与 tag 逐字节一致 sha256 `c53942f21732…`）；部署后本记录提交仅文档变更。

## 麻将「换三张」选择 UI 迁到玩法页（2026-12-21）

- **交付**：`lobby.vue` 移除大厅玩法列表内的换三张选择 UI/helper/样式；`game.vue` 开始游戏前新增「换三张」分段控件（复用跑得快人数 `.game__players*` 样式与结构，`role=group aria-label=换三张`、开/关选项、aria-pressed、动态提示）；仅解析后的麻将 + 成都四变体（`optionMahjongProfile`）+ `exchangeThreeSelectable` 显示；`matching || busy`（含 match ack 在途）隐藏并守卫；切换后清空并重拉好友房列表（`loadRooms` 请求序号防乱序、自动重拉保留 `game-error`）；规则弹层同步；admin 可见 mode note/rules 备注/selectable 备注与 `docs/games/mahjong.md` §8 三处文案改为「玩法页开始游戏前」（保留 `换三张模式`/`换三张大厅选项`/`exchangeThreeSelectable`/`大厅可见条件` 锚点）。
- **审查**：设计对抗（阻断 1/高 3/低 2）、计划对抗（阻断 0/高 2/低 6）已处置；代码审查无 Critical/Important，Minor 4 项于 `bbeffa7` 修复并补测。
- **提交**：`50bd0dd`（spec/plan）、`955e761`（客户端迁移+测试）、`24cae5e`（admin/docs 文案）、`bbeffa7`（审查修复）、收尾文档提交。
- **验证**：定向 client 6 文件/80 项；全量 client 163 passed + 2 skipped（2270 passed / 2 skipped），仅既有 `test/app-endpoint.test.ts`（`.mjs` SyntaxError，0 test）环境失败；`vue-tsc --noEmit` 通过；admin static 962 + 4 探针通过；doc-sync 20 + shared lint 通过；工作区仅余既有 `M AGENTS.md`。
- **已知边界/残留**：`CONFIG_CONTROLS` 隐藏键标签「大厅可选换三张」保留；room-service 玩家可见错误文案「该变体未开放大厅换三张选项」未改（后端范围）；store 注释/getter 仍称大厅选项（语义不变）。
- **部署**：`dev-0700290` 部署测试服成功（GitHub images 构建 run `50810765999`；冒烟三条第 2/60 次通过；钉 IP `ssh.yobeeo.com → 119.28.232.11` 复核 `/api/health` 200、`/admin/app.js` 与 tag 逐字节一致 sha256 `d3c411988f30…`）；部署后本记录提交仅文档变更。

## 大厅玩法选择方案 2（分类页签+变体网格+最近快捷，2026-12-21）

- **交付**：`GAME_MODES` 增加展示元数据 `family`/`shortName`/`iconChar` 与 `GAME_FAMILIES`（扑克/麻将）；`lobby.vue` 左栏改为分类页签（`role=tab`/aria-selected，仅 >1 可见分类渲染）+ 最近玩过 chips（可玩过滤、无则不渲染）+ 两列自适应玩法网格（短名显示、全名隐藏前缀保留文本节点+aria-label、`iconChar` 徽章）；分类页签只切本地 `viewFamily` 不写 store/prefs/底分/场次；右栏顶部显示当前选中玩法；左列 420→520px；新交互控件补 `tabindex`+Enter/Space 与 info `role=button`/aria-label；`browser-e2e`/`perf-waterfall` 玩法卡选择按可见元素过滤并适配 S6.4 扑克页签。
- **审查**：设计对抗（阻断 1/高 4/低 4）、计划对抗（阻断 0/高 4/低 3）已处置；代码审查无 Critical，Important 1（H5 uni-button 键盘可达）于 `5772c0a` 修复并补测，Minor 已处置。
- **提交**：`8f99c2f`（spec/plan）、`de61032`（实现+测试+e2e）、`5772c0a`（审查修复）、收尾文档提交。
- **验证**：定向 client 12 文件/203 passed + 1 skipped；全量 client 164 passed + 2 skipped（2281 passed / 2 skipped），仅既有 `test/app-endpoint.test.ts`（`.mjs` SyntaxError）环境失败；`vue-tsc --noEmit` 通过；`node --check` e2e/perf 通过；工作区仅余既有 `M AGENTS.md`。
- **已知边界**：右栏底分卡 2 张/行；≥2 张麻将卡带最近徽章时模式网格可能列内滚动；全仓既有 button 的 H5 键盘限制未全量处理；未改协议/后端/store/偏好存储格式。
- **部署**：`dev-0b6c990` 部署测试服成功（GitHub images 构建 run `50822766701`；冒烟三条第 2/60 次通过；钉 IP `ssh.yobeeo.com → 119.28.232.11` 复核 `/api/health` 200、`/admin/app.js` 与 tag 逐字节一致 sha256 `d3c411988f30…`）；部署后本记录提交仅文档变更。

## 好友房自定义规则（除山西外全玩法，2026-12-22）

- **交付**：除山西麻将外，跑得快 / 广东推倒胡 / 成都四变体（含红中）/ 斗地主（3、2 人）好友房创建时支持规则覆盖（`POST /api/rooms`：`pdkRules` / `mahjongRules` / `ddzRules`；`sxRules` 保持原样）；服务端合并全局默认并冻结房间快照（Room Redis Hash 增三字段，10→13）；开局优先用房间快照，无快照旧路径回落全局配置；`RoomInfo` 条件输出快照、成都四变体快照房派生 `profileId` 兼容旧客户端；REST/WS 入房对快照房只校验 `baseVariant`；斗地主一期只做计分倍率（炸弹/春天开关 + 封顶倍数），会话/视图/结算读取快照；`/api/config` 下发 `pdkRules`/`ddzRules` 默认值与麻将视图新增 `refundOnDraw`/`huazhuPayees`/`chajiaoAllSameState`；客户端按玩法渲染规则表单，仅提交与服务端基线不同的稀疏 diff（成都四变体空 diff 发 `{}` 以冻结快照），红中依赖联动本地校验，换三张进规则表单（建房不再带 `profileId`，创建后自进房 `knownProfileId=null`），列表过滤放行快照房、标签优先读快照；conformance `ROOM_META_FIELDS` 13；文档同步。
- **发布顺序与滚动窗口（D16）**：本片新增线上字段/行为依赖后端先发：建议顺序 `protocol 构建` → `config-service` / `room-service` / `game-service` 全部升级 → 客户端发布。滚动窗口内已知静默降级：① 新客户端带 `pdkRules`/`mahjongRules`/`ddzRules` 打到旧 room-service ⇒ DTO whitelist 静默剥离，房间按全局默认规则创建（无报错）；② 新 room-service 写 `ddzRules` 快照的房落到旧 game-service ⇒ 旧 `DdzRuntime` 忽略 `input.rules`，按默认全开不封顶结算；③ 旧 room-service 读新房 Hash 会忽略新增字段（旧 readMeta 只查缺失）并在开局读全局配置；④ 新客户端对旧 config-service 缺 `pdkRules`/`ddzRules` 时以 protocol 默认作表单基线，仅用户改动字段会提交（仍会被旧 room-service 剥离）。回滚：先回滚客户端/后端，房间快照字段对旧版本为忽略字段（旧 readMeta 不判坏房）；新版本读旧房缺三字段按缺省省略。
- **设计/计划审查**：设计对抗（阻断 2 / 高 7 / 低 3）、计划对抗（阻断 2 / 高 6 / 低 10）均已处置（spec/plan 审查记录）；关键修订：客户端视图 3 字段补齐、客户端稀疏 diff、快照房列表过滤与派生 profileId、`knownProfileId=null`、`@Allow` DTO、tdh 4 键合并/缺行默认、config-cache tdh 严格 preset、loadSession 按 gameType 守卫、发布顺序登记。
- **代码审查（独立 reviewer，b7d72e4..c8fe7a6）**：Critical 1（成都四变体未改表单建房无快照→列表被过滤）已修（空 diff 发 `{}`）；Important 3（规则校验顺序/错误优先级、滚动部署台账、3 人 loadSession 坏 rules 回归测试）已修/已登记；Minor（protocol 守卫未知键、tdh 快照未知键、config-service tdh 严格 preset、tdh base 版本字段断言、客户端越界/空创建测试）已处置。
- **已知边界**：`GameRuleDialog` 仍展示全局规则（房内自定义规则以牌桌视图快照为准）；斗地主 HUD/结算仍显示春天事实字段，倍率按规则计算；斗地主牌型规则另立片；成都四变体好友房统一冻结快照（旧客户端 `RoomInfo.profileId` 由快照派生）；旧房/匹配房无快照仍按全局配置。
- **验证**：protocol 40 files/489 passed + build/lint；shared 70 files/818 passed + build/lint；room-service 72 files/1224 passed + lint；game-service 47 files/366 passed + lint；config-service 27 files/518 passed（admin-accounts 并行超时单独复跑 27 passed）+ lint；client 165 passed + 2 skipped files（2294 passed / 2 skipped，仅既有环境失败 `test/app-endpoint.test.ts`：`.mjs` SyntaxError，0 test）+ vue-tsc 通过；conformance lint + 6 files/70 passed；工作区仅余既有 `M AGENTS.md`。

## 好友房斗地主牌型规则（2026-12-22，独立片）

- **交付**：斗地主好友房（3 人 `ddz` / 2 人 `ddz2` 共用）创建时支持独立字段 `ddzHandRules`（8 字段：`trioWithSingleEnabled`/`trioWithPairEnabled`/`airplaneWithWingsEnabled`/`fourWithTwoEnabled`/`fourWithTwoPairKickerAllowed`/`fourWithTwoPairsEnabled`/`straightMinLength` 3..12 默认 5/`pairStraightMinLength` 2..12 默认 3）；`POST /api/rooms` 稀疏覆盖 → 服务端合并 `DEFAULT_DDZ_HAND_RULES` 冻结 Room Hash 快照（字段 13→14）；`rooms.start`/`game.start` 独立传递（不污染计分 `rules`/`ddzRules`）；会话/视图/`loadSession`（3 人 + 二人早退）/`game.start` 非斗地主字段校验（`getSession` 前 10001）；protocol `parseHand(cards, rules?)`/`resolveDdzHandRules` 规则感知；shared autoplay/超时/托管/ddz2 自动动作与 `buildPublicFeatures` 投影规则快照；robot-service 优先 `features.ddzHandRules`（回退 view/默认）、DouZero 动作做牌型/压牌/首出空 pass 合法性自检并回落规则引擎；config-service `/api/config` 下发 `games.doudizhu.ddzHandRules` 默认副本；客户端斗地主规则表单扩展 8 字段（稀疏 diff、四带二联动、本地范围校验、2 人共用），`DdzBoard`/`hint`/`useTableSound` 读取 `view.ddzHandRules` + protocol 规则函数（M09），conformance `ROOM_META_FIELDS` 14，文档同步。
- **技术隔离与回滚**：不扩展既有 `ddzRules` 形状（旧严格 `parseDdzRules` 会把未知键判坏房/坏会话）；独立 `ddzHandRules` 对旧服务是未知字段——旧 room-service `readMeta` 忽略未知 Hash 字段、旧 `writeMeta`（HSET 自身字段集）不删除该字段，旧 game-service 忽略未知 RPC/会话/视图字段，旧客户端忽略未知视图字段。新服务读旧房/旧会话缺字段回落标准规则（fail-safe：`resolveDdzHandRules`/客户端形状守卫/默认常量）；旧服务读新房按标准规则运行（静默降级见下）。
- **发布顺序与滚动窗口**：后端（protocol 构建产物 → room-service/game-service/robot-service/config-service）先于客户端。① 新客户端带 `ddzHandRules` 打到旧 room-service ⇒ DTO whitelist 剥离，按标准牌型规则建房（无报错）；② 新 room-service 写快照落到旧 game-service ⇒ 旧服务忽略 `ddzHandRules` 字段，按标准牌型规则开局（旧视图无字段，客户端按标准提示）；③ 旧客户端进自定义规则房 ⇒ 服务端按快照判合法性（非法返回 `13006`），旧客户端提示/本地校验仍按标准规则；④ 新 robot-service + 旧 game-service 或反向混合 ⇒ 快照缺失侧按标准规则，game-service 权威校验/回退兜底；⑤ 旧 game-service 创建的无快照会话被新 game-service 幂等复用仍按标准规则（差异 WARN，不拒绝）。回滚：旧 room-service 读新 Hash 忽略 `ddzHandRules` 不判坏房，旧 `writeMeta` 保留未知字段（回滚再升级快照仍在），旧 game-service 忽略新会话字段按标准规则跑。
- **设计/计划审查**：设计对抗（阻断 0 / 高 2 / 低 8）处置：robot 自检对默认规则同样生效并更新旧夹具/指标注释、首出空数组非法 pass 与 missing meta、规则输入进 `DdzRobotFeatures`（RH5）、`game.start` 校验在 `getSession` 前、`toRoomInfo`/`writeMeta` 归一 gameType、3 人 `loadSession` 限定 gameType、shared 测试 spy 转发第三参数、`suggestPlays` 范围与 hint-crosscheck 参数化、文档/注释计数、`resolveDdzHandRules` 部分规则对象归一；计划对抗（阻断 1 / 高 3 / 低 9）处置：逐任务构建纪律、Board 测试改用合法目标测 pass-only、crosscheck 同规则真值/目标、基线有效值归一、键数探针 14→15/`rooms.seats.ts` 注释、feature 形状守卫、`resolve` 非法值回落、robot 跟牌判别用例、pdk 会话夹具、优先级冲突测试、ddz2 timeout/crosscheck 开关、计划文件提交与测试文件路径统一。
- **已知边界**：`GameRuleDialog` 仍展示全局标准规则（自定义规则以牌桌视图 `ddzHandRules` 为准）；旧客户端无自定义牌型提示/本地校验；不开放最大长度/严格翅膀/4 三张特判单独开关等；不新增后台配置键/不改 admin；默认值恒等标准规则，旧房/无快照路径行为不变。
- **验证**：待代码审查与全量验证后回填。
