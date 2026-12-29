import { Controller, Get, Logger } from '@nestjs/common';
import {
  ErrCode,
  GAME_META,
  DEFAULT_CHENGDU_HZ_RULES_INPUT,
  DEFAULT_DDZ_RULES,
  DEFAULT_DDZ_HAND_RULES,
  PDK_RULES_KEYS,
  assertMahjongRulesVariant,
  isSichuanVariant,
  isHongzhongVariant,
  mahjongPresetMatchesVariant,
  mahjongRulesClientView,
  parseConfigValue,
  parseMahjongRules,
  parseMahjongRulesSnapshot,
  parsePdkRules,
  type BaseScoreLevel,
  type ClientConfig,
  type ClientGameConfig,
  type ClientGameVariantConfig,
  type MahjongRulesClientView,
  type MahjongVariant,
  type PdkRulesConfig,
} from '@fight-the-landlord/protocol';
import { maxVersion, PlatformConfigService } from './platform-config.service';

/**
 * 配置平行化（2026-10-24）：读值顺序 = 新键 → 旧键（仅斗地主）→ 代码默认。
 * 新键存在但非法 ⇒ 走默认/空表，**不回退旧键**（与 spec D3 一致）。
 */
type ConfigByKey = Map<string, unknown>;

function pickRaw(byKey: ConfigByKey, key: string, legacyKey?: string): unknown {
  const value = byKey.get(key);
  if (value !== undefined) return value;
  return legacyKey === undefined ? undefined : byKey.get(legacyKey);
}

function readBoolean(
  byKey: ConfigByKey,
  key: string,
  legacyKey: string | undefined,
  fallback: boolean,
): boolean {
  const value = pickRaw(byKey, key, legacyKey);
  return typeof value === 'boolean' ? value : fallback;
}

function readInt(
  byKey: ConfigByKey,
  key: string,
  legacyKey: string | undefined,
  fallback: number,
): number {
  const value = pickRaw(byKey, key, legacyKey);
  if (value === undefined) return fallback;
  try {
    // 范围校验复用写入口 parser（唯一校验点）；非法 ⇒ 代码默认，不回退旧键。
    return parseConfigValue(key as never, value) as number;
  } catch {
    return fallback;
  }
}

function readLevels(byKey: ConfigByKey, key: string, legacyKey?: string): BaseScoreLevel[] {
  const value = pickRaw(byKey, key, legacyKey);
  if (value === undefined) return [];
  try {
    return parseConfigValue(key as never, value) as BaseScoreLevel[];
  } catch {
    return [];
  }
}

function readReliefThreshold(byKey: ConfigByKey): number | null {
  const value = byKey.get('currency.reliefThresholdCoins');
  if (value === undefined) return null;
  try {
    return parseConfigValue('currency.reliefThresholdCoins', value) as number;
  } catch {
    return null;
  }
}

/**
 * `GET /api/config` —— 玩家客户端的配置**子集**（规格 §2.4 / C7）。
 *
 * 判据写死：`data` 的键集**恰好** `CLIENT_CONFIG_KEYS`（多玩法配置平行化起 = 二十三键：
 * `baseScoreLevels` / `friendRoomEnabled` / `freeRoomEnabled` / `goldRoomEnabled` /
 * `cardCounterEnabled` / `cardCounterPricePerGameCoins` / `cardCounterPricePerHourCoins` / `reliefEnabled` / `entryMultiplier` /
 * `rechargeEnabled` / `withdrawEnabled` /
 * `coinPerYuan` / `rechargePackages` / `withdrawMinCoins` / `withdrawMaxCoinsPerOrder` /
 * `withdrawDailyMaxCoins` / `withdrawReAuthEnabled` / `reliefAdpid` / `games` / `reliefThresholdCoins` / `version`）——
 * **不得**顺手把内部键暴露进子集
 * （`CLIENT_CONFIG_KEYS` 是 protocol 里的单一真源；本文件只做组装）。
 * ⚠️ `entryMultiplier`（spec §2.4 偏差登记）与支付七裸名（⚙️11）、`reliefAdpid`（内部 `ad.reliefAdpid`）
 * **无内部前缀**——都是子集自己的键名（客户端换算/门控/广告位要用），前缀泄漏扫描天然放行。
 *
 * ⚠️ 两个数据面纪律：
 *  - `version` = **全局** MAX（每键 version 的最大值；不是子集几键的 MAX —— 规格 §2.1/§2.3）；
 *  - 每次请求都查库（`list()` 不缓存）—— 缓存会把「后台改了要生效」变成「改了要重启」。
 *
 * ⚠️ 缺行的兜底（**只在这里**，RPC 快照不兜）：子集形状恒二十三键、缺行取**与种子一致的默认**
 * （空表 / 逐键见下）。子集是玩家面，形状变化会打到全部客户端；126 键齐全由迁移
 * 种子保证，缺行只可能是建库事故 —— 此时「空档位 + 入口按种子」的既有客户端 fail-safe
 * 语义（§2.8）比 500 更稳。值的**合法性**由写入口的 `parseConfigValue` 保证；档位表在读取时
 * 复用同一个 parser 复核（坏值 ⇒ 空表，不 500）。
 *
 * 缺行默认逐键（规格 §2.4 的「缺键语义」按同一方向落到服务端兜底）：
 *  - `freeRoomEnabled ?? true`（与种子一致：免费场保持现状开）；
 *  - `goldRoomEnabled ?? true`（与种子一致：2026-10-04 用户裁决「金币场默认开」——原缺 ⇒ 关）；
 *  - `reliefEnabled ?? false`（缺 ⇒ 关：说不清就不开）；
 *  - `entryMultiplier ?? 10`（与种子一致：门槛提示退回初始倍率；服务端仍权威）。
 *    ⚠️ 客户端侧「响应整键缺失 ⇒ 不做门槛提示」是**另一回事**（旧版服务端的响应形态，
 *    T10 的客户端用例承担）；本控制器恒产出二十三键，不制造那种形态。
 *  - 支付七键（支付片 T5，⚙️11）：两开关 `?? false`（钱面 fail-safe：说不清就不开）、
 *    `coinPerYuan ?? 100` / `withdrawMinCoins ?? 1000` / `withdrawMaxCoinsPerOrder ?? 50000` /
 *    `withdrawDailyMaxCoins ?? 100000`（与种子一致）、`rechargePackages ?? []`
 *    （空档位——与 `baseScoreLevels` 空表同向：钱的事不凭空造档位；服务端判定在 payment-service）。
 *  - 广告片 `reliefAdpid ?? ''`（fail 方向空串，与种子一致：未配置 ⇒ 救助入口不渲染；string 种子首例）。
 */
@Controller('config')
export class ClientConfigController {
  private readonly logger = new Logger(ClientConfigController.name);

  constructor(private readonly config: PlatformConfigService) {}

  /**
   * 麻将规则客户端视图（Task 6；2026-12-05 两变体）：`game.mahjong.<variant>.rules`
   * 合法 ⇒ 下发白名单视图；行缺失/null/{}/坏值 ⇒ 不下发（客户端回退静态介绍）。
   * 缺行是旧服务端的正常形态（不告警）；null/空对象/坏值属异常配置（WARN）。
   */
  private readMahjongRules(
    byKey: ConfigByKey,
    variant: MahjongVariant,
  ): MahjongRulesClientView | undefined {
    const key = `game.mahjong.${variant}.rules`;
    const raw = byKey.get(key);
    if (raw === undefined) {
      // 红中变体缺键 ⇒ 使用 hz 默认规则（112 张），不得回落 chengdu（108 张）。
      if (isHongzhongVariant(variant)) {
        return mahjongRulesClientView(parseMahjongRules(DEFAULT_CHENGDU_HZ_RULES_INPUT));
      }
      return undefined; // 旧服务端/缺行：正常，不告警
    }
    if (
      raw === null ||
      (typeof raw === 'object' && !Array.isArray(raw) && Object.keys(raw).length === 0)
    ) {
      this.logger.warn(`${key} missing/empty; client intro falls back to static`);
      return undefined;
    }
    try {
      // 所有变体统一 snapshot 解析：兼容稀疏种子与 admin PUT 归一化后的完整配置。
      const parsed = parseMahjongRulesSnapshot(raw);
      if (variant === 'ermj' && (parsed.preset !== 'ermj' || !parsed.ermj)) {
        throw new Error('ermj rules require preset=ermj');
      }
      if (variant === 'sx' && (parsed.preset !== 'shanxi' || !parsed.sx)) {
        throw new Error('sx rules require preset=shanxi');
      }
      assertMahjongRulesVariant(variant, parsed);
      if (variant === 'tdh' && !mahjongPresetMatchesVariant('tdh', parsed)) {
        throw new Error('tdh rules require preset=tuidaohu');
      }
      return mahjongRulesClientView(parsed);
    } catch {
      this.logger.warn(`${key} invalid; client intro falls back to static`);
      return undefined;
    }
  }

  /**
   * 跑得快规则默认值（好友房规则表单基线）：复用现有 11 个配置键组装后走
   * `parsePdkRules` 严格校验；缺键用代码默认；存在非法值 ⇒ WARN + 不下发
   * （客户端回落 protocol 默认基线）。
   */
  private readPdkRules(byKey: ConfigByKey): PdkRulesConfig | undefined {
    const input: Record<string, unknown> = {};
    for (const key of PDK_RULES_KEYS) {
      const raw = byKey.get(`game.paodekuai.${key}`);
      if (raw !== undefined) input[key] = raw;
    }
    try {
      return parsePdkRules(input);
    } catch {
      this.logger.warn('game.paodekuai.* rules invalid; client pdkRules omitted');
      return undefined;
    }
  }

  /**
   * 代理分润（2026-10-26，r3 Critical #1）：**登录前**公开启动配置。
   *
   * 登录页在无令牌时无法调用 `GET /api/config`（需玩家验签）⇒ 注册页的邀请码输入框
   * 永远拿不到开关。本端点只回三个字段（`version` + `agentInviteEnabled` + `agentInviteRequired`），
   * 由网关 `PUBLIC_PATHS` 精确放行；**不得**把其余配置键顺手塞进来。
   */
  @Get('boot')
  async boot(): Promise<{
    code: ErrCode;
    data: { version: number; agentInviteEnabled: boolean; agentInviteRequired: boolean };
  }> {
    const full = await this.get();
    return {
      code: full.code,
      data: {
        version: full.data.version,
        agentInviteEnabled: full.data.agentInviteEnabled,
        agentInviteRequired: full.data.agentInviteRequired,
      },
    };
  }

  @Get()
  async get(): Promise<{ code: ErrCode; data: ClientConfig }> {
    const rows = await this.config.list();
    const byKey: ConfigByKey = new Map(rows.map((r) => [r.key, r.value]));

    // 2026-10-21：档位表是台费的唯一来源；读侧复用写入口 parser（唯一校验点）。
    // 2026-10-24：斗地主新键 `game.levels.doudizhu` 优先，缺失回退旧 `game.baseScoreLevels`。
    const levels = readLevels(byKey, 'game.levels.doudizhu', 'game.baseScoreLevels');

    /**
     * 多玩法（Task 5.1 / spec §4.7.2）：`games` 是**新客户端**的玩法卡与档位来源。
     * - 斗地主：总闸 `game.doudizhu.enabled`（缺键 true）；默认 3 人，`game.doudizhu.twoPlayerEnabled` 开启时放行 2 人；
     *   档位 = `game.levels.doudizhu`（旧键回退）；
     * - 跑得快：开关/2-4 人闸读配置；档位读 `game.levels.paodekuai`（坏值 ⇒ 空表，不 500）。
     * 旧客户端只读顶层 `baseScoreLevels`，行为不变。
     */
    const pdkLevels = readLevels(byKey, 'game.levels.paodekuai');
    const pdkRules = this.readPdkRules(byKey);
    const pdkEnabled = readBoolean(byKey, 'game.paodekuai.enabled', undefined, false);
    const pdkTwo = readBoolean(byKey, 'game.paodekuai.twoPlayerEnabled', undefined, false);
    const pdkFour = readBoolean(
      byKey,
      'game.paodekuai.nonThreePlayerEnabled',
      undefined,
      false,
    );
    // 玩法开放开关（2026-10-24）：斗地主总开关；缺键 ⇒ true（旧库/旧快照保持现状）。
    const ddzEnabled = readBoolean(byKey, 'game.doudizhu.enabled', undefined, true);
    const ddzTwo = readBoolean(byKey, 'game.doudizhu.twoPlayerEnabled', undefined, false);

    // 斗地主（旧键回退）与跑得快（代码默认）的场次/好友房/门槛。
    const ddzFree = readBoolean(
      byKey,
      'game.doudizhu.freeRoomEnabled',
      'room.freeRoomEnabled',
      true,
    );
    const ddzGold = readBoolean(
      byKey,
      'game.doudizhu.goldRoomEnabled',
      'room.goldRoomEnabled',
      true,
    );
    const ddzFriend = readBoolean(
      byKey,
      'game.doudizhu.friendRoomEnabled',
      'room.friendRoomEnabled',
      false,
    );
    const ddzEntryMultiplier = readInt(
      byKey,
      'game.doudizhu.entryMultiplier',
      'currency.entryMultiplier',
      10,
    );
    const pdkFree = readBoolean(byKey, 'game.paodekuai.freeRoomEnabled', undefined, true);
    const pdkGold = readBoolean(byKey, 'game.paodekuai.goldRoomEnabled', undefined, false);
    const pdkFriend = readBoolean(byKey, 'game.paodekuai.friendRoomEnabled', undefined, false);
    const pdkEntryMultiplier = readInt(byKey, 'game.paodekuai.entryMultiplier', undefined, 10);
    /**
     * 麻将两变体（2026-12-05，spec §7.1 / D3 / D7）：旧共用 12 键已由迁移
     * `1799000000000` 拆成 `game.mahjong.<v>.*` 两套 22 键（域总闸
     * `game.mahjong.enabled` 保留）。
     * - 顶层旧字段镜像 xzdd（旧客户端继续按血战工作，不会误入血流）；
     * - `variants` 对称交付 xzdd/xlch，`enabled` 已与总闸合成
     *   （`master && 变体开关`）；
     * - 缺键口径（spec §6.1）：xzdd enabled 缺 ⇒ true、其余变体缺 ⇒ false；
     *   存在但非法 ⇒ false（kill-switch）；xlch 倍率缺键回落 xzdd → 10。
     */
    const mahjongMaster = readBoolean(byKey, 'game.mahjong.enabled', undefined, false);
    const xzddEntryMultiplier = readInt(
      byKey,
      'game.mahjong.xzdd.entryMultiplier',
      undefined,
      10,
    );
    const readMahjongVariantEnabled = (variant: MahjongVariant): boolean => {
      const raw = byKey.get(`game.mahjong.${variant}.enabled`);
      if (raw === undefined) return variant === 'xzdd'; // 缺键：xzdd 默认开 / xlch 暗上线
      return typeof raw === 'boolean' ? raw : false; // 存在非法 ⇒ false（kill-switch）
    };
    const readMahjongVariant = (variant: MahjongVariant): ClientGameVariantConfig => {
      let entryMultiplier = xzddEntryMultiplier;
      if (variant === 'xlch') {
        // 半成品 wire（旧服务端只给 xlch 两字段）同口径：缺 ⇒ xzdd 倍率；坏 ⇒ 代码默认 10。
        const raw = byKey.get('game.mahjong.xlch.entryMultiplier');
        if (raw !== undefined) {
          try {
            entryMultiplier = parseConfigValue(
              'game.mahjong.xlch.entryMultiplier',
              raw,
            ) as number;
          } catch {
            entryMultiplier = 10;
          }
        }
      } else if (variant === 'tdh' || variant === 'sx' || variant === 'xzdd_hz' || variant === 'xlch_hz' || variant === 'ermj') {
        // tdh/sx：读自己键；缺键/坏值回落代码默认 10（不回退 xzdd）。
        entryMultiplier = 10;
        const raw = byKey.get(`game.mahjong.${variant}.entryMultiplier`);
        if (raw !== undefined) {
          try {
            entryMultiplier = parseConfigValue(
              `game.mahjong.${variant}.entryMultiplier` as never,
              raw,
            ) as number;
          } catch {
            entryMultiplier = 10;
          }
        }
      }
      const rules = this.readMahjongRules(byKey, variant);
      const supportedPlayerCounts =
        variant === 'tdh'
          ? readBoolean(byKey, 'game.mahjong.tdh.twoPlayerEnabled', undefined, false)
            ? [2, 4]
            : [4]
          : variant === 'ermj'
            ? undefined
            : [4];
      return {
        enabled: mahjongMaster && readMahjongVariantEnabled(variant),
        ...(supportedPlayerCounts === undefined ? {} : { supportedPlayerCounts }),
        entryMultiplier,
        baseScoreLevels: readLevels(byKey, `game.levels.mahjong.${variant}`),
        freeRoomEnabled: readBoolean(
          byKey,
          `game.mahjong.${variant}.freeRoomEnabled`,
          undefined,
          false,
        ),
        goldRoomEnabled: readBoolean(
          byKey,
          `game.mahjong.${variant}.goldRoomEnabled`,
          undefined,
          false,
        ),
        friendRoomEnabled: readBoolean(
          byKey,
          `game.mahjong.${variant}.friendRoomEnabled`,
          undefined,
          false,
        ),
        ...(isSichuanVariant(variant)
          ? {
              exchangeThreeSelectable: readBoolean(
                byKey,
                `game.mahjong.${variant}.exchangeThreeSelectable`,
                undefined,
                false,
              ),
            }
          : {}),
        ...(rules ? { mahjongRules: rules } : {}),
      };
    };
    const xzddVariant = readMahjongVariant('xzdd');
    const xlchVariant = readMahjongVariant('xlch');
    const xzddHzVariant = readMahjongVariant('xzdd_hz');
    const xlchHzVariant = readMahjongVariant('xlch_hz');
    const tdhVariant = readMahjongVariant('tdh');
    const sxVariant = readMahjongVariant('sx');
    const ermjVariant = readMahjongVariant('ermj');
    const games: Record<'doudizhu' | 'paodekuai' | 'mahjong', ClientGameConfig> = {
      doudizhu: {
        enabled: ddzEnabled,
        // 2 人竞技版由 `game.doudizhu.twoPlayerEnabled` 收窄（引擎/协议支持 2/3）。
        supportedPlayerCounts: [...(ddzTwo ? [2] : []), 3],
        defaultPlayerCount: GAME_META.doudizhu.defaultPlayerCount,
        baseScoreLevels: levels,
        freeRoomEnabled: ddzFree,
        goldRoomEnabled: ddzGold,
        friendRoomEnabled: ddzFriend,
        entryMultiplier: ddzEntryMultiplier,
        ddzRules: { ...DEFAULT_DDZ_RULES },
        ddzHandRules: { ...DEFAULT_DDZ_HAND_RULES },
      },
      mahjong: {
        // 顶层镜像 xzdd（enabled 已与总闸合成；旧客户端继续按血战工作，不会误入血流）
        enabled: xzddVariant.enabled ?? false,
        // 2 人能力随 ermj/tdh 变体开关收窄（暗上线期不下发 2 人给旧路径）；
        // 各变体自己的集合在 variants.<v>.supportedPlayerCounts 下发。
        supportedPlayerCounts: [...GAME_META.mahjong.supportedPlayerCounts].filter(
          (c) =>
            c !== 2 ||
            ermjVariant.enabled === true ||
            (tdhVariant.enabled === true &&
              byKey.get('game.mahjong.tdh.twoPlayerEnabled') === true),
        ),
        defaultPlayerCount: GAME_META.mahjong.defaultPlayerCount,
        baseScoreLevels: xzddVariant.baseScoreLevels ?? [],
        freeRoomEnabled: xzddVariant.freeRoomEnabled,
        goldRoomEnabled: xzddVariant.goldRoomEnabled,
        friendRoomEnabled: xzddVariant.friendRoomEnabled,
        entryMultiplier: xzddVariant.entryMultiplier,
        ...(xzddVariant.mahjongRules ? { mahjongRules: xzddVariant.mahjongRules } : {}),
        // 对称两变体（D3：enabled = 总闸 && 变体开关；缺字段客户端按 spec §7.1 回落）
        variants: {
          xzdd: xzddVariant,
          xlch: xlchVariant,
          xzdd_hz: xzddHzVariant,
          xlch_hz: xlchHzVariant,
          tdh: tdhVariant,
          sx: sxVariant,
          ermj: ermjVariant,
        },
      },
      paodekuai: {
        enabled: pdkEnabled,
        // 2/4 人分别由 `twoPlayerEnabled` / `nonThreePlayerEnabled` 收窄
        //（引擎/协议始终支持 2/3/4）。
        supportedPlayerCounts: [
          ...(pdkTwo ? [2] : []),
          3,
          ...(pdkFour ? [4] : []),
        ],
        defaultPlayerCount: GAME_META.paodekuai.defaultPlayerCount,
        baseScoreLevels: pdkLevels,
        freeRoomEnabled: pdkFree,
        goldRoomEnabled: pdkGold,
        friendRoomEnabled: pdkFriend,
        entryMultiplier: pdkEntryMultiplier,
        ...(pdkRules ? { pdkRules } : {}),
      },
    };

    return {
      code: ErrCode.OK,
      data: {
        baseScoreLevels: levels,
        friendRoomEnabled: ddzFriend,
        freeRoomEnabled: ddzFree,
        goldRoomEnabled: ddzGold,
        // 记牌器片（第 50 键）：缺行默认 true（与种子一致：保持现状）。
        cardCounterEnabled: readBoolean(
          byKey,
          'game.doudizhu.cardCounterEnabled',
          'game.cardCounterEnabled',
          true,
        ),
        // 记牌器收费片（第 51/52 键）：缺行默认 = 种子（10/100）。
        cardCounterPricePerGameCoins: readInt(
          byKey,
          'game.doudizhu.cardCounterPricePerGameCoins',
          'game.cardCounterPricePerGameCoins',
          10,
        ),
        cardCounterPricePerHourCoins: readInt(
          byKey,
          'game.doudizhu.cardCounterPricePerHourCoins',
          'game.cardCounterPricePerHourCoins',
          100,
        ),
        reliefEnabled: (byKey.get('currency.reliefEnabled') ?? false) as boolean,
        entryMultiplier: ddzEntryMultiplier,
        // 平行化：恒下发合法值或 null（缺失/非法 ⇒ null），保持 23 键精确集。
        reliefThresholdCoins: readReliefThreshold(byKey),
        // 支付七键（支付片 T5；缺行默认方向见文件头「缺行默认逐键」）
        rechargeEnabled: (byKey.get('pay.rechargeEnabled') ?? false) as boolean,
        withdrawEnabled: (byKey.get('pay.withdrawEnabled') ?? false) as boolean,
        coinPerYuan: (byKey.get('pay.coinPerYuan') ?? 100) as number,
        rechargePackages: (byKey.get('pay.rechargePackages') ?? []) as number[],
        withdrawMinCoins: (byKey.get('pay.withdrawMinCoins') ?? 1000) as number,
        withdrawMaxCoinsPerOrder: (byKey.get('pay.withdrawMaxCoinsPerOrder') ?? 50000) as number,
        withdrawDailyMaxCoins: (byKey.get('pay.withdrawDailyMaxCoins') ?? 100000) as number,
        // 提现再认证片（第 48 键）：缺行 ⇒ false（暗上线方向 = 不弹密码框，与种子一致）。
        withdrawReAuthEnabled: (byKey.get('risk.withdrawReAuthEnabled') ?? false) as boolean,
        // ⚠️ `String(...)` 不是多余转换（2026-10-18 测试服实锤）：TypeORM 的 json 列读路径会把
        // 「形如数字的 JSON 字符串」二次 `JSON.parse` ⇒ 库里存的是字符串 `"1948867796"`，读出来
        // 却是 number。协议与 uni-ad（`adpid: string`）都要求 string ⇒ 出站边界无条件归一回字符串
        // （空串经 `String('')` 仍是空串；写入侧的严格类型由 protocol `parseConfigValue` 拦）。
        reliefAdpid: String(byKey.get('ad.reliefAdpid') ?? ''),
        games,
        // 代理分润：邀请码输入框门控（缺键/旧快照 ⇒ false）。
        agentInviteEnabled: readBoolean(byKey, 'agent.inviteEnabled', undefined, false),
        // 代理分润：注册邀请码必填（缺键/旧快照 ⇒ false）。
        agentInviteRequired: readBoolean(byKey, 'agent.inviteRequired', undefined, false),
        version: maxVersion(rows),
      },
    };
  }
}
