# 山西麻将（麻将第四变体 `sx`）实现计划

> 对应 spec：`docs/superpowers/specs/2026-12-18-shanxi-mahjong-design.md`（v0.2，已过设计对抗审查）
> 规则真源：`docs/games/shanxi-mahjong.md`
> 流程：`docs/dev-process.md`（每个任务 TDD：写失败测试 → 红 → 最小实现 → 绿 → 提交）

## Global Constraints

- 默认 `game.mahjong.sx.enabled=false`（暗上线）；旧玩法/旧客户端/旧会话/旧记录零行为变化。
- xzdd/xlch/tdh 既有引擎分支、配置解析、校验语义不动；sx 独立模块 `packages/shared/src/mahjong/sx/`。
- 单一真源：变体枚举、规则默认值、卡片名、错误文案/指标 reason 均从 protocol 导出；前端不得另抄规则常量。
- 建房覆盖仅 `mode='practice'` 的 sx 好友房；白名单不含 `fanTable`/顶层键；服务端合并校验后写入 4 键 `SxRulesInput` 快照（含 `claimWindowMs`）。
- 所有提交带 `Co-Authored-By: Claude Code <noreply@anthropic.com>`；一个任务一个 commit。
- 验证命令用 `corepack pnpm`（本机 pnpm 不在 PATH）：
  - `corepack pnpm -C packages/protocol test`、`corepack pnpm -C packages/shared test`、
    `corepack pnpm -C packages/game-service test`、`corepack pnpm -C packages/room-service test`、
    `corepack pnpm -C packages/config-service test`、`corepack pnpm -C packages/user-service test`、
    `corepack pnpm -C apps/client test`、`corepack pnpm -C apps/client run lint`；
  - `corepack pnpm verify:admin`；protocol 修改后 `corepack pnpm -C packages/protocol run build`。
- 不要夹带无关重构；工作区结束必须干净（既有 `AGENTS.md` 行尾变更不纳入本次提交）。

## T1 规则文档 + 协议基础（S1）

Files:
- `docs/games/shanxi-mahjong.md`（已完成草案，按实现同步）
- `docs/games/mahjong.md`（§8 总数 137→148、三变体→四变体、默认表加 sx 列、链接）
- `packages/protocol/src/mahjong/variant.ts`、`sx-rules.ts`（新）、`rules.ts`、`actions.ts`、`types.ts`、
  `client-view.ts`、`rule-summary.ts`、`index.ts`
- `packages/protocol/src/config.ts`、`validate.ts`、`views.ts`（`RoomInfo.sxRules?: SxRulesInput` 仅 sx 条件字段）
- `packages/protocol/src/mahjong/{variant,tdh-protocol,sx-rules,rules,client-view,rule-summary}.test.ts`
- `packages/protocol/src/config.test.ts`
- `packages/shared/src/mahjong/rules.ts`（re-export sx）、`packages/shared/src/mahjong/doc-sync.test.ts`

Steps:
1. 写失败测试（红）：
   - `MAHJONG_VARIANTS` 含 `sx`、标签「山西麻将」、`parseMahjongVariant('sx')`。
   - `DEFAULT_SHANXI_RULES` 完整 preset 默认（中性旧字段：`lastFourForcedHu=false`/`exchangeThreeEnabled=false`/`huazhuMode='off'`/`chajiaoEnabled=false`/空旧番表）；
     `DEFAULT_SHANXI_RULES_INPUT` 4 键规范形；`parseMahjongRules({preset:'shanxi'})` 深等默认；未知键/类型/越界/旧预设带 `sx` 拒。
   - `parseSxRules` 默认与各字段边界（**fanTable 单独 0..64：64 接受、65 拒绝**，不复用旧 0..20）；互斥 `baopaiMode='notReadyPaysAll'` 需 `tingMode='required'`；
     `jiangMode='twoFiveEight'` 过滤字牌将（单测在 shared，但 parser 字段正确）。
   - `parseSxRoomOverrides` 拒 `fanTable`/`preset`/`claimWindowMs`/`rulesVersion`/未知键/类型/越界/非对象；嵌套 `gangScores`/`multipliers` 允许子集；
     `mergeSxRules` 嵌套逐键合并、错误 base 拒。
   - `parseMahjongRulesSnapshot` 接受 4 键 shanxi 输入与完整快照，保留 `claimWindowMs`；`toSxRulesInput` 4 键归一。
   - `CONFIG_KEYS` 含 11 个 sx 键且总数 148；`parseConfigValue('game.mahjong.sx.rules')` 错 preset 拒、合法返回值 = 完整 `MahjongRulesConfig`（含 `sx` 与 `claimWindowMs`）；`levels.sx`/规则路由。
   - `MahjongAction` 校验 `declareTing`（带合法 Tile）；`game.play` 载荷；
     `MahjongPlayerView` 校验 `declaredTing`（boolean[4]）与 `declareTingTiles`（allowHonors 34 牌）；
     settlement/revealedHands 允许 `variant='sx'` + 字牌。
   - `RoomInfo` 类型含可选 `sxRules?: SxRulesInput`（运行时字段形状测试）；`assertOptionalMahjongVariant` 错误文案含四变体，同步旧文案精确断言。
   - `mahjongRulesClientView(DEFAULT_SHANXI_RULES)` 含 `sx` 且旧字段仍在；`MAHJONG_SX_RULE_SUMMARY`/`buildMahjongRuleSummary(...,'sx')`/Compact 固定字段。
   - `ClientGameConfig.variants` 类型含 `sx`（编译期）。
2. 实现 protocol：`sx-rules.ts`（类型/默认/解析/互斥/override/merge/toSxRulesInput/assertMahjongRulesVariant）、
   `rules.ts` 分支与中性底、`variant.ts` 加 sx、`actions.ts` 加 `declareTing`、`types.ts` 加 view 字段、`views.ts` `RoomInfo.sxRules?`、
   `client-view.ts` 加 `sx` 深拷贝、`rule-summary.ts` 增静态/动态/compact、`config.ts` 11 键与路由、
   `validate.ts` allowHonors/variant 枚举/新字段/`declareTing` 分支/错误文案生成；
   shared `rules.ts` re-export；更新 `docs/games/mahjong.md` §8 与 doc-sync（148/四变体/四列默认表/sx 文档关键字）。
3. 同步既有精确断言：`tdh-protocol.test.ts` 四值、`variant.test.ts`（含旧错误文案）、`config.test.ts` 148。
4. 验证：`corepack pnpm -C packages/protocol test`、`run lint`、`run build`（类型红阶段以 `run build`/`run lint` 兜底，vitest 不做类型检查）、`corepack pnpm -C packages/shared test`（doc-sync 相关）。
5. Commit：`feat(protocol): 山西麻将变体、规则对象与建房覆盖协议（T1）`。

## T2 纯规则引擎（S2）

Files:
- `packages/shared/src/mahjong/sx/{deck,hu,features,score,claims,session,actions,settle,index}.ts`（新）
- `packages/shared/src/mahjong/{session,actions,claims,ting,settle}.ts`（sx 分派）
- `packages/shared/src/index.ts`（导出 sx）
- tests: `packages/shared/src/mahjong/sx/sx.test.ts`（新，覆盖真值表/性质/自动决策）

Steps:
1. 写失败测试（红）：
   - deck/session：136 张/34 类型×4；4×13+84；庄家首摸后墙 83；`variant='sx'`、`state='play'`、`lackSuit=null`。
   - hu/jiang：标准型含字牌；字牌不成顺；七对/豪华七对/十三幺；`twoFiveEight` 下数牌 2/5/8 将通过、1/3/字牌（南/中）将拒绝；七对/十三幺豁免；龙/一条龙/清一色/字一色/碰碰胡。
   - score fan：最大项/优先级/全 0 回落；附加倍率（自摸/杠上花/抢杠/海底）乘积；items 首项 `牌型×N`；抢杠 items 含 `抢杠胡×N`。
   - score point：点数（数牌 r/字牌 10）；自摸门槛 3 / 点炮门槛 6；自摸倍率；听牌过滤不可达点数张；门槛不满足 `sxCheckHu=false`。
   - 缺门：报听/胡/听牌用候选胡牌张加入后 14 张全牌判断（补回最后缺门张被拒）；字牌不参与。
   - 报听：`declareTing` 合法/未听拒/缺门不满足拒/非 required 拒/重复拒；报听后只能打 `lastDraw.tile`、不能碰/杠、仍可胡；自动决策自动报听（升序首个合法候选）且不会软锁。
   - 响应：无吃；胡>杠>碰；抢杠仅补杠/`allowRobKong`；点炮 `allowDiscardWin`；`allowMultiWin=false` 取已响应 hu 最近者（最近 pass 后次近可胡）；`true` 多响各付一份、来源牌仅移除一次。
   - 支付：自摸；点炮；抢杠包三家；包牌未听 `3×share` / 已听其余三家各付（多响 payer 集合含其他赢家）；`dealerMultiplier` 只乘一次；杠分不乘庄倍率。
   - 杠/流局：明/补/暗杠分值；`lastDraw` 限制；动态阈值 `T=2*(stacks+perGang*gangCount)`；直杠候选/执行、暗/补杠临界 ±1 张；摸牌前流局；摸最后可摸牌后仍可胡（`haiDi`）；`refundGangOnDraw` 每条 gang 至多一次。
   - settle/性质：事件账零和；`burn/chajiao/huazhuSeats` 空；`lackSuits` null×4；`variant='sx'`、`rulesPreset='shanxi'`；随机动作序列牌数守恒（各牌型≤4、总数 136）与零和（固定种子、有限步数/迭代上限，覆盖 claim 超时推进）；自动/超时推进到终局；`isForcedHu` sx false；`finishMahjong` sx 兜底 `win/wallEmpty`；`createMahjongSession` 调 `assertMahjongRulesVariant`（sx+chengdu 拒、xzdd+shanxi 拒）。
   - 分派：所有入口 sx 走 sx；xzdd/xlch/tdh 既有测试全绿。
2. 实现 sx 引擎与分派（按 spec §3/§4.2）；`MahjongPlayer.declaredTing?`；`createMahjongSession` 首行调用 `assertMahjongRulesVariant`。
3. 验证：`corepack pnpm -C packages/shared test`、`run lint`。
4. Commit：`feat(shared): 山西麻将纯规则引擎与变体分派（T2）`。

## T3 game-service 视图/记录（S3）

Files:
- `packages/game-service/src/games/mahjong/{runtime,view,record}.ts`
- tests: `packages/game-service/test/mahjong-sx-view-record.test.ts`（新）、既有测试同步

Steps:
1. 失败测试（红）：
   - runtime.create sx 透传 variant/rules（4 键快照含 `claimWindowMs`）；view `variant='sx'`、`lackSuits` null、`mahjongRules.sx`、outbound 校验含字牌通过。
   - `declaredTing` 全座位输出；`declareTingTiles` 仅当前行动者 play 阶段可报听时输出；报听后不再提供碰/杠候选；`claimsForMe` 胡/杠/碰/过/selfDrawHu；`tingSeats` required 模式未报听座位不出现、报听后出现；`none` 模式按 isTing；`tingTiles/maxFanForMe` 对 sx 输出。
   - record：`hand`/`finalHand` 34 位、`variant='sx'`、`rulesPreset='shanxi'`、结算结果来自 `settleSx`。
   - xzdd/xlch/tdh 既有测试全绿；`runtime.create` 调 `assertMahjongRulesVariant`（sx+chengdu 拒）。
2. 实现 view sx 分支（`claimsForMeSx`、`declaredTing`、`declareTingTiles`、tingSeats/ting 放行）、record handTypes 34、runtime 保持通用并调用规则-变体校验。
3. 验证：`corepack pnpm -C packages/game-service test`（记录既有环境性失败基线）与 `run lint`。
4. Commit：`feat(game-service): 山西麻将视图、候选与 34 位记录（T3）`。

## T4 room-service 建房/快照/匹配（S3）

Files:
- `packages/room-service/src/rooms/{rooms.dto,rooms.controller,rooms.service,rooms.start}.ts`
- `packages/room-service/src/config/config-cache.service.ts`
- `packages/room-service/src/match/match.service.ts`、`gateway/message.router.ts`、`gateway/ws.gateway.ts`（如需要）
- `packages/room-service/src/currency/settle.service.ts`、`metrics/room.metrics.ts`（验证/必要时改 variant 标签与 sx 结算）
- tests: `packages/room-service/test/*` + `helpers/config-cache.stub.ts`

Steps:
1. 失败测试（红）：
   - DTO 透传 `sxRules`（未被 whitelist 剥掉）；`null`/非对象拒绝：DTO 层非对象 400、service 直调 `null`/非对象 `DomainError(BAD_PARAM 10001)`；非 practice/非 sx 带 sxRules ⇒ `DomainError(BAD_PARAM 10001)`（HTTP 400/10001）；同时测 HTTP 层与 service 层矩阵。
   - `RoomsService.create` sx：无覆盖用全局默认（含 `claimWindowMs`）写 meta `sxRules` 4 键 JSON；带覆盖嵌套合并；非法覆盖（`fanTable`/`preset`/`claimWindowMs`/`rulesVersion`/错类型/互斥冲突）拒 `10001`；全局规则非法/缺键回退行为；meta 读写：旧房缺键→省略字段、非 sx 空串→省略字段、非 sx 非空→坏房 null、坏 JSON/错 preset→坏房 null、sx 合法→`parseMahjongRulesSnapshot`+`toSxRulesInput` 归一 4 键；`toRoomInfo` 仅 sx 条件输出 `sxRules` 4 键（非 sx 键集不变）。
   - `RoomsService.join` sx 变体校验与开关文案；匹配 `createGameRoom` sx 快照。
   - `rooms.start` sx 用 `room.sxRules`（后台改全局默认/claimWindowMs 不影响已建房）；缺失回退；`sx_off` fatal；sbr 闸不对 sx；rules 传入 game.start 快照一致。
   - `config-cache`：`mahjongRules('sx')` 缺键 parsed 默认/错 preset 抛；`entryMultiplier('mahjong','sx')` 缺/坏→10 不回退 xzdd；`mahjongSbrGoldEnabled('sx')` false；`mahjongVariantEnabled` 缺键 false。
   - 6 段队列正则含 sx；`match:meta` 读写/指标 label；message.router sx 开关文案；stub 默认仅 xzdd 可玩。
   - `currency/settle.service` `computeMahjongSettlement` sx：退杠/包牌/多响/抽水/截断零和。
2. 实现：DTO/controller/service/meta/start/cache/match/queue；`RoomsService.create`/`rooms.start` 调 `assertMahjongRulesVariant`；同步 `META_FIELDS` 测试（10 字段）与 `rooms-meta.test.ts`/`rooms.service.test.ts` 恰 9→10 字段断言；stub 增加 sx 缺省（`mahjongRules('sx')` 返回 `DEFAULT_SHANXI_RULES`）。
3. 验证：`corepack pnpm -C packages/room-service test`、`run lint`。
4. Commit：`feat(room-service): 山西麻将建房规则快照、匹配队列与开局链（T4）`。

## T5 config-service / user-service（S3）

Files:
- `packages/config-service/src/migrations/1799400000000-MahjongSxConfig.ts`（新）
- `packages/config-service/src/config/client-config.controller.ts`
- `packages/config-service/test/{migration,client-config,admin.controller,platform-config.service}.test.ts`、`helpers/config-probe.ts`
- `packages/user-service/src/rpc/record.rpc.controller.ts` 及测试
- `packages/user-service/src/records/records.service.ts`（检查 variant 通用读侧；如需改动则同步测试）

Steps:
1. 失败测试（红）：
   - 迁移 up：11 键默认（全 false / 10 / 0 / `DEFAULT_SHANXI_RULES_INPUT` / 4 档），`INSERT IGNORE`，version=max(MAX,1)；down 删 11 键；时间戳 1799400000000 不撞号；检查 `migration.test.ts` 是否有迁移总数/最新时间戳/固定列表断言并同步。
   - `/api/config`：`variants.sx` 完整对称形状；顶层 23 键不变；缺键 fail-safe（enabled false/倍率 10/规则不下发）；sx 规则错 preset 不下发；不泄漏内部键（148 键断言）。
   - config-probe/seed 夹具含 sx 11 键；准确计数 148（admin.controller 等）。
   - client-config variants 键序变为 `['xzdd','xlch','tdh','sx']`；entryMultiplier sx 自己键缺/坏回 10。
   - user-service：接受 `sx`+34 位、拒 `sx`+27 位、拒非法 variant；记录写入 `variant='sx'`；错误文案含 sx；核对 `records.service.ts` 读取面 `isMahjongVariant` 通用无需额外分支（若需则补测试）。
2. 实现迁移、client-config sx、fixtures/counts、user-service variant 校验。
3. 验证：`corepack pnpm -C packages/config-service test`、`corepack pnpm -C packages/user-service test`、`run lint`。
4. Commit：`feat(config,user): 山西麻将配置迁移、配置下发与记录校验（T5）`。

## T6 admin（S4）

Files:
- `admin/app.js`、`admin/index.html`、`scripts/verify-admin-static.mjs`

Steps:
1. 先跑 `corepack pnpm verify:admin` 记录当前通过基线；更新静态计数前先写/改断言（红）。
2. 实现：
   - `CONFIG_IA` 加 `mahjong-sx` 域/三页签；`CONFIG_NOTES` 11 条；`GAME_SWITCH_DEFAULTS` sx.enabled false；`CONFIG_CONTROLS` 9 键；`STRUCT_KEYS`/`STRUCT_META` 加 sx levels/rules；`CFG_NAV` 加叶；`buildStructCard` levels 分支加 sx、`sx.rules` 走 `buildSxRulesJsonEditor`（JSON textarea，非法 JSON 行内错误，保存走 saveRow）；`admin/index.html` 左树/镜像清单。
   - `scripts/verify-admin-static.mjs`：148/132/132/132/119/13/67/50；域列表/循环/notes 清单/STRUCT_KEYS/CFG_NAV/GAME_SWITCH_DEFAULTS/buildStructCard levels/新增 sx 断言；主备注三变体→四变体。
3. 验证：`corepack pnpm verify:admin`、`node scripts/admin-mahjong-rules-form-probe.mjs`、`node scripts/admin-tdh-rules-form-probe.mjs`（如现有探针硬编码旧计数/文案则同步；注意 verify 现有断言 `putConfigKey(rulesKey)` 恰 3 处与不得出现 `function buildRulesJsonEditor`，新函数命名 `buildSxRulesJsonEditor` 且不新增第 4 处 `putConfigKey(rulesKey)`）、`corepack pnpm -C packages/config-service test`。
4. Commit：`feat(admin): 山西麻将后台配置域与 JSON 规则编辑（T6）`。

## T7 客户端（S4）

Files:
- `apps/client/src/gameModes.ts`、`net/rest.ts`、`stores/game.ts`、`composables/useClientConfig.ts`（如需）
- `pages/{game/game,lobby/lobby,history/history}.vue`、`components/table/mahjong/{MahjongBoard,MahjongPlayActions}.vue`、`components/MahjongSettlement.vue`
- tests: `apps/client/test/*`（新增 `mahjong-sx-client.test.ts` + 更新精确夹具）

Steps:
1. 失败测试（红）：
   - `GAME_MODES` 新增第四张麻将卡（名称/变体/描述）；`modeKeyOf`/`findModeByKey`/卡数量/`gamePlayable`/`variantPlayable('sx')`。
   - lobby 规则弹层 sx 静态/动态摘要；store 归一化 sx rules。
   - game 页：sx 时好友房显示 `game__sx-rules` 表单且 `createRoom` 载荷带 `sxRules`（只含表单字段，不含 fanTable/claimWindowMs）；xzdd/xlch 载荷精确断言保持无 sxRules；表单关闭报听时 baopai 被禁用/清空；表单默认来自全局规则视图/静态默认。
   - 牌桌：`declaredTing` 徽标；`declareTingTiles` 渲染报听按钮（slot1、`data-slot="ting"`，无胡时；未选中合法报听牌时 disabled；选中后提交 `declareTing`）；已报听 `drawOnly`（`lastDrawIndex` 条件 `huedXlch || isSxMyDeclared`）只能打摸牌；statusText sx 胡牌/流局；规则摘要/compact。
   - 结算：sx 标题/胡牌/流局/流局退杠/items/表头「牌型/点数」/`hu.fan` 不拼番/兜底文案「得分」/rulesSummary 映射 shanxi→山西麻将不显示原始英文；历史：xzdd 保持「四川麻将」、xlch/tdh/sx 用变体标签、sx 无「未定缺」（显示 `—`）、sx `fan` 显示「分」不标番。
   - 精确夹具同步清单：`game-modes-variants.test.ts`（六卡/四麻将卡/名称数组/GameModeKey 联合）、`lobby-modes.test.ts`（卡名/介绍/标题）、`game-store-variant.test.ts`（variants fixtures）、`game-page-variant.test.ts`（建房/变体载荷；sx 新增 `sxRules` 载荷用例、xzdd/xlch 不带）、`mahjong-board.test.ts`（statusText/牌桌）、`history-mahjong.test.ts`（标签/未定缺/番单位）、`client-config-shared.test.ts`（variants.sx 归一）。
2. 实现客户端各点；`rest.createRoom` 类型加 `sxRules`。
3. 验证：`corepack pnpm -C apps/client test`、`run lint`（vue-tsc）。
4. Commit：`feat(client): 山西麻将大厅卡、建房规则表单与牌桌报听（T7）`。

## T8 conformance + 全量验证 + 代码审查（S5）

Files:
- `tools/conformance/src/lib/mahjong-driver.ts`、`tools/conformance/src/run.ts`、`tools/conformance/src/slices/slice-41-mahjong-sx.ts`（新）
- 既有 slice/测试：`slice-07.2-hardening.ts`（ROOM_META_FIELDS 加 `sxRules`→10 字段）、`slice-39-mahjong-parallel-config.ts`（beforeCount/upKeys = CONFIG_KEYS.length 148、down 后 138、文案 137→148/127→138；保留 xzdd/xlch 23 键迁移作用域常量并注释 sx 11 键不被旧迁移删除）、`slice-38-mahjong-xlch.ts`、`slice-40-mahjong-tdh.ts`、`slice-36-mahjong.ts` 中精确计数/variants 键集同步

Steps:
1. driver 变体类型/发键/动作支持 sx（`declareTing` 若规则启用）；新增 slice-41 最小链路（开 sx 配置 → 4 人匹配 → 开局视图（136 牌/84→83/规则快照）→ 驱动到终局 → 结算 variant=sx 零和 → 配置还原；固定种子/claim 超时推进避免偶发超时）；`run.ts` 注册。
2. 同步既有 conformance 计数/键集与测试（slice-07.2 10 字段、slice-39 148/138、slice-38/40/36 variants 键集与计数）。
3. 验证：`corepack pnpm -C tools/conformance run build`、`test`、`lint`；若本机无 Docker，在报告登记真栈未跑原因。
4. 全量：各包 test + lint、`verify:admin`、`git status` 干净。
5. 独立代码审查（代码审查 skill/子代理审 BASE..HEAD 对照 spec/plan），修复 Critical/Important 并补测试、提交审查修复。
6. 最终报告：变更、验证证据、提交 SHA、未跑真栈/环境性失败说明。

## 验证备注

- 基线：protocol 421 用例全绿；shared 608 全绿；game-service 基线存在 2 个环境性失败（测试超时/端口类，与本次无关；改动相关用例必须全绿）——最终报告如实记录。
- 机械闸：protocol 键数 148；admin 精确计数；doc-sync；config fixtures；client 精确键/卡数；room meta 10 字段（`slice-07.2` 同步）。

## 计划审查记录

### 第 1 轮：计划对抗审查（2026-12-18，独立 reviewer）

| 级别 | 发现 | 处置 |
|---|---|---|
| 阻断-1 | 房间 meta 第 10 字段会破坏 conformance `slice-07.2-hardening` 精确 9 字段断言 | T4/T8 明确同步 `ROOM_META_FIELDS` 加 `sxRules`（10 字段）与 `rooms-meta`/`rooms.service` 断言 |
| 阻断-2 | `RoomInfo.sxRules` 缺 protocol `views.ts` 类型落点 | T1 Files/Steps 加入 `packages/protocol/src/views.ts` 与类型/字段测试 |
| 阻断-3 | `RoomMeta.sxRules` 4 键类型与 `parseMahjongRulesSnapshot` 完整返回形状冲突 | T4 明确 `readMeta` 先 `parseMahjongRulesSnapshot` 校验再 `toSxRulesInput` 归一 4 键；`toRoomInfo` 输出 4 键；补 `toEqual` 键集断言 |
| 高-1 | slice-39 漏 127/down 计数与迁移夹具/新迁移执行顺序 | T8 明确 beforeCount/upKeys 148、down 138，保留旧迁移 23 键作用域并注释 sx 11 键不受影响；同步 slice-36/38/40 精确计数 |
| 高-2 | `assertMahjongRulesVariant` 无调用点 | T2/T3/T4 明确在 `createMahjongSession`/`runtime.create`/建房/开局调用并补正反例测试 |
| 高-3 | `sxRules` 错误码与校验层未定 | T4 写死：DTO 非对象 400、service `null`/非对象/非 practice/非 sx/非法覆盖统一 `DomainError(BAD_PARAM 10001)`，补 HTTP+service 双层矩阵 |
| 高-4 | 客户端精确夹具/结算历史「番」硬编码遗漏 | T7 逐项列出测试文件与文案/单位/表头目标；`MahjongPlayActions` 定义 `data-slot="ting"`、仅选中合法牌可用；`MahjongBoard` 明确 `drawOnly`/`playActionsVisible` 条件 |
| 高-5 | fanTable 0..64 与旧 0..20 混淆；overrides 漏拒 `rulesVersion` | T1 明确独立 0..64 校验（64/65 边界）与 `rulesVersion` 拒绝断言 |
| 高-6 | `readMeta` 空串/缺失/非 sx 非空/省略键语义未清 | T4 写死五组读侧测试（旧房缺键、非 sx 空串、非 sx 非空、坏 JSON、错 preset）与省略键语义 |
| 低-1..11 | 编译期红/旧错误文案、T4/T5 漏文件、迁移测试、verify 额外断言、历史兼容口径、drawOnly 落点、conformance 脚本、性质测试规模、parseConfigValue 返回形状 | 均已在 T1/T2/T4/T5/T6/T7/T8 对应步骤明确 |

**结论**：所有阻断与高优先级项已处置；修订后计划可执行，进入 TDD 实现。

