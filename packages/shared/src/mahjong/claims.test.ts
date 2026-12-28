/**
 * 响应窗口：血流成河（xlch）已胡者只可胡/过（spec §4.3.3 / D9）。
 *
 * 硬前置背景：T5 已限制 hued 出牌/暗杠，但若 hued 仍能碰/直杠，窗口结算会把
 * `currentPlayer` 交给一个没有本人 `lastDraw` 的已胡者 ⇒ discard/autoAction 持续
 * 失败、房间软锁。本文件锁死 claims 层门控。
 */
import { describe, expect, it } from 'vitest';
import { ProtocolError, tileType } from '@fight-the-landlord/protocol';
import type { MahjongHuInfo, MahjongVariant, Tile } from '@fight-the-landlord/protocol';
import { createMahjongDeck } from './deck';
import { createMahjongSession } from './session';
import { applyMahjongAction } from './actions';
import { DEFAULT_CHENGDU_RULES } from './rules';
import {
  canGangFromDiscard,
  canPeng,
  checkHu,
  claimCandidates,
  isForcedHu,
} from './claims';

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

const priorHu = (seat: number): MahjongHuInfo => ({
  seat,
  fromSeat: null,
  tile: t(0, 1),
  fan: 1,
  multiplier: 1,
  items: ['平胡+1'],
  selfDraw: true,
});

/** 标记 seat 已胡（xlch：huHistory 有 1 条、isOut 保持 false）。 */
function markHued(s: ReturnType<typeof makeGame>, seat: number): void {
  const hu = priorHu(seat);
  s.players[seat]!.huHistory.push(hu);
  s.players[seat]!.hu = hu;
}

function fakeClaimWindow(discard: Tile, fromSeat: number) {
  return {
    kind: 'claim' as const,
    discard,
    fromSeat,
    candidates: [] as number[],
    responses: [],
    fanBySeat: {},
  };
}

// ---- 夹具 ----
// 听筒 4：万 1-9 + 筒 1,1,1 + 筒 4。
const wait4 = [...ranks(0, [1, 2, 3, 4, 5, 6, 7, 8, 9]), ...ranks(1, [1, 1, 1, 4])];
const junk = ranks(0, [1, 2, 3, 4, 5, 6, 7, 8, 9, 1, 2, 3, 4]);
const discarder = (tile: Tile): Tile[] => [
  tile,
  ...ranks(0, [1, 1, 2, 2, 3, 3, 5, 5, 6, 6, 7, 7]),
];

// 能碰不能胡：万 1-9 + 筒 2,3,9,9（再进一张筒 9 不成胡）。
const pengOnly = [...ranks(0, [1, 2, 3, 4, 5, 6, 7, 8, 9]), t(1, 2), t(1, 3), t(1, 9), t(1, 9)];
// 能直杠不能胡：万 1-9 + 筒 2 + 筒 9,9,9（再进一张筒 9 不成胡）。
const gangOnly = [...ranks(0, [1, 2, 3, 4, 5, 6, 7, 8, 9]), t(1, 2), t(1, 9), t(1, 9), t(1, 9)];
// 能胡也能碰：万 1-9 + 筒 1,1 + 筒 4,4（进筒 4 成胡）。
const huAndPeng = [...ranks(0, [1, 2, 3, 4, 5, 6, 7, 8, 9]), ...ranks(1, [1, 1, 4, 4])];

describe('血流成河（xlch）：已胡者响应窗口只可胡/过', () => {
  it('checkHu 对已胡者仍成立（xlch 多次胡）；xzdd 已退场者仍被拒', () => {
    const xlch = makeGame([discarder(t(1, 4)), wait4, junk, junk], 0, DEFAULT_CHENGDU_RULES, 'xlch');
    markHued(xlch, 1);
    expect(checkHu(xlch, 1, t(1, 4), false)).toMatchObject({ ok: true });

    const xzdd = makeGame([discarder(t(1, 4)), wait4, junk, junk], 0);
    markHued(xzdd, 1);
    xzdd.players[1]!.isOut = true; // xzdd 的 hued 本就退场
    expect(checkHu(xzdd, 1, t(1, 4), false).ok).toBe(false);
  });

  it('已胡者不能碰：canPeng=false、不进 claim 候选；轮到其摸打不软锁', () => {
    const s = makeGame([discarder(t(1, 9)), pengOnly, junk, junk], 0, DEFAULT_CHENGDU_RULES, 'xlch');
    markHued(s, 1);
    // 未修复前：手上有两张筒 9（非缺门）⇒ canPeng=true（RED）。
    expect(canPeng(s, 1, t(1, 9))).toBe(false);

    s.pendingClaims = fakeClaimWindow(t(1, 9), 0);
    expect(claimCandidates(s)).not.toContain(1);
    s.pendingClaims = null;

    // 走完整弃牌动作：无任何候选 ⇒ 直接轮转；下家恰是已胡者（xlch 不退场）。
    const next = applyMahjongAction(s, 0, { type: 'discard', tile: t(1, 9) }, () => 0);
    expect(next.state).toBe('play');
    expect(next.pendingClaims).toBeNull();
    expect(next.currentPlayer).toBe(1);
    // 不变量加固：已胡者成为 currentPlayer 时必有本人刚摸的牌（否则 T5 的出牌校验会软锁）。
    expect(next.lastDraw?.seat).toBe(1);
  });

  it('已胡者不能直杠：canGangFromDiscard=false、不进 claim 候选', () => {
    const s = makeGame([discarder(t(1, 9)), gangOnly, junk, junk], 0, DEFAULT_CHENGDU_RULES, 'xlch');
    markHued(s, 1);
    // 未修复前：三张筒 9 ⇒ canGangFromDiscard=true（RED）。
    expect(canGangFromDiscard(s, 1, t(1, 9))).toBe(false);

    s.pendingClaims = fakeClaimWindow(t(1, 9), 0);
    expect(claimCandidates(s)).not.toContain(1);
  });

  it('已胡者能胡时仍进候选，但只能胡；窗口内碰被拒、胡成立', () => {
    const s = makeGame([discarder(t(1, 4)), junk, huAndPeng, junk], 0, DEFAULT_CHENGDU_RULES, 'xlch');
    markHued(s, 2);
    expect(checkHu(s, 2, t(1, 4), false).ok).toBe(true);
    expect(canPeng(s, 2, t(1, 4))).toBe(false);

    s.pendingClaims = fakeClaimWindow(t(1, 4), 0);
    expect(claimCandidates(s)).toEqual([2]); // 只经胡分支出现一次
    s.pendingClaims = null;

    const window = applyMahjongAction(s, 0, { type: 'discard', tile: t(1, 4) }, () => 0);
    expect(window.state).toBe('claim');
    expect(window.pendingClaims?.candidates).toEqual([2]);
    // 已胡者在候选里混入碰 ⇒ 被 canPeng 二次门控拒绝。
    expect(() => applyMahjongAction(window, 2, { type: 'claim', claim: 'peng' }, () => 0)).toThrow(
      ProtocolError,
    );
    expect(() => applyMahjongAction(window, 2, { type: 'claim', claim: 'peng' }, () => 0)).toThrow(
      /不能碰这张牌/,
    );
    // 胡成立：第二次胡。
    const after = applyMahjongAction(window, 2, { type: 'claim', claim: 'hu' }, () => 0);
    expect(after.players[2]!.huHistory).toHaveLength(2);
    expect(after.state).toBe('play');
  });

  it('最后四张强制胡对已胡者同样生效：isForcedHu=true、pass 被拒', () => {
    const s = makeGame([discarder(t(1, 4)), wait4, junk, junk], 0, DEFAULT_CHENGDU_RULES, 'xlch');
    markHued(s, 1);
    s.wall = s.wall.slice(0, 3); // 最后四张窗口
    s.wallCount = s.wall.length;
    expect(isForcedHu(s, 1, t(1, 4))).toBe(true);

    const window = applyMahjongAction(s, 0, { type: 'discard', tile: t(1, 4) }, () => 0);
    expect(window.state).toBe('claim');
    expect(() => applyMahjongAction(window, 1, { type: 'claim', claim: 'pass' }, () => 0)).toThrow(
      /能胡必胡/,
    );
    const after = applyMahjongAction(window, 1, { type: 'claim', claim: 'hu' }, () => 0);
    expect(after.players[1]!.huHistory).toHaveLength(2);
  });

  it('xzdd 零变化：普通玩家碰/直杠照旧，已退场者照旧被拒', () => {
    // 普通玩家（未胡）在两种变体下都不受新门控影响。
    const xzdd = makeGame([discarder(t(1, 9)), pengOnly, gangOnly, junk], 0);
    expect(canPeng(xzdd, 1, t(1, 9))).toBe(true);
    expect(canGangFromDiscard(xzdd, 2, t(1, 9))).toBe(true);

    const xlch = makeGame([discarder(t(1, 9)), pengOnly, gangOnly, junk], 0, DEFAULT_CHENGDU_RULES, 'xlch');
    expect(canPeng(xlch, 1, t(1, 9))).toBe(true);
    expect(canGangFromDiscard(xlch, 2, t(1, 9))).toBe(true);

    // xzdd 已退场者（胡即 isOut）：两条既有 isOut 闸不变。
    xzdd.players[1]!.isOut = true;
    xzdd.players[1]!.huHistory.push(priorHu(1));
    xzdd.players[1]!.hu = xzdd.players[1]!.huHistory[0]!;
    expect(canPeng(xzdd, 1, t(1, 9))).toBe(false);
    expect(canGangFromDiscard(xzdd, 1, t(1, 9))).toBe(false);
  });
});

describe('规则对齐：过水锁 / 天胡地胡', () => {
  const withFans = (over: Partial<typeof DEFAULT_CHENGDU_RULES.optionalFans>) => ({
    ...DEFAULT_CHENGDU_RULES,
    optionalFans: { ...DEFAULT_CHENGDU_RULES.optionalFans, ...over },
  });

  it('过水：自己摸牌后清除 passedHu；过水后碰（未摸牌）仍保持锁', () => {
    const rules = { ...DEFAULT_CHENGDU_RULES, passHuMode: 'sameTile' as const };
    const s = makeGame([wait4, junk, junk, [t(1, 9), ...junk.slice(0, 12)]], 3, rules);
    s.players[0]!.passedHu.push({ tile: tileType(t(1, 4)), fan: 1 });
    expect(checkHu(s, 0, t(1, 4), false).ok, '自己摸牌前仍锁').toBe(false);

    const afterDraw = applyMahjongAction(s, 3, { type: 'discard', tile: t(1, 9) }, () => 0);
    expect(afterDraw.lastDraw?.seat).toBe(0);
    expect(afterDraw.players[0]!.passedHu, 'drawFor 后 passedHu 清空').toEqual([]);
    expect(afterDraw.discardCount).toBe(1);

    // 过水 → 碰（不摸牌）⇒ 仍锁定；不能用“碰后刷新”绕过
    const peng = makeGame([wait4, [t(1, 1), t(1, 1), ...junk.slice(0, 11)], junk, junk], 1, rules);
    peng.players[0]!.passedHu.push({ tile: tileType(t(1, 1)), fan: 1 });
    const claim = applyMahjongAction(peng, 1, { type: 'discard', tile: t(1, 1) }, () => 0);
    expect(claim.state).toBe('claim');
    const afterPeng = applyMahjongAction(claim, 0, { type: 'claim', claim: 'peng' }, () => 0);
    expect(afterPeng.currentPlayer).toBe(0);
    expect(afterPeng.lastDraw).toBeNull();
    expect(afterPeng.players[0]!.passedHu, '碰不摸牌，过水锁保留').toHaveLength(1);
  });

  it('天胡：庄家首手自摸（无弃牌/无杠/无胡/非杠后补牌）成立；反例不成立', () => {
    const rules = withFans({ tianHu: 6 });
    const winning14 = [...ranks(0, [1, 2, 3, 4, 5, 6, 7, 8, 9]), ...ranks(1, [1, 1, 1, 5, 5])];
    const base = makeGame([winning14, junk, junk, junk], 0, rules);
    const hit = checkHu(base, 0, t(1, 5), true);
    expect(hit.ok).toBe(true);
    expect(hit.score?.baseName).toBe('tianHu');

    const withDiscard = makeGame([winning14, junk, junk, junk], 0, rules);
    withDiscard.discardCount = 1;
    expect(checkHu(withDiscard, 0, t(1, 5), true).score?.baseName).not.toBe('tianHu');

    const afterKong = makeGame([winning14, junk, junk, junk], 0, rules);
    afterKong.lastDraw = { seat: 0, tile: t(1, 5), fromKong: true };
    expect(checkHu(afterKong, 0, t(1, 5), true).score?.baseName).not.toBe('tianHu');

    const hadGang = makeGame([winning14, junk, junk, junk], 0, rules);
    hadGang.scoreEvents.push({
      kind: 'gang', seq: 1, seat: 0, gang: 'concealed', tile: t(0, 1), payers: [],
    });
    expect(checkHu(hadGang, 0, t(1, 5), true).score?.baseName).not.toBe('tianHu');

    const hadHu = makeGame([winning14, junk, junk, junk], 0, rules);
    hadHu.players[2]!.huHistory.push(priorHu(2));
    expect(checkHu(hadHu, 0, t(1, 5), true).score?.baseName).not.toBe('tianHu');
  });

  it('地胡：闲家胡庄家第一张弃牌成立；一炮多响均成立且不依赖 discards 长度', () => {
    const rules = withFans({ diHu: 6 });
    const s = makeGame([discarder(t(1, 4)), wait4, wait4, junk], 0, rules);
    s.players[0]!.discards = [t(1, 4)];
    s.lastDiscard = { seat: 0, tile: t(1, 4) };
    s.discardCount = 1;
    const hit1 = checkHu(s, 1, t(1, 4), false);
    expect(hit1.ok).toBe(true);
    expect(hit1.score?.baseName).toBe('diHu');
    const hit2 = checkHu(s, 2, t(1, 4), false);
    expect(hit2.score?.baseName).toBe('diHu');

    // 稳定性：markHu 删掉来源弃牌后 discards 为空，但 discardCount 仍为 1
    s.players[0]!.discards = [];
    expect(checkHu(s, 1, t(1, 4), false).score?.baseName).toBe('diHu');

    const second = makeGame([discarder(t(1, 4)), wait4, junk, junk], 0, rules);
    second.lastDiscard = { seat: 0, tile: t(1, 4) };
    second.discardCount = 2;
    expect(checkHu(second, 1, t(1, 4), false).score?.baseName).not.toBe('diHu');

    const otherDiscarder = makeGame([discarder(t(1, 4)), wait4, junk, junk], 0, rules);
    otherDiscarder.lastDiscard = { seat: 2, tile: t(1, 4) };
    otherDiscarder.discardCount = 1;
    expect(checkHu(otherDiscarder, 1, t(1, 4), false).score?.baseName).not.toBe('diHu');

    const rob = makeGame([discarder(t(1, 4)), wait4, junk, junk], 0, rules);
    rob.lastDiscard = { seat: 0, tile: t(1, 4) };
    rob.discardCount = 1;
    expect(checkHu(rob, 1, t(1, 4), false, true).score?.baseName).not.toBe('diHu');

    const hadGang = makeGame([discarder(t(1, 4)), wait4, junk, junk], 0, rules);
    hadGang.lastDiscard = { seat: 0, tile: t(1, 4) };
    hadGang.discardCount = 1;
    hadGang.scoreEvents.push({
      kind: 'gang', seq: 1, seat: 0, gang: 'melded', tile: t(0, 1), payers: [],
    });
    expect(checkHu(hadGang, 1, t(1, 4), false).score?.baseName).not.toBe('diHu');
  });

  it('一炮多响地胡：两名闲家经 applyMahjongAction 均记为地胡（不因首赢家 markHu 翻转）', () => {
    const rules = withFans({ diHu: 6 });
    const s = makeGame([discarder(t(1, 4)), wait4, wait4, junk], 0, rules);
    const window = applyMahjongAction(s, 0, { type: 'discard', tile: t(1, 4) }, () => 0);
    expect(window.state).toBe('claim');
    expect([...(window.pendingClaims?.candidates ?? [])].sort()).toEqual([1, 2]);
    const after1 = applyMahjongAction(window, 1, { type: 'claim', claim: 'hu' }, () => 0);
    const after2 = applyMahjongAction(after1, 2, { type: 'claim', claim: 'hu' }, () => 0);
    const hued = after2.players.filter((p) => p.huHistory.length > 0);
    expect(hued).toHaveLength(2);
    for (const p of hued) {
      expect(p.huHistory[0]!.items, `seat ${p.seat}`).toContain('地胡+6');
    }
  });
});
