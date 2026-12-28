import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ERMJ_RULES_INPUT,
  GAME_META,
  MAHJONG_ERMJ_RULE_SUMMARY,
  buildMahjongRuleSummary,
  buildMahjongRuleSummaryCompact,
  capabilitiesFor,
  mahjongRulesClientView,
  parseMahjongRules,
  validateClientMessage,
  validateOutbound,
  validateRecordMoneyDelta,
  type MahjongPlayerView,
  type MahjongSettlementResult,
} from '../index';
import { ProtocolError, mahjongPlayerCountOfVariant } from '../validate';

const tile = (s: number, r: number) => ({ s, r });

function ermjView(over: Partial<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    gameType: 'mahjong',
    playerCount: 2,
    variant: 'ermj',
    roomCode: 'R1',
    version: 1,
    seat: 0,
    baseScore: 1,
    state: 'play',
    hand: [tile(0, 1), tile(0, 2), tile(0, 3), tile(0, 4), tile(0, 5), tile(0, 6), tile(0, 7), tile(0, 8),
      tile(0, 9), tile(3, 1), tile(3, 2), tile(3, 3), tile(4, 1), tile(4, 2)],
    cardCounts: [14, 13],
    trustees: [false, false],
    dealerSeat: 0,
    wallCount: 37,
    lackSuits: [null, null],
    melds: [[], []],
    discards: [[], []],
    isOut: [false, false],
    huInfos: [],
    activeSeats: [0],
    tingSeats: [],
    claimsForMe: [],
    mahjongRules: parseMahjongRules({ preset: 'ermj' }),
    revealedHands: [],
    ...over,
  };
}

function ermjSettlement(over: Partial<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    roomCode: 'R1',
    gameType: 'mahjong',
    playerCount: 2,
    variant: 'ermj',
    baseScore: 10,
    winnerSeats: [0],
    scoreChanges: [
      { seat: 0, delta: 240 },
      { seat: 1, delta: -240 },
    ],
    fanDetails: [{ seat: 0, fan: 24, multiplier: 24, items: ['清一色×24'] }],
    events: [
      { kind: 'gang', seq: 1, seat: 0, gang: 'concealed', tile: tile(0, 1), payers: [{ seat: 1, amount: 20 }] },
      { kind: 'refund', seq: 2, ref: 1, fromSeat: 0, toSeats: [{ seat: 1, amount: 20 }], reason: 'drawRefund' },
      { kind: 'hu', seq: 3, seat: 0, fromSeat: null, fan: 24, multiplier: 24, payers: [{ seat: 1, amount: 240 }], items: ['清一色×24'] },
    ],
    burn: [],
    rakeTotal: 0,
    chajiao: [],
    liuju: false,
    huazhuSeats: [],
    endReason: 'win',
    writtenOff: [],
    revealedHands: [{ seat: 0, tiles: [tile(0, 1)], huTile: tile(0, 1) }],
    meldsBySeat: [{ seat: 0, melds: [] }, { seat: 1, melds: [] }],
    lackSuits: [null, null],
    rulesPreset: 'ermj',
    ...over,
  };
}

describe('ermj 协议：人数矩阵与视图校验', () => {
  it('GAME_META 与 capabilitiesFor', () => {
    expect(GAME_META.mahjong.supportedPlayerCounts).toEqual([2, 4]);
    expect(GAME_META.mahjong.defaultPlayerCount).toBe(4);
    expect(mahjongPlayerCountOfVariant('ermj')).toBe(2);
    expect(mahjongPlayerCountOfVariant('xzdd')).toBe(4);
    expect(capabilitiesFor('mahjong', 2).bots).toBe(true);
    expect(capabilitiesFor('mahjong', 2).goldRoom).toBe(true);
  });

  it('2 座 ermj 视图通过；错配/座越界/筒条/重复座位拒绝', () => {
    expect(() => validateOutbound({ type: 'game.state_update', version: 1, payload: ermjView() })).not.toThrow();
    // ermj + 4 座错配
    expect(() => validateOutbound({ type: 'game.state_update', version: 1, payload: ermjView({ playerCount: 4, cardCounts: [14, 13, 0, 0], trustees: [false, false, false, false], lackSuits: [null, null, null, null], melds: [[], [], [], []], discards: [[], [], [], []], isOut: [false, false, false, false] }) })).toThrow(ProtocolError);
    // xzdd + 2 座错配
    expect(() => validateOutbound({ type: 'game.state_update', version: 1, payload: ermjView({ variant: 'xzdd' }) })).toThrow(ProtocolError);
    // 筒条非法
    expect(() => validateOutbound({ type: 'game.state_update', version: 1, payload: ermjView({ hand: [tile(1, 1)] , cardCounts: [1, 0], dealerSeat: 0, wallCount: 37, state: 'play' }) })).toThrow(ProtocolError);
    // 座位越界
    expect(() => validateOutbound({ type: 'game.state_update', version: 1, payload: ermjView({ seat: 2 }) })).toThrow(ProtocolError);
    // activeSeats 重复
    expect(() => validateOutbound({ type: 'game.state_update', version: 1, payload: ermjView({ activeSeats: [0, 0] }) })).toThrow(ProtocolError);
    // declaredTing 长度错
    expect(() => validateOutbound({ type: 'game.state_update', version: 1, payload: ermjView({ declaredTing: [false] }) })).toThrow(ProtocolError);
  });

  it('ermj 副露：吃=万连续顺子、碰/杠同牌；仅 ermj 生效', () => {
    const chi = { kind: 'chi', tiles: [tile(0, 1), tile(0, 2), tile(0, 3)], claimedTile: tile(0, 1), fromSeat: 1 };
    expect(() =>
      validateOutbound({ type: 'game.state_update', version: 1, payload: ermjView({ melds: [[chi], []] }) }),
    ).not.toThrow();
    const badChi = { kind: 'chi', tiles: [tile(0, 1), tile(0, 2), tile(0, 4)], fromSeat: 1 };
    expect(() =>
      validateOutbound({ type: 'game.state_update', version: 1, payload: ermjView({ melds: [[badChi], []] }) }),
    ).toThrow(ProtocolError);
    const badPeng = { kind: 'peng', tiles: [tile(0, 1), tile(0, 1)], fromSeat: 1 };
    expect(() =>
      validateOutbound({ type: 'game.state_update', version: 1, payload: ermjView({ melds: [[badPeng], []] }) }),
    ).toThrow(ProtocolError);
  });
});

describe('ermj 协议：结算与 finished 校验', () => {
  it('2 座结算通过；错配/座位/endReason 拒绝', () => {
    expect(() => validateOutbound({ type: 'game.settlement', version: 1, payload: ermjSettlement() })).not.toThrow();
    expect(() =>
      validateOutbound({ type: 'game.settlement', version: 1, payload: ermjSettlement({ playerCount: 4 }) }),
    ).toThrow(ProtocolError);
    expect(() =>
      validateOutbound({ type: 'game.settlement', version: 1, payload: ermjSettlement({ endReason: 'threeWinners' }) }),
    ).toThrow(ProtocolError);
    expect(() =>
      validateOutbound({
        type: 'game.settlement',
        version: 1,
        payload: ermjSettlement({ scoreChanges: [{ seat: 0, delta: 0 }, { seat: 2, delta: 0 }] }),
      }),
    ).toThrow(ProtocolError);
    expect(() =>
      validateOutbound({
        type: 'game.settlement',
        version: 1,
        payload: ermjSettlement({
          events: [{ kind: 'refund', seq: 2, ref: 1, fromSeat: 0, toSeats: [{ seat: 2, amount: 1 }], reason: 'drawRefund' }],
        }),
      }),
    ).toThrow(ProtocolError);
    expect(() =>
      validateOutbound({ type: 'game.settlement', version: 1, payload: ermjSettlement({ lackSuits: [null] }) }),
    ).toThrow(ProtocolError);
  });

  it('game.finished：ermj 必带 playerCount:2；旧 4 座缺省兼容；座位上界按人数', () => {
    const finished = (payload: Record<string, unknown>) => ({
      type: 'game.finished',
      version: 1,
      payload: { gameType: 'mahjong', winnerSeats: [0], endReason: 'win', huazhuSeats: [], variant: 'ermj', playerCount: 2, ...payload },
    });
    expect(() => validateOutbound(finished({}))).not.toThrow();
    expect(() => validateOutbound(finished({ playerCount: undefined }))).toThrow(ProtocolError);
    expect(() => validateOutbound(finished({ playerCount: 4 }))).toThrow(ProtocolError);
    expect(() => validateOutbound(finished({ winnerSeats: [2] }))).toThrow(ProtocolError);
    expect(() => validateOutbound(finished({ endReason: 'threeWinners' }))).toThrow(ProtocolError);
    // 旧 4 座 xzdd 载荷缺 playerCount 兼容
    expect(() =>
      validateOutbound({ type: 'game.finished', version: 1, payload: { gameType: 'mahjong', winnerSeats: [0, 1, 2], endReason: 'threeWinners', huazhuSeats: [], variant: 'xzdd' } }),
    ).not.toThrow();
  });
});

describe('ermj 协议：room.match / room.join / matched', () => {
  const body = (payload: unknown) => ({ reqId: 'r1', baseVersion: 0, timestamp: Date.now(), payload });

  it('room.join：带 playerCount 必须配对；缺省放行交服务层；错配拒绝', () => {
    expect(() => validateClientMessage('room.join', body({ roomCode: 'R1', gameType: 'mahjong', variant: 'ermj', playerCount: 2 }))).not.toThrow();
    expect(() => validateClientMessage('room.join', body({ roomCode: 'R1', gameType: 'mahjong', variant: 'ermj' }))).not.toThrow();
    expect(() => validateClientMessage('room.join', body({ roomCode: 'R1', gameType: 'mahjong', variant: 'ermj', playerCount: 4 }))).toThrow(ProtocolError);
    expect(() => validateClientMessage('room.match', body({ mode: 'random', baseScore: 15, gameType: 'mahjong', variant: 'ermj', playerCount: 2 }))).not.toThrow();
    expect(() => validateClientMessage('room.match', body({ mode: 'random', baseScore: 15, gameType: 'mahjong', variant: 'xzdd', playerCount: 2 }))).toThrow(ProtocolError);
  });

  it('room.matched 出站按配对校验', () => {
    const msg = (playerCount: number) => ({
      type: 'room.matched',
      version: 0,
      payload: { roomCode: 'R1', seat: 0, gameType: 'mahjong', variant: 'ermj', playerCount },
    });
    expect(() => validateOutbound(msg(2))).not.toThrow();
    expect(() => validateOutbound(msg(4))).toThrow(ProtocolError);
  });
});

describe('ermj 协议：RecordMoneyDeltaRequest.variant 配对', () => {
  const base = {
    roomCode: 'R1',
    gameVersion: 1,
    deltas: [
      { seat: 0, delta: 5 },
      { seat: 1, delta: -5 },
    ],
  };
  it('ermj 2 座必须带 variant；错配/非麻将带 variant 拒绝；旧 4 座缺省兼容', () => {
    expect(() => validateRecordMoneyDelta({ ...base, gameType: 'mahjong', playerCount: 2, variant: 'ermj' })).not.toThrow();
    expect(() => validateRecordMoneyDelta({ ...base, gameType: 'mahjong', playerCount: 2 })).toThrow(ProtocolError);
    expect(() => validateRecordMoneyDelta({ ...base, gameType: 'mahjong', playerCount: 2, variant: 'xzdd' })).toThrow(ProtocolError);
    expect(() => validateRecordMoneyDelta({ ...base, gameType: 'doudizhu', playerCount: 2, variant: 'ermj' })).toThrow(ProtocolError);
    expect(() => validateRecordMoneyDelta({ ...base, gameType: 'mahjong', playerCount: 2, variant: 'bogus' })).toThrow(ProtocolError);
    expect(() =>
      validateRecordMoneyDelta({
        roomCode: 'R1',
        gameVersion: 1,
        gameType: 'mahjong',
        playerCount: 4,
        deltas: [0, 1, 2, 3].map((seat) => ({ seat, delta: 0 })),
      }),
    ).not.toThrow();
  });
});

describe('ermj 规则摘要', () => {
  it('静态与动态（默认/改配）及 compact', () => {
    for (const kw of ['二人麻将', '64 张', '52 番种', '海底捞月', '不计自摸']) {
      expect(MAHJONG_ERMJ_RULE_SUMMARY).toContain(kw);
    }
    expect(buildMahjongRuleSummary(undefined, 'ermj')).toBe(MAHJONG_ERMJ_RULE_SUMMARY);
    const defRules = mahjongRulesClientView(parseMahjongRules({ preset: 'ermj' }));
    const def = buildMahjongRuleSummary(defRules, 'ermj');
    expect(def).toContain('二人麻将设置');
    expect(def).toContain('无门槛');
    expect(def).toContain('无封顶');
    expect(def).toContain('不设即时杠分');
    expect(def).not.toContain('流局杠分');
    const customRules = mahjongRulesClientView(
      parseMahjongRules({
        preset: 'ermj',
        ermj: { allowChi: false, minFanToHu: 6, fanCap: 88, passHuLock: true, drawWallLeft: 4, gangPayEnabled: true, refundGangOnDraw: true },
      }),
    );
    const custom = buildMahjongRuleSummary(customRules, 'ermj');
    expect(custom).toContain('不允许');
    expect(custom).toContain('6 番');
    expect(custom).toContain('88 番');
    expect(custom).toContain('过水锁：开启');
    expect(custom).toContain('余 4 张流局');
    expect(custom).toContain('退杠分');
    expect(buildMahjongRuleSummaryCompact(undefined, 'ermj')).toContain('二人麻将');
    expect(buildMahjongRuleSummaryCompact(undefined, 'ermj')).toContain('64 张');
    expect(buildMahjongRuleSummaryCompact(defRules, 'ermj')).toContain('52 番种');
  });

  it('客户端视图含 ermj 深拷贝', () => {
    const rules = parseMahjongRules({ preset: 'ermj', ermj: { gangScores: { melded: 3 } } });
    const view = mahjongRulesClientView(rules);
    expect(view.ermj).toEqual({ ...DEFAULT_ERMJ_RULES_INPUT.ermj, gangScores: { melded: 3, added: 1, concealed: 2 } });
    expect(view.ermj).not.toBe(rules.ermj);
  });
});

// 类型守卫占位（确保测试文件引用 type 不报 noUnusedLocals）
const _viewType: MahjongPlayerView | null = null;
const _settleType: MahjongSettlementResult | null = null;
void _viewType;
void _settleType;
