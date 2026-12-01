# 血流成河平行玩法：交接（2026-12-01）

> 设计：`docs/superpowers/specs/2026-11-25-mahjong-xlch-parallel-design.md`（v0.3）
> 计划：`docs/superpowers/plans/2026-11-25-mahjong-xlch-parallel.md`
> 规则真源：`docs/games/mahjong.md`（§3A 血流成河）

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

1. **权威轮**：全序 conformance + `baselines` 全量（定向轮已过；master/发版时跑）。
2. **真栈需重点核**：12007 时序（30s 补位窗口）、resync 回落、机器人水位、
   真库 `JSON_CONTAINS` 风控行、金币截断 `writtenOff` 与面板、调账上限。
3. **真浏览器/真机走查**：多胡堆叠、摸牌金边、已胡置灰、结算面板截断提示、历史标签。
4. **回滚演练**：见 §5；本机无栈，未执行。
5. **确定性发牌 test hook**（slice-38 的启发式成胡 + 重试是已登记的取舍；
   若 CI 假红不可接受，另立片加 `testTiles`/种子钩子）。
6. **多副本**：本轮未做真多副本压测；variant 全在 Redis，无进程内状态，风险低。

## 3. 本机验证证据（待 T37 结果填入）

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

## 4. 部署与启用

1. **先部署、后开闸**：部署本分支镜像到测试服；`xlchEnabled` 保持 false。
2. 跑 `slice-38-mahjong-xlch`（免费/金币/好友三入口）与 `slice-36-mahjong`；回填基线。
3. 真浏览器/真机走查（§2.3）。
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
