# 实现计划：推倒胡字牌真牌面素材补齐

> 日期：2026-12-18 ｜ spec：`docs/superpowers/specs/2026-12-18-tdh-honor-tile-assets-design.md`
> 源图集：`D:/Code/babykylin_scmj/client/assets/resources/textures`（用户已补齐）

## Global Constraints

- 只改客户端素材/展示与测试、切图脚本、素材溯源文档；不动协议/服务端/布局逻辑。
- 字牌文件名：`feng-1..4.png`（东南西北，s=3 r=1..4）、`jian-1..3.png`（中发白，s=4 r=1..3），4 方向共 28 张。
- `left/` 既有 `*-z.png` 历史文件不动。
- 提交信息末尾：`Co-Authored-By: Claude Code <noreply@anthropic.com>`。
- 验证：定向客户端测试 → `npm -C apps/client test`、`npm -C apps/client run lint`（本机无 pnpm）；
  `node scripts/verify-admin-static.mjs` 不需要重跑（未改 admin）。

## Task 1：切图脚本 + 素材生成 + 溯源

**Files**：
- 改 `scripts/extract-mahjong-tiles.mjs`：
  - 保留 `KEEP_RE`/`SUIT_MAP`；新增
    `HONOR_MAP = { wind_east:['feng',1], wind_south:['feng',2], wind_west:['feng',3], wind_north:['feng',4], red:['jian',1], green:['jian',2], white:['jian',3] }`
    与匹配 `^[MBLR]_(wind_east|wind_south|wind_west|wind_north|red|green|white)\.png$`。
  - 循环中先匹配数牌，再匹配字牌，其余跳过；输出 `feng/r`、`jian/r`。
- 运行 `node scripts/extract-mahjong-tiles.mjs` 生成 4 方向 28 张字牌 PNG；**重切会覆写既有 112 数牌+4 牌背+
  mjroom**，跑完 `git status` 核对仅新增 28 张 commit（既有文件若字节变化需查明原因）。
- 视觉抽查：用 Read 查看 `my/feng-1.png`、`my/jian-1.png`、`top/feng-1.png`、`top/jian-1.png`、
  `left/feng-2.png`、`left/jian-2.png`、`right/feng-4.png`、`right/jian-3.png`（四方向 × 风/箭）。
- 改 `THIRD-PARTY-NOTICES.md`：牌面说明补风/箭，标题去「四川麻将」措辞。
- 提交：`feat(client): 补齐推倒胡字牌真牌面素材（东南西北中发白）`（脚本 + 28 PNG + notices）。

## Task 2：MahjongTile 真牌图 + 测试 + 预算闸

**Files**：
- 改 `apps/client/src/components/table/mahjong/MahjongTile.vue`：
  - 引入 `isTile`（protocol）；`SUIT_FILES = ['wan','tong','tiao','feng','jian']`。
  - 删除 `showHonor`、honor `<view>/<text>` 模板与 `.mj-tile--honor*` 样式；统一 `<image>`。
  - `isBack = back || !tile || !isTile(tile)`；`src = base + dir + (isBack ? 'back.png' : `${SUIT_FILES[s]}-${r}.png`)`；
    image class `mj-tile--back: isBack`；label：`if (isBack) return '牌背'`，否则沿用现有中文 label。
- 改 `apps/client/test/mahjong-tdh-client.test.ts`：表驱动 7 字牌（含方向）断言 `image` src 与 aria-label，
  删文字牌面断言并改测试名；非法牌 `t(3,5)`/`t(4,0)` 回落 `back.png` + `mj-tile--back` + aria-label '牌背'。
- 增 `apps/client/test/mahjong-tile-assets.test.ts`：复用 `./helpers/source-scan` 的 `SRC_ROOT`（jsdom 下不可用
  `import.meta.url`）；四方向 ×（wan/tong/tiao 1..9 + feng 1..4 + jian 1..3 + back）= 140 文件存在且
  size > 1024 B；每方向过滤 `^(feng|jian)-\d+\.png$` 恰 7 张（含 left 历史 `*-z.png` 不计入）；
  28 张字牌 SHA-256 互异。
- 改 `apps/client/test/asset-budget.test.ts`：`BUDGET_KIB` 增 `'table/mahjong'`（实测后定额：实测值 + 约 15–20%
  余量，并加下界自证 > 现有数牌体积，含 left 历史 6 文件）；`BUDGET_DIRS` 增
  `'table/mahjong': join(TABLE_STATIC, 'mahjong')`，条目数自证 6→7。
- 同步更新 `apps/client/src/static/ASSETS.md` §3 预算表/清单：新增麻将牌面行（234? 按实测文件数/体积；
  含四方向 34 种牌面+牌背+left 历史文件），并更新 table 分包内容描述。

**TDD 步骤**：
1. 先写/改测试（`mahjong-tdh-client.test.ts` 新断言 + `mahjong-tile-assets.test.ts` + budget 项）：
   - Task 1 切图前跑 `mahjong-tile-assets.test.ts` → 红（缺 28 文件）；同时新 MahjongTile 断言红（仍为文字）。
2. 执行 Task 1 切图 + 再审 `MahjongTile.vue` 实现 → 相关测试绿。
3. 跑 `npm -C apps/client test`（全量）与 `npm -C apps/client run lint`。
4. 提交（两 commit：①脚本+28 PNG+notices；②MahjongTile+测试+budget+ASSETS.md）。

## Task 3：代码审查 + 收尾

- 独立 subagent 审 diff（<=12 工具调用，输出 <=300 字）；Critical/Important 修复并补测，记录进 spec。
- 全量相关验证通过；`git status` 仅剩既有 `AGENTS.md`（不提交）。
- `git push origin dev`；按 handoff §5 取临时 token 部署测试服（`dev-<7sha>`）。

## 计划审查记录

独立 reviewer（2026-12-18）结论与处置：

- **Important**
  1. label 未按 isBack 回落 → 已采纳：`if (isBack) return '牌背'`，测试补非法牌 aria-label。
  2. 重切会覆写既有素材 → 已采纳：跑完 `git status` 核对仅新增 28 张再提交。
  3. 新资产测试需复用 `helpers/source-scan` 的 `SRC_ROOT` → 已采纳（jsdom 下 `import.meta.url` 陷阱）。
  4. ASSETS.md 必须同步预算/清单 → 已采纳列为必改文件。
- **Minor**
  5. 预算实测后定额并加下界自证；视觉抽查补 my/jian-1、top/feng-1；字牌加字节阈值（>1024B）；
     测试名去「文字牌面」→ 均已写入计划。
- 另：本机无 pnpm，验证命令改为 `npm -C apps/client ...`。
