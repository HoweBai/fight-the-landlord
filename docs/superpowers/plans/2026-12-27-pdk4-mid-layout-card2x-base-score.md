# 跑得快 4 人三列单行(mid)+2x 牌面+座位底分去重 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 4 人牌桌改为三列单行出牌、四家统一 mid 90×117；牌面素材升到 2x；全牌桌免费场去掉重复座位底分且跑得快房间底分只留顶栏一处。

**Architecture:** 纯客户端+素材。PdkBoard 4 人重排为「顶部三座行 + 三列出牌行」，删除上一轮 play4 档并恢复动作栏 140；新增 Node 脚本按 manifest 把 55 张牌面升到 2x（幂等、预算内）；PdkBoard/DdzBoard 不再向 Seat 传底分，PDK 2/3 人中央底分删除，只留顶栏 `.pdk__base`。

**Tech Stack:** Vue 3 `<script setup>`, uni-app, Vitest, SCSS tokens, `@napi-rs/canvas`（已有 devDep）, CDP e2e script.

**Spec:** `docs/superpowers/specs/2026-12-27-pdk4-mid-layout-card2x-base-score-design.md`

## Global Constraints

- `dev` 分支；一任务一 commit；提交信息末尾 `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。
- TDD：先写失败测试 → 跑红 → 最小实现 → 跑绿 → 提交。
- 客户端样式只用设计像素/令牌；禁裸 `1px`、`rpx`、裸 hex、`vw/vh`、带单位 `line-height`；新 PdkBoard 规则放在文件末尾 `.pdk` 铺满块之前（`board-full-bleed.test.ts` 判据）。
- 4 人尺寸：四家统一 `mid 90×117`；槽宽 426；`$ftl-card-overlap-four: 60px`；12 张 = 420 ≤ 426；动作栏 140；纵向 92+4+117=213 ≤ 254（余 41）。
- 4 人槽叠放保持 `.hand .card` 统一负 margin + `padding-left`；不得混用 `.card + .card`。
- 删除 play4 档/令牌/类型/测试（历史 docs 不改）；`$ftl-card-overlap-small` 保持已删除。
- 2x 素材脚本必须 manifest 驱动、已是 ≥目标尺寸同比例 RGBA 则 skip（幂等）、round 后 clamp（禁位掩码/floor）、按 `statSync().size` 逻辑字节（含 manifest）校验 `>400*1024 && <=500*1024`（约 410.97 KiB；不用 `du`）。脚本/测试/文档均不得残留 play4 标识。
- 牌桌免费场不传 baseScore；金币场 balance 仍显示 `.seat__coin`；跑得快房间底分唯一在顶栏 `.pdk__base`。
- 本机 `pnpm` 不在 PATH，用 `corepack pnpm`。

## Review Focus

1. **4 人叠放与预算**：12 张 mid 在 426 列内（420）、自家恢复 mid 56、动作栏 140、`.pdk__four-body` 旧 grid 清零、stage 不再有两行/起点对齐残留。
2. **2/3 人零回归**：动作栏仍 140、出牌仍 mid、座位/出牌布局未变；4 人座位映射（left/right/top、mySeat=null）不变。
3. **房间底分唯一性**：跑得快 2/3/4 人全页「底分」仅顶栏 1 处；斗地主 3 人免费场仅中央 1 处；金币场座位余额仍在。
4. **2x 素材幂等与预算**：按 manifest 55 项生成；已是目标尺寸 skip；第二次运行 sha256 不变；尺寸 160×208/132×176 + RGBA(8/6)；总大小在 400~500KiB。
5. **e2e 几何**：三座同行、stage 在座位下方、三槽横向有序、时钟不压出牌区；旧两条断言已删除；真浏览器未跑时如实记录。

---

### Task 1: 2x 牌面素材脚本与生成

**Files:**
- Create: `scripts/gen-card-assets-2x.mjs`
- Modify: `apps/client/src/pages/table/static/cards/*.png`（55 张同名覆盖）
- Modify: `apps/client/src/static/ASSETS.md`（尺寸段）
- Modify: `apps/client/src/uni.scss`（仅牌面出血注释）
- Test: `apps/client/test/asset-budget.test.ts`（尺寸/格式/数量断言）

**Interfaces:**
- Consumes: `manifest.json`（55 个值）、现有 80×104/66×88 PNG。
- Produces: 54 张 160×208 + `CardBack.png` 132×176 RGBA PNG，文件名不变。

- [x] **Step 1: 写失败测试（asset-budget）**

在 `asset-budget.test.ts` 增加：

```ts
function pngIhdr(path: string): { w: number; h: number; depth: number; colorType: number } {
  const b = readFileSync(path);
  expect(b.subarray(0, 8), 'PNG magic').toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), depth: b[24]!, colorType: b[25]! };
}

it('2x 牌面：manifest 全部 55 项尺寸/格式正确且目录恰 55 张 PNG', () => {
  const cardsDir = join(TABLE_STATIC, 'cards');
  const manifest = JSON.parse(readFileSync(join(cardsDir, 'manifest.json'), 'utf8')) as Record<string, string>;
  const files = Object.values(manifest);
  expect(files).toHaveLength(55);
  for (const [key, file] of Object.entries(manifest)) {
    const ihdr = pngIhdr(join(cardsDir, file));
    const expected = key === 'back' ? { w: 132, h: 176 } : { w: 160, h: 208 };
    expect(ihdr.w, `${file} 宽度`).toBeGreaterThanOrEqual(expected.w);
    expect(ihdr.h, `${file} 高度`).toBeGreaterThanOrEqual(expected.h);
    const ratioDelta = Math.abs(ihdr.w / ihdr.h - expected.w / expected.h) / (expected.w / expected.h);
    expect(ratioDelta, `${file} 比例`).toBeLessThanOrEqual(0.01);
    expect(ihdr, `${file} 格式`).toMatchObject({ depth: 8, colorType: 6 });
  }
  expect(readdirSync(cardsDir).filter((f) => f.endsWith('.png')).sort()).toEqual([...files].sort());
});
```

（需确认 `readdirSync` 已导入；没有则补 `import { readdirSync } from 'node:fs'`。）

- [x] **Step 2: 跑红**

Run: `corepack pnpm -C apps/client test -- --run test/asset-budget.test.ts`
Expected: FAIL（当前尺寸 80×104/66×88）。

- [x] **Step 3: 实现脚本并生成**

新建 `scripts/gen-card-assets-2x.mjs`：
- 头部注释：用法 `node scripts/gen-card-assets-2x.mjs`；来源 80×104/66×88；2x 目标；算法；幂等 skip 规则；逻辑字节预算口径；非真重绘、≥160×208 同比例高清原图可同名替换。
- `import.meta.url` 定位 ROOT；`DIR = ROOT/apps/client/src/pages/table/static/cards`；读 `manifest.json`（55 项；失败 fail-fast）。
- `readIhdr(buf)`：校验 PNG magic，读 width/height/depth/colorType；坏文件 fail-fast（打印文件名、非 0 退出）。
- 对 `Object.entries(manifest)`：
  - `isBack = key === 'back'`；`w = isBack ? 132 : 160`、`h = isBack ? 176 : 208`。
  - 读原文件；若 `ihdr.w >= w && ihdr.h >= h && ratioDelta <= 0.01 && depth===8 && colorType===6` ⇒ `skipped++` 并 continue。
  - `loadImage(buf)` → `createCanvas(w,h)` → `ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(img, 0, 0, w, h)` → `ctx.getImageData(0, 0, w, h)`。
  - 4 邻域反锐化（仅 RGB，S=0.6）：`const o = src + (src - (up+down+left+right)/4) * 0.6; clamp 0..255`。
  - 量化：`rgb = Math.min(255, Math.round(v/16)*16)`；`alpha = Math.min(255, Math.round(a/32)*32)`。
  - 自写 `encodePngRGBA(w,h,data)`（复用 `gen-ui-icons.mjs` CRC32/pngChunk/encodePngRGBA 形态：filter 0、`deflateSync(raw, { level: 9 })`）。
  - 写回同名文件；统计 written/skipped。
- 统计逻辑大小：`statSync` 求和所有 `manifest` 文件 + `manifest.json`；打印 `written/skipped/totalBytes/totalKiB`；`if (!(total > 400*1024 && total <= 500*1024)) { console.error(...); process.exit(1); }`。
- **不使用 `du`** 作为验收口径（NTFS 块占用 ≠ 逻辑字节）。
- 支持 `--check` 模式：不写文件，只校验 55 项是否全部满足 skip 条件（≥目标尺寸同比例 RGBA）+ 逻辑字节在预算内，不满足非 0 退出。运行 `node scripts/gen-card-assets-2x.mjs`：确认 written=55、totalKiB ≈ 410.97（逻辑字节）；**再次运行**：skipped=55、`sha256sum` 两次一致。若失败需恢复 1x：`git restore -- apps/client/src/pages/table/static/cards`（1x 已在 git 历史；不在工作区留副本），重跑脚本即可（已满足 ≥2x 同比例时跳过，天然幂等）。

- [x] **Step 4: 更新文档/注释**

- `apps/client/src/static/ASSETS.md`：牌面尺寸段改 54 面 160×208、CardBack 132×176，注明基于原 80×104/66×88 的 2x 重采样。
- `apps/client/src/uni.scss` 牌面出血注释：源图 2x 下 1px 灰线→2px，3% 出血 ≈2.4 源像素仍覆盖。
- `asset-budget.test.ts` 的预算表注释实测值（table/cards ~411）。

- [x] **Step 5: 跑绿**

Run: `corepack pnpm -C apps/client test -- --run test/asset-budget.test.ts test/card-hand-interaction.test.ts test/ui-tokens.test.ts`
Expected: PASS；脚本打印逻辑总字节满足 `400*1024 < total <= 500*1024`；`git diff --stat` 仅 55 张 PNG 变化。

- [x] **Step 6: 提交**

```bash
git add scripts/gen-card-assets-2x.mjs apps/client/src/pages/table/static/cards apps/client/src/static/ASSETS.md apps/client/src/uni.scss apps/client/test/asset-budget.test.ts
git commit -m "feat(assets): 牌面素材升级到 2x（160×208）" -m "Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

### Task 2: 4 人三列单行布局 + 移除 play4 档

**Files:**
- Modify: `apps/client/src/components/table/pdk/PdkBoard.vue`
- Modify: `apps/client/src/uni.scss`（删 play4 令牌，新增 `$ftl-card-overlap-four: 60px`）
- Modify: `apps/client/src/components/Card.vue`
- Modify: `apps/client/src/components/Hand.vue`
- Modify: `apps/client/src/components/PlayArea.vue`
- Test: `apps/client/test/pdk-board.test.ts`
- Test: `apps/client/test/play-area-size.test.ts`
- Test: `apps/client/test/card-hand-interaction.test.ts`
- Modify: `scripts/browser-e2e.mjs`

**Interfaces:**
- Consumes: `mid` 档（90×117）、`$ftl-card-mid-*`、`$ftl-card-overlap-mid`。
- Produces: 4 人三槽默认 mid、`$ftl-card-overlap-four`；无 play4 档。

- [x] **Step 1: 写失败测试（pdk-board + 回退测试）**

- `play-area-size.test.ts`：删除 play4 用例（`size="play4"：card--play4…`）与 `mountArea` 类型里的 `'play4'`；恢复 header 注释（不再写 play4）。
- `card-hand-interaction.test.ts`：删除 play4 tier（恢复三档标题）、删除 Card play4 源码用例；注释源图改 160×208（比例不变）。
- `pdk-board.test.ts` 4 人相关：
  - 4 人布局：`.pdk__four-top` 有 3 个 `.pdk__seat`（`.pdk__seat--top` + `.pdk__four-side--left .pdk__seat` + `.pdk__four-side--right .pdk__seat--right`）；`.pdk__four-body` 的**直接子节点恰为 1 个 `.pdk__four-stage`**，stage 下 `.pdk__four-slot` 恰 3 个（`--left/--top/--right`）；无 `.pdk__four-center`。
  - 4 人中央三槽：`card--mid` 替代 `card--play4`；`.card--small`/`.card--play4` 为 0；仅我动作与 `isEnded` 均 `.pdk__my-play .card--mid`。
  - 2/3 人回归：my-play `.card--mid`。
  - 源码预算/结构（用 `cssBlock` helper）：
    - tokens：`ftl-card-mid-w=90`、`ftl-card-mid-h=117`、`ftl-card-overlap-four=60`、`ftl-size-action-bar-h=140`、`ftl-bar-h=64`、`ftl-size-clock-h=92`；
    - 槽宽 `(1334-16-24-2*8)/3 = 426`；`twelveCards = 90 + 11*(90-60) = 420 ≤ 426`；
    - `fourH = 726-64-140-256-12 = 254`；`stageNeed = 92+4+117 = 213 ≤254`；`bodyH=158 ≥117`；
    - `cssBlock('.pdk__four-body')` 含 `display: flex`/`align-items: center`/`justify-content: center` 且不含 `grid-template-columns`；
    - 写 `const norm = (v: string) => v.replace(/\s+/g, ' ');` 归一后断言：`norm(cssBlock('.pdk__four-stage'))` 含 `grid-template-columns: 1fr 1fr 1fr`，不含 `grid-template-rows`/`align-content: start`/`padding-top: 2px`；`boardCode` 不含 `grid-row`（`--top/--left/--right` 均无 grid-row）；
    - `cssBlock('.pdk__four-slot')` 含 `min-height: $ftl-card-mid-h`；
    - `cssBlock('.pdk__four .pdk__four-seat')` 含 `margin-bottom: 0`；
    - `cssBlock('.pdk__four-top')` 含 `position: relative`、`justify-content: space-between`、`height: $ftl-size-clock-h`；`cssBlock('.pdk__four-side')` 含 `align-items: center`；`cssBlock('.pdk__four-side--right')` 含 `justify-content: flex-end`；`cssBlock('.pdk__four-top .pdk__four-seat-wrap')` 含 `position: absolute` + `top: 50%` + `translate(-50%, -50%)`；
    - `--left/--top/--right` 块分别 `grid-column: 1/2/3`；
    - 槽 `padding-left`/`.hand .card margin-left` 都消费 `$ftl-card-overlap-four`；
    - 全仓 `collectSourceFiles()` 每份文件剥注释后均不含 `/play4|ftl-card-play4|ftl-card-overlap-play4|ftl-size-action-bar-h-four/`（扫 `src/**`，不扫描 test 自身避免自匹配）；
    - `boardCode` 不含 `.pdk--four .pdk__action-bar` 与 `.pdk--four .pdk__my-play` 覆盖（`.pdk--four` 保留为测试钩子注释）。
  - 移除过时的 `.pdk__four-center` 恒真断言/旧 grid 断言。

- [x] **Step 2: 跑红**

Run: `corepack pnpm -C apps/client test -- --run test/pdk-board.test.ts test/play-area-size.test.ts test/card-hand-interaction.test.ts`
Expected: FAIL（仍是 play4/两排布局/112/缺新令牌）。

- [x] **Step 3: 实现**

- `uni.scss`：删除 4 个 play4/action-four 令牌；新增 `$ftl-card-overlap-four: 60px`（注释 426 列宽、420≤426、净露 33.3%）；牌面尺寸注释恢复三档。
- `Card.vue` / `Hand.vue` / `PlayArea.vue`：删除 `play4` 联合/`.card--play4`/`.card__center` play4 选择器/相关注释；PlayArea 注释写 4 人槽使用默认 mid。
- `PdkBoard.vue`：
  - 模板按 spec §4.1 重排 4 人：`.pdk__four-top` 放左/中/右三座与各自 timer；`.pdk__four-body` 只放 `.pdk__four-stage`（top/left/right 三槽，PlayArea 不传 size）；删除 `myPlaySize` 与 4 人 PlayArea 的 `:size`；动作栏 2 处 PlayArea 不传 size。
  - CSS 按 spec §4.1 重写 `.pdk__four-top/.pdk__four-side/.pdk__four-body/.pdk__four-stage/.pdk__four-slot*`；删除 `112` 与 `.pdk--four .pdk__my-play` 覆盖；保留 `.pdk__four .pdk__four-seat { align-self:center; margin-bottom:0 }`；槽重叠改用 `$ftl-card-overlap-four`；`.pdk--four` 类加注释说明保留给测试/调试。
  - 更新 4 人预算注释（426/420/254/213/余41）。
- `browser-e2e.mjs`：整块替换 4 人 geometry eval 与断言（见 spec §4.5）：等三槽（`.pdk__four-slot` 3）、查询 leftSlot/rightSlot、删除两条旧断言、新增三座同行/横向序/stage 在座位下方/三槽有序/stage 宽度≥90% 画布/任一时钟不压 stage/保留 centerTol、stage.bottom≤bar.top+1、铺满断言。

- [x] **Step 4: 跑绿**

Run: `corepack pnpm -C apps/client test -- --run test/pdk-board.test.ts test/play-area-size.test.ts test/card-hand-interaction.test.ts test/board-full-bleed.test.ts test/ui-tokens.test.ts test/table-center.test.ts`
Expected: PASS；`node --check scripts/browser-e2e.mjs` 通过；`corepack pnpm -C apps/client run lint` 通过。

- [x] **Step 5: 提交**

```bash
git add apps/client/src/components/table/pdk/PdkBoard.vue apps/client/src/uni.scss apps/client/src/components/Card.vue apps/client/src/components/Hand.vue apps/client/src/components/PlayArea.vue apps/client/test/pdk-board.test.ts apps/client/test/play-area-size.test.ts apps/client/test/card-hand-interaction.test.ts scripts/browser-e2e.mjs
git commit -m "feat(client): 跑得快 4 人改三列单行出牌并统一 mid" -m "Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

### Task 3: 座位底分去重 + 跑得快房间底分唯一

**Files:**
- Modify: `apps/client/src/components/table/pdk/PdkBoard.vue`
- Modify: `apps/client/src/components/table/ddz/DdzBoard.vue`
- Modify: `apps/client/src/components/Seat.vue`（仅注释）
- Test: `apps/client/test/pdk-board.test.ts`
- Test: `apps/client/test/ddz-board-shell.test.ts`（或新增 `table-base-score-dedup.test.ts`）

**Interfaces:**
- Consumes: `Seat` 的 `baseScore` 缺省 0；`balance` 透传。
- Produces: 牌桌免费场不传 baseScore；PDK 2/3 人删除中央底分节点。

- [x] **Step 1: 写失败测试**

`pdk-board.test.ts`：
- 3 人免费场：`.seat__score` 数量 0；`.pdk__bar-center` 含 `底分 15`；全页 `flat(wrapper.text()).match(/底分/g)` 恰 1 次；`.pdk__scene-base` 不存在。
- 2 人免费场：`.seat__score` 数量 0；`.pdk__two-center` 仍含 `休闲场` 但全页「底分」恰 1 次（顶栏 `.pdk__base`）；`.pdk__two-center-base` 不存在。
- 4 人免费场：`.seat__score` 数量 0；全页「底分」恰 1 次（顶栏）。
- 金币场（2 人 balances `[1001, 2002]`、3 人 `[1001, 2002, 3003]`、4 人 `[1001, 2002, 3003, 4004]`）：按模式断言对应数量 `.seat__coin-value`（含自己 meta 件；2 人/3 人/4 人席位）+ 各自文本对应余额；`.seat__score` 为 0。
- 2 人跑得快同样覆盖（免费 `.seat__score` 0 + 金币 `.seat__coin`）。

`ddz-board-shell.test.ts`（直挂 DdzBoard，用 `boardProps({ balances: [...] })`，不依赖 store）：
- 3 人免费场（balances 全 null）：`.seat__score` 数量 0；`.table__scene-base` 文本 `底分 15`；全页「底分」恰 1 次。
- 3 人金币场（balances `[1001, 2002, 3003]`）：共 3 处 `.seat__coin-value`（2 对手 + 自己 meta），按 `.table__seat:not(.table__seat--right)` / `.table__seat--right` / `.table__me-info` 精确断言各自余额；`.seat__score` 为 0。

- [x] **Step 2: 跑红**

Run: `corepack pnpm -C apps/client test -- --run test/pdk-board.test.ts test/ddz-board-shell.test.ts`
Expected: FAIL（座位有 `.seat__score`；PDK 2/3 人「底分」出现 2 次）。

- [x] **Step 3: 实现**

- `PdkBoard.vue`：
  - `seatProps` `baseScore: 0`；自己 `part="avatar"/"meta"` 两处删除 `:base-score`。
  - 模板删除 2 人 `.pdk__two-center-base`（保留 levelName）；删除 3 人 `.pdk__scene-base`（保留 scene-name）；删除对应 CSS `.pdk__two-center-base` / `.pdk__scene-base`（`pdk__two-center` 仍居中场次名）。
- `DdzBoard.vue`：`seatProps` `baseScore: 0`（去掉 `isTwoPlayer ? 0 : sceneBase`）；3 人自己两处 Seat 删除 `:base-score`。
- `Seat.vue` 注释：说明 baseScore 占位仅通用兜底，牌桌免费场自 2026-12-27 起不再传入。
- 同步 2/3 人旧测试断言（2 人 `.pdk__two-center` 只含场次名/顶栏底分；3 人检查 `.pdk__scene-base` 删除）。

- [x] **Step 4: 跑绿**

Run: `corepack pnpm -C apps/client test -- --run test/pdk-board.test.ts test/ddz-board-shell.test.ts test/ddz2-board.test.ts test/seat-layout.test.ts test/table-bid-ui.test.ts test/table-hud.test.ts`
Expected: PASS；`corepack pnpm -C apps/client run lint` 通过。

- [x] **Step 5: 提交**

```bash
git add apps/client/src/components/table/pdk/PdkBoard.vue apps/client/src/components/table/ddz/DdzBoard.vue apps/client/src/components/Seat.vue apps/client/test/pdk-board.test.ts apps/client/test/ddz-board-shell.test.ts
git commit -m "fix(client): 牌桌免费场去掉重复座位底分与跑得快中央底分" -m "Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

### Task 4: 代码审查、全量验证与收尾

**Files:** 按审查结果修补对应文件。

- [x] **Step 1: 独立代码审查**

派独立 reviewer 审 `BASE..HEAD`（起点为本次 spec 前提交），对照 spec/plan 与 Review Focus；Critical/Important 必须修并补测试。

- [x] **Step 2: 定向 + 全量验证**

```bash
corepack pnpm -C apps/client test -- --run test/pdk-board.test.ts test/play-area-size.test.ts test/card-hand-interaction.test.ts test/asset-budget.test.ts test/board-full-bleed.test.ts test/ui-tokens.test.ts test/ddz-board-shell.test.ts test/ddz2-board.test.ts test/seat-layout.test.ts test/table-bid-ui.test.ts test/table-hud.test.ts
corepack pnpm -C apps/client run lint
corepack pnpm -C apps/client run build:h5
node scripts/verify-asset-paths.mjs
node scripts/gen-card-assets-2x.mjs --check
corepack pnpm -C apps/client test
```
Expected: 定向全绿、vue-tsc/build/verify-asset-paths 通过；`gen-card-assets-2x.mjs --check` 输出 skipped=55/逻辑字节合格；全量除既有无关 `test/app-endpoint.test.ts` 外全绿（如实记录）。

- [ ] **Step 3: 真浏览器 pdk4（环境允许时）**（未执行：本机无 9 容器真栈）

Run: `node scripts/browser-e2e.mjs --scenario pdk4`
Expected: 有真栈时通过；否则如实记录未执行（本机无 9 容器真栈）。

- [x] **Step 4: 更新计划/审查记录并提交文档**

勾选本计划步骤；把独立代码审查结论与 Minor 登记写入本计划；执行：
```bash
git add docs/superpowers/specs/2026-12-27-pdk4-mid-layout-card2x-base-score-design.md docs/superpowers/plans/2026-12-27-pdk4-mid-layout-card2x-base-score.md
git commit -m "docs: 更新 4 人三列出牌/2x 素材/底分去重计划与审查记录" -m "Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```
确认 `git status --short` 干净。

- [x] **Step 5: 交付报告**

报告变更行为、验证证据、提交 SHA、未推送/未部署、已知边界（2x 为重采样非真重绘、e2e 是否执行、座位去底分后的视觉位移）。


## 计划审查记录（2026-12-27）

**独立计划对抗审查**：结论「需修订」，无阻断、6 高、若干低；已全部修订：

| 级别 | 问题 | 处置 |
|---|---|---|
| 高 | `du -k` 块占用（572KiB）与素材闸逻辑字节（410.97KiB）口径不同会假红 | 脚本/计划改为 `statSync().size` 逻辑求和（含 manifest）并内置 `400*1024 < total <= 500*1024` 断言；删除 `du` 验收 |
| 高 | skip 仅认「恰为目标尺寸」，与不破坏 ≥160×208 原图承诺矛盾；spec §6 残留旧描述 | D5/§4.3 改为 `>=目标宽高 + 比例容差1% + RGBA8` 即 skip；缺失/非 PNG/坏 IHDR fail-fast；§6 同步 |
| 高 | play4 清零闸只扫 uni/PdkBoard，Card/Hand/PlayArea/测试可能残留且假绿 | 增加全仓 `src/**`（剥注释）play4 标识零命中断言；显式删除 play-area-size/card-hand-interaction 的 play4 用例/类型 |
| 高 | 布局源码断言缺 grid-row 删除、top justify、body/stage 结构判别 | 增加 `boardCode` 无 `grid-row`、top `justify-content:space-between`/height、side right flex-end/align、body 直接子节点仅 stage、空白宽容匹配 |
| 高 | e2e 只查 topTimer，非对家回合恒真 | 查询全部 `.pdk__four-timer .turn-timer`，断言每个存在时钟 bottom ≤ stage.top+1 且存在时钟时数量≥1 |
| 高 | 结构断言措辞（body 直接子节点/左座 class）与模板不符 | 明确 body 直接子节点仅 `.pdk__four-stage`、stage 下 3 槽；左座用 `.pdk__four-side--left .pdk__seat` |
| 低 | 备份流程含糊、ROOT/校验细节、幂等自动化、注释清单、夹具、verify-asset-paths、下界余量 | 恢复用 `git restore`；`import.meta.url` 定位 ROOT + `--check` 模式；补齐注释/文档清单、金币场互异余额具体断言、verify-asset-paths 与文档提交命令；逻辑字节口径与禁止降级量化写入约束 |


## 代码审查记录（2026-12-27）

- 独立代码审查范围：`ce4f93e..HEAD`（实现提交 `807a487`、`de436f9`、`5c28b34`，修复 `825ac41`）。
- **Critical / Important**：无 Critical；**1 条 Important 已修复**：金币场余额断言原来用「排序后的集合比较」，不验证座位归属；已改为按座位锚点精确断言（PDK 2/3/4 人 `.pdk__two-opp` / `.pdk__seat:not(--right)` / `.seat--right` / `.pdk__four-side--left` / `.pdk__seat--top` / `.pdk__four-side--right` / `.pdk__me-info`；DDZ 3 人 `.table__seat` / `.table__seat--right` / `.table__me-info`），`pdk-board`/`ddz-board-shell` 37 passed。
- **Minor（登记，未在本片处理）**：
  1. 部分注释/文档同步不完整：`uni.scss:278-280` 同段仍有 1x/2x 灰线矛盾、`Card.vue:194,281` 仍写 1px 灰线、`PdkBoard.vue:8,982` 与测试名仍写「紧凑环绕/中央底分」、`scoring-traces.ts:12` / `table-bid-ui.test.ts:368` / `Seat.vue:63-69` 仍写旧免费场底分占位措辞；
  2. 测试中保留 `play4` 字面量仅用于负向断言/源码闸正则（`src/**` 剥注释后零命中）；
  3. `gen-card-assets-2x.mjs` 恢复指引在本提交后 `git restore` 会回到 2x（应为 1x 历史提交）；`readIhdr` 未校验 offset 12..15 为 `IHDR`；
  4. `asset-budget.test.ts` 新增 `⑤` 插在 `④` 前且与既有 `⑤ 音效资产` 重号，文件头仍写「四条」；
  5. 计划勾选与措辞已在本记录一起修正（3 人金币场 `.seat__coin-value` 共 3 处）。
- **验证**：定向 12 文件 **167 passed**；修复后 `pdk-board`/`ddz-board-shell` 37 passed；全量客户端 **179 files / 2494 tests passed + 2 skipped**，唯一失败套件 `test/app-endpoint.test.ts` 为既有 `SyntaxError`；`vue-tsc`、`build:h5`、`verify-asset-paths`、`gen-card-assets-2x.mjs --check`（skipped=55 / 410.25KiB）全部通过；2x 生成两次 sha256 一致；真浏览器 pdk4 未执行（本机无真栈）。
