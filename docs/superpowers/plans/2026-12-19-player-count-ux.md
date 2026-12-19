# 开始游戏页人数选择 UI 人本化 实现计划

> 对应 spec：`docs/superpowers/specs/2026-12-19-player-count-ux-design.md`　分支：`dev`

## 约束

- 纯客户端：仅改 `apps/client/src/pages/game/game.vue` + 新增 `apps/client/test/game-player-count-ui.test.ts` + 本批 docs。
- 保留锚点：`.game__players` 在 `.game__match` 外；`.game__player-option` 按钮文本仍逐字 `${n} 人`；`.game__match button` 唯一；「开始游戏」文案不变。
- 顺序：斗地主 `[3,2]`（用 `store.activeGameType === GAME_META.doudizhu.id`），其他玩法保持 `store.activePlayerCounts` 升序。
- 所有展示/高亮/文案绑定 `store.effectivePlayerCount`（不读 `selectedPlayerCount`）。
- 令牌纪律：只用 `$ftl-*`，无裸 hex/rpx/1px/动画/素材；`game.vue` 不含中文「斗地主」或「在线人数」。
- 提交信息末尾：`Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`；不提交原有 `AGENTS.md` 改动。

## Task 1（TDD）：人数选择器 UI

**Files**：`apps/client/src/pages/game/game.vue`、`apps/client/test/game-player-count-ui.test.ts`

**实现要点**
1. script 新增：
   ```ts
   const playerCountOptions = computed(() =>
     store.activeGameType === GAME_META.doudizhu.id
       ? [...store.activePlayerCounts].sort((a, b) => b - a)
       : store.activePlayerCounts,
   );
   const playerCountHint = computed(() => {
     const count = store.effectivePlayerCount;
     if (store.activeGameType === GAME_META.doudizhu.id) {
       if (count === 3) return '推荐 · 三人经典：一名地主对战两名农民';
       if (count === 2) return '二人竞技版：专属二人规则，不补机器人、不支持记牌器';
     }
     return `以 ${count} 人开始对局`;
   });
   ```
2. 模板 `.game__players`（仍在 `.game__match` 外）：
   - 外层加 `role="group" aria-label="对局人数"`；
   - `.game__players-row`（纵向：标签在上、320px 分段控件在下）：
     `<text class="game__players-label">人数</text>` + `.game__players-tabs`（`v-for="n in playerCountOptions"`，按钮带 `:aria-pressed="store.effectivePlayerCount === n ? 'true' : 'false'"`，文本 `{{ n }} 人` 不变，点击仍 `store.setSelectedPlayerCount(n)`）；
   - `.game__players-hint` 渲染 `{{ playerCountHint }}`。
3. 样式替换 `.game__players` / `.game__player-option` 块（扁平选择器、冒号后带空格）：
   - `.game__players` 纵向居中 gap `$ftl-space-5`、max-width 640px；`.game__players-row` width 320px、flex column、align-items flex-start、gap `$ftl-space-3`；
   - `.game__players-label`：`rgba($ftl-color-on-primary, 0.9)`、`$ftl-font-sm`、line-height 1.2；
   - `.game__players-tabs`：width 100%（=320px）、flex gap `$ftl-space-3`、padding `$ftl-space-2`、深蓝半透明底 + hairline 描边 + radius-lg；
   - `.game__player-option`：`flex: 1 1 0; display: flex; align-items: center; justify-content: center; min-height: $ftl-control-h; margin: 0; padding: 0 $ftl-space-5; border: $ftl-hairline solid transparent; border-radius: $ftl-radius-md; background: transparent; color: rgba($ftl-color-on-primary, 0.9); font-size: $ftl-font-md; line-height: 1.2; cursor: pointer;`（**不含** `font: inherit` 与 `$ftl-color-text-muted`）；
   - `--active`（独立扁平规则）：`border-color: $ftl-color-gold; background: rgba($ftl-color-gold, 0.25); color: $ftl-color-gold-light; font-weight: 700;`；
   - `.game__players-hint`：`color: rgba($ftl-color-on-primary, 0.78); font-size: $ftl-font-xs; line-height: 1.4; text-align: center; min-height: $ftl-font-xs * 1.4; max-width: 640px;`。

**TDD 步骤**
1. 写 `test/game-player-count-ui.test.ts`（红）：
   - 脚手架参照 `game-friends-layout.test.ts`：`createPinia/setActivePinia`、`installUniStub`/`localStorage.clear()`、`clientConfig.token=''`、`stubFetch` 对 `/card-counter/status` 与 `/rooms` 返回 `{code:0,data:[]}` 信封、`startGameSession(() => new FakeSocket())`、`mount(GamePage,{global:{plugins:[pinia]}})`、记录 wrapper、`afterEach` 卸载与清理；`nextTick` 从 vue import。不设 `auth.page`、不断言导航。
   - 斗地主配置 `supportedPlayerCounts:[2,3]`：断言 `.game__players` 有 `role=group`/`aria-label=对局人数`；`.game__players-label` 文本「人数」；选项文本 `['3 人','2 人']`；3 号 `aria-pressed='true'`、2 号 `'false'`；hint 含「推荐 · 三人经典」；点「2 人」后 `store.selectedPlayerCount===2`、aria 翻转、`.game__player-option--active` 文本「2 人」、hint 含「二人竞技版」与「不补机器人」。
   - 跑得快 `[2,3,4]`：选项 `['2 人','3 人','4 人']`；hint「以 3 人开始对局」；点 4 后 hint「以 4 人开始对局」。
   - 陈旧 selected：跑得快 `[2,3,4]` 选 4 → 用 `store.setClientConfig` 收窄为 `[2,3]`（`await nextTick`）⇒ 只渲染 2/3，3 号 active/aria-pressed=true，hint「以 3 人开始对局」。
   - 只开 `[3]`：同一夹具先断言多人数时 `.game__players` 存在（正对照），再把配置改为只开 `[3]` / 或初始只开 `[3]` 断言不存在（须显式设 activeMode 与对应 games 配置，不得靠缺省回落假绿）。
   - matching：先用多人数夹具断言 `.game__players` 存在，再 `store.setMatching(true); await nextTick()` 断言不存在，取消后恢复。
   - 源码断言（剥注释 `<style>`、精确规则块提取、正则 `\s*:\s*` 容忍空白）：`.game__player-option` 含 `min-height: $ftl-control-h`、`display: flex`、`justify-content: center`、`font-size: $ftl-font-md`、`flex: 1`，不含 `$ftl-color-text-muted`/`font: inherit`；`--active` 引用 `$ftl-color-gold-light`；label/hint 使用 `$ftl-color-on-primary`；DOM：`.game__match .game__player-option` 不存在。
2. 运行确认红（`corepack pnpm -C apps/client test test/game-player-count-ui.test.ts`）。
3. 按上面要点改 `game.vue`。
4. 跑绿：新测试 + `player-count.test.ts`、`lobby-ux.test.ts`、`game-page-variant.test.ts`、`game-page-entries.test.ts`、`ui-tokens.test.ts`、`auth-ui-wiring.test.ts`。
5. 提交：`feat(client): 优化开始游戏页人数选择控件`。

## Task 2：验证与审查收尾

1. `corepack pnpm -C apps/client run lint`。
2. 独立代码审查（diff 只含本任务）→ 修 Critical/Important → 补测。
3. `corepack pnpm -C apps/client test` 全量（已知既有 `app-endpoint.test.ts` 环境性失败，单独说明）。
4. 更新 spec/plan 审查记录与状态；提交审查修复。

## 计划审查记录

独立计划对抗审查：高×2（计划示例 CSS 无空格与源码断言不一致、删 `font:inherit`；matching/只开 3 人断言可能恒真）→ 已统一 CSS 格式/断言容忍空白、补正对照与 `nextTick`；低×3（分段控件宽度 320 与标签排布、源码块提取边界/扁平选择器、测试脚手架/auth.page/nextTick）→ 已定 `.game__players-row` 纵向 + `.game__players-tabs` 100% 宽 320、扁平 `--active` 规则、脚手架对齐既有文件。结论：修订后可开工。

## 代码审查记录

独立代码审查（aa32e9d）：Important 1（uni-button 默认 `::after` 细边在透明底上浮现）→ 加 `&::after { border: none; }` + 源码断言；Minor 3（显式推荐优先级 [3,2]、补齐 label/hint/active/`::after` 断言、合并模板注释）→ 已处理。任务状态：实现与审查修复完成。
