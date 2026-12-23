/**
 * UI 图标资源映射（P0–P2，2026-12-23）。
 *
 * 纯展示数据 + 路径拼接；不含任何规则判断 / 数值计算（客户端哑终端）。
 * - 主包图标（玩法徽章 / 分类页签 / 档位徽标）走 `assetUrl('/static/ui/...')`；
 * - 牌桌分包图标（更多菜单 / 麻将结算）走 `tableAsset('ui/icons/...')`；
 * - 文件名清单另见 `ui-icons.json`（供 `scripts/verify-asset-paths.mjs` 产物级路径闸读取，
 *   与 `test/ui-icons.test.ts` 双向核对）。
 */
import { assetUrl, tableAsset } from '../asset';

export type MoreMenuIconKey = 'bag' | 'rules' | 'settings';

/**
 * 模板守卫用的最小形状 —— 刻意不是字面量联合类型：`v-if="modeIconSrc(m)"` 只调用函数，
 * 不会把 `v-else` 分支里的 `m` 收窄成 `never`（`GAME_MODES` 是 `as const` 字面量元组）。
 */
export type IconRef = { readonly icon?: string | undefined };

export const MORE_MENU_ICON_DIR = 'ui/icons/';

export const MORE_MENU_ICON_FILES: Readonly<Record<MoreMenuIconKey, string>> = {
  bag: 'more-bag.png',
  rules: 'more-rules.png',
  settings: 'more-settings.png',
};

/** 场次切换图标：免费场用礼券、金币场复用圆金币。 */
export const SESSION_ICON_FILES: Readonly<Record<string, string>> = {
  random: 'session-free.png',
  gold: 'coin.png',
};

/** 牌桌听牌提示图标（走牌桌分包 `ui/icons/`）。 */
export const HINT_ICON_FILES: Readonly<Record<string, string>> = {
  check: 'icon-check.png',
  warn: 'icon-warn.png',
};

export const LEVEL_EMBLEM_FILES = [
  'level-emblem-1.png',
  'level-emblem-2.png',
  'level-emblem-3.png',
  'level-emblem-4.png',
  'level-emblem-5.png',
] as const;

/** 番型规范化基名 → 文件名（值必须与 `ui-icons.json` 的 `tableIcons` 对齐）。 */
export const FAN_ICON_FILES: Readonly<Record<string, string>> = {
  平胡: 'settle-pinghu.png',
  对对胡: 'settle-duiduihu.png',
  清一色: 'settle-qingyise.png',
  七对: 'settle-qidui.png',
  根: 'settle-gen.png',
  杠上花: 'settle-gangshangkaihua.png',
  海底: 'settle-haidilaoyue.png',
  十三幺: 'settle-shisanyao.png',
  抢杠胡: 'settle-qiangganghu.png',
  自摸: 'settle-zimo.png',
  带幺九: 'settle-daiyaojiu.png',
  清对: 'settle-qingdui.png',
  将对: 'settle-jiangdui.png',
  金钩钓: 'settle-jingoudiao.png',
  杠上炮: 'settle-gangshangpao.png',
  断幺九: 'settle-duanyaojiu.png',
  每杠: 'settle-meigang.png',
  十八罗汉: 'settle-shibaluohan.png',
  天胡: 'settle-tianhu.png',
  地胡: 'settle-dihu.png',
};

/**
 * 别名 → 规范化基名（值必须在 `FAN_ICON_FILES` 键内）。
 * 来源：protocol 的 `MAHJONG_FAN_INFO` 标签与 shared 的 SX/TDH 标签（后者 client 不能 import）。
 */
export const FAN_ICON_ALIASES: Readonly<Record<string, string>> = {
  碰碰胡: '对对胡',
  龙七对: '七对',
  清七对: '七对',
  清龙七对: '七对',
  双龙七对: '七对',
  三龙七对: '七对',
  '根（每组）': '根',
  杠上开花: '杠上花',
  海底捞月: '海底',
};

export const HU_TYPE_ICON_FILES: Readonly<Record<string, string>> = {
  自摸: 'settle-zimo.png',
  点炮: 'settle-dianpao.png',
  抢杠胡: 'settle-qiangganghu.png',
};

/** 有图标返回主包 URL（prod 带版本 query），缺图标返回 ''（渲染层回落 CSS 兜底）。 */
export function modeIconSrc(mode: IconRef): string {
  return mode.icon ? assetUrl(`/static/ui/${mode.icon}`) : '';
}

export function familyIconSrc(family: IconRef): string {
  return family.icon ? assetUrl(`/static/ui/${family.icon}`) : '';
}

/** 只认自有键（防 `toString`/`__proto__` 等原型链键拼出坏 URL）。 */
function hasKey(table: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(table, key);
}

/** 场次图标（`random` / `gold`）→ 主包 URL；未知/原型键返回 ''。 */
export function sessionIconSrc(mode: string): string {
  const file = hasKey(SESSION_ICON_FILES, mode) ? SESSION_ICON_FILES[mode]! : '';
  return file ? assetUrl(`/static/ui/${file}`) : '';
}

/** 货币图标（圆金币）→ 主包 URL。 */
export function coinIconSrc(): string {
  return assetUrl('/static/ui/coin.png');
}

/** 听牌提示图标（`check` / `warn`）→ 牌桌分包 URL；未知/原型键返回 ''。 */
export function hintIconSrc(kind: string): string {
  const file = hasKey(HINT_ICON_FILES, kind) ? HINT_ICON_FILES[kind]! : '';
  return file ? tableAsset(`${MORE_MENU_ICON_DIR}${file}`) : '';
}

export function moreMenuIconSrc(key: MoreMenuIconKey): string {
  const file = hasKey(MORE_MENU_ICON_FILES, key) ? MORE_MENU_ICON_FILES[key] : '';
  return file ? tableAsset(`${MORE_MENU_ICON_DIR}${file}`) : '';
}

function settlementIconSrc(file: string): string {
  return tableAsset(`${MORE_MENU_ICON_DIR}${file}`);
}

/** 去掉尾部数值后缀（`+N` / `×N`）：`平胡+1` → `平胡`，`十三幺×10` → `十三幺`。 */
function normalizeFanItem(item: string): string {
  return item.replace(/\s*[+×]\s*\d+$/, '').trim();
}

/** 番型项（保留原始 item 文本由组件渲染；这里只负责找图标）→ 图标 URL；未知返回 ''。 */
export function fanIconSrc(item: string): string {
  const base = normalizeFanItem(item);
  if (base === '') return '';
  const canonical = hasKey(FAN_ICON_ALIASES, base) ? FAN_ICON_ALIASES[base]! : base;
  const file = hasKey(FAN_ICON_FILES, canonical) ? FAN_ICON_FILES[canonical]! : '';
  return file ? settlementIconSrc(file) : '';
}

/** 胡牌类型小标（自摸 / 点炮 / 抢杠胡）→ 图标 URL；未知返回 ''。 */
export function huTypeIconSrc(label: string): string {
  const file = hasKey(HU_TYPE_ICON_FILES, label) ? HU_TYPE_ICON_FILES[label]! : '';
  return file ? settlementIconSrc(file) : '';
}

/** 档位徽标：与 `.lobby__level--tone-N` 同一循环公式（index % 5 + 1）；非有限数返回 ''。 */
export function levelEmblemSrc(index: number): string {
  if (!Number.isFinite(index)) return '';
  const tone = ((Math.trunc(index) % 5) + 5) % 5;
  const file = LEVEL_EMBLEM_FILES[tone];
  return file ? assetUrl(`/static/ui/${file}`) : '';
}
