import { describe, it, expect } from 'vitest';
import { AVATAR_PRESETS, avatarPresetSrc, pickRandomAvatarId } from '../src/game/avatar-presets';
import { appendVersionQuery } from '../src/asset';

describe('avatar-presets（预设头像映射）', () => {
  it('AVATAR_PRESETS 恰 64 个，首尾 preset_01 / preset_64', () => {
    expect(AVATAR_PRESETS).toHaveLength(64);
    expect(AVATAR_PRESETS[0]).toBe('preset_01');
    expect(AVATAR_PRESETS[63]).toBe('preset_64');
  });

  it('avatarPresetSrc：合法 ID → /static/avatars/<id>.png；非法/空返回空串', () => {
    expect(avatarPresetSrc('preset_01')).toContain('/static/avatars/preset_01.png');
    expect(avatarPresetSrc('preset_64')).toContain('/static/avatars/preset_64.png');
    for (const v of ['', null, undefined, 'http://x', 'preset_00', 'preset_65', 'preset_1']) {
      expect(avatarPresetSrc(v as never), `v=${JSON.stringify(v)}`).toBe('');
    }
  });

  it('生产形态 appendVersionQuery 带版本参数（assetUrl 行为一致）', () => {
    expect(appendVersionQuery('/static/avatars/preset_01.png', 'v9')).toBe(
      '/static/avatars/preset_01.png?v=v9',
    );
  });

  it('pickRandomAvatarId：注入随机源取对应项（0 → 首项，接近 1 → 末项）', () => {
    expect(pickRandomAvatarId(() => 0)).toBe('preset_01');
    expect(pickRandomAvatarId(() => 0.999999)).toBe('preset_64');
    expect(pickRandomAvatarId(() => 0.5)).toBe(AVATAR_PRESETS[32]);
  });
});
