import {
  DEFAULT_ERMJ_RULES_CONFIG,
  DEFAULT_MAHJONG_VARIANT,
  MAHJONG_VARIANTS,
  type ClientConfig,
  type ErmjRulesConfig,
  type MahjongRulesClientView,
  type MahjongVariant,
} from '@fight-the-landlord/protocol';
import type { ClientConfigState, RoomMode } from '../stores/game';
import { useGameStore } from '../stores/game';
import { fetchBootClientConfig, fetchClientConfig } from '../net/rest';
import { GAME_MODES } from '../gameModes';

/**
 * 客户端配置的**共享加载/归一化**（记牌器收费片 T11 从 `lobby.vue` 抽出）。
 *
 * ⚠️ **唯一真源**：`FAILSAFE_CLIENT_CONFIG` 与 `normalizeClientConfig` 只住这里；
 * 大厅与开始游戏页（价格刷新）共用 —— 不得在页面里复制第二份（本仓对「第二真源」
 * 付过多次代价）。
 *
 * 缺键语义（逐条）：
 *  - `freeRoomEnabled`/`goldRoomEnabled` 缺 ⇒ `true`（与种子一致：保持现状）；
 *  - `reliefEnabled`/`cardCounterEnabled` 缺 ⇒ `false`（未知的新能力 = 不开放）；
 *  - `cardCounterPricePerGameCoins`/`cardCounterPricePerHourCoins` 缺/非数字 ⇒ `null`
 *    （价格未知 ⇒ 购买面板不渲染，不编数）；
 *  - `entryMultiplier` 缺 ⇒ `null`；支付七键按「关/null/空表」。
 */
export const FAILSAFE_CLIENT_CONFIG: ClientConfigState = {
  baseScoreLevels: [],
  friendRoomEnabled: false,
  freeRoomEnabled: false,
  goldRoomEnabled: true,
  reliefEnabled: false,
  reliefThresholdCoins: null,
  cardCounterEnabled: false,
  cardCounterPricePerGameCoins: null,
  cardCounterPricePerHourCoins: null,
  reliefAdpid: '',
  entryMultiplier: null,
  rechargeEnabled: false,
  withdrawEnabled: false,
  coinPerYuan: null,
  rechargePackages: [],
  withdrawMinCoins: null,
  withdrawMaxCoinsPerOrder: null,
  withdrawDailyMaxCoins: null,
  withdrawReAuthEnabled: false,
  agentInviteEnabled: false,
  agentInviteRequired: false,
  mahjongRules: null,
  mahjongRulesByVariant: null,
  version: 0,
};

/**
 * 麻将规则客户端视图的形状守卫（Task 9 复用）：只认 `mahjongRulesClientView`
 * 下发的形状；坏形状 ⇒ `null`（未取到/旧服务端 ⇒ 静态介绍）。
 */
function isMahjongRulesView(value: unknown): value is MahjongRulesClientView {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.scoringPolicy === 'string'
    && (v.fanBase === 0 || v.fanBase === 1)
    && typeof v.fanCap === 'number'
    && typeof v.fanTable === 'object' && v.fanTable !== null
    && typeof v.additiveFanTable === 'object' && v.additiveFanTable !== null
    && typeof v.optionalFans === 'object' && v.optionalFans !== null;
}

const HZ_BOOL_GROUPS: Record<string, readonly string[]> = {
  hongzhong: ['discardable', 'discardHuable', 'discardMeldable', 'meldable', 'exchangeable'],
  wildcard: ['substituteLackSuit', 'allowOverFour', 'asWinningTile', 'useInClaims'],
  fan: ['effectivePatterns', 'sevenPairsWithWildcard', 'wildcardRoot', 'wildcardLongQiDui'],
  other: ['tingIncludesRedDragon'],
};

function isValidHzView(hz: unknown): boolean {
  if (typeof hz !== 'object' || hz === null) return false;
  const h = hz as Record<string, unknown>;
  for (const [group, keys] of Object.entries(HZ_BOOL_GROUPS)) {
    const g = h[group];
    if (typeof g !== 'object' || g === null) return false;
    const obj = g as Record<string, unknown>;
    for (const key of keys) {
      if (typeof obj[key] !== 'boolean') return false;
    }
    if (group === 'fan') {
      const mode = obj.goldenWaitMode;
      if (mode !== 'off' && mode !== 'natural' && mode !== 'effective') return false;
    }
  }
  return true;
}

/** 二人麻将规则 12 字段显式校验（镜像 protocol `ErmjRulesConfig` 类型与范围）。 */
function isValidErmjRulesConfig(v: unknown): v is ErmjRulesConfig {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  for (const key of [
    'allowDiscardWin',
    'allowRobKong',
    'allowChi',
    'passHuLock',
    'gangPayEnabled',
    'refundGangOnDraw',
  ] as const) {
    if (typeof o[key] !== 'boolean') return false;
  }
  const ranges: Array<readonly [string, number, number]> = [
    ['minFanToHu', 0, 200],
    ['fanCap', 0, 999],
    ['drawWallLeft', 0, 32],
  ];
  for (const [key, min, max] of ranges) {
    const n = o[key];
    if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max) return false;
  }
  const gs = o.gangScores;
  if (typeof gs !== 'object' || gs === null || Array.isArray(gs)) return false;
  const g = gs as Record<string, unknown>;
  for (const key of ['melded', 'added', 'concealed'] as const) {
    const n = g[key];
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > 10) return false;
  }
  return true;
}

/** 默认二人麻将规则副本（用于坏形状回落）。 */
function defaultErmjRulesConfig(): ErmjRulesConfig {
  return {
    ...DEFAULT_ERMJ_RULES_CONFIG,
    gangScores: { ...DEFAULT_ERMJ_RULES_CONFIG.gangScores },
  };
}

/**
 * 基础字段合法即通过；hz 坏形状时忽略该字段（保留基础视图，不把坏对象传出）。
 * 二人麻将（`variant==='ermj'`）：`ermj` 子对象显式校验，缺失/坏形状 ⇒ 回落默认 12 字段。
 */
function normalizeMahjongRulesView(
  value: unknown,
  variant?: MahjongVariant,
): MahjongRulesClientView | null {
  if (!isMahjongRulesView(value)) return null;
  let out: MahjongRulesClientView = value;
  if (out.hz !== undefined && !isValidHzView(out.hz)) {
    const { hz: _bad, ...rest } = out as MahjongRulesClientView & { hz?: unknown };
    out = rest as MahjongRulesClientView;
  }
  if (variant === 'ermj' && !isValidErmjRulesConfig(out.ermj)) {
    out = { ...out, ermj: defaultErmjRulesConfig() };
  }
  return out;
}

/** 响应归一化（缺键语义见文件头）。 */
export function normalizeClientConfig(raw: ClientConfig | undefined): ClientConfigState {
  // 麻将规则客户端视图住在 `games.mahjong.mahjongRules`；归一化时**提升到顶层**，
  // 让 store/页面只认一个字段（坏形状 ⇒ null ⇒ 静态介绍）。
  const rawMahjongRules: unknown = raw?.games?.mahjong?.mahjongRules;
  // 2026-12-05 两变体：`games.mahjong.variants.<v>.mahjongRules` 逐个校验后按变体提取
  // （坏形状剔除；键缺席 = 旧服务端 ⇒ 不出现键，由 store 的 xzdd 顶层回落补齐）。
  const rawVariants: unknown = raw?.games?.mahjong?.variants;
  const mahjongRulesByVariant: Partial<Record<MahjongVariant, MahjongRulesClientView>> = {};
  if (typeof rawVariants === 'object' && rawVariants !== null) {
    for (const variant of MAHJONG_VARIANTS) {
      const rules: unknown = (rawVariants as Record<string, { mahjongRules?: unknown }>)[variant]
        ?.mahjongRules;
      const view = normalizeMahjongRulesView(rules, variant);
      if (view) mahjongRulesByVariant[variant] = view;
    }
  }
  return {
    baseScoreLevels: raw?.baseScoreLevels ?? [],
    friendRoomEnabled: raw?.friendRoomEnabled === true,
    freeRoomEnabled: raw?.freeRoomEnabled ?? true,
    goldRoomEnabled: raw?.goldRoomEnabled ?? true,
    reliefEnabled: raw?.reliefEnabled ?? false,
    reliefThresholdCoins:
      typeof raw?.reliefThresholdCoins === 'number' &&
      Number.isSafeInteger(raw.reliefThresholdCoins) &&
      raw.reliefThresholdCoins >= 1 &&
      raw.reliefThresholdCoins <= 1_000_000
        ? raw.reliefThresholdCoins
        : null,
    cardCounterEnabled: raw?.cardCounterEnabled === true,
    cardCounterPricePerGameCoins:
      typeof raw?.cardCounterPricePerGameCoins === 'number' &&
      Number.isSafeInteger(raw.cardCounterPricePerGameCoins) &&
      raw.cardCounterPricePerGameCoins >= 0 &&
      raw.cardCounterPricePerGameCoins <= 1_000_000
        ? raw.cardCounterPricePerGameCoins
        : null,
    cardCounterPricePerHourCoins:
      typeof raw?.cardCounterPricePerHourCoins === 'number' &&
      Number.isSafeInteger(raw.cardCounterPricePerHourCoins) &&
      raw.cardCounterPricePerHourCoins >= 0 &&
      raw.cardCounterPricePerHourCoins <= 1_000_000
        ? raw.cardCounterPricePerHourCoins
        : null,
    reliefAdpid: raw?.reliefAdpid ?? '',
    entryMultiplier:
      typeof raw?.entryMultiplier === 'number' ? raw.entryMultiplier : null,
    rechargeEnabled: raw?.rechargeEnabled === true,
    withdrawEnabled: raw?.withdrawEnabled === true,
    coinPerYuan: typeof raw?.coinPerYuan === 'number' ? raw.coinPerYuan : null,
    rechargePackages: Array.isArray(raw?.rechargePackages)
      ? raw.rechargePackages.filter((n): n is number => Number.isSafeInteger(n))
      : [],
    withdrawMinCoins:
      typeof raw?.withdrawMinCoins === 'number' ? raw.withdrawMinCoins : null,
    withdrawMaxCoinsPerOrder:
      typeof raw?.withdrawMaxCoinsPerOrder === 'number'
        ? raw.withdrawMaxCoinsPerOrder
        : null,
    withdrawDailyMaxCoins:
      typeof raw?.withdrawDailyMaxCoins === 'number'
        ? raw.withdrawDailyMaxCoins
        : null,
    withdrawReAuthEnabled: raw?.withdrawReAuthEnabled === true,
    agentInviteEnabled: raw?.agentInviteEnabled === true,
    agentInviteRequired: raw?.agentInviteRequired === true,
    // 多玩法（S5.4）：新服务端下发 `games`；缺省 = 旧服务端（只有斗地主可见）。
    games: raw?.games,
    mahjongRules: normalizeMahjongRulesView(rawMahjongRules),
    mahjongRulesByVariant:
      Object.keys(mahjongRulesByVariant).length > 0 ? mahjongRulesByVariant : null,
    version: raw?.version ?? 0,
  };
}

/**
 * 选中的底分不在**当前（变体）档位表**里 ⇒ 回第一档。
 *
 * 2026-12-05 两变体：变体切换后档位表可能不同（xzdd/xlch 各自表），旧选中值可能只存在于
 * 另一个变体的表里 —— 客户端**已知**的事实不该送出去撞墙（与场次修复同一条纪律）。
 * 空表（配置未到/失败）**不擦**已有选择：那不是「服务端说没有档位」，只是「还没取到」。
 */
function repairSelectedBaseScore(): void {
  const store = useGameStore();
  const levels = store.activeLevels;
  if (levels.length === 0) return;
  if (
    store.selectedBaseScore === null ||
    !levels.some((l) => l.baseScore === store.selectedBaseScore)
  ) {
    store.setSelectedBaseScore(levels[0]!.baseScore);
  }
}

/**
 * P1-12：**场次可用性修复**（原住在 `lobby.vue`，现上移为唯一真源）——
 * 服务端把**当前选中的**场次关掉了、而另一个开着 ⇒ 选中切到开着的那一个。
 *
 * 为什么必须共享：大厅的配置加载与 `refreshClientConfig()`（开始游戏页的价格刷新）
 * 都会写 store；只在其中一处修复，另一条路径就会让客户端继续发已被关闭的
 * `mode`（必然撞服务端 12010 —— 客户端**已知**的事实不该送出去撞墙）。
 * 两个都关 ⇒ 保持原值（空态不渲染任何入口，没有「送出去」这一说）。
 *
 * 2026-12-05：场次开关与档位表都从 `activeVariantConfig` 派生（按当前变体）；
 * 麻将切变体后若选中底分不在新变体的表里 ⇒ 回第一档（spec §7.2）。
 */
export function repairRoomMode(): void {
  const store = useGameStore();
  const enabled: RoomMode[] = [];
  if (store.activeFreeRoomEnabled) enabled.push('random');
  if (store.activeGoldRoomEnabled) enabled.push('gold');
  if (enabled.length > 0 && !enabled.includes(store.roomMode)) {
    store.setRoomMode(enabled[0]!);
  }
  // 非麻将保持原有行为（本修复只在麻将变体语义下需要）。
  if (store.activeMode === 'mahjong') repairSelectedBaseScore();
}

/**
 * 平行化：当前选中的玩法不再可玩（enabled ∧ 三入口至少一个）⇒ 切到第一个可玩玩法，
 * 并把底分修正到新玩法的档位表。全部不可玩 ⇒ 保持原值（空态不渲染任何入口）。
 */
export function repairActiveMode(): void {
  const store = useGameStore();
  const playable = GAME_MODES.filter((m) => store.gamePlayable(m.id));
  if (playable.length === 0) return;
  if (!store.gamePlayable(store.activeMode)) {
    store.setActiveMode(playable[0]!.id);
    const levels = store.activeLevels;
    if (
      store.selectedBaseScore === null ||
      !levels.some((l) => l.baseScore === store.selectedBaseScore)
    ) {
      store.setSelectedBaseScore(levels[0]?.baseScore ?? null);
    }
  }
}

/**
 * **变体可用性修复**（与 `repairActiveMode` 同一族、同一调用时机；2026-12-05 两变体）。
 *
 *  - 非麻将 ⇒ 归一 xzdd（变体只在麻将下有意义）；
 *  - 麻将且当前变体**可玩**（`variantPlayable`：enabled ∧ 场次）⇒ 保留用户的选择；
 *  - 当前变体不可用 ⇒ 从**可用变体集合**里重选（另一个可用变体优先，其次 xzdd）；
 *    全不可用 ⇒ 归一 xzdd（空态不渲染入口，没有「送出去」这一说）。
 *
 * 为什么必须与配置加载同路径：管理端关闸后，客户端若继续带着 `xlch` 发匹配，
 * 必然撞服务端 12012 —— 客户端**已知**的事实不该送出去撞墙（与 `repairRoomMode` 同一条纪律）。
 * 切换变体后档位表可能不同 ⇒ 选中底分不在新表时回第一档。
 */
export function repairActiveVariant(): void {
  const store = useGameStore();
  if (store.activeMode !== 'mahjong') {
    store.setActiveVariant(DEFAULT_MAHJONG_VARIANT);
    return;
  }
  if (store.variantPlayable(store.activeVariant)) return;
  const available = MAHJONG_VARIANTS.filter((v) => store.variantPlayable(v));
  const next = available[0] ?? DEFAULT_MAHJONG_VARIANT;
  if (next === store.activeVariant) return;
  store.setActiveVariant(next);
  repairSelectedBaseScore();
}

/**
 * 代理分润（r3 Critical #1）：登录页在**无令牌**时拉公开启动配置。
 * 只落 `agentInviteEnabled` / `agentInviteRequired`；**不**写 `clientConfigVersion`
 * （避免冒充「全量配置已加载」）。失败 ⇒ false（调用方按失败兜底）。
 */
export async function refreshInviteBootConfig(): Promise<boolean> {
  try {
    const res = await fetchBootClientConfig();
    if (res.code !== 0 || res.data === null || res.data === undefined) return false;
    useGameStore().setAgentInviteEnabled(res.data.agentInviteEnabled === true);
    useGameStore().setAgentInviteRequired(res.data.agentInviteRequired === true);
    return true;
  } catch {
    return false;
  }
}

/**
 * 重新拉取一次配置并落 store（开始游戏页的「价格已更新」处置）。
 * 失败 ⇒ `false`（不写 fail-safe —— 调用方只需知道刷新没成功，不覆盖已有配置）。
 */
export async function refreshClientConfig(): Promise<boolean> {
  try {
    const res = await fetchClientConfig();
    if (res.code !== 0 || res.data === null || res.data === undefined) return false;
    useGameStore().setClientConfig(normalizeClientConfig(res.data));
    // 修复顺序（2026-12-05）：玩法 → 变体 → 场次/底分。
    // `repairRoomMode` 的场次开关与档位表都从当前变体派生 ⇒ 必须在变体落定后跑；
    // 否则「xlch 关闸 → 回 xzdd」后，场次仍可能停在只属于 xlch 的 gold。
    // P1-12：管理端刚关掉当前场次时，下一次匹配不得再发旧 mode。
    repairActiveMode();
    repairActiveVariant();
    repairRoomMode();
    return true;
  } catch {
    return false;
  }
}

/** 按变体分键的 in-flight 单飞表（2026-12-05：xzdd/xlch 不得复用彼此的 promise）。 */
const mahjongRulesInFlight = new Map<MahjongVariant, Promise<boolean>>();

/**
 * 打开麻将规则介绍时的轻量刷新：只更新**指定变体**的规则视图
 * （`setMahjongRules(variant, view)`；xzdd 同步顶层单值）。不修复玩法/场次选择；
 * 单飞（**以 variant 为键**）；缺字段/坏值保留旧值（返回 `false` 兼容既有调用）。
 *
 * xzdd 在旧服务端没有 `variants.xzdd.mahjongRules` ⇒ 回落顶层
 * `games.mahjong.mahjongRules`（xzdd 缺省回落顶层的同一条 wire 兼容口径）。
 */
export function refreshMahjongRules(variant: MahjongVariant): Promise<boolean> {
  const existing = mahjongRulesInFlight.get(variant);
  if (existing) return existing;
  const request = (async () => {
    try {
      const res = await fetchClientConfig();
      if (res.code !== 0 || res.data === null || res.data === undefined) return false;
      const mahjong = res.data.games?.mahjong;
      const rules =
        variant === DEFAULT_MAHJONG_VARIANT
          ? mahjong?.variants?.xzdd?.mahjongRules ?? mahjong?.mahjongRules
          : mahjong?.variants?.[variant]?.mahjongRules;
      const view = normalizeMahjongRulesView(rules, variant);
      if (!view) return false;
      useGameStore().setMahjongRules(variant, view);
      return true;
    } catch {
      return false;
    } finally {
      mahjongRulesInFlight.delete(variant);
    }
  })();
  mahjongRulesInFlight.set(variant, request);
  return request;
}
