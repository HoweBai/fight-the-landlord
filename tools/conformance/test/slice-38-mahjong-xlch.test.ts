import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CHENGDU_RULES,
  type MahjongHuInfo,
  type MahjongPlayerView,
  type MahjongScoreEvent,
  type Tile,
} from '@fight-the-landlord/protocol';
import {
  balancesEnvelopeMatchesSettlement,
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

describe('slice-38 视图聚合（每座视图都携带全量 huInfos —— T35 复审 C2）', () => {
  it('四份相同的全量 huInfos 视图：huCountForSeat 只计一次（证伪「逐视图累加」的旧实现）', () => {
    const fullHistory = [huInfo(2), huInfo(0), huInfo(2)];
    const views = [0, 1, 2, 3].map(() => view({ huInfos: fullHistory.map((h) => ({ ...h, items: [] })) }));
    // 旧实现把 4 份全量视图逐份累加 ⇒ seat2 会得到 8；正确口径是单一历史 ⇒ 2。
    expect(huCountForSeat(views, 2)).toBe(2);
    expect(huCountForSeat(views, 0)).toBe(1);
    expect(huCountForSeat(views, 1)).toBe(0);
  });

  it('负对照：同一视图内的多条胡（不同牌/番/自摸）逐条计数，不做内容去重', () => {
    const fullHistory = [
      { ...huInfo(1), tile: t(0, 1), fan: 1 },
      { ...huInfo(1), tile: t(1, 9), fan: 2, selfDraw: false },
      { ...huInfo(3), tile: t(2, 5), fan: 3 },
    ];
    const views = [0, 1, 2, 3].map(() => view({ huInfos: fullHistory.map((h) => ({ ...h, items: [] })) }));
    expect(huCountForSeat(views, 1)).toBe(2);
    expect(huCountForSeat(views, 3)).toBe(1);
  });

  it('某一客户端视图更旧（缺最后一推）时取最长视图', () => {
    const full = [huInfo(2), huInfo(2)];
    const views = [view({ huInfos: full }), view({ huInfos: [full[0]!] })];
    expect(huCountForSeat(views, 2)).toBe(2);
  });

  it('unionHuSeats 去重升序（Set 语义不受全量视图影响）', () => {
    const full = [huInfo(2), huInfo(0)];
    const views = [view({ huInfos: full }), view({ huInfos: full.map((h) => ({ ...h, items: [] })) })];
    expect(unionHuSeats(views)).toEqual([0, 2]);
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
      // burn48：无付款人，只经 burn 列表截断（amount 与 burn 列表同值 = 90/90）。
      { kind: 'huazhu', seq: 7, seat: 3, amount: 90, mode: 'burn48', payees: [] },
    ];
    const expected = expectedWrittenOffAtZeroBalances(events, [{ seat: 3, amount: 90 }]);
    // seat0：hu 9 + transfer 4 + refund 3 = 16（huazhu 的 payEach 是 seat3 付给 seat0）；
    // seat1 无应扣；seat2：gang 2 + chajiao 16 = 18；
    // seat3：gang 2 + huazhu payEach 10 = 12（insufficientBalance）+ burn 90（flowerPigBurn）。
    expect(expected).toEqual([
      { seat: 0, amount: 16, reason: 'insufficientBalance' },
      { seat: 2, amount: 18, reason: 'insufficientBalance' },
      { seat: 3, amount: 12, reason: 'insufficientBalance' },
      { seat: 3, amount: 90, reason: 'flowerPigBurn' },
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

describe('slice-38 game.balances 信封版本（T35 复审 C1）', () => {
  it('正例：两信封同 version ⇒ 通过（payload 无 version）', () => {
    expect(
      balancesEnvelopeMatchesSettlement(
        { version: 7, payload: { balances: [] } },
        { version: 7, payload: { scoreChanges: [] } },
      ),
    ).toBe(true);
  });

  it('负例：payload 自带 version 且恰等于 settlement 信封，但 balances 信封缺失 ⇒ 拒绝（证伪旧实现读 payload.version）', () => {
    // 旧实现 balances.payload.version(7) === settlement.version(7) ⇒ 会误判通过。
    expect(balancesEnvelopeMatchesSettlement({ payload: { version: 7 } }, { version: 7 })).toBe(false);
  });

  it('负例：payload 自带 version 但 balances 信封 version 不同 ⇒ 拒绝', () => {
    expect(balancesEnvelopeMatchesSettlement({ version: 8, payload: { version: 7 } }, { version: 7 })).toBe(false);
  });

  it('正例：两信封相同即通过 —— payload.version 不同/缺失不参与（旧实现会误拒）', () => {
    expect(balancesEnvelopeMatchesSettlement({ version: 7, payload: { version: 99 } }, { version: 7 })).toBe(true);
    expect(balancesEnvelopeMatchesSettlement({ version: 7, payload: {} }, { version: 7 })).toBe(true);
  });

  it('负例：settlement 信封缺失 ⇒ 拒绝', () => {
    expect(balancesEnvelopeMatchesSettlement({ version: 7 }, undefined)).toBe(false);
    expect(balancesEnvelopeMatchesSettlement(null, { version: 7 })).toBe(false);
  });
});
