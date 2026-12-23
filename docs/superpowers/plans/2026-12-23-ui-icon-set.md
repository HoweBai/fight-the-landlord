# UI 图标补齐 P0–P2 实现计划

- 日期：2026-12-23
- 基线：`dev` @ `b15e874`
- 设计 spec：`docs/superpowers/specs/2026-12-23-ui-icon-set-design.md`（已按设计对抗审查修订）
- 状态：已实现（Task 0–7 完成，含设计/计划/代码审查与全量验证；见文末）

## Global Constraints

- 纯客户端素材/展示层改动：**不改** `packages/protocol` / 服务端 / robot / config / admin /
  conformance；不改布局结构、不新增页面、不引入动效、不改配色令牌、不改主按钮贴图纪律。
- 图标一律走 `<image>` + `assetUrl()` / `tableAsset()`；**不写 CSS `url()`**（App `file://`
  与 `art-slots.test.ts`）；素材不画任何文字；PNG RGBA 透明底、2× 设计像素（**不缩尺寸**）。
- 不动现有牌面/麻将牌/头像/底图/logo；不替换 `🔒 结算中…` emoji；不改任何数值/规则判断；
  `source-boundary` 禁词与哑终端边界不触碰。
- 预算不得抬高：主包 `static/ui` 实测基线 722.6 KiB / 预算 768 KiB（余量 45.4 KiB，含漏登的
  `back_arrow.png`）；牌桌 `ui` 实测 328.9 KiB / 预算 400 KiB。新增图标靠通道量化压体积
  （实测目标主包 34.4 KiB、牌桌 27.2 KiB）；超限优先简化/量化，不改预算常量、不缩 2× 尺寸。
- 保留既有稳定 class/锚点：`.lobby__mode-icon`（含 `--<theme>`/`--fallback`）、
  `.lobby__family-tab`、`.lobby__level`、`.table__art-btn`、`.mj-settlement__row-fan`、
  `.mj-settlement__hu-type`、`.mj-settlement__event`；按钮文本节点与顺序不变。
- 不触碰工作区既有 `M AGENTS.md`；每次提交只 `git add` 本片文件。不推送、不合 `master`、不部署。
- 每个任务严格 TDD：写失败测试 → 跑红 → 最小实现 → 跑绿 → 更新 plan 勾选 → 提交。
- 提交信息末尾：`Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`
- 命令（本机 pnpm 需经 corepack）：定向测试
  `corepack pnpm -C apps/client exec vitest run test/<file>.test.ts`；全量测试
  `corepack pnpm -C apps/client test`；类型检查 `corepack pnpm -C apps/client run lint`。
- 已知基线失败（与本片无关，不修）：`apps/client/test/app-endpoint.test.ts` 在本机 Windows
  基线即 `SyntaxError`（其余 167 文件 / 2371 用例通过）。
- 实现中如发现与本 spec 冲突的新事实：先停下改 spec / 回退，不静默偏离。

Task 0（开工前单独提交）：spec + plan（含审查记录）先入库；后续每任务只提交本任务文件 + plan 勾选。

---

## Task 1：图标资源 + 生成脚本 + 集中映射 + 素材机械闸 + 产物级清单腿

- 状态：[x] 已完成

**Files**

- Create: `scripts/gen-ui-icons.mjs`（由原型 `.superpowers/ui-icons/gen.mjs` 提升；仓库根与输出路径用
  `import.meta.url`/`fileURLToPath` 推导；含通道量化 RGB 步长 8 / alpha 步长 16 + 自写 PNG 编码
  zlib level 9；settle 图标 56×56；联系表写 `.superpowers/ui-icons/preview/`）
- Create: 29 张 PNG（spec D2）
  - 主包 `apps/client/src/static/ui/`：`mode-{ddz,xzdd,xlch,xzdd-hz,xlch-hz,tdh,sx,pdk}.png`（80×80）、
    `family-{poker,mahjong}.png`（64×64）、`level-emblem-{1..5}.png`（80×80）
  - 牌桌分包 `apps/client/src/pages/table/static/ui/icons/`：`more-{bag,rules,settings}.png`（56×56）、
    `settle-{qingyise,qidui,gen,gangshangkaihua,haidilaoyue,shisanyao,duiduihu,pinghu,qiangganghu,zimo,dianpao}.png`（56×56）
- Create: `apps/client/src/game/ui-icons.ts`
- Create: `apps/client/src/game/ui-icons.json`（`{ "main": [15], "tableIcons": [14] }`）
- Create: `apps/client/test/ui-icons.test.ts`
- Update: `scripts/verify-asset-paths.mjs`（新增图标清单腿）
- Update: `apps/client/src/static/ASSETS.md`

**Interfaces**

```ts
// apps/client/src/game/ui-icons.ts
import { assetUrl, tableAsset } from '../asset';
export type MoreMenuIconKey = 'bag' | 'rules' | 'settings';
export type IconRef = { readonly icon?: string | undefined };
export const MORE_MENU_ICON_DIR: string; // 'ui/icons/'
export const MORE_MENU_ICON_FILES: Readonly<Record<MoreMenuIconKey, string>>;
export const LEVEL_EMBLEM_FILES: readonly string[]; // ['level-emblem-1.png'..'level-emblem-5.png']
export const FAN_ICON_FILES: Readonly<Record<string, string>>; // 规范化基名 → settle 文件
export const FAN_ICON_ALIASES: Readonly<Record<string, string>>; // 别名 → 规范化基名
export const HU_TYPE_ICON_FILES: Readonly<Record<string, string>>; // 自摸/点炮/抢杠胡
export function modeIconSrc(mode: IconRef): string;
export function familyIconSrc(family: IconRef): string;
export function moreMenuIconSrc(key: MoreMenuIconKey): string;
export function fanIconSrc(item: string): string; // 去尾部 /[\s]*[+×]\s*\d+$/ + 别名；未知 ''
export function huTypeIconSrc(label: string): string;
export function levelEmblemSrc(index: number): string; // tone = ((trunc(index) % 5) + 5) % 5
```

- `FAN_ICON_FILES` 规范化基名（10 项）：`平胡→settle-pinghu.png`、`对对胡→settle-duiduihu.png`、
  `清一色→settle-qingyise.png`、`七对→settle-qidui.png`、`根→settle-gen.png`、
  `杠上花→settle-gangshangkaihua.png`、`海底→settle-haidilaoyue.png`、
  `十三幺→settle-shisanyao.png`、`抢杠胡→settle-qiangganghu.png`、`自摸→settle-zimo.png`。
- `FAN_ICON_ALIASES`：`碰碰胡→对对胡`、`龙七对/清七对/清龙七对/双龙七对/三龙七对→七对`、
  `根（每组）→根`、`杠上开花→杠上花`、`海底捞月→海底`。
- `HU_TYPE_ICON_FILES`：`自摸→settle-zimo.png`、`点炮→settle-dianpao.png`、`抢杠胡→settle-qiangganghu.png`。
- `modeIconSrc(m)`：`m.icon ? assetUrl(\`/static/ui/${m.icon}\`) : ''`；`familyIconSrc` 同形；
  参数类型为 `IconRef`（非字面量联合）⇒ 模板 `v-if="modeIconSrc(m)"` 不触发 TS 收窄。

**步骤**

1. 写 `test/ui-icons.test.ts`（红；读盘统一复用 `helpers/source-scan.ts` 的 `SRC_ROOT`，不用
   `import.meta.url`——jsdom 下会抛 `TypeError`）：
   - PNG 辅助：校验魔数/IHDR width/height/colorType === 6/体积；对合成坏样本（错魔数/错尺寸/
     colorType 2）必须报错（正负对照）；
   - 主包 15 张：文件存在、80×80（mode/level）或 64×64（family）、RGBA、> 512B；
     `static/ui/` 下匹配 `/^(mode|family|level-emblem)-.*\.png$/` 的**精确集合** == 15 张清单；
   - 分包 14 张：`pages/table/static/ui/icons/` 目录**精确集合** == 14 张（3 more 56×56 +
     11 settle 56×56）；29 张 SHA-256 互不相同（仅防字节重复）；
   - `ui-icons.json` 的 `main` / `tableIcons` 与上述精确集合一致，且与 `ui-icons.ts` 的
     `LEVEL_EMBLEM_FILES` / `MORE_MENU_ICON_FILES` / `FAN_ICON_FILES` / `HU_TYPE_ICON_FILES`
     并集一致（**不在 Task 1 断言 `GAME_MODES`/`GAME_FAMILIES`**：它们的 icon 数据在 Task 2/3 才填）；
   - `fanIconSrc`：真实 payload 形态 `平胡+1`、`清一色+4`、`清一色×4`、`根+1`、`根（每组）+2`、
     `杠上花+1`、`杠上开花×2`、`海底+1`、`海底捞月+1`、`自摸×2`、`碰碰胡+2`、`龙七对+4`、
     `十三幺×10`、`抢杠胡×1`、裸名 `平胡` 均命中对应完整 src
     `/pages/table/static/ui/icons/settle-*.png`；未知 `鸡胡×1`、`点数×3`、空串返回 `''`；
   - 漂移测试：`FAN_ICON_FILES` 与 `FAN_ICON_ALIASES` 的全部键，要么存在于 protocol
     `MAHJONG_FAN_INFO` 的 `label` 集合，要么在显式白名单
     `['海底捞月', '杠上开花', '碰碰胡', '龙七对', '清七对', '清龙七对', '双龙七对', '三龙七对', '十三幺']`
     内（`十三幺` 等仅见于 shared 的 SX/TDH 标签，client 不能 import shared，故白名单显式登记）；
     `FAN_ICON_ALIASES` 的全部**值**必须在 `FAN_ICON_FILES` 键内；
   - `modeIconSrc({ icon: 'mode-ddz.png' })` = `/static/ui/mode-ddz.png`；`{ icon: undefined }` / `{}` = `''`；
     `familyIconSrc` 同形；`moreMenuIconSrc('bag')`、`huTypeIconSrc('自摸'|'点炮'|'抢杠胡')` 与未知返回 `''`、
     `levelEmblemSrc(0/4/5)` 值断言。
   - 注：此时 `ui-icons.ts`/`ui-icons.json`/资源文件尚无 ⇒ 红。
2. 写 `scripts/gen-ui-icons.mjs` 并运行生成 29 张 PNG；复核主包 15 张合计 ≈34.4 KiB（≤45.4）、
   牌桌 14 张 ≈27.2 KiB（≤71.1）；二次运行字节一致；联系表 2×/1× 目视检查。
3. 写 `ui-icons.ts` 与 `ui-icons.json`；更新 `ASSETS.md`（新增图标溯源表：来源脚本 / 项目原创授权 /
   日期 / 尺寸 / 用途 / 实测 KiB；订正主包 `ui/` 文件数为 32、实测值并登记 `back_arrow.png`；
   牌桌 `ui/` 文件数更新为 16〔bg_table.png + mahjong-table/Z_bg_bottom.png + icons/ 14〕与实测值）。
4. 扩展 `scripts/verify-asset-paths.mjs`：图标清单路径相对脚本自身定位
   （`new URL('../apps/client/src/game/ui-icons.json', import.meta.url)`）；校验 JSON 形状
   （`main`/`tableIcons` 必须是非空字符串数组、无重复、文件名不含 `/`）；断言 `main` 每张在
   `dist/static/ui/<file>`、`tableIcons` 每张在 `dist/pages/table/static/ui/icons/<file>` 存在；
   缺失/坏形状直接失败（不得空集合恒绿）。
5. 跑 `ui-icons.test.ts` + `asset-budget.test.ts` 绿；`node scripts/gen-ui-icons.mjs` 二次运行无 diff。
6. 提交：`feat(client): 补齐 P0–P2 图标素材、映射与产物级清单（Task 1）`。

---

## Task 2：P0 大厅玩法卡图标接线

- 状态：[x] 已完成

**Files**

- Update: `apps/client/src/gameModes.ts`：8 条 `icon` 显式映射（顺序同 `GAME_MODES`）：
  `doudizhu→mode-ddz.png`、`mahjong:xzdd→mode-xzdd.png`、`mahjong:xlch→mode-xlch.png`、
  `mahjong:xzdd_hz→mode-xzdd-hz.png`、`mahjong:xlch_hz→mode-xlch-hz.png`、`mahjong:tdh→mode-tdh.png`、
  `mahjong:sx→mode-sx.png`、`paodekuai→mode-pdk.png`（连字符，不是下划线；`iconChar` 保留；
  文件头 `icon` 注释去掉「片③ 没有图标素材」陈旧表述）
- Update: `apps/client/src/pages/lobby/lobby.vue`（import `modeIconSrc`；`<image v-if="modeIconSrc(m)"`
  + 主题类 `:class="\`lobby__mode-icon--${m.theme}\`"` + `:src="modeIconSrc(m)"`；保留 `v-else` 兜底）
- Update: `apps/client/test/game-modes-variants.test.ts`、`mode-theme.test.ts`、`lobby-modes.test.ts`、
  `lobby-mode-families.test.ts`、`ui-icons.test.ts`

**步骤**

1. 更新测试断言（红）：
   - `ui-icons.test.ts` 追加：`GAME_MODES.map(m => m.icon)` 等于上述 8 个文件名且唯一，且全部在
     `ui-icons.json` 的 `main` 清单内；
   - `game-modes-variants.test.ts:74`：麻将每条 `card.icon` 匹配 `/^mode-[a-z0-9-]+\.png$/`（仍显式写在条目上）；
   - `mode-theme.test.ts`：用例名去掉「icon 仍为 undefined」；GAME_MODES 每条 `icon` 唯一且匹配文件名；
     渲染断言改为卡片内存在 `.lobby__mode-icon--<theme>` 且 `src === \`/static/ui/${m.icon}\``、
     不含 `lobby__mode-icon--fallback`、无 `.lobby__mode-icon-char`；新增源码级断言模板含
     `modeIconSrc(m)` 守卫与 `v-else` 兜底分支（含 `m.iconChar`）；
   - `lobby-modes.test.ts:207-208`：旧服务端单卡断言图片 `src === '/static/ui/mode-ddz.png'`、无兜底字
     （原注释「缺素材时图标位走 CSS 兜底」改为素材已接入、兜底保留）；
   - `lobby-mode-families.test.ts:394/398`：流/跑卡片断言 `src` 为 `mode-xlch.png` / `mode-pdk.png`。
2. 跑上述测试红。
3. 实现：`gameModes.ts` 填 8 个 icon；`lobby.vue` 模板改用 `modeIconSrc(m)` 守卫 + 主题类。
4. 跑绿 + `corepack pnpm -C apps/client run lint`（重点确认 `v-else` 的 `m.iconChar` 不再被收窄为 `never`）。
5. 提交：`feat(client): 大厅玩法卡接入主题图标（P0）`。

---

## Task 3：P1 大厅玩法分类页签图标

- 状态：[x] 已完成

**Files**

- Update: `apps/client/src/gameModes.ts`（`GAME_FAMILIES` 加 `icon`；`satisfies` 目标加 `readonly icon: string`）
- Update: `apps/client/src/pages/lobby/lobby.vue`（import `familyIconSrc`；`visibleFamilies` 映射透传
  `icon: f.icon`；页签模板在 `.lobby__family-name` 前加
  `<image v-if="familyIconSrc(family)" class="lobby__family-icon" :src="familyIconSrc(family)" mode="aspectFit" />`；
  样式 `.lobby__family-icon { flex: 0 0 auto; width: $ftl-space-9; height: $ftl-space-9; }`）
- Update: `apps/client/test/lobby-mode-families.test.ts`、`ui-icons.test.ts`

**步骤**

1. 测试（红）：`ui-icons.test.ts` 追加 `GAME_FAMILIES.map(f => f.icon)` = `['family-poker.png','family-mahjong.png']`
   且都在 `main` 清单内；`lobby-mode-families.test.ts` 断言 `GAME_FAMILIES` icon 顺序；页签测试断言
   两个页签各含 `.lobby__family-icon`，src 为 `/static/ui/family-poker.png` / `family-mahjong.png`；
   既有名称/计数/aria 断言保留。
2. 跑 `lobby-mode-families.test.ts` / `ui-icons.test.ts` 红。
3. 实现：`GAME_FAMILIES` 加 `icon` 并改 `satisfies`；`visibleFamilies` 透传 `icon`；模板与 CSS。
4. 跑绿 + `lint`。
5. 提交：`feat(client): 大厅分类页签补图标（P1）`。

---

## Task 4：P1 牌桌「更多」菜单图标

- 状态：[x] 已完成

**Files**

- Update: `apps/client/src/components/MoreMenu.vue`（import `moreMenuIconSrc`；三个按钮内文案前加
  `<image class="table__art-icon" :src="moreMenuIconSrc('bag'|'rules'|'settings')" mode="aspectFit" />`；
  CSS：`.table__art-btn { gap: $ftl-space-3; }`、`.table__art-icon { flex: 0 0 auto; width: 28px; height: 28px; }`）
- Update: `apps/client/test/more-menu.test.ts`

**步骤**

1. 测试（红）：打开弹层后三个 `.table__art-btn` 的 `.text()` 仍为 `['背包','规则','设置']`，且每个
   按钮内恰有一张 `.table__art-icon`，src 依次为
   `/pages/table/static/ui/icons/more-{bag,rules,settings}.png`；背包仍 `disabled`。
2. 跑 `more-menu.test.ts` 红。
3. 实现模板与 CSS（文本节点保持裸文本，不包 `<text>`；图标放文案前）。
4. 跑绿 + `lint`。
5. 提交：`feat(client): 牌桌更多菜单补入口图标（P1）`。

---

## Task 5：P2 麻将结算番型 / 胡牌类型图标

- 状态：[x] 已完成

**Files**

- Update: `apps/client/src/components/MahjongSettlement.vue`
- Update: `apps/client/test/mahjong-settlement-xlch.test.ts`

**步骤**

1. 测试（红），夹具改**真实 payload 形态**并更新/新增断言（图标 src 断言写全
   `/pages/table/static/ui/icons/settle-*.png`；`.mj-settlement__hu-type` 文本比较沿用
   `replace(/\s+/g, '')`）：
   - `multiHuSettlement`：`fanDetails.items` 改为 `['平胡+1']`、`['对对胡+2']`、`['清一色+4']`
     （events items 同步）；座位 1 两次胡 —— `.mj-settlement__row-fan` 文本 `['平胡+1','对对胡+2']`，
     各自含 `.mj-settlement__fan-icon`，src `settle-pinghu.png` / `settle-duiduihu.png`；
     `.mj-settlement__hu-type` 文本 `['自摸','点炮']`，图标 `settle-zimo.png` / `settle-dianpao.png`；
     座位 2：`清一色+4` + `settle-qingyise.png`；
   - `xzdd` 单胡：`平胡+1` + 图标；类型 `自摸` + 图标；
   - 新增多 item 夹具：`fanDetails.items: ['平胡+1','根+1']`（events 同步）⇒ `.mj-settlement__fan-name`
     文本 `['平胡+1','根+1']`、容器 `.text()`（去空白）= `平胡+1+根+1`、两个图标 `settle-pinghu.png`
     / `settle-gen.png`（**分隔符在项前，项间恰一个 `+`、尾部无 `+`**）；
   - 新增别名/后缀组合：`根（每组）+2`→gen、`杠上花+1`→gangshangkaihua、`自摸×2`→zimo、
     `碰碰胡+2`→duiduihu、`龙七对+4`→qidui、`十三幺×10`→shisanyao；
   - 新增 `items:['抢杠胡+1']` 且 `fromSeat` 非 null 的 hu 事件 ⇒ 类型小标文本 `抢杠胡`、图标
     `settle-qiangganghu.png`；
   - 新增未知番型项（`鸡胡×1`）无 `.mj-settlement__fan-icon` 只渲染原文、不抛错；
   - 新增「仅 fan / 仅 type」：`events: []` + `fanDetails` 非空 ⇒ 行内渲染 fan、无 `.mj-settlement__hu-type`
     且不报错；`fanDetails: []` + hu event ⇒ 渲染 type、无 `.mj-settlement__row-fan` 且不报错；
   - `fanDetails.items: []` 时仍显示 `N 番` / `得分 N`（sx）文本；
   - 事件明细（展开后 `.mj-settlement__event`）不含 emoji，仍以 `胡：` 开头并包含 `平胡+1` 原文。
2. 跑 `mahjong-settlement-xlch.test.ts` 红（另跑 `mahjong-sx-client.test.ts`、`mahjong-tdh-client.test.ts`
   确认未知番型回落不破）。
3. 实现 `MahjongSettlement.vue`：
   - 删除 `FAN_EMOJI`/`fanEmoji`，import `fanIconSrc, huTypeIconSrc`；
   - `HuDisplay { fanItems: Array<{ name: string; icon: string }>; fanText: string; type: { label: string; icon: string } | null }`；
   - `huEntriesBySeat` 结构化：`d.items` → `fanItems = d.items.map(name => ({ name, icon: fanIconSrc(name) }))`，
     空 items → `fanText = isSx ? \`得分 ${d.fan}\` : \`${d.fan} 番\``；type 的 icon 改 `huTypeIconSrc(...)`；
   - `eventLines` 去 emoji 前缀（`e.items.join('+')`），数值/后缀不变；
   - 模板**完整形态**（注意守卫与分隔符顺序）：
     ```html
     <view
       v-if="hu.fanItems.length > 0"
       class="mj-settlement__row-fan mj-settlement__row-fan--icons"
     >
       <template v-for="(item, ii) in hu.fanItems" :key="`fan-${ii}`">
         <text v-if="ii > 0" class="mj-settlement__fan-sep">+</text>
         <image
           v-if="item.icon"
           class="mj-settlement__fan-icon"
           :src="item.icon"
           mode="aspectFit"
         />
         <text class="mj-settlement__fan-name">{{ item.name }}</text>
       </template>
     </view>
     <text v-else-if="hu.fanText" class="mj-settlement__row-fan">{{ hu.fanText }}</text>
     <view v-if="hu.type" class="mj-settlement__hu-type">
       <image
         v-if="hu.type.icon"
         class="mj-settlement__hu-type-icon"
         :src="hu.type.icon"
         mode="aspectFit"
       />
       <text>{{ hu.type.label }}</text>
     </view>
     ```
   - CSS：`.mj-settlement__row-fan--icons { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 2px; max-width: 100%; line-height: 1.2; }`、
     `.mj-settlement__fan-icon { flex: 0 0 auto; width: 28px; height: 28px; }`、
     `.mj-settlement__fan-sep { color: rgba($ftl-color-on-primary, 0.45); }`、
     `.mj-settlement__hu-type { display: flex; align-items: center; justify-content: center; gap: 2px; }`、
     `.mj-settlement__hu-type-icon { flex: 0 0 auto; width: 14px; height: 14px; }`（不写 `1px`/hex/rpx）。
4. 跑上述测试绿 + `lint`。
5. 提交：`feat(client): 麻将结算番型/胡牌类型图标（P2）`。

---

## Task 6：P2 大厅底分档位卡徽标水印

- 状态：[x] 已完成

**Files**

- Update: `apps/client/src/pages/lobby/lobby.vue`（import `levelEmblemSrc`；模板 `.lobby__level` 内加
  `<image class="lobby__level-emblem" :src="levelEmblemSrc(index)" mode="aspectFit" aria-hidden="true" />`；
  CSS：`.lobby__level` 加 `isolation: isolate;`、新增
  `.lobby__level-emblem { position: absolute; right: $ftl-space-5; bottom: $ftl-space-4; width: 40px; height: 40px; opacity: 0.22; pointer-events: none; z-index: -1; }`）
- Update: `apps/client/test/lobby-level-tone.test.ts`

**步骤**

1. 测试（红）：首条测试追加 —— 每张 `.lobby__level` 含恰一个 `.lobby__level-emblem`，src 按
   `expected[i]` 等于 `/static/ui/level-emblem-${expected[i]}.png`，`aria-hidden="true"`；tone 色条/类
   断言不变；`toneProblems` 源码检查（`.lobby__level` 仍需 `position: relative`/`overflow: hidden`/
   min-height 等）不得被新规则破坏。
2. 跑 `lobby-level-tone.test.ts` 红。
3. 实现模板 + CSS（isolation + 负 z-index 使水印位于文字之下、卡片背景之上）。
4. 跑绿 + `lint`。
5. 提交：`feat(client): 大厅档位卡补色调徽标水印（P2）`。

---

## Task 7：代码审查处置 + 全量验证 + 文档收口

- 状态：[x] 已完成

1. 独立 reviewer 审 `BASE..HEAD` diff，对照 spec/plan 逐条核对（Critical/Important 必须修，Minor 登记或顺手修）。
2. 修复后补/改测试，跑受影响测试。
3. 全量验证：
   - `corepack pnpm -C apps/client test`（预期：除基线 `app-endpoint.test.ts` 外全绿）；
   - `corepack pnpm -C apps/client run lint`；
   - `corepack pnpm -C apps/client run build:h5` → `node scripts/verify-asset-paths.mjs`（含图标清单腿）；
   - `node scripts/gen-ui-icons.mjs` 二次运行无 diff；`git status` 只有本片文件；
   - 目视联系表（2×/1×）；如环境有 headless 浏览器则补真实页面截图走查，否则如实说明以联系表 +
     H5 构建产物为视觉判据。
4. 更新 spec/plan 状态与审查记录、ASSETS.md 实测数字；顺手清理过时注释（如 `uni.scss` 的
   `static/ui/` 文件数、`lobby-modes.test.ts` 注释、`browser-e2e.mjs` 的「图标兜底首字」注释）；
   提交：`docs: 图标片验证与审查记录`。
5. 向用户交付报告（变更、验证证据、提交 SHA、未推送/未部署说明、已知边界）。

---

## 计划审查记录（独立 reviewer，2026-12-23）

结论：**阻断 2 / 高 2 / 低 7**；已全部处置并修订本计划 + 同步 spec：

| 级别 | 发现 | 处置 |
|---|---|---|
| 阻断 P-B1 | Task 1 的 `ui-icons.test.ts` 断言 `GAME_MODES`/`GAME_FAMILIES` 与清单并集一致，但数据在 Task 2/3 才改 ⇒ Task 1 永远红 | 改为 Task 1 只核对「磁盘精确集合 ↔ `ui-icons.json` ↔ `ui-icons.ts` 映射表」；`GAME_MODES`/`GAME_FAMILIES` 一致性断言分别移入 Task 2 / Task 3 的测试步骤 |
| 阻断 P-B2 | 漂移测试白名单漏 `十三幺`（protocol `MAHJONG_FAN_INFO` 无此 label，来自 shared SX/TDH，client 不可 import）⇒ 测试永远红 | 白名单补 `十三幺` 并注明来源原因；同时断言别名值都在 `FAN_ICON_FILES` 键内 |
| 高 P-H1 | 番型分隔符位置写反（会渲染成 `平胡+1根+1+`），且夹具每胡只有单 item 覆盖不到 | 模板明确把 `v-if="ii > 0"` 的 `+` 放在项前；新增多 item 夹具断言文本 `平胡+1+根+1` 与 `.mj-settlement__fan-name` 列表 |
| 高 P-H2 | Task 5 模板遗漏 `hu.type` 外层可空守卫与 fan 分支守卫（strict 下 TS18047 / 仅 type 行渲染空 fan 容器） | Task 5 写出完整模板片段：fan `v-if="hu.fanItems.length > 0"` / `v-else-if="hu.fanText"`；type 外层 `v-if="hu.type"`；新增「仅 fan / 仅 type」夹具测试 |
| 低 P-L1 | 牌桌图标实测 27.2 KiB（plan 写 28.2）；`mode-*` 名字未列全（连字符 vs 下划线） | 预算数字订正为 27.2；Task 2 显式列出 8 个文件名映射（`mode-xzdd-hz.png` 等连字符） |
| 低 P-L2 | 测试文件读盘用 `import.meta.url` 在 jsdom 会抛错 | Task 1 写明复用 `helpers/source-scan.ts` 的 `SRC_ROOT` |
| 低 P-L3 | 别名/胡型测试不足 | 补 `huTypeIconSrc` 点炮/抢杠胡/未知、别名值落键、`抢杠胡+1` 类型小标图标断言；图标 src 断言写全路径；hu-type 文本比较沿用去空白 |
| 低 P-L4 | 56×56 资产显示 14px = 4× 取样，与 2× 不完全一致 | spec D2 注明「同文件复用按 4× 取样」 |
| 低 P-L5 | 生成脚本/verify 脚本路径依赖 cwd；verify 清单需形状校验 | 生成脚本用 `import.meta.url`/`fileURLToPath` 推导根路径；verify 清单路径相对脚本定位，校验非空数组/无重复/无 `/`，坏形状直接失败 |
| 低 P-L6 | 多处注释/文档计数过期（ASSETS.md 牌桌 ui 文件数、uni.scss:399、gameModes.ts:47、mode-theme 用例名、lobby-modes 行引用、browser-e2e 注释） | Task 1 / Task 7 同步订正（牌桌 ui 加图标后 16 个文件；主包 ui 32 个） |
| 低 P-L7 | Task 6 徽标层叠需真机确认 | Task 7 验证加入：有 headless 浏览器则截图走查，否则如实以联系表 + H5 构建产物为判据 |

## 完成与验证记录（2026-12-23）

- 提交序列：`7ffdc64`（spec+plan）→ `b36c32d`（Task 1 素材/映射/清单腿）→ `8e089e6`（Task 2 P0）→
  `8d82754`（Task 3 P1 页签）→ `f57ab3d`（Task 4 P1 更多菜单）→ `e86d63e`（Task 5 P2 结算）→
  `0f025de`（Task 6 P2 档位水印）→ `d47b974`（代码审查处置）→ 本文档收口。
- 代码审查：独立 reviewer 结论 Critical 0 / Important 0 / Minor 5，全部处置（详见 spec §9）。
- 全量验证（审查修复后重跑）：
  - `corepack pnpm -C apps/client test`：168 passed / 1 failed（基线已知 `app-endpoint.test.ts`）/
    2 skipped；Tests 2391 passed / 2 skipped。
  - `corepack pnpm -C apps/client run lint`：通过。
  - `corepack pnpm -C apps/client run build:h5` + `node scripts/verify-asset-paths.mjs`：全部通过
    （图标清单腿 29 张均在产物）。
  - `node scripts/gen-ui-icons.mjs` 二次运行字节一致；`git status --short` 仅剩既有 `M AGENTS.md`。
  - 预算：`static/ui` 757.0 KiB ≤ 768；`pages/table/static/ui` 356.1 KiB ≤ 400。
- 未推送、未合 `master`、未部署。

