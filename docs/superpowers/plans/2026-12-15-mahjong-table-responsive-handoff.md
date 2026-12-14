# 交接：麻将牌桌响应式布局（超宽/高屏空间利用，2026-12-15）

## 状态一句话

**已完成：设计 spec + 400 例几何原型（设计对抗审查修订）→ 实现计划（计划对抗审查修订）→
TDD 实现（`2429bf6b`）→ 独立代码审查（C0/I0/Minor6 全修，`37c4f5ed`）→ 全量验证（含真浏览器
9 张多分辨率截图）→ 推送 dev（`414d8148..024f5665`）→ 部署测试服（tag `dev-024f566`，
`/api/health` 钉 IP=200、`/admin/app.js` 与 tag 逐字节一致、站点根 200；回滚点 `dev-414d814`）。**
详见文末「实现结果」。

## 需求与用户确认方向

- 原因：v21 固定 1334×750 构图居中缩放；宽屏手机（18:9～21:9）左右空白大、4:3/3:2 高屏上下空白大。
- 方案（已确认）：**四区锚定 + 中央居中**
  - 牌面/字号视觉尺寸不变（沿用 v21 token）；用实际设计画布 W×H 计算布局；
  - 左右扇区贴左右安全边；顶部组贴顶；底部组（手牌/副露/听牌/自家座位牌）贴底；
  - 中央盘 160×160 与四河固定环保持尺寸/相互间距并居中；
  - 左右扇区纵向跟随中央环中线（`dy=(FH-750)/2`）；
  - 16:9（比例恰 1334:750）逐值保持 v21；
  - **最大拉伸上限 1800×1100 设计画布 px（用户 2026-12-15 确认）**：上限内全拉伸，超限后构图
    按上限居中、多出空间为对称绒面缓冲；公共入口不会同时两维超基准（一端恒为 1334/750）。
  - 不做：整体放大/裁切/拉伸、只放大中央、侧边装饰栏、改 token 体系/协议/规则/服务端/
    admin/DB/结算/组件交互语义/计时器/素材。

## 产物

| 产物 | 路径 |
|---|---|
| 设计 spec（唯一真源） | `docs/superpowers/specs/2026-12-15-mahjong-table-responsive-design.md` |
| 几何原型（400 例 ALL GREEN） | `docs/superpowers/specs/2026-12-15-mahjong-table-responsive-geometry.mjs` |
| 实现计划（含计划/代码审查/验证记录） | `docs/superpowers/plans/2026-12-15-mahjong-table-responsive.md` |
| 本交接 | `docs/superpowers/plans/2026-12-15-mahjong-table-responsive-handoff.md` |
| 偏差台账 | `docs/superpowers/plans/deviation-ledger.md`（2026-12-15 条目） |
| 上一片交接（v21） | `docs/superpowers/plans/2026-12-14-mahjong-responsive-layout-handoff.md` |
| 截图/预览证据（不入库） | `.superpowers/mahjong-responsive/{live-shoot.mjs,live-shots/*.png}` |

## 实现要点

- 仅改 `apps/client/src/game/mahjong-layout-v21.ts`（纯几何）+ 两测试文件；`MahjongBoard.vue`
  零行为改动（已用 `layoutMetrics` 设计画布口径调布局）。
- 新导出/tokens：`MAHJONG_TABLE_TOKENS_V21` 新增 `maxDesignW: 1800`、`maxDesignH: 1100`；
  `TableLayoutV21` 必返 raw 字段 `designW/designH/frameW/frameH`、`offsetX=ox*u/offsetY=oy*u`；
  `u=min(W/1334,H/750)`（`|u-1|≤1e-9` 钳为 1）；`rects.bar` 唯一全宽特例 `(0,0,W,64u)`。
- 锚点公式（frame `FW×FH`，`cx=FW/2`、`dy=(FH-750)/2`、`cy=353+dy`）：
  - 手牌顶 `FH-120`、听牌带 `FH-170..FH-125`、selfPlate `FH-182`、calloutSelf `FH-282`、
    discard `FH-92`、playSlots `FH-164/FH-236`；
  - 上家组顶 70 / topPlate 76 / calloutTop 132；左右牌背/副露 `128+dy`、左右座位牌 `260+dy`、
    calloutLeft `160+dy`、calloutRight `316+dy`；
  - 上/下河 `cy-223 / cy+109`、左右河 `cy-96.92`、prompt bottom=ownRiver bottom、hub/prompt/
    topGroup/selfGroup/ting 水平居中 cx。
- 输入归一：`discards` 补 `Number.isFinite`（±Infinity/NaN→0）；其余沿用 v21 守卫。
- checks：v21 全部 + 响应式贴边/贴顶底/居中/环间距/随 dy/playSlots/bannerAnchors/ting.band/
  左右河对称/上下河同列/bar frame；输出再查 rects + 8 角标 + badgeRect + bannerAnchors +
  ting.band + bar 输出全宽。

## 验证证据（最终代码 `37c4f5ed`）

- 原型：`ALL GREEN (400 cases)`（25 档 × 16 态）。
- `pnpm -C apps/client test`：146 files passed | 2 skipped (148)；**2066 passed | 2 skipped (2068)**。
- `pnpm -C apps/client run lint`（vue-tsc）：通过。
- `packages/protocol` 28/388、`packages/shared` 51/569、`packages/game-service` 38/306、
  `tools/conformance` 5/58 + lint、protocol/shared dist build：全部通过。
- `pnpm -C apps/client build:h5`：`DONE Build complete.`
- 真浏览器（Chromium 1243 CDP；生产 `layoutMetrics` + Stage scale 复刻；临时 preview 已删除）：
  9 张截图全部 ok（normal 1334×750 / 1623×750 / 1280×590 2.17:1 / 2400×1080 20:9 /
  1024×768 4:3 / 1334×1000 / 844×390 19.5:9 + claim-1280×590 + lack-1024×768）：
  broken=0、bgBroken=0、console errors=0、scrollOverflow=0、trayOverflow=0、calloutOverflow=[]、
  domDiffs=[]（DOM rect 折算设计坐标与 layout 逐项 ≤1.5px）、tile/hub/plate 物理尺寸校验通过。
  16:9 基线锚点与 v21 逐值一致；宽屏左右贴边、高屏上下贴底、中央环居中；目视核对无破图/遮挡。
- 已知边界：conformance 真栈本机无 Docker 未跑；截图拍摄于 `2429bf6b`，`37c4f5ed` 仅注释/非有限
  discards 守卫/额外 checks/测试（不改变合法输入渲染），修复后全量测试、lint、H5 构建均复跑通过；
  真机验收不在本片范围。

## 提交范围

- `501c9174` docs：响应式设计 spec + 400 例几何原型 + 设计审查记录。
- `ada28cec` docs：实现计划 + 计划审查修订。
- `2429bf6b` feat：响应式布局几何 + 400 矩阵/宽高/物理16:9/cap/安全区/Board 独立锚点测试。
- `37c4f5ed` fix：代码审查 Minor 6 项修复 + 测试补强 + 原型 discards 守卫同步。
- `024f5665` docs：计划验证/代码审查记录 + 偏差台账 + 本交接文档；推送 dev 后执行
  `bash scripts/deploy/deploy-dev.sh` → tag **`dev-024f566`** 部署测试服成功
  （`/api/health` 钉 IP=200、`/admin/app.js` sha256 一致、站点根 200；回滚点 `dev-414d814`）。
  部署后仅追加本文件/台账/记忆中的部署结果记录，不影响镜像代码。
