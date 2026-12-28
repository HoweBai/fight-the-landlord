import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  GAME_META,
  GAME_TYPES,
  DEFAULT_GAME_TYPE,
  isGameType,
  parseGameType,
  supportsPlayerCount,
  capabilitiesFor,
} from './game';
import { ProtocolError } from './validate';

describe('GameType / GameMeta', () => {
  it('审查 P2-5：validate.ts 不得自建 GAME_TYPES 元组（单一真源）', () => {
    const source = readFileSync(join(__dirname, 'validate.ts'), 'utf8');
    // 判别力：旧实现有 `const KNOWN_GAME_TYPES = ['doudizhu', ...]` 本地元组
    expect(source).not.toMatch(/KNOWN_GAME_TYPES\s*=\s*\[/);
    expect(source).toContain("from './game-types'");
  });

  it('规范 id 恰为 doudizhu/paodekuai/mahjong，缺省斗地主', () => {
    expect(GAME_TYPES).toEqual(['doudizhu', 'paodekuai', 'mahjong']);
    expect(DEFAULT_GAME_TYPE).toBe('doudizhu');
  });

  it('三玩法元数据：人数/默认人数/能力位', () => {
    expect(GAME_META.doudizhu.supportedPlayerCounts).toEqual([2, 3]);
    expect(GAME_META.doudizhu.defaultPlayerCount).toBe(3);
    expect(GAME_META.doudizhu.capabilities.cardCounter).toBe(true);

    expect(GAME_META.paodekuai.supportedPlayerCounts).toEqual([2, 3, 4]);
    expect(GAME_META.paodekuai.defaultPlayerCount).toBe(3);
    expect(GAME_META.paodekuai.capabilities.cardCounter).toBe(false);
    expect(GAME_META.paodekuai.capabilities.voiceAnnouncements).toBe(true);

    expect(GAME_META.mahjong.supportedPlayerCounts).toEqual([2, 4]);
    expect(GAME_META.mahjong.defaultPlayerCount).toBe(4);
    expect(GAME_META.mahjong.capabilities.cardCounter).toBe(false);
    expect(GAME_META.mahjong.capabilities.bots).toBe(true);
    expect(GAME_META.mahjong.capabilities.voiceAnnouncements).toBe(true);
  });

  it('capabilitiesFor：斗地主 2 人关闭机器人与记牌器，3 人保持', () => {
    const two = capabilitiesFor('doudizhu', 2);
    expect(two.bots).toBe(false);
    expect(two.cardCounter).toBe(false);
    expect(two.goldRoom).toBe(true);
    const three = capabilitiesFor('doudizhu', 3);
    expect(three.bots).toBe(true);
    expect(three.cardCounter).toBe(true);
    expect(capabilitiesFor('paodekuai', 2)).toEqual(GAME_META.paodekuai.capabilities);
  });

  it('isGameType 只认规范 id', () => {
    expect(isGameType('doudizhu')).toBe(true);
    expect(isGameType('paodekuai')).toBe(true);
    expect(isGameType('ddz')).toBe(false);
    expect(isGameType('')).toBe(false);
    expect(isGameType(undefined)).toBe(false);
  });

  it('parseGameType：缺失/null 缺省斗地主；空串与拼错抛错', () => {
    expect(parseGameType(undefined)).toBe('doudizhu');
    expect(parseGameType(null)).toBe('doudizhu');
    expect(parseGameType('doudizhu')).toBe('doudizhu');
    expect(parseGameType('paodekuai')).toBe('paodekuai');
    expect(parseGameType('mahjong')).toBe('mahjong');
    expect(() => parseGameType('')).toThrow(ProtocolError);
    expect(() => parseGameType('ddz')).toThrow(ProtocolError);
    expect(() => parseGameType('texas')).toThrow(ProtocolError);
  });

  it('supportsPlayerCount：跑得快 2/3/4，斗地主 2/3', () => {
    expect(supportsPlayerCount('doudizhu', 3)).toBe(true);
    expect(supportsPlayerCount('doudizhu', 2)).toBe(true);
    expect(supportsPlayerCount('doudizhu', 4)).toBe(false);
    expect(supportsPlayerCount('paodekuai', 2)).toBe(true);
    expect(supportsPlayerCount('paodekuai', 3)).toBe(true);
    expect(supportsPlayerCount('paodekuai', 4)).toBe(true);
    expect(supportsPlayerCount('paodekuai', 5)).toBe(false);
  });
});
