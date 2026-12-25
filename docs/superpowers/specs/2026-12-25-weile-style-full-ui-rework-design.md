# 微乐风全流程 UI/交互焕新（登录 → 大厅 → 玩法 → 牌桌 → 结算）设计 spec

> 日期：2026-12-25
> 状态：已实现（T1–T9；见 `docs/superpowers/plans/deviation-ledger.md` 2026-12-25 记录）
> 基准产品：微乐麻将（微乐四川麻将移动版 / 微乐家乡麻将移动版的公开界面）
> 适用分支：`dev`
> 关联文档：`docs/dev-process.md`、`docs/superpowers/specs/2026-12-19-lobby-ux-borrow-design.md`、`docs/superpowers/specs/2026-12-24-ui-polish-p1-p10-design.md`、`apps/client/src/static/ASSETS.md`

## 1. 背景与问题

用户反馈：当前麻将（及整个客户端）体验一般、界面「太死板」。要求以**微乐麻将**为基准，除玩法外，把**从注册/登录到打完对局**的整个流程的 UI 与交互界面都向成熟产品对齐；用户已明确「可以先不考虑版权问题」，并裁决按建议执行：**方案 A（分层重做皮肤 + 全流程重排）+ 素材 S3（先用项目原创生成素材搭骨架、立绘留槽）+ 牌桌也换成明亮国风同主题**。

现状（勘察结论，2026-12-25）：

- **主题**：深蓝夜空底图（`bg.jpg`）+ 深蓝半透明面板 + 金按钮；`LandscapeStage.vue` 在底纹之上**无条件**铺一层深蓝径向暗化遮罩 `.stage__scrim`（中心 `rgba($ftl-color-night,.50)` → 边缘 `rgba($ftl-color-night-deep,.72)`，上下再加深 0.22）——换亮色底图后若不同步改它，亮色方向会被直接压回脏蓝夜景；竖屏旋转提示用白字，亮底上会读不清。麻将桌是深红金皮肤（`$ftl-color-mj-*`）。整体观感偏「后台管理 / 开发者工具」，缺少游戏感。
- **登录页**：单列居中表单 + 深蓝面板，无插画/角色/IP；注册态最多 5 个字段（含邀请码）纵向压高度；滚动归属是**整列 `.login`**（面板内滚会把提交按钮裁掉，Task 2b 实测），`.btn--ghost` 必须是 `.login` 直接子元素；移动端横屏不设 `inputmode="tel"`（防悬浮键盘盖住卡片）。
- **大厅**：[lobby.vue](apps/client/src/pages/lobby/lobby.vue) 顶栏 + 左「选择玩法」（分类页签 + 两列变体网格 + 最近玩过）+ 右「选择底分」（免费/金币场切换 + 2 列档位卡），信息完整但全是同一种深蓝卡片 + 文字列表；`.lobby__levels` / `.lobby__level-list` **没有纵向滚动兜底**，当前 6 档已接近可用高度上限（右栏约 470px）。
- **玩法页**：[game.vue](apps/client/src/pages/game/game.vue) 顶栏 5 个文字按钮 + 中央「场次名 / 底分 / 开始游戏 / 好友房」四件，匹配中只是文字 + 三个点；`.game__stage` 居中且无滚动；好友房/规则/记牌器/等待提示都是同样的深蓝面板弹层；`game.vue` 本身在**主包**却用 `backdrop="table"`（分包图 `bg_table.jpg`，微信分包下载前取不到，2026-10-13 已登记接受）。
- **牌桌**：`DdzBoard` / `PdkBoard` / `MahjongBoard` 与共享组件（`Seat` / `Hand` / `PlayArea` / `BidPanel` / `TableHud` / `TurnTimer` / `Settlement` / `PdkSettlement` / `MahjongSettlement` / `MoreMenu` / `NoticeStack` / `ConnectionOverlay` / `Panel` 等）视觉偏平面、反馈安静；结算根是 `Panel.vue`（深蓝 `background` + `panel-{blue,orange}.png` 9-slice，颜色字面量非令牌，现有闸不会报）。`MahjongBoard.vue` 实际已走 `$ftl-color-mj-*` SCSS 令牌（`uni.scss` 注释里「内联 JS 色值同步」已过期，S6 以实测为准，不要造不存在的同步任务）。
- **历史/钱包/充值/提现**：同一套深蓝面板，同样偏「系统页」。
- **动效接线现状**：`animations.scss` 只能被组件 `@import`（不能进 `uni.scss`）；目前 `login.vue` / `lobby.vue` / `history.vue` / `wallet/*.vue` **都没有** `@import`，直接挂动画类会「定义存在但真机不生效」且 jsdom 单测全绿（假绿）。
- **微乐可借鉴点**（对照 App Store 公开截图，参考图存 `.superpowers/research/weile-mj/`，仅作研究、不入库）：明亮暖色（天蓝/奶白/翠绿/金色）、大面积圆角卡片与粗描边、渐变与高光、玩法/档位卡带主题色与玉牌印徽/徽章、大图标入口、角色插画与氛围元素、按钮大而立体、反馈热闹；不可照搬点：本仓没有服务端数据源的运营/商业化入口（活动、签到、月卡、商城、赛事、段位、在线人数、省份地图等）。
- **仓库既有硬约束（必须继续满足）**：`uni.scss` 是 design token 唯一真源且 `.vue`/`.scss` 样式块禁止裸 hex（注：机械闸当前只扫 `.vue` 的 `<style>` 块，不扫模板/脚本内联，计划和 S8 要用扩展扫描或约束补齐）；禁止 `1px`（一律 `$ftl-hairline` = 2px）；尺寸一律 `px` 设计像素、禁止 `rpx`；`line-height` 无单位、禁 `em/rem/vw/vh/pt`；牌桌区（`src/components/**` + `src/pages/table/**`）禁止 `setTimeout/setInterval`；动效起始态不得用 `opacity: 0`、错峰走内联 `--ftl-delay`、必须有 `prefers-reduced-motion` 降级且播完归还 transform（`.anim-deal-in` 必须 `backwards`，不能用 `both/forwards` 压住状态 transform）；客户端只依赖 `@fight-the-landlord/protocol` 与 `vue`/`pinia`/`socket.io-client`；素材有体积预算（`asset-budget.test.ts`：`main/ui` 768 KiB、`table/ui` 400 KiB、`table/mahjong` 1250 KiB、`table/audio` 2048 KiB 等），主包直接关系微信 2MB 配额（`ASSETS.md` 的 1,681 KB 是 2026-10-12 旧实测，且其 `table/audio` 行与代码已漂移，S1 重新测量并校正）；底图只能由 `LandscapeStage.vue` 的 `<image class="stage__backdrop">` 铺设（App 发布态 `file://` 下内联绝对 `url('/static/...')` 不加载）；画布最小设计尺寸 1334×750（`useLandscapeCanvas.layoutMetrics`）。

## 2. 目标与非目标

### 2.1 目标

1. 用**同一套明亮国风休闲视觉语言**覆盖从登录/注册到结束一局的全流程（含历史/钱包等周边页），让界面从「系统页」变成「游戏」。
2. 布局与交互节奏向微乐靠拢：大而清晰的层级、游戏化卡片、插画与玉牌印徽、明确的按压/选中/等待/结算反馈、成体系的 CSS 动效。
3. 质感差距最大的登录/大厅/玩法页先落地样板供用户目视确认，再推牌桌与周边。
4. 全程不改业务逻辑、协议、服务端、配置中心、数据库、admin；保留全部现有功能、文案、数据真实性（不造后端没有的数据）。

### 2.2 非目标（不做）

- 不新增任何后端字段/协议/接口、不新增服务端能力；不接活动/签到/月卡/商城/赛事/段位/图鉴/直播/客服/在线人数/排行榜/省份地图等微乐入口。
- 不引入新 npm 依赖；不引入新音频素材（沿用既有 `sfxOn` 音效与麻将语音；不新造语音开关）。
- 不修改任何游戏规则与牌局逻辑（斗地主/跑得快/麻将/红中/山西/广东等）、不修改计分/结算/金币/充值/提现/广告/邀请码业务语义、不改 `packages/protocol`。
- 不重绘麻将牌面（`pages/table/static/mahjong/` 146 个文件保持不动）与扑克牌面（`table/static/cards/` 保持不动）；只改牌桌表面/组件/背景。
- 不改变牌桌几何布局（`mahjong-layout-v21.ts` 的 rects/cols/rows 等纯函数与 `--mj-u` 缩放模型保持；斗地主/跑得快牌桌现有区域布局与固定尺寸令牌保持）—— 牌桌只做换肤 + 反馈动效，并遵守 §7.3「牌桌不可变契约」。
- 不使用任何第三方素材或抓取微乐素材（素材继续走项目原创生成脚本，`ASSETS.md`/`THIRD-PARTY-NOTICES.md` 口径不变）；为后续替换更高保真立绘预留槽位（S3 策略）。
- 不做竖屏布局（App 锁横屏；H5 竖屏只保留既有旋转提示）；不做深色模式；不提供旧皮肤开关。
- **不新增主包大图解决微信 game 页分包底图问题**：维持 2026-10-13 已登记限制（mp-weixin 未进桌时 game 页取不到 `bg_table.jpg`，透出舞台兜底色）；本计划把 `LandscapeStage` 兜底色在 day 模式改为明亮天空渐变令牌并加页面装饰，保证不出现难看的空白。
- **微乐有、但本仓没有服务端能力/数据源、本次明确不做（对照审查结论 + 用户 2026-12-25 裁决）**：
  - 登录/注册：用户确认**不做**短信验证码、一键登录/微信登录、忘记密码/找回密码；头像上传与真实头像 URL 不做（现为确定性首字头像 + 头像环）。
  - 牌桌社交：用户确认**本次不做**快捷语、表情/互动贴纸、战绩分享；语音聊天、角色皮肤/专属特效/头像框商城、观战亦不做（角色立绘留槽后续换素材，见 S3 策略）。
  - 大厅运营：活动中心、签到、任务、月卡、商城、背包、邮件、公告、好友/亲友圈、排位段位、排行榜、赛事、省份地图、在线人数/热度。
  - 其他：用户确认**本次不做**新手引导/残局教学；结算金币飞入/数字滚动连续动画（需 JS 时钟，违反牌桌/组件区零定时器纪律，改用 CSS 错峰 + 静态定值）；3D 透视牌桌与角色立绘（S3 已授权留槽后续替换）。
  - **用户 2026-12-25 明确要求新增**（覆盖此前排除项）：① 用户协议与隐私政策（勾选 + 文档 + 客户端同意记录，D24）；② 大厅/玩法页入口级设置（音乐/音效/震动/音量，D25）。
  - 其余若用户需要，均为独立的新需求（涉协议/服务端/素材），不在本片范围。

### 2.3 成功标准

- 用户目视走查（真浏览器截图，必要时测试服 H5）认可登录、大厅、玩法页、牌桌、结算全链路「像游戏、不死板」，与微乐参考的整体气质（明亮、圆润、有层次、有反馈）接近，同时布局/信息不劣化、可用性不下降。
- 全量自动验证通过（除既有环境失败 `app-endpoint.test.ts`）：客户端单测、`vue-tsc`、`build:h5`、`verify-asset-paths`、素材预算与源码闸；**主包体积硬目标**：`mp-weixin` 主包 ≤ 2048 KiB（S1 提供可重复脚本闸；S8 记录实测值，工具链不可用则如实记录未跑）。

### 2.4 覆盖渠道与验收方式

- **视觉验收主渠道**：H5（桌面 Chrome headless 1600×900 与手机横屏视口 844×390）+ Android App（可选，收口阶段按需真机/APK 走查）。
- **mp-weixin**：功能不破坏、主包不超 2 MB；视觉对齐以 H5/App 为准；game 页分包底图限制维持已登记边界（见 2.2）。
- **检查点交付物**：本地构建的 H5 + Chrome headless/CDP 截图（登录/注册各态、大厅免费/金币/玩法切换、玩法页/匹配/好友房/规则弹层、各牌桌与结算）；C0/C1 截图经用户确认后再推进；测试服部署（`scripts/deploy/deploy-dev.sh`）用于用户可点击走查（环境/时间允许时执行，非硬前置）；C1 不做 APK 构建，收口阶段按需。
- **走查射程（诚实版）**：登录/大厅/玩法/好友房/规则等静态可达页面走真实构建 H5（本地 mock/既有探针栈，与 2026-12-24 走查同口径）；牌桌与结算优先用既有 `browser-e2e.mjs`/机器人对局可达状态截图，随机不可控的完整麻将对局事件（碰/杠/胡全流程）不设为硬门槛——不可稳定复现时用组件夹具/测试截图补足并在报告里如实登记；动画中间帧不作观感判据，截图取稳定态。

## 3. 方案与用户裁决

| 方案 | 内容 | 取舍 | 结论 |
|---|---|---|---|
| **A 分层重做皮肤 + 全流程重排（选）** | 新建视觉令牌与基础样式/动效层；把主题从深蓝夜空换成明亮国风休闲；逐屏重排登录、大厅、玩法/匹配、好友房、牌桌、结算、历史/钱包；保留全部业务逻辑、协议、store、路由、文案锚点；分片提交、按逆序回滚 | 工作量最大、涉及大量源码闸测试更新；但可分批验收、可回滚、最终效果最完整 | **用户裁决采用** |
| B 并行新建一套微乐风页面（`xx2` + 开关） | 旧页保留、新写一套页面 | 逻辑重复、维护双份、探针/测试锚点重建、与单根/源码闸纪律冲突、周期最长 | 否决 |
| C 只换视觉皮 | 只换配色/圆角/图标/背景，不动布局与交互节奏 | 最快但信息架构与交互仍是表单风，离微乐差距明显 | 作为 A 的子步骤（基座）吸收，不单独作为终态 |

素材策略用户裁决按建议走 **S3**：

- **S1** 生成脚本原创插画/图标/玉牌印徽（选定）：可控、可复现、预算内，与仓库既有 `scripts/gen-ui-icons.mjs` / `gen-ui-art.mjs` 一致；精细度不及微乐 3D 立绘。
- **S2** 用户提供素材/设计图（后续可选）：本 spec 为登录主视觉、玉牌印徽预留可替换槽位与文件命名；将来同名覆盖即可。
- **S3** 先用 S1 搭好结构与动效，角色/立绘位留槽、后续换 S2 素材（选定）。

## 4. 视觉方向与设计语言（「方案 A · 墨玉鎏金」，2026-12-26 用户选定）

> 纯原创方向，由开发方定为默认（用户已授权「按建议来」）；首版 Demo 骨架图（卡通风）经用户反馈「太卡通、需要稍微正式一点」后已改为本方向并重画骨架图；S2 样板出来后经检查点 C0 由用户目视确认/纠偏。

- **气质**：清雅新中式棋牌——宣纸米白、青玉/黛蓝/朱砂的稳重配色、细金线、宋体标题、云雾山水与玉牌印徽；**克制、正式、耐看**，不走糖果色/粗黑描边/大眼睛卡通玉牌印徽/emoji 的萌系路线；也不是夜色深蓝或旧红金。
- **配色（方案 A · 墨玉鎏金，2026-12-26 用户选定；值只定义在 `uni.scss`）**：
  - 底：`$ftl-gf-sky-1: #0b211c`、`$ftl-gf-sky-2: #143d32`、`$ftl-gf-sky-3: #0a1815`；面板/卡面：`$ftl-gf-paper: #173f34`、`$ftl-gf-paper-deep: #0f2c25`；浅色文字：`$ftl-gf-ivory: #f0e6cf`、`$ftl-gf-ink: #f0e6cf`、`$ftl-gf-ink-soft: #cdbfa3`、`$ftl-gf-ink-muted: #b3a68f`；金底深字：`$ftl-gf-ink-on-gold: #113d33`；描边：`$ftl-gf-outline: #b88f46`。
  - 主色青玉：`$ftl-gf-jade: #17705a`、`$ftl-gf-jade-deep: #0f5f49`、`$ftl-gf-jade-light: #7fb7a5`；黛蓝：`$ftl-gf-azure: #3b6e93`、`$ftl-gf-azure-deep: #2c5573`；朱砂：`$ftl-gf-vermilion: #a84838`、`$ftl-gf-vermilion-deep: #8a3427`；鎏金：`$ftl-gf-gold: #c99a3e`、`$ftl-gf-gold-light: #e7c98a`、`$ftl-gf-gold-deep: #8f6a26`；木色：`$ftl-gf-wood: #5a3d29`、`$ftl-gf-wood-deep: #3e2a1c`。
  - 牌桌毡面三档：`$ftl-gf-felt-1: #1f6b58`、`$ftl-gf-felt-2: #185446`、`$ftl-gf-felt-3: #113d33`。
- **可读性契约（全局，可机械测，`gf-palette.test.ts`）**：功能文字 ≥4.5:1、大字/图标 ≥3:1；已核对配对：
  - 面板/卡面（`paper` #173f34 / `paper-deep` #0f2c25）：`ink`/`ivory`（9.42/12.03）、`ink-soft`（6.44/8.23）、`ink-muted`（≥4.88）、`gold-light`（7.30）、`jade-light`（5.13）；
  - 金底：`ink-on-gold` on `gold`（4.70）/`gold-light`（7.54）；
  - 承载 `ivory` 字的按钮/徽章：`jade`（4.83）、`jade-deep`（6.15）、`azure-deep`（6.38）、`vermilion`（4.64）、`vermilion-deep`（6.51）、`felt-1`（5.13）；
  - 毡面小字：`ivory`（felt-1 5.13 起）；`gold-light` 只用于 felt-2/3（5.48/7.54）；`felt-1` 不用 `gold-light`（3.97）/`gold`（2.48）；`paper` 是深色面，不作浅字色。
- **语义色用法**：主操作（登录/注册/开始游戏/再来一局/确认）= 青玉 `jade→jade-deep`；奖励、选中、高亮、胜方、王冠 = 鎏金 `gold-light/gold`（不用于正文底）；危险、退出、胡、失败/扣分、危险确认 = 朱砂 `vermilion→vermilion-deep`；辅助、提示、信息、负方/次要操作 = 黛蓝 `azure→azure-deep` 或纸面/细描边；同一类操作不得跨页面混用主色与金色。
- **字号与密度**：信息文字最小使用既有 `$ftl-font-sm`（26px 设计像素），主要文案 `$ftl-font-md` 及以上；确需更小字阶只可为非必需角标/水印并 ≥20px 且不承载必需信息；**骨架图的字号/密度只是示意，实现不得照抄**——实际排版一律走现有 `$ftl-font-*` 令牌并在 844×390 真机缩放（k≈0.52）下走查；放不下时减标签/副文案或改用滚动，不得缩小字号硬塞。
- **形状与质感**：中等圆角（卡片 14–18px、按钮/页签 10–14px）；`$ftl-hairline`(2px) 暖金棕细描边（不用粗黑棕描边）；柔和投影 + 细金色内描边/顶部 1px 高光；按钮做轻量立体（底边 3px 压感），不做夸张玩具厚边；纸面纹理克制；标题用宋体（系统宋体优先：`STZhongsong/SimSun/Songti SC/serif`，无宋体端回退无衬线但保留字重/字距）；不依赖 emoji 作图标。
- **抽象色阶**：玩法卡以宣纸底 + 左侧主题色条 + 同色系图标印章，不再整卡糖果渐变；档位卡用沉稳宝石色阶（青玉/黛蓝/黛紫/鎏金/朱砂），细金边 + 大号宋体场次名 + 文雅单字水印（闲/准/高/豪/尊/王）代替卡通贴图；整体降低饱和度与光泽感。
- **插画与印徽**：取消大眼卡通吉祥物；改用**原创玉牌印徽**（青玉牌 + 鎏金细边 + 宋体「發」字 + 小朱印「优」，`emblem-jade.png`，以及胜利版 `emblem-win.png`）作为登录主视觉中心、空态/匹配/结算的小型点缀（≤150px，克制不喧宾夺主）。登录/大厅背景为原创**山水云雾国风场景**（淡青天、水墨远山、云带、细金线云纹、线描亭台、淡金水波；低饱和、留白；无灯笼/卡通浮牌等喧闹元素）。后续高保真角色立绘可走 S3 槽位替换。
- **图标**：统一为线描/印章式图标（单字印章或简洁线性图形，青玉/鎏金配色）；重绘现有 `mode-*`×8、`family-*`×2、`level-emblem-*`×5、`icon-*`、`settle-*` 等（保持文件名/尺寸约定）；新增见 D4 清单。主包页面不得引用分包图标。
- **牌桌**：深青玉毡面（`felt-*`）+ 胡桃木桌沿 + 细金内线 + 米白细边牌面/面板；操作键用青玉/黛蓝/朱砂/米白四档沉稳配色；麻将桌由旧红金改深青玉；牌面沿用现有素材（手牌/牌河容器只做阴影与描边调整）。所有纯装饰层（水印、光晕、云纹、金粉）必须 `pointer-events: none` + `aria-hidden="true"` 且在交互元素之下，不得包住/遮挡按钮与 info 入口。
- **立绘槽（S3）**：新增 art slot —— `$ftl-art-hero-login`（**默认 `none`**，登录页用 CSS 圆环/云纹 + `emblem-jade.png` 构成主视觉；将来有高保真主视觉图时只换槽位/同名覆盖）、`$ftl-art-emblem-jade`、`$ftl-art-emblem-win`（指向原创生成图）；缺图/槽为 `none` 时组件退到 CSS 渐变底（不白屏）。大立绘优先用 `<image>` + 显式宽高 + 容器渐变兜底（`<image>` 在 App 发布态已有验证），如用 CSS 槽位须在 App 发布态真机/包体走查一次。

## 5. 决策表

| # | 决策 | 结论 | 理由/边界 |
|---|---|---|---|
| D1 | 总体方案 | 方案 A 分层重做 + 全流程重排；素材 S3；牌桌同主题换雅致新中式 | 用户裁决「按建议来」 |
| D2 | 视觉主题与令牌 | 「雅致新中式 · 青玉鎏金」；新增 `$ftl-gf-*` token 族（§4）+ `$ftl-radius-xl` 等圆角/阴影/字阶补充。旧令牌处置：通用语义令牌（`primary/surface/text/border/danger/accent/info/success/warn`）保留；`$ftl-color-gold*`/`$ftl-color-night*` 保留定义但**迁移页不得再引用**（S8 加「页面/组件零引用」源码断言；`App.vue` 头像色改新令牌）；`$ftl-color-mj-*` 在 S6 更新值、名字保留；纹理：新增 `$ftl-art-paper-texture`（新纸纹），旧 `$ftl-art-panel-texture` 保留给未迁移页，S8 确认零引用后清理/退役 | 新令牌层避免一次性改全局值；token 单一真源、禁止裸 hex；避免新旧金色语义混用 |
| D3 | 数据与协议 | 纯客户端改动；不新增/修改协议、服务端、配置、admin、数据库；不造后端没有的数据 | 仓库红线；用户要求只做 UI/交互 |
| D4 | 素材与冻结清单 | 全部由扩展后的生成脚本原创产出（`scripts/gen-ui-art.mjs`、`scripts/gen-ui-icons.mjs`，可新增 `scripts/gen-ui-emblem.mjs`）；生成物入库；更新 `ASSETS.md`、`ui-icons.json`、`verify-asset-paths.mjs` 与相关测试。清单见下 | 延续 2026-12-23/24 体系；同名覆盖降低改动面 |
| D5 | 素材预算 | `main/ui` 预算 768 KiB → **896 KiB**；`table/ui` 维持 400 KiB；`table/mahjong`、`table/audio` 不动；新素材逐文件上限见 D4；`ui-art.test.ts` 所有旧阈值（含正/负对照里的硬编码 130/190 等）统一改表；`asset-budget.test.ts` 同步；S1 增加 `scripts/verify-mp-main-size.mjs`（构建后统计 mp-weixin 主包，>2048 KiB 退出非 0），S8 必跑并记录；实测超限时优先压 JPEG/降 logo/退役零引用旧图，不突破 2 MB | 现主包 UI 612.1 KiB；按 D4 上限估算新总量约 745 KiB（含余量）≤ 896；总包 2 MB 为硬目标 |
| D6 | 立绘槽 | 新增 `$ftl-art-hero-login`（默认 `none`，CSS 圆环/云纹 + emblem 兜底）、`$ftl-art-emblem-jade`、`$ftl-art-emblem-win` 三个槽位（`art-slots.test.ts` 登记）；玉牌印徽优先 `<image>` + 显式宽高，CSS 槽位兜底渐变；App 发布态验证一次 | S3 策略；方便将来替换高保真立绘 |
| D7 | 动效体系 | 全部 CSS 动画：新增动画只动 `transform`/`box-shadow`，禁止起始 `opacity: 0`；错峰用 `--ftl-delay`；新增动画全部纳入 `prefers-reduced-motion` 降级块；入口动画只能用 `backwards`（或挂在无持久 transform 的容器上），不得用 `both/forwards` 压住状态 transform；牌桌区零 JS 定时器；动效不承载功能/状态；**禁止在 uni-button 宿主上用 `::before/::after` 做扫光**（既有坑），改真实子元素/固定层（`pointer-events:none` + `aria-hidden`）；`.btn--primary` 只用 `background:` 简写，禁止 `background-image/background-size`（并扩展 `table-bid-bottom.test.ts` 的贴图闸为能剥离嵌套规则的解析器 + 正负对照）；**任何模板使用 `anim-*`/新动画类的 `.vue` 必须 `@import` `animations.scss`**（新增接线闸） | 既有 `animations.test.ts` 纪律 + 审查高 1/2/3 |
| D8 | 锚点与不可变契约 | 保留全部既有 class 名、按钮/标签文案、`aria-label`、关键 DOM 顺序与父级关系、事件语义、弹层关闭方式（裸 click + `@click.stop`，禁用 `.self`）；具体父级锚点：`.login > .btn--ghost` 直接子元素、`.login__field input` 顺序、`.game__bar .btn` `margin:0` 规则、`.game__waitprompt-layer` 是 `.game` 直接子元素且不在 `.game__stage` 内、`.game__match button` 唯一、`.lobby__player-entry` 与 `.wallet-entry` 兄弟、`.lobby__mode-info` 仍是 `.lobby__mode-wrap` 内按钮的**兄弟**（右上角，不与新勾标重叠）。只改样式/布局容器时同步更新被影响的源码闸测试；不改业务函数与 store 调用。既有 z 序保持：lobby/game 规则弹层 10、牌桌规则弹层 16、NoticeStack 15、ConnectionOverlay 20 | 数百条行为/源码测试锚在现有结构上；行为测试必须原样绿 |
| D9 | 登录布局 | 改用**双栏**（左主视觉/玉牌印徽/logo，右表单卡片）；覆盖 2026-09-27「单列居中」旧裁决（新用户指令优于旧决定）。**滚动归属**：内容超高时滚**整列 `.login`**（`overflow-y:auto`），`.login__panel` 不设 `max-height/overflow`；`.btn--ghost` 仍是 `.login` 的直接子元素（网格跨列）；手机号框保持不设 `inputmode="tel"`；`.login__logo` 品牌位仍只保留图标不重复应用名文字；注册态最多 5 字段须在 1334×750 与 844×390 手机横屏视口可完成 | 提升「游戏感」的主要位置；保留既有验证/邀请码逻辑 |
| D10 | 大厅布局 | 保留左右两栏信息架构（左玩法分类+网格+最近玩过；右场次切换+档位卡），改为雅致新中式卡片：玩法卡宣纸底+左侧主题色条+印章图标+选中金边/勾标（勾标放右下/左上，**不与右上 info 重叠**）；档位卡五档沉稳宝石色阶（青玉/黛蓝/黛紫/鎏金/朱砂）+细金边+宋体场次名+单字水印+锁态；顶栏改为米白细金线玻璃条。**滚动兜底**：`.lobby__level-list`（或右栏内容区）加纵向滚动，确保 6 档/奇数档位在 1334×750 全部可达（1/5 张时 2 列网格自然左对齐） | 不动已有交互流（点卡只选中、点档位进玩法页）；降低行为测试风险 |
| D11 | 玩法页布局 | 改为「关卡页」结构：顶栏（返回/规则/战绩/记牌器图标按钮 + 玩法名）/ 中央玩法主视觉横幅 + 场次大卡（场次名/底分）/ 沉稳立体「开始游戏」/ 好友房次级卡；匹配中加脉冲环与动态点（仅视觉，文案与计时沿用现有）；人数/换三张分段改圆角分段页签。**高度预算**：1334×750 下中央区总高 ≤ 可用高（约 620px），超出时 `.game__stage` 内纵向滚动兜底（不裁掉主按钮）；`backdrop="table"` 保留（新中式 `bg_table` 兼顾玩法页与牌桌；mp 限制见 2.2） | 保留 `.game__match button` 唯一性、`.game__friends-open` 门控等测试约束 |
| D12 | 弹层与共享组件归属 | 见 §6 组件→切片表：`NoticeStack`/`ConnectionOverlay` 随 S2；`GameRuleDialog` 随 S4；`Panel`（新增纸面 9-slice/重生成 `panel-*.png`、去掉 `rgba(...)` 字面量改令牌）随 S5；`PlayerChip` 随 S3；牌桌共享组件随 S5；麻将组件随 S6。全部换浅纸色/国风面板 + 统一标题栏/关闭键（保留文本）。z 序按 D8 既有合同不变 | 避免 C0/C1 截图里残留深色共享组件；`Panel.vue` 不再漏项 |
| D13 | 牌桌换肤 | 斗地主/跑得快/麻将桌与共享组件全部换雅致新中式：深青玉毡面、胡桃木桌沿+细金内线、米白细边面板、青玉/黛蓝/朱砂/米白沉稳操作键；麻将 `$ftl-color-mj-*` 更新为新色值（先核对实际引用，`MahjongBoard` 已走令牌，若确无内联色值则只改令牌），`mahjong-skin.test.ts` 改为**从 `uni.scss` 读真值**计算全部前景/背景配对（≥4.5，至少含四个 seat 色、cream、muted、status、positive、gold、ink 对 felt 三档与 lacquer/bar），并保留「旧色值禁用」扫描（查旧 hex/rgb 值，不只查令牌名）；v21 几何 layout、`--mj-u`、各层 z-index 不变；牌面素材不变 | 几何/规则零风险；换肤可回归验证 |
| D14 | 结算演出 | `Settlement` / `PdkSettlement` / `MahjongSettlement` 增加错峰入场、标题绶带/细金边、分数行层级、主按钮沉稳立体；数字仍逐字来自服务端（零计算）；不新增基于时间流的状态机（沿用既有揭示延迟 composable）；**保留**：`.settlement__ribbon` 的 9-slice `border-image` 锚点、结算居中用 `inset:0 + margin:auto`（不得改 transform 居中，`anim-settlement-in` 的 `both` 末帧会压掉）、`mj-settlement__again--redgold` 类名作锚点仅换令牌值 | 守住 F02 零计算与结算时序契约 |
| D15 | 周边页面 | 历史、钱包、充值、提现统一换肤，保留所有数据逻辑、状态映射与锚点；`wallet/history` 从旧纹理切到新 `$ftl-art-paper-texture`（同步 `panel-texture.test.ts`） | 全流程一致 |
| D16 | 测试与闸加固 | 每片 TDD（先红后绿）+ 独立代码审查 + 真浏览器截图走查；S1 加固：新动画通用闸（reduced-motion 全覆盖、起始无 opacity:0、属性白名单、fill-mode、import 接线、带既有例外白名单）、贴图闸嵌套解析、新调色对比度闸、裸色/1px 扫描扩到新文件模板/脚本或显式声明射程、素材/预算/核心清单闸；探针/源码闸新增断言（见 §7） | dev-process 要求；对抗审查指出多处假绿风险 |
| D17 | 已知边界 | 生成矢量插画的精细度低于微乐 3D 商业美术（S3 已授权）；牌面素材不重绘；不新增音效；mp-weixin game 页分包底图限制维持；完整随机的麻将对局浏览器走查不设硬门槛；真机 APK 按需；`ASSETS.md` 与代码漂移在 S1/S8 校正 | 如实登记 |
| D18 | 渠道与主包 | 视觉验收以 H5/App 为主；mp-weixin 功能不破坏 + 主包 ≤2048 KiB 机械闸（S1 新增脚本，S8 必跑记录）；不为 game 页新增主包底图 | 控制主包体积；延续已登记限制 |
| D19 | 检查点与交付 | D0（实现计划前：Demo 骨架图 6 屏交用户确认，D26）→ C0（S2 后，登录页截图目视确认风格）→ C1（S4 后，主链路截图确认再进牌桌）→ C2（S6 后可选牌桌确认）→ S8 全链路走查；截图本地 Chrome headless；测试服部署用于用户点击走查（可行时） | 提早暴露方向偏差，避免 S1–S4 成组返工 |
| D20 | 原生对话框与确认交互（对照微乐补漏） | 新增共享 `GameConfirmDialog.vue`（新中式确认弹层：标题/正文/取消/确认，遮罩裸 click + 面板 `@click.stop`，纯客户端、复用既有回调语义），替换三处系统弹窗观感：① 牌桌进行中返回确认（原 `uni.showModal`，文案逐字保留）；② 玩法页记牌器购买确认（原 `uni.showModal`，保留 `requestId`/幂等/待确认记录逻辑与测试语义）；③ **新增**大厅「退出」二次确认（"确定退出当前账号？" 取消/退出；原为点退出直接登出，防误触）。**例外**：提现密码输入继续用 `uni.showModal({editable,inputType:'password'})`（平台安全输入/横屏软键盘风险，S7 只换周边样式并登记为有意例外）。所有涉及 `uni.showModal` 的单测同步改为驱动 `GameConfirmDialog`（按钮/回调语义等价） | 微乐式全流程不应在关键节点弹出白色系统框；同时避免为密码输入自造键盘风险 |
| D21 | 状态覆盖与启动/加载态（对照微乐补漏） | **状态矩阵**：所有页面/组件必须按 §8.1 清单覆盖 loading/empty/error/offline/locked/disabled/busy/pressed/selected/urgent/waiting/reconnect 等既有的每个状态，不允许只换默认态；**启动闪屏**：S2 登录页在 `auth.page !== 'login'`（本地有令牌、即将对齐跳大厅）时只渲染品牌启动层（新 logo + 玉牌印徽/加载点，纯 CSS 动画、无新定时器/网络），避免登录表单闪一帧；大厅/玩法/历史/钱包既有「加载中/失败/空」状态全部换新皮肤文案样式；结算延迟揭示/锁定态按原时序展示新皮肤 | 提升全流程连贯感，避免「静态页换了、状态页还是旧的」与冷启动闪表单 |
| D22 | 组件库控件与字符图标（对照微乐补漏） | `wot-design-uni` 控件（玩法页房间列表 `wd-cell-group`/`wd-cell`/`wd-tag`/`wd-loadmore`、三个结算的 `wd-divider`）不自动吃新令牌：在 S4/S5/S6 用 `:deep()` + wot CSS 变量（或在不破坏测试锚点/行为前提下换成原生 `view`）统一成纸面/新中式标签；历史页筛选下拉字符 `▾` 用 CSS 画箭头图标（不新增素材），并统一下拉面板/遮罩/展开态；巡检全仓剩余字符图标（如 `×`/`✓` 等）只在既有文本锚点允许处保留 | 组件库默认白底灰字会破坏新皮肤一致性；`▾` 等字符在缩放画布上观感差 |
| D23 | 大厅显性入口（对照微乐补漏） | 顶栏在身份/金币/救助/退出之外**新增可见的「战绩」图标入口**（复用 `icon-history.png` 与现有历史页 `navigateTo`，不新增路由/接口；原头像菜单里的「历史战绩」保留，测试锚点不变） | 微乐主界面直接可见战绩；当前本仓只能点头像→菜单，路径过深 |
| D24 | 用户协议与隐私政策（用户 2026-12-25 要求） | **纯客户端**：新增 `src/legal/documents.ts`（文档版本号 + 用户协议/隐私政策正文，平台利益导向：账号归属与使用规范、虚拟货币/道具规则与提现边界、禁止外挂/作弊/多开/套现/扰乱秩序及处罚（警告/冻结/封禁/没收违规所得/追偿）、用户内容与授权、服务变更中断与免责/责任限制、赔偿与追偿、通知与送达、协议更新/生效/终止、可分割性、争议解决与管辖、未成年人保护；隐私政策如实覆盖手机号/昵称/登录令牌、设备标识与防作弊信息、对局记录、充提/订单、广告 SDK（Sigmob/uni-ad）、日志与安全、存储/保留/删除、用户权利与联系方式、第三方共享清单）；新增共享 `LegalDocumentDialog.vue` 全屏/大面板滚动阅读（用户协议/隐私政策两个入口）；登录与注册态新增**默认不勾选**的同意行「我已阅读并同意《用户协议》和《隐私政策》」，未勾选提交拦截并通过 NoticeStack 提示「请先阅读并同意用户协议和隐私政策」；同意后本地记录 `ftl.legal.consent`（`{version, acceptedAt, userId}`，版本变化需重新确认）；设置弹层与登录页均可查看两份文档。**上线前需法务终审**；服务端留痕（同意时间/IP/版本）列为后续可选加强，不在本片。登录相关既有测试统一改为先勾选再提交（正负对照：未勾选不发请求） | 用户要求「你来加，按平台利益最大化加」；合规与平台风险控制；纯客户端不破协议边界 |
| D25 | 大厅/玩法页入口级设置（用户 2026-12-25 要求） | 新增共享 `SettingsDialog.vue`（纸面新中式面板：音乐/音效/震动三个开关 + 音量 −/+ 档位（0.25 步进），与牌桌 MoreMenu 设置区同一语义/持久化，走既有 `audio`/`haptics` API，不新增存储键/协议）；大厅顶栏与玩法页顶栏各加一个齿轮入口按钮（新主包图标 `icon-settings.png` 56×56；文本/aria-label「设置」）；牌桌保留 MoreMenu 内设置区（S5 换新肤）；设置弹层内加「用户协议」「隐私政策」查看入口（D24）。**哑组件**：值由宿主从音频/触感层读取后喂入、变更 emit 给宿主持久化（与 MoreMenu 同纪律），便于单测与多端一致 | 用户要求「在大厅/玩法页也加入口级别的设置（音乐/音效/震动）」；复牌桌既有设置能力，不造新能力 |
| D26 | Demo 骨架图（用户 2026-12-25 要求） | 实现前先产出**一次性 spike**（不入主流程、不写测试、标注 throwaway）：`.superpowers/weile-mockup/` 下静态 HTML/CSS 骨架图（1600×900，含登录、大厅、玩法、斗地主桌、麻将桌、结算 6 屏，用 §4 配色/圆角/层次/玉牌印徽占位；**字号与密度仅为骨架示意，实现用现有 `$ftl-font-*` 26–40px 令牌，不得照抄模拟字号；场次副文案只允许服务端真实字段/既有 tagline，模拟文案不得带入实现**），用本机 Chrome headless 截图成 PNG 交用户目视；用户确认骨架方向后再写实现计划；发现的方向调整回写 S1 令牌与 §4 | 用户问「是否可以先画一个 demo 骨架图先看看」；spike 是最便宜的视觉对齐方式 |

### 5.1 素材冻结清单（D4）

主包 `apps/client/src/static/ui/`：

| 文件 | 规格 | 体积上限 | 用途 / 显示盒 | 归属片 |
|---|---|---|---|---|
| `bg.jpg` | 2668×1500 JPEG，新山水云雾国风场景（低饱和、留白） | ≤ 140 KiB | 默认底图（`LandscapeStage` 全屏） | S2 |
| `logo.png` | 768×384 8-bit RGBA，四角 alpha=0 | ≤ 200 KiB | 新国风字标；登录 `192×96` | S2 |
| `emblem-jade.png` / `emblem-win.png` | 360×420 8-bit RGBA，四角 alpha=0，字节互异 | 各 ≤ 30 KiB | 玉牌印徽两态（常规/胜利）；显示盒 110–330px，CSS 显式宽高；`$ftl-art-emblem-jade` 随登录(S3)加槽消费，`$ftl-art-emblem-win` 随麻将结算(S6/T7)加槽消费；`$ftl-art-hero-login` 值 `none` 登记 RETIRED | S2/S3/S5/S6 |
| `texture-paper.png` | 128×128 8-bit RGBA 可平铺，进 `manifest.main`/`SIZE_BY_FILE`(128)/`ALPHA_OVERLAY_EXEMPT` | ≤ 16 KiB | 新纸纹 `$ftl-art-paper-texture`（T3 加槽并消费） | S3 |
| `icon-rules.png` / `icon-history.png` / `icon-counter.png` / `icon-gift.png` / `icon-settings.png` | 56×56 8-bit RGBA，四角透明，字节互异 | 各 ≤ 4 KiB | 玩法页顶栏 规则/战绩/记牌器、大厅 战绩/领取救助、大厅与玩法页 设置（D25）；进 `ui-icons.json` | S1 产出，S3/S4 消费 |
| 既有 `mode-*`×8、`family-*`×2、`level-emblem-*`×5、`coin.png`、`session-free.png`、`icon-{hourglass,sparkle,info,close,lock,offline}.png`、`empty-state.png`、`wallet-{recharge,withdraw}.png`、`back_arrow.png` | 沿用现有尺寸/命名 | 总体不超出预算 | 雅致新中式线描/印章风重绘 | S1（产出）/ S2–S7（消费） |
| `avatar-ring.png`、`countdown.png`、`close_btn.png`、`bid-badge.png`、`count-tile.png`、`count-tile-warn.png`、`jujsidai.png`、`landlord-badge.png`、`panel-{blue,orange}.png`、`btn{1,2}.png` | 沿用现有尺寸/命名（`panel-*` 重生成纸面 9-slice；`btn1/2` 若新皮肤零引用则退役） | 计量入 `main/ui` 896 预算 | 牌桌/结算共享素材换新肤 | S5（产出/消费）；`btn*` 退役评估 S5/S8 |

牌桌分包 `pages/table/static/ui/`：`bg_table.jpg`（2668×1500 JPEG ≤190 KiB，S4 替换）、`icons/more-*`×3（56×56，S5 重绘）、`icons/settle-*`×21（56×56，S6 重绘）、`mahjong-table/Z_bg_bottom.png`（S6 视需要替换，计入 400 KiB 预算）。

所有新图：PNG 必须 8-bit RGBA、四角透明（整幅不透明的纹理登记为例外）、字节互异；`ui-icons.test.ts` 的 `SIZE_BY_FILE`/`manifest.main` 计数（27 → 33）同步；`verify-asset-paths.mjs` 的 `CORE_UI_ASSETS` 加入 `emblem-jade.png`、`emblem-win.png`、`texture-paper.png`；`ui-art.test.ts` 增加 emblem 断言（尺寸/alpha/体积）与正负对照；`hero-login.png` 本片不生成（槽位默认 `none`，将来换 S2 素材再补）。

## 6. 分片实施设计

> 每片独立 commit、可验证；依赖关系为 S1 → S2 → S3 → S4 → S5/S6（可并行准备但按序合并）→ S7 → S8。**回滚方式**：按片提交，逆序 revert（后片依赖前片令牌/素材，不能单独抽掉 S1）；每片内小任务再拆 commit。

### 6.0 共享组件 → 切片归属表

| 组件 | 归属片 | 说明 |
|---|---|---|
| `NoticeStack.vue`、`ConnectionOverlay.vue`、**新增 `GameConfirmDialog.vue`**、**新增 `SettingsDialog.vue`**、**新增 `LegalDocumentDialog.vue`** | S2 | 登录/大厅/玩法/钱包/牌桌共用，先换浅色；确认弹层 S3/S4/S5 接入（D20）；设置弹层 S3/S4 接入（D25）；协议弹层 S2 起登录/设置接入（D24） |
| `PlayerChip.vue`、`App.vue` 头像 tone | S3 | 大厅/玩法/牌桌共用 |
| `GameRuleDialog.vue` | S4 | 大厅/玩法/牌桌三处 prefix 共用 |
| `Panel.vue` + `panel-*.png` | S5 | 三个结算根容器；改纸面 9-slice + 令牌化颜色 |
| `Seat`、`Hand`、`Card`、`BottomCards`、`PlayArea`、`BidPanel`、`TableHud`、`TurnTimer`、`CardCounter`、`MoreMenu`、`Settlement`、`PdkSettlement` | S5 | 斗地主/跑得快牌桌 |
| 麻将目录 10 个组件 + `MahjongSettlement.vue` | S6 | 麻将桌专属 |
| `LandscapeStage.vue` | S2 | 新增 `tone: 'night' \| 'day'` prop（默认 `night`），day 为亮色遮罩/旋转文字/兜底渐变；S2 起迁移页传 `tone="day"`，S8 在全部迁移后把默认翻成 `day` 并更新测试 |

### Phase A：基座与主链路样板

#### S1 视觉基座（只新增，不覆盖现有视觉）

- **令牌**（`uni.scss`）：新增 `$ftl-gf-*`（§4）、`$ftl-radius-xl`、轻量立体按钮/卡片/柔和阴影、新 art slots（`$ftl-art-paper-texture`、`$ftl-art-hero-login`、`$ftl-art-emblem-{jade,win}`）；不改旧令牌值与旧槽位。
- **动效**（`animations.scss`）：新增页面入场 `.ftl-page-in`、卡片/按钮按压、漂浮装饰、匹配脉冲环、结算标题/行入场等（只动 transform/box-shadow、无起始 opacity:0、入口用 backwards、错峰 `--ftl-delay`、全部进 reduced-motion 块）；新增通用动画闸（解析全部动画类/关键帧：降级覆盖、起始态、属性白名单、fill-mode、`@import` 接线；既有动画例外用显式白名单登记，如 `ftl-redeal-banner-life`、`ftl-mj-hub-flash`、`anim-played-in` 等）。
- **生成脚本与素材**：扩展 `gen-ui-art.mjs`（新 bg/bg_table/logo）+ 新增 `scripts/gen-ui-emblem.mjs`（两枚玉牌印徽 `emblem-jade.png`/`emblem-win.png`，不生成 `hero-login.png`）+ 扩展 `gen-ui-icons.mjs`（重绘图标 + 5 个新图标 + 纸纹）；S1 产出全部新素材文件（不替换旧文件：新图标/emblem/纹理落盘，重绘的旧文件在对应消费片覆盖落盘；**裁定：旧文件同名替换放到各自消费片**，避免 S1 让未迁移页面半换肤）。
- **测试/文档**：`ui-tokens.test.ts` 新令牌结构与对比度配对（新增 `gf-palette` 断言）；`animations.test.ts` 通用闸；`art-slots.test.ts` 新槽位；`ui-icons.test.ts` 新图标/尺寸表/计数 33；`ui-art.test.ts` 新文件规格 + 全部硬编码阈值改表；`asset-budget.test.ts` `main/ui` 896；`table/audio` 等 `ASSETS.md` 漂移校正；新增 `scripts/verify-mp-main-size.mjs` 并测当前基线；`table-bid-bottom.test.ts` 贴图闸嵌套解析加固；`ui-tokens` 裸色/1px 扫描射程说明或扩展（含新文件模板/脚本）。

#### S2 登录 / 注册（样板）+ 全局壳层

- `LandscapeStage`：新增 `tone` prop（day：淡青轻遮罩或去暗化、旋转提示改 `ink`、兜底底为 `$ftl-gf-sky-2` 淡青渐变）；登录传 `tone="day"`；替换 `bg.jpg`、`logo.png` 为新素材；登录消费 `emblem-jade.png`（CSS 圆环/云纹构成主视觉，`$ftl-art-hero-login` 槽默认 `none`，将来有高保真主视觉再替换）与新纸纹；`Icon`/`back_arrow` 等被登录用到的重绘制图在 S2 覆盖。
- 布局：左主视觉区（logo 在上 + `emblem-jade.png` 玉牌印徽 + CSS 金线圆环/云纹 + 标语条；装饰 `pointer-events:none`+`aria-hidden`，`$ftl-art-hero-login` 槽默认 `none`）+ 右 `.login__panel` 纸面卡片（中圆角、细金棕描边、纸纹、柔和投影）；`login__seg` 圆角分段切换；输入框纸白圆角/聚焦金线；主按钮青玉立体（`background:` 简写、无贴图/无伪元素扫光，用真实子元素高光层）；文字/占位/错误配色按 §4 对比度契约。
- 保留行为与锚点：字段顺序/文案/占位符、5 字段注册、邀请码懒拉、NoticeStack 浮层、`.btn--ghost` 直接子元素、不设 `inputmode="tel"`；`.login` 整列滚动、`.login__panel` 不内滚。
- 共享组件：`NoticeStack`、`ConnectionOverlay` 换浅纸色（覆盖其全部状态：error/warn/info/success、带 actions、可关闭、非 dead 的 toast 条 vs dead 面板）；新增 `GameConfirmDialog.vue` 新中式确认弹层（供 S3/S4/S5 使用）；新增 `SettingsDialog.vue`（音乐/音效/震动开关 + 音量 −/+，与 MoreMenu 同语义；内含「用户协议」「隐私政策」查看入口，D25）与 `LegalDocumentDialog.vue`（全屏/大面板滚动阅读，D24）。
- 协议与同意（D24）：新增 `src/legal/documents.ts`（版本号 + 两份平台利益导向正文）与 `src/legal/consent.ts`（本地 `ftl.legal.consent` 读写，版本变化需重新确认）；登录/注册态 `.login__panel` 内新增默认不勾选的同意行「我已阅读并同意《用户协议》和《隐私政策》」（两个可点文档入口），未勾选提交拦截并在 NoticeStack 提示「请先阅读并同意用户协议和隐私政策」，勾选并提交成功后记录同意；`.login__field` 增加该行后仍满足整列滚动/1334×750 与 844×390 可用。测试：`login-screen.test.ts` 既有提交用例统一改为先勾选（单独新增未勾选拦截正负对照、协议弹层开合、版本变更重新确认、本地存储读写）。
- 启动/加载态（D21）：登录页在 `auth.page !== 'login'` 时只渲染品牌启动层（logo + 玉牌印徽 + 加载点），避免令牌恢复重定向时闪一帧登录表单；纯 CSS 动画、无新定时器/网络。
- 动效：`.login` 加 `@import "../../../styles/animations.scss"`；根 `.ftl-page-in`、主视觉浮入、面板弹入、字段错峰、按钮扫光（子元素）；reduced-motion 全关。
- 测试：`login-screen.test.ts` 行为全绿；`login-layout.test.ts` 更新双栏/滚动/锚点断言；新增动画 import 接线。
- **检查点 C0**：真浏览器截图（登录/注册，1600×900 + 844×390）交用户确认「雅致新中式 · 青玉鎏金」方向；不通过则先改 S1/S2，不进 S3。

#### S3 大厅页

- 顶栏：浅色玻璃条——头像（新头像环 + 新 `App.vue` 头像 tone 令牌）+ 昵称 + 金币胶囊（金币图标 + 余额，点击仍进钱包）+ **新增可见「战绩」图标入口**（`icon-history.png`，复用现有历史页 `navigateTo`，原头像菜单项保留）+ **新增「设置」齿轮入口**（`icon-settings.png`，打开 `SettingsDialog`，D25）+ 领取救助（条件不变，`icon-gift.png`）+ 退出（圆钮/文字保留，点击弹 `GameConfirmDialog` 二次确认后登出，D20）。
- 左栏 `.lobby__modes`：纸面大面板；标题 + 最近玩过细金边胶囊；分类页签圆角分段（印章图标+名称+计数）；玩法卡 2 列：宣纸底 + 左侧主题色条 + 主题色印章图标 + 宋体短名 + 一句话说明 + 「最近玩过」角标；选中态细金边/轻抬升/金印勾标（不与右上 info 重叠）；`.lobby__mode-info` 仍为 `.lobby__mode-wrap` 内按钮的兄弟；info 圆钮 `icon-info.png` 重绘。
- 右栏 `.lobby__levels`：场次切换双圆角分段（免费场/金币场带印章图标）；档位卡 2 列五档沉稳宝石色阶大卡（青玉/黛蓝/黛紫/鎏金/朱砂）+ 细金边 + 单字水印（金币场为金币）+ 宋体大号场次名 + 「底分 N」徽章 + 门槛/入场费 + 选中金边/锁定态；`.lobby__level-list` 纵向滚动兜底（6 档/奇数档位可完整浏览）；三态空/错/加载文案保留。
- 弹层：玩家菜单、救助确认换浅色面板；大厅改用 `$ftl-art-paper-texture`（`panel-texture.test.ts` 大厅选择器同步）；`lobby.vue` 加 `@import animations.scss`；`<LandscapeStage tone="day">`。
- 替换 `family-*`、`mode-*`、`level-emblem-*`、`session-free`、`coin`、`icon-*`、`empty-state`、`wallet-*` 等大厅用到的重绘制品与 `texture-paper.png`。
- 动效：进入错峰、卡片按压、选中弹起、玩法切换轻过渡；reduced-motion 全关。
- 测试：`lobby-modes` / `lobby-ux` / `lobby-mode-families` / `lobby-level-tone` / `lobby-prefs` / `mode-theme` / `panel-texture` 行为全绿；更新样式源码断言；记录 1334×750 与 844×390 截图（含 6 档滚动）。

#### S4 玩法页 + 匹配 + 好友房 + 共享规则弹层

- 替换 `bg_table.jpg` 为雅致新中式（同一山水云雾场景的稍深/更简版，玩法页与牌桌共用；中间态旧牌桌配新底图，接受混合观感，C1 不截旧牌桌）。
- 顶栏 `.game__bar`：返回按钮（`back_arrow.png` + 「返回大厅」文本）、玩法名 `.game__title`（配主题印章徽章）、右侧印章图标按钮「规则 / 战绩 / 记牌器 / 设置」（新 `icon-rules/history/counter/settings.png` 与 `SettingsDialog`，D25；文本、禁用、门控不变；主包资源，不得引用分包图标）。
- 中央 `.game__stage`：玩法主题横幅（宣纸底 + 主题印章图标 + 名称 + 主题色细条，副标题用既有 tagline）→ `.game__scene` 场次大卡（场次名 + 底分徽章）→ 人数/换三张圆角分段页签（仍在 `.game__match` 外）→ `.game__match` 内沉稳立体「开始游戏」→ 匹配中脉冲环/光晕 + 动态点 + 秒表（沿用文案/类）+ 「取消匹配」→ `.game__friends-open` 次级卡按钮（门控不变）；高度预算与 `.game__stage` 滚动兜底（D11）。
- 左下 PlayerChip 纸面圆角条；等待提示卡纸面风（`.game__waitprompt-layer` 仍是 `.game` 直接子元素）。
- 好友房弹层：纸面双栏（左创建房间：规则表单分组卡片/圆角单选/大号青玉主按钮；右加入房间 + 房间列表卡）；字段、折叠、重置、创建/加入逻辑不变。房间列表的 `wd-cell-group`/`wd-cell`/`wd-tag`/`wd-loadmore` 通过 `:deep()` + wot CSS 变量（或等价原生 view）统一成纸面/新中式标签（D22），保留 `.game__item`/`.game__code`/`.game__empty` 等锚点与文案。
- 记牌器弹层、换三张/规则表单统一新中式控件（`icon-hourglass/sparkle` 等重绘制品在 S4 覆盖）；记牌器全部状态覆盖：免费行、单局卡/包时卡、步进器、购买按钮、余额不足/拦截警告、权益加载失败提示；购买确认改用 `GameConfirmDialog`（D20），保留 `requestId`/幂等/待确认记录逻辑。
- `GameRuleDialog`：浅纸卷轴弹窗（标题带、分节标题、正文滚动、圆角关闭钮），prefix 锚点与全部文本不变。
- 动效：`game.vue` 已有 import；新增页面入场/横幅/卡片/匹配环；reduced-motion 全关。
- 测试：`game-page-entries`、`game-friends-layout`、`game-rule-dialog`、`lobby-ux`（玩法页部分）、`game-mahjong-exchange-ui`、`game-player-count-ui`、`rule-display`、`table-hud`（单根闸）等行为全绿；更新样式源码断言。
- **检查点 C1**：截图登录/大厅（免费/金币）/玩法页/匹配中/好友房/规则弹层，交用户确认后再进 Phase B。

### Phase B：牌桌

#### S5 扑克牌桌（斗地主 / 跑得快）与共享牌桌组件

- 共享组件换肤：`Seat`（头像环/昵称/余额/身份徽章）、`PlayerChip`、`Hand`/`Card` 选中/可出/出牌态（牌面素材不动，改容器光效与抬升）、`BottomCards`、`PlayArea`、`BidPanel`、`TableHud`、`TurnTimer`（米白/朱砂倒计时环与读秒）、`CardCounter`、`MoreMenu`（含音乐/音效/震动开关、音量滑杆、规则/更多入口）、`Panel.vue`（纸面 9-slice：重生成 `panel-{blue,orange}.png` 或纸面版，`rgba(...)` 字面量改令牌；`panel.test.ts`/`panel-texture` 同步）；三个结算的 `<wd-divider />` 通过 `:deep()` 改细金棕分隔线（D22）。
- 牌桌退出确认：进行中返回大厅时把 `uni.showModal` 换 `GameConfirmDialog`（标题"退出本局"、正文逐字保留、取消/退出），`room.leave` 超时/失败留守提示逻辑不变（D20）。
- 牌桌状态覆盖（D21）：发牌入场、叫抢阶段、出牌/过牌/提示禁用/加载、倒计时紧迫脉动、等待发牌、重发提示条（`anim-redeal-banner-life`）、托管、记牌器、更多菜单与设置、断线 toast / 死态面板、结算揭示延迟/金币三态锁定与定格、2 人斗地主「查看牌桌 / 返回结算」（`.table__settlement-restore`）。
- 重绘牌桌共享素材：`avatar-ring`、`countdown`、`close_btn`、`bid-badge`、`count-tile{,-warn}`、`jujsidai`、`landlord-badge`、`more-*`、`btn1/2`（零引用则退役），`pages/table/static/av` 角色头像如重绘须在 160 KiB 预算内。
- `DdzBoard` / `PdkBoard`：桌面/底牌区/对手座位/操作区改纸面新中式面板 + 轻量立体操作键（出牌青玉、过/提示黛蓝、托管金、过牌米白）；**遵守 §7.3 牌桌不可变契约**（`.table__me` 仍不得有 background；`.table__actions` 不浮；操作栏固定高度等）；布局/状态/禁用逻辑不变。
- 结算：`Settlement` / `PdkSettlement` 雅致新中式庆祝风（绶带 9-slice 保留、分数行卡片、错峰入场、沉稳主按钮、居中仍用 `inset:0 + margin:auto`）；数字零计算、金币列三态与揭示时序保留。
- 测试：`table-*`、`seat-layout`、`table-settlement-ui`、`settlement-*`、`ddz-*-board*`、`pdk-*`、`player-chip`、`panel`、`panel-texture`（钱包/历史选择器待 S7）、`backdrop` 等行为全绿；更新样式/颜色断言；`animations.test.ts` 确认零定时器。

#### S6 麻将牌桌与麻将结算

- 新 `$ftl-color-mj-*` 值（翠绿毡面 + 暖金/木边 + 米白盘；旧深红金为遗留，`mahjong-skin.test.ts` 改「旧色值禁用 + 新配对对比度从 `uni.scss` 读真值」）；核对 `MahjongBoard.vue` 实际引用（若已全走令牌则只改令牌）。
- 组件换肤：`MahjongBoard`（`.mj__felt`、顶栏、座位牌、徽标、听牌行、手牌高亮）、`MahjongSeatChip`、`MahjongHub`、`MahjongRiver`、`MahjongMeld`、`MahjongHandBacks`、`MahjongPlayActions`、`MahjongDecisionTray`、`MahjongSeatCallout`、`MahjongTile`（仅容器态/高亮，不重绘牌面）；保持 `--mj-u`、v21 geometry、各层 z-index 不变。
- 麻将状态覆盖（D21）：等待发牌（`.mj__waiting`）、庄/缺/状态/托管徽标、听牌标签与听牌格、摸牌张金边（`.mj__hand-drawn`）、摸一打一 muted、缺门首打守卫、响应面板（胡/杠/碰/过/抢杠）、换三张/定缺四态（exchange/exchangeWait/lack/lackWait）、托管遮罩、手牌提示弹层（`.mj__hand-hint-popup`）、牌桌内规则弹层（`.mj__rules`）、座位事件气泡（碰/杠/胡等）、摸牌/出牌/副露 pop 动效、断线/更多菜单。
- `MahjongSettlement.vue` 雅致新中式庆祝风（保留类名锚点与零计算口径；`--redgold` 类名保留仅换令牌值）；`icons/settle-*`×21 重绘；`mahjong-table/Z_bg_bottom.png` 视需要替换。
- 测试：`mahjong-board`、`mahjong-decision-tray`、`mahjong-settlement`、`mahjong-skin`、`mahjong-*`、`table-seat-geometry` 等；几何/行为不变绿，样式/颜色断言更新。

> **检查点 C2**（可选）：牌桌截图（斗地主/跑得快/麻将/结算）交用户确认。

### Phase C：周边与收口

#### S7 历史 / 钱包 / 充值 / 提现

- 统一换肤：顶栏返回图标+文字、纸面面板、新中式入口卡（充值/提现图标）、圆角分段页签、空态玉牌印徽、新中式按钮与弹层；改用 `$ftl-art-paper-texture`（`panel-texture.test.ts` 余下选择器同步）；页面加 `@import animations.scss` 与 `<LandscapeStage tone="day">`。
- 逐页状态与控件清单（D21/D22）：
  - 历史：筛选下拉（玩法/场次/日期，`▾` 字符换 CSS 箭头图标、筛选 shade/下拉面板/激活项）、列表卡片摘要/结果标签/分数/金币/展开收起、展开明细（三家手牌/底牌/二人斗地主/跑得快/麻将明细）、加载中/空态/失败态/重试、触底加载/终页、返回按钮。
  - 钱包：余额/可提额度、失败态、充值/提现入口卡、充值订单回跳面板（查询中/轮询中/处理中/已到账/已关闭/手动刷新）、三 tab 记录（订单/退款/提现、状态中文、空/加载/失败、keyset 触底）。
  - 充值：未开放态、选择档位卡（选中/未选）、余额显示、空档位、支付中/失败/关闭；提现：未开放态、可提额度/当日剩余、金额输入与快捷、门槛/单笔/单日上限、提交 busy、结果/错误；提现密码继续用系统 `uni.showModal`（D20 例外），仅换周边样式。
- 保留全部数据逻辑、状态文案、刷新/轮询/失败态。
- 测试：`history-*`、`wallet-*` 行为全绿；样式断言更新。

#### S8 收口：全流程走查与文档

- 全链路截图走查（Chrome headless + 既有 `browser-e2e.mjs`/探针栈；桌面 1600×900 与手机横屏 844×390）：冷启动启动层 → 登录/注册（含超 5 字段/邀请码）→ 大厅（切玩法/场次/档位/规则/玩家菜单/退出确认/战绩入口）→ 玩法页（人数/换三张/规则/战绩/好友房/记牌器确认/匹配与取消）→ 斗地主桌（含退出确认/更多设置/查看牌桌）→ 麻将桌（含换三张/定缺/响应/托管/规则弹层）→ 结算 → 历史（筛选/展开）→ 钱包/充值/提现（含回跳查询面板）；牌桌/结算按 §2.4 射程如实登记；grep 残留旧色（旧令牌名 + `rgba(25,55,109` 等字面量 + `panel-blue` 旧观感）+ `LandscapeStage` 旧 night 引用（迁移页）+ 残留 `uni.showModal`（应仅剩提现密码一处）；残留字符图标（`▾` 等）核对。
- `LandscapeStage` 默认 `tone` 翻为 `day`（或移除 night 分支并更新测试）；旧 `$ftl-art-panel-texture` 零引用处理；零引用旧素材/`btn1/2` 退役评估；`App.vue` 头像色令牌确认已换。
- 文档：更新 `ASSETS.md`（含 `table/audio` 等漂移校正 + 新素材表）、`ui-icons.json`、`deviation-ledger.md`、本 spec 状态。
- 全量验证：`corepack pnpm -C apps/client test`（除既有环境失败 `app-endpoint.test.ts`）、`run lint`、`build:h5`、`node scripts/verify-asset-paths.mjs`、`node scripts/verify-mp-main-size.mjs`（先 `build:mp-weixin`；工具链不可用则如实记录）；测试服部署按需。
- 提交：每任务一提交，带 attribution；必要时推送 `dev`/部署测试服走查。

## 7. 测试判据汇总

### 7.1 全局机械闸

1. **令牌/样式**：新 `$ftl-gf-*` / 新槽位在 `uni.scss` 定义；`gf-palette` 从 `uni.scss` 读真值断言 §4 配对 ≥4.5（大字/图标 ≥3）；迁移后的 `.vue`/`.scss` 无裸 hex；无 `1px`（用 `$ftl-hairline`）；无 `rpx`；`line-height` 无单位、禁 `em/rem/vw/vh/pt`。扫描射程若只覆盖 style 块须在注释与 spec 写明，新增模板/脚本内联不得含有色字面量（S8 用扩展 grep 核对）。
2. **动效**：新增动画类全部在 `prefers-reduced-motion` 降级块；起始帧无 `opacity: 0`；只动 `transform`/`box-shadow`；入口动画 `backwards`（不得 `both/forwards` 压住状态 transform）；`--ftl-delay` 错峰；牌桌区无 `setTimeout/setInterval`；任何使用动画类的 `.vue` 必须 `@import` `animations.scss`（正负对照）。
3. **素材**：D4 清单逐文件魔数/尺寸/位深/四角透明/体积；字节互异；`ui-icons.json` 与 `ui-icons.test.ts`（`manifest.main` 33、`SIZE_BY_FILE`、`expectedSize`）一致；`art-slots.test.ts` 登记新槽位；`asset-budget.test.ts` 新预算（`main/ui` 896、`table/ui` 400、其余不变）；`verify-asset-paths.mjs` 核心清单含 emblem/texture-paper；`ASSETS.md` 同步；`verify-mp-main-size.mjs` 主包 ≤2048 KiB。
4. **行为不回退**：现有组件/页面行为测试（登录校验/邀请码、大厅选择/偏好/金币场/门槛、玩法页匹配/好友房/规则/人数/换三张、牌桌出牌/结算零计算/金币三态/揭示时序、历史/钱包/充提状态）全部保持绿；仅当布局/样式确实变化时同步更新对应源码断言并在提交说明写明。
5. **锚点/边界**：D8 所列 class / 文案 / `aria-label` / DOM 顺序与父级关系 / 事件语义 / z 序不变；不引入 `.self`；不新增依赖；客户端 import 边界不变；不新增假数据。
6. **观感**：真浏览器截图走查（C0、C1、可选 C2、S8）由用户/开发方目视确认；不以单测替代观感判断，不造假观感判据。

### 7.2 新测试文件/加固项

- `gf-palette.test.ts`（或并入 `ui-tokens.test.ts`）：读 `uni.scss` 真值校验配对对比度（含正负对照）。
- `animations.test.ts` 通用解析器：所有动画类/关键帧降级覆盖、起始态、属性白名单、fill-mode、例外白名单（登记既有违规项，新增项触碰即红）、页面 `@import` 接线。
- `table-bid-bottom.test.ts`：贴图闸支持嵌套块解析（正负对照：`&:hover` 内 `background-image` 必须被抓）。
- `ui-icons.test.ts`/`ui-art.test.ts`/`verify-asset-paths`/`verify-mp-main-size.mjs` 按 D4/D5 更新。
- 各页面样式/结构断言更新（保留正负对照与判别力自证）。

### 7.3 牌桌不可变契约（换肤不得破坏）

| 契约 | 来源测试/约束 |
|---|---|
| `.table__me` 规则块内不得出现任何 `background`（2026-10-11 用户裁决：我的区域无白底板） | `table-center.test.ts` |
| `.table__actions` 不得有 `position/transform/top/left`；`.table__action-bar` 固定高度令牌 | `table-center.test.ts` |
| 牌桌几何尺寸令牌 `$ftl-card-*`、`$ftl-size-avatar`、`$ftl-control-h-action`、`$ftl-size-action-bar-h` 不改值 | `seat-layout`/`table-center` |
| `.settlement__ribbon` 保留 `border-image: $ftl-art-settlement-ribbon 36 225 27 221 fill stretch` 9-slice | `table-settlement-ui.test.ts` |
| 结算居中用 `inset:0 + margin:auto`，不得改 `left:50% + translate`（`anim-settlement-in` 的 `both` 末帧会覆盖 transform） | `Settlement.vue` 注释 / 测试 |
| 麻将 v21 rects/cols/rows 与 `--mj-u` 缩放模型不变；`MahjongHub` 内部不乘 `--mj-u` | `mahjong-skin.test.ts` / `mahjong-board` |
| 麻将层 z-index（`.mj__felt`/`.mj-river-slot`/`.mj__meld-layer`/`.mj__plate`/`.mj__badge`/`.mj__ting`）不变 | `mahjong-board.test.ts` |
| 结算数字零计算（F02）、金币列三态、揭示延迟时序、M07（只由 `game.settlement` 驱动）不变 | `table-settlement-ui.test.ts` / `settlement-*` |
| 以上每项保留/新增正负对照；如需改动须先经用户新裁决并成对更新测试 | dev-process §3 |

## 8. 错误处理与边界

- **素材缺失**：底图缺失由 `LandscapeStage` 回落默认底图（既有机制）；`tone="day"` 兜底色为亮天空令牌；组件图像/槽位缺失退 CSS 渐变/首字兜底，不出现空 `src` 白块；新素材走 `<image>` 或 SCSS 槽位；不在内联 JS/样式写绝对 `/static/...` `url()`（App 发布态 `file://` 限制）；大主视觉优先 `<image>` + 显式 CSS 宽高（防 uni-app 默认 320×240 撑爆）。
- **动画降级**：`prefers-reduced-motion` 下全部新动效关闭且终态可见；功能不依赖动画事件；不新增 JS 时钟（匹配计时沿用既有实现）。
- **滚动与高度**：1334×750 最小画布与 844×390 手机横屏下：登录（含邀请码 5 字段）滚 `.login` 整列；大厅 `.lobby__level-list` 可纵向滚（6 档/奇数档位完整可达）；玩法页 `.game__stage` 预留高度预算/可滚，保证「开始游戏」不被裁；好友房/记牌器/规则弹层内容区可滚；结算按钮在画布内可见。每片用真浏览器/截图核对，不只靠单测。
- **弹层与遮罩**：沿用「遮罩裸 click + 面板 `@click.stop`」，禁用 `.self`；保留既有分页 z 序（lobby/game 规则 10，牌桌规则 16，NoticeStack 15，ConnectionOverlay 20），不按统一层级「修正」。
- **装饰元素**：所有纯装饰（漂浮牌/硬币/光晕/水印/勾标）`pointer-events: none` + `aria-hidden="true"`、z 序低于交互元素；不得包住按钮或遮挡 `.lobby__mode-info`；不得新增文本节点污染探针。
- **数据真实性**：不添加任何后端没有的字段（无在线人数、胜率、排名、活动等）；数值、场次名、门槛全部沿用现有服务端数据。
- **性能**：限制大面积 `backdrop-filter`/重模糊；动效只用 `transform`/`box-shadow`；主包体积控制在预算与微信 2 MB 内。
- **回退**：每片独立 commit；依赖前片令牌/素材，按逆序 revert；S1 只新增不改现有视觉，问题可单独 revert；C0/C1 方向不通过时先改 S1/S2 样板再继续。

### 8.1 全流程状态覆盖矩阵（D21）

> 每个状态都必须有雅致新中式新皮肤；不允许「默认态新、状态页旧」。实现计划按此表逐项列用例/走查点。

| 页面/组件 | 必须覆盖的状态 |
|---|---|
| 全局壳层 | 冷启动品牌启动层（有令牌重定向时）、页面入场、旋转设备提示（day 色）、断线 toast / 重连中 / 被拒绝 / 死态面板、NoticeStack 的 error/warn/info/success + 带动作（如「立即刷新」）+ 可关闭、遮罩层 |
| 登录/注册 | 登录态/注册态、密码可见/隐藏、字段校验错误、服务端错误、提交中禁用、邀请码（可选/必填/加载中/boot 失败兜底）、开发身份按钮（仅 dev）、滚动超高 |
| 大厅 | 顶栏（身份/钱包/战绩入口/救助/退出）、玩法分类页签、最近玩过空/非空、玩法卡选中/未选/最近角标/info、玩法空态、场次切换单/双/双关空态、档位卡 1/2/5/6 档、选中/锁定/金币门槛/入场费、档位加载中/失败/空、玩家菜单、救助确认（备注/处理中/成功/失败）、退出确认 |
| 玩法页 | 场次名/底分、人数分段（多选项/单选/禁用）、换三张开/关、开始游戏（可用/禁用/busy/未选底分）、匹配中（动态点/秒表/取消）、缺人等待提示（含按钮）、好友房入口门控、记牌器入口/红点、玩家信息条、房间列表（加载/空/失败/有数据/cell/tag/loadmore）、规则表单（折叠/展开/重置/校验）、创建/加入房间 busy、记牌器弹层（免费/单局/包时/步进/拦截/失败）、购买确认、规则弹层 |
| 斗地主/跑得快牌桌 | 等待发牌、叫抢各态（轮到/等待/放弃/倍数）、出牌/提示/过牌（可用/禁用/busy）、手牌选中/可出/出牌/发牌动画、倒计时常规/紧迫、底牌揭示、出牌区重发提示条、记牌器、托管、更多菜单（入口/设置/开关/滑杆）、断线/死态、结算（揭示前延迟/揭示后/金币列锁定·结算中·定格·真值/查看牌桌/返回结算/再来一局/返回大厅） |
| 麻将牌桌 | 等待发牌、换三张选牌/等待他人/确认禁用、定缺推荐/已选/等待、摸打（缺门首打/缺门守卫/摸牌金边/摸一打一 muted）、响应 claim（胡/杠/碰/过/抢杠/强制胡）、副露 pop、出牌河/牌背/亮牌翻转、座位徽标（庄/缺/状态/托管）、听牌行与听牌提示、座位事件气泡、托管遮罩、牌桌规则弹层、麻將结算（四行错峰/花猪/胡数/金币三态/再来一局/返回大厅） |
| 历史 | 筛选下拉展开/收起/激活项/遮罩、列表加载/空/失败/重试、摘要展开/收起、各玩法明细、金币行、触底加载/无更多、返回 |
| 钱包/充值/提现 | 摘要加载/失败/重试、入口卡、回跳订单面板各状态、三 tab（加载/失败/空/列表/触底/状态文案）、充值关闭/档位/空/支付中/失败、提现关闭/统计/输入/限制/提交/结果/错误、密码系统弹窗（例外） |

### 8.2 系统弹窗清单（D20）

| 位置 | 现状 | 处置 |
|---|---|---|
| 牌桌进行中「返回大厅」确认 | `uni.showModal`（标题「退出本局」+ 正文 + 退出/取消） | S5 换 `GameConfirmDialog`（文本/回调/`room.leave` 超时语义不变） |
| 玩法页记牌器购买确认 | `uni.showModal`（「购买记牌器」/「确认购买…」） | S4 换 `GameConfirmDialog`（`requestId`/幂等/待确认记录不变） |
| 大厅退出登录 | 无确认，`onSignOut` 直接登出 | S3 新增 `GameConfirmDialog` 二次确认（取消/退出） |
| 提现密码输入 | `uni.showModal({ editable, inputType:'password' })` | S7 **保留**（平台安全输入；登记为有意例外），只换周边样式 |

## 9. 风险

| 风险 | 影响 | 缓解 |
|---|---|---|
| 大量源码闸测试锁旧样式/旧颜色（`mahjong-skin`、`panel`、`panel-texture`、`mode-theme`、`rule-display`、`table-center`、`table-settlement-ui`、`table-hud` 等） | 每片需同步改测试，易反复红 | 保留类名/文案/DOM 锚点；行为测试不动；按片集中更新样式断言并加正负对照；§7.3 不可变契约先列明；TDD 先红后绿 |
| 生成矢量插画精细度不及微乐 3D 商业美术 | 观感仍有差距 | 细金线/宋体标题/玉牌印徽/细腻动效（保持克制）；留立绘槽位；C0/C1 用户确认方向，可后续换 S2 素材 |
| 素材预算/微信主包 2 MB | 构建超限 | 896 预算 + 逐文件上限 + 机械主包闸；超限先压 JPEG/降 logo/退役零引用旧图 |
| 牌桌换肤引发几何/状态回归 | 牌桌错位/点击错 | §7.3 不变契约；只改样式/颜色；现有几何与行为测试 + 截图走查 |
| 假绿测试（动画未 import、嵌套规则逃过闸、对比度只测旧硬编码背景） | 看似通过真机无效 | S1 加固通用闸 + 正负对照；真浏览器走查补足 |
| 工作量跨 8 片、改动面广 | 周期长、上下文大 | 分片独立提交/验证；C0/C1 提早确认；每片小步 TDD |
| 主观观感争议 | 返工 | 改配色/密度集中在 S1 令牌与样式；C0/C1/C2 提前暴露方向偏差 |

## 10. 涉及文件（预估）

- 令牌/全局：`apps/client/src/uni.scss`、`apps/client/src/styles/animations.scss`、`apps/client/src/App.vue`、`apps/client/src/components/LandscapeStage.vue`
- 页面：`apps/client/src/pages/login/login.vue`、`pages/lobby/lobby.vue`、`pages/game/game.vue`、`pages/table/table.vue`、`pages/history/history.vue`、`pages/wallet/{wallet,recharge,withdraw}.vue`
- 共享组件：`components/Panel.vue`、`GameRuleDialog.vue`、**新增 `GameConfirmDialog.vue`、`SettingsDialog.vue`、`LegalDocumentDialog.vue`**、`MoreMenu.vue`、`NoticeStack.vue`、`ConnectionOverlay.vue`、`PlayerChip.vue`、`Seat.vue`、`Hand.vue`、`Card.vue`、`BottomCards.vue`、`PlayArea.vue`、`BidPanel.vue`、`TableHud.vue`、`TurnTimer.vue`、`CardCounter.vue`、`Settlement.vue`、`PdkSettlement.vue`、`MahjongSettlement.vue`
- 协议内容与本地同意记录：新增 `src/legal/documents.ts`、`src/legal/consent.ts`（纯客户端，D24）
- 牌桌：`components/table/ddz/DdzBoard.vue`、`components/table/pdk/PdkBoard.vue`、`components/table/mahjong/*.vue`（10 个）
- 资源与生成：`apps/client/src/static/ui/*`、`apps/client/src/pages/table/static/ui/*`、`apps/client/src/game/ui-icons.json`、`apps/client/src/game/ui-icons.ts`、`scripts/gen-ui-art.mjs`、`scripts/gen-ui-icons.mjs`（新增 `scripts/gen-ui-emblem.mjs`）、`scripts/verify-asset-paths.mjs`、新增 `scripts/verify-mp-main-size.mjs`、`apps/client/src/static/ASSETS.md`
- 测试：`apps/client/test/` 下 UI 相关测试（`ui-tokens`、`ui-art`、`ui-icons`、`asset-budget`、`art-slots`、`animations`、`backdrop`、`panel`、`panel-texture`、`mode-theme`、`login-*`、`lobby-*`、`game-*`、`table-*`、`seat-layout`、`player-chip`、`settlement-*`、`mahjong-*`、`history-*`、`wallet-*`、`rule-display`、`table-bid-bottom` 等，按片更新/新增）
- 文档：本 spec、`docs/superpowers/plans/2026-12-25-weile-style-full-ui-rework.md`（待写）、`ASSETS.md`、`docs/superpowers/plans/deviation-ledger.md`

## 11. 留给实现计划的事项

- 每片的具体任务拆解、TDD 用例清单、精确代码/样式步骤、回归命令。
- 新素材的具体绘制参数与文件清单（在 S1 内落地并目视走查迭代）。
- `btn1/2.png`、旧 `$ftl-art-panel-texture`、旧素材的退役时机（S8 决定前先确认零引用）。
- C0/C1/C2/S8 截图脚本与截屏清单（复用 `.superpowers/ui-polish/walkthrough.mjs` / `scripts/browser-e2e.mjs` 的可复用部分）。
- 是否需要在测试服部署供用户点击走查（按用户需要与环境可行性）。
- `GameConfirmDialog` 的接口形态（props/emits、是否支持危险确认样式）与三处替换涉及的 `uni.showModal` 测试迁移。
- 启动层（S2）与 `auth.page` 对齐时序的测试方式（mount 时 page≠login 的断言、正常登录态不回归）。
- `wd-*` 控件用 `:deep()` 覆盖还是替换为原生 view（按各控件测试锚点择低风险方案）。
- 历史页 CSS 箭头图标与筛选下拉的交互细节（保留键盘/点击行为）。

## 12. 审查记录

### 12.1 Builder check（独立子代理，2026-12-25）

提出的 6 个问题及处置：

1. **mp-weixin game 页分包底图** → 已裁决（§2.2/§2.4/D18）：维持已登记限制，不新增主包大图；day 模式兜底改亮天空渐变 + 页面装饰；H5/App 为视觉验收主渠道；主包 ≤2 MB 为硬目标并加脚本闸。
2. **对比度是否全局 ≥4.5** → 已裁决（§4/D16）：全局功能文字 ≥4.5、大字/图标 ≥3；确定合法配对表并改可读令牌值（jade `#1c6e5a`、azure-deep `#2c5573`、vermilion-deep `#8a3427`；`gold-deep` 不作正文底；`ink-muted` 仅非信息性）；新增 `gf-palette` 从 `uni.scss` 读真值测试。
3. **走查公开程度** → 已裁决（§2.4/D19）：真实 H5 可达页面截图 + 既有脚本/机器人对局；随机完整麻将对局事件不设硬门槛，夹具补足并如实登记；不新增易 flaky 工具。
4. **`main/ui` 896 预算算术** → 已修订 D4/D5：压低逐文件上限（bg ≤140、logo ≤200、hero ≤90、emblem ≤30×2、新图标 ≤4×4、纸纹 ≤16）；重算约 830 KiB ≤ 896；明确超限杠杆（压 JPEG/降 logo/退役零引用旧图）；修正 `ui-art.test.ts` 多处硬编码阈值；新增主包体积脚本闸。
5. **遗留素材重绘归属与中间态** → 已补 §5.1 清单与 §6.0 归属表：S1 只新增不改现有视觉；重绘旧文件在各自消费片覆盖；C0/C1 截图不含未迁移牌桌；中间态混合观感接受但不算验收。
6. **C0/C1 交付渠道** → 已裁决（§2.4/D19）：本地 Chrome headless 截图必做；测试服 H5 部署供点击走查（可行时）；C1 不做 APK，收口按需。

### 12.2 设计对抗审查（独立 reviewer，2026-12-25）

| 级别 | 发现 | 处置 |
|---|---|---|
| 阻断 1 | `LandscapeStage` 无条件深蓝 scrim 抵消亮色底图；旋转提示白字；S8 旧令牌清理漏 scrim | D2/D12/S2：新增 `tone:'day'` 亮色遮罩/旋转文字/兜底渐变，S2 迁移页传 day，S8 默认翻 day + 旧引用断言；C0/C1 截图包含 scrim 真实结果 |
| 阻断 2 | 896 预算算术不成立；微信 2 MB 无机械闸且基线/文档过期；`ui-art.test.ts` 多处硬编码阈值 | D4/D5/S1：压逐文件上限、重算 ≤896、加 `verify-mp-main-size.mjs`、校正 `ASSETS.md` 漂移、统一改阈值表并修正负对照 |
| 阻断 3 | 漏 `Panel.vue` + `panel-*.png`（结算根容器深蓝 9-slice、颜色字面量非令牌） | D12/§6.0/S5：纳入共享组件表，改纸面 9-slice + 令牌化 rgba，更新 `panel.test.ts`/`panel-texture`/`ASSETS.md`；S8 旧色 grep 含字面量 |
| 高 1 | 登录/大厅/历史/钱包未 `@import animations.scss`，新动效假绿 | D7/§7.2/S1：新增 import 接线闸（正负对照）；S2/S3/S7 明确补 import |
| 高 2 | reduced-motion/起始态/属性/fill-mode 闸只覆盖旧清单 | D7/§7.2/S1：通用解析器 + 既例外白名单；入口只用 backwards；§7.1 明示 |
| 高 3 | 按钮伪元素扫光踩 uni-button 坑；贴图闸对嵌套规则失明 | D7：改用真实子元素/固定层；`.btn--primary` 只许 `background:` 简写；扩展 `table-bid-bottom` 解析器 + 正负对照 |
| 高 4 | 新图标清单/归属包未冻结，主包图标计数与校验会连锁红 | §5.1/D4：冻结 5 个新主包图标（rules/history/counter/gift/settings 56×56）、现有图标清单、主包/分包归属、`manifest.main` 27→33、`SIZE_BY_FILE`/`expectedSize`/verify/ASSETS 同步；主包页不得引用分包图标 |
| 高 5 | 大厅 6 档/玩法页新横幅在 1334×750 会纵向溢出且无滚动 | D10/D11/§8：`.lobby__level-list` 纵向滚动、玩法页高度预算 + `.game__stage` 滚动兜底；每片截图核对 1334×750 与 844×390；奇数档位 2 列左对齐 |
| 高 6 | 共享组件归属不清、C1 暴露深色 NoticeStack；z 序描述与事实相反；漏列测试 | §6.0 归属表（NoticeStack/ConnectionOverlay 归 S2、GameRuleDialog S4、Panel S5）；D8 按既有分页 z 序（10/16/15/20）；补 `mode-theme`/`panel-texture`/`rule-display`/`table-hud` 等测试到对应片 |
| 高 7 | 牌桌换肤与零底板/固定几何/9-slice 源码闸冲突 | §7.3 牌桌不可变契约表 + 各片验收清单；`table-center`/`table-settlement-ui`/`mahjong-board` z 序等明确保留 |
| 高 8 | 麻将新肤对比度口径弱、只测 4 色对 1 硬编码底 | D13/§7.2：`mahjong-skin` 从 `uni.scss` 读真值计算全部前景/背景配对 ≥4.5，禁硬编码背景；旧色值扫描保留 |
| 高 9 | 新装饰层缺 pointer-events/aria-hidden/层级纪律，可能挡 info 按钮 | §4/§8/D10：装饰统一 `pointer-events:none` + `aria-hidden="true"`、层级低于交互；勾标不抢右上 info；info 维持 sibling 定位；加 DOM/样式断言 |
| 高 10 | 素材规格缺像素尺寸/alpha/显示盒/校验入口；第三玉牌印徽与槽不一致；`<image>` 显式宽高/核心清单未落项 | §5.1/D4/D6：完整素材表（尺寸/位深/alpha/显示盒/上限/归属/校验）；两枚玉牌印徽两个槽；`CORE_UI_ASSETS` 加 emblem/texture；显式宽高源码断言；字节互异 |
| 高 11 | 旧令牌清理连锁面被低估；裸 hex/1px 闸射程比声称窄 | D2/S8：列出保留令牌/迁移页零引用（gold/night/mj 规则）；`App.vue` 头像色换新令牌；明确机械闸射程并在 S8 用扩展 grep 核对模板/脚本内联 |
| 高 12 | 登录双栏/5 字段/软键盘与整列滚动约束未落 | D9/§8：滚 `.login` 整列、面板不内滚、`.btn--ghost` 直接子元素、保留不设 `inputmode="tel"`、844×390 手机横屏 + 5 字段实测 |
| 高 13 | S1 全局素材替换让未迁移页半换肤；检查点偏晚；“每片可独立回滚”不准确 | S1 拆为「只新增」、旧文件重绘在消费片覆盖；C0（S2 后）小检查点先确认风格；回滚口径改「按逆序 revert + 每片独立 commit」 |
| 低 1–10 | `--redgold` 改名、MahjongBoard 内联色过期、新旧金色并存、纹理槽选择、line-height 单位纪律、父级锚点清单、S8 走查执行器、CSS 槽位 file:// 风险、新配色前景未定义、`ui-art` 硬编码/ASSETS 漂移 | 逐项并入 D2/D4/D5/D6/D8/D13/D14/D19、§4、§7.1、§8、§11、§12 |

### 12.3 对照微乐麻将的补充审查（2026-12-25，用户要求）

| # | 发现（微乐 vs 当前 spec） | 性质 | 处置 |
|---|---|---|---|
| 1 | 系统原生弹窗未纳入：牌桌退出确认、记牌器购买确认用白色 `uni.showModal`；大厅退出无确认直接登出；提现密码输入用 `uni.showModal` | 遗漏（全流程观感断点 + 误触风险） | 新增 D20/§8.2：新增 `GameConfirmDialog` 替换前两处 + 大厅退出确认；提现密码保留为有意例外 |
| 2 | 冷启动无品牌启动/加载层：有本地令牌时仍先挂载登录页再对齐跳大厅，可能闪表单 | 遗漏（流程连贯感） | 新增 D21/S2：登录页在 `auth.page !== 'login'` 时渲染品牌启动层（纯 CSS + 既有状态） |
| 3 | 页面「状态页」覆盖不全：只写了页面默认态，未约束 loading/empty/error/offline/locked/disabled/urgent/busy/waiting 等 | 遗漏（容易只换默认态） | 新增 D21/§8.1 状态覆盖矩阵，逐页列出必须换肤的状态 |
| 4 | 大厅没有显性「战绩」入口（只能在头像菜单里）；微乐主界面直接可见战绩 | 交互差距 | 新增 D23/S3：顶栏加「战绩」图标入口（复用现有历史页与图标，不改路由/菜单） |
| 5 | `wot-design-uni` 控件不跟随令牌：玩法页房间列表 `wd-cell-group/wd-cell/wd-tag/wd-loadmore`、结算 `wd-divider` 会保持组件库默认观感 | 遗漏（新皮肤一致性） | 新增 D22/S4/S5/S6：`:deep()` + wot CSS 变量或等价原生 view 统一纸面/新中式标签 |
| 6 | 历史页筛选 `▾` 字符箭头、筛选遮罩/下拉、钱包三 tab/回跳查询面板/充值档位/提现统计等细节控件未逐项列出；历史/钱包只写「统一换肤」 | 细化遗漏 | S7 增加逐页状态与控件清单；D22 规定 `▾` 换 CSS 箭头并巡检残留字符图标 |
| 7 | 2 人斗地主结算「查看牌桌 / 返回结算」、重发提示条、更多菜单设置、麻将等待/托管/提示弹层/桌内规则弹层等既有状态未点名 | 细化遗漏 | S5/S6 增加状态覆盖清单 |
| 8 | 微乐有但本仓无服务端/数据支撑的体验（短信/一键登录、找回密码、用户协议勾选、上传头像、快捷语/表情/语音聊天、商城/活动/签到/任务/好友/排位/排行榜/省份地图/在线人数、新手引导、分享、金币飞入数字滚动动画、3D 牌桌立绘、大厅 BGM 开关等）在 spec 中未明确排除 | 范围边界 | §2.2 增加明确「不做清单」；若要做属独立新需求（协议/服务端/素材） |

### 12.4 用户裁决补录（2026-12-25）

- 用户协议与隐私政策：**加**，由开发方起草，按平台利益最大化（D24；纯客户端勾选/文档/本地同意记录，上线前法务终审）。
- 短信验证码、一键登录、忘记密码：**不做**。
- 大厅/玩法页入口级设置（音乐/音效/震动）：**加**（D25，共享 `SettingsDialog` + 顶栏齿轮入口，复用既有音频/触感持久化）。
- 新手引导、快捷语/表情、战绩分享、角色立绘等：**本次坚持不做**（已在 §2.2 固化）。
- Demo 骨架图：**先画**（D26，`.superpowers/weile-mockup/` 一次性 spike，6 屏：登录/大厅/玩法/斗地主桌/麻将桌/结算；不写测试、不入主流程；确认方向后再写实现计划）。

### 12.5 骨架图反馈修订（用户 2026-12-25）

用户审视首版 Demo 骨架图后反馈「风格有点太卡通了，需要稍微正式一点」。已把视觉方向由「晴昼国风（卡通萌系）」修订为「雅致新中式 · 青玉鎏金」并重画 6 屏骨架图（`.superpowers/weile-mockup/shots/`）：去糖果色/粗黑描边/大眼吉祥物/emoji，改为宣纸米白、青玉/黛蓝/朱砂沉稳配色、细金线、宋体标题、山水云雾底图与小型玉牌印徽；牌桌改深青玉毡面+胡桃木细金边；§4 色板/配对对比度、D2/D4/D5/D6/D9–D15/D26 及相关素材清单（`emblem-jade.png`/`emblem-win.png` 替代 `mascot-*.png`）已同步更新。

### 12.6 自我审查（2026-12-25，方向改为雅致新中式后）

| # | 发现 | 处置 |
|---|---|---|
| 1 | **字号/密度失真（最大风险）**：骨架图用 14–16px 小字是在 1600×900 下画的；仓库真实字号令牌 `$ftl-font-sm/md/lg/xl` = 26/28/32/40 设计像素（手机 k≈0.52 后 13.5px 起），直接照骨架图字号实现会在真机不可读；反之按真实字号排版，骨架图里塞的副文案/标签会挤爆 | §4 新增「字号与密度」约束（信息文字 ≥ `$ftl-font-sm`；小字仅非必需角标且 ≥20px；骨架图字号密度仅为示意，不得照抄；放不下减文案/滚动）；D26 写入同样免责；C0 必须用真令牌 + 844×390 走查 |
| 2 | **毡面对比度**：`gold-light #e7c98a` 在 `felt-1 #1f6b58` 上仅 3.97 < 4.5，模拟图座位金币小字会不达标；`gold` 在毡面上更低（2.48） | §4 增加牌桌配对（已按实算修正）：`felt-1` 小字只用 `paper`（5.94）；`gold-light` 只能用于 `felt-2`（5.48）/`felt-3`（7.54）；`gold` 只作装饰/水印；S6 的 `mahjong-skin` 对比度测试覆盖这些配对 |
| 3 | **语义色未定义**：新色板下哪些操作该青玉/鎏金/朱砂/黛蓝没有写死，各页可能各画各的 | §4 新增「语义色用法」：主操作=青玉、奖励/选中/胜方=鎏金、危险/胡/退出/失败=朱砂、提示/信息/辅助=黛蓝或纸面、同类操作不跨页混用 |
| 4 | **模拟图含虚构文案**：档位卡「新手友好/进阶对局/高手云集」与玩法页副标题不是服务端字段，违背「不造后端没有的数据」 | 已从骨架图移除（改回真实字段/既有 tagline）；D26 写明模拟文案不得带入实现 |
| 5 | **`hero-login.png` 与摹拟图不一致/冗余**：mockup 用 CSS 圆环 + emblem 构成登录主视觉，spec 却要求生成 720×960 hero 图并消费 | 修订 D6/§4/§5.1/S1/S2：`$ftl-art-hero-login` 槽保留但默认 `none`（CSS + emblem 兜底），本片不生成 hero 文件；预算估算降至约 745 KiB；文件/核心清单/测试同步 |
| 6 | **残留卡通措辞与旧命名**：D/S 多处仍写「亮色国风/3D/胶囊/粗描边/主题渐变」「三态玉牌印徽」「hero + 漂浮装饰」等与修订后的方向冲突 | 已全部改为「雅致新中式/青玉鎏金/细金线/圆角分段/沉稳色阶」；`mascot-*` 引用清零；§12.5/§12.6 留痕 |
| 7 | **游戏感可能回调过头**：去卡通后若过度克制会接近「商务后台」，与用户最初「不要死板、像微乐」张力 | 当前取平衡：保留宝石色阶、金边高亮、轻量立体按钮、牌桌深青玉+木金桌沿与结算庆祝；C0/C1 目视确认，若偏素可小幅提高金色/饱和度而不回到卡通 |
| 8 | **宋体跨端回退**：Android 无 STZhongsong/SimSun，可能回退 Noto Serif/Sans | 字体只用于标题/大字且不依赖精确字宽（自适应容器、可换行）；回退无衬线仍保留字重/字距；C0/S8 至少在桌面 Chrome 与一个 Android 真机/模拟器核验（按既有可用环境，如实记录） |
| 9 | **骨架图只覆盖默认态**：注册态、设置/协议/确认弹层、匹配中、断线/失败/空态、6 档滚动等未画图 | 已由 §8.1 状态矩阵与 D24/D25 定义；这些以 S2–S7 的真实页面 + C0/C1 截图验收，不以骨架图替代 |
| 10 | **新图标数量与清单同步**：新增 5 个主包图标（rules/history/counter/gift/settings）后 `manifest.main` 27→33、`SIZE_BY_FILE`/`expectedSize`/`verify-asset-paths`/`ASSETS.md` 均需更新 | 仍按 §5.1/D4/S1 冻结清单执行；S1 测试同步（清单已写 32） |

### 12.6.1 主题切换记录（2026-12-26）

用户反馈浅色宣纸版「太白」，对比三方案 mockup 后选定 **方案 A 墨玉鎏金**。已将 `$ftl-gf-*` 重映射为深青玉/墨绿底 + 鎏金线 + 象牙白文字，新增 `$ftl-gf-ivory` / `$ftl-gf-ink-on-gold`；重新生成深色 `bg.jpg`/`bg_table.jpg` 与深色 `texture-paper.png`；更新 `gf-palette.test.ts` 对比度配对；登录页真浏览器截图复核通过（`.superpowers/ui-polish/screens/theme-a-login.png`）。
