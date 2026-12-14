# 麻将牌桌响应式布局 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 `mahjongTableLayoutV21` 从固定 1334×750 居中缩放演进为「四区锚定 + 中央居中」响应式几何：牌面/字号视觉尺寸不变，实际设计画布 W×H 的额外空间分配给左右贴边、上下贴顶/底与中央固定环居中缓冲；设计画布超过用户确认的 **1800×1100** 上限后对称居中封顶；宽屏手机（18:9～21:9）横向全拉伸、4:3/3:2 高屏纵向全拉伸；恰 1334:750 比例 16:9 逐值保持 v21。

**Architecture:** 纯几何函数 `mahjong-layout-v21.ts` 是唯一布局真源：`layoutFrame(FW,FH,input)` 在 cap frame 内按响应式锚点排版（沿用 v21 全部尺寸 token、19+N 牌河、checks），顶层 `mahjongTableLayoutV21(W,H,input)` 负责 `u = min(W/1334,H/750)`、设计画布 `Wd×Hd`、cap frame 居中偏移与全嵌套输出变换（`rects.bar` 特例全宽）。`MahjongBoard.vue` 已用 `layoutMetrics` 注入的 `canvas.width/height` 调布局并全部按 layout rect 摆放，**无需改模板/组件语义**；只新增/更新单测、Board 响应式接线测试与真浏览器验证。

**Tech Stack:** TypeScript / Vue 3 `<script setup>` / uni-app（H5 目标）/ Vitest + jsdom / Node CDP Playwright Chromium 1243。

**Spec:** `docs/superpowers/specs/2026-12-15-mahjong-table-responsive-design.md`（唯一真源 D1–D12 / §4 / §5 / §6 / §8）
**几何原型:** `docs/superpowers/specs/2026-12-15-mahjong-table-responsive-geometry.mjs`（25 档 × 16 态 = 400 例 ALL GREEN，仅设计自洽证据，**不是实现保证**；测试不得 import 它）

## Global Constraints

- **纯客户端几何改造**：只改 `apps/client/src/game/mahjong-layout-v21.ts` 及客户端测试；不改 `packages/protocol` / `packages/shared` / `packages/game-service` / `tools/conformance` 生产代码 / `MahjongBoard.vue` 模板与交互语义 / 结算 / admin / DB / 规则；不改 `useLandscapeCanvas.ts` 与 `LandscapeStage.vue`；不新增素材、不新增 JS 计时器、不新增动画类。
- **token 只增上限字段**：`MAHJONG_TABLE_TOKENS_V21` 新增 `maxDesignW: 1800`、`maxDesignH: 1100`（不改既有字段值；不另设第二套 caps 常量）。
- **输入/输出口径（设计审查 B2/B3 已钉死）**：
  - 顶层：`w/h` 消毒（finite>0 否则 1334/750）；`u=min(w/1334,h/750)`，若 `Math.abs(u-1)<=1e-9` 则 `u=1`；`designW=w/u`、`designH=h/u`；`frameW=Math.min(designW,1800)`、`frameH=Math.min(designH,1100)`；`ox=(designW-frameW)/2`、`oy=(designH-frameH)/2`。
  - `TableLayoutV21` 必返 raw 字段 `designW/designH/frameW/frameH`、`offsetX=ox*u`、`offsetY=oy*u`；公共返回**不包含** `s/W/H/key` 调试字段。
  - `rects.bar` 是**唯一不走 `(ox+x)*u`** 的字段：输出 `{left:0,top:0,width:round2(w),height:round2(64*u)}`；frame 校验用 `(0,0,frameW,64)`。
  - 其余全部输出 = `round2((ox+x)*u)` / `round2((oy+y)*u)` / `round2(w*u)` / `round2(h*u)`；嵌套输出（rivers 含 badgeRect、backs、melds、hand、ting 含 band/bandTop/bandBottom、seatPlates、cornerBadges、prompt、discard、playSlots、callouts、bannerAnchors、hub）全部统一变换。
- **归一化唯一真源**：生产实现保留现有 `Number.isFinite` 守卫（`handCount` NaN/undefined→fallback `max(1,13-3m)`、0/负→1、小数 floor；`tingCount` NaN/非数值/负→0；`discards` 负→0；`meldSizes` 截 4 组、尺寸 3/4 归一），不修改行为。
- **16:9 口径**：恰 1334:750 比例画布（1334×750、2668×1500）所有输出与 v21 逐值一致；物理 16:9（`layoutMetrics(1280,720)`=1334×750.375）有 dy=0.1875 设计 px 偏差，按 ≥0.5 物理 px 容差测试，不写严格逐值。
- **公共入口一维弹性不变量**：测试只使用一端为 1334/750 的画布或 `layoutMetrics` 设计画布；不得把 `1800×1100` 当可达设计画布断言（`layout(1800,1100)` 得 1334×815.22）。
- **容差口径**：frame checks 0.01/0.02；输出 inside 0.01；缩放等价比较 0.05（若 u≥3 用 `0.005*(1+u)+0.01+eps`）；物理 16:9 基线 ≥0.5 物理 px；`u` 用 close/toBeCloseTo 不用严格 `===1`；分数宽度/高度比较用 close(0.01) 而非严格 `toBe/toEqual` 字面公式。
- **dist 构建前置**：`packages/protocol` 与 `packages/shared` 的 `main/types` 指向未入库 dist ⇒ 任何 `apps/client test/lint/build` 前先执行
  `pnpm -C packages/protocol build && pnpm -C packages/shared build`（Task 1 与 Task 2 均执行；纯客户端片仍遵守）。
- **安全区**：带 inset 的测试/截图统一用 `layoutMetrics(w,h,insets)` 产出设计画布；不把物理视口直传 layout 当作生产等价。
- **无源码闸新增/修改**：不改 `animations.scss` / `uni.scss` / 组件样式；无裸 hex/裸 1px 风险；组件区不新增计时器。
- **测试纪律**：TDD 红→绿→提交；每个任务先写失败测试并确认红再实现；提交末尾 `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`；测试自建 fixtures，不 import `.mjs` 原型；临时 preview 文件用完删除。
- **全量验证通过后才允许 push dev / 部署测试服**（`bash scripts/deploy/deploy-dev.sh`）。
- **提交纪律**：本计划（含计划审查记录）先单独提交再开工；Task 2 文档/台账修改后必须再做一次带 attribution 的 docs commit，然后才做 `git status --short` 干净检查 → push → deploy（禁止脏工作区推送）。
- **不夹带无关重构**；每任务后更新本计划勾选。

## Review Focus（实现时对照）

1. **16:9 冻结**：`layout(1334,750,state)` 逐值等于 v21 既有锚点（hub 587,273 160；四河 472.16..861.84 / 345..989；手牌 189.07..1144.93；座位牌 12/1198/260/568；prompt 387,454,560,122；discard 1226,658,96,64；playSlots 586/514；callout 1162/16 y 等；角标 36×18）；现有 `mahjong-board.test.ts` 1334×750 用例零改动通过。
2. **横向弹性**：宽画布（`layoutMetrics(844,390).width`/1666.67/1750，H=750）左右扇区逐项贴边、居中组 cx=W/2、token 尺寸不变、环间距不变；不出现固定 x 锚点遗漏（left/right plate/callout/backs/melds/selfPlate/calloutSelf/topPlate/calloutTop/discard/playSlots/topGroup/selfGroup/ting/prompt/hub/rivers）。
3. **纵向弹性**：高画布（1334×889.33、1334×1000.5、1334×1000）顶部贴顶（70/76/132）、底部贴底（handTop=H-120、selfMeld.bottom=H-12、bandTop=H-170、bandBottom=H-125、selfPlate.top=H-182、calloutSelf.top=H-282、discard.top=H-92、playSlot1/2=H-164/H-236）、环 cy=353+(H-750)/2 与固定间距（hub 至上下河 29、侧河 12、上下河间距 332）、左右扇区（含 rightPlate/left+rightBacks/left+rightMelds/calloutLeft+Right）随 dy=(H-750)/2 平移、pitch 恒 22。
4. **cap 与 bar**：3000×750 → frame 1800×750、offsetX=600、leftPlate.left=612、rightPlate.right=2388、ring cx=1500、bar 全宽 3000；1334×1334 → frame 1334×1100、offsetY=117、topBacks.top=187、hand.bottom=1205、hub.cy=645、hub.rect.top=565、bar 全宽/顶；1334×1600 → offsetY=250；边界 1800×750 / 1334×1100 不截断；`layout(1800,1100)` 得 1334×815.22。
5. **输出/检查完整**：输出 checks 覆盖 `rects` 全键 + 8 角标 + 有值 badgeRect + bannerAnchors 四点 + ting.band + bar 输出；frame checks 必须**逐条照搬原型**并含完整响应式锚点检查清单：
   - 贴边：leftPlate.left=12、rightPlate.right=FW-12、selfPlate.left=12、topPlate.right=FW-12、calloutTop.right=FW-20、calloutLeft.left=16、calloutRight.right=FW-20、calloutSelf.left=16、leftMelds.left=214.34（有）、rightMelds.right=FW-214.34、leftBacks.left=180、rightBacks.right=FW-180、discard.right=FW-12、playSlot1/2.right=FW-12；
   - 贴顶/底组：topBacks.top=70、topPlate.top=76、calloutTop.top=132、topMeld.top=70（有）、hand.bottom=FH-12、selfPlate.bottom=handTop-14、calloutSelf.bottom=selfPlateTop-12、discard.bottom=handBottom-16、ting.bandTop=handTop-50、selfMeld.bottom=hand.bottom；
   - 居中：hub cx=cx、topRiver/ownRiver 中心=cx、prompt 中心=cx、selfGroup 中心=cx、topGroup 中心=cx、hubCy=(topRiverBottom+ownRiverTop)/2；
   - 环：hub 距左/右河 12、左河宽=230、上河底距 hub 顶 29、下河顶距 hub 底 29、上下河间距 332、上下河同列对齐、左右河关于 cx 对称；
   - 随 dy：leftPlate/rightPlate.top=260+dy、sideBackTop/rightBacks.top=128+dy、left/rightMelds.top=128+dy（有）、calloutLeft.top=160+dy、calloutRight.top=316+dy、sideBackPitch=22；
   - 其他：playSlots.left=discard.left、playSlot1.top=discard.top-72、playSlot2.top=discard.top-144、ting.band=(cx-160,bandTop,320,45)、bannerAnchors=callout 中心、frame bar=(0,0,FW,64)；
   - 输出阶段：rects 全键 inside、8 cornerBadges inside、有值 rivers.*.badgeRect inside、bannerAnchors 四点 inside、ting.band inside、bar 输出=(0,0,W,64u)。
   注：400 例矩阵是**回归护栏**（旧实现也能通过 checks 空）；TDD 红证据来自宽/高/物理 16:9/cap/raw 字段/Board 独立锚点等新断言，不能把矩阵当红证据。
6. **Board 生产口径与独立锚点**：原 2400×1080 用例改为 `layoutMetrics(2400,1080)` 设计画布生产口径（u≈1、根 style 精确匹配 `/--mj-u:\s*1(?:;|$)/`、hub scale(1)）；新增宽/高/安全区用例统一 `const m=layoutMetrics(vw,vh[,insets])` 同一对象 provide 与期望（避免 0.003 字符串假红），**且必须含不依赖 layout 返回值的独立锚点断言**（解析 style 或按公式 r2 期望：宽屏 leftPlate.left=12、rightPlate.right≈m.width-12、手牌/牌背居中；高屏 hand.top=m.height-120、selfPlate.top=m.height-182、discard.top=m.height-92、calloutSelf.top=m.height-282、ownRiver.top=(m.height-44)/2+109；安全区 rightPlate.right≈m.width-12、designW≈m.width）。默认 view 只有 `[data-badge="right-lack"]`（无 right-status），不要断言不存在的节点；默认 play 无决策带 `.mj-tray`；需要右状态或决策带时另造夹具。
7. **防御与字段**：非法 W/H 回退；NaN `handCount`/`tingCount` 在宽/高画布上仍 fallback/0；u 浮点护栏 `|u-1|≤1e-9→1`；`maxDesignW/H` tokens；`designW/H/frameW/H/offsetX/Y` raw 必返；`Object.keys(layout)` 不含 `key/s/W/H`；1×1、Infinity、分数 u 的 bar 高（844×390→33.28、1280×720→61.41）、2668×1500 raw 字段、4000×1500 cap（designW=2000/designH=750/frameW=1800/offsetX=200/leftPlate.left=224/rightPlate.right=3776/hub.cx=2000/bar 4000×128）均覆盖。
8. **实现注意（`noUnusedLocals`/类型）**：不引入不存在的 `normalizeInput`（归一化保留在顶层内联或以一个实际函数抽取，沿用现有 `Number.isFinite` 守卫）；新增内部 `near(a,b,eps=0.02)`；删除/重算旧 `topRiverBottom`/`ownRiverBottom` 等局部避免未使用；`BaseLayout`/`BaseRiver` 保持现有项目形状（不要把原型特有的 `cells/width/height/key/s/W/H` 塞入公共类型）；layout 测试与 board 测试均从 `../src/composables/useLandscapeCanvas` 导入 `layoutMetrics`（Board 现有 import 改为 `{ CANVAS_METRICS_KEY, layoutMetrics }`）。

---

### Task 1: 响应式几何实现 + 几何/Board 单测（TDD）

**Files:**
- Modify: `apps/client/src/game/mahjong-layout-v21.ts`
- Modify: `apps/client/test/mahjong-layout-v21.test.ts`
- Modify: `apps/client/test/mahjong-board.test.ts`
- 不改：`apps/client/src/components/table/mahjong/MahjongBoard.vue`（若注释需同步只改注释，零行为改动）

**Interfaces:**
- `MAHJONG_TABLE_TOKENS_V21` 增 `maxDesignW: 1800, maxDesignH: 1100`（`as const`，既有字段值逐个不变）。
- `TableLayoutV21` 增：
  ```ts
  designW: number;
  designH: number;
  frameW: number;
  frameH: number;
  ```
- 内部 `layoutBase(input)` 改名为 `layoutFrame(FW, FH, input)`（或保留内部命名但必须接收 FW/FH），按 spec §4.2 公式计算全部锚点；`BaseLayout` 接口同步（不对外导出也可）。
- 顶层 `mahjongTableLayoutV21(W, H, input?)` 签名不变，按 Global Constraints 实现输入派生、cap、偏移、变换、checks。
- 锚点公式（frame 坐标，`cx=FW/2`、`dy=(FH-750)/2`、`hubCy=353+dy`、`handTop=FH-120`、`handBottom=FH-12`、`bandTop=FH-170`）：
  - 环：hub `cx±80 × hubCy±80`；上河 `x=cx-194.84, y=hubCy-223`；自家河 `x=cx-194.84, y=hubCy+109`；左右河 `x=cx-322 / cx+92, y=hubCy-96.92`；prompt `x=cx-280, y=hubCy+101 (ownRiverBottom-122)`；
  - 顶部：`topBacks/topMeld` 组中心 cx、top=70；`topPlate=(FW-136,76)`；`calloutTop=(FW-172,132)`；
  - 底部：`selfMeld` 底=handBottom、组中心 cx；`ting.band=(cx-160,bandTop,320,45)`；`selfPlate=(12,FH-182)`；`calloutSelf=(16,FH-282)`；`discard=(FW-108,FH-92)`；`playSlot1.y=FH-164`、`playSlot2.y=FH-236`；
  - 左右扇区：left x 不变（12/16/180/214.34），right 用 `FW - 常量`（rightPlate.left=FW-136、callout left=FW-172、rightBacks.left=FW-210.34、rightMelds.left=FW-254.74、topPlate/calloutTop 同上、discard/playSlots.left=FW-108）；顶部贴顶 70/76/132；侧 y=`128+dy`/`260+dy`/`160+dy`/`316+dy`；`sideBackPitch` clamp 公式保留；
  - 角标相对座位牌公式不变；牌河 19+N 算法不变。
- **实现骨架：**
  ```ts
  function layoutFrame(FW: number, FH: number, input: NormalizedInput): BaseLayout {
    const cx = FW / 2;
    const dy = (FH - BASE_H) / 2;
    const handTop = FH - T.outer - T.handH;
    const handBottom = handTop + T.handH;
    const bandTop = handTop - T.tingPadBelow - T.tingH;
    const bandBottom = bandTop + T.tingH;
    const hubCy = 353 + dy;
    const hubCx = cx;
    // ... 上述锚点 + 原 v21 牌河/副露/张数算法 + checks（v21 原 checks + 完整新锚点 checks）
  }
  export function mahjongTableLayoutV21(W: number, H: number, input?: TableInputV21): TableLayoutV21 {
    const w = Number.isFinite(W) && W > 0 ? W : BASE_W;
    const h = Number.isFinite(H) && H > 0 ? H : BASE_H;
    let u = Math.min(w / BASE_W, h / BASE_H);
    if (Math.abs(u - 1) <= 1e-9) u = 1;
    const designW = w / u;
    const designH = h / u;
    const frameW = Math.min(designW, T.maxDesignW);
    const frameH = Math.min(designH, T.maxDesignH);
    const ox = (designW - frameW) / 2;
    const oy = (designH - frameH) / 2;
    // 保留现有内联归一化（NormalizedInput 构造；不要新增不存在的 normalizeInput 名字也可，若抽取则定义该函数）
    const base = layoutFrame(frameW, frameH, normalized);
    // tr(r) = { left: round2((ox+r.left)*u), top: round2((oy+r.top)*u), width: round2(r.width*u), height: round2(r.height*u) }
    // rects = map(base.rects, tr); rects.bar = { left:0, top:0, width: round2(w), height: round2(T.bar*u) };
    // 全嵌套输出同 tr/len/px/py 变换；hub rect/cx/cy/r 同步；
    // checks = [...base.checks, ...输出 rects 越界, ...cornerBadges 8 个, ...badgesRect, ...bannerAnchors 四点, ting.band, bar 输出断言]
    return { u, offsetX: ox*u, offsetY: oy*u, designW, designH, frameW, frameH, rects, hub, rivers, seatPlates, cornerBadges, backs, melds, hand, ting, prompt, discard, playSlots, callouts, bannerAnchors, checks };
  }
  ```
  实现注意：新增内部 `near(a,b,eps=0.02)`；保持现有 `NormalizedInput`/`BaseLayout`/`BaseRiver` 形状（不引入原型额外字段）；消除未使用局部（`topRiverBottom`/`ownRiverBottom` 等按需重算或保留使用）；layout 测试新增 `import { layoutMetrics } from '../src/composables/useLandscapeCanvas'`；Board 测试第 25 行改为 `import { CANVAS_METRICS_KEY, layoutMetrics } from '../src/composables/useLandscapeCanvas'`。
- **测试矩阵/断言（`mahjong-layout-v21.test.ts`；自建 fixtures 不 import .mjs）**：
  - `STATES` 保留原 15 态 + 新增 `fourteenBacks`（top/left/right handCount 14，self 13）；`CANVASES` 25 档（与原型一致：1334×750、2668×1500、1280×720、1334×750.375、2400×1350、1500×750、1623.076923×750、1666.666667×750、1750×750、1778×750、844×390、2400×1080、1280×590、1334×833、1334×889.33、1334×1000、1334×1000.5、1024×768、1500×1000、1800×750、1334×1100、1334×1334、3000×750、1334×1600、4000×1500）；矩阵 `describe` 名改 25 档 × 16 态，`expect(total).toBe(400)`，`checks===[]`（此矩阵是**回归护栏**，旧实现也能空 checks；TDD 红证据靠下述新断言）。
  - 源码检查守卫：读取 `src/game/mahjong-layout-v21.ts`（stripComments 或直接）断言新增关键 check 文案存在（如 `leftPlate 未贴左`、`rightPlate 未随中线弹性`、`leftMelds 未随中线弹性`、`playSlots 未随 discard 上移`、`bannerAnchors.`、`ting.band 位置/尺寸异常`、`bar 输出非全宽/64u`），防止只保留旧 checks。
  - 原 base 1334×750 锚点、张数契约、19+N、听牌带测试逐字保留（16:9 冻结基线）。
  - 新增**物理 16:9 专测**：`m = layoutMetrics(1280,720)`（width≈1334,height≈750.375,scale≈0.95952）；`dl = layout(m.width,m.height,normal)` 断言 `u≈1`、`designW=1334`、`designH≈750.375`、`checks=[]`、`hub.cy≈353.1875`、`hand.top≈630.375`、`topBacks.top=70`；`phys = layout(1280,720,normal)` 与 `dl`×`m.scale` 逐关键锚点等价（容差 0.05 物理 px），并断言相对旧 v21 居中模型的偏差 ≤0.5 物理 px（例如顶部 `topBacks.top` 与 `0.18+70*scale` 差 ≤0.5）。
  - 新宽屏测试（使用 `layoutMetrics(844,390)` 求 W、另测 1750/1666.6667）：逐项贴边/居中/token 尺寸/环间距断言；分数宽度用 `close(..., 0.01)`；group 居中用 `mid`/`gangHeavy` 态：`min(selfMeld.left, hand.left)` 与 `max(selfMeld.right, hand.right)` 中点=W/2，`topBacks.left` 与 `topMeld.right` 中点=W/2（无 meld 时 normal 手牌/牌背自身居中）。
  - 新高屏测试（1334×1000.5、1334×889.33）：顶部/底部/侧区（含 rightPlate、left/rightBacks、left/rightMelds、calloutLeft/Right、pitch=22）/环间距/prompt（公式见 Review Focus 3）；全部用 close。
  - 新 cap 测试：3000×750、1334×1334、1334×1600、4000×1500、1800×750、1334×1100；断言 `designW/designH/frameW/frameH/offsetX/offsetY` raw 与关键坐标；`rects.bar` 单独断言全宽 `0,0,W,64u`；1334×1334 断言 `topBacks.top=187, hand.bottom=1205, hub.cy=645, hub.rect.top=565`；4000×1500 断言 `u=2, designW=2000, designH=750, frameW=1800, frameH=750, offsetX=200, offsetY=0, leftPlate.left=224, rightPlate.right=3776, hub.cx=2000, rects.bar={0,0,4000,128}`。
  - 2D 陷阱：`layout(1800,1100,normal)` 断言 `u≈1.3493`、`designW≈1334`、`designH≈815.22`（不是 1800×1100）、checks 空。
  - 重写缩放测试：
    - 2400×1080：`u=1.44, offsetX=0, offsetY=0, designW≈1666.6667, designH=750, frameW≈1666.6667, frameH=750`；以 `baseDesign = mahjongTableLayoutV21(2400/1.44, 750, state)` 为基准，对 `STATES.mid / raw21 / overlayWorst` 逐字段比较变换后嵌套输出（排除 `rects.bar`，容差 0.05），覆盖 badgeRect（raw21）、melds（mid）、drawn hand（overlayWorst）；另断言 `rects.bar={left:0,top:0,width:2400,height:92.16}`、`leftPlate.left=17.28`、`rightPlate.right=2382.72`、`hub.cx=1200`、`discard.right=2382.72`。
    - 2668×1500：原测试保留（u=2、offset 0、手牌 378.14、tileW=2*71.679...、backs pitch44、rivers.top.left=944.32、prompt.left=774、discard.top=1316、melds.left.tileW=72.8），并补断言 raw 字段 `designW=1334, designH=750, frameW=1334, frameH=750, offsetX=0, offsetY=0`。
  - 安全区：`m = layoutMetrics(844,390,{left:47})` 的 `width/height` 传入 layout，断言 `u≈1`、`designW≈m.width`、checks 空、右扇区贴 `round2(m.width - const)`（close 0.01）；不重复吃 inset。
  - 防御/边界：非法 W/H（NaN/0/-/Infinity）回退 base；负弃牌/副露截断/输入不可变；宽/高画布上 `handCount: NaN/undefined/0/-3/3.9` 归一与 `tingCount: NaN/'abc'/负/0` 归一；`layout(1,1,normal)` checks 空且全字段 finite；`layout(1334.0000000000002,750.0000000000001,normal)` 的 `u===1`（浮点护栏）、checks 空；`layout(844,390).rects.bar.height=33.28`、`layout(1280,720).rects.bar.height=61.41`；`Object.keys(layout)` 不含 `key/s/W/H`；tokens `maxDesignW=1800/maxDesignH=1100` 与既有 token 值断言。
- **Board 测试（`mahjong-board.test.ts`；独立锚点断言用解析 style 或 r2 公式期望，不能只与 layout 返回值比对）**：
  - 引入 `layoutMetrics`；原 `canvas 2400×1080：u=1.44…` 用例重写：`const m = layoutMetrics(2400,1080)`，`computed(() => ({ width:m.width, height:m.height, scale:m.scale }))` provide；`layout = mahjongTableLayoutV21(m.width, m.height, loadsFor(v,0))`；断言 `layout.u` `toBeCloseTo(1, 9)`、`designW` close `m.width`、座位牌/手牌/河/角标 style 与 layout 一致、`hubStyle` 含 `transform: scale(1)`、根 style 精确匹配 `/--mj-u:\s*1(?:;|$)/`（不接受 `--mj-u: 1.44`）。
  - 新增宽画布用例：`m = layoutMetrics(844,390)` 同一对象 provide；断言独立锚点：`[data-plate="left"]` style left=`12px`、`[data-plate="right"]` style left=`round2(m.width-136)px` / width=`124px`（右缘=m.width-12 close 0.01），`.mj__hand` 中心≈m.width/2（解析 style left+width），`.mj-river-slot--my` style 与 layout ownRiver rect 一致，`[data-badge="right-lack"]` 存在且 left/width 符合 seat 右侧角标公式（默认 view 无 right-status，勿断言）；`.mj-play__discard` left=`round2(m.width-108)px`；同时断言与 layout 返回值一致。
  - 新增高画布用例：`m = layoutMetrics(1024,768)`（m.width≈1334,m.height≈1000.5）同一对象；断言独立锚点：`.mj__hand` top=`round2(m.height-120)px`、`[data-plate="self"]` top=`round2(m.height-182)px`、`[data-badge="self-lack"]` top=plate.top-6、`.mj-play__discard` top=`round2(m.height-92)px`、`.mj-river-slot--my` top=`round2((m.height-44)/2+109)px`、`.mj-callout--self` top=`round2(m.height-282)px`；hub 组件 style top=`layout.hub.cy-80`；并与 layout 返回值一致。
  - 新增安全区用例：`m = layoutMetrics(844,390,{left:47})`（m.width≈1532.69）同一对象 provide；独立断言 `[data-plate="right"]` 右缘≈m.width-12、left plate left 12、及与 layout 一致（证明 Board 使用设计画布、不二次吃 inset）。
  - 其余既有测试保持不动并通过。

**Steps:**
- [x] **Step 0: dist 前置**：`pnpm -C packages/protocol build && pnpm -C packages/shared build`。
- [x] **Step 1: 写失败测试**：按上述更新 `mahjong-layout-v21.test.ts` 与 `mahjong-board.test.ts`。
- [x] **Step 2: 跑红**：`pnpm -C apps/client test -- mahjong-layout-v21 mahjong-board`（红：14 failed / 62 passed，来自缺字段/cap/锚点/Board 独立断言；矩阵仅回归护栏）。
- [x] **Step 3: 最小实现** `mahjong-layout-v21.ts`（按 Interfaces/骨架；保留既有归一与全部 v21 输出字段；`MahjongBoard.vue` 零行为改动）。
- [x] **Step 4: 跑绿**：`pnpm -C apps/client test -- mahjong-layout-v21 mahjong-board mahjong-claims mahjong-river mahjong-seat-chip mahjong-hub mahjong-hand-backs mahjong-decision-tray mahjong-play-actions mahjong-seat-callout`（10 files / 157 tests）与 `pnpm -C apps/client run lint`（vue-tsc 通过）。
- [x] **Step 5: Commit**：`feat(mahjong): 响应式牌桌布局（四区锚定 + 中央居中 + 1800×1100 上限）`（带 attribution）。

---

### Task 2: 全量验证 + 真浏览器多分辨率截图 + 文档/交接/推送部署

**Files:**
- Create (temporary untracked, 用完删除，**不放入 `src/` 且只用 `vue` 的 `createApp`；禁止 `git add -A`**): `apps/client/responsive-preview.html`、`apps/client/responsive-preview.ts`
- Create (gitignored 过程产物): `.superpowers/mahjong-responsive/live-shoot.mjs`、`.superpowers/mahjong-responsive/live-shots/*.png`
- Modify: `docs/superpowers/specs/2026-12-15-mahjong-table-responsive-design.md`（如验证发现问题；审查记录已回填）
- Modify: `docs/superpowers/plans/2026-12-15-mahjong-table-responsive.md`（勾选/审查/验证记录）
- Create: `docs/superpowers/plans/2026-12-15-mahjong-table-responsive-handoff.md`（交接/实现结果）
- Modify: `docs/superpowers/plans/deviation-ledger.md`（新增本片条目，如必要）

**Interfaces / 验证步骤：**
1. **dist 前置（沿用 v21 纪律）**：
   `pnpm -C packages/protocol build && pnpm -C packages/shared build`
2. **全量命令（Windows Git Bash）**：
   - `pnpm -C apps/client test`（预期全绿；记录文件/用例数；基线 146 files / 2053 tests + 本片新增）
   - `pnpm -C apps/client run lint`（vue-tsc 无错）
   - `pnpm -C packages/protocol test`（388）
   - `pnpm -C packages/shared test`（569）
   - `pnpm -C packages/game-service test`（306）
   - `pnpm -C tools/conformance test && pnpm -C tools/conformance lint`（58 + lint）
   - `pnpm -C apps/client build:h5`（DONE）
   - 原型自检：`node docs/superpowers/specs/2026-12-15-mahjong-table-responsive-geometry.mjs` → `ALL GREEN (400 cases)`
3. **临时真浏览器 preview**（不进 `src/`，避免 `source-boundary.test.ts` 扫描与 gitignore 误判；临时文件 untracked 且在复跑测试前删除）：
   - `apps/client/responsive-preview.html` + `apps/client/responsive-preview.ts`：
     - 仅用 `import { createApp, computed, h } from 'vue'`（不得 import `@vue/test-utils`），挂载真实 `MahjongBoard`；fixture 复制 `mahjong-board.test.ts` 默认 `view()`/`props()`（无弃牌或未 claimed 弃牌，使 Board `loads` 与 `loadsFor` 等价），可选 query `mode=normal|claim|lack`：`claim` 夹具用 `state:'claim', windowId:'claim:1', claimsForMe:[{claim:'peng', tile:{s:0,r:5}},{claim:'pass'}], activeSeats:[0]`；`lack` 夹具用 `state:'lack', lackSuits:[null,1,2,null], activeSeats:[0,1,2,3]`，满足组件渲染条件。默认截图只用 normal。
     - 生产口径：`const metrics = layoutMetrics(innerWidth, innerHeight)`（computed 或固定窗口尺寸 `innerWidth/innerHeight`）；`app.provide(CANVAS_METRICS_KEY, computed(() => metrics))`；根组件渲染 `.stage`（复刻 LandscapeStage：`position:fixed; inset:0; display:flex; align-items:center; justify-content:center; overflow:hidden; background:#0b1f17`）+ `.canvas`（`position:relative; flex:0 0 auto; width:${metrics.width}px; height:${metrics.height}px; transform:scale(${metrics.scale}); transform-origin:center center`）包住 `<MahjongBoard v-bind="boardProps" />`；`window.__uniConfig = { router: { base: '/', assets: 'assets' } }`（如素材加载需要）；挂载后 `window.__ready = true`；暴露 `window.__mjMetrics=metrics`、`window.__mjLayout=mahjongTableLayoutV21(metrics.width,metrics.height,loadsFor(view))`（normal 口径与 Board 相同；claim/lack 只查溢出/控制台/基础锚点，必要时按实际 view 构造相同 loads）、`window.__canvasEl`。
     - 启动/清理：后台启动 `pnpm -C apps/client exec vite --port 5179 --host 127.0.0.1`（或 `run_in_background`），等待 `http://127.0.0.1:5179/responsive-preview.html` 可访问；截图脚本跑完后必须终止该 vite 进程（通过 taskkill/kill 对应 pid，确认 5179 端口释放），随后删除两个临时 preview 文件。
   - `.superpowers/mahjong-responsive/live-shoot.mjs`：复用 `.superpowers/mahjong-v21/live-shoot.mjs` CDP 骨架（Chromium 1243 路径 `LOCALAPPDATA/ms-playwright/chromium-1243/chrome-win64/chrome.exe`、headless、console/exception 收集）；BASE 改为 `http://127.0.0.1:5179/responsive-preview.html`；截图至少：
     `normal-1334x750`、`normal-1623x750`、`normal-1280x590`（2.17:1）、`normal-2400x1080`、`normal-1024x768`（4:3）、`normal-1334x1000`、`normal-844x390`（19.5:9 物理）；另加 `claim-1280x590`、`lack-1024x768` 验证宽/高屏决策带无溢出。
   - 每次记录并断言：`errorsCount=0`、`broken=0`、`bgBroken=0`、无页面滚动溢出（`documentElement.scrollWidth<=innerWidth+1` 等）、`trayOverflow<=0`、`calloutOverflow=[]`；DOM rect 取证：用 `getBoundingClientRect` 相对 `.canvas.getBoundingClientRect()` 的差除以 `metrics.scale` 换算回设计坐标，与 `window.__mjLayout` 对比（容差 ≥1.5 设计 px / 2 物理 px）覆盖 self/left/right/top 座位牌、手牌、四河、角标、discard、calloutSelf、hub 中心；另断言物理尺寸不变：tile 宽高 / 座位牌 124×48 / hub 160×160 乘 scale（±1px）；对 1334×750 额外与 v21 基线锚点对齐（容差 0.01 设计 px）。
   - 用 Read 查看关键截图（至少 1334×750、1280×590、2400×1080、1024×768）确认无破图/无遮挡/视觉与 v21 16:9 基线一致、宽屏左右贴边、高屏上下贴边、中央环居中；发现视觉/逻辑问题先修代码并补测试，删除临时 preview、复跑受影响测试 + 全量验证 + 重拍受影响截图后再继续。
   - 完成后删除 `responsive-preview.html`/`responsive-preview.ts`（及临时 vite 进程），`git status` 确认无临时文件。
4. **独立代码审查**（Task 1 完成后、推送前，可先于/后于全量验证执行）：独立 reviewer 审 `501c9174..HEAD` 的代码 diff 对照 spec/plan，分级 Critical/Important/Minor；Critical/Important 必修并补测试，修复后复跑受影响测试与全量验证（含重拍必要截图）。审查记录写入本计划。
5. **文档/台账 + 提交**：
   - 本计划勾选 + 计划审查记录 + 代码审查记录 + 验证结果；
   - spec 若需补充（如实测截图证据/发现）；
   - 新建交接文档 `docs/superpowers/plans/2026-12-15-mahjong-table-responsive-handoff.md`；
   - `deviation-ledger.md` 追加本片条目（16:9 物理口径 0.1875 偏差、bar 特例、上限 1800×1100、已知边界等）；
   - 本机记忆索引更新（非仓库）；
   - **docs commit（带 attribution）**：提交 plan/spec/handoff/ledger 更新，确保下一步 clean check 为真。
6. **最终检查/推送/部署**：
   - 工作区干净（`git status --short` 为空）、无未提交改动；
   - 全量验证通过后：`git push origin dev`；
   - `bash scripts/deploy/deploy-dev.sh` 部署测试服（脚本会打 tag → GitHub Actions 构建 → deploy → IP 复核）；记录 tag/commit 与部署结果；若失败按脚本输出处置并报告。
7. **交付报告**：变更内容、验证证据（测试数量/结果/类型检查/构建/截图/DOM rect）、提交范围 SHA、推送/部署结果、已知边界。

**Task 2 执行状态（2026-12-15）**：
- [x] dist 构建前置 + 全量测试/client lint/protocol/shared/game-service/conformance/build:h5 + 原型 400 例；
- [x] 临时真浏览器 preview（9 张多分辨率截图 + DOM rect/破图/错误/溢出取证）与临时文件/进程清理；
- [x] 独立代码审查（Critical 0 / Important 0 / Minor 6 全修）并复跑全量验证；
- [x] 文档/台账/交接更新（本 commit）；
- [x] 工作区干净检查 → push dev（`414d8148..024f5665`）→ `bash scripts/deploy/deploy-dev.sh`
  → 成功：tag `dev-024f566` 部署测试服；`/api/health`(钉 IP)=200、`/admin/app.js` 与 tag
  逐字节一致、站点根 200；回滚点 `dev-414d814`。

---

## 计划审查记录

（2026-12-15，独立 reviewer 单轮；计划提交前完成修订）结论：**阻断 1 / 高 8 / 低 6**；处置：

### 阻断（已修）
- **B1 计划未提交/文档提交缺失** → 开工前先提交本计划（含审查记录）；Task 2 增加 docs commit
  步骤，再 clean check → push → deploy。

### 高（已修）
- **H1 Board 宽/高/安全区用例与旧实现同源会绿** → 增加不依赖 layout 返回值的独立锚点断言
  （解析 style / 公式 r2：leftPlate.left=12、rightPlate.right≈m.width-12、hand.top=m.height-120、
  selfPlate.top=m.height-182、discard.top=m.height-92、calloutSelf.top=m.height-282、
  ownRiver.top=(m.height-44)/2+109、安全区 rightPlate.right≈m.width-12 等）；明确红证据来源。
- **H2 缺物理 16:9 专门断言** → 新增 `layoutMetrics(1280,720)` 设计画布 1334×750.375 专测
  （u≈1、dy=.1875、hub.cy≈353.1875、hand.top≈630.375、checks=[]、与物理口径 ×scale 偏差 ≤0.05
  且相对旧 v21 居中 ≤0.5 物理 px）。
- **H3 矩阵/checks 假绿** → 明确 400 例矩阵仅回归护栏；完整列出原型全部锚点 checks 清单；
  Task 1 新增源码守卫断言关键 check 文案存在；红证据来自宽/高/物理/cap/raw/Board 独立断言。
- **H4 Board 默认夹具选择器不匹配** → 默认 view 仅 `[data-badge="right-lack"]`（无 right-status）、
  默认 play 无 `.mj-tray`；按此修正；右状态/决策带另造夹具。
- **H5 preview 进 src/@vue/test-utils 打破源码闸/未 gitignore** → 临时 preview 放
  `apps/client/` 根（不进 src），仅用 `vue` 的 `createApp`；不 git add，用完删除。
- **H6 preview 步骤缺命令/细节** → 补 Vite 启动/端口/BASE/终止/删除命令、LandscapeStage
  同款 `.stage/.canvas` CSS、claim/lack 夹具、`window.__mjLayout` 口径说明、DOM rect 折算
  与物理尺寸断言。
- **H7 骨架未定义标识符/类型坑** → 去掉不存在的 `normalizeInput` 调用（保留现有归一或定义
  实际函数）、新增 `near`、清理未使用变量、保持现有 BaseLayout/BaseRiver 形状不塞原型额外字段、
  明确两测试文件 `layoutMetrics` import 变更。
- **H8 dist 前置缺失** → 提升到 Global Constraints 与 Task 1 Step 0，Task 2 重复执行。

### 低（已采纳）
- `--mj-u` 用精确正则 `/--mj-u:\s*1(?:;|$)/`；scale(1) 与 layout.u close。
- 缩放等价容差 u≥3 用 `0.005*(1+u)+0.01+eps`；当前 0.05 覆盖 2400×1080。
- 补 `Object.keys` 不含 key/s/W/H、1×1、Infinity、分数 u 的 bar 高、2668×1500 raw 字段、
  4000×1500 cap 专测。
- 分数宽度断言统一 close(0.01)；hub style 以 `hub.cy-80` 为准给出公式。
- 宽/高 group 居中用 mid/gangHeavy 含副露态按 min/max 中点断言。
- 视觉修复后必须删除临时 preview + 复跑受影响测试与全量验证 + 重拍截图 + 更新记录，再推送部署。

## 代码审查记录

（2026-12-15，独立 reviewer 审 `ada28cec..2429bf6b`，对照 spec/plan）结论：**Critical 0 / Important 0 / Minor 6**；全部已修（提交 `37c4f5ed`）：

1. 注释清理：`听牌带（固定 y 580..625）` 与未定义 `δ` 改为 `FH-*` 口径（`bandTop=FH-170` 等）。
2. `normalizeSeat` 的 `discards` 补 `Number.isFinite` 守卫（`Infinity/NaN/-Infinity→0`）；原型同步；
   宽/高画布补 NaN/±Infinity 回归。
3. frame checks 补绝对锚点：`hubCy=353+dy`、左右河 top=`hubCy-sideRiverH/2`、`leftBacks.top`
   随 dy；源码守卫清单同步。
4. 高屏锚点循环补 `1334×1000`；`1334×1334` cap 补 `designW/designH=1334/1334` raw 断言。
5. Board 测试补宽屏上家牌背居中、宽画布 claim `.mj-tray`/高画布 lack `.mj-tray` 与
   `layout.prompt` 一致、高屏胡/杠 `[data-slot]` 独立锚点。
6. 分数 u 的 `rects.bar.height` 改为精确断言（33.28 / 61.41），杜绝截断假绿。

## 验证记录

（2026-12-15，最终代码 = `37c4f5ed`，修完审查项后复跑）

- **设计原型**：`node docs/superpowers/specs/2026-12-15-mahjong-table-responsive-geometry.mjs`
  → `ALL GREEN (400 cases)`（25 档 × 16 态）。
- **全量测试/类型检查（修复后最终代码）**：
  - `pnpm -C apps/client test` → 146 files passed | 2 skipped (148)，**2066 passed | 2 skipped (2068)**
    （基线 2053 + 本片新增 13）；
  - `pnpm -C apps/client run lint`（vue-tsc）通过；
  - `pnpm -C packages/protocol test` 28 files / 388 passed；
  - `pnpm -C packages/shared test` 51 files / 569 passed；
  - `pnpm -C packages/game-service test` 38 files / 306 passed；
  - `pnpm -C tools/conformance test` 5 files / 58 passed；`pnpm -C tools/conformance lint` 通过；
  - `pnpm -C packages/protocol build && pnpm -C packages/shared build` 通过；
  - `pnpm -C apps/client build:h5` → `DONE Build complete.`
- **定向测试**：`mahjong-layout-v21 mahjong-board` 2 files / 79 tests；受影响 10 文件 157 tests +
  审查新增 3 tests 全绿。
- **真浏览器（Chromium 1243 CDP；生产 `layoutMetrics` + Stage `transform: scale(k)` 复刻；
  临时 preview 放 `apps/client/` 根、仅用 `vue createApp`，用后已删除；截图证据
  `.superpowers/mahjong-responsive/live-shots/` gitignored）**：
  - 9 张截图全部 ok：`normal-1334x750`、`normal-1623x750`、`normal-1280x590`（2.17:1）、
    `normal-2400x1080`（20:9）、`normal-1024x768`（4:3）、`normal-1334x1000`、`normal-844x390`
    （19.5:9 物理）、`claim-1280x590`、`lack-1024x768`；
  - 每张：broken=0、bgBroken=0、控制台错误 0、scrollOverflow=0、trayOverflow=0、
    calloutOverflow=[]、domDiffs=[]（DOM rect 折算设计坐标与 layout 逐项 ≤1.5px）、
    tileSizeOk/hubSizeOk/plateSizeOk 全 true；
  - 关键实测：1334×750 基线锚点与 v21 逐值一致（leftPlate 12,260 / rightPlate 1198 / selfPlate
    12,568 / hand 189.07,630 955.86×108 / hub 587,273 160 / discard 1226,658 96×64）；
    `layoutMetrics(1280,720)`=1334×750.375（scale 0.95952）；`layoutMetrics(2400,1080)`=
    1666.67×750（scale 1.44，左侧牌背 physical 178.56×69.12、手牌 tile 103.21×155.52）；
    `layoutMetrics(1024,768)`=1334×1000.5（hub cy 478.25、hand top 880.5、selfPlate top 818.5）；
    `layoutMetrics(844,390)`=1623.08×750（scale 0.52）；
  - Read 目视核对 1334×750 / 1280×590 / 1024×768 / 2400×1080 与 claim/lack：无破图、无遮挡、
    宽屏左右贴边、高屏上下贴底、中央环居中、决策带无溢出；
  - 备注：截图拍摄于 `2429bf6b`；后续 `37c4f5ed` 仅改注释/非有限 discards 守卫/额外 checks/
    测试与原型文档，不改变任何合法输入的渲染几何；修复后已重跑全量测试、类型检查与 H5 真构建。
- **说明**：conformance 真栈（slice-36 等）本机无 Docker 未跑（纯函数单测 58 + lint 绿）；
  真机/真机 APK 验收不在本片范围。
