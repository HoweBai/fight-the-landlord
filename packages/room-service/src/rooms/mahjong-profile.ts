/** 麻将 profile 请求解析（2026-12-21）：base profile = 变体名；option profile 显式带 profileId。 */
import {
  baseMahjongProfile,
  mahjongProfileById,
  type MahjongProfileDef,
  type MahjongVariant,
} from '@fight-the-landlord/protocol';

export type ResolvedMahjongProfile =
  | {
      ok: true;
      baseVariant: MahjongVariant;
      profile: MahjongProfileDef;
      /** 仅 option profile 携带；base profile 归一 undefined（与既有形状等价）。 */
      profileId?: string;
      option: boolean;
    }
  | { ok: false; reason: 'unknown-profile' | 'mismatch' };

export function resolveMahjongProfileRequest(
  variant?: MahjongVariant,
  profileId?: string,
): ResolvedMahjongProfile {
  if (profileId !== undefined) {
    const profile = mahjongProfileById(profileId);
    if (!profile) return { ok: false, reason: 'unknown-profile' };
    if (variant !== undefined && variant !== profile.baseVariant) {
      return { ok: false, reason: 'mismatch' };
    }
    return {
      ok: true,
      baseVariant: profile.baseVariant,
      profile,
      ...(profile.option ? { profileId } : {}),
      option: profile.option,
    };
  }
  const baseVariant = variant ?? 'xzdd';
  const profile = baseMahjongProfile(baseVariant);
  if (!profile) return { ok: false, reason: 'unknown-profile' };
  return { ok: true, baseVariant, profile, option: false };
}
