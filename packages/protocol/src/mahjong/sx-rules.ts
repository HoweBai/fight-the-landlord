/**
 * 山西麻将（variant='sx'）统一直辖规则对象。
 *
 * 默认值 = 中性通用口径（不强制报听/缺门、乱将、可点炮+自摸、番数倍数制、7 墩流局）。
 * 严格校验：未知键/类型错/越界/互斥冲突 ⇒ ProtocolError。
 * 建房覆盖（parseSxRoomOverrides）白名单不含 fanTable / 顶层快照键。
 */
import { ProtocolError } from '../validate';
import type { MahjongVariant } from './variant';

export const MAHJONG_SX_FAN_KEYS = [
  'pingHu',
  'pengPengHu',
  'qiDui',
  'qingYiSe',
  'haoHuaQiDui',
  'yiTiaoLong',
  'qingLong',
  'ziYiSe',
  'shiSanYao',
] as const;
export type SxFanKey = (typeof MAHJONG_SX_FAN_KEYS)[number];

export const MAHJONG_SX_MULTIPLIER_KEYS = [
  'selfDraw',
  'winAfterKong',
  'robbingKong',
  'haiDi',
] as const;
export type SxMultiplierKey = (typeof MAHJONG_SX_MULTIPLIER_KEYS)[number];

export type SxTingMode = 'none' | 'required';
export type SxLackMode = 'none' | 'requireOne';
export type SxJiangMode = 'any' | 'twoFiveEight';
export type SxScoringMode = 'fan' | 'point';
export type SxBaopaiMode = 'none' | 'notReadyPaysAll';

export type SxGangScores = Record<'melded' | 'added' | 'concealed', number>;
export type SxMultipliers = Record<SxMultiplierKey, number>;
export type SxFanTable = Record<SxFanKey, number>;

export interface SxRulesConfig {
  tingMode: SxTingMode;
  lackMode: SxLackMode;
  jiangMode: SxJiangMode;
  allowDiscardWin: boolean;
  allowMultiWin: boolean;
  allowRobKong: boolean;
  scoringMode: SxScoringMode;
  baopaiMode: SxBaopaiMode;
  refundGangOnDraw: boolean;
  drawWallStacks: number;
  drawWallStacksPerGang: number;
  dealerMultiplier: number;
  gangScores: SxGangScores;
  multipliers: SxMultipliers;
  pointMinSelfDraw: number;
  pointMinDiscardWin: number;
  pointSelfDrawMultiplier: number;
  fanTable: SxFanTable;
}

/** 4 键规范快照（房间 meta / DB 种子 / game.start 输入；含 claimWindowMs）。 */
export interface SxRulesInput {
  preset: 'shanxi';
  rulesVersion: number;
  claimWindowMs: number;
  sx: SxRulesConfig;
}

/** 建房可覆盖白名单（不含 fanTable 与顶层快照键；嵌套对象允许子集）。 */
export interface SxRoomRulesOverrides {
  tingMode?: SxTingMode;
  lackMode?: SxLackMode;
  jiangMode?: SxJiangMode;
  allowDiscardWin?: boolean;
  allowMultiWin?: boolean;
  allowRobKong?: boolean;
  scoringMode?: SxScoringMode;
  baopaiMode?: SxBaopaiMode;
  refundGangOnDraw?: boolean;
  drawWallStacks?: number;
  drawWallStacksPerGang?: number;
  dealerMultiplier?: number;
  gangScores?: Partial<SxGangScores>;
  multipliers?: Partial<SxMultipliers>;
  pointMinSelfDraw?: number;
  pointMinDiscardWin?: number;
  pointSelfDrawMultiplier?: number;
}

const defaultFanTable: SxFanTable = {
  pingHu: 1,
  pengPengHu: 2,
  qiDui: 2,
  qingYiSe: 4,
  haoHuaQiDui: 4,
  yiTiaoLong: 4,
  qingLong: 8,
  ziYiSe: 8,
  shiSanYao: 8,
};

const defaultMultipliers: SxMultipliers = {
  selfDraw: 2,
  winAfterKong: 2,
  robbingKong: 2,
  haiDi: 2,
};

export const DEFAULT_SX_RULES: Readonly<SxRulesConfig> = Object.freeze({
  tingMode: 'none',
  lackMode: 'none',
  jiangMode: 'any',
  allowDiscardWin: true,
  allowMultiWin: false,
  allowRobKong: true,
  scoringMode: 'fan',
  baopaiMode: 'none',
  refundGangOnDraw: false,
  drawWallStacks: 7,
  drawWallStacksPerGang: 1,
  dealerMultiplier: 1,
  gangScores: Object.freeze({ melded: 1, added: 1, concealed: 2 }) as SxGangScores,
  multipliers: Object.freeze({ ...defaultMultipliers }) as SxMultipliers,
  pointMinSelfDraw: 3,
  pointMinDiscardWin: 6,
  pointSelfDrawMultiplier: 2,
  fanTable: Object.freeze({ ...defaultFanTable }) as SxFanTable,
});

export const DEFAULT_SHANXI_RULES_INPUT: Readonly<SxRulesInput> = Object.freeze({
  preset: 'shanxi',
  rulesVersion: 1,
  claimWindowMs: 5000,
  sx: DEFAULT_SX_RULES,
});

const FULL_KEYS: readonly (keyof SxRulesConfig)[] = [
  'tingMode',
  'lackMode',
  'jiangMode',
  'allowDiscardWin',
  'allowMultiWin',
  'allowRobKong',
  'scoringMode',
  'baopaiMode',
  'refundGangOnDraw',
  'drawWallStacks',
  'drawWallStacksPerGang',
  'dealerMultiplier',
  'gangScores',
  'multipliers',
  'pointMinSelfDraw',
  'pointMinDiscardWin',
  'pointSelfDrawMultiplier',
  'fanTable',
];

const BOOL_KEYS = [
  'allowDiscardWin',
  'allowMultiWin',
  'allowRobKong',
  'refundGangOnDraw',
] as const;

const INT_KEYS: Partial<Record<keyof SxRulesConfig, [number, number]>> = {
  drawWallStacks: [1, 13],
  drawWallStacksPerGang: [0, 4],
  dealerMultiplier: [1, 10],
  pointMinSelfDraw: [1, 10],
  pointMinDiscardWin: [1, 10],
  pointSelfDrawMultiplier: [1, 10],
};

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function clone(): SxRulesConfig {
  return {
    ...DEFAULT_SX_RULES,
    gangScores: { ...DEFAULT_SX_RULES.gangScores },
    multipliers: { ...DEFAULT_SX_RULES.multipliers },
    fanTable: { ...DEFAULT_SX_RULES.fanTable },
  };
}

function intIn(path: string, v: unknown, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
    throw new ProtocolError(`${path} 必须是 ${min}..${max} 的整数（收到 ${JSON.stringify(v)}）`);
  }
  return v;
}

function oneOf<T extends string>(path: string, v: unknown, values: readonly T[]): T {
  if (typeof v !== 'string' || !(values as readonly string[]).includes(v)) {
    throw new ProtocolError(`${path} 必须是 ${values.join(' | ')} 之一（收到 ${JSON.stringify(v)}）`);
  }
  return v as T;
}

function parseSubInts<T extends Record<string, number>>(
  path: string,
  input: unknown,
  defaults: T,
  keys: readonly string[],
  min: number,
  max: number,
): T {
  if (input === undefined) return { ...defaults };
  if (!isObj(input)) throw new ProtocolError(`${path} 必须是对象`);
  const allowed = new Set(keys);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) throw new ProtocolError(`${path} 含未知键 "${key}"`);
  }
  const out: Record<string, number> = { ...defaults };
  for (const key of keys) {
    const v = input[key];
    if (v === undefined) continue;
    out[key] = intIn(`${path}.${key}`, v, min, max);
  }
  return out as T;
}

function parsePartialSubInts<T extends Record<string, number>>(
  path: string,
  input: unknown,
  keys: readonly string[],
  min: number,
  max: number,
): Partial<T> {
  if (!isObj(input)) throw new ProtocolError(`${path} 必须是对象`);
  const allowed = new Set(keys);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) throw new ProtocolError(`${path} 含未知键 "${key}"`);
  }
  const out: Record<string, number> = {};
  for (const key of keys) {
    const v = input[key];
    if (v === undefined) continue;
    out[key] = intIn(`${path}.${key}`, v, min, max);
  }
  return out as Partial<T>;
}

function applyRuleFields(
  target: SxRulesConfig,
  input: Record<string, unknown>,
  path: string,
  allowFanTable: boolean,
): void {
  const allowed = new Set<string>(allowFanTable ? FULL_KEYS : FULL_KEYS.filter((k) => k !== 'fanTable'));
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) throw new ProtocolError(`${path} 含未知键 "${key}"`);
  }
  if (input.tingMode !== undefined) {
    target.tingMode = oneOf(`${path}.tingMode`, input.tingMode, ['none', 'required'] as const);
  }
  if (input.lackMode !== undefined) {
    target.lackMode = oneOf(`${path}.lackMode`, input.lackMode, ['none', 'requireOne'] as const);
  }
  if (input.jiangMode !== undefined) {
    target.jiangMode = oneOf(`${path}.jiangMode`, input.jiangMode, ['any', 'twoFiveEight'] as const);
  }
  if (input.scoringMode !== undefined) {
    target.scoringMode = oneOf(`${path}.scoringMode`, input.scoringMode, ['fan', 'point'] as const);
  }
  if (input.baopaiMode !== undefined) {
    target.baopaiMode = oneOf(`${path}.baopaiMode`, input.baopaiMode, [
      'none', 'notReadyPaysAll',
    ] as const);
  }
  for (const key of BOOL_KEYS) {
    const v = input[key];
    if (v === undefined) continue;
    if (typeof v !== 'boolean') {
      throw new ProtocolError(`${path}.${key} 必须是 boolean（收到 ${JSON.stringify(v)}）`);
    }
    target[key] = v;
  }
  for (const [key, [min, max]] of Object.entries(INT_KEYS) as Array<
    [keyof SxRulesConfig, [number, number]]
  >) {
    const v = input[key as string];
    if (v === undefined) continue;
    (target as unknown as Record<string, unknown>)[key as string] = intIn(
      `${path}.${String(key)}`,
      v,
      min,
      max,
    );
  }
  if (input.gangScores !== undefined) {
    target.gangScores = parseSubInts(
      `${path}.gangScores`,
      input.gangScores,
      DEFAULT_SX_RULES.gangScores,
      ['melded', 'added', 'concealed'],
      0,
      10,
    );
  }
  if (input.multipliers !== undefined) {
    target.multipliers = parseSubInts(
      `${path}.multipliers`,
      input.multipliers,
      DEFAULT_SX_RULES.multipliers,
      MAHJONG_SX_MULTIPLIER_KEYS,
      1,
      10,
    );
  }
  if (allowFanTable && input.fanTable !== undefined) {
    target.fanTable = parseSubInts(
      `${path}.fanTable`,
      input.fanTable,
      DEFAULT_SX_RULES.fanTable,
      MAHJONG_SX_FAN_KEYS,
      0,
      64,
    );
  }
}

function assertSxCrossRules(path: string, rules: SxRulesConfig): void {
  if (rules.baopaiMode === 'notReadyPaysAll' && rules.tingMode !== 'required') {
    throw new ProtocolError(`${path}.baopaiMode=notReadyPaysAll 要求 tingMode=required`);
  }
}

/** 合并默认值并严格校验完整 sx 规则对象；仅 undefined ⇒ 默认副本（null/非对象拒绝）。 */
export function parseSxRules(input: unknown): SxRulesConfig {
  if (input === undefined) return clone();
  if (!isObj(input)) throw new ProtocolError('mahjongRules.sx 必须是对象');
  const out = clone();
  applyRuleFields(out, input, 'mahjongRules.sx', true);
  assertSxCrossRules('mahjongRules.sx', out);
  return out;
}

/** 解析建房覆盖白名单（不做互斥校验；互斥在 mergeSxRules 合并后校验）。 */
export function parseSxRoomOverrides(input: unknown): SxRoomRulesOverrides {
  if (input === undefined) return {};
  if (!isObj(input)) throw new ProtocolError('建房 sxRules 覆盖必须是对象');
  const full = clone();
  applyRuleFields(full, input, 'sxRules', false);
  const out: SxRoomRulesOverrides = {};
  for (const key of Object.keys(input)) {
    const raw = input[key];
    if (raw === undefined) continue; // 显式 undefined 视作未提供（不覆盖全局默认）
    if (key === 'gangScores') {
      out.gangScores = parsePartialSubInts<SxGangScores>(
        'sxRules.gangScores',
        raw,
        ['melded', 'added', 'concealed'],
        0,
        10,
      );
    } else if (key === 'multipliers') {
      out.multipliers = parsePartialSubInts<SxMultipliers>(
        'sxRules.multipliers',
        raw,
        MAHJONG_SX_MULTIPLIER_KEYS,
        1,
        10,
      );
    } else {
      (out as Record<string, unknown>)[key] = (full as unknown as Record<string, unknown>)[key];
    }
  }
  return out;
}

/** `sx` 规则对象读取；缺失或 preset 非 shanxi ⇒ ProtocolError。 */
export function sxRulesOf(rules: { preset?: string; sx?: SxRulesConfig }): SxRulesConfig {
  if (rules.preset !== 'shanxi' || !rules.sx) {
    throw new ProtocolError('当前规则不是山西麻将预设（缺 sx 规则对象）');
  }
  return rules.sx;
}

/** 从完整规则对象提取 4 键规范快照（含 claimWindowMs）。 */
export function toSxRulesInput(rules: {
  preset?: string;
  rulesVersion?: number;
  claimWindowMs?: number;
  sx?: SxRulesConfig;
}): SxRulesInput {
  const sx = sxRulesOf(rules);
  return {
    preset: 'shanxi',
    rulesVersion: typeof rules.rulesVersion === 'number' ? rules.rulesVersion : 1,
    claimWindowMs: typeof rules.claimWindowMs === 'number' ? rules.claimWindowMs : 5000,
    sx: parseSxRules(sx),
  };
}

/** 变体与规则预设一致性校验：sx ⇔ preset='shanxi'+sx；非 sx 不得 shanxi。 */
export function assertMahjongRulesVariant(
  variant: MahjongVariant,
  rules: { preset?: string; sx?: unknown; hz?: unknown; tdh?: unknown; ermj?: unknown },
): void {
  if (variant === 'sx') {
    if (rules.preset !== 'shanxi' || !rules.sx || rules.hz !== undefined || rules.ermj !== undefined) {
      throw new ProtocolError(`variant=sx 需要 preset=shanxi 规则（收到 ${JSON.stringify(rules.preset)}）`);
    }
    return;
  }
  if (variant === 'ermj') {
    if (
      rules.preset !== 'ermj' ||
      rules.ermj === undefined ||
      rules.sx !== undefined ||
      rules.tdh !== undefined ||
      rules.hz !== undefined
    ) {
      throw new ProtocolError(`variant=ermj 需要 preset=ermj 规则（收到 ${JSON.stringify(rules.preset)}）`);
    }
    return;
  }
  if (variant === 'xzdd_hz' || variant === 'xlch_hz') {
    if (rules.preset !== 'chengdu_hz' || rules.hz === undefined) {
      throw new ProtocolError(
        `variant=${variant} 需要 preset=chengdu_hz 且包含 hz 规则（收到 ${JSON.stringify(rules.preset)}）`,
      );
    }
    if (rules.sx !== undefined) throw new ProtocolError(`variant=${variant} 不接受 shanxi 规则`);
    if (rules.ermj !== undefined) throw new ProtocolError(`variant=${variant} 不接受 ermj 规则`);
    return;
  }
  if (rules.preset === 'shanxi' || rules.sx !== undefined) {
    throw new ProtocolError(`variant=${variant} 不接受 shanxi 规则`);
  }
  if (rules.preset === 'chengdu_hz' || rules.hz !== undefined) {
    throw new ProtocolError(`variant=${variant} 不接受 chengdu_hz/hz 规则`);
  }
  if (rules.preset === 'ermj' || rules.ermj !== undefined) {
    throw new ProtocolError(`variant=${variant} 不接受 ermj 规则`);
  }
  if ((variant === 'xzdd' || variant === 'xlch') && (rules.preset === 'tuidaohu' || rules.preset === 'shanxi')) {
    throw new ProtocolError(`variant=${variant} 不接受 ${String(rules.preset)} 规则`);
  }
}
