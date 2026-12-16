/**
 * 广东推倒胡（variant='tdh'）的轻开关规则对象。
 *
 * 默认值 = 广东推倒胡口径；广东/北方差异（吃牌、点炮/一炮多响、抢杠、流局阈值、
 * 退杠、杠分、附加倍率、牌型倍数）全部可配。严格校验：未知键/类型错/越界 ⇒ ProtocolError。
 */
import { ProtocolError } from '../validate';

export const MAHJONG_TDH_FAN_KEYS = [
  'jiHu',
  'pengPengHu',
  'qiDui',
  'hunYiSe',
  'qingYiSe',
  'haoHuaQiDui',
  'hunPeng',
  'hunYaoJiu',
  'xiaoSanYuan',
  'xiaoSiXi',
  'qingPeng',
  'qingQiDui',
  'ziYiSe',
  'qingYaoJiu',
  'daSanYuan',
  'daSiXi',
  'shiSanYao',
] as const;
export type TdhFanKey = (typeof MAHJONG_TDH_FAN_KEYS)[number];

export const MAHJONG_TDH_MULTIPLIER_KEYS = [
  'selfDraw',
  'winAfterKong',
  'robbingKong',
  'shootAfterKong',
  'menQing',
  'duanYaoJiu',
  'allYaoJiu',
  'haiDi',
] as const;
export type TdhMultiplierKey = (typeof MAHJONG_TDH_MULTIPLIER_KEYS)[number];

export type TdhGangScores = Record<'melded' | 'added' | 'concealed', number>;

export type TdhMultipliers = Record<TdhMultiplierKey, number>;
export type TdhFanTable = Record<TdhFanKey, number>;

export interface TdhRulesConfig {
  allowChi: boolean;
  allowDiscardWin: boolean;
  allowMultiWin: boolean;
  allowRobKong: boolean;
  drawWallLeft: number;
  refundGangOnDraw: boolean;
  gangScores: TdhGangScores;
  multipliers: TdhMultipliers;
  fanTable: TdhFanTable;
}

const defaultFanTable: TdhFanTable = {
  jiHu: 1,
  pengPengHu: 2,
  qiDui: 2,
  hunYiSe: 2,
  qingYiSe: 4,
  haoHuaQiDui: 4,
  hunPeng: 4,
  hunYaoJiu: 6,
  xiaoSanYuan: 6,
  xiaoSiXi: 6,
  qingPeng: 6,
  qingQiDui: 6,
  ziYiSe: 8,
  qingYaoJiu: 8,
  daSanYuan: 8,
  daSiXi: 10,
  shiSanYao: 10,
};

const defaultMultipliers: TdhMultipliers = {
  selfDraw: 2,
  winAfterKong: 2,
  robbingKong: 2,
  shootAfterKong: 2,
  menQing: 2,
  duanYaoJiu: 2,
  allYaoJiu: 2,
  haiDi: 2,
};

export const DEFAULT_TDH_RULES: Readonly<TdhRulesConfig> = Object.freeze({
  allowChi: false,
  allowDiscardWin: false,
  allowMultiWin: false,
  allowRobKong: true,
  drawWallLeft: 10,
  refundGangOnDraw: false,
  gangScores: Object.freeze({ melded: 3, added: 1, concealed: 2 }) as TdhGangScores,
  multipliers: Object.freeze({ ...defaultMultipliers }) as TdhMultipliers,
  fanTable: Object.freeze({ ...defaultFanTable }) as TdhFanTable,
});

const TOP_KEYS = new Set<string>([
  'allowChi',
  'allowDiscardWin',
  'allowMultiWin',
  'allowRobKong',
  'drawWallLeft',
  'refundGangOnDraw',
  'gangScores',
  'multipliers',
  'fanTable',
]);
const BOOL_KEYS = ['allowChi', 'allowDiscardWin', 'allowMultiWin', 'allowRobKong', 'refundGangOnDraw'] as const;

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function clone(): TdhRulesConfig {
  return {
    ...DEFAULT_TDH_RULES,
    gangScores: { ...DEFAULT_TDH_RULES.gangScores },
    multipliers: { ...DEFAULT_TDH_RULES.multipliers },
    fanTable: { ...DEFAULT_TDH_RULES.fanTable },
  };
}

function intIn(path: string, v: unknown, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
    throw new ProtocolError(`${path} 必须是 ${min}..${max} 的整数（收到 ${JSON.stringify(v)}）`);
  }
  return v;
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

/** 合并默认值并严格校验 `tdh` 规则对象；`undefined`/`null` → 默认副本。 */
export function parseTdhRules(input: unknown): TdhRulesConfig {
  if (input === undefined || input === null) return clone();
  if (!isObj(input)) throw new ProtocolError('mahjongRules.tdh 必须是对象');
  for (const key of Object.keys(input)) {
    if (!TOP_KEYS.has(key)) throw new ProtocolError(`mahjongRules.tdh 含未知键 "${key}"`);
  }
  const out = clone();
  for (const key of BOOL_KEYS) {
    const v = input[key];
    if (v === undefined) continue;
    if (typeof v !== 'boolean') {
      throw new ProtocolError(`mahjongRules.tdh.${key} 必须是 boolean（收到 ${JSON.stringify(v)}）`);
    }
    out[key] = v;
  }
  if (input.drawWallLeft !== undefined) {
    out.drawWallLeft = intIn('mahjongRules.tdh.drawWallLeft', input.drawWallLeft, 0, 32);
  }
  out.gangScores = parseSubInts(
    'mahjongRules.tdh.gangScores',
    input.gangScores,
    DEFAULT_TDH_RULES.gangScores,
    ['melded', 'added', 'concealed'],
    0,
    10,
  );
  out.multipliers = parseSubInts(
    'mahjongRules.tdh.multipliers',
    input.multipliers,
    DEFAULT_TDH_RULES.multipliers,
    MAHJONG_TDH_MULTIPLIER_KEYS,
    1,
    10,
  );
  out.fanTable = parseSubInts(
    'mahjongRules.tdh.fanTable',
    input.fanTable,
    DEFAULT_TDH_RULES.fanTable,
    MAHJONG_TDH_FAN_KEYS,
    0,
    64,
  );
  return out;
}

/** 从完整规则对象取 tdh 轻开关；缺失（非 tuidaohu 预设）⇒ ProtocolError。 */
export function tdhRulesOf(rules: { preset?: string; tdh?: TdhRulesConfig }): TdhRulesConfig {
  if (!rules.tdh) throw new ProtocolError('当前规则不是广东推倒胡预设（缺 tdh 规则对象）');
  return rules.tdh;
}
