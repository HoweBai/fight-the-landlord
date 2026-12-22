/**
 * 斗地主好友房牌型规则（2026-12-22）。
 *
 * 与计分规则 `DdzRulesConfig` 独立：本契约只控制牌型识别闸门与顺子/连对最短长度，
 * 默认值恒等于标准斗地主规则。字段不得命名为 `rules`（出站禁键）。
 */
import { ProtocolError } from './validate';

export interface DdzHandRulesConfig {
  /** 三带一是否合法。 */
  trioWithSingleEnabled: boolean;
  /** 三带二是否合法。 */
  trioWithPairEnabled: boolean;
  /** 飞机带单/带对（含 4 三张特判）是否合法；裸飞机不受影响。 */
  airplaneWithWingsEnabled: boolean;
  /** 6 张四带二（`HandType.FourWithTwo`）总开关。 */
  fourWithTwoEnabled: boolean;
  /** 四带二的两张带牌是否可同点成对；仅 `fourWithTwoEnabled=true` 时生效。 */
  fourWithTwoPairKickerAllowed: boolean;
  /** 8 张四带两对（`HandType.FourWithTwoPairs`）开关。 */
  fourWithTwoPairsEnabled: boolean;
  /** 顺子最少张数（3..12）。 */
  straightMinLength: number;
  /** 连对最少对子组数（2..12）。 */
  pairStraightMinLength: number;
}

export const DEFAULT_DDZ_HAND_RULES: Readonly<DdzHandRulesConfig> = Object.freeze({
  trioWithSingleEnabled: true,
  trioWithPairEnabled: true,
  airplaneWithWingsEnabled: true,
  fourWithTwoEnabled: true,
  fourWithTwoPairKickerAllowed: true,
  fourWithTwoPairsEnabled: true,
  straightMinLength: 5,
  pairStraightMinLength: 3,
});

export const DDZ_HAND_RULES_KEYS = [
  'trioWithSingleEnabled',
  'trioWithPairEnabled',
  'airplaneWithWingsEnabled',
  'fourWithTwoEnabled',
  'fourWithTwoPairKickerAllowed',
  'fourWithTwoPairsEnabled',
  'straightMinLength',
  'pairStraightMinLength',
] as const satisfies ReadonlyArray<keyof DdzHandRulesConfig>;

export const DDZ_STRAIGHT_MIN_RANGE = Object.freeze({ min: 3, max: 12 } as const);
export const DDZ_PAIR_STRAIGHT_MIN_RANGE = Object.freeze({ min: 2, max: 12 } as const);
export const DDZ_MAX_STRAIGHT_LENGTH = 12;
export const DDZ_MAX_PAIR_STRAIGHT_LENGTH = 12;
export const DDZ_MAX_PLANE_LENGTH = 12;

const BOOLEAN_KEYS = [
  'trioWithSingleEnabled',
  'trioWithPairEnabled',
  'airplaneWithWingsEnabled',
  'fourWithTwoEnabled',
  'fourWithTwoPairKickerAllowed',
  'fourWithTwoPairsEnabled',
] as const satisfies ReadonlyArray<keyof DdzHandRulesConfig>;

const ALL_KEYS = new Set<string>(DDZ_HAND_RULES_KEYS);

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function intIn(path: string, v: unknown, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
    throw new ProtocolError(`${path} 必须是 ${min}..${max} 的整数（收到 ${JSON.stringify(v)}）`);
  }
  return v;
}

function boolAt(path: string, v: unknown): boolean {
  if (typeof v !== 'boolean') {
    throw new ProtocolError(`${path} 必须是 boolean（收到 ${JSON.stringify(v)}）`);
  }
  return v;
}

/** 合并默认值并严格校验完整牌型规则；仅 `undefined` ⇒ 默认副本。 */
export function parseDdzHandRules(input: unknown): DdzHandRulesConfig {
  if (input === undefined) return { ...DEFAULT_DDZ_HAND_RULES };
  if (!isObj(input)) throw new ProtocolError('ddzHandRules 必须是对象');
  for (const key of Object.keys(input)) {
    if (!ALL_KEYS.has(key)) throw new ProtocolError(`ddzHandRules 含未知键 "${key}"`);
  }
  const out: DdzHandRulesConfig = { ...DEFAULT_DDZ_HAND_RULES };
  for (const key of BOOLEAN_KEYS) {
    if (input[key] !== undefined) out[key] = boolAt(`ddzHandRules.${key}`, input[key]);
  }
  if (input.straightMinLength !== undefined) {
    out.straightMinLength = intIn(
      'ddzHandRules.straightMinLength',
      input.straightMinLength,
      DDZ_STRAIGHT_MIN_RANGE.min,
      DDZ_STRAIGHT_MIN_RANGE.max,
    );
  }
  if (input.pairStraightMinLength !== undefined) {
    out.pairStraightMinLength = intIn(
      'ddzHandRules.pairStraightMinLength',
      input.pairStraightMinLength,
      DDZ_PAIR_STRAIGHT_MIN_RANGE.min,
      DDZ_PAIR_STRAIGHT_MIN_RANGE.max,
    );
  }
  return out;
}

/**
 * 供规则函数入口防御部分/坏对象：只读白名单键并逐字段校验，合法值覆盖默认，
 * 未知键与非法值逐字段回落默认；不抛错、不改入参。
 */
export function resolveDdzHandRules(
  input?: Partial<DdzHandRulesConfig> | null,
): DdzHandRulesConfig {
  const out: DdzHandRulesConfig = { ...DEFAULT_DDZ_HAND_RULES };
  if (!isObj(input)) return out;
  for (const key of BOOLEAN_KEYS) {
    const value = input[key];
    if (typeof value === 'boolean') out[key] = value;
  }
  const straight = input.straightMinLength;
  if (
    typeof straight === 'number' &&
    Number.isInteger(straight) &&
    straight >= DDZ_STRAIGHT_MIN_RANGE.min &&
    straight <= DDZ_STRAIGHT_MIN_RANGE.max
  ) {
    out.straightMinLength = straight;
  }
  const pairStraight = input.pairStraightMinLength;
  if (
    typeof pairStraight === 'number' &&
    Number.isInteger(pairStraight) &&
    pairStraight >= DDZ_PAIR_STRAIGHT_MIN_RANGE.min &&
    pairStraight <= DDZ_PAIR_STRAIGHT_MIN_RANGE.max
  ) {
    out.pairStraightMinLength = pairStraight;
  }
  return out;
}

/** 形状守卫（客户端读取 `/api/config` / 视图基线用）：只认完整 `DdzHandRulesConfig` 形状。 */
export function isDdzHandRulesConfig(value: unknown): value is DdzHandRulesConfig {
  if (!isObj(value)) return false;
  const keys = Object.keys(value);
  if (keys.length !== DDZ_HAND_RULES_KEYS.length) return false;
  if (keys.some((k) => !ALL_KEYS.has(k))) return false;
  for (const key of BOOLEAN_KEYS) {
    if (typeof value[key] !== 'boolean') return false;
  }
  const straight = value.straightMinLength;
  if (
    typeof straight !== 'number' ||
    !Number.isInteger(straight) ||
    straight < DDZ_STRAIGHT_MIN_RANGE.min ||
    straight > DDZ_STRAIGHT_MIN_RANGE.max
  ) {
    return false;
  }
  const pairStraight = value.pairStraightMinLength;
  return (
    typeof pairStraight === 'number' &&
    Number.isInteger(pairStraight) &&
    pairStraight >= DDZ_PAIR_STRAIGHT_MIN_RANGE.min &&
    pairStraight <= DDZ_PAIR_STRAIGHT_MIN_RANGE.max
  );
}
