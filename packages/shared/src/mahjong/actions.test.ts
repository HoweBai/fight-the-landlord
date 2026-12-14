import { describe, expect, it } from 'vitest';
import { ProtocolError } from '@fight-the-landlord/protocol';
import type { MahjongHuInfo, MahjongVariant, Tile } from '@fight-the-landlord/protocol';
import { createMahjongDeck } from './deck';
import { createMahjongSession, finishMahjong } from './session';
import { applyMahjongAction, autoAction, timeoutMahjong } from './actions';
import { DEFAULT_CHENGDU_RULES } from './rules';
import { settleMahjong } from './settle';

const t = (s: 0 | 1 | 2, r: number): Tile => ({ s, r });
const ranks = (s: 0 | 1 | 2, rs: number[]): Tile[] => rs.map((r) => t(s, r));

function makeGame(
  hands: Tile[][],
  currentPlayer = 0,
  rules = DEFAULT_CHENGDU_RULES,
  variant?: MahjongVariant,
) {
  const s = createMahjongSession({
    roomCode: 'R',
    baseScore: 10,
    players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isBot: false })),
    rules,
    random: () => 0,
    testWall: createMahjongDeck(),
    ...(variant === undefined ? {} : { variant }),
  });
  s.players.forEach((p, i) => {
    p.hand = [...hands[i]!];
    p.lackSuit = 2; // 缺条
    p.exchangePick = [];
    p.isOut = false;
    p.hu = null;
  });
  s.wall = createMahjongDeck().slice(52);
  s.wallCount = s.wall.length;
  s.state = 'play';
  s.currentPlayer = currentPlayer;
  s.windowId = 'turn:1';
  s.windowSeq = 1;
  s.lastDraw = null;
  s.lastDiscard = null;
  s.pendingClaims = null;
  return s;
}

describe('mahjong exchange/lack flow', () => {
  it('换三张 → 定缺 → 庄家摸第 14 张', () => {
    let s = createMahjongSession({
      roomCode: 'R',
      baseScore: 10,
      players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isBot: false })),
      rules: DEFAULT_CHENGDU_RULES,
      random: () => 0,
      testWall: createMahjongDeck(),
    });
    expect(s.state).toBe('exchange');
    for (const seat of [0, 1, 2, 3]) {
      s = applyMahjongAction(s, seat, autoAction(s, seat), () => 0);
    }
    expect(s.state).toBe('lack');
    expect(s.players.every((p) => p.hand.length === 13)).toBe(true);
    for (const seat of [0, 1, 2, 3]) {
      s = applyMahjongAction(s, seat, autoAction(s, seat), () => 0);
    }
    expect(s.state).toBe('play');
    expect(s.players[s.dealerSeat]!.hand.length).toBe(14);
    expect(s.wall.length).toBe(55);
  });

  it('超时自动完成换三张/定缺', () => {
    let s = createMahjongSession({
      roomCode: 'R',
      baseScore: 10,
      players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isBot: false })),
      rules: DEFAULT_CHENGDU_RULES,
      random: () => 0,
      testWall: createMahjongDeck(),
    });
    s = timeoutMahjong(s, () => 0);
    expect(s.state).toBe('lack');
    s = timeoutMahjong(s, () => 0);
    expect(s.state).toBe('play');
  });

  it('exchangeResult 快照：最后一家提交时写入（每座 3 张 + 方向）', () => {
    let s = createMahjongSession({
      roomCode: 'R',
      baseScore: 10,
      players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isBot: false })),
      rules: DEFAULT_CHENGDU_RULES,
      random: () => 0,
      testWall: createMahjongDeck(),
    });
    const submitted: Tile[][] = [];
    for (const seat of [0, 1, 2]) {
      const action = autoAction(s, seat);
      expect(action.type).toBe('exchange');
      if (action.type === 'exchange') submitted.push(action.tiles);
      s = applyMahjongAction(s, seat, action, () => 0);
      expect(s.state).toBe('exchange');
      expect(s.exchangeResult).toBeUndefined();
    }
    const last = autoAction(s, 3);
    expect(last.type).toBe('exchange');
    if (last.type === 'exchange') submitted.push(last.tiles);
    const prev = s;
    s = applyMahjongAction(s, 3, last, () => 0);
    expect(s.state).toBe('lack');
    expect(prev.exchangeResult).toBeUndefined();
    expect(s.exchangeResult).toEqual({ direction: 'clockwise', picks: submitted });
    expect(s.exchangeDirection).toBe('clockwise');
  });

  it('exchangeResult 快照：超时自动换牌路径同样写入，且持久到 lack 之后', () => {
    let s = createMahjongSession({
      roomCode: 'R',
      baseScore: 10,
      players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isBot: false })),
      rules: DEFAULT_CHENGDU_RULES,
      random: () => 0,
      testWall: createMahjongDeck(),
    });
    s = timeoutMahjong(s, () => 0);
    expect(s.state).toBe('lack');
    expect(s.exchangeResult?.picks.map((p) => p.length)).toEqual([3, 3, 3, 3]);
    expect(s.exchangeResult?.direction).toBe('clockwise');
    s = timeoutMahjong(s, () => 0);
    expect(s.state).toBe('play');
    expect(s.exchangeResult?.picks.map((p) => p.length)).toEqual([3, 3, 3, 3]);
  });
});

describe('mahjong discard/claim/settle', () => {
  const waiting = [...ranks(0, [1, 2, 3, 4, 5, 6, 7, 8, 9]), ...ranks(1, [1, 1, 2, 3])];
  const discarder = [t(1, 4), ...ranks(0, [1, 1, 2, 2, 3, 3, 5, 5, 6, 6, 7, 7])];
  const junk = ranks(0, [1, 2, 3, 4, 5, 6, 7, 8, 9, 1, 2, 3, 4]);

  it('点炮胡：候选、胡事件、离场、下一家摸牌', () => {
    let s = makeGame([discarder, waiting, junk, junk], 0);
    s = applyMahjongAction(s, 0, { type: 'discard', tile: t(1, 4) }, () => 0);
    expect(s.state).toBe('claim');
    expect(s.pendingClaims?.candidates).toContain(1);
    s = applyMahjongAction(s, 1, { type: 'claim', claim: 'hu' }, () => 0);
    expect(s.players[1]!.isOut).toBe(true);
    expect(s.players[1]!.hu?.fromSeat).toBe(0);
    const hu = s.scoreEvents.find((e) => e.kind === 'hu');
    expect(hu).toBeTruthy();
    expect(s.state === 'play' || s.state === 'ended').toBe(true);
  });

  it('结算事件账零和；点炮者付赢家', () => {
    let s = makeGame([discarder, waiting, junk, junk], 0);
    s = applyMahjongAction(s, 0, { type: 'discard', tile: t(1, 4) }, () => 0);
    s = applyMahjongAction(s, 1, { type: 'claim', claim: 'hu' }, () => 0);
    s.endReason = 'threeWinners';
    s.liuju = false;
    const ended = finishMahjong(s, Date.now());
    const result = settleMahjong(ended);
    expect(result.scoreChanges.reduce((a, b) => a + b.delta, 0)).toBe(0);
    const hu = result.events.find((e) => e.kind === 'hu');
    expect(hu).toBeTruthy();
    expect(result.winnerSeats).toContain(1);
  });

  it('最后四张强胡：pass 被拒', () => {
    let s = makeGame([discarder, waiting, junk, junk], 0);
    s.wall = s.wall.slice(0, 3);
    s.wallCount = 3;
    s = applyMahjongAction(s, 0, { type: 'discard', tile: t(1, 4) }, () => 0);
    expect(() => applyMahjongAction(s, 1, { type: 'claim', claim: 'pass' }, () => 0)).toThrow(/能胡必胡/);
  });
});

describe('杠上炮：呼叫转移 / 退回', () => {
  // p0 暗杠 5筒 → 补牌 4筒 → 打 4筒；p1 手牌听 4筒。
  const gangHand = [...ranks(1, [5, 5, 5, 5]), ...ranks(0, [1, 2, 3, 4, 5, 6, 7, 8, 9])];
  const waiting4 = [...ranks(0, [1, 2, 3, 4, 5, 6, 7, 8, 9]), ...ranks(1, [1, 1, 2, 3])];
  const junk = ranks(0, [1, 2, 3, 4, 5, 6, 7, 8, 9, 1, 2, 3, 4]);

  function gangShoot(rules = DEFAULT_CHENGDU_RULES) {
    let s = makeGame([gangHand, waiting4, junk, junk], 0, rules);
    s.wall = [t(1, 4), ...createMahjongDeck().slice(52)];
    s.wallCount = s.wall.length;
    s = applyMahjongAction(s, 0, { type: 'concealedGang', tile: t(1, 5) }, () => 0);
    s = applyMahjongAction(s, 0, { type: 'discard', tile: t(1, 4) }, () => 0);
    s = applyMahjongAction(s, 1, { type: 'claim', claim: 'hu' }, () => 0);
    return s;
  }

  it('toEachWinner：杠分全额转给每个赢家（事件顺序在胡之前）', () => {
    const s = gangShoot();
    const gang = s.scoreEvents.find((e) => e.kind === 'gang')!;
    expect(gang.kind).toBe('gang');
    // 暗杠：其余 3 家各 2×底 = 20 ⇒ 总 60。
    const total = gang.kind === 'gang' ? gang.payers.reduce((a, p) => a + p.amount, 0) : 0;
    expect(total).toBe(60);
    const transferIdx = s.scoreEvents.findIndex(
      (e) => e.kind === 'transfer' && e.ref === gang.seq,
    );
    const huIdx = s.scoreEvents.findIndex((e) => e.kind === 'hu');
    expect(transferIdx).toBeGreaterThan(-1);
    expect(transferIdx).toBeLessThan(huIdx);
    const transfer = s.scoreEvents[transferIdx]!;
    expect(transfer).toMatchObject({
      kind: 'transfer',
      fromSeat: 0,
      toSeat: 1,
      amount: 60,
      reason: 'gangShoot',
    });
    const hu = s.scoreEvents.find((e) => e.kind === 'hu');
    expect(hu && hu.kind === 'hu' ? hu.items.join('|') : '').toContain('杠上炮');
  });

  it('none：杠分退回原付款人（shootAfterGang），不产生转移', () => {
    const s = gangShoot({ ...DEFAULT_CHENGDU_RULES, gangTransfer: 'none' });
    const gang = s.scoreEvents.find((e) => e.kind === 'gang')!;
    const refund = s.scoreEvents.find((e) => e.kind === 'refund' && e.ref === gang.seq);
    expect(refund).toMatchObject({ kind: 'refund', reason: 'shootAfterGang', fromSeat: 0 });
    if (refund?.kind === 'refund') {
      expect(refund.toSeats.map((x) => x.amount)).toEqual([20, 20, 20]);
    }
    expect(s.scoreEvents.some((e) => e.kind === 'transfer')).toBe(false);
  });

  it('荒庄退税不得重复退已转移/已退回的杠分', () => {
    const s = gangShoot();
    s.endReason = 'wallEmpty';
    s.liuju = true;
    const resulted = settleMahjong(finishMahjong(s, Date.now()));
    const gang = resulted.events.find((e) => e.kind === 'gang')!;
    const refs = resulted.events.filter(
      (e) => (e.kind === 'transfer' || e.kind === 'refund') && e.ref === gang.seq,
    );
    expect(refs).toHaveLength(1);
    expect(resulted.events.every((e) => !(e.kind === 'refund' && e.reason === 'notReady' && e.ref === gang.seq))).toBe(true);
  });
});

describe('整局自动推进（超时/托管同一条自动决策）', () => {
  it('从发牌到结束：状态机不卡死，结算零和且事件账可重算', () => {
    let s = createMahjongSession({
      roomCode: 'AUTO',
      baseScore: 1,
      players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isBot: true })),
      rules: DEFAULT_CHENGDU_RULES,
      random: () => 0,
      testWall: createMahjongDeck(),
    });
    let guard = 0;
    while (s.state !== 'ended' && guard < 2000) {
      s = timeoutMahjong(s, () => 0);
      guard += 1;
    }
    expect(s.state, `状态机在 ${guard} 步后仍未结束`).toBe('ended');
    const result = settleMahjong(s);
    expect(result.scoreChanges.reduce((a, b) => a + b.delta, 0)).toBe(0);
    // 事件账独立重算必须与 scoreChanges 一致（资金层截断前的前置）。
    const deltas = [0, 0, 0, 0];
    for (const e of result.events) {
      if (e.kind === 'gang' || e.kind === 'hu') {
        for (const p of e.payers) {
          deltas[p.seat]! -= p.amount;
          deltas[e.seat]! += p.amount;
        }
      } else if (e.kind === 'transfer') {
        deltas[e.fromSeat]! -= e.amount;
        deltas[e.toSeat]! += e.amount;
      } else if (e.kind === 'refund') {
        for (const p of e.toSeats) {
          deltas[e.fromSeat]! -= p.amount;
          deltas[p.seat]! += p.amount;
        }
      } else if (e.kind === 'chajiao') {
        deltas[e.fromSeat]! -= e.amount;
        deltas[e.toSeat]! += e.amount;
      } else if (e.kind === 'huazhu' && e.mode === 'payEach') {
        for (const p of e.payees) {
          deltas[e.seat]! -= p.amount;
          deltas[p.seat]! += p.amount;
        }
      }
    }
    expect(result.scoreChanges.map((c) => c.delta)).toEqual(deltas);
  });
});

describe('缺门与抢杠边界', () => {
  it('缺门牌不能暗杠（即使手上有 4 张）', () => {
    const hand = [t(0, 1), t(0, 1), t(0, 1), t(0, 1), ...ranks(1, [2, 3, 4, 5, 6, 7, 8, 9, 1])];
    const s = makeGame([hand, ranks(0, [1, 2, 3, 4, 5, 6, 7, 8, 9, 1, 2, 3, 4]), ranks(0, [1, 2, 3, 4, 5, 6, 7, 8, 9, 1, 2, 3, 4]), ranks(0, [1, 2, 3, 4, 5, 6, 7, 8, 9, 1, 2, 3, 4])], 0);
    s.players[0]!.lackSuit = 0; // 缺万
    expect(() => applyMahjongAction(s, 0, { type: 'concealedGang', tile: t(0, 1) }, () => 0)).toThrow(
      /缺门牌不能杠/,
    );
  });

  it('抢杠一炮多响：两个赢家都能胡（物理牌只移除一次）', () => {
    const p0 = [t(1, 7), ...ranks(0, [1, 2, 3, 4, 5, 6, 7, 8, 9])];
    const wait7 = [...ranks(0, [1, 2, 3, 4, 5, 6, 7, 8, 9]), ...ranks(1, [4, 5, 6]), t(1, 7)];
    const junk = ranks(0, [1, 2, 3, 4, 5, 6, 7, 8, 9, 1, 2, 3, 4]);
    let s = makeGame([p0, wait7, wait7, junk], 0);
    s.players[0]!.melds = [{ kind: 'peng', tiles: [t(1, 7), t(1, 7), t(1, 7)], fromSeat: 1 }];
    s = applyMahjongAction(s, 0, { type: 'addedGang', tile: t(1, 7) }, () => 0);
    expect(s.state).toBe('claim');
    expect(s.pendingClaims?.kind).toBe('rob');
    s = applyMahjongAction(s, 1, { type: 'claim', claim: 'hu' }, () => 0);
    s = applyMahjongAction(s, 2, { type: 'claim', claim: 'hu' }, () => 0);
    const ended = s;
    expect(ended.players[1]!.isOut).toBe(true);
    expect(ended.players[2]!.isOut).toBe(true);
    // 抢杠窗口不继承杠后补牌标志 ⇒ 不额外算杠上炮。
    const hu2 = ended.scoreEvents.filter((e) => e.kind === 'hu');
    expect(hu2).toHaveLength(2);
    for (const e of hu2) {
      if (e.kind === 'hu') expect(e.items.join('|')).not.toContain('杠上炮');
    }
  });
});

describe('endReason 修复 + 结算新字段', () => {
  it('wallEmptyWithHu：墙空但有人已胡 → 不生成 wallEmpty 专属事件', () => {
    let s = makeGame([
      ranks(0, [1, 2, 3, 4, 5, 6, 7, 8, 9]),
      ranks(1, [1, 2, 3, 4, 5, 6, 7, 8, 9]),
      ranks(1, [1, 2, 3, 4, 5, 6, 7, 8, 9]),
      ranks(1, [1, 2, 3, 4, 5, 6, 7, 8, 9]),
    ], 0);
    // 手动让 seat 1 胡了（双写 huHistory 以维持会话不变量；settle 用 isHued）
    s.players[1]!.isOut = true;
    s.players[1]!.hu = {
      seat: 1,
      fromSeat: null,
      tile: t(0, 1),
      fan: 1,
      multiplier: 1,
      items: ['平胡+1'],
      selfDraw: true,
    };
    s.players[1]!.huHistory.push(s.players[1]!.hu!);
    s.scoreEvents.push({
      kind: 'hu',
      seq: 1,
      seat: 1,
      fromSeat: null,
      fan: 1,
      multiplier: 1,
      payers: [
        { seat: 0, amount: 20 },
        { seat: 2, amount: 20 },
        { seat: 3, amount: 20 },
      ],
      items: ['平胡+1'],
    });
    // wall 空
    s.wall = [];
    s.wallCount = 0;
    s.state = 'ended';
    s.endReason = 'wallEmptyWithHu';
    s.liuju = false;
    s = finishMahjong(s, Date.now());
    const result = settleMahjong(s);
    expect(result.endReason).toBe('wallEmptyWithHu');
    expect(result.liuju).toBe(false);
    expect(result.events.filter((e) => e.kind === 'chajiao')).toHaveLength(0);
    expect(result.events.filter((e) => e.kind === 'huazhu')).toHaveLength(0);
    expect(result.events.filter((e) => e.kind === 'refund')).toHaveLength(0);
  });

  it('wallEmpty：墙空且无人胡 → liuju=true, 生成 wallEmpty 专属事件', () => {
    let s = makeGame([
      ranks(0, [1, 2, 3, 4, 5, 6, 7, 8, 9]),
      ranks(1, [1, 2, 3, 4, 5, 6, 7, 8, 9]),
      ranks(1, [1, 2, 3, 4, 5, 6, 7, 8, 9]),
      ranks(1, [1, 2, 3, 4, 5, 6, 7, 8, 9]),
    ], 0);
    // wall 空，无人胡
    s.wall = [];
    s.wallCount = 0;
    s.state = 'ended';
    s.endReason = 'wallEmpty';
    s.liuju = true;
    s = finishMahjong(s, Date.now());
    const result = settleMahjong(s);
    expect(result.endReason).toBe('wallEmpty');
    expect(result.liuju).toBe(true);
  });

  it('settleMahjong 返回 revealedHands / meldsBySeat / lackSuits / rulesPreset', () => {
    let s = makeGame([
      ranks(0, [1, 2, 3, 4, 5, 6, 7, 8, 9]),
      ranks(1, [1, 2, 3, 4, 5, 6, 7, 8, 9]),
      ranks(1, [1, 2, 3, 4, 5, 6, 7, 8, 9]),
      ranks(1, [1, 2, 3, 4, 5, 6, 7, 8, 9]),
    ], 0);
    // 让 seat 1 胡了（双写 huHistory 以维持会话不变量；settle 用 isHued）
    const huTile = t(0, 1);
    s.players[1]!.isOut = true;
    s.players[1]!.hu = {
      seat: 1,
      fromSeat: null,
      tile: huTile,
      fan: 1,
      multiplier: 1,
      items: ['平胡+1'],
      selfDraw: true,
    };
    s.players[1]!.huHistory.push(s.players[1]!.hu!);
    s.scoreEvents.push({
      kind: 'hu',
      seq: 1,
      seat: 1,
      fromSeat: null,
      fan: 1,
      multiplier: 1,
      payers: [
        { seat: 0, amount: 20 },
        { seat: 2, amount: 20 },
        { seat: 3, amount: 20 },
      ],
      items: ['平胡+1'],
    });
    // seat 2 有一个碰
    s.players[2]!.melds.push({ kind: 'peng', tiles: ranks(1, [5, 5, 5]), fromSeat: 1 });
    s.state = 'ended';
    s.endReason = 'threeWinners';
    s = finishMahjong(s, Date.now());
    const result = settleMahjong(s);

    // revealedHands
    expect(result.revealedHands).toBeDefined();
    expect(result.revealedHands).toHaveLength(1);
    expect(result.revealedHands![0]!.seat).toBe(1);
    expect(result.revealedHands![0]!.huTile).toEqual(huTile);
    // 手牌应该已排序
    const hand = result.revealedHands![0]!.tiles;
    for (let i = 1; i < hand.length; i += 1) {
      expect(hand[i]!.s * 10 + hand[i]!.r).toBeGreaterThanOrEqual(
        hand[i - 1]!.s * 10 + hand[i - 1]!.r,
      );
    }

    // meldsBySeat：全部 4 座，seat 升序
    expect(result.meldsBySeat).toHaveLength(4);
    for (let i = 0; i < 4; i += 1) expect(result.meldsBySeat![i]!.seat).toBe(i);
    expect(result.meldsBySeat![2]!.melds).toHaveLength(1);
    expect(result.meldsBySeat![2]!.melds[0]!.kind).toBe('peng');

    // lackSuits：4 座都有定缺
    expect(result.lackSuits).toHaveLength(4);
    expect(result.lackSuits!.every((l) => l === 2)).toBe(true);

    // rulesPreset
    expect(result.rulesPreset).toBe('chengdu');
  });
});

describe('血流成河（xlch）：多胡、牌归属与终局', () => {
  // 万 1-9 + 筒 1,1,1 + 筒 4 单张 ⇒ 听筒 4（摸到第 2 张筒 4 = 4 副 + 对）。
  const wait4 = [...ranks(0, [1, 2, 3, 4, 5, 6, 7, 8, 9]), ...ranks(1, [1, 1, 1, 4])];
  // 听筒 7：万 1-9 + 筒 4,5,6 + 筒 7。
  const wait7 = [...ranks(0, [1, 2, 3, 4, 5, 6, 7, 8, 9]), ...ranks(1, [4, 5, 6]), t(1, 7)];
  const junk = ranks(0, [1, 2, 3, 4, 5, 6, 7, 8, 9, 1, 2, 3, 4]);
  const discardable = (tile: Tile): Tile[] => [
    tile,
    ...ranks(0, [1, 1, 2, 2, 3, 3, 5, 5, 6, 6, 7, 7]),
  ];
  const huInfo = (seat: number, tile: Tile = t(0, 1)): MahjongHuInfo => ({
    seat,
    fromSeat: null,
    tile,
    fan: 1,
    multiplier: 1,
    items: ['平胡+1'],
    selfDraw: true,
  });

  it('自摸：isOut=false、huHistory=1、手牌回到冻结张数、对局继续', () => {
    let s = makeGame([wait4, junk, junk, junk], 0, DEFAULT_CHENGDU_RULES, 'xlch');
    s.lastDraw = { seat: 0, tile: t(1, 4), fromKong: false };
    s.players[0]!.hand.push(t(1, 4)); // drawFor 后的第 14 张
    s = applyMahjongAction(s, 0, { type: 'selfDrawHu' }, () => 0);

    const p0 = s.players[0]!;
    expect(p0.isOut).toBe(false);
    expect(s.players.every((p) => !p.isOut)).toBe(true);
    expect(p0.huHistory).toHaveLength(1);
    expect(p0.hu).toBe(p0.huHistory[0]);
    expect(p0.hu?.selfDraw).toBe(true);
    // 移出刚摸的那张 ⇒ 回到 13 张；原来那张筒 4 仍在。
    expect(p0.hand).toHaveLength(13);
    expect(p0.hand.filter((x) => x.s === 1 && x.r === 4)).toHaveLength(1);
    // 对局继续：下家摸牌。
    expect(s.state).toBe('play');
    expect(s.currentPlayer).toBe(1);
    expect(s.lastDraw?.seat).toBe(1);
    const hu = s.scoreEvents.find((e) => e.kind === 'hu');
    expect(hu && hu.kind === 'hu' ? hu.payers.map((p) => p.seat) : []).toEqual([1, 2, 3]);
  });

  it('同一座二次自摸：huHistory=2，hu 镜像 = 最后一条（首条不被原地改写）', () => {
    const first = huInfo(0, t(0, 9));
    let s = makeGame([wait4, junk, junk, junk], 0, DEFAULT_CHENGDU_RULES, 'xlch');
    s.players[0]!.huHistory.push(first);
    s.players[0]!.hu = first;
    s.lastDraw = { seat: 0, tile: t(1, 4), fromKong: false };
    s.players[0]!.hand.push(t(1, 4));
    s = applyMahjongAction(s, 0, { type: 'selfDrawHu' }, () => 0);

    const p0 = s.players[0]!;
    expect(p0.isOut).toBe(false);
    expect(p0.huHistory).toHaveLength(2);
    expect(p0.huHistory[0]).toEqual(first);
    expect(p0.hu).toBe(p0.huHistory[1]);
    expect(p0.hu?.tile).toEqual(t(1, 4));
  });

  it('点炮：赢家手牌不加牌、来源弃牌移除、下家=放炮者下家摸牌', () => {
    let s = makeGame([discardable(t(1, 4)), junk, wait4, junk], 0, DEFAULT_CHENGDU_RULES, 'xlch');
    s = applyMahjongAction(s, 0, { type: 'discard', tile: t(1, 4) }, () => 0);
    expect(s.state).toBe('claim');
    expect(s.pendingClaims?.candidates).toEqual([2]);
    s = applyMahjongAction(s, 2, { type: 'claim', claim: 'hu' }, () => 0);

    const p2 = s.players[2]!;
    expect(p2.hand).toEqual(wait4); // 胡的那张不进入赢家手牌
    expect(p2.isOut).toBe(false);
    expect(p2.huHistory).toHaveLength(1);
    expect(p2.hu).toBe(p2.huHistory[0]);
    expect(p2.hu?.fromSeat).toBe(0);
    expect(s.players[0]!.discards).toEqual([]); // 被胡的弃牌离开牌局
    expect(s.state).toBe('play');
    expect(s.currentPlayer).toBe(1); // 放炮者下家摸牌（不是赢家）
    expect(s.players[1]!.hand).toHaveLength(14);
  });

  it('抢杠：被抢者手牌 -1、赢家手牌不变、杠未成立、对局继续', () => {
    const konger = [t(1, 7), ...ranks(0, [1, 2, 3, 4, 5, 6, 7, 8, 9])]; // 手 10 + 碰 3
    let s = makeGame([konger, junk, wait7, junk], 0, DEFAULT_CHENGDU_RULES, 'xlch');
    s.players[0]!.melds = [{ kind: 'peng', tiles: [t(1, 7), t(1, 7), t(1, 7)], fromSeat: 1 }];
    s = applyMahjongAction(s, 0, { type: 'addedGang', tile: t(1, 7) }, () => 0);
    expect(s.state).toBe('claim');
    expect(s.pendingClaims?.kind).toBe('rob');
    s = applyMahjongAction(s, 2, { type: 'claim', claim: 'hu' }, () => 0);

    expect(s.players[0]!.hand).toEqual(ranks(0, [1, 2, 3, 4, 5, 6, 7, 8, 9]));
    expect(s.players[0]!.melds[0]!.kind).toBe('peng'); // 补杠不成立
    expect(s.scoreEvents.some((e) => e.kind === 'gang')).toBe(false);
    expect(s.players[2]!.hand).toEqual(wait7); // 赢家手牌不变
    expect(s.players[2]!.isOut).toBe(false);
    expect(s.players[2]!.huHistory).toHaveLength(1);
    expect(s.state).toBe('play');
    expect(s.currentPlayer).toBe(1); // 被抢者下家摸牌
  });

  it('点炮多响：只有第一赢家删来源弃牌（不误删更早的同型弃牌）', () => {
    let s = makeGame([discardable(t(1, 7)), junk, wait7, wait7], 0, DEFAULT_CHENGDU_RULES, 'xlch');
    s.players[0]!.discards.push(t(1, 7)); // 更早一张同型弃牌
    s = applyMahjongAction(s, 0, { type: 'discard', tile: t(1, 7) }, () => 0);
    expect(s.pendingClaims?.candidates).toEqual([2, 3]);
    s = applyMahjongAction(s, 2, { type: 'claim', claim: 'hu' }, () => 0);
    s = applyMahjongAction(s, 3, { type: 'claim', claim: 'hu' }, () => 0);

    expect(s.players[2]!.huHistory).toHaveLength(1);
    expect(s.players[3]!.huHistory).toHaveLength(1);
    expect(s.players[2]!.hand).toEqual(wait7);
    expect(s.players[3]!.hand).toEqual(wait7);
    // 两张同型弃牌只删一张（刚打出的那张），更早那张保留。
    expect(s.players[0]!.discards).toEqual([t(1, 7)]);
    expect(s.state).toBe('play');
    expect(s.currentPlayer).toBe(1); // 放炮者下家摸牌
  });

  it('墙空有赢家 ⇒ wallEmptyWithHu（liuju=false、winnerSeats 含已胡座）', () => {
    let s = makeGame([discardable(t(1, 4)), junk, wait4, junk], 0, DEFAULT_CHENGDU_RULES, 'xlch');
    s.wall = [];
    s.wallCount = 0;
    s = applyMahjongAction(s, 0, { type: 'discard', tile: t(1, 4) }, () => 0);
    expect(s.state).toBe('claim');
    s = applyMahjongAction(s, 2, { type: 'claim', claim: 'hu' }, () => 0);

    expect(s.state).toBe('ended');
    expect(s.endReason).toBe('wallEmptyWithHu');
    expect(s.winnerSeats).toEqual([2]);
    expect(s.liuju).toBe(false);
  });

  it('墙空无赢家 ⇒ wallEmpty（liuju=true）', () => {
    let s = makeGame([discardable(t(1, 4)), junk, junk, junk], 0, DEFAULT_CHENGDU_RULES, 'xlch');
    s.wall = [];
    s.wallCount = 0;
    s = applyMahjongAction(s, 0, { type: 'discard', tile: t(1, 4) }, () => 0);

    expect(s.state).toBe('ended');
    expect(s.endReason).toBe('wallEmpty');
    expect(s.winnerSeats).toEqual([]);
    expect(s.liuju).toBe(true);
  });

  it('T3 回归（xzdd）：markHu 双写 huHistory；finishMahjong 的 winnerSeats 含该座且 liuju=false', () => {
    let s = makeGame([discardable(t(1, 4)), wait4, junk, junk], 0); // 缺省 xzdd
    s = applyMahjongAction(s, 0, { type: 'discard', tile: t(1, 4) }, () => 0);
    s = applyMahjongAction(s, 1, { type: 'claim', claim: 'hu' }, () => 0);

    const p1 = s.players[1]!;
    expect(p1.isOut).toBe(true); // xzdd：胡后退场（逐字保留）
    expect(p1.hand).toHaveLength(14); // xzdd：点炮胡把牌加入赢家手牌（逐字保留）
    expect(p1.huHistory).toHaveLength(1);
    expect(p1.hu).toBe(p1.huHistory[0]);

    const ended = finishMahjong(s, Date.now());
    expect(ended.winnerSeats).toContain(1);
    expect(ended.liuju).toBe(false);
  });
});

describe('血流成河（xlch）：已胡者动作限制与自动决策', () => {
  // 万 1-9 + 筒 1,1,1 + 筒 4 单张 ⇒ 听筒 4；已胡后手牌冻结为这 13 张（无缺门牌）。
  const huedHand = [...ranks(0, [1, 2, 3, 4, 5, 6, 7, 8, 9]), ...ranks(1, [1, 1, 1, 4])];
  const junk = ranks(0, [1, 2, 3, 4, 5, 6, 7, 8, 9, 1, 2, 3, 4]);
  const priorHu = (seat: number): MahjongHuInfo => ({
    seat,
    fromSeat: null,
    tile: t(0, 1),
    fan: 1,
    multiplier: 1,
    items: ['平胡+1'],
    selfDraw: true,
  });

  /** seat 0 已胡（huHistory 有 1 条，isOut 保持 false）的血流会话。 */
  function huedGame(hand: Tile[]) {
    const s = makeGame([hand, junk, junk, junk], 0, DEFAULT_CHENGDU_RULES, 'xlch');
    const hu = priorHu(0);
    s.players[0]!.huHistory.push(hu);
    s.players[0]!.hu = hu;
    return s;
  }

  it('已胡者打非摸牌 ⇒ ProtocolError（只能打出刚摸的牌）', () => {
    const s = huedGame([...huedHand, t(1, 9)]); // 摸到筒 9
    s.lastDraw = { seat: 0, tile: t(1, 9), fromKong: false };
    expect(() =>
      applyMahjongAction(s, 0, { type: 'discard', tile: t(1, 4) }, () => 0),
    ).toThrow(ProtocolError);
    expect(() =>
      applyMahjongAction(s, 0, { type: 'discard', tile: t(1, 4) }, () => 0),
    ).toThrow(/只能打出刚摸的牌/);
  });

  it('已胡者打刚摸的牌 ⇒ 弃牌成立并推进到下一家', () => {
    const s = huedGame([...huedHand, t(1, 9)]);
    s.lastDraw = { seat: 0, tile: t(1, 9), fromKong: false };
    const next = applyMahjongAction(s, 0, { type: 'discard', tile: t(1, 9) }, () => 0);

    expect(next.players[0]!.discards).toEqual([t(1, 9)]);
    expect(next.players[0]!.hand).toEqual(huedHand);
    expect(next.state).toBe('play');
    expect(next.currentPlayer).toBe(1);
    expect(next.players[1]!.hand).toHaveLength(14);
  });

  it('已胡者摸到缺门牌：仍只能打这张摸牌（缺门守卫保留且两条规则一致）', () => {
    const s = huedGame([...huedHand, t(2, 5)]); // 摸到缺门（条 5）
    s.lastDraw = { seat: 0, tile: t(2, 5), fromKong: false };

    // 打别的牌仍被拒。
    expect(() =>
      applyMahjongAction(s, 0, { type: 'discard', tile: t(1, 4) }, () => 0),
    ).toThrow(/只能打出刚摸的牌/);
    // 打这张缺门摸牌成立（canDiscard 的缺门守卫此时恰好放行同一张牌）。
    const next = applyMahjongAction(s, 0, { type: 'discard', tile: t(2, 5) }, () => 0);
    expect(next.players[0]!.hand).toEqual(huedHand);
    expect(next.state).toBe('play');
    expect(next.currentPlayer).toBe(1);
  });

  it('已胡者暗杠 ⇒ 拒绝', () => {
    // 四张万 1：暗杠本身合法（非缺门、牌墙非空），只因已胡被拒。
    const gangHand = [t(0, 1), t(0, 1), t(0, 1), t(0, 1), ...ranks(0, [2, 3, 4, 5, 6, 7, 8, 9]), ...ranks(1, [1, 1])];
    const s = huedGame(gangHand);
    expect(() =>
      applyMahjongAction(s, 0, { type: 'concealedGang', tile: t(0, 1) }, () => 0),
    ).toThrow(ProtocolError);
    expect(() =>
      applyMahjongAction(s, 0, { type: 'concealedGang', tile: t(0, 1) }, () => 0),
    ).toThrow(/已胡后不能暗杠/);
  });

  it('已胡者弯杠（补杠）成立：副露升级、杠分照收、补牌后轮到自己', () => {
    const konger = [t(1, 7), ...ranks(0, [1, 2, 3, 4, 5, 6, 7, 8, 9])]; // 手 10 + 碰 3
    const s = huedGame(konger);
    s.players[0]!.melds = [{ kind: 'peng', tiles: [t(1, 7), t(1, 7), t(1, 7)], fromSeat: 1 }];
    const next = applyMahjongAction(s, 0, { type: 'addedGang', tile: t(1, 7) }, () => 0);

    expect(next.players[0]!.melds[0]!.kind).toBe('gang');
    const gang = next.scoreEvents.find((e) => e.kind === 'gang');
    expect(gang && gang.kind === 'gang' ? gang.gang : null).toBe('added');
    // 杠分付款人 = 其余 activeSeats（血流含已胡者；此局仅 seat 0 已胡）。
    expect(gang && gang.kind === 'gang' ? gang.payers.map((p) => p.seat) : []).toEqual([1, 2, 3]);
    // 弯杠后补牌：轮到自己且 lastDraw 为补牌（随后只能打这张补牌）。
    expect(next.state).toBe('play');
    expect(next.currentPlayer).toBe(0);
    expect(next.lastDraw?.seat).toBe(0);
    expect(next.lastDraw?.fromKong).toBe(true);
    expect(next.players[0]!.hand).toHaveLength(10); // 9（10-1 补杠）+ 1 补牌
  });

  it('抢杠候选包含已胡者：hued 仍可抢杠胡', () => {
    const konger = [t(1, 7), ...ranks(0, [1, 2, 3, 4, 5, 6, 7, 8, 9])]; // 手 10 + 碰 3
    const wait7 = [...ranks(0, [1, 2, 3, 4, 5, 6, 7, 8, 9]), ...ranks(1, [4, 5, 6]), t(1, 7)];
    const s = huedGame(konger);
    s.players[0]!.melds = [{ kind: 'peng', tiles: [t(1, 7), t(1, 7), t(1, 7)], fromSeat: 1 }];
    s.players[2]!.hand = [...wait7];
    const hu = priorHu(2);
    s.players[2]!.huHistory.push(hu);
    s.players[2]!.hu = hu;

    const window = applyMahjongAction(s, 0, { type: 'addedGang', tile: t(1, 7) }, () => 0);
    expect(window.state).toBe('claim');
    expect(window.pendingClaims?.kind).toBe('rob');
    expect(window.pendingClaims?.candidates).toContain(2);

    const after = applyMahjongAction(window, 2, { type: 'claim', claim: 'hu' }, () => 0);
    expect(after.players[2]!.huHistory).toHaveLength(2); // 第二次胡
    expect(after.players[0]!.hand).toEqual(ranks(0, [1, 2, 3, 4, 5, 6, 7, 8, 9])); // 被抢的牌离手
    expect(after.state).toBe('play');
  });

  it('已胡者能自摸时自动决策出 selfDrawHu', () => {
    const s = huedGame([...huedHand, t(1, 4)]); // 摸到第 2 张筒 4 ⇒ 能胡
    s.lastDraw = { seat: 0, tile: t(1, 4), fromKong: false };
    const action = autoAction(s, 0);
    expect(action).toEqual({ type: 'selfDrawHu' });

    const next = applyMahjongAction(s, 0, action, () => 0);
    expect(next.players[0]!.huHistory).toHaveLength(2);
    expect(next.state).toBe('play');
    expect(next.currentPlayer).toBe(1);
  });

  it('已胡者不能自摸时自动决策打刚摸的牌（不走最小牌 sorted[0]）', () => {
    const s = huedGame([...huedHand, t(1, 9)]);
    s.lastDraw = { seat: 0, tile: t(1, 9), fromKong: false };
    // sorted[0] 会是万 1；已胡者必须打摸到的筒 9。
    const action = autoAction(s, 0);
    expect(action).toEqual({ type: 'discard', tile: t(1, 9) });

    const next = applyMahjongAction(s, 0, action, () => 0);
    expect(next.players[0]!.discards).toEqual([t(1, 9)]);
    expect(next.currentPlayer).toBe(1);
  });

  it('已胡者摸到缺门牌：自动决策也只打这张摸牌', () => {
    const s = huedGame([...huedHand, t(2, 5)]);
    s.lastDraw = { seat: 0, tile: t(2, 5), fromKong: false };
    expect(autoAction(s, 0)).toEqual({ type: 'discard', tile: t(2, 5) });

    const next = applyMahjongAction(s, 0, autoAction(s, 0), () => 0);
    expect(next.state).toBe('play');
    expect(next.currentPlayer).toBe(1);
  });

  it('超时/托管走同一 autoAction：已胡者打刚摸的牌并推进一回合', () => {
    const s = huedGame([...huedHand, t(1, 9)]);
    s.lastDraw = { seat: 0, tile: t(1, 9), fromKong: false };
    const next = timeoutMahjong(s, () => 0);
    expect(next.players[0]!.discards).toEqual([t(1, 9)]);
    expect(next.state).toBe('play');
    expect(next.currentPlayer).toBe(1);
  });
});
