import { describe, expect, it } from 'vitest';
import { mahjongMeldVoiceCue, mahjongTileVoiceCue } from '../src/audio/mahjong-voice';
import { CUES } from '../src/audio/cues';

describe('麻将语音 cue 映射', () => {
  it('万/筒/条 1–9 分别映射到对应语音且都在 CUES 中', () => {
    for (let r = 1; r <= 9; r += 1) {
      expect(mahjongTileVoiceCue({ s: 0, r })).toBe(`MjVoiceWan${r}`);
      expect(mahjongTileVoiceCue({ s: 1, r })).toBe(`MjVoiceTong${r}`);
      expect(mahjongTileVoiceCue({ s: 2, r })).toBe(`MjVoiceTiao${r}`);
    }
    const names = new Set<string>();
    for (let s = 0; s <= 2; s += 1) {
      for (let r = 1; r <= 9; r += 1) names.add(mahjongTileVoiceCue({ s: s as 0 | 1 | 2, r })!);
    }
    expect(names.size).toBe(27);
    for (const name of names) {
      expect(CUES[name as keyof typeof CUES], name).toMatch(/\/Mj_voice_(wan|tong|tiao)_[1-9]\.mp3$/);
    }
  });

  it('字牌（风/箭/红中）无语音素材 ⇒ null；非法入参也 null', () => {
    expect(mahjongTileVoiceCue({ s: 3, r: 1 })).toBeNull();
    expect(mahjongTileVoiceCue({ s: 4, r: 1 })).toBeNull();
    expect(mahjongTileVoiceCue({ s: 4, r: 3 })).toBeNull();
    expect(mahjongTileVoiceCue({ s: 0, r: 0 })).toBeNull();
    expect(mahjongTileVoiceCue({ s: 0, r: 10 })).toBeNull();
    expect(mahjongTileVoiceCue(null)).toBeNull();
  });

  it('吃牌 cue 唯一；其他副露不产生语音 cue', () => {
    expect(mahjongMeldVoiceCue('chi')).toBe('MjVoiceChi');
    expect(CUES.MjVoiceChi).toBe('/pages/table/static/audio/Mj_voice_chi.mp3');
    for (const kind of ['peng', 'gang', 'angang']) {
      expect(mahjongMeldVoiceCue(kind)).toBeNull();
    }
  });
});
