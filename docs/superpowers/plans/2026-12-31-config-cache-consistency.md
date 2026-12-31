# 第六批（非增长）：ConfigCache 配置快照一致性加固实现计划（2026-12-31）

> 依据：`docs/superpowers/specs/2026-12-31-config-cache-consistency-design.md`（v1.1，已通过独立设计对抗审查并修订）。
> 流程：每任务 TDD（写红测 → 跑红 → 最小实现 → 跑绿 → 单独 commit）；不夹带无关重构；修正后更新本计划勾选/状态。
> 提交尾行按 CLAUDE.md：`Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。
> 环境：无 pnpm/Docker/Redis；用 `npm -C <pkg> test` / `npm -C <pkg> run lint`、`node scripts/...`；无 `REDIS_CONTRACT_URL` 契约测试 skip；无 Docker 不跑真栈。
> 约束：未获明确授权不推送、不部署、不打 tag、不合并 master。

## Global Constraints

- 只改本任务需要的文件：四个服务的 `src/config/config-cache.service.ts` 与 `test/config-cache.test.ts`，加文档/台账。不改 gateway/user-service 已修实现与测试、不改 config-service 广播协议、不新增配置键/错误码/DB 迁移、不引入跨服务 import、不新增共享包。
- 四服务 `refreshOnce()` 逐段同构参考实现（`packages/api-gateway/src/config/config-cache.service.ts:164-195` / `packages/user-service/src/config/config-cache.service.ts:761-794`）：
  - `private readonly appliedKeyVersions = new Map<string, number>();`
  - 对 `res.config` 每个 `[key, cell]`：`if (!cell) continue;`；`prev = appliedKeyVersions.get(key)`；`prev !== undefined && cell.version < prev` ⇒ 跳过（**只拒绝 `<`，同版本允许**）；否则 `next[key] = cell` + `appliedKeyVersions.set(key, cell.version)` + `appliedAny = true`。
  - `next = { ...(this.snapshot ?? {}) }`；`if (!appliedAny && this.snapshot !== null) { logger.warn(\`config snapshot ignored (stale version=${res.version}, no key newer)\`); return; }`；否则 `this.snapshot = next as ConfigSnapshot` 并执行既有 `warnedWhileEmpty` 复位 / 清 `retryTimer` / 既有 applied 日志 / 唤醒 `firstSnapshotResolvers`。
  - 保持既有 last-good、启动 1s 重试、推送、60s 安全网、日志分源、关停闸、getter 语义不变；room/robot **不新增** `hasSnapshot()`。
- 注释同步：类头「② 推送」去掉「版本不前进也换，简单优先」改为按 key 版本单调合并说明；`refreshOnce` 方法注「整体换缓存」→「按 key 版本单调合并进缓存」；`handleConfigChanged` 的「不比版本」改为「版本守卫在 `refreshOnce` 按 key 版本比较」。
- 测试纪律：新增独立 `describe('ConfigCacheService 版本单调守卫（第六批）', ...)`；自带 `beforeEach/afterEach` 保存还原 `ENV_KEYS`、清 `redisState.instances`、`vi.useFakeTimers()/useRealTimers()`，并统一 `createCapturingSink()` + `Logger.overrideLogger(createRedactingLogger(captured.sink, { service: '<svc>' }))` 与 afterEach 还原 `new Logger()`；不改弱/删除既有断言。
- 新测试文件内新增本地夹具（不得改既有 `snapshotWith` 签名/行为）：
  ```ts
  function snapshotCells(
    cells: Record<string, { value: unknown; version: number }>,
    version: number,
  ): ConfigSnapshotResponse {
    return { config: cells as unknown as ConfigSnapshot, version };
  }
  ```
  `refreshOnce` 调用沿用既有类型断言：
  `(cache as unknown as { refreshOnce(): Promise<void> }).refreshOnce.bind(cache)`。
- 各服务键/getter/取值（期望保留值一律非默认；stale 旧值 ≠ 当前值；`P` 用例 1–4，`A/B` 用例 5）：
  - payment：P `pay.rechargeEnabled` / `rechargeEnabled()`（默认 false ≠ 非默认 true）；A `pay.coinPerYuan` / `coinPerYuan()`（默认 100；`200→300→400→500→600`）；B 同 P（当前 true / 旧 false / 落后写入新值 false）。
  - room：P `game.doudizhu.friendRoomEnabled` / `friendRoomEnabled()`（默认 false ≠ 非默认 true）；A `room.matchScanIntervalMs` / `cycleMs('room.matchScanIntervalMs')`（默认 5000；`7000→8000→9000→10000→11000`）；B `game.doudizhu.freeRoomEnabled` / `freeRoomEnabled()`（默认 true；当前 false / 旧 true / 落后写入新值 true）。**禁用旧键** `room.friendRoomEnabled` / `room.freeRoomEnabled`。
  - robot：P `game.doudizhu.robot.ruleFallback` / `ruleFallback()`（默认 true ≠ 非默认 false）；A `robot.reclaimIntervalMs` / `reclaimIntervalMs()`（默认 60000；`45000→50000→55000→65000→67000`）；B 同 P（当前 false / 旧 true / 落后写入新值 true）。
  - currency：P `currency.reliefEnabled` / `reliefEnabled()`（默认 false ≠ 非默认 true）；A `currency.reliefAmount` / `reliefAmount()`（默认 200；`300→400→500→600→700`）；B 同 P（当前 true / 旧 false / 落后写入新值 false）。
- 新增 5 条用例模板（逐服务实例化；记 `P非默认`、`P默认`；测试代码在严格 TS 下必须能过 `lint`：deferred 的 resolve 变量用确定赋值断言 `let resolveOld!: (v: ConfigSnapshotResponse) => void;`，`handler` 用 `handler!` 调用或先 `if (!handler) throw`）：
  1. **安全网旧版本晚到**：首拉 `{P: P非默认}` v2 → mock 旧 `{P: P默认}` v1 → `vi.advanceTimersByTimeAsync(60_000)` ⇒ `snapshot` 调用次数 +1、getter 仍 `P非默认`；captured 存在 warn 含 `config snapshot ignored (stale version=1, no key newer)` 且 `source==='timer'`。
  2. **推送旧版本晚到**：首拉 `{P: P非默认}` v2 → 取 `redisState.instances[0]` 的 `message` 处理器（`expect(handler).toBeDefined();` 后用 `handler!`）→ mock 旧 `{P: P默认}` v1 → `await handler!('config:changed','{}')` ⇒ getter 仍 `P非默认`；captured 存在 warn 含 `config snapshot ignored (stale version=1, no key newer)` 且 `source==='internal'`。
  3. **deferred 并发乱序 + 同版本允许刷新**：首拉 `{P: P非默认}` v1；`let resolveOld!: (v: ConfigSnapshotResponse) => void; const oldP = new Promise<ConfigSnapshotResponse>((r) => { resolveOld = r; }); snapshot.mockImplementationOnce(() => oldP); snapshot.mockResolvedValueOnce(snapshotWith({ [P]: P默认 }, 3)); const first = refresh(); const second = refresh(); await second;` ⇒ getter `P默认`；`resolveOld(snapshotWith({ [P]: P非默认 }, 2)); await first;` ⇒ getter 仍 `P默认`；`snapshot.mockResolvedValueOnce(snapshotWith({ [P]: P非默认 }, 3)); await refresh();` ⇒ getter `P非默认`（同版本允许刷新）。
  4. **快速切换 + stale 不重置空窗告警/不清重试/不触发首次等待**：首拉 `{P: P非默认}` v5 → v6 `P默认` → v7 `P非默认`（各 `await refresh()`）；stale 前 `const internals = cache as unknown as { snapshot: unknown; warnedWhileEmpty: boolean; retryTimer: unknown; firstSnapshotResolvers: Array<() => void> }; const snapBefore = internals.snapshot;`、`const appliedBefore = captured.records.filter((r) => r.msg.includes('config snapshot applied')).length;`、`internals.warnedWhileEmpty = true;`、`const sentinelTimer = setTimeout(() => undefined, 60_000); internals.retryTimer = sentinelTimer;`、`const sentinelResolver = vi.fn(); internals.firstSnapshotResolvers.push(sentinelResolver);`；mock 旧 `{P: P默认}` v6 → `await refresh()` ⇒ getter 仍 `P非默认`、`expect(internals.snapshot).toBe(snapBefore)`、`internals.warnedWhileEmpty === true`、`internals.retryTimer === sentinelTimer`、`sentinelResolver` 未调用且数组仍含它、applied 日志数不增、存在 warn 含 `config snapshot ignored (stale version=6, no key newer)`；清理：`clearTimeout(sentinelTimer); internals.retryTimer = null; internals.firstSnapshotResolvers.length = 0;`，末尾 `cache.onApplicationShutdown()`。
  5. **两键交替写、同全局 MAX 旧快照晚到、逐键合并、缺失 cell 两种形态保留、落后 key 写入**（每步用 `snapshotCells` 显式写 A/B 各自 version 与全局 version；**不得**把同一步两键写成同一版本）：
     - 通用调用序列（记 `A0/A1/A2/A3/A4` 为 A 的 5 个非默认值；B 的 `B初/B当前/B旧/B新`）：
       1) 首拉 `snapshotCells({ A: {value:A0,version:2}, B: {value:B初,version:2} }, 2)`；
       2) 写 B：`snapshotCells({ A: {value:A0,version:2}, B: {value:B当前,version:3} }, 3)`；
       3) 写 A：`snapshotCells({ A: {value:A1,version:3}, B: {value:B当前,version:3} }, 3)`；
       4) 晚到旧快照：`snapshotCells({ A: {value:A0,version:2}, B: {value:B当前,version:3} }, 3)` ⇒ A 仍 `A1`、B 仍 `B当前`（A v2 < 已应用 v3 被拒；B v3 同版本应用）；
       5) 逐键合并：`snapshotCells({ A: {value:A2,version:4}, B: {value:B旧,version:2} }, 4)` ⇒ A `A2`、B 仍 `B当前`；
       6) 缺失 cell（键缺失）：`snapshotCells({ A: {value:A3,version:5} }, 5)` ⇒ A `A3`、B 仍 `B当前`，无新增 stale warn；
       7) 缺失 cell（显式 `undefined`）：`snapshotCells({ A: {value:A4,version:6}, B: undefined as never }, 6)` ⇒ A `A4`、B 仍 `B当前`，无新增 stale warn；
       8) 落后 key 写入（同全局 MAX）：`snapshotCells({ A: {value:A4,version:6}, B: {value:B新,version:4} }, 6)` ⇒ A 仍 `A4`、B 更新为 `B新`（逐 key 实现应用 B v4；全局 `appliedGlobalVersion` 实现会跳过 B v4 保留旧 `B当前`，必红），无新增 stale warn。
     - 逐服务取值：payment `A0..A4 = 200,300,400,500,600`；`B初=false, B当前=true, B旧=false, B新=false`（B 初/旧=默认，当前/断言保留非默认，落后写入回 false 以判别跳过）。room `A0..A4 = 7000,8000,9000,10000,11000`；`B初=true, B当前=false, B旧=true, B新=true`。robot `A0..A4 = 45000,50000,55000,65000,67000`；`B初=true, B当前=false, B旧=true, B新=true`。currency `A0..A4 = 300,400,500,600,700`；`B初=false, B当前=true, B旧=false, B新=false`。
     - 步骤 6/7/8 中对 B 保留值的断言均为非默认（payment/currency `true`；room/robot `false`），丢键回默认会红；步骤 8 新值回默认但有判别（全局版本错误实现保留旧非默认值会红）。

---

## Task 1：payment-service ConfigCache 按 key 版本单调守卫

**Files**
- `packages/payment-service/src/config/config-cache.service.ts`
- `packages/payment-service/test/config-cache.test.ts`

**Steps（TDD）**
1. 红测：按 Global Constraints 模板与 payment 取值表，在测试文件末尾新增 `snapshotCells` 与 5 条用例。
2. 跑红：`npm -C packages/payment-service test -- --run test/config-cache.test.ts`，确认新增 5 条红（旧实现无守卫，安全网/推送/乱序/两键晚到/缺失 cell 用例覆盖或丢失旧键路径失败）。
3. 最小实现：
   - 类字段加 `private readonly appliedKeyVersions = new Map<string, number>();`（带注释）。
   - `refreshOnce()` 按 Global Constraints 改写（保留原日志 `config snapshot applied (version=${res.version})`）。
   - 同步类头 ② 推送 bullet、`refreshOnce` 方法注释、`handleConfigChanged` 注释。
4. 跑绿：`npm -C packages/payment-service test -- --run test/config-cache.test.ts`（预期 20 passed：原 15 + 新 5）；`npm -C packages/payment-service run lint`。
5. Commit：`fix(payment): ConfigCache 按 key 版本单调守卫防止旧快照回退`（尾行 attribution）。

## Task 2：room-service ConfigCache 按 key 版本单调守卫

**Files**
- `packages/room-service/src/config/config-cache.service.ts`
- `packages/room-service/test/config-cache.test.ts`

**Steps（TDD）**
1. 红测：新增 `snapshotCells` 与 5 条用例（room 取值表；键 `game.doudizhu.friendRoomEnabled` / `game.doudizhu.freeRoomEnabled` / `room.matchScanIntervalMs`；getter `friendRoomEnabled()` / `freeRoomEnabled()` / `cycleMs(...)`）。
2. 跑红：`npm -C packages/room-service test -- --run test/config-cache.test.ts`，确认新增 5 条红（既有 65 条应仍绿）。
3. 最小实现：同 Task 1 改写 `refreshOnce()` + `appliedKeyVersions`；保留原 applied 日志 `config snapshot applied (version=${res.version}, friendRoomEnabled=${this.friendRoomEnabled()}, baseScoreLevels=${this.readLevels()?.length ?? 0})`；同步三处注释（类头 ② / `refreshOnce` / `handleConfigChanged`）。注意 `baseScoreLevels()` 空缓存即时拉与 `handleConfigChanged` 仍走同一 `refreshOnce()`，不改控制流。
4. 跑绿：`npm -C packages/room-service test -- --run test/config-cache.test.ts`（预期 70 passed：原 65 + 新 5）；`npm -C packages/room-service run lint`。
5. Commit：`fix(room): ConfigCache 按 key 版本单调守卫防止旧快照回退`（尾行 attribution）。

## Task 3：robot-service ConfigCache 按 key 版本单调守卫

**Files**
- `packages/robot-service/src/config/config-cache.service.ts`
- `packages/robot-service/test/config-cache.test.ts`

**Steps（TDD）**
1. 红测：新增 `snapshotCells` 与 5 条用例（robot 取值表，主键 `game.doudizhu.robot.ruleFallback` 非默认 false；A `robot.reclaimIntervalMs`；B 同 P）。
2. 跑红：`npm -C packages/robot-service test -- --run test/config-cache.test.ts`，确认新增 5 条红（既有 13 绿）。
3. 最小实现：同 Task 1；保留原 applied 日志 `config snapshot applied (version=${res.version}, ruleFallback=${this.ruleFallback()}, reclaimIntervalMs=${this.reclaimIntervalMs()})`。
4. 跑绿：`npm -C packages/robot-service test -- --run test/config-cache.test.ts`（预期 18 passed：原 13 + 新 5）；`npm -C packages/robot-service run lint`。
5. Commit：`fix(robot): ConfigCache 按 key 版本单调守卫防止旧快照回退`（尾行 attribution）。

## Task 4：currency-service ConfigCache 按 key 版本单调守卫

**Files**
- `packages/currency-service/src/config/config-cache.service.ts`
- `packages/currency-service/test/config-cache.test.ts`

**Steps（TDD）**
1. 红测：新增 `snapshotCells` 与 5 条用例（currency 取值表，主键 `currency.reliefEnabled`，A `currency.reliefAmount`，B 同 P；用例 5 覆盖键缺失与显式 `undefined` cell 两种形态及落后 key 写入）。
2. 跑红：`npm -C packages/currency-service test -- --run test/config-cache.test.ts`，确认新增 5 条红（既有 24 绿）。
3. 最小实现：同 Task 1；保留原 applied 日志 `config snapshot applied (version=${res.version}, reliefEnabled=${this.reliefEnabled()})`。
4. 跑绿：`npm -C packages/currency-service test -- --run test/config-cache.test.ts`（预期 29 passed：原 24 + 新 5）；`npm -C packages/currency-service run lint`。
5. Commit：`fix(currency): ConfigCache 按 key 版本单调守卫防止旧快照回退`（尾行 attribution）。

## Task 5：文档与台账同步

**Files**
- `docs/superpowers/plans/deviation-ledger.md`
- `docs/superpowers/specs/2026-12-26-emergency-kill-switch-design.md`
- `docs/superpowers/plans/2026-12-26-emergency-kill-switch.md`
- `docs/design.md`

**Steps**
1. 按 spec D9 / §5.4 逐项更新：
   - ledger「紧急止血开关片」已知边界/后续第 1 条改 `[已关闭]` 口径（gateway/user 2026-12-26、四服务 2026-12-31 第六批；无 config 副本），保留 2–4 条；注明前文全局版本口径已由同节代码审查收口按 key 订正（历史保留）。
   - 止血 spec §1.2 第 5 条加残余收口注记；D16 / §5.3 / §5.4 / §7 对应行改为**按 key 版本比较终态口径并保留原全局口径历史注记**（不静默改写历史）；§5.7（~L235）偏差台账登记项补收口注记；§8 H1 第 7 条去掉「config 副本」改为四服务 + 关闭注记；§10 H1 行补收口注记。
   - 止血 plan 已知边界行（~L165）补收口注记；L20/L80 保留历史全局口径，但补注记「历史 v1.1 全局 `res.version < appliedVersion` 口径，2026-12-26 代码审查已按 key 订正（见 L161），2026-12-31 第六批补齐四服务」。
   - `docs/design.md` §7.5 读路径段补按 key 版本单调合并说明（限定「已有快照时无 key 更新才 warn」；首次空快照不 warn）。
2. 自查 `git diff` 文档无自相矛盾/无过时「其他服务仍存在该竞态」结论。
3. Commit：`docs: 同步第六批 ConfigCache 一致性加固与紧急止血残余收口`（尾行 attribution）。

## Task 6：独立代码审查与全量验证

1. 独立 reviewer 子代理审 `af5854e`（设计/计划审查修订提交）`..HEAD` 的四服务实现/测试/文档，以 `af5854e` 的 spec v1.1 为判据对照逐条核对；分级 Critical / Important / Minor；Critical/Important 必须修并补测试；审查记录写入本 plan 与本 spec（如有）。
2. 全量验证（无 pnpm；逐包 `npm -C`；若 `packages/protocol/dist` 或 `packages/shared/dist` 缺失，先 `npm -C packages/protocol run build && npm -C packages/shared run build`，本次不改两者）：

```bash
# 改动四包
for p in payment-service room-service robot-service currency-service; do
  npm -C packages/$p test && npm -C packages/$p run lint
done
# 既有全量
for p in protocol user-service api-gateway config-service shared; do
  npm -C packages/$p test && npm -C packages/$p run lint
done
npm -C apps/client test && npm -C apps/client run lint
npm -C tools/conformance test && npm -C tools/conformance run lint
# 四个静态闸
node scripts/verify-admin-static.mjs
node scripts/admin-players-probe.mjs
node scripts/admin-config-tabs-probe.mjs
node scripts/verify-monitoring.mjs
```

预期：全部通过；若 Windows 偶发超时/端口抖动先单跑确认并如实报告；无 `REDIS_CONTRACT_URL` 契约测试 skip 并记录；无 Docker 不跑真栈 conformance。
3. `git status` 干净；未推送/未部署。

## 计划审查记录

### 2026-12-31 独立计划对抗审查（reviewer 子代理，只读核对代码/测试）

结论：原稿暂不可开工；**阻断 1 / 高 3 / 低 6** 已全部处置并入本修订（v1.1）：

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| B1 | 阻断 | 用例 4 引用四服务均不存在的 `cache.snapshotOrNull()`（仅 gateway 有；payment/currency 只有 `hasSnapshot()`，room/robot 都没有）⇒ `lint`/运行必红 | 改用白盒 `internals.snapshot` 引用比较（并断言 `toBe(snapBefore)`）；不为 room/robot 新增方法。 |
| H1 | 高 | 测试模板 `let resolveOld;` 与 `handler` 未断言非空，在 `strict/noImplicitAny/strictNullChecks` 下 `tsconfig.test` lint 必红（vitest 不类型检查会掩盖） | 改为 `let resolveOld!: (v: ConfigSnapshotResponse) => void;`；`handler` 用 `handler!` 调用（既有测试同款）。 |
| H2 | 高 | 用例 5 `@N` 简写丢失逐 cell 版本；若两键写同一版本会与守卫/期望矛盾 | 计划正文给出逐 cell `snapshotCells` 显式版本调用序列（A/B 各自 version + 全局 version）；spec §5.3 同步。 |
| H3 | 高 | 用例 5 未覆盖「落后 key 新版本 > 该 key 已应用版本但 < 全局 MAX」，全局 `appliedGlobalVersion` 错误实现可全绿 | 用例 5 增步骤 8「落后 key 写入」：A 保持 v6 当前值、B v4（B 已应用 v3，全局 6）⇒ B 必须更新；逐服务给具体值；spec §5.3/§6 同步。 |
| L1 | 低 | room/currency 只测显式 undefined、payment/robot 只测键缺失，与 spec 措辞不一致 | 每服务用例 5 同时覆盖步骤 6 键缺失与步骤 7 显式 undefined cell；spec 同步。 |
| L2 | 低 | 文档同步漏止血 spec §5.7(~L235) 与止血 plan L20/L80 全局口径；静默改写历史会自相矛盾 | Task 5 增加 §5.7 收口注记与止血 plan L20/L80 历史口径注记；D16/§5.3/§5.4/§7 采用「按 key 终态 + 原全局口径历史注记」。 |
| L3 | 低 | Task 6 审查基线表述矛盾 | 明确审 `82027a3`（修订后计划提交）`..HEAD`，以 `c02030a` spec 为判据。 |
| L4 | 低 | 验证命令依赖 gitignored 的 `protocol/dist`、`shared/dist`（本机存在，干净检出可能缺） | 计划验证注明缺失时先 build 两者（本次不改）。 |
| L5 | 低 | 计划缺少偏差记录栏 | 末尾新增「偏差记录」小节。 |
| L6 | 低 | 用例 2 stale warn 只断言 source 未钉文案；room 既有标题「版本不前进也换」与 1→2 实际不一致 | 用例 2 同时断言 warn 文案；room 既有标题改为「通知 ⇒ 重拉并换缓存；非本频道消息不触发重拉」（断言不动，可选已采纳）。 |

核对通过项：导入/夹具在 strict 下可编译；键/getter/默认值/范围均正确；既有 15/65/13/24 条在按 key 守卫下不会变红（多次刷新均 version=1 或 1→2，同版本允许）；实现范围与参考实现逐段一致；文档位置核对无误；全仓仅 6 份 `ConfigCacheService`，config-service 无副本。

## 代码审查记录

### 2026-12-31 独立代码对抗审查（reviewer 子代理，范围 `af5854e..ec2bbcf`）

结论：**可交付**——实现与参考实现逐段一致，四包定向测试与 lint 全绿；**Critical 0 / Important 0**；
Minor 4 项 + 约束外历史遗留 1 项：

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| M1 | Minor | payment / robot / currency `refreshOnce` 方法注释误写「即时拉共用」（三者无即时拉路径，只有 room `baseScoreLevels()` 有） | 已修：三服务注释改为「通知/安全网/启动重试共用」；room 保留「空缓存即时拉共用」 |
| M2 | Minor | 新 spec §10 高 4 括注写「room/currency 覆盖 undefined，payment/robot 覆盖键缺失」，与 §5.3「四服务均覆盖两种形态」及实际测试矛盾 | 已修：改为「四服务均覆盖两种形态——计划审查 L1 补强」 |
| M3 | Minor | 计划 Task 6 审查基线写修订前提交 `82027a3`/`c02030a` | 已修：基线改为 `af5854e..HEAD`，判据为 `af5854e` 的 spec v1.1 |
| M4 | Minor | 未钉住「stale 响应不得把 `appliedKeyVersions` 写低」；用例 4 `retryTimer` 哨兵只比引用未证存活 | 已采纳修复（`0786347`）：四服务用例 5 末尾加「stale v2 后晚到 v3 旧值仍被拒」两步；用例 4 哨兵定时器 10s 回调置标记并推进假时钟断言触发 |
| M5 | Minor | 历史文档/源码旧措辞（`2026-10-01-config-center.md:504`、gateway/user-service 类头「版本不前进也换」）非本批引入 | **登记不修**：本批约束不改 gateway/user-service 与无关历史文档；已在交付报告列为已知历史遗留 |

核实通过项摘要：四服务字段/`refreshOnce` 与参考实现逐段一致（只拒绝 `<`、缺失 cell 忽略、逐键合并、stale warn 逐字并提前 return、首次空快照成功）；既有 applied 日志后缀/last-good/重试/推送/安全网/日志分源/关停闸/room 即时拉/getter 不变；无跨服务 import、未改 gateway/user-service/config-service/protocol/shared、无新键/错误码/迁移；room/robot 未新增 `hasSnapshot`；5 个实现/文档提交 attribution 尾行正确；文档/台账同步无过时结论。审查方只读运行四包 config-cache 测试与 lint 全绿（20/70/18/29）。

## 偏差记录

- 无功能性偏差（四服务均按 spec/plan 最小实现 + 5 条新增用例；既有用例断言未改）。
- room 既有用例标题按计划 L6 同步为「通知 ⇒ 重拉并换缓存；非本频道消息不触发重拉」（断言未改）。
- 紧急止血文档同步保留原全局口径为历史注记（D16 / §5.3 / §5.4 / §7 / 止血 plan L20/L80），并按按 key 终态口径标注四服务第六批收口；`docs/design.md` §7.5 已同步。
- 代码审查 M1–M4 修复提交 `0786347`（含四服务用例 5 追加版本表单调步骤与用例 4 定时器存活断言；定向 20/70/18/29 与 lint 全绿）。

## 执行状态

- [x] Task 1 payment-service — `9e1e1cd`（config-cache 20 passed；lint 通过）
- [x] Task 2 room-service — `b250362`（config-cache 70 passed；lint 通过）
- [x] Task 3 robot-service — `4f74c0f`（config-cache 18 passed；lint 通过）
- [x] Task 4 currency-service — `f8fdb77`（config-cache 29 passed；lint 通过）
- [x] Task 5 文档与台账 — `ec2bbcf`
- [x] Task 6 独立代码审查与全量验证 — 审查 `af5854e..ec2bbcf`（Critical 0 / Important 0；M1–M4 已在 `0786347` 修复，M5 登记）；全量验证：payment 470、room 1259、robot 160、currency 633、protocol 564、shared 886+1、config-service 560（首次 1 failed，单跑复验 560 passed，Windows 偶发）、user-service 615、api-gateway 572、apps/client 2618、conformance 85 全绿，各包 lint 通过；`verify-admin-static` 1222 checks、`admin-players-probe`/`admin-config-tabs-probe`/`verify-monitoring`（303 checks）通过；无 `REDIS_CONTRACT_URL` 时三份 Redis 契约测试文件 skip；无 Docker 未跑真栈 conformance；工作区干净，未推送/未部署
