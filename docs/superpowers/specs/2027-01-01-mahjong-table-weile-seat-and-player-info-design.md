# 麻将牌桌微乐风座位卡 + 玩家信息卡 + 麻将战绩统计接口 设计 spec

> 日期：2027-01-01
> 状态：设计已对抗审查并按用户裁决定稿（D11 = 全量对局 + 净胜；D8 = 不显示玩家 ID）
> 适用分支：`dev`
> 适用范围：**仅麻将牌桌**（四川麻将 `MahjongBoard`，含 2/4 人、全部麻将变体）；斗地主 / 跑得快不做
> 参考：微乐麻将牌桌实机截图（用户提供，2027-01-01）。截图要点：方形圆角头像 + 下方金色金币数；牌桌上不显示昵称；缺门单字色块（万红 / 条绿 / 筒蓝）与橙色「庄」骑头像角；桌面有木框桌沿 + 金内线；手牌大且贴底。
> 关联文档：`docs/dev-process.md`、`docs/superpowers/specs/2026-12-25-weile-style-full-ui-rework-design.md`（其 **§7.3 不可变契约** 中冻结的麻将 v21 几何与 z-index 由本片经用户 U1 裁决覆盖，见 D15）、`apps/client/src/static/ASSETS.md`、`docs/client-protocol.md`

## 1. 背景与问题

用户反馈（2027-01-01）：

1. 牌桌「感觉上小」；不要求真 3D，像微乐 / 欢乐麻将那样即可。
2. 微乐 / 欢乐牌桌上玩家和对手只显示**头像 + 金币**，本项目要参考。
3. 点击玩家头像弹出**玩家信息卡**；允许新增协议拉取额外信息。
4. 信息卡内容与牌桌头像小卡的展示形式参考微乐麻将。
5. 一期**只做麻将**。

现状（勘察结论，2027-01-01）：

- **座位牌**：`MahjongSeatChip.vue` 是 116×48 横条（`seatPlateW/H`），显示 30px 圆角头像 + 昵称（15px）+ 分数（12px，实为钱包余额 `balances[seat]`），牌桌上常驻昵称。四家（最多 3 家对手 + 自己）各一块；「缺 / 状态 / 庄 / 托」四槽浮标（`cornerBadges`）骑在横条上下沿，文字为「缺万」「胡×2」等。
- **布局**：`mahjong-layout-v21.ts` 纯函数 + `--mj-u` / `--mj-hs` 缩放，1334×750 设计基准，设计画布上限 1800×1100；`mahjong-layout-v21.test.ts` 逐值锚定座位牌 / 角标 / 牌河 / 手牌等几何。当前座位牌：top (1206,84) / left (12,290) / right (1206,290) / self (12,556)，手牌高 108（≈14.4% 设计屏高），牌河单张 37.168×56。事件浮标（callouts）位置由座位牌 rect 公式派生（left 的上方、top/right 的下方）。
- **桌面**：`.mj__felt` 是铺满全屏的径向渐变毡面 + inset 12px 金线，没有桌沿 / 桌面边界，看起来更像背景而非「一张桌子」。
- **数据**：`room.join` ack / `room.state_update` 的 `players[]` 下发 `{ id, seat, nickname?, avatar?, balance?, cardCount? }`；store 消费了昵称 / 头像 / 余额，**没有消费 `id`**（`applyRoomState` 直接丢弃）。`id` 经 `toOutboundPlayerId` 脱敏：真人是真实 userId（`randomUUID()`，36 字符小写 + `-`），机器人现网是其名册出站 id（displayId，形如 `p_<8位hex>`；旧 `bot-` 前缀走防御性掩码成 `seat-N`）（协议红线：出站绝不含 `isRobot`；§9.8 不可区分性）。
- **战绩数据**：`user-service` 的 `game_record_players_mahjong` 有 `user_id`（机器人 NULL）、`is_robot`、`won`（本局胡过）、`score_change`、`fan`（最后一条胡的番）、`hu_history`（血流多次胡的全部记录，JSON）与索引 `idx_mahjong_user_ended (user_id, ended_at)`。玩家面的查询只有 `GET /api/records/mine`（只本人）；管理面有 `GET /api/admin/players/:userId/games` 与风控统计。仓库已有「胜」的既有口径：`score_change > 0 AND NOT JSON_CONTAINS(r.burn, JSON_OBJECT('seat', p.seat))`（净胜、花猪座不计胜；风控 / 管理面另加 `mode IN ('random','gold')` 与「整局无机器人」过滤）。**`won` 自 T21 起语义是「胡过」，不能直接当胜率分子**。
- **客户端 HTTP**：`apps/client/src/net/rest.ts` 的 `authedGet<T>(path)`（默认验签、10004 轮换重放一次）是既有只读 GET 的统一收口（`/wallet/balance`、`/records/mine` 同族）。`http.ts` 的 H5 分支是裸 `fetch`，**无超时**。
- **store 生命周期**：方法名是 `reset()`（`apps/client/src/stores/game.ts:1500`）；`applyRoomState` 没有 roomCode，且每次 `room.state_update` 都会调；仓库有 `walletSummarySeq` 自增作废旧会话响应的先例。

## 2. 用户裁决（2027-01-01）

| # | 裁决 | 出处 |
|---|---|---|
| U1 | 方向参考微乐 / 欢乐麻将牌桌；**不做真 3D**（WebGL / three.js / 透视倾斜）；授权按本 spec 调整麻将 v21 几何（覆盖 2026-12-25 spec §7.3 的冻结） | 「不一定要 3D」「参考下微乐麻将和欢乐麻将的牌桌吧」 |
| U2 | 允许为玩家信息卡**新增协议 / 服务端接口**拉取额外信息 | 「如果需要，可以新增协议来拉取额外信息」 |
| U3 | 一期**只做麻将**；斗地主 / 跑得快不做 | 「只做麻将」 |

## 3. 范围

### 3.1 做

1. 麻将座位小卡改版：**方形圆角头像 + 下方金币条**，牌桌常驻信息不再显示昵称与分数行（参考微乐截图 2）。
2. 四槽角标改单字色块并贴头像角：缺门 万 / 条 / 筒（红 / 绿 / 蓝）、庄（橙）、托、状态（胡 / 胡×N / 听 / 已报听）。
3. 麻将布局 v21 修订：座位小卡缩窄并增高、保留现有四边相对位置；**放大手牌**（108 → 120，牌河尺寸不变）；桌面加**木框桌沿 + 金内线 + 投影**（桌面成为视觉主体）。
4. 点击座位头像（含自己）弹出**玩家信息卡**：头像、昵称、金币、座位关系、本局状态、麻将战绩（对局数 / 胜率 / 最高番）。
5. store 消费名册 `id`（`seatIds`）；新增麻将战绩只读接口：网关 `GET /api/players/:userId/mahjong-stats` → user-service 聚合查询。
6. 相关测试、源码闸与文档（`docs/client-protocol.md`）同步更新。

### 3.2 不做

- 斗地主 / 跑得快牌桌（座位仍走 `Seat.vue`，不动）。
- 真 3D / WebGL / three.js / CSS 透视倾斜；新素材（不新增图片 / 音频，素材预算不变）。
- 昵称常驻牌桌；牌桌头像点击以外的社交功能（加好友、举报、表情、语音）。
- 段位 / 等级体系；机器人标识（协议红线：出站无 `isRobot`）。
- 中央 Hub / 操作按钮改版（微乐的东南西北方位盘、大号圆钮——本次不动，后续另立）；**不缩 Hub（保持 160）**，**不改牌河网格形态（顶 10×2、侧 4×5）**。
- 修改牌局规则、`game.*` 消息、记录写入侧、DB schema（无迁移）。

## 4. 决策表

| # | 决策 | 结论 | 理由 / 边界 |
|---|---|---|---|
| D1 | 座位小卡形状与内容 | **方形圆角头像 64×64 + 下方金币条 64×26**（深色半透明底、金色数字、CSS 金币圆点，不新增素材）；牌桌不显示昵称与分数行。无余额（免费场 / 好友房，`balance === null`）时不渲染金币条 | 参考微乐截图 2（方形圆角，非圆形）；金币余额是本项目牌桌已有的真值（`balances[seat]`，金币场才有） |
| D2 | 金币数字格式 | 座位卡用**紧凑格式**：`< 10000` 千分位原样；`1万 ≤ a < 100万` 用「万」两位小数（四舍五入）；`100万 ≤ a < 1亿` 用「万」**取整**（不保留小数，如 1,234,567 → `123万`，避免 5 位以上数字溢出 64 宽金币条）；`≥ 1亿` 用「亿」两位小数；**进位规则**：取整/四舍五入后达到 10000万 时进位为 `1.00亿`（如 99,999,999 → `1.00亿`、99,995,000 → `1.00亿`）。金币条数字 13 设计像素粗体、圆点 11 设计像素、内边距 3，总宽 ≤ 58 < 64。信息卡显示完整千分位原值；负号占位，`-0` 规整为 `0` | 64 宽放不下 7 位完整数字；微乐也是「8.39万」；「999.99万」宽度也会溢出故 ≥100万 取整。纯展示函数（`src/game/amount-format.ts`，带边界单测），不改数据本身 |
| D3 | 座位卡可点击 | 座位小卡根节点变为可点击控件（`<view role="button" tabindex="0">`，`aria-label` 含昵称 / 金币 / 状态；H5 键盘 Enter/Space 可触发）；保留 `.mj-chip` 与 Board 侧 `.mj__plate` / `data-plate` 锚点，不改成 `<button>` 宿主（避免 uni 按钮默认样式）。**修饰符 `.stop` 只能留在 chip 根的原生 `@click.stop="emit('click')"` 上；Board 对组件的监听必须是无修饰符的 `@click="onSeatInfo(p.seat)"`**（Vue 3 组件事件上 `@click.stop` 会生成 `$event.stopPropagation()`，而 emit 事件无 `$event` ⇒ 运行时报 TypeError） | 玩家信息卡入口；无障碍保留昵称；Vue 3.5 编译行为（计划审查 H3） |
| D4 | 角标样式 | 单字色块**落在头像盒（64×64）四角内**（压头像边角，不压金币条）：缺 = `万/筒/条`（`lackKind` 决定色；`MAHJONG_SUIT_NAMES = ['万','筒','条']`、`SUIT_KINDS = ['wan','tong','tiao']`，勿写反），庄、托、状态（文本沿用 `胡` / `胡×N` / `听` / `已报听`）。尺寸：缺 / 庄 / 托 **22×22**；状态 **42×22**（字 12px；容「胡×12」「已报听」，「已报听」3 字 36px ≤ 内宽 38px；与左上/左下 22 宽角标互不重叠：status 左缘 = 头像盒左 + 22）。位置（均落在头像盒内，不越过 64×64）：lack 右上 `(plate.left + 64 − 22, plate.top)`、status 右下 `(plate.left + 64 − 42, plate.top + 64 − 22)`、dealer 左上 `(plate.left, plate.top)`、trustee 左下 `(plate.left, plate.top + 64 − 22)`。**颜色用 `$ftl-gf-*` 色系令牌 + 对比度 ≥ 4.5 的前景**（缺万 = vermilion 底 + ivory 字；缺条 = jade 底 + ivory 字；缺筒 = azure-deep 底 + ivory 字；庄 = gold 底 + ink-on-gold 字；托 = azure-deep 底 + ivory 字；状态胡 = gold 底 + ink-on-gold 字；状态听 = jade 底 + ivory 字），新配对写入 `mahjong-skin.test.ts` 从 `uni.scss` 读真值核对。**旧 `$ftl-color-mj-suit-*` / `mj-badge-*` / `mj-ting*` 令牌保留不删**（skin 测试仍断言其定义，只是牌桌角标改用 gf 色块）。**`lackChar`（单字，给牌桌）与 `lackText`（「缺X」，给信息卡 / aria）并存** | 参考微乐；现有花色色 vs 字色对比度不足 4.5，必须换色块底。角标落在头像内 → 不覆盖金币条（A3），也不触发 self 牌与上浮手牌检查；42 宽使 status 与左列角标（22 宽）无重叠 |
| D5 | 布局几何 | `mahjong-layout-v21.ts` **文件内修订**（不新建 v22）：座位盒 64×90（头像 64 + 金币条 26）；**保留现有四边相对位置**：top 右上（`topPlateTop=84`）、left / right 在 `sidePlateTop=330`（290 → 330，见理由）纵向 + `dy`、self 左下（手牌上方）；`sideBackGap` 调为 100（= 116−64+48）使左右牌背 / 副露 / 事件浮标的**横坐标与现状逐值一致**；事件浮标公式不变（随座位牌 rect 派生）。**放大目标（计划阶段几何复核后的可行值）**：`handH` 108 → **120**（+11.1%）；**牌河尺寸不变**（`riverW 37.168 / riverH 56`）；`sideBackTop` 128 → **120**（侧副露底让出上浮手牌安全带）；`hubCy` 基准 353 → **340**（垂直预算，`topRiverTop = hubCy − 223 = 117`、`ownRiverTop = hubCy + 109 = 449`）。**不改牌河网格形态（顶 10×2、侧 4×5）与 Hub 160、不改 `promptH 122`**；最终数值钉死在布局测试里。不变量必须覆盖**真实 hud**（`mahjongHudScale(layoutMetrics(W,H).scale)`，含 844×390 的 hud≈1.4、1280×720 的 ≈1.042）与既有 `HUD_VIEWPORTS` 矩阵 + 2 人场，全绿 | 「牌桌显大」的主要来源是手牌放大 + 座位精简 + 桌沿。垂直预算推导（1334×750，hud=1）：`hubCy ≥ topBacksBottom(116) + 29 + 80 + topRiverH` 且 `hubCy ≤ bandTop − 4 − 109 − topRiverH`，`bandTop = 688 − handH` ⇒ `4·riverH + handH ≤ 346`、`riverW ≤ (2·riverH − 19)/2.5`（由 prompt 顶 vs 侧河底 ≥4 推出，`riverH=56` 时 `riverW ≤ 37.2`）。故手牌最多 122（取 120 留余量），牌河不可放大（审查 A1 的延伸复核，见 §10）。`sidePlateTop` 必须 290 → 330：`calloutTop.bottom = 184 + 102·hud`，`rightPlate.top = sidePlateTop + dy`，hud=1.4、dy≈0 时要求 `sidePlateTop ≥ 326.8`；330 在全部 HUD 视口有 ≥3.2px 余量且不引入新碰撞（计划审查 B1）。座位缩窄**不会**让出两侧空间（`sideBackLeft = outer + seatW + sideBackGap`），故保留侧列横坐标，避免连环碰撞（A4） |
| D6 | 桌面外观 | `.mj__felt` 仍在页面内铺满，以 **inset 12 设计像素木框桌沿贴屏幕外缘**（内容 `outer=12` 落在木框内缘）、保留金内线（`.mj__felt-line` inset 12）+ 桌面内阴影；纯 CSS / 现有 `$ftl-color-mj-felt-*` + 新增 `$ftl-color-mj-wood` / `$ftl-color-mj-wood-deep`（在 `uni.scss` 定义，取 `$ftl-gf-wood*` 同系色值）；不新增素材，不做透视 | 参考微乐木框桌沿；纯装饰层 `pointer-events: none` + `aria-hidden="true"`；内容不被框挤压（框占 0..12 屏边带，内容自 12 起） |
| D7 | 信息卡触发 / 关闭 / 层级 | 点座位卡打开；**透明遮罩 `inset:0` 覆盖全屏并拦截牌桌点击**（点遮罩任意处关闭；卡内关闭按钮）；**打开期间牌桌不可操作、回合计时不暂停**（不是「不阻挡牌局」）。`settlementRevealed` 变真时用 watcher **同步关闭**卡片，且揭示后不可新开。z-index：遮罩 13、信息卡 14（高于 Board 本地规则弹层 `.mj__rules-mask` z 10、`table__scrim` z 1、`MahjongSettlement` z 2；低于 NoticeStack 15、`GameRuleDialog` z 16、ConnectionOverlay 20）。卡打开时关闭本地规则弹层（互斥），无 JS 定时器 | 既有层叠合同修正（审查 A7/A8）；遮罩吃掉点击是模态浮卡的正常语义，避免开着卡误操作 |
| D8 | 信息卡内容（**用户 2027-01-01 裁决：不显示玩家 ID**） | ① 大头像（64×64 方形圆角）+ 昵称（**自家取 `seatNames[me]`，不取 `nameOf(me)` 的「我」**）；② 金币行（`balance !== null` 才显示，完整千分位）；③ 座位关系（我 / 上家 / 对家 / 下家 / 对手）；④ 本局状态标签（庄 / 缺X / 托管中 / 胡 / 胡×N / 听 / 已报听 / 已出局——**自家状态从 `huInfos`/`lastHuFor`/`declaredTing`/`trustees`/`isOut` 直接派生**，不复用只对手裁剪过的 `badgesBySeat.statusText`）；⑤ 战绩三格：对局数、胜率、最高番。**不显示玩家 ID 行（真人也不显示）** | 用户裁决。本项目没有 ID 搜索 / 加好友场景，展示 ID 无收益；而「只给真人显示 ID」会让机器人肉眼可辨，触碰 §9.8 不可区分性红线（审查 A5）。机器人名册出站 id 现网形如 `p_<8位hex>`（旧 `bot-` 前缀走防御性掩码 `seat-N`），两者都过同一路径正则且查无 `user_id` 行 ⇒ 返回 `{0,0,null}`；所有座位统一按名册 `id` 拉统计，机器人与零局新玩家展示完全一致；仅旧服务端缺 `id` 时显示「—」 |
| D9 | 名册 `id` 透传 | store 新增 `seatIds: Record<number, string>`：`applyRoomState` 按本次名册**权威重建**（`id` 为非空字符串才写，像 `seatAvatars`）；**清理点只在 `reset()`**（不在 `applyRoomState` 清缓存）；getter `seatId(seat)`；`table.vue` 计算 `seatIds` 只传给 `MahjongBoard` | 名册载荷已有 `id`；不动协议消息（审查 A9 / C2） |
| D10 | 统计接口形态 | 新增 **HTTP 只读接口** `GET /api/players/:userId/mahjong-stats`：api-gateway 默认验签（不进公开白名单）→ 校验 `userId` 为安全路径段 `^[A-Za-z0-9_-]{1,64}$`（机器人名册出站 id 现网形如 `p_<8位hex>`；旧 `bot-` 前缀走防御性掩码 `seat-N`，两者都过同一正则且查无 `user_id` 行 ⇒ 返回 `{0,0,null}`，不特判）→ `encodeURIComponent` 后转发 user-service；user-service 要求 `X-User-Id` 头存在（未登录 401，与 `records/mine` 同码）。响应信封 `{ code, data: { games, wins, maxFan } }`，`maxFan: number \| null`；**数值一律 `Number()` 归一**（mysql2 的 COUNT/SUM 可能回字符串）。DB 异常按 `toHttpException` 既有映射（400/10001），不改成 5xx。只返回聚合计数，不含任何原始行 / 昵称 / 对手信息；更新 `records.service.ts` 头注为「行数据只本人，聚合统计可查他人」 | 与 `records/mine` 同族（只读 GET → `authedGet`）；不新增 socket 消息类型，避免动 `CLIENT_MESSAGE_TYPES` / 校验器 / 版本契约（审查 A13/A19/C12） |
| D11 | 统计口径（**用户 2027-01-01 裁决：全量对局 + 净胜**） | `games` = `game_record_players_mahjong` 中 `user_id = ?` 的全部局数（所有模式 / 变体 / 2·4 人，含练习场 / 好友房 / 含机器人局，与玩家历史战绩一致）；`wins` = 其中**净胜**局数（`score_change > 0 AND NOT JSON_CONTAINS(r.burn, JSON_OBJECT('seat', p.seat))`，沿用仓库「胜」定义，**不套**风控 / 管理面的 `mode IN ('random','gold')` 与「整局无机器人」过滤）；胜率 = `wins / games`，UI 标签「胜率」。<br>已否决：A 风控同口径（排除含机器人局 / 练习 / 好友房，新号可能 0 局）；C 胡牌率（`won=1`，需改文案「胡牌率」）。<br>`maxFan` = 该玩家全部麻将记录中胡牌番数最大值（`hu_history[].fan` 与旧列 `fan` 取最大；**应用层解析 JSON**，不用 `JSON_TABLE`），全空 ⇒ `null`。无记录 ⇒ `{0, 0, null}`；机器人 `user_id` 为 NULL 且其名册出站 id（现网 `p_<8位hex>`；旧 `bot-` 前缀掩码 `seat-N`）查无记录 ⇒ `{0, 0, null}`。跨变体番数尺度不同（xzdd 封顶 6 番、ermj 可到 88 等），仍如实显示「最高番」 | 用户裁决；净胜是仓库既有「胜」定义（审查 A2）。复用 `idx_mahjong_user_ended`，**无 DB 迁移**（A13/A14） |
| D12 | 客户端取数归属与生命周期 | Board 保持哑组件（只收 props / 只 emit）：新增 props `seatIds`、`seatStats`，emit `seat-info(seat)`。`table.vue` 收到 `seat-info` 调 store action `fetchPlayerStats(seat)`；store 按 `id` 缓存 `{ status: 'loading' \| 'ok' \| 'error', games, wins, maxFan }`；**在途序号**（仿 `walletSummarySeq`）：每次请求 / `reset()` 自增，过期响应丢弃；`reset()` 清空 `playerStats` 与 `seatIds`；**状态非 `ok` 时（含 `loading`）再次打开卡片会重发**（新序号替换在途请求，不会永久卡「…」，无需定时器） | 不破坏 Board 边界约定（注明：仓库仅有 DdzBoard 的源码闸，MahjongBoard 无该闸，本片继续按约定执行）；审查 A9/A10 |
| D13 | 状态与失败降级 | `seatStats` 未定义且无 `id` ⇒ 战绩区「—」无重试；有 `id` 但未请求 / `loading` ⇒「…」；`ok` ⇒ 数值（`games === 0` 时胜率「—」、`maxFan === null` 时最高番「—」，不出现 `NaN%`）；`error` ⇒「—」+「重试」按钮（emit `retry` → store 重发）。任何失败静默，不弹全局错误、不影响牌局 | 只读增强信息，失败不能影响对局；重试仅在有 `id` 时出现，无死按钮（A17/A18） |
| D14 | 测试与源码闸 | 布局测试除 `l.checks === []` 外，**由测试侧用返回的 rects 独立重算两两重叠与边界**（不单信实现自产 `checks`）；扩展裸 hex / 1px 扫描到 `MahjongBoard.vue` 与新增 `MahjongSeatInfoCard.vue`；`mahjong-skin.test.ts` 新增配对从 `uni.scss` 读真值（现座位四色对硬编码 `#1c0808` 的部分不改语义、新增检查走真值）；沿用牌桌区零 `setTimeout/setInterval`、`animations.scss` 纪律（本片默认不加动画）、素材预算不变；更新 `mahjong-board.test.ts` 的 `.mj__felt` inset / z-index / `.mj__plate` 计数等旧锚点 | 审查 A11/A12/C8/A20；`docs/dev-process.md` §6 为 TDD 流程，具体纪律出处为各源码闸测试 |
| D15 | 覆盖旧契约 | 2026-12-25 spec **§7.3**「牌桌不可变契约」中冻结的麻将 v21 rects / cols / rows 与 z-index 契约，经用户 U1 授权由本片修改并**成对更新测试**；保留 `--mj-u` / `--mj-hs` 缩放模型、牌面素材、类名锚点（`.mj-chip` / `.mj__plate` / `data-plate` / `data-badge`）、`docs/games/*` 规则不变 | 旧契约明文要求「如需改动须先经用户新裁决并成对更新测试」 |

## 5. 实现设计

### 5.1 座位小卡（`MahjongSeatChip.vue`）

- 模板结构（保留 `.mj-chip` 根与既有 `activeLevel` / `winner` / `isOut` / `isMe` / `side` 类语义）：

```
.mj-chip (role=button, tabindex=0, aria-label)
├─ .mj-chip__avatar-box (64×64 方形圆角, 主题色细边; active 光晕 / winner 金边)
│  └─ .mj-chip__avatar (预设头像 <image>，@error 回落首字 + tone)
└─ .mj-chip__coin (仅 balance !== null 渲染; 深色半透明条, CSS 金币圆点 + 紧凑金额)
```

- 删除 `.mj-chip__info`（昵称行 / 分数行）及其样式；`props.name` 仅用于 `aria-label`（以及外部信息卡），不再渲染到牌桌。
- 尺寸一律 `calc(<n>px * var(--mj-u, 1) * var(--mj-hs, 1))`；头像 64、圆角 8、金币条高 26、金币数字 13 粗体金色（`$ftl-color-mj-gold-light` 或核对过的 ≥4.5 金色）、圆点 11（CSS 圆 + inset 高光）。
- 状态类样式从「信息区」移到「头像框 / 头像外环」：`active-strong` 外发光、`active-line` 金边、`winner` 金边、`out` 整体 0.6 透明、`me` 主题底色。
- 点击由 Board 模板在 `<MahjongSeatChip>` 上 `@click="onSeatInfo(p.seat)"` 监听（**无 `.stop` 修饰符**；`.stop` 只在 chip 根的原生监听上）；chip 根节点设 `role="button"`、`tabindex="0"`、`aria-label`（昵称 + 金币 + 当前状态摘要）。

### 5.2 角标（`MahjongBoard.vue` 模板 + 样式）

- `badgesBySeat` 保留 `lackText`（「缺万」等，给信息卡 / aria），**新增 `lackChar`**（`MAHJONG_SUIT_NAMES[lackSuit]` 单字，给牌桌角标）。
- 牌桌角标模板改为渲染 `lackChar`；样式按 `lackKind` 用色块（`$ftl-gf-vermilion` / `$ftl-gf-jade` / `$ftl-gf-azure-deep` 底 + `$ftl-gf-ivory` 字；庄用 `$ftl-gf-gold` 底 + `$ftl-gf-ink-on-gold` 字；托 / 状态同表核对并登记到 `mahjong-skin.test.ts`）。
- 尺寸 / 位置由 `cornerBadges` 新 rect 驱动（以头像盒为基准：lack 右上、status 右下、dealer 左上、trustee 左下；**status 宽 42** 容纳「胡×12」「已报听」，溢出省略；与左列 22 宽角标不重叠）。角标压在头像之上（z 高于头像），不进入金币条区域。
- `data-badge` 锚点（`${side}-lack` 等）保持不变。

### 5.3 布局（`mahjong-layout-v21.ts`）

- Token 初值（计划阶段已按垂直预算 + hud 矩阵复核，最终数值钉死在测试）：
  - `seatPlateW: 64`、`seatAvatarH: 64`、`seatCoinH: 26`、`seatPlateH: 90`；`sideBackGap: 100`（保持侧列 x 不变）；`sidePlateTop: 330`（原 290，保证 hud 1.4 时 `calloutTop` 不压 `rightPlate`）；`badgeW: 22`、`badgeH: 22`、`statusBadgeW: 42`、`sideBadgeW: 22`。
  - `handH: 120`（手牌宽按 `handRatio = 75/113` 联动）；`riverW: 37.168`、`riverH: 56` **不变**；`sideBackTop: 120`。
  - `layoutFrame`：`hubCy = 340 + dy`（原 353）；`topRiverTop = hubCy − 223`、`ownRiverTop = hubCy + 109` 偏移公式不变（上下河间距 332 不变）；对应 checks 的 `near(hubCy, 340 + dy)` 同步更新。
- 座位牌位置（1334×750 base，u=1、hud=1）：top `(1258, 84, 64, 90)`；left `(12, 330, 64, 90)`；right `(1258, 330, 64, 90)`；self `(12, 502, 64, 90)`（`handTop = 618`，self 顶 = `handTop − 10 − 4 − 12 − 90`）。事件浮标派生值：top `(1162,190,152,96)`、left `(16,218,152,96)`、right `(1162,436,152,96)`、self `(427,568,480,44)`；bannerAnchors：top `(1238,238)`、left `(92,266)`、right `(1238,484)`、self `(667,590)`；hub `(587,260,160,160)`、topRiver `(472.16,117,389.68,114)`、ownRiver.top 449、prompt `(387,441,560,122)`、ting bandTop 568、hand.top 618/h 120。
- 角标 rect 全部落在头像盒（座位盒顶部 64×64）内（不越过 64×64、不压金币条）：
  - `lack`：`(plate.left + plate.width − 22, plate.top)`（右上）；
  - `status`：`(plate.left + plate.width − 42, plate.top + 64 − 22)`（右下）；
  - `dealer`：`(plate.left, plate.top)`（左上）；
  - `trustee`：`(plate.left, plate.top + 64 − 22)`（左下）。
  - 以上按 `hudScale` 等比缩放（`badgeW = 22 * hud` 等，头像盒高 64*hud）。角标与所属座位盒的重叠是刻意设计，不计入重叠不变量；与其它元素（牌河 / 牌背 / 副露 / 手牌 / 浮标等）不得重叠。
- 画布上限（1800×1100）与居中逻辑不变；`--mj-u` / `--mj-hs` 模型不变；`checks` 保留但不得为通过而放宽（测试侧独立重算）。

### 5.4 桌面外观（`MahjongBoard.vue` 样式 + `uni.scss`）

- `.mj__felt`：保持铺满；用 inset `box-shadow`（或等效纯 CSS 层）画 12 设计像素木框桌沿贴屏幕外缘（`$ftl-color-mj-wood` → `$ftl-color-mj-wood-deep` 渐变感），内侧保留 `.mj__felt-line` 金线（inset 12）与桌面内阴影；桌面渐变沿用 `$ftl-color-mj-felt-*`。
- `uni.scss` 新增 `$ftl-color-mj-wood: #5a3d29`、`$ftl-color-mj-wood-deep: #3e2a1c`（与 `$ftl-gf-wood*` 同值）；`mahjong-skin.test.ts` 登记。
- 不引入图片；不新增根级容器（保持 `.mj` 单根）。

### 5.5 玩家信息卡

- 新组件 `MahjongSeatInfoCard.vue`（哑组件）：
  - props：`name`、`avatar`、`balance`（`number | null`）、`relationLabel`、`statusTags: string[]`（庄 / 缺X / 托管中 / 胡 / 胡×N / 听 / 已报听 / 已出局…）、`stats: SeatStatsState | undefined`、`hasPlayerId: boolean`（决定「…」与重试按钮；不传 `side` / `canRetry`）。
  - emits：`close`、`retry`。
  - 布局参考微乐资料卡：顶部大头像（64）+ 昵称；其下金币行（有余额才显示）；再下关系 + 本局状态标签；底部一行三格「对局数 / 胜率 / 最高番」；右上角关闭按钮。
- 锚点：纯函数 `mahjongSeatInfoAnchor(plate: Rect, side, cardW, cardH, canvasW, canvasH): Rect`（新文件 `src/game/mahjong-info-anchor.ts`，带单测）：优先贴头像卡外侧（left → 右侧展开；right → 左侧展开；top → 下方；self → 上方），越界夹到画布内（留 8 设计像素边距）。
- 打开状态 `infoSeat: number | null` 在 Board 本地；遮罩 `inset:0` z 13，卡片 z 14；关闭条件：点遮罩、关闭按钮、`settlementRevealed` 变真（watcher 同步关闭）。打开时 emit `seat-info(seat)`；打开同时关本地规则弹层。
- 自家座位（self）同样可点；`relationLabel` = 「我」。

### 5.6 store（`apps/client/src/stores/game.ts`）

- state：
  - `seatIds: {} as Record<number, string>`：`applyRoomState` 以本次名册**重建**（非空字符串 `id` 才写）；`reset()` 清空。
  - `playerStats: {} as Record<string, SeatStatsState>`（key = 名册 `id`；`SeatStatsState = { status: 'loading' | 'ok' | 'error'; games?: number; wins?: number; maxFan?: number | null }`）。
  - `playerStatsSeq: 0`（在途序号，仿 `walletSummarySeq`）。
- getters：`seatId: (s) => (seat) => s.seatIds[seat] ?? null`。
- action `fetchPlayerStats(seat)`：
  - `id = seatIds[seat]`；无 `id` ⇒ 不请求（Board 显示「—」无重试）；`status === 'ok'` ⇒ 直接用缓存。
  - 否则（`undefined` / `loading` / `error`）自增 seq、写 `loading`、调 `fetchPlayerMahjongStats(id)`；响应回来若 seq 已变（`reset()` 或新请求）则丢弃；成功写 `{ status: 'ok', games, wins, maxFan }`（字段做数字校验），异常写 `{ status: 'error' }`。
  - 不对机器人 id 特判（现网形如 `p_<8位hex>`，旧 `bot-` 前缀掩码 `seat-N`；统一请求，服务端查无 `user_id` 行返回 0 局）；`reset()` 清空 `playerStats` / `seatIds` 并自增 seq。
- `rest.ts` 新增 `fetchPlayerMahjongStats(userId: string)`：`authedGet<{ games: number; wins: number; maxFan: number | null }>('/players/' + encodeURIComponent(userId) + '/mahjong-stats')`。
- `table.vue`：计算 `seatIds`、`seatStatsBySeat`（seat → cache[seatIds[seat]]）传入 `MahjongBoard`；`@seat-info="store.fetchPlayerStats"`。

### 5.7 统计接口（api-gateway + user-service）

- **api-gateway**（`packages/api-gateway/src/gateway/gateway.controller.ts`）：
  - 新路由 `@Get('players/:userId/mahjong-stats')`（默认验签，不进公开白名单）。
  - 校验 `userId`：`^[A-Za-z0-9_-]{1,64}$`（空 / 超长 / 含 `/`、`%`、`.` 等 ⇒ `400 / 10001`，不转发）。
  - 转发 `GET /api/players/${encodeURIComponent(userId)}/mahjong-stats` 到 user-service，`headersOf(req)` 注入内部 token / `X-User-Id`；下游状态原样透传（照 `forwardToUserSvc` 既有契约）。
- **user-service**（`packages/user-service/src/records/` 新增 `@Controller('players')` 或扩展现有 controller）：
  - 校验 `X-User-Id` 存在（未登录 ⇒ 401 / 与 `records/mine` 同码）；目标 `userId` 同上网关规则。
  - `RecordsService.getPlayerMahjongStats(userId)`：
    ```sql
    SELECT COUNT(*) AS games,
           COALESCE(SUM(CASE WHEN p.score_change > 0
                              AND NOT JSON_CONTAINS(r.burn, JSON_OBJECT('seat', p.seat))
                       THEN 1 ELSE 0 END), 0) AS wins,
           MAX(p.fan) AS maxFanCol
    FROM game_record_players_mahjong p
    JOIN game_records_mahjong r ON r.id = p.record_id
    WHERE p.user_id = ?
    ```
    （口径 = D11 用户裁决「全量对局 + 净胜」：不加 mode / 机器人过滤。）
    最高番：再查该玩家 `hu_history IS NOT NULL` 的 `hu_history`（或聚合时一并取出）在**应用层**解析每条 `{ fan }` 取最大，与 `maxFanCol` 取最大；全空 / 无记录 ⇒ `null`（应用层实现便于真测，不用 `JSON_TABLE`）。
  - 返回值全部 `Number()` / `null` 归一，确保 `wins ≤ games`。
  - 返回 `{ code: ErrCode.OK, data: { games, wins, maxFan } }`；DB 异常经 `toHttpException` 映射（400/10001，既有口径）。
  - 不加缓存、不改写入侧、不加迁移；复用 `idx_mahjong_user_ended`。更新 `records.service.ts` 头注：「行数据只本人；聚合统计（无原始行）可查他人」。

## 6. 错误处理与边界

- 接口：非法 `userId` ⇒ 400/10001；未登录 ⇒ 401；下游不可用 ⇒ 网关既有映射；响应字段均为非负整数 / `null`，`wins ≤ games`；机器人与查无此人一律 `{0, 0, null}`。
- 客户端：任何接口失败只影响战绩三格（「—」+ 重试，仅当有 `id`）；昵称 / 金币 / 本局状态仍正常显示；`seatStats` 未定义且无 `id` ⇒「—」。
- 不可区分性：机器人（名册出站 id 现网形如 `p_<8位hex>`，旧 `bot-` 前缀走防御性掩码 `seat-N`；两者都过同一路径正则且查无 `user_id` 行 ⇒ `{0,0,null}`）与真人走同一展示路径（无 ID 行、统一请求统计、无数据时同为 0 局 / 「—」），UI 不出现「机器人」字样，也不出现只在机器人身上缺失的字段。
- 2 人麻将：仅 top（对手）与 self 两块座位卡；信息卡锚点与不变量同样覆盖。
- 结算态 / 等待发牌：`settlementRevealed` 变真时 watcher 关闭卡片且禁止新开；等待发牌时不渲染座位卡（现有行为）。
- 窗口改变 / 旋转：布局重算，卡片锚点随 layout computed 重算。
- 大昵称：卡片内单行省略（`text-overflow: ellipsis`），不撑破卡片；金币条紧凑格式；负数 / 0 余额正常显示（`-0` → `0`）。
- 战绩极值：`games === 0` 胜率「—」、最高番「—」；不出现 `NaN%`；`wins / games` 四舍五入整数百分比。
- 打开卡片期间牌桌点击被遮罩拦截（模态语义），回合计时继续走；关闭后恢复。
- 不新增 JS 定时器；卡片默认无动画；若加 CSS 动画须遵守 `animations.scss` 纪律（起始无 opacity:0、reduced-motion、`@import` 接线）。
- 文档：`docs/client-protocol.md`（牌桌回落「玩家N」等描述、新 HTTP 接口）与 `records.service.ts` 头注同步更新。

## 7. 测试判据

### 7.1 客户端

- `mahjong-layout-v21.test.ts`（更新 + 新增）：
  - 新 token：`seatPlateW=64`、`seatPlateH=90`、手牌高 / 牌河尺寸达到 D5 目标（精确值钉死，不低于下限）。
  - 四座座位牌 rect 与角标 rect 新期望值；角标以头像盒为基准；侧列 / 事件浮标位置符合公式。
  - **测试侧独立不变量**：用返回的 rects 自行 `hit()` 两两检查 + 画布边界（含 `prompt` 的关键不等式：`prompt.bottom ≤ bandTop − 4`、`prompt.top ≥ hub.bottom + 4`、不与左右河相交、`prompt.bottom === ownRiver.bottom`），覆盖 1334×750、1800×1100、844×390 与既有 `HUD_VIEWPORTS` 矩阵（**hudScale 必须取真实 `mahjongHudScale(layoutMetrics(W,H).scale)`**，844×390 为 1.4）与 2 人场（角标与其所属座位盒的重叠豁免，其余零重叠）；同时断言 `l.checks === []`（不得放宽 `checks` 实现换取绿灯）。`mahjong-layout-v21.test.ts` 里从 `MahjongSeatChip.vue` 源码推导角标安全边的旧 describe 删除，改为新几何不变量（四角标全落在 64h×64h 头像盒内）。
  - 既有用例（牌河 19+N、副露、亮牌网格、倾斜/缩放等）按新几何更新后全绿。
- `mahjong-seat-chip.test.ts`（重写期望）：
  - 只渲染头像 + 金币条（无昵称节点 / 无分数节点）；`balance === null` 不渲染金币条；紧凑格式边界（0 / 999 / 9999 / 10000 / 12345 / 99999999 → `1.00亿` / 123456789 / 负数 / `-0`）；头像 `<image>` + `@error` 回落；`aria-label` 含昵称、金币与状态；`role="button"` / `tabindex="0"`；设计尺寸走 `--mj-u` / `--mj-hs`；无动画 / 无定时器 / 无裸 hex / 无 1px。
- 新 `amount-format.test.ts`：紧凑格式与进位规则全边界。
- 新 `mahjong-info-anchor.test.ts`：四方向锚点 + 越界夹取。
- `mahjong-board.test.ts`：
  - 点座位卡（四家 + 自己）打开信息卡并 emit `seat-info` 一次；点遮罩 / 关闭按钮关闭；`settlementRevealed` 后卡片被关闭且不可新开；打开时规则弹层关闭。
  - 信息卡内容：昵称（自家为真实昵称不是「我」）、无 ID 行、金币（有余额才显示）、关系标签、本局状态标签（自家胡 / 听 / 托管 / 出局可见）、战绩三格在 未请求 / loading / ok / error / games=0 下的显示与重试按钮显示条件。
  - 角标单字文本（缺万 → 「万」）与色类；`.mj__felt` / z-index / `.mj__plate` 旧锚点更新。
- store 测试（`mahjong-store.test.ts` 或既有 store 测试）：
  - `seatIds`：`applyRoomState` 重建（换座 / 缺 id 不残留 / 无 id 清空）、`reset()` 清理。
  - `fetchPlayerStats`：成功缓存、再开不重发；`loading` 时再开重发并作废旧响应（seq）；失败可重试；无 id 不发请求；`reset()` 后旧响应丢弃；不对机器人 id（现网 `p_<8位hex>` / 旧掩码 `seat-N`）特判。
  - `rest.ts` `fetchPlayerMahjongStats`：走 `authedGet`、路径编码、返回结构校验。
- `mahjong-skin.test.ts`：新增配对（缺万 / 缺条 / 缺筒 / 庄 / 托 / 状态 / 木框）从 `uni.scss` 读真值核对对比度 ≥ 4.5；旧色值禁用扫描继续通过；裸 hex / 1px 扫描覆盖 `MahjongBoard.vue` 与 `MahjongSeatInfoCard.vue`。
- 源码闸：`animations.test.ts`、`source-boundary.test.ts`、牌桌区零定时器闸、素材预算闸保持全绿；Board 不引入 store / 网络调用（约定 + 可选新源码断言）。

### 7.2 协议 / 服务端

- api-gateway：新路由转发路径正确（含 `encodeURIComponent`）；非法 `userId` ⇒ 400 不转发；未带鉴权 ⇒ 401（按既有网关测试写法）；`p_<8位hex>` / `seat-N` 均可转发；下游状态透传。
- user-service：`getPlayerMahjongStats` 聚合正确（有记录 / 无记录 / 净胜计数与 burn 排除 / `hu_history` 多条胡取最高番 / 旧行 `hu_history` NULL 回落 `fan` / 机器人 `user_id` NULL 与 `seat-1` 查无记录 ⇒ `{0,0,null}` / COUNT/SUM 字符串归一）；缺 `X-User-Id` ⇒ 401；非法参数 ⇒ 400；DB 异常 ⇒ 400/10001（既有 `toHttpException` 口径）；响应仅含三字段、无原始行 / PII。
- 口径测试按用户裁决（D11：全量对局 + 净胜）钉死。

### 7.3 全量验证

- `pnpm -C apps/client test`、`pnpm -C apps/client run lint`（vue-tsc）
- `pnpm -C packages/user-service test`、`pnpm -C packages/api-gateway test`
- 真浏览器（`node scripts/browser-e2e.mjs` 或等价截图走查）：麻将桌 1334×750 / 844×390 截图确认座位卡、桌沿、放大效果、信息卡开合；测试服部署走查可选。

## 8. 风险

| 风险 | 影响 | 缓解 |
|---|---|---|
| 布局重排（手牌 120 / 座位 64×90 / hubCy 340）在 1334×750 与 4:3（设计画布受 1800×1100 上限）下碰撞 | 重叠 / 裁剪 | D5 的垂直预算已按 1334×750 复核（余量 1~2px）；三视口 + 2 人场不变量测试（测试侧独立重算）+ 真浏览器截图；不缩 Hub、不改牌河网格；若仍需回调，只能回调 handH（下限 116）并同步改测试 |
| 大量测试锚定旧座位牌结构 / 几何（`mahjong-board` / `seat-chip` / `layout-v21` / `skin` / 源码闸） | 红灯多 / 漏改 | 按任务同步更新期望；逐项核对是否只是锚点变化而非行为回归 |
| 去掉牌桌昵称后，好友房认人变难 | 体验争议 | 头像 + 信息卡（含昵称）+ aria-label；用户已确认参考微乐 |
| 统计查询在记录量大的账号上变慢 | 卡片加载慢 | 复用 `idx_mahjong_user_ended` 索引；`hu_history` 在应用层按命中行解析；本次不加缓存，若实测慢另立缓存片 |
| 统计口径与风控 / 管理面不一致造成同词两义 | 口径争议 | D11 已按用户裁决钉死「全量对局 + 净胜」，接口契约与测试按此编写；文档注明与风控口径（另加 mode / 机器人过滤）的差异 |
| 跨变体最高番尺度不同 | 数值观感 | 如实展示「最高番」，文档与 risk 表登记说明 |
| 遮罩挡住牌桌操作 | 误触 / 卡住 | 点遮罩任意处关闭、卡内关闭按钮；不暂停计时；层级低于 NoticeStack / 规则 / 连接遮罩；结算揭示同步关闭 |
| 木框桌沿与 `outer=12` 对齐 | 内容压框 | 框占 0..12 屏边带，内容自 12 起，金线在 12；截图走查确认 |

## 9. 涉及文件（预估）

- 客户端：
  - `apps/client/src/components/table/mahjong/MahjongSeatChip.vue`（重写）
  - `apps/client/src/components/table/mahjong/MahjongSeatInfoCard.vue`（新增）
  - `apps/client/src/components/table/mahjong/MahjongBoard.vue`（座位卡 / 角标 / 桌面 / 信息卡 / 新 props & emit）
  - `apps/client/src/game/mahjong-layout-v21.ts`（token / 座位 / 角标 / 重排）
  - `apps/client/src/game/mahjong-info-anchor.ts`（新增纯函数）
  - `apps/client/src/game/amount-format.ts`（新增紧凑金额纯函数）
  - `apps/client/src/stores/game.ts`（`seatIds` / `playerStats` / seq / `fetchPlayerStats` / `reset()` 清理）
  - `apps/client/src/net/rest.ts`（`fetchPlayerMahjongStats`）
  - `apps/client/src/pages/table/table.vue`（传 `seatIds` / `seatStats`、监听 `seat-info`）
  - `apps/client/src/uni.scss`（新增木框令牌）
  - 测试：`apps/client/test/mahjong-*.test.ts`、`apps/client/test/table-*.test.ts`、新增 `mahjong-info-anchor.test.ts` / `amount-format.test.ts` / `rest` 相关
- 服务端：
  - `packages/api-gateway/src/gateway/gateway.controller.ts`（新路由 + 测试）
  - `packages/user-service/src/records/records.service.ts`、`records.controller.ts` 或新 controller（+ 测试）
- 文档：本 spec、后续 plan、`docs/client-protocol.md`

## 10. 审查记录

**2027-01-01 设计对抗审查**（独立子代理，对照仓库代码逐条核对；分级 阻断 / 高 / 低）：

| 发现 | 级别 | 处置 |
|---|---|---|
| A1 手牌 128 / 牌河 42×63 在 1334×750 数学上装不下；下限回调不成立；侧副露与上浮手牌另差 9.14 | 阻断 | 已改 D5：目标收敛为 handH 128、riverW 40、riverH 54，允许调 `sideBackTop` / `topRiverTop` / 副露 token，不缩 Hub、不改牌河网格，下限 handH ≥124 等；最终数值由不变量测试钉死 |
| A2 `won=1` 当胜率分子与仓库既有「胜 = 净胜」口径冲突；mode / 机器人过滤口径不一致 | 阻断 | 已改 D11：三口径列出；**用户 2027-01-01 裁决「全量对局 + 净胜」**（否决风控同口径与胡牌率） |
| A3 64×90 座位卡四角标必然压金币条；self 外溢会撞上浮手牌检查 | 高 | 已改 D1/D4：角标落在头像盒四角内（不进入金币条） |
| A4 座位移到四角后事件浮标无位置；缩窄座位反而把侧列推向边缘 | 高 | 已改 D5：保留左右座位纵向位置与浮标派生公式；`sideBackGap` 调 100 保持侧列 / 浮标 x 与现状一致 |
| A5 只给真人显示 ID 会使机器人肉眼可辨，与 §9.8 不可区分性冲突 | 高 | 已改 D8：信息卡不显示 ID（真人也不显示）；**用户 2027-01-01 裁决确认不显示 ID**；所有座位统一请求统计，机器人与零局新玩家显示一致；D10 网关按同一正则放行 `p_<8位hex>` / `seat-N` 并返回零统计 |
| A6 64 宽金币条放不下 18px「8.39万」+ 圆点；进位边界未提 | 高 | 已改 D2：13px 数字 + 11px 圆点 + 进位规则（99999999 → 1.00亿）+ 单测 |
| A7 层级描述不符：信息卡高于结算遮罩 / Board 本地规则弹层；结算不会自动遮住卡片 | 高 | 已改 D7：记录真实 z 值（rules-mask 10、scrim 1、settlement 2、mask 13、card 14、NoticeStack 15、GameRuleDialog 16、ConnectionOverlay 20）；`settlementRevealed` watcher 同步关闭并测试 |
| A8 透明遮罩拦截点击与「不阻挡牌局」矛盾；真机「再点同卡」实为点遮罩 | 高 | 已改 D7：遮罩拦截牌桌点击（模态语义）、删除「不阻挡」措辞；测试点遮罩关闭 |
| A9 `resetRoomState` 不存在；applyRoomState 每次推送都会调用，不能作清理点；缺在途作废 | 高 | 已改 D9/D12：清理点 = `reset()`；加 `playerStatsSeq` 仿 `walletSummarySeq` |
| A10 loading 去重无逃生口，请求不 settle 时永久「…」 | 高 | 已改 D12：状态非 `ok` 时重开卡片即重发（新 seq 替换在途） |
| A11 布局测试只信实现自产 `checks`，可被放宽换绿灯 | 高 | 已改 D14：测试侧用返回 rects 独立重算重叠与边界 |
| A12 新角标色块现有花色 vs 字色对比度 <4.5；skin 测试座位四色对硬编码背景；裸色扫描不含 MahjongBoard | 高 | 已改 D4/D14：角标用 gf 色块底 + ≥4.5 前景并登记真值核对；扫描扩展到 MahjongBoard 与信息卡 |
| A13 COUNT/SUM 字符串归一；DB 异常映射 400/10001 而非 5xx；JSON_TABLE 无先例不可测 | 低/中 | 已并入 D10/D11/§5.7：`Number()` 归一、400 口径、应用层解析 `hu_history` |
| A14 最高番跨变体尺度不同 | 低/中 | 已在 D11/§8 说明；仍如实展示 |
| A15 自家状态不能复用 `badgesBySeat`（自家不显示胡）；缺 `lackChar`/`lackText` 并存 | 低 | 已并入 D4/D8：自家标签直接派生；两字段并存 |
| A16 自家昵称 `nameOf` 返回「我」 | 低 | 已并入 D8：自家取 `seatNames[me]` |
| A17 机器人 / 缺 id 座位显示「重试」成死按钮 | 低 | 已并入 D13：仅在有 `id` 且 `error` 时显示重试 |
| A18 `seatStats` undefined 态未定义 | 低 | 已并入 D13：有 id 未请求 →「…」；无 id →「—」 |
| A19 新接口首个「查他人」面，头注「只本人」需更正 | 低 | 已并入 D10/§5.7：仅聚合计数、更新头注、测试无 PII |
| A20 client-protocol 文档、`.mj__plate` 锚点、键盘激活、已报听宽度 | 低 | 已并入 D3/D4/D14/§6 |
| A21 旧 spec §7.3 冻结契约 | 低 | 已加 D15 显式覆盖说明 |
| A22 木框 12px 与 outer=12 / 金线 / `$ftl-color-mj-wood*` 不存在 | 低 | 已改 D6：框占 0..12 屏边带、内容自 12 起；新增 mj wood 令牌 |
| C 事实硬错（四名对手 / resetRoomState / Board 源码闸不存在 / mj wood 令牌 / D13→§7.3 / dev-process §6 / 缩窄让出空间 / skin 读真值 / 规则 z 16 / 卡片被遮挡 / 仅 records/mine / userId 形态） | — | 已逐条修正（见 §1、D6、D7、D9、D10、D12、D14、D15、§10） |

**2027-01-01 计划阶段几何复核**（写 plan 时对 v21 `layoutFrame`/checks 逐条代数复核）：审查修订稿 D5 的「riverW 40 / riverH 54 / handH 128」仍不可行 —— checks 的 `sideBackPitch=22`、`prompt` 顶与侧河底间距、`上/下河距中心盘 29`、`上河不压顶牌背`、`prompt 底 ≤ 听牌带上沿−4` 联立给出 `4·riverH + handH ≤ 346` 且 `riverW ≤ (2·riverH − 19)/2.5`（未改 Hub 160 / promptH 122 / 河网格形态时）。因此 D5 收敛为：**手牌 108 → 120；牌河尺寸不变；`sideBackTop` 128 → 120；`hubCy` 基准 353 → 340**；D4 状态角标宽 52 → 42（避免与 22 宽左列角标重叠）。已按此更新 D4/D5/§5.3/§8。

**2027-01-01 计划对抗审查**（独立子代理；对照真实代码 + 临时副本实跑 400 例 / HUD 矩阵）：阻断 2（B1 `calloutTop.bottom = 184 + 102·hud` 在 hud>1.04 时压 `rightPlate`，现有 145 个 HUD 用例与真实 844×390 牌桌命中 → `sidePlateTop` 290 → 330 修复并更新基准表；B2 计划里 844×390 独立不变量误用 `mahjongHudScale(1)=1` 假绿 → 必须用真实 hud 并纳入 `HUD_VIEWPORTS`）、高 5（H1 layout 测试中从 chip CSS 推导角标安全边的旧 describe 须删除换新几何不变量；H2 board 测试还有「缺万→万」文案、nameline/aria、`.mj-chip__score` 等行为断言与多处硬编码数值须同步；H3 spec 的 `@click.stop` 在组件事件上会 TypeError → Board 监听用无修饰符 `@click`；H4 角标单字测试座位映射写反（`MAHJONG_SUIT_NAMES = ['万','筒','条']`，mySeat=0 时 self=万 / right=筒 / top=条 / left=空缺）；H5 `uni.scss` 路径是 `apps/client/src/uni.scss` 而非 `styles/uni.scss`）、中/低 11（绑定缺 `:`、spec/plan props 与 status 宽不一致、旧 mj 花色令牌保留不删、测试 `__dirname` 换 `fileURLToPath`、独立不变量补 prompt 断言、hu_history 无上限读入登记风险、全局 seq 说明、无 ID 断言收紧、金额 ≥100万 取整避免溢出、测试文案残留、2 人场输入用 handCount 1）。均已修订进 spec 与计划（见计划「计划审查记录」）。
