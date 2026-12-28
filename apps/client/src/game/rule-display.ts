/**
 * 规则展示的纯函数（仅展示层，不参与任何规则判定/分数计算）。
 *
 * - `ddzRuleNotes`：只输出斗地主非默认规则偏差说明（HUD/结算共用）；
 * - `applyDdzRuleSnapshot` / `applyPdkRuleSnapshot`：以 `gameModes.ts` 的静态规则段落为基底，
 *   在提供非默认快照时替换其中可配置段落；默认/坏形状/锚点缺失一律返回原文（fail-closed）。
 *
 * 约束（F01/F02/F10/M09）：只做字段→文案映射与既有文本段落替换；不计算倍数/分数、不复制牌型判定、
 * 不写死配置数值（默认值比较只用 protocol 常量）。源码不得出现 `×N` 倍数或底分字面量。
 */
import {
  DEFAULT_DDZ_HAND_RULES,
  DEFAULT_DDZ_RULES,
  DEFAULT_PDK_RULES,
  isDdzHandRulesConfig,
  isDdzRulesConfig,
  isPdkRulesConfig,
  type DdzHandRulesConfig,
  type DdzRulesConfig,
  type PdkAirplaneWings,
  type PdkRulesConfig,
} from '@fight-the-landlord/protocol';

interface RuleSection {
  readonly header: string;
  readonly title: string;
  readonly lines: readonly string[];
}

function parseSections(description: string): RuleSection[] {
  return description.split('\n\n').map((raw) => {
    const lines = raw.split('\n');
    const header = lines[0] ?? '';
    const titleMatch = /^【(.+?)】$/.exec(header);
    return {
      header,
      title: titleMatch?.[1] ?? '',
      lines: lines.slice(1),
    };
  });
}

function serializeSections(sections: readonly RuleSection[]): string {
  return sections.map((section) => [section.header, ...section.lines].join('\n')).join('\n\n');
}

interface LineTransform {
  match: (line: string) => boolean;
  replace: () => string[];
}

/** 逐行替换；任一必需锚点未命中 ⇒ 返回 null（调用方 fail-closed 返回原文）。 */
function replaceMappedLines(
  lines: readonly string[],
  transforms: readonly LineTransform[],
): string[] | null {
  const out: string[] = [];
  const matched = new Set<number>();
  for (const line of lines) {
    const index = transforms.findIndex((t) => t.match(line));
    if (index >= 0) {
      matched.add(index);
      out.push(...transforms[index]!.replace());
    } else {
      out.push(line);
    }
  }
  if (transforms.some((_, i) => !matched.has(i))) return null;
  return out;
}

function transformSection(
  sections: readonly RuleSection[],
  title: string,
  transform: (lines: readonly string[]) => string[] | null,
): RuleSection[] | null {
  let found = false;
  let failed = false;
  const out = sections.map((section) => {
    if (section.title !== title) return section;
    found = true;
    const lines = transform(section.lines);
    if (lines === null) {
      failed = true;
      return section;
    }
    return { ...section, lines };
  });
  return found && !failed ? out : null;
}

function isDefaultDdzRules(rules: DdzRulesConfig): boolean {
  return (
    rules.bombMultiplierEnabled === DEFAULT_DDZ_RULES.bombMultiplierEnabled &&
    rules.springMultiplierEnabled === DEFAULT_DDZ_RULES.springMultiplierEnabled &&
    rules.multiplierCap === DEFAULT_DDZ_RULES.multiplierCap
  );
}

function isDefaultDdzHandRules(rules: DdzHandRulesConfig): boolean {
  return (
    rules.trioWithSingleEnabled === DEFAULT_DDZ_HAND_RULES.trioWithSingleEnabled &&
    rules.trioWithPairEnabled === DEFAULT_DDZ_HAND_RULES.trioWithPairEnabled &&
    rules.airplaneWithWingsEnabled === DEFAULT_DDZ_HAND_RULES.airplaneWithWingsEnabled &&
    rules.fourWithTwoEnabled === DEFAULT_DDZ_HAND_RULES.fourWithTwoEnabled &&
    rules.fourWithTwoPairKickerAllowed ===
      DEFAULT_DDZ_HAND_RULES.fourWithTwoPairKickerAllowed &&
    rules.fourWithTwoPairsEnabled === DEFAULT_DDZ_HAND_RULES.fourWithTwoPairsEnabled &&
    rules.straightMinLength === DEFAULT_DDZ_HAND_RULES.straightMinLength &&
    rules.pairStraightMinLength === DEFAULT_DDZ_HAND_RULES.pairStraightMinLength
  );
}

function isDefaultPdkRules(rules: PdkRulesConfig): boolean {
  return (
    rules.bareTrioEnabled === DEFAULT_PDK_RULES.bareTrioEnabled &&
    rules.trioWithPairEnabled === DEFAULT_PDK_RULES.trioWithPairEnabled &&
    rules.bareAirplaneEnabled === DEFAULT_PDK_RULES.bareAirplaneEnabled &&
    rules.fourWithTwoEnabled === DEFAULT_PDK_RULES.fourWithTwoEnabled &&
    rules.fourWithTwoPairKickerAllowed === DEFAULT_PDK_RULES.fourWithTwoPairKickerAllowed &&
    rules.airplaneWings === DEFAULT_PDK_RULES.airplaneWings &&
    rules.bombMultiplierEnabled === DEFAULT_PDK_RULES.bombMultiplierEnabled &&
    rules.guanMultiplierEnabled === DEFAULT_PDK_RULES.guanMultiplierEnabled &&
    rules.springMultiplierEnabled === DEFAULT_PDK_RULES.springMultiplierEnabled &&
    rules.multiplierCap === DEFAULT_PDK_RULES.multiplierCap &&
    rules.baobenEnabled === DEFAULT_PDK_RULES.baobenEnabled
  );
}

/** 斗地主非默认规则偏差说明（HUD/结算共用；坏形状/缺省返回 []）。 */
export function ddzRuleNotes(
  rules?: DdzRulesConfig | null,
  handRules?: DdzHandRulesConfig | null,
): string[] {
  const notes: string[] = [];
  if (isDdzRulesConfig(rules)) {
    if (rules.bombMultiplierEnabled === false) notes.push('炸弹不翻倍');
    if (rules.springMultiplierEnabled === false) notes.push('春天/反春不翻倍');
    if (rules.multiplierCap !== null) notes.push(`封顶 ${rules.multiplierCap} 倍`);
  }
  if (isDdzHandRulesConfig(handRules)) {
    if (!handRules.trioWithSingleEnabled) notes.push('禁用三带一');
    if (!handRules.trioWithPairEnabled) notes.push('禁用三带二');
    if (!handRules.airplaneWithWingsEnabled) notes.push('禁用飞机带翅膀');
    if (!handRules.fourWithTwoEnabled) notes.push('禁用四带二');
    else if (!handRules.fourWithTwoPairKickerAllowed) notes.push('四带二带对关闭');
    if (!handRules.fourWithTwoPairsEnabled) notes.push('禁用四带两对');
    if (handRules.straightMinLength !== DEFAULT_DDZ_HAND_RULES.straightMinLength) {
      notes.push(`顺子至少 ${handRules.straightMinLength} 张`);
    }
    if (handRules.pairStraightMinLength !== DEFAULT_DDZ_HAND_RULES.pairStraightMinLength) {
      notes.push(`连对至少 ${handRules.pairStraightMinLength} 对`);
    }
  }
  return notes;
}

function transformDdzScoring(
  sections: readonly RuleSection[],
  rules: DdzRulesConfig,
): RuleSection[] | null {
  const bomb = rules.bombMultiplierEnabled ? '炸弹翻倍' : '炸弹不翻倍';
  const spring = rules.springMultiplierEnabled ? '春天/反春翻倍' : '春天/反春不翻倍';
  const cap = rules.multiplierCap === null ? '不封顶' : `封顶 ${rules.multiplierCap} 倍`;

  let next = transformSection(sections, '二人斗地主 · 竞技版', (lines) =>
    replaceMappedLines(lines, [
      {
        match: (line) => line.startsWith('· 牌型与三人斗地主一致；倍数 ='),
        replace: () => [
          '· 牌型与三人斗地主一致；倍数 = 抢地主倍数（1+抢次数）× 炸弹/春天因子（按本局计分规则，见【胜负与结算】）',
        ],
      },
    ]),
  );
  if (!next) return null;

  next = transformSection(next, '胜负与结算', (lines) =>
    replaceMappedLines(lines, [
      {
        match: (line) => line.startsWith('· 综合倍数 ='),
        replace: () => [`· 综合倍数 = 叫抢倍数，${bomb}，${spring}，${cap}`],
      },
      {
        match: (line) => line.startsWith('· 春天：'),
        replace: () => [
          `· 春天：地主胜且两农民一手未出；反春：农民胜且地主恰好出过一手（${
            rules.springMultiplierEnabled ? '按标准翻倍' : '本局不翻倍'
          }）`,
        ],
      },
    ]),
  );
  return next;
}

function transformDdzHandLines(
  lines: readonly string[],
  handRules: DdzHandRulesConfig,
): string[] | null {
  const fourWithTwo = handRules.fourWithTwoEnabled
    ? `允许（${handRules.fourWithTwoPairKickerAllowed ? '两张带牌可同点成对' : '两张带牌须不同点数'}）`
    : '关闭（两张带牌随四带二关闭）';
  return replaceMappedLines(lines, [
    {
      match: (line) => line.startsWith('· 三带一 / 三带二：'),
      replace: () => [
        `· 三带一：${handRules.trioWithSingleEnabled ? '允许' : '关闭'}；三带二：${
          handRules.trioWithPairEnabled ? '允许' : '关闭'
        }（三张 + 一张单 / 三张 + 一对）`,
      ],
    },
    {
      match: (line) => line.startsWith('· 顺子：'),
      replace: () => [
        `· 顺子：${handRules.straightMinLength} 张及以上连续点数的单张（3→A，不含 2 和王）`,
      ],
    },
    {
      match: (line) => line.startsWith('· 连对：'),
      replace: () => [`· 连对：${handRules.pairStraightMinLength} 对及以上连续点数的对子`],
    },
    {
      match: (line) => line.startsWith('· 飞机带单 / 飞机带对：'),
      replace: () => [
        `· 飞机带单 / 飞机带对：${
          handRules.airplaneWithWingsEnabled ? '允许' : '关闭'
        }（含 4 三张特判；裸飞机不受影响）`,
      ],
    },
    {
      match: (line) => line.startsWith('· 四带二 / 四带两对：'),
      replace: () => [
        `· 四带二：${fourWithTwo}；四带两对：${
          handRules.fourWithTwoPairsEnabled ? '允许' : '关闭'
        }`,
      ],
    },
  ]);
}

/** 按斗地主规则快照改写静态规则段落；缺省/默认/坏形状/锚点失配均返回原文。 */
export function applyDdzRuleSnapshot(
  baseDescription: string,
  rules?: DdzRulesConfig | null,
  handRules?: DdzHandRulesConfig | null,
): string {
  const validRules =
    isDdzRulesConfig(rules) && !isDefaultDdzRules(rules) ? rules : null;
  const validHandRules =
    isDdzHandRulesConfig(handRules) && !isDefaultDdzHandRules(handRules) ? handRules : null;
  if (!validRules && !validHandRules) return baseDescription;

  let sections = parseSections(baseDescription);
  if (validRules) {
    const next = transformDdzScoring(sections, validRules);
    if (!next) return baseDescription;
    sections = next;
  }
  if (validHandRules) {
    const next = transformSection(sections, '可出牌型', (lines) =>
      transformDdzHandLines(lines, validHandRules),
    );
    if (!next) return baseDescription;
    sections = next;
  }
  return serializeSections(sections);
}

function pdkWingsText(wings: PdkAirplaneWings): string {
  switch (wings) {
    case 'pairs':
      return '仅对子';
    case 'singles':
      return '仅单张';
    default:
      return '对子或单张';
  }
}

function transformPdkShapeLines(
  lines: readonly string[],
  rules: PdkRulesConfig,
): string[] | null {
  return replaceMappedLines(lines, [
    {
      match: (line) => line.startsWith('· 单张 / 对子 / 裸三张'),
      replace: () => [
        '· 单张 / 对子 / 三带一：始终允许',
        `· 裸三张：${rules.bareTrioEnabled ? '开启' : '关闭'}；三带二：${
          rules.trioWithPairEnabled ? '开启' : '关闭'
        }`,
      ],
    },
    {
      match: (line) => line.startsWith('· 四带二'),
      replace: () => [
        `· 四带二：${rules.fourWithTwoEnabled ? '开启' : '关闭'}；两张带牌：${
          rules.fourWithTwoEnabled
            ? rules.fourWithTwoPairKickerAllowed
              ? '可同点成对'
              : '须不同点数'
            : '随四带二关闭'
        }`,
      ],
    },
    {
      match: (line) => line.startsWith('· 裸飞机'),
      replace: () => [
        `· 裸飞机：${rules.bareAirplaneEnabled ? '开启' : '关闭'}；飞机带翅膀：${pdkWingsText(
          rules.airplaneWings,
        )}`,
      ],
    },
  ]);
}

function transformPdkScoringLines(
  lines: readonly string[],
  rules: PdkRulesConfig,
): string[] | null {
  return replaceMappedLines(lines, [
    {
      match: (line) => line.startsWith('· 倍数 ='),
      replace: () => [
        `· 倍数构成：${rules.bombMultiplierEnabled ? '炸弹翻倍' : '炸弹不翻倍'}；${
          rules.guanMultiplierEnabled ? '关牌翻倍' : '关牌不翻倍'
        }；${rules.springMultiplierEnabled ? '春天翻倍' : '春天不翻倍'}；封顶 ${
          rules.multiplierCap
        } 倍`,
      ],
    },
    {
      match: (line) => line.startsWith('· 保本'),
      replace: () => [
        `· 保本：${
          rules.baobenEnabled
            ? '开启（输家只剩 1 张时本局支付 0）'
            : '关闭（输家剩 1 张照常支付）'
        }`,
      ],
    },
  ]);
}

/** 按跑得快规则快照改写「牌型与比较」「计分」段；默认/坏形状/锚点失配返回原文。 */
export function applyPdkRuleSnapshot(
  baseDescription: string,
  rules?: PdkRulesConfig | null,
): string {
  if (!isPdkRulesConfig(rules) || isDefaultPdkRules(rules)) return baseDescription;

  const initial = parseSections(baseDescription);
  const shape = transformSection(initial, '牌型与比较', (lines) =>
    transformPdkShapeLines(lines, rules),
  );
  if (!shape) return baseDescription;
  const scoring = transformSection(shape, '计分', (lines) =>
    transformPdkScoringLines(lines, rules),
  );
  if (!scoring) return baseDescription;
  return serializeSections(scoring);
}
