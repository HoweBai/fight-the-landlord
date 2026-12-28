# 麻将「换三张」选择 UI 迁移到玩法页（参考跑得快人数分段控件）

- 日期：2026-12-21
- 状态：已完成（设计/计划/代码审查均完成；验证通过）
- 关联：`docs/superpowers/specs/2026-12-21-mahjong-profile-exchange-design.md`
- 基线：`dev` @ `143a44b`（工作区既有 `AGENTS.md` 修改不触碰）

## 1. 背景与目标

当前成都麻将「换三张 开/关」渲染在大厅最左侧玩法列表的玩法卡下方（`lobby__exchange`），
与「选择玩法」列表混在一起；用户要求改为参考跑得快「选择人数」的分段控件 UI，
放到玩法页（开始游戏页 `game.vue`）开始游戏前，而不是在玩法列表中选。

## 2. 范围

### 做
- `apps/client/src/pages/lobby/lobby.vue`：移除换三张选择 UI、helper 与样式。
- `apps/client/src/pages/game/game.vue`：开始游戏区新增「换三张」分段控件（复用跑得快人数控件结构/样式），绑定现有 store 选择；切换后刷新好友房列表；匹配在途门禁。
- 前端测试：大厅移除正/负向断言；玩法页显示/隐藏/交互/变体/profileId/匹配在途/房间列表/规则弹层测试。
- 文案同步：`docs/games/mahjong.md` §8（3 处）、`admin/app.js` 可见「换三张模式」note、4 条 rules 备注与 4 条 selectable 备注中「大厅…」描述改为「玩法页开始游戏前」；不改键/默认值/CONFIG_CONTROLS 标签。

### 不做
- 不改 protocol/config-service/room-service/game-service/配置键/默认值/迁移/键数；
- 不改 store 的 `exchangeThree` 语义、profileId 生成、match/create/join/rematch 载荷结构、规则弹层逻辑；
- 不改跑得快人数控件本身；不新增 CSS 视觉体系（复用 `.game__players*` 样式）；
- 不提交既有 `AGENTS.md`。

## 3. 决策表

| # | 决策 | 结论 |
|---|---|---|
| D1 | 放置与门禁 | `game.vue` `.game__stage` 内、人数控件之后、`.game__match` 之前；`v-if="!matching && !busy && mahjongExchangeSelectable"`（匹配/建房/进房等在途 `busy` 期间隐藏，覆盖 ack 在途窗口）。handler 同样守卫 `matching || busy || !mahjongExchangeSelectable`。 |
| D2 | 显示门禁 | 以已解析 `mode.value` 判断：`mode.id === mahjong` 且 `optionMahjongProfile(variant, true) !== null`（仅成都四变体），再叠加 `store.mahjongExchangeThreeSelectable(variant)`；非麻将/sx/tdh 即使配置异常为 true 也不渲染。 |
| D3 | UI 形态 | 复用跑得快人数分段结构：`view.game__players.game__players--exchange.game__exchange`（`role="group" aria-label="换三张"`）、`.game__players-row`、`.game__players-label` 文案「换三张」、`.game__players-tabs`、两个 `button.game__player-option` 文案「开」「关」；`aria-pressed` 与 `.game__player-option--active` 绑定当前选中；`.game__players-hint` 动态：开=「开启：开局交换三张牌」/关=「关闭：开局不换三张」。 |
| D4 | 交互与好友房列表 | 点击调用 `setMahjongExchange(on)`：守卫后写 `store.setMahjongExchangeThree(variant, on)`；因好友房列表在加载时按 profile 过滤，切换后清空 `rooms` 并 `void loadRooms()` 重拉，避免陈旧 profile 房被展示/误进；不改变 `resolveJoinProfile/Variant` 读同一 `rooms` 的语义。 |
| D5 | 大厅移除 | `lobby.vue` 删除 `.lobby__exchange*` 模板/样式及 `exchangeSelectableOf`/`exchangeSelectedOf`/`selectExchange` helper；大厅不再渲染换三张选项；源码级测试断言无残留。 |
| D6 | 文案同步 | `docs/games/mahjong.md` §8 保留 `换三张大厅选项` 标题词与 `换三张模式`/`exchangeThreeSelectable` 锚点，正文 3 处改为玩法页开始游戏前；`admin/app.js` 可见 mode row `mj-note`、4 条 rules 备注、4 条 selectable 备注中的「大厅…」改述为玩法页；不改配置键/默认值/CONFIG_CONTROLS 标签。 |
| D7 | 测试 | `lobby-modes` 改为负向断言（selectable=true 大厅也不出控件）；新增玩法页 UI 用例：麻将 selectable=true 渲染/初值/点击写 store+profileId/提示切换、规则弹层同步；selectable=false 不渲染；非麻将（含 sx/tdh 异常配置）不渲染；匹配/在途 busy 隐藏且恢复/请求已带 profileId 不变；xlch 按变体独立；`.game__exchange` 作用域选择器（`.game__match .game__player-option` 不存在）；好友房混合 profile 列表切换后重拉过滤且进房用列表项 profileId；模板复用 `.game__players` 类；fixture 含完整规则视图。 |

## 4. 实现设计

- `lobby.vue`：删除 helper、模板交换行、样式块；保留其它逻辑。
- `game.vue`：
  - import `optionMahjongProfile`；computed `exchangeVariant`（`mode.value` 解析 + `optionMahjongProfile` 限成都四变体）、`mahjongExchangeSelectable`、`mahjongExchangeSelected`、`mahjongExchangeHint`；
  - `setMahjongExchange(on)`：guard → `store.setMahjongExchangeThree` → `rooms.value = []` → `void loadRooms()`；
  - 模板插入 `.game__exchange` 分段块（D3）；`.game__players` 样式注释补充人数/换三张共用。
- 测试：`lobby-modes.test.ts` 替换旧用例并加源码负向断言；新增 `game-mahjong-exchange-ui.test.ts`（仿 `game-player-count-ui.test.ts` 脚手架）。
- 文案：docs §8 三处；admin 可见 note/rules/selectable 备注同步。

## 5. 测试判据 / DoD

1. 定向 client 测试：新 `game-mahjong-exchange-ui.test.ts` + `lobby-modes` + `game-player-count-ui` + `game-rule-dialog` + `mahjong-exchange-option` + `game-page-variant` 通过。
2. `npm -C apps/client run lint`（vue-tsc）通过。
3. `node scripts/verify-admin-static.mjs` + 相关 admin 探针通过；`npm -C packages/shared test -- src/mahjong/doc-sync.test.ts` 通过。
4. 工作区仅余 `M AGENTS.md`；提交带 attribution；更新 spec/plan 完成记录与 deviation-ledger。

## 6. 边界与风险

- 复用 `.game__players*` 类名，并通过 `.game__players--exchange`/`.game__exchange` 限定测试与语义；人数控件与换三张不会同时出现（非麻将对麻将）。
- 切换换三张触发一次 `GET /api/rooms` 重拉并先清空旧列表；失败走既有房间列表失败提示，不影响匹配/建房主路径。
- 匹配/建房/进房在途（`busy`）隐藏控件；ack 失败后恢复并可重选。
- 规则弹层仍按当前 store 选择显示；大厅仅保留规则查看入口。
- 大厅左栏恢复为纯玩法卡列表；admin 配置键/默认值/标签与后端均不变。

## 7. 审查记录

- 设计对抗审查（2026-12-21）：阻断 1（玩法页切换后好友房列表按旧 profile 过滤→D4/D7 切换清空并重拉+进房测试）；高 3（可见 admin 文案与 docs 3 处漏改、doc-sync 锚点→D6/§4；`match()` ack 在途窗口→D1/D7 `busy` 门禁+测试；测试假绿/漏测与 fixture→D7/§4 作用域选择器、门禁/在途/房间/规则弹层/源码负向断言/完整规则夹具）；低 2（类名语义/提示长度→D3 `.game__players--exchange`+短文案；门禁统一用解析 `mode` 且限成都四变体→D2；handler 也校验 selectable→D1；store 注释残留不在本片范围）。全部已纳入。

## 8. 完成记录（2026-12-21）

- 提交：`50bd0dd`（spec/plan）→ `955e761`（客户端迁移+测试）→ `24cae5e`（admin/docs 文案同步）→ `bbeffa7`（代码审查修复）→ 本收尾文档提交。
- 代码审查：无 Critical/Important；Minor 4 项已处置（`loadRooms` 请求序号防乱序、自动重拉不清 `game-error`、二次挂载 session 替身、点当前已选项短路/大厅麻将卡名正断言；规则弹层请求已由既有用例覆盖）。
- 验证：定向 client 6 文件/80 项通过；全量 client 163 passed + 2 skipped（2270 passed / 2 skipped），仅既有环境失败 `test/app-endpoint.test.ts`（0 test，`.mjs` SyntaxError）；`vue-tsc --noEmit` 通过；admin static 962 checks + 4 探针通过；`doc-sync` 20 passed + shared lint 通过。
- 已知残留：`CONFIG_CONTROLS` 中隐藏键标签「大厅可选换三张」保留（合并模式行不渲染，属后台内部标签）；room-service 玩家可见错误文案「该变体未开放大厅换三张选项」未改（后端范围，留后续切片）。工作区仅余 `M AGENTS.md`。
