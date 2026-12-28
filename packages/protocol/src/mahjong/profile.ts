/**
 * 麻将通用规则 profile 注册表（2026-12-21）。
 *
 * - `profileId` 是不可变标识：base profile id = 现有变体名（继承基础规则）；
 *   option profile 为成都四变体的换三张 on/off 组合，`resolveMahjongProfileRules`
 *   在规则快照上覆盖 `exchangeThreeEnabled`。
 * - 注册表只描述规则选项，不携带后台启停策略（策略在 `game.mahjong.<v>.exchangeThreeSelectable`）。
 */
import type { MahjongRulesConfig } from './rules';
import type { MahjongVariant } from './variant';

export type MahjongProfileId = string;

export interface MahjongProfileOptions {
  readonly exchangeThree?: boolean;
}

export interface MahjongProfileDef {
  readonly id: MahjongProfileId;
  readonly version: number;
  readonly family: 'chengdu' | 'tdh' | 'sx' | 'ermj';
  readonly baseVariant: MahjongVariant;
  readonly options: MahjongProfileOptions;
  readonly option: boolean;
}

const BASE_PROFILES: readonly MahjongProfileDef[] = [
  { id: 'xzdd', version: 1, family: 'chengdu', baseVariant: 'xzdd', options: {}, option: false },
  { id: 'xlch', version: 1, family: 'chengdu', baseVariant: 'xlch', options: {}, option: false },
  { id: 'xzdd_hz', version: 1, family: 'chengdu', baseVariant: 'xzdd_hz', options: {}, option: false },
  { id: 'xlch_hz', version: 1, family: 'chengdu', baseVariant: 'xlch_hz', options: {}, option: false },
  { id: 'tdh', version: 1, family: 'tdh', baseVariant: 'tdh', options: {}, option: false },
  { id: 'sx', version: 1, family: 'sx', baseVariant: 'sx', options: {}, option: false },
  { id: 'ermj', version: 1, family: 'ermj', baseVariant: 'ermj', options: {}, option: false },
];

const CHENGDU_VARIANTS = ['xzdd', 'xlch', 'xzdd_hz', 'xlch_hz'] as const;

const OPTION_PROFILES: readonly MahjongProfileDef[] = CHENGDU_VARIANTS.flatMap((variant) => [
  {
    id: `${variant}_exchange_on`,
    version: 1,
    family: 'chengdu' as const,
    baseVariant: variant,
    options: { exchangeThree: true },
    option: true,
  },
  {
    id: `${variant}_exchange_off`,
    version: 1,
    family: 'chengdu' as const,
    baseVariant: variant,
    options: { exchangeThree: false },
    option: true,
  },
]);

export const MAHJONG_PROFILES: readonly MahjongProfileDef[] = Object.freeze([
  ...BASE_PROFILES,
  ...OPTION_PROFILES,
]);

const PROFILE_ID_RE = /^[a-z][a-z0-9_]{1,48}$/;

export function isMahjongProfileId(value: unknown): value is MahjongProfileId {
  return typeof value === 'string' && PROFILE_ID_RE.test(value);
}

export function mahjongProfileById(id: string): MahjongProfileDef | null {
  return MAHJONG_PROFILES.find((p) => p.id === id) ?? null;
}

export function baseMahjongProfile(variant: MahjongVariant): MahjongProfileDef | null {
  return MAHJONG_PROFILES.find((p) => !p.option && p.baseVariant === variant) ?? null;
}

export function optionMahjongProfile(
  variant: MahjongVariant,
  exchangeThree: boolean,
): MahjongProfileDef | null {
  const suffix = exchangeThree ? '_exchange_on' : '_exchange_off';
  return mahjongProfileById(`${variant}${suffix}`);
}

export function isOptionMahjongProfile(profile: MahjongProfileDef): boolean {
  return profile.option;
}

/** 将 profile 选项确定性叠加到基础规则快照上（不修改入参；base profile 原样返回）。 */
export function resolveMahjongProfileRules(
  rules: MahjongRulesConfig,
  profile: MahjongProfileDef,
): MahjongRulesConfig {
  if (profile.options.exchangeThree === undefined) return rules;
  return { ...rules, exchangeThreeEnabled: profile.options.exchangeThree };
}
