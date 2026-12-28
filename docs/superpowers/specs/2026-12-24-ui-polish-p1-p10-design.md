# UI 细节完善 P1–P10（图标补全 / 控件统一 / 空态 / 背景与材质 / 头像 / 真浏览器走查）

- 日期：2026-12-24
- 状态：已实现（设计 / 计划 / 代码审查与全量验证已处置；见 §8）
- 基线：`dev` @ `dba93ef`（本地领先 `origin/dev` 1 个圆金币修复提交 `dba93ef`，本次一并推送）
- 关联：`docs/superpowers/specs/2026-12-23-ui-icon-set-design.md`、
  `apps/client/src/static/ASSETS.md`、`docs/superpowers/plans/deviation-ledger.md`

## 1. 背景与问题

2026-12-23 图标片（P0–P2）与圆金币修复（`dba93ef`）完成后，用户列出 10 项剩余细节并确认全部执行：

| # | 项 | 现状 |
|---|---|---|
| 1 | 场次切换按钮图标 | 大厅「免费场 / 金币场」分段按钮纯文字（`lobby__session`），`coin.png` 已有但未用 |
| 2 | 剩余 emoji / 文字符号 | `game.vue` 等待提示 `⏳`、记牌器免费 `🎉`；`MahjongSettlement` `🔒 结算中…`；`MahjongBoard` 听牌提示 `✓/⚠` 与规则关闭 `×`；`lobby` 规则信息入口 `i` |
| 3 | 返回 / 关闭控件不统一 | 钱包/充值/提现/历史「返回」、规则弹层「关闭」为纯文字；麻将桌返回 `‹`、麻将规则关闭 `×`、记牌器关闭 `×` 为字符；NoticeStack 为 CSS 画叉；MoreMenu 用 `close_btn.png` |
| 4 | 钱包入口与空态/断网 | 充值/提现入口卡无图标；钱包记录空态、历史空态、大厅空态、连接死态缺插画/图标 |
| 5 | 麻将结算番型图标覆盖 | 仅 10 个番型有图标；`带幺九 / 清对 / 将对 / 金钩钓 / 杠上炮 / 断幺九 / 每杠 / 十八罗汉 / 天胡 / 地胡`（均在 protocol `MAHJONG_FAN_INFO`）仍只有文字 |
| 6 | 底图与 logo | `bg.png` / `bg_table.png` 仅 960×640（2× 设计尺寸应为 2668×1500），且为亮青蓝泡泡图，与夜间蓝金 UI 不搭；logo 为 384×192 旧图（含「欢乐」字样） |
| 7 | 面板材质 | 大厅/登录/钱包/历史面板为纯半透明色块，缺轻量纹理层次 |
| 8 | 金币场档位卡语义 | 档位卡右下角水印统一为 5 色宝石，金币场无货币语义 |
| 9 | 玩家头像 | `default.png` 是黄色豆形卡通，大厅/玩法页/座位/麻将座位统一使用；服务端不下发头像 URL |
| 10 | 真浏览器走查 | 之前仅做联系表 + 产物清单，未做真浏览器页面走查 |

**预算基线（2026-12-24 实测）**：主包 `static/ui` 32 文件 754.5 KiB / 预算 768 KiB；
牌桌 `table/ui` 16 文件 356.1 KiB / 预算 400 KiB。本片删除 `bg.png`（328.6 KiB）、旧 `logo.png`
（119.9 KiB）、`bg_table.png`（328.6 KiB）、`default.png`（14.0 KiB）并换入压缩的新图和少量小图标，
预算余量反而扩大（见 D21）。

## 2. 范围

### 做（对应 1–10）

1. **场次图标**：新增 `session-free.png`；金币场复用 `coin.png`；分段按钮与单场次静态标识都带图标。
2. **字符图标替换**：新增 `icon-hourglass.png`、`icon-lock.png`、`icon-sparkle.png`、`icon-info.png`；
   麻将听牌 `icon-check.png` / `icon-warn.png` 放牌桌分包；对应 6 处模板改 `<image>`，文案文字保留。
3. **返回/关闭统一**：
   - 返回：`wallet.vue` / `wallet/recharge.vue` / `wallet/withdraw.vue` / `history.vue` 的「返回」按钮前加
     `back_arrow.png`（保留文本节点）；`MahjongBoard.vue` 的 `‹` 换 `back_arrow.png` 图标；
   - 关闭：新增 `icon-close.png`。文字「关闭」按钮（`GameRuleDialog`、`wallet__return-dismiss`、
     `lobby__menu-close`、`lobby__relief-close`、`game__friends-close`）前置 `icon-close.png`；
     纯图标 `×`（`MahjongBoard` 规则关闭、`game__cardcounter-close`）换 `icon-close.png`；
     NoticeStack 的 CSS 叉保持不动（已是图标）；MoreMenu 的 `close_btn.png` 保持（大号彩色关闭钮）
     —— 两者列为有意例外。
4. **钱包入口与空态**：新增 `wallet-recharge.png` / `wallet-withdraw.png` / `empty-state.png` /
   `icon-offline.png`；充值/提现入口卡加图标；钱包记录空态、历史空态、大厅玩法空态加 `empty-state.png`
   小插画；`ConnectionOverlay` 死态面板加 `icon-offline.png`。
5. **番型图标补 10 张**：`settle-{daiyaojiu,qingdui,jiangdui,jingoudiao,gangshangpao,duanyaojiu,meigang,shibaluohan,tianhu,dihu}.png`，
   接入 `FAN_ICON_FILES` 并补测试。
6. **底图与 logo**：`bg.png` → `bg.jpg`（2668×1500，深蓝夜空 + 月光 + 星点 + 金尘 + 底部云层，
   项目原创矢量绘制）；`bg_table.png` → `bg_table.jpg`（2668×1500，更深牌桌夜空 + 暗纹牌花 + 中心柔光）；
   旧 `logo.png` → 新 `logo.png`（768×384 透明底，「优比棋牌 / UBI POKER」金渐变描边字标，项目原创，
   去掉旧图「欢乐」字样）。生成脚本 `scripts/gen-ui-art.mjs`。
7. **面板纹理**：新增 `texture-panel.png`（128×128 无缝暗纹 tile）＋ `uni.scss` 新槽 `$ftl-art-panel-texture`；
   应用于大厅两栏面板、登录面板、钱包面板、历史面板（CSS `background-image`，`repeat`）。
8. **金币场档位卡语义**：`store.roomMode === 'gold'` 时档位卡水印改用 `coin.png`；免费场仍用 tone 宝石。
   新增 `coinIconSrc()` helper（同时用于 `PlayerChip`）。
9. **头像**：新增纯函数 `src/game/avatar.ts`（昵称 → 确定性 tone 0–5 + 首字），用「渐变底 + 首字」
   替换 `default.png`（`PlayerChip`、`Seat` identity 模式、`MahjongSeatChip`）；删除 `default.png`。
   真实上传头像仍需服务端协议，列为已知边界。
10. **真浏览器走查**：实现完成后推送 `dev` 并部署测试服（`dev-<sha>`），用本机 Chrome headless（CDP）
    走登录 → 大厅 →（如可行）牌桌，截图检查新图标/底图/面板/头像与金币场档位水印；结果记录在案。

### 不做（YAGNI）

- 不改 `packages/protocol` / 服务端 / robot / config / admin / conformance；不新增上传头像协议字段。
- 不改牌局逻辑、数值展示、结算语义、任何按钮文案（保留文本锚点与 `aria-label`）。
- 不改布局结构与尺寸令牌；不重做麻将红金皮肤与牌桌几何。
- 不替换 `MoreMenu` 的 `close_btn.png` 与 `NoticeStack` 的 CSS 叉（有意例外，见 D6）。
- 不把非生成素材（牌面/麻将牌/头像角色图/既有 `btn*.png`/`panel-*.png` 等）纳入改动。
- 不做真机（Android APK）走查；真浏览器走查以桌面 Chrome headless 为限并如实记录。
- 不引入新的 npm 依赖（素材生成用已有 `@napi-rs/canvas` 与 `node:zlib`）。

## 3. 决策表

| # | 决策 | 结论 |
|---|---|---|
| D1 | 生成方式 | 扩展现有 `scripts/gen-ui-icons.mjs` 生成所有小图标/纹理/空态插画（沿用 SVG → canvas → 通道量化 → 自写 PNG 编码）；新增 `scripts/gen-ui-art.mjs` 生成 `bg.jpg` / `bg_table.jpg`（2668×1500 JPEG，canvas `toBuffer('image/jpeg', quality)` 调质量压体积）与新 `logo.png`（768×384 RGBA PNG，系统字体渲染 — 生成物入库，脚本仅本机复现用）。所有产物项目原创、无第三方素材；图标不画字（logo 品牌字标除外，为既有品牌元素重绘）。 |
| D2 | 新素材清单（主包） | `session-free.png` 56×56；`icon-hourglass.png` 56×56；`icon-sparkle.png` 56×56；`icon-info.png` 40×40；`icon-close.png` 56×56；`icon-lock.png` 48×48；`icon-offline.png` 96×96；`empty-state.png` 192×192；`wallet-recharge.png` 64×64；`wallet-withdraw.png` 64×64；`texture-panel.png` 128×128；`bg.jpg` 2668×1500；替换 `logo.png` 768×384；删除 `bg.png`、`default.png`。 |
| D3 | 新素材清单（牌桌分包） | `pages/table/static/ui/icons/icon-check.png` 48×48、`icon-warn.png` 48×48；10 张新 `settle-*.png` 56×56；`pages/table/static/ui/bg_table.jpg` 2668×1500；删除 `bg_table.png`。 |
| D4 | 清单与映射 | `src/game/ui-icons.json`：`main` 27 项（原 16 + 11 新 PNG：`session-free`、`icon-{hourglass,sparkle,info,close,lock,offline}`、`empty-state`、`wallet-{recharge,withdraw}`、`texture-panel`；语义 = 主包 `static/ui/` 需产物校验的清单），`tableIcons` 26 项（原 14 + `HINT_ICON_FILES` 的 `icon-{check,warn}` + 10 新 settle）。`ui-icons.ts` 新增 `HINT_ICON_FILES = { check: 'icon-check.png', warn: 'icon-warn.png' }` 与 `hintIconSrc(kind: string)`（走 `tableAsset('ui/icons/...')`，未知返回 `''`），并纳入 `ui-icons.test.ts` 的「映射并集 == tableIcons」等式（`MORE_MENU ∪ FAN ∪ HU_TYPE ∪ HINT` = 26）。`ui-icons.test.ts`：精确集合正则扩到 `mode-/family-/level-emblem-/coin/session-/icon-/empty-/wallet-/texture-` 前缀；尺寸改为**逐文件尺寸表**（所有新素材均为正方形，见 D2/D3：session-free/icon-hourglass/icon-sparkle/icon-close 56、icon-info 40、icon-lock 48、icon-offline 96、empty-state 192、wallet-* 64、texture-panel 128、icon-check/icon-warn 48、settle-* 56），不再按前缀猜尺寸。`texture-panel.png` 整幅不透明，四角透明检查显式登记为不透明素材例外（其余仍检查四角 alpha=0）。`bg.jpg`/`bg_table.jpg`/`logo.png` 不在图标清单，在 `verify-asset-paths.mjs` 增加「核心 UI 素材」固定检查清单（dist 存在）与在 `backdrop.test.ts` 增加源盘存在性断言（含新文件名）。⚠️ 不要在其他 `src/**` 文件写 `/static/ui/bg.jpg`、`/static/ui/bg_table.jpg` 字面量（`landscape-canvas.test.ts` R713 补强要求该字面量只出现在 `LandscapeStage.vue`）。 |
| D5 | 场次图标 | `ui-icons.ts` 增加 `SESSION_ICON_FILES = { random: 'session-free.png', gold: 'coin.png' }` 与 `sessionIconSrc(mode: string)`（`hasKey` 守卫，未知返回 `''`；参数用 `string` 以便测试非法键）。`lobby.vue` 分段按钮内加 `<image class="lobby__session-icon">` + 文本；单场次静态分支由 `<text>` 改为 `<view>`（image + `<text class="lobby__session-label">`），文本内容不变（`flat(text())` 仍为「免费场/金币场」）。`.lobby__session { gap: $ftl-space-3; }`，图标 28×28。 |
| D6 | 字符图标替换 | 所有 `<image>` 显式给 CSS 宽高（uni-app 无宽高默认 320×240 会撑爆紧凑行），并加源码级样式断言：① `game.vue` 等待提示 `<text>⏳</text>` → `<image class="game__waitprompt-icon" src="/static/ui/icon-hourglass.png" mode="aspectFit" aria-hidden="true" />`（**32×32**）；② 记牌器免费 `🎉 金币场免费使用` → `<view v-if="ccFree" class="game__cardcounter-line game__cardcounter-line--free"><image class="game__cardcounter-free-icon" src="/static/ui/icon-sparkle.png" aria-hidden="true" /><text>金币场免费使用</text></view>`（icon **24×24**，CSS flex 居中 gap 6px）；③ `MahjongSettlement` `goldCell` 去掉 `🔒` 前缀（返回 `结算中…`），新增 `goldCellLocked(): boolean`（`store.settlementBalances === null && goldFrozen.value`），模板 `.mj-settlement__gold` 改 `<view>`（`display:flex; align-items:center; justify-content:flex-end; gap:4px;` **保持与表头右对齐**），仅锁定态前置 `<image class="mj-settlement__gold-lock" src="/static/ui/icon-lock.png" aria-hidden="true" />`（**20×20**，锁定态容器加 `aria-label="结算中"`，其余态不设）；④ `MahjongBoard` 听牌提示 `<text>` 改 `<view class="mj__hand-hint-popup__result ...">` 含 `<image class="mj__hand-hint-popup__result-icon" :src="hintIconSrc(handHintAffected.stillSafe ? 'check' : 'warn')" .../>`（**22×22**，`hintIconSrc` 定义在 `src/game/ui-icons.ts` 走 `tableAsset('ui/icons/...')`）+ `<text>`（安全文案 `仍能听牌`、警示 `可能影响听牌`，**去掉 ✓/⚠ 前缀**）；⑤ `lobby` `.lobby__mode-info-char` 的 `i` → `<image class="lobby__mode-info-icon" src="/static/ui/icon-info.png" mode="aspectFit" aria-hidden="true" />`（**20×20**，在既有 32px 圆内）；⑥ 测试断言无 emoji、图标 src 正确、去前缀后的文案保留。 |
| D7 | 返回/关闭控件 | 图标统一走 `<image src="/static/ui/back_arrow.png">` / `<image src="/static/ui/icon-close.png">`，全部显式 CSS 宽高（源码断言）。返回按钮（wallet/recharge/withdraw/history）加 `<image class="<prefix>__back-icon">`（**24×24**）在文本前，保留文本节点；`MahjongBoard` `.mj__back` 的 `‹` → `<image class="mj__back-icon" src="/static/ui/back_arrow.png" aria-hidden="true">`（**26×26**，保留 `aria-label="返回大厅"`）。关闭：`GameRuleDialog .rule-close`、`wallet__return-dismiss`、`lobby__menu-close`、`lobby__relief-close`、`game__friends-close` 在「关闭」前加 `<image class="…-close-icon" src="/static/ui/icon-close.png" aria-hidden="true">`（**22×22**，`wallet__return-dismiss` 为 **20×20**）；`MahjongBoard .mj__rules-close` 与 `game .game__cardcounter-close` 的 `×` 换 `icon-close.png`（**24×24**，`aria-hidden` + 保留/新增 `aria-label="关闭"`）。样式仅加 `gap` 与图标尺寸，不改布局骨架。 |
| D8 | 钱包入口图标 | `.wallet__entry--recharge` / `wallet-withdraw-entry` 卡内标题前加 `<image class="wallet__entry-icon" src="/static/ui/wallet-{recharge,withdraw}.png" aria-hidden="true">`（**32×32**）；`.wallet__entry` 保留竖排布局，在标题行包一层 `<view class="wallet__entry-head">`（flex 行 + gap 8px）容纳图标与标题。 |
| D9 | 空态与断网 | 新增 `.empty-state` 类（或各页局部 `…__empty-art`）。钱包记录空态：`v-else-if="!lists[activeTab].error"` 分支改 `<view class="wallet__muted wallet__empty"><image class="wallet__empty-art" src="/static/ui/empty-state.png" mode="aspectFit" /><text>暂无记录</text></view>`（保留 `.wallet__muted` 类与文本）；历史空态同样在 `.history__empty` 上包一层 view 含 art+text（`.text()` 仍「还没有对局记录」）；大厅玩法空态 `.lobby__modes-empty` 加 art（文本不变）。连接死态 `ConnectionOverlay` 面板最上方加 `<image class="connection-overlay__icon" src="/static/ui/icon-offline.png" ... aria-hidden>`（48×48）。加载中/失败态不加插画（避免误导）。 |
| D10 | 番型图标 10 张 | `FAN_ICON_FILES` 新增：`带幺九→settle-daiyaojiu.png`、`清对→settle-qingdui.png`、`将对→settle-jiangdui.png`、`金钩钓→settle-jingoudiao.png`、`杠上炮→settle-gangshangpao.png`、`断幺九→settle-duanyaojiu.png`、`每杠→settle-meigang.png`、`十八罗汉→settle-shibaluohan.png`、`天胡→settle-tianhu.png`、`地胡→settle-dihu.png`。别名保持现状（碰碰胡→对对胡、龙七对等→七对、根（每组）→根、杠上开花→杠上花、海底捞月→海底）。10 个键均在 protocol `MAHJONG_FAN_INFO` 内，漂移测试通过；测试补真实 payload 形态（如 `清对+2`、`十八罗汉+64`、`天胡+32`）。 |
| D11 | 底图替换 | `LandscapeStage.vue`：`default: assetUrl('/static/ui/bg.jpg')`、`table: tableAsset('ui/bg_table.jpg')`。`backdrop.test.ts` 期望改为 `bg.jpg` / `bg_table.jpg`；新增源盘存在性断言（`SRC_ROOT/static/ui/bg.jpg`、`SRC_ROOT/pages/table/static/ui/bg_table.jpg`、`SRC_ROOT/static/ui/logo.png`）。`landscape-canvas.test.ts` 的合成样本与注释里的 `bg.png` 字样同步更新（只在说明/样本处，真实断言基于映射表动态读取）。`verify-asset-paths.mjs` 增加「核心 UI 素材」清单（`static/ui/bg.jpg`、`static/ui/logo.png`、`pages/table/static/ui/bg_table.jpg`）产物存在校验。`bg.png` / `bg_table.png` 删除；`ASSETS.md` 更新。 |
| D12 | 新底图视觉 | 默认底图：深蓝夜空渐变（`#0b2545 → #143a68 → #1d4f8c` 同族）+ 右上柔和月光光晕 + 大小星点 + 底部多层云/波浪剪影（深蓝层次）+ 少量金色光点；对比度保持低饱和，保证半透明面板上文字可读。牌桌底图：更深（中心径向暗角）+ 菱形暗纹/同心圆/花色菱形装饰 + 顶部微光。**格式固定为 JPEG（不写 PNG 条件分支）**，JPEG 质量：`bg.jpg` 取 q85（原型实测 ~90 KiB，**上限 130 KiB**）；`bg_table.jpg` 取 q88（原型实测 ~160 KiB，**上限 190 KiB**）。`ui-art.test.ts` 断言两者魔数/尺寸 2668×1500/体积上限，阈值与 D19 一致。 |
| D13 | 新 logo | 768×384 透明底 PNG：金色渐变 + 深棕描边的「优比棋牌」大字 + 下方「UBI POKER」副标 + 星芒/菱形装饰；不画「欢乐」。**体积上限 240 KiB**（原型 768×384 RGBA 实测 ~222 KiB；若超限先降到 512×256 或通道量化），`ui-art.test.ts` 断言 PNG 魔数/尺寸/体积上限与四角透明。`login.vue` 仍用 `/static/ui/logo.png`（CSS 192×96 不变），`login.vue` 注释更新为新图尺寸说明（768×384 2:1，正合 192×96 盒）；`ASSETS.md` 记录旧 logo 退役（122.8 KiB，原 384×192 仅够 2×、旧样式含「欢乐」）、新 logo 项目原创（系统粗体栅格化，生成物入库、本机可复现、不做跨机字节一致断言）。 |
| D14 | 面板纹理槽 | `uni.scss` 新增 `$ftl-art-panel-texture: url(ftl-asset-url('/static/ui/texture-panel.png'));`（带版本 query 入口，与 count-tile 同形）。`art-slots.test.ts` 的 `SLOTS` / `EXPECTED_SLOT_VALUES` 登记该槽（10 个槽），并更新「九个槽」文案/计数断言（若存在硬编码计数一并适配）；消费点（明确选择器）：`.lobby__modes, .lobby__levels`、`.login__panel`、`.wallet__panel`（三处：balance/return/records 共用该类）、`.history__body`（历史主面板，不是 `.history__list` 滚动容器）—— 在各自 `background` 简写**之后**加 `background-image: $ftl-art-panel-texture; background-repeat: repeat; background-size: 128px 128px;`（tile 128×128 原尺寸循环）。源码级测试断言这些规则块里 `background-image` 出现在 `background` 之后。涉及 .vue 若原本含 `url('/static/ui/')` 字面量则改用槽（检查三处文件；若存在则一并改槽或列为例外并说明）。纹理 tile：深蓝底透明、白色/金色低 alpha 菱形格 + 小花色符号，重复处无接缝。 |
| D15 | 金币场档位水印 | `ui-icons.ts` 新增 `coinIconSrc()` → `assetUrl('/static/ui/coin.png')`；`PlayerChip` 的 coin 图标改用 `:src="coinIconSrc()"`（dev 同路径；测试期望仍 `/static/ui/coin.png`）。`lobby.vue` 档位卡：`:src="store.roomMode === 'gold' ? coinIconSrc() : levelEmblemSrc(index)"`；`lobby-level-tone.test.ts` 在免费场断言宝石、切 `gold` 后断言全部为 `/static/ui/coin.png`。 |
| D16 | 头像纯函数 | `src/game/avatar.ts`：`AVATAR_TONE_COUNT = 6`；`avatarToneOf(name)` 用 FNV-1a（code point 迭代）取模 6（确定性、空名稳定为 0）；`avatarCharOf(name)` 取 `Array.from(name.trim())[0]` 并 `toUpperCase()`，空名返回 `'棋'`。纯展示、无 store/网络/规则。 |
| D17 | 头像渲染 | `App.vue` 全局样式定义 `.ftl-avatar-tone-0..5 { --ftl-avatar-bg: linear-gradient(145deg, <tokenA>, <tokenB>); }`（全部用 `$ftl-*` 令牌，无 hex）。`PlayerChip`：`<view class="chip__avatar" :class="\`ftl-avatar-tone-${avatarToneOf(name)}\`"><text class="chip__avatar-char">{{ avatarCharOf(name) }}</text></view>`；`.chip__avatar` 用 `background: var(--ftl-avatar-bg, $ftl-color-primary)`、白字居中。`Seat` identity 模式：`avatarSrc` 返回 `''`、`.seat__avatar` 加同样 tone 类、`initial` 改用 `avatarCharOf`（首个字符），背景用 `var(--ftl-avatar-bg, ...)`；对手 role 模式（地主/农民图）不动。`MahjongSeatChip`：默认头像位改 `<view class="mj-chip__avatar ftl-avatar-tone-N"><text class="mj-chip__avatar-char">首字</text></view>`（保留 `.mj-chip__avatar` 类与 38px 盒）；`default.png` 全仓零引用后删除并更新 ASSETS/tests（`seat-layout`、`landscape-canvas` 合成样本中的 default.png 字样）。 |
| D18 | 文案/锚点不变 | 所有按钮文本、`aria-label`、`disabled`、点击语义保持；新增图标均为无文本 `<image>`/`<view>`，不改既有 class 锚点；如 `.mj-settlement__gold`、`.history__empty`、`.wallet__muted`、`.lobby__modes-empty` 由 `<text>` 改 `<view>` 时其 `.text()` 保持原文本。**显式例外（去 emoji 前缀）**：`✓ 仍能听牌`→`仍能听牌`、`⚠ 可能影响听牌`→`可能影响听牌`、`🔒 结算中…`→`结算中…`、`🎉 金币场免费使用`→`金币场免费使用`（图标改 `aria-hidden`，语义由相邻文本/`aria-label` 承担）；`Seat` 头像兜底字由「末字」改「首字」（`avatarCharOf`）并在测试中显式更新（`seat-layout.test.ts` 的 `'就是'→'就'`）。 |
| D19 | 预算 | 不抬高 `asset-budget.test.ts` 常量。**主包预算表**：现有 754.5 KiB（772,652 B）− `bg.png` 328.6 − 旧 `logo.png` 119.9 − `default.png` 14.0 = 约 292.1 KiB；新增上限：`bg.jpg` ≤130 + 新 `logo.png` ≤240 + 11 张新主包图标/纹理/插画（session-free/hourglass/sparkle/info/close/lock/offline/empty-state/wallet×2/texture ≈ 35–45 KiB）= **上限约 707 KiB ≤ 768**（实测预计 ~650 KiB）。**牌桌预算**：356.1 − `bg_table.png` 328.6 = 27.5；新增 `bg_table.jpg` ≤190 + 12 张新图标（icon-check/warn + 10 settle ≈ 22 KiB）= **上限约 240 KiB ≤ 400**。`ui-art.test.ts` 断言 `bg.jpg ≤ 130 KiB`、`bg_table.jpg ≤ 190 KiB`、`logo.png ≤ 240 KiB`（与 D12/D13 同一阈值）；`asset-budget.test.ts` 兜底总量。实测后更新 ASSETS.md 与注释。 |
| D20 | 验证与走查 | 每任务 TDD（红→绿→提交）；最终全量 `corepack pnpm -C apps/client test`（除既有环境失败 `app-endpoint.test.ts`）、`run lint`、`build:h5` + `node scripts/verify-asset-paths.mjs`。推送 `dev` 并部署测试服（`dev-<sha>`），用 Chrome headless（CDP）走查登录/大厅（免费与金币场切换）/规则弹层/（若可）牌桌结算，截图目视确认；无法走到的页面如实记录。 |
| D21 | 遗留边界 | 真实用户上传头像仍无服务端字段（本片只做客户端确定性头像）；`MoreMenu`/`NoticeStack` 关闭图标不在本片统一范围；`wd-loadmore` 空态（游戏页房间空态）无法内嵌图片，仍纯文字；纹理为装饰性增强、无机械观感判据，靠走查截图确认；**真浏览器走查射程**：桌面 Chrome headless 覆盖登录页 / 大厅（免费场与金币场切换、面板纹理、场次图标、金币场档位水印、规则弹层）/ 可行时牌桌（座位金币图标、头像）；麻将结算 10 个新番型图标**以单测 + 联系表为准**，4 人麻将对局在快速走查中不保证可达（如实记录，不宣称真浏览器验证过全部 10 张）。 |

## 4. 实现设计

### 4.1 素材生成

- `scripts/gen-ui-icons.mjs` 扩展：
  - 新增主包图标定义：`SESSION_FREE`、`ICON_HOURGLASS`、`ICON_SPARKLE`、`ICON_INFO`、`ICON_CLOSE`、`ICON_LOCK`、`ICON_OFFLINE`、`EMPTY_STATE`、`WALLET_RECHARGE`、`WALLET_WITHDRAW`、`TEXTURE_PANEL`；
  - 新增牌桌图标：`ICON_CHECK`、`ICON_WARN`、10 张新 settle 图标；
  - 主包 `GROUPS` 写入上述 PNG（不含 bg/logo/删除项）；牌桌写入 `ui/icons/`；
  - 联系表包含新增图标便于目视。
- `scripts/gen-ui-art.mjs` 新增：
  - 生成 `bg.jpg`、`bg_table.jpg`（`canvas.toBuffer('image/jpeg', quality)` 或等价 API，实测后确定 quality；
    输出到主包 / 牌桌分包 `ui/`）；
  - 生成新 `logo.png`（透明底；`ctx.font` 用系统粗体，绘制描边 + 渐变字；输出 768×384）；
  - 不接受命令行参数（固定输出），二次运行字节一致（若 JPEG 编码非确定则记录并在 `ui-art.test` 中用存在性/尺寸而非字节一致）。
- 所有新 PNG 继续走同一 8-bit RGBA + 透明四角约定（`empty-state`/`texture` 检查透明底或整图覆盖——
  texture 为整幅不透明底可豁免四角透明，在测试中显式登记为不透明素材例外）。

### 4.2 组件接入

1. **lobby.vue**
   - 场次按钮：`<image class="lobby__session-icon" :src="sessionIconSrc(s.mode)" mode="aspectFit" />` + 文本；
     单场次静态分支同结构。
   - 档位水印：`:src="store.roomMode === 'gold' ? coinIconSrc() : levelEmblemSrc(index)"`。
   - 规则入口 `i` → `icon-info.png`。
   - 面板纹理：`.lobby__modes, .lobby__levels` 加 `background-image: $ftl-art-panel-texture; background-repeat: repeat; background-size: 128px 128px;`（在 `background` 简写之后）。
   - 空态：`.lobby__modes-empty` 容器加 art + 文本（保持文本节点）。
2. **login.vue**：`.login__panel` 加纹理（同 lobby）。
3. **wallet.vue / recharge.vue / withdraw.vue / history.vue**
   - 返回按钮加 `back_arrow.png` icon；
   - wallet 入口卡加图标，标题行包 `.wallet__entry-head`；
   - wallet/history 空态加 `empty-state.png`；
   - wallet/history 面板加纹理；wallet 关闭按钮（`wallet__return-dismiss`）加 `icon-close.png`。
   - 注意：`ui-tokens` 禁裸 hex/`1px`；`art-slots` 对使用槽位的组件禁硬编码 `url('/static/ui/')`（这几个文件无 url 字面量，若检查发现需改槽）。
4. **game.vue**
   - wait prompt `icon-hourglass.png`；ccFree `icon-sparkle.png` + 文本；
   - `.game__cardcounter-close` 的 `×` → `icon-close.png`；
   - `.game__friends-close` 文本前加 `icon-close.png`。
5. **GameRuleDialog.vue**：`.rule-close` 文本前加 `icon-close.png`。
6. **MahjongBoard.vue**
   - `.mj__back` `‹` → `back_arrow.png`；
   - `.mj__rules-close` `×` → `icon-close.png`；
   - 听牌提示文案前加 `icon-check.png` / `icon-warn.png`（按 `stillSafe`）。
7. **MahjongSettlement.vue**
   - `goldCell` 去 `🔒`；`goldCellLocked` 控制 `icon-lock.png`；
   - 新增 10 个番型映射（ui-icons）。
8. **ConnectionOverlay.vue**：死态面板顶部加 `icon-offline.png`（48×48，`aria-hidden`）。
9. **PlayerChip.vue / Seat.vue / MahjongSeatChip.vue / App.vue / avatar.ts**：按 D16–D17 实现；删除 `default.png`。`Seat.vue` 的 `initial` 改 `avatarCharOf(name)`（同时影响 identity 对手/我/role 兜底三处模板既有 `initial` 显示），tone 类挂在组件根（`.seat`）或头像位使 CSS 变量继承：`.seat--identity .seat__avatar { background: var(--ftl-avatar-bg, $ftl-color-primary); }`，role 模式仍显示 `av/` 角色图；三处分支（hero、compact/opponent、part=all）测试均需覆盖。
10. **MoreMenu.vue**：仅 `PlayerChip` 的 coin 图标改 `coinIconSrc()`（D15），其余不动。

### 4.3 测试判据

- `ui-icons.test.ts`：更新清单计数（main 27 / table 26 / total 53）、目录精确集合、**逐文件尺寸表**（D4 列出的精确尺寸）、透明底检查（`texture-panel` 整幅不透明显式登记例外，其余四角 alpha=0）；映射并集等式纳入 `HINT_ICON_FILES`（`MORE_MENU ∪ FAN ∪ HU_TYPE ∪ HINT` == tableIcons）；新增 helper 测试（`sessionIconSrc`、`coinIconSrc`、`hintIconSrc`、新番型映射含真实 payload `清对+2`/`十八罗汉+64`/`天胡+32` 等）；汇总体积断言。
- 新/改组件测试：
  - 场次图标：lobby-modes 断言分段/静态按钮图标 src 与文本不变；金币场切换后图标 `coin.png`。
  - 字符替换：game/mahjong tests 断言图标 src、无 emoji、原文本保留；`mahjong-settlement-xlch` 锁定三态图标。
  - 返回/关闭：`wallet-page`/`wallet-recharge`/`wallet-withdraw`/`history-records`/`game-rule-dialog`/`more-menu`/`mahjong-board`/`lobby-ux`/`lobby-modes` 等现有测试新增图标断言（不删旧断言）；若测试断言 `.tagName`/子元素数需最小调整。
  - 钱包入口/空态：wallet-entry/wallet-page/history-records/lobby-modes/connection-overlay 测试断言图标/插画存在且文案不变。
  - 头像：新 `avatar.test.ts`（确定性、范围、首字、空名/空白/英文大写/emoji surrogate）；player-chip/seat-layout/mahjong-seat-chip 断言 tone 类与首字、无 `<image>` 默认头像、role 模式仍显示角色图；`default.png` 不再被任何 src 引用。
  - 底图/logo/纹理：`backdrop.test.ts` 更新文件名 + 源盘存在断言；`art-slots.test.ts` 新增槽登记与消费；`ui-tokens` 仍绿。
  - `ui-art.test.ts`（新）：断言 `bg.jpg`/`bg_table.jpg` 存在、尺寸精确 2668×1500、JPEG 魔数（FF D8）、体积 ≤ 上限（bg ≤ 130 KiB、bg_table ≤ 190 KiB）、logo 768×384 PNG、体积 ≤ 240 KiB、RGBA 四角透明；正/负对照（尺寸/魔数/上限检查器共用）。
  - `verify-asset-paths.mjs`：图标清单腿（53）+ 核心 UI 素材（bg.jpg / logo.png / bg_table.jpg）。
- 真浏览器走查（D20）：部署后 CDP 截图；把脚本放 `.superpowers/`（gitignored），截图与结论写进 plan 记录。

## 5. 错误处理与边界

- 图标查表（`sessionIconSrc` 等）继续用 `hasKey` 防原型链键；未知返回 `''`，模板用 `v-if` 兜底（缺图不渲染破图占位）。
- `store.roomMode` 非 `'gold'`（含未知旧值）时档位卡回落宝石水印，不抛错。
- 空态插画在加载中/失败态不显示（只在确定空态显示）；`ConnectionOverlay` 图标 `aria-hidden`。
- 文本/aria/disabled/事件语义全保留；`text()` 断言依赖的字符串保持。
- 头像：`name` 为空/纯空白/超长（首字截取）/非 BMP 字符（`Array.from` 按 code point）安全；无网络/存储副作用。
- 底图/logo：JPEG 不透明（无 alpha），`<image>` 铺满 `aspectFill/scaleToFill` 与现状一致；源盘缺失由 `backdrop.test`/`ui-art.test` 拦住；产物缺失由 `verify-asset-paths` 拦住。
- 纹理 tile：`background-image` 在 `background` 简写之后声明（避免被重置）；跨端 CSS 路径通过 `$ftl-art-*` 槽版本化（避开 App 内联样式问题，样式表 url 既有 `panel-*.png` 先例可用）。

## 6. 风险

- 新底图/logo 为程序化矢量生成，观感需目视迭代（联系表/截图看）；若不如旧图可直接回退（同提交内可撤销）。
- 多文件小改 + 测试断言调整面较广：逐任务小提交、每次跑相关测试 + lint；最终全量。
- 预算变化较大（删除 3 张旧大图）：`asset-budget.test` 仍以绝对预算为准，需保证替换文件确实被删除、无孤儿。
- 系统字体只用于本机生成 logo；已生成的 PNG 入库，其他机器无需字体；ASSETS.md 记录来源（项目原创 + 系统字体栅格化，品牌名「优比棋牌 / UBI POKER」与既有 `login.vue` / 品牌一致）。
- 真实页面走查只能覆盖桌面 Chrome headless，微信小程序/App 真机表现未走查（如实记录）。
- 服务端/协议不动：真实上传头像另立片。

## 7. 涉及文件

- 新增：本 spec、plan、`scripts/gen-ui-art.mjs`、`apps/client/src/game/avatar.ts`、`apps/client/src/game/avatar.test.ts`（或 test 下）、`apps/client/test/ui-art.test.ts`、
  `apps/client/src/game/ui-icons.json`（更新）、上述新 PNG/JPG、`.superpowers` 走查脚本（不入库）。
- 修改：`scripts/gen-ui-icons.mjs`、`scripts/gen-ui-art.mjs`（新增）、`scripts/verify-asset-paths.mjs`、`apps/client/src/uni.scss`（含文件清单/槽注释）、
  `apps/client/src/game/ui-icons.ts`、`apps/client/src/App.vue`、`apps/client/src/components/LandscapeStage.vue`、
  `PlayerChip.vue`（注释同步头像说明）、`Seat.vue`、`MoreMenu.vue`、`GameRuleDialog.vue`、`ConnectionOverlay.vue`、
  `MahjongSettlement.vue`、`table/mahjong/MahjongBoard.vue`、`table/mahjong/MahjongSeatChip.vue`、
  `pages/lobby/lobby.vue`、`pages/login/login.vue`（logo 注释同步）、`pages/game/game.vue`、`pages/wallet/{wallet,recharge,withdraw}.vue`、
  `pages/history/history.vue`、`src/static/ASSETS.md`、`docs/superpowers/plans/deviation-ledger.md`、
  相关测试（ui-icons/art-slots/backdrop/landscape-canvas/login/wallet-*/history-records/lobby-*/player-chip/seat-layout/mahjong-seat-chip/mahjong-board/mahjong-settlement-xlch/game-rule-dialog/connection-overlay/game 页面相关测试）。

## 8. 审查记录

### 设计对抗审查（独立 reviewer，2026-12-24）

结论：**阻断 2 / 高 4 / 低 6**，已全部处置并回填本 spec：

| 级别 | 发现 | 处置 |
|---|---|---|
| 阻断 1 | 主包预算算术不成立 / 新 logo 无体积上限与测试（旧文件删除后余 476 KiB，需装 bg + logo + 新图标；旧 logo 密度推算 4× 像素可能 ~490 KiB） | D19 写出主包/牌桌预算表与各新文件上限；D13 给 logo 上限 240 KiB（原型实测 ~222 KiB）并说明超限降 512×256/量化；D12 统一 JPEG 与阈值；`ui-art.test` 断言 bg ≤130 / bg_table ≤190 / logo ≤240 KiB |
| 阻断 2 | `ui-icons.test.ts`「映射并集 == tableIcons」会因 `icon-check/warn` 不在任何映射表而红；新图标尺寸不齐，非「非正方形支持」问题而是逐文件尺寸表 | D4 新增 `HINT_ICON_FILES` + `hintIconSrc` 纳入并集等式；尺寸改逐文件表（全部正方形）；透明底例外只登记 `texture-panel` |
| 高 1 | 多个新 `<image>` 未指定 CSS 显示尺寸（uni-app 默认盒会撑爆紧凑行）；jsdom 不会红 | D6/D7/D8/D9 逐处写死显示宽高（session 28、hourglass 32、sparkle 24、lock 20、info 20、close 22/24、check/warn 22、offline 48、empty 96、wallet 32、back 24/26），并要求对应 `.vue` 样式块源码级断言 |
| 高 2 | `Seat.vue` 头像 3 处模板分支 + `initial` 末字→首字语义变化未列清 | §4.2 第 9 条写明三处分支、tone 变量经根/头像位继承、`.seat--identity .seat__avatar` 消费变量、role 模式不变；D18 显式豁免并更新 `seat-layout.test.ts`（`'就是'→'就'`），三分支测试覆盖 |
| 高 3 | 纹理消费选择器写错/含糊（应为 `.history__panel` 而非 `.history__list`；`.wallet__panel` 共 3 处；`background-image` 必须在简写后） | D14 / §4.2 明确 5 组选择器与 `background-size: 128px`（tile 原尺寸）；源码级测试断言 `background-image` 位于 `background` 之后 |
| 高 4 | 旧名残留引用面漏列（PlayerChip 注释、login logo 注释、uni.scss 文件计数、ASSETS 等） | §7 涉及文件与 D13/§4.2 列入注释同步；ASSETS 最终统一更新 |
| 低 1 | D12 留「若 PNG 更小用 PNG」分支 | 删除分支，固定 JPEG + 实测阈值 |
| 低 2 | R713 补强扫描 `/static/ui/bg.jpg` 字面量仅允许在 LandscapeStage | D4 明确其他 `src/**` 不得写字面量 |
| 低 3 | `gen-ui-art.mjs` 可复现性措辞矛盾 | §4.1 改为产物入库、本机可复现、不做跨机字节断言；ASSETS 记系统字体来源 |
| 低 4 | 去 `✓/⚠/🔒/🎉` 后 `.text()` 变化与读屏语义 | D6 保留文本语义并加 `aria-hidden` / `aria-label`；D18 列显式例外 |
| 低 5 | `icon-*` 2× 尺寸与显示盒不齐、档位选中态金色 coin 可能融底 | D2/D3 注明显示盒；D20/走查确认 active 图标可读性（必要时加投影） |
| 低 6 | 第 10 项走查射程可能被读成全部新图标都真浏览器验证；纹理 tile 128 与 96 显示不一致；`texture-panel` 进图标清单语义 | D21 明确走查只覆盖可达页、番型以单测+联系表为准；D14 统一 128px；D4 注明 `main` 清单语义 |

### 计划对抗审查（独立 reviewer，2026-12-24）

结论：**阻断 1 / 高 5 / 低 3**，已全部处置并同步 plan：

| 级别 | 发现 | 处置 |
|---|---|---|
| 阻断 | 历史主面板选择器应为 `.history__body`（不存在 `.history__panel`），否则纹理死规则/假绿 | spec D14 与 plan Task 8 改 `.history__body`；测试要求该选择器在模板/DOM 中存在且规则块 `background-image` 在 `background` 之后 |
| 高 | 跨任务 import 清单缺失（lobby/sessionIconSrc、PlayerChip/coinIconSrc、MahjongBoard/hintIconSrc、avatar 三组件） | plan 各任务明列 import 路径与相对路径 |
| 高 | `sessionIconSrc`/`hintIconSrc` 测试传非法字符串会过不了类型检查 | 签名定为 `(key: string)`，内部 `hasKey` 守卫 |
| 高 | MahjongBoard 听牌图标仅源码断言会假绿 | plan Task 3 要求复用既有弹层测试分别断言安全/警示两态 `.mj__hand-hint-popup__result-icon` src 与 22×22 样式、文案保留 |
| 高 | `goldCellLocked` 三态定义不清、右对齐错位、aria-label 无条件挂 | spec D6 写明三态与 `goldCellLocked(): boolean` 实现、flex 右对齐、仅锁定态带 aria-label；plan Task 3 列三态测试 |
| 高 | Seat 三分支只列 identity 测试 | plan Task 10 补 hero/horizontal/compact 与 part=all 渲染断言（tone 类/首字/role av/ 图/无 default.png） |
| 低 | 静态单场次图标缺 `v-if` 兜底 | plan Task 2 给按钮/静态图标都加 `v-if="sessionIconSrc(s.mode)"` |
| 低 | `default.png` 零引用断言范围模糊 | 明确只扫 `apps/client/src/**` 运行时代码 + 更新后测试，历史文档/ASSETS 在 Task 12 统一更新 |
| 低 | 空态包装后 class 落点不清 | 明确外层 view 保留原 class（`.history__empty` / `.wallet__muted wallet__empty` / `.lobby__modes-empty`），art 与 `<text>` 为子节点，测试断言 art 位于该节点内且文本不变 |

### 代码审查（独立 reviewer，`dba93ef..ddb8657`）

结论：**Critical 0 / Important 3 / Minor 5**，已全部处置：

1. Important：`ui-art.test.ts` 的 logo 四角透明只处理 filter 0、实际扫描线含 1/2/3/4 ⇒ 假绿。已实现完整
   PNG unfilter（filter 0–4）+ 构造不透明角负对照样本断言 `四角必须透明`；
2. Important：`avatarToneOf('')` 返回 1 与 D16「空名稳定为 0」矛盾 → 空/纯空白直接返回 0 + 测试；
3. Important：`.history__muted, .history__empty` 合并规则误加 flex 把加载/失败态居中 → 拆分为
   `.history__empty` 单独 flex 规则；
4. Minor：`texture-panel.png` 整段跳过解码 → 改为仍做 RGBA 解码、仅跳过四角 alpha 检查；
5. Minor：图标体积下限 512B→128B（`icon-info`/`icon-warn` 等极简图标合法偏小）—— 已在测试注释与
   本记录登记（仍防 0 字节/截断文件）；
6. Minor：`.mj-settlement__th--gold`（`<text>` 表头）与 `.mj-settlement__gold` 拆分规则（flex 仅给后者）；
7. Minor：过时注释/ASSETS 计数在本片 Task 12 统一收口（已完成：`uni.scss`、`LandscapeStage.vue`、
   `asset-budget.test.ts`、`ASSETS.md`）；
8. Minor：`landscape-canvas.test.ts` 中历史 `bg.png` 说明属演进记录，保留。

### 验证记录（2026-12-24，`dba93ef..HEAD`）

- `corepack pnpm -C apps/client test`：**171 passed / 1 failed（基线既有 `app-endpoint.test.ts` Windows
  SyntaxError）/ 2 skipped；Tests 2416 passed / 2 skipped**（基线 2371 + 本片新增 45）。
- `corepack pnpm -C apps/client run lint`（`vue-tsc --noEmit`）：通过。
- `corepack pnpm -C apps/client run build:h5` + `node scripts/verify-asset-paths.mjs`：全部通过
  （字面量 26、牌面 55、图标清单 53 张〔主包 27 + 牌桌 26〕、核心 UI 素材 3 项）；
  `verify-asset-paths.mjs` 的哈希启发式已排除「源盘同名静态文件」（修 `wallet-recharge/withdraw.png` 误报）。
- 资产实测：主包 `static/ui` 42 文件 **612.1 KiB ≤ 768**；牌桌 `table/ui` 28 文件 **202.7 KiB ≤ 400**；
  `bg.jpg` 83.8/130 KiB、`bg_table.jpg` 152.8/190 KiB、`logo.png` 221.6/240 KiB。
- `node scripts/gen-ui-icons.mjs` 二次运行字节一致；`gen-ui-art.mjs` 产物入库（不做跨机字节断言）。
- 测试服部署：`dev-cb096d8`（GitHub images run `51388646948`；首次 deploy 遇 GHCR 拉取超时，重跑成功；
  冒烟第 2/60 次通过；钉 IP `/api/health` 200、`/admin/app.js` 逐字节一致；清理保留
  `dev-cb096d8` + `dev-6a386b2`，删除 14 个旧镜像引用失败 0）。
- 真浏览器走查（项 10）：Chrome headless + CDP 于测试服截图 01-login / 02-lobby-free / 03-lobby-gold /
  03b-lobby-mahjong / 04-rule-dialog / 05-game，确认新 logo、bg.jpg/bg_table.jpg、面板纹理、8 玩法图标、
  分类/场次图标、免费宝石 vs 金币场圆金币水印、关闭图标、首字头像与圆金币图标均按预期渲染。
  边界：测试服注册需邀请码 ⇒ `/api/*` 用 CDP Fetch 打桩（页面与静态资源来自真实测试服 dev-cb096d8），
  假 token 的死态提示在截图前隐藏（测试桩产物）；4 人麻将结算/牌桌以单测 + 联系表为准。
