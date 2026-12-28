import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CHENGDU_HZ_RULES,
  DEFAULT_CHENGDU_RULES,
  type MahjongHuInfo,
  type MahjongPlayerView,
  type MahjongRulesConfig,
  type Tile,
} from '@fight-the-landlord/protocol';
import {
  assertMahjongVariantPlayerCount,
  assertMustDiscard,
  mahjongJoinPayload,
  mahjongMatchPayload,
  pickDiscardTile,
  pickExchangeTiles,
  pickLackSuit,
  pickMahjongAction,
  playMahjongToEnd,
  type MahjongOutcome,
  type MahjongRoom,
} from '../src/lib/mahjong-driver';

/** 独立 oracle 的纯策略单测（不连真栈；真栈由 slice-36 覆盖）。 */
const t = (s: 0 | 1 | 2 | 3 | 4, r: number): Tile => ({ s, r });

function view(over: Partial<MahjongPlayerView> = {}): MahjongPlayerView {
  return {
    roomCode: 'MJ1',
    gameType: 'mahjong',
    playerCount: 4,
    version: 1,
    state: 'play',
    baseScore: 15,
    seat: 0,
    hand: [],
    cardCounts: [0, 0, 0, 0],
    trustees: [false, false, false, false],
    currentPlayer: 0,
    recentActions: [],
    turnDeadlineAt: 0,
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
    mahjongRules: DEFAULT_CHENGDU_RULES,
    revealedHands: [],
    windowId: 'turn:1',
    ...over,
  };
}

describe('mahjong-driver oracle', () => {
  it('换三张：数量最多的一门取 3 张', () => {
    const hand = [
      t(0, 1), t(0, 2), t(0, 3), t(0, 4), t(0, 5),
      t(1, 1), t(1, 2), t(1, 3), t(1, 4),
      t(2, 1), t(2, 2), t(2, 3), t(2, 4),
    ];
    const picked = pickExchangeTiles(hand);
    expect(picked).toHaveLength(3);
    expect(picked.every((x) => x.s === 0)).toBe(true);
  });

  it('定缺：数量最少的一门（并列按万→筒→条）', () => {
    expect(pickLackSuit([t(0, 1), t(0, 2), t(1, 1), t(1, 2), t(1, 3), t(2, 1)])).toBe(2);
    expect(pickLackSuit([t(0, 1), t(0, 2), t(1, 1), t(1, 2), t(2, 1), t(2, 2)])).toBe(0);
  });

  it('出牌：有缺门牌先打缺门；没有则打第一张', () => {
    const withLack = view({
      hand: [t(0, 1), t(1, 2), t(2, 3)],
      lackSuits: [2, null, null, null],
    });
    expect(pickDiscardTile(withLack)).toEqual(t(2, 3));
    const noLack = view({ hand: [t(0, 1), t(1, 2)], lackSuits: [null, null, null, null] });
    expect(pickDiscardTile(noLack)).toEqual(t(0, 1));
  });

  it('推倒胡 tdh：非默认变体带 variant；xzdd 省略；无缺门时打第一张（含字牌）', () => {
    expect(mahjongMatchPayload({ variant: 'tdh' }).variant).toBe('tdh');
    expect(mahjongMatchPayload({ variant: 'xlch' }).variant).toBe('xlch');
    expect(mahjongMatchPayload({})).not.toHaveProperty('variant');
    expect(mahjongJoinPayload('R1', 'tdh').variant).toBe('tdh');
    expect(mahjongJoinPayload('R1', 'xzdd')).not.toHaveProperty('variant');
    expect(mahjongJoinPayload('R1')).not.toHaveProperty('variant');
    const tdhView = view({ variant: 'tdh', hand: [{ s: 3, r: 1 }, t(0, 1)] });
    expect(pickDiscardTile(tdhView)).toEqual({ s: 3, r: 1 });
    expect(pickMahjongAction(tdhView)).toEqual({ type: 'discard', tile: { s: 3, r: 1 } });
  });

  it('响应窗口：能胡就胡，否则过', () => {
    const claim = view({
      state: 'claim',
      claimsForMe: [{ claim: 'hu', tile: t(0, 1) }, { claim: 'pass' }],
    });
    expect(pickMahjongAction(claim)).toEqual({ type: 'claim', claim: 'hu' });
    const pass = view({ state: 'claim', claimsForMe: [{ claim: 'pass' }] });
    expect(pickMahjongAction(pass)).toEqual({ type: 'claim', claim: 'pass' });
  });

  it('自摸窗口：能胡就 selfDrawHu，否则打缺门/第一张', () => {
    const hu = view({
      state: 'play',
      hand: [t(0, 1)],
      claimsForMe: [{ claim: 'hu', tile: t(0, 1) }],
    });
    expect(pickMahjongAction(hu)).toEqual({ type: 'selfDrawHu' });
    const discard = view({
      state: 'play',
      hand: [t(0, 1), t(2, 9)],
      lackSuits: [2, null, null, null],
    });
    expect(pickMahjongAction(discard)).toEqual({ type: 'discard', tile: t(2, 9) });
  });

  it('assertMustDiscard：与手牌一致才通过', () => {
    expect(() =>
      assertMustDiscard(view({ hand: [t(0, 1)], lackSuits: [0, null, null, null], mustDiscardSuit: 0 })),
    ).not.toThrow();
    expect(() =>
      assertMustDiscard(view({ hand: [t(1, 1)], lackSuits: [0, null, null, null], mustDiscardSuit: null })),
    ).not.toThrow();
    expect(() =>
      assertMustDiscard(view({ hand: [t(0, 1)], lackSuits: [0, null, null, null], mustDiscardSuit: 1 })),
    ).toThrow();
    expect(() =>
      assertMustDiscard(view({ hand: [t(1, 1)], lackSuits: [0, null, null, null], mustDiscardSuit: 0 })),
    ).toThrow();
  });
});

/** 已胡条目（血流 T34：出牌优先级判据只看 `seat`）。 */
const huInfo = (seat: number): MahjongHuInfo => ({
  seat,
  fromSeat: null,
  tile: t(0, 9),
  fan: 1,
  multiplier: 1,
  items: [],
  selfDraw: true,
});

describe('mahjong-driver 血流出牌优先级（缺门 > hued lastDraw > hand[0]）', () => {
  it('xlch 已胡者：优先打 lastDrawTile（不打 hand[0]）', () => {
    const v = view({
      variant: 'xlch',
      hand: [t(0, 1), t(1, 2)],
      lastDrawTile: t(2, 9),
      huInfos: [huInfo(0)],
    });
    expect(pickDiscardTile(v)).toEqual(t(2, 9));
  });

  it('缺门牌优先于 lastDrawTile', () => {
    const v = view({
      variant: 'xlch',
      hand: [t(0, 1), t(2, 3)],
      lackSuits: [2, null, null, null],
      lastDrawTile: t(0, 9),
      huInfos: [huInfo(0)],
    });
    expect(pickDiscardTile(v)).toEqual(t(2, 3));
  });

  it('xlch 未胡（含仅他座已胡）：仍打 hand[0]', () => {
    const v = view({
      variant: 'xlch',
      hand: [t(0, 1), t(1, 2)],
      lastDrawTile: t(2, 9),
      huInfos: [huInfo(1)],
    });
    expect(pickDiscardTile(v)).toEqual(t(0, 1));
  });

  it('xzdd（variant 缺省或显式 xzdd）：已胡也不看 lastDrawTile', () => {
    const base = {
      hand: [t(0, 1), t(1, 2)],
      lastDrawTile: t(2, 9),
      huInfos: [huInfo(0)],
    };
    expect(pickDiscardTile(view(base))).toEqual(t(0, 1));
    expect(pickDiscardTile(view({ ...base, variant: 'xzdd' as const }))).toEqual(t(0, 1));
  });

  it('xlch 已胡但 lastDrawTile 缺失：回落 hand[0]（服务端兜底）', () => {
    const v = view({
      variant: 'xlch',
      hand: [t(0, 1), t(1, 2)],
      huInfos: [huInfo(0)],
    });
    expect(pickDiscardTile(v)).toEqual(t(0, 1));
  });
});

describe('mahjong-driver 红中变体（S7）', () => {
  const RED: Tile = { s: 4, r: 1 };
  function hzRules(discardable: boolean): MahjongRulesConfig {
    const base = DEFAULT_CHENGDU_HZ_RULES;
    const hz = base.hz!;
    return {
      ...base,
      hz: { ...hz, hongzhong: { ...hz.hongzhong, discardable } },
    };
  }

  it('pickExchangeTiles：红中不参与换三张选牌，取数牌最多/同花 3 张', () => {
    const hand: Tile[] = [
      { ...RED }, { ...RED },
      t(0, 1), t(0, 2), t(0, 3), t(0, 4),
      t(1, 1), t(1, 2), t(1, 3),
      t(2, 1), t(2, 2), t(2, 3), { ...RED },
    ];
    const picked = pickExchangeTiles(hand);
    expect(picked).toHaveLength(3);
    expect(picked.every((x) => x.s <= 2)).toBe(true);
    expect(picked.every((x) => x.s === 0)).toBe(true);
    expect(picked.some((x) => x.s === 4)).toBe(false);
  });

  it('xlch_hz 已胡：优先打 lastDrawTile（isXlchFlow 覆盖红中血流）', () => {
    const v = view({
      variant: 'xlch_hz',
      hand: [t(0, 1), t(1, 2)],
      lastDrawTile: t(2, 9),
      huInfos: [huInfo(0)],
      mahjongRules: hzRules(true),
    });
    expect(pickDiscardTile(v)).toEqual(t(2, 9));
    expect(pickMahjongAction(v)).toEqual({ type: 'discard', tile: t(2, 9) });
  });

  it('xlch_hz 已胡 + discardable=false + 摸红中：有非红中打非红中，仅红中打红中', () => {
    const withNonRed = view({
      variant: 'xlch_hz',
      hand: [{ ...RED }, t(0, 1), t(1, 2)],
      lastDrawTile: { ...RED },
      huInfos: [huInfo(0)],
      mahjongRules: hzRules(false),
    });
    expect(pickDiscardTile(withNonRed)).toEqual(t(0, 1));

    const onlyRed = view({
      variant: 'xlch_hz',
      hand: [{ ...RED }, { ...RED }],
      lastDrawTile: { ...RED },
      huInfos: [huInfo(0)],
      mahjongRules: hzRules(false),
    });
    expect(pickDiscardTile(onlyRed)).toEqual(RED);
  });

  it('discardable=true 或非 hz：已胡摸红中仍按 lastDrawTile 打（行为不变）', () => {
    const discardableTrue = view({
      variant: 'xlch_hz',
      hand: [{ ...RED }, t(0, 1)],
      lastDrawTile: { ...RED },
      huInfos: [huInfo(0)],
      mahjongRules: hzRules(true),
    });
    expect(pickDiscardTile(discardableTrue)).toEqual(RED);

    const plainXlch = view({
      variant: 'xlch',
      hand: [t(0, 1), t(1, 2)],
      lastDrawTile: t(2, 9),
      huInfos: [huInfo(0)],
    });
    expect(pickDiscardTile(plainXlch)).toEqual(t(2, 9));
  });

  it('xzdd_hz / 非已胡 + discardable=false：红中非首选，手仅红中时兜底；exchange/lack 动作', () => {
    const withNonRed = view({
      variant: 'xzdd_hz',
      hand: [{ ...RED }, t(0, 1), t(1, 2)],
      mahjongRules: hzRules(false),
    });
    expect(pickDiscardTile(withNonRed)).toEqual(t(0, 1));
    const onlyRed = view({
      variant: 'xzdd_hz',
      hand: [{ ...RED }],
      mahjongRules: hzRules(false),
    });
    expect(pickDiscardTile(onlyRed)).toEqual(RED);

    const hand: Tile[] = [
      { ...RED }, { ...RED }, { ...RED },
      t(0, 1), t(0, 2), t(0, 3), t(0, 4),
      t(1, 1), t(1, 2), t(1, 3), t(1, 4),
      t(2, 1), t(2, 2),
    ];
    const exchangeView = view({
      variant: 'xzdd_hz',
      state: 'exchange',
      hand,
      activeSeats: [0],
      mahjongRules: hzRules(true),
    });
    const exchange = pickMahjongAction(exchangeView);
    expect(exchange?.type).toBe('exchange');
    if (exchange?.type === 'exchange') {
      expect(exchange.tiles).toHaveLength(3);
      expect(exchange.tiles.every((x) => x.s <= 2 && x.s === exchange.tiles[0]!.s)).toBe(true);
    }
    const lackView = view({
      variant: 'xzdd_hz',
      state: 'lack',
      hand,
      activeSeats: [0],
      mahjongRules: hzRules(true),
    });
    expect(pickMahjongAction(lackView)).toEqual({ type: 'lack', suit: 2 });
  });

  it('playMahjongToEnd 支持可选 stepTimeoutMs（旧调用形态兼容）', () => {
    const withOptions: (
      room: MahjongRoom,
      options?: { stepTimeoutMs?: number },
    ) => Promise<MahjongOutcome> = playMahjongToEnd;
    expect(typeof withOptions).toBe('function');
    const withDefault: (room: MahjongRoom) => Promise<MahjongOutcome> = playMahjongToEnd;
    expect(typeof withDefault).toBe('function');
  });
});

describe('mahjong-driver 匹配/入座载荷（变体门控：仅 xlch 带键）', () => {
  it('room.match：缺省/xzdd 省略 variant 键（旧形状逐字段一致）', () => {
    expect(mahjongMatchPayload()).toEqual({
      mode: 'random',
      baseScore: 15,
      gameType: 'mahjong',
      playerCount: 4,
    });
    expect('variant' in mahjongMatchPayload()).toBe(false);
    expect('variant' in mahjongMatchPayload({ variant: 'xzdd' })).toBe(false);
  });

  it('room.match：xlch 带 variant，mode/baseScore 覆盖生效', () => {
    expect(mahjongMatchPayload({ variant: 'xlch' })).toEqual({
      mode: 'random',
      baseScore: 15,
      gameType: 'mahjong',
      playerCount: 4,
      variant: 'xlch',
    });
    expect(mahjongMatchPayload({ mode: 'gold', baseScore: 30, variant: 'xlch' })).toEqual({
      mode: 'gold',
      baseScore: 30,
      gameType: 'mahjong',
      playerCount: 4,
      variant: 'xlch',
    });
  });

  it('room.join：xlch 带 variant；xzdd/缺省省略键', () => {
    expect(mahjongJoinPayload('R1', 'xlch')).toEqual({
      roomCode: 'R1',
      gameType: 'mahjong',
      variant: 'xlch',
    });
    expect(mahjongJoinPayload('R1')).toEqual({ roomCode: 'R1', gameType: 'mahjong' });
    expect('variant' in mahjongJoinPayload('R1', 'xzdd')).toBe(false);
  });
});

describe('mahjong-driver oracle：山西麻将 sx 报听', () => {
  it('declareTingTiles 存在 ⇒ pickMahjongAction 发 declareTing（确定取第一候选）', () => {
    const v = view({
      variant: 'sx',
      declareTingTiles: [t(0, 3), t(1, 8)],
      declaredTing: [false, false, false, false],
    });
    expect(pickMahjongAction(v)).toEqual({ type: 'declareTing', tile: t(0, 3) });
  });

  it('已报听（declaredTing=true）⇒ 只能打 lastDrawTile；无 declareTingTiles 时不再报听', () => {
    const v = view({
      variant: 'sx',
      declaredTing: [true, false, false, false],
      hand: [t(0, 1), t(1, 1), t(2, 1)],
      lastDrawTile: t(2, 1),
    });
    expect(pickDiscardTile(v)).toEqual(t(2, 1));
    expect(pickMahjongAction(v)).toEqual({ type: 'discard', tile: t(2, 1) });
  });

  it('sx 未报听且无 declareTingTiles ⇒ 按普通弃牌', () => {
    const v = view({
      variant: 'sx',
      declaredTing: [false, false, false, false],
      hand: [t(0, 1), t(1, 1)],
    });
    expect(pickMahjongAction(v)).toEqual({ type: 'discard', tile: t(0, 1) });
  });
});


describe('mahjong-driver 人数参数化（ermj playerCount=2）', () => {
  it('mahjongMatchPayload：playerCount 默认 4；ermj 显式 2 且带 variant', () => {
    expect(mahjongMatchPayload().playerCount).toBe(4);
    expect(mahjongMatchPayload({ variant: 'xlch' }).playerCount).toBe(4);
    expect(mahjongMatchPayload({ variant: 'ermj', playerCount: 2 })).toEqual({
      mode: 'random',
      baseScore: 15,
      gameType: 'mahjong',
      playerCount: 2,
      variant: 'ermj',
    });
  });

  it('mahjongMatchPayload：variant 与 playerCount 错配抛错（assert 配对）', () => {
    expect(() => mahjongMatchPayload({ variant: 'ermj' })).toThrow(/错配/);
    expect(() => mahjongMatchPayload({ variant: 'ermj', playerCount: 4 })).toThrow(/错配/);
    expect(() => mahjongMatchPayload({ variant: 'xzdd', playerCount: 2 })).toThrow(/错配/);
    expect(() => assertMahjongVariantPlayerCount('ermj', 2, 't')).not.toThrow();
    expect(() => assertMahjongVariantPlayerCount(undefined, 4, 't')).not.toThrow();
  });

  it('mahjongJoinPayload：ermj 带 playerCount=2 + variant；4 人旧形状不新增 playerCount 键', () => {
    expect(mahjongJoinPayload('R1', 'ermj', 2)).toEqual({
      roomCode: 'R1',
      gameType: 'mahjong',
      playerCount: 2,
      variant: 'ermj',
    });
    expect(mahjongJoinPayload('R1', 'xlch')).toEqual({
      roomCode: 'R1',
      gameType: 'mahjong',
      variant: 'xlch',
    });
    expect('playerCount' in mahjongJoinPayload('R1')).toBe(false);
    expect(() => mahjongJoinPayload('R1', 'ermj')).toThrow(/错配/);
  });

  it('ermj oracle：响应窗口优先胡，其次杠/碰/吃（吃显式带 tiles），否则过', () => {
    const chi = view({
      variant: 'ermj',
      playerCount: 2,
      cardCounts: [0, 0],
      trustees: [false, false],
      lackSuits: [null, null],
      melds: [[], []],
      discards: [[], []],
      isOut: [false, false],
      state: 'claim',
      claimsForMe: [
        { claim: 'chi', tile: t(0, 3), tiles: [t(0, 1), t(0, 2)] },
        { claim: 'chi', tile: t(0, 3), tiles: [t(0, 2), t(0, 4)] },
        { claim: 'pass' },
      ],
    });
    expect(pickMahjongAction(chi)).toEqual({
      type: 'claim',
      claim: 'chi',
      tiles: [t(0, 1), t(0, 2)],
    });
    const gang = view({
      variant: 'ermj',
      playerCount: 2,
      state: 'claim',
      claimsForMe: [
        { claim: 'peng', tile: t(0, 3) },
        { claim: 'gang', tile: t(0, 3) },
        { claim: 'pass' },
      ],
    });
    expect(pickMahjongAction(gang)).toEqual({ type: 'claim', claim: 'gang' });
    const peng = view({
      variant: 'ermj',
      playerCount: 2,
      state: 'claim',
      claimsForMe: [{ claim: 'peng', tile: t(0, 3) }, { claim: 'pass' }],
    });
    expect(pickMahjongAction(peng)).toEqual({ type: 'claim', claim: 'peng' });
    const hu = view({
      variant: 'ermj',
      playerCount: 2,
      state: 'rob',
      claimsForMe: [{ claim: 'hu', tile: t(0, 3), fan: 8 }, { claim: 'pass' }],
    });
    expect(pickMahjongAction(hu)).toEqual({ type: 'claim', claim: 'hu' });
    const pass = view({
      variant: 'ermj',
      playerCount: 2,
      state: 'claim',
      claimsForMe: [{ claim: 'pass' }],
    });
    expect(pickMahjongAction(pass)).toEqual({ type: 'claim', claim: 'pass' });
  });

  it('ermj oracle：自摸回合优先暗杠/补杠（按手牌张数区分动作），否则出牌', () => {
    const concealed = view({
      variant: 'ermj',
      playerCount: 2,
      state: 'play',
      hand: [t(0, 1), t(0, 1), t(0, 1), t(0, 1), t(0, 2)],
      claimsForMe: [{ claim: 'gang', tile: t(0, 1) }],
    });
    expect(pickMahjongAction(concealed)).toEqual({
      type: 'concealedGang',
      tile: t(0, 1),
    });
    const added = view({
      variant: 'ermj',
      playerCount: 2,
      state: 'play',
      hand: [t(0, 1), t(0, 2)],
      claimsForMe: [{ claim: 'gang', tile: t(0, 1) }],
    });
    expect(pickMahjongAction(added)).toEqual({ type: 'addedGang', tile: t(0, 1) });
    const discard = view({
      variant: 'ermj',
      playerCount: 2,
      state: 'play',
      hand: [t(3, 1), t(0, 5)],
      claimsForMe: [],
    });
    expect(pickMahjongAction(discard)).toEqual({ type: 'discard', tile: t(3, 1) });
  });
});
