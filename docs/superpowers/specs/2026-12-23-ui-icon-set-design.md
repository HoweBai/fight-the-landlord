# UI 图标补齐 P0–P2（大厅玩法 / 分类页签 / 牌桌更多 / 麻将结算 / 档位徽标）

- 日期：2026-12-23
- 状态：已实现（设计 / 计划 / 代码审查与全量验证均已处置；见 §9）
- 基线：`dev` @ `b15e874`（工作区既有 `M AGENTS.md` 不触碰）
- 关联：`apps/client/src/static/ASSETS.md`、
  `docs/superpowers/specs/2026-09-21-ui-art-brief.md`（素材只做底/框/图标、不画字、2×、透明 PNG）

## 1. 背景与问题

用户反馈前端 UI 偏单调，确定先做**图标**（不改布局、不大改视觉），按投入/收益排序的 P0–P2：

| 优先级 | 位置 | 数量 | 现状 |
|---|---|---|---|
| P0 | 大厅玩法卡图标（8 张玩法卡） | 8 | `gameModes.ts` 的 `icon` 全为 `undefined` ⇒ 全部走 CSS 兜底：同一渐变方块 + 一个汉字 |
| P1 | 大厅玩法分类页签（扑克 / 麻将） | 2 | 只有文字 + 数量徽章，无图标 |
| P1 | 牌桌「更多」菜单（背包 / 规则 / 设置） | 3 | 三个按钮只有文字 |
| P2 | 麻将结算番型/胡牌类型标签 | 11 | 用系统 emoji（🎴👯🌳💥🌙👻🃏✨⚡🌀），跨平台渲染不一致且与面板风格不搭 |
| P2 | 大厅底分档位卡徽标 | 5（按 tone 1–5 循环） | 只有顶部色条与文字，缺少装饰层次 |

已核对的关键事实：

- 玩法卡模板**已预留图片通道**：[lobby.vue](../../../apps/client/src/pages/lobby/lobby.vue) 中 `m.icon`
  存在即渲染 `<image src="/static/ui/${m.icon}">`，缺省才走 CSS 兜底（`lobby__mode-icon--fallback` +
  `iconChar`）。因此 P0 是「补素材 + 填数据」，不改布局。
- **真实预算基线（已按磁盘实测订正）**：主包 `src/static/ui/` 现有 **17 个文件 / 722.6 KiB**
  （含 `back_arrow.png` 6.7 KiB，ASSETS.md 旧记录漏登且写 16 张 / ~574 KiB 已过期）；
  闸 `asset-budget.test.ts` 预算 768 KiB ⇒ **真实余量仅 45.4 KiB**。牌桌 `pages/table/static/ui/`
  实测 328.9 KiB ⇒ 余量 71.1 KiB。
- 素材契约：[ASSETS.md](../../../apps/client/src/static/ASSETS.md) 与
  [UI 素材交付规格](../../specs/2026-09-21-ui-art-brief.md)：**素材不画字**、PNG-24 + 透明通道、
  交付 2× 画布设计像素、素材按使用页面分主包 / 牌桌分包。
- 机械闸：`asset-budget.test.ts`、`ui-tokens.test.ts`（样式禁裸 hex、禁 `1px`、禁 rpx/em/rem/vw/vh）、
  `art-slots.test.ts`（`$ftl-art-*` 槽位不得硬编码 `url('/static/ui/')`）、
  `landscape-canvas.test.ts`（底纹铺法唯一）、`source-boundary.test.ts`（客户端哑终端）。
- 图标类素材目前走 `<image src>` 通道（`PlayerChip` / `MoreMenu` 既有先例），**不走** CSS 槽位
  （槽位是 CSS `background-image` 机制，`src` 吃不到 SCSS 令牌）。
- App 发布态页面走 `file://`：内联样式的绝对 `url('/static/ui/...')` 会 404，因此新图标一律用
  `<image>` + `assetUrl()` / `tableAsset()`（见 `src/asset.ts`），**不新增 CSS url()**。
- **麻将结算真实 payload 形态**：`fanDetails[].items` / `events[].items` 不是裸番名，而是带数值后缀：
  - 成都/血流/红中/通用计分：`${label}+${fan}`（如 `平胡+1`、`清一色+4`、`根+1`、`根（每组）+2`、
    `杠上花+1`、`海底+1`、`自摸+1`；见 `packages/shared/src/mahjong/scoring.ts`）；
  - 山西 / 推倒胡：`${label}×${value}`（如 `平胡×1`、`自摸×2`、`抢杠胡×1`、`杠上开花×2`、
    `十三幺×10`、`点数×3`、`鸡胡×1`；见 `shared/src/mahjong/{sx,tdh}/score.ts`）；
  - protocol `MAHJONG_FAN_INFO` 的标签是 `杠上花`/`根（每组）`/`海底`，仅山西/推倒胡用 `杠上开花`。
  - 因此现有 `FAN_EMOJI` 的裸名映射在真实数据上大多命中不了（emoji 常不出现），新映射必须做归一化。
- **环境限制**：本开发环境**没有可用的图像生成模型/接口**（已检查环境变量，只有模型代理地址）。
  因此图标采用**原创矢量绘制 + 脚本栅格化 + 通道量化**（`@napi-rs/canvas` 已在根 devDependencies）。

## 2. 范围

### 做

- 新增 29 张 PNG 图标（主包 15 张，牌桌分包 14 张），由 `scripts/gen-ui-icons.mjs` 可重复生成。
- 接入 5 处：大厅玩法卡（P0）、大厅分类页签（P1）、牌桌更多菜单（P1）、麻将结算番型/类型（P2）、
  大厅档位卡水印徽标（P2）。
- 新增集中映射模块 `src/game/ui-icons.ts` + 图标清单 `src/game/ui-icons.json`（供产物级路径闸读取）。
- 新增 `test/ui-icons.test.ts` 素材机械闸；更新既有测试断言；扩展 `scripts/verify-asset-paths.mjs`
  增加图标清单腿；更新 `ASSETS.md` 溯源与体积台账（顺带订正 `back_arrow.png` 漏登与主包计数）。

### 不做（YAGNI）

- 不改 `packages/protocol` / 服务端 / robot / config / admin / conformance。
- 不改布局结构、不新增页面、不引入动效、不改配色令牌。
- 不改主按钮「不带贴图」纪律、不改既有槽位（`$ftl-art-*` 一个不动）、不改 `btn*.png` / `panel-*.png`。
- 不替换现有牌面、麻将牌面、头像、底图 `bg.png` / `bg_table.png`、`logo.png`。
- 不替换麻将结算的 `🔒 结算中…` emoji（非本片列出的番型标签范围）。
- 不改 `MahjongSettlement` 的数值/分差/事件金额语义；事件明细纯文本行去掉 emoji 前缀；展示文本保留
  原始 item 字符串（含 `+N` / `×N`），不截断、不重写数值。
- 不新增网络请求；图标全部本地静态资源；不引入任何第三方字体或版权素材。
- 不抬高 `asset-budget.test.ts` 的任何预算常量（按既有先例抬预算需用户裁决，本片用压缩解决）。

## 3. 决策表

| # | 决策 | 结论 |
|---|---|---|
| D1 | 图标生产方式 | 以原创矢量 SVG 描述（脚本内模板 + 主题色色值）→ `@napi-rs/canvas` 栅格化为 RGBA 透明底 PNG，按 2× 设计像素输出；无文字、无第三方素材/字体。栅格化后做**通道量化**（RGB 步长 8、alpha 步长 16）+ 自写 PNG 编码（zlib level 9）压体积。生成脚本入库（`scripts/gen-ui-icons.mjs`）可重复运行（二次运行字节一致）；将来若换 AI/美术图，只需**同名覆盖**资源文件，代码契约与测试不变。理由：环境无图像生成模型；矢量方案风格一致、可控、可复现、授权干净。 |
| D2 | 资源清单与尺寸 | **主包** `src/static/ui/`（15 张）：`mode-{ddz,xzdd,xlch,xzdd-hz,xlch-hz,tdh,sx,pdk}.png` 80×80（显示 40px）；`family-{poker,mahjong}.png` 64×64（显示 32px）；`level-emblem-{1..5}.png` 80×80（显示 40px 水印）。**牌桌分包** `src/pages/table/static/ui/icons/`（14 张）：`more-{bag,rules,settings}.png` 56×56（显示 28px）；`settle-{qingyise,qidui,gen,gangshangkaihua,haidilaoyue,shisanyao,duiduihu,pinghu,qiangganghu,zimo,dianpao}.png` **56×56**（番型显示 **28px**；胡牌类型显示 14px，复用同一文件按 4× 取样）。全部 PNG RGBA、透明底、2× 设计像素。 |
| D3 | P0 玩法卡接入 | `gameModes.ts` 8 条目的 `icon` 由显式 `undefined` 改为对应文件名（`iconChar` 保留）。**模板守卫不直接用 `m.icon` 做 `v-if`**（全条目非空字面量会让 `v-else` 分支的 `m` 被 TS 收窄成 `never`）：改用 `modeIconSrc(m)`（参数类型 `{ readonly icon?: string | undefined }`，非字面量联合，不做真值收窄；有图返回 `assetUrl('/static/ui/' + icon)`，无图返回 `''`）。`lobby.vue` 的 `<image>` 分支补主题类 `lobby__mode-icon--${m.theme}`（`mode-theme.test.ts` 既有断言要求）；**CSS 兜底分支与样式原样保留**。helper 配正/负对照单测（合成 `{ icon: undefined }` 返回 `''`）。 |
| D4 | P1 分类页签 | `GAME_FAMILIES` 增加 `icon` 字段（`family-poker.png` / `family-mahjong.png`），**同步修改 `as const satisfies` 目标类型**（加 `readonly icon: string`，否则 TS2353）；`lobby.vue` 的 `visibleFamilies` computed **透传 `icon: f.icon`**。页签模板用 `familyIconSrc(family)` 守卫并在名称前渲染 `<image class="lobby__family-icon">`，宽高 `$ftl-space-9`（32px）；`flex: 0 0 auto`。页签 `aria-selected` / 计数 / 文案锚点不变。 |
| D5 | P1 更多菜单 | `src/game/ui-icons.ts` 导出 `moreMenuIconSrc(key)` → `tableAsset('ui/icons/more-*.png')`；`MoreMenu.vue` 三个 `.table__art-btn` 内在文案前加 `<image class="table__art-icon">`，按钮增 `gap: $ftl-space-3`；图标 28×28。按钮**文本节点不变**（`button.text()` 仍为「背包/规则/设置」），`disabled` 背包的整按钮 `opacity` 自然作用到图标；不改变按钮顺序/class/事件。 |
| D6 | P2 麻将结算番型 | `ui-icons.ts` 导出 `FAN_ICON_FILES`（规范化基名 → 文件）与 `HU_TYPE_ICON_FILES`（自摸/点炮/抢杠胡）；`fanIconSrc(item)` 先**归一化**：去掉尾部数值后缀 `/[\s]*[+×]\s*\d+$/`，再查规范化表；登记别名映射：`碰碰胡→对对胡`、`龙七对/清七对/清龙七对/双龙七对/三龙七对→七对`、`根（每组）→根`、`杠上开花→杠上花`、`海底捞月→海底`；`自摸` 同时作为番型项映射 `settle-zimo.png`。未登记基名返回 `''`（fail-safe，只显示文字）。**展示文本保留原始 item（含 `+N`/`×N`）**：`HuDisplay { fanItems: Array<{ name, icon }>; fanText: string; type: { label, icon } \| null }`，`fanItems` 的 `name` 是原始 item、`icon = fanIconSrc(item)`；无 items 时 `fanText` 仍为 `得分 N` / `N 番`。删除 `FAN_EMOJI`/`fanEmoji`；事件明细纯文本行去 emoji 前缀后仍用原始 `items.join('+')`。模板保留既有 class 锚点 `.mj-settlement__row-fan`、`.mj-settlement__hu-type`（`<text>` → `<view>`/可含 `<image>`）；样式：`.mj-settlement__row-fan--icons`（`display:flex; flex-wrap:wrap; justify-content:center; align-items:center; gap:2px; max-width:100%; line-height:1.2`）、`.mj-settlement__fan-icon`（28px）、`.mj-settlement__fan-sep`、`.mj-settlement__hu-type`（flex 居中含小图标 14px）。 |
| D7 | P2 档位徽标 | `levelEmblemSrc(index)` → tone = `((trunc(index) % 5) + 5) % 5` → `assetUrl('/static/ui/level-emblem-N.png')`（与既有 `tone-N` 循环同一公式）。放在 `.lobby__level` 内部作为**半透明水印**：`.lobby__level { isolation: isolate; }` + `.lobby__level-emblem { position:absolute; right:$ftl-space-5; bottom:$ftl-space-4; width:40px; height:40px; opacity:0.22; pointer-events:none; z-index:-1; }`（负 z-index 在隔离层叠上下文内画在卡片背景之上、文字之下 ⇒ 不会盖住 `需 ≥…/入场费…` 文案）+ `aria-hidden="true"`。不改卡片类名、tone 色条、文案与点击行为。 |
| D8 | 体积预算 | **不抬高任何既有预算**。主包余量仅 45.4 KiB ⇒ 15 张主包图标经 D1 量化后合计约 **34.4 KiB**（实测目标 ≤ 45.4 KiB，合计后约 757 KiB ≤ 768 KiB）；牌桌 14 张约 **27.2 KiB**（合计后约 356 KiB ≤ 400 KiB）。生成后跑 `asset-budget.test.ts` 实测；若超限优先继续简化图形/降低量化步长档，**不得**缩小 2× 交付尺寸（与 art-brief 2× 要求冲突）也不得改预算常量；ASSETS.md 同步文件数、实测 KiB、来源与授权口径（顺带订正 `back_arrow.png` 漏登）。 |
| D9 | 多端与路径 | 所有新图标经 `assetUrl` / `tableAsset` 生成 URL（`?v=` 版本化）；**不写 CSS `url()`**（避开 App `file://` 与 `art-slots` 闸）；主包图标物理在主包、牌桌图标物理在牌桌分包（不占微信主包 2MB 配额）。模板 `<image mode="aspectFit">`。图标清单 `src/game/ui-icons.json`（`{ "main": [15], "tableIcons": [14] }`）供构建产物级路径闸读取。 |
| D10 | 测试判据 | 新增 `test/ui-icons.test.ts`：① 29 个文件存在、PNG 魔数、RGBA（IHDR color type 6 = 8 bit）、宽高精确匹配 D2、体积 > 512B；② **精确集合断言**：`static/ui/` 下 `mode-*.png`/`family-*.png`/`level-emblem-*.png` 的集合 == 清单 15 张（防孤儿/漏生成）；`pages/table/static/ui/icons/` 目录文件集合 == 14 张；`ui-icons.json` 清单与上述映射一一吻合；③ `GAME_MODES` 每条 `icon` 唯一匹配 `/^mode-[a-z0-9-]+\.png$/`、`GAME_FAMILIES` 2 个 icon 唯一；④ `fanIconSrc` 归一化/别名/真实 payload 形态（`平胡+1`、`清一色×4`、`根（每组）+2`、`杠上花+1`、`海底+1`、`自摸×2`、`碰碰胡+2`、`十三幺×10`、`抢杠胡×1`、裸名）与未知项返回 `''`；漂移测试：映射表与别名的全部键必须在 `MAHJONG_FAN_INFO` 的 label 或显式白名单（含 `十三幺` 等仅见于 shared SX/TDH 标签的项）内；全部别名的值必须落在 `FAN_ICON_FILES` 键内；⑤ `modeIconSrc` / `familyIconSrc` 正负对照（有图/无图/缺键）；⑥ 校验函数对合成坏 PNG（错魔数/错尺寸/colorType 2）报错。SHA-256 去重仅作「字节完全重复」防线（不宣称证明图形语义互异；语义区分靠生成脚本图形定义 + 缩略图目视走查）。组件测试更新：`game-modes-variants` / `mode-theme` / `lobby-modes` / `lobby-mode-families` 断言 `<image>` src 与主题类（保留兜底分支的源码断言 + helper 单测）；`lobby-level-tone` 断言 emblem 的 src 按 tone 循环且 `aria-hidden`；`more-menu` 断言三个按钮内图标 src 且文本不变；`mahjong-settlement-xlch` 夹具改用真实 payload 形态（`平胡+1` 等），断言文本保留原 item、图标 src 逐项匹配、未知项无图标仅文本、事件明细无 emoji。**产物级**：`build:h5` 后 `node scripts/verify-asset-paths.mjs` 增加图标清单腿，断言 29 张在 dist 预期路径存在。 |
| D11 | 授权与溯源 | 新图标为项目原创（矢量脚本生成 + 通道量化），无第三方版权素材/字体；ASSETS.md 登记：来源 `scripts/gen-ui-icons.mjs`、授权「项目原创」、日期 2026-12-23、文件清单与用途。 |
| D12 | 测试基线 | 工作区既有 `test/app-endpoint.test.ts` 在 Windows 环境基线即失败（`SyntaxError`，与本片无关），记录在案不修复；其余 167 文件 / 2371 用例基线通过。 |

## 4. 实现设计

### 4.1 新增文件

- `scripts/gen-ui-icons.mjs`：纯 Node ESM 脚本，`@napi-rs/canvas` 把 SVG 转为像素，经通道量化 +
  自写 PNG 编码（`node:zlib` deflate，不新增依赖）写入上表路径；打印每张体积与合计。
  脚本只写 `apps/client/src/static/ui/` 与 `apps/client/src/pages/table/static/ui/icons/` 下的
  指定文件名，不触碰目录内其它文件。
- `apps/client/src/game/ui-icons.ts`：
  ```ts
  import { assetUrl, tableAsset } from '../asset';
  export type MoreMenuIconKey = 'bag' | 'rules' | 'settings';
  export type IconRef = { readonly icon?: string | undefined };
  export const MORE_MENU_ICON_DIR: string; // 'ui/icons/'
  export const MORE_MENU_ICON_FILES: Readonly<Record<MoreMenuIconKey, string>>;
  export const LEVEL_EMBLEM_FILES: readonly string[]; // 5 项，index 0..4 ⇒ tone 1..5
  export const FAN_ICON_FILES: Readonly<Record<string, string>>; // 规范化基名 → settle 文件
  export const FAN_ICON_ALIASES: Readonly<Record<string, string>>; // 别名 → 规范化基名
  export const HU_TYPE_ICON_FILES: Readonly<Record<string, string>>; // 自摸/点炮/抢杠胡
  export function modeIconSrc(mode: IconRef): string;
  export function familyIconSrc(family: IconRef): string;
  export function moreMenuIconSrc(key: MoreMenuIconKey): string;
  export function fanIconSrc(item: string): string; // 归一化 + 别名；未知返回 ''
  export function huTypeIconSrc(label: string): string; // 未知返回 ''
  export function levelEmblemSrc(index: number): string; // tone = ((trunc(index) % 5) + 5) % 5
  ```
  所有未知/空返回 `''`，不抛错、不拼不存在路径；不写任何规则常量。
- `apps/client/src/game/ui-icons.json`：`{ "main": [15 个主包图标文件名], "tableIcons": [14 个分包图标文件名] }`，
  供 `verify-asset-paths.mjs` 产物级清单腿与 `ui-icons.test.ts` 双向核对。
- `apps/client/test/ui-icons.test.ts`：见 D10。
- `scripts/verify-asset-paths.mjs`：新增「图标清单腿」——读 `ui-icons.json`，断言每张图在 dist
  `static/ui/` 或 `pages/table/static/ui/icons/` 存在；清单为空时直接判失败（防空集合恒绿）。

### 4.2 修改文件

| 文件 | 改动 |
|---|---|
| `apps/client/src/gameModes.ts` | `GameMode.icon` 填 8 个文件名；`GAME_FAMILIES` 加 `icon` 并同步 `satisfies` 目标类型 |
| `apps/client/src/pages/lobby/lobby.vue` | `visibleFamilies` 透传 `icon`；模板：玩法卡改用 `modeIconSrc(m)` 守卫 + 主题类；页签用 `familyIconSrc(family)` + 图标；档位卡加 emblem；样式：`.lobby__family-icon`、`.lobby__level` 加 `isolation: isolate`、`.lobby__level-emblem`；脚本 import `modeIconSrc/familyIconSrc/levelEmblemSrc`（替代直接 import `assetUrl` 如无其它用途） |
| `apps/client/src/components/MoreMenu.vue` | 三个按钮内加 `<image class="table__art-icon">`；`.table__art-btn` 加 gap 与图标尺寸 |
| `apps/client/src/components/MahjongSettlement.vue` | 删除 emoji 映射；结构化 `HuDisplay`；模板渲染图标 + 原样文本；事件明细去 emoji；新增 `.mj-settlement__fan-icon` / `.mj-settlement__fan-sep` / `.mj-settlement__hu-type-icon` 等样式 |
| `apps/client/src/static/ASSETS.md` | 新增图标溯源表、体积实测、文件数订正（含 `back_arrow.png` 登记） |
| `scripts/verify-asset-paths.mjs` | 图标清单腿 |
| 既有测试 | `game-modes-variants`、`mode-theme`、`lobby-modes`、`lobby-mode-families`、`lobby-level-tone`、`more-menu`、`mahjong-settlement-xlch` 适配新契约（保留既有行为断言，不删判别力） |

### 4.3 图标视觉规范（脚本内实现）

- **系列一（P0 玩法徽章）**：圆角方形（rx≈20/80）主题色渐变底（由 `$ftl-color-mode-*` 同色系提亮/压暗），
  内描边白 35%、顶部高光、主体图形白/金 + 轻微底部投影；8 个主体剪影互不相同：
  斗地主（双牌 + 金冠）、跑得快（单牌 + 速度线）、血战到底（麻将牌 + 火焰 + 红点）、
  血流成河（麻将牌 + 水波 + 蓝点）、红中血战（红方牌 + 火焰）、红中血流（红方牌 + 水波）、
  广东推倒胡（倾斜麻将牌 + 星光）、山西麻将（麻将牌 + 山形 + 日）。**不画任何文字**。
- **系列二（P1 页签）**：透明底，无方形底牌；扑克 = 两扇扑克牌（红/蓝花色），麻将 = 三色点麻将牌。
- **系列三（P1 更多菜单）**：透明底白/金图形：背包、打开的书、齿轮。
- **系列四（P2 结算）**：统一深漆圆底 + 金环 + 米白/金剪影（与红金麻将皮肤呼应），11 个图形：
  清一色（三根同色竹条）、七对（2×2 四张牌）、根（根系/芽）、杠上开花（花）、
  海底捞月（月牙 + 水波）、十三幺（环形十二点 + 中心星）、对对胡（三张同牌）、
  平胡（星芒）、抢杠胡（闪电）、自摸（旋涡）、点炮（爆星）。
- **系列五（P2 档位徽标）**：五种 tone 色的切面宝石（玉/蓝宝石/紫晶/琥珀/红宝石），
  半透明水印使用；同一几何形状、只变色。
- 目视走查：生成脚本同时输出 2× / 1× 联系表到 `.superpowers/`（gitignored）供检查，确认无文字、
  主体清晰、风格统一；小尺寸下各图标可区分。

## 5. 测试判据与验证

- 新增 `ui-icons.test.ts` 全绿；受影响 7 个测试文件全绿。
- `corepack pnpm -C apps/client test`（除基线已知失败 `app-endpoint.test.ts` 外全绿）与
  `corepack pnpm -C apps/client run lint`（`vue-tsc --noEmit`）通过。
- `node scripts/gen-ui-icons.mjs` 二次运行产生字节一致输出；`git status` 只有预期文件。
- `asset-budget.test.ts` 预算通过（主包 ≤768 KiB、牌桌 ≤400 KiB）；`ui-tokens.test.ts` /
  `art-slots.test.ts` / `source-boundary.test.ts` 源码闸全绿。
- **产物级验证**：`corepack pnpm -C apps/client run build:h5` 后跑 `node scripts/verify-asset-paths.mjs`
  （含新图标清单腿，29 张均在 dist 预期路径）。
- 目视检查：查看生成联系表（2× / 1×）确认无文字、主体清晰、风格统一。

## 6. 错误处理与边界

- 图标文件缺失/拼错：P0/P1/P2 渲染层有兜底或 FAIL-SAFE —— 玩法卡经 `modeIconSrc` 返回空自动回落
  CSS 字块；页签无 icon 时不渲染图标；结算未知番型只显示文字不显示破图占位（`v-if="item.icon"`）；
  档位徽标为装饰（缺图不影响功能，但 `ui-icons.test.ts` 会提前拦住）。
- 新老数据：结算 `fanDetails.items` 为空/未知名称/裸名/带 `+N` / `×N` 后缀 → 图标按归一化匹配，
  未知只渲染原文；无 items 保持既有 `N 番` / `得分 N` 行为；`events` 中 `抢杠胡` 判定逻辑不变。
- `eventLines` 去 emoji 后文案结构保持 `胡：<玩家> <items.join('+') 或 番数><后缀>`，不改变数值与顺序。
- 多端：全部 `<image>` 绝对路径（经 `assetUrl` / `tableAsset`），不依赖内联 `url()`；
  清缓存依赖版本 query；产物存在性由 `verify-asset-paths.mjs` 图标清单腿保证。
- TypeScript：`modeIconSrc(m)` / `familyIconSrc(f)` 守卫避免 `as const` 收窄成 `never`；
  `GAME_FAMILIES` 的 `satisfies` 同步加 `icon`；`visibleFamilies` 透传 `icon`。

## 7. 风险

- 矢量图标观感与「AI 生成」预期可能有差异；通过统一徽章底形、主题色、2× 渲染与目视走查控制；
  脚本可重复运行，后续可同名替换为 AI/美术成品。
- 主包预算余量小（45.4 KiB）：依靠量化将新增压到 ~34.4 KiB（剩余 ~11 KiB）；若后续再增素材需
  重新评估（或按 U4/D13 先例请用户裁决抬预算）。
- 改动测试断言较多：逐条保留原始行为判据，只调整「图标载体」相关断言，避免假绿。
- 结算番型标签来自服务端配置：新增/自定义番名不在映射表内时只显示文字（无图标），不影响功能。

## 8. 涉及文件

- 新增：`docs/superpowers/specs/2026-12-23-ui-icon-set-design.md`、`docs/superpowers/plans/2026-12-23-ui-icon-set.md`、
  `scripts/gen-ui-icons.mjs`、`apps/client/src/game/ui-icons.ts`、`apps/client/src/game/ui-icons.json`、
  `apps/client/test/ui-icons.test.ts`、29 张 PNG。
- 修改：`apps/client/src/gameModes.ts`、`apps/client/src/pages/lobby/lobby.vue`、
  `apps/client/src/components/MoreMenu.vue`、`apps/client/src/components/MahjongSettlement.vue`、
  `apps/client/src/static/ASSETS.md`、`scripts/verify-asset-paths.mjs`、相关 7 个测试文件。

## 9. 审查记录

### 设计对抗审查（独立 reviewer，2026-12-23）

结论：**阻断 2 / 高 5 / 低 3**；已全部处置并回填本 spec：

| 级别 | 发现 | 处置 |
|---|---|---|
| 阻断 B1 | 主包预算基线错误：ASSETS.md 写 574 KiB，实际磁盘 17 文件 / 722.6 KiB（含漏登 `back_arrow.png`），余量仅 45.4 KiB；原原型主包 72.5 KiB 必超 768 KiB；D8「缩小尺寸」与 2× 要求冲突 | 订正 §1 基线；D1 增加通道量化 + 自写 PNG 编码（主包 15 张压到 ~34.4 KiB，实测 ≤45.4）；D2 保持全部 2×；D8 明确不得缩小 2×、不得改预算，优先简化/量化；ASSETS.md 顺带订正计数与 `back_arrow.png` 登记 |
| 阻断 B2 | `FAN_ICON_FILES` 裸名键与真实 payload（`平胡+1` / `清一色×4` / `根（每组）+2` / `杠上花+1` / `海底+1` / `十三幺×10` 等）不匹配，现有测试夹具全是裸名会假绿；标签别名 `杠上花`/`杠上开花`/`海底`/`海底捞月`/`根（每组）` | D6 增加归一化（去尾部 `[+×]数字`）+别名表+`自摸`番型项；展示保留原始 item；D10 夹具改真实形态、加归一化/别名单测与 `MAHJONG_FAN_INFO` 漂移测试；§1 现状描述订正 |
| 高 H1 | 8 条 `icon` 改非空字面量后 `v-else` 中 `m` 被 TS 收窄为 `never`，`vue-tsc` 红；纯源码断言不证明兜底可渲染 | 新增 `modeIconSrc`/`familyIconSrc` helper 做 `v-if` 守卫（不触发收窄）+ 合成对象正负对照单测 |
| 高 H2 | `GAME_FAMILIES` 的 `satisfies` 目标缺 `icon` 会 TS2353 | D4 明确同步修改 `satisfies` 目标类型 |
| 高 H3 | `visibleFamilies` 只映射 `{id,name,count}`，页签拿不到 `icon` | D4 与 §4.2 明确透传 `icon: f.icon` |
| 高 H4 | spec 受影响测试清单漏 `game-modes-variants.test.ts` | §4.2 / D10 补入并写明期望形态 |
| 高 H5 | 运行时拼接 URL 缺少产物级验证（jsdom 不加载图） | 新增 `ui-icons.json` 清单 + 扩展 `verify-asset-paths.mjs` 图标清单腿；§5 加入 `build:h5` 后产物校验硬性步骤 |
| 低 L1 | D7「DOM 顺序放在文字前避免盖字」层叠理由不成立（绝对定位后代画在同级文字之上） | 改为 `.lobby__level { isolation: isolate; }` + emblem `z-index: -1`，卡内文字之下、背景之上 |
| 低 L2 | 番型图标 24px 小于 26px 文字；多番换行/窄列细节缺失 | 番型图标改 **28px 显示 / 56×56 资产**；CSS 写全 `flex-wrap/justify-content/max-width/gap/line-height`；胡牌类型图标 14px |
| 低 L3 | SHA-256 互异不证明图形语义互异；生成脚本写入范围无自证 | D10 增加精确目录集合断言（防孤儿/漏生成），SHA 仅称「字节重复防线」，语义区分以脚本图形定义 + 联系表目视走查为判据 |

### 计划对抗审查（独立 reviewer，2026-12-23）

结论：**阻断 2 / 高 2 / 低 7**；已全部处置并修订 plan（详见 plan 的「计划审查记录」）：
Task 1 测试范围与任务边界解耦（`GAME_MODES`/`GAME_FAMILIES` 一致性断言移入 Task 2/3）、漂移白名单补
`十三幺` 并断言别名值落键、番型分隔符置于项前 + 多 item 夹具、`hu.type`/fan 分支守卫与「仅 fan / 仅 type」
夹具、真实 payload 形态/别名归一化、`mode-*` 连字符命名列表、`SRC_ROOT` 读盘、脚本路径用
`import.meta.url` 推导、verify 清单形状校验、注释/计数收口。

### 代码审查（独立 reviewer，`b15e874..d47b974`）

结论：**Critical 0 / Important 0 / Minor 5**，已全部处置：

1. 负对照未走同一尺寸判据 → 抽出共享 `iconProblems(fileName, buf)`（魔数/位深/RGBA/精确尺寸/体积/
   四角透明），正例与四个负例共用同一判据；
2. 事件明细 emoji 断言范围漏 U+1F0CF → 改为对全部行断言 `\p{Extended_Pictographic}` 不命中；
3. 映射表未防原型链键（`toString`/`__proto__` 可拼坏 URL）→ `hasKey` 自有键守卫；
   `levelEmblemSrc` 非有限数返回 `''`；补正负对照测试；
4. 未校验透明底 → 测试内置最小 PNG 解码器（RGBA/filter 0–4）断言四角 alpha=0，并构造不透明角
   负对照样本自证判据；
5. 过时注释与文档状态 → Task 7 一并收口（`uni.scss`、`browser-e2e.mjs`、`asset-budget.test.ts`、
   `mode-theme.test.ts`、本 spec / plan 状态）。
   另：真实页面截图未走查（本环境未做真浏览器走查），以联系表 + H5 构建产物清单腿为视觉/产物判据。

### 验证记录（2026-12-23，提交 `7ffdc64..d47b974`）

- `corepack pnpm -C apps/client test`：168 passed / 1 failed（基线已知 `app-endpoint.test.ts` Windows
  `SyntaxError`，与本片无关）/ 2 skipped；Tests 2391 passed / 2 skipped（基线 2371 + 本片新增 20）。
- `corepack pnpm -C apps/client run lint`（`vue-tsc --noEmit`）：通过。
- `corepack pnpm -C apps/client run build:h5` → `node scripts/verify-asset-paths.mjs`：全部通过
  （图标清单腿 29 张：主包 15 + 牌桌 14 均在产物）。
- `node scripts/gen-ui-icons.mjs` 二次运行字节一致；主包 `static/ui` 32 文件 757.0 KiB ≤ 768；
  牌桌 `table/ui` 16 文件 356.1 KiB ≤ 400。
- 目视：联系表 2×/1× 与抽样原图确认透明底、无文字、风格统一（`.superpowers/ui-icons/preview/`，
  gitignored）。
- 未推送、未合 `master`、未部署；工作区仅剩既有 `M AGENTS.md`。

