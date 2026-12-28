import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SRC_ROOT } from './helpers/source-scan';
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

/**
 * 语音素材内容对账：幼麟牌序是 **筒 → 条 → 万**（id 0–8 筒、9–17 条、18–26 万），
 * 对应语音 筒=21–29、条=1–9、万=11–19。用 MD5 锁定实际文件内容，防止再次按
 * “万/筒/条”顺序拷错（曾经导致三花色语音整体轮转）。
 */
const VOICE_MD5: Record<string, string> = {
  'wan_1': '2a525e23f8143433f6845d689f20e828',
  'wan_2': '0be780c0dfc1af21d075987c32ff75d4',
  'wan_3': '919e4ffd673a5b96eff02220a8e248e5',
  'wan_4': '92cdf4b9364038c43375f883e5acf61b',
  'wan_5': '28f041c3e0122f6ae37de397c3f36494',
  'wan_6': '208eff132edce2ae85aeafe8e41771be',
  'wan_7': 'fd3d1a721eebfbb7cb76e95aa847d0b7',
  'wan_8': '6390d049cd28b4bacd35295e8585218c',
  'wan_9': '8d946edafa918214728bd03625d0a00d',
  'tong_1': '89ca24fc34e470b08a50aead302ca133',
  'tong_2': '96941e67bd93fb2bd588c750ed0509b5',
  'tong_3': '0b55d0c3da92186beaecd86074d69238',
  'tong_4': '8664c4c7f26d888a356eb15aea1235bb',
  'tong_5': 'c6978b8a87a88416723813e50ec6a0e4',
  'tong_6': 'a6b2edaf00bff6e628ace67b4b929ea9',
  'tong_7': '6ec6da31ad79e39be2efc54ea41967b0',
  'tong_8': 'd543504282d92d32a3200c7f7610fa60',
  'tong_9': 'd28ecb9588deab8bdb3196aa1b2d13fb',
  'tiao_1': '18a51e6fc4b49f2313d74aa11258e70f',
  'tiao_2': '9ad12553fb83fbfdc0bbe6b049136088',
  'tiao_3': '3222123533b0323416fd95034c2eea58',
  'tiao_4': '2fc32dae415723a701907ce7a095dbb4',
  'tiao_5': 'bb707670bff065a1b93b16403367f28c',
  'tiao_6': '5318e00e4f68eb57f69d25af03891416',
  'tiao_7': '89a5444728da54ab77260e7233c7a13d',
  'tiao_8': 'eee69fcb3f05af355f92b931b3678d0d',
  'tiao_9': '85078d8c39a7260d08c65560a9393dfa',
  'chi': 'c570ac2228021df7e7919528dd21f30a',
};

describe('麻将语音素材内容（幼麟牌序：筒/条/万）', () => {
  it('27 条数牌语音与 1 条吃语音的字节内容与幼麟源文件一一对应', () => {
    const dir = join(SRC_ROOT, 'pages', 'table', 'static', 'audio');
    for (const [key, expected] of Object.entries(VOICE_MD5)) {
      const file = key === 'chi' ? 'Mj_voice_chi.mp3' : `Mj_voice_${key}.mp3`;
      const actual = createHash('md5').update(readFileSync(join(dir, file))).digest('hex');
      expect(actual, `${file} 内容与幼麟 ${key} 语音不一致`).toBe(expected);
    }
  });
});
