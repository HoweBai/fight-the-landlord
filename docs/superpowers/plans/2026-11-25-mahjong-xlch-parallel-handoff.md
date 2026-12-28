# 血流成河平行玩法：交接（2026-12-01）

> 设计：`docs/superpowers/specs/2026-11-25-mahjong-xlch-parallel-design.md`（v0.3）
> 计划：`docs/superpowers/plans/2026-11-25-mahjong-xlch-parallel.md`
> 规则真源：`docs/games/mahjong.md`（§3A 血流成河）
>
> **2026-12-02/03 收尾**：真浏览器走查 ✅（§3.1）、镜像回滚演练 ✅（§3.3）、
> 权威轮 conformance ✅（run `47049512191`，43/43，§3.2）。测试服现为 `dev-1e7c1ae`、
> `xlchEnabled=false`（走查期间临时开过，已还原）；剩真机验收（§7.1）与开闸（§7.2，等用户明确「开」）。

## 状态

- **代码实现完成**（S1 协议/引擎、S2 服务链/配置/记录、S3 客户端、S4 slice-38 已写）。
- **本机全量验证**：见 §3（turbo test/lint --force + verify:admin + H5 build）。
- **真栈首轮未跑**：本机无 Docker/真栈；slice-38 与 slice-36 的实机断言待部署后执行。
- **暗上线**：`game.mahjong.xlchEnabled=false`（默认），xlch 卡不渲染、所有 xlch 入口 12012。
- 分支 `dev`，提交范围 `9ed07b25..<HEAD>`（未推送/未部署）。

## 1. 已完成（按层）

| 层 | 内容 |
|---|---|
| 规则 | `docs/games/mahjong.md` §3A（8 条血流规则）+ §9 移除「首版不做」 |
| 协议 | `MahjongVariant`、`lastDrawTile`（仅本人）、`huHistory`、settlement/record variant、`RoomInfo.variant`、`game.balances.writtenOff`、`ClientGameConfig.variants` |
| 纯规则 | `hu` 镜像 + `huHistory`、多胡状态机、牌归属矩阵（自摸/点炮/抢杠）、胡后限制、claim 只胡/过、结算 `eligible/notHued`、`nonFlowerPig` 修正 |
| game-service | variant 会话字段、旧会话 `loadSession` 归一、`game.start` 幂等、视图四面（lastDrawTile/huInfos/hued 亮牌/ting 跳过）、记录信封 |
| room-service | 房间 Hash 9 字段、REST/WS 入座 variant、6 段 xlch 队列、关闸五执法点、开局 fatal、门槛/机器人水位三处倍率、截断明细 `game.balances.writtenOff` |
| config/admin | 两键（`xlchEnabled`/`xlchEntryMultiplier` 默认 10）、客户端 variants、admin 控件/计数、规则表单不变 |
| 记录/风控 | `variant` 列、`hu_history` 列、`won`=winnerSeats、历史读取、风控净胜 + burn 排除 |
| 客户端 | 双卡/复合键、store `activeVariant`、大厅/游戏页/入座/再来一局、牌桌多胡/摸牌/已胡限制、结算多胡+截断明细、历史页 |
| conformance | driver variant/摸牌优先级；`slice-38-mahjong-xlch`（好友/免费/金币/记录/风控/关闸/回滚）；slice-36 断言补 `wallEmptyWithHu` |

## 2. 未完成 / 待办

1. ~~**权威轮**~~：✅ 2026-12-02 `workflow_dispatch --ref dev`（无 `only`）全序 + `baselines` 全量，见 §3.2。
2. **真栈需重点核**：✅ 服务端面由 slice-38 覆盖（12007 时序、局中重连、机器人水位、
   真库风控行、金币截断 `writtenOff`、调账上限）；浏览器未单独驱动 12007/resync 回落（见 §7.1）。
3. **真浏览器/真机走查**：浏览器部分 ✅（§3.1，含多胡堆叠、摸牌金边、已胡置灰/claim、
   结算多胡 + 截断提示、历史标签）；真机项见 §7.1。
4. ~~**回滚演练**~~：✅ 2026-12-02（§3.3）。
5. **确定性发牌 test hook**（slice-38 的启发式成胡 + 重试是已登记的取舍；
   若 CI 假红不可接受，另立片加 `testTiles`/种子钩子）——**仍待**。
6. **多副本**：本轮未做真多副本压测；variant 全在 Redis，无进程内状态，风险低——**仍待**。

## 3. 本机验证证据（T37 已回填）

- `pnpm -C packages/protocol test` / `lint`：377 / 0
- `pnpm -C packages/shared test` / `lint`：563 / 0
- `pnpm -C packages/game-service test` / `lint`：300 / 0
- `pnpm -C packages/config-service test` / `lint`：502 / 0
- `pnpm -C packages/room-service test` / `lint`：1131 / 0
- `pnpm -C packages/user-service test` / `lint`：481 / 0
- `pnpm -C apps/client test` / `lint`（vue-tsc）：2108 passed | 2 skipped / 0
- `pnpm -C tools/conformance test` / `lint` / `build`：39 / 0 / 0
- `pnpm verify:admin`：663 checks
- `pnpm verify:admin-mahjong-rules`：全绿（规则表单 8 组/20 字段/34 番行未变）
- `pnpm -C apps/client run build:h5`：exit 0
- **T37 全量（2026-12-01）**：
  - `pnpm exec turbo run test lint --force --concurrency=1` ⇒ **45/45 successful, 0 cached**
    （首轮并发跑出现 game-service#test 假红，单跑 300/300 绿，按仓库纪律改串行复跑）。
  - `pnpm verify:admin` ⇒ **663 checks passed**。
  - `pnpm verify:admin-mahjong-rules` ⇒ **all checks passed**（规则表单 8 组/20 字段/34 番行未变）。
- **测试服部署（2026-12-01）**：`bash scripts/deploy/deploy-dev.sh` ⇒ tag `dev-1e7c1ae`
  部署成功；`/api/health` 钉 IP 200；`/admin/app.js` 与 tag 逐字节一致。
- **⚠️ conformance `--ref dev` 的前提**：`deploy-dev.sh` 只推 tag、不推 `dev` 分支；
  必须先 `git push origin dev`，否则 workflow 检出旧 `origin/dev`，定向轮会**空跑假绿**
  （日志里没有 `───── slice-38-mahjong-xlch` / `[loop] … exit 0` 即为未跑）。
- **真栈 conformance（2026-12-02）**：
  - run `46694369620`（`--ref dev`，`only=slice-38-mahjong-xlch`）⇒ **通过 175 项断言，110.5s**；
    同一 workflow 的 slice-36 轮 ⇒ **exit 0**（`wallEmptyWithHu` 断言已在位）。
  - 首轮 false green（dev 未推）与次轮 WS 客户端连接泄漏撞网关 per-IP 限 5
    （`10006 too many connections`）均已修复（`a54c8bdf` 阶段级 `closeClients`）；
    `baselines.full["slice-38-mahjong-xlch"] = 175` 已按该轮实测回填。
  - 定向轮**不是权威轮**：全序 + baselines 全量仍待 master/发版权威轮。

### 3.1 真浏览器走查（2026-12-02，测试服）

环境：真 Chrome（opencli 驱动）+ 测试服 H5 `https://ssh.yobeeo.com/`；走查账号
`13960281437 / 走查血河`（一次性测试号，结算后余额 0）。
`scripts/browser-e2e.mjs` 需要本机 9 容器真栈（本机无 Docker）⇒ 未跑；以测试服真浏览器替代。
走查期间临时 `xlchEnabled=true`，结束后已还原 false；`agent.inviteRequired` 注册时临时关过、已还原 true。

| 项 | 结果 | 证据 |
|---|---|---|
| xlch 卡门控（关） | ✅ 大厅只有斗地主/血战/跑得快；`games.mahjong.variants.xlch.enabled=false` | 走查前后两次 reload |
| xlch 卡门控（开） | ✅ 第四张「四川麻将·血流成河 / 胡后不退场，可多次胡」出现；点选金色选中 | 截图 |
| 规则弹层 | ✅ 「血流成河」流程段 + 后台动态番表 34 行（成都预设/底番 1/封顶 6 番/自摸每家多付 1×底） | 弹层文本 |
| 真匹配进桌 | ✅ 免费场 xlch 单人匹配，30s 窗口机器人补位，进房 `7DA6RI`（3 机器人） | 房间/日志 |
| 换三张/定缺/摸打 | ✅ 换三张、定缺、摸打全流程可操作；缺门/听/庄标签显示 | 截图 |
| 多胡堆叠 | ✅ 冰晶 `胡×3`、小笼包 `胡×2`；已胡手牌亮牌；胡 banner「自摸 1 番」 | 截图/DOM |
| claim 栏 | ✅ 未胡时浏览器实见「碰/过」；已胡者 claim 只保留胡/过由组件过滤（本次未触发本人已胡 claim 窗口） | 截图/源码 |
| 摸牌金边/唯一可点/已胡置灰（本人视角） | ⚠️ 本次真局我方座位始终未胡，**未在浏览器触发**；由客户端单测/源码覆盖，列入 §7.1 真机验收 | 源码/单测 |
| 结算多胡 | ✅ 逐座逐条列胡：冰晶 3 条（自摸+2 点炮，+105）、小笼包 2 条（2 点炮，0）；标题按净分「你输了 -45」；底部「血流成河 · 底分 15 · 成都预设 · 牌墙摸完」 | 截图/文本 |
| 历史变体标签 | ✅ 战绩卡「四川麻将 / 血流成河 / 4 人局 / 未胡 / -45」，展开逐座「已胡/未胡」 | 文本 |
| 记录接口 | ✅ `/api/records/mine?gameType=mahjong` 返回 `variant='xlch'`、`won`、`huHistory`、`delta` | JSON |
| 门槛倍率 | ✅ 金币场 xlch 档位门槛 150/800/4800/12000 = 底分 × `xlchEntryMultiplier(10)` | 文本 |
| 金币结算/截断 | ✅ 金币场两局荒庄显示真实金币列；第三局（余额降到 1）石板路胡×2，结算底部「详情」内显示「座位 0 因余额不足少付 44」 | store + 文本 |

附带观察（非产品缺陷）：opencli 在可滚动玩法列表上的合成点击会因列表滚动落空，改用 DOM click 后立即选中；
同一会话的头像/按钮点击正常。真机项（震动/键盘/网络切换）见 §7.1。

### 3.2 权威轮 conformance（2026-12-02 / 2026-12-03）

- **首轮全序** run `46809113743`（`--ref dev`，HEAD `3202a441`）：**42/43 切片绿**；
  `slice-38-mahjong-xlch` **175 项 / 103.5s**（= 基线 175），`slice-36-mahjong` **69**（≥68）；
  唯一红 `slice-26-client-gate` 的 E′「拦新不踢旧」。
- **定因（测试竞态，非产品回归）**：翻关后首轮「闸已咬」探针在网关配置传播窗口（≤5s）内
  真连上；探针与旧连接同账号 ⇒ room-service「同账号单连接」把被观测旧连接顶掉
  （日志：翻关后 10ms `room-service disconnected ... io server disconnect`），
  随后探针才被 10008 拒绝 ⇒ C19 假红。
- **修复** `5c52a0f9`：slice-26 的咬探针改用独立账号（`registerUser(9)`），切片头登记原因；
  本地 `pnpm -C tools/conformance test/lint/build` = 39 / 0 / 0。
- **定向验证轮** run `46817660764`（`only=slice-26-client-gate`，HEAD `5c52a0f9`）⇒ **success**：
  `slice-26-client-gate` **53 项 / 10.1s**；E′ 第 1 轮 802ms 咬闸，旧连接仍 connected、
  0 disconnect、名额仍为 1。
- **第二轮全序** run `47032190890`（HEAD `5c52a0f9`）：**42/43 绿**；slice-26 修复生效
  （53 项）、`slice-36` 69、`slice-38` **175 项 / 119.8s**；唯一红 `slice-23-notify-channel` ⑥：
  AM 先把栈内真实告警 `CurrencyRobotPoolLow` 投到 stub，「首投含 ProbeWecomA」假红
  （测试对真实告警不稳健，非产品回归）。
- **修复** `8d48f2b7` + `f06a77cd`：slice-23 改为 ≤45s 内等待**含 `ProbeWecomA` 的投递**
  （直打仍用 `S23DirectProbe` 区分）；定向轮 `47038316642` ⇒ **success**（379 项 / 286.1s；
  随后 `f06a77cd` 补回独立投递计数断言、恢复基线 380）；本地 conformance 39/0/0 绿。
- **第三轮全序** run `47039728274`（HEAD `f06a77cd`）：**42/43 绿**；slice-23 380、
  slice-26 53、slice-36 69、slice-38 **193**（≥175）；唯一红 `slice-20-risk-control` ⑤——
  3/1s 档 6 并发全 200（`hitHttpLimit` 的 `ZREMRANGEBYSCORE → ZCARD → ZADD` 三步非原子，
  既有实现/规格算法，非 xlch 引入）。
- **修复** `afcd1fd9`：限流滑动窗口改**单次原子 EVAL**（网关 HTTP 用户维 / IP 维 / 支付桶 /
  管理写桶 / WS 连接名额 + room-service WS 消息桶）；新增并发单测（6 并发只放 3）；
  本地 api-gateway 510 tests、room-service 1132 tests、双端 tsc/build 绿。
- **本机全量**（2026-12-03）：`turbo run test lint --force --concurrency=1` ⇒ **45/45**（0 cached）。
- **定向轮** run `47047588270`（8 个受影响切片）⇒ **success**：slice-07.2-hardening 103、
  slice-20-risk-control **181**、slice-21-payment 340、slice-22-pay-channel 257、
  slice-26-client-gate 53、slice-27-idle-trustee 114、slice-29-paodekuai 117、
  slice-38-mahjong-xlch **184**（≥175）。
- **最终全序权威轮** run `47049512191`（HEAD `afcd1fd9`，2026-12-03）⇒ **success**：
  **43/43 切片 ≥ 下限**（`=== [baseline] full 全部 ≥ 下限（43 个切片）===`）；
  slice-38 **175 项 / 108.2s**（= 基线 175）、slice-36 69、slice-20 181、slice-23 380、
  slice-26 53；无红片。

### 3.3 镜像回滚演练（2026-12-02）

- 先关闸：`game.mahjong.xlchEnabled=false`（v36）。
- `bash scripts/deploy/rollback.sh dev-9ed07b2` ⇒ **本机预检失败**（`docker: command not found`；
  本机无 Docker，脚本在 `docker login` 处退出，未触碰服务器）。
- 按 rollback.sh 的内部真实路径执行：`bash scripts/deploy/deploy.sh dev-9ed07b2` ⇒ 成功；
  钉 IP `/api/health` 200；`/admin/app.js` 与 `dev-9ed07b2:admin/app.js` sha256
  `c568719c…` 逐字节一致；容器镜像均为 `dev-9ed07b2`（edge/api-gateway/room-service/config-service）。
- 滚回当前 tag：`bash scripts/deploy/deploy.sh dev-1e7c1ae` ⇒ 成功；钉 IP health 200；
  admin sha256 `1d06b93b…` 与 tag 一致；容器镜像均为 `dev-1e7c1ae`；配置 `xlchEnabled=false` 保持。
- 结论：旧 tag 能起、能过冒烟；新旧列/键向后兼容；回滚动作本身可用；**rollback.sh 本机预检需要 Docker**，
  无 Docker 的机器应直接走 `deploy.sh <tag>`（同一路径）。

## 4. 部署与启用

1. **先部署、后开闸**：部署本分支镜像到测试服；`xlchEnabled` 保持 false。
2. 跑 `slice-38-mahjong-xlch`（免费/金币/好友三入口）与 `slice-36-mahjong`；回填基线。
3. 真浏览器走查（§3.1）+ 真机验收（§7.1）。
4. 上线前置：
   - 打开 `game.mahjong.freeBotFillEnabled`/`goldBotFillEnabled`（两变体同时生效；
     xlch 队列一分为二，不补位大概率凑不齐）。
   - **新客户端全量发布后**才打开 `xlchEnabled`；旧客户端按 `is_out` 显示，xlch 赢家会显示「未胡」。
   - 金币场门槛倍率默认 10（与血战一致）；如需长局缓冲，admin 调 `xlchEntryMultiplier`。

## 5. 回滚

1. `game.mahjong.xlchEnabled=false`（入口隐藏、新匹配/建房/入座 12012、开局 fatal 取消）。
2. 清 6 段 xlch 队列：`match:queue:*:mahjong:xlch:*` 与对应 `match:meta:*`（旧扫描器不认 6 段键，
   ZSet 成员无 TTL，不清会留孤儿票）。
3. 回滚镜像；进行中的 xlch 局按新代码打完（关闸不打断在途局）。
4. 记录/迁移向后兼容：新增列 NULL 可空；旧代码不读新列。

## 6. 已知偏差（详见 `deviation-ledger.md` 血流片）

- xzdd 点炮多响逐赢家删来源弃牌的既有行为保留（xlch 用显式 first-winner）。
- 截断明细实时下发、不持久化历史；xzdd 金币房同样透出。
- `nonFlowerPig` 由 `[0..3]` 改为 eligible（xzdd 非默认配置的有意修正）。
- xzdd 记录 `resultSummary.huazhuSeats` 改取 settle 真值（内部冗余字段）。
- xzdd 结算页输赢音效统一按净分（D15 一致性修复）。
- 补位开关共用、门槛倍率默认 10。

## 7. 真机验收与开闸

### 7.1 真机验收清单（用户执行；开发方不代签）

1. **震动**：碰/杠/胡/轮到自己时震动；血流已胡者「摸一打一」回合也要有；静音/关闭开关生效。
2. **真机键盘**：登录/注册页用系统输入法输入手机号/密码/昵称；确认「完成」可收起键盘
   （悬浮键盘属输入法侧已知问题）。
3. **真实网络切换**：WiFi↔4G、飞行模式 10s 恢复；重连回 xlch 牌桌后：已胡手牌仍公开、
   摸牌金边仍在、claim 仍只胡/过、结算不重复、余额不重复扣。
4. **长时间对局**：血流必打满整墙；连打 2 局看电量/温度/掉帧，重点看牌河滚动与中央牌板。
5. **新 APK**：安装包含本片的构建；大厅双卡、xlch 门控、牌桌/结算/历史与 H5 一致；
   后台切换/返回键正常。
6. **旧客户端兼容**：旧包匹配仍进血战、看不到 xlch 卡；旧包进 xlch 房/手输 xlch 房号应 12012；
   旧包历史里 xlch 记录会显示「未胡」（发布顺序的原因，见 §7.2）。

### 7.2 开闸步骤（等用户明确说「开」再执行）

1. **前提 1**：`game.mahjong.freeBotFillEnabled=true` 且 `goldBotFillEnabled=true`
   （两变体共用；关闭时 xlch 池很可能凑不齐）。
2. **前提 2**：支持 `won`/xlch 的新客户端（H5 + 新 APK）**全量发布后**，才把
   `game.mahjong.xlchEnabled=true`。旧客户端在 xlch 记录里会把赢家显示「未胡」；
   旧包也不能进 xlch 房（12012）。
3. **倍率**：`xlchEntryMultiplier` 默认 10（与血战一致）；如需长局缓冲可在 admin 调高。
   它同时影响金币门槛、机器人 ensure/afterSettle/computeTop 水位 —— 改动即生效，无需发客户端。
4. **开闸后冒烟**：真栈跑 `slice-38-mahjong-xlch`（或测试服真浏览器）确认免费/金币/好友三入口 +
   机器人补位 + 结算截断；观察 24h 匹配时长/荒庄率/截断次数。
5. **回滚**：`xlchEnabled=false` → 清 `match:queue:*:mahjong:xlch:*` 与对应 `match:meta:*`
   → 回滚镜像（§5）。
