# 四川麻将两变体完整平行配置：交接（2026-12-05）

> 设计：`docs/superpowers/specs/2026-12-05-mahjong-variant-config-design.md`
> 计划：`docs/superpowers/plans/2026-12-05-mahjong-variant-config.md`
> 规则真源：`docs/games/mahjong.md` §8
> 实现范围：`864c6b2f..76747847`（24 个提交，A1–E2；E3 为本文档提交）

## 状态

- **A1–A3 / B1–B5 / C1–C2 / D1–D2 / E1–E4 完成**；E4 本机全量全绿，全序权威轮 run
  **`47501364681`** **44/44 切片全绿、全序 `check-baselines full` 通过**。
- 分支 `dev`；自动化定向轮 run `47498414767` 三片全绿（slice-36 / slice-38 / slice-39）。
- **xlch 保持暗上线**：`game.mahjong.xlch.enabled=false`（迁移强制），等新 H5/APK 全量后由用户「开」。
- 未部署测试服、未推 master、未打 tag。

## 1. 已实现（按层）

| 层 | 内容 |
|---|---|
| 键面 protocol | `CONFIG_KEYS` 115→125：删旧 12 键，保留 `game.mahjong.enabled`，新增两变体 22 键；严格布尔/倍率/抽水/档位/规则解析 |
| config-service | 迁移 `1799000000000`；client-config 对称 `variants` + 顶层血战镜像；精确夹具 125 |
| room-service | config-cache 变体 getter；变体开关六点执法；匹配/建房/入座/好友房/开局/结算/机器人全链按 variant；指标 reason `xlch_off` / `xzdd_off` |
| game-service | 变体 rules 快照回归锁（生产代码零改动） |
| client | store `activeVariantConfig` / `variantPlayable` / `activeHasSessions` / `mahjongRulesByVariant`；大厅两卡门控、玩法页按变体、半成品 variants fail-safe |
| admin | 「四川麻将」组头总闸 + 血战/血流两个变体域（各三页签）；两套规则表单 `rulesKey`；计数/探针 |
| conformance | slice-36/38 键迁移；新 slice-39（spec §9.1 的 11 场景 + 真栈迁移升级夹具）；baselines 回填 |
| 文档 | `docs/games/mahjong.md` §8 新键面 + doc-sync 同步；本交接；偏差台账；spec 验证记录 |

## 2. 配置键面

- **总数 125**（admin 精确键集）；麻将域 23 键 = 域总闸 1 + 每变体 11 × 2。
- 域总闸：`game.mahjong.enabled`（两变体共用；缺键/非法 false）。
- 每变体 `<v>` ∈ `{xzdd, xlch}`：
  `game.mahjong.<v>.{enabled, freeRoomEnabled, goldRoomEnabled, friendRoomEnabled,
  freeBotFillEnabled, goldBotFillEnabled, entryMultiplier, rakePercent, sbrGoldEnabled, rules}`
  + `game.levels.mahjong.<v>`。
- 默认：`xzdd.enabled=true` / `xlch.enabled=false`；场次/补位默认 false；倍率 10；抽水 0；
  SBR false；rules = 成都默认；档位 = 默认四档（15/80/480/1200，台费 0）。
- **变体不在 `rules` 内**（`MahjongRulesConfig` 不新增 `variant`）；变体由房间/匹配维度
  （`RoomInfo.variant`、队列键、`session.variant`）决定。
- 旧 12 键（9 个共用字段 + `xlchEnabled` / `xlchEntryMultiplier` + `game.levels.mahjong`）
  迁移后删除；非麻将键面/读取路径不变。
- `/api/config` 顶层仍 23 键；`games.mahjong.variants = { xzdd, xlch }` 对称 7 字段；
  顶层 `games.mahjong.*` 镜像 xzdd。

## 3. 迁移 `1799000000000-MahjongVariantConfigSplit`

**up（4 条查询）**：

1. 读旧 12 键（value/version）；
2. 读全表 `MAX(version)`（至少 1）；
3. 一条多值 `INSERT IGNORE` 写 22 新键：两变体复制旧共用值；`xzdd.enabled=true`、
   `xlch.enabled=false`（**强制暗上线，不继承旧 `xlchEnabled`**）；
   `xlch.entryMultiplier = 旧 xlchEntryMultiplier ?? 旧共用倍率 ?? 10`；
   新键 version = max(globalMax, 源行 version)；
4. `DELETE` 旧 12 键（保留域总闸 `game.mahjong.enabled`）。

**down（4 条查询）**：

1. 读 22 新键；
2. 读全表 `MAX(version)`；
3. 一条 `INSERT ... ON DUPLICATE KEY UPDATE` 回填旧 12 键：9 个共用字段与 `game.levels.mahjong`
   取 `xzdd.*`；`game.mahjong.xlchEnabled` 取 `xlch.enabled`、`game.mahjong.xlchEntryMultiplier`
   取 `xlch.entryMultiplier`；version = globalMax+1；
4. `DELETE` 22 新键。

- 写法照 `1796600000000-SplitGameConfig`：`normalizeDbJson`（mysql2 的 JSON 字符串形态）、
  `INSERT IGNORE` 幂等（不覆盖运营已写入的新键）、不 publish `config:changed`
  （发布流程重启/排空缓存）。
- down 不保证两变体已分叉后的历史值可恢复（用户裁决不做生产回滚兼容；down 保留供本机/测试服）。
- 真栈升级夹具（slice-39 ⑩）：seed 旧键非默认值（rules 以 JSON **字符串**形态入库）→
  删 22 新键与 `migrations_config` 对应行 → 重启 config-service → 逐值/version 断言 →
  反向 SQL down → 整表 `mysqldump` 恢复并逐键自证。

## 4. 后台 IA

- 配置中心 → 玩法 →「四川麻将」组头：域总闸 `game.mahjong.enabled`（`groupHeaderKeys`）。
- 两个变体子节点：`mahjong-xzdd`（血战到底）/ `mahjong-xlch`（血流成河），各 3 页签：
  - **玩法规则**：`game.levels.mahjong.<v>` + `game.mahjong.<v>.rules`
    （规则表单 `buildMahjongRulesEditor(body, ctx, rulesKey)`，卡内 PUT 全部用显式 `rulesKey`）；
  - **场次开关**：free / gold / friend / freeBotFill / goldBotFill（5 键）；
  - **金币场经济**：entryMultiplier / rakePercent / sbrGoldEnabled（3 键）。
- 导航叶 `nav-cfg-mahjong-xzdd-btn` / `nav-cfg-mahjong-xlch-btn`；组标题行显示总闸状态；
  旧单麻将叶删除；计数/搜索/未分组/最后玩法提示按新键面。
- 门禁：`verify-admin-static` **741 checks**；`admin-mahjong-rules-form-probe` **123 ✓**
  （两变体 `lastPut.key` + 另一变体快照不变的负对照）；`admin-config-tabs-probe` 全绿。

## 5. 客户端与旧客户端镜像

- 新客户端：麻将读 `games.mahjong.variants[activeVariant]`；
  `variantPlayable = enabled ∧ 至少一个场次`；`activeLevels` / `activeFreeRoomEnabled` /
  `activeGoldRoomEnabled` / `activeFriendRoomEnabled` / `activeEntryMultiplier` /
  `goldThreshold` / `selectedLevelName` 全部从 active variant 派生；
  `activeHasSessions` 是玩法页「开始游戏」的唯一门控。
- 规则视图：`mahjongRulesByVariant`；`refreshMahjongRules(variant)` 的 in-flight 以 variant 为键。
- 旧客户端：顶层 `games.mahjong.*` = xzdd 镜像（`enabled = 总闸 && xzdd.enabled`），只能进血战。
- **xlch 必须保持 false 直到新 H5/APK 全量**：旧 H5 看不到 xlch 卡，不会用血战档位误入血流。
- 新客户端连旧服务端：无 `variants.xzdd` ⇒ 逐字段回落顶层；无/半成品 `variants.xlch`
  ⇒ 不可玩、不渲染空卡。

## 6. 发布顺序

1. 服务端镜像（config-service / room-service / game-service / currency / gateway）+ 迁移 `1799000000000`。
2. **重启/排空配置缓存**（config-service 启动跑迁移；room-service 60s 安全网；建议全量重启）。
3. 冒烟：`GET /api/admin/config` 125 键；`GET /api/config` 23 顶层键 + 两变体 `variants` +
   顶层血战镜像（无 `game.mahjong.*` 内部键泄漏）；xzdd 开局；xlch 卡隐藏 / 12012。
4. 新 H5 全量（旧 H5 走血战镜像）。
5. 新 APK 全量。
6. `xlch.enabled` **保持 false**；开闸另按既有流程等用户明确「开」。
7. 回滚：当前未正式部署，用户裁决不考虑生产回滚；down 迁移保留供本机/测试服使用。

## 7. 测试证据

### 定向轮（真栈 CI）

- run **`47498414767`**（`workflow_dispatch`，ref `dev`，head `95cc68f9`，
  `only=slice-39-mahjong-parallel-config,slice-36-mahjong,slice-38-mahjong-xlch`）：
  **slice-36 = 78**（14.7s）、**slice-38 = 190**（112.3s）、**slice-39 = 218**（261.4s），
  三片 exit 0、零跳过。
- 基线（只上调）：`full["slice-36-mahjong"]=78`、`full["slice-38-mahjong-xlch"]=181`（实测 190）、
  `full["slice-39-mahjong-parallel-config"]=218`；`check-baselines --self-test` 4/4。
- 前序定向轮 `47492670433`（E1）：slice-36 78 / slice-38 181。

### 本机门禁（各包最后一次改动提交点）

| 包 | 读数 |
|---|---|
| protocol | 382 tests；lint 0 |
| config-service | 505 tests（27 文件）；lint / build 0 |
| room-service | 1177 tests（67 文件）；lint（tsc ×2）/ build 0 |
| game-service | 302 tests；lint 0 |
| client | 2138 passed + 2 skipped；vue-tsc 0；build:h5 0 |
| admin | verify-admin 741 checks；verify-admin-mahjong-rules 123 ✓；tabs probe 全绿 |
| conformance | 54 tests；build / lint 0；`run --list` 含 slice-39 |
| shared（E3） | `pnpm -C packages/shared test` / `run lint` 见 E3 报告 |

- **E4 本机全量已跑**：`turbo run test lint --force --concurrency=1` **45/45 tasks（0 cached）**
  全绿 = 15 包 **7481 tests passed + 2 skipped**；`verify:admin` 741、`verify:admin-mahjong-rules`
  123 ✓、`build:h5` 0、`check-baselines --self-test` 4/4；全序权威轮 run `47501364681`
  44/44 全绿（见 §9）。

## 8. 已知问题 / 未闭合项

1. ~~**既有产品缺陷（slice-39 暴露，未在本片修）**：`sbr_gold_off` 是 retryable……~~
   **已裁决并修复（2026-12-06，用户裁决 A）**：`rooms.start.ts` 对 `sbr_gold_off` 传
   `fatal:true`（与变体关闸同形：一次终局取消 + 10007「已取消」+ 清票 + 归池）；
   `rooms-start-mahjong` 新契约用例 + slice-39 ⑥（文案已取消 / 队列与 `match:meta` 归零 /
   无 `room.matched`）已更新。原缺陷与裁决背景见偏差台账「麻将两变体完整平行配置片」。
2. **xlch 暗上线**：`game.mahjong.xlch.enabled=false`；旧客户端顶层只有 xzdd 镜像，xlch 卡不渲染；
   开闸必须等新 H5/APK 全量。
3. **xlch 缺 `rakePercent` 默认 0**（不回退 xzdd）；迁移复制两套 rake 键，开闸前两键都在位。
4. **新指标序列** `game_start_failures_total{reason="xzdd_off"}`：外部面板按 reason 枚举展示时
   需加一档（`xlch_off` 序列不变）。
5. **迁移夹具兜底**只恢复 `platform_config`（整表 dump），不恢复 `migrations_config`；当前安全，
   因为 up 是 `INSERT IGNORE` 幂等，且恢复后的键面即新键面，重跑迁移是空操作。
6. **测试基建副作用（不还原）**：slice-39 金币局注入约 80 万、robot-pool 注资约 20 万；
   属测试基建，不影响后续夹具。
7. 客户端 `repairSelectedBaseScore` 配置到达后自动预选第一档（既有行为，未改）；
   手输另一变体房号由服务端 12012 权威拒绝（好友房列表按 active variant 过滤）。
8. slice-39 的「同型结算不同」以 xlch `fanBase=0` 为结构性判别基线（E2 已登记口径）；
   金币局含概率性重开（最多 4 次，全零胡 = 硬失败，不跳过）。

## 9. 最终权威轮（E4，2026-12-05 完成）

- [x] 本机全量（`--force` 零缓存）：`turbo run test lint --force --concurrency=1` **45/45 tasks
      全绿**（15 包 7481 tests passed + 2 skipped）；`verify:admin` **741 checks**；
      `verify:admin-mahjong-rules` **123 ✓**；`build:h5` **exit 0**；
      `check-baselines --self-test` **4/4**。
- [x] 全序权威轮 run **`47501364681`**（`workflow_dispatch`，ref `dev`，head `14cdf454`，
      **`only` 留空**）：**44/44 切片 exit 0 且 ≥ 基线**，
      `=== [baseline] full 全部 ≥ 下限（44 个切片）===`；slice-36 = **78**、
      slice-38 = **199**、slice-39 = **218**（floor 78/181/218，均未下调）。总时长约 51 分钟
      （build ≈ 3m46s / 44 片 ≈ 46m23s，job 60 分钟上限内）。
- [ ] 测试服部署未执行（E4 范围明确不部署；xlch 保持 `enabled=false`，等用户明确「开」）。
- [x] 最终读数已回填本文件与 spec §16。

## 10. 最终 whole-branch 审查（2026-12-05）

- **结论**：Ready to merge **YES（带条件）**；无新增 Critical/Important 代码缺陷。
- **唯一 Important（产品裁决，非本片引入）**：`sbr_gold_off` retryable ⇒ 永久不可开局配置下
  无限 10007 重试 + 孤儿 waiting 房（base 已存在，本片未回归）。**已裁决（2026-12-06，选项 A）
  并修复**：`fatal:true` 一次终局取消 + 清票；slice-39 ⑥ 已同步。原「打开任何变体的 SBR 金币场
  或开 xlch 前必须裁决」的前置已解除。
- **部署条件（硬）**：迁移 `1799000000000` 会删除旧 12 键；必须**全服务一起升级**
  （config-service+迁移、room-service、game-service、currency、gateway），随后重启/排空配置缓存；
  `xlch.enabled` 保持 false，直到新 H5 + 新 APK 全量。
- **Minor/已登记可延后**：slice-39 ⑪ 3 条不可失败断言（floor 220 含 3 条非判别项）；slice-36
  `snapshotBool` 缺键 cast；迁移夹具兜底不恢复 `migrations_config`；config-service 源码里
  「115」注释；handoff/spec 的 E3 提交范围 base 差一/§16 E1–E3 措辞；后台组标题「关」态与
  DOM 顺序探针较浅；game-page 金币门槛测试未绑定页面；`repairSelectedBaseScore` 空选自动第一档；
  `xzdd_off` 指标需外部面板加桶；xlch 缺 rake 默认 0（迁移已种）。

## 11. 2026-12-06 后续修复：`sbr_gold_off` fatal（裁决 A）

- 实现：[rooms.start.ts](packages/room-service/src/rooms/rooms.start.ts) 对 `sbr_gold_off`
  传 `fatal:true`（与变体关闸同形）；[rooms-start-mahjong.test.ts](packages/room-service/test/rooms-start-mahjong.test.ts)
  新契约用例先红后绿。
- 本地：room-service **1177/1177**（67 文件）+ lint/build 0；conformance **54/54** + build/lint 0。
- 定向真栈轮 run **`47544569879`**（ref `dev`，head `81faf342`，
  `only=slice-39-mahjong-parallel-config,slice-36-mahjong,slice-38-mahjong-xlch`）：
  slice-36 = **78**、slice-38 = **181**、slice-39 = **220**（floor 218 → **220**，只上调），
  三片 exit 0、12m36s。
- 提交：`51be692a`（fix）/ `81faf342`（docs）/ 基线回填提交；dev 已推送。
- 测试服仍为 `dev-1f6e571`（本修复未部署）；如要上测试服再走一次部署/验证并等用户确认。
