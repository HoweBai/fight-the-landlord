# 麻将「换三张」选择 UI 迁移玩法页 实现计划

> 日期：2026-12-21 ｜ spec：`docs/superpowers/specs/2026-12-21-mahjong-exchange-ui-game-page-design.md`
> 基线：`dev` @ `143a44b`（不提交既有 `AGENTS.md`）

## Global Constraints

- 仅改 `apps/client/src/pages/lobby/lobby.vue`、`apps/client/src/pages/game/game.vue`、client 测试、`admin/app.js`（文案）、`docs/games/mahjong.md` 与 doc-sync（如需）；不改 protocol/config-service/room-service/game-service/store 语义/配置键/默认值/CONFIG_CONTROLS 标签/后端。
- 文案保留 `换三张模式`、`换三张大厅选项`（doc-sync 锚点）、`exchangeThreeSelectable`。
- TDD：先写失败测试 → 红 → 最小实现 → 绿；提交带 `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。

---

### Task 1: 大厅移除 + 玩法页换三张分段控件 + 好友房刷新/在途门禁

**Files:** `apps/client/src/pages/game/game.vue`、`apps/client/src/pages/lobby/lobby.vue`、`apps/client/test/lobby-modes.test.ts`、`apps/client/test/game-mahjong-exchange-ui.test.ts`（新）。

1. **写失败测试**：
   - `lobby-modes.test.ts`：替换旧「成都麻将卡内换三张选项…」用例为负向用例（selectable=true 时大厅 `.lobby__exchange` 不存在、玩法卡正常渲染）；在源码扫描中补断言 lobby.vue 不含 `lobby__exchange`/`setMahjongExchangeThree`/`selectExchange`。
   - 新 `game-mahjong-exchange-ui.test.ts`（脚手架：pinia/uni-stub/FakeSocket 保存 socket 引用/stateful fetch 路由 `/config`（返回含 variants 与 mahjongRulesByVariant 的完整配置）、`/card-counter/status`、`GET /rooms`、`POST /rooms/:code/join`；fixture 用 `mahjongRulesClientView(DEFAULT_CHENGDU_RULES)`（exchangeThreeEnabled=true）放入变体 rules 与顶层 `mahjongRulesByVariant`，xzdd/xlch/xzdd_hz 各自配置完整，含 `freeRoomEnabled/friendRoomEnabled/baseScoreLevels/supportedPlayerCounts:[4]`）：
     - 麻将 xzdd selectable=true：`.game__exchange` 作用域内存在、role=group/aria-label=换三张、标签「换三张」、选项「开」「关」、复用 `.game__players` 类、初始 active 开/aria-pressed true、hint 开；点 `.game__exchange` 内「关」→ store selection false、`activeMahjongProfileId='xzdd_exchange_off'`、active/aria/hint 更新；`.game__match .game__player-option` 不存在。
     - selectable=false 不渲染；负向用例先断言 store getter 为 true 作正对照：非麻将（pdk/ddz，xzdd 残留 selectable=true）不渲染、sx/tdh 异常配置 selectable=true 也不渲染。
     - 匹配 `setMatching(true)` 隐藏、`setMatching(false)` 恢复（不点取消匹配）；在途 busy：点击开始游戏后 FakeSocket 未 ack 前控件隐藏、请求 payload 已带当前 `profileId`；`ack(null,{code:10001})` 后 `flushPromises` 恢复可见且选择保留。
     - xlch 独立：xlch selectable=true，切到 xlch 显示并写 `xlch_exchange_on/off`；xzdd 不显示；xzdd_hz 亦渲染（防仅 xzdd/xlch 误写）。
     - 规则弹层：先开（文本含 `换三张：开`）→ 在页面切关 → 点 `.game__rule-open`（路由 `/config` 返回合法配置并断言请求）→ `.game__rule-body` 含 `换三张：关`（非 `换三张：开`）。
     - 好友房混合 profile 列表：两次 `GET /api/rooms` 返回同一份静态混合列表（on/off/base + 旧缺 profile 房），客户端按当前 profile 过滤；初始只剩 on；切到关后先 `flushPromises`，断言触发第二次 GET、列表只剩 off、旧 on 房消失；打开好友房点击列表项，REST/WS 带该房 `profileId`。
   - 跑红：`npm -C apps/client test -- test/game-mahjong-exchange-ui.test.ts test/lobby-modes.test.ts` 失败。

2. **实现**：
   - `lobby.vue`：删除 `exchangeSelectableOf/exchangeSelectedOf/selectExchange`、模板 `.lobby__exchange` 块、CSS `.lobby__exchange*`。
   - `game.vue`：
     - import `optionMahjongProfile`；computed `exchangeVariant`（`mode.value.id===mahjong` 且 `optionMahjongProfile(variant,true)!==null`）、`mahjongExchangeSelectable`、`mahjongExchangeSelected`、`mahjongExchangeHint`（短文案）；
     - `setMahjongExchange(on)`：`matching || busy || !mahjongExchangeSelectable || mahjongExchangeSelected === on` 忽略；写 store 后 `rooms.value = []` 并 `void loadRooms()`；
     - 模板在人数控件后、`.game__match` 前插入 `view.game__players.game__players--exchange.game__exchange` 分段块（`role="group" aria-label="换三张"`，标签/开/关按钮**显式实参** `@click="setMahjongExchange(true/false)"`/aria-pressed/active 类/hint）；`.game__players` 样式注释补充人数/换三张共用。
   - `lobby-modes.test.ts` 源码负向断言用 `stripComments` 视图扫 `lobby__exchange`/`selectExchange`/`setMahjongExchangeThree`/`exchangeSelectableOf`/`exchangeSelectedOf`。
   - 跑绿并提交 `feat(client): 麻将换三张选择改为玩法页分段控件`（带 attribution）。

### Task 2: 文案同步 + 验证/审查

1. `admin/app.js`：`buildExchangeThreeModeRow` 可见 note 全部 3 处「大厅…」、4 条 rules 备注、4 条 selectable 备注的 `作用` 与 `注意` 两行中的「大厅…」改为「玩法页开始游戏前…」；不改 CONFIG_CONTROLS 标签/键/默认值（标签「大厅可选换三张」保留为已知残留）。
2. `docs/games/mahjong.md` §8 三处（195/197/271）改述为玩法页开始游戏前；保留 195 行标题 `换三张大厅选项`、`换三张模式`/`exchangeThreeSelectable` 与 272 行「大厅可见条件」锚点；doc-sync 如需断言更新。
3. 验证：定向 client 测试（新文件 + lobby-modes + game-player-count-ui + game-rule-dialog + mahjong-exchange-option + game-page-variant）、`npm -C apps/client run lint`、`node scripts/verify-admin-static.mjs`、4 admin 探针、`npm -C packages/shared test -- src/mahjong/doc-sync.test.ts` + shared lint；按需全量 client 测试（区分既有 app-endpoint 环境失败）。
4. 独立 subagent 代码审查 `143a44b..HEAD`（Critical/Important 必修+补测）；更新 spec/plan 完成记录与 deviation-ledger（如涉及计数锚点跑 `node scripts/ledger-counts.mjs`）；提交文档；推 `dev`（测试服部署待用户确认或按需）。

## 计划审查记录

- 独立对抗审查（2026-12-21）：阻断 0；高 2（测试脚手架/fixture 与 `/config` 路由及 rooms 静态混合列表/ack 码等可执行性细节→§1 测试与实现细化；admin 文案同步遗漏 selectable `作用` 行与 mode note 3 处→Task 2.1）；低 6（按钮显式实参→§1.2；测试作用域/正对照/xzdd_hz/规则弹层先开后关→§1.1；源码负向用 stripComments 扫全 helper→§1；同值点击短路避免多余重拉→§1.2；后端错误文案「大厅换三张选项」属后端范围登记边界、docs 保留 272 行锚点→Task 2.2/边界；ledger 计数脚本与计划审查记录→Task 2.4；rematch 路径不受影响可低成本补测）。已全部纳入。

## 完成记录（2026-12-21）

- 提交：`50bd0dd`（spec/plan）、`955e761`（客户端迁移+测试）、`24cae5e`（admin/docs 文案）、`bbeffa7`（代码审查 Minor 修复）、本收尾文档提交。
- 代码审查：无 Critical/Important；Minor 4 项已修复/补测（`loadRooms` 序号守卫、keepGameError、测试 session 复用与同值短路/大厅卡名断言）。
- 验证：定向 client 6 文件/80 项通过；全量 client 163 passed + 2 skipped（2270 passed / 2 skipped）+ 既有 `app-endpoint` 环境失败；`vue-tsc` 通过；admin static 962 + 4 探针通过；doc-sync 20 + shared lint 通过。
- 工作区仅余 `M AGENTS.md`；未推送/部署（待用户确认）。
