# 开始游戏页人数选择 UI 人本化设计 spec

> 日期：2026-12-19　状态：待审查　范围：纯客户端（`apps/client`）

## 1. 问题（现状）

[game.vue](../../../apps/client/src/pages/game/game.vue) 的 `.game__players`：
- 只有「2 人 / 3 人」两个小胶囊，无标签、无差异说明（2 人是二人竞技版专属规则，不是少一人）；
- 未选中文字 `$ftl-color-text-muted`（#757575）压深蓝底，对比度低；选中态仅换描边/字色；
- 高度约 39px < 小号控件标准 56px（`$ftl-control-h-sm`），触控目标小；
- 与下方 320px 开始按钮不对齐、视觉游离；默认选 3 人却在右侧，无推荐标记；
- 切换后无任何说明（2 人场规则不同、不补机器人、不显示记牌器）。

## 2. 方案与决策

- **D1 结构**：`.game__players` 保留在 `.game__match` 之外；内部 = 标签「人数」+ 320px 分段控件（与开始按钮同宽）+ 一行动态说明。
- **D2 视觉**：分段容器深蓝半透明；选项 `min-height: $ftl-control-h`(88px，手机横屏 k≈0.52 下 ≈46 CSS px，满足 44px 触控标准)、等宽（`flex: 1 1 0`）、`display:flex; align-items:center; justify-content:center`、显式 `font-size: $ftl-font-md; line-height: 1.2`（不依赖 `font: inherit`）；未选中白字 90%（不再用 `$ftl-color-text-muted`）；选中态沿用现有金语言（`$ftl-color-gold` 描边 + `rgba(gold,.25)` 底 + `$ftl-color-gold-light` 字 + 700）。加 `role="group" aria-label="对局人数"` 与按钮 `aria-pressed`（绑定 `effectivePlayerCount`）。
- **D3 顺序**：斗地主按推荐优先 `[3,2]`（默认 3 在左；判断用 `store.activeGameType === GAME_META.doudizhu.id`，不写中文玩法名）；其他玩法保持 `activePlayerCounts` 原升序（跑得快 `[2,3,4]` 既有测试不变）。
- **D4 文案**：按钮文本仍逐字 `${n} 人`（既有测试/探针按精确文本匹配，不改）；说明行按 `store.effectivePlayerCount` 计算：
  - 斗地主 3 人：`推荐 · 三人经典：一名地主对战两名农民`
  - 斗地主 2 人：`二人竞技版：专属二人规则，不补机器人、不支持记牌器`（与 `GAME_MODES` 规则描述/能力位一致）
  - 其他玩法：`以 ${n} 人开始对局`
  - 「人数」标签色 `rgba($ftl-color-on-primary, 0.9)`、`$ftl-font-sm`；说明行色 `rgba($ftl-color-on-primary, 0.78)`、`$ftl-font-xs`、`line-height:1.4`、`max-width: 640px`（两条文案均 < 640px 单行可容）、`min-height: $ftl-font-xs * 1.4`。
- **D5 行为不变**：仅 `activePlayerCounts.length > 1` 且非匹配中渲染；点击仍只调 `store.setSelectedPlayerCount(n)`；不改 store/协议/匹配载荷；不改「开始游戏」按钮文本（浏览器探针按精确文案点击）。

## 3. 测试判据（新增 `test/game-player-count-ui.test.ts`）

- 斗地主 [2,3]：`.game__players` 带 `role="group"` 与 `aria-label="对局人数"`；渲染「人数」标签；选项顺序 `['3 人','2 人']`；默认 3 按钮 `aria-pressed="true"`、2 为 `false`；说明含「推荐 · 三人经典」；点 2 后 store=2、aria-pressed 翻转、选中类跟随、说明含「二人竞技版…不补机器人、不支持记牌器」。
- 跑得快 [2,3,4]：顺序仍 `['2 人','3 人','4 人']`；说明为 `以 3 人开始对局`，点 4 后更新文案；既有 `lobby-ux` 人数用例保持全绿。
- 陈旧 selected 防护：跑得快 [2,3,4] 选 4 后配置收窄为 [2,3] ⇒ 选项只剩 2/3、3 号 `aria-pressed="true"` 且高亮、说明为 `以 3 人开始对局`（全部绑定 `effectivePlayerCount`）。
- 服务端只开 3 人：`.game__players` 不渲染（既有断言保留）；匹配中隐藏。
- 源码断言（剥注释 `<style>`，按精确规则块提取）：`.game__player-option` 含 `min-height: $ftl-control-h`、`display: flex`、`justify-content: center`、`font-size: $ftl-font-md`、`flex: 1`，不含 `$ftl-color-text-muted`；`.game__player-option--active` 引用 `$ftl-color-gold-light`；`.game__players-label`/`.game__players-hint` 使用 `$ftl-color-on-primary`；`.game__players` 仍在 `.game__match` 外（DOM 断言）。
- 回归：`player-count.test.ts`、`lobby-ux.test.ts`、`game-page-variant.test.ts`、`game-page-entries.test.ts`、`ui-tokens.test.ts`、`auth-ui-wiring.test.ts`。

## 4. 风险

- 既有 `lobby-ux` 断言按钮精确文本 `'2 人'/'3 人'/'4 人'` 与顺序（跑得快）⇒ D3/D4 已规避；不改 `.game__match button` 唯一性。
- `game.vue` 源码禁中文「斗地主」与「在线人数」等词 ⇒ 代码用 `GAME_META.doudizhu.id` 比较，不在页内写玩法名。
- 仅用既有 `$ftl-*` 令牌，无裸 hex/rpx/1px；不新增动画/图片/额外请求。

## 5. 审查记录

设计对抗审查（独立 reviewer）：1 阻断（`font: inherit` 丢字号、缺 flex 居中）→ 已改为显式 `font-size`/居中；4 高（新文案未设色继承深灰、56px 触控不足 44 CSS px、说明行宽度与预留高度矛盾、未钉死用 `effectivePlayerCount`）→ 已逐条修订并补陈旧 selected 用例；1 低（源码闸/字面量风险、源码断言方式、group/aria 判据）→ 已并入。结论：修订后可进入计划。

代码审查（独立 reviewer，提交 aa32e9d）：Important 1（选项 `uni-button` 默认 `::after` 细边在透明底上浮现）→ 已加 `&::after { border: none; }` 并补源码断言；Minor 3（斗地主优先顺序改显式 [3,2] 防未来 4 人挤走 3、补 label/hint/active/`::after` 源码断言、修正并合并重复模板注释）→ 已全部处理。定性：可交付。
