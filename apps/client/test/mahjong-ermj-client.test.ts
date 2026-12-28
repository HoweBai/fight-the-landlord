import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GAME_MODES, modeKeyOf } from '../src/gameModes';
import { mahjongTableLayout2P } from '../src/game/mahjong-layout-2p';

describe('二人麻将客户端（ermj）', () => {
  it('大厅卡：variant/key/theme/tagline', () => {
    const card = GAME_MODES.find((m) => modeKeyOf(m) === 'mahjong:ermj');
    expect(card).toBeDefined();
    expect(card!.theme).toBe('ermj');
    expect(card!.icon).toBe('mode-ermj.png');
    expect(card!.name).toBe('二人麻将');
    expect(card!.description).toContain('二人麻将');
    expect(card!.description).toContain('64 张');
  });

  it('2 人布局：仅 self/top 两槽，对手在上/自己在下的纵向关系正确', () => {
    const l = mahjongTableLayout2P(1334, 750, { self: { handCount: 14 }, top: { handCount: 13 } });
    expect(l.mode).toBe('2p');
    expect(Object.keys(l.plates).sort()).toEqual(['self', 'top']);
    expect(Object.keys(l.rivers).sort()).toEqual(['self', 'top']);
    expect(l.hands.top.y).toBeLessThan(l.rivers.top.y);
    expect(l.rivers.top.y).toBeLessThan(l.rivers.self.y);
    expect(l.rivers.self.y).toBeLessThan(l.hands.self.y);
    expect(l.hands.self.x + l.hands.self.w / 2).toBeCloseTo(667, 0);
    const tiny = mahjongTableLayout2P(0, 0, { self: { handCount: 14 }, top: { handCount: 13 } });
    expect(Number.isFinite(tiny.hands.self.x)).toBe(true);
  });

  it('MahjongBoard2P 无 4 座位置假设（源码闸：无 leftSeat/rightSeat/%4/[0,1,2,3]）', () => {
    const src = readFileSync(
      join(__dirname, '../src/components/table/mahjong/MahjongBoard2P.vue'),
      'utf8',
    );
    expect(src).not.toMatch(/leftSeat|rightSeat|% 4|%4/);
    expect(src).not.toContain('[0, 1, 2, 3]');
    expect(src).toContain('1 - me');
    expect(src).toContain('claimsForMe');
    expect(src).toContain("type: 'selfDrawHu'");
    expect(src).toContain("type: 'discard'");
  });
});
