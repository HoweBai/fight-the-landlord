import { describe, expect, it } from 'vitest';
import {
  MAHJONG_BASE_SUMMARY,
  MAHJONG_DEFAULT_SCORING,
  MAHJONG_ERMJ_RULE_SUMMARY,
  MAHJONG_RULE_SUMMARY,
  MAHJONG_SX_RULE_SUMMARY,
  MAHJONG_TDH_RULE_SUMMARY,
  MAHJONG_TIMEOUT_SECTION,
  MAHJONG_XLCH_RULE_SUMMARY,
} from './rule-summary';

function sections(text: string): Array<{ title: string; lines: string[] }> {
  return text.split(/\n\n+/).map((raw) => {
    const lines = raw.split('\n');
    const title = lines[0]?.match(/^【(.+?)】$/)?.[1] ?? '';
    return { title, lines: lines.slice(1) };
  });
}

describe('MAHJONG_RULE_SUMMARY fallback', () => {
  it('恰含 5 段且每段非空', () => {
    const s = sections(MAHJONG_RULE_SUMMARY);
    expect(s.map((x) => x.title)).toEqual([
      '基本规则', '血战到底', '刮风下雨', '计分', '超时与托管',
    ]);
    for (const section of s) expect(section.lines.length, section.title).toBeGreaterThan(0);
  });

  it('base 段不含可被后台关闭的完整性断言', () => {
    expect(MAHJONG_BASE_SUMMARY).not.toContain('最后 4 张能胡必胡');
    expect(MAHJONG_BASE_SUMMARY).not.toContain('过水同张锁定');
    expect(MAHJONG_BASE_SUMMARY).not.toContain('直杠：点杠者付');
    expect(MAHJONG_BASE_SUMMARY).not.toContain('强胡时=胡');
  });

  it('默认计分段标注默认口径并提供默认流程', () => {
    expect(MAHJONG_DEFAULT_SCORING).toContain('默认口径');
    expect(MAHJONG_DEFAULT_SCORING).toContain('默认封顶 6 番');
    expect(MAHJONG_DEFAULT_SCORING).toContain('最后 4 张能胡必胡');
    expect(MAHJONG_DEFAULT_SCORING).toContain('直杠仅点杠者付 2×底');
  });

  it('超时段保留托管说明', () => {
    expect(MAHJONG_TIMEOUT_SECTION).toContain('超时与托管');
    expect(MAHJONG_TIMEOUT_SECTION).toContain('托管');
    expect(MAHJONG_TIMEOUT_SECTION).not.toContain('强胡时=胡');
  });

  it('全部静态麻将摘要与动态摘要均不出现「机器人」措辞', () => {
    const texts = [
      MAHJONG_RULE_SUMMARY,
      MAHJONG_XLCH_RULE_SUMMARY,
      MAHJONG_XZDD_HZ_RULE_SUMMARY,
      MAHJONG_XLCH_HZ_RULE_SUMMARY,
      MAHJONG_TDH_RULE_SUMMARY,
      MAHJONG_SX_RULE_SUMMARY,
      MAHJONG_ERMJ_RULE_SUMMARY,
      buildMahjongRuleSummary(chengdu),
      buildMahjongRuleSummary(chengdu, 'sx'),
      buildMahjongRuleSummary(chengdu, 'tdh'),
      buildMahjongRuleSummary(chengdu, 'ermj'),
    ];
    // 需要导入静态变体常量：通过汇总断言覆盖
    for (const text of texts) expect(text).not.toContain('机器人');
  });

  it('默认计分与动态番表使用「主行 + - 明细行」结构化格式', () => {
    expect(MAHJONG_DEFAULT_SCORING).toContain('· 默认流程\n- 最后 4 张能胡必胡');
    const text = buildMahjongRuleSummary(chengdu);
    const fanLine = text.split('\n').find((l) => l.startsWith('· 平胡 1 番（×1）'));
    expect(fanLine, '平胡主行只放番种与番值').toBe('· 平胡 1 番（×1）');
    expect(text).toContain('- 任意合法胡牌型；不是其他主番时的兜底。');
    expect(text).toContain('- 例：1-2-3万 4-5-6万 7-8-9筒 3-4-5条 9-9条');
    expect(text).toContain('- ⚠ 即使番值配成 0，引擎仍按兜底 1 番处理。');
    expect(text).toContain('· 计分方式：命名番表');
    expect(text).toContain('· 自摸：每家多付 1×底');
  });

  it('流程设置与各变体设置段拆为短行，且不再出现「当前 … 设置」标题', () => {
    const text = buildMahjongRuleSummary(chengdu);
    expect(text).toContain('【流程设置】');
    expect(text).not.toContain('当前流程设置');
    expect(text.split('\n')).toContain('· 换三张：开（方向：随机）');
    expect(text.split('\n')).not.toContain('· 换三张：开（方向：随机）；定缺：必选');
    for (const variant of ['sx', 'tdh', 'ermj'] as const) {
      expect(buildMahjongRuleSummary(chengdu, variant), `${variant} 标题不得带当前`).not.toMatch(
        /当前[^\n]*设置/,
      );
    }
  });
});

import { DEFAULT_CHENGDU_HZ_RULES, DEFAULT_CHENGDU_RULES, DEFAULT_SBR_RULES, DEFAULT_TUIDAOHU_RULES } from './rules';
import { DEFAULT_TDH_TWO_PLAYER_RULES } from './tdh-rules';
import { mahjongRulesClientView } from './client-view';
import { buildMahjongRuleSummary, buildMahjongRuleSummaryCompact, MAHJONG_XZDD_HZ_RULE_SUMMARY, MAHJONG_XLCH_HZ_RULE_SUMMARY } from './rule-summary';

const chengdu = mahjongRulesClientView(DEFAULT_CHENGDU_RULES);

describe('buildMahjongRuleSummary', () => {
  it('无参数 ⇒ 与 MAHJONG_RULE_SUMMARY 逐字相等', () => {
    expect(buildMahjongRuleSummary(undefined)).toBe(MAHJONG_RULE_SUMMARY);
  });

  it('默认成都：动态段替换默认计分，含封顶/主番/流程/未启用', () => {
    const text = buildMahjongRuleSummary(chengdu);
    expect(text).toContain('【番型与倍率】');
    expect(text).toContain('【流程设置】');
    expect(text).not.toContain('默认封顶 6 番');
    expect(text).toContain('封顶 6 番（×32）');
    expect(text).toContain('清七对 5 番（×16）');
    expect(text).toContain('未启用：');
    expect(text).toContain('最后 4 张：能胡必胡');
    const s = sections(text);
    expect(s.map((x) => x.title)).toEqual([
      '基本规则', '血战到底', '刮风下雨', '番型与倍率',
      '流程设置', '超时与托管',
    ]);
    for (const section of s) expect(section.lines.length, section.title).toBeGreaterThan(0);
  });

  it('自定义封顶 5 / 每杠 1 / 关龙七对 生效', () => {
    const view = {
      ...chengdu,
      fanCap: 5,
      fanTable: { ...chengdu.fanTable, longQiDui: 0 },
      optionalFans: { ...chengdu.optionalFans, perGang: 1 },
    };
    const text = buildMahjongRuleSummary(view);
    expect(text).toContain('封顶 5 番（×16）');
    expect(text).toContain('每杠 +1 番');
    expect(text).toContain('龙七对');
    expect(text).toMatch(/未启用：[^\n]*龙七对/);
  });

  it('加法口径只列加法表，并注明不使用可选番', () => {
    const text = buildMahjongRuleSummary(mahjongRulesClientView(DEFAULT_SBR_RULES));
    expect(text).toContain('计分方式：加法番表');
    expect(text).toContain('碰碰胡 +1 番');
    expect(text).toContain('加法口径不使用可选番');
    expect(text).not.toContain('清七对 5 番');
  });

  it('全 0 ⇒ 明确提示未配置任何番型', () => {
    const zero = { ...chengdu, fanTable: {}, optionalFans: { ...chengdu.optionalFans } };
    const text = buildMahjongRuleSummary(zero);
    expect(text).toContain('未配置任何番型');
    expect(text).not.toContain('清七对 5 番');
  });

  it('天胡/地胡已接线：配值 > 0 进入正式番行，不再列入预留', () => {
    const view = {
      ...chengdu,
      optionalFans: { ...chengdu.optionalFans, tianHu: 6, diHu: 6 },
    };
    const text = buildMahjongRuleSummary(view);
    expect(text).not.toContain('预留未启用');
    expect(text).toContain('天胡 6 番');
    expect(text).toContain('地胡 6 番');
  });

  it('pingHu=0 ⇒ 明示引擎兜底 1 番，且不混进未启用列表', () => {
    const view = { ...chengdu, fanTable: { ...chengdu.fanTable, pingHu: 0 } };
    const text = buildMahjongRuleSummary(view);
    expect(text).toContain('平胡：表值为 0，但引擎仍按兜底 1 番处理');
    expect(text).not.toMatch(/未启用：[^\n]*平胡/);
  });

  it('起胡番 > 封顶 ⇒ 明示当前配置无法胡牌', () => {
    const view = { ...chengdu, minFanToHu: 6, fanCap: 5 };
    expect(buildMahjongRuleSummary(view)).toContain('当前配置无法胡牌');
  });

  it('主番表值 > 封顶 ⇒ 显示表值与封顶后倍率', () => {
    const view = {
      ...chengdu,
      fanCap: 5,
      fanTable: { ...chengdu.fanTable, qingYiSe: 8 },
    };
    expect(buildMahjongRuleSummary(view)).toContain('清一色 表值 8 番 / 封顶后 ×16');
  });

  it('自摸口径：addFan 读 ziMo；addBase 每家多付', () => {
    const addFan = {
      ...chengdu,
      selfDrawMode: 'addFan' as const,
      fanTable: { ...chengdu.fanTable, ziMo: 2 },
    };
    expect(buildMahjongRuleSummary(addFan)).toContain('自摸：番 +2');
    expect(buildMahjongRuleSummary(chengdu)).toContain('自摸：每家多付 1×底');
  });
});

/**
 * 血流成河（xlch）变体文案（T25）：**只替换流程段**，后台配置驱动的计分/番表段原样保留。
 * xzdd 是缺省参数 ⇒ 显式传 `'xzdd'` 必须与不传逐字相等（行为零变化）。
 */
describe('buildMahjongRuleSummary(rules, variant)：按变体的流程段', () => {
  it('xlch 无配置 ⇒ 静态血流版（段序列与血流关键词）', () => {
    expect(buildMahjongRuleSummary(undefined, 'xlch')).toBe(MAHJONG_XLCH_RULE_SUMMARY);
    const s = sections(MAHJONG_XLCH_RULE_SUMMARY);
    expect(s.map((x) => x.title)).toEqual([
      '基本规则', '血流成河', '刮风下雨', '计分', '超时与托管',
    ]);
    for (const section of s) expect(section.lines.length, section.title).toBeGreaterThan(0);
    for (const keyword of ['冻结手牌', '只能打摸牌', '只能打出刚摸的这张', '多次胡', '牌墙摸完']) {
      expect(MAHJONG_XLCH_RULE_SUMMARY, `xlch 静态文案缺「${keyword}」`).toContain(keyword);
    }
    expect(MAHJONG_XLCH_RULE_SUMMARY).not.toContain('【血战到底】');
  });

  it('xlch + 后台配置 ⇒ 动态番表/流程段逐字保留，仅流程叙述段换成血流', () => {
    const text = buildMahjongRuleSummary(chengdu, 'xlch');
    expect(text).toContain('【血流成河】');
    expect(text).not.toContain('【血战到底】');
    // 后台配置驱动的计分/番表段不得被静态文案覆盖（MAHJONG_FAN_INFO 动态段）
    expect(text).toContain('【番型与倍率】');
    expect(text).toContain('封顶 6 番（×32）');
    expect(text).toContain('清七对 5 番（×16）');
    expect(text).toContain('未启用：');
    expect(text).not.toContain('默认封顶 6 番');
    // 流程设置段照常输出（两种变体共用同一套配置项）
    expect(text).toContain('【流程设置】');
    expect(text).toContain('最后 4 张：能胡必胡');
    const s = sections(text);
    expect(s.map((x) => x.title)).toEqual([
      '基本规则', '血流成河', '刮风下雨', '番型与倍率', '流程设置', '超时与托管',
    ]);
    for (const section of s) expect(section.lines.length, section.title).toBeGreaterThan(0);
  });

  it('xzdd 显式传入 = 缺省（行为零变化）；血战段矛盾句已修', () => {
    expect(buildMahjongRuleSummary(chengdu, 'xzdd')).toBe(buildMahjongRuleSummary(chengdu));
    expect(buildMahjongRuleSummary(undefined, 'xzdd')).toBe(MAHJONG_RULE_SUMMARY);
    expect(MAHJONG_RULE_SUMMARY).toContain('一家胡牌后退场');
    expect(MAHJONG_RULE_SUMMARY).not.toContain('一家胡牌后不离场');
    expect(MAHJONG_RULE_SUMMARY).not.toContain('【血流成河】');
  });
});

describe('buildMahjongRuleSummaryCompact（v21 顶栏单行摘要）', () => {
  it('默认成都：单行精确文案', () => {
    const compact = buildMahjongRuleSummaryCompact(chengdu);
    expect(compact).toBe('封顶 6 番 · 换三张 · 自摸加底 · 点杠花(放炮) · 命名番表');
    expect(compact).not.toContain('\n');
  });

  it('无 rules 参数回退默认成都；显式 xzdd 与缺省同形', () => {
    const expected = '封顶 6 番 · 换三张 · 自摸加底 · 点杠花(放炮) · 命名番表';
    expect(buildMahjongRuleSummaryCompact(undefined)).toBe(expected);
    expect(buildMahjongRuleSummaryCompact(undefined, 'xzdd')).toBe(expected);
    expect(buildMahjongRuleSummaryCompact(undefined, 'xlch')).toBe(expected);
  });

  it('selfDrawMode 四值与 exchangeThreeEnabled=false', () => {
    expect(
      buildMahjongRuleSummaryCompact({ ...chengdu, selfDrawMode: 'addFan', fanCap: 4 }),
    ).toContain('封顶 4 番 · 换三张 · 自摸加番');
    expect(buildMahjongRuleSummaryCompact({ ...chengdu, selfDrawMode: 'addPoint' })).toContain(
      '自摸加底',
    );
    expect(buildMahjongRuleSummaryCompact({ ...chengdu, selfDrawMode: 'none' })).toContain(
      '自摸无加成',
    );
    expect(
      buildMahjongRuleSummaryCompact({ ...chengdu, exchangeThreeEnabled: false }),
    ).toContain('不换三张');
  });

  it('directGangMode=everyone 与加法口径', () => {
    const compact = buildMahjongRuleSummaryCompact({
      ...chengdu,
      directGangMode: 'everyone',
      scoringPolicy: 'additive',
    });
    expect(compact).toContain('点杠花(家家有)');
    expect(compact).toContain('加法番表');
    expect(compact).not.toContain('命名番表');
  });

  it('判别力：与完整摘要的关键字段一致（改 fanCap 必须同步变化）', () => {
    const compact = buildMahjongRuleSummaryCompact({ ...chengdu, fanCap: 5 });
    expect(compact).toContain('封顶 5 番');
    expect(compact).not.toContain('封顶 6 番');
    expect(buildMahjongRuleSummary(undefined).length).toBeGreaterThan(compact.length);
  });
});


describe('红中变体规则摘要', () => {
  it('静态缺省文案为 112 张红中玩法', () => {
    expect(MAHJONG_XZDD_HZ_RULE_SUMMARY).toContain('112 张');
    expect(MAHJONG_XZDD_HZ_RULE_SUMMARY).toContain('4 张红中');
    expect(MAHJONG_XZDD_HZ_RULE_SUMMARY).toContain('血战到底');
    expect(MAHJONG_XLCH_HZ_RULE_SUMMARY).toContain('112 张');
    expect(MAHJONG_XLCH_HZ_RULE_SUMMARY).toContain('血流成河');
  });

  it('动态摘要含红中配置状态与当前流程', () => {
    const view = mahjongRulesClientView(DEFAULT_CHENGDU_HZ_RULES);
    const text = buildMahjongRuleSummary(view, 'xlch_hz');
    expect(text).toContain('112 张');
    expect(text).toContain('红中');
    expect(text).toContain('带红中');
    expect(text).toContain('金钩钓');
    expect(text).toContain('流程设置');
    expect(text).toContain('【红中规则】');
    expect(text).not.toContain('108 张');
  });

  it('compact hz 含红中/万能癞子；普通仍不含', () => {
    const view = mahjongRulesClientView(DEFAULT_CHENGDU_HZ_RULES);
    expect(buildMahjongRuleSummaryCompact(view, 'xzdd_hz')).toContain('红中');
    expect(buildMahjongRuleSummaryCompact(view, 'xzdd_hz')).toContain('万能癞子');
    expect(buildMahjongRuleSummaryCompact(chengdu, 'xzdd')).not.toContain('红中');
    expect(buildMahjongRuleSummaryCompact(chengdu, 'xlch')).not.toContain('红中');
  });

  it('exchangeable 摘要文案：默认不可参与，开启后显示可参与', () => {
    const baseView = mahjongRulesClientView(DEFAULT_CHENGDU_HZ_RULES);
    const off = buildMahjongRuleSummary(baseView, 'xzdd_hz');
    expect(off).toContain('带红中：不可参与换三张');
    expect(off).not.toContain('带红中：可参与换三张');
    const onView = {
      ...baseView,
      hz: {
        ...baseView.hz!,
        hongzhong: { ...baseView.hz!.hongzhong, exchangeable: true },
      },
    };
    const on = buildMahjongRuleSummary(onView, 'xzdd_hz');
    expect(on).toContain('带红中：可参与换三张');
  });
});

describe('推倒胡二人场规则摘要（2026-12-30）', () => {
  const view = mahjongRulesClientView(DEFAULT_TUIDAOHU_RULES);

  it('完整摘要：2 人且配置存在 ⇒ 追加二人场买马/鬼牌（读 twoPlayer）', () => {
    const text = buildMahjongRuleSummary(view, 'tdh', 2);
    expect(text).toContain('二人场：买马 4 张 · 鬼牌 花牌');
    const custom = mahjongRulesClientView({
      ...DEFAULT_TUIDAOHU_RULES,
      tdh: {
        ...DEFAULT_TUIDAOHU_RULES.tdh!,
        twoPlayer: { ...DEFAULT_TDH_TWO_PLAYER_RULES, maCount: 2, ghost: { ...DEFAULT_TDH_TWO_PLAYER_RULES.ghost, mode: 'hongZhong' } },
      },
    });
    expect(buildMahjongRuleSummary(custom, 'tdh', 2)).toContain(
      '二人场：买马 2 张 · 鬼牌 红中',
    );
  });

  it('完整摘要：4 人/未传 playerCount ⇒ 输出与旧行为逐字一致（无二人场行）', () => {
    const old = buildMahjongRuleSummary(view, 'tdh');
    expect(buildMahjongRuleSummary(view, 'tdh', 4)).toBe(old);
    expect(old).not.toContain('二人场');
  });

  it('完整摘要：无配置（静态 fallback）2 人也追加默认二人场段', () => {
    const oldStatic = buildMahjongRuleSummary(undefined, 'tdh');
    expect(buildMahjongRuleSummary(undefined, 'tdh', 4)).toBe(oldStatic);
    const two = buildMahjongRuleSummary(undefined, 'tdh', 2);
    expect(two).toContain('【二人场】');
    expect(two).toContain('二人场：买马 4 张 · 鬼牌 花牌');
  });

  it('单行摘要：2 人追加买马/鬼牌；4 人/未传保持旧文案', () => {
    const old = buildMahjongRuleSummaryCompact(view, 'tdh');
    expect(buildMahjongRuleSummaryCompact(view, 'tdh', 4)).toBe(old);
    expect(old).not.toContain('买马');
    const two = buildMahjongRuleSummaryCompact(view, 'tdh', 2);
    expect(two).toContain('二人场 · 买马 4 张 · 鬼牌 花牌');
    const custom = mahjongRulesClientView({
      ...DEFAULT_TUIDAOHU_RULES,
      tdh: {
        ...DEFAULT_TUIDAOHU_RULES.tdh!,
        twoPlayer: { ...DEFAULT_TDH_TWO_PLAYER_RULES, ghost: { ...DEFAULT_TDH_TWO_PLAYER_RULES.ghost, mode: 'fan' } },
      },
    });
    expect(buildMahjongRuleSummaryCompact(custom, 'tdh', 2)).toContain('鬼牌 翻鬼');
    for (const [mode, label] of [
      ['none', '无'], ['baiBan', '白板'], ['hongZhong', '红中'], ['flowers', '花牌'], ['fan', '翻鬼'], ['fanDouble', '翻倍'],
    ] as const) {
      const v = mahjongRulesClientView({
        ...DEFAULT_TUIDAOHU_RULES,
        tdh: {
          ...DEFAULT_TUIDAOHU_RULES.tdh!,
          twoPlayer: { ...DEFAULT_TDH_TWO_PLAYER_RULES, ghost: { ...DEFAULT_TDH_TWO_PLAYER_RULES.ghost, mode } },
        },
      });
      expect(buildMahjongRuleSummaryCompact(v, 'tdh', 2), mode).toContain(`鬼牌 ${label}`);
    }
  });

  it('其他变体不受 playerCount 影响', () => {
    expect(buildMahjongRuleSummary(chengdu, 'xzdd', 2)).toBe(buildMahjongRuleSummary(chengdu, 'xzdd'));
    expect(buildMahjongRuleSummaryCompact(chengdu, 'xzdd', 2)).toBe(
      buildMahjongRuleSummaryCompact(chengdu, 'xzdd'),
    );
  });
});
