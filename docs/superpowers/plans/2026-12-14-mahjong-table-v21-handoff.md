# 交接：麻将牌桌 v21 布局重构（2026-12-14）

## 状态一句话

**已按 docs/dev-process.md 完成：实现计划（已过独立对抗审查）→ TDD 小步实现 → 独立代码审查
（Critical/Important 已修）→ 全量验证（含 H5 真构建 + 真浏览器截图）→ 推送 dev 并部署测试服
（2026-12-14）。** 详见文末「实现结果」。

## 用户已确认的最终摆法

- **四家扇区**：上家座位牌右上角、左右家中段贴各自牌背列、自家手牌左上；统一 **124×48** 胶囊
  （头像 38 + 昵称 15/600 单行省略号 + 分数 12）。
- **角标浮标（36×18，贴角、不占牌内宽度）**：`缺万/缺条/缺筒` 右上角；`庄/听/胡×N/托`
  右下角（优先级 胡×N > 听 > 托 > 庄，最多 1 枚状态）。昵称超长单行省略号（如「江南烟雨客」→
  「江南烟…」），分数完整不截断。
- **固定牌河环**：上/下 10 列×2 行（`y 130..244 / 462..576`），左右 4 列×5 行（`y 256.08..449.92`），
  统一 20 格 19+N；永不随副露/听牌/张数跳动；亮牌不替换牌河。
- **副露贴手牌同向**：自家横排贴手牌左端同基线（取消 v20 左竖排）、上家与牌背同排右侧、
  左右家竖列固定 0.65（取消动态缩小）；副露改 Board 兄弟层渲染（River 只画弃牌/徽标/claim）。
- **决策带** `(387..947, 454..576)`：只盖自家河，只在真实待决策时出现（exchange 选择/等待、
  lack 选择/等待、claim/rob）；claim/rob 按 server `claimsForMe` 实际选项渲染（强制胡无「过」）；
  play 时「出牌」常驻右下，胡/杠竖排在 `playSlot1/2 (1226..1322, 586..650 / 514..578)`。
- **换三张结果**：协议随附小片 `exchangeResult: { direction, myPick }`（仅本人）；进入 `lack`
  立即呈现定缺 UI，顶部保留「换给下家/对家/上家 + 3 张牌面」摘要直到离开 lack；无阻塞态/无计时器。
- **听牌**：固定带 `y 580..625`（1 行 ≤9 张 30×45）；仅 `play/claim/rob` 相位展示 `tingTiles/tingSeats`。
- **事件/胡提示**：四家 callout 槽 152×88（`calloutTop/Left/Right/Self`）；HuBanner 与事件大字
  合并为单一 SeatCallout（不双播）；胡牌张 chip（血流逐张，≤3+N）放 callout 槽；亮牌去 `dim`。
- **不做**：过水提示（另立协议片）、结算/战绩/大厅、规则引擎、新 JS 计时器、新美术素材、超宽屏
  侧区贴安全区（P1）。完整决策表 D1–D20 见 spec §2。

## 必读产物

| 产物 | 路径 |
|---|---|
| 开发流程（权威） | `docs/dev-process.md`、`CLAUDE.md` |
| v21 设计 spec（唯一真源） | `docs/superpowers/specs/2026-12-14-mahjong-table-v21-design.md` |
| v21 几何原型（135 例 ALL GREEN） | `docs/superpowers/specs/2026-12-14-mahjong-table-v21-geometry.mjs` |
| 定稿 mockup + 截图（不入库） | `.superpowers/mahjong-v21/{mockup.html,shoot.mjs,shots/*.png}` |
| 被部分取代的旧 spec | `docs/superpowers/specs/2026-12-06-mahjong-meld-left-ting-center-design.md`（顶部已标注 supersede） |

原型自检命令：`node docs/superpowers/specs/2026-12-14-mahjong-table-v21-geometry.mjs`
（`ALL GREEN (135 cases)` —— 仅证明设计自洽，**不是实现保证**）。
截图重拍：`node .superpowers/mahjong-v21/shoot.mjs`（需本机 Playwright Chromium 1243）。

## 下一步（严格按 docs/dev-process.md）

1. **实现计划** → `docs/superpowers/plans/2026-12-14-mahjong-table-v21.md`
   - §4 要求：任务拆解（每任务独立可测可提交）、Files / Interfaces / 精确步骤（或代码）、
     TDD 红→绿步骤、回归命令与预期、Global Constraints。
   - 建议任务顺序（供参考，计划阶段可细化）：
     - **T1 协议随附片**：`packages/shared/src/mahjong/{session,actions}.ts` 保存 `exchangeResult`
       快照（`startExchange` 清空 `exchangePick` 前写入，`cloneSession` 深拷贝，旧会话兼容）→
       `packages/protocol/src/mahjong/types.ts`/`validate.ts`（三值枚举、3 张同花、仅本人）→
       `packages/game-service/src/games/mahjong/view.ts` 按 seat 只投本人 `myPick` →
       conformance/防泄漏/4 座×3 方向测试；另含 `rule-summary.ts` 紧凑一行 API。
     - **T2 v21 几何 TS 化**：新 `mahjong-layout-v21.ts`（或重写 `mahjong-layout-v3.ts`）+
       135 例矩阵与关键锚点测试；`mahjong-claims.ts` `riverWindow` 24/23→19+N 与测试同步。
     - **T3 Board/River/Meld/SeatChip**：新几何接线；副露改 Board 兄弟层（删 `meldAxis`）；
       手牌实际张数 + `drawnSlot`；亮牌去 `dim` 且在手牌位不替换河；座位牌 124×48 + 角标浮标 +
       省略号；Hub 重做（删方孔/四扇形/旧徽标，单指针仅 play）；全部对应测试重写/新增。
     - **T4 操作区**：DecisionTray（claim/rob、exchange 选择+等待、lack 选择+等待 + 换牌摘要）、
       play 侧栏槽 胡/杠、多杠牌面选择器、出牌按钮常驻、busy 防双击、强制胡无「过」、rob 文案。
     - **T5 事件提示**：SeatCallout（合并 HuBanner）、胡牌张 chip（血流逐张）、reduced-motion 出队、
       z-index 分层与托管互斥。
     - **T6 样式/源码闸**：`uni.scss` 新增 `$ftl-color-mj-suit-*` token；`animations.scss` + 新
       动画类进 reduced-motion 清单；全屏绒面/顶栏/框 CSS（Board 作用域，不碰其它玩法）。
     - **T7 真构建验证**：H5 构建 + 真浏览器截图（1334×750、1623×750、1334×1000、2400×1080），
       与定稿 mockup 对齐。
2. **计划对抗审查（必须）**：独立 reviewer 子代理攻击计划（缺失 import/未定义标识符、假时钟/顺序、
   测试假绿、夹具冲突、源码闸、回归面），结论写入 plan 的「计划审查记录」并修订后再开工。
3. **TDD 实现**：每任务写失败测试 → 红 → 最小实现 → 绿 → 提交（attribution：
   `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`）。小步提交便于回滚。
4. **代码审查（必须）**：独立 reviewer 审 `BASE..HEAD` 对照 spec/plan；Critical/Important 必修。
5. **全量验证**：
   - `pnpm -C apps/client test`、`pnpm -C apps/client run lint`（vue-tsc）
   - `pnpm -C packages/protocol test`、`pnpm -C packages/shared test`、`pnpm -C packages/game-service test`
   - 相关 conformance slice（若环境允许）；H5 真构建 + 真浏览器截图
   - 最后工作区干净、无未提交改动。
6. **交付报告**；**不要推送/部署**（除非用户明确指示）。

## 已知高危约束（实现时别踩）

- **无新 JS 计时器**：牌桌/组件区禁 `setTimeout/setInterval`（`apps/client/test/animations.test.ts`
  执法）；换三张结果用 lack 决策带摘要，不靠 `animationend`/定时器。
- **哑组件/零规则判断**：客户端只渲染服务端字段；`activeSeats` 只在对应 `state` 语义下使用；
  `tingTiles/tingSeats` 只在 `play/claim/rob` 展示；过水不在本片。
- **防泄漏**：`exchangeResult.myPick` 仅本人；旧会话缺字段省略；不得进 settlement/record/robot。
- **置灰白名单**：删 Board/River/HandBacks 全部亮牌 `dim`；「不可交互」不再用 opacity 0.45；
  仅保留 `lack-blocked` 与 xlch `drawOnly` 两类语义化视觉类并精确测试。
- **层叠**：felt 0 < 河/副露 1 < 座位牌/听牌带 2 < 角标 3 < 决策带/侧栏槽 4 < callout/上浮手牌 5
  < 托管遮罩 6 < 弹层/结算 10；决策带与托管互斥。
- **没有裸 hex**：新色值只能进 `uni.scss` token（`ui-tokens.test.ts`/`mahjong-skin.test.ts`）。
- **回滚面**：整片 commit revert / tag，不是单文件切回。

## 新会话提示词（可直接复制）

```text
请按既定开发流程把麻将牌桌 v21 布局重构从「实现计划」开始做到「全量验证完成」。

开工前先读：
1. CLAUDE.md、docs/dev-process.md
2. docs/superpowers/specs/2026-12-14-mahjong-table-v21-design.md（设计已获用户确认，唯一真源）
3. docs/superpowers/specs/2026-12-14-mahjong-table-v21-geometry.mjs（135 例 ALL GREEN 原型）
4. docs/superpowers/plans/2026-12-14-mahjong-table-v21-handoff.md（交接说明）
5. .superpowers/mahjong-v21/shots/*.png（定稿 mockup 截图；gitignored）

任务范围：
- 写实现计划 docs/superpowers/plans/2026-12-14-mahjong-table-v21.md（按 dev-process §4），
  然后用独立子代理做计划对抗审查并修订（§5）。
- 按计划 TDD 小步实现（§6）：每任务先写失败测试→跑红→最小实现→跑绿→提交；
  提交信息末尾带 Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>。
- 完成后做独立代码审查（§7），修 Critical/Important。
- 跑全量验证（§8）：apps/client test + lint、packages/protocol/shared/game-service test、
  相关 conformance、H5 真构建与真浏览器截图（1334×750/1623×750/1334×1000/2400×1080）。
- 不要推送、不要部署（除非我明确要求）；最后给交付报告（变更、验证证据、提交 SHA、已知边界）。

已确认的产品裁决（不要重新设计）：四家扇区化；座位牌 124×48；缺牌浮标右上角、庄/听/胡 浮标
右下角（36×18 贴角）；昵称单行省略号；固定牌河环 10×2/4×5（19+N）；副露贴手牌同向（自家横排左端）；
决策带只盖自家河；play 出牌常驻右下 + 胡/杠侧栏槽；换三张结果用随附协议 exchangeResult，
在 lack 决策带顶部摘要展示（无阻塞/无计时器）；过水提示本片不做。
```


## 实现结果（2026-12-14）

- **提交范围**（dev，b3b1505b 之后）：
  - 计划/审查修订 `ed2915d9`；协议随附片 `22ffd7dc`；v21 几何 `9313de6c`；
    组件与 Board 接线 `69b49eab`；DecisionTray/PlayActions `e09cd34d`；
    SeatCallout `f23c4dff`；token/缩放/动画闸 `c14f6a20`；
    真浏览器修复 `bfb4a9d4`；代码审查修复见后续 commit。
- **全量验证**：`apps/client test` 146 files / 2053 tests 绿 + `vue-tsc` 绿；
  protocol 388、shared 569、game-service 306、conformance 纯函数单测 58 + lint 绿；
  `build:h5` DONE；真浏览器 12 张截图（`.superpowers/mahjong-v21/live-shots/`）broken=0、
  控制台 0 错误、trayOverflow=0、calloutOverflow=[]、DOM rect 与 layout 对齐（含 2400×1080
  scale 1.44）。
- **已知边界**：conformance `slice-36-mahjong` 真栈因本机无 Docker 未跑（纯函数断言与 lint 绿）；
  临时 preview 文件已删除；`.superpowers/mahjong-v21/live-shots/` 为 gitignored 过程证据；
  过水提示另立协议片未做；超宽/高屏侧区贴安全区列 P1 未做。
