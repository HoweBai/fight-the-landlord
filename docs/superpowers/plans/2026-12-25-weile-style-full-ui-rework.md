# 雅致新中式全流程 UI/交互焕新实现计划

> **For agentic workers:** 按 task 顺序执行；每个 task 先红后绿、独立提交。步骤用 `- [ ]` 跟踪。

**Goal:** 按 spec 把客户端（登录→大厅→玩法→牌桌→结算→历史/钱包）统一换成「雅致新中式 · 青玉鎏金」视觉与交互，并补协议/设置/确认弹层/启动层，不改业务逻辑与协议。

**Architecture:** 纯客户端。新增 `$ftl-gf-*` 令牌族与素材槽；`LandscapeStage` 加 `tone:"day"`；新增共享 `SettingsDialog` / `LegalDocumentDialog` / `GameConfirmDialog`；逐页替换样式与布局容器，保留既有 class/文案/DOM 锚点与全部行为逻辑；素材由生成脚本原创产出。

**Tech Stack:** Vue 3 + uni-app + SCSS tokens + vitest（jsdom + 源码闸）+ Chrome headless 截图。

**Spec:** `docs/superpowers/specs/2026-12-25-weile-style-full-ui-rework-design.md`

## Global Constraints

- 只改 `apps/client` 与 `scripts/` 及文档；不新增依赖、不改 protocol/服务端/admin/数据库。
- `uni.scss` 是唯一颜色真源；`.vue`/`.scss` 禁止裸 hex；禁 `1px`（用 `$ftl-hairline`）；禁 `rpx`；`line-height` 无单位。
- 牌桌区（`src/components/**` + `src/pages/table/**`）禁 `setTimeout/setInterval`；新动画只用 `transform/box-shadow`、无起始 `opacity:0`、入口用 `backwards`、全部进 reduced-motion 块、使用动画类的 `.vue` 必须 `@import animations.scss`。
- 保留既有 class、文案、`aria-label`、DOM 顺序与父级锚点；遮罩关闭用裸 click + `@click.stop`（禁 `.self`）。
- 不造后端没有的数据/文案；字号：信息文字 ≥ `$ftl-font-sm`(26px)，模拟图字号不得照抄。
- 对比度：功能文字 ≥4.5:1（大字/图标 ≥3:1）；语义色按 spec §4。
- 素材预算：`main/ui` 896 KiB、`table/ui` 400 KiB、`table/mahjong` 1250 KiB、`table/audio` 2048 KiB；mp-weixin 主包 ≤2048 KiB。
- 每个 task 结束 Commit（末尾 `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`）。
- 回归命令：`corepack pnpm -C apps/client test`（除既有 `app-endpoint.test.ts` 环境失败）、`corepack pnpm -C apps/client run lint`、`corepack pnpm -C apps/client run build:h5`、`node scripts/verify-asset-paths.mjs`。

## Review Focus

1. 注册态 5 字段 + 协议行在 1334×750 / 844×390 是否溢出或按钮被裁（`.login` 整列滚动，`.login__panel` 不内滚）。
2. 协议未勾选时登录/注册必须不发请求；勾选后才发；版本变化需重新确认。
3. 大厅 6 档 / 奇数档位在 1334×750 是否可达（`.lobby__level-list` 纵向滚动）。
4. 玩法页存在人数+换三张控件时中央区是否超出且「开始游戏」仍可达（`.game__stage` 滚动兜底）。
5. 牌桌换肤后 `.table__me` 无 background、操作区不浮、结算居中/9-slice/零计算/揭示时序不变；动画不压状态 transform。
6. 图片素材缺图/槽 `none` 时走 CSS 兜底，不白屏；App 发布态不依赖内联绝对 `url('/static/...')`。

---

### Task 1: 设计令牌、对比度与动效基座（只新增）

**Files:**
- Modify: `apps/client/src/uni.scss`, `apps/client/src/styles/animations.scss`
- Test: `apps/client/test/ui-tokens.test.ts`, `apps/client/test/animations.test.ts`, `apps/client/test/table-bid-bottom.test.ts`, 新增 `apps/client/test/gf-palette.test.ts`

**Interfaces:**
- Produces: `$ftl-gf-*` 令牌（spec §4 精确值）；`$ftl-radius-xl: 20px`；动画类 `.ftl-page-in`、`.ftl-pop-in`、`.ftl-float-soft`、`.ftl-pulse-ring`、`.ftl-sheen`、`.ftl-result-in`。**本 task 不加 `$ftl-art-*` 槽**（避免 art-slots 集合相等/在用槽断言红，槽随消费片 T3/T7 一起加）。

- [ ] **Step 1:** 写 `gf-palette.test.ts`（读 `uni.scss` 真值断言 spec §4 所有合法配对 ≥4.5/≥3，含正负对照）；扩展 `ui-tokens.test.ts` 断言新令牌存在且扫描通过。
- [ ] **Step 2:** 运行 `corepack pnpm -C apps/client test test/gf-palette.test.ts test/ui-tokens.test.ts` 确认红。
- [ ] **Step 3:** 在 `uni.scss` 加令牌与槽位；在 `animations.scss` 加新 keyframes/类并全部加入 reduced-motion 块（只动 transform/box-shadow、无 opacity:0 起手、入口 backwards、错峰 `--ftl-delay`）。
- [ ] **Step 4:** 扩展 `animations.test.ts` 通用解析闸：所有 `.anim-*`/新增类在降级块；起始帧无 `opacity:0`；属性白名单；入口 fill-mode；使用动画类的 `.vue` 必须 `@import animations.scss`（既有例外显式白名单）；补正负对照。加固 `table-bid-bottom.test.ts` 主按钮贴图闸为支持嵌套块解析（正对照：`&:hover` 内 `background-image` 必须被抓）。扩展 `ui-tokens` 裸色/1px 扫描说明/射程（覆盖新样式块，模板/脚本内联由测试/收口 grep 核对）。运行测试到绿。
- [ ] **Step 5:** Commit `feat(client): 新增雅致新中式令牌与动效基座及通用闸`。

### Task 2: 素材生成脚本、素材与预算/清单闸

**Files:**
- Modify/Create: `scripts/gen-ui-art.mjs`、`scripts/gen-ui-icons.mjs`、新增 `scripts/gen-ui-emblem.mjs`、`scripts/verify-asset-paths.mjs`、新增 `scripts/verify-mp-main-size.mjs`
- Assets: **本 task 只落新文件**：`emblem-jade.png`、`emblem-win.png`、`texture-paper.png`、`icon-{rules,history,counter,gift,settings}.png`；**不覆盖**既有 `bg/logo/旧图标/bg_table/icons/*`（这些重绘文件在各消费片 T3/T4/T5/T6 才同名覆盖）。扩展生成脚本供后续片调用。
- Test: `apps/client/test/ui-art.test.ts`、`ui-icons.test.ts`、`asset-budget.test.ts`、`art-slots.test.ts`、`backdrop.test.ts`；文档 `apps/client/src/static/ASSETS.md`

**Interfaces:**
- Produces: 新素材按 spec §5.1 规格/上限（emblem 360×420 ≤30×2、texture-paper ≤16、5 新图标 56×56 ≤4；`manifest.main` = **33**、总数 59，`texture-paper.png` 进 `SIZE_BY_FILE`(128) 与 `ALPHA_OVERLAY_EXEMPT`）；`verify-mp-main-size.mjs` 读 `dist/build/mp-weixin` 统计主包，>2048 KiB 非 0。

- [ ] **Step 1:** 更新测试期望（`manifest.main` 33/总 59、`SIZE_BY_FILE` 加 5 新图标+`texture-paper`、`ALPHA_OVERLAY_EXEMPT` 加 `texture-paper.png`、预算 896、核心清单 emblem/texture、emblem/texture 尺寸体积断言；`ui-art.test.ts` 全部硬编码阈值/正负对照；本 task 不加 art slot；`ASSETS.md` 校正）→ 运行确认红。
- [ ] **Step 2:** 实现生成脚本（原创 SVG→canvas：山水云雾 bg/bg_table、新 logo、玉牌印徽两态、纸纹、图标线描/印章风重绘）并运行生成素材；写 `verify-mp-main-size.mjs`。
- [ ] **Step 3:** 运行 `corepack pnpm -C apps/client test test/ui-art.test.ts test/ui-icons.test.ts test/asset-budget.test.ts test/art-slots.test.ts test/backdrop.test.ts` 与 `node scripts/verify-asset-paths.mjs` 到绿。
- [ ] **Step 4:** Commit `feat(assets): 雅致新中式素材、生成脚本与预算/主包闸`。

### Task 3: 全局壳层 + 登录/注册样板 + 协议 + 设置 + 确认弹层

**Files:**
- Modify: `components/LandscapeStage.vue`, `pages/login/login.vue`, `components/NoticeStack.vue`, `components/ConnectionOverlay.vue`
- Create: `components/GameConfirmDialog.vue`, `components/SettingsDialog.vue`, `components/LegalDocumentDialog.vue`, `src/legal/documents.ts`, `src/legal/consent.ts`
- Test: `login-screen.test.ts`, `login-layout.test.ts`, `panel-texture.test.ts`（同步 `.login__panel` 目标）, `art-slots.test.ts`（登记新槽）, 新增 `legal-consent.test.ts`、`settings-dialog.test.ts`、`game-confirm-dialog.test.ts`、`landscape-stage-tone.test.ts`、`animations.test.ts`

**Interfaces:**
- `LandscapeStage` 新增 prop `tone?: 'night' | 'day'`（默认 `night`；day 轻遮罩 + ink 旋转文字 + `$ftl-gf-sky-2` 兜底）。T3 同步新增槽：`$ftl-art-paper-texture`（login 样式消费）、`$ftl-art-emblem-jade`（login 样式/兜底消费）、`$ftl-art-hero-login`（值 `none`，登记 RETIRED 并在 uni.scss 注明「待高保真主视觉」）；`$ftl-art-emblem-win` 留到 T7 与结算一起加。T3 覆盖 `bg.jpg`/`logo.png`/登录用到的重绘图标。
- `GameConfirmDialog` props `{title, message, confirmText?, cancelText?, danger?}` emits `confirm/cancel`；`SettingsDialog` props `{musicOn,sfxOn,hapticsOn,volume}` emits `music/sfx/haptics/volume/close/openLegal`；`LegalDocumentDialog` props `{doc:'terms'|'privacy'}` emits `close`；`legal/consent.ts` 导出 `LEGAL_VERSION`、`hasConsent(userId)`、`recordConsent(userId)`（storage key `ftl.legal.consent`）。

- [ ] **Step 1:** 写/改失败测试：未勾选协议不发请求并提示；勾选后发请求并记录同意；版本变更重新确认；协议弹层开关；启动层在 `auth.page!=='login'` 时渲染；双栏/滚动/.btn--ghost 直接子元素/不设 inputmode；`LandscapeStage tone=day`；设置/确认弹层回调语义。
- [ ] **Step 2:** 运行至红。
- [ ] **Step 3:** 实现：`LandscapeStage` tone；登录双栏（纸面卡片、青玉主按钮、玉牌印徽 + CSS 圆环、协议行、启动层、`@import animations.scss`）；NoticeStack/ConnectionOverlay 新中式；三个新弹层 + legal 文档（平台利益导向正文，版本 v2026-12-25，含隐私实际数据项）与 consent；`login-screen` 既有用例先勾选再提交。
- [ ] **Step 4:** 测试全绿（含 `login-screen`/`login-layout`/新增）；`vue-tsc` 通过；截图 1600×900 + 844×390。
- [ ] **Step 5:** Commit `feat(client): 登录注册样板、启动层、协议/设置/确认弹层与全局壳层`。

### Task 4: 大厅页

**Files:**
- Modify: `pages/lobby/lobby.vue`, `components/PlayerChip.vue`, `App.vue`（头像 tone 令牌）
- Test: `lobby-modes.test.ts`、`lobby-ux.test.ts`、`lobby-mode-families.test.ts`、`lobby-level-tone.test.ts`、`lobby-prefs.test.ts`、`mode-theme.test.ts`、`panel-texture.test.ts`、`player-chip.test.ts`、`lobby-*.test.ts`

**Interfaces:**
- 顶栏新增「战绩」「设置」入口（复用 `navigateTo(history)` / `SettingsDialog`）；退出走 `GameConfirmDialog`；`.lobby__level-list` 可滚；`.lobby__mode-info` 保持按钮兄弟。

- [ ] **Step 1:** 更新/新增失败测试（战绩/设置入口、退出确认、`.lobby__level-list` 滚动、纸面/色条/宝石档位样式断言、动画 import 接线）。
- [ ] **Step 2:** 运行至红。
- [ ] **Step 3:** 实现大厅新中式布局与弹层（玩家菜单/救助），替换大厅消费素材，`tone="day"`，`@import animations.scss`；同步 `mode-theme`/`panel-texture` 断言。
- [ ] **Step 4:** 测试全绿；截图 1600×900 + 844×390（含 6 档）。
- [ ] **Step 5:** Commit `feat(client): 大厅雅致新中式改版与战绩/设置入口`。

### Task 5: 玩法页 + 匹配 + 好友房 + 规则弹层

**Files:**
- Modify: `pages/game/game.vue`, `components/GameRuleDialog.vue`
- Test: `game-page-entries.test.ts`、`game-friends-layout.test.ts`、`game-rule-dialog.test.ts`、`lobby-ux.test.ts`（玩法页部分）、`game-mahjong-exchange-ui.test.ts`、`game-player-count-ui.test.ts`、`rule-display.test.ts`、`table-hud.test.ts`、`card-counter-purchase.test.ts`（改用 GameConfirmDialog 驱动）、`animations.test.ts`（保留 `anim-float-up` 或同步锚点）、`player-chip` 如涉及

**Interfaces:**
- 顶栏新增「设置」入口（`SettingsDialog`）；记牌器购买确认换 `GameConfirmDialog`；`.game__stage` 可滚兜底；房间列表 wd-* 走 `:deep()` 新中式皮肤。

- [ ] **Step 1:** 更新失败测试（设置入口、购买确认走 `GameConfirmDialog`、`wd-*` 样式、stage 滚动、锚点保持）。
- [ ] **Step 2:** 运行至红。
- [ ] **Step 3:** 实现玩法页新中式布局、匹配态视觉、好友房/记牌器皮肤、GameRuleDialog 改版；`tone="day"`；保留 `.game__match button` 唯一等锚点。
- [ ] **Step 4:** 测试全绿；截图检查（含匹配中/好友房/规则弹层）。
- [ ] **Step 5:** Commit `feat(client): 玩法页、匹配/好友房与规则弹层新中式改版`。

### Task 6: 扑克牌桌与结算（斗地主/跑得快 + 共享组件 + Panel）

**Files:**
- Modify: `components/Panel.vue`、`Seat.vue`、`Hand.vue`、`Card.vue`、`BottomCards.vue`、`PlayArea.vue`、`BidPanel.vue`、`TableHud.vue`、`TurnTimer.vue`、`CardCounter.vue`、`MoreMenu.vue`、`Settlement.vue`、`PdkSettlement.vue`、`table/ddz/DdzBoard.vue`、`table/pdk/PdkBoard.vue`、`pages/table/table.vue`（退出确认）
- Test: `table-*`、`seat-layout`、`table-settlement-ui`、`settlement-*`、`ddz-*`、`pdk-*`、`player-chip`、`panel`、`more-menu`、`card-counter*`

**Interfaces:**
- 牌桌退出确认走 `GameConfirmDialog`；保留 §7.3 不可变契约（`.table__me` 无 background、操作区不浮、结算 ribbon 9-slice、居中 `inset:0+margin:auto`、零计算、揭示时序）。

- [ ] **Step 1:** 更新失败测试（新皮肤样式断言、退出确认、`wd-divider` 样式）；保留行为断言不变。
- [ ] **Step 2:** 运行至红。
- [ ] **Step 3:** 实现新中式牌桌与结算皮肤；`Panel.vue` 纸面 9-slice + 令牌化 rgba；重生成 `panel-*.png`；替换共享素材重绘；`tone="day"`。
- [ ] **Step 4:** 测试全绿；`animations.test.ts` 零定时器；截图（斗地主/跑得快/结算）。
- [ ] **Step 5:** Commit `feat(client): 斗地主/跑得快牌桌与结算雅致新中式改版`。

### Task 7: 麻将牌桌与麻将结算

**Files:**
- Modify: `uni.scss`（`$ftl-color-mj-*` 新值 + 登记/消费 `$ftl-art-emblem-win` 槽）、`components/table/mahjong/*.vue`（10）、`components/MahjongSettlement.vue`
- Test: `mahjong-*.test.ts`、`mahjong-skin.test.ts`、`table-seat-geometry.test.ts`

**Interfaces:**
- 保留 v21 geometry、`--mj-u`、z-index、`mj-settlement__again--redgold` 类名、零计算；`mahjong-skin` 从 `uni.scss` 读真值校验全部前景/背景配对（含毡面 `paper`/`gold-light`）。

- [ ] **Step 1:** 更新失败测试（新配色值、对比度配对、旧红金值禁用、组件样式断言）。
- [ ] **Step 2:** 运行至红。
- [ ] **Step 3:** 实现麻将组件与结算新中式皮肤；重绘 `settle-*` 图标；保持几何/行为不变。
- [ ] **Step 4:** 测试全绿；截图（麻将桌/结算）。
- [ ] **Step 5:** Commit `feat(client): 麻将牌桌与结算雅致新中式改版`。

### Task 8: 历史 / 钱包 / 充值 / 提现

**Files:**
- Modify: `pages/history/history.vue`、`pages/wallet/wallet.vue`、`pages/wallet/recharge.vue`、`pages/wallet/withdraw.vue`
- Test: `history-*.test.ts`、`wallet-*.test.ts`、`panel-texture.test.ts`、`animations.test.ts`

**Interfaces:**
- 历史筛选 `▾` 改 CSS 箭头；提现密码保留 `uni.showModal` 例外；全部数据逻辑/状态不变；改 `$ftl-art-paper-texture`、`tone="day"`、`@import animations.scss`。

- [ ] **Step 1:** 更新失败测试（样式/箭头/import/纹理/状态覆盖，保留行为断言）。
- [ ] **Step 2:** 运行至红。
- [ ] **Step 3:** 实现四页新中式皮肤与状态。
- [ ] **Step 4:** 测试全绿；截图检查。
- [ ] **Step 5:** Commit `feat(client): 历史与钱包/充值/提现雅致新中式改版`。

### Task 9: 收口、全量验证与走查

**Files:**
- Modify: `components/LandscapeStage.vue`（默认 tone 翻 day）、`App.vue`（头像色确认）、旧纹理/旧素材零引用处理、`ASSETS.md`、`deviation-ledger.md`、spec 状态
- Test: 全量 `apps/client/test`；`scripts/verify-mp-main-size.mjs`

- [ ] **Step 1:** 翻默认 tone=day、清理零引用旧素材/旧纹理、S8 残留扫描（旧令牌/旧字面量/`uni.showModal` 只剩提现密码/字符图标）。
- [ ] **Step 2:** 全量 `corepack pnpm -C apps/client test`（除既有 `app-endpoint` 环境失败）、`lint`、`build:h5`、`verify-asset-paths`、`build:mp-weixin` + `verify-mp-main-size`（工具链不可用如实记录）。
- [ ] **Step 3:** Chrome headless 走查截图（1600×900 + 844×390：登录/注册 → 大厅 → 玩法 → 斗地主桌 → 麻将桌 → 结算 → 历史 → 钱包/充提）；按 spec §2.4 记录可达范围。
- [ ] **Step 4:** 更新文档并 Commit `chore(client): UI 焕新收口与验证记录`。

## 自检（写计划后）

- 规格覆盖：令牌/对比度(T1)、素材/预算(T2)、壳层/登录/协议/设置/确认(T3)、大厅(T4)、玩法(T5)、扑克牌桌(T6)、麻将(T7)、周边(T8)、收口(T9) —— 全覆盖。
- 类型契约：`SettingsDialog`/`GameConfirmDialog`/`LegalDocumentDialog` 接口在 T3 定义，T4/T5/T6/T8 只消费。
- 检查点：T3 后 C0 截图确认登录样板；T5 后 C1 确认主链路；T7 后 C2 可选；T9 全链路。
- 已识别的执行顺序：依赖 T1→T2→T3→…→T9；每 task 独立 commit，问题按逆序回滚。

> 计划审查（独立 reviewer）结论已并入上方：manifest.main=33/ALPHA_OVERLAY_EXEMPT/texture-paper、T3 加 panel-texture、T5 加 card-counter-purchase 与 animations、art-slots 槽随消费片 T3/T7 加入、PlayerChip 移到 T4、T1 加 table-bid-bottom 嵌套解析与 ui-tokens 射程、T2 只落新文件不覆盖旧素材。

## 落地记录（2026-12-26）

- 代码提交：`19ebf5d`…`9165f2e`（T1–T9 实现/修复）；版本 `0.1.19/119` 提交 `311713c`（已推送 `dev`）。
- 测试服部署：`deploy-dev.sh` → tag `dev-311713c` → GitHub images 构建（run 51815759651）→ deploy → 钉 IP 复核通过（`/api/health` 200、`/admin/app.js` 与 tag 一致），旧镜像清理完成（保留 `dev-311713c` / `dev-e2ad689`）。
- APK：`HX_CLI=D:/softwares/HBuilderX/cli.exe bash scripts/deploy/pack-apk.sh ssh.yobeeo.com --publish` → exit 0；`deploy/download/ubigame.apk` **20,190,216 bytes**，sha256 `4ba3cd9aeb7d39b6aba1f4f096ca7134ad3bbe6b5c4ac764594435ec9be08819`，版本 `0.1.19/119`，含运行时全屏/Android 原生全屏断言；已替换 GitHub Release `apk-latest` 资产并上传测试服 `/srv/download/ubigame.apk`（SSH 复核 sha256 与本地逐字节一致）。
- 备注：测试服镜像构建发生在 APK 发布之后，edge 镜像已烘入新 APK；mp-weixin 构建已修复但主包 2639.7 KiB > 2048 KiB 的既有共享组件 WXSS base64 重复问题未处理（见 deviation-ledger）。
- 2026-12-26 主题切换部署：`dev@3510881` → tag `dev-3510881` → GitHub images 构建 → 测试服部署与钉 IP 复核通过；保留 `dev-3510881` / `dev-311713c`。APK 本次未重新打包（沿用 0.1.19/119）。
- 2026-12-26 布局对齐：`97fd52a` 对齐方案 A mockup 布局（大厅 1.42fr/1fr 两栏、2 列大玩法卡与档位网格、顶栏按钮左对齐；玩法页横幅 + 场景徽标卡 + 顶栏排序；牌桌绒面与木金桌沿）；定向 278 用例通过；已部署测试服 `dev-97fd52a`。
- 2026-12-26 小屏修复：`0778c6a` 玩法页改顶部对齐 + 紧凑横幅/场次/横排选项（消除文字遮挡与好友房被裁）；大厅选中玩法加金框金晕抬升 + 「已选」徽标；168 定向用例通过；部署 `dev-0778c6a`。
- 2026-12-26 弹层符号对齐：`d72b538` 设置/协议弹层的关闭 × 与音量 −/+ 改为 flex 居中、margin/padding 归零、去 uni-button 默认 ::after 边；62 定向用例通过；部署 `dev-d72b538`。
- 2026-12-26 设计核对补齐：`34f04bc` 玩法页规则/战绩/记牌器补图标、匹配增加脉冲光环；大厅档位水印改金色字印（闲/准/高/豪/尊）；全站次按钮冷灰渐变改深色纸面令牌；227 定向用例通过；部署 `dev-34f04bc`。
- 2026-12-26 素材与组件补齐：`b3335eb` 新增 `scripts/gen-ui-theme-assets.mjs` 重绘方案 A 既有素材（mode×8/family×2/coin/session/icon/钱包/空态/panel×2/jujsidai/countdown/close/徽章/avatar-ring/btn1-2/more×2/settle×21/check-warn）；NoticeStack/ConnectionOverlay/MoreMenu 深色纸面精修；三结算页加胜利印徽；资产/图标/面板测试全绿、H5 构建与 verify-asset-paths 通过；部署 `dev-b3335eb`。
- 2026-12-26 图标排查：`b3335eb` 重绘印章素材时金底色沿用浅米白字导致 `mode-ddz.png`/`mode-sx.png` 等金底图标字形几乎不可见（如同空白）；`9a70693` 改为金底深墨字并修正 `btn1/btn2` 非方形尺寸，已部署 `dev-9a70693`。另：`more-bag.png` 由 `cd2952a` 删除（背包占位按钮退役）。
