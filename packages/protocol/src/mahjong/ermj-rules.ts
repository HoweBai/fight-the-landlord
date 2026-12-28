/**
 * 二人麻将（variant='ermj'）规则对象（12 字段 + 4 键快照输入）。
 *
 * 严格校验：未知键/类型错/越界 ⇒ ProtocolError。
 * 好友房覆盖白名单 = 全部 12 字段（不含 claimWindowMs/preset/rulesVersion）。
 */
import { ProtocolError } from '../validate';

export type ErmjGangScores = Record<'melded' | 'added' | 'concealed', number>;

export interface ErmjRulesConfig {
  allowDiscardWin: boolean;
  allowRobKong: boolean;
  allowChi: boolean;
  minFanToHu: number;
  fanCap: number;
  drawWallLeft: number;
  passHuLock: boolean;
  gangPayEnabled: boolean;
  gangScores: ErmjGangScores;
  refundGangOnDraw: boolean;
}

/** 4 键规范快照（房间 meta / DB 种子 / game.start 输入）。 */
export interface ErmjRulesInput {
  preset: 'ermj';
  rulesVersion: number;
  claimWindowMs: number;
  ermj: ErmjRulesConfig;
}

/** 建房可覆盖白名单（12 字段可选；gangScores 允许子集）。 */
export type ErmjRoomRulesOverrides = Partial<Omit<ErmjRulesConfig, 'gangScores'>> & {
  gangScores?: Partial<ErmjGangScores>;
};

export const DEFAULT_ERMJ_RULES_CONFIG: Readonly<ErmjRulesConfig> = Object.freeze({
  allowDiscardWin: true,
  allowRobKong: true,
  allowChi: true,
  minFanToHu: 0,
  fanCap: 0,
  drawWallLeft: 0,
  passHuLock: false,
  gangPayEnabled: false,
  gangScores: Object.freeze({ melded: 1, added: 1, concealed: 2 }) as ErmjGangScores,
  refundGangOnDraw: false,
});

export const DEFAULT_ERMJ_RULES_INPUT: Readonly<ErmjRulesInput> = Object.freeze({
  preset: 'ermj',
  rulesVersion: 1,
  claimWindowMs: 5000,
  ermj: DEFAULT_ERMJ_RULES_CONFIG,
});

const BOOL_KEYS = [
  'allowDiscardWin',
  'allowRobKong',
  'allowChi',
  'passHuLock',
  'gangPayEnabled',
  'refundGangOnDraw',
] as const;

const INT_KEYS: Readonly<Record<string, [number, number]>> = {
  minFanToHu: [0, 200],
  fanCap: [0, 999],
  drawWallLeft: [0, 32],
};

const GANG_KEYS = ['melded', 'added', 'concealed'] as const;

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function intIn(path: string, v: unknown, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
    throw new ProtocolError(`${path} 必须是 ${min}..${max} 的整数（收到 ${JSON.stringify(v)}）`);
  }
  return v;
}

function clone(): ErmjRulesConfig {
  return {
    ...DEFAULT_ERMJ_RULES_CONFIG,
    gangScores: { ...DEFAULT_ERMJ_RULES_CONFIG.gangScores },
  };
}

function applyFields(
  target: ErmjRulesConfig,
  input: Record<string, unknown>,
  path: string,
  allowGangScores: boolean,
): void {
  const allowed = new Set<string>([
    ...BOOL_KEYS,
    ...Object.keys(INT_KEYS),
    ...(allowGangScores ? ['gangScores'] : []),
  ]);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) throw new ProtocolError(`${path} 含未知键 "${key}"`);
  }
  for (const key of BOOL_KEYS) {
    const v = input[key];
    if (v === undefined) continue;
    if (typeof v !== 'boolean') {
      throw new ProtocolError(`${path}.${key} 必须是 boolean（收到 ${JSON.stringify(v)}）`);
    }
    target[key] = v;
  }
  for (const [key, [min, max]] of Object.entries(INT_KEYS)) {
    const v = input[key];
    if (v === undefined) continue;
    (target as unknown as Record<string, unknown>)[key] = intIn(`${path}.${key}`, v, min, max);
  }
  if (input.gangScores !== undefined) {
    target.gangScores = parseGangScores(`${path}.gangScores`, input.gangScores, DEFAULT_ERMJ_RULES_CONFIG.gangScores);
  }
}

function parseGangScores(
  path: string,
  input: unknown,
  defaults: ErmjGangScores,
): ErmjGangScores {
  if (!isObj(input)) throw new ProtocolError(`${path} 必须是对象`);
  const allowed = new Set<string>(GANG_KEYS);
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) throw new ProtocolError(`${path} 含未知键 "${key}"`);
  }
  const out: ErmjGangScores = { ...defaults };
  for (const key of GANG_KEYS) {
    const v = input[key];
    if (v === undefined) continue;
    out[key] = intIn(`${path}.${key}`, v, 0, 10);
  }
  return out;
}

/** 合并默认值并严格校验完整 ermj 规则对象；仅 undefined ⇒ 默认副本（null/非对象拒绝）。 */
export function parseErmjRules(input: unknown): ErmjRulesConfig {
  if (input === undefined) return clone();
  if (!isObj(input)) throw new ProtocolError('mahjongRules.ermj 必须是对象');
  const out = clone();
  applyFields(out, input, 'mahjongRules.ermj', true);
  return out;
}

/** 解析建房覆盖白名单（12 字段可选；gangScores 允许子集）。 */
export function parseErmjRoomOverrides(input: unknown): ErmjRoomRulesOverrides {
  if (input === undefined) return {};
  if (!isObj(input)) throw new ProtocolError('建房 ermjRules 覆盖必须是对象');
  const full = clone();
  applyFields(full, input, 'ermjRules', true);
  const out: ErmjRoomRulesOverrides = {};
  for (const key of Object.keys(input)) {
    const raw = input[key];
    if (raw === undefined) continue;
    if (key === 'gangScores') {
      out.gangScores = parseGangScores('ermjRules.gangScores', raw, { melded: 0, added: 0, concealed: 0 });
      const partial: Partial<ErmjGangScores> = {};
      for (const g of GANG_KEYS) {
        if (isObj(raw) && raw[g] !== undefined) partial[g] = (full.gangScores)[g];
      }
      out.gangScores = partial;
    } else {
      (out as Record<string, unknown>)[key] = (full as unknown as Record<string, unknown>)[key];
    }
  }
  return out;
}

/** `ermj` 规则对象读取；缺失或 preset 非 ermj ⇒ ProtocolError。 */
export function ermjRulesOf(rules: { preset?: string; ermj?: ErmjRulesConfig }): ErmjRulesConfig {
  if (rules.preset !== 'ermj' || !rules.ermj) {
    throw new ProtocolError('当前规则不是二人麻将预设（缺 ermj 规则对象）');
  }
  return rules.ermj;
}

/** 从完整规则对象提取 4 键规范快照（含 claimWindowMs）。 */
export function toErmjRulesInput(rules: {
  preset?: string;
  rulesVersion?: number;
  claimWindowMs?: number;
  ermj?: ErmjRulesConfig;
}): ErmjRulesInput {
  const ermj = ermjRulesOf(rules);
  return {
    preset: 'ermj',
    rulesVersion: typeof rules.rulesVersion === 'number' ? rules.rulesVersion : 1,
    claimWindowMs: typeof rules.claimWindowMs === 'number' ? rules.claimWindowMs : 5000,
    ermj: parseErmjRules(ermj),
  };
}
