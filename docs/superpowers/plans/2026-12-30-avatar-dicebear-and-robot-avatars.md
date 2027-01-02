# 预置头像换人物插画（DiceBear）+ 机器人随机头像 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans or subagent-driven-development.

**Goal:** 64 张预置头像换成选定的 DiceBear 人物头像；有机器人的对局中机器人也带随机预置头像。
**Architecture:** PNG 直接替换（契约/客户端不变）；机器人头像在房间开局前由 bot-names 落盘到既有 `room:{code}:avatars` Hash，沿用既有缓存与下发链路。
**Spec:** `docs/superpowers/specs/2026-12-30-avatar-dicebear-and-robot-avatars-design.md`

## Global Constraints

- 提交信息末尾 `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`；一任务一提交；TDD 红→绿。
- 素材 128×128 RGBA8，总量 ≤380 KiB（预算 384 KiB 不抬）；`avatar-presets.json` 与 protocol ID 双向一致。
- 机器人分配全链路 fail-open（任何 Redis 异常只 warn，不阻塞开局）；不改 `RoomPlayer` 协议/客户端。
- 改 protocol 无需重建（仅读取 `AVATAR_PRESET_IDS`）。

---

### Task 1: 素材替换 + 生成脚本 + 许可登记

**Files:**
- Modify: `scripts/gen-ui-avatars.mjs`、`apps/client/src/static/avatars/preset_01..64.png`、`apps/client/src/static/ASSETS.md`、`THIRD-PARTY-NOTICES.md`

- [ ] Step 1: 重写 `scripts/gen-ui-avatars.mjs`：固定 `PARAMS`/seeds（`candc_01..64` 映射 `preset_01..64`，取自 `.superpowers/avatar-preview/config-c.json`），拉取 DiceBear `9.x/avataaars/png?seed=…&size=128&…`（失败重试），用 `@napi-rs/canvas` 载入→通道量化（RGB 8 / alpha 16）→自写 PNG 编码写入 `static/avatars/<id>.png`，并写 `src/game/avatar-presets.json`（与原格式一致）。
- [ ] Step 2: 运行 `node scripts/gen-ui-avatars.mjs`，确认 64 张 IHDR 128×128 RGBA8、总字节 ≤380 KiB（预计 ~142 KiB）、清单不变。
- [ ] Step 3: 更新 `ASSETS.md`（来源 DiceBear/Avataaars、seed 与参数、量化、实测体积、许可）与 `THIRD-PARTY-NOTICES.md` 新增头像素材条目（Avataaars by Pablo Stanley，经 DiceBear 9.x；Free for personal and commercial use + 链接）。跑 `corepack pnpm -C apps/client test -- asset-budget.test.ts` 必须绿。
- [ ] Step 4: Commit `feat(client): 预置头像换 DiceBear 人物插画（64 张，含许可登记）`。

### Task 2: 机器人随机头像（room-service）

**Files:**
- Modify: `packages/room-service/src/rooms/bot-names.ts`、`test/bot-names.test.ts`、`test/message.router.test.ts`
- Modify（conformance 断言，静态检查）: `tools/conformance/src/slices/slice-07-match-join.ts`

**Interfaces:**
- `assignBotAvatars(roomCode: string, robots: ReadonlyArray<{ seat: number; displayId: string }>, taken?: Iterable<AvatarPresetId>): Array<{ displayId: string; avatar: AvatarPresetId }>`（纯函数，确定性、按 seat/displayId 排序、线性探测避撞）。
- `ensureBotDisplayNames` 扩展为同时保证昵称与头像（保留导出名与签名）：读 `nicknamesKey` 与 `avatarsKey`；缺失昵称的机器人照旧 HSETNX 写昵称；缺失/非法头像的机器人用 `assignBotAvatars` + `HSET` 写 `avatarsKey`；锁内执行；写成功补两 Hash `EXPIRE ROOM_TTL_SECONDS`；全程 fail-open。

- [ ] Step 1 (RED): `bot-names.test.ts` 新增用例：
  - 分配后 `avatarsKey(ROOM1)` 为每个机器人写入合法 preset_XX；确定性（重跑同结果）；
  - 同房间多机器人头像互不相同；已有缓存头像（taken）被避开；
  - 旧房仅昵称无头像 ⇒ 补写头像；头像脏值（`'http://x'`）⇒ 被合法值覆盖；已有合法头像不重复改写；
  - 写头像后 `ttl(avatarsKey)` = `ROOM_TTL_SECONDS`；锁占用/Redis 异常仍不抛（fail-open）。
  - `message.router.test.ts` 真 `RoomNicknamesService` 用例：`avatarsKey` 含机器人 displayId 头像 ⇒ `room.join` ack 对应座位带该 `avatar`（与人类头像同路径）。
- [ ] Step 2 (RED 运行): `corepack pnpm -C packages/room-service test -- bot-names.test.ts message.router.test.ts` 预期失败。
- [ ] Step 3 (GREEN): 实现 `assignBotAvatars` 与 `ensureBotDisplayNames` 扩展（imports：`AVATAR_PRESET_IDS/isAvatarPresetId` from protocol，`avatarsKey` from rooms.seats）。
- [ ] Step 4 (GREEN 运行): `corepack pnpm -C packages/room-service test && corepack pnpm -C packages/room-service lint` 全绿。
- [ ] Step 5: conformance `slice-07-match-join.ts` 补机器人头像断言（补位房 2 机器人：每个 `RoomPlayer` 的 `avatar` 若存在须为合法 preset；且至少有 2 个座位带头像），`corepack pnpm -C tools/conformance lint` 通过。
- [ ] Step 6: Commit `feat(room-service): 机器人在开局时分配随机预置头像`。

### Task 3: 全量验证

- [ ] `corepack pnpm -C packages/protocol build`；`corepack pnpm -C packages/room-service test && lint`；`corepack pnpm -C apps/client test -- asset-budget.test.ts`；`corepack pnpm -C apps/client lint`；`corepack pnpm --filter @fight-the-landlord/client build:h5 && node scripts/verify-asset-paths.mjs`；`corepack pnpm -C tools/conformance lint`。
- [ ] 终审（独立 reviewer 或按小切片自审）后提交必要修复，报告结果。
