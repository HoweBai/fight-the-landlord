/**
 * T3（血流成河 S1）：会话 hu 镜像 + huHistory + variant。
 *
 * 关注三件事：
 *  - 新会话写 `variant`（缺省 xzdd）与每座空 `huHistory`；
 *  - 旧形状（只有 `hu`、没有 `huHistory` 字段）经 helpers 仍可读（D7 在途兼容）；
 *  - `cloneSession` 深拷 `huHistory`；`finish`/`finishMahjong` 用 `isHued` 算赢家。
 */
import { describe, expect, it } from 'vitest';
import type { MahjongHuInfo, Tile } from '@fight-the-landlord/protocol';
import { applyMahjongAction } from './actions';
import { createMahjongDeck } from './deck';
import { autoLackSuit } from './lack';
import { DEFAULT_CHENGDU_RULES } from './rules';
import {
  createMahjongSession,
  finishMahjong,
  huHistoryOf,
  isHued,
  lastHuOf,
  notHuedSeats,
  variantOf,
  type MahjongPlayer,
} from './session';

const t = (s: 0 | 1 | 2, r: number): Tile => ({ s, r });

const huInfo = (seat: number, tile: Tile = t(0, 1)): MahjongHuInfo => ({
  seat,
  fromSeat: null,
  tile,
  fan: 1,
  multiplier: 1,
  items: ['平胡+1'],
  selfDraw: true,
});

/** 旧会话形状：没有 huHistory 字段（滚动部署窗口内的在途会话）。 */
const legacyPlayer = (hu: MahjongHuInfo | null): MahjongPlayer =>
  ({ hu } as unknown as MahjongPlayer);

function newSession(variant?: 'xzdd' | 'xlch') {
  return createMahjongSession({
    roomCode: 'T3',
    baseScore: 1,
    players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isBot: false })),
    rules: DEFAULT_CHENGDU_RULES,
    random: () => 0,
    testWall: createMahjongDeck(),
    ...(variant ? { variant } : {}),
  });
}

describe('会话形状（T3：variant / huHistory）', () => {
  it('createMahjongSession：variant 缺省 xzdd；显式 xlch 保留', () => {
    const s = newSession();
    expect(s.variant).toBe('xzdd');
    expect(variantOf(s)).toBe('xzdd');
    expect(variantOf(newSession('xlch'))).toBe('xlch');
  });

  it('createMahjongSession：每座 huHistory 初始为空且互不共享', () => {
    const s = newSession();
    expect(s.players.every((p) => Array.isArray(p.huHistory))).toBe(true);
    expect(s.players.every((p) => p.huHistory.length === 0)).toBe(true);
    expect(new Set(s.players.map((p) => p.huHistory)).size).toBe(4);
  });

  it('variantOf：旧会话没有 variant 字段 ⇒ xzdd', () => {
    const legacy = { ...newSession() };
    delete legacy.variant;
    expect(variantOf(legacy)).toBe('xzdd');
  });
});

describe('helpers：旧形状 hu 兼容（D7）', () => {
  it('huHistoryOf：优先 huHistory；旧形状只有 hu ⇒ [hu]；都没有 ⇒ []', () => {
    const first = huInfo(0);
    const second = huInfo(0, t(0, 2));
    expect(huHistoryOf(legacyPlayer(first))).toEqual([first]);
    expect(huHistoryOf({ hu: second, huHistory: [first, second] })).toEqual([first, second]);
    expect(huHistoryOf(legacyPlayer(null))).toEqual([]);
  });

  it('isHued：huHistory 非空 / 旧形状 hu 非空 都为 true', () => {
    expect(isHued(legacyPlayer(huInfo(0)))).toBe(true);
    expect(isHued(legacyPlayer(null))).toBe(false);
    expect(isHued({ hu: null, huHistory: [huInfo(1)] })).toBe(true);
  });

  it('lastHuOf：取历史最后一条；旧形状回退 hu；无胡为 null', () => {
    const first = huInfo(0);
    const second = huInfo(0, t(1, 3));
    expect(lastHuOf({ hu: first, huHistory: [first, second] })).toBe(second);
    expect(lastHuOf(legacyPlayer(first))).toBe(first);
    expect(lastHuOf(legacyPlayer(null))).toBeNull();
  });

  it('notHuedSeats：排除已退场与已胡（含无 huHistory 字段的旧形状）座位', () => {
    const s = newSession('xlch');
    s.players[0]!.isOut = true; // 退场
    s.players[1]!.huHistory.push(huInfo(1)); // 新形状已胡
    // 旧形状：字段缺失 + hu 非空
    delete (s.players[2] as { huHistory?: MahjongHuInfo[] }).huHistory;
    s.players[2]!.hu = huInfo(2);
    expect(notHuedSeats(s)).toEqual([3]);
  });
});

describe('cloneSession：深拷 huHistory（经 applyMahjongAction）', () => {
  it('数组与每条记录都是新引用，原会话不受影响；variant 保留', () => {
    const rules = { ...DEFAULT_CHENGDU_RULES, exchangeThreeEnabled: false };
    const s = createMahjongSession({
      roomCode: 'CLONE',
      baseScore: 1,
      players: [0, 1, 2, 3].map((seat) => ({ id: `p${seat}`, seat, isBot: false })),
      rules,
      random: () => 0,
      testWall: createMahjongDeck(),
    });
    expect(s.state).toBe('lack');
    const entry = huInfo(0);
    s.players[0]!.huHistory.push(entry);
    s.players[0]!.hu = entry;

    const next = applyMahjongAction(
      s,
      0,
      { type: 'lack', suit: autoLackSuit(s.players[0]!.hand) },
      () => 0,
    );
    expect(next).not.toBe(s);
    expect(next.players[0]!.huHistory).not.toBe(s.players[0]!.huHistory);
    expect(next.players[0]!.huHistory[0]).not.toBe(entry);
    expect(next.players[0]!.huHistory[0]).toEqual(entry);

    next.players[0]!.huHistory.push(huInfo(0, t(2, 5)));
    expect(s.players[0]!.huHistory).toHaveLength(1);
    expect(next.variant).toBe('xzdd');
  });
});

describe('finish：winnerSeats 用 isHued、liuju 无赢家', () => {
  it('finishMahjong：已胡但未退场者算赢家（旧形状 hu 同样算，不靠 isOut）', () => {
    const s = newSession('xlch');
    s.state = 'ended';
    s.endReason = 'wallEmptyWithHu';
    s.players[1]!.huHistory.push(huInfo(1));
    // 旧形状：字段缺失 + hu 非空
    delete (s.players[2] as { huHistory?: MahjongHuInfo[] }).huHistory;
    s.players[2]!.hu = huInfo(2);

    const ended = finishMahjong(s, 123);
    expect(ended.winnerSeats).toEqual([1, 2]);
    expect(ended.liuju).toBe(false);
    expect(ended.finishedAt).toBe(123);
  });

  it('finishMahjong：无赢家 ⇒ winnerSeats 空、liuju=true', () => {
    const s = newSession();
    s.state = 'ended';
    s.endReason = 'wallEmpty';

    const ended = finishMahjong(s, 1);
    expect(ended.winnerSeats).toEqual([]);
    expect(ended.liuju).toBe(true);
  });

  it('动作内核 finish：墙空时已胡未退场者仍是 winnerSeats（liuju=false）', () => {
    const s = newSession('xlch');
    s.state = 'play';
    s.currentPlayer = 0;
    s.windowId = 'turn:1';
    // T5：血流已胡者只能打刚摸的牌 ⇒ 夹具给一张合法的摸牌记录。
    s.lastDraw = { seat: 0, tile: t(0, 1), fromKong: false };
    s.lastDiscard = null;
    s.pendingClaims = null;
    s.wall = [];
    s.wallCount = 0;
    s.players.forEach((p) => {
      p.lackSuit = 1;
      p.hand = [];
    });
    s.players[0]!.hand = [t(0, 1)];
    s.players[0]!.huHistory.push(huInfo(0));
    s.players[0]!.hu = huInfo(0);

    const next = applyMahjongAction(s, 0, { type: 'discard', tile: t(0, 1) }, () => 0);
    expect(next.state).toBe('ended');
    expect(next.winnerSeats).toEqual([0]);
    expect(next.liuju).toBe(false);
  });
});
