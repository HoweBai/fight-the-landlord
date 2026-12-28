# 二人斗地主牌桌 UI 优化设计 spec

> 日期：2026-12-17。分支：`dev`。依据：用户 2026-12-17 确认的预览方案
> （`.superpowers/brainstorm/2p-ddz-redesign/preview.png`）与三项产品裁决：
> ① 定地主后公开底牌（与三人版一致）；② 底牌移到左侧居中；③ 底分全桌只保留一处、头像周边信息沿用三人斗地主；
> ④ 出牌不加归属标签，只靠上下落位区分；⑤ 头像身份固定，角色用地主徽表示。

## 1. 背景与问题

- 2 人中段 CSS `.table__mid--two` 被其后同权重的 `.table__mid` 覆盖，实际仍按三人横排渲染：
  对手/场景/出牌错位、状态文字与叫抢回显重叠、大片空白。
- 底牌在 `playing` 阶段仍为牌背（`ddz2/view.ts` 仅 `ended` 公开），与三人版不一致；且占据顶栏正中并与倍数徽章叠压。
- 底分在顶栏场景、对手座、我座重复出现；角色胶囊/头像切换破坏身份连续性。
- 地主 24 张手牌超出既有「最多 20 张」宽度预算（固定重叠 96 → 24 张 1512 > 1294）。

## 2. 范围

### 做
- 协议/服务端：2 人视图 `bottomCards` 在 init/bidding 为 null、playing/ended 为 3 张；`deadCards` 仍仅 ended 为 9 张。
- 客户端 `DdzBoard` 2 人布局（仅 `playerCount===2`，3 人零行为变化）：
  - 顶栏中央场次+底分胶囊（唯一底分展示处；出牌期只留底分）；
  - 左侧居中底牌面板（标题 + 倍数徽章 + `BottomCards` + 提示）；
  - 对手座顶部居中（三人版默认 Seat 结构 + 身份头像 + 倒计时在头像左侧）；
  - 阶段/让牌独立胶囊行（含 5 个抢地主点位），不再绝对定位遮挡；
  - 对手出牌固定在上方落位、我的出牌/按钮固定在下方动作行，不加归属标签；
  - 我的座位沿用三人版结构，隐藏座位底分；手牌 24 张单行（2 人专用固定重叠令牌）。
- `Seat` 新增 `avatar-mode`（默认 `role`，身份模式 `identity`）；`BottomCards` 新增 `hide-label`；`TableHud` 新增 `hide-multiplier`。
- 测试与文档同步。

### 不做
- 不改三人斗地主任何行为/锚点/规则；不改 `deadCards` 公开时机；不新增协议消息或字段；不新增图片素材；
- 不改结算/历史/房间逻辑；不加出牌归属标签；不做全站皮肤改版。

## 3. 决策表

| # | 决策 | 说明 |
|---|---|---|
| D1 | `bottomCards` 公开时机改为 `state !== 'init' && state !== 'bidding'`（即定地主后 playing/ended 均为 3 张）；`deadCards` 仍仅 ended | 用户裁决与三人版一致。校验器：init/bidding 必须全 null；playing 必须 3 张且 deadCards null；ended 必须 3/9 张 |
| D2 | 2 人底分只在顶栏中央胶囊展示：叫抢期显示「场次名 · 底分 N」，出牌期按三人版规则退场场次名、只留「底分 N」 | 2 人座位传 `baseScore: 0` 不再渲染座位底分；3 人不变 |
| D3 | 底牌移到左侧居中面板；面板含「底牌」标题、倍数徽章、`BottomCards`（`hide-label`）、提示「定地主后翻开 / 已并入地主手牌」 | 3 人底牌仍在顶栏；2 人 HUD 传 `hide-multiplier`，倍数只在底牌面板出现一次 |
| D4 | 中段落位：对手座（顶部居中）→ 阶段胶囊 → 对手出牌位；我的出牌/按钮在动作行 | 修 `.table__mid--two` 被 `.table__mid` 覆盖的层叠顺序；不加归属标签 |
| D5 | `Seat` 新增 `avatar-mode: 'role' \| 'identity'`（默认 `role`）。2 人两座用 `identity`：对手显示蓝底首字，我显示 `/static/ui/default.png`；地主徽沿用 `.seat__badge` | 3 人默认不变；头像身份固定，角色只由地主徽表示 |
| D6 | 2 人 Seat 采用默认（`.seat__stack`）结构，不传 `layout="horizontal"`；2 人牌桌用 `:deep` 局部覆盖：对手头像 78px、`.seat` gap 4px、昵称 `$ftl-font-xs` line-height 1.2、`seat__count-tile` margin-top 按 78px 重算、金币位压缩到 `$ftl-font-xs`/无竖向 padding；我的底栏头像 84px。倒计时 `TurnTimer` 绝对定位在对手座左侧并缩小到 64×68 | 纵向预算（750 高）：me 高 230 → mid 296；对手座含金币 ≤141 + 阶段 28 + 出牌 117 + gap 8 = 294 ≤ 296（免费场无金币更宽裕）。不覆盖 3 人默认 |
| D7 | 2 人阶段信息改为 `.table__two-status` 流内胶囊（高 28）：`.table__phase`/`.table__let` 文案逐字不变、2 人局部字号 `$ftl-font-xs` + 5 个装饰点位；重新发牌横幅复用 `.table__redeal-banner` 替换阶段文字（2 人局部紧凑高度）；原 `.table__phase-overlay` 仅 3 人渲染 | 不再与出牌/回显重叠；2 人 redeal 需有测试 |
| D8 | 2 人手牌新增固定重叠令牌 `$ftl-card-overlap-two: 107px`（pitch 48；24 张 = 155 + 23×48 = 1259 ≤ 1294），在 `.table--two .table__me :deep(.hand .card + .card)` 覆盖 | 保留 3 人字面令牌规则（既有源码闸不动） |
| D9 | 根元素挂 `table--two` class；`TableHud` 增加 `hide-multiplier` prop（默认 false） | 2 人只显炸弹/房间；3 人三项不变 |
| D10 | 左侧底牌面板 `.table__two-bottom` 绝对定位以 `.table`（750 高）为基准 `left: $ftl-space-6; top: 50%; translateY(-50%)`；`.table__mid--two` 不设 position 避免改变基准。ended 的 `.table__two-dead` 绝对定位在右侧居中，不参与 mid 纵向排布 | 符合「左侧居中」预览；死亡牌仅在 ended 出现，不挤占常规预算 |

## 4. 实现要点与涉及文件

- `packages/protocol/src/validate.ts`：`assertDdz2PlayerView` 分状态校验 `bottomCards/deadCards`。
- `packages/protocol/src/views.ts`、`packages/shared/src/ddz2/types.ts`、`packages/game-service/src/games/ddz2/view.ts`。
- `apps/client/src/components/Seat.vue`：`avatar-mode`、背景渐变样式（仅用 `$ftl-*` 令牌，无裸 hex/1px）。
- `apps/client/src/components/BottomCards.vue`：`hide-label`。
- `apps/client/src/components/TableHud.vue`：`hide-multiplier`。
- `apps/client/src/components/table/ddz/DdzBoard.vue`：模板 + 样式重排；删除旧 `.table__two-center`；保留全部既有测试锚点类名与按钮文案。
- `apps/client/src/uni.scss`：新增 `$ftl-card-overlap-two`。
- `docs/games/doudizhu.md` §12.1、`docs/client-protocol.md`、旧 spec D3/D10 附注同步。

## 5. 测试判据

- protocol：bidding 带 bottomCards 抛错；playing 缺/非 3 张抛错；playing 3 张通过；ended 3/9 通过；deadCards playing 非 null 抛错。
- game-service：`ddz2-runtime` bidding null、playing 3 张等于 landlordCards、ended 3 张。
- client 单测：2 人顶栏场景胶囊唯一底分、无 `.seat__score`；左侧底牌面板在叫抢期 3 张牌背、playing 3 张牌面且带 `anim-reveal-in`；对手座为 `.seat__stack` 非 `.seat--horizontal`、头像身份模式；阶段胶囊含让牌/已抢文案与 5 点；无 `.table__two-center`；HUD 只有炸弹/房间；24 张手牌源码账目 ≤ 1294；3 人回归测试全绿。
- 回归：`pnpm -C packages/protocol test`、`pnpm -C packages/game-service test -- ddz2-runtime`、`pnpm -C apps/client test`、`pnpm -C apps/client run lint`、`pnpm -C packages/protocol run build`（客户端类型依赖）。

## 6. 风险与边界

- 2 人 24 张手牌在 16:9 最紧宽度下左侧头像可能轻微压牌（与三人 20 张现状同性质）；以单行不溢出为机械判据。
- 公开 bottomCards 后农民可见地主 3 张牌：用户明确选择与三人版一致；`deadCards` 仍隐藏至终局。
- 纵向预算 750 高很紧：2 人对手座局部缩尺与阶段胶囊高度须按 82/28/117 预算控制，真机走查由用户验收。
- 不改 3 人分支的 DOM/文案/测试锚点。

## 7. 审查记录

独立对抗审查（2026-12-17）发现与处置：
- 阻断「纵向预算算不平 / count-tile 110 公式 / 阶段字号 / 金币行 / 死牌」→ D6 改为 78px 对手头像 + `:deep` 重算 count-tile + 金币压缩、我的头像 84px（mid 预算 296）、阶段行 28px；D10 死牌绝对定位右侧；预算重算见 D6。
- 高「左底牌面板定位基准」→ D10 明确以 `.table` 为基准、mid 不设 position。
- 高「2 人 redeal 横幅随 overlay 消失且无测试」→ D7 在 `.table__two-status` 内复用横幅并新增 2 人 redeal 测试。
- 高「ddz2-board playing 夹具 bottomCards:null 与新协议不符」→ T3 同步夹具为 3 张底牌并断言翻开渲染。
- 高「局部缩尺需 `:deep`」→ D6 明确用 `:deep`，不改 Seat 默认档、不影响 3 人。

### 代码审查记录（2026-12-17）

- Important：playing/ended 未强制 `landlordSeat` 非 null → `assertDdz2PlayerView` 增加「playing/ended 必须 `landlordSeat∈{0,1}`」，同步协议测试（正/负例）。
- Important：旧 spec 多处仍写 bottomCards 仅 ended 公开、game-service 用例标题过时 → 已逐处同步为「定地主后（playing/ended）3 张；ended 废牌 9 张」。
- Important：2 人托管徽标撑高纵向预算；阶段胶囊缺 `box-sizing: border-box` → `.seat__trustee` 在 2 人对手座改为绝对定位贴头像左下（不参与布局），胶囊补 `box-sizing: border-box` 并加源码断言。
