/**
 * 好友房自定义规则覆盖契约（2026-12-22）。
 *
 * 覆盖对象是**稀疏白名单**：只允许列出的玩法字段/嵌套子键；合并时以服务端全局默认
 * 为基底逐字段覆盖，再走各玩法既有 strict parser 全量校验（保留互斥/依赖规则）。
 * 牌型番表（`fanTable` 等）一律不在覆盖白名单内。
 */
import { ProtocolError } from './validate';
import {
  DDZ_HAND_RULES_KEYS,
  DDZ_PAIR_STRAIGHT_MIN_RANGE,
  DDZ_STRAIGHT_MIN_RANGE,
  parseDdzHandRules,
  type DdzHandRulesConfig,
} from './ddz-hand-rules';
import {
  PDK_AIRPLANE_WINGS,
  PDK_RULES_KEYS,
  parsePdkRules,
  type PdkAirplaneWings,
  type PdkRulesConfig,
} from './pdk/rules';
import {
  parseMahjongRules,
  parseMahjongRulesSnapshot,
  type MahjongChajiaoAllSameState,
  type MahjongDirectGangMode,
  type MahjongExchangeDirection,
  type MahjongGangTransfer,
  type MahjongHuazhuMode,
  type MahjongHuazhuPayees,
  type MahjongPassHuMode,
  type MahjongRefundOnDraw,
  type MahjongRulesConfig,
} from './mahjong/rules';
import { assertMahjongRulesVariant } from './mahjong/sx-rules';
import {
  DEFAULT_TDH_RULES,
  MAHJONG_TDH_GHOST_MODES,
  MAHJONG_TDH_MULTIPLIER_KEYS,
  type TdhGangScores,
  type TdhGhostMode,
  type TdhMultipliers,
  type TdhRulesConfig,
} from './mahjong/tdh-rules';
import {
  DEFAULT_HZ_RULES,
  type HzGoldenWaitMode,
  type HzHongzhongRules,
  type HzRulesConfig,
  type HzWildcardRules,
} from './mahjong/hz-rules';
import type { MahjongVariant } from './mahjong/variant';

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

function oneOfAt<T extends string>(path: string, v: unknown, values: readonly T[]): T {
  if (typeof v !== 'string' || !(values as readonly string[]).includes(v)) {
    throw new ProtocolError(`${path} 必须是 ${values.join(' | ')} 之一（收到 ${JSON.stringify(v)}）`);
  }
  return v as T;
}

function assertAllowedKeys(path: string, input: Record<string, unknown>, allowed: Set<string>): void {
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) throw new ProtocolError(`${path} 含未知键 "${key}"`);
  }
}

function parseSubInts(
  path: string,
  input: unknown,
  keys: readonly string[],
  min: number,
  max: number,
): Record<string, number> {
  if (!isObj(input)) throw new ProtocolError(`${path} 必须是对象`);
  assertAllowedKeys(path, input, new Set(keys));
  const out: Record<string, number> = {};
  for (const key of keys) {
    const v = input[key];
    if (v === undefined) continue;
    out[key] = intIn(`${path}.${key}`, v, min, max);
  }
  return out;
}

// ─── 斗地主（3 人 / 2 人）：第一期只做计分倍率开关 ─────────────────────

export interface DdzRulesConfig {
  /** 炸弹是否使全场倍数 ×2（每个炸弹）。 */
  bombMultiplierEnabled: boolean;
  /** 春天 / 反春是否使倍数 ×2。 */
  springMultiplierEnabled: boolean;
  /** 全场倍数上限（1..1024）；null = 不封顶。 */
  multiplierCap: number | null;
}

export const DEFAULT_DDZ_RULES: Readonly<DdzRulesConfig> = Object.freeze({
  bombMultiplierEnabled: true,
  springMultiplierEnabled: true,
  multiplierCap: null,
});

export type DdzRoomRulesOverrides = Partial<DdzRulesConfig>;

const DDZ_KEYS = new Set(['bombMultiplierEnabled', 'springMultiplierEnabled', 'multiplierCap']);

/** 合并默认值并严格校验完整斗地主规则；仅 `undefined` ⇒ 默认副本。 */
export function parseDdzRules(input: unknown): DdzRulesConfig {
  if (input === undefined) return { ...DEFAULT_DDZ_RULES };
  if (!isObj(input)) throw new ProtocolError('ddzRules 必须是对象');
  assertAllowedKeys('ddzRules', input, DDZ_KEYS);
  const out: DdzRulesConfig = { ...DEFAULT_DDZ_RULES };
  if (input.bombMultiplierEnabled !== undefined) {
    out.bombMultiplierEnabled = boolAt('ddzRules.bombMultiplierEnabled', input.bombMultiplierEnabled);
  }
  if (input.springMultiplierEnabled !== undefined) {
    out.springMultiplierEnabled = boolAt(
      'ddzRules.springMultiplierEnabled',
      input.springMultiplierEnabled,
    );
  }
  if (input.multiplierCap !== undefined) {
    if (input.multiplierCap === null) out.multiplierCap = null;
    else out.multiplierCap = intIn('ddzRules.multiplierCap', input.multiplierCap, 1, 1024);
  }
  return out;
}

/** 形状守卫（客户端读取 `/api/config` 基线用）。 */
export function isDdzRulesConfig(value: unknown): value is DdzRulesConfig {
  if (!isObj(value)) return false;
  if (Object.keys(value).some((k) => !DDZ_KEYS.has(k))) return false;
  if (typeof value.bombMultiplierEnabled !== 'boolean') return false;
  if (typeof value.springMultiplierEnabled !== 'boolean') return false;
  const cap = value.multiplierCap;
  return (
    cap === null ||
    (typeof cap === 'number' && Number.isInteger(cap) && cap >= 1 && cap <= 1024)
  );
}

/** 解析建房 `ddzRules` 覆盖（稀疏白名单）。 */
export function parseDdzRoomOverrides(input: unknown): DdzRoomRulesOverrides {
  if (!isObj(input)) throw new ProtocolError('建房 ddzRules 覆盖必须是对象');
  assertAllowedKeys('ddzRules', input, DDZ_KEYS);
  const out: DdzRoomRulesOverrides = {};
  if (input.bombMultiplierEnabled !== undefined) {
    out.bombMultiplierEnabled = boolAt('ddzRules.bombMultiplierEnabled', input.bombMultiplierEnabled);
  }
  if (input.springMultiplierEnabled !== undefined) {
    out.springMultiplierEnabled = boolAt(
      'ddzRules.springMultiplierEnabled',
      input.springMultiplierEnabled,
    );
  }
  if (input.multiplierCap !== undefined) {
    if (input.multiplierCap === null) out.multiplierCap = null;
    else out.multiplierCap = intIn('ddzRules.multiplierCap', input.multiplierCap, 1, 1024);
  }
  return out;
}

/** 全局默认 + 覆盖 → 完整校验后的斗地主规则快照。 */
export function mergeDdzRoomRules(
  base: DdzRulesConfig,
  overrides: DdzRoomRulesOverrides,
): DdzRulesConfig {
  const merged: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(overrides)) {
    if (value !== undefined) merged[key] = value;
  }
  return parseDdzRules(merged);
}

// ─── 斗地主牌型规则（2026-12-22，独立字段 ddzHandRules）─────────────────

export type DdzHandRoomRulesOverrides = Partial<DdzHandRulesConfig>;

const DDZ_HAND_KEYS = new Set<string>(DDZ_HAND_RULES_KEYS);

const DDZ_HAND_BOOL_KEYS = [
  'trioWithSingleEnabled',
  'trioWithPairEnabled',
  'airplaneWithWingsEnabled',
  'fourWithTwoEnabled',
  'fourWithTwoPairKickerAllowed',
  'fourWithTwoPairsEnabled',
] as const;

/** 解析建房 `ddzHandRules` 覆盖（稀疏白名单）。 */
export function parseDdzHandRoomOverrides(input: unknown): DdzHandRoomRulesOverrides {
  if (!isObj(input)) throw new ProtocolError('建房 ddzHandRules 覆盖必须是对象');
  assertAllowedKeys('ddzHandRules', input, DDZ_HAND_KEYS);
  const out: Record<string, unknown> = {};
  for (const key of DDZ_HAND_BOOL_KEYS) {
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
  return out as DdzHandRoomRulesOverrides;
}

/** 全局默认 + 覆盖 → 完整校验后的斗地主牌型规则快照。 */
export function mergeDdzHandRoomRules(
  base: DdzHandRulesConfig,
  overrides: DdzHandRoomRulesOverrides,
): DdzHandRulesConfig {
  const merged: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(overrides)) {
    if (value !== undefined) merged[key] = value;
  }
  return parseDdzHandRules(merged);
}

// ─── 跑得快：全部 11 键可覆盖 ─────────────────────────────────────────

export type PdkRoomRulesOverrides = Partial<PdkRulesConfig>;

/** 解析建房 `pdkRules` 覆盖（稀疏白名单）。 */
export function parsePdkRoomOverrides(input: unknown): PdkRoomRulesOverrides {
  if (!isObj(input)) throw new ProtocolError('建房 pdkRules 覆盖必须是对象');
  assertAllowedKeys('pdkRules', input, new Set<string>(PDK_RULES_KEYS));
  const out: Record<string, unknown> = {};
  for (const key of PDK_RULES_KEYS) {
    if (key === 'airplaneWings' || key === 'multiplierCap') continue;
    const v = input[key];
    if (v === undefined) continue;
    out[key] = boolAt(`pdkRules.${key}`, v);
  }
  if (input.airplaneWings !== undefined) {
    out.airplaneWings = oneOfAt<PdkAirplaneWings>(
      'pdkRules.airplaneWings',
      input.airplaneWings,
      PDK_AIRPLANE_WINGS,
    );
  }
  if (input.multiplierCap !== undefined) {
    out.multiplierCap = intIn('pdkRules.multiplierCap', input.multiplierCap, 1, 1024);
  }
  return out as PdkRoomRulesOverrides;
}

/** 全局默认 + 覆盖 → 完整校验后的跑得快规则快照。 */
export function mergePdkRoomRules(
  base: PdkRulesConfig,
  overrides: PdkRoomRulesOverrides,
): PdkRulesConfig {
  const merged: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(overrides)) {
    if (value !== undefined) merged[key] = value;
  }
  return parsePdkRules(merged);
}

// ─── 麻将：按变体族分发 ──────────────────────────────────────────────

export interface ChengduRoomRulesOverrides {
  exchangeThreeEnabled?: boolean;
  exchangeDirection?: MahjongExchangeDirection;
  lastFourForcedHu?: boolean;
  passHuMode?: MahjongPassHuMode;
  minFanToHu?: number;
  fanCap?: number;
  directGangMode?: MahjongDirectGangMode;
  gangTransfer?: MahjongGangTransfer;
  refundOnDraw?: MahjongRefundOnDraw;
  huazhuMode?: MahjongHuazhuMode;
  huazhuPayees?: MahjongHuazhuPayees;
  chajiaoEnabled?: boolean;
  chajiaoAllSameState?: MahjongChajiaoAllSameState;
}

export interface TdhRoomRulesOverrides {
  allowChi?: boolean;
  allowDiscardWin?: boolean;
  allowMultiWin?: boolean;
  allowRobKong?: boolean;
  refundGangOnDraw?: boolean;
  drawWallLeft?: number;
  gangScores?: Partial<TdhGangScores>;
  multipliers?: Partial<TdhMultipliers>;
  maCount?: number;
  ghost?: { mode?: TdhGhostMode };
}

export interface HzRoomRulesOverrides {
  hongzhong?: Partial<
    Pick<
      HzHongzhongRules,
      'discardable' | 'discardHuable' | 'discardMeldable' | 'meldable' | 'exchangeable'
    >
  >;
  wildcard?: Partial<Pick<HzWildcardRules, 'substituteLackSuit' | 'asWinningTile' | 'useInClaims'>>;
  fan?: { sevenPairsWithWildcard?: boolean; goldenWaitMode?: HzGoldenWaitMode };
  other?: { tingIncludesRedDragon?: boolean };
}

export interface MahjongRoomRulesOverrides extends ChengduRoomRulesOverrides {
  tdh?: TdhRoomRulesOverrides;
  hz?: HzRoomRulesOverrides;
}

const CHENGDU_RULE_KEYS = [
  'exchangeThreeEnabled',
  'exchangeDirection',
  'lastFourForcedHu',
  'passHuMode',
  'minFanToHu',
  'fanCap',
  'directGangMode',
  'gangTransfer',
  'refundOnDraw',
  'huazhuMode',
  'huazhuPayees',
  'chajiaoEnabled',
  'chajiaoAllSameState',
] as const;

const CHENGDU_KEY_SET = new Set<string>(CHENGDU_RULE_KEYS);
const TDH_KEY_SET = new Set<string>([
  'allowChi',
  'allowDiscardWin',
  'allowMultiWin',
  'allowRobKong',
  'refundGangOnDraw',
  'drawWallLeft',
  'gangScores',
  'multipliers',
  'maCount',
  'ghost',
]);
const HZ_KEY_SET = new Set<string>(['hongzhong', 'wildcard', 'fan', 'other']);
const HZ_HONGZHONG_KEYS = ['discardable', 'discardHuable', 'discardMeldable', 'meldable', 'exchangeable'] as const;
const HZ_WILDCARD_KEYS = ['substituteLackSuit', 'asWinningTile', 'useInClaims'] as const;

function isHongzhongVariantLocal(variant: MahjongVariant): boolean {
  return variant === 'xzdd_hz' || variant === 'xlch_hz';
}

function parseChengduOverrides(input: Record<string, unknown>): ChengduRoomRulesOverrides {
  const out: Record<string, unknown> = {};
  if (input.exchangeThreeEnabled !== undefined) {
    out.exchangeThreeEnabled = boolAt('mahjongRules.exchangeThreeEnabled', input.exchangeThreeEnabled);
  }
  if (input.exchangeDirection !== undefined) {
    out.exchangeDirection = oneOfAt<MahjongExchangeDirection>(
      'mahjongRules.exchangeDirection',
      input.exchangeDirection,
      ['random', 'clockwise', 'counterclockwise', 'opposite'] as const,
    );
  }
  if (input.lastFourForcedHu !== undefined) {
    out.lastFourForcedHu = boolAt('mahjongRules.lastFourForcedHu', input.lastFourForcedHu);
  }
  if (input.passHuMode !== undefined) {
    out.passHuMode = oneOfAt<MahjongPassHuMode>('mahjongRules.passHuMode', input.passHuMode, [
      'off',
      'sameTile',
      'sameTileOrHigherFan',
    ] as const);
  }
  if (input.minFanToHu !== undefined) {
    out.minFanToHu = intIn('mahjongRules.minFanToHu', input.minFanToHu, 0, 6);
  }
  if (input.fanCap !== undefined) {
    out.fanCap = intIn('mahjongRules.fanCap', input.fanCap, 1, 8);
  }
  if (input.directGangMode !== undefined) {
    out.directGangMode = oneOfAt<MahjongDirectGangMode>(
      'mahjongRules.directGangMode',
      input.directGangMode,
      ['contract', 'everyone'] as const,
    );
  }
  if (input.gangTransfer !== undefined) {
    out.gangTransfer = oneOfAt<MahjongGangTransfer>('mahjongRules.gangTransfer', input.gangTransfer, [
      'none',
      'toEachWinner',
      'split',
    ] as const);
  }
  if (input.refundOnDraw !== undefined) {
    out.refundOnDraw = oneOfAt<MahjongRefundOnDraw>(
      'mahjongRules.refundOnDraw',
      input.refundOnDraw,
      ['nonReadyAll', 'kongDeclarerOnly'] as const,
    );
  }
  if (input.huazhuMode !== undefined) {
    out.huazhuMode = oneOfAt<MahjongHuazhuMode>('mahjongRules.huazhuMode', input.huazhuMode, [
      'payEach',
      'burn48',
      'off',
    ] as const);
  }
  if (input.huazhuPayees !== undefined) {
    out.huazhuPayees = oneOfAt<MahjongHuazhuPayees>(
      'mahjongRules.huazhuPayees',
      input.huazhuPayees,
      ['active', 'nonFlowerPig'] as const,
    );
  }
  if (input.chajiaoEnabled !== undefined) {
    out.chajiaoEnabled = boolAt('mahjongRules.chajiaoEnabled', input.chajiaoEnabled);
  }
  if (input.chajiaoAllSameState !== undefined) {
    out.chajiaoAllSameState = oneOfAt<MahjongChajiaoAllSameState>(
      'mahjongRules.chajiaoAllSameState',
      input.chajiaoAllSameState,
      ['none', 'pay'] as const,
    );
  }
  return out as ChengduRoomRulesOverrides;
}

function parseTdhOverrides(input: unknown): TdhRoomRulesOverrides {
  if (!isObj(input)) throw new ProtocolError('mahjongRules.tdh 必须是对象');
  assertAllowedKeys('mahjongRules.tdh', input, TDH_KEY_SET);
  const out: Record<string, unknown> = {};
  for (const key of [
    'allowChi',
    'allowDiscardWin',
    'allowMultiWin',
    'allowRobKong',
    'refundGangOnDraw',
  ] as const) {
    if (input[key] !== undefined) out[key] = boolAt(`mahjongRules.tdh.${key}`, input[key]);
  }
  if (input.drawWallLeft !== undefined) {
    out.drawWallLeft = intIn('mahjongRules.tdh.drawWallLeft', input.drawWallLeft, 0, 32);
  }
  if (input.gangScores !== undefined) {
    out.gangScores = parseSubInts(
      'mahjongRules.tdh.gangScores',
      input.gangScores,
      ['melded', 'added', 'concealed'],
      0,
      10,
    );
  }
  if (input.multipliers !== undefined) {
    out.multipliers = parseSubInts(
      'mahjongRules.tdh.multipliers',
      input.multipliers,
      MAHJONG_TDH_MULTIPLIER_KEYS,
      1,
      10,
    );
  }
  if (input.maCount !== undefined) {
    out.maCount = intIn('mahjongRules.tdh.maCount', input.maCount, 0, 8);
  }
  if (input.ghost !== undefined) {
    if (!isObj(input.ghost)) throw new ProtocolError('mahjongRules.tdh.ghost 必须是对象');
    assertAllowedKeys('mahjongRules.tdh.ghost', input.ghost, new Set(['mode']));
    if (input.ghost.mode !== undefined) {
      if (
        typeof input.ghost.mode !== 'string' ||
        !(MAHJONG_TDH_GHOST_MODES as readonly string[]).includes(input.ghost.mode)
      ) {
        throw new ProtocolError(
          `mahjongRules.tdh.ghost.mode 必须是 ${MAHJONG_TDH_GHOST_MODES.join(' | ')}`,
        );
      }
      out.ghost = { mode: input.ghost.mode as TdhGhostMode };
    }
  }
  return out as TdhRoomRulesOverrides;
}

function parseHzBoolGroup(
  path: string,
  input: unknown,
  keys: readonly string[],
): Record<string, boolean> {
  if (!isObj(input)) throw new ProtocolError(`${path} 必须是对象`);
  assertAllowedKeys(path, input, new Set(keys));
  const out: Record<string, boolean> = {};
  for (const key of keys) {
    if (input[key] !== undefined) out[key] = boolAt(`${path}.${key}`, input[key]);
  }
  return out;
}

function parseHzOverrides(input: unknown): HzRoomRulesOverrides {
  if (!isObj(input)) throw new ProtocolError('mahjongRules.hz 必须是对象');
  assertAllowedKeys('mahjongRules.hz', input, HZ_KEY_SET);
  const out: HzRoomRulesOverrides = {};
  if (input.hongzhong !== undefined) {
    out.hongzhong = parseHzBoolGroup(
      'mahjongRules.hz.hongzhong',
      input.hongzhong,
      HZ_HONGZHONG_KEYS,
    ) as HzRoomRulesOverrides['hongzhong'];
  }
  if (input.wildcard !== undefined) {
    out.wildcard = parseHzBoolGroup(
      'mahjongRules.hz.wildcard',
      input.wildcard,
      HZ_WILDCARD_KEYS,
    ) as HzRoomRulesOverrides['wildcard'];
  }
  if (input.fan !== undefined) {
    if (!isObj(input.fan)) throw new ProtocolError('mahjongRules.hz.fan 必须是对象');
    const rawFan = input.fan;
    assertAllowedKeys(
      'mahjongRules.hz.fan',
      rawFan,
      new Set(['sevenPairsWithWildcard', 'goldenWaitMode']),
    );
    const parsedFan: NonNullable<HzRoomRulesOverrides['fan']> = {};
    if (rawFan.sevenPairsWithWildcard !== undefined) {
      parsedFan.sevenPairsWithWildcard = boolAt(
        'mahjongRules.hz.fan.sevenPairsWithWildcard',
        rawFan.sevenPairsWithWildcard,
      );
    }
    if (rawFan.goldenWaitMode !== undefined) {
      parsedFan.goldenWaitMode = oneOfAt<HzGoldenWaitMode>(
        'mahjongRules.hz.fan.goldenWaitMode',
        rawFan.goldenWaitMode,
        ['off', 'natural', 'effective'] as const,
      );
    }
    out.fan = parsedFan;
  }
  if (input.other !== undefined) {
    out.other = parseHzBoolGroup('mahjongRules.hz.other', input.other, [
      'tingIncludesRedDragon',
    ]) as HzRoomRulesOverrides['other'];
  }
  return out;
}

/** 解析建房 `mahjongRules` 覆盖（按变体族白名单）。`sx` 拒绝（使用 `sxRules`）。 */
export function parseMahjongRoomOverrides(
  variant: MahjongVariant,
  input: unknown,
): MahjongRoomRulesOverrides {
  if (variant === 'sx') {
    throw new ProtocolError('山西麻将规则请使用 sxRules');
  }
  if (variant === 'ermj') {
    throw new ProtocolError('二人麻将规则不支持通用 mahjongRules 覆盖（请使用 ermjRules）');
  }
  if (!isObj(input)) throw new ProtocolError('建房 mahjongRules 覆盖必须是对象');
  if (variant === 'tdh') {
    assertAllowedKeys('mahjongRules', input, new Set(['tdh']));
    if (input.tdh === undefined) return {};
    return { tdh: parseTdhOverrides(input.tdh) };
  }
  if (isHongzhongVariantLocal(variant)) {
    assertAllowedKeys('mahjongRules', input, new Set([...CHENGDU_KEY_SET, 'hz']));
    const out: MahjongRoomRulesOverrides = parseChengduOverrides(input);
    if (input.hz !== undefined) out.hz = parseHzOverrides(input.hz);
    return out;
  }
  if (variant === 'xzdd' || variant === 'xlch') {
    assertAllowedKeys('mahjongRules', input, CHENGDU_KEY_SET);
    return parseChengduOverrides(input);
  }
  throw new ProtocolError(`不支持的麻将变体 ${String(variant)}`);
}

/** 严格 preset ↔ variant 匹配（不改动宽松的 `assertMahjongRulesVariant` 既有行为）。 */
export function mahjongPresetMatchesVariant(
  variant: MahjongVariant,
  rules: { preset?: string; tdh?: unknown; hz?: unknown; sx?: unknown; ermj?: unknown },
): boolean {
  if (variant === 'sx') return rules.preset === 'shanxi';
  if (variant === 'tdh') return rules.preset === 'tuidaohu';
  if (variant === 'ermj') return rules.preset === 'ermj';
  if (isHongzhongVariantLocal(variant)) return rules.preset === 'chengdu_hz';
  if (variant === 'xzdd' || variant === 'xlch') {
    return rules.preset === 'chengdu' || rules.preset === 'sbr';
  }
  return false;
}

export function assertMahjongPresetForVariant(
  variant: MahjongVariant,
  rules: { preset?: string; tdh?: unknown; hz?: unknown; sx?: unknown; ermj?: unknown },
): void {
  if (!mahjongPresetMatchesVariant(variant, rules)) {
    throw new ProtocolError(
      `variant=${variant} 与规则预设 ${JSON.stringify(rules.preset ?? null)} 不一致`,
    );
  }
}

function applyChengduOverrides(
  target: Record<string, unknown>,
  overrides: ChengduRoomRulesOverrides,
): void {
  for (const key of CHENGDU_RULE_KEYS) {
    const value = (overrides as Record<string, unknown>)[key];
    if (value !== undefined) target[key] = value;
  }
}

function cloneJson<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/** 全局默认 + 覆盖 → 完整校验后的麻将规则快照（按变体族）。 */
export function mergeMahjongRoomRules(
  variant: MahjongVariant,
  base: MahjongRulesConfig,
  overrides: MahjongRoomRulesOverrides,
): MahjongRulesConfig {
  if (variant === 'sx') {
    throw new ProtocolError('山西麻将规则请使用 sxRules');
  }
  if (variant === 'ermj') {
    throw new ProtocolError('二人麻将规则请使用 ermjRules');
  }
  if (variant === 'tdh') {
    if (base.preset !== 'tuidaohu') {
      throw new ProtocolError(`variant=tdh 需要 preset=tuidaohu 规则（收到 ${JSON.stringify(base.preset)}）`);
    }
    const baseTdh: TdhRulesConfig = base.tdh ?? DEFAULT_TDH_RULES;
    const ov = overrides.tdh ?? {};
    const mergedTwoPlayer = {
      ...baseTdh.twoPlayer,
      ...(ov.allowChi === undefined ? {} : { allowChi: ov.allowChi }),
      ...(ov.allowDiscardWin === undefined ? {} : { allowDiscardWin: ov.allowDiscardWin }),
      ...(ov.allowMultiWin === undefined ? {} : { allowMultiWin: ov.allowMultiWin }),
      ...(ov.allowRobKong === undefined ? {} : { allowRobKong: ov.allowRobKong }),
      ...(ov.drawWallLeft === undefined ? {} : { drawWallLeft: ov.drawWallLeft }),
      ...(ov.refundGangOnDraw === undefined ? {} : { refundGangOnDraw: ov.refundGangOnDraw }),
      ...(ov.maCount === undefined ? {} : { maCount: ov.maCount }),
      ghost: {
        ...baseTdh.twoPlayer.ghost,
        ...(ov.ghost?.mode === undefined ? {} : { mode: ov.ghost.mode }),
      },
    };
    const mergedTdh: Record<string, unknown> = {
      ...baseTdh,
      gangScores: { ...baseTdh.gangScores, ...(ov.gangScores ?? {}) },
      multipliers: { ...baseTdh.multipliers, ...(ov.multipliers ?? {}) },
      twoPlayer: mergedTwoPlayer,
    };
    for (const [key, value] of Object.entries(ov)) {
      if (
        key === 'gangScores' ||
        key === 'multipliers' ||
        key === 'maCount' ||
        key === 'ghost' ||
        value === undefined
      ) {
        continue;
      }
      mergedTdh[key] = value;
    }
    const parsed = parseMahjongRules({
      preset: 'tuidaohu',
      rulesVersion: base.rulesVersion,
      claimWindowMs: base.claimWindowMs,
      tdh: mergedTdh,
    });
    assertMahjongRulesVariant('tdh', parsed);
    assertMahjongPresetForVariant('tdh', parsed);
    return parsed;
  }
  if (isHongzhongVariantLocal(variant)) {
    if (base.preset !== 'chengdu_hz') {
      throw new ProtocolError(
        `variant=${variant} 需要 preset=chengdu_hz 规则（收到 ${JSON.stringify(base.preset)}）`,
      );
    }
    const merged = cloneJson(base) as MahjongRulesConfig & Record<string, unknown>;
    applyChengduOverrides(merged, overrides);
    const baseHz = base.hz ?? DEFAULT_HZ_RULES;
    const oh = overrides.hz ?? {};
    merged.hz = {
      hongzhong: { ...baseHz.hongzhong, ...(oh.hongzhong ?? {}) },
      wildcard: { ...baseHz.wildcard, ...(oh.wildcard ?? {}) },
      fan: { ...baseHz.fan, ...(oh.fan ?? {}) },
      other: { ...baseHz.other, ...(oh.other ?? {}) },
    } as HzRulesConfig;
    const parsed = parseMahjongRules(merged);
    assertMahjongRulesVariant(variant, parsed);
    assertMahjongPresetForVariant(variant, parsed);
    return parsed;
  }
  if (variant === 'xzdd' || variant === 'xlch') {
    if (base.preset !== 'chengdu' && base.preset !== 'sbr') {
      throw new ProtocolError(
        `variant=${variant} 需要 preset=chengdu 或 sbr 规则（收到 ${JSON.stringify(base.preset)}）`,
      );
    }
    const merged = cloneJson(base) as MahjongRulesConfig & Record<string, unknown>;
    applyChengduOverrides(merged, overrides);
    const parsed = parseMahjongRules(merged);
    assertMahjongRulesVariant(variant, parsed);
    assertMahjongPresetForVariant(variant, parsed);
    return parsed;
  }
  throw new ProtocolError(`不支持的麻将变体 ${String(variant)}`);
}

/** 解析并校验房间 `mahjongRules` 快照（非 sx；按变体族校验 preset）。 */
export function parseMahjongRoomRulesSnapshot(
  variant: MahjongVariant,
  input: unknown,
): MahjongRulesConfig {
  if (variant === 'sx') {
    throw new ProtocolError('山西麻将快照请使用 sxRules');
  }
  if (variant === 'tdh' && isObj(input)) {
    // 房间快照可能以完整 MahjongRulesConfig（tuidaohu 预设）形态落盘（merge 产物），
    // 其余顶层字段会被 parseMahjongRulesSnapshot 忽略；这里只拒绝未知键。
    const allowed = new Set([
      'preset',
      'rulesVersion',
      'claimWindowMs',
      'tdh',
      'scoringPolicy',
      'fanBase',
      'fanCap',
      'fanTable',
      'additiveFanTable',
      'rootIncludesKong',
      'selfDrawMode',
      'minFanToHu',
      'exchangeThreeEnabled',
      'exchangeDirection',
      'lastFourForcedHu',
      'passHuMode',
      'directGangMode',
      'gangTransfer',
      'refundOnDraw',
      'huazhuMode',
      'huazhuPayees',
      'chajiaoEnabled',
      'chajiaoAllSameState',
      'optionalFans',
      'exchangeWindowMs',
      'lackWindowMs',
    ]);
    for (const key of Object.keys(input)) {
      if (!allowed.has(key)) {
        throw new ProtocolError(`variant=tdh 规则快照含未知键 "${key}"`);
      }
    }
  }
  const parsed = parseMahjongRulesSnapshot(input);
  assertMahjongPresetForVariant(variant, parsed);
  assertMahjongRulesVariant(variant, parsed);
  return parsed;
}
