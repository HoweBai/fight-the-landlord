/**
 * T1（血流成河 S1）：`MahjongVariant` 与非破坏性新增字段。
 *
 * 判据分三层：
 *  - 运行期：`isMahjongVariant` 非抛谓词 / `parseMahjongVariant` 缺省与非法；
 *  - 出站校验：`room.match`/`room.join`/`room.matched`/`room.state_update` 的
 *    「variant 仅麻将」内联校验、`lastDrawTile`、结算 variant、`game.balances.writtenOff` 形状；
 *  - 类型层：所有新增字段**可选**（`tsc --noEmit` 一起编译本文件；缺省构造必须编译得过）。
 */
import { describe, expect, it } from 'vitest';
import { ProtocolError, validateClientMessage, validateOutbound } from '../validate';
import type { RoomInfo } from '../views';
import type { RecordWriteRequest, StartGameRequest } from '../rpc';
import {
  isMahjongVariant,
  parseMahjongVariant,
  MAHJONG_VARIANTS,
  MAHJONG_VARIANT_LABELS,
  isSichuanVariant,
  isHongzhongVariant,
  mahjongFlowOf,
  isXlchFlow,
  type MahjongHuInfo,
  type MahjongPlayerView,
  type MahjongRecordEnvelope,
  type MahjongRecordSeat,
  type MahjongRecordView,
  type MahjongRobotFeatures,
  type MahjongSettlementResult,
} from './types';
import type { MahjongRulesConfig } from './rules';
import type { Tile } from './tile';

const tile = (s: 0 | 1 | 2, r: number): Tile => ({ s, r });

/** 与 `mahjong.test.ts` 同源的视图底座（不含任何 T1 新字段）。 */
function baseView(over: Partial<MahjongPlayerView> = {}): MahjongPlayerView {
  return {
    roomCode: 'R1',
    gameType: 'mahjong',
    playerCount: 4,
    version: 1,
    state: 'play',
    baseScore: 10,
    seat: 0,
    hand: [tile(0, 1), tile(0, 1)],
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
    mahjongRules: {} as MahjongRulesConfig,
    revealedHands: [],
    windowId: 'turn:1',
    ...over,
  };
}

function baseSettlement(over: Partial<MahjongSettlementResult> = {}): MahjongSettlementResult {
  return {
    roomCode: 'R1',
    gameType: 'mahjong',
    playerCount: 4,
    baseScore: 10,
    winnerSeats: [0],
    scoreChanges: [
      { seat: 0, delta: 10 },
      { seat: 1, delta: -10 },
      { seat: 2, delta: 0 },
      { seat: 3, delta: 0 },
    ],
    fanDetails: [],
    events: [],
    burn: [],
    rakeTotal: 0,
    chajiao: [],
    liuju: false,
    huazhuSeats: [],
    endReason: 'threeWinners',
    writtenOff: [],
    ...over,
  };
}

const wire = (payload: unknown) => ({
  reqId: 'r-1',
  baseVersion: 0,
  timestamp: Date.now(),
  payload,
});

describe('MahjongVariant（血流成河 S1）', () => {
  it('isMahjongVariant 是非抛谓词：只认 xzdd/xlch', () => {
    expect(isMahjongVariant('xzdd')).toBe(true);
    expect(isMahjongVariant('xlch')).toBe(true);
    for (const bad of ['ddz', 'XLCH', '', null, undefined, 1, {}, [], true]) {
      expect(() => isMahjongVariant(bad)).not.toThrow();
      expect(isMahjongVariant(bad), JSON.stringify(bad)).toBe(false);
    }
  });

  it('parseMahjongVariant：undefined/null 缺省 xzdd，合法值原样返回', () => {
    expect(parseMahjongVariant(undefined, 'variant')).toBe('xzdd');
    // 旧会话持久化里可能是 null（spec §4.3.1 的 `variant ?? 'xzdd'` 同口径）
    expect(parseMahjongVariant(null, 'variant')).toBe('xzdd');
    expect(parseMahjongVariant('xzdd', 'variant')).toBe('xzdd');
    expect(parseMahjongVariant('xlch', 'variant')).toBe('xlch');
  });

  it('parseMahjongVariant：非法值抛 ProtocolError 且消息带路径', () => {
    for (const bad of ['ddz', 'XLCH', '', 0, {}, ['xlch'], true]) {
      expect(() => parseMahjongVariant(bad, 'room.join.variant'), JSON.stringify(bad)).toThrow(
        ProtocolError,
      );
      expect(() => parseMahjongVariant(bad, 'room.join.variant'), JSON.stringify(bad)).toThrow(
        /room\.join\.variant/,
      );
    }
  });
});

describe('room.match / room.join 的 variant 内联校验（非麻将带 variant ⇒ 10001）', () => {
  it('room.match：麻将带 variant 合法（xzdd/xlch），旧载荷不带也合法', () => {
    for (const variant of ['xzdd', 'xlch']) {
      expect(() =>
        validateClientMessage(
          'room.match',
          wire({ mode: 'random', baseScore: 10, gameType: 'mahjong', variant }),
        ),
        variant,
      ).not.toThrow();
    }
    expect(() =>
      validateClientMessage('room.match', wire({ mode: 'random', baseScore: 10, gameType: 'mahjong' })),
    ).not.toThrow();
  });

  it('room.match：非麻将带 variant 一律 ProtocolError（缺省 gameType = 斗地主也拒）', () => {
    expect(() =>
      validateClientMessage('room.match', wire({ mode: 'random', baseScore: 10, variant: 'xlch' })),
    ).toThrow(ProtocolError);
    expect(() =>
      validateClientMessage(
        'room.match',
        wire({ mode: 'random', baseScore: 10, gameType: 'doudizhu', variant: 'xlch' }),
      ),
    ).toThrow(ProtocolError);
    expect(() =>
      validateClientMessage(
        'room.match',
        wire({ mode: 'random', baseScore: 10, gameType: 'paodekuai', variant: 'xzdd' }),
      ),
    ).toThrow(/variant/);
  });

  it('room.match：麻将 + 非法 variant 枚举拒', () => {
    expect(() =>
      validateClientMessage(
        'room.match',
        wire({ mode: 'random', baseScore: 10, gameType: 'mahjong', variant: 'bogus' }),
      ),
    ).toThrow(ProtocolError);
  });

  it('room.join：麻将带 variant 合法；非麻将带 variant 拒；非法枚举拒', () => {
    expect(() =>
      validateClientMessage('room.join', wire({ roomCode: 'R1', gameType: 'mahjong', variant: 'xlch' })),
    ).not.toThrow();
    expect(() =>
      validateClientMessage('room.join', wire({ roomCode: 'R1', gameType: 'mahjong' })),
    ).not.toThrow();
    expect(() => validateClientMessage('room.join', wire({ roomCode: 'R1', variant: 'xlch' }))).toThrow(
      ProtocolError,
    );
    expect(() =>
      validateClientMessage('room.join', wire({ roomCode: 'R1', gameType: 'paodekuai', variant: 'xlch' })),
    ).toThrow(ProtocolError);
    expect(() =>
      validateClientMessage('room.join', wire({ roomCode: 'R1', gameType: 'mahjong', variant: 'nope' })),
    ).toThrow(ProtocolError);
  });
});

describe('room.matched / room.state_update / game.finished 的 variant（出站可选）', () => {
  it('room.matched / room.state_update：麻将带 variant 合法', () => {
    expect(() =>
      validateOutbound({
        type: 'room.matched',
        version: 0,
        payload: { roomCode: 'R1', seat: 0, gameType: 'mahjong', variant: 'xlch' },
      }),
    ).not.toThrow();
    expect(() =>
      validateOutbound({
        type: 'room.state_update',
        version: 0,
        payload: { status: 'waiting', players: [], gameType: 'mahjong', playerCount: 4, variant: 'xlch' },
      }),
    ).not.toThrow();
  });

  it('room.matched：非麻将带 variant / 非法枚举 ⇒ ProtocolError', () => {
    expect(() =>
      validateOutbound({
        type: 'room.matched',
        version: 0,
        payload: { roomCode: 'R1', seat: 0, variant: 'xlch' },
      }),
    ).toThrow(ProtocolError);
    expect(() =>
      validateOutbound({
        type: 'room.matched',
        version: 0,
        payload: { roomCode: 'R1', seat: 0, gameType: 'paodekuai', variant: 'xlch' },
      }),
    ).toThrow(ProtocolError);
    expect(() =>
      validateOutbound({
        type: 'room.matched',
        version: 0,
        payload: { roomCode: 'R1', seat: 0, gameType: 'mahjong', variant: 'bogus' },
      }),
    ).toThrow(ProtocolError);
  });

  /**
   * T29 Minor（防御纵深）：客户端会把 `room.state_update.variant` 写进 store ⇒ 入站校验
   * 必须与 `room.matched` 同闸（非麻将带 variant / 非法枚举 ⇒ ProtocolError ⇒ 10001）。
   */
  it('room.state_update：非麻将带 variant / 非法枚举 ⇒ ProtocolError', () => {
    expect(() =>
      validateOutbound({
        type: 'room.state_update',
        version: 0,
        payload: { status: 'waiting', players: [], variant: 'xlch' },
      }),
    ).toThrow(ProtocolError);
    expect(() =>
      validateOutbound({
        type: 'room.state_update',
        version: 0,
        payload: { status: 'waiting', players: [], gameType: 'paodekuai', variant: 'xlch' },
      }),
    ).toThrow(ProtocolError);
    expect(() =>
      validateOutbound({
        type: 'room.state_update',
        version: 0,
        payload: { status: 'waiting', players: [], gameType: 'mahjong', variant: 'bogus' },
      }),
    ).toThrow(ProtocolError);
  });

  it('game.finished 麻将分支：variant 可选、非法枚举拒', () => {
    const base = { winnerSeats: [0], endReason: 'wallEmpty' as const, huazhuSeats: [] };
    expect(() =>
      validateOutbound({ type: 'game.finished', version: 1, payload: { gameType: 'mahjong', ...base } }),
    ).not.toThrow();
    expect(() =>
      validateOutbound({
        type: 'game.finished',
        version: 1,
        payload: { gameType: 'mahjong', ...base, variant: 'xlch' },
      }),
    ).not.toThrow();
    expect(() =>
      validateOutbound({
        type: 'game.finished',
        version: 1,
        payload: { gameType: 'mahjong', ...base, variant: 'bogus' },
      }),
    ).toThrow(/variant/);
  });
});

describe('MahjongPlayerView.variant / lastDrawTile（lastDrawTile 仅本人，先加可选字段）', () => {
  it('两者都是可选字段：缺省 / 合法值都通过出站校验', () => {
    expect(() =>
      validateOutbound({ type: 'game.state_update', version: 1, payload: baseView() }),
    ).not.toThrow();
    expect(() =>
      validateOutbound({
        type: 'game.state_update',
        version: 1,
        payload: baseView({ variant: 'xzdd' }),
      }),
    ).not.toThrow();
    expect(() =>
      validateOutbound({
        type: 'game.state_update',
        version: 1,
        payload: baseView({ variant: 'xlch', lastDrawTile: tile(2, 5) }),
      }),
    ).not.toThrow();
  });

  it('非法 variant / lastDrawTile ⇒ ProtocolError（路径带字段名）', () => {
    for (const bad of ['ddz', 1, null]) {
      expect(() =>
        validateOutbound({
          type: 'game.state_update',
          version: 1,
          payload: baseView({ variant: bad as never }),
        }),
        JSON.stringify(bad),
      ).toThrow(/variant/);
    }
    for (const bad of [tile(3 as never, 1), tile(0, 10), 'x', {}, null]) {
      expect(() =>
        validateOutbound({
          type: 'game.state_update',
          version: 1,
          payload: baseView({ lastDrawTile: bad as never }),
        }),
        JSON.stringify(bad),
      ).toThrow(/lastDrawTile/);
    }
  });
});

describe('MahjongSettlementResult.variant（可选）', () => {
  it('缺省合法、合法枚举合法、非法枚举拒', () => {
    expect(() =>
      validateOutbound({ type: 'game.settlement', version: 1, payload: baseSettlement() }),
    ).not.toThrow();
    expect(() =>
      validateOutbound({
        type: 'game.settlement',
        version: 1,
        payload: baseSettlement({ variant: 'xlch' }),
      }),
    ).not.toThrow();
    expect(() =>
      validateOutbound({
        type: 'game.settlement',
        version: 1,
        payload: baseSettlement({ variant: 'bogus' as never }),
      }),
    ).toThrow(/variant/);
  });

  it('规则级 writtenOff 语义保持原样：仍是必填、缺了必红（与 game.balances.writtenOff 不合并）', () => {
    // 类型层：`writtenOff` 若被改成可选，`{} extends Pick<...>` 会变成 true ⇒ 下面这行赋值编译不过
    type WrittenOffIsRequired = {} extends Pick<MahjongSettlementResult, 'writtenOff'> ? false : true;
    const required: WrittenOffIsRequired = true;
    expect(required).toBe(true);

    // 运行期：缺 writtenOff 的结算载荷必须被拒
    const payload = { ...baseSettlement() } as Record<string, unknown>;
    delete payload.writtenOff;
    expect(() => validateOutbound({ type: 'game.settlement', version: 1, payload })).toThrow(
      /writtenOff/,
    );
  });
});

describe('game.balances.writtenOff（D12b 截断明细）', () => {
  const balances = [
    { seat: 0, balance: 10 },
    { seat: 1, balance: 20 },
    { seat: 2, balance: 30 },
    { seat: 3, balance: 40 },
  ];
  const msg = (writtenOff?: unknown) => ({
    type: 'game.balances' as const,
    version: 7,
    payload: {
      balances,
      gameType: 'mahjong',
      playerCount: 4,
      ...(writtenOff === undefined ? {} : { writtenOff }),
    },
  });

  it('旧载荷（缺 writtenOff）与合法明细都通过', () => {
    expect(() => validateOutbound(msg())).not.toThrow();
    expect(() => validateOutbound(msg([]))).not.toThrow();
    expect(() =>
      validateOutbound(
        msg([
          { seat: 0, amount: 5, reason: 'insufficientBalance' },
          { seat: 3, amount: 48, reason: 'flowerPigBurn' },
        ]),
      ),
    ).not.toThrow();
  });

  it('非法形状一律 ProtocolError', () => {
    const cases: Array<[string, unknown]> = [
      ['非数组', 'x'],
      ['条目非对象', [7]],
      ['seat 负', [{ seat: -1, amount: 1, reason: 'insufficientBalance' }]],
      ['seat 越界', [{ seat: 4, amount: 1, reason: 'insufficientBalance' }]],
      ['amount 0（必须为正整数）', [{ seat: 0, amount: 0, reason: 'insufficientBalance' }]],
      ['amount 负', [{ seat: 0, amount: -3, reason: 'insufficientBalance' }]],
      ['amount 非整数', [{ seat: 0, amount: 1.5, reason: 'insufficientBalance' }]],
      ['amount 非数', [{ seat: 0, amount: '5', reason: 'insufficientBalance' }]],
      ['reason 未知', [{ seat: 0, amount: 5, reason: 'bogus' }]],
      ['reason 缺失', [{ seat: 0, amount: 5 }]],
    ];
    for (const [name, writtenOff] of cases) {
      expect(() => validateOutbound(msg(writtenOff)), name).toThrow(ProtocolError);
    }
  });
});

describe('RoomInfo / 记录 / 机器人 / RPC 的 variant 可选字段（类型层；tsc 也会编译本文件）', () => {
  it('RoomInfo.variant 可选：含/不含都构造得出', () => {
    const withVariant: RoomInfo = {
      code: 'R1',
      mode: 'random',
      status: 'waiting',
      playerCount: 0,
      maxPlayers: 4,
      baseScore: 10,
      gameType: 'mahjong',
      variant: 'xlch',
    };
    const withoutVariant: RoomInfo = {
      code: 'R1',
      mode: 'random',
      status: 'waiting',
      playerCount: 0,
      maxPlayers: 4,
      baseScore: 10,
    };
    expect(withVariant.variant).toBe('xlch');
    expect('variant' in withoutVariant).toBe(false);
  });

  it('记录类型：huHistory / won / variant 可选，hu 仍是最后一条的镜像', () => {
    const hu1: MahjongHuInfo = {
      seat: 0,
      fromSeat: null,
      tile: tile(0, 1),
      fan: 1,
      multiplier: 1,
      items: [],
      selfDraw: true,
    };
    const hu2: MahjongHuInfo = {
      seat: 0,
      fromSeat: 1,
      tile: tile(1, 2),
      fan: 2,
      multiplier: 1,
      items: [],
      selfDraw: false,
    };
    const seatBase: MahjongRecordSeat = {
      seat: 0,
      playerId: 'u1',
      isRobot: false,
      hand: '0'.repeat(27),
      melds: [],
      discards: [],
      lackSuit: null,
      isOut: false,
      delta: 0,
    };
    const seatWithHistory: MahjongRecordSeat = { ...seatBase, hu: hu2, huHistory: [hu1, hu2] };
    expect('huHistory' in seatBase).toBe(false); // 旧记录无此键
    expect(seatWithHistory.huHistory).toHaveLength(2);
    expect(seatWithHistory.hu).toEqual(seatWithHistory.huHistory![1]); // hu = 最后一条

    const envelopeBase: MahjongRecordEnvelope = {
      startedAt: 1,
      gameType: 'mahjong',
      playerCount: 4,
      dealerSeat: 0,
      rules: {} as MahjongRulesConfig,
      seats: [seatBase],
      actions: [],
      resultSummary: {
        fanDetails: [],
        events: [],
        burn: [],
        rakeTotal: 0,
        writtenOff: [],
        liuju: true,
        huazhuSeats: [],
        endReason: 'wallEmpty',
      },
    };
    const envelopeWithVariant: MahjongRecordEnvelope = { ...envelopeBase, variant: 'xlch' };
    expect('variant' in envelopeBase).toBe(false);
    expect(envelopeWithVariant.variant).toBe('xlch');

    const recordViewBase: MahjongRecordView = {
      roomCode: 'R1',
      endedAt: 2,
      gameType: 'mahjong',
      mode: 'gold',
      playerCount: 4,
      dealerSeat: 0,
      ownSeat: 0,
      seats: [
        { seat: 0, melds: [], discards: [], lackSuit: null, isOut: false, delta: 0 },
        { seat: 1, melds: [], discards: [], lackSuit: null, isOut: false, delta: 0 },
        { seat: 2, melds: [], discards: [], lackSuit: null, isOut: false, delta: 0 },
        { seat: 3, melds: [], discards: [], lackSuit: null, isOut: false, delta: 0 },
      ],
    };
    const recordViewFull: MahjongRecordView = {
      ...recordViewBase,
      variant: 'xlch',
      seats: [
        { seat: 0, melds: [], discards: [], lackSuit: null, isOut: false, delta: 0, won: true, huHistory: [hu1, hu2] },
        { seat: 1, melds: [], discards: [], lackSuit: null, isOut: false, delta: 0, won: false },
        { seat: 2, melds: [], discards: [], lackSuit: null, isOut: false, delta: 0 },
        { seat: 3, melds: [], discards: [], lackSuit: null, isOut: false, delta: 0 },
      ],
    };
    expect('variant' in recordViewBase).toBe(false);
    expect(recordViewFull.seats[0]!.won).toBe(true);
    expect(recordViewFull.seats[0]!.huHistory).toHaveLength(2);
    expect('won' in recordViewBase.seats[0]!).toBe(false);
  });

  it('MahjongRobotFeatures.variant 可选', () => {
    const base: MahjongRobotFeatures = {
      gameType: 'mahjong',
      seat: 0,
      phase: 'play',
      wallCount: 30,
      melds: [[], [], [], []],
      discards: [[], [], [], []],
      lackSuits: [null, null, null, null],
      isOut: [false, false, false, false],
      activeSeats: [0, 1, 2, 3],
      lastDiscard: null,
      lastDraw: null,
      claimsForMe: [],
    };
    const withVariant: MahjongRobotFeatures = { ...base, variant: 'xlch' };
    expect('variant' in base).toBe(false);
    expect(withVariant.variant).toBe('xlch');
  });

  it('StartGameRequest.variant / RecordWriteRequest.variant + seats[].huHistory 可选', () => {
    const start: StartGameRequest = {
      roomCode: 'R1',
      baseScore: 10,
      gameType: 'mahjong',
      players: [],
    };
    const startXlch: StartGameRequest = { ...start, variant: 'xlch' };
    expect('variant' in start).toBe(false);
    expect(startXlch.variant).toBe('xlch');

    const hu: MahjongHuInfo = {
      seat: 0,
      fromSeat: null,
      tile: tile(0, 1),
      fan: 1,
      multiplier: 1,
      items: [],
      selfDraw: true,
    };
    const write: RecordWriteRequest = {
      roomCode: 'R1',
      gameVersion: 1,
      mode: 'gold',
      baseScore: 10,
      gameType: 'mahjong',
      result: baseSettlement(),
      startedAt: 1,
      endedAt: 2,
      seats: [
        { seat: 0, userId: 'u1', isRobot: false, robotId: null, hand: '0'.repeat(27) },
        { seat: 1, userId: null, isRobot: true, robotId: 'bot-1', hand: '0'.repeat(27) },
        { seat: 2, userId: 'u3', isRobot: false, robotId: null, hand: '0'.repeat(27) },
        { seat: 3, userId: 'u4', isRobot: false, robotId: null, hand: '0'.repeat(27) },
      ],
    };
    const writeXlch: RecordWriteRequest = {
      ...write,
      variant: 'xlch',
      seats: [{ ...write.seats[0]!, huHistory: [hu] }, ...write.seats.slice(1)],
    };
    expect('variant' in write).toBe(false);
    expect('huHistory' in write.seats[0]!).toBe(false);
    expect(writeXlch.variant).toBe('xlch');
    expect(writeXlch.seats[0]!.huHistory).toHaveLength(1);
  });
});

describe('红中玩法变体（xzdd_hz/xlch_hz）', () => {
  it('六值顺序与标签', () => {
    expect(MAHJONG_VARIANTS).toEqual(['xzdd', 'xlch', 'xzdd_hz', 'xlch_hz', 'tdh', 'sx', 'ermj']);
    expect(MAHJONG_VARIANT_LABELS.xzdd_hz).toBe('红中血战到底');
    expect(MAHJONG_VARIANT_LABELS.xlch_hz).toBe('红中血流成河');
    expect(isMahjongVariant('xzdd_hz')).toBe(true);
    expect(isMahjongVariant('xlch_hz')).toBe(true);
    expect(parseMahjongVariant('xzdd_hz', 'v')).toBe('xzdd_hz');
    expect(parseMahjongVariant('xlch_hz', 'v')).toBe('xlch_hz');
  });

  it('流程辅助真值表', () => {
    expect(isSichuanVariant('xzdd')).toBe(true);
    expect(isSichuanVariant('xlch')).toBe(true);
    expect(isSichuanVariant('xzdd_hz')).toBe(true);
    expect(isSichuanVariant('xlch_hz')).toBe(true);
    expect(isSichuanVariant('tdh')).toBe(false);
    expect(isSichuanVariant('sx')).toBe(false);

    expect(isHongzhongVariant('xzdd_hz')).toBe(true);
    expect(isHongzhongVariant('xlch_hz')).toBe(true);
    expect(isHongzhongVariant('xzdd')).toBe(false);
    expect(isHongzhongVariant('xlch')).toBe(false);
    expect(isHongzhongVariant('tdh')).toBe(false);
    expect(isHongzhongVariant('sx')).toBe(false);

    expect(mahjongFlowOf('xzdd')).toBe('xzdd');
    expect(mahjongFlowOf('xlch')).toBe('xlch');
    expect(mahjongFlowOf('xzdd_hz')).toBe('xzdd');
    expect(mahjongFlowOf('xlch_hz')).toBe('xlch');
    expect(mahjongFlowOf('tdh')).toBe('tdh');
    expect(mahjongFlowOf('sx')).toBe('sx');

    expect(isXlchFlow('xlch')).toBe(true);
    expect(isXlchFlow('xlch_hz')).toBe(true);
    expect(isXlchFlow('xzdd')).toBe(false);
    expect(isXlchFlow('xzdd_hz')).toBe(false);
    expect(isXlchFlow('tdh')).toBe(false);
    expect(isXlchFlow('sx')).toBe(false);
    expect(isXlchFlow(undefined)).toBe(false);
  });
});

describe('红中变体协议校验模式', () => {
  const rd = { s: 4, r: 1 } as unknown as Tile;
  const wind = { s: 3, r: 1 } as unknown as Tile;
  const fa = { s: 4, r: 2 } as unknown as Tile;
  const viewPayload = (variant: string, hand: Tile[]) => ({
    type: 'game.state_update' as const,
    version: 1,
    payload: baseView({
      variant: variant as MahjongPlayerView['variant'],
      hand,
      cardCounts: [hand.length, 13, 13, 13],
    }),
  });

  it('hz 变体接受红中，拒绝风牌/发财/白板', () => {
    for (const variant of ['xzdd_hz', 'xlch_hz'] as const) {
      expect(() => validateOutbound(viewPayload(variant, [rd, tile(0, 1)]))).not.toThrow();
      for (const bad of [wind, fa, { s: 4, r: 3 }, { s: 0, r: 0 }]) {
        expect(() =>
          validateOutbound(viewPayload(variant, [bad as Tile, tile(0, 1)])),
        ).toThrow(ProtocolError);
      }
    }
  });

  it('普通四川拒绝红中；tdh/sx 接受红中', () => {
    for (const variant of [undefined, 'xzdd', 'xlch'] as const) {
      expect(() => validateOutbound(viewPayload(variant ?? 'xzdd', [rd, tile(0, 1)]))).toThrow(
        ProtocolError,
      );
    }
    expect(() => validateOutbound(viewPayload(undefined as never, [rd, tile(0, 1)]))).toThrow(
      ProtocolError,
    );
    for (const variant of ['tdh', 'sx'] as const) {
      expect(() => validateOutbound(viewPayload(variant, [rd, tile(0, 1)]))).not.toThrow();
    }
  });

  it('结算亮牌按变体校验红中与 huTile', () => {
    const settlement = (variant: string, tiles: Tile[], huTile: unknown) =>
      baseSettlement({
        variant: variant as MahjongSettlementResult['variant'],
        revealedHands: [{ seat: 0, tiles, huTile: huTile as Tile }],
      });
    const wireSettlement = (payload: unknown) => ({
      type: 'game.settlement' as const,
      version: 1,
      payload,
    });
    expect(() =>
      validateOutbound(wireSettlement(settlement('xzdd_hz', [rd], rd))),
    ).not.toThrow();
    expect(() =>
      validateOutbound(wireSettlement(settlement('xzdd_hz', [rd], { s: 8, r: 1 }))),
    ).toThrow(ProtocolError);
    expect(() =>
      validateOutbound(wireSettlement(settlement('xzdd', [rd], rd))),
    ).toThrow(ProtocolError);
    expect(() =>
      validateOutbound(wireSettlement(settlement('tdh', [rd], rd))),
    ).not.toThrow();
  });
});

describe('玩家视图 revealedHands 按变体校验（I1）', () => {
  const rd = { s: 4, r: 1 } as unknown as Tile;
  const wind = { s: 3, r: 1 } as unknown as Tile;
  const playerViewPayload = (variant: string, tiles: Tile[], huTile: unknown) =>
    ({
      type: 'game.state_update' as const,
      version: 1,
      payload: baseView({
        variant: variant as MahjongPlayerView['variant'],
        revealedHands: [{ seat: 0, tiles, huTile: huTile as Tile }],
      }),
    });
  it('hz 红中通过、风牌拒绝；普通四川红中拒绝；tdh 红中通过', () => {
    expect(() => validateOutbound(playerViewPayload('xzdd_hz', [rd], rd))).not.toThrow();
    expect(() => validateOutbound(playerViewPayload('xlch_hz', [rd], rd))).not.toThrow();
    expect(() => validateOutbound(playerViewPayload('xzdd_hz', [wind], wind))).toThrow(ProtocolError);
    expect(() => validateOutbound(playerViewPayload('xzdd_hz', [rd], wind))).toThrow(ProtocolError);
    expect(() => validateOutbound(playerViewPayload('xzdd', [rd], rd))).toThrow(ProtocolError);
    expect(() => validateOutbound(playerViewPayload('tdh', [rd], rd))).not.toThrow();
  });
});
