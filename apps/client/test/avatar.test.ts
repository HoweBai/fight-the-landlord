/**
 * 确定性首字头像纯函数（2026-12-24，项9）。
 *
 * 判据：同输入同输出（确定性）；tone ∈ [0, 5]；首字取 Unicode code point 首字符并大写；
 * 空/空白回落「棋」；不同昵称不是恒同一 tone（判别力自证）；无 store/网络/规则依赖。
 */
import { describe, expect, it } from 'vitest';
import { AVATAR_TONE_COUNT, avatarCharOf, avatarToneOf } from '../src/game/avatar';

describe('avatar（确定性首字头像）', () => {
  it('确定性 + tone 范围 0..5', () => {
    expect(AVATAR_TONE_COUNT).toBe(6);
    expect(avatarToneOf(''), '空名稳定为 0').toBe(0);
    expect(avatarToneOf('   '), '纯空白稳定为 0').toBe(0);
    for (const name of ['阿豆', '枫叶', '江南烟雨客', 'player1', '']) {
      const a = avatarToneOf(name);
      expect(Number.isInteger(a)).toBe(true);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThan(AVATAR_TONE_COUNT);
      expect(avatarToneOf(name), '同输入同输出').toBe(a);
    }
  });

  it('不同昵称分散到多个 tone（不是恒同一个值）', () => {
    const tones = new Set(['阿豆', '枫叶', '江南烟雨客', 'player1', '牌友二', '小王'].map(avatarToneOf));
    expect(tones.size).toBeGreaterThan(1);
  });

  it('首字：中文取首字 / 英文大写 / 空白与缺省回落「棋」/ surrogate 安全', () => {
    expect(avatarCharOf('阿豆')).toBe('阿');
    expect(avatarCharOf('  player1 ')).toBe('P');
    expect(avatarCharOf('')).toBe('棋');
    expect(avatarCharOf('   ')).toBe('棋');
    expect(avatarCharOf('🀄玩家')).toBe('🀄');
  });

  it('源码级：纯函数不碰 store / 网络 / protocol', () => {
    const fs = require('node:fs');
    const src = fs.readFileSync('src/game/avatar.ts', 'utf8');
    expect(src).not.toMatch(/stores|rest\.|fetch\(|@fight-the-landlord/);
  });
});
