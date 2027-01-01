# 麻将牌桌微乐风座位卡 + 玩家信息卡 + 麻将战绩统计接口 设计 spec

> 日期：2027-01-01
> 状态：设计待审（对抗审查后更新）
> 适用分支：`dev`
> 适用范围：**仅麻将牌桌**（四川麻将 `MahjongBoard`，含 2/4 人、全部麻将变体）；斗地主 / 跑得快不做
> 参考：微乐麻将牌桌实机截图（用户提供，2027-01-01）。截图要点：方形圆角头像 + 下方金色金币数；牌桌上不显示昵称；缺门单字色块（万红 / 条绿 / 筒蓝）与橙色「庄」骑头像角；桌面有木框桌沿 + 金内线；对手占四角，手牌大且贴底。
> 关联文档：`docs/dev-process.md`、`docs/superpowers/specs/2026-12-25-weile-style-full-ui-rework-design.md`（D13「牌桌不可变契约」中与本次冲突的部分由本 spec 覆盖）、`apps/client/src/static/ASSETS.md`

## 1. 背景与问题

用户反馈（2027-01-01）：

1. 牌桌「感觉上小」；不要求真 3D，像微乐 / 欢乐麻将那样即可。
2. 微乐 / 欢乐牌桌上玩家和对手只显示**头像 + 金币**，本项目要参考。
3. 点击玩家头像弹出**玩家信息卡**；允许新增协议拉取额外信息。
4. 信息卡内容与牌桌头像小卡的展示形式参考微乐麻将。
5. 一期**只做麻将**。

现状（勘察结论，2027-01-01）：

- **座位牌**：`MahjongSeatChip.vue` 是 116×48 横条（`seatPlateW/H`），显示 30px 圆角头像 + 昵称（15px）+ 分数（12px，实为钱包余额 `balances[seat]`），牌桌上常驻昵称。四名对手 + 自己各一块；「缺 / 状态 / 庄 / 托」四槽浮标（`cornerBadges`）骑在横条上下沿，文字为「缺万」「胡×2」等。
- **布局**：`mahjong-layout-v21.ts` 纯函数 + `--mj-u` / `--mj-hs` 缩放，1334×750 设计基准，设计画布上限 1800×1100；`mahjong-layout-v21.test.ts` 逐值锚定座位牌 / 角标 / 牌河 / 手牌等几何。当前座位牌：top (1206,84) / left (12,290) / right (1206,290) / self (12,556)，手牌高 108（≈14.4% 设计屏高），牌河单张 37.168×56。
- **桌面**：`.mj__felt` 是铺满全屏的径向渐变毡面 + inset 12px 金线，没有桌沿 / 桌面边界，看起来更像背景而非「一张桌子」。
- **数据**：`room.join` ack / `room.state_update` 的 `players[]` 下发 `{ id, seat, nickname?, avatar?, balance?, cardCount? }`；store 消费了昵称 / 头像 / 余额，**没有消费 `id`**（`applyRoomState` 直接丢弃）。`id` 经 `toOutboundPlayerId` 脱敏：真人是真实 userId，机器人是 `seat-N`（协议红线：出站绝不含 `isRobot`）。
- **战绩数据**：`user-service` 的 `game_record_players_mahjong` 有 `user_id`（机器人 NULL）、`won`（本局胡过）、`fan`（最后一条胡的番）、`hu_history`（血流多次胡的全部记录，JSON）与索引 `idx_mahjong_user_ended (user_id, ended_at)`。现有查询面只有 `GET /api/records/mine`（只本人），**没有查他人统计的接口**。
- **客户端 HTTP**：`apps/client/src/net/rest.ts` 的 `authedGet<T>(path)`（默认验签、10004 轮换重放一次）是既有只读 GET 的统一收口（`/wallet/balance`、`/records/mine` 同族）。

## 2. 用户裁决（2027-01-01）

| # | 裁决 | 出处 |
|---|---|---|
| U1 | 方向参考微乐 / 欢乐麻将牌桌；**不做真 3D**（WebGL / three.js / 透视倾斜） | 「不一定要 3D」「参考下微乐麻将和欢乐麻将的牌桌吧」 |
| U2 | 允许为玩家信息卡**新增协议 / 服务端接口**拉取额外信息 | 「如果需要，可以新增协议来拉取额外信息」 |
| U3 | 一期**只做麻将**；斗地主 / 跑得快不做 | 「只做麻将」 |

## 3. 范围

### 3.1 做

1. 麻将座位小卡改版：**方形圆角头像 + 下方金币条**，牌桌常驻信息不再显示昵称与分数行（参考微乐截图 2）。
2. 四槽角标改单字色块并贴头像角：缺门 万 / 条 / 筒（红 / 绿 / 蓝）、庄（橙）、托、状态（胡 / 胡×N / 听 / 已报听）。
3. 麻将布局 v21 修订：座位小卡缩窄、移到四角；腾出的空间**放大手牌与牌河**；桌面加**有边界的木框桌沿 + 金内线 + 投影**（桌面成为视觉主体）。
4. 点击座位头像（含自己）弹出**玩家信息卡**：头像、昵称、玩家 ID（真人）、金币、座位关系、本局状态、麻将战绩（对局数 / 胜率 / 最高番）。
5. store 消费名册 `id`（`seatIds`）；新增麻将战绩只读接口：网关 `GET /api/players/:userId/mahjong-stats` → user-service 聚合查询。
6. 相关测试与源码闸同步更新。

### 3.2 不做

- 斗地主 / 跑得快牌桌（座位仍走 `Seat.vue`，不动）。
- 真 3D / WebGL / three.js / CSS 透视倾斜；新素材（不新增图片 / 音频，素材预算不变）。
- 昵称常驻牌桌；牌桌头像点击以外的社交功能（加好友、举报、表情、语音）。
- 段位 / 等级体系；机器人标识（协议红线：出站无 `isRobot`）。
- 中央 Hub / 操作按钮改版（微乐的东南西北方位盘、大号圆钮——本次不动，后续另立）。
- 修改牌局规则、`game.*` 消息、记录写入侧、DB schema（无迁移）。

## 4. 决策表

| # | 决策 | 结论 | 理由 / 边界 |
|---|---|---|---|
| D1 | 座位小卡形状与内容 | **方形圆角头像 64×64 + 下方金币条 64×26**（深色半透明底、金色数字、CSS 金币圆点，不新增素材）；牌桌不显示昵称与分数行。无余额（免费场 / 好友房，`balance === null`）时不渲染金币条 | 参考微乐截图 2（方形圆角，非圆形）；金币余额是本项目牌桌已有的真值（`balances[seat]`，金币场才有） |
| D2 | 金币数字格式 | 座位卡用**紧凑格式**：`< 10000` 千分位原样；`≥ 10000` 用「万」，`≥ 100000000` 用「亿」，保留两位小数（纯展示函数，带单测）；信息卡显示完整千分位原值 | 64 宽金币条放不下 7 位完整数字；微乐也是「8.39万」。不改变数据本身，信息卡给全量 |
| D3 | 座位卡可点击 | 座位小卡根节点变为可点击控件（`role="button"`、`aria-label` 含昵称 / 金币 / 状态）；点击 emit `seat-info(seat)` | 玩家信息卡入口；保留 `.mj-chip` / `data-plate` 锚点；无障碍保留昵称 |
| D4 | 角标样式 | 单字色块贴头像四角：缺 = `万/条/筒`（`lackKind` 决定红 / 绿 / 蓝），庄 = 橙，托 = 蓝灰，状态 = 金 / 青（文本沿用 `胡` / `胡×N` / `听` / `已报听`）。尺寸：缺 / 庄 / 托 22×22；状态 44×22（容 `胡×2` / `已报听`） | 参考微乐；沿用 `cornerBadges` 四槽语义（lack 右上 / status 右下 / dealer 左上 / trustee 左下），`data-badge` 锚点不变 |
| D5 | 布局几何 | `mahjong-layout-v21.ts` **文件内修订**（不新建 v22）：座位小卡盒 64×90（头像 64 + 金币条 26）；四家占四角（top 右上、left 左上、right 右上偏下 / 右侧、self 左下手牌上方）；手牌放大到 **128**（设计像素，108 → 128，+18.5%）；牌河单张放大到 **42×63**（37.168×56 → +13%）；其它元素（牌墙牌背、副露、听牌带、决策带、Hub、提示条）随之重排且不得与座位卡 / 彼此重叠 | 用户「牌桌感觉更大」的主要来源；座位牌宽度 116 → 64 让出两侧空间。目标值取上界；若 `1800×1100` / `1334×750` / `844×390` 任一不变量（无重叠、在画布内）不成立，**可在下限内回调**：手牌高 ≥ 120、牌河宽 ≥ 40，最终数值钉在布局测试里 |
| D6 | 桌面外观 | `.mj__felt` 改为**有边界的圆角桌面**：外圈木框桌沿（约 12 设计像素，`$ftl-color-mj-wood*` 渐变）+ 保留金内线（`.mj__felt-line`）+ 投影；桌外露出 `$ftl-color-mj-stage` 背景；纯 CSS / 现有令牌，不新增素材，不做透视 | 参考微乐木框桌沿；让桌面成为视觉主体。纯装饰层 `pointer-events: none` + `aria-hidden="true"` |
| D7 | 信息卡触发 / 关闭 / 层级 | 点座位卡打开（再点同一卡关闭）；透明遮罩点空白关闭；卡内关闭按钮。**不暂停回合计时、无 JS 定时器**（牌桌区零定时器纪律）。z-index：遮罩 13、信息卡 14（低于 NoticeStack 15 / 牌桌规则 16 / ConnectionOverlay 20）。结算揭示后（`settlementRevealed`）不新开卡片 | 既有层叠合同；`authedGet` 浮卡不阻挡牌局进行 |
| D8 | 信息卡内容 | ① 大头像 + 昵称；② 玩家 ID 行（真人 `id` 才有；`seat-N` 掩码不发请求、不显示 ID 行）；③ 金币行（`balance !== null` 才显示，完整千分位）；④ 座位关系（我 / 上家 / 对家 / 下家 / 对手）；⑤ 本局状态标签（庄 / 缺X / 托管中 / 胡 / 已出局等，复用 `badgesBySeat` 与 `isOut`）；⑥ 战绩三格：对局数、胜率、最高番 | 全部来自现有真值 + 新统计接口；不显示段位 / 等级 |
| D9 | 名册 `id` 透传 | store 新增 `seatIds: Record<number, string>`：`applyRoomState` 按本次名册**权威重建**（像 `seatAvatars`），局结束 / 回厅重置；getter `seatId(seat)`；`table.vue` 计算 `seatIds` 并只传给 `MahjongBoard` | 名册载荷已有 `id`，客户端此前未消费；不动协议消息 |
| D10 | 统计接口形态 | 新增 **HTTP 只读接口** `GET /api/players/:userId/mahjong-stats`：api-gateway 验签后转发 user-service（默认验签，不进公开白名单）。响应信封 `{ code, data: { games, wins, maxFan } }`；`maxFan` 为 `number \| null` | 与 `records/mine` 同族（只读 GET → `authedGet`）；不新增 socket 消息类型，避免动 `CLIENT_MESSAGE_TYPES` / 校验器 / 版本契约 |
| D11 | 统计口径 | `games` = `game_record_players_mahjong` 中 `user_id = ?` 的局数（全部麻将变体 / 2·4 人）；`wins` = 其中 `won = 1`（本局胡过）的局数；`maxFan` = 该玩家全部胡牌条目番数最大值（`hu_history[].fan` 与旧列 `fan` 取最大，全空 ⇒ `null`）。无记录 ⇒ `{0, 0, null}`。机器人记录 `user_id` 为 NULL ⇒ 天然不计 | 与 `records.service.ts` 既有注释「`won` = 本局胡过」同义；复用 `idx_mahjong_user_ended`，**无 DB 迁移** |
| D12 | 客户端取数归属 | Board 保持哑组件（只收 props / 只 emit）：新增 props `seatIds`、`seatStats`，emit `seat-info(seat)`。`table.vue` 收到 `seat-info` 调 store action `fetchPlayerStats(seat)`；store 按 userId 缓存 `{ status: 'loading' \| 'ok' \| 'error', games, wins, maxFan }`，同房同 userId 只拉一次，失败可重试 | 不破坏 Board「只收 props、只 emit、不读 store」边界（源码闸 / 既有测试） |
| D13 | 失败降级 | 战绩区：加载中「…」；成功显示数值（胜率 = `Math.round(wins / games * 100)%`，`games === 0` 显示「—」；`maxFan === null` 显示「—」）；失败 / 未登录 / 掩码 id / 缺 id 显示「—」，重开卡片或点「重试」再拉；**不弹全局错误、不影响牌局** | 只读增强信息，失败不能影响对局 |
| D14 | 测试与源码闸 | 沿用既有纪律：无裸 hex / 无 `1px`（用 `$ftl-hairline`）/ 尺寸 `px` + `--mj-u` / 牌桌区零 `setTimeout/setInterval` / 新动画遵守 `animations.scss` 纪律（本片默认不加动画）/ 素材预算不变。布局测试更新为新几何 + 代表性视口不变量；新增统计接口的网关 / user-service 单测 | `docs/dev-process.md` §6；`mahjong-layout-v21.test.ts` 锚定的旧数值随本片更新 |

## 5. 实现设计

### 5.1 座位小卡（`MahjongSeatChip.vue`）

- 模板结构（保留 `.mj-chip` 根与既有 `activeLevel` / `winner` / `isOut` / `isMe` / `side` 类语义）：

```
.mj-chip (role=button, tabindex, aria-label)
├─ .mj-chip__avatar-box (64×64 方形圆角, 主题色细边; active 光晕 / winner 金边)
│  ├─ .mj-chip__avatar (预设头像 <image>，@error 回落首字 + tone)
└─ .mj-chip__coin (仅 balance !== null 渲染; 深色半透明条, CSS 金币圆点 + 紧凑金额)
```

- 删除 `.mj-chip__info`（昵称行 / 分数行）及其样式；`props.name` 仅用于 `aria-label`（以及外部信息卡），不再渲染到牌桌。
- 尺寸一律 `calc(<n>px * var(--mj-u, 1) * var(--mj-hs, 1))`；头像 64、圆角 8、金币条高 26、金币数字约 18px 粗体金色、金币圆点 14px（纯 CSS）。
- 状态类样式从「信息区」移到「头像框 / 头像外环」：`active-strong` 外发光、`active-line` 金边、`winner` 金边、`out` 整体 0.6 透明、`me` 主题底色。
- 点击：`@click.stop="emit('click', seat)"` 还是由 Board 在 `<MahjongSeatChip>` 上 `@click` 监听（Board 持有 `seat`/`side` 对应）——实现取后者，chip 只 emit `select`（命名避开既有事件语义冲突）或直接依赖原生 click 冒泡到 Board 的监听；**最终以 Board 模板 `@click.stop="onSeatInfo(p.seat)"` 为准**（简单、无额外 prop）。

### 5.2 角标（`MahjongBoard.vue` 模板 + 样式）

- 文本：缺门改为 `MAHJONG_SUIT_NAMES[lackSuit]` 单字（`BADGES.lackText` 改或新增 `lackChar`）；样式按 `lackKind` 用色块（万 / 条 / 筒分别对应 `$ftl-color-mj-seat-*` 或既有朱砂 / 青玉 / 黛蓝令牌，取对比度 ≥ 4.5 的组合，`mahjong-skin.test.ts` 同步核对）。
- 庄 / 托保持单字。状态保持现有文本与 kind（胡 / 听）。
- 角标不再被座位牌背景「吞掉」：`z-index` 高于座位卡但仍低于信息卡 / 弹层（沿用现有层序，逐一核对）。

### 5.3 布局（`mahjong-layout-v21.ts`）

- Token 变更（初值，以不变量校验为准，允许在 D5 下限内回调）：
  - `seatPlateW: 64`、`seatAvatarH: 64`、`seatCoinH: 26`、`seatPlateH: 90`。
  - `handH: 128`（手牌宽按 `handRatio = 75/113` 联动）、`riverW: 42`、`riverH: 63`（与 `riverH/riverW = 56/37.168` 比例近似；顶部牌河 10 列 × 2 行、侧河 4 列 × 5 行等常量同步重算）。
  - 牌背 / 副露 / 听牌带 / 决策带 / 提示条 / Hub 尺寸与位置随新 token 重排（保持既有接口字段不变）。
- 座位牌位置（1334×750 base）：
  - top：右上（`W - outer - seatW`, `topPlateTop`）；
  - left：左上（`outer`, `sidePlateTop` 改为靠上，约与 `sideBackTop` 对齐，避免与左上角标 / 顶栏重叠）；
  - right：右侧（`W - outer - seatW`, 同 left 的 y）；
  - self：左下，手牌上方（`outer`, `handTop - handLift - 4 - badgeOutY - seatH`）。
  - 与牌背列 / 牌河 / 副露 / 听牌带 / 决策带 / 提示条 / 提示 / 结算锚点的非重叠由布局测试逐一断言（含 2 人场：仅 top + self）。
- 角标 rect 以头像盒（座位盒顶部 64×64）为基准重算：`lack` 右上、`status` 右下、`dealer` 左上、`trustee` 左下，允许按既有设计纵向溢出（骑边）。
- 画布上限（1800×1100）与居中逻辑不变；`--mj-u` / `--mj-hs` 模型不变。

### 5.4 桌面外观（`MahjongBoard.vue` 样式）

- `.mj__felt`：改为 inset 桌沿内框的圆角桌面（木框用双层 box-shadow 或外圈伪元素/独立层实现，保持 `pointer-events: none`）；桌面内部渐变沿用 `$ftl-color-mj-felt-*`；`.mj__felt-line` 保留在桌面内缘。
- 桌外露 `$ftl-color-mj-stage`；顶栏保留在页面层。
- 不引入图片；若需新令牌只在 `uni.scss` 定义（颜色对比度 / 裸色扫描通过）。

### 5.5 玩家信息卡

- 新组件 `MahjongSeatInfoCard.vue`（哑组件）：
  - props：`side`、`name`、`avatar`、`playerId`（可为空）、`balance`（`number | null`）、`relationLabel`、`statusTags: string[]`（庄 / 缺X / 托管中 / 胡 / 出局…）、`stats: { status, games?, wins?, maxFan? }`。
  - emits：`close`、`retry`。
  - 布局参考微乐资料卡：顶部大头像（64）+ 昵称；其下 ID / 金币行；再下关系 + 本局状态标签；底部一行三格「对局数 / 胜率 / 最高番」。
- 锚点：纯函数 `mahjongSeatInfoAnchor(plate: Rect, side, cardW, cardH, canvasW, canvasH): Rect`（新文件 `src/game/mahjong-info-anchor.ts`，带单测）：优先贴头像卡外侧（left → 右侧展开；right → 左侧展开；top → 下方；self → 上方），越界则夹到画布内（留 8 设计像素边距）。
- 打开状态 `infoSeat: number | null` 在 Board 本地；关闭条件：遮罩点击、关闭按钮、再点同一座位、`settlementRevealed` 变真。打开时 emit `seat-info(seat)`（父层据此取数，已缓存则不重复请求）。
- 自我座位（self）同样可点；`relationLabel` = 「我」。

### 5.6 store（`apps/client/src/stores/game.ts`）

- state：
  - `seatIds: {} as Record<number, string>`（`applyRoomState` 中以本次名册重建；`id` 为非空字符串才写；`resetRoomState` 清理；与 `seatAvatars` 同点维护）。
  - `playerStats: {} as Record<string, SeatStatsState>`（key = userId；含 `status`）。
- getters：`seatId: (s) => (seat) => s.seatIds[seat] ?? null`。
- action `fetchPlayerStats(seat)`：
  - `id = seatIds[seat]`；缺 / 匹配 `/^seat-\d+$/` ⇒ 置 `{ status: 'error' }` 或直接 `absent`（不请求）；已有 `ok` 直接返回；已有 `loading` 去重；`error` 允许重试。
  - 调 `fetchPlayerMahjongStats(id)`（`rest.ts` 新增，走 `authedGet<{ games: number; wins: number; maxFan: number | null }>('/players/${encodeURIComponent(id)}/mahjong-stats')`）。
  - 成功写 `{ status: 'ok', games, wins, maxFan }`；失败 / 异常写 `{ status: 'error' }`（静默，不弹 notice）。
  - 房间重置（`applyRoomState` 换房 / `resetRoomState`）时清空 `playerStats`；`roomCode` 变化即作废缓存。
- `table.vue`：计算 `seatIds`、`seatStatsBySeat`（seat → state）传入 `MahjongBoard`；`@seat-info="store.fetchPlayerStats"`。

### 5.7 统计接口（api-gateway + user-service）

- **api-gateway**（`packages/api-gateway/src/gateway/gateway.controller.ts`）：
  - 新路由 `@Get('players/:userId/mahjong-stats')`（默认验签，不进公开白名单）。
  - 校验 `userId`：非空字符串、长度 ≤ 64、字符集 `[A-Za-z0-9_-]`（含 `.`？以真实 userId 形态为准——若为 UUID 则允许 `-`）。非法 ⇒ `400 / 10001`，不转发。
  - 转发 `GET /api/players/${encodeURIComponent(userId)}/mahjong-stats` 到 user-service，`headersOf(req)` 注入内部 token / `X-User-Id`；下游状态原样透传（照 `forwardToUserSvc` 既有契约）。
- **user-service**（`packages/user-service/src/records/` 新增 controller 或扩 `records.controller.ts` 的独立 `@Controller('players')`）：
  - 校验 `X-User-Id` 存在（未登录 ⇒ 401 / 与 `records/mine` 同码），否则 400/10001；目标 `userId` 同上校验。
  - 查询（`RecordsService` 新方法 `getPlayerMahjongStats(userId)`）：
    ```sql
    SELECT COUNT(*) AS games, COALESCE(SUM(won = 1), 0) AS wins,
           MAX(fan) AS maxFanCol
    FROM game_record_players_mahjong WHERE user_id = ?
    ```
    最高番：对 `hu_history` 中每条 `{ fan }` 取最大（MySQL 8 `JSON_TABLE` 或对 `hu_history IS NOT NULL` 的该玩家行在应用层解析取最大——实现阶段按仓库现有查询能力择一并记录），与 `fan` 列最大值取最大；全空 ⇒ `null`。
  - 返回 `{ code: ErrCode.OK, data: { games, wins, maxFan } }`；DB 异常经 `toHttpException` 映射（与既有记录查询同口径）。
  - 不加缓存、不改写入侧、不加迁移；复用 `idx_mahjong_user_ended`。

## 6. 错误处理与边界

- 接口：非法 `userId`（空 / 超长 / 非法字符）⇒ 400/10001；未登录 ⇒ 401；下游不可用 ⇒ 网关既有 502/503 映射；响应字段均为非负整数 / `null`，`wins ≤ games`。
- 客户端：任何接口失败只影响战绩三格（显示「—」+ 重试），昵称 / 金币 / 本局状态仍正常显示；`seatStats` 缺省时战绩区显示「—」。
- 机器人（`seat-N`）：不显示 ID 行、不请求统计、战绩显示「—」；不可从 UI 反推机器人身份（不显示任何「机器人」字样）。
- 缺失 `id`（旧服务端省略）：同机器人处理。
- 2 人麻将：仅 top（对手）与 self 两块座位卡；信息卡锚点与不变量同样覆盖。
- 结算态 / 等待发牌：结算揭示后不新开卡片；已有卡片随遮罩被遮挡或关闭。
- 窗口改变 / 旋转：布局重算，卡片锚点随之重算（都在 layout computed 内）。
- 大昵称 / 长 ID：卡片内单行省略（`text-overflow: ellipsis`），不撑破卡片；金币条紧凑格式；负数 / 0 余额正常显示。
- 战绩极值与 0：`games === 0` 时胜率「—」且最高番「—」；不要出现 `NaN%`。
- 不新增 JS 定时器；卡片不使用需要 `setTimeout` 的动画；若加 CSS 动画须遵守 `animations.scss` 纪律（起始无 opacity:0、reduced-motion、`@import` 接线）。

## 7. 测试判据

### 7.1 客户端

- `mahjong-layout-v21.test.ts`（更新 + 新增）：
  - 新 token：`seatPlateW=64`、`seatPlateH=90`、手牌高 / 牌河尺寸达到 D5 目标（精确值钉死）。
  - 四座座位牌 rect 与角标 rect 新期望值；角标以头像盒为基准。
  - 不变量：在 1334×750、1800×1100、844×390 三个视口（及 2 人场）下，座位牌 / 角标 / 牌河 / 牌背 / 副露 / 手牌 / 听牌带 / 决策带 / 提示条 / Hub 均位于画布内且互不重叠（角标与所属座位盒的刻意溢出除外）；既有用例（牌河 19+N、副露、亮牌网格等）更新后全绿。
- `mahjong-seat-chip.test.ts`（重写期望）：
  - 只渲染头像 + 金币条（无昵称节点 / 无分数节点）；`balance === null` 不渲染金币条；紧凑格式边界（0 / 999 / 9999 / 10000 / 12345 / 123456789 / 负数）；头像 `<image>` + `@error` 回落；`aria-label` 含昵称、金币与状态；`role="button"`；设计尺寸走 `--mj-u` / `--mj-hs`；无动画 / 无定时器 / 无裸 hex / 无 1px。
- `mahjong-board.test.ts`：
  - 点座位卡打开信息卡（四家 + 自己）；遮罩点击 / 关闭按钮 / 再点同卡关闭；`seat-info` emit 一次；`settlementRevealed` 后不可新开。
  - 信息卡内容：昵称、ID（真人显示、`seat-N` 不显示）、金币（有余额才显示）、关系标签、本局状态标签、战绩三格在 loading / ok / error / games=0 下的显示。
  - 角标单字文本（缺万 → 「万」）与色类。
- 新 `mahjong-info-anchor.test.ts`：四方向锚点 + 越界夹取。
- `mahjong-store.test.ts`（或 `game` store 测试）：
  - `seatIds`：`applyRoomState` 重建（换座 / 缺 id 不残留）、重置清理。
  - `fetchPlayerStats`：成功缓存、loading 去重、失败可重试、掩码 id / 缺 id 不发请求、换房清空缓存。
- `mahjong-skin.test.ts`：新增 / 变更的颜色配对对比度 ≥ 4.5（从 `uni.scss` 读真值）；旧色值禁用扫描继续通过。
- 源码闸：`animations.test.ts`、`source-boundary.test.ts`（Board 不读 store）、牌桌区零定时器闸、素材预算闸保持全绿。

### 7.2 协议 / 服务端

- api-gateway：新路由转发路径正确（含 `encodeURIComponent`）；非法 `userId` ⇒ 400 不转发；未带鉴权 ⇒ 401（按既有网关测试写法）；下游状态透传。
- user-service：`getPlayerMahjongStats` 聚合正确（有记录 / 无记录 / `won` 计数 / `hu_history` 多条胡取最高番 / 旧行 `hu_history` NULL 回落 `fan` / 机器人 `user_id` NULL 不计）；缺 `X-User-Id` ⇒ 401；非法路径参数 ⇒ 400；DB 异常映射。
- 客户端 `rest.ts`：`fetchPlayerMahjongStats` 走 `authedGet`、`encodeURIComponent`、返回结构自检（若仓库有对应测试模式）。

### 7.3 全量验证

- `pnpm -C apps/client test`、`pnpm -C apps/client run lint`（vue-tsc）
- `pnpm -C packages/user-service test`、`pnpm -C packages/api-gateway test`
- 真浏览器（`node scripts/browser-e2e.mjs` 或等价截图走查）：麻将桌 1334×750 / 844×390 截图确认座位卡、桌沿、放大效果、信息卡开合；测试服部署走查可选。

## 8. 风险

| 风险 | 影响 | 缓解 |
|---|---|---|
| 布局重排（手牌 / 牌河放大）在小屏（844×390）与 4:3（1024×768 → 设计画布受 1800×1100 上限约束）下碰撞 | 重叠 / 裁剪 | D5 下限回退 + 三视口不变量测试 + 真浏览器截图；精确值以测试钉死 |
| 大量测试锚定旧座位牌结构 / 几何（`mahjong-board` / `seat-chip` / `layout-v21` / `skin` / 源码闸） | 红灯多 / 漏改 | 按任务同步更新期望；逐项核对是否只是锚点变化而非行为回归 |
| 去掉牌桌昵称后，好友房认人变难 | 体验争议 | 头像 + 信息卡（含昵称）+ aria-label；用户已确认参考微乐 |
| 统计查询在记录量大的账号上变慢 | 卡片加载慢 | 复用 `idx_mahjong_user_ended` 索引；`hu_history` 聚合方式按数据量选择 SQL / 应用层；本次不加缓存，若实测慢另立缓存片 |
| `JSON_TABLE` 依赖 MySQL 8 版本能力 | 查询失败 | 实现阶段验证版本；不支持则应用层聚合（行数按 index 命中） |
| 出站 `seat-N` 掩码与 ID 展示冲突 | 展示困惑 / 身份泄露 | 掩码形态不显示 ID、不请求统计；协议出站形状不变 |
| 信息卡遮罩挡住牌桌操作 | 误触 / 卡住 | 点空白即关；卡片不居中模态、不暂停计时；层级低于 NoticeStack / 规则 / 连接遮罩 |

## 9. 涉及文件（预估）

- 客户端：
  - `apps/client/src/components/table/mahjong/MahjongSeatChip.vue`（重写）
  - `apps/client/src/components/table/mahjong/MahjongSeatInfoCard.vue`（新增）
  - `apps/client/src/components/table/mahjong/MahjongBoard.vue`（座位卡 / 角标 / 桌面 / 信息卡 / 新 props & emit）
  - `apps/client/src/game/mahjong-layout-v21.ts`（token / 座位 / 角标 / 重排）
  - `apps/client/src/game/mahjong-info-anchor.ts`（新增纯函数）
  - `apps/client/src/game/avatar.ts` 或新 `amount-format.ts`（紧凑金额纯函数）
  - `apps/client/src/stores/game.ts`（`seatIds` / `playerStats` / `fetchPlayerStats`）
  - `apps/client/src/net/rest.ts`（`fetchPlayerMahjongStats`）
  - `apps/client/src/pages/table/table.vue`（传 `seatIds` / `seatStats`、监听 `seat-info`）
  - `apps/client/src/styles/uni.scss`（如新增令牌）
  - 测试：`apps/client/test/mahjong-*.test.ts`、`apps/client/test/table-*.test.ts`、新增 `mahjong-info-anchor.test.ts` / `rest` 相关
- 服务端：
  - `packages/api-gateway/src/gateway/gateway.controller.ts`（新路由 + 测试）
  - `packages/user-service/src/records/records.service.ts`、`records.controller.ts` 或新 controller（+ 测试）
- 文档：本 spec、后续 plan、`docs/client-protocol.md`（如记录新 HTTP 接口）

## 10. 审查记录

（对抗审查后填写）
