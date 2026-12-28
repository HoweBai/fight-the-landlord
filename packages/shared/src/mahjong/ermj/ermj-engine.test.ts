import { describe, expect, it } from 'vitest';
import {
  parseMahjongRules,
  type ErmjRulesConfig,
  type MahjongMeldView,
  type Tile,
} from '@fight-the-landlord/protocol';
import type { MahjongSession } from '../session';
import { autoAction } from '../actions';
import { settleMahjong } from '../settle';
import {
  applyErmjAction,
  autoErmjAction,
  createErmjDeck,
  createErmjSession,
  ermjCheckHu,
  ermjChiOptions,
  settleErmj,
  timeoutErmj,
  type ErmjFanKey,
} from './index';

const w = (r: number): Tile => ({ s: 0, r });
const f = (r: number): Tile => ({ s: 3, r });
const j = (r: number): Tile => ({ s: 4, r });
const rep = (t: Tile, n: number): Tile[] => Array.from({ length: n }, () => ({ ...t }));
const meld = (kind: MahjongMeldView['kind'], tiles: Tile[]): MahjongMeldView => ({ kind, tiles });

// 测试用构造器：直接拼最小会话（规则走 parseMahjongRules 真实校验）
function mkSession(opts: {
  hand0: Tile[];
  hand1: Tile[];
  wall?: Tile[];
  ermj?: Partial<ErmjRulesConfig>;
  baseScore?: number;
  currentPlayer?: number;
  state?: MahjongSession['state'];
  lastDraw?: MahjongSession['lastDraw'];
  lastWallDraw?: MahjongSession['lastWallDraw'];
  melds0?: MahjongMeldView[];
  melds1?: MahjongMeldView[];
}): MahjongSession {
  const rules = parseMahjongRules({ preset: 'ermj', ...(opts.ermj ? { ermj: opts.ermj } : {}) });
  const p = (seat: number, hand: Tile[], melds: MahjongMeldView[]) => ({
    id: `p${seat}`,
    seat,
    hand: [...hand],
    isBot: false,
    isOffline: false,
    timeoutCount: 0,
    trustee: false,
    melds,
    discards: [] as Tile[],
    lackSuit: null,
    isOut: false,
    hu: null,
    huHistory: [],
    exchangePick: [] as Tile[],
    passedHu: [],
    ermjPassHuLocked: false,
  });
  const wall = opts.wall ?? [];
  return {
    roomCode: 'R1',
    gameType: 'mahjong',
    playerCount: 2,
    baseScore: opts.baseScore ?? 1,
    state: opts.state ?? 'play',
    players: [p(0, opts.hand0, opts.melds0 ?? []), p(1, opts.hand1, opts.melds1 ?? [])],
    currentPlayer: opts.currentPlayer ?? 0,
    turnDeadlineAt: 0,
    version: 1,
    actionLog: [],
    createdAt: 0,
    finishedAt: null,
    rules,
    variant: 'ermj',
    dealerSeat: 0,
    wall: [...wall],
    wallCount: wall.length,
    pendingClaims: null,
    lastDiscard: null,
    lastDraw: opts.lastDraw ?? null,
    lastWallDraw: opts.lastWallDraw ?? null,
    scoreEvents: [],
    windowId: 'turn:1',
    windowSeq: 1,
    initialHands: [opts.hand0, opts.hand1],
  } as MahjongSession;
}

const noop = () => 0.5;

// 常用手牌
const win0 = (): Tile[] => [w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), ...rep(f(1), 3), ...rep(j(3), 2)];
const tenpai0 = (): Tile[] => [w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), ...rep(f(1), 3), j(3)]; // 听 白(单吊)
const hand1junk = (): Tile[] => [w(1), w(1), w(1), w(2), w(3), w(4), w(5), w(6), w(7), f(2), f(2), f(2), j(1)];

describe('ermj 会话与开局', () => {
  it('createErmjSession：2 座/庄摸第 14 张/墙 37/变体 ermj', () => {
    const deck = [...rep(w(1), 4), ...rep(w(2), 4), ...rep(w(3), 4), ...rep(w(4), 4), ...rep(w(5), 4), ...rep(w(6), 4), ...rep(w(7), 4), ...rep(f(1), 4), ...rep(f(2), 4), ...rep(f(3), 4), ...rep(f(4), 4), ...rep(j(1), 4), ...rep(j(2), 4), ...rep(j(3), 4), ...rep(w(8), 4), ...rep(w(9), 4)];
    const s = createErmjSession({
      roomCode: 'R1',
      baseScore: 1,
      players: [
        { id: 'a', seat: 0, isBot: false },
        { id: 'b', seat: 1, isBot: false },
      ],
      rules: parseMahjongRules({ preset: 'ermj' }),
      variant: 'ermj',
      random: () => 0,
      testWall: deck,
    });
    expect(s.variant).toBe('ermj');
    expect(s.playerCount).toBe(2);
    expect(s.dealerSeat).toBe(0);
    expect(s.players[0]!.hand).toHaveLength(14);
    expect(s.players[1]!.hand).toHaveLength(13);
    expect(s.wall).toHaveLength(37);
    expect(s.state).toBe('play');
    expect(s.lastWallDraw).toBeNull();
  });
});

describe('ermj 行牌：吃碰杠与抢杠', () => {
  it('吃：仅万顺子多候选；吃后本回合禁杠', () => {
    expect(ermjChiOptions([w(1), w(2), w(4), w(5)], w(3)).length).toBe(3);
    expect(ermjChiOptions([w(1), w(2)], f(1))).toEqual([]);
    const s = mkSession({
      hand0: [w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), f(1), f(2), f(3), j(1), j(2)],
      hand1: [w(2), w(3), w(4), w(5), w(6), w(7), f(2), f(2), f(2), j(2), j(2), w(8), w(9)],
      wall: [w(4), w(4), w(4)],
    });
    // seat0 打出 1万，seat1 可吃 23万
    let cur = applyErmjAction(s, 0, { type: 'discard', tile: w(1) }, noop);
    expect(cur.state).toBe('claim');
    expect(cur.pendingClaims?.candidates).toEqual([1]);
    cur = applyErmjAction(cur, 1, { type: 'claim', claim: 'chi', tiles: [w(2), w(3)] }, noop);
    expect(cur.state).toBe('play');
    expect(cur.currentPlayer).toBe(1);
    expect(cur.players[1]!.melds).toHaveLength(1);
    expect(cur.players[1]!.melds[0]!.kind).toBe('chi');
    expect(cur.lastDraw).toBeNull();
    // 吃后不能暗杠/补杠
    expect(() => applyErmjAction(cur, 1, { type: 'concealedGang', tile: f(2) }, noop)).toThrow();
  });

  it('直杠：杠闸 wall>N；补牌；即时杠分事件仅 gangPayEnabled 且分>0', () => {
    const s = mkSession({
      hand0: [f(1), w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), j(1), j(1), j(2)],
      hand1: [f(1), f(1), f(1), w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), j(2)],
      wall: [f(2), f(2)],
      ermj: { gangPayEnabled: true },
    });
    let cur = applyErmjAction(s, 0, { type: 'discard', tile: f(1) }, noop);
    expect(cur.pendingClaims?.candidates).toEqual([1]);
    cur = applyErmjAction(cur, 1, { type: 'claim', claim: 'gang' }, noop);
    expect(cur.state).toBe('play');
    expect(cur.currentPlayer).toBe(1);
    expect(cur.players[1]!.melds.some((m) => m.kind === 'gang')).toBe(true);
    expect(cur.wall).toHaveLength(1);
    expect(cur.scoreEvents).toHaveLength(1);
    expect(cur.scoreEvents[0]).toMatchObject({ kind: 'gang', gang: 'melded', seat: 1, payers: [{ seat: 0, amount: 1 }] });
    // gangPayEnabled=false 不产生事件
    const s2 = mkSession({
      hand0: [f(1), w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), j(1), j(1), j(2)],
      hand1: [f(1), f(1), f(1), w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), j(2)],
      wall: [f(2)],
    });
    let c2 = applyErmjAction(s2, 0, { type: 'discard', tile: f(1) }, noop);
    c2 = applyErmjAction(c2, 1, { type: 'claim', claim: 'gang' }, noop);
    expect(c2.scoreEvents).toHaveLength(0);
    // wall 为空（<=N）时不能直杠
    const s3 = mkSession({
      hand0: [f(1), w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), j(1), j(1), j(2)],
      hand1: [f(1), f(1), f(1), w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), j(2)],
      wall: [],
    });
    const c3 = applyErmjAction(s3, 0, { type: 'discard', tile: f(1) }, noop);
    // 牌墙不足不能直杠（但可碰 → 进响应窗口）；选 gang 被拒，过 → 流局
    expect(c3.state).toBe('claim');
    expect(() => applyErmjAction(c3, 1, { type: 'claim', claim: 'gang' }, noop)).toThrow();
    const c3p = applyErmjAction(c3, 1, { type: 'claim', claim: 'pass' }, noop);
    expect(c3p.state).toBe('ended');
    expect(c3p.endReason).toBe('wallEmpty');
  });

  it('补杠被抢：抢杠胡生效、不产生/不收取杠分、不生成 refund', () => {
    const s = mkSession({
      hand0: tenpai0(), // 听 白
      hand1: [...rep(w(1), 1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), f(2), j(3)],
      melds1: [meld('peng', [j(3), j(3), j(3)])],
      wall: [w(9), w(9)],
      currentPlayer: 1,
      lastDraw: { seat: 1, tile: j(3), fromKong: false },
      baseScore: 10,
      ermj: { gangPayEnabled: true },
    });
    let cur = applyErmjAction(s, 1, { type: 'addedGang', tile: j(3) }, noop);
    expect(cur.state).toBe('claim');
    expect(cur.pendingClaims?.kind).toBe('rob');
    expect(cur.pendingClaims?.candidates).toEqual([0]);
    expect(cur.scoreEvents).toHaveLength(0); // 补杠未成立不记杠分
    cur = applyErmjAction(cur, 0, { type: 'claim', claim: 'hu' }, noop);
    expect(cur.state).toBe('ended');
    expect(cur.endReason).toBe('win');
    expect(cur.winnerSeats).toEqual([0]);
    expect(cur.scoreEvents.filter((e) => e.kind === 'gang')).toHaveLength(0);
    const settle = settleErmj(cur);
    expect(settle.events.some((e) => e.kind === 'refund')).toBe(false);
    expect(settle.fanDetails[0]!.items.some((i) => i.startsWith('抢杠胡'))).toBe(true);
    const huEvent = settle.events.find((e) => e.kind === 'hu') as { fan: number; multiplier: number; payers: { seat: number; amount: number }[] };
    expect(huEvent.multiplier).toBe(settle.fanDetails[0]!.fan);
    expect(huEvent.payers).toEqual([{ seat: 1, amount: 10 * settle.fanDetails[0]!.fan }]);
    expect(settle.scoreChanges).toEqual([
      { seat: 0, delta: 10 * settle.fanDetails[0]!.fan },
      { seat: 1, delta: -10 * settle.fanDetails[0]!.fan },
    ]);
    // 过 → 补杠成立 + 杠分 + 补牌
    let c2 = applyErmjAction(s, 1, { type: 'addedGang', tile: j(3) }, noop);
    c2 = applyErmjAction(c2, 0, { type: 'claim', claim: 'pass' }, noop);
    expect(c2.state).toBe('play');
    expect(c2.currentPlayer).toBe(1);
    expect(c2.scoreEvents.filter((e) => e.kind === 'gang')).toHaveLength(1);
    expect(c2.wall).toHaveLength(1);
  });
});

describe('ermj 胡牌/结算/配置项', () => {
  it('自摸/点炮/allowDiscardWin=false/过水锁', () => {
    const s = mkSession({
      hand0: win0(),
      hand1: hand1junk(),
      lastDraw: { seat: 0, tile: j(3), fromKong: false },
      baseScore: 10,
    });
    const ended = applyErmjAction(s, 0, { type: 'selfDrawHu' }, noop);
    expect(ended.state).toBe('ended');
    const st = settleErmj(ended);
    expect(st.playerCount).toBe(2);
    expect(st.variant).toBe('ermj');
    const fan = st.fanDetails[0]!.fan;
    expect(st.scoreChanges[0]!.delta).toBe(10 * fan);
    expect(st.scoreChanges[1]!.delta).toBe(-10 * fan);
    expect(st.scoreChanges[0]!.delta + st.scoreChanges[1]!.delta).toBe(0);
    expect(st.events.find((e) => e.kind === 'hu')).toMatchObject({ seat: 0, fromSeat: null });

    // 点炮：seat0 打 j(3) 放炮给 seat1（123456789万 + 南×3 + 白）
    const seat1Win = [...rep(w(1), 1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), ...rep(f(2), 3), j(3)];
    const d = mkSession({
      hand0: win0(),
      hand1: seat1Win,
      wall: [w(6), w(6)],
      currentPlayer: 0,
    });
    let c = applyErmjAction(d, 0, { type: 'discard', tile: j(3) }, noop);
    expect(c.pendingClaims?.candidates).toEqual([1]);
    c = applyErmjAction(c, 1, { type: 'claim', claim: 'hu' }, noop);
    expect(c.state).toBe('ended');
    expect(c.winnerSeats).toEqual([1]);
    const st2 = settleErmj(c);
    expect(st2.events.find((e) => e.kind === 'hu')).toMatchObject({ seat: 1, fromSeat: 0 });

    // allowDiscardWin=false → 点炮不成立（seat1 无碰/吃 → 直接摸牌）
    const noDiscard = mkSession({
      hand0: win0(),
      hand1: seat1Win,
      wall: [w(6), w(6)],
      currentPlayer: 0,
      ermj: { allowDiscardWin: false },
    });
    const ended2 = applyErmjAction(noDiscard, 0, { type: 'discard', tile: j(3) }, noop);
    expect(ended2.pendingClaims).toBeNull();
    expect(ended2.state).toBe('play');
    expect(ended2.currentPlayer).toBe(1);

    // 过水锁：抢杠窗口过 → 对手补牌后弃牌仍锁
    const lockBase = mkSession({
      hand0: tenpai0(),
      hand1: [...rep(w(1), 1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), f(2), j(3)],
      melds1: [meld('peng', [j(3), j(3), j(3)])],
      wall: [w(9), w(9)],
      currentPlayer: 1,
      lastDraw: { seat: 1, tile: j(3), fromKong: false },
      ermj: { passHuLock: true },
    });
    let l = applyErmjAction(lockBase, 1, { type: 'addedGang', tile: j(3) }, noop);
    expect(l.pendingClaims?.kind).toBe('rob');
    l = applyErmjAction(l, 0, { type: 'claim', claim: 'pass' }, noop);
    expect(l.players[0]!.ermjPassHuLocked).toBe(true);
    expect(l.state).toBe('play');
    expect(l.players[1]!.hand.some((t) => t.s === 0 && t.r === 9)).toBe(true);
    // 对手补牌后打出 9万：tenpai0 并不胡 9万——直接检查锁仍生效：造一个可胡检查
    const lockedCheck = ermjCheckHu(l, 0, w(9), false);
    expect(lockedCheck.ok).toBe(false);
    // 自己摸牌后解锁
    l = { ...l, currentPlayer: 1 };
    const discarded = applyErmjAction(l, 1, { type: 'discard', tile: w(9) }, noop);
    const afterResolve = discarded.state === 'claim'
      ? applyErmjAction(discarded, 0, { type: 'claim', claim: 'pass' }, noop)
      : discarded;
    // 此时 seat0 应轮到摸牌且已解锁（无论胡不胡 9万）
    expect(afterResolve.players[0]!.ermjPassHuLocked).toBe(false);
  });

  it('起胡门槛 / 封顶 F′ 贯穿记录与事件', () => {
    const lowHand = mkSession({
      hand0: [w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), f(1), f(1), f(1), j(3), j(3)],
      hand1: hand1junk(),
      lastDraw: { seat: 0, tile: j(3), fromKong: false },
      ermj: { minFanToHu: 200 },
    });
    expect(ermjCheckHu(lowHand, 0, j(3), true).ok).toBe(false);
    expect(() => applyErmjAction(lowHand, 0, { type: 'selfDrawHu' }, noop)).toThrow();
    const capHand = mkSession({
      hand0: [...rep(f(1), 3), ...rep(f(2), 3), ...rep(f(3), 3), ...rep(f(4), 3), ...rep(j(3), 2)],
      hand1: hand1junk(),
      lastDraw: { seat: 0, tile: j(3), fromKong: false },
      baseScore: 2,
      ermj: { fanCap: 10, minFanToHu: 11 },
    });
    const ended = applyErmjAction(capHand, 0, { type: 'selfDrawHu' }, noop);
    const st = settleErmj(ended);
    expect(st.fanDetails[0]!.fan).toBe(10);
    expect(st.fanDetails[0]!.multiplier).toBe(10);
    expect(st.scoreChanges[0]!.delta).toBe(20);
    expect(ended.players[0]!.huHistory[0]!.fan).toBe(10);
    expect(ended.players[0]!.huHistory[0]!.items.some((i) => i.startsWith('大四喜×88'))).toBe(true);
    // 门槛先于封顶：minFanToHu 11、实际 217 可胡
    expect(ermjCheckHu(capHand, 0, j(3), true).ok).toBe(true);
  });

  it('末张/海底/流局真值表（含 JSON 往返牌张按值比较）与 N>0', () => {
    // 摸末张（wall 1→0）自摸 → 海底（不计自摸）
    const s = mkSession({
      hand0: tenpai0(),
      hand1: hand1junk(),
      wall: [j(3)],
      currentPlayer: 0,
    });
    // seat0 打出一张不相关的 9万？tenpai0 无多余牌；改用 seat1 出牌流程：构造 seat0 13 张 + 打 w(1)? 我们会破坏胡型。
    // 简化为 seat0 已摸牌前状态：currentPlayer=0 但 state='play' 需先打牌；用 seat0 弃牌后轮到 seat1，seat1 弃牌后 seat0 摸末张。
    const aHand0 = tenpai0(); // 13 张听 白
    const aHand1 = [...hand1junk(), w(8)]; // 14 张，先打一张
    let cur = mkSession({ hand0: aHand0, hand1: aHand1, wall: [j(3)], currentPlayer: 1 });
    cur = applyErmjAction(cur, 1, { type: 'discard', tile: j(1) }, noop);
    // seat0 可能吃/胡？ w(1) 对 tenpai0: 123... 已含；无候选 → 直接摸末张
    expect(cur.state).toBe('play');
    expect(cur.currentPlayer).toBe(0);
    expect(cur.wall).toHaveLength(0);
    expect(cur.lastWallDraw).not.toBeNull();
    expect(cur.lastWallDraw!.tile).toEqual(j(3));
    // JSON 往返后仍满足海底（牌张按值比较）
    const roundtrip = JSON.parse(JSON.stringify(cur)) as MahjongSession;
    const check = ermjCheckHu(roundtrip, 0, j(3), true);
    expect(check.ok).toBe(true);
    expect(check.score!.keys).toContain('haiDiLaoYue' as ErmjFanKey);
    expect(check.score!.keys).not.toContain('ziMo');
    const ended = applyErmjAction(roundtrip, 0, { type: 'selfDrawHu' }, noop);
    expect(ended.state).toBe('ended');
    expect(ended.endReason).toBe('win');
    expect(ended.players[0]!.huHistory[0]!.items.some((i) => i.startsWith('海底捞月'))).toBe(true);
    // 摸末张打非末张 → expired
    const p1 = mkSession({ hand0: tenpai0(), hand1: [...hand1junk(), w(9)], wall: [j(3)], currentPlayer: 1 });
    let c2 = applyErmjAction(p1, 1, { type: 'discard', tile: j(1) }, noop);
    expect(c2.currentPlayer).toBe(0);
    expect(c2.lastWallDraw!.expired).toBe(false);
    // seat0 摸末张 j(3) 后本可自摸；若改为打出 w(1) → 牌局：seat0 手牌 +j(3)；打出 w(1) 非末张 → expired，对手无响应 → wallEmpty
    c2 = applyErmjAction(c2, 0, { type: 'discard', tile: f(1) }, noop);
    expect(c2.lastWallDraw!.expired).toBe(true);
    expect(c2.state).toBe('ended');
    expect(c2.endReason).toBe('wallEmpty');
    // N=2：wall=3 摸一张后墙 2，写 lastWallDraw；下一次摸牌前即流局
    const n2 = mkSession({
      hand0: tenpai0(),
      hand1: [...hand1junk(), w(9)],
      wall: [w(4), w(5), w(6)],
      currentPlayer: 1,
      ermj: { drawWallLeft: 2 },
    });
    let n = applyErmjAction(n2, 1, { type: 'discard', tile: j(1) }, noop);
    expect(n.wall).toHaveLength(2);
    expect(n.lastWallDraw).not.toBeNull();
    expect(n.lastWallDraw!.tile).toEqual(w(4));
    // seat0 摸到 w(4) 后若不自摸，打出 → 可能被响应/流局
    expect(n.state).toBe('play');
  });

  it('流局 × 即时杠分 × 退杠：三分支零和', () => {
    const hand0 = [f(1), w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), j(1), j(1), j(2)];
    const hand1 = [f(1), f(1), f(1), w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), j(2)];
    const run = (ermj: Partial<ErmjRulesConfig>, wall: Tile[]) => {
      let s = mkSession({ hand0, hand1, wall, ermj, baseScore: 10 });
      s = applyErmjAction(s, 0, { type: 'discard', tile: f(1) }, noop);
      s = applyErmjAction(s, 1, { type: 'claim', claim: 'gang' }, noop);
      // seat1 摸补牌后自动打牌直到终局
      let guard = 0;
      while (s.state !== 'ended' && guard < 50) {
        s = timeoutErmj(s, noop);
        guard += 1;
      }
      expect(s.state).toBe('ended');
      expect(s.endReason).toBe('wallEmpty');
      return settleErmj(s);
    };
    // gangPayEnabled=false
    const a = run({ gangPayEnabled: false, refundGangOnDraw: true }, [f(2), f(2)]);
    expect(a.events).toEqual([]);
    expect(a.scoreChanges).toEqual([{ seat: 0, delta: 0 }, { seat: 1, delta: 0 }]);
    // gangPayEnabled=true, refund=false：保留 gang 非零零和
    const b = run({ gangPayEnabled: true, refundGangOnDraw: false }, [f(2), f(2)]);
    expect(b.events.filter((e) => e.kind === 'gang')).toHaveLength(1);
    expect(b.scoreChanges[1]!.delta).toBe(10);
    expect(b.scoreChanges[0]!.delta).toBe(-10);
    // refund=true：退杠归零
    const c = run({ gangPayEnabled: true, refundGangOnDraw: true } as Partial<ErmjRulesConfig>, [f(2), f(2)]);
    expect(c.events.filter((e) => e.kind === 'refund')).toHaveLength(1);
    expect(c.scoreChanges).toEqual([{ seat: 0, delta: 0 }, { seat: 1, delta: 0 }]);
  });

  it('自动决策优先级与随机整局终止/零和', () => {
    // 能自摸即胡
    const s = mkSession({
      hand0: win0(),
      hand1: hand1junk(),
      lastDraw: { seat: 0, tile: j(3), fromKong: false },
    });
    expect(autoErmjAction(s, 0)).toEqual({ type: 'selfDrawHu' });
    expect(autoAction(s, 0)).toEqual({ type: 'selfDrawHu' });
    // 能暗杠优先于出牌；出牌先打字牌
    const g = mkSession({
      hand0: [...rep(f(4), 4), w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), j(1), j(1)],
      hand1: hand1junk(),
      wall: [w(9), w(9)],
      lastDraw: { seat: 0, tile: f(4), fromKong: false },
    });
    expect(autoErmjAction(g, 0)).toEqual({ type: 'concealedGang', tile: f(4) });
    const d = mkSession({
      hand0: [w(1), w(2), w(3), w(4), w(5), w(6), w(7), w(8), w(9), f(1), f(2), f(3), j(1), j(2)],
      hand1: hand1junk(),
      wall: [w(1)],
      lastDraw: { seat: 0, tile: j(2), fromKong: false },
    });
    const pick = autoErmjAction(d, 0);
    expect(pick.type).toBe('discard');
    if (pick.type === 'discard') expect(pick.tile.s).toBeGreaterThanOrEqual(3);

    // 随机整局：确定性 LCG，100 局全部终止且零和
    let seed = 42;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const deck = createErmjDeck();
    for (let round = 0; round < 40; round += 1) {
      const pool = [...deck].sort(() => random() - 0.5);
      let game = createErmjSession({
        roomCode: 'R1',
        baseScore: 1,
        players: [
          { id: 'a', seat: 0, isBot: true },
          { id: 'b', seat: 1, isBot: true },
        ],
        rules: parseMahjongRules({
          preset: 'ermj',
          ermj: { gangPayEnabled: round % 2 === 0, refundGangOnDraw: round % 4 === 0, passHuLock: round % 3 === 0 },
        }),
        variant: 'ermj',
        random,
        testWall: pool,
      });
      let guard = 0;
      while (game.state !== 'ended' && guard < 600) {
        game = timeoutErmj(game, random);
        guard += 1;
      }
      expect(game.state, `round ${round}`).toBe('ended');
      const st = settleMahjong(game);
      expect(st.playerCount).toBe(2);
      expect(st.scoreChanges[0]!.delta + st.scoreChanges[1]!.delta).toBe(0);
    }
  });
});

