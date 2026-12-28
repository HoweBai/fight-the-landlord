# 好友房自定义规则实现计划

- 日期：2026-12-22
- 设计：`docs/superpowers/specs/2026-12-22-friend-room-custom-rules-design.md`
- 基线：`dev` @ `b7d72e4`（工作区既有 `AGENTS.md` 修改不触碰）
- 目标：除山西麻将外，跑得快 / 广东推倒胡 / 成都四变体 / 斗地主（3、2 人）好友房创建时可指定规则，
  服务端合并全局默认并冻结房间快照，开局/视图/结算按快照运行；换三张进好友房规则表单。

## Global Constraints

- 每个任务按 TDD：先写失败测试 → 跑红 → 最小实现 → 跑绿 → 提交（带
  `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`）。
- 不新增配置键、不做数据库迁移、不改 admin 静态计数。
- 挂起键名 `rules` 是禁出站键；房间/视图/客户端载荷只用 `pdkRules` / `mahjongRules` / `ddzRules` / `sxRules`。
- 不改匹配/金币场语义；无规则覆盖的旧路径行为逐字不变（麻将 `profileId` 仍服务匹配/旧房）。
- 山西麻将 `sxRules` 协议/存储/表单保持原样。
- 不触碰既有 `AGENTS.md` 未提交修改。
- 回归命令：
  - `pnpm -C packages/protocol test`（必要时先 `build`）
  - `pnpm -C packages/shared test`
  - `pnpm -C packages/room-service test`
  - `pnpm -C packages/game-service test`
  - `pnpm -C packages/config-service test`
  - `pnpm -C apps/client test`
  - 受影响包 lint：`pnpm -C packages/<pkg> run lint`、`pnpm -C apps/client run lint`

## Task 1 — protocol：规则契约、解析/合并、客户端视图扩展

**Files**
- `packages/protocol/src/pdk/rules.ts`
- `packages/protocol/src/room-rules.ts`（新）
- `packages/protocol/src/index.ts`
- `packages/protocol/src/views.ts`
- `packages/protocol/src/config.ts`
- `packages/protocol/src/rpc.ts`
- `packages/protocol/src/mahjong/client-view.ts`
- `packages/protocol/src/room-rules.test.ts`（新）、`packages/protocol/src/mahjong/client-view.test.ts`（更新）

**Steps**
1. 写 `room-rules.test.ts`：
   - `DEFAULT_DDZ_RULES` 默认全开 + `multiplierCap: null`；`parseDdzRules` 合法/未知键/越界/null cap；
   - `parseDdzRoomOverrides` + `mergeDdzRoomRules` 半覆盖/全键；
   - `parsePdkRoomOverrides` 11 键/未知键/类型错/`multiplierCap` 0/1025；
     `mergePdkRoomRules` 以非默认 base 合并只覆盖给定字段；
   - `parseMahjongRoomOverrides`：
     - xzdd/xlch 接受 13 个成都键、拒绝 `tdh`/`hz`/`fanTable`/未知键/越界；
     - tdh 只接受 `{tdh:{...}}`，拒绝 `fanTable`/顶层成都键/未知键/越界；合并后保留 base 的
       `fanTable` 与未给子键（`gangScores`/`multipliers` 子集合并）；base preset 非
       `tuidaohu` ⇒ 抛错；base 缺 `tdh` 用默认基底；
     - hz 拒绝越界/未知/非法依赖（合并后 `discardHuable=true` 而 `asWinningTile=false` 抛错）；
     - sx 拒绝；
   - `parseMahjongRoomRulesSnapshot` 按变体族校验 preset（tdh 非 `tuidaohu` 拒绝、
     hz 非 `chengdu_hz` 拒绝、xzdd/xlch 拒绝 `tuidaohu`/`shanxi`/`chengdu_hz`）；
   - `isPdkRulesConfig`/`isDdzRulesConfig` 正反例。
   - 更新 `client-view.test.ts`：3 字段加入键集/默认映射，从禁用列表移除。
2. 跑红：`pnpm -C packages/protocol test`（新测试失败/模块不存在）。
3. 实现：
   - `pdk/rules.ts` 增加 `DEFAULT_PDK_RULES`、`parsePdkRules`（从 shared 迁入，保留 freeze/缺省语义）。
   - `room-rules.ts` 按 spec §4.1 实现类型、partial 解析、合并（tdh 4 键特例）、快照校验、
     严格 preset 校验、形状守卫。
   - `views.ts`：`RoomInfo` 增 `pdkRules?`/`mahjongRules?`/`ddzRules?`；`PlayerView`/`Ddz2PlayerView` 增 `ddzRules?`。
   - `config.ts`：`ClientGameConfig` 增 `pdkRules?`/`ddzRules?`。
   - `mahjong/client-view.ts`：`MahjongRulesClientView`/`mahjongRulesClientView`/`MAHJONG_RULES_CLIENT_KEYS`
     增加 `refundOnDraw`/`huazhuPayees`/`chajiaoAllSameState`。
   - `rpc.ts` 注释更新；`index.ts` 导出 `./room-rules`。
4. 跑绿 + lint（`pnpm -C packages/protocol test`、`pnpm -C packages/protocol run lint`）。
5. 提交：`feat(protocol): 好友房各玩法规则覆盖解析与合并`。

## Task 2 — shared：跑得快 parser re-export、斗地主/二人斗地主结算规则

**Files**
- `packages/shared/src/pdk/rules.ts`
- `packages/shared/src/ddz/types.ts`
- `packages/shared/src/ddz/settle.ts`
- `packages/shared/src/ddz2/types.ts`
- `packages/shared/src/ddz2/settle.ts`
- `packages/shared/src/ddz/settle.test.ts`、`packages/shared/src/ddz2/settle.test.ts`

**Steps**
1. 写测试：
   - 默认（无 `session.rules`）结算断言与既有完全一致；
   - `bombMultiplierEnabled=false` 时炸弹不增倍、`springMultiplierEnabled=false` 时春天不 ×2；
   - `multiplierCap=4` 截断总倍率；ddz2 同规则路径。
2. 跑红：`pnpm -C packages/shared test`（目标文件）。
3. 实现：
   - `shared/src/pdk/rules.ts` re-export protocol（删除重复实现，保持导出名/缺省语义）。
   - `ddz/types.ts`、`ddz2/types.ts`：`rules?: DdzRulesConfig`。
   - `ddz/settle.ts`：读取 `session.rules ?? DEFAULT_DDZ_RULES`，导出并使用
     `computeDdzMultiplier(...)`；`ddz2/settle.ts` 复用。
4. 跑绿 + lint。
5. 提交：`feat(shared): 支持斗地主好友房计分规则快照`。

## Task 3 — room-service：建房覆盖、快照落盘/读取、开局与入房兼容

**Files**
- `packages/room-service/src/rooms/rooms.dto.ts`
- `packages/room-service/src/rooms/rooms.controller.ts`
- `packages/room-service/src/rooms/rooms.service.ts`
- `packages/room-service/src/rooms/rooms.start.ts`
- `packages/room-service/src/gateway/message.router.ts`
- 测试：`rooms-custom-rules.test.ts`（新）、`rooms-start-custom-rules.test.ts`（新）、
  `rooms-create-pipe.test.ts`（新，ValidationPipe 契约）、更新 meta 精确字段集断言。

**Steps**
1. 写测试：
   - `RoomsService.create`：
     - pdk/ddz/xzdd/tdh/hz 覆盖成功 → 房间 meta 冻结完整快照（含全局默认合并）、
       `toRoomInfo` 条件输出；未覆盖键保持全局值；
     - 仅 `practice`；错玩法/`mahjongRules`+`profileId`/`mahjongRules` on sx/非对象/null/
       未知键/越界/hz 依赖冲突/tdh preset 不匹配 ⇒ `10001` 且不写 `room:*`；
     - 配置读取抛错 ⇒ `10007` 不写房；base preset 与 variant 不匹配 ⇒ `10007`；
     - 无覆盖建房：不读 pdk/mahjong 规则配置（调用次数不变），meta 新字段写 `''`。
   - `toRoomInfo`：成都快照房派生 `profileId`（on/off）；meta 不落盘 profileId；tdh 快照无派生。
   - `readMeta`：新字段缺失/空串省略；非对应玩法/坏 JSON/错 preset/与 profileId 冲突判坏房
     `null` + error；`writeMeta` 往返一致且无 `"undefined"`。
   - `rooms.start`：
     - pdk 房间有快照时用快照且不调用 `configCache.pdkRules()`；无快照沿用全局；
     - 麻将非 sx 有快照时用快照且不调用 `configCache.mahjongRules(variant)`、不套 profile；
       无快照仍走原逻辑（回归）；
     - ddz/ddz2 有 `room.ddzRules` 时随 `game.start` 传 `rules`；无则不传键。
   - `join`（REST 与 WS `handleJoin`）：
     - 房间带 `mahjongRules` 快照时，客户端带任意合法 `profileId` 或省略均放行；错 `variant` 仍 `12012`；
     - 无快照房保持现有 profile 相等/可选项闸行为（回归）。
   - controller：白名单新字段透传；`ValidationPipe({whitelist:true,transform:true})` 下
     `pdkRules: 'x'`/`[]` 不被 pipe 400，服务层返回带信封 `10001`。
   - 更新既有精确 Hash 字段集断言为 13 字段（含空串 `pdkRules`/`mahjongRules`/`ddzRules`）。
2. 跑红：`pnpm -C packages/room-service test`（目标文件）。
3. 实现：
   - DTO：`@IsOptional() @Allow()`；controller 白名单透传。
   - `rooms.service.ts`：`RoomMeta`/`RoomInfo`/`META_FIELDS`（+3）/`OPTIONAL_META_FIELDS`（+3）；
     `create` 校验与合并（tdh 4 键、严格 preset、配置失败 10007）；
     `writeMeta`/`readMeta`/`toRoomInfo`（派生 profileId）；`join` 放宽分支。
   - `message.router.ts`：`handleJoin` 同步同一放宽逻辑。
   - `rooms.start.ts`：快照优先 + ddz 规则传递 + 严格 preset 校验；`rules` 类型扩展。
4. 跑绿 + lint。
5. 提交：`feat(room-service): 好友房支持各玩法规则快照`。

## Task 4 — game-service：斗地主规则快照入会话/视图/校验

**Files**
- `packages/game-service/src/games/ddz/runtime.ts`
- `packages/game-service/src/games/ddz2/runtime.ts`
- `packages/game-service/src/game/view.builder.ts`
- `packages/game-service/src/games/ddz2/view.ts`
- `packages/game-service/src/game/game.service.ts`
- 测试：`ddz-rules-start.test.ts` / 对应现有 ddz/ddz2 view 测试补充。

**Steps**
1. 写测试：
   - ddz3/ddz2 runtime.create 带 `rules` → session.rules 解析保存；不带 → 无 `rules` 键；
     非法 rules ⇒ ProtocolError（start 层翻 10001）。
   - buildPlayerView / buildDdz2PlayerView：有 rules 带 `ddzRules`，无 rules 不带键；outbound 通过。
   - `loadSession`：3 人会话带合法 rules 读回一致；2 人会话（早退分支）带合法/坏 rules 行为一致；
     坏 rules 判 corrupt 返回 null（两条分支都测）。
2. 跑红：`pnpm -C packages/game-service test`（目标文件）。
3. 实现 runtime.create 解析/写入 `session.rules`、视图附加字段、loadSession 两分支校验。
4. 跑绿 + lint。
5. 提交：`feat(game-service): 斗地主会话携带计分规则快照与视图下发`。

## Task 5 — config-service：`/api/config` 下发 pdkRules / ddzRules

**Files**
- `packages/config-service/src/config/client-config.controller.ts`
- `packages/config-service/test/client-config.test.ts`

**Steps**
1. 写测试：
   - `/api/config` 的 `games.paodekuai.pdkRules` 等于由现有配置键组装的默认/改写值；
     某键非法（模拟坏行）⇒ 不下发 `pdkRules`（客户端回落默认），不影响其余响应；
   - `games.doudizhu.ddzRules` 等于 `DEFAULT_DDZ_RULES`；
   - 麻将 `mahjongRules` 视图包含新增 3 字段（函数自动跟随，确认）。
   - 更新既有 `games` 精确 `toEqual` 断言（含其它使用精确对象比较的用例）。
2. 跑红：`pnpm -C packages/config-service test`。
3. 实现 `readPdkRules(byKey)`（`parsePdkRules`）与 `ddzRules` 字段注入。
4. 跑绿 + lint。
5. 提交：`feat(config-service): 客户端配置下发跑得快与斗地主规则默认值`。

## Task 6 — 客户端：好友房规则表单、diff 载荷、列表过滤与房间标签

**Files**
- `apps/client/src/net/rest.ts`
- `apps/client/src/pages/game/game.vue`
- 测试：`apps/client/test/friend-room-rules.test.ts`（新）、更新相关精确断言测试。

**Steps**
1. 写测试（挂载 GamePage + stub fetch + store 配置夹具）：
   - 斗地主（3/2 人）显示规则块，初值取 `games.doudizhu.ddzRules`；**未修改**时建房 payload
     **不含** `ddzRules`；修改炸弹翻倍后 payload 只含 `{ ddzRules: { bombMultiplierEnabled:false } }`；
     cap 留空改动 ⇒ `multiplierCap:null`；越界（0/1025）本地报错不发请求。
   - 跑得快显示 11 项，初值取 `games.paodekuai.pdkRules`；改单个牌型 → payload 只含该键。
   - 推倒胡显示 tdh 组，初值取 `mahjongRulesByVariant.tdh.tdh`；改一个开关 → payload
     `mahjongRules: { tdh: { ...only changed... } }`；不含 `fanTable`/`claimWindowMs`/`profileId`。
   - 血战/血流/红中：显示成都组（红中出现 hz 组），改 `exchangeThreeEnabled` 后 payload
     只含该键；建房不发送 `profileId`；越界/非法 `fanCap` 本地报错；红中依赖联动
     （取消 `meldable` 自动清 `discardMeldable` 且提交值合法）。
   - 创建成功后的 join：`knownProfileId=null` 时不带大厅 `activeMahjongProfileId`（即使 store
     选中换三张 option）。
   - 房间列表过滤：同变体下带 `mahjongRules` 快照的房间在大厅选 `exchange_on` 时仍可见；
     标签显示换三张开/关；无快照房间保持原过滤。
   - SX 既有表单行为回归（现有测试保持通过）。
2. 跑红：`pnpm -C apps/client test -- friend-room-rules`。
3. 实现：
   - `rest.ts` `createRoom` payload 类型扩展。
   - `game.vue`：表单状态/基线/重置/模板/校验/diff 载荷；`createAndJoin` 附加非空 diff 且移除
     `profileField()`；`knownProfileId=null` 处理；`filterRoomsByVariant` 放行快照房；
     `roomVariantLabel` 优先读快照；红中联动。
4. 跑绿 + lint（`pnpm -C apps/client run lint`）。
5. 提交：`feat(client): 好友房规则表单支持全玩法`。

## Task 7 — conformance、文档与收尾

**Files**
- `tools/conformance/src/slices/slice-07.2-hardening.ts`
- `docs/client-protocol.md`、`docs/games/paodekuai.md`、`docs/games/guangdong-tuidaohu.md`、
  `docs/games/mahjong.md`、`docs/games/shanxi-mahjong.md`
- `docs/superpowers/specs/2026-12-22-friend-room-custom-rules-design.md`（审查记录/实现进度）
- `docs/superpowers/plans/deviation-ledger.md`
- 上述 plan 文件（勾选/记录）

**Steps**
1. conformance `ROOM_META_FIELDS` 增加 `pdkRules`/`mahjongRules`/`ddzRules`，更新注释/文案。
2. 更新文档中的建房规则覆盖说明与新 `/api/config` 字段（注意 doc-sync 断言）。
3. 按改动面跑全量验证（protocol/shared/room-service/game-service/config-service/client + lint）。
4. 独立代码审查（BASE..HEAD），修复 Critical/Important，补测试。
5. 更新 spec/plan/deviation-ledger，确认工作区仅剩既有 `AGENTS.md` 修改，提交收尾。

## 计划审查记录

### 2026-12-22 独立计划对抗审查

分级问题及处置：

- **阻断-1（tdh 全局配置缺行默认是 chengdu）**：已把 `packages/room-service/src/config/config-cache.service.ts`
  纳入 Task 3：`mahjongRules('tdh')` 缺行/空快照走 `DEFAULT_TUIDAOHU_RULES_INPUT`，存在但 preset
  非 `tuidaohu` 抛错（create 映射 10007）；同步更新 `test/helpers/config-cache.stub.ts` 的 tdh 默认。
- **阻断-2（loadSession 末尾校验误杀麻将会话）**：已收敛为仅 `gameType==='doudizhu'` 的会话校验
  `parseDdzRules`（ddz2 早退分支单独校验）；补麻将会话带 rules 仍可 loadSession 的回归用例。
- **高-3（tdh 既有夹具）**：`rooms-start-mahjong.test.ts` 的 tdh 夹具保持（只检查 preset 匹配且
  合并/base 缺 tdh 用默认），严格校验不要求 `tdh` 字段存在。
- **高-4（diff 基线测试恒真）**：Task 6 测试夹具全部使用“服务端基线 ≠ 协议默认”（ddz
  bomb=false、pdk multiplierCap=32、tdh allowChi=true、hz meldable/discardMeldable=true），
  并覆盖“改回协议默认必须显式发送”和“旧视图缺 3 字段仍按默认基线 diff”。
- **高-5（filter 用例空洞）**：列表过滤用例先断言 `store.activeMahjongProfileId === 'xzdd_exchange_on'`，
  并对快照 exchange=false 且无 profileId 的房间断言标签读快照；另覆盖 tdh/sx 无换三张标签
  （实现中 `roomVariantLabel` 仅四川四变体显示换三张；测试补断言）。
- **高-6（join 放宽须校验同 baseVariant）**：REST 与 WS 测试均拆分：同 baseVariant 的相反/相同
  option profile 放行、跨 baseVariant profileId 拒绝、缺省 profileId 放行、错 variant 拒绝，
  且断言 meta 无 profileId（放宽判据是 `room.mahjongRules`）。
- **高-7（构建顺序）**：每任务后显式 `protocol build` / `shared build`，全量验证走根 `pnpm test`。
- **高-8（ValidationPipe 假绿）**：`rooms-custom-rules.test.ts` 使用真实
  `new ValidationPipe({whitelist:true, transform:true}).transform(...)` 断言 `@Allow` 不抛 400、
  保留字段并剥离 `timeoutMs`。
- **低-9..18**：补齐 tdh 合并断言（rulesVersion/claimWindowMs 取 base）、非法键负例、已知 profile
  回包派生值用例、`knownProfileId: string | null` 链路、pdk re-export 具名、`computeDdzMultiplier`
  仅 import 不新增导出、精确字段集/测试文件清单、doc-sync 注意事项、M09 标识符避免、D18/滚动部署
  登记、`parseDdzRules(null)` 显式测试（loadSession null 坏会话）。

> 说明：审查开始时 Task 1–2 已在工作区实现（方向一致）；本记录之后按修订计划继续 Task 3–7。

## 实现完成记录（2026-12-22）

- 全部任务已完成并提交（protocol/shared/room-service/game-service/config-service/client/docs+conformance）。
- 代码审查 Critical 1 / Important 3 / Minor 若干均已处置（详见 spec §8 代码审查与 deviation-ledger）。
- 最终验证：protocol 489、shared 818、room-service 1224、game-service 366、config-service 518、client 2294（+2 skipped，仅既有 `app-endpoint.test.ts` 环境失败）、conformance 70，全部 lint/typecheck 通过。
