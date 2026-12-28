/**
 * 确定性首字头像（2026-12-24，项9）。
 *
 * 服务端暂不下发头像 URL ⇒ 用昵称哈希选 6 档渐变底 + 首字，替代统一 `default.png`。
 * 纯展示纯函数：不读 store、不碰网络、不含任何规则判断（客户端哑终端）。
 */
export const AVATAR_TONE_COUNT = 6;

/** FNV-1a（按 Unicode code point 迭代）→ 0..5。同输入恒同输出；空/空白稳定为 0。 */
export function avatarToneOf(name: string): number {
  const trimmed = name.trim();
  if (trimmed === '') return 0;
  let hash = 2166136261;
  for (const ch of trimmed) {
    hash ^= ch.codePointAt(0)!;
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % AVATAR_TONE_COUNT;
}

/** 取首个 Unicode 字符并大写；空/空白回落「棋」。 */
export function avatarCharOf(name: string): string {
  const chars = Array.from(name.trim());
  if (chars.length === 0) return '棋';
  return chars[0]!.toUpperCase();
}
