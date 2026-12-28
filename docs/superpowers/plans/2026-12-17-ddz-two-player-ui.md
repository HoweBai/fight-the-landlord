# 二人斗地主牌桌 UI 优化实现计划

> 关联 spec：`docs/superpowers/specs/2026-12-17-ddz-two-player-ui-design.md`。分支 `dev`，小步提交，
> commit 末尾固定 `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。

## Global Constraints
- 不改 3 人分支行为/文案/锚点；不新增协议消息/字段；不改 `deadCards` ended-only。
- 组件样式只用 `$ftl-*` 令牌，无裸 hex、无 `1px`（用 `$ftl-hairline`）、不新造 `rpx`/计时器。
- 保留既有类名与逐字文案：`.table__bar .btn`、`.table__bid-grab/.table__bid-pass`、`.table__play/.table__pass`、`.table__phase/.table__let`、`.table__play-pass/.table__my-pass`、`.table__two-opp/.table__two-play/.table__two-dead`、`.table__me .card` 等。
- TDD：每任务先写/改测试 → 跑红 → 最小实现 → 跑绿 → 提交。
- 验证：protocol test+build；game-service ddz2-runtime；client 定向→全量 test+lint；工作区干净。

## T1 · 协议/服务端：定地主后公开底牌
- Files: `packages/game-service/src/games/ddz2/view.ts`、`packages/protocol/src/validate.ts`、
  `packages/protocol/src/views.ts`、`packages/shared/src/ddz2/types.ts`、
  `packages/game-service/test/ddz2-runtime.test.ts`、`packages/protocol/src/ddz2.test.ts`、
  `docs/games/doudizhu.md`、`docs/client-protocol.md`、旧 spec D3/D10 附注。
- 步骤：
  1. 改测试：protocol 新增「bidding 带 bottomCards 拒绝 / playing 带 3 张通过 / playing 缺 bottomCards 拒绝 / playing deadCards 非 null 拒绝」；game-service playing 断言 `bottomCards` 等于 landlordCards（3 张）且 bidding 仍 null。
  2. 跑红：`pnpm -C packages/protocol test -- src/ddz2.test.ts`、`pnpm -C packages/game-service test -- test/ddz2-runtime.test.ts`。
  3. 实现：`assertDdz2PlayerView` 分状态校验；`buildDdz2PlayerView` 用 `state !== Init && state !== Bidding` 决定 bottomCards；更新注释/文档。
  4. `pnpm -C packages/protocol test`、`pnpm -C packages/game-service test -- test/ddz2-runtime.test.ts`、`pnpm -C packages/protocol run build` 全绿；提交。

## T2 · 客户端基础组件扩展
- Files: `apps/client/src/components/Seat.vue`（`avatarMode` + identity 样式/头像 src）、
  `apps/client/src/components/BottomCards.vue`（`hideLabel`）、
  `apps/client/src/components/TableHud.vue`（`hideMultiplier`）、
  `apps/client/test/seat-layout.test.ts`、`apps/client/test/table-bid-bottom.test.ts`、`apps/client/test/table-hud.test.ts`。
- 步骤：
  1. 加测试：Seat `avatarMode="identity"` 时对手不出 `.seat__avatar-img`（显首字）、我显 `/static/ui/default.png`、根带 `.seat--identity`；默认 role 仍显角色图。BottomCards `hideLabel` 隐藏 `.table__muted`。TableHud `hideMultiplier` 隐藏 `.hud__item--multiplier`，默认仍三项。
  2. 跑红：`pnpm -C apps/client test -- test/seat-layout.test.ts test/table-bid-bottom.test.ts test/table-hud.test.ts`。
  3. 最小实现；样式只用令牌。
  4. 跑绿；提交。

## T3 · DdzBoard 2 人布局与手牌适配
- Files: `apps/client/src/uni.scss`（`$ftl-card-overlap-two: 107px`）、
  `apps/client/src/components/table/ddz/DdzBoard.vue`、
  `apps/client/test/ddz2-board.test.ts`。
- 步骤：
  1. 测试新增（ddz2-board）：根 `.table--two`；顶栏 `.table__bar-center--two` 含场次/底分且唯一；两座无 `.seat__score`；对手座 `.seat__stack` 且 `.seat--identity`、无 `.seat--horizontal`；`.table__two-bottom` 左侧底牌面板（bidding 3 张牌背 + 倍数徽章；playing 3 张牌面 + `anim-reveal-in`）；`.table__two-status` 含 `.table__phase`、`.table__let`、5 个 `.table__grab-dot`；无 `.table__two-center`；HUD 无 `.hud__item--multiplier`；`.table__two-timer .turn-timer` 存在条件沿用 active；24 张手牌源码账目（155+23×48≤1294）与 2 人重叠规则源码锚点；3 人回归保持。
  2. 跑红：`pnpm -C apps/client test -- test/ddz2-board.test.ts`。
  3. 实现模板与样式：顶栏 2 人场景胶囊；左底牌面板（复用 BottomCards hideLabel + badge，绝对定位以 `.table` 为基准）；对手 Seat 默认档 + avatarMode identity + baseScore 0 + `:deep` 局部 78px 头像/22px 昵称/重算 count-tile margin-top/压缩金币位/倒计时 64×68 放左侧；阶段流内胶囊（高 28、22px 字）+ 5 点 + 2 人紧凑 redeal 横幅替换；修 `.table__mid--two` 层叠顺序并用 column 布局（gap 4）；`.table__two-dead` 绝对定位右侧；删除旧 `.table__two-center`；我的 Seat identity + baseScore 0 + 底栏头像 84px；`.table--two` 手牌负 margin 覆盖；TableHud hideMultiplier；同步 playing 夹具 bottomCards 3 张。
  4. 跑绿；提交。

## T4 · 审查、全量验证与文档回填
- 独立对抗审查 spec + plan 发现（见审查记录）；修复。
- 独立代码审查 `BASE..HEAD` 的 Critical/Important 问题并修复。
- 全量：`pnpm -C packages/protocol test`、`pnpm -C packages/protocol run build`、`pnpm -C packages/game-service test`、`pnpm -C apps/client test`、`pnpm -C apps/client run lint`。
- 更新 spec/plan 审查记录；工作区干净；推 `dev`（如远端可推）。

## 执行状态与代码审查记录

- T1/T2/T3 已完成并提交；T4 已完成代码审查修复与验证。
- 验证结果：protocol 29 文件 / 400 测试通过 + `tsc` 构建通过；game-service 全量 39 文件 / 312 测试通过，协议校验修订后 `ddz2-runtime` 6 测试重跑通过；client `vue-tsc --noEmit` 通过，定向测试全绿，全量 149 文件 / 2124 测试通过（仅 `test/app-endpoint.test.ts` 为既有环境语法失败，未触碰 `scripts/build-app.mjs`，`node --check` 通过）。
- 代码审查 Important 修复：protocol 强制 playing/ended 的 `landlordSeat`；旧 spec/用例标题同步；2 人对手托管徽标绝对定位 + 阶段胶囊 `box-sizing: border-box` 并加源码断言。

## 计划审查记录

独立对抗审查（2026-12-17）阻断/高项均已并入 spec D6/D7/D10 与 T3 步骤：
- mid 296 纵向预算（78px 对手头像 + 28px 阶段行 + `:deep` 重算 count-tile + 金币压缩 + 我头像 84px）；
- `.table__mid--two` 不设 position（底牌面板以 `.table` 为基准）；
- 2 人 redeal 横幅与测试；
- playing 夹具 bottomCards 同步为 3 张；
- 缩尺全部走 `:deep`，不改 Seat 默认档。
