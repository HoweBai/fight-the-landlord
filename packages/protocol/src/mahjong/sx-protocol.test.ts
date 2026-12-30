import { describe, expect, it } from 'vitest';
import { validateClientMessage, validateOutbound, ProtocolError } from '../validate';
import { CONFIG_KEYS, parseConfigValue, type ClientGameConfig } from '../config';
import {
  DEFAULT_SHANXI_RULES,
  DEFAULT_SHANXI_RULES_INPUT,
  DEFAULT_SX_RULES,
  MAHJONG_SX_FAN_KEYS,
  MAHJONG_VARIANTS,
  MAHJONG_VARIANT_LABELS,
  assertMahjongRulesVariant,
  mahjongRulesClientView,
  mahjongRulesPreset,
  mergeSxRules,
  parseMahjongRules,
  parseMahjongRulesSnapshot,
  parseSxRoomOverrides,
  parseSxRules,
  toSxRulesInput,
  type MahjongPlayerView,
  type MahjongRulesConfig,
} from './index';
import { buildMahjongRuleSummary, buildMahjongRuleSummaryCompact, MAHJONG_SX_RULE_SUMMARY } from './rule-summary';
import { isMahjongVariant } from './variant';
import { parseMahjongVariant } from './types';

const wire = (payload: unknown) => ({
  reqId: 'r-sx',
  baseVersion: 0,
  timestamp: Date.now(),
  payload,
});

describe('sx 变体与规则对象', () => {
  it('MAHJONG_VARIANTS 四值/标签/parse/isMahjongVariant', () => {
    expect(MAHJONG_VARIANTS).toEqual(['xzdd', 'xlch', 'xzdd_hz', 'xlch_hz', 'tdh', 'sx', 'ermj']);
    expect(MAHJONG_VARIANT_LABELS.sx).toBe('山西麻将');
    expect(isMahjongVariant('sx')).toBe(true);
    expect(parseMahjongVariant('sx', 'v')).toBe('sx');
    expect(parseMahjongVariant(undefined, 'v')).toBe('xzdd');
    expect(() => parseMahjongVariant('bogus', 'v')).toThrow(ProtocolError);
  });

  it('默认规则（中性通用）与 4 键输入/完整 preset 形状', () => {
    expect(DEFAULT_SX_RULES).toMatchObject({
      tingMode: 'none',
      lackMode: 'none',
      jiangMode: 'any',
      allowDiscardWin: true,
      allowMultiWin: false,
      allowRobKong: true,
      scoringMode: 'fan',
      baopaiMode: 'none',
      refundGangOnDraw: false,
      drawWallStacks: 7,
      drawWallStacksPerGang: 1,
      dealerMultiplier: 1,
      gangScores: { melded: 1, added: 1, concealed: 2 },
      multipliers: { selfDraw: 2, winAfterKong: 2, robbingKong: 2, haiDi: 2 },
      pointMinSelfDraw: 3,
      pointMinDiscardWin: 6,
      pointSelfDrawMultiplier: 2,
    });
    expect(DEFAULT_SX_RULES.fanTable).toEqual({
      pingHu: 1, pengPengHu: 2, qiDui: 2, qingYiSe: 4, haoHuaQiDui: 4,
      yiTiaoLong: 4, qingLong: 8, ziYiSe: 8, shiSanYao: 8,
    });
    const parsed = parseMahjongRules({ preset: 'shanxi' });
    expect(parsed).toEqual(JSON.parse(JSON.stringify(DEFAULT_SHANXI_RULES)));
    expect(parsed.preset).toBe('shanxi');
    expect(parsed.sx).toEqual(DEFAULT_SX_RULES);
    expect(parsed.lastFourForcedHu).toBe(false);
    expect(parsed.exchangeThreeEnabled).toBe(false);
    expect(parsed.huazhuMode).toBe('off');
    expect(parsed.chajiaoEnabled).toBe(false);
    expect(parsed.exchangeThreeEnabled).toBe(false);
    expect(mahjongRulesPreset('shanxi')).toEqual(parsed);
    expect(DEFAULT_SHANXI_RULES_INPUT).toEqual({
      preset: 'shanxi', rulesVersion: 1, claimWindowMs: 5000, sx: DEFAULT_SX_RULES,
    });
    const snap = parseMahjongRulesSnapshot(DEFAULT_SHANXI_RULES_INPUT);
    expect(snap.claimWindowMs).toBe(5000);
    expect(snap.sx).toEqual(DEFAULT_SX_RULES);
    expect(parseMahjongRulesSnapshot(parsed)).toEqual(parsed);
    expect(() => parseMahjongRulesSnapshot({ preset: 'shanxi', sx: null })).toThrow(ProtocolError);
    expect(toSxRulesInput(parsed)).toEqual(DEFAULT_SHANXI_RULES_INPUT);
  });

  it('parseSxRules：字段边界与互斥；fanTable 0..64；未知键/类型/越界拒绝', () => {
    const ok = parseMahjongRules({
      preset: 'shanxi',
      claimWindowMs: 8000,
      sx: {
        tingMode: 'required',
        lackMode: 'requireOne',
        jiangMode: 'twoFiveEight',
        scoringMode: 'point',
        baopaiMode: 'notReadyPaysAll',
        drawWallStacks: 13,
        drawWallStacksPerGang: 0,
        dealerMultiplier: 10,
        gangScores: { melded: 0, added: 10, concealed: 2 },
        multipliers: { selfDraw: 1, haiDi: 10 },
        pointMinSelfDraw: 1,
        pointMinDiscardWin: 10,
        pointSelfDrawMultiplier: 10,
        fanTable: { pingHu: 64, shiSanYao: 0 },
      },
    });
    expect(ok.claimWindowMs).toBe(8000);
    expect(ok.sx).toMatchObject({
      tingMode: 'required', lackMode: 'requireOne', jiangMode: 'twoFiveEight',
      scoringMode: 'point', baopaiMode: 'notReadyPaysAll',
      drawWallStacks: 13, drawWallStacksPerGang: 0, dealerMultiplier: 10,
      gangScores: { melded: 0, added: 10, concealed: 2 },
      multipliers: { selfDraw: 1, winAfterKong: 2, robbingKong: 2, haiDi: 10 },
      pointMinSelfDraw: 1, pointMinDiscardWin: 10, pointSelfDrawMultiplier: 10,
      fanTable: { ...DEFAULT_SX_RULES.fanTable, pingHu: 64, shiSanYao: 0 },
    });
    for (const bad of [
      { sx: { unknown: true } },
      { sx: { tingMode: 'yes' } },
      { sx: { jiangMode: 'two' } },
      { sx: { allowDiscardWin: 1 } },
      { sx: { drawWallStacks: 0 } },
      { sx: { drawWallStacks: 14 } },
      { sx: { drawWallStacksPerGang: 5 } },
      { sx: { dealerMultiplier: 0 } },
      { sx: { gangScores: { melded: 11 } } },
      { sx: { multipliers: { selfDraw: 0 } } },
      { sx: { pointMinSelfDraw: 0 } },
      { sx: { pointMinDiscardWin: 11 } },
      { sx: { fanTable: { pingHu: 65 } } },
      { sx: { fanTable: { nope: 1 } } },
      // 互斥：包牌要求必须报听
      { sx: { baopaiMode: 'notReadyPaysAll' } },
      { unknownKey: 1 },
      { sx: 'x' },
      { sx: null },
      { preset: 'tuidaohu', sx: DEFAULT_SX_RULES },
    ]) {
      expect(
        () => parseMahjongRules({ preset: 'shanxi', ...bad }),
        JSON.stringify(bad),
      ).toThrow(ProtocolError);
    }
    expect(MAHJONG_SX_FAN_KEYS).toContain('qingLong');
    expect(parseSxRules({ fanTable: { pingHu: 64 } }).fanTable.pingHu).toBe(64);
  });

  it('parseSxRoomOverrides/mergeSxRules：白名单拒绝新增字段，嵌套合并', () => {
    expect(parseSxRoomOverrides(undefined)).toEqual({});
    expect(parseSxRoomOverrides({ tingMode: 'required', baopaiMode: 'notReadyPaysAll' })).toEqual({
      tingMode: 'required', baopaiMode: 'notReadyPaysAll',
    });
    expect(parseSxRoomOverrides({ gangScores: { melded: 5 }, multipliers: { haiDi: 3 } })).toEqual({
      gangScores: { melded: 5 }, multipliers: { haiDi: 3 },
    });
    expect(parseSxRoomOverrides({ tingMode: 'required', lackMode: undefined })).toEqual({
      tingMode: 'required',
    });
    for (const bad of [
      null,
      'x',
      [],
      { fanTable: { pingHu: 2 } },
      { preset: 'shanxi' },
      { claimWindowMs: 8000 },
      { rulesVersion: 2 },
      { unknown: 1 },
      { gangScores: { foo: 1 } },
      { gangScores: { melded: 11 } },
      { multipliers: { selfDraw: 0 } },
    ]) {
      expect(() => parseSxRoomOverrides(bad), JSON.stringify(bad)).toThrow(ProtocolError);
    }
    const merged = mergeSxRules(DEFAULT_SHANXI_RULES, {
      tingMode: 'required',
      baopaiMode: 'notReadyPaysAll',
      gangScores: { melded: 5 },
      multipliers: { haiDi: 3 },
    });
    expect(merged.sx).toMatchObject({
      tingMode: 'required',
      baopaiMode: 'notReadyPaysAll',
      gangScores: { melded: 5, added: 1, concealed: 2 },
      multipliers: { selfDraw: 2, winAfterKong: 2, robbingKong: 2, haiDi: 3 },
    });
    expect(merged.sx!.fanTable).toEqual(DEFAULT_SX_RULES.fanTable);
    // 互斥冲突在合并后拒绝
    expect(() =>
      mergeSxRules(DEFAULT_SHANXI_RULES, { tingMode: 'none' }),
    ).not.toThrow();
    expect(() =>
      mergeSxRules({ ...DEFAULT_SHANXI_RULES, sx: { ...DEFAULT_SX_RULES, baopaiMode: 'notReadyPaysAll', tingMode: 'required' } }, { tingMode: 'none' }),
    ).toThrow(ProtocolError);
    expect(() => mergeSxRules(DEFAULT_CHENGDU_PLACEHOLDER, {})).toThrow(ProtocolError);
  });

  it('assertMahjongRulesVariant：sx 必须 shanxi，非 sx 不得 shanxi', () => {
    const sx = parseMahjongRules({ preset: 'shanxi' });
    expect(() => assertMahjongRulesVariant('sx', sx)).not.toThrow();
    expect(() => assertMahjongRulesVariant('xzdd', sx)).toThrow(ProtocolError);
    expect(() => assertMahjongRulesVariant('sx', parseMahjongRules({ preset: 'chengdu' }))).toThrow(
      ProtocolError,
    );
  });

  it('config：sx 11 键、176 总数、parseConfigValue 路由/错 preset 拒绝/返回完整规则', () => {
    for (const suffix of [
      'enabled', 'freeRoomEnabled', 'goldRoomEnabled', 'friendRoomEnabled',
      'freeBotFillEnabled', 'goldBotFillEnabled', 'entryMultiplier', 'rakePercent',
      'sbrGoldEnabled', 'rules',
    ]) {
      expect(CONFIG_KEYS).toContain(`game.mahjong.sx.${suffix}`);
    }
    expect(CONFIG_KEYS).toContain('game.levels.mahjong.sx');
    expect(CONFIG_KEYS).toHaveLength(198);
    const parsed = parseConfigValue('game.mahjong.sx.rules', DEFAULT_SHANXI_RULES_INPUT) as MahjongRulesConfig;
    expect(parsed.preset).toBe('shanxi');
    expect(parsed.sx).toEqual(DEFAULT_SX_RULES);
    expect(parsed.claimWindowMs).toBe(5000);
    expect(() =>
      parseConfigValue('game.mahjong.sx.rules', { preset: 'chengdu' }),
    ).toThrow(ProtocolError);
    expect(parseConfigValue('game.mahjong.sx.rules', { preset: 'shanxi', claimWindowMs: 9000 })).toMatchObject({
      claimWindowMs: 9000, preset: 'shanxi',
    });
    expect(
      parseConfigValue('game.levels.mahjong.sx', [
        { name: 'A', baseScore: 15, entryFeePercent: 0 },
      ]),
    ).toEqual([{ name: 'A', baseScore: 15, entryFeePercent: 0 }]);
    // ClientGameConfig.variants 类型含 sx（类型层由 vue-tsc/tsc 检查；运行时形状断言见下）
    const variantField: NonNullable<ClientGameConfig['variants']> extends { sx?: unknown } ? true : false = true;
    expect(variantField).toBe(true);
  });
});

const DEFAULT_CHENGDU_PLACEHOLDER = parseMahjongRules({ preset: 'chengdu' });

describe('sx 客户端视图/规则摘要/协议校验', () => {
  it('mahjongRulesClientView 输出 sx 深拷贝且保留旧字段', () => {
    const rules = parseMahjongRules({ preset: 'shanxi', sx: { tingMode: 'required' } });
    const view = mahjongRulesClientView(rules);
    expect(view.sx?.tingMode).toBe('required');
    expect(view.scoringPolicy).toBe('named');
    expect(view.fanTable).toEqual({});
    expect(view.sx).not.toBe(rules.sx);
    expect(view.sx!.gangScores).not.toBe(rules.sx!.gangScores);
  });

  it('规则摘要静态/动态/compact', () => {
    expect(MAHJONG_SX_RULE_SUMMARY).toContain('山西麻将');
    expect(MAHJONG_SX_RULE_SUMMARY).toContain('136 张');
    expect(MAHJONG_SX_RULE_SUMMARY).toContain('不能吃');
    expect(MAHJONG_SX_RULE_SUMMARY).toContain('报听');
    const rules = parseMahjongRules({
      preset: 'shanxi',
      sx: {
        tingMode: 'required',
        lackMode: 'requireOne',
        jiangMode: 'twoFiveEight',
        scoringMode: 'point',
        baopaiMode: 'notReadyPaysAll',
        dealerMultiplier: 2,
      },
    });
    const view = mahjongRulesClientView(rules);
    const full = buildMahjongRuleSummary(view, 'sx');
    expect(full).toContain('山西麻将');
    expect(full).toContain('必须报听');
    expect(full).toContain('缺一门');
    expect(full).toContain('2/5/8');
    expect(full).toContain('扣点');
    expect(full).toContain('未报听点炮包三家');
    expect(full).toContain('庄家倍率：×2');
    const compact = buildMahjongRuleSummaryCompact(view, 'sx');
    expect(compact).toBe('山西麻将 · 136 张 · 不能吃 · 必须报听 · 缺一门 · 2-5-8将 · 扣点');
    expect(buildMahjongRuleSummaryCompact(undefined, 'sx')).toBe(
      '山西麻将 · 136 张 · 不能吃 · 不报听 · 不缺门 · 乱将 · 倍数',
    );
  });

  it('declareTing 动作/声明视图字段出站校验', () => {
    expect(() =>
      validateClientMessage(
        'game.play',
        wire({ mahjong: { type: 'declareTing', tile: { s: 3, r: 1 } } }),
      ),
    ).not.toThrow();
    expect(() =>
      validateClientMessage('game.play', wire({ mahjong: { type: 'declareTing' } })),
    ).toThrow(ProtocolError);
    expect(() =>
      validateClientMessage(
        'game.play',
        wire({ mahjong: { type: 'declareTing', tile: { s: 9, r: 1 } } }),
      ),
    ).toThrow(ProtocolError);

    const view = sxView({
      declaredTing: [true, false, false, false],
      declareTingTiles: [{ s: 3, r: 1 }],
    });
    expect(() =>
      validateOutbound({ type: 'game.state_update', version: 1, payload: view }),
    ).not.toThrow();
    expect(() =>
      validateOutbound({
        type: 'game.state_update',
        version: 1,
        payload: sxView({ declaredTing: [true, false] as unknown as boolean[] }),
      }),
    ).toThrow(ProtocolError);
    expect(() =>
      validateOutbound({
        type: 'game.state_update',
        version: 1,
        payload: sxView({ declareTingTiles: [{ s: 3, r: 5 }] }),
      }),
    ).toThrow(ProtocolError);

    const settlement = {
      roomCode: 'R',
      gameType: 'mahjong',
      playerCount: 4,
      baseScore: 10,
      variant: 'sx',
      winnerSeats: [0],
      scoreChanges: [
        { seat: 0, delta: 30 },
        { seat: 1, delta: -10 },
        { seat: 2, delta: -10 },
        { seat: 3, delta: -10 },
      ],
      fanDetails: [],
      events: [],
      burn: [],
      rakeTotal: 0,
      chajiao: [],
      liuju: false,
      huazhuSeats: [],
      endReason: 'win',
      writtenOff: [],
      revealedHands: [{ seat: 0, tiles: [{ s: 3, r: 1 }], huTile: { s: 3, r: 1 } }],
      rulesPreset: 'shanxi',
    };
    expect(() =>
      validateOutbound({ type: 'game.settlement', version: 1, payload: settlement }),
    ).not.toThrow();
  });
});

function sxView(over: Partial<MahjongPlayerView> = {}): MahjongPlayerView {
  return {
    roomCode: 'R1',
    gameType: 'mahjong',
    playerCount: 4,
    variant: 'sx',
    version: 1,
    state: 'play',
    baseScore: 10,
    seat: 0,
    hand: [{ s: 3, r: 1 }, { s: 0, r: 1 }],
    cardCounts: [2, 13, 13, 13],
    trustees: [false, false, false, false],
    currentPlayer: 0,
    recentActions: [],
    turnDeadlineAt: Date.now() + 5000,
    activeSeats: [0],
    tingSeats: [],
    dealerSeat: 0,
    wallCount: 40,
    lackSuits: [null, null, null, null],
    melds: [[], [], [], []],
    discards: [[], [], [], []],
    isOut: [false, false, false, false],
    huInfos: [],
    claimsForMe: [],
    mahjongRules: parseMahjongRules({ preset: 'shanxi' }),
    revealedHands: [],
    windowId: 'turn:1',
    ...over,
  };
}
