# 麻将 profile 选项层 + 换三张大厅选项 实现计划

> 日期：2026-12-21 ｜ spec：`docs/superpowers/specs/2026-12-21-mahjong-profile-exchange-design.md`
> 基线：`dev` @ `695c7b7`（不提交既有 `AGENTS.md`）

## Global Constraints

- 不改配置键默认值/后端契约/玩法规则；仅新增 4 个 `exchangeThreeSelectable` 键（默认 false）。
- 红中两变体仍默认暗上线/门禁不变；不改兼容承诺/不提交 AGENTS.md。
- 所有提交末尾：`Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`。
- TDD：每任务先写失败测试 → 红 → 最小实现 → 绿 → 提交。
- 改 protocol 后先 `npm -C packages/protocol run build` 再跑依赖 dist 的包测试/探针；改 shared 后 build shared。

---

### Task 1: 协议 profile 注册表 + 新配置键解析（红→绿）

**Files:** `packages/protocol/src/mahjong/profile.ts`（新）、`mahjong/index.ts`、`config.ts`、`messages.ts`、`views.ts`、`validate.ts`、`rpc.ts`（如需要）、tests。

1. 写失败测试：
   - 注册表：base/option profiles 存在、baseVariant/options/version、id 格式；`resolveMahjongProfileRules` 覆盖/不覆盖。
   - `CONFIG_KEYS` 含 4 新键（174 键）；解析严格 boolean；`ClientGameVariantConfig.exchangeThreeSelectable` 类型/解析（config.ts）。
   - 消息校验：`room.match`/`room.join` 携带合法/非法 `profileId`（非麻将带 ⇒ 10001；格式非法 ⇒ 10001）。
2. 实现并跑 `npm -C packages/protocol test` + lint + build；提交 `feat(protocol): 新增麻将 profile 注册表与换三张大厅配置键`。

**Profile 定义：**
```ts
export const MAHJONG_PROFILES = [
  // base profiles (options {})
  { id: 'xzdd', version: 1, family: 'chengdu', baseVariant: 'xzdd', options: {}, option: false },
  ... xlch/xzdd_hz/xlch_hz/tdh/sx
  // option profiles for 4 chengdu variants:
  { id: 'xzdd_exchange_on', ..., baseVariant: 'xzdd', options: { exchangeThree: true }, option: true },
  { id: 'xzdd_exchange_off', ..., options: { exchangeThree: false }, option: true },
  ...
] as const;
```
- helper `mahjongProfileById(id)`, `baseMahjongProfile(variant)`, `optionMahjongProfile(variant, on)`, `isOptionMahjongProfile(def)`, `resolveMahjongProfileRules(rules, def)`。
- `CONFIG_KEYS` 末尾追加 4 键；`GAME_BOOLEAN_KEYS` 加入（或用显式 key 判断）；`ClientGameVariantConfig` add optional field.
- messages `room.match`/`room.join`/`room.matched`/`room.state_update` payload optional `profileId?: string`; RoomInfo optional `profileId?`; validate only mahjong and shape; `validate.ts` `assertVariantOnlyForMahjong`-like check for profileId.

### Task 2: config-service 迁移/种子 + `/api/config` + admin 新键（红→绿）

**Files:** `packages/config-service/src/migrations/1799600000000-MahjongExchangeOption.ts`（新）、`config/client-config.controller.ts`、tests；`admin/app.js`、`scripts/verify-admin-static.mjs`、form probes。

1. 先加测试（migration/client-config/admin static 红）：4 键默认 false 种子、admin 174 键、`games.mahjong.variants.<v>.exchangeThreeSelectable` false/true/坏值 fail-safe。
2. 实现：migration + `client-config.controller.ts` read bool include field；admin `CONFIG_IA` variant rules tabs + `CONFIG_CONTROLS` labels + `CONFIG_NOTES` + update static counts/keys.
3. 更新/新增 admin probe 断言（搜索/渲染新键）；跑 protocol/config-service/admin 探针；提交 `feat(config): 换三张大厅选项后台配置与客户端下发`。

### Task 3: room-service profile 队列/房间/开局 + game-service 记录验证（红→绿）

**Files:** `packages/room-service/src/match/match.service.ts`、`gateway/message.router.ts`、`rooms/rooms.service.ts`、`rooms/rooms.dto.ts`、`rooms/rooms.controller.ts`、`rooms/rooms.start.ts`、config-cache/测试；`packages/game-service` 如需（记录验证）。

1. 测试红：
   - profile option 队列键构造/解析优先/取消冻结；base 键不变。
   - 匹配入队携带 option profileId → 新队列；`exchangeThreeSelectable=false` 拒绝 12012；base 行为不变。
   - 建房/入房 profile 一致（option vs base / 缺省）；RoomMeta/RoomInfo option profile 字段；`rooms.start` option on/off 生成规则覆盖（交换阶段 vs 直接 lack），以及 selectable 关闭拒绝。
   - game-service 回归：记录 rules.exchangeThreeEnabled 正确。
2. 实现：
   - `mahjongProfilePolicy`/解析 helper（可用 protocol registry + configCache `mahjongExchangeThreeSelectable(variant)`）。
   - `matchQueueKey` optional `profileId`; `parseMatchQueueKey` new pattern before others; ParsedQueueKey add `profileId?` (and baseVariant); meta write/read; cancel uses queueKey; `scanAndMatch` validate profile selectable; room creation passes profileId.
   - Router handleMatch/Join/REST: parse profileId + variant resolution; enforce match; room service create/join/store/start; `toRoomInfo` adds profileId for option profiles; writeMeta/readMeta optional profileId (base omit), tests.
   - `rooms.start` loads base rules then resolve profile rules; check selectable; pass effective rules to game.
3. 跑 room-service/game-service test+lint；提交 `feat(room): 麻将 profile 选项匹配/房间/开局规则装配`。

### Task 4: client 大厅选项/规则弹层/匹配入房 profileId（红→绿）

**Files:** `apps/client/src/composables/useClientConfig.ts`、`stores/game.ts`、`pages/lobby/lobby.vue`、`pages/game/game.vue`、`components/GameRuleDialog.vue`（或规则视图）、`net/rest.ts`、`net/storage.ts`、tests。

1. 测试红：variant config 归一化新字段；lobby 四变体显示换三张选项、选择写入 store/prefs、规则弹层显示与选择一致；游戏页 match/join/create 发送 profileId（option only）；房间列表/标签按 profile；切换选项在非匹配态。
2. 实现最小 UI + store + profile 选择/默认/失效回落；`generic profile helper` 用 protocol `optionMahjongProfile(variant, on)`；`variantField()` 加 option profileId 条件；`resolveJoinProfile`；规则视图覆盖。
3. 跑 client 相关测试 + vue-tsc lint；提交 `feat(client): 大厅成都麻将卡内换三张选项与 profile 匹配透传`。

### Task 5: 文档/台账/代码审查/全量验证/推送部署

1. 更新 `docs/games/mahjong.md` §8（174 键、换三张大厅选项/后台 selectable/profile 规则）与 `packages/shared/src/mahjong/doc-sync.test.ts`（170→174、新描述锚点）。
2. 独立 subagent 审 `695c7b7..HEAD` diff；Critical/Important 必修+补测；记录 spec/plan/ledger。
3. 全量验证：
   - `npm -C packages/protocol test`（+ lint/build）
   - `npm -C packages/config-service test`（+ lint）
   - `npm -C packages/shared test`（+ lint）
   - `npm -C packages/room-service test`（+ lint）
   - `npm -C packages/game-service test`（+ lint）
   - `npm -C apps/client test`（+ lint；既有 app-endpoint `.mjs` SyntaxError 环境失败区分）
   - `node scripts/verify-admin-static.mjs`、`node scripts/admin-config-tabs-probe.mjs`、三个规则表单探针
   - 已知环境失败：user-service 2 auth bcrypt、client app-endpoint；不掩盖。
4. 更新 spec/plan 完成记录 + deviation ledger；工作区仅剩 AGENTS.md；push dev；部署测试服（handoff §5 临时 token，不打印/不改配置）；交付报告。

## 计划审查记录

- 基于本会话前序三轮独立对抗审查（通用 profile 方案 v1/v2/v3）与 spec §6 登记的偏差；本片按可交付实现范围收敛为上述 5 任务，后续 C 单入口聚合另片。

## 完成记录（2026-12-21）

- Tasks 1–5 全部完成；提交链：`845274d`（spec/plan）→ `970e189`（protocol）→ `3d72586`（config-service/admin）→ `af3cf92`（room-service）→ `83f550b`（client）→ `4bb6271`（docs/doc-sync）→ `770588a`（代码审查 Important 修复）→ `72e193b`（进度记录）→ 本收尾提交（最终验证记录/台账）。
- 代码审查：无 Critical/Important 遗留；Minor 已修复/登记。
- 最终全量验证（2026-12-21）：protocol 39 files/481 passed + build + lint；shared 70 files/816 passed + build + lint；config-service 27 files/517 passed + lint；room-service 70 files/1206 passed + lint；game-service 47 files/362 passed + lint；client 162 passed + 2 skipped files（2261 passed / 2 skipped）+ 既有环境失败 `test/app-endpoint.test.ts`（`.mjs` SyntaxError，0 test；基线既有）+ vue-tsc lint 通过；admin static 953 checks；探针 config-tabs 192 / mahjong-rules 123 / tdh-rules 70 / hz-rules 416 全部通过。无回归，无需修复提交。
- 工作区仅余既有 `M AGENTS.md`（不提交/不覆盖）。
- 推送与部署：`dev` 已推送至 `4257a77`；测试服 tag `dev-4257a77` 部署成功（images run `50738074450`，冒烟三条通过，钉 IP `119.28.232.11` 复核 `/api/health` 200 与 `/admin/app.js` 逐字节一致）；部署后台账收尾提交仅文档变更。
