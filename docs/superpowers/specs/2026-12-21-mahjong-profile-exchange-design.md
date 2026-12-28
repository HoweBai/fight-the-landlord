# 麻将通用 profile 选项层与换三张大厅选项（实现切片 A/B）

- 日期：2026-12-21
- 状态：实现版（基于本次会话三轮独立对抗审查结论，按可交付切片收敛；C 单入口聚合留后续片）
- 关联：`docs/superpowers/plans/2026-12-21-mahjong-profile-exchange.md`
- 基线：`dev` @ `695c7b7`（工作区既有 `AGENTS.md` 未提交修改不触碰）

## 1. 目标与已确认口径

- 玩家侧：成都麻将 4 变体（`xzdd` / `xlch` / `xzdd_hz` / `xlch_hz`）的**同一玩法卡内**可选择「换三张 开/关」。
- 后台：可按变体配置「大厅可选换三张」（默认关，暗上线）；不改变配置键默认值/后端契约的其它语义。
- 方向：通用 profile 模型（`profileId` = 不可变注册定义：baseVariant + options），服务端权威生成规则；长期单入口聚合共用该底座。
- 当前项目尚未正式使用：旧客户端/旧票兼容不作为契约；但本实现保留既有 `variant` 字段作为 **base profile 标识**（base profileId = 变体名），以复用现有配置/结算/牌型校验链路——这是实现编码选择，不是对外旧客户端兼容承诺。

## 2. 范围

### 2.1 做（本片）

- `packages/protocol`：
  - 新增不可变 profile 注册表 `mahjong/profile.ts`：
    - base profiles：id = `xzdd`/`xlch`/`xzdd_hz`/`xlch_hz`/`tdh`/`sx`，options `{}`，继承基础规则；
    - option profiles：成都四变体各 `_exchange_on` / `_exchange_off`，options `{ exchangeThree: true/false }`；
    - `resolveMahjongProfileRules(rules, profile)`：option profile 覆盖 `exchangeThreeEnabled`，base profile 原样返回。
  - 新配置键（4 个简单布尔，默认 false）：
    `game.mahjong.<v>.exchangeThreeSelectable`（`v` = xzdd/xlch/xzdd_hz/xlch_hz）；严格 boolean 解析。
  - 协议新增可选 `profileId` 字段：`room.match` / `room.join` / `room.matched` / `room.state_update` / `RoomInfo` / REST 建房·入房 DTO；麻将载荷可带，非麻将带 ⇒ 10001；校验 shape（profile 注册表解析在服务层）。
  - `ClientGameVariantConfig` 增加可选 `exchangeThreeSelectable?: boolean`。
- `packages/config-service`：
  - 新迁移 + 种子 4 键默认 `false`；
  - `/api/admin/config` 全量键含新键；`/api/config` 各变体下发 `exchangeThreeSelectable`（缺键/坏值按 false fail-safe）。
- `packages/room-service`：
  - profile 解析辅助（由 `profileId` 或变体得到 profile；option profile 必须对应 `exchangeThreeSelectable=true`；base profile 允许）；
  - 匹配队列：option profile 使用带 profileId 的新队列键形状（`match:queue:<mode>:mahjong:p:<profileId>:<playerCount>:<baseScore>:<region>`，优先于旧 6/5/3 段解析）；base profile 走现有键形状；票 meta 记录 profileId；取消/扫描按冻结键；
  - 房间：`RoomMeta.profileId`（option profile 落盘；base 省略保持现有形状）、`RoomInfo.profileId`（仅 option profile 出站）；建房/进房/匹配成房按 profile 相等校验；`rooms.start` 用 profile 解析规则并覆盖 `exchangeThreeEnabled`（option profile 校验 selectable 仍开）；关闸/关选项拒绝与现有变体闸同语义；
  - WS/REST `room.match`/`room.join` 透传 `profileId`；匹配/入房校验 profile 与 baseVariant 一致。
- `packages/game-service`：无需改核心（session 已按 `rules.exchangeThreeEnabled` 决定是否进入 exchange 阶段）；记录规则快照已含有效 `exchangeThreeEnabled`。
- `apps/client`：
  - `ClientGameVariantConfig` 归一化 `exchangeThreeSelectable`；
  - 大厅成都四变体卡内展示「换三张：开/关」选择（仅 selectable=true）；默认值取该变体规则视图 `exchangeThreeEnabled`；选中值存 store 并按变体记忆；
  - 规则弹层按当前选中选项展示（覆盖 `exchangeThreeEnabled`）；
  - `game.vue` 匹配/建房/入房/再来一局按选择携带 `profileId`（仅 option profile 发送；base 保持既有无 profileId 形状）；房间列表/入房按 room.profileId（缺省按 base）与选择匹配；房间标签显示换三张状态；
  - 排队/匹配状态下禁止或取消切换选项（lobby 只在未开始匹配时可改；store 失效回落）。
- `admin`：
  - 4 个新键进入 `CONFIG_IA`（各变体规则页签）、`CONFIG_CONTROLS`（简单 bool 行）、`CONFIG_NOTES`；`verify-admin-static` 机械计数同步（170→174、154→158、137→141 及 notes）。
- 文档：`docs/games/mahjong.md` §8 更新键数 170→174、换三张大厅选项说明；`doc-sync` 同步；`deviation-ledger` 登记本片实现边界。

### 2.2 不做（YAGNI/后续片）

- 不实现「成都麻将单入口」聚合 UI（切片 C 后续）。
- 不引入后台结构化 profile 策略 JSON（本片用 4 个 per-variant 简单布尔保持 admin 简单行/校验一致；后续 C 可升格为 profile 策略键）。
- 不改红中两变体暗上线默认/门禁；`exchangeThreeSelectable` 默认 false，hz 仍由既有变体/场次/门禁控制。
- 不把 `variant` 从全部 wire/内部彻底删除（base profile 标识复用；option profile 以 profileId 区分）。
- 不改 PDK/DDZ 与规则表单行为；不改支付/结算/战绩其它字段；不提交既有 `AGENTS.md`。

## 3. 决策表

| # | 决策 | 结论 |
|---|---|---|
| D1 | Profile 注册表 | 代码内不可变（id/version/baseVariant/options/option 标志）；base profile id = 现有变体名（继承规则）；option profile = 成都四变体 `_exchange_on`/`_exchange_off`；profileId 校验 `[a-z][a-z0-9_]{1,48}`。 |
| D2 | 规则生成 | `resolveMahjongProfileRules` 复制规则对象并覆盖 `exchangeThreeEnabled`（option profile）；base profile 原样；仍走 `assertMahjongRulesVariant`。 |
| D3 | 后台配置 | 4 个 per-variant `game.mahjong.<v>.exchangeThreeSelectable`（严格 boolean，默认 false）；admin 行与 static 计数同步；不改已有 `exchangeThreeEnabled` 默认（仍作 base profile/选项默认值）。 |
| D4 | wire profileId | 可选字段；仅麻将合法；option profile 必须带且须与变体一致；base profile 可省略（base id = variant）；outbound 仅在 option profile 时带 `profileId`，避免膨胀既有 base 形状。 |
| D5 | 队列 | option profile 新键形状 `match:queue:<mode>:mahjong:p:<profileId>:<playerCount>:<baseScore>:<region>`（优先解析）；base 保持现有 5/6 段；`match:meta` 冻结 `profileId`/`queueKey`；cancel 用冻结键。 |
| D6 | 房间/规则 | `RoomMeta.profileId` 可选项；option profile 落盘；`rooms.start` 按 profile 覆盖规则；join 校验 room profile 与请求 profile 相等（缺省=base）；selectable=false 时拒绝新匹配/建房/入房/开局（in-flight 由现有变体关闸/终局语义处理）。 |
| D7 | 客户端 | 大厅四卡内选择；store `exchangeThreeChoice` 按变体；默认规则视图值；规则弹层覆盖显示；`game.vue` 发送 option profileId；房间列表/标签按 profile；切换选项仅在非匹配态。 |
| D8 | 暗上线/门禁 | 4 新键默认 false；hz 仍默认关闭/门禁；开启某变体 selectable=true 后大厅才显示选项；option profile 不可绕开变体开关/场次/档位。 |
| D9 | 测试/门禁 | 新键计数、protocol parser、profile 注册表/规则覆盖、config-service migration/client config、room queue/profile/start/join、client lobby/game/rules、admin static 更新；全量相关包测试通过。 |

## 4. 测试判据（DoD）

1. protocol：profile 注册表/规则覆盖/新键解析/消息校验测试通过；`packages/protocol` test+lint。
2. config-service：迁移/种子 4 键、admin config 174 键、client config 变体含 `exchangeThreeSelectable` 且缺省 false/坏值 false；test+lint。
3. room-service：option profile 队列键匹配/解析/取消、匹配/建房/入房 profile 一致、`rooms.start` 规则覆盖（开/关换三张）、selectable=false 拒绝、base 行为回归；test+lint。
4. game-service：记录/会话按 rules.exchangeThreeEnabled 工作回归；test+lint。
5. client：大厅选项显示/选择/持久/默认；规则弹层覆盖；匹配/建房/入房携带 profileId；房间过滤/标签；test+lint（既有环境 app-endpoint `.mjs` 失败区分）。
6. admin：`verify-admin-static` + `admin-config-tabs-probe` + 规则表单探针通过（计数/新行/搜索）。
7. shared：`npm -C packages/shared test`（doc-sync 含 174 键更新）+ lint。
8. 工作区仅剩既有 `AGENTS.md` 修改；提交均带规定 attribution。

## 5. 风险与边界

- 本片以 base profile 复用 variant 字段，不是彻底 wire 迁移；后续切片 C 再做单入口/强制 profileId/结构化策略与全量客户端 profile 化。
- option profile 的规则覆盖只作用于换三张开关；其它规则仍按变体配置在开局时读取（现有语义），房间冻结 profileId 防止选项漂移。
- 已有 `rules.exchangeThreeEnabled` 仍作为 base profile/大厅选项默认值；admin 说明需避免误解（选择 option profile 时由选项覆盖）。
- 红中两变体 `exchangeable` 与换三张的关系不变：option on 时仍受 `hz.hongzhong.exchangeable` 约束。
- 新增 4 键需同步机械闸/迁移/文档，已列入 D9。

## 6. 审查记录

- 设计/计划方案已在本会话前序完成三轮独立 subagent 对抗审查（见交付记录与 `deviation-ledger`）；本片按可交付范围收敛并登记以下实现偏差：
  1. 后台策略采用 4 个 per-variant 简单布尔键，而 v3 草案曾提单一结构化 `game.mahjong.profiles` 键（原因：admin 简单行/严格解析/迁移成本更低；通用 profile 注册表与未来 C 片不冲突）。
  2. wire 保留 `variant` 作为 base profile 标识与基础能力，option profile 使用 `profileId`；未在 A/B 片删除全部 variant 字段/实现全客户端 profile store 重写（C 片/后续片的范围）。
  3. 房间快照冻结 `profileId` 而非完整 rules JSON；选项不漂移，其它规则仍按现有开局读取语义。

## 7. 实现进度与完成记录（2026-12-21 收尾）

- 已提交：`845274d`（spec/plan）；`970e189` protocol profile/配置键；`3d72586` config-service/admin；`af3cf92` room-service；`83f550b` client；`4bb6271` docs/doc-sync；`770588a` 代码审查修复（room 事件透传 profileId、测试补强）；`72e193b` 进度记录；本收尾提交（spec §7 / plan / deviation-ledger 终稿）。
- 代码审查：无 Critical/Important 遗留（审查报告 2 Important 于 `770588a` 修复）；Minor 已修复/登记。
- **最终全量验证（2026-12-21，Windows/Git Bash，HEAD 基于 `72e193b`）**：
  - `protocol`：build 通过；test 39 files / 481 passed；lint 通过。
  - `shared`：build 通过；test 70 files / 816 passed（含 doc-sync 20，comment-stripping gate 本次未超时）；lint 通过。
  - `config-service`：test 27 files / 517 passed；lint 通过。
  - `room-service`：test 70 files / 1206 passed；lint 通过。
  - `game-service`：test 47 files / 362 passed；lint 通过。
  - `client`：test 162 files passed + 2 skipped（2261 passed / 2 skipped），仅 1 个既有环境失败套件 `test/app-endpoint.test.ts`（0 test，`.mjs` `SyntaxError: Invalid or unexpected token`，与基线一致，非本次变更引入）；`vue-tsc --noEmit` lint 通过。
  - admin：`verify-admin-static` 953 checks；`admin-config-tabs-probe` 192 checks、`admin-mahjong-rules-form-probe` 123 checks、`admin-tdh-rules-form-probe` 70 checks、`admin-hz-rules-form-probe` 416 checks 全部通过。
  - 工作区确认仅余既有 `M AGENTS.md`（未提交/未覆盖）。
- **推送/部署**：`git push origin dev` 已推送至 `4257a77`；测试服部署 tag `dev-4257a77` 成功（GitHub images 构建 run `50738074450`；部署冒烟三条第 2/60 次通过；钉 IP 复核 `ssh.yobeeo.com → 119.28.232.11`：`/api/health` 200、`/admin/app.js` 与 tag 逐字节一致 sha256 `26721eb1cb71…`）。部署后台账收尾提交仅文档变更。
