import { describe, it, expect } from 'vitest';
import {
  AVATAR_PRESET_COUNT,
  AVATAR_PRESET_IDS,
  isAvatarPresetId,
  normalizeAvatarId,
} from './avatar';

describe('AVATAR_PRESET_IDS', () => {
  it('恰 64 个、唯一、preset_01..preset_64', () => {
    expect(AVATAR_PRESET_COUNT).toBe(64);
    expect(AVATAR_PRESET_IDS).toHaveLength(64);
    expect(new Set(AVATAR_PRESET_IDS).size).toBe(64);
    expect(AVATAR_PRESET_IDS[0]).toBe('preset_01');
    expect(AVATAR_PRESET_IDS[63]).toBe('preset_64');
    expect(AVATAR_PRESET_IDS.every((id) => /^preset_\d{2}$/.test(id))).toBe(true);
  });
});

describe('isAvatarPresetId', () => {
  it('白名单内为 true', () => {
    expect(isAvatarPresetId('preset_01')).toBe(true);
    expect(isAvatarPresetId('preset_64')).toBe(true);
  });

  it('越界/畸形/非字符串为 false', () => {
    for (const v of [
      'preset_00',
      'preset_65',
      'preset_1',
      'http://x',
      '',
      null,
      undefined,
      123,
      'PRESET_01',
      ' preset_01 ',
    ]) {
      expect(isAvatarPresetId(v), `v=${JSON.stringify(v)}`).toBe(false);
    }
  });
});

describe('normalizeAvatarId', () => {
  it('合法原样返回，其余 null', () => {
    expect(normalizeAvatarId('preset_07')).toBe('preset_07');
    expect(normalizeAvatarId('http://img')).toBeNull();
    expect(normalizeAvatarId(null)).toBeNull();
    expect(normalizeAvatarId('')).toBeNull();
    expect(normalizeAvatarId(42)).toBeNull();
  });
});
