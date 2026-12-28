/**
 * 麻将规则快照（协议层唯一定义 + 默认值/严格校验）。
 *
 * 放在 protocol 是硬约束：config-service 的写入口只依赖 protocol，不能 import shared。
 * shared 只 re-export 这里的 parser/defaults。
 */
import { ProtocolError } from '../validate';
import {
  DEFAULT_ERMJ_RULES_CONFIG,
  parseErmjRules,
  ermjRulesOf,
  type ErmjRulesConfig,
  type ErmjRoomRulesOverrides,
} from './ermj-rules';
import { DEFAULT_TDH_RULES, parseTdhRules, type TdhRulesConfig } from './tdh-rules';
import { DEFAULT_HZ_RULES, parseHzRules, type HzRulesConfig } from './hz-rules';
import {
  DEFAULT_SX_RULES,
  parseSxRules,
  sxRulesOf,
  type SxRoomRulesOverrides,
  type SxRulesConfig,
} from './sx-rules';

export type MahjongPreset = 'chengdu' | 'sbr' | 'tuidaohu' | 'shanxi' | 'chengdu_hz' | 'ermj';
export type MahjongScoringPolicy = 'named' | 'additive';
export type MahjongSelfDrawMode = 'addBase' | 'addFan' | 'addPoint' | 'none';
export type MahjongExchangeDirection = 'random' | 'clockwise' | 'counterclockwise' | 'opposite';
export type MahjongDirectGangMode = 'contract' | 'everyone';
export type MahjongGangTransfer = 'none' | 'toEachWinner' | 'split';
export type MahjongRefundOnDraw = 'nonReadyAll' | 'kongDeclarerOnly';
export type MahjongHuazhuMode = 'payEach' | 'burn48' | 'off';
export type MahjongHuazhuPayees = 'active' | 'nonFlowerPig';
export type MahjongChajiaoAllSameState = 'none' | 'pay';
export type MahjongPassHuMode = 'off' | 'sameTile' | 'sameTileOrHigherFan';

export interface MahjongOptionalFans {
  duanYaoJiu: number;
  haiDi: number;
  perGang: number;
  shuangLong: number;
  sanLong: number;
  shiBaLuoHan: number;
  tianHu: number;
  diHu: number;
}

export interface MahjongRulesConfig {
  preset: MahjongPreset;
  rulesVersion: number;

  scoringPolicy: MahjongScoringPolicy;
  fanBase: 0 | 1;
  fanCap: number;
  fanTable: Record<string, number>;
  additiveFanTable: Record<string, number>;
  rootIncludesKong: boolean;
  selfDrawMode: MahjongSelfDrawMode;
  minFanToHu: number;

  exchangeThreeEnabled: boolean;
  exchangeDirection: MahjongExchangeDirection;
  lastFourForcedHu: boolean;
  passHuMode: MahjongPassHuMode;

  directGangMode: MahjongDirectGangMode;
  gangTransfer: MahjongGangTransfer;
  refundOnDraw: MahjongRefundOnDraw;
  huazhuMode: MahjongHuazhuMode;
  huazhuPayees: MahjongHuazhuPayees;
  chajiaoEnabled: boolean;
  chajiaoAllSameState: MahjongChajiaoAllSameState;

  optionalFans: MahjongOptionalFans;

  claimWindowMs: number;
  exchangeWindowMs: number;
  lackWindowMs: number;
  /** 广东推倒胡轻开关（仅 `preset='tuidaohu'` 出现；其它预设拒绝该键）。 */
  tdh?: TdhRulesConfig;
  /** 山西麻将统一配置（仅 `preset='shanxi'` 出现；其它预设拒绝该键）。 */
  sx?: SxRulesConfig;
  /** 红中麻将统一配置（仅 `preset='chengdu_hz'` 出现；其它预设拒绝该键）。 */
  hz?: HzRulesConfig;
  /** 二人麻将规则配置（仅 `preset='ermj'` 出现；其它预设拒绝该键）。 */
  ermj?: ErmjRulesConfig;
}

export type MahjongRulesPublic = MahjongRulesConfig;

export const MAHJONG_NAMED_FAN_KEYS = [
  'pingHu',
  'duiDuiHu',
  'qingYiSe',
  'daiYaoJiu',
  'qiDui',
  'qingDui',
  'jiangDui',
  'longQiDui',
  'qingQiDui',
  'qingYaoJiu',
  'qingLongQiDui',
  'gangShangHua',
  'gangShangPao',
  'qiangGangHu',
  'jinGouDiao',
  'gen',
  'ziMo',
] as const;

export const MAHJONG_ADDITIVE_FAN_KEYS = [
  'root',
  'allPungs',
  'goldenWait',
  'fullFlush',
  'sevenPairs',
  'winAfterKong',
  'shootAfterKong',
  'robbingKong',
  'underTheSea',
] as const;

export const MAHJONG_OPTIONAL_FAN_KEYS = [
  'duanYaoJiu',
  'haiDi',
  'perGang',
  'shuangLong',
  'sanLong',
  'shiBaLuoHan',
  'tianHu',
  'diHu',
] as const;

const zeroOptionalFans: MahjongOptionalFans = {
  duanYaoJiu: 0,
  haiDi: 0,
  perGang: 0,
  shuangLong: 0,
  sanLong: 0,
  shiBaLuoHan: 0,
  tianHu: 0,
  diHu: 0,
};

const chengduFanTable: Record<string, number> = {
  pingHu: 1,
  duiDuiHu: 2,
  qingYiSe: 3,
  daiYaoJiu: 3,
  qiDui: 3,
  qingDui: 4,
  jiangDui: 4,
  longQiDui: 5,
  qingQiDui: 5,
  qingYaoJiu: 5,
  qingLongQiDui: 6,
  gangShangHua: 1,
  gangShangPao: 1,
  qiangGangHu: 1,
  jinGouDiao: 1,
  gen: 1,
  ziMo: 1,
};

const sbrAdditiveFanTable: Record<string, number> = {
  root: 1,
  allPungs: 1,
  goldenWait: 1,
  fullFlush: 2,
  sevenPairs: 2,
  winAfterKong: 1,
  shootAfterKong: 1,
  robbingKong: 1,
  underTheSea: 1,
};

export const DEFAULT_CHENGDU_RULES: Readonly<MahjongRulesConfig> = Object.freeze({
  preset: 'chengdu',
  rulesVersion: 1,
  scoringPolicy: 'named',
  fanBase: 1,
  fanCap: 6,
  fanTable: Object.freeze({ ...chengduFanTable }) as Record<string, number>,
  additiveFanTable: Object.freeze({}) as Record<string, number>,
  rootIncludesKong: false,
  selfDrawMode: 'addBase',
  minFanToHu: 0,
  exchangeThreeEnabled: true,
  exchangeDirection: 'random',
  lastFourForcedHu: true,
  passHuMode: 'sameTileOrHigherFan',
  directGangMode: 'contract',
  gangTransfer: 'toEachWinner',
  refundOnDraw: 'nonReadyAll',
  huazhuMode: 'payEach',
  huazhuPayees: 'active',
  chajiaoEnabled: true,
  chajiaoAllSameState: 'pay',
  optionalFans: Object.freeze({ ...zeroOptionalFans }) as MahjongOptionalFans,
  claimWindowMs: 5000,
  exchangeWindowMs: 15000,
  lackWindowMs: 15000,
});

export const DEFAULT_SBR_RULES: Readonly<MahjongRulesConfig> = Object.freeze({
  preset: 'sbr',
  rulesVersion: 1,
  scoringPolicy: 'additive',
  fanBase: 0,
  fanCap: 3,
  fanTable: Object.freeze({}) as Record<string, number>,
  additiveFanTable: Object.freeze({ ...sbrAdditiveFanTable }) as Record<string, number>,
  rootIncludesKong: true,
  selfDrawMode: 'addPoint',
  minFanToHu: 0,
  exchangeThreeEnabled: false,
  exchangeDirection: 'random',
  lastFourForcedHu: true,
  passHuMode: 'sameTile',
  directGangMode: 'contract',
  gangTransfer: 'none',
  refundOnDraw: 'kongDeclarerOnly',
  huazhuMode: 'burn48',
  huazhuPayees: 'active',
  chajiaoEnabled: true,
  chajiaoAllSameState: 'none',
  optionalFans: Object.freeze({ ...zeroOptionalFans }) as MahjongOptionalFans,
  claimWindowMs: 5000,
  exchangeWindowMs: 15000,
  lackWindowMs: 15000,
});

/**
 * 广东推倒胡完整预设对象（填满旧字段默认，保证客户端守卫/类型形状一致）。
 * 真正判分只用 `tdh`；任何四川字段对 `tuidaohu` 无意义。
 */
export const DEFAULT_TUIDAOHU_RULES: Readonly<MahjongRulesConfig> = Object.freeze({
  ...DEFAULT_CHENGDU_RULES,
  preset: 'tuidaohu',
  rulesVersion: 1,
  fanTable: Object.freeze({}) as Record<string, number>,
  additiveFanTable: Object.freeze({}) as Record<string, number>,
  optionalFans: Object.freeze({ ...zeroOptionalFans }) as MahjongOptionalFans,
  exchangeThreeEnabled: false,
  claimWindowMs: 5000,
  tdh: DEFAULT_TDH_RULES,
});

/** 广东推倒胡配置输入形态（4 键；DB 种子与后台编辑的规范 JSON）。 */
export const DEFAULT_TUIDAOHU_RULES_INPUT = Object.freeze({
  preset: 'tuidaohu' as const,
  rulesVersion: 1,
  claimWindowMs: 5000,
  tdh: DEFAULT_TDH_RULES,
});

/**
 * 山西麻将完整预设对象（中性旧字段底；真正规则只看 `sx`）。
 * 旧字段显式关掉换三张/最后四张强胡/花猪/查叫，避免通用代码误触发旧流程。
 */
export const DEFAULT_SHANXI_RULES: Readonly<MahjongRulesConfig> = Object.freeze({
  ...DEFAULT_CHENGDU_RULES,
  preset: 'shanxi',
  rulesVersion: 1,
  fanTable: Object.freeze({}) as Record<string, number>,
  additiveFanTable: Object.freeze({}) as Record<string, number>,
  optionalFans: Object.freeze({ ...zeroOptionalFans }) as MahjongOptionalFans,
  exchangeThreeEnabled: false,
  lastFourForcedHu: false,
  passHuMode: 'off',
  gangTransfer: 'none',
  huazhuMode: 'off',
  chajiaoEnabled: false,
  chajiaoAllSameState: 'none',
  claimWindowMs: 5000,
  sx: DEFAULT_SX_RULES,
});

/**
 * 二人麻将完整预设对象（中性旧字段底；真正规则只看 `ermj`）。
 * 显式中性旧值，不残留成都默认（fanCap/exchange/step 等），避免通用代码误触发旧流程。
 */
export const DEFAULT_ERMJ_RULES: Readonly<MahjongRulesConfig> = Object.freeze({
  preset: 'ermj',
  rulesVersion: 1,
  scoringPolicy: 'named',
  fanBase: 1,
  fanCap: 1,
  fanTable: Object.freeze({}) as Record<string, number>,
  additiveFanTable: Object.freeze({}) as Record<string, number>,
  rootIncludesKong: false,
  selfDrawMode: 'addBase',
  minFanToHu: 0,
  exchangeThreeEnabled: false,
  exchangeDirection: 'random',
  lastFourForcedHu: false,
  passHuMode: 'off',
  directGangMode: 'contract',
  gangTransfer: 'none',
  refundOnDraw: 'kongDeclarerOnly',
  huazhuMode: 'off',
  huazhuPayees: 'active',
  chajiaoEnabled: false,
  chajiaoAllSameState: 'none',
  optionalFans: Object.freeze({ ...zeroOptionalFans }) as MahjongOptionalFans,
  claimWindowMs: 5000,
  exchangeWindowMs: 15000,
  lackWindowMs: 15000,
  ermj: DEFAULT_ERMJ_RULES_CONFIG,
});

/**
 * 红中麻将完整预设对象：顶层复用成都默认字段，`hz` 承载红中/癞子/番型/其余配置。
 */
export const DEFAULT_CHENGDU_HZ_RULES: Readonly<MahjongRulesConfig> = Object.freeze({
  ...DEFAULT_CHENGDU_RULES,
  preset: 'chengdu_hz',
  rulesVersion: 1,
  hz: DEFAULT_HZ_RULES,
});

/** 红中麻将配置输入形态（DB 种子与后台编辑的规范 JSON）。 */
export const DEFAULT_CHENGDU_HZ_RULES_INPUT: Readonly<MahjongRulesConfig> = Object.freeze(
  JSON.parse(JSON.stringify(DEFAULT_CHENGDU_HZ_RULES)) as MahjongRulesConfig,
);

const TOP_KEYS = new Set<string>([
  'preset',
  'rulesVersion',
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
  'claimWindowMs',
  'exchangeWindowMs',
  'lackWindowMs',
]);

const BOOLEAN_KEYS = [
  'rootIncludesKong',
  'exchangeThreeEnabled',
  'lastFourForcedHu',
  'chajiaoEnabled',
] as const;

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function intIn(key: string, v: unknown, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
    throw new ProtocolError(`${key} 必须是 ${min}..${max} 的整数（收到 ${JSON.stringify(v)}）`);
  }
  return v;
}

function oneOf<T extends string>(key: string, v: unknown, values: readonly T[]): T {
  if (typeof v !== 'string' || !(values as readonly string[]).includes(v)) {
    throw new ProtocolError(`${key} 必须是 ${values.join(' | ')} 之一（收到 ${JSON.stringify(v)}）`);
  }
  return v as T;
}

function fanTableOf(key: string, v: unknown, allowed: readonly string[]): Record<string, number> {
  if (!isObj(v)) throw new ProtocolError(`${key} 必须是对象`);
  const out: Record<string, number> = {};
  for (const [fanKey, value] of Object.entries(v)) {
    if (!allowed.includes(fanKey)) throw new ProtocolError(`${key} 含未知番种 "${fanKey}"`);
    out[fanKey] = intIn(`${key}.${fanKey}`, value, 0, 20);
  }
  return out;
}

/**
 * 合并 preset 默认值并严格校验；未知键/越界 ⇒ `ProtocolError`。
 * `undefined`/`null` ⇒ chengdu 默认副本（旧配置缺段）。
 */
export function parseMahjongRules(input: unknown): MahjongRulesConfig {
  if (input === undefined || input === null) return clone(DEFAULT_CHENGDU_RULES);
  if (!isObj(input)) throw new ProtocolError('mahjongRules must be an object');
  const preset =
    input.preset === undefined
      ? 'chengdu'
      : oneOf('preset', input.preset, ['chengdu', 'sbr', 'tuidaohu', 'shanxi', 'chengdu_hz', 'ermj'] as const);
  if (preset === 'shanxi') {
    for (const key of Object.keys(input)) {
      if (key !== 'preset' && key !== 'rulesVersion' && key !== 'claimWindowMs' && key !== 'sx') {
        throw new ProtocolError(`mahjongRules contains unknown key "${key}" for preset shanxi`);
      }
    }
    const out = clone(DEFAULT_SHANXI_RULES) as MahjongRulesConfig;
    if (input.rulesVersion !== undefined) {
      out.rulesVersion = intIn('mahjongRules.rulesVersion', input.rulesVersion, 1, 1_000_000_000);
    }
    if (input.claimWindowMs !== undefined) {
      out.claimWindowMs = intIn('mahjongRules.claimWindowMs', input.claimWindowMs, 1000, 60_000);
    }
    if (input.sx !== undefined) out.sx = parseSxRules(input.sx);
    else out.sx = parseSxRules(undefined);
    return out;
  }
  if (preset === 'tuidaohu') {
    for (const key of Object.keys(input)) {
      if (key !== 'preset' && key !== 'rulesVersion' && key !== 'claimWindowMs' && key !== 'tdh') {
        throw new ProtocolError(`mahjongRules contains unknown key "${key}" for preset tuidaohu`);
      }
    }
    const out = clone(DEFAULT_TUIDAOHU_RULES) as MahjongRulesConfig;
    if (input.rulesVersion !== undefined) {
      out.rulesVersion = intIn('mahjongRules.rulesVersion', input.rulesVersion, 1, 1_000_000_000);
    }
    if (input.claimWindowMs !== undefined) {
      out.claimWindowMs = intIn('mahjongRules.claimWindowMs', input.claimWindowMs, 1000, 60_000);
    }
    if (input.tdh !== undefined) out.tdh = parseTdhRules(input.tdh);
    return out;
  }
  if (preset === 'ermj') {
    for (const key of Object.keys(input)) {
      if (key !== 'preset' && key !== 'rulesVersion' && key !== 'claimWindowMs' && key !== 'ermj') {
        throw new ProtocolError(`mahjongRules contains unknown key "${key}" for preset ermj`);
      }
    }
    const out = clone(DEFAULT_ERMJ_RULES) as MahjongRulesConfig;
    if (input.rulesVersion !== undefined) {
      out.rulesVersion = intIn('mahjongRules.rulesVersion', input.rulesVersion, 1, 1_000_000_000);
    }
    if (input.claimWindowMs !== undefined) {
      out.claimWindowMs = intIn('mahjongRules.claimWindowMs', input.claimWindowMs, 1000, 60_000);
    }
    out.ermj = parseErmjRules(input.ermj);
    return out;
  }
  const hzPreset = preset === 'chengdu_hz';
  const out = clone(
    hzPreset ? DEFAULT_CHENGDU_HZ_RULES : preset === 'sbr' ? DEFAULT_SBR_RULES : DEFAULT_CHENGDU_RULES,
  ) as MahjongRulesConfig;
  out.preset = preset;

  for (const key of Object.keys(input)) {
    if (key === 'preset') continue;
    if (hzPreset && key === 'hz') continue;
    if (!TOP_KEYS.has(key)) throw new ProtocolError(`mahjongRules contains unknown key "${key}"`);
  }
  for (const key of BOOLEAN_KEYS) {
    const v = input[key];
    if (v === undefined) continue;
    if (typeof v !== 'boolean') throw new ProtocolError(`mahjongRules.${key} must be a boolean`);
    out[key] = v;
  }
  if (input.rulesVersion !== undefined) {
    out.rulesVersion = intIn('mahjongRules.rulesVersion', input.rulesVersion, 1, 1_000_000_000);
  }
  if (input.scoringPolicy !== undefined) {
    out.scoringPolicy = oneOf('mahjongRules.scoringPolicy', input.scoringPolicy, ['named', 'additive'] as const);
  }
  if (input.fanBase !== undefined) {
    const v = input.fanBase;
    if (v !== 0 && v !== 1) throw new ProtocolError('mahjongRules.fanBase must be 0 or 1');
    out.fanBase = v;
  }
  if (input.fanCap !== undefined) out.fanCap = intIn('mahjongRules.fanCap', input.fanCap, 1, 8);
  if (input.fanTable !== undefined) {
    out.fanTable = { ...out.fanTable, ...fanTableOf('mahjongRules.fanTable', input.fanTable, MAHJONG_NAMED_FAN_KEYS) };
  }
  if (input.additiveFanTable !== undefined) {
    out.additiveFanTable = {
      ...out.additiveFanTable,
      ...fanTableOf('mahjongRules.additiveFanTable', input.additiveFanTable, MAHJONG_ADDITIVE_FAN_KEYS),
    };
  }
  if (input.selfDrawMode !== undefined) {
    out.selfDrawMode = oneOf('mahjongRules.selfDrawMode', input.selfDrawMode, [
      'addBase', 'addFan', 'addPoint', 'none',
    ] as const);
  }
  if (input.minFanToHu !== undefined) out.minFanToHu = intIn('mahjongRules.minFanToHu', input.minFanToHu, 0, 6);
  if (input.exchangeDirection !== undefined) {
    out.exchangeDirection = oneOf('mahjongRules.exchangeDirection', input.exchangeDirection, [
      'random', 'clockwise', 'counterclockwise', 'opposite',
    ] as const);
  }
  if (input.passHuMode !== undefined) {
    out.passHuMode = oneOf('mahjongRules.passHuMode', input.passHuMode, [
      'off', 'sameTile', 'sameTileOrHigherFan',
    ] as const);
  }
  if (input.directGangMode !== undefined) {
    out.directGangMode = oneOf('mahjongRules.directGangMode', input.directGangMode, ['contract', 'everyone'] as const);
  }
  if (input.gangTransfer !== undefined) {
    out.gangTransfer = oneOf('mahjongRules.gangTransfer', input.gangTransfer, [
      'none', 'toEachWinner', 'split',
    ] as const);
  }
  if (input.refundOnDraw !== undefined) {
    out.refundOnDraw = oneOf('mahjongRules.refundOnDraw', input.refundOnDraw, [
      'nonReadyAll', 'kongDeclarerOnly',
    ] as const);
  }
  if (input.huazhuMode !== undefined) {
    out.huazhuMode = oneOf('mahjongRules.huazhuMode', input.huazhuMode, ['payEach', 'burn48', 'off'] as const);
  }
  if (input.huazhuPayees !== undefined) {
    out.huazhuPayees = oneOf('mahjongRules.huazhuPayees', input.huazhuPayees, ['active', 'nonFlowerPig'] as const);
  }
  if (input.chajiaoAllSameState !== undefined) {
    out.chajiaoAllSameState = oneOf('mahjongRules.chajiaoAllSameState', input.chajiaoAllSameState, [
      'none', 'pay',
    ] as const);
  }
  if (input.optionalFans !== undefined) {
    const fans = fanTableOf('mahjongRules.optionalFans', input.optionalFans, MAHJONG_OPTIONAL_FAN_KEYS);
    out.optionalFans = { ...out.optionalFans, ...fans } as MahjongOptionalFans;
  }
  for (const key of ['claimWindowMs', 'exchangeWindowMs', 'lackWindowMs'] as const) {
    const v = input[key];
    if (v !== undefined) out[key] = intIn(`mahjongRules.${key}`, v, 1000, 60_000);
  }
  if (hzPreset) {
    if (input.hz !== undefined) out.hz = parseHzRules(input.hz);
    else out.hz = parseHzRules(undefined);
  }
  return out;
}

export function parseMahjongRulesSnapshot(input: unknown): MahjongRulesConfig {
  if (isObj(input) && input.preset === 'tuidaohu') {
    return parseMahjongRules({
      preset: 'tuidaohu',
      ...(input.rulesVersion === undefined ? {} : { rulesVersion: input.rulesVersion }),
      ...(input.claimWindowMs === undefined ? {} : { claimWindowMs: input.claimWindowMs }),
      ...(input.tdh === undefined ? {} : { tdh: input.tdh }),
    });
  }
  if (isObj(input) && input.preset === 'shanxi') {
    return parseMahjongRules({
      preset: 'shanxi',
      ...(input.rulesVersion === undefined ? {} : { rulesVersion: input.rulesVersion }),
      ...(input.claimWindowMs === undefined ? {} : { claimWindowMs: input.claimWindowMs }),
      ...(input.sx === undefined ? {} : { sx: input.sx }),
    });
  }
  if (isObj(input) && input.preset === 'ermj') {
    return parseMahjongRules({
      preset: 'ermj',
      ...(input.rulesVersion === undefined ? {} : { rulesVersion: input.rulesVersion }),
      ...(input.claimWindowMs === undefined ? {} : { claimWindowMs: input.claimWindowMs }),
      ...(input.ermj === undefined ? {} : { ermj: input.ermj }),
    });
  }
  return parseMahjongRules(input);
}

export function mahjongRulesPreset(preset: MahjongPreset): MahjongRulesConfig {
  return clone(
    preset === 'sbr'
      ? DEFAULT_SBR_RULES
      : preset === 'tuidaohu'
        ? DEFAULT_TUIDAOHU_RULES
        : preset === 'shanxi'
          ? DEFAULT_SHANXI_RULES
          : preset === 'ermj'
            ? DEFAULT_ERMJ_RULES
            : preset === 'chengdu_hz'
              ? DEFAULT_CHENGDU_HZ_RULES
              : DEFAULT_CHENGDU_RULES,
  ) as MahjongRulesConfig;
}

/** 建房覆盖合并：全局 ermj 规则 + 白名单覆盖 → 完整解析（gangScores 逐键合并）。 */
export function mergeErmjRules(
  base: MahjongRulesConfig,
  overrides: ErmjRoomRulesOverrides,
): MahjongRulesConfig {
  const baseErmj = ermjRulesOf(base);
  const mergedErmj: Record<string, unknown> = {
    ...baseErmj,
    ...overrides,
    gangScores: { ...baseErmj.gangScores, ...(overrides.gangScores ?? {}) },
  };
  return parseMahjongRules({
    preset: 'ermj',
    rulesVersion: base.rulesVersion,
    claimWindowMs: base.claimWindowMs,
    ermj: mergedErmj,
  });
}

/** 建房覆盖合并：全局 sx 规则 + 白名单覆盖 → 完整解析（嵌套逐键合并；互斥在此校验）。 */
export function mergeSxRules(
  base: MahjongRulesConfig,
  overrides: SxRoomRulesOverrides,
): MahjongRulesConfig {
  const baseSx = sxRulesOf(base);
  const mergedSx: Record<string, unknown> = {
    ...baseSx,
    ...overrides,
    gangScores: { ...baseSx.gangScores, ...(overrides.gangScores ?? {}) },
    multipliers: { ...baseSx.multipliers, ...(overrides.multipliers ?? {}) },
    fanTable: baseSx.fanTable,
  };
  return parseMahjongRules({
    preset: 'shanxi',
    rulesVersion: base.rulesVersion,
    claimWindowMs: base.claimWindowMs,
    sx: mergedSx,
  });
}
