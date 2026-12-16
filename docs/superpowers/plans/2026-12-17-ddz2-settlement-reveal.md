# 二人斗地主终局亮牌与结算查看实现计划

> spec：`docs/superpowers/specs/2026-12-17-ddz2-settlement-reveal-design.md`。

## T1 · 延迟两档 + revealNow + skip 按钮
- Files: `apps/client/src/composables/settlementRevealDelay.ts`、`useSettlementReveal.ts`、
  `apps/client/src/components/table/ddz/DdzBoard.vue`、`apps/client/src/pages/table/table.vue`、
  `apps/client/test/settlement-reveal.test.ts`、`apps/client/test/ddz2-board.test.ts`。
- TDD：先加 2 人 3000ms / revealNow / 2 人集成延迟与跳过 / DdzBoard 按钮 emit 测试 → 跑红；
  实现常量与选择逻辑、`revealNow`、DdzBoard `skip-reveal` 事件与动作行提示、壳接线 → 跑绿；提交。

## T2 · 查看牌桌
- Files: `apps/client/src/components/Settlement.vue`、`apps/client/src/pages/table/table.vue`、
  `apps/client/test/table-settlement-ui.test.ts`、`apps/client/test/settlement-reveal.test.ts`。
- TDD：Settlement `showInspect` 正反例与 `inspect` emit；2 人壳集成隐藏/恢复测试 → 跑红；
  实现 props/emit/按钮与壳 `settlementMinimized` 状态、复位、样式 → 跑绿；提交。

## T3 · 审查与验证
- 独立对抗审查 spec+plan；实现后代码审查 Critical/Important 修复；定向 + 全量测试 + `vue-tsc`；
  回填审查记录。

## 审查记录

- 独立对抗审查（spec/plan）与代码审查的阻断/高项均已处置，见 spec「审查记录」。
- 验证：定向测试 `settlement-reveal`、`table-settlement-ui`、`ddz2-board`、`pdk-settlement` 60 项通过；`vue-tsc --noEmit` 通过；全量 client 149 文件 / 2135 测试通过（仅既有 `test/app-endpoint.test.ts` 环境 SyntaxError 未变）。
