import { describe, expect, it } from 'vitest';
import { parseRuleDescription } from '../src/game/rule-sections';

describe('parseRuleDescription', () => {
  it('按双换行分段、解析【标题】、区分 text 与 bullet（去 · 前缀）', () => {
    const out = parseRuleDescription(
      '【基本规则】\n一段说明\n· 第一条\n· 第二条\n\n【计分】\n· 一倍',
    );
    expect(out).toEqual([
      {
        title: '基本规则',
        lines: [
          { type: 'text', content: '一段说明' },
          { type: 'bullet', content: '第一条', details: [] },
          { type: 'bullet', content: '第二条', details: [] },
        ],
      },
      {
        title: '计分',
        lines: [{ type: 'bullet', content: '一倍', details: [] }],
      },
    ]);
  });

  it('紧随 bullet 的 - 行归入该 bullet 的 details，可多条', () => {
    const out = parseRuleDescription(
      '【番型与倍率】\n· 平胡 1 番（×1）\n- 任意合法胡牌型\n- 例：1-2-3万\n· 清一色 2 番（×2）\n- 同一花色',
    );
    expect(out).toEqual([
      {
        title: '番型与倍率',
        lines: [
          {
            type: 'bullet',
            content: '平胡 1 番（×1）',
            details: ['任意合法胡牌型', '例：1-2-3万'],
          },
          { type: 'bullet', content: '清一色 2 番（×2）', details: ['同一花色'] },
        ],
      },
    ]);
  });

  it('无前置 bullet 的 - 行容错为普通 text（内容保留、不抛错）', () => {
    const out = parseRuleDescription('【测试】\n- 孤立明细\n· 主行');
    expect(out).toEqual([
      {
        title: '测试',
        lines: [
          { type: 'text', content: '孤立明细' },
          { type: 'bullet', content: '主行', details: [] },
        ],
      },
    ]);
  });

  it('跳过无标题段与空行；旧无 - 格式解析结果与既有行为一致', () => {
    const out = parseRuleDescription(
      '没有标题的段\n应被丢弃\n\n【空段】\n\n\n【有效】\n·   前导空格项  \n普通文本',
    );
    expect(out).toEqual([
      {
        title: '空段',
        lines: [],
      },
      {
        title: '有效',
        lines: [
          { type: 'bullet', content: '前导空格项', details: [] },
          { type: 'text', content: '普通文本' },
        ],
      },
    ]);
  });

  it('空字符串 ⇒ 空数组', () => {
    expect(parseRuleDescription('')).toEqual([]);
  });
});
