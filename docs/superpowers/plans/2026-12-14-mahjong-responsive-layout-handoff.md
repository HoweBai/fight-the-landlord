# 交接：麻将牌桌响应式布局（超宽/高屏空间利用，2026-12-14）

## 状态一句话

v21 布局重构已完成、全量验证通过并部署测试服（dev `414d8148`，tag `dev-414d814`）。
用户反馈**宽屏手机左右空白过大**（约 2.17:1 屏幕两侧各约 11% 留白），已确认按推荐方案
「四区锚定 + 中央居中」实现响应式布局；**新会话从设计 spec 开始按 `docs/dev-process.md` 全流程做到全量验证 + 必要时部署**。
本轮只写交接与提示词，尚未写响应式 spec/代码。

## 背景与原因

- 当前 v21（及 v15–v20）采用**固定 1334×750（16:9）构图**：`LandscapeStage` 用
  `k = min(usableW/1334, usableH/750)` 缩放；更宽的手机（18:9～21:9）由高度决定 k，
  多出的宽度全部变成左右两侧等宽空白（2400×1080 时设计画布 1666.67×750，左右各约 166 设计 px 留白）。
- 4:3 / 3:2 平板或更高屏幕则上下留白。
- 这是 v21 spec 已登记的「超宽屏/高屏侧区贴安全区」P1 候选。

## 用户已确认的方向（推荐方案：四区锚定 + 中央居中）

1. **不放大裁切、不拉伸牌面、不下调牌面视觉尺寸**：牌/字号/头像保持固定视觉大小
   （沿用 `layoutMetrics` 的 k 模型与安全区 inset）；只重排空间。
2. **用实际设计画布 W×H 计算布局**（`LandscapeStage` 已经提供 `canvas.width/height ≥ 1334×750`）：
   不再把实际画布缩回 1334×750 再居中，而是把多出的空间分配给弹性锚点。
3. **左右扇区贴安全边**：
   - 左侧：左家座位牌、左家牌背列/副露、左 callout、自家座位牌贴左安全边；
   - 右侧：右家座位牌、右家牌背列/副露、右 callout、出牌按钮、胡/杠侧栏槽贴右安全边。
4. **上下贴边**：
   - 顶部：顶栏全宽（已是页面层）、上家座位牌/牌背/副露贴顶；
   - 底部：自家手牌、自家副露、听牌带、自家座位牌贴底；
   - 高屏多出的高度成为上下结构间绒面缓冲。
5. **中央保持紧凑居中**：中央盘 160×160、四家牌河环（10×2 / 4×5，19+N）保持现有尺寸与
   相互间距，在可用区域居中；不随屏幕拉宽变形或把牌河推离中央盘。
6. **边界**：
   - 16:9（1334×750）**逐值保持 v21 现状**（回归基线）；
   - 刘海/挖孔安全区继续由 `LandscapeStage` 的 insets 处理；
   - 超宽屏/超高屏设**最小缓冲/最大拉伸上限**（不能把元素拉得太散），具体阈值在设计 spec 中定并给出原型/测试；
   - 牌河环、手牌、听牌带、决策带、callout、角标、座位牌之间仍需零撞（复用/扩展 geometry checks）。
7. **范围**：纯客户端布局与几何（预计 `mahjong-layout-v21.ts` 演进/新响应式几何函数、Board 传实际设计画布、
   样式少量适配、测试/原型/截图）；不改协议/shared/game-service/规则/结算/admin/数据库；
   不新增 JS 计时器、不新做美术素材、不改 v21 组件交互语义（DecisionTray/PlayActions/SeatCallout 等保持）。
8. **优先级**：
   - 横向弹性（18:9～21:9 宽屏手机）是用户截图主诉，必须解决；
   - 纵向弹性（4:3 / 3:2 平板、更高屏）一并实现；注意把固定 y 锚点（自家座位牌、左右/上下
     callout、左右座位牌、牌背列等）改成相对 H 的锚点，避免只移中央盘造成脱节。
9. **不做**：整体放大填满（裁切/变形）、只放大中央、固定构图加侧边装饰栏、改变牌桌视觉 token 体系。

## 必读产物与基线

- 流程：`CLAUDE.md`、`docs/dev-process.md`
- v21 设计真源：`docs/superpowers/specs/2026-12-14-mahjong-table-v21-design.md`
- v21 几何原型（135 例 ALL GREEN）：`docs/superpowers/specs/2026-12-14-mahjong-table-v21-geometry.mjs`
- v21 实现计划/审查记录：`docs/superpowers/plans/2026-12-14-mahjong-table-v21.md`
- v21 交接：`docs/superpowers/plans/2026-12-14-mahjong-table-v21-handoff.md`
- 当前布局实现：`apps/client/src/game/mahjong-layout-v21.ts` 及 `apps/client/test/mahjong-layout-v21.test.ts`
- Board 接线：`apps/client/src/components/table/mahjong/MahjongBoard.vue`（`loads`/`layout`/`hubStyle`/`handStyle`/各 rect 样式）
- 画布模型：`apps/client/src/composables/useLandscapeCanvas.ts`（`layoutMetrics`：k 与设计 W×H）、`LandscapeStage.vue`
- 注意 dist 前置：改协议/共享后先 `pnpm -C packages/protocol build && pnpm -C packages/shared build`（本片是纯客户端，仍按要求全量验证）
- 基线：dev `414d8148`，测试服 tag `dev-414d814`；回滚点 `dev-51e939a`

## 流程要求（按 docs/dev-process.md）

1. **设计 spec**：新建 `docs/superpowers/specs/YYYY-MM-DD-mahjong-table-responsive-design.md`（可同日）
   + 几何原型 `.mjs`（覆盖 16:9 基准、19.5:9/20:9/21:9 宽屏、4:3/3:2 高屏、2400×1080 等，
   含 checks：画布内/实体零交叠/决策带约束/角标只覆盖自己座位牌/座位牌与角标贴边等）。
   做**独立设计对抗审查**并修订。
2. **实现计划**：`docs/superpowers/plans/YYYY-MM-DD-mahjong-table-responsive.md`（任务拆分、Files/Interfaces/
   TDD 红→绿步骤、回归命令、Global Constraints）+ **独立计划对抗审查**并修订。
3. **TDD 实现**：小步提交，每任务先写失败测试→跑红→最小实现→跑绿→提交；commit 末尾带
   `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。
4. **独立代码审查**（对照 spec/plan；Critical/Important 必修）+ 修复。
5. **全量验证**：
   - `pnpm -C apps/client test`、`pnpm -C apps/client run lint`
   - `pnpm -C packages/protocol test`、`pnpm -C packages/shared test`、`pnpm -C packages/game-service test`
   - `pnpm -C tools/conformance test && pnpm -C tools/conformance lint`
   - `pnpm -C apps/client build:h5` 真构建
   - 真浏览器截图（真实 `MahjongBoard` 经生产 `layoutMetrics` + stage scale，临时 preview 用完删除）：
     至少 1334×750、1623×750、1334×1000、2400×1080，另加一张 2.17:1 宽屏（如 1280×590 或接近截图的
     2400×1080 等）与 4:3 高屏；检查 broken=0、控制台 0 错误、无溢出、DOM rect 与 layout 一致、
     16:9 基准与 v21 截图/锚点一致。
   - 工作区干净；更新 spec/plan 审查记录、交接/偏差台账。
6. **推送/部署**：全量验证通过后推送 dev 并 `bash scripts/deploy/deploy-dev.sh` 部署测试服
   （沿用上一片授权）；如出现产品取舍（阈值/最大拉伸等）先问用户。不要在本片顺带做其他功能。

## 新会话提示词（可直接复制）

```text
请按 docs/dev-process.md 从「设计 spec」开始，实现麻将牌桌响应式布局（空间利用）并做到全量验证完成（通过后推送 dev 并部署测试服）。

先读：
1. CLAUDE.md、docs/dev-process.md
2. docs/superpowers/plans/2026-12-14-mahjong-responsive-layout-handoff.md（本片交接与用户已确认方向）
3. docs/superpowers/specs/2026-12-14-mahjong-table-v21-design.md、对应的 geometry.mjs 与实现计划
4. apps/client/src/game/mahjong-layout-v21.ts、apps/client/test/mahjong-layout-v21.test.ts
5. apps/client/src/components/table/mahjong/MahjongBoard.vue
6. apps/client/src/composables/useLandscapeCanvas.ts、LandscapeStage.vue

任务范围（已确认方案，不要重新设计方向）：
- 原因：v21 固定 1334×750 构图居中缩放，宽屏手机左右空白大、高屏上下空白大。
- 采用「四区锚定 + 中央居中」：牌面/字号视觉大小不变、不裁切不拉伸；用实际设计画布 W×H 计算布局；
  左右扇区（座位牌/牌背/副露/callout/出牌与胡杠槽）贴左右安全边；顶部组贴顶、底部组（手牌/副露/听牌/自家座位牌）贴底；
  中央盘与四河环保持固定尺寸相互间距并居中；超宽/超高设最小缓冲/最大拉伸上限；16:9 逐值保持 v21 现状。
- 宽屏手机（18:9～21:9）横向弹性必须解决；4:3/3:2 高屏纵向弹性一并实现（把固定纵向锚点改为相对 H）。
- 纯客户端几何/布局改造；不改协议/规则/服务端语义/结算/admin/数据库；不新增 JS 计时器/素材；保留 v21 组件交互语义。
- 流程：新写响应式 spec + 几何原型 + 独立设计对抗审查 → 实现计划 + 独立计划对抗审查 → TDD 小步实现（每步红→绿→提交，attribution）→ 独立代码审查修 Critical/Important → 全量验证（client test+lint、protocol/shared/game-service test、conformance test+lint、H5 真构建、真浏览器多分辨率截图含 16:9 基准/宽屏 2.17:1/4:3/2400×1080、无破图无控制台错误、DOM rect 核对）→ 工作区干净、更新文档/台账 → 推送 dev 并部署测试服（bash scripts/deploy/deploy-dev.sh）。
- 产品阈值拿不准时先问我；其余技术细节自行决定。
```
