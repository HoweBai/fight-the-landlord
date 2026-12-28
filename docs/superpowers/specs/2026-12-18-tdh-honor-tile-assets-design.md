# 设计：推倒胡字牌真牌面素材补齐

> 日期：2026-12-18 ｜ 状态：待对抗审查

## 1. 背景与现状

- 推倒胡 136 张牌含 34 种牌型：万/筒/条 27 种 + 风（东/南/西/北）+ 箭（中/发/白）。
- 协议/牌堆/中文 label 已完整支持 34 种；但客户端牌面图片素材
  `apps/client/src/pages/table/static/mahjong/{my,top,left,right}/` 只有 27 张数牌 + `back.png`。
- 现状 `MahjongTile.vue` 用 `showHonor` 文字牌面兜底（`.mj-tile--honor`）：能用但非真牌图，
  且 `top` 不倒置、`left/right` 文字不转向，与数牌真图不一致。
- 用户已补齐幼麟棋牌素材源目录（`D:/Code/babykylin_scmj/client/assets/resources/textures`），
  四方向 plist 均含字牌 frame（已核对 my 预览图）：
  - `*_wind_east/south/west/north.png` = 东南西北
  - `*_red.png` = 中、`*_green.png` = 发、`*_white.png` = 白
  - 花牌（spring/summer/autumn/winter/plum/orchid/chrysanthemum/bamboo 无数字）继续跳过。

## 2. 范围

**做**：更新切图脚本补切 7 种字牌 × 4 方向 = 28 张 PNG；`MahjongTile` 全部 34 种走真牌图；
更新/新增客户端测试；更新素材溯源说明；部署测试服。
**不做**：不动协议/规则/服务端；不补花牌（推倒胡 136 张无花牌）；不改数牌素材；不改布局/动画逻辑。

## 3. 决策表

| # | 决策 | 理由 |
|---|---|---|
| D1 | 字牌文件名对齐协议编码：风 `feng-1..4.png`（东南西北）、箭 `jian-1..3.png`（中发白） | 与 `Tile{s,r}`（s=3 r1..4 / s=4 r1..3）一一对应，映射零歧义 |
| D2 | `extract-mahjong-tiles.mjs`：保留数牌 `KEEP_RE`，新增字牌正则与 `HONOR_MAP`（wind_east→feng-1 … red→jian-1, green→jian-2, white→jian-3），输出 4 方向共 136 牌面 + 4 牌背 | 沿用同一图集/切图/旋转还原逻辑，可重复生成 |
| D3 | `MahjongTile.vue`：删除 `showHonor` 文字分支与 `.mj-tile--honor` 相关样式/模板；`SUIT_FILES = ['wan','tong','tiao','feng','jian']`；合法牌（`isTile(tile)`）走 `<image>`；牌背/非法牌（`back`、无 tile、`!isTile`）统一走 `back.png` 并带 `mj-tile--back` 类；`aria-label`/文本 label 不变 | 四方向真牌图均为预旋转素材，直接沿用现有方向尺寸规则；防越界 s/r 拼出缺图 |
| D4 | 测试：更新 `mahjong-tdh-client.test.ts` 为表驱动覆盖 7 种字牌映射与方向、`image` 断言、越界 `t(3,5)/t(4,0)` 回落 `back`；新增 `mahjong-tile-assets.test.ts` 静态门禁：四方向 × 34 种 PNG 存在且非空，过滤 `^(feng\|jian)-\d+\.png$` 后每方向恰 7 张且 28 张字牌 SHA-256 互异 | 防漏切/空文件/错拷同一文件 |
| D5 | 素材溯源：`THIRD-PARTY-NOTICES.md` 牌面说明补「风/箭（东南西北中发白）」，小节标题去「四川」专属措辞；授权状态不变 | 与既有同源素材记录一致 |
| D6 | 视觉抽查：切完后用 Read 检查 `my/top` 与 `left/right` 的字牌图（风/箭各至少 1 张），确认朝向/内容正确 | 旋转还原方向错误肉眼可辨，防素材假绿 |
| D7 | 把 `pages/table/static/mahjong` 纳入 `asset-budget.test.ts` 预算项 `table/mahjong`（实测 1043 KiB 逻辑字节，预算 ≤1250 KiB，约 +20%） | 新增 28 张后素材体积有机械上限 |

## 4. 错误处理与边界

- 源目录缺失：脚本保留现有 `existsSync(SRC)` 报错退出；缺方向 plist 跳过并警告。
- 运行期非法牌（s/r 越界）：`MahjongTile` 仍回落 `back.png`（不崩）。
- `left/` 目录既有 6 个 `*z.png` 历史文件不在本片范围（不动、不纳入门禁枚举）；门禁按
  `^(feng|jian)-\d+\.png$` 过滤后断言字牌恰 7 张，必需文件存在且非空。
- 测试断言 `image` 渲染时兼容 uni-app `<image>` 转 DOM 后的 `src` 属性模式（沿用现有测试写法）。

## 5. 测试判据

- `apps/client/test/mahjong-tile-assets.test.ts`：4 方向 ×（27 数牌 + 7 字牌 + back）= 140 个文件存在、
  大小 > 0；每方向过滤 `^(feng|jian)-\d+\.png$` 恰 7 张；28 张字牌 SHA-256 互异。
- `apps/client/test/mahjong-tdh-client.test.ts`：表驱动验证 7 种字牌的 `src` 文件名/方向与 `aria-label`，
  且为 `image` 元素；非法牌 `t(3,5)`/`t(4,0)` 回落 `back.png` 且带 `mj-tile--back`。
- `asset-budget.test.ts` 新增 `table/mahjong` 预算项并实测通过。
- `pnpm -C apps/client test`、`pnpm -C apps/client run lint` 通过；如客户端测试过重可先定向跑
  相关测试再全量。
- 视觉抽查切出的字牌 PNG 内容/朝向正确（`my/top` + `left/right` 各覆盖风与箭）。

## 6. 涉及文件

- 改：`scripts/extract-mahjong-tiles.mjs`、`apps/client/src/components/table/mahjong/MahjongTile.vue`、
  `apps/client/test/mahjong-tdh-client.test.ts`、`THIRD-PARTY-NOTICES.md`
- 增：`apps/client/src/pages/table/static/mahjong/{my,top,left,right}/feng-{1..4}.png`、
  `.../jian-{1..3}.png`（28 张）、`apps/client/test/mahjong-tile-assets.test.ts`、本 spec、plan。

## 7. 设计对抗审查记录

独立 reviewer（2026-12-18）结论与处置：

- **Critical**
  1. D3 拼路径对越界 s/r 会产出缺图且无 back 类 → 已采纳：合法牌统一 `isTile` 判定，非法/牌背走
     `back.png` + `mj-tile--back`；测试补 `t(3,5)/t(4,0)`。
- **Important**
  2. §4「字牌文件名集合精确」与 left 历史 `*z.png` 矛盾 → 已采纳：按字牌正则过滤后精确比 7 张。
  3. 四 plist 已核 7 字牌 frame 齐全；每方向只抽查 1 张不足 → 已采纳：left/right 各覆盖风+箭，my/top 亦查。
  4. `static/mahjong` 无预算闸 → 已采纳：新增 D7 `table/mahjong` 预算项（更新预算条目数自证断言）。
- **Minor**
  5. 测试表驱动覆盖 7 映射并删文字断言；资产门禁加哈希互异；溯源措辞更新 → 已采纳写入 D4/D5/§5。

## 8. 代码审查记录（2026-12-18）

独立 reviewer 审 `2a84301..41c054e`：**无 Critical**；1 Important / 3 Minor 均已修复：

- Important：预算/文档「实测 1224 KiB」混淆了 `du` 块占用与逻辑字节（门禁实测 1043 KiB）→ 预算改 1250 KiB，
  注释与 ASSETS.md 改为 1043 KiB。
- Minor：切图脚本跳过日志「字牌花牌等」→「花牌等」；文档/测试注释历史文件 `*-z.png` → `*z.png`；
  资产门禁补 PNG 魔数校验。
- 已核无问题：`MahjongTile` 越界回落、7 映射与四方向尺寸、无 honor 样式残留依赖、切图脚本无删除且既有
  116 文件字节未变、`dirSizeKiB` 递归修复无回归、THIRD-PARTY 一致。
