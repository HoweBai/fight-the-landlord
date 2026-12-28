# 交接：麻将牌桌 UI 修复片（玩家视角真实缺陷，2026-12-15）

## 状态一句话

**已完成：设计 spec + 656 例几何原型（设计对抗审查修订）→ 实现计划（计划对抗审查修订）→
TDD 实现（`dd72bc52` / `6fa02488` / `adbfcd7e`）→ 独立代码审查（Important 1 + Minor 2 全处置，
`bf7795b4`）→ 全量验证（含真浏览器 44 景多分辨率截图/几何门禁）→ 文档/交接 → 推送 dev
（`96bb5860`，含 rebase 集成远端跑得快布局 `f022ee3a`）→ 部署测试服（tag `dev-96bb586`，
GitHub Actions run 49357452562 成功；`/api/health` 钉 IP=200、`/admin/app.js` 与 tag 逐字节一致；
回滚点 `dev-024f566`）。** 详见文末「部署结果」。

## 用户确认的三项产品取舍

1. 小屏适配 = **关键 HUD 物理下限**：座位牌/角标/按钮/文字按 stage scale 反比放大（cap 1.4，
   Hub 1.15 / lack 1.2 / bar 1.3 / soft 1.15），牌面/手牌/牌河/环保持不变；16:9 不再是 v21
   像素级基线（`mahjongHudScale`：k<1 即启用，1280×720 hud≈1.042）。
2. 免费房分数 = **无余额隐藏分数行**（`balance=null` 不渲染 `.mj-chip__score`，0 显示 0）。
3. 身份区分 = **四色 + 标记 + 方位**（四方位主题色 + avatar 主题环 + 上/对/下相对单字；
   不新增美术素材）。

## 产物

| 产物 | 路径 |
|---|---|
| 设计 spec（唯一真源，含 §9 验证期修订） | `docs/superpowers/specs/2026-12-15-mahjong-ui-fixes-design.md` |
| 几何原型（656 例 ALL GREEN） | `docs/superpowers/specs/2026-12-15-mahjong-ui-fixes-geometry.mjs` |
| 实现计划（含计划/代码审查/验证记录） | `docs/superpowers/plans/2026-12-15-mahjong-ui-fixes.md` |
| 本交接 | `docs/superpowers/plans/2026-12-15-mahjong-ui-fixes-handoff.md` |
| 偏差台账 | `docs/superpowers/plans/deviation-ledger.md`（2026-12-15 UI 修复片条目） |
| 上一片交接（响应式布局） | `docs/superpowers/plans/2026-12-15-mahjong-table-responsive-handoff.md` |
| 截图/取证（gitignored） | `.superpowers/mahjong-ui-fixes/live-shots/*.png`（44 张） |

## 实现要点

- 几何（`mahjong-layout-v21.ts`）：`mahjongHudScale(stageScale)=clamp(1/k,1,1.4)`（非数字/非有限
  →1）；`mahjongTableLayoutV21` 第 4 参 `{hudScale}`，内部按宽度二次封顶 `widthCap`
  （FW=1334 时 ≈1.32531）并返回有效 `hud`；baseline 新锚点：seatPlate 156×48、calloutH 96、
  侧列 212 / meldX 246.34、四槽角标 `{lack,status,dealer,trustee}`（36×18 / 20×18）、
  PlayActions 按钮 96h×64h / 步进 8+64h、prompt 560×122 与牌面/手牌/牌河/环不变。
- Board：`rootVars` 下发 `--mj-u`（layout.u）与 `--mj-hs` / `--mj-hs-hub` / `--mj-hs-tray` /
  `--mj-hs-lack` / `--mj-hs-soft` / `--mj-hs-bar`（全部来自 layout.hud 有效值）；向
  DecisionTray/PlayActions 传 `:hud="layout.hud"`（SeatCallout 不传）；四槽角标独立不互吞；
  顶栏规则按钮 `<button>规则</button>` + aria-label；听牌拆 `myTingVisible` 与按座位 ting
  （我胡/退场只隐藏自己听牌带，不隐藏他家听角标）；手牌 `.mj__hand-tile--drawn` 高亮。
- SeatChip：`side/relation/relationLabel` props + nameline 行（rel+name+score）+
  padding-right 38h 角标安全区 + 无余额隐藏分数 + 四主题 token（对比度 ≥4.5 on #1c0808）+
  active（highlight 外环/发光）与 winner（gold 内环无外光）样式分离 + CSS 顺序 side<me<active<winner。
- Hub：顺序 timer→status→wall→label；状态胶囊 font15/700 + padding 0 4h；wall 34→30、
  timer13、label11；全样式只用 `--mj-hs-hub`（源内无 `--mj-u` 子串）；指针移入圆盘内侧 2px
  并按 hs-hub 缩放（无负偏移）；cap 1.15 防出圆。
- River：latest 删除内联 drop-shadow，改 cream 细 outline + 保留 anim-discard-land。
- HandBacks：竖排未亮牌 pitch≥8 且 >1 张时 3-3-3-3-1 分组（effStep 重算 + 组首缝 8，总高
  不超原高）；亮牌根 `.mj-backs--revealed` 用 background + inset box-shadow 底板（无 border/padding）。
- Callout：无 hud prop；event 改横向 row、字号/padding 乘 `u*soft(≤1.15)`；chips 保持 base
  只乘 u，chip 文字 11→12、边框 cream .3。
- DecisionTray：`hud` prop + `safeHud` clamp(1,1.4) 非法→1；scaled 按模式 cap
  （lack/lackWait 1.2，其余 1.4）；root padding 4/14 + gap2；confirm 52→56；
  claim/exchange 全部乘 `u*tray`（exchange-row gap 固定 12u）；lack/lackWait 乘 `u*lack`；
  lack head 34u 固定；推荐标移入圆钮内底部；wait 分档。
- PlayActions：`hud` prop + safeHud；按钮 font22/sub12 乘 u*hs；picker 定位改
  `right:calc(100% + 8px*u); top:0`，宽度/padding/gap/item 乘 u*hs，item min-height
  **40u*hs（验证期 48→40，避免基座压手牌/抬升摸牌）**。

## 验证证据（最终代码 `bf7795b4`；rebase 自 `origin/dev` `f022ee3a` 后）

- 原型：`ALL GREEN (400 base + 256 hud = 656 cases)`。
- `pnpm -C apps/client test`：rebase 后 **148 passed | 2 skipped (150)，2120 passed | 2 skipped (2122)**
  （rebase 前 146/2092，差额为远端跑得快 2/4 人布局新增测试）。
- `pnpm -C apps/client run lint`（vue-tsc）：通过。
- `packages/protocol` 28/388、`packages/shared` 51/569、`packages/game-service` 38/306、
  `tools/conformance` 5/58 + lint、protocol/shared dist build：全部通过；
  `pnpm -C apps/client build:h5` → `DONE Build complete.`
- 真浏览器（Chromium 1243 CDP；生产 `layoutMetrics` + `mahjongTableLayoutV21({hudScale})`
  复刻；CDP 注入 animation/transition none + reduced-motion；44 景）：
  视口 844×390、1280×590、800×450、1280×720、1334×750、1024×768、1334×1000、2400×1080；
  fixture normal/worst/claim/lack/exchange/ended/multiHu/picker/free；**44/44 ok**：
  broken=0、console errors=0、scrollOverflow=0、DOM vs layout 最大物理偏差 **0.01px**；
  tray/callout 子叶 overrun=0、pair-overlap=0；Hub 圆盘最小余量 5.05 物理 px；info vs 四槽角标
  0 交叠；picker 与 hand/calloutRight/抬升选中牌重叠均 0；HUD 物理尺寸达到 spec §3
  （844×390 plate 113.56×34.94 / badge 26.2×13.1 / discard 69.88×46.59 等）。
  已目视核对 normal/worst/claim/lack/exchange/multiHu/picker/ended/free 关键截图。
- 临时 preview 文件已删除、本片 Vite 进程已停；`.superpowers/mahjong-ui-fixes/` 仅留 gitignored 取证。

## 已知边界 / 回滚

- conformance 真栈本机无 Docker 未跑（纯函数 58 + lint 绿；本片未改协议/服务端/规则/DB）。
- 真机验收不在本片范围。
- 回滚点：本片开始前 `f1a4da29`（响应式布局片已部署测试服 `dev-024f566`）；整片 revert
  `3f0d9755..HEAD` 即可回到响应式片状态。

## 提交范围

- `f3c162d5` docs：设计 spec + 656 例几何原型。
- `57a77987` docs：实现计划 + 计划对抗审查修订 + spec/原型同步。
- `dd72bc52` feat：几何/HUD 核心 + 布局测试。
- `6fa02488` feat：Board 壳层/身份/四槽角标/顶栏/root vars/听牌门控拆分 + 测试。
- `adbfcd7e` feat：Hub/River/HandBacks/Callout/DecisionTray/PlayActions UI 修复 + 测试。
- `bf7795b4` fix：picker 项高 48→40 + 独立审查补测/注释清理。
- `5f33d6b4` docs：审查/验证记录、偏差台账与本交接；随后 rebase 到 `origin/dev`（`f022ee3a`，
  跑得快 2/4 人布局；无冲突、未改麻将目录），rebase 后全量测试/lint/build/原型复跑绿。
  推 dev 后执行 `bash scripts/deploy/deploy-dev.sh`（部署结果见文末追加）。

## 部署结果

- tag：`dev-96bb586`（指向 `96bb5860` docs 提交；镜像构建 run
  https://github.com/HoweBai/fight-the-landlord/actions/runs/49357452562 成功）。
- `bash scripts/deploy/deploy-dev.sh`：`up -d` 完成、冒烟三条第 2/60 次通过（首次 502 为启动瞬态）、
  `/api/health = 200`（钉 IP 119.28.232.11）、`/admin/app.js` 与 tag 逐字节一致
  （sha256 `bdf2118023f9…`）。
- 回滚点：上一已部署测试服 tag `dev-024f566`（本片开始前状态；本 release 同时带入远端
  `f022ee3a` 跑得快 2/4 人布局提交）。
- 部署后仅追加本交接/计划/台账/记忆中的部署记录，不改镜像代码。
