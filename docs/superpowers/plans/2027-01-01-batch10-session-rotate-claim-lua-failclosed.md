# 第十批（非增长）实现计划：S1 rotate 原子化 / S2 凭证 Lua 化 / S3 注册端闸冷启 fail-closed

> 对应 spec：`docs/superpowers/specs/2027-01-01-batch10-session-rotate-claim-lua-failclosed-design.md`（设计对抗审查与修订见该 spec §8）。
> 基线：`dev` = `a3aa483`。流程：`docs/dev-process.md`（TDD：红 → 绿 → 独立 commit）。
> 无 pnpm/Docker/Redis：使用 `npm -C <pkg> test` / `npm -C <pkg> run lint`；opt-in Redis 契约（`REDIS_CONTRACT_URL`）本机 skip 并登记；不跑真栈 conformance。
> 每 commit 尾行：`Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。不推送/不部署/不打 tag/不合并 master。

## Global Constraints

- 不新增配置键、协议错误码/字段、DB 迁移、新 Redis 键/pub-sub 频道、成长类功能；不改 admin 功能、客户端、conformance 被测实现（本批不改 conformance 源码）。
- 不改 `AuthService.logout`/网关踢线/事件载荷/`mcp`/设备绑定/`revokeAll` 版本语义；不改 `issuePair` 签发写入方式。【2027-01-01 第十一批注记：第十一批已将 `issuePairAtVersion` 改单段 `ISSUE_SESSION_PAIR_LUA` 原子写入（保留历史）】。
- 不改广告回调/钱包/救助业务规则/落序/指标；`claim.service.ts` 与纯脚本常量模块之外 currency-service 生产代码不改。
- 不改既有维护闸行为/日志/导出；不改 `ConfigCacheService` 其他 getter 与其他服务副本。
- 不弱化既有测试断言；机制耦合断言（`set` 计数/三连 `get`/`watch`/`exec`/`injectBefore('exec')`）随实现迁移为等价或更强断言并在 commit/计划中说明。
- 环境变量测试：先设 `process.env` 再构造实例；`afterEach`/`finally` 还原；Logger sink/override 还原；不得跨文件泄漏。
- 全量验证覆盖：protocol、user-service、api-gateway、apps/client、config-service、shared、payment-service、room-service、robot-service、currency-service、tools/conformance 的 test/lint；`node scripts/verify-admin-static.mjs`、`node scripts/admin-players-probe.mjs`、`node scripts/admin-config-tabs-probe.mjs`、`node scripts/verify-monitoring.mjs`、`node scripts/verify-k8s-manifests.mjs`。
- 每个任务完成更新本计划勾选/执行状态并单独 commit。

---

## S1：会话轮换（rotate）与登出族撤销原子化（user-service）

### Task 1（S1a）：`session-store.ts` 新增 `ROTATE_SESSION_LUA` / `rotateSession`

- **Files**：`packages/user-service/src/auth/session-store.ts`、`packages/user-service/test/session-store.test.ts`。
- **Interfaces**：`ROTATE_SESSION_LUA`、`RotateSessionResult = 'ok' | 'expired'`、`RotateSessionParams`、`rotateSession(redis: Pick<Redis,'eval'>, params): Promise<RotateSessionResult>`（KEYS/ARGV/状态串/严格解析见 spec D1–D2）。
- **TDD 步骤**：
  1. 先写失败测试（`session-store.test.ts` 新 describe）：
     - 脚本文本包含 `GET`/`TYPE`/`DEL`/`SREM`/`SADD`/`EXPIRE`/`SET`/`'ok'`/`'expired'`/`'invalid-version'`/`'invalid-state'`/`KEYS[5]`/`ARGV[8]`，不含 `INCR`，`SADD` 位于新键 `SET` 之前，`TYPE` 预检位于失配分支之前；
     - 参数：`rotateSession(redis, {userId:'u1',oldRefreshJti:'r1',expectedVersion:2,newAccessJti:'a2',newRefreshJti:'r2',sessionValue:'sid-1',accessTtl:7200,refreshTtl:604800,indexTtl:604800})` 调 `eval(ROTATE_SESSION_LUA, 5, 'session:r1','session:a2','session:r2','session:user:u1','session:user:u1:ver','r1','2','a2','r2','sid-1','7200','604800','604800')`；`expectedVersion` 为 `-1`/`1.5`/`9007199254740992`/字符串（as never）⇒ ARGV[2] 为 `''`；
     - 严格响应：`['ok']`/`['expired']` 返回；`['invalid-version']`、`['invalid-state']` 抛明确 Error；`null`/`''`/`true`/`{}`/`[]`/`['ok','x']`/`['weird']`/`[1]`/`[new Array]` ⇒ `invalid rotate session response`；`eval` reject 上抛；
     - fake Redis 语义（JS 同步模拟）：成功轮换状态（旧 refresh 删、旧 access 保留、新键值/TTL、索引成员/TTL、版本不变）；版本失配（旧 refresh 与索引成员清理、无新键、索引只余旧 access、版本不变）；坏版本值（`seed 'abc'`）⇒ `invalid-version` 且不改键；坏索引类型（索引键设成 string）⇒ `invalid-state` 且不改键；旧 refresh 缺失/重放（`DEL` 0）⇒ expired 且不 SREM/不写新键；与 `revokeSessionFamily` 两序：rotate→族撤销（同族全部含新对删除）；族撤销→rotate（`expired` 无新键）。
  2. 运行 `npm -C packages/user-service test -- test/session-store.test.ts` 确认红。
  3. 实现 `ROTATE_SESSION_LUA` 与 `rotateSession`（脚本/严格解析按 spec D1–D2）。
  4. 再跑确认绿。
  5. 提交：`feat(user): 会话轮换原子 Lua（rotateSession）`。

### Task 2（S1b）：`TokenService.rotate` 重写 + fake/eval 迁移 + 测试

- **Files**：`packages/user-service/src/auth/token.service.ts`、`packages/user-service/test/token.service.test.ts`、`packages/user-service/test/auth.service.test.ts`（fakeRedis 增 `ROTATE_SESSION_LUA` 分支以保既有测试绿）。
- **TDD 步骤**：
  1. 测试先行：
     - `token.service.test.ts` fakeRedis `eval` 增加 `ROTATE_SESSION_LUA` 同步语义分支（版本读取/校验、失配清理、索引类型检查、`DEL` 占用、SREM/SADD/EXPIRE、SET EX、索引/键值/TTL、返回 `['ok'|'expired'|'invalid-version'|'invalid-state']`；未知脚本仍抛）；
     - 迁移既有用例：
       - 「轮换：…」保留全部状态断言，新增 `eval` 调用一次且携带 `ROTATE_SESSION_LUA`；
       - 「轮换版本不匹配」改为断言 `TOKEN_EXPIRED`、旧 refresh 被删除+SREM、无新会话键、`set` 调用 0、`eval` 一次；
       - 原「轮换签发后版本变化（三连 get）」替换为原子模型等价/更强两例：`revokeAll` 在 rotate 之前 ⇒ `expired`、无新键、旧 refresh 清理；rotate 成功后再 `revokeAll` ⇒ 新 access/refresh 被删、版本 +1、新对 `isActive=false`、旧 refresh 重放拒绝；
       - 「并发轮换」保留唯一胜者断言，替换 `redis.set` 次数断言为 `eval` 调用 2 次 + 终态恰一对新键/索引正确/旧 refresh 不在索引；
       - legacy 轮换用例保留并断言 `eval` 的 `sessionValue` 为 `'1'`、新对无 sid；
       - 新增「rotate 单次 eval、不调用 set/del/sadd/srem/expire」（clear mock 后断言）；
       - 新增 `ver:2` + `mcp:true` + `sid` 自签 refresh 轮换保留 `ver`/`mcp`/`sid`/会话值；
       - 新增异常：`eval` reject ⇒ 503；`invalid-version`/`invalid-state`/非法响应 ⇒ 503；响应丢失（脚本执行后抛错）⇒ 503 且旧 refresh 已消费、新键已写并索引（不返回新对）、重试旧 refresh 得 `TOKEN_EXPIRED`；
       - 更新「Redis 故障…rotate」注入 `redis.eval.mockRejectedValueOnce`。
     - `auth.service.test.ts` fakeRedis 增 `ROTATE_SESSION_LUA` 分支，**必须置于未知 script 回落「手机锁释放」分支（`if (script !== RECORD_AUTH_FAILURE_LUA)`）之前**；并收窄该 fallback 识别（如校验 `rest.length === 2` 且脚本含手机锁 `get` 特征，避免吞掉未知脚本返回 scalar）；保持该文件所有既有 logout/rotate/mcp/索引用例绿。
     - 同任务先写 Task 3 的 logout↔rotate 交错用例（见 Task 3 清单；一并先红），避免实现后无红可验。
  2. 运行 `npm -C packages/user-service test -- test/token.service.test.ts test/auth.service.test.ts` 确认红（新断言/交错用例在旧实现上失败）。
  3. 实现 `TokenService.rotate`（verify → sign access/refresh → 单次 `rotateSession` → `expired`/`ok`/异常 503）并移除 `safeVersion`/`cleanupClaims`/`cleanupNewPair`；更新头注。
  4. 跑绿。
  5. 提交：`feat(user): rotate 改为单段 Lua 原子轮换`（同时包含 S1c 接口层交错测试，见 Task 3 注记）。

### Task 3（S1c，与 Task 2 合并提交）：logout↔rotate 并发/交错与双轮换测试（auth.service）

> **合并说明（计划审查 M1）**：Task 2 落地原子 rotate 后，本任务的接口层用例在当前分支预期直接绿，不存在独立「先红」窗口。故本任务测试在 **Task 2 实现前与 Task 2 用例一并写入并跑红**，随 Task 2 同一 commit 提交；本节的「步骤」仅列用例清单与判别力核对。

- **Files**：`packages/user-service/test/auth.service.test.ts`（import `ROTATE_SESSION_LUA`；包装 `redisMock.eval` 先捕获 `const orig = redisMock.eval.getMockImplementation()` 再委派，防递归）。
- **用例清单（在 Task 2 实现前写入、运行应为红）**：
  - rotate 完成后 logout（新 access+refresh 或仅 access）⇒ 同族旧 access/新 access/新 refresh 全失效、索引清族、版本不变、事件 `jti`/`sid` 正确；
  - 先 logout（带/不带 refresh）后 `tokens.rotate(oldRefresh)` ⇒ `TOKEN_EXPIRED`、无新键、同 sid 无存活新对；
  - 接口层交错：包装 `redisMock.eval`，`ROTATE_SESSION_LUA` 首次调用挂起等待（记录已进入 eval 的 Promise/标志，避免时间竞态）；期间 `service.logout(oldAccess.jti, undefined, userId)` 完成（族撤销删旧 refresh）；释放挂起 ⇒ rotate 返回 `TOKEN_EXPIRED`、无新键/索引无新成员；
  - 反向交错：先 `tokens.rotate` 完成，再 `service.logout(newAccess.jti, newRefreshToken, userId)` ⇒ 全族失效；
  - 双轮换并发恰一胜（`Promise.all` 两 `tokens.rotate(oldRefresh)`，auth 层再验；fake eval 同步原子）。
- **判别力**：在 Task 2 实施前跑 `npm -C packages/user-service test -- test/auth.service.test.ts` 确认这些用例在旧实现下失败（旧 rotate 用多步命令，接口交错时新对可存活/断言不成立）；实现后全绿。Task 3 不单独提交。

### Task 4（S1d）：opt-in 真实 Redis 契约（rotate）

- **Files**：`packages/user-service/test/session-store.redis-contract.test.ts`。
- **步骤**：新增 `itRedis` 用例（前缀唯一键，finally 清理）：成功轮换（旧 refresh 删/旧 access 留/新键值 sid/TTL≈7200/604800/索引成员+TTL/版本不变）；旧 refresh 重放 ⇒ `['expired']` 无新键；版本失配（版本键=1，expected=0）⇒ expired、旧 refresh 删+SREM、无新键、版本不变；legacy `'1'` 轮换；坏版本值 `'abc'` ⇒ `invalid-version` 且不删旧 refresh；索引错类型（string）⇒ `invalid-state` 且不删旧 refresh；`revokeAll` 前（版本递增后 rotate 拒绝）；rotate 后 `revokeAll`（新对删除、版本+1）；`revokeSessionFamily` 前（旧 refresh 已删 ⇒ rotate expired 无新键）与后（同族新对删除）。无 `REDIS_CONTRACT_URL` skip。
- 提交：`test(user): rotate 真实 Redis Lua 契约（opt-in）`。

### Task 5（S1e）：S1 文档残余注记

- **Files**：`docs/superpowers/plans/deviation-ledger.md`（R28 末追加第十批注记）、`docs/superpowers/specs/2026-12-31-session-sid-family-design.md`（§5 并发残余/D10③ 追加第十批注记，并在 §3.2/约 221 行「`cleanupNewPair` 等既有方法无需改」处加「第十批已由单段 `ROTATE_SESSION_LUA` 取代、`cleanupNewPair` 移除（保留历史）」注记）、`docs/superpowers/specs/2026-12-31-account-security-design.md`（D4/§3 版本复核相关段注记）、`docs/superpowers/specs/2026-12-31-session-revocation-realtime-design.md` 与 `docs/superpowers/specs/2026-12-31-logout-session-revocation-design.md`（并发窗口残余注记）、`docs/design.md`（§5.1 头注/轮换/残余、§11 注记收窄）。
- **步骤**：将「logout/rotate 交错窗口新对可能存活」标为**第十批已关闭**（rotate 单段 Lua 原子化；真实 Lua 本机无 Redis 以 opt-in 契约/权威轮验证），保留其余残余；`design.md` §5.1「原子 `DEL`」「版本失配或签发前后版本变化一律拒绝」改为单段 Lua 入口版本校验/原子占用+写入；提交 `docs: 同步第十批 rotate 原子化残余注记`。

---

## S2：广告凭证条件删/条件写 Lua 化（currency-service）

### Task 6（S2a）：`conditionalDelIdx` Lua 化 + FakeRedis eval（条件删）

- **Files**：`packages/currency-service/src/ads/claim-lua.ts`（新）、`packages/currency-service/src/ads/claim.service.ts`、`packages/currency-service/test/helpers/fake-currency-db.ts`、`packages/currency-service/test/claim.service.test.ts`。
- **TDD 步骤**：
  1. 先写/改测试：
     - `claim.service.test.ts` 新增脚本静态断言（条件删含 `GET`/`==`/`DEL`/`return 0`；markDone 文本断言在 Task 7 加）与 FakeRedis eval 语义组：`CONDITIONAL_DEL_CLAIM_INDEX_LUA` 精确识别（未知脚本抛）、`eval` 记录 `calls`（`op:'eval'`，`key = keys.join(',')`，`value = script`；内部直接走共享存储/`applyDel` 清 TTL，**不调用公开 `set`/`del`**、不产生额外 calls、不触发 `injectBefore('set'/'del')`）、等值删除返回 1 / 不等值返回 0 且保留 / 缺失返回 0、`failKeys` 命中任一 KEYS 抛错、`injectBefore('eval', fn, { key })` 按「任一 KEYS 命中」在执行前注入（为 eval 单独做多 KEYS 匹配，保留 watch 多 KEYS 逻辑）；
     - 迁移两个条件删交错用例：注入点 `watch`/`exec` → `eval`，机制断言改为 `redis.calls.some(c => c.op === 'eval' && c.key === IDX('u-1'))` + `value` 包含/等于 `CONDITIONAL_DEL_CLAIM_INDEX_LUA`（保留「胜者索引不被误删/零孤儿」结果断言）；
     - 既有悬垂恢复/重试耗尽/连接故障用例保持（判别力不降）。
  2. 运行 `npm -C packages/currency-service test -- test/claim.service.test.ts` 确认红（`injectBefore('eval')` 不支持/旧实现不调用 eval）。
  3. 实现：新增 `claim-lua.ts` 导出 `CONDITIONAL_DEL_CLAIM_INDEX_LUA`；`claim.service.ts` import/re-export 并改 `conditionalDelIdx` 为 eval + 严格 0/1 解析；FakeRedis 增 `eval`（`FakeRedisOp` 增 `'eval'`、同步原子执行条件删、索引/键与 TTL 语义、calls、failKeys、injectBefore）。
  4. 运行 `claim.service.test.ts` 与 `ad-callback.test.ts` 确认绿。
  5. 提交：`feat(currency): 领取凭证条件删改用 Lua`。

### Task 7（S2b）：`markDone` Lua 化 + 测试迁移/补齐

- **Files**：`packages/currency-service/src/ads/claim-lua.ts`、`packages/currency-service/src/ads/claim.service.ts`、`packages/currency-service/test/helpers/fake-currency-db.ts`、`packages/currency-service/test/claim.service.test.ts`、`packages/currency-service/test/ad-callback.test.ts`。
- **TDD 步骤**：
  1. 先写/改测试：
     - 脚本静态断言：`MARK_CLAIM_DONE_LUA` 含 `pcall(cjson.decode`、`type(rec) ~= 'table'`、`ARGV[2]`/`ARGV[3]`/`ARGV[4]`、`rec.state ~= 'issued'`、四枚举字符串、`'SET'`+`'EX'`、`DEL KEYS[2]`、`return 0`/`return 1`（防脚本与 fake 同时漂移）；
     - FakeRedis eval 增加 `MARK_CLAIM_DONE_LUA` 同步真实语义（`GET` + JSON 解析/形状校验/state/result/字段匹配 + `SET EX ttl` + `DEL idx` + TTL 表、返回 0/1；校验口径与 D8 Lua 逐条一致：`result:null`/数组/`null`/标量/尾随垃圾/非法枚举拒绝；内部直接走共享存储/TTL 表，不调用公开 set/del、只记一条 eval call）；
     - `claim.service.test.ts` markDone 组：既有 issued→done（JSON/TTL/索引删）、done 后新签、幂等、记录不存在、Redis 故障保持并迁移注入点：并发竞败 `injectBefore('exec')` → `injectBefore('eval')`（对手在预读后写 done:replayed ⇒ 结果保持 replayed、索引仍在、resolve）；新增机制断言（一次 `eval` 带 `MARK_CLAIM_DONE_LUA`，无 `watch/multi/exec`）；新增预读即短路（缺失/已 done/畸形 JSON/形状不符/非法 result ⇒ 不调 eval）；新增**预读后 eval 前对手改记录**经 `injectBefore('eval')` 驱动 Lua 校验各分支（改 done / 非 issued / 畸形 JSON / 数组 / null / 标量 / 缺字段 / userId 或 date 不同 / result:null / 非法 result / 尾随垃圾 JSON ⇒ 返回 0、不覆盖、不 DEL 索引、不抛）；重复 markDone 第二次不调 eval；严格响应负例（`null`/`''`/`2`/`-1`/`1.5`/`'01'`/`{}`/`[]`/`true`）⇒ `ClaimTransientError` 且记录保持 issued；eval reject ⇒ `ClaimTransientError`；并发两 result（Promise.all 两 ClaimService 共享 fake）⇒ 终态 done 为一方 result、索引删除、双方 resolve；同实例并发 `findOrCreate` 多路 ⇒ 单 nonce/两键/无孤儿；返回 1 的 TTL 参数 `'172800'`（`vi.spyOn(redis,'eval')` 或给 `calls` 增 args 记录观测）；「无 watch/multi/exec」断言在 setup 后清空 `calls` 再断言；`relief.test.ts` 的 `redisWrites()` 过滤把 `eval` 纳入（口径完整）；
     - `ad-callback.test.ts` 写入失败注入点 `injectBefore('exec')` → `injectBefore('eval')`（注释同步），保持「apply 已提交但记录写失败 ⇒ transient，重投账本先行 replayed」全部断言不弱化。
  2. 运行 `npm -C packages/currency-service test -- test/claim.service.test.ts test/ad-callback.test.ts` 确认红。
  3. 实现 `MARK_CLAIM_DONE_LUA` 与 `markDone`（预读 `readRecord` → null/非 issued 直接返回 → 构造 done JSON → eval → 严格 0/1 解析）；移除 watch/multi/exec 调用；头注更新。
  4. 跑绿（含既有 `relief.test.ts` 等如受影响仅调整过滤口径）。
  5. 提交：`feat(currency): 领取凭证条件写 done 改用 Lua`。

### Task 8（S2c）：opt-in 真实 Redis 契约（claim）

- **Files**：`packages/currency-service/test/claim.service.redis-contract.test.ts`（新）。
- **步骤**：`REDIS_CONTRACT_URL` 存在才执行，否则 skip：条件删等值删（返回 1、键消失）/不等值不删（返回 0、保留）/缺失 0；markDone issued→done（记录 JSON 精确、`TTL` ∈ (0,172800]、索引删、返回 1）、非 issued/缺失/畸形/字段不匹配返回 0 不改键、二次 no-op、并发两 markDone 保留先落 result、索引删除；唯一键前缀 finally 清理。提交 `test(currency): claim Lua 真实 Redis 契约（opt-in）`。

### Task 9（S2d）：S2 文档注记

- **Files**：`docs/superpowers/plans/deviation-ledger.md`（N131 追加第十批关闭注记，保留历史）、`docs/superpowers/specs/2026-10-11-ads-relief-spec.md`（§2.6 两处注记追加第十批）、`docs/superpowers/specs/2026-10-11-ads-relief-design.md`（相关并发/落序注记追加第十批）。
- **步骤**：注明「单连接 WATCH 交错退化残余已关闭：两处改 Lua 等价物；真实 Redis 由 opt-in 契约与权威轮验证；既存 `findOrCreate` 复用续期 TTL 缩短窗口不在本批范围、不随 Lua 化关闭」【2027-01-01 第十一批注记：该 L7 窗口已在第十一批关闭（`RENEW_CLAIM_LUA` 条件续期）；保留历史】；提交 `docs: 同步第十批凭证 Lua 化台账与规格注记`。

---

## S3：注册闸与端闸冷启 fail-closed

### Task 10（S3a）：api-gateway `fail-closed-env.ts` + `SiteGateService` 复用

- **Files**：`packages/api-gateway/src/auth/fail-closed-env.ts`（新）、`packages/api-gateway/src/auth/site-gate.service.ts`、`packages/api-gateway/test/fail-closed-env.test.ts`（新）。
- **TDD 步骤**：
  1. 写 `fail-closed-env.test.ts`：`parseFailClosedEnv` 全表（未设/`null`/`''`；`1`/`true`/`TRUE`/`True`/` true `/`\ttrue\n`；`' '`/`0`/`false`/`FALSE`/`on`/`yes`/`2`/`enabled`/`t`）；`FAIL_CLOSED_WARN_INTERVAL_MS === 5000`。
  2. 确认红（模块不存在）。
  3. 实现 `fail-closed-env.ts`；`site-gate.service.ts` 改为复用并保留 `BREAK_GLASS_ENV`/`MAINTENANCE_WARN_INTERVAL_MS`/`parseBreakGlassEnv`/`BreakGlassEnvParse` 导出与行为。
  4. 运行 `npm -C packages/api-gateway test -- test/fail-closed-env.test.ts test/site-gate.test.ts` 确认绿。
  5. 提交：`refactor(gateway): 抽取 fail-closed env 解析供维护/端闸复用`。

### Task 11（S3b）：`ClientGateService` 冷启 fail-closed + HTTP 中间件/WS 测试

- **Files**：`packages/api-gateway/src/auth/client-gate.service.ts`；`packages/api-gateway/test/client-gate.service.test.ts`（新）、`packages/api-gateway/test/client-gate.middleware.test.ts`、`packages/api-gateway/test/client-gate.socket.test.ts`；`maintenance.middleware.test.ts` 主 describe 顺手补 `SITE_MAINTENANCE_FAIL_CLOSED` 清理（低风险、防宿主预存脆弱）。
- **TDD 步骤**：
  1. 先写测试：
     - `client-gate.service.test.ts`（env 隔离：先设 `CLIENT_APP_FAIL_CLOSED`/`CLIENT_H5_FAIL_CLOSED` 再 `new ClientGateService(fakeCache)`，`afterEach` 还原两 env、`vi.restoreAllMocks()` 还原 `Date.now` spy + `Logger.overrideLogger(new Logger())`；快照夹具用既有 `snapshotWith({ 'client.appEnabled': {value,version:1}, 'client.h5Enabled': {...} })` cell 形态，不写简写）：两 env 未设/空串 + 快照 null ⇒ app/h5 均 true 无 warn；仅 app env 非法非空（如 `'secret-ish'`）+ null ⇒ app true + 启动 ignored warn 恰 1 条且不含原始值 + 无 active warn，h5 仍 true；仅 app env `'1'`/`'true'`/`' TRUE '` + null ⇒ app false、h5 true + app 启动 enabled warn 1 条 + app active warn 首次必打（`vi.spyOn(Date,'now').mockReturnValue(0)`）且 app 多次调用 5s 内仅 1 条、推进 5000ms 第 2 条（h5 无 active warn）；仅 h5 env 真值对称；两 env 皆真值 ⇒ 两端 false、各启动/各 active warn 独立；快照存在（两键 true/false/键缺/坏值 `'false'`）+ env 真值 ⇒ 按快照 per-key、无 active warn；last-good 快照 true→false→true 随快照（env 设/未设）；
     - `client-gate.middleware.test.ts` 新增 describe（env 隔离：beforeEach 保存/删除两新 env、afterEach 还原 + Logger sink 重装；因真实 `ClientGateService` 会产生启动/active warn + 中间件 blocked warn，**按消息片段分别断言各自次数**，不沿用 C25「warns 总长 1」）：仅 app env 真值+快照 null ⇒ app 头非豁免 403+`{code:10008,...}`、blocked{app}+1、blocked warn、h5 头放行；仅 h5 env 对称；两 env 真值两端各拒；无头/非法头 ⇒ 放行+unidentified 计数；豁免路径带头 ⇒ 放行且不计 blocked/unidentified；快照 `BOTH_ON`/`snapshotWith({'client.appEnabled':{value:false,version:1},'client.h5Enabled':{value:true,version:1}})` + env 真值 ⇒ 按快照（快照优先）；env 未设+null ⇒ 放行回归；既有 env 未设用例保持绿（并在 before/after 清理两新 env）；
     - `client-gate.socket.test.ts` 新增 describe（真实 `ClientGateService` + 假 cache 构造 ProxyGateway + 假 maintenance；env/Logger 还原）：仅 app env 真值+快照 null ⇒ app 带有效令牌握手 `system.error{10008}` 帧 + `disconnect(true)`、`jwt.verify`/`session.isActive` 零调用、零下游，h5 正常建连；仅 h5 env 对称；未识别平台（缺失/非法）⇒ 进入验签/建连；快照 `{app:false,h5:true}`/`BOTH_ON` + env 真值 ⇒ 按快照；env 未设+null ⇒ 放行回归；env 真值+快照 true ⇒ 放行。
  2. 运行目标测试确认红（旧 `allows` 忽略 env ⇒ 真值+null 放行）。
  3. 实现 `ClientGateService`（`CLIENT_APP_FAIL_CLOSED_ENV`/`CLIENT_H5_FAIL_CLOSED_ENV`、两 env 各自 `parseFailClosedEnv`、`Logger`、按 env 启动 warn、`allows(platform)` 快照 null 按端判定 + 按端 `-Infinity` 5s 限频状态 warn；有快照既有口径忽略 env；注释同步两键独立/冷启按端）。
  4. 跑绿（含 `site-gate`/`client-gate-order.gate`/`ws-allow-request` 等）。
  5. 提交：`feat(gateway): 端闸冷启快照不可用按端 env fail-closed`。

### Task 12（S3c）：user-service `ConfigCacheService.registerEnabled` 冷启 fail-closed + 集成测试

- **Files**：`packages/user-service/src/config/config-cache.service.ts`、`packages/user-service/test/config-cache.test.ts`、`packages/user-service/test/auth.service.test.ts`。
- **TDD 步骤**：
  1. 先写测试：
     - `config-cache.test.ts` 新增 `parseRegisterFailClosedEnv` 全表 + 常量断言 `REGISTER_FAIL_CLOSED_WARN_INTERVAL_MS === 5000` + describe（env 隔离：`ENV_KEYS` 纳入 `AUTH_REGISTER_FAIL_CLOSED`，`afterEach` 还原 + Logger override 还原；null 快照用例**不调 `onModuleInit`**、构造前装 sink，避免 `config snapshot unavailable` warn 混淆/定时器残留）：未设/空串+快照 null ⇒ true 无 warn；非法非空（`'secret-ish'`）+null ⇒ true + 启动 ignored warn 1 条不含值 + 无 active warn；`'1'`/`'true'`/`' TRUE '` + null ⇒ false + 启动 enabled warn 1 + active warn 首次必打（`Date.now=0`）+ 5s 限频（多调用 1 条、推进 5s 2 条）；快照存在（`{auth.registerEnabled:false}`/`true`/缺键/坏值 `'false'`）+ env 真值 ⇒ 按快照（false 优先 / 其余 true）且无 active warn；last-good 快照切换（先 false 再刷新 true）随快照且 env 真值下发；既有 `registerEnabled` 用例保持绿；
     - `auth.service.test.ts` 集成 describe：把 `import type { ConfigCacheService }` 改值导入 `ConfigCacheService`，配 fake `ConfigClient`（`{snapshot: vi.fn()}`）；快照夹具用 `{ config: { 'auth.registerEnabled': { value, version: 1 } }, version: 1 }` cell 形态。构造真实 `ConfigCacheService`：**快照 null 路径不调 `onModuleInit`**（不产生定时器/额外 warn）；快照就绪路径设 `CONFIG_SYNC_DISABLE_PUSH='1'`、`snapshot.mockResolvedValue(...)`、`onModuleInit()` + `await cache.waitForFirstSnapshot()`，测试末/`finally` `onApplicationShutdown()`；`Logger.overrideLogger` 显式装 sink（既有文件约 830 行曾置 `false`）并在 `finally` 还原 `new Logger()`；finally 还原 `AUTH_REGISTER_FAIL_CLOSED`、`CONFIG_SYNC_DISABLE_PUSH`、`CONFIG_SYNC_SAFETY_NET_MS`。注入 `AuthService`：env `AUTH_REGISTER_FAIL_CLOSED='1'` + null ⇒ `register` 抛 `REGISTER_DISABLED`（403）、`redisMock.set` 零调用、`repo.findByPhone`/`repo.create`/`currency.apply`/`currency.agentBind` 零调用；env 未设 + null ⇒ 注册成功（既有行为，`repo.create`/token 正常）；env `'1'` + 快照 `true` ⇒ 注册成功；env `'1'` + 快照 `false` ⇒ 11008。
  2. 运行 `npm -C packages/user-service test -- test/config-cache.test.ts test/auth.service.test.ts` 确认红。
  3. 实现：`config-cache.service.ts` 新增 `REGISTER_FAIL_CLOSED_ENV`、`REGISTER_FAIL_CLOSED_WARN_INTERVAL_MS = 5_000`、`parseRegisterFailClosedEnv`、构造读取 + 启动 warn、`registerEnabled()` 快照 null 分支（`-Infinity` 5s 限频状态 warn / false，否则 true）与快照非 null 既有口径；头注更新。
  4. 跑绿；提交：`feat(user): 注册闸冷启快照不可用按 env fail-closed`。

### Task 13（S3d）：部署物料

- **Files**：`docker-compose.yml`、`k8s/base/configmap.yaml`、`k8s/base/user-service.yaml`、`k8s/base/api-gateway.yaml`。
- **步骤**：
  - compose：user-service `environment` 增 `- AUTH_REGISTER_FAIL_CLOSED=${AUTH_REGISTER_FAIL_CLOSED:-}`（带注释）；api-gateway `environment` 增 `- CLIENT_APP_FAIL_CLOSED=${CLIENT_APP_FAIL_CLOSED:-}` 与 `- CLIENT_H5_FAIL_CLOSED=${CLIENT_H5_FAIL_CLOSED:-}`（置于 `SITE_MAINTENANCE_FAIL_CLOSED` 后，注释两键独立）；
  - configmap：`AUTH_REGISTER_FAIL_CLOSED: ""`、`CLIENT_APP_FAIL_CLOSED: ""`、`CLIENT_H5_FAIL_CLOSED: ""`（带注释）；
  - user-service.yaml 增 `AUTH_REGISTER_FAIL_CLOSED`、api-gateway.yaml 增 `CLIENT_APP_FAIL_CLOSED`/`CLIENT_H5_FAIL_CLOSED` 的 `configMapKeyRef(optional: true)` env；
  - 运行 `node scripts/verify-k8s-manifests.mjs` 通过；静态核验（脚本/grep）：compose 三行存在（`AUTH_REGISTER_FAIL_CLOSED=${AUTH_REGISTER_FAIL_CLOSED:-}`、`CLIENT_APP_FAIL_CLOSED=${CLIENT_APP_FAIL_CLOSED:-}`、`CLIENT_H5_FAIL_CLOSED=${CLIENT_H5_FAIL_CLOSED:-}`）；configmap 含三空串键；user-service.yaml 引用 `AUTH_REGISTER_FAIL_CLOSED` 且 `optional: true`；api-gateway.yaml 引用两 `CLIENT_*` 且各 `optional: true`；提交 `chore(deploy): 透传注册闸与端闸 break-glass env`。

### Task 14（S3e）：S3 文档与机械闸

- **Files**：`packages/api-gateway/src/auth/client-gate.middleware.ts`（仅类头/判定表注释补「冷启 null 且对应端 break-glass 为真时亦拒」）、`docs/design.md`（§2.3 表三行、§5.1 轮换/端闸关联、§7.1 维护闸/注册/端闸 break-glass 段、§7.2 注册闸、§11.2 残余注记）、`packages/shared/test/design-md-ai-rollout.gate.test.ts`（`NEW_ENVS` 增 `AUTH_REGISTER_FAIL_CLOSED`、`CLIENT_APP_FAIL_CLOSED`、`CLIENT_H5_FAIL_CLOSED`）、`docs/ops/emergency-playbook.md`（速查表/边界/第 74 行改写/两新 break-glass 小节按端独立设置/验证/摘除/风险，compose 与 k3s 两链，注明 blocked warn 每请求一条日志量）、`docs/ops/first-deploy.md`（第 240 行附近补三 env 可选运维键说明/引用 playbook，保持两键独立表述）、`docs/superpowers/specs/2026-12-26-emergency-kill-switch-design.md`（§1.2 第 85 行、§7 边界表（约 260 行）、§8 风险表（约 278–306 行，含 H2 287 行）；§10 历史审查记录只在必要处追加注记不改历史正文）、`docs/superpowers/specs/2026-10-15-client-access-gate-design.md`/`-spec.md`（冷启 null 口径注记）、`docs/superpowers/specs/2027-01-01-batch9-consistency-funding-breakglass-design.md`（§5 S3 残余与 §11 注记追加第十批收窄）、`packages/api-gateway/src/config/config-cache.service.ts`（仅注释）、`docs/superpowers/plans/deviation-ledger.md`（紧急止血片第 2 条追加第十批注记）。
- **步骤**：编辑文档保留历史；核对 kill-switch spec 实际章节行号（风险表 §8 约 278–306，非 318）；运行 `npm -C packages/shared test -- test/design-md-ai-rollout.gate.test.ts`、`node scripts/verify-monitoring.mjs`；提交 `docs: 同步第十批注册/端闸 break-glass 设计与运维手册`。

---

## 代码审查与全量验证

### Task 15：独立代码审查 + 修复 + 全量验证

1. 启动独立 reviewer 审 `a3aa483..HEAD` diff，对照 spec/plan 逐条核对；分级 Critical/Important/Minor；Critical/Important 必修并补测试；Minor 处置登记。
2. 逐包验证：
   - `npm -C packages/protocol test` + `run lint`（必要时 `build`）
   - `npm -C packages/user-service test` + `run lint`
   - `npm -C packages/api-gateway test` + `run lint`
   - `npm -C apps/client test` + `run lint`
   - `npm -C packages/config-service test` + `run lint`
   - `npm -C packages/shared test` + `run lint`
   - `npm -C packages/payment-service test` + `run lint`
   - `npm -C packages/room-service test` + `run lint`
   - `npm -C packages/robot-service test` + `run lint`
   - `npm -C packages/currency-service test` + `run lint`
   - `npm -C tools/conformance test` + `run lint`（或对应 build/tsc）
   - `node scripts/verify-admin-static.mjs`、`node scripts/admin-players-probe.mjs`、`node scripts/admin-config-tabs-probe.mjs`、`node scripts/verify-monitoring.mjs`、`node scripts/verify-k8s-manifests.mjs`
3. 更新本计划「执行状态」与 spec「审查记录/代码审查记录」；提交 `docs(plan): 记录第十批代码审查处置、执行状态与全量验证结果`。
4. 确认工作区干净；不推送/不部署/不打 tag/不合并 master。

---

## 计划审查记录

### 计划对抗审查（2027-01-01，独立 reviewer）

结论：**阻断 0 / 高 1（H1）/ 中 5（M1–M5）/ 低 8（L1–L8）**，无需产品/安全再裁决（设计审查 H1 已由用户裁决按端两个独立 env 并在 spec/plan 贯彻）。已全部吸收修订：

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| H1 | 高 | S2 两段 Lua 真实脚本文本未钉死且 plan 漏静态断言（Fake 按导入常量识别 ⇒ 脚本写坏也能 fake-green；真实 Redis 契约本机 skip） | spec §3.2.1 附完整两段 Lua 原文 + fake 语义对齐 + 静态断言清单；plan Task 6/7 补脚本静态文本断言（条件删 `GET`/`==`/`DEL`/`return 0`；markDone `pcall(cjson.decode`/`type(rec) ~= 'table'`/`ARGV[2..4]`/`rec.state ~= 'issued'`/四枚举/`SET`+`EX`/`DEL KEYS[2]`/`return 0/1`）。 |
| M1 | 中 | Task 3 独立 TDD「确认红」在 Task 2 完成后不成立 | 已改 Task 3：与 Task 2 合并提交——接口层交错用例在 Task 2 实现前写入并跑红（旧实现多步命令下断言不成立），实现后全绿；Task 3 不单独提交。 |
| M2 | 中 | `auth.service.test.ts` fake 未知 script 回落手机锁分支会把 ROTATE 误吞；Task 3 包装 eval 递归风险 | 已改 Task 2/3：ROTATE 分支必须置于 phone-lock fallback 之前并收窄 fallback 识别（`rest.length === 2` + 脚本特征）；包装 eval 先捕获 `getMockImplementation()` 再委派。 |
| M3 | 中 | Task 12 集成夹具缺细节（`import type` 无法 new、快照 cell 形状 `{value,version}` 写错会得到空快照 `{}`）；Task 11 简写 `{app:true,h5:true}` 歧义 | 已改 Task 11/12/14：统一 `snapshotWith` cell 形态；`auth.service.test.ts` 改值导入 + fake `ConfigClient`；null 快照不调 `onModuleInit`；就绪路径 `CONFIG_SYNC_DISABLE_PUSH` + `waitForFirstSnapshot` + finally `onApplicationShutdown`；还原 `CONFIG_SYNC_SAFETY_NET_MS`；Logger sink 显式安装/还原。 |
| M4 | 中 | Task 1 fake 漏坏版本/坏索引分支与 `KEYS[5]`/`ARGV[8]`/TYPE 顺序静态断言 | 已改 Task 1/§4.1：补坏版本值/坏索引类型 fake 用例（不改键、返回对应状态）与 `KEYS[5]`/`ARGV[8]`/`TYPE` 先于失配静态断言。 |
| M5 | 中 | 部署物料无 k8s 静态核验（现有 verify-k8s 不查 env 键） | 已改 Task 13：增加 compose 三行 + configmap 三空键 + user-service/api-gateway `configMapKeyRef(optional: true)` 静态核验清单。 |
| L1 | 低 | FakeRedis eval 内部若调公开 set/del 会多记 calls/触发注入；多 KEYS 匹配未实现 | 已改 Task 6/7/spec §4.2：eval 内部直接操作共享存储/TTL 表与 `applyDel` 语义，只记一条 eval call；为 eval 单独做多 KEYS pending 匹配，保留 watch 多 KEYS 逻辑；「无 watch/multi/exec」断言前清空 calls。 |
| L2 | 低 | TTL 参数 `'172800'` 无观测手段；缺尾随垃圾样例 | 已改 Task 7/spec §4.2：用 `vi.spyOn(redis,'eval')` 或 `calls` 增 args；尾随垃圾 JSON 纳入 fake 分支与契约。 |
| L3 | 低 | `relief.test.ts` `redisWrites()` 过滤未含 `eval` | 已改 Task 7：把 `eval` 纳入过滤口径（当前路径不触发也保持完整）。 |
| L4 | 低 | env 清理名单与真实风险不对齐；maintenance 主 describe 既有 SITE 清理缺失 | 已改 Task 11：清理重心放 client-gate.middleware/两新测试；顺手给 maintenance.middleware 主 describe 补 `SITE_MAINTENANCE_FAIL_CLOSED` 清理。 |
| L5 | 低 | middleware 新用例 warn 计数预期不明（启动/active/blocked 三类） | 已改 Task 11：按消息片段分别断言次数，`vi.restoreAllMocks()` 还原 Date.now spy，afterEach 还原 env/Logger。 |
| L6 | 低 | middleware 类头「仅 pull 快照后 false 才拒」注释失效未列；kill-switch spec 风险表行号 318 有误 | 已改 Task 14：middleware 注释补一句（不改代码）并列入 Files；kill-switch spec 改为 §8 风险表约 278–306 行，§10 历史正文仅在必要处追加注记。 |
| L7 | 低 | `session-sid-family` §3.2/221 行 `cleanupNewPair` 旧文未注记 | 已改 Task 4：在该处加「第十批已由单段 `ROTATE_SESSION_LUA` 取代（保留历史）」注记。 |
| L8 | 低 | Task 12 漏 `REGISTER_FAIL_CLOSED_WARN_INTERVAL_MS === 5000` 断言；null 快照/Logger sink 细节 | 已改 Task 12：补常量断言；明确 null 快照不调 `onModuleInit` + 构造前装 sink；显式装/还原 Logger（防既有 `overrideLogger(false)`），finally 还原三 env。 |

修订后开工。

## 执行状态

- [x] Task 1（S1a）`session-store.ts` rotate Lua — `a6f7256`
- [x] Task 2+3（S1b/S1c）`TokenService.rotate` 重写 + fake 迁移 + 接口层交错用例 — `1036866`
- [x] Task 4（S1d）S1 opt-in 真实 Redis 契约 — `80b2c20`
- [x] Task 5（S1e）S1 文档注记（R28/旧 spec/design §5.1/§11）— `c553e38`
- [x] Task 6（S2a）conditionalDelIdx Lua + FakeRedis eval — `ee455ce`
- [x] Task 7（S2b）markDone Lua + 测试迁移/补齐 + ad-callback/relief 同步 — `bf54d5c`
- [x] Task 8（S2c）S2 opt-in 真实 Redis 契约 — `338d198`
- [x] Task 9（S2d）S2 文档注记（N131/ads spec/design）— `7039100`
- [x] Task 10（S3a）`fail-closed-env` 抽取 + `SiteGateService` 复用 — `ab94bce`
- [x] Task 11（S3b）`ClientGateService` 按端两 env fail-closed + HTTP/WS 测试 — `1f189f2`
- [x] Task 12（S3c）`ConfigCacheService.registerEnabled` fail-closed + 集成测试 — `2e40d4e`（测试类型/导入修正 `eabe24e`）
- [x] Task 13（S3d）部署物料（compose 三行 / configmap 三键 / 两 Deployment 引用）— `503bd8f`
- [x] Task 14（S3e）S3 文档与机械闸（design/playbook/first-deploy/旧 spec/台账/NEW_ENVS）— `626f744`
- [x] Task 15 代码审查 + Minor 修复 + 全量验证 — 审查/补测提交 `d3c5d79`；本节及 spec §8 记录见本提交

### 代码审查记录（独立 reviewer，范围 `a3aa483..d3c5d79`）

结论：**Critical 0 / Important 0 / Minor 8（M1–M8）**；均在 `d3c5d79` 修复或处置（M7 为本计划/spec 记录提交）：

- M1：补 `findOrCreate` 条件删 `eval` reject / 严格响应非法（`null`/`''`/`'01'`/`2`/`-1`/`1.5`/`{}`/`true`）直测 ⇒ `ClaimTransientError` 且索引/记录不改、无孤儿。
- M2：`claim.service.test.ts` 头注/两交错用例标题与 `fake-currency-db.ts` T12 头注同步 Lua 化现状（原 WATCH/EXEC 两窗口合并为 eval 观察值比对层；保留 watch/multi/exec 通用语义 + 续期 MULTI 说明）。
- M3：`session-store.test.ts` fake 重放改用未见 `x1/x2` 并断言新键不存在、索引与 TTL 不变。
- M4：`client-gate.service.test.ts` 补 `CLIENT_H5_FAIL_CLOSED=''` + null 放行无 warn；socket 快照优先用例在删 env 后重建网关，真正覆盖「env 未设 + 快照 false」；新 describe 还原 `INTERNAL_SERVICE_TOKEN`。
- M5：`config-cache.test.ts` 新 describe 保存/还原宿主 `CONFIG_SYNC_*` 原值。
- M6：playbook 维护小节断句顺序修正（把注册/端闸指引移到维护句之后）。
- M7：本计划执行状态与 spec §8 代码审查记录落盘（本提交）。
- M8：`session-store.ts` 多余空行清理；socket 既有 `INTERNAL_SERVICE_TOKEN` 未还原属既有写法（新 describe 已自还原，登记）。

核实通过项（reviewer）：S1 Lua 文本/参数/严格解析/错误映射/并发串行序/legacy/ver/mcp/sid/TTL/索引/旧 access 保留与测试覆盖；S2 两脚本/预读+Lua 校验/fake 口径一致/竞败不覆盖/并发/静态断言/`ad-callback` 落序迁移；S3 三 env 严格解析/两键独立/快照优先/last-good/启动与按端限频 warn 首次必打不回显值/HTTP+WS+注册集成/既有维护闸与导出兼容/测试隔离；部署三 env 与文档/机械闸一致；无偷带无关改动。

### 全量验证结果（最终 HEAD 后复跑，`a3aa483..` 之外无改动）

- `packages/protocol`：test 46 files / 564 passed；lint 通过。
- `packages/user-service`：test 40 passed | 1 skipped（665 passed | 3 skipped；含 opt-in rotate Redis 契约 3 skipped）；lint 通过。
- `packages/api-gateway`：test 33 passed | 1 skipped（625 passed | 1 skipped；既有 session-revocation Redis 契约 skip）；lint 通过。
- `apps/client`：test 191 passed | 2 skipped（2664 passed | 2 skipped）；`vue-tsc --noEmit` 通过。
- `packages/config-service`：test 28 passed | 1 skipped（567 passed | 3 skipped）；lint 通过。
- `packages/shared`：test 74 files / 886 passed + hz-performance 1 file / 1 passed；lint 通过；`design-md-ai-rollout.gate.test.ts` 8 passed。
- `packages/payment-service`：test 19 files / 470 passed（首轮与其它大包并行时 3 文件环境性失败，单独复跑全绿，登记环境边界）；lint 通过。
- `packages/room-service`：test 75 files / 1277 passed；lint 通过。
- `packages/robot-service`：test 19 files / 160 passed；lint 通过。
- `packages/currency-service`：test 56 passed | 1 skipped（643 passed | 2 skipped；含 opt-in claim Redis 契约 2 skipped；并行全量曾出现 3 文件环境性失败，单独/串行复跑全绿，登记环境边界）；lint 通过。
- `tools/conformance`：test 8 files / 85 passed；lint/tsc 通过（本机无 Docker 不跑真栈切片）。
- 脚本：`verify-admin-static.mjs` 1231 checks passed；`admin-players-probe.mjs` all checks passed；`admin-config-tabs-probe.mjs` all checks passed；`verify-monitoring.mjs` 303 checks passed；`verify-k8s-manifests.mjs` 通过（99 docs）。
- 边界：本机无 `REDIS_CONTRACT_URL`（无 Redis），user-service 3 条与 currency-service 2 条真实 Lua 契约 skip；无 Docker 不跑真栈 conformance / 真容器；真实 Lua 由有 Redis 环境/权威轮执行契约验证。
- 工作区干净；未推送/未部署/未打 tag/未合并 master。
