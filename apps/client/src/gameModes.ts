/**
 * 玩法的**单一真源**（片③ spec §3/§4）。
 *
 * ⚠️ 为什么独立成模块：拆页之后**两个页面都要读它**（大厅列出全部、玩法页查选中的那个），
 * 而「同一个数组抄两份」正是本仓反复清掉的形态 —— 加第二个玩法时会只改一处、另一处悄悄过期。
 *
 * ⚠️ 现在**只有**斗地主一个条目，且**不得**为第二个玩法写任何实现/规则：
 * 「第二个玩法开工前才决定路径 A/B」是 roadmap §2.2 的逐字要求。
 * 结构上它是**列表容器**，加第二个玩法时只加数据、不改结构。
 *
 * ⚠️ **图标位是「按玩法查表」而不是一个 `$ftl-art-*` 令牌**（R747）：令牌是**单值**，
 * 装不下第二个玩法。`icon` 给了文件名就渲染 `<image>`、没给就走 CSS 兜底
 * —— 与 `Card.vue` 的 `manifest.json` 同一形态（查得到用图，查不到不白屏）。
 */
/**
 * 玩法主题标识（大厅玩法卡主题色 / 图标徽章）。纯视觉标识，不承载规则语义；
 * 必填：新增玩法漏配 theme 会在 vue-tsc 阶段即报错。
 */
export type GameModeTheme = 'ddz' | 'xzdd' | 'xlch' | 'xzdd_hz' | 'xlch_hz' | 'tdh' | 'sx' | 'ermj' | 'pdk';

/** 玩法大类（大厅一级分类页签；顺序由 `GAME_FAMILIES` 固定）。 */
export type GameModeFamily = 'poker' | 'mahjong';

/** 大厅分类页签（固定顺序：扑克 → 麻将）。 */
export const GAME_FAMILIES = [
  { id: 'poker', name: '扑克', icon: 'family-poker.png' },
  { id: 'mahjong', name: '麻将', icon: 'family-mahjong.png' },
] as const satisfies readonly {
  readonly id: GameModeFamily;
  readonly name: string;
  readonly icon: string;
}[];

export interface GameMode {
  readonly id: string;
  /**
   * 变体（血流成河 T25）：**只有麻将条目**有；卡片身份 = `(id, variant)` 复合键
   * （见 `modeKeyOf` / `GameModeKey`）。非麻将缺省 ⇒ 键 = `id`。
   */
  readonly variant?: MahjongVariant;
  readonly name: string;
  /** 展示用短名（大厅网格卡片）；`name` 仍是完整名称（规则弹层/测试锚点）。 */
  readonly shortName: string;
  /** 大厅一级分类。 */
  readonly family: GameModeFamily;
  /** 图标兜底徽章字（显式定义，避免同类变体首字重复）。 */
  readonly iconChar: string;
  readonly tagline: string;
  /** 主题标识（Task 1）：决定玩法卡主题色与图标徽章渐变（令牌见 uni.scss 的 `$ftl-color-mode-*`）。 */
  readonly theme: GameModeTheme;
  /** `static/ui/` 下的文件名；缺省 ⇒ 走 CSS 兜底（图标素材 2026-12-23 起已接入）。 */
  readonly icon?: string;
  /** 玩法规则介绍：info 图标点击后弹出的弹层正文；缺省 ⇒ 不渲染 info 图标。 */
  readonly description?: string;
}

/**
 * 玩法表（**字面量元组**）。
 *
 * ⚠️ **不得**给它加 `: readonly GameMode[]` 之类的**类型标注**（片③ Task 3 Step 0 的缺陷修复）：
 * 标注会把数组**拓宽**成 `readonly GameMode[]`、`as const` 随之被擦掉 ⇒
 * `(typeof GAME_MODES)[number]['id']` 退化成 `string` ⇒ **id 的联合类型全丢**：
 * `findMode` / `store.setActiveMode` 从此接受任意字符串，写错玩法 id 也照样过 `vue-tsc`
 * （`GameModeId` 与 `DEFAULT_MODE_ID` 都失去意义）。只留 `as const` 时它是字面量元组，
 * `GameModeId` = `'doudizhu'` 这个联合。
 * （`GameMode` 接口仍然保留：它是 `findMode` 的返回类型。）
 *
 * ⚠️ **`icon` 这个键必须显式写出来**（即使值是 `undefined`）：`as const` 的条目类型
 * **只含实际写出的键** ⇒ 省掉它之后 `lobby.vue` 的图标位（`m.icon`，R747）直接编译失败
 * （TS2339 `Property 'icon' does not exist`）。实测 `as const satisfies readonly GameMode[]`
 * **救不了** —— `satisfies` 不会把目标类型的可选键加进条目类型。
 * 显式写 `undefined` 正是「这一条没有图标素材」的如实声明。
 */
import {
  DEFAULT_MAHJONG_VARIANT,
  GAME_META,
  MAHJONG_VARIANTS,
  MAHJONG_RULE_SUMMARY,
  MAHJONG_XLCH_RULE_SUMMARY,
  MAHJONG_XZDD_HZ_RULE_SUMMARY,
  MAHJONG_XLCH_HZ_RULE_SUMMARY,
  MAHJONG_TDH_RULE_SUMMARY,
  MAHJONG_SX_RULE_SUMMARY,
  MAHJONG_ERMJ_RULE_SUMMARY,
  isGameType,
  resolveGameType,
  type GameType,
  type GameView,
  type MahjongVariant,
} from '@fight-the-landlord/protocol';

export const GAME_MODES = [
  {
    id: GAME_META.doudizhu.id,
    name: GAME_META.doudizhu.name,
    shortName: GAME_META.doudizhu.name,
    family: 'poker',
    iconChar: '斗',
    tagline: '三人经典 / 二人竞技，比谁先出完手牌',
    theme: 'ddz',
    icon: 'mode-ddz.png',
    description:
      '【基本规则】\n' +
      '三人一局，一人当地主（20 张），两人为农民（各 17 张）。地主先出牌，按逆时针依次轮流出牌，先出完牌的一方获胜。\n\n' +
      '【二人斗地主 · 竞技版】\n' +
      '· 54 张牌：每人 21 张 + 3 张暗置地主牌 + 9 张废牌（全程不可见，对局结束后公开）\n' +
      '· 双方轮流抢地主，最多 5 次；每抢 1 次让牌数 +1（抢 4 次让牌 4 张、抢 5 次让牌 5 张）\n' +
      '· 地主并入 3 张地主牌共 24 张，先出完即胜；农民剩余手牌 ≤ 让牌数（即出牌数 ≥ 21 - 让牌数）即胜\n' +
      '· 牌型与三人斗地主一致；倍数 = 抢地主倍数（1+抢次数）× 2^炸弹数 × 春天/反春天（×2）\n' +
      '· 二人场为专属双人对局，不开记牌器\n\n' +
      '【叫抢地主】\n' +
      '每局发 54 张牌：每人 17 张，剩余 3 张为底牌。\n' +
      '叫抢流程（一轮制）：\n' +
      '· 三家轮流「叫」或「不叫」，本轮首次声称者 = 首个声称者\n' +
      '· 若三家走完 3 次决策后 ≥2 人声称，则派发一次「反抢权」给首个声称者\n' +
      '· 反抢者可再次声称（地主易主），否则首个声称者当选\n' +
      '· 叫抢倍数每次声称无条件 ×2，上限 8（1 → 2 → 4 → 8）\n' +
      '· 三家全不抢 ⇒ 流局重发（最多 3 次）；第 3 次仍流局则随机指定一名地主\n\n' +
      '【牌型大小】\n' +
      '王炸（火箭）> 炸弹 > 2 > A > K > Q > J > 10 > 9 > 8 > 7 > 6 > 5 > 4 > 3\n\n' +
      '【可出牌型】\n' +
      '· 单张：任意一张牌\n' +
      '· 对子：两张相同点数的牌\n' +
      '· 三张：三张相同点数的牌\n' +
      '· 三带一 / 三带二：三张 + 一张单 / 三张 + 一对\n' +
      '· 顺子：5 张及以上连续点数的单张（3→A，不含 2 和王）\n' +
      '· 连对：3 对及以上连续点数的对子\n' +
      '· 飞机：2 组及以上连续点数的三条\n' +
      '· 飞机带单 / 飞机带对：飞机 + 等数量单牌 / 等数量对子\n' +
      '· 四带二 / 四带两对：四张相同点数 + 2 张单 / 2 对\n' +
      '· 炸弹：四张相同点数的牌（可压除王炸外的任何牌型，自身之间比点数）\n' +
      '· 王炸（火箭）：大小王（唯一能压炸弹的牌型）\n\n' +
      '【胜负与结算】\n' +
      '· 地主先出完牌 ⇒ 地主胜，农民各输 unitScore\n' +
      '· 任一农民先出完 ⇒ 农民胜，地主输 2×unitScore\n' +
      '· unitScore = 底分 × 综合倍数\n' +
      '· 综合倍数 = 叫抢倍数 × 2^(局内炸弹数) × 春天倍数\n' +
      '· 春天：地主胜且两农民一手未出（×2）；反春：农民胜且地主恰好出过一手（×2）',
  },
  {
    id: GAME_META.mahjong.id,
    variant: 'xzdd',
    name: '四川麻将·血战到底',
    shortName: '血战到底',
    family: 'mahjong',
    iconChar: '血',
    tagline: '血战到底，四家继续打',
    theme: 'xzdd',
    icon: 'mode-xzdd.png',
    description: MAHJONG_RULE_SUMMARY,
  },
  {
    id: GAME_META.mahjong.id,
    variant: 'xlch',
    name: '四川麻将·血流成河',
    shortName: '血流成河',
    family: 'mahjong',
    iconChar: '流',
    tagline: '胡后不退场，可多次胡',
    theme: 'xlch',
    icon: 'mode-xlch.png',
    description: MAHJONG_XLCH_RULE_SUMMARY,
  },
  {
    id: GAME_META.mahjong.id,
    variant: 'xzdd_hz',
    name: '四川麻将·红中血战',
    shortName: '红中血战',
    family: 'mahjong',
    iconChar: '中',
    tagline: '红中万能癞子，血战到底',
    theme: 'xzdd_hz',
    icon: 'mode-xzdd-hz.png',
    description: MAHJONG_XZDD_HZ_RULE_SUMMARY,
  },
  {
    id: GAME_META.mahjong.id,
    variant: 'xlch_hz',
    name: '四川麻将·红中血流',
    shortName: '红中血流',
    family: 'mahjong',
    iconChar: '红',
    tagline: '红中万能癞子，胡后不退场',
    theme: 'xlch_hz',
    icon: 'mode-xlch-hz.png',
    description: MAHJONG_XLCH_HZ_RULE_SUMMARY,
  },
  {
    id: GAME_META.mahjong.id,
    variant: 'tdh',
    name: '广东推倒胡',
    shortName: '广东推倒胡',
    family: 'mahjong',
    iconChar: '推',
    tagline: '碰杠自摸，倍数封顶清晰',
    theme: 'tdh',
    icon: 'mode-tdh.png',
    description: MAHJONG_TDH_RULE_SUMMARY,
  },
  {
    id: GAME_META.mahjong.id,
    variant: 'sx',
    name: '山西麻将',
    shortName: '山西麻将',
    family: 'mahjong',
    iconChar: '晋',
    tagline: '全省统一，规则可配置',
    theme: 'sx',
    icon: 'mode-sx.png',
    description: MAHJONG_SX_RULE_SUMMARY,
  },
  {
    id: GAME_META.mahjong.id,
    variant: 'ermj',
    name: '二人麻将',
    shortName: '二人麻将',
    family: 'mahjong',
    iconChar: '双',
    tagline: '两人对战，番种定胜负',
    theme: 'ermj',
    icon: 'mode-ermj.png',
    description: MAHJONG_ERMJ_RULE_SUMMARY,
  },
  {
    id: GAME_META.paodekuai.id,
    name: GAME_META.paodekuai.name,
    shortName: GAME_META.paodekuai.name,
    family: 'poker',
    iconChar: '跑',
    tagline: '剩牌越少越赢',
    theme: 'pdk',
    icon: 'mode-pdk.png',
    description:
      '【基本规则】\n' +
      '· 2 人 / 3 人各 16 张，4 人 12 张；使用 48 张牌（去掉大小王、黑桃/梅花/方块 2 和黑桃 A，保留红桃 2）\n' +
      '· 2 人局洗牌后分成三份，第三份 16 张扣下不公开\n' +
      '· 首局由持有红桃 3 的玩家先出（红桃 3 → 4 → … → A → 2 依次找；2 人局若这些牌全在扣牌中则随机指定）\n' +
      '· 首出可出任意合法牌型；之后由上一手最后出牌的玩家先出，其余人全过牌后同样由该玩家重新先出\n' +
      '· 先出完手牌者获胜，本局立即结束\n\n' +
      '【牌型与比较】\n' +
      '· 单张 / 对子 / 裸三张（可配置关闭）/ 三带一 / 三带二（默认关闭）\n' +
      '· 四带二（默认开启；两张带牌默认须不同点数，可配置允许对子）\n' +
      '· 顺子：≥5 张连续单牌（3–A，不含 2）\n' +
      '· 连对：≥2 个连续对子（3–A，不含 2）\n' +
      '· 裸飞机（默认关闭）；飞机带翅膀：可带单或带对，由房间配置\n' +
      '· 炸弹：恰好 4 张同点；炸弹可压任意非炸弹，炸弹之间比点数\n' +
      '· AAA 不是炸弹，KKKK 是最大炸弹；同牌型、同长度才能比较，只看主牌点数\n' +
      '· 首出必须出牌，跟牌可选择过牌\n\n' +
      '【计分】\n' +
      '· 单个输家支付 = 剩余张数 × 底分 × 倍数\n' +
      '· 倍数 = min(封顶, 2^炸弹数 × 关牌 2 × 春天 2)，各项可配置开关\n' +
      '· 关牌：至少一名输家一张未出；春天：所有输家一张未出（2 人局不适用）\n' +
      '· 保本：输家只剩 1 张时本局支付 0\n' +
      '· 赢家所得 = 所有输家支付之和\n\n' +
      '【超时与托管】\n' +
      '· 首出：打出最小的单张\n' +
      '· 跟牌：打出能压过当前牌型的最小组合；压不过则过牌\n' +
      '· 超时与托管使用同一套自动出牌逻辑',
  },
] as const;

export type GameModeId = (typeof GAME_MODES)[number]['id'];

/** 缺省玩法（`GAME_MODES` 的第一条）—— 冷启动/换页后没写过 store 时用它。 */
export const DEFAULT_MODE_ID: GameModeId = GAME_MODES[0]!.id;

/**
 * 卡片复合键的**类型级**推导：条目带 `variant` ⇒ `id:variant`，否则 = `id`。
 *
 * 直接从 `GAME_MODES` 字面量元组派生（**单一真源**）：加/删卡片时这个联合自动跟随，
 * 不会出现「手写了 'mahjong:xlch' 但数据里没有」的第二真源。
 */
type ModeKeyOfEntry<T extends { readonly id: string }> = T extends {
  readonly variant: MahjongVariant;
}
  ? `${T['id']}:${T['variant']}`
  : T['id'];

/** 卡片键：非麻将 = GameType（`doudizhu`/`paodekuai`）；麻将 = `mahjong:xzdd` / `mahjong:xlch`。 */
export type GameModeKey = ModeKeyOfEntry<(typeof GAME_MODES)[number]>;

/**
 * 一条卡片（或 `{ id, variant? }` 形状 —— store 的 `activeMode`+`activeVariant`）的复合键。
 *
 * - 非麻将 ⇒ `id`；
 * - 麻将 ⇒ `${id}:${variant}`（`GAME_MODES` 保证麻将条目必写 `variant`）。
 *
 * ⚠️ 这个函数是 lobby `:key`/选中态、store `activeModeKey`、`findModeByKey` 的
 * **唯一**键构造点 —— 不要再手拼 `mahjong:` 前缀。
 */
export function modeKeyOf(mode: Pick<GameMode, 'id' | 'variant'>): GameModeKey {
  if (mode.id === GAME_META.mahjong.id) {
    // 麻将条目必写 variant；缺省（旧调用/防御）按全局约定回落 xzdd —— 永远给复合键。
    return `${mode.id}:${mode.variant ?? DEFAULT_MAHJONG_VARIANT}` as GameModeKey;
  }
  return mode.id as GameModeKey;
}

function normalizeMahjongVariant(value: unknown): MahjongVariant | null {
  return typeof value === 'string' && (MAHJONG_VARIANTS as readonly string[]).includes(value)
    ? (value as MahjongVariant)
    : null;
}

/**
 * 从**服务端权威视图**（牌桌 view）取玩法卡片键；无 view / 坏形状（缺 roomCode/state）/
 * 玩法解析失败 / 麻将 variant 非法 ⇒ null（调用方不得回落 `activeModeKey` 猜测——
 * 那是上次大厅选择，不等于当前对局）。
 */
export function modeKeyFromView(view: unknown): GameModeKey | null {
  if (typeof view !== 'object' || view === null) return null;
  const rec = view as Record<string, unknown>;
  if (typeof rec.roomCode !== 'string' || typeof rec.state !== 'string') return null;
  try {
    const gameType: GameType = resolveGameType(view as GameView);
    if (gameType === GAME_META.mahjong.id) {
      const rawVariant = rec.variant;
      if (rawVariant !== undefined) {
        const variant = normalizeMahjongVariant(rawVariant);
        if (variant === null) return null;
        return modeKeyOf({ id: gameType, variant });
      }
      return modeKeyOf({ id: gameType, variant: DEFAULT_MAHJONG_VARIANT });
    }
    return modeKeyOf({ id: gameType });
  } catch {
    return null;
  }
}

/**
 * 从手动/建房 join 的 REST 回包（RoomInfo）取玩法卡片键：优先回包里的权威 `gameType`/`variant`，
 * 缺失/坏值回落本次 join 解析出的 fallback（服务端已接受的请求参数）。
 */
export function modeKeyFromRoomInfo(
  room: unknown,
  fallbackGameType: GameType,
  fallbackVariant: MahjongVariant = DEFAULT_MAHJONG_VARIANT,
): GameModeKey {
  const rec =
    typeof room === 'object' && room !== null ? (room as Record<string, unknown>) : {};
  const gameType: GameType = isGameType(rec.gameType) ? rec.gameType : fallbackGameType;
  if (gameType === GAME_META.mahjong.id) {
    const variant =
      normalizeMahjongVariant(rec.variant) ?? fallbackVariant;
    return modeKeyOf({ id: gameType, variant });
  }
  return modeKeyOf({ id: gameType });
}

/**
 * **按 GameType 查**玩法（历史页/旧调用保留）。麻将返回首条 = 血战到底（xzdd）。
 * 卡片身份现在有变体（复合键）⇒ 需要精确选中某张卡时用 `findModeByKey`。
 */
export function findMode(id: string): GameMode | undefined {
  return GAME_MODES.find((m) => m.id === id);
}

/**
 * 按**复合键**查卡片；查不到返回 `undefined`（**不**编默认）。
 * 裸 `'mahjong'` 不是合法卡片键 ⇒ `undefined`（身份 = `(id, variant)`）。
 */
export function findModeByKey(key: string): GameMode | undefined {
  return GAME_MODES.find((m) => modeKeyOf(m) === key);
}

/**
 * **客户端 UI 已实现的牌桌人数**（不是规则能力 —— 规则能力在 protocol `GAME_META`）。
 * 与服务端 `games[id].supportedPlayerCounts` 取交集后才展示：服务端未开的 2/4 人
 * 不会出现在人数切换里。
 */
export const CLIENT_TABLE_PLAYER_COUNTS: Readonly<Record<GameType, readonly number[]>> = {
  doudizhu: [2, 3],
  paodekuai: [2, 3, 4],
  mahjong: [2, 4],
};
