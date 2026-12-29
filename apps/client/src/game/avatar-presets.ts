/**
 * 玩家预设头像映射（2026-12-29）：ID 白名单来自 protocol，素材在主包 `static/avatars/`。
 * 纯展示纯函数：不读 store、不碰网络。
 */
import { AVATAR_PRESET_IDS, isAvatarPresetId } from '@fight-the-landlord/protocol';
import { assetUrl } from '../asset';

export const AVATAR_PRESETS: readonly string[] = AVATAR_PRESET_IDS;

/** 合法预置 ID → 版本化资源 URL；空值/非法 ID → `''`（调用方据此走首字兜底）。 */
export function avatarPresetSrc(id: string | null | undefined): string {
  if (!isAvatarPresetId(id)) return '';
  return assetUrl(`/static/avatars/${id}.png`);
}

/** 注册页默认随机预选（注入随机源便于单测）。 */
export function pickRandomAvatarId(rand: () => number = Math.random): string {
  const index = Math.floor(rand() * AVATAR_PRESETS.length);
  const clamped = Math.min(AVATAR_PRESETS.length - 1, Math.max(0, index));
  return AVATAR_PRESETS[clamped]!;
}
