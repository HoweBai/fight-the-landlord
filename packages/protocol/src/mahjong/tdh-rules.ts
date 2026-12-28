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

export const MAHJONG_TDH_GHOST_MODES = [
  'none',
  'baiBan',
  'hongZhong',
  'flowers',
  'fan',
  'fanDouble',
] as const;
export type TdhGhostMode = (typeof MAHJONG_TDH_GHOST_MODES)[number];

export interface TdhGhostRules {
  mode: TdhGhostMode;
  discardable: boolean;
  fullGhostsHu: boolean;
  noGhostMultiplier: number;
  manGuiFan: number;
}

export interface TdhTwoPlayerRules {
  allowChi?: boolean;
  allowDiscardWin?: boolean;
  allowMultiWin?: boolean;
  allowRobKong?: boolean;
  drawWallLeft: number;
  refundGangOnDraw: boolean;
  gangScores?: Partial<TdhGangScores>;
  multipliers?: Partial<TdhMultipliers>;
  fanTable?: Partial<TdhFanTable>;
  ghost: TdhGhostRules;
  maCount: number;
}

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
  ghost: TdhGhostRules;
  maCount: number;
  twoPlayer: TdhTwoPlayerRules;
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

export const DEFAULT_TDH_GHOST_RULES: Readonly<TdhGhostRules> = Object.freeze({
  mode: 'none',
  discardable: false,
  fullGhostsHu: true,
  noGhostMultiplier: 2,
  manGuiFan: 6,
});

/**
 * 二人场默认覆盖块（分阶段落地：C1 drawWallLeft/refundGangOnDraw；C2 maCount；C4 ghost.mode）。
 * 缺省字段从基础规则继承；这里只列需要改变的字段。
 */
export const DEFAULT_TDH_TWO_PLAYER_RULES: Readonly<TdhTwoPlayerRules> = Object.freeze({
  drawWallLeft: 4,
  refundGangOnDraw: true,
  ghost: Object.freeze({
    mode: 'flowers',
    discardable: false,
    fullGhostsHu: true,
    noGhostMultiplier: 2,
    manGuiFan: 6,
  }) as TdhGhostRules,
  maCount: 4,
});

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
  ghost: DEFAULT_TDH_GHOST_RULES,
  maCount: 0,
  twoPlayer: DEFAULT_TDH_TWO_PLAYER_RULES,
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
  'ghost',
  'maCount',
  'twoPlayer',
]);
const BOOL_KEYS = ['allowChi', 'allowDiscardWin', 'allowMultiWin', 'allowRobKong', 'refundGangOnDraw'] as const;
const TWO_PLAYER_KEYS = new Set<string>([
  'allowChi',
  'allowDiscardWin',
  'allowMultiWin',
  'allowRobKong',
  'drawWallLeft',
  'refundGangOnDraw',
  'gangScores',
  'multipliers',
  'fanTable',
  'ghost',
  'maCount',
]);
const GHOST_KEYS = new Set<string>([
  'mode',
  'discardable',
  'fullGhostsHu',
  'noGhostMultiplier',
  'manGuiFan',
]);

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function cloneGhost(g: TdhGhostRules): TdhGhostRules {
  return { ...g };
}

function cloneTwoPlayer(tp: TdhTwoPlayerRules): TdhTwoPlayerRules {
  return {
    ...tp,
    ghost: cloneGhost(tp.ghost),
    ...(tp.gangScores ? { gangScores: { ...tp.gangScores } } : {}),
    ...(tp.multipliers ? { multipliers: { ...tp.multipliers } } : {}),
    ...(tp.fanTable ? { fanTable: { ...tp.fanTable } } : {}),
  };
}

function clone(): TdhRulesConfig {
  return {
    ...DEFAULT_TDH_RULES,
    gangScores: { ...DEFAULT_TDH_RULES.gangScores },
    multipliers: { ...DEFAULT_TDH_RULES.multipliers },
    fanTable: { ...DEFAULT_TDH_RULES.fanTable },
    ghost: cloneGhost(DEFAULT_TDH_RULES.ghost),
    twoPlayer: cloneTwoPlayer(DEFAULT_TDH_RULES.twoPlayer),
  };
}

function parseGhost(path: string, input: unknown, defaults: TdhGhostRules): TdhGhostRules {
  if (input === undefined) return cloneGhost(defaults);
  if (!isObj(input)) throw new ProtocolError(`${path} 必须是对象`);
  for (const key of Object.keys(input)) {
    if (!GHOST_KEYS.has(key)) throw new ProtocolError(`${path} 含未知键 "${key}"`);
  }
  const out = cloneGhost(defaults);
  if (input.mode !== undefined) {
    if (
      typeof input.mode !== 'string' ||
      !(MAHJONG_TDH_GHOST_MODES as readonly string[]).includes(input.mode)
    ) {
      throw new ProtocolError(
        `${path}.mode 必须是 ${MAHJONG_TDH_GHOST_MODES.join(' | ')}（收到 ${JSON.stringify(input.mode)}）`,
      );
    }
    out.mode = input.mode as TdhGhostMode;
  }
  for (const key of ['discardable', 'fullGhostsHu'] as const) {
    const v = input[key];
    if (v === undefined) continue;
    if (typeof v !== 'boolean') throw new ProtocolError(`${path}.${key} 必须是 boolean`);
    out[key] = v;
  }
  if (input.noGhostMultiplier !== undefined) {
    out.noGhostMultiplier = intIn(`${path}.noGhostMultiplier`, input.noGhostMultiplier, 1, 10);
  }
  if (input.manGuiFan !== undefined) {
    out.manGuiFan = intIn(`${path}.manGuiFan`, input.manGuiFan, 1, 64);
  }
  return out;
}

function parseTwoPlayer(input: unknown): TdhTwoPlayerRules {
  const defaults = DEFAULT_TDH_TWO_PLAYER_RULES;
  if (input === undefined || input === null) return cloneTwoPlayer({ ...defaults });
  if (!isObj(input)) throw new ProtocolError('mahjongRules.tdh.twoPlayer 必须是对象');
  for (const key of Object.keys(input)) {
    if (!TWO_PLAYER_KEYS.has(key)) throw new ProtocolError(`mahjongRules.tdh.twoPlayer 含未知键 "${key}"`);
  }
  const out: TdhTwoPlayerRules = {
    ...cloneTwoPlayer({ ...defaults }),
  };
  for (const key of ['allowChi', 'allowDiscardWin', 'allowMultiWin', 'allowRobKong'] as const) {
    const v = input[key];
    if (v === undefined) continue;
    if (typeof v !== 'boolean') throw new ProtocolError(`mahjongRules.tdh.twoPlayer.${key} 必须是 boolean`);
    out[key] = v;
  }
  if (input.drawWallLeft !== undefined) {
    out.drawWallLeft = intIn('mahjongRules.tdh.twoPlayer.drawWallLeft', input.drawWallLeft, 0, 32);
  }
  if (input.refundGangOnDraw !== undefined) {
    if (typeof input.refundGangOnDraw !== 'boolean') {
      throw new ProtocolError('mahjongRules.tdh.twoPlayer.refundGangOnDraw 必须是 boolean');
    }
    out.refundGangOnDraw = input.refundGangOnDraw;
  }
  if (input.maCount !== undefined) {
    out.maCount = intIn('mahjongRules.tdh.twoPlayer.maCount', input.maCount, 0, 8);
  }
  out.ghost = parseGhost('mahjongRules.tdh.twoPlayer.ghost', input.ghost, defaults.ghost);
  if (input.gangScores !== undefined) {
    out.gangScores = parseSubInts(
      'mahjongRules.tdh.twoPlayer.gangScores',
      input.gangScores,
      {} as Partial<TdhGangScores>,
      ['melded', 'added', 'concealed'],
      0,
      10,
    );
  }
  if (input.multipliers !== undefined) {
    out.multipliers = parseSubInts(
      'mahjongRules.tdh.twoPlayer.multipliers',
      input.multipliers,
      {} as Partial<TdhMultipliers>,
      MAHJONG_TDH_MULTIPLIER_KEYS,
      1,
      10,
    );
  }
  if (input.fanTable !== undefined) {
    out.fanTable = parseSubInts(
      'mahjongRules.tdh.twoPlayer.fanTable',
      input.fanTable,
      {} as Partial<TdhFanTable>,
      MAHJONG_TDH_FAN_KEYS,
      0,
      64,
    );
  }
  return out;
}

/** 生效规则解析：4 人忽略 twoPlayer 并强制关闭鬼牌/买马；2 人按五级优先级合并（房间覆盖由调用方在之前叠加到基础规则）。 */
export function resolveTdhRulesForPlayerCount(
  rules: TdhRulesConfig,
  playerCount: 2 | 4,
): TdhRulesConfig {
  if (playerCount === 4) {
    return {
      ...rules,
      gangScores: { ...rules.gangScores },
      multipliers: { ...rules.multipliers },
      fanTable: { ...rules.fanTable },
      ghost: { ...rules.ghost, mode: 'none' },
      maCount: 0,
      twoPlayer: cloneTwoPlayer(rules.twoPlayer ?? DEFAULT_TDH_TWO_PLAYER_RULES),
    };
  }
  const tp = rules.twoPlayer ?? DEFAULT_TDH_TWO_PLAYER_RULES;
  return {
    ...rules,
    allowChi: tp.allowChi ?? rules.allowChi,
    allowDiscardWin: tp.allowDiscardWin ?? rules.allowDiscardWin,
    allowMultiWin: tp.allowMultiWin ?? rules.allowMultiWin,
    allowRobKong: tp.allowRobKong ?? rules.allowRobKong,
    drawWallLeft: tp.drawWallLeft,
    refundGangOnDraw: tp.refundGangOnDraw,
    gangScores: { ...rules.gangScores, ...(tp.gangScores ?? {}) },
    multipliers: { ...rules.multipliers, ...(tp.multipliers ?? {}) },
    fanTable: { ...rules.fanTable, ...(tp.fanTable ?? {}) },
    ghost: { ...rules.ghost, ...tp.ghost },
    maCount: tp.maCount,
    twoPlayer: cloneTwoPlayer(tp),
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
  if (input.ghost !== undefined) {
    out.ghost = parseGhost('mahjongRules.tdh.ghost', input.ghost, DEFAULT_TDH_GHOST_RULES);
  }
  if (input.maCount !== undefined) {
    out.maCount = intIn('mahjongRules.tdh.maCount', input.maCount, 0, 8);
  }
  if (input.twoPlayer !== undefined) {
    out.twoPlayer = parseTwoPlayer(input.twoPlayer);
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
