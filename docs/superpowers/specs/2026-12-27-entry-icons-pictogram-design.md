# 入口图标无字化重绘（2026-12-27）

## 背景 / 问题

`icon-{rules,history,counter,gift,settings}.png` 原为青玉方章 + 单字（规/绩/记/助/设），在 30–32px 顶栏按钮里文字小且生硬；2026-12-26 对方案 A 批量重绘的复审已将其列为「无旧版可回滚、需重画为图形」的 5 张素材。

## 范围

- 做：重绘 `apps/client/src/static/ui/icon-{rules,history,counter,gift,settings}.png` 为透明底金色线稿；更新 `scripts/gen-ui-emblem.mjs`、`apps/client/src/static/ASSETS.md`、`apps/client/tests/ui-art.test.ts`。
- 不做：不改组件模板 / 尺寸 / 文件名 / `ui-icons.json` 映射；不改 `emblem-jade/win`、`texture-paper`；不改入口按钮布局与文案。

## 决策表

| # | 决策 | 说明 |
|---|---|---|
| D1 | 画法 = 透明底金色线稿（用户 2026-12-27 选定） | 无方章底；`#f7e3a8 → #e7c98a → #b88f46` 纵向鎏金渐变描边，4px 圆头圆角，56×56 原尺寸 |
| D2 | 图形语义 | history=奖杯、settings=齿轮、rules=摊开的书卷、counter=扇形双牌+菱形、gift=礼盒（带蝴蝶结） |
| D3 | `icon-gift` 用深墨线稿例外 | 大厅 `.lobby__relief` 按钮底色是 `$ftl-gf-gold-light`（金底），金色线稿对比不足；改用深墨渐变 `#1f6b58 → #113d33`，与按钮文字 `$ftl-gf-ink-on-gold` 同色系 |
| D4 | SVG 渐变用 `gradientUnits="userSpaceOnUse"` | 竖线路径的 bbox 宽为 0，objectBoundingBox 渐变会渲染成黑色像素（实现时实测踩到） |
| D5 | 生成脚本沿用 `scripts/gen-ui-emblem.mjs` | 替换 `sealIconSvg` 为 `entryIconSvg(kind)`；确定性字节输出；重跑不改动 emblem/texture-paper |

## 测试判据

- `ui-art.test.ts` 新增：5 张均为 56×56 8-bit RGBA、≤ 4 KiB、四角透明；
- 透明像素占比 ≥ 55%（排除实心方章）；
- 可见像素（alpha > 128）：4 张金色系 R>G>B 占比 ≥ 95%；`icon-gift` 深墨系 G>R 且 G>B ≥ 95%；
- 既有 `ui-icons` / `asset-budget` / `art-slots` / `lobby-*` / `game-page-entries` 测试保持全绿。

## 涉及文件

- `scripts/gen-ui-emblem.mjs`
- `apps/client/src/static/ui/icon-{rules,history,counter,gift,settings}.png`
- `apps/client/src/static/ASSETS.md`
- `apps/client/test/ui-art.test.ts`

## 审查记录

- 自审（2026-12-27）：发现 `icon-gift` 的按钮为金底、金色线稿低对比 → 增加 D3 深墨变体并由测试区分色调；发现竖线零宽 bbox 导致渐变渲染成黑块 → D4 改 userSpaceOnUse；预览 56px / 30–32px 按钮模拟均清晰。
