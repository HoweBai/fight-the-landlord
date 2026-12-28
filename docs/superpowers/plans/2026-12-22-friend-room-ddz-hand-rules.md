# 斗地主好友房牌型规则 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 在好友房创建时允许配置斗地主牌型规则（8 字段），并通过独立 `ddzHandRules` 房间/会话/视图/配置快照贯穿 3 人/2 人斗地主、shared 规则引擎、自动动作、机器人、客户端提示与表单；默认值保持标准规则行为不变。

**Architecture:** protocol 新增 `DdzHandRulesConfig` 契约、严格解析/稀疏覆盖/合并/形状守卫与规则感知的 `parseHand(cards, rules?)`；shared 在会话中保存完整快照，`findSmallestBeatingCards`/出牌/超时/托管/机器人特征投影全部规则感知；room-service/game-service 沿用上一片快照基础设施新增独立字段 `ddzHandRules`；robot-service 读 `features.ddzHandRules` 做规则决策与 DouZero 动作合法性自检；client 用 `/api/config` 基线做稀疏 diff 表单，提示/本地校验/播报用 `view.ddzHandRules` + protocol 函数。

**Tech Stack:** TypeScript monorepo（pnpm + turborepo）、NestJS、Vitest、Vue 3 / uni-app（客户端）、Redis（ioredis 测试替身）。

**Spec:** `docs/superpowers/specs/2026-12-22-friend-room-ddz-hand-rules-design.md`

## Global Constraints

- 只做本片：不改跑得快/麻将/山西 `pdkRules` / `mahjongRules` / `sxRules` 既有规则与表单；不改现有 `ddzRules`（计分）形状与语义。
- 线上出站字段一律用 `ddzHandRules`，**不得**使用禁出站键 `rules`；不加 admin 配置键、不改配置键计数/数据库/静态 admin 面。
- 默认值恒等于标准斗地主规则；旧房、旧会话、无快照路径行为逐字不变；缺省/形状非法客户端回落 `DEFAULT_DDZ_HAND_RULES`。
- 客户端是哑终端（M09/源码闸）：不得在客户端写死规则常量或实现牌型判定；提示/本地校验/音效只传视图快照给 protocol 规则函数；避免 `source-boundary` 禁词（`isStraight`/`isPair`/`isTriple` 等）。
- TDD：每个任务先写失败测试并确认红，再最小实现跑绿，再提交；提交信息末尾带
  `Co-Authored-By: Claude Code <noreply@anthropic.com>`。
- 不触碰既有未提交的 `AGENTS.md`；未明确要求不要推送/部署。
- 验证命令：protocol `pnpm -C packages/protocol test` / `lint`；shared `pnpm -C packages/shared test` / `lint`；room-service/game-service/robot-service/config-service 对应包 `test` / `lint`；client `pnpm -C apps/client test` / `lint`；conformance `pnpm -C tools/conformance test` / `lint`。
- 跨包构建纪律：下游包（shared 及所有 Nest 服务、client、conformance）运行时/类型检查读取上游 `dist/`；每个任务验绿前必须按依赖顺序构建上游（Task 1 后 `pnpm -C packages/protocol build`；Task 2 后 `pnpm -C packages/shared build`；Task 3–8 若上游未构建先构建）。不允许以未构建的旧 `dist` 判绿。
- 三类既有回归面必须同步更新而非删除断言：room meta Hash 字段集 13→14、config `/api/config` 精确对象、robot-service 既有 DouZero 夹具/指标注释。

## Review Focus

- DouZero 返回牌型/压牌不合当前规则，或**首出返回空数组**、`lastMoveMeta` 缺失时，robot-service 不得产出非法动作/非法 pass，必须回落规则引擎并得到规则感知合法动作；`source` 与指标语义不得漂移。
- 客户端在自定义 `straightMinLength`/`pairStraightMinLength`/禁用牌型下，提示、`cannotBeat`/本地合法性、音效必须与视图快照一致；旧视图缺字段回退标准；部分/坏规则对象不得静默关闭牌型。
- 快照生命周期：3 人/2 人建房、Room meta 读写、旧 Hash 缺字段、错玩法/坏 JSON、`loadSession` 两分支、`game.start` 在 `getSession` 前拒绝非斗地主字段、幂等复用/漂移 WARN、滚动混合版本不得把好房判坏。
- 自动动作：`findSmallestBeatingCards`、超时、托管在自定义规则下不得产出被禁牌型，且首出最小单张永远合法，不出现卡回合/非法 pass；shared 测试 spy 必须转发第三参数。
- 表单稀疏 diff：只发改动字段、计分与牌型独立、四带二联动、本地范围/整数校验失败不发请求、无改动省略字段（不改变既有 payload 断言）。

---

## Task 1: protocol 牌型规则契约与规则感知 `parseHand`

**Files:**
- Create: `packages/protocol/src/ddz-hand-rules.ts`
- Modify: `packages/protocol/src/rule.ts`、`packages/protocol/src/room-rules.ts`、`packages/protocol/src/views.ts`、`packages/protocol/src/config.ts`、`packages/protocol/src/rpc.ts`、`packages/protocol/src/robot.ts`、`packages/protocol/src/index.ts`
- Test: `packages/protocol/src/ddz-hand-rules.test.ts`（新）、`packages/protocol/src/room-rules.test.ts`

**Interfaces:**
- Produces（`@fight-the-landlord/protocol`）：
  ```ts
  export interface DdzHandRulesConfig {
    trioWithSingleEnabled: boolean;
    trioWithPairEnabled: boolean;
    airplaneWithWingsEnabled: boolean;
    fourWithTwoEnabled: boolean;
    fourWithTwoPairKickerAllowed: boolean;
    fourWithTwoPairsEnabled: boolean;
    straightMinLength: number;
    pairStraightMinLength: number;
  }
  export const DEFAULT_DDZ_HAND_RULES: Readonly<DdzHandRulesConfig>;
  export const DDZ_HAND_RULES_KEYS: readonly (keyof DdzHandRulesConfig)[];
  export const DDZ_STRAIGHT_MIN_RANGE: Readonly<{ min: 3; max: 12 }>;
  export const DDZ_PAIR_STRAIGHT_MIN_RANGE: Readonly<{ min: 2; max: 12 }>;
  export const DDZ_MAX_STRAIGHT_LENGTH: 12;
  export const DDZ_MAX_PAIR_STRAIGHT_LENGTH: 12;
  export const DDZ_MAX_PLANE_LENGTH: 12;
  export function parseDdzHandRules(input: unknown): DdzHandRulesConfig;
  export function resolveDdzHandRules(input?: Partial<DdzHandRulesConfig> | null): DdzHandRulesConfig;
  export function isDdzHandRulesConfig(value: unknown): value is DdzHandRulesConfig;
  export function parseDdzHandRoomOverrides(input: unknown): DdzHandRoomRulesOverrides;
  export function mergeDdzHandRoomRules(
    base: DdzHandRulesConfig,
    overrides: DdzHandRoomRulesOverrides,
  ): DdzHandRulesConfig;
  export type DdzHandRoomRulesOverrides = Partial<DdzHandRulesConfig>;
  export function parseHand(cards: Card[], rules?: Partial<DdzHandRulesConfig>): ParsedHand;
  ```
- 契约新增字段：`RoomInfo.ddzHandRules?: DdzHandRulesConfig`、`PlayerView.ddzHandRules?: DdzHandRulesConfig`、`Ddz2PlayerView.ddzHandRules?: DdzHandRulesConfig`、`ClientGameConfig.ddzHandRules?: DdzHandRulesConfig`、`StartGameRequest.ddzHandRules?: unknown`、`DdzRobotFeatures.ddzHandRules?: DdzHandRulesConfig`。
- 默认值：`trioWithSingleEnabled/ trioWithPairEnabled/ airplaneWithWingsEnabled/ fourWithTwoEnabled/ fourWithTwoPairKickerAllowed/ fourWithTwoPairsEnabled` 均 `true`，`straightMinLength=5`，`pairStraightMinLength=3`。
- `parseDdzHandRules`：`undefined` 返回默认副本；对象缺键补默认；未知键/非对象/数组/null/类型错/越界/非整数抛 `ProtocolError`。`resolveDdzHandRules` 只读白名单键并逐字段校验类型/范围：合法值覆盖默认，未知键忽略、非法值逐字段回落默认，不抛错、不改入参；`null`/`undefined` 返回默认副本。`isDdzHandRulesConfig` 要求键集精确 + 全部合法。

- [x] **Step 1: 写失败测试**（`ddz-hand-rules.test.ts` + `room-rules.test.ts`）
  - 默认值 `toEqual` 精确对象；`parseDdzHandRules(undefined)` 返回副本（修改不影响默认）；非法输入逐个断言抛错：`null`、`[]`、`'x'`、`{ nope: true }`、`{ trioWithSingleEnabled: 1 }`、`straightMinLength: 2/13/4.5/'4'`、`pairStraightMinLength: 1/13/2.5`。
  - `resolveDdzHandRules({ straightMinLength: 4 })` 返回其余布尔仍为 `true`、`pairStraightMinLength` 仍为 `3`；`resolveDdzHandRules(undefined)`/`resolveDdzHandRules(null)` 等于默认；`resolveDdzHandRules({ nope: true, straightMinLength: 1, trioWithSingleEnabled: 'no' as never } as never)` 返回默认值（未知/越界/错类型逐字段回落、不抛错、无 `nope` 键）。
  - `isDdzHandRulesConfig` 对默认 `true`；对缺键、未知键、越界、错类型 `false`。
  - `parseDdzHandRoomOverrides({ trioWithSingleEnabled: false, straightMinLength: 4 })` 只保留给出键；显式 `undefined` 字段忽略；未知键/越界/非对象抛错。`mergeDdzHandRoomRules({ ...DEFAULT_DDZ_HAND_RULES, pairStraightMinLength: 4 }, { straightMinLength: 6 })` 保留 `pairStraightMinLength:4` 并覆盖 `straightMinLength:6`；空覆盖返回默认。
  - `parseHand` 规则闸门（用 `const H = (...ranks: number[]): Card[] => ranks.map((r) => ({ r, s: 0 }))`）：
    - 默认 `parseHand(H(3,3,3,4))` 为 `TrioWithSingle`；`{ trioWithSingleEnabled: false }` 为 `Invalid`；`{ trioWithPairEnabled: false }` 下 `H(3,3,3,4,4)` 为 `Invalid`。
    - `{ airplaneWithWingsEnabled: false }`：`H(3,3,3,4,4,4,5,6)`（带单）、`H(3,3,3,4,4,4,5,5,6,6)`（带对）、`H(3,3,3,4,4,4,5,5,5,7,7,7)`（4 三张特判）均为 `Invalid`；`H(3,3,3,4,4,4)` 仍为 `Plane`。
    - 四带二组合：默认 `H(3,3,3,3,4,5)`/`H(3,3,3,3,4,4)` 均 `FourWithTwo`，`H(3,3,3,3,4,4,5,5)` 为 `FourWithTwoPairs`；`{ fourWithTwoEnabled: false }` 下两个 6 张为 `Invalid` 而 8 张仍 `FourWithTwoPairs`；`{ fourWithTwoPairKickerAllowed: false }` 下 2 单仍 `FourWithTwo`、带对 `Invalid`、8 张仍合法；`{ fourWithTwoPairsEnabled: false }` 下 8 张 `Invalid`、6 张仍合法。
    - 顺子/连对：`H(3,4,5,6)` 默认 `Invalid`，`{ straightMinLength: 4 }` 为 `Straight` length 4；`{ straightMinLength: 6 }` 下 `H(3,4,5,6,7)` `Invalid`、`H(3,4,5,6,7,8)` 合法；`H(3,3,4,4)` 默认 `Invalid`，`{ pairStraightMinLength: 2 }` 为 `PairStraight` length 2；`{ pairStraightMinLength: 4 }` 下 3 对非法、4 对合法。
    - 部分对象：`parseHand(H(3,3,3,4), { straightMinLength: 4 })` 仍为 `TrioWithSingle`（未被 falsy 关闭）；`parseHand(H(3,3,3,4), { trioWithSingleEnabled: false, straightMinLength: 4 })` 为 `Invalid`。
- [x] **Step 2: 跑红**
  Run: `pnpm -C packages/protocol exec vitest run src/ddz-hand-rules.test.ts src/room-rules.test.ts`
  Expected: FAIL（模块/导出不存在）。
- [x] **Step 3: 实现**
  - `ddz-hand-rules.ts`：类型/默认冻结/键表/范围上限常量/严格解析/`resolveDdzHandRules`/形状守卫；非对象清单一律 `ProtocolError`。
  - `rule.ts`：引入 `resolveDdzHandRules` 与类型；`parseHand` 第二可选参数并在入口归一；按 spec §3 给 `FourWithTwo`（master + pair kicker）、`FourWithTwoPairs`、`TrioWithSingle`、`TrioWithPair`、`PlaneWithSingles`（普通与 4 三张特判）、`PlaneWithPairs`、`Straight`、`PairStraight` 分支加闸门；分支顺序、`canBeat`、错误文案/格式不变。
  - `room-rules.ts`：新增 `DdzHandRoomRulesOverrides`、`parseDdzHandRoomOverrides`、`mergeDdzHandRoomRules`（引用 `ddz-hand-rules.ts` 的常量/解析器；不改现有 `DdzRulesConfig` 系列）。
  - `views.ts`/`config.ts`/`rpc.ts`/`robot.ts` 增加字段；`index.ts` 导出 `./ddz-hand-rules`。
- [x] **Step 4: 跑绿**
  Run: `pnpm -C packages/protocol build && pnpm -C packages/protocol test && pnpm -C packages/protocol lint`
  Expected: 全部 PASS；如既有 `config.test.ts`/`views.test.ts` 有精确键集断言随新增可选字段需要更新，按同任务修复合入。
- [x] **Step 5: 提交**
  ```bash
  git add packages/protocol/src/ddz-hand-rules.ts packages/protocol/src/rule.ts packages/protocol/src/room-rules.ts packages/protocol/src/views.ts packages/protocol/src/config.ts packages/protocol/src/rpc.ts packages/protocol/src/robot.ts packages/protocol/src/index.ts packages/protocol/src/ddz-hand-rules.test.ts packages/protocol/src/room-rules.test.ts
  git commit -m "feat(protocol): 斗地主好友房牌型规则契约与规则感知 parseHand" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
  ```

---

## Task 2: shared 规则感知出牌/自动动作/特征投影

**Files:**
- Modify: `packages/shared/src/ddz/types.ts`、`packages/shared/src/ddz/play.ts`、`packages/shared/src/ddz/features.ts`、`packages/shared/src/ddz2/types.ts`、`packages/shared/src/ddz2/play.ts`、`packages/shared/src/ddz2/autoplay.ts`、`packages/shared/src/rule/autoplay.ts`、`packages/shared/src/rule/rule.ts`
- Test: `packages/shared/src/rule/autoplay.test.ts`、`packages/shared/src/ddz/play.test.ts`、`packages/shared/src/ddz/features.test.ts`、`packages/shared/src/ddz2/play.test.ts`

**Interfaces:**
- Consumes Task 1：`DdzHandRulesConfig`、`DEFAULT_DDZ_HAND_RULES`、`resolveDdzHandRules`、`parseHand(cards, rules?)`、`DdzRobotFeatures.ddzHandRules?`。
- Produces：
  - `GameSession.ddzHandRules?: DdzHandRulesConfig`、`Ddz2Session.ddzHandRules?: DdzHandRulesConfig`。
  - `findSmallestBeatingCards(playerHand: Card[], opponentHand: ParsedHand | BeatTarget, rules?: Partial<DdzHandRulesConfig>): Card[] | null`（入口 `resolveDdzHandRules(rules)`）。
  - `buildPublicFeatures(session, seat)` 在 `session.ddzHandRules !== undefined` 时返回 `ddzHandRules` 字段（否则不出现该键）。

- [x] **Step 1: 写失败测试**
  - `rule/autoplay.test.ts`：
    - 自定义最短顺子：目标 `{ type: HandType.Straight, keyRank: 3, length: 4 }`，手牌 `4,5,6,7`，`rules={ straightMinLength:4 }` ⇒ 返回 `4,5,6,7`；默认规则（不传）⇒ `null`（4 张不合法）。另测 `pairStraightMinLength:2` 目标连对 length2 `3,3,4,4` 手牌 `4,4,5,5` ⇒ 返回 `4,4,5,5`。
    - `trioWithSingleEnabled:false`：目标 `TrioWithSingle` keyRank5，手牌 `7,7,7,3`（无炸弹）⇒ 返回 `null`；默认 ⇒ 返回 `7,7,7,3`。`trioWithPairEnabled:false` 同型（手牌 `7,7,7,4,4`）`null` vs 默认有解。
    - `airplaneWithWingsEnabled:false`：目标 `PlaneWithSingles` keyRank3 len2（`33344456`），手牌 `44455578` ⇒ `null`；默认 ⇒ 返回该 8 张；`PlaneWithPairs` 同理（手牌 10 张）。
    - 四带二：目标 `FourWithTwo` keyRank5（`5555+3+4`），手牌 `6666+7+8`：默认/`{ fourWithTwoEnabled:true }` 返回 6 张 `FourWithTwo`；`{ fourWithTwoEnabled:false }` 只返回 4 张炸弹 `6666`（合法炸弹兜底）而非 6 张；手牌 `6666+7+7` 且 `{ fourWithTwoPairKickerAllowed:false }` 只返回炸弹 `6666`，`true` 返回 6 张 `FourWithTwo`；目标 `FourWithTwoPairs` keyRank5 手牌 `6666+7+7+8+8`：`{ fourWithTwoPairsEnabled:true }` 返回 8 张 `FourWithTwoPairs`，`false` 返回炸弹 `6666`。
    - 部分规则对象：`findSmallestBeatingCards(hand, target, { straightMinLength: 4 })` 仍能用默认开启的其它牌型规则（例如目标 `TrioWithSingle` 时返回 4 张）——证明入口归一。
  - `ddz/play.test.ts`：
    - 将 `findSmallestBeatingCards` spy 改为转发全部参数：`const spied = ((...args: unknown[]) => { const result = engine(...args); if (engine.getMockImplementation()) return result; return actual.findSmallestBeatingCards(...(args as ...)); }) as ...`。
    - `handlePlayCards`：session 带 `ddzHandRules: { ...DEFAULT_DDZ_HAND_RULES, trioWithSingleEnabled:false }`，当前玩家出 `3334` 抛 `/不支持的牌型/`；`{ straightMinLength:4 }` 出 4 张顺子成功更新 `lastPlayedHand.type = HandType.Straight` 且 `length = 4`。
    - `handlePlayTimeout`：session 带 `straightMinLength:4`，`lastPlayedHand = { cards: 3456, type: Straight, keyRank:3, length:4 }`，手牌含 `4567` 且无炸弹 ⇒ 超时打出 4 张顺子（断言 spy 收到第三参数等于 session 规则，且返回值非 pass）。
  - `ddz2/play.test.ts`：`handleDdz2PlayCards` 用 `trioWithSingleEnabled:false` 拒绝 `3334`；`decideDdz2AutoAction` 与 `handleDdz2PlayTimeout` 均用 `straightMinLength:4` 跟 4 张顺子目标返回/打出 4 张（默认无解返回 `pass`）。
  - `ddz/features.test.ts`：`buildPublicFeatures` 对带 `ddzHandRules` 的 session 返回该对象（`toEqual` 完整规则）；无字段 session `not.toHaveProperty('ddzHandRules')`；坏形状（如 `{ nope:1 }` 或越界）session 也不投影该字段（`not.toHaveProperty('ddzHandRules')`，形状守卫 fail-safe）。
- [x] **Step 2: 跑红**
  Run: `pnpm -C packages/shared exec vitest run src/rule/autoplay.test.ts src/ddz/play.test.ts src/ddz2/play.test.ts src/ddz/features.test.ts`
  Expected: FAIL（类型/行为缺失）。
- [x] **Step 3: 实现**
  - `ddz/play.ts`：`handlePlayCards` 调 `parseHand(cards, session.ddzHandRules)`；`handlePlayTimeout` 跟牌与首出调用传 `session.ddzHandRules` 给 `findSmallestBeatingCards`。
  - `ddz2/play.ts`/`ddz2/autoplay.ts`：`handleDdz2PlayCards` 传规则给 `parseHand`；超时/`decideDdz2AutoAction` 传规则给 `findSmallestBeatingCards`。
  - `rule/autoplay.ts`：第三参数入口 `const r = resolveDdzHandRules(rules)`；`findSameTypeBeat` 按规则拒绝禁用类型；`takeRun` 最短长度按 `groupLen`（1→`r.straightMinLength`、2→`r.pairStraightMinLength`、3→2）；`takePlaneWithWings` 需 `r.airplaneWithWingsEnabled` 且自检 `parseHand(candidate, r)`；`takeFourWithKickers` 按 `fourWithTwoEnabled` / `fourWithTwoPairKickerAllowed` / `fourWithTwoPairsEnabled` 闸门；`takeTrioWithKickers` 按对应开关；炸弹/王炸/首出单张不变；确保禁用类型不会出现在候选里。
  - 两份 session 类型加可选字段；`rule/rule.ts` 重导出新增类型/默认值（按需）；`features.ts` 仅在 `session.ddzHandRules !== undefined && isDdzHandRulesConfig(session.ddzHandRules)` 时投影 `ddzHandRules`（坏形状不投影，客户端/robot 回落默认）。
- [x] **Step 4: 跑绿**
  Run: `pnpm -C packages/shared build && pnpm -C packages/shared test && pnpm -C packages/shared lint`
  Expected: 全部 PASS（原有 14 型/既有用例不回归；必须先 build 以便下游读取新 dist）。
- [x] **Step 5: 提交**
  ```bash
  git add packages/shared/src/ddz/types.ts packages/shared/src/ddz/play.ts packages/shared/src/ddz/features.ts packages/shared/src/ddz2/types.ts packages/shared/src/ddz2/play.ts packages/shared/src/ddz2/autoplay.ts packages/shared/src/rule/autoplay.ts packages/shared/src/rule/rule.ts packages/shared/src/rule/autoplay.test.ts packages/shared/src/ddz/play.test.ts packages/shared/src/ddz/features.test.ts packages/shared/src/ddz2/play.test.ts
  git commit -m "feat(shared): 斗地主牌型规则感知出牌与自动动作" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
  ```

---

## Task 3: room-service 建房校验、快照与开局传递

**Files:**
- Modify: `packages/room-service/src/rooms/rooms.dto.ts`、`rooms.controller.ts`、`rooms.service.ts`、`rooms.start.ts`
- Test: Create `packages/room-service/test/rooms-ddz-hand-rules.test.ts`；Modify `packages/room-service/test/rooms-meta.test.ts`、`rooms.service.test.ts`、`rooms-start-custom-rules.test.ts`

**Interfaces:**
- Consumes Task 1：`DdzHandRulesConfig`、`DEFAULT_DDZ_HAND_RULES`、`parseDdzHandRoomOverrides`、`mergeDdzHandRoomRules`、`parseDdzHandRules`。
- Produces：`CreateRoomDto.ddzHandRules?: Record<string, unknown>`；`RoomMeta.ddzHandRules?: DdzHandRulesConfig`；`RoomInfo.ddzHandRules?: DdzHandRulesConfig`；Redis Hash 字段 `ddzHandRules`（缺省 `''`）；`game.start` 载荷独立字段 `ddzHandRules`（与 `rules` 并列）。

- [x] **Step 1: 写失败测试**
  - 新建 `rooms-ddz-hand-rules.test.ts`（参考 `rooms-custom-rules.test.ts` 的 FakeRedis/helpers）：
    - create `{ mode:'practice', roomCode:'DDZH1', gameType:'doudizhu', ddzHandRules:{ trioWithSingleEnabled:false, straightMinLength:4 } }` ⇒ `created.ddzHandRules` 等于默认覆盖这两键；Hash `ddzHandRules` JSON 等于快照；`toRoomInfo` 输出 `ddzHandRules`、不出现 `ddzRules`；未读 `configCache`。
    - `ddzHandRules:{}` ⇒ 冻结默认快照；未传 ⇒ 无 `ddzHandRules` 键、Hash 写 `''`、`toRoomInfo` 不含该键。
    - 非法输入（`random` 模式、非 doudizhu、`null`/数组/字符串、未知键、`straightMinLength:2/13`、`pairStraightMinLength:1/13`、错类型）⇒ `BAD_PARAM` 且未写 `room:` Hash。补一条 controller ValidationPipe 非对象形状经服务层返回 `10001` 信封（参考已有规则覆盖测试；若已有 helper 直接复用）。
    - 2 人斗地主（`playerCount:2` + 开启 twoPlayer）带 `ddzHandRules` 可建房并冻结快照。
    - readMeta：删除 Hash `ddzHandRules` 字段（模拟旧房）⇒ `findOne` 正常返回且无该字段；错误 gameType 带字段 ⇒ 坏房 `null`；坏 JSON / 坏规则 ⇒ `null`；`toRoomInfo` 对非 doudizhu 的 room 不输出 `ddzHandRules`；缺省 `gameType` 写回不丢快照（如 `writeMeta` 内部测试或 create 后检查）。
  - `rooms-meta.test.ts`：Hash 字段集断言 13→14，加入 `ddzHandRules`（默认写入 `''`），`ROOM_META_KEYS` 同步；`rooms.service.test.ts` 的「恰好 13 个字段」/CAS 不变量断言更新为 14 并加入字段；**并更新 `:73` 的判别力探针 `Object.keys({ ...hash, players: '[]' }).length` 14→15**。
  - `rooms-start-custom-rules.test.ts`：`gameStartPayload` 类型加 `ddzHandRules?: unknown`；新增 3 人与 2 人用例：创建带 `ddzRules` + `ddzHandRules` 的房间 → `startRoom` → 载荷 `ddzHandRules` 等于快照、`rules` 计分快照不变；仅 `ddzHandRules` 时 `rules` 仍为 `undefined`/省略；仅 `ddzRules` 旧用例不变。
- [x] **Step 2: 跑红**
  Run: `pnpm -C packages/room-service exec vitest run test/rooms-ddz-hand-rules.test.ts test/rooms-meta.test.ts test/rooms.service.test.ts test/rooms-start-custom-rules.test.ts`
  Expected: FAIL。
- [x] **Step 3: 实现**
  - DTO：`ddzHandRules?: Record<string, unknown>`（`@IsOptional() @Allow()`）。controller `input` 白名单条件展开。
  - `rooms.service.ts`：新增 `RoomMeta`/`RoomInfo` 字段与 `META_FIELDS`/`OPTIONAL_META_FIELDS`；`writeMeta` 用 `(source.gameType ?? DEFAULT_GAME_TYPE) === 'doudizhu' && source.ddzHandRules !== undefined ? JSON.stringify(...) : ''`；`readMeta` 非空时校验 `gameType==='doudizhu'`、JSON、`parseDdzHandRules`，失败记 error 返回 `null`；`toRoomInfo` 用归一 gameType 条件输出；`create` 入参 `ddzHandRules?: unknown`，在既有玩法/人数/底分闸与 `ddzRules` 校验同区域：仅 `mode==='practice'` + `gameType==='doudizhu'`，否则 `10001`「仅斗地主好友房支持自定义规则」；`parseDdzHandRoomOverrides` + `mergeDdzHandRoomRules({ ...DEFAULT_DDZ_HAND_RULES }, overrides)`，错误 `10001`；有覆盖才写 meta；顺手修正 `CANCEL_IF_WAITING_LUA` 等陈旧「九个字段」注释。
  - `rooms.start.ts`：`startAndAnnounce` 参数新增 `ddzHandRules: DdzHandRulesConfig | undefined`；`game.start` 载荷条件展开 `ddzHandRules`（独立于 `rules`）；`startRoomOutcome` 读 `room.ddzHandRules` 并在 3 人/2 人斗地主路径传入（pdk/麻将/sx 传 `undefined`，无快照旧房省略键）。
- [x] **Step 4: 跑绿**
  Run: `pnpm -C packages/protocol build && pnpm -C packages/shared build && pnpm -C packages/room-service test && pnpm -C packages/room-service lint`
  Expected: 全部 PASS；既有 `rooms-custom-rules` / pdk / mahjong / sx / ddzRules 用例保持。
- [x] **Step 5: 提交**
  ```bash
  git add packages/room-service/src/rooms/rooms.dto.ts packages/room-service/src/rooms/rooms.controller.ts packages/room-service/src/rooms/rooms.service.ts packages/room-service/src/rooms/rooms.start.ts packages/room-service/test/rooms-ddz-hand-rules.test.ts packages/room-service/test/rooms-meta.test.ts packages/room-service/test/rooms.service.test.ts packages/room-service/test/rooms-start-custom-rules.test.ts
  git commit -m "feat(room-service): 斗地主好友房牌型规则快照与开局传递" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
  ```

---

## Task 4: game-service 会话/视图/加载校验/机器人回退

**Files:**
- Modify: `packages/game-service/src/games/runtime.ts`、`packages/game-service/src/game/game.service.ts`、`packages/game-service/src/games/ddz/runtime.ts`、`packages/game-service/src/games/ddz2/runtime.ts`、`packages/game-service/src/game/view.builder.ts`、`packages/game-service/src/games/ddz2/view.ts`
- Test: `packages/game-service/test/ddz2-runtime.test.ts`、`packages/game-service/test/game.robot.test.ts`；Create `packages/game-service/test/ddz-hand-rules.test.ts`（或扩展现有 ddz runtime/view 测试）

**Interfaces:**
- Consumes Task 1/2：`CreateGameInput.ddzHandRules`、`session.ddzHandRules`、`buildPublicFeatures().ddzHandRules`、规则感知 autoplay。
- Produces：`game.start` 仅允许 doudizhu 携带 `ddzHandRules`（`getSession` 之前校验、`10001`）；会话/视图 `ddzHandRules`；`loadSession` 两分支校验；自动动作/机器人兜底使用会话规则；`buildRobotInput` 的特征与视图携带快照。

- [x] **Step 1: 写失败测试**
  - `ddz-hand-rules.test.ts`（使用 `DdzRuntime`/`Ddz2Runtime`/`GameService` 与 fake redis，参考现有 `ddz2-runtime.test.ts`）：
    - `DdzRuntime.create`：`ddzHandRules: { trioWithSingleEnabled:false }` ⇒ `session.ddzHandRules` 等于默认覆盖；无字段 ⇒ 无属性；非法（未知键/越界）⇒ 抛 `ProtocolError`。`Ddz2Runtime.create` 同。
    - 视图：有快照 ⇒ `view.ddzHandRules` 等于会话快照（3 人 `DdzRuntime.buildView` 与 2 人 `Ddz2Runtime.buildView`）；无快照 ⇒ `not.toHaveProperty('ddzHandRules')`。
    - `applyAction`：房间会话带 `{ trioWithSingleEnabled:false }`，状态 playing/当前玩家 0、手牌 `3334`、首出 ⇒ 出牌抛 `/不支持的牌型/`；带 `{ straightMinLength:4 }`，手牌 `3456`、首出 ⇒ 出牌成功且 `lastPlayedHand.type===Straight,length===4`。
    - `autoAction`：session 带 `straightMinLength:4`、`lastPlayedHand` 为 4 张顺子 keyRank3，手牌 `4567` ⇒ 返回 `play` 4 张；无规则默认 ⇒ `pass`。`Ddz2Runtime.autoAction` 同理（目标/手牌按 2 人字段）。
    - `onTimeout`（或 `handlePlayTimeout` 集成）：带自定义规则超时得到规则感知动作而非非法牌型。
  - `ddz2-runtime.test.ts`：新增 2 人早退 `loadSession` 校验：Redis 中 2 人会话 JSON 带非法 `ddzHandRules`（如 `{ nope: true }`）⇒ `loadSession` 返回 `null`；合法快照 ⇒ 读回保留；无字段旧会话可读。
  - 3 人 `loadSession` 同型：合法/非法/无字段；另建一个 `gameType:'mahjong'` 但带 `ddzHandRules:{ nope:1 }` 的 Redis 会话 JSON ⇒ `loadSession` 不被该字段误杀（返回非 null / 不因字段抛错；至少不因 `ddzHandRules` 变成 null；可按现有麻将会话最小夹具构造）。
  - `startGame`：非斗地主（如 `gameType:'paodekuai'`）携带 `ddzHandRules:{}`（新房间）⇒ `GameError BAD_PARAM (10001)`；先在测试 registry 注册 `PdkRuntime`（或直接向 `redisDouble` 写合法 pdk 会话）成功启动一个 paodekuai 房间，再次 `startGame` 同 roomCode 携带 `ddzHandRules:{}` ⇒ 仍 `10001`（验证校验在 `getSession` 之前，而非幂等复用早退；注意 `ddz2-runtime.test.ts` 默认只注册 Ddz/Ddz2，需按需注册 PdkRuntime）。合法 doudizhu 携带 ⇒ 会话/视图含快照；幂等重试不同 `ddzHandRules` 不抛错且保留首个快照（可断言会话快照不变/日志 WARN）。
  - `game.robot.test.ts` 新用例：playing 3 人机器人房（当前行动者为机器人），会话带自定义 `straightMinLength:4`，跟牌目标为 4 张顺子（keyRank3 length4，手牌含 `4,5,6,7,9`），`robotClient.decide` 返回非法牌（如不在手的 `[17]`）⇒ 走 game-service 规则引擎回退（规则感知）实际打出 4 张顺子（若 `autoAction` 漏传规则，标准规则无 4 张顺子解会走 pass/非法，用例可判别）；同时断言收到的 `RobotDecideRequest.features.ddzHandRules` 等于会话快照、`view.ddzHandRules` 也存在。另可用 `trioWithSingleEnabled:false` 首出返回 `[3,3,3,4]` 作为自检拒绝补充用例（主判据是上面跟牌用例）。再测 `robotClient.decide` 返回合法自定义规则牌被采用（正对照，如自定义 `straightMinLength:4` 时返回 4 张顺子）。
- [x] **Step 2: 跑红**
  Run: `pnpm -C packages/game-service exec vitest run test/ddz-hand-rules.test.ts test/ddz2-runtime.test.ts test/game.robot.test.ts`
  Expected: FAIL。
- [x] **Step 3: 实现**
  - `runtime.ts` `CreateGameInput` 加可选 `ddzHandRules?: unknown`。
  - `game.service.ts`：`startGame` 在 `parseGameType/playerCount/supportsPlayerCount/variant` 之后、`getSession` 之前校验非 doudizhu 携带 `ddzHandRules` ⇒ `GameError(ErrCode.BAD_PARAM, ...)`；传入 `runtime.create({..., ddzHandRules: dto.ddzHandRules})`；幂等复用分支对 `existing.ddzHandRules` 与 `dto.ddzHandRules` JSON 差异 WARN（保留首快照，不拒绝）。`loadSession` 二人早退分支解析存在则 `parseDdzHandRules`；3 人分支仅 `(session as {gameType?: string}).gameType === 'doudizhu'` 且字段存在时解析；错误由外层 catch 返回 `null`。
  - runtimes：`create` 若 `input.ddzHandRules !== undefined` 则 `session.ddzHandRules = parseDdzHandRules(input.ddzHandRules)`；`DdzRuntime.autoAction` 传 `session.ddzHandRules`；`Ddz2Runtime` 通过 shared 自动读取。
  - views：`if (session.ddzHandRules) view.ddzHandRules = session.ddzHandRules`（两处）。
- [x] **Step 4: 跑绿**
  Run: `pnpm -C packages/protocol build && pnpm -C packages/shared build && pnpm -C packages/game-service test && pnpm -C packages/game-service lint`
  Expected: 全部 PASS。
- [x] **Step 5: 提交**
  ```bash
  git add packages/game-service/src/games/runtime.ts packages/game-service/src/game/game.service.ts packages/game-service/src/games/ddz/runtime.ts packages/game-service/src/games/ddz2/runtime.ts packages/game-service/src/game/view.builder.ts packages/game-service/src/games/ddz2/view.ts packages/game-service/test/ddz-hand-rules.test.ts packages/game-service/test/ddz2-runtime.test.ts packages/game-service/test/game.robot.test.ts
  git commit -m "feat(game-service): 斗地主牌型规则会话快照与视图/校验" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
  ```

---

## Task 5: robot-service 规则来源、DouZero 合法性自检与首出兜底

**Files:**
- Modify: `packages/robot-service/src/robot/bot.player.ts`、`packages/robot-service/src/robot/robot.metrics.ts`
- Test: `packages/robot-service/test/robot.decide.test.ts`、`packages/robot-service/test/bot.player.test.ts`（需检查并更新首出空数组夹具）

**Interfaces:**
- Consumes Task 1/2/4：`DdzHandRulesConfig`、`DEFAULT_DDZ_HAND_RULES`、`isDdzHandRulesConfig`、`parseHand`、`canBeat`、`findSmallestBeatingCards`、`DdzRobotFeatures.ddzHandRules`。
- Produces：robot-service 规则优先级 `features.ddzHandRules`（形状合法）→ `view.ddzHandRules`（兼容旧过渡）→ 默认；`decidePlay` 对 DouZero 空数组/非法牌型/压不过执行自检与规则引擎回落；`ruleDecide` 规则感知。

- [x] **Step 1: 写失败测试**
  - 更新 `robot.decide.test.ts` 既有夹具：`request()` 默认手牌 `[5,6,9]`、跟单张 7；把返回 `[5]` 的 DouZero mock 改为合法可压 `[9]` 并同步断言（含 beginner/模型测试）；保留/新增一条显式自检用例：`getMove` 返回 `[5]` ⇒ `{ kind:'play', cards:[9], source:'rule' }`（旧夹具转为判别力用例）。
  - 新增用例：
    1. 自定义 `features.ddzHandRules = { ...DEFAULT_DDZ_HAND_RULES, straightMinLength: 4 }`，view 目标 4 张顺子（`recentActions` 与 `features.lastMoveMeta={type:HandType.Straight,keyRank:3,length:4}`），手牌 `[4,5,6,7]`：DouZero 抛错 ⇒ 规则引擎返回 4 张顺子（证明 `ruleDecide` 传规则）。
    2. 自定义 `trioWithSingleEnabled:false`：首出（`lastMoveMeta:null`），手牌 `[3,3,3,4,9]`，DouZero 返回 `[3,3,3,4]`（标准合法但自定义非法）⇒ 自检拒绝，回落规则引擎返回最小单张 `[3]`，`source='rule'`。
    3. 首出空数组：同上首出夹具，DouZero 返回 `[]` ⇒ 回落规则引擎 `{kind:'play',cards:[3],source:'rule'}`（**不是** pass）；跟牌空数组仍保持既有用例 `{kind:'pass',source:'douzero'}`。
    4. `lastMoveMeta` 缺失（`features({ lastMoveMeta: undefined as never })`）：不抛错；空数组按首出回落规则引擎；非空合规则牌可正常处理（按首出，不做 `canBeat`）。
    5. 规则来源优先级（冲突值验证）：features `straightMinLength:4` 与 view `straightMinLength:5` 冲突，跟 4 张顺子目标、手牌 `4,5,6,7`、DouZero 抛错 ⇒ 规则引擎出 4 张顺子（features 获胜；若 view 获胜会无解 pass）；features 缺省、view `straightMinLength:4` ⇒ 出 4 张顺子（view 回退生效）；features 与 view 都缺/坏形状 ⇒ 默认标准（同目标无解 pass，或 disabled 三带一夹具）。
    6. 合法 DouZero 动作仍 `source='douzero'`（既有 ① 用例保留）。
  - `robot.metrics.ts` 注释更新（`douzero_invalid_cards` 覆盖「不在手 / 牌型非法 / 压不过 / 首出空 pass」）。
  - `bot.player.test.ts` 中 `makePlayer(async () => [])` + 默认 `lastMoveMeta:null` 的既有夹具按新语义更新：若这些用例验证的是 DouZero 上下文捕获/其它行为，改为跟牌目标（`features({ lastMoveMeta: { type:1, keyRank:5, length:0 } })` 且 view 有对应 recentAction）让空数组仍是合法 pass；若保留首出则更新期望/注释为回落规则引擎，避免陈旧「空数组=pass」假设。
- [x] **Step 2: 跑红**
  Run: `pnpm -C packages/robot-service exec vitest run test/robot.decide.test.ts test/bot.player.test.ts`
  Expected: FAIL。
- [x] **Step 3: 实现**
  - `bot.player.ts` 引入 `DEFAULT_DDZ_HAND_RULES`/`isDdzHandRulesConfig`/`DdzHandRulesConfig` 与 `parseHand`/`canBeat`（从协议/共享稳定入口）；helper 选取实际手牌 `Card[]`（把现有 `isPlausible` 的多重集摘除重构为返回选中的 Card[] 或 null，保持「不在手」判据不变）。
  - `decidePlay`：读取规则与 `meta`；`cards.length===0` 时按 `meta === null || meta === undefined` 判断首出/缺失 ⇒ `douzero_invalid_cards` 回落 `ruleDecide`，否则返回 douzero pass；非空先在 `isPlausible` 失败时报 `douzero_invalid_cards` 回落；通过后 `parseHand(selected, rules)`，`meta !== null && meta !== undefined && !canBeat(parsed, meta)` 也报 `douzero_invalid_cards` 回落；保留失败指标恰一次与日志语义；`ruleDecide` 用同一规则调用 `findSmallestBeatingCards`，meta undefined 沿用既有一次性 WARN 并视为首出。避免把 `undefined` 传给 `canBeat`。
  - 更新 `robot.metrics.ts` 注释；确保 `robotDeferred`/其它逻辑不改。
- [x] **Step 4: 跑绿**
  Run: `pnpm -C packages/protocol build && pnpm -C packages/shared build && pnpm -C packages/robot-service test && pnpm -C packages/robot-service lint`
  Expected: 全部 PASS（含既有 gate 测试）。
- [x] **Step 5: 提交**
  ```bash
  git add packages/robot-service/src/robot/bot.player.ts packages/robot-service/src/robot/robot.metrics.ts packages/robot-service/test/robot.decide.test.ts packages/robot-service/test/bot.player.test.ts
  git commit -m "feat(robot-service): 斗地主牌型规则感知与 DouZero 合法性自检" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
  ```

---

## Task 6: config-service `/api/config` 下发牌型规则默认基线

**Files:**
- Modify: `packages/config-service/src/config/client-config.controller.ts`
- Test: `packages/config-service/test/client-config.test.ts`

**Interfaces:**
- Consumes Task 1：`DEFAULT_DDZ_HAND_RULES`。
- Produces：`/api/config` `games.doudizhu.ddzHandRules` 为默认副本；不新增配置键，顶层键数与 admin 计数不变。

- [x] **Step 1: 写失败测试**
  - `client-config.test.ts` 的 `games` 精确 `toEqual` 在 `doudizhu` 增加 `ddzHandRules: { ...DEFAULT_DDZ_HAND_RULES }`；另断言 `Object.keys(cfg).length` 仍为 23、`games.doudizhu.entryMultiplier` 等既有字段不变；`games.paodekuai`/`mahjong` 不含 `ddzHandRules`。
- [x] **Step 2: 跑红**
  Run: `pnpm -C packages/config-service exec vitest run test/client-config.test.ts`
  Expected: FAIL（缺字段）。
- [x] **Step 3: 实现**
  - `client-config.controller.ts` 引入 `DEFAULT_DDZ_HAND_RULES`，`games.doudizhu` 增加 `ddzHandRules: { ...DEFAULT_DDZ_HAND_RULES }`；不改配置读取与其它玩法。
- [x] **Step 4: 跑绿**
  Run: `pnpm -C packages/protocol build && pnpm -C packages/config-service test && pnpm -C packages/config-service lint`
  Expected: 全部 PASS。
- [x] **Step 5: 提交**
  ```bash
  git add packages/config-service/src/config/client-config.controller.ts packages/config-service/test/client-config.test.ts
  git commit -m "feat(config-service): 下发斗地主牌型规则默认基线" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
  ```

---

## Task 7: 客户端好友房斗地主牌型规则表单与稀疏提交

**Files:**
- Modify: `apps/client/src/net/rest.ts`、`apps/client/src/pages/game/game.vue`
- Test: `apps/client/test/friend-room-rules.test.ts`

**Interfaces:**
- Consumes Task 1/6：`DEFAULT_DDZ_HAND_RULES`、`isDdzHandRulesConfig`、`DdzHandRulesConfig`、`DdzHandRoomRulesOverrides`、`DDZ_STRAIGHT_MIN_RANGE`、`DDZ_PAIR_STRAIGHT_MIN_RANGE`、`ClientGameConfig.ddzHandRules`。
- Produces：`createRoom` 载荷 `ddzHandRules?`；`game.vue` 表单字段（`data-field` 精确同字段名）与稀疏 diff 构造；本地范围/整数校验；四带二 master 联动。

- [x] **Step 1: 写失败测试**（扩展 `friend-room-rules.test.ts`；`makeConfig` 增加可选 `ddzHandRules`）
  - 基线自定义：`ddzHandRules: { ...DEFAULT_DDZ_HAND_RULES, straightMinLength: 4, trioWithSingleEnabled: false }`，打开表单后 `Number(([data-field="straightMinLength"] as HTMLInputElement).value)` 为 4（或字符串 `"4"` 断言，按现有测试风格）、三带一 checkbox 未选；不改直接创建 ⇒ body 无 `ddzHandRules` 且无 `ddzRules`。**另测非默认依赖形状基线 `{ ...DEFAULT_DDZ_HAND_RULES, fourWithTwoEnabled:false, fourWithTwoPairKickerAllowed:true }`：表单 pairKicker 归一为未选，未改动直接创建 ⇒ body 仍无 `ddzHandRules`**（基线与表单都按有效值 `master && pairKicker` 归一）。
  - 稀疏 diff：将 `straightMinLength` 改 6、`trioWithSingleEnabled` 勾 true（`await flushPromises()` 后）⇒ body `ddzHandRules` 精确等于 `{ straightMinLength: 6, trioWithSingleEnabled: true }`，无 `ddzRules`；同时改计分与牌型 ⇒ body 同时含两个稀疏对象，各只含各自改动键。
  - 本地校验：`straightMinLength` 设 `2` 或 `13`、`pairStraightMinLength` 设 `1` 或 `13`（或非整数 `4.5`/空）⇒ 点击创建后无 POST，且出现 `game-error` 提示；合法边界 `3/12`、`2/12` 可发请求。
  - 四带二联动：默认基线下取消 `fourWithTwoEnabled` 并 `await flushPromises()` ⇒ `fourWithTwoPairKickerAllowed` 变为未选且 checkbox disabled，payload 同时含 `{ fourWithTwoEnabled:false, fourWithTwoPairKickerAllowed:false }`；再勾回 master 并 `await flushPromises()` ⇒ pairKicker 仍 false、可操作，payload 只含 `{ fourWithTwoPairKickerAllowed:false }`。
  - 重置按钮恢复服务端基线；切换/重开弹层重置。
  - 2 人斗地主模式（`supportedPlayerCounts` 含 2 并选 2 人）表单同样显示并可提交 `ddzHandRules`（按现有客户端选择人数 API 设置，参考已有 2 人/玩法表单测试）。
  - 既有计分 `ddzRules` 用例保持逐字通过。
- [x] **Step 2: 跑红**
  Run: `pnpm -C apps/client exec vitest run test/friend-room-rules.test.ts`
  Expected: FAIL。
- [x] **Step 3: 实现**
  - `rest.ts`：`createRoom` 载荷类型加 `ddzHandRules?: DdzHandRoomRulesOverrides`。
  - `game.vue`：`DdzFormState` 扩展 8 字段（数值 `number | string`）；初始 state 合并 `DEFAULT_DDZ_RULES` + `DEFAULT_DDZ_HAND_RULES`；`ddzHandBaseline` 保存**有效值归一**后的配置（`fourWithTwoPairKickerAllowed = base.fourWithTwoEnabled && base.fourWithTwoPairKickerAllowed`，其余照抄）；`resetDdzForm` 读取 `store.games.doudizhu?.ddzHandRules` 形状守卫失败回落默认，写入归一基线/表单（表单 `fourWithTwoPairKickerAllowed` 同归一）；watch `ddzForm.fourWithTwoEnabled` 关闭时强制 pairKicker=false（`{ flush: 'sync' }` 或测试 `flushPromises` 后断言）。
  - 新增 `buildDdzHandRulesPayload(): DdzHandRoomRulesOverrides | null`：用 protocol 范围常量 `validInt` 校验数值并报 `showGameError`（含范围数字来自常量）返回 null；与 `ddzHandBaseline` 逐字段比较，仅输出变化键（数值取数值类型），无变化返回 `{}`；计分构造器 `buildDdzRulesPayload` 保持既有行为。
  - `createAndJoin`：计分与牌型分别构造，任一返回 null 则释放 busy 中止；非空才写入对应 payload 并附加到 `rest.createRoom`。
  - 模板在 `.game__ddz-rules` 内增加复选框（三带一/三带二/飞机带翅膀/四带二/四带二带对/四带两对，`data-field` 精确）与数字输入（顺子最少张数/连对最少组数，`:min/:max` 引用 protocol 范围常量），`fourWithTwoPairKickerAllowed` 随 master `:disabled`。
- [x] **Step 4: 跑绿**
  Run: `pnpm -C packages/protocol build && pnpm -C apps/client exec vitest run test/friend-room-rules.test.ts && pnpm -C apps/client lint`
  Expected: PASS；`vue-tsc` 通过。
- [x] **Step 5: 提交**
  ```bash
  git add apps/client/src/net/rest.ts apps/client/src/pages/game/game.vue apps/client/test/friend-room-rules.test.ts
  git commit -m "feat(client): 好友房斗地主牌型规则表单与稀疏提交" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
  ```

---

## Task 8: 客户端提示/牌桌/播报读取视图规则快照

**Files:**
- Modify: `apps/client/src/game/hint.ts`、`apps/client/src/components/table/ddz/DdzBoard.vue`、`apps/client/src/audio/play-cues.ts`、`apps/client/src/stores/game.ts`、`apps/client/src/composables/useTableSound.ts`
- Test: `apps/client/test/hint.test.ts`、`apps/client/test/hint-crosscheck.test.ts`、`apps/client/test/play-cues.test.ts`、`apps/client/test/ddz-hand-rules-board.test.ts`（新，参考 `table-play-ui.test.ts` 的 DdzBoard 夹具；Step 5 一并提交）

**Interfaces:**
- Consumes Task 1/2：`DEFAULT_DDZ_HAND_RULES`、`isDdzHandRulesConfig`、`DdzHandRulesConfig`、`parseHand(cards, rules?)`、`canBeat`、范围/上限常量、`DdzPlayerView.ddzHandRules`。
- Produces：`buildBeatTarget(recentActions, mySeat, rules?: DdzHandRulesConfig)`、`suggestPlays(hand, target, rules?: DdzHandRulesConfig)`、`hasBeatablePlay(hand, target, rules?: DdzHandRulesConfig)`；`cueForPlay(cards, rules?: Partial<DdzHandRulesConfig>)`；store getter `ddzHandRules: DdzHandRulesConfig`；`DdzBoard` 视图快照派生 + 传参。

- [x] **Step 1: 写失败测试**
  - `hint.test.ts`：
    - 自定义顺子最短：`suggestPlays([3,4,5], null, {...DEFAULT, straightMinLength:3})` 含 `Straight` length 3（默认无）；`suggestPlays([4,5,6,7], {type:Straight,keyRank:3,length:4}, {...DEFAULT, straightMinLength:4})` 含 4 张顺子。
    - `buildBeatTarget` 传规则：recent `[3,4,5]` 别人出，`straightMinLength:3` 得到 `Straight length3`；默认得到 `Invalid`。
    - `hasBeatablePlay` 自定义：目标 `PairStraight keyRank10 length2`，手牌 `[3,3,4,4]`，`pairStraightMinLength:2` ⇒ `false`（默认因盲区保守返回 `true`）；同类目标 keyRank3 手牌 `[4,4,5,5]` ⇒ `true`；目标 4 张顺子 keyRank10，手牌 `[3,4,5,6]`，`straightMinLength:4` ⇒ `false`；目标 `TrioWithSingle` keyRank3，手牌 `[4,4,4,5]`，`trioWithSingleEnabled:false` ⇒ `false`（默认 `true`）；目标 `FourWithTwo` keyRank3，手牌 `[4,4,4,4,5,6]`，`fourWithTwoEnabled:false` ⇒ 候选四张是炸弹，`beats` 仍真（`true`）——说明禁用类型不产出但炸弹合法。（可按 hand 实际断言。）
  - `hint-crosscheck.test.ts`：把交叉验证 helper 支持传入 `rules`，且**同一 `rules` 必须同时用于 `hasBeatablePlay`、`bruteForceBeats` 的 `parseHand` 与目标解析/合法性约束**：对某规则下解析为 `HandType.Invalid` 的固定目标/随机目标跳过或单独作为「非法目标保守放行」用例，不放进“目标必须合法（`not.toBe(Invalid)`）”断言；新增参数化规则集合至少覆盖 `straightMinLength:3/6`、`pairStraightMinLength:2/4`、`trioWithSingleEnabled:false`、`fourWithTwoEnabled:false`、`fourWithTwoPairsEnabled:false`、`fourWithTwoPairKickerAllowed:false`、`airplaneWithWingsEnabled:false`；每组减少抽样组数或给用例加 `{ timeout: 20000 }`，避免 2^12 子集 × 多组规则超时；默认规则原有断言保持。断言零误杀/漏报（按 `hasBeatablePlay` 保守契约：只有确凿无解才 false）。
  - Board 测试（新 `ddz-hand-rules-board.test.ts`，参考 `table-play-ui.test.ts` 的 DdzBoard mount 夹具）：
    - 自定义顺子最短本地合法性：view 带 `ddzHandRules` `straightMinLength:4`，首出选 4 张 `3456` 时出牌按钮可用/触发 `play` emit；默认规则下同选牌不可出（按钮禁用/不 emit）。
    - 自定义规则下 pass-only：view 带 `ddzHandRules` `straightMinLength:4`，对手（`recentActions`）出一手合法 4 张顺子 `10,J,Q,K`（`buildBeatTarget` 按规则解析为 Straight length4 keyRank10），我方手牌 `3,4,5,6` 无炸弹/王炸 ⇒ `hasBeatablePlay=false`、`cannotBeat/passOnly` 生效（默认规则下目标 4 张解析 `Invalid` ⇒ `hasBeatablePlay` 保守 `true`，与自定义规则可判别）。
    - `trioWithSingleEnabled:false` 本地合法性：手牌含 `4,4,4,5`，选中这 4 张时 `isLegalLocal=false`/出牌不 emit（**不要**用 `3334` 作为 `recentActions` 目标测 pass-only：`buildBeatTarget` 对禁用牌型返回 `Invalid` 对象而 `hasBeatablePlay(Invalid)` 契约恒 `true`，该场景不会 pass-only）。
    - view 无 `ddzHandRules` 时回落默认标准行为（显式缺省用例）。
  - `play-cues.test.ts`：`cueForPlay([3,4,5], {...DEFAULT_DDZ_HAND_RULES, straightMinLength:3})` ⇒ `'Straight'`；默认规则 ⇒ `null`（原有测试保持）。
- [x] **Step 2: 跑红**
  Run: `pnpm -C apps/client exec vitest run test/hint.test.ts test/hint-crosscheck.test.ts test/play-cues.test.ts test/table-play-ui.test.ts`
  Expected: FAIL。
- [x] **Step 3: 实现**
  - `hint.ts`：三函数加规则参数（默认 `DEFAULT_DDZ_HAND_RULES`）；`parseHand(..., rules)`；`suggestPlays` 顺子枚举从 `rules.straightMinLength` 到 `run.length` 且 `len <= DDZ_MAX_STRAIGHT_LENGTH`（不新增连对/飞机/三带/四带候选）；`hasBeatablePlay` 目标长度边界用 `rules.straightMinLength`/`DDZ_MAX_STRAIGHT_LENGTH`、`rules.pairStraightMinLength`/`DDZ_MAX_PAIR_STRAIGHT_LENGTH`、飞机上限 `DDZ_MAX_PLANE_LENGTH`；不写死 5/3/10/12；避免 `source-boundary` 禁词命名；`beats` 传规则。
  - `DdzBoard.vue`：`ddzHandRules = computed(...)` 从 `props.view?.ddzHandRules` 守卫回落默认；`beatTarget`/`hintCandidates`/`cannotBeat`/`isLegalLocal` 全部传该 computed；其余本地判断结构不变。
  - `stores/game.ts`：新增 getter `ddzHandRules`（从 ddz view 取，守卫回落默认）并导入 protocol 符号；`audio/play-cues.ts`：`cueForPlay(cards, rules?)` 传 `parseHand`；`composables/useTableSound.ts` 对斗地主调用 `cueForPlay(newest.cards, store.ddzHandRules)`。
- [x] **Step 4: 跑绿**
  Run: `pnpm -C packages/protocol build && pnpm -C apps/client test && pnpm -C apps/client lint`
  Expected: 全部 PASS（含 source-boundary 源码闸与既有 table/hint 测试）。
- [x] **Step 5: 提交**
  ```bash
  git add apps/client/src/game/hint.ts apps/client/src/components/table/ddz/DdzBoard.vue apps/client/src/audio/play-cues.ts apps/client/src/stores/game.ts apps/client/src/composables/useTableSound.ts apps/client/test/hint.test.ts apps/client/test/hint-crosscheck.test.ts apps/client/test/play-cues.test.ts apps/client/test/ddz-hand-rules-board.test.ts
  git commit -m "feat(client): 斗地主提示/牌桌/播报读取本局牌型规则快照" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
  ```

---

## Task 9: 文档、conformance 字段集、偏差台账与全量验证

**Files:**
- Modify: `docs/games/doudizhu.md`、`docs/client-protocol.md`、`tools/conformance/src/slices/slice-07.2-hardening.ts`、`docs/superpowers/plans/deviation-ledger.md`
- 检查并更新：`packages/room-service/src/rooms/rooms.service.ts` 陈旧注释、其它 `slice-07.2-hardening.ts` 计数文案

**Interfaces:**
- Consumes 全部前置任务。

- [x] **Step 1: 文档更新**
  - `docs/games/doudizhu.md` §4 增补好友房 `ddzHandRules` 8 字段、默认值、四带二 3 开关语义/依赖、飞机带翅膀、顺子/连对最短长度、不开放项；§11 机器人观察更新为已有牌型/压牌自检 + game-service 权威裁判；§12.3/§12.5 说明二人共用同一 `ddzHandRules`、无机器人；实现现状表同步。
  - `docs/client-protocol.md` 增补建房 `ddzHandRules`（稀疏覆盖仅 practice+doudizhu，3/2 人）、`/api/config` `games.doudizhu.ddzHandRules`、`RoomInfo`/视图 `ddzHandRules`，明确不叫 `rules`。
  - conformance `ROOM_META_FIELDS` 增加 `'ddzHandRules'`（13→14）并更新所有写死字段数/注释文案（用 `rg -n "13|十三个|九个|nine" tools/conformance/src/slices/slice-07.2-hardening.ts packages/room-service/src/rooms/rooms.service.ts packages/room-service/src/rooms/rooms.seats.ts` 检查，含 `rooms.seats.ts` 的「恰好九个」陈旧注释）。
  - `deviation-ledger.md` 追加「好友房斗地主牌型规则（2026-12-22）」条目：交付、D15 发布顺序/滚动窗口/回滚降级（含旧无快照会话被新 game-service 幂等复用）、设计/计划审查与代码审查记录（待审查后补）、验证结果、已知边界（GameRuleDialog、旧客户端提示）。
- [x] **Step 2: 跑文档/机械闸相关测试**
  Run: `pnpm -C tools/conformance test && pnpm -C tools/conformance lint`
  Expected: PASS。
- [x] **Step 3: 提交**
  ```bash
  git add docs/games/doudizhu.md docs/client-protocol.md tools/conformance/src/slices/slice-07.2-hardening.ts docs/superpowers/plans/deviation-ledger.md packages/room-service/src/rooms/rooms.service.ts
  git commit -m "docs: 斗地主牌型规则文档、conformance 字段集与偏差台账" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
  ```

---

## Task 10: 全量验证

- [x] **Step 1: 逐包构建与测试**
  - `pnpm -C packages/protocol build && pnpm -C packages/protocol test && pnpm -C packages/protocol lint`
  - `pnpm -C packages/shared build && pnpm -C packages/shared test && pnpm -C packages/shared lint`
  - `pnpm -C packages/room-service test && pnpm -C packages/room-service lint`
  - `pnpm -C packages/game-service test && pnpm -C packages/game-service lint`
  - `pnpm -C packages/robot-service test && pnpm -C packages/robot-service lint`
  - `pnpm -C packages/config-service test && pnpm -C packages/config-service lint`
  - `pnpm -C apps/client test && pnpm -C apps/client lint`
  - `pnpm -C tools/conformance test && pnpm -C tools/conformance lint`
  - 预期：全部 PASS；如遇既有环境失败（如上一片 `apps/client/test/app-endpoint.test.ts`），如实记录并在最终报告说明。
- [x] **Step 2: 工作区检查**
  Run: `git status --short`
  Expected: 仅既有未提交 `AGENTS.md`（不得触碰）；其余已提交干净。
- [x] **Step 3: 计划/实现记录更新**
  - 在计划或台账补全验证数字；如审查/验证发现需改代码，补测试并追加提交（带 attribution）。

---

## 计划审查记录

### 2026-12-22 独立计划对抗审查

结论：阻断 1 / 高 3 / 低 9，均已处置：

- **阻断-1（逐任务验绿绕过构建）**：Global Constraints 增加跨包构建纪律；Task 1 Step 4 固定 `pnpm -C packages/protocol build && ...`；Task 2 Step 4 固定 `pnpm -C packages/shared build && ...`；Task 3–8 验绿命令均显式前置构建上游 protocol/shared。
- **高-1（Board pass-only 场景冲突）**：Task 8 Board 测试改为用合法自定义 4 张顺子目标测 pass-only（`straightMinLength:4`、对手 `10,J,Q,K`、手牌 `3,4,5,6`）；`trioWithSingleEnabled:false` 改测本地选 `4445` 非法；明确不把禁用牌型当作跟牌目标，保留 `buildBeatTarget` 对 Invalid 的既有契约。
- **高-2（hint-crosscheck 规则参数化）**：Task 8 明确同一 `rules` 同时作用于 `hasBeatablePlay`/`bruteForceBeats`/目标解析；非法目标跳过或单列保守放行；参数组新增 `fourWithTwoEnabled:false`、`fourWithTwoPairsEnabled:false`；减少抽样或加 timeout。
- **高-3（基线归一）**：Task 7 `ddzHandBaseline` 保存有效值归一后的配置（`master && pairKicker`），补「基线 `fourWithTwoEnabled:false` + `fourWithTwoPairKickerAllowed:true` 未改动不发 `ddzHandRules`」测试。
- **低-1**：Task 3 点名更新 `rooms.service.test.ts:73` 的键数探针 14→15；Task 9 `rg` 覆盖 `rooms.seats.ts` 陈旧注释。
- **低-2**：Task 2 `buildPublicFeatures` 用 `isDdzHandRulesConfig` 守卫，坏形状不投影并补测试。
- **低-3**：`resolveDdzHandRules` 明确白名单键 + 逐字段类型/范围校验，非法值逐字段回落默认，补 null/越界/错类型测试。
- **低-4**：Task 5 列出更新 `bot.player.test.ts` 首出空数组夹具/注释。
- **低-5**：Task 4 robot 用例改为跟牌 4 张顺子目标以真正判别 `autoAction` 规则贯通。
- **低-6**：Task 4 明确 pdk 会话夹具需注册 `PdkRuntime` 或直写 Redis。
- **低-7**：Task 5 规则优先级测试给出冲突值（features 4 vs view 5）验证 features 获胜及 view 回退。
- **低-8**：Task 2 补 `handleDdz2PlayTimeout` 自定义规则用例；Task 8 crosscheck 补四带二主开关/四带两对开关。
- **低-9**：计划文件随设计/计划流程提交（本记录完成后 commit）；Task 8 测试文件统一为 `apps/client/test/ddz-hand-rules-board.test.ts` 并纳入 `git add`；Task 7 数值输入断言字符串/转数值，联动测试 `await flushPromises()`。

