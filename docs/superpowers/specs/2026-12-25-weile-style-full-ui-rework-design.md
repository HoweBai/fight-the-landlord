# 微乐风全流程 UI/交互焕新（登录 → 大厅 → 玩法 → 牌桌 → 结算）设计 spec

> 日期：2026-12-25
> 状态：草稿（待对抗审查 + 用户批准）
> 基准产品：微乐麻将（微乐四川麻将移动版 / 微乐家乡麻将移动版的公开界面）
> 适用分支：`dev`
> 关联文档：`docs/dev-process.md`、`docs/superpowers/specs/2026-12-19-lobby-ux-borrow-design.md`、`docs/superpowers/specs/2026-12-24-ui-polish-p1-p10-design.md`、`apps/client/src/static/ASSETS.md`

## 1. 背景与问题

用户反馈：当前麻将（及整个客户端）体验一般、界面「太死板」。要求以**微乐麻将**为基准，除玩法外，把**从注册/登录到打完对局**的整个流程的 UI 与交互界面都向成熟产品对齐；用户已明确「可以先不考虑版权问题」，并裁决按建议执行：**方案 A（分层重做皮肤 + 全流程重排）+ 素材 S3（先用项目原创生成素材搭骨架、立绘留槽）+ 牌桌也换成明亮国风同主题**。

现状（勘察结论，2026-12-25）：

- 主题：深蓝夜空底图（`bg.jpg`）+ 深蓝半透明面板 + 金色主按钮（`login.vue` / `lobby.vue` / `game.vue`）；麻将桌是深红金皮肤（`MahjongBoard.vue` 及 `mahjong/*.vue`，令牌 `$ftl-color-mj-*`）。整体观感偏「后台管理 / 开发者工具」，缺少游戏感。
- 登录页：单列居中表单 + 深蓝面板，无插画/角色/IP；注册态 5 个字段（含邀请码）纵向压高度。
- 大厅：[lobby.vue](apps/client/src/pages/lobby/lobby.vue) 为顶栏 + 左「选择玩法」（分类页签 + 两列变体网格 + 最近玩过）+ 右「选择底分」（免费/金币场切换 + 2 列档位卡），信息完整但全是同一种深蓝卡片 + 文字列表，层级靠文字大小区分。
- 玩法页：[game.vue](apps/client/src/pages/game/game.vue) 顶栏 5 个文字按钮 + 中央「场次名 / 底分 / 开始游戏 / 好友房」四件，匹配中只是文字 + 三个点；好友房/规则/记牌器/等待提示都是同样的深蓝面板弹层。
- 牌桌：`DdzBoard` / `PdkBoard` / `MahjongBoard` 与共享组件（`Seat` / `Hand` / `PlayArea` / `BidPanel` / `TableHud` / `TurnTimer` / `Settlement` / `PdkSettlement` / `MahjongSettlement` / `MoreMenu` / `NoticeStack` / `ConnectionOverlay` 等）视觉偏平面、反馈安静。
- 历史/钱包/充值/提现：同一套深蓝面板，与大厅一致但同样偏「系统页」。
- 微乐可借鉴点（对照 App Store 公开截图，参考图存 `.superpowers/research/weile-mj/`，仅作研究、不入库）：明亮暖色（天蓝/奶白/翠绿/金色）、大面积圆角卡片与粗描边、渐变与高光、玩法/档位卡带主题色与吉祥物/徽章、大图标入口、角色插画与氛围元素、按钮大而立体、反馈热闹；不可照搬点：本仓没有服务端数据源的运营/商业化入口（活动、签到、月卡、商城、赛事、段位、在线人数、省份地图等）。
- 仓库既有硬约束（必须继续满足）：`uni.scss` 是 design token 唯一真源且 `.vue`/`.scss` **禁止裸 hex**；禁止 `1px`（一律 `$ftl-hairline` = 2px）；尺寸一律 `px` 设计像素、禁止 `rpx`；牌桌区（`src/components/**` + `src/pages/table/**`）**禁止 `setTimeout/setInterval`**；动效起始态**不得**用 `opacity: 0`（只能从位移/缩放起手）、错峰走内联 `--ftl-delay`、必须有 `prefers-reduced-motion` 降级；客户端只依赖 `@fight-the-landlord/protocol` 与 `vue`/`pinia`/`socket.io-client`，不得引入 shared 或新依赖；素材有体积预算（`asset-budget.test.ts`：`main/ui` 768 KiB、`table/ui` 400 KiB、`table/mahjong` 1250 KiB 等），主包直接关系微信 2MB 配额；底图只能由 `LandscapeStage.vue` 的 `<image class="stage__backdrop">` 铺设（App 发布态 `file://` 下内联绝对 `url('/static/...')` 不加载）；画布最小设计尺寸 1334×750（`useLandscapeCanvas.layoutMetrics`）。

## 2. 目标与非目标

### 2.1 目标

1. 用**同一套明亮国风休闲视觉语言**覆盖从登录/注册到结束一局的全流程（含历史/钱包等周边页），让界面从「系统页」变成「游戏」。
2. 布局与交互节奏向微乐靠拢：大而清晰的层级、游戏化卡片、插画与吉祥物、明确的按压/选中/等待/结算反馈、成体系的 CSS 动效。
3. 质感差距最大的登录/大厅/玩法页先落地样板供用户目视确认，再推牌桌与周边。
4. 全程不改业务逻辑、协议、服务端、配置中心、数据库、admin；保留全部现有功能、文案、数据真实性（不造后端没有的数据）。

### 2.2 非目标（不做）

- 不新增任何后端字段/协议/接口、不新增服务端能力；不接活动/签到/月卡/商城/赛事/段位/图鉴/直播/客服/在线人数/排行榜/省份地图等微乐入口。
- 不引入新 npm 依赖；不引入新音频素材（沿用既有 `sfxOn` 音效与麻将语音；不新造语音开关）。
- 不修改任何游戏规则与牌局逻辑（斗地主/跑得快/麻将/红中/山西/广东等）、不修改计分/结算/金币/充值/提现/广告/邀请码业务语义、不改 `packages/protocol`。
- 不重绘麻将牌面（`pages/table/static/mahjong/` 146 个文件保持不动）与扑克牌面（`table/static/cards/` 保持不动）；只改牌桌表面/组件/背景。
- 不改变牌桌几何布局（`mahjong-layout-v21.ts` 的 rects/cols/rows 等纯函数与 `--mj-u` 缩放模型保持；斗地主/跑得快牌桌现有区域布局保持）—— 牌桌只做换肤 + 反馈动效。
- 不使用任何第三方素材或抓取微乐素材（素材继续走项目原创生成脚本，`ASSETS.md`/`THIRD-PARTY-NOTICES.md` 口径不变）；为后续替换更高保真立绘预留槽位（S3 策略）。
- 不做竖屏布局（App 锁横屏；H5 竖屏只保留既有旋转提示）；不做深色模式；不改主题切换（不提供旧皮肤开关）。

### 2.3 成功标准

- 用户目视走查（真浏览器截图/测试服）认可登录、大厅、玩法页、牌桌、结算全链路「像游戏、不死板」，与微乐参考的整体气质（明亮、圆润、有层次、有反馈）接近，同时布局/信息不劣化、可用性不下降。
- 全量自动验证通过（除既有环境失败 `app-endpoint.test.ts`）：客户端单测、`vue-tsc`、`build:h5`、`verify-asset-paths`、素材预算与源码闸；小程序主包体积仍 < 2 MB（如构建可行）。

## 3. 方案与用户裁决

| 方案 | 内容 | 取舍 | 结论 |
|---|---|---|---|
| **A 分层重做皮肤 + 全流程重排（选）** | 新建视觉令牌与基础样式/动效层；把主题从深蓝夜空换成明亮国风休闲；逐屏重排登录、大厅、玩法/匹配、好友房、牌桌、结算、历史/钱包；保留全部业务逻辑、协议、store、路由、文案锚点；分片提交、逐片回滚 | 工作量最大、涉及大量源码闸测试更新；但可分批验收、可回滚、最终效果最完整 | **用户裁决采用** |
| B 并行新建一套微乐风页面（`xx2` + 开关） | 旧页保留、新写一套页面 | 逻辑重复、维护双份、探针/测试锚点重建、与单根/源码闸纪律冲突、周期最长 | 否决 |
| C 只换视觉皮 | 只换配色/圆角/图标/背景，不动布局与交互节奏 | 最快但信息架构与交互仍是表单风，离微乐差距明显 | 作为 A 的子步骤（基座）吸收，不单独作为终态 |

素材策略用户裁决按建议走 **S3**：

- **S1** 生成脚本原创插画/图标/吉祥物（选定）：可控、可复现、预算内，与仓库既有 `scripts/gen-ui-icons.mjs` / `gen-ui-art.mjs` 一致；精细度不及微乐 3D 立绘。
- **S2** 用户提供素材/设计图（后续可选）：本 spec 为登录主视觉、吉祥物预留可替换槽位与文件命名；将来同名覆盖即可。
- **S3** 先用 S1 搭好结构与动效，角色/立绘位留槽、后续换 S2 素材（选定）。

## 4. 视觉方向与设计语言（「晴昼国风」）

> 纯原创方向，由开发方定为默认（用户已授权「按建议来」）；S1 样张出来后在检查点由用户目视确认/纠偏。

- **气质**：晴天江南牌馆 / 国风休闲棋牌——明亮、温暖、圆润、有光泽、有喜感；不再是夜色深蓝或旧红金。
- **配色（新增 `$ftl-gf-*` 令牌族，值只定义在 `uni.scss`）**：
  - 天空/底：`$ftl-gf-sky-1: #6fc9f7`、`$ftl-gf-sky-2: #c8f0ff`、`$ftl-gf-sky-3: #fff4d6`；纸面：`$ftl-gf-paper: #fff8e6`、`$ftl-gf-paper-deep: #f3e2bd`；墨色文字：`$ftl-gf-ink: #3a2a1c`、`$ftl-gf-ink-soft: #6b533d`、`$ftl-gf-ink-muted: #9a8268`；粗描边：`$ftl-gf-outline: #5a3a1e`。
  - 主色玉青：`$ftl-gf-jade: #1f9d6c`、`$ftl-gf-jade-deep: #0f6b4a`、`$ftl-gf-jade-light: #7be0b4`；辅色湖蓝：`$ftl-gf-azure: #2e8bd6`、`$ftl-gf-azure-deep: #1b5fa6`；朱红：`$ftl-gf-vermilion: #ec5b43`、`$ftl-gf-vermilion-deep: #b93523`；金：`$ftl-gf-gold: #ffb302`、`$ftl-gf-gold-light: #ffe27a`、`$ftl-gf-gold-deep: #c77800`；木色：`$ftl-gf-wood: #a9682f`、`$ftl-gf-wood-deep: #6f3f1a`。
  - 牌桌毡面三档：`$ftl-gf-felt-1: #2aa36b`、`$ftl-gf-felt-2: #1a7d52`、`$ftl-gf-felt-3: #126040`。
- **形状与质感**：大圆角（卡片 20–28px、胶囊按钮/页签）、`$ftl-hairline`(2px) 暖棕粗描边、顶部高光内阴影 + 底部厚边（3D 按钮可按压）、面板用浅纸纹；卡片带主题渐变与高光斜纹；关键按钮金色/玉青大按钮；标题可用双层文字阴影（仅 token 色）。
- **插画与吉祥物**：原创吉祥物「发仔」——一张拟人化绿色「發」牌小精灵（圆眼、短手短脚、头顶金元宝/红绸），三种表情姿态（开心/加油/胜利）；用于登录主视觉、大厅/空态、匹配等待、结算。登录/大厅背景为原创国风晴昼场景（天空、云、远山、牌楼/亭子、灯笼、飘浮麻将牌与铜钱）。
- **图标**：统一为圆润高光风（加外描边、顶部高光、暖色底），重绘现有 `mode-*`、`family-*`、`level-emblem-*`、`icon-*`、`settle-*` 等（保持文件名/尺寸映射约定）。
- **牌桌**：明亮国风牌桌——翠绿毡面 + 木纹/金边桌沿 + 浅纸色面板；麻将桌由红金改玉青/翠绿 + 暖金描边；牌面沿用现有素材。
- **立绘槽（S3）**：新增 art slot —— `$ftl-art-hero-login`（登录主视觉，默认指向原创生成图）、`$ftl-art-mascot-cheer` / `$ftl-art-mascot-win`（吉祥物姿态，供大厅/结算等）；缺图/未定义时组件退到 CSS 渐变底（不白屏）；将来替换立绘只改槽位/同名文件。

## 5. 决策表

| # | 决策 | 结论 | 理由/边界 |
|---|---|---|---|
| D1 | 总体方案 | 方案 A 分层重做 + 全流程重排；素材 S3；牌桌同主题换亮色 | 用户裁决「按建议来」 |
| D2 | 视觉主题 | 「晴昼国风」；新增 `$ftl-gf-*` token 族；页面按片迁移，迁移完成后旧深蓝/红金页面令牌不再被引用（旧令牌可保留为历史或清理，按计划定） | 新令牌层避免一次性改全局值波及其他未迁移页；token 单一真源、禁止裸 hex |
| D3 | 数据与协议 | 纯客户端改动；不新增/修改协议、服务端、配置、admin、数据库；不造后端没有的数据 | 仓库红线；用户要求只做 UI/交互 |
| D4 | 素材 | 全部由扩展后的生成脚本原创产出（`scripts/gen-ui-art.mjs`、`scripts/gen-ui-icons.mjs`，可新增 `scripts/gen-ui-mascot.mjs`）；生成物入库；更新 `ASSETS.md`、`ui-icons.json`、`verify-asset-paths.mjs` 与相关测试 | 延续 2026-12-23/24 体系（SVG→canvas→PNG/JPEG 量化）；同名覆盖降低改动面 |
| D5 | 素材预算 | `main/ui` 预算 768 KiB → **896 KiB**（新增主视觉/吉祥物/重绘图标）；`table/ui` 维持 400 KiB；`table/mahjong` 不动；`ui-art.test.ts` 阈值：`bg.jpg` ≤ 160 KiB、`bg_table.jpg` ≤ 190 KiB、`logo.png` ≤ 240 KiB、`hero-login.png` ≤ 110 KiB、吉祥物单张 ≤ 40 KiB；`asset-budget.test.ts` 同步；实测 mp-weixin 主包仍 < 2 MB（现 1.68 MB） | 现主包 UI 612.1 KiB，留新主题空间；若仍吃紧优先压 JPEG 质量/降 logo 尺寸，不突破总包 2 MB |
| D6 | 立绘槽 | 新增 `$ftl-art-hero-login`、`$ftl-art-mascot-cheer`、`$ftl-art-mascot-win` 三个槽位（`art-slots.test.ts` 登记）；组件缺图走 CSS 渐变兜底 | S3 策略；方便将来替换高保真立绘 |
| D7 | 动效体系 | 全部 CSS 动画：只动 `transform`/`box-shadow` 等，不起始 `opacity: 0`；错峰用 `--ftl-delay`；新增关键帧全部纳入 `prefers-reduced-motion` 降级块；牌桌区零 JS 定时器；动效不承载功能/状态；不做依赖动画结束的回调 | 既有 `animations.test.ts` 纪律；低端机/降级可见 |
| D8 | 锚点保留 | 保留全部既有 class 名、按钮/标签文案、`aria-label`、关键 DOM 顺序（如 `.login__field input` 顺序）、事件语义、弹层关闭方式（裸 click + `@click.stop`，禁用 `.self`）；只改样式与布局容器时同步更新被影响的源码闸测试；不改业务函数与 store 调用 | 数百条行为/源码测试锚在现有结构上；行为测试必须原样绿 |
| D9 | 登录布局 | 改用**双栏**（左主视觉/吉祥物/logo，右表单卡片）；覆盖 2026-09-27「单列居中」旧裁决（新用户指令优于旧决定）；注册态多字段仍须在 1334×750 最小画布内可完成（必要时整列滚动）；`.login__logo` 品牌位仍只保留图标不重复应用名文字；`.btn--ghost` 仍在面板外 | 提升「游戏感」的主要位置；保留既有验证/邀请码逻辑 |
| D10 | 大厅布局 | 保留左右两栏信息架构（左玩法分类+网格+最近玩过；右场次切换+档位卡），改为明亮游戏化卡片：玩法卡主题渐变+图标徽章+选中高亮/勾；档位卡五档大渐变+徽标水印+大号场次名/底分+锁态；顶栏改为浅色玻璃条 | 不动已有交互流（点卡只选中、点档位进玩法页）；降低行为测试风险 |
| D11 | 玩法页布局 | 改为「关卡页」结构：顶栏（返回/规则/战绩/记牌器图标按钮 + 玩法名）/ 中央玩法主视觉横幅 + 场次大卡（场次名/底分）/ 大号立体「开始游戏」/ 好友房次级卡；匹配中加脉冲环与动态点（仅视觉，文案与计时沿用现有）；人数/换三张分段改胶囊页签 | 保留 `.game__match button` 唯一性、`.game__friends-open` 门控等测试约束 |
| D12 | 弹层体系 | 好友房（双栏结构保留）、规则弹层、记牌器、玩家菜单、救助确认、更多菜单、连接浮层、NoticeStack 全部换浅纸色/国风面板 + 统一标题栏/关闭键（保留文本） | 一屏视觉一致 |
| D13 | 牌桌换肤 | 斗地主/跑得快/麻将桌与共享组件全部换亮色国风：格纹/毡面、木金桌沿、米白面板、立体彩色操作键；麻将 `$ftl-color-mj-*` 更新为新色值（与 `MahjongBoard.vue` 内联 JS 色值同步），`mahjong-skin.test.ts` 改为新色禁用/对比度口径；v21 几何 layout 与 `--mj-u` 不变；牌面素材不变 | 几何/规则零风险；换肤可回归验证 |
| D14 | 结算演出 | `Settlement` / `PdkSettlement` / `MahjongSettlement` 增加错峰入场、标题绶带/光效、分数行层级、主按钮大而立体；数字仍逐字来自服务端（零计算）；不新增基于时间流的状态机（沿用既有揭示延迟 composable） | 守住 F02 零计算与结算时序契约 |
| D15 | 周边页面 | 历史、钱包、充值、提现统一换肤，保留所有数据逻辑、状态映射与锚点 | 全流程一致 |
| D16 | 测试与走查 | 每片 TDD（先红后绿）+ 独立代码审查 + 真浏览器（Chrome headless）全链路截图走查：登录/注册 → 大厅（免费/金币、玩法切换）→ 玩法页（开始/匹配/好友房/规则）→ 牌桌（斗地主、麻将）→ 结算 → 历史/钱包；检查点 C1（经 S4 后）交用户目视确认风格方向 | dev-process 要求；观感不能只靠单测 |
| D17 | 已知边界 | 生成矢量插画的精细度低于微乐 3D 商业美术（S3 已授权）；牌面素材不重绘；不新增音效；真机 APK 仅在收口阶段按需走查（桌面 Chrome headless 必做，测试服部署可选） | 如实登记 |

## 6. 分片实施设计

> 每片独立可测、可提交、可回滚；顺序与依赖如下。每片内部的精确任务拆解留到实现计划（writing-plans）。

### Phase A：基座与主链路样板（检查点 C1）

#### S1 视觉基座与素材体系

- **令牌**（`apps/client/src/uni.scss`）：新增 `$ftl-gf-*` 色板（§4）、圆角（`$ftl-radius-xl: 28px` 等）、阴影（卡片浮起、3D 按钮厚边、金色/玉青光晕）、描边/字重/字阶补充；改 `$ftl-art-panel-texture` 为新纸纹或新增 `$ftl-art-paper-texture`（art-slots 登记）；新增 `$ftl-art-hero-login`、`$ftl-art-mascot-cheer`、`$ftl-art-mascot-win` 槽位（缺省值指向新生成素材或 `none` + CSS 兜底，按实际落地显式登记）。
- **动效**（`src/styles/animations.scss`）：新增页面入场（`.ftl-page-in`，子元素错峰 `--ftl-delay`）、卡片/按钮按下、漂浮装饰（麻将牌/铜钱/云）、按钮扫光（伪元素）、匹配脉冲环、结算标题/行入场等关键帧与类；全部纳入 `prefers-reduced-motion` 降级块；保持起始态可见（只用 transform）。
- **素材生成**（`scripts/gen-ui-art.mjs`、`scripts/gen-ui-icons.mjs`，可新增 `scripts/gen-ui-mascot.mjs`；生成物入库）：
  - `static/ui/bg.jpg`（2668×1500，晴昼国风全景：天蓝渐变、云、远山、牌楼/亭台、灯笼、飘浮麻将牌与铜钱；下部/中部留低对比区域）；`pages/table/static/ui/bg_table.jpg`（2668×1500，明亮牌桌场景底，兼顾玩法页与牌桌）；`static/ui/logo.png`（768×384，新国风字标/徽章，仍只含品牌图标）。
  - `static/ui/hero-login.png`（原创主视觉：发仔 + 麻将牌 + 灯笼/云，≤110 KiB）；吉祥物三态 `mascot-*.png`（≤40 KiB/张）。
  - 重绘现有 UI 图标集（`mode-*`×8、`family-*`×2、`level-emblem-*`×5、`coin.png`、`session-free.png`、`icon-*`×6、`empty-state.png`、`wallet-*`×2、`texture-panel.png` 等；保持文件名与约定尺寸，`ui-icons.json`/测试同步）；牌桌分包 `icons/`（more-*×3、settle-*×21）同步换新风格。
- **测试**：`ui-tokens.test.ts`（新令牌结构、无裸 hex、无 1px/rpx）、`animations.test.ts`（新动画降级覆盖 + 起始态）、`art-slots.test.ts`（新槽位登记）、`ui-icons.test.ts`（新素材尺寸/映射）、`ui-art.test.ts`（新图魔数/尺寸/体积阈值）、`asset-budget.test.ts`（`main/ui` 896、`table/ui` 400）、`backdrop.test.ts`、`verify-asset-paths.mjs` 核心素材清单、`ASSETS.md` 更新。

#### S2 登录 / 注册页

- 左 55%：新底图上的主视觉区——`login__logo` 居上（保留「品牌位只留图标」），`hero-login.png` + 吉祥物漂浮 + 装饰麻将/铜钱；右 45%：`.login__panel` 浅纸卡片（大圆角 + 暖棕粗描边 + 纸纹 + 高光），`login__seg` 胶囊切换（玉青/金），输入框白底圆角 + 聚焦光晕，主按钮大号金色 3D（按压下落）。
- 保留：字段顺序/文案/占位符（手机号、密码+显示/隐藏、确认密码、昵称、邀请码）、分段控件、单主按钮、`.btn--ghost` 面板外、NoticeStack 浮层、全部校验与邀请码懒拉逻辑；注册态（最多 5 字段）在 1334×750 下可完成（超高则整列滚动）。
- 动效：根 `.ftl-page-in`；主视觉浮入、面板弹入、字段错峰、按钮扫光；reduced-motion 全关。
- 测试：`login-screen.test.ts` 行为全绿；`login-layout.test.ts` 更新布局/结构断言（双栏、品牌位、主按钮、间距令牌）。

#### S3 大厅页

- 顶栏：浅色玻璃条——头像（新头像环）+ 昵称 + 金币胶囊（金币图标 + 余额，点击仍进钱包）+ 领取救助（条件不变，礼物图标）+ 退出（圆钮/文字保留）。
- 左栏 `.lobby__modes`：纸面大面板；标题 + 最近玩过金胶囊；分类页签为立体胶囊（图标+名称+计数）；玩法卡 2 列：主题色渐变底 + 大图标徽章 + 短名 + 一句话说明 + 「最近玩过」角标；选中态金边/抬升/勾标；右上 info 圆钮仍在 `.lobby__mode-wrap` 内绝对定位。
- 右栏 `.lobby__levels`：场次切换为双胶囊分段（免费场/金币场，带图标）；档位卡 2 列：五档渐变大卡（绿/蓝/紫/橙/红）+ 大号徽标水印（金币场为金币）+ 大号场次名 + 「底分 N」徽章 + 门槛/入场费行 + 选中高亮/锁定态；保留三态空/错/加载文案。
- 弹层：玩家菜单、救助确认换浅色面板；规则弹层在 S4 统一换肤（大厅引用同一组件，自动生效）。
- 背景/装饰：新 `bg.jpg`；页面内可用 `<image>` 或纯 CSS 装饰漂浮元素（不新增底纹层）。
- 动效：进入错峰（顶栏→玩法面板→档位面板）、卡片按压、选中弹起、玩法切换轻微过渡、锁定图标静态；reduced-motion 全关。
- 测试：`lobby-modes.test.ts`、`lobby-ux.test.ts`、`lobby-mode-families.test.ts`、`lobby-level-tone.test.ts`、`lobby-prefs.test.ts` 行为全绿；仅更新样式源码断言（新令牌/布局值）。

#### S4 玩法页 + 匹配 + 好友房 + 共享规则弹层

- 顶栏 `.game__bar`：左返回按钮（返回图标 + 「返回大厅」文本），中玩法名 `.game__title`（配主题徽章），右「规则 / 战绩 / 记牌器」图标胶囊按钮（文本保留；禁用/门控不变）。
- 中央 `.game__stage`：玩法主题主视觉横幅（模式图标 + 名称 + 主题渐变）→ `.game__scene` 场次大卡（场次名 + 底分徽章）→ 人数/换三张分段改胶囊页签（仍在 `.game__match` 外）→ `.game__match` 内大号 3D 主按钮「开始游戏」→ 匹配中：脉冲环/光晕 + 动态点 + 秒表（沿用现有文案/类）+ 「取消匹配」→ `.game__friends-open` 次级插画卡按钮（门控不变）。
- 左下 PlayerChip 亮色胶囊。
- 等待提示卡（缺人/机器人补位）：亮色卡片 + 图标。
- 好友房弹层：亮色双栏（左创建房间：规则表单分组卡片/胶囊单选/大号玉青主按钮；右加入房间 + 房间列表卡）；字段、默认折叠、重置、创建/加入逻辑不变。
- 记牌器弹层、换三张/规则表单：统一亮色控件。
- `GameRuleDialog`：浅纸卷轴弹窗（标题带、分节标题、正文滚动、圆角关闭钮），prefix 锚点与全部文本不变（大厅/玩法/牌桌三处共用生效）。
- 测试：`game-page-entries.test.ts`、`game-friends-layout.test.ts`、`game-rule-dialog.test.ts`、`lobby-ux.test.ts` 中玩法页相关、`game-mahjong-exchange-ui.test.ts`、`game-player-count-ui.test.ts` 等行为全绿；更新样式源码断言。

> **检查点 C1**：S4 完成后部署/本地起 H5，用 Chrome headless 截取登录、大厅（免费/金币）、玩法页、匹配中、好友房、规则弹层截图，交用户目视确认「晴昼国风」方向；确认后再进 Phase B（若需调整配色/造型/密度，先回改 S1 令牌与样板再继续）。

### Phase B：牌桌

#### S5 扑克牌桌（斗地主 / 跑得快）与共享牌桌组件

- 背景：新 `bg_table.jpg`（`LandscapeStage backdrop="table"`，玩法页与牌桌共用）。
- 共享组件换肤：`Seat.vue`（头像环/昵称/余额/身份徽章亮色化）、`PlayerChip.vue`、`Hand.vue`/`Card.vue` 选中/可出/出牌态（牌面素材不动，只改容器光效与抬升）、`BottomCards`、`PlayArea`、`BidPanel`（叫抢按钮立体化）、`TableHud`、`TurnTimer`（亮色闹钟环/读秒）、`CardCounter`、`MoreMenu`、`NoticeStack`、`ConnectionOverlay`。
- `DdzBoard.vue` / `PdkBoard.vue`：桌面/底牌区/对手座位/操作区改亮色国风面板 + 3D 彩色按钮（出牌玉青、过/提示湖蓝、托管金）；现状布局几何与所有交互/禁用/状态逻辑不变。
- 结算：`Settlement.vue` / `PdkSettlement.vue` 换亮色庆祝风（绶带、分数行卡片、错峰入场、大号主/次按钮）；数字零计算、金币列三态与揭示时序完全保留。
- 测试：`table-*.test.ts`、`seat-layout.test.ts`、`table-settlement-ui.test.ts`、`settlement-*.test.ts`、`ddz-*-board*.test.ts`、`pdk-*.test.ts`、`player-chip.test.ts` 等行为全绿；更新样式/颜色断言；`animations.test.ts` 仍禁止牌桌区定时器。

#### S6 麻将牌桌与麻将结算

- 新 `$ftl-color-mj-*` 值（翠绿毡面 + 暖金/木边 + 米白牌面盘）并同步 `MahjongBoard.vue` 内联 JS 色值（注释要求两处同改）；更新 `mahjong-skin.test.ts`（新禁用旧深蓝/旧红金残留、新前景色对比度 ≥4.5）。
- 组件换肤：`MahjongBoard.vue`（`.mj__felt`、顶栏、座位牌、徽标、听牌行、手牌高亮）、`MahjongSeatChip.vue`、`MahjongHub.vue`（血战盘/中心盘）、`MahjongRiver.vue`、`MahjongMeld.vue`、`MahjongHandBacks.vue`、`MahjongPlayActions.vue`、`MahjongDecisionTray.vue`（换三张/定缺/响应面板）、`MahjongSeatCallout.vue`（气泡弹出）、`MahjongTile.vue`（仅容器态/高亮，不重绘牌面）。全部保持 `--mj-u` 与 v21 geometry 不变。
- `MahjongSettlement.vue`（含共享亮色庆祝风；保留 `mj-settlement__*` 类与零计算口径，`--redgold` 类名保留为锚点但颜色改新令牌，或按计划改名并同步测试——实现计划裁定）。
- 测试：`mahjong-board.test.ts`、`mahjong-decision-tray.test.ts`、`mahjong-settlement.test.ts`、`mahjong-skin.test.ts`、`mahjong-*.test.ts`、`table-seat-geometry.test.ts` 等；几何/行为测试不变绿，样式/颜色断言更新；`scripts/measure-table.mjs` 走查可选核对。

> **检查点 C2**（可选）：牌桌截图走查（斗地主/跑得快/麻将/结算）交用户确认。

### Phase C：周边与收口

#### S7 历史 / 钱包 / 充值 / 提现

- 统一换肤：顶栏返回图标+文字、浅纸面板、亮色入口卡（充值/提现图标）、胶囊页签、空态插画/吉祥物、亮色按钮与弹层；保留全部数据逻辑、状态文案、刷新/轮询/失败态。
- 测试：`history-*.test.ts`、`wallet-*.test.ts` 行为全绿；样式断言更新。

#### S8 收口：全流程走查与文档

- 全链路真浏览器走查（Chrome headless）：登录 → 注册态 → 大厅（切玩法/场次/档位/规则弹层/玩家菜单）→ 玩法页（切人数/换三张/规则/战绩/好友房开合/匹配与取消）→ 斗地主桌（叫抢→出牌→提示→结算）→ 麻将桌（换三张→定缺→摸打→碰/杠/胡→结算）→ 历史 → 钱包 → 充值/提现；桌面 1600×900 与手机横屏视口各一组截图；检查残留旧色/旧视觉（grep 旧深蓝/红金令牌引用）。
- 文档：更新 `ASSETS.md`、`ui-icons.json` 说明、`docs/superpowers/plans/deviation-ledger.md`（如有偏差登记）、本 spec 状态。
- 全量验证：`corepack pnpm -C apps/client test`（除既有环境失败 `app-endpoint.test.ts`）、`run lint`、`build:h5`、`node scripts/verify-asset-paths.mjs`；如环境允许跑 `build:mp-weixin` 核对主包体积 < 2 MB；测试服部署（按 `docs/dev-process.md` §9）视用户是否需要。
- 提交：每任务一提交，带 attribution；必要时推送 `dev`/部署测试服走查（与既有流程一致）。

## 7. 测试判据汇总

机械判据（每片 TDD 维护）：

1. **令牌**：新 `$ftl-gf-*` / 新槽位在 `uni.scss` 定义；`.vue`/`.scss`（除 `uni.scss`）无裸 hex；无 `1px`（用 `$ftl-hairline`）；无 `rpx`；字号/间距/圆角走令牌。
2. **动效**：新关键帧/类在 `animations.scss`；所有新动画类在 `prefers-reduced-motion` 降级清单中；不以 `opacity: 0` 起始；错峰走 `--ftl-delay`；牌桌区无 `setTimeout/setInterval`。
3. **素材**：新图存在且魔数/尺寸/体积达标；`ui-icons.json` 与 `ui-icons.test.ts` 映射一致；`art-slots.test.ts` 登记新槽位；`asset-budget.test.ts` 新预算（`main/ui` 896、`table/ui` 400、其余不变）；`verify-asset-paths.mjs` 核心素材清单通过；`ASSETS.md` 更新。
4. **行为不回退**：现有组件/页面行为测试（登录校验/邀请码、大厅选择/偏好/金币场/门槛、玩法页匹配/好友房/规则/人数/换三张、牌桌出牌/结算零计算/金币三态/揭示时序、历史/钱包/充提状态）全部保持绿；仅当布局/样式确实变化时同步更新对应源码断言测试，并在提交说明写明。
5. **锚点**：保留既有 class 名、文案、`aria-label`、关键 DOM 顺序与事件语义；不引入 `.self` 遮罩关闭；不新增依赖；客户端 import 边界不变。
6. **观感**：真浏览器截图走查（S4 后 C1、S8 全链路）由用户/开发方目视确认；不以单测替代观感判断，也不造假观感判据。

## 8. 错误处理与边界

- **素材缺失**：底图缺失由 `LandscapeStage` 回落默认底图（既有机制）；组件图像素材缺失/槽位为 `none` 时退 CSS 渐变/字体兜底，不出现空 `src` 白块；新素材全部走 `<image>` 或 SCSS 槽位，不在内联 JS/样式中写绝对 `/static/...` `url()`（App 发布态 `file://` 限制）。
- **动画降级**：`prefers-reduced-motion: reduce` 下所有新动效关闭且终态可见；功能不依赖动画完成事件；不新增 JS 时钟（匹配计时沿用既有实现）。
- **小屏/安全区/极端宽高比**：沿用 `LandscapeStage` 缩放与安全区模型；1334×750 最小设计尺寸下登录注册（含邀请码）、大厅、玩法页、好友房、结算均不溢出关键按钮（溢出走整列/列表滚动）；长昵称/长文案截断或换行策略保持/更新在测试中锁定。
- **弹层与遮罩**：沿用「遮罩裸 click + 面板 `@click.stop`」，禁用 `.self`；NoticeStack 始终高于弹层（既有 z 序不变）。
- **数据真实性**：不添加任何后端没有的字段（无在线人数、胜率、排名、活动等）；数值、场次名、门槛全部沿用现有服务端数据。
- **性能**：限制大面积 `backdrop-filter`/重模糊；动效只用 `transform`/`box-shadow`；主包体积控制在预算与微信 2 MB 内。
- **回退**：分片提交，每片可独立回滚；若 C1 用户否定视觉方向，先回改 S1 令牌/样板再继续，不回滚业务逻辑。

## 9. 风险

| 风险 | 影响 | 缓解 |
|---|---|---|
| 大量源码闸测试锁旧样式/旧颜色 | 每片需同步改测试，易反复红 | 保留类名/文案/DOM 锚点；行为测试不动；按片集中更新样式断言并加正负对照；TDD 先红后绿 |
| 生成矢量插画精细度不及微乐 3D 商业美术 | 观感仍有差距 | 强化配色/圆润造型/高光/吉祥物/动效；留立绘槽位；C1 用户确认方向，可后续换 S2 素材 |
| 素材预算/微信主包 2 MB | 构建超限 | 预算上调但实测总量；优先压 JPEG 质量/复用素材/控制新增图标 |
| 牌桌换肤引发几何/状态回归 | 牌桌错位/点击错 | 不动 v21 geometry 与逻辑；只改样式/颜色；现有几何与行为测试 + 截图走查 |
| 工作量跨 8 片、改动面广 | 周期长、上下文大 | 分片独立提交/验证；先样板经 C1 再铺开；每片小步 TDD |
| 主观观感争议 | 返工 | 明确 token 与组件层，改配色/密度集中在 S1 与样式；检查点 C1/C2 提前暴露方向偏差 |

## 10. 涉及文件（预估）

- 令牌/全局：`apps/client/src/uni.scss`、`apps/client/src/styles/animations.scss`、`apps/client/src/App.vue`
- 页面：`apps/client/src/pages/login/login.vue`、`pages/lobby/lobby.vue`、`pages/game/game.vue`、`pages/table/table.vue`、`pages/history/history.vue`、`pages/wallet/{wallet,recharge,withdraw}.vue`
- 共享组件：`components/LandscapeStage.vue`（仅必要时保持映射）、`GameRuleDialog.vue`、`MoreMenu.vue`、`NoticeStack.vue`、`ConnectionOverlay.vue`、`PlayerChip.vue`、`Seat.vue`、`Hand.vue`、`Card.vue`、`BottomCards.vue`、`PlayArea.vue`、`BidPanel.vue`、`TableHud.vue`、`TurnTimer.vue`、`CardCounter.vue`、`Settlement.vue`、`PdkSettlement.vue`、`MahjongSettlement.vue`
- 牌桌：`components/table/ddz/DdzBoard.vue`、`components/table/pdk/PdkBoard.vue`、`components/table/mahjong/*.vue`（10 个）
- 资源与生成：`apps/client/src/static/ui/*`、`apps/client/src/pages/table/static/ui/*`、`apps/client/src/game/ui-icons.json`、`apps/client/src/game/ui-icons.ts`、`scripts/gen-ui-art.mjs`、`scripts/gen-ui-icons.mjs`（可新增 `scripts/gen-ui-mascot.mjs`）、`scripts/verify-asset-paths.mjs`、`apps/client/src/static/ASSETS.md`
- 测试：`apps/client/test/` 下 UI 相关测试（`ui-tokens`、`ui-art`、`ui-icons`、`asset-budget`、`art-slots`、`animations`、`backdrop`、`login-*`、`lobby-*`、`game-*`、`table-*`、`seat-layout`、`player-chip`、`settlement-*`、`mahjong-*`、`history-*`、`wallet-*` 等，按片更新/新增）
- 文档：本 spec、`docs/superpowers/plans/2026-12-25-weile-style-full-ui-rework.md`（待写）、`ASSETS.md`、`docs/superpowers/plans/deviation-ledger.md`

## 11. 留给实现计划的事项

- 每片的具体任务拆解、TDD 用例清单、精确代码/样式步骤、回归命令。
- 新素材的具体绘制参数与文件清单（在 S1 内落地并目视走查迭代）。
- `MahjongSettlement` `--redgold` 类名保留还是改名（倾向保留类名作锚点、仅换令牌值，计划中定）。
- 是否需要清理旧深蓝/旧红金令牌（倾向在 S8 收口时确认零引用后清理或标注遗留）。
- C1/C2 检查点是否推到测试服用真机走查（按用户需要）。

## 12. 审查记录

> 待补：设计对抗审查（独立 reviewer）与 builder check 结论。
