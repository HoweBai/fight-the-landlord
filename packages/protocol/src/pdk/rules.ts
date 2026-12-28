/**
 * 跑得快规则配置的**契约类型**与默认值/校验唯一实现（spec §4.7/§5.6）。
 *
 * ⚠️ 真源在 protocol：config-service 只依赖 protocol，不能反向依赖 shared；
 * `shared/src/pdk/rules.ts` 只做稳定路径 re-export。视图字段名必须叫 `pdkRules`，
 * 不得叫 `rules`（`FORBIDDEN_OUTBOUND_KEYS` 含 `rules`，见 spec §4.5.1）。
 */
import { ProtocolError } from '../validate';

export const PDK_AIRPLANE_WINGS = ['pairs', 'singles', 'both'] as const;
export type PdkAirplaneWings = (typeof PDK_AIRPLANE_WINGS)[number];

export interface PdkRulesConfig {
  /** 裸三张是否可出。 */
  bareTrioEnabled: boolean;
  /** 三带二是否可出（文章默认不做）。 */
  trioWithPairEnabled: boolean;
  /** 不带翅膀的飞机是否可出。 */
  bareAirplaneEnabled: boolean;
  /** 四带二是否可出。 */
  fourWithTwoEnabled: boolean;
  /** 四带二的两张带牌是否可以同点成对。 */
  fourWithTwoPairKickerAllowed: boolean;
  /** 飞机翅膀类型。 */
  airplaneWings: PdkAirplaneWings;
  /** 每个裸四张炸弹是否使全场倍数 ×2。 */
  bombMultiplierEnabled: boolean;
  /** 至少一名输家一张未出时是否 ×2。 */
  guanMultiplierEnabled: boolean;
  /** 两名（或以上）输家都一张未出时是否再 ×2。 */
  springMultiplierEnabled: boolean;
  /** 全场倍数上限（1..1024）。 */
  multiplierCap: number;
  /** 剩 1 张未赢的输家是否付 0。 */
  baobenEnabled: boolean;
}

export const DEFAULT_PDK_RULES: Readonly<PdkRulesConfig> = Object.freeze({
  bareTrioEnabled: true,
  trioWithPairEnabled: false,
  bareAirplaneEnabled: false,
  fourWithTwoEnabled: true,
  fourWithTwoPairKickerAllowed: false,
  airplaneWings: 'pairs',
  bombMultiplierEnabled: true,
  guanMultiplierEnabled: true,
  springMultiplierEnabled: true,
  multiplierCap: 64,
  baobenEnabled: true,
});

export const PDK_RULES_KEYS = [
  'bareTrioEnabled',
  'trioWithPairEnabled',
  'bareAirplaneEnabled',
  'fourWithTwoEnabled',
  'fourWithTwoPairKickerAllowed',
  'airplaneWings',
  'bombMultiplierEnabled',
  'guanMultiplierEnabled',
  'springMultiplierEnabled',
  'multiplierCap',
  'baobenEnabled',
] as const satisfies ReadonlyArray<keyof PdkRulesConfig>;

const BOOLEAN_KEYS = [
  'bareTrioEnabled',
  'trioWithPairEnabled',
  'bareAirplaneEnabled',
  'fourWithTwoEnabled',
  'fourWithTwoPairKickerAllowed',
  'bombMultiplierEnabled',
  'guanMultiplierEnabled',
  'springMultiplierEnabled',
  'baobenEnabled',
] as const satisfies ReadonlyArray<keyof PdkRulesConfig>;

const ALL_KEYS = new Set<string>([...BOOLEAN_KEYS, 'airplaneWings', 'multiplierCap']);

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * 合并默认值并严格校验。
 *
 * - `undefined` / `null` ⇒ `DEFAULT_PDK_RULES` 的副本（旧配置缺段）；
 * - 对象可只给部分键（缺省用默认值）；**未知键 ⇒ 抛错**（防拼写漂移）；
 * - boolean 必须严格 boolean；`airplaneWings` 必须枚举；`multiplierCap` 必须 1..1024 整数。
 */
export function parsePdkRules(input: unknown): PdkRulesConfig {
  if (input === undefined || input === null) return { ...DEFAULT_PDK_RULES };
  if (!isObj(input)) {
    throw new ProtocolError('pdkRules must be an object');
  }

  for (const key of Object.keys(input)) {
    if (!ALL_KEYS.has(key)) {
      throw new ProtocolError(`pdkRules contains unknown key "${key}"`);
    }
  }

  const out: PdkRulesConfig = { ...DEFAULT_PDK_RULES };
  for (const key of BOOLEAN_KEYS) {
    const value = input[key];
    if (value === undefined) continue;
    if (typeof value !== 'boolean') {
      throw new ProtocolError(`pdkRules.${key} must be a boolean, got ${JSON.stringify(value)}`);
    }
    out[key] = value;
  }

  const wings = input.airplaneWings;
  if (wings !== undefined) {
    if (
      typeof wings !== 'string' ||
      !(PDK_AIRPLANE_WINGS as readonly string[]).includes(wings)
    ) {
      throw new ProtocolError(
        `pdkRules.airplaneWings must be one of ${PDK_AIRPLANE_WINGS.join(' | ')}, got ${JSON.stringify(wings)}`,
      );
    }
    out.airplaneWings = wings as PdkAirplaneWings;
  }

  const cap = input.multiplierCap;
  if (cap !== undefined) {
    if (typeof cap !== 'number' || !Number.isInteger(cap) || cap < 1 || cap > 1024) {
      throw new ProtocolError(
        `pdkRules.multiplierCap must be an integer in 1..1024, got ${JSON.stringify(cap)}`,
      );
    }
    out.multiplierCap = cap;
  }

  return out;
}

/** 形状守卫（客户端读取 `/api/config` 基线用）：只认完整 `PdkRulesConfig` 形状。 */
export function isPdkRulesConfig(value: unknown): value is PdkRulesConfig {
  if (!isObj(value)) return false;
  if (Object.keys(value).some((k) => !ALL_KEYS.has(k))) return false;
  for (const key of BOOLEAN_KEYS) {
    if (typeof value[key] !== 'boolean') return false;
  }
  if (
    typeof value.airplaneWings !== 'string' ||
    !(PDK_AIRPLANE_WINGS as readonly string[]).includes(value.airplaneWings)
  ) {
    return false;
  }
  const cap = value.multiplierCap;
  return typeof cap === 'number' && Number.isInteger(cap) && cap >= 1 && cap <= 1024;
}
