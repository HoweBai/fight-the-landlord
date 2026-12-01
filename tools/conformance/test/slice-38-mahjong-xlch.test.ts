import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CHENGDU_RULES,
  type MahjongHuInfo,
  type MahjongPlayerView,
  type MahjongScoreEvent,
  type Tile,
} from '@fight-the-landlord/protocol';
import {
  chooseXlchAction,
  expectedWrittenOffAtZeroBalances,
  huCountForSeat,
  pickKeepConnectionTile,
  pickXlchDiscard,
  seatIsHued,
  unionHuSeats,
} from '../src/slices/slice-38-mahjong-xlch';

/** slice-38 的纯策略/截断推导单测（不连真栈；真栈由 slice-38 本片覆盖）。 */
const t = (s: 0 | 1 | 2, r: number): Tile => ({ s, r });

function view(over: Partial<MahjongPlayerView> = {}): MahjongPlayerView {
  return {
    roomCode: 'MJ38',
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

const huInfo = (seat: number): MahjongHuInfo => ({
  seat,
  fromSeat: null,
  tile: t(0, 9),
  fan: 1,
  multiplier: 1,
  items: [],
  selfDraw: true,
});

describe('slice-38 出牌优先级（缺门 > hued lastDraw > keep-connection 启发式）', () => {
  it('hued 座位优先打 lastDrawTile（不打启发式/手牌）', () => {
    const v = view({
      variant: 'xlch',
      hand: [t(0, 1), t(0, 2), t(0, 3), t(1, 5), t(1, 6), t(2, 9)],
      lastDrawTile: t(2, 9),
      huInfos: [huInfo(0)],
    });
    expect(pickXlchDiscard(v)).toEqual(t(2, 9));
  });

  it('缺门牌优先于 hued lastDrawTile', () => {
    const v = view({
      variant: 'xlch',
      hand: [t(0, 1), t(2, 3), t(1, 5), t(1, 6)],
      lackSuits: [2, null, null, null],
      lastDrawTile: t(0, 9),
      huInfos: [huInfo(0)],
    });
    expect(pickXlchDiscard(v)).toEqual(t(2, 3));
  });

  it('非 hued 的 xlch 视图用 keep-connection：打最孤立的牌（不是 hand[0]）', () => {
    // hand[0] = 3万 本身有相邻；5筒 与 9条 都孤立，平局低点数优先 ⇒ 5筒。
    const v = view({
      variant: 'xlch',
      hand: [t(0, 3), t(0, 4), t(0, 5), t(1, 5), t(2, 9)],
    });
    expect(pickXlchDiscard(v)).toEqual(t(1, 5));
    expect(pickXlchDiscard(v)).not.toEqual(t(0, 3));
  });

  it('xzdd/缺省视图仍回落 hand[0]（旧路径零变化）', () => {
    const hand = [t(0, 3), t(0, 4), t(0, 5), t(1, 5)];
    expect(pickXlchDiscard(view({ hand }))).toEqual(t(0, 3));
    expect(pickXlchDiscard(view({ hand, variant: 'xzdd' }))).toEqual(t(0, 3));
    expect(seatIsHued(view({ variant: 'xzdd', huInfos: [huInfo(0)] }))).toBe(false);
  });

  it('pickKeepConnectionTile：对子/相邻计分——孤张优先打出', () => {
    const hand = [t(0, 1), t(0, 1), t(1, 4), t(1, 5), t(2, 9)];
    expect(pickKeepConnectionTile(hand)).toEqual(t(2, 9));
  });
});

describe('slice-38 响应窗口：胡 >（非 hued）碰 > 过', () => {
  it('能胡就胡（优先于碰）', () => {
    const v = view({
      variant: 'xlch',
      state: 'claim',
      claimsForMe: [{ claim: 'hu', tile: t(0, 1) }, { claim: 'peng', tile: t(0, 1) }, { claim: 'pass' }],
    });
    expect(chooseXlchAction(v)).toEqual({ type: 'claim', claim: 'hu' });
  });

  it('非 hued 有碰无胡 ⇒ 认碰', () => {
    const v = view({
      variant: 'xlch',
      state: 'claim',
      claimsForMe: [{ claim: 'peng', tile: t(0, 1) }, { claim: 'pass' }],
    });
    expect(chooseXlchAction(v)).toEqual({ type: 'claim', claim: 'peng' });
  });

  it('hued 座位即使见到碰也只会过（D9：已胡者禁碰）', () => {
    const v = view({
      variant: 'xlch',
      state: 'claim',
      huInfos: [huInfo(0)],
      claimsForMe: [{ claim: 'peng', tile: t(0, 1) }, { claim: 'pass' }],
    });
    expect(chooseXlchAction(v)).toEqual({ type: 'claim', claim: 'pass' });
  });

  it('rob（抢杠）窗口无碰可选：只胡/过', () => {
    const v = view({
      variant: 'xlch',
      state: 'rob',
      claimsForMe: [{ claim: 'pass' }],
    });
    expect(chooseXlchAction(v)).toEqual({ type: 'claim', claim: 'pass' });
  });

  it('play 窗口能自摸就 selfDrawHu，否则按出牌优先级', () => {
    const hu = view({
      variant: 'xlch',
      state: 'play',
      hand: [t(0, 1), t(0, 1)],
      claimsForMe: [{ claim: 'hu', tile: t(0, 1) }],
    });
    expect(chooseXlchAction(hu)).toEqual({ type: 'selfDrawHu' });
    const discard = view({ variant: 'xlch', state: 'play', hand: [t(0, 3), t(0, 4)] });
    expect(chooseXlchAction(discard)).toEqual({ type: 'discard', tile: t(0, 3) });
  });
});

describe('slice-38 视图聚合', () => {
  it('unionHuSeats 去重升序；huCountForSeat 按座位计次', () => {
    const views = [
      view({ huInfos: [huInfo(2), huInfo(0)] }),
      view({ huInfos: [huInfo(2), huInfo(3)] }),
    ];
    expect(unionHuSeats(views)).toEqual([0, 2, 3]);
    expect(huCountForSeat(views, 2)).toBe(2);
    expect(huCountForSeat(views, 1)).toBe(0);
  });
});

describe('slice-38 expectedWrittenOffAtZeroBalances（全座余额 0 的逐笔截断）', () => {
  it('六类事件 + burn 逐座合并、座位升序、座内 reason 顺序固定', () => {
    const events: MahjongScoreEvent[] = [
      { kind: 'hu', seq: 1, seat: 1, fromSeat: 0, fan: 1, multiplier: 1, items: [], payers: [{ seat: 0, amount: 9 }] },
      { kind: 'gang', seq: 2, seat: 0, gang: 'melded', tile: t(0, 1), payers: [{ seat: 2, amount: 2 }, { seat: 3, amount: 2 }] },
      { kind: 'transfer', seq: 3, ref: 0, fromSeat: 0, toSeat: 1, amount: 4, reason: 'gangShoot' },
      { kind: 'refund', seq: 4, ref: 0, fromSeat: 0, toSeats: [{ seat: 1, amount: 3 }], reason: 'notReady' },
      { kind: 'chajiao', seq: 5, fromSeat: 2, toSeat: 1, amount: 16, fan: 1 },
      { kind: 'huazhu', seq: 6, seat: 3, amount: 10, mode: 'payEach', payees: [{ seat: 0, amount: 10 }] },
      // burn48：无付款人，只经 burn 列表截断。
      { kind: 'huazhu', seq: 7, seat: 3, amount: 90, mode: 'burn48', payees: [] },
    ];
    const expected = expectedWrittenOffAtZeroBalances(events, [{ seat: 3, amount: 50 }]);
    // seat0：hu 9 + transfer 4 + refund 3 = 16（huazhu 的 payEach 是 seat3 付给 seat0）；
    // seat1 无应扣；seat2：gang 2 + chajiao 16 = 18；
    // seat3：gang 2 + huazhu payEach 10 = 12（insufficientBalance）+ burn 50（flowerPigBurn）。
    expect(expected).toEqual([
      { seat: 0, amount: 16, reason: 'insufficientBalance' },
      { seat: 2, amount: 18, reason: 'insufficientBalance' },
      { seat: 3, amount: 12, reason: 'insufficientBalance' },
      { seat: 3, amount: 50, reason: 'flowerPigBurn' },
    ]);
  });

  it('零金额/负金额不产生条目；空事件 ⇒ 空数组（含 burn48 无 burn 列表）', () => {
    const burnOnly = expectedWrittenOffAtZeroBalances(
      [{ kind: 'huazhu', seq: 1, seat: 0, amount: 0, mode: 'burn48', payees: [] }],
      [],
    );
    expect(burnOnly).toEqual([]);
    expect(expectedWrittenOffAtZeroBalances([], [])).toEqual([]);
    const negative: MahjongScoreEvent[] = [
      { kind: 'chajiao', seq: 1, fromSeat: 0, toSeat: 1, amount: -5, fan: 1 },
    ];
    expect(expectedWrittenOffAtZeroBalances(negative, [])).toEqual([]);
  });
});
