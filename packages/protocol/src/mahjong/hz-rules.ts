/**
 * 红中麻将（chengdu_hz）规则对象：红中相关 / 癞子相关 / 番型相关 / 其余规则。
 *
 * 只有 `preset === 'chengdu_hz'` 的四川红中变体（xzdd_hz / xlch_hz）使用本对象；
 * 默认值保证可用且不做癞子番型增强（根/龙只认天然四张、金钩钓仅天然胡牌张在将牌）。
 */
import { ProtocolError } from '../validate';

export type HzGoldenWaitMode = 'off' | 'natural' | 'effective';

export interface HzHongzhongRules {
  /** 红中能否打出（有兜底：无任何非红中可打时可打红中）。 */
  discardable: boolean;
  /** 打出的红中能否被点炮胡（要求 discardable && wildcard.asWinningTile）。 */
  discardHuable: boolean;
  /** 打出的红中能否被碰/杠（天然红中按字牌；要求 discardable && meldable）。 */
  discardMeldable: boolean;
  /** 天然红中能否碰/杠/暗杠/补杠（字牌副露）。 */
  meldable: boolean;
  /** 红中能否参与换三张（可补花色）。 */
  exchangeable: boolean;
}

export interface HzWildcardRules {
  /** 癞子能否代缺门牌（仅手牌分解；碰/杠响应仍不能代缺门牌）。 */
  substituteLackSuit: boolean;
  /** 代位后同牌型有效张数可超过 4 张。 */
  allowOverFour: boolean;
  /** 红中能否作为胡牌张（自摸/点炮/抢杠总闸）。 */
  asWinningTile: boolean;
  /** 癞子能否替牌参与碰/杠副露。 */
  useInClaims: boolean;
}

export interface HzFanRules {
  /** 清一色/带幺九/将对/全 258/对对胡/七对按有效牌判定。 */
  effectivePatterns: boolean;
  /** 七对允许红中补对。 */
  sevenPairsWithWildcard: boolean;
  /** 红中代位凑成的四张计根。 */
  wildcardRoot: boolean;
  /** 红中代位凑成的四张可触发龙七对/清龙七对/双龙/三龙。 */
  wildcardLongQiDui: boolean;
  goldenWaitMode: HzGoldenWaitMode;
}

export interface HzOtherRules {
  /** 听牌/查叫候选包含红中。 */
  tingIncludesRedDragon: boolean;
}

export interface HzRulesConfig {
  hongzhong: HzHongzhongRules;
  wildcard: HzWildcardRules;
  fan: HzFanRules;
  other: HzOtherRules;
}

export const DEFAULT_HZ_RULES: Readonly<HzRulesConfig> = Object.freeze({
  hongzhong: Object.freeze({
    discardable: true,
    discardHuable: false,
    discardMeldable: false,
    meldable: false,
    exchangeable: false,
  }) as HzHongzhongRules,
  wildcard: Object.freeze({
    substituteLackSuit: false,
    allowOverFour: true,
    asWinningTile: true,
    useInClaims: false,
  }) as HzWildcardRules,
  fan: Object.freeze({
    effectivePatterns: true,
    sevenPairsWithWildcard: true,
    wildcardRoot: false,
    wildcardLongQiDui: false,
    goldenWaitMode: 'natural',
  }) as HzFanRules,
  other: Object.freeze({ tingIncludesRedDragon: true }) as HzOtherRules,
});

/** 依赖关系真源：path=true 时 requires 中每一项都必须为 true（顺序同 parseHzRules 首错顺序）。 */
export interface HzRuleDependency {
  readonly path: string;
  readonly requires: readonly string[];
}

export const HZ_RULE_DEPENDENCIES: readonly HzRuleDependency[] = Object.freeze([
  Object.freeze({
    path: 'hongzhong.discardMeldable',
    requires: Object.freeze(['hongzhong.meldable', 'hongzhong.discardable']),
  }),
  Object.freeze({
    path: 'hongzhong.discardHuable',
    requires: Object.freeze(['hongzhong.discardable', 'wildcard.asWinningTile']),
  }),
]);

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function clone(): HzRulesConfig {
  return {
    hongzhong: { ...DEFAULT_HZ_RULES.hongzhong },
    wildcard: { ...DEFAULT_HZ_RULES.wildcard },
    fan: { ...DEFAULT_HZ_RULES.fan },
    other: { ...DEFAULT_HZ_RULES.other },
  };
}

function parseGroupBool(
  path: string,
  input: unknown,
  defaults: object,
): Record<string, unknown> {
  if (input === undefined) return { ...defaults };
  if (!isObj(input)) throw new ProtocolError(`${path} 必须是对象`);
  const allowed = new Set(Object.keys(defaults));
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) throw new ProtocolError(`${path} 含未知键 "${key}"`);
  }
  const out: Record<string, unknown> = { ...defaults };
  for (const [key, def] of Object.entries(defaults)) {
    const v = input[key];
    if (v === undefined) continue;
    if (typeof def === 'boolean') {
      if (typeof v !== 'boolean') {
        throw new ProtocolError(`${path}.${key} 必须是 boolean（收到 ${JSON.stringify(v)}）`);
      }
    }
    out[key] = v;
  }
  return out;
}

/** 合并默认值并严格校验 hz 对象；undefined ⇒ 默认副本，null/非对象拒绝。 */
export function parseHzRules(input: unknown): HzRulesConfig {
  if (input === undefined) return clone();
  if (!isObj(input)) throw new ProtocolError('mahjongRules.hz 必须是对象');
  const allowed = new Set(['hongzhong', 'wildcard', 'fan', 'other']);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) throw new ProtocolError(`mahjongRules.hz 含未知键 "${key}"`);
  }
  const out: HzRulesConfig = {
    hongzhong: parseGroupBool(
      'mahjongRules.hz.hongzhong',
      input.hongzhong,
      DEFAULT_HZ_RULES.hongzhong,
    ) as unknown as HzHongzhongRules,
    wildcard: parseGroupBool(
      'mahjongRules.hz.wildcard',
      input.wildcard,
      DEFAULT_HZ_RULES.wildcard,
    ) as unknown as HzWildcardRules,
    fan: parseGroupBool(
      'mahjongRules.hz.fan',
      input.fan,
      DEFAULT_HZ_RULES.fan,
    ) as unknown as HzFanRules,
    other: parseGroupBool(
      'mahjongRules.hz.other',
      input.other,
      DEFAULT_HZ_RULES.other,
    ) as unknown as HzOtherRules,
  };
  if (isObj(input.fan) && input.fan.goldenWaitMode !== undefined) {
    const v = input.fan.goldenWaitMode;
    if (v !== 'off' && v !== 'natural' && v !== 'effective') {
      throw new ProtocolError(
        `mahjongRules.hz.fan.goldenWaitMode 必须是 off | natural | effective 之一（收到 ${JSON.stringify(v)}）`,
      );
    }
    out.fan.goldenWaitMode = v;
  }
  // 依赖冲突
  if (out.hongzhong.discardMeldable && !out.hongzhong.meldable) {
    throw new ProtocolError('mahjongRules.hz.hongzhong.discardMeldable=true 要求 meldable=true');
  }
  if (out.hongzhong.discardMeldable && !out.hongzhong.discardable) {
    throw new ProtocolError('mahjongRules.hz.hongzhong.discardMeldable=true 要求 discardable=true');
  }
  if (out.hongzhong.discardHuable && !out.hongzhong.discardable) {
    throw new ProtocolError('mahjongRules.hz.hongzhong.discardHuable=true 要求 discardable=true');
  }
  if (out.hongzhong.discardHuable && !out.wildcard.asWinningTile) {
    throw new ProtocolError(
      'mahjongRules.hz.hongzhong.discardHuable=true 要求 mahjongRules.hz.wildcard.asWinningTile=true',
    );
  }
  return out;
}
