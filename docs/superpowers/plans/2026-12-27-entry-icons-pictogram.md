# 入口图标无字化重绘 — 实现计划（2026-12-27）

## 任务

1. TDD：在 `apps/client/test/ui-art.test.ts` 增加「透明底金/墨线稿」断言（校验 56×56 RGBA、透明比例、金色/墨色像素占比），对现有方章运行确认红。
2. 实现：`scripts/gen-ui-emblem.mjs` 将 `sealIconSvg(ch)` 替换为 `entryIconSvg(kind)`（奖杯 / 齿轮 / 书卷 / 双牌 / 礼盒；`gift` 深墨；`gradientUnits=userSpaceOnUse`），运行 `node scripts/gen-ui-emblem.mjs` 生成 5 张 56×56 PNG；确认 `emblem-jade/win`、`texture-paper` 字节无变化。
3. 文档：更新 `apps/client/src/static/ASSETS.md` 入口图标描述与实测体积。
4. 验证：`ui-art` / `ui-icons` / `asset-budget` / `art-slots` / `asset-text-rollback` / `lobby-weile-ui` / `lobby-level-tone` / `lobby-modes` / `game-page-entries` + `vue-tsc --noEmit`；预览联络表目视 56px 与原尺寸按钮效果；提交。

## Global Constraints

- 不改文件名、尺寸、组件模板与 `ui-icons.json`；不改 emblem/texture-paper 素材。
- 生成器确定性输出，重跑幂等。
- 提交尾附 `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。
