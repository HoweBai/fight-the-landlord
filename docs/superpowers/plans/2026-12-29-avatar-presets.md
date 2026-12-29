# 玩家预设头像 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 玩家可从 64 张系统预置头像中选择头像（注册时可选、默认随机预选；大厅「我的」可更换），并在所有牌桌/大厅/对局中对他人生效，未设时回落现有首字头像。

**Architecture:** 服务端只存 `preset_01..preset_64` 字符串（`users.avatar`）；协议包提供唯一白名单/归一函数；网关新增 `PUT /api/users/me` 并按 `X-User-Id` 注入身份；房间通过既有的 `user.nicknames.get` RPC 一次取回昵称+头像并缓存到 `room:{code}:avatars`，经 `RoomPlayer.avatar` 下发；客户端打包 64 张 128×128 PNG 到主包 `static/avatars/`，统一 `Seat`/`PlayerChip`/`MahjongSeatChip` 显示并保留首字+tone 兜底（图片 `@error` 失败时隐藏图片露出兜底）。

**Tech Stack:** TypeScript, NestJS, TypeORM, Redis, class-validator, vitest, uni-app/Vue 3 + Pinia, `@napi-rs/canvas`.

**Spec:** `docs/superpowers/specs/2026-12-29-avatar-presets-design.md`（v1.1）

## Global Constraints

- 每次提交信息末尾：`Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`；一个任务一个 commit。
- 改 `packages/protocol` 后先 `pnpm -C packages/protocol build`，再跑依赖它的包/客户端测试。
- 客户端样式只用 `$ftl-*` 令牌与 px 单位（禁裸 hex、禁 `1px`/`rpx`/`em`/`rem`/`vw`/`vh`）；`<image>` 路径走 `assetUrl()`，不新增 CSS `url()`；Vue 组件必须单根（注释写在根元素内部）。
- 弹层：全屏遮罩裸 click 关闭 + 面板 `@click.stop`；`position: absolute` 于页面根，不用 `fixed`；`z-index: 10`（低于 `NoticeStack` 的 15）；**挂载为页面根的直接子节点**（与页面主面板/菜单同级，不放进 `.login__panel` 或 `v-if="playerMenuOpen"` 子树）。
- 服务端错误必须是统一信封 `{ code, message, data }`（显式 `httpException`/`DomainError`，不依赖 DTO 装饰器默认错误）。
- 头像值域唯一真源：`AVATAR_PRESET_IDS` / `isAvatarPresetId` / `normalizeAvatarId`（protocol）。
- 不把 `verify-mp-main-size.mjs` 绿灯当 DoD（基线已因既有 WXSS base64 重复超限）；素材闸以 `asset-budget.test.ts` 为准。
- 每个任务严格执行 TDD：先写失败测试 → 跑红 → 最小实现 → 跑绿 → 提交。

## Review Focus

1. 老会话 `auth.avatar === ''` 且服务端 RPC 返回了己座头像：己座不得被空串覆盖成首字。
2. `token-refresh` 在途期间用户 `changeAvatar`：refresh 落地不得把 storage 里的新头像覆盖回旧值。
3. 房间同座位换人（A 有头像离开 → C 无头像/机器人补位）：不得残留 A 的头像。
4. 请求携带 `avatar: null` / `''` / `'http://x'` / 数字：更新与注册都必须返回 `{code:10001}` 信封且不落库/不改库。
5. 旧 user-service 响应缺 `avatar` 字段（`undefined`）与明确 `null`：`undefined` 不写缓存（下次重试），`null` 写空串哨兵；图片加载失败（`@error`）时隐藏图片露出首字 + tone 兜底。

---

### Task 1: protocol 头像常量、`RoomPlayer.avatar` 与 RPC 字段

**Files:**
- Create: `packages/protocol/src/avatar.ts`、`packages/protocol/src/avatar.test.ts`
- Modify: `packages/protocol/src/index.ts`、`src/views.ts`（`RoomPlayer`）、`src/validate.ts`（`assertRoomPlayer`）、`src/rpc.ts`（`UserNicknameEntry`）、`src/messages.test.ts`（在既有 `RoomPlayer.nickname` describe 后追加）

**Interfaces:**
- Produces:
  ```ts
  export const AVATAR_PRESET_COUNT = 64;
  export const AVATAR_PRESET_IDS = ['preset_01', /* ... */ 'preset_64'] as const;
  export type AvatarPresetId = (typeof AVATAR_PRESET_IDS)[number];
  export function isAvatarPresetId(v: unknown): v is AvatarPresetId;
  export function normalizeAvatarId(v: unknown): AvatarPresetId | null;
  // views.ts（需要 `import type { AvatarPresetId } from './avatar';`）
  interface RoomPlayer { /* ...existing */ avatar?: AvatarPresetId; }
  // rpc.ts（需要 `import type { AvatarPresetId } from './avatar';`）
  interface UserNicknameEntry { userId: string; nickname: string | null; avatar?: AvatarPresetId | null; }
  ```

- [ ] **Step 1: 写失败测试**：
  - `src/avatar.test.ts`：`AVATAR_PRESET_COUNT === 64`、`AVATAR_PRESET_IDS.length === 64`、唯一、首项 `'preset_01'`、末项 `'preset_64'`；`isAvatarPresetId` 对 `'preset_01'`/`'preset_64'` true，对 `'preset_00'`/`'preset_65'`/`'preset_1'`/`'http://x'`/`''`/`null`/`undefined`/`123`/`'PRESET_01'` false；`normalizeAvatarId` 合法原样、其余 `null`。
  - `src/messages.test.ts`（既有 `RoomPlayer.nickname` describe ~L421 之后）追加：`validateOutbound` 对 `{ type:'room.state_update', version:1, payload:{ status:'waiting', players:[{ id:'p1', seat:0, nickname:'阿豆', avatar:'preset_07' }] } }` 通过（**payload 必须带 `status` 字符串**，否则先抛 `/status/`）；`avatar:'http://x'` 抛 `/avatar/`；省略 `avatar` 仍通过。
- [ ] **Step 2: 跑红**：`pnpm -C packages/protocol test -- src/avatar.test.ts`。
- [ ] **Step 3: 实现**：
  - `avatar.ts`：`ids` 由 `Array.from({length:64},(_,i)=>`preset_${String(i+1).padStart(2,'0')}` as const) as readonly AvatarPresetId[]` 或显式列表 `as const`；类型 `(typeof AVATAR_PRESET_IDS)[number]`；守卫用 `Set<string>` 或 `includes`；`normalizeAvatarId = (v) => (isAvatarPresetId(v) ? v : null)`。
  - `views.ts` 顶部加 `import type { AvatarPresetId } from './avatar';`，`RoomPlayer` 加 `avatar?: AvatarPresetId`；`rpc.ts` 顶部加 `import type { AvatarPresetId } from './avatar';`，`UserNicknameEntry` 加 `avatar?: AvatarPresetId | null`；`index.ts` 加 `export * from './avatar';`。
  - `validate.ts` 顶部加 `import { isAvatarPresetId } from './avatar';`，`assertRoomPlayer` 加：
    `if (v.avatar !== undefined && !isAvatarPresetId(v.avatar)) throw new ProtocolError(`${path}.avatar is not a preset avatar id`);`
  - 同步 `rpc.test.ts`/`messages.test.ts` 既有类型断言（fixtures 如为 `UserNicknameEntry` 类型可保持缺省 `avatar`）。
- [ ] **Step 4: 跑绿**：`pnpm -C packages/protocol test && pnpm -C packages/protocol lint && pnpm -C packages/protocol build`。
- [ ] **Step 5: Commit**：`feat(protocol): 头像预置常量、RoomPlayer.avatar 与昵称 RPC 头像字段`。

---

### Task 2: api-gateway 新增 `PUT /api/users/me`

**Files:**
- Modify: `packages/api-gateway/src/gateway/gateway.controller.ts`（`Put` 已在文件顶部 import，勿重复导入；在 records 路由前新增）
- Test: `packages/api-gateway/test/gateway.controller.test.ts`

**Interfaces:**
- Consumes: `headersOf(req)` 返回 camelCase `DownstreamHeaders`（如 `{ userId, traceId, internalToken }`，**不是** `x-user-id` 头名）；`proxyGateway.forwardToUserSvc(method, path, body, res, headers)`。
- Produces: HTTP `PUT /api/users/me`（默认鉴权，不进公开白名单）→ 转发 `PUT /api/users/me` 到 user-service，body 原样透传。

- [ ] **Step 1: 写失败测试** 在 `gateway.controller.test.ts`：
  - 控制器直调（沿用文件既有假 `req`/`res`/`proxyGateway` 写法）：`PUT /api/users/me` 调用 `forwardToUserSvc('PUT','/api/users/me',{ avatar:'preset_03' }, res, headers)`，断言第 5 参匹配 `{ userId: 'u1' }`（按该文件既有用例断言形状，见 L61-67）；
  - 真 Nest app 用例（沿用文件 R75/records 组写法）：`app.setGlobalPrefix('api')` 下 `PUT /api/users/me` 路由确实发布；匿名请求被 JWT 中间件拒绝（401/`10002`）；验签通过后下游收到 `PUT` 方法、路径、body 与注入的 `X-User-Id`/`X-Internal-Token`；`isPublicPath('/api/users/me')` 为 false（作为附加断言，不单独依赖）。
- [ ] **Step 2: 跑红**：`pnpm -C packages/api-gateway test -- gateway.controller.test.ts`。
- [ ] **Step 3: 实现**：
  ```ts
  /** 玩家资料更新（头像）：只本人；X-User-Id 由 JwtMiddleware 验签注入。 */
  @Put('users/me')
  async updateMe(@Body() body: unknown, @Res() res: any, @Req() req: any) {
    return this.proxyGateway.forwardToUserSvc('PUT', '/api/users/me', body, res, headersOf(req));
  }
  ```
  （若 `forward()` 内部有 method 校验只允许 GET/POST，则扩为含 PUT 并在 `proxy.gateway.test.ts` 补用例。）
- [ ] **Step 4: 跑绿**：`pnpm -C packages/api-gateway test -- gateway.controller.test.ts proxy.gateway.test.ts && pnpm -C packages/api-gateway lint`。
- [ ] **Step 5: Commit**：`feat(gateway): 新增 PUT /api/users/me 路由（X-User-Id 身份链）`。

---

### Task 3: user-service 身份链、显式头像校验与资料读写

**Files:**
- Modify: `packages/user-service/src/users/users.controller.ts`（**保留**文件顶部 `JwtAuthGuard`/`Req`/`UseGuards` import —— 同文件 `AuthController.reauth` 仍用；只移除 `UsersController` 类上的 `@UseGuards(JwtAuthGuard)` 与两个方法上的 `@Req()`，改 `@Headers('x-user-id')`；`updateProfile` 显式校验）、`src/users/users.dto.ts`（`RegisterDto.avatar?: string`、`UpdateProfileDto.avatar?: string` 均用 class-validator `@Allow()`）、`src/users/users.service.ts`（`getMe` 加 `avatar: normalizeAvatarId(user.avatar)`）、`src/users/users.repository.ts`（`findNicknamesByIds` `select: ['id','nickname','avatar']`）、`src/auth/auth.service.ts`（`AuthResult.user.avatar`、`register` 前置校验、`registerLocked` 落库、`issue`/`getMe` 归一）、`src/rpc/user-nicknames.rpc.controller.ts`（条目 `avatar: normalizeAvatarId(row.avatar)`）
- Tests: `packages/user-service/test/users.service.test.ts`（既有 `getMe` 5 字段精确 `toEqual` 改为 6 字段含 `avatar`；脏值→`null`）、`auth.service.test.ts`、`auth.controller.test.ts`（补 DomainError(BAD_PARAM) → HTTP 400 + `{code:10001,message:'头像无效',data:null}` 信封）、`user-nicknames.rpc.test.ts`、`register.dto.test.ts`；新增 `packages/user-service/test/users.controller.test.ts`

**Interfaces:**
- Consumes: protocol `isAvatarPresetId`、`normalizeAvatarId`；`httpException`、`DomainError`。
- Produces:
  - `UsersController.getMe(@Headers('x-user-id') userId?: string)`，缺头 → `httpException(ErrCode.UNAUTHENTICATED, 'X-User-Id header is required')`；
  - `UsersController.updateProfile(@Headers('x-user-id') userId, @Body() dto)`：缺头同 10002；`dto.avatar !== undefined && !isAvatarPresetId(dto.avatar)` → `httpException(ErrCode.BAD_PARAM, '头像无效')`；
  - `AuthService.register(dto)`：同校验（在 `acquirePhoneLock` 之前，一切副作用之前）抛 `DomainError(ErrCode.BAD_PARAM, '头像无效')`；
  - `AuthResult.user: { id; phone; nickname: string | null; avatar: string | null }`；
  - `UsersService.getMe` 返回 `{ id; phone; nickname; status; avatar: string | null }`；
  - `UsersRepository.findNicknamesByIds` 返回 `Array<{ id; nickname: string | null; avatar: string | null }>`。

- [ ] **Step 1: 写失败测试**：
  - `users.controller.test.ts`（新建）：直接构造 `new UsersController(new UsersService(repo as never) as never)`：
    - `updateProfile('u1', { avatar:'preset_05' })` → `repo.update` 收到 `('u1', { avatar:'preset_05' })`；
    - `updateProfile('u1', { avatar: 'http://x' as never })` / `{ avatar: null as never }` / `{ avatar: '' as never }` / `{ avatar: 7 as never }` → 抛 HTTP 异常（按 `httpException` 形状断言 status 400 + `code: ErrCode.BAD_PARAM` + `message: '头像无效'`；参照 `auth.controller.test.ts` 既有断言方式）；
    - 缺 `x-user-id` → `10002`（`getMe`/`updateProfile`）。
  - `auth.service.test.ts`：注册 `avatar:'preset_02'` → `usersRepo.create` 收到 `avatar:'preset_02'` 且返回 `user.avatar === 'preset_02'`；缺省 → `avatar: null`；非法 `'http://x'`/`null`/`''`/`7` → 抛 `DomainError` code `10001` 且 `usersRepo.create`、`currencyClient.agentBind/apply`、`redis.set`（手机锁）均未调用；库里脏值 `'http://x'` 登录 → `user.avatar === null`，`getMe` → `null`。
  - `users.service.test.ts`：既有 `getMe` 精确断言更新为含 `avatar`；合法值原样、脏值 `null`；`updateProfile` 既有 `avatar:'http://img'` 透传用例保留（服务层不做校验，注释说明校验在 controller）。
  - `user-nicknames.rpc.test.ts`：`makeRepo` fixture 加 `avatar`；返回条目含 `avatar`（合法值/`null`/脏值 `'http://x'`→`null`/缺用户→`null`）。
  - `register.dto.test.ts`：用**真实白名单**校验：`validate(plainToInstance(RegisterDto,{...,avatar:'preset_01'}), { whitelist: true })` 无错且 `dto.avatar === 'preset_01'`；`avatar` 为 `7`/`null`/`''` 时 DTO 无错且字段保留（错误由 service 显式产出）；`UpdateProfileDto` 同款白名单测试。
- [ ] **Step 2: 跑红**：`pnpm -C packages/protocol build` 后 `pnpm -C packages/user-service test -- users.controller.test.ts auth.service.test.ts users.service.test.ts user-nicknames.rpc.test.ts register.dto.test.ts`。
- [ ] **Step 3: 实现**（按 Interfaces 逐文件；`users.dto.ts` 加 `import { Allow } from 'class-validator'`，两处 avatar 标 `@Allow()` 并注释「显式校验在 controller/service，保证 10001 信封」；`users.controller.ts` 注意保留 `reauth` 所需 import）。
- [ ] **Step 4: 跑绿**：`pnpm -C packages/user-service test && pnpm -C packages/user-service lint`。
- [ ] **Step 5: Commit**：`feat(user-service): X-User-Id 资料路由、头像显式校验与读写/RPC 返回`。

---

### Task 4: room-service 头像缓存与下发

**Files:**
- Modify: `packages/room-service/src/rooms/rooms.seats.ts`（`avatarsKey`）、`src/rooms/rooms.service.ts`（`deleteRoom` 增加 `avatarsKey(code)`）、`src/gateway/nickname.client.ts`（`getProfiles`）、`src/rooms/room-nicknames.service.ts`（`ensureProfiles`）、`src/gateway/message.router.ts`（`buildRoomPlayers`）
- Tests/夹具: `packages/room-service/test/room-nicknames.service.test.ts`、`nickname.client.test.ts`、`message.router.test.ts`、`test/helpers/router-deps.ts`、`record-mahjong.test.ts`、`record-pdk.test.ts`、`ws.gateway.test.ts`（mock `nicknames.ensure` / `client.getNicknames` 处）、`rooms.service.test.ts`（若存在则补 deleteRoom key 断言）

**Interfaces:**
- Consumes: protocol `isAvatarPresetId`、`AvatarPresetId`；Redis `hgetall/hset/expire`。
- Produces:
  - `avatarsKey(code: string): string` → `` `room:${code}:avatars` ``；
  - `NicknameClient.getProfiles(userIds: string[]): Promise<Map<string, { nickname: string | null; avatar: AvatarPresetId | null | undefined }>>`（失败返回空 Map，不抛；条目缺 `avatar` 字段时值为 `undefined`）；
  - `RoomNicknamesService.ensureProfiles(code, players): Promise<{ nicknames: Map<string,string>; avatars: Map<string,string> }>`；
  - `buildRoomPlayers`：`avatars.get(userId)` 存在且 `isAvatarPresetId` 才写 `player.avatar`。

- [ ] **Step 1: 写失败测试**：
  - `nickname.client.test.ts` 新增 `getProfiles`：响应 `{ nicknames:[{userId:'u1',nickname:'阿豆',avatar:'preset_03'},{userId:'u2',nickname:'小北'},{userId:'u3',nickname:null,avatar:null}] }` → `u1.avatar==='preset_03'`、`u2.avatar === undefined`、`u3.avatar === null`、昵称映射保持；业务错误/传输故障/空数组 → 空 Map、不发 RPC（既有 `getNicknames` 用例迁移到 `getProfiles` 或保留兼容）。
  - `room-nicknames.service.test.ts`：**`fakeRedis` 改为按 key 的 `Map<string, Map<string,string>>`**（`hgetall(key)`/`hset(key, fields)`/`expire(key, ttl)` 均按 key 记录）：
    - 两个 Hash 均命中（昵称+头像）→ 不回源；返回 `{ nicknames, avatars }` 只含非空值；**缓存命中的机器人 displayId 昵称仍出现在 `nicknames` 返回中**（与既有用例口径一致），机器人不参与 RPC、不出现在 `avatars`；
    - 头像 Hash 缺键但昵称命中 → 仅对人类回源一次并写 `avatarsKey` Hash + `expire` 两个 key；
    - 回源 `avatar === undefined` → 不写头像字段（下次仍算 missing）；`avatar === null` → 写 `''`；合法 ID → 写 ID；
    - 缓存里读到非法头像串（脏值）→ 视为 missing 并回源覆盖（不把脏值写回）；
    - `hset`/`expire` 抛错 → 不抛、仍返回已取到的值（fail-open，warn）。
  - `message.router.test.ts`：`buildRoomPlayers` 合法 `avatar` 写 `RoomPlayer.avatar`；缺失/非法不写；`router-deps` mock 改 `ensureProfiles`（返回 `{ nicknames, avatars }`），`message.router.test.ts:1107,1130,1151` 等既有夹具同步。
  - 清理 key：断言 `deleteRoom('ROOM1')` 的 `del` 参数含 `avatarsKey('ROOM1')`。
- [ ] **Step 2: 跑红**：`pnpm -C packages/protocol build` 后 `pnpm -C packages/room-service test -- room-nicknames.service.test.ts nickname.client.test.ts message.router.test.ts`。
- [ ] **Step 3: 实现**：
  - `rooms.seats.ts` 新增 `avatarsKey`（注释：空串 = 已知无头像哨兵；`deleteRoom` 必须一并删除）；
  - `rooms.service.ts` `deleteRoom` 加 `avatarsKey(code)`；
  - `nickname.client.ts` 实现 `getProfiles`（沿用 `NICKNAME_TIMEOUT_MS`、失败 warn 返回空 Map、`metaFromTrace()`）；移除或保留 `getNicknames` 视调用方而改；
  - `room-nicknames.service.ts` 重写为 `ensureProfiles`：读两个 hash → `missing = humanIds.filter(昵称缺 || 头像缺键 || 头像值非空且非法)` → 一次 `getProfiles` → 逐字段写（昵称：`nickname ?? ''`；头像：`undefined` 跳过、`null` 写 `''`、合法写原值）→ `try { hset/expire } catch warn` → 返回只含非空昵称/合法头像的 Map；
  - `message.router.ts` `buildRoomPlayers` 用 `ensureProfiles`，`const avatar = avatars.get(userId); if (avatar && isAvatarPresetId(avatar)) player.avatar = avatar;`；检索全包 `\.ensure\(` 更新调用（`ws.gateway.ts` 等处）。
- [ ] **Step 4: 跑绿**：`pnpm -C packages/room-service test && pnpm -C packages/room-service lint`。
- [ ] **Step 5: Commit**：`feat(room-service): 房间昵称 RPC 同路取回头像并缓存下发`。

---

### Task 5: 客户端头像素材、生成脚本与素材闸

**Files:**
- Create: `scripts/gen-ui-avatars.mjs`、`apps/client/src/static/avatars/preset_01.png` … `preset_64.png`、`apps/client/src/game/avatar-presets.json`
- Modify: `apps/client/test/asset-budget.test.ts`、`scripts/verify-asset-paths.mjs`、`apps/client/src/static/ASSETS.md`；删除 `apps/client/src/pages/table/static/av/Landlord.png`、`Farmer.png`（及空目录）

**Interfaces:**
- Consumes: 参照 `scripts/gen-ui-icons.mjs` / `scripts/gen-ui-theme-assets.mjs` 的 SVG→`@napi-rs/canvas`→通道量化→自写 PNG 写法；ID 命名 `preset_01`..`preset_64`。
- Produces: 64 张 128×128 RGBA8 PNG；`avatar-presets.json` 形如 `{ "presets": ["preset_01", ..., "preset_64"] }`；`BUDGET_KIB['main/avatars'] = 384`。

- [ ] **Step 1: 先校准 8 张**：写 `scripts/gen-ui-avatars.mjs`（先只生成色系 1 的 8 张），8 色系 × 8 纹样 SVG（不画字、满幅底、墨玉鎏金配色），实测单张体积：**目标总字节 ≤ 380 KiB（均值 ≤ 5.5 KiB/张）**，超则调量化步长/色板/形状复杂度。
- [ ] **Step 2: 写失败测试** 在 `apps/client/test/asset-budget.test.ts`：
  - `BUDGET_KIB` 移除 `'table/av': 160`、新增 `'main/avatars': 384`；`BUDGET_DIRS` 加 `'main/avatars': join(STATIC, 'avatars')`；更新预算表条数断言（按最终键数，应为 7）；
  - 新 describe：`src/static/avatars/` 恰 64 个 `.png`；文件名集合 ↔ `AVATAR_PRESET_IDS`（`import { AVATAR_PRESET_IDS } from '@fight-the-landlord/protocol'`）↔ `src/game/avatar-presets.json.presets` 三方双向相等、无孤儿、无重复；每张 PNG IHDR 128×128、depth 8、colorType 6；`src/pages/table/static/av` 目录不存在。
  - `scripts/verify-asset-paths.mjs` 清单腿自证：读 `apps/client/src/game/avatar-presets.json`（fs，不 import protocol），断言 `presets.length === 64`、`new Set(presets).size === 64`、每项匹配 `/^preset_(0[1-9]|[1-5][0-9]|6[0-4])$/`，逐一校验产物 `static/avatars/<id>.png` 存在，缺失计入违规并非零退出。
- [ ] **Step 3: 跑红**：`pnpm -C apps/client test -- asset-budget.test.ts`。
- [ ] **Step 4: 实现**：生成全部 64 张与 `avatar-presets.json`（二次运行字节一致）；删除两张角色图；更新 `ASSETS.md`（登记 `static/avatars/` 实测体积与预算、`table/av` 退场、生成脚本与溯源、总表）；改 `verify-asset-paths.mjs`。
- [ ] **Step 5: 跑绿**：`pnpm -C apps/client test -- asset-budget.test.ts`。
- [ ] **Step 6: Commit**：`feat(client): 64 张预置头像素材、生成脚本与素材闸`（含删除角色图）。

---

### Task 6: 客户端头像映射、HTTP PUT、会话持久化与 `changeAvatar`

**Files:**
- Create: `apps/client/src/game/avatar-presets.ts`、`apps/client/test/avatar-presets.test.ts`
- Modify: `apps/client/src/net/http.ts`、`src/net/rest.ts`、`src/net/storage.ts`、`src/net/token-refresh.ts`、`src/net/session.ts`（`RoomPlayerLike` 加 `avatar?: string`）、`src/stores/auth.ts`、`src/pages/login/login.vue`（仅同步新 `signUp` 实参占位）
- Tests: `net/http`/`rest` 相关测试、`test/storage.test.ts`、`test/auth-flow.test.ts`、`test/user-profile.test.ts`、`test/auth-ui-wiring.test.ts`（`loadSession()` 精确 `toEqual` 含 `avatar`）、`test/session-restart.test.ts`（同）、`test/token-refresh*.test.ts`、`test/login-screen.test.ts`（实参列表改为 `(phone,pwd,nick, invite|undefined, undefined)`）

**Interfaces:**
- Consumes: protocol `AVATAR_PRESET_IDS`、`isAvatarPresetId`；`assetUrl`。
- Produces:
  ```ts
  // src/game/avatar-presets.ts
  export const AVATAR_PRESETS: readonly string[];
  export function avatarPresetSrc(id: string | null | undefined): string;
  export function pickRandomAvatarId(rand?: () => number): string;
  // net/http.ts
  interface JsonRequest { method: 'GET' | 'POST' | 'PUT'; /* ... */ }
  // net/rest.ts
  interface AuthUser { id: string; phone?: string; nickname?: string | null; avatar?: string | null; }
  export function register(phone, password, nickname, inviteCode?, avatar?): Promise<RestResponse<LoginResult>>;
  export function updateProfile(patch: { avatar?: string }): Promise<RestResponse<null>>;
  // net/storage.ts
  interface StoredSession { /* ... */ avatar?: string; }
  // stores/auth.ts
  avatar: string;
  signUp(phone, password, nickname, inviteCode?, avatar?, replayed = false): Promise<boolean>;
  changeAvatar(id: string): Promise<{ ok: boolean; message?: string }>;
  ```
- 注意：`hydrate()` 写 `this.avatar = stored.avatar ?? ''`（`StoredSession.avatar?` 为可选，直接赋 `string | undefined` 会 TS2322）。

- [ ] **Step 1: 写失败测试**：
  - `avatar-presets.test.ts`：`avatarPresetSrc('preset_01')` 含 `/static/avatars/preset_01.png`；非法/空/`null` → `''`；`pickRandomAvatarId(() => 0)` === `'preset_01'`，`(() => 0.999999)` === `'preset_64'`；
  - `net/http`/`rest` 测试：PUT 经 `http.ts` 透传；`register(...,'preset_09')` body 含 `avatar:'preset_09'`，不传则不含该键；`updateProfile({avatar:'preset_09'})` 调 `PUT /users/me` 带 `Authorization`；
  - `storage.test.ts`：`saveSession({...不含 avatar})` → `ftl.avatar` 为 `''`；含 avatar 存取一致；`clearSession` 删除 `ftl.avatar`；旧存储 `loadSession().avatar === ''`；`auth-ui-wiring.test.ts`/`session-restart.test.ts` 精确 `toEqual` 六字段更新；
  - `auth-flow.test.ts`/`user-profile.test.ts`：`applySession` 写并持久化 `auth.avatar`；`hydrate` 恢复；`clearLocalSession` 清空；`signUp(...,'ABCD','preset_02')` 调 `rest.register(...,'ABCD','preset_02')`、重放保留；`signUp(..., undefined, 'preset_02')` 正确占位；`changeAvatar('preset_08')` 成功更新 store/storage 返回 `{ok:true}`；失败返回 `{ok:false,message}`、不改 store、**不写 `auth.error`**；
  - `token-refresh` 测试：refresh 响应到达前把 storage 的 avatar 改为 `'preset_02'` → refresh 落地后 storage 仍为 `'preset_02'`；
  - `login-screen.test.ts`：既有 `signUp` 实参断言更新为五参 `(phone,pwd,nick, invite|undefined, undefined)`。
- [ ] **Step 2: 跑红**：`pnpm -C packages/protocol build` 后 `pnpm -C apps/client test -- avatar-presets.test.ts storage.test.ts auth-flow.test.ts`（及上述文件）。
- [ ] **Step 3: 实现**：
  - `storage.ts`：`KEYS.avatar='ftl.avatar'`；`saveSession` 写 `session.avatar ?? ''`；`loadSession` 补 `avatar: readString(uni.getStorageSync(KEYS.avatar))`；`clearSession` 删除；
  - `token-refresh.ts` `doRefresh` 成功分支：`const latest = loadSession() ?? stored;` 用 `latest.phone/latest.nickname/latest.avatar`（令牌用本次响应，userId 用 `latest.userId`）调 `saveSession`；
  - `auth.ts`：`changeAvatar` 校验 `isAvatarPresetId(id)` → 非法返回 `{ok:false,message:'头像无效'}`；调 `rest.updateProfile({avatar:id})`；成功写 `this.avatar` 与 `saveSession`（六字段）；失败用 `dispatchRestFailure(res, { toast: (report) => { message = report.message || authErrorMessage(report.code, '更换头像') }, signOutLocally: () => { this.clearLocalSession(); message = message || '登录已过期，请重新登录' }, replay: () => this.changeAvatar(id) })`，不写 `this.error`；catch → `reportError('auth.changeAvatar', error)` + `{ok:false,message:'更换头像失败，请稍后重试'}`；
  - `signUp` 参数顺序 `(phone, password, nickname, inviteCode?, avatar?, replayed = false)`，重放传同参数；`login.vue` 两处调用补 `undefined` 占位（Task 8 接真实值）。
- [ ] **Step 4: 跑绿**：`pnpm -C apps/client test -- avatar-presets.test.ts storage.test.ts auth-flow.test.ts user-profile.test.ts auth-ui-wiring.test.ts session-restart.test.ts token-refresh*.test.ts login-screen.test.ts`。
- [ ] **Step 5: Commit**：`feat(client): 头像映射、PUT 支持、会话持久化与 changeAvatar`。

---

### Task 7: 座位/玩家条头像渲染与 store 下发

**Files:**
- Modify: `apps/client/src/stores/game.ts`、`apps/client/src/components/Seat.vue`、`apps/client/src/components/PlayerChip.vue`、`apps/client/src/components/table/mahjong/MahjongSeatChip.vue`、`apps/client/src/components/table/ddz/DdzBoard.vue`、`pdk/PdkBoard.vue`、`mahjong/MahjongBoard.vue`、`apps/client/src/pages/table/table.vue`、`apps/client/src/pages/lobby/lobby.vue`（`PlayerChip :avatar="auth.avatar"`）、`apps/client/src/pages/game/game.vue`（同）
- Tests: `apps/client/test/seat-layout.test.ts`、`table-seat-geometry.test.ts`、`ddz2-board.test.ts`、`mahjong-layout-v21.test.ts`（如受影响）、`landscape-canvas.test.ts`（如受影响）、game store 现有测试、组件新断言

**Interfaces:**
- Consumes: `avatarPresetSrc`、`isAvatarPresetId`；auth store `avatar`。
- Produces:
  - `game.ts` `applyRoomState` 签名放宽入参（避免 `string` 与 `AvatarPresetId` 冲突）：
    ```ts
    applyRoomState(payload: { status?: string; players: Array<{ seat: number; nickname?: string; balance?: number; avatar?: string }> })
    ```
    （`RoomPlayer`/`RoomPlayerLike` 均满足；内部用 `isAvatarPresetId(p.avatar)` 校验后写入；原 `mySeat` 校正逻辑保留。）
  - `Seat.vue` props：移除 `avatarMode`，新增 `avatar?: string`（默认 `''`）；`avatarSrc = computed(() => avatarPresetSrc(props.avatar))`；`imgFailed` ref + `watch(() => props.avatar, () => { imgFailed.value = false; })`，`<image v-if="avatarSrc && !imgFailed" @error="imgFailed = true">`；无条件 tone 背景/文字色/首字字号。
  - `PlayerChip.vue` props 增加 `avatar?: string`（默认 `''`），同样 `imgFailed` + `@error`。
  - `MahjongSeatChip.vue` props 增加 `avatar?: string`（默认 `''`），同样 `imgFailed` + `@error`。
  - `DdzBoard`/`PdkBoard`/`MahjongBoard` props 增加 `seatAvatars: Record<number, string>`（`withDefaults` 默认 `{}`）。
  - `game` store：`seatAvatars: Record<number, string>`；`applyRoomState` 权威重建；`reset` 清空。
  - `table.vue`：`seatAvatars` computed 合并己座非空 `auth.avatar` 覆盖。

- [ ] **Step 1: 写失败测试**：
  - `seat-layout.test.ts` / `table-seat-geometry.test.ts`：
    - 传 `avatar:'preset_03'` → `.seat__avatar-img` 存在且 `src` 含 `/static/avatars/preset_03.png`；`trigger('error')` 后图消失、首字可见；改 prop 到另一合法 ID 后图恢复；
    - 不传/非法 `avatar:'http://x'` → 无 `.seat__avatar-img`，`.seat__avatar-initial` 有首字，根含 `ftl-avatar-tone-*`；
    - 源码断言：stripComments 后不含 `av/Landlord.png`、`av/Farmer.png`、`avatarMode`、`.seat--identity`；样式匹配 `/var\(\s*--ftl-avatar-bg/` 且不在 `.seat--identity` 选择器块内（用正则/切片按现有源码断言方式）。
  - `ddz2-board.test.ts`：2 人/4 人传 `seatAvatar` 渲染图；删除 identity/role 断言。
  - PlayerChip/MahjongSeatChip 测试：合法 avatar 渲染 `.chip__avatar-img`/`.mj-chip__avatar-img`；非法回落；`@error` 后隐藏图；样式断言 `position: relative`/`overflow: hidden` 与图片绝对定位。
  - game store：`applyRoomState({players:[{seat:0,avatar:'preset_01'},{seat:1,avatar:'preset_02'}]})` → `{0:'preset_01',1:'preset_02'}`；随后 `[{seat:0}]`（无 avatar）→ `{}`（清残留）；非法 `'http://x'`（测试通过 `as never` 或本地输入类型允许 string）忽略；`reset()` 清空；
  - 己座覆盖：`auth.avatar===''` 而 `store.seatAvatars[mySeat]==='preset_04'` → 结局为 `'preset_04'`；`auth.avatar==='preset_09'` → `'preset_09'`（可在 `table.vue` 测试或抽出纯函数测试）。
  - 更新 Board 测试中 `<Seat>` 的 `avatar-mode` 绑定/断言。
- [ ] **Step 2: 跑红**：`pnpm -C apps/client test -- seat-layout.test.ts table-seat-geometry.test.ts ddz2-board.test.ts`。
- [ ] **Step 3: 实现**：
  - `Seat.vue`：删 `avatarMode` prop/默认值、`tableAsset` import、角色图分支、`.seat--identity` 样式与根类；tone 背景/文字色/首字字号移到 `.seat__avatar`/`.seat__avatar-initial`；`avatarSrc = avatarPresetSrc(props.avatar)`；三处头像模板图 `v-if="avatarSrc && !imgFailed"` + `@error="imgFailed = true"`；
  - `PlayerChip.vue` / `MahjongSeatChip.vue`：avatar prop + 图 + `imgFailed` + CSS 定位/裁切（容器 `position: relative; overflow: hidden`；图 `position: absolute; inset: 0; width: 100%; height: 100%`）；
  - Boards：`seatProps(seat)` 加 `avatar: props.seatAvatars[seat] ?? ''`；直接写出的 `<Seat>`/`<MahjongSeatChip>` 传 `:avatar="seatAvatars[seat] ?? ''"`；DdzBoard 删 `avatarMode`（`seatProps` 2 处与模板 2 处直接绑定）；
  - `applyRoomState`：
    ```ts
    const nextAvatars: Record<number, string> = {};
    for (const p of payload.players) {
      if (typeof p.avatar === 'string' && isAvatarPresetId(p.avatar)) nextAvatars[p.seat] = p.avatar;
    }
    this.seatAvatars = nextAvatars;
    ```
    `reset()` 加 `this.seatAvatars = {};`；
  - `lobby.vue`/`game.vue` `PlayerChip` 加 `:avatar="auth.avatar"`；`table.vue` `const seatAvatars = computed(() => ({ ...store.seatAvatars, ...(store.mySeat !== null && auth.avatar ? { [store.mySeat]: auth.avatar } : {}) }))` 传入三个 Board。
- [ ] **Step 4: 跑绿**：`pnpm -C apps/client test -- seat-layout.test.ts table-seat-geometry.test.ts ddz2-board.test.ts`，再跑相关组件/game store 测试与 `pnpm -C apps/client lint`。
- [ ] **Step 5: Commit**：`feat(client): 座位与玩家条统一玩家头像渲染并透传房间头像`。

---

### Task 8: `AvatarPicker`、注册页与「我的」更换头像

**Files:**
- Create: `apps/client/src/components/AvatarPicker.vue`、`apps/client/test/avatar-picker.test.ts`
- Modify: `apps/client/src/pages/login/login.vue`、`apps/client/src/pages/lobby/lobby.vue`
- Tests: `apps/client/test/login-screen.test.ts`、`apps/client/test/history-records.test.ts`、lobby 既有测试文件（如 `lobby-*.test.ts`）

**Interfaces:**
- Consumes: `AVATAR_PRESETS`、`avatarPresetSrc`、`pickRandomAvatarId`；`auth.changeAvatar`、`auth.signUp`。
- Produces:
  - `AvatarPicker.vue` props：`open: boolean`、`current?: string`、`busy?: boolean`、`note?: string`、`title?: string`；emits：`select(id: string)`、`close()`；**模板根为 `<view v-if="open" class="avatar-picker">`**（单根）；内层面板 `.avatar-picker__panel`，64 个 `.avatar-picker__item`（当前 `.avatar-picker__item--active`，`aria-label="头像 N"`，`<image :src="avatarPresetSrc(id)" mode="aspectFill">`），`.avatar-picker__close` 按钮，`note` 显示在 `.avatar-picker__note`；遮罩裸 click emit `close`，面板 `@click.stop`；`busy` 时 item 点击与 close 均不触发。
  - `login.vue`：`const avatar = ref(pickRandomAvatarId())`、`avatarPickerOpen = ref(false)`；注册态字段 `.login__field--avatar`（预览 `.login__avatar-preview` + `.login__avatar-choose`「选择头像」）；**`<AvatarPicker>` 挂在 `.login` 根的直接子节点（与 `.login__panel` 同级，参照 `LegalDocumentDialog` 位置）**；`@select="avatar = $event; avatarPickerOpen = false"`；提交调 `auth.signUp(..., code || undefined, avatar.value)`（两分支都传）。
  - `lobby.vue`：`PLAYER_MENU: Array<{ id: string; label: string; url?: string }>`，追加 `{ id: 'avatar', label: '更换头像' }`（放最前或按测试约定；约定为 `[history, avatar]`，历史战绩项排第一保持既有断言前缀）；`openMenuItem`：若 `id==='avatar'` → `playerMenuOpen.value = false; avatarPickerOpen.value = true; return;` 否则 `playerMenuOpen.value = false; uni.navigateTo({ url: item.url! })`；「我的」面板头部加身份行（`PlayerChip part="identity" :name="auth.displayName" :avatar="auth.avatar"`）；**`<AvatarPicker>` 挂在 `.lobby` 根的直接子节点（不放进 `v-if="playerMenuOpen"` 子树）**；`@select="onAvatarSelect"` 调 `auth.changeAvatar(id)`（`avatarBusy` 防重入），成功关层，失败 `avatarNote = res.message ?? '更换头像失败，请稍后重试'` 留层；`@close` 在 `!avatarBusy` 时关闭。

- [ ] **Step 1: 写失败测试**：
  - `avatar-picker.test.ts`：`open=false` 根不存在；`open=true` 渲染 64 个 item、当前项 active 类、点 item emit `select` 对应 id；点 `.avatar-picker` 遮罩 emit `close`，点 `.avatar-picker__panel` 不 emit `close`；`busy=true` 点击 item/close 不触发；`note` 渲染。
  - `login-screen.test.ts`：切注册态显示 `.login__field--avatar`、默认选中某合法预设；点 `.login__avatar-choose` 打开选择器（`.login > .avatar-picker` 为 `.login` 直接子节点）；选另一张后预览 src 更新；提交 `signUp` 第 5 参为该预设，邀请码缺省时第 4 参 `undefined`。
  - lobby 测试：「我的」菜单项为 `['历史战绩','更换头像']`（`history-records.test.ts` 同步）；点「更换头像」菜单关闭且 `.lobby > .avatar-picker` 打开（64 格）；选一张调 `auth.changeAvatar('preset_xx')` 成功关层；mock 失败 `{ok:false,message:'头像无效'}` → 留层显示 `.avatar-picker__note`「头像无效」；「历史战绩」跳转仍工作。
- [ ] **Step 2: 跑红**：`pnpm -C apps/client test -- avatar-picker.test.ts login-screen.test.ts history-records.test.ts`。
- [ ] **Step 3: 实现**：按 Interfaces；`AvatarPicker.vue` 样式照 `.lobby__menu`（`position:absolute; top:0; right:0; bottom:0; left:0; z-index:10; display:flex; align-items:center; justify-content:center; background: rgba($ftl-color-night-deep, .62)`；面板 `max-height:100%; overflow-y:auto`；宫格 `display:grid` 8 列，用 px/`$ftl-*` 尺寸，每格圆角+`overflow:hidden`），所有注释放根元素内部。
- [ ] **Step 4: 跑绿**：`pnpm -C apps/client test -- avatar-picker.test.ts login-screen.test.ts history-records.test.ts` 及 lobby/login 既有测试；`pnpm -C apps/client lint`。
- [ ] **Step 5: Commit**：`feat(client): 头像选择器、注册页头像选择与「我的」更换头像`。

---

### Task 9: 文档与 conformance 同步 + 全量验证

**Files:**
- Modify:
  - `docs/design.md`：**改写 L1172-1180「网关不暴露 `/api/users/*`」段落**（说明现新增 `PUT /api/users/me`，仅本人、`X-User-Id` 注入；GET 仍不经网关；user-service `UsersController` 改走 `X-User-Id`、直连边界仍由内部 token 守）；§3.1 `RoomPlayer` 接口（~L280）补 `avatar?: AvatarPresetId`；§7.1 路由清单加 `PUT /api/users/me`；§6.4 规则 3 裁剪白名单加 `avatar`；Redis 键表加 `room:{code}:avatars`。
  - `docs/client-protocol.md`：REST 表加 `PUT /api/users/me`；注册/登录/`getMe` 响应 `avatar`；`RoomPlayer.avatar`。
  - `tools/conformance/src/lib/http.ts`：`registerUser(index, avatar?)` 可选头像参数（注册 body 带 `avatar`）；`AuthPayload`/`HarnessUser` 类型按需补 `avatar?: string`。
  - `tools/conformance/src/slices/slice-05-reconnect.ts:449`、`slice-07-match-join.ts:80`：RoomPlayer 允许字段集合加 `'avatar'`；`slice-07-match-join.ts:21-25` `RoomPlayerWire` 加 `avatar?: string`；在 slice-07 增加断言：注册带 `avatar:'preset_05'` 的用户 → 对端收到 `room.join` ack / `room.state_update` 的 `avatar === 'preset_05'`（非法值拒绝由 protocol 单测 Task 1 覆盖，不在真栈 slice 重复）。
  - `tools/conformance/src/slices/slice-07.2-boundary.ts:291-296`：直连 `/api/users/me` 第 4 步补 `userId: playerA.id`（`DirectCall.userId` 已支持），可顺带断言返回含 `avatar`；同步头注。

**Interfaces:**
- Consumes: 前 8 个任务产物。

- [ ] **Step 1: 更新文档与 conformance 切片/helper**，跑 conformance 静态检查（按 `tools/conformance/package.json` 的 lint/build 脚本，如 `pnpm -C tools/conformance lint`）。若本机无 Docker 无法跑真栈，在交付报告如实登记未跑。
- [ ] **Step 2: 全量验证**：
  - `pnpm -C packages/protocol test && pnpm -C packages/protocol lint && pnpm -C packages/protocol build`
  - `pnpm -C packages/api-gateway test && pnpm -C packages/api-gateway lint`
  - `pnpm -C packages/user-service test && pnpm -C packages/user-service lint`
  - `pnpm -C packages/room-service test && pnpm -C packages/room-service lint`
  - `pnpm -C apps/client test && pnpm -C apps/client lint`
  - `pnpm --filter @fight-the-landlord/client build:h5 && node scripts/verify-asset-paths.mjs`
  - 本地静态服务 + Chrome headless 截取：注册态头像选择器、大厅「我的」→ 更换头像弹层、牌桌座位（如有 mock 栈），目视确认 64 张头像可辨识、面板无溢出、首字兜底；记录截图路径。
- [ ] **Step 3: 修复发现的问题**（含回归与 lint），必要补测试。
- [ ] **Step 4: Commit**：`docs+test(conformance): 头像路由/字段文档同步与 conformance 断言`（收尾修复单独提交）。
- [ ] **Step 5: 交付报告**：提交 SHA 列表、测试数量/结果、素材实测体积、mp 主包基线偏差说明、真浏览器截图路径、未跑项（如 conformance 真栈）。

## 计划审查记录（2026-12-30，独立 reviewer）

- 阻断 1：Task 3 删文件级 `JwtAuthGuard` import 会打断同文件 `AuthController.reauth` → 已改为只删 `UsersController` 的类级 `@UseGuards` 与 `@Req()`，保留文件 import。
- 阻断 2：`RoomPlayerLike.avatar?: string` 与 `RoomPlayer.avatar?: AvatarPresetId` 冲突 → Task 7 将 `applyRoomState` 入参放宽为本地 `{ seat; nickname?; balance?; avatar?: string }`，内部 `isAvatarPresetId` 校验。
- 阻断 3：`slice-07.2-boundary.ts` 直连 `/api/users/me` 仅带 Bearer 会 401 → Task 9 纳入该切片并补 `userId: playerA.id`。
- 阻断 4：`auth-ui-wiring.test.ts`、`session-restart.test.ts` 精确 `toEqual(loadSession())` 会红 → Task 6 Tests 已列并补 `stored.avatar ?? ''`。
- 高 5：机器人缓存昵称仍须进 `nicknames` 返回（仅不进 RPC/avatars）→ Task 4 改写口径。
- 高 6：`fakeRedis` 单 Hash 不区分 key → Task 4 Step 1 改为按 key 的 Map 夹具。
- 高 7：DTO 白名单测试需真实 `whitelist: true` → Task 3 register.dto 测试改写。
- 高 8：`AvatarPicker` 挂载点需为页面根直接子节点 → Global Constraints / Task 8 明确 + 挂载点断言。
- 高 9：`headersOf` 返回 camelCase → Task 2 断言改 `{ userId }` 并补真 Nest app 路由/鉴权用例；`Put` 已导入。
- 高 10：`docs/design.md:1172-1180` 反向断言与 §3.1 `RoomPlayer` → Task 9 纳入改写。
- 高 11：conformance helper/`RoomPlayerWire` 缺 avatar → Task 9 Files 补 `lib/http.ts`、`RoomPlayerWire`；去掉重复的 validateOutbound slice 断言。
- 低 12-18：protocol import/类型精确化、校验用例落 `messages.test.ts`、源码断言正则、AvatarPicker 根 `v-if`、预算总字节 ≤380 KiB、全量 lint、verify-asset-paths 清单自证加强、`getMe` 精确断言与 auth.controller 信封用例、Task 6 login-screen 实参、脏缓存头像按 missing 处理、`@error` 图片失败兜底 —— 均已并入对应任务。
