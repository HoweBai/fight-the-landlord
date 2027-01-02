# 预置头像换人物插画（DiceBear Avataaars）+ 机器人随机头像

- 日期：2026-12-30
- 状态：设计/计划（v1，待对抗审查）
- 基线：`dev` @ `90bcf07b`（头像首片已上线测试服）
- 关联：`docs/superpowers/specs/2026-12-29-avatar-presets-design.md`

## 1. 背景与需求

1. 用户要求 64 张预置头像改为**人物头像**而非几何符号；已选定 DiceBear `avataaars` 风格候选联系表
   `sheet-c`（种子 `candc_01`…`candc_64`，男女 4:1：51 男 / 13 女，黑/深棕发、浅/自然肤色、
   无配饰/胡子/衣服图案、无文字），用户确认「就这些」。
2. 对局有机器人的玩法，机器人也需要**随机一个头像**（而非无头像回落首字）。

## 2. 范围

做：
- 用 `candc_01..64` 生成 64 张 128×128 RGBA8 PNG 替换 `apps/client/src/static/avatars/preset_01..64.png`；
  量化压缩（RGB 步长 8 / alpha 步长 16，实测约 142 KiB，预算 384 KiB 不变）。
- `scripts/gen-ui-avatars.mjs` 改为 DiceBear 生成管线（固定 seed/参数，联网生成后量化写盘 + 写清单）。
- 许可证登记：`THIRD-PARTY-NOTICES.md` + `ASSETS.md` 记录 Avataaars（Pablo Stanley，免费个人+商用）
  经 DiceBear 9.x 使用。
- room-service：机器人开局分配时（`ensureBotDisplayNames`，在 `fillBots` 之后、开局前）同步为机器人
  写入随机预置头像到 `room:{code}:avatars`（field = bot displayId，与昵称同一把锁/同一失败降级
  fail-open），经既有 `ensureProfiles` 缓存读取 + `buildRoomPlayers` 下发，**客户端零改动**。
  - 纯函数 `assignBotAvatars(roomCode, robots, taken)`：确定性起点
    `fnv1a32(`${roomCode}:${displayId}:${seat}:avatar`) % AVATAR_PRESET_IDS.length`，房间内线性探测避撞；
    兼容旧房间（已有昵称无头像→补头像）与脏缓存（非法值视为缺失并覆盖）。

不做：
- 不改协议/客户端/素材数量与预算；不改昵称池/昵称分配规则；不做机器人头像持久化跨房（随房间 Hash TTL）。
- 不改人类头像逻辑与界面。

## 3. 决策

| # | 决策 | 结论 |
|---|---|---|
| D1 | 素材来源与许可 | DiceBear `avataaars`（seed `candc_01..64`→`preset_01..64`），入库 PNG 经量化压缩；许可按 Upstream LICENSE：Design Pablo Stanley / Avataaars（Free for personal and commercial use），DiceBear code MIT；在 `THIRD-PARTY-NOTICES.md` 登记。 |
| D2 | 生成脚本 | `scripts/gen-ui-avatars.mjs` 保存固定 params（见联系表 config-c），从 `api.dicebear.com/9.4.3/avataaars/png`（**锁定精确版本**）拉取、带超时/重试，全部 64 张拉取并量化成功后再原子替换写入 PNG + `avatar-presets.json`；联网仅用于人工再生，不入构建/测试路径。 |
| D3 | 机器人头像存储与下发 | 写入既有 `room:{code}:avatars` Hash（key 已随房删除/过期）；`RoomNicknamesService.ensureProfiles` 已返回缓存中全部合法头像（含机器人 displayId）⇒ 只需写入，无需改读路径/协议/客户端。 |
| D4 | 分配时机与失败语义 | 在 `ensureBotDisplayNames`（bot-names.ts，唯一房间级落盘点，位于 `fillBots` 后、开局前）同锁内同时分配昵称与头像；HSETNX 昵称不变，头像用 HSET（可覆盖脏值）；分配/写失败只 warn，绝不阻塞开局；写成功补两 Hash TTL。 |
| D5 | 房间内是否可重复 | 机器人之间 + 已缓存头像（`room:{code}:avatars` 里已有合法值，含人类/机器人）尽量不同头像（线性探测避撞，超过 64 个才允许重复——实际最多几座）；未回源的人类头像不参与避撞（机器人分配早于 join 回源，允许极小概率与未缓存人类撞头像）；同房间重试确定性稳定；换房间重新随机。 |
| D7 | 头像 Hash 读失败 | `hgetall(avatarsKey)` 失败时**跳过头像写入**（HSET 无 NX 保护，盲写会覆盖既有合法头像）；昵称仍走 HSETNX 照常写入；两者各自独立 fail-open。 |
| D6 | 测试 | bot-names 单测（分配/确定性/避撞/兼容旧房无头像/脏值覆盖/TTL/锁占用）；message.router 真 RoomNicknamesService 下机器人头像随 `room.join` 下发；asset-budget 仍过（128×128 RGBA8、64 张、三方一致、总字节 ≤380 KiB）；conformance slice-07 补机器人头像断言（仅静态检查，真栈需部署后跑）。 |

## 4. 涉及文件

- 素材/脚本/文档：`apps/client/src/static/avatars/preset_01..64.png`、`scripts/gen-ui-avatars.mjs`、
  `apps/client/src/static/ASSETS.md`、`THIRD-PARTY-NOTICES.md`（`avatar-presets.json` 预期不变）。
- room-service：`src/rooms/bot-names.ts`、`test/bot-names.test.ts`、`test/message.router.test.ts`。
- conformance：`tools/conformance/src/slices/slice-07-match-join.ts`。

## 5. 对抗审查与修复（2026-12-30，独立 reviewer）

- 阻断：无。
- 高-1（已修）：机器人头像 Hash `hgetall` 失败时盲写 HSET 会覆盖既有合法头像并丢失避撞 → 增加 `avatarsReadOk`，读失败仅写昵称、跳过头像写入；昵称/头像各自独立 fail-open try/catch；补测试（读头像失败保留既有头像 + 昵称照写；全部合法不调 hset；脏值覆盖后 TTL）。
- 高-2（已修）：生成脚本版本浮动/无超时/中途失败新旧混装 → 固定 API 主版本 `9.x` + 内嵌 64 张上游原始 PNG SHA-256 校验（漂移即拒绝，`--allow-upstream-change` 可显式放行）；fetch 20s 超时 + 429/5xx/网络错误重试（尊重 Retry-After）；全部 64 张抓取+量化成功后再写临时文件并原子改名落盘，清单最后写。
- 低（已顺带处置）：conformance 改用 `isAvatarPresetId` 并按机器人席位断言合法且互不相同；`RoomProfiles.avatars` 注释与 `room-nicknames.service.test.ts` 补缓存命中机器人头像用例；spec D5 明确避撞仅覆盖机器人之间 + 已缓存头像；`THIRD-PARTY-NOTICES.md` 标题/链接与 `ASSETS.md` 授权口径修正。
- 低（登记未修）：`rooms.start.test.ts` 未加头像接线断言（由 bot-names + message.router 真服务用例覆盖）；昵称 hsetnx 异常与头像写入已拆独立 try，写失败 hash 不续 TTL（各自仅成功写入的 Hash 续期）。
