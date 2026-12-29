# 玩家预设头像 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 玩家可从 64 张系统预置头像中选择头像（注册时可选、默认随机预选；大厅「我的」可更换），并在所有牌桌/大厅/对局中对他人生效，未设时回落现有首字头像。

**Architecture:** 服务端只存 `preset_01..preset_64` 字符串（`users.avatar`）；协议包提供唯一白名单/归一函数；网关新增 `PUT /api/users/me` 并按 `X-User-Id` 注入身份；房间通过既有的 `user.nicknames.get` RPC 一次取回昵称+头像并缓存到 `room:{code}:avatars`，经 `RoomPlayer.avatar` 下发；客户端打包 64 张 128×128 PNG 到主包 `static/avatars/`，统一 `Seat`/`PlayerChip`/`MahjongSeatChip` 显示并保留首字+tone 兜底。

**Tech Stack:** TypeScript, NestJS, TypeORM, Redis, class-validator, vitest, uni-app/Vue 3 + Pinia, `@napi-rs/canvas`.

**Spec:** `docs/superpowers/specs/2026-12-29-avatar-presets-design.md`（v1.1）

## Global Constraints

- 每次提交信息末尾：`Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`；一个任务一个 commit。
- 改 `packages/protocol` 后先 `pnpm -C packages/protocol build`，再跑依赖它的包/客户端测试。
- 客户端样式只用 `$ftl-*` 令牌与 px 单位（禁裸 hex、禁 `1px`/`rpx`/`em`/`rem`/`vw`/`vh`）；`<image>` 路径走 `assetUrl()`，不新增 CSS `url()`；Vue 组件必须单根（注释写在根元素内部）。
- 弹层：全屏遮罩裸 click 关闭 + 面板 `@click.stop`；`position: absolute` 于页面根，不用 `fixed`；`z-index: 10`（低于 `NoticeStack` 的 15）。
- 服务端错误必须是统一信封 `{ code, message, data }`（显式 `httpException`/`DomainError`，不依赖 DTO 装饰器默认错误）。
- 头像值域唯一真源：`AVATAR_PRESET_IDS` / `isAvatarPresetId` / `normalizeAvatarId`（protocol）。
- 不把 `verify-mp-main-size.mjs` 绿灯当 DoD（基线已因既有 WXSS base64 重复超限）；素材闸以 `asset-budget.test.ts` 为准。
- 每个任务严格执行 TDD：先写失败测试 → 跑红 → 最小实现 → 跑绿 → 提交。

## Review Focus

1. 老会话 `auth.avatar === ''` 且服务端 RPC 返回了己座头像：己座不得被空串覆盖成首字。
2. `token-refresh` 在途期间用户 `changeAvatar`：refresh 落地不得把 storage 里的新头像覆盖回旧值。
3. 房间同座位换人（A 有头像离开 → C 无头像/机器人补位）：不得残留 A 的头像。
4. 请求携带 `avatar: null` / `''` / `'http://x'` / 数字：更新与注册都必须返回 `{code:10001}` 信封且不落库/不改库。
5. 旧 user-service 响应缺 `avatar` 字段（`undefined`）与明确 `null`：`undefined` 不写缓存（下次重试），`null` 写空串哨兵；图片缺失/ID 非法时显示出首字 + tone 兜底。

---

### Task 1: protocol 头像常量、`RoomPlayer.avatar` 与 RPC 字段

**Files:**
- Create: `packages/protocol/src/avatar.ts`
- Create: `packages/protocol/test/avatar.test.ts`（或 `src/avatar.test.ts`，跟现有 co-located 测试，如 `src/rules.test.ts` 不存在则用 `src/avatar.test.ts`；本仓 protocol 测试为 `src/*.test.ts`）
- Modify: `packages/protocol/src/index.ts`、`src/views.ts`（`RoomPlayer`）、`src/validate.ts`（`assertRoomPlayer`）、`src/rpc.ts`（`UserNicknameEntry`）、相关既有测试

**Interfaces:**
- Produces:
  ```ts
  export const AVATAR_PRESET_COUNT = 64;
  export const AVATAR_PRESET_IDS: readonly AvatarPresetId[]; // 'preset_01'..'preset_64'
  export type AvatarPresetId = `preset_${string}`; // 精确定义为 (typeof AVATAR_PRESET_IDS)[number]
  export function isAvatarPresetId(v: unknown): v is AvatarPresetId;
  export function normalizeAvatarId(v: unknown): AvatarPresetId | null;
  // views.ts
  interface RoomPlayer { /* ...existing */ avatar?: AvatarPresetId; }
  // rpc.ts
  interface UserNicknameEntry { userId: string; nickname: string | null; avatar?: AvatarPresetId | null; }
  ```

- [ ] **Step 1: 写失败测试** `packages/protocol/src/avatar.test.ts`：
  - `AVATAR_PRESET_COUNT === 64`，`AVATAR_PRESET_IDS.length === 64`，唯一，首项 `'preset_01'`，末项 `'preset_64'`；
  - `isAvatarPresetId` 对 `'preset_01'`/`'preset_64'` 为 true；对 `'preset_00'`/`'preset_65'`/`'preset_1'`/`'http://x'`/`''`/`null`/`undefined`/`123`/`'PRESET_01'` 为 false；
  - `normalizeAvatarId`：合法原样返回，其余一律 `null`。
  - 在 `src/views.test.ts` 或 `src/validate.test.ts`（找现有 `assertRoomPlayer` 测试位置，若无就写 `src/validate.test.ts`）加：`validateOutbound` 对含 `players: [{ id:'p1', seat:0, nickname:'阿豆', avatar:'preset_07' }]` 的 `room.state_update` 通过；`avatar:'http://x'` 抛 `/avatar/`；省略 `avatar` 仍通过。
- [ ] **Step 2: 跑红**：`pnpm -C packages/protocol test -- src/avatar.test.ts`（预期 import 失败/断言失败）。
- [ ] **Step 3: 实现**：
  - `avatar.ts`：`const ids = Array.from({length:64},(_,i)=>`preset_${String(i+1).padStart(2,'0')}`) as ...`；导出常量、类型、守卫（用 `Set` 或 `AVATAR_PRESET_IDS.includes(v as never)`）、`normalizeAvatarId`。
  - `views.ts` `RoomPlayer` 加 `avatar?: AvatarPresetId`；`rpc.ts` `UserNicknameEntry` 加 `avatar?: AvatarPresetId | null`；`index.ts` 加 `export * from './avatar';`；`validate.ts` `assertRoomPlayer` 加：
    `if (v.avatar !== undefined && !isAvatarPresetId(v.avatar)) throw new ProtocolError(`${path}.avatar is not a preset avatar id`);`
  - 同步 `messages.test.ts`/`rpc.test.ts` 等既有类型断言（如响应 fixture 类型补齐）。
- [ ] **Step 4: 跑绿**：`pnpm -C packages/protocol test && pnpm -C packages/protocol lint && pnpm -C packages/protocol build`。
- [ ] **Step 5: Commit**：`feat(protocol): 头像预置常量、RoomPlayer.avatar 与昵称 RPC 头像字段`。

---

### Task 2: api-gateway 新增 `PUT /api/users/me`

**Files:**
- Modify: `packages/api-gateway/src/gateway/gateway.controller.ts`（在 `AuthController` 相关路由后或 `records` 路由前，加 `@Put('users/me')`，import `Put`）
- Test: `packages/api-gateway/test/gateway.controller.test.ts`（沿用现有代理路由测试写法）

**Interfaces:**
- Consumes: `headersOf(req)`、`proxyGateway.forwardToUserSvc(method, path, body, res, headers)`（已支持任意 method 字符串）。
- Produces: HTTP `PUT /api/users/me`（鉴权默认开启）→ 转发 `PUT /api/users/me` 到 user-service，body 原样透传。

- [ ] **Step 1: 写失败测试**：在 `gateway.controller.test.ts` 加：
  - 已鉴权请求 `PUT /api/users/me` body `{ avatar:'preset_03' }` → `forwardToUserSvc` 被以 `('PUT','/api/users/me',{avatar:'preset_03'},res, headers)` 调用（headers 含 `x-user-id`、`x-internal-token`）；
  - 该路径不在公开白名单（沿用该文件现有「非公开路由需 JWT」断言形态；如 `public-paths` 有精确清单测试则确认未加入）。
- [ ] **Step 2: 跑红**：`pnpm -C packages/api-gateway test -- gateway.controller.test.ts`（预期无路由/404 断言失败）。
- [ ] **Step 3: 实现**：
  ```ts
  /** 玩家资料更新（头像）：只本人；X-User-Id 由 JwtMiddleware 验签注入。 */
  @Put('users/me')
  async updateMe(@Body() body: unknown, @Res() res: any, @Req() req: any) {
    return this.proxyGateway.forwardToUserSvc('PUT', '/api/users/me', body, res, headersOf(req));
  }
  ```
  （检查 `proxy.gateway.ts` 的 `forward` 对 PUT 无特殊限制；如 `forward` 内 method 白名单只允许 GET/POST 则扩展为含 PUT，并补 `proxy.gateway.test.ts` 用例。）
- [ ] **Step 4: 跑绿**：`pnpm -C packages/api-gateway test -- gateway.controller.test.ts proxy.gateway.test.ts && pnpm -C packages/api-gateway lint`。
- [ ] **Step 5: Commit**：`feat(gateway): 新增 PUT /api/users/me 路由（X-User-Id 身份链）`。

---

### Task 3: user-service 身份链、显式头像校验与资料读写

**Files:**
- Modify: `packages/user-service/src/users/users.controller.ts`（去掉 `JwtAuthGuard`/`JwtAuthGuard` import、`@UseGuards`、`@Req`；改 `@Headers('x-user-id')`；`updateProfile` 显式校验）、`src/users/users.dto.ts`（`RegisterDto.avatar?: string`、`UpdateProfileDto.avatar?: string` 用 class-validator `@Allow()`）、`src/users/users.service.ts`（`getMe` 加 `avatar: normalizeAvatarId(user.avatar)`；`updateProfile` 保持透传）、`src/users/users.repository.ts`（`findNicknamesByIds` 选 `avatar`）、`src/auth/auth.service.ts`（`AuthResult.user.avatar`、`register` 前置校验、`registerLocked` 落库、`issue`/`getMe` 归一）、`src/rpc/user-nicknames.rpc.controller.ts`（条目 `avatar: normalizeAvatarId(row.avatar)`）
- Tests: `packages/user-service/test/users.service.test.ts`、`auth.service.test.ts`、`auth.controller.test.ts`、`user-nicknames.rpc.test.ts`、`register.dto.test.ts`；新增 `packages/user-service/test/users.controller.test.ts`

**Interfaces:**
- Consumes: protocol `isAvatarPresetId`、`normalizeAvatarId`、`AVATAR_PRESET_IDS`；`httpException`、`DomainError`。
- Produces:
  - `UsersController.getMe(@Headers('x-user-id') userId?: string)`，缺头 → `httpException(ErrCode.UNAUTHENTICATED, 'X-User-Id header is required')`；
  - `UsersController.updateProfile(...)`：`dto.avatar !== undefined && !isAvatarPresetId(dto.avatar)` → `httpException(ErrCode.BAD_PARAM, '头像无效')`；
  - `AuthService.register(dto)`：同校验（在 `acquirePhoneLock` 之前）抛 `DomainError(ErrCode.BAD_PARAM, '头像无效')`；
  - `AuthResult.user: { id; phone; nickname: string | null; avatar: string | null }`；
  - `UsersRepository.findNicknamesByIds` 返回 `Array<{ id; nickname: string | null; avatar: string | null }>`。

- [ ] **Step 1: 写失败测试**：
  - `users.controller.test.ts`（新建）：直接实例化 `UsersController(new UsersService(repo as never) as never)`（或既有 DI 写法）：
    - `updateProfile('u1', { avatar:'preset_05' })` → `repo.update` 收到 `{ avatar:'preset_05' }`；
    - `updateProfile('u1', { avatar: 'http://x' as never })` / `{ avatar: null as never }` / `{ avatar: '' as never }` / `{ avatar: 7 as never }` → 抛出的异常体含 `code: 10001`（检查 `httpException` 的形状，断言 status 400 + 信封 `code: ErrCode.BAD_PARAM, message: '头像无效'`）；
    - 缺 `x-user-id` → `10002`。
  - `auth.service.test.ts`：注册 `avatar:'preset_02'` → `usersRepo.create` 收到 `avatar:'preset_02'`，返回 `user.avatar === 'preset_02'`；缺省 → `avatar: null`；非法值 `'http://x'`/`null`/`''` → `DomainError` code `10001` 且 `usersRepo.create`、`currencyClient`、`acquirePhoneLock` 均未调用（在副作用前拒绝）；库里脏值 `'http://x'` 登录/`getMe` → 返回 `avatar: null`。
  - `users.service.test.ts`：`getMe` 返回 `avatar`（合法值原样、脏值 `null`）；`updateProfile` 既有用例保留（更新 `avatar:'http://img'` 旧用例改为不经 DTO 的服务层透传或按新语义调整注释）。
  - `user-nicknames.rpc.test.ts`：`makeRepo` fixture 加 `avatar`；返回条目含 `avatar`（合法值/`null`/脏值→`null`/缺用户→`null`）；`findNicknamesByIds` 选列断言（可在 repository 测试或 mock 校验）。
  - `register.dto.test.ts`：`plainToInstance(RegisterDto, {..., avatar:'preset_01'})` 保留该字段（`@Allow()` 不被 whitelist 剥掉）；任意值也不触发 DTO 级错误（错误归 service 显式校验）。
- [ ] **Step 2: 跑红**：`pnpm -C packages/user-service test -- users.controller.test.ts auth.service.test.ts users.service.test.ts user-nicknames.rpc.test.ts register.dto.test.ts`。
- [ ] **Step 3: 实现**（按 Interfaces 逐文件改；`users.dto.ts` 加 `import { Allow } from 'class-validator'`，`avatar?: string` 标 `@Allow()` 并注释「显式校验在 controller/service，保证 10001 信封」；`users.controller.ts` 删 `JwtAuthGuard` 相关 import）。
- [ ] **Step 4: 跑绿**：`pnpm -C packages/user-service test && pnpm -C packages/user-service lint`（若因 `AvatarPresetId` 类型需 protocol 重建：先 `pnpm -C packages/protocol build`）。
- [ ] **Step 5: Commit**：`feat(user-service): X-User-Id 资料路由、头像显式校验与读写/RPC 返回`。

---

### Task 4: room-service 头像缓存与下发

**Files:**
- Modify: `packages/room-service/src/rooms/rooms.seats.ts`（`avatarsKey`）、`src/rooms/rooms.service.ts`（`deleteRoom` 增加 `avatarsKey(code)`）、`src/gateway/nickname.client.ts`（`getProfiles`）、`src/rooms/room-nicknames.service.ts`（`ensureProfiles`）、`src/gateway/message.router.ts`（`buildRoomPlayers`）
- Tests/夹具: `packages/room-service/test/room-nicknames.service.test.ts`、`nickname.client.test.ts`、`message.router.test.ts`、`test/helpers/router-deps.ts`、`record-mahjong.test.ts`、`record-pdk.test.ts`、`ws.gateway.test.ts`（凡 mock `nicknames.ensure` / `client.getNicknames` 处）

**Interfaces:**
- Consumes: protocol `isAvatarPresetId`；Redis `hgetall/hset/expire`；`RoomPlayer.avatar?: AvatarPresetId`。
- Produces:
  - `avatarsKey(code: string): string` → `` `room:${code}:avatars` ``（空串=已知无头像哨兵，与 `nicknamesKey` 同注释口径）。
  - `NicknameClient.getProfiles(userIds: string[]): Promise<Map<string, { nickname: string | null; avatar: AvatarPresetId | null | undefined }>>`（失败返回空 Map，不抛；条目缺 `avatar` 时值为 `undefined`）。
  - `RoomNicknamesService.ensureProfiles(code, players): Promise<{ nicknames: Map<string,string>; avatars: Map<string,string> }>`。
  - `buildRoomPlayers`：`avatars.get(userId)` 存在且 `isAvatarPresetId` 才写 `player.avatar`。

- [ ] **Step 1: 写失败测试**：
  - `nickname.client.test.ts` 改为/新增 `getProfiles`：响应 `{ nicknames:[{userId:'u1',nickname:'阿豆',avatar:'preset_03'},{userId:'u2',nickname:'小北'},{userId:'u3',nickname:null,avatar:null}] }` → `u1.avatar==='preset_03'`、`u2.avatar === undefined`、`u3.avatar === null`；业务错误/传输故障/空数组 → 空 Map、不发 RPC。
  - `room-nicknames.service.test.ts`：
    - 两个 Hash 命中（昵称+头像）→ 不回源；返回 `{ nicknames, avatars }` 只含非空值；
    - 头像 Hash 缺键但昵称命中 → 对该人类回源一次并写 `avatarsKey` Hash + `expire`；
    - 回源结果 `avatar === undefined` → 不写头像字段（下次仍算 missing）；`avatar === null` → 写 `''`；
    - `hset`/`expire` 抛错 → 不抛、仍返回已取到的值（fail-open，warn）；
    - 机器人 displayId 不进 RPC 也不进结果。
  - `message.router.test.ts`（及 record 夹具）：`buildRoomPlayers` 合法 `avatar` 写入 `RoomPlayer.avatar`；缺失/非法不写；`router-deps` 中 `nicknames` mock 提供 `ensureProfiles`。
  - 清理 key：在 `rooms.service` 相关测试（或新增断言）校验 `deleteRoom` 的 `del` 参数含 `avatarsKey('ROOM1')`。
- [ ] **Step 2: 跑红**：`pnpm -C packages/room-service test -- room-nicknames.service.test.ts nickname.client.test.ts message.router.test.ts`（protocol 先 build）。
- [ ] **Step 3: 实现**：
  - `rooms.seats.ts` 新增 `avatarsKey`；`rooms.service.ts` `deleteRoom` 加 `avatarsKey(code)`；
  - `nickname.client.ts` 用 `getProfiles` 替代 `getNicknames`（保留 `NICKNAME_TIMEOUT_MS` 与失败 warn 日志）；
  - `room-nicknames.service.ts` 重写为 `ensureProfiles`（读两个 hash → 计算 missing（昵称缺 或 头像缺键）→ 一次 `getProfiles` → 分字段写回，`avatar === undefined` 跳过头像字段、`null` 写 `''`、合法写原值；写缓存包 try/catch warn）；
  - `message.router.ts` `buildRoomPlayers`：`const { nicknames, avatars } = await deps.nicknames.ensureProfiles(room.code, room.players);` 并写 avatar；更新 `ws.gateway.ts` 处若引用 `ensure` 同步（检索 `ensure(`）。
- [ ] **Step 4: 跑绿**：`pnpm -C packages/room-service test && pnpm -C packages/room-service lint`。
- [ ] **Step 5: Commit**：`feat(room-service): 房间昵称 RPC 同路取回头像并缓存下发`。

---

### Task 5: 客户端头像素材、生成脚本与素材闸

**Files:**
- Create: `scripts/gen-ui-avatars.mjs`、`apps/client/src/static/avatars/preset_01.png` … `preset_64.png`、`apps/client/src/game/avatar-presets.json`
- Modify: `apps/client/test/asset-budget.test.ts`（移除 `table/av`、新增 `main/avatars` 及 64 张/尺寸/清单断言）、`scripts/verify-asset-paths.mjs`（头像清单腿）、`apps/client/src/static/ASSETS.md`；删除 `apps/client/src/pages/table/static/av/Landlord.png`、`Farmer.png`（及空目录）

**Interfaces:**
- Consumes: 参照 `scripts/gen-ui-icons.mjs` / `scripts/gen-ui-theme-assets.mjs` 的 SVG→`@napi-rs/canvas`→通道量化→自写 PNG 写法与 CRC/encodePng 函数；`AVATAR_PRESET_IDS` 命名规则（`preset_01`..`preset_64`）。
- Produces: 64 张 128×128 RGBA8 PNG；`avatar-presets.json` 形如 `{ "presets": ["preset_01", ..., "preset_64"] }`；`asset-budget.test.ts` 新增 `main/avatars` 预算项 384 KiB。

- [ ] **Step 1: 先校准 8 张**：写 `scripts/gen-ui-avatars.mjs`（先只生成色系 1 的 8 张），实现 8 色系 × 8 纹样中的第一组 SVG 绘制（不画字、满幅底、墨玉鎏金配色），跑 `node scripts/gen-ui-avatars.mjs --only-group 1` 实测单张体积（目标均值 ≤ 6 KiB/张，保证 64 张 ≤ 384 KiB；超则调整量化步长/色板/形状复杂度）。
- [ ] **Step 2: 写失败测试** 在 `apps/client/test/asset-budget.test.ts`：
  - `BUDGET_KIB` 移除 `'table/av': 160`、新增 `'main/avatars': 384`；`BUDGET_DIRS` 映射 `'main/avatars' → join(STATIC, 'avatars')`；更新「预算表条目数」断言（变为 7：cards/audio/ui/mahjong + main/ui + main/avatars + main/audio，按实际键数填）；
  - 新 describe：`src/static/avatars/` 恰 64 个 `.png`；文件名集合 ↔ `AVATAR_PRESET_IDS`（从 `@fight-the-landlord/protocol` import）↔ `src/game/avatar-presets.json.presets` 三方双向相等、无孤儿；每张 PNG IHDR 为 128×128、depth 8、colorType 6；`src/pages/table/static/av` 目录不存在。
  - `scripts/verify-asset-paths.mjs` 清单腿：读 `apps/client/src/game/avatar-presets.json`（fs），断言 `presets.length === 64` 且非空（自证），逐项检查产物 `static/avatars/<id>.png` 存在；缺失计入违规并使脚本非零退出。
- [ ] **Step 3: 跑红**：`pnpm -C apps/client test -- asset-budget.test.ts`（预期缺目录/文件数不符）。
- [ ] **Step 4: 实现**：生成全部 64 张与 `avatar-presets.json`（二次运行字节一致）；删除两张角色图；更新 `ASSETS.md`（登记 `static/avatars/` 实测体积与预算、`table/av` 退场、生成脚本与溯源、总表）；改 `verify-asset-paths.mjs`。
- [ ] **Step 5: 跑绿**：`pnpm -C apps/client test -- asset-budget.test.ts`。
- [ ] **Step 6: Commit**：`feat(client): 64 张预置头像素材、生成脚本与素材闸`（含删除角色图）。

---

### Task 6: 客户端头像映射、HTTP PUT、会话持久化与 `changeAvatar`

**Files:**
- Create: `apps/client/src/game/avatar-presets.ts`、`apps/client/test/avatar-presets.test.ts`
- Modify: `apps/client/src/net/http.ts`、`src/net/rest.ts`、`src/net/storage.ts`、`src/net/token-refresh.ts`、`src/net/session.ts`（`RoomPlayerLike` 加 `avatar?: string`）、`src/stores/auth.ts`
- Tests: `src/net/rest`/`http` 相关测试、`test/storage.test.ts`、`test/auth-flow.test.ts`、`test/user-profile.test.ts`、`test/token-refresh*.test.ts`（按现有文件名）、`test/login-screen.test.ts`

**Interfaces:**
- Consumes: protocol `AVATAR_PRESET_IDS`、`isAvatarPresetId`；`assetUrl`。
- Produces:
  ```ts
  // src/game/avatar-presets.ts
  export const AVATAR_PRESETS: readonly string[];
  export function avatarPresetSrc(id: string | null | undefined): string; // 合法→assetUrl(`/static/avatars/${id}.png`)，否则 ''
  export function pickRandomAvatarId(rand?: () => number): string;
  // net/http.ts
  interface JsonRequest { method: 'GET' | 'POST' | 'PUT'; /* ... */ }
  // net/rest.ts
  interface AuthUser { id: string; phone?: string; nickname?: string | null; avatar?: string | null; }
  export function register(phone, password, nickname, inviteCode?, avatar?): Promise<RestResponse<LoginResult>>;
  export function updateProfile(patch: { avatar?: string }): Promise<RestResponse<null>>; // authedRequest('PUT','/users/me',patch)
  // net/storage.ts
  interface StoredSession { /* ... */ avatar?: string; }
  // stores/auth.ts
  avatar: string; // state, default ''
  signUp(phone, password, nickname, inviteCode?, avatar?, replayed = false): Promise<boolean>;
  changeAvatar(id: string): Promise<{ ok: boolean; message?: string }>;
  ```

- [ ] **Step 1: 写失败测试**：
  - `avatar-presets.test.ts`：`avatarPresetSrc('preset_01')` 含 `/static/avatars/preset_01.png`（测试环境 dev 无 `?v`；对 `appendVersionQuery` 行为可按既有 asset.test 方式断言生产形态），非法/空/`null`→`''`；`pickRandomAvatarId(() => 0)` 返回 `'preset_01'`，`(() => 0.999999)` 返回末项；
  - `net/http`/`rest` 测试：PUT 方法经 `http.ts` 透传；`register(...,'preset_09')` body 含 `avatar:'preset_09'`，不传则不含 `avatar`；`updateProfile({avatar:'preset_09'})` 调 `PUT /users/me` 带 `Authorization`；
  - `storage.test.ts`：`saveSession({...无 avatar})` → `uni.getStorageSync('ftl.avatar') === ''`；带 `avatar` 存取一致；`clearSession` 删除 `ftl.avatar`；旧存储无该键时 `loadSession().avatar === ''`；
  - `auth-flow.test.ts`/`user-profile.test.ts`：`applySession` 写 `auth.avatar` 并持久化；`hydrate` 恢复；`clearLocalSession` 清空；`signUp(...,'ABCD', 'preset_02')` 调 `rest.register(...,'ABCD','preset_02')` 且重放保留；`signUp(..., undefined, 'preset_02')`（无邀请码占位）正确传参；`changeAvatar('preset_08')` 成功更新 store/storage 返回 `{ok:true}`；失败返回 `{ok:false,message}`、不改 store、不写 `auth.error`；`10004` 触发轮换重放一次；
  - `token-refresh` 测试：`loadSession` 返回 `{...avatar:'preset_01'}`，在 refresh 响应到达前测试模拟 storage 被改为 `avatar:'preset_02'`（通过 spy/直接 saveSession）→ refresh 落地后 storage 仍为 `preset_02`；
  - 更新 `login-screen.test.ts` 既有 `signUp` 实参断言（新增最后的 `replayed` 或 `avatar` 位置）。
- [ ] **Step 2: 跑红**：`pnpm -C apps/client test -- avatar-presets.test.ts storage.test.ts auth-flow.test.ts`（及对应文件）。
- [ ] **Step 3: 实现**：按 Interfaces 逐文件。要点：
  - `storage.ts`：`KEYS.avatar='ftl.avatar'`；`saveSession` 写 `session.avatar ?? ''`；`loadSession` 返回对象含 `avatar: readString(uni.getStorageSync(KEYS.avatar))`；`clearSession` `uni.removeStorageSync(KEYS.avatar)`；
  - `token-refresh.ts` `doRefresh` 成功分支：`const latest = loadSession() ?? stored;` 用 `latest.phone/latest.nickname/latest.avatar` 调 `saveSession`（access/refresh 用本次响应，userId 用 latest.userId）；
  - `auth.ts`：`changeAvatar` 校验 `isAvatarPresetId(id)`（非法返回 `{ok:false,message:'头像无效'}`），调 `rest.updateProfile({avatar:id})`；`res.code === 0` → `this.avatar = id` + `saveSession({accessToken:this.accessToken, refreshToken:this.refreshToken, userId:this.userId, phone:this.phone, nickname:this.nickname, avatar:id})` + `{ok:true}`；否则用 `dispatchRestFailure(res, { toast: (report) => { message = report.message || authErrorMessage(report.code, '更换头像') }, signOutLocally: () => { this.clearLocalSession(); message = message || '登录已过期，请重新登录' }, replay: () => this.changeAvatar(id) })`，**不写 `this.error`**；catch → `reportError('auth.changeAvatar', error)` + `{ok:false,message:'更换头像失败，请稍后重试'}`。
  - `signUp` 签名调整后更新 `login.vue` 调用点（若留到 Task 8 会编译不过：本任务同步改 `login.vue` 两处调用，按新参数顺序传 `code` 与 `undefined` 占位即可，`avatar` 传 `undefined` 直到 Task 8 接 UI——或本任务直接传占位 `undefined`）。
- [ ] **Step 4: 跑绿**：`pnpm -C apps/client test -- avatar-presets.test.ts storage.test.ts auth-flow.test.ts user-profile.test.ts token-refresh*.test.ts login-screen.test.ts`。
- [ ] **Step 5: Commit**：`feat(client): 头像映射、PUT 支持、会话持久化与 changeAvatar`。

---

### Task 7: 座位/玩家条头像渲染与 store 下发

**Files:**
- Modify: `apps/client/src/stores/game.ts`、`apps/client/src/components/Seat.vue`、`apps/client/src/components/PlayerChip.vue`、`apps/client/src/components/table/mahjong/MahjongSeatChip.vue`、`apps/client/src/components/table/ddz/DdzBoard.vue`、`pdk/PdkBoard.vue`、`mahjong/MahjongBoard.vue`、`apps/client/src/pages/table/table.vue`、`apps/client/src/pages/lobby/lobby.vue`（`PlayerChip :avatar="auth.avatar"`）、`apps/client/src/pages/game/game.vue`（同样）
- Tests: `apps/client/test/seat-layout.test.ts`、`table-seat-geometry.test.ts`、`ddz2-board.test.ts`、`mahjong-layout-v21.test.ts`（如受影响）、game store 相关测试（如 `game-store*.test.ts` 按现有）、新增组件断言

**Interfaces:**
- Consumes: `avatarPresetSrc`、`isAvatarPresetId`；auth store `avatar`。
- Produces:
  - `Seat.vue` props：移除 `avatarMode`，新增 `avatar?: string`（默认 `''`）；`avatarSrc = computed(() => avatarPresetSrc(props.avatar))`；无条件 tone 背景/文字色/首字字号。
  - `PlayerChip.vue` props 增加 `avatar?: string`（默认 `''`）。
  - `MahjongSeatChip.vue` props 增加 `avatar?: string`（默认 `''`）。
  - `DdzBoard`/`PdkBoard`/`MahjongBoard` props 增加 `seatAvatars: Record<number, string>`（默认 `{}`，用 `withDefaults`）。
  - `game` store：`seatAvatars: Record<number, string>`；`applyRoomState` 重建；`reset` 清空。
  - `table.vue`：`const seatAvatars = computed(() => ({ ...store.seatAvatars, ...(store.mySeat !== null && auth.avatar ? { [store.mySeat]: auth.avatar } : {}) }))`，传三个 Board。

- [ ] **Step 1: 写失败测试**：
  - `seat-layout.test.ts` / `table-seat-geometry.test.ts` 改写：
    - 传 `avatar:'preset_03'` → `.seat__avatar-img` 存在且 `src` 含 `/static/avatars/preset_03.png`；
    - 不传/传非法 `avatar:'http://x'` → 无 `.seat__avatar-img`，`.seat__avatar-initial` 有首字，根含 `ftl-avatar-tone-*`；
    - 源码/渲染断言无 `av/Landlord.png`、`av/Farmer.png`、`avatarMode`；
    - 断言 `.seat__avatar` 在无 `seat--identity` 类时仍消费 `--ftl-avatar-bg`（渲染或读源码断言样式包含 `var(--ftl-avatar-bg` 且不挂在 `.seat--identity` 选择器下）。
  - `ddz2-board.test.ts`：2 人/4 人 Seat 传入 `seatAvatars` 对应头像后渲染图；不再有 identity 特判断言。
  - PlayerChip/MahjongSeatChip 组件测试（沿用现有 test 文件或新建）：合法 avatar 渲染 `.chip__avatar-img`/`.mj-chip__avatar-img`；非法回落；样式含 `position: relative`/`overflow: hidden` 与图片绝对定位（按现有 style 断言方式）。
  - game store 测试：`applyRoomState({players:[{id:'a',seat:0,avatar:'preset_01'},{id:'b',seat:1,avatar:'preset_02'}]})` → `seatAvatars === {0:'preset_01',1:'preset_02'}`；再来 `[{id:'c',seat:0}]`（无 avatar）→ `seatAvatars === {}`（不残留）；非法 `'http://x'` → 被忽略不写；`reset()` → `{}`。
  - `table.vue` 或 store 组合测试：己座 `auth.avatar===''` 而 `store.seatAvatars[mySeat]==='preset_04'` → 传给 Board 的己座为 `'preset_04'`；`auth.avatar==='preset_09'` → 覆盖为 `'preset_09'`。
  - 更新 Board 测试里 `<Seat>` 的 `avatar-mode` 绑定/断言。
- [ ] **Step 2: 跑红**：`pnpm -C apps/client test -- seat-layout.test.ts table-seat-geometry.test.ts ddz2-board.test.ts`。
- [ ] **Step 3: 实现**：
  - `Seat.vue`：删除 `avatarMode` prop/默认值、`tableAsset` import、`avatarSrc` 角色分支、`.seat--identity` 样式与根类；tone 背景/文字色/首字字号移到 `.seat__avatar`/`.seat__avatar-initial` 本体；`avatarSrc` 改用 `avatarPresetSrc(props.avatar)`；
  - `PlayerChip.vue` / `MahjongSeatChip.vue`：`avatar` prop + `<image v-if="avatarSrc" ... mode="aspectFill">` + CSS `position: relative; overflow: hidden`（容器）与图片绝对铺满；
  - Boards：加 `seatAvatars` prop，所有 `Seat`/`MahjongSeatChip` 调用点传 `avatar`（`seatProps(seat)` 中加 `avatar: props.seatAvatars[seat] ?? ''`；直接写的 `<Seat :avatar=...>` 同理；DdzBoard 删 `avatarMode` 两处绑定与 `seatProps` 里的 `avatarMode`）；
  - `game.ts` store：state 加 `seatAvatars`；`applyRoomState`：
    ```ts
    const nextAvatars: Record<number, string> = {};
    for (const p of payload.players) {
      if (typeof p.avatar === 'string' && isAvatarPresetId(p.avatar)) nextAvatars[p.seat] = p.avatar;
    }
    this.seatAvatars = nextAvatars;
    ```
    `reset()` 加 `this.seatAvatars = {};`（与 `seatNicknames` 同处）；
  - `lobby.vue`/`game.vue` `PlayerChip` 加 `:avatar="auth.avatar"`；`table.vue` 计算并传 `:seat-avatars="seatAvatars"` 到三个 Board。
- [ ] **Step 4: 跑绿**：`pnpm -C apps/client test -- seat-layout.test.ts table-seat-geometry.test.ts ddz2-board.test.ts`，再跑相关组件/game store 测试与 `pnpm -C apps/client lint`。
- [ ] **Step 5: Commit**：`feat(client): 座位与玩家条统一玩家头像渲染并透传房间头像`。

---

### Task 8: `AvatarPicker`、注册页与「我的」更换头像

**Files:**
- Create: `apps/client/src/components/AvatarPicker.vue`、`apps/client/test/avatar-picker.test.ts`
- Modify: `apps/client/src/pages/login/login.vue`、`apps/client/src/pages/lobby/lobby.vue`
- Tests: `apps/client/test/login-screen.test.ts`、`apps/client/test/history-records.test.ts`（「我的」菜单断言）、新增 lobby 相关测试（沿用现有 lobby 测试文件名，如 `lobby-*.test.ts`）

**Interfaces:**
- Consumes: `AVATAR_PRESETS`、`avatarPresetSrc`、`pickRandomAvatarId`；`auth.changeAvatar`、`auth.signUp`。
- Produces:
  - `AvatarPicker.vue` props：`open: boolean`、`current?: string`、`busy?: boolean`、`note?: string`、`title?: string`；emits：`select(id: string)`、`close()`；模板单根 `<view class="avatar-picker">`（`v-if="open"` 时渲染遮罩），面板 `.avatar-picker__panel`；64 个 `.avatar-picker__item`（当前高亮 `.avatar-picker__item--active`，`aria-label="头像 N"`，`<image :src="avatarPresetSrc(id)" mode="aspectFill">`），`.avatar-picker__close` 关闭。
  - `login.vue`：`const avatar = ref(pickRandomAvatarId())`；`setMode('register')` 时不重置已有选择（或进入注册态若无值则随机，首次初始化已随机）；注册态字段 `.login__field--avatar`（预览 `.login__avatar-preview` + 按钮 `.login__avatar-choose`「选择头像」）打开 `AvatarPicker`；提交调用 `auth.signUp(..., code || undefined, avatar.value)`（两分支都传；无邀请码传 `undefined` 占位）。
  - `lobby.vue`：`PLAYER_MENU` 类型改 `Array<{ id: string; label: string; url?: string }>`，追加 `{ id: 'avatar', label: '更换头像' }`；`openMenuItem` 对 `id === 'avatar'` 打开 `avatarPickerOpen = true`，否则 `navigateTo({ url: item.url! })`；「我的」面板头部加身份行（`PlayerChip part="identity" :name="auth.displayName" :avatar="auth.avatar"`）；`AvatarPicker` 受控：`@select="onAvatarSelect"` 调 `auth.changeAvatar(id)`（`avatarBusy` 防重入），成功关层；失败 `avatarNote = res.message ?? '更换头像失败，请稍后重试'` 留层；`@close` 置 false（`!avatarBusy`）。

- [ ] **Step 1: 写失败测试**：
  - `avatar-picker.test.ts`：`open=false` 不渲染；`open=true` 渲染 64 个 `.avatar-picker__item`、当前项有 active 类、点击 item emit `select` 携带对应 id；点遮罩 emit `close`，点面板不 emit `close`（`@click.stop`）；`busy=true` 点 item/关闭不触发。
  - `login-screen.test.ts`：切到注册态显示 `.login__field--avatar`，默认选中某合法预设；点 `.login__avatar-choose` 打开选择器，选另一张后预览 `image` 的 src 更新；提交 `signUp` 第 5 参（avatar）为该预设；确认邀请码缺省时 `inviteCode` 位置为 `undefined`。
  - `lobby` 测试：「我的」菜单含 `.lobby__menu-item` 文案「更换头像」；点击打开 `AvatarPicker`（64 格）；选一张调 `auth.changeAvatar('preset_xx')`，成功关层；mock 失败返回 `{ok:false,message:'头像无效'}` → 留层且显示 `.avatar-picker__note` 文案「头像无效」；「历史战绩」仍可跳转（更新 `history-records.test.ts` 菜单断言为 `['历史战绩','更换头像']`）。
  - 样式门（如 `ui-tokens`/源码闸自动覆盖）：确保无裸 hex/rpx；单根组件。
- [ ] **Step 2: 跑红**：`pnpm -C apps/client test -- avatar-picker.test.ts login-screen.test.ts history-records.test.ts`。
- [ ] **Step 3: 实现**：按 Interfaces；`AvatarPicker.vue` 样式照 `.lobby__menu` 形态（`position:absolute; top/right/bottom/left:0; z-index:10; display:flex; align-items:center; justify-content:center; background: rgba($ftl-color-night-deep, .62)`；面板 `max-height:100%; overflow-y:auto`；宫格 `display:grid; grid-template-columns: repeat(8, ...)` 用 px/令牌尺寸，每格圆角+overflow hidden），全部注释写入根元素内部。
- [ ] **Step 4: 跑绿**：`pnpm -C apps/client test -- avatar-picker.test.ts login-screen.test.ts history-records.test.ts` 及 lobby/login 既有测试；`pnpm -C apps/client lint`。
- [ ] **Step 5: Commit**：`feat(client): 头像选择器、注册页头像选择与「我的」更换头像`。

---

### Task 9: 文档与 conformance 同步 + 全量验证

**Files:**
- Modify: `docs/design.md`（§7.1 REST 表加 `PUT /api/users/me`；§6.4 `RoomPlayer` 裁剪白名单加 `avatar`；Redis 键表加 `room:{code}:avatars`）、`docs/client-protocol.md`（REST 表、注册/登录/`getMe` 响应 `avatar`、`RoomPlayer.avatar`）、`tools/conformance/src/slices/slice-05-reconnect.ts`、`slice-07-match-join.ts`（允许字段集合加 `'avatar'`，并补头像断言：注册带 `avatar` 的用户 → 对端收到 `room.join`/`room.state_update` 的 `avatar`；非法值在 `validateOutbound` 被拒）
- Verify: 全量测试与 lint；H5 构建 + `verify-asset-paths.mjs`；真浏览器/H5 截图走查

**Interfaces:**
- Consumes: 前 8 个任务产物。

- [ ] **Step 1: 更新文档与 conformance 切片**（允许字段集合加 `'avatar'`；补断言），跑 `pnpm -C tools/conformance exec tsc --noEmit`（或包内 lint 脚本）确认静态通过。若本机无 Docker 无法跑真栈，在交付报告如实登记。
- [ ] **Step 2: 全量验证**：
  - `pnpm -C packages/protocol test && pnpm -C packages/protocol build`
  - `pnpm -C packages/api-gateway test && pnpm -C packages/user-service test && pnpm -C packages/room-service test`
  - `pnpm -C apps/client test && pnpm -C apps/client lint`
  - `pnpm --filter @fight-the-landlord/client build:h5 && node scripts/verify-asset-paths.mjs`
  - 用本地静态服务 + Chrome headless 截取登录注册态（打开选择器）与大厅「我的」→ 更换头像弹层，目视确认 64 张头像可辨识、面板无溢出；记录截图路径。
- [ ] **Step 3: 修复发现的问题**（含回归与 lint），必要补测试。
- [ ] **Step 4: Commit**：`docs+test(conformance): 头像路由/字段文档同步与 conformance 断言`（及任何收尾修复分开提交）。
- [ ] **Step 5: 交付报告**：列出提交 SHA、测试数量/结果、素材实测体积、mp 主包基线偏差说明、真浏览器截图路径、未跑项（如 conformance 真栈）。
