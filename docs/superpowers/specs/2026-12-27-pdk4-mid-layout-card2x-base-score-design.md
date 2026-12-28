# 跑得快 4 人出牌三列单行(mid)+2x 牌面素材+座位底分去重设计 spec

> 日期：2026-12-27。分支：`dev`。状态：已实现并通过代码审查/全量测试（真浏览器 pdk4 未执行）。
> 依据：用户 2026-12-27 截图反馈与确认：4 人出牌适当调大调清晰（按建议方案）；免费场每个玩家重复显示底分的问题按「全牌桌去掉」处理。

## 1. 背景与问题

### 1.1 4 人出牌偏小/发糊
- 现状：4 人四家已统一 `play4` 66×86（重叠 41），但截图下仍偏小；两排出牌布局（上排对家 + 下排左右）单列仅 343 设计宽，12 张单行限制了卡宽。
- **发糊根因（已核对代码）**：手牌与出牌共用同一份 80×104 牌面图、同一 `Card.vue` 渲染路径；截图中手牌显示约 64×83（80→64，0.8×）接近 1:1 所以清晰；4 人出牌仅约 27×35（80→27，0.34×）细线被下采样平均，且叠放只露 25px 点数区，于是发糊。这是**显示尺寸 + 固定 80×104 源图**的组合问题，不是另一套素材。
- 现牌面源图 54 张 = 80×104、牌背 66×88；历史 R699 已记录「牌面重制到 ≥160×208 另立一片」。仓库内没有更高清原始素材。
- `play4` 档是本轮昨天新增的临时档（66×86）；用户要求四家一致且更大更清晰，建议改用与 2/3 人一致的 `mid` 90×117，并升级 2x 牌面素材。

### 1.2 每个座位重复显示底分
- 根因：`Seat.vue` 在 `balance === null`（免费场）且有 `baseScore` 时渲染「底分 N」占位；牌桌把房间底分传给每个座位（`PdkBoard` 2/3/4 人全部座位 + `DdzBoard` 3 人座位/自己），导致 4 人局出现 4 个座位底分 + 顶栏底分 = 5 处。
- 金币场 `balance !== null` 时显示的是玩家各自金币余额，是有用的，应保留。
- 房间级底分现状：跑得快顶栏 `.pdk__base` 对 2/3/4 人都渲染，但 2 人还有 `.pdk__two-center-base`、3 人还有 `.pdk__scene-base`；斗地主 3 人中央 `.table__scene-base`、2 人胶囊；麻将顶栏。
- 本次决定：跑得快统一以**顶栏 `.pdk__base`** 为唯一房间级底分，删除 2 人 `.pdk__two-center-base` 与 3 人 `.pdk__scene-base`（场次名保留）；斗地主/麻将已有唯一房间级底分不动。

## 2. 范围

**做**：
- 4 人布局改为「座位一行（左/对/右）+ 出牌三列单行（左/对/右）」；四家出牌统一 `mid` 90×117；4 人槽重叠量专用 `$ftl-card-overlap-four: 60px`；动作栏恢复 140、删除 `play4` 档与 4 人专用动作栏 112；更新 e2e 几何断言。
- 新增 2x 牌面素材生成脚本：54 张牌面升到 160×208、牌背升到 132×176，覆盖同文件名（manifest 不变），总大小控制在素材预算内；同步文档与尺寸断言。
- 全牌桌免费场不再在 `Seat` 显示底分占位（跑得快 2/3/4 + 斗地主 3 人；2 人斗地主本来已为 0）；金币场余额显示保留。

**不做**：
- 不改 2/3 人出牌尺寸（仍 mid 90×117）与布局。
- 不真正重绘牌面插画（本次基于现有 80×104 做 2x 高质量重采样+轻锐化；后续若提供 ≥160×208 原图可同名覆盖）。
- 不改 `Seat.vue` 的 `baseScore` prop 能力与 `seat-layout` 单测（仅牌桌不再传值 / 传 0）；不改麻将座位（无底分占位）。
- 不改协议、规则、结算、音效、管理后台、数据库。

## 2.1 方案对比

| 方案 | 说明 | 取舍 |
|---|---|---|
| A（采用）三列单行 + 统一 mid 90×117 + 2x 素材 | 座位顶部一行，下方左/对/右三列出牌；四家统一 mid；素材升 2x | 牌大 36% 且与 2/3 人一致；列宽 426 足够 12 张（重叠 60）；纵向余 41px；需改布局/测试/e2e + 素材升级 |
| B（否决）保留两排，仅把 play4 提到 70×91/72×94 | 改两处令牌/少量预算 | 仅 +6%~9%，仍明显小于手牌；源图 80×104 在 3x 屏被放大更糊；不解决清晰度 |
| C（否决）四家统一 mid 但不换 2x 素材 | 只改布局 | 在 3x 手机屏 90×117 约需 158 物理像素，80 源图放大近 2× 会更软；桌面/2x 屏尚可但达不到“大且清晰” |
| 素材路线 1（采用）基于现有 80×104 做 2x 高质量重采样+轻锐化 | 无高清原图时立即可用；409~411KiB 落在预算内 | 非真重绘；后续可用 ≥160×208 原图同名覆盖（脚本已目标尺寸时跳过） |
| 素材路线 2（否决）继续 1x 或直接重绘 54 张 | 1x 无法清晰；重绘工期/美术资源不可控 | 1x 不解决糊；重绘另立素材片 |

## 3. 决策表

| # | 决策 | 依据 / 后果 |
|---|---|---|
| D1 | 4 人布局改为：`.pdk__four-top` 顶部一行容纳三座位（左/对/右，左座贴左、右座贴右、对家绝对居中；三个 timer 仍挂各自座位）；`.pdk__four-body` 仅放 `.pdk__four-stage`；stage 为 3 列单行网格 `grid-template-columns: 1fr 1fr 1fr`（左/对/右三槽，列宽 (1294−2×8)/3 = **426**） | 释放横向与纵向空间；出牌对应座位方位直观；保留既有 `.pdk__four-top/.pdk__four-side--left/right/.pdk__four-stage/.pdk__four-slot--left/top/right` 锚点 |
| D2 | 四家出牌统一 `mid` 90×117；删除 `play4` 档（`$ftl-card-play4-w/h`、`$ftl-card-overlap-play4`、`$ftl-size-action-bar-h-four`、Card/Hand/PlayArea 的 `play4` 类型与样式）；4 人槽相邻重叠用新增 `$ftl-card-overlap-four: 60px`（保持 `.hand .card` 统一负 margin + `padding-left` 形态） | 12 张 = 90 + 11×(90−60) = **420 ≤ 426**；净露 30/90 ≈ 33.3%（与手牌 38.1% 略密，但牌大 36%，像素更可读）；与 2/3 人同一档位便于统一维护；自家出牌回动作栏默认 `mid`/mid overlap 56（整宽 1278 足够 12 张 464） |
| D3 | 动作栏恢复 `$ftl-size-action-bar-h: 140px`；删除 `.pdk--four .pdk__action-bar { 112 }` 与 `myPlaySize`/4 人 my-play overlap 覆盖 | 4 人区重新核算：`.pdk` 734−8=726；固定 bar 64 + action 140 + me 256 + 3 gap 12 = 472 ⇒ `.pdk__four` = **254**；top 92 + gap 4 + stage 117 = **213 ≤ 254**（余 41），无纵向溢出；2/3 人零变化 |
| D4 | 顶栏 `.pdk__level`（4 人场次名并入顶栏）保留上一版实现；删除 `.pdk__four-center` 的状态保持 | 上次已落地并验证；本次不重复改动 |
| D5 | 2x 牌面生成：新增 `scripts/gen-card-assets-2x.mjs`（Node + `@napi-rs/canvas`，不引入新依赖），**按 `manifest.json` 55 个值驱动**：读取每张 PNG IHDR，若已满足 `w >= 目标宽 && h >= 目标高` 且宽高比与目标一致（容差 1%）且 `depth=8/colorType=6`，则**跳过写入**（幂等，且不破坏用户替换的 ≥160×208 高清同比例原图）；否则高质量平滑放大到目标尺寸（面 160×208 / 背 132×176）、4 邻域反锐化 S=0.6（仅 RGB）、RGB 步长 16（`Math.round` 后 `clamp 0..255`）、alpha 步长 32（`Math.round` 后 clamp）、自写 PNG（filter 0 + deflate level 9）同名覆盖。脚本用 `statSync().size` 求和（含 manifest）打印精确逻辑字节并在脚本内校验 `400*1024 < total <= 500*1024`（**不用 `du`：磁盘块占用不可作预算口径**） | 逻辑总大小约 **410.97 KiB**（PNG 419,312 B + manifest 1,517 B），满足素材闸 `>400` 且 `≤500KiB`；输出 160×208 与 3x 屏 90×117 约 158 物理像素接近 1:1；manifest/引用不变；重复运行第二次全部 skip → 哈希不变；不是真重绘（登记） |
| D6 | 牌桌免费场去掉座位底分：`PdkBoard.seatProps` 的 `baseScore` 改为 0、自己两处 Seat 移除 `:base-score`；`DdzBoard.seatProps` 与 3 人自己两处 Seat 同样传 0/移除；金币场 `balance` 透传不变。**同时跑得快统一只保留顶栏 `.pdk__base`**：删除 2 人 `.pdk__two-center-base` 与 3 人 `.pdk__scene-base`（场次名保留） | 免费场座位不再出现「底分 N」占位；跑得快 2/3/4 人房间级底分均唯一（顶栏）；斗地主 3 人/2 人、麻将本来唯一；金币场座位仍显示各自余额；`Seat.vue` 能力保留兼容 |
| D7 | 测试与 e2e：更新 pdk-board 4 人结构/预算/卡片类/e2e 几何（**删除旧「顶座在侧座上方」「stage 夹在左右座之间」两条断言**）；e2e 查询全部 `.pdk__four-timer .turn-timer` 并断言每个存在的时钟 `bottom <= stage.top+1`；新增跑得快 2/3/4 人「底分」文本恰 1 处（顶栏）与斗地主免费场无 `.seat__score`、金币场仍有 `.seat__coin` 断言；新增 2x 牌面尺寸断言（遍历 manifest 全部 55 项，`>=` 目标尺寸且比例一致 + colorType=6/bitDepth=8）；**全仓 `src/**`（剥注释）扫描 play4 相关标识零命中** + 测试用例显式移除（历史 docs 不改） | 防假绿：结构、预算、素材尺寸、底分唯一性、旧牌档清零均有机械判据 |

## 4. 实现设计

### 4.1 4 人 PdkBoard 布局
模板（保持现有 4 人分支数据映射 `topSeat/seats[0]/seats[1]` 不变）：
```html
<view v-if="playerCount === 4" class="pdk__four">
  <view class="pdk__four-top">
    <view class="pdk__four-side pdk__four-side--left">
      <view class="pdk__four-side-seat">
        <Seat v-bind="seatProps(seats[0] ?? 0)" layout="compact" class="pdk__seat pdk__four-seat" />
        <view class="pdk__four-timer pdk__four-timer--left"><TurnTimer v-bind="timerProps(seats[0] ?? 0)" /></view>
      </view>
    </view>
    <view class="pdk__four-seat-wrap">
      <Seat v-bind="seatProps(topSeat ?? 0)" layout="compact" class="pdk__seat pdk__seat--top pdk__four-seat" />
      <view class="pdk__four-timer pdk__four-timer--top"><TurnTimer v-bind="timerProps(topSeat ?? 0)" /></view>
    </view>
    <view class="pdk__four-side pdk__four-side--right">
      <view class="pdk__four-side-seat">
        <Seat v-bind="seatProps(seats[1] ?? 0)" layout="compact" :mirror="true" class="pdk__seat pdk__seat--right pdk__four-seat" />
        <view class="pdk__four-timer pdk__four-timer--right"><TurnTimer v-bind="timerProps(seats[1] ?? 0)" /></view>
      </view>
    </view>
  </view>
  <view class="pdk__four-body">
    <view class="pdk__four-stage">
      <view class="pdk__four-slot pdk__four-slot--top"> top PlayArea (default mid) / 不出 </view>
      <view class="pdk__four-slot pdk__four-slot--left"> left PlayArea / 不出 </view>
      <view class="pdk__four-slot pdk__four-slot--right"> right PlayArea / 不出 </view>
    </view>
  </view>
</view>
```
- 三槽均**不传** `size`（使用 PlayArea 默认 `mid` 90×117）；动作栏 2 处 PlayArea 也不传 `size`，删除 `myPlaySize` 与 4 人 my-play overlap 覆盖。
- CSS：
  - `.pdk__four { display:flex; flex-direction:column; gap:$ftl-space-2; flex:1 1 0; min-height:0; }`
  - `.pdk__four-top { position:relative; display:flex; align-items:center; justify-content:space-between; height:$ftl-size-clock-h; flex:0 0 auto; }`
  - `.pdk__four-top .pdk__four-seat-wrap { position:absolute; top:50%; left:50%; transform:translate(-50%, -50%); display:flex; align-items:center; }`
  - `.pdk__four-side { display:flex; align-items:center; height:100%; }`；`--right { justify-content:flex-end; }`
  - `.pdk__four-side-seat { position:relative; display:flex; align-items:center; }`
  - `.pdk__four-timer` 绝对定位保持（top/left `left:100%; margin-left:$ftl-space-4`，right `right:100%; margin-right:$ftl-space-4`；垂直居中）；确认左右 timer 与居中top座不重叠（左右座最大宽 292 + 8 + 88 = 388 < 顶座中心左缘 ≥ 501）。
  - `.pdk__four-body { flex:1 1 0; min-height:0; display:flex; align-items:center; justify-content:center; }`（不得残留 `display:grid` / `grid-template-columns:292px minmax(0,1fr) 292px`）
  - `.pdk__four-stage { width:100%; min-width:0; display:grid; grid-template-columns:1fr 1fr 1fr; align-items:center; justify-items:center; column-gap:$ftl-space-4; }`（不得残留 `grid-template-rows` / `align-content:start` / `padding-top:2px`）
  - `.pdk__four-slot { display:flex; align-items:center; justify-content:center; width:100%; min-height:$ftl-card-mid-h; }`
  - 保留 `.pdk__four .pdk__four-seat { align-self:center; margin-bottom:0; }`（覆盖 `.pdk__seat` 的 flex-end + 6px 底边距，三座中心才对齐）。
  - `--top { grid-column:2; }`、`--left { grid-column:1; }`、`--right { grid-column:3; }`（DOM 顺序 top/left/right 不影响显式列位）。
  - 槽内叠放：`.pdk__four-slot .pdk__played-slot :deep(.hand) { padding-left: $ftl-card-overlap-four; ... }`、`:deep(.hand .card) { margin-left: -$ftl-card-overlap-four; }`（保持统一 `.hand .card` 形态）。
  - 删除旧 `.pdk__four-body` grid 292/1fr/292、`.pdk__four-side` 旧高度规则、`.pdk__four-stage` 旧两行规则、`.pdk--four .pdk__action-bar` 112、`.pdk--four .pdk__my-play` overlap 覆盖、`$ftl-card-play4-*`、`$ftl-card-overlap-play4`、`$ftl-size-action-bar-h-four`。
- 新规则全部放在文件末尾 `.pdk` 铺满块之前（保留 `board-full-bleed.test.ts` 判据）。

### 4.2 令牌与 Card/Hand/PlayArea 回退
- `apps/client/src/uni.scss`：
  - 删除 `$ftl-card-play4-w`、`$ftl-card-play4-h`、`$ftl-card-overlap-play4`、`$ftl-size-action-bar-h-four`；
  - 新增 `$ftl-card-overlap-four: 60px` 及注释（4 人三槽 426 列宽：12 张 = 90+11×30=420≤426，净露 33.3%）；
  - 牌面档注释恢复三档（normal/mid/small，删 play4）。
- `Card.vue`：移除 `play4` 类型、`.card--play4` 规则与 `.card__center` play4 选择器；注释恢复三档并更新源图为 160×208(2x)。
- `Hand.vue` / `PlayArea.vue`：移除 `play4` 联合；PlayArea 注释恢复「4 人槽用默认 mid」。
- 同步移除 `play-area-size.test.ts` 的 play4 用例与 `card-hand-interaction.test.ts` 的 play4 tier/Card 源码用例；tiers 恢复三档 + 注释源图 160×208（比例 80/104 不变）。

### 4.3 2x 牌面素材
- 新增 `scripts/gen-card-assets-2x.mjs`（文档头写清用法/来源/算法/幂等/预算）：
  - 读取 `apps/client/src/pages/table/static/cards/manifest.json`；`back` 目标 132×176，其余 54 项目标 160×208（按 manifest 驱动，不处理目录杂散文件）。
  - 读取 PNG IHDR（magic + width/height + depth/colorType）：若 `w >= targetW && h >= targetH` 且 `|w/h - targetW/targetH| / (targetW/targetH) <= 1%` 且 `depth===8 && colorType===6` 则**跳过**该文件（幂等；用户换 ≥160×208 同比例高清原图，如 320×416/264×352，重跑不会二次处理/破坏）；目标尺寸/格式不符（含半透明/低分辨率）则按算法生成。缺失/非 PNG/坏 IHDR ⇒ fail-fast 打印文件名并以非 0 退出；否则：
    1. `loadImage` → `createCanvas(targetW, targetH)` → `ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'` → `drawImage(img, 0, 0, targetW, targetH)`；
    2. `getImageData` 后 4 邻域反锐化（仅 RGB）：`out = round(clamp(src + (src - (up+down+left+right)/4) * 0.6))`；
    3. RGB 通道 `Math.round(v / 16) * 16` 后 `Math.min(255, …)`（**必须 round 后 clamp，禁止位掩码/floor**，否则白底 240、alpha 224 变半透明）；alpha 通道 `Math.round(a / 32) * 32` 后 clamp；
    4. 自写 PNG：magic + IHDR（bitDepth 8 / colorType 6 RGBA）+ IDAT（每行 filter 0，`deflateSync(raw, { level: 9 })`）+ IEND（复用 `gen-ui-icons.mjs` 的 CRC32/编码形态）。
  - 脚本用 `import.meta.url` 定位仓库根；用 `statSync().size` 对 55 张 + manifest 求和（**逻辑字节口径，与 `asset-budget.test.ts` 一致；禁止用 `du`/块占用验收**），打印精确字节与 KiB，并断言 `400*1024 < total <= 500*1024`。第一次运行输出 55 个文件（约 410.97 KiB），第二次运行 55 个全部 skip，`sha256sum` 不变；若算法参数调整导致超界需改参数但不得降级为位掩码/floor。
- 更新 `apps/client/src/static/ASSETS.md` 牌面尺寸段（54 面 160×208、牌背 132×176；注明基于原 80×104 的 2x 重采样）。
- `asset-budget.test.ts` 增加尺寸/格式断言：遍历 `manifest.json` 的 `back`（目标 132×176）与其余全部键（目标 160×208），解析 PNG IHDR 校验 `w >= targetW && h >= targetH`、宽高比与目标一致（容差 1%）、`bitDepth=8`、`colorType=6`；并断言目录下 PNG 数恰为 55。
- 其他注释同步：`uni.scss` 牌面出血注释（2x 源图 3% 出血 ≈2.4 源像素）、`card-hand-interaction.test.ts` 注释源图改 160×208（比例 80/104 不变）、`asset-budget.test.ts` 预算注释实测值。

### 4.4 座位底分去重
- `PdkBoard.vue`：`seatProps` 的 `baseScore` 设为 0；自己 `part="avatar"` / `part="meta"` 两处 Seat 的 `:base-score` 移除（默认 0）。
- `DdzBoard.vue`：`seatProps` 的 `baseScore` 设为 0（不再区分 isTwoPlayer）；3 人自己两处 Seat 的 `:base-score` 移除。
- 不改 `Seat.vue` 的 prop/渲染能力与 `seat-layout.test.ts`；`table-bid-ui.test.ts` 既有豁免不变。
- 房间级底分：跑得快统一只保留顶栏 `.pdk__base`；删除 2 人 `.pdk__two-center-base` 模板/样式与 3 人 `.pdk__scene-base` 模板/样式（2 人中央仍显示 `levelName`，3 人中央非出牌期仍显示 `levelName`）。斗地主 `.table__scene-base`/2 人胶囊、麻将顶栏保持不变；金币场 `balance`（`.seat__coin`）保留。
- 注释同步：`Seat.vue` 的 baseScore 占位说明改为「通用兜底；牌桌免费场不再传入（2026-12-27）」；`scoring-traces.ts` 如提及牌桌底分占位同步措辞。

### 4.5 测试与 e2e
- `pdk-board.test.ts`：
  - 4 人布局：三座位均在 `.pdk__four-top` 内（`.pdk__seat--top` + `.pdk__four-side--left .pdk__seat` + `.pdk__four-side--right .pdk__seat--right`）；`.pdk__four-body` 的**直接子节点只有 1 个 `.pdk__four-stage`**，stage 下 `.pdk__four-slot` 恰 3 个；槽位 `--left/--top/--right` 均存在；4 人出牌全部 `.card--mid`（无 `.card--play4`/`.card--small`）；自家 `isPlaying`/`isEnded` 也 `.card--mid`。
  - 源码级严格断言：`actionH=140`、`fourH=254`、`slotW=426`、`twelveCards=420`、`stageNeed=213≤254`、`bodyH=158≥117`；`cssBlock('.pdk__four-body')` 含 flex 居中且不含 `grid-template-columns`；`cssBlock('.pdk__four-stage')` 含 `grid-template-columns: 1fr 1fr 1fr` 且不含 `grid-template-rows`/`align-content: start`；所有 `.pdk__four-slot--*` 规则块不含 `grid-row`（`boardCode` 不含 `grid-row`）；`.pdk__four-slot` min-height mid；`.pdk__four .pdk__four-seat` 保留 `margin-bottom: 0`；`.pdk__four-top` 含 `position: relative`、`justify-content: space-between`、`height: $ftl-size-clock-h`；`.pdk__four-side` 含 `align-items: center`；`.pdk__four-side--right` 含 `justify-content: flex-end`；`.pdk__four-top .pdk__four-seat-wrap` 含 absolute + `top: 50%` + `translate(-50%, -50%)`；全部 CSS 断言用空白宽容匹配（先 `replace(/\s+/g, ' ')` 或正则）。**全仓 `collectSourceFiles()`（src/**，剥注释）不得命中 `/play4|ftl-card-play4|ftl-card-overlap-play4|ftl-size-action-bar-h-four/`**；play4 测试用例显式删除；`.pdk--four` 类保留为测试钩子（注释说明）。
  - 源码预算：读 `ftl-card-mid-w/h`、`ftl-card-overlap-four`、`ftl-bar-h`、`ftl-size-clock-h`、`ftl-size-action-bar-h`；槽宽 =(1334−16−24−2×8)/3=426；12 张 = 90+11×(90−60)=420 ≤426；纵向 four = 726−64−140−256−12=254；需要 92+4+117=213 ≤254；断言 stage 三列、槽 grid-column 1/2/3、`.pdk__four-top` 绝对居中、槽重叠锚定 `$ftl-card-overlap-four`、`.hand .card` 形态、无 play4 token / 无 `.pdk__four-center` / 无 `.pdk--four .pdk__action-bar` 覆盖。
  - 底分：跑得快 2/3/4 人免费场 `.seat__score` 数量为 0、整页「底分」文本恰出现 1 次（顶栏 `.pdk__base`，含 2 人 `.pdk__two-center-base` 与 3 人 `.pdk__scene-base` 已删除）；跑得快 2 人免费场补 `.seat__score`=0 且 `.pdk__two-center` 仅剩场次名；金币场用互异余额断言 `.seat__coin` 显示各自余额、`.seat__score` 为 0。
  - 保持 2/3 人 mid 回归、场次名空/长名测试。
- `ddz-board-shell.test.ts` 或新增 `table-base-score-dedup.test.ts`：斗地主 3 人免费场 `.seat__score` 数量为 0，`.table__scene-base` 仍有「底分 15」且全页「底分」恰 1 处；金币场用互异余额断言 `.seat__coin` 显示各自余额、`.seat__score` 为 0。2 人既有断言（`.seat__score` 0）保持。
- `browser-e2e.mjs` 4 人几何：
  - 等待选择器保持 `.pdk__four-slot--top`；
  - 查询 top/left/right 三座、stage、canvas、bar、topSlot、leftSlot、rightSlot、topTimer、board；
  - 断言：三座同一行（中心 y 差 ≤ 8）；左座 centerX < 对家 centerX < 右座 centerX；对家中心与画布中心偏差 ≤ 5% 画布宽；stage 中心与对家中心偏差 ≤ 5%；stage.top ≥ 三座 bottom 最大值 −1；左/中/右槽横向不重叠且有序（left.right ≤ top.left+1、top.right ≤ right.left+1）；stage.width ≥ canvas.width×0.9；stage.bottom ≤ bar.top+1；查询全部 `.pdk__four-timer .turn-timer`（不限于 topTimer），断言每个存在的时钟 `bottom <= stage.top+1`；若存在时钟则 timers.length ≥1；牌桌铺满 ≥96%。**明确删除旧断言**「顶部对家在左右座上方」（top.bottom ≤ max(left.top,right.top)+1）与「stage 夹在左右座之间」（stage.left ≥ left.right−1 && stage.right ≤ right.left+1）。
- `asset-budget.test.ts`：2x 尺寸断言（见 §4.3）。
- 清理面限定为 `src/**`、`test/**`、`scripts/**`、`src/static/ASSETS.md`（历史 docs 不改写）；`$ftl-card-overlap-small` 已删除且无消费者。

## 5. 测试判据

| 改动面 | 命令 | 预期 |
|---|---|---|
| 客户端定向 | `corepack pnpm -C apps/client test -- --run test/pdk-board.test.ts test/ddz-board-shell.test.ts test/seat-layout.test.ts test/play-area-size.test.ts test/card-hand-interaction.test.ts test/asset-budget.test.ts test/board-full-bleed.test.ts test/ui-tokens.test.ts` | 全绿；先红后绿 |
| 素材脚本 | `node scripts/gen-card-assets-2x.mjs`（两次运行字节一致） | 输出 55 文件；总大小 >400KiB 且 ≤500KiB |
| 类型/构建 | `corepack pnpm -C apps/client run lint`、`corepack pnpm -C apps/client run build:h5` | 通过 |
| 客户端全量 | `corepack pnpm -C apps/client test` | 除既有无关 `app-endpoint.test.ts` 外全绿（如实记录） |
| 真浏览器 pdk4 | `node scripts/browser-e2e.mjs --scenario pdk4` | 环境具备真栈时通过；否则如实记录未执行 |

## 6. 错误处理与边界

- 4 人 12 张 mid：420 ≤ 426；若槽宽因 padding 变更缩小需同步重算（测试钉 1334/16/24/8 算式）。
- 4 人无出牌/不出/仅我动作：槽仍占位 117；不出胶囊居中；自家出牌保持 `.pdk__my-play` 在动作栏。
- 2/3 人：布局与尺寸零变化（动作栏 140、mid overlap 56）。
- 2x 素材脚本：按 manifest 55 项驱动；缺失/非 PNG/坏 IHDR fail-fast 打印文件名并非 0 退出；已是 ≥目标尺寸同比例 RGBA 时 skip（同一输入重复运行字节一致）；透明通道保持（alpha 量化 32 保留圆角抗锯齿）。
- 底分：金币场 `balance !== null` 仍显示余额；免费场座位信息列仅昵称/托管，不留空白行高（Seat 布局自适应）；`baseScore=0` 时 Seat 不渲染底分行。
- 麻将/结算/其它 `Seat` 消费零影响。

## 7. 风险

- 4 人布局是结构性调整：pdk-board 现有 4 人断言与 e2e 几何需整体更新；2/3 人分支不得误改。
- 2x 素材是重采样而非真重绘：观感需真机/截图验收；若不满意可后续用高清原图同名替换，不动代码。通道量化可能带来轻微色阶；需预览确认。
- 素材预算：脚本须保持在 >400 且 ≤500KiB，改动参数要重跑 budget 测试。
- 移除 play4 档涉及上一轮新增文件/测试，回退需干净（Card/Hand/PlayArea/uni.scss/测试/e2e 引用清零）。
- 斗地主 3 人去掉座位底分：确认金币场余额路径不受影响（`balance` 非空仍渲染 `.seat__coin`）。

## 8. 涉及文件

- `apps/client/src/uni.scss`
- `apps/client/src/components/Card.vue`
- `apps/client/src/components/Hand.vue`
- `apps/client/src/components/PlayArea.vue`
- `apps/client/src/components/table/pdk/PdkBoard.vue`
- `apps/client/src/components/table/ddz/DdzBoard.vue`
- `apps/client/src/pages/table/static/cards/*.png`（55 张 2x 覆盖）
- `scripts/gen-card-assets-2x.mjs`（新建）
- `apps/client/src/static/ASSETS.md`
- `apps/client/src/components/Seat.vue`（仅注释）
- `apps/client/test/helpers/scoring-traces.ts`、`apps/client/test/table-bid-ui.test.ts`（free 场底分占位说明注释同步）
- `apps/client/src/components/table/ddz/DdzBoard.vue` 注释（源图 2x）
- `scripts/browser-e2e.mjs`
- `apps/client/test/pdk-board.test.ts`
- `apps/client/test/ddz-board-shell.test.ts` / `apps/client/test/table-bid-ui.test.ts`（或新增 `table-base-score-dedup.test.ts`）
- `apps/client/test/play-area-size.test.ts`
- `apps/client/test/card-hand-interaction.test.ts`
- `apps/client/test/asset-budget.test.ts`

## 9. 审查记录

**独立设计对抗审查（2026-12-27）**：结论「需修订」，1 阻断、4 高、若干低；已修订：

| 级别 | 问题 | 处置 |
|---|---|---|
| 阻断 | 2x 脚本同名覆盖且读取同目录，第二次运行会再次放大/锐化、超预算，不幂等 | D5/§4.3 改为 manifest 驱动 + 读取 IHDR 已是目标尺寸则跳过；第二次运行全 skip、哈希不变；原图可安全同名替换 |
| 高 | 2x 体积/量化算法未钉死（不锐化跌破 400KiB，位掩码/floor 会把白底/alpha 压灰变半透明） | D5/§4.3 写死 4 邻域锐化 S=0.6（仅 RGB）、round 后 clamp、RGB 步长16/alpha32、filter 0/deflate 9、manifest 55 项；实测目录含 manifest 约 411KiB |
| 高 | 跑得快 2/3 人房间级底分仍两处（顶栏 + 中央/弱提示） | D6/§4.4 明确顶栏 `.pdk__base` 为唯一房间级底分，删除 2 人 `.pdk__two-center-base` 与 3 人 `.pdk__scene-base`；测试断言全页「底分」恰 1 处 |
| 高 | e2e 旧断言（顶座在左右座上方、stage 夹在左右座间）未列入删除，开工必红 | §4.5 明确整块替换并删除这两条，新增三座同行/三槽有序/宽度等断言 |
| 高 | 源码预算测试不够严格（112 未删/旧 grid 残留仍可能绿） | D7/§4.5 增加 actionH=140、four=254、slotW=426、body/stage 规则块负向/正向断言、seat margin 保留、top wrap 居中规则 |
| 低 | 顶座绝对定位缺 top:50%；IHDR 抽查；历史文档；座位视觉位移/2 人测试；死断言；方案对比；`.pdk--four` 钩子 | 已分别写入 §2.1/§4.1/§4.3/§4.4/§4.5/D7 |

