/**
 * 客户端玩法介绍：配置中立段落 + 默认 fallback。
 * `buildMahjongRuleSummary`（Task 5）在有配置时用动态段替换默认计分段；
 * 血流成河（T25）按 `variant` 只替换**流程叙述段**，动态番表段保持不变。
 */

/** 【基本规则】—— 两变体共用（发牌/定缺/牌墙）。 */
const MAHJONG_BASIC_SECTION =
  '【基本规则】\n' +
  '· 4 人，108 张（万/筒/条 1–9 各 4 张），不能吃，只能碰/杠\n' +
  '· 每家 13 张；换三张（可配）→ 定缺 → 庄家摸第 14 张\n' +
  '· 定缺后必须先打完缺门牌；手里有缺门牌不能胡';

/**
 * 【血战到底】流程段（xzdd）。
 *
 * ⚠️ 第 1 行旧文案「一家胡牌后不离场」与血战口径矛盾（胡牌者即退场、不再参与支付/收取，
 * 见下一行与 `docs/games/mahjong.md` §3）—— T25 修正为「胡牌后退场」。
 */
const MAHJONG_XZDD_FLOW_SECTION =
  '【血战到底】\n' +
  '· 一家胡牌后退场，剩余玩家继续，直到 3 家胡或牌墙摸空\n' +
  '· 已胡者不再参与后续任何支付/收取；已胡手牌公开\n' +
  '· 点炮者付；自摸其余未胡每家付；一炮多响每个赢家分别收\n' +
  '· 胡 > 杠 > 碰 > 摸牌；最后 4 张与过水规则按房间设置';

/**
 * 【血流成河】流程段（xlch）：口径 = `docs/games/mahjong.md` §3A。
 * 与血战的区别只在流程；番表/封顶/自摸加成两变体共用（见 `MAHJONG_DEFAULT_SCORING`）。
 */
const MAHJONG_XLCH_FLOW_SECTION =
  '【血流成河】\n' +
  '· 胡牌后不离场：冻结手牌（自摸胡移出胡牌，点炮/抢杠胡不收牌），可继续摸打、多次胡\n' +
  '· 已胡者摸一打一：每回合摸 1 张，只能打摸牌 —— 只能打出刚摸的这张；弯杠后打补牌\n' +
  '· 已胡者不能碰/直杠/暗杠，可弯杠；照付自摸/杠分、可被点炮、可弯杠收款\n' +
  '· 已胡者不参与花猪/查大叫/荒庄退税；仅牌墙摸完终局，有赢家不显示荒庄';

/** 【刮风下雨】—— 两变体共用（杠分与荒庄结算细节按配置）。 */
const MAHJONG_GANG_SECTION =
  '【刮风下雨】\n' +
  '· 直杠/补杠/暗杠的杠分按房间设置结算\n' +
  '· 杠上炮：本次杠分按房间设置处理；抢杠只抢补杠\n' +
  '· 荒庄：花猪 / 查大叫 / 退税按规则配置结算';

/** 【广东推倒胡】—— 基本规则 + 动作/胡牌/计分/流局说明（静态缺省）。 */
const MAHJONG_TDH_BASIC_SECTION =
  '【广东推倒胡】\n' +
  '· 基本规则：' +
  '· 4 人，136 张（万/筒/条 1–9 + 东南西北 + 中发白），无花牌\n' +
  '· 每人 13 张，庄家摸第 14 张先出；默认不能吃（可配），只能碰、杠\n' +
  '· 胡牌：默认只能自摸或抢补杠胡（点炮/一炮多响可配）；胡牌即终局';

const MAHJONG_TDH_SCORING_SECTION =
  '【计分】\n' +
  '· 底分 × 牌型最大倍数（不叠加），再乘各项附加倍率\n' +
  '· 牌型倍数\n' +
  '- 鸡胡 1 / 碰碰胡 2 / 七对 2 / 混一色 2\n' +
  '- 清一色 4 / 豪华七对 4 / 混碰 4\n' +
  '- 混幺九 6 / 小三元 6 / 小四喜 6 / 清碰 6 / 清七对 6\n' +
  '- 字一色 8 / 清幺九 8 / 大三元 8\n' +
  '- 大四喜 10 / 十三幺 10\n' +
  '· 附加倍率：自摸/杠上开花/抢杠胡/杠上炮/门清/断幺九/全带幺/海底 各 ×2（可配）\n' +
  '· 抢杠胡由被抢者包三家（3 × 底分 × 总倍数）\n' +
  '· 杠分\n' +
  '- 明杠：点杠者付 3×底\n' +
  '- 补杠：其余三家各 1×底\n' +
  '- 暗杠：其余三家各 2×底\n' +
  '· 流局：牌墙剩余 ≤ 5 墩（10 张，可配）即黄庄\n' +
  '- 流局默认杠分照算（可配退还）\n' +
  '· 二人场（微乐口径）\n' +
  '- 2 人默认 140 张（含梅兰竹菊鬼牌）；默认退杠、买马 4 张（一马一分）\n' +
  '- 鬼牌万能不可碰杠吃、无鬼加倍、满鬼直接胡；流局阈值 4；抢杠对手付 1 份';


/** 通用基础段（血战口径）= 基本规则 + 血战到底 + 刮风下雨。 */
export const MAHJONG_BASE_SUMMARY = [
  MAHJONG_BASIC_SECTION,
  MAHJONG_XZDD_FLOW_SECTION,
  MAHJONG_GANG_SECTION,
].join('\n\n');

/** 血流成河基础段 = 基本规则 + 血流成河 + 刮风下雨。 */
const MAHJONG_XLCH_BASE_SUMMARY = [
  MAHJONG_BASIC_SECTION,
  MAHJONG_XLCH_FLOW_SECTION,
  MAHJONG_GANG_SECTION,
].join('\n\n');

export const MAHJONG_DEFAULT_SCORING =
  '【计分】\n' +
  '· 默认口径（成都）\n' +
  '- 平胡 1 番（×1），每 +1 番翻倍，默认封顶 6 番（32×）\n' +
  '· 主番：平胡/对对胡/清一色/带幺九/七对/清对/将对/龙七对/清七对/清幺九/清龙七对\n' +
  '· 另加：杠上花/杠上炮/抢杠胡/金钩钓/根/自摸（具体番值全部可配置）\n' +
  '· 默认流程\n' +
  '- 最后 4 张能胡必胡\n' +
  '- 过水同张或加番可胡\n' +
  '- 换三张开启\n' +
  '- 直杠仅点杠者付 2×底\n' +
  '- 补杠其余未胡每家 1×底\n' +
  '- 暗杠其余未胡每家 2×底';

export const MAHJONG_TIMEOUT_SECTION =
  '【超时与托管】\n' +
  '· 换三张/定缺超时自动选\n' +
  '· 响应窗口超时=过\n' +
  '· 最后 4 张的处理按房间设置\n' +
  '· 超时与托管共用同一套自动决策';

export const MAHJONG_TDH_RULE_SUMMARY = [
  MAHJONG_TDH_BASIC_SECTION,
  MAHJONG_TDH_SCORING_SECTION,
  MAHJONG_TIMEOUT_SECTION,
].join('\n\n');

/** 【山西麻将】基本/流程/计分静态说明（中性默认口径）。 */
const MAHJONG_SX_BASIC_SECTION =
  '【山西麻将】\n' +
  '· 4 人，136 张（万/筒/条 1–9 + 东南西北 + 中发白），无花牌；不能吃，只能碰、杠\n' +
  '· 每人 13 张，庄家摸第 14 张先出；无换三张、无定缺\n' +
  '· 默认不强制报听/缺门，乱将，可点炮+自摸；支持报听/上架、缺一门、扣点等规则开关（以房间设置为准）';

const MAHJONG_SX_SCORING_SECTION =
  '【计分】\n' +
  '· 番数/倍数模式\n' +
  '- 底分 × 牌型最大倍数，再乘附加倍率（自摸/杠上开花/抢杠胡/海底）\n' +
  '· 扣点模式\n' +
  '- 按所胡牌点数计分（数牌牌面点数，风字 10 分；自摸翻倍，门槛可配）\n' +
  '· 杠分：明杠点杠者付、补杠/暗杠其余三家各付（可配）\n' +
  '· 流局\n' +
  '- 留 7 墩起（每杠多留 1 墩，可配）\n' +
  '- 流局默认杠分照算（可配退还）\n' +
  '· 抢杠胡由被抢者包三家\n' +
  '- 未报听点炮包三家可配';

const MAHJONG_SX_TIMEOUT_SECTION =
  '【超时与托管】\n' +
  '· 响应窗口超时=过\n' +
  '· 出牌阶段：能自摸则胡；已报听打出刚摸的牌；未报听按规则自动报听或弃牌\n' +
  '· 超时与托管共用同一套自动决策；不自动碰/杠';

export const MAHJONG_SX_RULE_SUMMARY = [
  MAHJONG_SX_BASIC_SECTION,
  MAHJONG_SX_SCORING_SECTION,
  MAHJONG_SX_TIMEOUT_SECTION,
].join('\n\n');

/** 【二人麻将】静态说明（微乐 52 番种加法计番默认口径）。 */
const MAHJONG_ERMJ_BASIC_SECTION =
  '【二人麻将】\n' +
  '· 2 人，64 张（万 1–9 + 东南西北 + 中发白），无筒条、无花牌；可吃（仅万）、碰、杠\n' +
  '· 每人 13 张，庄家摸第 14 张先出；无换三张、无定缺\n' +
  '· 胡牌：标准型（4 面子 + 将）/ 七对 / 连七对 / 九莲宝灯；微乐 52 番种加法计番、不重复原则\n' +
  '· 特色：海底捞月（最后一张可摸牌成胡，8 番，不计自摸，可与杠上开花叠加）';

const MAHJONG_ERMJ_TIMEOUT_SECTION =
  '【超时与托管】\n' +
  '· 响应窗口超时/托管：能胡自动胡，否则过\n' +
  '· 出牌阶段：按固定优先级自动出牌（字牌→孤张→边张）\n' +
  '· 超时与托管共用同一套自动决策';

export const MAHJONG_ERMJ_RULE_SUMMARY = [
  MAHJONG_ERMJ_BASIC_SECTION,
  MAHJONG_ERMJ_TIMEOUT_SECTION,
].join('\n\n');

/** 静态缺省文案（血战到底，`variant` 缺省 = xzdd）。 */
export const MAHJONG_RULE_SUMMARY = [
  MAHJONG_BASE_SUMMARY,
  MAHJONG_DEFAULT_SCORING,
  MAHJONG_TIMEOUT_SECTION,
].join('\n\n');

/** 静态缺省文案（血流成河）：仅流程段不同，静态计分段两变体共用。 */
export const MAHJONG_XLCH_RULE_SUMMARY = [
  MAHJONG_XLCH_BASE_SUMMARY,
  MAHJONG_DEFAULT_SCORING,
  MAHJONG_TIMEOUT_SECTION,
].join('\n\n');

/** 【红中玩法】基本段（112 张 = 108 数牌 + 4 红中）。 */
const MAHJONG_HZ_BASIC_SECTION =
  '【红中玩法】\n' +
  '· 4 人，112 张（万/筒/条 1–9 各 4 张 + 4 张红中），红中为万能癞子\n' +
  '· 红中可代替任意非缺门数牌参与胡牌；红中不属于任何花色，定缺/花猪忽略红中\n' +
  '· 换三张（可配）→ 定缺 → 庄家摸第 14 张；定缺后必须先打完缺门牌';

/** 静态缺省文案（红中血战到底）。 */
export const MAHJONG_XZDD_HZ_RULE_SUMMARY = [
  MAHJONG_HZ_BASIC_SECTION,
  MAHJONG_XZDD_FLOW_SECTION,
  MAHJONG_GANG_SECTION,
  MAHJONG_DEFAULT_SCORING,
  MAHJONG_TIMEOUT_SECTION,
].join('\n\n');

/** 静态缺省文案（红中血流成河）。 */
export const MAHJONG_XLCH_HZ_RULE_SUMMARY = [
  MAHJONG_HZ_BASIC_SECTION,
  MAHJONG_XLCH_FLOW_SECTION,
  MAHJONG_GANG_SECTION,
  MAHJONG_DEFAULT_SCORING,
  MAHJONG_TIMEOUT_SECTION,
].join('\n\n');

function buildHzSettingsSection(rules: MahjongRulesClientView): string {
  const hz = rules.hz;
  if (!hz) return '【红中规则】\n· 未配置红中规则（使用默认口径）';
  const h = hz.hongzhong;
  const w = hz.wildcard;
  const f = hz.fan;
  const o = hz.other;
  return [
    '【红中规则】',
    `· 带红中：${h.exchangeable ? '可参与换三张' : '不可参与换三张'}`,
    `- 红中${h.discardable ? '可打出' : '不可主动打出'}；${h.discardHuable ? '可被点炮胡' : '不可被点炮胡'}`,
    `- ${h.discardMeldable ? '弃牌可被碰杠' : '弃牌不可被碰杠'}；${h.meldable ? '可碰/杠' : '不可碰/杠'}`,
    '· 癞子',
    `- ${w.substituteLackSuit ? '可代缺门牌' : '不可代缺门牌'}；${w.allowOverFour ? '允许有效牌超过4张' : '有效牌每型不超过4张'}`,
    `- 红中${w.asWinningTile ? '可作为胡牌张' : '不可作为胡牌张'}；${w.useInClaims ? '可替牌碰杠' : '不可替牌碰杠'}`,
    '· 番型',
    `- ${f.effectivePatterns ? '按代位有效牌判定番型' : '仅天然牌判定基础番型'}；七对${f.sevenPairsWithWildcard ? '可红中补对' : '不可红中补对'}`,
    `- 红中${f.wildcardRoot ? '计入根' : '不计根'}；${f.wildcardLongQiDui ? '可触发龙七对' : '不触发龙七对'}`,
    `- 金钩钓：${f.goldenWaitMode === 'off' ? '关闭' : f.goldenWaitMode === 'effective' ? '含红中作将' : '仅天然胡牌张在将'}`,
    `· 其余：听牌${o.tingIncludesRedDragon ? '包含红中' : '不包含红中'}`,
  ].join('\n');
}

import {
  MAHJONG_ADDITIVE_FAN_KEYS,
  MAHJONG_NAMED_FAN_KEYS,
  MAHJONG_OPTIONAL_FAN_KEYS,
} from './rules';
import { MAHJONG_FAN_INFO, type MahjongFanInfo } from './fan-info';
import type { MahjongRulesClientView } from './client-view';
import { mahjongRulesClientView } from './client-view';
import { DEFAULT_CHENGDU_HZ_RULES, DEFAULT_CHENGDU_RULES } from './rules';
import { DEFAULT_SX_RULES } from './sx-rules';
import { DEFAULT_ERMJ_RULES_CONFIG } from './ermj-rules';
import { DEFAULT_MAHJONG_VARIANT, isHongzhongVariant, isXlchFlow, type MahjongVariant } from './variant';
import { DEFAULT_TDH_TWO_PLAYER_RULES, type TdhGhostMode } from './tdh-rules';

const TDH_GHOST_LABELS: Record<TdhGhostMode, string> = {
  none: '无',
  baiBan: '白板',
  hongZhong: '红中',
  flowers: '花牌',
  fan: '翻鬼',
  fanDouble: '翻倍',
};

function tdhGhostLabel(mode: TdhGhostMode | undefined): string {
  return TDH_GHOST_LABELS[mode ?? 'none'] ?? '无';
}

function tdhTwoPlayerLine(maCount: number, ghostMode: TdhGhostMode | undefined): string {
  return `· 二人场：买马 ${maCount} 张 · 鬼牌 ${tdhGhostLabel(ghostMode)}`;
}

function labelOf(key: string): string {
  return MAHJONG_FAN_INFO[key]?.label ?? key;
}

function multiplierOf(fan: number, rules: MahjongRulesClientView): number {
  return 2 ** Math.max(0, Math.min(fan, rules.fanCap) - rules.fanBase);
}

function noteDetails(info: MahjongFanInfo): string[] {
  const parts = [info.desc];
  if (info.example) parts.push(`例：${info.example}`);
  if (info.playerCaveat) parts.push(`⚠ ${info.playerCaveat}`);
  return parts;
}

function mainLine(key: string, info: MahjongFanInfo, value: number, rules: MahjongRulesClientView): string[] {
  const mult = multiplierOf(value, rules);
  const head = value > rules.fanCap
    ? `${labelOf(key)} 表值 ${value} 番 / 封顶后 ×${mult}`
    : `${labelOf(key)} ${value} 番（×${mult}）`;
  return [`· ${head}`, ...noteDetails(info).map((line) => `- ${line}`)];
}

function addonLine(key: string, info: MahjongFanInfo, value: number): string[] {
  return [`· ${labelOf(key)} +${value} 番`, ...noteDetails(info).map((line) => `- ${line}`)];
}

function selfDrawText(rules: MahjongRulesClientView): string {
  switch (rules.selfDrawMode) {
    case 'addFan': {
      const v = rules.fanTable.ziMo ?? 0;
      return v > 0 ? `番 +${v}` : '番 +0（命名番表“自摸”项未配置）';
    }
    case 'none':
      return '无加成';
    default:
      return '每家多付 1×底';
  }
}

function directionText(dir: MahjongRulesClientView['exchangeDirection']): string {
  switch (dir) {
    case 'clockwise': return '顺时针';
    case 'counterclockwise': return '逆时针';
    case 'opposite': return '对家';
    default: return '随机';
  }
}

function passHuText(mode: MahjongRulesClientView['passHuMode']): string {
  switch (mode) {
    case 'sameTile': return '同张不可再胡（自己摸牌后解除）';
    case 'sameTileOrHigherFan': return '同张或加番可胡（自己摸牌后解除）';
    default: return '不限制';
  }
}

function transferText(mode: MahjongRulesClientView['gangTransfer']): string {
  switch (mode) {
    case 'toEachWinner': return '转给每个赢家';
    case 'split': return '均分（余数按座位升序）';
    default: return '退回原付款人';
  }
}

function huazhuText(mode: MahjongRulesClientView['huazhuMode']): string {
  switch (mode) {
    case 'burn48': return '销毁 48×底';
    case 'off': return '不罚';
    default: return '按配置赔给未胡玩家（封顶分）';
  }
}

function buildScoringSection(rules: MahjongRulesClientView): string {
  const lines: string[] = [];
  lines.push(`· 计分方式：${rules.scoringPolicy === 'named' ? '命名番表' : '加法番表'}`);
  lines.push(`· 底番 ${rules.fanBase}`);
  lines.push(`· 封顶 ${rules.fanCap} 番（×${multiplierOf(rules.fanCap, rules)}）`);
  lines.push(`· 自摸：${selfDrawText(rules)}`);
  if (rules.minFanToHu > rules.fanCap) {
    lines.push('· ⚠ 起胡番高于封顶番：当前配置无法胡牌。');
  }

  if (rules.scoringPolicy === 'named') {
    const reserved: string[] = [];
    let enabledCount = 0;
    const consider = (key: string, info: MahjongFanInfo, value: number): void => {
      if (value <= 0) return;
      if (!info.wired) {
        reserved.push(labelOf(key));
        return;
      }
      enabledCount += 1;
      lines.push(
        ...(info.kind === 'namedAddon' || info.kind === 'optionalAddon'
          ? addonLine(key, info, value)
          : mainLine(key, info, value, rules)),
      );
    };

    for (const key of MAHJONG_NAMED_FAN_KEYS) {
      const info = MAHJONG_FAN_INFO[key]!;
      if (info.kind === 'namedMain') consider(key, info, rules.fanTable[key] ?? 0);
    }
    for (const key of MAHJONG_NAMED_FAN_KEYS) {
      const info = MAHJONG_FAN_INFO[key]!;
      if (info.kind === 'namedAddon' && key !== 'ziMo') {
        consider(key, info, rules.fanTable[key] ?? 0);
      }
    }
    for (const key of MAHJONG_OPTIONAL_FAN_KEYS) {
      const info = MAHJONG_FAN_INFO[key]!;
      if (info.kind === 'optionalMain' || info.kind === 'optionalAddon') {
        consider(key, info, rules.optionalFans[key] ?? 0);
      }
    }

    if ((rules.fanTable.pingHu ?? 0) === 0) {
      lines.push('· 平胡：表值为 0，但引擎仍按兜底 1 番处理。');
    }

    const disabled: string[] = [];
    for (const key of MAHJONG_NAMED_FAN_KEYS) {
      if (key === 'ziMo' || key === 'pingHu') continue;
      if ((rules.fanTable[key] ?? 0) === 0) disabled.push(labelOf(key));
    }
    for (const key of MAHJONG_OPTIONAL_FAN_KEYS) {
      if ((rules.optionalFans[key] ?? 0) === 0) disabled.push(labelOf(key));
    }
    if (disabled.length > 0) lines.push(`· 未启用：${disabled.join('、')}`);
    if (enabledCount === 0) {
      lines.push('· 未配置任何番型；平胡按兜底 1 番结算。');
    }
    if (reserved.length > 0) {
      lines.push(`· 预留未启用：${reserved.join('、')}（当前版本不会触发）`);
    }
  } else {
    let enabledCount = 0;
    for (const key of MAHJONG_ADDITIVE_FAN_KEYS) {
      const info = MAHJONG_FAN_INFO[key]!;
      const value = rules.additiveFanTable[key] ?? 0;
      if (value > 0) {
        enabledCount += 1;
        lines.push(...addonLine(key, info, value));
      }
    }
    if (enabledCount === 0) {
      lines.push('· 未配置任何加法番型，只按底分结算。');
    }
    lines.push(
      `· 各项相加后按封顶 ${rules.fanCap} 番（×${multiplierOf(rules.fanCap, rules)}）结算。`,
    );
    lines.push('· 加法口径不使用可选番。');
  }

  return ['【番型与倍率】', ...lines].join('\n');
}

function buildFlowSection(rules: MahjongRulesClientView): string {
  const lines = [
    `· 换三张：${rules.exchangeThreeEnabled ? `开（方向：${directionText(rules.exchangeDirection)}）` : '关'}`,
    '· 定缺：必选',
    `· 最后 4 张：${rules.lastFourForcedHu ? '能胡必胡' : '可过'}`,
    `· 过水：${passHuText(rules.passHuMode)}`,
    `· 直杠：${rules.directGangMode === 'contract' ? '仅点杠者付 2×底' : '家家有（点杠者 2×底 + 其余未胡每家 1×底）'}`,
    `· 杠分转移：${transferText(rules.gangTransfer)}`,
    `· 花猪：${huazhuText(rules.huazhuMode)}`,
    `· 查叫：${rules.chajiaoEnabled ? '开' : '关'}`,
    `· 自摸：${selfDrawText(rules)}`,
  ];
  return ['【流程设置】', ...lines].join('\n');
}

/**
 * 生成麻将规则介绍。
 *
 * `variant` 只替换**流程叙述段**（血战到底 ↔ 血流成河）：
 * - 有 `rules` 时，计分/番表段仍由后台配置驱动（`MAHJONG_FAN_INFO` 动态段），
 *   两变体共用（变体不改番表/封顶/自摸加成）；
 * - 无 `rules` 时回退对应变体的静态缺省文案。
 * - `variant` 缺省 = `xzdd` ⇒ 与旧行为逐字相同。
 */
export function buildMahjongRuleSummary(
  rules?: MahjongRulesClientView,
  variant: MahjongVariant = DEFAULT_MAHJONG_VARIANT,
  playerCount?: number,
): string {
  if (variant === 'sx') {
    if (!rules?.sx) return MAHJONG_SX_RULE_SUMMARY;
    const s = rules.sx;
    const lines = [
      '【山西麻将设置】',
      `· 报听：${s.tingMode === 'required' ? '必须报听（上架）' : '不强制报听'}`,
      `· 缺门：${s.lackMode === 'requireOne' ? '必须缺一门' : '不要求缺门'}`,
      `· 将牌：${s.jiangMode === 'twoFiveEight' ? '将牌限数牌 2/5/8' : '乱将'}`,
      `· 点炮胡：${s.allowDiscardWin ? '允许' : '仅自摸/抢杠'}`,
      `· 一炮多响：${s.allowMultiWin ? '开启' : '关闭（截胡）'}`,
      `· 抢杠：${s.allowRobKong ? '允许' : '关闭'}`,
      `· 包牌：${s.baopaiMode === 'notReadyPaysAll' ? '未报听点炮包三家' : '不包牌'}`,
      `· 庄家倍率：×${s.dealerMultiplier}`,
      `· 计分：${s.scoringMode === 'point' ? `扣点（自摸门槛 ${s.pointMinSelfDraw} / 点炮门槛 ${s.pointMinDiscardWin} / 自摸 ×${s.pointSelfDrawMultiplier}）` : '番数/倍数取最大牌型'}`,
      `· 流局留墩：${s.drawWallStacks} 墩（每杠多留 ${s.drawWallStacksPerGang} 墩）`,
      `· 流局杠分：${s.refundGangOnDraw ? '退还杠分' : '杠分照算'}`,
      `· 杠分底分倍数：明杠 ${s.gangScores.melded} / 补杠 ${s.gangScores.added} / 暗杠 ${s.gangScores.concealed}`,
      '· 牌型倍数',
      `- 平胡 ${s.fanTable.pingHu} / 碰碰胡 ${s.fanTable.pengPengHu} / 七对 ${s.fanTable.qiDui}`,
      `- 清一色 ${s.fanTable.qingYiSe} / 一条龙 ${s.fanTable.yiTiaoLong} / 十三幺 ${s.fanTable.shiSanYao}`,
    ];
    return [MAHJONG_SX_BASIC_SECTION, lines.join('\n'), MAHJONG_SX_TIMEOUT_SECTION].join('\n\n');
  }
  if (variant === 'tdh') {
    const twoPlayer = playerCount === 2;
    if (!rules?.tdh) {
      if (!twoPlayer) return MAHJONG_TDH_RULE_SUMMARY;
      const tp = DEFAULT_TDH_TWO_PLAYER_RULES;
      return [
        MAHJONG_TDH_RULE_SUMMARY,
        `【二人场】\n${tdhTwoPlayerLine(tp.maCount, tp.ghost.mode)}`,
      ].join('\n\n');
    }
    const t = rules.tdh;
    const tp = t.twoPlayer ?? DEFAULT_TDH_TWO_PLAYER_RULES;
    const lines = [
      '【推倒胡设置】',
      `· 吃牌：${t.allowChi ? '允许下家吃' : '不允许'}`,
      `· 点炮胡：${t.allowDiscardWin ? '允许' : '仅自摸/抢杠'}`,
      `· 一炮多响：${t.allowMultiWin ? '开启' : '关闭'}`,
      `· 抢杠：${t.allowRobKong ? '允许' : '关闭'}`,
      `· 流局：牌墙剩余 ≤ ${t.drawWallLeft} 张时黄庄`,
      `· 流局杠分：${t.refundGangOnDraw ? '退还杠分' : '杠分照算'}`,
      `· 杠分倍数：明杠 ${t.gangScores.melded} / 补杠 ${t.gangScores.added} / 暗杠 ${t.gangScores.concealed}`,
      '· 牌型倍数',
      `- 鸡胡 ${t.fanTable.jiHu} / 碰碰胡 ${t.fanTable.pengPengHu} / 七对 ${t.fanTable.qiDui}`,
      `- 清一色 ${t.fanTable.qingYiSe} / 十三幺 ${t.fanTable.shiSanYao}`,
      `· 附加倍率：自摸 ×${t.multipliers.selfDraw} · 杠上开花 ×${t.multipliers.winAfterKong} · 抢杠 ×${t.multipliers.robbingKong} · 门清 ×${t.multipliers.menQing}`,
      ...(twoPlayer ? [tdhTwoPlayerLine(tp.maCount, tp.ghost?.mode)] : []),
    ];
    return [
      MAHJONG_TDH_BASIC_SECTION,
      lines.join('\n'),
      MAHJONG_TIMEOUT_SECTION,
    ].join('\n\n');
  }
  if (variant === 'ermj') {
    if (!rules?.ermj) return MAHJONG_ERMJ_RULE_SUMMARY;
    const e = rules.ermj;
    const lines = [
      '【二人麻将设置】',
      `· 吃牌：${e.allowChi ? '允许（仅万）' : '不允许'}`,
      `· 点炮胡：${e.allowDiscardWin ? '允许' : '仅自摸/抢杠'}`,
      `· 抢杠：${e.allowRobKong ? '允许' : '关闭'}`,
      `· 起胡番：${e.minFanToHu > 0 ? `${e.minFanToHu} 番` : '无门槛'}`,
      `· 封顶：${e.fanCap > 0 ? `${e.fanCap} 番` : '无封顶'}`,
      `· 过水锁：${e.passHuLock ? '开启' : '关闭'}`,
      `· 留墩：${e.drawWallLeft > 0 ? `余 ${e.drawWallLeft} 张流局` : '摸空流局'}`,
      `· 杠分：${e.gangPayEnabled ? `直杠 ${e.gangScores.melded} / 补杠 ${e.gangScores.added} / 暗杠 ${e.gangScores.concealed}` : '不设即时杠分（杠作番种）'}`,
      ...(e.gangPayEnabled
        ? [`· 流局杠分：${e.refundGangOnDraw ? '退杠分' : '杠分照算'}`]
        : []),
    ];
    return [MAHJONG_ERMJ_BASIC_SECTION, lines.join('\n'), MAHJONG_ERMJ_TIMEOUT_SECTION].join('\n\n');
  }
  if (isHongzhongVariant(variant)) {
    const xlchHz = isXlchFlow(variant);
    if (!rules) return xlchHz ? MAHJONG_XLCH_HZ_RULE_SUMMARY : MAHJONG_XZDD_HZ_RULE_SUMMARY;
    return [
      MAHJONG_HZ_BASIC_SECTION,
      xlchHz ? MAHJONG_XLCH_FLOW_SECTION : MAHJONG_XZDD_FLOW_SECTION,
      MAHJONG_GANG_SECTION,
      buildScoringSection(rules),
      buildFlowSection(rules),
      buildHzSettingsSection(rules),
      MAHJONG_TIMEOUT_SECTION,
    ].join('\n\n');
  }
  const xlch = isXlchFlow(variant);
  if (!rules) return xlch ? MAHJONG_XLCH_RULE_SUMMARY : MAHJONG_RULE_SUMMARY;
  return [
    xlch ? MAHJONG_XLCH_BASE_SUMMARY : MAHJONG_BASE_SUMMARY,
    buildScoringSection(rules),
    buildFlowSection(rules),
    MAHJONG_TIMEOUT_SECTION,
  ].join('\n\n');
}

function compactSelfDrawText(mode: MahjongRulesClientView['selfDrawMode']): string {
  switch (mode) {
    case 'addFan':
      return '自摸加番';
    case 'none':
      return '自摸无加成';
    default:
      return '自摸加底';
  }
}

/**
 * v21 顶栏单行规则摘要（唯一真源；客户端不得自拼第二份文案）。
 * 形如：`封顶 6 番 · 换三张 · 自摸加底 · 点杠花(放炮) · 命名番表`。
 * `variant` 仅保持与完整摘要一致的调用形状；单行摘要不区分血战/血流流程差异。
 */
export function buildMahjongRuleSummaryCompact(
  rules?: MahjongRulesClientView,
  variant: MahjongVariant = DEFAULT_MAHJONG_VARIANT,
  playerCount?: number,
): string {
  if (variant === 'sx') {
    const s = rules?.sx ?? DEFAULT_SX_RULES;
    return [
      '山西麻将',
      '136 张',
      '不能吃',
      s.tingMode === 'required' ? '必须报听' : '不报听',
      s.lackMode === 'requireOne' ? '缺一门' : '不缺门',
      s.jiangMode === 'twoFiveEight' ? '2-5-8将' : '乱将',
      s.scoringMode === 'point' ? '扣点' : '倍数',
    ].join(' · ');
  }
  if (variant === 'tdh') {
    const t = rules?.tdh;
    const twoPlayer = playerCount === 2;
    const tp = t?.twoPlayer ?? DEFAULT_TDH_TWO_PLAYER_RULES;
    return [
      '广东推倒胡',
      twoPlayer ? `二人场 · 买马 ${tp.maCount} 张 · 鬼牌 ${tdhGhostLabel(tp.ghost?.mode)}` : '136 张',
      t?.allowChi ? '可吃' : '不能吃',
      t?.allowDiscardWin ? '可点炮' : '只自摸/抢杠',
      '倍数表',
    ].join(' · ');
  }
  if (variant === 'ermj') {
    const e = rules?.ermj ?? DEFAULT_ERMJ_RULES_CONFIG;
    return [
      '二人麻将',
      '64 张',
      e.allowChi ? '可吃' : '不能吃',
      e.allowDiscardWin ? '可点炮' : '只自摸/抢杠',
      e.fanCap > 0 ? `封顶 ${e.fanCap} 番` : '无封顶',
      '52 番种',
    ].join(' · ');
  }
  if (isHongzhongVariant(variant)) {
    const view = rules ?? mahjongRulesClientView(DEFAULT_CHENGDU_HZ_RULES);
    return [
      '112 张',
      '带红中',
      '万能癞子',
      `封顶 ${view.fanCap} 番`,
      view.exchangeThreeEnabled ? '换三张' : '不换三张',
      compactSelfDrawText(view.selfDrawMode),
      view.scoringPolicy === 'named' ? '命名番表' : '加法番表',
    ].join(' · ');
  }
  const view = rules ?? mahjongRulesClientView(DEFAULT_CHENGDU_RULES);
  return [
    `封顶 ${view.fanCap} 番`,
    view.exchangeThreeEnabled ? '换三张' : '不换三张',
    compactSelfDrawText(view.selfDrawMode),
    view.directGangMode === 'contract' ? '点杠花(放炮)' : '点杠花(家家有)',
    view.scoringPolicy === 'named' ? '命名番表' : '加法番表',
  ].join(' · ');
}
