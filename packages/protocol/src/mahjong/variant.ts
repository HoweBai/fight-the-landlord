/**
 * 麻将变体（血流成河 S1）的**叶子真源**。
 *
 * 为什么单独成文件：`mahjong/types.ts` 以**值**导入 `../validate`（`parseMahjongVariant`
 * 要抛 `ProtocolError`），而 `validate.ts` 又要在出站校验里用 `isMahjongVariant`。
 * 若谓词也住在 `types.ts` 就成运行时环（与 `game-types.ts` / `tile.ts` 同一教训）——
 * 本文件**零 import**，两个方向都能安全引用。
 *
 * 变体**不进** `MahjongRulesConfig`（规则表单/`parseMahjongRules` 不动）：
 * 它由房间/匹配维度决定，规则只描述计分。
 */

export const MAHJONG_VARIANTS = [
  'xzdd',
  'xlch',
  'xzdd_hz',
  'xlch_hz',
  'tdh',
  'sx',
  'ermj',
] as const;

export type MahjongVariant = (typeof MAHJONG_VARIANTS)[number];

/** 缺省变体（旧会话/旧客户端/滚动部署回落）。 */
export const DEFAULT_MAHJONG_VARIANT: MahjongVariant = 'xzdd';

/** 变体中文名（单一真源；大厅/错误文案/记录展示共用）。 */
export const MAHJONG_VARIANT_LABELS: Readonly<Record<MahjongVariant, string>> = Object.freeze({
  xzdd: '血战到底',
  xlch: '血流成河',
  xzdd_hz: '红中血战到底',
  xlch_hz: '红中血流成河',
  tdh: '广东推倒胡',
  sx: '山西麻将',
  ermj: '二人麻将',
});

/** 变体对应的唯一人数（ermj = 2；其余变体 = 4）。单一真源，禁止各层另行推导。 */
export function mahjongVariantPlayerCount(
  variant: MahjongVariant,
  playerCount: 2 | 4 = 4,
): 2 | 4 {
  if (variant === 'ermj') return 2;
  if (variant === 'tdh') return playerCount === 2 ? 2 : 4;
  return 4;
}

/** 变体开关关闭时的统一文案。 */
export function mahjongVariantUnavailableMessage(variant: MahjongVariant): string {
  return `${MAHJONG_VARIANT_LABELS[variant]}暂未开放`;
}

/** 变体开闸 fatal 指标 reason（rooms.start 的 PdkStartFailureReason 子集）。 */
export function mahjongVariantOffReason(variant: MahjongVariant): `${MahjongVariant}_off` {
  return `${variant}_off`;
}

/** 是否默认变体（5 段键 / meta 可省略 variant 的旧形态）。 */
export function isDefaultMahjongVariant(variant: MahjongVariant | undefined): boolean {
  return (variant ?? DEFAULT_MAHJONG_VARIANT) === DEFAULT_MAHJONG_VARIANT;
}

/** 非抛谓词：`value` 是合法变体 id 时返回 true（`undefined`/`null` 都返回 false）。 */
export function isMahjongVariant(value: unknown): value is MahjongVariant {
  return typeof value === 'string' && (MAHJONG_VARIANTS as readonly string[]).includes(value);
}


/** 基础流程类型（红中变体复用血战/血流流程，tdh/sx 为自身流程）。 */
export type MahjongFlow = 'xzdd' | 'xlch' | 'tdh' | 'sx' | 'ermj';

/** 是否四川麻将系变体（xzdd/xlch 及两红中变体）。 */
export function isSichuanVariant(variant: MahjongVariant): boolean {
  return variant === 'xzdd' || variant === 'xlch' || variant === 'xzdd_hz' || variant === 'xlch_hz';
}

/** 是否红中玩法变体（xzdd_hz/xlch_hz）。 */
export function isHongzhongVariant(variant: MahjongVariant): boolean {
  return variant === 'xzdd_hz' || variant === 'xlch_hz';
}

/** 变体对应的基础流程：红中变体映射回 xzdd/xlch，tdh/sx/ermj 返回自身。 */
export function mahjongFlowOf(variant: MahjongVariant): MahjongFlow {
  if (variant === 'xzdd' || variant === 'xzdd_hz') return 'xzdd';
  if (variant === 'xlch' || variant === 'xlch_hz') return 'xlch';
  return variant;
}

/** 是否血流成河流程（含红中血流）。 */
export function isXlchFlow(variant: MahjongVariant | undefined): boolean {
  return variant !== undefined && mahjongFlowOf(variant) === 'xlch';
}
