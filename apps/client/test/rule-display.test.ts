import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DDZ_HAND_RULES,
  DEFAULT_DDZ_RULES,
  DEFAULT_PDK_RULES,
  type DdzHandRulesConfig,
  type DdzRulesConfig,
  type PdkRulesConfig,
} from '@fight-the-landlord/protocol';
import { GAME_MODES } from '../src/gameModes';
import {
  applyDdzRuleSnapshot,
  applyPdkRuleSnapshot,
  ddzRuleNotes,
} from '../src/game/rule-display';
import { collectSourceFiles, stripComments } from './helpers/source-scan';
import {
  LOCAL_SCORING_TRACES_LEGACY,
  localScoringTraces,
} from './helpers/scoring-traces';

const ddzBase = GAME_MODES.find((m) => m.id === 'doudizhu')!.description!;
const pdkBase = GAME_MODES.find((m) => m.id === 'paodekuai')!.description!;

function ddzRules(over: Partial<DdzRulesConfig> = {}): DdzRulesConfig {
  return { ...DEFAULT_DDZ_RULES, ...over };
}

function handRules(over: Partial<DdzHandRulesConfig> = {}): DdzHandRulesConfig {
  return { ...DEFAULT_DDZ_HAND_RULES, ...over };
}

function pdkRules(over: Partial<PdkRulesConfig> = {}): PdkRulesConfig {
  return { ...DEFAULT_PDK_RULES, ...over };
}

describe('ddzRuleNotes（结算/HUD 偏差说明）', () => {
  it('默认、缺省、部分/坏对象 → []（不读部分字段、不输出 undefined）', () => {
    expect(ddzRuleNotes()).toEqual([]);
    expect(ddzRuleNotes(null, null)).toEqual([]);
    expect(ddzRuleNotes({ multiplierCap: 8 } as never)).toEqual([]);
    expect(ddzRuleNotes({ bombMultiplierEnabled: false } as never)).toEqual([]);
    expect(ddzRuleNotes(undefined, { trioWithSingleEnabled: false } as never)).toEqual([]);
    expect(ddzRuleNotes(ddzRules(), handRules())).toEqual([]);
  });

  it('计分偏差：炸弹不翻倍 / 春天反春不翻倍 / 封顶 N 倍', () => {
    const notes = ddzRuleNotes(
      ddzRules({
        bombMultiplierEnabled: false,
        springMultiplierEnabled: false,
        multiplierCap: 8,
      }),
    );
    expect(notes).toEqual(['炸弹不翻倍', '春天/反春不翻倍', '封顶 8 倍']);
    expect(notes.join(' ')).not.toMatch(/undefined|null/);
  });

  it('牌型偏差：开关与长度，全默认 []；四带二关闭时不重复提示带对', () => {
    const notes = ddzRuleNotes(
      null,
      handRules({
        trioWithSingleEnabled: false,
        trioWithPairEnabled: false,
        airplaneWithWingsEnabled: false,
        fourWithTwoEnabled: true,
        fourWithTwoPairKickerAllowed: false,
        fourWithTwoPairsEnabled: false,
        straightMinLength: 4,
        pairStraightMinLength: 2,
      }),
    );
    expect(notes).toEqual([
      '禁用三带一',
      '禁用三带二',
      '禁用飞机带翅膀',
      '四带二带对关闭',
      '禁用四带两对',
      '顺子至少 4 张',
      '连对至少 2 对',
    ]);

    const masterOff = ddzRuleNotes(
      null,
      handRules({ fourWithTwoEnabled: false, fourWithTwoPairKickerAllowed: false }),
    );
    expect(masterOff).toEqual(['禁用四带二']);
  });

  it('仅 rules 非默认 / 仅 handRules 非默认分别生效；组合顺序计分在前', () => {
    expect(ddzRuleNotes(ddzRules({ multiplierCap: 32 }), handRules())).toEqual(['封顶 32 倍']);
    expect(
      ddzRuleNotes(ddzRules(), handRules({ straightMinLength: 4 })),
    ).toEqual(['顺子至少 4 张']);
    expect(
      ddzRuleNotes(ddzRules({ multiplierCap: 8 }), handRules({ straightMinLength: 4 })),
    ).toEqual(['封顶 8 倍', '顺子至少 4 张']);
  });
});

describe('applyDdzRuleSnapshot（弹层段落改写）', () => {
  it('无规则/默认规则/坏对象 → 逐字返回原文', () => {
    expect(applyDdzRuleSnapshot(ddzBase)).toBe(ddzBase);
    expect(applyDdzRuleSnapshot(ddzBase, ddzRules(), handRules())).toBe(ddzBase);
    expect(applyDdzRuleSnapshot(ddzBase, { multiplierCap: 8 } as never)).toBe(ddzBase);
  });

  it('仅计分非默认：改写二人倍数行与胜负结算段，保留 1+抢次数、静态段与叫抢 ×2 行', () => {
    const out = applyDdzRuleSnapshot(
      ddzBase,
      ddzRules({
        bombMultiplierEnabled: false,
        springMultiplierEnabled: false,
        multiplierCap: 8,
      }),
    );
    expect(out).toContain(
      '· 牌型与三人斗地主一致；倍数 = 抢地主倍数（1+抢次数）× 炸弹/春天因子（按本局计分规则，见【胜负与结算】）',
    );
    expect(out).toContain('· 综合倍数 = 叫抢倍数，炸弹不翻倍，春天/反春不翻倍，封顶 8 倍');
    expect(out).toContain(
      '· 春天：地主胜且两农民一手未出；反春：农民胜且地主恰好出过一手（本局不翻倍）',
    );
    // 被改写的计分行不含旧公式 2^ / 旧春天×2；静态【叫抢地主】的 ×2 行按原文保留
    expect(out).not.toMatch(/2\^/);
    expect(out).not.toContain('综合倍数 = 叫抢倍数 × 2^(局内炸弹数) × 春天倍数');
    expect(out).toContain('· 叫抢倍数每次声称无条件 ×2，上限 8（1 → 2 → 4 → 8）');
    // 未触碰段保持原文
    expect(out).toContain('· 单张：任意一张牌');
    expect(out).toContain('· 顺子：5 张及以上连续点数的单张（3→A，不含 2 和王）');
    expect(out).toContain('· 王炸（火箭）：大小王（唯一能压炸弹的牌型）');
  });

  it('仅牌型非默认：改写可出牌型段，保留计分段原文', () => {
    const out = applyDdzRuleSnapshot(
      ddzBase,
      null,
      handRules({
        trioWithSingleEnabled: false,
        straightMinLength: 4,
        pairStraightMinLength: 2,
        fourWithTwoEnabled: true,
        fourWithTwoPairKickerAllowed: false,
        fourWithTwoPairsEnabled: false,
      }),
    );
    expect(out).toContain('· 三带一：关闭；三带二：允许（三张 + 一张单 / 三张 + 一对）');
    expect(out).toContain('· 顺子：4 张及以上连续点数的单张（3→A，不含 2 和王）');
    expect(out).toContain('· 连对：2 对及以上连续点数的对子');
    expect(out).toContain('· 飞机带单 / 飞机带对：允许（含 4 三张特判；裸飞机不受影响）');
    expect(out).toContain('· 四带二：允许（两张带牌须不同点数）；四带两对：关闭');
    expect(out).not.toContain('· 顺子：5 张及以上');
    expect(out).not.toContain('· 连对：3 对及以上');
    // 计分未请求改写 → 保持原文
    expect(out).toContain('· 综合倍数 = 叫抢倍数 × 2^(局内炸弹数) × 春天倍数');
  });

  it('四带二关闭：明确展示「两张带牌随四带二关闭」，不出现自指文案；四带两对仍可允许', () => {
    const out = applyDdzRuleSnapshot(
      ddzBase,
      null,
      handRules({ fourWithTwoEnabled: false, fourWithTwoPairsEnabled: true }),
    );
    expect(out).toContain('· 四带二：关闭（两张带牌随四带二关闭）；四带两对：允许');
    expect(out).not.toContain('关闭（随四带二关闭）');
  });

  it('规则默认 + 牌型非默认：只改写可出牌型，计分保持原文', () => {
    const out = applyDdzRuleSnapshot(
      ddzBase,
      ddzRules(),
      handRules({ straightMinLength: 4 }),
    );
    expect(out).toContain('· 顺子：4 张及以上连续点数的单张（3→A，不含 2 和王）');
    expect(out).toContain('· 综合倍数 = 叫抢倍数 × 2^(局内炸弹数) × 春天倍数');
  });

  it('计分+牌型组合：两段同时改写', () => {
    const out = applyDdzRuleSnapshot(
      ddzBase,
      ddzRules({ bombMultiplierEnabled: false }),
      handRules({ trioWithSingleEnabled: false }),
    );
    expect(out).toContain('· 综合倍数 = 叫抢倍数，炸弹不翻倍，春天/反春翻倍，不封顶');
    expect(out).toContain('· 三带一：关闭；三带二：允许');
  });

  it('段落/锚点缺失 → 整个函数 fail-closed 返回原文（不产生半改写）', () => {
    const noHandTitle = ddzBase.replace('【可出牌型】', '【牌型】');
    expect(
      applyDdzRuleSnapshot(
        noHandTitle,
        ddzRules({ multiplierCap: 8 }),
        handRules({ straightMinLength: 4 }),
      ),
    ).toBe(noHandTitle);

    const noStraightAnchor = ddzBase.replace(
      '· 顺子：5 张及以上连续点数的单张（3→A，不含 2 和王）\n',
      '',
    );
    expect(
      applyDdzRuleSnapshot(
        noStraightAnchor,
        ddzRules({ multiplierCap: 8 }),
        handRules({ straightMinLength: 4 }),
      ),
    ).toBe(noStraightAnchor);

    const noScoringAnchor = ddzBase.replace('· 综合倍数 = 叫抢倍数 × 2^(局内炸弹数) × 春天倍数\n', '');
    expect(applyDdzRuleSnapshot(noScoringAnchor, ddzRules({ multiplierCap: 8 }))).toBe(
      noScoringAnchor,
    );
  });
});

describe('applyPdkRuleSnapshot（跑得快段落改写）', () => {
  it('默认/缺失/坏形状 → 逐字返回原文', () => {
    expect(applyPdkRuleSnapshot(pdkBase, pdkRules())).toBe(pdkBase);
    expect(applyPdkRuleSnapshot(pdkBase, undefined)).toBe(pdkBase);
    expect(applyPdkRuleSnapshot(pdkBase, null)).toBe(pdkBase);
    expect(applyPdkRuleSnapshot(pdkBase, { multiplierCap: 8 } as never)).toBe(pdkBase);
  });

  it('非默认：改写牌型与计分段，逐字保留静态段', () => {
    const out = applyPdkRuleSnapshot(
      pdkBase,
      pdkRules({
        bareTrioEnabled: false,
        trioWithPairEnabled: true,
        bareAirplaneEnabled: true,
        fourWithTwoEnabled: true,
        fourWithTwoPairKickerAllowed: true,
        airplaneWings: 'both',
        bombMultiplierEnabled: false,
        guanMultiplierEnabled: false,
        springMultiplierEnabled: false,
        multiplierCap: 128,
        baobenEnabled: false,
      }),
    );
    expect(out).toContain('· 单张 / 对子 / 三带一：始终允许');
    expect(out).toContain('· 裸三张：关闭；三带二：开启');
    expect(out).toContain('· 四带二：开启；两张带牌：可同点成对');
    expect(out).toContain('· 裸飞机：开启；飞机带翅膀：对子或单张');
    expect(out).toContain('· 倍数构成：炸弹不翻倍；关牌不翻倍；春天不翻倍；封顶 128 倍');
    expect(out).toContain('· 保本：关闭（输家剩 1 张照常支付）');
    expect(out).toContain('· 顺子：≥5 张连续单牌（3–A，不含 2）');
    expect(out).toContain('· 连对：≥2 个连续对子（3–A，不含 2）');
    expect(out).toContain('· 赢家所得 = 所有输家支付之和');
    expect(out).not.toContain('裸飞机（默认关闭）');
  });

  it('飞机翅膀三枚举映射', () => {
    for (const [wing, label] of [
      ['pairs', '仅对子'],
      ['singles', '仅单张'],
      ['both', '对子或单张'],
    ] as const) {
      const out = applyPdkRuleSnapshot(
        pdkBase,
        pdkRules({ bareTrioEnabled: false, bareAirplaneEnabled: true, airplaneWings: wing }),
      );
      expect(out).toContain(`· 裸飞机：开启；飞机带翅膀：${label}`);
    }
  });

  it('四带二关闭时带牌联动文案', () => {
    const out = applyPdkRuleSnapshot(
      pdkBase,
      pdkRules({ fourWithTwoEnabled: false, baobenEnabled: false }),
    );
    expect(out).toContain('· 四带二：关闭；两张带牌：随四带二关闭');
  });

  it('段落/锚点缺失 → 返回原文', () => {
    const noScoring = pdkBase.replace('【计分】', '【分数】');
    expect(
      applyPdkRuleSnapshot(noScoring, pdkRules({ bareTrioEnabled: false })),
    ).toBe(noScoring);

    const noBaoben = pdkBase.replace(/· 保本：.*\n?/, '');
    expect(applyPdkRuleSnapshot(noBaoben, pdkRules({ baobenEnabled: false }))).toBe(
      noBaoben,
    );

    const noShapeAnchor = pdkBase.replace(/· 裸飞机（默认关闭）；.*\n?/, '');
    expect(
      applyPdkRuleSnapshot(noShapeAnchor, pdkRules({ bareTrioEnabled: false })),
    ).toBe(noShapeAnchor);
  });
});

describe('源码级：展示 helper 不写本地计算/规则常量', () => {
  it('rule-display.ts 与 GameRuleDialog.vue 无 ×N / Math.pow / 底分常量 / 规则标识符', () => {
    const files = collectSourceFiles();
    for (const path of ['src/game/rule-display.ts', 'src/components/GameRuleDialog.vue']) {
      const file = files.find((f) => f.path === path);
      expect(file, `${path} 必须在源码扫描集合里`).toBeDefined();
      const code = stripComments(file!.content);
      expect(code, `${path} 不得写本地 ×N 倍数`).not.toMatch(/×\s*\d/);
      expect(code, `${path} 不得写幂运算`).not.toMatch(/Math\.pow/);
      expect(
        localScoringTraces(code, LOCAL_SCORING_TRACES_LEGACY),
        `${path} 出现本地算分/底分字面量`,
      ).toEqual([]);
    }
  });

  it('正对照：同一组扫描能报出违规样本', () => {
    const bad = 'const x = "×2 × 8"; Math.pow(2, 3); const baseScore = 15;';
    expect(bad).toMatch(/×\s*\d/);
    expect(bad).toMatch(/Math\.pow/);
    expect(localScoringTraces(bad, LOCAL_SCORING_TRACES_LEGACY).length).toBeGreaterThan(0);
  });
});
