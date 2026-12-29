# 玩家预设头像（64 张系统预置头像，注册选择 + 「我的」更换）

- 日期：2026-12-29
- 状态：设计阶段（待对抗审查）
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
- **客户端素材**全部打包在 `src/static/ui/`（主包）与 `src/pages/table/static/`（桌分包）。
  现测：`main/ui` 379.4 KiB（预算 896 KiB）；`table/av` 27.5 KiB（预算 160 KiB，仅两张角色图）；
  `src/static` 整目录 674 KiB。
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

- `packages/protocol`：新增头像预置常量/守卫（64 个 ID `preset_01`…`preset_64`）、
  `RoomPlayer.avatar?: AvatarPresetId` 及出站校验、`user.nicknames.get` 响应条目增加
  `avatar: AvatarPresetId | null`。
- `packages/user-service`：注册 DTO 接受可选 `avatar`（白名单校验）并落库；
  登录/注册 `user` 与 `getMe` 返回 `avatar`；`UpdateProfileDto.avatar` 改为白名单校验；
  `user.nicknames.get` 返回 `avatar`（非法/存量脏值归一为 `null`）。
- `packages/room-service`：昵称缓存服务同时缓存/下发头像（新增 `room:{code}:avatars` Hash，
  `user.nicknames.get` 一次批量取回昵称+头像）；`buildRoomPlayers` 输出 `avatar`（仅合法 ID，
  RPC 失败/缺失省略字段）；房间删除/过期集合纳入新 key。
- `apps/client`：
  - 新增 `src/game/avatar-presets.ts`（ID 列表、`avatarPresetSrc(id)`、`pickRandomAvatarId()`）；
  - 新增共用 `AvatarPicker.vue`（64 宫格选择弹层，注册页与大厅复用）；
  - `Seat.vue` 去掉 `avatarMode` 与角色图，改收 `avatar` prop；`PlayerChip.vue`、
    `MahjongSeatChip.vue` 增加 `avatar` 显示层；`DdzBoard`/`PdkBoard`/`MahjongBoard`/`table.vue`
    透传座位头像；`game` store 增加 `seatAvatars`；
  - `auth` store / `net/rest.ts` / `net/storage.ts`：头像随会话持久化、`changeAvatar` 调
    `PUT /api/users/me`、注册传 `avatar`；
  - 登录页注册态新增头像选择字段（默认随机预选）；大厅「我的」弹层加身份行与「更换头像」；
  - 新增 64 张头像 PNG 与生成脚本 `scripts/gen-ui-avatars.mjs`；删除 `Landlord.png`/`Farmer.png`；
  - 更新素材体积/尺寸闸、`ASSETS.md`、相关既有测试。
- 全量验证：protocol / user-service / room-service / client 单测与 lint，定向 conformance 如涉及。

### 不做（YAGNI）

- 不做玩家上传自定义图片（无对象存储/审核；已与用户确认方案 A）。
- 不做头像框皮肤、头像动效、头像特效。
- 不改历史战绩记录协议（`record.write` / `RecordSeat` 不含头像；历史页继续只显示昵称快照）。
- 不改 admin 管理后台页面（用户列表不新增头像展示；如仅类型传递受影响则随编译修正）。
- 不新增「修改昵称」UI，不改既有昵称校验。
- 不改机器人展示（机器人无 users 行、昵称走房间分配；头像保持首字色块兜底）。
- 不改结算页（`Settlement.vue`）与钱包页布局（钱包 `PlayerChip part="coin"` 无头像）。
- 不引入新依赖、新网络请求、新页面路由（选择器为页内弹层）。

## 3. 决策表

| # | 决策 | 结论与理由 |
|---|---|---|
| D1 | 存储与下发形态 | 服务端 `users.avatar` 存预置 ID（`preset_01`…`preset_64`），不存 URL。素材在客户端主包 `src/static/avatars/`。理由：离线可显示、无图片服务器/缓存/审核成本；ID 稳定，将来改服务端托管不需要迁数据。 |
| D2 | 协议单一真源 | 新增 `packages/protocol/src/avatar.ts`：`AVATAR_PRESET_IDS`（64 个只读常量）、`AvatarPresetId`、`isAvatarPresetId(v)`。前后端、DTO、房间下发、客户端渲染全部引用它；`protocol` 保持零依赖。 |
| D3 | 角色图退场 | `Seat.vue` 删除 `avatarMode` 与 `Landlord.png`/`Farmer.png` 逻辑，所有玩法统一「玩家头像 → 缺失回落首字+tone」；角色仍由既有的 `.seat__badge` 地主徽表达（`isLandlord` 语义不变）。删除两张角色图并移除 `table/av` 预算项（预置头像放主包）。理由：信息不重复、三个农民可区分、跨玩法/大厅一致。 |
| D4 | 4 人/2 人/麻将/跑得快接线 | 座位头像来源 `game` store `seatAvatars: Record<number, string>`（`applyRoomState` 写入、`reset` 清空，与 `seatNicknames` 对称）。`table.vue` 组装 `seatAvatars` 时**自己的座位以 `auth.avatar` 覆盖**（本地真值、即时生效、不依赖 RPC），其他座位取 store。 |
| D5 | 房间回源 | 扩展既有 `user.nicknames.get` 响应条目：`{ userId, nickname, avatar: AvatarPresetId \| null }`；`RoomNicknamesService` 改为 `ensureProfiles(code, players)` 一次 RPC 取回两者，昵称沿用 `room:{code}:nicknames`，头像写新 Hash `room:{code}:avatars`（空串 = 已知无头像）；`avatarsKey` 加入 `rooms.seats.ts` 并在房间删除/续 TTL 处同处处理；RPC 失败不写缓存、字段省略（与昵称同口径）。`buildRoomPlayers` 仅当值为合法预设 ID 时写 `player.avatar`。理由：新 RPC 会多一跳且要改 RPC 列表/契约测试；只读边、同一超时预算。 |
| D6 | 注册/资料 API | `RegisterDto.avatar?` 与 `UpdateProfileDto.avatar?` 用 `@IsIn(AVATAR_PRESET_IDS, { message: '头像无效' })` 白名单校验（非法 → 既有 DTO 校验错误 `10001`）；注册落库 `dto.avatar ?? null`；`AuthResult.user` 增加 `avatar: string \| null`；`AuthService.getMe` 与 `UsersService.getMe` 均返回 `avatar`；`findNicknamesByIds` 多选 `avatar` 列，RPC 控制器用 `isAvatarPresetId` 归一（脏值 → `null`）。不提供「清除头像」入口。 |
| D7 | 客户端会话持久化 | `StoredSession` 增加 `avatar: string`（缺省 `''`）、`KEYS.avatar`、`saveSession`/`loadSession`/`clearSession` 同步处理（老会话读成 `''`，不参与登录判定）；`auth` store 增加 `avatar: ''`，`applySession` 读 `result.user.avatar ?? ''`，`hydrate` 恢复，`clearLocalSession` 清空。 |
| D8 | 更换头像流程 | `rest.updateProfile({ avatar })` → `PUT /api/users/me`；`auth.changeAvatar(id)` 返回 `{ ok: boolean; message?: string }`：成功更新 store 并 `saveSession`；失败经 `dispatchRestFailure` 处置（沿用登录 `handleAuthFailure` 的 toast / BACK_TO_LOBBY / replay 语义）并在弹层内显示提示，**不乐观更新**。 |
| D9 | 选择器交互 | 共用 `AvatarPicker.vue`（props：`open/current/busy/note/title`；emits：`select/close`）：全屏遮罩 + 居中可滚动面板（沿用大厅弹层的「裸 click 关遮罩 + 面板 `@click.stop`」教训），8 列 × 8 行 64 格，当前头像高亮，点击即 emit `select(id)`（父层决定保存/关闭），带关闭按钮；`busy` 时禁止重复点击与关闭。注册页里点击只更新本地选中值；大厅里点击调 `auth.changeAvatar`，成功关弹层、失败留在弹层显示 `note`。 |
| D10 | 注册页默认值 | 进入注册态时用 `pickRandomAvatarId()` 预选一张（纯 UI 默认值，不调接口；不选也能注册——服务端字段可选）。 |
| D11 | 素材规格 | 64 张 `apps/client/src/static/avatars/preset_01.png` … `preset_64.png`，**128×128、PNG RGBA8、不画字**，满幅底（容器裁圆）；`scripts/gen-ui-avatars.mjs` 原创 SVG（8 色系 × 8 主题纹样，取「墨玉鎏金」色板）→ `@napi-rs/canvas` → 通道量化 + 自写 PNG，可重复生成（二次运行字节一致）；将来换美术图可同名覆盖。 |
| D12 | 素材闸 | `asset-budget.test.ts` 移除 `table/av`、新增 `main/avatars`（盘上 `src/static/avatars/`，预算 **384 KiB**，预计实测约 1–4 KiB/张）；新增维度断言：恰好 64 个 `.png`、文件名与 `AVATAR_PRESET_IDS` 一一对应（双向、无孤儿）、每张 128×128 RGBA8。`verify-asset-paths.mjs` 补头像清单腿：从 `AVATAR_PRESET_IDS` 绑定产物中 `static/avatars/<id>.png` 存在。 |
| D13 | 渲染回落 | `avatarPresetSrc(id)` 对空值/非白名单 ID 返回 `''`；各组件仅在非空时渲染 `<image>`，其余保持现有首字 + tone 层（图在字上层覆盖，图挂/缺则露出兜底）。沿用 `assetUrl()` 版本化（`<image>`，不新增 CSS `url()`），符合 App `file://` 约束。 |

## 4. 实现设计

### 4.1 协议（`packages/protocol`）

- 新增 `src/avatar.ts`：
  ```ts
  export const AVATAR_PRESET_COUNT = 64;
  export const AVATAR_PRESET_IDS = [...] as const; // preset_01..preset_64
  export type AvatarPresetId = (typeof AVATAR_PRESET_IDS)[number];
  export function isAvatarPresetId(v: unknown): v is AvatarPresetId;
  ```
  `index.ts` 导出 `./avatar`。
- `views.ts`：`RoomPlayer` 增加 `avatar?: AvatarPresetId`（注释：缺省 = 未知/未设/脏值，与 `nickname?` 同惯例）。
- `validate.ts`：`assertRoomPlayer` 增加 `if (v.avatar !== undefined && !isAvatarPresetId(v.avatar)) throw new ProtocolError(...)`。
- `rpc.ts`：`UserNicknameEntry` 增加 `avatar: AvatarPresetId | null`；`UserNicknamesGetResponse` 形状不变（`RpcResult<{ nicknames: UserNicknameEntry[] }>`）。
- 常量/守卫测试 + `assertRoomPlayer` 正负对照 + `messages/rpc` 既有断言核对。

### 4.2 user-service

- `users.dto.ts`：`RegisterDto` / `UpdateProfileDto` 的 `avatar` 注解改 `@IsOptional() @IsIn([...AVATAR_PRESET_IDS], { message: '头像无效' }) avatar?: AvatarPresetId;`（移除无约束 `@IsString`）。
- `auth/auth.service.ts`：`AuthResult.user` 增加 `avatar: string | null`；`issue(user)` 输出 `avatar: user.avatar`；`registerLocked` 的 `usersRepo.create` 写 `avatar: dto.avatar ?? null`；`getMe` 返回 `avatar`。
- `users/users.service.ts`：`getMe` 返回 `avatar`。
- `users/users.repository.ts`：`findNicknamesByIds` `select: ['id','nickname','avatar']`，返回类型含 `avatar: string | null`。
- `rpc/user-nicknames.rpc.controller.ts`：响应条目增加 `avatar: isAvatarPresetId(row.avatar) ? row.avatar : null`。

### 4.3 room-service

- `rooms/rooms.seats.ts`：新增 `avatarsKey(code)`（`room:{code}:avatars`），与 `nicknamesKey` 同处定义；房间删除 key 清单与 TTL 续期处同步纳入。
- `gateway/nickname.client.ts`：`getProfiles(userIds)` 返回 `Map<string, { nickname: string | null; avatar: string | null }>`；RPC 失败返回空 Map（warn，不抛）；`UserNicknamesGetResponse` 条目缺 `avatar` 视为 `null`（容忍旧 user-service）。
- `rooms/room-nicknames.service.ts`：`ensureProfiles(code, players)`：
  - 读两个 Hash；对「昵称或头像任一缺失」的人类 userId 批量回源一次；
  - 成功写回两个 Hash（昵称空串=已知无昵称；头像写合法 ID 或空串），续 TTL；
  - 失败（空 Map 或缺条目）不写缓存；
  - 返回 `{ nicknames: Map<string,string>, avatars: Map<string,string> }`（只含非空值）。
- `gateway/message.router.ts` `buildRoomPlayers`：改用 `ensureProfiles`；`avatars.get(userId)` 经 `isAvatarPresetId` 校验后写 `player.avatar`。
- `ws.gateway.ts` 记录路径直接读 `nicknamesKey` Hash 的行为不变。

### 4.4 客户端

- `src/game/avatar-presets.ts`：
  - `AVATAR_PRESETS`（来自 protocol 的 ID 列表）；
  - `avatarPresetSrc(id: string | null | undefined): string`：`isAvatarPresetId(id)` 时返回 `assetUrl('/static/avatars/' + id + '.png')`，否则 `''`；
  - `pickRandomAvatarId(rand: () => number = Math.random): AvatarPresetId`（注入随机源便于单测）。
- `net/rest.ts`：`AuthUser` 增加 `avatar?: string | null`；`register(phone, password, nickname, inviteCode?, avatar?)` 载荷携带 `avatar`（非空时）；新增 `updateProfile(patch: { avatar?: string }): Promise<RestResponse<null>>`（`PUT /users/me`，鉴权头）。
- `net/storage.ts`：`StoredSession.avatar`、`KEYS.avatar`、读写与 `clearSession` 删除。
- `stores/auth.ts`：`avatar` 状态；`signUp(phone, password, nickname, inviteCode?, avatar?, replayed = false)`（注意既有 `replayed` 位置后移，同步更新递归重放调用）；`changeAvatar(id)`。
- `components/AvatarPicker.vue`：新组件（见 D9）；样式只用 `$ftl-*` 令牌、px 单位（`ui-tokens.test.ts` 闸）。
- `components/PlayerChip.vue`：新增 `avatar?: string` prop；`.chip__avatar` 内叠加 `<image v-if="avatarSrc" class="chip__avatar-img" :src="avatarSrc" mode="aspectFill">`，首字保留在下层。
- `components/Seat.vue`：移除 `avatarMode` / `tableAsset('av/...')`；新增 `avatar?: string`；`avatarSrc = computed(() => avatarPresetSrc(props.avatar))`；根上 tone 类恒为 `ftl-avatar-tone-${avatarToneOf(name)}`；移除 `seat--identity` 分支样式；三处头像模板（对手 hero / 对手默认 / 我）保持 `.seat__avatar-img` 锚点不变。
- `components/table/mahjong/MahjongSeatChip.vue`：新增 `avatar?: string`；头像容器叠加图片层（容器裁圆）；保留首字兜底。
- `components/table/ddz/DdzBoard.vue`、`pdk/PdkBoard.vue`、`mahjong/MahjongBoard.vue`：新增 `seatAvatars: Record<number, string>`（默认 `{}`）prop；所有 `Seat`/`MahjongSeatChip` 传 `avatar`；DdzBoard 去掉 `avatarMode` 相关分支。
- `pages/table/table.vue`：计算座位头像表（`store.seatAvatars` 合并己座 `auth.avatar`）并传入三个 Board。
- `pages/login/login.vue`：注册态新增 `.login__field--avatar`（预览 + 「选择头像」按钮）与 `AvatarPicker`；默认随机预选；提交传 `avatar`。
- `pages/lobby/lobby.vue`：`PlayerChip` 传 `:avatar="auth.avatar"`；「我的」面板头部加身份行（头像+昵称）；`PLAYER_MENU` 追加 `{ id: 'avatar', label: '更换头像' }`（`openMenuItem` 特判打开选择器）；`AvatarPicker` + `auth.changeAvatar`（busy/note/关闭）。
- `pages/game/game.vue`：`PlayerChip` 传 `:avatar="auth.avatar"`（若该页有 auth store）。
- `stores/game.ts`：`seatAvatars: {} as Record<number, string>`；`applyRoomState` 对 `typeof p.avatar === 'string' && isAvatarPresetId(p.avatar)` 写入；`reset` 清空。
- 删除 `src/pages/table/static/av/Landlord.png`、`Farmer.png`（空目录一并移除）。

### 4.5 素材

- `scripts/gen-ui-avatars.mjs`：64 套矢量（8 色系 × 8 纹样），输出到 `apps/client/src/static/avatars/`；PNG 编码/量化/自写同 `gen-ui-icons.mjs` 套路；确定性。
- `apps/client/src/static/ASSETS.md`：登记 `static/avatars/`（64 张 / 实测体积 / 预算 / 生成脚本 / 溯源），更新 `table/av` 退场记录与总表。
- `scripts/verify-asset-paths.mjs`：增加头像清单腿（`AVATAR_PRESET_IDS` → 产物 `static/avatars/<id>.png` 必须存在）。

## 5. 测试判据

- protocol：`AVATAR_PRESET_IDS` 恰 64、唯一、`preset_01`…`preset_64` 首尾正确；`isAvatarPresetId` 正负对照（URL/大写/`preset_1`/`preset_00`/`preset_65`/非字符串）；`RoomPlayer` 校验接受合法 `avatar`、省略合法、非法值抛 `ProtocolError`；`user.nicknames.get` 响应类型/既有 RPC 测试更新。
- user-service：注册 DTO 合法/非法/缺省；注册落库带 `avatar`；`issue`/登录响应含 `avatar`；`getMe` 含 `avatar`；`updateProfile` 接受合法 ID、拒绝非法（DTO 层）；`findNicknamesByIds` 选列含 `avatar`；RPC 控制器返回 `avatar`（有值/空/脏值归一 `null`/缺用户）。
- room-service：`NicknameClient.getProfiles` 映射双字段、失败降级空 Map、旧响应无 `avatar` 容错；`RoomNicknamesService.ensureProfiles` 缓存昵称+头像、缺失回源一次、失败不写、空串语义；`buildRoomPlayers` 合法头像才输出、缺失/非法省略；房间删除 key 含 `avatarsKey`（如已有删除单测则同步）。
- client：
  - `avatar-presets.test.ts`：合法 ID → `/static/avatars/<id>.png`（生产带版本），非法/空 → `''`，`pickRandomAvatarId` 注入随机源；
  - `auth` store / storage：`applySession`/`hydrate` 持久化与恢复 `avatar`、老会话缺省 `''`、`clearLocalSession` 清空、`signUp` 传 `avatar`、`changeAvatar` 成功/失败（失败不改 store、带回 message）；
  - `rest`：`register` 载荷含/不含 `avatar`；`updateProfile` PUT 路径/方法/头；
  - `game` store：`applyRoomState` 写 `seatAvatars`（非法忽略）、`reset` 清空；
  - 组件：`Seat` 传合法 avatar 渲染 `.seat__avatar-img`（src 含 `avatars/preset_`）、缺省/非法回落首字且无 img、无角色图路径；`PlayerChip`/`MahjongSeatChip` 同理；`DdzBoard`/`PdkBoard`/`MahjongBoard`/`table.vue` 透传（含己座覆盖）；登录页注册态默认随机选中、可打开选择器改选、提交带 avatar；大厅「我的」含身份行与「更换头像」、选择后调 `changeAvatar`、失败留层显示 note；
  - 素材闸：`asset-budget.test.ts` 新增 `main/avatars` 预算、恰 64 张且与 `AVATAR_PRESET_IDS` 一一对应、128×128 RGBA8、无孤儿；更新预算表条数与 `table/av` 移除；
  - 更新受影响的既有测试：`seat-layout.test.ts`、`table-seat-geometry.test.ts`、`ddz2-board.test.ts` 等对 `avatarMode`/角色图的断言。
- 全量：`pnpm -C packages/protocol test`、`pnpm -C packages/user-service test`、
  `pnpm -C packages/room-service test`、`pnpm -C apps/client test`、
  `pnpm -C apps/client run lint`；构建 H5 后 `node scripts/verify-asset-paths.mjs`；
  需要时 `build:mp-weixin` + `node scripts/verify-mp-main-size.mjs` 复核主包体积。

## 6. 错误处理与边界

- 非法头像 ID（注册/更新）：DTO 校验 → `10001 BAD_PARAM`（TOAST）；客户端注册一般不可达（只能从选择器选）；
  更新路径弹层显示失败并保持原头像。
- 存量脏值（历史 `UpdateProfileDto` 可写入任意串）：读取侧一律经 `isAvatarPresetId` 归一（`getMe` 返回原值？
  **否**：`getMe`/登录响应也应归一，避免把脏值写给客户端——在 `users.service`/`auth.service` 输出前归一为 `null`）；
  room-service 再校验一次，客户端渲染再校验一次（三层防线）。
- RPC 失败 / 旧服务端缺字段：昵称与头像均降级省略；客户端回落首字。
- 图片加载失败 / ID 无对应文件：`<image>` 之下的首字+tone 兜底可见，不白屏。
- 房间内改头像：房间昵称/头像缓存有 TTL，已入房玩家看到的是入房时缓存值（与昵称同口径，房间生命周期内可接受；
  新开房/重新登录后更新）。
- 换设备/多端：头像随会话持久化，与昵称同一策略（另一端的修改在重新登录后才反映；不做开机 `/users/me` 拉取）。
- 老客户端兼容：`RoomPlayer.avatar`、`AuthResult.user.avatar` 均为新增可选字段；老客户端忽略；老客户端注册不传
  `avatar` 仍合法（落 `null`）。
- `avatar` 为空串的存储键：`saveSession` 写 `''`，`loadSession` `readString` 归一。

## 7. 风险

- **主包体积**：64 张头像进主包。预算上限 384 KiB（预计实测远低于此），需同时过 `asset-budget.test.ts`
  与 `verify-mp-main-size.mjs`；若超限，优先降低量化精度/简化色板，不私自抬预算（需用户裁决）。
- **既有测试面广**：`Seat` 改 props 会影响 `seat-layout`、`table-seat-geometry`、`ddz2-board`、棋盘布局类测试；
  实现时逐条核对，避免假绿（断言具体 src 含 `avatars/preset_` 而非仅存在）。
- **协议变更**：`user.nicknames.get` 响应条目加字段、`RoomPlayer` 加可选字段——同仓部署无版本错配；`validateOutbound`
  严格校验 `avatar` 值域，务必确认 room-service 所有构造 `RoomPlayer` 的路径都只写合法值（`buildRoomPlayers` 与
  `ws.gateway.ts` 相关路径）。
- **Redis key 生命周期**：`avatarsKey` 必须纳入房间删除清单，否则残留到 TTL。
- **视觉验收**：jsdom 不加载图片，64 张素材与弹层排版需真浏览器/H5 走查（截图）确认可辨识与无溢出。

## 8. 涉及文件

- protocol：`src/avatar.ts`(新)、`src/index.ts`、`src/views.ts`、`src/validate.ts`、`src/rpc.ts` 及对应测试。
- user-service：`src/users/users.dto.ts`、`src/users/users.service.ts`、`src/users/users.repository.ts`、
  `src/auth/auth.service.ts`、`src/rpc/user-nicknames.rpc.controller.ts` 及测试。
- room-service：`src/rooms/rooms.seats.ts`、`src/rooms/room-nicknames.service.ts`、`src/gateway/nickname.client.ts`、
  `src/gateway/message.router.ts`、可能 `src/gateway/ws.gateway.ts` 及测试。
- client：`src/game/avatar-presets.ts`(新)、`src/components/AvatarPicker.vue`(新)、`src/components/PlayerChip.vue`、
  `src/components/Seat.vue`、`src/components/table/mahjong/MahjongSeatChip.vue`、
  `src/components/table/{ddz/DdzBoard,pdk/PdkBoard,mahjong/MahjongBoard}.vue`、`src/pages/table/table.vue`、
  `src/pages/login/login.vue`、`src/pages/lobby/lobby.vue`、`src/pages/game/game.vue`、`src/stores/auth.ts`、
  `src/stores/game.ts`、`src/net/rest.ts`、`src/net/storage.ts`、`src/static/avatars/*.png`(新 64)、
  `src/static/ASSETS.md`、删除 `src/pages/table/static/av/{Landlord,Farmer}.png`。
- 脚本/闸：`scripts/gen-ui-avatars.mjs`(新)、`scripts/verify-asset-paths.mjs`、
  `apps/client/test/asset-budget.test.ts` 及客户端相关测试。

## 9. 审查记录

（待对抗审查后回填）
