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

export const MAHJONG_VARIANTS = ['xzdd', 'xlch'] as const;

export type MahjongVariant = (typeof MAHJONG_VARIANTS)[number];

/** 缺省变体（旧会话/旧客户端/滚动部署回落）。 */
export const DEFAULT_MAHJONG_VARIANT: MahjongVariant = 'xzdd';

/** 非抛谓词：`value` 是合法变体 id 时返回 true（`undefined`/`null` 都返回 false）。 */
export function isMahjongVariant(value: unknown): value is MahjongVariant {
  return typeof value === 'string' && (MAHJONG_VARIANTS as readonly string[]).includes(value);
}
