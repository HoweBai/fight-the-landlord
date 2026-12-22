# 好友房规则展示对齐 实现计划

- 日期：2026-12-23
- 基线：`dev` @ `8e9d15d`
- 设计 spec：`docs/superpowers/specs/2026-12-23-friend-room-rules-display-design.md`
- 状态：已实现（Task 0–7 完成，含设计/计划/代码审查与全量验证；见文末）

## Global Constraints

- 纯客户端展示层改动：**不改** `packages/protocol` / 服务端 / robot / config / admin /
  conformance 代码或任何线上字段；不新增配置键/数据库/协议；不触碰 `rules` 出站禁键。
- 不本地计算分数、倍数、胜负、牌型合法性；不复制规则判定；不写死规则常量（M09）；
  `rule-display.ts` 只做字段→文案映射与既有静态段落替换；斗地主默认值比较只用 protocol
  `DEFAULT_DDZ_*`，跑得快用 `DEFAULT_PDK_RULES`；不写 `×N`、`Math.pow`、底分字面量或
  `source-boundary` 禁用标识符。
- 快照优先级：**`view` 存在时只读 `view`，绝不读 `room`**；`view` 为空才读 `room`；
  无快照回落全局配置/静态；坏形状/旧数据不抛错、不显示 `undefined`。
- 不新增网络请求；大厅/玩法页点规则仍只对麻将触发一次 `/config` 刷新；好友房列表点规则
  不触发进房/导航/任何请求。
- 不改既有稳定 class/锚点：`.table__settlement`、`.settlement__*`、`.table__hud`、
  `.table__hud` 项文本、`.game__item`、`.game__rule-*`、`.lobby__rule-*`、`.table__more-*`
  既有按钮文案与顺序（新增「规则」按钮除外，需同步既有测试）。
- 不触碰工作区既有 `M AGENTS.md`，也不触碰 `scripts/deploy/*cleanup*`、
  `docs/superpowers/*test-server-deploy-cleanup*` 等非本片文件；每次提交只 `git add` 本片文件。
- 每个任务严格 TDD：写失败测试 → 跑红 → 最小实现 → 跑绿 → 更新 plan 勾选 → 提交。
- 提交信息末尾（用户明确要求）：
  `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`
- 不推送、不合 `master`、不部署；交付前跑全量客户端测试 + `vue-tsc` + shared 文档测试。
- 实现中如发现需新增服务端协议字段或某入口无快照可取：停止并向用户列出取舍，不自行扩协议。

Task 0（开工前，单独提交）：设计 spec 与实现计划（含设计/计划对抗审查记录）先提交入库，
后续每个任务只提交本任务实现/测试 + 本 plan 勾选。

---

---

## Task 1：纯展示 helper `rule-display.ts`

- 状态：[x] 已完成

**Files**

- Create: `apps/client/src/game/rule-display.ts`
- Create: `apps/client/test/rule-display.test.ts`

**Interfaces**

```ts
export function ddzRuleNotes(
  rules?: DdzRulesConfig | null,
  handRules?: DdzHandRulesConfig | null,
): string[];

export function applyDdzRuleSnapshot(
  baseDescription: string,
  rules?: DdzRulesConfig | null,
  handRules?: DdzHandRulesConfig | null,
): string;

export function applyPdkRuleSnapshot(
  baseDescription: string,
  rules?: PdkRulesConfig | null,
): string;
```

**步骤**

1. 写 `test/rule-display.test.ts`（红）：
   - `ddzRuleNotes`：
     - `undefined`/`null`/部分对象 `{ multiplierCap: 8 } as never`/`{ bombMultiplierEnabled: false } as never` →
       `[]`；合法默认规则与默认牌型 → `[]`；
     - 仅 `rules` 非默认 / 仅 `handRules` 非默认分别生效；两者组合固定顺序；
     - 合法 `{ bombMultiplierEnabled:false, springMultiplierEnabled:false, multiplierCap:8 }` →
       `['炸弹不翻倍','春天/反春不翻倍','封顶 8 倍']`；
     - 牌型偏差：三带一/三带二/飞机翅膀/四带二/四带两对关闭、`fourWithTwoEnabled=true` 且
       `fourWithTwoPairKickerAllowed=false` → `四带二带对关闭`、`fourWithTwoEnabled=false` 不再追加带对；
       `straightMinLength:4` → `顺子至少 4 张`、`pairStraightMinLength:2` → `连对至少 2 对`；
       输出不得含 `undefined`/`null`；
     - 计分+牌型组合顺序固定。
   - `applyDdzRuleSnapshot`：
     - 用 `GAME_MODES` 的 ddz `description` 作为 base；无规则/合法默认规则+默认牌型 → 返回原文
       （`toBe(base)` 逐字相等）；
     - 仅非默认计分（`bombMultiplierEnabled:false, springMultiplierEnabled:false, multiplierCap:8`）：
       含 `综合倍数 = 叫抢倍数，炸弹不翻倍，春天/反春不翻倍，封顶 8 倍`、含 `按本局计分规则` 并保留
       `1+抢次数`、含 `本局不翻倍`；被改写的倍数/春天行不含 `2^` 与旧 `×2` 公式（注意 `【叫抢地主】`
       静态行「×2，上限 8」按原文保留，不得对全文断言无 `×2`）；含单张/对子/炸弹/王炸等未改行；
     - 仅非默认牌型（`trioWithSingleEnabled:false, straightMinLength:4, pairStraightMinLength:2,
       fourWithTwoEnabled:true, fourWithTwoPairKickerAllowed:false, fourWithTwoPairsEnabled:false`）：
       含 `三带一：关闭`、`顺子：4 张及以上`、`连对：2 对及以上`、`四带二：允许（两张带牌须不同点数）`、
       `四带两对：关闭`；不含旧 `5 张及以上`/`3 对及以上`；计分段保持原文公式；
     - 规则默认 + 牌型非默认：仅 `【可出牌型】` 改写，计分段保持原文；
     - 计分+牌型组合两者都改写；
     - 篡改 base（删 `【可出牌型】` 标题或删 `· 顺子：` 行）→ 返回篡改后的原文（`toBe(tampered)`），
       不出现半改写；
     - 部分/坏 object（`as never`）按缺省处理，返回原文。
   - `applyPdkRuleSnapshot`：
     - 默认 `DEFAULT_PDK_RULES` / 缺失 / 坏形状 → 返回 `GAME_MODES` pdk `description` 原文；
     - 非默认（`bareTrioEnabled:false, trioWithPairEnabled:true, bareAirplaneEnabled:true,
       fourWithTwoEnabled:true, fourWithTwoPairKickerAllowed:true, airplaneWings:'both',
       bombMultiplierEnabled:false, guanMultiplierEnabled:false, springMultiplierEnabled:false,
       multiplierCap:128, baobenEnabled:false`）：
       含 `裸三张：关闭；三带二：开启`、`四带二：开启；两张带牌：可同点成对`、`裸飞机：开启；飞机带翅膀：对子或单张`、
       `炸弹不翻倍；关牌不翻倍；春天不翻倍；封顶 128 倍`、`保本：关闭（输家剩 1 张照常支付）`；
       保留 `顺子`/`连对`/`炸弹`/`赢家所得` 等未改行；
     - 翅膀三枚举 `pairs/singles/both` 分别映射 `仅对子/仅单张/对子或单张`；
     - `fourWithTwoEnabled:false` 时输出 `随四带二关闭`；
     - 篡改 base 删 `【计分】` / `· 保本` / `【牌型与比较】` 内任一锚点 → 返回原文；
   - 源码级闸：
     - 用 `collectSourceFiles` + `stripComments` 读 `src/game/rule-display.ts` 与
       `src/components/GameRuleDialog.vue`；断言不含 `/×\s*\d/`、`/Math\.pow/`、
       `localScoringTraces(code, LOCAL_SCORING_TRACES_LEGACY)` 为空；
     - 同一组正则/扫描对合成违规样本报错（正对照）。
     - 注意不得把 `GAME_MODES` 静态文案复制进 helper（避免 `底分`/`baseScore` 字面量入 helper）。
2. 跑红：
   `pnpm -C apps/client exec vitest run test/rule-display.test.ts`（预期模块不存在/导入失败）。
3. 实现 `rule-display.ts`：
   - 分段工具：按 `\n\n` 切段，首行 `【标题】`，保留 header/原始行；序列化按原格式拼回。
   - `isDefaultDdzRules` / `isDefaultDdzHandRules` / `isDefaultPdkRules` 逐字段对比 protocol
     `DEFAULT_*` 常量；入口先经 `isDdzRulesConfig` / `isDdzHandRulesConfig` / `isPdkRulesConfig`
     守卫（坏/部分对象按无效处理，不读字段）。
   - `ddzRuleNotes`：按 spec §4.1 生成并拼接；顺序：计分三项 → 牌型开关/长度；
     只看 `=== false`、`typeof cap === 'number'`（经完整守卫后必然合法）。
   - `applyDdzRuleSnapshot`：各目标段落/锚点全部命中才应用改写，否则整函数返回原文；
     `【可出牌型】` 锚点：`· 三带一 / 三带二：`、`· 顺子：`、`· 连对：`、`· 飞机带单 / 飞机带对：`、
     `· 四带二 / 四带两对：`；计分锚点：`【二人斗地主 · 竞技版】` 的 `· 牌型与三人斗地主一致；倍数 =`、
     `【胜负与结算】` 的 `· 综合倍数 =` 与 `· 春天：`；输出按 spec §4.1 精确文案。
   - `applyPdkRuleSnapshot`：默认等值返回原文；`【牌型与比较】` 锚点 `· 单张 / 对子 / 裸三张`、
     `· 四带二`、`· 裸飞机`；`【计分】` 锚点 `· 倍数 =`、`· 保本`；任一缺失返回原文；输出按
     spec §4.1。
   - 不在源码中写 `×` + 数字、不做倍数运算、不出现底分/baseScore。
4. 跑绿：`pnpm -C apps/client exec vitest run test/rule-display.test.ts`。
5. 更新本 plan Task 1 为 `[x]`；`git add` 上述文件 + plan；
   `git commit -m "feat(client): 规则展示纯函数（快照段落改写与偏差说明）"`（带 attribution）。

---

## Task 2：`GameRuleDialog` 快照 props / 来源解析 / 范围标签

- 状态：[x] 已完成

**Files**

- Modify: `apps/client/src/components/GameRuleDialog.vue`
- Modify: `apps/client/test/game-rule-dialog.test.ts`

**步骤**

1. 扩展 `test/game-rule-dialog.test.ts`（红）：
   - 夹具：
     - 麻将快照必须使用完整 `MahjongRulesConfig`（从 `DEFAULT_CHENGDU_RULES` /
       `DEFAULT_TUIDAOHU_RULES` / `DEFAULT_CHENGDU_HZ_RULES` 深拷贝改值，保留 `preset`）；
       `room.sxRules` 必须是完整 `SxRulesInput`（`DEFAULT_SHANXI_RULES_INPUT` 深拷贝改值）；
     - `roomFixture` 对 pdk/mahjong/sx 用例显式覆盖 `gameType`/`variant`/`maxPlayers`；
     - view fixture 参考 `helpers/fake-socket.ts` 的 `playerViewFixture`、`ddz2-board.test.ts` 的
       `ddz2View`；pdk/mahjong view 可构造合法最小字段对象并 `as never`（仅测展示，不经过入站校验）；
     - 全局配置使用与快照**相反**的非默认值（如全局 `fanCap:6`/换三张开 vs 快照 `fanCap:5`/关），
       并用 `not.toContain` 区分来源，防假绿。
   - 全局 ddz/pdk：无 `/api/config` 默认 → 静态文案 + `通用规则说明`；有合法默认快照 → 文案与静态
     `description` 一致（等值短路）+ `全局配置（按最近配置）`；有非默认快照 → 动态规则 + 该标签。
   - `room` 快照：
     - ddz 3 人、ddz2（`maxPlayers:2` 同一规则形状）自定义计分+牌型 → 显示弹层文案
       `三带一：关闭`/`顺子：4 张及以上`/`综合倍数 = … 封顶 8 倍`、范围 `本房规则（房间快照）`；
     - pdk 房间快照自定义开关 → 显示 `裸三张：…；三带二：…` 等快照值；
     - 麻将：tdh 房间快照 `allowChi:false/drawWallLeft:9` → 显示快照、范围本房；
       成都 xzdd 快照 `exchangeThreeEnabled:false/fanCap:5` → 显示 `换三张：关`、`封顶 5 番`；
       红中快照 `hz.hongzhong.exchangeable:true` → 显示 `带红中：可参与换三张`；
       sx 房间 `sxRules` 完整快照 → 显示 `【当前山西麻将设置】` 与快照值；
     - **有快照时不套大厅换三张**：大厅 `exchangeThreeSelectable=true` 且 store 选中开，room 快照关 →
       显示 `换三张：关`；store 选中关、快照开 → 显示 `换三张：开`（pdk 也验证不套大厅换三张/不串规则）；
     - 旧房无快照 + `profileId:'xzdd_exchange_off'` 且大厅选中开 → 按 profile 显示 `换三张：关`
       （不套大厅），标签 `全局配置（按最近配置）`；无快照无 profileId 旧房 → 回落全局配置（且不套大厅
       选择）；`profileId:'xlch_exchange_off'` 等错 variant profile 被忽略；
     - `room.mahjongRules` 为 `null`/`{}` /无快照：不得被 parser 补默认误判为 `本房规则`，应回落全局/
       静态且 `not.toContain('本房规则')`；sx 缺 `sx` 快照同理；pdk 房带 `ddzRules` 等跨玩法字段被忽略。
     - `room.gameType` 缺省 → 斗地主；`room.variant` 缺省 → xzdd；坏 `profileId` 忽略不崩。
   - `view` 快照优先（区分性值）：
     - 同时传 `view`（非默认 ddz/pdk/mahjong 快照）与 `room`/全局相反值 → 显示 **view** 值，
       `not.toContain` room/global 自定义值，范围 `本局规则（对局快照）`；麻将同样验证快照不套大厅换三张；
     - **阻断-1 回归**：`view` 为无 `ddzRules`/`ddzHandRules` 的 ddz 视图 + `room` 含非默认 ddz 规则
       → 显示全局/静态，绝不出现 room 自定义文案/`本房规则`；麻将 view 缺 `mahjongRules` + room 有快照同理；
     - view 有 `ddzRules`/`ddzHandRules` 快照但值为默认 → 仍显示静态内容，范围本局；
     - 坏形状：非法 `gameType` view（同时传 room 含自定义规则）→ 不读 room、不抛错，回落
       `modeKey`/全局/静态；缺 `gameType` 的 pdk 视图（带 `canPass`）同样；非法 `variant`（`xzdd_bad`）
       回落 `xzdd`；`room` 为 `[]`/`{data:[]}`/`{code:123}` 被忽略；`{}` view 按旧 ddz 上下文处理
       （无快照回落全局/静态）；
     - 错 preset 的麻将快照（xzdd 变体带 `chengdu_hz` preset、sx 缺 `sx`、非 sx 无 preset）→ 不标为
       本房规则，回落全局/静态；
     - 无 `modeKey` 且无有效快照来源 → 不渲染；`modeKey` 有效但无快照且无全局配置 → 静态 + `通用规则说明`；
   - 范围标签：在 `.rule-body` 内出现 `.rule-scope` 与 `${prefix}__rule-scope`；四种标签各锁定；
     lobby/game/table 前缀锚点均正确；
   - 既有用例保持（无快照全局、麻将换三张大厅选项、红中动态、无效 modeKey、样式自持源码断言）。
   - 注意 `source-boundary` 全量会扫 `src/game/rule-display.ts`/`GameRuleDialog.vue`；不引入禁用词。
2. 跑红：`pnpm -C apps/client exec vitest run test/game-rule-dialog.test.ts`。
3. 实现 `GameRuleDialog.vue`（按 spec §4.2）：
   - props：`modeKey?: string`、`prefix: 'lobby' | 'game' | 'table'`、`room?: RoomInfo`、`view?: GameView`。
   - import protocol（值/类型均从 protocol；不要从 rule-display 导类型）：
     `buildMahjongRuleSummary`、`DEFAULT_MAHJONG_VARIANT`、`GAME_META`、`isDdzRulesConfig`、
     `isDdzHandRulesConfig`、`isGameType`、`isPdkRulesConfig`、`mahjongProfileById`、
     `mahjongRulesClientView`、`MAHJONG_VARIANTS`、`parseMahjongRoomRulesSnapshot`、
     `parseMahjongRulesSnapshot`、`resolveGameType` 及类型 `DdzRulesConfig`、`DdzHandRulesConfig`、
     `GameType`、`GameView`、`MahjongPlayerView`、`MahjongRulesClientView`、`MahjongVariant`、
     `PdkPlayerView`、`PdkRulesConfig`、`RoomInfo`、`PlayerView`、`Ddz2PlayerView`；
     import `applyDdzRuleSnapshot`、`applyPdkRuleSnapshot` from `../game/rule-display`。
   - `isObject` / `isRoomInfoLike`（`isObject && typeof code === 'string'`）守卫；
     `normalizeVariant` 白名单（`MAHJONG_VARIANTS`）回落 `xzdd`；
   - `hasViewProp = props.view !== undefined && props.view !== null`；
     `viewContext` 用 try/catch 包 `resolveGameType(props.view)`，返回窄化判别联合：
     - `{ kind:'doudizhu', view: PlayerView | Ddz2PlayerView, variant: MahjongVariant }`
     - `{ kind:'paodekuai', view: PdkPlayerView, ... }`
     - `{ kind:'mahjong', view: MahjongPlayerView, variant }`
     或解析失败返回 `null`；**`hasViewProp` 为真时永不看 `room`**。
     仅 `!hasViewProp` 且 `isRoomInfoLike(props.room)` 时构建 room 上下文（`gameType` 非法/缺失按
     `doudizhu`；variant 白名单）。
     `mode` 解析：派生 key 找不到时，仅在 `typeof props.modeKey === 'string'` 时调用
     `findModeByKey(props.modeKey)`；仍无 → 不渲染。
   - **阻断-1 合约**：`context.kind === 'view'` 时快照解析只读该窄化 view 字段；无有效快照直接进入
     全局/静态分支，绝不读 `room` 字段。
   - 麻将解析 helper `parseMahjongForDisplay(raw, variant)`：
     - 先 `isObject(raw)` 否则 null（禁止把 undefined/null/{} 交 parser）；
     - sx：必须 `raw.preset === 'shanxi' && isObject(raw.sx)`，再 `parseMahjongRulesSnapshot(raw)` 并校验
       `parsed.preset === 'shanxi' && !!parsed.sx`；
     - 非 sx：必须 `typeof raw.preset === 'string'`，再 `parseMahjongRoomRulesSnapshot(variant, raw)`；
     - 全部 try/catch，成功才 `mahjongRulesClientView(parsed)`。
   - 全局分支麻将：
     - `base = store.mahjongRulesByVariant[variant]`；
     - 有 `room` 上下文（无快照）：若 `room.profileId` 字符串且 `mahjongProfileById(profileId)` 的
       `baseVariant === variant` 且 `options.exchangeThree !== undefined`，覆盖
       `exchangeThreeEnabled`；**不套**大厅选择；
     - 无 `room` 且无 `view`（且 `context` 非 room）：保持现有
       `store.mahjongExchangeThreeSelectable(variant)` + `store.mahjongExchangeThreeSelected(variant)`
       覆盖；
     - 无 base → `buildMahjongRuleSummary(undefined, variant)` 静态，scope static。
   - 斗地主/跑得快：按来源解析快照；生成描述调用
     `applyDdzRuleSnapshot(mode.description ?? '', ddzRules, ddzHandRules)` /
     `applyPdkRuleSnapshot(mode.description ?? '', pdkRules)`；无有效快照字段时回退
     `mode.description ?? ''`；全局合法字段即使默认也保留 `scope='global'`（内容经等值短路为原文）。
   - `scopeLabel` 唯一定义（`本局规则（对局快照）` / `本房规则（房间快照）` /
     `全局配置（按最近配置）` / `通用规则说明`）；模板 `.rule-body` 顶部渲染
     `<text class="rule-scope" :class="`${prefix}__rule-scope`">{{ scopeLabel }}</text>`。
   - 样式：`.rule-dialog { pointer-events: auto; }`；`.table__rule-dialog { z-index: 16; }`（不要改
     `.rule-dialog` 的全局 z-index）；`.rule-scope` 既有令牌。
   - 不新增任何网络请求；麻将 `/config` 刷新仍由调用方 `openRule` 负责。
   - 确保 `vue-tsc` 无未使用 import/变量；Task 2 完成后跑一次 `pnpm -C apps/client run lint`。
4. 跑绿：`pnpm -C apps/client exec vitest run test/game-rule-dialog.test.ts test/rule-display.test.ts`
   与 `pnpm -C apps/client exec vitest run test/source-boundary.test.ts` + `pnpm -C apps/client run lint`。
5. 更新 plan Task 2 `[x]`；提交 `git add` 上述文件 + plan；
   commit `feat(client): GameRuleDialog 按房间/对局快照展示规则`（带 attribution）。

---

## Task 3：store `roomSnapshot` + `game.vue` 好友房规则入口与进房快照

- 状态：[x] 已完成

**Files**

- Modify: `apps/client/src/stores/game.ts`
- Modify: `apps/client/src/pages/game/game.vue`
- Modify: `apps/client/test/friend-room-rules.test.ts`
- Modify: `apps/client/test/game-store-session-reset.test.ts`

**步骤**

1. 写失败测试（红）：
   - `game-store-session-reset.test.ts` 增加 `roomSnapshot` 生命周期 describe：
     - `setRoomSnapshot(room)` 合法对象存储；`null` / 数组 `[] as never` / `{code:123} as never` → `null`；
     - `reset()` 清空；
     - 换房顺序：先 `setRoom('AAAAAA',0)` + `setRoomSnapshot(roomA)`，再
       `setRoom('BBBBBB',0)`（触发 reset）→ `null`，随后 `setRoomSnapshot(roomB)` → 保留 roomB；
       同房再次 `setRoomSnapshot(roomB2)` 覆盖；
     - `setRoom` 换房后再写新快照可保留（锁定顺序）。
   - `friend-room-rules.test.ts` 增加：
     - 房间列表每项有 `.game__item-rules` 文本 `规则`；准备 room 快照（例如 pdk/ddz 非默认）与
       相反的大厅全局配置；点击规则按钮 → `.game__rule-dialog` 出现，正文含该房快照值且
       `not.toContain` 大厅全局自定义值；`fetch` 记录无 `/rooms/:code/join` POST、无 `/config`、
       FakeSocket 无 `room.join` emit、`auth.navigate` 未调用；
     - 点击规则按钮后好友房弹层仍在（弹层叠加，非进房）；
     - **房间规则弹层仍开着时**点击页面顶部 `.game__rule-open` → 弹层内容改为全局/静态且不再含该房
       自定义值（证明 `openRule` 清空 `ruleRoom`，不是先关闭再重开的假绿）；
     - 创建/加入流程：`mountGame` route 区分 GET `/rooms`、POST `/rooms`、POST `/rooms/:code/join`；
       REST 占座回包 `seated.data` 是 `RoomInfo` 本身（非 `{ roomSnapshot }`），需手动 ack WS
       `room.join`：`socket.emittedOf('room.join')[0]!.ack(null,{code:0,data:{seat:0,players:[]}})`
       后 `flushPromises`，断言 `store.roomSnapshot` 等于 `seated.data`；回包 `data: []` 或缺失 →
       `null`；旧 `RoomInfo` 无规则字段但结构合法 → 存入对象（弹层由 Task 2 回落全局/静态）；
       测试 helper 需捕获 `FakeSocket` 实例（`startGameSession(() => { const s = new FakeSocket(); sockets.push(s); return s; })`）。
   - 注：参考 `game-mahjong-exchange-ui.test.ts` / `auth-ui-wiring.test.ts` 的 ack 写法，避免 mock 假绿。
2. 跑红：`pnpm -C apps/client exec vitest run test/friend-room-rules.test.ts test/game-store-session-reset.test.ts`。
3. 实现：
   - `stores/game.ts`：
     - import `type RoomInfo`（加入 protocol import 列表；确认 `noUnusedLocals`）；
     - state 加 `roomSnapshot: null as RoomInfo | null`（带注释）；
     - action `setRoomSnapshot(room: RoomInfo | null)` 形状守卫（对象且非数组且 `typeof code === 'string'`，
       否则 `null`；`undefined`/非对象/数组/`{code:123}` 均置 `null`）；
     - `reset()` 加 `this.roomSnapshot = null;` 并更新 `reset()` 注释说明快照随房间生命周期清空。
   - `game.vue`：
     - `ruleRoom = ref<RoomInfo | null>(null)`；新增 `openRoomRule(room: RoomInfo)`：
       `ruleRoom.value = room; ruleOpen.value = true;`（不调 `refreshMahjongRules`）；
     - `openRule()`（顶部）起始 `ruleRoom.value = null;`（既有麻将刷新逻辑不变）；
     - `closeRule()`：`ruleOpen.value = false; ruleRoom.value = null;`；
     - 房间列表 `.game__meta` 增加
       `<button type="button" class="btn btn--small game__item-rules" @click.stop="openRoomRule(room)">规则</button>`；
     - 底部 `<GameRuleDialog>` 改为 `:room="ruleRoom ?? undefined"` 且 `@close="closeRule"`；
     - `join()` 成功路径（WS `room.join` ack code===0 之后）在 `store.setRoom(...)` /
       `store.applyRoomState(...)` 之后加 `store.setRoomSnapshot(seated.data ?? null);`（位于
       `auth.navigate("table")` 之前）；`seated.data` 本身就是 `RoomInfo`；
     - 注意源码级断言 `game.vue` 不含「斗地主」字面量；不新增请求；不改变 payload/filter。
   - 必要样式：`.game__item-rules` 若需与列表行对齐，仅用既有令牌/小按钮，不改 `.game__item` 既有锚点。
4. 跑绿：`pnpm -C apps/client exec vitest run test/friend-room-rules.test.ts test/game-store-session-reset.test.ts test/game-rule-dialog.test.ts test/game-page-entries.test.ts test/game-friends-layout.test.ts test/game-page-variant.test.ts test/lobby-ux.test.ts test/game-mahjong-exchange-ui.test.ts`；
   若旧测试因房间项按钮/文本精确断言受影响，按「补按钮不改变既有文本」原则更新断言。
5. 更新 plan Task 3 `[x]`；提交 `git add` 上述文件 + plan；
   commit `feat(client): 好友房列表规则入口与进房快照携带`（带 attribution）。

---

## Task 4：牌桌「更多 → 规则」入口与 `GameRuleDialog` 叠层接线

- 状态：[x] 已完成

**Files**

- Modify: `apps/client/src/components/MoreMenu.vue`
- Modify: `apps/client/src/pages/table/table.vue`
- Modify: `apps/client/src/components/table/ddz/DdzBoard.vue`（仅陈旧注释「两个 `table__art-btn`」）
- Modify: `apps/client/test/more-menu.test.ts`
- (Task 5 会继续改 `table.vue` 传 Settlement props；本任务不传)

**步骤**

1. 扩展 `test/more-menu.test.ts`（红）：
   - `ART_LABELS` 改 `['背包', '规则', '设置']`；所有 `.table__art-btn` 数量 2→3 的断言同步；
     用例名/注释同步；`背包` 仍 disabled、`规则`/`设置` 活；`grid` 源码/样式含 3 列
     `repeat(3, 1fr)`（如需锚定）。
   - `emit('rules')`：直接 mount MoreMenu 点 `.table__art-btn--rules` 断言 emit。
   - `table.vue` 入口测试（用现有 `mountTable`/`playingView`）：
     - 点「更多」→ 点「规则」→ `.table__more-mask` 关闭、`.table__rule-dialog` 出现；
       用 `playerViewFixture({ roomCode:'ROOM1', ddzRules: nonDefault, ddzHandRules: nonDefault })`
       推送视图（roomCode 与 `store.setRoom` 一致，避免触发换房 watcher），断言弹层显示
       「本局规则（对局快照）」与弹层文案（`三带一：关闭`/`炸弹不翻倍`/`封顶 8 倍`，**不是** notes
       文案 `禁用三带一`），且 `.table__rule-title`/`.table__rule-body` 前缀正确；
     - 等待发牌（`store.setRoom('ROOM1',0)` 后不 applySnapshot，`store.setRoomSnapshot(room)`
       其中 room.code='ROOM1'）→ 点更多→规则显示「本房规则（房间快照）」与房间快照值；
       使用相同 `roomCode:'ROOM1'` 的带不同规则 view 推送，弹层仍开着时实时切到 view 值；
       再推送不同 `roomCode` 的 view 或变更 `store.roomCode` → 规则弹层关闭（换房关闭）；
     - 同时 `view` 存在且 `store.roomSnapshot` 也存在 → 只显示 view 快照，不出现 room 相反值
       （阻断-1 的调用层锁定）；
     - 结算揭示（`game.settlement`）后若规则弹层开着/更多开着 → 均让位不在 DOM；
     - 先断言 `.stage__overlay .notice-stack` 存在（NoticeStack 常驻；可推 `system.warning` 验证
       通知项可见）→ 规则弹层仍有 `.table__rule-dialog`；源码断言限定
       `/\.table__rule-dialog\s*\{([^}]*)\}/` 含 `z-index:\s*16`，`/\.rule-dialog\s*\{([^}]*)\}/`
       含 `pointer-events:\s*auto` 且不含 z-index 16（不做全文正则假绿）；
     - 源码断言 `table.vue` 中 `@rules="openRules"` 出现恰 3 次（三个 board 分支均接线），
       并至少验证一个非 ddz 分支（如 PdkBoard）经「更多→规则」可打开弹层显示 pdk 规则快照。
   - 注意 `mountTable` 的 `store.applySnapshot(playerViewFixture())` 在挂载前；等待场景需单独挂载
     `store.setRoom('ROOM1',0)` 且不 applySnapshot（`store.view === null`）——参考现有测试写法。
2. 跑红：`pnpm -C apps/client exec vitest run test/more-menu.test.ts`。
3. 实现：
   - `MoreMenu.vue`：
     - emits 增加 `(e: 'rules'): void`；
     - 模板 `.table__more-grid` 内按 `背包 → 规则 → 设置` 增加：
       `<button type="button" class="btn btn--small table__art-btn table__art-btn--live table__art-btn--rules" @click="emit('rules')">规则</button>`；
     - `.table__more-grid { grid-template-columns: repeat(3, 1fr); }`；
     - 更新头注释/模板注释（入口清单、背包仍唯一 disabled、设置/规则活）。
   - `table.vue`：
     - import `GameRuleDialog` from `../../components/GameRuleDialog.vue`；
     - `ruleOpen = ref(false)`；
     - `function openRules(): void { moreOpen.value = false; ruleOpen.value = true; }`；
     - `settlementRevealed` watcher（已有 `moreOpen.value = false`）加 `ruleOpen.value = false`；
       新 watch `() => store.roomCode` 变化时 `ruleOpen.value = false`；
     - 三个 `<MoreMenu>` 实例加 `@rules="openRules"`；
     - `LandscapeStage #overlay` 槽中渲染 `<GameRuleDialog v-if="ruleOpen" prefix="table"
       :mode-key="store.activeModeKey" :view="store.view ?? undefined"
       :room="store.view === null ? (store.roomSnapshot ?? undefined) : undefined"
       @close="ruleOpen = false" />`（放在 NoticeStack 旁；`.table__rule-dialog` z-index 16 由
       `GameRuleDialog.vue` 样式提供，lobby/game 仍 z-index 10）；
     - `DdzBoard.vue` 注释中「两个 `table__art-btn`」更新为当前入口说明。
4. 跑绿：`pnpm -C apps/client exec vitest run test/more-menu.test.ts test/game-rule-dialog.test.ts test/table-hud.test.ts test/table-bid-ui.test.ts test/ddz-board-shell.test.ts test/settlement-reveal.test.ts test/table-trustee.test.ts`。
5. 更新 plan Task 4 `[x]`；提交 `git add` 上述文件 + plan；
   commit `feat(client): 牌桌更多菜单新增规则入口（按本局/等待快照展示）`（带 attribution）。

---

## Task 5：`Settlement.vue` 规则说明 + `table.vue` 传递 ddz 快照

- 状态：[x] 已完成

**Files**

- Modify: `apps/client/src/components/Settlement.vue`
- Modify: `apps/client/src/pages/table/table.vue`
- Modify: `apps/client/test/table-settlement-ui.test.ts`

**步骤**

1. 扩展 `test/table-settlement-ui.test.ts`（红）：
   - `Settlement` 直接 mount props：
     - 传 `ddzRules`（`bombMultiplierEnabled:false, springMultiplierEnabled:false, multiplierCap:8`）+
       `ddzHandRules`（`trioWithSingleEnabled:false, straightMinLength:4`）→ `.settlement__rules`
       文本含 `本局规则：`、`炸弹不翻倍`、`春天/反春不翻倍`、`封顶 8 倍`、`禁用三带一`、`顺子至少 4 张`；
       `.settlement__formula` 仍含 `底分 100`/`倍数 4`/`春天 春天`，分数仍为 `777`/`-388.5`（不改数字）；
     - 仅 `ddzRules` 非默认 / 仅 `ddzHandRules` 非默认分别生效；
     - 不传 props / 传合法默认规则 / 传坏对象 `{ multiplierCap: 8 } as never` → `.settlement__rules`
       不存在；`wrapper.text()` 不含 `undefined`；
     - `ddz2`：用 protocol `DdzSettlementResult`（**不是**不存在的 `Ddz2SettlementResult`），
       `playerCount: 2`、`farmerSeats` 长度 1（如 `[1]`）、零和（`landlordScoreChange === -farmerScoreChange`，
       参考 `settlement-reveal.test.ts` 的 `FIXTURE_TWO`：`baseScore:5, multiplier:5,
       landlordSeat:0, farmerSeats:[1], landlordScoreChange:25, farmerScoreChange:-25`）+
       `ddzRules` 非默认 → 仍显示规则说明；
     - 既有表头/高亮/金币列/9-slice 测试保持。
   - `table.vue` 端到端：
     - `mountTable` 推送带 `ddzRules`/`ddzHandRules` 的 `playingView`（roomCode 与 store 一致），再推送守恒
       settlement（夹具同 FIXTURE）→ 结算面板 `.settlement__rules` 出现对应说明（注意 settlement
       揭示延迟测试环境为 0；按现有测试方式推送并 `await nextTick`）；
     - 视图不带规则字段 → 先断言 `.table__settlement` 已渲染（证明观测面有效），再断言无
       `.settlement__rules`；
     - `view === null`（等待态/将 store view patch 为 null）且 `store.setRoomSnapshot(roomSnapshot)` 有快照
       → 先证明 `.table__settlement` 已渲染，再断言 `.settlement__rules` 不存在（不回退 roomSnapshot）；
       同时保留 `Settlement` 无 props 的组件级断言；
     - 二人斗地主端到端：构造合法 `Ddz2PlayerView`（`gameType:'doudizhu', playerCount:2`，参考
       `settlement-reveal.test.ts` 的 `ddz2EndedView`/`ddz2-board.test.ts` 的 `ddz2View`：playing 时
       `bottomCards` 3 张、`landlordSeat` 非空、`deadCards:null`、`hand.length === cardCounts[seat]`）
       带 `ddzRules`，经 `game.state_update` 推送 + 守恒 `DdzSettlementResult`（`playerCount:2`）→
       先证明 `.table__settlement` 渲染，再断言 `.settlement__rules` 出现；
     - `Settlement` 单根闸既有 `table-hud.test.ts` 保持（可顺带跑）；
     - 源码断言 PdkBoard 分支的 `<Settlement>` 不带 `:ddz-rules`/`:ddz-hand-rules`（只有 ddz 分支传）。
2. 跑红：`pnpm -C apps/client exec vitest run test/table-settlement-ui.test.ts`。
3. 实现：
   - `Settlement.vue`：
     - `DdzRulesConfig` / `DdzHandRulesConfig` 类型**从 `@fight-the-landlord/protocol` 导入**；
       `ddzRuleNotes` 从 `../game/rule-display` 导入（不要从 rule-display 导类型）；
     - props 增加可选 `ddzRules?: DdzRulesConfig; ddzHandRules?: DdzHandRulesConfig;`；
     - `const ruleNotes = computed(() => ddzRuleNotes(props.ddzRules, props.ddzHandRules));`
     - 模板公式行后新增 `<text v-if="ruleNotes.length > 0" class="settlement__rules">本局规则：{{ ruleNotes.join(' · ') }}</text>`；
     - 样式 `.settlement__rules`（同公式行族、次级底色、`$ftl-font-sm`、圆角、不改变既有布局）；
     - 头部注释补充规则说明仅展示服务端快照字段、零计算、春天事实行并存。
   - `table.vue`：
     - import `isDdzRulesConfig`、`isDdzHandRulesConfig` 与类型 `DdzRulesConfig`、`DdzHandRulesConfig`
       **from `@fight-the-landlord/protocol`**；
     - computed：
       ```ts
       const ddzRules = computed<DdzRulesConfig | undefined>(() => {
         const raw = ddzView.value?.ddzRules;
         return isDdzRulesConfig(raw) ? raw : undefined;
       });
       const ddzHandRules = computed<DdzHandRulesConfig | undefined>(() => {
         const raw = ddzView.value?.ddzHandRules;
         return isDdzHandRulesConfig(raw) ? raw : undefined;
       });
       ```
     - ddz 分支 `<Settlement>` 加 `:ddz-rules="ddzRules" :ddz-hand-rules="ddzHandRules"`；
       PdkBoard 分支的 `<Settlement>` 不传（D11/D15）。
4. 跑绿：`pnpm -C apps/client exec vitest run test/table-settlement-ui.test.ts test/rule-display.test.ts test/table-hud.test.ts test/table-bid-ui.test.ts test/ddz2-board.test.ts test/settlement-reveal.test.ts`。
5. 更新 plan Task 5 `[x]`；提交 `git add` 上述文件 + plan；
   commit `feat(client): 斗地主结算按规则快照展示偏差说明`（带 attribution）。

---

## Task 6：`DdzBoard` HUD 规则提示

- 状态：[x] 已完成

**Files**

- Modify: `apps/client/src/components/table/ddz/DdzBoard.vue`
- Modify: `apps/client/test/ddz-hand-rules-board.test.ts`（或同目录新增 `test/ddz-rules-display.test.ts`；优先扩展现有文件）

**步骤**

1. 写测试（红）——扩展 `test/ddz-hand-rules-board.test.ts`（复用 `boardProps`/`rules` helper）：
   - 三人视图带非默认 `ddzRules`（炸弹关/春天关/封顶 8）+ `ddzHandRules`（三带一关/顺子 4）→
     `.table__hud-wrap > .table__rules-note` 存在，文本含 `炸弹不翻倍`、`春天/反春不翻倍`、
     `封顶 8 倍`、`禁用三带一`、`顺子至少 4 张`；`.table__hud` 文本**不含**这些规则说明（证明在
     HUD 之外）；`wrapper.text()` 不含 `undefined`；
   - 仅 `ddzRules` 非默认 / 仅 `ddzHandRules` 非默认分别生效；合法默认规则/缺字段/坏形状
     （`{ multiplierCap: 8 } as never` / `{ nope: true } as never`）→ `.table__rules-note` 不存在；
   - 二人视图（`Ddz2PlayerView` fixture，参考 `ddz2-board.test.ts` 的 `ddz2View`）带非默认
     `ddzRules` → `.table__rules-note` 同样出现；默认无提示；
   - HUD 既有锚点仍存在（`.table__hud`、`.hud__item--room` 文本含 `ROOM1`）；
   - 源码级：`DdzBoard.vue` 通过 `localScoringTraces(stripComments(...), LOCAL_SCORING_TRACES)`，
     且无 `×\s*\d` / `Math.pow`（即既有 R659 继续绿；新提示不写计算）；
   - CSS 源码断言 `.table__hud-wrap` 规则块含 `flex:`、`min-width: 0`（或等价）与
     `.table__rules-note` 块含 `max-width`/`overflow-wrap` 或 `word-break` 等限宽约束（限定规则块）；
   - 注意现有 `ddz-hand-rules-board.test.ts` 自定义规则用例会开始渲染 `.table__rules-note`，确认既有
     `.table__hud` 文本/布局断言不受影响。
2. 跑红：`pnpm -C apps/client exec vitest run test/ddz-hand-rules-board.test.ts`。
3. 实现 `DdzBoard.vue`：
   - import `isDdzRulesConfig`、`isDdzHandRulesConfig`（若未导入）；import
     `ddzRuleNotes` from `../../../game/rule-display`；`DdzRulesConfig` / `DdzHandRulesConfig` 类型
     从 `@fight-the-landlord/protocol` 导入；
   - computed：
     - `rawDdzRules = computed<DdzRulesConfig | null>(() => { const raw = props.view?.ddzRules; return isDdzRulesConfig(raw) ? raw : null; });`
     - `rawDdzHandRules = computed<DdzHandRulesConfig | null>(() => { const raw = props.view?.ddzHandRules; return isDdzHandRulesConfig(raw) ? raw : null; });`
     - `ddzHandRules` computed 改为 `rawDdzHandRules.value ?? DEFAULT_DDZ_HAND_RULES`（保持既有提示/本地合法性行为不变）；
     - `ruleNotes = computed(() => ddzRuleNotes(rawDdzRules.value, rawDdzHandRules.value));`
       `ruleNoteText = computed(() => ruleNotes.value.join(' · '));`
   - 模板 `.table__me-info` 中 TableHud 外包 `<view class="table__hud-wrap">`，TableHud 保持原 props，
     下方加 `<text v-if="ruleNoteText" class="table__rules-note">{{ ruleNoteText }}</text>`；
   - 样式 `.table__hud-wrap`（显式 `flex: 0 0 auto; display:flex; flex-direction:column;
     align-items:flex-end; min-width:0`）与 `.table__rules-note`（`max-width` + 换行/截断，既有令牌）；
   - 不改变 `ddzHandRules` 在 `parseHand`/hint 等路径的默认回落语义；不改 TableHud 组件本身；
   - 确保不触碰 R659/TABLE_AREA 计数（未新增组件；`DdzBoard` 原在清单内）。
4. 跑绿：`pnpm -C apps/client exec vitest run test/ddz-hand-rules-board.test.ts test/ddz2-board.test.ts test/ddz-board-shell.test.ts test/table-hud.test.ts test/table-bid-ui.test.ts test/rule-display.test.ts`。
5. 更新 plan Task 6 `[x]`；提交 `git add` 上述文件 + plan；
   commit `feat(client): 斗地主牌桌 HUD 显示本局规则偏差说明`（带 attribution）。

---

## Task 6.5：独立代码审查（BASE..HEAD）与修复

- 状态：[x] 已完成（独立 reviewer 无 Critical；Important 5 / Minor 5 已处置；修复提交 `24005d8`）

**流程**

1. 暂停功能开发，核对 `git status` 工作区；确保本片已完成 Task 1–6 提交。
2. 由**独立子代理 reviewer** 审查 `BASE..HEAD` diff（BASE = Task 0 提交前的父提交/`8e9d15d`）：
   - 对照 spec（含 D1–D15 与所有审查记录）与 plan 逐条核对；
   - 重点：F01/F02/F10/M09 哑终端、view>room 严格优先级、麻将 parser 原始守卫、默认等值短路、
     坏形状回落、`roomSnapshot` 生命周期/WS ack、MoreMenu/table/GameRuleDialog 层叠与关闭、
     Settlement 数值零计算、DdzBoard HUD 结构、测试判别力/假绿、既有测试同步、文档契约。
   - 输出分级（Critical / Important / Minor）与可执行修复建议。
3. 处置：**Critical 与 Important 必须修**；Minor 可顺手修或登记。每处修复补/改测试，跑受影响测试。
4. 更新 spec/plan 的代码审查记录，提交修复（带 attribution）。
5. 若审查提出需改 spec 的阻断项，先修订 spec 再修代码；不得跳过。

---

## Task 7：文档/台账、spec/plan 完成记录与全量验证

- 状态：[x] 已完成（文档/台账/完成记录已补；全量验证见文末）

**Files**

- Modify: `docs/client-protocol.md`
- Modify: `docs/games/doudizhu.md`
- Modify: `docs/games/paodekuai.md`
- Modify: `docs/games/mahjong.md`（仅在 §8.1 客户端玩法介绍；不碰 §9/§8 计数/表格）
- Modify: `docs/superpowers/plans/deviation-ledger.md`
- Modify: `docs/superpowers/specs/2026-12-23-friend-room-rules-display-design.md`
- Modify: `docs/superpowers/plans/2026-12-23-friend-room-rules-display.md`

**步骤**

1. 文档更新（散文，不改 wire 字段）：
   - `docs/client-protocol.md`：在好友房规则覆盖说明后/§4 适当位置补一段「规则展示契约（2026-12-23）」：
     `GameRuleDialog` 等按 `view`（存在时只读 view）→ `room` → 全局配置（客户端最近配置）→ 静态文案；
     好友房列表/牌桌「规则」入口与等待期 `roomSnapshot`；斗地主 HUD/结算按 `ddzRules`/`ddzHandRules`
     展示非默认偏差说明；结算数字仍只读服务端载荷；不本地计算；不新增线上字段。
     **不得**新增会被 `protocol-doc-sync` 当作消息/错误码的 `| 数字 | \`message\` |` 表格行。
   - `docs/games/doudizhu.md`：§4.4 末补 `GameRuleDialog`/HUD/结算规则说明口径（含 `ddz2`）；
     保持既有标题/关键词。
   - `docs/games/paodekuai.md`：好友房自定义规则段补展示入口（列表/牌桌规则弹层使用房间/本局快照，
     无快照回落全局/静态；不本地计算）；避免写出 `game.paodekuai.<字段>` 行或与默认值冲突的表格行，
     不改变既有 `doc-sync` 断言点。
   - `docs/games/mahjong.md`：仅 §8.1 追加一句：有房间/对局快照时规则弹层用快照、不套大厅换三张选项；
     不修改 §9「首版不做」、不修改 §8 键计数、不加入旧键名。
   - `docs/superpowers/plans/deviation-ledger.md`：在末尾新增「好友房规则展示对齐（2026-12-23）」条目：
     交付、入口/来源优先级、严格 view 优先、不本地计算、测试与验证结果、已知边界（大厅/顶部全局无房间
     上下文、缓存陈旧、等待期刷新回落、旧 game-service 不回读 room、PdkSettlement/MahjongSettlement 不改）；
     注明上一片 D18 规则展示边界已由本片关闭。
2. 更新 spec/plan 状态与审查记录：
   - spec：状态改为「已实现」；审查记录补充计划对抗/代码审查结论与验证结果；
   - plan：任务全部 `[x]`，补「计划审查记录」「完成/验证记录」。
3. 全量验证（按顺序，记录真实输出）：
   - `pnpm -C apps/client test`（全量；若 `test/app-endpoint.test.ts` 仍为既有环境失败，如实记录，
     不得掩盖新增失败）
   - `pnpm -C apps/client run lint`（`vue-tsc --noEmit`）
   - `pnpm -C packages/shared test`（含 `mahjong/doc-sync.test.ts`；如 paodekuai doc-sync 位于 shared 一并跑）
   - `pnpm -C apps/client exec vitest run test/protocol-doc-sync.test.ts test/source-boundary.test.ts`
     （已含在全量中，复核文档/源码闸）
   - `git diff --check`（无空白错误）；若 `scripts/ledger-counts.mjs` 存在则运行复核台账计数。
4. `git status --short` 核对只包含本片文件 + 既有 `M AGENTS.md`（不触碰）；若发现其他文件变动立即排查。
5. 提交文档 + spec/plan：`git add` 仅本片文档与 spec/plan；
   commit `docs: 好友房规则展示对齐文档与验证记录`（带 attribution）。
6. 交付报告：变更内容/最终行为、验证证据（文件/用例数/结果、vue-tsc、shared）、提交 SHA 范围、
   是否推送/部署（均否）、已知边界与另立片事项（含旧 spec D18 边界已由本片关闭）。

---

## 计划审查记录

### 2026-12-23 独立计划对抗审查

结论：**阻断 3 / 高 7 / 低 8**，已全部修订进计划（并同步 spec 审查记录）：

- **阻断-1（麻将 parser 默认值陷阱）**：Task 2 明确 `parseMahjongForDisplay` 先做 `isObject` +
  `preset`/`sx` 原始守卫，禁止把 `undefined`/`null`/`{}` 交 parser；补旧房无快照、`null`/`{}`、
  sx 缺 `sx`、view 缺麻将快照测试。
- **阻断-2（类型导入与二人民兵夹具）**：Task 5/6 明确 `DdzRulesConfig`/`DdzHandRulesConfig`/
  `PdkRulesConfig` 从 protocol 导入；不存在 `Ddz2SettlementResult`，二人端到端使用
  `DdzSettlementResult` + `playerCount:2` + 零和 `FIXTURE_TWO` 形状与合法 `Ddz2PlayerView`。
- **阻断-3（文案契约冲突/全文 `×2` 断言）**：Task 4 弹层断言改 `三带一：关闭` 等弹层文案；
  Task 1 断言限定被改写行，静态 `【叫抢地主】` 的 `×2` 行保留，不做全文 `not.toContain('×2')`。
- **高-1（vue-tsc 类型）**：Task 2 写明 `modeKey` 字符串守卫、`mode.description ?? ''`、`GameView`
  按玩法窄化与类型导入，并在 Task 2 跑 `pnpm -C apps/client run lint`。
- **高-2（非法 view 回退 room/room 形状）**：统一 `hasViewProp` 占用来源、失败不读 room；
  增加 `isRoomInfoLike`（`code` 字符串）与旧房 profile 标签锁定；补对应测试。
- **高-3（麻将夹具/区分性值）**：Task 2 要求完整 `MahjongRulesConfig`/`SxRulesInput` 夹具与相反全局值，
  补跨玩法/默认快照优先级测试。
- **高-4（REST join 回包与 WS ack）**：Task 3 修正 `seated.data` 即 `RoomInfo`，补手动 ack WS
  `room.join`、route 区分三类请求、顶部规则清空在弹层开着时触发。
- **高-5（牌桌等待/切换 view/分支接线）**：Task 4 补相同 roomCode 实时切换、换房关闭、Pdk/Mahjong
  分支 `@rules` 源码断言、`.notice-stack` 存在证明与限定规则块 CSS 断言。
- **高-6（结算/HUD 结构）**：Task 5 先证 `.table__settlement` 渲染、合法二人视图、Pdk 分支不传
  props；Task 6 断言 `.table__hud-wrap > .table__rules-note` 且 `.table__hud` 不含说明、单边/坏对象用例。
- **高-7（代码审查任务/提交顺序）**：新增 Task 0（spec/plan 先提交）与 Task 6.5（独立代码审查
  BASE..HEAD、Critical/Important 修复与提交）。
- **低优先级**：Task 1 补 helper 边界、Task 3 补回归命令、Task 4 `.table__rule-dialog` 局部 z-index
  不改变 lobby/game 通知层级、Task 7 doc-sync 规避与 `git diff --check`/ledger 脚本、旧 spec D18
  关闭说明。

## 代码审查记录（独立 reviewer，8e9d15d..24005d8）

- 结论：无 Critical；Important 5 / Minor 5。
- Important 处置：
  1. 手拼麻将复合 `modeKey` → 改用 `modeKeyOf` 单源（`24005d8`）。
  2. 非法 view 下仍套大厅换三张选择 → 条件收紧为 `!ctx && !hasViewProp` + 回归测试。
  3. DDZ 四带二关闭文案自指 → 改为「关闭（两张带牌随四带二关闭）」+ 单测 + spec 同步。
  4. Task 7 文档/完成记录/全量验证 → 已补 4 份文档 + 台账 + spec/plan 记录并执行验证。
  5. 测试判别力缺口 → 补 WS ack 前不写快照、`data` 缺失、`createAndJoin`、view 麻将/sx
     不套大厅选择、非法 view、table view 覆盖 roomSnapshot、DDZ 四带二关闭用例。
- Minor 处置：稀疏麻将快照完整键守卫（sx 区分 `SxRulesInput`）+ 测试；陈旧注释同步；
  HUD 多偏差提示行未做真浏览器视觉走查登记为已知边界；helper 静态子句锚点由测试锁定；
  并行提交 `08ac95e` 非本片，未触碰未回滚。

## 完成与验证记录（2026-12-23）

- 本片提交：`47e2814`（spec/plan）、`855b2ce`（helper）、`067555e`（GameRuleDialog）、
  `42bbe9c`（store + game.vue）、`79ed67c`（MoreMenu + table 规则入口）、`4567292`（Settlement）、
  `49ea841`（DdzBoard HUD）、`24005d8`（代码审查修复）、收尾文档提交（本记录）。
- 验证：
  - `pnpm -C apps/client test`：167 passed + 2 skipped files（2371 passed / 2 skipped）；
    仅既有环境失败 `test/app-endpoint.test.ts`（`.mjs` SyntaxError，0 test，基线既有）。
  - `pnpm -C apps/client run lint`（`vue-tsc --noEmit`）：通过。
  - `pnpm -C packages/shared test`：70 files / 828 passed（含 `mahjong/doc-sync.test.ts`）。
  - `git diff --check`：无输出；`node scripts/ledger-counts.mjs`：§0 与 §1.x 逐区一致。
  - 工作区仅余既有 `M AGENTS.md`（未触碰）；未推送、未合 master、未部署。
