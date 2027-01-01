# 第十一批（非增长）实现计划：S1 续期条件 Lua / S2 签发会话对原子化 / S3 结算残差告警

> 对应 spec：`docs/superpowers/specs/2027-01-01-batch11-residual-atomicity-settle-residue-alert-design.md`（设计对抗审查与修订见该 spec §8）。
> 基线：`dev` = `dca9d8e`。流程：`docs/dev-process.md`（TDD：红 → 绿 → 独立 commit）。
> 无 pnpm/Docker/Redis：使用 `npm -C <pkg> test` / `npm -C <pkg> run lint`；opt-in Redis 契约（`REDIS_CONTRACT_URL`）本机 skip 并登记；不跑真栈 conformance。
> 每 commit 尾行：`Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。不推送/不部署/不打 tag/不合并 master。

## Global Constraints

- 不新增配置键、协议错误码/字段、DB 迁移、新 Redis 键/pub-sub 频道、成长类功能；不改 admin 功能、客户端、conformance 被测实现（S3 仅同步规则计数/名集断言）。
- 不改键名/键值/TTL（claim 900/172800；session 2h/7d、索引 7d）；不改 `conditionalDelIdx`/`markDone`；不改 `findOrCreate` 的 NX/补偿/条件删/日期口径/落序/指标/至多 2 轮/返回形态。
- 不改登录签发版本语义（不新增版本前置校验/拒绝）；`issuePair`/`currentVersion`/`rotate`/`revoke`/`revokeAll`/`revokeFamily`/`sessionState`/`isActive`/`AuthService` 行为不变。
- 不改资金算法/指标定义/阈值/协议/配置/DB；不改 `ad-callback`/钱包/救助业务规则。
- 不弱化既有测试断言；机制耦合断言（`set` 次数、手机锁释放 `eval` 次数、`multi/expire`）随实现迁移为等价或更强断言并在 commit/计划中说明。
- S3 severity/for 与 defense-path 口径按用户裁决（spec §0.1 U1/U2）；未裁决前不落告警规则文本/计数。
- 全量验证覆盖：protocol、user-service、api-gateway、apps/client、config-service、shared、payment-service、room-service、robot-service、currency-service、tools/conformance 的 test/lint；`node scripts/verify-admin-static.mjs`、`node scripts/admin-players-probe.mjs`、`node scripts/admin-config-tabs-probe.mjs`、`node scripts/verify-monitoring.mjs`、`node scripts/verify-k8s-manifests.mjs`。
- 每个任务完成更新本计划勾选/执行状态并单独 commit。

---

## S1：广告救助领取凭证复用续期条件 Lua（currency-service）

### Task 1（S1a）：`RENEW_CLAIM_LUA` + `findOrCreate` 复用分支 + FakeRedis 续期语义 + 单测

- **Files**：`packages/currency-service/src/ads/claim-lua.ts`、`packages/currency-service/src/ads/claim.service.ts`、`packages/currency-service/test/helpers/fake-currency-db.ts`、`packages/currency-service/test/claim.service.test.ts`。
- **Interfaces**：`RENEW_CLAIM_LUA`（纯常量，`claim.service.ts` import/re-export）；私有 `renewClaim(userId, observed, rec): Promise<number>`；`findOrCreate` 复用分支改为 `renewClaim` 成功返回 reused，返回 0 时 `continue` 进入下一轮（D1–D4）。
- **TDD 步骤**：
  1. 先写失败测试：
     - 脚本静态断言：`RENEW_CLAIM_LUA` 含 `redis.call('GET', KEYS[1])`、`pcall(cjson.decode`、`type(rec) ~= 'table'`、`type(rec.userId) ~= 'string'`、`type(rec.date) ~= 'string'`、`ARGV[2]`/`ARGV[3]`/`ARGV[4]`、`rec.state ~= 'issued'`、四枚举字符串、`GET', KEYS[2]`、`~= ARGV[1]`（**不是 `== ARGV[1]`**）、`EXPIRE', KEYS[1]`、`EXPIRE', KEYS[2]`、`e1 == 1 and e2 == 1`、`return 0`/`return 1`；不含 `DEL`、不含 `'SET'`。
     - FakeRedis `eval` RENEW 语义自证（D5）：成功返回 1 且两键 TTL 回 900、值/索引不变；记录缺失/畸形 JSON/数组/`null`/标量/尾随垃圾/缺 userId/缺 date/字段（userId/date）**与 ARGV 快照不匹配**/非 issued（done/weird）/`result:null`/非法 result/result 非 string/索引改指他 nonce/索引缺失 ⇒ 返回 0 且两键 TTL 保持种子值（如 172800/100）、值不变；额外未知字段允许 ⇒ 1；`calls` 只多一条 `{op:'eval', key:REC+','+IDX, value:RENEW_CLAIM_LUA}`；`failKeys` 命中 REC 或 IDX ⇒ 抛错；未知脚本仍抛。
     - `findOrCreate` 观察命中复用：续期走恰一次 `eval(RENEW_CLAIM_LUA, 2, REC(nonce), IDX(user), nonce, userId, date, '900')`；该调用前后无 `multi`/`expire` 调用（清空 calls 后断言）；两键 TTL 900、返回 `{nonce, date, reused:true}`。既有 NX 竞败分支的 `reused:true` 不纳入「恰 1 次 RENEW」断言。
     - 并发交错（done 先于续期）：`redis.injectBefore('eval', async () => { await svc.markDone(nonce, 'granted') }, { key: REC(nonce) })` 后 `findOrCreate` ⇒ 旧 done 记录 TTL 保持 172800、result='granted' 不被覆盖、旧 nonce 不被复用（按 D4 收敛返回新凭证 `reused:false`、新 nonce、索引指新 nonce、旧 done 记录仍在）；**另直接脚本用例**：先 `markDone`（done TTL 172800 + 索引删），再 `redis.eval(RENEW_CLAIM_LUA, 2, REC(nonce), IDX(user), nonce, user, date, '900')` 返回 0、done 记录 TTL 仍 172800、索引保持已删。
     - 续期先于 done：`findOrCreate` 复用成功后 `markDone` ⇒ 最终 done 记录 TTL 172800、索引删、result 正确。
     - 其他不续期交错（种子 TTL 100/100，`injectBefore('eval', {key: REC(nonce)})`）：**对手改写记录必须带 `'EX', 100` 保留种子 TTL**（FakeRedis 无 EX 的 SET 会清 TTL，与真实 Redis 一致；或用 `markDone` 落定按 172800 断言）。对手改记录为畸形/非 issued（done）⇒ 旧记录 TTL 不回升 900、按 D4 悬垂清理/新建；对手把索引改指他 nonce（配合法 issued winner 记录）⇒ 旧记录 TTL 保持 100、返回 winner（reused:true、date=winner.date，不重锚）；对手删索引 ⇒ 旧记录 TTL 保持 100、收敛新建新凭证（索引新 nonce）；**字段失配用例拆两类**：① 直接 `eval(RENEW_CLAIM_LUA, …, 旧快照 userId/date)` 于对手改成另一合法 issued（userId/date 改，带 EX 100）记录后 ⇒ 返回 0、记录 TTL 保持 100；② `findOrCreate` 交错对手改成另一合法 issued 记录 ⇒ 第 1 轮旧快照 0、第 2 轮新快照续期成功返回**新 date**（不对旧 TTL 断言保持 100；不返回旧 date）。
     - **有界性（L2）**：首签后 `vi.spyOn(r,'eval').mockImplementation(async (script) => script === RENEW_CLAIM_LUA ? 0 : ...)`（或 `mockResolvedValue(0)` 仅对 RENEW 路径；**不用 `injectBefore` 备选**）使 RENEW 连续返回 0（记录/索引保持合法 issued）⇒ `findOrCreate` 恰调用 2 次 RENEW eval 后抛 `ClaimTransientError`（不无限循环；记录/TTL/索引不被改）。
     - 严格响应负例（mock eval 返回 `null`/`''`/`2`/`-1`/`1.5`/`'01'`/`{}`/`[]`/`true`/`'ok'`）与 eval reject ⇒ `ClaimTransientError`；记录保持 issued、两键 TTL 种子值不变、索引不变。
     - 同实例并发 `findOrCreate × markDone`：两个 `ClaimService` 共享 FakeRedis，**先 `const { nonce } = await s1.findOrCreate('u-1')`（或 seed 合法 issued 记录+索引）取得 nonce 后再并发** `Promise.all([s1.findOrCreate('u-1'), s2.markDone(nonce,'granted')])` 后 done 记录 TTL 恒 172800、result 为 granted、绝不出现 done→900；重复多轮每轮重新 seed/首签（不要求固定谁先，断言终态不变量；另以注入用例钉死两序）。
     - 同步 `claim.service.test.ts`/`fake-currency-db.ts` 头注（续期 MULTI 已改 RENEW Lua，watch/multi/exec 仅余通用语义测试）与 `claim-lua.ts` 头注（第十一批）。
  2. 运行 `npm -C packages/currency-service test -- test/claim.service.test.ts` 确认红（新断言/新语义在旧实现上失败）。
  3. 实现 `RENEW_CLAIM_LUA`、`renewClaim`、复用分支替换与 FakeRedis eval 分支（D1–D5）；头注更新（关闭 L7）。
  4. 运行 `claim.service.test.ts` 确认绿（既有 39 用例保留 + 新增）。
  5. 提交：`feat(currency): 领取凭证复用续期改为条件 Lua（关闭 L7 残余）`。

### Task 2（S1b）：opt-in 真实 Redis 契约（续期）

- **Files**：`packages/currency-service/test/claim.service.redis-contract.test.ts`。
- **步骤**：追加 `itRedis` 用例（唯一前缀，finally 清理）：
  - 正常续期：种子 issued rec + 索引指向它（`EX 60` + TTL 扰动），`redis.eval(RENEW_CLAIM_LUA, 2, REC, IDX, observed, user, date, '900')` 返回 1，两键 TTL 均 **>100 且 <=900**（非 60 种子；防「未续期」假实现），值与索引不变；再次调用返回 1（幂等）。
  - done 不缩短：`ClaimService.markDone` 落 done（TTL≈172800、索引删）后直接 eval RENEW（或 `findOrCreate` 触发）⇒ 返回 0；done 记录 TTL > 172000（绝非 900）、索引仍不存在、`result` 保持。
  - 索引不匹配（指向他 nonce）/索引缺失：eval 返回 0；记录 TTL 保持 <=60、值不变。
  - 畸形/非 issued/字段不匹配/`result:null`/数组/null：eval 返回 0 不改记录/TTL/索引。
- 提交：`test(currency): 领取凭证续期 Lua 真实 Redis 契约（opt-in）`。

### Task 3（S1c）：S1 文档注记（N131 / ads-relief spec & design）

- **Files**：`docs/superpowers/plans/deviation-ledger.md`（N131）、`docs/superpowers/specs/2026-10-11-ads-relief-spec.md`、`docs/superpowers/specs/2026-10-11-ads-relief-design.md`。
- **步骤**：保留历史正文；N131 追加「第十一批（2027-01-01）· L7 残余关闭」：复用续期改 `RENEW_CLAIM_LUA` 条件续期（记录形状/字段快照/state/result/索引 === observed 全通过才 EXPIRE 两键 900；否则 0 零写入、done TTL 172800 不再被缩短、不覆盖 result/不删索引），`findOrCreate` 返回 0 时按既有至多 2 轮重新观察收敛；真实 Lua 由 opt-in `REDIS_CONTRACT_URL` 契约与权威轮验证（本机 skip）；既有其他残余（legacy/混跑、索引丢失、EVAL 响应歧义、多页签、边界输入、at-most-once/best-effort 等）不受影响。ads-relief spec §2.6 复用行/并发注记/落序注记与 design 落序+计数注记各追加第十一批说明（原「不在本批范围」改「第十一批已关闭」，保留历史）。
- 提交：`docs: 同步第十一批续期条件 Lua 残余注记（N131/ads-relief）`。

---

## S2：登录/注册签发会话对原子化（user-service）

### Task 4（S2a）：`ISSUE_SESSION_PAIR_LUA` + `issueSessionPair` + session-store 单测

- **Files**：`packages/user-service/src/auth/session-store.ts`、`packages/user-service/test/session-store.test.ts`。
- **Interfaces**：`IssueSessionPairParams`、`ISSUE_SESSION_PAIR_LUA`、`issueSessionPair(redis: Pick<Redis,'eval'>, params): Promise<'ok'>`（D8/D9）。测试 import：`ISSUE_SESSION_PAIR_LUA`、`issueSessionPair`（需类型再 `IssueSessionPairParams`）；**`sessionFake` 现定义在 `describe('...ROTATE_SESSION_LUA...')` 内部（`session-store.test.ts:255,269`）**：需提到模块作用域（或新建独立 `issueFake`）并加 `ISSUE_SESSION_PAIR_LUA` 分支，既有 rotate/族撤销用例保持绿。
- **TDD 步骤**：
  1. 先写失败测试（`session-store.test.ts` 新 describe）：
     - 脚本静态断言：含 `TYPE`/`SADD`/`EXPIRE`/`SET`/`'EX'`/`'ok'`/`'invalid-state'`/`KEYS[3]`/`ARGV[6]`/`ARGV[4]`/`ARGV[5]`；两次 `redis.call('SET'`；不含 `DEL`/`INCR`；`TYPE` 预检位于 `SADD` 与 `SET` 之前；`SADD`/`EXPIRE` 索引位于会话键 `SET` 之前。
     - 参数逐字：`issueSessionPair(redis, {userId:'u1', accessJti:'a1', refreshJti:'r1', sessionValue:'sid-1', accessTtl:7200, refreshTtl:604800, indexTtl:604800})` ⇒ `eval(ISSUE_SESSION_PAIR_LUA, 3, 'session:a1', 'session:r1', 'session:user:u1', 'sid-1', '7200', '604800', 'a1', 'r1', '604800')`。
     - 严格解析：`['ok']` 返回 `'ok'`；`['invalid-state']` 抛 `/invalid issue session pair state/`；`null`/`''`/`true`/`{}`/`[]`/`['ok','x']`/`['weird']`/`[1]`/`[new Array]` ⇒ `/invalid issue session pair response/`；eval reject 原样上抛。
     - fake Redis 语义（sessionFake 增 `ISSUE_SESSION_PAIR_LUA` 分支：TYPE 预检 `store.has(kIdx)` ⇒ `['invalid-state']`；SADD 集合（保留既有成员）、EXPIRE 索引 TTL、两条 SET EX 值/TTL、返回 `['ok']`）：成功签发两键值/TTL、索引成员/TTL、版本键不变；legacy `sessionValue:'1'`；二次调用幂等（索引成员不重复、TTL 刷新）；索引已有其他成员保留；坏索引类型（`store.set(sessionIndexKey,'not-a-set')`）⇒ 抛错且两会话键未写入、store 不变。
  2. 运行 `npm -C packages/user-service test -- test/session-store.test.ts` 确认红。
  3. 实现 D8/D9 的 `ISSUE_SESSION_PAIR_LUA` 与 `issueSessionPair`；头注更新。
  4. 跑绿。
  5. 提交：`feat(user): 签发会话对原子 Lua（issueSessionPair）`。

### Task 5（S2b）：`TokenService.issuePairAtVersion` 迁移 + token/auth 测试

- **Files**：`packages/user-service/src/auth/token.service.ts`、`packages/user-service/test/token.service.test.ts`、`packages/user-service/test/auth.service.test.ts`。
- **TDD 步骤**：
  1. 测试先行：
     - `token.service.test.ts`：import `ISSUE_SESSION_PAIR_LUA`；fakeRedis `eval` 增 `ISSUE_SESSION_PAIR_LUA` 同步分支（参数 `kA,kR,kIdx,sv,aTtl,rTtl,aJti,rJti,iTtl`；`store.has(kIdx)` ⇒ `['invalid-state']`；SADD/EXPIRE 索引/两条 SET 写 store+ttl；返回 `['ok']`）；未知脚本仍抛。
     - 迁移用例 1「access 2h / refresh 7d…」：删除 `redis.set` 调用 2 次断言，改断言 `redis.eval` 恰 1 次（`mock.calls[0][0] === ISSUE_SESSION_PAIR_LUA`、`numKeys=3`、KEYS/ARGV 逐字含 access/refresh jti、sid、TTL 字符串），`redis.set/sadd/expire` 均未调用；保留全部终态断言（两键值=sid/TTL、索引成员/7d TTL、ver=0、无 mcp、sid 一致、exp 差值）。
     - **既有用例迁移**：①「轮换：旧 refresh 立即失效…」（`:203-235`）先 issuePair 再 rotate，末尾断言 `eval` 恰 1 次且首脚本 ROTATE ⇒ 在 rotate 前 `redis.eval.mockClear()`（或按脚本过滤），保留「rotate 恰 1 次 ROTATE」判别力；②「Redis 故障：currentVersion/issuePair/rotate/revokeAll…」（`:542`）`redis.set.mockRejectedValueOnce` 改 `redis.eval.mockRejectedValueOnce`，保留 503/不返回半对断言。
     - 新增/补充：显式 expectedVersion=2 + `mustChangePassword` ⇒ ver/mcp/sid 均正确；`issuePair` 走 `ISSUE_SESSION_PAIR_LUA` 的单次 eval（已在迁移用例覆盖）；legacy `'1'` 通过直接调用 `issueSessionPair`（参数 `sessionValue:'1'`）验证两键值 `'1'`/TTL（或经 `(service as any).issuePairAtVersion(user, 0, undefined)` 验证写 `'1'`、无 sid）；严格响应/非法响应映射（`redis.eval.mockResolvedValueOnce(['invalid-state'])`、`['weird']`、`null`、`[]`、`['ok','x']` ⇒ `issuePair` 抛 `DomainError(UPSTREAM_UNAVAILABLE)`）；真实 fake 坏索引类型（`redis.store.set(sessionIndexKey('u1'), 'not-a-set')`）⇒ 503 且会话键未写入；Redis 异常（`redis.eval.mockRejectedValueOnce`）⇒ 503；既有「旧无索引会话版本 +1 后 rotate 拒绝」保持绿。
     - `auth.service.test.ts`：**import `ISSUE_SESSION_PAIR_LUA`**；fakeRedis `eval` 增 `ISSUE_SESSION_PAIR_LUA` 分支（置于 `if (script !== RECORD_AUTH_FAILURE_LUA)` 手机锁 fallback 之前；TYPE 预检 `store.has(kIdx)` ⇒ `['invalid-state']`；SADD/EXPIRE/SET EX 用 `now()` 计算 expiresAt/SADD sets）；「同手机号锁：成功/失败都释放（Lua 条件删）」的 `redisMock.eval` 总次数断言改为按脚本过滤并分分支精确计数：**成功注册 = release 脚本**（`String(c[0]).startsWith("if redis.call('get', KEYS[1]) == ARGV[1]")`）**恰 1 次 + ISSUE_SESSION_PAIR_LUA 恰 1 次**；**空码失败（邀请码必填但空码，`issuePair` 未发生）= release 脚本恰 1 次 + ISSUE_SESSION_PAIR_LUA 0 次**；保留「释放必发生」判别力；其余既有用例保持绿（如受新 eval 影响，只按脚本过滤迁移计数断言并说明）。
  2. 运行 `npm -C packages/user-service test -- test/token.service.test.ts test/auth.service.test.ts` 确认红（旧实现 set 多次/无 ISSUE eval/坏类型不拒绝）。
  3. 实现 `TokenService.issuePairAtVersion` 改调 `issueSessionPair`（移除 Promise.all），头注更新；不改其他方法。
  4. 跑绿（含既有全部 auth/token 用例）。
  5. 提交：`feat(user): 登录签发会话对改为单段 Lua 原子写入`。

### Task 6（S2c）：opt-in 真实 Redis 契约（issueSessionPair）

- **Files**：`packages/user-service/test/session-store.redis-contract.test.ts`。
- **步骤**：追加 `itRedis` 用例（唯一前缀，finally 清理）：
  - 成功签发：两键值=sid、TTL > 7100 / > 604000、索引成员恰 {access, refresh} 且 TTL > 604000、版本键不存在/不变；
  - legacy `'1'`：两键值 `'1'`、TTL 正确；
  - 错误脚本响应映射：索引键先 `SET` 为 string ⇒ `issueSessionPair` 以 `/invalid issue session pair state/` 拒绝，两会话键不存在、索引仍为 string（零写入）；清理；
  - 幂等/不重复：同参数二次调用成功、索引成员集合仍恰 2、TTL 仍有效；
  - 索引已有既有成员时保留并追加。
- 提交：`test(user): 签发会话对 Lua 真实 Redis 契约（opt-in）`。

### Task 7（S2d）：S2 文档注记（design.md §5.1/§11、R28、旧 spec/plan）

- **Files**：`docs/design.md`、`docs/ops/first-deploy.md`（第 1172 行残余④注记）、`docs/superpowers/plans/deviation-ledger.md`（R28 末追加）、`docs/superpowers/specs/2026-12-31-session-sid-family-design.md`、`docs/superpowers/specs/2026-12-31-account-security-design.md`、`docs/superpowers/specs/2027-01-01-batch10-session-rotate-claim-lua-failclosed-design.md`、`docs/superpowers/plans/2027-01-01-batch10-session-rotate-claim-lua-failclosed.md`。
- **步骤**：`design.md` §5.1 头注/轮换段/存储段补登录/注册签发改单段 `ISSUE_SESSION_PAIR_LUA` 原子写入；§5.1 残余与 §11 会话残余注记更新：关闭 `issuePairAtVersion` 四条写入非原子（半写入/未入索引孤儿窗口），**§11 增补「登录签发已单段 Lua 原子化（第十一批）」说明**，保留 EVAL 响应歧义/legacy/混跑/索引丢失/多页签等残余；**R28 注记不是独立行**——在 `deviation-ledger.md` N53 行单元格内（`deviation-ledger.md:296`）R28 注记串末尾（第十批注记之后）追加 `<br>【2027-01-01 第十一批…】`（保持表格结构）；session-sid-family `:405`「set 次数仍为 2」与 §5 并发残余/D10、account-security `:251`「既有断言保持（set 次数=2 等）」与 D4/§3 追加第十一批注记（set 次数断言已迁移 0；收窄/关闭登录签发非原子，保留历史与真实 Redis 验证边界）；batch10 spec（§1.1/§2.4 D9/§5 S1/§5 S2 L7 相关行）与 batch10 plan（「不改 issuePair 写入」/L7 不在范围）追加第十一批注记（登录签发非原子/L7 均已关闭）；first-deploy `:1172` 残余④「logout 与并发 rotate 窄窗口」标注第十批已关闭（rotate 单段 Lua 原子化）。
- 提交：`docs: 同步第十一批登录签发原子化残余注记`。

---

## S3：结算残差异常 Prometheus 告警规则与监控同步

### Task 8（S3a）：告警规则 + 机械闸（verify-monitoring + conformance 断言同步）

- **前置**：用户 2027-01-01 裁决 U1/U2——`severity: warning`、`for: 5m`；任何增量 >0 都告警，runbook 区分防御路径（无赢家/Σraw≤0）与分配算法回归。
- **Files**：`deploy/monitoring/prometheus/rules/ftl-alerts.yml`、`scripts/verify-monitoring.mjs`、`tools/conformance/src/slices/slice-16-monitoring.ts`、`tools/conformance/src/slices/slice-18-gold-room.ts`、`tools/conformance/src/slices/slice-24-ads-relief.ts`。
- **TDD 步骤**：
  1. 先改 `scripts/verify-monitoring.mjs` 的期望（EXPECTED_ALERTS 增 `CurrencySettleResidueNonZero`、头注期望 45/42、ALERT_PREDICATES 增 `['sum by (game_type)', 'increase(currency_settle_residue_total[10m])', '> 0', '防御路径', 'currency_ops']`、不入 `GLOBAL_ALERTS`、结构断言数组增该名（labels.severity + annotations.summary）并追加 runbook 存在/含 `防御路径`/`roomCode`/`currency_ops` 断言（**与 YAML runbook 共同包含的字面量清单：`防御路径`、`roomCode`、`currency_ops`；不断言「货币」**）），运行 `node scripts/verify-monitoring.mjs` 确认红（规则未加/头注未改/缺谓词）。
  2. 添加 `ftl-alerts.yml` 规则 `CurrencySettleResidueNonZero`（`severity: warning`、`for: 5m`、`expr: 'sum by (game_type) (increase(currency_settle_residue_total[10m])) > 0'`、`summary: '{{ $labels.game_type }} 结算残差非 0（正常路径应恒 0，非 0 即回归）'`、runbook 说明防御路径 vs 回归 + roomCode/version 查 `currency_ops`（runbook 文本须含 `防御路径`、`roomCode`、`currency_ops`）；置于多玩法/结算区域，含 `game_type` 非全局）；更新头注 `**45 条**`/`45 条 = 42 类` 与历史注记。
  3. 同步字面量（逐文件）：`slice-16-monitoring.ts:93,119,721,772`（注释/提示 44→45）+ EXPECTED_RULES 增名；`slice-18-gold-room.ts:25,159,1634`（计数 44→45 + 分解 `+1 结算残差（第十一批）` + 注释，可加规则名在场断言）；`slice-24-ads-relief.ts:26,176,691,728,731`（计数 44→45 + 分解 `+1 结算残差（第十一批）` + 注释/步骤/失败诊断文案 44→45）。
  4. 运行 `node scripts/verify-monitoring.mjs` 确认绿并记录检查数；`npm -C tools/conformance test` + `run lint` 绿；**静态 grep 自证 44/41 计数残留**（`grep -n "44\|41 类"` 核对 `slice-16/18/24` 仅剩历史注释或已改 45；`ftl-alerts.yml` 恰 45 条 `- alert:`，`verify-monitoring` 已断言）——补救本机 `tools/conformance` 单测不 import slice-18/24 的覆盖缺口。
  5. 提交：`feat(monitoring): 新增结算残差非零告警与规则闸同步`。

### Task 9（S3b）：运维/设计/台账文档同步

- **Files**：`docs/ops/first-deploy.md`、`docs/superpowers/specs/2026-10-26-settle-remainder-to-winners-design.md`、`docs/superpowers/plans/deviation-ledger.md`（结算零头片残余登记）。
- **步骤**：first-deploy「监控（看板与告警）·② 告警都会发到哪里」追加第十一批说明（规则名 `CurrencySettleResidueNonZero`/warning/5m/expr 口径/正常应恒 0/防御路径 vs 算法回归区分/按 roomCode/version 查 `currency_ops` 对账）；settle-remainder design §7「现有告警规则无 residue」行追加第十一批注记（已补规则，保留历史）；deviation-ledger「结算零头分给赢家片」登记段（约 736-737 行「监控告警未加…另立片加规则」）追加第十一批注记（已补规则，保留历史）；核对 `verify-monitoring.mjs` 仍绿。
- 提交：`docs: 同步第十一批结算残差告警清单与已知限制注记`。

---

## 代码审查与全量验证

### Task 10：独立代码审查 + 修复 + 全量验证

1. 启动独立 reviewer 审 `dca9d8e..HEAD` diff，对照 spec/plan 逐条核对；分级 Critical/Important/Minor；Critical/Important 必修并补测试；Minor 处置登记。
2. 逐包验证（无 pnpm 用 npm）：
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
3. 更新本计划「执行状态」与 spec「审查记录/代码审查记录」；提交 `docs(plan): 记录第十一批代码审查处置、执行状态与全量验证结果`。
4. 确认工作区干净；不推送/不部署/不打 tag/不合并 master。

---

## 计划审查记录

### 计划对抗审查（2027-01-01，独立 reviewer）

结论：**可开工 Y**（阻断 0 / 高 0 / 中 2 / 低 7）；已吸收修订（不改设计结论）：

| # | 级别 | 发现 | 处置 |
|---|---|---|---|
| M-1 | 中 | verify-monitoring runbook 必需字面量与 YAML runbook 模板不一致（spec D13 曾写「货币」） | 已改 spec D13 / 本计划 Task 8：共同字面量清单钉死为 `防御路径`/`roomCode`/`currency_ops`（不断言「货币」），YAML runbook 与 verify-monitoring 断言同步。 |
| M-2 | 中 | Task 2 真实续期 TTL 断言 `>0 && <=900` 放过未续期假实现（种子 60 仍通过） | 已改 spec §4.1 / Task 2：正常续期两键 TTL 均 **>100 且 <=900**；不匹配/缺失负对照保持 <=60。 |
| L-1 | 低 | 对手无 EX 的 `SET` 会清 FakeRedis TTL，与「种子 TTL 100 保持」断言冲突 | 已改 Task 1：对手改写带 `'EX', 100`（或 `markDone` 落定按 172800 断言）。 |
| L-2 | 低 | 有界性用例 `injectBefore('eval', {repeat:true})` 备选不成立（脚本仍返回 1） | 已改 spec §4.1 / Task 1：仅用 mock RENEW 返回 0。 |
| L-3 | 低 | 并发 `findOrCreate × markDone` 缺先首签/seed 取得 nonce 前置 | 已改 Task 1：先 `findOrCreate` 取得 nonce 或 seed，再 Promise.all；每轮重新 seed。 |
| L-4 | 低 | `sessionFake` 定义在 rotate describe 内部，新 describe 无法直接复用 | 已改 Task 4：提到模块作用域或新建 `issueFake`，既有用例保持绿。 |
| L-5 | 低 | 测试新增 import 清单不全（`noUnusedLocals`） | 已改 Task 4/5：明确 `session-store.test.ts` 导入 `ISSUE_SESSION_PAIR_LUA`/`issueSessionPair`（类型按需），`auth.service.test.ts` 导入 `ISSUE_SESSION_PAIR_LUA`，`token.service.test.ts` 导入 `ISSUE_SESSION_PAIR_LUA`。 |
| L-6 | 低 | R28 注记不是独立行，在 N53 单元格内注记串末尾 | 已改 Task 7：明确在 `deviation-ledger.md:296` N53 行内 R28 注记串末尾追加 `<br>【2027-01-01 第十一批…】`。 |
| L-7 | 低 | 本地 `tools/conformance` test 不 import slice-18/24，漏改运行时计数会本地全绿 | 已改 Task 8：增加静态 grep 自证 44/41 计数残留（本机不跑真栈 conformance 登记不变）。 |

## 执行状态

- [x] 前置：spec + 实现计划（含设计/计划对抗审查处置）— `e3f5cf7`
- [x] Task 1（S1a）`RENEW_CLAIM_LUA` + `findOrCreate` 复用分支 + FakeRedis 续期语义 + 单测 — `5759f46`
- [x] Task 2（S1b）opt-in 真实 Redis 契约（续期）— `ad83635`
- [x] Task 3（S1c）S1 文档注记（N131 / ads-relief spec & design）— `4d2eedc`
- [x] Task 4（S2a）`ISSUE_SESSION_PAIR_LUA` + `issueSessionPair` + session-store 单测 — `a614f2e`
- [x] Task 5（S2b）`TokenService.issuePairAtVersion` 迁移 + token/auth 测试 — `60a085e`
- [x] Task 6（S2c）opt-in 真实 Redis 契约（issueSessionPair）— `a6a4747`
- [x] Task 7（S2d）S2 文档注记（design.md §5.1/§11、R28、旧 spec/plan）— `ba8f4d5`
- [x] Task 8（S3a）告警规则 + 机械闸（verify-monitoring + conformance 断言同步）— `309f86c`
- [x] Task 9（S3b）运维/设计/台账文档同步 — `bc4c76e`
- [x] Task 10 代码审查 + Minor 修复 + 全量验证 — `863d3b9`；本记录提交见本节/spec §8

### 代码审查记录（独立 reviewer，范围 `dca9d8e..bc4c76e` + Minor 修复 `863d3b9`）

结论：**Critical 0 / Important 0 / Minor 4（M-1–M-4）**，均在 `863d3b9` 修复或处置（M-1 session-sid-family D10 补第十一批注记；M-2 ads-relief design 粗体闭合顺序；M-3 真实 Redis 续期契约补尾随垃圾/非法 result/TTL 断言；M-4 auth.service 测试补 eval 总次数断言）。核实通过项与完整清单见 spec §8「代码审查记录」。

### 全量验证结果（最终 HEAD `863d3b9` 后复跑/定向验证，工作区干净）

- `packages/protocol`：test 46 files / 564 passed；lint 通过。
- `packages/user-service`：test 40 passed | 1 skipped（672 passed | 4 skipped；含 opt-in Redis 契约 4 skipped）；lint 通过。
- `packages/api-gateway`：test 33 passed | 1 skipped（625 passed | 1 skipped；既有 Redis 契约 skip）；lint 通过。
- `apps/client`：test 191 passed | 2 skipped（2664 passed | 2 skipped）；lint（vue-tsc）通过。
- `packages/config-service`：test 28 passed | 1 skipped（567 passed | 3 skipped）；lint 通过。
- `packages/shared`：test 74 files / 886 passed + 1 file / 1 passed；lint 通过。
- `packages/payment-service`：test 19 files / 470 passed；lint 通过。
- `packages/room-service`：test 75 files / 1277 passed；lint 通过。
- `packages/robot-service`：test 19 files / 160 passed；lint 通过。
- `packages/currency-service`：test 56 passed | 1 skipped（655 passed | 3 skipped；含 opt-in claim Redis 契约 3 skipped）；lint 通过。
- `tools/conformance`：test 8 files / 85 passed；lint/tsc 通过（本机无 Docker 不跑真栈切片；仅同步规则计数/名集断言）。
- 脚本：`verify-admin-static.mjs` 1231 checks passed；`admin-players-probe.mjs` all checks passed；`admin-config-tabs-probe.mjs` all checks passed；`verify-monitoring.mjs` 318 checks passed；`verify-k8s-manifests.mjs` 通过（99 个文档）。
- 环境边界：首次全量串行时因本机负载出现 protocol/config-service/api-gateway/room-service 测试 hook/源码闸超时（非 diff 引入）；单独串行重跑全部通过（recorded above）。本机无 `REDIS_CONTRACT_URL`（无 Redis）⇒ user-service 4 条、currency-service 3 条真实 Lua 契约 skip；无 Docker 不跑真栈 conformance/真容器；真实 Lua/规则语法由有 Redis 环境/权威轮验证。
- 工作区干净；未推送/未部署/未打 tag/未合并 master。
