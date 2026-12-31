# 第六批（非增长）：ConfigCache 配置快照一致性加固设计（payment / room / robot / currency）

- 日期：2026-12-31
- 分支：`dev`
- 状态：设计稿 v1.1（已完成独立对抗审查并修订，审查记录见 §10）
- 依据：
  - 紧急止血开关设计 `docs/superpowers/specs/2026-12-26-emergency-kill-switch-design.md` D16 / §8 H1
  - 偏差台账 `docs/superpowers/plans/deviation-ledger.md`「紧急止血开关片」已知边界/后续第 1 条
  - 参考实现：`packages/api-gateway/src/config/config-cache.service.ts`、
    `packages/user-service/src/config/config-cache.service.ts`（提交 `e28b4de`、`0a328c3`）
  - 参考测试：`packages/api-gateway/test/config-cache.test.ts`、
    `packages/user-service/test/config-cache.test.ts` 的版本守卫用例

---

## 1. 背景与问题

### 1.1 现状

六个消费服务（api-gateway / user-service / payment / room / robot / currency）各有一份
同构的 `ConfigCacheService`：启动拉 `config.snapshot` 全量进进程内快照、订阅
`config:changed` 推送重拉、60s 安全网无条件重拉；刷新失败保留 last-good。

紧急止血片（2026-12-26）为 gateway 与 user-service 两份加了**按 key 版本单调守卫**
（`appliedKeyVersions = new Map<string, number>()`），其余四个服务（payment / room /
robot / currency）仍是无条件整体替换：

```ts
this.snapshot = res.config;
```

### 1.2 风险

`refreshOnce()` 可由启动重试、`config:changed` 推送、60s 安全网、room 的
`baseScoreLevels()` 空缓存即时拉并发触发；不同请求的响应可乱序到达（网络/事件循环/
下游处理抖动）。无版本守卫时，迟到旧快照会整体覆盖已应用的新值——例如：

- 支付：运维刚关 `pay.rechargeEnabled` 止血，安全网/推送并发下旧响应把开关翻回 `true`；
- 房间：`game.*.enabled` / 场次开关 / 底分档位表被旧快照回退；
- 机器人：`ruleFallback` / 回收周期 / 技能分布被回退；
- 货币：`currency.reliefEnabled` / 金额 / 门槛被回退。

最坏影响持续到下一次成功刷新（≤60s 安全网，或更久若配置中心抖动）。这与
`ConfigCache`「配了就能热生效、last-good 不倒退」的承诺冲突。

### 1.3 本设计要回答的问题

- 用全局 `res.version` 单调还是**按 key** 版本单调？
- 同版本响应是否允许应用？旧版本单个 key 如何与较新 key 合并？
- 没有任何 key 更新时，哪些副作用必须**不发生**（快照替换、日志、重试定时器、
  首次等待、`warnedWhileEmpty`）？
- 首次成功（快照尚为 `null`）与空快照语义如何保持？
- 四个服务如何落地才能与既有同构克隆纪律、不跨服务 import 约束一致？

---

## 2. 目标与非目标

### 2.1 目标

1. payment / room / robot / currency 四个服务的 `ConfigCacheService` 补齐**按 key 版本单调
   守卫**：旧版本 cell 被忽略，不回退已应用的值；并发乱序（推送 / 安全网 / 启动重试 /
   即时拉）不再把快照回退到旧值。
2. 合并语义、stale 分支副作用、首次成功与既有 last-good / 重试 / 安全网 / 关停闸语义与
   gateway / user-service 参考实现一致。
3. 每个服务补 TDD 测试覆盖：安全网/推送旧版本晚到、deferred 并发乱序、同版本允许刷新、
   快速切换终态、stale 不重置空窗告警状态、两键交替写且同全局 MAX 下按 key 合并。
4. 同步四个服务里过时的类头/方法注释；同步偏差台账、止血 spec 残余说明与 `docs/design.md`
   配置读路径描述。

### 2.2 非目标（明确不做）

- **不新增**配置键、错误码、DB 迁移；**不改** config-service 广播协议（仍为
  `config:changed` + 全量快照，每键带 `version`，全局 `version = MAX(每键)`）。
- **不改** gateway / user-service 已修实现与测试；不把它们的行为作为跨服务 import。
- **不抽取**共享包/公共模块（不引入跨服务 import；保持六份同构克隆的既有形态）。
- **不改** `refreshOnce` 之外的方法（订阅、安全网、重试、关停闸、日志分源、getter 语义）。
- **不改弱**任何既有测试断言；不重构无关代码。
- **不做**配置快照的跨进程/持久化共享缓存；不做 payload 增量更新或按键拉取。

---

## 3. 方案对比

| 方案 | 内容 | 优点 | 缺点 | 结论 |
|---|---|---|---|---|
| **A（推荐）** | 四服务各自按 key 版本单调守卫（与 gateway/user-service 参考实现逐段同构） | 与已上线参考实现行为一致；正确处理同全局 MAX 下两键交替写；改动面小、可逐服务回滚；不引入跨服务依赖 | 四份重复代码（与既有同构克隆纪律一致） | **采纳** |
| B | 抽公共包共享 `ConfigCacheService` 基类/工具 | 去重 | 引入跨服务 import/新包，震动六服务装配与测试，超本批范围 | 拒绝 |
| C | 只比较全局 `res.version < appliedVersion` | 实现更短 | 全局 version = 每键 MAX；两键交替写时旧快照可能携带更高/相同全局版本但单键版本更旧，仍会覆盖较新键（参考实现第一版被审查推翻的原因） | 拒绝 |

---

## 4. 决策表

| # | 决策 | 选择 | 理由 / 约束 |
|---|---|---|---|
| D1 | 版本维度 | **按 key**：`private readonly appliedKeyVersions = new Map<string, number>()` 记录每个 key 已应用的最高版本 | 快照全局 `version` 是各键 version 的 MAX；两次不同键写入可能共享同一全局 MAX。逐 key 比较才能既拒绝旧键又合并新键（参考实现 `0a328c3` 审查后的最终形态）。 |
| D2 | 比较语义 | 对 `res.config` 每个 `[key, cell]`：`cell` 缺失/undefined ⇒ 跳过；`prev = appliedKeyVersions.get(key)` 存在且 `cell.version < prev` ⇒ 跳过（保留当前快照中该键的值）；否则采用该 cell 并 `appliedKeyVersions.set(key, cell.version)`。**只拒绝 `<`，不拒绝 `<=`**：同版本允许应用 | 同版本刷新是重拉全量幂等行为（重试/安全网/推送重复到达）；`<` 才是“旧版本”。 |
| D3 | 合并语义 | `next = { ...current }`（`current = (this.snapshot ?? {})`）；逐键覆盖 `next[key] = cell`；**已有快照时仅当至少一个 key 被应用才**替换 `this.snapshot = next`（`snapshot === null` 的首次成功例外见 D5） | 单个旧快照里可能同时有较新键与较旧键；逐键合并避免整份丢弃较新键，也避免整份替换回退较旧键。缺失 cell（`undefined`/键不在 `res.config`）忽略，不删除已有键。 |
| D4 | stale 分支（`!appliedAny && this.snapshot !== null`） | `logger.warn(\`config snapshot ignored (stale version=${res.version}, no key newer)\`)` 后**直接 return** | 副作用必须全部不发生：不替换快照、不重置 `warnedWhileEmpty`、不清 `retryTimer`、不打 `config snapshot applied` 日志、不触发 `firstSnapshotResolvers`。 |
| D5 | 首次成功 / 空快照 | `this.snapshot === null` 时即使 `appliedAny === false`（例如首拉成功但 `res.config` 为空对象）也照常 `this.snapshot = next` 并走既有首成功路径 | 保持既有语义：`snapshot` 从 `null` 变为对象（可能 `{}`），唤醒等待者、清重试、复位告警、打 applied 日志；payment/currency 的 `hasSnapshot()` 变 `true`。room/robot **没有** `hasSnapshot()` 读面，本批不为测试新增方法。stale 判定只在已有快照时成立。 |
| D6 | 统一实现范围 | 四个服务各自在 `packages/{payment,room,robot,currency}-service/src/config/config-cache.service.ts` 的 `refreshOnce()` 内实现 D1–D5；**不改**其余方法；**不改** gateway/user-service | 不引入跨服务 import；保持六份同构克隆。各服务既有 `config snapshot applied` 日志后缀（version + 各自关键读数）保留不变。 |
| D7 | 注释同步 | 更新四个服务类头注释中过时的「版本不前进也换，简单优先」为按 key 版本单调守卫说明；同步 `refreshOnce` 方法注释（原「整体换缓存」→「按 key 版本单调合并」）与 `handleConfigChanged` 的「不比版本」措辞，明确版本守卫在 `refreshOnce` 按 key 比较 | 防止注释继续误导后续维护者（参考实现的「不解析 payload、不做增量」仍成立）。 |
| D8 | 日志与可观测性 | 沿用参考实现 warn 文案（逐字）：`config snapshot ignored (stale version=${res.version}, no key newer)`；不新增指标/字段 | 与 gateway/user-service 运维排障口径一致；stale 属异常但可自愈事件，不刷屏（每次 stale 响应一条）。 |
| D9 | 文档与台账 | 偏差台账「紧急止血开关片」已知边界/后续第 1 条改为已关闭（gateway/user 2026-12-26 已修、四服务本批已修、无 config 副本），保留其余 2–4 条残余，并注明第 1054 行全局版本口径已由同节代码审查收口按 key 订正；止血 spec 的 §1.2 第 5 条、D16、§5.3、§5.4、§7 对应行、§8 H1 与 §10 审查记录同步改为按 key 口径、去掉不存在的「config 副本」并加第六批收口注记；止血 plan 已知边界补一句收口注记；`docs/design.md` §7.5 读路径段补按 key 版本单调合并说明（限定「已有快照时无 key 更新才 warn」） | 残余对账清晰，不留「其他服务仍会回退」的过时结论。 |

---

## 5. 实现设计

### 5.1 四个服务 `refreshOnce()`（逐段同构参考实现）

```ts
/** 进程内快照（`null` = 从未拉到 —— 「拿不到」的定义见类注）。 */
private snapshot: ConfigSnapshot | null = null;
/** 已应用快照的每键版本（按 key 比较：同全局 MAX 下不同键写入可各自递增，防旧快照把较新键覆盖回旧值）。 */
private readonly appliedKeyVersions = new Map<string, number>();
```

```ts
/** 拉全量快照并按 key 版本单调合并进缓存（成功路径：通知/安全网/启动重试/即时拉共用）。 */
private async refreshOnce(): Promise<void> {
  const res = await this.client.snapshot();
  const incoming = res.config as Record<string, { value: unknown; version: number } | undefined>;
  const current = (this.snapshot ?? {}) as Record<string, { value: unknown; version: number }>;
  const next: Record<string, { value: unknown; version: number }> = { ...current };
  let appliedAny = false;
  for (const [key, cell] of Object.entries(incoming)) {
    if (!cell) continue;
    const prev = this.appliedKeyVersions.get(key);
    if (prev !== undefined && cell.version < prev) continue;
    next[key] = cell;
    this.appliedKeyVersions.set(key, cell.version);
    appliedAny = true;
  }
  if (!appliedAny && this.snapshot !== null) {
    this.logger.warn(`config snapshot ignored (stale version=${res.version}, no key newer)`);
    return;
  }
  this.snapshot = next as ConfigSnapshot;
  this.warnedWhileEmpty = false;
  // 首次成功 ⇒ 停掉启动重试（若已由安全网抢先成功，这里清掉的是一次多余的重试）。
  if (this.retryTimer !== null) {
    clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }
  // 各服务既有日志行保持不变（robot / currency / room / payment 的既有后缀）。
  this.logger.log(`config snapshot applied (version=${res.version}...)`);
  if (this.firstSnapshotResolvers.length > 0) {
    const resolvers = this.firstSnapshotResolvers;
    this.firstSnapshotResolvers = [];
    for (const resolve of resolvers) resolve();
  }
}
```

要点：

1. `incoming` 类型放宽为 `Record<string, { value: unknown; version: number } | undefined>`，
   `if (!cell) continue;` 忽略缺失 cell（与参考实现一致）。
2. 合并结果 `next` 是**新对象**，仅在有 key 应用时整体替换 `this.snapshot`；stale 分支保持
   `this.snapshot` 原引用不变。
3. `snapshot === null` 且 `incoming` 为空对象 ⇒ `appliedAny === false` 但走成功路径
   （D5），`this.snapshot = {}`、`hasSnapshot()` 变 `true`、等待者被唤醒。
4. 服务原有 `logger.log` 行不动（payment：`version`；robot：`version, ruleFallback, reclaimIntervalMs`；
   currency：`version, reliefEnabled`；room：`version, friendRoomEnabled, baseScoreLevels`），
   日志在 `this.snapshot = next` 之后输出，读数即新快照值。
5. 未改动 `onRefreshFailed` / `pullWithRetry` / `startSubscription` / `handleConfigChanged` 控制流 /
   `scheduleSafetyNet` / `onApplicationShutdown`。

### 5.2 注释同步（仅文档面）

- 类头「② 推送」段：把「收到通知 ⇒ 重拉全量换缓存（不做增量；版本不前进也换，简单优先）」
  改为说明「重拉全量并按 key 版本单调合并（不做增量；旧版本 cell 忽略、同版本允许刷新，
  防并发乱序旧快照覆盖较新值，见 2026-12-31 第六批设计）」。四个服务措辞同构。
- `refreshOnce` 方法注释：原「拉全量快照并**整体换缓存**」改为「拉全量快照并按 key 版本
  单调合并进缓存（成功路径：通知/安全网/启动重试/即时拉共用）」。
- `handleConfigChanged` 注释仍保留「不解析 payload、不做增量」，把「不比版本」改为
  「版本守卫在 `refreshOnce` 按 key 版本比较」。
- 不改其他既有注释语义（失败分层 / 日志分源 / 关停闸等原样保留）。

### 5.3 测试设计（四个服务各自 `test/config-cache.test.ts` 追加）

新增独立 `describe('ConfigCacheService 版本单调守卫（第六批）', ...)`，夹具复用文件既有
`makeClient` / `snapshotWith` / `redisState` / `ENV_KEYS`；新 describe 自带
`beforeEach/afterEach`：保存还原 env、清 `redisState`、`vi.useFakeTimers()/useRealTimers()`，
并**统一**安装 `createCapturingSink()` + `Logger.overrideLogger(createRedactingLogger(...))`
且 afterEach 还原 `new Logger()`（与既有主 describe 同款，避免用例 1–3 的 stale warn 泄漏到
控制台/污染进程级 logger）。
**按 key 版本夹具**：`snapshotWith(over, version)` 给同一快照所有键同一版本，无法构造
`{A: v3, B: v2}` 的同全局 MAX 响应；在测试文件内新增本地小夹具（照 gateway 参考测试手写
`ConfigSnapshotResponse`）：
```ts
function snapshotCells(
  cells: Record<string, { value: unknown; version: number }>,
  version: number,
): ConfigSnapshotResponse {
  return { config: cells as unknown as ConfigSnapshot, version };
}
```
`refreshOnce` 通过既有测试先例的类型断言调用：
`(cache as unknown as { refreshOnce(): Promise<void> }).refreshOnce.bind(cache)`。

**取值约束**（防假绿）：所有「必须保留」的断言期望值取**非默认值**（丢键回落默认会红）；
stale 响应里被拒键的旧值必须与当前值不同；合并/同版本新值取与旧值不同的值。各服务键/getter/
默认值/取值表：

| 服务 | 主键 P（getter，默认 → 非默认） | 两键用例 A（getter，默认，值序列） | 两键用例 B（getter，默认，当前 / 旧值） |
|---|---|---|---|
| payment | `pay.rechargeEnabled`（`rechargeEnabled()`，`false` → `true`） | `pay.coinPerYuan`（`coinPerYuan()`，`100`，`200 → 300 → 400 → 500`） | `pay.rechargeEnabled`（`rechargeEnabled()`，`false`，当前 `true` / 旧 `false`） |
| room | `game.doudizhu.friendRoomEnabled`（`friendRoomEnabled()`，`false` → `true`） | `room.matchScanIntervalMs`（`cycleMs('room.matchScanIntervalMs')`，`5000`，`7000 → 8000 → 9000 → 10000`） | `game.doudizhu.freeRoomEnabled`（`freeRoomEnabled()`，`true`，当前 `false` / 旧 `true`） |
| robot | `game.doudizhu.robot.ruleFallback`（`ruleFallback()`，`true` → `false`） | `robot.reclaimIntervalMs`（`reclaimIntervalMs()`，`60000`，`45000 → 50000 → 55000 → 65000`） | `game.doudizhu.robot.ruleFallback`（`ruleFallback()`，`true`，当前 `false` / 旧 `true`） |
| currency | `currency.reliefEnabled`（`reliefEnabled()`，`false` → `true`） | `currency.reliefAmount`（`reliefAmount()`，`200`，`300 → 400 → 500 → 600`） | `currency.reliefEnabled`（`reliefEnabled()`，`false`，当前 `true` / 旧 `false`） |

> room 必须用并行化新键 `game.doudizhu.*`（旧键 `room.friendRoomEnabled` / `room.freeRoomEnabled`
> 属 `LEGACY_CONFIG_KEYS`，管理写路径拒绝且版本不再递增，无法代表真实两键交替写）。
> 记 `P 非默认 = payment/room/currency true，robot false`；`P 旧/默认 = 相反值`。

用例（每个服务一套，共 5 条）：

1. **安全网旧版本晚到**：首拉 `P = 非默认` v2；随后 mock 返回 `P = 默认` v1，推进 60s（安全网）
   ⇒ `snapshot()` 调用次数 +1、getter 仍为 `P 非默认`；captured 出现一条含
   `config snapshot ignored (stale version=1, no key newer)` 的 warn 且其 `source === 'timer'`。
2. **推送路径旧版本晚到**：首拉 `P = 非默认` v2；取订阅连接 `message` 处理器，mock 返回
   `P = 默认` v1，`await handler('config:changed','{}')` ⇒ getter 仍为 `P 非默认`；stale warn
   `source === 'internal'`。
3. **deferred 并发乱序 + 同版本允许刷新**：首拉 `P = 非默认` v1；`refreshOnce()` 先发请求挂起
   （稍后 resolve `P = 非默认` v2），第二次 `refreshOnce()` 以 `P = 默认` v3 先完成 ⇒ getter
   为 `P 默认`；resolve 第一次 v2 ⇒ getter 仍为 `P 默认`（旧响应被拒，无守卫会翻回非默认）；
   再 `refreshOnce()` 返回**同版本** v3 `P = 非默认` ⇒ 变为 `P 非默认`（证明只拒绝 `<`，
   `<=` 实现会保持默认而红）。
4. **快速切换 + stale 不重置空窗告警状态 + 不触发首次等待/不清重试定时器**：
   payment/room/currency：首拉 `P=true` v5 → v6 `false` → v7 `true`；robot：首拉 `P=false` v5
   → v6 `true` → v7 `false`。stale 前记录快照对象引用、`config snapshot applied` 日志条数；
   白盒置 `internals.warnedWhileEmpty = true`、`internals.retryTimer = sentinelTimer`
   （用 `setTimeout(() => undefined, 60_000)` 生成真实假时钟句柄）、向
   `internals.firstSnapshotResolvers` push 一个哨兵函数；再让旧版 v6 响应晚到 ⇒ 终态仍为
   非默认值，且断言：快照引用不变、`warnedWhileEmpty === true`、
   `retryTimer === sentinelTimer`、哨兵未被调用且数组长度不变、applied 日志条数不增、
   出现 `config snapshot ignored (stale version=6, no key newer)` warn；随后清理哨兵
   （`clearTimeout(sentinelTimer)`、`retryTimer = null`、清空 resolvers 数组）。
5. **两键交替写、同全局 MAX 旧快照晚到、较新键合并、缺失 cell 保留与落后 key 写入**（用 `snapshotCells`，每步显式给逐 cell 版本与全局 version）：
   - 首拉 `{A: v2 A初值, B: v2 B初值}`（全局 2）；
   - 写 B：`{A: v2 A初值, B: v3 B当前}`（全局 3）；
   - 写 A：`{A: v3 A1, B: v3 B当前}`（全局 3）；
   - 晚到旧快照：`{A: v2 A初值, B: v3 B当前}`（全局同 3）⇒ A 仍 `A1`（旧值被拒；A 初值 ≠ A1
     ≠ 默认）、B 仍 `B当前`（同版本 v3 应用；保留期望值非默认，丢键回落默认会红）；
   - 逐键合并：`{A: v4 A2, B: v2 B旧值}`（全局 4）⇒ A 更新为 `A2`、B 仍 `B当前`（整份丢弃会
     让 A 停在 `A1`；无守卫会让 B 翻回旧值；丢键回默认也会被 B 的非默认期望抓到）；
   - 缺失 cell（键缺失）：`{A: v5 A3}`（全局 5）⇒ A 更新为 `A3`、B 仍 `B当前`，且不新增
     stale warn（A 已应用）；
   - 缺失 cell（显式 `undefined` cell）：`{A: v6 A4, B: undefined}`（全局 6，`Object.entries`
     产出 `['B', undefined]`）⇒ A 更新为 `A4`、B 仍 `B当前`，不新增 stale warn；
   - 落后 key 写入（同全局 MAX）：`{A: v6 A4, B: v4 B新值}`（全局仍 6；B 已应用版本为 v3，
     v4 > v3 但 < 全局 6）⇒ A 仍 `A4`、B 更新为 `B新值`（逐 key 实现会应用 B v4；用全局
     `appliedGlobalVersion` 的实现会跳过 B v4 而保留旧 `B当前`，必红）。
   各服务具体值：payment 首拉 `{A:200,B:false}@(A2,B2)` → B `true`@3 → A `300`@3 → 旧
   `{A:200@2,B:true@3}`@3 → 合并 `{A:400@4,B:false@2}`@4 → 缺键 `{A:500@5}`@5 → undefined cell
   `{A:600@6,B:undefined}`@6 → 落后 key `{A:600@6,B:false@4}`@6；room 首拉
   `{A:7000,B:true}`@2 → B `false`@3 → A `8000`@3 → 旧 `{A:7000@2,B:false@3}`@3 → 合并
   `{A:9000@4,B:true@2}`@4 → 缺键 `{A:10000@5}`@5 → undefined cell `{A:11000@6,B:undefined}`@6
   → 落后 key `{A:11000@6,B:true@4}`@6；robot 首拉 `{A:45000,B:true}`@2 → B `false`@3 → A
   `50000`@3 → 旧 `{A:45000@2,B:false@3}`@3 → 合并 `{A:55000@4,B:true@2}`@4 → 缺键
   `{A:65000@5}`@5 → undefined cell `{A:67000@6,B:undefined}`@6 → 落后 key
   `{A:67000@6,B:true@4}`@6；currency 首拉 `{A:300,B:false}`@2 → B `true`@3 → A `400`@3 →
   旧 `{A:300@2,B:true@3}`@3 → 合并 `{A:500@4,B:false@2}`@4 → 缺键 `{A:600@5}`@5 → undefined
   cell `{A:700@6,B:undefined}`@6 → 落后 key `{A:700@6,B:false@4}`@6。
   （每服务两种缺失形态都测，防单服务分支漂移。）

既有用例全部保持原样（首次快照、空快照 `snapshotWith({})` 首成功、首拉失败重试、推送重拉、
安全网、env 空串语义、日志分源、关停闸、各 getter/形状非法用例）不改弱断言。
（`packages/room-service/test/config-cache.test.ts:211` 既有标题「版本不前进也换」实际用 1→2，
不改断言、可顺带改标题措辞避免误导；不属于必须项。）

### 5.4 文档改动

- `docs/superpowers/plans/deviation-ledger.md`「紧急止血开关片」已知边界/后续第 1 条：改为
  已关闭口径——`1. **[已关闭]** 其他服务同构 ConfigCache 旧版本响应覆盖竞态：gateway /
  user-service 已于 2026-12-26 修复（按 key 版本守卫），payment / room / robot / currency
  四服务已于 2026-12-31 第六批补齐（按 key 版本守卫）；config-service 仅为发布方、无
  ConfigCache 副本，六份消费侧副本全部覆盖。` 其余 2–4 条保留；并在本节该条附近注明前文
  第 1054 行「网关与 user-service 版本单调守卫（`res.version < appliedVersion` 丢弃）」
  的全局口径已由同节「代码审查收口」按 key 版本比较订正（历史记录保留）。
- `docs/superpowers/specs/2026-12-26-emergency-kill-switch-design.md`：
  - §1.2 第 5 条补一句「（残余收口：gateway / user-service 2026-12-26 已修；payment / room /
    robot / currency 由 2026-12-31 第六批补齐）」；
  - D16、§5.3、§5.4、§7「并发刷新乱序返回旧快照」行改为**按 key 版本比较**口径
    （`cell.version < 已应用该 key 的版本` 丢弃该 cell；同版本允许；全无 key 更新且有快照时
    warn 保留旧快照），并注明四服务已由第六批补齐；
  - §8 H1 第 7 条把「payment/room/robot/currency/config 副本」订正为
    「payment/room/robot/currency 四服务（config-service 仅为发布方、无副本）」，并加
    「2026-12-31 第六批已全部补齐并关闭该残余」；
  - §10 审查记录 H1 行补「（2026-12-26 代码审查改为按 key；2026-12-31 第六批补齐四服务）」。
- `docs/superpowers/plans/2026-12-26-emergency-kill-switch.md` 已知边界行（~L165）补一句
  「（2026-12-31 第六批已补齐 payment/room/robot/currency 四服务 ConfigCache 按 key 版本守卫）」。
- `docs/design.md` §7.5「读路径：缓存 + 推送 + 安全网」段（~L1327-1333）：补一句消费侧六份
  `ConfigCacheService` 刷新时按 key 版本单调合并——只拒绝 `cell.version < 该 key 已应用版本`
  的 cell，同版本允许刷新；**已有快照时**若没有任何 key 可应用则 warn 并保留旧快照（首次成功
  若 `res.config` 为空仍建立空快照、不 warn）。
- 新 spec（本文件）与实现 plan 写清审查记录、偏差与执行状态。

---

## 6. 测试判据

| 层 | 判据（正/负对照） |
|---|---|
| 四服务 `config-cache.test.ts` | 新增 5 条用例全绿；安全网/推送旧版晚到 getter 不变且 stale warn 文案与来源分别为 timer/internal；deferred 新版本先到、旧版本后到仍为新值、同版本可刷新（终值/期望值均非默认）；快速切换终态正确且 stale 不改快照引用/`warnedWhileEmpty`/`retryTimer`/首次等待/applied 日志并 warn；两键同全局 MAX 旧快照不回退较新键、较新版本键可继续合并、缺失 cell（键缺失与显式 `undefined` 两形态）保留旧键且不误报 stale、落后 key 新版本（> 该 key 已应用版本且 < 全局 MAX）仍能应用；既有全部用例不改断言仍绿。 |
| 四服务 `lint` | `tsc --noEmit` + `tsc --noEmit -p tsconfig.test.json` 通过（Map 类型/`Object.entries` 类型无 `noUnusedLocals` 等问题）。 |
| 静态闸与全量 | protocol / user-service / api-gateway / config-service / shared / apps/client / tools/conformance `test` + `lint`；四个静态脚本（`verify-admin-static.mjs` / `admin-players-probe.mjs` / `admin-config-tabs-probe.mjs` / `verify-monitoring.mjs`）通过。无 `REDIS_CONTRACT_URL` 时契约测试 skip 并记录；无 Docker 不跑真栈。 |
| 文档 | 台账/spec/design 描述与实现一致，无「其他服务仍存在该竞态」过时结论。 |

---

## 7. 错误处理与边界

| 场景 | 行为 |
|---|---|
| 首次拉取成功（含 `res.config` 为空） | `snapshot` 从 `null` 变快照对象（可能 `{}`），唤醒等待者、清 `retryTimer`、复位 `warnedWhileEmpty`、打 applied 日志；payment/currency 的 `hasSnapshot()` 为真（room/robot 无该方法，不新增）（D5）。 |
| 首拉失败重试 | 不改 `onRefreshFailed` / 1s 退避语义；失败不触碰 `appliedKeyVersions`。 |
| 推送/安全网/并发刷新返回旧版本 | 每个更旧 cell 被跳过；若已有快照且**没有任何 cell 可应用**（全部更旧，或 `res.config` 为空/全为 `undefined` cell——即使全局 `version` 未回退）⇒ warn 并 return（不替换、不重置告警、不清定时器、不触发首次等待）。与参考实现一致，登记为已知边界。 |
| 同版本响应 | 允许应用（`<` 才拒绝）；可以替换快照对象引用并打 applied 日志。 |
| 部分键更新、部分键更旧 | `next = {...current}` 逐键合并：较新 key 应用，较旧 key 保留当前值。 |
| 快照中某 key 在后续响应中缺失（cell 为 undefined 或键不在 `res.config`） | 忽略（不删除当前快照中的该键）；若同一响应另有键可应用则照常合并并打 applied 日志，不误报 stale。与参考实现一致；配置键运行期只增不删（删键需迁移重启），登记为已知边界。 |
| 刷新失败（网络/下游错误） | 仍走既有 `onRefreshFailed`：空缓存 WARN 一次；有旧值保留 last-good 并 warn；不改 `appliedKeyVersions`。 |
| 关停闸 | 不改：`onApplicationShutdown` 置位后迟到失败不再排定时器；stale 成功分支原本也不排定时器。 |
| 快速切换（开→关→开，或版本 1→2→1） | 以每键最高版本为准；数值回退由运维再次写产生更高版本（写路径 version+1），所以“1→2→1”的旧 1 被拒绝、终态正确。 |
| 内存增长 | `appliedKeyVersions` 键集合 = 配置键集合（有限 ∈ `CONFIG_KEYS`），进程生命周期内有界。 |
| 日志 | stale warn 逐字与 gateway/user-service 一致；不新增指标/字段；不改变日志分源（stale 仍在触发者 ALS 内：timer/internal/调用方来源）。 |

---

## 8. 风险与缓解

1. **四份克隆实现漂移**：按逐段同构参考实现落地；每服务测试同构且独立；代码审查对照逐项核对。
2. **旧测试依赖“无条件整体替换”**：已逐文件核对既有用例的版本使用（多数默认 version=1、
   更新路径用 v2 或同版本；同版本允许应用），不会因守卫变红；全量验证兜底。
3. **同版本被误拒绝**：测试 D3 显式覆盖同版本刷新；实现只用 `<`。
4. **stale 分支副作用泄露**：测试用快照引用不变 + `warnedWhileEmpty` 保持 + applied 日志不增 +
   warn 出现四重断言钉住。
5. **合并语义导致删除键残留**：配置键只增不删；与 gateway/user-service 参考实现同一已知边界，
   不扩大范围处理。
6. **room 的 `baseScoreLevels()` 即时拉路径**：复用 `refreshOnce()`，自动获得守卫；既有 C4/C4′
   测试覆盖空缓存即时拉行为。

---

## 9. 涉及文件（预估）

- `packages/payment-service/src/config/config-cache.service.ts`、`test/config-cache.test.ts`
- `packages/room-service/src/config/config-cache.service.ts`、`test/config-cache.test.ts`
- `packages/robot-service/src/config/config-cache.service.ts`、`test/config-cache.test.ts`
- `packages/currency-service/src/config/config-cache.service.ts`、`test/config-cache.test.ts`
- 文档：本 spec、实现 plan、`docs/superpowers/plans/deviation-ledger.md`、
  `docs/superpowers/specs/2026-12-26-emergency-kill-switch-design.md`、`docs/design.md`

---

## 10. 审查记录

### 2026-12-31 独立设计对抗审查（reviewer 子代理，只读核对代码/测试）

结论：方案方向与 gateway/user-service 参考实现（`e28b4de` / `0a328c3`）一致，**阻断 0**；
高 4 / 低 5 已全部处置并入 v1.1：

- **高 1（已修）用例 5 夹具与假绿风险**：`snapshotWith` 给所有键同一版本，无法构造同全局 MAX
  的 `{A:v3,B:v2}`；数值键（robot 回收周期、currency 救助金额）不能套 `false/true`；期望值若
  恰等于 getter 默认会放过丢键实现。处置：§5.3 新增本地 `snapshotCells(cells, version)` 夹具；
  逐服务给出明确取值表；所有保留断言取非默认值、stale 旧值 ≠ 当前值；用例 3 终值/同版本新值
  取非默认；用例 5 增加白盒可判别步骤。
- **高 2（已修）room 选键**：`room.friendRoomEnabled` / `room.freeRoomEnabled` 属
  `LEGACY_CONFIG_KEYS`（管理写路径拒绝、版本不再递增）。处置：room 改用并行化新键
  `game.doudizhu.friendRoomEnabled` / `game.doudizhu.freeRoomEnabled`，getter 不变。
- **高 3（已修）`hasSnapshot()` 事实错误**：仅 payment/currency 有该方法，room/robot 没有。
  处置：D5/§5.1/§7 改为「`snapshot` 变对象，payment/currency `hasSnapshot()` 为真；room/robot
  无此读面且不新增方法」。
- **高 4（已修）缺失 cell 保留无测试判别**：处置：用例 5 增加「缺失 cell（键缺失 / 显式
  `undefined`）时 A 更新、B 保留非默认旧值且不误报 stale」步骤（四服务均覆盖两种形态——
  计划审查 L1 补强：每服务同时测键缺失与显式 `undefined` cell）。
- **低 1（已采纳）stale 副作用断言**：用例 4 增加 `retryTimer` 假时钟哨兵与
  `firstSnapshotResolvers` 哨兵断言（不触发、不清除）；用例 1/2 顺带断言 stale warn 的
  `source` 分别为 `timer`/`internal`。
- **低 2（已采纳）语义措辞**：D3 补「已有快照时」与首次 `null` 例外；§7 补空 config/全
  undefined cell 也走 stale 分支（与参考实现一致的已知边界）；design.md 说明句限定「已有
  快照时无 key 更新才 warn」。
- **低 3（已采纳）注释同步范围**：D7/§5.2 补 `refreshOnce` 方法注释「整体换缓存」→按 key
  版本单调合并。
- **低 4（已采纳）紧急止血文档偏差**：D9/§5.4 扩展为同时订正止血 spec 的 D16/§5.3/§5.4/§7/
  §8 H1/§10 按 key 口径、去掉不存在的「config 副本」、§1.2 加收口注记；止血 plan 已知边界补
  收口注记；台账第 1 条改已关闭并说明第 1054 行全局口径已被同节代码审查收口订正。
- **低 5（已采纳）Logger 夹具**：§5.3 明确新 describe 统一 beforeEach 捕获 / afterEach 还原，
  所有用例均不泄漏进程级 override。

参考核对通过项：spec §5.1 合并/stale/首次语义与参考实现逐段一致；四服务既有测试无必然变红点
（既有刷新均 version=1 或 1→2，且多次同版本刷新依赖「同版本允许应用」）；room
`config-cache.test.ts:211` 标题「版本不前进也换」为措辞过时（实际 1→2，不改断言）。

### 2026-12-31 独立代码对抗审查（reviewer 子代理，范围 `af5854e..ec2bbcf`）

结论：**可交付**，Critical 0 / Important 0；Minor 4（M1–M4）已全部修复（提交 `0786347`：三服务
`refreshOnce` 注释去掉不存在的「即时拉」、本文件 §10 高 4 括注改四服务均覆盖两种缺失形态、计划
审查基线改为 `af5854e..HEAD`、四服务用例 5 追加「stale 不得把 `appliedKeyVersions` 写低」两步与
用例 4 哨兵定时器存活断言）；M5（历史文档/gateway/user-service 类头旧措辞）按本批约束登记不修。
核对通过：四服务实现与参考逐段一致、既有语义与约束未破坏、测试判别力充分（定向 20/70/18/29 全绿）。
