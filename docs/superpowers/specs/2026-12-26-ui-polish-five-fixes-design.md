# 五处界面体验优化设计 spec（历史战绩 / 规则弹层 / 大厅页签 / 玩法图标 / 牌桌铺满）

> 日期：2026-12-26。分支：`dev`。状态：已实现并通过代码审查/全量测试（真浏览器 pdk4 未执行）。
> 范围：4 项纯客户端 UI/交互优化 + 1 项「历史战绩麻将分变体筛选」的端到端查询参数扩展。
> 依据：用户 2026-12-26 截图反馈与确认的推荐方案（含第 6 张结算截图本次不改）。

## 1. 背景与问题

| # | 截图 | 现象 | 代码根因 |
|---|---|---|---|
| 1 | 历史战绩筛选 | 下拉里「二人斗地主」被折成两行；麻将只有一条，不能按血战/血流等变体筛 | `history.vue` 的 `.history__dropdown` `min-width: 120px`（设计像素）且选项无 `white-space: nowrap`；后端 `GET /api/records/mine?gameType=mahjong` 无 `variant` 筛选参数 |
| 2 | 玩法规则弹层 | 文字拥挤、单屏信息量过大、不便阅读 | `GameRuleDialog.vue` 面板固定 640 设计像素宽；全宽画布（现代横屏约 1600+ 设计像素）下只占约 40%；单列长文本、字号/行距/段距偏紧 |
| 3 | 大厅玩法页 | 切到「麻将」页签后，右侧仍显示上一个分类选中的「斗地主」 | `lobby.vue#selectFamily` 只改本地浏览态 `viewFamily`，不改选中玩法；旧测试把此行为钉死 |
| 4 | 玩法页 | 两个「跑」字徽章显得突兀 | `iconChar` 本是缺图标素材时的兜底字；`game.vue` 的横幅图标与场次徽章两处都直接写死 `mode.iconChar`，未接 `mode-pdk.png` 等真实图标 |
| 5 | 跑得快 4 人牌桌 | 牌桌只占屏幕左半，右侧露出底纹 | 2026-12-26 方案 A 提交 `97fd52a` 在 `PdkBoard.vue`（及 `DdzBoard.vue`）末尾追加根节点 `width: auto; height: auto; margin: 10px`，覆盖原 `width/height: 100%`；4 人内容较窄，flex 主轴上收缩到内容宽度 |

附带发现（本次顺手修复，均有真实回归面）：
- `history.vue#loadFirst` 未清 `ddz2Records`：从「二人斗地主」切到空结果的斗地主/麻将时，`scroll-view` 因旧 `ddz2Records.length > 0` 仍渲染但无可显示卡片，空态分支被跳过。
- `history.vue#load` 的 `paodekuai` 分支 `await` 后缺 `if (generation !== loadGeneration) return;`（其余三玩法都有）：切筛选时旧跑得快响应可能覆盖新列表/游标。

## 2. 范围

**做**：
- 历史战绩玩法下拉：长文案单行显示；麻将拆成二级下拉，支持「全部麻将 + 6 个变体」；后端 `variant` 查询参数打通（网关白名单 → user-service 控制器/服务 → 客户端 REST）；修 `loadFirst` 的 `ddz2Records` 残留与 pdk 分支世代守卫。
- 规则弹层：加宽面板；章节导航 + 右侧单段阅读；字号/行距/段距/分组卡片优化；保留全部既有锚点类名与全部 section DOM。
- 大厅分类页签：切页签时若当前选中玩法不在目标分类，自动选中该分类第一个可玩玩法（复用 `selectMode`）；页签点击一律视为用户交互。
- 玩法页：横幅图标使用真实 `modeIconSrc(mode)` 素材并保留 `iconChar` 兜底；删除场次卡右侧重复徽章。
- 牌桌：修复 `PdkBoard` 与 `DdzBoard` 根节点宽度/高度被 `auto` 收缩（改 8px inset 方案并同步预算账目）；补静态与浏览器几何断言。

**不做**：
- 不改协议包（`packages/protocol`）类型、WS 协议、数据库表结构、记录写入逻辑。
- 不改历史战绩卡片展示逻辑与分页协议；不改「最近玩过」的写入时机。
- 不新增/重绘图标素材；不改玩法分类定义、顺序、默认页签。
- 不改麻将/斗地主/跑得快规则语义；不改结算面板（第 6 张截图未列入需求，已确认不动）。
- 不把麻将变体筛选做成纯前端当前页过滤（分页会漏数据，明确否决）。
- 不处理库中非法 `variant` 脏数据（DTO 仍按 xzdd 兜底展示；筛选只承诺合法值 + NULL，见 §6）。

## 3. 决策表

| # | 决策 | 依据 / 后果 |
|---|---|---|
| D1 | 历史下拉：`.history__dropdown`/`.history__dropdown-sub` `min-width: 200px`，`.history__dropdown-item` 加 `white-space: nowrap`，选项文字用 `.history__dropdown-label` 包裹 | 200 设计像素在 0.47~0.52 缩放下约 94~104 CSS px，可单行容纳 5 个 26px 汉字（130px）+ 左右 8px padding；与现有交互一致 |
| D2 | 麻将变体筛选走后端：`GET /api/records/mine` 新增可选 `variant` 查询参数；网关白名单追加 `variant`；user-service 校验 `gameType=mahjong` 且 `isMahjongVariant(variant)`；SQL 对 `xzdd` 同时匹配 `variant='xzdd' OR variant IS NULL`（旧行缺省口径），其他变体精确匹配 | 客户端侧过滤只筛已加载页，翻页/空态会说谎；旧记录 `variant=NULL` 在 DTO 中按 `xzdd` 展示，筛选必须同口径 |
| D3 | 历史玩法下拉做二级：一级仍为 斗地主 / 二人斗地主 / 麻将 / 跑得快（顺序不变）；点「麻将」展开右侧子菜单：全部麻将 / 血战到底 / 血流成河 / 红中血战 / 红中血流 / 广东推倒胡 / 山西麻将；触发按钮显示「麻将」或「麻将·短名」；子菜单作为 `.history__dropdown` 的**兄弟子节点**（不嵌在 button 内），绝对定位 `left:100%; top:0`（定位父级就是 `.history__dropdown`） | 保持筛选条紧凑；子菜单向筛选条右侧弹出，空间充足；变体短名与大厅 `GAME_MODES.shortName` 同源；避免嵌套 button |
| D4 | 切换一级玩法到非麻将时清空 `filterMahjongVariant`；选「全部麻将」时请求只带 `gameType=mahjong`（不带 variant），选具体变体带 `gameType=mahjong&variant=<id>`；同玩法同变体重复点击仅收起下拉；「全部麻将」active 需同时满足 `filterGame === 'mahjong' && filterMahjongVariant === undefined`；打开其他筛选/遮罩关闭/选子项后复位 `mahjongSubmenuOpen` | 旧后端在未传 variant 时行为不变；`xzdd` 也可显式传（新客户端对新后端），兼容旧记录；避免「斗地主」与「全部麻将」双高亮 |
| D5 | 规则弹层：`.rule-panel` 宽 1040px、`max-width: 88%`、`max-height: 86%`；头部（标题 + 来源 scope + 关闭）+ `.rule-content`（左侧 `.rule-nav` 220px 章节导航 + 右侧 `.rule-body` 阅读区）。**`.rule-nav` 在 `.rule-body` 之外；`.rule-body` 内全部 section 保留在 DOM，用 `v-show="si === activeIndex"` 切换可见性**（禁止 `v-if` 只渲染当前段） | 宽屏画布下从约 40% 提升到约 65% 屏宽；左目录让玩法章节一目了然，单段阅读减少长滚动；保留全量 DOM 文本，避免大面积破坏既有 `.xx__rule-body.text()` 测试 |
| D6 | `activeSection = ref(0)`；`activeSection` 用 computed `activeIndex` clamp 到 `[0, max(0, sections.length-1)]`；watch `mode`（复合键）变化复位 0；watch `ruleSections.length` 收缩时 clamp；`.rule-body` 绑定 `:key="activeIndex"` 以在切段时重建滚动容器回到顶部（接受重建静态 DOM 的代价，避免依赖跨端不稳定的 DOM ref scrollTop） | 模式切换（含麻将规则异步刷新）后不会停在不存在的章节或旧 scrollTop；无 section 时不越界 |
| D7 | 规则弹层正文 `$ftl-font-md` / 行高 1.8；章节标题 `$ftl-font-lg`；章节卡片使用纸纹底 + 发丝描边 + 圆角；导航项保持 `button` 但显式重置宿主样式（margin/display/line-height/background/background-image/`::after` 去边）并做 active 金色态；保留 `.rule-*` 与 `${prefix}__rule-*` 全部既有锚点，新增导航同时双写 `${prefix}__rule-nav*`；保留 `.table__rule-dialog { z-index: 16 }` 与第一个 `.rule-close {}` 块内容不变 | 满足 `ui-tokens` 闸（不出现 1px/rpx/裸 hex/带单位 line-height）；保留既有源码闸正则；可读性与新中式主题一致 |
| D8 | 大厅页签 `selectFamily(familyId)`：**入口先无条件 `markSelectionTouched()`**（点页签即用户交互）；再写 `viewFamily`；若当前选中玩法属于该分类则不动；否则取该分类第一个 `visibleModes` 条目调用 `selectMode(modeKeyOf(first))` | 右栏「当前玩法/底分」与左栏可见分类始终一致；早退分支也必须算交互，否则配置在途/失败重试时旧偏好会覆盖，重新出现页签与右栏错位 |
| D9 | 页签自动选中视为用户主动选择：`selectMode` 会 `recordLobbyMode`（写入 `lastModeKey`，换玩法时按既有规则清 `lastBaseScore`）、底分/场次回落；配置返回后 `applySavedSelectionOnce` 因 `prefsPending=false` 不再覆盖 | 接受「只浏览页签也会更新上次选择」的连带后果；同步更新旧断言「点分类不改选中」与相关模板/状态注释 |
| D10 | 玩法页横幅：有 `modeIconSrc(mode)` 时渲染 `<image class="game__hero-icon game__hero-icon--image">`，缺图回落 `<view class="game__hero-icon game__hero-icon--fallback">{{ mode.iconChar }}</view>`；朱红底/金边/字号/字体等兜底样式**只挂在 `--fallback`**，`--image` 不继承边框/背景；删除 `.game__scene-emblem` 节点及样式 | `mode-*.png` 自带圆角底与白描边（80×80 rx=20），不能再叠朱红底+外金框；只保留一个玩法图标，消除两个「跑」；仍保留兜底不白屏 |
| D11 | 牌桌：`PdkBoard` 根 `.pdk` 与 `DdzBoard` 根 `.table` 的末尾覆盖删除 `width/height: auto`，改为 `margin: $ftl-space-4`（8px）+ `width: calc(100% - #{$ftl-space-4 * 2}); height: calc(100% - #{$ftl-space-4 * 2});`。8px 既容纳 7px 木金外沿（留 1px 不被画布裁切），又把最紧档可用宽损失压到 16px：Ddz 手牌区 1334−16−24−16=**1278** ≥ 20 张 1276（余 2px）；Pdk4 舞台单列 1334−16−24=1294 → (1294−584−16−8)/2=**343** ≥ 12 张 small 336（余 7px）。同步更新 `uni.scss`、`card-hand-interaction.test.ts`、`ddz2-board.test.ts`、`pdk-board.test.ts` 预算账目注释与断言 | 消除 flex 收缩半屏根因；保持木金桌沿视觉；预算账目不留过期数值 |
| D12 | 测试覆盖：后端服务/控制器/网关单测、客户端 REST/历史/大厅/规则弹层/玩法页/牌桌源码级测试；`scripts/browser-e2e.mjs` 的 pdk4 几何断言追加「`.pdk` 占画布宽高 ≥ 96%」 | 防止回归；e2e 几何在有真栈时执行，本机若无法跑真栈需如实记录 |
| D13 | 历史页附带修复：`loadFirst()` 补 `ddz2Records.value = []`；`load()` 的 `paodekuai` 分支 `await` 后补 `if (generation !== loadGeneration) return;` | 修复空态被旧数据挡住、pdk 旧响应污染新筛选的真实缺陷；与本次切筛选/切变体路径直接相关 |
| D14 | 文档同步：`docs/client-protocol.md` 的 `records/mine` 说明补 `variant` 仅 `gameType=mahjong`；`gateway.controller.ts` 白名单注释补 `variant`；发布顺序为网关+user-service 先于客户端（旧网关会丢弃未知 query） | 避免契约文档漂移与灰度期「血战到底」被旧网关静默当成「全部麻将」 |

## 4. 实现设计

### 4.1 后端：战绩查询 `variant`

- `packages/api-gateway/src/gateway/gateway.controller.ts`
  - `RECORDS_QUERY_KEYS` 追加 `'variant'`（置于末尾，保持既有参数顺序与旧断言不变）。
  - 注释说明 `variant` 仅对 `gameType=mahjong` 有意义，值校验留给 user-service。
- `packages/user-service/src/records/records.controller.ts`
  - **`mine()` 当前已有 8 个方法参数**（`userId, cursor, limit, mode, from, to, gameType, playerCount`）；`variant` 必须是**第 9 个方法参数 / 第 8 个 `@Query`**，追加在 `playerCount` 之后，保证旧位置参数调用（如 `records.ddz2.test.ts` 的 8 参调用）不位移。
  - 校验：`variant !== undefined` 时，若 `gameType !== 'mahjong'` 抛 `BAD_PARAM`（`variant 仅支持 gameType=mahjong 的记录查询`）；若 `!isMahjongVariant(variant)` 抛 `BAD_PARAM`（`variant 必须是 xzdd/xlch/xzdd_hz/xlch_hz/tdh/sx 之一`）。
  - 构造的 `query` 带上 `variant`，仅 `gameType === 'mahjong'` 分支使用；其他分支忽略（已先校验拒绝非麻将）。
- `packages/user-service/src/records/records.service.ts`
  - `getMyMahjongRecords` query 入参增加 `variant?: unknown`；服务内再做一次白名单校验（直接调用防御），非法抛 `BAD_PARAM`。错误文案：把 `throwInvalidParam(field, allowed = RECORDS_MODE_VALUES)` 扩展为可传入允许值列表，variant 调用 `throwInvalidParam('variant', MAHJONG_VARIANTS)`，输出 `records 筛选参数不合法：variant 须为 xzdd/xlch/xzdd_hz/xlch_hz/tdh/sx`（不能沿用 mode 的 `random/practice/gold` 文案）。
  - `queryMahjongPage` 新增 `variant: MahjongVariant | null` 参数。**唯一参数顺序**：
    `userId → [mode] → [variant] → [from, to] → [cursor…] → limit+1`，
    WHERE 子句与 `params` 严格按同一顺序追加：
    - `mode !== null`：`r.\`mode\` = ?`，push `mode`；
    - `variant !== null`：
      - `variant === DEFAULT_MAHJONG_VARIANT`（`'xzdd'`）：`(r.\`variant\` = ? OR r.\`variant\` IS NULL)`，push `'xzdd'`；
      - 其他：`r.\`variant\` = ?`，push `variant`；
    - `dateRange !== null`：`mine.ended_at >= ?`、`mine.ended_at < ?`，push from/to；
    - `cursor`：`(mine.ended_at < ? OR (mine.ended_at = ? AND mine.id < ?))`，push 三个值；
    - 最后 `LIMIT ?` push `limit+1`。
  - 不传 variant 时不追加任何 variant 子句。
- 测试：
  - `packages/user-service/test/records.mahjong.test.ts`
    - 新增：`variant=xlch` 生成 `r.\`variant\` = ?` 子句；断言 SQL 子句顺序 + `params` 深等值（例如 `['u-me','gold','xlch',...,limit+1]`）。
    - 新增：`variant=xzdd` 生成 `(r.\`variant\` = ? OR r.\`variant\` IS NULL)`；`params` 含 `'xzdd'`。
    - 新增：不传 variant 时 SQL 不含 `r.\`variant\` = ?` 子句、params 不含 variant。
    - 新增：非法 variant（`'bogus'` / 空串）抛 `ErrCode.BAD_PARAM`。
  - `packages/user-service/test/record-pdk-query.test.ts`
    - 修正假绿用例：原「非法 gameType」传 `'mahjong'` 且空 stub 靠 `TypeError` 映射成 10001；改为传 `'bogus'`，并断言异常消息含 `gameType`（或断言 `getMyMahjongRecords` 未被调用）。
    - 新增控制器分支测试：`controller.mine('u1', undefined, undefined, undefined, undefined, undefined, 'mahjong', undefined, 'xlch')` 调用 `getMyMahjongRecords` 且 query 带 `variant='xlch'`；非麻将带 variant / 非法 variant 抛 10001 且消息可区分。
  - `packages/user-service/test/records.ddz2.test.ts`：加一条第 9 参为 undefined 的位置回归断言（确保既有 8 参调用语义不变）或核对无需改动。
  - `packages/api-gateway/test/gateway.controller.test.ts`：白名单断言 `gameType=mahjong&variant=xlch` 透传；未知键仍丢弃；既有 query 顺序断言不变。

### 4.2 客户端 REST 与历史页

- `apps/client/src/net/rest.ts`
  - `FetchRecordsOptions` 增加 `variant?: MahjongVariant`（注释：仅 `gameType=mahjong`；xzdd 可显式传，不传 = 全部麻将）。
  - `fetchMyRecords` 追加 `if (options?.variant !== undefined) params.push(\`variant=${encodeURIComponent(options.variant)}\`)`，放在 `gameType` 之后、`playerCount` 之前，保证 `gameType=mahjong&variant=xlch`。
- `apps/client/src/pages/history/history.vue`
  - 导入：保持 `computed, onMounted, ref`（按当前方案不使用 `watch`，不要多导入）；`GAME_MODES` 已有；`MahjongVariant` 已有；不要引入未使用的 `isMahjongVariant`（`noUnusedLocals`）。
  - 状态：新增 `filterMahjongVariant = ref<MahjongVariant | undefined>(undefined)`、`mahjongSubmenuOpen = ref(false)`。
  - 变体菜单数据（注意 `GAME_MODES` 是 `as const` 联合，`m.variant` 只在麻将条目存在）：用 `flatMap` 显式构造：
    ```ts
    const HISTORY_MAHJONG_VARIANTS: ReadonlyArray<{ variant: MahjongVariant; name: string }> =
      GAME_MODES.flatMap((m) =>
        m.id === 'mahjong' && 'variant' in m && m.variant !== undefined
          ? [{ variant: m.variant, name: m.shortName || m.name }]
          : [],
      );
    ```
    顺序为血战到底 / 血流成河 / 红中血战 / 红中血流 / 广东推倒胡 / 山西麻将（与 `GAME_MODES` 一致）。
  - 触发按钮文案 `historyGameLabel` computed：非麻将 `GAME_LABEL[filterGame]`；麻将且有变体时 `麻将·${shortName}`；否则 `麻将`。
  - 交互：
    - `toggleFilter(key)`：若 `key !== 'game'` 或关闭当前菜单，一律 `mahjongSubmenuOpen = false`；点 `game` 关闭时也复位。
    - `closeFilterMenu()`：`activeFilter=null; mahjongSubmenuOpen=false`。
    - `toggleMahjongSubmenu()`：`mahjongSubmenuOpen = !mahjongSubmenuOpen`（不触发查询）。
    - `selectGame(game, variant?)`：`nextVariant = game === 'mahjong' ? variant : undefined`；若 `filterGame` 与 `filterMahjongVariant` 都未变，则仅收起 `activeFilter`/`mahjongSubmenuOpen`；否则更新两值、收起、`onFilterChange()`。
    - 子项点击：全部麻将 → `selectGame('mahjong', undefined)`；变体 → `selectGame('mahjong', variant)`。
    - `buildFetchOptions`：`filterGame === 'mahjong' && filterMahjongVariant !== undefined` 时写 `opts.variant`。
  - 模板（一级/二级结构）：
    ```html
    <view v-if="activeFilter === 'game'" class="history__dropdown">
      <template v-for="m in HISTORY_GAME_MODES" :key="m.id">
        <button
          v-if="m.id === 'mahjong'"
          type="button"
          class="history__dropdown-item"
          :class="{ 'history__dropdown-item--has-sub': true }"
          aria-haspopup="menu"
          :aria-expanded="mahjongSubmenuOpen ? 'true' : 'false'"
          @click="toggleMahjongSubmenu"
        >
          <text class="history__dropdown-label">{{ m.name }}</text>
          <text class="history__dropdown-arrow" aria-hidden="true">▸</text>
        </button>
        <button
          v-else
          type="button"
          class="history__dropdown-item"
          :class="{ 'history__dropdown-item--active': filterGame === m.id }"
          @click="selectGame(m.id)"
        ><text class="history__dropdown-label">{{ m.name }}</text></button>
      </template>
      <!-- 子菜单与一级选项同级，定位父级 = .history__dropdown -->
      <view v-if="mahjongSubmenuOpen" class="history__dropdown-sub" role="menu">
        <button
          type="button"
          class="history__dropdown-item"
          :class="{ 'history__dropdown-item--active': filterGame === 'mahjong' && filterMahjongVariant === undefined }"
          @click="selectGame('mahjong', undefined)"
        ><text class="history__dropdown-label">全部麻将</text></button>
        <button
          v-for="v in HISTORY_MAHJONG_VARIANTS"
          :key="v.variant"
          type="button"
          class="history__dropdown-item"
          :class="{ 'history__dropdown-item--active': filterGame === 'mahjong' && filterMahjongVariant === v.variant }"
          @click="selectGame('mahjong', v.variant)"
        ><text class="history__dropdown-label">{{ v.name }}</text></button>
      </view>
    </view>
    ```
  - 模板 trigger 的 `.history__select-value` 显示 `historyGameLabel`。
  - 样式：
    - `.history__dropdown` 保持现有块，`min-width: 200px`；新增 `.history__dropdown-sub` 同底色/描边/阴影/圆角/padding/`min-width: 200px`，`position: absolute; top: 0; left: 100%; margin-left: $ftl-space-2; z-index: 11; display: flex; flex-direction: column;`。
    - `.history__dropdown-item` 块前部保持 `display:flex`（既有测试读前 1200 字符），追加 `white-space: nowrap;`；`.history__dropdown-label { white-space: nowrap; }`；`.history__dropdown-arrow { margin-left: auto; color: ...; }`。
  - 附带修复：`loadFirst()` 清 `ddz2Records.value = []`；`load()` pdk 分支 `await rest.fetchPdkRecords(...)` 后立即 `if (generation !== loadGeneration) return;`。
  - 注释：更新上方「按 GameType 去重」注释，改为说明一级玩法 + 麻将二级变体，不再声称麻将只能一条。
- 测试 `history-mahjong.test.ts`：
  - `chooseMahjong` helper 改为：点一级「麻将」→ 断言子菜单出现 → 点「全部麻将」。
  - 更新一级玩法文案断言：按 `.history__dropdown-label` 读取为 `['斗地主','二人斗地主','麻将','跑得快']`。
  - 新增：点「麻将」不立即发请求且出现 7 个二级选项；点「血战到底」请求含 `gameType=mahjong&variant=xzdd`、触发按钮文案「麻将·血战到底」、列表更新；点「全部麻将」只带 `gameType=mahjong`；切到「斗地主」后再切回麻将不残留变体；遮罩点击关闭并收起子菜单；子菜单展开后点「场次」trigger 再回「玩法」不残留子菜单。
  - 新增空态回归：选择二人斗地主加载后切到空结果的麻将变体，必须显示「还没有对局记录」而不是空白（覆盖 `ddz2Records` 清理）。
- 测试 `history-records.test.ts` / `history-pdk.test.ts`：
  - REST：`fetchMahjongRecords({ variant: 'xlch' })` URL 含 `gameType=mahjong&variant=xlch`；`fetchMyRecords` 无 variant 时 URL 不变。
  - 样式源码：`.history__dropdown` 含 `min-width: 200px`；`.history__dropdown-item` 含 `white-space: nowrap`。
  - P1-7 竞态补一条 pdk 分支晚到响应不覆盖新筛选的用例（可放 `history-records.test.ts` 或 `history-pdk.test.ts`）。
  - `history-pdk` / `history-ddz2` 一级选项文案保持无箭头/无变化。

### 4.3 大厅分类页签

- `apps/client/src/pages/lobby/lobby.vue#selectFamily`
  ```ts
  function selectFamily(familyId: GameModeFamily): void {
    // 点页签即用户交互：配置在途/重试时不得被旧偏好覆盖（含点当前已选分类的页签）。
    markSelectionTouched();
    viewFamily.value = familyId;
    if (selectedVisibleMode.value?.family === familyId) return;
    const first = visibleModes.value.find((m) => m.family === familyId);
    if (first) selectMode(modeKeyOf(first));
  }
  ```
  - 更新函数上方注释、`viewFamily` 状态注释（`lobby.vue:382`）与模板注释（`lobby.vue:1161-1164`）：不再写「点分类页签只切换浏览视图 / 不改变选中」。
- 测试：
  - `lobby-mode-families.test.ts` 主用例：
    - 初始斗地主 → 点麻将 → `activeModeKey='mahjong:xzdd'`、`levels-current` 含「血战到底」、`lastModeKey` 更新、xzdd 卡 active；
    - 选中 xlch 后再点麻将页签（当前已在目标分类）→ 保持 xlch；
    - 点扑克页签 → 自动选中首个扑克 `doudizhu`；点斗地主卡仍正常。
  - 键盘用例：Enter 点麻将页签自动选中 `mahjong:xzdd`；Space 点 xlch 卡切到 xlch。
  - 「配置在途点页签」用例改为：点麻将页签自动选中 `mahjong:xzdd` 并落 `lastModeKey`；配置返回后不被旧偏好 `mahjong:xlch` 覆盖（题名同步）。
  - 新增：配置在途，savedPrefs 为另一分类（如 `paodekuai`）时点击「当前已选中分类（扑克）」页签，配置返回后仍保持当前分类选中、不跳到跑得快（覆盖 `selectFamily` 早退分支的 `markSelectionTouched`）。
  - `lobby-prefs.test.ts:480-511`（先自动选 xzdd 再点 xlch）预计仍通过，不改断言；`mahjong-rules-intro.test.ts` 不受影响（`beforeMode` 在切页签后读取）。

### 4.4 规则弹层

- `apps/client/src/components/GameRuleDialog.vue`
  - 导入 `watch`（`computed` 已有）；
  - 状态与复位：
    ```ts
    const activeSection = ref(0);
    const activeIndex = computed(() =>
      Math.min(activeSection.value, Math.max(0, ruleSections.value.length - 1)),
    );
    function selectSection(index: number): void {
      activeSection.value = index;
    }
    watch(
      () => (mode.value ? modeKeyOf(mode.value) : ''),
      () => {
        activeSection.value = 0;
      },
    );
    watch(
      () => ruleSections.value.length,
      (len) => {
        if (activeSection.value >= len) activeSection.value = Math.max(0, len - 1);
      },
    );
    ```
  - 模板结构（保留 `.rule-panel` / `.rule-head` / `.rule-title` / `.rule-scope` / `.rule-close` / `.rule-body` / `.rule-section` 等既有锚点；新增 `.rule-content`、`.rule-nav`、`.rule-nav-item` 及其 `${prefix}__rule-*` 双写类）：
    ```html
    <view class="rule-panel" :class="`${prefix}__rule-panel`" @click.stop>
      <view class="rule-head" :class="`${prefix}__rule-head`">
        <view class="rule-heading">
          <text class="rule-title" :class="`${prefix}__rule-title`">{{ mode.name }} 玩法介绍</text>
          <text class="rule-scope" :class="`${prefix}__rule-scope`">{{ scopeLabel }}</text>
        </view>
        <button type="button" class="btn btn--small rule-close" :class="`${prefix}__rule-close`" @click="emit('close')">
          <image class="rule-close-icon" src="/static/ui/icon-close.png" mode="aspectFit" aria-hidden="true" />
          关闭
        </button>
      </view>
      <view class="rule-content" :class="`${prefix}__rule-content`">
        <view class="rule-nav" :class="`${prefix}__rule-nav`" role="tablist" aria-label="规则章节">
          <button
            v-for="(section, si) in ruleSections"
            :key="si"
            type="button"
            class="rule-nav-item"
            :class="[`${prefix}__rule-nav-item`, { 'rule-nav-item--active': si === activeIndex }]"
            role="tab"
            :aria-selected="si === activeIndex ? 'true' : 'false'"
            @click="selectSection(si)"
          >{{ section.title }}</button>
        </view>
        <!-- 关键：全部 section 都在 DOM，v-show 只切换可见性；key 在切段时重建滚动容器回顶部 -->
        <view class="rule-body" :class="`${prefix}__rule-body`" :key="activeIndex">
          <view
            v-for="(section, si) in ruleSections"
            :key="si"
            v-show="si === activeIndex"
            class="rule-section"
            :class="`${prefix}__rule-section`"
            role="tabpanel"
          >
            <view class="rule-section-title" :class="`${prefix}__rule-section-title`">{{ section.title }}</view>
            <!-- 既有 text / bullet 渲染保持不变 -->
          </view>
        </view>
      </view>
    </view>
    ```
  - 样式：
    - `.rule-panel { width: 1040px; max-width: 88%; max-height: 86%; padding: $ftl-space-7; gap: $ftl-space-5; }`（保留 `box-sizing: border-box`、既有新中式纸纹/描边/阴影覆盖；`.table__rule-dialog { z-index: 16 }` 与 `.rule-dialog` 定位块原样保留）。
    - `.rule-heading { display:flex; flex-direction:column; gap:$ftl-space-2; min-width:0; }`；`.rule-scope` 保留原色/字号规则（位置移到头部即可）。
    - `.rule-content { display:flex; flex:1 1 auto; min-height:0; gap:$ftl-space-6; align-items:stretch; }`
    - `.rule-nav { display:flex; flex:0 0 220px; flex-direction:column; gap:$ftl-space-3; min-height:0; overflow-y:auto; padding-right:$ftl-space-2; }`
    - `.rule-nav-item`：显式 `box-sizing:border-box; display:flex; align-items:center; justify-content:flex-start; width:100%; margin:0; padding:$ftl-space-4 $ftl-space-5; border:$ftl-hairline solid transparent; border-radius:$ftl-radius-md; background:transparent; background-image:none; color:$ftl-gf-ink-soft; font-size:$ftl-font-sm; line-height:1.4; text-align:left; cursor:pointer;`，并写 `&::after { border: none; }` 干掉 uni-button 默认细边；active 态 `border-color:$ftl-gf-gold-light; background:$ftl-gf-paper-deep; color:$ftl-gf-ink; font-weight:700;`。
    - `.rule-body`：保留 `flex:1 1 auto; min-height:0; overflow-y:auto; padding-right:$ftl-space-2; display:flex; flex-direction:column; gap:$ftl-space-6;` 并加 `min-width:0`。
    - `.rule-section`：加卡片化 `padding:$ftl-space-6; border:$ftl-hairline solid rgba($ftl-gf-outline, 0.35); border-radius:$ftl-radius-md; background:rgba($ftl-gf-paper-deep, 0.55); gap:$ftl-space-4;`。
    - `.rule-section-title` 字号升至 `$ftl-font-lg`；`.rule-line, .rule-bullet-text` 字号 `$ftl-font-md`、行高 `1.8`；`.rule-bullet` gap `$ftl-space-3`。
    - 第一个 `.rule-close { ... }` 块保持目前声明顺序与值不变（既有源码闸按第一块断言）。
  - 测试 `game-rule-dialog.test.ts` 新增：
    - 导航项数量 = `ruleSections` 数量，标题与 section 标题一致；默认第 0 项 active、第 0 段可见、其余段 `style.display === 'none'`；
    - 点击第 2 个导航项后第 2 段可见、第 0 段 `style.display === 'none'`，`.rule-body` 全文仍含其他段文本；
    - 切换 `modeKey`（如 doudizhu → paodekuai）后 active 回到 0；
    - 从多章节（ddz）选中靠后章节后切到少章节（pdk）不越界、有内容显示（覆盖 length 收缩）；
    - 源码级：`.rule-panel` 含 `width: 1040px` / `max-width: 88%` / `max-height: 86%`；存在 `.rule-nav` 与 `.rule-content` 且 `min-height: 0`；`v-show` 存在于 section 循环；`--rule-nav*` 双写类存在。

### 4.5 玩法页图标

- `apps/client/src/pages/game/game.vue`
  - `import { modeIconSrc } from "../../game/ui-icons";`（路径正确：`pages/game` → `src/game` 为 `../../game/ui-icons`）。
  - 横幅：
    ```html
    <image
      v-if="modeIconSrc(mode)"
      class="game__hero-icon game__hero-icon--image"
      :src="modeIconSrc(mode)"
      mode="aspectFit"
      aria-hidden="true"
    />
    <view v-else class="game__hero-icon game__hero-icon--fallback">{{ mode.iconChar }}</view>
    ```
  - 删除 `<view class="game__scene-emblem">{{ mode.iconChar }}</view>`；删除 `.game__scene-emblem` 两处 CSS 规则（基础 + 小屏收敛）。
  - CSS 拆分：
    - `.game__hero-icon`：只保留布局盒（`display:flex; align-items:center; justify-content:center; width:84px; height:84px; flex:0 0 auto; border-radius:$ftl-radius-md;`）。
    - `.game__hero-icon--image`：`box-sizing: border-box;`（不设 border/background，避免与素材自带圆角底/白描边叠框）。
    - `.game__hero-icon--fallback`：原朱红渐变底 + `$ftl-hairline solid $ftl-gf-gold-light` 边 + 象牙白字 + 字体/字号/粗体。
    - 小屏收敛：`.game__hero-icon { width:64px; height:64px; }`（保持共享），`.game__hero-icon--fallback { font-size: $ftl-font-lg; }`。
  - `.game__scene` 保持 `justify-content: space-between` 或改 `flex-start` 均可；不影响锚点。
- 测试（`game-page-entries.test.ts` 或新增 `game-hero-icon.test.ts`）：
  - 配置含斗地主/跑得快，切到跑得快渲染 `.game__hero-icon--image`，`src` 为 `/static/ui/mode-pdk.png`；页面内无 `.game__scene-emblem`；`.game__hero-icon` 仅一个。
  - 源码级断言保留 `v-else` 分支读取 `mode.iconChar`，fallback 样式挂在 `--fallback`，`--image` 无 `background`/`border` 声明（防止再叠朱红底）。
  - 既有「`game.vue` 不含斗地主字面量」测试保持通过。

### 4.6 牌桌铺满

- `apps/client/src/components/table/pdk/PdkBoard.vue` 末尾 `.pdk` 覆盖：
  ```scss
  .pdk {
    margin: $ftl-space-4;
    width: calc(100% - #{$ftl-space-4 * 2});
    height: calc(100% - #{$ftl-space-4 * 2});
    border-radius: 28px;
    ...
  }
  ```
- `apps/client/src/components/table/ddz/DdzBoard.vue` 末尾 `.table` 覆盖同改。
- 预算账目同步：
  - `apps/client/src/uni.scss` 注释：手牌可用宽 `1334 − 2×8(牌桌 margin) − 2×12(.table) − 2×8(.table__me) = 1278`；20 张 1276 ≤ 1278 ✅ 余 2；2 人 24 张 1259 ≤ 1278。`$ftl-card-overlap-small` 注释：4 人舞台单列最小 343（1334−16 margin−24 padding＝1294 body；1318? 见下：1294−584−16=694 → (694−8)/2=343）⇒ 12 张 336 余 7。
  - `apps/client/test/card-hand-interaction.test.ts`：`AVAILABLE = 1278`，⑤ 源码闸追加 `.table` 末尾覆盖必须出现 `margin: $ftl-space-4` 与 `calc(100% - #{$ftl-space-4 * 2})`（或由独立 board-full-bleed 测试负责），注释同步。
  - `apps/client/test/ddz2-board.test.ts`：24 张断言上界 1278（1259 ≤ 1278）。
  - `apps/client/test/pdk-board.test.ts`：`innerW = 1334 - 2*8 - 2*12`（=1294），`stageW = innerW - 2*292 - 2*8`（=694），`slotW = (stageW - 8)/2`（=343）；断言 336 ≤ 343。
- 新增 `apps/client/test/board-full-bleed.test.ts`：剥注释后扫描两个组件根样式，断言末尾根规则含 `margin: $ftl-space-4`、`width: calc(100% - #{$ftl-space-4 * 2})`、`height: calc(100% - #{$ftl-space-4 * 2})`，且所有 `.pdk {}`/`.table {}` 规则中不得出现 `width: auto` / `height: auto`；附正反样本自证判别力。
- `scripts/browser-e2e.mjs` pdk4 几何：
  - 在 geometry eval 中取 `.pdk` 的 `rect`，并在 `if (!top || ... ) return null` 加 `.pdk` 守卫；
  - 新增 check：`board.width >= canvas.width * 0.96 && board.height >= canvas.height * 0.96`（1280×720 下 margin 8 设计像素缩放 ~7.7 CSS px，宽度占比 ~98.4%）。

## 5. 测试判据（命令与预期）

| 改动面 | 命令 | 预期 |
|---|---|---|
| user-service | `corepack pnpm -C packages/user-service test`（定向先跑 `records.mahjong`、`record-pdk-query`、`records.ddz2`） | 全部通过；新用例覆盖 variant SQL 顺序/params / NULL xzdd / 非法值 / 控制器分支，非法 gameType 用例不再假绿 |
| api-gateway | `corepack pnpm -C packages/api-gateway test`（定向 gateway.controller） | 新增 `variant` 白名单用例通过；旧 query 断言不变 |
| 客户端 | `corepack pnpm -C apps/client test`（定向历史/大厅/规则/玩法页/牌桌/手牌预算） | 全部通过；先红后绿 |
| 客户端类型 | `corepack pnpm -C apps/client run lint` | 通过（无未使用导入/类型收窄错误） |
| user-service / api-gateway 类型 | `corepack pnpm -C packages/user-service run lint`、`corepack pnpm -C packages/api-gateway run lint` | 通过 |
| 真浏览器（如环境允许） | `node scripts/browser-e2e.mjs --scenario pdk4` | pdk4 几何与铺满断言通过；若需真栈而环境不具备，记录未执行 |

## 6. 错误处理与边界

- 历史筛选：
  - 后端非法 `variant` / 非麻将携带 `variant`：HTTP 400 + 业务码 10001（`BAD_PARAM`），客户端走既有 `dispatchRestFailure` 失败态，不新增分支。
  - 旧记录 `variant IS NULL`：筛 xzdd 包含；响应 DTO 仍归一为 `xzdd`。库中非法 variant 脏数据不在本次清洗范围：DTO 展示为 xzdd，但 xzdd 筛选不包含该行（已知限制，登记）。
  - 筛选切换与加载更多竞态：沿用 `loadGeneration` 世代守卫，并补齐 pdk 分支守卫与 `ddz2Records` 清理。
  - 文案溢出：长玩法名/变体名不换行；子菜单绝对定位在筛选条右侧，筛选条位于页面左侧，有足够横向空间。
  - 下拉/子菜单关闭：遮罩点击、切到其他筛选、再次点同项、选中子项均收起并复位。
  - 灰度/发布顺序：先发网关 + user-service，再发客户端；旧网关静默丢弃 `variant` ⇒ 新客户端的「血战到底」会暂时等价于「全部麻将」，发布说明需注明。
- 规则弹层：
  - 无 section / description 为空：nav 为空、body 为空，`activeIndex` clamp 为 0，不抛错。
  - 切换 `modeKey`（含麻将规则异步刷新导致 section 数组变化）：activeSection 复位/收缩 clamp，避免停在不存在的章节或旧 scrollTop。
  - 内容仍全部在 DOM（v-show），不影响现有基于 `.rule-body` 全文的断言。
- 大厅页签：
  - 目标分类无可见玩法：不自动选（页签本身因 count>0 才渲染，正常不可达；防御不抛错）。
  - 页签点击即 `markSelectionTouched`：配置在途/失败重试不会被旧偏好覆盖；`selectMode` 自动选中会写 `lastModeKey` 并按既有逻辑清旧玩法 `lastBaseScore`，接受。
  - `repairActiveMode` 仍可在服务端关闭当前玩法时回落，保持既有 fail-safe。
- 玩法图标：
  - 未来新增玩法缺 `icon`：回落 `iconChar`，不白屏；`--image` 不继承朱红底/金框。
- 牌桌：
  - 8px inset ≥ 7px 外沿，木金边不被画布裁切；16:9 最紧档 Ddz 20 张余 2px、Pdk4 12 张余 7px；其他宽高比余量更大。
  - 麻将 `.mj` 根节点仍 100% 无 margin，不受影响。

## 7. 风险

- 大厅页签行为改变是产品交互变更，需同步多个既有测试（`lobby-mode-families`、`lobby-prefs` 等）；计划中逐一核对受影响断言与注释。
- 规则弹层结构改动涉及大量测试读取 `.rule-body` 文本；D5 的「全量 section + v-show」是关键，必须同时有「可见性」断言（`style.display`）防假绿。
- 历史二级菜单在 uni-app H5/小程序上的绝对定位与点击冒泡：子菜单必须与一级按钮同级、位于 `.history__dropdown` 内；沿用「遮罩裸 click + 分组 click.stop」模式。
- 后端新增 `variant` 白名单属于 REST 查询契约扩展：`controller.mine` 第 9 位追加参数、service WHERE/params 同序构造；测试需断言 SQL 顺序与 params 深等值，不能只查 `toContain`。
- 牌桌 8px inset 使 Ddz 20 张预算只剩 2px，较紧；必须用源码级预算断言 + 真浏览器几何验证兜底，若真机出现裁切再评估减小 `.table` 横向 padding（登记备选，不在本片预先改）。
- 第 6 张结算截图未列入本次需求，明确不改，避免范围蔓延。

## 8. 涉及文件

- 后端：
  - `packages/api-gateway/src/gateway/gateway.controller.ts`
  - `packages/api-gateway/test/gateway.controller.test.ts`
  - `packages/user-service/src/records/records.controller.ts`
  - `packages/user-service/src/records/records.service.ts`
  - `packages/user-service/test/records.mahjong.test.ts`
  - `packages/user-service/test/record-pdk-query.test.ts`
  - `packages/user-service/test/records.ddz2.test.ts`（核对/必要时补第 9 参回归）
  - `docs/client-protocol.md`
- 客户端：
  - `apps/client/src/net/rest.ts`
  - `apps/client/src/pages/history/history.vue`
  - `apps/client/src/pages/lobby/lobby.vue`
  - `apps/client/src/pages/game/game.vue`
  - `apps/client/src/components/GameRuleDialog.vue`
  - `apps/client/src/components/table/pdk/PdkBoard.vue`
  - `apps/client/src/components/table/ddz/DdzBoard.vue`
  - `apps/client/src/uni.scss`（预算注释同步）
- 测试 / e2e：
  - `apps/client/test/history-mahjong.test.ts`
  - `apps/client/test/history-records.test.ts`
  - `apps/client/test/history-pdk.test.ts`
  - `apps/client/test/lobby-mode-families.test.ts`
  - `apps/client/test/lobby-prefs.test.ts`（按需）
  - `apps/client/test/game-rule-dialog.test.ts`
  - `apps/client/test/game-page-entries.test.ts` 或新增玩法图标测试
  - `apps/client/test/card-hand-interaction.test.ts`
  - `apps/client/test/ddz2-board.test.ts`
  - `apps/client/test/pdk-board.test.ts`
  - `apps/client/test/board-full-bleed.test.ts`
  - `scripts/browser-e2e.mjs`

## 9. 审查记录

**独立设计对抗审查（2026-12-26）**：结论「需修订」，共 2 条阻断、5 条高、若干低；已全部在本文修订处置：

| 级别 | 问题 | 处置 |
|---|---|---|
| 阻断 | `records.controller.mine` 已有 8 个方法参数，spec 原写 `variant` 为第 8 个会破坏位置调用 | D2/§4.1 改为第 9 个方法参数（追加在 `playerCount` 后），并列入 `records.ddz2.test.ts` 回归 |
| 阻断 | D5「右侧单段」与 D6「全量 section + v-show」自相矛盾；缺规则弹层实现/测试小节、nav 锚点、异步 sections 复位 | 重写 D5/D6 明确全量 DOM + v-show；新增 §4.4 规则弹层实现与测试判据：nav 数量、`style.display` 可见性、mode 切换/收缩 clamp、`.rule-body:key` 重置滚动；定义 `.rule-nav` 双写锚点 |
| 高 | SQL WHERE/params 顺序自相矛盾；mahjong 假 DB 无法发现绑定错位；`record-pdk-query` 非法 gameType 用例因 TypeError→BAD_PARAM 假绿 | D2/§4.1 定死唯一顺序，测试断言 SQL 子句顺序 + params 深等值；非法用例改 `'bogus'` 并断言消息/调用次数 |
| 高 | `selectFamily` 早退未 `markSelectionTouched`，配置在途点已选分类页签仍会被旧偏好覆盖 | D8/§4.3 入口无条件 `markSelectionTouched()`；新增配置在途 + 点已选分类页签回归用例 |
| 高 | `game.vue` 横幅图片会继承朱红底/金框，与素材自带圆角底叠框 | D10/§4.5 拆分 `--image` 与 `--fallback`，兜底样式只挂 fallback；测试钉 `--image` 无背景/边框 |
| 高 | `loadFirst` 未清 `ddz2Records`；pdk 分支缺 generation 守卫 | D13/§4.2 一并修复并补空态回归与 pdk 竞态测试 |
| 高 | margin 10px 使 Ddz 20 张预算 1274 < 1276，且预算测试过期 | D11/§4.6 改为 8px inset（容纳 7px 外沿），重算 Ddz 1278、Pdk4 343，并同步 uni.scss 注释与三处测试 |
| 低 | 「全部麻将」active 未限定 filterGame；`GAME_MODES` 无可变 variant 收窄；子菜单父级/DOM 位置未定义；子菜单切换复位缺测试；`.history__dropdown-item` 块前部保持 display:flex | §4.2 全部明确并加入测试清单 |
| 低 | 规则 nav button 宿主样式重置、源码闸保留、flex 内容容器、scope 位置、双写锚点 | D7/§4.4 明确保留 `.table__rule-dialog` 与 `.rule-close` 块；新增 `--prefix__rule-nav*` 锚点与样式重置要求 |
| 低 | 大厅注释与受影响测试清单 | §4.3 列出模板/状态/函数注释与逐个测试；接受 `recordLobbyMode` 清 `lastBaseScore` 的连带后果 |
| 低 | 旧网关静默丢弃 variant 的灰度兼容；库中非法 variant 脏数据 | D14/§6 写明发布顺序与已知限制；`docs/client-protocol.md` 同步 |
| 低 | 第 6 张截图无法核对 | 用户已确认推荐方案（含不改第 6 张）；本 spec 维持不改 |
