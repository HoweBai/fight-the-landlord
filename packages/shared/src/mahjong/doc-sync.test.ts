import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MAHJONG_FAN_INFO, MAHJONG_RULE_SUMMARY, MAHJONG_SX_RULE_SUMMARY, MAHJONG_TDH_RULE_SUMMARY, DEFAULT_SHANXI_RULES } from '@fight-the-landlord/protocol';
import { DEFAULT_CHENGDU_RULES, DEFAULT_SBR_RULES, DEFAULT_TUIDAOHU_RULES } from './rules';
import { DEFAULT_TDH_RULES, DEFAULT_SX_RULES } from '@fight-the-landlord/protocol';

const doc = readFileSync(join(__dirname, '../../../../docs/games/mahjong.md'), 'utf8');
const tdhDoc = readFileSync(join(__dirname, '../../../../docs/games/guangdong-tuidaohu.md'), 'utf8');
const sxDoc = readFileSync(join(__dirname, '../../../../docs/games/shanxi-mahjong.md'), 'utf8');
const ermjDoc = readFileSync(join(__dirname, '../../../../docs/games/ermj.md'), 'utf8');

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
    expect(doc).toContain('默认 0 关闭');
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

  it('§8 记录七变体完整平行键面：每变体 11 键 + 域总闸，旧 12 键缺席', () => {
    const section = extractSection('## 8.');
    expect(section, '文档缺 §8 配置键章节').not.toBe('');
    expect(section, '§8 应写明全平台 222 键').toContain('222');
    expect(section).toContain('七变体');

    // 保留域总闸（两变体共用）。
    expect(section, '缺域总闸键').toContain('`game.mahjong.enabled`');
    expect(section, '总闸应说明为域总闸').toContain('域总闸');

    // 每变体 10 个 game.mahjong.<v>.* 键 + 档位表；不得再写旧共用键。
    for (const suffix of [
      'enabled',
      'freeRoomEnabled',
      'goldRoomEnabled',
      'friendRoomEnabled',
      'freeBotFillEnabled',
      'goldBotFillEnabled',
      'entryMultiplier',
      'rakePercent',
      'sbrGoldEnabled',
      'rules',
    ]) {
      expect(section, `缺每变体键 ${suffix}`).toContain(`game.mahjong.<v>.${suffix}`);
    }
    expect(section, '缺每变体档位表键').toContain('game.levels.mahjong.<v>');

    // 默认值锚定表格单元格（xzdd 开 / xlch/tdh/sx 暗）；描述文字里的 true/false 不能顶替默认格。
    expect(section, '变体开关默认应为七格 `true` | `false` ×6').toMatch(
      /\|\s*`game\.mahjong\.<v>\.enabled`\s*\|\s*`true`\s*\|\s*`false`\s*\|\s*`false`\s*\|\s*`false`\s*\|\s*`false`\s*\|\s*`false`\s*\|\s*`false`\s*\|/,
    );

    // 变体由房间/匹配维度决定，不在 rules 内。
    expect(section).toContain('不在 `game.mahjong.<v>.rules` 内');

    // 旧 12 键不得作为现行键出现（11 个逐字缺席）。
    for (const old of [
      'game.mahjong.freeRoomEnabled',
      'game.mahjong.goldRoomEnabled',
      'game.mahjong.friendRoomEnabled',
      'game.mahjong.freeBotFillEnabled',
      'game.mahjong.goldBotFillEnabled',
      'game.mahjong.entryMultiplier',
      'game.mahjong.rakePercent',
      'game.mahjong.sbrGoldEnabled',
      'game.mahjong.rules',
      'game.mahjong.xlchEnabled',
      'game.mahjong.xlchEntryMultiplier',
    ]) {
      expect(section, `旧共用键不得作为现行键出现：${old}`).not.toContain(old);
    }
    // `game.levels.mahjong` 只允许以 `game.levels.mahjong.<v>` 形态出现。
    expect(section).not.toMatch(/game\.levels\.mahjong(?!\.<v>)/);
  });
  it('§8 写明换三张大厅选项配置键（成都四变体）', () => {
    const section = extractSection('## 8.');
    expect(section).toContain('exchangeThreeSelectable');
    expect(section).toContain('换三张模式');
    expect(section).toContain('玩家可选（默认关）');
    expect(section).toContain('玩家可选（默认开）');
    expect(section).toContain('换三张大厅选项');
  });
  it('§8 麻将按变体风控阈值锚点：7×2 变体键、回退链与麻将域 103 键', () => {
    const section = extractSection('## 8.');
    expect(section).toContain('game.mahjong.risk.<v>.winRateThreshold');
    expect(section).toContain('`minGames` 七变体各两键');
    expect(section).toContain('七变体各两键');
    expect(section).toContain('回退链：变体键 → 对应人数键 → 全局麻将键 → 斗地主键 → 默认');
    expect(section).toContain('麻将域 103 键');
    expect(section).toContain('222');
  });
  it('§8 后台编辑说明麻将总览唯一总闸与大厅可见条件', () => {
    const section = extractSection('## 8.');
    expect(section, '文档缺 §8 配置键章节').not.toBe('');
    expect(section).toContain('麻将总览');
    expect(section).toContain('唯一');
    expect(section).toContain('大厅可见条件');
    expect(section).toContain('总闸开 && 变体开关开 && 至少一个场次开 && 档位表非空');
    expect(section).not.toContain('（组头 = 域总闸）');
  });
  it('tdh：136 张/默认广东口径/轻开关锁定文档', () => {
    expect(DEFAULT_TUIDAOHU_RULES.preset).toBe('tuidaohu');
    expect(DEFAULT_TUIDAOHU_RULES.tdh).toEqual(DEFAULT_TDH_RULES);
    expect(DEFAULT_TDH_RULES.allowChi).toBe(false);
    expect(DEFAULT_TDH_RULES.allowDiscardWin).toBe(false);
    expect(DEFAULT_TDH_RULES.allowRobKong).toBe(true);
    expect(DEFAULT_TDH_RULES.drawWallLeft).toBe(10);
    expect(DEFAULT_TDH_RULES.refundGangOnDraw).toBe(false);
    expect(DEFAULT_TDH_RULES.gangScores).toEqual({ melded: 3, added: 1, concealed: 2 });
    expect(DEFAULT_TDH_RULES.fanTable.jiHu).toBe(1);
    expect(DEFAULT_TDH_RULES.fanTable.shiSanYao).toBe(10);
    for (const keyword of ['136 张', '不能吃', '抢补杠胡', '包三家', '黄庄', '首版不做']) {
      expect(tdhDoc, keyword).toContain(keyword);
    }
    expect(DEFAULT_TDH_RULES.twoPlayer.drawWallLeft).toBe(4);
    expect(DEFAULT_TDH_RULES.twoPlayer.refundGangOnDraw).toBe(true);
    expect(DEFAULT_TDH_RULES.twoPlayer.maCount).toBe(4);
    expect(DEFAULT_TDH_RULES.twoPlayer.ghost.mode).toBe('flowers');
    for (const keyword of ['二人场', '梅兰竹菊', '翻马', '无鬼加倍', '满鬼', '买马']) {
      expect(tdhDoc, keyword).toContain(keyword);
    }
    expect(MAHJONG_TDH_RULE_SUMMARY).toContain('136 张');
    expect(MAHJONG_TDH_RULE_SUMMARY).toContain('广东推倒胡');
    expect(MAHJONG_TDH_RULE_SUMMARY).toContain('底分 × 牌型最大倍数');
  });

  it('sx：136 张/中性默认/报听缺门扣点/7 墩锁定文档', () => {
    expect(DEFAULT_SHANXI_RULES.preset).toBe('shanxi');
    expect(DEFAULT_SHANXI_RULES.sx).toEqual(DEFAULT_SX_RULES);
    expect(DEFAULT_SX_RULES.tingMode).toBe('none');
    expect(DEFAULT_SX_RULES.lackMode).toBe('none');
    expect(DEFAULT_SX_RULES.jiangMode).toBe('any');
    expect(DEFAULT_SX_RULES.allowDiscardWin).toBe(true);
    expect(DEFAULT_SX_RULES.allowMultiWin).toBe(false);
    expect(DEFAULT_SX_RULES.allowRobKong).toBe(true);
    expect(DEFAULT_SX_RULES.scoringMode).toBe('fan');
    expect(DEFAULT_SX_RULES.baopaiMode).toBe('none');
    expect(DEFAULT_SX_RULES.drawWallStacks).toBe(7);
    expect(DEFAULT_SX_RULES.drawWallStacksPerGang).toBe(1);
    expect(DEFAULT_SX_RULES.gangScores).toEqual({ melded: 1, added: 1, concealed: 2 });
    expect(DEFAULT_SX_RULES.fanTable.pingHu).toBe(1);
    expect(DEFAULT_SX_RULES.fanTable.shiSanYao).toBe(8);
    for (const keyword of [
      '136 张', '不能吃', '报听', '缺门', '扣点', '流局', '首版不做',
      '包三家', '报听 / 上架', '将牌', '杠分',
    ]) {
      expect(sxDoc, keyword).toContain(keyword);
    }
    expect(sxDoc).toContain('7 墩');
    expect(MAHJONG_SX_RULE_SUMMARY).toContain('136 张');
    expect(MAHJONG_SX_RULE_SUMMARY).toContain('山西麻将');
    expect(MAHJONG_SX_RULE_SUMMARY).toContain('不能吃');
  });
});


describe('红中变体 S1 文档锚点', () => {
  it('§8 写明七变体/222/chengdu_hz 与红中两节点', () => {
    const section = extractSection('## 8.');
    expect(section).toContain('七变体');
    expect(section).toContain('222');
    expect(section).toContain('chengdu_hz');
    expect(section).toContain('红中血战到底');
    expect(section).toContain('红中血流成河');
    expect(section).toContain('xzdd_hz_off');
    expect(section).toContain('xlch_hz_off');
  });

  it('§8 后台编辑：红中为分组表单、固定 chengdu_hz、依赖校验；旧 JSON 表述已移除', () => {
    const section = extractSection('## 8.');
    expect(section).toContain('红中两变体');
    expect(section).toContain('分组表单');
    expect(section).toContain("固定 `preset='chengdu_hz'`");
    expect(section).toContain('parseHzRules');
    expect(section).toContain('无预设下拉');
    expect(section).toContain('缺字段/坏形状按默认展示并在保存时补齐');
    expect(section).toContain('移除这些未知字段并保存');
    expect(section).toContain('均使用分组结构化表单');
    expect(section).toContain('规则卡内再按子页签分区');
    expect(section).not.toContain('红中两变体规则以 JSON 原值编辑');
    expect(section).not.toContain('红中保存须保留');
  });
});

describe('红中变体 S2 文档锚点', () => {
  it('§8 写明 S2 引擎完成口径、默认配置语义、112/60 与暗上线提示', () => {
    const section = extractSection('## 8.');
    expect(section).toContain('S2');
    expect(section).toContain('癞子分解');
    expect(section).toContain('wildcardRoot');
    expect(section).toContain('wildcardLongQiDui');
    expect(section).toContain('goldenWaitMode');
    expect(section).toContain('默认无根');
    expect(section).toContain('无龙七对');
    expect(section).toContain('natural');
    expect(section).toContain('112 张');
    expect(section).toContain('60 牌墙');
    expect(section).toContain('tingIncludesRedDragon');
    expect(section).toContain('开启须按发布顺序');
    expect(section).not.toMatch(/完成前禁止开启/);
    expect(section).not.toContain('S6–S7');
    expect(section).not.toContain('S5–S7');
    expect(section).not.toContain('S1 读侧/运行期硬闸');
    expect(section).not.toContain('红中癞子胡牌与全部配置分支在后续切片实现');
  });

  it('§8 写明 S3 红中交互完成口径（旧文不存在的锚点）', () => {
    const section = extractSection('## 8.');
    expect(section).toContain('S3 已完成红中交互');
    expect(section).toContain('已胡摸红中');
    expect(section).toContain('tileType=31');
    expect(section).toContain('抢杠红中仅受');
    expect(section).toContain('不挂 `gangShootSeq`');
    expect(section).toContain('开启须按发布顺序');
    expect(section).not.toMatch(/完成前禁止开启/);
    expect(section).not.toContain('S6–S7');
    expect(section).not.toContain('S5–S7');
  });

  it('§8 写明 S4 useInClaims 完成口径（旧文不存在的锚点）', () => {
    const section = extractSection('## 8.');
    expect(section).toContain('S4 已完成');
    expect(section).toContain('effectiveType');
    expect(section).toContain('wildcardCount');
    expect(section).toContain('claimedTile');
    expect(section).toContain('effectiveMeldType');
    expect(section).toContain('开启须按发布顺序');
    expect(section).not.toMatch(/完成前禁止开启/);
    expect(section).not.toContain('S6–S7');
    expect(section).not.toContain('S5–S7');
  });

  it('§8 写明 S5 红中字牌副露完成口径（旧文不存在的锚点）', () => {
    const section = extractSection('## 8.');
    expect(section).toContain('S5 已完成');
    expect(section).toContain('红中字牌暗杠');
    expect(section).toContain('红中字牌碰');
    expect(section).toContain('开启须按发布顺序');
    expect(section).not.toMatch(/完成前禁止开启/);
    expect(section).not.toContain('S6–S7');
  });

  it('§8 写明 S6 换三张红中完成口径（旧文不存在的锚点）', () => {
    const section = extractSection('## 8.');
    expect(section).toContain('S6 已完成');
    expect(section).toContain('exchangeable');
    expect(section).toContain('isValidMahjongExchangePick');
    expect(section).toContain('validateExchangePick');
    expect(section).toContain('exchangeHands');
    expect(section).toContain('协议层不再校验同花色');
    expect(section).toContain('开启须按发布顺序');
    expect(section).not.toMatch(/完成前禁止开启/);
    expect(section).not.toContain('S6–S7');
  });

  it('§3B 写明红中变体完整规则与 S7 收口口径（旧文不存在的锚点）', () => {
    const section = extractSection('## 3B.');
    expect(section, '缺少 §3B 红中变体章节').not.toBe('');
    expect(section).toContain('112 张');
    expect(section).toContain('60 牌墙');
    expect(section).toContain('红中相关');
    expect(section).toContain('癞子相关');
    expect(section).toContain('番型相关');
    expect(section).toContain('其余规则');
    expect(section).toContain('默认无根');
    expect(section).toContain('无龙七对');
    expect(section).toContain('natural');
    expect(section).toContain('effectiveType');
    expect(section).toContain('wildcardCount');
    expect(section).toContain('exchangeable=false');
    expect(section).toContain('S7 已完成');
    expect(section).toContain('开启须按发布顺序');
    expect(section).not.toMatch(/完成前禁止开启/);
    const s8 = extractSection('## 8.');
    expect(s8).toContain('S7 已完成');
    expect(s8).not.toMatch(/完成前禁止开启/);
  });
});

describe('ermj 文档锚点', () => {
  it('用牌/52 番种/海底/过水锁/即时杠分/配置/不做锁定', () => {
    for (const keyword of [
      '64 张', '52 番种', '海底捞月', '过水锁', '即时杠分', 'drawWallLeft',
      'allowDiscardWin', 'allowRobKong', 'allowChi', 'minFanToHu', 'fanCap',
      'passHuLock', 'gangPayEnabled', 'refundGangOnDraw', 'ermj',
      '首版不做', '一色双龙会', '九莲宝灯', '连七对',
    ]) {
      expect(ermjDoc, keyword).toContain(keyword);
    }
  });
});
