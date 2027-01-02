# 玩家预设头像（64 张系统预置头像，注册选择 + 「我的」更换）

- 日期：2026-12-29（v1.1 修订：2026-12-30，已并入设计对抗审查与 builder check）
- 状态：设计已审查（阻断项已修，高/低项已处置，见 §9）
- 基线：`dev` @ `fe2da135`
- 关联：`docs/superpowers/specs/2026-12-24-ui-polish-p1-p10-design.md`（项 9 确定性首字头像）、
  `docs/superpowers/specs/2026-10-22-bot-display-nicknames-design.md`（昵称下发链路）、
  `apps/client/src/static/ASSETS.md`

## 1. 背景与问题

用户反馈：目前「玩家头像还没有设置」，使用时与 4 人桌的观感差距明显。
经核对代码，现状如下：

- **客户端头像有三套形态**：
  - 4 人斗地主（`Seat.vue` `avatarMode="role"`）：地主/农民角色图
    `pages/table/static/av/Landlord.png` / `Farmer.png`，头像角上同时挂地主徽 `.seat__badge`
    （信息重复；且三个农民同一张图不可区分）；
  - 2 人斗地主（`DdzBoard` 2 人档 `identity`）、大厅/开始游戏页 `PlayerChip`、麻将
    `MahjongSeatChip`：昵称首字 + 6 档渐变底（`src/game/avatar.ts` 确定性首字头像）；
  - 跑得快（`PdkBoard`）/麻将（`MahjongSeatChip`）：首字色块或 `Farmer` 图（按各板传参）。
- **服务端已有 `avatar` 列但未接通**：`users.avatar varchar(255) NULL`（迁移
  `1789000000000-InitialUsers.ts`）；`UpdateProfileDto` 接受任意 `avatar` 字符串；
  但 `getMe` 不返回、注册 DTO 不接收、`AuthResult.user` 不带、`RoomPlayer` 不下发、
  `user.nicknames.get` RPC 只读昵称。
- **「我的」是大厅页内弹层**（`playerMenuOpen`），`PLAYER_MENU` 目前只有「历史战绩」。
- **`PUT /api/users/me` 经网关不可达**：网关按路由显式转发、不暴露 `/api/users/*`
  （`docs/design.md` §7.1）；`UsersController` 用 `JwtAuthGuard`（Bearer），而网关仅对
  `/api/auth/reauth` 转发 `Authorization`；客户端 `net/http.ts` / `rest.ts` 只支持
  `GET | POST`。
- **客户端素材**全部打包在 `src/static/ui/`（主包）与 `src/pages/table/static/`（桌分包）。
  现测：`main/ui` 379.4 KiB（预算 896 KiB）；`table/av` 27.5 KiB（预算 160 KiB，仅两张角色图）；
  `src/static` 整目录 674 KiB。
- **mp-weixin 主包闸基线已红**（`deviation-ledger.md` 2026-12-26）：实测 2639.7 KiB > 2048 KiB，
  原因为既有共享牌桌组件 WXSS base64 重复（约 577 KiB），属独立架构任务，与本片无关。
- 仓库已有原创矢量 → PNG 生成先例（`scripts/gen-ui-icons.mjs`、`scripts/gen-ui-theme-assets.mjs`，
  `@napi-rs/canvas` 已在根 devDependencies）。

**用户裁决（2026-12-29）**：
1. 采用方案 A：**系统预置头像，客户端打包素材，服务端只存头像 ID**；
2. 预设 **64 张**，**128×128 PNG**；
3. 4 人斗地主**不再显示角色图**，统一显示玩家头像，角色只由既有的地主徽 `.seat__badge` 表达；
4. 其他行为：注册页可选头像（默认随机预选一张，不选也可注册）；存量用户/未设头像/图缺失
   回落现有「首字 + 渐变底」；「我的」弹层内加当前头像预览与「更换头像」入口；
   房间内其他玩家可见（`RoomPlayer.avatar` + 房间昵称 RPC 同路取回）。

## 2. 范围

### 做

- `packages/protocol`：新增头像预置常量/守卫/归一函数（64 个 ID `preset_01`…`preset_64`）、
  `RoomPlayer.avatar?: AvatarPresetId` 及出站校验、`user.nicknames.get` 响应条目增加
  `avatar?: AvatarPresetId | null`。
- `packages/api-gateway`：新增 `PUT /api/users/me` 路由（默认鉴权、`X-User-Id` 注入、
  转发 user-service）。
- `packages/user-service`：`UsersController` 身份改走网关注入的 `X-User-Id`
  （照 `RecordsController` 先例；`main.ts` 全局 `X-Internal-Token` 中间件已保护直连）；
  注册/资料更新显式校验头像并返回 `10001` 信封；注册落库；登录/注册 `user`、`getMe` 返回
  `avatar`（经统一归一函数）；`user.nicknames.get` 返回 `avatar`。
- `packages/room-service`：昵称缓存服务同时缓存/下发头像（新增 `room:{code}:avatars` Hash，
  `user.nicknames.get` 一次批量取回昵称+头像）；`buildRoomPlayers` 输出 `avatar`（仅合法 ID，
  RPC 失败/缺失省略字段）；房间删除集合纳入新 key；缓存写失败 fail-open。
- `apps/client`：
  - 新增 `src/game/avatar-presets.ts` 与 `src/game/avatar-presets.json`（清单）；
  - 新增共用 `AvatarPicker.vue`（64 宫格选择弹层，注册页与大厅复用）；
  - `Seat.vue` 去掉 `avatarMode` 与角色图，改收 `avatar` prop；`PlayerChip.vue`、
    `MahjongSeatChip.vue` 增加 `avatar` 显示层与定位/裁切；`DdzBoard`/`PdkBoard`/`MahjongBoard`/
    `table.vue` 透传座位头像；`game` store 增加 `seatAvatars`（按本次名册权威重建）；
  - `auth` store / `net/rest.ts` / `net/http.ts` / `net/storage.ts` / `net/token-refresh.ts` /
    `net/session.ts`：头像随会话持久化、HTTP 层支持 `PUT`、`changeAvatar` 调
    `PUT /api/users/me`、注册传 `avatar`、refresh 时不覆盖最新资料；
  - 登录页注册态新增头像选择字段（默认随机预选）；大厅「我的」弹层加身份行与「更换头像」；
  - 新增 64 张头像 PNG、清单 JSON 与生成脚本 `scripts/gen-ui-avatars.mjs`；删除
    `Landlord.png`/`Farmer.png`；
  - 更新素材体积/尺寸闸、`ASSETS.md`、相关既有测试与夹具。
- `tools/conformance`：`RoomPlayer` 允许字段集合加入 `avatar`；补一条头像下发断言。
- 文档：`docs/design.md`（§7.1 REST 路由表、§6.4 `RoomPlayer` 裁剪白名单、Redis 键表新增
  `room:{code}:avatars`）、`docs/client-protocol.md`（REST 表、注册响应、`RoomPlayer`）。
- 全量验证：protocol / api-gateway / user-service / room-service / client 单测与 lint；
  conformance 定向静态检查（本机无 Docker 时如实登记未跑真栈）。

### 不做（YAGNI）

- 不做玩家上传自定义图片（无对象存储/审核；已与用户确认方案 A）。
- 不做头像框皮肤、头像动效、头像特效；不提供「清除头像」入口。
- 不改历史战绩记录协议（`record.write` / `RecordSeat` 不含头像；历史页继续只显示昵称快照）。
- 不改 admin 管理后台页面（用户列表不新增头像展示；如仅类型传递受影响则随编译修正）。
- 不新增「修改昵称」UI，不改既有昵称校验。
- 不改机器人展示（机器人无 users 行、昵称走房间分配；头像保持首字色块兜底）。
- 不改结算页（`Settlement.vue`）与钱包页布局（钱包 `PlayerChip part="coin"` 无头像）。
- 不引入新依赖、不新增页面路由（选择器为页内弹层）。
- **不修复既有 mp-weixin 主包超限**（WXSS base64 重复，独立架构任务）；本片只保证素材增量有界。

## 3. 决策表

| # | 决策 | 结论与理由 |
|---|---|---|
| D1 | 存储与下发形态 | 服务端 `users.avatar` 存预置 ID（`preset_01`…`preset_64`），不存 URL。素材在客户端主包 `src/static/avatars/`。理由：离线可显示、无图片服务器/缓存/审核成本；ID 稳定，将来改服务端托管不需要迁数据。 |
| D2 | 协议单一真源 | 新增 `packages/protocol/src/avatar.ts`：`AVATAR_PRESET_IDS`（64 个只读常量）、`AvatarPresetId`、`isAvatarPresetId(v)`、`normalizeAvatarId(v): AvatarPresetId \| null`（`isAvatarPresetId(v) ? v : null`）。前后端、DTO 校验、房间下发、客户端渲染、所有输出归一全部引用它；`protocol` 保持零依赖。 |
| D3 | 角色图退场 | `Seat.vue` 删除 `avatarMode` 与 `Landlord.png`/`Farmer.png` 逻辑，所有玩法统一「玩家头像 → 缺失回落首字+tone」；角色仍由既有的 `.seat__badge` 地主徽表达（`isLandlord` 语义不变）。**兜底样式无条件化**：把原 `.seat--identity` 下的 `background: var(--ftl-avatar-bg, <兜底渐变>)`、文字色与首字字号移到 `.seat__avatar`/`.seat__avatar-initial` 本体（不再依赖任何 class 分支）。删除两张角色图并移除 `table/av` 预算项。 |
| D4 | 4 人/2 人/麻将/跑得快接线 | 座位头像来源 `game` store `seatAvatars: Record<number, string>`；`applyRoomState` 按**本次 `players` 名册权威重建**（无合法 `avatar` 的座位不保留旧值，缺席座位一并清空），避免换人残留；`reset` 清空。`table.vue` 组装时己座采用 `auth.avatar \|\| store.seatAvatars[mySeat] \|\| ''`（**非空才覆盖**，老会话空头像不盖掉服务端值），其他座位取 store。 |
| D5 | 房间回源 | 扩展既有 `user.nicknames.get` 响应条目：`{ userId, nickname, avatar?: AvatarPresetId \| null }`；**`undefined`（旧 user-service 无该字段）与 `null`（明确无头像/脏值归一）语义分离**：`undefined` 不写头像缓存（下次重试），`null` 写空串哨兵。`RoomNicknamesService` 改为 `ensureProfiles(code, players)` 一次 RPC 取回两者：昵称沿用 `room:{code}:nicknames`，头像写新 Hash `room:{code}:avatars`（空串 = 已知无头像）；`avatarsKey` 加入 `rooms.seats.ts` 并在 `deleteRoom` 删除集合纳入；ensure 内续 TTL（本仓无集中续派生键 TTL 站点）；**缓存 hset/expire 加 try/catch warn fail-open**，Redis 写失败只降级不拖垮入房/推送。RPC 失败不写缓存、字段省略。`buildRoomPlayers` 仅当值为合法预设 ID 时写 `player.avatar`。 |
| D6 | 注册/资料 API 与错误信封 | DTO 的 `avatar` 用 class-validator `@Allow()` 保留字段（不被 `whitelist: true` 剥掉），**不依赖 DTO 装饰器产生错误**（默认 BadRequestException 无数字 `code`，客户端会折成 `10007`）：在 `AuthService.register`（手机锁/副作用之前）与 `UsersController.updateProfile` 显式 `isAvatarPresetId` 校验，不合法（含 `null`/空串/任意串）→ `DomainError`/`httpException(ErrCode.BAD_PARAM, '头像无效')`，返回 `{code:10001}` 信封。注册落库 `dto.avatar ?? null`；`AuthResult.user` 增加 `avatar: string \| null`；`AuthService.getMe`、`UsersService.getMe`、`issue`、RPC 控制器四处统一用 `normalizeAvatarId` 输出（脏值 → `null`）。不提供清除头像。 |
| D7 | 网关路由与身份链 | 网关新增 `@Put('users/me')`（不进公开白名单 = 默认 JWT 验签，`X-User-Id` 由 `JwtMiddleware` 注入、客户端伪造头在边缘被剥；`X-Internal-Token` 由 `headersOf()` 注入），转发 `PUT /api/users/me` 原样 body（user-service 全局 `ValidationPipe({whitelist:true})` 兜底）。`user-service` 的 `UsersController` 去掉 `JwtAuthGuard`，改为读 `x-user-id` 头（缺失 → `10002`），照 `RecordsController` 先例；直连 3001 伪造头由全局 `X-Internal-Token` 中间件挡住。**不**扩散 `Authorization` 转发。同步 `docs/design.md` §7.1。 |
| D8 | 客户端会话持久化与 refresh | `StoredSession` 增加 `avatar?: string`（**输入可选**，`saveSession` 写 `session.avatar ?? ''`，限制既有 fixtures 改动面）；`KEYS.avatar`、`loadSession` 归一为字符串、`clearSession` 删除；`auth` store 增加 `avatar: ''`，`applySession` 读 `result.user.avatar ?? ''`，`hydrate` 恢复（缺省 `''`，不参与登录判定），`clearLocalSession` 清空。**`net/token-refresh.ts`**：refresh 成功后重新 `loadSession()` 合并最新 `phone/nickname/avatar`（或只更新 token 的存储 API），防止在途 refresh 用旧快照覆盖刚改的头像；补交错测试。 |
| D9 | 更换头像流程 | `rest.updateProfile({ avatar })` → `PUT /api/users/me`；`net/http.ts` `JsonRequest.method` 与 `rest.send`/`authedRequest` 联合类型扩为 `'GET' \| 'POST' \| 'PUT'`（`authedRequest` 注释注明：PUT 幂等更新，10004 轮换重放一次安全）。`auth.changeAvatar(id)` 返回 `{ ok: boolean; message?: string }`：成功更新 store 并 `saveSession`；失败经 `dispatchRestFailure` 处置，toast 文案捕获到**返回值局部变量**，**不写 `auth.error`**（避免大厅残留提示出现在登录页）；`BACK_TO_LOBBY` 仍清本会话。**不乐观更新**。 |
| D10 | 选择器交互与层次 | 共用 `AvatarPicker.vue`（props：`open/current/busy/note/title`；emits：`select/close`）：**单根**组件；定位沿用 `.lobby__menu` 的 `position: absolute; top/right/bottom/left: 0` 挂页面根（**不用 `position: fixed`**），`z-index: 10`（低于 `NoticeStack` 的 15）；全屏遮罩裸 click 关闭（`busy` 时禁）+ 面板 `@click.stop`；8 列 × 8 行 64 格可滚动，当前头像高亮，点击即 emit `select(id)`（父层决定保存/关闭），带关闭按钮。注册页点击只更新本地选中值；大厅点击调 `auth.changeAvatar`，成功关弹层、失败留层显示 `note`。 |
| D11 | 注册页默认值 | 进入注册态时用 `pickRandomAvatarId()` 预选一张（纯 UI 默认值；不选也能注册——服务端字段可选）。`auth.signUp(phone, password, nickname, inviteCode?, avatar?, replayed = false)` 与 `rest.register(phone, password, nickname, inviteCode?, avatar?)` 同步；`login.vue` 两处调用与 `auth.signUp` 重放递归都要正确传 `avatar`（`inviteCode` 缺省传 `undefined` 占位）。 |
| D12 | 素材规格 | 64 张 `apps/client/src/static/avatars/preset_01.png` … `preset_64.png`，**128×128、PNG RGBA8、不画字**，满幅底（容器裁圆）；`scripts/gen-ui-avatars.mjs` 原创 SVG（8 色系 × 8 主题纹样，取「墨玉鎏金」色板）→ `@napi-rs/canvas` → 通道量化 + 自写 PNG，可重复生成（二次运行字节一致）；**先出 8 张实测体积再定色板/量化参数**。生成脚本同时写清单 `apps/client/src/game/avatar-presets.json`（`{ "presets": ["preset_01", …] }`）供独立脚本读取。 |
| D13 | 素材闸 | `asset-budget.test.ts` 移除 `table/av`、新增 `main/avatars`（盘上 `src/static/avatars/`，预算 **384 KiB**，目标均值 ≤6 KiB/张）；新增断言：恰好 64 个 `.png`、文件名 ↔ `AVATAR_PRESET_IDS` ↔ `avatar-presets.json` 三方双向一致（无孤儿）、每张 128×128 RGBA8。`verify-asset-paths.mjs` 补头像清单腿：以 fs 读取 `src/game/avatar-presets.json`（**不 import protocol**），自证清单非空且恰 64 项，逐一校验产物中 `static/avatars/<id>.png` 存在。 |
| D14 | 渲染回落与叠加层 | `avatarPresetSrc(id)` 对空值/非白名单 ID 返回 `''`；各组件仅在非空时渲染 `<image>`，首字 + tone 层保留在下层。**CSS 叠加规则**：`PlayerChip` `.chip__avatar`、`MahjongSeatChip` `.mj-chip__avatar` 均补 `position: relative; overflow: hidden`，图片 `position: absolute; inset: 0; width: 100%; height: 100%`（`Seat` 既有 `.seat__avatar` 已裁切）。沿用 `assetUrl()` 版本化（`<image>`，不新增 CSS `url()`）。 |
| D15 | mp 主包闸基线 | 如实登记基线已超限（2639.7 KiB > 2048 KiB，WXSS base64 重复既有问题）；本片**不**把该闸绿灯作为 DoD，只要求 `asset-budget.test.ts` 的 `main/avatars ≤ 384 KiB` 与 `main/ui ≤ 896 KiB` 通过，并在交付报告记录头像增量与基线偏差。 |

## 4. 实现设计

### 4.0 协议（`packages/protocol`）

- 新增 `src/avatar.ts`：
  ```ts
  export const AVATAR_PRESET_COUNT = 64;
  export const AVATAR_PRESET_IDS = [...] as const; // preset_01..preset_64
  export type AvatarPresetId = (typeof AVATAR_PRESET_IDS)[number];
  export function isAvatarPresetId(v: unknown): v is AvatarPresetId;
  export function normalizeAvatarId(v: unknown): AvatarPresetId | null;
  ```
  `index.ts` 导出 `./avatar`。
- `views.ts`：`RoomPlayer` 增加 `avatar?: AvatarPresetId`（缺省 = 未知/未设/脏值，与 `nickname?` 同惯例）。
- `validate.ts`：`assertRoomPlayer` 增加 `if (v.avatar !== undefined && !isAvatarPresetId(v.avatar)) throw new ProtocolError(...)`。
- `rpc.ts`：`UserNicknameEntry` 增加 `avatar?: AvatarPresetId | null`（`undefined` = 旧服务端未提供）。

### 4.1 api-gateway

- `gateway/gateway.controller.ts`：新增
  ```ts
  @Put('users/me')
  async updateMe(@Body() body: unknown, @Res() res: any, @Req() req: any) {
    return this.proxyGateway.forwardToUserSvc('PUT', '/api/users/me', body, res, headersOf(req));
  }
  ```
  （不进公开白名单；`headersOf()` 已注入 `X-User-Id` / `X-Internal-Token`；`forward` 原样透传 body。）
- 测试：路由存在、未登录被 JWT 中间件 401/`10002`、客户端伪造 `X-User-Id` 被剥/拒（沿用既有 `jwt.middleware.test` 断言形态）、下游收到 `PUT` 与注入头。

### 4.2 user-service

- `users/users.controller.ts`：移除 `JwtAuthGuard`/`JwtAuthGuard` import 与 `@Req()`；`getMe`/`updateProfile` 改读 `@Headers('x-user-id')`（缺失 → `httpException(ErrCode.UNAUTHENTICATED, 'X-User-Id header is required')`）；`updateProfile` 先校验
  `dto.avatar !== undefined && !isAvatarPresetId(dto.avatar)` → `httpException(ErrCode.BAD_PARAM, '头像无效')`。
- `users/users.dto.ts`：
  - `RegisterDto.avatar?: string`（`@Allow()`，注释说明显式校验在 service）；
  - `UpdateProfileDto.avatar?: string`（`@Allow()`，同上；`nickname` 保持不变）。
- `auth/auth.service.ts`：
  - `AuthResult.user` 增加 `avatar: string | null`；
  - `register` 入口（手机锁/邀请码/赠币等一切副作用之前）校验 `dto.avatar !== undefined && !isAvatarPresetId(dto.avatar)` → `DomainError(ErrCode.BAD_PARAM, '头像无效')`；
  - `registerLocked` `usersRepo.create` 写 `avatar: dto.avatar ?? null`；
  - `issue(user)` 输出 `avatar: normalizeAvatarId(user.avatar)`；`getMe` 返回 `avatar: normalizeAvatarId(user.avatar)`。
- `users/users.service.ts`：`getMe` 返回 `avatar: normalizeAvatarId(user.avatar)`；`updateProfile` 类型透传（校验在 controller）。
- `users/users.repository.ts`：`findNicknamesByIds` `select: ['id','nickname','avatar']`，返回类型含 `avatar: string | null`。
- `rpc/user-nicknames.rpc.controller.ts`：条目增加 `avatar: normalizeAvatarId(row.avatar)`（不存在用户 → `nickname: null, avatar: null`）。
- 测试：DTO 不再产生非信封错误（显式校验返回 `{code:10001}` 信封，含 `null`/`''`/任意串/非字符串）；注册非法头像在副作用前拒绝（邀请码/赠币/建用户未被调用）；注册合法落库并随响应返回；登录返回 `avatar`；`getMe` 返回归一值（含脏值 → `null`）；`findNicknamesByIds` 选列；RPC 条目返回 `avatar`/`null`；`UsersController` 无 `x-user-id` → 10002。

### 4.3 room-service

- `rooms/rooms.seats.ts`：新增 `avatarsKey(code)`（`room:{code}:avatars`），与 `nicknamesKey` 同处定义；`deleteRoom` key 清单纳入。确认现有 `ensure` 内 expire 为本仓唯一续 TTL 站点。
- `gateway/nickname.client.ts`：`getProfiles(userIds)` 返回 `Map<string, { nickname: string | null; avatar: AvatarPresetId | null | undefined }>`（区分缺字段为 `undefined`）；RPC 失败返回空 Map（warn，不抛）；新响应条目缺 `avatar` 保持 `undefined`。
- `rooms/room-nicknames.service.ts`：`ensureProfiles(code, players)`：
  - 读两个 Hash；对「昵称缺失**或**头像字段缺失（`undefined`）」的人类 userId 批量回源一次；
  - `avatar === undefined`（旧服务端）→ 不写头像字段（下次重试）；`avatar === null` → 写空串哨兵；合法 ID → 写 ID；
  - 写缓存 `hset`/`expire` 包 try/catch warn（fail-open，不影响返回已取到的值）；
  - 返回 `{ nicknames: Map<string,string>, avatars: Map<string,string> }`（只含非空值）。
- `gateway/message.router.ts` `buildRoomPlayers`：改用 `ensureProfiles`；`avatars.get(userId)` 经 `isAvatarPresetId` 校验后写 `player.avatar`。
- `ws.gateway.ts` 记录路径直接读 `nicknamesKey` Hash 的行为不变。
- 测试夹具/用例更新：`test/helpers/router-deps.ts`、`test/message.router.test.ts`、`test/room-nicknames.service.test.ts`、`test/nickname.client.test.ts`、`test/record-mahjong.test.ts`、`test/record-pdk.test.ts`、`test/ws.gateway.test.ts`。

### 4.4 客户端

- `src/game/avatar-presets.ts`：`AVATAR_PRESETS`（来自 protocol）、`avatarPresetSrc(id)`、`pickRandomAvatarId(rand = Math.random)`。
- `net/http.ts`：`JsonRequest.method: 'GET' | 'POST' | 'PUT'`（`uni.request` 与 `fetch` 分支均支持）。
- `net/rest.ts`：`AuthUser` 增加 `avatar?: string | null`；`send`/`authedRequest` 方法联合加 `'PUT'`；`register(..., avatar?)` 载荷带 `avatar`；新增 `updateProfile(patch: { avatar?: string })`（`authedRequest('PUT', '/users/me', patch)`）。
- `net/storage.ts`：`StoredSession.avatar?: string`、`KEYS.avatar`、`saveSession` 写 `session.avatar ?? ''`、`loadSession` 返回 `avatar` 归一字符串、`clearSession` 删除。
- `net/token-refresh.ts`：refresh 成功后 `const latest = loadSession()`，用 `latest ?? stored` 合并 `phone/nickname/avatar` 再 `saveSession`（用户 ID/令牌来自本次响应）。
- `net/session.ts`：`RoomPlayerLike` 增加 `avatar?: string`。
- `stores/auth.ts`：`avatar: ''`；`signUp` 签名与重放（见 D11）；`changeAvatar(id)`（见 D9）。
- `components/AvatarPicker.vue`：新组件（见 D10）。
- `components/PlayerChip.vue`：新增 `avatar?: string` prop；`.chip__avatar` 加 `position: relative; overflow: hidden`；`<image v-if="avatarSrc" class="chip__avatar-img" :src="avatarSrc" mode="aspectFill">` 绝对定位覆盖；首字保留在下层。
- `components/Seat.vue`：移除 `avatarMode` / `tableAsset('av/...')` / `seat--identity` 分支；新增 `avatar?: string`；`avatarSrc = computed(() => avatarPresetSrc(props.avatar))`；tone 背景/文字色/首字字号**无条件**挂在 `.seat__avatar`/`.seat__avatar-initial`；三处头像模板保持 `.seat__avatar-img` 锚点。
- `components/table/mahjong/MahjongSeatChip.vue`：新增 `avatar?: string`；`.mj-chip__avatar` 加 `position: relative; overflow: hidden` + 图片层绝对定位；保留首字兜底。
- `components/table/ddz/DdzBoard.vue`、`pdk/PdkBoard.vue`、`mahjong/MahjongBoard.vue`：新增 `seatAvatars: Record<number, string>`（默认 `{}`）；所有 `Seat`/`MahjongSeatChip` 传 `avatar`；DdzBoard 移除 `avatarMode` 相关分支。
- `pages/table/table.vue`：`seatAvatars` computed = `{ ...store.seatAvatars, ...(store.mySeat !== null && auth.avatar ? { [store.mySeat]: auth.avatar } : {}) }`，传入三个 Board。
- `pages/login/login.vue`：注册态 `.login__field--avatar`（预览 + 「选择头像」按钮）+ `AvatarPicker`；默认 `pickRandomAvatarId()`；提交传 `avatar`（两分支）。
- `pages/lobby/lobby.vue`：`PlayerChip :avatar="auth.avatar"`；「我的」面板头部身份行（头像+昵称）；`PLAYER_MENU` 类型改 `{ id: string; label: string; url?: string }` 并追加 `{ id: 'avatar', label: '更换头像' }`，`openMenuItem` 特判打开选择器；`AvatarPicker` + `auth.changeAvatar`（busy/note/关闭）。
- `pages/game/game.vue`：`PlayerChip :avatar="auth.avatar"`。
- `stores/game.ts`：`seatAvatars` 状态、`applyRoomState` 权威重建（合法才写、缺失删除）、`reset` 清空；`net/session.ts` 类型同步。
- 删除 `src/pages/table/static/av/Landlord.png`、`Farmer.png`（空目录移除）。
- 既有测试/夹具更新：`storage.test.ts`、`auth-flow.test.ts`、`user-profile.test.ts`、`login-screen.test.ts`（signUp 实参）、`history-records.test.ts`（「我的」菜单断言）、`seat-layout.test.ts`、`table-seat-geometry.test.ts`、`ddz2-board.test.ts`、`net/http`/`rest` 相关测试、`landscape-canvas.test.ts` 等。

### 4.5 素材与脚本

- `scripts/gen-ui-avatars.mjs`：64 套矢量（8 色系 × 8 纹样），输出 PNG 到 `apps/client/src/static/avatars/` 与清单 `apps/client/src/game/avatar-presets.json`；先产 8 张实测体积与观感再定参数；确定性。
- `apps/client/src/static/ASSETS.md`：登记 `static/avatars/`（64 张 / 实测体积 / 预算 / 生成脚本 / 溯源），更新 `table/av` 退场记录与总表。
- `scripts/verify-asset-paths.mjs`：新增头像清单腿（读 `src/game/avatar-presets.json`，自证 64 项，校验产物文件存在）。

### 4.6 文档与 conformance

- `docs/design.md`：§7.1 REST 表新增 `PUT /api/users/me`；§6.4 `RoomPlayer` 裁剪白名单加 `avatar`；Redis 键表加 `room:{code}:avatars`。
- `docs/client-protocol.md`：REST 表、注册/登录/`getMe` 响应 `avatar`、`RoomPlayer.avatar`。
- `tools/conformance/src/slices/`：`slice-05-reconnect.ts`、`slice-07-match-join.ts` 允许字段集合加 `'avatar'`；补一条头像断言（注册带头像账号 → 对端 `room.join`/`room.state_update` 收到该 `avatar`；非法值在 `validateOutbound` 被拒）。

## 5. 测试判据

- protocol：`AVATAR_PRESET_IDS` 恰 64、唯一、首尾正确；`isAvatarPresetId`/`normalizeAvatarId` 正负对照（URL/大写/`preset_1`/`preset_00`/`preset_65`/`null`/非字符串）；`RoomPlayer` 校验合法接受、缺省接受、非法抛 `ProtocolError`；`user.nicknames.get` 响应类型与既有测试更新。
- api-gateway：`PUT /api/users/me` 路由转发（method/path/body/注入头）；未登录 401；伪造 `X-User-Id` 无效；不进公开白名单。
- user-service：显式校验返回 `{code:10001}` 信封（注册与更新；含 `null`/`''`/任意串/号码类型）；非法注册在手机锁/邀请码/赠币/落库前拒绝；合法注册落库并随 `AuthResult.user` 返回；登录返回 `avatar`；`getMe`/`issue`/RPC 归一脏值为 `null`；`UsersController` 缺 `x-user-id` → 10002；RPC 控制器缺用户/无头像/脏值/合法值。
- room-service：`getProfiles` 双字段映射、失败降级空 Map、旧响应缺 `avatar` 保持 `undefined`；`ensureProfiles` 缺失回源一次、`undefined` 不写头像缓存而 `null` 写空串、缓存写失败 fail-open；`buildRoomPlayers` 仅合法 ID 输出、非法/缺失省略；`deleteRoom` 含 `avatarsKey`。
- client：
  - `avatar-presets.test.ts`：合法 ID → `/static/avatars/<id>.png`（生产带版本），非法/空 → `''`，`pickRandomAvatarId` 注入随机源；
  - `net/http`/`rest`：PUT 方法透传；`register` 载荷含/不含 `avatar`；`updateProfile` PUT 路径/方法/头；
  - storage/auth：`saveSession` 缺省写 `''`、`loadSession`/`hydrate` 恢复、老会话缺省 `''`、`clearLocalSession` 清空、`signUp` 传 `avatar`（含缺省 inviteCode 占位与重放）、`changeAvatar` 成功/失败（失败不改 store、不写 `auth.error`、返回 message）；
  - `token-refresh`：refresh 在途期间 `changeAvatar` 后落地，storage 头像保持新值不被旧快照覆盖；
  - `game` store：`applyRoomState` 权威重建 `seatAvatars`（无头像座位清除、换人覆盖）、非法忽略、`reset` 清空；`table.vue` 己座非空覆盖规则；
  - 组件：`Seat` 合法 avatar 渲染 `.seat__avatar-img`（src 含 `avatars/preset_`）、缺省/非法回落首字+tone（断言无条件消费 `--ftl-avatar-bg`）、无角色图；`PlayerChip`/`MahjongSeatChip` 同理含定位/裁切样式；三 Board 透传；登录页注册态默认随机选中、可改选、提交带 avatar；大厅「我的」含身份行与「更换头像」、选择后调 `changeAvatar`、失败留层显示 note；
  - 素材闸：`asset-budget.test.ts` 新增 `main/avatars` 预算、恰 64 张且与 `AVATAR_PRESET_IDS` ↔ `avatar-presets.json` 双向一致、128×128 RGBA8、无孤儿；预算表条数更新。
- 文档/conformance：conformance 切片允许字段与断言经 tsc/单测静态检查；本机无 Docker 时在交付报告如实登记未跑真栈。
- 全量：`pnpm -C packages/protocol test`、`pnpm -C packages/api-gateway test`、
  `pnpm -C packages/user-service test`、`pnpm -C packages/room-service test`、
  `pnpm -C apps/client test`、`pnpm -C apps/client run lint`；构建 H5 后
  `node scripts/verify-asset-paths.mjs`；真浏览器/H5 截图走查头像素材与选择器排版。

## 6. 错误处理与边界

- 非法头像 ID（注册/更新，含 `null`/空串/非字符串）：显式校验 → `10001 BAD_PARAM`（TOAST）信封；注册一般不可达（只能从选择器选）；更新失败弹层显示提示并保持原头像。
- 存量脏值（历史 `UpdateProfileDto` 可写入任意串）：所有输出点（`issue`、两处 `getMe`、RPC 控制器）统一 `normalizeAvatarId` → `null`；room-service 再校验一次；客户端渲染再校验一次（三层防线）。
- RPC 失败 / 旧服务端缺字段：昵称与头像均降级省略；`avatar === undefined` 不写缓存以便重试；客户端回落首字。
- 图片加载失败 / ID 无对应文件：`<image>` 下层首字+tone 兜底可见，不白屏。
- 房间内改头像：已入房玩家看到的是入房时缓存值（与昵称同口径，房间生命周期内可接受）；重开房/重新登录更新。
- 缓存写 Redis 失败：fail-open（warn），不影响入房与推送。
- 换设备/多端：头像随会话持久化，与昵称同策略（另一端的修改在重新登录后才反映；不做开机拉取）。
- refresh 与改头像并发：refresh 落地以 storage 最新快照合并，不覆盖新头像。
- 老客户端兼容：`RoomPlayer.avatar`、`AuthResult.user.avatar` 为新增可选字段；老客户端忽略；老客户端注册不传 `avatar` 合法（落 `null`）。
- 己座空头像：`auth.avatar === ''`（老会话）不覆盖服务端下发的己座头像。

## 7. 风险

- **主包体积（新增素材）**：64 张头像约 384 KiB 预算进主包；`asset-budget.test.ts` 定量把关；先产 8 张实测再定参数。
- **mp-weixin 主包闸基线已红**：既有 2639.7 KiB（WXSS base64 重复）非本片可解；本片只记录增量与既有偏差，不把该闸绿灯当 DoD，不顺手重构无关架构。
- **既有测试面广**：`Seat` 改 props、room-service 方法改名、`StoredSession`/`signUp` 签名、菜单断言会打断既有测试与夹具（见 §4.3/§4.4 清单）；逐一更新，避免假绿（断言具体 src 与样式行为）。
- **协议/文档契约**：`RoomPlayer` 严格校验依赖 room-service 所有出口都只写合法值；conformance 允许字段与文档须同步。
- **Redis key 生命周期**：`avatarsKey` 纳入 `deleteRoom`；缓存写 fail-open。
- **视觉验收**：jsdom 不加载图片，64 张素材与弹层排版需真浏览器/H5 走查截图确认可辨识与无溢出。

## 8. 涉及文件

- protocol：`src/avatar.ts`(新)、`src/index.ts`、`src/views.ts`、`src/validate.ts`、`src/rpc.ts` 及测试。
- api-gateway：`src/gateway/gateway.controller.ts` 及测试。
- user-service：`src/users/users.controller.ts`、`src/users/users.dto.ts`、`src/users/users.service.ts`、
  `src/users/users.repository.ts`、`src/auth/auth.service.ts`、`src/rpc/user-nicknames.rpc.controller.ts` 及测试。
- room-service：`src/rooms/rooms.seats.ts`、`src/rooms/room-nicknames.service.ts`、`src/gateway/nickname.client.ts`、
  `src/gateway/message.router.ts`、可能 `src/gateway/ws.gateway.ts` 及测试夹具/用例。
- client：`src/game/avatar-presets.ts`(新)、`src/game/avatar-presets.json`(新)、`src/components/AvatarPicker.vue`(新)、
  `src/components/PlayerChip.vue`、`src/components/Seat.vue`、`src/components/table/mahjong/MahjongSeatChip.vue`、
  `src/components/table/{ddz/DdzBoard,pdk/PdkBoard,mahjong/MahjongBoard}.vue`、`src/pages/table/table.vue`、
  `src/pages/login/login.vue`、`src/pages/lobby/lobby.vue`、`src/pages/game/game.vue`、`src/stores/auth.ts`、
  `src/stores/game.ts`、`src/net/rest.ts`、`src/net/http.ts`、`src/net/storage.ts`、`src/net/token-refresh.ts`、
  `src/net/session.ts`、`src/static/avatars/*.png`(新 64)、`src/static/ASSETS.md`、
  删除 `src/pages/table/static/av/{Landlord,Farmer}.png` 及客户端相关测试。
- 脚本/闸：`scripts/gen-ui-avatars.mjs`(新)、`scripts/verify-asset-paths.mjs`、
  `apps/client/test/asset-budget.test.ts`。
- conformance/文档：`tools/conformance/src/slices/slice-05-reconnect.ts`、`slice-07-match-join.ts`、
  `docs/design.md`、`docs/client-protocol.md`。

## 9. 审查记录

### 设计对抗审查（2026-12-30，独立 reviewer）与 builder check

| 项 | 级别 | 结论与处置 |
|---|---|---|
| B1 网关无 `PUT /api/users/me`、客户端 HTTP 不支持 PUT | 阻断 | 已修：新增 D7（网关 `@Put('users/me')` + `UsersController` 改 `X-User-Id` + 网关/服务测试）与 D9（http/rest 扩 `PUT`）；§2/§4.0-4.1/§4.4/§8 补文件与文档同步。 |
| B2 `net/token-refresh.ts` 遗漏 saveSession 新字段 | 阻断 | 已修：D8 明确 refresh 后重读 storage 合并最新资料并加交错测试；纳入 §4.4/§8。 |
| H1 DTO 校验非信封错误 + `@IsOptional` 放行 `null` | 高 | 已修：D6 改为 `@Allow()` + 显式 `isAvatarPresetId` 校验产出 `{code:10001}` 信封；`null`/空串/非字符串一律拒绝；补端到端信封测试。 |
| H2 删 `seat--identity` 会丢首字+tone 兜底 | 高 | 已修：D3/§4.4 要求把 tone 背景、文字色、字号无条件移到 `.seat__avatar`/`.seat__avatar-initial`。 |
| H3 PlayerChip/MahjongSeatChip 叠加图缺定位裁切 | 高 | 已修：D14/§4.4 明确 `position: relative; overflow: hidden` 与绝对定位图片层。 |
| H4 `seatAvatars` 残留旧值 + 己座空串覆盖 | 高 | 已修：D4 `applyRoomState` 按名册权威重建；己座 `auth.avatar \|\| store.seatAvatars[mySeat] \|\| ''`；补测试。 |
| H5 conformance 允许字段与文档硬编码未纳入 | 高 | 已修：§2/§4.6/§5/§8 纳入 conformance 切片与 `docs/design.md`、`docs/client-protocol.md`。 |
| H6 mp 主包闸基线已红 | 高 | 已修：D15/§7 登记为既有偏差、不作 DoD，只承诺素材增量有界。 |
| H7 `verify-asset-paths` 不能 import protocol | 高 | 已修：D12/D13 新增 `src/game/avatar-presets.json` 清单（fs 读取），asset-budget 做三方双向比对。 |
| L1 旧服务端缺字段被当 null 写哨兵 | 低 | 已修：D5/§4.3 区分 `undefined`（不写、重试）与 `null`（写空串）。 |
| L2 脏值归一与 D6 自相矛盾 | 低 | 已修：D2 `normalizeAvatarId`，D6 四处共用并补脏值用例。 |
| L3 改名/新字段测试波及面未登记 | 低 | 已修：`StoredSession.avatar?` 输入可选；§4.3/§4.4/§5 列出受影响夹具与测试；`net/session.ts`、`signUp` 占位/重放已纳入。 |
| L4 缓存写失败拖垮入房 | 低 | 已修：D5/§4.3 hset/expire try/catch warn fail-open；澄清 TTL 站点。 |
| L5 `changeAvatar` 写 `auth.error` 残留 | 低 | 已修：D9 toast 文案捕获到返回值，不写 `auth.error`。 |
| L6 选择器层次/类型/预算乐观 | 低 | 已修：D10 绝对定位 z-index 10、单根；§4.4 `PLAYER_MENU` url 可选；D12 先产 8 张实测再定参数。 |

## 10. 代码审查记录（2026-12-30，整分支独立 reviewer）

- Critical：无。
- Important（已修）：`PUT /api/users/me` 新暴露后仍接受未校验的 `nickname`（可绕过注册的 trim/1–20 规则）→ `UsersController.updateProfile` 显式拒绝携带 `nickname` 的请求（`10001` 信封 `message: '仅支持更新头像'`），补 `users.controller.test.ts` 用例 RED→GREEN；`user-service` 全量 35 文件 / 529 用例 + lint 通过。
- Minor（登记未修，见台账）：己座 `auth.avatar` 合并前未 `isAvatarPresetId` 归一（渲染层已二次校验，无任意 URL 渲染）；`seat-layout` 源码闸断言范围偏宽；`auth-flow` 一处空语句与重放参数未单测；旧服务端 + 脏缓存头像会持续重试；注册默认头像仅组件 setup 时随机；`findNicknamesByIds` 选列无 repo 级单测；gateway 真实 Express 用例未挂 JwtMiddleware（通用中间件测试已覆盖 `/api/users/me`）；`docs/client-protocol.md` 第 9 行排在 8 前；`AvatarPicker` 缩略图无 `@error`；conformance 头像断言只测 `room.join` ack（与 `room.state_update` 同源 `buildRoomPlayers`）。
