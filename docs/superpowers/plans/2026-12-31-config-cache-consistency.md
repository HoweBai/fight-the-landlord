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
- 各服务键/getter/取值（期望保留值一律非默认；stale 旧值 ≠ 当前值）：
  - payment：P `pay.rechargeEnabled` / `rechargeEnabled()`（默认 false ≠ 非默认 true）；A `pay.coinPerYuan` / `coinPerYuan()`（默认 100；`200→300→400→500`）；B 同 P（当前 true / 旧 false）。
  - room：P `game.doudizhu.friendRoomEnabled` / `friendRoomEnabled()`（默认 false ≠ 非默认 true）；A `room.matchScanIntervalMs` / `cycleMs('room.matchScanIntervalMs')`（默认 5000；`7000→8000→9000→10000`）；B `game.doudizhu.freeRoomEnabled` / `freeRoomEnabled()`（默认 true；当前 false / 旧 true）。**禁用旧键** `room.friendRoomEnabled` / `room.freeRoomEnabled`。
  - robot：P `game.doudizhu.robot.ruleFallback` / `ruleFallback()`（默认 true ≠ 非默认 false）；A `robot.reclaimIntervalMs` / `reclaimIntervalMs()`（默认 60000；`45000→50000→55000→65000`）；B 同 P（当前 false / 旧 true）。
  - currency：P `currency.reliefEnabled` / `reliefEnabled()`（默认 false ≠ 非默认 true）；A `currency.reliefAmount` / `reliefAmount()`（默认 200；`300→400→500→600`）；B 同 P（当前 true / 旧 false）。
- 新增 5 条用例模板（逐服务实例化；记 `P非默认`、`P默认`、`P旧语义 = P默认`）：
  1. **安全网旧版本晚到**：首拉 `{P: P非默认}` v2 → mock 旧 `{P: P默认}` v1 → `vi.advanceTimersByTimeAsync(60_000)` ⇒ `snapshot` 调用次数 +1、getter 仍 `P非默认`；captured 存在 warn 含 `config snapshot ignored (stale version=1, no key newer)` 且 `source==='timer'`。
  2. **推送旧版本晚到**：首拉 `{P: P非默认}` v2 → 取 `redisState.instances[0]` 的 `message` 处理器（断言存在）→ mock 旧 `{P: P默认}` v1 → `await handler('config:changed','{}')` ⇒ getter 仍 `P非默认`；stale warn `source==='internal'`。
  3. **deferred 并发乱序 + 同版本允许刷新**：首拉 `{P: P非默认}` v1；`let resolveOld; const oldP = new Promise<ConfigSnapshotResponse>(r => resolveOld = r); snapshot.mockImplementationOnce(() => oldP); snapshot.mockResolvedValueOnce(snapshotWith({ [P]: P默认 }, 3));` `const first = refresh(); const second = refresh(); await second;` ⇒ getter `P默认`；`resolveOld(snapshotWith({ [P]: P非默认 }, 2)); await first;` ⇒ getter 仍 `P默认`；`snapshot.mockResolvedValueOnce(snapshotWith({ [P]: P非默认 }, 3)); await refresh();` ⇒ getter `P非默认`（同版本允许刷新）。
  4. **快速切换 + stale 不重置空窗告警/不清重试/不触发首次等待**：首拉 `{P: P非默认}` v5 → v6 `P默认` → v7 `P非默认`（各 `await refresh()`）；stale 前 `const snapBefore = cache.snapshotOrNull();`、`const appliedBefore = captured.records.filter(r => r.msg.includes('config snapshot applied')).length;`、`const internals = cache as unknown as { warnedWhileEmpty: boolean; retryTimer: unknown; firstSnapshotResolvers: Array<() => void> };`、`internals.warnedWhileEmpty = true;`、`const sentinelTimer = setTimeout(() => undefined, 60_000); internals.retryTimer = sentinelTimer;`、`const sentinelResolver = vi.fn(); internals.firstSnapshotResolvers.push(sentinelResolver);`；mock 旧 `{P: P默认}` v6 → `await refresh()` ⇒ getter 仍 `P非默认`、`cache.snapshotOrNull() === snapBefore`、`internals.warnedWhileEmpty === true`、`internals.retryTimer === sentinelTimer`、`sentinelResolver` 未调用且数组仍含它、applied 日志数不增、存在 warn 含 `config snapshot ignored (stale version=6, no key newer)`；清理：`clearTimeout(sentinelTimer); internals.retryTimer = null; internals.firstSnapshotResolvers.length = 0;`，末尾 `cache.onApplicationShutdown()`。
  5. **两键交替写、同全局 MAX 旧快照晚到、逐键合并、缺失 cell 保留**（逐服务具体值见下）：
     - payment：`{A:200,B:false}@2` → `{A:200,B:true}@3` → `{A:300,B:true}@3` → 旧 `{A:200,B:true}@3` ⇒ A 300 / B true；合并 `{A:400,B:false}@4` ⇒ A 400 / B true；缺失 cell（键缺失）：`snapshotCells({ 'pay.coinPerYuan': { value: 500, version: 5 } }, 5)` ⇒ A 500 / B true，且无新增 stale warn。
     - room：`{A:7000,B:true}@2` → `{A:7000,B:false}@3` → `{A:8000,B:false}@3` → 旧 `{A:7000,B:false}@3` ⇒ A 8000 / B false；合并 `{A:9000,B:true}@4` ⇒ A 9000 / B false；缺失 cell（显式 `undefined` cell）：`snapshotCells({ 'room.matchScanIntervalMs': { value: 10000, version: 5 }, 'game.doudizhu.freeRoomEnabled': undefined as never }, 5)`（`Object.entries` 产出 `['key', undefined]`，命中 `if (!cell) continue`）⇒ A 10000 / B false，且无新增 stale warn。
     - robot：`{A:45000,B:true}@2` → `{A:45000,B:false}@3` → `{A:50000,B:false}@3` → 旧 `{A:45000,B:false}@3` ⇒ A 50000 / B false；合并 `{A:55000,B:true}@4` ⇒ A 55000 / B false；缺失 cell（键缺失）：`snapshotCells({ 'robot.reclaimIntervalMs': { value: 65000, version: 5 } }, 5)` ⇒ A 65000 / B false，且无新增 stale warn。
     - currency：`{A:300,B:false}@2` → `{A:300,B:true}@3` → `{A:400,B:true}@3` → 旧 `{A:300,B:true}@3` ⇒ A 400 / B true；合并 `{A:500,B:false}@4` ⇒ A 500 / B true；缺失 cell（显式 `undefined` cell）：`snapshotCells({ 'currency.reliefAmount': { value: 600, version: 5 }, 'currency.reliefEnabled': undefined as never }, 5)` ⇒ A 600 / B true，且无新增 stale warn。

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
1. 红测：新增 `snapshotCells` 与 5 条用例（currency 取值表，主键 `currency.reliefEnabled`，A `currency.reliefAmount`，B 同 P；缺失 cell 使用 `B: undefined` 显式形态）。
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
   - 止血 spec §1.2 第 5 条加残余收口注记；D16 / §5.3 / §5.4 / §7 对应行改为按 key 版本比较口径并标注第六批补齐；§8 H1 第 7 条去掉「config 副本」改为四服务 + 关闭注记；§10 H1 行补收口注记。
   - 止血 plan 已知边界行（~L165）补收口注记。
   - `docs/design.md` §7.5 读路径段补按 key 版本单调合并说明（限定「已有快照时无 key 更新才 warn」；首次空快照不 warn）。
2. 自查 `git diff` 文档无自相矛盾/无过时「其他服务仍存在该竞态」结论。
3. Commit：`docs: 同步第六批 ConfigCache 一致性加固与紧急止血残余收口`（尾行 attribution）。

## Task 6：独立代码审查与全量验证

1. 独立 reviewer 子代理审 `c02030a`（spec 基线）或首个实现提交前基线 `HEAD` 之前的实现范围（四服务实现 + 测试 + 文档），对照 spec/plan 逐条核对；分级 Critical / Important / Minor；Critical/Important 必须修并补测试；审查记录写入本 plan 与本 spec（如有）。
2. 全量验证（无 pnpm；逐包 `npm -C`）：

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

（待独立计划对抗审查后填写）

## 执行状态

- [ ] Task 1 payment-service
- [ ] Task 2 room-service
- [ ] Task 3 robot-service
- [ ] Task 4 currency-service
- [ ] Task 5 文档与台账
- [ ] Task 6 独立代码审查与全量验证
