import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MAHJONG_FAN_INFO, MAHJONG_RULE_SUMMARY } from '@fight-the-landlord/protocol';
import { DEFAULT_CHENGDU_RULES, DEFAULT_SBR_RULES } from './rules';

const doc = readFileSync(join(__dirname, '../../../../docs/games/mahjong.md'), 'utf8');

/** 取以 `prefix` 开头的章节，直到下一个 `## ` 标题（末章取到文末）；缺章节返回空串。 */
function extractSection(prefix: string): string {
  const start = doc.indexOf(prefix);
  if (start < 0) return '';
  const nextHeading = doc.indexOf('\n## ', start + prefix.length);
  return nextHeading < 0 ? doc.slice(start) : doc.slice(start, nextHeading + 1);
}

describe('mahjong doc-sync', () => {
  it('默认 chengdu：6 番/32×、换三张、平胡 1 番', () => {
    expect(DEFAULT_CHENGDU_RULES.fanCap).toBe(6);
    expect(DEFAULT_CHENGDU_RULES.exchangeThreeEnabled).toBe(true);
    expect(DEFAULT_CHENGDU_RULES.fanTable.pingHu).toBe(1);
    expect(doc).toContain('6 番 = 32×');
    expect(doc).toContain('平胡 = 1 番');
  });

  it('sbr：3 番/8 分、无换三张、花猪 burn48', () => {
    expect(DEFAULT_SBR_RULES.fanCap).toBe(3);
    expect(DEFAULT_SBR_RULES.exchangeThreeEnabled).toBe(false);
    expect(DEFAULT_SBR_RULES.huazhuMode).toBe('burn48');
    expect(doc).toContain('3 番 = 8 分');
    expect(doc).toContain('无换三张');
  });

  it('客户端文案包含关键口径', () => {
    expect(MAHJONG_RULE_SUMMARY).toContain('108 张');
    expect(MAHJONG_RULE_SUMMARY).toContain('血战到底');
    expect(MAHJONG_RULE_SUMMARY).toContain('定缺');
    expect(MAHJONG_RULE_SUMMARY).toContain('刮风下雨');
  });

  it('每个番 label 在文档中出现', () => {
    for (const [key, info] of Object.entries(MAHJONG_FAN_INFO)) {
      const normalized = info.label.replace(/（.*?）/g, '');
      expect(doc, key).toContain(normalized);
    }
  });

  it('文档包含客户端动态番表说明与 mahjongRules 字段', () => {
    expect(doc).toContain('mahjongRules');
    expect(doc).toContain('当前版本预留未启用');
  });

  it('§3A 血流成河章节存在且锁定关键口径', () => {
    const section = extractSection('## 3A.');
    expect(section, '文档缺 §3A 血流成河章节').not.toBe('');
    expect(section).toContain('冻结手牌');
    expect(section).toContain('只能打出刚摸的这张');
    expect(section).toContain('可多次胡');
    expect(section).toContain('不参与花猪');
    expect(section).toContain('仅牌墙摸完');
    expect(section).toContain('照付');
  });

  it('§9 首版不做不再包含「血流成河」', () => {
    const section = extractSection('## 9.');
    expect(section, '文档缺 §9 首版不做章节').not.toBe('');
    expect(section).not.toContain('血流成河');
  });

  it('§8 记录 xlch 两键与默认值（false / 10）', () => {
    const section = extractSection('## 8.');
    expect(section, '文档缺 §8 配置键章节').not.toBe('');
    expect(section).toContain('game.mahjong.xlchEnabled');
    expect(section).toContain('game.mahjong.xlchEntryMultiplier');
    const enabledLines = section
      .split('\n')
      .filter((line) => line.includes('game.mahjong.xlchEnabled'));
    const multiplierLines = section
      .split('\n')
      .filter((line) => line.includes('game.mahjong.xlchEntryMultiplier'));
    expect(enabledLines.some((line) => line.includes('false')), 'xlchEnabled 默认值应记录为 false').toBe(true);
    expect(multiplierLines.some((line) => line.includes('10')), 'xlchEntryMultiplier 默认值应记录为 10').toBe(true);
  });
});
