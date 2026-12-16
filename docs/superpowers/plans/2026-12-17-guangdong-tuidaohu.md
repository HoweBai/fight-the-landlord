# 广东推倒胡（麻将第三变体 `tdh`）实现计划

> 对应 spec：`docs/superpowers/specs/2026-12-17-guangdong-tuidaohu-design.md`
> 规则真源：`docs/games/guangdong-tuidaohu.md`（第一步落盘，后由测试锁定）
> 流程：`docs/dev-process.md`（每个任务 TDD：写失败测试 → 红 → 最小实现 → 绿 → 提交）

## Global Constraints

- 默认 `game.mahjong.tdh.enabled=false`；旧玩法/旧客户端/旧会话/旧记录零行为变化。
- 四川麻将 27 位手牌编码/108 张牌/所有既有判定路径不改语义；tdh 使用 34 位编码与 136 张牌。
- 所有改动带 `Co-Authored-By: Claude Code <noreply@anthropic.com>`；一个任务一个 commit。
- 不改变既有 xzdd/xlch 配置解析/规则表单门禁；不新增图片素材（字牌用文字渲染）。
- 不引入新的第二真源：variant 枚举、规则默认值、卡片名、错误文案/指标 reason 均从单一模块导出。
- 验证命令（npm 代替 pnpm）：`npm -C packages/<pkg> test`、`npm -C packages/<pkg> run lint`、
  `node scripts/verify-admin-static.mjs`、`node scripts/admin-mahjong-rules-form-probe.mjs`、
  `node scripts/admin-config-tabs-probe.mjs`；protocol 修改后先 `npm -C packages/protocol run build`。

## T1 规则文档 + 协议基础（S1）

Files:
- `docs/games/guangdong-tuidaohu.md`（新，规则唯一真源）
- `docs/games/mahjong.md`（§8 总数 137 / 三变体说明 / 链接 tdh 文档）
- `packages/protocol/src/mahjong/variant.ts`、`tile.ts`、`tdh-rules.ts`（新）、`rules.ts`、`index.ts`
- `packages/protocol/src/mahjong/actions.ts`、`types.ts`、`client-view.ts`、`rule-summary.ts`
- `packages/protocol/src/config.ts`、`validate.ts`（包根，不是 mahjong/validate.ts）、`messages.ts`、`packages/shared/src/mahjong/session.ts`（`endReason` 联合）
- `packages/protocol/src/mahjong/types.ts`：`MahjongMeldKind` 加 `chi`、`MahjongMeldView.claimedTile?`、`MahjongClaimOption.tiles?`
- tests: `packages/protocol/src/mahjong/variant.test.ts`、`rules.test.ts`（新/扩展）、`tile.test.ts`（新）、`client-view.test.ts`、`rule-summary.test.ts`、`packages/protocol/src/config.test.ts`、`validate`/`mahjong.test.ts`、`legacy-compat.test.ts`、`packages/shared/src/mahjong/doc-sync.test.ts`

Steps:
1. 写规则文档（136 张、不能吃/可配、自摸+抢杠、倍数表、杠分、流局、轻开关默认值、不做清单）。
2. 写失败测试（红）：
   - `MAHJONG_VARIANTS` 含 `tdh`；`parseMahjongVariant('tdh')='tdh'`；`isMahjongVariant('tdh')=true`。
   - `isTile` 接受风/箭且拒绝越界；`tileType` 0..33 稳定；`encodeMahjongHand(tiles,'tdh')` 34 位与
     `decodeMahjongHand(...,'tdh')` 往返；默认仍 27 位（旧测试不改断言）。
   - `parseMahjongRules({preset:'tuidaohu'})` 深等 `DEFAULT_TUIDAOHU_RULES`；缺省/越界/未知键/类型错/旧预设带 `tdh` 均抛 `ProtocolError`；`tdh` 各字段边界。
   - `CONFIG_KEYS` 含 11 个 tdh 键且总数 137；`parseConfigValue` 路由 `game.mahjong.tdh.rules`/`game.levels.mahjong.tdh`。
   - `validateClientMessage('game.play', {mahjong:{type:'claim',claim:'chi',tiles:[...]}})` 合法/非法；`game.finished`/settlement `endReason='win'` 合法。
   - `mahjongRulesClientView(DEFAULT_TUIDAOHU_RULES)` 含 `tdh`；`MAHJONG_TDH_RULE_SUMMARY` 关键文案。
3. 实现协议类型/校验/defaults；`MAHJONG_SICHUAN_TILE_TYPES=27`、`MAHJONG_TILE_TYPES_ALL=34`、
   `TILE_SUIT_NAMES`/`tileLabel`/`isSichuanTile`；`MahjongMeldKind`+`chi`、`claimedTile?`、`responses[].tiles?`；
   `endReason` 加 `'win'`、`refund.reason` 加 `'drawRefund'`；`ClientGameConfig.variants.tdh?`；
   `docs/games/mahjong.md` §8 总数与三变体说明；`doc-sync.test.ts` 更新并新增 tdh 文档关键口径锁定。
4. 验证：`npm -C packages/protocol test`、`npm -C packages/protocol run lint`、`npm -C packages/protocol run build`。
5. Commit：`feat(protocol): 推倒胡变体、136 牌协议与规则配置（T1）`。

## T2 纯规则引擎（S2）

Files:
- `packages/shared/src/mahjong/tdh/{deck,hu,features,score,claims,actions,settle,index}.ts`（新）
- `packages/shared/src/mahjong/meld.ts`（新增 `makeChi`；不改既有四函数）
- `packages/shared/src/mahjong/{session,actions,claims,ting,settle}.ts`（variant 分派）
- `packages/shared/src/index.ts`（导出 tdh 必要函数）
- tests: `packages/shared/src/mahjong/tdh/*.test.ts`（新）

Steps:
1. 写失败真值表测试（红）：
   - deck：136 张/34 类型×4/发 4×13+84；tdh session 初始 `state='play'`、庄家 14 张、`wall.length=83`。
   - hu/score：标准型含字牌、字牌不能成顺子、七对/豪华七对/清七对/十三幺、混一色/清一色/字一色/混碰/清碰/
     混幺九/清幺九/小三元/大三元/小四喜/大四喜、最大倍数与并列优先级、全 0 回落 1、附加倍率相乘。
   - actions/claims：出牌→无响应→下家摸牌；碰/杠/吃（allowChi 开关、仅下家、多方案校验）；暗杠/补杠/抢杠
     （allowRobKong 开关；被抢者包三家支付且不产生补杠分）；点炮（allowDiscardWin 默认关/开）、一炮多响
     （allowMultiWin 关时取最近座位）、自摸、杠上开花/杠上炮、海底（wall<=drawWallLeft）。
   - gangScores：明 3/补 1/暗 2（可配、0 不计分）；流局 drawWallLeft 触发时机、refundGangOnDraw 生成/不生成
     `refund` 且不重复；`autoAction`/`timeoutMahjong` 自摸/弃牌/响应过不软锁。
   - settle：事件账零和、`scoreChanges`、`fanDetails`、`revealedHands`、`liuju`/`endReason='win'|'wallEmpty'`，
     `variant='tdh'`；xzdd/xlch 既有测试全绿。
   - 分派：`createMahjongSession/applyMahjongAction/autoAction/timeoutMahjong/checkHu/canPeng/canGangFromDiscard/claimCandidates/tingResult/settleMahjong/finishMahjong` 对 tdh 走 tdh 模块。
2. 实现 tdh 模块（按 spec §4.2、§3.2 常量/公式）与分派；更新 `cloneSession`/`finishMahjong` 兼容。
3. 验证：`npm -C packages/shared test`、`npm -C packages/shared run lint`（确保 592+ 既有全绿）。
4. Commit：`feat(shared): 广东推倒胡纯规则引擎与变体分派（T2）`。

## T3 game-service 视图/记录（S3）

Files: `packages/game-service/src/games/mahjong/{runtime,view,record}.ts`；tests 新增 `packages/game-service/test/mahjong-tdh-view-record.test.ts`。
Steps:
1. 失败测试：tdh runtime.create 透传 variant/rules；view `variant/lackSuits null/mahjongRules.tdh/claimsForMe(自摸/暗杠/补杠/吃/碰/杠/胡)/tingTiles/lastDrawTile`；
   record 34 位手牌、variant、endReason/liuju 取 settle；xzdd/xlch 既有测试全绿。
2. 实现 view tdh 分支（含 chi option、huInfo fan、revealedHands）、record `encodeMahjongHand(..., variant)`、runtime 规则解析。
3. 验证：`npm -C packages/game-service test`、`npm -C packages/game-service run lint`。
4. Commit：`feat(game-service): 推倒胡视图、动作候选与 34 位记录（T3）`。

## T4 room-service 变体通用化（S3）

Files: `packages/room-service/src/config/config-cache.service.ts`、`match/match.service.ts`、
`gateway/message.router.ts`、`rooms/{rooms.service,rooms.start,rooms.controller}.ts`、`metrics/room.metrics.ts`；
tests `packages/room-service/test/*` + `helpers/config-cache.stub.ts`。
Steps:
1. 失败测试：6 段 `match:queue:random:mahjong:tdh:4:15:global` 解析/生成与 xzdd 5 段并存；`match:meta` 写/读 tdh（`readMeta` 仅认 `isMahjongVariant` 且仅麻将票）；指标 variant 标签 tdh；
   关闸文本 `广东推倒胡暂未开放` 与 reason `tdh_off`（match/WS/REST/start 四入口）；`rooms.start` tdh 不触发 sbr 闸且 rules 取 tdh；
   `configCache.mahjongVariantEnabled('tdh')` 缺键 false；`entryMultiplier` tdh 缺键回落 xzdd；stub 默认仅 xzdd 可玩。
2. 实现通用化（非默认变体 = 6 段/meta；helper 映射文案/reason；`v !== 'xzdd'` 处全改；tdh rules 读取；stub 更新）。
3. 验证：`npm -C packages/room-service test`、`npm -C packages/room-service run lint`。
4. Commit：`feat(room-service): 麻将第三变体 tdh 队列/房间/开关接线（T4）`。

## T5 config-service、迁移与 admin（S3）

Files: `packages/config-service/src/migrations/1799200000000-MahjongTdhConfig.ts`（新）、
`packages/config-service/src/config/client-config.controller.ts`；tests：`migration.test.ts`、`platform-config.service.test.ts`、
`admin.controller.test.ts`、`client-config.test.ts`、`helpers/config-probe.ts`；
`admin/app.js`、`admin/index.html`、`scripts/verify-admin-static.mjs`（必要 probe 断言）。
Steps:
1. 失败测试：迁移 up 种 11 键/down 删 11 键；`/api/config` `variants.tdh` 形状（enabled 与总闸合成、缺键 false、tdh 倍率读自己键/缺键坏值回落 10 不回退 xzdd、规则视图）；
   config-service 精确计数 126→137/125→136；admin 静态闸（126→137、110→121、notes 121、controls 101→110、STRUCT 9→11、BOOL 53→60、number 46→48、组名/域/ID/默认值/「两变体」文案）；`admin-config-tabs-probe` 与 `admin-mahjong-rules-form-probe` 断言复核。
2. 实现迁移、控制器、admin IA/notes/controls/defaults/nav/index.html、verify 脚本同步。
3. 验证：`npm -C packages/config-service test`、`npm -C packages/config-service run lint`、`node scripts/verify-admin-static.mjs`、
   `node scripts/admin-mahjong-rules-form-probe.mjs`、`node scripts/admin-config-tabs-probe.mjs`。
4. Commit：`feat(config): 推倒胡变体配置种子、下发与后台配置面（T5）`。

## T6 user-service 记录（S3）

Files: `packages/user-service/src/migrations/1799300000000-MahjongTdhHandWidth.ts`（新）、
`packages/user-service/src/rpc/record.rpc.controller.ts`、测试 `user-service/test/*`。
Steps:
1. 失败测试：迁移 up 改 `hand/final_hand varchar(34)`、down 回 27；`invalidMahjongReason` 接受 `variant='tdh'` + 34 位手牌，
   拒 27 位 tdh、拒非法 variant；persistMahjong 写 variant='tdh' 与 34 位手牌；旧 xzdd/xlch 27 位仍通过。
2. 实现迁移与校验。
3. 验证：`npm -C packages/user-service test`、`npm -C packages/user-service run lint`。
4. Commit：`feat(user-service): 推倒胡记录 variant 与 34 位手牌列（T6）`。

## T7 客户端（S4）

Files: `apps/client/src/gameModes.ts`、`stores/game.ts`、`pages/game/game.vue`、`composables/useGameSession.ts`、
`composables/useClientConfig.ts`、`pages/lobby/lobby.vue`、`pages/history/history.vue`、
`components/table/mahjong/{MahjongTile,MahjongBoard,MahjongDecisionTray,MahjongMeld,MahjongPlayActions,MahjongSeatCallout}.vue`、
`components/MahjongSettlement.vue`、`game/{mahjong-keys,mahjong-claims}.ts`；tests：新增 `tdh` 用例并更新三卡/三变体夹具断言。
Steps:
1. 失败测试：`GAME_MODES` 三张麻将卡（`mahjong:tdh`/名称/文案=静态 summary）；`gamePlayable` 在仅 tdh 可玩时为真；
   `variantField/resolveJoinVariant/joinMatchedRoom` 对 tdh 带 variant、xzdd 省略；规则摘要 `buildMahjongRuleSummary(rules,'tdh')`；
   `MahjongTile` 字牌渲染文字/无障碍 label；board `tileLabelOf` 两处字牌、chi 提交 `tiles`、`claimsSignature` 区分 chi 方案、
   `claimedTile` 隐藏弃牌；`MahjongMeld` chi 渲染、`mahjong-keys` kind chi/tileType 0..33；
   settlement `win`/`wallEmpty` 文案与 drawRefund 行；history 标签 `广东推倒胡`；既有 xzdd/xlch 测试全绿。
2. 实现各组件/门控与夹具更新。
3. 验证：`npm -C apps/client test`、`npm -C apps/client run lint`。
4. Commit：`feat(client): 广东推倒胡卡片、字牌渲染、吃牌与结算文案（T7）`。

## T8 conformance、文档与全量验证（S5）

Files: `tools/conformance/src/lib/mahjong-driver.ts`、`tools/conformance/src/slices/slice-40-mahjong-tdh.ts`（新）、
`tools/conformance/src/run.ts`、`tools/conformance/src/slices/slice-36-mahjong.ts`、`slice-38/39`（键集/变体集合最小同步）、
`docs/client-protocol.md` 等。
Steps:
1. 更新 driver：`variant` 类型 `MahjongVariant`、非 xzdd 发键、重连 join 对非默认 variant 带键；新增 slice-40（好友房/配置/记录/关闸；本地编译 + 纯函数/driver 单测，真栈如无 Docker 记录未跑）。
2. 同步现有 slice 的 137 键与三变体断言（`slice-38` 的 22 键快照清单改为显式键集/33 键；`slice-39` VARIANTS 与测试循环同步）；更新 `docs/client-protocol.md` 的变体/chi/endReason 说明。
3. 全量验证：`npm -C packages/protocol test && npm -C packages/shared test && npm -C packages/game-service test && npm -C packages/room-service test && npm -C packages/config-service test && npm -C packages/user-service test && npm -C apps/client test`、各包 lint、`node scripts/verify-admin-static.mjs`、`node scripts/admin-mahjong-rules-form-probe.mjs`、`node scripts/admin-config-tabs-probe.mjs`。
4. 代码审查（独立 reviewer）→ 修复 Critical/Important → 补测 → 复跑；回填 spec §9 审查记录与交付报告。
5. Commit：`test(conformance): 推倒胡切片与门禁同步（T8）` + 审查修复 commits。
